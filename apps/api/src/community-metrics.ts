import { HttpError } from './http.ts'
import type { Db, SqlValue } from './types.ts'

export const METRICS_SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS metric_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    tracking_since TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS metric_download_baseline (
    work_id TEXT PRIMARY KEY,
    downloads INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS metric_likes (
    work_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    first_liked_at TEXT NOT NULL,
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    PRIMARY KEY (work_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS metric_likes_period ON metric_likes(active, first_liked_at, work_id)`,
  `CREATE TABLE IF NOT EXISTS metric_daily (
    work_id TEXT NOT NULL,
    day TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    downloads INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (work_id, day)
  )`,
  `CREATE INDEX IF NOT EXISTS metric_daily_period ON metric_daily(day, work_id)`,
  `CREATE TABLE IF NOT EXISTS metric_seen (
    hash TEXT PRIMARY KEY,
    work_id TEXT NOT NULL,
    day TEXT NOT NULL,
    metric TEXT NOT NULL CHECK (metric IN ('views', 'downloads'))
  )`,
  `CREATE INDEX IF NOT EXISTS metric_seen_day ON metric_seen(day)`,
  // A single INSERT commits both de-duplication and its counter on SQLite and D1.
  `CREATE TRIGGER IF NOT EXISTS metric_seen_insert AFTER INSERT ON metric_seen BEGIN
    INSERT INTO metric_daily (work_id, day, views, downloads)
    VALUES (NEW.work_id, NEW.day, CASE WHEN NEW.metric = 'views' THEN 1 ELSE 0 END,
      CASE WHEN NEW.metric = 'downloads' THEN 1 ELSE 0 END)
    ON CONFLICT(work_id, day) DO UPDATE SET
      views = views + excluded.views, downloads = downloads + excluded.downloads;
  END`,
  `CREATE TRIGGER IF NOT EXISTS metric_user_deleted AFTER DELETE ON users BEGIN
    DELETE FROM metric_likes WHERE user_id = OLD.id;
  END`,
  `CREATE TRIGGER IF NOT EXISTS metric_work_deleted AFTER DELETE ON themes BEGIN
    DELETE FROM metric_likes WHERE work_id = OLD.id;
    DELETE FROM metric_daily WHERE work_id = OLD.id;
    DELETE FROM metric_seen WHERE work_id = OLD.id;
    DELETE FROM metric_download_baseline WHERE work_id = OLD.id;
  END`,
]

/** Run after the base schema. Old download days cannot describe new metric periods. */
export async function migrateMetrics(db: Db, now = new Date()): Promise<void> {
  await db.batch([
    ...METRICS_SCHEMA.map(sql => ({ sql, params: [] })),
    { sql: `INSERT INTO metric_download_baseline (work_id, downloads)
      SELECT theme_id, SUM(count) FROM downloads
      WHERE NOT EXISTS (SELECT 1 FROM metric_meta WHERE id = 1)
      GROUP BY theme_id ON CONFLICT(work_id) DO NOTHING`, params: [] },
    { sql: 'INSERT INTO metric_meta (id, tracking_since) VALUES (1, ?) ON CONFLICT(id) DO NOTHING', params: [now.toISOString()] },
  ])
}

export type RankingPeriod = 'day' | 'week' | 'month' | 'all'
export type RankingMetric = 'combined' | 'likes' | 'downloads' | 'views'
export type MetricStats = { likes: number; downloads: number; views: number; liked: boolean; trackingSince: string }
export type RankingItem = { workId: string; likes: number; downloads: number; views: number; score: number; rank: number }
export type RankingOptions = { period: RankingPeriod; metric: RankingMetric; limit?: number; offset?: number }

const BEIJING = 8 * 60 * 60 * 1000
const DAY = 24 * 60 * 60 * 1000
const FORMULA = '5*ln(1+likes)+3*ln(1+downloads)+ln(1+views)'

function dayOf(now: Date): string { return new Date(now.getTime() + BEIJING).toISOString().slice(0, 10) }

function periodRange(period: RankingPeriod, now: Date): { start: string | null; end: string | null; firstDay: string | null; lastDay: string | null } {
  if (period === 'all') return { start: null, end: null, firstDay: null, lastDay: null }
  const local = new Date(now.getTime() + BEIJING)
  let start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())
  let end = start + DAY
  if (period === 'week') {
    start -= ((local.getUTCDay() + 6) % 7) * DAY
    end = start + 7 * DAY
  } else if (period === 'month') {
    start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1)
    end = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1)
  }
  return {
    start: new Date(start - BEIJING).toISOString(), end: new Date(end - BEIJING).toISOString(),
    firstDay: new Date(start).toISOString().slice(0, 10), lastDay: new Date(end).toISOString().slice(0, 10),
  }
}

type MetricRow = { work_id: string; likes: number; downloads: number; views: number; liked?: number }

/** Only server-owned official IDs belong here. Visitor keys must come from trusted request context. */
export function createCommunityMetrics({ db, secret, now = () => new Date(), officialIds = [] }: {
  db: Db; secret: string; now?: () => Date; officialIds?: readonly string[]
}) {
  if (!secret) throw new Error('A stable secret is required for visitor de-duplication')
  const officials = new Set(officialIds)
  let signingKey: Promise<CryptoKey> | undefined

  // An existing community slot always keeps its visibility and ownership rules.
  const visible = `(EXISTS (SELECT 1 FROM themes WHERE id = ? AND status = 'listed')
    OR (? = 1 AND NOT EXISTS (SELECT 1 FROM themes WHERE id = ?)))`
  const visibilityParams = (id: string): SqlValue[] => [id, officials.has(id) ? 1 : 0, id]

  async function requirePublic(id: string): Promise<{ owner_id: number } | null> {
    const theme = await db.get<{ owner_id: number; status: string }>('SELECT owner_id, status FROM themes WHERE id = ?', id)
    if (theme ? theme.status !== 'listed' : !officials.has(id)) throw new HttpError(404, 'not-found', '作品不存在。')
    return theme
  }

  async function trackingSince(): Promise<string> {
    const meta = await db.get<{ tracking_since: string }>('SELECT tracking_since FROM metric_meta WHERE id = 1')
    if (!meta) throw new Error('Run migrateMetrics after the base database migration')
    return meta.tracking_since
  }

  async function stats(workId: string, userId?: number): Promise<MetricStats> {
    const row = await db.get<MetricRow>(`SELECT ? AS work_id,
      (SELECT COUNT(*) FROM metric_likes WHERE work_id = ? AND active = 1) AS likes,
      COALESCE((SELECT downloads FROM metric_download_baseline WHERE work_id = ?), 0)
        + COALESCE((SELECT SUM(downloads) FROM metric_daily WHERE work_id = ?), 0) AS downloads,
      COALESCE((SELECT SUM(views) FROM metric_daily WHERE work_id = ?), 0) AS views,
      EXISTS(SELECT 1 FROM metric_likes WHERE work_id = ? AND user_id = ? AND active = 1) AS liked
      WHERE ${visible}`, workId, workId, workId, workId, workId, workId, userId ?? null, ...visibilityParams(workId))
    if (!row) throw new HttpError(404, 'not-found', '作品不存在。')
    return { likes: Number(row.likes), downloads: Number(row.downloads), views: Number(row.views), liked: !!row.liked, trackingSince: await trackingSince() }
  }

  async function setLike(workId: string, userId: number, liked: boolean): Promise<MetricStats> {
    const theme = await requirePublic(workId)
    if (!Number.isSafeInteger(userId) || userId <= 0 || !await db.get('SELECT id FROM users WHERE id = ?', userId)) {
      throw new HttpError(401, 'sign-in', '请先登录。')
    }
    if (liked && theme?.owner_id === userId) throw new HttpError(403, 'own-work', '不能给自己的作品点赞。')
    if (liked) {
      await db.run(`INSERT INTO metric_likes (work_id, user_id, first_liked_at, active)
        SELECT ?, ?, ?, 1 WHERE ${visible}
          AND EXISTS (SELECT 1 FROM users WHERE id = ?)
          AND NOT EXISTS (SELECT 1 FROM themes WHERE id = ? AND owner_id = ?)
        ON CONFLICT(work_id, user_id) DO UPDATE SET active = 1`,
      workId, userId, now().toISOString(), ...visibilityParams(workId), userId, workId, userId)
    } else {
      await db.run(`UPDATE metric_likes SET active = 0 WHERE work_id = ? AND user_id = ? AND ${visible}`,
        workId, userId, ...visibilityParams(workId))
    }
    return stats(workId, userId)
  }

  async function record(workId: string, visitorKey: string, metric: 'views' | 'downloads'): Promise<{ counted: boolean; stats: MetricStats }> {
    await requirePublic(workId)
    if (typeof visitorKey !== 'string' || !visitorKey.trim() || visitorKey.length > 4096) throw new HttpError(400, 'visitor-required', '缺少有效的访客标识。')
    const at = now()
    const day = dayOf(at)
    signingKey ??= crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const signature = await crypto.subtle.sign('HMAC', await signingKey,
      new TextEncoder().encode(JSON.stringify(['community-metrics-v1', day, metric, workId, visitorKey])))
    const hash = [...new Uint8Array(signature)].map(x => x.toString(16).padStart(2, '0')).join('')
    const result = await db.run(`INSERT INTO metric_seen (hash, work_id, day, metric)
      SELECT ?, ?, ?, ? WHERE ${visible} ON CONFLICT(hash) DO NOTHING`, hash, workId, day, metric, ...visibilityParams(workId))
    // Retain a short overlap so delayed requests cannot reopen yesterday's deduplication bucket.
    await db.run('DELETE FROM metric_seen WHERE day < ?', dayOf(new Date(at.getTime() - 35 * DAY)))
    return { counted: result.changes > 0, stats: await stats(workId) }
  }

  async function rankings({ period, metric, limit = 20, offset = 0 }: RankingOptions) {
    if (!['day', 'week', 'month', 'all'].includes(period) || !['combined', 'likes', 'downloads', 'views'].includes(metric)
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0) {
      throw new HttpError(400, 'bad-ranking', '排行榜范围、指标或分页不正确。')
    }
    const range = periodRange(period, now())
    const ids = [...officials]
    const eligible = `SELECT id AS work_id FROM themes WHERE status = 'listed'${ids.length ? `
      UNION SELECT column1 AS work_id FROM (VALUES ${ids.map(() => '(?)').join(',')})
        WHERE NOT EXISTS (SELECT 1 FROM themes WHERE id = column1)` : ''}`
    const params: SqlValue[] = [...ids]
    const likeRange = range.start ? ' AND first_liked_at >= ? AND first_liked_at < ?' : ''
    if (range.start) params.push(range.start, range.end)
    const dailyRange = range.firstDay ? ' WHERE day >= ? AND day < ?' : ''
    if (range.firstDay) params.push(range.firstDay, range.lastDay)
    const rows = await db.all<MetricRow>(`WITH eligible AS (${eligible}),
      likes AS (SELECT work_id, COUNT(*) AS likes FROM metric_likes WHERE active = 1${likeRange} GROUP BY work_id),
      daily AS (SELECT work_id, SUM(downloads) AS downloads, SUM(views) AS views FROM metric_daily${dailyRange} GROUP BY work_id)
      SELECT eligible.work_id, COALESCE(likes.likes, 0) AS likes,
        COALESCE(daily.downloads, 0)${period === 'all' ? ' + COALESCE(baseline.downloads, 0)' : ''} AS downloads,
        COALESCE(daily.views, 0) AS views
      FROM eligible LEFT JOIN likes ON likes.work_id = eligible.work_id
      LEFT JOIN daily ON daily.work_id = eligible.work_id
      LEFT JOIN metric_download_baseline baseline ON baseline.work_id = eligible.work_id`, ...params)
    // JS provides the same logarithm on both hosts, independent of SQLite math extensions.
    const items = rows.map(row => ({ workId: row.work_id, likes: Number(row.likes), downloads: Number(row.downloads), views: Number(row.views),
      score: 5 * Math.log1p(Number(row.likes)) + 3 * Math.log1p(Number(row.downloads)) + Math.log1p(Number(row.views)), rank: 0 }))
    const field = metric === 'combined' ? 'score' : metric
    items.sort((a, b) => b[field] - a[field] || (a.workId < b.workId ? -1 : a.workId > b.workId ? 1 : 0))
    return { items: items.slice(offset, offset + limit).map((item, i): RankingItem => ({ ...item, rank: offset + i + 1 })),
      total: items.length, period, metric, limit, offset, timezone: 'Asia/Shanghai', start: range.start, end: range.end,
      trackingSince: await trackingSince(), formula: FORMULA }
  }

  return { stats, setLike, recordView: (id: string, visitorKey: string) => record(id, visitorKey, 'views'),
    recordDownload: (id: string, visitorKey: string) => record(id, visitorKey, 'downloads'), rankings }
}
