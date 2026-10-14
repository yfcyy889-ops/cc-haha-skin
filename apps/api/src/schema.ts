import type { Db } from './types.ts'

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
  `CREATE TABLE IF NOT EXISTS rate (
    key TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (key, day)
  )`,
]

export async function migrate(db: Db): Promise<void> {
  for (const sql of SCHEMA) await db.run(sql)
}
