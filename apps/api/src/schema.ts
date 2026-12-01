import type { Db, Statement } from './types.ts'
import { migrateAuth } from './auth-service.ts'
import { migrateMetrics } from './community-metrics.ts'
import { migrateContent } from './community-content.ts'
import { migrateAiReview } from './ai-review.ts'
import { migrateAiGenerate } from './ai-generate.ts'
import { migrateUserAdmin } from './user-admin.ts'
import { migrateReviewSettings } from './review-settings.ts'

export const SCHEMA_VERSION = 2026120101
export const STRICT_MEDIA_KEY = /^media\/[0-9a-f]{64}\.(?:webp|png|jpg)$/

/** Convert a.b.c version string to a monotonic integer rank (major*100000000 + minor*10000 + patch). */
export function versionRank(version: string): number {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? '').trim())
  if (!m) return 0
  const major = Math.min(9999, Math.max(0, Number(m[1])))
  const minor = Math.min(9999, Math.max(0, Number(m[2])))
  const patch = Math.min(9999, Math.max(0, Number(m[3])))
  return major * 100_000_000 + minor * 10_000 + patch
}

/**
 * Extract verified media keys strictly from structured fields of a version's summary JSON
 * (`media`, `stickers`, `pet.key`, `frameImage.key`, `particleSprites.*.key`).
 * Never scans free-text fields such as `pet.description`.
 */
export function extractSummaryMediaKeys(summaryJson: string | null | undefined): string[] {
  if (!summaryJson) return []
  let s: unknown
  try { s = JSON.parse(summaryJson) } catch { return [] }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return []
  const rec = s as Record<string, unknown>
  const out = new Set<string>()
  const add = (val: unknown) => {
    if (typeof val === 'string' && STRICT_MEDIA_KEY.test(val)) out.add(val)
  }
  if (Array.isArray(rec.media)) {
    for (const item of rec.media) {
      if (typeof item === 'string') add(item)
      else if (item && typeof item === 'object') add((item as Record<string, unknown>).key)
    }
  }
  if (Array.isArray(rec.stickers)) {
    for (const st of rec.stickers) {
      if (st && typeof st === 'object') add((st as Record<string, unknown>).key)
    }
  }
  if (rec.pet && typeof rec.pet === 'object' && !Array.isArray(rec.pet)) {
    add((rec.pet as Record<string, unknown>).key)
  }
  if (rec.frameImage && typeof rec.frameImage === 'object' && !Array.isArray(rec.frameImage)) {
    add((rec.frameImage as Record<string, unknown>).key)
  }
  if (rec.particleSprites && typeof rec.particleSprites === 'object' && !Array.isArray(rec.particleSprites)) {
    for (const sprite of Object.values(rec.particleSprites as Record<string, unknown>)) {
      if (sprite && typeof sprite === 'object') add((sprite as Record<string, unknown>).key)
    }
  }
  return [...out]
}

const VALID_MEDIA_SQL = (expr: string) =>
  `typeof(${expr}) = 'text' AND length(${expr}) IN (74, 75) AND substr(${expr}, 1, 6) = 'media/' AND substr(${expr}, 7, 64) NOT GLOB '*[^0-9a-f]*' AND substr(${expr}, 71) IN ('.webp', '.png', '.jpg')`

const VERSION_RANK_SQL_EXPR = `
  MIN(9999, MAX(0, CAST(substr(version, 1, instr(version, '.') - 1) AS INTEGER))) * 100000000
  + MIN(9999, MAX(0, CAST(substr(substr(version, instr(version, '.') + 1), 1, instr(substr(version, instr(version, '.') + 1), '.') - 1) AS INTEGER))) * 10000
  + MIN(9999, MAX(0, CAST(substr(substr(version, instr(version, '.') + 1), instr(substr(version, instr(version, '.') + 1), '.') + 1) AS INTEGER)))`

/**
 * The database, as plain SQLite (D1 is SQLite too). Every statement is
 * idempotent, so `migrate` runs at start-up on any host. No foreign-key
 * constraints: D1 and node:sqlite treat them differently, so the code deletes
 * related rows itself, in order.
 */
export const SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    github_id INTEGER UNIQUE,
    login TEXT NOT NULL UNIQUE,
    name TEXT,
    avatar_url TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    dev INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  // A theme is a slot owned by one person; what people download are its versions.
  `CREATE TABLE IF NOT EXISTS themes (
    id TEXT PRIMARY KEY,
    owner_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'unlisted',
    current_version_id INTEGER,
    removed_reason TEXT,
    removed_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS themes_owner ON themes(owner_id)`,
  // Versions never change once approved: a new look is a new version, reviewed again.
  `CREATE TABLE IF NOT EXISTS versions (
    id INTEGER PRIMARY KEY,
    theme_id TEXT NOT NULL,
    version TEXT NOT NULL,
    version_rank INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    license TEXT NOT NULL,
    source_note TEXT NOT NULL,
    has_people INTEGER NOT NULL DEFAULT 0,
    people_note TEXT NOT NULL DEFAULT '',
    remix_of TEXT,
    pack_key TEXT NOT NULL,
    pack_sha256 TEXT NOT NULL,
    pack_bytes INTEGER NOT NULL,
    picture_key TEXT,
    summary TEXT NOT NULL,
    checks TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    reviewed_at TEXT,
    reviewer_id INTEGER,
    review_reason TEXT,
    UNIQUE(theme_id, version)
  )`,
  `CREATE INDEX IF NOT EXISTS versions_status ON versions(status)`,
  `CREATE INDEX IF NOT EXISTS versions_sha ON versions(pack_sha256)`,
  `CREATE INDEX IF NOT EXISTS versions_picture_key ON versions(picture_key)`,
  `CREATE INDEX IF NOT EXISTS versions_pack_key ON versions(pack_key)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS versions_one_pending_per_theme ON versions(theme_id) WHERE status = 'pending'`,
  `CREATE TABLE IF NOT EXISTS version_media (
    version_id INTEGER NOT NULL,
    media_key TEXT NOT NULL,
    PRIMARY KEY (version_id, media_key)
  )`,
  `CREATE INDEX IF NOT EXISTS version_media_key ON version_media(media_key)`,
  `CREATE TRIGGER IF NOT EXISTS version_media_version_deleted AFTER DELETE ON versions BEGIN
    DELETE FROM version_media WHERE version_id = OLD.id;
  END`,
  `DROP TRIGGER IF EXISTS version_media_after_insert`,
  `CREATE TRIGGER version_media_after_insert AFTER INSERT ON versions BEGIN
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, NEW.picture_key WHERE NEW.picture_key IS NOT NULL AND ${VALID_MEDIA_SQL('NEW.picture_key')};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, json_extract(s.value, '$.key')
      FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.stickers') = 'array' THEN json_extract(NEW.summary, '$.stickers') ELSE '[]' END) s
      WHERE s.type = 'object' AND ${VALID_MEDIA_SQL("json_extract(s.value, '$.key')")};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, json_extract(NEW.summary, '$.pet.key')
      WHERE json_valid(NEW.summary) AND ${VALID_MEDIA_SQL("json_extract(NEW.summary, '$.pet.key')")};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, json_extract(NEW.summary, '$.frameImage.key')
      WHERE json_valid(NEW.summary) AND ${VALID_MEDIA_SQL("json_extract(NEW.summary, '$.frameImage.key')")};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, json_extract(p.value, '$.key')
      FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.particleSprites') = 'object' THEN json_extract(NEW.summary, '$.particleSprites') ELSE '{}' END) p
      WHERE p.type = 'object' AND ${VALID_MEDIA_SQL("json_extract(p.value, '$.key')")};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END
      FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.media') = 'array' THEN json_extract(NEW.summary, '$.media') ELSE '[]' END) m
      WHERE ${VALID_MEDIA_SQL("CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END")};
  END`,
  `DROP TRIGGER IF EXISTS version_media_after_update`,
  `CREATE TRIGGER version_media_after_update AFTER UPDATE OF picture_key, summary ON versions BEGIN
    DELETE FROM version_media WHERE version_id = NEW.id;
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, NEW.picture_key WHERE NEW.picture_key IS NOT NULL AND ${VALID_MEDIA_SQL('NEW.picture_key')};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, json_extract(s.value, '$.key')
      FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.stickers') = 'array' THEN json_extract(NEW.summary, '$.stickers') ELSE '[]' END) s
      WHERE s.type = 'object' AND ${VALID_MEDIA_SQL("json_extract(s.value, '$.key')")};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, json_extract(NEW.summary, '$.pet.key')
      WHERE json_valid(NEW.summary) AND ${VALID_MEDIA_SQL("json_extract(NEW.summary, '$.pet.key')")};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, json_extract(NEW.summary, '$.frameImage.key')
      WHERE json_valid(NEW.summary) AND ${VALID_MEDIA_SQL("json_extract(NEW.summary, '$.frameImage.key')")};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, json_extract(p.value, '$.key')
      FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.particleSprites') = 'object' THEN json_extract(NEW.summary, '$.particleSprites') ELSE '{}' END) p
      WHERE p.type = 'object' AND ${VALID_MEDIA_SQL("json_extract(p.value, '$.key')")};
    INSERT OR IGNORE INTO version_media(version_id, media_key)
      SELECT NEW.id, CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END
      FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.media') = 'array' THEN json_extract(NEW.summary, '$.media') ELSE '[]' END) m
      WHERE ${VALID_MEDIA_SQL("CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END")};
  END`,
  `CREATE TABLE IF NOT EXISTS favorites (
    user_id INTEGER NOT NULL,
    theme_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, theme_id)
  )`,
  `CREATE INDEX IF NOT EXISTS favorites_theme ON favorites(theme_id)`,
  // Counts only. download_seen keeps one salted hash per address, theme and day, and is emptied daily.
  `CREATE TABLE IF NOT EXISTS downloads (
    theme_id TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (theme_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS download_seen (
    hash TEXT PRIMARY KEY,
    day TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY,
    theme_id TEXT NOT NULL,
    reporter_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    resolved_at TEXT,
    resolver_id INTEGER,
    resolution TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS reports_status ON reports(status)`,
  `CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    actor_id INTEGER,
    actor_login TEXT,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS account_deletion_jobs (
    user_id INTEGER PRIMARY KEY,
    firebase_uid TEXT,
    status TEXT NOT NULL CHECK(status IN ('confirmed', 'remote-deleted')),
    requested_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS blob_upload_leases (
    blob_key TEXT NOT NULL,
    lease_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    PRIMARY KEY (blob_key, lease_id)
  )`,
  `CREATE INDEX IF NOT EXISTS blob_upload_leases_expires ON blob_upload_leases(expires_at)`,
  `CREATE TABLE IF NOT EXISTS blob_gc_deferred (
    blob_key TEXT PRIMARY KEY,
    reason TEXT NOT NULL,
    deferred_at TEXT NOT NULL,
    not_before TEXT NOT NULL,
    sweeping_until TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS blob_gc_deferred_due ON blob_gc_deferred(not_before)`,
  `CREATE TABLE IF NOT EXISTS rate (
    key TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (key, day)
  )`,
  `CREATE TABLE IF NOT EXISTS schema_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL
  )`,
]

// Triggers that depend on `versions.version_rank` run AFTER the column upgrade check below.
export const VERSION_RANK_TRIGGERS: readonly string[] = [
  `DROP TRIGGER IF EXISTS versions_fill_rank`,
  `CREATE TRIGGER versions_fill_rank AFTER INSERT ON versions
    WHEN NEW.version_rank = 0 AND instr(NEW.version, '.') > 1
      AND instr(substr(NEW.version, instr(NEW.version, '.') + 1), '.') > 1 BEGIN
    UPDATE versions SET version_rank =
      MIN(9999, MAX(0, CAST(substr(NEW.version, 1, instr(NEW.version, '.') - 1) AS INTEGER))) * 100000000
      + MIN(9999, MAX(0, CAST(substr(substr(NEW.version, instr(NEW.version, '.') + 1), 1, instr(substr(NEW.version, instr(NEW.version, '.') + 1), '.') - 1) AS INTEGER))) * 10000
      + MIN(9999, MAX(0, CAST(substr(substr(NEW.version, instr(NEW.version, '.') + 1), instr(substr(NEW.version, instr(NEW.version, '.') + 1), '.') + 1) AS INTEGER)))
    WHERE id = NEW.id;
  END`,
  // A single pending -> decided update owns publication and its audit, including concurrent reviews.
  // Never regress themes.current_version_id backwards to an older version rank (including direct-publish).
  `DROP TRIGGER IF EXISTS version_review_decided`,
  `CREATE TRIGGER version_review_decided AFTER UPDATE OF status ON versions
    WHEN OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected') BEGIN
    UPDATE themes SET current_version_id = CASE
        WHEN current_version_id IS NULL THEN NEW.id
        WHEN NEW.version_rank > COALESCE((SELECT v.version_rank FROM versions v WHERE v.id = themes.current_version_id), -1) THEN NEW.id
        ELSE current_version_id
      END,
      status = CASE WHEN status = 'removed' THEN 'removed' ELSE 'listed' END
      WHERE id = NEW.theme_id AND NEW.status = 'approved';
    INSERT INTO audit(at,actor_id,actor_login,action,target,detail) VALUES (
      NEW.reviewed_at,NEW.reviewer_id,(SELECT login FROM users WHERE id = NEW.reviewer_id),
      CASE NEW.status WHEN 'approved' THEN 'approve' ELSE 'reject' END,NEW.theme_id,
      NEW.name || ' ' || NEW.version || CASE NEW.status WHEN 'rejected' THEN ': ' || COALESCE(NEW.review_reason,'') ELSE '' END);
  END`,
]

export async function migrate(db: Db): Promise<void> {
  // Fast single-query gate so Worker cold starts & scheduled() stay well inside D1 Free's 50-query cap.
  try {
    const meta = await db.get<{ version: number }>('SELECT version FROM schema_meta WHERE id = 1')
    if (meta && Number(meta.version) >= SCHEMA_VERSION) return
  } catch {
    // schema_meta does not exist yet on a fresh or pre-versioned DB -> run full additive migration below.
  }

  // D1 Free allows 50 queries per invocation; an ordered batch counts as one.
  // https://developers.cloudflare.com/d1/platform/limits/
  await db.batch(SCHEMA.map(sql => ({ sql, params: [] })))

  // Additive column upgrade & structured version_media backfill in one atomic batch
  // (never scans `pet.description` and avoids loading all versions into Worker memory).
  const vCols = await db.all<{ name: string }>('PRAGMA table_info(versions)')
  const gcCols = await db.all<{ name: string }>('PRAGMA table_info(blob_gc_deferred)')
  const vUpgrade: Statement[] = []
  if (!vCols.some(c => c.name === 'version_rank')) {
    vUpgrade.push({ sql: 'ALTER TABLE versions ADD COLUMN version_rank INTEGER NOT NULL DEFAULT 0', params: [] })
  }
  if (!gcCols.some(c => c.name === 'sweeping_until')) {
    vUpgrade.push({ sql: 'ALTER TABLE blob_gc_deferred ADD COLUMN sweeping_until TEXT', params: [] })
  }
  vUpgrade.push(
    ...VERSION_RANK_TRIGGERS.map(sql => ({ sql, params: [] })),
    {
      sql: `UPDATE versions SET version_rank = ${VERSION_RANK_SQL_EXPR}
        WHERE version_rank = 0 AND instr(version, '.') > 1 AND instr(substr(version, instr(version, '.') + 1), '.') > 1`,
      params: [],
    },
    {
      sql: `INSERT OR IGNORE INTO version_media (version_id, media_key)
        SELECT id, picture_key FROM versions
        WHERE picture_key IS NOT NULL AND ${VALID_MEDIA_SQL('picture_key')}`,
      params: [],
    },
    {
      sql: `INSERT OR IGNORE INTO version_media (version_id, media_key)
        SELECT v.id, json_extract(s.value, '$.key')
        FROM versions v, json_each(v.summary, '$.stickers') s
        WHERE json_valid(v.summary) AND json_type(v.summary, '$.stickers') = 'array'
          AND s.type = 'object'
          AND ${VALID_MEDIA_SQL("json_extract(s.value, '$.key')")}`,
      params: [],
    },
    {
      sql: `INSERT OR IGNORE INTO version_media (version_id, media_key)
        SELECT id, json_extract(summary, '$.pet.key')
        FROM versions
        WHERE json_valid(summary) AND ${VALID_MEDIA_SQL("json_extract(summary, '$.pet.key')")}`,
      params: [],
    },
    {
      sql: `INSERT OR IGNORE INTO version_media (version_id, media_key)
        SELECT id, json_extract(summary, '$.frameImage.key')
        FROM versions
        WHERE json_valid(summary) AND ${VALID_MEDIA_SQL("json_extract(summary, '$.frameImage.key')")}`,
      params: [],
    },
    {
      sql: `INSERT OR IGNORE INTO version_media (version_id, media_key)
        SELECT v.id, json_extract(p.value, '$.key')
        FROM versions v, json_each(v.summary, '$.particleSprites') p
        WHERE json_valid(v.summary) AND json_type(v.summary, '$.particleSprites') = 'object'
          AND p.type = 'object'
          AND ${VALID_MEDIA_SQL("json_extract(p.value, '$.key')")}`,
      params: [],
    },
    {
      sql: `INSERT OR IGNORE INTO version_media (version_id, media_key)
        SELECT v.id, CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END
        FROM versions v, json_each(v.summary, '$.media') m
        WHERE json_valid(v.summary) AND json_type(v.summary, '$.media') = 'array'
          AND ${VALID_MEDIA_SQL("CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END")}`,
      params: [],
    },
  )
  await db.batch(vUpgrade)

  await migrateAuth(db)
  await migrateMetrics(db)
  await migrateContent(db)
  await migrateAiReview(db)
  await migrateAiGenerate(db)
  await migrateUserAdmin(db)
  await migrateReviewSettings(db)
  await db.run('INSERT OR REPLACE INTO schema_meta (id, version) VALUES (1, ?)', SCHEMA_VERSION)
}
