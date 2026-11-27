import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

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

const DESTRUCTIVE_PATTERNS = [
  { re: /\bDROP\s+TABLE\b/i, reason: 'DROP TABLE is forbidden in production migrations (additive-only policy).' },
  { re: /\bTRUNCATE\s+TABLE\b/i, reason: 'TRUNCATE TABLE is forbidden in production migrations.' },
  { re: /\bALTER\s+TABLE\b[\s\S]*?\bDROP\s+COLUMN\b/i, reason: 'ALTER TABLE ... DROP COLUMN is forbidden in production migrations.' },
  { re: /\bDELETE\s+FROM\s+[`"\[]?[A-Za-z0-9_]+[`"\]]?\s*(?:;|$)/i, reason: 'Unguarded DELETE FROM without WHERE is forbidden in production migrations.' },
]

/** Assert that a migration SQL script is strictly additive and non-destructive. */
export function assertAdditiveSql(sql, label = '<inline>') {
  const clean = stripSqlComments(String(sql ?? ''))
  const violations = []
  for (const { re, reason } of DESTRUCTIVE_PATTERNS) {
    if (re.test(clean)) violations.push(`${label}: ${reason}`)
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

/** Verify wrangler.toml matches locked production D1 / R2 / origin / cron bindings. */
export function verifyWranglerConfig(tomlText, lock = PRODUCTION_LOCK) {
  const text = String(tomlText ?? '')
  const errors = []
  const mustMatch = (re, label) => {
    if (!re.test(text)) errors.push(`wrangler.toml missing or mismatched ${label}`)
  }
  mustMatch(new RegExp(`^\\s*name\\s*=\\s*"${lock.worker}"`, 'm'), `name="${lock.worker}"`)
  mustMatch(new RegExp(`^\\s*database_name\\s*=\\s*"${lock.databaseName}"`, 'm'), `database_name="${lock.databaseName}"`)
  mustMatch(new RegExp(`^\\s*database_id\\s*=\\s*"${lock.databaseId}"`, 'm'), `database_id="${lock.databaseId}"`)
  mustMatch(new RegExp(`^\\s*bucket_name\\s*=\\s*"${lock.bucketName}"`, 'm'), `bucket_name="${lock.bucketName}"`)
  mustMatch(new RegExp(`^\\s*PUBLIC_ORIGIN\\s*=\\s*"${lock.publicOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'm'), `PUBLIC_ORIGIN="${lock.publicOrigin}"`)
  mustMatch(new RegExp(`crons\\s*=\\s*\\[[^\\]]*"${lock.cron.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'm'), `cron "${lock.cron}"`)
  return { ok: errors.length === 0, errors }
}

/** Verify a D1 SQL export file is non-empty and contains expected core tables. */
export function assertExportedSqlHealthy(sqlText) {
  const text = String(sqlText ?? '')
  const errors = []
  if (text.trim().length < 256) errors.push('Exported SQL is suspiciously small (< 256 bytes).')
  if (!/CREATE\s+TABLE/i.test(text)) errors.push('Exported SQL contains no CREATE TABLE statements.')
  for (const tbl of ['users', 'themes', 'versions']) {
    if (!new RegExp(`CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?["'\`]?${tbl}["'\`]?\\b`, 'i').test(text)) {
      errors.push(`Exported SQL missing core table "${tbl}".`)
    }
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

const R2_KEY_PATTERN = /\b(?:packs\/[0-9a-f]{64}\.zip|media\/[0-9a-f]{64}\.(?:webp|png|jpg)|ai\/[A-Za-z0-9_-]{8,120}\.(?:webp|png|jpg))\b/g

/** Extract every unique content-addressed R2 object key referenced in a D1 SQL export. */
export function extractR2KeysFromSql(sqlText) {
  const keys = new Set()
  for (const m of String(sqlText ?? '').matchAll(R2_KEY_PATTERN)) {
    keys.add(m[0])
  }
  return [...keys].sort()
}

/** Return the embedded SHA-256 hex digest when an R2 key is content-addressed (packs/<sha>.zip or media/<sha>.<ext>). */
export function expectedHashFromR2Key(key) {
  const m = /^(?:packs|media)\/([0-9a-f]{64})\.(?:zip|webp|png|jpg)$/.exec(String(key ?? ''))
  return m ? m[1] : null
}
