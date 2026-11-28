import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { applySkinTweaks, buildSkinCss, buildThemePack, DEFAULT_TWEAKS, parseSkinTheme, parseSkinTweaks, readThemePack, readZip, writeZip, type ThemeDesign } from '../src/index.ts'
const feature = await import('../src/profiles.ts').catch(() => null)
const raw = () => JSON.parse(readFileSync(join(import.meta.dirname, '../../../themes/aurora/theme.json'), 'utf8'))
const theme = () => { const p = parseSkinTheme(raw()); assert.ok(p.ok); return p.theme }

describe('complete interface profiles', () => {
  it('groups every design language once and accepts only known profile values', () => {
    assert.ok(feature, 'profile recipes are implemented')
    const grouped = feature.UI_PROFILE_GROUPS.flatMap(g => g.profiles.map(p => p.id))
    assert.equal(feature.UI_PROFILE_GROUPS.length, 6)
    assert.equal(new Set(grouped).size, 12)
    assert.deepEqual([...grouped].sort(), [...feature.UI_PROFILES].sort())
    for (const id of grouped) { assert.equal(feature.parseUiProfile(id), id); assert.ok(feature.profileGroup(id)) }
    assert.equal(feature.parseUiProfile('url(evil)'), null)
    assert.equal(feature.profileCss('retro;} body{display:none' as never, ':root[data-skin]', { composer: '.c', homeComposer: '.hc', userBubble: '.u' }), '')
    assert.deepEqual(parseSkinTweaks({}), DEFAULT_TWEAKS)
    assert.equal(parseSkinTweaks({ profile: 'vivid' }).profile, 'vivid')
    assert.equal(parseSkinTweaks({ profile: 'bad' }).profile, undefined)
  })
  it('changes interface material and motion, preserves source data and never lowers text surfaces', () => {
    assert.ok(feature)
    const original = theme(), before = JSON.stringify(original)
    const glass = applySkinTweaks(original, parseSkinTweaks({ profile: 'glass' }))
    const vivid = applySkinTweaks(original, parseSkinTweaks({ profile: 'vivid' }))
    const quiet = applySkinTweaks(original, parseSkinTweaks({ profile: 'quiet' }))
    assert.equal(glass.style.bubble, 'glass')
    assert.equal(vivid.style.bubble, 'tint')
    assert.ok(vivid.effects.particles)
    assert.equal(quiet.effects.particles, null); assert.equal(quiet.effects.motion, null)
    assert.deepEqual(quiet.stickers, []); assert.equal(quiet.style.glow, 0)
    for (const styled of [glass, vivid, quiet]) {
      for (const v of ['light', 'dark'] as const) for (const k of ['side', 'col', 'comp'] as const) assert.ok(styled.look!.regions[v][k] >= original.look!.regions[v][k])
      assert.notEqual(buildSkinCss(styled), buildSkinCss(original))
    }
    assert.equal(JSON.stringify(original), before)
    assert.deepEqual(feature.applyUiProfile(quiet), quiet, 'recipes are idempotent')
    for (const profile of feature.UI_PROFILES) {
      const themed = applySkinTweaks(original, parseSkinTweaks({ profile }))
      assert.equal(themed.style.profile, profile)
      assert.notEqual(buildSkinCss(themed), buildSkinCss(original))
    }
  })
  it('retains a profile through a full program-independent theme ZIP round trip', async () => {
    assert.ok(feature)
    const design: ThemeDesign = { mode: 'light', nh: 160, nc: 0.01, ah: 180, acc: 0.1, radius: 1, overrides: { light: {}, dark: {} }, background: null, name: 'Profile test', author: 'Test', license: 'cc0', version: '1.0.0', remixOf: null,
      style: { profile: 'quiet', bubble: 'plain', glow: 0, accentActive: true, details: true, syntax: false, terminal: false } }
    for (const profile of feature.UI_PROFILES) {
      design.style!.profile = profile
      const files = await buildThemePack(design, null, { createdAt: '2026-10-23T00:00:00.000Z' })
      const back = await readThemePack(await readZip(writeZip(files)))
      assert.equal(back.design.style?.profile, profile)
    }
  })
  it('keeps explicit DIY overrides without losing the chosen classification', () => {
    assert.ok(feature)
    const original = theme()
    original.style = { ...original.style, profile: 'quiet', bubble: 'accent', glow: 0.42, radius: 1.4,
      customize: { bubble: true, glow: true, radius: true, effects: true, stickers: true, surface: true } }
    const diy = applySkinTweaks(original, DEFAULT_TWEAKS)
    assert.equal(diy.style.profile, 'quiet')
    assert.equal(diy.style.bubble, 'accent'); assert.equal(diy.style.glow, 0.42); assert.equal(diy.style.radius, 1.4)
    assert.deepEqual(diy.effects, original.effects)
    assert.deepEqual(diy.look?.regions, original.look?.regions)
    const changed = applySkinTweaks(original, parseSkinTweaks({ profile: 'terminal' }))
    assert.equal(changed.style.bubble, 'outline', 'a personal override to another language starts its recipe')
    assert.equal(changed.effects.particles, null)
  })
})
