// cc-haha-skin manager: opens cc-haha in the chosen theme.
//
//   <cc-haha's own executable, with ELECTRON_RUN_AS_NODE=1> apps/manager/src/run.ts [options] [-- args for cc-haha]
//   node apps/manager/src/main.ts --app "/opt/Claude Code Haha/claude-code-desktop"
//
// Options:
//   --app <path>       cc-haha's executable (found automatically otherwise)
//   --data-dir <dir>   where imported themes and settings live (default: per user, see library.ts)
//   --official <dir>   folder of official themes (default: the repository's themes/)
//   --trace            log every DevTools protocol message (for diagnosing)
//
// Exit codes, for the launcher to explain: 0 cc-haha closed normally; 2 cc-haha
// not found; 3 cc-haha already running without the manager; 4 this cc-haha
// does not accept the debugging pipe; 1 anything else.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library, defaultDataDir } from './library.ts'
import { locateCcHaha } from './locate.ts'
import { Manager, cleanChildEnv } from './manager.ts'
import { DEFAULT_ALLOWED_ORIGINS, DEFAULT_SITE_ORIGIN, PROTOCOL_SCHEME, enqueueInstallRequest, normalizeAllowedOrigin, parseInstallUri } from './protocol.ts'
import { Updater } from './updates.ts'
import { materializeBundledLicenses } from './bundled-licenses.ts'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..', '..', '..')

export const EXIT = { ok: 0, failed: 1, notFound: 2, alreadyRunning: 3, noPipe: 4 } as const

export function parseArgs(argv: string[]) {
  const o = { app: null as string | null, dataDir: null as string | null, official: null as string | null, trace: false, passthrough: [] as string[], protocolUris: [] as string[] }
  const rawPassthrough: string[] = []
  let protocolMode = false
  const isProtocolArg = (arg: string) => arg.toLowerCase().startsWith(`${PROTOCOL_SCHEME}:`)
  const take = (arg: string) => {
    if (isProtocolArg(arg)) {
      protocolMode = true
      o.protocolUris.push(arg)
    } else {
      rawPassthrough.push(arg)
    }
  }
  const consumeProtocolFlag = (list: string[], idx: number): number | null => {
    const a = list[idx]
    if (a === '--protocol-uri') {
      protocolMode = true
      o.protocolUris.push(list[idx + 1] ?? '')
      return idx + 1
    }
    if (a.startsWith('--protocol-uri=')) {
      protocolMode = true
      o.protocolUris.push(a.slice('--protocol-uri='.length))
      return idx
    }
    return null
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') {
      const rest = argv.slice(i + 1)
      for (let j = 0; j < rest.length; j++) {
        const nextIdx = consumeProtocolFlag(rest, j)
        if (nextIdx !== null) { j = nextIdx; continue }
        take(rest[j])
      }
      break
    }
    const nextIdx = consumeProtocolFlag(argv, i)
    if (nextIdx !== null) { i = nextIdx; continue }
    if (a === '--app') o.app = argv[++i] ?? null
    else if (a === '--data-dir') o.dataDir = argv[++i] ?? null
    else if (a === '--official') o.official = argv[++i] ?? null
    else if (a === '--trace') o.trace = true
    else take(a)
  }
  // Security boundary: protocol invocations never forward any passthrough arguments to cc-haha,
  // and normal CLI invocations never forward Electron/Chromium option flags starting with '-'.
  o.passthrough = protocolMode || o.protocolUris.length > 0
    ? []
    : rawPassthrough.filter(arg => arg.length > 0 && !arg.startsWith('-'))
  return o
}

function readManagerVersion(): string {
  try {
    const raw = JSON.parse(readFileSync(join(ROOT, 'apps', 'manager', 'version.json'), 'utf8')) as { version?: unknown }
    if (typeof raw.version === 'string' && raw.version.trim()) return raw.version.trim()
  } catch { /* fallback */ }
  return '0.1.0'
}

function makeLog(dataDir: string) {
  const dir = join(dataDir, 'logs')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'manager.log')
  try { if (statSync(file).size > 1_000_000) rmSync(file) } catch { /* none yet */ }
  return (line: string) => {
    const text = `${new Date().toISOString()} ${line}\n`
    try { appendFileSync(file, text) } catch { /* logging never stops the manager */ }
    if (process.stderr.isTTY) process.stderr.write(text)
  }
}

function winSystemPath(...parts: string[]): string {
  return join(process.env.SystemRoot || 'C:\\Windows', ...parts)
}

function openFolder(path: string) {
  const [cmd, args] = process.platform === 'win32'
    ? [winSystemPath('explorer.exe'), [path]]
    : process.platform === 'darwin'
      ? ['open', [path]]
      : ['xdg-open', [path]]
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false })
    child.on('error', () => {})
    child.unref()
  } catch { /* no file manager */ }
}

function safeLstat(path: string) {
  try { return lstatSync(path) } catch { return null }
}

function isPlainDir(path: string): boolean {
  const st = safeLstat(path)
  return Boolean(st && !st.isSymbolicLink() && st.isDirectory())
}

function isPlainFile(path: string): boolean {
  const st = safeLstat(path)
  return Boolean(st && !st.isSymbolicLink() && st.isFile())
}

function copyPlainFilesSkipSymlinks(srcDir: string, dstDir: string): number {
  if (!isPlainDir(srcDir)) return 0
  const existingDst = safeLstat(dstDir)
  if (existingDst) {
    if (existingDst.isSymbolicLink() || !existingDst.isDirectory()) return 0
  } else {
    mkdirSync(dstDir, { recursive: true })
  }
  let copied = 0
  for (const name of readdirSync(srcDir).sort()) {
    const from = join(srcDir, name)
    const to = join(dstDir, name)
    const s = safeLstat(from)
    if (!s || s.isSymbolicLink()) continue
    if (s.isDirectory()) {
      copied += copyPlainFilesSkipSymlinks(from, to)
    } else if (s.isFile()) {
      if (safeLstat(to)) continue
      writeFileSync(to, readFileSync(from), { flag: 'wx' })
      copied++
    }
  }
  return copied
}

/**
 * Restore plain `apps/mcp/` files from `../app.previous/apps/mcp` when missing in `appRoot`.
 * Keeps `cc-haha-skin-mcp.cmd` working after v0.1.9/v0.1.10 clients apply a compat-mode update
 * package via older `update-install.ts` code that did not carry `apps/mcp/` forward.
 * Checks `lstatSync` to skip symlinks at every level.
 */
export function restoreBundledMcpIfMissing(appRoot: string): boolean {
  const root = resolve(appRoot)
  if (!isPlainDir(root)) return false

  const dstApps = join(root, 'apps')
  const dstMcp = join(dstApps, 'mcp')
  const dstSrc = join(dstMcp, 'src')
  const dstCli = join(dstSrc, 'cli.ts')
  if (safeLstat(dstCli)) return false

  for (const dir of [dstApps, dstMcp, dstSrc]) {
    const st = safeLstat(dir)
    if (st && (st.isSymbolicLink() || !st.isDirectory())) return false
  }

  const prevRoot = resolve(root, '..', 'app.previous')
  const prevApps = join(prevRoot, 'apps')
  const prevMcp = join(prevApps, 'mcp')
  const prevSrc = join(prevMcp, 'src')
  const prevCli = join(prevSrc, 'cli.ts')
  if (!isPlainDir(prevRoot) || !isPlainDir(prevApps) || !isPlainDir(prevMcp) || !isPlainDir(prevSrc) || !isPlainFile(prevCli)) {
    return false
  }

  const copied = copyPlainFilesSkipSymlinks(prevMcp, dstMcp)
  return copied > 0 && isPlainFile(dstCli)
}

export function officialNames(): Record<string, string> {
  try {
    const data = JSON.parse(readFileSync(join(ROOT, 'apps', 'web', 'data', 'official.json'), 'utf8'))
    return Object.fromEntries(Object.entries(data).filter(([, v]) => (v as { en?: { name?: string } })?.en?.name).map(([k, v]) => [k, (v as { en: { name: string } }).en.name]))
  } catch { return {} }
}

export function officialTags(): Record<string, string[]> {
  try {
    const data = JSON.parse(readFileSync(join(ROOT, 'apps', 'web', 'data', 'official.json'), 'utf8'))
    const out: Record<string, string[]> = Object.create(null)
    for (const [k, raw] of Object.entries(data)) {
      if (k === '$comment' || !raw || typeof raw !== 'object') continue
      const v = raw as { tags?: unknown; en?: { tags?: unknown } }
      const merged = [
        ...(Array.isArray(v.tags) ? v.tags : []),
        ...(Array.isArray(v.en?.tags) ? v.en.tags : []),
      ].filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      if (merged.length) out[k] = [...new Set(merged)]
    }
    return out
  } catch { return {} }
}

export type ProcessIdentity = {
  alive: boolean
  execPath?: string | null
  commandLine?: string | null
  startTimeMs?: number | null
}

export type ManagerLockOptions = {
  pid?: number
  execPath?: string
  argv1?: string
  now?: () => number
  processStartTimeMs?: number
  inspectProcess?: (pid: number) => ProcessIdentity
}

type LockRecord = {
  v: 1
  pid: number
  token: string
  execPath: string | null
  argv1: string | null
  startedAt: number
  processStartTimeMs: number | null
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

function defaultInspectProcess(pid: number): ProcessIdentity {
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

function isLockHolderStillOwner(record: LockRecord, info: ProcessIdentity): boolean {
  if (!info.alive) return false
  if (typeof info.startTimeMs === 'number' && Number.isFinite(info.startTimeMs)) {
    if (typeof record.processStartTimeMs === 'number' && Math.abs(info.startTimeMs - record.processStartTimeMs) > 5_000) {
      return false
    }
    // A process started strictly after the lock was created cannot be the original owner (PID reuse).
    if (info.startTimeMs > record.startedAt + 5_000) {
      return false
    }
  }
  if (info.execPath && record.execPath) {
    if (normalizePathKey(info.execPath) !== normalizePathKey(record.execPath)) return false
  }
  if (info.commandLine) {
    const cmdLower = info.commandLine.toLowerCase()
    const markers = ['main.ts', 'run.ts', 'start.ts', 'cc-haha-skin']
    if (record.argv1) markers.push(basename(record.argv1).toLowerCase())
    if (!markers.some(m => m && cmdLower.includes(m))) return false
  }
  return true
}

function parseLockRecord(raw: string): LockRecord | null {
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

/**
 * Acquire the exclusive manager lock via atomic `wx` file creation.
 * Only the token holder can release it; stale lock reclamation verifies instance identity
 * (start time, executable path, command line) to avoid PID-reuse misidentification.
 * Keeps `manager.pid` updated for compatibility with `install.ps1` and `update-install.ts`.
 */
export function acquireManagerLock(dataDir: string, opts: ManagerLockOptions = {}): { ours: boolean; token?: string; release: () => void } {
  mkdirSync(dataDir, { recursive: true })
  const lockFile = join(dataDir, 'manager.lock')
  const reclaimFile = join(dataDir, 'manager.lock.reclaim')
  const pidFile = join(dataDir, 'manager.pid')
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
      try {
        if (readFileSync(pidFile, 'utf8').trim() === String(pid)) rmSync(pidFile, { force: true })
      } catch { /* gone */ }
    }
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      writeFileSync(lockFile, payload, { flag: 'wx' })
      try { writeFileSync(pidFile, String(pid)) } catch { /* non-fatal */ }
      return { ours: true, token, release: makeRelease() }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }

    let raw = ''
    let lockMtimeMs = 0
    try {
      raw = readFileSync(lockFile, 'utf8')
      lockMtimeMs = statSync(lockFile).mtimeMs
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
      return { ours: false, release: () => {} }
    }

    const record = parseLockRecord(raw)
    if (!record) {
      // Another process may be mid-write right after O_EXCL create; give it a moment before reclaiming.
      if (now() - lockMtimeMs < 2_000 && attempt < 4) {
        sleepSync(20)
        continue
      }
    } else {
      if (record.pid === pid && record.token !== token) {
        // Already held by this process under a different token.
        return { ours: false, release: () => {} }
      }
      if (isLockHolderStillOwner(record, inspect(record.pid))) {
        return { ours: false, release: () => {} }
      }
    }

    // Stale lock detected: coordinate cleanup via an exclusive reclaim marker so concurrent
    // starters never delete a newly acquired lock.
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
      if (currentRaw === raw) {
        rmSync(lockFile, { force: true })
        if (record) {
          try {
            if (readFileSync(pidFile, 'utf8').trim() === String(record.pid)) rmSync(pidFile, { force: true })
          } catch { /* ignore */ }
        }
      }
    } finally {
      if (gotReclaim) {
        try { rmSync(reclaimFile, { force: true }) } catch { /* ignore */ }
      }
    }
  }
  return { ours: false, release: () => {} }
}

function openUrl(url: string) {
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) return
  const [cmd, args] = process.platform === 'win32'
    ? [winSystemPath('System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : ['xdg-open', [url]]
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  } catch { /* no browser handler */ }
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const o = parseArgs(argv)
  const dataDir = o.dataDir ? resolve(o.dataDir) : defaultDataDir()
  mkdirSync(dataDir, { recursive: true })
  const log = makeLog(dataDir)

  // Handle cc-haha-skin:// protocol requests before checking the running lock
  // so both cold-start and already-running flows pick them up safely without
  // ever forwarding the URI to cc-haha itself.
  let queuedProtocol = 0
  for (const rawUri of o.protocolUris) {
    const parsed = parseInstallUri(rawUri)
    if (!parsed.ok) {
      log(`protocol request ignored (${parsed.code}): ${parsed.message}`)
      continue
    }
    const enq = enqueueInstallRequest(dataDir, parsed.request)
    if (enq.ok) {
      queuedProtocol++
      log(`queued protocol install request for ${parsed.request.id}${parsed.request.version ? '@' + parsed.request.version : ''}`)
    } else {
      log(`protocol request dropped (${enq.code}) for ${parsed.request.id}`)
    }
  }
  if (o.protocolUris.length > 0 && queuedProtocol === 0 && o.passthrough.length === 0) {
    return EXIT.ok
  }

  const app = locateCcHaha({ explicit: o.app })
  if (!app) { log('cc-haha not found'); return EXIT.notFound }

  const held = acquireManagerLock(dataDir)
  if (!held.ours) {
    // Another manager already has cc-haha open; starting cc-haha again just brings its window forward.
    log('a manager is already running; asking cc-haha to come forward')
    const env = cleanChildEnv(process.env)
    const spawnArgs = o.passthrough.length > 0 ? ['--', ...o.passthrough] : []
    try {
      const child = spawn(app, spawnArgs, { env, detached: true, stdio: 'ignore' })
      child.on('error', () => {})
      child.unref()
    } catch { /* ignore */ }
    return EXIT.ok
  }

  // Ensure official theme LICENSE.txt files exist in the active app/ directory even when
  // an older v0.1.6 updater extracted the compat-mode transition package, and preserve
  // previously installed apps/mcp/ files after older v0.1.9/v0.1.10 updaters swap app/.
  try { await materializeBundledLicenses(ROOT) } catch { /* non-fatal on read-only checkouts */ }
  try { restoreBundledMcpIfMissing(ROOT) } catch { /* non-fatal on read-only checkouts */ }

  const configuredOrigin = process.env.CC_HAHA_SKIN_SITE_ORIGIN
    ? normalizeAllowedOrigin(process.env.CC_HAHA_SKIN_SITE_ORIGIN, false)
    : null
  const siteOrigin = configuredOrigin ?? DEFAULT_SITE_ORIGIN
  const library = new Library({ dataDir, officialDir: o.official ? resolve(o.official) : join(ROOT, 'themes'), officialNames: officialNames(), officialTags: officialTags(), log })
  let manager: Manager | undefined
  const updater = new Updater({ root: ROOT, dataDir, onChange: () => { void manager?.notifyUpdates() } })
  manager = new Manager({
    app,
    args: o.passthrough.length > 0 ? ['--', ...o.passthrough] : [],
    library,
    log,
    openFolder,
    openUrl,
    trace: o.trace,
    updater,
    protocol: { origin: siteOrigin, allowedOrigins: configuredOrigin ? [configuredOrigin] : [...DEFAULT_ALLOWED_ORIGINS], managerVersion: readManagerVersion() },
  })
  const updateTimer = setTimeout(() => { void updater.maybeCheck() }, 1500)
  updateTimer.unref()
  const stop = () => manager?.stop()
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  // Whatever goes wrong inside, cc-haha must not lose its connection (and close) because of it.
  process.on('uncaughtException', e => log(`uncaught: ${e.stack ?? e.message}`))
  process.on('unhandledRejection', e => log(`unhandled: ${e instanceof Error ? e.stack : String(e)}`))
  try {
    log(`starting ${app}`)
    const result = await manager.run()
    if (result.status === 'already-running') return EXIT.alreadyRunning
    if (result.status === 'no-pipe') return EXIT.noPipe
    if (result.status === 'failed') { log(result.message); return EXIT.failed }
    return EXIT.ok
  } finally {
    clearTimeout(updateTimer)
    held.release()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; setTimeout(() => process.exit(code), 200) }, e => { console.error(e); process.exit(EXIT.failed) })
}
