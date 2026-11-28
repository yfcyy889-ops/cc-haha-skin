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
    const result = feature.makeManagerPackage({ version: '0.1.0-test.1', out })
    const pack = await readManagerUpdate(readFileSync(result.file), { expectedHash: result.sha256, expectedVersion: '0.1.0-test.1' })
    assert.ok(pack.files.has('apps/manager/src/updates.ts'))
    assert.ok(pack.files.has('apps/mcp/src/cli.ts'))
    assert.ok(pack.files.has('apps/mcp/src/server.ts'))
    assert.ok(pack.files.has('apps/mcp/README.md'))
    assert.ok(pack.files.has('packages/engine/src/skin.ts'))
    assert.ok(pack.files.has('themes/ink/theme.json'))
    assert.ok(pack.files.size > 32, 'program packaging does not inherit the 32-file theme limit')
  } finally { rmSync(out, { recursive: true, force: true }) }
})
