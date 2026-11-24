import { clamp, hex, lch, parseHex, toLch } from './color.ts'
import type { CustomThemeToken } from './contract.ts'
import { generate, lchTokens, type ThemeInputs, type TokenOverrides, type Variant } from './generate.ts'

/**
 * Ten semantic palette roles covering all 50 editable colour tokens of cc-haha
 * (the remaining 3 shadows and 8 `-rgb` triplets are derived automatically by
 * `generate()` / `finish()`).
 *
 * Picking a colour for a role writes the exact chosen hex verbatim to the
 * role's primary token and derives its follower tokens in OKLCH from the
 * automatic baseline (`lchTokens`), never silently mutating the primary colour
 * and never touching any other role or the other light/dark variant.
 */

export type PaletteRoleId = 'bg' | 'bd' | 't1' | 'ac' | 'on-ac' | 'ok' | 'wn' | 'er' | 'info' | 'teal'

export type PaletteRole = {
  id: PaletteRoleId
  label: string
  primary: CustomThemeToken
  followers: readonly CustomThemeToken[]
  /** `'delta'` keeps each follower's automatic ΔL from the primary; `'auto'` keeps each follower's automatic L. */
  lightness: 'delta' | 'auto'
}

export const PALETTE_ROLES: readonly PaletteRole[] = [
  { id: 'bg', label: '背景', primary: 'bg', followers: ['s0', 's1', 's2', 'code', 'heat-0'], lightness: 'delta' },
  { id: 'bd', label: '边框', primary: 'bd', followers: ['bd2', 'bd-strong', 'tab-edge', 'tab-sep'], lightness: 'delta' },
  { id: 't1', label: '文字', primary: 't1', followers: ['t2', 't3'], lightness: 'delta' },
  { id: 'ac', label: '强调色', primary: 'ac', followers: ['ac2', 'ac-soft', 'ac-soft-hover', 'ac-border', 'ac-ink', 'heat-1', 'heat-2', 'heat-3', 'heat-4'], lightness: 'auto' },
  { id: 'on-ac', label: '强调色上的字', primary: 'on-ac', followers: [], lightness: 'auto' },
  { id: 'ok', label: '成功', primary: 'ok', followers: ['ok-soft', 'ok-ink', 'diff-add', 'diff-add-gutter', 'diff-add-word'], lightness: 'auto' },
  { id: 'wn', label: '警告', primary: 'wn', followers: ['wn-soft', 'wn-ink', 'diff-mark', 'diff-mark-gutter'], lightness: 'auto' },
  { id: 'er', label: '错误', primary: 'er', followers: ['er-soft', 'er-soft-hover', 'er-ink', 'diff-del', 'diff-del-gutter', 'diff-del-word'], lightness: 'auto' },
  { id: 'info', label: '信息', primary: 'info', followers: ['info-soft', 'info-ink'], lightness: 'auto' },
  { id: 'teal', label: '青色标记', primary: 'teal', followers: ['teal-soft', 'teal-border', 'teal-icon'], lightness: 'auto' },
] as const

export type VariantOverrides = Record<Variant, TokenOverrides>

const ROLE_BY_ID = new Map<PaletteRoleId, PaletteRole>(PALETTE_ROLES.map(r => [r.id, r]))
const ROLE_BY_TOKEN = new Map<CustomThemeToken, PaletteRoleId>()
for (const role of PALETTE_ROLES) {
  ROLE_BY_TOKEN.set(role.primary, role.id)
  for (const tok of role.followers) ROLE_BY_TOKEN.set(tok, role.id)
}

export function getPaletteRole(id: PaletteRoleId): PaletteRole {
  const role = ROLE_BY_ID.get(id)
  if (!role) throw new Error(`Unknown palette role: ${String(id)}`)
  return role
}

export function roleTokens(id: PaletteRoleId): CustomThemeToken[] {
  const r = getPaletteRole(id)
  return [r.primary, ...r.followers]
}

export function roleForToken(token: CustomThemeToken): PaletteRoleId | null {
  return ROLE_BY_TOKEN.get(token) ?? null
}

export function roleIsModified(overrides: VariantOverrides, variant: Variant, id: PaletteRoleId): boolean {
  const ov = overrides[variant] || {}
  return roleTokens(id).some(tok => tok in ov)
}

function cloneOverrides(overrides: VariantOverrides): VariantOverrides {
  return {
    light: { ...(overrides?.light ?? {}) },
    dark: { ...(overrides?.dark ?? {}) },
  }
}

const NEAR_ZERO_CHROMA = 1e-4
const MAX_DERIVED_CHROMA = 0.2

/**
 * Purely apply a chosen hex colour to `role` in `variant`, returning a new
 * `VariantOverrides` without mutating `overrides`.
 *
 * - Primary token gets the chosen `#RRGGBB` verbatim (normalized uppercase).
 * - Follower tokens take the chosen hue `h`, chroma scaled by `pickedC / autoPrimaryC`
 *   (clamped to 0.2; when `autoPrimaryC` is near zero, uses `pickedC` directly),
 *   and either keep their automatic lightness (`ac/ok/wn/er/info/teal`) or
 *   preserve their automatic ΔL relative to the primary (`bg/bd/t1`).
 */
export function applyRole(
  inputs: ThemeInputs,
  variant: Variant,
  overrides: VariantOverrides,
  role: PaletteRoleId,
  picked: string,
): VariantOverrides {
  const next = cloneOverrides(overrides)
  const rgb = parseHex(picked)
  if (!rgb) return next
  const def = getPaletteRole(role)
  const auto = lchTokens(inputs, variant)
  const exactHex = hex(rgb)
  const [pL, pC, pH] = toLch(rgb)
  const primaryAuto = auto[def.primary]
  if (!primaryAuto) return next
  const [autoPrimaryL, autoPrimaryC] = primaryAuto
  const ratio = autoPrimaryC < NEAR_ZERO_CHROMA ? null : pC / autoPrimaryC

  next[variant][def.primary] = exactHex
  for (const tok of def.followers) {
    const a = auto[tok]
    if (!a) continue
    const [aL, aC] = a
    const c = ratio === null ? clamp(pC, 0, MAX_DERIVED_CHROMA) : clamp(aC * ratio, 0, MAX_DERIVED_CHROMA)
    const L = def.lightness === 'delta' ? clamp(pL + (aL - autoPrimaryL), 0, 1) : aL
    next[variant][tok] = hex(lch(L, c, pH))
  }
  return next
}

/**
 * Sync one role from `fromVariant` to the other variant: preserves the other
 * variant's automatic lightness for every token in the role (including primary)
 * while applying the same hue `h` and chroma scale factor.
 */
export function syncRoleToOtherVariant(
  inputs: ThemeInputs,
  fromVariant: Variant,
  overrides: VariantOverrides,
  role: PaletteRoleId,
): VariantOverrides {
  const next = cloneOverrides(overrides)
  const def = getPaletteRole(role)
  const toVariant: Variant = fromVariant === 'light' ? 'dark' : 'light'
  const sourceHex = overrides[fromVariant]?.[def.primary] ?? generate(inputs, fromVariant, overrides[fromVariant])[def.primary]
  const rgb = parseHex(sourceHex)
  if (!rgb) return next
  const [, pC, pH] = toLch(rgb)
  const autoFrom = lchTokens(inputs, fromVariant)
  const autoTo = lchTokens(inputs, toVariant)
  const fromPrimaryC = autoFrom[def.primary]?.[1] ?? 0
  const ratio = fromPrimaryC < NEAR_ZERO_CHROMA ? null : pC / fromPrimaryC

  for (const tok of [def.primary, ...def.followers]) {
    const a = autoTo[tok]
    if (!a) continue
    const [toL, toC] = a
    const c = ratio === null ? clamp(pC, 0, MAX_DERIVED_CHROMA) : clamp(toC * ratio, 0, MAX_DERIVED_CHROMA)
    next[toVariant][tok] = hex(lch(toL, c, pH))
  }
  return next
}

/** Remove all overrides belonging to `role` in `variant`, restoring automatic colours. */
export function resetRole(overrides: VariantOverrides, variant: Variant, role: PaletteRoleId): VariantOverrides {
  const next = cloneOverrides(overrides)
  for (const tok of roleTokens(role)) delete next[variant][tok]
  return next
}

/** Remove all overrides in `variant`, restoring automatic colours for every role. */
export function resetAllRoles(overrides: VariantOverrides, variant: Variant): VariantOverrides {
  const next = cloneOverrides(overrides)
  next[variant] = {}
  return next
}

/** Complementary (+180°), analogous (±30°), and triadic (±120°) harmonies keeping OKLCH L and C unchanged. */
export function colorHarmonies(hexColor: string): {
  complementary: string
  analogous: [string, string]
  triadic: [string, string]
} {
  const rgb = parseHex(hexColor) ?? [0.5, 0.4, 0.3]
  const [L, C, h] = toLch(rgb)
  const shift = (deg: number) => hex(lch(L, C, (h + deg + 360) % 360))
  return {
    complementary: shift(180),
    analogous: [shift(-30), shift(30)],
    triadic: [shift(-120), shift(120)],
  }
}
