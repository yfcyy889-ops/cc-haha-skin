import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readThemePack, readZip } from '../../../packages/engine/src/index.ts'
import { png } from '../../../packages/engine/test/fixtures/png.ts'
import {
  LIVE_STATUS_WINDOW_MS,
  MAX_BRIDGE_JSON_BYTES,
  liveCommandsDir,
  liveReceiptsDir,
  liveStatusFile,
  readLiveStatus,
  sendLiveCommand,
  type LiveCommandPayload,
  type LiveCommandReceipt,
} from '../src/cchaha-bridge.ts'
import { assertSafeLocalPath } from '../src/image-ops.ts'
import { MAX_MESSAGE_BYTES, MAX_PENDING_REQUESTS, McpServer, attachStdio } from '../src/server.ts'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const OFFICIAL_DIR = join(REPO_ROOT, 'themes')

function makeTempDir(prefix = 'cc-haha-mcp-sec-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function makeServer(dataDir: string) {
  return new McpServer({
    repoRoot: REPO_ROOT,
    dataDir,
    officialDir: OFFICIAL_DIR,
    officialNames: { 'official-vermilion': 'Vermilion Pavilion · Warm Atelier' },
    version: '0.1.13',
    petsRoot: join(dataDir, 'pets'),
  })
}

async function callTool(server: McpServer, name: string, args: Record<string, unknown> = {}) {
  const res = await server.handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  })
  assert.ok(res && 'result' in res)
  return res.result as { isError?: boolean; structuredContent?: Record<string, unknown>; content: Array<{ type: string; text: string }> }
}

function writeLiveStatus(
  dataDir: string,
  overrides: Partial<{
    pid: number
    running: boolean
    currentThemeId: string | null
    updatedAt: number
  }> = {},
) {
  const status = {
    v: 1,
    pid: process.pid,
    running: true,
    ccHahaVersion: '0.9.0',
    managerVersion: '0.1.13',
    currentThemeId: 'official-vermilion',
    pages: 1,
    verified: true,
    updatedAt: Date.now(),
    lastCommand: null,
    ...overrides,
  }
  writeFileSync(liveStatusFile(dataDir), JSON.stringify(status, null, 2) + '\n', 'utf8')
  return status
}

function startMockBridgeWorker(
  dataDir: string,
  handler: (cmd: LiveCommandPayload) => Omit<LiveCommandReceipt, 'id' | 'action' | 'at'>,
) {
  const cmdDir = liveCommandsDir(dataDir)
  const recDir = liveReceiptsDir(dataDir)
  mkdirSync(cmdDir, { recursive: true })
  mkdirSync(recDir, { recursive: true })
  const seen: LiveCommandPayload[] = []
  const processed = new Set<string>()
  const timer = setInterval(() => {
    let names: string[] = []
    try {
      names = readdirSync(cmdDir).filter(n => n.endsWith('.json')).sort()
    } catch {
      return
    }
    for (const name of names) {
      if (processed.has(name)) continue
      const p = join(cmdDir, name)
      let cmd: LiveCommandPayload
      try {
        cmd = JSON.parse(readFileSync(p, 'utf8')) as LiveCommandPayload
      } catch {
        continue
      }
      processed.add(name)
      seen.push(cmd)
      const reply = handler(cmd)
      const receipt: LiveCommandReceipt = {
        id: cmd.id,
        action: cmd.action,
        at: Date.now(),
        ...reply,
      }
      writeFileSync(join(recDir, `${cmd.id}.json`), JSON.stringify(receipt) + '\n', 'utf8')
      try {
        rmSync(p, { force: true })
      } catch {
        /* ignore */
      }
    }
  }, 15)
  return { seen, stop: () => clearInterval(timer) }
}

describe('MCP & Bridge security hardening regressions', () => {
  it('enforces alive && fresh liveness (no 30s dead-PID ghost window, no stale PID-reuse DoS) and surfaces symlinked live-status.json', async () => {
    const tmp = makeTempDir()
    try {
      const now = 1_700_000_000_000
      assert.equal(MAX_BRIDGE_JSON_BYTES, 16 * 1024)

      // 1. Dead PID within 30s window MUST return liveRunning: false (fresh must never override dead PID).
      writeLiveStatus(tmp, { pid: 99999999, running: true, updatedAt: now - 1000 })
      const deadFresh = readLiveStatus(tmp, { now, pidAlive: () => false })
      assert.equal(deadFresh.liveRunning, false)
      assert.equal(deadFresh.symlinkBlocked, false)

      // 2. Alive PID with stale timestamp (>30s) MUST return liveRunning: false (no PID-reuse / EPERM DoS).
      writeLiveStatus(tmp, { pid: process.pid, running: true, updatedAt: now - LIVE_STATUS_WINDOW_MS - 1000 })
      const aliveStale = readLiveStatus(tmp, { now, pidAlive: () => true })
      assert.equal(aliveStale.liveRunning, false)
      assert.equal(aliveStale.symlinkBlocked, false)

      // 3. Alive PID + fresh heartbeat within 30s returns liveRunning: true.
      writeLiveStatus(tmp, { pid: process.pid, running: true, updatedAt: now - 5_000 })
      const healthy = readLiveStatus(tmp, { now, pidAlive: () => true })
      assert.equal(healthy.liveRunning, true)
      assert.equal(healthy.symlinkBlocked, false)

      // 4. Symlinked live-status.json returns symlinkBlocked: true, liveRunning: false, status: null.
      const statusPath = liveStatusFile(tmp)
      const symRes = readLiveStatus(tmp, {
        now,
        lstat: ((p: string) => ({
          isSymbolicLink: () => resolve(p) === resolve(statusPath),
          isDirectory: () => resolve(p) !== resolve(statusPath),
          isFile: () => resolve(p) === resolve(statusPath),
          size: 128,
        })) as unknown as typeof import('node:fs').lstatSync,
      })
      assert.equal(symRes.liveRunning, false)
      assert.equal(symRes.status, null)
      assert.equal(symRes.symlinkBlocked, true)

      // 5. Real junction on dataDir is also detected as symlinkBlocked and surfaced via get_cchaha_status.
      const linkedDataDir = join(tmp, 'linked-data-dir')
      let createdJunction = false
      try {
        symlinkSync(tmp, linkedDataDir, process.platform === 'win32' ? 'junction' : 'dir')
        createdJunction = true
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'EPERM' && (err as NodeJS.ErrnoException)?.code !== 'EACCES') throw err
      }
      if (createdJunction) {
        const juncRes = readLiveStatus(linkedDataDir, { now })
        assert.equal(juncRes.liveRunning, false)
        assert.equal(juncRes.status, null)
        assert.equal(juncRes.symlinkBlocked, true)

        // get_cchaha_status also surfaces liveStatusSymlinkBlocked + clear warning
        const symServer = makeServer(linkedDataDir)
        const statusRes = await callTool(symServer, 'get_cchaha_status')
        assert.equal(statusRes.isError, true, 'assertSafeLocalPath blocks symlinked dataDir in inspectCcHahaEnvironment')
      }

      // If OS allows creating a file symlink for live-status.json, verify get_cchaha_status surfaces symlinkBlocked + warning directly!
      const symTarget = join(tmp, 'real-status.json')
      writeFileSync(symTarget, JSON.stringify({ v: 1, pid: process.pid, running: true, updatedAt: Date.now() }))
      const liveFile = liveStatusFile(tmp)
      rmSync(liveFile, { force: true })
      let createdFileSym = false
      try {
        symlinkSync(symTarget, liveFile, 'file')
        createdFileSym = true
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'EPERM' && (err as NodeJS.ErrnoException)?.code !== 'EACCES') throw err
      }
      if (createdFileSym) {
        const directRes = readLiveStatus(tmp)
        assert.equal(directRes.liveRunning, false)
        assert.equal(directRes.status, null)
        assert.equal(directRes.symlinkBlocked, true)
        const server = makeServer(tmp)
        const stRes = await callTool(server, 'get_cchaha_status')
        assert.notEqual(stRes.isError, true)
        assert.equal(stRes.structuredContent!.liveRunning, false)
        assert.equal(stRes.structuredContent!.liveStatusSymlinkBlocked, true)
        assert.match(String(stRes.structuredContent!.warning), /symlinked live-status\.json/i)
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('unlinks timed-out commands to prevent ghost execution and pre-validates tweaks/schedule payloads fail-fast', async () => {
    const tmp = makeTempDir()
    try {
      // 1. Timed-out command is unlinked from mcp-commands/ so Manager cannot execute it later.
      const timedOut = await sendLiveCommand(tmp, { action: 'apply-theme', themeId: 'official-vermilion' }, { waitMs: 80, pollMs: 20 })
      assert.equal(timedOut.delivered, false)
      assert.equal(timedOut.timedOut, true)
      const remainingFiles = readdirSync(liveCommandsDir(tmp)).filter(f => f.endsWith('.json'))
      assert.deepEqual(remainingFiles, [], 'timed-out command file must be unlinked')

      // 2. Fail-fast schema validation rejects __proto__, constructor, prototype, >12 keys, long keys, long values, nested objects.
      const protoPayload = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>
      const t0 = Date.now()
      await assert.rejects(
        () => sendLiveCommand(tmp, { action: 'set-tweaks', themeId: 'official-vermilion', tweaks: protoPayload }, { waitMs: 5000 }),
        /forbidden key: __proto__/i,
      )
      await assert.rejects(
        () => sendLiveCommand(tmp, { action: 'set-schedule', schedule: { constructor: 'bad' } }, { waitMs: 5000 }),
        /forbidden key: constructor/i,
      )
      await assert.rejects(
        () => sendLiveCommand(tmp, { action: 'set-schedule', schedule: { prototype: 'bad' } }, { waitMs: 5000 }),
        /forbidden key: prototype/i,
      )
      const tooManyKeys: Record<string, unknown> = {}
      for (let i = 0; i < 13; i++) tooManyKeys[`k${i}`] = i
      await assert.rejects(
        () => sendLiveCommand(tmp, { action: 'set-tweaks', themeId: 'official-vermilion', tweaks: tooManyKeys }, { waitMs: 5000 }),
        /maximum of 12 keys/i,
      )
      await assert.rejects(
        () => sendLiveCommand(tmp, { action: 'set-tweaks', themeId: 'official-vermilion', tweaks: { ['a'.repeat(25)]: 1 } }, { waitMs: 5000 }),
        /1-24/,
      )
      await assert.rejects(
        () => sendLiveCommand(tmp, { action: 'set-tweaks', themeId: 'official-vermilion', tweaks: { note: 'x'.repeat(65) } }, { waitMs: 5000 }),
        /<= 64 chars/,
      )
      await assert.rejects(
        () => sendLiveCommand(tmp, { action: 'set-tweaks', themeId: 'official-vermilion', tweaks: { nested: { a: 1 } } }, { waitMs: 5000 }),
        /null, boolean, finite number, or string/,
      )
      assert.ok(Date.now() - t0 < 1000, 'invalid bridge payloads must fail fast without waiting waitMs')
      assert.equal(({} as { polluted?: unknown }).polluted, undefined)

      // 3. Refuses symlinked mcp-commands directory.
      const altTmp = makeTempDir('cc-haha-mcp-symcmd-')
      try {
        const outside = join(altTmp, 'outside')
        mkdirSync(outside, { recursive: true })
        let madeLink = false
        try {
          symlinkSync(outside, liveCommandsDir(altTmp), process.platform === 'win32' ? 'junction' : 'dir')
          madeLink = true
        } catch (err) {
          if ((err as NodeJS.ErrnoException)?.code !== 'EPERM' && (err as NodeJS.ErrnoException)?.code !== 'EACCES') throw err
        }
        if (madeLink) {
          await assert.rejects(
            () => sendLiveCommand(altTmp, { action: 'apply-theme', themeId: null }, { waitMs: 60 }),
            /symbolic link/i,
          )
        }
      } finally {
        rmSync(altTmp, { recursive: true, force: true })
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('holds staged import uncommitted during live install_theme_pack and rolls back v1 cleanly on failure or timeout', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // Build v1 and v2 with identical theme ID.
      const v1Build = await callTool(server, 'build_theme_pack', {
        name: '回滚测试主题',
        id: 'mcp-stage-rb',
        version: '1.0.0',
        outputPath: 'stage-v1.zip',
      })
      assert.notEqual(v1Build.isError, true, v1Build.content[0].text)
      const v1Path = String(v1Build.structuredContent!.outputPath)

      const v2Build = await callTool(server, 'build_theme_pack', {
        name: '回滚测试主题 V2',
        id: 'mcp-stage-rb',
        version: '2.0.0',
        outputPath: 'stage-v2.zip',
      })
      assert.notEqual(v2Build.isError, true, v2Build.content[0].text)
      const v2Path = String(v2Build.structuredContent!.outputPath)

      const brandNewBuild = await callTool(server, 'build_theme_pack', {
        name: '新主题回滚测试',
        id: 'mcp-stage-new',
        version: '1.0.0',
        outputPath: 'stage-new.zip',
      })
      assert.notEqual(brandNewBuild.isError, true, brandNewBuild.content[0].text)
      const brandNewPath = String(brandNewBuild.structuredContent!.outputPath)

      // Install v1 offline first.
      const instV1 = await callTool(server, 'install_theme_pack', { packPath: v1Path, activate: false })
      assert.notEqual(instV1.isError, true)
      const installedZipPath = join(tmp, 'themes', 'mcp-stage-rb.zip')
      const v1Bytes = readFileSync(installedZipPath)

      // Go live with a worker that fails render verification.
      writeLiveStatus(tmp, { currentThemeId: 'mcp-stage-rb' })
      let failWorker = startMockBridgeWorker(tmp, cmd => ({
        themeId: 'themeId' in cmd ? cmd.themeId : null,
        ok: false,
        renderVerified: false,
        rollback: 'verified',
        code: 'render-verify-failed',
        message: 'Render check failed; rolled back.',
      }))
      try {
        // 1. Replacing v1 with v2 when live verification fails MUST restore v1 zip bytes on disk.
        const failReplace = await callTool(server, 'install_theme_pack', { packPath: v2Path, activate: true, waitMs: 1500 })
        assert.notEqual(failReplace.isError, true)
        assert.equal(failReplace.structuredContent!.ok, false)
        assert.equal(failReplace.structuredContent!.activated, false)
        assert.equal(failReplace.structuredContent!.importRolledBack, true)
        assert.deepEqual(readFileSync(installedZipPath), v1Bytes, 'v1 zip bytes must be restored on failed live verify')
        const readBackV1 = await readThemePack(await readZip(new Uint8Array(readFileSync(installedZipPath))))
        assert.equal(readBackV1.info?.version, '1.0.0')
        assert.equal(readdirSync(join(tmp, 'themes')).some(f => f.includes('.bak.tmp')), false)

        // 2. Brand-new pack failing live verify MUST NOT remain in library themes/.
        const failNew = await callTool(server, 'install_theme_pack', { packPath: brandNewPath, activate: true, waitMs: 1500 })
        assert.equal(failNew.structuredContent!.ok, false)
        assert.equal(failNew.structuredContent!.importRolledBack, true)
        assert.equal(existsSync(join(tmp, 'themes', 'mcp-stage-new.zip')), false)
      } finally {
        failWorker.stop()
      }

      // 3. Live timeout MUST also roll back v2 and restore v1 zip bytes.
      const timeoutReplace = await callTool(server, 'install_theme_pack', { packPath: v2Path, activate: true, waitMs: 120 })
      assert.equal(timeoutReplace.structuredContent!.ok, false)
      assert.equal(timeoutReplace.structuredContent!.timedOut, true)
      assert.equal(timeoutReplace.structuredContent!.importRolledBack, true)
      assert.deepEqual(readFileSync(installedZipPath), v1Bytes, 'v1 zip bytes must be restored on live timeout')

      // 4. Live verified success commits v2 and removes temporary backup.
      const okWorker = startMockBridgeWorker(tmp, cmd => ({
        themeId: 'themeId' in cmd ? cmd.themeId : null,
        ok: true,
        renderVerified: true,
        rollback: null,
        code: null,
        message: 'Verified OK',
      }))
      try {
        const okReplace = await callTool(server, 'install_theme_pack', { packPath: v2Path, activate: true, waitMs: 1500 })
        assert.equal(okReplace.structuredContent!.ok, true)
        assert.equal(okReplace.structuredContent!.activated, true)
        const readBackV2 = await readThemePack(await readZip(new Uint8Array(readFileSync(installedZipPath))))
        assert.equal(readBackV2.info?.version, '2.0.0')
        assert.equal(readdirSync(join(tmp, 'themes')).some(f => f.includes('.bak.tmp')), false)
      } finally {
        okWorker.stop()
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('eliminates double-writes on tweak_cchaha_theme and install_theme_pet in live mode and shares a single waitMs deadline', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // Build and offline-import a theme with a pet.
      const petFile = join(tmp, 'pet.png')
      writeFileSync(petFile, png(64, 64))
      const built = await callTool(server, 'build_theme_pack', {
        name: '单写者验证主题',
        id: 'mcp-single-writer',
        petImagePath: petFile,
        petName: '单写纸鹤',
        autoCutout: false,
      })
      assert.notEqual(built.isError, true, built.content[0].text)
      await callTool(server, 'install_theme_pack', { packPath: String(built.structuredContent!.outputPath), activate: false })

      const settingsFile = join(tmp, 'settings.json')
      assert.equal(existsSync(settingsFile), false, 'settings.json should not exist yet')

      // Go live (no worker responding yet -> tests both single-writer AND shared waitMs deadline).
      writeLiveStatus(tmp, { currentThemeId: 'mcp-single-writer' })

      const t0 = Date.now()
      const timedOutTweak = await callTool(server, 'tweak_cchaha_theme', {
        glass: true,
        schedule: { on: true, dayAt: '08:00', nightAt: '20:00' },
        waitMs: 180,
      })
      const elapsed = Date.now() - t0
      assert.notEqual(timedOutTweak.isError, true)
      assert.equal(timedOutTweak.structuredContent!.ok, false)
      assert.equal(timedOutTweak.structuredContent!.liveNotified, false)
      assert.equal(existsSync(settingsFile), false, 'MCP must NOT write settings.json when live Manager is running')
      assert.ok(elapsed < 340, `expected single shared waitMs budget (~180ms), elapsed ${elapsed}ms`)

      // install_theme_pet in live mode MUST NOT write petsRoot or settings.json from MCP, and gates ok/liveNotified on receipt.ok.
      const rejectPetWorker = startMockBridgeWorker(tmp, cmd => ({
        themeId: 'themeId' in cmd ? cmd.themeId : null,
        ok: false,
        renderVerified: false,
        rollback: null,
        code: 'pet-exists',
        message: 'Manual pet directory already exists.',
      }))
      try {
        const petFail = await callTool(server, 'install_theme_pet', { themeId: 'mcp-single-writer', waitMs: 1500 })
        assert.notEqual(petFail.isError, true)
        assert.equal(petFail.structuredContent!.ok, false)
        assert.equal(petFail.structuredContent!.liveNotified, false)
        assert.equal(petFail.structuredContent!.code, 'pet-exists')
        assert.equal(existsSync(join(tmp, 'pets')), false, 'MCP must NOT pre-write petsRoot in live mode')
        assert.equal(existsSync(settingsFile), false, 'MCP must NOT write settings.json in live mode')
      } finally {
        rejectPetWorker.stop()
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('blocks NTFS ADS colons, Claude Code Haha install paths, <dataDir>/updates/, and atomic overwrite=false collisions', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // 1. NTFS Alternate Data Stream colons rejected in assertSafeLocalPath and build_theme_pack.
      for (const ads of [
        'C:\\Users\\victim\\file.txt:evil.zip',
        'file.txt:evil.zip',
        'C:evil.zip',
        'C:\\Users\\victim\\dir:stream\\theme.zip',
        'C:\\Users\\victim\\theme.zip::$DATA',
      ]) {
        assert.throws(() => assertSafeLocalPath(ads), /Alternate Data Stream|colon/i, ads)
      }
      const adsBuild = await callTool(server, 'build_theme_pack', {
        name: 'ADS阻止测试',
        id: 'mcp-ads-block',
        outputPath: join(tmp, 'file.txt:evil.zip'),
      })
      assert.equal(adsBuild.isError, true)
      assert.match(adsBuild.content[0].text, /Alternate Data Stream|colon/i)

      // 2. Output paths under Claude Code Haha roots or <dataDir>/updates/ are blocked.
      const cchahaDir = join(tmp, 'Claude Code Haha')
      mkdirSync(cchahaDir, { recursive: true })
      const blockCcHaha = await callTool(server, 'build_theme_pack', {
        name: '禁写主程序目录',
        id: 'mcp-block-cchaha',
        outputPath: join(cchahaDir, 'evil.zip'),
      })
      assert.equal(blockCcHaha.isError, true)
      assert.match(blockCcHaha.content[0].text, /Claude Code Haha/i)

      // Also block custom install dir recorded in <dataDir>/cc-haha-path.txt
      const customInstallDir = join(tmp, 'custom-host-dir')
      mkdirSync(customInstallDir, { recursive: true })
      writeFileSync(join(tmp, 'cc-haha-path.txt'), join(customInstallDir, 'Claude Code Haha.exe') + '\n')
      const blockRecorded = await callTool(server, 'build_theme_pack', {
        name: '禁写记录安装目录',
        id: 'mcp-block-recorded',
        outputPath: join(customInstallDir, 'evil.zip'),
      })
      assert.equal(blockRecorded.isError, true)
      assert.match(blockRecorded.content[0].text, /Claude Code Haha/i)

      // Block <dataDir>/updates/
      const blockUpdates = await callTool(server, 'build_theme_pack', {
        name: '禁写更新目录',
        id: 'mcp-block-updates',
        outputPath: join(tmp, 'updates', 'evil.zip'),
      })
      assert.equal(blockUpdates.isError, true)
      assert.match(blockUpdates.content[0].text, /updates/i)

      // 3. Atomic overwrite=false refuses replacing pre-existing file without corrupting its bytes.
      const existingZip = join(tmp, 'mcp-builds', 'keep-me.zip')
      mkdirSync(dirname(existingZip), { recursive: true })
      writeFileSync(existingZip, 'ORIGINAL_BYTES')
      const noClobber = await callTool(server, 'build_theme_pack', {
        name: '禁止覆盖测试',
        id: 'mcp-no-clobber',
        outputPath: existingZip,
        overwrite: false,
      })
      assert.equal(noClobber.isError, true)
      assert.match(noClobber.content[0].text, /already exists/i)
      assert.equal(readFileSync(existingZip, 'utf8'), 'ORIGINAL_BYTES')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('recovers cleanly from chunked oversized Content-Length frames, guards prompts/get strArgs, and enforces max 64 pending busy limit', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // 1. prompts/get safely ignores __proto__ keys without prototype pollution.
      const protoArgs = JSON.parse('{"__proto__":{"polluted":"yes"},"idea":"安全测试"}') as Record<string, unknown>
      const prRes = await server.handleMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'prompts/get',
        params: { name: 'create-theme-workflow', arguments: protoArgs },
      })
      assert.equal(prRes?.error, undefined)
      assert.equal(({} as { polluted?: unknown }).polluted, undefined)

      // 2. Chunked oversized Content-Length body (> MAX_MESSAGE_BYTES) discards EXACT body bytes and cleanly parses the next frame.
      const input = new PassThrough()
      const output = new PassThrough()
      let rawOut = ''
      output.on('data', chunk => {
        rawOut += chunk.toString('utf8')
      })
      const transport = attachStdio(server, input, output)

      const totalOversized = MAX_MESSAGE_BYTES + 100
      const half = Math.floor(totalOversized / 2)
      const tail = totalOversized - half
      const validNext = JSON.stringify({ jsonrpc: '2.0', id: 777, method: 'ping' })
      input.write(`Content-Length: ${totalOversized}\r\n\r\n`)
      input.write(Buffer.alloc(half, 0x41))
      input.write(Buffer.alloc(tail, 0x42))
      input.write(`Content-Length: ${Buffer.byteLength(validNext, 'utf8')}\r\n\r\n${validNext}`)

      await new Promise(r => setTimeout(r, 120))
      transport.close()

      assert.match(rawOut, /"code":-32600/)
      assert.doesNotMatch(rawOut, /"code":-32700/, 'oversized body bytes must never leak into framing as parse errors')
      assert.match(rawOut, /"id":777,"result":\{\}/)

      // 3. Pipelining > MAX_PENDING_REQUESTS (64) returns JSON-RPC -32000 busy error cleanly.
      const input2 = new PassThrough()
      const output2 = new PassThrough()
      const lines2: Array<{ id: number | null; result?: unknown; error?: { code: number; message: string } }> = []
      let buf2 = ''
      output2.on('data', chunk => {
        buf2 += chunk.toString('utf8')
        let nl = buf2.indexOf('\n')
        while (nl >= 0) {
          const line = buf2.slice(0, nl).trim()
          buf2 = buf2.slice(nl + 1)
          if (line) lines2.push(JSON.parse(line))
          nl = buf2.indexOf('\n')
        }
      })
      const transport2 = attachStdio(server, input2, output2)

      const totalBurst = MAX_PENDING_REQUESTS + 6
      let burst = ''
      for (let i = 1; i <= totalBurst; i++) {
        burst += JSON.stringify({ jsonrpc: '2.0', id: i, method: 'ping' }) + '\n'
      }
      input2.write(burst)

      await new Promise(r => setTimeout(r, 200))
      transport2.close()

      const okReplies = lines2.filter(m => m.result !== undefined)
      const busyReplies = lines2.filter(m => m.error?.code === -32000)
      assert.equal(okReplies.length, MAX_PENDING_REQUESTS, `expected ${MAX_PENDING_REQUESTS} accepted requests`)
      assert.equal(busyReplies.length, 6, 'expected 6 rejected -32000 busy responses')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
