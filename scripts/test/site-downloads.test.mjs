// Verify that desktop installer binaries, icons, and dist/site/downloads/manifest.json
// stay strictly synchronized with apps/manager/version.json and the current repository sources.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { computeDownloadsSourceHash, resolveMakensis, syncSiteDownloads } from '../sync-downloads.mjs'
import { expectedReleaseAssets, reconcileReleaseAssets, verifyLocalReleaseDir, verifyRemoteReleaseAssets } from '../verify-release-assets.mjs'

const ROOT = join(import.meta.dirname, '..', '..')
const sha256 = buf => createHash('sha256').update(buf).digest('hex')

describe('web-bundled desktop installers and multi-platform icons', () => {
  it('ships matching high-res icons for Windows installer, installed launcher, Unix desktop entry and web card', () => {
    const installerIco = readFileSync(join(ROOT, 'apps', 'manager', 'windows', 'installer', 'icon.ico'))
    const runtimeIco = readFileSync(join(ROOT, 'apps', 'manager', 'windows', 'cc-haha-skin.ico'))
    const unixPng = readFileSync(join(ROOT, 'apps', 'manager', 'unix', 'cc-haha-skin.png'))
    const webPng = readFileSync(join(ROOT, 'apps', 'web', 'assets', 'installer-icon.png'))

    // ICO header: reserved=0, type=1 (icon), count >= 6 resolutions
    assert.equal(installerIco.readUInt16LE(0), 0)
    assert.equal(installerIco.readUInt16LE(2), 1)
    assert.ok(installerIco.readUInt16LE(4) >= 6, 'multi-resolution .ico')
    assert.deepEqual(runtimeIco, installerIco, 'runtime shortcut icon stays synced with installer icon')

    // PNG signature check (89 50 4E 47) & parity
    assert.deepEqual([...unixPng.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
    assert.deepEqual(webPng, unixPng, 'web download card icon matches unix desktop icon')
  })

  it('syncs verified installer bundles and manifest.json matching apps/manager/version.json', () => {
    const version = JSON.parse(readFileSync(join(ROOT, 'apps', 'manager', 'version.json'), 'utf8')).version
    const tmpSite = mkdtempSync(join(tmpdir(), 'site-dl-'))
    try {
      const cacheRoot = join(tmpSite, '.cache')
      const previous = join(cacheRoot, 'previous')
      mkdirSync(previous, { recursive: true })
      const options = { siteDir: tmpSite, repo: ROOT, cacheRoot }
      const { manifest, outDir } = syncSiteDownloads(options)
      assert.ok(existsSync(previous), 'another build may still use an older cache entry')
      const entry = join(cacheRoot, `${version}-${manifest.sourceHash.slice(0, 16)}`)
      writeFileSync(join(entry, 'build-notes.txt'), 'local build note')
      assert.equal(syncSiteDownloads(options).cacheHit, true)
      assert.equal(existsSync(join(outDir, 'build-notes.txt')), false)
      assert.equal(manifest.version, version)
      if (resolveMakensis(undefined, ROOT)) {
        assert.ok(manifest.windowsExe, 'Setup .exe must be synced into dist/site/downloads/ when makensis is available')
      }
      const onDisk = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'))
      assert.deepEqual(onDisk, manifest)
      const expectedHash = computeDownloadsSourceHash(ROOT, { version, hasExe: Boolean(manifest.windowsExe) })
      assert.equal(manifest.sourceHash, expectedHash)

      for (const key of ['windowsZip', 'unixZip', ...(manifest.windowsExe ? ['windowsExe'] : [])]) {
        const entry = manifest[key]
        assert.ok(entry, `${key} present in manifest`)
        const filePath = join(outDir, entry.file)
        const sumPath = join(outDir, `${entry.file}.sha256`)
        assert.ok(existsSync(filePath), `${entry.file} exists`)
        assert.ok(existsSync(sumPath), `${entry.file}.sha256 exists`)
        const bytes = readFileSync(filePath)
        assert.equal(bytes.length, entry.bytes)
        assert.equal(sha256(bytes), entry.sha256)
        assert.ok(readFileSync(sumPath, 'utf8').startsWith(`${entry.sha256}  ${entry.file}`))
      }
    } finally {
      rmSync(tmpSite, { recursive: true, force: true })
    }
  })

  it('Item 13: verifies all 6 release artifacts individually, distinguishes missing assets from hash mismatches, and syncs site from the same formal build dir', () => {
    const version = JSON.parse(readFileSync(join(ROOT, 'apps', 'manager', 'version.json'), 'utf8')).version
    const tmp = mkdtempSync(join(tmpdir(), 'rel-verify-'))
    try {
      const releaseDir = join(tmp, 'release-downloads')
      mkdirSync(releaseDir, { recursive: true })
      const primaries = [
        [`cc-haha-skin-Setup-v${version}.exe`, Buffer.from('MZ-fake-setup-exe-v' + version)],
        [`cc-haha-skin-windows-v${version}.zip`, Buffer.from('PK-fake-win-zip-v' + version)],
        [`cc-haha-skin-unix-v${version}.zip`, Buffer.from('PK-fake-unix-zip-v' + version)],
      ]
      for (const [name, data] of primaries) {
        writeFileSync(join(releaseDir, name), data)
        writeFileSync(join(releaseDir, `${name}.sha256`), `${sha256(data)}  ${name}\n`)
      }

      // 1. Complete local dir passes verification.
      const localOk = verifyLocalReleaseDir(releaseDir, version, { requireExe: true })
      assert.equal(localOk.ok, true)
      assert.equal(localOk.expected.length, 6)

      // 2. Website consumes the exact same formal artifacts from prebuiltDir with identical hashes!
      const siteDir = join(tmp, 'site')
      const synced = syncSiteDownloads({ siteDir, repo: ROOT, requireExe: true, prebuiltDir: releaseDir })
      assert.equal(synced.fromPrebuilt, true)
      assert.equal(synced.manifest.windowsExe.sha256, localOk.files[`cc-haha-skin-Setup-v${version}.exe`].sha256)
      assert.equal(synced.manifest.windowsZip.sha256, localOk.files[`cc-haha-skin-windows-v${version}.zip`].sha256)
      assert.equal(synced.manifest.unixZip.sha256, localOk.files[`cc-haha-skin-unix-v${version}.zip`].sha256)

      // 3. Reconcile against mock Release with ONLY Setup.exe -> MUST report 'missing' with all 5 missing files (never treats single EXE as complete!).
      const exeName = `cc-haha-skin-Setup-v${version}.exe`
      const onlyExe = reconcileReleaseAssets({
        dir: releaseDir,
        version,
        remoteAssets: [{ name: exeName, size: localOk.files[exeName].bytes, digest: `sha256:${localOk.files[exeName].sha256}` }],
      })
      assert.equal(onlyExe.status, 'missing')
      assert.equal(onlyExe.matched.length, 1)
      assert.equal(onlyExe.missing.length, 5)
      assert.equal(onlyExe.mismatches.length, 0)

      // 4. Reconcile against mock Release with all 6 matching -> 'complete-match'.
      const allRemote = expectedReleaseAssets(version, { requireExe: true }).map(item => ({
        name: item.name,
        size: localOk.files[item.name].bytes,
        digest: `sha256:${localOk.files[item.name].sha256}`,
      }))
      const complete = reconcileReleaseAssets({ dir: releaseDir, version, remoteAssets: allRemote })
      assert.equal(complete.status, 'complete-match')
      assert.equal(complete.matched.length, 6)

      // 5. Reconcile against mock Release with same filename but different SHA-256 -> 'hash-mismatch' (clearly distinct from missing!).
      const tamperedRemote = allRemote.map(a =>
        a.name === `cc-haha-skin-windows-v${version}.zip` ? { ...a, digest: 'sha256:' + '0'.repeat(64) } : a,
      )
      const conflict = reconcileReleaseAssets({ dir: releaseDir, version, remoteAssets: tamperedRemote })
      assert.equal(conflict.status, 'hash-mismatch')
      assert.equal(conflict.mismatches.length, 1)
      assert.equal(conflict.mismatches[0].name, `cc-haha-skin-windows-v${version}.zip`)
      assert.equal(conflict.missing.length, 0)

      // 6. Corrupted local .sha256 sidecar is rejected.
      writeFileSync(join(releaseDir, `${exeName}.sha256`), `${'f'.repeat(64)}  ${exeName}\n`)
      const badSidecar = verifyLocalReleaseDir(releaseDir, version, { requireExe: true })
      assert.equal(badSidecar.ok, false)
      assert.equal(badSidecar.errors[0].code, 'sidecar-hash-mismatch')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('v0.1.8 P1: verifyRemoteReleaseAssets passes complete self-consistent remote releases without cross-OS rebuild and rejects tampered sidecars', () => {
    const version = JSON.parse(readFileSync(join(ROOT, 'apps', 'manager', 'version.json'), 'utf8')).version
    const hashes = {
      [`cc-haha-skin-Setup-v${version}.exe`]: 'a'.repeat(64),
      [`cc-haha-skin-windows-v${version}.zip`]: 'b'.repeat(64),
      [`cc-haha-skin-unix-v${version}.zip`]: 'c'.repeat(64),
    }
    const remoteAssets = expectedReleaseAssets(version, { requireExe: true }).map(item => ({
      name: item.name,
      digest: item.isChecksum ? `sha256:${'d'.repeat(64)}` : `sha256:${hashes[item.name]}`,
    }))
    const remoteSidecars = Object.fromEntries(
      Object.entries(hashes).map(([name, h]) => [`${name}.sha256`, `${h}  ${name}\n`]),
    )

    // 1. All 6 remote assets exist and all 3 sidecars match remote binary digests -> skip cross-OS rebuild cleanly!
    const ok = verifyRemoteReleaseAssets({ version, remoteAssets, remoteSidecars, requireExe: true })
    assert.equal(ok.status, 'complete-verified')
    assert.equal(ok.verified.length, 6)

    // 2. Missing even 1 file -> reports 'missing' so CI builds and uploads only missing files.
    const miss = verifyRemoteReleaseAssets({ version, remoteAssets: remoteAssets.slice(0, 5), remoteSidecars, requireExe: true })
    assert.equal(miss.status, 'missing')
    assert.equal(miss.missing.length, 1)

    // 3. Remote sidecar hash disagrees with remote binary digest -> fails closed as 'remote-mismatch'.
    const bad = verifyRemoteReleaseAssets({
      version,
      remoteAssets,
      remoteSidecars: { ...remoteSidecars, [`cc-haha-skin-Setup-v${version}.exe.sha256`]: `${'f'.repeat(64)}  cc-haha-skin-Setup-v${version}.exe\n` },
      requireExe: true,
    })
    assert.equal(bad.status, 'remote-mismatch')
    assert.equal(bad.mismatches.length, 1)
    assert.equal(bad.mismatches[0].reason, 'sidecar-remote-digest-mismatch')
  })
})
