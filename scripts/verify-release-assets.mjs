// Per-artifact completeness and SHA-256 parity verifier for release downloads
// (Setup-v*.exe, windows-v*.zip, unix-v*.zip and all corresponding .sha256 files).
//
// Used by `.github/workflows/windows-installer.yml`, `scripts/sync-downloads.mjs`,
// and offline verification tests. Never uploads or modifies GitHub Releases itself.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const sha256Buf = buf => createHash('sha256').update(buf).digest('hex')

/** All formal installer artifacts (and their .sha256 sidecars) required for a release. */
export function expectedReleaseAssets(version, { requireExe = true, includeManager = false } = {}) {
  const primaries = [
    ...(requireExe ? [`cc-haha-skin-Setup-v${version}.exe`] : []),
    `cc-haha-skin-windows-v${version}.zip`,
    `cc-haha-skin-unix-v${version}.zip`,
    ...(includeManager ? [`cc-haha-skin-manager-v${version}.zip`] : []),
  ]
  const all = []
  for (const name of primaries) {
    all.push({ name, isChecksum: false, target: name })
    all.push({ name: `${name}.sha256`, isChecksum: true, target: name })
  }
  return all
}

export function parseSha256Sidecar(content, expectedFile) {
  const line = String(content).trim().split(/\r?\n/)[0]?.trim() ?? ''
  const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line)
  if (!m) return { ok: false, reason: 'invalid-format' }
  const hash = m[1].toLowerCase()
  const file = m[2].trim()
  if (file !== expectedFile) return { ok: false, reason: 'filename-mismatch', hash, file }
  return { ok: true, hash, file }
}

/** Verify every expected local artifact, its .sha256 sidecar, and optional manifest.json parity. */
export function verifyLocalReleaseDir(dir, version, { requireExe = true, includeManager = false, manifestPath } = {}) {
  const expected = expectedReleaseAssets(version, { requireExe, includeManager })
  const missing = []
  const errors = []
  const localFiles = new Map() // name -> { path, bytes, sha256 }

  for (const item of expected) {
    const filePath = join(dir, item.name)
    if (!existsSync(filePath)) {
      missing.push(item.name)
      continue
    }
    const buf = readFileSync(filePath)
    localFiles.set(item.name, { path: filePath, bytes: buf.length, sha256: sha256Buf(buf) })
  }

  for (const item of expected) {
    if (!item.isChecksum) continue
    const sumEntry = localFiles.get(item.name)
    const targetEntry = localFiles.get(item.target)
    if (!sumEntry || !targetEntry) continue
    const parsed = parseSha256Sidecar(readFileSync(sumEntry.path, 'utf8'), item.target)
    if (!parsed.ok) {
      errors.push({ file: item.name, code: 'bad-sidecar', detail: parsed.reason })
    } else if (parsed.hash !== targetEntry.sha256) {
      errors.push({ file: item.name, code: 'sidecar-hash-mismatch', expected: targetEntry.sha256, actual: parsed.hash })
    }
  }

  const mPath = manifestPath ?? join(dir, 'manifest.json')
  if (existsSync(mPath)) {
    try {
      const m = JSON.parse(readFileSync(mPath, 'utf8'))
      if (m.version !== version) errors.push({ file: 'manifest.json', code: 'version-mismatch', expected: version, actual: m.version })
      const mapping = [
        ...(requireExe ? [['windowsExe', `cc-haha-skin-Setup-v${version}.exe`]] : []),
        ['windowsZip', `cc-haha-skin-windows-v${version}.zip`],
        ['unixZip', `cc-haha-skin-unix-v${version}.zip`],
      ]
      for (const [key, expectedName] of mapping) {
        const entry = m[key]
        const local = localFiles.get(expectedName)
        if (!entry) {
          errors.push({ file: 'manifest.json', code: 'manifest-missing-entry', key })
        } else if (entry.file !== expectedName) {
          errors.push({ file: 'manifest.json', code: 'manifest-filename-mismatch', key, expected: expectedName, actual: entry.file })
        } else if (local && (entry.sha256 !== local.sha256 || entry.bytes !== local.bytes)) {
          errors.push({ file: 'manifest.json', code: 'manifest-hash-mismatch', key, expected: local.sha256, actual: entry.sha256 })
        }
      }
    } catch (e) {
      errors.push({ file: 'manifest.json', code: 'manifest-invalid-json', detail: e instanceof Error ? e.message : String(e) })
    }
  }

  return {
    ok: missing.length === 0 && errors.length === 0,
    expected: expected.map(e => e.name),
    missing,
    errors,
    files: Object.fromEntries([...localFiles].map(([k, v]) => [k, { bytes: v.bytes, sha256: v.sha256 }])),
  }
}

function normalizeRemoteDigest(raw) {
  if (typeof raw !== 'string') return null
  const m = /^(?:sha256:)?([a-f0-9]{64})$/i.exec(raw.trim())
  return m ? m[1].toLowerCase() : null
}

/**
 * Reconcile local formal artifacts against a GitHub Release's asset list (`gh release view --json assets`).
 * Clearly separates:
 * - `local-invalid`: local build directory itself is missing files or has broken checksums
 * - `hash-mismatch`: one or more remote assets share a filename with a different SHA-256 (or missing digest / different size)
 * - `missing`: all existing remote assets match local hashes, and `missing` lists the exact remaining files to upload
 * - `complete-match`: every required formal asset is present on the Release with matching SHA-256
 */
export function reconcileReleaseAssets({ dir, version, remoteAssets, requireExe = true, includeManager = false, manifestPath }) {
  const local = verifyLocalReleaseDir(dir, version, { requireExe, includeManager, manifestPath })
  if (!local.ok) {
    return { status: 'local-invalid', local, missing: local.missing, mismatches: [], matched: [] }
  }
  const remoteByName = new Map()
  for (const a of remoteAssets ?? []) {
    if (a && typeof a.name === 'string') remoteByName.set(a.name, a)
  }
  const missing = []
  const mismatches = []
  const matched = []
  for (const name of local.expected) {
    const loc = local.files[name]
    const rem = remoteByName.get(name)
    if (!rem) {
      missing.push(name)
      continue
    }
    const remHash = normalizeRemoteDigest(rem.digest ?? rem.sha256)
    const sizeMismatch = typeof rem.size === 'number' && rem.size !== loc.bytes
    if (!remHash || remHash !== loc.sha256 || sizeMismatch) {
      mismatches.push({
        name,
        localSha256: loc.sha256,
        remoteSha256: remHash,
        localBytes: loc.bytes,
        remoteBytes: typeof rem.size === 'number' ? rem.size : null,
      })
      continue
    }
    matched.push(name)
  }
  if (mismatches.length > 0) {
    return { status: 'hash-mismatch', local, missing, mismatches, matched }
  }
  if (missing.length > 0) {
    return { status: 'missing', local, missing, mismatches: [], matched }
  }
  return { status: 'complete-match', local, missing: [], mismatches: [], matched }
}

/**
 * Verify remote GitHub Release assets directly (without requiring a local cross-OS rebuild).
 * When all expected binaries and .sha256 sidecars already exist on the Release and every remote
 * .sha256 sidecar matches the remote binary's GitHub-reported SHA-256 digest, returns
 * `status: 'complete-verified'` so CI skips redundant cross-OS rebuilds instead of failing on
 * Windows-vs-Linux NSIS binary differences.
 */
export function verifyRemoteReleaseAssets({ version, remoteAssets, remoteSidecars = {}, requireExe = true, includeManager = false }) {
  const expected = expectedReleaseAssets(version, { requireExe, includeManager })
  const remoteByName = new Map()
  for (const a of remoteAssets ?? []) {
    if (a && typeof a.name === 'string') remoteByName.set(a.name, a)
  }
  const missing = []
  const mismatches = []
  const verified = []

  for (const item of expected) {
    if (!remoteByName.has(item.name)) missing.push(item.name)
  }
  if (missing.length > 0) {
    return { status: 'missing', expected: expected.map(e => e.name), missing, mismatches, verified }
  }

  for (const item of expected) {
    if (!item.isChecksum) continue
    const targetAsset = remoteByName.get(item.target)
    const remoteDigest = normalizeRemoteDigest(targetAsset?.digest ?? targetAsset?.sha256)
    const sidecarText = remoteSidecars[item.name]
    if (typeof sidecarText !== 'string') {
      mismatches.push({ name: item.name, reason: 'missing-sidecar-content', target: item.target })
      continue
    }
    const parsed = parseSha256Sidecar(sidecarText, item.target)
    if (!parsed.ok) {
      mismatches.push({ name: item.name, reason: parsed.reason, target: item.target })
      continue
    }
    if (!remoteDigest || parsed.hash !== remoteDigest) {
      mismatches.push({ name: item.name, reason: 'sidecar-remote-digest-mismatch', target: item.target, sidecarSha256: parsed.hash, remoteSha256: remoteDigest })
      continue
    }
    verified.push(item.target, item.name)
  }

  if (mismatches.length > 0) {
    return { status: 'remote-mismatch', expected: expected.map(e => e.name), missing: [], mismatches, verified }
  }
  return { status: 'complete-verified', expected: expected.map(e => e.name), missing: [], mismatches: [], verified }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let version = '', dir = '', releaseJson = '', sidecarsDir = '', verifyRemoteOnly = false, requireExe = true, includeManager = false
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i]
    if (a === '--version') version = process.argv[++i] ?? ''
    else if (a === '--dir') dir = resolve(process.argv[++i] ?? '')
    else if (a === '--release-json') releaseJson = resolve(process.argv[++i] ?? '')
    else if (a === '--sidecars-dir') sidecarsDir = resolve(process.argv[++i] ?? '')
    else if (a === '--verify-remote-only') verifyRemoteOnly = true
    else if (a === '--no-require-exe') requireExe = false
    else if (a === '--include-manager') includeManager = true
  }
  if (verifyRemoteOnly) {
    if (!version || !releaseJson) {
      console.error('Usage: node scripts/verify-release-assets.mjs --version <v> --verify-remote-only --release-json <file> [--sidecars-dir <dir>]')
      process.exit(2)
    }
    const parsed = JSON.parse(readFileSync(releaseJson, 'utf8'))
    const remoteAssets = Array.isArray(parsed) ? parsed : (parsed.assets ?? [])
    const remoteSidecars = {}
    if (sidecarsDir && existsSync(sidecarsDir)) {
      for (const item of expectedReleaseAssets(version, { requireExe, includeManager })) {
        if (!item.isChecksum) continue
        const p = join(sidecarsDir, item.name)
        if (existsSync(p)) remoteSidecars[item.name] = readFileSync(p, 'utf8')
      }
    }
    const report = verifyRemoteReleaseAssets({ version, remoteAssets, remoteSidecars, requireExe, includeManager })
    console.log(JSON.stringify(report, null, 2))
    if (report.status === 'complete-verified') process.exit(0)
    if (report.status === 'missing') process.exit(10)
    process.exit(1)
  }
  if (!version || !dir) {
    console.error('Usage: node scripts/verify-release-assets.mjs --version <v> --dir <dir> [--release-json <file>]')
    process.exit(2)
  }
  if (!releaseJson) {
    const local = verifyLocalReleaseDir(dir, version, { requireExe, includeManager })
    console.log(JSON.stringify(local, null, 2))
    process.exit(local.ok ? 0 : 1)
  }
  const parsed = JSON.parse(readFileSync(releaseJson, 'utf8'))
  const remoteAssets = Array.isArray(parsed) ? parsed : (parsed.assets ?? [])
  const report = reconcileReleaseAssets({ dir, version, remoteAssets, requireExe, includeManager })
  console.log(JSON.stringify(report, null, 2))
  if (report.status === 'complete-match') process.exit(0)
  if (report.status === 'missing') process.exit(10) // distinct exit code so workflow uploads ONLY missing files
  process.exit(1) // local-invalid or hash-mismatch: fail closed!
}
