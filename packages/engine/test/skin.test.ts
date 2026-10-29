import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { CC_HAHA_PARTS, SKIN_FLOORS, buildSkinCss, cssString, onScreen, parseSkinTheme, skinRegions } from '../src/index.ts'

const ROOT = join(import.meta.dirname, '..', '..', '..')
/** The official harbour theme as an older pack would state it: no glass or work-page blur. */
const harbor = () => {
  const t = JSON.parse(readFileSync(join(ROOT, 'themes', 'harbor', 'theme.json'), 'utf8'))
  delete t.background.glass
  delete t.background.workBlur
  return t
}

describe('the look the manager applies', () => {
  it('reads the regions a pack states, and floors them where there is text', () => {
    assert.deepEqual(skinRegions({ col: 0.9, amb: 0.2, side: 0.6, home: 0, comp: 0.95 }), { col: 0.9, amb: 0.2, side: 0.6, home: 0, comp: 0.95, scrim: 0.72 })
    assert.equal(skinRegions({ col: 0.9, home: 0.2, scrim: 0.85 }).scrim, 0.85, 'a lifted title backing is kept')
    assert.equal(skinRegions({ col: 0.9, home: 0.2, scrim: 0.1 }).scrim, 0.52, 'and never thinner than the page needs')
    assert.equal(skinRegions({ col: 0.9, home: 0.2, scrim: 5 }).scrim, 0.9)
    const thin = skinRegions({ col: 0.1, amb: 0, side: 0.05, home: 0, comp: 0.1 })
    assert.equal(thin.col, SKIN_FLOORS.col)
    assert.equal(thin.side, SKIN_FLOORS.side)
    assert.equal(thin.comp, SKIN_FLOORS.comp)
    assert.equal(thin.home, 0, 'the new-session page may show the picture in full')
    // A pack written for the patch: {main, sidebar}.
    assert.deepEqual(skinRegions({ main: 0.8, sidebar: 0.7 }), { col: 0.8, amb: 0.8, home: 0.8, side: 0.7, comp: 1, scrim: 0.3 })
    assert.equal(skinRegions('nonsense').col, 0.86)
  })

  it('parses an official theme with its picture and defaults for what older packs do not say', () => {
    const r = parseSkinTheme(harbor())
    assert.ok(r.ok)
    const look = r.theme.look!
    assert.equal(look.picture.file, 'background.webp')
    assert.equal(look.glass, 16)
    assert.equal(look.workBlur, 6)
    assert.deepEqual(look.hero, { title: null, subtitle: null })
    const noPicture = { ...harbor(), background: null }
    const r2 = parseSkinTheme(noPicture)
    assert.ok(r2.ok && r2.theme.look === null)
  })

  it('writes token rules for both grounds, and the look only with a picture', () => {
    const r = parseSkinTheme({ ...harbor(), background: null })
    assert.ok(r.ok)
    const css = buildSkinCss(r.theme)
    assert.match(css, /:root\[data-skin\]\[data-skin-ground="light"\] \{\n {2}--cc-bg: #/)
    assert.match(css, /\[data-skin-ground="dark"\]/)
    assert.ok(!css.includes('--skin-wall'), 'no picture, no picture rules')
    const full = parseSkinTheme(harbor())
    assert.ok(full.ok)
    const lookCss = buildSkinCss(full.theme)
    for (const part of [CC_HAHA_PARTS.sidebar, CC_HAHA_PARTS.home, CC_HAHA_PARTS.scrollArea, CC_HAHA_PARTS.composer]) assert.ok(lookCss.includes(part), part)
    assert.match(lookCss, /var\(--skin-wall\)/)
    assert.match(lookCss, /backdrop-filter: blur\(16px\)/)
  })

  it('never lets a value out of its declaration', () => {
    const t = harbor()
    t.variants.light['--cc-t1'] = '#000; } body { display: none'
    t.background.blur = '99px; } *{'
    t.background.glass = 1e9
    t.background.hero = { title: '我的"主题"\\ } body { display:none } /*', subtitle: 'line\nbreak' }
    const r = parseSkinTheme(t)
    assert.ok(r.ok)
    const css = buildSkinCss(r.theme)
    assert.ok(!css.includes('#000; }'), 'the bad colour is dropped')
    assert.match(css, /blur\(32px\)/, 'glass is capped')
    assert.ok(css.includes('content: "我的\\"主题\\"\\\\ } body { display:none } /*";'), 'the title stays inside one string')
    assert.ok(!css.includes('line\nbreak'), 'a subtitle with a control character is dropped')
    assert.equal(cssString('a"b\\c'), '"a\\"b\\\\c"')
  })

  it('puts the theme\'s own words in place of the new-session title', () => {
    const t = harbor()
    t.background.hero = { title: '今晚也写点代码', subtitle: '港口的灯还亮着' }
    const r = parseSkinTheme(t)
    assert.ok(r.ok)
    const css = buildSkinCss(r.theme)
    assert.match(css, /h1::after \{\n {2}content: "今晚也写点代码";/)
    assert.match(css, /h1 \+ p::after \{\n {2}content: "港口的灯还亮着";/)
  })

  it('counts a conversation as open only while it is on screen, not one cc-haha keeps inert behind another page', () => {
    // From cc-haha 0.7.5 the sidebar's 新建会话 opens the new-session page over the last conversation,
    // which stays mounted, transparent and inert. The new-session look must win there.
    assert.equal(onScreen('[data-testid="x"]'), '[data-testid="x"]:not([inert] *)')
    const r = parseSkinTheme(harbor())
    assert.ok(r.ok)
    const css = buildSkinCss(r.theme)
    const work = `body:has(${onScreen(CC_HAHA_PARTS.workPage)}):not(:has(${onScreen(CC_HAHA_PARTS.emptyHero)}))`
    assert.ok(css.includes(`${work}::after {\n  display: none;`), 'the greeting keeps its backing over a hidden conversation')
    assert.ok(css.includes(`${work}::before {\n  filter: blur(`), 'and the picture its new-session sharpness')
    assert.ok(css.includes(`body:not(:has(${onScreen(CC_HAHA_PARTS.workPage)})) ${CC_HAHA_PARTS.tabBar} {`), 'and the tab bar its open look')
    assert.ok(!css.includes(`:has(${CC_HAHA_PARTS.workPage})`), 'no rule asks for the conversation page without asking that it is on screen')
  })

  it('leaves cc-haha\'s own chart colours (--cc-series-*, from 0.7.5) to cc-haha', () => {
    const t = harbor()
    t.variants.light['--cc-series-1'] = '#123456'
    const r = parseSkinTheme(t)
    assert.ok(r.ok)
    assert.doesNotMatch(buildSkinCss(r.theme), /--cc-series/)
  })

  it('spreads a profiled hero backing across the scene while preserving legacy geometry and contrast strength', () => {
    const t = harbor()
    t.style = { ...t.style, profile: 'natural' }
    const modern = parseSkinTheme(t)
    assert.ok(modern.ok)
    const css = buildSkinCss(modern.theme)
    assert.match(css, /max\(var\(--skin-hero-w, 0px\), 70vw\)/)
    assert.match(css, /max\(var\(--skin-hero-h, 0px\), 45vh\)/)
    assert.match(css, /rgba\(var\(--cc-bg-rgb\), var\(--skin-scrim\)\) 0%/)
    delete t.style.profile
    const legacy = parseSkinTheme(t)
    assert.ok(legacy.ok)
    assert.match(buildSkinCss(legacy.theme), /radial-gradient\(var\(--skin-hero-w, 0px\) var\(--skin-hero-h, 0px\) at/)
  })

  it('reserves artwork space only for illustration home scenes on a wide window', () => {
    for (const [profile, frame, reserved] of [['vivid', 'lace', true], ['retro', 'filigree', true], ['retro', 'deco', false], ['natural', 'botanical', false]] as const) {
      const t = harbor()
      t.style = { ...t.style, profile }
      t.presentation = { ...t.presentation, frame }
      const parsed = parseSkinTheme(t)
      assert.ok(parsed.ok)
      const css = buildSkinCss(parsed.theme)
      const rule = /@media \(min-width: 1100px\) \{([^}]+)\}/.exec(css)
      assert.equal(Boolean(rule), reserved, `${profile}/${frame}`)
      if (rule) {
        assert.ok(rule[1].includes(CC_HAHA_PARTS.homeComposer))
        assert.ok(!rule[1].includes(CC_HAHA_PARTS.composer))
        assert.match(rule[1], /max-width: min\(620px, calc\(100% - 48px\)\)/)
        assert.match(rule[1], /margin-inline: auto/)
      }
    }
  })
})
