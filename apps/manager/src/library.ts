import { createHash, randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, posix, resolve, win32 } from 'node:path'
import {
  CC_HAHA_PARTS, DEFAULT_PRESENTATION, DEFAULT_TWEAKS, FRAME_IMAGE_FILE, FRAME_SLICE_LIMITS, FRAMES, LICENSES, PACK_LIMITS, PackError, ThemeFileError, applySkinTweaks, buildSkinCss, isCustomThemeId, isDefaultTweaks, presentationForProfile,
  parseSkinTheme, parseSkinTweaks, parsePresentation, parseComponentCss, petFolderName, petManifest, readThemePack, readZip,
  type CcHahaParts, type Presentation, type SkinTheme, type SkinTweaks,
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
  /** Something moving in the air, or the picture moving. */
  hasEffects: boolean
  profile?: import('../../../packages/engine/src/profiles.ts').UiProfile | null
  stickers: number
  /** The name of the desktop pet the theme comes with. */
  pet: string | null
  /** Optional genre/style tags (ZH + EN) used for search & category filtering in the desktop modal. */
  tags?: string[]
}

export type Asset = { data: Uint8Array; mimeType: string; sha256: string }

export type LoadedTheme = {
  entry: ThemeEntry
  theme: SkinTheme
  picture: Asset | null
  /** The stickers' pictures, in the theme's order. */
  stickers: Asset[]
  pet: (Asset & { ext: 'png' | 'webp' }) | null
  /** Optional custom particle sprite images keyed by pack filename. */
  particleSprites?: Record<string, Asset>
  /** Optional custom 9-slice composer border image. */
  frameImage?: Asset | null
}

/** When to wear which theme, by the clock of this computer. */
export type Schedule = { on: boolean; day: string | null; night: string | null; dayAt: string; nightAt: string }
export const DEFAULT_SCHEDULE: Schedule = { on: false, day: null, night: null, dayAt: '07:00', nightAt: '19:00' }

export type Settings = {
  current: string | null
  favorites: string[]
  recent: string[]
  tweaks: Record<string, SkinTweaks>
  schedule: Schedule
  /** Pets put into cc-haha's pet folder, by theme id → folder name. */
  pets: Record<string, string>
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export const COLLECTION_LIMITS = { favorites: 128, recent: 32 } as const

function themeIds(raw: unknown, max: number): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(isCustomThemeId))].slice(0, max) : []
}

/** Strict personal-save boundary: malformed forms must never silently become defaults. */
export function checkedPresentation(raw: unknown): { ok: true; presentation: Presentation } | { ok: false; reason: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'invalid-presentation' }
  const r = raw as Record<string, unknown>
  const isCustomFrame = r.frame === 'custom'
  const enums: Record<string, readonly string[]> = {
    frame: isCustomFrame ? ['custom'] : FRAMES,
    material: ['plain', 'parchment', 'linen', 'brushed', 'glass'], font: ['system', 'serif', 'humanist', 'mono'],
    density: ['comfortable', 'compact'], workMode: ['ambient', 'full', 'off'], focus: ['theme', 'left', 'right', 'auto'],
  }
  const numbers: Record<string, readonly [number, number]> = { ornamentStrength: [0, 1], textSize: [13, 20], codeSize: [11, 18], lineHeight: [1.4, 2] }
  const keys = [...Object.keys(enums), ...Object.keys(numbers), 'css', ...(isCustomFrame ? ['frameImage', 'frameSlice'] : [])]
  const optionalKeys = ['ornamentFinish', 'ornamentColor']
  const allowedKeys = [...keys, ...optionalKeys]
  if (!keys.every(k => k in r) || !Object.keys(r).every(k => allowedKeys.includes(k))) return { ok: false, reason: 'invalid-presentation' }
  for (const [key, values] of Object.entries(enums)) if (typeof r[key] !== 'string' || !values.includes(r[key] as string)) return { ok: false, reason: 'invalid-presentation' }
  for (const [key, [min, max]] of Object.entries(numbers)) if (typeof r[key] !== 'number' || !Number.isFinite(r[key]) || (r[key] as number) < min || (r[key] as number) > max) return { ok: false, reason: 'invalid-presentation' }
  if ('ornamentFinish' in r && r.ornamentFinish !== undefined) {
    if (typeof r.ornamentFinish !== 'string' || !['metallic', 'glow', 'flat'].includes(r.ornamentFinish)) return { ok: false, reason: 'invalid-presentation' }
  }
  if ('ornamentColor' in r && r.ornamentColor !== undefined) {
    if (typeof r.ornamentColor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(r.ornamentColor)) return { ok: false, reason: 'invalid-presentation' }
  }
  if (isCustomFrame) {
    if (typeof r.frameImage !== 'string' || !FRAME_IMAGE_FILE.test(r.frameImage)) return { ok: false, reason: 'invalid-presentation' }
    if (!Array.isArray(r.frameSlice) || r.frameSlice.length !== 4 || !r.frameSlice.every(v => typeof v === 'number' && Number.isInteger(v) && v >= FRAME_SLICE_LIMITS.min && v <= FRAME_SLICE_LIMITS.max)) {
      return { ok: false, reason: 'invalid-presentation' }
    }
  }
  if (typeof r.css !== 'string' || r.css.length > 8192) return { ok: false, reason: 'invalid-component-css' }
  const css = parseComponentCss(r.css)
  if (!css.ok) return { ok: false, reason: 'invalid-component-css' }
  return { ok: true, presentation: parsePresentation(r) }
}

export function parseSchedule(raw: unknown): Schedule {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  return {
    on: r.on === true,
    day: isCustomThemeId(r.day) ? r.day : null,
    night: isCustomThemeId(r.night) ? r.night : null,
    dayAt: typeof r.dayAt === 'string' && TIME.test(r.dayAt) ? r.dayAt : DEFAULT_SCHEDULE.dayAt,
    nightAt: typeof r.nightAt === 'string' && TIME.test(r.nightAt) ? r.nightAt : DEFAULT_SCHEDULE.nightAt,
  }
}

/** Which part of the day a time falls in, for a schedule. */
export function periodAt(schedule: Pick<Schedule, 'dayAt' | 'nightAt'>, date: Date): 'day' | 'night' {
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  const now = date.getHours() * 60 + date.getMinutes()
  const d = m(schedule.dayAt), n = m(schedule.nightAt)
  if (d === n) return 'day'
  return d < n ? (now >= d && now < n ? 'day' : 'night') : (now >= d || now < n ? 'day' : 'night')
}

/** cc-haha's folder for custom pets (desktop/electron/services/pets.ts: resolveCustomPetsRoot). */
export function ccHahaPetsRoot(env: NodeJS.ProcessEnv = process.env, homeDir = homedir()): string {
  // As cc-haha's resolveCustomPetsRoot (desktop/electron/services/pets.ts) does it, the home folder resolved too.
  const home = resolve(homeDir)
  const configured = env.CLAUDE_CONFIG_DIR?.trim()
  const expand = (p: string) => (p === '~' ? home : /^~[\\/]/.test(p) ? join(home, p.slice(2)) : p)
  const dir = configured ? resolve(expand(configured)) : join(home, '.claude')
  return join(dir, 'cc-haha', 'pets')
}

export type ImportResult =
  | { ok: true; entry: ThemeEntry; replaced: boolean }
  | { ok: false; code: string; message: string }

export type StagedImport =
  | { ok: true; entry: ThemeEntry; replaced: boolean; commit: () => void; rollback: () => void }
  | { ok: false; code: string; message: string }

/** Where the manager keeps its own files: imported themes, settings, logs. */
export function defaultDataDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.CC_HAHA_SKIN_HOME) return env.CC_HAHA_SKIN_HOME
  // Paths written the way the given system writes them, whatever system this runs on.
  const { join } = platform === 'win32' ? win32 : posix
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

async function loadFiles(
  files: Map<string, Uint8Array>,
  source: ThemeSource,
  fallbackId: string,
  names: Record<string, string>,
  tagsMap: Record<string, string[]> = {},
): Promise<LoadedTheme> {
  const read = await readThemePack(files)
  const raw = JSON.parse(new TextDecoder().decode(files.get('theme.json')))
  const parsed = parseSkinTheme(raw)
  if (!parsed.ok) throw new ThemeFileError('not-a-theme', 'theme.json 读不懂：{reason}', { reason: parsed.reason })
  const id = read.info?.id ?? fallbackId
  const license = read.info?.license ?? null
  const asset = (a: { data: Uint8Array; mimeType: string }): Asset => ({ data: a.data, mimeType: a.mimeType, sha256: sha256(a.data) })
  const picture = read.picture ? asset(read.picture) : null
  const particleSprites: Record<string, Asset> = Object.create(null)
  for (const [file, pic] of Object.entries(read.particleSprites || {})) particleSprites[file] = asset(pic)
  const frameImage = read.frameImage ? asset(read.frameImage) : null
  const fx = parsed.theme.effects
  return {
    theme: parsed.theme,
    picture,
    stickers: read.stickers.map(asset),
    pet: read.pet && parsed.theme.pet ? { ...asset(read.pet), ext: read.pet.file.endsWith('.png') ? 'png' : 'webp' } : null,
    particleSprites,
    frameImage,
    entry: {
      id,
      name: read.info?.name || read.design.name || id,
      nameEn: Object.hasOwn(names, id) ? names[id] : null,
      author: read.info?.author ?? null,
      license: { id: license, short: license ? LICENSES[license].short : null },
      version: read.info?.version ?? '1.0.0',
      source,
      defaultVariant: read.design.mode,
      swatches: swatches(parsed.theme),
      hasPicture: Boolean(picture && parsed.theme.look),
      hasEffects: Boolean(fx.particles || (fx.motion && parsed.theme.look)),
      profile: parsed.theme.style.profile ?? null,
      stickers: read.stickers.length,
      pet: parsed.theme.pet?.name ?? null,
      tags: Object.hasOwn(tagsMap, id) ? [...tagsMap[id]] : [],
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

export const FEATURED_OFFICIAL_SLUGS = [
  'vermilion', 'rainydesk', 'midnight',
  'meadow', 'orbit', 'claudette',
  'kyotorain', 'skyport', 'mocha',
  'bamboo', 'alpinelodge', 'forge',
  'gruv', 'whitedragon', 'whale',
  'hakimi', 'deskcats',
] as const

function sortOfficialFolders(names: string[]): string[] {
  const rank = new Map<string, number>(FEATURED_OFFICIAL_SLUGS.map((slug, idx) => [slug, idx]))
  return [...names].sort((a, b) => {
    const ra = rank.get(a)
    const rb = rank.get(b)
    if (ra !== undefined && rb !== undefined) return ra - rb
    if (ra !== undefined) return -1
    if (rb !== undefined) return 1
    return a.localeCompare(b)
  })
}

export class Library {
  readonly dataDir: string
  readonly officialDir: string | null
  /** cc-haha's folder for custom pets (where a theme's pet goes). */
  readonly petsRoot: string
  #names: Record<string, string>
  #tags: Record<string, string[]>
  #cache = new Map<string, LoadedTheme>()
  #assetCache = new Map<string, Asset>()
  #log: (line: string) => void

  constructor(opts: { dataDir: string; officialDir?: string | null; officialNames?: Record<string, string>; officialTags?: Record<string, string[]>; log?: (line: string) => void; petsRoot?: string }) {
    this.dataDir = opts.dataDir
    this.officialDir = opts.officialDir ?? null
    this.petsRoot = opts.petsRoot ?? ccHahaPetsRoot()
    this.#names = Object.assign(Object.create(null), opts.officialNames ?? {})
    this.#tags = Object.assign(Object.create(null), opts.officialTags ?? {})
    this.#log = opts.log ?? (() => {})
    mkdirSync(this.themesDir, { recursive: true })
  }

  #indexThemeAssets(t: LoadedTheme, target: Map<string, Asset> = this.#assetCache) {
    for (const a of [t.picture, t.frameImage ?? null, ...t.stickers, ...Object.values(t.particleSprites || {})]) {
      if (a) target.set(a.sha256, a)
    }
  }

  #rebuildAssetCache() {
    const next = new Map<string, Asset>()
    for (const t of this.#cache.values()) this.#indexThemeAssets(t, next)
    this.#assetCache = next
  }

  get themesDir() { return join(this.dataDir, 'themes') }
  get settingsFile() { return join(this.dataDir, 'settings.json') }

  /** Every theme that loads cleanly, official first (featured flagship themes at the top). A pack that no longer passes the checks is left out and logged. */
  async list(): Promise<ThemeEntry[]> {
    const out: ThemeEntry[] = []
    const nextCache = new Map<string, LoadedTheme>()
    if (this.officialDir && existsSync(this.officialDir)) {
      for (const name of sortOfficialFolders(readdirSync(this.officialDir))) {
        const dir = join(this.officialDir, name)
        if (!statSync(dir).isDirectory() || !existsSync(join(dir, 'theme.json'))) continue
        try {
          const t = await loadFiles(readFolder(dir), 'official', `official-${name}`, this.#names, this.#tags)
          if (nextCache.has(t.entry.id)) continue
          nextCache.set(t.entry.id, t)
          out.push(t.entry)
        } catch (e) { this.#log(`official theme ${name} skipped: ${describeError(e).message}`) }
      }
    }
    for (const name of readdirSync(this.themesDir).filter(n => n.endsWith('.zip')).sort()) {
      try {
        const t = await this.#loadZip(join(this.themesDir, name), name.slice(0, -4))
        // Official themes (and earlier duplicates) take priority; keep the user's original .zip on disk untouched.
        if (nextCache.has(t.entry.id)) continue
        nextCache.set(t.entry.id, t)
        out.push(t.entry)
      } catch (e) { this.#log(`imported theme ${name} skipped: ${describeError(e).message}`) }
    }
    this.#cache = nextCache
    this.#rebuildAssetCache()
    return out
  }

  async #loadZip(path: string, fallbackId: string): Promise<LoadedTheme> {
    return loadFiles(await readZip(new Uint8Array(readFileSync(path))), 'imported', fallbackId, {})
  }

  /** A theme by id, loaded and checked. */
  async get(id: string): Promise<LoadedTheme | null> {
    if (!isCustomThemeId(id)) return null
    if (!this.#cache.has(id)) await this.list()
    const hit = this.#cache.get(id) ?? null
    if (hit) this.#indexThemeAssets(hit)
    return hit
  }

  /**
   * Stage an import (validate, preserve any existing same-ID .zip for rollback, and activate
   * the new pack in cache/disk). Call `commit()` once the theme has been applied, or
   * `rollback()` to restore the previous .zip bytes & cache (or undo a newly added .zip).
   */
  async beginImport(bytes: Uint8Array): Promise<StagedImport> {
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
    const previousCache = this.#cache.get(id) ?? null
    const previousBytes = replaced ? new Uint8Array(readFileSync(target)) : null
    const nonce = `${process.pid}.${randomBytes(4).toString('hex')}`
    const stagedFile = `${target}.${nonce}.stage.tmp`
    const backupFile = replaced ? `${target}.${nonce}.bak.tmp` : null
    let swapped = false
    try {
      writeFileSync(stagedFile, bytes)
      if (backupFile) renameSync(target, backupFile)
      renameSync(stagedFile, target)
      swapped = true
    } catch (e) {
      try { if (existsSync(stagedFile)) rmSync(stagedFile, { force: true }) } catch { /* ignore */ }
      if (backupFile && existsSync(backupFile) && !existsSync(target)) {
        try { renameSync(backupFile, target) } catch { /* ignore */ }
      }
      return { ok: false, ...describeError(e) }
    }
    this.#cache.set(id, t)
    this.#rebuildAssetCache()
    let settled = false
    const commit = () => {
      if (settled) return
      settled = true
      if (backupFile) {
        try { rmSync(backupFile, { force: true }) } catch { /* ignore */ }
      }
      this.#log(`imported ${id} (${bytes.length} bytes)${replaced ? ', replacing the earlier copy' : ''}`)
    }
    const rollback = () => {
      if (settled) return
      settled = true
      try { if (existsSync(stagedFile)) rmSync(stagedFile, { force: true }) } catch { /* ignore */ }
      if (replaced) {
        if (backupFile && existsSync(backupFile)) {
          try { rmSync(target, { force: true }) } catch { /* ignore */ }
          try {
            renameSync(backupFile, target)
          } catch {
            if (previousBytes) writeFileSync(target, previousBytes)
            try { rmSync(backupFile, { force: true }) } catch { /* ignore */ }
          }
        } else if (previousBytes) {
          writeFileSync(target, previousBytes)
        }
        if (previousCache) this.#cache.set(id, previousCache)
        else this.#cache.delete(id)
        this.#rebuildAssetCache()
      } else if (swapped) {
        try { rmSync(target, { force: true }) } catch { /* ignore */ }
        this.#cache.delete(id)
        this.#rebuildAssetCache()
      }
    }
    return { ok: true, entry: t.entry, replaced, commit, rollback }
  }

  /** Check a .zip the way the website does and keep it. Same id as an imported theme: replaced. Same id as an official one: refused. */
  async import(bytes: Uint8Array): Promise<ImportResult> {
    const staged = await this.beginImport(bytes)
    if (!staged.ok) return staged
    staged.commit()
    return { ok: true, entry: staged.entry, replaced: staged.replaced }
  }

  /** Delete an imported theme. Official ones cannot be deleted. Its pet, if it put one into cc-haha, goes too. */
  async remove(id: string): Promise<boolean> {
    if (!isCustomThemeId(id)) return false
    const loaded = await this.get(id)
    if (loaded?.entry.source === 'official') return false
    const target = join(this.themesDir, `${id}.zip`)
    if (!existsSync(target)) return false
    rmSync(target, { force: true })
    this.#cache.delete(id)
    this.#rebuildAssetCache()
    this.removePet(id)
    const s = this.settings()
    if (s.current === id) s.current = null
    delete s.tweaks[id]
    s.favorites = s.favorites.filter(x => x !== id)
    s.recent = s.recent.filter(x => x !== id)
    this.#save(s)
    this.#log(`removed ${id}`)
    return true
  }

  /** Everything the manager remembers. An older settings file (version 1: the current theme only) reads as is. */
  settings(): Settings {
    let raw: Record<string, unknown> = {}
    try {
      const saved = JSON.parse(readFileSync(this.settingsFile, 'utf8'))
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) raw = saved
    } catch { /* none yet */ }
    const tweaks: Record<string, SkinTweaks> = Object.create(null)
    if (raw.tweaks && typeof raw.tweaks === 'object' && !Array.isArray(raw.tweaks)) {
      for (const [id, t] of Object.entries(raw.tweaks as Record<string, unknown>)) if (isCustomThemeId(id)) tweaks[id] = parseSkinTweaks(t)
    }
    const pets: Record<string, string> = Object.create(null)
    if (raw.pets && typeof raw.pets === 'object' && !Array.isArray(raw.pets)) {
      for (const [id, f] of Object.entries(raw.pets as Record<string, unknown>)) if (isCustomThemeId(id) && typeof f === 'string' && f === petFolderName(id)) pets[id] = f
    }
    return { current: isCustomThemeId(raw.current) ? raw.current : null, favorites: themeIds(raw.favorites, COLLECTION_LIMITS.favorites), recent: themeIds(raw.recent, COLLECTION_LIMITS.recent), tweaks, schedule: parseSchedule(raw.schedule), pets }
  }

  #save(s: Settings) {
    const tmp = `${this.settingsFile}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify({ version: 3, ...s }, null, 2) + '\n')
    renameSync(tmp, this.settingsFile)
  }

  current(): string | null {
    return this.settings().current
  }

  setCurrent(id: string | null) {
    if (id !== null && !isCustomThemeId(id)) return
    const s = this.settings()
    s.current = id
    if (id) s.recent = [id, ...s.recent.filter(x => x !== id)].slice(0, COLLECTION_LIMITS.recent)
    this.#save(s)
  }

  setFavorite(id: string, on: boolean) {
    if (!isCustomThemeId(id) || typeof on !== 'boolean') return
    const s = this.settings()
    s.favorites = on ? [id, ...s.favorites.filter(x => x !== id)].slice(0, COLLECTION_LIMITS.favorites) : s.favorites.filter(x => x !== id)
    this.#save(s)
  }

  /** Remove entries that no longer load, including imports removed outside the manager. */
  reconcileCollections(ids: readonly string[]) {
    const s = this.settings()
    const valid = new Set(ids)
    const favorites = s.favorites.filter(id => valid.has(id)), recent = s.recent.filter(id => valid.has(id))
    if (favorites.length === s.favorites.length && recent.length === s.recent.length) return
    this.#save({ ...s, favorites, recent })
  }

  tweaks(id: string): SkinTweaks {
    const map = this.settings().tweaks
    return Object.hasOwn(map, id) ? map[id] : { ...DEFAULT_TWEAKS }
  }

  setTweaks(id: string, raw: unknown): SkinTweaks | null {
    if (!isCustomThemeId(id)) return null
    const s = this.settings()
    const t = parseSkinTweaks(raw)
    if (isDefaultTweaks(t)) delete s.tweaks[id]
    else s.tweaks[id] = t
    this.#save(s)
    return t
  }

  setPresentation(id: string, raw: unknown): { ok: true } | { ok: false; reason: string } {
    if (!isCustomThemeId(id)) return { ok: false, reason: 'invalid-presentation' }
    const checked = raw === null ? null : checkedPresentation(raw)
    if (checked && !checked.ok) return checked
    const tweak = { ...this.tweaks(id) }
    if (checked?.ok) tweak.presentation = checked.presentation
    else delete tweak.presentation
    this.setTweaks(id, tweak)
    return { ok: true }
  }

  setSchedule(raw: unknown): Schedule {
    const s = this.settings()
    s.schedule = parseSchedule(raw)
    this.#save(s)
    return s.schedule
  }

  /**
   * Put a theme's pet into cc-haha's custom-pet folder, in cc-haha's own
   * single-image format: a pet.json written here (never copied from the pack)
   * and the checked picture. A folder of that name that this manager did not
   * make is left alone.
   */
  async installPet(id: string, root = this.petsRoot): Promise<{ ok: true; name: string; folder: string } | { ok: false; code: string }> {
    const t = await this.get(id)
    if (!t?.pet || !t.theme.pet) return { ok: false, code: 'no-pet' }
    const folder = petFolderName(id)
    const resolvedRoot = resolve(root)
    const dir = join(resolvedRoot, folder)
    const s = this.settings()
    const lstatOrNull = (p: string) => {
      try {
        return lstatSync(p)
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
        throw err
      }
    }
    const nonce = `${process.pid}.${randomBytes(8).toString('hex')}`
    const tmp = `${dir}.${nonce}.tmp`
    const bak = `${dir}.${nonce}.bak.tmp`
    let movedToBak = false
    try {
      // Validate root and all existing ancestor directories against symlinks BEFORE creating any directory.
      const missingSegments: string[] = []
      let cur = resolvedRoot
      while (true) {
        let st: ReturnType<typeof lstatSync> | null
        try {
          st = lstatOrNull(cur)
        } catch {
          return { ok: false, code: 'pet-folder' }
        }
        if (st) {
          const isOsDarwinLink = process.platform === 'darwin' && (cur === '/var' || cur === '/tmp' || cur === '/etc')
          if (st.isSymbolicLink()) {
            if (cur === resolvedRoot || !isOsDarwinLink) {
              return { ok: false, code: 'pet-folder' }
            }
          } else if (!st.isDirectory()) {
            return { ok: false, code: 'pet-folder' }
          }
        } else {
          missingSegments.push(cur)
        }
        const parent = dirname(cur)
        if (parent === cur) break
        cur = parent
      }
      for (const seg of missingSegments.reverse()) {
        try {
          mkdirSync(seg, { mode: 0o700 })
        } catch (err) {
          if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') throw err
        }
        const segSt = lstatSync(seg)
        if (segSt.isSymbolicLink() || !segSt.isDirectory()) return { ok: false, code: 'pet-folder' }
      }
      const rootSt = lstatSync(resolvedRoot)
      if (rootSt.isSymbolicLink() || !rootSt.isDirectory()) return { ok: false, code: 'pet-folder' }

      const dirSt = lstatOrNull(dir)
      if (dirSt) {
        if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) return { ok: false, code: 'pet-folder' }
        if (!Object.hasOwn(s.pets, id) || s.pets[id] !== folder) return { ok: false, code: 'pet-exists' }
      }
      if (lstatOrNull(tmp) !== null || lstatOrNull(bak) !== null) {
        return { ok: false, code: 'pet-folder' }
      }
      mkdirSync(tmp, { mode: 0o700 })
      const tmpSt = lstatSync(tmp)
      if (tmpSt.isSymbolicLink() || !tmpSt.isDirectory()) return { ok: false, code: 'pet-folder' }
      const image = `pet.${t.pet.ext}`
      writeFileSync(join(tmp, image), t.pet.data, { flag: 'wx', mode: 0o600 })
      writeFileSync(join(tmp, 'pet.json'), JSON.stringify(petManifest(t.theme.pet, image), null, 2) + '\n', { flag: 'wx', mode: 0o600 })

      // Safe atomic backup swap: dir -> bak, tmp -> dir, then delete bak (restoring bak on failure).
      const preSwap = lstatOrNull(dir)
      if (preSwap) {
        if (preSwap.isSymbolicLink() || !preSwap.isDirectory()) {
          try { rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
          return { ok: false, code: 'pet-folder' }
        }
        if (!Object.hasOwn(s.pets, id) || s.pets[id] !== folder) {
          try { rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
          return { ok: false, code: 'pet-exists' }
        }
        renameSync(dir, bak)
        movedToBak = true
      }
      renameSync(tmp, dir)
      if (movedToBak) {
        try { rmSync(bak, { recursive: true, force: true }) } catch { /* ignore */ }
      }
    } catch (e) {
      if (movedToBak) {
        try {
          if (lstatOrNull(bak) && !lstatOrNull(dir)) renameSync(bak, dir)
        } catch { /* best-effort restore */ }
      }
      try {
        const tmpCleanup = lstatOrNull(tmp)
        if (tmpCleanup && !tmpCleanup.isSymbolicLink()) rmSync(tmp, { recursive: true, force: true })
      } catch { /* ignore */ }
      this.#log(`pet for ${id} not installed: ${e instanceof Error ? e.message : String(e)}`)
      return { ok: false, code: 'pet-write' }
    }
    s.pets[id] = folder
    this.#save(s)
    this.#log(`put the pet of ${id} into ${dir}`)
    return { ok: true, name: t.theme.pet.name, folder }
  }

  /** Take back a pet this manager put into cc-haha's folder. */
  removePet(id: string, root = this.petsRoot) {
    const s = this.settings()
    const folder = Object.hasOwn(s.pets, id) ? s.pets[id] : undefined
    if (!folder) return
    try {
      const rootSt = lstatSync(root)
      if (!rootSt.isSymbolicLink() && rootSt.isDirectory()) {
        const target = join(root, folder)
        const targetSt = lstatSync(target)
        if (!targetSt.isSymbolicLink() && targetSt.isDirectory()) {
          rmSync(target, { recursive: true, force: true })
        }
      }
    } catch { /* already gone */ }
    delete s.pets[id]
    this.#save(s)
  }

  petInstalled(id: string, root = this.petsRoot): boolean {
    const pets = this.settings().pets
    const folder = Object.hasOwn(pets, id) ? pets[id] : undefined
    return Boolean(folder && existsSync(join(root, folder, 'pet.json')))
  }

  /** Portable JSON backup of personal tweaks, appearance overrides, favourites and day/night schedule (never exports paths or secrets). */
  exportSettingsJson(): string {
    const s = this.settings()
    return JSON.stringify({
      format: 'cc-haha-skin-settings',
      version: 1,
      tweaks: s.tweaks,
      favorites: s.favorites,
      schedule: s.schedule,
    }, null, 2) + '\n'
  }

  /** Strictly validate and restore a portable settings backup JSON. Malformed backups leave existing settings untouched. */
  importSettingsJson(raw: string): { ok: true; count: number } | { ok: false; code: string } {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 256 * 1024) return { ok: false, code: 'invalid-backup' }
    let parsed: Record<string, unknown>
    try { parsed = JSON.parse(raw) } catch { return { ok: false, code: 'invalid-backup' } }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, code: 'invalid-backup' }
    if (parsed.format !== 'cc-haha-skin-settings' || parsed.version !== 1) return { ok: false, code: 'invalid-backup' }
    const nextTweaks: Record<string, SkinTweaks> = Object.create(null)
    if (parsed.tweaks !== undefined) {
      if (!parsed.tweaks || typeof parsed.tweaks !== 'object' || Array.isArray(parsed.tweaks)) return { ok: false, code: 'invalid-backup' }
      const entries = Object.entries(parsed.tweaks as Record<string, unknown>)
      if (entries.length > 200) return { ok: false, code: 'invalid-backup' }
      for (const [id, val] of entries) {
        if (!isCustomThemeId(id) || !val || typeof val !== 'object' || Array.isArray(val)) return { ok: false, code: 'invalid-backup' }
        const rec = val as Record<string, unknown>
        const tw = parseSkinTweaks(rec)
        if ('presentation' in rec && rec.presentation !== undefined && rec.presentation !== null) {
          const chk = checkedPresentation(rec.presentation)
          if (!chk.ok) return { ok: false, code: 'invalid-backup' }
          tw.presentation = chk.presentation
        }
        nextTweaks[id] = tw
      }
    }
    const cur = this.settings()
    const merged: Settings = {
      ...cur,
      tweaks: Object.assign(Object.create(null), cur.tweaks, nextTweaks),
      favorites: parsed.favorites !== undefined ? themeIds(parsed.favorites, COLLECTION_LIMITS.favorites) : cur.favorites,
      schedule: parsed.schedule !== undefined ? parseSchedule(parsed.schedule) : cur.schedule,
    }
    this.#save(merged)
    return { ok: true, count: Object.keys(nextTweaks).length }
  }

  /** A picture by its SHA-256: a background, a sticker, a custom particle sprite or a frame image. */
  async asset(sha: string): Promise<Asset | null> {
    const cached = this.#assetCache.get(sha)
    if (cached) return cached
    await this.list()
    return this.#assetCache.get(sha) ?? null
  }

  /** The stylesheet, picture, effects and stickers that dress cc-haha in a theme, with someone's adjustments. */
  static payload(t: LoadedTheme, parts: CcHahaParts = CC_HAHA_PARTS, tweaks: SkinTweaks = DEFAULT_TWEAKS) {
    const theme = applySkinTweaks(t.theme, tweaks)
    const look = Boolean(t.picture && theme.look)
    const p = theme.effects.particles
    const s2 = p && theme.effects.second && (theme.effects.second.kind !== p.kind || (p.kind === 'custom' && theme.effects.second.sprite !== p.sprite)) ? theme.effects.second : null
    const spriteSha = (layer: typeof p) => (layer?.kind === 'custom' && layer.sprite && t.particleSprites && Object.hasOwn(t.particleSprites, layer.sprite) ? t.particleSprites[layer.sprite].sha256 : null)
    return {
      id: t.entry.id,
      css: buildSkinCss(theme, parts),
      presentation: theme.presentation ?? (theme.style.profile ? presentationForProfile(theme.style.profile) : DEFAULT_PRESENTATION),
      hero: `${parts.heroTitle}, ${parts.heroSubtitle}`,
      picture: look ? { sha256: t.picture!.sha256, mimeType: t.picture!.mimeType } : null,
      frameImage: t.frameImage ? { sha256: t.frameImage.sha256, mimeType: t.frameImage.mimeType } : null,
      effects: {
        particles: p ? { kind: p.kind, density: p.density, speed: p.speed, size: p.size, opacity: p.opacity, color: p.color, ...(p.kind === 'custom' ? { habit: p.habit ?? 'fall', spriteSha256: spriteSha(p) } : {}) } : null,
        second: s2 ? { kind: s2.kind, density: s2.density, speed: s2.speed, size: s2.size, opacity: s2.opacity, color: s2.color, where: s2.where, ...(s2.kind === 'custom' ? { habit: s2.habit ?? 'fall', spriteSha256: spriteSha(s2) } : {}) } : null,
        wind: theme.effects.wind ?? null,
        where: p?.where ?? 'home',
        parallax: look ? (theme.effects.motion?.parallax ?? 0) : 0,
        intensity: tweaks.effects,
        smooth: tweaks.smooth,
      },
      stickers: theme.stickers.map((s, i) => ({
        sha256: t.stickers[i]?.sha256 ?? '', mimeType: t.stickers[i]?.mimeType ?? 'image/png',
        anchor: s.anchor, layer: look ? s.layer : 'front', size: s.size, x: s.x, y: s.y, opacity: s.opacity, where: s.where, flip: s.flip,
      })).filter(s => s.sha256 && (look || s.anchor !== 'sidebar')),
      pet: t.theme.pet ? t.theme.pet.name : null,
      parts: {
        composer: parts.composer, homeComposer: parts.homeComposer, sidebar: parts.sidebar, sidebarDock: parts.sidebarDock,
        workPage: parts.workPage, column: parts.readingColumn, emptyHero: parts.emptyHero,
      },
    }
  }
}
