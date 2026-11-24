import { clamp } from './color.ts'
import { sanitizeCustomThemeText } from './contract.ts'
import { scanPicture, type ImageKind } from './image.ts'

/**
 * What a theme can add on top of colours and a picture: something moving in
 * the air (snow, fireflies, petals, an aurora, sky lanterns…), the picture itself drifting or following
 * the pointer a little, stickers in a few fixed places, and a desktop pet for
 * cc-haha's own pet window.
 *
 * As everywhere in a pack, these are values only: a kind from a short list,
 * numbers in a range, a place from a short list. Nothing here can name an
 * element of cc-haha's page; where "the composer" is stays the engine's
 * business (skin.ts). Motion always yields to the system's "reduce motion"
 * setting, and pauses while the window is in the background.
 */

/* ── Things in the air ─────────────────────────────────────────────── */

export const PARTICLE_KINDS = [
  // falling
  'snow', 'petals', 'leaves', 'rain', 'feathers',
  // in the night sky
  'stars', 'meteors', 'aurora',
  // light & atmosphere
  'sunbeams', 'bokeh', 'sparkles', 'fireflies', 'mist', 'clouds', 'ripples',
  // rising & drifting
  'lanterns', 'bubbles', 'embers', 'dandelion',
  // alive
  'butterflies', 'cranes',
] as const
export type BuiltinParticleKind = (typeof PARTICLE_KINDS)[number]
export type ParticleKind = BuiltinParticleKind | 'custom'

export const PARTICLE_HABITS = ['fall', 'rise', 'float'] as const
export type ParticleHabit = (typeof PARTICLE_HABITS)[number]

export const PARTICLE_SPRITE_LIMITS = { bytes: 200 * 1024, minSide: 16, maxSide: 256 } as const
export const PARTICLE_SPRITE_FILE = /^particle(?:-[12])?\.(png|webp)$/

export function particleSpriteFileName(slot: 1 | 2, ext: 'png' | 'webp'): string {
  return slot === 1 ? `particle.${ext}` : `particle-2.${ext}`
}

export type Particles = {
  kind: ParticleKind
  /** How many, 0–1 (1 is still sparse enough to read through). */
  density: number
  /** How fast they move, 0–1. */
  speed: number
  /** How big they are, 0–1. */
  size: number
  /** How strongly they show, 0.1–1. */
  opacity: number
  /** Their colour, or `null` for the kind's own (white snow, warm fireflies…). Ignored for custom sprites. */
  color: string | null
  /** Only on the new-session page, or also beside a conversation. */
  where: 'home' | 'always'
  /** For `kind === 'custom'`: sprite file inside the theme pack (PNG/WebP, ≤256×256, ≤200 KB). */
  sprite?: string
  /** For `kind === 'custom'`: how the sprite moves ('fall', 'rise', or 'float'). */
  habit?: ParticleHabit
}

/** The picture slowly moving (`drift`) and leaning toward the pointer (`parallax`), 0–1 each. */
export type Motion = { drift: number; parallax: number }

/** Wind affecting falling and rising particles: strength 0–1 (default 0.5), direction -1 (left) to +1 (right, default 0). */
export type Wind = { strength: number; direction: number }
export const DEFAULT_WIND: Readonly<Wind> = { strength: 0.5, direction: 0 }
export const WIND_AFFECTED_KINDS: readonly BuiltinParticleKind[] = ['snow', 'petals', 'leaves', 'rain', 'feathers', 'embers', 'lanterns', 'bubbles', 'dandelion', 'mist', 'clouds', 'cranes']

export function isWindAffected(p: Pick<Particles, 'kind' | 'habit'> | null | undefined): boolean {
  if (!p) return false
  if (p.kind === 'custom') return (p.habit ?? 'fall') !== 'float'
  return (WIND_AFFECTED_KINDS as readonly string[]).includes(p.kind)
}

export type SkinEffects = { particles: Particles | null; second?: Particles | null; wind?: Wind | null; motion: Motion | null }

export const NO_EFFECTS: SkinEffects = { particles: null, motion: null }

export const CUSTOM_PARTICLE_DEFAULTS = { label: '用我的图', density: 0.36, speed: 0.35, size: 0.55, opacity: 0.9, color: null, habit: 'fall' as ParticleHabit } as const

/** Each built-in kind's own colour and the settings it starts from in the studio. */
export const PARTICLE_DEFAULTS: Readonly<Record<BuiltinParticleKind, Omit<Particles, 'kind' | 'where' | 'sprite' | 'habit'> & { label: string }>> = {
  snow: { label: '飘雪', density: 0.5, speed: 0.35, size: 0.5, opacity: 0.85, color: '#FFFFFF' },
  stars: { label: '星光', density: 0.55, speed: 0.3, size: 0.4, opacity: 0.9, color: '#FFF4D6' },
  fireflies: { label: '萤火', density: 0.4, speed: 0.3, size: 0.55, opacity: 0.9, color: '#E8F27A' },
  petals: { label: '花瓣', density: 0.4, speed: 0.4, size: 0.55, opacity: 0.85, color: '#F6B8C8' },
  rain: { label: '细雨', density: 0.52, speed: 0.6, size: 0.45, opacity: 0.64, color: '#CFE0F8' },
  bubbles: { label: '气泡', density: 0.38, speed: 0.3, size: 0.55, opacity: 0.74, color: '#BFE8FA' },
  embers: { label: '余烬', density: 0.4, speed: 0.4, size: 0.4, opacity: 0.85, color: '#FFB068' },
  leaves: { label: '落叶', density: 0.3, speed: 0.4, size: 0.6, opacity: 0.9, color: '#E2A04E' },
  sparkles: { label: '闪光', density: 0.4, speed: 0.35, size: 0.5, opacity: 0.85, color: '#FFE7A3' },
  meteors: { label: '流星雨', density: 0.45, speed: 0.5, size: 0.5, opacity: 0.88, color: '#E2EEFF' },
  aurora: { label: '极光', density: 0.52, speed: 0.3, size: 0.55, opacity: 0.82, color: '#62F5C8' },
  sunbeams: { label: '光柱', density: 0.42, speed: 0.25, size: 0.5, opacity: 0.78, color: '#FFF0C2' },
  bokeh: { label: '光斑', density: 0.48, speed: 0.25, size: 0.55, opacity: 0.72, color: '#FFD89C' },
  lanterns: { label: '孔明灯', density: 0.42, speed: 0.3, size: 0.52, opacity: 0.92, color: '#FFB04E' },
  butterflies: { label: '蝴蝶', density: 0.4, speed: 0.4, size: 0.5, opacity: 0.9, color: '#9FC8FF' },
  mist: { label: '薄雾', density: 0.5, speed: 0.25, size: 0.6, opacity: 0.62, color: '#DDE9F7' },
  dandelion: { label: '蒲公英', density: 0.4, speed: 0.35, size: 0.55, opacity: 0.88, color: '#FAF5E8' },
  ripples: { label: '涟漪', density: 0.44, speed: 0.35, size: 0.55, opacity: 0.74, color: '#CBE6F8' },
  feathers: { label: '羽毛', density: 0.34, speed: 0.3, size: 0.6, opacity: 0.9, color: '#FCF8F2' },
  clouds: { label: '云影', density: 0.48, speed: 0.2, size: 0.65, opacity: 0.54, color: '#D4E0F0' },
  cranes: { label: '纸鹤', density: 0.36, speed: 0.4, size: 0.52, opacity: 0.9, color: '#F5EFE6' },
}

export type AtmospherePreset = {
  id: string
  zh: string
  en: string
  noteZh: string
  noteEn: string
  accent: string
  effects: SkinEffects
}

/** Eight curated master dual-layer atmosphere presets: one click fills primary, secondary, wind and subtle motion. */
export const ATMOSPHERE_PRESETS: readonly AtmospherePreset[] = [
  {
    id: 'sakura-flurry', zh: '樱吹雪', en: 'Sakura Flurry', noteZh: '花瓣 · 光斑 · 轻风', noteEn: 'Petals · Bokeh · Breeze', accent: '#F6B8C8',
    effects: {
      particles: { kind: 'petals', density: 0.52, speed: 0.42, size: 0.55, opacity: 0.88, color: null, where: 'home' },
      second: { kind: 'bokeh', density: 0.36, speed: 0.22, size: 0.5, opacity: 0.58, color: '#FFE0C8', where: 'home' },
      wind: { strength: 0.65, direction: 0.35 },
      motion: { drift: 0.22, parallax: 0.25 },
    },
  },
  {
    id: 'summer-fireflies', zh: '夏夜萤火', en: 'Summer Fireflies', noteZh: '萤火 · 星光 · 静夜', noteEn: 'Fireflies · Stars · Calm', accent: '#E8F27A',
    effects: {
      particles: { kind: 'fireflies', density: 0.5, speed: 0.3, size: 0.58, opacity: 0.94, color: null, where: 'home' },
      second: { kind: 'stars', density: 0.48, speed: 0.28, size: 0.42, opacity: 0.85, color: null, where: 'home' },
      motion: { drift: 0.18, parallax: 0.22 },
    },
  },
  {
    id: 'hearth-snow', zh: '寒夜炉火', en: 'Hearth & Snow', noteZh: '余烬 · 飘雪 · 暖意', noteEn: 'Embers · Snow · Warmth', accent: '#FFB068',
    effects: {
      particles: { kind: 'embers', density: 0.46, speed: 0.42, size: 0.45, opacity: 0.9, color: null, where: 'home' },
      second: { kind: 'snow', density: 0.4, speed: 0.32, size: 0.48, opacity: 0.72, color: null, where: 'home' },
      wind: { strength: 0.42, direction: 0.15 },
      motion: { drift: 0.16, parallax: 0.2 },
    },
  },
  {
    id: 'misty-drizzle', zh: '江南烟雨', en: 'Misty Drizzle', noteZh: '细雨 · 涟漪 · 斜风', noteEn: 'Rain · Ripples · Wind', accent: '#8CC4E8',
    effects: {
      particles: { kind: 'rain', density: 0.56, speed: 0.62, size: 0.45, opacity: 0.68, color: null, where: 'home' },
      second: { kind: 'ripples', density: 0.42, speed: 0.36, size: 0.56, opacity: 0.72, color: null, where: 'home' },
      wind: { strength: 0.58, direction: 0.28 },
      motion: { drift: 0.14, parallax: 0.18 },
    },
  },
  {
    id: 'polar-aurora', zh: '极夜星河', en: 'Polar Aurora', noteZh: '极光 · 流星雨 · 深空', noteEn: 'Aurora · Meteors · Sky', accent: '#62F5C8',
    effects: {
      particles: { kind: 'aurora', density: 0.6, speed: 0.34, size: 0.58, opacity: 0.85, color: null, where: 'home' },
      second: { kind: 'meteors', density: 0.44, speed: 0.48, size: 0.52, opacity: 0.86, color: null, where: 'home' },
      motion: { drift: 0.2, parallax: 0.25 },
    },
  },
  {
    id: 'ink-cranes', zh: '水墨归鹤', en: 'Ink Cranes', noteZh: '纸鹤 · 云影 · 远山', noteEn: 'Cranes · Clouds · Mist', accent: '#D8CFC2',
    effects: {
      particles: { kind: 'cranes', density: 0.42, speed: 0.38, size: 0.52, opacity: 0.9, color: null, where: 'home' },
      second: { kind: 'clouds', density: 0.42, speed: 0.2, size: 0.62, opacity: 0.55, color: null, where: 'home' },
      wind: { strength: 0.45, direction: 0.25 },
      motion: { drift: 0.2, parallax: 0.18 },
    },
  },
  {
    id: 'lantern-night', zh: '花灯夜市', en: 'Lantern Night', noteZh: '孔明灯 · 闪光 · 暖灯', noteEn: 'Lanterns · Sparkles', accent: '#FFB04E',
    effects: {
      particles: { kind: 'lanterns', density: 0.5, speed: 0.32, size: 0.56, opacity: 0.94, color: null, where: 'home' },
      second: { kind: 'sparkles', density: 0.36, speed: 0.34, size: 0.48, opacity: 0.78, color: '#FFE4A8', where: 'home' },
      wind: { strength: 0.38, direction: 0.15 },
      motion: { drift: 0.18, parallax: 0.22 },
    },
  },
  {
    id: 'meadow-breeze', zh: '秘境蝶林', en: 'Meadow Breeze', noteZh: '蝴蝶 · 蒲公英 · 微风', noteEn: 'Butterflies · Dandelion', accent: '#9FC8FF',
    effects: {
      particles: { kind: 'butterflies', density: 0.46, speed: 0.4, size: 0.54, opacity: 0.92, color: null, where: 'home' },
      second: { kind: 'dandelion', density: 0.4, speed: 0.35, size: 0.56, opacity: 0.86, color: null, where: 'home' },
      wind: { strength: 0.55, direction: 0.3 },
      motion: { drift: 0.22, parallax: 0.25 },
    },
  },
]

const HEX = /^#[0-9A-Fa-f]{6}$/
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback)
const r3 = (x: number) => Math.round(x * 1000) / 1000

export function parseParticles(raw: unknown): Particles | null {
  if (!isRecord(raw) || typeof raw.kind !== 'string') return null
  if (raw.kind === 'custom') {
    if (typeof raw.sprite !== 'string' || !PARTICLE_SPRITE_FILE.test(raw.sprite)) return null
    const d = CUSTOM_PARTICLE_DEFAULTS
    const habit: ParticleHabit = (PARTICLE_HABITS as readonly string[]).includes(raw.habit as string) ? (raw.habit as ParticleHabit) : d.habit
    return {
      kind: 'custom',
      sprite: raw.sprite,
      habit,
      density: num(raw.density, 0, 1, d.density),
      speed: num(raw.speed, 0, 1, d.speed),
      size: num(raw.size, 0, 1, d.size),
      opacity: num(raw.opacity, 0.1, 1, d.opacity),
      color: null,
      where: raw.where === 'always' ? 'always' : 'home',
    }
  }
  if (!(PARTICLE_KINDS as readonly string[]).includes(raw.kind)) return null
  const kind = raw.kind as BuiltinParticleKind
  const d = PARTICLE_DEFAULTS[kind]
  return {
    kind,
    density: num(raw.density, 0, 1, d.density),
    speed: num(raw.speed, 0, 1, d.speed),
    size: num(raw.size, 0, 1, d.size),
    opacity: num(raw.opacity, 0.1, 1, d.opacity),
    color: typeof raw.color === 'string' && HEX.test(raw.color) ? raw.color.toUpperCase() : null,
    where: raw.where === 'always' ? 'always' : 'home',
  }
}

export function parseWind(raw: unknown): Wind | null {
  if (!isRecord(raw)) return null
  const strength = r3(num(raw.strength, 0, 1, DEFAULT_WIND.strength))
  const direction = r3(num(raw.direction, -1, 1, DEFAULT_WIND.direction))
  if (strength === DEFAULT_WIND.strength && direction === DEFAULT_WIND.direction) return null
  return { strength, direction }
}

function sameParticleLayer(a: Particles, b: Particles): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'custom') return a.sprite === b.sprite
  return true
}

export function parseEffects(theme: unknown): SkinEffects {
  const e = isRecord(theme) && isRecord(theme.effects) ? theme.effects : {}
  const m = isRecord(e.motion) ? e.motion : null
  const motion = m ? { drift: num(m.drift, 0, 1, 0), parallax: num(m.parallax, 0, 1, 0) } : null
  const particles = parseParticles(e.particles)
  const rawSecond = parseParticles(e.second)
  const second = particles && rawSecond && !sameParticleLayer(particles, rawSecond) ? rawSecond : null
  const wind = particles ? parseWind(e.wind) : null
  return {
    particles,
    ...(second ? { second } : {}),
    ...(wind ? { wind } : {}),
    motion: motion && (motion.drift > 0 || motion.parallax > 0) ? motion : null,
  }
}

function particlesJson(p: Particles): Record<string, unknown> {
  if (p.kind === 'custom') {
    return { kind: 'custom', sprite: p.sprite, habit: p.habit ?? 'fall', density: r3(p.density), speed: r3(p.speed), size: r3(p.size), opacity: r3(p.opacity), color: null, where: p.where }
  }
  return { kind: p.kind, density: r3(p.density), speed: r3(p.speed), size: r3(p.size), opacity: r3(p.opacity), color: p.color, where: p.where }
}

/** The effects as theme.json stores them, or `null` when there are none. */
export function effectsJson(fx: SkinEffects | null | undefined): Record<string, unknown> | null {
  if (!fx || (!fx.particles && !fx.motion)) return null
  const out: Record<string, unknown> = {}
  if (fx.particles) {
    out.particles = particlesJson(fx.particles)
    if (fx.second && !sameParticleLayer(fx.particles, fx.second)) out.second = particlesJson(fx.second)
    const wind = parseWind(fx.wind)
    if (wind) out.wind = { strength: r3(wind.strength), direction: r3(wind.direction) }
  }
  if (fx.motion) out.motion = { drift: r3(fx.motion.drift), parallax: r3(fx.motion.parallax) }
  return out
}

/* ── Stickers ──────────────────────────────────────────────────────── */

/**
 * Where a sticker may sit. Every place keeps clear of buttons and text:
 * - `hero`: above the new-session title (new-session page only)
 * - `composer`: perched on the top edge of the composer, at its right end
 * - `corner`: the bottom-right corner of the main area
 * - `corner-left`: the bottom-left corner of the main area, next to the sidebar
 * - `sidebar`: at the foot of the sidebar, behind its contents (a watermark)
 */
export const STICKER_ANCHORS = ['hero', 'composer', 'corner', 'corner-left', 'sidebar'] as const
export type StickerAnchor = (typeof STICKER_ANCHORS)[number]

export type Sticker = {
  file: string
  anchor: StickerAnchor
  /** In front of cc-haha's surfaces, or behind them like part of the picture. `sidebar` is always behind. */
  layer: 'front' | 'back'
  /** Width in CSS pixels. */
  size: number
  /** Nudge from the anchor, px. */
  x: number
  y: number
  opacity: number
  where: 'home' | 'always'
  flip: boolean
}

export const STICKER_LIMITS = {
  count: 4,
  bytes: 2 * 1024 * 1024,
  side: 1024,
  minSide: 16,
  size: { min: 24, max: 280 },
  nudge: 240,
} as const

/** The biggest each place takes, px: a sticker on the composer stays small. */
export const STICKER_MAX_SIZE: Readonly<Record<StickerAnchor, number>> = { hero: 280, composer: 96, corner: 220, 'corner-left': 220, sidebar: 200 }

const STICKER_FILE = /^sticker-[1-4]\.(png|webp)$/

export function stickerFileName(index: number, ext: 'png' | 'webp'): string {
  return `sticker-${index + 1}.${ext}`
}

export function parseSticker(raw: unknown): Sticker | null {
  if (!isRecord(raw) || typeof raw.file !== 'string' || !STICKER_FILE.test(raw.file)) return null
  if (!(STICKER_ANCHORS as readonly string[]).includes(raw.anchor as string)) return null
  const anchor = raw.anchor as StickerAnchor
  const L = STICKER_LIMITS
  return {
    file: raw.file,
    anchor,
    layer: anchor === 'sidebar' ? 'back' : raw.layer === 'back' ? 'back' : 'front',
    size: Math.round(num(raw.size, L.size.min, Math.min(L.size.max, STICKER_MAX_SIZE[anchor]), 120)),
    x: Math.round(num(raw.x, -L.nudge, L.nudge, 0)),
    y: Math.round(num(raw.y, -L.nudge, L.nudge, 0)),
    opacity: r3(num(raw.opacity, 0.15, 1, 1)),
    where: anchor === 'hero' ? 'home' : raw.where === 'always' ? 'always' : 'home',
    flip: raw.flip === true,
  }
}

export function parseStickers(theme: unknown): Sticker[] {
  const list = isRecord(theme) && Array.isArray(theme.stickers) ? theme.stickers : []
  const out: Sticker[] = []
  const seen = new Set<string>()
  for (const raw of list.slice(0, 16)) {
    const s = parseSticker(raw)
    if (s && !seen.has(s.file)) { seen.add(s.file); out.push(s) }
    if (out.length === STICKER_LIMITS.count) break
  }
  return out
}

export function stickersJson(list: Sticker[]): Array<Record<string, unknown>> {
  return list.map(s => ({ file: s.file, anchor: s.anchor, layer: s.layer, size: s.size, x: s.x, y: s.y, opacity: s.opacity, where: s.where, flip: s.flip }))
}

/* ── A desktop pet ─────────────────────────────────────────────────── */

/**
 * A pet for cc-haha's own pet window, in its "single image" format (one
 * picture that cc-haha animates itself). The manager offers to put it in
 * cc-haha's custom-pet folder; cc-haha checks it again before showing it.
 */
export type ThemePet = { file: string; name: string; description: string | null }

export const PET_LIMITS = { bytes: 4 * 1024 * 1024, minSide: 32, maxSide: 2048 } as const

const PET_FILE = /^pet\.(png|webp)$/

export function parsePet(theme: unknown): ThemePet | null {
  const p = isRecord(theme) && isRecord(theme.pet) ? theme.pet : null
  if (!p || typeof p.file !== 'string' || !PET_FILE.test(p.file)) return null
  const name = sanitizeCustomThemeText(p.name, 40)
  if (!name) return null
  return { file: p.file, name, description: sanitizeCustomThemeText(p.description, 200) }
}

/** cc-haha's `pet.json` for a theme's pet, in the single-image format of cc-haha 0.7. */
export function petManifest(pet: ThemePet, imagePath: string): Record<string, unknown> {
  return {
    displayName: pet.name,
    description: pet.description ?? '',
    manifestVersion: 1,
    renderer: { kind: 'single-image', version: 1, motionProfile: 'soft-spring-v1', imagePath },
  }
}

/** A folder name cc-haha accepts for a pet (lowercase words joined by single hyphens, at most 73 characters). */
export function petFolderName(themeId: string): string {
  const base = ('theme-' + themeId).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return base.slice(0, 73).replace(/-+$/, '') || 'theme-pet'
}

/* ── Checking the pictures ─────────────────────────────────────────── */

export type DecorPictureProblem = 'type' | 'size' | 'bytes' | 'animated' | 'metadata'

/** Why a sticker or pet picture would be refused, or `null` when it is fine. */
export function decorPictureProblem(data: Uint8Array, file: string, limits: { bytes: number; minSide: number; maxSide: number }): DecorPictureProblem | null {
  const ext = /\.(png|webp)$/.exec(file)?.[1] as ImageKind | undefined
  const scan = scanPicture(data)
  if (!ext || scan.kind !== ext) return 'type'
  if (data.length > limits.bytes) return 'bytes'
  if (scan.w < limits.minSide || scan.h < limits.minSide || scan.w > limits.maxSide || scan.h > limits.maxSide) return 'size'
  if (scan.animated) return 'animated'
  if (scan.metadata.length) return 'metadata'
  return null
}

export const STICKER_PICTURE_LIMITS = { bytes: STICKER_LIMITS.bytes, minSide: STICKER_LIMITS.minSide, maxSide: STICKER_LIMITS.side } as const
export const PET_PICTURE_LIMITS = { bytes: PET_LIMITS.bytes, minSide: PET_LIMITS.minSide, maxSide: PET_LIMITS.maxSide } as const
