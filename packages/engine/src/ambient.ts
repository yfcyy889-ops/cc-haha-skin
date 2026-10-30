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
 * with the machine: at most ~30 frames a second, a capped particle count, a
 * pixel ratio of at most 1.5, soft glows drawn from small cached sprites
 * rather than a gradient per particle, nothing at all while the window is in
 * the background, and a single still frame when the system asks for less
 * motion.
 *
 * Every kind is drawn in depth: each particle has a distance `z` (0 far, 1
 * near) that sets its size, speed, brightness and — when the picture leans
 * with the pointer — how far it leans with it, so the air reads as a space
 * rather than a flat sheet over the picture.
 */

export type AmbientParticles = {
  kind: string
  density: number
  speed: number
  size: number
  opacity: number
  color: string | null
}

export type AmbientSpec = {
  particles: AmbientParticles | null
  /** 0–1: how far the picture leans toward the pointer. */
  parallax: number
  /** 0–1: a multiplier the person sets in the manager (1 = as the theme says). */
  intensity?: number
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
}

export type Ambient = {
  update(spec: AmbientSpec): void
  setActive(active: boolean): void
  resize(): void
  destroy(): void
}

type RGB = [number, number, number]
type P = {
  x: number; y: number; vx: number; vy: number; r: number; a: number
  phase: number; spin: number; rot: number; life: number; age: number
  /** A per-particle tone, 0.75–1. */
  tone: number
  /** Distance: 0 far … 1 near. */
  z: number
  /** A per-particle variant (shape or tint), 0, 1 or 2. */
  k: number
}

const BASE_COUNT: Record<string, number> = {
  snow: 120, stars: 150, fireflies: 46, petals: 58, rain: 160, bubbles: 32, embers: 72, leaves: 30, sparkles: 34,
  aurora: 3, lanterns: 22, butterflies: 9, bokeh: 26, sunbeams: 4, meteors: 70,
}
const DEFAULT_COLOR: Record<string, string> = {
  snow: '#FFFFFF', stars: '#FFF4D6', fireflies: '#E8F27A', petals: '#F6B8C8', rain: '#C9D8F0', bubbles: '#BFE6F5', embers: '#FFB068', leaves: '#E2A04E', sparkles: '#FFE7A3',
  aurora: '#6FF2C2', lanterns: '#FFB45E', butterflies: '#9FC8FF', bokeh: '#FFD9A0', sunbeams: '#FFF0C8', meteors: '#DCE8FF',
}
/** Kinds whose light adds up where they overlap (drawn with `lighter`). */
const GLOWING = new Set(['stars', 'fireflies', 'embers', 'sparkles', 'aurora', 'bokeh', 'sunbeams', 'meteors'])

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

export function startAmbient(canvas: HTMLCanvasElement, spec: AmbientSpec, opts: AmbientOptions = {}): Ambient {
  const ctx = canvas.getContext('2d')
  let current: AmbientSpec = spec
  let particles: P[] = []
  /** A second set: dust in the sunbeams, the meteors themselves, splashes under the rain. */
  let extra: P[] = []
  let w = 0, h = 0, ratio = 1
  let raf = 0
  let last = 0
  let active = true
  let destroyed = false
  let t = 0
  let shooting: { x: number; y: number; vx: number; vy: number; life: number } | null = null
  let nextShoot = 4
  let nextMeteor = 0.5
  // Parallax: where the picture should lean, and where it is.
  const lean = { tx: 0, ty: 0, x: 0, y: 0 }
  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  const still = () => Boolean(opts.still || reduce?.matches)

  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  const kind = () => current.particles?.kind ?? ''
  const strength = () => Math.max(0, Math.min(1, current.intensity ?? 1))

  /* ── Colours and cached sprites ── */

  let base: RGB = [255, 255, 255]
  let colorKey = ''
  const sprites = new Map<string, HTMLCanvasElement>()
  function setColors() {
    const s = current.particles
    const hex = s ? (s.color ?? DEFAULT_COLOR[s.kind] ?? '#FFFFFF') : '#FFFFFF'
    if (hex === colorKey) return
    colorKey = hex
    base = rgbOf(hex)
    sprites.clear()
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
  /** A defocused light: an even disc with a slightly brighter rim, the way a lens draws it. */
  function disc(c: RGB): HTMLCanvasElement | null {
    const key = `d${c.join(',')}`
    let s = sprites.get(key)
    if (s) return s
    if (typeof document === 'undefined') return null
    s = document.createElement('canvas')
    s.width = s.height = 96
    const g = s.getContext('2d')
    if (!g) return null
    // Mostly even, a faint brighter rim, and an edge that dissolves rather than stops.
    const gr = g.createRadialGradient(48, 48, 0, 48, 48, 48)
    gr.addColorStop(0, rgba(c, 0.26))
    gr.addColorStop(0.62, rgba(c, 0.3))
    gr.addColorStop(0.84, rgba(mixRgb(c, WHITE, 0.18), 0.42))
    gr.addColorStop(0.93, rgba(c, 0.16))
    gr.addColorStop(1, rgba(c, 0))
    g.fillStyle = gr
    g.fillRect(0, 0, 96, 96)
    sprites.set(key, s)
    return s
  }
  /**
   * Broad light (an aurora, sunbeams) is drawn into a quarter-size buffer and laid over the
   * window scaled up: the scaling softens every edge the way haze does, at a sixteenth of the cost.
   */
  let haze: HTMLCanvasElement | null = null
  const HAZE = 0.25
  function hazeCtx(): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null
    const hw = Math.max(1, Math.ceil(w * HAZE)), hh = Math.max(1, Math.ceil(h * HAZE))
    if (!haze) haze = document.createElement('canvas')
    if (haze.width !== hw || haze.height !== hh) { haze.width = hw; haze.height = hh }
    const g = haze.getContext('2d')
    if (!g) return null
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, hw, hh)
    g.setTransform(HAZE, 0, 0, HAZE, 0, 0)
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

  function spawn(p: Partial<P>, anywhere: boolean): P {
    const k = kind()
    const s = current.particles!
    const size = 0.5 + s.size * 1.2
    const speed = 0.25 + s.speed * 1.5
    const z = Math.pow(Math.random(), 1.6) // most far away, a few close
    const near = 0.45 + 0.75 * z
    const x = rnd(0, w)
    const y = anywhere ? rnd(0, h) : -10
    const base: P = { x, y, vx: 0, vy: 0, r: 1, a: 1, phase: rnd(0, Math.PI * 2), spin: rnd(-1, 1), rot: rnd(0, Math.PI * 2), life: 0, age: 0, tone: rnd(0.75, 1), z, k: Math.floor(Math.random() * 3) }
    switch (k) {
      case 'snow':
        base.r = rnd(0.9, 2.2) * size * near * (z > 0.82 ? 1.8 : 1); base.vy = rnd(16, 30) * speed * near; base.vx = rnd(-5, 5); base.a = 0.35 + 0.65 * z
        base.k = z > 0.45 && base.r > 1.8 && Math.random() < 0.45 ? 1 : 0 // 1: a six-armed crystal
        break
      case 'stars':
        base.r = rnd(0.35, 1.4) * size * (0.6 + 0.6 * z); base.a = rnd(0.3, 1); base.y = rnd(0, h * 0.92)
        break
      case 'fireflies':
        base.r = rnd(1.4, 2.6) * size * near; base.rot = rnd(0, Math.PI * 2); base.vx = rnd(8, 16) * speed
        base.y = anywhere ? rnd(h * 0.3, h) : rnd(h * 0.5, h); base.life = rnd(2.5, 5.5)
        break
      case 'petals':
        base.r = rnd(5, 8) * size * near; base.vy = rnd(20, 38) * speed * near; base.vx = rnd(10, 26) * speed * near; base.x = anywhere ? x : rnd(-w * 0.3, w)
        base.a = 0.55 + 0.45 * z
        break
      case 'rain':
        base.r = rnd(10, 22) * size * near; base.vy = rnd(460, 720) * speed * near; base.vx = base.vy * 0.12; base.a = 0.25 + 0.6 * z
        break
      case 'bubbles':
        base.r = rnd(4, 11) * size * near; base.vy = -rnd(12, 28) * speed * near; base.y = anywhere ? rnd(0, h) : h + 14
        break
      case 'embers':
        base.r = rnd(1, 2.3) * size * near; base.vy = -rnd(18, 44) * speed * near; base.vx = rnd(-8, 8); base.y = anywhere ? rnd(h * 0.2, h) : h + 6; base.life = rnd(4, 9)
        break
      case 'leaves':
        base.r = rnd(7, 11) * size * near; base.vy = rnd(18, 34) * speed * near; base.vx = rnd(8, 22) * speed * near; base.x = anywhere ? x : rnd(-w * 0.3, w)
        base.a = 0.6 + 0.4 * z
        break
      case 'sparkles':
        base.r = rnd(2.5, 6) * size * near; base.y = rnd(0, h); base.life = rnd(1.6, 3.6) / speed; base.age = anywhere ? rnd(0, base.life) : 0
        break
      case 'lanterns':
        base.z = Math.random(); base.r = rnd(10, 16) * size * (0.5 + 1.0 * base.z); base.vy = -rnd(9, 16) * speed * (0.5 + 0.6 * base.z); base.vx = rnd(-3, 3)
        base.y = anywhere ? rnd(h * 0.15, h) : h + 30; base.a = 0.45 + 0.55 * base.z
        break
      case 'butterflies':
        base.r = rnd(12, 18) * size * (0.6 + 0.7 * z); base.rot = rnd(0, Math.PI * 2); base.vx = rnd(22, 36) * speed * (0.6 + 0.5 * z)
        base.y = anywhere ? rnd(h * 0.15, h * 0.9) : rnd(h * 0.3, h * 0.9); base.x = anywhere ? x : (Math.random() < 0.5 ? -20 : w + 20)
        base.a = 0.7 + 0.3 * z
        break
      case 'bokeh':
        base.r = rnd(14, 44) * size * (0.6 + 0.8 * z); base.vx = rnd(-6, 6) * speed; base.vy = rnd(-5, 3) * speed; base.a = rnd(0.35, 0.9)
        break
      case 'meteors':
        // The sky behind the shower: faint, still stars.
        base.r = rnd(0.3, 1.1) * (0.6 + 0.5 * z); base.a = rnd(0.2, 0.75); base.y = rnd(0, h * 0.9)
        break
    }
    return Object.assign(base, p)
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
    if (k === 'aurora') {
      // Curtains of light across the upper sky; their number follows the density.
      const n = 2 + Math.round(s.density * 2)
      const shifts = [0, 62, -48, 118]
      for (let i = 0; i < n; i++) {
        particles.push({
          x: 0, y: h * (0.1 + 0.08 * i + rnd(-0.03, 0.03)), vx: rnd(0.6, 1.2), vy: 0, r: h * (0.22 + 0.2 * s.size) * rnd(0.75, 1.1), a: rnd(0.55, 1) / (1 + i * 0.25),
          phase: rnd(0, Math.PI * 2), spin: rnd(0.6, 1.4), rot: rnd(0.0022, 0.0042), life: 0, age: 0, tone: shifts[i % shifts.length], z: 1 - i / n, k: i,
        })
      }
      return
    }
    if (k === 'sunbeams') {
      const n = 3 + Math.round(s.density * 2)
      // All from one side of the sky: down and to the right, or down and to the left.
      const dir = Math.random() < 0.5 ? 1 : -1
      const from = dir > 0 ? rnd(0.04, 0.2) : rnd(0.8, 0.96)
      for (let i = 0; i < n; i++) {
        particles.push({
          x: w * (from + dir * i * rnd(0.09, 0.14)), y: -h * 0.05, vx: dir, vy: 0, r: w * rnd(0.035, 0.075) * (0.7 + 0.6 * s.size), a: rnd(0.45, 1),
          phase: rnd(0, Math.PI * 2), spin: rnd(0.5, 1.2), rot: rnd(0.28, 0.4), life: 0, age: 0, tone: rnd(0.75, 1), z: rnd(0, 1), k: i,
        })
      }
      const motes = Math.round((30 + 70 * s.density) * Math.min(1.5, Math.max(0.4, area)))
      for (let i = 0; i < motes; i++) {
        const z = Math.random()
        extra.push({ x: rnd(0, w), y: rnd(0, h), vx: rnd(-3, 3), vy: rnd(-2, 2), r: rnd(0.5, 1.6) * (0.5 + 0.8 * z) * (0.6 + 0.8 * s.size), a: rnd(0.3, 1), phase: rnd(0, Math.PI * 2), spin: rnd(-1, 1), rot: rnd(0, Math.PI * 2), life: 0, age: 0, tone: 1, z, k: 0 })
      }
      return
    }
    const n = Math.round((BASE_COUNT[k] ?? 60) * amount * Math.min(1.6, Math.max(0.35, area)))
    for (let i = 0; i < Math.min(n, 180); i++) particles.push(spawn({}, true))
    if (k === 'meteors') nextMeteor = 0.4
  }

  function resize() {
    const cw = opts.logicalSize?.w ?? canvas.clientWidth
    const ch = opts.logicalSize?.h ?? canvas.clientHeight
    ratio = Math.min(opts.maxRatio ?? 1.5, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1)
    const nw = Math.max(1, Math.round(cw)), nh = Math.max(1, Math.round(ch))
    const changed = nw !== w || nh !== h
    w = nw; h = nh
    canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio)
    if (changed) populate()
    draw()
  }

  /* ── Motion ── */

  function step(dt: number) {
    const s = current.particles
    if (!s) return
    const k = s.kind
    const sp = 0.25 + s.speed * 1.5
    // A slow gust that comes and goes: falling things lean with it together.
    const gust = Math.sin(t * 0.21) * 0.6 + Math.sin(t * 0.077 + 1.3) * 0.4
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]
      if (k !== 'aurora' && k !== 'sunbeams') p.age += dt
      switch (k) {
        case 'snow':
          p.y += p.vy * dt; p.x += (p.vx + gust * 10 * (0.4 + p.z) + Math.sin(t * 0.8 + p.phase) * 9) * dt; p.rot += p.spin * dt * 0.5
          break
        case 'fireflies': {
          // A smooth wander: the heading turns by two slow waves, never a jitter.
          p.rot += (Math.sin(t * 0.9 + p.phase) * 0.9 + Math.sin(t * 0.37 + p.phase * 2) * 0.7) * dt
          const v = p.vx * (0.5 + 0.5 * s.speed)
          p.x += Math.cos(p.rot) * v * dt; p.y += Math.sin(p.rot) * v * 0.7 * dt
          if (p.x < -24) p.x = w + 24; if (p.x > w + 24) p.x = -24
          if (p.y < h * 0.2) p.rot = Math.PI / 2 - (p.rot - Math.PI / 2) * 0.5
          if (p.y > h + 20) p.y = h * 0.55
          break
        }
        case 'petals':
        case 'leaves':
          p.y += p.vy * dt; p.x += (p.vx + gust * 12 * (0.4 + p.z) + Math.sin(t * 1.1 + p.phase) * 14) * dt; p.rot += p.spin * dt * 1.6
          break
        case 'rain':
          p.y += p.vy * dt; p.x += p.vx * dt
          if (p.y > h + 4 && p.z > 0.55 && extra.length < 24 && Math.random() < 0.6) {
            extra.push({ x: p.x, y: h - rnd(2, 40) * (1 - p.z * 0.5), vx: 0, vy: 0, r: rnd(3, 6) * (0.6 + p.z), a: p.a, phase: 0, spin: 0, rot: 0, life: 0.35, age: 0, tone: 1, z: p.z, k: 0 })
          }
          break
        case 'bubbles':
          p.y += p.vy * dt; p.x += Math.sin(t * 1.4 + p.phase) * 8 * dt
          break
        case 'embers':
          p.y += p.vy * dt; p.x += (p.vx + Math.sin(t * 2 + p.phase) * 7 + gust * 5) * dt
          break
        case 'sparkles':
          p.rot += p.spin * dt * 0.8
          break
        case 'lanterns':
          p.y += p.vy * dt; p.x += (p.vx + Math.sin(t * 0.45 + p.phase) * 4 + gust * 2) * dt
          break
        case 'butterflies': {
          p.rot += (Math.sin(t * 0.7 + p.phase) * 1.1 + Math.sin(t * 1.9 + p.phase * 3) * 0.5) * dt
          // Turn back toward the window when straying out of it.
          if (p.x < -30 && Math.cos(p.rot) < 0) p.rot = Math.PI - p.rot
          if (p.x > w + 30 && Math.cos(p.rot) > 0) p.rot = Math.PI - p.rot
          if ((p.y < h * 0.08 && Math.sin(p.rot) < 0) || (p.y > h * 0.95 && Math.sin(p.rot) > 0)) p.rot = -p.rot
          const v = p.vx
          p.x += Math.cos(p.rot) * v * dt
          p.y += (Math.sin(p.rot) * v * 0.6 + Math.sin(t * 6 + p.phase) * 10) * dt
          break
        }
        case 'bokeh':
          p.x += (p.vx + gust * 2) * dt; p.y += p.vy * dt
          if (p.x < -60) p.x = w + 60; if (p.x > w + 60) p.x = -60
          if (p.y < -60) p.y = h + 60; if (p.y > h + 60) p.y = -60
          break
        case 'aurora':
          p.age += dt * p.vx * (0.25 + s.speed)
          break
        case 'sunbeams':
          p.age += dt * (0.25 + s.speed)
          break
      }
      const out = k === 'bubbles' || k === 'embers' || k === 'lanterns' ? p.y < -40 || (k === 'embers' && p.age > p.life)
        : k === 'sparkles' ? p.age > p.life
        : k === 'stars' || k === 'fireflies' || k === 'bokeh' || k === 'butterflies' || k === 'aurora' || k === 'sunbeams' || k === 'meteors' ? false
        : p.y > h + 24 || p.x > w + 60
      if (out) particles[i] = spawn({}, false)
    }
    // The second set.
    if (k === 'sunbeams') {
      for (const m of extra) {
        m.vx += rnd(-3, 3) * dt; m.vy += rnd(-3, 3) * dt
        m.vx = Math.max(-5, Math.min(5, m.vx)); m.vy = Math.max(-4, Math.min(4, m.vy))
        m.x += (m.vx + gust * 2) * dt * (0.4 + s.speed); m.y += (m.vy - 1.5) * dt * (0.4 + s.speed)
        if (m.x < -10) m.x = w + 10; if (m.x > w + 10) m.x = -10
        if (m.y < -10) m.y = h + 10; if (m.y > h + 10) m.y = -10
      }
    } else if (k === 'rain') {
      for (const m of extra) m.age += dt
      extra = extra.filter(m => m.age < m.life)
    } else if (k === 'meteors') {
      for (const m of extra) { m.age += dt; m.x += m.vx * dt; m.y += m.vy * dt }
      extra = extra.filter(m => m.age < m.life)
      nextMeteor -= dt
      if (nextMeteor <= 0 && extra.length < 7) {
        const ang = rnd(2.35, 2.62) // down and to the left
        const v = rnd(520, 880) * sp
        extra.push({ x: rnd(w * 0.25, w * 1.1), y: rnd(-h * 0.08, h * 0.38), vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, r: rnd(90, 220) * (0.6 + 0.8 * s.size), a: rnd(0.6, 1), phase: 0, spin: 0, rot: ang, life: rnd(0.55, 1.1), age: 0, tone: 1, z: rnd(0.3, 1), k: 0 })
        nextMeteor = rnd(0.4, 2.2) / (0.3 + 1.7 * s.density)
      }
    }
    if (k === 'stars' && s.speed > 0.05) {
      nextShoot -= dt
      if (!shooting && nextShoot <= 0) {
        shooting = { x: rnd(w * 0.1, w * 0.8), y: rnd(0, h * 0.35), vx: rnd(380, 520), vy: rnd(120, 200), life: rnd(0.6, 1) }
        nextShoot = rnd(7, 16) / (0.4 + s.speed)
      }
      if (shooting) { shooting.x += shooting.vx * dt; shooting.y += shooting.vy * dt; shooting.life -= dt; if (shooting.life <= 0) shooting = null }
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
    const alpha = s.opacity * (0.55 + 0.45 * strength())
    const c = base
    const k = s.kind
    // Near things lean further with the picture than far ones.
    const leanOn = Boolean(opts.parallaxTarget) && current.parallax > 0
    const ox = (z: number) => (leanOn ? lean.x * (0.3 + 0.9 * z) : 0)
    const oy = (z: number) => (leanOn ? lean.y * (0.3 + 0.9 * z) : 0)
    ctx.globalCompositeOperation = GLOWING.has(k) ? 'lighter' : 'source-over'

    switch (k) {
      case 'snow': {
        const soft = glow(c, 0.35)
        for (const p of particles) {
          const x = p.x + ox(p.z), y = p.y + oy(p.z), a = alpha * p.a
          if (p.k === 1) {
            // A crystal: six arms with a pair of small branches each, turning slowly.
            ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot)
            ctx.globalAlpha = 1
            ctx.strokeStyle = rgba(c, a * 0.95); ctx.lineWidth = Math.max(0.6, p.r * 0.22); ctx.lineCap = 'round'
            const R = p.r * 2.1
            ctx.beginPath()
            for (let i = 0; i < 6; i++) {
              const an = (i * Math.PI) / 3, ca = Math.cos(an), sa = Math.sin(an)
              ctx.moveTo(0, 0); ctx.lineTo(ca * R, sa * R)
              const bx = ca * R * 0.55, by = sa * R * 0.55, b = R * 0.32
              ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(an + 0.7) * b, by + Math.sin(an + 0.7) * b)
              ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(an - 0.7) * b, by + Math.sin(an - 0.7) * b)
            }
            ctx.stroke(); ctx.restore()
            blit(soft, x, y, p.r * 1.6, a * 0.45)
          } else if (p.z > 0.82) {
            blit(soft, x, y, p.r * 2.4, a * 0.75) // close and out of focus
          } else {
            ctx.globalAlpha = 1
            ctx.fillStyle = rgba(c, a)
            ctx.beginPath(); ctx.arc(x, y, p.r, 0, Math.PI * 2); ctx.fill()
          }
        }
        break
      }
      case 'stars': {
        const tints: RGB[] = [c, mixRgb(c, [176, 202, 255], 0.45), mixRgb(c, [255, 206, 160], 0.4)]
        for (const p of particles) {
          const tw = 0.5 + 0.5 * Math.sin(t * (1.1 + s.speed * 2.4) * (0.7 + p.tone * 0.6) + p.phase)
          const a = alpha * p.a * (0.35 + 0.65 * tw)
          const x = p.x + ox(p.z * 0.3), y = p.y + oy(p.z * 0.3), tint = tints[p.k]
          ctx.globalAlpha = 1
          ctx.fillStyle = rgba(tint, a)
          ctx.beginPath(); ctx.arc(x, y, p.r, 0, Math.PI * 2); ctx.fill()
          if (p.r > 1.05) {
            blit(glow(tint), x, y, p.r * 6, a * 0.55)
            if (p.r > 1.3) {
              // The cross-shaped glint of a bright star, longer as it twinkles.
              const L = p.r * (3 + 3 * tw)
              ctx.globalAlpha = 1
              ctx.fillStyle = rgba(tint, a * 0.7)
              ctx.fillRect(x - L, y - 0.35, L * 2, 0.7); ctx.fillRect(x - 0.35, y - L, 0.7, L * 2)
            }
          }
        }
        if (shooting) {
          const g = ctx.createLinearGradient(shooting.x, shooting.y, shooting.x - shooting.vx * 0.18, shooting.y - shooting.vy * 0.18)
          g.addColorStop(0, rgba(c, alpha * Math.min(1, shooting.life * 2))); g.addColorStop(1, rgba(c, 0))
          ctx.globalAlpha = 1
          ctx.strokeStyle = g; ctx.lineWidth = 1.4
          ctx.beginPath(); ctx.moveTo(shooting.x, shooting.y); ctx.lineTo(shooting.x - shooting.vx * 0.18, shooting.y - shooting.vy * 0.18); ctx.stroke()
          blit(glow(c), shooting.x, shooting.y, 7, alpha * Math.min(1, shooting.life * 2))
        }
        break
      }
      case 'fireflies': {
        const halo = glow(c, 0.7)
        for (const p of particles) {
          // Long dark spells between soft flashes, each its own rhythm.
          const beat = Math.sin(t * (6.2 / p.life) + p.phase)
          const pulse = beat > 0 ? Math.pow(beat, 1.6) : 0
          const a = alpha * (0.22 + 0.78 * pulse) * (0.65 + 0.35 * p.z)
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          blit(halo, x, y, p.r * 12, a * 0.95)
          blit(halo, x, y, p.r * 2.8, a)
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
          const flip = Math.cos(t * 1.3 + p.phase)
          const f = focus(p.z)
          stamp((flip > 0 ? front : back)[f], p.x + ox(p.z), p.y + oy(p.z), p.r, p.rot, 0.3 + 0.7 * Math.abs(flip), 1, alpha * p.a * p.tone * (f === 2 ? 0.75 : 0.88))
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
          const turn = Math.cos(t * 0.9 + p.phase)
          stamp(sets[p.k][turn > 0 ? 0 : 1][focus(p.z)], p.x + ox(p.z), p.y + oy(p.z), p.r, p.rot, 1, 0.22 + 0.78 * Math.abs(turn), alpha * p.a * 0.92)
        }
        plain()
        break
      }
      case 'rain': {
        ctx.globalAlpha = 1
        ctx.lineCap = 'round'
        for (const p of particles) {
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          const tx = x - p.vx * (p.r / p.vy), ty = y - p.r
          if (p.z > 0.5) {
            // Near drops fade along their streak; far ones are plain hairlines.
            const g = ctx.createLinearGradient(x, y, tx, ty)
            g.addColorStop(0, rgba(c, alpha * p.a)); g.addColorStop(1, rgba(c, 0))
            ctx.strokeStyle = g
          } else ctx.strokeStyle = rgba(c, alpha * p.a * 0.7)
          ctx.lineWidth = 0.6 + p.z * 0.9
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke()
        }
        // Small rings where the near drops land.
        for (const m of extra) {
          const f = m.age / m.life
          ctx.strokeStyle = rgba(c, alpha * m.a * (1 - f) * 0.8); ctx.lineWidth = 0.8
          ctx.beginPath(); ctx.ellipse(m.x, m.y, m.r * (0.4 + f * 1.6), m.r * (0.12 + f * 0.45), 0, 0, Math.PI * 2); ctx.stroke()
        }
        break
      }
      case 'bubbles': {
        const other = hueShift(c, 34), third = hueShift(c, -30)
        ctx.globalAlpha = 1
        for (const p of particles) {
          const wob = 1 + Math.sin(t * 2.2 + p.phase) * 0.06
          const x = p.x + ox(p.z), y = p.y + oy(p.z), rx = p.r * wob, ry = p.r / wob
          // A thin film: its rim shifts colour round the bubble, its middle is nearly clear.
          const g = ctx.createLinearGradient(x - rx, y - ry, x + rx, y + ry)
          g.addColorStop(0, rgba(other, alpha * 0.5)); g.addColorStop(0.5, rgba(c, alpha * 0.32)); g.addColorStop(1, rgba(third, alpha * 0.5))
          // Clear in the middle, a little denser towards the rim, the way a film thickens at the edge.
          const film = ctx.createRadialGradient(x, y, 0, x, y, rx)
          film.addColorStop(0, rgba(c, alpha * 0.015)); film.addColorStop(0.75, rgba(c, alpha * 0.05)); film.addColorStop(1, rgba(c, alpha * 0.16))
          ctx.fillStyle = film
          ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill()
          ctx.strokeStyle = g; ctx.lineWidth = 0.7 + p.z * 0.5; ctx.stroke()
          ctx.fillStyle = rgba(WHITE, alpha * 0.5)
          ctx.beginPath(); ctx.ellipse(x - rx * 0.38, y - ry * 0.42, rx * 0.2, ry * 0.1, -0.7, 0, Math.PI * 2); ctx.fill()
          ctx.fillStyle = rgba(WHITE, alpha * 0.18)
          ctx.beginPath(); ctx.ellipse(x + rx * 0.42, y + ry * 0.45, rx * 0.12, ry * 0.06, -0.7, 0, Math.PI * 2); ctx.fill()
        }
        break
      }
      case 'embers': {
        const hot = mixRgb(c, [255, 236, 170], 0.55)
        const halo = glow(c, 0.4)
        for (const p of particles) {
          const fade = Math.max(0, 1 - p.age / p.life)
          const flick = 0.6 + 0.4 * Math.sin(t * 9 + p.phase)
          const a = alpha * fade * flick
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          blit(halo, x, y, p.r * 8, a * 0.9)
          ctx.globalAlpha = 1
          ctx.fillStyle = rgba(hot, a)
          ctx.beginPath(); ctx.arc(x, y, p.r * 0.9, 0, Math.PI * 2); ctx.fill()
        }
        break
      }
      case 'sparkles': {
        const halo = glow(c, 0.6)
        for (const p of particles) {
          const k2 = p.age / p.life
          const a = Math.sin(Math.min(1, Math.max(0, k2)) * Math.PI)
          const r = p.r * (0.4 + 0.6 * a)
          const x = p.x + ox(p.z), y = p.y + oy(p.z)
          blit(halo, x, y, r * 3.4, alpha * a * 0.75)
          ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot)
          ctx.globalAlpha = 1
          ctx.fillStyle = rgba(mixRgb(c, WHITE, 0.35), alpha * a)
          ctx.beginPath()
          for (let i = 0; i < 4; i++) {
            const an = (i * Math.PI) / 2
            ctx.lineTo(Math.cos(an) * r, Math.sin(an) * r)
            ctx.lineTo(Math.cos(an + Math.PI / 4) * r * 0.2, Math.sin(an + Math.PI / 4) * r * 0.2)
          }
          ctx.closePath(); ctx.fill()
          if (p.r > 4.5) {
            // A thin lens flare across the largest.
            ctx.fillStyle = rgba(c, alpha * a * 0.35)
            ctx.fillRect(-r * 3.2, -0.3, r * 6.4, 0.6)
          }
          ctx.restore()
        }
        break
      }
      case 'aurora': {
        // Each curtain: thin vertical strips along a slowly travelling wave, brightest at the
        // lower hem and fading upward, with rays that come and go along it.
        const hz = hazeCtx()
        if (!hz) break
        const step = 1 / HAZE // one buffer pixel per strip
        for (const p of particles) {
          const lower = hueShift(c, p.tone), upper = hueShift(c, p.tone + 70)
          const g = hz.createLinearGradient(0, 0, 0, 1)
          g.addColorStop(0, rgba(upper, 0)); g.addColorStop(0.4, rgba(upper, 0.22)); g.addColorStop(0.78, rgba(lower, 0.72)); g.addColorStop(0.88, rgba(mixRgb(lower, WHITE, 0.25), 0.82)); g.addColorStop(1, rgba(lower, 0))
          hz.fillStyle = g
          const tt = p.age + p.phase
          for (let x = -step; x <= w + step; x += step) {
            const u = x / w
            const y0 = p.y + h * 0.05 * Math.sin(u * 5.2 * p.spin + tt * 0.55) + h * 0.025 * Math.sin(u * 13 - tt * 0.9 + p.phase)
            const hh = p.r * (0.72 + 0.28 * Math.sin(u * 7.3 + tt * 0.35))
            const rays = 0.5 + 0.5 * Math.sin(u * 37 + tt * 1.3 + Math.sin(u * 17 + tt * 0.8) * 2.2)
            const edge = Math.min(1, Math.min(u + 0.05, 1.05 - u) * 5) // fade in at the window's sides
            const a = alpha * p.a * (0.35 + 0.65 * rays) * Math.max(0, edge) * 0.6
            if (a <= 0.004) continue
            hz.globalAlpha = Math.min(1, a)
            hz.setTransform(HAZE, 0, 0, HAZE * hh, HAZE * (x + ox(p.z * 0.4)), HAZE * (y0 - hh * 0.8 + oy(p.z * 0.4)))
            hz.fillRect(0, 0, step * 1.02, 1)
          }
        }
        layHaze()
        break
      }
      case 'sunbeams': {
        // Shafts of light from above, breathing slowly; dust shows where it drifts through them.
        const warm = mixRgb(c, WHITE, 0.2)
        const tilt = (p: P) => -p.vx * p.rot // vx holds the side the light comes from
        const hz = hazeCtx()
        if (hz) {
          for (const p of particles) {
            const breathe = 0.55 + 0.45 * Math.sin(p.age * 0.5 * p.spin + p.phase)
            const len = h * 1.25, half = p.r * (0.85 + 0.15 * breathe)
            hz.save()
            hz.translate(p.x + ox(p.z * 0.3), p.y); hz.rotate(tilt(p))
            const g = hz.createLinearGradient(0, 0, 0, len)
            g.addColorStop(0, rgba(warm, 0.5)); g.addColorStop(0.12, rgba(warm, 0.42)); g.addColorStop(0.45, rgba(c, 0.2)); g.addColorStop(0.8, rgba(c, 0.06)); g.addColorStop(1, rgba(c, 0))
            // Five nested shafts, widest faintest: the light falls off across the beam instead of stopping at an edge.
            for (const [wide, a] of [[2.6, 0.1], [1.9, 0.14], [1.4, 0.18], [1, 0.22], [0.6, 0.26]]) {
              hz.globalAlpha = Math.min(1, alpha * p.a * breathe * a)
              hz.fillStyle = g
              hz.beginPath(); hz.moveTo(-half * 0.45 * wide, 0); hz.lineTo(half * 0.45 * wide, 0); hz.lineTo(half * 1.5 * wide, len); hz.lineTo(-half * 1.5 * wide, len); hz.closePath(); hz.fill()
            }
            hz.restore()
          }
          layHaze()
        }
        const halo = glow(warm, 0.6)
        for (const m of extra) {
          let lit = 0.18
          for (const p of particles) {
            // Distance from the beam's axis, across it.
            const dx = m.x - p.x, dy = m.y - p.y, f = tilt(p)
            const along = -dx * Math.sin(f) + dy * Math.cos(f)
            const across = Math.abs(dx * Math.cos(f) + dy * Math.sin(f))
            const half = p.r * (0.55 + 0.95 * Math.max(0, along) / (h * 1.25))
            if (along > 0 && across < half) lit = Math.max(lit, 1 - across / half)
          }
          const twinkle = 0.6 + 0.4 * Math.sin(t * 2.4 + m.phase)
          blit(halo, m.x + ox(m.z), m.y + oy(m.z), m.r * 3, alpha * m.a * lit * twinkle)
        }
        break
      }
      case 'lanterns': {
        const halo = glow(c, 0.5)
        const body = mixRgb(c, [120, 40, 10], 0.28), flame = mixRgb(c, [255, 240, 190], 0.6)
        // A paper sky lantern: wider at the crown, open at the bottom, lit from inside — brightest low
        // in the middle, the paper darker at its sides and crown, thin ribs showing through.
        const lantern = (g: CanvasRenderingContext2D) => {
          const r = UNIT
          const outline = () => { g.beginPath(); g.moveTo(-r * 0.62, -r * 1.05); g.quadraticCurveTo(0, -r * 1.3, r * 0.62, -r * 1.05); g.lineTo(r * 0.44, r * 0.85); g.quadraticCurveTo(0, r * 0.98, -r * 0.44, r * 0.85); g.closePath() }
          const grd = g.createLinearGradient(0, -r * 1.15, 0, r * 0.95)
          grd.addColorStop(0, rgba(body, 0.95)); grd.addColorStop(0.5, rgba(c, 0.92)); grd.addColorStop(1, rgba(flame, 0.95))
          outline(); g.fillStyle = grd; g.fill()
          g.globalCompositeOperation = 'source-atop'
          const inside = g.createRadialGradient(0, r * 0.55, 0, 0, r * 0.4, r * 1.2)
          inside.addColorStop(0, rgba(flame, 0.55)); inside.addColorStop(1, rgba(flame, 0))
          g.fillStyle = inside; g.fillRect(-r, -r * 1.4, r * 2, r * 2.6)
          const sides = g.createLinearGradient(-r * 0.65, 0, r * 0.65, 0)
          sides.addColorStop(0, rgba(body, 0.5)); sides.addColorStop(0.3, rgba(body, 0)); sides.addColorStop(0.7, rgba(body, 0)); sides.addColorStop(1, rgba(body, 0.5))
          g.fillStyle = sides; g.fillRect(-r, -r * 1.4, r * 2, r * 2.6)
          g.strokeStyle = rgba(body, 0.28); g.lineWidth = 0.9
          g.beginPath()
          for (const u of [-0.5, -0.17, 0.17, 0.5]) { g.moveTo(u * r * 1.1, -r * 1.12); g.lineTo(u * r * 0.82, r * 0.88) }
          for (const v of [-0.4, 0.25]) { g.moveTo(-r * 0.7, v * r); g.lineTo(r * 0.7, v * r) }
          g.stroke()
          g.globalCompositeOperation = 'source-over'
          g.fillStyle = rgba(flame, 0.9)
          g.beginPath(); g.ellipse(0, r * 0.68, r * 0.13, r * 0.2, 0, 0, Math.PI * 2); g.fill()
        }
        const imgs = BLUR.map((b, i) => shape(`ln${i}`, b, lantern))
        for (const p of particles) {
          const flick = 0.82 + 0.18 * Math.sin(t * 7 + p.phase) * Math.sin(t * 3.1 + p.phase * 2)
          const a = alpha * p.a * flick
          const x = p.x + ox(p.z), y = p.y + oy(p.z), r = p.r
          blit(halo, x, y + r * 0.3, r * 5, a * 0.6)
          stamp(imgs[focus(p.z)], x, y, r, Math.sin(t * 0.6 + p.phase) * 0.05, 1, 1, a)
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
          for (const [sx2, sy2, sr] of [[1.16, -0.86, 0.05], [1.12, -0.62, 0.045], [1.02, -0.38, 0.04], [0.78, 0.56, 0.04]]) { g.beginPath(); g.arc(r * sx2, r * sy2, r * sr, 0, Math.PI * 2); g.fill() }
        }
        const wings = BLUR.map((b, i) => shape(`bw${i}`, b, wing))
        for (const p of particles) {
          const x = p.x + ox(p.z), y = p.y + oy(p.z), r = p.r, a = alpha * p.a * 0.9
          // A flap is quick going down and slower coming up; the wings never quite close.
          const ph = (t * (1.5 + p.tone) + p.phase / (Math.PI * 2)) % 1
          const flap = 0.16 + 0.84 * (ph < 0.4 ? 1 - ph / 0.4 : (ph - 0.4) / 0.6)
          const img = wings[focus(p.z)], rot = p.rot + Math.PI / 2
          stamp(img, x, y, r, rot, flap, 1, a)
          stamp(img, x, y, r, rot, -flap, 1, a)
          plain()
          ctx.save(); ctx.translate(x, y); ctx.rotate(rot)
          ctx.globalAlpha = a
          ctx.fillStyle = rgba(body, 1)
          ctx.beginPath(); ctx.ellipse(0, r * 0.12, r * 0.07, r * 0.48, 0, 0, Math.PI * 2); ctx.fill()
          ctx.strokeStyle = rgba(body, 0.8); ctx.lineWidth = Math.max(0.5, r * 0.035)
          ctx.beginPath(); ctx.moveTo(0, -r * 0.3); ctx.quadraticCurveTo(-r * 0.12, -r * 0.62, -r * 0.24, -r * 0.72); ctx.moveTo(0, -r * 0.3); ctx.quadraticCurveTo(r * 0.12, -r * 0.62, r * 0.24, -r * 0.72); ctx.stroke()
          ctx.restore()
        }
        break
      }
      case 'bokeh': {
        // Close neighbours of the colour only: a lens never makes green discs out of warm light.
        const tones = [disc(c), disc(mixRgb(c, [255, 238, 214], 0.4)), disc(hueShift(c, 10))]
        for (const p of particles) {
          const breathe = 0.65 + 0.35 * Math.sin(t * 0.5 * p.tone + p.phase)
          blit(tones[p.k], p.x + ox(p.z), p.y + oy(p.z), p.r, alpha * p.a * breathe * (0.45 + 0.35 * (1 - p.z)))
        }
        break
      }
      case 'meteors': {
        for (const p of particles) {
          const tw = 0.6 + 0.4 * Math.sin(t * 1.4 * p.tone + p.phase)
          ctx.globalAlpha = 1
          ctx.fillStyle = rgba(c, alpha * p.a * tw * 0.8)
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill()
        }
        const head = glow(c, 0.8)
        for (const m of extra) {
          const f = m.age / m.life
          const a = alpha * m.a * Math.sin(Math.min(1, f) * Math.PI)
          const len = m.r * (0.4 + 0.6 * Math.min(1, f * 3))
          const tx = m.x - Math.cos(m.rot) * len, ty = m.y - Math.sin(m.rot) * len
          const g = ctx.createLinearGradient(m.x, m.y, tx, ty)
          g.addColorStop(0, rgba(mixRgb(c, WHITE, 0.5), a)); g.addColorStop(0.25, rgba(c, a * 0.55)); g.addColorStop(1, rgba(c, 0))
          ctx.globalAlpha = 1
          ctx.strokeStyle = g; ctx.lineCap = 'round'
          ctx.lineWidth = 2.6 * (0.5 + m.z * 0.6)
          ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke()
          ctx.lineWidth = 0.9
          ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke()
          blit(head, m.x, m.y, 9 * (0.6 + m.z * 0.6), a)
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
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.033
    if (now - last < 31) { raf = requestAnimationFrame(loop); return }
    last = now
    t += dt
    const moving = Boolean(current.particles) && !still()
    const leaning = !still() && current.parallax > 0 && applyLean(dt)
    if (moving) { step(dt); draw() }
    else if (leaning && current.particles) draw()
    if (moving || leaning) raf = requestAnimationFrame(loop)
  }

  function kick() {
    if (!raf && active && !destroyed) { last = 0; raf = requestAnimationFrame(loop) }
  }

  function onPointer(e: PointerEvent) {
    if (!current.parallax || still()) return
    const max = 4 + current.parallax * 16
    lean.tx = -((e.clientX / (window.innerWidth || 1)) - 0.5) * 2 * max
    lean.ty = -((e.clientY / (window.innerHeight || 1)) - 0.5) * 2 * max * 0.6
    kick()
  }
  if (opts.parallaxTarget && typeof window !== 'undefined') window.addEventListener('pointermove', onPointer, { passive: true })
  const onMotionPref = () => { draw(); kick() }
  reduce?.addEventListener?.('change', onMotionPref)

  // A still frame (less motion, thumbnails) shows the effect a few seconds in, not at its very start.
  t = 3 + Math.random() * 4
  resize()
  kick()

  return {
    update(next: AmbientSpec) {
      const reseed = next.particles?.kind !== current.particles?.kind || next.particles?.density !== current.particles?.density
        || next.particles?.size !== current.particles?.size || (next.intensity ?? 1) !== (current.intensity ?? 1)
      current = next
      if (!next.parallax && opts.parallaxTarget) { lean.tx = lean.ty = lean.x = lean.y = 0; opts.parallaxTarget.style.removeProperty('--skin-px'); opts.parallaxTarget.style.removeProperty('--skin-py') }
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
      if (opts.parallaxTarget) {
        window.removeEventListener('pointermove', onPointer)
        opts.parallaxTarget.style.removeProperty('--skin-px')
        opts.parallaxTarget.style.removeProperty('--skin-py')
      }
      reduce?.removeEventListener?.('change', onMotionPref)
      ctx?.clearRect(0, 0, canvas.width, canvas.height)
      sprites.clear()
    },
  }
}
