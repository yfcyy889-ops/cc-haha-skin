import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { compareVersions, installedVersion, readManagerUpdate } from './update-package.ts'
import { pendingUpdate, stageUpdate, updateResult } from './update-install.ts'
import { GithubUpdateSource, UpdateSourceError, type UpdateRelease, type UpdateSource } from './update-source.ts'
export { GithubUpdateSource, selectRelease } from './update-source.ts'

type Status = 'idle' | 'checking' | 'available' | 'latest' | 'no-release' | 'downloading' | 'ready' | 'error'
type Preferences = { autoCheck: boolean; autoInstall: boolean; lastChecked: number | null }
const DAY = 86_400_000

export const REQUIRED_LAUNCHER_CAP = 'proxy-v2'

/**
 * Detect whether an installed Windows setup is running under an older cc-haha-skin.exe
 * launcher (missing the current launcher capability marker because in-app updates only replace app/).
 */
export function detectLauncherStatus(options: {
  root: string
  dataDir: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
}): { installedWindows: boolean; capability: string | null; outdated: boolean } {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const same = (a: string, b: string) => (platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
  const home = resolve(options.dataDir)
  const installed = same(resolve(options.root), join(home, 'app')) && existsSync(join(home, 'start.ts'))
  const installedWindows = platform === 'win32' && installed && existsSync(join(home, 'cc-haha-skin.exe'))
  const raw = env.CC_HAHA_SKIN_LAUNCHER_CAP
  const capability = typeof raw === 'string' && raw.trim() ? raw.trim() : null
  const outdated = installedWindows && capability !== REQUIRED_LAUNCHER_CAP
  return { installedWindows, capability, outdated }
}

export class Updater {
  #root: string; #home: string; #source: UpdateSource; #now: () => number; #change: () => void
  #platform: NodeJS.Platform; #env: NodeJS.ProcessEnv
  #prefs: Preferences = { autoCheck: true, autoInstall: false, lastChecked: null }
  #status: Status = 'idle'; #code: string | null = null; #release: UpdateRelease | null = null
  #local: Uint8Array | null = null; #localVersion: string | null = null; #progress = 0; #busy = false
  constructor(options: { root: string; dataDir: string; source?: UpdateSource; now?: () => number; onChange?: () => void; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv }) {
    this.#root = resolve(options.root); this.#home = resolve(options.dataDir)
    this.#source = options.source ?? new GithubUpdateSource(); this.#now = options.now ?? Date.now; this.#change = options.onChange ?? (() => {})
    this.#platform = options.platform ?? process.platform; this.#env = options.env ?? process.env
    try {
      const p = JSON.parse(readFileSync(join(this.#home, 'updates/preferences.json'), 'utf8'))
      this.#prefs = { autoCheck: p.autoCheck !== false, autoInstall: p.autoInstall === true, lastChecked: Number.isSafeInteger(p.lastChecked) && p.lastChecked > 0 ? p.lastChecked : null }
    } catch { /* first install or damaged preferences: safe defaults */ }
    if (pendingUpdate(this.#home)) this.#status = 'ready'
  }

  #installed() {
    const same = (a: string, b: string) => this.#platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
    return same(this.#root, join(this.#home, 'app')) && existsSync(join(this.#home, 'start.ts'))
  }
  view() {
    const launcher = detectLauncherStatus({ root: this.#root, dataDir: this.#home, platform: this.#platform, env: this.#env })
    return { version: installedVersion(this.#root), status: this.#status, code: this.#code,
      latest: this.#localVersion ?? this.#release?.version ?? null, notes: this.#local ? '' : this.#release?.notes ?? '',
      ...this.#prefs, installable: this.#installed(), local: this.#local !== null, progress: this.#progress,
      pending: pendingUpdate(this.#home)?.version ?? null, lastResult: updateResult(this.#home)?.status ?? null,
      launcherOutdated: launcher.outdated, launcherCap: launcher.capability }
  }
  #emit() { this.#change() }
  #save() {
    const dir = join(this.#home, 'updates')
    if (existsSync(dir) && (lstatSync(dir).isSymbolicLink() || !lstatSync(dir).isDirectory())) throw new Error('Unsafe update folder')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'preferences.json')
    if (existsSync(file) && (lstatSync(file).isSymbolicLink() || !lstatSync(file).isFile())) throw new Error('Unsafe update preferences')
    const temp = `${file}.${randomUUID()}.tmp`
    try { writeFileSync(temp, JSON.stringify(this.#prefs) + '\n', { flag: 'wx' }); renameSync(temp, file) }
    finally { if (existsSync(temp)) rmSync(temp) }
  }
  configure(patch: { autoCheck?: boolean; autoInstall?: boolean }) {
    if (typeof patch.autoCheck === 'boolean') this.#prefs.autoCheck = patch.autoCheck
    if (typeof patch.autoInstall === 'boolean') this.#prefs.autoInstall = patch.autoInstall
    this.#save(); this.#emit()
  }
  async maybeCheck() {
    const last = this.#prefs.lastChecked, now = this.#now()
    if (!this.#prefs.autoCheck || (last !== null && now >= last && now - last < DAY)) return
    await this.check(true)
  }
  async check(automatic = false) {
    if (this.#busy || pendingUpdate(this.#home)) return
    this.#busy = true; this.#status = 'checking'; this.#code = null; this.#local = null; this.#localVersion = null; this.#emit()
    try {
      this.#release = await this.#source.latest()
      this.#prefs.lastChecked = this.#now(); this.#save()
      this.#status = !this.#release ? 'no-release' : compareVersions(this.#release.version, installedVersion(this.#root)) > 0 ? 'available' : 'latest'
    } catch (e) {
      this.#status = 'error'; this.#code = e instanceof UpdateSourceError ? e.code : 'check-failed'
      // Failed automatic checks also have a daily cooldown, avoiding requests
      // on every launch while offline or without private repository access.
      this.#prefs.lastChecked = this.#now(); try { this.#save() } catch { /* remains usable */ }
    } finally { this.#busy = false; this.#emit() }
    if (automatic && this.#prefs.autoInstall && this.#status === 'available' && this.#installed()) await this.download()
  }
  async inspectLocal(bytes: Uint8Array) {
    if (this.#busy || pendingUpdate(this.#home)) return
    this.#busy = true
    try {
      const p = await readManagerUpdate(bytes)
      if (compareVersions(p.version, installedVersion(this.#root)) <= 0) throw new Error('not newer')
      this.#local = bytes.slice(); this.#localVersion = p.version; this.#release = null
      this.#status = 'available'; this.#code = null
    } catch { this.#status = 'error'; this.#code = 'invalid-update-package' }
    finally { this.#busy = false; this.#emit() }
  }
  async download() {
    if (this.#busy || this.#status !== 'available') return
    if (!this.#installed()) { this.#status = 'error'; this.#code = 'setup-required'; this.#emit(); return }
    this.#busy = true; this.#status = 'downloading'; this.#code = null; this.#progress = 0; this.#emit()
    try {
      const version = this.#localVersion ?? this.#release?.version
      if (!version) throw new Error('No selected update')
      const bytes = this.#local ?? await this.#source.download(this.#release!, count => {
        const next = Math.min(99, Math.floor(count / this.#release!.size * 100))
        if (next !== this.#progress) { this.#progress = next; this.#emit() }
      })
      await readManagerUpdate(bytes, { expectedVersion: version, expectedHash: this.#local ? undefined : this.#release!.sha256 })
      await stageUpdate(this.#home, bytes, installedVersion(this.#root))
      this.#status = 'ready'; this.#progress = 100; this.#local = null
    } catch { this.#status = 'error'; this.#code = 'download-or-checksum-failed' }
    finally { this.#busy = false; this.#emit() }
  }
}
