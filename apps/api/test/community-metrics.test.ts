import { strict as assert } from 'node:assert'
import { afterEach, describe, it } from 'node:test'
import { createCommunityMetrics, migrateMetrics } from '../src/community-metrics.ts'
import type { Db } from '../src/types.ts'
// @ts-ignore — plain JS module
import { openSqlite } from '../node/storage.mjs'

const open: Array<Db & { close(): void }> = []
afterEach(() => { for (const db of open.splice(0)) db.close() })

async function fixture(legacy: Array<[string, string, number]> = []) {
  const db: Db & { close(): void } = openSqlite(':memory:')
  open.push(db)
  await db.run('CREATE TABLE users (id INTEGER PRIMARY KEY)')
  await db.run('CREATE TABLE themes (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, status TEXT NOT NULL)')
  await db.run('CREATE TABLE downloads (theme_id TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(theme_id, day))')
  for (const id of [1, 2, 3, 4]) await db.run('INSERT INTO users(id) VALUES (?)', id)
  for (const [id, owner, status] of [['a', 1, 'listed'], ['b', 1, 'listed'], ['c', 1, 'listed'], ['pending', 1, 'unlisted'], ['removed', 1, 'removed']] as const) {
    await db.run('INSERT INTO themes(id,owner_id,status) VALUES (?,?,?)', id, owner, status)
  }
  for (const [id, day, count] of legacy) await db.run('INSERT INTO downloads(theme_id,day,count) VALUES (?,?,?)', id, day, count)
  let at = new Date('2026-10-01T00:00:00.000Z')
  await migrateMetrics(db, at)
  const options = { db, secret: 'private-stable-salt', now: () => at, officialIds: ['official-one'] }
  return { db, metrics: createCommunityMetrics(options), other: () => createCommunityMetrics(options), at: (iso: string) => { at = new Date(iso) } }
}

describe('community metrics', () => {
  it('preserves old cumulative downloads once without inventing historical daily data', async () => {
    const { db, metrics, at } = await fixture([['a', '2026-09-15', 7], ['a', '2026-09-16', 2]])
    assert.equal((await metrics.stats('a')).downloads, 9)
    await metrics.recordDownload('a', 'visitor')
    await db.run("INSERT INTO downloads(theme_id,day,count) VALUES ('a','2026-10-01',50)")
    at('2026-10-02T00:00:00.000Z')
    await Promise.all([migrateMetrics(db, new Date('2026-10-02T00:00:00Z')), migrateMetrics(db)])
    assert.equal((await metrics.stats('a')).downloads, 10)
    const day = await metrics.rankings({ period: 'day', metric: 'downloads' })
    assert.equal(day.items.find(x => x.workId === 'a')?.downloads, 0)
    assert.equal(day.trackingSince, '2026-10-01T00:00:00.000Z')
    assert.equal((await metrics.rankings({ period: 'all', metric: 'downloads' })).items[0].downloads, 10)
  })

  it('makes likes idempotent across service instances and keeps viewer state separate', async () => {
    const { metrics, other } = await fixture()
    await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? other() : metrics).setLike('a', 2, true)))
    assert.equal((await metrics.stats('a', 2)).likes, 1)
    assert.equal((await metrics.stats('a', 2)).liked, true)
    assert.equal((await metrics.stats('a', 3)).liked, false)
    await metrics.setLike('a', 3, true)
    assert.equal((await metrics.stats('a')).likes, 2)
    await metrics.setLike('a', 2, false)
    await metrics.setLike('a', 2, false)
    assert.equal((await metrics.stats('a')).likes, 1)
  })

  it('retains first-like time through cancellation and re-liking on a later day', async () => {
    const { metrics, at } = await fixture()
    at('2026-10-04T15:59:59.999Z')
    await metrics.setLike('a', 2, true)
    await metrics.setLike('a', 2, false)
    at('2026-10-04T16:00:00.000Z')
    await metrics.setLike('a', 2, true)
    assert.equal((await metrics.stats('a', 2)).likes, 1)
    for (const period of ['day', 'week'] as const) {
      const board = await metrics.rankings({ period, metric: 'likes' })
      assert.equal(board.items.find(x => x.workId === 'a')?.likes, 0)
    }
    assert.equal((await metrics.rankings({ period: 'month', metric: 'likes' })).items[0].likes, 1)
  })

  it('rejects self-likes, unknown users and invalid user ids without writing likes', async () => {
    const { metrics } = await fixture()
    await assert.rejects(metrics.setLike('a', 1, true), { status: 403 })
    await assert.rejects(metrics.setLike('a', 99, true), { status: 401 })
    await assert.rejects(metrics.setLike('a', 0, true), { status: 401 })
    assert.equal((await metrics.stats('a')).likes, 0)
  })

  it('deduplicates simultaneous views and downloads independently per work, visitor and Beijing day', async () => {
    const { metrics, other, at } = await fixture()
    at('2026-10-31T15:59:59.999Z')
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? other() : metrics).recordView('a', 'same-visitor')))
    assert.equal(results.filter(x => x.counted).length, 1)
    await Promise.all(Array.from({ length: 20 }, () => metrics.recordDownload('a', 'same-visitor')))
    await metrics.recordView('a', 'different-visitor')
    await metrics.recordView('b', 'same-visitor')
    assert.equal((await metrics.stats('a')).views, 2)
    assert.equal((await metrics.stats('a')).downloads, 1)
    assert.equal((await metrics.stats('b')).views, 1)
    at('2026-10-31T16:00:00.000Z')
    assert.equal((await metrics.recordView('a', 'same-visitor')).counted, true)
    assert.equal((await metrics.recordDownload('a', 'same-visitor')).counted, true)
    assert.equal((await metrics.stats('a')).views, 3)
    assert.equal((await metrics.stats('a')).downloads, 2)
  })

  it('stores only salted hashes of visitor values and prunes expired seen rows without losing totals', async () => {
    const { db, metrics, at } = await fixture()
    await metrics.recordView('a', '192.0.2.123-secret-visitor')
    await metrics.recordDownload('a', '192.0.2.123-secret-visitor')
    const seen = await db.all<{ hash: string; day: string }>('SELECT hash,day FROM metric_seen')
    assert.equal(seen.length, 2)
    assert.notEqual(seen[0].hash, seen[1].hash)
    assert.ok(seen.every(x => /^[a-f0-9]{64}$/.test(x.hash)))
    const tables = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'metric_%'")
    for (const { name } of tables) assert.ok(!JSON.stringify(await db.all(`SELECT * FROM ${name}`)).includes('192.0.2.123-secret-visitor'))
    at('2026-12-01T00:00:00.000Z')
    await metrics.recordView('a', 'new-visitor')
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM metric_seen WHERE day < ?', '2026-11-01'))?.n, 0)
    assert.equal((await metrics.stats('a')).views, 2)
    assert.equal((await metrics.stats('a')).downloads, 1)
  })

  it('does not expose pending, removed or nonexistent works through any public metric operation', async () => {
    const { metrics } = await fixture()
    for (const id of ['pending', 'removed', 'missing']) {
      await assert.rejects(metrics.stats(id), { status: 404 })
      await assert.rejects(metrics.setLike(id, 2, true), { status: 404 })
      await assert.rejects(metrics.recordView(id, 'visitor'), { status: 404 })
      await assert.rejects(metrics.recordDownload(id, 'visitor'), { status: 404 })
    }
    assert.deepEqual((await metrics.rankings({ period: 'all', metric: 'combined' })).items.map(x => x.workId), ['a', 'b', 'c', 'official-one'])
  })

  it('hides downlisted works immediately and restores their preserved counts when relisted', async () => {
    const { db, metrics } = await fixture()
    await metrics.setLike('a', 2, true)
    await metrics.recordView('a', 'visitor')
    await db.run("UPDATE themes SET status='removed' WHERE id='a'")
    await assert.rejects(metrics.stats('a'), { status: 404 })
    assert.ok(!(await metrics.rankings({ period: 'all', metric: 'combined' })).items.some(x => x.workId === 'a'))
    await db.run("UPDATE themes SET status='listed' WHERE id='a'")
    assert.equal((await metrics.stats('a')).likes, 1)
    assert.equal((await metrics.stats('a')).views, 1)
  })

  it('supports trusted official ids without creating fake owners and ignores untrusted ids', async () => {
    const { metrics } = await fixture()
    await metrics.setLike('official-one', 1, true)
    await metrics.recordView('official-one', 'visitor')
    await metrics.recordDownload('official-one', 'visitor')
    const stats = await metrics.stats('official-one', 1)
    assert.deepEqual([stats.likes, stats.downloads, stats.views, stats.liked], [1, 1, 1, true])
    await assert.rejects(metrics.recordView('official-other', 'visitor'), { status: 404 })
  })

  it('never lets an official-id collision bypass a community slot visibility or owner', async () => {
    const { db } = await fixture()
    const metrics = createCommunityMetrics({ db, secret: 'salt', officialIds: ['pending', 'removed', 'a'] })
    await assert.rejects(metrics.stats('pending'), { status: 404 })
    await assert.rejects(metrics.stats('removed'), { status: 404 })
    await assert.rejects(metrics.setLike('a', 1, true), { status: 403 })
    assert.deepEqual((await metrics.rankings({ period: 'all', metric: 'combined' })).items.map(x => x.workId), ['a', 'b', 'c'])
    const noOfficials = createCommunityMetrics({ db, secret: 'salt' })
    assert.equal((await noOfficials.rankings({ period: 'all', metric: 'views' })).total, 3)
  })

  it('rolls back the seen marker if its aggregate counter fails to commit', async () => {
    const { db, metrics } = await fixture()
    await db.run("CREATE TRIGGER reject_metric BEFORE INSERT ON metric_daily BEGIN SELECT RAISE(ABORT, 'counter unavailable'); END")
    await assert.rejects(metrics.recordDownload('a', 'visitor'), /counter unavailable/)
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM metric_seen'))?.n, 0)
    await db.run('DROP TRIGGER reject_metric')
    assert.equal((await metrics.recordDownload('a', 'visitor')).counted, true)
    assert.equal((await metrics.stats('a')).downloads, 1)
  })

  it('changes the stored visitor hash when the server salt differs', async () => {
    const first = await fixture(), second = await fixture()
    await first.metrics.recordView('a', 'same-visitor')
    const salted = createCommunityMetrics({ db: second.db, secret: 'another-private-salt', now: () => new Date('2026-10-01T00:00:00.000Z') })
    await salted.recordView('a', 'same-visitor')
    const one = await first.db.get<{ hash: string }>('SELECT hash FROM metric_seen')
    const two = await second.db.get<{ hash: string }>('SELECT hash FROM metric_seen')
    assert.notEqual(one?.hash, two?.hash)
  })

  it('uses Beijing natural day, Monday week and calendar month boundaries', async () => {
    const { metrics, at } = await fixture()
    at('2026-10-25T15:59:59.999Z')
    await metrics.recordView('a', 'visitor')
    at('2026-10-25T16:00:00.000Z')
    await metrics.recordView('a', 'visitor')
    at('2026-10-31T15:59:59.999Z')
    await metrics.recordView('a', 'visitor')
    let board = await metrics.rankings({ period: 'week', metric: 'views' })
    assert.equal(board.start, '2026-10-25T16:00:00.000Z')
    assert.equal(board.end, '2026-11-01T16:00:00.000Z')
    assert.equal(board.items.find(x => x.workId === 'a')?.views, 2)
    at('2026-10-31T16:00:00.000Z')
    await metrics.recordView('a', 'visitor')
    board = await metrics.rankings({ period: 'month', metric: 'views' })
    assert.equal(board.start, '2026-10-31T16:00:00.000Z')
    assert.equal(board.end, '2026-11-30T16:00:00.000Z')
    assert.equal(board.timezone, 'Asia/Shanghai')
    assert.equal(board.items.find(x => x.workId === 'a')?.views, 1)
    assert.equal((await metrics.rankings({ period: 'day', metric: 'views' })).items[0].views, 1)
    assert.equal((await metrics.rankings({ period: 'all', metric: 'views' })).items[0].views, 4)
  })

  it('handles the year boundary and leap February as natural calendar periods', async () => {
    const { metrics, at } = await fixture()
    at('2027-12-31T16:00:00.000Z')
    const january = await metrics.rankings({ period: 'month', metric: 'views' })
    assert.equal(january.start, '2027-12-31T16:00:00.000Z')
    assert.equal(january.end, '2028-01-31T16:00:00.000Z')
    at('2028-02-29T12:00:00.000Z')
    const february = await metrics.rankings({ period: 'month', metric: 'views' })
    assert.equal(february.start, '2028-01-31T16:00:00.000Z')
    assert.equal(february.end, '2028-02-29T16:00:00.000Z')
  })

  it('sorts by the selected metric, exposes log-weighted score, and uses stable ties and pagination', async () => {
    const { metrics } = await fixture()
    await metrics.setLike('a', 2, true)
    for (let i = 0; i < 5; i++) await metrics.recordView('b', `visitor-${i}`)
    await metrics.recordDownload('c', 'visitor')
    const combined = await metrics.rankings({ period: 'all', metric: 'combined', limit: 2, offset: 0 })
    assert.equal(combined.total, 4)
    assert.deepEqual(combined.items.map(x => [x.rank, x.workId]), [[1, 'a'], [2, 'c']])
    assert.ok(Math.abs(combined.items[0].score - 3.4657359027997265) < 1e-12)
    assert.equal(combined.formula, '5*ln(1+likes)+3*ln(1+downloads)+ln(1+views)')
    assert.deepEqual((await metrics.rankings({ period: 'all', metric: 'combined', limit: 2, offset: 2 })).items.map(x => [x.rank, x.workId]), [[3, 'b'], [4, 'official-one']])
    assert.equal((await metrics.rankings({ period: 'all', metric: 'views' })).items[0].workId, 'b')
    assert.equal((await metrics.rankings({ period: 'all', metric: 'downloads' })).items[0].workId, 'c')
    assert.deepEqual((await metrics.rankings({ period: 'day', metric: 'likes', offset: 10 })).items, [])
  })

  it('rejects invalid periods, metrics, paging and empty visitor values', async () => {
    const { metrics } = await fixture()
    await assert.rejects(metrics.rankings({ period: 'year' as never, metric: 'views' }), { status: 400 })
    await assert.rejects(metrics.rankings({ period: 'all', metric: 'favorites' as never }), { status: 400 })
    for (const bad of [{ limit: 0 }, { limit: 101 }, { offset: -1 }, { limit: 1.5 }, { offset: NaN }]) {
      await assert.rejects(metrics.rankings({ period: 'all', metric: 'views', ...bad }), { status: 400 })
    }
    await assert.rejects(metrics.recordView('a', ''), { status: 400 })
    await assert.rejects(metrics.recordDownload('a', ''), { status: 400 })
  })
})
