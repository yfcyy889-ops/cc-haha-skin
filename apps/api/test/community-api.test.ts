import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createApp } from '../src/app.ts'
import { DEFAULT_BLOB_GC_GRACE_MS, sweepDeferredBlobs } from '../src/account-deletion.ts'
import { SCHEMA, migrate } from '../src/schema.ts'
import { randomToken, sha256Text } from '../src/http.ts'
import { OFFICIAL_WORK_IDS } from '../src/official-registry.ts'
import type { Blobs, Db, SqlValue } from '../src/types.ts'

const ORIGIN = 'http://127.0.0.1:5175'
const AT = '2026-10-31T03:00:00.000Z'

async function setup(legacy = false, d1LikeLimit = false) {
  const sql = new DatabaseSync(':memory:')
  const prepare = (query: string, params: SqlValue[]) => {
    // D1 limits LIKE patterns to 50 bytes; local SQLite otherwise permits much larger patterns.
    // https://developers.cloudflare.com/d1/platform/limits/
    if (d1LikeLimit) {
      const placeholders = [...query.matchAll(/\?/g)]
      for (const [index, placeholder] of placeholders.entries()) {
        const pattern = params[index]
        if (/\bLIKE\s*$/i.test(query.slice(0, placeholder.index)) && typeof pattern === 'string' && new TextEncoder().encode(pattern).byteLength > 50) {
          throw new Error('D1 LIKE pattern exceeds 50 bytes')
        }
      }
    }
    return sql.prepare(query)
  }
  const db: Db = {
    get: async <T>(q: string, ...p: SqlValue[]) => (prepare(q, p).get(...p) ?? null) as T | null,
    all: async <T>(q: string, ...p: SqlValue[]) => prepare(q, p).all(...p) as T[],
    run: async (q, ...p) => ({ changes: Number(prepare(q, p).run(...p).changes) }),
    batch: async statements => {
      sql.exec('BEGIN')
      try { for (const s of statements) prepare(s.sql, s.params).run(...s.params); sql.exec('COMMIT') }
      catch (error) { sql.exec('ROLLBACK'); throw error }
    },
  }
  if (legacy) {
    for (const q of SCHEMA) await db.run(q)
    await db.run("INSERT INTO downloads VALUES ('legacy', '2026-01-01', 17)")
  }
  const files = new Map<string, Uint8Array>()
  const blobs: Blobs = {
    put: async (key, data) => { files.set(key, data) },
    get: async key => files.has(key) ? { data: files.get(key)!, contentType: 'application/zip' } : null,
    delete: async key => { files.delete(key) },
  }
  const app = createApp({ db, blobs, config: { adminLogins: [], devLogin: false, secret: 'community-test-secret' }, now: () => new Date(AT) })
  await app.fetch(new Request(ORIGIN + '/api/health'))
  async function user(login: string, role = 'user') {
    await db.run('INSERT INTO users(login,name,role,created_at) VALUES (?,?,?,?)', login, login, role, AT)
    const id = (await db.get<{ id: number }>('SELECT id FROM users WHERE login = ?', login))!.id
    const token = randomToken()
    await db.run('INSERT INTO sessions VALUES (?,?,?,?)', await sha256Text(token), id, AT, '2027-01-01T00:00:00.000Z')
    return { id, login, cookie: 'hs_session=' + token }
  }
  const owner = await user('owner'), visitor = await user('visitor'), admin = await user('reviewer', 'admin')
  async function work(id = 'work', status = 'listed', name = '青瓷', tags = '["冷色"]') {
    await db.run('INSERT INTO themes(id,owner_id,status,created_at) VALUES (?,?,?,?)', id, owner.id, status, AT)
    await db.run(`INSERT INTO versions(theme_id,version,status,name,description,tags,license,source_note,
      pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at,reviewed_at)
      VALUES (?,'1.0.0','approved',?,'静谧的夜色',?,'remix','原创',?,'abc',3,'{}','[]',?,?)`, id, name, tags, 'packs/' + id, AT, AT)
    await db.run('UPDATE themes SET current_version_id = (SELECT id FROM versions WHERE theme_id = ?) WHERE id = ?', id, id)
    await blobs.put('packs/' + id, new Uint8Array([1, 2, 3]), 'application/zip')
    return id
  }
  async function call(method: string, path: string, who?: { cookie: string }, body?: unknown, opts: { origin?: string; ip?: string } = {}) {
    const headers: Record<string, string> = {}
    if (who) headers.cookie = who.cookie
    if (method !== 'GET') headers.origin = opts.origin ?? ORIGIN
    if (body !== undefined) headers['content-type'] = 'application/json'
    const response = await app.fetch(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { clientIp: opts.ip ?? '192.0.2.1' })
    const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() as any : null
    return { status: response.status, body: data }
  }
  return { db, sql, blobs, call, work, owner, visitor, admin }
}

describe('community HTTP integration (local SQLite only)', () => {
  it('mirrors the server-owned official metadata IDs exactly', () => {
    const metadata = JSON.parse(readFileSync(new URL('../../web/data/official.json', import.meta.url), 'utf8'))
    assert.deepEqual([...OFFICIAL_WORK_IDS].sort(), Object.keys(metadata).filter(id => id !== '$comment').sort())
  })
  it('keeps likes, favorites and views independent, uses stable owner IDs and rejects CSRF/self likes', async () => {
    const { call, work, owner, visitor } = await setup()
    await work()
    assert.equal((await call('PUT', '/api/themes/work/like')).status, 401)
    assert.equal((await call('PUT', '/api/themes/work/like', visitor, undefined, { origin: 'https://evil.test' })).status, 403)
    assert.equal((await call('PUT', '/api/themes/work/like', owner)).status, 403)
    assert.equal((await call('PUT', '/api/themes/work/like', visitor)).body.stats.likes, 1)
    assert.equal((await call('PUT', '/api/themes/work/like', visitor)).body.stats.likes, 1)
    assert.equal((await call('GET', '/api/themes/work/stats', visitor)).body.favorited, false)
    assert.equal((await call('PUT', '/api/themes/work/favorite', visitor)).body.favorites, 1)
    assert.equal((await call('DELETE', '/api/themes/work/like', visitor)).body.stats.likes, 0)
    assert.equal((await call('GET', '/api/themes/work/stats', visitor)).body.favorited, true)
    assert.equal((await call('POST', '/api/themes/work/view')).body.counted, true)
    assert.equal((await call('POST', '/api/themes/work/view')).body.counted, false)
    const detail = (await call('GET', '/api/themes/work')).body.theme
    assert.equal(detail.ownerId, owner.id)
    assert.equal(detail.stats.views, 1)
    assert.equal(detail.stats.likes, 0)
  })

  it('uses a trusted official registry while respecting private database collisions', async () => {
    const { call, work, visitor, db } = await setup()
    assert.equal((await call('PUT', '/api/themes/official-harbor/like', visitor)).body.stats.likes, 1)
    assert.equal((await call('PUT', '/api/themes/official-harbor/favorite', visitor)).status, 200)
    assert.equal((await call('POST', '/api/themes/official-harbor/download')).body.stats.downloads, 1)
    assert.equal((await call('GET', '/api/me/favorites', visitor)).body.workIds.includes('official-harbor'), true)
    assert.equal((await call('POST', '/api/themes/official-forged/view')).status, 404)
    await work('official-harbor', 'unlisted')
    for (const path of ['stats', 'comments']) assert.equal((await call('GET', '/api/themes/official-harbor/' + path)).status, 404)
    assert.equal((await call('PUT', '/api/themes/official-harbor/like', visitor)).status, 404)
    assert.equal((await call('PUT', '/api/themes/official-harbor/favorite', visitor)).status, 404)
    const ranks = (await call('GET', '/api/rankings?period=all&metric=likes')).body
    assert.ok(!ranks.items.some((item: any) => item.workId === 'official-harbor'))
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM metric_likes'))!.n, 1)
  })

  it('preserves old download totals once and records actual public ZIP downloads in the new metrics', async () => {
    const { call, work, db } = await setup(true)
    await work('legacy')
    assert.equal((await call('GET', '/api/themes/legacy/stats')).body.stats.downloads, 17)
    assert.equal((await call('GET', '/api/themes/legacy/versions/1.0.0/pack')).status, 200)
    await call('GET', '/api/themes/legacy/versions/1.0.0/pack')
    await migrate(db)
    assert.equal((await call('GET', '/api/themes/legacy/stats')).body.stats.downloads, 18)
    assert.equal((await db.get<{ n: number }>("SELECT SUM(count) AS n FROM downloads WHERE theme_id='legacy'"))!.n, 17)
    const weekly = (await call('GET', '/api/rankings?period=week&metric=downloads&limit=100')).body
    assert.equal(weekly.items.find((item: any) => item.workId === 'legacy').downloads, 1)
    assert.equal(weekly.timezone, 'Asia/Shanghai')
    assert.ok(weekly.trackingSince)
    assert.equal((await call('GET', '/api/rankings?limit=101')).status, 400)
  })

  it('connects plain-text comments, private owner notifications and review actions', async () => {
    const { call, work, owner, visitor, admin } = await setup()
    await work()
    assert.equal((await call('POST', '/api/themes/work/comments', undefined, { body: 'hello' })).status, 401)
    const comment = (await call('POST', '/api/themes/work/comments', visitor, { body: '<b>好看</b>' })).body.comment
    assert.equal(comment.body, '<b>好看</b>')
    assert.equal((await call('GET', '/api/themes/work/comments')).body.total, 1)
    assert.equal((await call('GET', '/api/me/notifications', visitor)).body.total, 0)
    const notification = (await call('GET', '/api/me/notifications', owner)).body.items[0]
    assert.equal(notification.commentId, comment.id)
    assert.equal((await call('PUT', '/api/me/notifications/' + notification.id + '/read', visitor)).status, 404)
    assert.equal((await call('PUT', '/api/me/notifications/' + notification.id + '/read', owner)).status, 200)
    assert.equal((await call('DELETE', '/api/comments/' + comment.id, owner)).status, 403)
    await call('POST', '/api/comments/' + comment.id + '/reports', owner, { reason: 'spam' })
    assert.equal((await call('GET', '/api/admin/comment-reports', visitor)).status, 403)
    const report = (await call('GET', '/api/admin/comment-reports', admin)).body.items[0]
    assert.equal((await call('POST', '/api/admin/comment-reports/' + report.id + '/resolve', admin, { action: 'hide' })).status, 200)
    assert.equal((await call('GET', '/api/themes/work/comments')).body.total, 0)
    assert.equal((await call('GET', '/api/me/notifications', owner)).body.total, 0)
  })

  it('supports private/public collections, owner edits, public profiles and independent follows', async () => {
    const { call, work, owner, visitor } = await setup()
    await work()
    const collection = (await call('POST', '/api/collections', owner, { title: '收藏策展' })).body.collection
    assert.equal(collection.visibility, 'private')
    assert.equal((await call('GET', '/api/collections/' + collection.id, visitor)).status, 404)
    assert.equal((await call('PUT', '/api/collections/' + collection.id + '/items/work', visitor)).status, 404)
    assert.deepEqual((await call('PUT', '/api/collections/' + collection.id + '/items/work', owner)).body.collection.workIds, ['work'])
    await call('PATCH', '/api/collections/' + collection.id, owner, { visibility: 'public' })
    assert.equal((await call('GET', '/api/collections')).body.total, 1)
    await call('PATCH', '/api/me/profile', owner, { nickname: '新昵称', bio: '简介' })
    const profile = (await call('PUT', '/api/profiles/' + owner.id + '/follow', visitor)).body.profile
    assert.equal(profile.id, owner.id)
    assert.equal(profile.nickname, '新昵称')
    assert.equal(profile.followers, 1)
    assert.equal((await call('GET', '/api/profiles/' + visitor.id + '/following')).body.items[0].id, owner.id)
    assert.equal((await call('PUT', '/api/profiles/' + owner.id + '/follow', owner)).status, 400)
    assert.equal((await call('PATCH', '/api/me/profile', visitor, { role: 'admin' })).status, 400)
  })

  it('filters and sorts the complete server catalog with bounded offset pagination', async () => {
    const { call, work, visitor } = await setup()
    for (let i = 0; i < 105; i++) await work('page-' + String(i).padStart(3, '0'), 'listed', '作品' + i, i % 2 ? '["暖色"]' : '["冷色"]')
    await call('PUT', '/api/themes/page-104/like', visitor)
    const page = (await call('GET', '/api/themes?limit=5&offset=100')).body
    assert.equal(page.total, 105)
    assert.equal(page.themes.length, 5)
    assert.equal(page.offset, 100)
    const filtered = (await call('GET', '/api/themes?tag=' + encodeURIComponent('冷色') + '&q=' + encodeURIComponent('作品104'))).body
    assert.equal(filtered.total, 1)
    assert.equal(filtered.themes[0].id, 'page-104')
    assert.equal((await call('GET', '/api/themes?sort=likes&limit=1')).body.themes[0].id, 'page-104')
    assert.equal((await call('GET', '/api/themes?limit=101')).status, 400)
    assert.equal((await call('GET', '/api/themes?offset=-1')).status, 400)
    assert.equal((await call('GET', '/api/themes?sort=constructor')).status, 400)
  })

  it('does not count HEAD checks and enforces metric rates using only server visitor context', async () => {
    const { call, work, db } = await setup()
    await work()
    await call('HEAD', '/api/themes/work/versions/1.0.0/pack')
    assert.equal((await call('GET', '/api/themes/work/stats')).body.stats.downloads, 0)
    await call('POST', '/api/themes/work/view', undefined, { visitorKey: 'invented-one' })
    await call('POST', '/api/themes/work/view', undefined, { visitorKey: 'invented-two' })
    assert.equal((await call('GET', '/api/themes/work/stats')).body.stats.views, 1)
    const hash = await sha256Text('community-test-secret|metric-rate|192.0.2.1')
    await db.run("UPDATE rate SET count = 5000 WHERE key = ?", 'metric:' + hash)
    assert.equal((await call('POST', '/api/themes/work/view')).status, 429)
    assert.ok(!(await db.all<{ key: string }>('SELECT key FROM rate')).some(row => row.key.includes('192.0.2.1')))
  })

  it('matches whitespace-separated search words across nonconsecutive fields and tags with AND semantics', async () => {
    const { call, work } = await setup()
    await work('night', 'listed', '蓝金 港湾', '["星空","Dark"]')
    await work('garden', 'listed', '清晨花园', '["浅色","花园"]')
    const words = (await call('GET', '/api/themes?q=' + encodeURIComponent('港湾\t夜色  owner\n星空'))).body
    assert.deepEqual(words.themes.map((theme: any) => theme.id), ['night'])
    assert.equal(words.total, 1)
    assert.equal((await call('GET', '/api/themes?q=' + encodeURIComponent('港湾 花园'))).body.total, 0)
    assert.deepEqual((await call('GET', '/api/themes?q=' + encodeURIComponent('星空'))).body.themes.map((theme: any) => theme.id), ['night'])
    assert.equal((await call('GET', '/api/themes?tag=dark')).body.total, 1)
    assert.equal((await call('GET', '/api/themes?q=' + encodeURIComponent(Array(21).fill('a').join(' ')))).status, 400)
    assert.equal((await call('GET', '/api/themes?q=' + 'a'.repeat(201))).status, 400)
  })

  it('supports literal queries up to 200 characters under the D1 50-byte LIKE pattern limit', async () => {
    const { call, work, db } = await setup(false, true)
    const chinese = '星'.repeat(200), ascii = 'a'.repeat(200)
    await work('long-chinese', 'listed', '长中文说明')
    await work('long-ascii', 'listed', 'Long English description')
    await db.run('UPDATE versions SET description = ? WHERE theme_id = ?', chinese, 'long-chinese')
    await db.run('UPDATE versions SET description = ? WHERE theme_id = ?', ascii, 'long-ascii')
    for (const [query, expectedId] of [[chinese.slice(0, 20), 'long-chinese'], [chinese, 'long-chinese'], [ascii, 'long-ascii']]) {
      assert.ok(new TextEncoder().encode(query).byteLength > 50)
      const result = await call('GET', '/api/themes?q=' + encodeURIComponent(query))
      assert.equal(result.status, 200)
      assert.equal(result.body.total, 1)
      assert.equal(result.body.themes[0].id, expectedId)
    }
  })

  it('filters stable owner IDs before counting and paginating their public works', async () => {
    const { call, work, db, owner, visitor } = await setup()
    for (let i = 0; i < 5; i++) await work('author-' + i)
    await work('author-private', 'unlisted')
    await db.run("UPDATE themes SET owner_id = ? WHERE id IN ('author-1','author-3')", visitor.id)
    const first = (await call('GET', `/api/themes?ownerId=${owner.id}&limit=2&offset=0`)).body
    const next = (await call('GET', `/api/themes?ownerId=${owner.id}&limit=2&offset=2`)).body
    assert.equal(first.total, 3)
    assert.deepEqual(first.themes.map((theme: any) => theme.id), ['author-0', 'author-2'])
    assert.equal(first.more, true)
    assert.deepEqual(next.themes.map((theme: any) => theme.id), ['author-4'])
    assert.equal(next.more, false)
    assert.equal((await call('GET', '/api/themes?ownerId=9999')).body.total, 0)
    for (const id of ['', '0', '-1', '1.5', 'NaN', '1 OR 1=1', '9007199254740992']) {
      assert.equal((await call('GET', '/api/themes?ownerId=' + encodeURIComponent(id))).status, 400, id)
    }
  })

  it('finds full quoted media references under the D1 LIKE limit without matching partial keys', async () => {
    const { call, work, db, blobs } = await setup(false, true)
    await work('decor')
    const key = 'a'.repeat(64) + '.png', storageKey = 'media/' + key
    await blobs.put(storageKey, new Uint8Array([1, 2, 3]), 'image/png')
    await db.run('UPDATE versions SET summary = ? WHERE theme_id = ?', JSON.stringify({ stickers: [{ key: storageKey }] }), 'decor')
    assert.equal((await call('GET', '/api/media/' + key)).status, 200)
    await db.run('UPDATE versions SET summary = ? WHERE theme_id = ?', JSON.stringify({ note: 'prefix-' + storageKey + '-suffix' }), 'decor')
    assert.equal((await call('GET', '/api/media/' + key)).status, 404)
  })

  it('deletes unreferenced media while preserving another author’s exact shared references within the D1 LIKE limit', async () => {
    const { call, work, db, blobs, owner, visitor } = await setup(false, true)
    await work('owner-decor')
    await work('shared-survivor')
    await db.run('UPDATE themes SET owner_id = ? WHERE id = ?', visitor.id, 'shared-survivor')
    const shared = 'media/' + 'b'.repeat(64) + '.png', own = 'media/' + 'c'.repeat(64) + '.png'
    await blobs.put(shared, new Uint8Array([1, 2]), 'image/png')
    await blobs.put(own, new Uint8Array([3, 4]), 'image/png')
    await db.run('UPDATE versions SET summary = ? WHERE theme_id = ?', JSON.stringify({ stickers: [{ key: shared }, { key: own }] }), 'owner-decor')
    await db.run('UPDATE versions SET summary = ? WHERE theme_id = ?', JSON.stringify({ stickers: [{ key: shared }], note: 'prefix-' + own + '-suffix' }), 'shared-survivor')
    assert.equal((await call('DELETE', '/api/me', owner, { confirm: owner.login })).status, 200)
    assert.equal((await call('GET', '/api/media/' + own.slice('media/'.length))).status, 404)
    assert.ok(await blobs.get(shared))
    const afterGrace = new Date(Date.parse(AT) + DEFAULT_BLOB_GC_GRACE_MS + 1000).toISOString()
    await sweepDeferredBlobs({ db, blobs, config: { adminLogins: [], devLogin: false, secret: 'x' } }, afterGrace)
    assert.equal(await blobs.get(own), null)
    assert.ok(await blobs.get(shared))
    assert.equal((await db.get<{ owner_id: number }>('SELECT owner_id FROM themes WHERE id = ?', 'shared-survivor'))?.owner_id, visitor.id)
    assert.equal((await call('GET', '/api/media/' + shared.slice('media/'.length))).status, 200)
  })

  it('treats wildcard and SQL-looking search/tag values literally and rejects non-allowlisted sort keys', async () => {
    const { call, work, db } = await setup()
    await work('literal', 'listed', '100%_蓝\\金', '["star%_shine","plain"]')
    await work('other', 'listed', '100XX蓝金', '["starXXshine"]')
    for (const q of ['100%_', '蓝\\金', 'star%_shine']) {
      assert.deepEqual((await call('GET', '/api/themes?q=' + encodeURIComponent(q))).body.themes.map((theme: any) => theme.id), ['literal'], q)
    }
    assert.equal((await call('GET', '/api/themes?tag=' + encodeURIComponent('star%_shine'))).body.total, 1)
    for (const key of ['q', 'tag']) {
      assert.equal((await call('GET', `/api/themes?${key}=` + encodeURIComponent("' OR 1=1 --"))).body.total, 0)
    }
    for (const sort of ['constructor', 'toString', '__proto__', 'newest; DROP TABLE themes']) {
      assert.equal((await call('GET', '/api/themes?sort=' + encodeURIComponent(sort))).status, 400)
    }
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM themes'))!.n, 2)
  })

  it('lets only one concurrent version decision publish or reject, with one matching audit record', async () => {
    const { call, work, db, admin, visitor } = await setup()
    await db.run("UPDATE users SET role = 'admin' WHERE id = ?", visitor.id)
    const run = db.run.bind(db), batch = db.batch.bind(db)
    for (const decisions of [['reject', 'approve'], ['approve', 'reject']] as const) {
      db.run = run
      db.batch = batch
      const themeId = 'review-' + decisions[0]
      await work(themeId, 'unlisted', '待审作品')
      await db.run('UPDATE themes SET current_version_id = NULL WHERE id = ?', themeId)
      await db.run("UPDATE versions SET status = 'pending', reviewed_at = NULL WHERE theme_id = ?", themeId)
      const versionId = (await db.get<{ id: number }>('SELECT id FROM versions WHERE theme_id = ?', themeId))!.id
      // Both requests reach the storage write boundary before either may commit.
      // This reproduces overlapping requests without relying on body-parser scheduling.
      let writes = 0, release!: () => void
      const gate = new Promise<void>(resolve => { release = resolve })
      const meet = async (query: string) => {
        if (!/^UPDATE versions SET status\b/.test(query)) return
        if (++writes === 2) release()
        await gate
      }
      db.run = async (query, ...params) => { await meet(query); return run(query, ...params) }
      db.batch = async statements => {
        for (const statement of statements) await meet(statement.sql)
        return batch(statements)
      }
      const results = await Promise.allSettled([
        call('POST', `/api/admin/versions/${versionId}/decision`, admin, { decision: decisions[0], reason: '审核说明' }),
        call('POST', `/api/admin/versions/${versionId}/decision`, visitor, { decision: decisions[1], reason: '另一决定' }),
      ])
      const version = (await db.get<{ status: string; reviewer_id: number; review_reason: string; reviewed_at: string }>('SELECT * FROM versions WHERE id = ?', versionId))!
      const theme = (await db.get<{ status: string; current_version_id: number | null }>('SELECT * FROM themes WHERE id = ?', themeId))!
      if (theme.current_version_id !== null) {
        assert.equal((await db.get<{ status: string }>('SELECT status FROM versions WHERE id = ?', theme.current_version_id))!.status, 'approved')
      }
      const responses = results.map(result => { assert.equal(result.status, 'fulfilled'); return result.status === 'fulfilled' ? result.value : null! })
      assert.deepEqual(responses.map(result => result.status).sort(), [200, 409])
      const winner = responses.findIndex(result => result.status === 200)
      const winningDecision = decisions[winner]
      assert.equal(version.status, winningDecision === 'approve' ? 'approved' : 'rejected')
      assert.equal(version.reviewer_id, [admin.id, visitor.id][winner])
      assert.equal(version.review_reason, ['审核说明', '另一决定'][winner])
      assert.equal(theme.status, winningDecision === 'approve' ? 'listed' : 'unlisted')
      assert.equal(theme.current_version_id, winningDecision === 'approve' ? versionId : null)
      const audit = await db.all<{ action: string; detail: string; at: string; actor_id: number; actor_login: string }>('SELECT * FROM audit WHERE target = ?', themeId)
      assert.equal(audit.length, 1)
      assert.equal(audit[0].action, winningDecision)
      assert.equal(audit[0].detail, `待审作品 1.0.0${winningDecision === 'reject' ? ': ' + version.review_reason : ''}`)
      assert.equal(audit[0].at, version.reviewed_at)
      assert.equal(audit[0].actor_id, version.reviewer_id)
      assert.equal(audit[0].actor_login, [admin.login, visitor.login][winner])
    }
  })

  it('validates rejection reasons before writing and preserves a published version when a new version is rejected', async () => {
    const { call, work, db, admin } = await setup()
    await work('published')
    const original = (await db.get<{ current_version_id: number }>("SELECT current_version_id FROM themes WHERE id = 'published'"))!.current_version_id
    await db.run(`INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at)
      VALUES ('published','2.0.0','pending','新稿','remix','原创','packs/published-2','def',3,'{}','[]',?)`, AT)
    const pending = (await db.get<{ id: number }>("SELECT id FROM versions WHERE theme_id = 'published' AND version = '2.0.0'"))!.id
    assert.equal((await call('POST', `/api/admin/versions/${pending}/decision`, admin, { decision: 'reject', reason: 'x' })).status, 400)
    assert.equal((await call('POST', '/api/admin/versions/99999/decision', admin, { decision: 'reject', reason: '' })).status, 400)
    assert.equal((await db.get<{ status: string }>('SELECT status FROM versions WHERE id = ?', pending))!.status, 'pending')
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM audit'))!.n, 0)
    assert.equal((await call('POST', `/api/admin/versions/${pending}/decision`, admin, { decision: 'reject', reason: '需要调整' })).status, 200)
    assert.equal((await call('POST', `/api/admin/versions/${pending}/decision`, admin, { decision: 'approve' })).status, 409)
    assert.equal((await call('POST', '/api/admin/versions/99999/decision', admin, { decision: 'approve' })).status, 404)
    const state = (await db.get<{ status: string; current_version_id: number }>("SELECT status,current_version_id FROM themes WHERE id = 'published'"))!
    assert.deepEqual([state.status, state.current_version_id], ['listed', original])
    assert.equal((await call('GET', '/api/themes/published')).body.theme.version, '1.0.0')
    assert.equal((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit WHERE target = 'published'"))!.n, 1)
    const before = await db.all('SELECT * FROM audit')
    await migrate(db)
    assert.deepEqual(await db.all('SELECT * FROM audit'), before)
    assert.equal((await db.get<{ current_version_id: number }>("SELECT current_version_id FROM themes WHERE id = 'published'"))!.current_version_id, original)
  })

  it('keeps a winning review audit when its authenticated reviewer is concurrently deleted', async () => {
    const { call, work, db, admin } = await setup()
    await work('reviewer-deleted', 'unlisted')
    await db.run("UPDATE themes SET current_version_id = NULL WHERE id = 'reviewer-deleted'")
    await db.run("UPDATE versions SET status = 'pending', reviewed_at = NULL WHERE theme_id = 'reviewer-deleted'")
    const versionId = (await db.get<{ id: number }>("SELECT id FROM versions WHERE theme_id = 'reviewer-deleted'"))!.id
    const run = db.run.bind(db)
    let removed = false
    db.run = async (query, ...params) => {
      if (!removed && /^UPDATE versions SET status\b/.test(query)) {
        removed = true
        await run('DELETE FROM users WHERE id = ?', admin.id)
      }
      return run(query, ...params)
    }
    assert.equal((await call('POST', `/api/admin/versions/${versionId}/decision`, admin, { decision: 'approve' })).status, 200)
    const audit = await db.all<{ actor_id: number; actor_login: string | null; action: string }>("SELECT * FROM audit WHERE target = 'reviewer-deleted'")
    assert.equal(audit.length, 1)
    assert.equal(audit[0].actor_id, admin.id)
    assert.equal(audit[0].actor_login, null)
    assert.equal(audit[0].action, 'approve')
    assert.equal((await db.get<{ status: string }>('SELECT status FROM versions WHERE id = ?', versionId))!.status, 'approved')
  })

  it('cleans metrics and community privacy data on account/work deletion', async () => {
    const { call, work, owner, visitor, db } = await setup()
    await work()
    await call('PUT', '/api/themes/work/like', visitor)
    await call('POST', '/api/themes/work/view')
    await call('POST', '/api/themes/work/comments', visitor, { body: 'hello' })
    await call('PUT', '/api/profiles/' + owner.id + '/follow', visitor)
    await call('PATCH', '/api/me/profile', visitor, { nickname: '访客' })
    await call('DELETE', '/api/me', owner, { confirm: owner.login })
    for (const table of ['metric_likes', 'metric_daily', 'metric_seen', 'metric_download_baseline', 'content_comments', 'content_notifications', 'content_follows']) {
      assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM ' + table))!.n, 0, table)
    }
    await call('PUT', '/api/themes/official-harbor/like', visitor)
    await call('DELETE', '/api/me', visitor, { confirm: visitor.login })
    for (const table of ['metric_likes', 'content_profiles']) assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM ' + table))!.n, 0, table)
  })
})
