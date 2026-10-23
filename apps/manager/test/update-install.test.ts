import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { createManagerUpdate } from '../src/update-package.ts'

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
})
