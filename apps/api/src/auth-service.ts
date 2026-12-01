import { OAuthProviderError, buildAuthorizationUrl, exchangeAuthorizationCode, type OAuthProfile, type OAuthProvider } from './auth-providers.ts'
import { HttpError, isLocalHost, json, randomToken, redirect, setCookie, sha256Text, withCookies } from './http.ts'
import type { Config, Db, RequestInfo, SqlValue, Statement, User } from './types.ts'
import { newUserStatements, userIdMigrationStatements } from './user-ids.ts'
import { createFirebaseAuth, FirebaseAuthError } from './firebase-auth.ts'

const TRANSACTION_SECONDS = 600
const SESSION_SECONDS = 30 * 86400
const stmt = (sql: string, ...params: SqlValue[]): Statement => ({ sql, params })
const validToken = (value: string | undefined): value is string => !!value && /^[A-Za-z0-9_-]{43}$/.test(value)

export const AUTH_SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS auth_identities (
    provider TEXT NOT NULL, subject TEXT NOT NULL, user_id INTEGER NOT NULL,
    provider_login TEXT NOT NULL, created_at TEXT NOT NULL, last_login_at TEXT NOT NULL,
    PRIMARY KEY(provider, subject), UNIQUE(user_id, provider)
  )`,
  'CREATE INDEX IF NOT EXISTS auth_identities_user ON auth_identities(user_id)',
  `CREATE TABLE IF NOT EXISTS email_auth_sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, firebase_uid TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS oauth_transactions (
    state_hash TEXT PRIMARY KEY, browser_hash TEXT NOT NULL, provider TEXT NOT NULL,
    code_verifier TEXT NOT NULL, nonce TEXT NOT NULL, return_path TEXT NOT NULL,
    callback_url TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS oauth_transactions_expires ON oauth_transactions(expires_at)',
  `INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at)
    SELECT 'github',CAST(github_id AS TEXT),id,login,created_at,created_at FROM users
    WHERE github_id IS NOT NULL AND dev = 0
    ON CONFLICT DO NOTHING`,
]

/** Run after the base schema. Existing GitHub accounts keep their users.id and all ownership. */
export async function migrateAuth(db: Db): Promise<void> {
  await db.batch([
    ...userIdMigrationStatements(),
    ...AUTH_SCHEMA.map(sql => stmt(sql)),
  ])
}

type Transaction = {
  state_hash: string; browser_hash: string; provider: string; code_verifier: string; nonce: string
  return_path: string; callback_url: string; created_at: string; expires_at: string
}

const USER_SELECT = `SELECT u.*,
  (SELECT i.provider_login FROM auth_identities i WHERE i.user_id=u.id AND i.provider='github') AS auth_github_login,
  (SELECT group_concat(i.provider) FROM auth_identities i WHERE i.user_id=u.id) AS auth_providers
  FROM users u`

const AUTH_COOKIE_NAMES = new Set(['hs_session', 'hs_oauth'])

/** Reject ambiguous or malformed cookies only for auth-owned cookie names so third-party cookies never break sessions. */
function cookies(request: Request): Record<string, string> {
  const result: Record<string, string> = Object.create(null)
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at < 1) continue
    const key = part.slice(0, at).trim()
    if (!AUTH_COOKIE_NAMES.has(key)) continue
    if (Object.hasOwn(result, key)) return Object.create(null)
    try { result[key] = decodeURIComponent(part.slice(at + 1).trim()) } catch { return Object.create(null) }
  }
  return result
}

function safeReturn(value: string | null): string {
  if (!value || value.length > 300) return '/me/'
  let decoded = value
  // Catch encoded backslashes, control characters and protocol-relative paths as well.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (!decoded.startsWith('/') || decoded.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(decoded)) return '/me/'
    let next: string
    try { next = decodeURIComponent(decoded) } catch { return '/me/' }
    if (next === decoded) return value
    decoded = next
  }
  return '/me/'
}

function failurePath(back: string, error: string, stage?: string, httpStatus?: number): string {
  const url = new URL(safeReturn(back), 'https://return.invalid')
  url.searchParams.set('login_error', error)
  url.searchParams.delete('login_stage')
  url.searchParams.delete('login_status')
  if (stage) url.searchParams.set('login_stage', stage)
  if (httpStatus) url.searchParams.set('login_status', String(httpStatus))
  return url.pathname + url.search + url.hash
}

function providerName(value: string): OAuthProvider {
  if (value === 'github' || value === 'google' || value === 'x') return value
  throw new HttpError(404, 'provider-not-found', '没有这种登录方式。')
}

/** Password endpoints reject oversized UTF-8 bodies while streaming, before JSON parsing. */
async function emailBody(request: Request): Promise<Record<string, unknown>> {
  const max = 4096
  if (Number(request.headers.get('content-length') ?? 0) > max) throw new HttpError(413, 'too-large', '请求太大。')
  const reader = request.body?.getReader()
  if (!reader) return {}
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) { await reader.cancel(); throw new HttpError(413, 'too-large', '请求太大。') }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  try {
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
    return body as Record<string, unknown>
  } catch { throw new HttpError(400, 'bad-json', '请求格式有误。') }
}

/** Provider tokens live only inside auth-providers.ts; this service never receives or stores them. */
export function createAuthService(options: { db: Db; config: Config; fetch?: typeof fetch; now?: () => Date }) {
  const { db, config } = options
  const now = () => options.now?.() ?? new Date()
  const firebase = createFirebaseAuth({ apiKey: config.firebaseApiKey, projectId: config.firebaseProjectId, fetch: options.fetch, now: () => now().getTime() })
  const secure = (request: Request) => new URL(request.url).protocol === 'https:' || (config.publicOrigin?.startsWith('https://') ?? false)
  const browserCookie = (request: Request, token: string, maxAge: number) => setCookie('hs_oauth', token, { maxAge, secure: secure(request) })

  function providers() {
    const pair = (id?: string, secret?: string) => !!(id?.trim() && secret?.trim())
    return { github: pair(config.githubClientId, config.githubClientSecret), google: pair(config.googleClientId, config.googleClientSecret), x: pair(config.xClientId, config.xClientSecret), email: firebase.enabled }
  }

  function canonicalPublicOrigin(request: Request): URL {
    let origin: URL
    try { origin = new URL(config.publicOrigin ?? new URL(request.url).origin) } catch { throw new HttpError(503, 'auth-origin', '登录地址配置无效。') }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    if ((!config.publicOrigin && !local) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
        (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && local))) {
      throw new HttpError(503, 'auth-origin', '请配置正确的 HTTPS 站点登录地址。')
    }
    return origin
  }

  function callbackUrl(request: Request, provider: OAuthProvider) {
    const origin = canonicalPublicOrigin(request)
    if (origin.origin !== new URL(request.url).origin) {
      throw new HttpError(503, 'auth-origin', '请配置正确的 HTTPS 站点登录地址。')
    }
    return `${origin.origin}/api/auth/${provider}/callback`
  }

  function isLegacyWorkersOrigin(requestUrl: URL, canonical: URL): boolean {
    if (!config.publicOrigin || requestUrl.protocol !== 'https:' || canonical.protocol !== 'https:') return false
    if (requestUrl.origin === canonical.origin) return false
    const host = requestUrl.hostname.toLowerCase()
    return host.endsWith('.workers.dev') || host === `www.${canonical.hostname.toLowerCase()}`
  }

  function isAdmin(user: User | null): boolean {
    if (!user) return false
    if (user.role === 'admin') return true
    const login = user.dev && config.devLogin ? user.login : !user.dev ? user.auth_github_login : null
    return !!login && config.adminLogins.some(allowed => allowed.toLowerCase() === login.toLowerCase())
  }

  function userJson(user: User | null) {
    return user ? {
      id: user.id, login: user.login, name: user.name, avatarUrl: user.avatar_url, dev: !!user.dev,
      admin: isAdmin(user), providers: (user.auth_providers ?? '').split(',').filter(Boolean).sort(),
      ...(user.auth_email_uid ? { emailVerified: user.auth_email_verified === true } : {}),
    } : null
  }

  async function session(request: Request, info?: RequestInfo): Promise<User | null> {
    const token = cookies(request).hs_session
    if (!validToken(token)) return null
    const tokenHash = await sha256Text(token)
    const user = await db.get<User>(`${USER_SELECT} JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>? AND NOT EXISTS (SELECT 1 FROM user_bans b WHERE b.user_id=u.id AND b.banned=1)`, tokenHash, now().toISOString())
    if (user?.dev && (!config.devLogin || !isLocalHost(request, info))) return null
    if (user && (user.auth_providers ?? '').split(',').includes('firebase')) {
      const binding = await db.get<{ firebase_uid: string }>('SELECT firebase_uid FROM email_auth_sessions WHERE token_hash=? AND user_id=?', tokenHash, user.id)
      const bearer = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
      if (!binding || !bearer) return null
      try {
        const identity = await firebase.verify(bearer)
        // The remote lookup awaited network work: a local ban or revocation may have committed meanwhile.
        const owner = await db.get(`SELECT a.user_id FROM auth_identities a JOIN sessions s ON s.user_id=a.user_id
          WHERE a.provider=? AND a.subject=? AND a.user_id=? AND s.token_hash=? AND s.expires_at>?
          AND NOT EXISTS (SELECT 1 FROM user_bans b WHERE b.user_id=a.user_id AND b.banned=1)`, 'firebase', identity.uid, user.id, tokenHash, now().toISOString())
        if (!owner || identity.uid !== binding.firebase_uid) return null
        user.auth_email_uid = identity.uid
        user.auth_email = identity.email
        user.auth_email_verified = identity.emailVerified
      } catch (error) {
        if (error instanceof FirebaseAuthError && error.code === 'unavailable') throw new HttpError(503, 'email-unavailable', '邮箱登录服务暂时不可用，请稍后再试。')
        return null
      }
    }
    return user
  }

  async function sessionUnavailable(userId: number): Promise<never> {
    if (await db.get('SELECT 1 FROM user_bans WHERE user_id=? AND banned=1', userId)) {
      throw new HttpError(403, 'account-banned', '该账号已被封禁，请联系管理员。')
    }
    throw new HttpError(409, 'identity-conflict', '账号已不存在或会话已失效，请重新登录。')
  }

  async function createSession(request: Request, userId: number, email?: { uid: string; expiresAt: number }): Promise<string> {
    const at = now(), token = randomToken(), oldToken = cookies(request).hs_session
    const tokenHash = await sha256Text(token)
    const duration = email ? Math.min(3600, Math.floor((email.expiresAt - at.getTime()) / 1000)) : SESSION_SECONDS
    if (duration <= 0) throw new HttpError(401, 'email-expired', '邮箱登录已过期，请重新登录。')
    // Install the replacement and retire the old session in one transaction.
    // A rejected target account must leave the browser's current session usable.
    const statements = [
      stmt('DELETE FROM sessions WHERE expires_at <= ?', at.toISOString()),
      stmt(`INSERT INTO sessions(token_hash,user_id,created_at,expires_at)
        SELECT ?,id,?,? FROM users WHERE id=? AND NOT EXISTS (SELECT 1 FROM user_bans b WHERE b.user_id=users.id AND b.banned=1)`,
      tokenHash, at.toISOString(), new Date(at.getTime() + duration * 1000).toISOString(), userId),
    ]
    if (email) statements.push(stmt(`INSERT INTO email_auth_sessions(token_hash,user_id,firebase_uid)
      SELECT token_hash,user_id,? FROM sessions WHERE token_hash=?`, email.uid, tokenHash))
    if (validToken(oldToken)) statements.push(stmt(`DELETE FROM sessions WHERE token_hash=?
      AND EXISTS (SELECT 1 FROM sessions WHERE token_hash=?)`, await sha256Text(oldToken), tokenHash))
    statements.push(stmt('DELETE FROM email_auth_sessions WHERE NOT EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash=email_auth_sessions.token_hash)'))
    await db.batch(statements)
    if (!await db.get('SELECT 1 FROM sessions WHERE token_hash=?', tokenHash)) return sessionUnavailable(userId)
    return setCookie('hs_session', token, { maxAge: duration, secure: secure(request) })
  }

  async function hmacHex(value: string): Promise<string> {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(config.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  }

  async function bumpRate(bucket: string, date: string, max: number): Promise<void> {
    await db.run('INSERT INTO rate(key,day,count) VALUES(?,?,1) ON CONFLICT(key,day) DO UPDATE SET count=count+1', bucket, date)
    const row = await db.get<{ count: number }>('SELECT count FROM rate WHERE key=? AND day=?', bucket, date)
    if ((row?.count ?? 0) > max) throw new HttpError(429, 'rate-limited', '请求过于频繁，请稍后再试。')
  }

  async function start(request: Request, providerValue: string, clientIp?: string): Promise<Response> {
    const provider = providerName(providerValue)
    if (!providers()[provider]) throw new HttpError(404, 'provider-not-configured', '这个站点还没有配置此登录方式。')
    const requestUrl = new URL(request.url)
    const canonical = canonicalPublicOrigin(request)
    const params = requestUrl.searchParams
    // Legacy workers.dev OAuth entry GET navigates to the canonical public origin FIRST,
    // without creating any oauth_transactions row or setting any cookie on the legacy domain.
    if (isLegacyWorkersOrigin(requestUrl, canonical)) {
      const safeBack = safeReturn(params.get('return'))
      const next = new URL(`/api/auth/${provider}`, canonical.origin)
      next.searchParams.set('return', safeBack)
      if (params.get('switch') === '1') next.searchParams.set('switch', '1')
      return redirect(next.href, [])
    }
    const callback = callbackUrl(request, provider)
    const at = now()
    const window15m = Math.floor(at.getTime() / (15 * 60 * 1000))
    const date = at.toISOString().slice(0, 10)
    await bumpRate(`oauth-start:${await hmacHex(`${window15m}|${clientIp || 'unknown'}`)}`, date, 60)
    const state = randomToken(), browser = randomToken(), codeVerifier = randomToken(), nonce = randomToken()
    const expires = new Date(at.getTime() + TRANSACTION_SECONDS * 1000)
    const target = await buildAuthorizationUrl(provider, config, { callbackUrl: callback, state, codeVerifier, nonce, selectAccount: params.get('switch') === '1' })
    const previousBrowser = cookies(request).hs_oauth
    const statements = [stmt('DELETE FROM oauth_transactions WHERE expires_at <= ?', at.toISOString())]
    // A fresh authorization intentionally replaces the one pending in this browser.
    if (validToken(previousBrowser)) statements.push(stmt('DELETE FROM oauth_transactions WHERE browser_hash=?', await sha256Text(previousBrowser)))
    statements.push(stmt(`INSERT INTO oauth_transactions(state_hash,browser_hash,provider,code_verifier,nonce,return_path,callback_url,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?)`, await sha256Text(state), await sha256Text(browser), provider, codeVerifier, nonce, safeReturn(params.get('return')), callback, at.toISOString(), expires.toISOString()))
    await db.batch(statements)
    return redirect(target, [browserCookie(request, browser, TRANSACTION_SECONDS)])
  }

  async function identityUser(profile: Omit<OAuthProfile, 'provider'> & { provider: OAuthProvider | 'firebase' }): Promise<User> {
    const at = now().toISOString()
    const find = () => db.get<User>(`${USER_SELECT} JOIN auth_identities a ON a.user_id=u.id WHERE a.provider=? AND a.subject=?`, profile.provider, profile.subject)
    let user = await find()
    for (let attempt = 0; !user && attempt < 5; attempt++) {
      // Handles are display routes, never proof of provider identity or authority.
      let handle = profile.provider === 'github' && !profile.login.toLowerCase().startsWith('dev-') ? profile.login : `${profile.provider}-${randomToken(9).toLowerCase()}`
      if (attempt || await db.get('SELECT id FROM users WHERE lower(login)=lower(?)', handle)) handle = `${profile.provider}-${randomToken(12).toLowerCase()}`
      const numeric = Number(profile.subject)
      const legacyGithub = profile.provider === 'github' && Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null
      try {
        await db.batch([
          ...newUserStatements({ githubId: legacyGithub, login: handle, name: profile.displayName, avatarUrl: profile.avatarUrl, createdAt: at }),
          stmt(`INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at)
            SELECT ?,?,id,?,?,? FROM users WHERE login=? ON CONFLICT(provider,subject) DO NOTHING`, profile.provider, profile.subject, profile.login, at, at, handle),
          stmt('DELETE FROM users WHERE login=? AND NOT EXISTS(SELECT 1 FROM auth_identities WHERE user_id=users.id)', handle),
        ])
      } catch (error) {
        // Another request may have won either the identity or the handle concurrently.
        user = await find()
        if (!user && !(error instanceof Error && /unique|constraint/i.test(error.message))) throw error
      }
      user ??= await find()
    }
    if (!user) throw new HttpError(503, 'identity-conflict', '登录暂时无法完成，请重试。')
    // Check bans BEFORE mutating profile fields or login timestamps.
    if (await db.get('SELECT 1 FROM user_bans WHERE user_id=? AND banned=1', user.id)) {
      throw new HttpError(403, 'account-banned', '该账号已被封禁，请联系管理员。')
    }
    await db.batch([
      stmt('UPDATE auth_identities SET provider_login=?,last_login_at=? WHERE provider=? AND subject=? AND user_id=?', profile.login, at, profile.provider, profile.subject, user.id),
      // Preserve a previously published account handle, including after provider renames.
      stmt('UPDATE users SET name=?,avatar_url=? WHERE id=?', profile.displayName, profile.avatarUrl, user.id),
    ])
    const current = await find()
    if (!current) throw new HttpError(503, 'identity-conflict', '登录暂时无法完成，请重试。')
    return current
  }

  async function callback(request: Request, providerValue: string): Promise<Response> {
    const provider = providerName(providerValue), url = new URL(request.url)
    const clear = browserCookie(request, '', 0)
    let back = '/me/'
    const fail = (code: string, stage?: string, httpStatus?: number) => redirect(failurePath(back, code, stage, httpStatus), [clear])
    if (!providers()[provider]) return fail('not-configured')
    let callback: string
    try { callback = callbackUrl(request, provider) } catch { return fail('not-configured') }
    const state = url.searchParams.get('state'), browser = cookies(request).hs_oauth
    if (!validToken(state ?? undefined) || !validToken(browser) || url.searchParams.getAll('state').length !== 1) return fail('state')
    const stateHash = await sha256Text(state!), browserHash = await sha256Text(browser), at = now().toISOString()
    const transaction = await db.get<Transaction>('SELECT * FROM oauth_transactions WHERE state_hash=? AND browser_hash=? AND provider=? AND callback_url=? AND expires_at>?', stateHash, browserHash, provider, callback, at)
    if (!transaction) return fail('state')
    // Read then atomic conditional DELETE: even two requests reading the row cannot both consume it.
    const consumed = await db.run('DELETE FROM oauth_transactions WHERE state_hash=? AND browser_hash=? AND provider=? AND callback_url=? AND expires_at>?', stateHash, browserHash, provider, callback, at)
    if (consumed.changes !== 1) return fail('state')
    back = safeReturn(transaction.return_path)
    const code = url.searchParams.get('code')
    if (url.searchParams.has('error') || !code || code.length > 2048 || url.searchParams.getAll('code').length !== 1) return fail('denied')
    let stage = 'provider'
    try {
      const profile = await exchangeAuthorizationCode(provider, config, { code, callbackUrl: callback, codeVerifier: transaction.code_verifier, nonce: transaction.nonce }, { fetch: options.fetch ?? fetch, now: () => now().getTime() })
      stage = 'account'
      const user = await identityUser(profile)
      stage = 'session'
      return redirect(back, [clear, await createSession(request, user.id)])
    } catch (error) {
      if (error instanceof HttpError && error.code === 'account-banned') return fail('account-banned')
      // Upstream tokens, codes and raw error bodies never reach clients or application logs.
      return fail('oauth-failed', error instanceof OAuthProviderError ? error.stage ?? stage : stage, error instanceof OAuthProviderError ? error.httpStatus : undefined)
    }
  }

  async function cancelPending(request: Request): Promise<string> {
    const browser = cookies(request).hs_oauth
    if (validToken(browser)) await db.run('DELETE FROM oauth_transactions WHERE browser_hash=?', await sha256Text(browser))
    return browserCookie(request, '', 0)
  }

  async function logout(request: Request): Promise<Response> {
    const token = cookies(request).hs_session
    if (validToken(token)) await db.run('DELETE FROM sessions WHERE token_hash=?', await sha256Text(token))
    if (validToken(token)) await db.run('DELETE FROM email_auth_sessions WHERE token_hash=?', await sha256Text(token))
    return withCookies(json({ ok: true }), [await cancelPending(request), setCookie('hs_session', '', { maxAge: 0, secure: secure(request) })])
  }

  async function emailRate(action: string, email: string, clientIp?: string) {
    const at = now()
    const date = at.toISOString().slice(0, 10)
    const ip = clientIp || 'unknown'
    if (action === 'login') {
      // Login uses a per-IP daily limit + 15-minute (ip, email) window so an attacker cannot lock out a victim's email globally for 24h.
      const window15m = Math.floor(at.getTime() / (15 * 60 * 1000))
      await bumpRate(`email-auth:${await hmacHex(`${date}|login|ip|${ip}`)}`, date, 100)
      await bumpRate(`email-auth:${await hmacHex(`${window15m}|login|ip-email|${ip}|${email}`)}`, date, 15)
      return
    }
    for (const [kind, value, max] of [['ip', ip, 100], ['email', email, 10]] as const) {
      await bumpRate(`email-auth:${await hmacHex(`${date}|${action}|${kind}|${value}`)}`, date, max)
    }
  }
  const emailFailure = (error: unknown): never => {
    if (error instanceof FirebaseAuthError && error.code === 'unavailable') throw new HttpError(503, 'email-unavailable', '邮箱登录服务暂时不可用，请稍后再试。')
    throw new HttpError(401, 'email-login-failed', '邮箱或密码有误，或此账号暂时无法登录。')
  }
  async function emailAction(request: Request, action: string, clientIp?: string, info?: RequestInfo): Promise<Response> {
    if (!firebase.enabled) throw new HttpError(404, 'provider-not-configured', '这个站点还没有配置此登录方式。')
    if (!['register', 'login', 'resend', 'reset'].includes(action)) throw new HttpError(404, 'not-found', '没有这个接口。')
    if (!secure(request) && !isLocalHost(request, info)) throw new HttpError(403, 'email-https', '邮箱密码登录需要 HTTPS 连接。')
    const body = await emailBody(request)
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (action !== 'reset' && (!password || password.length > 128)) || (action === 'register' && password.length < 8)) throw new HttpError(400, 'email-input', '请填写有效邮箱和密码；注册密码至少 8 位。')
    await emailRate(action, email, clientIp)
    const generic = () => json({ ok: true, message: '如果该邮箱可以接收此操作的邮件，请检查收件箱和垃圾邮件。' }, 202)
    if (action === 'login') {
      let result: Awaited<ReturnType<typeof firebase.signIn>>
      try { result = await firebase.signIn(email, password) } catch (error) { return emailFailure(error) }
      const identity = result.identity
      const user = await identityUser({ provider: 'firebase', subject: identity.uid, login: 'email', displayName: '邮箱用户', avatarUrl: null })
      user.auth_email_uid = identity.uid; user.auth_email_verified = identity.emailVerified
      return withCookies(json({ user: userJson(user), emailAuth: { idToken: result.idToken, expiresAt: identity.expiresAt, emailVerified: identity.emailVerified } }), [await createSession(request, user.id, identity)])
    }
    try {
      if (action === 'reset') await firebase.sendPasswordReset(email)
      else if (action === 'register') {
        const result = await firebase.register(email, password)
        await firebase.sendVerification(result.idToken)
      } else {
        const result = await firebase.signIn(email, password)
        if (!result.identity.emailVerified) await firebase.sendVerification(result.idToken)
      }
    } catch (error) {
      // Duplicate, missing and incorrect credentials all produce the same response.
      if (!(error instanceof FirebaseAuthError) || !['email-exists', 'invalid-credentials'].includes(error.code)) {
        throw new HttpError(503, 'email-unavailable', '邮箱服务暂时不可用，请稍后再试。')
      }
    }
    return generic()
  }
  async function reauthEmailForDeletion(request: Request, user: User, password: unknown, clientIp?: string, info?: RequestInfo): Promise<{ idToken: string; uid: string } | null> {
    if (!user.auth_email_uid) return null
    if (typeof password !== 'string' || !password || password.length > 128) throw new HttpError(409, 'email-reauth-required', '删除邮箱账号前，请再次输入当前密码。')
    if (!secure(request) && !isLocalHost(request, info)) throw new HttpError(403, 'email-https', '邮箱密码登录需要 HTTPS 连接。')
    await emailRate('delete', user.auth_email ?? '', clientIp)
    try {
      const result = await firebase.signIn(user.auth_email!, password)
      if (result.identity.uid !== user.auth_email_uid || result.identity.authTime < Math.floor(now().getTime() / 1000) - 300) throw new FirebaseAuthError('invalid-credentials')
      return { idToken: result.idToken, uid: result.identity.uid }
    } catch (error) { return emailFailure(error) }
  }

  async function deleteEmailIdentity(idToken: string): Promise<void> {
    try {
      await firebase.deleteAccount(idToken)
    } catch (error) { emailFailure(error) }
  }

  async function deleteEmailAccount(request: Request, user: User, password: unknown, clientIp?: string, info?: RequestInfo) {
    const reauth = await reauthEmailForDeletion(request, user, password, clientIp, info)
    if (reauth) await deleteEmailIdentity(reauth.idToken)
  }

  /**
   * Look up a local user whose session cookie is still valid and whose remote identity deletion
   * has already succeeded (`status = 'remote-deleted'`, not banned, dev-host guarded).
   */
  async function pendingDeletionSessionUser(request: Request, info?: RequestInfo): Promise<User | null> {
    const token = cookies(request).hs_session
    if (!validToken(token)) return null
    const tokenHash = await sha256Text(token)
    const user = await db.get<User>(
      `${USER_SELECT}
       JOIN sessions s ON s.user_id = u.id
       JOIN account_deletion_jobs j ON j.user_id = u.id
       WHERE s.token_hash = ? AND s.expires_at > ?
         AND j.status = 'remote-deleted'
         AND NOT EXISTS (SELECT 1 FROM user_bans b WHERE b.user_id = u.id AND b.banned = 1)`,
      tokenHash, now().toISOString(),
    )
    if (user?.dev && (!config.devLogin || !isLocalHost(request, info))) return null
    return user
  }

  return {
    start, callback, session, createSession, logout, cancelPending, isAdmin, userJson, providers,
    emailAction, deleteEmailAccount, reauthEmailForDeletion, deleteEmailIdentity, pendingDeletionSessionUser,
  }
}
