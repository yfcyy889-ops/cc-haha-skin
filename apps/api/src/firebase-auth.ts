import { readBoundedResponseText } from './http.ts'

/** Firebase email/password boundary. No passwords, ID tokens or refresh tokens are persisted here. */
export class FirebaseAuthError extends Error {
  readonly code: string
  constructor(code = 'firebase-failed') {
    super('Email authentication could not be completed.')
    this.name = 'FirebaseAuthError'
    this.code = code
  }
}

export type FirebaseIdentity = {
  uid: string
  email: string
  emailVerified: boolean
  expiresAt: number
  authTime: number
}
type FirebaseConfig = { apiKey?: string; projectId?: string; fetch?: typeof fetch; now?: () => number; timeoutMs?: number }
type JsonObject = Record<string, unknown>
const JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
const API = 'https://identitytoolkit.googleapis.com/v1/'
const MAX_RESPONSE_BYTES = 128 * 1024
const invalid = () => new FirebaseAuthError('invalid-token')
const object = (value: unknown): JsonObject => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  return value as JsonObject
}
const emailValue = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
function decode(segment: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw invalid()
  try { return Uint8Array.from(atob(segment.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0)) } catch { throw invalid() }
}

// Module-scoped JWKS cache keyed by fetch implementation so Worker isolates share warm keys across requests
// while unit tests using distinct mock fetch functions remain isolated.
type FirebaseJwksState = {
  keyCache?: { keys: (JsonWebKey & { kid?: string })[]; expires: number }
  keyRefresh?: Promise<void>
  lastKeyAttempt: number
}
const jwksStates = new WeakMap<typeof fetch, FirebaseJwksState>()
function getJwksState(fetcher: typeof fetch): FirebaseJwksState {
  let state = jwksStates.get(fetcher)
  if (!state) {
    state = { lastKeyAttempt: Number.NEGATIVE_INFINITY }
    jwksStates.set(fetcher, state)
  }
  return state
}

export function createFirebaseAuth(config: FirebaseConfig) {
  const enabled = typeof config.apiKey === 'string' && !!config.apiKey.trim() && typeof config.projectId === 'string' && /^[a-z][a-z0-9-]{4,62}$/.test(config.projectId)
  const now = () => config.now?.() ?? Date.now()
  const fetcher = config.fetch ?? fetch
  const keyState = getJwksState(fetcher)

  async function request(url: string, payload?: JsonObject) {
    if (!enabled) throw new FirebaseAuthError('not-configured')
    const controller = new AbortController()
    const timeoutMs = config.timeoutMs ?? 10_000
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60_000) throw new FirebaseAuthError()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const work = (async () => {
        // Workers supports manual redirects; response.ok below rejects 3xx without following them.
        const response = await fetcher(url, { method: payload ? 'POST' : 'GET', headers: payload ? { 'content-type': 'application/json' } : {}, body: payload ? JSON.stringify(payload) : undefined, redirect: 'manual', signal: controller.signal })
        if (!response.ok) {
          // Parse only the narrow documented error label with a strict streaming cap; never retain raw upstream text.
          let code = ''
          try {
            const rawErr = await readBoundedResponseText(response, MAX_RESPONSE_BYTES, () => new FirebaseAuthError())
            const body = object(JSON.parse(rawErr))
            code = String(object(body.error).message).split(' : ')[0]
          } catch { /* sanitized below */ }
          if (code === 'EMAIL_EXISTS') throw new FirebaseAuthError('email-exists')
          if (['INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD', 'EMAIL_NOT_FOUND', 'USER_DISABLED', 'INVALID_ID_TOKEN', 'TOKEN_EXPIRED', 'USER_NOT_FOUND'].includes(code)) throw new FirebaseAuthError('invalid-credentials')
          throw new FirebaseAuthError(response.status >= 500 || response.status === 429 ? 'unavailable' : 'firebase-failed')
        }
        const raw = await readBoundedResponseText(response, MAX_RESPONSE_BYTES, () => new FirebaseAuthError())
        return { data: object(JSON.parse(raw)), headers: response.headers }
      })()
      const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new FirebaseAuthError('unavailable')) }, timeoutMs) })
      return await Promise.race([work, deadline])
    } catch (error) {
      if (error instanceof FirebaseAuthError) throw error
      throw new FirebaseAuthError('unavailable')
    } finally { if (timer !== undefined) clearTimeout(timer) }
  }
  const post = async (method: string, body: JsonObject) => (await request(`${API}${method}?key=${encodeURIComponent(config.apiKey ?? '')}`, body)).data

  async function refreshKeys() {
    if (keyState.keyRefresh) return keyState.keyRefresh
    keyState.lastKeyAttempt = now()
    const pending = (async () => {
      const { data, headers } = await request(JWKS)
      if (!Array.isArray(data.keys) || data.keys.length > 20) throw invalid()
      const maxAge = Number(/(?:^|,)\s*max-age=(\d+)/i.exec(headers.get('cache-control') ?? '')?.[1] ?? 0)
      keyState.keyCache = { keys: data.keys as (JsonWebKey & { kid?: string })[], expires: now() + Math.min(maxAge, 3600) * 1000 }
    })()
    keyState.keyRefresh = pending
    try { await pending } finally { keyState.keyRefresh = undefined }
  }

  async function publicKey(kid: string) {
    const known = keyState.keyCache?.keys.some(key => key.kid === kid)
    // Unknown kids share one refresh and a cooldown, including failed refresh attempts.
    if (keyState.keyCache && !known && now() - keyState.lastKeyAttempt < 60_000) {
      if (keyState.keyRefresh) await keyState.keyRefresh
      else throw invalid()
    } else if (!keyState.keyCache || keyState.keyCache.expires <= now() || !known) {
      await refreshKeys()
    }
    const jwk = keyState.keyCache?.keys.find(key => key.kid === kid && key.kty === 'RSA' && key.alg === 'RS256' && key.use === 'sig')
    if (!jwk) throw invalid()
    try { return await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']) } catch { throw invalid() }
  }

  /** Signature + project claims, then fresh end-user lookup. A cookie alone cannot revive this identity. */
  async function verify(idToken: string): Promise<FirebaseIdentity> {
    if (!enabled) throw new FirebaseAuthError('not-configured')
    if (typeof idToken !== 'string' || idToken.length > 16 * 1024) throw invalid()
    const parts = idToken.split('.')
    if (parts.length !== 3) throw invalid()
    let header: JsonObject, claims: JsonObject
    try {
      header = object(JSON.parse(new TextDecoder().decode(decode(parts[0]))))
      claims = object(JSON.parse(new TextDecoder().decode(decode(parts[1]))))
    } catch { throw invalid() }
    const seconds = Math.floor(now() / 1000), firebase = object(claims.firebase)
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 128 || header.jku || header.jwk || header.x5u || header.crit ||
      claims.aud !== config.projectId || claims.iss !== `https://securetoken.google.com/${config.projectId}` ||
      typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128 ||
      !Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.auth_time) ||
      (claims.exp as number) <= seconds || (claims.iat as number) > seconds + 5 || (claims.auth_time as number) > (claims.iat as number) || (claims.auth_time as number) < 0 ||
      (claims.exp as number) - (claims.iat as number) > 3600 || (claims.exp as number) <= (claims.iat as number) ||
      firebase.sign_in_provider !== 'password' || firebase.tenant !== undefined || !emailValue(claims.email) || typeof claims.email_verified !== 'boolean') throw invalid()
    let valid = false
    try { valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await publicKey(header.kid), decode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`)) } catch (error) {
      if (error instanceof FirebaseAuthError && error.code === 'unavailable') throw error
      throw invalid()
    }
    if (!valid) throw invalid()
    const data = await post('accounts:lookup', { idToken })
    if (!Array.isArray(data.users) || data.users.length !== 1) throw invalid()
    const account = object(data.users[0])
    const validSince = account.validSince === undefined ? 0 : Number(account.validSince)
    const passwordUpdated = account.passwordUpdatedAt === undefined ? 0 : Number(account.passwordUpdatedAt)
    if (account.localId !== claims.sub || account.email !== claims.email || account.disabled === true ||
      !Number.isFinite(validSince) || validSince < 0 || !Number.isFinite(passwordUpdated) || passwordUpdated < 0 ||
      (claims.auth_time as number) < validSince || (claims.auth_time as number) < Math.floor(passwordUpdated / 1000)) throw invalid()
    return { uid: claims.sub, email: claims.email, emailVerified: claims.email_verified && account.emailVerified === true, expiresAt: (claims.exp as number) * 1000, authTime: claims.auth_time as number }
  }
  async function passwordRequest(method: string, email: string, password: string) {
    const data = await post(method, { email, password, returnSecureToken: true })
    if (typeof data.idToken !== 'string') throw invalid()
    const identity = await verify(data.idToken)
    if (data.localId !== identity.uid || email.toLowerCase() !== identity.email.toLowerCase()) throw invalid()
    return { idToken: data.idToken, identity }
  }

  return {
    enabled, verify,
    signIn: (email: string, password: string) => passwordRequest('accounts:signInWithPassword', email, password),
    register: (email: string, password: string) => passwordRequest('accounts:signUp', email, password),
    sendVerification: async (idToken: string) => { await post('accounts:sendOobCode', { requestType: 'VERIFY_EMAIL', idToken }) },
    sendPasswordReset: async (email: string) => { await post('accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email }) },
    deleteAccount: async (idToken: string) => { await post('accounts:delete', { idToken }) },
  }
}
