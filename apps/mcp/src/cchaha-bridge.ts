import { randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isCustomThemeId } from '../../../packages/engine/src/index.ts'
import { ccHahaPetsRoot } from '../../manager/src/library.ts'
import { assertSafeLocalPath, detectPillowPython } from './image-ops.ts'

export const LIVE_COMMAND_TTL_MS = 60_000
export const LIVE_COMMAND_MAX_QUEUE = 5
export const LIVE_STATUS_WINDOW_MS = 30_000
export const DEFAULT_LIVE_WAIT_MS = 5000
export const MAX_LIVE_WAIT_MS = 15_000
export const DEFAULT_LIVE_POLL_MS = 60

export const MAX_BRIDGE_JSON_BYTES = 16 * 1024
const MAX_PATH_TXT_BYTES = 4096
const COMMAND_ID_RE = /^[0-9a-f]{16}$/
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const LIVE_ACTIONS = new Set(['apply-theme', 'preview-theme', 'set-tweaks', 'set-schedule', 'install-pet'])

export type LiveCommandAction =
  | 'apply-theme'
  | 'preview-theme'
  | 'set-tweaks'
  | 'set-schedule'
  | 'install-pet'

export type LiveCommandInput =
  | { action: 'apply-theme'; themeId: string | null }
  | { action: 'preview-theme'; themeId: string | null }
  | { action: 'set-tweaks'; themeId: string; tweaks: Record<string, unknown> }
  | { action: 'set-schedule'; schedule: Record<string, unknown> }
  | { action: 'install-pet'; themeId: string }

export type LiveCommandPayload = LiveCommandInput & {
  v: 1
  id: string
  createdAt: number
}

export type LiveCommandReceipt = {
  id: string
  action: string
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

export type SendLiveCommandResult = {
  delivered: boolean
  timedOut: boolean
  commandId: string
  receipt: LiveCommandReceipt | null
}

export type InstalledPetInfo = {
  folder: string
  name: string | null
  managedBySkin: boolean
}

export type CcHahaEnvironmentSummary = {
  dataDir: string
  liveRunning: boolean
  liveStatus: LiveStatus | null
  liveStatusSymlinkBlocked: boolean
  launcher: {
    mcpLauncherReady: boolean
    guiLauncherReady: boolean
    connectorScriptReady: boolean
  }
  ccHahaInstallation: {
    pathRecorded: boolean
    executableFound: boolean
    version: string | null
  }
  pillowAvailable: boolean
  petsRoot: string
  installedPetsCount: number
  installedPets: InstalledPetInfo[]
}

export function liveCommandsDir(dataDir: string): string {
  return join(assertSafeLocalPath(dataDir), 'mcp-commands')
}

export function liveReceiptsDir(dataDir: string): string {
  return join(assertSafeLocalPath(dataDir), 'mcp-receipts')
}

export function liveStatusFile(dataDir: string): string {
  return join(assertSafeLocalPath(dataDir), 'live-status.json')
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

function isRegularNonSymlinkFile(rawPath: string): boolean {
  try {
    const abs = assertSafeLocalPath(rawPath)
    const st = lstatSync(abs)
    return !st.isSymbolicLink() && st.isFile()
  } catch {
    return false
  }
}

function readSafeBoundedUtf8(filePath: string, maxBytes: number): string | null {
  const abs = assertSafeLocalPath(filePath)
  let st: ReturnType<typeof lstatSync>
  try {
    st = lstatSync(abs)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw err
  }
  if (st.isSymbolicLink()) throw new Error(`Refusing symbolic link: ${abs}`)
  if (!st.isFile()) return null
  if (st.size <= 0 || st.size > maxBytes) return null
  return readFileSync(abs, 'utf8')
}

function parseReceipt(raw: unknown): LiveCommandReceipt | null {
  if (!isPlainRecord(raw)) return null
  if (typeof raw.id !== 'string' || !COMMAND_ID_RE.test(raw.id)) return null
  if (typeof raw.action !== 'string' || !raw.action.trim()) return null
  if (raw.themeId !== null && typeof raw.themeId !== 'string') return null
  if (typeof raw.ok !== 'boolean') return null
  if (typeof raw.renderVerified !== 'boolean') return null
  const rollback = raw.rollback === 'verified' || raw.rollback === 'unconfirmed' || raw.rollback === null ? raw.rollback : null
  const code = typeof raw.code === 'string' ? raw.code : null
  const message = typeof raw.message === 'string' ? raw.message : ''
  const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0
  return {
    id: raw.id,
    action: raw.action,
    themeId: raw.themeId,
    ok: raw.ok,
    renderVerified: raw.renderVerified,
    rollback,
    code,
    message,
    at,
  }
}

function parseLiveStatus(raw: unknown): LiveStatus | null {
  if (!isPlainRecord(raw)) return null
  if (raw.v !== 1) return null
  if (typeof raw.pid !== 'number' || !Number.isInteger(raw.pid) || raw.pid <= 0) return null
  if (typeof raw.running !== 'boolean') return null
  if (typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt)) return null
  const pages = typeof raw.pages === 'number' && Number.isInteger(raw.pages) && raw.pages >= 0 ? raw.pages : 0
  const ccHahaVersion = typeof raw.ccHahaVersion === 'string' && raw.ccHahaVersion.trim() ? raw.ccHahaVersion.trim() : null
  const managerVersion = typeof raw.managerVersion === 'string' && raw.managerVersion.trim() ? raw.managerVersion.trim() : null
  const currentThemeId = typeof raw.currentThemeId === 'string' && isCustomThemeId(raw.currentThemeId) ? raw.currentThemeId : null
  const verified = raw.verified === true
  const lastCommand = raw.lastCommand === null || raw.lastCommand === undefined ? null : parseReceipt(raw.lastCommand)
  return {
    v: 1,
    pid: raw.pid,
    running: raw.running,
    ccHahaVersion,
    managerVersion,
    currentThemeId,
    pages,
    verified,
    updatedAt: raw.updatedAt,
    lastCommand,
  }
}

/** Check whether an OS process ID is currently alive without sending any signal. */
export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'EPERM') return true
    if (code === 'ESRCH') return false
    return false
  }
}

/**
 * Read `live-status.json` from `dataDir` and report whether the cc-haha-skin manager
 * is currently live (`running === true`, `pid` is alive, AND `updatedAt` is within `windowMs`).
 * Never lets a fresh timestamp override a definitively dead PID, and surfaces symlink rejection
 * explicitly via `symlinkBlocked: true`.
 */
export function readLiveStatus(
  dataDir: string,
  options: { now?: number; windowMs?: number; pidAlive?: (pid: number) => boolean; lstat?: typeof lstatSync } = {},
): { liveRunning: boolean; status: LiveStatus | null; symlinkBlocked: boolean } {
  const lstat = options.lstat ?? lstatSync
  let safeDataDir: string
  try {
    safeDataDir = assertSafeLocalPath(dataDir, lstat)
  } catch (err) {
    if (err instanceof Error && /symbolic link/i.test(err.message)) {
      return { liveRunning: false, status: null, symlinkBlocked: true }
    }
    return { liveRunning: false, status: null, symlinkBlocked: false }
  }
  const statusPath = join(safeDataDir, 'live-status.json')
  let st: ReturnType<typeof lstatSync>
  try {
    st = lstat(statusPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return { liveRunning: false, status: null, symlinkBlocked: false }
    }
    return { liveRunning: false, status: null, symlinkBlocked: false }
  }
  if (st.isSymbolicLink()) {
    return { liveRunning: false, status: null, symlinkBlocked: true }
  }
  if (!st.isFile() || st.size <= 0 || st.size > MAX_BRIDGE_JSON_BYTES) {
    return { liveRunning: false, status: null, symlinkBlocked: false }
  }

  let rawText: string
  try {
    rawText = readFileSync(statusPath, 'utf8')
  } catch {
    return { liveRunning: false, status: null, symlinkBlocked: false }
  }
  if (!rawText) return { liveRunning: false, status: null, symlinkBlocked: false }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return { liveRunning: false, status: null, symlinkBlocked: false }
  }
  const status = parseLiveStatus(parsed)
  if (!status) return { liveRunning: false, status: null, symlinkBlocked: false }

  if (!status.running) {
    return { liveRunning: false, status, symlinkBlocked: false }
  }

  const now = options.now ?? Date.now()
  const windowMs = options.windowMs ?? LIVE_STATUS_WINDOW_MS
  const checkPid = options.pidAlive ?? isPidAlive
  const alive = checkPid(status.pid)
  if (!alive) {
    return { liveRunning: false, status, symlinkBlocked: false }
  }
  const fresh = status.updatedAt > 0 && now - status.updatedAt <= windowMs && status.updatedAt - now <= 60_000
  return { liveRunning: alive && fresh, status, symlinkBlocked: false }
}

function assertValidBridgePlainObject(value: unknown, label: string): void {
  if (!isPlainRecord(value)) {
    throw new Error(`${label} payload must be a plain object.`)
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new Error(`${label} payload contains forbidden key: ${key}`)
    }
  }
  const entries = Object.entries(value)
  if (entries.length > 12) {
    throw new Error(`${label} payload exceeds maximum of 12 keys.`)
  }
  for (const [k, x] of entries) {
    if (k.length === 0 || k.length > 24 || FORBIDDEN_KEYS.has(k)) {
      throw new Error(`${label} payload key "${k}" is invalid (must be 1-24 safe characters).`)
    }
    const validScalar =
      x === null ||
      typeof x === 'boolean' ||
      (typeof x === 'number' && Number.isFinite(x)) ||
      (typeof x === 'string' && x.length <= 64)
    if (!validScalar) {
      throw new Error(`${label} payload value for "${k}" must be null, boolean, finite number, or string <= 64 chars.`)
    }
  }
}

function validateCommandInput(cmd: LiveCommandInput): void {
  if (!cmd || !LIVE_ACTIONS.has(cmd.action)) {
    throw new Error(`Unsupported live command action: ${(cmd as { action?: unknown })?.action}`)
  }
  switch (cmd.action) {
    case 'apply-theme':
    case 'preview-theme':
      if (cmd.themeId !== null && (typeof cmd.themeId !== 'string' || !isCustomThemeId(cmd.themeId))) {
        throw new Error(`Invalid themeId for ${cmd.action}: ${String(cmd.themeId)}`)
      }
      return
    case 'set-tweaks':
      if (typeof cmd.themeId !== 'string' || !isCustomThemeId(cmd.themeId)) {
        throw new Error(`Invalid themeId for set-tweaks: ${String(cmd.themeId)}`)
      }
      assertValidBridgePlainObject(cmd.tweaks, 'tweaks')
      return
    case 'set-schedule':
      assertValidBridgePlainObject(cmd.schedule, 'schedule')
      return
    case 'install-pet':
      if (typeof cmd.themeId !== 'string' || !isCustomThemeId(cmd.themeId)) {
        throw new Error(`Invalid themeId for install-pet: ${String(cmd.themeId)}`)
      }
      return
  }
}

function pruneAndCountCommands(commandsDir: string, now: number): number {
  let entries: string[]
  try {
    entries = readdirSync(commandsDir)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return 0
    throw err
  }
  let validCount = 0
  for (const name of entries) {
    if (!name.endsWith('.json')) continue
    const filePath = assertSafeLocalPath(join(commandsDir, name))
    let st: ReturnType<typeof lstatSync>
    try {
      st = lstatSync(filePath)
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') continue
      throw err
    }
    if (st.isSymbolicLink() || !st.isFile()) continue
    let keep = false
    if (st.size > 0 && st.size <= MAX_BRIDGE_JSON_BYTES) {
      try {
        const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>
        const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0
        const validId = typeof raw.id === 'string' && COMMAND_ID_RE.test(raw.id)
        const validAction = typeof raw.action === 'string' && LIVE_ACTIONS.has(raw.action)
        const fresh = createdAt > 0 && now - createdAt <= LIVE_COMMAND_TTL_MS && createdAt - now <= 60_000
        if (raw.v === 1 && validId && validAction && fresh) {
          keep = true
        }
      } catch {
        keep = false
      }
    }
    if (keep) {
      validCount++
    } else {
      try {
        rmSync(filePath, { force: true })
      } catch {
        /* ignore concurrent cleanup */
      }
    }
  }
  return validCount
}

function tryReadReceipt(receiptPath: string, expectedId: string): LiveCommandReceipt | null {
  let rawText: string | null
  try {
    rawText = readSafeBoundedUtf8(receiptPath, MAX_BRIDGE_JSON_BYTES)
  } catch {
    return null
  }
  if (!rawText) return null
  try {
    const parsed = parseReceipt(JSON.parse(rawText))
    return parsed && parsed.id === expectedId ? parsed : null
  } catch {
    return null
  }
}

/**
 * Enqueue a validated v1 command atomically in `<dataDir>/mcp-commands/` and poll
 * `<dataDir>/mcp-receipts/<id>.json` until the receipt arrives or `waitMs` elapses.
 */
export async function sendLiveCommand(
  dataDir: string,
  cmd: LiveCommandInput,
  options: { waitMs?: number; pollMs?: number; now?: () => number } = {},
): Promise<SendLiveCommandResult> {
  validateCommandInput(cmd)
  const nowFn = options.now ?? (() => Date.now())
  const waitMs = Math.max(0, Math.min(MAX_LIVE_WAIT_MS, Math.round(options.waitMs ?? DEFAULT_LIVE_WAIT_MS)))
  const pollMs = Math.max(10, Math.min(500, Math.round(options.pollMs ?? DEFAULT_LIVE_POLL_MS)))

  const safeDataDir = assertSafeLocalPath(dataDir)
  try {
    const dataStat = lstatSync(safeDataDir)
    if (dataStat.isSymbolicLink() || !dataStat.isDirectory()) {
      throw new Error(`Refusing unsafe dataDir: ${safeDataDir}`)
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
  }

  const commandsDir = assertSafeLocalPath(liveCommandsDir(safeDataDir))
  const receiptsDir = assertSafeLocalPath(liveReceiptsDir(safeDataDir))
  mkdirSync(commandsDir, { recursive: true, mode: 0o700 })
  mkdirSync(receiptsDir, { recursive: true, mode: 0o700 })
  for (const dirPath of [safeDataDir, commandsDir, receiptsDir]) {
    const dirStat = lstatSync(dirPath)
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      throw new Error(`Refusing symbolic link or non-directory in bridge path: ${dirPath}`)
    }
  }

  const createdAt = nowFn()
  const validCount = pruneAndCountCommands(commandsDir, createdAt)
  if (validCount >= LIVE_COMMAND_MAX_QUEUE) {
    throw new Error(`cc-haha live command queue is full (max ${LIVE_COMMAND_MAX_QUEUE} pending commands).`)
  }

  const id = randomBytes(8).toString('hex')
  const payload: LiveCommandPayload = { v: 1, id, ...cmd, createdAt }
  const payloadJson = JSON.stringify(payload) + '\n'
  if (Buffer.byteLength(payloadJson, 'utf8') > MAX_BRIDGE_JSON_BYTES) {
    throw new Error(`Live command payload exceeds maximum size (${MAX_BRIDGE_JSON_BYTES} bytes).`)
  }
  const stem = `${String(createdAt).padStart(14, '0')}-${id}`
  const destPath = assertSafeLocalPath(join(commandsDir, `${stem}.json`))
  const tmpPath = assertSafeLocalPath(join(commandsDir, `${stem}.${process.pid}.tmp`))

  try {
    writeFileSync(tmpPath, payloadJson, { flag: 'wx', encoding: 'utf8', mode: 0o600 })
    renameSync(tmpPath, destPath)
  } catch (err) {
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      /* ignore */
    }
    throw err
  }

  const receiptPath = assertSafeLocalPath(join(receiptsDir, `${id}.json`))
  const deadline = nowFn() + waitMs
  for (;;) {
    const receipt = tryReadReceipt(receiptPath, id)
    if (receipt) {
      return { delivered: true, timedOut: false, commandId: id, receipt }
    }
    const remaining = deadline - nowFn()
    if (remaining <= 0) break
    await new Promise<void>(resolve => setTimeout(resolve, Math.min(pollMs, remaining)))
  }

  const finalReceipt = tryReadReceipt(receiptPath, id)
  if (finalReceipt) {
    return { delivered: true, timedOut: false, commandId: id, receipt: finalReceipt }
  }

  // Best-effort unlink queued command on timeout to prevent ghost execution later.
  try {
    rmSync(destPath, { force: true })
  } catch {
    /* ignore concurrent unlink by Manager */
  }
  // Check once more right after unlinking so an in-flight completion isn't missed.
  const postUnlinkReceipt = tryReadReceipt(receiptPath, id)
  if (postUnlinkReceipt) {
    return { delivered: true, timedOut: false, commandId: id, receipt: postUnlinkReceipt }
  }
  return { delivered: false, timedOut: true, commandId: id, receipt: null }
}

function listInstalledPets(petsRoot: string, managedPets: Readonly<Record<string, string>>): InstalledPetInfo[] {
  const managedFolders = new Set(Object.values(managedPets))
  let safeRoot: string
  try {
    safeRoot = assertSafeLocalPath(petsRoot)
  } catch {
    return []
  }
  let rootStat: ReturnType<typeof lstatSync>
  try {
    rootStat = lstatSync(safeRoot)
  } catch {
    return []
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return []

  const out: InstalledPetInfo[] = []
  let entries: string[]
  try {
    entries = readdirSync(safeRoot).sort()
  } catch {
    return []
  }
  for (const folder of entries) {
    if (!folder || folder === '.' || folder === '..') continue
    const dirPath = join(safeRoot, folder)
    let dirStat: ReturnType<typeof lstatSync>
    try {
      dirStat = lstatSync(dirPath)
    } catch {
      continue
    }
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue
    const manifestPath = join(dirPath, 'pet.json')
    let rawManifest: string | null = null
    try {
      rawManifest = readSafeBoundedUtf8(manifestPath, MAX_BRIDGE_JSON_BYTES)
    } catch {
      continue
    }
    if (!rawManifest) continue
    let petName: string | null = null
    try {
      const parsed = JSON.parse(rawManifest) as Record<string, unknown>
      const rawName =
        typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName
          : typeof parsed.name === 'string' && parsed.name.trim()
            ? parsed.name
            : null
      if (rawName) {
        petName = rawName.trim().slice(0, 60)
      }
    } catch {
      petName = null
    }
    out.push({
      folder,
      name: petName,
      managedBySkin: managedFolders.has(folder),
    })
  }
  return out
}

/**
 * Read-only summary of the local cc-haha-skin runtime environment:
 * launcher readiness, cc-haha path existence/version info (never secrets),
 * Pillow availability, live status, and installed custom pets in `petsRoot`.
 */
export function inspectCcHahaEnvironment(
  dataDir: string,
  petsRoot?: string,
  managedPets: Readonly<Record<string, string>> = {},
): CcHahaEnvironmentSummary {
  const safeDataDir = assertSafeLocalPath(dataDir)
  const live = readLiveStatus(safeDataDir)

  const mcpLauncherName = process.platform === 'win32' ? 'cc-haha-skin-mcp.cmd' : 'cc-haha-skin-mcp'
  const guiLauncherName = process.platform === 'win32' ? 'cc-haha-skin.exe' : 'cc-haha-skin'
  const mcpLauncherReady = isRegularNonSymlinkFile(join(safeDataDir, mcpLauncherName))
  const guiLauncherReady = isRegularNonSymlinkFile(join(safeDataDir, guiLauncherName))
  const connectorScriptReady = isRegularNonSymlinkFile(join(safeDataDir, 'register-cchaha-mcp.ps1'))

  let pathRecorded = false
  let executableFound = false
  try {
    const rawPathTxt = readSafeBoundedUtf8(join(safeDataDir, 'cc-haha-path.txt'), MAX_PATH_TXT_BYTES)
    if (rawPathTxt && rawPathTxt.trim()) {
      pathRecorded = true
      const recordedExe = rawPathTxt.trim().split(/\r?\n/, 1)[0]?.trim() ?? ''
      if (recordedExe) {
        executableFound = isRegularNonSymlinkFile(recordedExe)
      }
    }
  } catch {
    pathRecorded = false
    executableFound = false
  }

  const effectivePetsRoot = petsRoot ?? ccHahaPetsRoot()
  const installedPets = listInstalledPets(effectivePetsRoot, managedPets)

  return {
    dataDir: safeDataDir,
    liveRunning: live.liveRunning,
    liveStatus: live.status,
    liveStatusSymlinkBlocked: live.symlinkBlocked,
    launcher: {
      mcpLauncherReady,
      guiLauncherReady,
      connectorScriptReady,
    },
    ccHahaInstallation: {
      pathRecorded,
      executableFound,
      version: live.status?.ccHahaVersion ?? null,
    },
    pillowAvailable: Boolean(detectPillowPython()),
    petsRoot: effectivePetsRoot,
    installedPetsCount: installedPets.length,
    installedPets,
  }
}
