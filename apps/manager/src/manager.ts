import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, watch, type FSWatcher } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CC_HAHA_PARTS, DEFAULT_PRESENTATION, SKIN_VERIFIED_VERSIONS, UI_PROFILE_GROUPS, applySkinTweaks, isCustomThemeId, presentationForProfile, type Presentation } from '../../../packages/engine/src/index.ts'
import { CdpPipe, type CdpEvent } from './cdp.ts'
import { Library, checkedPresentation, periodAt, type ThemeEntry } from './library.ts'
import {
  claimMcpCommand, ensureSafeMcpCommandsDir, plainObject, readMcpCommands, writeCommandReceipt, writeLiveStatus,
  type LiveCommandReceipt, type McpCommand,
} from './live-bridge.ts'
import { DEFAULT_SITE_ORIGIN, candidateFromLocalOfficial, inboxDir, isOfficialThemeId, readInbox, removeInboxItem, resolveAndDownloadInstall, type InstallCandidate } from './protocol.ts'
import type { Updater } from './updates.ts'

/**
 * Starts cc-haha with the DevTools protocol on a pipe, and dresses every
 * window it opens in the chosen theme. Lives exactly as long as cc-haha:
 * when cc-haha quits, this returns; when this process ends, the pipe closes
 * and cc-haha quits with it.
 */

export const WORLD = 'cc-haha-skin'
const BINDING = '__ccHahaSkinSend'
export const GITHUB_REPO_URL = 'https://github.com/yfcyy889-ops/cc-haha-skin'
const here = dirname(fileURLToPath(import.meta.url))
const RENDERER = readFileSync(join(here, 'renderer.js'), 'utf8')
const DEFAULT_MANAGER_VERSION: string | null = (() => {
  try {
    const raw = JSON.parse(readFileSync(join(here, '..', 'version.json'), 'utf8')) as { version?: unknown }
    return typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : null
  } catch {
    return null
  }
})()

/**
 * The engine's ambient effects (packages/engine/src/ambient.ts) as plain
 * script for the window: types stripped, the exports turned into one object.
 * The file has no imports, so this is all it needs.
 */
export function ambientSource(): string {
  const ts = readFileSync(join(here, '..', '..', '..', 'packages', 'engine', 'src', 'ambient.ts'), 'utf8')
  process.removeAllListeners('warning') // type stripping is still marked experimental
  const js = stripTypeScriptTypes(ts, { mode: 'strip' }).replace(/^export (?=function|const)/gm, '')
  return `(() => {\n${js}\nreturn { startAmbient }\n})()`
}
const AMBIENT = ambientSource()

/** The bounded pixel analysis is shared with the engine; no browser/network dependencies. */
function backgroundFocusSource(): string {
  const ts = readFileSync(join(here, '..', '..', '..', 'packages', 'engine', 'src', 'background-focus.ts'), 'utf8')
  const js = stripTypeScriptTypes(ts, { mode: 'strip' }).replace(/^export (?=function|const)/gm, '')
  return `(() => {\n${js}\nreturn { analyzeBackgroundFocus }\n})()`
}
const FOCUS = backgroundFocusSource()

export type ManagerOptions = {
  /** cc-haha's executable. */
  app: string
  /** Extra arguments for cc-haha (from the shortcut, e.g. a folder to open). */
  args?: string[]
  env?: NodeJS.ProcessEnv
  library: Library
  log: (line: string) => void
  /** Open the themes folder in the system file manager. */
  openFolder: (path: string) => void
  /** Open a trusted https/http URL in the user's default browser (e.g. online Studio). */
  openUrl?: (url: string) => void
  updater?: Updater
  /** Log every protocol message (long). */
  trace?: boolean
  /** How long to wait for cc-haha's first window before giving up, ms. */
  startTimeoutMs?: number
  /** How long to wait for live render verification (CSS + background image decode), ms. */
  verifyRenderTimeoutMs?: number
  /** Periodic interval for refreshing live-status.json heartbeat while running, ms (default 10000). */
  liveHeartbeatMs?: number
  spawnImpl?: typeof spawn
  /** One-click protocol (`cc-haha-skin://install`) download & verification options. */
  protocol?: {
    origin?: string
    allowedOrigins?: readonly string[]
    allowLoopbackHttp?: boolean
    managerVersion?: string
    fetchImpl?: typeof fetch
    maxBytes?: number
    timeoutMs?: number
  }
}

export type ManagerResult =
  | { status: 'closed'; code: number | null }
  | { status: 'already-running' }
  | { status: 'no-pipe' }
  | { status: 'failed'; message: string }

/** "claude-code-desktop/0.7.3" (or the product name) in the user agent. */
export function versionFromUserAgent(ua: string): string | null {
  const m = /(?:^|\s)(?:claude-code-desktop|Claude[ -]Code[ -]Haha)\/(\d+\.\d+\.\d+)\b/i.exec(ua) ?? /(?:^|\s)[\w.-]+\/(\d+\.\d+\.\d+)\s+Chrome\//.exec(ua)
  return m ? m[1] : null
}

/**
 * Auxiliary/background cc-haha targets (v0.9.3+ Usage Widget, Theme DIY workshop popup,
 * Pet window, and hidden P2P data: host) that must not be skinned or participate in render verification.
 */
export function isAuxiliaryTargetUrl(url: string | null | undefined): boolean {
  if (typeof url !== 'string' || !url.trim()) return false
  const u = url.trim()
  if (/^data:/i.test(u)) return true
  const route = u.match(/[?#].*$/)?.[0] || ''
  return /[?#&](?:petWindow|usageWidgetWindow|themeDiyWindow)=1(?:[&#]|$)/i.test(route)
    || /(?:[?#&]pet|#\/pet)(?:=1)?(?:[&#/?]|$)/i.test(route)
}

/** The script registered in every new document of cc-haha's windows, with the theme's stylesheet already inside. */
export function rendererSource(initial: { id: string; css: string; hero?: string; picture: { sha256: string; mimeType: string } | null; presentation?: Presentation | null } | null): string {
  // JSON is valid JavaScript; </script> cannot matter here (not HTML), but U+2028/9 are escaped for older engines.
  const json = JSON.stringify(initial).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  const replacements: Record<string, string> = {
    '/*INITIAL*/ null': json,
    '/*AMBIENT*/ null': AMBIENT,
    '/*FOCUS*/ null': FOCUS,
    '/*PROFILES*/ []': JSON.stringify(UI_PROFILE_GROUPS),
  }
  return RENDERER.replace(
    /\/\*INITIAL\*\/ null|\/\*AMBIENT\*\/ null|\/\*FOCUS\*\/ null|\/\*PROFILES\*\/ \[\]/g,
    m => replacements[m],
  )
}

/** Delete an environment variable name, matching case-insensitively on Windows. */
export function deleteEnvVar(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform = process.platform): void {
  if (platform !== 'win32') {
    delete env[name]
    return
  }
  const target = name.toLowerCase()
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === target) delete env[key]
  }
}

/** Read an environment variable, matching case-insensitively on Windows. */
export function getEnvVar(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform = process.platform): string | undefined {
  if (platform !== 'win32') return env[name]
  if (Object.hasOwn(env, name)) return env[name]
  const target = name.toLowerCase()
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === target) return env[key]
  }
  return undefined
}

/** Strip runtime-mode, Node option, and launcher-injected proxy env vars before spawning GUI cc-haha. */
export function cleanChildEnv(sourceEnv: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...sourceEnv }
  deleteEnvVar(env, 'ELECTRON_RUN_AS_NODE', platform)
  deleteEnvVar(env, 'NODE_OPTIONS', platform)
  const injectedProxy = getEnvVar(env, 'CC_HAHA_SKIN_PROXY_ENV', platform)
  if (typeof injectedProxy === 'string' && injectedProxy.trim()) {
    const allowed = new Set(['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_USE_ENV_PROXY'])
    for (const rawKey of injectedProxy.split(',')) {
      const key = rawKey.trim().toUpperCase()
      if (allowed.has(key)) deleteEnvVar(env, key, platform)
    }
  }
  deleteEnvVar(env, 'CC_HAHA_SKIN_PROXY_ENV', platform)
  deleteEnvVar(env, 'CC_HAHA_SKIN_LAUNCHER_CAP', platform)
  return env
}

/** Build spawn arguments for cc-haha, keeping internal flags before `--` and positional arguments strictly after `--`. */
export function buildCcHahaArgs(extraArgs?: string[]): string[] {
  const extra = extraArgs ?? []
  if (!extra.length) return ['--remote-debugging-pipe']
  if (extra.includes('--')) return ['--remote-debugging-pipe', ...extra]
  const firstPositional = extra.findIndex(a => !a.startsWith('-'))
  if (firstPositional === -1) return ['--remote-debugging-pipe', ...extra]
  return [
    '--remote-debugging-pipe',
    ...extra.slice(0, firstPositional),
    '--',
    ...extra.slice(firstPositional),
  ]
}

/* ── Messages from the page ───────────────────────────────────────── */

export type PageMessage =
  | { t: 'hello'; lang: 'zh' | 'en' }
  | { t: 'list' }
  | { t: 'use'; id: string | null }
  | { t: 'preview'; id: string | null }
  | { t: 'random' }
  | { t: 'remove'; id: string }
  | { t: 'picture'; sha256: string }
  | { t: 'import'; data: string }
  | { t: 'open'; what: 'folder' | 'site' | 'help' | 'github' | 'mcp-help' | 'mcp-studio' }
  | { t: 'open'; what: 'studio'; id: string | null }
  | { t: 'settings-export' }
  | { t: 'settings-import'; json: string }
  | { t: 'tweak'; id: string; tweak: Record<string, unknown> }
  | { t: 'presentation'; id: string; presentation: Presentation | null }
  | { t: 'favorite'; id: string; on: boolean }
  | { t: 'schedule'; schedule: Record<string, unknown> }
  | { t: 'pet'; id: string }
  | { t: 'update-check' | 'update-download' }
  | { t: 'update-config'; autoCheck?: boolean; autoInstall?: boolean }
  | { t: 'update-import'; data: string }
  | { t: 'install-confirm'; requestId: string }
  | { t: 'install-cancel'; requestId: string }

const MAX_IMPORT_BASE64 = Math.ceil((32 * 1024 * 1024) / 3) * 4

/** Each message is checked field by field; anything else is dropped. */
export function parsePageMessage(payload: unknown): PageMessage | null {
  if (typeof payload !== 'string' || payload.length > MAX_IMPORT_BASE64 + 200) return null
  let m: Record<string, unknown>
  try { m = JSON.parse(payload) } catch { return null }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null
  switch (m.t) {
    case 'update-check':
    case 'update-download':
      return Object.keys(m).length === 1 ? { t: m.t } : null
    case 'update-config': {
      if (!Object.keys(m).every(k => ['t', 'autoCheck', 'autoInstall'].includes(k))) return null
      if ('autoCheck' in m && typeof m.autoCheck !== 'boolean' || 'autoInstall' in m && typeof m.autoInstall !== 'boolean') return null
      if (!('autoCheck' in m) && !('autoInstall' in m)) return null
      return { t: 'update-config', ...(typeof m.autoCheck === 'boolean' ? { autoCheck: m.autoCheck } : {}), ...(typeof m.autoInstall === 'boolean' ? { autoInstall: m.autoInstall } : {}) }
    }
    case 'update-import':
      return Object.keys(m).length === 2 && typeof m.data === 'string' && m.data.length <= MAX_IMPORT_BASE64 && /^[A-Za-z0-9+/]*={0,2}$/.test(m.data) ? { t: 'update-import', data: m.data } : null
    case 'hello': return { t: 'hello', lang: m.lang === 'en' ? 'en' : 'zh' }
    case 'list': return { t: 'list' }
    case 'use':
    case 'preview':
      if (m.id === null) return { t: m.t, id: null }
      return isCustomThemeId(m.id) ? { t: m.t, id: m.id } : null
    case 'random': return { t: 'random' }
    case 'favorite':
      return Object.keys(m).length === 3 && isCustomThemeId(m.id) && typeof m.on === 'boolean' ? { t: 'favorite', id: m.id, on: m.on } : null
    case 'presentation': {
      if (Object.keys(m).length !== 3 || !isCustomThemeId(m.id)) return null
      if (m.presentation === null) return { t: 'presentation', id: m.id, presentation: null }
      const checked = checkedPresentation(m.presentation)
      return checked.ok ? { t: 'presentation', id: m.id, presentation: checked.presentation } : null
    }
    case 'tweak': {
      const tweak = plainObject(m.tweak)
      return isCustomThemeId(m.id) && tweak ? { t: 'tweak', id: m.id, tweak } : null
    }
    case 'schedule': {
      const schedule = plainObject(m.schedule)
      return schedule ? { t: 'schedule', schedule } : null
    }
    case 'pet': return isCustomThemeId(m.id) ? { t: 'pet', id: m.id } : null
    case 'remove': return isCustomThemeId(m.id) ? { t: 'remove', id: m.id } : null
    case 'picture': return typeof m.sha256 === 'string' && /^[0-9a-f]{64}$/.test(m.sha256) ? { t: 'picture', sha256: m.sha256 } : null
    case 'import':
      return typeof m.data === 'string' && m.data.length <= MAX_IMPORT_BASE64 && /^[A-Za-z0-9+/]*={0,2}$/.test(m.data) ? { t: 'import', data: m.data } : null
    case 'open':
      if ((m.what === 'folder' || m.what === 'site' || m.what === 'help' || m.what === 'github' || m.what === 'mcp-help' || m.what === 'mcp-studio') && Object.keys(m).length === 2) {
        return { t: 'open', what: m.what }
      }
      if (m.what === 'studio') {
        if (!Object.keys(m).every(k => k === 't' || k === 'what' || k === 'id')) return null
        if (m.id === undefined || m.id === null) return { t: 'open', what: 'studio', id: null }
        return isCustomThemeId(m.id) ? { t: 'open', what: 'studio', id: m.id } : null
      }
      return null
    case 'settings-export':
      return Object.keys(m).length === 1 ? { t: 'settings-export' } : null
    case 'settings-import':
      return Object.keys(m).length === 2 && typeof m.json === 'string' && m.json.length > 0 && m.json.length <= 256 * 1024
        ? { t: 'settings-import', json: m.json }
        : null
    case 'install-confirm':
    case 'install-cancel':
      return Object.keys(m).length === 2 && typeof m.requestId === 'string' && /^[0-9a-f]{16}$/.test(m.requestId)
        ? { t: m.t, requestId: m.requestId }
        : null
    default: return null
  }
}

/* ── The manager ──────────────────────────────────────────────────── */

type Frame = { id?: string; parentId?: string; url?: string; urlFragment?: string }

type Page = {
  sessionId: string
  scriptId: string | null
  contextId: number | null
  mainFrameId: string | null
  contextFrames: Map<number, string>
}

export class Manager {
  #o: ManagerOptions
  #cdp: CdpPipe | null = null
  #child: ReturnType<typeof spawn> | null = null
  #stopTimer: ReturnType<typeof setTimeout> | null = null
  #pages = new Map<string, Page>()
  #version: string | null = null
  #currentId: string | null = null
  #clock: ReturnType<typeof setInterval> | null = null
  #period: 'day' | 'night' | null = null
  #inboxWatcher: FSWatcher | null = null
  #inboxTimer: ReturnType<typeof setInterval> | null = null
  #inboxBusy = false
  #mcpWatcher: FSWatcher | null = null
  #mcpTimer: ReturnType<typeof setInterval> | null = null
  #mcpDrain: Promise<void> | null = null
  #mcpPending = false
  #liveHeartbeatTimer: ReturnType<typeof setInterval> | null = null
  #themeOpQueue: Promise<unknown> = Promise.resolve()
  #themeOpInFlight = 0
  #running = false
  #lastCommand: LiveCommandReceipt | null = null
  #pendingInstalls = new Map<string, InstallCandidate>()
  #activePromptId: string | null = null

  constructor(options: ManagerOptions) {
    this.#o = options
  }

  get version() { return this.#version }
  get currentId() { return this.#currentId }
  /** The protocol connection and the windows' sessions — for tests and diagnosis. */
  get connection() { return { cdp: this.#cdp, sessions: [...this.#pages.keys()] } }

  async notifyUpdates() {
    if (this.#o.updater) await this.#broadcast({ t: 'updates', update: this.#o.updater.view() })
  }

  /** Run cc-haha until it quits. */
  async run(): Promise<ManagerResult> {
    const o = this.#o
    // Strip ELECTRON_RUN_AS_NODE, NODE_OPTIONS, and launcher-injected proxy vars (case-insensitively on Windows).
    const env = cleanChildEnv(o.env ?? process.env)
    const child = (o.spawnImpl ?? spawn)(o.app, buildCcHahaArgs(o.args), {
      env,
      stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
      windowsHide: false,
    })
    this.#child = child
    const exited = new Promise<number | null>(resolve => {
      child.once('exit', code => resolve(code))
      child.once('error', err => { o.log(`could not start cc-haha: ${err.message}`); resolve(-1) })
    })
    const out = child.stdio[3] as NodeJS.WritableStream | null
    const input = child.stdio[4] as NodeJS.ReadableStream | null
    if (!out || !input) return { status: 'failed', message: 'no pipe to cc-haha' }
    const cdp = new CdpPipe(out as never, input as never)
    if (o.trace) cdp.trace = (dir, text) => o.log(`${dir} ${text.length > 400 ? text.slice(0, 400) + '…' : text}`)
    this.#cdp = cdp
    cdp.on(e => { void this.#onEvent(e) })

    this.#currentId = o.library.current()

    // The first call tells whether this cc-haha speaks the protocol on the pipe at all.
    let startTimer: ReturnType<typeof setTimeout> | undefined
    const hello = await Promise.race([
      cdp.send<{ userAgent: string }>('Browser.getVersion').then(v => ({ ok: true as const, v }), e => ({ ok: false as const, e })),
      exited.then(code => ({ ok: false as const, exited: code })),
      new Promise<{ ok: false; timeout: true }>(r => {
        const t = setTimeout(() => r({ ok: false, timeout: true }), o.startTimeoutMs ?? 20_000)
        t.unref?.()
        startTimer = t
      }),
    ])
    clearTimeout(startTimer)
    if (!hello.ok) {
      if ('exited' in hello) {
        // Quit at once without a window: another cc-haha holds the single-instance lock.
        o.log(`cc-haha exited at once (code ${hello.exited}); it is probably already running`)
        return { status: 'already-running' }
      }
      o.log('cc-haha did not answer on the debugging pipe')
      cdp.close()
      try { child.kill() } catch { /* gone */ }
      return { status: 'no-pipe' }
    }
    this.#version = versionFromUserAgent(hello.v.userAgent)
    o.log(`cc-haha ${this.#version ?? '(version unknown)'}: ${hello.v.userAgent}`)

    await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
    // Windows that existed before auto-attach was on.
    const { targetInfos } = await cdp.send<{ targetInfos: Array<{ targetId: string; type: string; url?: string; attached: boolean }> }>('Target.getTargets')
    for (const t of targetInfos) {
      if (t.type === 'page' && !t.attached && !isAuxiliaryTargetUrl(t.url)) {
        const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: t.targetId, flatten: true })
        await this.#setupPage(sessionId, false)
      }
    }

    this.#running = true
    this.#writeLiveStatus(true)
    this.#startLiveHeartbeat()
    this.#startClock()
    this.#startInbox()
    this.#startMcpBridge()
    const code = await exited
    if (this.#stopTimer) { clearTimeout(this.#stopTimer); this.#stopTimer = null }
    this.#running = false
    this.#child = null
    this.#stopLiveHeartbeat()
    this.#stopMcpBridge()
    this.#stopInbox()
    this.#stopClock()
    this.#writeLiveStatus(false)
    cdp.close()
    o.log(`cc-haha closed (code ${code})`)
    return { status: 'closed', code }
  }

  /** Ask cc-haha to quit cleanly (Browser.close + closing the debugging pipe). */
  stop() {
    this.#running = false
    this.#stopLiveHeartbeat()
    this.#stopMcpBridge()
    this.#stopInbox()
    this.#stopClock()
    this.#writeLiveStatus(false)
    const cdp = this.#cdp
    const child = this.#child
    if (cdp) {
      void cdp.send('Browser.close').catch(() => {})
      setTimeout(() => { cdp.close() }, 150).unref?.()
    }
    if (child && !this.#stopTimer) {
      this.#stopTimer = setTimeout(() => {
        this.#stopTimer = null
        try { child.kill() } catch { /* already gone */ }
      }, 4000)
      this.#stopTimer.unref?.()
    }
  }

  #managerVersion(): string | null {
    return this.#o.protocol?.managerVersion ?? this.#o.updater?.view().version ?? DEFAULT_MANAGER_VERSION
  }

  #writeLiveStatus(running: boolean) {
    try {
      writeLiveStatus(this.#o.library.dataDir, {
        v: 1,
        pid: process.pid,
        running,
        ccHahaVersion: this.#version,
        managerVersion: this.#managerVersion(),
        currentThemeId: this.#currentId,
        pages: running ? this.#pages.size : 0,
        verified: this.#version ? SKIN_VERIFIED_VERSIONS.includes(this.#version) : false,
        updatedAt: Date.now(),
        lastCommand: this.#lastCommand,
      })
    } catch (error) {
      this.#o.log(`could not write live-status.json: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  #publishLiveStatus() {
    if (!this.#running) return
    this.#writeLiveStatus(true)
  }

  #startLiveHeartbeat() {
    this.#stopLiveHeartbeat()
    const rawInterval = this.#o.liveHeartbeatMs ?? 10_000
    const intervalMs = Math.max(20, Math.min(rawInterval, 60_000))
    this.#liveHeartbeatTimer = setInterval(() => { this.#publishLiveStatus() }, intervalMs)
    this.#liveHeartbeatTimer.unref?.()
  }

  #stopLiveHeartbeat() {
    if (this.#liveHeartbeatTimer) clearInterval(this.#liveHeartbeatTimer)
    this.#liveHeartbeatTimer = null
  }

  #enqueueThemeOp<T>(fn: () => Promise<T>): Promise<T> {
    this.#themeOpInFlight++
    const run = async (): Promise<T> => {
      try {
        return await fn()
      } finally {
        this.#themeOpInFlight--
      }
    }
    const next = this.#themeOpQueue.then(run, run)
    this.#themeOpQueue = next.then(() => undefined, () => undefined)
    return next
  }

  #startMcpBridge() {
    try {
      const dir = ensureSafeMcpCommandsDir(this.#o.library.dataDir)
      this.#mcpWatcher = watch(dir, () => { void this.processMcpCommands() })
      this.#mcpWatcher.on('error', () => { /* polling fallback handles it */ })
    } catch (error) {
      this.#o.log(`MCP bridge watcher disabled: ${error instanceof Error ? error.message : String(error)}`)
    }
    this.#mcpTimer = setInterval(() => { void this.processMcpCommands() }, 1000)
    this.#mcpTimer.unref?.()
    void this.processMcpCommands()
  }

  #stopMcpBridge() {
    try { this.#mcpWatcher?.close() } catch { /* ignore */ }
    this.#mcpWatcher = null
    if (this.#mcpTimer) clearInterval(this.#mcpTimer)
    this.#mcpTimer = null
  }

  /** Process pending local MCP live-bridge commands. Exposed for tests. */
  async processMcpCommands(): Promise<void> {
    if (!this.#cdp || this.#cdp.closed) return
    this.#mcpPending = true
    if (this.#mcpDrain) return this.#mcpDrain
    const drain = (async () => {
      const dataDir = this.#o.library.dataDir
      while (this.#mcpPending) {
        this.#mcpPending = false
        if (!this.#cdp || this.#cdp.closed) break
        const cmds = readMcpCommands(dataDir)
        if (!cmds.length) continue
        let cmd: (typeof cmds)[number] | null = null
        let remaining = 0
        for (let i = 0; i < cmds.length; i++) {
          if (claimMcpCommand(cmds[i].file)) {
            cmd = cmds[i]
            remaining = cmds.length - i - 1
            break
          }
        }
        if (!cmd) break
        const receipt = await this.#executeMcpCommand(cmd)
        this.#lastCommand = receipt
        try {
          writeCommandReceipt(dataDir, receipt)
        } catch (error) {
          this.#o.log(`could not write MCP receipt ${cmd.id}: ${error instanceof Error ? error.message : String(error)}`)
        }
        if (this.#running) this.#writeLiveStatus(true)
        if (remaining > 0) this.#mcpPending = true
      }
    })()
    this.#mcpDrain = drain
    try {
      await drain
    } finally {
      if (this.#mcpDrain === drain) this.#mcpDrain = null
      if (this.#mcpPending && this.#cdp && !this.#cdp.closed) {
        void this.processMcpCommands()
      }
    }
  }

  async #executeMcpCommand(cmd: McpCommand): Promise<LiveCommandReceipt> {
    const lib = this.#o.library
    try {
      switch (cmd.action) {
        case 'apply-theme':
          return await this.#enqueueThemeOp(async () => {
            await lib.list()
            const previousId = this.#currentId
            if (cmd.themeId !== null && !(await lib.get(cmd.themeId))) {
              return {
                id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
                renderVerified: false, rollback: null, code: 'theme-not-found',
                message: `Theme ${cmd.themeId} not found in library.`, at: Date.now(),
              }
            }
            const applied = await this.#use(cmd.themeId)
            if (!applied || this.#currentId !== cmd.themeId) {
              const rb = await this.#rollbackAndVerify(previousId)
              const rbConfirmed = rb.verified && !rb.skippedLegacy
              await this.#broadcast(await this.#libraryMessage())
              return {
                id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
                renderVerified: false,
                rollback: rbConfirmed ? 'verified' : 'unconfirmed',
                code: rbConfirmed ? 'apply-failed' : 'rollback-unconfirmed',
                message: rbConfirmed
                  ? `Applying ${cmd.themeId ?? 'original'} failed; rolled back and verified ${previousId ?? 'original'}.`
                  : `Applying ${cmd.themeId ?? 'original'} failed and rollback to ${previousId ?? 'original'} could not be confirmed.`,
                at: Date.now(),
              }
            }
            const targetPayload = await this.#payload(cmd.themeId)
            const check = await this.#verifyPagesRender({
              id: cmd.themeId,
              expectCss: cmd.themeId !== null,
              pictureSha256: targetPayload?.picture?.sha256 ?? null,
            })
            if (!check.ok) {
              this.#o.log(`MCP apply-theme render verification failed (${check.reason ?? 'unknown'}), rolling back ${cmd.themeId ?? 'original'} -> ${previousId ?? 'original'}`)
              const rb = await this.#rollbackAndVerify(previousId)
              const rbConfirmed = rb.verified && !rb.skippedLegacy
              await this.#broadcast(await this.#libraryMessage())
              return {
                id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
                renderVerified: false,
                rollback: rbConfirmed ? 'verified' : 'unconfirmed',
                code: rbConfirmed ? 'render-verify-failed' : 'rollback-unconfirmed',
                message: rbConfirmed
                  ? `Render verification failed (${check.reason ?? 'unknown'}); rolled back and verified ${previousId ?? 'original'}.`
                  : `Render verification failed (${check.reason ?? 'unknown'}) and rollback to ${previousId ?? 'original'} could not be confirmed.`,
                at: Date.now(),
              }
            }
            await this.#broadcast(await this.#libraryMessage())
            return {
              id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: true,
              renderVerified: !check.skippedLegacy, rollback: null, code: null,
              message: cmd.themeId ? `Applied theme ${cmd.themeId}.` : 'Restored original cc-haha theme.',
              at: Date.now(),
            }
          })
        case 'preview-theme': {
          if (this.#themeOpInFlight > 0) {
            return {
              id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
              renderVerified: false, rollback: null, code: 'busy',
              message: 'Theme operation in progress; preview suppressed.', at: Date.now(),
            }
          }
          await lib.list()
          if (cmd.themeId !== null && !(await lib.get(cmd.themeId))) {
            return {
              id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
              renderVerified: false, rollback: null, code: 'theme-not-found',
              message: `Theme ${cmd.themeId} not found in library.`, at: Date.now(),
            }
          }
          const targetId = cmd.themeId ?? this.#currentId
          const payload = await this.#payload(targetId)
          if (this.#themeOpInFlight > 0) {
            return {
              id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
              renderVerified: false, rollback: null, code: 'busy',
              message: 'Theme operation in progress; preview suppressed.', at: Date.now(),
            }
          }
          await this.#broadcast({
            t: 'theme',
            preview: cmd.themeId !== null,
            ...(payload ?? { id: null, css: '', hero: null, picture: null }),
          })
          return {
            id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: true,
            renderVerified: false, rollback: null, code: null,
            message: cmd.themeId ? `Previewing theme ${cmd.themeId}.` : 'Ended theme preview.',
            at: Date.now(),
          }
        }
        case 'set-tweaks':
          return await this.#enqueueThemeOp(async () => {
            await lib.list()
            const valid = plainObject(cmd.tweaks)
            if (!valid) {
              return {
                id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
                renderVerified: false, rollback: null, code: 'invalid-tweaks',
                message: 'Invalid tweaks payload.', at: Date.now(),
              }
            }
            if (!(await lib.get(cmd.themeId))) {
              return {
                id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
                renderVerified: false, rollback: null, code: 'theme-not-found',
                message: `Theme ${cmd.themeId} not found in library.`, at: Date.now(),
              }
            }
            const previous = lib.tweaks(cmd.themeId)
            const tweak = { ...valid }
            if (Object.keys(tweak).length && previous.presentation && (!('profile' in tweak) || tweak.profile === previous.profile)) {
              tweak.presentation = previous.presentation
            }
            lib.setTweaks(cmd.themeId, tweak)
            if (cmd.themeId === this.#currentId) {
              const initial = await this.#initial()
              for (const pg of this.#pages.values()) pg.scriptId = await this.#register(pg, initial).catch(() => pg.scriptId)
              await this.#broadcast({ t: 'theme', ...(initial ?? { id: null, css: '', hero: null, picture: null }) })
            }
            await this.#broadcast(await this.#libraryMessage())
            return {
              id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: true,
              renderVerified: false, rollback: null, code: null,
              message: `Updated tweaks for ${cmd.themeId}.`, at: Date.now(),
            }
          })
        case 'set-schedule':
          return await this.#enqueueThemeOp(async () => {
            await lib.list()
            const valid = plainObject(cmd.schedule)
            if (!valid) {
              return {
                id: cmd.id, action: cmd.action, themeId: null, ok: false,
                renderVerified: false, rollback: null, code: 'invalid-schedule',
                message: 'Invalid schedule payload.', at: Date.now(),
              }
            }
            lib.setSchedule(valid)
            this.#period = null
            await this.#applyScheduleTick()
            await this.#broadcast(await this.#libraryMessage())
            return {
              id: cmd.id, action: cmd.action, themeId: null, ok: true,
              renderVerified: false, rollback: null, code: null,
              message: 'Updated day/night theme schedule.', at: Date.now(),
            }
          })
        case 'install-pet':
          return await this.#enqueueThemeOp(async () => {
            await lib.list()
            const r = await lib.installPet(cmd.themeId)
            await this.#broadcast(await this.#libraryMessage())
            if (r.ok) {
              return {
                id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: true,
                renderVerified: false, rollback: null, code: null,
                message: `Installed desktop pet "${r.name}" for ${cmd.themeId}.`, at: Date.now(),
              }
            }
            return {
              id: cmd.id, action: cmd.action, themeId: cmd.themeId, ok: false,
              renderVerified: false, rollback: null, code: r.code,
              message: `Failed to install desktop pet for ${cmd.themeId} (${r.code}).`, at: Date.now(),
            }
          })
      }
    } catch (error) {
      this.#o.log(`MCP command ${cmd.action} (${cmd.id}) failed: ${error instanceof Error ? error.message : String(error)}`)
      return {
        id: cmd.id,
        action: cmd.action,
        themeId: 'themeId' in cmd ? cmd.themeId : null,
        ok: false,
        renderVerified: false,
        rollback: null,
        code: 'internal-error',
        message: 'Internal manager error',
        at: Date.now(),
      }
    }
  }

  #startInbox() {
    const dir = inboxDir(this.#o.library.dataDir)
    try {
      mkdirSync(dir, { recursive: true })
      this.#inboxWatcher = watch(dir, () => { void this.processInbox() })
      this.#inboxWatcher.on('error', () => { /* polling fallback handles it */ })
    } catch { /* polling fallback handles it */ }
    this.#inboxTimer = setInterval(() => { void this.processInbox() }, 2000)
    this.#inboxTimer.unref?.()
    void this.processInbox()
  }

  #stopInbox() {
    try { this.#inboxWatcher?.close() } catch { /* ignore */ }
    this.#inboxWatcher = null
    if (this.#inboxTimer) clearInterval(this.#inboxTimer)
    this.#inboxTimer = null
  }

  #promptView(c: InstallCandidate) {
    return {
      requestId: c.requestId,
      id: c.id,
      packId: c.packId,
      isOfficial: c.isOfficial,
      name: c.name,
      author: c.author,
      version: c.version,
      license: c.license,
      sourceUrl: c.sourceUrl,
      bytes: c.bytes,
      readability: c.readability,
      requiresManager: c.requiresManager,
      requiresWarning: c.requiresWarning,
      existing: c.existing,
    }
  }

  /** Check the inbox directory for one-click install requests. Exposed for tests. */
  async processInbox(): Promise<void> {
    if (this.#inboxBusy || this.#activePromptId) return
    const items = readInbox(this.#o.library.dataDir)
    if (!items.length) return
    const item = items[0]
    this.#inboxBusy = true
    try {
      let candidate: InstallCandidate | null = null
      if (isOfficialThemeId(item.id)) {
        const local = await this.#o.library.get(item.id)
        if (
          local &&
          local.entry.source === 'official' &&
          local.entry.id === item.id &&
          (!item.version || local.entry.version === item.version)
        ) {
          candidate = { ...candidateFromLocalOfficial(local), inboxFile: item.file }
        }
      }
      if (!candidate) {
        const existing = new Set((await this.#o.library.list()).map(t => t.id))
        const res = await resolveAndDownloadInstall(
          { id: item.id, version: item.version },
          { ...(this.#o.protocol ?? {}), existingIds: existing },
        )
        if (!res.ok) {
          this.#o.log(`one-click install refused (${res.code}): ${res.message}`)
          removeInboxItem(item.file)
          await this.#broadcast({ t: 'result', op: 'protocol-install', ok: false, code: res.code, message: res.message })
          return
        }
        candidate = {
          ...res.candidate,
          inboxFile: item.file,
          existing: res.candidate.existing || existing.has(res.candidate.id),
        }
      }
      this.#pendingInstalls.set(candidate.requestId, candidate)
      this.#activePromptId = candidate.requestId
      this.#o.log(`one-click install ready for user confirmation: ${candidate.name} (${candidate.id}@${candidate.version})`)
      await this.#broadcast({ t: 'install-prompt', prompt: this.#promptView(candidate) })
    } finally {
      this.#inboxBusy = false
    }
  }

  /** Day and night themes: checked every half minute, switched when the part of the day changes. */
  #startClock() {
    void this.#tick()
    this.#clock = setInterval(() => { void this.#tick() }, 30_000)
    this.#clock.unref?.()
  }

  #stopClock() {
    if (this.#clock) clearInterval(this.#clock)
    this.#clock = null
  }

  /** Apply the schedule now. Exposed for tests, with the time to use. */
  async tick(now = new Date()) { return this.#tick(now) }

  async #tick(now = new Date()) {
    if (this.#themeOpInFlight > 0) return
    return this.#enqueueThemeOp(() => this.#applyScheduleTick(now))
  }

  async #applyScheduleTick(now = new Date()) {
    const sch = this.#o.library.settings().schedule
    if (!sch.on) { this.#period = null; return }
    const period = periodAt(sch, now)
    if (period === this.#period) return
    this.#period = period
    const id = period === 'day' ? sch.day : sch.night
    if (id === undefined || id === this.#currentId) return
    if (id && !(await this.#o.library.get(id))) return
    this.#o.log(`schedule: ${period}, wearing ${id ?? 'nothing'}`)
    await this.#use(id)
    await this.#broadcast(await this.#libraryMessage())
  }

  async #onEvent(e: CdpEvent) {
    const cdp = this.#cdp!
    try {
      if (e.method === 'Target.attachedToTarget') {
        const p = e.params as { sessionId: string; targetInfo: { type: string; url: string }; waitingForDebugger: boolean }
        if (p.targetInfo.type === 'page' && !isAuxiliaryTargetUrl(p.targetInfo.url)) {
          await this.#setupPage(p.sessionId, p.waitingForDebugger)
          if (this.#running) this.#writeLiveStatus(true)
        }
        else if (p.waitingForDebugger) await cdp.send('Runtime.runIfWaitingForDebugger', {}, p.sessionId).catch(() => {})
      } else if (e.method === 'Target.detachedFromTarget') {
        this.#pages.delete(String((e.params as { sessionId: string }).sessionId))
        if (this.#running) this.#writeLiveStatus(true)
      } else if (e.method === 'Runtime.executionContextCreated' && e.sessionId) {
        const page = this.#pages.get(e.sessionId)
        const ctx = (e.params as { context?: { id?: number; auxData?: { frameId?: string } } })?.context
        if (page && ctx && typeof ctx.id === 'number' && typeof ctx.auxData?.frameId === 'string') {
          page.contextFrames.set(ctx.id, ctx.auxData.frameId)
        }
      } else if (e.method === 'Runtime.executionContextDestroyed' && e.sessionId) {
        const page = this.#pages.get(e.sessionId)
        const id = (e.params as { executionContextId?: number })?.executionContextId
        if (page && typeof id === 'number') {
          page.contextFrames.delete(id)
          if (page.contextId === id) page.contextId = null
        }
      } else if (e.method === 'Page.frameNavigated' && e.sessionId) {
        const page = this.#pages.get(e.sessionId)
        const frame = (e.params as { frame?: Frame }).frame
        if (page && frame) this.#trackMainFrame(page, frame)
      } else if (e.method === 'Runtime.bindingCalled' && e.sessionId) {
        const p = e.params as { name: string; payload: string; executionContextId: number }
        if (p.name !== BINDING) return
        const page = this.#pages.get(e.sessionId)
        if (!page) return
        const frameId = page.contextFrames.get(p.executionContextId)
        if (page.mainFrameId && frameId && frameId !== page.mainFrameId) {
          this.#o.log(`ignored binding call from subframe ${frameId}`)
          return
        }
        page.contextId = p.executionContextId
        const msg = parsePageMessage(p.payload)
        if (msg) await this.#handle(page, msg)
        else {
          // A rejected appearance save needs an explicit visible result; no partial form is persisted.
          try {
            if (p.payload.length <= 100_000 && JSON.parse(p.payload)?.t === 'presentation') await this.#reply(page, { t: 'result', op: 'presentation', ok: false, code: 'invalid-presentation' })
          } catch { /* malformed JSON has no operation to reply to */ }
          this.#o.log('dropped a malformed message from the page')
        }
      } else if (e.method === 'Runtime.executionContextsCleared' && e.sessionId) {
        const page = this.#pages.get(e.sessionId)
        if (page) {
          page.contextFrames.clear()
          page.contextId = null
        }
      }
    } catch (error) {
      this.#o.log(`event ${e.method} failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  #trackMainFrame(page: Page, frame: Frame) {
    if (!frame.id || frame.parentId || this.#pages.get(page.sessionId) !== page) return
    if (isAuxiliaryTargetUrl((frame.url || '') + (frame.urlFragment || ''))) {
      this.#pages.delete(page.sessionId)
      this.#publishLiveStatus()
    } else {
      page.mainFrameId = frame.id
    }
  }

  /**
   * A window paused at its start (auto-attach waits for us) answers nothing
   * until it is told to run, so every set-up command is sent first and the
   * answers are collected after the "run" — the commands still take effect
   * before the page's first script.
   */
  async #setupPage(sessionId: string, waiting: boolean) {
    const cdp = this.#cdp!
    const page: Page = { sessionId, scriptId: null, contextId: null, mainFrameId: null, contextFrames: new Map() }
    this.#pages.set(sessionId, page)
    const initial = await this.#initial()
    const steps: Array<Promise<unknown>> = [
      cdp.send('Runtime.addBinding', { name: BINDING, executionContextName: WORLD }, sessionId),
      cdp.send('Runtime.enable', {}, sessionId),
      cdp.send('Page.enable', {}, sessionId),
      cdp.send<{ frameTree?: { frame?: Frame } }>('Page.getFrameTree', {}, sessionId)
        .then(r => { if (!page.mainFrameId && r?.frameTree?.frame) this.#trackMainFrame(page, r.frameTree.frame) })
        .catch(() => {}),
      this.#register(page, initial).then(id => { page.scriptId = id }),
    ]
    if (waiting) steps.push(cdp.send('Runtime.runIfWaitingForDebugger', {}, sessionId))
    const results = await Promise.allSettled(steps)
    for (const r of results) {
      if (r.status === 'rejected') this.#o.log(`could not prepare a window: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`)
    }
  }

  /**
   * (Re-)register the script for the window's next documents. Only the first
   * registration also runs it in the document already there; after that a
   * live document is updated by message, never by running the script twice.
   */
  async #register(page: Page, initial: Parameters<typeof rendererSource>[0]): Promise<string> {
    const cdp = this.#cdp!
    const first = page.scriptId === null
    if (!first) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: page.scriptId }, page.sessionId).catch(() => {})
    const { identifier } = await cdp.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', {
      source: rendererSource(initial), worldName: WORLD, runImmediately: first,
    }, page.sessionId)
    return identifier
  }

  async #initial() {
    return this.#payload(this.#currentId)
  }

  async #payload(id: string | null) {
    if (!id) return null
    const t = await this.#o.library.get(id)
    if (!t) { if (id === this.#currentId) this.#currentId = null; return null }
    return Library.payload(t, CC_HAHA_PARTS, this.#o.library.tweaks(id))
  }

  async #reply(page: Page, msg: Record<string, unknown>) {
    if (page.contextId === null) return
    try {
      await this.#cdp!.send('Runtime.evaluate', {
        expression: `globalThis.__ccHahaSkin && globalThis.__ccHahaSkin.receive(${JSON.stringify(msg)})`,
        contextId: page.contextId,
      }, page.sessionId)
    } catch (error) {
      // The document went away (a reload, a navigation); its successor says hello again.
      if (error instanceof Error && /context/i.test(error.message)) return
      throw error
    }
  }

  async #broadcast(msg: Record<string, unknown>) {
    for (const page of this.#pages.values()) await this.#reply(page, msg).catch(() => {})
  }

  async #libraryMessage() {
    const lib = this.#o.library
    const themes = await lib.list()
    const view = await Promise.all(themes.map(async (e: ThemeEntry) => {
      const t = await lib.get(e.id)
      return {
        id: e.id, name: e.name, nameEn: e.nameEn, author: e.author, license: e.license.short, version: e.version, source: e.source,
        defaultVariant: e.defaultVariant, swatches: e.swatches, hasPicture: e.hasPicture, pictureSha: t?.picture?.sha256 ?? null,
        profile: e.profile ?? null,
        tags: e.tags ?? [],
        hasEffects: e.hasEffects, stickers: e.stickers, pet: e.pet, petInstalled: e.pet ? lib.petInstalled(e.id) : false,
        particles: Boolean(t?.theme.effects.particles), motion: Boolean(t?.theme.effects.motion && t?.theme.look), glass: t?.theme.look?.glass ?? null,
      }
    }))
    lib.reconcileCollections(themes.map(t => t.id))
    const settings = lib.settings()
    const currentTheme = this.#currentId ? await lib.get(this.#currentId) : null
    const effective = currentTheme ? applySkinTweaks(currentTheme.theme, lib.tweaks(currentTheme.entry.id)) : null
    const withoutPresentation = this.#currentId ? { ...lib.tweaks(this.#currentId) } : null
    if (withoutPresentation) delete withoutPresentation.presentation
    const themeOriginal = currentTheme && withoutPresentation ? applySkinTweaks(currentTheme.theme, withoutPresentation) : null
    return {
      t: 'library', themes: view, current: this.#currentId, version: this.#version,
      managerVersion: this.#managerVersion(),
      verified: this.#version ? SKIN_VERIFIED_VERSIONS.includes(this.#version) : false,
      tweaks: this.#currentId ? lib.tweaks(this.#currentId) : null,
      presentation: effective ? effective.presentation ?? (effective.style.profile ? presentationForProfile(effective.style.profile) : DEFAULT_PRESENTATION) : null,
      themePresentation: themeOriginal ? themeOriginal.presentation ?? (themeOriginal.style.profile ? presentationForProfile(themeOriginal.style.profile) : DEFAULT_PRESENTATION) : null,
      favorites: settings.favorites, recent: settings.recent,
      schedule: settings.schedule,
      update: this.#o.updater?.view() ?? null,
    }
  }

  async #verifyPagesRender(expected: { id: string | null; expectCss?: boolean; pictureSha256?: string | null }): Promise<{ ok: boolean; checkedPages: number; skippedLegacy: boolean; reason: string | null }> {
    const cdp = this.#cdp
    if (!cdp || cdp.closed) return { ok: false, checkedPages: 0, skippedLegacy: false, reason: 'cdp-closed' }
    const livePages = [...this.#pages.values()].filter(p => p.contextId !== null)
    if (livePages.length === 0) return { ok: false, checkedPages: 0, skippedLegacy: false, reason: 'no-active-window' }
    const timeoutMs = Math.max(100, Math.min(this.#o.verifyRenderTimeoutMs ?? 2500, 4000))
    const deadlineMs = timeoutMs + 1500
    const payload = {
      id: expected.id,
      expectCss: expected.expectCss ?? (expected.id !== null),
      pictureSha256: expected.pictureSha256 ?? null,
      timeoutMs,
    }
    const expression = `globalThis.__ccHahaSkin && typeof globalThis.__ccHahaSkin.verifyRender === 'function' ? globalThis.__ccHahaSkin.verifyRender(${JSON.stringify(payload)}) : { ok: false, reason: 'renderer-missing' }`

    type PageOutcome =
      | { kind: 'verified' }
      | { kind: 'pet' }
      | { kind: 'legacy' }
      | { kind: 'failed'; reason: string }

    let sharedTimer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<{ kind: 'failed'; reason: string }>(resolve => {
      const t = setTimeout(() => resolve({ kind: 'failed', reason: 'verify-render-timeout' }), deadlineMs)
      t.unref?.()
      sharedTimer = t
    })

    try {
      const outcomes = await Promise.all(livePages.map(async (page): Promise<PageOutcome> => {
        try {
          const evalPromise = cdp.send<{
            result?: { type?: string; value?: unknown; description?: string }
            exceptionDetails?: unknown
          }>(
            'Runtime.evaluate',
            { expression, contextId: page.contextId, awaitPromise: true, returnByValue: true },
            page.sessionId,
          )
          void evalPromise.catch(() => {})
          const res = await Promise.race([evalPromise, deadline])
          if (res && typeof res === 'object' && 'kind' in res && res.kind === 'failed') {
            return res
          }
          const cdpRes = res as { result?: { type?: string; value?: unknown; description?: string }; exceptionDetails?: unknown } | undefined
          if (cdpRes?.exceptionDetails) {
            return { kind: 'failed', reason: 'eval-exception' }
          }
          if (cdpRes?.result === undefined) {
            return { kind: 'legacy' }
          }
          const val = cdpRes.result.value as { ok?: unknown; skipped?: unknown; reason?: unknown } | undefined
          if (!val || typeof val !== 'object' || val.ok !== true) {
            const reason = typeof val?.reason === 'string' && val.reason ? val.reason : 'render-verify-failed'
            return { kind: 'failed', reason }
          }
          if (val.skipped === 'pet-window' || val.skipped === 'aux-window') {
            return { kind: 'pet' }
          }
          return { kind: 'verified' }
        } catch (error) {
          this.#o.log(`verifyRender eval failed on session ${page.sessionId}: ${error instanceof Error ? error.message : String(error)}`)
          return { kind: 'failed', reason: cdp.closed ? 'cdp-closed' : 'eval-failed' }
        }
      }))

      let verifiedPages = 0
      let petPages = 0
      let legacyPages = 0
      for (const o of outcomes) {
        if (o.kind === 'failed') {
          return { ok: false, checkedPages: livePages.length, skippedLegacy: false, reason: o.reason }
        }
        if (o.kind === 'verified') verifiedPages++
        else if (o.kind === 'pet') petPages++
        else if (o.kind === 'legacy') legacyPages++
      }

      if (legacyPages === 0 && verifiedPages < 1) {
        return {
          ok: false,
          checkedPages: livePages.length,
          skippedLegacy: false,
          reason: petPages > 0 ? 'no-main-window' : 'render-verify-failed',
        }
      }

      return {
        ok: true,
        checkedPages: livePages.length,
        skippedLegacy: legacyPages > 0,
        reason: null,
      }
    } finally {
      clearTimeout(sharedTimer)
    }
  }

  async #rollbackAndVerify(previousId: string | null): Promise<{ verified: boolean; skippedLegacy: boolean; rollback: 'verified' | 'unconfirmed'; reason: string | null }> {
    try {
      const restored = await this.#use(previousId)
      if (!restored || this.#currentId !== previousId) {
        return { verified: false, skippedLegacy: false, rollback: 'unconfirmed', reason: 'rollback-apply-failed' }
      }
      const prevPayload = await this.#payload(previousId)
      const check = await this.#verifyPagesRender({
        id: previousId,
        expectCss: Boolean(previousId),
        pictureSha256: prevPayload?.picture?.sha256 ?? null,
      })
      const confirmed = check.ok && !check.skippedLegacy
      return {
        verified: check.ok,
        skippedLegacy: check.skippedLegacy,
        rollback: confirmed ? 'verified' : 'unconfirmed',
        reason: check.reason,
      }
    } catch (error) {
      this.#o.log(`rollback verification failed: ${error instanceof Error ? error.message : String(error)}`)
      return { verified: false, skippedLegacy: false, rollback: 'unconfirmed', reason: 'rollback-error' }
    }
  }

  async #use(id: string | null): Promise<boolean> {
    const lib = this.#o.library
    if (id && !(await lib.get(id))) return false
    const previousId = this.#currentId
    this.#currentId = id
    const initial = await this.#initial()
    if (id && !initial) {
      this.#currentId = previousId
      return false
    }
    lib.setCurrent(id)
    for (const page of this.#pages.values()) page.scriptId = await this.#register(page, initial).catch(() => page.scriptId)
    await this.#broadcast({ t: 'theme', ...(initial ?? { id: null, css: '', hero: null, picture: null }) })
    if (this.#running) this.#writeLiveStatus(true)
    this.#o.log(`now wearing ${id ?? 'nothing (original cc-haha)'}`)
    return true
  }

  async #handle(page: Page, msg: PageMessage) {
    const lib = this.#o.library
    switch (msg.t) {
      case 'update-check':
        await this.#o.updater?.check(); await this.notifyUpdates(); return
      case 'update-download':
        await this.#o.updater?.download(); await this.notifyUpdates(); return
      case 'update-config':
        this.#o.updater?.configure(msg); await this.notifyUpdates(); return
      case 'update-import':
        await this.#o.updater?.inspectLocal(new Uint8Array(Buffer.from(msg.data, 'base64'))); await this.notifyUpdates(); return
      case 'hello': {
        const initial = await this.#initial()
        await this.#reply(page, { t: 'theme', ...(initial ?? { id: null, css: '', hero: null, picture: null }) })
        const active = this.#activePromptId ? this.#pendingInstalls.get(this.#activePromptId) : null
        if (active) await this.#reply(page, { t: 'install-prompt', prompt: this.#promptView(active) })
        else void this.processInbox()
        return
      }
      case 'list':
        await this.#reply(page, await this.#libraryMessage())
        return
      case 'use':
        await this.#enqueueThemeOp(async () => {
          await this.#use(msg.id)
          await this.#broadcast(await this.#libraryMessage())
        })
        return
      case 'preview': {
        // Only this window, only for now: nothing is remembered. Suppressed while a theme op is in flight.
        if (this.#themeOpInFlight > 0) return
        const id = msg.id ?? this.#currentId
        const p = await this.#payload(id)
        if (this.#themeOpInFlight > 0) return
        await this.#reply(page, { t: 'theme', preview: msg.id !== null, ...(p ?? { id: null, css: '', hero: null, picture: null }) })
        return
      }
      case 'random':
        await this.#enqueueThemeOp(async () => {
          const others = (await lib.list()).filter(e => e.id !== this.#currentId)
          if (!others.length) return
          await this.#use(others[Math.floor(Math.random() * others.length)].id)
          await this.#broadcast(await this.#libraryMessage())
        })
        return
      case 'tweak':
        await this.#enqueueThemeOp(async () => {
          if (!(await lib.get(msg.id))) return
          const previous = lib.tweaks(msg.id)
          const tweak = { ...msg.tweak }
          if (Object.keys(tweak).length && previous.presentation && (!('profile' in tweak) || tweak.profile === previous.profile)) tweak.presentation = previous.presentation
          lib.setTweaks(msg.id, tweak)
          if (msg.id === this.#currentId) {
            const initial = await this.#initial()
            for (const pg of this.#pages.values()) pg.scriptId = await this.#register(pg, initial).catch(() => pg.scriptId)
            await this.#broadcast({ t: 'theme', ...(initial ?? { id: null, css: '', hero: null, picture: null }) })
          }
          await this.#broadcast(await this.#libraryMessage())
        })
        return
      case 'presentation':
        await this.#enqueueThemeOp(async () => {
          if (!(await lib.get(msg.id))) {
            await this.#reply(page, { t: 'result', op: 'presentation', ok: false, code: 'theme-unavailable' })
            return
          }
          const result = lib.setPresentation(msg.id, msg.presentation)
          await this.#reply(page, { t: 'result', op: 'presentation', ok: result.ok, ...(!result.ok ? { code: result.reason } : {}) })
          if (!result.ok) return
          if (msg.id === this.#currentId) {
            const initial = await this.#initial()
            for (const pg of this.#pages.values()) pg.scriptId = await this.#register(pg, initial).catch(() => pg.scriptId)
            await this.#broadcast({ t: 'theme', ...(initial ?? { id: null, css: '', hero: null, picture: null }) })
          }
          await this.#broadcast(await this.#libraryMessage())
        })
        return
      case 'favorite':
        if (!(await lib.get(msg.id))) return
        lib.setFavorite(msg.id, msg.on)
        await this.#broadcast(await this.#libraryMessage())
        return
      case 'schedule':
        await this.#enqueueThemeOp(async () => {
          lib.setSchedule(msg.schedule)
          this.#period = null
          await this.#applyScheduleTick()
          await this.#broadcast(await this.#libraryMessage())
        })
        return
      case 'pet':
        await this.#enqueueThemeOp(async () => {
          const r = await lib.installPet(msg.id)
          await this.#reply(page, r.ok ? { t: 'result', op: 'pet', ok: true, name: r.name } : { t: 'result', op: 'pet', ok: false, code: r.code })
          await this.#broadcast(await this.#libraryMessage())
        })
        return
      case 'remove':
        await this.#enqueueThemeOp(async () => {
          const t = await lib.get(msg.id)
          const ok = await lib.remove(msg.id)
          if (ok && this.#currentId === msg.id) await this.#use(null)
          await this.#reply(page, { t: 'result', op: 'remove', ok, name: t?.entry.name ?? msg.id })
          await this.#broadcast(await this.#libraryMessage())
        })
        return
      case 'picture': {
        const a = await lib.asset(msg.sha256)
        if (a) await this.#reply(page, { t: 'picture', sha256: msg.sha256, mimeType: a.mimeType, data: Buffer.from(a.data).toString('base64') })
        else await this.#reply(page, { t: 'picture', sha256: msg.sha256, missing: true })
        return
      }
      case 'import':
        await this.#enqueueThemeOp(async () => {
          const previousId = this.#currentId
          const staged = await lib.beginImport(new Uint8Array(Buffer.from(msg.data, 'base64')))
          if (!staged.ok) {
            this.#o.log(`import refused: ${staged.code} ${staged.message}`)
            await this.#reply(page, { t: 'result', op: 'import', ok: false, code: staged.code })
            await this.#broadcast(await this.#libraryMessage())
            return
          }
          try {
            const applied = await this.#use(staged.entry.id)
            if (!applied || this.#currentId !== staged.entry.id) throw new Error('theme-apply-failed')
            const targetPayload = await this.#payload(staged.entry.id)
            const check = await this.#verifyPagesRender({
              id: staged.entry.id,
              expectCss: true,
              pictureSha256: targetPayload?.picture?.sha256 ?? null,
            })
            if (!check.ok) {
              this.#o.log(`import render verification failed (${check.reason ?? 'unknown'}), rolling back ${staged.entry.id} -> ${previousId ?? 'original'}`)
              staged.rollback()
              const rb = await this.#rollbackAndVerify(previousId)
              const rbConfirmed = rb.verified && !rb.skippedLegacy
              await this.#broadcast(await this.#libraryMessage())
              if (rbConfirmed) {
                this.#o.log(`import rolled back and verified ${previousId ?? 'original'}`)
                await this.#reply(page, { t: 'result', op: 'import', ok: false, code: 'render-verify-failed', rollback: 'verified' })
              } else {
                this.#o.log(`import rollback to ${previousId ?? 'original'} could not be confirmed (${rb.reason ?? 'unknown'})`)
                await this.#reply(page, { t: 'result', op: 'import', ok: false, code: 'rollback-unconfirmed', rollback: 'unconfirmed' })
              }
              return
            }
            staged.commit()
            await this.#reply(page, {
              t: 'result', op: 'import', ok: true, name: staged.entry.name, replaced: staged.replaced,
              ...(!check.skippedLegacy ? { verified: true } : {}),
            })
          } catch (error) {
            this.#o.log(`import apply failed, rolling back ${staged.entry.id}: ${error instanceof Error ? error.message : String(error)}`)
            staged.rollback()
            const rb = await this.#rollbackAndVerify(previousId)
            if (rb.verified) {
              await this.#reply(page, {
                t: 'result', op: 'import', ok: false, code: 'apply-failed',
                ...(!rb.skippedLegacy ? { rollback: 'verified' } : {}),
              })
            } else {
              await this.#reply(page, { t: 'result', op: 'import', ok: false, code: 'rollback-unconfirmed', rollback: 'unconfirmed' })
            }
          }
          await this.#broadcast(await this.#libraryMessage())
        })
        return
      case 'open': {
        const origin = (this.#o.protocol?.origin || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '')
        if (msg.what === 'studio') {
          const url = msg.id ? `${origin}/studio/?theme=${encodeURIComponent(msg.id)}` : `${origin}/studio/`
          this.#o.openUrl?.(url)
        } else if (msg.what === 'site') {
          this.#o.openUrl?.(`${origin}/`)
        } else if (msg.what === 'help') {
          this.#o.openUrl?.(`${origin}/help/`)
        } else if (msg.what === 'mcp-help') {
          this.#o.openUrl?.(`${origin}/help/#mcp`)
        } else if (msg.what === 'mcp-studio') {
          this.#o.openUrl?.(`${origin}/studio/?ai=mcp`)
        } else if (msg.what === 'github') {
          this.#o.openUrl?.(GITHUB_REPO_URL)
        } else {
          this.#o.openFolder(lib.themesDir)
        }
        return
      }
      case 'settings-export':
        await this.#reply(page, { t: 'settings-backup', json: lib.exportSettingsJson() })
        return
      case 'settings-import':
        await this.#enqueueThemeOp(async () => {
          const res = lib.importSettingsJson(msg.json)
          await this.#reply(page, { t: 'result', op: 'settings-import', ok: res.ok, ...(res.ok ? { count: res.count } : { code: res.code }) })
          if (res.ok) {
            if (this.#currentId) await this.#use(this.#currentId)
            await this.#broadcast(await this.#libraryMessage())
          }
        })
        return
      case 'install-cancel': {
        const candidate = this.#pendingInstalls.get(msg.requestId)
        try {
          if (candidate) {
            this.#pendingInstalls.delete(msg.requestId)
            if (candidate.inboxFile) removeInboxItem(candidate.inboxFile)
            this.#o.log(`one-click install cancelled by user: ${candidate.id}`)
          }
          await this.#broadcast({ t: 'install-clear', requestId: msg.requestId })
        } finally {
          if (this.#activePromptId === msg.requestId) {
            this.#activePromptId = null
            void this.processInbox()
          }
        }
        return
      }
      case 'install-confirm': {
        const candidate = this.#pendingInstalls.get(msg.requestId)
        if (!candidate) {
          await this.#reply(page, { t: 'result', op: 'protocol-install', requestId: msg.requestId, ok: false, code: 'expired' })
          await this.#broadcast({ t: 'install-clear', requestId: msg.requestId })
          return
        }
        this.#pendingInstalls.delete(msg.requestId)
        if (candidate.inboxFile) removeInboxItem(candidate.inboxFile)
        await this.#enqueueThemeOp(async () => {
          const previousId = this.#currentId
          let staged: Extract<Awaited<ReturnType<Library['beginImport']>>, { ok: true }> | null = null
          let finishedPrompt = false
          const releasePrompt = () => {
            if (finishedPrompt) return
            finishedPrompt = true
            if (this.#activePromptId === msg.requestId) this.#activePromptId = null
          }
          try {
            let targetId = candidate.id
            let replaced = false
            if (candidate.isOfficial) {
              const local = await lib.get(candidate.id)
              if (
                local &&
                local.entry.source === 'official' &&
                local.entry.id === candidate.id &&
                local.entry.version === candidate.version
              ) {
                targetId = candidate.id
                replaced = true
              } else {
                const localVer = local?.entry.source === 'official' ? local.entry.version : null
                const message = localVer
                  ? `本机内置官方主题为 v${localVer}，无法直接启用网页请求的 v${candidate.version}。请先在「设置 → 版本与更新」更新换肤器后再试。`
                  : `本机未内置官方主题 ${candidate.id}（v${candidate.version}）。请先在「设置 → 版本与更新」更新换肤器后再试。`
                this.#o.log(`one-click install refused (official-update-required): ${candidate.id}@${candidate.version} (local=${localVer ?? 'none'})`)
                await this.#broadcast({ t: 'install-clear', requestId: msg.requestId })
                await this.#broadcast(await this.#libraryMessage())
                releasePrompt()
                await this.#reply(page, { t: 'result', op: 'protocol-install', requestId: msg.requestId, ok: false, code: 'official-update-required', message })
                return
              }
            } else {
              const imported = await lib.beginImport(candidate.zipBytes)
              if (!imported.ok) {
                this.#o.log(`one-click install import failed (${imported.code}): ${imported.message}`)
                await this.#broadcast({ t: 'install-clear', requestId: msg.requestId })
                releasePrompt()
                await this.#reply(page, { t: 'result', op: 'protocol-install', requestId: msg.requestId, ok: false, code: imported.code, message: imported.message })
                return
              }
              staged = imported
              targetId = imported.entry.id
              replaced = imported.replaced
            }
            const applied = await this.#use(targetId)
            if (!applied || this.#currentId !== targetId) {
              throw new Error('theme-apply-failed')
            }
            const targetPayload = await this.#payload(targetId)
            const check = await this.#verifyPagesRender({
              id: targetId,
              expectCss: true,
              pictureSha256: targetPayload?.picture?.sha256 ?? null,
            })
            if (!check.ok) {
              this.#o.log(`one-click install render verification failed (${check.reason ?? 'unknown'}), rolling back ${targetId} -> ${previousId ?? 'original'}`)
              staged?.rollback()
              const rb = await this.#rollbackAndVerify(previousId)
              const rbConfirmed = rb.verified && !rb.skippedLegacy
              await this.#broadcast({ t: 'install-clear', requestId: msg.requestId })
              await this.#broadcast(await this.#libraryMessage())
              releasePrompt()
              if (rbConfirmed) {
                this.#o.log(`one-click install rolled back and verified ${previousId ?? 'original'}`)
                await this.#reply(page, { t: 'result', op: 'protocol-install', requestId: msg.requestId, ok: false, code: 'render-verify-failed', rollback: 'verified' })
              } else {
                this.#o.log(`one-click install rollback to ${previousId ?? 'original'} could not be confirmed (${rb.reason ?? 'unknown'})`)
                await this.#reply(page, { t: 'result', op: 'protocol-install', requestId: msg.requestId, ok: false, code: 'rollback-unconfirmed', rollback: 'unconfirmed' })
              }
              return
            }
            staged?.commit()
            await this.#broadcast({ t: 'install-clear', requestId: msg.requestId })
            await this.#broadcast(await this.#libraryMessage())
            releasePrompt()
            await this.#reply(page, {
              t: 'result', op: 'protocol-install', requestId: msg.requestId, ok: true, name: candidate.name, replaced,
              ...(!check.skippedLegacy ? { verified: true } : {}),
            })
          } catch (error) {
            this.#o.log(`one-click install failed, rolling back to ${previousId ?? 'original'}: ${error instanceof Error ? error.message : String(error)}`)
            staged?.rollback()
            const rb = await this.#rollbackAndVerify(previousId)
            await this.#broadcast({ t: 'install-clear', requestId: msg.requestId })
            await this.#broadcast(await this.#libraryMessage())
            releasePrompt()
            if (rb.verified) {
              await this.#reply(page, {
                t: 'result', op: 'protocol-install', requestId: msg.requestId, ok: false, code: 'apply-failed',
                ...(!rb.skippedLegacy ? { rollback: 'verified' } : {}),
              })
            } else {
              await this.#reply(page, { t: 'result', op: 'protocol-install', requestId: msg.requestId, ok: false, code: 'rollback-unconfirmed', rollback: 'unconfirmed' })
            }
          } finally {
            releasePrompt()
            void this.processInbox()
          }
        })
        return
      }
    }
  }
}
