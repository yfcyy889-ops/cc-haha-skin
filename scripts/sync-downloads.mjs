// Synchronize the desktop manager installers into dist/site/downloads/ during every site build.
//
// Single-source-of-truth rule: whenever manager source, engine, official themes,
// NSIS script, icon.ico or apps/manager/version.json changes, the content-addressed
// sourceHash changes and fresh installers are rebuilt automatically into dist/site/downloads/.
// No stale installer binaries can ever ship to the website.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PAYLOAD, ZIP_EXTRAS, packWindows } from './pack-windows.mjs'
import { UNIX_PAYLOAD, packUnix } from './pack-unix.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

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
export function computeDownloadsSourceHash(repo = ROOT, { version, hasExe }) {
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
    const st = statSync(abs)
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

function verifyCache(cacheDir, expectedHash, version) {
  const manifestPath = join(cacheDir, 'manifest.json')
  if (!existsSync(manifestPath)) return null
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (manifest.version !== version || manifest.sourceHash !== expectedHash) return null
    for (const key of ['windowsExe', 'windowsZip', 'unixZip']) {
      const entry = manifest[key]
      if (!entry) continue
      const filePath = join(cacheDir, entry.file)
      const sumPath = join(cacheDir, `${entry.file}.sha256`)
      if (!existsSync(filePath) || !existsSync(sumPath)) return null
      const buf = readFileSync(filePath)
      if (buf.length !== entry.bytes || sha256(buf) !== entry.sha256) return null
    }
    if (!manifest.windowsZip || !manifest.unixZip) return null
    return manifest
  } catch {
    return null
  }
}

/**
 * Ensures `siteDir/downloads/` carries fresh Windows (.exe + .zip) and macOS/Linux (.zip)
 * installers matching `apps/manager/version.json` and the current repository sources.
 */
export function syncSiteDownloads({ siteDir, repo = ROOT, makensis, requireExe = false }) {
  const version = JSON.parse(readFileSync(join(repo, 'apps', 'manager', 'version.json'), 'utf8')).version
  const resolvedMakensis = resolveMakensis(makensis, repo)
  if (!resolvedMakensis && requireExe) {
    throw new Error('makensis was not found (set MAKENSIS or install NSIS)')
  }
  const sourceHash = computeDownloadsSourceHash(repo, { version, hasExe: Boolean(resolvedMakensis) })
  const cacheRoot = join(repo, 'dist', '.downloads-cache')
  const cacheDir = join(cacheRoot, `${version}-${sourceHash.slice(0, 16)}`)
  const outDir = join(siteDir, 'downloads')
  mkdirSync(outDir, { recursive: true })

  let manifest = verifyCache(cacheDir, sourceHash, version)
  let cacheHit = Boolean(manifest)
  if (!manifest) {
    rmSync(cacheDir, { recursive: true, force: true })
    mkdirSync(cacheDir, { recursive: true })
    const win = packWindows({
      version,
      out: cacheDir,
      requireExe,
      makensis: resolvedMakensis || 'no-makensis-available',
    }, repo)
    const unix = packUnix({ version, out: cacheDir }, repo)
    manifest = {
      version,
      sourceHash,
      builtAt: new Date().toISOString(),
      windowsExe: win.exe ? fileInfo(cacheDir, `cc-haha-skin-Setup-v${version}.exe`) : null,
      windowsZip: fileInfo(cacheDir, `cc-haha-skin-windows-v${version}.zip`),
      unixZip: fileInfo(cacheDir, `cc-haha-skin-unix-v${version}.zip`),
    }
    writeFileSync(join(cacheDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    // Keep cache root tidy (prune stale older hashes).
    if (existsSync(cacheRoot)) {
      for (const name of readdirSync(cacheRoot)) {
        if (join(cacheRoot, name) !== cacheDir) rmSync(join(cacheRoot, name), { recursive: true, force: true })
      }
    }
  }

  for (const name of readdirSync(cacheDir)) {
    const src = join(cacheDir, name)
    if (statSync(src).isFile()) copyFileSync(src, join(outDir, name))
  }
  return { manifest, cacheHit, outDir }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(ROOT, 'dist', 'site')
  const res = syncSiteDownloads({ siteDir: out, repo: ROOT, requireExe: process.argv.includes('--require-exe') })
  const files = [res.manifest.windowsExe?.file, res.manifest.windowsZip?.file, res.manifest.unixZip?.file].filter(Boolean)
  console.log(`downloads → ${res.outDir} (v${res.manifest.version}, ${files.join(', ')}, ${res.cacheHit ? 'cached' : 'rebuilt'})`)
}
