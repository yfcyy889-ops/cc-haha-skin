import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

/**
 * Locked production Cloudflare bindings for cc-haha-skin.com.
 * Prevents accidentally deploying against a wrong or empty database / R2 bucket.
 */
export const PRODUCTION_LOCK = {
  worker: 'cc-haha-skin',
  databaseName: 'cc-haha-skin',
  databaseId: '2ae86b0c-41d1-4558-9bb6-48b585492b45',
  bucketName: 'cc-haha-skin-packs',
  publicOrigin: 'https://cc-haha-skin.com',
  cron: '0 3 * * *',
}

/** Strip SQL single-line (--) and block (/* * /) comments without touching string literals. */
export function stripSqlComments(sql) {
  let out = ''
  let i = 0
  const n = sql.length
  while (i < n) {
    const ch = sql[i]
    const next = sql[i + 1]
    if (ch === "'" || ch === '"') {
      const q = ch
      i++
      let inner = ''
      while (i < n) {
        if (sql[i] === q) {
          if (sql[i + 1] === q) { inner += sql[i]; i += 2; continue }
          i++
          break
        }
        inner += sql[i]
        i++
      }
      // Blank single-quoted string values so literals like 'DROP TABLE demo' never false-positive DDL checks;
      // preserve double-quoted identifiers (e.g. "users").
      out += q === "'" ? "''" : `"${inner}"`
      continue
    }
    if (ch === '-' && next === '-') {
      i += 2
      while (i < n && sql[i] !== '\n') i++
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i + 1 < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }
    out += ch
    i++
  }
  return out
}

const IDENT = '[`"\\[]?[A-Za-z0-9_]+[`"\\]]?'
const TABLE_REF = `(?:${IDENT}\\s*\\.\\s*)?${IDENT}`

const DESTRUCTIVE_PATTERNS = [
  { re: /\bDROP\s+TABLE\b/i, reason: 'DROP TABLE is forbidden in production migrations (additive-only policy).' },
  { re: /\bTRUNCATE\s+TABLE\b/i, reason: 'TRUNCATE TABLE is forbidden in production migrations.' },
  { re: /\bALTER\s+TABLE\b[^;]*?\bDROP\s+COLUMN\b/i, reason: 'ALTER TABLE ... DROP COLUMN is forbidden in production migrations.' },
  { re: /\bALTER\s+TABLE\b[^;]*?\bRENAME\s+TO\b/i, reason: 'ALTER TABLE ... RENAME TO is forbidden in production migrations.' },
  { re: new RegExp(`\\bDELETE\\s+FROM\\s+${TABLE_REF}\\s*(?:;|$)`, 'i'), reason: 'Unguarded DELETE FROM without WHERE is forbidden in production migrations.' },
  { re: new RegExp(`\\bDELETE\\s+FROM\\s+${TABLE_REF}\\s+WHERE\\s+\\(*\\s*(?:1\\s*=\\s*1|1|true)\\s*\\)*\\s*(?:;|$)`, 'i'), reason: 'Tautological DELETE FROM ... WHERE 1/1=1/TRUE is forbidden in production migrations.' },
  { re: new RegExp(`\\bDELETE\\s+FROM\\s+${TABLE_REF}\\s+WHERE\\s+\\(*\\s*${TABLE_REF}\\s+IS\\s+NOT\\s+NULL\\s*\\)*\\s*(?:;|$)`, 'i'), reason: 'Tautological DELETE FROM ... WHERE <col> IS NOT NULL is forbidden in production migrations.' },
]

const UPDATE_STMT_RE = new RegExp(
  `(?:^|[\\s;(])UPDATE\\s+(?:OR\\s+(?:ABORT|FAIL|IGNORE|REPLACE|ROLLBACK)\\s+)?(?!SET\\b)${TABLE_REF}(?:\\s+(?:AS\\s+)?(?!SET\\b)${IDENT})?\\s+SET\\b`,
  'gi',
)

function hasTopLevelWhere(tail) {
  let depth = 0
  let i = 0
  const n = tail.length
  while (i < n) {
    const ch = tail[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch
      i++
      while (i < n) {
        if (tail[i] === q) {
          if (tail[i + 1] === q) { i += 2; continue }
          i++
          break
        }
        i++
      }
      continue
    }
    if (ch === '[') {
      i++
      while (i < n && tail[i] !== ']') i++
      i++
      continue
    }
    if (ch === '(') { depth++; i++; continue }
    if (ch === ')') { if (depth > 0) depth--; i++; continue }
    if (depth === 0 && /[A-Za-z_]/.test(ch)) {
      let j = i + 1
      while (j < n && /[A-Za-z0-9_]/.test(tail[j])) j++
      if (tail.slice(i, j).toUpperCase() === 'WHERE') return true
      i = j
      continue
    }
    i++
  }
  return false
}

function hasUnguardedUpdate(cleanSql) {
  for (const segment of cleanSql.split(';')) {
    UPDATE_STMT_RE.lastIndex = 0
    let match
    while ((match = UPDATE_STMT_RE.exec(segment)) !== null) {
      const prefix = segment.slice(0, match.index + 1)
      if (/\bDO\s*$/i.test(prefix)) continue
      const tail = segment.slice(UPDATE_STMT_RE.lastIndex)
      if (!hasTopLevelWhere(tail)) return true
    }
  }
  return false
}

/** Assert that a migration SQL script is strictly additive and non-destructive. */
export function assertAdditiveSql(sql, label = '<inline>') {
  const clean = stripSqlComments(String(sql ?? ''))
  const violations = []
  for (const { re, reason } of DESTRUCTIVE_PATTERNS) {
    if (re.test(clean)) violations.push(`${label}: ${reason}`)
  }
  if (hasUnguardedUpdate(clean)) {
    violations.push(`${label}: Unguarded UPDATE ... SET without WHERE is forbidden in production migrations.`)
  }
  return { ok: violations.length === 0, violations }
}

/** Audit every .sql file inside apps/api/migrations/. */
export function auditMigrationsDir(migrationsDir) {
  if (!existsSync(migrationsDir)) return { ok: true, checked: 0, violations: [] }
  const files = readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()
  const violations = []
  for (const file of files) {
    const sql = readFileSync(join(migrationsDir, file), 'utf8')
    const res = assertAdditiveSql(sql, file)
    if (!res.ok) violations.push(...res.violations)
  }
  return { ok: violations.length === 0, checked: files.length, violations }
}

const RUNTIME_SCHEMA_MODULES = [
  ['schema.ts', ['SCHEMA', 'VERSION_RANK_TRIGGERS']],
  ['auth-service.ts', ['AUTH_SCHEMA']],
  ['review-settings.ts', ['REVIEW_SETTINGS_SCHEMA']],
  ['community-content.ts', ['CONTENT_SCHEMA']],
  ['community-metrics.ts', ['METRICS_SCHEMA']],
  ['ai-review.ts', ['AI_REVIEW_SCHEMA']],
  ['ai-generate.ts', ['AI_GENERATE_SCHEMA']],
  ['user-admin.ts', ['USER_ADMIN_SCHEMA']],
]

/** Audit runtime TypeScript SCHEMA DDL arrays in apps/api/src/ under the same additive-only policy. */
export async function auditRuntimeSchemas(apiSrcDir) {
  if (!existsSync(apiSrcDir)) return { ok: true, checked: 0, violations: [] }
  const violations = []
  let checked = 0
  for (const [file, exportNames] of RUNTIME_SCHEMA_MODULES) {
    const full = join(apiSrcDir, file)
    if (!existsSync(full)) continue
    const mod = await import(pathToFileURL(full).href)
    for (const exportName of exportNames) {
      const list = mod[exportName]
      if (!Array.isArray(list)) continue
      for (let i = 0; i < list.length; i++) {
        checked++
        const res = assertAdditiveSql(list[i], `${file}:${exportName}[${i}]`)
        if (!res.ok) violations.push(...res.violations)
      }
    }
  }
  return { ok: violations.length === 0, checked, violations }
}

/** Verify wrangler.toml matches locked production D1 / R2 / origin / cron bindings. */
export function verifyWranglerConfig(tomlText, lock = PRODUCTION_LOCK) {
  const text = String(tomlText ?? '')
  const errors = []
  const mustMatch = (re, label) => {
    if (!re.test(text)) errors.push(`wrangler.toml missing or mismatched ${label}`)
  }
  mustMatch(new RegExp(`^\\s*name\\s*=\\s*"${lock.worker}"`, 'm'), `name="${lock.worker}"`)
  mustMatch(/^\s*binding\s*=\s*"DB"\s*$/m, 'D1 binding="DB"')
  mustMatch(new RegExp(`^\\s*database_name\\s*=\\s*"${lock.databaseName}"`, 'm'), `database_name="${lock.databaseName}"`)
  mustMatch(new RegExp(`^\\s*database_id\\s*=\\s*"${lock.databaseId}"`, 'm'), `database_id="${lock.databaseId}"`)
  mustMatch(/^\s*binding\s*=\s*"PACKS"\s*$/m, 'R2 binding="PACKS"')
  mustMatch(new RegExp(`^\\s*bucket_name\\s*=\\s*"${lock.bucketName}"`, 'm'), `bucket_name="${lock.bucketName}"`)
  mustMatch(new RegExp(`^\\s*PUBLIC_ORIGIN\\s*=\\s*"${lock.publicOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'm'), `PUBLIC_ORIGIN="${lock.publicOrigin}"`)
  mustMatch(new RegExp(`^\\s*crons\\s*=\\s*\\[[^\\]]*"${lock.cron.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'm'), `cron "${lock.cron}"`)
  return { ok: errors.length === 0, errors }
}

/**
 * Load an exported D1 SQL dump into an isolated `:memory:` SQLite database and verify
 * that it parses cleanly, creates every expected table, and matches expected row counts.
 *
 * When `strictExactCounts` is false (default, appropriate for live traffic between the T0 D1
 * export and T1 count query), minor live deltas emit warnings instead of failing, while empty
 * tables (live > 0, dump === 0) or suspicious drops (`got < Math.floor(expected * 0.8)` when
 * `expected >= 5`, or `expected - got > 1` when `2 <= expected < 5`) still fail closed. Set
 * `strictExactCounts: true` for exact count assertions.
 */
const COUNT_SQL_BY_TABLE = Object.freeze({
  users: 'SELECT COUNT(*) AS n FROM "users"',
  themes: 'SELECT COUNT(*) AS n FROM "themes"',
  versions: 'SELECT COUNT(*) AS n FROM "versions"',
  version_media: 'SELECT COUNT(*) AS n FROM "version_media"',
  favorites: 'SELECT COUNT(*) AS n FROM "favorites"',
  reports: 'SELECT COUNT(*) AS n FROM "reports"',
  account_deletion_jobs: 'SELECT COUNT(*) AS n FROM "account_deletion_jobs"',
  blob_gc_deferred: 'SELECT COUNT(*) AS n FROM "blob_gc_deferred"',
  ai_image_jobs: 'SELECT COUNT(*) AS n FROM "ai_image_jobs"',
  schema_meta: 'SELECT COUNT(*) AS n FROM "schema_meta"',
  auth_identities: 'SELECT COUNT(*) AS n FROM "auth_identities"',
  sessions: 'SELECT COUNT(*) AS n FROM "sessions"',
  email_auth_sessions: 'SELECT COUNT(*) AS n FROM "email_auth_sessions"',
  oauth_transactions: 'SELECT COUNT(*) AS n FROM "oauth_transactions"',
  audit: 'SELECT COUNT(*) AS n FROM "audit"',
  downloads: 'SELECT COUNT(*) AS n FROM "downloads"',
  rate: 'SELECT COUNT(*) AS n FROM "rate"',
  blob_upload_leases: 'SELECT COUNT(*) AS n FROM "blob_upload_leases"',
  user_bans: 'SELECT COUNT(*) AS n FROM "user_bans"',
  review_settings: 'SELECT COUNT(*) AS n FROM "review_settings"',
  ai_review_advice: 'SELECT COUNT(*) AS n FROM "ai_review_advice"',
  metric_likes: 'SELECT COUNT(*) AS n FROM "metric_likes"',
  metric_seen: 'SELECT COUNT(*) AS n FROM "metric_seen"',
  metric_daily: 'SELECT COUNT(*) AS n FROM "metric_daily"',
  content_profiles: 'SELECT COUNT(*) AS n FROM "content_profiles"',
  content_follows: 'SELECT COUNT(*) AS n FROM "content_follows"',
  content_comments: 'SELECT COUNT(*) AS n FROM "content_comments"',
  content_comment_reports: 'SELECT COUNT(*) AS n FROM "content_comment_reports"',
  content_notifications: 'SELECT COUNT(*) AS n FROM "content_notifications"',
  content_collections: 'SELECT COUNT(*) AS n FROM "content_collections"',
  content_collection_items: 'SELECT COUNT(*) AS n FROM "content_collection_items"',
  content_audit: 'SELECT COUNT(*) AS n FROM "content_audit"',
})

const CORE_NONEMPTY_TABLES = new Set(['users', 'themes', 'versions', 'favorites', 'auth_identities'])

export function verifySqlDumpWithSqlite(
  sqlText,
  expectedCounts = null,
  expectedTables = ['users', 'themes', 'versions'],
  { strictExactCounts = false, extractR2Keys = false } = {},
) {
  const errors = []
  const warnings = []
  const text = String(sqlText ?? '')
  if (!text.trim()) return { ok: false, errors: ['Exported SQL is empty.'], warnings, tables: [], counts: {}, ...(extractR2Keys ? { r2Keys: [] } : {}) }
  const db = new DatabaseSync(':memory:')
  try {
    try {
      db.exec(text)
    } catch (err) {
      errors.push(`SQLite dump failed to execute cleanly: ${err instanceof Error ? err.message : String(err)}`)
      return { ok: false, errors, warnings, tables: [], counts: {}, ...(extractR2Keys ? { r2Keys: [] } : {}) }
    }
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")
      .all()
      .map(r => String(r.name))
    const tableSet = new Set(tables)
    for (const tbl of expectedTables ?? []) {
      if (!tableSet.has(tbl)) errors.push(`Restored SQLite dump missing expected table "${tbl}".`)
    }
    const counts = {}
    if (expectedCounts && typeof expectedCounts === 'object') {
      for (const [tbl, rawExpected] of Object.entries(expectedCounts)) {
        if (!Object.hasOwn(COUNT_SQL_BY_TABLE, tbl)) {
          errors.push(`Invalid or unallowlisted table name in expectedCounts: "${tbl}".`)
          continue
        }
        if (!tableSet.has(tbl)) {
          errors.push(`Restored SQLite dump missing counted table "${tbl}".`)
          continue
        }
        const expected = Number(rawExpected)
        const got = Number(db.prepare(COUNT_SQL_BY_TABLE[tbl]).get()?.n ?? 0)
        counts[tbl] = got
        if (got !== expected) {
          if (strictExactCounts) {
            errors.push(`Restored table "${tbl}" row count mismatch: dump=${got}, live=${expected}.`)
          } else if (CORE_NONEMPTY_TABLES.has(tbl) && expected > 0 && got === 0) {
            errors.push(`Restored table "${tbl}" row count mismatch: dump=0 while live=${expected}.`)
          } else if (
            CORE_NONEMPTY_TABLES.has(tbl)
            && ((expected >= 5 && got < Math.floor(expected * 0.8)) || (expected >= 2 && expected < 5 && expected - got > 1))
          ) {
            errors.push(`Restored table "${tbl}" row count dropped suspiciously: dump=${got}, live=${expected}.`)
          } else {
            warnings.push(`Restored table "${tbl}" minor live-traffic delta between export and count query: dump=${got}, live=${expected}.`)
          }
        }
      }
    }
    const r2Keys = extractR2Keys ? extractAuthoritativeR2KeysFromOpenDb(db, tableSet) : undefined
    return { ok: errors.length === 0, errors, warnings, tables, counts, ...(extractR2Keys ? { r2Keys } : {}) }
  } finally {
    db.close()
  }
}

/** Verify a D1 SQL export file is non-empty, contains expected core tables, and loads cleanly into SQLite. */
export function assertExportedSqlHealthy(
  sqlText,
  expectedTables = ['users', 'themes', 'versions'],
  { verifySqlite = true } = {},
) {
  const text = String(sqlText ?? '')
  const errors = []
  if (text.trim().length < 256) errors.push('Exported SQL is suspiciously small (< 256 bytes).')
  if (!/CREATE\s+TABLE/i.test(text)) errors.push('Exported SQL contains no CREATE TABLE statements.')
  for (const tbl of expectedTables) {
    if (!new RegExp(`CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?["'\`]?${tbl}["'\`]?\\b`, 'i').test(text)) {
      errors.push(`Exported SQL missing core table "${tbl}".`)
    }
  }
  if (verifySqlite && errors.length === 0) {
    const sqliteRes = verifySqlDumpWithSqlite(text, null, expectedTables)
    if (!sqliteRes.ok) errors.push(...sqliteRes.errors)
  }
  return { ok: errors.length === 0, errors }
}

/** Locate pinned wrangler.js inside .deploy/wrangler of repoRoot or sibling cc-haha-skin worktree. */
export function resolveWranglerBin(repoRoot) {
  const parent = dirname(resolve(repoRoot))
  const candidates = [
    process.env.CC_HAHA_WRANGLER_BIN,
    join(repoRoot, '.deploy', 'wrangler', 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    join(parent, 'cc-haha-skin', '.deploy', 'wrangler', 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ].filter(Boolean)
  for (const p of candidates) {
    if (existsSync(p)) return resolve(p)
  }
  return null
}

const R2_KEY_PATTERN = /\b(?:packs\/[0-9a-f]{64}\.zip|media\/[0-9a-f]{64}\.(?:webp|png|jpg)|ai-jobs\/[A-Za-z0-9_-]{4,96}\.(?:webp|png|jpg))\b/g
export const STRICT_R2_KEY_PATTERN = /^(?:packs\/[0-9a-f]{64}\.zip|media\/[0-9a-f]{64}\.(?:webp|png|jpg)|ai-jobs\/[A-Za-z0-9_-]{4,96}\.(?:webp|png|jpg))$/
const STRICT_MEDIA_KEY = /^media\/[0-9a-f]{64}\.(?:webp|png|jpg)$/

/** Extract every unique content-addressed R2 object key matching the strict key pattern from SQL text. */
export function extractR2KeysFromSql(sqlText) {
  const keys = new Set()
  for (const m of String(sqlText ?? '').matchAll(R2_KEY_PATTERN)) {
    keys.add(m[0])
  }
  return [...keys].sort()
}

function extractAuthoritativeR2KeysFromOpenDb(db, tables) {
  const keys = new Set()
  const add = val => {
    if (typeof val === 'string' && STRICT_R2_KEY_PATTERN.test(val)) keys.add(val)
  }
  const addMedia = val => {
    if (typeof val === 'string' && STRICT_MEDIA_KEY.test(val)) keys.add(val)
  }
  if (tables.has('versions')) {
    for (const row of db.prepare('SELECT pack_key, picture_key, summary FROM versions').all()) {
      add(row.pack_key)
      add(row.picture_key)
      if (!tables.has('version_media') && typeof row.summary === 'string') {
        let s
        try { s = JSON.parse(row.summary) } catch { s = null }
        if (s && typeof s === 'object' && !Array.isArray(s)) {
          if (Array.isArray(s.media)) {
            for (const item of s.media) addMedia(typeof item === 'string' ? item : item?.key)
          }
          if (Array.isArray(s.stickers)) {
            for (const st of s.stickers) addMedia(st?.key)
          }
          if (s.pet && typeof s.pet === 'object') addMedia(s.pet.key)
          if (s.frameImage && typeof s.frameImage === 'object') addMedia(s.frameImage.key)
          if (s.particleSprites && typeof s.particleSprites === 'object') {
            for (const sp of Object.values(s.particleSprites)) addMedia(sp?.key)
          }
        }
      }
    }
  }
  if (tables.has('version_media')) {
    for (const row of db.prepare('SELECT media_key FROM version_media WHERE media_key IS NOT NULL').all()) {
      add(row.media_key)
    }
  }
  if (tables.has('ai_image_jobs')) {
    for (const row of db.prepare('SELECT image_key FROM ai_image_jobs WHERE image_key IS NOT NULL').all()) {
      add(row.image_key)
    }
  }
  return [...keys].sort()
}

/**
 * Extract authoritative R2 object keys by loading the SQL dump into `:memory:` SQLite and reading ONLY
 * `versions` (`pack_key`, `picture_key`, structured `summary` media fields), `version_media` (if present),
 * and `ai_image_jobs.image_key` (if present). User comments, bios, audit logs, reports, and `pet.description`
 * are completely ignored so untrusted text can never DoS backups.
 */
export function extractAuthoritativeR2KeysFromSqlite(sqlText) {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(String(sqlText ?? ''))
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => String(r.name)),
    )
    return extractAuthoritativeR2KeysFromOpenDb(db, tables)
  } finally {
    db.close()
  }
}

/** Return the embedded SHA-256 hex digest when an R2 key is content-addressed (packs/<sha>.zip or media/<sha>.<ext>). */
export function expectedHashFromR2Key(key) {
  const m = /^(?:packs|media)\/([0-9a-f]{64})\.(?:zip|webp|png|jpg)$/.exec(String(key ?? ''))
  return m ? m[1] : null
}
