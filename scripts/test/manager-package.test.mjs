import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'node:test'
import { readManagerUpdate } from '../../apps/manager/src/update-package.ts'
const feature = await import('../pack-manager.mjs').catch(() => null)

it('prepares a real manager package for a local update test without publishing', async () => {
  assert.ok(feature, 'the offline manager package command exists')
  const out = mkdtempSync(join(tmpdir(), 'manager-pack-'))
  try {
    // Default compat mode omits apps/mcp/* so v0.1.6-v0.1.10 clients accept the package.
    const result = feature.makeManagerPackage({ version: '0.1.0-test.1', out })
    assert.equal(result.includeMcp, false)
    const pack = await readManagerUpdate(readFileSync(result.file), { expectedHash: result.sha256, expectedVersion: '0.1.0-test.1' })
    assert.ok(pack.files.has('apps/manager/src/updates.ts'))
    assert.equal(pack.files.has('apps/mcp/src/cli.ts'), false)
    assert.equal(pack.files.has('apps/mcp/src/server.ts'), false)
    assert.equal(pack.files.has('apps/mcp/README.md'), false)
    assert.equal([...pack.files.keys()].some(p => p.startsWith('apps/mcp/')), false)
    assert.ok(pack.files.has('packages/engine/src/skin.ts'))
    assert.ok(pack.files.has('themes/ink/theme.json'))
    assert.ok(pack.files.size > 32, 'program packaging does not inherit the 32-file theme limit')

    // Current update packages carry the same MCP implementation as full installers.
    const withMcp = feature.makeManagerPackage({ version: '0.1.17', out })
    assert.equal(withMcp.includeMcp, true)
    const mcpPack = await readManagerUpdate(readFileSync(withMcp.file), { expectedHash: withMcp.sha256, expectedVersion: '0.1.17' })
    assert.deepEqual(Buffer.from(mcpPack.files.get('apps/mcp/src/tools.ts')), readFileSync(new URL('../../apps/mcp/src/tools.ts', import.meta.url)))
    assert.ok(mcpPack.files.has('apps/mcp/src/cli.ts'))
    assert.ok(mcpPack.files.has('apps/mcp/src/server.ts'))
    assert.ok(mcpPack.files.has('apps/mcp/README.md'))
  } finally { rmSync(out, { recursive: true, force: true }) }
})
