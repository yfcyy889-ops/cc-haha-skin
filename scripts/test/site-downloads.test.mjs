// Verify that desktop installer binaries, icons, and dist/site/downloads/manifest.json
// stay strictly synchronized with apps/manager/version.json and the current repository sources.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { computeDownloadsSourceHash, resolveMakensis, syncSiteDownloads } from '../sync-downloads.mjs'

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
      const { manifest, outDir } = syncSiteDownloads({ siteDir: tmpSite, repo: ROOT })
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
})
