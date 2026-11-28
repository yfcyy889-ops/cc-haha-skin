import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migrate, SCHEMA } from '../src/schema.ts'
import { createAuthService, migrateAuth } from '../src/auth-service.ts'
import { sha256Text } from '../src/http.ts'
import type { Config, Db, SqlValue, Statement, User } from '../src/types.ts'
import { d1, workerConfig, type D1Database, type D1PreparedStatement, type WorkerEnv } from '../worker/worker.ts'
// @ts-ignore — plain JS storage adapter
import { openSqlite } from '../node/storage.mjs'
// @ts-ignore — plain JS Node host
import { readSettings } from '../node/server.mjs'

const ORIGIN = 'https://skin.example'
const START = new Date('2026-10-31T00:00:00.000Z')
const config: Config = { githubClientId: 'gh-id', githubClientSecret: 'gh-secret', googleClientId: 'go-id', googleClientSecret: 'go-secret', xClientId: 'x-id', xClientSecret: 'x-secret', publicOrigin: ORIGIN, adminLogins: ['owner'], devLogin: false, secret: 'test-secret' }
const cookie = (response: Response, name: string) => response.headers.getSetCookie().find(value => value.startsWith(`${name}=`))?.split(';')[0] ?? ''
const request = (path: string, cookies = '', origin = ORIGIN) => new Request(origin + path, { headers: cookies ? { cookie: cookies } : {} })
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const jwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'service-key', alg: 'RS256', use: 'sig' }
async function googleJwt(nonce: string, subject: string) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const data = `${encode({ alg: 'RS256', kid: 'service-key' })}.${encode({ iss: 'https://accounts.google.com', aud: 'go-id', sub: subject, nonce, iat: START.getTime() / 1000, exp: START.getTime() / 1000 + 3600, name: 'owner', email: 'same@example.com', email_verified: true })}`
  return `${data}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(data))).toString('base64url')}`
}

async function setup(over: Partial<Config> = {}, legacyId?: number) {
  const db = openSqlite(':memory:')
  if (legacyId !== undefined) {
    await db.run(SCHEMA[0])
    await db.run("INSERT INTO users(id,login,created_at) VALUES(?,'legacy-user',?)", legacyId, START.toISOString())
  }
  await migrate(db)
  await migrateAuth(db)
  let time = new Date(START), githubId = 42, login = 'owner', googleSubject = 'google-person', nonce = ''
  const network: { url: string; body: URLSearchParams }[] = []
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input)
    network.push({ url, body: new URLSearchParams(String(init?.body ?? '')) })
    if (url === 'https://github.com/login/oauth/access_token' || url === 'https://api.x.com/2/oauth2/token') return Response.json({ access_token: 'private-access', refresh_token: 'private-refresh', token_type: 'bearer' })
    if (url === 'https://api.github.com/user') return Response.json({ id: githubId, login, name: 'GitHub Person', email: 'same@example.com', avatar_url: 'https://avatars.githubusercontent.com/u/42' })
    if (url.startsWith('https://api.x.com/2/users/me')) return Response.json({ data: { id: '18446744073709551601', username: login, name: 'X Person' } })
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'private-access', token_type: 'bearer', id_token: await googleJwt(nonce, googleSubject) })
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=300' } })
    throw new Error('Unexpected network request')
  }
  const auth = createAuthService({ db, config: { ...config, ...over }, fetch: fetcher, now: () => time })
  async function start(provider: 'github' | 'google' | 'x' = 'github', back = '/me/') {
    const response = await auth.start(request(`/api/auth/${provider}?return=${encodeURIComponent(back)}`), provider)
    const url = new URL(response.headers.get('location')!)
    nonce = url.searchParams.get('nonce') ?? ''
    return { response, url, state: url.searchParams.get('state')!, browser: cookie(response, 'hs_oauth'), provider }
  }
  async function finish(transaction: Awaited<ReturnType<typeof start>>, browser = transaction.browser, extra = '') {
    return auth.callback(request(`/api/auth/${transaction.provider}/callback?code=good&state=${transaction.state}${extra}`, browser), transaction.provider)
  }
  return { db, auth, network, start, finish, advance: (ms: number) => { time = new Date(time.getTime() + ms) }, github: (id: number, name: string) => { githubId = id; login = name }, google: (subject: string) => { googleSubject = subject }, close: () => db.close() }
}

test('legacy migration is repeatable and preserves users, ownership and sessions', async () => {
  const s = await setup()
  try {
    await s.db.run("INSERT INTO users(id,github_id,login,role,created_at) VALUES(7,42,'old-handle','user',?)", START.toISOString())
    await s.db.run("INSERT INTO themes(id,owner_id,created_at) VALUES('old-theme',7,?)", START.toISOString())
    await migrateAuth(s.db); await migrateAuth(s.db)
    const identity = await s.db.get("SELECT * FROM auth_identities WHERE provider='github' AND subject='42'")
    assert.equal(identity.user_id, 7)
    const response = await s.finish(await s.start())
    const user = await s.auth.session(request('/api/me', cookie(response, 'hs_session')))
    assert.equal(user?.id, 7)
    assert.equal((await s.db.get("SELECT owner_id FROM themes WHERE id='old-theme'")).owner_id, 7)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM users')).n, 1)
  } finally { s.close() }
})

test('OAuth account IDs keep increasing after a legacy migration, deletion and repeated migration', async () => {
  const s = await setup({}, 900)
  try {
    const firstCookie = cookie(await s.finish(await s.start()), 'hs_session')
    const first = await s.auth.session(request('/api/me', firstCookie))
    assert.ok(first && first.id > 900)
    // Retain the old session deliberately: stale references must never identify a new person.
    await s.db.batch([
      { sql: 'DELETE FROM auth_identities WHERE user_id=?', params: [first.id] },
      { sql: 'DELETE FROM users WHERE id=?', params: [first.id] },
    ])
    await migrateAuth(s.db); await migrateAuth(s.db)
    s.github(43, 'different-person')
    const second = await s.auth.session(request('/api/me', cookie(await s.finish(await s.start()), 'hs_session')))
    assert.ok(second && second.id > first.id, 'a deleted highest account ID must not be reused')
    assert.equal(await s.auth.session(request('/api/me', firstCookie)), null)
    assert.equal((await s.db.get("SELECT id FROM users WHERE login='legacy-user'")).id, 900)
  } finally { s.close() }
})

test('session creation rejects accounts deleted while the session request is awaiting database work', async () => {
  const s = await setup({}, 900)
  try {
    let removed = false
    const deletingDb: Db = {
      ...s.db,
      batch: async statements => {
        if (!removed) {
          removed = true
          await s.db.run('DELETE FROM users WHERE id=900')
        }
        await s.db.batch(statements)
      },
    }
    const auth = createAuthService({ db: deletingDb, config, now: () => START })
    await assert.rejects(auth.createSession(request('/api/auth/github/callback'), 900), { code: 'identity-conflict' })
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM sessions')).n, 0)
  } finally { s.close() }
})

test('authorization stores one-time server PKCE and nonce with a separate secure browser cookie', async () => {
  const s = await setup()
  try {
    const transaction = await s.start('google', '/submit/?x=1#preview')
    assert.match(transaction.response.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax; Max-Age=600; Secure/)
    const row = await s.db.get('SELECT * FROM oauth_transactions')
    assert.notEqual(row.state_hash, transaction.state)
    assert.notEqual(row.browser_hash, transaction.browser.split('=')[1])
    assert.equal(row.return_path, '/submit/?x=1#preview')
    assert.equal(row.nonce, transaction.url.searchParams.get('nonce'))
    assert.match(row.code_verifier, /^[A-Za-z0-9_-]{43,128}$/)
    assert.ok(!transaction.response.headers.getSetCookie().join('').includes(row.code_verifier))
    assert.ok(!transaction.url.href.includes(row.code_verifier))
    assert.equal(transaction.url.searchParams.get('redirect_uri'), ORIGIN + '/api/auth/google/callback')
    const response = await s.finish(transaction)
    assert.equal(response.headers.get('location'), '/submit/?x=1#preview')
    assert.equal((await s.auth.session(request('/api/me', cookie(response, 'hs_session'))))?.auth_providers, 'google')
    assert.equal(s.network.find(call => call.url === 'https://oauth2.googleapis.com/token')!.body.get('code_verifier'), row.code_verifier)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM oauth_transactions')).n, 0)
  } finally { s.close() }
})

test('state cannot succeed without the original browser, with another provider, or after ten minutes', async () => {
  const s = await setup()
  try {
    const transaction = await s.start()
    const stolen = await s.finish(transaction, '')
    assert.ok(!cookie(stolen, 'hs_session'))
    assert.equal(s.network.length, 0)
    const mixed = await s.auth.callback(request(`/api/auth/x/callback?code=good&state=${transaction.state}`, transaction.browser), 'x')
    assert.ok(!cookie(mixed, 'hs_session'))
    assert.equal(s.network.length, 0)
    s.advance(600_000)
    const expired = await s.finish(transaction)
    assert.ok(!cookie(expired, 'hs_session'))
    assert.equal(s.network.length, 0)
  } finally { s.close() }
})

test('parallel replay exchanges the code and creates a session exactly once', async () => {
  const s = await setup()
  try {
    const transaction = await s.start()
    const responses = await Promise.all([s.finish(transaction), s.finish(transaction), s.finish(transaction)])
    assert.equal(responses.filter(value => cookie(value, 'hs_session')).length, 1)
    assert.equal(s.network.filter(call => call.url === 'https://github.com/login/oauth/access_token').length, 1)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM sessions')).n, 1)
    assert.ok(!cookie(await s.finish(transaction), 'hs_session'))
  } finally { s.close() }
})

test('denial and an upstream failure consume state and do not leak provider details', async () => {
  const s = await setup()
  try {
    const transaction = await s.start('github', '/submit/?draft=1#preview')
    const response = await s.finish(transaction, transaction.browser, '&error=access_denied&error_description=private-secret')
    assert.equal(response.headers.get('location'), '/submit/?draft=1&login_error=denied#preview')
    assert.ok(!cookie(await s.finish(transaction), 'hs_session'))
    assert.equal(s.network.length, 0)
    const auth = createAuthService({ db: s.db, config, now: () => START, fetch: async () => { throw new Error('private-secret') } })
    const tx = await s.start()
    const failed = await auth.callback(request(`/api/auth/github/callback?state=${tx.state}&code=good`, tx.browser), 'github')
    assert.match(failed.headers.get('location')!, /login_error=oauth-failed/)
    assert.ok(!(await failed.text() + JSON.stringify([...failed.headers])).includes('private-secret'))
    assert.ok(!cookie(await s.finish(tx), 'hs_session'))
  } finally { s.close() }
})

test('unsafe return paths never escape the site and callback ignores a forged return query', async () => {
  const s = await setup()
  try {
    for (const back of ['https://evil.example/', '//evil.example', '/\\evil.example', '/%2f%2fevil.example', '/%255cevil.example', '/me/\nLocation: https://evil.example']) {
      const transaction = await s.start('github', back)
      const response = await s.finish(transaction, transaction.browser, '&return=https://evil.example')
      assert.equal(response.headers.get('location'), '/me/')
    }
  } finally { s.close() }
})

test('same name and email across providers create different accounts and never grant inherited admin', async () => {
  const s = await setup()
  try {
    const github = await s.auth.session(request('/api/me', cookie(await s.finish(await s.start()), 'hs_session')))
    const google = await s.auth.session(request('/api/me', cookie(await s.finish(await s.start('google')), 'hs_session')))
    const x = await s.auth.session(request('/api/me', cookie(await s.finish(await s.start('x')), 'hs_session')))
    assert.ok(github && google && x)
    assert.equal(new Set([github.id, google.id, x.id]).size, 3)
    assert.equal(s.auth.isAdmin(github), true)
    assert.equal(s.auth.isAdmin(google), false)
    assert.equal(s.auth.isAdmin(x), false)
    assert.equal(s.auth.isAdmin({ ...google, login: 'owner' }), false)
    assert.equal(s.auth.isAdmin({ ...google, role: 'admin' }), true)
    assert.deepEqual(s.auth.userJson(google)?.providers, ['google'])
    const rows = JSON.stringify(await s.db.all('SELECT * FROM auth_identities'))
    assert.ok(!rows.includes('same@example.com'))
    assert.ok(!rows.includes('private-access'))
    assert.ok(!rows.includes('private-refresh'))
  } finally { s.close() }
})

test('GitHub rename preserves ownership and never renames another account or trusts an obsolete handle', async () => {
  const s = await setup()
  try {
    let response = await s.finish(await s.start())
    const owner = await s.auth.session(request('/api/me', cookie(response, 'hs_session')))
    await s.db.run("INSERT INTO users(login,created_at) VALUES('occupied',?)", START.toISOString())
    s.github(42, 'occupied')
    response = await s.finish(await s.start())
    const renamed = await s.auth.session(request('/api/me', cookie(response, 'hs_session')))
    assert.equal(renamed?.id, owner?.id)
    assert.notEqual(renamed?.login, 'occupied')
    assert.equal(s.auth.isAdmin(renamed), false)
    assert.equal((await s.db.get("SELECT COUNT(*) AS n FROM users WHERE login='occupied'")).n, 1)
    s.github(99, 'owner')
    const newcomer = await s.auth.session(request('/api/me', cookie(await s.finish(await s.start()), 'hs_session')))
    assert.notEqual(newcomer?.id, owner?.id)
    assert.notEqual(newcomer?.login, renamed?.login)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM users')).n, 3)
  } finally { s.close() }
})

test('different parallel authorizations for one provider subject leave one user and no orphan', async () => {
  const s = await setup()
  try {
    const transactions = await Promise.all([s.start(), s.start()])
    const responses = await Promise.all(transactions.map(transaction => s.finish(transaction)))
    const users = await Promise.all(responses.map(response => s.auth.session(request('/api/me', cookie(response, 'hs_session')))))
    assert.ok(users[0] && users[1])
    assert.equal(users[0].id, users[1].id)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM users')).n, 1)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM auth_identities')).n, 1)
  } finally { s.close() }
})

test('Google and GitHub prompt for account selection only during an explicit account switch', async () => {
  const s = await setup()
  try {
    const signedIn = cookie(await s.finish(await s.start()), 'hs_session')
    for (const provider of ['google', 'github', 'x'] as const) {
      const normal = await s.start(provider)
      assert.equal(normal.url.searchParams.get('prompt'), null)
      const switched = await s.auth.start(request('/api/auth/' + provider + '?return=%2Fme%2F&switch=1', signedIn), provider)
      assert.equal(new URL(switched.headers.get('location')!).searchParams.get('prompt'), provider === 'x' ? null : 'select_account')
    }
  } finally { s.close() }
})

test('a rejected replacement session keeps the previous account signed in', async () => {
  const s = await setup()
  try {
    const signedIn = cookie(await s.finish(await s.start()), 'hs_session')
    const previous = await s.auth.session(request('/api/me', signedIn))
    assert.ok(previous)
    await assert.rejects(s.auth.createSession(request('/api/auth/github/callback', signedIn), previous.id + 1), { code: 'identity-conflict' })
    assert.equal((await s.auth.session(request('/api/me', signedIn)))?.id, previous.id)
  } finally { s.close() }
})

test('OAuth switch keeps the current account on cancellation and rotates it after success', async () => {
  const s = await setup()
  try {
    const signedIn = cookie(await s.finish(await s.start()), 'hs_session')
    const previous = await s.auth.session(request('/api/me', signedIn))
    assert.ok(previous && s.auth.isAdmin(previous))

    const back = '/browse/?q=ink#themes'
    const declined = await s.start('github', back)
    const cancelled = await s.finish(declined, declined.browser + '; ' + signedIn, '&error=access_denied')
    assert.equal(cancelled.headers.get('location'), '/browse/?q=ink&login_error=denied#themes')
    assert.equal(cookie(cancelled, 'hs_session'), '')
    assert.equal((await s.auth.session(request('/api/me', signedIn)))?.id, previous.id)

    s.github(43, 'other-user')
    const chosen = await s.start('github', back)
    const completed = await s.finish(chosen, chosen.browser + '; ' + signedIn)
    assert.equal(completed.headers.get('location'), back)
    const current = await s.auth.session(request('/api/me', cookie(completed, 'hs_session')))
    assert.ok(current)
    assert.notEqual(current.id, previous.id)
    assert.equal(s.auth.isAdmin(current), false)
    assert.equal(await s.auth.session(request('/api/me', signedIn)), null)

    s.github(42, 'owner')
    const restored = await s.start('github')
    const returned = await s.finish(restored, restored.browser + '; ' + cookie(completed, 'hs_session'))
    assert.equal((await s.auth.session(request('/api/me', cookie(returned, 'hs_session'))))?.id, previous.id)
  } finally { s.close() }
})
test('sessions store only random-token hashes, rotate existing sessions, expire and revoke on logout', async () => {
  const s = await setup()
  try {
    const response = await s.finish(await s.start())
    const oldCookie = cookie(response, 'hs_session')
    const token = decodeURIComponent(oldCookie.split('=')[1])
    const row = await s.db.get('SELECT * FROM sessions')
    assert.equal(row.token_hash, await sha256Text(token))
    assert.notEqual(row.token_hash, token)
    const fresh = await s.auth.createSession(request('/api/auth/dev', oldCookie), row.user_id)
    assert.match(fresh, /HttpOnly; SameSite=Lax; Max-Age=2592000; Secure/)
    assert.equal(await s.auth.session(request('/api/me', oldCookie)), null)
    assert.ok(await s.auth.session(request('/api/me', fresh.split(';')[0])))
    await s.auth.logout(request('/api/auth/logout', fresh.split(';')[0]))
    assert.equal(await s.auth.session(request('/api/me', fresh.split(';')[0])), null)
    const finalCookie = await s.auth.createSession(request('/api/auth/dev'), row.user_id)
    s.advance(30 * 86400_000)
    assert.equal(await s.auth.session(request('/api/me', finalCookie.split(';')[0])), null)
  } finally { s.close() }
})

test('disabled or unknown providers and invalid public origins fail closed before storing transactions', async () => {
  const s = await setup({ githubClientSecret: undefined, publicOrigin: 'http://skin.example' })
  try {
    assert.deepEqual(s.auth.providers(), { github: false, google: true, x: true, email: false })
    await assert.rejects(s.auth.start(request('/api/auth/github'), 'github'), /配置/)
    await assert.rejects(s.auth.start(request('/api/auth/email'), 'email' as 'github'), /登录方式/)
    await assert.rejects(s.auth.start(request('/api/auth/x'), 'x'), /地址/)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM oauth_transactions')).n, 0)
    const local = createAuthService({ db: s.db, config: { ...config, publicOrigin: undefined } })
    await assert.rejects(local.start(request('/api/auth/github'), 'github'), /地址/)
    assert.equal((await local.start(request('/api/auth/github', '', 'http://127.0.0.1:5175'), 'github')).status, 302)
  } finally { s.close() }
})

test('dev administrator permissions require explicitly enabled local development', async () => {
  const s = await setup({ adminLogins: ['dev-admin'] })
  try {
    await s.db.run("INSERT INTO users(login,dev,created_at) VALUES('dev-admin',1,?)", START.toISOString())
    const user = await s.db.get<User>("SELECT * FROM users WHERE login='dev-admin'")
    assert.equal(s.auth.isAdmin(user), false)
    const dev = createAuthService({ db: s.db, config: { ...config, adminLogins: ['dev-admin'], devLogin: true } })
    const token = await dev.createSession(request('/api/auth/dev', '', 'http://127.0.0.1:5175'), user!.id)
    assert.ok(await dev.session(request('/api/me', token.split(';')[0], 'http://127.0.0.1:5175')))
    assert.equal(await dev.session(request('/api/me', token.split(';')[0])), null)
    assert.equal(dev.isAdmin(user), true)
  } finally { s.close() }
})

test('Node and Worker hosts expose optional Google and X configuration without enabling email or development in Workers', () => {
  const settings = readSettings([], { GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret', X_CLIENT_ID: 'x-id', X_CLIENT_SECRET: 'x-secret' })
  assert.equal(settings.googleClientId, 'google-id')
  assert.equal(settings.googleClientSecret, 'google-secret')
  assert.equal(settings.xClientId, 'x-id')
  assert.equal(settings.xClientSecret, 'x-secret')
  const env = { SECRET: 'worker-secret-01234567890123456789', PUBLIC_ORIGIN: ORIGIN, GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret', X_CLIENT_ID: 'x-id', X_CLIENT_SECRET: 'x-secret', ADMIN_LOGINS: 'owner, second' } as WorkerEnv
  const result = workerConfig(env)
  assert.equal(result.googleClientId, 'google-id')
  assert.equal(result.googleClientSecret, 'google-secret')
  assert.equal(result.xClientId, 'x-id')
  assert.equal(result.xClientSecret, 'x-secret')
  assert.equal(result.devLogin, false)
  assert.deepEqual(result.adminLogins, ['owner', 'second'])
  for (const invalid of [{ ...env, SECRET: ' ' }, { ...env, SECRET: 'short-secret' }, { ...env, GOOGLE_CLIENT_SECRET: undefined }, { ...env, PUBLIC_ORIGIN: undefined }, { ...env, PUBLIC_ORIGIN: 'http://skin.example' }, { ...env, PUBLIC_ORIGIN: 'https://skin.example/path' }]) {
    assert.throws(() => workerConfig(invalid), /configuration|SECRET|PUBLIC_ORIGIN|configured/i)
  }
})

test('D1 adapter preserves migration transactions and atomic OAuth consumption', async () => {
  const sqlite = openSqlite(':memory:')
  const prepared = (sql: string, params: SqlValue[] = []): D1PreparedStatement & Statement => ({
    sql, params,
    bind: (...values) => prepared(sql, values),
    first: async () => sqlite.get(sql, ...params),
    all: async () => ({ results: await sqlite.all(sql, ...params) }),
    run: async () => ({ meta: await sqlite.run(sql, ...params) }),
  })
  const database: D1Database = {
    prepare: sql => prepared(sql),
    batch: async list => { await sqlite.batch(list.map(value => { const s = value as D1PreparedStatement & Statement; return { sql: s.sql, params: s.params } })); return [] },
  }
  const db = d1(database)
  try {
    await migrate(db); await migrateAuth(db); await migrateAuth(db)
    const auth = createAuthService({ db, config, now: () => START, fetch: async input => String(input).includes('access_token') ? Response.json({ access_token: 'not-saved', token_type: 'bearer' }) : Response.json({ id: 72, login: 'adapter-person' }) })
    const response = await auth.start(request('/api/auth/github'), 'github')
    const state = new URL(response.headers.get('location')!).searchParams.get('state')!
    const callback = request(`/api/auth/github/callback?code=good&state=${state}`, cookie(response, 'hs_oauth'))
    const results = await Promise.all([auth.callback(callback, 'github'), auth.callback(callback, 'github')])
    assert.equal(results.filter(value => cookie(value, 'hs_session')).length, 1)
    const sessionCookie = cookie(results.find(value => cookie(value, 'hs_session'))!, 'hs_session')
    assert.equal((await auth.session(request('/api/me', sessionCookie)))?.login, 'adapter-person')
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM users'))?.n, 1)
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM oauth_transactions'))?.n, 0)
  } finally { sqlite.close() }
})

test('X callback exposes only a fixed failure stage and HTTP status for support', async () => {
  for (const phase of ['token', 'profile', 'account', 'session'] as const) {
    const s = await setup()
    try {
      const transaction = await s.start('x', '/')
      const db: Db = {
        get: (...args) => s.db.get(...args), all: (...args) => s.db.all(...args),
        batch: async statements => {
          if (phase === 'account') throw new Error('private-database-body')
          if (phase === 'session' && statements.some(({ sql }) => sql.includes('INSERT INTO sessions'))) throw new Error('private-session-body')
          await s.db.batch(statements)
        },
        run: (sql, ...params) => s.db.run(sql, ...params),
      }
      const auth = createAuthService({ db, config, now: () => START, fetch: async input => {
        if (String(input).includes('/oauth2/token')) return phase === 'token'
          ? new Response('private-token-body', { status: 401 })
          : Response.json({ access_token: 'private-bearer', token_type: 'bearer' })
        return phase === 'profile'
          ? new Response('private-profile-body', { status: 402 })
          : Response.json({ data: { id: '12345', username: 'test_person' } })
      } })
      const response = await auth.callback(request(`/api/auth/x/callback?state=${transaction.state}&code=private-code`, transaction.browser), 'x')
      const url = new URL(response.headers.get('location')!, ORIGIN)
      assert.equal(url.pathname, '/')
      assert.equal(url.searchParams.get('login_error'), 'oauth-failed')
      assert.equal(url.searchParams.get('login_stage'), phase)
      assert.equal(url.searchParams.get('login_status'), phase === 'token' ? '401' : phase === 'profile' ? '402' : null)
      assert.ok(!cookie(response, 'hs_session'))
      assert.ok(!JSON.stringify([...response.headers]).includes('private-'))
      assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM sessions')).n, 0)
    } finally { s.close() }
  }
})

test('banned users cannot create native or email sessions and stale stored sessions cannot authenticate', async () => {
  const s = await setup()
  try {
    const response = await s.finish(await s.start()), oldCookie = cookie(response, 'hs_session')
    const user = await s.auth.session(request('/api/me', oldCookie))
    assert.ok(user)
    await s.db.run('INSERT INTO user_bans VALUES(?,1,?,?,?,NULL)', user.id, 'moderation reason', START.toISOString(), START.toISOString())
    assert.equal(await s.auth.session(request('/api/me', oldCookie)), null)
    await assert.rejects(s.auth.createSession(request('/api/auth/github/callback'), user.id), { status: 403, code: 'account-banned' })
    await assert.rejects(s.auth.createSession(request('/api/auth/email/login'), user.id, { uid: 'email-uid', expiresAt: START.getTime() + 3600_000 }), { status: 403, code: 'account-banned' })
    await s.db.run('INSERT INTO sessions VALUES(?,?,?,?)', await sha256Text(oldCookie.split('=')[1]), user.id, START.toISOString(), '2027-01-01T00:00:00.000Z')
    assert.equal(await s.auth.session(request('/api/me', oldCookie)), null, 'session authorization independently checks the ban')
  } finally { s.close() }
})

test('OAuth reports the fixed banned error and unban permits a fresh sign-in without reviving old cookies', async () => {
  const s = await setup()
  try {
    const oldCookie = cookie(await s.finish(await s.start()), 'hs_session')
    const user = await s.auth.session(request('/api/me', oldCookie))
    assert.ok(user)
    await s.db.run('INSERT INTO user_bans VALUES(?,1,?,?,?,NULL)', user.id, 'PRIVATE MODERATION REASON', START.toISOString(), START.toISOString())
    const denied = await s.finish(await s.start())
    assert.equal(cookie(denied, 'hs_session'), '')
    assert.match(denied.headers.get('location')!, /login_error=account-banned/)
    assert.equal(denied.headers.get('location')!.includes('PRIVATE'), false)
    await s.db.run('UPDATE user_bans SET banned=0 WHERE user_id=?', user.id)
    assert.equal(await s.auth.session(request('/api/me', oldCookie)), null)
    const freshCookie = cookie(await s.finish(await s.start()), 'hs_session')
    assert.equal((await s.auth.session(request('/api/me', freshCookie)))?.id, user.id)
    assert.notEqual(oldCookie, freshCookie)
  } finally { s.close() }
})

for (const adapter of [false, true]) {
test(`${adapter ? 'D1' : 'SQLite'} session insert cannot race a ban that commits after login preflight`, async () => {
  const s = await setup({}, 900)
  try {
    let banned = false
    const base = adapter ? sqliteD1(s.db) : s.db
    const racingDb: Db = { ...base, batch: async statements => {
      if (!banned && statements.some(({ sql }) => sql.includes('INSERT INTO sessions'))) {
        banned = true
        await s.db.run('INSERT INTO user_bans VALUES(900,1,?,?,?,NULL)', 'race reason', START.toISOString(), START.toISOString())
      }
      await base.batch(statements)
    } }
    const auth = createAuthService({ db: racingDb, config, now: () => START })
    await assert.rejects(auth.createSession(request('/api/auth/github/callback'), 900), { status: 403, code: 'account-banned' })
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM sessions WHERE user_id=900')).n, 0)
  } finally { s.close() }
})

test(`${adapter ? 'D1' : 'SQLite'} email binding write failure rolls back session rotation`, async () => {
  const s = await setup({}, 900)
  try {
    const signedIn = cookie(await s.finish(await s.start()), 'hs_session')
    const previous = await s.auth.session(request('/api/me', signedIn))
    assert.ok(previous)
    await s.db.run(`CREATE TRIGGER refuse_email_session BEFORE INSERT ON email_auth_sessions
      BEGIN SELECT RAISE(ABORT, 'simulated binding failure'); END`)
    const db = adapter ? sqliteD1(s.db) : s.db
    const auth = createAuthService({ db, config, now: () => START })
    await assert.rejects(auth.createSession(request('/api/auth/email/login', signedIn), 900, { uid: 'PRIVATE-UID', expiresAt: START.getTime() + 3600_000 }), /simulated binding failure/)
    assert.equal((await auth.session(request('/api/me', signedIn)))?.id, previous.id)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM email_auth_sessions WHERE user_id=900')).n, 0)
    assert.equal((await s.db.get('SELECT COUNT(*) n FROM sessions WHERE user_id=900')).n, 0)
  } finally { s.close() }
})
}

function sqliteD1(sqlite: Db): Db {
  const prepared = (sql: string, params: SqlValue[] = []): D1PreparedStatement & Statement => ({
    sql, params, bind: (...values) => prepared(sql, values),
    first: async () => sqlite.get(sql, ...params), all: async () => ({ results: await sqlite.all(sql, ...params) }),
    run: async () => ({ meta: await sqlite.run(sql, ...params) }),
  })
  return d1({ prepare: sql => prepared(sql), batch: async list => {
    await sqlite.batch(list.map(value => { const s = value as D1PreparedStatement & Statement; return { sql: s.sql, params: s.params } }))
    return []
  } })
}
