import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync,
  type Stats,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { buildThemePack, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { png } from '../../../packages/engine/test/fixtures/png.ts'
import { Library } from '../src/library.ts'
import {
  MCP_COMMAND_MAX_BYTES, MCP_RECEIPT_MAX_COUNT,
  claimMcpCommand, ensureSafeMcpCommandsDir, liveStatusPath, mcpCommandsDir, mcpReceiptsDir, readMcpCommands,
  writeCommandReceipt, writeJsonAtomic, writeLiveStatus,
  type AtomicWriteFs, type LiveCommandReceipt, type LiveStatus,
} from '../src/live-bridge.ts'
import { Manager, versionFromUserAgent } from '../src/manager.ts'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const WEBP_A = new Uint8Array(Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64'))
// Distinct valid 1x1 lossless WebP bytes so SHA-256 differs from WEBP_A.
const WEBP_B = new Uint8Array(Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', 'base64'))

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function makePack(
  over: Partial<ThemeDesign> = {},
  id = 'hs-sec-demo',
  opts: { webp?: Uint8Array; pet?: boolean } = {},
): Promise<Uint8Array> {
  const design: ThemeDesign = {
    mode: 'dark', nh: 250, nc: 0.012, ah: 210, acc: 0.11, radius: 1, overrides: { light: {}, dark: {} },
    background: { fx: 0.5, fy: 0.4, zoom: 1, blur: 4, read: { light: 0.9, dark: 0.8 } },
    name: '安全测试主题', author: 'sec', license: 'cc0', version: '1.0.0', remixOf: null,
    ...(opts.pet ? { pet: { name: '安全宠', description: null, ext: 'png' as const } } : {}),
    ...over,
  }
  const files = await buildThemePack(
    design,
    { data: opts.webp ?? WEBP_A, ext: 'webp' },
    { createdAt: '2026-12-01T00:00:00Z', id, ...(opts.pet ? { pet: { data: png(64, 64) } } : {}) },
  )
  return writeZip(files)
}

function makeStatus(over: Partial<LiveStatus> = {}): LiveStatus {
  return {
    v: 1, pid: process.pid, running: true, ccHahaVersion: '0.9.0', managerVersion: '0.2.0',
    currentThemeId: null, pages: 1, verified: true, updatedAt: Date.now(), lastCommand: null,
    ...over,
  }
}

function makeReceipt(id: string, over: Partial<LiveCommandReceipt> = {}): LiveCommandReceipt {
  return {
    id, action: 'apply-theme', themeId: null, ok: true, renderVerified: true, rollback: null,
    code: null, message: 'ok', at: Date.now(),
    ...over,
  }
}

function fakeStat(kind: 'symlink' | 'file' | 'dir'): Stats {
  return {
    isSymbolicLink: () => kind === 'symlink',
    isFile: () => kind === 'file',
    isDirectory: () => kind === 'dir',
  } as unknown as Stats
}

function errno(code: string): NodeJS.ErrnoException {
  const e = new Error(code) as NodeJS.ErrnoException
  e.code = code
  return e
}

type MultiPageVerifyReply =
  | { result?: { type: 'object'; value: Record<string, unknown> }; exceptionDetails?: { text: string } }

/** Multi-window fake CDP host supporting async/parallel verifyRender and session-specific responses. */
function fakeMultiPageHost(
  sessionIds: string[],
  onVerify: (sessionId: string, payload: { id: string | null; expectCss: boolean; pictureSha256: string | null; timeoutMs: number }, callIndex: number) => MultiPageVerifyReply | Promise<MultiPageVerifyReply>,
) {
  const child = new EventEmitter() as EventEmitter & { stdio: unknown[]; kill: () => void }
  const toApp = new PassThrough()
  const fromApp = new PassThrough()
  child.stdio = [null, null, null, toApp, fromApp]
  child.kill = () => child.emit('exit', 0)
  const received: Array<{ sessionId: string; msg: Record<string, unknown> }> = []
  const verifyCalls: Array<{ sessionId: string; payload: { id: string | null; expectCss: boolean; pictureSha256: string | null; timeoutMs: number } }> = []
  let buf = ''
  let nextScript = 1
  const targetToSession = new Map(sessionIds.map((s, idx) => [`T${idx + 1}`, s]))

  toApp.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8')
    let i: number
    while ((i = buf.indexOf('\0')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i)) as { id: number; method: string; params?: Record<string, unknown>; sessionId?: string }
      buf = buf.slice(i + 1)
      if (msg.method === 'Browser.getVersion') {
        fromApp.write(JSON.stringify({ id: msg.id, result: { userAgent: 'Claude Code Haha/0.9.0 Chrome/150.0.0.0' } }) + '\0')
      } else if (msg.method === 'Target.getTargets') {
        fromApp.write(JSON.stringify({
          id: msg.id,
          result: { targetInfos: [...targetToSession.keys()].map(targetId => ({ targetId, type: 'page', attached: false })) },
        }) + '\0')
      } else if (msg.method === 'Target.attachToTarget') {
        const sid = targetToSession.get(String(msg.params?.targetId ?? '')) ?? sessionIds[0]
        fromApp.write(JSON.stringify({ id: msg.id, result: { sessionId: sid } }) + '\0')
      } else if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
        fromApp.write(JSON.stringify({ id: msg.id, result: { identifier: String(nextScript++) } }) + '\0')
      } else if (msg.method === 'Runtime.evaluate') {
        const expr = String(msg.params?.expression ?? '')
        const sid = msg.sessionId ?? sessionIds[0]
        const recvMatch = /receive\((.*)\)$/.exec(expr)
        const verifyMatch = /verifyRender\((\{.*\})\)/.exec(expr)
        if (recvMatch) {
          received.push({ sessionId: sid, msg: JSON.parse(recvMatch[1]) })
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        } else if (verifyMatch) {
          const payload = JSON.parse(verifyMatch[1])
          const idx = verifyCalls.length
          verifyCalls.push({ sessionId: sid, payload })
          void Promise.resolve(onVerify(sid, payload, idx)).then(reply => {
            fromApp.write(JSON.stringify({ id: msg.id, result: reply }) + '\0')
          })
        } else {
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        }
      } else {
        fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
      }
    }
  })

  const sendFromPage = (sessionId: string, payload: Record<string, unknown>) => {
    fromApp.write(JSON.stringify({
      method: 'Runtime.bindingCalled',
      sessionId,
      params: { name: '__ccHahaSkinSend', payload: JSON.stringify(payload), executionContextId: 10 },
    }) + '\0')
  }

  return { child, received, verifyCalls, sendFromPage, close: () => child.emit('exit', 0) }
}

function enqueueBridgeCmd(dataDir: string, cmd: Record<string, unknown>): string {
  const dir = mcpCommandsDir(dataDir)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${cmd.id}.json`)
  writeFileSync(file, JSON.stringify({ v: 1, createdAt: Date.now(), ...cmd }) + '\n')
  return file
}

async function waitUntil<T>(fn: () => T | undefined, timeoutMs = 4000): Promise<T> {
  const end = Date.now() + timeoutMs
  for (;;) {
    const v = fn()
    if (v !== undefined) return v
    if (Date.now() > end) throw new Error('timed out waiting for condition')
    await new Promise(r => setTimeout(r, 15))
  }
}

/* ── P1-1: Symlink / dangling symlink & atomic write fail-closed ──── */

describe('P1-1: live-bridge atomic write & symlink fail-closed hardening', () => {
  it('uses wx+0o600+8-byte nonce, rejects dangling symlinks, retries transient EPERM, aborts on TOCTOU symlink, and never falls back to direct write', () => {
    // 1. Dangling symlink rejected immediately (no writeFileSync, no renameSync).
    let wrote = 0
    let renamed = 0
    const danglingFs: AtomicWriteFs = {
      lstatSync: (() => fakeStat('symlink')) as unknown as typeof lstatSync,
      writeFileSync: (() => { wrote++ }) as unknown as typeof writeFileSync,
      renameSync: (() => { renamed++ }) as unknown as typeof renameSync,
      rmSync: (() => {}) as unknown as typeof rmSync,
    }
    assert.throws(() => writeJsonAtomic('/safe/live-status.json', { ok: true }, danglingFs), /symlink/i)
    assert.equal(wrote, 0)
    assert.equal(renamed, 0)

    // 2. Transient EPERM x2 -> succeeds on attempt 3, re-checking lstat before every attempt, with wx+0o600+16-hex nonce.
    let lstatCalls = 0
    let renameCalls = 0
    let tmpPath = ''
    let writeOpts: unknown = null
    const retryFs: AtomicWriteFs = {
      lstatSync: (() => { lstatCalls++; throw errno('ENOENT') }) as unknown as typeof lstatSync,
      writeFileSync: ((p: string, _c: string, opts: unknown) => { tmpPath = p; writeOpts = opts }) as unknown as typeof writeFileSync,
      renameSync: (() => {
        renameCalls++
        if (renameCalls < 3) throw errno('EPERM')
      }) as unknown as typeof renameSync,
      rmSync: (() => {}) as unknown as typeof rmSync,
    }
    writeJsonAtomic('/safe/live-status.json', { ok: true }, retryFs)
    assert.equal(renameCalls, 3)
    assert.equal(lstatCalls, 4, 'must lstat once pre-write plus once before each of the 3 rename attempts')
    assert.match(tmpPath, /\.\d+\.[0-9a-f]{16}\.tmp$/, 'tmp filename must include 8-byte (16-hex) random nonce')
    assert.deepEqual(writeOpts, { flag: 'wx', mode: 0o600 })

    // 3. TOCTOU: symlink appears between attempt 1 (EPERM) and attempt 2 -> aborts, unlinks tmp, never writes dest!
    let toctouLstats = 0
    let toctouRenames = 0
    const writtenPaths: string[] = []
    const unlinkedPaths: string[] = []
    const toctouFs: AtomicWriteFs = {
      lstatSync: (() => {
        toctouLstats++
        if (toctouLstats <= 2) throw errno('ENOENT') // pre-write + before attempt 1
        return fakeStat('symlink') // before attempt 2, attacker swapped in symlink!
      }) as unknown as typeof lstatSync,
      writeFileSync: ((p: string) => { writtenPaths.push(p) }) as unknown as typeof writeFileSync,
      renameSync: (() => { toctouRenames++; throw errno('EBUSY') }) as unknown as typeof renameSync,
      rmSync: ((p: string) => { unlinkedPaths.push(p) }) as unknown as typeof rmSync,
    }
    assert.throws(() => writeJsonAtomic('/safe/live-status.json', { ok: true }, toctouFs), /symlink/i)
    assert.equal(toctouRenames, 1, 'must stop before second rename when symlink appears')
    assert.equal(writtenPaths.length, 1, 'must NEVER fall back to writeFileSync(dest)')
    assert.equal(writtenPaths.includes('/safe/live-status.json'), false)
    assert.deepEqual(unlinkedPaths, writtenPaths, 'must unlink tmp file on failure')

    // 4. Persistent EPERM exhausts 5 attempts -> unlinks tmp and throws, NEVER writes dest!
    let persistRenames = 0
    const persistWritten: string[] = []
    const persistRemoved: string[] = []
    const persistFs: AtomicWriteFs = {
      lstatSync: (() => { throw errno('ENOENT') }) as unknown as typeof lstatSync,
      writeFileSync: ((p: string) => { persistWritten.push(p) }) as unknown as typeof writeFileSync,
      renameSync: (() => { persistRenames++; throw errno('EPERM') }) as unknown as typeof renameSync,
      rmSync: ((p: string) => { persistRemoved.push(p) }) as unknown as typeof rmSync,
    }
    assert.throws(() => writeJsonAtomic('/safe/live-status.json', { ok: true }, persistFs), /EPERM/)
    assert.equal(persistRenames, 5)
    assert.equal(persistWritten.length, 1)
    assert.equal(persistWritten.includes('/safe/live-status.json'), false)
    assert.deepEqual(persistRemoved, persistWritten)
  })

  it('rejects non-regular files and non-directory bridge paths on real filesystem without leaving orphan tmp files', () => {
    const base = mkdtempSync(join(tmpdir(), 'skin-sec-fs-'))
    try {
      // Directory at live-status.json -> throws, zero .tmp left behind
      const d1 = join(base, 'case-dir-status')
      mkdirSync(liveStatusPath(d1), { recursive: true })
      assert.throws(() => writeLiveStatus(d1, makeStatus()), /non-regular/i)
      assert.deepEqual(readdirSync(d1).filter(n => n.endsWith('.tmp')), [])

      // Directory at mcp-receipts/<id>.json -> throws, zero .tmp left behind
      const d2 = join(base, 'case-dir-receipt')
      const badReceiptDir = join(mcpReceiptsDir(d2), 'aaaaaaaaaaaaaaaa.json')
      mkdirSync(badReceiptDir, { recursive: true })
      assert.throws(() => writeCommandReceipt(d2, makeReceipt('aaaaaaaaaaaaaaaa')), /non-regular/i)
      assert.deepEqual(readdirSync(mcpReceiptsDir(d2)).filter(n => n.endsWith('.tmp')), [])
      assert.equal(lstatSync(badReceiptDir).isDirectory(), true, 'refused target directory is not clobbered')

      // Regular file where dataDir / mcp-commands / mcp-receipts directory expected -> fails closed
      const fileAsDataDir = join(base, 'not-a-dir')
      writeFileSync(fileAsDataDir, 'sentinel')
      assert.throws(() => writeLiveStatus(fileAsDataDir, makeStatus()))
      assert.throws(() => writeCommandReceipt(fileAsDataDir, makeReceipt('bbbbbbbbbbbbbbbb')))
      assert.throws(() => ensureSafeMcpCommandsDir(fileAsDataDir))
      assert.deepEqual(readMcpCommands(fileAsDataDir), [])

      const d3 = join(base, 'case-file-subdirs')
      mkdirSync(d3, { recursive: true })
      writeFileSync(mcpCommandsDir(d3), 'file')
      writeFileSync(mcpReceiptsDir(d3), 'file')
      assert.throws(() => ensureSafeMcpCommandsDir(d3))
      assert.throws(() => writeCommandReceipt(d3, makeReceipt('cccccccccccccccc')))
      assert.deepEqual(readMcpCommands(d3), [])

      // Real OS symlink / junction check when permitted by the host OS/sandbox.
      const symBase = join(base, 'case-real-sym')
      mkdirSync(symBase, { recursive: true })
      const victimDir = join(base, 'victim-dir')
      mkdirSync(victimDir, { recursive: true })
      const victimFile = join(victimDir, 'secret.txt')
      writeFileSync(victimFile, 'UNTOUCHED')
      let junctionOk = false
      try {
        symlinkSync(victimDir, join(symBase, 'mcp-receipts'), process.platform === 'win32' ? 'junction' : 'dir')
        junctionOk = true
      } catch { /* sandbox may restrict reparse points */ }
      if (junctionOk) {
        assert.throws(() => writeCommandReceipt(symBase, makeReceipt('dddddddddddddddd')), /symlink/i)
        assert.equal(existsSync(join(victimDir, 'dddddddddddddddd.json')), false)
      }
      let fileSymOk = false
      try {
        symlinkSync(victimFile, liveStatusPath(symBase), 'file')
        fileSymOk = true
      } catch { /* Windows without Dev Mode */ }
      if (fileSymOk) {
        assert.throws(() => writeLiveStatus(symBase, makeStatus()), /symlink/i)
        assert.equal(readFileSync(victimFile, 'utf8'), 'UNTOUCHED')
      }
      let danglingOk = false
      const d4 = join(base, 'case-dangling')
      mkdirSync(d4, { recursive: true })
      const missingTarget = join(victimDir, 'never-create.json')
      try {
        symlinkSync(missingTarget, liveStatusPath(d4), 'file')
        danglingOk = true
      } catch { /* Windows without Dev Mode */ }
      if (danglingOk) {
        assert.throws(() => writeLiveStatus(d4, makeStatus()), /symlink/i)
        assert.equal(existsSync(missingTarget), false, 'dangling symlink target must never be created')
      }
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})

/* ── P1-8 & P3: pruneReceipts DoS, directory-named .json, orphan .tmp ── */

describe('P1-8 & P3: receipt/command DoS caps, directory-named .json, and orphan .tmp pruning', () => {
  it('unlinks oversized receipts, removes directory-named .json entries safely, prunes old .tmp only, and caps receipts at 50', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skin-sec-dos-'))
    try {
      const now = 1_760_000_000_000
      const cmdDir = mcpCommandsDir(dir)
      const rcptDir = mcpReceiptsDir(dir)
      mkdirSync(cmdDir, { recursive: true })
      mkdirSync(rcptDir, { recursive: true })

      // 1. Directory named x.json (with nested file) inside mcp-commands/ & mcp-receipts/
      const badCmdDir = join(cmdDir, 'dir-cmd.json')
      mkdirSync(badCmdDir, { recursive: true })
      writeFileSync(join(badCmdDir, 'nested.txt'), 'x')
      const badRcptDir = join(rcptDir, 'dir-rcpt.json')
      mkdirSync(badRcptDir, { recursive: true })
      writeFileSync(join(badRcptDir, 'nested.txt'), 'x')

      // Valid command alongside dir-cmd.json + old/fresh .tmp files
      const validCmdFile = join(cmdDir, 'valid.json')
      writeFileSync(validCmdFile, JSON.stringify({ v: 1, id: '0123456789abcdef', action: 'preview-theme', themeId: null, createdAt: now }))
      const oldCmdTmp = join(cmdDir, 'stale.1.tmp')
      const freshCmdTmp = join(cmdDir, 'active.2.tmp')
      writeFileSync(oldCmdTmp, 'stale')
      writeFileSync(freshCmdTmp, 'active')
      utimesSync(oldCmdTmp, new Date(now - 120_000), new Date(now - 120_000))
      utimesSync(freshCmdTmp, new Date(now - 5_000), new Date(now - 5_000))

      const cmds = readMcpCommands(dir, now)
      assert.equal(cmds.length, 1)
      assert.equal(cmds[0].id, '0123456789abcdef')
      assert.equal(existsSync(badCmdDir), false, 'directory-named .json in mcp-commands must be removed recursively')
      assert.equal(existsSync(oldCmdTmp), false, 'orphan .tmp > 60s in mcp-commands must be pruned')
      assert.equal(existsSync(freshCmdTmp), true, 'fresh in-flight .tmp in mcp-commands must be preserved')
      assert.equal(claimMcpCommand(validCmdFile), true)
      assert.equal(claimMcpCommand(validCmdFile), false, 'second claim must return false')

      // 2. Oversized receipt (> 16 KB) + 65 receipts (exceeding hard cap 50) + old/fresh .tmp files
      const hugeRcpt = join(rcptDir, 'ff'.repeat(8) + '.json')
      writeFileSync(hugeRcpt, 'X'.repeat(MCP_COMMAND_MAX_BYTES + 4096))
      const oldRcptTmp = join(rcptDir, 'orphan.99.tmp')
      const freshRcptTmp = join(rcptDir, 'writing.100.tmp')
      writeFileSync(oldRcptTmp, 'old')
      writeFileSync(freshRcptTmp, 'fresh')
      utimesSync(oldRcptTmp, new Date(now - 120_000), new Date(now - 120_000))
      utimesSync(freshRcptTmp, new Date(now - 5_000), new Date(now - 5_000))

      for (let i = 0; i < 65; i++) {
        const id = (i + 1).toString(16).padStart(16, '0')
        const p = join(rcptDir, `${id}.json`)
        // Make the oldest 16 invalid JSON; since they fall outside the 49 newest by mtimeMs, they are unlinked directly without parse errors.
        const body = i < 16 ? '{not-json' : JSON.stringify(makeReceipt(id, { at: now - (65 - i) * 1000 }))
        writeFileSync(p, body)
        const ts = new Date(now - (65 - i) * 1000)
        utimesSync(p, ts, ts)
      }

      const newId = 'aaaaaaaaaaaaaaaa'
      writeCommandReceipt(dir, makeReceipt(newId, { at: now }), now)
      assert.equal(existsSync(badRcptDir), false, 'directory-named .json in mcp-receipts must be removed recursively')
      assert.equal(existsSync(hugeRcpt), false, 'oversized receipt must be unlinked immediately without reading')
      assert.equal(existsSync(oldRcptTmp), false, 'orphan .tmp > 60s in mcp-receipts must be pruned')
      assert.equal(existsSync(freshRcptTmp), true, 'fresh .tmp in mcp-receipts must be preserved')

      const remainingJson = readdirSync(rcptDir).filter(n => n.endsWith('.json'))
      assert.equal(remainingJson.length, MCP_RECEIPT_MAX_COUNT, 'receipt count must be hard-capped at 50')
      assert.equal(remainingJson.includes(`${newId}.json`), true)
      assert.equal(remainingJson.includes('0000000000000001.json'), false, 'oldest receipts pruned')
      assert.equal(remainingJson.includes('0000000000000041.json'), true, 'newest receipts kept')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

/* ── P1-2, P2-1 & P3: Stale Library.#cache, safe installPet, setTweaks guard ── */

describe('P1-2, P2-1 & P3: stale Library cache reload, safe installPet, and setTweaks guard', () => {
  it('refuses invalid theme IDs in Library.setTweaks without mutating settings.json', () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-tweaks-'))
    try {
      const lib = new Library({ dataDir, officialDir: null })
      for (const badId of ['', '../evil', 'a/b', '__proto__', 'constructor', 'UPPER', 'bad id']) {
        assert.equal(lib.setTweaks(badId, { surface: -0.2 }), null, `must reject invalid id: ${badId}`)
      }
      assert.equal(existsSync(lib.settingsFile), false, 'rejected setTweaks must not write settings.json')
      const valid = lib.setTweaks('official-dawn', { surface: -0.15 })
      assert.ok(valid && valid.surface === -0.15)
    } finally {
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('hardens Library.installPet against non-dir/symlinked roots and performs safe backup swap on re-install', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-pet-data-'))
    const base = mkdtempSync(join(tmpdir(), 'skin-sec-pet-root-'))
    try {
      const lib = new Library({ dataDir, officialDir: null })
      const packV1 = await makePack({ name: '宠一', pet: { name: '小一', description: null, ext: 'png' } }, 'hs-pet-sec', { pet: true })
      assert.equal((await lib.import(packV1)).ok, true)

      // 1. Regular file as root or ancestor -> pet-folder
      const fileRoot = join(base, 'file-root')
      writeFileSync(fileRoot, 'not-a-dir')
      assert.deepEqual(await lib.installPet('hs-pet-sec', fileRoot), { ok: false, code: 'pet-folder' })
      assert.deepEqual(await lib.installPet('hs-pet-sec', join(fileRoot, 'sub', 'pets')), { ok: false, code: 'pet-folder' })

      // 2. Regular file at target pet folder -> pet-folder
      const okRoot = join(base, 'pets')
      mkdirSync(okRoot, { recursive: true })
      const petDir = join(okRoot, 'theme-hs-pet-sec')
      writeFileSync(petDir, 'rogue-file')
      assert.deepEqual(await lib.installPet('hs-pet-sec', okRoot), { ok: false, code: 'pet-folder' })
      rmSync(petDir)

      // 3. Initial install + re-install atomic backup swap leaves zero .tmp/.bak.tmp artifacts
      const r1 = await lib.installPet('hs-pet-sec', okRoot)
      assert.deepEqual(r1, { ok: true, name: '小一', folder: 'theme-hs-pet-sec' })
      const packV2 = await makePack({ name: '宠二', pet: { name: '小二', description: null, ext: 'png' } }, 'hs-pet-sec', { pet: true })
      assert.equal((await lib.import(packV2)).ok, true)
      const r2 = await lib.installPet('hs-pet-sec', okRoot)
      assert.deepEqual(r2, { ok: true, name: '小二', folder: 'theme-hs-pet-sec' })
      const manifest = JSON.parse(readFileSync(join(petDir, 'pet.json'), 'utf8'))
      assert.equal(manifest.displayName, '小二')
      assert.deepEqual(readdirSync(okRoot), ['theme-hs-pet-sec'], 'no leftover .tmp or .bak.tmp dirs')

      // 4. Symlinked parent/root rejected when OS permits creating junctions/symlinks.
      const victim = join(base, 'victim-pets')
      mkdirSync(victim, { recursive: true })
      const linkParent = join(base, 'link-parent')
      let linked = false
      try {
        symlinkSync(victim, linkParent, process.platform === 'win32' ? 'junction' : 'dir')
        linked = true
      } catch { /* sandbox restricts reparse points */ }
      if (linked) {
        assert.deepEqual(await lib.installPet('hs-pet-sec', linkParent), { ok: false, code: 'pet-folder' })
        assert.deepEqual(await lib.installPet('hs-pet-sec', join(linkParent, 'nested', 'pets')), { ok: false, code: 'pet-folder' })
        assert.deepEqual(readdirSync(victim), [], 'must never create dirs or write inside symlinked target')
      }
    } finally {
      rmSync(dataDir, { recursive: true, force: true })
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('reloads Library cache before MCP apply-theme, preview-theme, set-tweaks, and install-pet so v2 packs on disk replace stale v1 cache', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-stale-'))
    const petsRoot = join(mkdtempSync(join(tmpdir(), 'skin-sec-stale-pets-')), 'pets')
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes'), petsRoot })
    const packV1 = await makePack(
      { name: '版本一', version: '1.0.0', overrides: { light: { ac: '#112233' }, dark: { ac: '#112233' } } },
      'hs-live-upgrade',
      { webp: WEBP_A, pet: false },
    )
    const packV2 = await makePack(
      { name: '版本二', version: '2.0.0', overrides: { light: { ac: '#ee3377' }, dark: { ac: '#ee3377' } }, pet: { name: '二代宠', description: null, ext: 'png' } },
      'hs-live-upgrade',
      { webp: WEBP_B, pet: true },
    )
    assert.equal((await lib.import(packV1)).ok, true)
    // Warm cache with v1.
    const cachedV1 = await lib.get('hs-live-upgrade')
    assert.equal(cachedV1?.entry.version, '1.0.0')
    assert.equal(cachedV1?.pet, null)

    const host = fakeMultiPageHost(['S1'], (_sid, expected) => ({
      result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: true, styleBytes: 1024, rootMatched: true, pictureOk: true, reason: null } },
    }))
    const mgr = new Manager({
      app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {},
      spawnImpl: (() => host.child) as never, verifyRenderTimeoutMs: 500,
    })
    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      host.sendFromPage('S1', { t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      // Simulate MCP writing v2 directly to disk WITHOUT touching Manager's in-memory Library instance.
      writeFileSync(join(lib.themesDir, 'hs-live-upgrade.zip'), packV2)

      // 1. preview-theme must broadcast v2 CSS (#EE3377) and v2 picture SHA-256.
      enqueueBridgeCmd(dataDir, { id: '0000000000000011', action: 'preview-theme', themeId: 'hs-live-upgrade' })
      await mgr.processMcpCommands()
      const previewMsg = host.received.findLast(r => r.msg.t === 'theme' && r.msg.preview === true)?.msg as { css?: string; picture?: { sha256: string } }
      assert.match(previewMsg?.css ?? '', /#EE3377/i)
      assert.equal(previewMsg?.picture?.sha256, sha256(WEBP_B))

      // 2. apply-theme must verify v2 picture SHA-256 (not stale v1!).
      enqueueBridgeCmd(dataDir, { id: '0000000000000012', action: 'apply-theme', themeId: 'hs-live-upgrade' })
      await mgr.processMcpCommands()
      const rApply = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000012.json'), 'utf8')) as LiveCommandReceipt
      assert.equal(rApply.ok, true)
      assert.equal(host.verifyCalls.at(-1)?.payload.pictureSha256, sha256(WEBP_B))

      // 3. install-pet must pick up v2's newly added pet (v1 had no pet!).
      enqueueBridgeCmd(dataDir, { id: '0000000000000013', action: 'install-pet', themeId: 'hs-live-upgrade' })
      await mgr.processMcpCommands()
      const rPet = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000013.json'), 'utf8')) as LiveCommandReceipt
      assert.equal(rPet.ok, true)
      assert.equal(lib.petInstalled('hs-live-upgrade', petsRoot), true)
    } finally {
      mgr.stop()
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
      rmSync(join(petsRoot, '..'), { recursive: true, force: true })
    }
  })
})

/* ── P1-3 & P1-4: Single-flight MCP drain race & theme op mutex ───── */

describe('P1-3 & P1-4: concurrent MCP drain single-flight & theme op mutual exclusion', () => {
  it('executes each MCP command strictly once under concurrent processMcpCommands calls + mid-flight arrival', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-drain-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    const executedIds: string[] = []
    const host = fakeMultiPageHost(['S1'], async (_sid, expected) => {
      await new Promise(r => setTimeout(r, 35))
      executedIds.push(String(expected.id))
      return { result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: Boolean(expected.id), styleBytes: 512, rootMatched: true, pictureOk: true, reason: null } } }
    })
    const mgr = new Manager({
      app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {},
      spawnImpl: (() => host.child) as never, verifyRenderTimeoutMs: 500,
    })
    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      host.sendFromPage('S1', { t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      const now = Date.now()
      const writeAt = (id: string, themeId: string | null, delta: number) => {
        const dir = mcpCommandsDir(dataDir)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, `${id}.json`), JSON.stringify({ v: 1, id, action: 'apply-theme', themeId, createdAt: now + delta }) + '\n')
      }
      writeAt('0000000000000101', 'official-dawn', 0)
      writeAt('0000000000000102', 'official-harbor', 10)
      writeAt('0000000000000103', 'official-ink', 20)

      // Fire 6 concurrent drains and drop a 4th command while draining.
      const drains = Array.from({ length: 6 }, () => mgr.processMcpCommands())
      setTimeout(() => {
        writeAt('0000000000000104', null, 30)
        void mgr.processMcpCommands()
      }, 20)
      await Promise.all(drains)
      await mgr.processMcpCommands()

      assert.deepEqual(executedIds, ['official-dawn', 'official-harbor', 'official-ink', 'null'])
      for (const id of ['0000000000000101', '0000000000000102', '0000000000000103', '0000000000000104']) {
        const r = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), `${id}.json`), 'utf8')) as LiveCommandReceipt
        assert.equal(r.ok, true)
      }
      assert.deepEqual(readdirSync(mcpCommandsDir(dataDir)), [])
    } finally {
      mgr.stop()
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('suppresses UI hover preview, MCP preview-theme, and schedule #tick while verifyRender is in flight, and serializes concurrent theme ops', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-mutex-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    lib.setSchedule({ on: true, day: 'official-dawn', night: 'official-vermilion', dayAt: '07:00', nightAt: '19:00' })

    let releaseVerify: (() => void) | null = null
    let markVerifyStarted: () => void = () => {}
    const verifyBegun = new Promise<void>(r => { markVerifyStarted = r })

    const host = fakeMultiPageHost(['S1'], async (_sid, expected) => {
      if (expected.id === 'official-harbor') {
        markVerifyStarted()
        await new Promise<void>(r => { releaseVerify = r })
      }
      return { result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: true, styleBytes: 1024, rootMatched: true, pictureOk: true, reason: null } } }
    })

    const mgr = new Manager({
      app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {},
      spawnImpl: (() => host.child) as never, verifyRenderTimeoutMs: 1500,
    })
    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      host.sendFromPage('S1', { t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      // Kick off MCP apply-theme -> blocks inside verifyRender for official-harbor.
      enqueueBridgeCmd(dataDir, { id: '0000000000000201', action: 'apply-theme', themeId: 'official-harbor' })
      const applyPromise = mgr.processMcpCommands()
      await verifyBegun

      const previewsBefore = host.received.filter(r => r.msg.t === 'theme' && r.msg.preview === true).length
      const themesBefore = host.received.filter(r => r.msg.t === 'theme').length

      // 1. UI hover preview arrives during verifyRender -> must be suppressed.
      host.sendFromPage('S1', { t: 'preview', id: 'official-ink' })
      // 2. Schedule tick arrives during verifyRender -> must be suppressed.
      await mgr.tick(new Date(2026, 11, 1, 22, 0))
      // 3. UI use arrives during verifyRender -> must wait in #themeOpQueue until apply-theme finishes!
      host.sendFromPage('S1', { t: 'use', id: 'official-ink' })
      await new Promise(r => setTimeout(r, 40))

      assert.equal(host.received.filter(r => r.msg.t === 'theme' && r.msg.preview === true).length, previewsBefore, 'UI preview must be suppressed while verifyRender is in flight')
      assert.equal(host.received.filter(r => r.msg.t === 'theme').length, themesBefore, 'queued UI use & tick must NOT broadcast while verifyRender is in flight')
      assert.equal(mgr.currentId, 'official-harbor', 'currentId must remain official-harbor until verify finishes')

      // Release verifyRender -> apply-theme succeeds, THEN queued UI use switches to official-ink!
      releaseVerify!()
      await applyPromise
      const rApply = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000201.json'), 'utf8')) as LiveCommandReceipt
      assert.equal(rApply.ok, true)
      assert.equal(rApply.renderVerified, true)

      await waitUntil(() => (mgr.currentId === 'official-ink' ? true : undefined))
      assert.equal(mgr.currentId, 'official-ink')
    } finally {
      mgr.stop()
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('suppresses MCP preview-theme with code: busy while a UI import verifyRender is in flight', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-mcp-busy-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    const zip = await makePack({ name: '导入并发测试' }, 'hs-busy-imp')
    let releaseVerify: (() => void) | null = null
    let markVerify: () => void = () => {}
    const verifyBegun = new Promise<void>(r => { markVerify = r })
    const host = fakeMultiPageHost(['S1'], async (_sid, expected) => {
      if (expected.id === 'hs-busy-imp') {
        markVerify()
        await new Promise<void>(r => { releaseVerify = r })
      }
      return { result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: true, styleBytes: 512, rootMatched: true, pictureOk: true, reason: null } } }
    })
    const mgr = new Manager({
      app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {},
      spawnImpl: (() => host.child) as never, verifyRenderTimeoutMs: 1500,
    })
    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      host.sendFromPage('S1', { t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      host.sendFromPage('S1', { t: 'import', data: Buffer.from(zip).toString('base64') })
      await verifyBegun

      enqueueBridgeCmd(dataDir, { id: '0000000000000255', action: 'preview-theme', themeId: 'official-ink' })
      await mgr.processMcpCommands()
      const busyRcpt = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000255.json'), 'utf8')) as LiveCommandReceipt
      assert.equal(busyRcpt.ok, false)
      assert.equal(busyRcpt.code, 'busy')
      assert.equal(host.received.some(r => r.msg.t === 'theme' && r.msg.preview === true), false)

      releaseVerify!()
      const impRes = await waitUntil(() => host.received.findLast(r => r.msg.t === 'result' && r.msg.op === 'import')?.msg)
      assert.equal(impRes.ok, true)
      assert.equal(impRes.verified, true)
    } finally {
      mgr.stop()
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})

/* ── P1-5 & P2-5: Pet window, partial legacy, parallel verify, rollback verdict ── */

describe('P1-5 & P2-5: multi-window pet/legacy verification, parallel deadline, and rollback verdict', () => {
  it('passes with main+pet windows, fails no-main-window with pet-only, flags partial legacy, and never reports rollback: verified on skipped legacy', async () => {
    // Case A: 1 main window + 1 pet window -> verified ok!
    {
      const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-petwin-'))
      const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
      const host = fakeMultiPageHost(['MAIN', 'PET'], (sid, expected) => {
        if (sid === 'PET') {
          return { result: { type: 'object', value: { ok: true, skipped: 'pet-window', renderedId: null, styleMounted: false, styleBytes: 0, rootMatched: true, pictureOk: true, reason: null } } }
        }
        return { result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: true, styleBytes: 800, rootMatched: true, pictureOk: true, reason: null } } }
      })
      const mgr = new Manager({ app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {}, spawnImpl: (() => host.child) as never, verifyRenderTimeoutMs: 500 })
      const running = mgr.run()
      try {
        await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
        host.sendFromPage('MAIN', { t: 'hello', lang: 'zh' })
        host.sendFromPage('PET', { t: 'hello', lang: 'zh' })
        await new Promise(r => setTimeout(r, 40))

        enqueueBridgeCmd(dataDir, { id: '0000000000000301', action: 'apply-theme', themeId: 'official-dawn' })
        await mgr.processMcpCommands()
        const r = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000301.json'), 'utf8')) as LiveCommandReceipt
        assert.equal(r.ok, true)
        assert.equal(r.renderVerified, true)
        assert.equal(mgr.currentId, 'official-dawn')
      } finally {
        mgr.stop(); host.close(); await running; rmSync(dataDir, { recursive: true, force: true })
      }
    }

    // Case B: Pet window ONLY (zero main windows) -> must fail with no-main-window, never false-positive ok!
    {
      const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-petonly-'))
      const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
      const host = fakeMultiPageHost(['PET'], () => ({
        result: { type: 'object', value: { ok: true, skipped: 'pet-window', renderedId: null, styleMounted: false, styleBytes: 0, rootMatched: true, pictureOk: true, reason: null } },
      }))
      const mgr = new Manager({ app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {}, spawnImpl: (() => host.child) as never, verifyRenderTimeoutMs: 500 })
      const running = mgr.run()
      try {
        await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
        host.sendFromPage('PET', { t: 'hello', lang: 'zh' })
        await new Promise(r => setTimeout(r, 40))

        enqueueBridgeCmd(dataDir, { id: '0000000000000302', action: 'apply-theme', themeId: 'official-dawn' })
        await mgr.processMcpCommands()
        const r = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000302.json'), 'utf8')) as LiveCommandReceipt
        assert.equal(r.ok, false)
        assert.equal(r.renderVerified, false)
        assert.match(r.message, /no-main-window/)
        assert.equal(r.rollback, 'unconfirmed')
      } finally {
        mgr.stop(); host.close(); await running; rmSync(dataDir, { recursive: true, force: true })
      }
    }

    // Case C: Partial legacy (1 main + 1 legacy `{}`) -> skippedLegacy: true -> renderVerified: false AND rollback: 'unconfirmed'!
    {
      const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-partleg-'))
      const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
      lib.setCurrent('official-dawn')
      let failTarget = false
      const host = fakeMultiPageHost(['MAIN', 'LEGACY'], (sid, expected) => {
        if (sid === 'LEGACY') return {} // legacy host returns no result object
        if (failTarget && expected.id === 'official-ink') {
          return { result: { type: 'object', value: { ok: false, reason: 'style-missing' } } }
        }
        return { result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: true, styleBytes: 800, rootMatched: true, pictureOk: true, reason: null } } }
      })
      const mgr = new Manager({ app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {}, spawnImpl: (() => host.child) as never, verifyRenderTimeoutMs: 500 })
      const running = mgr.run()
      try {
        await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
        host.sendFromPage('MAIN', { t: 'hello', lang: 'zh' })
        host.sendFromPage('LEGACY', { t: 'hello', lang: 'zh' })
        await new Promise(r => setTimeout(r, 40))

        // Happy path with partial legacy must NOT falsely claim renderVerified: true.
        enqueueBridgeCmd(dataDir, { id: '0000000000000303', action: 'apply-theme', themeId: 'official-harbor' })
        await mgr.processMcpCommands()
        const rPartial = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000303.json'), 'utf8')) as LiveCommandReceipt
        assert.equal(rPartial.ok, true)
        assert.equal(rPartial.renderVerified, false, 'partial legacy window must set skippedLegacy: true -> renderVerified: false')

        // Failing target rolls back, but because LEGACY skips verify, rollback MUST be 'unconfirmed' (never 'verified'!).
        failTarget = true
        enqueueBridgeCmd(dataDir, { id: '0000000000000304', action: 'apply-theme', themeId: 'official-ink' })
        await mgr.processMcpCommands()
        const rRb = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000304.json'), 'utf8')) as LiveCommandReceipt
        assert.equal(rRb.ok, false)
        assert.equal(rRb.rollback, 'unconfirmed', 'skipped legacy rollback verification must NEVER report verified')
        assert.equal(rRb.code, 'rollback-unconfirmed')
      } finally {
        mgr.stop(); host.close(); await running; rmSync(dataDir, { recursive: true, force: true })
      }
    }
  })

  it('runs multi-window verifyRender in parallel with a shared deadline rather than sequential multiplication', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-parallel-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    const host = fakeMultiPageHost(['S1', 'S2', 'S3', 'S4'], async (_sid, expected) => {
      await new Promise(r => setTimeout(r, 120))
      return { result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: true, styleBytes: 512, rootMatched: true, pictureOk: true, reason: null } } }
    })
    const mgr = new Manager({ app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {}, spawnImpl: (() => host.child) as never, verifyRenderTimeoutMs: 1000 })
    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      for (const sid of ['S1', 'S2', 'S3', 'S4']) host.sendFromPage(sid, { t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      enqueueBridgeCmd(dataDir, { id: '0000000000000355', action: 'apply-theme', themeId: 'official-dawn' })
      const t0 = Date.now()
      await mgr.processMcpCommands()
      const elapsed = Date.now() - t0
      const r = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000355.json'), 'utf8')) as LiveCommandReceipt
      assert.equal(r.ok, true)
      assert.equal(r.renderVerified, true)
      assert.ok(elapsed < 380, `4 parallel 120ms windows should finish well under sequential 480ms (took ${elapsed}ms)`)
    } finally {
      mgr.stop(); host.close(); await running; rmSync(dataDir, { recursive: true, force: true })
    }
  })
})

/* ── P1-6 & P3: Heartbeat, versionFromUserAgent, safe error messages ─ */

describe('P1-6 & P3: live-status heartbeat, versionFromUserAgent, and sanitized error receipts', () => {
  it('refreshes live-status.json updatedAt periodically while running and stops cleanly on stop()', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-hb-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    const host = fakeMultiPageHost(['S1'], (_sid, expected) => ({
      result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: true, styleBytes: 512, rootMatched: true, pictureOk: true, reason: null } },
    }))
    const mgr = new Manager({
      app: 'fake-cc-haha', library: lib, log: () => {}, openFolder: () => {},
      spawnImpl: (() => host.child) as never, liveHeartbeatMs: 40,
    })
    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      const first = JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8')) as LiveStatus
      assert.equal(first.running, true)

      const updated = await waitUntil(() => {
        const cur = JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8')) as LiveStatus
        return cur.updatedAt > first.updatedAt ? cur : undefined
      }, 1500)
      assert.equal(updated.running, true)
      assert.ok(updated.updatedAt > first.updatedAt)
    } finally {
      mgr.stop()
      host.close()
      await running
    }
    const stopped = JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8')) as LiveStatus
    assert.equal(stopped.running, false)
    await new Promise(r => setTimeout(r, 110))
    const afterWait = JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8')) as LiveStatus
    assert.equal(afterWait.updatedAt, stopped.updatedAt, 'heartbeat timer must stop cleanly after stop()/exit')
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('matches start-of-string product versions in versionFromUserAgent and sanitizes internal errors in MCP receipts', async () => {
    assert.equal(versionFromUserAgent('Claude Code Haha/0.9.0'), '0.9.0')
    assert.equal(versionFromUserAgent('claude-code-desktop/0.8.2'), '0.8.2')
    assert.equal(versionFromUserAgent('Claude-Code-Haha/1.2.3 Chrome/150.0.0.0'), '1.2.3')

    const dataDir = mkdtempSync(join(tmpdir(), 'skin-sec-sanitize-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    const logs: string[] = []
    const host = fakeMultiPageHost(['S1'], () => ({ result: { type: 'object', value: { ok: true } } }))
    const mgr = new Manager({
      app: 'fake-cc-haha', library: lib, log: line => logs.push(line), openFolder: () => {},
      spawnImpl: (() => host.child) as never,
    })
    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      host.sendFromPage('S1', { t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      // Inject an internal error carrying a sensitive local Windows path.
      const secretPath = 'C:\\Users\\PrivateOwner\\AppData\\Local\\secret-dir\\theme.zip'
      lib.list = async () => { throw new Error(`EACCES: permission denied, open '${secretPath}'`) }

      enqueueBridgeCmd(dataDir, { id: '0000000000000401', action: 'apply-theme', themeId: 'official-dawn' })
      await mgr.processMcpCommands()

      const receipt = JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), '0000000000000401.json'), 'utf8')) as LiveCommandReceipt
      const status = JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8')) as LiveStatus
      assert.equal(receipt.ok, false)
      assert.equal(receipt.code, 'internal-error')
      assert.equal(receipt.message, 'Internal manager error')
      assert.equal(receipt.message.includes('PrivateOwner'), false)
      assert.equal(status.lastCommand?.message, 'Internal manager error')
      assert.equal(JSON.stringify(status).includes('PrivateOwner'), false)
      assert.ok(logs.some(l => l.includes('PrivateOwner')), 'diagnostic details should still be written to internal log')
    } finally {
      mgr.stop()
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})
