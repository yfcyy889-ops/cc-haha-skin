import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../src/app.ts'
import { SCHEMA } from '../src/schema.ts'
import { randomToken, sha256Text } from '../src/http.ts'
import type { Blobs, Config } from '../src/types.ts'
// @ts-ignore — plain JS storage adapter
import { openSqlite } from '../node/storage.mjs'

const ORIGIN = 'https://skin.example'
const AT = new Date('2026-10-31T05:00:00.000Z')
const configured: Partial<Config> = { githubClientId: 'gh-client', githubClientSecret: 'gh-secret', googleClientId: 'google-client', googleClientSecret: 'google-secret', xClientId: 'x-client', xClientSecret: 'x-secret' }
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const jwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'http-key', alg: 'RS256', use: 'sig' }
const blobs: Blobs = { put: async () => {}, get: async () => null, delete: async () => {} }
async function jwt(nonce: string) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${encode({ alg: 'RS256', kid: 'http-key' })}.${encode({ iss: 'https://accounts.google.com', aud: 'google-client', sub: 'google-person', nonce, iat: AT.getTime() / 1000, exp: AT.getTime() / 1000 + 3600, name: 'owner', email: 'same@example.com', email_verified: true })}`
  return `${body}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(body))).toString('base64url')}`
}

function setup(options: { config?: Partial<Config>; invalidNonce?: boolean; origin?: string } = {}) {
  const db = openSqlite(':memory:')
  const hostOrigin = options.origin ?? ORIGIN
  let nonce = '', exchanges = 0
  const fetcher: typeof fetch = async (input, init) => {
    const target = String(input)
    if (target === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=300' } })
    if (target.includes('/token') || target.includes('access_token')) {
      exchanges++
      const params = new URLSearchParams(String(init?.body))
      assert.match(params.get('code_verifier')!, /^[A-Za-z0-9_-]{43}$/)
      assert.equal(params.get('grant_type'), 'authorization_code')
      return Response.json({ access_token: 'private-access', token_type: 'bearer', ...(target === 'https://oauth2.googleapis.com/token' ? { id_token: await jwt(options.invalidNonce ? 'different-nonce' : nonce) } : {}) })
    }
    if (target === 'https://api.github.com/user') return Response.json({ id: 42, login: 'owner', name: 'GitHub Owner', email: 'same@example.com' })
    if (target.startsWith('https://api.x.com/2/users/me')) return Response.json({ data: { id: '10000000000000000001', username: 'owner', name: 'X Owner' } })
    throw new Error('Unexpected provider endpoint')
  }
  const app = createApp({ db, blobs, config: { adminLogins: ['owner'], devLogin: false, secret: 'http-test-secret', publicOrigin: ORIGIN, ...options.config }, now: () => AT, fetch: fetcher })
  const raw = (method: string, path: string, cookie = '', body?: unknown, origin = hostOrigin) => {
    const headers = new Headers()
    if (cookie) headers.set('cookie', cookie)
    if (method !== 'GET') headers.set('origin', origin)
    if (body !== undefined) headers.set('content-type', 'application/json')
    return app.fetch(new Request(hostOrigin + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }))
  }
  function browser() {
    const jar = new Map<string, string>()
    const cookie = () => [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
    async function call(method: string, path: string, body?: unknown, origin = hostOrigin) {
      const response = await raw(method, path, cookie(), body, origin)
      for (const value of response.headers.getSetCookie()) {
        const [pair] = value.split(';'), at = pair.indexOf('='), name = pair.slice(0, at), content = pair.slice(at + 1)
        if (content) jar.set(name, content); else jar.delete(name)
      }
      return response
    }
    async function start(provider: string) {
      const response = await call('GET', `/api/auth/${provider}?return=/submit/`)
      assert.equal(response.status, 302)
      const url = new URL(response.headers.get('location')!)
      nonce = url.searchParams.get('nonce') ?? ''
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
      assert.equal(url.searchParams.get('redirect_uri'), `${hostOrigin}/api/auth/${provider}/callback`)
      return `/api/auth/${provider}/callback?code=good&state=${url.searchParams.get('state')}`
    }
    async function me() { return (await (await call('GET', '/api/me')).json() as { user: any }).user }
    return { call, start, me, cookie }
  }
  return { app, db, raw, browser, exchanges: () => exchanges }
}

test('health keeps GitHub compatibility and hides every unconfigured login including email', async () => {
  const s = setup()
  try {
    const health = await (await s.raw('GET', '/api/health')).json() as any
    assert.equal(health.github, false)
    assert.deepEqual(health.providers, { github: false, google: false, x: false, email: false })
    for (const provider of ['github', 'google', 'x', 'email']) assert.equal((await s.raw('GET', `/api/auth/${provider}`)).status, 404)
    assert.equal((await s.raw('POST', '/api/auth/google')).status, 405)
  } finally { s.db.close() }
})

test('HTTP GitHub, Google and X logins remain separate and only trusted GitHub usernames gain configured admin', async () => {
  const s = setup({ config: configured })
  try {
    const health = await (await s.raw('GET', '/api/health')).json() as any
    assert.equal(health.github, true)
    assert.deepEqual(health.providers, { github: true, google: true, x: true, email: false })
    const ids = new Set<number>()
    for (const provider of ['google', 'x', 'github']) {
      const client = s.browser()
      const result = await client.call('GET', await client.start(provider))
      assert.equal(result.headers.get('location'), '/submit/')
      const user = await client.me()
      assert.ok(user)
      ids.add(user.id)
      assert.deepEqual(user.providers, [provider])
      assert.equal(user.admin, provider === 'github')
      assert.equal((await client.call('GET', '/api/admin/queue')).status, provider === 'github' ? 200 : 403)
    }
    assert.equal(ids.size, 3)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM auth_identities')).n, 3)
  } finally { s.db.close() }
})

test('HTTP callbacks bind the browser and consume concurrent and later replays once', async () => {
  const s = setup({ config: configured })
  try {
    const client = s.browser(), callback = await client.start('x'), originalCookie = client.cookie()
    assert.match((await s.raw('GET', callback)).headers.get('location')!, /login_error=state/)
    assert.equal(s.exchanges(), 0)
    const replies = await Promise.all([s.raw('GET', callback, originalCookie), s.raw('GET', callback, originalCookie)])
    assert.equal(replies.filter(value => value.headers.getSetCookie().some(c => c.startsWith('hs_session='))).length, 1)
    assert.equal(s.exchanges(), 1)
    assert.match((await s.raw('GET', callback, originalCookie)).headers.get('location')!, /login_error=state/)
  } finally { s.db.close() }
})

test('HTTP provider denial, wrong Google nonce and unconfigured callbacks never establish sessions', async () => {
  const s = setup({ config: configured, invalidNonce: true })
  try {
    const client = s.browser()
    const callback = await client.start('google')
    assert.match((await client.call('GET', callback)).headers.get('location')!, /login_error=oauth-failed/)
    assert.equal(await client.me(), null)
    const denied = await client.start('x')
    assert.match((await client.call('GET', denied + '&error=access_denied')).headers.get('location')!, /login_error=denied/)
    assert.equal(await client.me(), null)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM users')).n, 0)
  } finally { s.db.close() }
  const disabled = setup()
  try { assert.match((await disabled.raw('GET', '/api/auth/google/callback?code=x&state=y')).headers.get('location')!, /login_error=not-configured/) }
  finally { disabled.db.close() }
})

test('HTTP logout rejects cross-site requests, keeps the valid session and revokes it on an authorized request', async () => {
  const s = setup({ config: configured })
  try {
    const client = s.browser()
    await client.call('GET', await client.start('google'))
    assert.ok(await client.me())
    assert.equal((await client.call('POST', '/api/auth/logout', undefined, 'https://evil.example')).status, 403)
    assert.ok(await client.me())
    assert.equal((await client.call('POST', '/api/auth/logout')).status, 200)
    assert.equal(await client.me(), null)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM sessions')).n, 0)
  } finally { s.db.close() }
})

test('HTTP migration preserves an existing GitHub user, ownership and session, and deletion clears identities and pending browser auth', async () => {
  const s = setup({ config: configured })
  try {
    for (const sql of SCHEMA) await s.db.run(sql)
    await s.db.run("INSERT INTO users(id,github_id,login,created_at) VALUES(77,42,'stable-owner',?)", AT.toISOString())
    await s.db.run("INSERT INTO themes(id,owner_id,created_at) VALUES('old-theme',77,?)", AT.toISOString())
    const token = randomToken()
    await s.db.run('INSERT INTO sessions VALUES(?,?,?,?)', await sha256Text(token), 77, AT.toISOString(), '2027-01-01T00:00:00.000Z')
    const user = (await (await s.raw('GET', '/api/me', `hs_session=${token}`)).json() as any).user
    assert.equal(user.id, 77)
    const client = s.browser()
    await client.call('GET', await client.start('github'))
    assert.equal((await client.me()).id, 77)
    assert.equal((await s.db.get("SELECT owner_id FROM themes WHERE id='old-theme'")).owner_id, 77)
    const pending = await client.start('github'), oldBrowser = client.cookie()
    assert.equal((await client.call('DELETE', '/api/me', { confirm: 'stable-owner' })).status, 200)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM auth_identities')).n, 0)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM oauth_transactions')).n, 0)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM sessions')).n, 0)
    assert.match((await s.raw('GET', pending, oldBrowser)).headers.get('location')!, /login_error=state/)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM users')).n, 0)
  } finally { s.db.close() }
})

test('HTTP development and OAuth logins share IDs that never reuse a deleted account number', async () => {
  const origin = 'http://127.0.0.1:5175'
  const s = setup({ origin, config: { ...configured, devLogin: true, publicOrigin: origin } })
  try {
    for (const sql of SCHEMA) await s.db.run(sql)
    await s.db.run("INSERT INTO users(id,login,created_at) VALUES(900,'legacy-user',?)", AT.toISOString())
    const firstClient = s.browser()
    assert.equal((await firstClient.call('POST', '/api/auth/dev', { login: 'first-person' })).status, 200)
    const first = await firstClient.me(), firstCookie = firstClient.cookie()
    assert.ok(first.id > 900)
    assert.equal((await firstClient.call('DELETE', '/api/me', { confirm: first.login })).status, 200)
    const nextClient = s.browser()
    assert.equal((await nextClient.call('POST', '/api/auth/dev', { login: 'second-person' })).status, 200)
    const second = await nextClient.me()
    assert.ok(second.id > first.id, 'development login must not reuse the deleted highest ID')
    assert.equal((await (await s.raw('GET', '/api/me', firstCookie)).json() as any).user, null)
    assert.equal((await nextClient.call('POST', '/api/auth/dev', { login: 'second-person' })).status, 200)
    assert.equal((await nextClient.me()).id, second.id)
    const oauthClient = s.browser()
    await oauthClient.call('GET', await oauthClient.start('github'))
    const oauth = await oauthClient.me(), oauthCookie = oauthClient.cookie()
    assert.ok(oauth.id > second.id)
    assert.equal((await oauthClient.call('DELETE', '/api/me', { confirm: oauth.login })).status, 200)
    const lastClient = s.browser()
    assert.equal((await lastClient.call('POST', '/api/auth/dev', { login: 'last-person' })).status, 200)
    assert.ok((await lastClient.me()).id > oauth.id, 'both login paths must preserve the same sequence after deletion')
    assert.equal((await (await s.raw('GET', '/api/me', oauthCookie)).json() as any).user, null)
    assert.equal((await s.db.get("SELECT id FROM users WHERE login='legacy-user'")).id, 900)
  } finally { s.db.close() }
})

test('Item 12: legacy workers.dev OAuth start redirects to canonical origin without writing tx/cookies while keeping strict callback and same-origin downloads', async () => {
  const CANONICAL = 'https://cc-haha-skin.com'
  const LEGACY = 'https://cc-haha-skin.cc-haha-skin.workers.dev'
  const s = setup({ origin: CANONICAL, config: { ...configured, publicOrigin: CANONICAL } })
  try {
    // 0. /api/health advertises canonical publicOrigin for frontend link building.
    const health = await (await s.app.fetch(new Request(`${LEGACY}/api/health`))).json() as { publicOrigin: string | null }
    assert.equal(health.publicOrigin, CANONICAL)

    // 1. Legacy workers.dev OAuth start GET redirects to canonical origin with safe return path,
    //    WITHOUT creating any oauth_transactions row or setting any cookie on workers.dev!
    const startLegacy = await s.app.fetch(new Request(`${LEGACY}/api/auth/google?return=${encodeURIComponent('/submit/?from=studio')}&switch=1`))
    assert.equal(startLegacy.status, 302)
    assert.equal(startLegacy.headers.get('location'), `${CANONICAL}/api/auth/google?return=%2Fsubmit%2F%3Ffrom%3Dstudio&switch=1`)
    assert.equal(startLegacy.headers.getSetCookie().length, 0, 'legacy redirect must not set cookies')
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM oauth_transactions')).n, 0, 'legacy redirect must not create oauth transaction')

    // 2. Unsafe return path on legacy domain is sanitized to /me/ before redirecting.
    for (const bad of ['https://evil.example/steal', '//evil.example/x', '/%5cevil.example']) {
      const res = await s.app.fetch(new Request(`${LEGACY}/api/auth/github?return=${encodeURIComponent(bad)}`))
      assert.equal(res.status, 302)
      assert.equal(res.headers.get('location'), `${CANONICAL}/api/auth/github?return=%2Fme%2F`)
      assert.equal(res.headers.getSetCookie().length, 0)
    }

    // 3. Following the redirect on canonical origin creates tx + cookie and completes login.
    const client = s.browser()
    const cbPath = await client.start('google')
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM oauth_transactions')).n, 1)

    // 4. Callback on legacy workers.dev STILL fails closed (never relaxes callback origin check).
    const badCallback = await s.app.fetch(new Request(`${LEGACY}${cbPath}`, { headers: { cookie: client.cookie() } }))
    assert.equal(badCallback.status, 302)
    assert.match(badCallback.headers.get('location')!, /login_error=not-configured/)
    assert.equal(badCallback.headers.getSetCookie().some(c => c.startsWith('hs_session=')), false)

    // 5. Completing callback on canonical origin succeeds; cross-origin POST remains 403.
    const okCallback = await client.call('GET', cbPath)
    assert.equal(okCallback.status, 302)
    assert.equal(okCallback.headers.get('location'), '/submit/')
    assert.ok(await client.me())
    const csrfBlocked = await s.app.fetch(new Request(`${CANONICAL}/api/auth/logout`, {
      method: 'POST', headers: { origin: LEGACY, cookie: client.cookie() },
    }))
    assert.equal(csrfBlocked.status, 403)

    // 6. Legacy domain API theme/pack reads stay 200 (NEVER redirect — old desktop managers require same-origin downloads).
    const listOnLegacy = await s.app.fetch(new Request(`${LEGACY}/api/themes`))
    assert.equal(listOnLegacy.status, 200)
    assert.equal(listOnLegacy.headers.get('location'), null)
  } finally { s.db.close() }
})
