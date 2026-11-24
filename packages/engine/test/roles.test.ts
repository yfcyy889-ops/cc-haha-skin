import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  PALETTE_ROLES, TOKEN_ORDER, applyRole, applySkinTweaks, buildThemeJson, buildThemePack, colorHarmonies, decodeShareCode,
  encodeShareCode, generate, isDefaultTweaks, parseHex, parseSkinTheme, parseSkinTweaks, readThemePack, readZip,
  resetAllRoles, resetRole, roleForToken, roleIsModified, roleTokens, syncRoleToOtherVariant, toLch, writeZip,
  type ThemeDesign, type ThemeInputs, type VariantOverrides,
} from '../src/index.ts'

const INPUTS: ThemeInputs = { mode: 'dark', nh: 240, nc: 0.014, ah: 38, acc: 0.11 }
const EMPTY: VariantOverrides = { light: {}, dark: {} }

function hueDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

describe('palette roles (packages/engine/src/roles.ts)', () => {
  it('covers all 50 editable colour tokens with no overlaps or gaps', () => {
    const editable = TOKEN_ORDER.filter(k => !k.startsWith('shadow') && !k.endsWith('-rgb'))
    const covered = PALETTE_ROLES.flatMap(r => [r.primary, ...r.followers])
    assert.equal(PALETTE_ROLES.length, 10)
    assert.equal(covered.length, 50)
    assert.equal(new Set(covered).size, 50)
    assert.deepEqual([...covered].sort(), [...editable].sort())
    for (const tok of editable) assert.ok(roleForToken(tok), `${tok} maps to a role`)
  })

  it('keeps the chosen primary hex verbatim without silent modification, and is idempotent', () => {
    for (const [role, picked] of [
      ['ac', '#FF0088'],
      ['bg', '#123456'],
      ['t1', '#F7E9D1'],
      ['bd', '#445566'],
      ['on-ac', '#0A0B0C'],
      ['ok', '#22AA66'],
      ['wn', '#E5B200'],
      ['er', '#D93025'],
      ['info', '#3366FF'],
      ['teal', '#00A39A'],
    ] as const) {
      const ov1 = applyRole(INPUTS, 'dark', EMPTY, role, picked)
      assert.equal(ov1.dark[role], picked, `${role} primary hex must match character-for-character`)
      const tokens = generate(INPUTS, 'dark', ov1.dark)
      assert.equal(tokens[role], picked, `generated ${role} token must preserve verbatim hex`)
      const ov2 = applyRole(INPUTS, 'dark', ov1, role, picked)
      assert.deepEqual(ov2, ov1, `${role} applyRole must be idempotent`)
    }
  })

  it('never touches other roles or the opposite light/dark variant', () => {
    const start = applyRole(INPUTS, 'light', EMPTY, 'ok', '#1E8E3E')
    const after = applyRole(INPUTS, 'dark', start, 'ac', '#9B5DE5')
    assert.deepEqual(after.light, start.light, 'light variant untouched when editing dark')
    for (const role of PALETTE_ROLES) {
      if (role.id === 'ac') continue
      for (const tok of roleTokens(role.id)) {
        assert.equal(after.dark[tok], undefined, `${tok} in role ${role.id} untouched`)
      }
    }
    assert.equal(roleIsModified(after, 'dark', 'ac'), true)
    assert.equal(roleIsModified(after, 'dark', 'bg'), false)
    assert.equal(roleIsModified(after, 'light', 'ok'), true)
  })

  it('handles zero-chroma neutral baseline gracefully and caps derived chroma at 0.2', () => {
    const zeroNeutral: ThemeInputs = { mode: 'light', nh: 200, nc: 0, ah: 210, acc: 0.1 }
    const ov = applyRole(zeroNeutral, 'light', EMPTY, 'bg', '#FFE6EE')
    assert.equal(ov.light.bg, '#FFE6EE')
    assert.ok(ov.light.s0 && ov.light.s1 && ov.light.s2)
    // Follower chroma never exceeds 0.2
    const vivid = applyRole(INPUTS, 'light', EMPTY, 'ac', '#FF00FF')
    for (const tok of roleTokens('ac').slice(1)) {
      const [, c] = toLch(parseHex(vivid.light[tok]!)!)
      assert.ok(c <= 0.205, `${tok} chroma ${c} within cap`)
    }
  })

  it('syncs hue to the other variant while keeping the other variant’s automatic lightness', () => {
    const picked = '#CC3388'
    const ov1 = applyRole(INPUTS, 'dark', EMPTY, 'ac', picked)
    const synced = syncRoleToOtherVariant(INPUTS, 'dark', ov1, 'ac')
    assert.equal(synced.dark.ac, picked)
    assert.ok(synced.light.ac, 'light ac populated by sync')
    const [, , darkH] = toLch(parseHex(picked)!)
    const [lightL, , lightH] = toLch(parseHex(synced.light.ac!)!)
    assert.ok(hueDiff(darkH, lightH) < 5, `synced hue ${lightH} matches source hue ${darkH}`)
    // Light variant automatic ac L is ~0.505 (distinct from dark's ~0.667)
    assert.ok(lightL > 0.42 && lightL < 0.6, `synced light L=${lightL} stays near light auto`)
  })

  it('resets a single role or all roles in the active variant only', () => {
    let ov = applyRole(INPUTS, 'dark', EMPTY, 'ac', '#D946EF')
    ov = applyRole(INPUTS, 'dark', ov, 'bg', '#1A1423')
    ov = applyRole(INPUTS, 'light', ov, 'ac', '#0EA5E9')
    const oneReset = resetRole(ov, 'dark', 'ac')
    assert.equal(roleIsModified(oneReset, 'dark', 'ac'), false)
    assert.equal(roleIsModified(oneReset, 'dark', 'bg'), true)
    assert.equal(roleIsModified(oneReset, 'light', 'ac'), true)
    const allReset = resetAllRoles(ov, 'dark')
    assert.deepEqual(allReset.dark, {})
    assert.deepEqual(allReset.light, ov.light)
  })

  it('preserves role-derived overrides across theme-pack and share-code round trips', async () => {
    let ov = applyRole(INPUTS, 'dark', EMPTY, 'ac', '#E11D48')
    ov = applyRole(INPUTS, 'light', ov, 'bg', '#FBF6EE')
    const design: ThemeDesign = {
      mode: 'dark', nh: INPUTS.nh, nc: INPUTS.nc, ah: INPUTS.ah, acc: INPUTS.acc, radius: 1,
      overrides: ov, background: null, name: '调色盘往返', author: 'tester', license: 'cc0', version: '1.0.0', remixOf: null,
    }
    const files = await buildThemePack(design, null, { createdAt: '2026-11-24T00:00:00Z' })
    const back = await readThemePack(await readZip(writeZip(files)))
    assert.equal(back.design.overrides.dark.ac, '#E11D48')
    assert.equal(back.design.overrides.light.bg, '#FBF6EE')
    assert.deepEqual(back.design.overrides, ov)

    const code = encodeShareCode({ ...INPUTS, radius: 1 }, ov)
    const decoded = decodeShareCode(code)
    assert.equal(decoded.overrides.dark.ac, '#E11D48')
    assert.equal(decoded.overrides.light.bg, '#FBF6EE')
  })

  it('computes complementary, analogous and triadic harmonies preserving hue geometry', () => {
    const h = colorHarmonies('#C96442')
    assert.match(h.complementary, /^#[0-9A-F]{6}$/)
    assert.equal(h.analogous.length, 2)
    assert.equal(h.triadic.length, 2)
    const [, , baseH] = toLch(parseHex('#C96442')!)
    const [, , compH] = toLch(parseHex(h.complementary)!)
    assert.ok(Math.abs(hueDiff(baseH, compH) - 180) < 8)
  })

  it('applies local manager accent tweak via applyRole without mutating the source theme', () => {
    const design: ThemeDesign = {
      mode: 'dark', nh: INPUTS.nh, nc: INPUTS.nc, ah: INPUTS.ah, acc: INPUTS.acc, radius: 1,
      overrides: EMPTY, background: null, name: '微调测试', author: 'tester', license: 'cc0', version: '1.0.0', remixOf: null,
    }
    const parsed = parseSkinTheme(buildThemeJson(design, null))
    assert.equal(parsed.ok, true)
    if (!parsed.ok) return
    const originalLightAc = parsed.theme.variants.light.ac
    const originalDarkAc = parsed.theme.variants.dark.ac
    const tw = parseSkinTweaks({ accent: '#2e7d6f' })
    assert.equal(tw.accent, '#2E7D6F')
    assert.equal(isDefaultTweaks(tw), false)
    assert.equal(isDefaultTweaks(parseSkinTweaks({})), true)
    const tweaked = applySkinTweaks(parsed.theme, tw)
    assert.equal(tweaked.variants.light.ac, '#2E7D6F')
    assert.equal(tweaked.variants.dark.ac, '#2E7D6F')
    assert.equal(tweaked.variants.dark['ac-rgb'], '46, 125, 111')
    // Original theme remains untouched
    assert.equal(parsed.theme.variants.light.ac, originalLightAc)
    assert.equal(parsed.theme.variants.dark.ac, originalDarkAc)
  })
})
