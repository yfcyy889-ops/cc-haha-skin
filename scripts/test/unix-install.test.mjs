import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { parseArgs } from '../../apps/manager/src/main.ts'
import { PACK_LIMITS, readZip } from '../../packages/engine/src/pack.ts'
import { packUnix } from '../pack-unix.mjs'

describe('macOS & Linux per-user installer scripts & packager', () => {
  it('install.sh and uninstall.sh stay user-scoped, never use sudo, and never mutate cc-haha files', () => {
    const install = readFileSync(new URL('../../apps/manager/unix/install.sh', import.meta.url), 'utf8')
    const uninstall = readFileSync(new URL('../../apps/manager/unix/uninstall.sh', import.meta.url), 'utf8')
    for (const src of [install, uninstall]) {
      assert.match(src, /^#!\/usr\/bin\/env bash/m)
      assert.match(src, /set -euo pipefail/)
      assert.equal(src.includes('\r'), false, 'unix shell scripts must preserve LF-only line endings')
      const codeOnly = src.replace(/^\s*#.*$/gm, '')
      assert.doesNotMatch(codeOnly, /\bsudo\b/i, 'must never invoke sudo')
      assert.doesNotMatch(codeOnly, /\b(curl|wget)\b|http:\/\//i, 'must not download anything during install/uninstall')
    }
    assert.match(install, /ELECTRON_RUN_AS_NODE=1/)
    assert.match(install, /unset NODE_OPTIONS/)
    assert.match(install, /printf '%q'/)
    assert.match(install, /--app %s -- "\$@"/, 'launcher exec inserts -- before "$@"')
    assert.match(install, /if \[ "\$#" -eq 1 \]; then/, 'launcher checks for single-arg protocol URI invocation')
    assert.match(install, /\[Cc\]\[Cc\]-\[Hh\]\[Aa\]\[Hh\]\[Aa\]-\[Ss\]\[Kk\]\[Ii\]\[Nn\]:\*\)/, 'launcher matches cc-haha-skin: scheme case-insensitively')
    assert.match(install, /--app %s -- --protocol-uri "\$1"/, 'launcher forwards 1-arg protocol URI via --protocol-uri')
    assert.match(install, /printf 'Exec=%s %%u\\n' "\$EXEC_LAUNCHER"/, 'desktop entry passes bare %u so 0-arg menu launch works')
    assert.doesNotMatch(install, /--protocol-uri\s+%%u/, 'desktop entry must NOT pass bare --protocol-uri %u')
    assert.match(install, /desktop_exec_escape/, 'desktop entry escapes Exec path')
    assert.match(install, /<data-dir>\/app/, 'help text clarifies <data-dir>/app')
    assert.match(install, /settings\.json/, 'install.sh refuses data-dir containing settings.json')
    assert.match(install, /themes"\*\.zip|themes"\/\*\.zip/, 'install.sh refuses data-dir containing themes/*.zip')
    assert.match(install, /cc-haha-skin-mcp/)
    assert.match(install, /x-scheme-handler\/cc-haha-skin/)
    assert.match(install, /--dry-run/)
    assert.match(uninstall, /cc-haha-skin-mcp/)
    assert.match(uninstall, /--purge/)
    assert.match(uninstall, /pwd -P/, 'uninstall.sh canonicalizes DATA_DIR')
    assert.match(uninstall, /\[ -L "\$raw" \]/, 'uninstall.sh rejects symlinks')
    assert.match(uninstall, /app\/apps\/manager\/version\.json/, 'uninstall.sh checks ownership sentinel')
    assert.match(uninstall, /app\/apps\/manager\/src\/main\.ts/, 'uninstall.sh checks main.ts ownership sentinel')
    assert.match(uninstall, /settings\.json/, 'uninstall.sh checks settings.json ownership sentinel')

    // Verify both launcher invocation paths against manager parseArgs():
    // 0-arg menu launch produces no empty protocol URI; 1-arg protocol launch produces protocolUris=[uri].
    const menuParsed = parseArgs(['--app', '/opt/cc-haha/claude-code-desktop', '--'])
    assert.deepEqual(menuParsed.protocolUris, [])
    assert.deepEqual(menuParsed.passthrough, [])
    const protoParsed = parseArgs(['--app', '/opt/cc-haha/claude-code-desktop', '--', '--protocol-uri', 'cc-haha-skin://install?id=official-vermilion'])
    assert.deepEqual(protoParsed.protocolUris, ['cc-haha-skin://install?id=official-vermilion'])
    assert.deepEqual(protoParsed.passthrough, [])
  })

  it('generated Unix launcher handles both 0-arg menu launch and 1-arg protocol URI launch cleanly', { skip: process.platform === 'win32' }, () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-unix-run-'))
    try {
      const fakeApp = join(tmp, 'fake-cc-haha')
      writeFileSync(fakeApp, '#!/usr/bin/env bash\nprintf "%s\\n" "$@"\n')
      chmodSync(fakeApp, 0o755)
      const homeDir = join(tmp, 'home')
      const installDir = join(tmp, 'data', 'app')
      const binDir = join(tmp, 'bin')
      mkdirSync(homeDir, { recursive: true })
      const installSh = new URL('../../apps/manager/unix/install.sh', import.meta.url).pathname
      execFileSync('bash', [installSh, '--app', fakeApp, '--install-dir', installDir, '--bin-dir', binDir], {
        env: { ...process.env, HOME: homeDir, XDG_DATA_HOME: join(homeDir, '.local', 'share') },
        encoding: 'utf8',
      })
      const launcher = join(binDir, 'cc-haha-skin')
      const zeroArgs = execFileSync(launcher, [], { encoding: 'utf8' }).trim().split('\n')
      assert.deepEqual(zeroArgs, [join(installDir, 'apps', 'manager', 'src', 'run.ts'), '--app', fakeApp, '--'])
      const protoUri = 'CC-HAHA-SKIN://install?id=official-vermilion'
      const protoArgs = execFileSync(launcher, [protoUri], { encoding: 'utf8' }).trim().split('\n')
      assert.deepEqual(protoArgs, [join(installDir, 'apps', 'manager', 'src', 'run.ts'), '--app', fakeApp, '--', '--protocol-uri', protoUri])
      if (process.platform === 'linux') {
        const desktop = readFileSync(join(homeDir, '.local', 'share', 'applications', 'cc-haha-skin.desktop'), 'utf8')
        assert.doesNotMatch(desktop, /--protocol-uri\s+%u/)
        assert.match(desktop, /^Exec=".+" %u$/m)
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('packs a deterministic unix bundle zip with stamped version and matching sha256', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cc-haha-unix-'))
    try {
      const res = packUnix({ version: '0.1.0', out: dir })
      const raw = readFileSync(res.zip)
      const actualHash = createHash('sha256').update(raw).digest('hex')
      assert.equal(actualHash, res.sha256)
      const sumFile = readFileSync(res.zip + '.sha256', 'utf8').trim()
      assert.equal(sumFile, `${actualHash}  cc-haha-skin-unix-v0.1.0.zip`)

      const files = await readZip(new Uint8Array(raw), { ...PACK_LIMITS, maxEntries: 500 })
      const names = [...files.keys()]
      assert.ok(names.includes('apps/manager/unix/install.sh'))
      assert.ok(names.includes('apps/manager/unix/uninstall.sh'))
      assert.ok(names.includes('apps/manager/src/run.ts'))
      assert.ok(names.includes('apps/mcp/src/cli.ts'))
      assert.ok(names.includes('apps/mcp/README.md'))
      assert.ok(names.includes('packages/engine/src/ornaments.ts'))
      const versionJson = JSON.parse(new TextDecoder().decode(files.get('apps/manager/version.json')))
      assert.equal(versionJson.version, '0.1.0')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
