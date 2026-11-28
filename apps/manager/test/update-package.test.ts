import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readZip, writeZip } from '../../../packages/engine/src/pack.ts'

const feature = await import('../src/update-package.ts').catch(() => null)
const text = (s: string) => new TextEncoder().encode(s)
const files = () => [
  'apps/manager/src/main.ts', 'apps/manager/src/run.ts', 'apps/manager/src/updates.ts',
  'apps/manager/src/update-package.ts', 'apps/manager/src/update-install.ts',
  'packages/engine/src/index.ts', 'apps/web/data/official.json', 'themes/ink/theme.json',
].map(path => ({ path, data: text(path.endsWith('.json') ? '{}' : 'export {}') }))

describe('manager update packages', () => {
  it('compares numeric versions and prereleases, refusing malformed versions', () => {
    assert.ok(feature, 'the manager update package contract is implemented')
    assert.equal(feature.compareVersions('0.10.0', '0.9.9'), 1)
    assert.equal(feature.compareVersions('1.0.0', '1.0.0-rc.9'), 1)
    assert.equal(feature.compareVersions('1.0.0-test.2', '1.0.0-test.11'), -1)
    assert.equal(feature.compareVersions('1.0.0+one', '1.0.0+two'), 0)
    for (const bad of ['../1.0', '01.2.3', '1.2', '1.0.0-01', 'v1.2.3']) {
      assert.throws(() => feature.compareVersions(bad, '1.0.0'), /version/i)
    }
  })

  it('round trips the exact files and a version distinct from cc-haha', async () => {
    assert.ok(feature, 'the manager update package contract is implemented')
    const zip = feature.createManagerUpdate(files(), { version: '0.1.0-test.1', commit: 'a'.repeat(40) })
    const result = await feature.readManagerUpdate(zip, { expectedVersion: '0.1.0-test.1' })
    assert.equal(result.version, '0.1.0-test.1')
    const version = JSON.parse(new TextDecoder().decode(result.files.get('apps/manager/version.json')))
    assert.equal(version.version, '0.1.0-test.1')
    assert.equal(version.commit, 'a'.repeat(40))
    assert.deepEqual(result.files.get('apps/manager/src/main.ts'), text('export {}'))
    assert.match(result.sha256, /^[a-f0-9]{64}$/)
  })

  it('rejects tampering, wrong release versions and an incorrect whole-package digest', async () => {
    assert.ok(feature, 'the manager update package contract is implemented')
    const zip = feature.createManagerUpdate(files(), { version: '1.0.1' })
    await assert.rejects(feature.readManagerUpdate(zip, { expectedHash: '0'.repeat(64) }), /checksum/i)
    await assert.rejects(feature.readManagerUpdate(zip, { expectedVersion: '1.0.2' }), /version/i)
    const contents = await readZip(zip)
    contents.set('apps/manager/src/main.ts', text('changed'))
    await assert.rejects(feature.readManagerUpdate(writeZip([...contents].map(([path, data]) => ({ path, data })))), /checksum/i)
    contents.set('unexpected.txt', text('extra'))
    await assert.rejects(feature.readManagerUpdate(writeZip([...contents].map(([path, data]) => ({ path, data })))), /files|path/i)
  })

  it('refuses traversal, Windows aliases, case collisions and missing entry points', () => {
    assert.ok(feature, 'the manager update package contract is implemented')
    for (const path of ['../settings.json', 'apps/manager/src/CON.ts', 'themes/ink/x.', 'themes/ink/a:b', 'settings.json', 'apps/manager/src/x.ts/../main.ts']) {
      assert.throws(() => feature.createManagerUpdate([...files(), { path, data: text('x') }], { version: '1.0.0' }), /path/i, path)
    }
    assert.throws(() => feature.createManagerUpdate([...files(), { path: 'apps/manager/src/MAIN.ts', data: text('x') }], { version: '1.0.0' }), /path|duplicate/i)
    assert.throws(() => feature.createManagerUpdate(files().filter(f => !f.path.endsWith('run.ts')), { version: '1.0.0' }), /missing/i)
  })

  it('allows a program-sized file list without relaxing the theme ZIP limit', async () => {
    assert.ok(feature, 'the manager update package contract is implemented')
    const many = [...files(), ...Array.from({ length: 45 }, (_, i) => ({ path: `packages/engine/src/extra-${i}.ts`, data: text('export {}') }))]
    const zip = feature.createManagerUpdate(many, { version: '1.0.0' })
    await assert.rejects(readZip(zip), /more than 32 files/)
    assert.equal((await feature.readManagerUpdate(zip)).files.size, many.length + 1)
  })

  it('precisely allows themes/<id>/LICENSE.txt while rejecting other .txt files and traversal', async () => {
    assert.ok(feature)
    assert.equal(feature.isUpdatePath('themes/claudette/LICENSE.txt'), true)
    assert.equal(feature.isUpdatePath('themes/whitedragon/LICENSE.txt'), true)
    for (const bad of [
      'themes/claudette/README.txt',
      'themes/claudette/license.txt',
      'themes/claudette/notes.txt',
      'themes/../LICENSE.txt',
      'apps/manager/src/LICENSE.txt',
    ]) {
      assert.equal(feature.isUpdatePath(bad), false, `must reject: ${bad}`)
    }
    const zip = feature.createManagerUpdate(
      [...files(), { path: 'themes/claudette/LICENSE.txt', data: text('Personal use only.') }],
      { version: '1.0.2' },
    )
    const parsed = await feature.readManagerUpdate(zip)
    assert.deepEqual(parsed.files.get('themes/claudette/LICENSE.txt'), text('Personal use only.'))
  })

  it('allows apps/mcp/src/*.ts and apps/mcp/README.md while rejecting unsafe MCP paths', async () => {
    assert.ok(feature)
    assert.equal(feature.isUpdatePath('apps/mcp/src/cli.ts'), true)
    assert.equal(feature.isUpdatePath('apps/mcp/src/image-ops.ts'), true)
    assert.equal(feature.isUpdatePath('apps/mcp/README.md'), true)
    for (const bad of [
      'apps/mcp/src/CON.ts',
      'apps/mcp/src/bad.js',
      'apps/mcp/test/mcp.test.ts',
      'apps/mcp/OTHER.md',
      'apps/mcp/src/../cli.ts',
    ]) {
      assert.equal(feature.isUpdatePath(bad), false, `must reject: ${bad}`)
    }
    const zip = feature.createManagerUpdate(
      [...files(), { path: 'apps/mcp/src/cli.ts', data: text('export const ok = true\n') }, { path: 'apps/mcp/README.md', data: text('# MCP\n') }],
      { version: '1.0.3' },
    )
    const parsed = await feature.readManagerUpdate(zip)
    assert.deepEqual(parsed.files.get('apps/mcp/src/cli.ts'), text('export const ok = true\n'))
    assert.deepEqual(parsed.files.get('apps/mcp/README.md'), text('# MCP\n'))
  })
})
