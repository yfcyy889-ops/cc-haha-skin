import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { UI_PROFILES } from '../src/profiles.ts'

const feature = await import('../src/presentation.ts').catch(() => null)
const { FRAMES } = await import('../src/ornaments.ts')
const FAMILIES = FRAMES.filter(f => f !== 'none')
const parts = {
  sidebar: '.p-sidebar', header: '.p-header', composer: '.p-composer', message: '.p-message',
  code: '.p-code', starter: '.p-starter', project: '.p-project', nav: '.p-nav',
  reading: '.p-reading', input: '.p-input',
}

describe('checked desktop presentation', () => {
  it('keeps an absent presentation invisible to legacy themes and returns independent values', () => {
    assert.ok(feature, 'the presentation module is implemented')
    const absent = feature.parsePresentation(undefined)
    assert.equal(feature.buildPresentationCss(absent, parts), '')
    assert.equal(absent.workMode, 'ambient')
    assert.equal(absent.focus, 'theme')
    absent.frame = 'lace'
    assert.equal(feature.parsePresentation(null).frame, 'none')
    assert.equal(feature.presentationForProfile('unknown').frame, 'none')
  })

  it('clamps reading and ornament values and drops untrusted properties and enums', () => {
    assert.ok(feature)
    const low = feature.parsePresentation({ frame: 'lace', ornamentStrength: -4, textSize: 0, codeSize: -1, lineHeight: 0 })
    assert.deepEqual([low.ornamentStrength, low.textSize, low.codeSize, low.lineHeight], [0, 13, 11, 1.4])
    const high = feature.parsePresentation({ ornamentStrength: 4, textSize: 80, codeSize: 90, lineHeight: 9 })
    assert.deepEqual([high.ornamentStrength, high.textSize, high.codeSize, high.lineHeight], [1, 20, 18, 2])
    const invalid = feature.parsePresentation({
      frame: 'url(https://evil)', material: 'unknown', font: 'evil; } body {', density: 'hidden',
      workMode: 'hidden', focus: '9% 9%', textSize: NaN, codeSize: Infinity, lineHeight: '2',
      ornamentStrength: null, css: 42, arbitrary: 'display:none',
    })
    assert.deepEqual(invalid, feature.DEFAULT_PRESENTATION)
    const css = 'composer { border-color: var(--cc-ac); }'
    assert.equal(feature.parsePresentation({ css }).css, css, 'CSS is transported unchanged for separate validation')
  })

  it('generates original, distinct vector edge decorations without an interactive layer', () => {
    assert.ok(feature)
    const generated = new Set<string>()
    for (const frame of FAMILIES) {
      const css = feature.buildPresentationCss(feature.parsePresentation({ frame }), parts)
      assert.match(css, /data:image\/svg\+xml/, `${frame} has vector geometry`)
      assert.match(css, /mask-image:/)
      assert.match(css, /pointer-events: none/)
      assert.doesNotMatch(css, /z-index:\s*[1-9]|position:\s*fixed|https?:|@import|animation:/)
      const decorativeRules = [...css.matchAll(/([^{}]+)::after\s*\{([^{}]+)\}/g)]
      assert.ok(decorativeRules.length > 0)
      for (const [, selector, declarations] of decorativeRules) {
        assert.match(selector, /html\[data-skin\]/)
        assert.doesNotMatch(selector, /p-message|p-code|p-starter|p-project|p-nav|p-input|p-reading|body/)
        assert.match(declarations, /pointer-events: none/)
        assert.match(declarations, /clip-path:/, 'the ornament is clipped to the component edge')
        assert.doesNotMatch(declarations, /margin:|padding:|min-height:/, 'ornaments cannot move content')
      }
      generated.add(css.replace(new RegExp(frame, 'g'), 'FRAME'))
    }
    assert.equal(generated.size, FAMILIES.length, 'changing the frame changes its geometry, not only its label')
    const off = feature.buildPresentationCss(feature.parsePresentation({ frame: 'lace', ornamentStrength: 0 }), parts)
    assert.doesNotMatch(off, /::after|mask-image:/)
  })

  it('scopes typography to reading and input parts and keeps all twelve profile recipes distinct', () => {
    assert.ok(feature)
    const reading = feature.buildPresentationCss(feature.parsePresentation({ font: 'serif', textSize: 20, codeSize: 18, lineHeight: 2 }), parts, '#isolated[data-skin]')
    assert.match(reading, /#isolated\[data-skin\] :is\(\.p-reading, \.p-input\)/)
    assert.match(reading, /font-size: 20px/)
    assert.match(reading, /line-height: 2/)
    assert.match(reading, /#isolated\[data-skin\] :is\(\.p-code\)/)
    assert.match(reading, /font-size: 18px/)
    assert.doesNotMatch(reading, /body|html\[data-skin\]|\.p-sidebar[^{}]*\{[^{}]*font-size/)
    assert.match(reading, /:not\(\[role="dialog"\] \*\)/)
    assert.match(reading, /--chat-font-size: 20px/)
    assert.match(reading, /--code-viewer-font-size: 18px/)
    const recipes = new Set<string>()
    for (const profile of UI_PROFILES) {
      const recipe = feature.presentationForProfile(profile)
      const before = JSON.stringify(recipe)
      const css = feature.buildPresentationCss(recipe, parts)
      assert.ok(css.length > 0, `${profile} has a complete visual recipe`)
      assert.equal(JSON.stringify(recipe), before)
      recipes.add(css)
    }
    assert.equal(recipes.size, 12)
  })

  it('composes each family deliberately: classical ones answer every corner, natural ones grow from one side', () => {
    assert.ok(feature)
    const arrangements = new Set<string>()
    for (const frame of FAMILIES) {
      const css = feature.buildPresentationCss(feature.parsePresentation({ frame }), parts)
      const accents = [...css.matchAll(/([^{}]+)::after\s*\{([^{}]+)\}/g)]
      assert.equal(accents.length, 2, 'sidebar and composer have independently composed accents')
      const at = accents.map(([, , body]) => /\n  mask-position: ([^;]+);/.exec(body)?.[1] ?? '')
      const layers = accents.map(([, , body]) => (/\n  mask-image: ([^;]+);/.exec(body)?.[1] ?? '').split('url(').length - 1)
      const repeats = accents.map(([, , body]) => /\n  mask-repeat: ([^;]+);/.exec(body)?.[1] ?? '')
      assert.ok(layers.every(n => n >= 2), `${frame}: every part gets more than one piece`)
      for (const [i, list] of at.entries()) assert.equal(list.split(',').length, layers[i], 'one position per piece')
      for (const [i, list] of repeats.entries()) assert.equal(list.split(',').length, layers[i], 'one repeat per piece')
      const composer = at[1]
      const corners = ['left top', 'right top', 'left bottom', 'right bottom'].filter(c => composer.includes(c)).length
      if (['filigree', 'baroque', 'nouveau', 'deco'].includes(frame)) assert.equal(corners, 4, `${frame} frames all four corners`)
      if (['botanical', 'celestial'].includes(frame)) assert.ok(corners < 4, `${frame} grows from one side`)
      const sizes = accents.map(([, , body]) => /\n  mask-size: ([^;]+);/.exec(body)?.[1] ?? '')
      arrangements.add([...at, ...repeats, ...sizes].join('|'))
    }
    assert.equal(arrangements.size, FAMILIES.length, 'every family has its own arrangement of pieces')
  })

  it('adds a fleuron under the session header and a divider under the greeting only where the adapter names them', () => {
    assert.ok(feature)
    const named = { ...parts, banner: '.p-banner', greeting: '.p-greeting' }
    for (const frame of FAMILIES) {
      const css = feature.buildPresentationCss(feature.parsePresentation({ frame }), named)
      const fleuron = /:is\(\.p-banner\)::after\s*\{([^{}]+)\}/.exec(css)?.[1]
      const divider = /:is\(\.p-greeting\)::before\s*\{([^{}]+)\}/.exec(css)?.[1]
      assert.ok(fleuron && divider, frame)
      for (const body of [fleuron, divider]) {
        assert.match(body, /pointer-events: none/)
        assert.match(body, /mask-image: url\("data:image\/svg\+xml/)
        assert.match(body, /width: \d+px;\n  height: \d+px;/)
        assert.doesNotMatch(body, /margin|padding|z-index/)
      }
      assert.match(fleuron, /bottom: 0;/, 'the fleuron stays inside the header')
      assert.match(divider, /top: calc\(100% \+ 4px\);/, 'the divider sits under the greeting, not over its words')
    }
    for (const hidden of [{ frame: 'none' }, { frame: 'wave', ornamentStrength: 0 }]) {
      const css = feature.buildPresentationCss(feature.parsePresentation(hidden), named)
      assert.doesNotMatch(css, /p-banner|p-greeting/)
    }
  })

  it('reserves space for the complete crest only while it is visible', () => {
    assert.ok(feature)
    const css = feature.buildPresentationCss(feature.parsePresentation({ frame: 'filigree' }), parts)
    const crest = /\.p-composer\)::after\s*\{([^{}]+)\}/.exec(css)?.[1]
    assert.ok(crest)
    assert.match(crest, /mask-size: 300px 24px, 40px 26px/)
    assert.match(crest, /clip-path: polygon\(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, 10px 26px,/, 'the complete crest fits in the reserved top band')
    assert.match(css, /:is\(\.p-composer\) \{ padding-top: max\(26px, 1\.6em\); \}/, 'editable content begins below the crest')
    const baroque = feature.buildPresentationCss(feature.parsePresentation({ frame: 'baroque' }), parts)
    assert.match(baroque, /:is\(\.p-composer\) \{ padding-top: max\(28px, 1\.6em\); \}/)
    for (const hidden of [{ frame: 'none' }, { frame: 'filigree', ornamentStrength: 0 }]) {
      const disabled = feature.buildPresentationCss(feature.parsePresentation(hidden), parts)
      assert.doesNotMatch(disabled, /::after|padding-top|mask-image/, 'turning off ornaments restores the original spacing')
    }
    const botanical = feature.buildPresentationCss(feature.parsePresentation({ frame: 'botanical' }), parts)
    const twig = /\.p-composer\)::after\s*\{([^{}]+)\}/.exec(botanical)?.[1]
    assert.ok(twig)
    assert.match(twig, /mask-position: right bottom, left top;/)
    assert.match(twig, /mask-size: 180px 12px, 70px 10px;/)
    assert.match(twig, /calc\(100% - 12px\)/, 'the lower band is as tall as the branch')
    assert.doesNotMatch(botanical, /padding-top/, 'a lower-edge twig does not reserve space above the editor')
  })

  it('uses theme palette tokens for materials and only paints ordinary named parts', () => {
    assert.ok(feature)
    for (const material of ['parchment', 'linen', 'brushed', 'glass']) {
      const css = feature.buildPresentationCss(feature.parsePresentation({ material }), parts)
      assert.match(css, /var\(--cc-(?:ac|bd|bg)/)
      assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|background:\s*(?:white|black)|body|dialog|approval/)
      assert.match(css, /\.p-composer/)
      assert.match(css, /\.p-code/)
    }
    const uncompiled = feature.buildPresentationCss(feature.parsePresentation({ css: 'composer { display: none; }' }), parts)
    assert.equal(uncompiled, '', 'this module never emits unvalidated component CSS')
  })

  it('keeps the default code size independent when prose alone becomes larger', () => {
    assert.ok(feature)
    const css = feature.buildPresentationCss(feature.parsePresentation({ textSize: 20 }), parts)
    assert.match(css, /:is\(\.p-reading, \.p-input\)\s*\{[^}]*font-size: 20px/)
    assert.match(css, /:is\(\.p-code\) > code\s*\{[^}]*font-size: 13px/)
  })

  it('supports custom 9-slice composer border images (PNG/WebP only, 4–64 px slices) without painting sidebar or header ornaments', () => {
    assert.ok(feature)
    const named = { ...parts, banner: '.p-banner', greeting: '.p-greeting' }
    // Missing or SVG frameImage falls back to none.
    assert.equal(feature.parsePresentation({ frame: 'custom' }).frame, 'none')
    assert.equal(feature.parsePresentation({ frame: 'custom', frameImage: 'frame.svg' }).frame, 'none')
    assert.equal(feature.parsePresentation({ frame: 'custom', frameImage: '../evil.png' }).frame, 'none')
    const p = feature.parsePresentation({ frame: 'custom', frameImage: 'frame.png', frameSlice: [1, 12.6, 99, 20], ornamentStrength: 0.75 })
    assert.equal(p.frame, 'custom')
    assert.equal(p.frameImage, 'frame.png')
    assert.deepEqual(p.frameSlice, [4, 13, 64, 20])
    const css = feature.buildPresentationCss(p, named)
    assert.match(css, /:is\(\.p-composer\)::after/)
    assert.match(css, /border-image-source: var\(--skin-frame-image, none\);/)
    assert.match(css, /border-image-slice: 4 13 64 20;/)
    assert.match(css, /pointer-events: none;/)
    assert.doesNotMatch(css, /p-sidebar|p-banner|p-greeting|mask-image:/)
    const off = feature.buildPresentationCss(feature.parsePresentation({ frame: 'custom', frameImage: 'frame.webp', ornamentStrength: 0 }), named)
    assert.doesNotMatch(off, /border-image-source|::after/)
  })

  it('supports metallic, glow and flat ornament finishes plus checked ornament colour overrides', () => {
    assert.ok(feature)
    assert.equal(feature.defaultOrnamentFinish('filigree'), 'metallic')
    assert.equal(feature.defaultOrnamentFinish('circuit'), 'glow')
    assert.equal(feature.defaultOrnamentFinish('celestial'), 'glow')
    assert.equal(feature.defaultOrnamentFinish('pixel'), 'glow')
    assert.equal(feature.defaultOrnamentFinish('origami'), 'flat')

    // Invalid finish or non-hex colour is dropped cleanly without polluting defaults.
    const bad = feature.parsePresentation({ frame: 'filigree', ornamentFinish: 'chrome', ornamentColor: 'red; background:url(x)' })
    assert.equal('ornamentFinish' in bad, false)
    assert.equal('ornamentColor' in bad, false)

    const metallicCss = feature.buildPresentationCss(feature.parsePresentation({ frame: 'filigree', ornamentStrength: 0.9 }), parts)
    assert.match(metallicCss, /linear-gradient\(128deg,/)
    assert.match(metallicCss, /drop-shadow\(0 1px 1\.2px/)

    const glowCss = feature.buildPresentationCss(feature.parsePresentation({ frame: 'circuit', ornamentStrength: 0.9, ornamentColor: '#5be3ea' }), parts)
    assert.match(glowCss, /background-color: #5BE3EA;/)
    assert.match(glowCss, /linear-gradient\(115deg, #5BE3EA/)
    assert.match(glowCss, /drop-shadow\(0 0 2\.2px/)

    const flatCss = feature.buildPresentationCss(feature.parsePresentation({ frame: 'filigree', ornamentFinish: 'flat', ornamentStrength: 0.8 }), parts)
    assert.doesNotMatch(flatCss, /drop-shadow\(/)
    assert.doesNotMatch(flatCss, /linear-gradient\(128deg,/)
  })
})
