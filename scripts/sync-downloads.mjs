// Synchronize the desktop manager installers into dist/site/downloads/ during every site build.
//
// Single-source-of-truth rule: whenever manager source, engine, official themes,
// NSIS script, icon.ico or apps/manager/version.json changes, the content-addressed
// sourceHash changes and fresh installers are rebuilt automatically into dist/site/downloads/.
// No stale installer binaries can ever ship to the website.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PAYLOAD, ZIP_EXTRAS, packWindows } from './pack-windows.mjs'
import { UNIX_PAYLOAD, packUnix } from './pack-unix.mjs'
import { parseSha256Sidecar, verifyLocalReleaseDir } from './verify-release-assets.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const SUPPORTED_CC_HAHA = '0.7.3–0.9.0'

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

export function resolveMakensis(explicit, repo = ROOT) {
  const candidates = [
    explicit,
    process.env.MAKENSIS,
    join(repo, 'dist', 'windows-tooling', 'nsis', 'Bin', 'makensis.exe'),
    'makensis',
  ].filter(Boolean)
  for (const cmd of candidates) {
    if (cmd !== 'makensis' && !existsSync(cmd)) continue
    try {
      execFileSync(cmd, ['-VERSION'], { stdio: 'ignore' })
      return cmd
    } catch { /* try next candidate */ }
  }
  return null
}

/** Deterministic SHA-256 over every file that enters the Windows or Unix installer bundles. */
export function computeDownloadsSourceHash(repo = ROOT, { version, hasExe, lstat = lstatSync }) {
  const hash = createHash('sha256')
  hash.update(`version:${version}\nexe:${hasExe ? 1 : 0}\n`)
  const roots = [...new Set([
    ...PAYLOAD,
    ...ZIP_EXTRAS,
    ...UNIX_PAYLOAD,
    'apps/manager/windows/installer/setup.nsi',
    'apps/manager/windows/installer/icon.ico',
  ])].sort()

  const files = []
  const visit = rel => {
    const abs = join(repo, ...rel.split('/'))
    if (!existsSync(abs)) return
    const st = lstat(abs)
    if (st.isSymbolicLink()) throw new Error(`links are not shipped: ${rel}`)
    if (st.isDirectory()) {
      for (const child of readdirSync(abs).sort()) visit(`${rel}/${child}`)
      return
    }
    if (st.isFile()) files.push(rel)
  }
  for (const r of roots) visit(r)
  for (const rel of [...new Set(files)].sort()) {
    hash.update(`file:${rel}\0`)
    hash.update(readFileSync(join(repo, ...rel.split('/'))))
    hash.update('\0')
  }
  return hash.digest('hex')
}

function fileInfo(dir, name) {
  const full = join(dir, name)
  if (!existsSync(full)) return null
  const buf = readFileSync(full)
  return {
    file: name,
    url: `downloads/${name}`,
    sha256Url: `downloads/${name}.sha256`,
    bytes: buf.length,
    sha256: sha256(buf),
  }
}

function verifyCache(cacheDir, expectedHash, version, requireExe) {
  const manifestPath = join(cacheDir, 'manifest.json')
  if (!existsSync(manifestPath)) return null
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (manifest.version !== version || manifest.sourceHash !== expectedHash || manifest.supportedCcHaha !== SUPPORTED_CC_HAHA) return null
    if (requireExe && !manifest.windowsExe) return null
    if (!manifest.windowsZip || !manifest.unixZip) return null
    for (const key of ['windowsExe', 'windowsZip', 'unixZip']) {
      const entry = manifest[key]
      if (!entry) continue
      const filePath = join(cacheDir, entry.file)
      const sumPath = join(cacheDir, `${entry.file}.sha256`)
      if (!existsSync(filePath) || !existsSync(sumPath)) return null
      const buf = readFileSync(filePath)
      if (buf.length !== entry.bytes || sha256(buf) !== entry.sha256) return null
      const parsed = parseSha256Sidecar(readFileSync(sumPath, 'utf8'), entry.file)
      if (!parsed.ok || parsed.hash !== entry.sha256) return null
    }
    const localCheck = verifyLocalReleaseDir(cacheDir, version, { requireExe: Boolean(manifest.windowsExe), manifestPath })
    if (!localCheck.ok) return null
    return manifest
  } catch {
    return null
  }
}

/**
 * Ensures `siteDir/downloads/` carries fresh Windows (.exe + .zip) and macOS/Linux (.zip)
 * installers matching `apps/manager/version.json` and the current repository sources.
 * When `prebuiltDir` is supplied, validates and consumes those exact formal release artifacts
 * directly so website downloads and GitHub Release share byte-identical files and hashes.
 */
export function syncSiteDownloads({ siteDir, repo = ROOT, makensis, requireExe = false, prebuiltDir = null, cacheRoot = null }) {
  const version = JSON.parse(readFileSync(join(repo, 'apps', 'manager', 'version.json'), 'utf8')).version
  const outDir = join(siteDir, 'downloads')
  mkdirSync(outDir, { recursive: true })

  if (prebuiltDir) {
    const check = verifyLocalReleaseDir(prebuiltDir, version, { requireExe })
    if (!check.ok) {
      throw new Error(`prebuilt release directory failed verification: missing=${check.missing.join(',')} errors=${JSON.stringify(check.errors)}`)
    }
    const hasExe = existsSync(join(prebuiltDir, `cc-haha-skin-Setup-v${version}.exe`))
    const sourceHash = computeDownloadsSourceHash(repo, { version, hasExe })
    const manifest = {
      version,
      supportedCcHaha: SUPPORTED_CC_HAHA,
      sourceHash,
      builtAt: new Date().toISOString(),
      windowsExe: hasExe ? fileInfo(prebuiltDir, `cc-haha-skin-Setup-v${version}.exe`) : null,
      windowsZip: fileInfo(prebuiltDir, `cc-haha-skin-windows-v${version}.zip`),
      unixZip: fileInfo(prebuiltDir, `cc-haha-skin-unix-v${version}.zip`),
    }
    for (const name of check.expected) {
      copyFileSync(join(prebuiltDir, name), join(outDir, name))
    }
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    return { manifest, cacheHit: false, outDir, fromPrebuilt: true }
  }

  const resolvedMakensis = resolveMakensis(makensis, repo)
  if (!resolvedMakensis && requireExe) {
    throw new Error('makensis was not found (set MAKENSIS or install NSIS)')
  }
  const hasExe = Boolean(resolvedMakensis)
  const sourceHash = computeDownloadsSourceHash(repo, { version, hasExe })
  const resolvedCacheRoot = cacheRoot || join(repo, 'dist', '.downloads-cache')
  const cacheDir = join(resolvedCacheRoot, `${version}-${sourceHash.slice(0, 16)}`)

  let manifest = verifyCache(cacheDir, sourceHash, version, hasExe)
  let cacheHit = Boolean(manifest)
  let sourceDir = cacheDir
  let cleanupSourceDir = false
  if (!manifest) {
    mkdirSync(resolvedCacheRoot, { recursive: true })
    const stageDir = join(resolvedCacheRoot, `.tmp-${version}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)
    mkdirSync(stageDir, { recursive: true })
    try {
      const win = packWindows({
        version,
        out: stageDir,
        requireExe,
        makensis: resolvedMakensis || 'no-makensis-available',
      }, repo)
      packUnix({ version, out: stageDir }, repo)
      manifest = {
        version,
        supportedCcHaha: SUPPORTED_CC_HAHA,
        sourceHash,
        builtAt: new Date().toISOString(),
        windowsExe: win.exe ? fileInfo(stageDir, `cc-haha-skin-Setup-v${version}.exe`) : null,
        windowsZip: fileInfo(stageDir, `cc-haha-skin-windows-v${version}.zip`),
        unixZip: fileInfo(stageDir, `cc-haha-skin-unix-v${version}.zip`),
      }
      writeFileSync(join(stageDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
      const builtCheck = verifyLocalReleaseDir(stageDir, version, { requireExe: Boolean(manifest.windowsExe) })
      if (!builtCheck.ok) {
        throw new Error(`freshly built downloads failed verification: ${JSON.stringify(builtCheck)}`)
      }
      try {
        renameSync(stageDir, cacheDir)
        sourceDir = cacheDir
      } catch {
        // Another concurrent worker may have published the identical content-addressed cacheDir.
        const raced = verifyCache(cacheDir, sourceHash, version, hasExe)
        if (raced) {
          manifest = raced
          sourceDir = cacheDir
          rmSync(stageDir, { recursive: true, force: true })
        } else {
          sourceDir = stageDir
          cleanupSourceDir = true
        }
      }
      // Keep cache root tidy (prune stale older hashes, leaving active .tmp-* staging dirs untouched).
      if (existsSync(resolvedCacheRoot)) {
        for (const name of readdirSync(resolvedCacheRoot)) {
          if (name.startsWith('.tmp-')) continue
          if (join(resolvedCacheRoot, name) !== cacheDir) {
            try { rmSync(join(resolvedCacheRoot, name), { recursive: true, force: true }) } catch { /* concurrent reader */ }
          }
        }
      }
    } catch (err) {
      rmSync(stageDir, { recursive: true, force: true })
      throw err
    }
  }

  try {
    for (const name of readdirSync(sourceDir)) {
      const src = join(sourceDir, name)
      if (lstatSync(src).isFile()) copyFileSync(src, join(outDir, name))
    }
  } finally {
    if (cleanupSourceDir) rmSync(sourceDir, { recursive: true, force: true })
  }
  return { manifest, cacheHit, outDir }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(ROOT, 'dist', 'site')
  const res = syncSiteDownloads({ siteDir: out, repo: ROOT, requireExe: process.argv.includes('--require-exe') })
  const files = [res.manifest.windowsExe?.file, res.manifest.windowsZip?.file, res.manifest.unixZip?.file].filter(Boolean)
  console.log(`downloads → ${res.outDir} (v${res.manifest.version}, ${files.join(', ')}, ${res.cacheHit ? 'cached' : 'rebuilt'})`)
}
