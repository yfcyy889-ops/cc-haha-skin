import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { CC_HAHA_PARTS, PLAIN_STYLE, SKIN_FLOORS, SKIN_VERIFIED_VERSIONS, buildSkinCss, buildStyleCss, cssString, onScreen, parseSkinTheme, skinRegions } from '../src/index.ts'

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
    assert.equal(cssString('</style><script>\x00\n\x1f\x7f'), '"\\3c /style>\\3c script>"')

    // buildStyleCss re-validates hex values even when handed an unparsed SkinStyle object directly.
    const dirtySyntax = {
      keyword: '#112233',
      string: 'red; } body { display: none',
      function: '#445566',
      number: '#112233',
      type: '#112233',
      property: '#112233',
      parameter: '#112233',
      punctuation: '#112233',
      comment: '#112233',
    }
    const dirtyTerminal = Object.fromEntries([
      'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
      'bright-black', 'bright-red', 'bright-green', 'bright-yellow', 'bright-blue', 'bright-magenta', 'bright-cyan', 'bright-white',
      'fg', 'cursor', 'selection',
    ].map(k => [k, k === 'fg' ? '#000; } * { display: none' : '#123456'])) as Record<string, string>
    const styleCss = buildStyleCss(
      { ...PLAIN_STYLE, syntax: { light: dirtySyntax, dark: dirtySyntax }, terminal: { light: dirtyTerminal as never, dark: dirtyTerminal as never } },
      { userBubble: '.u', composer: '.c', homeComposer: '.hc' },
      ':root[data-skin]',
      v => `[data-skin-ground="${v}"]`,
    )
    assert.doesNotMatch(styleCss, /display: none/)
    assert.match(styleCss, /--color-code-keyword: #112233;/)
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

  it('leaves the native new-session composer width to cc-haha across profiles', () => {
    for (const [profile, frame] of [['vivid', 'lace'], ['retro', 'filigree'], ['retro', 'deco'], ['natural', 'botanical']] as const) {
      const t = harbor()
      t.style = { ...t.style, profile }
      t.presentation = { ...t.presentation, frame }
      const parsed = parseSkinTheme(t)
      assert.ok(parsed.ok)
      const css = buildSkinCss(parsed.theme)
      for (const [, selectors, declarations] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (selectors.split(',').some(selector => selector.trim().endsWith(CC_HAHA_PARTS.homeComposer))) {
          assert.doesNotMatch(declarations, /(?:^|;)\s*(?:(?:max-|min-)?width|margin-inline)\s*:/, `${profile}/${frame}`)
        }
      }
    }
  })

  it('supports cc-haha 0.8.0 shell transparency, nested home scroll wrapper, empty-session-hero, and glass=0 override without regressing 0.7.x', () => {
    assert.ok(SKIN_VERIFIED_VERSIONS.includes('0.8.0'))
    assert.ok(SKIN_VERIFIED_VERSIONS.includes('0.7.9'))
    const t = harbor()
    t.background.glass = 0
    t.background.hero = { title: '你好 0.8', subtitle: '副标题' }
    const parsed = parseSkinTheme(t)
    assert.ok(parsed.ok)
    const css = buildSkinCss(parsed.theme)
    // #content-area (opaque in cc-haha 0.8.0+) must be cleared so the wallpaper shows through.
    assert.match(css, /:root\[data-skin\]\[data-skin-look\] #content-area \{\n {2}background-color: transparent;\n {2}background-image: none;\n\}/)
    // Both 0.7.x direct home wrapper and 0.8.0 desktop outer wrapper around .scrollbar-autohide are handled without double-painting.
    assert.ok(css.includes('div:has(> [data-testid="empty-session-composer-shell"]):not(.scrollbar-autohide)'))
    assert.ok(css.includes('div:has(> div.scrollbar-autohide > [data-testid="empty-session-composer-shell"])'))
    // Sidebar and dock clear v0.8.0's --sidebar-panel-bg-image.
    assert.match(css, /\.sidebar-panel,\n:root\[data-skin\]\[data-skin-look\] \[data-testid="tab-bar"\] \{\n {2}background-color: rgba\(var\(--skin-side-rgb\), var\(--skin-side\)\);\n {2}background-image: none;/)
    // glass=0 explicitly disables v0.8.0's .composer-glass backdrop-filter.
    assert.match(css, /backdrop-filter: none;/)
    // Custom hero text applies to both legacy 0.7.x DOM and 0.8.0's [data-testid="empty-session-hero"].
    assert.match(css, /:root\[data-skin\]\[data-skin-look\] \[data-testid="empty-session-hero"\] h1::after \{/)
    assert.match(css, /:root\[data-skin\]\[data-skin-look\] \[data-testid="empty-session-hero"\] h1 \+ p::after \{/)
  })

  it('supports cc-haha 0.9.0 V6C neutral chrome tokens, derived paper/user-msg aliases, and sidebar-glass-backdrop clearing', () => {
    assert.ok(SKIN_VERIFIED_VERSIONS.includes('0.9.0'))
    // Picture-free (colour-only) themes must still override --cc-paper, --v6c-* and --color-*-glass on 0.9.0.
    const plain = parseSkinTheme({ ...harbor(), background: null })
    assert.ok(plain.ok)
    const plainCss = buildSkinCss(plain.theme)
    assert.match(plainCss, /--cc-paper: var\(--cc-bg\);/)
    assert.match(plainCss, /--cc-paper-rgb: var\(--cc-bg-rgb\);/)
    assert.match(plainCss, /--cc-user-msg: var\(--cc-s1\);/)
    assert.match(plainCss, /--v6c-wall: var\(--cc-s0\);/)
    assert.match(plainCss, /--v6c-raised-fill: var\(--cc-bg\);/)
    assert.match(plainCss, /--v6c-raised-fill: var\(--cc-s1\);/)
    assert.match(plainCss, /--v6c-send-fill: var\(--cc-ac\);/)
    assert.match(plainCss, /--v6c-send-fg: var\(--cc-on-ac\);/)
    assert.match(plainCss, /--color-sidebar-glass: rgba\(/)
    assert.match(plainCss, /--color-surface-composer-glass: rgba\(/)
    assert.ok(!plainCss.includes('sidebar-glass-backdrop'), 'colour-only themes keep native sidebar backdrop tinted via --color-sidebar-glass')

    // Picture themes clear [data-testid="sidebar-glass-backdrop"] and v6c-main-canvas background-image.
    const pictured = parseSkinTheme(harbor())
    assert.ok(pictured.ok)
    const lookCss = buildSkinCss(pictured.theme)
    assert.match(lookCss, /:root\[data-skin\]\[data-skin-look\] \[data-testid="sidebar-glass-backdrop"\] \{\n {2}background: transparent;\n {2}backdrop-filter: none;\n {2}-webkit-backdrop-filter: none;\n\}/)
    assert.match(lookCss, /:root\[data-skin\]\[data-skin-look\] \[data-testid="session-chat-surface"\] \{\n {2}background-color: rgba\(var\(--cc-bg-rgb\), var\(--skin-amb\)\);\n {2}background-image: none;\n\}/)
  })

  it('supports cc-haha 0.9.3 built-in DIY skin coexistence, compact split-pane clearing, semantic radii, and tab-strip-item targeting', () => {
    assert.ok(SKIN_VERIFIED_VERSIONS.includes('0.9.3'))
    const plain = parseSkinTheme({ ...harbor(), background: null })
    assert.ok(plain.ok)
    const plainCss = buildSkinCss(plain.theme)
    // Built-in v0.9.3 DIY wallpaper & mascot layers are hidden even for colour-only themes.
    assert.match(plainCss, /:root\[data-skin\] \[data-testid\^="theme-wallpaper-"\],\n:root\[data-skin\] \[data-testid="theme-mascot-corner"\],\n:root\[data-skin\] \[data-testid="theme-mascot-hero"\] \{\n {2}display: none !important;\n\}/)
    // Derived scrollbar thumb tokens follow theme text ink.
    assert.match(plainCss, /--app-scrollbar-thumb: rgba\(var\(--cc-t1-rgb\), 0\.16\);/)

    // Picture themes outrank v0.9.3's html[data-custom-wallpaper=true] #content-area .v6c-main-canvas (1,2,1)
    // and clear opaque compact split-pane chat-column backgrounds.
    const pictured = parseSkinTheme({ ...harbor(), shape: { radiusScale: 0.5 } })
    assert.ok(pictured.ok)
    const lookCss = buildSkinCss(pictured.theme)
    assert.ok(lookCss.includes(':root[data-skin][data-skin-look] #content-area [data-testid="session-chat-surface"],'))
    assert.match(lookCss, /:root\[data-skin\]\[data-skin-look\] \[data-testid="active-session-chat-column"\] \{\n {2}background-color: transparent;\n {2}background-image: none;\n\}/)
    // Semantic v0.9.3 radii scale with radiusScale and outrank html[data-theme][data-custom-theme] (0,2,1).
    assert.match(lookCss, /:root\[data-skin\]\[data-skin-ground\] \{[\s\S]*--radius-control: 4\.5px;[\s\S]*--radius-card-inner: 5px;[\s\S]*--radius-key: 5\.5px;/)
    // Component CSS `tab` targets v0.9.3 .tab-strip-item tabs.
    const withTabCss = parseSkinTheme({ ...harbor(), presentation: { css: 'tab { border-color: var(--cc-ac); }' } })
    assert.ok(withTabCss.ok)
    assert.match(buildSkinCss(withTabCss.theme), /\[data-testid="tab-bar"\] \.tab-strip-item/)
    // Top-right Windows window-controls (— / □ / ×) keep crisp primary ink, stroke weight and right-edge contrast fade over wallpapers.
    assert.ok(lookCss.includes(`body:not(:has(${onScreen(CC_HAHA_PARTS.workPage)})) ${CC_HAHA_PARTS.tabBar} [data-testid="window-controls"] {`))
    assert.match(lookCss, /\[data-testid="window-controls"\] button:not\(:hover\) \{\n {2}color: var\(--cc-t1\);/)
    assert.match(lookCss, /\[data-testid="window-controls"\] button:not\(:hover\) svg \{\n {2}filter: drop-shadow\(/)
    assert.doesNotMatch(lookCss, /\[data-testid="window-controls"\] button svg \{[^}]*drop-shadow/)
    assert.match(lookCss, /\[data-testid="window-controls"\] button svg\[stroke="currentColor"\] \{\n {2}stroke-width: 1\.35;/)
  })
})
