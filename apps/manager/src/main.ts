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
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library, defaultDataDir } from './library.ts'
import { locateCcHaha } from './locate.ts'
import { Manager } from './manager.ts'
import { DEFAULT_ALLOWED_ORIGINS, DEFAULT_SITE_ORIGIN, PROTOCOL_SCHEME, enqueueInstallRequest, normalizeAllowedOrigin, parseInstallUri } from './protocol.ts'
import { Updater } from './updates.ts'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..', '..', '..')

export const EXIT = { ok: 0, failed: 1, notFound: 2, alreadyRunning: 3, noPipe: 4 } as const

export function parseArgs(argv: string[]) {
  const o = { app: null as string | null, dataDir: null as string | null, official: null as string | null, trace: false, passthrough: [] as string[], protocolUris: [] as string[] }
  const take = (arg: string) => {
    if (arg.toLowerCase().startsWith(`${PROTOCOL_SCHEME}://`)) o.protocolUris.push(arg)
    else o.passthrough.push(arg)
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') { for (const rest of argv.slice(i + 1)) take(rest); break }
    if (a === '--app') o.app = argv[++i] ?? null
    else if (a === '--data-dir') o.dataDir = argv[++i] ?? null
    else if (a === '--official') o.official = argv[++i] ?? null
    else if (a === '--trace') o.trace = true
    else take(a)
  }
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

function openFolder(path: string) {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [path]] : process.platform === 'darwin' ? ['open', [path]] : ['xdg-open', [path]]
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref() } catch { /* no file manager */ }
}

export function officialNames(): Record<string, string> {
  try {
    const data = JSON.parse(readFileSync(join(ROOT, 'apps', 'web', 'data', 'official.json'), 'utf8'))
    return Object.fromEntries(Object.entries(data).filter(([, v]) => (v as { en?: { name?: string } })?.en?.name).map(([k, v]) => [k, (v as { en: { name: string } }).en.name]))
  } catch { return {} }
}

/** A pid file while a manager runs, so a second click on the shortcut is not mistaken for "cc-haha opened by hand". */
function lock(dataDir: string): { ours: boolean; release: () => void } {
  const file = join(dataDir, 'manager.pid')
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8').trim())
    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
      try { process.kill(pid, 0); return { ours: false, release: () => {} } } catch { /* stale */ }
    }
  }
  writeFileSync(file, String(process.pid))
  return { ours: true, release: () => { try { if (readFileSync(file, 'utf8').trim() === String(process.pid)) rmSync(file) } catch { /* gone */ } } }
}

function openUrl(url: string) {
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) return
  const [cmd, args] = process.platform === 'win32'
    ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : ['xdg-open', [url]]
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref()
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

  const held = lock(dataDir)
  if (!held.ours) {
    // Another manager already has cc-haha open; starting cc-haha again just brings its window forward.
    log('a manager is already running; asking cc-haha to come forward')
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const injectedProxy = env.CC_HAHA_SKIN_PROXY_ENV
    if (typeof injectedProxy === 'string' && injectedProxy.trim()) {
      const allowed = new Set(['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_USE_ENV_PROXY'])
      for (const rawKey of injectedProxy.split(',')) {
        const key = rawKey.trim()
        if (allowed.has(key)) delete env[key]
      }
    }
    delete env.CC_HAHA_SKIN_PROXY_ENV
    spawn(app, o.passthrough, { env, detached: true, stdio: 'ignore' }).unref()
    return EXIT.ok
  }

  const configuredOrigin = process.env.CC_HAHA_SKIN_SITE_ORIGIN
    ? normalizeAllowedOrigin(process.env.CC_HAHA_SKIN_SITE_ORIGIN, false)
    : null
  const siteOrigin = configuredOrigin ?? DEFAULT_SITE_ORIGIN
  const library = new Library({ dataDir, officialDir: o.official ? resolve(o.official) : join(ROOT, 'themes'), officialNames: officialNames(), log })
  let manager: Manager | undefined
  const updater = new Updater({ root: ROOT, dataDir, onChange: () => { void manager?.notifyUpdates() } })
  manager = new Manager({
    app,
    args: o.passthrough,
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
