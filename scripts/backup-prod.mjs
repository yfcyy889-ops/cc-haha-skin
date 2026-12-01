#!/usr/bin/env node
/**
 * Cold-backup production Cloudflare D1 database (`cc-haha-skin`) to a local git-ignored folder,
 * verify the exported SQL health, record table row counts and SHA-256 checksums.
 *
 * Usage:
 *   node scripts/backup-prod.mjs [--out dist/backups/prod] [--no-r2] [--keep 14]
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PRODUCTION_LOCK,
  assertExportedSqlHealthy,
  expectedHashFromR2Key,
  resolveWranglerBin,
  verifySqlDumpWithSqlite,
  verifyWranglerConfig,
} from './lib/deploy-safety.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_KEEP = 14
const SQL_DUMP_RE = /^d1-.+\.sql$/
const SQL_STAMP_RE = /^d1-.+-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z)\.sql$/

function parseKeep(raw) {
  let n
  if (typeof raw === 'number') {
    n = raw
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!/^\d+$/.test(trimmed)) {
      throw new Error(`Invalid --keep value "${raw}": expected a non-negative integer (0 = keep all).`)
    }
    n = Number(trimmed)
  } else {
    throw new Error(`Invalid --keep value "${raw}": expected a non-negative integer (0 = keep all).`)
  }
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error(`Invalid --keep value "${raw}": expected a non-negative integer (0 = keep all).`)
  }
  return n
}

function parseArgs(argv) {
  let outDir = join(root, 'dist', 'backups', 'prod')
  let includeR2 = true
  let keep = DEFAULT_KEEP
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--out' && argv[i + 1]) outDir = resolve(argv[++i])
    else if (arg === '--no-r2') includeR2 = false
    else if (arg === '--keep') {
      if (i + 1 >= argv.length) throw new Error('Missing value for --keep: expected a non-negative integer.')
      keep = parseKeep(argv[++i])
    }
    else if (arg.startsWith('--keep=')) keep = parseKeep(arg.slice('--keep='.length))
  }
  return { outDir, includeR2, keep }
}

function writeFileAtomic(filePath, content, { mode = 0o600 } = {}) {
  const tmpFile = `${filePath}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(tmpFile, content, { encoding: 'utf8', mode })
    if (process.platform !== 'win32') {
      try { chmodSync(tmpFile, mode) } catch { /* best-effort on non-POSIX filesystems */ }
    }
    renameSync(tmpFile, filePath)
  } catch (err) {
    try { if (existsSync(tmpFile)) unlinkSync(tmpFile) } catch { /* ignore */ }
    throw err
  }
}

/**
 * Remove the oldest `d1-*.sql` dumps and matching `backup-<stamp>.manifest.json` files
 * beyond the newest `keepCount` snapshots. `keepCount === 0` keeps all snapshots.
 * Never deletes `latest.json`, `r2/`, or any file listed in `protectedFiles`.
 */
export function pruneOldBackups(outDir, keepCount = DEFAULT_KEEP, protectedFiles = []) {
  const keep = parseKeep(keepCount)
  if (!outDir || !existsSync(outDir)) return { removedSql: [], removedManifests: [], kept: 0 }
  const protectedPaths = new Set(
    (protectedFiles ?? []).filter(Boolean).map(p => resolve(outDir, String(p))),
  )
  protectedPaths.add(resolve(outDir, 'latest.json'))
  protectedPaths.add(resolve(outDir, 'r2'))

  const sqlEntries = []
  for (const entry of readdirSync(outDir, { withFileTypes: true })) {
    if (!entry.isFile() || !SQL_DUMP_RE.test(entry.name)) continue
    const full = resolve(outDir, entry.name)
    const stampMatch = SQL_STAMP_RE.exec(entry.name)
    sqlEntries.push({
      name: entry.name,
      full,
      stamp: stampMatch ? stampMatch[1] : null,
      mtimeMs: statSync(full).mtimeMs,
    })
  }
  sqlEntries.sort((a, b) => {
    if (a.stamp && b.stamp && a.stamp !== b.stamp) return b.stamp.localeCompare(a.stamp)
    return (b.mtimeMs - a.mtimeMs) || b.name.localeCompare(a.name)
  })
  if (keep === 0) {
    return { removedSql: [], removedManifests: [], kept: sqlEntries.length }
  }

  const removedSql = []
  const removedManifests = []
  let kept = 0
  for (let i = 0; i < sqlEntries.length; i++) {
    const item = sqlEntries[i]
    if (i < keep || protectedPaths.has(item.full)) {
      kept++
      continue
    }
    unlinkSync(item.full)
    removedSql.push(item.name)
    if (item.stamp) {
      const manifestName = `backup-${item.stamp}.manifest.json`
      const manifestFull = resolve(outDir, manifestName)
      if (!protectedPaths.has(manifestFull) && existsSync(manifestFull) && statSync(manifestFull).isFile()) {
        unlinkSync(manifestFull)
        removedManifests.push(manifestName)
      }
    }
  }
  return { removedSql, removedManifests, kept }
}

function runWrangler(wranglerBin, args) {
  return execFileSync(process.execPath, [wranglerBin, ...args], {
    cwd: root,
    env: { ...process.env, CI: '1' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 120_000,
  })
}

/**
 * Run `wrangler d1 export` asynchronously and recover cleanly if wrangler 4.x on Windows
 * leaves an HTTP keep-alive handle open after printing `Downloaded ... successfully!`.
 */
function runD1Export(wranglerBin, dbName, sqlFile) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [wranglerBin, 'd1', 'export', dbName, '--remote', '--output', sqlFile], {
      cwd: root,
      env: { ...process.env, CI: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let combined = ''
    let settled = false
    let graceTimer = null
    const hardTimer = setTimeout(() => {
      if (settled) return
      settled = true
      try { child.kill() } catch { /* ignore */ }
      reject(new Error(`wrangler d1 export timed out after 120s.\n${combined.slice(-600)}`))
    }, 120_000)

    const finishOk = () => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      if (graceTimer) clearTimeout(graceTimer)
      resolvePromise(combined)
    }

    const onChunk = chunk => {
      combined += chunk.toString('utf8')
      if (!graceTimer && /Downloaded to .+ successfully!/i.test(combined)) {
        graceTimer = setTimeout(() => {
          if (settled) return
          if (existsSync(sqlFile) && statSync(sqlFile).size > 256) {
            try { child.kill() } catch { /* ignore */ }
            finishOk()
          }
        }, 1500)
      }
    }

    child.stdout.on('data', onChunk)
    child.stderr.on('data', onChunk)
    child.on('error', err => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      if (graceTimer) clearTimeout(graceTimer)
      reject(err)
    })
    child.on('close', code => {
      if (settled) return
      if (code === 0 || (existsSync(sqlFile) && statSync(sqlFile).size > 256 && /Downloaded to .+ successfully!/i.test(combined))) {
        finishOk()
      } else {
        settled = true
        clearTimeout(hardTimer)
        if (graceTimer) clearTimeout(graceTimer)
        reject(new Error(`wrangler d1 export exited with code ${code}.\n${combined.slice(-600)}`))
      }
    })
  })
}

/** Download a single R2 object asynchronously, recovering cleanly from wrangler 4.x keep-alive handles. */
function runR2Get(wranglerBin, bucketName, key, destFile) {
  return new Promise((resolvePromise, reject) => {
    mkdirSync(dirname(destFile), { recursive: true })
    const child = spawn(process.execPath, [wranglerBin, 'r2', 'object', 'get', `${bucketName}/${key}`, '--remote', '--file', destFile], {
      cwd: root,
      env: { ...process.env, CI: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let combined = ''
    let settled = false
    let graceTimer = null
    const hardTimer = setTimeout(() => {
      if (settled) return
      settled = true
      try { child.kill() } catch { /* ignore */ }
      reject(new Error(`wrangler r2 object get ${key} timed out after 90s`))
    }, 90_000)

    const finishOk = () => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      if (graceTimer) clearTimeout(graceTimer)
      resolvePromise(combined)
    }

    const onChunk = chunk => {
      combined += chunk.toString('utf8')
      if (!graceTimer && /Download complete\./i.test(combined)) {
        graceTimer = setTimeout(() => {
          if (settled) return
          if (existsSync(destFile) && statSync(destFile).size > 0) {
            try { child.kill() } catch { /* ignore */ }
            finishOk()
          }
        }, 1200)
      }
    }

    child.stdout.on('data', onChunk)
    child.stderr.on('data', onChunk)
    child.on('error', err => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      if (graceTimer) clearTimeout(graceTimer)
      reject(err)
    })
    child.on('close', code => {
      if (settled) return
      if (code === 0 || (existsSync(destFile) && statSync(destFile).size > 0 && /Download complete\./i.test(combined))) {
        finishOk()
      } else {
        settled = true
        clearTimeout(hardTimer)
        if (graceTimer) clearTimeout(graceTimer)
        reject(new Error(`wrangler r2 object get ${key} exited with code ${code}.\n${combined.slice(-400)}`))
      }
    })
  })
}

function extractWranglerJson(stdout) {
  const start = stdout.indexOf('[')
  if (start < 0) return null
  return JSON.parse(stdout.slice(start))
}

export async function runProdBackup({ outDir = join(root, 'dist', 'backups', 'prod'), includeR2 = true, keep = DEFAULT_KEEP } = {}) {
  const keepCount = parseKeep(keep)
  const wranglerTomlPath = join(root, 'wrangler.toml')
  const checkToml = verifyWranglerConfig(readFileSync(wranglerTomlPath, 'utf8'))
  if (!checkToml.ok) {
    throw new Error(`Refusing backup: ${checkToml.errors.join('; ')}`)
  }
  const wranglerBin = resolveWranglerBin(root)
  if (!wranglerBin) {
    throw new Error('Could not locate pinned wrangler.js (.deploy/wrangler). Run deploy-cloudflare first or set CC_HAHA_WRANGLER_BIN.')
  }

  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + 'Z'
  const sqlFile = join(outDir, `d1-${PRODUCTION_LOCK.databaseName}-${stamp}.sql`)

  // 1. Export remote D1 database to local SQL snapshot
  await runD1Export(wranglerBin, PRODUCTION_LOCK.databaseName, sqlFile)
  if (process.platform !== 'win32') {
    try { chmodSync(sqlFile, 0o600) } catch { /* best-effort */ }
  }
  const sqlBytes = readFileSync(sqlFile)
  const sqlText = sqlBytes.toString('utf8')
  const health = assertExportedSqlHealthy(sqlText, ['users', 'themes', 'versions'], { verifySqlite: false })
  if (!health.ok) {
    throw new Error(`Exported D1 SQL failed health check: ${health.errors.join('; ')}`)
  }
  const sha256 = createHash('sha256').update(sqlBytes).digest('hex')

  // 2. Inspect existing tables & live row counts (read-only)
  const tblOut = runWrangler(wranglerBin, [
    'd1', 'execute', PRODUCTION_LOCK.databaseName, '--remote',
    '--command', "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name;",
    '--json',
  ])
  const tblRows = extractWranglerJson(tblOut)?.[0]?.results ?? []
  const tables = tblRows.map(r => r.name).filter(Boolean)

  const counts = {}
  const coreTables = [
    'users', 'auth_identities', 'themes', 'versions', 'version_media',
    'favorites', 'reports', 'content_comments', 'content_collections',
    'user_bans', 'audit', 'account_deletion_jobs', 'blob_gc_deferred', 'ai_image_jobs',
  ]
  const existingCore = coreTables.filter(t => tables.includes(t))
  if (existingCore.length > 0) {
    const colsSql = existingCore.map(t => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(', ')
    const cntOut = runWrangler(wranglerBin, ['d1', 'execute', PRODUCTION_LOCK.databaseName, '--remote', '--command', `SELECT ${colsSql};`, '--json'])
    const row = extractWranglerJson(cntOut)?.[0]?.results?.[0] ?? {}
    for (const t of existingCore) counts[t] = Number(row[t] ?? 0)
  }

  // Also check listed (publicly visible) themes count specifically for deploy non-regression checks
  let publishedThemes = 0
  if (tables.includes('themes')) {
    const pubOut = runWrangler(wranglerBin, [
      'd1', 'execute', PRODUCTION_LOCK.databaseName, '--remote',
      '--command', "SELECT COUNT(*) AS cnt FROM themes WHERE status = 'listed' AND current_version_id IS NOT NULL;",
      '--json',
    ])
    publishedThemes = Number(extractWranglerJson(pubOut)?.[0]?.results?.[0]?.cnt ?? 0)
  }

  // Check ai_image_jobs columns (informational, confirms whether asset_type already exists)
  let aiImageJobsColumns = []
  if (tables.includes('ai_image_jobs')) {
    const colOut = runWrangler(wranglerBin, [
      'd1', 'execute', PRODUCTION_LOCK.databaseName, '--remote',
      '--command', 'PRAGMA table_info(ai_image_jobs);',
      '--json',
    ])
    aiImageJobsColumns = (extractWranglerJson(colOut)?.[0]?.results ?? []).map(r => r.name)
  }

  // Validate the exported SQL dump in a single `:memory:` SQLite restore against live table list & row counts,
  // and extract authoritative R2 keys directly from the T0 snapshot (zero T0/T2 skew!).
  const dumpCheck = verifySqlDumpWithSqlite(sqlText, counts, tables, {
    strictExactCounts: false,
    extractR2Keys: true,
  })
  if (!dumpCheck.ok) {
    throw new Error(`Exported D1 SQL failed SQLite integrity/count verification: ${dumpCheck.errors.join('; ')}`)
  }
  for (const w of dumpCheck.warnings ?? []) {
    console.warn(`[backup-prod] WARN: ${w}`)
  }

  // 3. Authoritative active R2 keys directly from the verified T0 SQLite-restored snapshot
  // (100% consistent with `sqlFile`; never scans untrusted comments/bios/audit logs or queries stale live T2 state).
  const r2Keys = dumpCheck.r2Keys ?? []

  // 4. Incremental R2 object cold backup with atomic `.tmp` write -> SHA-256 verify -> rename
  const r2Dir = join(outDir, 'r2')
  const r2Root = resolve(r2Dir)
  const r2Summary = { enabled: includeR2, dir: r2Dir, totalKeys: r2Keys.length, downloaded: 0, reused: 0, verifiedHashes: 0, totalBytes: 0, failed: [] }
  if (includeR2 && r2Keys.length > 0) {
    mkdirSync(r2Dir, { recursive: true })
    for (const key of r2Keys) {
      const dest = resolve(r2Dir, key)
      if (!dest.startsWith(r2Root + sep)) {
        r2Summary.failed.push({ key, reason: 'unsafe-path' })
        continue
      }
      const expected = expectedHashFromR2Key(key)
      let needDownload = true
      if (existsSync(dest) && statSync(dest).size > 0) {
        const existingBytes = readFileSync(dest)
        const existingHash = createHash('sha256').update(existingBytes).digest('hex')
        if (!expected || existingHash === expected) {
          needDownload = false
          r2Summary.reused++
          if (expected) r2Summary.verifiedHashes++
          r2Summary.totalBytes += existingBytes.length
        }
      }
      if (needDownload) {
        const tmpDest = `${dest}.${process.pid}.${Date.now()}.tmp`
        try {
          await runR2Get(wranglerBin, PRODUCTION_LOCK.bucketName, key, tmpDest)
          const buf = readFileSync(tmpDest)
          const gotHash = createHash('sha256').update(buf).digest('hex')
          if (expected && gotHash !== expected) {
            try { unlinkSync(tmpDest) } catch { /* ignore */ }
            r2Summary.failed.push({ key, reason: `sha256-mismatch:${gotHash}` })
          } else {
            renameSync(tmpDest, dest)
            r2Summary.downloaded++
            if (expected) r2Summary.verifiedHashes++
            r2Summary.totalBytes += buf.length
          }
        } catch (err) {
          try { if (existsSync(tmpDest)) unlinkSync(tmpDest) } catch { /* ignore */ }
          r2Summary.failed.push({ key, reason: err instanceof Error ? err.message : String(err) })
        }
      }
    }
    if (r2Summary.failed.length > 0) {
      throw new Error(`R2 incremental backup had ${r2Summary.failed.length} failure(s): ${JSON.stringify(r2Summary.failed)}`)
    }
  }

  const manifest = {
    createdAt: new Date().toISOString(),
    databaseName: PRODUCTION_LOCK.databaseName,
    databaseId: PRODUCTION_LOCK.databaseId,
    bucketName: PRODUCTION_LOCK.bucketName,
    sqlFile,
    bytes: sqlBytes.length,
    sha256,
    tables,
    counts,
    publishedThemes,
    aiImageJobsColumns,
    r2: r2Summary,
  }
  const manifestFile = join(outDir, `backup-${stamp}.manifest.json`)
  const manifestJson = JSON.stringify(manifest, null, 2) + '\n'
  writeFileAtomic(manifestFile, manifestJson, { mode: 0o600 })
  writeFileAtomic(join(outDir, 'latest.json'), manifestJson, { mode: 0o600 })
  const pruned = pruneOldBackups(outDir, keepCount, [sqlFile, manifestFile])
  return { ...manifest, manifestFile, pruned }
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  runProdBackup(parseArgs(process.argv.slice(2)))
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(err => {
      console.error(`[backup-prod] FAILED: ${err instanceof Error ? err.message : String(err)}`)
      process.exit(1)
    })
}
