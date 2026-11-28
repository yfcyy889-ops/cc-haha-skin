import { clamp, hex, parseHex } from './color.ts'
import { CUSTOM_THEME_FORMAT, CUSTOM_THEME_MIN_SURFACE_ALPHA, isCustomThemeId, parseCustomThemeJson, parseCustomThemeVersion, sanitizeCustomThemeText, type CustomThemeBackgroundMime } from './contract.ts'
import { generate, TOKEN_ORDER, type ThemeInputs, type ThemeTokens, type TokenOverrides, type Variant } from './generate.ts'
import {
  PARTICLE_SPRITE_LIMITS, PET_PICTURE_LIMITS, STICKER_PICTURE_LIMITS, decorPictureProblem, effectsJson, parseEffects, parsePet, parseStickers, stickerFileName, stickersJson,
  type SkinEffects, type Sticker,
} from './decor.ts'
import { IMAGE_MIME, scanPicture } from './image.ts'
import { PACK_LIMITS, describeFiles, sha256Hex, verifyManifestFiles, type PackFile } from './pack.ts'
import { SKIN_MAX_SCRIM, heroScrim } from './skin.ts'
import { BUBBLE_STYLES, parseSkinStyle, syntaxColors, terminalColors, type BubbleStyle } from './style.ts'
import { parseUiProfile } from './profiles.ts'
import { parsePresentation, type Presentation } from './presentation.ts'
import { FRAME_IMAGE_LIMITS } from './ornaments.ts'
import { parseComponentCss } from './component-css.ts'

/**
 * A theme as the studio edits it — the few numbers it is generated from, the
 * colours changed by hand, how the picture sits — and the two files it is saved
 * as: theme.json and manifest.json. Writing and reading live side by side here
 * so that a pack read back is the theme that was written, value for value.
 */

/* ── Licences ──────────────────────────────────────────────────────── */

export const LICENSES = {
  cc0: { label: 'CC0 1.0（可自由使用、改作、再发布）', short: 'CC0', remix: true },
  remix: { label: '允许改作，需署名', short: '可改作', remix: true },
  personal: { label: '仅限个人使用', short: '仅个人使用', remix: false },
  reserved: { label: '保留所有权利', short: '保留权利', remix: false },
} as const
export type LicenseId = keyof typeof LICENSES

export function licenseId(value: unknown): LicenseId | null {
  return typeof value === 'string' && Object.hasOwn(LICENSES, value) ? (value as LicenseId) : null
}

/** Whether a work may be the starting point of a new one. No licence stated: the pack is treated as the reader's own. */
export function allowsRemix(license: unknown): boolean {
  if (license === null || license === undefined) return true
  const id = licenseId(typeof license === 'object' ? (license as { id?: unknown }).id : license)
  return id ? LICENSES[id].remix : false
}

/* ── The design ────────────────────────────────────────────────────── */

/** Tokens a person may set by hand. Shadows and `*-rgb` triplets always follow from the others. */
export const EDITABLE_TOKENS = TOKEN_ORDER.filter(k => !k.startsWith('shadow') && !k.endsWith('-rgb'))
const EDITABLE = new Set<string>(EDITABLE_TOKENS)

export type RemixRef = { id: string; name: string; author: string | null }

/** How the picture sits behind the app. The picture itself travels separately. */
export type BackgroundLayout = {
  fx: number
  fy: number
  zoom: number
  blur: number
  /** Strength of the reading surface over the picture, per variant (0.5–1). */
  read: Record<Variant, number>
  /** Frosted-glass blur behind translucent regions, px (default 16). */
  glass?: number
  /** Extra blur of the picture while a conversation is open, px (default 6). */
  workBlur?: number
  /**
   * Regions raised above what the reading strength gives, per variant, where
   * the picture needs it for the text on them to read well (set by the
   * studio's readability fixes): the sidebar, and the new-session title's backing.
   */
  lift?: Partial<Record<Variant, RegionLift>>
}

export type RegionLift = { side?: number; scrim?: number }

/** The finer look a design asks for (style.ts); code and terminal colours are generated from the palette. */
export type DesignStyle = {
  profile?: import('./profiles.ts').UiProfile
  customize?: import('./style.ts').SkinStyle['customize']
  bubble: BubbleStyle
  glow: number
  accentActive: boolean
  details: boolean
  /** Code colours that follow the theme (otherwise cc-haha's own). */
  syntax: boolean
  /** Terminal colours that follow the theme (otherwise cc-haha's own). */
  terminal: boolean
}

/** A sticker as a design places it; the picture travels separately, its file name follows from its place in the list. */
export type DesignSticker = Omit<Sticker, 'file'> & { ext: 'png' | 'webp' }

/** The pet a design comes with; the picture travels separately. */
export type DesignPet = { name: string; description: string | null; ext: 'png' | 'webp' }

export type ThemeDesign = {
  presentation?: Presentation
  mode: Variant
  nh: number
  nc: number
  ah: number
  acc: number
  radius: number
  overrides: Record<Variant, TokenOverrides>
  /** `null` for a theme without a picture. */
  background: BackgroundLayout | null
  name: string
  author: string
  license: LicenseId
  version: string
  remixOf: RemixRef | null
  /** Absent in packs made before these existed: cc-haha's own look. */
  style?: DesignStyle
  effects?: SkinEffects
  stickers?: DesignSticker[]
  pet?: DesignPet | null
}

export type SurfaceAlphas = { col: number; amb: number; side: number; home: number; comp: number; scrim: number }

/**
 * Opacity of each region over the picture for one reading-surface strength.
 * The reading column keeps the strength itself; the regions without running
 * text open up much further, so the picture is really there — most of all on
 * the new-session page. The manager floors each region again (SKIN_FLOORS).
 */
export function surfaceAlphas(read: number): SurfaceAlphas {
  const r3 = (x: number) => Math.round(x * 1000) / 1000
  const home = r3(clamp(read - 0.7, 0, 1))
  return {
    col: r3(read),
    amb: r3(clamp(read - 0.52, 0, 1)),
    side: r3(clamp(read - 0.26, 0.4, 1)),
    home,
    comp: r3(clamp(read - 0.04, 0.6, 1)),
    scrim: r3(heroScrim(home)),
  }
}

/** The opacities a layout ends up with for one variant: the reading strength's, raised where the layout lifts them. */
export function layoutAlphas(bg: Pick<BackgroundLayout, 'read' | 'lift'>, variant: Variant): SurfaceAlphas {
  const a = surfaceAlphas(bg.read[variant])
  const lift = bg.lift?.[variant] ?? {}
  const r3 = (x: number) => Math.round(x * 1000) / 1000
  return {
    ...a,
    side: r3(Math.max(a.side, clamp(lift.side ?? 0, 0, 1))),
    scrim: r3(Math.max(a.scrim, clamp(lift.scrim ?? 0, 0, SKIN_MAX_SCRIM))),
  }
}

/**
 * What cc-haha with the custom-theme patch actually paints for a set of surface
 * opacities (checked against cc-haha v0.7.3): the whole main area — new-session
 * page and conversations alike — at the reading-surface value, the sidebar and
 * tab bar at the sidebar value, both floored like the patch floors them; the
 * composer and popovers stay opaque. `amb`, `home` and `comp` stay in theme.json
 * for when cc-haha offers regions; nothing reads them today.
 */
export function ccHahaSurfaces(a: Pick<SurfaceAlphas, 'col' | 'side'>): { main: number; sidebar: number } {
  const floor = (v: number) => Math.min(1, Math.max(CUSTOM_THEME_MIN_SURFACE_ALPHA, v))
  return { main: floor(a.col), sidebar: floor(a.side) }
}

export function designInputs(design: Pick<ThemeDesign, 'mode' | 'nh' | 'nc' | 'ah' | 'acc' | 'background'>): ThemeInputs {
  return { mode: design.mode, nh: design.nh, nc: design.nc, ah: design.ah, acc: design.acc, boost: design.background ? 1 : 0 }
}

export function designTokens(design: ThemeDesign): Record<Variant, ThemeTokens> {
  const inp = designInputs(design)
  return { light: generate(inp, 'light', design.overrides.light), dark: generate(inp, 'dark', design.overrides.dark) }
}

const fixed = (x: number, digits: number) => Number(x.toFixed(digits))
const round3 = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1000) / 1000]))

/** theme.json for a design. `backgroundFile` names the picture inside the pack. */
export function buildThemeJson(design: ThemeDesign, backgroundFile: string | null) {
  const tokens = designTokens(design)
  const prefixed = (T: ThemeTokens) => Object.fromEntries(TOKEN_ORDER.map(k => ['--cc-' + k, T[k]]))
  const bg = design.background
  return {
    $format: CUSTOM_THEME_FORMAT,
    target: { app: 'cc-haha', tokens: 'cc-haha 0.7 · 61 个颜色变量' },
    defaultVariant: design.mode,
    // Full precision: rounded inputs would regenerate a slightly different palette on reopening.
    inputs: { neutralHue: design.nh, neutralChroma: design.nc, accentHue: design.ah, accentChroma: design.acc, textBoost: bg ? 1 : 0 },
    variants: { light: prefixed(tokens.light), dark: prefixed(tokens.dark) },
    overrides: { light: { ...design.overrides.light }, dark: { ...design.overrides.dark } },
    shape: { radiusScale: design.radius },
    background: bg && backgroundFile
      ? {
          file: backgroundFile,
          focus: { x: fixed(bg.fx, 4), y: fixed(bg.fy, 4) },
          zoom: bg.zoom,
          blur: bg.blur,
          readingSurface: { ...bg.read },
          surfaceAlpha: { light: round3(layoutAlphas(bg, 'light')), dark: round3(layoutAlphas(bg, 'dark')) },
          ...(bg.glass !== undefined ? { glass: bg.glass } : {}),
          ...(bg.workBlur !== undefined ? { workBlur: bg.workBlur } : {}),
        }
      : null,
    ...extrasJson(design, tokens),
  }
}

/** The sections added after the first version of the format, each only when it says something. */
function extrasJson(design: ThemeDesign, tokens: Record<Variant, ThemeTokens>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (design.presentation !== undefined) {
    const checked = parseComponentCss(design.presentation.css === undefined ? '' : design.presentation.css)
    if (!checked.ok) throw new ThemeFileError('not-a-theme', 'theme.json 读不懂：{reason}', { reason: checked.reason })
    out.presentation = parsePresentation(design.presentation)
  }
  const st = design.style
  if (st) {
    out.style = { ...(parseUiProfile(st.profile) ? { profile: parseUiProfile(st.profile) } : {}), ...(parseSkinStyle({ style: st }).customize ? { customize: parseSkinStyle({ style: st }).customize } : {}), bubble: st.bubble, glow: Math.round(clamp(st.glow, 0, 1) * 1000) / 1000, accentActive: st.accentActive, details: st.details }
    if (st.syntax) out.syntax = { light: syntaxColors(tokens.light, 'light'), dark: syntaxColors(tokens.dark, 'dark') }
    if (st.terminal) out.terminal = { light: terminalColors(tokens.light, 'light'), dark: terminalColors(tokens.dark, 'dark') }
  }
  const fx = effectsJson(design.effects)
  if (fx) out.effects = fx
  if (design.stickers?.length) out.stickers = stickersJson(design.stickers.map((s, i) => ({ ...s, file: stickerFileName(i, s.ext) })))
  if (design.pet) out.pet = { file: `pet.${design.pet.ext}`, name: design.pet.name, description: design.pet.description }
  return out
}

export type Picture = { data: Uint8Array; ext: 'webp' | 'png' | 'jpg' }

export type PackOptions = {
  createdAt: string
  /** The pictures of the design's stickers, in its order, and of its pet. */
  stickers?: Array<{ data: Uint8Array }>
  pet?: { data: Uint8Array } | null
  /** Optional custom particle sprite images keyed by pack filename (e.g. `particle.png`, `particle-2.webp`). */
  particleSprites?: Record<string, { data: Uint8Array }>
  /** Optional custom 9-slice composer border image (PNG/WebP ≤512×512, ≤300 KB). */
  frameImage?: { data: Uint8Array } | null
  createdWith?: string
  /** Defaults to `hs-` and the first 12 hex digits of theme.json's SHA-256. */
  id?: string
  /**
   * Language of the words written for people: README.txt and a few manifest
   * fields. theme.json never changes with it, so neither does the pack's id.
   */
  lang?: 'zh' | 'en'
}

const LICENSE_LABELS_EN: Record<LicenseId, string> = {
  cc0: 'CC0 1.0 (free to use, remix and share)',
  remix: 'Remixes allowed, with credit',
  personal: 'Personal use only',
  reserved: 'All rights reserved',
}

/** Every file of a theme pack, ready for `writeZip`: manifest.json, theme.json, the picture and README.txt. */
export async function buildThemePack(design: ThemeDesign, picture: Picture | null, options: PackOptions): Promise<PackFile[]> {
  const enc = new TextEncoder()
  const bgName = design.background && picture ? `background.${picture.ext}` : null
  const theme = enc.encode(JSON.stringify(buildThemeJson(design, bgName), null, 2))
  const content: PackFile[] = [{ path: 'theme.json', data: theme }]
  if (bgName && picture) content.push({ path: bgName, data: picture.data })
  ;(design.stickers ?? []).forEach((s, i) => {
    const data = options.stickers?.[i]?.data
    if (!data) throw new ThemeFileError('bad-picture', '挂件 {file} 没有图片。', { file: stickerFileName(i, s.ext) })
    content.push({ path: stickerFileName(i, s.ext), data })
  })
  if (design.pet) {
    if (!options.pet?.data) throw new ThemeFileError('bad-picture', '桌宠没有图片。')
    content.push({ path: `pet.${design.pet.ext}`, data: options.pet.data })
  }
  const seenSprites = new Set<string>()
  for (const layer of [design.effects?.particles, design.effects?.second]) {
    if (layer?.kind === 'custom' && layer.sprite && !seenSprites.has(layer.sprite)) {
      seenSprites.add(layer.sprite)
      const data = options.particleSprites?.[layer.sprite]?.data
      if (!data) throw new ThemeFileError('bad-picture', '主题包里缺少 {file}。', { file: layer.sprite })
      const problem = decorPictureProblem(data, layer.sprite, PARTICLE_SPRITE_LIMITS)
      if (problem) throw new ThemeFileError('bad-picture', '{file} 尺寸或格式不符合粒子图要求（PNG/WebP，不超过 256×256、200 KB）。', { file: layer.sprite })
      content.push({ path: layer.sprite, data })
    }
  }
  if (design.presentation?.frame === 'custom' && design.presentation.frameImage) {
    const file = design.presentation.frameImage
    const data = options.frameImage?.data
    if (!data) throw new ThemeFileError('bad-picture', '主题包里缺少 {file}。', { file })
    const problem = decorPictureProblem(data, file, FRAME_IMAGE_LIMITS)
    if (problem) throw new ThemeFileError('bad-picture', '{file} 尺寸或格式不符合边框图要求（PNG/WebP，不超过 512×512、300 KB）。', { file })
    content.push({ path: file, data })
  }
  const id = options.id && isCustomThemeId(options.id) ? options.id : 'hs-' + (await sha256Hex(theme)).slice(0, 12)
  const en = options.lang === 'en'
  const name = sanitizeCustomThemeText(design.name, 60) ?? (en ? 'Untitled theme' : '未命名主题')
  const licenseLabel = en ? LICENSE_LABELS_EN[design.license] : LICENSES[design.license].label
  const manifest = {
    format: 'cc-haha-skin-theme',
    formatVersion: 1,
    id,
    version: parseCustomThemeVersion(design.version),
    name,
    author: sanitizeCustomThemeText(design.author, 60),
    license: { id: design.license, label: licenseLabel },
    remixOf: design.remixOf,
    createdWith: options.createdWith ?? (en ? 'cc-haha-skin theme studio' : 'cc-haha-skin 主题工坊'),
    createdAt: options.createdAt,
    variants: ['light', 'dark'],
    defaultVariant: design.mode,
    requires: en
      ? { colors: 'the 61 colour variables of cc-haha 0.7 and later', background: 'the cc-haha-skin manager, or native custom-theme support in cc-haha (proposed)' }
      : { colors: 'cc-haha 0.7 起的 61 个颜色变量', background: 'cc-haha-skin 换肤器，或 cc-haha 原生自定义主题支持（提议中）' },
    files: await describeFiles(content),
  }
  const readme = en ? [
    `"${name}" — a cc-haha-skin theme pack (format v1)`, '',
    'theme.json      cc-haha colour variables for light and dark, and the background settings',
    'manifest.json   name, author, licence and the SHA-256 of every file',
    bgName ? `${bgName.padEnd(16)}background picture (camera data removed)` : '(this theme has no background picture)',
    ...(design.stickers?.length ? [`sticker-*.png    ${design.stickers.length} sticker(s)`] : []),
    ...(design.pet ? [`pet.${design.pet.ext.padEnd(12)}a desktop pet for cc-haha ("${design.pet.name}")`] : []), '',
    `Licence: ${licenseLabel}`, '',
    'To use it: open cc-haha with the cc-haha-skin manager, then Themes → Import a theme pack….',
    'To keep editing, open it in the cc-haha-skin theme studio: Export → Open a theme pack.',
  ].join('\n') : [
    `「${name}」—— cc-haha-skin 主题包（格式 v1）`, '',
    'theme.json      浅色、深色两版 cc-haha 颜色变量，以及背景设置',
    'manifest.json   名称、作者、许可和每个文件的 SHA-256',
    bgName ? `${bgName.padEnd(16)}背景图（已去除拍摄信息）` : '（这个主题没有背景图）',
    ...(design.stickers?.length ? [`sticker-*.png    ${design.stickers.length} 个挂件`] : []),
    ...(design.pet ? [`pet.${design.pet.ext.padEnd(12)}cc-haha 桌宠「${design.pet.name}」`] : []), '',
    `许可：${LICENSES[design.license].label}`, '',
    '使用：用 cc-haha-skin 换肤器打开 cc-haha，在「主题」面板里选「导入主题包…」。',
    '在 cc-haha-skin 主题工坊里选「导出 → 打开主题包」可以继续修改。',
  ].join('\n')
  return [{ path: 'manifest.json', data: enc.encode(JSON.stringify(manifest, null, 2)) }, ...content, { path: 'README.txt', data: enc.encode(readme) }]
}

/* ── Reading a pack back ───────────────────────────────────────────── */

export class ThemeFileError extends Error {
  readonly code: 'no-theme-json' | 'bad-json' | 'not-a-theme' | 'bad-picture'
  /** The message with {placeholders} left in, and their values, for pages that show it in another language. */
  readonly template: string
  readonly params: Record<string, string>
  constructor(code: ThemeFileError['code'], template: string, params: Record<string, string> = {}) {
    super(template.replace(/\{(\w+)\}/g, (m, k) => params[k] ?? m))
    this.name = 'ThemeFileError'
    this.code = code
    this.template = template
    this.params = params
  }
}

export type PackInfo = {
  id: string | null
  name: string | null
  author: string | null
  license: LicenseId | null
  version: string
  remixOf: RemixRef | null
  createdAt: string | null
}

export type ReadPack = {
  design: ThemeDesign
  /** `null` when the pack has no manifest.json (a bare theme.json). */
  info: PackInfo | null
  picture: { file: string; data: Uint8Array; mimeType: CustomThemeBackgroundMime } | null
  /** The stickers' pictures, in the design's order. */
  stickers: Array<{ file: string; data: Uint8Array; mimeType: 'image/png' | 'image/webp' }>
  pet: { file: string; data: Uint8Array; mimeType: 'image/png' | 'image/webp' } | null
  /** Decoded custom particle sprite files keyed by their filename in the pack (`particle.png`, `particle-2.webp`, etc.). */
  particleSprites: Record<string, { file: string; data: Uint8Array; mimeType: 'image/png' | 'image/webp' }>
  /** Decoded custom 9-slice composer border image when `presentation.frame === 'custom'`. */
  frameImage: { file: string; data: Uint8Array; mimeType: 'image/png' | 'image/webp' } | null
  remixAllowed: boolean
}

function decorPicture(files: Map<string, Uint8Array>, file: string, limits: { bytes: number; minSide: number; maxSide: number }) {
  const data = files.get(file)
  if (!data) throw new ThemeFileError('bad-picture', '主题包里缺少 {file}。', { file })
  const problem = decorPictureProblem(data, file, limits)
  if (problem === 'type') throw new ThemeFileError('bad-picture', '{file} 的内容和扩展名对不上，挂件和桌宠只能是 PNG 或 WebP。', { file })
  if (problem === 'bytes') throw new ThemeFileError('bad-picture', '{file} 太大了。', { file })
  if (problem === 'size') throw new ThemeFileError('bad-picture', '{file} 的尺寸不合适。', { file })
  if (problem === 'animated') throw new ThemeFileError('bad-picture', '{file} 是动图，挂件和桌宠暂时只支持静态图。', { file })
  if (problem === 'metadata') throw new ThemeFileError('bad-picture', '{file} 带有拍摄信息，请在工坊里重新导出。', { file })
  return { file, data, mimeType: (file.endsWith('.png') ? 'image/png' : 'image/webp') as 'image/png' | 'image/webp' }
}


const num = (x: unknown, lo: number, hi: number, fallback: number) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, lo, hi) : fallback)
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function parseJson(bytes: Uint8Array, file: string): unknown {
  try { return JSON.parse(new TextDecoder().decode(bytes)) }
  catch { throw new ThemeFileError('bad-json', '{file} 里的 JSON 格式有误。', { file }) }
}

function remixRef(raw: unknown): RemixRef | null {
  if (!isRecord(raw) || !isCustomThemeId(raw.id)) return null
  return { id: raw.id, name: sanitizeCustomThemeText(raw.name, 60) ?? raw.id, author: sanitizeCustomThemeText(raw.author, 60) }
}

/**
 * Read the files of a pack (as from `readZip`) back into a design. Every file
 * the manifest lists is checked byte for byte first. Colours that the numbers
 * alone would not reproduce — hand edits, or a pack made by an older generator —
 * come back as overrides, so the theme looks exactly as it did when saved.
 */
export async function readThemePack(files: Map<string, Uint8Array>): Promise<ReadPack> {
  const themeBytes = files.get('theme.json')
  if (!themeBytes) throw new ThemeFileError('no-theme-json', '主题包里没有 theme.json，不像是 cc-haha-skin 主题包。')

  let info: PackInfo | null = null
  let rawLicense: unknown = null
  const manifestBytes = files.get('manifest.json')
  if (manifestBytes) {
    const m = parseJson(manifestBytes, 'manifest.json')
    if (!isRecord(m)) throw new ThemeFileError('bad-json', 'manifest.json 不是一个对象。')
    await verifyManifestFiles(files, m.files)
    rawLicense = isRecord(m.license) ? m.license.id : null
    info = {
      id: isCustomThemeId(m.id) ? m.id : null,
      name: sanitizeCustomThemeText(m.name, 60),
      author: sanitizeCustomThemeText(m.author, 60),
      license: licenseId(rawLicense),
      version: parseCustomThemeVersion(m.version),
      remixOf: remixRef(m.remixOf),
      createdAt: typeof m.createdAt === 'string' && m.createdAt.length <= 40 ? m.createdAt : null,
    }
  }

  const theme = parseJson(themeBytes, 'theme.json')
  const parsed = parseCustomThemeJson(theme)
  if (!parsed.ok) throw new ThemeFileError('not-a-theme', 'theme.json 读不懂：{reason}', { reason: parsed.reason })
  const t = theme as Record<string, unknown>
  const inputs = isRecord(t.inputs) ? t.inputs : {}
  const shape = isRecord(t.shape) ? t.shape : {}

  const overrides: Record<Variant, TokenOverrides> = { light: {}, dark: {} }
  const declared = isRecord(t.overrides) ? t.overrides : {}
  for (const v of ['light', 'dark'] as const) {
    const o = isRecord(declared[v]) ? declared[v] : {}
    for (const [k, value] of Object.entries(o)) {
      const rgb = parseHex(value)
      if (EDITABLE.has(k) && rgb) overrides[v][k as keyof TokenOverrides] = hex(rgb)
    }
  }

  let background: BackgroundLayout | null = null
  let picture: ReadPack['picture'] = null
  const bg = isRecord(t.background) ? t.background : null
  if (parsed.background && bg && files.has(parsed.background.file)) {
    const picBytes = files.get(parsed.background.file)!
    if (picBytes.length > PACK_LIMITS.maxEntryBytes) {
      throw new ThemeFileError('bad-picture', '{file} 太大了。', { file: parsed.background.file })
    }
    const scan = scanPicture(picBytes)
    if (!scan.kind || IMAGE_MIME[scan.kind] !== parsed.background.mimeType) {
      throw new ThemeFileError('bad-picture', '{file} 的内容和扩展名对不上，背景图只能是 PNG、WebP 或 JPG。', { file: parsed.background.file })
    }
    if (scan.animated) {
      throw new ThemeFileError('bad-picture', '{file} 是动图，背景图暂时只支持静态图。', { file: parsed.background.file })
    }
    if (scan.w < 1 || scan.h < 1 || scan.w > 8192 || scan.h > 8192 || scan.w * scan.h > 67_108_864) {
      throw new ThemeFileError('bad-picture', '{file} 的尺寸不合适。', { file: parsed.background.file })
    }
    const rs = bg.readingSurface
    const read = typeof rs === 'number'
      ? { light: num(rs, 0.5, 1, 0.86), dark: num(rs, 0.5, 1, 0.86) }
      : { light: num(isRecord(rs) ? rs.light : null, 0.5, 1, 0.86), dark: num(isRecord(rs) ? rs.dark : null, 0.5, 1, 0.86) }
    background = { fx: parsed.background.focusX, fy: parsed.background.focusY, zoom: num(bg.zoom, 1, 2.5, 1), blur: parsed.background.blur, read }
    if (typeof bg.glass === 'number') background.glass = num(bg.glass, 0, 32, 16)
    if (typeof bg.workBlur === 'number') background.workBlur = num(bg.workBlur, 0, 24, 6)
    // Regions stored higher than the reading strength gives were lifted for readability: keep them.
    const stored = isRecord(bg.surfaceAlpha) ? bg.surfaceAlpha : {}
    const lift: Partial<Record<Variant, RegionLift>> = {}
    for (const v of ['light', 'dark'] as const) {
      const s = isRecord(stored[v]) ? stored[v] : {}
      const base = surfaceAlphas(read[v])
      const l: RegionLift = {}
      if (typeof s.side === 'number' && s.side > base.side + 0.0005) l.side = num(s.side, 0, 1, base.side)
      if (typeof s.scrim === 'number' && s.scrim > base.scrim + 0.0005) l.scrim = num(s.scrim, 0, SKIN_MAX_SCRIM, base.scrim)
      if (Object.keys(l).length) lift[v] = l
    }
    if (Object.keys(lift).length) background.lift = lift
    picture = { file: parsed.background.file, data: picBytes, mimeType: parsed.background.mimeType }
  }

  // Sections added after the first version of the format.
  const extras: Pick<ThemeDesign, 'style' | 'effects' | 'stickers' | 'pet' | 'presentation'> = {}
  let frameImage: ReadPack['frameImage'] = null
  if (t.presentation !== undefined) {
    if (!isRecord(t.presentation)) throw new ThemeFileError('not-a-theme', 'theme.json 读不懂：{reason}', { reason: 'presentation 必须为对象 / presentation must be an object' })
    const checked = parseComponentCss(t.presentation.css === undefined ? '' : t.presentation.css)
    if (!checked.ok) throw new ThemeFileError('not-a-theme', 'theme.json 读不懂：{reason}', { reason: checked.reason })
    extras.presentation = parsePresentation(t.presentation)
    if (extras.presentation.frame === 'custom' && extras.presentation.frameImage) {
      frameImage = decorPicture(files, extras.presentation.frameImage, FRAME_IMAGE_LIMITS)
    }
  }
  if (isRecord(t.style) || isRecord(t.syntax) || isRecord(t.terminal)) {
    const st = parseSkinStyle(t)
    extras.style = { ...(st.profile ? { profile: st.profile } : {}), ...(st.customize ? { customize: st.customize } : {}), bubble: st.bubble, glow: st.glow, accentActive: st.accentActive, details: st.details, syntax: Boolean(st.syntax), terminal: Boolean(st.terminal) }
  }
  const fx = parseEffects(t)
  const particleSprites: ReadPack['particleSprites'] = {}
  for (const layer of [fx.particles, fx.second]) {
    if (layer?.kind === 'custom' && layer.sprite && !particleSprites[layer.sprite]) {
      particleSprites[layer.sprite] = decorPicture(files, layer.sprite, PARTICLE_SPRITE_LIMITS)
    }
  }
  if (fx.particles || fx.second || fx.wind || fx.motion) extras.effects = fx
  const stickerList = parseStickers(t)
  const stickers = stickerList.map(s => decorPicture(files, s.file, STICKER_PICTURE_LIMITS))
  if (stickerList.length) extras.stickers = stickerList.map(({ file, ...rest }) => ({ ...rest, ext: file.endsWith('.png') ? 'png' : 'webp' }))
  const petInfo = parsePet(t)
  const pet = petInfo ? decorPicture(files, petInfo.file, PET_PICTURE_LIMITS) : null
  if (petInfo) extras.pet = { name: petInfo.name, description: petInfo.description, ext: petInfo.file.endsWith('.png') ? 'png' : 'webp' }

  const design: ThemeDesign = {
    mode: t.defaultVariant === 'dark' ? 'dark' : 'light',
    nh: num(inputs.neutralHue, 0, 360, 80),
    nc: num(inputs.neutralChroma, 0, 0.04, 0.01),
    ah: num(inputs.accentHue, 0, 360, 38),
    acc: num(inputs.accentChroma, 0.02, 0.2, 0.12),
    radius: num(shape.radiusScale, 0.4, 1.6, 1),
    overrides,
    background,
    name: info?.name ?? '',
    author: info?.author ?? '',
    // No licence stated: the reader's own. A licence this version does not know: the strictest.
    license: rawLicense === null || rawLicense === undefined ? 'remix' : licenseId(rawLicense) ?? 'reserved',
    version: info?.version ?? '1.0.0',
    remixOf: info?.remixOf ?? null,
    ...extras,
  }

  // What the numbers give now, against what the file says: keep the file's colours.
  const regenerated = designTokens(design)
  for (const v of ['light', 'dark'] as const) {
    for (const k of EDITABLE_TOKENS) {
      const saved = parsed.variants[v][k]
      if (saved && saved !== regenerated[v][k]) overrides[v][k] = saved
    }
  }

  return { design, info, picture, stickers, pet, particleSprites, frameImage, remixAllowed: allowsRemix(rawLicense) }
}

/** Every bubble style, for pages that offer them. */
export const DESIGN_BUBBLES = BUBBLE_STYLES
