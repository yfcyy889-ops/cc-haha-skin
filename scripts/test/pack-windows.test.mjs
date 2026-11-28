// scripts/pack-windows.mjs: the Windows downloads carry what install.ps1 needs, and nothing of the installer's own sources.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { PAYLOAD, packWindows, readCommunityPacks, stagePayload, windowsVersion } from '../pack-windows.mjs'
import { packUnix, stageUnixPayload } from '../pack-unix.mjs'
import { computeDownloadsSourceHash } from '../sync-downloads.mjs'
import { PACK_LIMITS, readZip, writeZip } from '../../packages/engine/src/pack.ts'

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
      for (const f of ['apps/manager/windows/install.ps1', 'apps/manager/windows/launcher.cs', 'apps/manager/windows/bootstrap.ts', 'apps/manager/windows/uninstall.ps1', 'apps/manager/version.json', 'apps/mcp/src/cli.ts', 'apps/mcp/README.md', 'apps/web/data/official.json'])
        assert.ok(files.includes(f), `${f} staged`)
      assert.ok(files.some(f => f.startsWith('themes/')) && files.some(f => f.startsWith('packages/engine/src/')))
      assert.ok(!files.some(f => f.includes('/installer/')), 'the installer sources stay out')
      assert.ok(!files.some(f => f.startsWith('community-packs/')), 'normal builds have no community bundle')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('validates optional pack IDs and seeds missing imports without replacing user files', async t => {
    const tmp = mkdtempSync(join(tmpdir(), 'community bundle '))
    t.after(() => rmSync(tmp, { recursive: true, force: true }))
    const input = join(tmp, 'input')
    mkdirSync(input)
    const fixture = new URL('../../themes/astral/', import.meta.url)
    for (const id of ['community-existing', 'community-new']) {
      const files = readdirSync(fixture).map(path => {
        const data = readFileSync(new URL(path, fixture))
        if (path !== 'manifest.json') return { path, data }
        return { path, data: Buffer.from(JSON.stringify({ ...JSON.parse(data), id })) }
      })
      writeFileSync(join(input, id + '.zip'), writeZip(files))
    }
    const packs = await readCommunityPacks(input)
    assert.deepEqual(packs.map(p => p.name), ['community-existing.zip', 'community-new.zip'])
    renameSync(join(input, 'community-new.zip'), join(input, 'community-wrong.zip'))
    await assert.rejects(readCommunityPacks(input), /id must match its filename/)

    const stage = join(tmp, 'staged')
    const files = stagePayload(stage, undefined, [], '0.1.0', packs)
    assert.deepEqual(files.filter(f => f.startsWith('community-packs/')), packs.map(p => 'community-packs/' + p.name))
    if (process.platform !== 'win32') return
    const data = join(tmp, 'manager data')
    const library = join(data, 'themes')
    mkdirSync(library, { recursive: true })
    const existing = join(library, 'community-existing.zip')
    writeFileSync(existing, 'my imported copy')
    execFileSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
      join(stage, 'apps/manager/windows/install.ps1'), '-PayloadOnly', data,
    ], { windowsHide: true, timeout: 25_000 })
    assert.equal(readFileSync(existing, 'utf8'), 'my imported copy')
    assert.deepEqual(readFileSync(join(library, 'community-new.zip')), packs[1].data)
    assert.ok(existsSync(join(data, 'app/apps/manager/version.json')))
    assert.equal(existsSync(join(data, 'cc-haha-skin.exe')), false)
  })

  it('includes the setup command and the requested manager version in the .zip', async () => {
    const out = mkdtempSync(join(tmpdir(), 'pack-win-out-'))
    try {
      const r = packWindows({ version: '0.0.1-test.1', out, makensis: 'no-such-makensis' })
      const files = await readZip(readFileSync(r.zip), { ...PACK_LIMITS, maxEntries: 512 })
      assert.ok(files.has('cc-haha-skin-setup.cmd'))
      assert.ok(files.has('apps/manager/windows/install.ps1'))
      assert.ok(files.has('apps/mcp/src/cli.ts'))
      assert.ok(files.has('apps/mcp/README.md'))
      const metadata = JSON.parse(new TextDecoder().decode(files.get('apps/manager/version.json')))
      assert.equal(metadata.version, '0.0.1-test.1')
      assert.equal(metadata.updateProtocol, 1)
      assert.ok(existsSync(r.zip + '.sha256'))
      assert.equal(r.exe, null)
      assert.throws(() => packWindows({ version: '0.0.1-test.1', out, makensis: 'no-such-makensis', requireExe: true }), /makensis/)
    } finally { rmSync(out, { recursive: true, force: true }) }
  })

  it('rejects symlinks via lstatSync in Windows, Unix, and downloads source hash traversals and accepts hyphenated prereleases', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pack-symlink-'))
    try {
      // 1. Validate workflow semver check upfront
      const wf = readFileSync(new URL('../../.github/workflows/windows-installer.yml', import.meta.url), 'utf8')
      assert.match(wf, /\^\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+/)

      // 2. packUnix accepts hyphenated prerelease like packWindows
      const outUnix = join(tmp, 'unix-out')
      const unixRes = packUnix({ version: '0.1.0-rc-1.2', out: outUnix })
      assert.ok(existsSync(unixRes.zip))

      // 3. Symlink/junction rejection in stagePayload, stageUnixPayload, and computeDownloadsSourceHash
      const fakeRepo = join(tmp, 'repo')
      const external = join(tmp, 'external')
      mkdirSync(external, { recursive: true })
      writeFileSync(join(external, 'secret.txt'), 'secret')
      for (const rel of [
        'apps/manager/src', 'apps/manager/windows', 'apps/manager/unix', 'apps/mcp/src',
        'packages/engine/src', 'themes/demo', 'apps/web/data',
      ]) mkdirSync(join(fakeRepo, rel), { recursive: true })
      writeFileSync(join(fakeRepo, 'apps/manager/version.json'), JSON.stringify({ version: '0.1.0' }))
      writeFileSync(join(fakeRepo, 'apps/mcp/README.md'), 'readme')
      writeFileSync(join(fakeRepo, 'apps/web/data/official.json'), '{}')
      writeFileSync(join(fakeRepo, 'LICENSE'), 'MIT')
      writeFileSync(join(fakeRepo, 'ASSETS-LICENSE.md'), 'CC0')
      writeFileSync(join(fakeRepo, 'cc-haha-skin-setup.cmd'), '@echo off\n')
      // Verify production source uses lstatSync (never statSync) in payload traversal loops.
      for (const relScript of ['../pack-windows.mjs', '../pack-unix.mjs', '../sync-downloads.mjs']) {
        const src = readFileSync(new URL(relScript, import.meta.url), 'utf8')
        assert.match(src, /\blstatSync\b/, `${relScript} must use lstatSync`)
      }

      // Exercise real symlink rejection when permitted by OS/sandbox; fall back to lstat injection when sandbox blocks symlinkSync (EPERM).
      const linkPath = join(fakeRepo, 'themes', 'linked')
      let createdRealLink = false
      try {
        symlinkSync(external, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
        createdRealLink = true
      } catch (err) {
        if (err?.code !== 'EPERM' && err?.code !== 'EACCES') throw err
        writeFileSync(linkPath, 'placeholder')
      }
      const fakeLstat = p => {
        const st = lstatSync(p)
        if (!createdRealLink && p === linkPath) {
          return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { isSymbolicLink: () => true })
        }
        return st
      }
      assert.throws(() => stagePayload(join(tmp, 'win-stage'), fakeRepo, [], undefined, [], createdRealLink ? lstatSync : fakeLstat), /links are not shipped/)
      assert.throws(() => stageUnixPayload(join(tmp, 'unix-stage'), fakeRepo, undefined, createdRealLink ? lstatSync : fakeLstat), /links are not shipped/)
      assert.throws(() => computeDownloadsSourceHash(fakeRepo, { version: '0.1.0', hasExe: false, lstat: createdRealLink ? lstatSync : fakeLstat }), /links are not shipped/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
