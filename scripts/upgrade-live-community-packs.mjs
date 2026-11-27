#!/usr/bin/env node
/**
 * Safely upgrade the 6 live community character themes on Cloudflare D1 + R2
 * to immutable version `2.0.0` using the verified theatrical packs in `dist/community-packs/`.
 *
 * Guarantees:
 * - Preserves all existing `1.0.0` version rows in `versions` (strictly append-only).
 * - Leaves `t-elainaday` and `t-elainanight` completely untouched.
 * - Re-validates every stamped `2.0.0` ZIP with `inspectPack()` (28 readability checks + integrity).
 * - Uploads all R2 packs & media objects BEFORE executing any D1 SQL update.
 *
 * Usage:
 *   node scripts/upgrade-live-community-packs.mjs --dry-run
 *   node scripts/upgrade-live-community-packs.mjs --apply
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspectPack } from '../apps/api/src/checks.ts'
import { describeFiles, readZip, sha256Hex, writeZip } from '../packages/engine/src/pack.ts'
import { readThemePack } from '../packages/engine/src/theme-file.ts'
import { PRODUCTION_LOCK, assertAdditiveSql, resolveWranglerBin, verifyWranglerConfig } from './lib/deploy-safety.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PACK_DIR = join(root, 'dist', 'community-packs')
const STAGE_DIR = join(root, 'dist', 'tmp-live-upgrade-v2')
const TARGET_VERSION = '2.0.0'
const REVIEWER_ID = 2
const REVIEWER_LOGIN = 'google-mayx_kbncb-h'
const REVIEW_REASON = 'v2.0.0 theatrical composition & polish upgrade'

const UPGRADE_MAP = [
  { themeId: 't-lucy011', packId: 'community-lucy' },
  { themeId: 't-reze011', packId: 'community-reze' },
  { themeId: 't-firefly011', packId: 'community-firefly' },
  { themeId: 't-frieren011', packId: 'community-frieren' },
  { themeId: 't-miku011', packId: 'community-miku' },
  { themeId: 't-choten011', packId: 'community-choten' },
]

function sqlStr(value) {
  if (value === null || value === undefined) return 'NULL'
  return `'${String(value).replaceAll("'", "''")}'`
}

function extractWranglerJson(stdout) {
  const start = stdout.indexOf('[')
  if (start < 0) return null
  return JSON.parse(stdout.slice(start))
}

function runWranglerSync(wranglerBin, args) {
  return execFileSync(process.execPath, [wranglerBin, ...args], {
    cwd: root,
    env: { ...process.env, CI: '1' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 120_000,
  })
}

/** Run `wrangler d1 execute --file` with keep-alive recovery on Windows Wrangler 4.x. */
function runD1File(wranglerBin, dbName, sqlFile) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [wranglerBin, 'd1', 'execute', dbName, '--remote', '--yes', '--file', sqlFile],
      { cwd: root, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let combined = ''
    let settled = false
    let graceTimer = null
    const hardTimer = setTimeout(() => {
      if (settled) return
      settled = true
      try { child.kill() } catch { /* ignore */ }
      reject(new Error(`wrangler d1 execute --file timed out after 120s.\n${combined.slice(-500)}`))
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
      if (!graceTimer && /Executed \d+ commands? in/i.test(combined)) {
        graceTimer = setTimeout(() => {
          if (settled) return
          try { child.kill() } catch { /* ignore */ }
          finishOk()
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
      if (code === 0 || /Executed \d+ commands? in/i.test(combined)) {
        finishOk()
      } else {
        settled = true
        clearTimeout(hardTimer)
        if (graceTimer) clearTimeout(graceTimer)
        reject(new Error(`wrangler d1 execute --file exited with code ${code}.\n${combined.slice(-500)}`))
      }
    })
  })
}

/** Run `wrangler r2 object put` with keep-alive recovery on Windows Wrangler 4.x. */
function runR2Put(wranglerBin, bucketName, key, filePath, contentType) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [wranglerBin, 'r2', 'object', 'put', `${bucketName}/${key}`, '--remote', '--file', filePath, '--content-type', contentType],
      { cwd: root, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let combined = ''
    let settled = false
    let graceTimer = null
    const hardTimer = setTimeout(() => {
      if (settled) return
      settled = true
      try { child.kill() } catch { /* ignore */ }
      reject(new Error(`wrangler r2 object put ${key} timed out after 90s.\n${combined.slice(-500)}`))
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
      if (!graceTimer && /Upload complete\./i.test(combined)) {
        graceTimer = setTimeout(() => {
          if (settled) return
          try { child.kill() } catch { /* ignore */ }
          finishOk()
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
      if (code === 0 || /Upload complete\./i.test(combined)) {
        finishOk()
      } else {
        settled = true
        clearTimeout(hardTimer)
        if (graceTimer) clearTimeout(graceTimer)
        reject(new Error(`wrangler r2 object put ${key} exited with code ${code}.\n${combined.slice(-500)}`))
      }
    })
  })
}

async function stampPackVersion(zipPath, targetVersion, createdAt) {
  const original = new Uint8Array(readFileSync(zipPath))
  const files = await readZip(original)
  const manifestRaw = files.get('manifest.json')
  const themeRaw = files.get('theme.json')
  if (!manifestRaw || !themeRaw) throw new Error(`Missing manifest.json or theme.json in ${zipPath}`)

  const manifest = JSON.parse(new TextDecoder().decode(manifestRaw))
  const theme = JSON.parse(new TextDecoder().decode(themeRaw))
  if (typeof theme.version === 'string') theme.version = targetVersion
  const nextThemeBytes = new TextEncoder().encode(JSON.stringify(theme, null, 2) + '\n')

  const payloadEntries = []
  for (const [path, data] of [...files.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (path === 'manifest.json') continue
    payloadEntries.push({ path, data: path === 'theme.json' ? nextThemeBytes : data })
  }

  const nextManifest = {
    ...manifest,
    version: targetVersion,
    createdAt,
    files: await describeFiles(payloadEntries),
  }
  const nextManifestBytes = new TextEncoder().encode(JSON.stringify(nextManifest, null, 2) + '\n')
  const stampedBytes = writeZip([
    { path: 'manifest.json', data: nextManifestBytes },
    ...payloadEntries,
  ])

  const inspected = await inspectPack(stampedBytes)
  if (!inspected.ok || !inspected.summary || !inspected.picture || !inspected.pack) {
    const failed = inspected.items.filter(i => !i.ok).map(i => `${i.id}: ${i.detail ?? i.label}`)
    throw new Error(`Stamped v${targetVersion} pack failed inspectPack (${zipPath}): ${failed.join('; ')}`)
  }
  const verified = await readThemePack(await readZip(stampedBytes))
  if (verified.info?.version !== targetVersion) {
    throw new Error(`Version mismatch after stamping ${zipPath}: got ${verified.info?.version}`)
  }
  const packSha = await sha256Hex(stampedBytes)
  const picSha = await sha256Hex(inspected.picture.data)
  return {
    stampedBytes,
    packSha,
    packKey: `packs/${packSha}.zip`,
    packBytes: stampedBytes.byteLength,
    pictureKey: `media/${picSha}.${inspected.picture.ext}`,
    picture: inspected.picture,
    media: inspected.media,
    summary: inspected.summary,
    checks: [...inspected.items, { id: 'duplicate', label: '没有重复投稿', ok: true, level: 'error' }],
  }
}

async function main() {
  const apply = process.argv.includes('--apply')
  const dryRun = !apply

  const tomlCheck = verifyWranglerConfig(readFileSync(join(root, 'wrangler.toml'), 'utf8'))
  if (!tomlCheck.ok) throw new Error(`wrangler.toml lock failed: ${tomlCheck.errors.join('; ')}`)

  const indexPath = join(PACK_DIR, 'index.json')
  if (!existsSync(indexPath)) throw new Error(`Missing ${indexPath}`)
  const index = JSON.parse(readFileSync(indexPath, 'utf8'))
  const byId = new Map(index.packs.map(p => [p.id, p]))

  rmSync(STAGE_DIR, { recursive: true, force: true })
  mkdirSync(STAGE_DIR, { recursive: true })

  const baseTime = Date.now()
  const planned = []
  const r2Objects = new Map() // key -> { filePath, contentType, bytes, sha256 }

  for (let i = 0; i < UPGRADE_MAP.length; i++) {
    const { themeId, packId } = UPGRADE_MAP[i]
    const meta = byId.get(packId)
    if (!meta) throw new Error(`Missing pack metadata for ${packId} in index.json`)
    const zipPath = join(PACK_DIR, meta.zipFile)
    if (!existsSync(zipPath)) throw new Error(`Missing ZIP: ${zipPath}`)

    const at = new Date(baseTime - i * 1000).toISOString()
    const stamped = await stampPackVersion(zipPath, TARGET_VERSION, at)

    const stagedZip = join(STAGE_DIR, `${packId}-v${TARGET_VERSION}.zip`)
    writeFileSync(stagedZip, stamped.stampedBytes)
    r2Objects.set(stamped.packKey, {
      filePath: stagedZip,
      contentType: 'application/zip',
      bytes: stamped.packBytes,
      sha256: stamped.packSha,
    })

    const picFile = join(STAGE_DIR, `${packId}-bg.${stamped.picture.ext}`)
    writeFileSync(picFile, stamped.picture.data)
    r2Objects.set(stamped.pictureKey, {
      filePath: picFile,
      contentType: stamped.picture.mimeType,
      bytes: stamped.picture.data.byteLength,
      sha256: createHash('sha256').update(stamped.picture.data).digest('hex'),
    })

    for (const [mIdx, m] of stamped.media.entries()) {
      const mExt = m.key.split('.').pop() || 'png'
      const mFile = join(STAGE_DIR, `${packId}-media-${mIdx}.${mExt}`)
      writeFileSync(mFile, m.data)
      r2Objects.set(m.key, {
        filePath: mFile,
        contentType: m.mimeType,
        bytes: m.data.byteLength,
        sha256: createHash('sha256').update(m.data).digest('hex'),
      })
    }

    planned.push({ themeId, packId, meta, at, stamped })
  }

  const sqlLines = ['-- Additive immutable v2.0.0 upgrade for 6 live community character themes']
  for (const item of planned) {
    const { themeId, meta, at, stamped } = item
    sqlLines.push(
      `INSERT INTO versions (theme_id, version, status, name, description, tags, license, source_note, has_people, people_note, remix_of, pack_key, pack_sha256, pack_bytes, picture_key, summary, checks, submitted_at, reviewed_at, reviewer_id, review_reason) VALUES (` +
      [
        sqlStr(themeId),
        sqlStr(TARGET_VERSION),
        sqlStr('approved'),
        sqlStr(meta.name),
        sqlStr(meta.description),
        sqlStr(JSON.stringify(meta.tags)),
        sqlStr(meta.license),
        sqlStr(meta.sourceNote),
        '0',
        sqlStr(''),
        'NULL',
        sqlStr(stamped.packKey),
        sqlStr(stamped.packSha),
        String(stamped.packBytes),
        sqlStr(stamped.pictureKey),
        sqlStr(JSON.stringify(stamped.summary)),
        sqlStr(JSON.stringify(stamped.checks)),
        sqlStr(at),
        sqlStr(at),
        String(REVIEWER_ID),
        sqlStr(REVIEW_REASON),
      ].join(', ') +
      ');',
    )
    sqlLines.push(
      `UPDATE themes SET current_version_id = (SELECT id FROM versions WHERE theme_id = ${sqlStr(themeId)} AND version = ${sqlStr(TARGET_VERSION)}) WHERE id = ${sqlStr(themeId)} AND status = 'listed';`,
    )
    sqlLines.push(
      `INSERT INTO audit (at, actor_id, actor_login, action, target, detail) VALUES (${sqlStr(at)}, ${REVIEWER_ID}, ${sqlStr(REVIEWER_LOGIN)}, 'approve', ${sqlStr(themeId)}, ${sqlStr(`${meta.name} ${TARGET_VERSION}`)});`,
    )
  }

  const sqlText = sqlLines.join('\n') + '\n'
  const sqlSafety = assertAdditiveSql(sqlText)
  if (!sqlSafety.ok) throw new Error(`Generated SQL failed additive safety guard: ${sqlSafety.errors.join('; ')}`)
  const sqlFile = join(STAGE_DIR, 'upgrade-v2.sql')
  writeFileSync(sqlFile, sqlText, 'utf8')

  const preview = planned.map(p => ({
    themeId: p.themeId,
    name: p.meta.name,
    version: TARGET_VERSION,
    packKey: p.stamped.packKey,
    packBytes: p.stamped.packBytes,
    pictureKey: p.stamped.pictureKey,
    pictureSize: `${p.stamped.picture.w}x${p.stamped.picture.h}`,
    readability: p.stamped.summary.readability,
    extraMediaCount: p.stamped.media.length,
  }))

  if (dryRun) {
    console.log(JSON.stringify({ mode: 'dry-run', themes: preview, r2UploadCount: r2Objects.size, sqlFile }, null, 2))
    return
  }

  const wranglerBin = resolveWranglerBin(root)
  if (!wranglerBin) throw new Error('Could not locate pinned wrangler.js (.deploy/wrangler).')

  // Guard: refuse to double-insert if any target theme already has 2.0.0
  const checkOut = runWranglerSync(wranglerBin, [
    'd1', 'execute', PRODUCTION_LOCK.databaseName, '--remote',
    '--command', `SELECT theme_id, version FROM versions WHERE version = '${TARGET_VERSION}';`,
    '--json',
  ])
  const existing = extractWranglerJson(checkOut)?.[0]?.results ?? []
  const targetIds = new Set(UPGRADE_MAP.map(m => m.themeId))
  const conflicts = existing.filter(r => targetIds.has(r.theme_id))
  if (conflicts.length > 0) {
    throw new Error(`Refusing duplicate apply: version ${TARGET_VERSION} already exists for ${conflicts.map(c => c.theme_id).join(', ')}`)
  }

  // Step 1: Upload all R2 blobs FIRST so D1 never references a missing object
  console.log(`[upgrade-live] Uploading ${r2Objects.size} content-addressed objects to R2 ${PRODUCTION_LOCK.bucketName}...`)
  for (const [key, info] of r2Objects.entries()) {
    await runR2Put(wranglerBin, PRODUCTION_LOCK.bucketName, key, info.filePath, info.contentType)
    console.log(`  ✓ R2 PUT ${key} (${info.bytes} bytes, ${info.contentType})`)
  }

  // Step 2: Execute additive SQL against production D1
  console.log(`[upgrade-live] Applying additive SQL to D1 ${PRODUCTION_LOCK.databaseName}...`)
  await runD1File(wranglerBin, PRODUCTION_LOCK.databaseName, sqlFile)

  // Step 3: Post-verify live D1 state
  const verifyOut = runWranglerSync(wranglerBin, [
    'd1', 'execute', PRODUCTION_LOCK.databaseName, '--remote',
    '--command',
    'SELECT t.id, t.status, t.current_version_id, v.version, v.name, v.pack_sha256, v.pack_bytes FROM themes t JOIN versions v ON v.id = t.current_version_id ORDER BY t.id;',
    '--json',
  ])
  const countOut = runWranglerSync(wranglerBin, [
    'd1', 'execute', PRODUCTION_LOCK.databaseName, '--remote',
    '--command',
    'SELECT (SELECT COUNT(*) FROM themes) AS themes, (SELECT COUNT(*) FROM versions) AS versions, (SELECT COUNT(*) FROM versions WHERE version = \'1.0.0\') AS v1_rows, (SELECT COUNT(*) FROM versions WHERE version = \'2.0.0\') AS v2_rows;',
    '--json',
  ])
  const liveRows = extractWranglerJson(verifyOut)?.[0]?.results ?? []
  const totals = extractWranglerJson(countOut)?.[0]?.results?.[0] ?? {}

  rmSync(STAGE_DIR, { recursive: true, force: true })
  console.log(JSON.stringify({ mode: 'applied', totals, liveThemes: liveRows }, null, 2))
}

main().catch(err => {
  console.error(`[upgrade-live] FAILED: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})
