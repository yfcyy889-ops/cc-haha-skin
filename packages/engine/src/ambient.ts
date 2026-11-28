/**
 * The moving part of a theme, drawn on a canvas behind cc-haha's surfaces —
 * things in the air (snow, stars, fireflies, petals, rain, bubbles, embers,
 * leaves, sparkles), light in the sky (aurora, sunbeams, a meteor shower,
 * bokeh) and a few living things (sky lanterns, butterflies) — and the
 * picture leaning toward the pointer (parallax, through two CSS custom
 * properties the stylesheet reads).
 *
 * Shared, as plain browser code with no imports, by the manager (which puts
 * it into cc-haha's window as it is) and by the site's preview. It is careful
 * with the machine: at most ~30 frames a second unless asked for more, a
 * capped particle count, a pixel ratio of at most 1.5, soft glows drawn from
 * small cached sprites rather than a gradient per particle, nothing at all
 * while the window is in the background, and a single still frame when the
 * system asks for less motion.
 *
 * Every kind is drawn in depth: each particle has a distance `z` (0 far, 1
 * near) that sets its size, speed, brightness and — when the picture leans
 * with the pointer — how far it leans with it, so the air reads as a space
 * rather than a flat sheet over the picture.
 *
 * How things move is taken from how they move outside the window, not from a
 * sine wave apiece (which is what makes an effect look like a screensaver):
 *
 * - One wind for everything. It has a slow tide and gust fronts that cross the
 *   window, so neighbours lean together and a flurry arrives as a flurry.
 * - Nothing shares a clock. Sway, flicker and twinkle come from smooth noise
 *   with each particle's own seed and rate, so no two repeat in step and none
 *   repeats itself.
 * - Each kind has its own habit: a petal rocks from side to side and swoops
 *   through the middle of each swing, or tumbles; a firefly is dark for a
 *   few seconds, glows up, holds and fades slowly, and hurries its neighbours; an
 *   ember leaves the fire quickly, is carried by the turbulent air and cools
 *   from white through orange to red; meteors all fly away from one radiant.
 * - Things arrive the way they do in life: petals from a bough or already on
 *   the wind, more of them in a gust; embers in crackles; lanterns and bubbles
 *   in handfuls from a few places — never an even sprinkle.
 */

export type AmbientParticles = {
  kind: string
  density: number
  speed: number
  size: number
  opacity: number
  color: string | null
  /** For `kind === 'custom'`: decoded image/canvas sprite. */
  sprite?: CanvasImageSource | null
  /** For `kind === 'custom'`: motion habit ('fall', 'rise', or 'float'). */
  habit?: 'fall' | 'rise' | 'float'
}

export type AmbientWind = {
  /** 0 (calm) to 1 (strong), default 0.5. */
  strength: number
  /** -1 (blowing left) to +1 (blowing right), default 0. */
  direction: number
}

export type AmbientSpec = {
  particles: AmbientParticles | null
  /** Optional wind override for wind-affected kinds (snow, petals, leaves, rain, embers, lanterns, bubbles). */
  wind?: AmbientWind | null
  /** 0–1: how far the picture leans toward the pointer. */
  parallax: number
  /** 0–1: a multiplier the person sets in the manager (1 = as the theme says). */
  intensity?: number
  /** Theme ground tone: lets default particle colours and blending stay clear on light themes too. */
  tone?: 'light' | 'dark'
}

export type AmbientOptions = {
  /** Where the parallax offsets go (`--skin-px`, `--skin-py`); none for a preview. */
  parallaxTarget?: HTMLElement | null
  /** Pixel ratio cap. */
  maxRatio?: number
  /** Draw at this size instead of the canvas's own layout size (a preview scaled with a transform). */
  logicalSize?: { w: number; h: number }
  /** Ask for less motion regardless of the system setting (thumbnails). */
  still?: boolean
  /** Frames a second at most: 30 unless given (it runs all day beside someone's work); a showcase may ask for 60. */
  maxFps?: number
  /** Gentle pointer breeze interaction on airborne particles (default true when moving). */
  interactive?: boolean
}

export type Ambient = {
  update(spec: AmbientSpec): void
  setActive(active: boolean): void
  resize(): void
  destroy(): void
}

type RGB = [number, number, number]
type P = {
  x: number; y: number; vx: number; vy: number; bx: number; by: number; r: number; a: number
  phase: number; spin: number; rot: number; life: number; age: number
  /** A per-particle tone, 0.75–1. */
  tone: number
  /** Distance: 0 far … 1 near. */
  z: number
  /** A per-particle variant (shape or tint), 0, 1 or 2. */
  k: number
  /** Where this particle reads the noise: its own, so nothing moves in step with anything else. */
  seed: number
  /** Its own rate (a swing, a wingbeat, the seconds between flashes) and reach. */
  f: number; amp: number
  /** A value it is drawn back to: the drift it settles into, the heading it is turning to. */
  u: number
  /** How far it has turned over (petals, leaves). */
  turn: number
  /** Seconds into a flash or a glide; negative when there is none. */
  lit: number
  /** Seconds until its next flash or change of mind. */
  next: number
  /** Seconds until it comes on stage; it is neither moved nor drawn before. */
  wait: number
}
/** The second set: splashes, pops, dust, the meteors themselves. */
type Q = { x: number; y: number; vx: number; vy: number; r: number; a: number; age: number; life: number; rot: number; z: number; k: number; seed: number }

const BASE_COUNT: Record<string, number> = {
  snow: 144, stars: 175, fireflies: 42, petals: 56, rain: 195, bubbles: 34, embers: 68, leaves: 30, sparkles: 48,
  aurora: 3, lanterns: 22, butterflies: 8, bokeh: 34, sunbeams: 5, meteors: 84,
  mist: 14, dandelion: 36, ripples: 20, feathers: 28, clouds: 9, cranes: 10,
  custom: 34,
}
const DEFAULT_COLOR: Record<string, string> = {
  snow: '#FFFFFF', stars: '#FFF4D6', fireflies: '#E8F27A', petals: '#F6B8C8', rain: '#CFE0F8', bubbles: '#BFE8FA', embers: '#FFB068', leaves: '#E2A04E', sparkles: '#FFE7A3',
  aurora: '#62F5C8', lanterns: '#FFB04E', butterflies: '#9FC8FF', bokeh: '#FFD89C', sunbeams: '#FFF0C2', meteors: '#E2EEFF',
  mist: '#DDE9F7', dandelion: '#FAF5E8', ripples: '#CBE6F8', feathers: '#FCF8F2', clouds: '#D4E0F0', cranes: '#F5EFE6',
  custom: '#FFFFFF',
}
/** Refined adaptive palette when no custom colour is set and the theme ground is light. */
const LIGHT_DEFAULT_COLOR: Record<string, string> = {
  snow: '#7A9EC9', stars: '#C28A2A', fireflies: '#B89A22', petals: '#DE7C9A', rain: '#4E74A8', bubbles: '#4C9AC8', embers: '#DC6B2C', leaves: '#C4722C', sparkles: '#CA902C',
  aurora: '#24A886', lanterns: '#E47B28', butterflies: '#5080D8', bokeh: '#DC9A3C', sunbeams: '#D8A03C', meteors: '#5678B8',
  mist: '#7A90AC', dandelion: '#8E7858', ripples: '#4C7CA8', feathers: '#8494AA', clouds: '#788CA8', cranes: '#9C8268',
  custom: '#FFFFFF',
}
/**
 * Broad soft light is drawn on a canvas of fewer pixels than the window and left to the browser to
 * stretch (the canvas keeps its size on the page). The stretching is what makes it soft, and it costs
 * a fraction of filling the whole window every frame: an aurora at a third of the size is a ninth of the pixels.
 */
const SOFT_SCALE: Record<string, number> = { aurora: 1 / 3, sunbeams: 0.5 }
/** Kinds whose light adds up where they overlap (drawn with `lighter`). */
const GLOWING = new Set(['stars', 'fireflies', 'embers', 'sparkles', 'aurora', 'bokeh', 'sunbeams', 'meteors'])
const TAU = Math.PI * 2

function rgbOf(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  const n = m ? parseInt(m[1], 16) : 0xffffff
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)]
}
/** The same colour turned `deg` degrees round the hue circle (HSL). */
function hueShift(c: RGB, deg: number): RGB {
  const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  let h = 0, s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    h /= 6
  }
  h = (h + deg / 360 + 1) % 1
  if (!s) return [Math.round(l * 255), Math.round(l * 255), Math.round(l * 255)]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
  return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)]
}
const WHITE: RGB = [255, 255, 255]
const rgba = (c: RGB, a: number) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`

/** A repeatable number in −1…1 for a whole number. */
function hash(n: number): number {
  n = (n + 0x6d2b79f5) | 0
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d)
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39)
  return ((n ^ (n >>> 15)) >>> 0) / 2147483648 - 1
}
/** Smooth noise along a line, −1…1: it wanders the way a sine never does, and never comes round again. */
function noise(x: number): number {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f)
  const a = hash(i)
  return a + (hash(i + 1) - a) * u
}
/** The same over a plane. */
function noise2(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const n = ix + iy * 157
  const a = hash(n), b = hash(n + 1), c = hash(n + 157), d = hash(n + 158)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}
/** The shortest turn from angle `b` to angle `a`. */
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
/** A firefly's glow, by seconds since it began: it swells over a third of a second, holds, and fades more slowly than it came. */
function flash(tau: number): number {
  if (tau < 0) return 0
  if (tau < 0.35) { const u = tau / 0.35; return u * u * (3 - 2 * u) }
  if (tau < 0.95) return 1
  return Math.exp(-(tau - 0.95) / 0.4)
}

export function startAmbient(canvas: HTMLCanvasElement, spec: AmbientSpec, opts: AmbientOptions = {}): Ambient {
  const ctx = canvas.getContext('2d')
  let current: AmbientSpec = spec
  let particles: P[] = []
  let extra: Q[] = []
  let w = 0, h = 0, ratio = 1
  let raf = 0
  let last = 0
  let nextFrame = 0
  let active = true
  let destroyed = false
  let t = 0
  /** 0–1: a new effect comes up over a moment instead of appearing all at once. */
  let appear = 0
  /** The slow part of the wind, −1…1, and how far the rain leans with it. */
  let tide = 0, slant = 0
  /** This session's own layout: where the density field sits, where things are let go from, the band of stars, the shower's radiant. */
  let field = 0
  let sources: number[] = [0.3, 0.7]
  let cracks: number[] = [0, 0, 0]
  const band = { y0: 0.3, slope: 0.2 }
  const radiant = { x: 0, y: 0 }
  const sun = { x: 0, y: 0 }
  let nextMeteor = 1
  // Parallax: where the picture should lean, and where it is.
  const lean = { tx: 0, ty: 0, x: 0, y: 0 }
  // Gentle pointer breeze wake for airborne particles (zero until pointer moves).
  const breeze = { x: -9999, y: -9999, lx: -9999, ly: -9999, vx: 0, vy: 0, active: 0 }
  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  const still = () => Boolean(opts.still || reduce?.matches)
  // Anything that is not a sensible number of frames a second means the usual 30.
  const fps = Number(opts.maxFps)
  const frameMs = 1000 / (fps >= 10 ? Math.min(60, fps) : 30)

  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  /** Roughly bell-shaped, −1…1, mostly near 0. */
  const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5
  const pick = (list: number[]) => list[Math.floor(Math.random() * list.length)]
  const kind = () => current.particles?.kind ?? ''
  const isLight = () => current.tone === 'light'
  const strength = () => Math.max(0, Math.min(1, current.intensity ?? 1))
  const windStrength = () => {
    const v = current.wind?.strength
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5
  }
  const windDirection = () => {
    const v = current.wind?.direction
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0
  }
  /** The wind at a place, px/s to the right: the tide plus gust fronts, scaled by wind strength and biased by direction. */
  const wind = (x: number, y: number) => {
    const scale = windStrength() * 2
    const dir = windDirection()
    const front = dir < 0 ? x + t * 70 : x - t * 70
    return (tide * 16 + noise2(front / 520, y / 380 + t * 0.05) * 30) * scale + dir * 40
  }
  /** Gentle swirling push from a moving pointer, stored as a decaying offset so base velocity is never lost. */
  const swirl = (p: P, dt: number, scale = 1) => {
    const decay = Math.exp(-dt * 2.4)
    p.bx *= decay
    p.by *= decay
    if (breeze.active <= 0.02) return
    const dx = p.x - breeze.x, dy = p.y - breeze.y
    const d2 = dx * dx + dy * dy
    const rad = 148
    if (d2 >= rad * rad || d2 < 1) return
    const d = Math.sqrt(d2)
    const f = Math.pow(1 - d / rad, 1.6) * breeze.active * scale * (0.45 + 0.55 * p.z)
    p.bx = Math.max(-90, Math.min(90, p.bx + Math.max(-28, Math.min(28, breeze.vx * 0.35 + (dx / d) * 18)) * f * dt * 5))
    p.by = Math.max(-70, Math.min(70, p.by + Math.max(-22, Math.min(22, breeze.vy * 0.25 + (dy / d) * 12)) * f * dt * 4))
  }
  /** A place in the window, likelier where this session's density field is high: loose drifts, not an even sprinkle. */
  function scatter(): [number, number] {
    for (let i = 0; i < 4; i++) {
      const x = rnd(0, w), y = rnd(0, h)
      if (Math.random() < 0.55 + 0.45 * noise2(x / 260 + field, y / 220 - field)) return [x, y]
    }
    return [rnd(0, w), rnd(0, h)]
  }

  /* ── Colours and cached sprites ── */

  let base: RGB = [255, 255, 255]
  let colorKey = ''
  let customSpriteRef: CanvasImageSource | null = null
  const sprites = new Map<string, HTMLCanvasElement>()
  function setColors() {
    const s = current.particles
    const palette = isLight() ? LIGHT_DEFAULT_COLOR : DEFAULT_COLOR
    const hex = s ? (s.color ?? palette[s.kind] ?? '#FFFFFF') : '#FFFFFF'
    const sp = s?.kind === 'custom' ? (s.sprite ?? null) : null
    const key = `${hex}|${isLight() ? 'L' : 'D'}`
    if (key === colorKey && sp === customSpriteRef) return
    colorKey = key
    customSpriteRef = sp
    base = rgbOf(hex)
    sprites.clear()
    ramps.clear()
  }
  /** A soft round glow in colour `c`: a near-white core fading out through the colour. */
  function glow(c: RGB, core = 0.55): HTMLCanvasElement | null {
    const key = `g${c.join(',')}|${core}`
    let s = sprites.get(key)
    if (s) return s
    if (typeof document === 'undefined') return null
    s = document.createElement('canvas')
    s.width = s.height = 64
    const g = s.getContext('2d')
    if (!g) return null
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    gr.addColorStop(0, rgba(mixRgb(c, WHITE, core), 1))
    gr.addColorStop(0.18, rgba(c, 0.85))
    gr.addColorStop(0.45, rgba(c, 0.32))
    gr.addColorStop(1, rgba(c, 0))
    g.fillStyle = gr
    g.fillRect(0, 0, 64, 64)
    sprites.set(key, s)
    return s
  }
  /** A defocused optical lens bokeh disc: warm luminous center with a crisp chromatic rim ring. */
  function disc(c: RGB): HTMLCanvasElement | null {
    const key = `d${c.join(',')}`
    let s = sprites.get(key)
    if (s) return s
    if (typeof document === 'undefined') return null
    s = document.createElement('canvas')
    s.width = s.height = 96
    const g = s.getContext('2d')
    if (!g) return null
    const rim = mixRgb(c, WHITE, 0.42)
    const gr = g.createRadialGradient(48, 48, 0, 48, 48, 46)
    gr.addColorStop(0, rgba(mixRgb(c, WHITE, 0.25), 0.34))
    gr.addColorStop(0.55, rgba(c, 0.28))
    gr.addColorStop(0.8, rgba(rim, 0.62))
    gr.addColorStop(0.9, rgba(rim, 0.26))
    gr.addColorStop(1, rgba(c, 0))
    g.fillStyle = gr
    g.fillRect(0, 0, 96, 96)
    sprites.set(key, s)
    return s
  }
  /** A cinema-lens hexagonal aperture bokeh with soft luminous interior and crisp bright rim. */
  function hexBokeh(c: RGB): HTMLCanvasElement | null {
    const key = `hb${c.join(',')}`
    let s = sprites.get(key)
    if (s) return s
    if (typeof document === 'undefined') return null
    s = document.createElement('canvas')
    s.width = s.height = 96
    const g = s.getContext('2d')
    if (!g) return null
    g.translate(48, 48)
    g.filter = 'blur(1.4px)'
    const poly = (rad: number) => {
      g.beginPath()
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6 - Math.PI / 6
        const px = Math.cos(a) * rad, py = Math.sin(a) * rad
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py)
      }
      g.closePath()
    }
    const gr = g.createRadialGradient(-4, -4, 0, 0, 0, 40)
    gr.addColorStop(0, rgba(mixRgb(c, WHITE, 0.35), 0.38))
    gr.addColorStop(0.68, rgba(c, 0.24))
    gr.addColorStop(1, rgba(mixRgb(c, WHITE, 0.55), 0.55))
    poly(38); g.fillStyle = gr; g.fill()
    poly(37); g.strokeStyle = rgba(mixRgb(c, WHITE, 0.6), 0.58); g.lineWidth = 2.2; g.stroke()
    sprites.set(key, s)
    return s
  }
  /** A delicate 6-pointed crystalline snowflake sprite for midground depth flakes. */
  function snowCrystal(c: RGB): HTMLCanvasElement | null {
    const key = `sc${c.join(',')}`
    let s = sprites.get(key)
    if (s) return s
    if (typeof document === 'undefined') return null
    s = document.createElement('canvas')
    s.width = s.height = 64
    const g = s.getContext('2d')
    if (!g) return null
    g.translate(32, 32)
    const bright = mixRgb(c, WHITE, 0.5)
    const halo = g.createRadialGradient(0, 0, 0, 0, 0, 26)
    halo.addColorStop(0, rgba(bright, 0.65)); halo.addColorStop(0.45, rgba(c, 0.22)); halo.addColorStop(1, rgba(c, 0))
    g.fillStyle = halo; g.beginPath(); g.arc(0, 0, 26, 0, TAU); g.fill()
    g.strokeStyle = rgba(bright, 0.92); g.lineWidth = 1.7; g.lineCap = 'round'
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6, co = Math.cos(a), si = Math.sin(a)
      g.beginPath(); g.moveTo(0, 0); g.lineTo(co * 22, si * 22)
      const bx = co * 13, by = si * 13
      g.moveTo(bx, by); g.lineTo(bx + Math.cos(a + 0.62) * 6.5, by + Math.sin(a + 0.62) * 6.5)
      g.moveTo(bx, by); g.lineTo(bx + Math.cos(a - 0.62) * 6.5, by + Math.sin(a - 0.62) * 6.5)
      g.stroke()
    }
    sprites.set(key, s)
    return s
  }
  /** An iridescent thin-film soap bubble sprite with prism interference crescents and curved glass specular glint. */
  function bubbleSprite(c: RGB): HTMLCanvasElement | null {
    const key = `bu${c.join(',')}`
    let s = sprites.get(key)
    if (s) return s
    if (typeof document === 'undefined') return null
    s = document.createElement('canvas')
    s.width = s.height = 96
    const g = s.getContext('2d')
    if (!g) return null
    const R = 42, cx = 48, cy = 48
    const prismA = hueShift(mixRgb(c, WHITE, 0.22), 58)
    const prismB = hueShift(mixRgb(c, WHITE, 0.22), -56)
    const film = g.createRadialGradient(cx, cy, R * 0.15, cx, cy, R)
    film.addColorStop(0, rgba(c, 0.02))
    film.addColorStop(0.66, rgba(c, 0.08))
    film.addColorStop(0.88, rgba(mixRgb(c, WHITE, 0.35), 0.36))
    film.addColorStop(0.97, rgba(mixRgb(c, WHITE, 0.65), 0.72))
    film.addColorStop(1, rgba(c, 0))
    g.fillStyle = film; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill()
    // Thin-film rainbow interference crescent arcs along opposite inner rims.
    g.lineWidth = 4.2; g.lineCap = 'round'
    const arcA = g.createLinearGradient(cx - R, cy - R, cx + R * 0.4, cy)
    arcA.addColorStop(0, rgba(prismA, 0)); arcA.addColorStop(0.5, rgba(prismA, 0.72)); arcA.addColorStop(1, rgba(prismA, 0))
    g.strokeStyle = arcA; g.beginPath(); g.arc(cx, cy, R * 0.86, Math.PI * 0.88, Math.PI * 1.62); g.stroke()
    const arcB = g.createLinearGradient(cx - R * 0.2, cy, cx + R, cy + R)
    arcB.addColorStop(0, rgba(prismB, 0)); arcB.addColorStop(0.5, rgba(prismB, 0.68)); arcB.addColorStop(1, rgba(prismB, 0))
    g.strokeStyle = arcB; g.beginPath(); g.arc(cx, cy, R * 0.86, -Math.PI * 0.08, Math.PI * 0.62); g.stroke()
    // Crisp luminous outer rim + curved window specular highlight + bottom bounce bead.
    const rim = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R)
    rim.addColorStop(0, rgba(mixRgb(prismA, WHITE, 0.45), 0.88)); rim.addColorStop(0.5, rgba(mixRgb(c, WHITE, 0.35), 0.65)); rim.addColorStop(1, rgba(mixRgb(prismB, WHITE, 0.45), 0.88))
    g.strokeStyle = rim; g.lineWidth = 1.6; g.beginPath(); g.arc(cx, cy, R - 1, 0, TAU); g.stroke()
    g.fillStyle = rgba(WHITE, 0.88)
    g.beginPath(); g.ellipse(cx - R * 0.36, cy - R * 0.38, R * 0.24, R * 0.11, -0.72, 0, TAU); g.fill()
    g.fillStyle = rgba(WHITE, 0.65)
    g.beginPath(); g.arc(cx - R * 0.56, cy - R * 0.16, R * 0.055, 0, TAU); g.fill()
    g.fillStyle = rgba(WHITE, 0.38)
    g.beginPath(); g.ellipse(cx + R * 0.38, cy + R * 0.42, R * 0.14, R * 0.065, -0.72, 0, TAU); g.fill()
    sprites.set(key, s)
    return s
  }
  /**
   * Sunbeams are drawn into a buffer smaller still and laid over the canvas scaled up:
   * the scaling softens every edge the way haze does.
   */
  let haze: HTMLCanvasElement | null = null
  /** The aurora's light, added up per canvas pixel (premultiplied red, green, blue and alpha, 0–1), the image it is put on the canvas as, and the rows lit last frame. */
  let auroraSum: Float32Array | null = null
  let auroraImg: ImageData | null = null
  let auroraRows: [number, number] = [0, -1]
  const RAMP = 96
  const ramps = new Map<string, Float32Array>()
  /** A multi-spectral Nordic curtain ramp from violet-tinted crown (0) through radiant aqua mid-band down to a vivid luminous hem (1). */
  function ramp(lower: RGB, crown: RGB): Float32Array {
    const key = `${lower.join(',')}|${crown.join(',')}`
    let r = ramps.get(key)
    if (r) return r
    const mid = mixRgb(lower, crown, 0.28)
    const rim = mixRgb(lower, WHITE, 0.46)
    const stops: Array<[number, RGB, number]> = [[0, crown, 0], [0.22, crown, 0.28], [0.54, mid, 0.58], [0.8, lower, 0.96], [0.9, rim, 1], [1, lower, 0]]
    r = new Float32Array(RAMP * 4)
    for (let i = 0; i < RAMP; i++) {
      const v = (i + 0.5) / RAMP
      let n = 1
      while (n < stops.length - 1 && stops[n][0] < v) n++
      const [v0, c0, a0] = stops[n - 1], [v1, c1, a1] = stops[n]
      const f = (v - v0) / (v1 - v0), al = a0 + (a1 - a0) * f
      for (let j = 0; j < 3; j++) r[i * 4 + j] = ((c0[j] + (c1[j] - c0[j]) * f) / 255) * al
      r[i * 4 + 3] = al
    }
    ramps.set(key, r)
    return r
  }
  function hazeCtx(scale: number): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null
    const hw = Math.max(1, Math.ceil(w * scale)), hh = Math.max(1, Math.ceil(h * scale))
    if (!haze) haze = document.createElement('canvas')
    if (haze.width !== hw || haze.height !== hh) { haze.width = hw; haze.height = hh }
    const g = haze.getContext('2d')
    if (!g) return null
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, hw, hh)
    g.setTransform(scale, 0, 0, scale, 0, 0)
    g.globalCompositeOperation = 'lighter'
    return g
  }
  function layHaze() {
    if (!ctx || !haze) return
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.globalAlpha = 1
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(haze, 0, 0, w, h)
  }
  function blit(img: HTMLCanvasElement | null, x: number, y: number, r: number, a: number) {
    if (!img || !ctx || a <= 0.003 || r <= 0) return
    ctx.globalAlpha = Math.min(1, a)
    ctx.drawImage(img, x - r, y - r, r * 2, r * 2)
  }
  /**
   * Petals, leaves and wings are painted once into a padded sprite — soft-edged, shaded, and for
   * the nearest and farthest a little out of focus — then stamped at any size, angle and flip.
   * Cheaper than building a gradient per particle per frame, and it is what keeps them from
   * looking like flat cut-outs.
   */
  const UNIT = 32, PAD = 48
  const BLUR = [0, 1.1, 3.2]
  const focus = (z: number) => (z > 0.86 ? 2 : z < 0.18 ? 1 : 0)
  function shape(key: string, blur: number, paint: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement | null {
    const id = `s${key}|${blur}`
    let sp = sprites.get(id)
    if (sp) return sp
    if (typeof document === 'undefined') return null
    sp = document.createElement('canvas')
    sp.width = sp.height = PAD * 2
    const g = sp.getContext('2d')
    if (!g) return null
    g.translate(PAD, PAD)
    if (blur > 0) g.filter = `blur(${blur}px)`
    paint(g)
    sprites.set(id, sp)
    return sp
  }
  /** Draw sprite `img` centred at (x, y), `r` the particle's radius, turned by `rot` and squashed by (sx, sy). */
  function stamp(img: HTMLCanvasElement | null, x: number, y: number, r: number, rot: number, sx: number, sy: number, a: number) {
    if (!img || !ctx || a <= 0.003 || r <= 0) return
    const co = Math.cos(rot), si = Math.sin(rot), kx = (sx * r) / UNIT, ky = (sy * r) / UNIT
    ctx.globalAlpha = Math.min(1, a)
    ctx.setTransform(ratio * co * kx, ratio * si * kx, -ratio * si * ky, ratio * co * ky, ratio * x, ratio * y)
    ctx.drawImage(img, -PAD, -PAD)
  }
  const plain = () => ctx?.setTransform(ratio, 0, 0, ratio, 0, 0)

  /* ── Where particles start ── */

  /** The next crackle of fire `i`, as seconds from now: embers leave together, a handful at a time. */
  function crackle(i: number): number {
    if (cracks[i] <= t) cracks[i] = t + rnd(0.5, 2.4)
    return Math.max(0, cracks[i] - t) + rnd(0, 0.22)
  }

  function spawn(anywhere: boolean): P {
    const k = kind()
    const s = current.particles!
    const size = 0.5 + s.size * 1.2
    const speed = 0.25 + s.speed * 1.5
    const z = Math.pow(Math.random(), 1.6) // most far away, a few close
    const near = 0.45 + 0.75 * z
    const p: P = {
      x: rnd(0, w), y: anywhere ? rnd(0, h) : -12, vx: 0, vy: 0, bx: 0, by: 0, r: 1, a: 1, phase: rnd(0, TAU), spin: rnd(-1, 1), rot: rnd(0, TAU), life: 0, age: 0,
      tone: rnd(0.75, 1), z, k: Math.floor(Math.random() * 3), seed: rnd(0, 997), f: 1, amp: 0, u: 0, turn: rnd(0, TAU), lit: -1, next: 0, wait: 0,
    }
    switch (k) {
      case 'snow':
        p.r = rnd(0.8, 1.9) * size * near * (z > 0.84 ? 2.4 : 1); p.vy = rnd(24, 42) * speed * near; p.a = 0.3 + 0.7 * z
        // Light flakes wander more than heavy ones, each at its own unhurried rate.
        p.f = rnd(0.1, 0.36); p.amp = rnd(8, 22) * (1.2 - 0.5 * z)
        if (anywhere) [p.x, p.y] = scatter(); else p.x = rnd(-w * 0.12, w * 1.12)
        break
      case 'stars':
      case 'meteors': {
        // Many faint, few bright; nearly half of a starry sky lies along one band.
        const m = Math.pow(Math.random(), 2.6)
        p.r = (0.32 + 1.25 * m) * (k === 'stars' ? size : 0.85) * (0.7 + 0.5 * z); p.a = (0.28 + 0.72 * m) * (k === 'stars' ? 1 : 0.8); p.f = rnd(0.6, 1.6)
        if (k === 'stars' && Math.random() < 0.45) { const along = rnd(-0.1, 1.1); p.x = w * along; p.y = h * (band.y0 + band.slope * along + bell() * 0.14) }
        else p.y = rnd(0, h * 0.94)
        break
      }
      case 'fireflies':
        p.r = rnd(1.2, 2.2) * size * near; p.vx = rnd(16, 34)
        p.f = rnd(1.3, 3.4); p.next = rnd(0, p.f)
        p.y = anywhere ? rnd(h * 0.3, h * 0.98) : rnd(h * 0.5, h)
        if (anywhere && Math.random() < 0.4) p.lit = rnd(0, 1.4)
        break
      case 'petals':
      case 'leaves': {
        const leaf = k === 'leaves'
        p.r = (leaf ? rnd(7, 11) : rnd(5, 8)) * size * near
        p.vy = (leaf ? rnd(24, 42) : rnd(20, 36)) * speed * near
        p.u = (leaf ? rnd(6, 20) : rnd(8, 24)) * speed * near
        // Most rock from side to side on their own period; some tumble over and over instead.
        p.f = leaf ? rnd(1.1, 2.1) : rnd(1.4, 2.7); p.amp = (leaf ? rnd(20, 52) : rnd(12, 34)) * near
        p.life = Math.random() < (leaf ? 0.35 : 0.2) ? 1 : 0
        p.spin = rnd(1.6, 3.8) * (Math.random() < 0.5 ? -1 : 1)
        p.a = leaf ? 0.6 + 0.4 * z : 0.55 + 0.45 * z
        if (anywhere) [p.x, p.y] = scatter()
        else {
          // From a bough above the window, or already in the air upwind; closer together when a gust is passing.
          if (Math.random() < 0.28) { p.x = windDirection() < 0 ? w + 24 : -24; p.y = rnd(-10, h * 0.6) }
          else { p.x = w * (pick(sources) + bell() * 0.2); p.y = -16 }
          p.wait = Math.abs(wind(w * 0.3, 0)) > 14 ? rnd(0, 0.9) : rnd(0.3, 4.5)
        }
        break
      }
      case 'rain':
        // `amp`: how long the eye smears a drop, in seconds — its streak is that much of its fall.
        p.vy = rnd(520, 820) * speed * near; p.amp = rnd(0.022, 0.036) * (0.7 + 0.6 * s.size); p.a = 0.3 + 0.6 * z
        p.x = rnd(-w * 0.2, w * 1.1)
        break
      case 'bubbles': {
        const m = Math.pow(Math.random(), 1.7) // more small ones
        p.r = (3.5 + 9 * m) * size * near; p.vy = -(11 + 15 * Math.sqrt(m + 0.1)) * speed * near
        p.f = rnd(1.5, 2.8) / Math.sqrt(0.5 + m); p.amp = rnd(3, 9) * (0.6 + m); p.life = rnd(5, 17)
        if (anywhere) { [p.x, p.y] = scatter(); p.age = rnd(0, p.life * 0.6) }
        else { p.x = w * (pick(sources) + bell() * 0.12); p.y = h + 16; p.wait = rnd(0, 2.5) }
        break
      }
      case 'embers': {
        p.r = rnd(1, 2.4) * size * near; p.life = rnd(3.5, 9)
        const i = Math.floor(Math.random() * sources.length)
        if (anywhere) { p.x = w * (sources[i] + bell() * 0.34); p.y = rnd(h * 0.15, h); p.age = rnd(0, p.life * 0.8); p.vx = rnd(-10, 10); p.vy = -rnd(24, 60) * speed }
        else { p.x = w * (sources[i] + bell() * 0.16); p.y = h + 4; p.vx = rnd(-30, 30); p.vy = -rnd(80, 180) * speed; p.wait = crackle(i) }
        break
      }
      case 'sparkles':
        p.r = rnd(2.5, 6) * size * near; p.life = rnd(0.55, 1.4) / (0.6 + 0.8 * s.speed)
        ;[p.x, p.y] = scatter()
        if (anywhere && Math.random() < 0.35) p.age = rnd(0, p.life)
        else p.wait = rnd(0.1, 2)
        break
      case 'lanterns':
        p.z = Math.random(); p.r = rnd(10, 16) * size * (0.5 + p.z); p.vy = -rnd(9, 16) * speed * (0.5 + 0.6 * p.z); p.u = rnd(-3, 3)
        p.f = rnd(0.25, 0.6); p.a = 0.45 + 0.55 * p.z
        if (anywhere) { [p.x, p.y] = scatter(); p.y = h * 0.12 + p.y * 0.88 }
        else { p.x = w * (pick(sources) + bell() * 0.14); p.y = h + 34; p.wait = rnd(0, 6) }
        break
      case 'butterflies':
        p.r = rnd(12, 18) * size * (0.6 + 0.7 * z); p.vx = rnd(52, 92) * (0.45 + 1.1 * s.speed) * (0.6 + 0.5 * z)
        p.f = rnd(3.6, 5.2); p.u = p.rot; p.next = rnd(0.2, 1.2); p.phase = Math.random(); p.a = 0.7 + 0.3 * z
        p.y = rnd(h * 0.15, h * 0.9); p.x = anywhere ? rnd(0, w) : (Math.random() < 0.5 ? -24 : w + 24)
        break
      case 'bokeh':
        // Jewel-like balanced cinema-lens orbs instead of oversized smudges.
        p.r = rnd(8, 24) * size * (0.55 + 0.72 * z); p.a = 0.35 + 0.65 * Math.pow(Math.random(), 1.6); p.life = rnd(9, 22); p.age = anywhere ? rnd(1.5, p.life - 1.5) : 0
        ;[p.x, p.y] = scatter()
        break
      case 'mist': {
        // Layered translucent valley mist ribbons drifting low across the water & lower scene (scales gracefully with viewport).
        p.z = Math.random()
        const span = Math.max(46, Math.min(210, w * 0.22))
        p.r = rnd(0.65, 1.15) * span * size * (0.65 + 0.55 * p.z)
        p.u = rnd(8, 19) * speed * (0.55 + 0.65 * p.z)
        p.a = 0.28 + 0.36 * p.z
        p.life = rnd(18, 34); p.age = anywhere ? rnd(3, p.life - 3) : 0
        p.y = rnd(h * 0.54, h * 0.94)
        p.x = anywhere ? rnd(-p.r * 0.35, w + p.r * 0.35) : (windDirection() < 0 ? w + p.r * 1.4 : -p.r * 1.4)
        break
      }
      case 'dandelion': {
        // Light seeded pappus tufts carried across on the breeze, lifting on gusts.
        p.r = rnd(8, 13.5) * size * near
        p.vy = rnd(3, 11) * speed * near
        p.u = rnd(14, 30) * speed * near
        p.f = rnd(0.35, 0.85); p.amp = rnd(8, 22) * near
        p.a = 0.62 + 0.38 * z
        if (anywhere) [p.x, p.y] = scatter()
        else {
          if (Math.random() < 0.68) { p.x = windDirection() < 0 ? w + 24 : -24; p.y = rnd(h * 0.08, h * 0.92) }
          else { p.x = rnd(0, w); p.y = -20 }
          p.wait = rnd(0, 1.4)
        }
        break
      }
      case 'ripples': {
        // Luminous rain-on-water concentric rings expanding and fading cleanly.
        p.r = rnd(24, 58) * size * (0.68 + 0.55 * z)
        p.life = rnd(2.2, 4.0) / (0.55 + 0.9 * s.speed)
        p.a = 0.58 + 0.42 * z
        ;[p.x, p.y] = scatter()
        p.y = h * 0.16 + p.y * 0.8
        if (anywhere) p.age = rnd(0.08 * p.life, 0.72 * p.life)
        else p.wait = rnd(0.05, 1.0)
        break
      }
      case 'feathers': {
        // Lighter than petals: wide lazy arcs, slow rocking and soft buoyancy in gusts.
        p.r = rnd(10, 15.5) * size * near
        p.vy = rnd(11, 22) * speed * near
        p.u = rnd(4, 14) * speed * near
        p.f = rnd(0.75, 1.45); p.amp = rnd(26, 64) * near
        p.life = Math.random() < 0.18 ? 1 : 0
        p.spin = rnd(0.8, 1.9) * (Math.random() < 0.5 ? -1 : 1)
        p.a = 0.62 + 0.38 * z
        if (anywhere) [p.x, p.y] = scatter()
        else {
          if (Math.random() < 0.32) { p.x = windDirection() < 0 ? w + 30 : -30; p.y = rnd(-10, h * 0.55) }
          else { p.x = w * (pick(sources) + bell() * 0.24); p.y = -24 }
          p.wait = rnd(0, 2.2)
        }
        break
      }
      case 'clouds': {
        // Distinct sculptural cumulus clouds drifting gracefully across the upper sky with clear sky between them.
        p.z = Math.random()
        const span = Math.max(36, Math.min(180, w * 0.18))
        p.r = rnd(0.65, 1.15) * span * size * (0.68 + 0.48 * p.z)
        p.u = rnd(9, 20) * speed * (0.55 + 0.55 * p.z)
        p.a = 0.34 + 0.42 * p.z
        p.y = rnd(h * 0.14, h * 0.52)
        p.x = anywhere ? rnd(-p.r * 0.25, w + p.r * 0.25) : (windDirection() < 0 ? w + p.r * 1.4 : -p.r * 1.4)
        break
      }
      case 'cranes': {
        // Graceful origami paper cranes gliding in atmospheric arcs across the sky.
        const right = windDirection() < -0.2 ? false : windDirection() > 0.2 ? true : Math.random() < 0.72
        p.r = rnd(9, 14.5) * size * (0.55 + 0.65 * z)
        p.vx = rnd(34, 60) * (0.5 + 0.9 * s.speed) * (0.65 + 0.55 * z) * (right ? 1 : -1)
        p.rot = right ? rnd(-0.2, 0.14) : Math.PI + rnd(-0.14, 0.2)
        p.u = p.rot
        p.f = rnd(1.5, 2.5); p.phase = Math.random(); p.next = rnd(0.8, 2.6); p.lit = Math.random() < 0.35 ? rnd(0.6, 1.8) : 0
        p.a = 0.58 + 0.42 * z
        p.y = rnd(h * 0.12, h * 0.76)
        p.x = anywhere ? rnd(w * 0.06, w * 0.94) : (right ? -48 - rnd(0, 120) : w + 48 + rnd(0, 120))
        break
      }
      case 'custom': {
        const habit = s.habit ?? 'fall'
        if (habit === 'rise') {
          p.z = Math.random(); p.r = rnd(10, 17) * size * (0.5 + p.z); p.vy = -rnd(10, 18) * speed * (0.5 + 0.6 * p.z); p.u = rnd(-3, 3)
          p.f = rnd(0.25, 0.6); p.a = 0.55 + 0.45 * p.z
          if (anywhere) { [p.x, p.y] = scatter(); p.y = h * 0.1 + p.y * 0.9 }
          else { p.x = w * (pick(sources) + bell() * 0.16); p.y = h + 32; p.wait = rnd(0, 4) }
        } else if (habit === 'float') {
          p.r = rnd(12, 24) * size * (0.55 + 0.75 * z); p.a = 0.45 + 0.55 * z; p.life = rnd(9, 20); p.age = anywhere ? rnd(0, p.life) : 0
          p.spin = rnd(-0.22, 0.22)
          ;[p.x, p.y] = scatter()
        } else {
          // 'fall': petal-like rocking and gentle tumbling.
          p.r = rnd(9, 16) * size * near; p.vy = rnd(20, 38) * speed * near; p.u = rnd(6, 20) * speed * near
          p.f = rnd(1.2, 2.4); p.amp = rnd(14, 38) * near; p.life = Math.random() < 0.25 ? 1 : 0
          p.spin = rnd(1.2, 3.0) * (Math.random() < 0.5 ? -1 : 1); p.a = 0.6 + 0.4 * z
          if (anywhere) [p.x, p.y] = scatter()
          else {
            if (Math.random() < 0.28) { p.x = windDirection() < 0 ? w + 24 : -24; p.y = rnd(-10, h * 0.6) }
            else { p.x = w * (pick(sources) + bell() * 0.2); p.y = -20 }
            p.wait = Math.abs(wind(w * 0.3, 0)) > 14 ? rnd(0, 0.9) : rnd(0.2, 3.5)
          }
        }
        break
      }
    }
    return p
  }

  /** A meteor, flying straight away from the shower's radiant; `bright` caps how bright it may be. */
  function meteor(bright: number): Q {
    const s = current.particles!
    const px = rnd(w * 0.05, w * 0.95), py = rnd(-h * 0.05, h * 0.6)
    const dx = px - radiant.x, dy = py - radiant.y, dist = Math.hypot(dx, dy) || 1
    const m = Math.pow(Math.random(), 2.2) * bright // most are faint
    const len = Math.max(120, Math.min(620, dist * rnd(0.26, 0.52))) * (0.6 + 0.8 * s.size) // short near the radiant
    const v = rnd(520, 900) * (0.5 + s.speed)
    const k = m > 0.9 ? 2 : m > 0.55 ? 1 : 0
    // A bright one leaves a train that lingers after it has burnt out.
    return { x: px, y: py, vx: v, vy: 0, r: len, a: 0.72 + 0.28 * m, age: 0, life: len / v + (k === 2 ? rnd(1, 1.8) : k === 1 ? 0.5 : 0.22), rot: Math.atan2(dy, dx), z: 0.5 + m, k, seed: rnd(0, 99) }
  }
  /** Meteors come at random, not on a beat — and now and then two or three close together. */
  function meteorGap(mean: number): number {
    return Math.random() < 0.28 ? rnd(0.12, 0.6) : -Math.log(1 - Math.random() * 0.98) * mean
  }

  function populate() {
    particles = []
    extra = []
    const s = current.particles
    if (!s || !w || !h) return
    setColors()
    const k = s.kind
    const area = (w * h) / (1440 * 900)
    const amount = (0.15 + s.density * 0.85) * (0.35 + 0.65 * strength())
    field = rnd(0, 50)
    band.y0 = rnd(0.12, 0.5); band.slope = rnd(-0.35, 0.35)
    const right = Math.random() < 0.6
    radiant.x = w * (right ? rnd(0.8, 1.3) : rnd(-0.3, 0.2)); radiant.y = -h * rnd(0.15, 0.5)
    sources = k === 'petals' || k === 'leaves' ? [rnd(-0.05, 0.3), rnd(0.35, 0.6), rnd(0.65, 0.95)]
      : k === 'embers' ? [rnd(0.18, 0.45), rnd(0.55, 0.85)]
      : [rnd(0.1, 0.35), rnd(0.42, 0.62), rnd(0.68, 0.92)]
    cracks = sources.map(() => t + rnd(0, 1.5))
    if (k === 'aurora') {
      // Curtains of light across the upper sky; their number follows the density.
      const n = 2 + Math.round(s.density * 2)
      for (let i = 0; i < n; i++) {
        particles.push({
          x: 0, y: h * (0.3 + 0.09 * i + rnd(-0.03, 0.03)), vx: rnd(0.7, 1.2), vy: 0, bx: 0, by: 0, r: h * (0.2 + 0.2 * s.size) * rnd(0.8, 1.15) / (1 + i * 0.22), a: rnd(0.6, 1) / (1 + i * 0.3),
          phase: 0, spin: rnd(0.7, 1.3), rot: 0, life: 0, age: rnd(0, 40), tone: [0, 14, -12, 22][i % 4], z: 1 - i / n, k: i,
          seed: rnd(0, 997), f: rnd(0.8, 1.25), amp: 0, u: Math.random() < 0.5 ? -1 : 1, turn: 0, lit: -1, next: 0, wait: 0,
        })
      }
      return
    }
    if (k === 'sunbeams') {
      // Every shaft comes from the one sun, above the window to one side, and they fan out from it.
      const dir = Math.random() < 0.5 ? 1 : -1
      sun.x = w * (dir > 0 ? rnd(-0.25, 0.15) : rnd(0.85, 1.25)); sun.y = -h * rnd(0.9, 1.3)
      const n = 3 + Math.round(s.density * 2)
      const toward = Math.atan2(h * 0.75 - sun.y, w * 0.5 - sun.x)
      for (let i = 0; i < n; i++) {
        const at = toward + ((i + rnd(0.2, 0.8)) / n - 0.5) * 0.5
        particles.push({
          x: 0, y: 0, vx: 0, vy: 0, bx: 0, by: 0, r: rnd(0.012, 0.03) * (0.7 + 0.6 * s.size), a: rnd(0.45, 1),
          phase: 0, spin: rnd(0.5, 1.2), rot: at, life: 0, age: rnd(0, 40), tone: rnd(0.75, 1), z: rnd(0, 1), k: i,
          seed: rnd(0, 997), f: 1, amp: 0, u: 0, turn: 0, lit: -1, next: 0, wait: 0,
        })
      }
      const motes = Math.round((30 + 70 * s.density) * Math.min(1.5, Math.max(0.4, area)))
      for (let i = 0; i < motes; i++) {
        const z = Math.random()
        extra.push({ x: rnd(0, w), y: rnd(0, h), vx: 0, vy: 0, r: rnd(0.5, 1.6) * (0.5 + 0.8 * z) * (0.6 + 0.8 * s.size), a: rnd(0.3, 1), age: 0, life: 0, rot: 0, z, k: 0, seed: rnd(0, 997) })
      }
      return
    }
    const n = Math.round((BASE_COUNT[k] ?? 60) * amount * Math.min(1.6, Math.max(0.35, area)))
    for (let i = 0; i < Math.min(n, 180); i++) particles.push(spawn(true))
    if (k === 'rain') {
      // Seed a few initial water splashes along the lower rim so even the opening frame feels alive.
      const splashCount = Math.min(8, Math.max(3, Math.round(6 * amount)))
      for (let i = 0; i < splashCount; i++) {
        const z = rnd(0.55, 1), gx = rnd(w * 0.08, w * 0.92), gy = h - rnd(4, 34) * (1 - z * 0.45)
        extra.push({ x: gx, y: gy, vx: 0, vy: 0, r: rnd(4, 8) * (0.6 + z), a: 0.55 + 0.4 * z, age: rnd(0.04, 0.2), life: 0.38, rot: 0, z, k: 0, seed: 0 })
      }
    }
    if (k === 'meteors') {
      nextMeteor = 0.55
      // Always start with one vivid shooting star already crossing the sky (works both live and in still frames).
      for (let i = 0; i < 24; i++) {
        const m = meteor(1)
        const hx = m.x + Math.cos(m.rot) * m.r * 0.62, hy = m.y + Math.sin(m.rot) * m.r * 0.62
        if (i < 23 && (hx < w * 0.16 || hx > w * 0.84 || hy < h * 0.08 || hy > h * 0.64)) continue
        m.a = Math.max(m.a, 0.94); m.z = Math.max(m.z, 1.25); m.k = Math.max(m.k, 1)
        m.age = (m.r / m.vx) * (still() ? 0.68 : 0.35)
        extra.push(m)
        break
      }
    }
    if (k === 'stars') nextMeteor = rnd(6, 18)
  }

  /** How many canvas pixels a window pixel gets: the screen's own ratio (capped), or less for the soft kinds. */
  function fit() {
    ratio = SOFT_SCALE[kind()] ?? Math.min(opts.maxRatio ?? 1.5, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1)
    const bw = Math.max(1, Math.round(w * ratio)), bh = Math.max(1, Math.round(h * ratio))
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; auroraSum = null }
  }

  function resize() {
    const cw = opts.logicalSize?.w ?? canvas.clientWidth
    const ch = opts.logicalSize?.h ?? canvas.clientHeight
    const nw = Math.max(1, Math.round(cw)), nh = Math.max(1, Math.round(ch))
    const changed = nw !== w || nh !== h
    w = nw; h = nh
    fit()
    if (changed) populate()
    draw()
  }

  /* ── Motion ── */

  function step(dt: number) {
    const s = current.particles
    if (!s) return
    const k = s.kind
    const sp = 0.25 + s.speed * 1.5
    /** How much of the way to go this frame, for something easing toward a value at `rate` a second. */
    const ease = (rate: number) => Math.min(1, dt * rate)
    tide = noise(t * 0.05 + 3.1) * 0.7 + noise(t * 0.013 + 9.7) * 0.5
    const wScale = windStrength() * 2
    const wDir = windDirection()
    slant = (0.06 + tide * 0.1) * wScale + wDir * 0.18
    appear = Math.min(1, appear + dt / 0.9)
    if (breeze.active > 0) {
      const decay = Math.exp(-dt * 4.2)
      breeze.vx *= decay; breeze.vy *= decay; breeze.active *= decay
      if (breeze.active < 0.01) breeze.active = 0
    }
    // What a slowly moving camera would do to lights far behind the glass.
    const camX = noise(t * 0.05 + 2.3) * 6, camY = noise(t * 0.04 + 8.1) * 3.5
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]
      if (p.wait > 0) { p.wait -= dt; continue }
      let out = false
      if (k !== 'aurora' && k !== 'sunbeams') p.age += dt
      switch (k) {
        case 'snow': {
          // The flake takes a moment to follow the air it is in; its own wander never repeats.
          const air = wind(p.x, p.y) * (0.5 + 0.8 * p.z) + noise(t * p.f + p.seed) * p.amp + noise(t * p.f * 2.7 + p.seed * 1.7) * p.amp * 0.4
          p.vx += (air - p.vx) * ease(1.8)
          swirl(p, dt, 1.1)
          p.x += (p.vx + p.bx) * dt
          p.y += (p.vy * (1 + 0.22 * noise(t * 0.3 + p.seed * 3.3)) + p.by) * dt
          out = p.y > h + 24 || p.y < -48 || p.x < -w * 0.2 || p.x > w * 1.2
          break
        }
        case 'fireflies': {
          p.rot += (noise(t * 0.35 + p.seed) * 1.5 + noise(t * 1.1 + p.seed * 2.3) * 0.8) * dt
          // It surges and all but hovers by turns.
          let v = p.vx * (0.5 + 0.9 * s.speed) * (0.35 + 0.65 * (0.5 + 0.5 * noise(t * 0.22 + p.seed * 5.1)))
          let dip = 0
          if (p.lit >= 0) {
            // Lit, it speeds up and traces a shallow dip and rise.
            p.lit += dt
            v *= 1.4; dip = Math.sin(Math.min(1, p.lit / 1.6) * TAU) * 9
            if (p.lit > (p.k === 2 ? 3.1 : 2.3)) { p.lit = -1; p.next = p.f * rnd(0.75, 1.3) }
          } else {
            p.next -= dt
            if (p.next <= 0) {
              p.lit = 0
              // Neighbours about to flash are hurried along, so the flashing ripples through the group.
              for (const o of particles) if (o !== p && o.lit < 0 && o.next < o.f * 0.5 && Math.abs(o.x - p.x) < 240 && Math.abs(o.y - p.y) < 180) o.next *= 0.5
            }
          }
          p.x += Math.cos(p.rot) * v * dt; p.y += (Math.sin(p.rot) * v * 0.6 + dip) * dt
          // Straying out of the lower part of the window, it turns back — a turn, not a bounce.
          if (p.x < 40 || p.x > w - 40 || p.y < h * 0.2 || p.y > h - 10) p.rot += angDiff(Math.atan2(h * 0.62 - p.y, w * 0.5 - p.x), p.rot) * ease(1.6)
          break
        }
        case 'petals':
        case 'leaves': {
          const air = wind(p.x, p.y) * (0.7 + 0.7 * p.z)
          const driftU = p.u * (wDir < 0 ? -1 : 1) * (wScale === 0 ? 0.25 : 1)
          p.vx += (driftU + air - p.vx) * ease(2.2)
          swirl(p, dt, 1.25)
          const held = 1 - 0.3 * Math.max(0, Math.min(1, Math.abs(air) / 36)) // a gust holds it up for a moment
          if (p.life === 1) {
            // Tumbling: over and over, sliding off downwind and falling faster.
            p.turn += p.spin * dt; p.rot += p.spin * 0.35 * dt
            p.x += (p.vx * 1.3 + p.bx + Math.sin(p.turn) * 10) * dt
            p.y += (p.vy * 1.25 * held + p.by) * dt
          } else {
            // Rocking: side to side on its own uneven period — slowest at each end of the swing, swooping through the middle.
            p.phase += p.f * (0.75 + 0.5 * (0.5 + 0.5 * noise(t * 0.23 + p.seed))) * dt
            p.x += (p.vx + p.bx + p.amp * p.f * Math.cos(p.phase)) * dt
            p.y += (p.vy * (1 - 0.8 * Math.sin(2 * p.phase)) * held + p.by) * dt
          }
          out = p.y > h + 24 || p.y < -48 || p.x > w + 80 || p.x < -90
          break
        }
        case 'rain':
          // Every drop leans with the same wind, a little more where a sheet of it is passing.
          p.vx = p.vy * (slant + 0.05 * noise2((p.x - t * 160) / 420, 0.5)) * (0.8 + 0.4 * p.z)
          p.y += p.vy * dt; p.x += p.vx * dt
          if (p.y > h + 4) {
            out = true
            if (p.z > 0.48 && extra.length < 48 && Math.random() < 0.78) {
              const gx = p.x, gy = h - rnd(3, 42) * (1 - p.z * 0.5)
              extra.push({ x: gx, y: gy, vx: 0, vy: 0, r: rnd(4, 8.5) * (0.65 + p.z), a: Math.min(1, p.a * 1.25), age: 0, life: 0.38, rot: 0, z: p.z, k: 0, seed: 0 })
              // Droplets thrown up from where it landed.
              for (let j = 0; j < 2; j++) extra.push({ x: gx, y: gy, vx: rnd(-50, 50), vy: -rnd(56, 120), r: rnd(0.6, 1.2) * (0.65 + p.z), a: Math.min(1, p.a * 1.2), age: 0, life: rnd(0.24, 0.36), rot: 0, z: p.z, k: 1, seed: 0 })
            }
          }
          break
        case 'bubbles':
          p.phase += p.f * (0.8 + 0.4 * noise(t * 0.4 + p.seed)) * dt
          p.vx += (wind(p.x, p.y) * 0.3 - p.vx) * ease(1.2)
          swirl(p, dt, 0.9)
          p.x += (p.vx + p.bx + p.amp * p.f * Math.cos(p.phase)) * dt; p.y += (p.vy + p.by) * dt
          if (p.age > p.life && p.y > 0 && p.y < h) {
            // It bursts: a ring that opens and is gone.
            out = true
            if (extra.length < 14) extra.push({ x: p.x, y: p.y, vx: 0, vy: 0, r: p.r, a: 1, age: 0, life: 0.28, rot: 0, z: p.z, k: 0, seed: 0 })
          }
          if (p.y < -40 || p.y > h + 40) out = true
          break
        case 'embers': {
          // Thrown up fast, then slowed by the air and carried in its eddies.
          const ux = noise2(p.x / 140 + 3.7, p.y / 160 - t * 0.35) * 34 + wind(p.x, p.y) * 0.35
          const uy = -(30 + 40 * p.z) * sp + noise2(p.x / 150 - 7.1, p.y / 170 - t * 0.3) * 22
          p.vx += (ux - p.vx) * ease(1.4); p.vy += (uy - p.vy) * ease(1.1)
          swirl(p, dt, 1.15)
          p.x += (p.vx + p.bx) * dt; p.y += (p.vy + p.by) * dt
          out = p.age > p.life || p.y < -30 || p.y > h + 48
          break
        }
        case 'sparkles':
          out = p.age > p.life
          break
        case 'lanterns':
          p.vx += (p.u + wind(p.x, p.y) * (0.2 + 0.3 * p.z) - p.vx) * ease(0.6)
          p.x += p.vx * dt; p.y += p.vy * (1 + 0.15 * noise(t * 0.2 + p.seed)) * dt
          out = p.y < -50
          break
        case 'butterflies': {
          // It flies in short legs, changing its mind at the end of each; near the edge it makes for the middle.
          p.next -= dt
          if (p.next <= 0) {
            const stray = p.x < 60 || p.x > w - 60 || p.y < h * 0.1 || p.y > h * 0.92
            p.u = stray ? Math.atan2(h * rnd(0.3, 0.7) - p.y, w * rnd(0.25, 0.75) - p.x) : p.rot + rnd(-1.3, 1.3)
            p.next = rnd(0.45, 1.7)
            p.lit = Math.random() < 0.2 ? rnd(0.3, 0.8) : 0 // now and then a glide on open wings
          }
          p.rot += angDiff(p.u, p.rot) * ease(4)
          const gliding = p.lit > 0
          if (gliding) p.lit -= dt; else p.phase = (p.phase + p.f * dt) % 1
          const v = p.vx * (gliding ? 1.2 : 0.75 + 0.35 * noise(t * 0.9 + p.seed))
          // Each downstroke throws the body up; between strokes it sinks.
          const lift = gliding ? 12 : p.phase < 0.4 ? -36 : 24
          p.x += Math.cos(p.rot) * v * dt
          p.y += (Math.sin(p.rot) * v * 0.6 + lift) * dt
          break
        }
        case 'bokeh':
          p.x += (camX * (0.4 + p.z) + noise(t * 0.1 + p.seed) * 2) * sp * dt
          p.y += (camY * (0.4 + p.z) + noise(t * 0.1 + p.seed * 2.1) * 1.5) * sp * dt
          out = p.age > p.life
          break
        case 'aurora':
          p.age += dt * p.vx * (0.25 + s.speed)
          break
        case 'sunbeams':
          p.age += dt * (0.25 + s.speed)
          break
        case 'mist': {
          const dir = wDir < 0 ? -1 : 1
          const targetVx = p.u * dir + wind(p.x, p.y) * (0.25 + 0.3 * p.z)
          p.vx += (targetVx - p.vx) * ease(0.5)
          p.x += p.vx * dt
          p.y += noise(t * 0.12 + p.seed) * 4 * dt
          out = p.age > p.life || p.x > w + p.r * 1.9 || p.x < -p.r * 1.9
          break
        }
        case 'dandelion': {
          const air = wind(p.x, p.y) * (0.85 + 0.65 * p.z)
          const dir = wDir < 0 ? -1 : 1
          const targetVx = p.u * dir * (wScale === 0 ? 0.35 : 0.85) + air
          p.vx += (targetVx - p.vx) * ease(2.0)
          swirl(p, dt, 1.35)
          // Updrafts lift the tuft gently; calm air lets it drift slowly down.
          const lift = noise2(p.x / 220 + p.seed * 0.1, p.y / 220 + t * 0.24) * 18 - Math.abs(air) * 0.14
          p.vy += ((4 + 6 * p.z) * sp + lift - p.vy) * ease(1.3)
          p.x += (p.vx + p.bx) * dt
          p.y += (p.vy + p.by) * dt
          p.rot += (Math.max(-0.55, Math.min(0.55, p.vx * 0.008)) - p.rot) * ease(2.4)
          out = p.y > h + 36 || p.y < -48 || p.x > w + 70 || p.x < -70
          break
        }
        case 'ripples':
          out = p.age > p.life
          break
        case 'feathers': {
          const air = wind(p.x, p.y) * (0.8 + 0.7 * p.z)
          const driftU = p.u * (wDir < 0 ? -1 : 1) * (wScale === 0 ? 0.2 : 0.9)
          p.vx += (driftU + air - p.vx) * ease(1.6)
          swirl(p, dt, 1.3)
          // Gusts float a feather upward momentarily before it settles into its next long glide.
          const buoy = 1 - 0.55 * Math.max(0, Math.min(1.15, Math.abs(air) / 34))
          if (p.life === 1) {
            p.turn += p.spin * dt; p.rot += p.spin * 0.25 * dt
            p.x += (p.vx * 1.2 + p.bx + Math.sin(p.turn) * 14) * dt
            p.y += (p.vy * buoy + p.by) * dt
          } else {
            p.phase += p.f * (0.7 + 0.6 * (0.5 + 0.5 * noise(t * 0.2 + p.seed))) * dt
            p.x += (p.vx + p.bx + p.amp * p.f * Math.cos(p.phase)) * dt
            p.y += (p.vy * (0.9 - 0.72 * Math.sin(2 * p.phase)) * buoy + p.by) * dt
          }
          out = p.y > h + 36 || p.y < -48 || p.x > w + 100 || p.x < -100
          break
        }
        case 'clouds': {
          const dir = wDir < 0 ? -1 : 1
          const targetVx = p.u * dir + wind(p.x, p.y) * (0.2 + 0.25 * p.z)
          p.vx += (targetVx - p.vx) * ease(0.4)
          p.x += p.vx * dt
          p.y += noise(t * 0.08 + p.seed) * 2.5 * dt
          out = p.x > w + p.r * 1.9 || p.x < -p.r * 1.9
          break
        }
        case 'cranes': {
          p.next -= dt
          const headingRight = p.vx >= 0
          if (p.next <= 0) {
            const baseAngle = headingRight ? 0 : Math.PI
            p.u = baseAngle + noise(t * 0.25 + p.seed) * 0.34
            p.next = rnd(1.0, 2.8)
            p.lit = Math.random() < 0.38 ? rnd(0.7, 1.9) : 0
          }
          p.rot += angDiff(p.u, p.rot) * ease(1.8)
          if (p.lit > 0) p.lit -= dt
          else p.phase = (p.phase + p.f * dt) % 1
          const spd = Math.abs(p.vx) * (p.lit > 0 ? 1.08 : 0.88 + 0.22 * noise(t * 0.5 + p.seed))
          const breeze = wind(p.x, p.y) * 0.16
          const lift = p.lit > 0 ? 4 : p.phase < 0.45 ? -10 : 7
          p.x += (Math.cos(p.rot) * spd + breeze) * dt
          p.y += (Math.sin(p.rot) * spd * 0.55 + lift) * dt
          out = p.x > w + 110 || p.x < -110 || p.y < -80 || p.y > h + 80
          break
        }
        case 'custom': {
          const habit = s.habit ?? 'fall'
          if (habit === 'rise') {
            p.vx += (p.u + wind(p.x, p.y) * (0.2 + 0.3 * p.z) - p.vx) * ease(0.6)
            p.x += p.vx * dt; p.y += p.vy * (1 + 0.15 * noise(t * 0.2 + p.seed)) * dt
            out = p.y < -50
          } else if (habit === 'float') {
            p.x += (camX * (0.4 + p.z) + noise(t * 0.12 + p.seed) * 4) * sp * dt
            p.y += (camY * (0.4 + p.z) + noise(t * 0.12 + p.seed * 2.1) * 3) * sp * dt
            p.rot += p.spin * dt
            out = p.age > p.life
          } else {
            const air = wind(p.x, p.y) * (0.7 + 0.7 * p.z)
            const driftU = p.u * (wDir < 0 ? -1 : 1) * (wScale === 0 ? 0.25 : 1)
            p.vx += (driftU + air - p.vx) * ease(2.2)
            const held = 1 - 0.3 * Math.max(0, Math.min(1, Math.abs(air) / 36))
            if (p.life === 1) {
              p.turn += p.spin * dt; p.rot += p.spin * 0.35 * dt
              p.x += (p.vx * 1.3 + Math.sin(p.turn) * 10) * dt
              p.y += p.vy * 1.25 * held * dt
            } else {
              p.phase += p.f * (0.75 + 0.5 * (0.5 + 0.5 * noise(t * 0.23 + p.seed))) * dt
              p.x += (p.vx + p.amp * p.f * Math.cos(p.phase)) * dt
              p.y += p.vy * (1 - 0.8 * Math.sin(2 * p.phase)) * held * dt
            }
            out = p.y > h + 32 || p.y < -48 || p.x > w + 90 || p.x < -90
          }
          break
        }
      }
      if (out) particles[i] = spawn(false)
    }
    // The second set.
    if (k === 'sunbeams') {
      // Dust rides the slow turning of the room's air.
      for (const m of extra) {
        const fx = noise2(m.x / 220 + 1.3, m.y / 200 + t * 0.06) * 7 + tide * 3
        const fy = noise2(m.x / 210 - 4.4, m.y / 230 - t * 0.05) * 5 - 1.2
        m.vx += (fx - m.vx) * ease(0.8); m.vy += (fy - m.vy) * ease(0.8)
        m.x += m.vx * dt * (0.4 + s.speed); m.y += m.vy * dt * (0.4 + s.speed)
        if (m.x < -10) m.x = w + 10; if (m.x > w + 10) m.x = -10
        if (m.y < -10) m.y = h + 10; if (m.y > h + 10) m.y = -10
      }
    } else if (k === 'rain') {
      for (const m of extra) { m.age += dt; if (m.k === 1) { m.vy += 420 * dt; m.x += m.vx * dt; m.y += m.vy * dt } }
      extra = extra.filter(m => m.age < m.life)
    } else if (k === 'bubbles') {
      for (const m of extra) m.age += dt
      extra = extra.filter(m => m.age < m.life)
    } else if (k === 'meteors' || k === 'stars') {
      for (const m of extra) m.age += dt
      extra = extra.filter(m => m.age < m.life)
      nextMeteor -= dt
      if (nextMeteor <= 0 && extra.length < 5 && (k === 'meteors' || s.speed > 0.05)) {
        if (k === 'meteors') { extra.push(meteor(1)); nextMeteor = meteorGap(1.7 / (0.3 + 1.7 * s.density)) }
        else { extra.push(meteor(0.7)); nextMeteor = rnd(14, 40) / (0.4 + s.speed) } // over a starry sky, a rare one
      }
    }
  }

  /* ── Drawing ── */

  function draw() {
    if (!ctx) return
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, w, h)
    const s = current.particles
    if (!s) return
    setColors()
    const alpha = s.opacity * (0.55 + 0.45 * strength()) * (still() ? 1 : appear)
    const c = base
    const k = s.kind
    // Near things lean further with the picture than far ones.
    const leanOn = Boolean(opts.parallaxTarget) && current.parallax > 0
    const ox = (z: number) => (leanOn ? lean.x * (0.3 + 0.9 * z) : 0)
    const oy = (z: number) => (leanOn ? lean.y * (0.3 + 0.9 * z) : 0)
    ctx.globalCompositeOperation = GLOWING.has(k) && !isLight() ? 'lighter' : 'source-over'

    /** A field of stars. They scintillate — an uneven shiver, stronger low in the sky and for the bright ones — rather than pulse. */
    const sky = () => {
      const tints: RGB[] = [c, mixRgb(c, [176, 202, 255], 0.45), mixRgb(c, [255, 206, 160], 0.4)]
      const rate = 1.5 + s.speed * 3
      for (const p of particles) {
        const low = 0.25 + 0.6 * Math.min(1, Math.max(0, p.y / h))
        const sc = noise(t * rate * p.f + p.seed) * (0.6 + 0.4 * noise(t * 0.37 + p.seed * 1.9))
        const a = alpha * p.a * Math.max(0.2, 1 + sc * low * 1.6)
        const x = p.x + ox(p.z * 0.3), y = p.y + oy(p.z * 0.3), tint = tints[p.k]
        ctx.globalAlpha = 1
        ctx.fillStyle = rgba(tint, a)
        ctx.beginPath(); ctx.arc(x, y, p.r, 0, TAU); ctx.fill()
        if (p.r > 1.05) {
          blit(glow(tint), x, y, p.r * 6, a * 0.5)
          if (p.r > 1.3) {
            // The cross-shaped glint a lens gives a bright star.
            const L = p.r * (4 + 2.5 * sc)
            ctx.globalAlpha = 1
            ctx.fillStyle = rgba(tint, a * 0.65)
            ctx.fillRect(x - L, y - 0.35, L * 2, 0.7); ctx.fillRect(x - 0.35, y - L, 0.7, L * 2)
          }
        }
      }
    }
    /** Meteors: a head that lights quickly and is brightest late, a tail tapering to nothing, and for the bright ones a train left hanging. */
    const meteors = () => {
      const head = glow(c, 0.8), hot = mixRgb(c, WHITE, 0.6)
      for (const m of extra) {
        const T = m.r / m.vx, co = Math.cos(m.rot), si = Math.sin(m.rot)
        const d = Math.min(m.r, m.vx * m.age), flying = m.age < T
        const hx = m.x + co * d, hy = m.y + si * d
        const e = flying ? Math.min(1, m.age / (T * 0.18)) * (0.7 + 0.3 * (d / m.r)) : 0.5 * Math.max(0, 1 - (m.age - T) / (m.life - T))
        const a = alpha * m.a * e
        if (a <= 0.004) continue
        const tail = Math.min(d, m.r * 0.62), tx = hx - co * tail, ty = hy - si * tail
        const half = (0.9 + 1.2 * m.z) * (flying ? 1 : 0.7)
        const g = ctx.createLinearGradient(hx, hy, tx, ty)
        g.addColorStop(0, rgba(hot, a)); g.addColorStop(0.3, rgba(c, a * 0.7)); g.addColorStop(1, rgba(c, 0))
        ctx.globalAlpha = 1
        ctx.fillStyle = g
        ctx.beginPath(); ctx.moveTo(hx - si * half, hy + co * half); ctx.lineTo(hx + si * half, hy - co * half); ctx.lineTo(tx, ty); ctx.closePath(); ctx.fill()
        if (flying) {
          blit(head, hx, hy, 6 + 9 * m.z, a)
          // The brightest flare as they burn out.
          if (m.k === 2 && d > m.r * 0.82) blit(head, hx, hy, 26 * ((d / m.r - 0.82) / 0.18), a * 0.8)
        }
      }
    }

    switch (k) {
      case 'snow': {
        const dot = glow(c, 0.55), blob = disc(c), crystal = snowCrystal(c)
        for (const p of particles) {
          if (p.wait > 0) continue
          const x = p.x + ox(p.z), y = p.y + oy(p.z), a = alpha * p.a
          // Near: soft bokeh snow disc; midground: crisp crystalline 6-point flake; distant: glowing powder dot.
          if (p.z > 0.84) blit(blob, x, y, p.r * 2.1, a * 0.92)
          else if (p.z > 0.44 && p.k === 0) {
            stamp(crystal, x, y, p.r * 2.4, p.rot + t * p.spin * 0.35, 1, 1, a * 0.9)
            plain()
          } else blit(dot, x, y, p.r * 2.3, a)
        }
        break
      }
      case 'stars':
        sky()
        meteors()
        break
      case 'fireflies': {
        const halo = glow(c, 0.7)
        for (const p of particles) {
          const e = p.lit >= 0 ? Math.max(flash(p.lit), p.k === 2 ? flash(p.lit - 1.1) * 0.85 : 0) : 0
          // Dark, it is barely there; lit, a small hard point in a wide soft glow, with the path it has just flown behind it.
          const a = alpha * (0.6 + 0.4 * p.z) * (0.1 + 0.9 * e)
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          blit(halo, x, y, p.r * (6 + 7 * e), a * 0.85)
          blit(halo, x, y, p.r * 2.6, a)
          if (e > 0.2) {
            const co = Math.cos(p.rot), si = Math.sin(p.rot) * 0.6
            for (let i = 1; i <= 3; i++) blit(halo, x - co * i * 4.5, y - si * i * 4.5, p.r * 2.2 * (1 - i * 0.2), a * (0.5 - i * 0.13))
          }
        }
        break
      }
      case 'petals': {
        const light = mixRgb(c, WHITE, 0.62), deep = hueShift(mixRgb(c, [120, 40, 80], 0.14), -6)
        // A cherry petal: rounded, the little notch at its tip, pale at the base, a faint crease.
        const petal = (tip: RGB) => (g: CanvasRenderingContext2D) => {
          const r = UNIT
          const grd = g.createLinearGradient(0, r, 0, -r)
          grd.addColorStop(0, rgba(light, 0.95)); grd.addColorStop(0.5, rgba(c, 0.9)); grd.addColorStop(1, rgba(tip, 0.92))
          g.fillStyle = grd
          g.beginPath()
          g.moveTo(0, r * 0.95)
          g.bezierCurveTo(r * 0.95, r * 0.35, r * 0.85, -r * 0.7, r * 0.2, -r)
          g.lineTo(0, -r * 0.74)
          g.lineTo(-r * 0.2, -r)
          g.bezierCurveTo(-r * 0.85, -r * 0.7, -r * 0.95, r * 0.35, 0, r * 0.95)
          g.fill()
          // Light through the thin middle, darker towards the edges.
          const sheen = g.createRadialGradient(-r * 0.15, -r * 0.1, 0, 0, 0, r)
          sheen.addColorStop(0, rgba(WHITE, 0.28)); sheen.addColorStop(0.6, rgba(WHITE, 0)); sheen.addColorStop(1, rgba(deep, 0.18))
          g.globalCompositeOperation = 'source-atop'; g.fillStyle = sheen; g.fillRect(-r, -r, r * 2, r * 2)
          g.strokeStyle = rgba(WHITE, 0.22); g.lineWidth = 1
          g.beginPath(); g.moveTo(0, r * 0.8); g.quadraticCurveTo(r * 0.06, 0, 0, -r * 0.6); g.stroke()
        }
        const front = BLUR.map((b, i) => shape(`pf${i}`, b, petal(c)))
        const back = BLUR.map((b, i) => shape(`pb${i}`, b, petal(deep)))
        for (const p of particles) {
          if (p.wait > 0) continue
          // Rocking, it banks into each swing and shows more or less of its face; tumbling, it shows front and back by turns.
          const tumbling = p.life === 1
          const face = Math.cos(tumbling ? p.turn : p.turn + 1.1 * Math.sin(p.phase + 0.5))
          const f = focus(p.z)
          stamp((face > 0 ? front : back)[f], p.x + ox(p.z), p.y + oy(p.z), p.r, tumbling ? p.rot : p.rot + 0.7 * Math.sin(p.phase), 0.3 + 0.7 * Math.abs(face), 1, alpha * p.a * p.tone * (f === 2 ? 0.75 : 0.88))
        }
        plain()
        break
      }
      case 'leaves': {
        const tones: RGB[] = [c, hueShift(mixRgb(c, [90, 40, 10], 0.18), -14), hueShift(mixRgb(c, WHITE, 0.12), 16)]
        // A pointed leaf: darker at the stem, catching light towards the tip, with a midrib and veins.
        const leaf = (tone: RGB, underside: boolean) => (g: CanvasRenderingContext2D) => {
          const r = UNIT, base = underside ? mixRgb(tone, [40, 20, 10], 0.25) : tone
          const grd = g.createLinearGradient(-r, 0, r, 0)
          grd.addColorStop(0, rgba(mixRgb(base, [50, 25, 10], 0.25), 0.95)); grd.addColorStop(0.55, rgba(base, 0.92)); grd.addColorStop(1, rgba(mixRgb(base, WHITE, underside ? 0.04 : 0.16), 0.9))
          g.fillStyle = grd
          g.beginPath(); g.moveTo(-r, 0)
          g.bezierCurveTo(-r * 0.4, -r * 0.62, r * 0.45, -r * 0.55, r, 0)
          g.bezierCurveTo(r * 0.45, r * 0.55, -r * 0.4, r * 0.62, -r, 0)
          g.fill()
          g.strokeStyle = rgba(mixRgb(base, [60, 30, 10], 0.45), 0.5); g.lineWidth = 1.3; g.lineCap = 'round'
          g.beginPath(); g.moveTo(-r * 1.3, 0); g.lineTo(r * 0.85, 0); g.stroke()
          g.lineWidth = 0.8; g.strokeStyle = rgba(mixRgb(base, [60, 30, 10], 0.4), 0.32)
          g.beginPath()
          for (const v of [-0.45, -0.1, 0.25, 0.55]) { g.moveTo(r * v, 0); g.quadraticCurveTo(r * (v + 0.18), -r * 0.12, r * (v + 0.3), -r * 0.34); g.moveTo(r * v, 0); g.quadraticCurveTo(r * (v + 0.18), r * 0.12, r * (v + 0.3), r * 0.34) }
          g.stroke()
        }
        const sets = tones.map((tone, k) => [false, true].map(under => BLUR.map((b, i) => shape(`l${k}${under ? 'u' : 'f'}${i}`, b, leaf(tone, under)))))
        for (const p of particles) {
          if (p.wait > 0) continue
          const tumbling = p.life === 1
          const face = Math.cos(tumbling ? p.turn : p.turn + 1.2 * Math.sin(p.phase + 0.5))
          stamp(sets[p.k][face > 0 ? 0 : 1][focus(p.z)], p.x + ox(p.z), p.y + oy(p.z), p.r, tumbling ? p.rot : p.rot + 0.8 * Math.sin(p.phase), 1, 0.22 + 0.78 * Math.abs(face), alpha * p.a * 0.92)
        }
        plain()
        break
      }
      case 'rain': {
        const glint = mixRgb(c, WHITE, 0.55)
        ctx.globalAlpha = 1
        ctx.lineCap = 'round'
        for (const p of particles) {
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          const len = p.vy * p.amp * 1.15, tx = x - (p.vx / p.vy) * len, ty = y - len
          const a = Math.min(1, alpha * p.a * 1.25 * (0.72 + 0.28 * (0.5 + 0.5 * noise2((p.x - t * 110) / 340, 0.5 + p.y / 1200))))
          if (p.z > 0.42) {
            const g = ctx.createLinearGradient(x, y, tx, ty)
            g.addColorStop(0, rgba(glint, Math.min(1, a * 1.15)))
            g.addColorStop(0.28, rgba(c, a * 0.85))
            g.addColorStop(1, rgba(c, 0))
            ctx.strokeStyle = g
          } else ctx.strokeStyle = rgba(c, a * 0.72)
          ctx.lineWidth = 0.85 + p.z * 1.15
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke()
        }
        // Crisp landing rings & bouncing micro-droplets along the lower window ledge.
        for (const m of extra) {
          const f = m.age / m.life
          if (m.k === 1) {
            ctx.fillStyle = rgba(glint, Math.min(1, alpha * m.a * (1 - f) * 1.25))
            ctx.beginPath(); ctx.arc(m.x, m.y, m.r * 1.15, 0, TAU); ctx.fill()
          } else {
            ctx.strokeStyle = rgba(glint, Math.min(1, alpha * m.a * (1 - f) * 1.05)); ctx.lineWidth = 1.05
            ctx.beginPath(); ctx.ellipse(m.x, m.y, m.r * (0.45 + f * 1.85), m.r * (0.15 + f * 0.52), 0, 0, TAU); ctx.stroke()
          }
        }
        break
      }
      case 'bubbles': {
        const sp = bubbleSprite(c)
        const prism = hueShift(mixRgb(c, WHITE, 0.35), 42)
        for (const p of particles) {
          if (p.wait > 0) continue
          const wob = 1 + Math.sin(p.phase * 1.7 + p.seed) * 0.06
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          const a = Math.min(1, alpha * (0.68 + 0.32 * p.z) * 1.18)
          if (sp) {
            ctx.globalAlpha = a
            ctx.drawImage(sp, x - p.r * wob, y - p.r / wob, p.r * 2 * wob, (p.r * 2) / wob)
          }
        }
        ctx.globalAlpha = 1
        for (const m of extra) {
          const f = m.age / m.life
          ctx.strokeStyle = rgba(prism, Math.min(1, alpha * (1 - f) * 0.78)); ctx.lineWidth = 1.1
          ctx.beginPath(); ctx.arc(m.x, m.y, m.r * (1 + f * 0.6), 0, TAU); ctx.stroke()
        }
        break
      }
      case 'embers': {
        const halo = glow(c, 0.4)
        const white: RGB = [255, 244, 214], dull = mixRgb(c, [150, 30, 10], 0.6)
        ctx.lineCap = 'round'
        for (const p of particles) {
          if (p.wait > 0) continue
          // It cools as it goes: near white leaving the fire, then its colour, then a dull red.
          const heat = Math.max(0, 1 - p.age / p.life)
          const col = heat > 0.6 ? mixRgb(c, white, ((heat - 0.6) / 0.4) * 0.8) : mixRgb(dull, c, heat / 0.6)
          // And gutters: mostly steady, now and then nearly out.
          const gut = noise(t * 6 + p.seed)
          const a = alpha * Math.min(1, heat * 2.4) * (gut < -0.45 ? 0.35 : 0.8 + 0.2 * gut) * (0.6 + 0.4 * p.z)
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          blit(halo, x, y, p.r * (4 + 4 * heat), a * 0.7)
          ctx.globalAlpha = 1
          if (Math.hypot(p.vx, p.vy) > 45) {
            // Still moving fast, it draws a short streak — a spark.
            ctx.strokeStyle = rgba(col, a); ctx.lineWidth = p.r * 1.3
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - p.vx * 0.03, y - p.vy * 0.03); ctx.stroke()
          } else {
            ctx.fillStyle = rgba(col, a)
            ctx.beginPath(); ctx.arc(x, y, p.r * 0.9, 0, TAU); ctx.fill()
          }
        }
        break
      }
      case 'sparkles': {
        const halo = glow(c, 0.6), col = mixRgb(c, WHITE, 0.45)
        for (const p of particles) {
          if (p.wait > 0) continue
          // A glint: there at once, gone more slowly.
          const k2 = Math.min(1, Math.max(0, p.age / p.life))
          const e = k2 < 0.12 ? k2 / 0.12 : Math.pow(1 - (k2 - 0.12) / 0.88, 1.8)
          const r = p.r * (0.35 + 0.65 * e)
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          blit(halo, x, y, r * 2.6, alpha * e * 0.7)
          // Four thin rays, upright as a lens makes them, the long pair level.
          const L = r * (1.5 + 2.4 * e), S = L * 0.62, th = Math.max(0.5, r * 0.13)
          ctx.globalAlpha = 1
          ctx.fillStyle = rgba(col, alpha * e)
          ctx.beginPath()
          ctx.moveTo(x - L, y); ctx.lineTo(x, y - th); ctx.lineTo(x + L, y); ctx.lineTo(x, y + th); ctx.closePath()
          ctx.moveTo(x, y - S); ctx.lineTo(x + th, y); ctx.lineTo(x, y + S); ctx.lineTo(x - th, y); ctx.closePath()
          ctx.fill()
        }
        break
      }
      case 'aurora': {
        // Each curtain is a line of thin upright rays standing on a hem: sharp and brightest along the
        // bottom, fading upward into a fainter crown. The hem wanders, the rays drift along it, bright
        // patches travel through, and where the curtain folds back on itself the light doubles.
        //
        // The canvas is a third of the window's size for this kind (SOFT_SCALE), and the light is added
        // up pixel by pixel in an array and put on the canvas in one go. Two thousand thin gradient
        // strips a frame — the obvious way to draw it — cost ten times as much.
        const bw = canvas.width, bh = canvas.height
        if (!auroraSum || auroraSum.length !== bw * bh * 4) {
          auroraSum = new Float32Array(bw * bh * 4)
          auroraImg = typeof ctx.createImageData === 'function' ? ctx.createImageData(bw, bh) : null
          auroraRows = [bh, -1]
        }
        const img = auroraImg
        if (!img || !img.data) break
        const sum = auroraSum
        sum.fill(0)
        let top = bh, bottom = -1
        const crown = mixRgb(hueShift(c, 108), [190, 96, 255], 0.32)
        for (const p of particles) {
          const lut = ramp(hueShift(c, p.tone), crown)
          const tt = p.age
          const swell = 0.78 + 0.26 * noise(tt * 0.17 + p.seed * 11)
          const dx = ox(p.z * 0.4), dy = oy(p.z * 0.4)
          // One ray per canvas pixel across the window, and a little beyond each side.
          for (let i = -Math.ceil(bw * 0.08); i <= bw * 1.08; i++) {
            const x = i / ratio, u = x / w
            const patch = 0.5 + 0.5 * noise(u * 3.1 + tt * 0.12 * p.u + p.seed * 3)
            const ray = 0.5 + 0.5 * noise(u * 50 * p.f + tt * 0.55 * p.u + p.seed * 5)
            const fine = 0.5 + 0.5 * noise(u * 82 - tt * 0.95 * p.u + p.seed * 7)
            const edge = Math.max(0, Math.min(1, Math.min(u + 0.06, 1.06 - u) * 5))
            const a = Math.min(1, alpha * p.a * swell * (0.34 + 0.66 * Math.pow(patch, 1.35)) * (0.45 + 0.55 * Math.pow(ray, 1.75)) * (0.84 + 0.16 * fine) * edge * 1.95)
            if (a <= 0.004) continue
            const y0 = p.y + h * 0.07 * noise(u * 2.2 * p.spin + tt * 0.08 + p.seed) + h * 0.025 * noise(u * 7 - tt * 0.21 + p.seed * 2)
            const hh = p.r * (0.62 + 0.72 * patch) * (0.82 + 0.38 * ray)
            const fold = w * 0.075 * noise(u * 2.6 + tt * 0.06 + p.seed * 9)
            const hem = (y0 + dy) * ratio, tall = hh * ratio, at = (x + fold + dx) * ratio
            const r0 = Math.max(0, Math.ceil(hem - tall)), r1 = Math.min(bh - 1, Math.floor(hem))
            if (r1 < r0 || tall < 0.5) continue
            if (r0 < top) top = r0
            if (r1 > bottom) bottom = r1
            const col = Math.floor(at), part = at - col
            for (let side = 0; side < 2; side++) {
              const cx = col + side, k = (side ? part : 1 - part) * a
              if (cx < 0 || cx >= bw || k <= 0.002) continue
              for (let r = r0; r <= r1; r++) {
                const li = Math.min(RAMP - 1, Math.floor(((r - hem + tall) / tall) * RAMP)) * 4, o = (r * bw + cx) * 4
                sum[o] += lut[li] * k; sum[o + 1] += lut[li + 1] * k; sum[o + 2] += lut[li + 2] * k; sum[o + 3] += lut[li + 3] * k
              }
            }
          }
        }
        // Light adds up and saturates; rows lit last frame and not this one are cleared with the rest.
        const d = img.data
        const from = Math.min(top, auroraRows[0]), to = Math.max(bottom, auroraRows[1])
        for (let r = Math.max(0, from); r <= to; r++) {
          for (let o = r * bw * 4, stop = o + bw * 4; o < stop; o += 4) {
            const al = sum[o + 3]
            if (al <= 0.002) { d[o + 3] = 0; continue }
            const k = 255 / Math.min(1, al)
            d[o] = Math.min(1, sum[o]) * k; d[o + 1] = Math.min(1, sum[o + 1]) * k; d[o + 2] = Math.min(1, sum[o + 2]) * k; d[o + 3] = Math.min(1, al) * 255
          }
        }
        auroraRows = [top, bottom]
        ctx.putImageData(img, 0, 0)
        break
      }
      case 'sunbeams': {
        // Volumetric shafts fanning out from the sun with a warm atmospheric bloom and dancing Tyndall dust.
        const warm = mixRgb(c, WHITE, 0.34)
        const reach = Math.hypot(w * 1.3, h * 2.4)
        const hz = hazeCtx(0.25)
        if (hz) {
          const g = hz.createRadialGradient(sun.x, sun.y, -sun.y * 0.9, sun.x, sun.y, -sun.y + h * 1.35)
          g.addColorStop(0, rgba(warm, 0.72)); g.addColorStop(0.16, rgba(warm, 0.56)); g.addColorStop(0.5, rgba(c, 0.28)); g.addColorStop(0.84, rgba(c, 0.09)); g.addColorStop(1, rgba(c, 0))
          hz.fillStyle = g
          for (const p of particles) {
            const lit = 0.62 + 0.38 * noise(p.age * 0.25 * p.spin + p.seed)
            const at = p.rot + 0.012 * noise(p.age * 0.1 + p.seed * 3)
            for (const [wide, a] of [[2.8, 0.13], [2.0, 0.18], [1.45, 0.23], [1, 0.28], [0.55, 0.34]]) {
              const half = p.r * wide * (0.92 + 0.12 * lit)
              hz.globalAlpha = Math.min(1, alpha * p.a * lit * a * 1.15)
              hz.beginPath(); hz.moveTo(sun.x + ox(p.z * 0.3), sun.y)
              hz.lineTo(sun.x + Math.cos(at - half) * reach, sun.y + Math.sin(at - half) * reach)
              hz.lineTo(sun.x + Math.cos(at + half) * reach, sun.y + Math.sin(at + half) * reach)
              hz.closePath(); hz.fill()
            }
          }
          layHaze()
        }
        const halo = glow(warm, 0.72)
        for (const m of extra) {
          let lit = 0.22
          const at = Math.atan2(m.y - sun.y, m.x - sun.x)
          for (const p of particles) {
            const off = Math.abs(angDiff(at, p.rot)), half = p.r * 1.6
            if (off < half) lit = Math.max(lit, (1 - off / half) * (0.62 + 0.38 * noise(p.age * 0.25 * p.spin + p.seed)) + 0.24)
          }
          const glint = 0.72 + 0.28 * noise(t * 1.4 + m.seed)
          blit(halo, m.x + ox(m.z), m.y + oy(m.z), m.r * 3.6, alpha * m.a * lit * glint * 1.15)
        }
        break
      }
      case 'lanterns': {
        // Incandescent Tang sky lanterns: luminous golden flame core radiating through warm translucent mulberry paper.
        const halo = glow(c, 0.62), coreHalo = glow([255, 242, 188], 0.85)
        const crown = mixRgb(c, [140, 32, 8], 0.42), rim = mixRgb(c, [95, 24, 6], 0.56), flame = [255, 248, 212] as RGB
        const lantern = (g: CanvasRenderingContext2D) => {
          const r = UNIT
          const outline = () => {
            g.beginPath()
            g.moveTo(-r * 0.66, -r * 0.88)
            g.bezierCurveTo(-r * 0.62, -r * 1.32, r * 0.62, -r * 1.32, r * 0.66, -r * 0.88)
            g.bezierCurveTo(r * 0.7, -r * 0.1, r * 0.52, r * 0.46, r * 0.42, r * 0.88)
            g.quadraticCurveTo(0, r * 1.0, -r * 0.42, r * 0.88)
            g.bezierCurveTo(-r * 0.52, r * 0.46, -r * 0.7, -r * 0.1, -r * 0.66, -r * 0.88)
            g.closePath()
          }
          const grd = g.createLinearGradient(0, -r * 1.24, 0, r * 0.96)
          grd.addColorStop(0, rgba(crown, 0.96)); grd.addColorStop(0.45, rgba(c, 0.96)); grd.addColorStop(0.84, rgba(mixRgb(c, flame, 0.55), 0.98)); grd.addColorStop(1, rgba(flame, 1))
          outline(); g.fillStyle = grd; g.fill()
          g.globalCompositeOperation = 'source-atop'
          const inside = g.createRadialGradient(0, r * 0.52, 0, 0, r * 0.35, r * 1.28)
          inside.addColorStop(0, rgba(WHITE, 0.9)); inside.addColorStop(0.32, rgba(flame, 0.68)); inside.addColorStop(0.75, rgba(c, 0.15)); inside.addColorStop(1, rgba(c, 0))
          g.fillStyle = inside; g.fillRect(-r, -r * 1.4, r * 2, r * 2.6)
          const sides = g.createLinearGradient(-r * 0.7, 0, r * 0.7, 0)
          sides.addColorStop(0, rgba(rim, 0.55)); sides.addColorStop(0.26, rgba(rim, 0)); sides.addColorStop(0.74, rgba(rim, 0)); sides.addColorStop(1, rgba(rim, 0.55))
          g.fillStyle = sides; g.fillRect(-r, -r * 1.4, r * 2, r * 2.6)
          g.strokeStyle = rgba(rim, 0.32); g.lineWidth = 0.85
          g.beginPath()
          for (const u of [-0.46, -0.15, 0.15, 0.46]) { g.moveTo(u * r * 1.12, -r * 1.1); g.quadraticCurveTo(u * r * 1.18, -r * 0.05, u * r * 0.78, r * 0.88) }
          for (const v of [-0.42, 0.22]) { g.moveTo(-r * 0.7, v * r); g.quadraticCurveTo(0, v * r + r * 0.08, r * 0.7, v * r) }
          g.stroke()
          g.globalCompositeOperation = 'source-over'
          // Bamboo bottom rim ring + incandescent teardrop candle flame.
          g.strokeStyle = rgba(rim, 0.7); g.lineWidth = 1.2
          g.beginPath(); g.ellipse(0, r * 0.87, r * 0.41, r * 0.08, 0, 0, TAU); g.stroke()
          g.fillStyle = rgba(WHITE, 0.96)
          g.beginPath(); g.ellipse(0, r * 0.68, r * 0.13, r * 0.22, 0, 0, TAU); g.fill()
        }
        const imgs = BLUR.map((b, i) => shape(`ln${i}`, b, lantern))
        const prevComp = ctx.globalCompositeOperation
        for (const p of particles) {
          if (p.wait > 0) continue
          const flicker = 0.86 + 0.14 * noise(t * 5.8 + p.seed)
          const a = alpha * p.a * flicker
          const x = p.x + ox(p.z), y = p.y + oy(p.z), r = p.r * (0.7 + 0.3 * Math.max(0, Math.min(1, p.y / h)))
          if (!isLight()) ctx.globalCompositeOperation = 'lighter'
          blit(halo, x, y + r * 0.26, r * 5.6, a * 0.74)
          blit(coreHalo, x, y + r * 0.56, r * 2.1, a * 0.72)
          ctx.globalCompositeOperation = prevComp
          stamp(imgs[focus(p.z)], x, y, r, 0.08 * noise(t * p.f + p.seed * 2) + p.vx * 0.004, 1, 1, a)
          plain()
        }
        break
      }
      case 'butterflies': {
        // Wings with a pale root, the colour in the middle, a dark border with small white spots and fine
        // veins — and a little translucent, so the picture shows through them.
        const wingBase = mixRgb(c, [120, 120, 130], 0.18)
        const inner = mixRgb(wingBase, WHITE, 0.4), rim = mixRgb(hueShift(wingBase, 12), [22, 18, 30], 0.62), body = mixRgb(c, [28, 22, 30], 0.82)
        const wing = (g: CanvasRenderingContext2D) => {
          const r = UNIT
          // A forewing that comes to a point at its apex, a rounder hindwing with a scalloped edge and a short tail.
          const fore = () => { g.beginPath(); g.moveTo(0, -r * 0.08); g.bezierCurveTo(r * 0.25, -r * 0.75, r * 0.85, -r * 1.12, r * 1.3, -r * 1.02); g.bezierCurveTo(r * 1.22, -r * 0.6, r * 1.08, -r * 0.22, r * 0.86, -r * 0.02); g.quadraticCurveTo(r * 0.45, r * 0.06, 0, r * 0.06) }
          const hind = () => {
            g.beginPath(); g.moveTo(0, r * 0.06); g.bezierCurveTo(r * 0.55, r * 0.0, r * 0.98, r * 0.18, r * 0.92, r * 0.48)
            g.quadraticCurveTo(r * 0.88, r * 0.6, r * 0.76, r * 0.64); g.quadraticCurveTo(r * 0.7, r * 0.78, r * 0.56, r * 0.8)
            g.quadraticCurveTo(r * 0.46, r * 1.04, r * 0.36, r * 1.08); g.quadraticCurveTo(r * 0.34, r * 0.9, r * 0.26, r * 0.78)
            g.quadraticCurveTo(r * 0.08, r * 0.62, 0, r * 0.3)
          }
          const grd = g.createRadialGradient(0, 0, r * 0.05, 0, 0, r * 1.25)
          grd.addColorStop(0, rgba(inner, 0.9)); grd.addColorStop(0.55, rgba(wingBase, 0.82)); grd.addColorStop(0.8, rgba(wingBase, 0.8)); grd.addColorStop(0.9, rgba(rim, 0.9)); grd.addColorStop(1, rgba(rim, 0.95))
          g.fillStyle = grd
          hind(); g.fill(); fore(); g.fill()
          g.globalCompositeOperation = 'source-atop'
          g.strokeStyle = rgba(rim, 0.35); g.lineWidth = 0.9
          g.beginPath()
          for (const [ex, ey] of [[1.2, -0.95], [1.22, -0.6], [1.0, -0.2], [0.86, 0.45], [0.62, 0.74], [0.32, 0.9]]) { g.moveTo(0, 0); g.quadraticCurveTo(r * ex * 0.45, r * ey * 0.2, r * ex, r * ey) }
          g.stroke()
          g.fillStyle = rgba(WHITE, 0.7)
          for (const [sx2, sy2, sr] of [[1.16, -0.86, 0.05], [1.12, -0.62, 0.045], [1.02, -0.38, 0.04], [0.78, 0.56, 0.04]]) { g.beginPath(); g.arc(r * sx2, r * sy2, r * sr, 0, TAU); g.fill() }
        }
        const wings = BLUR.map((b, i) => shape(`bw${i}`, b, wing))
        for (const p of particles) {
          const x = p.x + ox(p.z), y = p.y + oy(p.z), r = p.r, a = alpha * p.a * 0.9
          // A flap is quick going down and slower coming up, and the wings never quite close; gliding, they are held open and tremble.
          const flap = p.lit > 0 ? 0.86 + 0.06 * noise(t * 8 + p.seed) : 0.16 + 0.84 * (p.phase < 0.4 ? 1 - p.phase / 0.4 : (p.phase - 0.4) / 0.6)
          const img = wings[focus(p.z)], rot = p.rot + Math.PI / 2
          stamp(img, x, y, r, rot, flap, 1, a)
          stamp(img, x, y, r, rot, -flap, 1, a)
          plain()
          ctx.save(); ctx.translate(x, y); ctx.rotate(rot)
          ctx.globalAlpha = a
          ctx.fillStyle = rgba(body, 1)
          ctx.beginPath(); ctx.ellipse(0, r * 0.12, r * 0.07, r * 0.48, 0, 0, TAU); ctx.fill()
          ctx.strokeStyle = rgba(body, 0.8); ctx.lineWidth = Math.max(0.5, r * 0.035)
          ctx.beginPath(); ctx.moveTo(0, -r * 0.3); ctx.quadraticCurveTo(-r * 0.12, -r * 0.62, -r * 0.24, -r * 0.72); ctx.moveTo(0, -r * 0.3); ctx.quadraticCurveTo(r * 0.12, -r * 0.62, r * 0.24, -r * 0.72); ctx.stroke()
          ctx.restore()
        }
        break
      }
      case 'bokeh': {
        // Cinema-lens bokeh: hexagonal aperture glow, luminous optical ring, and soft warm highlight orbs.
        const tones = [hexBokeh(c), disc(mixRgb(c, [255, 240, 214], 0.35)), disc(hueShift(c, 16))]
        const core = glow(c, 0.65)
        for (const p of particles) {
          const e0 = Math.max(0, Math.min(1, p.age / 2.2, (p.life - p.age) / 2.2)), e = e0 * e0 * (3 - 2 * e0)
          const shimmer = 0.78 + 0.22 * noise(t * 0.65 * p.tone + p.seed)
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          const rad = p.r * (1 + 0.06 * noise(t * 0.15 + p.seed * 2))
          const a = alpha * p.a * e * shimmer * (0.64 + 0.36 * (1 - p.z))
          blit(tones[p.k], x, y, rad, a)
          if (p.a > 0.65) blit(core, x, y, rad * 0.65, a * 0.42)
        }
        break
      }
      case 'meteors':
        sky()
        meteors()
        break
      case 'mist': {
        // Delicate multi-lobe mountain valley mist ribbons with soft moonlit crests, never washing out the scene.
        const crest = mixRgb(c, WHITE, 0.28)
        const bank = (g: CanvasRenderingContext2D) => {
          const lobes: Array<[number, number, number, number, RGB]> = [
            [-0.58, 0.08, 0.68, 0.2, c],
            [-0.08, -0.05, 0.86, 0.26, crest],
            [0.5, 0.06, 0.72, 0.21, c],
            [0.06, 0.16, 0.82, 0.16, c],
          ]
          for (const [lx, ly, lr, la, col] of lobes) {
            const cx = lx * UNIT, cy = ly * UNIT, cr = lr * UNIT
            const grd = g.createRadialGradient(cx, cy, 0, cx, cy, cr)
            grd.addColorStop(0, rgba(col, la)); grd.addColorStop(0.48, rgba(col, la * 0.46)); grd.addColorStop(1, rgba(col, 0))
            g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, cr, 0, TAU); g.fill()
          }
        }
        const img = shape('mist0', 0, bank)
        for (const p of particles) {
          const e0 = Math.max(0, Math.min(1, p.age / 3.2, (p.life - p.age) / 3.2)), e = e0 * e0 * (3 - 2 * e0)
          const drift = 0.85 + 0.15 * noise(t * 0.18 + p.seed)
          stamp(img, p.x + ox(p.z), p.y + oy(p.z), p.r, 0, 2.3, 0.36, alpha * p.a * e * drift)
        }
        plain()
        break
      }
      case 'dandelion': {
        const seedDark = mixRgb(c, [95, 72, 46], 0.58), silk = mixRgb(c, WHITE, 0.62)
        const tuft = (g: CanvasRenderingContext2D) => {
          const r = UNIT
          const halo = g.createRadialGradient(0, -r * 0.48, 0, 0, -r * 0.48, r * 0.92)
          halo.addColorStop(0, rgba(WHITE, 0.45)); halo.addColorStop(0.5, rgba(silk, 0.2)); halo.addColorStop(1, rgba(c, 0))
          g.fillStyle = halo; g.beginPath(); g.arc(0, -r * 0.48, r * 0.92, 0, TAU); g.fill()
          g.strokeStyle = rgba(silk, 0.92); g.lineWidth = 1.45; g.lineCap = 'round'
          g.beginPath(); g.moveTo(0, -r * 0.24); g.lineTo(0, r * 0.78); g.stroke()
          g.fillStyle = rgba(seedDark, 0.96)
          g.beginPath(); g.ellipse(0, r * 0.86, r * 0.13, r * 0.24, 0, 0, TAU); g.fill()
          g.strokeStyle = rgba(silk, 0.92); g.lineWidth = 1.05
          g.beginPath()
          for (const deg of [-74, -58, -42, -26, -12, 0, 12, 26, 42, 58, 74]) {
            const rad = (deg * Math.PI) / 180
            g.moveTo(0, -r * 0.22)
            g.quadraticCurveTo(Math.sin(rad) * r * 0.48, -r * 0.58, Math.sin(rad) * r * 0.94, -r * 0.22 - Math.cos(rad) * r * 0.74)
          }
          g.stroke()
          g.fillStyle = rgba(WHITE, 0.88)
          g.beginPath(); g.arc(0, -r * 0.22, r * 0.08, 0, TAU); g.fill()
        }
        const imgs = BLUR.map((b, i) => shape(`dn${i}`, b, tuft))
        for (const p of particles) {
          if (p.wait > 0) continue
          const sway = p.rot + 0.14 * noise(t * p.f + p.seed)
          stamp(imgs[focus(p.z)], p.x + ox(p.z), p.y + oy(p.z), p.r, sway, 1, 1, alpha * p.a)
        }
        plain()
        break
      }
      case 'ripples': {
        const hi = mixRgb(c, WHITE, 0.55)
        ctx.globalAlpha = 1
        for (const p of particles) {
          if (p.wait > 0) continue
          const f = Math.min(1, Math.max(0, p.age / p.life))
          const fade = Math.min(1, f / 0.1) * Math.pow(1 - f, 1.25)
          const x = p.x + ox(p.z * 0.5), y = p.y + oy(p.z * 0.5)
          // Brief drop-impact crown flash at the centre when a drop first hits.
          if (f < 0.18) {
            const pop = 1 - f / 0.18
            ctx.fillStyle = rgba(hi, Math.min(1, alpha * p.a * pop * 1.15))
            ctx.beginPath(); ctx.arc(x, y - pop * 3, 1.5 + p.z * 1.2, 0, TAU); ctx.fill()
          }
          for (const [lag, weight, width] of [[0, 1.15, 1.55], [0.16, 0.68, 1.1], [0.32, 0.36, 0.8]] as const) {
            const u = f - lag
            if (u <= 0) continue
            const rx = p.r * (0.14 + 0.94 * Math.sqrt(u))
            const ry = rx * 0.36
            const baseA = Math.min(1, alpha * p.a * fade * weight * 1.35)
            // Soft outer caustic halo + crisp main water ring + bright specular crescent on the front rim.
            ctx.strokeStyle = rgba(c, baseA * 0.32); ctx.lineWidth = width * 2.8 * (0.7 + 0.35 * p.z)
            ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.stroke()
            ctx.strokeStyle = rgba(c, baseA); ctx.lineWidth = width * (0.75 + 0.4 * p.z)
            ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.stroke()
            ctx.strokeStyle = rgba(hi, Math.min(1, baseA * 1.2)); ctx.lineWidth = width * 0.85
            ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0.25, Math.PI * 0.78); ctx.stroke()
          }
        }
        break
      }
      case 'feathers': {
        // Sculpted natural bird plume with organic V-split barb notches, curved glowing rachis & fluffy quill base.
        const quill = mixRgb(c, WHITE, 0.68), shade = mixRgb(c, [130, 125, 138], 0.32)
        const feather = (g: CanvasRenderingContext2D) => {
          const r = UNIT
          const grd = g.createLinearGradient(-r * 1.05, r * 0.1, r, -r * 0.08)
          grd.addColorStop(0, rgba(mixRgb(c, WHITE, 0.4), 0.45))
          grd.addColorStop(0.24, rgba(c, 0.9))
          grd.addColorStop(0.72, rgba(mixRgb(c, WHITE, 0.32), 0.95))
          grd.addColorStop(1, rgba(mixRgb(c, WHITE, 0.55), 0.98))
          g.fillStyle = grd
          g.beginPath()
          g.moveTo(-r * 0.86, r * 0.14)
          // Upper vane with two delicate wind-split barb notches.
          g.bezierCurveTo(-r * 0.58, -r * 0.28, -r * 0.24, -r * 0.44, 0.04 * r, -r * 0.42)
          g.lineTo(-r * 0.06, -r * 0.18)
          g.lineTo(r * 0.16, -r * 0.4)
          g.bezierCurveTo(r * 0.48, -r * 0.38, r * 0.78, -r * 0.26, r * 1.02, -r * 0.04)
          // Lower vane curving gracefully back with a softer split notch.
          g.bezierCurveTo(r * 0.74, r * 0.26, r * 0.42, r * 0.38, r * 0.14, r * 0.36)
          g.lineTo(r * 0.02, r * 0.14)
          g.lineTo(-r * 0.08, r * 0.34)
          g.bezierCurveTo(-r * 0.42, r * 0.32, -r * 0.68, r * 0.24, -r * 0.86, r * 0.14)
          g.closePath(); g.fill()
          // Fine radiating barbules clipped neatly onto the feather vane.
          g.globalCompositeOperation = 'source-atop'
          g.strokeStyle = rgba(shade, 0.34); g.lineWidth = 0.78
          g.beginPath()
          for (let i = -7; i <= 7; i++) {
            const u = i * 0.115
            const sy = -r * 0.04 + u * u * r * 0.08
            g.moveTo(r * u, sy); g.quadraticCurveTo(r * (u + 0.12), sy - r * 0.18, r * (u + 0.28), sy - r * 0.42)
            g.moveTo(r * u, sy); g.quadraticCurveTo(r * (u + 0.11), sy + r * 0.16, r * (u + 0.25), sy + r * 0.38)
          }
          g.stroke()
          // Soft translucent edge rim glow.
          const sheen = g.createLinearGradient(0, -r * 0.42, 0, r * 0.38)
          sheen.addColorStop(0, rgba(WHITE, 0.42)); sheen.addColorStop(0.5, rgba(WHITE, 0)); sheen.addColorStop(1, rgba(shade, 0.26))
          g.fillStyle = sheen; g.fillRect(-r * 1.1, -r * 0.5, r * 2.2, r)
          g.globalCompositeOperation = 'source-over'
          // Fluffy downy wisps near the quill base + curved tapered luminous rachis shaft.
          g.strokeStyle = rgba(quill, 0.58); g.lineWidth = 0.7; g.lineCap = 'round'
          g.beginPath()
          for (const [bx, by, tx, ty] of [[-0.86, 0.14, -0.68, -0.14], [-0.8, 0.13, -0.58, 0.26], [-0.94, 0.16, -0.78, -0.06]]) {
            g.moveTo(r * bx, r * by); g.quadraticCurveTo(r * ((bx + tx) / 2), r * by, r * tx, r * ty)
          }
          g.stroke()
          g.strokeStyle = rgba(quill, 0.86); g.lineWidth = 1.25
          g.beginPath(); g.moveTo(-r * 1.18, r * 0.2); g.quadraticCurveTo(-r * 0.08, -r * 0.06, r * 0.94, -r * 0.04); g.stroke()
        }
        const imgs = BLUR.map((b, i) => shape(`ft${i}`, b, feather))
        for (const p of particles) {
          if (p.wait > 0) continue
          const tumbling = p.life === 1
          const face = Math.cos(tumbling ? p.turn : p.turn + 0.9 * Math.sin(p.phase + 0.4))
          const tilt = tumbling ? p.rot : p.rot + 0.55 * Math.sin(p.phase)
          stamp(imgs[focus(p.z)], p.x + ox(p.z), p.y + oy(p.z), p.r, tilt, 1, 0.36 + 0.64 * Math.abs(face), alpha * p.a * p.tone)
        }
        plain()
        break
      }
      case 'clouds': {
        // Sculpted 6-lobe volumetric cumulus clouds with crisp silver-lined crowns and airy separation.
        const crown = mixRgb(c, WHITE, 0.54), under = mixRgb(c, [46, 58, 86], 0.42)
        const cloud = (g: CanvasRenderingContext2D) => {
          const lobes: Array<[number, number, number, number, RGB]> = [
            [-0.58, 0.16, 0.52, 0.24, under],
            [0.56, 0.14, 0.54, 0.24, under],
            [0.02, 0.2, 0.68, 0.22, under],
            [-0.36, -0.02, 0.56, 0.34, c],
            [0.34, -0.02, 0.54, 0.32, c],
            [0.0, -0.18, 0.66, 0.44, crown],
          ]
          for (const [lx, ly, lr, la, col] of lobes) {
            const cx = lx * UNIT, cy = ly * UNIT, cr = lr * UNIT
            const grd = g.createRadialGradient(cx, cy - cr * 0.18, 0, cx, cy, cr)
            grd.addColorStop(0, rgba(col, la)); grd.addColorStop(0.5, rgba(col, la * 0.52)); grd.addColorStop(1, rgba(col, 0))
            g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, cr, 0, TAU); g.fill()
          }
        }
        const img = shape('cld0', 0, cloud)
        for (const p of particles) {
          const soft = 0.84 + 0.16 * noise(t * 0.12 + p.seed)
          stamp(img, p.x + ox(p.z * 0.5), p.y + oy(p.z * 0.5), p.r, 0, 1.55, 0.64, alpha * p.a * soft)
        }
        plain()
        break
      }
      case 'cranes': {
        // Refined folded washi-paper origami cranes with warm sunlit facet, cool shaded fold & crisp crease highlights.
        const shade = mixRgb(c, [86, 94, 124], 0.4)
        const hi = mixRgb(c, WHITE, 0.52)
        const warm = mixRgb(c, [255, 232, 206], 0.3)
        const craneWing = (g: CanvasRenderingContext2D) => {
          const r = UNIT
          const fg = g.createLinearGradient(-r * 0.2, -r * 0.98, r * 0.4, 0)
          fg.addColorStop(0, rgba(hi, 0.96)); fg.addColorStop(1, rgba(warm, 0.88))
          g.fillStyle = fg
          g.beginPath(); g.moveTo(0, 0); g.lineTo(-r * 0.24, -r * 0.98); g.lineTo(r * 0.42, -r * 0.22); g.closePath(); g.fill()
          const bg = g.createLinearGradient(-r * 0.48, -r * 0.2, -r * 0.1, -r * 0.95)
          bg.addColorStop(0, rgba(shade, 0.86)); bg.addColorStop(1, rgba(c, 0.78))
          g.fillStyle = bg
          g.beginPath(); g.moveTo(0, 0); g.lineTo(-r * 0.24, -r * 0.98); g.lineTo(-r * 0.46, -r * 0.16); g.closePath(); g.fill()
          g.strokeStyle = rgba(WHITE, 0.55); g.lineWidth = 0.85
          g.beginPath(); g.moveTo(0, 0); g.lineTo(-r * 0.24, -r * 0.98); g.stroke()
        }
        const craneBody = (g: CanvasRenderingContext2D) => {
          const r = UNIT
          const bg = g.createLinearGradient(-r, -r * 0.4, r, r * 0.2)
          bg.addColorStop(0, rgba(hi, 0.94)); bg.addColorStop(0.55, rgba(warm, 0.92)); bg.addColorStop(1, rgba(c, 0.96))
          g.fillStyle = bg
          g.beginPath()
          g.moveTo(r * 1.0, -r * 0.14)
          g.lineTo(r * 0.72, -r * 0.3)
          g.lineTo(r * 0.3, -r * 0.04)
          g.lineTo(-r * 0.36, -r * 0.06)
          g.lineTo(-r * 0.94, -r * 0.48)
          g.lineTo(-r * 0.56, r * 0.12)
          g.lineTo(r * 0.24, r * 0.16)
          g.lineTo(r * 0.68, -r * 0.14)
          g.closePath(); g.fill()
          g.fillStyle = rgba(shade, 0.64)
          g.beginPath(); g.moveTo(-r * 0.56, r * 0.12); g.lineTo(r * 0.24, r * 0.16); g.lineTo(0, -r * 0.05); g.closePath(); g.fill()
          g.strokeStyle = rgba(WHITE, 0.45); g.lineWidth = 0.75
          g.beginPath(); g.moveTo(-r * 0.94, -r * 0.48); g.lineTo(-r * 0.36, -r * 0.06); g.lineTo(r * 0.72, -r * 0.3); g.stroke()
        }
        const wings = BLUR.map((b, i) => shape(`cw${i}`, b, craneWing))
        const bodies = BLUR.map((b, i) => shape(`cb${i}`, b, craneBody))
        for (const p of particles) {
          const x = p.x + ox(p.z), y = p.y + oy(p.z), f = focus(p.z), a = alpha * p.a * (0.65 + 0.35 * p.z)
          const facingLeft = Math.cos(p.rot) < 0
          const drawRot = facingLeft ? p.rot - Math.PI : p.rot
          const sx = facingLeft ? -1 : 1
          const wingFold = p.lit > 0 ? 0.78 + 0.08 * noise(t * 4 + p.seed) : 0.25 + 0.75 * Math.sin(p.phase * Math.PI)
          stamp(wings[f], x, y, p.r, drawRot, sx, -wingFold * 0.74, a * 0.78)
          stamp(bodies[f], x, y, p.r, drawRot, sx, 1, a)
          stamp(wings[f], x, y, p.r, drawRot, sx, wingFold, a)
        }
        plain()
        break
      }
      case 'custom': {
        const sp = s.sprite
        if (!sp) break
        const dim = sp as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }
        const sw = Number(dim.naturalWidth || dim.width || UNIT * 2)
        const sh = Number(dim.naturalHeight || dim.height || UNIT * 2)
        if (!sw || !sh) break
        const imgs = BLUR.map((b, i) => shape(`cu${i}`, b, g => {
          const sc = (UNIT * 2) / Math.max(sw, sh)
          g.drawImage(sp, (-sw * sc) / 2, (-sh * sc) / 2, sw * sc, sh * sc)
        }))
        const habit = s.habit ?? 'fall'
        for (const p of particles) {
          if (p.wait > 0) continue
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          const img = imgs[focus(p.z)]
          if (habit === 'rise') {
            const a = alpha * p.a
            const r = p.r * (0.76 + 0.24 * Math.max(0, Math.min(1, p.y / h)))
            stamp(img, x, y, r, 0.08 * noise(t * p.f + p.seed * 2) + p.vx * 0.004, 1, 1, a)
          } else if (habit === 'float') {
            const e0 = Math.max(0, Math.min(1, p.age / 2.2, (p.life - p.age) / 2.2)), e = e0 * e0 * (3 - 2 * e0)
            stamp(img, x, y, p.r, p.rot * 0.4, 1, 1, alpha * p.a * e)
          } else {
            const flip = p.life === 1 ? Math.cos(p.turn) : 0.72 + 0.28 * Math.sin(p.phase)
            const tilt = p.life === 1 ? p.rot : 0.45 * Math.sin(p.phase) + 0.1 * noise(t + p.seed)
            stamp(img, x, y, p.r, tilt, Math.sign(flip || 1) * Math.max(0.28, Math.abs(flip)), 1, alpha * p.a)
          }
          plain()
        }
        break
      }
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }

  function applyLean(dt: number): boolean {
    const target = opts.parallaxTarget
    if (!target) return false
    const k = Math.min(1, dt * 4)
    lean.x += (lean.tx - lean.x) * k
    lean.y += (lean.ty - lean.y) * k
    target.style.setProperty('--skin-px', `${lean.x.toFixed(2)}px`)
    target.style.setProperty('--skin-py', `${lean.y.toFixed(2)}px`)
    return Math.abs(lean.tx - lean.x) > 0.05 || Math.abs(lean.ty - lean.y) > 0.05
  }

  function loop(now: number) {
    raf = 0
    if (destroyed || !active) return
    if (last && now + 1e-6 < nextFrame) { raf = requestAnimationFrame(loop); return }
    const dt = last ? Math.min(0.1, (now - last) / 1000) : frameMs / 1000
    // Keep the frame deadline's remainder on displays such as 70 or 144 Hz,
    // while motion uses the real time since the last frame we drew.
    if (!last) nextFrame = now
    nextFrame += (Math.max(0, Math.floor((now - nextFrame + 1e-6) / frameMs)) + 1) * frameMs
    last = now
    t += dt
    const moving = Boolean(current.particles) && !still()
    const leaning = !still() && current.parallax > 0 && applyLean(dt)
    if (moving) { step(dt); draw() }
    else if (leaning && current.particles) draw()
    if (moving || leaning) raf = requestAnimationFrame(loop)
  }

  function kick() {
    if (!raf && active && !destroyed && typeof requestAnimationFrame === 'function') { last = 0; raf = requestAnimationFrame(loop) }
  }

  function onPointer(e: PointerEvent) {
    if (still()) return
    if (opts.parallaxTarget && current.parallax) {
      const max = 4 + current.parallax * 16
      lean.tx = -((e.clientX / (window.innerWidth || 1)) - 0.5) * 2 * max
      lean.ty = -((e.clientY / (window.innerHeight || 1)) - 0.5) * 2 * max * 0.6
      kick()
    }
    if (opts.interactive !== false && current.particles && typeof canvas.getBoundingClientRect === 'function') {
      const rect = canvas.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const nx = ((e.clientX - rect.left) / rect.width) * w
        const ny = ((e.clientY - rect.top) / rect.height) * h
        if (nx >= -40 && nx <= w + 40 && ny >= -40 && ny <= h + 40) {
          if (breeze.lx > -9000) {
            breeze.vx = Math.max(-180, Math.min(180, (nx - breeze.lx) * 3.5))
            breeze.vy = Math.max(-180, Math.min(180, (ny - breeze.ly) * 3.5))
            const mag = Math.hypot(breeze.vx, breeze.vy)
            if (mag > 4) breeze.active = Math.min(1, breeze.active + Math.min(0.6, mag / 140))
          }
          breeze.x = breeze.lx = nx
          breeze.y = breeze.ly = ny
        }
      }
    }
  }
  const listenPointer = typeof window !== 'undefined' && (Boolean(opts.parallaxTarget) || (opts.interactive !== false && !opts.still))
  if (listenPointer) window.addEventListener('pointermove', onPointer, { passive: true })
  const onMotionPref = () => { draw(); kick() }
  reduce?.addEventListener?.('change', onMotionPref)

  // A still frame (less motion, thumbnails) shows the effect a few seconds in, not at its very start.
  t = 3 + Math.random() * 4
  resize()
  kick()

  return {
    update(next: AmbientSpec) {
      const fresh = next.particles?.kind !== current.particles?.kind || next.particles?.habit !== current.particles?.habit
      const reseed = fresh || next.particles?.density !== current.particles?.density
        || next.particles?.size !== current.particles?.size || (next.intensity ?? 1) !== (current.intensity ?? 1)
      current = next
      if (!next.parallax && opts.parallaxTarget) { lean.tx = lean.ty = lean.x = lean.y = 0; opts.parallaxTarget.style.removeProperty('--skin-px'); opts.parallaxTarget.style.removeProperty('--skin-py') }
      if (fresh) { appear = 0; fit() }
      if (reseed) populate()
      draw()
      kick()
    },
    setActive(on: boolean) {
      if (on === active) return
      active = on
      if (on) kick()
      else if (raf) { cancelAnimationFrame(raf); raf = 0 }
    },
    resize,
    destroy() {
      destroyed = true
      if (raf) cancelAnimationFrame(raf)
      if (listenPointer && typeof window !== 'undefined') window.removeEventListener('pointermove', onPointer)
      if (opts.parallaxTarget) {
        opts.parallaxTarget.style.removeProperty('--skin-px')
        opts.parallaxTarget.style.removeProperty('--skin-py')
      }
      reduce?.removeEventListener?.('change', onMotionPref)
      ctx?.clearRect(0, 0, canvas.width, canvas.height)
      sprites.clear()
      ramps.clear()
      auroraSum = null; auroraImg = null
    },
  }
}
