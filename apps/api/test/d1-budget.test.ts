import { strict as assert } from 'node:assert'
import { afterEach, describe, it } from 'node:test'
import { createApp } from '../src/app.ts'
import { DEFAULT_BLOB_GC_GRACE_MS, sweepDeferredBlobs } from '../src/account-deletion.ts'
import { migrate } from '../src/schema.ts'
import { randomToken, sha256Text } from '../src/http.ts'
import type { Blobs, Db, Env, SqlValue, Statement } from '../src/types.ts'
// @ts-ignore — plain JS module
import { openSqlite } from '../node/storage.mjs'

const open: Array<Db & { close(): void }> = []
afterEach(() => { for (const db of open.splice(0)) db.close() })
const ORIGIN = 'http://127.0.0.1:5175'
const AT = '2026-10-31T00:00:00.000Z'

/** D1 Free: 50 queries per invocation, a batch counts once, and each SQL binds at most 100 values.
 * https://developers.cloudflare.com/d1/platform/limits/
 * The wrapper executes every statement against real local SQLite; only the platform budget is emulated.
 */
function measured(base: Db) {
  let used = 0, cap = 50
  const charge = () => { if (++used > cap) throw new Error('D1 per-invocation query budget exceeded: ' + used) }
  const params = (values: SqlValue[]) => assert.ok(values.length <= 100, 'D1 bind-parameter budget')
  const db: Db = {
    get: async <T>(sql: string, ...values: SqlValue[]) => { charge(); params(values); return base.get<T>(sql, ...values) },
    all: async <T>(sql: string, ...values: SqlValue[]) => { charge(); params(values); return base.all<T>(sql, ...values) },
    run: async (sql, ...values) => { charge(); params(values); return base.run(sql, ...values) },
    batch: async statements => { charge(); for (const s of statements) params(s.params); await base.batch(statements) },
  }
  return { db, reset: (limit = 50) => { used = 0; cap = limit }, get used() { return used } }
}

function appFor(db: Db, extra: Partial<Env> = {}) {
  return createApp({ db, config: { adminLogins: [], devLogin: false, secret: 'budget-test-secret' },
    blobs: { put: async () => {}, get: async () => null, delete: async () => {} }, now: () => new Date(AT), ...extra })
}

async function deletionFixture(themeCount: number, mediaCount = 2) {
  const raw: Db & { close(): void } = openSqlite(':memory:')
  open.push(raw)
  await migrate(raw)
  const budget = measured(raw)
  const stored = new Map<string, { data: Uint8Array; contentType: string }>()
  const blobs: Blobs = {
    put: async (key, data, contentType) => { stored.set(key, { data, contentType }) },
    get: async key => stored.get(key) ?? null,
    delete: async key => { stored.delete(key) },
  }
  const pack = (n: number) => `packs/${n.toString(16).padStart(64, '0')}.zip`
  const media = (n: number) => `media/${n.toString(16).padStart(64, '0')}.png`
  const embedded = Array.from({ length: mediaCount }, (_, i) => media(10000 + i))
  const shared = [embedded[0], embedded[Math.min(mediaCount, 5) - 1]]
  const writes: Statement[] = []
  const add = (sql: string, ...params: SqlValue[]) => writes.push({ sql, params })
  for (const [id, login] of [[1, 'owner'], [2, 'survivor']] as const) {
    add('INSERT INTO users(id,login,created_at) VALUES (?,?,?)', id, login, AT)
    add('INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES (?,?,?,?,?,?)', 'github', String(id), id, login, AT, AT)
  }
  const version = (theme: string, packKey: string, pictureKey: string, keys: string[], revision = 1, status = 'approved') => {
    const summary = JSON.stringify({ stickers: keys.slice(0, -1).map(key => ({ key })), pet: { key: keys.at(-1) } })
    add(`INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
      VALUES (?,?,?,'Theme','reserved','original',?,'hash',1,?,?,'[]',?)`, theme, `${revision}.0.0`, status, packKey, pictureKey, summary, AT)
    for (const key of [packKey, pictureKey, ...keys]) stored.set(key, { data: new Uint8Array([1]), contentType: 'application/octet-stream' })
  }
  for (let i = 1; i <= themeCount; i++) {
    add('INSERT INTO themes(id,owner_id,created_at) VALUES (?,1,?)', 'owned-' + i, AT)
    // Normal uploads allow four stickers and one pet per version; accumulate media across revisions.
    version('owned-' + i, pack(i), media(i), i === 1 ? embedded.slice(0, 5) : [], 1, i === 1 && embedded.length > 5 ? 'approved' : 'pending')
    if (i === 1) for (let offset = 5; offset < embedded.length; offset += 5) {
      const isLast = offset + 5 >= embedded.length
      version('owned-1', pack(20000 + offset), media(20000 + offset), embedded.slice(offset, offset + 5), offset / 5 + 1, isLast ? 'pending' : 'approved')
    }
    add('INSERT INTO downloads(theme_id,day,count) VALUES (?,?,1)', 'owned-' + i, AT.slice(0, 10))
  }
  add("INSERT INTO themes(id,owner_id,created_at) VALUES ('kept',2,?)", AT)
  version('kept', pack(1), media(1), shared)
  add("INSERT INTO favorites(user_id,theme_id,created_at) VALUES (2,'owned-1',?)", AT)
  add("INSERT INTO reports(theme_id,reporter_id,reason,created_at) VALUES ('owned-1',2,'spam',?)", AT)
  const token = randomToken(), tokenHash = await sha256Text(token)
  add('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,1,?,?)', tokenHash, AT, '2027-01-01T00:00:00.000Z')
  await raw.batch(writes)
  const app = appFor(budget.db, { blobs })
  budget.reset(Infinity)
  await app.fetch(new Request(ORIGIN + '/api/health'))
  const request = (extraHeaders: Record<string, string> = {}) => new Request(ORIGIN + '/api/me', {
    method: 'DELETE', headers: { origin: ORIGIN, cookie: 'hs_session=' + token, 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify({ confirm: 'owner', password: 'private password' }),
  })
  return { raw, budget, blobs, stored, app, request, tokenHash, retained: [pack(1), media(1), ...shared] }
}

async function fixture() {
  const raw: Db & { close(): void } = openSqlite(':memory:')
  open.push(raw)
  await migrate(raw)
  const writes: Statement[] = []
  const add = (sql: string, ...params: SqlValue[]) => writes.push({ sql, params })
  for (let id = 1; id <= 102; id++) add('INSERT INTO users(id,login,name,role,created_at) VALUES (?,?,?,?,?)', id, 'user-' + id, 'Name ' + id, id === 2 ? 'admin' : 'user', AT)
  add("INSERT INTO content_profiles(user_id,nickname,bio,updated_at) VALUES (3,'custom name','custom bio',?)", AT)
  for (const [id, status] of [['a', 'listed'], ['removed', 'removed']]) add('INSERT INTO themes(id,owner_id,status,created_at) VALUES (?,1,?,?)', id, status, AT)
  for (let i = 0; i < 100; i++) {
    const id = String(i).padStart(3, '0'), author = i + 3
    add('INSERT INTO content_comments(id,work_id,user_id,body,created_at,updated_at) VALUES (?,\'a\',?,?,?,?)', 'comment-' + id, author, 'body ' + id, AT, AT)
    add('INSERT INTO content_notifications(id,recipient_id,comment_id,created_at) VALUES (?,1,?,?)', 'notification-' + id, 'comment-' + id, AT)
    add('INSERT INTO content_follows(follower_id,followed_id,created_at) VALUES (?,1,?)', author, AT)
    add('INSERT INTO content_follows(follower_id,followed_id,created_at) VALUES (1,?,?)', author, AT)
    add("INSERT INTO content_collections(id,owner_id,title,visibility,created_at,updated_at) VALUES (?,1,?,'public',?,?)", 'collection-' + id, 'Collection ' + id, AT, AT)
    for (const work of ['a', 'official-harbor', 'removed']) add('INSERT INTO content_collection_items(collection_id,work_id,created_at) VALUES (?,?,?)', 'collection-' + id, work, AT)
    add("INSERT INTO content_comment_reports(id,comment_id,reporter_id,reason,created_at) VALUES (?,?,1,'spam',?)", 'report-' + id, 'comment-' + id, AT)
  }
  const token = randomToken()
  add('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,2,?,?)', await sha256Text(token), AT, '2027-01-01T00:00:00.000Z')
  await raw.batch(writes)
  const budget = measured(raw), app = appFor(budget.db)
  // Warm initialization separately so each list assertion measures one ordinary invocation.
  budget.reset(Infinity)
  await app.fetch(new Request(ORIGIN + '/api/health'))
  const get = async (path: string, admin = false) => {
    budget.reset()
    const result = await app.fetch(new Request(ORIGIN + path, { headers: admin ? { cookie: 'hs_session=' + token } : {} }))
    const body = await result.json() as any
    assert.equal(result.status, 200, JSON.stringify(body))
    // Fixed query plans (permission/count/page reads), leaving headroom below the official 50-query cap.
    assert.ok(budget.used <= 15, 'constant list query bound: ' + budget.used)
    return { body, queries: budget.used }
  }
  return { raw, budget, get }
}

describe('D1 Free invocation budgets on real SQLite', () => {
  it('deletes 102 owned themes within binding budgets and retains another author\'s shared files', async t => {
    const s = await deletionFixture(102)
    s.budget.reset()
    const response = await s.app.fetch(s.request())
    const body = await response.json() as any
    assert.equal(response.status, 200, JSON.stringify(body))
    assert.equal(body.deletedThemes, 102)
    assert.ok(s.budget.used <= 15, 'bounded deletion queries: ' + s.budget.used)
    assert.deepEqual(await s.raw.all('SELECT id FROM users ORDER BY id'), [{ id: 2 }])
    assert.deepEqual(await s.raw.all('SELECT id FROM themes'), [{ id: 'kept' }])
    assert.deepEqual(await s.raw.all('SELECT theme_id FROM versions'), [{ theme_id: 'kept' }])
    assert.deepEqual(await s.raw.all('SELECT user_id FROM auth_identities'), [{ user_id: 2 }])
    for (const table of ['sessions', 'email_auth_sessions', 'favorites', 'reports', 'downloads']) {
      assert.equal((await s.raw.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n, 0, table)
    }
    // Shared content-addressed R2 objects are deferred (never deleted synchronously during request)
    // so concurrent uploads by other authors cannot race with deletion; after the grace window,
    // sweepDeferredBlobs reclaims unreferenced objects while retaining shared ones.
    for (const k of s.retained) assert.equal(s.stored.has(k), true, 'shared key retained immediately: ' + k)
    const deferredBefore = await s.raw.get<{ n: number }>('SELECT COUNT(*) AS n FROM blob_gc_deferred')
    assert.ok((deferredBefore?.n ?? 0) > 0, 'unreferenced candidates recorded in blob_gc_deferred')
    const afterGrace = new Date(Date.parse(AT) + DEFAULT_BLOB_GC_GRACE_MS + 1000).toISOString()
    await sweepDeferredBlobs({ db: s.raw, blobs: s.blobs, config: { adminLogins: [], devLogin: false, secret: 'x' } }, afterGrace, { limit: 1000 })
    assert.deepEqual([...s.stored.keys()].sort(), s.retained.sort())
    t.diagnostic('102-theme account deletion database calls: ' + s.budget.used)
  })

  it('cleans 60 embedded media across one theme\'s versions within the 50-query invocation budget', async t => {
    const s = await deletionFixture(1, 60)
    s.budget.reset()
    const response = await s.app.fetch(s.request())
    assert.equal(response.status, 200, JSON.stringify(await response.json()))
    assert.ok(s.budget.used <= 15, 'bounded media cleanup queries: ' + s.budget.used)
    for (const k of s.retained) assert.equal(s.stored.has(k), true)
    const afterGrace = new Date(Date.parse(AT) + DEFAULT_BLOB_GC_GRACE_MS + 1000).toISOString()
    await sweepDeferredBlobs({ db: s.raw, blobs: s.blobs, config: { adminLogins: [], devLogin: false, secret: 'x' } }, afterGrace, { limit: 1000 })
    assert.deepEqual([...s.stored.keys()].sort(), s.retained.sort())
    t.diagnostic('60-media account deletion database calls: ' + s.budget.used)
  })

  it('serves /api/me/submissions within D1 query and bind budgets for authors with 25 and 100 works', async t => {
    for (const count of [25, 100]) {
      const raw: Db & { close(): void } = openSqlite(':memory:')
      open.push(raw)
      await migrate(raw)
      const writes: Statement[] = []
      writes.push({ sql: 'INSERT INTO users(id,login,name,role,created_at) VALUES (1,?,?,?,?)', params: ['prolific', 'Prolific', 'user', AT] })
      const token = randomToken(), tokenHash = await sha256Text(token)
      writes.push({ sql: 'INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', params: [tokenHash, 1, AT, '2027-01-01T00:00:00.000Z'] })
      const summary = JSON.stringify({
        defaultVariant: 'dark', radius: 1, inputs: {}, layout: {}, alphas: {}, tokens: { light: {}, dark: {} },
        code: {}, readability: { light: { pass: 1, total: 1 }, dark: { pass: 1, total: 1 } },
      })
      for (let i = 1; i <= count; i++) {
        const themeId = `t-work-${String(i).padStart(3, '0')}`
        const createdAt = new Date(Date.parse(AT) + i * 1000).toISOString()
        writes.push({ sql: "INSERT INTO themes(id,owner_id,status,created_at) VALUES (?,1,'listed',?)", params: [themeId, createdAt] })
        writes.push({
          sql: `INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at,reviewed_at)
                VALUES (?,'1.0.0','approved',?,'cc0','original',?,?,100,NULL,?,'[]',?,?)`,
          params: [themeId, `Work ${i}`, `packs/${i.toString(16).padStart(64, '0')}.zip`, i.toString(16).padStart(64, '0'), summary, createdAt, createdAt],
        })
        writes.push({
          sql: `UPDATE themes SET current_version_id = (SELECT id FROM versions WHERE theme_id = ? AND version = '1.0.0') WHERE id = ?`,
          params: [themeId, themeId],
        })
      }
      await raw.batch(writes)
      const budget = measured(raw)
      const app = appFor(budget.db)
      budget.reset(Infinity)
      await app.fetch(new Request(ORIGIN + '/api/health'))

      budget.reset(50)
      const res = await app.fetch(new Request(ORIGIN + '/api/me/submissions', { headers: { cookie: 'hs_session=' + token } }))
      const body = await res.json() as { themes: Array<{ id: string; preview: { name: string } | null; versions: Array<{ version: string }> }> }
      assert.equal(res.status, 200, JSON.stringify(body))
      assert.equal(body.themes.length, count)
      assert.equal(body.themes[0].id, `t-work-${String(count).padStart(3, '0')}`)
      assert.equal(body.themes[0].preview?.name, `Work ${count}`)
      assert.equal(body.themes[0].versions.length, 1)
      assert.ok(budget.used <= 50, `expected <=50 queries for ${count} works, got ${budget.used}`)
      assert.ok(budget.used <= 10, `expected constant set queries for ${count} works, got ${budget.used}`)
      t.diagnostic(`${count}-work /api/me/submissions database calls: ${budget.used}`)
    }
  })

  it('keeps the Firebase account when deletion file reads fail before local writes', async t => {
    const s = await deletionFixture(1)
    const seconds = Math.floor(new Date(AT).getTime() / 1000), uid = 'budget-owner', email = 'owner@example.com'
    const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
    const jwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'budget-key', alg: 'RS256', use: 'sig' }
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
    const payload = `${enc({ alg: 'RS256', kid: 'budget-key' })}.${enc({ aud: 'budget-project', iss: 'https://securetoken.google.com/budget-project', sub: uid, iat: seconds, auth_time: seconds, exp: seconds + 3600, email, email_verified: true, firebase: { sign_in_provider: 'password' } })}`
    const idToken = `${payload}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(payload))).toString('base64url')}`
    let deleted = false, failReads = true
    const fetcher: typeof fetch = async input => {
      const url = String(input)
      if (url.includes('/jwk/')) return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=300' } })
      if (url.includes('accounts:lookup')) return Response.json({ users: deleted ? [] : [{ localId: uid, email, emailVerified: true, disabled: false, validSince: String(seconds), passwordUpdatedAt: seconds * 1000 }] })
      if (url.includes('accounts:signInWithPassword')) return Response.json({ localId: uid, idToken, refreshToken: 'private-refresh', expiresIn: '3600' })
      if (url.includes('accounts:delete')) { deleted = true; return Response.json({}) }
      throw new Error('Unexpected Firebase request: ' + url)
    }
    await s.raw.run("UPDATE auth_identities SET provider='firebase',subject=? WHERE user_id=1", uid)
    await s.raw.run('INSERT INTO email_auth_sessions(token_hash,user_id,firebase_uid) VALUES (?,1,?)', s.tokenHash, uid)
    const db: Db = { ...s.budget.db, all: async <T>(sql: string, ...params: SqlValue[]) => {
      if (failReads && sql.includes('FROM versions')) throw new Error('file-read-unavailable')
      return s.budget.db.all<T>(sql, ...params)
    } }
    const app = appFor(db, { blobs: s.blobs, fetch: fetcher, config: { adminLogins: [], devLogin: false, secret: 'budget-test-secret', firebaseApiKey: 'public-key', firebaseProjectId: 'budget-project' } })
    s.budget.reset(Infinity)
    await app.fetch(new Request(ORIGIN + '/api/health'))
    s.budget.reset()
    const errors: unknown[][] = []
    t.mock.method(console, 'error', (...values: unknown[]) => { errors.push(values) })
    const response = await app.fetch(s.request({ authorization: 'Bearer ' + idToken }))
    assert.equal(response.status, 500)
    assert.ok(errors.some(values => values.some(v =>
      typeof v === 'object' && v !== null && !(v instanceof Error) && !('stack' in v)
      && (v as { message?: string }).message === 'file-read-unavailable',
    )))
    assert.equal(deleted, false, 'Firebase deletion must wait for local file-read preflight')
    assert.ok(await s.raw.get('SELECT id FROM users WHERE id=1'))
    assert.ok(await s.raw.get("SELECT id FROM themes WHERE id='owned-1'"))
    failReads = false
    s.budget.reset()
    assert.equal((await app.fetch(s.request({ authorization: 'Bearer ' + idToken }))).status, 200)
    assert.equal(deleted, true)
    assert.equal(await s.raw.get('SELECT id FROM users WHERE id=1'), null)
  })

  it('initializes a cold health request within the 50-query platform budget', async t => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    open.push(raw)
    const budget = measured(raw)
    const response = await appFor(budget.db).fetch(new Request(ORIGIN + '/api/health'))
    assert.equal(response.status, 200, JSON.stringify(await response.json()))
    assert.ok(budget.used <= 15, 'batched initialization query bound: ' + budget.used)
    t.diagnostic('cold health database calls: ' + budget.used)
  })

  it('returns 100 comments and author profiles without per-row queries', async t => {
    const { get } = await fixture()
    const { body, queries } = await get('/api/themes/a/comments?limit=100')
    assert.equal(body.total, 100)
    assert.equal(body.items.length, 100)
    assert.equal(body.items[0].author.nickname, 'custom name')
    assert.equal(body.items[0].author.bio, 'custom bio')
    assert.equal(body.items[0].author.following, 1)
    assert.equal((await get('/api/themes/a/comments')).queries, queries)
    t.diagnostic('default/100 comments database calls: ' + queries)
  })

  it('returns 100 follower profiles without per-row queries', async t => {
    const { get } = await fixture()
    const { body, queries } = await get('/api/profiles/1/followers?limit=100')
    assert.equal(body.total, 100)
    assert.equal(body.items.length, 100)
    assert.equal(body.items[0].id, 3)
    assert.equal(body.items[0].nickname, 'custom name')
    assert.equal(body.items[0].following, 1)
    const following = await get('/api/profiles/1/following?limit=100')
    assert.equal(following.body.items.length, 100)
    assert.equal(following.queries, queries)
    t.diagnostic('100 followers/following database calls: ' + queries)
  })

  it('returns 100 public collections with only public work IDs within binding/query budgets', async t => {
    const { get } = await fixture()
    const { body, queries } = await get('/api/collections?limit=100')
    assert.equal(body.total, 100)
    assert.equal(body.items.length, 100)
    for (const item of body.items) assert.deepEqual(item.workIds, ['a', 'official-harbor'])
    t.diagnostic('100 collections database calls: ' + queries)
  })

  it('returns 100 comment reports while hiding unavailable bodies without per-row reads', async t => {
    const { raw, get } = await fixture()
    await raw.run("UPDATE content_comments SET status='hidden' WHERE id='comment-000'")
    const { body, queries } = await get('/api/admin/comment-reports?limit=100', true)
    assert.equal(body.total, 100)
    assert.equal(body.items.length, 100)
    const hidden = body.items.find((item: any) => item.commentId === 'comment-000')
    assert.equal(hidden.body, null)
    assert.equal(hidden.workId, null)
    assert.equal(body.items.find((item: any) => item.commentId === 'comment-001').body, 'body 001')
    await raw.run("UPDATE themes SET status='removed' WHERE id='a'")
    const removed = await get('/api/admin/comment-reports?limit=100', true)
    assert.ok(removed.body.items.every((item: any) => item.body === null && item.workId === null))
    t.diagnostic('100 comment reports database calls: ' + queries)
  })
})
