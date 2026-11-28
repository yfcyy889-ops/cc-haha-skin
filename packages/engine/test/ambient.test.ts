import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { CUSTOM_PARTICLE_DEFAULTS, PARTICLE_DEFAULTS, PARTICLE_HABITS, PARTICLE_KINDS, startAmbient, type AmbientSpec } from '../src/index.ts'

/**
 * The effects run in a browser, on a canvas. Here they run against a canvas
 * that only writes down what was asked of it, with the clock in the test's
 * hands, so two minutes of every effect take a moment and anything that
 * drifts off to infinity, divides by nothing or quietly empties the sky shows.
 */

type Call = { name: string; args: unknown[] }

function fakeContext(calls: Call[]) {
  const store: Record<string, unknown> = {}
  const gradient = { addColorStop() {} }
  return new Proxy(store, {
    get(target, key) {
      if (typeof key !== 'string') return undefined
      if (key in target) return target[key]
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return (...args: unknown[]) => { calls.push({ name: key, args }); return gradient }
      if (key === 'createImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
      return (...args: unknown[]) => { calls.push({ name: key, args }) }
    },
    set(target, key, value) { target[key as string] = value; return true },
  })
}

function fakeCanvas(calls: Call[], w = 1280, h = 720) {
  const ctx = fakeContext(calls)
  return { width: 0, height: 0, clientWidth: w, clientHeight: h, getContext: () => ctx } as unknown as HTMLCanvasElement
}

/** Calls that put something on the canvas. */
const PAINTS = new Set(['drawImage', 'fill', 'stroke', 'fillRect', 'putImageData'])
const spec = (kind: string, over: Partial<NonNullable<AmbientSpec['particles']>> = {}): AmbientSpec => {
  const d = PARTICLE_DEFAULTS[kind as keyof typeof PARTICLE_DEFAULTS]
  return { particles: { kind, density: d.density, speed: d.speed, size: d.size, opacity: d.opacity, color: null, ...over }, parallax: 0 }
}

describe('ambient effects', () => {
  const real: Record<string, unknown> = {}
  let frames: Array<(now: number) => void> = []
  let now = 0
  /** Let `seconds` pass, the display refreshing `hz` times a second. */
  const run = (seconds: number, hz = 60) => {
    for (let i = 0; i < seconds * hz; i++) {
      now += 1000 / hz
      const due = frames; frames = []
      for (const f of due) f(now)
    }
  }

  beforeEach(() => {
    frames = []; now = 1000
    const g = globalThis as Record<string, unknown>
    for (const k of ['requestAnimationFrame', 'cancelAnimationFrame', 'document', 'matchMedia']) real[k] = g[k]
    g.requestAnimationFrame = (f: (now: number) => void) => { frames.push(f); return frames.length }
    g.cancelAnimationFrame = () => { frames = [] }
    // Sprites and the haze buffer are canvases too; what is drawn into those is not kept.
    const sink = { push() {} } as unknown as Call[]
    g.document = { createElement: () => fakeCanvas(sink, 64, 64) }
    g.matchMedia = undefined
  })
  afterEach(() => {
    const g = globalThis as Record<string, unknown>
    for (const [k, v] of Object.entries(real)) { if (v === undefined) delete g[k]; else g[k] = v }
  })

  for (const kind of PARTICLE_KINDS) {
    it(`${kind}: two minutes without a bad number, and still something in the air at the end`, () => {
      const calls: Call[] = []
      const fx = startAmbient(fakeCanvas(calls), spec(kind))
      run(110)
      calls.length = 0
      run(10)
      const bad = calls.find(c => c.args.some(a => typeof a === 'number' && !Number.isFinite(a)))
      assert.equal(bad, undefined, `${kind}: ${bad?.name}(${bad?.args.join(', ')})`)
      const painted = calls.filter(c => PAINTS.has(c.name)).length
      // Ten seconds at 30 frames a second, and every frame puts something on the canvas
      // (an aurora is one picture a frame: it is drawn into a small buffer and laid over).
      assert.ok(painted >= 280, `${kind} painted ${painted} times in its last ten seconds`)
      fx.destroy()
    })
  }

  it('aurora: puts light on a canvas a third of the window\'s size, and none of it below the curtains', () => {
    const calls: Call[] = []
    const canvas = fakeCanvas(calls, 1200, 600)
    const fx = startAmbient(canvas, spec('aurora'))
    run(3)
    assert.deepEqual([canvas.width, canvas.height], [400, 200])
    const put = calls.findLast(c => c.name === 'putImageData')
    assert.ok(put, 'the aurora is put on the canvas as one image')
    const data = (put.args[0] as { data: Uint8ClampedArray }).data
    const lit = (from: number, to: number) => { let n = 0; for (let r = from; r < to; r++) for (let x = 0; x < 400; x++) if (data[(r * 400 + x) * 4 + 3] > 8) n++; return n }
    assert.ok(lit(0, 120) > 2000, `lit pixels in the upper sky: ${lit(0, 120)}`)
    assert.equal(lit(170, 200), 0, 'nothing along the bottom of the window')
    // Another kind takes the canvas back to the screen's own size.
    fx.update(spec('snow'))
    assert.deepEqual([canvas.width, canvas.height], [1200, 600])
    fx.destroy()
  })

  it('draws at most 30 frames a second unless asked for more', () => {
    const count = (maxFps?: number) => {
      const calls: Call[] = []
      const fx = startAmbient(fakeCanvas(calls), spec('snow'), maxFps ? { maxFps } : {})
      run(1) // the first second includes the start
      calls.length = 0
      run(4)
      fx.destroy()
      return calls.filter(c => c.name === 'clearRect').length / 4
    }
    const usual = count(), smooth = count(60)
    assert.ok(usual > 27 && usual <= 31, `default: ${usual} frames a second`)
    assert.ok(smooth > 55 && smooth <= 61, `maxFps 60: ${smooth} frames a second`)
  })

  it('keeps the requested frame rate on displays with a different refresh rate', () => {
    for (const hz of [70, 75, 144]) {
      frames = []; now = 1000
      const calls: Call[] = []
      const fx = startAmbient(fakeCanvas(calls), spec('snow'), { maxFps: 60 })
      try {
        run(1, hz)
        calls.length = 0
        run(4, hz)
        const painted = calls.filter(c => c.name === 'clearRect').length
        assert.ok(painted >= 239 && painted <= 241, `${hz} Hz display: ${painted} frames in four seconds, expected 240`)
      } finally { fx.destroy() }
    }
  })

  it('shows one still frame, with the effect already in the air, when asked for less motion', () => {
    for (const kind of PARTICLE_KINDS) {
      const calls: Call[] = []
      const fx = startAmbient(fakeCanvas(calls), spec(kind), { still: true })
      const first = calls.filter(c => PAINTS.has(c.name)).length
      assert.ok(first > 0, `${kind}: nothing in the still frame`)
      calls.length = 0
      run(2)
      assert.equal(calls.filter(c => c.name === 'clearRect').length, 0, `${kind}: kept drawing`)
      fx.destroy()
    }
  })

  it('stops when paused or destroyed, and picks up again', () => {
    const calls: Call[] = []
    const fx = startAmbient(fakeCanvas(calls), spec('petals'))
    run(1)
    fx.setActive(false)
    calls.length = 0
    run(2)
    assert.equal(calls.length, 0, 'drew while paused')
    fx.setActive(true)
    run(1)
    assert.ok(calls.some(c => c.name === 'clearRect'), 'did not resume')
    fx.destroy()
    calls.length = 0
    run(1)
    assert.equal(calls.length, 0, 'drew after destroy')
  })

  it('takes a new kind, density and size without restarting, and no particles at all', () => {
    const calls: Call[] = []
    const fx = startAmbient(fakeCanvas(calls), spec('rain'))
    run(2)
    for (const kind of ['aurora', 'sunbeams', 'meteors', 'fireflies']) {
      fx.update(spec(kind, { density: 1, size: 1, speed: 1 }))
      calls.length = 0
      run(3)
      assert.ok(calls.some(c => PAINTS.has(c.name)), `${kind} after an update`)
      assert.equal(calls.find(c => c.args.some(a => typeof a === 'number' && !Number.isFinite(a))), undefined, kind)
    }
    fx.update({ particles: null, parallax: 0 })
    calls.length = 0
    run(1)
    assert.equal(calls.filter(c => PAINTS.has(c.name)).length, 0)
    fx.destroy()
  })

  it('changes firefly speed immediately without resetting their positions', () => {
    const random = Math.random
    const displacement = (speed: number) => {
      let seed = 123456789
      Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
      frames = []; now = 1000
      const calls: Call[] = []
      const fx = startAmbient(fakeCanvas(calls), spec('fireflies', { speed: 0.5 }))
      const firstX = () => {
        const frame = calls.slice(calls.findLastIndex(c => c.name === 'clearRect'))
        const glow = frame.find(c => c.name === 'drawImage')
        assert.ok(glow, 'a firefly is visible')
        return Number(glow.args[1]) + Number(glow.args[3]) / 2
      }
      try {
        run(2)
        const before = firstX()
        calls.length = 0
        fx.update(spec('fireflies', { speed }))
        assert.equal(firstX(), before, 'changing speed does not respawn the fireflies')
        calls.length = 0
        run(1 / 60)
        return firstX() - before
      } finally { fx.destroy() }
    }
    try {
      const slow = displacement(0), fast = displacement(1)
      assert.ok(Math.abs(slow) > 0.001, 'speed zero still moves slowly')
      assert.ok(Math.abs(fast - slow * 2.8) < 1e-8, 'the next frame uses the selected speed, from 0.5 to 1.4 times the base pace')
    } finally { Math.random = random }
  })

  it('negative wind direction moves petals leftward on average', () => {
    const random = Math.random
    const meanVelX = (direction: number) => {
      let seed = 987654321
      Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
      frames = []; now = 1000
      const calls: Call[] = []
      const s = { ...spec('petals', { density: 0.8, speed: 0.5 }), wind: { strength: 0.8, direction } }
      const fx = startAmbient(fakeCanvas(calls), s)
      try {
        run(1) // let vx settle into the wind
        calls.length = 0
        run(2)
        // Split recorded calls by clearRect into rendered frames, extract petal x positions from setTransform.
        const perFrame: number[][] = []
        for (const c of calls) {
          if (c.name === 'clearRect') perFrame.push([])
          else if (c.name === 'setTransform' && perFrame.length && (Number(c.args[4]) !== 0 || Number(c.args[5]) !== 0)) {
            perFrame[perFrame.length - 1].push(Number(c.args[4]))
          }
        }
        let sum = 0, count = 0
        for (let f = 1; f < perFrame.length; f++) {
          const prev = perFrame[f - 1], curr = perFrame[f]
          if (prev.length !== curr.length || prev.length < 5) continue
          for (let i = 0; i < curr.length; i++) {
            const dx = curr[i] - prev[i]
            if (Math.abs(dx) < 30) { sum += dx; count++ }
          }
        }
        assert.ok(count >= 20, `expected matched petal steps, got ${count}`)
        return sum / count
      } finally { fx.destroy() }
    }
    try {
      const left = meanVelX(-1)
      const right = meanVelX(1)
      assert.ok(left < -0.5, `expected negative per-frame x drift for direction -1, got ${left}`)
      assert.ok(right > 0.5, `expected positive per-frame x drift for direction +1, got ${right}`)
    } finally { Math.random = random }
  })

  for (const habit of PARTICLE_HABITS) {
    it(`custom sprite (${habit}): two minutes without bad numbers, renders every frame and respects still mode`, () => {
      const sprite = { width: 64, height: 64, naturalWidth: 64, naturalHeight: 64 } as unknown as CanvasImageSource
      const calls: Call[] = []
      const d = CUSTOM_PARTICLE_DEFAULTS
      const customSpec: AmbientSpec = {
        particles: { kind: 'custom', sprite, habit, density: d.density, speed: d.speed, size: d.size, opacity: d.opacity, color: null },
        wind: { strength: 0.7, direction: 0.4 },
        parallax: 0,
      }
      const fx = startAmbient(fakeCanvas(calls), customSpec)
      run(110)
      calls.length = 0
      run(10)
      const bad = calls.find(c => c.args.some(a => typeof a === 'number' && !Number.isFinite(a)))
      assert.equal(bad, undefined, `custom ${habit}: ${bad?.name}(${bad?.args.join(', ')})`)
      const painted = calls.filter(c => PAINTS.has(c.name)).length
      assert.ok(painted >= 280, `custom ${habit} painted ${painted} times in its last ten seconds`)
      fx.destroy()

      const stillCalls: Call[] = []
      const stillFx = startAmbient(fakeCanvas(stillCalls), customSpec, { still: true })
      assert.ok(stillCalls.filter(c => PAINTS.has(c.name)).length > 0, `custom ${habit}: nothing in still frame`)
      stillFx.destroy()
    })
  }

  it('adapts default colours and compositing cleanly for light themes without breaking any effect', () => {
    for (const kind of ['snow', 'stars', 'rain', 'bubbles', 'bokeh', 'mist', 'ripples', 'feathers', 'clouds', 'cranes', 'lanterns']) {
      const calls: Call[] = []
      const fx = startAmbient(fakeCanvas(calls), { ...spec(kind), tone: 'light' })
      run(3)
      const bad = calls.find(c => c.args.some(a => typeof a === 'number' && !Number.isFinite(a)))
      assert.equal(bad, undefined, `light ${kind}: bad number`)
      assert.ok(calls.some(c => PAINTS.has(c.name)), `light ${kind}: painted`)
      fx.destroy()
    }
  })

  it('pointer swirl never permanently drains falling or rising particles off-screen', () => {
    const g = globalThis as Record<string, unknown>
    const prevWindow = g.window
    const listeners = new Map<string, Set<(e: PointerEvent) => void>>()
    g.window = {
      innerWidth: 1280,
      innerHeight: 720,
      addEventListener(type: string, fn: (e: PointerEvent) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      },
      removeEventListener(type: string, fn: (e: PointerEvent) => void) {
        listeners.get(type)?.delete(fn)
      },
    }
    try {
      for (const kind of ['snow', 'petals', 'bubbles', 'feathers'] as const) {
        const calls: Call[] = []
        const canvas = Object.assign(fakeCanvas(calls, 1280, 720), {
          getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
        }) as unknown as HTMLCanvasElement
        const fx = startAmbient(canvas, spec(kind, { density: 0.7 }), { interactive: true })
        try {
          const emitMove = (x: number, y: number) => {
            for (const fn of listeners.get('pointermove') ?? []) fn({ clientX: x, clientY: y } as PointerEvent)
          }
          // Sweep pointer vigorously upward (for falling kinds) and downward (for bubbles) across the canvas.
          for (let step = 0; step < 60; step++) {
            const x = ((step * 97) % 1200) + 40
            const y = kind === 'bubbles' ? (step * 18) % 700 : 700 - ((step * 18) % 700)
            emitMove(x, y)
            run(0.1)
          }
          // Let breeze settle and run another 15 seconds; particles must stay active and finite.
          run(10)
          calls.length = 0
          run(5)
          const bad = calls.find(c => c.args.some(a => typeof a === 'number' && !Number.isFinite(a)))
          assert.equal(bad, undefined, `${kind}: non-finite after pointer swirl`)
          const painted = calls.filter(c => PAINTS.has(c.name)).length
          assert.ok(painted >= 140, `${kind}: expected >= 140 paints after pointer swirl, got ${painted}`)
        } finally { fx.destroy() }
      }
    } finally {
      if (prevWindow === undefined) delete g.window
      else g.window = prevWindow
    }
  })
})
