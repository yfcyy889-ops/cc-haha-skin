import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { createManagerUpdate, readManagerUpdate } from '../src/update-package.ts'
import { materializeBundledLicenses } from '../src/bundled-licenses.ts'
import { Updater } from '../src/updates.ts'
import { readZip } from '../../../packages/engine/src/pack.ts'
// @ts-ignore plain JS script
import { makeManagerPackage } from '../../../scripts/pack-manager.mjs'

const feature = await import('../src/update-install.ts').catch(() => null)
const temps: string[] = []
afterEach(() => { for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true }) })
const text = (s: string) => new TextEncoder().encode(s)
function pack(version = '1.0.1') {
  const names = ['apps/manager/src/main.ts', 'apps/manager/src/run.ts', 'apps/manager/src/updates.ts', 'apps/manager/src/update-install.ts', 'apps/manager/src/update-package.ts', 'packages/engine/src/index.ts', 'apps/web/data/official.json', 'themes/ink/theme.json']
  return createManagerUpdate(names.map(path => ({ path, data: text('{}') })), { version })
}
function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'manager-update-')); temps.push(home)
  const app = join(home, 'app'); mkdirSync(join(app, 'apps/manager'), { recursive: true })
  writeFileSync(join(app, 'apps/manager/version.json'), JSON.stringify({ version: '1.0.0', updateProtocol: 1 }))
  writeFileSync(join(app, 'old.txt'), 'old program')
  mkdirSync(join(home, 'themes')); writeFileSync(join(home, 'themes/personal.zip'), 'my theme')
  writeFileSync(join(home, 'settings.json'), '{"current":"mine"}')
  return { home, app }
}

describe('updates at the next manager start', () => {
  it('stages without changing the program, installs on start, and preserves personal data', async () => {
    assert.ok(feature, 'startup update transactions are implemented')
    const { home, app } = fixture()
    await feature.stageUpdate(home, pack(), '1.0.0')
    assert.equal(readFileSync(join(app, 'old.txt'), 'utf8'), 'old program')
    assert.equal(await feature.applyPendingUpdate(home), 'applied')
    assert.equal(JSON.parse(readFileSync(join(app, 'apps/manager/version.json'), 'utf8')).version, '1.0.1')
    assert.equal(readFileSync(join(home, 'app.previous/old.txt'), 'utf8'), 'old program')
    assert.equal(readFileSync(join(home, 'themes/personal.zip'), 'utf8'), 'my theme')
    assert.equal(readFileSync(join(home, 'settings.json'), 'utf8'), '{"current":"mine"}')
    assert.equal(await feature.applyPendingUpdate(home), 'none')
  })

  it('does not replace a running manager', async () => {
    assert.ok(feature, 'startup update transactions are implemented')
    const { home, app } = fixture(); await feature.stageUpdate(home, pack(), '1.0.0')
    writeFileSync(join(home, 'manager.pid'), String(process.pid))
    assert.equal(await feature.applyPendingUpdate(home), 'busy')
    assert.ok(existsSync(join(app, 'old.txt')))
  })

  it('rechecks the saved archive and keeps the old program if it changed', async () => {
    assert.ok(feature, 'startup update transactions are implemented')
    const { home, app } = fixture(); await feature.stageUpdate(home, pack(), '1.0.0')
    writeFileSync(join(home, 'updates/pending.zip'), 'damaged')
    await assert.rejects(feature.applyPendingUpdate(home), /checksum/)
    assert.ok(existsSync(join(app, 'old.txt')))
  })

  it('restores the old app if the final replacement fails', async () => {
    assert.ok(feature, 'startup update transactions are implemented')
    const { home, app } = fixture(); await feature.stageUpdate(home, pack(), '1.0.0')
    let calls = 0
    await assert.rejects(feature.applyPendingUpdate(home, { rename: (a, b) => {
      calls++
      if (calls === 2) throw new Error('simulated locked directory')
      renameSync(a, b)
    } }), /locked/)
    assert.equal(readFileSync(join(app, 'old.txt'), 'utf8'), 'old program')
    assert.equal(readFileSync(join(home, 'themes/personal.zip'), 'utf8'), 'my theme')
  })

  it('refuses a downgrade and reports a failed startup rollback', async () => {
    assert.ok(feature, 'startup update transactions are implemented')
    const { home, app } = fixture()
    await assert.rejects(feature.stageUpdate(home, pack('0.9.0'), '1.0.0'), /newer/)
    await feature.stageUpdate(home, pack(), '1.0.0'); await feature.applyPendingUpdate(home)
    feature.restorePreviousUpdate(home)
    assert.equal(readFileSync(join(app, 'old.txt'), 'utf8'), 'old program')
    assert.equal(JSON.parse(readFileSync(join(home, 'updates/result.json'), 'utf8')).status, 'rolled-back')
  })

  it('Item 10 & 14: upgrades an old v0.1.6 Windows install via in-app update, detects old launcher, and preserves all 5 personal theme LICENSE.txt files under both legacy v0.1.6 and new readers', async () => {
    assert.ok(feature)
    const repoRoot = resolve(import.meta.dirname, '..', '..', '..')
    const personalThemes = ['claudette', 'whitedragon', 'whale', 'hakimi', 'deskcats']
    const outDir = mkdtempSync(join(tmpdir(), 'mgr-pack-v017-')); temps.push(outDir)

    // 1. Build transition compat update package (default for v0.1.7) and verify v0.1.6 legacy allowlist accepts every file!
    const compatPkg = makeManagerPackage({ version: '0.1.7', out: outDir, licenseMode: 'compat' }, repoRoot)
    const compatBytes = new Uint8Array(readFileSync(compatPkg.file))
    const compatEntries = await readZip(compatBytes, { maxArchiveBytes: 32 * 1024 * 1024, maxEntries: 512, maxEntryBytes: 16 * 1024 * 1024, maxTotalBytes: 48 * 1024 * 1024 })
    const legacyV016Allow = (p: string) =>
      p === 'manager-update.json' || p === 'apps/manager/version.json' || p === 'apps/web/data/official.json'
      || /^(apps\/manager|packages\/engine)\/src\/[a-z0-9][a-z0-9-]*\.(ts|js)$/.test(p)
      || /^themes\/[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*\.(json|webp|png|jpg|jpeg)$/.test(p)
    for (const p of compatEntries.keys()) {
      assert.equal(legacyV016Allow(p), true, `v0.1.6 legacy reader must accept compat update entry: ${p}`)
    }
    assert.ok(compatEntries.has('apps/manager/src/theme-licenses.js'))

    // 2. Simulate OLD v0.1.6 Windows install home (with old cc-haha-skin.exe + start.ts + v0.1.6 app/) + in-app update!
    const home = mkdtempSync(join(tmpdir(), 'old-win-install-')); temps.push(home)
    const appDir = join(home, 'app')
    mkdirSync(join(appDir, 'apps/manager'), { recursive: true })
    writeFileSync(join(appDir, 'apps/manager/version.json'), JSON.stringify({ version: '0.1.6', updateProtocol: 1 }))
    writeFileSync(join(home, 'start.ts'), '// bootstrap')
    writeFileSync(join(home, 'cc-haha-skin.exe'), 'old-launcher-binary-without-proxy-v2-cap')

    await feature.stageUpdate(home, compatBytes, '0.1.6')
    assert.equal(await feature.applyPendingUpdate(home), 'applied')
    assert.equal(JSON.parse(readFileSync(join(appDir, 'apps/manager/version.json'), 'utf8')).version, '0.1.7')

    // All 5 personal themes MUST have intact LICENSE.txt in the active app/ directory matching repo bytes!
    for (const slug of personalThemes) {
      const activeLic = join(appDir, 'themes', slug, 'LICENSE.txt')
      assert.equal(existsSync(activeLic), true, `active app/ must contain themes/${slug}/LICENSE.txt`)
      assert.equal(readFileSync(activeLic, 'utf8'), readFileSync(join(repoRoot, 'themes', slug, 'LICENSE.txt'), 'utf8'))
    }

    // Also simulate OLD v0.1.6 update-install.ts (which did NOT call materializeBundledLicenses during apply),
    // then v0.1.7 main.ts calling materializeBundledLicenses(appDir) on first startup!
    for (const slug of personalThemes) rmSync(join(appDir, 'themes', slug, 'LICENSE.txt'))
    const restored = await materializeBundledLicenses(appDir)
    assert.ok(restored.length >= 5)
    for (const slug of personalThemes) {
      assert.equal(readFileSync(join(appDir, 'themes', slug, 'LICENSE.txt'), 'utf8'), readFileSync(join(repoRoot, 'themes', slug, 'LICENSE.txt'), 'utf8'))
    }

    // Item 10: Old launcher (no CC_HAHA_SKIN_LAUNCHER_CAP) triggers accurate full-installer upgrade hint;
    // new launcher (CC_HAHA_SKIN_LAUNCHER_CAP=proxy-v2) clears it!
    const oldLauncherUpdater = new Updater({
      root: appDir, dataDir: home, platform: 'win32', env: {},
      source: { latest: async () => null, download: async () => compatBytes },
    })
    assert.equal(oldLauncherUpdater.view().launcherOutdated, true, 'old Windows launcher after in-app update must be detected')
    assert.equal(oldLauncherUpdater.view().launcherCap, null)

    const newLauncherUpdater = new Updater({
      root: appDir, dataDir: home, platform: 'win32', env: { CC_HAHA_SKIN_LAUNCHER_CAP: 'proxy-v2' },
      source: { latest: async () => null, download: async () => compatBytes },
    })
    assert.equal(newLauncherUpdater.view().launcherOutdated, false)
    assert.equal(newLauncherUpdater.view().launcherCap, 'proxy-v2')

    // 3. Verify direct-license mode (v0.1.8+ after v0.1.7 rollout) packs and extracts raw themes/<id>/LICENSE.txt directly.
    const directPkg = makeManagerPackage({ version: '0.1.8', out: outDir, licenseMode: 'direct' }, repoRoot)
    const directBytes = new Uint8Array(readFileSync(directPkg.file))
    const directParsed = await readManagerUpdate(directBytes)
    for (const slug of personalThemes) {
      assert.ok(directParsed.files.has(`themes/${slug}/LICENSE.txt`), `direct package includes themes/${slug}/LICENSE.txt`)
    }
    await feature.stageUpdate(home, directBytes, '0.1.7')
    assert.equal(await feature.applyPendingUpdate(home), 'applied')
    for (const slug of personalThemes) {
      assert.equal(readFileSync(join(appDir, 'themes', slug, 'LICENSE.txt'), 'utf8'), readFileSync(join(repoRoot, 'themes', slug, 'LICENSE.txt'), 'utf8'))
    }
  })
})
