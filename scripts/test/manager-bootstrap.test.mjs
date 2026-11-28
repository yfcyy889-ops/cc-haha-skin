import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, it } from 'node:test'
import { makeManagerPackage } from '../pack-manager.mjs'
import { createManagerUpdate, readManagerUpdate } from '../../apps/manager/src/update-package.ts'
import { acquireInstallLock, stageUpdate } from '../../apps/manager/src/update-install.ts'

const ROOT = join(import.meta.dirname, '..', '..')
const temps = []
afterEach(() => { for (const p of temps.splice(0)) rmSync(p, { recursive: true, force: true }) })
async function fixture(newMain) {
  const home = mkdtempSync(join(tmpdir(), 'manager-bootstrap-')); temps.push(home)
  const artifact = makeManagerPackage({ version: '1.0.0', out: join(home, 'build') })
  const old = await readManagerUpdate(readFileSync(artifact.file))
  for (const [name, bytes] of old.files) { const file = join(home, 'app', name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, bytes) }
  const marker = join(home, 'started.txt')
  writeFileSync(join(home, 'app/apps/manager/src/main.ts'), `export const EXIT={failed:1}; import {writeFileSync} from 'node:fs'; export async function main(){ writeFileSync(${JSON.stringify(marker)}, 'old'); return 0 }`)
  const packagePath = 'apps/manager/src/update-package.ts'
  const packageCode = new TextDecoder().decode(old.files.get(packagePath))
  writeFileSync(join(home, 'app', packagePath), packageCode + '\nexport const testVersionMarker = "old"\n')
  cpSync(join(ROOT, 'apps/manager/windows/bootstrap.ts'), join(home, 'start.ts'))
  const files = [...old.files].map(([path, data]) => ({ path, data: path === 'apps/manager/src/main.ts' ? new TextEncoder().encode('export const EXIT={failed:1};\n' + newMain(marker)) : path === packagePath ? new TextEncoder().encode(packageCode + '\nexport const testVersionMarker = "new"\n') : data }))
  const update = createManagerUpdate(files, { version: '1.0.1' })
  await stageUpdate(home, update, '1.0.0')
  return { home, marker }
}

it('the installed bootstrap applies a queued program package before importing the new main', async () => {
  const f = await fixture(marker => `import {writeFileSync} from 'node:fs'; export async function main(){ writeFileSync(${JSON.stringify(marker)}, 'new'); return 0 }`)
  execFileSync(process.execPath, [join(f.home, 'start.ts')], { cwd: f.home, timeout: 30_000, stdio: 'pipe' })
  assert.equal(readFileSync(f.marker, 'utf8'), 'new')
  assert.equal(JSON.parse(readFileSync(join(f.home, 'app/apps/manager/version.json'), 'utf8')).version, '1.0.1')
})

it('an invalid new entry point restores the previous program for the next launch', async () => {
  const f = await fixture(() => 'this is invalid TypeScript !!!')
  assert.throws(() => execFileSync(process.execPath, [join(f.home, 'start.ts')], { cwd: f.home, timeout: 30_000, stdio: 'pipe' }))
  assert.equal(JSON.parse(readFileSync(join(f.home, 'app/apps/manager/version.json'), 'utf8')).version, '1.0.0')
  execFileSync(process.execPath, [join(f.home, 'start.ts')], { cwd: f.home, timeout: 30_000, stdio: 'pipe' })
  assert.equal(readFileSync(f.marker, 'utf8'), 'old')
})

it('the new main uses newly installed modules instead of the installer module cache', async () => {
  const f = await fixture(marker => `import {writeFileSync} from 'node:fs'; import {testVersionMarker} from './update-package.ts'; export async function main(){ writeFileSync(${JSON.stringify(marker)}, testVersionMarker); return 0 }`)
  execFileSync(process.execPath, [join(f.home, 'start.ts')], { cwd: f.home, timeout: 30_000, stdio: 'pipe' })
  assert.equal(readFileSync(f.marker, 'utf8'), 'new')
})

it('does not start main while another process is installing the queued update', async () => {
  const f = await fixture(() => 'export async function main(){ return 0 }')
  const lock = acquireInstallLock(join(f.home, 'updates'))
  assert.equal(lock.ours, true)
  try {
    assert.throws(() => execFileSync(process.execPath, [join(f.home, 'start.ts')], { cwd: f.home, timeout: 30_000, stdio: 'pipe' }))
    assert.equal(existsSync(f.marker), false)
    assert.equal(JSON.parse(readFileSync(join(f.home, 'app/apps/manager/version.json'), 'utf8')).version, '1.0.0')
  } finally {
    lock.release()
  }
})

it('recovers the old app after installation was interrupted between the two directory moves', async () => {
  const f = await fixture(() => 'export async function main(){ return 0 }')
  renameSync(join(f.home, 'app'), join(f.home, 'app.previous'))
  writeFileSync(join(f.home, 'updates/install.lock'), '0')
  execFileSync(process.execPath, [join(f.home, 'start.ts')], { cwd: f.home, timeout: 30_000, stdio: 'pipe' })
  assert.equal(readFileSync(f.marker, 'utf8'), 'old')
  assert.equal(JSON.parse(readFileSync(join(f.home, 'app/apps/manager/version.json'), 'utf8')).version, '1.0.0')
  assert.equal(existsSync(join(f.home, 'updates/pending.json')), false)
})
