#!/usr/bin/env node
/**
 * Cold-backup production Cloudflare D1 database (`cc-haha-skin`) to a local git-ignored folder,
 * verify the exported SQL health, record table row counts and SHA-256 checksums.
 *
 * Usage:
 *   node scripts/backup-prod.mjs [--out dist/backups/prod]
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PRODUCTION_LOCK,
  STRICT_R2_KEY_PATTERN,
  assertExportedSqlHealthy,
  expectedHashFromR2Key,
  resolveWranglerBin,
  verifySqlDumpWithSqlite,
  verifyWranglerConfig,
} from './lib/deploy-safety.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  let outDir = join(root, 'dist', 'backups', 'prod')
  let includeR2 = true
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) outDir = resolve(argv[++i])
    else if (argv[i] === '--no-r2') includeR2 = false
  }
  return { outDir, includeR2 }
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

export async function runProdBackup({ outDir = join(root, 'dist', 'backups', 'prod'), includeR2 = true } = {}) {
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
  const coreTables = ['users', 'themes', 'versions', 'favorites', 'reports', 'account_deletion_jobs', 'blob_gc_deferred', 'ai_image_jobs']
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

  // Validate the exported SQL dump in a single `:memory:` SQLite restore against live table list & row counts!
  const needsFallbackR2 = !tables.includes('version_media')
  const dumpCheck = verifySqlDumpWithSqlite(sqlText, counts, tables, {
    strictExactCounts: false,
    extractR2Keys: needsFallbackR2,
  })
  if (!dumpCheck.ok) {
    throw new Error(`Exported D1 SQL failed SQLite integrity/count verification: ${dumpCheck.errors.join('; ')}`)
  }
  for (const w of dumpCheck.warnings ?? []) {
    console.warn(`[backup-prod] WARN: ${w}`)
  }

  // 3. Authoritative active R2 keys directly from D1 SQL (never regex-scanning raw SQL comments/bios/audit logs!)
  let r2Keys = []
  if (tables.includes('version_media')) {
    const unions = [
      'SELECT pack_key AS k FROM versions WHERE pack_key IS NOT NULL',
      'SELECT picture_key AS k FROM versions WHERE picture_key IS NOT NULL',
      'SELECT media_key AS k FROM version_media WHERE media_key IS NOT NULL',
    ]
    if (tables.includes('ai_image_jobs')) {
      unions.push('SELECT image_key AS k FROM ai_image_jobs WHERE image_key IS NOT NULL')
    }
    const r2Out = runWrangler(wranglerBin, [
      'd1', 'execute', PRODUCTION_LOCK.databaseName, '--remote',
      '--command', `${unions.join(' UNION ')};`,
      '--json',
    ])
    const rows = extractWranglerJson(r2Out)?.[0]?.results ?? []
    r2Keys = [...new Set(rows.map(r => r.k).filter(k => typeof k === 'string' && STRICT_R2_KEY_PATTERN.test(k)))].sort()
  } else {
    // Graceful pre-migration fallback: reuse authoritative keys from the verified SQLite restore above.
    r2Keys = dumpCheck.r2Keys ?? []
  }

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
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  writeFileSync(join(outDir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  return { ...manifest, manifestFile }
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  runProdBackup(parseArgs(process.argv.slice(2)))
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(err => {
      console.error(`[backup-prod] FAILED: ${err instanceof Error ? err.message : String(err)}`)
      process.exit(1)
    })
}
