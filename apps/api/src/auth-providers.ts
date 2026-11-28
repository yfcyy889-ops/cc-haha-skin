import { readBoundedResponseText } from './http.ts'

/** OAuth protocol boundary. Callers own fixed callbacks and one-time state/PKCE transactions. */
export type OAuthProvider = 'github' | 'google' | 'x'

export interface OAuthProviderConfig {
  githubClientId?: string
  githubClientSecret?: string
  googleClientId?: string
  googleClientSecret?: string
  xClientId?: string
  xClientSecret?: string
}

export interface OAuthProfile {
  provider: OAuthProvider
  subject: string
  login: string
  displayName: string
  avatarUrl: string | null
  email?: string
  emailVerified?: boolean
}

export interface OAuthRuntime {
  fetch: typeof fetch
  /** Milliseconds since the Unix epoch. */
  now: () => number
  timeoutMs?: number
}

export interface OAuthCodeRequest {
  code: string
  callbackUrl: string
  codeVerifier: string
  nonce?: string
}

export interface OAuthAuthorizationRequest {
  callbackUrl: string
  state: string
  codeVerifier: string
  nonce?: string
  selectAccount?: boolean
}

export class OAuthProviderError extends Error {
  readonly code: string
  readonly stage?: 'token' | 'profile'
  readonly httpStatus?: number
  constructor(code: string, diagnostic: { stage?: 'token' | 'profile'; httpStatus?: number } = {}) {
    const messages: Record<string, string> = {
      'invalid-provider': 'Invalid OAuth provider.',
      'provider-not-configured': 'OAuth provider is not configured.',
      'invalid-request': 'Invalid OAuth request.',
      'oauth-request-failed': 'OAuth request failed.',
      'oauth-invalid-response': 'Invalid OAuth response.',
      'google-token-invalid': 'Invalid Google ID token.',
    }
    super(messages[code] ?? 'OAuth request failed.')
    this.name = 'OAuthProviderError'
    this.code = code
    this.stage = diagnostic.stage
    if (Number.isInteger(diagnostic.httpStatus) && diagnostic.httpStatus! >= 400 && diagnostic.httpStatus! <= 599) this.httpStatus = diagnostic.httpStatus
  }
}

const GOOGLE_JWKS = 'https://www.googleapis.com/oauth2/v3/certs'
const endpoints = {
  github: { authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token', scope: '' },
  google: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'openid email profile' },
  x: { authorize: 'https://x.com/i/oauth2/authorize', token: 'https://api.x.com/2/oauth2/token', scope: 'tweet.read users.read' },
} as const
const textEncoder = new TextEncoder()
const tokenError = () => new OAuthProviderError('google-token-invalid')
const responseError = () => new OAuthProviderError('oauth-invalid-response')

function credentials(provider: OAuthProvider, config: OAuthProviderConfig) {
  let clientId: string | undefined, clientSecret: string | undefined
  switch (provider) {
    case 'github': clientId = config.githubClientId; clientSecret = config.githubClientSecret; break
    case 'google': clientId = config.googleClientId; clientSecret = config.googleClientSecret; break
    case 'x': clientId = config.xClientId; clientSecret = config.xClientSecret; break
    default: throw new OAuthProviderError('invalid-provider')
  }
  if (!nonempty(clientId) || !nonempty(clientSecret)) throw new OAuthProviderError('provider-not-configured')
  return { clientId, clientSecret }
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim().length > 0
}

function validateRequest(provider: OAuthProvider, request: OAuthAuthorizationRequest | OAuthCodeRequest) {
  let callback: URL
  try { callback = new URL(request.callbackUrl) } catch { throw new OAuthProviderError('invalid-request') }
  const loopback = callback.hostname === 'localhost' || callback.hostname === '127.0.0.1' || callback.hostname === '[::1]'
  if (callback.username || callback.password || callback.hash || (callback.protocol !== 'https:' && !(callback.protocol === 'http:' && loopback)) ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(request.codeVerifier) ||
      ('state' in request && !nonempty(request.state)) || ('code' in request && !nonempty(request.code)) ||
      (provider === 'google' && !nonempty(request.nonce))) throw new OAuthProviderError('invalid-request')
}

function base64url(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function buildAuthorizationUrl(provider: OAuthProvider, config: OAuthProviderConfig, request: OAuthAuthorizationRequest): Promise<string> {
  const { clientId } = credentials(provider, config)
  validateRequest(provider, request)
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(request.codeVerifier))))
  const target = new URL(endpoints[provider].authorize)
  target.search = new URLSearchParams({ client_id: clientId, redirect_uri: request.callbackUrl, response_type: 'code', state: request.state, scope: endpoints[provider].scope, code_challenge_method: 'S256', code_challenge: challenge }).toString()
  if (provider === 'google') target.searchParams.set('nonce', request.nonce!)
  if (request.selectAccount && (provider === 'google' || provider === 'github')) target.searchParams.set('prompt', 'select_account')
  return target.href
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw responseError()
  return value as Record<string, unknown>
}

/** Preserve the root GitHub integer before JSON's Number conversion can round it. */
function githubIntegerSubject(raw: string, parsed: Record<string, unknown>) {
  const tokens = /"(?:[^"\\]|\\.)*"|[{}\[\]:,]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/g
  let depth = 0, expectKey = false, integer: string | undefined
  for (const match of raw.matchAll(tokens)) {
    const value = match[0]
    if (value === '{' || value === '[') { depth++; if (depth === 1) expectKey = true; continue }
    if (value === '}' || value === ']') { depth--; continue }
    if (depth !== 1) continue
    if (value === ',') { expectKey = true; continue }
    if (expectKey && value.startsWith('"')) {
      expectKey = false
      if (JSON.parse(value) === 'id') {
        const tail = raw.slice(match.index! + value.length)
        integer = /^\s*:\s*([1-9]\d*)\s*[,}]/.exec(tail)?.[1]
      }
    }
  }
  if (integer !== undefined) parsed.id = integer
  return parsed
}

async function requestJson(url: string, init: RequestInit, runtime: OAuthRuntime, preserveGithubId = false) {
  const timeoutMs = runtime.timeoutMs ?? 10_000
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60_000) throw new OAuthProviderError('invalid-request')
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const work = (async () => {
      // Workers' global fetch rejects an object receiver and redirect:'error'.
      // Call the injected function directly and reject 3xx through response.ok below.
      const fetcher = runtime.fetch
      const response = await fetcher(url, { ...init, signal: controller.signal, redirect: 'manual' })
      if (!response.ok) throw new OAuthProviderError('oauth-request-failed', { httpStatus: response.status })
      const raw = await readBoundedResponseText(response, 128 * 1024, () => responseError())
      let data: Record<string, unknown>
      try { data = object(JSON.parse(raw)) } catch { throw responseError() }
      return { data: preserveGithubId ? githubIntegerSubject(raw, data) : data, headers: response.headers }
    })()
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new OAuthProviderError('oauth-request-failed')) }, timeoutMs)
    })
    return await Promise.race([work, deadline])
  } catch (error) {
    if (error instanceof OAuthProviderError) throw error
    // Never expose upstream bodies, request headers, codes or bearer tokens.
    throw new OAuthProviderError('oauth-request-failed')
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function displayText(value: unknown, fallback: string) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback : fallback
}

function avatar(value: unknown, provider: OAuthProvider): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null
  try {
    const url = new URL(value)
    const host = url.hostname
    const trusted = provider === 'github' ? host === 'avatars.githubusercontent.com' : provider === 'x' ? host === 'pbs.twimg.com' : host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com')
    if (url.protocol !== 'https:' || !trusted || url.username || url.password || url.port) return null
    url.hash = ''
    return url.href
  } catch { return null }
}

function publicEmail(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 320 && /^[^\s@]+@[^\s@]+$/.test(value) ? value : undefined
}

function githubProfile(data: Record<string, unknown>): OAuthProfile {
  const subject = typeof data.id === 'string' ? data.id : Number.isSafeInteger(data.id) ? String(data.id) : ''
  if (!/^[1-9]\d*$/.test(subject) || typeof data.login !== 'string' || !/^[A-Za-z0-9-]{1,39}$/.test(data.login)) throw responseError()
  const profile: OAuthProfile = { provider: 'github', subject, login: data.login, displayName: displayText(data.name, data.login), avatarUrl: avatar(data.avatar_url, 'github') }
  const email = publicEmail(data.email)
  if (email) profile.email = email
  return profile
}

function xProfile(data: Record<string, unknown>): OAuthProfile {
  const user = object(data.data)
  if (typeof user.id !== 'string' || !/^[1-9]\d*$/.test(user.id) || typeof user.username !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(user.username)) throw responseError()
  return { provider: 'x', subject: user.id, login: user.username, displayName: displayText(user.name, user.username), avatarUrl: avatar(user.profile_image_url, 'x') }
}

export async function exchangeAuthorizationCode(provider: OAuthProvider, config: OAuthProviderConfig, request: OAuthCodeRequest, runtime: OAuthRuntime): Promise<OAuthProfile> {
  const { clientId, clientSecret } = credentials(provider, config)
  validateRequest(provider, request)
  const body = new URLSearchParams({ client_id: clientId, code: request.code, redirect_uri: request.callbackUrl, grant_type: 'authorization_code', code_verifier: request.codeVerifier })
  const headers = new Headers({ accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' })
  if (provider === 'x') {
    const formComponent = (value: string) => new URLSearchParams({ x: value }).toString().slice(2)
    headers.set('authorization', `Basic ${btoa(`${formComponent(clientId)}:${formComponent(clientSecret)}`)}`)
  } else body.set('client_secret', clientSecret)
  if (provider === 'github') headers.set('user-agent', 'cc-haha-skin')
  // Preserve only fixed phase names and HTTP status, never upstream bodies or tokens.
  async function step<T>(stage: 'token' | 'profile', work: () => Promise<T>): Promise<T> {
    try { return await work() } catch (error) {
      throw new OAuthProviderError(error instanceof OAuthProviderError ? error.code : 'oauth-request-failed', {
        stage, httpStatus: error instanceof OAuthProviderError ? error.httpStatus : undefined,
      })
    }
  }
  const data = await step('token', async () => {
    const { data } = await requestJson(endpoints[provider].token, { method: 'POST', headers, body: body.toString() }, runtime)
    if (data.error !== undefined || !nonempty(data.access_token) || typeof data.token_type !== 'string' || data.token_type.toLowerCase() !== 'bearer' || /[\r\n]/.test(data.access_token)) throw responseError()
    return data
  })
  if (provider === 'google') return step('token', async () => {
    if (!nonempty(data.id_token)) throw responseError()
    return verifyGoogleIdToken(data.id_token, { clientId, nonce: request.nonce! }, runtime)
  })
  return step('profile', async () => {
    const profileHeaders = { authorization: `Bearer ${data.access_token}`, accept: provider === 'github' ? 'application/vnd.github+json' : 'application/json', 'user-agent': 'cc-haha-skin' }
    const url = provider === 'github' ? 'https://api.github.com/user' : 'https://api.x.com/2/users/me?user.fields=profile_image_url'
    const profile = await requestJson(url, { headers: profileHeaders }, runtime, provider === 'github')
    return provider === 'github' ? githubProfile(profile.data) : xProfile(profile.data)
  })
}

type JwksCache = { keys: Record<string, unknown>[]; expiresAt: number; fetchedAt: number }
const jwksCache = new WeakMap<typeof fetch, JwksCache>()
const jwksRefreshes = new WeakMap<typeof fetch, Promise<JwksCache>>()

function decodeBase64url(value: string): Uint8Array<ArrayBuffer> {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) throw tokenError()
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4))
    return Uint8Array.from(binary, character => character.charCodeAt(0))
  } catch { throw tokenError() }
}

function decodeJwtObject(segment: string) {
  try { return object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decodeBase64url(segment)))) } catch { throw tokenError() }
}

async function refreshGoogleKeys(runtime: OAuthRuntime, now: number): Promise<JwksCache> {
  const pending = jwksRefreshes.get(runtime.fetch)
  if (pending) return pending
  const refresh = (async () => {
    const { data, headers } = await requestJson(GOOGLE_JWKS, { headers: { accept: 'application/json' } }, runtime)
    if (!Array.isArray(data.keys) || data.keys.length > 100) throw tokenError()
    const keys = data.keys.map(key => { try { return object(key) } catch { throw tokenError() } })
    const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(headers.get('cache-control') ?? '')?.[1]
    const age = Math.max(0, Number(headers.get('age')) || 0)
    const ttl = /(?:no-store|no-cache)/i.test(headers.get('cache-control') ?? '') ? 0 : Math.min(3600, Math.max(0, (maxAge ? Number(maxAge) : 300) - age))
    const cache = { keys, expiresAt: now + ttl * 1000, fetchedAt: now }
    jwksCache.set(runtime.fetch, cache)
    return cache
  })()
  jwksRefreshes.set(runtime.fetch, refresh)
  try { return await refresh } finally { jwksRefreshes.delete(runtime.fetch) }
}

async function googleKey(kid: string, runtime: OAuthRuntime) {
  const now = runtime.now()
  let cache = jwksCache.get(runtime.fetch)
  const known = cache?.keys.some(key => key.kid === kid)
  if (cache && !known && now - cache.fetchedAt < 60_000) throw tokenError()
  if (!cache || cache.expiresAt <= now || (!known && now - cache.fetchedAt >= 60_000)) cache = await refreshGoogleKeys(runtime, now)
  const matches = cache.keys.filter(key => key.kid === kid)
  if (matches.length !== 1) throw tokenError()
  const key = matches[0]
  if (key.kty !== 'RSA' || (key.alg !== undefined && key.alg !== 'RS256') || (key.use !== undefined && key.use !== 'sig') ||
      (key.key_ops !== undefined && (!Array.isArray(key.key_ops) || !key.key_ops.includes('verify'))) ||
      typeof key.n !== 'string' || typeof key.e !== 'string' || decodeBase64url(key.n).length < 256) throw tokenError()
  try {
    return await crypto.subtle.importKey('jwk', { kty: 'RSA', n: key.n, e: key.e, alg: 'RS256', use: 'sig', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  } catch { throw tokenError() }
}

/** Local signature verification; only this module's fixed Google JWKS endpoint is consulted. */
export async function verifyGoogleIdToken(idToken: string, expected: { clientId: string; nonce: string }, runtime: OAuthRuntime): Promise<OAuthProfile> {
  if (!nonempty(idToken) || idToken.length > 32_768 || !nonempty(expected.clientId) || !nonempty(expected.nonce)) throw tokenError()
  const parts = idToken.split('.')
  if (parts.length !== 3) throw tokenError()
  const header = decodeJwtObject(parts[0]), claims = decodeJwtObject(parts[1])
  if (header.alg !== 'RS256' || !nonempty(header.kid) || header.kid.length > 256 || header.jku !== undefined || header.x5u !== undefined || header.jwk !== undefined || header.crit !== undefined ||
      (header.typ !== undefined && header.typ !== 'JWT')) throw tokenError()
  const seconds = runtime.now() / 1000
  const audiences = typeof claims.aud === 'string' ? [claims.aud] : claims.aud
  if (!Number.isFinite(seconds) || typeof claims.iss !== 'string' || !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) ||
      !Array.isArray(audiences) || audiences.length < 1 || !audiences.every(value => typeof value === 'string') || !audiences.includes(expected.clientId) ||
      (audiences.length > 1 && claims.azp !== expected.clientId) || (claims.azp !== undefined && claims.azp !== expected.clientId) ||
      typeof claims.exp !== 'number' || !Number.isInteger(claims.exp) || claims.exp <= seconds ||
      typeof claims.iat !== 'number' || !Number.isInteger(claims.iat) || claims.iat > seconds + 60 || claims.iat < 0 || claims.iat >= claims.exp ||
      claims.nonce !== expected.nonce || !nonempty(claims.sub) || claims.sub.length > 255) throw tokenError()
  const key = await googleKey(header.kid, runtime)
  let valid = false
  try { valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decodeBase64url(parts[2]), textEncoder.encode(`${parts[0]}.${parts[1]}`)) } catch { throw tokenError() }
  if (!valid) throw tokenError()
  const profile: OAuthProfile = { provider: 'google', subject: claims.sub, login: claims.sub, displayName: displayText(claims.name, claims.sub), avatarUrl: avatar(claims.picture, 'google') }
  const email = publicEmail(claims.email)
  if (email) {
    profile.email = email
    if (typeof claims.email_verified === 'boolean') profile.emailVerified = claims.email_verified
  }
  return profile
}
