import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ATMOSPHERE_PRESETS, CC_HAHA_PARTS, DEFAULT_PRESENTATION, DEFAULT_TWEAKS, FRAME_IMAGE_LIMITS, PARTICLE_KINDS, PARTICLE_SPRITE_LIMITS, STICKER_MAX_SIZE, applySkinTweaks, buildSkinCss, buildThemeJson, buildThemePack, checkSyntax,
  decorPictureProblem, generate, isWindAffected, parseEffects, parsePet, parseSkinStyle, parseSkinTheme, parseSkinTweaks, parseStickers, petFolderName,
  petManifest, readThemePack, readZip, syntaxColors, terminalColors, writeZip, type ThemeDesign,
} from '../src/index.ts'
import { png } from './fixtures/png.ts'

const WEBP = new Uint8Array(Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64'))

function design(over: Partial<ThemeDesign> = {}): ThemeDesign {
  return {
    mode: 'dark', nh: 250, nc: 0.012, ah: 210, acc: 0.11, radius: 1.2, overrides: { light: {}, dark: {} },
    background: { fx: 0.5, fy: 0.4, zoom: 1, blur: 4, read: { light: 0.9, dark: 0.8 } },
    name: '装饰', author: 'tester', license: 'cc0', version: '1.0.0', remixOf: null,
    style: { bubble: 'tint', glow: 0.6, accentActive: true, details: true, syntax: true, terminal: true },
    effects: { particles: { kind: 'snow', density: 0.5, speed: 0.4, size: 0.5, opacity: 0.8, color: null, where: 'home' }, motion: { drift: 0.3, parallax: 0.2 } },
    stickers: [
      { ext: 'png', anchor: 'hero', layer: 'front', size: 120, x: 0, y: -4, opacity: 1, where: 'home', flip: false },
      { ext: 'png', anchor: 'sidebar', layer: 'back', size: 160, x: 0, y: 0, opacity: 0.6, where: 'always', flip: true },
    ],
    pet: { name: '小狐', description: '一只测试用的狐狸', ext: 'png' },
    ...over,
  }
}

describe('code and terminal colours', () => {
  it('clear their rules against code blocks, the page and diff lines, for any accent, light and dark', () => {
    for (const ah of [0, 38, 62, 120, 150, 196, 256, 300, 340]) {
      for (const acc of [0.04, 0.12, 0.2]) {
        for (const v of ['light', 'dark'] as const) {
          const T = generate({ mode: v, nh: 80, nc: 0.012, ah, acc, boost: 1 }, v)
          const bad = checkSyntax(syntaxColors(T, v), T).filter(r => !r.pass)
          assert.deepEqual(bad.map(r => `${r.key} ${r.ratio.toFixed(2)}`), [], `accent ${ah}/${acc} ${v}`)
        }
      }
    }
  })

  it('keep the families apart from each other and from the accent', () => {
    const T = generate({ mode: 'light', nh: 80, nc: 0.01, ah: 150, acc: 0.12, boost: 1 }, 'light')
    const s = syntaxColors(T, 'light')
    const coloured = [s.keyword, s.string, s.function, s.number, s.type, s.property]
    assert.equal(new Set(coloured).size, coloured.length)
  })

  it('give the terminal all sixteen colours plus text, cursor and selection', () => {
    const T = generate({ mode: 'dark', nh: 80, nc: 0.01, ah: 38, acc: 0.12 }, 'dark')
    const t = terminalColors(T, 'dark')
    assert.equal(Object.keys(t).length, 19)
    for (const v of Object.values(t)) assert.match(v, /^#[0-9A-F]{6}$/)
    assert.equal(t.red, T['er-ink'])
  })
})

describe('the style section', () => {
  it('reads only known values, falling back to cc-haha’s own look', () => {
    assert.deepEqual(parseSkinStyle({}), { bubble: 'plain', glow: 0, accentActive: false, details: false, radius: 1, syntax: null, terminal: null })
    const s = parseSkinStyle({ style: { bubble: 'url(evil)', glow: 7, accentActive: 'yes', details: true }, shape: { radiusScale: 9 } })
    assert.equal(s.bubble, 'plain'); assert.equal(s.glow, 1); assert.equal(s.accentActive, false); assert.equal(s.details, true); assert.equal(s.radius, 1.6)
    // A colour set with a bad value is dropped as a whole.
    const good = Object.fromEntries(['keyword', 'string', 'function', 'number', 'type', 'property', 'parameter', 'punctuation', 'comment'].map(k => [k, '#112233']))
    assert.ok(parseSkinStyle({ syntax: { light: good, dark: good } }).syntax)
    assert.equal(parseSkinStyle({ syntax: { light: good, dark: { ...good, keyword: 'red; } body { display: none' } } }).syntax, null)
  })

  it('becomes cc-haha’s own variables, and bubble and glow rules on the parts the engine knows', () => {
    const json = buildThemeJson(design(), 'background.webp')
    const parsed = parseSkinTheme(json)
    assert.ok(parsed.ok)
    if (!parsed.ok) return
    const css = buildSkinCss(parsed.theme)
    assert.match(css, /--radius-lg: 14\.4px;/)
    assert.match(css, /--color-code-keyword: #[0-9A-F]{6};/)
    assert.match(css, /--color-diff-syntax-keyword: #[0-9A-F]{6};/)
    assert.match(css, /--color-terminal-ansi-bright-red: #[0-9A-F]{6};/)
    assert.match(css, /--color-surface-user-msg: var\(--cc-ac-soft\);/)
    assert.match(css, /--color-sidebar-item-active: var\(--cc-ac-soft\);/)
    assert.ok(css.includes(`${CC_HAHA_PARTS.userBubble} {\n  box-shadow: inset 0 0 0 1px var(--cc-ac-border);`))
    assert.ok(css.includes(':focus-within'))
    assert.match(css, /caret-color: var\(--cc-ac\)/)
    // Motion: the picture drifts (unless asked for less motion) and leans with the pointer.
    assert.match(css, /@keyframes cc-haha-skin-drift/)
    assert.match(css, /prefers-reduced-motion: no-preference/)
    assert.match(css, /translate: var\(--skin-px, 0px\) var\(--skin-py, 0px\)/)
    assert.match(css, /\[data-skin-idle\] body::before \{ animation-play-state: paused; \}/)
  })

  it('adds nothing for a pack without a style section', () => {
    const json = buildThemeJson(design({ style: undefined, effects: undefined, stickers: undefined, pet: undefined, radius: 1 }), 'background.webp')
    assert.equal('style' in json, false)
    const parsed = parseSkinTheme(json)
    assert.ok(parsed.ok)
    if (!parsed.ok) return
    const css = buildSkinCss(parsed.theme)
    assert.doesNotMatch(css, /--color-code-|--radius-|--color-terminal-|cc-haha-skin-drift/)
  })
})

describe('effects, stickers and the pet', () => {
  it('reads effects from the short lists only', () => {
    assert.deepEqual(parseEffects({}), { particles: null, motion: null })
    for (const kind of PARTICLE_KINDS) assert.equal(parseEffects({ effects: { particles: { kind } } }).particles?.kind, kind)
    const fx = parseEffects({ effects: { particles: { kind: 'snow', density: 4, color: 'javascript:', where: 'everywhere' }, motion: { drift: -1, parallax: 0 } } })
    assert.equal(fx.particles?.density, 1); assert.equal(fx.particles?.color, null); assert.equal(fx.particles?.where, 'home')
    assert.equal(fx.motion, null, 'no motion when both are zero')
    assert.equal(parseEffects({ effects: { particles: { kind: 'fire' } } }).particles, null)

    // Second layer & wind: distinct kind kept, duplicate kind dropped, wind clamped and omitted at defaults.
    const layered = parseEffects({
      effects: {
        particles: { kind: 'aurora', density: 0.4, speed: 0.3, size: 0.5, opacity: 0.7, color: null, where: 'home' },
        second: { kind: 'snow', density: 0.5, speed: 0.4, size: 0.5, opacity: 0.8, color: '#ffffff', where: 'always' },
        wind: { strength: 2.5, direction: -3 },
      },
    })
    assert.equal(layered.second?.kind, 'snow')
    assert.equal(layered.second?.color, '#FFFFFF')
    assert.equal(layered.second?.where, 'always')
    assert.deepEqual(layered.wind, { strength: 1, direction: -1 })
    const sameKind = parseEffects({
      effects: {
        particles: { kind: 'snow' },
        second: { kind: 'snow' },
        wind: { strength: 0.5, direction: 0 },
      },
    })
    assert.equal(sameKind.second, undefined, 'same kind as primary is dropped')
    assert.equal(sameKind.wind, undefined, 'default wind is omitted')

    // Custom particle sprites: valid sprite + habit kept, invalid filename rejected, two distinct sprites allowed.
    const customFx = parseEffects({
      effects: {
        particles: { kind: 'custom', sprite: 'particle.png', habit: 'rise', density: 0.4, speed: 0.3, size: 0.6, opacity: 0.9, where: 'always' },
        second: { kind: 'custom', sprite: 'particle-2.webp', habit: 'float', density: 0.3, speed: 0.25, size: 0.5, opacity: 0.7, where: 'home' },
      },
    })
    assert.equal(customFx.particles?.kind, 'custom')
    assert.equal(customFx.particles?.sprite, 'particle.png')
    assert.equal(customFx.particles?.habit, 'rise')
    assert.equal(customFx.particles?.color, null)
    assert.equal(customFx.second?.kind, 'custom')
    assert.equal(customFx.second?.sprite, 'particle-2.webp')
    assert.equal(customFx.second?.habit, 'float')
    assert.equal(isWindAffected(customFx.particles), true)
    assert.equal(isWindAffected(customFx.second), false)
    assert.equal(parseEffects({ effects: { particles: { kind: 'custom', sprite: '../evil.png' } } }).particles, null)
    assert.equal(parseEffects({ effects: { particles: { kind: 'custom', sprite: 'particle.svg' } } }).particles, null)
    const dupCustom = parseEffects({
      effects: {
        particles: { kind: 'custom', sprite: 'particle.png', habit: 'fall' },
        second: { kind: 'custom', sprite: 'particle.png', habit: 'rise' },
      },
    })
    assert.equal(dupCustom.second, undefined, 'duplicate custom sprite file is dropped')

    // All 8 curated atmosphere presets round-trip through parseEffects without losing layers or wind.
    assert.equal(ATMOSPHERE_PRESETS.length, 8)
    for (const preset of ATMOSPHERE_PRESETS) {
      const parsed = parseEffects({ effects: preset.effects })
      assert.equal(parsed.particles?.kind, preset.effects.particles?.kind, preset.id)
      assert.equal(parsed.second?.kind, preset.effects.second?.kind, preset.id)
      assert.notEqual(parsed.particles?.kind, parsed.second?.kind, `${preset.id} uses two distinct layers`)
    }
  })

  it('keeps stickers to four, in known places, sized for the place', () => {
    const list = parseStickers({ stickers: [
      { file: 'sticker-1.png', anchor: 'composer', size: 999 },
      { file: '../evil.png', anchor: 'hero' },
      { file: 'sticker-2.webp', anchor: 'tab-bar' },
      { file: 'sticker-2.webp', anchor: 'sidebar', layer: 'front' },
      { file: 'sticker-2.webp', anchor: 'corner' },
      { file: 'sticker-3.png', anchor: 'hero', where: 'always' },
      { file: 'sticker-4.png', anchor: 'corner-left' },
      { file: 'sticker-1.png', anchor: 'corner' },
    ] })
    assert.deepEqual(list.map(s => s.file), ['sticker-1.png', 'sticker-2.webp', 'sticker-3.png', 'sticker-4.png'])
    assert.equal(list[0].size, STICKER_MAX_SIZE.composer)
    assert.equal(list[1].layer, 'back', 'the sidebar sticker is always behind')
    assert.equal(list[2].where, 'home', 'the hero is only on the new-session page')
  })

  it('names the pet’s folder the way cc-haha accepts and writes cc-haha’s single-image pet.json', () => {
    assert.equal(petFolderName('official-ink'), 'theme-official-ink')
    assert.equal(petFolderName('hs--odd-'), 'theme-hs-odd')
    assert.match(petFolderName('a'.repeat(64)), /^[a-z0-9]+(-[a-z0-9]+)*$/)
    assert.ok(petFolderName('a'.repeat(64)).length <= 73)
    const pet = parsePet({ pet: { file: 'pet.png', name: '小狐' } })
    assert.ok(pet)
    assert.deepEqual(petManifest(pet!, 'pet.png'), { displayName: '小狐', description: '', manifestVersion: 1, renderer: { kind: 'single-image', version: 1, motionProfile: 'soft-spring-v1', imagePath: 'pet.png' } })
    assert.equal(parsePet({ pet: { file: 'pet.gif', name: 'x' } }), null)
    assert.equal(parsePet({ pet: { file: 'pet.png', name: '' } }), null)
  })

  it('refuses sticker and pet pictures that are not what they say, too big or animated', () => {
    const limits = { bytes: 1 << 20, minSide: 16, maxSide: 1024 }
    assert.equal(decorPictureProblem(png(64, 64), 'sticker-1.png', limits), null)
    assert.equal(decorPictureProblem(png(64, 64), 'sticker-1.webp', limits), 'type')
    assert.equal(decorPictureProblem(png(8, 8), 'sticker-1.png', limits), 'size')
    assert.equal(decorPictureProblem(png(2000, 20), 'sticker-1.png', limits), 'size')
    const apng = png(64, 64)
    const animated = new Uint8Array(apng.length + 20)
    animated.set(apng.subarray(0, 33)); animated.set([0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], 33); animated.set(apng.subarray(33), 53)
    assert.equal(decorPictureProblem(animated, 'sticker-1.png', limits), 'animated')
  })

  it('travel in the pack and come back the same', async () => {
    const d = design()
    const files = await buildThemePack(d, { data: WEBP, ext: 'webp' }, { createdAt: '2026-10-19T00:00:00Z', stickers: [{ data: png(40, 30) }, { data: png(80, 80) }], pet: { data: png(64, 64) } })
    assert.deepEqual(files.map(f => f.path), ['manifest.json', 'theme.json', 'background.webp', 'sticker-1.png', 'sticker-2.png', 'pet.png', 'README.txt'])
    const read = await readThemePack(await readZip(writeZip(files)))
    assert.deepEqual(read.design.style, d.style)
    assert.deepEqual(read.design.effects, d.effects)
    assert.deepEqual(read.design.stickers, d.stickers)
    assert.deepEqual(read.design.pet, d.pet)
    assert.equal(read.stickers.length, 2)
    assert.equal(read.pet?.file, 'pet.png')
    // Saving again gives the same theme.json.
    const again = await buildThemePack(read.design, { data: WEBP, ext: 'webp' }, { createdAt: '2026-10-19T00:00:00Z', stickers: read.stickers, pet: read.pet })
    assert.deepEqual(again.find(f => f.path === 'theme.json')!.data, files.find(f => f.path === 'theme.json')!.data)
  })

  it('refuses a pack whose sticker is missing or broken', async () => {
    const files = await buildThemePack(design({ pet: null }), { data: WEBP, ext: 'webp' }, { createdAt: '2026-10-19T00:00:00Z', stickers: [{ data: png(40, 30) }, { data: png(80, 80) }] })
    const map = await readZip(writeZip(files.filter(f => f.path !== 'manifest.json' && f.path !== 'sticker-2.png')))
    await assert.rejects(readThemePack(map), /sticker-2\.png/)
    map.set('sticker-2.png', WEBP)
    await assert.rejects(readThemePack(map), /扩展名/)
    await assert.rejects(buildThemePack(design({ pet: null }), null, { createdAt: 'x', stickers: [{ data: png(40, 30) }] }), /sticker-2\.png/)
  })

  it('packs, validates and reads back custom particle sprites (primary + second)', async () => {
    const sprite1 = png(48, 48)
    const sprite2 = png(32, 32)
    const d = design({
      stickers: [],
      pet: null,
      effects: {
        particles: { kind: 'custom', sprite: 'particle.png', habit: 'fall', density: 0.4, speed: 0.35, size: 0.55, opacity: 0.9, color: null, where: 'home' },
        second: { kind: 'custom', sprite: 'particle-2.png', habit: 'rise', density: 0.3, speed: 0.3, size: 0.45, opacity: 0.8, color: null, where: 'always' },
        wind: { strength: 0.7, direction: 0.4 },
        motion: null,
      },
    })
    const files = await buildThemePack(d, { data: WEBP, ext: 'webp' }, {
      createdAt: '2026-11-24T00:00:00Z',
      particleSprites: { 'particle.png': { data: sprite1 }, 'particle-2.png': { data: sprite2 } },
    })
    assert.ok(files.some(f => f.path === 'particle.png'))
    assert.ok(files.some(f => f.path === 'particle-2.png'))
    const read = await readThemePack(await readZip(writeZip(files)))
    assert.deepEqual(read.design.effects, d.effects)
    assert.deepEqual(read.particleSprites['particle.png']?.data, sprite1)
    assert.deepEqual(read.particleSprites['particle-2.png']?.data, sprite2)

    // Oversized (>256px) or missing custom sprite is refused.
    assert.equal(decorPictureProblem(png(300, 48), 'particle.png', PARTICLE_SPRITE_LIMITS), 'size')
    await assert.rejects(
      buildThemePack(d, { data: WEBP, ext: 'webp' }, { createdAt: 'x', particleSprites: { 'particle.png': { data: png(300, 48) }, 'particle-2.png': { data: sprite2 } } }),
      /粒子图/,
    )
    await assert.rejects(
      buildThemePack(d, { data: WEBP, ext: 'webp' }, { createdAt: 'x', particleSprites: { 'particle.png': { data: sprite1 } } }),
      /particle-2\.png/,
    )
    const missingMap = await readZip(writeZip(files.filter(f => f.path !== 'manifest.json' && f.path !== 'particle-2.png')))
    await assert.rejects(readThemePack(missingMap), /particle-2\.png/)
  })

  it('packs, validates and reads back a custom 9-slice border frame image', async () => {
    const framePng = png(128, 128)
    const d = design({
      stickers: [],
      pet: null,
      presentation: { ...DEFAULT_PRESENTATION, frame: 'custom', frameImage: 'frame.png', frameSlice: [16, 20, 16, 20], ornamentStrength: 0.8 },
    })
    const files = await buildThemePack(d, { data: WEBP, ext: 'webp' }, {
      createdAt: '2026-11-24T00:00:00Z',
      frameImage: { data: framePng },
    })
    assert.ok(files.some(f => f.path === 'frame.png'))
    const read = await readThemePack(await readZip(writeZip(files)))
    assert.equal(read.design.presentation?.frame, 'custom')
    assert.equal(read.design.presentation?.frameImage, 'frame.png')
    assert.deepEqual(read.design.presentation?.frameSlice, [16, 20, 16, 20])
    assert.deepEqual(read.frameImage?.data, framePng)

    // Oversized (>512px) or missing custom frame image is refused.
    assert.equal(decorPictureProblem(png(600, 64), 'frame.png', FRAME_IMAGE_LIMITS), 'size')
    await assert.rejects(
      buildThemePack(d, { data: WEBP, ext: 'webp' }, { createdAt: 'x', frameImage: { data: png(600, 64) } }),
      /边框图/,
    )
    await assert.rejects(
      buildThemePack(d, { data: WEBP, ext: 'webp' }, { createdAt: 'x' }),
      /frame\.png/,
    )
    const missingFrame = await readZip(writeZip(files.filter(f => f.path !== 'manifest.json' && f.path !== 'frame.png')))
    await assert.rejects(readThemePack(missingFrame), /frame\.png/)
  })
})

describe('someone’s own adjustments', () => {
  it('read in range, and default to the theme as made', () => {
    assert.deepEqual(parseSkinTweaks(null), DEFAULT_TWEAKS)
    assert.deepEqual(parseSkinTweaks({ surface: -9, glass: 99, effects: 2, smooth: true, motion: false, stickers: 'no' }), { surface: -0.2, glass: 32, effects: 1, smooth: true, motion: false, stickers: true })
    assert.equal(parseSkinTweaks({ smooth: 'yes' }).smooth, false)
  })

  it('open only the regions without running text, and switch effects, motion and stickers off', () => {
    const parsed = parseSkinTheme(buildThemeJson(design(), 'background.webp'))
    assert.ok(parsed.ok)
    if (!parsed.ok) return
    const t = parsed.theme
    t.effects.second = { kind: 'stars', density: 0.4, speed: 0.3, size: 0.4, opacity: 0.8, color: null, where: 'home' }
    const less = applySkinTweaks(t, { surface: -0.2, glass: 4, effects: 0, smooth: false, motion: false, stickers: false })
    for (const v of ['light', 'dark'] as const) {
      const a = t.look!.regions[v], b = less.look!.regions[v]
      assert.equal(b.col, a.col, 'the reading column keeps its surface')
      assert.equal(b.side, a.side)
      assert.ok(b.home <= a.home && b.home >= 0)
      assert.ok(b.scrim >= a.scrim, 'the title keeps its backing')
    }
    assert.equal(less.look!.glass, 4)
    assert.equal(less.effects.particles, null)
    assert.equal(less.effects.second, undefined)
    assert.equal(less.effects.motion, null)
    assert.deepEqual(less.stickers, [])
    const more = applySkinTweaks(t, { ...DEFAULT_TWEAKS, surface: 0.2 })
    assert.ok(more.look!.regions.dark.col > t.look!.regions.dark.col)
  })
})
