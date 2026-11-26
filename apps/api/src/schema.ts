import type { Db } from './types.ts'
import { migrateAuth } from './auth-service.ts'
import { migrateMetrics } from './community-metrics.ts'
import { migrateContent } from './community-content.ts'
import { migrateAiReview } from './ai-review.ts'
import { migrateAiGenerate } from './ai-generate.ts'
import { migrateUserAdmin } from './user-admin.ts'
import { migrateReviewSettings } from './review-settings.ts'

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
  `CREATE UNIQUE INDEX IF NOT EXISTS versions_one_pending_per_theme ON versions(theme_id) WHERE status = 'pending'`,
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
  // A single pending -> decided update owns publication and its audit, including concurrent reviews.
  // Never regress themes.current_version_id backwards to an older version ID.
  `DROP TRIGGER IF EXISTS version_review_decided`,
  `CREATE TRIGGER version_review_decided AFTER UPDATE OF status ON versions
    WHEN OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected') BEGIN
    UPDATE themes SET current_version_id = CASE
        WHEN current_version_id IS NULL OR NEW.id > current_version_id THEN NEW.id
        ELSE current_version_id
      END,
      status = CASE WHEN status = 'removed' THEN 'removed' ELSE 'listed' END
      WHERE id = NEW.theme_id AND NEW.status = 'approved';
    INSERT INTO audit(at,actor_id,actor_login,action,target,detail) VALUES (
      NEW.reviewed_at,NEW.reviewer_id,(SELECT login FROM users WHERE id = NEW.reviewer_id),
      CASE NEW.status WHEN 'approved' THEN 'approve' ELSE 'reject' END,NEW.theme_id,
      NEW.name || ' ' || NEW.version || CASE NEW.status WHEN 'rejected' THEN ': ' || COALESCE(NEW.review_reason,'') ELSE '' END);
  END`,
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
    not_before TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS blob_gc_deferred_due ON blob_gc_deferred(not_before)`,
  `CREATE TABLE IF NOT EXISTS rate (
    key TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (key, day)
  )`,
]

export async function migrate(db: Db): Promise<void> {
  // D1 Free allows 50 queries per invocation; an ordered batch counts as one.
  // https://developers.cloudflare.com/d1/platform/limits/
  await db.batch(SCHEMA.map(sql => ({ sql, params: [] })))
  await migrateAuth(db)
  await migrateMetrics(db)
  await migrateContent(db)
  await migrateAiReview(db)
  await migrateAiGenerate(db)
  await migrateUserAdmin(db)
  await migrateReviewSettings(db)
}
