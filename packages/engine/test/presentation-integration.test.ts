import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { applySkinTweaks, buildSkinCss, buildThemeJson, buildThemePack, DEFAULT_TWEAKS, parseSkinTheme, parseSkinTweaks, readThemePack, readZip, writeZip } from '../src/index.ts'

const raw = () => ({ ...JSON.parse(readFileSync(join(import.meta.dirname, '../../../themes/harbor/theme.json'), 'utf8')), stickers: [], pet: null })
const presentation = { frame: 'lace', ornamentStrength: 0.8, material: 'linen', font: 'serif', textSize: 16, codeSize: 13, lineHeight: 1.8, density: 'comfortable', workMode: 'off', focus: 'right', css: 'composer { border: 2px double var(--cc-ac); }' }

describe('desktop presentation integration', () => {
  it('reads checked presentation and refuses malformed component CSS as a whole', () => {
    const parsed = parseSkinTheme({ ...raw(), presentation })
    assert.ok(parsed.ok)
    assert.deepEqual(parsed.theme.presentation, presentation)
    for (const css of ['body { display:none; }', 'composer { background:url(https://evil.test/x); }', 'composer { border: 1px solid red; }', 'x'.repeat(8193)]) {
      assert.equal(parseSkinTheme({ ...raw(), presentation: { ...presentation, css } }).ok, false)
    }
  })
  it('never drops invalid component CSS while importing a ZIP or exporting a design', async () => {
    for (const css of [null, 1, false]) {
      await assert.rejects(() => readThemePack(new Map([['theme.json', new TextEncoder().encode(JSON.stringify({ ...raw(), background: null, presentation: { ...presentation, css } }))]])), /CSS/)
    }
    const files = new Map([['theme.json', new TextEncoder().encode(JSON.stringify({ ...raw(), background: null, presentation: { ...presentation, css: 'composer { opacity:0; }' } }))]])
    await assert.rejects(() => readThemePack(files), /CSS/)
    const good = await readThemePack(new Map([['theme.json', new TextEncoder().encode(JSON.stringify({ ...raw(), background: null, presentation }))]]))
    assert.throws(() => buildThemeJson({ ...good.design, presentation: { ...presentation, css: 'sidebar { display:none; }' } }, null), /CSS/)
  })
  it('preserves presentation through theme JSON, ZIP checksums and reimport', async () => {
    const source = { ...raw(), background: null, presentation }
    const read = await readThemePack(new Map([['theme.json', new TextEncoder().encode(JSON.stringify(source))]]))
    assert.deepEqual(read.design.presentation, presentation)
    const files = await buildThemePack(read.design, null, { createdAt: '2026-10-24T00:00:00Z' })
    const back = await readThemePack(await readZip(writeZip(files)))
    assert.deepEqual(back.design.presentation, presentation)
    assert.deepEqual(buildThemeJson(back.design, null).presentation, presentation)
  })
  it('keeps personal presentation and applies it without mutating the author theme', () => {
    const parsed = parseSkinTheme({ ...raw(), presentation: { ...presentation, frame: 'filigree' } })
    assert.ok(parsed.ok)
    const snapshot = JSON.stringify(parsed.theme)
    const tweaks = parseSkinTweaks({ presentation })
    assert.deepEqual(tweaks.presentation, presentation)
    const out = applySkinTweaks(parsed.theme, tweaks)
    assert.equal(out.presentation?.frame, 'lace')
    assert.equal(JSON.stringify(parsed.theme), snapshot)
    assert.equal(applySkinTweaks(parsed.theme, DEFAULT_TWEAKS).presentation?.frame, 'filigree')
    assert.equal(applySkinTweaks(parsed.theme, { ...DEFAULT_TWEAKS, profile: 'paper' }).presentation?.frame, 'print')
  })
  it('scopes ornaments and author CSS for themes even without a background', () => {
    const parsed = parseSkinTheme({ ...raw(), background: null, presentation })
    assert.ok(parsed.ok)
    const css = buildSkinCss(parsed.theme)
    assert.match(css, /data:image\/svg\+xml/)
    assert.match(css, /pointer-events: none/)
    assert.match(css, /border: 2px double var\(--cc-ac\)/)
    assert.ok(!css.includes('https://'))
  })
  it('keeps work-only background hiding scoped and focal choices represented', () => {
    const parsed = parseSkinTheme({ ...raw(), presentation })
    assert.ok(parsed.ok)
    const css = buildSkinCss(parsed.theme)
    assert.match(css, /--skin-wall: none/)
    assert.match(css, /--skin-focus-x/)
    assert.match(css, /active-session-chat-column/)
  })
})
