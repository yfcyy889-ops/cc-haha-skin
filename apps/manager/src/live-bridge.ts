// File-based local live bridge between the cc-haha-skin MCP server and the
// running desktop theme manager (cc-haha).
//
// Security boundary: every queued command file under `mcp-commands/` is bounded
// in size, checked for symlinks, validated field-by-field against a strict
// schema, and expired after MCP_COMMAND_TTL_MS. Receipts are written atomically
// to `mcp-receipts/<id>.json` and manager liveness/state is published to
// `live-status.json`.
import { randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync, type Stats } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isCustomThemeId } from '../../../packages/engine/src/index.ts'

export const MCP_COMMAND_TTL_MS = 60_000
export const MCP_COMMAND_MAX_QUEUE = 5
export const MCP_RECEIPT_TTL_MS = 10 * 60_000
export const MCP_RECEIPT_MAX_COUNT = 50
export const MCP_COMMAND_MAX_BYTES = 16 * 1024

const ORPHAN_TMP_TTL_MS = 60_000
const RENAME_MAX_ATTEMPTS = 5
const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

const COMMAND_ID_RE = /^[0-9a-f]{16}$/
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export type McpCommandAction =
  | 'apply-theme'
  | 'preview-theme'
  | 'set-tweaks'
  | 'set-schedule'
  | 'install-pet'

export type McpCommand =
  | { v: 1; id: string; action: 'apply-theme'; themeId: string | null; createdAt: number }
  | { v: 1; id: string; action: 'preview-theme'; themeId: string | null; createdAt: number }
  | { v: 1; id: string; action: 'set-tweaks'; themeId: string; tweaks: Record<string, unknown>; createdAt: number }
  | { v: 1; id: string; action: 'set-schedule'; schedule: Record<string, unknown>; createdAt: number }
  | { v: 1; id: string; action: 'install-pet'; themeId: string; createdAt: number }

export type QueuedMcpCommand = McpCommand & { file: string }

export type LiveCommandReceipt = {
  id: string
  action: McpCommandAction
  themeId: string | null
  ok: boolean
  renderVerified: boolean
  rollback: 'verified' | 'unconfirmed' | null
  code: string | null
  message: string
  at: number
}

export type LiveStatus = {
  v: 1
  pid: number
  running: boolean
  ccHahaVersion: string | null
  managerVersion: string | null
  currentThemeId: string | null
  pages: number
  verified: boolean
  updatedAt: number
  lastCommand: LiveCommandReceipt | null
}

export function mcpCommandsDir(dataDir: string): string {
  return join(dataDir, 'mcp-commands')
}

export function mcpReceiptsDir(dataDir: string): string {
  return join(dataDir, 'mcp-receipts')
}

export function liveStatusPath(dataDir: string): string {
  return join(dataDir, 'live-status.json')
}

/** A small object of plain values (numbers, booleans, short strings, null), as tweaks and schedules are. */
export function plainObject(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const entries = Object.entries(v as Record<string, unknown>)
  if (entries.length > 12) return null
  const out: Record<string, unknown> = {}
  for (const [k, x] of entries) {
    if (k.length === 0 || k.length > 24 || FORBIDDEN_KEYS.has(k)) return null
    if (!(x === null || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)) || (typeof x === 'string' && x.length <= 64))) {
      return null
    }
    out[k] = x
  }
  return out
}

function hasExactKeys(obj: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(obj)
  return actual.length === keys.length && keys.every(k => Object.hasOwn(obj, k))
}

/** Strictly validate an untrusted MCP live-bridge command object. */
export function parseMcpCommand(raw: unknown, now = Date.now()): McpCommand | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (r.v !== 1) return null
  if (typeof r.id !== 'string' || !COMMAND_ID_RE.test(r.id)) return null
  if (typeof r.createdAt !== 'number' || !Number.isFinite(r.createdAt) || r.createdAt <= 0) return null
  if (now - r.createdAt > MCP_COMMAND_TTL_MS || r.createdAt - now > 60_000) return null

  switch (r.action) {
    case 'apply-theme':
    case 'preview-theme': {
      if (!hasExactKeys(r, ['v', 'id', 'action', 'themeId', 'createdAt'])) return null
      if (r.themeId !== null && !isCustomThemeId(r.themeId)) return null
      return { v: 1, id: r.id, action: r.action, themeId: r.themeId as string | null, createdAt: r.createdAt }
    }
    case 'set-tweaks': {
      if (!hasExactKeys(r, ['v', 'id', 'action', 'themeId', 'tweaks', 'createdAt'])) return null
      if (!isCustomThemeId(r.themeId)) return null
      const tweaks = plainObject(r.tweaks)
      if (!tweaks) return null
      return { v: 1, id: r.id, action: 'set-tweaks', themeId: r.themeId, tweaks, createdAt: r.createdAt }
    }
    case 'set-schedule': {
      if (!hasExactKeys(r, ['v', 'id', 'action', 'schedule', 'createdAt'])) return null
      const schedule = plainObject(r.schedule)
      if (!schedule) return null
      return { v: 1, id: r.id, action: 'set-schedule', schedule, createdAt: r.createdAt }
    }
    case 'install-pet': {
      if (!hasExactKeys(r, ['v', 'id', 'action', 'themeId', 'createdAt'])) return null
      if (!isCustomThemeId(r.themeId)) return null
      return { v: 1, id: r.id, action: 'install-pet', themeId: r.themeId, createdAt: r.createdAt }
    }
    default:
      return null
  }
}

export type AtomicWriteFs = {
  lstatSync: typeof lstatSync
  writeFileSync: typeof writeFileSync
  renameSync: typeof renameSync
  rmSync: typeof rmSync
}

const DEFAULT_ATOMIC_FS: AtomicWriteFs = { lstatSync, writeFileSync, renameSync, rmSync }

function lstatOrNull(path: string, lstat: typeof lstatSync = lstatSync): Stats | null {
  try {
    return lstat(path)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw err
  }
}

function sleepSync(ms: number): void {
  if (ms <= 0) return
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    const end = Date.now() + ms
    while (Date.now() < end) { /* bounded fallback */ }
  }
}

function isOsDarwinSystemLink(p: string): boolean {
  return process.platform === 'darwin' && (p === '/var' || p === '/tmp' || p === '/etc')
}

function ensureSafeDir(path: string, createRecursive = true): void {
  const resolved = resolve(path)
  const missing: string[] = []
  let cur = resolved
  while (true) {
    const st = lstatOrNull(cur)
    if (st !== null) {
      if (st.isSymbolicLink()) {
        if (cur === resolved || !isOsDarwinSystemLink(cur)) {
          throw new Error('Refusing to use symlinked or non-directory live-bridge path')
        }
      } else if (!st.isDirectory()) {
        throw new Error('Refusing to use symlinked or non-directory live-bridge path')
      }
    } else {
      missing.push(cur)
    }
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  if (!missing.length) return
  if (!createRecursive && missing.length > 1) {
    throw new Error('Parent live-bridge directory does not exist')
  }
  for (const seg of missing.reverse()) {
    try {
      mkdirSync(seg, { mode: 0o700 })
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') throw err
    }
    const after = lstatSync(seg)
    if (after.isSymbolicLink() || !after.isDirectory()) {
      throw new Error('Refusing to use symlinked or non-directory live-bridge path')
    }
  }
}

function assertNotSymlinkFile(dest: string, lstat: typeof lstatSync = lstatSync): void {
  const st = lstatOrNull(dest, lstat)
  if (st === null) return
  if (st.isSymbolicLink()) {
    throw new Error('Refusing to overwrite symlinked file')
  }
  if (!st.isFile()) {
    throw new Error('Refusing to overwrite non-regular file')
  }
}

function safeRemoveEntry(file: string, st: Stats): void {
  if (st.isSymbolicLink()) {
    rmSync(file, { force: true })
  } else if (st.isDirectory()) {
    rmSync(file, { recursive: true, force: true })
  } else {
    rmSync(file, { force: true })
  }
}

export function writeJsonAtomic(dest: string, value: unknown, fsOps: AtomicWriteFs = DEFAULT_ATOMIC_FS): void {
  assertNotSymlinkFile(dest, fsOps.lstatSync)
  const content = JSON.stringify(value, null, 2) + '\n'
  const tmp = `${dest}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`
  fsOps.writeFileSync(tmp, content, { flag: 'wx', mode: 0o600 })
  try {
    let lastErr: unknown
    for (let attempt = 1; attempt <= RENAME_MAX_ATTEMPTS; attempt++) {
      assertNotSymlinkFile(dest, fsOps.lstatSync)
      try {
        fsOps.renameSync(tmp, dest)
        return
      } catch (err) {
        lastErr = err
        const code = (err as NodeJS.ErrnoException)?.code
        if (attempt < RENAME_MAX_ATTEMPTS && code && RENAME_RETRY_CODES.has(code)) {
          sleepSync(attempt * 5)
          continue
        }
        throw err
      }
    }
    throw lastErr
  } catch (err) {
    try { fsOps.rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw err
  }
}

/** Validate `dataDir` and `mcp-commands` before creating/watching them (fails closed on symlinks/non-dirs). */
export function ensureSafeMcpCommandsDir(dataDir: string): string {
  ensureSafeDir(dataDir, true)
  const dir = mcpCommandsDir(dataDir)
  ensureSafeDir(dir, false)
  return dir
}

/** Remove expired, malformed, symlinked, or oversized command files and return valid queued commands oldest-first (capped at MCP_COMMAND_MAX_QUEUE). */
export function readMcpCommands(dataDir: string, now = Date.now()): QueuedMcpCommand[] {
  try {
    const resolvedDataDir = resolve(dataDir)
    let cur = resolvedDataDir
    while (true) {
      const st = lstatOrNull(cur)
      if (!st) return []
      if (st.isSymbolicLink()) {
        if (cur === resolvedDataDir || !isOsDarwinSystemLink(cur)) return []
      } else if (!st.isDirectory()) {
        return []
      }
      const parent = dirname(cur)
      if (parent === cur) break
      cur = parent
    }
    const dirSt = lstatOrNull(mcpCommandsDir(dataDir))
    if (!dirSt || dirSt.isSymbolicLink() || !dirSt.isDirectory()) return []
  } catch {
    return []
  }
  const dir = mcpCommandsDir(dataDir)
  const items: QueuedMcpCommand[] = []
  for (const name of readdirSync(dir).sort()) {
    const file = join(dir, name)
    if (name.endsWith('.tmp')) {
      try {
        const st = lstatSync(file)
        if (st.isSymbolicLink() || st.isDirectory() || !st.isFile() || now - st.mtimeMs > ORPHAN_TMP_TTL_MS) {
          safeRemoveEntry(file, st)
        }
      } catch { /* ignore */ }
      continue
    }
    if (!name.endsWith('.json')) continue
    try {
      const st = lstatSync(file)
      if (st.isSymbolicLink() || !st.isFile() || st.size > MCP_COMMAND_MAX_BYTES) {
        safeRemoveEntry(file, st)
        continue
      }
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      const parsed = parseMcpCommand(raw, now)
      if (!parsed) {
        rmSync(file, { force: true })
        continue
      }
      items.push({ ...parsed, file })
    } catch {
      try {
        const st = lstatOrNull(file)
        if (st) safeRemoveEntry(file, st)
      } catch { /* ignore */ }
    }
  }
  items.sort((a, b) => (a.createdAt - b.createdAt) || a.file.localeCompare(b.file))
  return items.slice(0, MCP_COMMAND_MAX_QUEUE)
}

/** Atomically claim (unlink) a regular command file before execution; returns false if already claimed or unsafe. */
export function claimMcpCommand(file: string): boolean {
  try {
    const st = lstatSync(file)
    if (st.isSymbolicLink() || !st.isFile()) return false
    unlinkSync(file)
    return true
  } catch {
    return false
  }
}

export function removeMcpCommand(file: string): void {
  try { rmSync(file, { force: true }) } catch { /* gone */ }
}

/** Publish the running manager's live status atomically to `live-status.json`. */
export function writeLiveStatus(dataDir: string, status: LiveStatus): void {
  ensureSafeDir(dataDir, true)
  const dest = liveStatusPath(dataDir)
  assertNotSymlinkFile(dest)
  writeJsonAtomic(dest, status)
}

function pruneReceipts(dir: string, now: number, maxKeep = MCP_RECEIPT_MAX_COUNT, skipName?: string): void {
  try {
    const regular: Array<{ file: string; name: string; mtimeMs: number }> = []
    for (const name of readdirSync(dir)) {
      if (skipName && name === skipName) continue
      const file = join(dir, name)
      try {
        const st = lstatSync(file)
        if (name.endsWith('.tmp')) {
          if (st.isSymbolicLink() || st.isDirectory() || !st.isFile() || now - st.mtimeMs > ORPHAN_TMP_TTL_MS) {
            safeRemoveEntry(file, st)
          }
          continue
        }
        if (!name.endsWith('.json')) continue
        if (st.isSymbolicLink() || !st.isFile() || st.size > MCP_COMMAND_MAX_BYTES) {
          safeRemoveEntry(file, st)
          continue
        }
        regular.push({ file, name, mtimeMs: st.mtimeMs })
      } catch { /* ignore */ }
    }
    regular.sort((a, b) => (b.mtimeMs - a.mtimeMs) || b.name.localeCompare(a.name))
    const keepLimit = Math.max(0, maxKeep)
    for (let i = keepLimit; i < regular.length; i++) {
      try { rmSync(regular[i].file, { force: true }) } catch { /* ignore */ }
    }
    const toInspect = regular.slice(0, keepLimit)
    for (const entry of toInspect) {
      try {
        let at = entry.mtimeMs
        try {
          const parsed = JSON.parse(readFileSync(entry.file, 'utf8')) as { at?: unknown }
          if (typeof parsed.at === 'number' && Number.isFinite(parsed.at)) at = parsed.at
        } catch {
          rmSync(entry.file, { force: true })
          continue
        }
        if (now - at > MCP_RECEIPT_TTL_MS || at - now > 60_000) {
          rmSync(entry.file, { force: true })
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

/** Write a command execution receipt to `mcp-receipts/<id>.json` and prune expired receipts. */
export function writeCommandReceipt(dataDir: string, receipt: LiveCommandReceipt, now = Date.now()): string {
  if (typeof receipt.id !== 'string' || !COMMAND_ID_RE.test(receipt.id)) {
    throw new Error(`Invalid MCP command receipt id: ${String(receipt.id)}`)
  }
  ensureSafeDir(dataDir, true)
  const dir = mcpReceiptsDir(dataDir)
  ensureSafeDir(dir, false)
  const destName = `${receipt.id}.json`
  const dest = join(dir, destName)
  assertNotSymlinkFile(dest)
  pruneReceipts(dir, now, MCP_RECEIPT_MAX_COUNT - 1, destName)
  writeJsonAtomic(dest, receipt)
  return dest
}
