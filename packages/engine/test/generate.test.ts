import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { CUSTOM_THEME_TOKENS, check, extractPalette, generate, parseHex, contrast, repair, triplet, type ThemeTokens } from '../src/index.ts'

const builtins = JSON.parse(readFileSync(new URL('./fixtures/cc-haha-builtin-palettes.json', import.meta.url), 'utf8')).palettes as Record<string, ThemeTokens>

describe('generate', () => {
  it('produces every cc-haha token for both variants', () => {
    for (const variant of ['light', 'dark'] as const) {
      const t = generate({ mode: variant, nh: 80, nc: 0.012, ah: 38, acc: 0.12 }, variant)
      assert.deepEqual(Object.keys(t).sort(), [...CUSTOM_THEME_TOKENS].sort())
    }
  })

  it('passes every readability rule across a sweep of hues, tints and accents', () => {
    let runs = 0
    for (let nh = 0; nh < 360; nh += 60) for (let ah = 0; ah < 360; ah += 30)
      for (const acc of [0.03, 0.12, 0.2]) for (const nc of [0, 0.02, 0.04]) for (const variant of ['light', 'dark'] as const) {
        for (const boost of [0, 1]) {
          const failed = check(generate({ mode: variant, nh, nc, ah, acc, boost }, variant)).filter(r => !r.pass)
          assert.deepEqual(failed.map(r => `${r.label} ${r.ratio.toFixed(2)}`), [], `nh=${nh} ah=${ah} acc=${acc} nc=${nc} ${variant} boost=${boost}`)
          runs++
        }
      }
    assert.ok(runs > 2000)
  })

  it('agrees with the rules cc-haha itself ships: all six built-in palettes pass', () => {
    for (const [name, tokens] of Object.entries(builtins)) {
      assert.deepEqual(check(tokens).filter(r => !r.pass).map(r => r.label), [], name)
    }
  })

  it('lands close to cc-haha\'s own paper and dark palettes from similar inputs', () => {
    const near = (a: string, b: string) => contrast(parseHex(a)!, parseHex(b)!) < 1.12
    const paper = generate({ mode: 'light', nh: 85, nc: 0.014, ah: 38, acc: 0.12 }, 'light')
    const dark = generate({ mode: 'dark', nh: 85, nc: 0.014, ah: 46, acc: 0.12 }, 'dark')
    for (const k of ['bg', 's0', 's1', 't1', 'ac'] as const) {
      assert.ok(near(paper[k], builtins.paper[k]), `paper ${k}: ${paper[k]} vs ${builtins.paper[k]}`)
      assert.ok(near(dark[k], builtins.dark[k]), `dark ${k}: ${dark[k]} vs ${builtins.dark[k]}`)
    }
  })

  it('repairs a hand-edited colour that breaks a rule, says which one moved, and recomputes derived *-rgb tokens', () => {
    const base = generate({ mode: 'light', nh: 80, nc: 0.01, ah: 200, acc: 0.1 }, 'light')
    const broken = { ...base, t2: '#ECEBE8', 't2-rgb': '236, 235, 232', t3: '#BBBBBB' }
    assert.ok(check(broken).some(r => !r.pass))
    const { tokens, changed } = repair(broken, 'light')
    assert.deepEqual(changed.sort(), ['t2', 't3'])
    assert.deepEqual(check(tokens).filter(r => !r.pass), [])
    assert.equal(tokens['t2-rgb'], triplet(parseHex(tokens.t2)!))
  })

  it('extractPalette safely ignores trailing partial RGBA bytes without producing NaN', () => {
    const partial = Uint8Array.from([200, 100, 50, 255, 10, 20])
    const clusters = extractPalette(partial, 3)
    assert.equal(clusters.length, 1)
    assert.ok(Number.isFinite(clusters[0].L) && Number.isFinite(clusters[0].C) && Number.isFinite(clusters[0].h))
    assert.match(clusters[0].hex, /^#[0-9A-F]{6}$/)
  })
})
