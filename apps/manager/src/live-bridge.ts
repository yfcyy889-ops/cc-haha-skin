// File-based local live bridge between the cc-haha-skin MCP server and the
// running desktop theme manager (cc-haha).
//
// Security boundary: every queued command file under `mcp-commands/` is bounded
// in size, checked for symlinks, validated field-by-field against a strict
// schema, and expired after MCP_COMMAND_TTL_MS. Receipts are written atomically
// to `mcp-receipts/<id>.json` and manager liveness/state is published to
// `live-status.json`.
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isCustomThemeId } from '../../../packages/engine/src/index.ts'

export const MCP_COMMAND_TTL_MS = 60_000
export const MCP_COMMAND_MAX_QUEUE = 5
export const MCP_RECEIPT_TTL_MS = 10 * 60_000
export const MCP_COMMAND_MAX_BYTES = 16 * 1024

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

function writeJsonAtomic(dest: string, value: unknown): void {
  const content = JSON.stringify(value, null, 2) + '\n'
  const tmp = `${dest}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  writeFileSync(tmp, content)
  try {
    renameSync(tmp, dest)
  } catch {
    try {
      writeFileSync(dest, content)
    } finally {
      try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
    }
  }
}

/** Remove expired, malformed, symlinked, or oversized command files and return valid queued commands oldest-first (capped at MCP_COMMAND_MAX_QUEUE). */
export function readMcpCommands(dataDir: string, now = Date.now()): QueuedMcpCommand[] {
  const dir = mcpCommandsDir(dataDir)
  if (!existsSync(dir)) return []
  try {
    if (lstatSync(dir).isSymbolicLink()) return []
  } catch {
    return []
  }
  const items: QueuedMcpCommand[] = []
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue
    const file = join(dir, name)
    try {
      const st = lstatSync(file)
      if (st.isSymbolicLink() || !st.isFile() || st.size > MCP_COMMAND_MAX_BYTES) {
        rmSync(file, { force: true })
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
      try { rmSync(file, { force: true }) } catch { /* ignore */ }
    }
  }
  items.sort((a, b) => (a.createdAt - b.createdAt) || a.file.localeCompare(b.file))
  return items.slice(0, MCP_COMMAND_MAX_QUEUE)
}

export function removeMcpCommand(file: string): void {
  try { rmSync(file, { force: true }) } catch { /* gone */ }
}

/** Publish the running manager's live status atomically to `live-status.json`. */
export function writeLiveStatus(dataDir: string, status: LiveStatus): void {
  mkdirSync(dataDir, { recursive: true })
  const dest = liveStatusPath(dataDir)
  try {
    if (existsSync(dest) && lstatSync(dest).isSymbolicLink()) return
  } catch { /* ignore */ }
  writeJsonAtomic(dest, status)
}

function pruneReceipts(dir: string, now: number): void {
  try {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.json')) continue
      const file = join(dir, name)
      try {
        const st = lstatSync(file)
        if (st.isSymbolicLink() || !st.isFile()) {
          rmSync(file, { force: true })
          continue
        }
        let at = st.mtimeMs
        try {
          const parsed = JSON.parse(readFileSync(file, 'utf8')) as { at?: unknown }
          if (typeof parsed.at === 'number' && Number.isFinite(parsed.at)) at = parsed.at
        } catch {
          rmSync(file, { force: true })
          continue
        }
        if (now - at > MCP_RECEIPT_TTL_MS || at - now > 60_000) {
          rmSync(file, { force: true })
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
  const dir = mcpReceiptsDir(dataDir)
  mkdirSync(dir, { recursive: true })
  if (lstatSync(dir).isSymbolicLink()) {
    throw new Error('Refusing to write MCP receipt into symlinked directory')
  }
  pruneReceipts(dir, now)
  const dest = join(dir, `${receipt.id}.json`)
  writeJsonAtomic(dest, receipt)
  return dest
}
