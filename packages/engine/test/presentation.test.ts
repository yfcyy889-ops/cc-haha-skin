import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { UI_PROFILES } from '../src/profiles.ts'

const feature = await import('../src/presentation.ts').catch(() => null)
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
    for (const frame of ['filigree', 'lace', 'botanical', 'deco', 'circuit', 'print']) {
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
    assert.equal(generated.size, 6, 'changing the frame changes its geometry, not only its label')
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

  it('places each material deliberately rather than mirroring every motif into four corners', () => {
    assert.ok(feature)
    const locations = new Set<string>()
    for (const frame of ['filigree', 'lace', 'botanical', 'deco', 'circuit', 'print']) {
      const css = feature.buildPresentationCss(feature.parsePresentation({ frame }), parts)
      const accents = [...css.matchAll(/([^{}]+)::after\s*\{([^{}]+)\}/g)]
      assert.equal(accents.length, 2, 'sidebar and composer have independently composed accents')
      const locationsForFrame = accents.map(([, , body]) => /\n  mask-position: ([^;]+);/.exec(body)?.[1])
      assert.ok(locationsForFrame.every(Boolean))
      assert.ok(locationsForFrame.every(location => !location?.includes(',')), 'one local accent replaces four mirrored corners')
      locations.add(locationsForFrame.join('|'))
    }
    assert.equal(locations.size, 6, 'all six materials have different component arrangements')
  })

  it('reserves space for the complete crest only while it is visible', () => {
    assert.ok(feature)
    const css = feature.buildPresentationCss(feature.parsePresentation({ frame: 'filigree' }), parts)
    const crest = /\.p-composer\)::after\s*\{([^{}]+)\}/.exec(css)?.[1]
    assert.ok(crest)
    assert.match(crest, /mask-size: 320px 24px/)
    assert.match(crest, /clip-path: inset\(0 0 calc\(100% - 24px\) 0\)/, 'the complete crest fits in the reserved top strip')
    assert.match(css, /:is\(\.p-composer\) \{ padding-top: max\(26px, 1\.6em\); \}/, 'editable content begins below the crest')
    for (const hidden of [{ frame: 'none' }, { frame: 'filigree', ornamentStrength: 0 }]) {
      const disabled = feature.buildPresentationCss(feature.parsePresentation(hidden), parts)
      assert.doesNotMatch(disabled, /::after|padding-top|mask-image/, 'turning off ornaments restores the original spacing')
    }
    const botanical = feature.buildPresentationCss(feature.parsePresentation({ frame: 'botanical' }), parts)
    const twig = /\.p-composer\)::after\s*\{([^{}]+)\}/.exec(botanical)?.[1]
    assert.ok(twig)
    assert.match(twig, /mask-position: right bottom/)
    assert.match(twig, /mask-size: 148px 12px/)
    assert.match(twig, /clip-path: inset\(calc\(100% - 12px\) 0 0 0\)/)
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
})
