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
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PRODUCTION_LOCK, assertExportedSqlHealthy, resolveWranglerBin, verifyWranglerConfig } from './lib/deploy-safety.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  let outDir = join(root, 'dist', 'backups', 'prod')
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) outDir = resolve(argv[++i])
  }
  return { outDir }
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

function extractWranglerJson(stdout) {
  const start = stdout.indexOf('[')
  if (start < 0) return null
  return JSON.parse(stdout.slice(start))
}

export async function runProdBackup({ outDir = join(root, 'dist', 'backups', 'prod') } = {}) {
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
  const health = assertExportedSqlHealthy(sqlText)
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

  // Also check published themes count specifically for deploy non-regression checks
  let publishedThemes = 0
  if (tables.includes('themes')) {
    const pubOut = runWrangler(wranglerBin, [
      'd1', 'execute', PRODUCTION_LOCK.databaseName, '--remote',
      '--command', "SELECT COUNT(*) AS cnt FROM themes WHERE status = 'public' AND current_version_id IS NOT NULL;",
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
