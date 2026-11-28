import { clamp, contrast, hex, lch, over, parseHex, toLch, triplet, type Lch, type Rgb } from './color.ts'
import { CUSTOM_THEME_TOKENS, type CustomThemeToken } from './contract.ts'

export type Variant = 'light' | 'dark'

/** The few numbers a theme's palette is generated from. */
export type ThemeInputs = {
  /** Which variant the theme opens in. Both variants are always generated. */
  mode: Variant
  /** Neutral hue (degrees) and chroma (0–0.04): the tint of surfaces, borders and text. */
  nh: number
  nc: number
  /** Accent hue (degrees) and chroma (0.02–0.2): buttons, the send key, selection. */
  ah: number
  acc: number
  /** 0–1. Extra contrast headroom for the text tiers when a picture sits behind them. */
  boost?: number
}

/** A finished token set: every `--cc-*` value, without the prefix. */
export type ThemeTokens = Record<CustomThemeToken, string>
export type TokenOverrides = Partial<Record<CustomThemeToken, string>>

export const TOKEN_ORDER: readonly CustomThemeToken[] = CUSTOM_THEME_TOKENS

export type LchTokens = Partial<Record<CustomThemeToken, Lch>>

/**
 * [lightness, multiple of the neutral chroma] for every neutral token,
 * calibrated on cc-haha's own palettes: white/paper for light, dark/ink-blue for dark.
 */
const NEUTRAL: Record<Variant, Partial<Record<CustomThemeToken, [number, number]>>> = {
  light: {
    bg: [0.985, 0.5], s0: [0.957, 1], s1: [0.932, 1.4], s2: [0.97, 0.8], bd: [0.911, 1.7], bd2: [0.857, 2.5],
    'bd-strong': [0.625, 2.2], 'tab-edge': [0.866, 2.6], 'tab-sep': [0.896, 2.6],
    t1: [0.235, 1.5], t2: [0.47, 2.2], t3: [0.535, 2.2], code: [0.965, 1.1],
  },
  dark: {
    bg: [0.232, 0.9], s0: [0.209, 0.75], s1: [0.278, 1.1], s2: [0.255, 1.15], bd: [0.323, 1.6], bd2: [0.4, 2.1],
    'bd-strong': [0.54, 1.8], 'tab-edge': [0.31, 1.6], 'tab-sep': [0.279, 1.3],
    t1: [0.93, 1.1], t2: [0.7, 2.2], t3: [0.632, 1.6], code: [0.209, 0.75],
  },
}

/** Status colours keep their meaning in every theme; only their lightness moves. */
const STATUS = { ok: 152, wn: 72, er: 25, info: 258 } as const
const STATUS_CHROMA: Record<Variant, Record<keyof typeof STATUS, number>> = {
  light: { ok: 0.1, wn: 0.115, er: 0.17, info: 0.155 },
  dark: { ok: 0.088, wn: 0.12, er: 0.15, info: 0.1 },
}

export function lchTokens(inp: ThemeInputs, variant: Variant): LchTokens {
  const dark = variant === 'dark'
  const T: LchTokens = {}
  const { nh, ah } = inp
  const nc = clamp(inp.nc, 0, 0.04)
  const acc = clamp(inp.acc, 0.02, 0.2)
  for (const [k, [L, m]] of Object.entries(NEUTRAL[variant]) as Array<[CustomThemeToken, [number, number]]>) {
    T[k] = [L, Math.min(nc * m, 0.06), nh]
  }
  const boost = clamp(inp.boost ?? 0, 0, 1)
  const dir = dark ? 1 : -1
  T.t1![0] += dir * boost * 0.03
  T.t2![0] += dir * boost * 0.07
  T.t3![0] += dir * boost * 0.08

  const set = (k: CustomThemeToken, v: Lch) => { T[k] = v }
  if (!dark) {
    set('ac', [0.505, acc, ah]); set('ac2', [0.445, acc * 0.92, ah]); set('ac-soft', [0.946, Math.min(0.022, acc * 0.17), ah])
    set('ac-soft-hover', [0.912, acc * 0.24, ah]); set('ac-border', [0.866, acc * 0.32, ah]); set('ac-ink', [0.48, acc * 0.95, ah])
    set('on-ac', [0.995, nc * 0.3, nh])
    for (const [s, h] of Object.entries(STATUS) as Array<[keyof typeof STATUS, number]>) {
      const c = STATUS_CHROMA.light[s]
      set(s, [0.53, c, h]); set(`${s}-soft`, [0.952, 0.018, h]); set(`${s}-ink`, [0.49, c * 0.92, h])
    }
    set('er-soft-hover', [0.905, 0.036, STATUS.er])
    set('teal', [0.506, 0.058, 184]); set('teal-soft', [0.966, 0.005, 184]); set('teal-border', [0.842, 0.02, 186]); set('teal-icon', [0.952, 0.008, 184])
    set('diff-add', [0.958, 0.018, STATUS.ok]); set('diff-add-gutter', [0.93, 0.028, STATUS.ok]); set('diff-add-word', [0.906, 0.038, STATUS.ok])
    set('diff-del', [0.96, 0.015, STATUS.er]); set('diff-del-gutter', [0.927, 0.027, STATUS.er]); set('diff-del-word', [0.876, 0.043, STATUS.er])
    set('diff-mark', [0.955, 0.02, 80]); set('diff-mark-gutter', [0.918, 0.032, 80])
    set('heat-0', [0.95, nc * 1.2, nh]); set('heat-1', [0.889, acc * 0.18, ah]); set('heat-2', [0.777, acc * 0.37, ah])
    set('heat-3', [0.65, acc * 0.6, ah]); set('heat-4', [0.517, acc * 0.9, ah])
  } else {
    set('ac', [0.667, acc, ah]); set('ac2', [0.722, acc * 0.93, ah]); set('ac-soft', [0.3, acc * 0.27, ah])
    set('ac-soft-hover', [0.345, acc * 0.33, ah]); set('ac-border', [0.393, acc * 0.38, ah]); set('ac-ink', [0.68, acc * 0.95, ah])
    set('on-ac', [...T.bg!])
    for (const [s, h] of Object.entries(STATUS) as Array<[keyof typeof STATUS, number]>) {
      const c = STATUS_CHROMA.dark[s]
      set(s, [0.72, c, h]); set(`${s}-soft`, [0.29, 0.032, h]); set(`${s}-ink`, [0.72, c, h])
    }
    set('er-soft-hover', [0.345, 0.056, STATUS.er])
    set('teal', [0.809, 0.086, 184]); set('teal-soft', [0.311, 0.018, 190]); set('teal-border', [0.424, 0.033, 186]); set('teal-icon', [0.35, 0.022, 186])
    set('diff-add', [0.3, 0.032, STATUS.ok]); set('diff-add-gutter', [0.345, 0.042, STATUS.ok]); set('diff-add-word', [0.333, 0.038, STATUS.ok])
    set('diff-del', [0.297, 0.033, STATUS.er]); set('diff-del-gutter', [0.325, 0.04, STATUS.er]); set('diff-del-word', [0.36, 0.052, STATUS.er])
    set('diff-mark', [0.312, 0.03, 82]); set('diff-mark-gutter', [0.346, 0.035, 82])
    set('heat-0', [...T.s1!]); set('heat-1', [0.337, acc * 0.32, ah]); set('heat-2', [0.434, acc * 0.52, ah])
    set('heat-3', [0.538, acc * 0.74, ah]); set('heat-4', [0.642, acc * 0.95, ah])
  }
  return T
}

export type ReadabilityRule = {
  fg: CustomThemeToken
  bg: CustomThemeToken[]
  min: number
  label: string
  /** Fix this pair by moving the ground rather than the text. */
  moveBg?: boolean
}

/** The readability rules — a mirror of desktop/src/theme/contrast.test.ts in cc-haha. */
export const RULES: readonly ReadabilityRule[] = [
  { fg: 't2', bg: ['s2'], min: 4.5, label: '次要文字 · 卡片' },
  { fg: 't3', bg: ['s2', 'bg'], min: 4.5, label: '最弱文字 · 卡片与页面' },
  { fg: 'ok-ink', bg: ['ok-soft'], min: 4.5, label: '成功标签' },
  { fg: 'wn-ink', bg: ['wn-soft'], min: 4.5, label: '警告标签' },
  { fg: 'er-ink', bg: ['er-soft'], min: 4.5, label: '错误标签' },
  { fg: 'info-ink', bg: ['info-soft'], min: 4.5, label: '提示标签' },
  { fg: 'ac-ink', bg: ['ac-soft'], min: 4.5, label: '强调色标签' },
  { fg: 'on-ac', bg: ['ac2'], min: 4.5, label: '主按钮文字', moveBg: true },
  { fg: 'info', bg: ['bg', 's1'], min: 4.5, label: '链接文字' },
  { fg: 't1', bg: ['ac-soft'], min: 4.5, label: '高亮行代码' },
  { fg: 'bd-strong', bg: ['bg', 's2'], min: 3, label: '控件边框' },
  { fg: 'ac', bg: ['code'], min: 3, label: '代码定位线' },
  { fg: 'wn-ink', bg: ['s0', 'bg', 's1'], min: 3, label: '等你处理的三角标' },
  { fg: 'tab-edge', bg: ['s0'], min: 1.3, label: '标签页轮廓' },
]

const fromLch = (t: Lch): Rgb => lch(t[0], t[1], t[2])

/**
 * Push one token's lightness away from its grounds until every pair clears
 * the rule. The margin covers rounding to 8-bit hex afterwards.
 */
function nudge(T: LchTokens, key: CustomThemeToken, grounds: CustomThemeToken[], min: number, dir: number): void {
  for (let i = 0; i < 80; i++) {
    const worst = Math.min(...grounds.map(g => contrast(fromLch(T[key]!), fromLch(T[g]!))))
    if (worst >= min + 0.08) return
    const [L, C, h] = T[key]!
    T[key] = [clamp(L + dir * 0.01, 0, 1), C, h]
    if (T[key]![0] <= 0 || T[key]![0] >= 1) return
  }
}

/** Every token for one variant, overrides applied last. Passes every rule unless an override breaks one. */
export function generate(inp: ThemeInputs, variant: Variant, overrides: TokenOverrides = {}): ThemeTokens {
  const T = lchTokens(inp, variant)
  const away = variant === 'dark' ? 1 : -1 // text gets lighter on dark grounds, darker on light ones
  for (const r of RULES) {
    if (r.moveBg) nudge(T, r.bg[0], [r.fg], r.min, -away)
    else nudge(T, r.fg, r.bg, r.min, away)
  }
  const rgb: Partial<Record<CustomThemeToken, Rgb>> = {}
  for (const [k, v] of Object.entries(T) as Array<[CustomThemeToken, Lch]>) rgb[k] = fromLch(v)
  for (const [k, value] of Object.entries(overrides) as Array<[CustomThemeToken, string]>) {
    const p = parseHex(value)
    if (p && rgb[k]) rgb[k] = p
  }
  return finish(rgb, inp, variant)
}

function finish(rgb: Partial<Record<CustomThemeToken, Rgb>>, inp: ThemeInputs, variant: Variant): ThemeTokens {
  const out: Partial<Record<CustomThemeToken, string>> = {}
  for (const [k, v] of Object.entries(rgb) as Array<[CustomThemeToken, Rgb]>) out[k] = hex(v)
  if (variant === 'dark') {
    const sh = '0, 0, 0'
    out['shadow-card'] = `0 1px 3px rgba(${sh}, 0.35), 0 6px 24px rgba(${sh}, 0.35)`
    out['shadow-composer'] = `0 1px 2px rgba(${sh}, 0.45), 0 14px 44px rgba(${sh}, 0.50)`
    out['shadow-overlay'] = `0 8px 24px rgba(${sh}, 0.50), 0 24px 64px rgba(${sh}, 0.55)`
    out['scrim-rgb'] = '6, 6, 6'
  } else {
    const sh = triplet(lch(0.2, Math.min(inp.nc * 1.6, 0.03), inp.nh))
    out['shadow-card'] = `0 1px 2px rgba(${sh}, 0.05), 0 6px 20px rgba(${sh}, 0.06)`
    out['shadow-composer'] = `0 1px 2px rgba(${sh}, 0.04), 0 8px 28px rgba(${sh}, 0.07)`
    out['shadow-overlay'] = `0 2px 6px rgba(${sh}, 0.05), 0 16px 40px rgba(${sh}, 0.12)`
    out['scrim-rgb'] = triplet(lch(0.19, Math.min(inp.nc, 0.01), inp.nh))
  }
  for (const k of ['bg', 's1', 't1', 't2', 'bd2', 'ac', 'er'] as const) out[`${k}-rgb`] = triplet(rgb[k]!)
  return out as ThemeTokens
}

export type RuleResult = ReadabilityRule & { ratio: number; pass: boolean }

/** Measure every rule on a finished token set. */
export function check(tokens: ThemeTokens): RuleResult[] {
  return RULES.map(r => {
    const fg = parseHex(tokens[r.fg])!
    const worst = Math.min(...r.bg.map(g => contrast(fg, parseHex(tokens[g])!)))
    return { ...r, ratio: worst, pass: worst >= r.min - 0.005 }
  })
}

const RGB_DERIVED_BASES = new Set<CustomThemeToken>(['bg', 's1', 't1', 't2', 'bd2', 'ac', 'er'])

/** Fix failing pairs in a finished token set by moving the offending colour; reports what moved. */
export function repair(tokens: ThemeTokens, variant: Variant): { tokens: ThemeTokens; changed: CustomThemeToken[] } {
  const away = variant === 'dark' ? 1 : -1
  const T: LchTokens = {}
  for (const k of TOKEN_ORDER) {
    const p = parseHex(tokens[k])
    if (p) T[k] = toLch(p)
  }
  const changed = new Set<CustomThemeToken>()
  for (const r of RULES) {
    const key = r.moveBg ? r.bg[0] : r.fg
    const before = T[key]![0]
    if (r.moveBg) nudge(T, key, [r.fg], r.min, -away)
    else nudge(T, key, r.bg, r.min, away)
    if (T[key]![0] !== before) changed.add(key)
  }
  const out = { ...tokens }
  for (const k of changed) {
    out[k] = hex(fromLch(T[k]!))
    if (RGB_DERIVED_BASES.has(k)) {
      const parsed = parseHex(out[k])
      if (parsed) out[`${k}-rgb` as CustomThemeToken] = triplet(parsed)
    }
  }
  return { tokens: out, changed: [...changed] }
}

export type PixelRect = { x0: number; x1: number; y0: number; y1: number }

/**
 * Worst-case contrast (3rd percentile) of text over a translucent surface laid
 * on a region of a picture. `pixels` is RGBA, `width` pixels per row.
 */
export function regionContrast(pixels: ArrayLike<number>, width: number, rect: PixelRect, surfaceHex: string, alpha: number, textHex: string): number {
  const surface = parseHex(surfaceHex)
  const text = parseHex(textHex)
  if (!surface || !text) return 1
  const values: number[] = []
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      const i = (y * width + x) * 4
      values.push(contrast(text, over(surface, [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255], alpha)))
    }
  }
  if (!values.length) return 21
  values.sort((a, b) => a - b)
  return values[Math.floor(values.length * 0.03)]
}
