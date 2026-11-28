import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { createManagerUpdate, readManagerUpdate } from '../src/update-package.ts'
import { materializeBundledLicenses } from '../src/bundled-licenses.ts'
import { restoreBundledMcpIfMissing } from '../src/main.ts'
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

    // 1. Build transition compat update package (default includeMcp: false for v0.1.6-v0.1.10 reader compatibility) and verify v0.1.6 legacy allowlist accepts every file!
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

    // 3. Verify direct-license + opt-in MCP mode packs and extracts raw themes/<id>/LICENSE.txt and apps/mcp/* directly.
    const directPkg = makeManagerPackage({ version: '0.1.8', out: outDir, licenseMode: 'direct', includeMcp: true }, repoRoot)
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
    assert.equal(existsSync(join(appDir, 'apps', 'mcp', 'src', 'cli.ts')), true, 'direct package updates apps/mcp/src/cli.ts')
    assert.equal(existsSync(join(appDir, 'apps', 'mcp', 'README.md')), true, 'direct package updates apps/mcp/README.md')
  })

  it('M3: preserves existing apps/mcp when applying an older MCP-less package, and updates apps/mcp when bundled', async () => {
    assert.ok(feature)
    const { home, app } = fixture()
    mkdirSync(join(app, 'apps', 'mcp', 'src'), { recursive: true })
    writeFileSync(join(app, 'apps', 'mcp', 'src', 'cli.ts'), '// existing local mcp v1\n')
    writeFileSync(join(app, 'apps', 'mcp', 'README.md'), '# Existing MCP\n')

    // 1. Apply an older package without apps/mcp -> existing apps/mcp must be preserved!
    await feature.stageUpdate(home, pack('1.0.1'), '1.0.0')
    assert.equal(await feature.applyPendingUpdate(home), 'applied')
    assert.equal(readFileSync(join(app, 'apps', 'mcp', 'src', 'cli.ts'), 'utf8'), '// existing local mcp v1\n')
    assert.equal(readFileSync(join(app, 'apps', 'mcp', 'README.md'), 'utf8'), '# Existing MCP\n')

    // 2. Apply a newer package WITH apps/mcp -> apps/mcp must be updated!
    const names = ['apps/manager/src/main.ts', 'apps/manager/src/run.ts', 'apps/manager/src/updates.ts', 'apps/manager/src/update-install.ts', 'apps/manager/src/update-package.ts', 'packages/engine/src/index.ts', 'apps/web/data/official.json', 'themes/ink/theme.json']
    const withMcp = createManagerUpdate([
      ...names.map(path => ({ path, data: text('{}') })),
      { path: 'apps/mcp/src/cli.ts', data: text('// updated local mcp v2\n') },
      { path: 'apps/mcp/README.md', data: text('# Updated MCP\n') },
    ], { version: '1.0.2' })
    await feature.stageUpdate(home, withMcp, '1.0.1')
    assert.equal(await feature.applyPendingUpdate(home), 'applied')
    assert.equal(readFileSync(join(app, 'apps', 'mcp', 'src', 'cli.ts'), 'utf8'), '// updated local mcp v2\n')
    assert.equal(readFileSync(join(app, 'apps', 'mcp', 'README.md'), 'utf8'), '# Updated MCP\n')
  })

  it('M4: uses atomic JSON install.lock with young-file grace window, PID-reuse detection, and rollback locking', async () => {
    assert.ok(feature)
    const { home } = fixture()
    const updates = join(home, 'updates')
    mkdirSync(updates, { recursive: true })

    // 1. Young 0-byte mid-write lock must NOT be unlinked!
    writeFileSync(join(updates, 'install.lock'), '')
    const blocked = feature.acquireInstallLock(updates, { pid: 1001, now: () => Date.now() })
    assert.equal(blocked.ours, false, 'young 0-byte lock must not be unlinked mid-write')
    assert.equal(existsSync(join(updates, 'install.lock')), true)
    assert.equal(feature.isInstallLockActive(updates), true)

    // Once past grace window, stale 0-byte lock is reclaimed cleanly.
    const reclaimed = feature.acquireInstallLock(updates, {
      pid: 1001, execPath: '/bin/cc-haha', argv1: '/home/start.ts',
      now: () => Date.now() + 5_000, processStartTimeMs: Date.now(),
      inspectProcess: () => ({ alive: true, execPath: '/bin/cc-haha', commandLine: '/bin/cc-haha /home/start.ts', startTimeMs: Date.now() }),
    })
    assert.equal(reclaimed.ours, true)

    // 2. Active lock prevents restorePreviousUpdate() from racing.
    assert.throws(() => feature.restorePreviousUpdate(home, {
      lock: {
        pid: 2002, now: () => Date.now() + 6_000,
        inspectProcess: () => ({ alive: true, execPath: '/bin/cc-haha', commandLine: '/bin/cc-haha /home/start.ts', startTimeMs: Date.now() }),
      },
    }), /being installed/i)

    // 3. PID reuse: alive PID with unrelated executable/startTime is reclaimed as stale.
    const afterReuse = feature.acquireInstallLock(updates, {
      pid: 3003, execPath: '/bin/cc-haha', argv1: '/home/start.ts',
      now: () => Date.now() + 60_000, processStartTimeMs: Date.now() + 60_000,
      inspectProcess: () => ({ alive: true, execPath: '/usr/bin/notepad', commandLine: 'notepad.exe', startTimeMs: Date.now() + 50_000 }),
    })
    assert.equal(afterReuse.ours, true, 'reused PID must be reclaimed as stale')
    // Old owner release must not delete new owner lock.
    reclaimed.release()
    assert.equal(existsSync(join(updates, 'install.lock')), true)
    afterReuse.release()
    assert.equal(existsSync(join(updates, 'install.lock')), false)
  })

  it('M4: bootstrap rolls back only on real startup failure (exit 1 within grace window), never on signal or long-running sessions', async () => {
    assert.ok(feature)
    // Unit-check all rollback policy boundaries.
    assert.equal(feature.shouldRollbackAfterExit({ applied: true, code: 1, signal: null, elapsedMs: 500 }), true)
    assert.equal(feature.shouldRollbackAfterExit({ applied: true, code: 1, signal: null, elapsedMs: 15_000 }), false, 'long-running session must not roll back')
    assert.equal(feature.shouldRollbackAfterExit({ applied: true, code: null, signal: 'SIGTERM', elapsedMs: 100 }), false, 'signal termination must not roll back')
    assert.equal(feature.shouldRollbackAfterExit({ applied: true, code: null, signal: null, elapsedMs: 100 }), false, 'null exit code must not roll back')
    assert.equal(feature.shouldRollbackAfterExit({ applied: true, code: 0, signal: null, elapsedMs: 100 }), false)
    assert.equal(feature.shouldRollbackAfterExit({ applied: true, code: 3, signal: null, elapsedMs: 100 }), false)
    assert.equal(feature.shouldRollbackAfterExit({ applied: false, code: 1, signal: null, elapsedMs: 100 }), false)

    const repoRoot = resolve(import.meta.dirname, '..', '..', '..')
    const makeBootstrapHome = (runScript: string) => {
      const home = mkdtempSync(join(tmpdir(), 'boot-test-')); temps.push(home)
      const appDir = join(home, 'app')
      mkdirSync(join(appDir, 'apps/manager/src'), { recursive: true })
      mkdirSync(join(appDir, 'packages/engine/src'), { recursive: true })
      mkdirSync(join(appDir, 'apps/web/data'), { recursive: true })
      mkdirSync(join(appDir, 'themes/ink'), { recursive: true })
      cpSync(join(repoRoot, 'apps/manager/windows/bootstrap.ts'), join(home, 'start.ts'))
      for (const f of ['update-install.ts', 'update-package.ts', 'bundled-licenses.ts']) {
        cpSync(join(repoRoot, 'apps/manager/src', f), join(appDir, 'apps/manager/src', f))
      }
      cpSync(join(repoRoot, 'packages/engine/src/pack.ts'), join(appDir, 'packages/engine/src/pack.ts'))
      writeFileSync(join(appDir, 'apps/manager/version.json'), JSON.stringify({ version: '1.0.0', updateProtocol: 1 }))
      writeFileSync(join(appDir, 'old-marker.txt'), 'v1.0.0')

      const names = ['apps/manager/src/main.ts', 'apps/manager/src/updates.ts', 'apps/manager/src/update-install.ts', 'apps/manager/src/update-package.ts', 'packages/engine/src/index.ts', 'apps/web/data/official.json', 'themes/ink/theme.json']
      const bytes = createManagerUpdate([
        ...names.map(p => ({ path: p, data: text('{}') })),
        { path: 'apps/manager/src/run.ts', data: text(runScript) },
      ], { version: '1.0.1' })
      return { home, appDir, bytes }
    }

    // 1. Immediate exit(1) startup failure -> must roll back to 1.0.0.
    const crash = makeBootstrapHome('process.exit(1)\n')
    await feature.stageUpdate(crash.home, crash.bytes, '1.0.0')
    const crashCode = await new Promise<number | null>(res => {
      const c = spawn(process.execPath, [join(crash.home, 'start.ts')], { stdio: 'ignore', windowsHide: true })
      c.once('exit', code => res(code))
    })
    assert.equal(crashCode, 1)
    assert.equal(JSON.parse(readFileSync(join(crash.appDir, 'apps/manager/version.json'), 'utf8')).version, '1.0.0')
    assert.equal(readFileSync(join(crash.appDir, 'old-marker.txt'), 'utf8'), 'v1.0.0')
    assert.equal(JSON.parse(readFileSync(join(crash.home, 'updates/result.json'), 'utf8')).status, 'rolled-back')

    // 2. Clean exit(0) or already-running exit(3) -> must NOT roll back.
    const okRun = makeBootstrapHome('process.exit(3)\n')
    await feature.stageUpdate(okRun.home, okRun.bytes, '1.0.0')
    const okCode = await new Promise<number | null>(res => {
      const c = spawn(process.execPath, [join(okRun.home, 'start.ts')], { stdio: 'ignore', windowsHide: true })
      c.once('exit', code => res(code))
    })
    assert.equal(okCode, 3)
    assert.equal(JSON.parse(readFileSync(join(okRun.appDir, 'apps/manager/version.json'), 'utf8')).version, '1.0.1')
    assert.equal(JSON.parse(readFileSync(join(okRun.home, 'updates/result.json'), 'utf8')).status, 'installed')
  })

  it('restoreBundledMcpIfMissing() restores plain apps/mcp files from ../app.previous and skips symlinks at every level', () => {
    const { home, app } = fixture()
    // 1. No app.previous -> returns false.
    assert.equal(restoreBundledMcpIfMissing(app), false)

    // 2. Populate ../app.previous/apps/mcp with plain files + an optional symlink/junction outside.
    const prevMcp = join(home, 'app.previous', 'apps', 'mcp')
    mkdirSync(join(prevMcp, 'src'), { recursive: true })
    writeFileSync(join(prevMcp, 'src', 'cli.ts'), '// restored cli v0.1.10\n')
    writeFileSync(join(prevMcp, 'src', 'server.ts'), '// restored server v0.1.10\n')
    writeFileSync(join(prevMcp, 'README.md'), '# Local MCP\n')

    const externalDir = join(home, 'external-secret')
    mkdirSync(externalDir, { recursive: true })
    writeFileSync(join(externalDir, 'secret.txt'), 'must-not-copy')
    const linkedSub = join(prevMcp, 'linked-outside')
    let linkCreated = false
    try {
      symlinkSync(externalDir, linkedSub, process.platform === 'win32' ? 'junction' : 'dir')
      linkCreated = true
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EPERM' && (err as NodeJS.ErrnoException)?.code !== 'EACCES') throw err
    }

    assert.equal(restoreBundledMcpIfMissing(app), true)
    assert.equal(readFileSync(join(app, 'apps', 'mcp', 'src', 'cli.ts'), 'utf8'), '// restored cli v0.1.10\n')
    assert.equal(readFileSync(join(app, 'apps', 'mcp', 'src', 'server.ts'), 'utf8'), '// restored server v0.1.10\n')
    assert.equal(readFileSync(join(app, 'apps', 'mcp', 'README.md'), 'utf8'), '# Local MCP\n')
    if (linkCreated) {
      assert.equal(existsSync(join(app, 'apps', 'mcp', 'linked-outside')), false, 'symlink/junction inside app.previous/apps/mcp must be skipped')
    }

    // 3. Second call when cli.ts already exists -> no-op, returns false and preserves newer cli.ts.
    writeFileSync(join(app, 'apps', 'mcp', 'src', 'cli.ts'), '// newer cli\n')
    assert.equal(restoreBundledMcpIfMissing(app), false)
    assert.equal(readFileSync(join(app, 'apps', 'mcp', 'src', 'cli.ts'), 'utf8'), '// newer cli\n')

    // 4. Refuses to follow a symlinked destination apps/mcp or symlinked app.previous.
    if (linkCreated) {
      const home2 = mkdtempSync(join(tmpdir(), 'mcp-restore-sym-')); temps.push(home2)
      const app2 = join(home2, 'app')
      mkdirSync(join(app2, 'apps'), { recursive: true })
      const trapDst = join(home2, 'trap-dst')
      mkdirSync(trapDst, { recursive: true })
      symlinkSync(trapDst, join(app2, 'apps', 'mcp'), process.platform === 'win32' ? 'junction' : 'dir')
      mkdirSync(join(home2, 'app.previous', 'apps', 'mcp', 'src'), { recursive: true })
      writeFileSync(join(home2, 'app.previous', 'apps', 'mcp', 'src', 'cli.ts'), '// should not copy\n')
      assert.equal(restoreBundledMcpIfMissing(app2), false)
      assert.equal(existsSync(join(trapDst, 'src', 'cli.ts')), false, 'must never write through symlinked apps/mcp')
    }
  })
})
