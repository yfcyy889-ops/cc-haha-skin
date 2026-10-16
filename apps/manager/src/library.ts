import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  CC_HAHA_PARTS, LICENSES, PACK_LIMITS, PackError, ThemeFileError, buildSkinCss, isCustomThemeId, parseSkinTheme, readThemePack, readZip,
  type CcHahaParts, type SkinTheme,
} from '../../../packages/engine/src/index.ts'

/**
 * The themes the manager can put on: the official ones that ship with it
 * (read-only folders, as in the repository's themes/), and packs the person
 * imported (kept as the .zip they chose, checked again every time they load).
 */

export type ThemeSource = 'official' | 'imported'

export type ThemeEntry = {
  id: string
  name: string
  nameEn: string | null
  author: string | null
  license: { id: string | null; short: string | null }
  version: string
  source: ThemeSource
  defaultVariant: 'light' | 'dark'
  /** Four colours per variant for the list: page, sidebar, accent, text. */
  swatches: { light: string[]; dark: string[] }
  hasPicture: boolean
}

export type LoadedTheme = {
  entry: ThemeEntry
  theme: SkinTheme
  picture: { data: Uint8Array; mimeType: string; sha256: string } | null
}

export type ImportResult =
  | { ok: true; entry: ThemeEntry; replaced: boolean }
  | { ok: false; code: string; message: string }

/** Where the manager keeps its own files: imported themes, settings, logs. */
export function defaultDataDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.CC_HAHA_SKIN_HOME) return env.CC_HAHA_SKIN_HOME
  if (platform === 'win32') return join(env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'cc-haha-skin')
  if (platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'cc-haha-skin')
  return join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'cc-haha-skin')
}

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

function swatches(theme: SkinTheme) {
  const pick = (v: 'light' | 'dark') => {
    const t = theme.variants[v]
    return [t.bg, t.s0 ?? t.s1, t.ac, t.t1].map(c => c ?? '#888888')
  }
  return { light: pick('light'), dark: pick('dark') }
}

async function loadFiles(files: Map<string, Uint8Array>, source: ThemeSource, fallbackId: string, names: Record<string, string>): Promise<LoadedTheme> {
  const read = await readThemePack(files)
  const raw = JSON.parse(new TextDecoder().decode(files.get('theme.json')))
  const parsed = parseSkinTheme(raw)
  if (!parsed.ok) throw new ThemeFileError('not-a-theme', 'theme.json 读不懂：{reason}', { reason: parsed.reason })
  const id = read.info?.id ?? fallbackId
  const license = read.info?.license ?? null
  const picture = read.picture ? { data: read.picture.data, mimeType: read.picture.mimeType, sha256: sha256(read.picture.data) } : null
  return {
    theme: parsed.theme,
    picture,
    entry: {
      id,
      name: read.info?.name || read.design.name || id,
      nameEn: names[id] ?? null,
      author: read.info?.author ?? null,
      license: { id: license, short: license ? LICENSES[license].short : null },
      version: read.info?.version ?? '1.0.0',
      source,
      defaultVariant: read.design.mode,
      swatches: swatches(parsed.theme),
      hasPicture: Boolean(picture && parsed.theme.look),
    },
  }
}

function readFolder(dir: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>()
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isFile() && name !== 'README.txt') files.set(name, new Uint8Array(readFileSync(p)))
  }
  return files
}

function describeError(error: unknown): { code: string; message: string } {
  if (error instanceof PackError) return { code: error.code, message: error.message }
  if (error instanceof ThemeFileError) return { code: error.code, message: error.message }
  return { code: 'unreadable', message: error instanceof Error ? error.message : String(error) }
}

export class Library {
  readonly dataDir: string
  readonly officialDir: string | null
  #names: Record<string, string>
  #cache = new Map<string, LoadedTheme>()
  #log: (line: string) => void

  constructor(opts: { dataDir: string; officialDir?: string | null; officialNames?: Record<string, string>; log?: (line: string) => void }) {
    this.dataDir = opts.dataDir
    this.officialDir = opts.officialDir ?? null
    this.#names = opts.officialNames ?? {}
    this.#log = opts.log ?? (() => {})
    mkdirSync(this.themesDir, { recursive: true })
  }

  get themesDir() { return join(this.dataDir, 'themes') }
  get settingsFile() { return join(this.dataDir, 'settings.json') }

  /** Every theme that loads cleanly, official first. A pack that no longer passes the checks is left out and logged. */
  async list(): Promise<ThemeEntry[]> {
    const out: ThemeEntry[] = []
    const seen = new Set<string>()
    if (this.officialDir && existsSync(this.officialDir)) {
      for (const name of readdirSync(this.officialDir).sort()) {
        const dir = join(this.officialDir, name)
        if (!statSync(dir).isDirectory() || !existsSync(join(dir, 'theme.json'))) continue
        try {
          const t = await loadFiles(readFolder(dir), 'official', `official-${name}`, this.#names)
          if (seen.has(t.entry.id)) continue
          seen.add(t.entry.id)
          this.#cache.set(t.entry.id, t)
          out.push(t.entry)
        } catch (e) { this.#log(`official theme ${name} skipped: ${describeError(e).message}`) }
      }
    }
    for (const name of readdirSync(this.themesDir).filter(n => n.endsWith('.zip')).sort()) {
      try {
        const t = await this.#loadZip(join(this.themesDir, name), name.slice(0, -4))
        if (seen.has(t.entry.id)) continue
        seen.add(t.entry.id)
        out.push(t.entry)
      } catch (e) { this.#log(`imported theme ${name} skipped: ${describeError(e).message}`) }
    }
    return out
  }

  async #loadZip(path: string, fallbackId: string): Promise<LoadedTheme> {
    const t = await loadFiles(await readZip(new Uint8Array(readFileSync(path))), 'imported', fallbackId, {})
    this.#cache.set(t.entry.id, t)
    return t
  }

  /** A theme by id, loaded and checked. */
  async get(id: string): Promise<LoadedTheme | null> {
    if (!isCustomThemeId(id)) return null
    if (!this.#cache.has(id)) await this.list()
    return this.#cache.get(id) ?? null
  }

  /** Check a .zip the way the website does and keep it. Same id as an imported theme: replaced. Same id as an official one: refused. */
  async import(bytes: Uint8Array): Promise<ImportResult> {
    if (bytes.length > PACK_LIMITS.maxArchiveBytes) return { ok: false, code: 'too-large', message: 'The pack is larger than 32 MB.' }
    let t: LoadedTheme
    try {
      const files = await readZip(bytes)
      const themeJson = files.get('theme.json')
      const fallback = 'hs-' + (themeJson ? sha256(themeJson).slice(0, 12) : 'unknown')
      t = await loadFiles(files, 'imported', fallback, {})
    } catch (e) {
      return { ok: false, ...describeError(e) }
    }
    const id = t.entry.id
    const official = (await this.list()).find(e => e.id === id && e.source === 'official')
    if (official) return { ok: false, code: 'official-id', message: `This pack uses the id of an official theme (${id}).` }
    const target = join(this.themesDir, `${id}.zip`)
    const replaced = existsSync(target)
    const tmp = `${target}.${process.pid}.tmp`
    writeFileSync(tmp, bytes)
    renameSync(tmp, target)
    this.#cache.set(id, t)
    this.#log(`imported ${id} (${bytes.length} bytes)${replaced ? ', replacing the earlier copy' : ''}`)
    return { ok: true, entry: t.entry, replaced }
  }

  /** Delete an imported theme. Official ones cannot be deleted. */
  async remove(id: string): Promise<boolean> {
    if (!isCustomThemeId(id)) return false
    const target = join(this.themesDir, `${id}.zip`)
    if (!existsSync(target)) return false
    rmSync(target, { force: true })
    this.#cache.delete(id)
    if (this.current() === id) this.setCurrent(null)
    this.#log(`removed ${id}`)
    return true
  }

  current(): string | null {
    try {
      const s = JSON.parse(readFileSync(this.settingsFile, 'utf8'))
      return isCustomThemeId(s?.current) ? s.current : null
    } catch { return null }
  }

  setCurrent(id: string | null) {
    const tmp = `${this.settingsFile}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify({ version: 1, current: id }, null, 2) + '\n')
    renameSync(tmp, this.settingsFile)
  }

  /** The stylesheet and picture that dress cc-haha in a theme. */
  static payload(t: LoadedTheme, parts: CcHahaParts = CC_HAHA_PARTS) {
    return {
      id: t.entry.id,
      css: buildSkinCss(t.theme, parts),
      hero: `${parts.heroTitle}, ${parts.heroSubtitle}`,
      picture: t.picture && t.theme.look ? { sha256: t.picture.sha256, mimeType: t.picture.mimeType } : null,
    }
  }
}
