/**
 * The moving part of a theme, drawn on a canvas behind cc-haha's surfaces:
 * snow, stars, fireflies, petals, rain, bubbles, embers, leaves or sparkles,
 * and the picture leaning toward the pointer (parallax, through two CSS
 * custom properties the stylesheet reads).
 *
 * Shared, as plain browser code with no imports, by the manager (which puts
 * it into cc-haha's window as it is) and by the site's preview. It is careful
 * with the machine: at most ~30 frames a second, a capped particle count, a
 * pixel ratio of at most 1.5, nothing at all while the window is in the
 * background, and a single still frame when the system asks for less motion.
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

type P = { x: number; y: number; vx: number; vy: number; r: number; a: number; phase: number; spin: number; rot: number; life: number; age: number; tone: number }

const BASE_COUNT: Record<string, number> = { snow: 110, stars: 140, fireflies: 34, petals: 40, rain: 150, bubbles: 30, embers: 56, leaves: 22, sparkles: 34 }
const DEFAULT_COLOR: Record<string, string> = {
  snow: '#FFFFFF', stars: '#FFF4D6', fireflies: '#E8F27A', petals: '#F6B8C8', rain: '#C9D8F0', bubbles: '#BFE6F5', embers: '#FFB068', leaves: '#E2A04E', sparkles: '#FFE7A3',
}

function rgbOf(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  const n = m ? parseInt(m[1], 16) : 0xffffff
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function startAmbient(canvas: HTMLCanvasElement, spec: AmbientSpec, opts: AmbientOptions = {}): Ambient {
  const ctx = canvas.getContext('2d')
  let current: AmbientSpec = spec
  let particles: P[] = []
  let w = 0, h = 0, ratio = 1
  let raf = 0
  let last = 0
  let active = true
  let destroyed = false
  let t = 0
  let shooting: { x: number; y: number; vx: number; vy: number; life: number } | null = null
  let nextShoot = 4
  // Parallax: where the picture should lean, and where it is.
  const lean = { tx: 0, ty: 0, x: 0, y: 0 }
  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  const still = () => Boolean(opts.still || reduce?.matches)

  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  const kind = () => current.particles?.kind ?? ''
  const strength = () => Math.max(0, Math.min(1, current.intensity ?? 1))

  function spawn(p: Partial<P>, anywhere: boolean): P {
    const k = kind()
    const s = current.particles!
    const size = 0.5 + s.size * 1.2
    const speed = 0.25 + s.speed * 1.5
    const x = rnd(0, w)
    let y = anywhere ? rnd(0, h) : -10
    const base: P = { x, y, vx: 0, vy: 0, r: 1, a: 1, phase: rnd(0, Math.PI * 2), spin: rnd(-1, 1), rot: rnd(0, Math.PI * 2), life: 0, age: 0, tone: rnd(0.75, 1) }
    switch (k) {
      case 'snow': base.r = rnd(0.8, 2.6) * size; base.vy = rnd(14, 34) * speed; base.vx = rnd(-6, 6); base.a = rnd(0.45, 1); break
      case 'stars': base.r = rnd(0.4, 1.5) * size; base.a = rnd(0.35, 1); y = rnd(0, h); base.y = y; break
      case 'fireflies': base.r = rnd(1.2, 2.4) * size; base.vx = rnd(-10, 10) * speed; base.vy = rnd(-8, 8) * speed; base.y = anywhere ? rnd(h * 0.25, h) : rnd(h * 0.4, h); break
      case 'petals': base.r = rnd(3.5, 6.5) * size; base.vy = rnd(22, 44) * speed; base.vx = rnd(10, 28) * speed; base.x = anywhere ? x : rnd(-w * 0.3, w); break
      case 'rain': base.r = rnd(9, 20) * size; base.vy = rnd(420, 700) * speed; base.vx = base.vy * 0.12; base.a = rnd(0.35, 0.9); break
      case 'bubbles': base.r = rnd(3, 9) * size; base.vy = -rnd(12, 30) * speed; base.y = anywhere ? rnd(0, h) : h + 12; break
      case 'embers': base.r = rnd(0.8, 2) * size; base.vy = -rnd(16, 42) * speed; base.vx = rnd(-8, 8); base.y = anywhere ? rnd(h * 0.2, h) : h + 6; base.life = rnd(4, 9); break
      case 'leaves': base.r = rnd(5, 9) * size; base.vy = rnd(18, 36) * speed; base.vx = rnd(8, 22) * speed; base.x = anywhere ? x : rnd(-w * 0.3, w); break
      case 'sparkles': base.r = rnd(2.5, 6) * size; base.y = rnd(0, h); base.life = rnd(1.6, 3.6) / speed; base.age = anywhere ? rnd(0, base.life) : 0; break
    }
    return Object.assign(base, p)
  }

  function populate() {
    particles = []
    const s = current.particles
    if (!s || !w || !h) return
    const area = (w * h) / (1440 * 900)
    const n = Math.round((BASE_COUNT[s.kind] ?? 60) * (0.15 + s.density * 0.85) * Math.min(1.6, Math.max(0.35, area)) * (0.35 + 0.65 * strength()))
    for (let i = 0; i < Math.min(n, 180); i++) particles.push(spawn({}, true))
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

  function step(dt: number) {
    const s = current.particles
    if (!s) return
    const k = s.kind
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]
      p.age += dt
      switch (k) {
        case 'snow':
          p.y += p.vy * dt; p.x += (p.vx + Math.sin(t * 0.8 + p.phase) * 10) * dt
          break
        case 'stars':
          break
        case 'fireflies':
          p.vx += rnd(-14, 14) * dt; p.vy += rnd(-14, 14) * dt
          p.vx = Math.max(-16, Math.min(16, p.vx)); p.vy = Math.max(-14, Math.min(14, p.vy))
          p.x += p.vx * dt * (0.4 + s.speed); p.y += p.vy * dt * (0.4 + s.speed)
          if (p.x < -20) p.x = w + 20; if (p.x > w + 20) p.x = -20
          if (p.y < h * 0.15) p.vy += 6 * dt; if (p.y > h + 20) p.y = h * 0.5
          break
        case 'petals':
        case 'leaves':
          p.y += p.vy * dt; p.x += (p.vx + Math.sin(t * 1.1 + p.phase) * 14) * dt; p.rot += p.spin * dt * 1.6
          break
        case 'rain':
          p.y += p.vy * dt; p.x += p.vx * dt
          break
        case 'bubbles':
          p.y += p.vy * dt; p.x += Math.sin(t * 1.4 + p.phase) * 8 * dt
          break
        case 'embers':
          p.y += p.vy * dt; p.x += (p.vx + Math.sin(t * 2 + p.phase) * 6) * dt
          break
        case 'sparkles':
          p.rot += p.spin * dt * 0.8
          break
      }
      const out = k === 'bubbles' || k === 'embers' ? p.y < -20 || (k === 'embers' && p.age > p.life)
        : k === 'sparkles' ? p.age > p.life
        : k === 'stars' || k === 'fireflies' ? false
        : p.y > h + 24 || p.x > w + 60
      if (out) particles[i] = spawn({}, false)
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

  function draw() {
    if (!ctx) return
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const s = current.particles
    if (!s) return
    const [cr, cg, cb] = rgbOf(s.color ?? DEFAULT_COLOR[s.kind] ?? '#FFFFFF')
    const alpha = s.opacity * (0.55 + 0.45 * strength())
    const col = (a: number) => `rgba(${cr}, ${cg}, ${cb}, ${Math.max(0, Math.min(1, a))})`
    const k = s.kind
    for (const p of particles) {
      switch (k) {
        case 'snow': {
          ctx.fillStyle = col(alpha * p.a)
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill()
          break
        }
        case 'stars': {
          const tw = 0.55 + 0.45 * Math.sin(t * (1.2 + s.speed * 2.4) + p.phase)
          ctx.fillStyle = col(alpha * p.a * tw)
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill()
          if (p.r > 1.3) { ctx.fillRect(p.x - p.r * 2.4, p.y - 0.3, p.r * 4.8, 0.6); ctx.fillRect(p.x - 0.3, p.y - p.r * 2.4, 0.6, p.r * 4.8) }
          break
        }
        case 'fireflies': {
          const pulse = 0.35 + 0.65 * Math.max(0, Math.sin(t * 1.6 + p.phase))
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 5)
          g.addColorStop(0, col(alpha * pulse)); g.addColorStop(0.3, col(alpha * pulse * 0.45)); g.addColorStop(1, col(0))
          ctx.fillStyle = g
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 5, 0, Math.PI * 2); ctx.fill()
          break
        }
        case 'petals': {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.cos(t * 1.3 + p.phase)))
          ctx.fillStyle = col(alpha * p.tone)
          ctx.beginPath(); ctx.moveTo(0, -p.r); ctx.quadraticCurveTo(p.r * 0.95, -p.r * 0.2, 0, p.r); ctx.quadraticCurveTo(-p.r * 0.95, -p.r * 0.2, 0, -p.r); ctx.fill()
          ctx.restore()
          break
        }
        case 'leaves': {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(t * 0.9 + p.phase))
          ctx.fillStyle = col(alpha * p.tone)
          ctx.beginPath(); ctx.moveTo(-p.r, 0); ctx.quadraticCurveTo(0, -p.r * 0.75, p.r, 0); ctx.quadraticCurveTo(0, p.r * 0.75, -p.r, 0); ctx.fill()
          ctx.strokeStyle = col(alpha * 0.5); ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(-p.r, 0); ctx.lineTo(p.r, 0); ctx.stroke()
          ctx.restore()
          break
        }
        case 'rain': {
          ctx.strokeStyle = col(alpha * p.a); ctx.lineWidth = 1
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * (p.r / p.vy), p.y - p.r); ctx.stroke()
          break
        }
        case 'bubbles': {
          ctx.strokeStyle = col(alpha * 0.9); ctx.lineWidth = 1
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.stroke()
          ctx.fillStyle = col(alpha * 0.5)
          ctx.beginPath(); ctx.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.22, 0, Math.PI * 2); ctx.fill()
          break
        }
        case 'embers': {
          const fade = Math.max(0, 1 - p.age / p.life)
          const flick = 0.6 + 0.4 * Math.sin(t * 9 + p.phase)
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.2)
          g.addColorStop(0, col(alpha * fade * flick)); g.addColorStop(1, col(0))
          ctx.fillStyle = g
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3.2, 0, Math.PI * 2); ctx.fill()
          break
        }
        case 'sparkles': {
          const k2 = p.age / p.life
          const a = Math.sin(Math.min(1, Math.max(0, k2)) * Math.PI)
          const r = p.r * (0.4 + 0.6 * a)
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot)
          ctx.fillStyle = col(alpha * a)
          ctx.beginPath()
          for (let i = 0; i < 4; i++) {
            const an = (i * Math.PI) / 2
            ctx.lineTo(Math.cos(an) * r, Math.sin(an) * r)
            ctx.lineTo(Math.cos(an + Math.PI / 4) * r * 0.22, Math.sin(an + Math.PI / 4) * r * 0.22)
          }
          ctx.closePath(); ctx.fill()
          ctx.restore()
          break
        }
      }
    }
    if (shooting) {
      const g = ctx.createLinearGradient(shooting.x, shooting.y, shooting.x - shooting.vx * 0.18, shooting.y - shooting.vy * 0.18)
      g.addColorStop(0, col(alpha * Math.min(1, shooting.life * 2))); g.addColorStop(1, col(0))
      ctx.strokeStyle = g; ctx.lineWidth = 1.4
      ctx.beginPath(); ctx.moveTo(shooting.x, shooting.y); ctx.lineTo(shooting.x - shooting.vx * 0.18, shooting.y - shooting.vy * 0.18); ctx.stroke()
    }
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
    if (moving) { step(dt); draw() }
    const leaning = !still() && current.parallax > 0 && applyLean(dt)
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

  resize()
  kick()

  return {
    update(next: AmbientSpec) {
      const reseed = next.particles?.kind !== current.particles?.kind || next.particles?.density !== current.particles?.density || (next.intensity ?? 1) !== (current.intensity ?? 1)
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
    },
  }
}
