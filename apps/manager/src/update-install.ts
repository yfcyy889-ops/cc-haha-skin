import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { compareVersions, installedVersion, readManagerUpdate } from './update-package.ts'
import { materializeBundledLicenses } from './bundled-licenses.ts'

export type InstallProcessIdentity = {
  alive: boolean
  execPath?: string | null
  commandLine?: string | null
  startTimeMs?: number | null
}

export type InstallLockOptions = {
  pid?: number
  execPath?: string
  argv1?: string
  now?: () => number
  processStartTimeMs?: number
  inspectProcess?: (pid: number) => InstallProcessIdentity
}

type InstallLockRecord = {
  v: 1
  pid: number
  token: string
  execPath: string | null
  argv1: string | null
  startedAt: number
  processStartTimeMs: number | null
}

const YOUNG_LOCK_GRACE_MS = 2_000
export const STARTUP_ROLLBACK_GRACE_MS = 15_000

/**
 * Distinguish a real startup crash after an update from a normal exit, OS/signal termination
 * (code === null or signal !== null), or a long-running healthy session ended later by Task Manager.
 */
export function shouldRollbackAfterExit(info: {
  applied: boolean
  code: number | null
  signal: NodeJS.Signals | null
  elapsedMs: number
  graceMs?: number
}): boolean {
  const grace = info.graceMs ?? STARTUP_ROLLBACK_GRACE_MS
  return info.applied && info.code === 1 && info.signal === null && info.elapsedMs < grace
}

/** These are all under the install home; personal themes/settings are siblings. */
function paths(home: string) {
  const root = resolve(home)
  return {
    root,
    app: join(root, 'app'),
    backup: join(root, 'app.previous'),
    updates: join(root, 'updates'),
    pid: join(root, 'manager.pid'),
    managerLock: join(root, 'manager.lock'),
  }
}

function plain(path: string, directory: boolean) {
  let s
  try { s = lstatSync(path) } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e }
  if (s.isSymbolicLink() || (directory ? !s.isDirectory() : !s.isFile())) throw new Error('Update path is not a plain file or folder')
}

function prepare(home: string) {
  const p = paths(home)
  plain(p.root, true); plain(p.app, true); plain(p.backup, true); plain(p.updates, true)
  mkdirSync(p.updates, { recursive: true })
  for (const name of ['pending.json', 'pending.zip', 'result.json', 'install.lock', 'install.lock.reclaim']) plain(join(p.updates, name), false)
  return p
}

function atomic(file: string, value: string | Uint8Array) {
  const temp = `${file}.${randomUUID()}.tmp`
  try { writeFileSync(temp, value, { flag: 'wx' }); renameSync(temp, file) }
  finally { if (existsSync(temp)) rmSync(temp) }
}

function sleepSync(ms: number) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch { /* fallback if SharedArrayBuffer unavailable */ }
}

function normalizePathKey(p: string): string {
  const norm = resolve(p)
  return process.platform === 'win32' ? norm.toLowerCase() : norm
}

function defaultInspectProcess(pid: number): InstallProcessIdentity {
  if (!Number.isSafeInteger(pid) || pid <= 0) return { alive: false }
  if (pid === process.pid) {
    return {
      alive: true,
      execPath: process.execPath,
      commandLine: process.argv.join(' '),
      startTimeMs: Math.round(Date.now() - process.uptime() * 1000),
    }
  }
  try {
    process.kill(pid, 0)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ESRCH') return { alive: false }
  }
  if (process.platform === 'linux') {
    try {
      const cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0+/g, ' ').trim()
      let execPath: string | null = null
      try { execPath = readlinkSync(`/proc/${pid}/exe`) } catch { /* ignore */ }
      let startTimeMs: number | null = null
      try { startTimeMs = Math.round(statSync(`/proc/${pid}`).ctimeMs) } catch { /* ignore */ }
      return { alive: true, execPath, commandLine: cmdline || null, startTimeMs }
    } catch {
      return { alive: false }
    }
  }
  if (process.platform === 'win32') {
    try {
      const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      const out = execFileSync(
        ps,
        [
          '-NoProfile', '-NonInteractive', '-Command',
          `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue; if ($p) { $dt = $null; if ($p.CreationDate) { $dt = ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds() }; [PSCustomObject]@{ exe=$p.ExecutablePath; cmd=$p.CommandLine; start=$dt } | ConvertTo-Json -Compress }`,
        ],
        { encoding: 'utf8', timeout: 4000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
      ).trim()
      if (!out) return { alive: false }
      const info = JSON.parse(out) as { exe?: unknown; cmd?: unknown; start?: unknown }
      return {
        alive: true,
        execPath: typeof info.exe === 'string' && info.exe ? info.exe : null,
        commandLine: typeof info.cmd === 'string' && info.cmd ? info.cmd : null,
        startTimeMs: typeof info.start === 'number' && Number.isFinite(info.start) ? info.start : null,
      }
    } catch {
      return { alive: true }
    }
  }
  return { alive: true }
}

function parseLockRecord(raw: string): InstallLockRecord | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    if (parsed.v !== 1 || !Number.isSafeInteger(parsed.pid) || (parsed.pid as number) <= 0) return null
    if (typeof parsed.token !== 'string' || !parsed.token) return null
    if (typeof parsed.startedAt !== 'number' || !Number.isFinite(parsed.startedAt)) return null
    return {
      v: 1,
      pid: parsed.pid as number,
      token: parsed.token,
      execPath: typeof parsed.execPath === 'string' && parsed.execPath ? parsed.execPath : null,
      argv1: typeof parsed.argv1 === 'string' && parsed.argv1 ? parsed.argv1 : null,
      startedAt: parsed.startedAt,
      processStartTimeMs: typeof parsed.processStartTimeMs === 'number' && Number.isFinite(parsed.processStartTimeMs) ? parsed.processStartTimeMs : null,
    }
  } catch {
    return null
  }
}

function isLockHolderStillOwner(record: InstallLockRecord, info: InstallProcessIdentity): boolean {
  if (!info.alive) return false
  if (typeof info.startTimeMs === 'number' && Number.isFinite(info.startTimeMs)) {
    if (typeof record.processStartTimeMs === 'number' && Math.abs(info.startTimeMs - record.processStartTimeMs) > 5_000) {
      return false
    }
    if (info.startTimeMs > record.startedAt + 5_000) {
      return false
    }
  }
  if (info.execPath && record.execPath) {
    if (normalizePathKey(info.execPath) !== normalizePathKey(record.execPath)) return false
  }
  if (info.commandLine) {
    const cmdLower = info.commandLine.toLowerCase()
    const markers = ['start.ts', 'main.ts', 'run.ts', 'update-install.ts', 'cc-haha-skin']
    if (record.argv1) markers.push(basename(record.argv1).toLowerCase())
    if (!markers.some(m => m && cmdLower.includes(m))) return false
  }
  return true
}

/** Check whether an install lock file is currently held by an active process or still in its mid-write grace window. */
export function isInstallLockActive(updatesDir: string, opts: InstallLockOptions = {}): boolean {
  const lockFile = join(updatesDir, 'install.lock')
  plain(lockFile, false)
  let raw: string
  let lockMtimeMs: number
  try {
    raw = readFileSync(lockFile, 'utf8')
    lockMtimeMs = statSync(lockFile).mtimeMs
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
  const now = opts.now ?? Date.now
  const inspect = opts.inspectProcess ?? defaultInspectProcess
  const record = parseLockRecord(raw)
  if (record) return isLockHolderStillOwner(record, inspect(record.pid))
  // Legacy plain-PID install.lock fallback (from older clients); a complete digit-only PID is not mid-write JSON.
  const trimmed = raw.trim()
  if (/^\d+$/.test(trimmed)) {
    const legacyPid = Number(trimmed)
    if (!Number.isSafeInteger(legacyPid) || legacyPid <= 0) return false
    const info = inspect(legacyPid)
    if (!info.alive) return false
    if (info.commandLine) {
      const cmdLower = info.commandLine.toLowerCase()
      return ['start.ts', 'main.ts', 'run.ts', 'update-install', 'cc-haha-skin'].some(m => cmdLower.includes(m))
    }
    return true
  }
  // Unparseable / 0-byte lock: protect a young lock from being treated as stale mid-write.
  if (now() - lockMtimeMs < YOUNG_LOCK_GRACE_MS) return true
  return false
}

/**
 * Acquire the exclusive `updates/install.lock` via atomic `wx` JSON creation with a random token,
 * young-file grace window (never unlinking 0-byte mid-write locks), and process-identity verification.
 */
export function acquireInstallLock(updatesDir: string, opts: InstallLockOptions = {}): { ours: boolean; token?: string; release: () => void } {
  mkdirSync(updatesDir, { recursive: true })
  const lockFile = join(updatesDir, 'install.lock')
  const reclaimFile = join(updatesDir, 'install.lock.reclaim')
  plain(lockFile, false)
  plain(reclaimFile, false)
  const pid = opts.pid ?? process.pid
  const execPath = opts.execPath ?? process.execPath
  const argv1 = opts.argv1 ?? (process.argv[1] || null)
  const now = opts.now ?? Date.now
  const inspect = opts.inspectProcess ?? defaultInspectProcess
  const startedAt = now()
  const processStartTimeMs = opts.processStartTimeMs ?? (pid === process.pid ? Math.round(startedAt - process.uptime() * 1000) : startedAt)
  const token = randomBytes(16).toString('hex')
  const payload = JSON.stringify({ v: 1, pid, token, execPath, argv1, startedAt, processStartTimeMs }) + '\n'

  const makeRelease = () => {
    let released = false
    return () => {
      if (released) return
      released = true
      try {
        const cur = parseLockRecord(readFileSync(lockFile, 'utf8'))
        if (cur && cur.token === token && cur.pid === pid) rmSync(lockFile, { force: true })
      } catch { /* gone or replaced */ }
    }
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      writeFileSync(lockFile, payload, { flag: 'wx' })
      return { ours: true, token, release: makeRelease() }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }

    let raw = ''
    let lockMtimeMs = 0
    try {
      plain(lockFile, false)
      raw = readFileSync(lockFile, 'utf8')
      lockMtimeMs = statSync(lockFile).mtimeMs
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw e
    }

    const record = parseLockRecord(raw)
    if (!record) {
      const trimmed = raw.trim()
      if (/^\d+$/.test(trimmed)) {
        const legacyPid = Number(trimmed)
        if (Number.isSafeInteger(legacyPid) && legacyPid > 0) {
          const info = inspect(legacyPid)
          if (info.alive) {
            const matches = !info.commandLine || ['start.ts', 'main.ts', 'run.ts', 'update-install', 'cc-haha-skin'].some(m => info.commandLine!.toLowerCase().includes(m))
            if (matches) return { ours: false, release: () => {} }
          }
        }
      } else if (now() - lockMtimeMs < YOUNG_LOCK_GRACE_MS) {
        // Never unlink a young 0-byte or mid-write JSON lock file!
        if (attempt < 4) {
          sleepSync(20)
          continue
        }
        return { ours: false, release: () => {} }
      }
    } else {
      if (record.pid === pid && record.token !== token) {
        return { ours: false, release: () => {} }
      }
      if (isLockHolderStillOwner(record, inspect(record.pid))) {
        return { ours: false, release: () => {} }
      }
    }

    let gotReclaim = false
    try {
      writeFileSync(reclaimFile, `${pid}:${token}\n`, { flag: 'wx' })
      gotReclaim = true
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') {
        try {
          if (now() - statSync(reclaimFile).mtimeMs > 10_000) rmSync(reclaimFile, { force: true })
        } catch { /* ignore */ }
        sleepSync(20)
        continue
      }
      return { ours: false, release: () => {} }
    }
    try {
      let currentRaw = ''
      try { currentRaw = readFileSync(lockFile, 'utf8') } catch { continue }
      if (currentRaw === raw) rmSync(lockFile, { force: true })
    } finally {
      if (gotReclaim) {
        try { rmSync(reclaimFile, { force: true }) } catch { /* ignore */ }
      }
    }
  }
  return { ours: false, release: () => {} }
}

/** Recursively copy a plain (non-symlink) directory tree. */
function copyPlainTree(src: string, dst: string) {
  plain(src, true)
  mkdirSync(dst, { recursive: true })
  for (const name of readdirSync(src).sort()) {
    const from = join(src, name)
    const to = join(dst, name)
    const s = lstatSync(from)
    if (s.isSymbolicLink()) throw new Error('Update path is not a plain file or folder')
    if (s.isDirectory()) copyPlainTree(from, to)
    else if (s.isFile()) writeFileSync(to, readFileSync(from), { flag: 'wx' })
    else throw new Error('Update path is not a plain file or folder')
  }
}

export function updateResult(home: string): { status: string; version?: string } | null {
  try { const p = prepare(home); return JSON.parse(readFileSync(join(p.updates, 'result.json'), 'utf8')) } catch { return null }
}

export function pendingUpdate(home: string): { version: string; sha256: string } | null {
  try {
    const p = prepare(home)
    const v = JSON.parse(readFileSync(join(p.updates, 'pending.json'), 'utf8'))
    if (typeof v.version !== 'string' || typeof v.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.sha256)) return null
    compareVersions(v.version, v.version)
    return { version: v.version, sha256: v.sha256 }
  } catch { return null }
}

/** Saves the bytes, not an install script. It never changes the running app. */
export async function stageUpdate(home: string, bytes: Uint8Array, current: string, options: { lock?: InstallLockOptions } = {}) {
  const verified = await readManagerUpdate(bytes)
  if (compareVersions(verified.version, current) <= 0) throw new Error('The update must be newer than the installed version')
  const p = prepare(home)
  if (isInstallLockActive(p.updates, options.lock)) throw new Error('An update is being installed')
  atomic(join(p.updates, 'pending.zip'), bytes)
  atomic(join(p.updates, 'pending.json'), JSON.stringify({ version: verified.version, sha256: verified.sha256 }) + '\n')
  return { version: verified.version, sha256: verified.sha256 }
}

function aliveManager(p: ReturnType<typeof paths>, opts: InstallLockOptions = {}): boolean {
  const inspect = opts.inspectProcess ?? defaultInspectProcess
  let knownStalePid: number | null = null
  if (existsSync(p.managerLock)) {
    plain(p.managerLock, false)
    try {
      const raw = readFileSync(p.managerLock, 'utf8')
      const record = parseLockRecord(raw)
      if (record) {
        if (isLockHolderStillOwner(record, inspect(record.pid))) return true
        knownStalePid = record.pid
      } else {
        const mtime = statSync(p.managerLock).mtimeMs
        if ((opts.now ?? Date.now)() - mtime < YOUNG_LOCK_GRACE_MS) return true
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }
  try {
    plain(p.pid, false)
    const pid = Number(readFileSync(p.pid, 'utf8').trim())
    if (!Number.isSafeInteger(pid) || pid <= 0) return false
    if (knownStalePid === pid) return false
    const info = inspect(pid)
    if (!info.alive) return false
    if (pid === process.pid) return true
    if (info.commandLine) {
      const cmdLower = info.commandLine.toLowerCase()
      return ['start.ts', 'main.ts', 'run.ts', 'cc-haha-skin'].some(m => cmdLower.includes(m))
    }
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
}

export function managerIsRunning(home: string, opts: InstallLockOptions = {}) {
  return aliveManager(paths(home), opts)
}

/** Runs only before main is imported, with cc-haha closed. */
export async function applyPendingUpdate(
  home: string,
  options: { rename?: typeof renameSync; lock?: InstallLockOptions } = {},
): Promise<'none' | 'busy' | 'applied'> {
  const p = prepare(home)
  if (aliveManager(p, options.lock)) return 'busy'
  const pending = pendingUpdate(home)
  if (!pending && existsSync(p.app)) return 'none'
  const lock = acquireInstallLock(p.updates, options.lock)
  if (!lock.ours) return 'busy'
  const staging = join(p.updates, `stage-${randomUUID()}`)
  const rename = options.rename ?? renameSync
  let movedOld = false
  try {
    if (!existsSync(p.app) && existsSync(p.backup)) {
      renameSync(p.backup, p.app)
      if (existsSync(join(p.updates, 'pending.json'))) rmSync(join(p.updates, 'pending.json'))
      atomic(join(p.updates, 'result.json'), JSON.stringify({ status: 'rolled-back', version: installedVersion(p.app) }) + '\n')
      return 'none'
    }
    if (!pending) return 'none'
    const archive = await readManagerUpdate(readFileSync(join(p.updates, 'pending.zip')), { expectedHash: pending.sha256, expectedVersion: pending.version })
    if (compareVersions(archive.version, installedVersion(p.app)) <= 0) throw new Error('The update must be newer than the installed version')
    mkdirSync(staging)
    for (const [name, data] of archive.files) {
      const file = resolve(staging, ...name.split('/'))
      if (!file.startsWith(staging + sep)) throw new Error('Unsafe update path')
      mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data, { flag: 'wx' })
    }
    await materializeBundledLicenses(staging)
    // Preserve an existing local MCP server if applying an older update package that did not bundle apps/mcp.
    const stagedMcp = join(staging, 'apps', 'mcp')
    const existingMcp = join(p.app, 'apps', 'mcp')
    if (!existsSync(stagedMcp) && existsSync(existingMcp)) {
      copyPlainTree(existingMcp, stagedMcp)
    }
    plain(p.app, true); plain(p.backup, true)
    if (!existsSync(p.app)) throw new Error('The installed program is missing')
    if (existsSync(p.backup)) rmSync(p.backup, { recursive: true, force: true })
    rename(p.app, p.backup); movedOld = true
    rename(staging, p.app)
    atomic(join(p.updates, 'result.json'), JSON.stringify({ status: 'installed', version: archive.version }) + '\n')
    rmSync(join(p.updates, 'pending.json'))
    rmSync(join(p.updates, 'pending.zip'))
    return 'applied'
  } catch (e) {
    if (movedOld) {
      if (existsSync(p.app)) { plain(p.app, true); rmSync(p.app, { recursive: true, force: true }) }
      renameSync(p.backup, p.app)
    }
    atomic(join(p.updates, 'result.json'), JSON.stringify({ status: 'failed', version: pending?.version }) + '\n')
    // Do not retry a broken update on every launch. Keep the archive for diagnosis.
    if (existsSync(join(p.updates, 'pending.json'))) rmSync(join(p.updates, 'pending.json'))
    throw e
  } finally {
    if (existsSync(staging)) rmSync(staging, { recursive: true, force: true })
    lock.release()
  }
}

/** If the new entry point cannot start, a later launch can still run the old app. */
export function restorePreviousUpdate(home: string, options: { lock?: InstallLockOptions } = {}) {
  const p = prepare(home)
  const lock = acquireInstallLock(p.updates, options.lock)
  if (!lock.ours) throw new Error('An update is being installed')
  try {
    plain(p.app, true); plain(p.backup, true)
    if (!existsSync(p.backup)) return
    if (existsSync(p.app)) rmSync(p.app, { recursive: true, force: true })
    renameSync(p.backup, p.app)
    atomic(join(p.updates, 'result.json'), JSON.stringify({ status: 'rolled-back', version: installedVersion(p.app) }) + '\n')
  } finally {
    lock.release()
  }
}
