// scripts/release.mjs on the real repository (the site is built once by the
// test itself), written into a temporary folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { makeRelease, parseArgs, unreleasedNotes } from '../release.mjs'

describe('release files', () => {
  it('reads the version and refuses a missing one', () => {
    assert.equal(parseArgs(['--version', '0.1.0']).version, '0.1.0')
    assert.equal(parseArgs(['--version', '1.2.3-rc.1']).version, '1.2.3-rc.1')
    assert.throws(() => parseArgs([]), /--version/)
    assert.throws(() => parseArgs(['--version', 'v1']), /--version/)
  })

  it('takes the unreleased part of the changelog', () => {
    const notes = unreleasedNotes('# 更新日志\n\n## [未发布]\n\n### 新增\n\n- 一\n\n## [0.0.1]\n\n- 旧\n')
    assert.equal(notes, '### 新增\n\n- 一')
  })

  it('collects the official packs, the patch and the cc-haha licence, with checksums that verify', () => {
    const out = mkdtempSync(join(tmpdir(), 'release-'))
    try {
      const { dir } = makeRelease({ version: '0.1.0', out, build: true })
      const themes = readdirSync(join(dir, 'cc-haha-skin-themes-v0.1.0')).sort()
      const shipped = readdirSync(join(import.meta.dirname, '..', '..', 'themes'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => `official-${d.name}.zip`).sort()
      assert.deepEqual(themes, shipped)
      const lines = readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8').trim().split('\n')
      assert.equal(lines.length, shipped.length + 3)
      assert.ok(lines.some(l => l.endsWith('  cc-haha-skin-manager-v0.1.0.zip')), 'the release includes the manager update package')
      assert.ok(lines.some(l => l.endsWith('  LICENSE-cc-haha.txt')))
      for (const line of lines) {
        const [hash, file] = line.split('  ')
        assert.equal(createHash('sha256').update(readFileSync(join(dir, file))).digest('hex'), hash, file)
      }
      try { execFileSync('sha256sum', ['-c', 'SHA256SUMS.txt'], { cwd: dir, stdio: 'pipe' }) } catch (e) { if (e.code !== 'ENOENT') throw e }
      const notes = readFileSync(join(dir, 'RELEASE-NOTES.md'), 'utf8')
      assert.match(notes, /^# cc-haha-skin v0\.1\.0/)
      assert.match(notes, /官方主题/)
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })
})
