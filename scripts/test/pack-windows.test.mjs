// scripts/pack-windows.mjs: the Windows downloads carry what install.ps1 needs, and nothing of the installer's own sources.
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { PAYLOAD, packWindows, stagePayload, windowsVersion } from '../pack-windows.mjs'
import { PACK_LIMITS, readZip } from '../../packages/engine/src/pack.ts'

describe('Windows downloads', () => {
  it('keeps release and manual version data out of the workflow shell source', () => {
    const lines = readFileSync(new URL('../../.github/workflows/windows-installer.yml', import.meta.url), 'utf8').split('\n')
    const scripts = []
    for (let i = 0; i < lines.length; i++) {
      const run = /^(\s+)run:\s*(.*)$/.exec(lines[i])
      if (!run) continue
      if (run[2] !== '|') { scripts.push(run[2]); continue }
      while (i + 1 < lines.length && (!lines[i + 1].trim() || /^\s*/.exec(lines[i + 1])[0].length > run[1].length)) scripts.push(lines[++i])
    }
    assert.ok(scripts.length > 0)
    assert.doesNotMatch(scripts.join('\n'), /\$\{\{\s*(?:github\.event|steps\.v\.outputs\.)/, 'untrusted version data must be passed through the environment')
  })

  it('turns a version into four numbers for Windows', () => {
    assert.equal(windowsVersion('0.1.0'), '0.1.0.0')
    assert.equal(windowsVersion('1.2.3-test.4'), '1.2.3.4')
    assert.equal(windowsVersion('0.1.0-dev'), '0.1.0.0')
    assert.throws(() => windowsVersion('one'))
  })

  it('stages every path install.ps1 copies, and the scripts it runs', () => {
    const ps1 = readFileSync(new URL('../../apps/manager/windows/install.ps1', import.meta.url), 'utf8')
    for (const [, from] of ps1.matchAll(/@\('([^']+)', '[^']+'\)/g)) assert.ok(PAYLOAD.some(p => from.replaceAll('\\', '/').startsWith(p)), `${from} is in the payload`)
    const dir = mkdtempSync(join(tmpdir(), 'pack-win-'))
    try {
      const files = stagePayload(dir)
      for (const f of ['apps/manager/windows/install.ps1', 'apps/manager/windows/launcher.cs', 'apps/manager/windows/bootstrap.ts', 'apps/manager/windows/uninstall.ps1', 'apps/manager/version.json', 'apps/web/data/official.json'])
        assert.ok(files.includes(f), `${f} staged`)
      assert.ok(files.some(f => f.startsWith('themes/')) && files.some(f => f.startsWith('packages/engine/src/')))
      assert.ok(!files.some(f => f.includes('/installer/')), 'the installer sources stay out')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('includes the setup command and the requested manager version in the .zip', async () => {
    const out = mkdtempSync(join(tmpdir(), 'pack-win-out-'))
    try {
      const r = packWindows({ version: '0.0.1-test.1', out, makensis: 'no-such-makensis' })
      const files = await readZip(readFileSync(r.zip), { ...PACK_LIMITS, maxEntries: 512 })
      assert.ok(files.has('cc-haha-skin-setup.cmd'))
      assert.ok(files.has('apps/manager/windows/install.ps1'))
      const metadata = JSON.parse(new TextDecoder().decode(files.get('apps/manager/version.json')))
      assert.equal(metadata.version, '0.0.1-test.1')
      assert.equal(metadata.updateProtocol, 1)
      assert.ok(existsSync(r.zip + '.sha256'))
      assert.equal(r.exe, null)
      assert.throws(() => packWindows({ version: '0.0.1-test.1', out, makensis: 'no-such-makensis', requireExe: true }), /makensis/)
    } finally { rmSync(out, { recursive: true, force: true }) }
  })
})
