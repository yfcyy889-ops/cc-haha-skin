import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parsePresentation, presentationForProfile } from '../src/presentation.ts'
import { UI_PROFILES } from '../src/profiles.ts'

const feature = await import('../src/composition.ts').catch(() => null)
const parts = {
  sidebar: '.sidebar', header: '.header', composer: '.composer', message: '.message',
  code: '.code', starter: '.starter', project: '.project', nav: '.nav',
  reading: '.reading', input: '.input',
}

describe('coordinated component compositions', () => {
  it('leaves themes without a known profile unchanged', () => {
    assert.ok(feature, 'the shared composition renderer exists')
    for (const profile of [undefined, null, 'unknown', 'retro;} body{display:none']) {
      assert.equal(feature.buildCompositionCss(profile, parsePresentation({}), parts), '')
    }
  })

  it('does not interpret author CSS, mutate settings, or fetch remote decoration', () => {
    assert.ok(feature)
    const p = { ...presentationForProfile('retro'), css: 'body { display: none }' }
    const before = structuredClone(p)
    const css = feature.buildCompositionCss('retro', p, parts)
    assert.deepEqual(p, before)
    assert.doesNotMatch(css, /body\s*\{|https?:\/\/|@import|display:\s*none|visibility:\s*hidden/)
    assert.match(css, /data:image\/svg\+xml/)
  })

  it('honors both decoration off paths while retaining readable typography', () => {
    assert.ok(feature)
    for (const profile of UI_PROFILES) {
      for (const override of [{ frame: 'none' as const }, { ornamentStrength: 0 }]) {
        const css = feature.buildCompositionCss(profile, { ...presentationForProfile(profile), ...override }, parts)
        assert.doesNotMatch(css, /mask-image:|data:image|::before|::after/, `${profile} must really switch ornaments off`)
        assert.match(css, /h2|h3/)
      }
    }
  })

  it('contains every rule in the supplied preview boundary and only uses noninteractive ornaments', () => {
    assert.ok(feature)
    const root = '#preview[data-skin]'
    for (const profile of UI_PROFILES) {
      const css = feature.buildCompositionCss(profile, presentationForProfile(profile), parts, root)
      for (const [, selectors, declarations] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        assert.ok(selectors.trim().startsWith(root), `${profile}: ${selectors}`)
        assert.doesNotMatch(declarations, /(?:^|[;\n])\s*(?:z-index|order|overflow|transform|height|animation|transition)\s*:|position:\s*fixed/)
        if (/::before|::after/.test(selectors)) assert.match(declarations, /pointer-events:\s*none/)
      }
    }
  })

  it('excludes nested approval and dialog content from prose treatment', () => {
    assert.ok(feature)
    for (const profile of UI_PROFILES) {
      const css = feature.buildCompositionCss(profile, presentationForProfile(profile), parts)
      const proseRules = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].filter(([, selector]) => /\.reading/.test(selector))
      assert.ok(proseRules.length > 0)
      for (const [, selector] of proseRules) {
        assert.match(selector, /:not\(\[role="dialog"\]\)/)
        assert.match(selector, /:not\(\[role="dialog"\] \*\)/)
        assert.match(selector, /:not\(\[data-testid\*="approval"\]\)/)
        assert.match(selector, /:not\(\[data-testid\*="approval"\] \*\)/)
      }
    }
  })

  it('lets the chosen material determine the ornament instead of stamping the profile family everywhere', () => {
    assert.ok(feature)
    const p = presentationForProfile('retro')
    const engraved = feature.buildCompositionCss('retro', p, parts)
    const geometric = feature.buildCompositionCss('retro', { ...p, frame: 'deco' }, parts)
    assert.notEqual(/mask-image: ([^;]+);/.exec(engraved)?.[1], /mask-image: ([^;]+);/.exec(geometric)?.[1])
    assert.match(engraved, /mask-position: center top/)
    assert.match(geometric, /mask-position: right center/)
    assert.match(geometric, /outline: none/)
    assert.doesNotMatch(feature.buildCompositionCss('line', presentationForProfile('line'), parts), /mask-image:/, 'linear design has no large ornamental watermark')
  })
})
