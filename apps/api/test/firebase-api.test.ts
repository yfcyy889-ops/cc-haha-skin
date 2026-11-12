import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../src/app.ts'
import type { Blobs, Config } from '../src/types.ts'
// @ts-ignore plain JS storage adapter
import { openSqlite } from '../node/storage.mjs'

const ORIGIN = 'https://skin.example', AT = 1793422800
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const jwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'email-api-key', alg: 'RS256', use: 'sig' }
const blobs: Blobs = { put: async () => {}, get: async () => null, delete: async () => {} }
function setup(config: Partial<Config> = {}) {
  const db = openSqlite(':memory:')
  let uid = 'email-person', email = 'person@example.com', verified = true, disabled = false, validSince = AT, passwordAt = AT * 1000, deleted = false, fail = '', signupExists = false, time = AT
  const calls: { url: string; body: any }[] = []
  let lookupHook: (() => Promise<void>) | undefined
  async function jwt() {
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
    const body = `${enc({ alg: 'RS256', kid: 'email-api-key' })}.${enc({ aud: 'skin-project', iss: 'https://securetoken.google.com/skin-project', sub: uid, iat: time, auth_time: time, exp: time + 3600, email, email_verified: verified, firebase: { sign_in_provider: 'password' } })}`
    return `${body}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(body))).toString('base64url')}`
  }
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input), body = init?.body && String(init.body).startsWith('{') ? JSON.parse(String(init.body)) : null
    calls.push({ url, body })
    if (url.includes('/jwk/')) return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=300' } })
    if (url === 'https://github.com/login/oauth/access_token') return Response.json({ access_token: 'oauth-secret', token_type: 'bearer' })
    if (url === 'https://api.github.com/user') return Response.json({ id: 42, login: 'owner', email, name: 'Existing GitHub' })
    if (fail && url.includes(fail)) return Response.json({ error: { message: 'RAW PRIVATE UPSTREAM' } }, { status: 503 })
    if (url.includes('accounts:lookup')) { await lookupHook?.(); return Response.json({ users: deleted ? [] : [{ localId: uid, email, emailVerified: verified, disabled, validSince: String(validSince), passwordUpdatedAt: passwordAt }] }) }
    if (url.includes('signUp') && signupExists) return Response.json({ error: { message: 'EMAIL_EXISTS' } }, { status: 400 })
    if (url.includes('signInWithPassword') || url.includes('signUp')) {
      if (body.password === 'wrong') return Response.json({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }, { status: 400 })
      return Response.json({ localId: uid, idToken: await jwt(), refreshToken: 'PRIVATE-REFRESH-SECRET', expiresIn: '3600' })
    }
    if (url.includes('accounts:delete')) deleted = true
    return Response.json({})
  }
  const app = createApp({ db, blobs, fetch: fetcher, now: () => new Date(time * 1000), config: { secret: 'test-email-hmac-secret', devLogin: false, adminLogins: [], publicOrigin: ORIGIN, firebaseApiKey: 'public-key', firebaseProjectId: 'skin-project', ...config } })
  function browser() {
    let cookie = '', idToken = ''
    async function call(method: string, path: string, body?: unknown, includeToken = true, origin = ORIGIN) {
      const headers = new Headers({ origin, 'content-type': 'application/json' })
      if (cookie) headers.set('cookie', cookie)
      if (idToken && includeToken) headers.set('authorization', `Bearer ${idToken}`)
      const response = await app.fetch(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { clientIp: '203.0.113.21' })
      const value = response.headers.getSetCookie().find(c => c.startsWith('hs_session='))
      if (value) cookie = value.split(';')[0]
      return response
    }
    async function login() {
      const response = await call('POST', '/api/auth/email/login', { email, password: 'private password' })
      const result = await response.clone().json() as any
      assert.equal(response.status, 200, JSON.stringify(result))
      idToken = result.emailAuth?.idToken ?? ''
      return { response, result }
    }
    const me = async () => (await (await call('GET', '/api/me')).json() as any).user
    return { call, login, me, token: () => idToken, setToken: (value: string) => { idToken = value }, cookie: () => cookie }
  }
  return { db, app, calls, browser, jwt, onLookup: (hook: () => Promise<void>) => { lookupHook = hook }, state: (values: { uid?: string; email?: string; verified?: boolean; disabled?: boolean; validSince?: number; passwordAt?: number; deleted?: boolean; fail?: string; signupExists?: boolean; time?: number }) => {
    uid = values.uid ?? uid; email = values.email ?? email; verified = values.verified ?? verified; disabled = values.disabled ?? disabled; validSince = values.validSince ?? validSince; passwordAt = values.passwordAt ?? passwordAt; deleted = values.deleted ?? deleted; fail = values.fail ?? fail; signupExists = values.signupExists ?? signupExists; time = values.time ?? time
  } }
}

test('email defaults off and complete configuration advertises all four independent methods', async () => {
  const s = setup({ firebaseApiKey: undefined }), enabled = setup({ githubClientId: 'gh', githubClientSecret: 's', googleClientId: 'g', googleClientSecret: 's', xClientId: 'x', xClientSecret: 's' })
  try {
    assert.equal((await (await s.browser().call('GET', '/api/health')).json() as any).providers.email, false)
    assert.equal((await s.browser().call('POST', '/api/auth/email/login', { email: 'person@example.com', password: 'password' })).status, 404)
    assert.deepEqual((await (await enabled.browser().call('GET', '/api/health')).json() as any).providers, { github: true, google: true, x: true, email: true })
    assert.equal(s.calls.length, 0)
  } finally { s.db.close(); enabled.db.close() }
})
test('registration requests a Firebase verification email without creating a local user or session', async () => {
  const s = setup()
  try {
    const response = await s.browser().call('POST', '/api/auth/email/register', { email: 'person@example.com', password: 'private password' })
    assert.equal(response.status, 202)
    assert.ok(s.calls.some(c => c.body?.requestType === 'VERIFY_EMAIL'))
    assert.equal(response.headers.get('set-cookie'), null)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM users')).n, 0)
    s.state({ signupExists: true })
    const duplicate = await s.browser().call('POST', '/api/auth/email/register', { email: 'person@example.com', password: 'private password' })
    assert.deepEqual(await duplicate.json(), await response.json())
  } finally { s.db.close() }
})
test('email login binds uid and hashed cookie for at most one hour without persisted secrets', async () => {
  const s = setup()
  try {
    const client = s.browser(), { response, result } = await client.login()
    assert.equal(response.status, 200)
    assert.match(response.headers.get('set-cookie')!, /Max-Age=3600/)
    assert.match(response.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax/)
    assert.equal(result.user.emailVerified, true)
    assert.deepEqual(result.user.providers, ['firebase'])
    assert.equal(result.user.admin, false)
    assert.equal(result.emailAuth.expiresAt, (AT + 3600) * 1000)
    assert.equal((await client.me()).id, result.user.id)
    assert.equal((await (await client.call('GET', '/api/me', undefined, false)).json() as any).user, null)
    for (const table of ['users', 'auth_identities', 'sessions', 'email_auth_sessions', 'rate']) {
      const rows = JSON.stringify(await s.db.all(`SELECT * FROM ${table}`))
      for (const secret of ['private password', 'PRIVATE-REFRESH-SECRET', client.token(), client.cookie().split('=')[1]]) assert.equal(rows.includes(secret), false)
    }
  } finally { s.db.close() }
})
test('email account switching preserves the old cookie on bad credentials and rotates both credentials on success', async () => {
  const s = setup()
  try {
    const client = s.browser(), { result: first } = await client.login()
    const oldCookie = client.cookie(), oldToken = client.token()
    const failed = await client.call('POST', '/api/auth/email/login', { email: 'other@example.com', password: 'wrong' })
    assert.equal(failed.status, 401)
    assert.equal(failed.headers.get('set-cookie'), null)
    assert.equal((await client.me()).id, first.user.id)

    s.state({ uid: 'another-person', email: 'other@example.com' })
    const { result: second } = await client.login()
    assert.notEqual(second.user.id, first.user.id)
    assert.notEqual(client.cookie(), oldCookie)
    assert.notEqual(client.token(), oldToken)
    assert.equal((await client.me()).id, second.user.id)

    s.state({ uid: 'email-person', email: 'person@example.com' })
    const replay = await s.app.fetch(new Request(ORIGIN + '/api/me', { headers: { cookie: oldCookie, authorization: `Bearer ${oldToken}` } }))
    assert.equal((await replay.json() as { user: unknown }).user, null)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM email_auth_sessions')).n, 1)
  } finally { s.db.close() }
})
test('Firebase identity never merges with an existing GitHub account that shares email', async () => {
  const s = setup({ githubClientId: 'gh', githubClientSecret: 's' })
  try {
    const browser = s.browser(), start = await browser.call('GET', '/api/auth/github')
    const transaction = new URL(start.headers.get('location')!), oauthCookie = start.headers.getSetCookie().find(c => c.startsWith('hs_oauth='))!.split(';')[0]
    const callback = await s.app.fetch(new Request(`${ORIGIN}/api/auth/github/callback?code=good&state=${transaction.searchParams.get('state')}`, { headers: { cookie: oauthCookie } }))
    assert.equal(callback.status, 302)
    const github = await s.db.get("SELECT user_id FROM auth_identities WHERE provider='github'")
    const email = (await s.browser().login()).result.user
    assert.notEqual(email.id, github.user_id)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM users')).n, 2)
  } finally { s.db.close() }
})
test('a different valid Firebase uid cannot take over the cookie account', async () => {
  const s = setup()
  try { const client = s.browser(); await client.login(); s.state({ uid: 'another-person' }); client.setToken(await s.jwt()); assert.equal(await client.me(), null) } finally { s.db.close() }
})
for (const [name, state] of Object.entries({ disabled: { disabled: true }, deleted: { deleted: true }, revoked: { validSince: AT + 1 }, passwordReset: { passwordAt: (AT + 2) * 1000 }, expired: { time: AT + 3601 } })) {
  test(`live email sessions stop after ${name}`, async () => {
    const s = setup()
    try { const client = s.browser(); await client.login(); s.state(state); assert.equal(await client.me(), null) } finally { s.db.close() }
  })
}
test('unverified users can see their account but cannot like or publish', async () => {
  const s = setup()
  try {
    s.state({ verified: false })
    const client = s.browser(); await client.login()
    assert.equal((await client.me()).emailVerified, false)
    for (const [method, path] of [['PUT', '/api/themes/official-foo/like'], ['POST', '/api/submissions']]) {
      const response = await client.call(method, path, {})
      assert.equal(response.status, 403)
      assert.equal((await response.json() as any).error, 'email-unverified')
    }
    assert.equal((await client.call('POST', '/api/auth/logout', {})).status, 200)
  } finally { s.db.close() }
})
test('reset and resend have generic responses and use only hashed rate identifiers', async () => {
  const s = setup()
  try {
    const browser = s.browser(), reset = await browser.call('POST', '/api/auth/email/reset', { email: 'person@example.com' })
    const resend = await browser.call('POST', '/api/auth/email/resend', { email: 'person@example.com', password: 'wrong' })
    assert.equal(reset.status, 202); assert.equal(resend.status, 202)
    assert.ok(s.calls.some(c => c.body?.requestType === 'PASSWORD_RESET'))
    const rates = JSON.stringify(await s.db.all('SELECT * FROM rate'))
    assert.equal(rates.includes('person@example.com'), false); assert.equal(rates.includes('203.0.113.21'), false)
    let last = reset
    for (let n = 0; n < 11; n++) last = await browser.call('POST', '/api/auth/email/reset', { email: 'person@example.com' })
    assert.equal(last.status, 429)
  } finally { s.db.close() }
})
test('upstream failures do not expose private details and payload and origin limits fail closed', async () => {
  const s = setup()
  try {
    s.state({ fail: 'signInWithPassword' })
    const client = s.browser(), response = await client.call('POST', '/api/auth/email/login', { email: 'person@example.com', password: 'password' })
    assert.equal(response.status, 503); assert.equal((await response.text()).includes('RAW PRIVATE'), false)
    assert.equal((await client.call('POST', '/api/auth/email/reset', { email: 'person@example.com', extra: 'x'.repeat(5000) })).status, 413)
    assert.equal((await client.call('POST', '/api/auth/email/reset', { email: 'person@example.com', extra: '中'.repeat(1500) })).status, 413)
    assert.equal((await client.call('POST', '/api/auth/email/reset', { email: 'person@example.com' }, true, 'https://evil.example')).status, 403)
  } finally { s.db.close() }
})
test('old email sessions cannot block reset, a new login, or local logout during lookup failure', async () => {
  const s = setup()
  try {
    const client = s.browser(); await client.login(); s.state({ fail: 'accounts:lookup' })
    assert.equal((await client.call('POST', '/api/auth/email/reset', { email: 'person@example.com' })).status, 202)
    const response = await client.call('POST', '/api/auth/logout', {})
    assert.equal(response.status, 200)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM sessions')).n, 0)
  } finally { s.db.close() }
})
test('email deletion requires a fresh matching password and upstream delete success', async () => {
  const s = setup()
  try {
    const client = s.browser(), { result } = await client.login(), confirm = result.user.login
    assert.equal((await client.call('DELETE', '/api/me', { confirm })).status, 409)
    assert.equal((await client.call('DELETE', '/api/me', { confirm, password: 'wrong' })).status, 401)
    s.state({ fail: 'accounts:delete' })
    assert.equal((await client.call('DELETE', '/api/me', { confirm, password: 'private password' })).status, 503)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM users')).n, 1)
    s.state({ fail: '' })
    assert.equal((await client.call('DELETE', '/api/me', { confirm, password: 'private password' })).status, 200)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM users')).n, 0)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM email_auth_sessions')).n, 0)
    assert.equal(await client.me(), null)
  } finally { s.db.close() }
})


test('a locally banned email account cannot sign in or reuse its old credentials', async () => {
  const s = setup()
  try {
    const client = s.browser(), { result } = await client.login()
    await s.db.run('INSERT INTO user_bans VALUES(?,1,?,?,?,NULL)', result.user.id, 'PRIVATE REASON', new Date(AT * 1000).toISOString(), new Date(AT * 1000).toISOString())
    assert.equal(await client.me(), null)
    const denied = await client.call('POST', '/api/auth/email/login', { email: 'person@example.com', password: 'private password' })
    assert.equal(denied.status, 403)
    assert.deepEqual(await denied.json(), { error: 'account-banned', message: '该账号已被封禁，请联系管理员。' })
    assert.equal(denied.headers.get('set-cookie'), null)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM sessions')).n, 0)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM email_auth_sessions')).n, 0)
    assert.equal((await client.call('POST', '/api/auth/email/reset', { email: 'person@example.com' })).status, 202)
    await s.db.run('UPDATE user_bans SET banned=0 WHERE user_id=?', result.user.id)
    assert.equal(await client.me(), null)
    assert.equal((await client.login()).result.user.id, result.user.id)
  } finally { s.db.close() }
})

test('email authorization rechecks local revocation after the remote identity lookup awaits', async () => {
  const s = setup()
  try {
    const client = s.browser(), { result } = await client.login()
    let banned = false
    s.onLookup(async () => {
      if (!banned) {
        banned = true
        await s.db.run('INSERT INTO user_bans VALUES(?,1,?,?,?,NULL)', result.user.id, 'race reason', new Date(AT * 1000).toISOString(), new Date(AT * 1000).toISOString())
      }
    })
    assert.equal(await client.me(), null)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM email_auth_sessions')).n, 0)
  } finally { s.db.close() }
})
