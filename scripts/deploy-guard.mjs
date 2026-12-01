#!/usr/bin/env node
/**
 * Guarded production deployment for cc-haha-skin:
 *   1. Verify wrangler.toml matches locked production D1 / R2 / Origin / Cron bindings
 *   2. Audit all SQL migrations in apps/api/migrations/ (additive-only, zero DROP TABLE)
 *   3. Cold-backup remote D1 to local dist/backups/prod/ and capture baseline published count
 *   4. Build production site (minified, no comments, zero .map source maps) unless --skip-build
 *   5. Run pinned `wrangler deploy`
 *   6. Verify live https://cc-haha-skin.com/ headers, /api/health, /api/themes non-regression & catalog
 *
 * Usage:
 *   node scripts/deploy-guard.mjs [--skip-build] [--skip-backup] [--dry-run]
 */
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runProdBackup } from './backup-prod.mjs'
import { PRODUCTION_LOCK, auditMigrationsDir, auditRuntimeSchemas, resolveWranglerBin, verifyWranglerConfig } from './lib/deploy-safety.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = new Set(process.argv.slice(2))
const skipBuild = args.has('--skip-build')
const skipBackup = args.has('--skip-backup')
const rebuildDownloads = args.has('--rebuild-downloads')
const dryRun = args.has('--dry-run')

function findSourceMaps(dir, found = []) {
  if (!existsSync(dir)) return found
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) findSourceMaps(full, found)
    else if (name.endsWith('.map')) found.push(full)
  }
  return found
}

async function fetchLivePublishedCount() {
  const origin = PRODUCTION_LOCK.publicOrigin
  const res = await fetch(origin + '/api/themes', { signal: AbortSignal.timeout(15_000) })
  if (res.status !== 200) throw new Error(`Pre-deploy GET /api/themes failed: HTTP ${res.status}`)
  const data = await res.json()
  return Number(data.total ?? data.themes?.length ?? 0)
}

async function verifyLiveProduction(baselinePublished) {
  const origin = PRODUCTION_LOCK.publicOrigin
  const homeRes = await fetch(origin + '/', { signal: AbortSignal.timeout(15_000) })
  const homeHtml = await homeRes.text()
  const csp = homeRes.headers.get('content-security-policy') || ''
  const xfo = homeRes.headers.get('x-frame-options') || ''
  if (homeRes.status !== 200) throw new Error(`GET / returned HTTP ${homeRes.status}`)
  if (!csp.includes("frame-ancestors 'none'")) throw new Error(`Missing frame-ancestors 'none' in CSP: ${csp}`)
  if (xfo.toUpperCase() !== 'DENY') throw new Error(`Expected X-Frame-Options: DENY, got: ${xfo}`)
  if (!homeHtml.includes(`rel="canonical" href="${origin}/"`)) throw new Error('Missing canonical link on homepage HTML')
  if (!homeHtml.includes(`property="og:image" content="${origin}/assets/social-preview.png"`)) throw new Error('Expected absolute og:image URL on homepage HTML')

  const sitemapRes = await fetch(origin + '/sitemap.xml', { signal: AbortSignal.timeout(15_000) })
  if (sitemapRes.status !== 200) throw new Error(`/sitemap.xml failed: HTTP ${sitemapRes.status}`)
  const notFoundRes = await fetch(origin + '/__not-found-smoke-check__', { signal: AbortSignal.timeout(15_000) })
  const notFoundHtml = await notFoundRes.text()
  if (notFoundRes.status !== 404 || !notFoundHtml.includes('not-found')) throw new Error(`Expected branded 404 page, got HTTP ${notFoundRes.status}`)

  const healthRes = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(15_000) })
  const health = await healthRes.json()
  if (healthRes.status !== 200 || !health.ok) throw new Error(`/api/health failed: ${healthRes.status} ${JSON.stringify(health)}`)

  const themesRes = await fetch(origin + '/api/themes', { signal: AbortSignal.timeout(15_000) })
  const themes = await themesRes.json()
  if (themesRes.status !== 200) throw new Error(`/api/themes failed: ${themesRes.status}`)
  const liveCount = Number(themes.total ?? themes.themes?.length ?? 0)
  if (baselinePublished !== null && liveCount < baselinePublished) {
    throw new Error(`DATA REGRESSION ALERT: live /api/themes (${liveCount}) < pre-deploy baseline (${baselinePublished})!`)
  }

  const catRes = await fetch(origin + '/data/catalog.json', { signal: AbortSignal.timeout(15_000) })
  const cat = await catRes.json()
  const officialCount = (cat.themes || []).filter(t => t.kind === 'official').length
  if (officialCount < 23) throw new Error(`Expected >= 23 official themes in catalog.json, got ${officialCount}`)

  const mgrVersion = JSON.parse(readFileSync(join(root, 'apps', 'manager', 'version.json'), 'utf8')).version
  const dlRes = await fetch(origin + '/downloads/manifest.json', { signal: AbortSignal.timeout(15_000) })
  if (dlRes.status !== 200) throw new Error(`/downloads/manifest.json failed: HTTP ${dlRes.status}`)
  const dlManifest = await dlRes.json()
  if (dlManifest.version !== mgrVersion) throw new Error(`Live downloads manifest version (${dlManifest.version}) !== ${mgrVersion}`)
  if (!dlManifest.windowsExe?.url || !dlManifest.windowsZip?.url || !dlManifest.unixZip?.url) {
    throw new Error(`Live downloads manifest is missing installer entries: ${JSON.stringify({ exe: !!dlManifest.windowsExe, winZip: !!dlManifest.windowsZip, unixZip: !!dlManifest.unixZip })}`)
  }

  return {
    homeStatus: homeRes.status,
    cspOk: true,
    xFrameOptions: xfo,
    canonicalOk: true,
    healthOk: true,
    liveCommunityThemes: liveCount,
    baselinePublished,
    officialCount,
    downloadsVersion: dlManifest.version,
    hasWindowsExe: true,
  }
}

/** Run `wrangler deploy` and recover cleanly if wrangler 4.x leaves an HTTP keep-alive open after publishing. */
function runWranglerDeploy(wranglerBin) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [wranglerBin, 'deploy'], {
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
      reject(new Error('wrangler deploy timed out after 180s'))
    }, 180_000)

    const finish = versionId => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      if (graceTimer) clearTimeout(graceTimer)
      resolvePromise(versionId)
    }

    const onChunk = (chunk, isErr) => {
      const text = chunk.toString('utf8')
      combined += text
      if (isErr) process.stderr.write(text)
      else process.stdout.write(text)
      const m = /Current Version ID:\s*([0-9a-f-]{36})/i.exec(combined)
      if (m && !graceTimer) {
        // Prefer natural exit; only terminate after a 5000ms grace period if keep-alive sockets linger.
        graceTimer = setTimeout(() => {
          if (settled) return
          try { child.kill() } catch { /* ignore */ }
          finish(m[1])
        }, 5000)
      }
    }

    child.stdout.on('data', c => onChunk(c, false))
    child.stderr.on('data', c => onChunk(c, true))
    child.on('error', err => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      if (graceTimer) clearTimeout(graceTimer)
      reject(err)
    })
    child.on('close', code => {
      if (settled) return
      const m = /Current Version ID:\s*([0-9a-f-]{36})/i.exec(combined)
      if (code === 0 || m) finish(m?.[1] ?? null)
      else {
        settled = true
        clearTimeout(hardTimer)
        if (graceTimer) clearTimeout(graceTimer)
        reject(new Error(`wrangler deploy exited with code ${code}`))
      }
    })
  })
}

async function main() {
  // 1. Locked production wrangler.toml bindings
  const tomlCheck = verifyWranglerConfig(readFileSync(join(root, 'wrangler.toml'), 'utf8'))
  if (!tomlCheck.ok) throw new Error(`wrangler.toml guard failed: ${tomlCheck.errors.join('; ')}`)
  console.log('PASS [1/6] wrangler.toml locked production bindings verified')

  // 2. Additive-only SQL migrations + runtime TS schema DDL guard
  const migCheck = auditMigrationsDir(join(root, 'apps/api/migrations'))
  if (!migCheck.ok) throw new Error(`Migration safety guard failed:\n${migCheck.violations.join('\n')}`)
  const runtimeCheck = await auditRuntimeSchemas(join(root, 'apps/api/src'))
  if (!runtimeCheck.ok) throw new Error(`Runtime schema safety guard failed:\n${runtimeCheck.violations.join('\n')}`)
  console.log(`PASS [2/6] Additive-only DDL check (${migCheck.checked} migration files + ${runtimeCheck.checked} runtime schema statements checked)`)

  // 3. Cold-backup remote D1 BEFORE deploy (or fetch live baseline count when --skip-backup is passed)
  let baselinePublished = null
  let backupInfo = null
  if (!skipBackup) {
    backupInfo = await runProdBackup({ includeR2: !args.has('--no-r2') })
    baselinePublished = backupInfo.publishedThemes
    const r2Msg = backupInfo.r2?.enabled
      ? `, r2=${backupInfo.r2.totalKeys} keys (${backupInfo.r2.downloaded} new, ${backupInfo.r2.reused} reused, ${backupInfo.r2.verifiedHashes} sha-verified)`
      : ', r2=skipped'
    console.log(`PASS [3/6] Production D1+R2 cold backup saved: ${backupInfo.sqlFile} (${backupInfo.bytes} B, sha256=${backupInfo.sha256.slice(0, 12)}..., listedThemes=${baselinePublished}${r2Msg})`)
  } else {
    if (!dryRun) {
      baselinePublished = await fetchLivePublishedCount()
      console.log(`SKIP [3/6] --skip-backup passed (captured live pre-deploy baseline listedThemes=${baselinePublished})`)
    } else {
      console.log('SKIP [3/6] --skip-backup passed (--dry-run)')
    }
  }

  // 4. Production site build + zero source-map check (preserve canonical published downloads only if version matches apps/manager/version.json)
  if (!skipBuild) {
    const dlDir = join(root, 'dist', 'site', 'downloads')
    let canPreserve = false
    if (!rebuildDownloads && existsSync(join(dlDir, 'manifest.json'))) {
      try {
        const dlManifest = JSON.parse(readFileSync(join(dlDir, 'manifest.json'), 'utf8'))
        const mgrVersion = JSON.parse(readFileSync(join(root, 'apps', 'manager', 'version.json'), 'utf8')).version
        canPreserve = Boolean(
          dlManifest.version && dlManifest.version === mgrVersion
          && dlManifest.windowsExe?.file && existsSync(join(dlDir, dlManifest.windowsExe.file))
          && dlManifest.windowsZip?.file && existsSync(join(dlDir, dlManifest.windowsZip.file))
          && dlManifest.unixZip?.file && existsSync(join(dlDir, dlManifest.unixZip.file)),
        )
      } catch {
        canPreserve = false
      }
    }
    let savedDl = null
    if (canPreserve) {
      savedDl = mkdtempSync(join(tmpdir(), 'cc-haha-dl-preserve-'))
      cpSync(dlDir, savedDl, { recursive: true })
    }
    try {
      execFileSync(process.execPath, [join(root, 'scripts/build-site.mjs')], {
        cwd: root,
        env: { ...process.env, CC_HAHA_REQUIRE_ESBUILD: '1', ...(savedDl ? { CC_HAHA_SKIP_DOWNLOADS: '1' } : {}) },
        stdio: 'inherit',
      })
      if (savedDl) {
        cpSync(savedDl, dlDir, { recursive: true })
        console.log('PASS [4a/6] Preserved canonical release downloads in dist/site/downloads (pass --rebuild-downloads for a new desktop version)')
      }
    } finally {
      if (savedDl) rmSync(savedDl, { recursive: true, force: true })
    }
  }
  const maps = findSourceMaps(join(root, 'dist/site'))
  if (maps.length > 0) throw new Error(`Found forbidden .map files in dist/site: ${maps.join(', ')}`)
  console.log('PASS [4/6] dist/site built cleanly with zero .map files')

  if (dryRun) {
    console.log('DRY-RUN complete (stopped before wrangler deploy).')
    return
  }

  // 5. Deploy via pinned wrangler
  const wranglerBin = resolveWranglerBin(root)
  if (!wranglerBin) throw new Error('Could not locate pinned wrangler.js')
  const versionId = await runWranglerDeploy(wranglerBin)
  console.log(`PASS [5/6] Cloudflare Workers deployed (versionId=${versionId ?? 'unknown'})`)

  // 6. Post-deploy live integrity & data non-regression verification
  const live = await verifyLiveProduction(baselinePublished)
  console.log('PASS [6/6] Post-deploy live check:', JSON.stringify(live))
}

main().catch(err => {
  console.error(`[deploy-guard] FAILED: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})
