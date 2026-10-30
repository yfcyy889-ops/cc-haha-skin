// scripts/pack-windows.mjs: the Windows downloads carry what install.ps1 needs, and nothing of the installer's own sources.
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { PAYLOAD, packWindows, stagePayload, windowsVersion } from '../pack-windows.mjs'

/** The names in a zip's central directory (theme packs' readZip refuses archives this big, on purpose). */
function zipNames(buf) {
  const names = []
  for (let i = 0; i + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue
    const n = buf.readUInt16LE(i + 28), extra = buf.readUInt16LE(i + 30), note = buf.readUInt16LE(i + 32)
    names.push(buf.subarray(i + 46, i + 46 + n).toString('utf8'))
    i += 45 + n + extra + note
  }
  return names
}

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

  it('makes a .zip that starts from cc-haha-skin-setup.cmd', () => {
    const out = mkdtempSync(join(tmpdir(), 'pack-win-out-'))
    try {
      const r = packWindows({ version: '0.0.1-test.1', out, makensis: 'no-such-makensis' })
      const names = zipNames(readFileSync(r.zip))
      assert.ok(names.includes('cc-haha-skin-windows-v0.0.1-test.1/cc-haha-skin-setup.cmd'))
      assert.ok(names.includes('cc-haha-skin-windows-v0.0.1-test.1/apps/manager/windows/install.ps1'))
      assert.ok(existsSync(r.zip + '.sha256'))
      assert.equal(r.exe, null)
      assert.throws(() => packWindows({ version: '0.0.1-test.1', out, makensis: 'no-such-makensis', requireExe: true }), /makensis/)
    } finally { rmSync(out, { recursive: true, force: true }) }
  })
})
