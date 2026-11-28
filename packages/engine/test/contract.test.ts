import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { CUSTOM_THEME_TOKENS, buildCustomThemeCss, isCustomThemeId, normalizeCustomThemeValue, parseCustomThemeJson, type CustomThemeTokens } from '../src/index.ts'

const builtins = JSON.parse(readFileSync(new URL('./fixtures/cc-haha-builtin-palettes.json', import.meta.url), 'utf8')).palettes
const tokens = (extra: CustomThemeTokens = {}): CustomThemeTokens => ({ ...builtins.white, ...extra })

describe('theme contract (shared with cc-haha)', () => {
  it('lists exactly the tokens cc-haha\'s built-in palettes define', () => {
    for (const palette of Object.values(builtins) as Array<Record<string, string>>) {
      assert.deepEqual([...CUSTOM_THEME_TOKENS].sort(), Object.keys(palette).sort())
    }
  })

  it('accepts only the value shapes cc-haha uses, so nothing can break out of a declaration', () => {
    assert.equal(normalizeCustomThemeValue('bg', '#a24a2e'), '#A24A2E')
    assert.equal(normalizeCustomThemeValue('bg-rgb', '255,255, 255'), '255, 255, 255')
    assert.notEqual(normalizeCustomThemeValue('shadow-card', '0 1px 2px rgba(28, 25, 23, 0.05), 0 6px 20px rgba(28, 25, 23, .06)'), null)
    for (const bad of ['red', '#FFF', '#FFFFFF80', 'var(--cc-ac)', '#FFFFFF; } body { display: none', 'url(https://example.com/x)', '#FFFFFF !important', '']) {
      assert.equal(normalizeCustomThemeValue('bg', bad), null, bad)
    }
    assert.equal(normalizeCustomThemeValue('bg-rgb', '256, 0, 0'), null)
    assert.equal(normalizeCustomThemeValue('shadow-card', '0 1px 2px rgba(0, 0, 0, 0.1); } * { color: red'), null)
  })

  it('reads studio exports, including packs made before the rename', () => {
    const studio = {
      $format: 'cc-haha-skin/theme@1',
      variants: { light: Object.fromEntries(Object.entries(tokens()).map(([k, v]) => [`--cc-${k}`, v])), dark: builtins.dark },
      background: { file: 'background.webp', focus: { x: 0.2, y: 0.9 }, blur: 99, surfaceAlpha: { light: { col: 0.1, side: 0.8 }, dark: { col: 0.95, side: 0.9 } } },
    }
    const parsed = parseCustomThemeJson(studio)
    assert.ok(parsed.ok)
    if (!parsed.ok) return
    assert.equal(parsed.background?.blur, 24)
    assert.equal(parsed.background?.alpha.light.main, 0.5)
    assert.ok(parseCustomThemeJson({ ...studio, $format: 'haha-skin/theme@1' }).ok)
    assert.ok(!parseCustomThemeJson({ ...studio, $format: 'other@1' }).ok)
    assert.ok(!parseCustomThemeJson({ ...studio, background: { file: '../x.png' } }).ok)
  })

  it('builds a stylesheet layered over the active light or dark ground, re-checking every value', () => {
    const css = buildCustomThemeCss({ variants: { light: tokens({ t1: '#000; } * { display:none' }), dark: builtins.dark }, background: null })
    assert.match(css, /:root\[data-custom-theme\]:not\(\[data-theme="dark"\]\):not\(\[data-theme="ink-blue"\]\):not\(\[data-theme="neutral-dark"\]\)/)
    // cc-haha 0.7.9's 深灰 is a dark ground: it gets the dark variant, never the light one.
    assert.match(css, /:root\[data-custom-theme\]:is\([^)]*\[data-theme="neutral-dark"\]/)
    assert.doesNotMatch(css, /display:none/)
    assert.doesNotMatch(css, /--cc-custom-wall/)
  })

  it('rejects reserved prototype keys in isCustomThemeId', () => {
    assert.equal(isCustomThemeId('hs-valid-theme'), true)
    assert.equal(isCustomThemeId('constructor'), false)
    assert.equal(isCustomThemeId('prototype'), false)
    assert.equal(isCustomThemeId('__proto__'), false)
  })
})
