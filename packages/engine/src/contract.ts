/**
 * Custom theme packs: what a pack may carry and how each value is checked.
 *
 * Shared by the main process (which validates and stores packs) and the
 * renderer (which applies them), so the two can never disagree about what a
 * pack means. A pack can only re-colour the app: it gives values for the same
 * `--cc-*` source tokens the six built-in palettes define in
 * theme/globals.css, plus an optional background picture. It carries no
 * selectors, no free-form CSS, no URLs and no script — every value is matched
 * against a narrow pattern, so nothing a pack says can break out of a
 * declaration.
 *
 * Why tokens and nothing else: the 2026-10 Porcelain redesign touched ~300
 * files, yet not one `--cc-*` name changed. The token layer is the part of the
 * app a theme can rely on across releases; class names and DOM shape are not.
 */

export const CUSTOM_THEME_FORMAT = 'cc-haha-skin/theme@1'
/** Packs exported before the format was renamed; read the same way. */
const LEGACY_THEME_FORMATS: readonly string[] = ['haha-skin/theme@1']

/**
 * The `--cc-*` source tokens, without the prefix — the set every built-in palette defines.
 * cc-haha 0.7.5 added five more, `--cc-series-1…5`, the colours of its Token usage charts.
 * Those stay cc-haha's: it checks them per palette (lightness band, colour-blind separation,
 * contrast), and a theme sits on the light or dark palette the person chose, so the chart
 * keeps the set made for that ground.
 */
export const CUSTOM_THEME_TOKENS = [
  'bg', 's0', 's1', 's2', 'bd', 'bd2', 'bd-strong', 'tab-edge', 'tab-sep', 't1', 't2', 't3',
  'ac', 'ac2', 'ac-soft', 'ac-soft-hover', 'ac-border', 'ac-ink', 'on-ac',
  'ok', 'ok-soft', 'ok-ink', 'wn', 'wn-soft', 'wn-ink',
  'er', 'er-soft', 'er-soft-hover', 'er-ink', 'info', 'info-soft', 'info-ink',
  'teal', 'teal-soft', 'teal-border', 'teal-icon',
  'diff-add', 'diff-add-gutter', 'diff-add-word', 'diff-del', 'diff-del-gutter', 'diff-del-word',
  'diff-mark', 'diff-mark-gutter', 'code',
  'heat-0', 'heat-1', 'heat-2', 'heat-3', 'heat-4',
  'shadow-card', 'shadow-composer', 'shadow-overlay',
  'bg-rgb', 's1-rgb', 't1-rgb', 't2-rgb', 'bd2-rgb', 'ac-rgb', 'er-rgb', 'scrim-rgb',
] as const

export type CustomThemeToken = (typeof CUSTOM_THEME_TOKENS)[number]
export type CustomThemeVariant = 'light' | 'dark'
export type CustomThemeTokens = Partial<Record<CustomThemeToken, string>>

/** A variant with fewer real colours than this is not a theme, just noise. */
export const CUSTOM_THEME_MIN_TOKENS_PER_VARIANT = 12

export const CUSTOM_THEME_BACKGROUND_TYPES = {
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
} as const
export type CustomThemeBackgroundMime = (typeof CUSTOM_THEME_BACKGROUND_TYPES)[keyof typeof CUSTOM_THEME_BACKGROUND_TYPES]

/** How opaque the app's two big surfaces stay over the picture. */
export type CustomThemeSurfaceAlpha = { main: number; sidebar: number }

export type CustomThemeBackground = {
  file: string
  mimeType: CustomThemeBackgroundMime
  /** Which point of the picture sits at the window's centre, 0–1 each way. */
  focusX: number
  focusY: number
  /** Softening applied to the picture, in CSS pixels. */
  blur: number
  alpha: Record<CustomThemeVariant, CustomThemeSurfaceAlpha>
}

export type CustomThemeDefinition = {
  id: string
  name: string
  author: string | null
  license: string | null
  version: string
  variants: Record<CustomThemeVariant, CustomThemeTokens>
  background: CustomThemeBackground | null
}

/** Surfaces never go thinner than this, whatever a pack asks: text has to stay on something. */
export const CUSTOM_THEME_MIN_SURFACE_ALPHA = 0.5
export const CUSTOM_THEME_MAX_BLUR = 24

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const RGB_TRIPLET = /^(\d{1,3}), ?(\d{1,3}), ?(\d{1,3})$/
const SHADOW_LAYER = /^0 (\d{1,2})px (\d{1,2})px rgba\((\d{1,3}), (\d{1,3}), (\d{1,3}), (0|1|0?\.\d{1,3}|1\.0{1,3})\)$/
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,63}$/
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/
const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const byteOk = (value: string) => Number(value) <= 255

/**
 * The value a token may take, normalised, or `null` when it is not one. Colour
 * tokens take `#RRGGBB`; `*-rgb` tokens take `r, g, b`; shadows take one to
 * three `0 Npx Npx rgba(…)` layers — exactly the shapes globals.css uses.
 */
export function normalizeCustomThemeValue(token: CustomThemeToken, raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null
  const value = raw.trim()
  if (token.endsWith('-rgb')) {
    const m = RGB_TRIPLET.exec(value)
    if (!m || !byteOk(m[1]) || !byteOk(m[2]) || !byteOk(m[3])) return null
    return `${Number(m[1])}, ${Number(m[2])}, ${Number(m[3])}`
  }
  if (token.startsWith('shadow-')) {
    const layers = value.split(/,\s*(?=0 \d)/)
    if (layers.length < 1 || layers.length > 3) return null
    for (const layer of layers) {
      const m = SHADOW_LAYER.exec(layer.trim())
      if (!m || !byteOk(m[3]) || !byteOk(m[4]) || !byteOk(m[5])) return null
    }
    return layers.map(layer => layer.trim()).join(', ')
  }
  return HEX_COLOR.test(value) ? value.toUpperCase() : null
}

const TOKEN_SET = new Set<string>(CUSTOM_THEME_TOKENS)

/** Keep only known tokens with valid values. Accepts names with or without the `--cc-` prefix. */
export function normalizeCustomThemeTokens(raw: unknown): { tokens: CustomThemeTokens; rejected: string[] } {
  const tokens: CustomThemeTokens = {}
  const rejected: string[] = []
  if (!isRecord(raw)) return { tokens, rejected }
  for (const [key, value] of Object.entries(raw)) {
    const name = key.startsWith('--cc-') ? key.slice(5) : key
    if (!TOKEN_SET.has(name)) { rejected.push(key); continue }
    const normalized = normalizeCustomThemeValue(name as CustomThemeToken, value)
    if (normalized === null) { rejected.push(key); continue }
    tokens[name as CustomThemeToken] = normalized
  }
  return { tokens, rejected }
}

const RESERVED_THEME_IDS = new Set(['constructor', 'prototype', '__proto__'])

export function isCustomThemeId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value) && !RESERVED_THEME_IDS.has(value)
}

export function sanitizeCustomThemeText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || text.length > maxLength || CONTROL_CHARACTERS.test(text)) return null
  return text
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function surfaceAlpha(raw: unknown): CustomThemeSurfaceAlpha {
  const record = isRecord(raw) ? raw : {}
  // The studio writes {col, side, …}; a stored pack writes {main, sidebar}.
  const main = clampNumber(record.main ?? record.col, CUSTOM_THEME_MIN_SURFACE_ALPHA, 1, 0.9)
  const sidebar = clampNumber(record.sidebar ?? record.side, CUSTOM_THEME_MIN_SURFACE_ALPHA, 1, main)
  return { main, sidebar }
}

export type CustomThemeParseResult =
  | { ok: true; variants: Record<CustomThemeVariant, CustomThemeTokens>; background: CustomThemeBackground | null; rejected: string[] }
  | { ok: false; reason: string }

/**
 * Read a theme.json — the shape the cc-haha-skin studio exports, or the
 * normalised shape this app stores — into checked parts. Unknown tokens are
 * dropped and reported, never applied.
 */
export function parseCustomThemeJson(raw: unknown): CustomThemeParseResult {
  if (!isRecord(raw)) return { ok: false, reason: 'theme.json is not an object' }
  const format = raw.$format ?? raw.format
  if (format !== CUSTOM_THEME_FORMAT && !LEGACY_THEME_FORMATS.includes(String(format))) {
    return { ok: false, reason: `Unsupported theme format: ${String(format).slice(0, 40)}` }
  }
  if (!isRecord(raw.variants)) return { ok: false, reason: 'theme.json has no variants' }

  const rejected: string[] = []
  const variants = {} as Record<CustomThemeVariant, CustomThemeTokens>
  for (const variant of ['light', 'dark'] as const) {
    const source = raw.variants[variant]
    const { tokens, rejected: dropped } = normalizeCustomThemeTokens(isRecord(source) && isRecord(source.tokens) ? source.tokens : source)
    rejected.push(...dropped.map(key => `${variant}:${key}`))
    if (Object.keys(tokens).length < CUSTOM_THEME_MIN_TOKENS_PER_VARIANT) {
      return { ok: false, reason: `The ${variant} variant has too few valid colours` }
    }
    variants[variant] = tokens
  }

  let background: CustomThemeBackground | null = null
  if (raw.background !== null && raw.background !== undefined) {
    if (!isRecord(raw.background)) return { ok: false, reason: 'background is not an object' }
    const bg = raw.background
    const file = typeof bg.file === 'string' ? bg.file : ''
    const ext = /^background\.(png|webp|jpe?g)$/.exec(file)?.[1] as keyof typeof CUSTOM_THEME_BACKGROUND_TYPES | undefined
    if (!ext) return { ok: false, reason: 'background.file must be background.png, .webp or .jpg' }
    const focus = isRecord(bg.focus) ? bg.focus : {}
    const alphaSource = isRecord(bg.alpha) ? bg.alpha : isRecord(bg.surfaceAlpha) ? bg.surfaceAlpha : {}
    background = {
      file,
      mimeType: CUSTOM_THEME_BACKGROUND_TYPES[ext],
      focusX: clampNumber(bg.focusX ?? focus.x, 0, 1, 0.5),
      focusY: clampNumber(bg.focusY ?? focus.y, 0, 1, 0.5),
      blur: clampNumber(bg.blur, 0, CUSTOM_THEME_MAX_BLUR, 0),
      alpha: { light: surfaceAlpha(alphaSource.light), dark: surfaceAlpha(alphaSource.dark) },
    }
  }
  return { ok: true, variants, background, rejected }
}

export function parseCustomThemeVersion(value: unknown): string {
  return typeof value === 'string' && VERSION_PATTERN.test(value) ? value : '1.0.0'
}

/* ── Applying a theme ──────────────────────────────────────────────── */

/** cc-haha's built-in palettes on a dark ground (0.7.9 added neutral-dark, 深灰). */
export const DARK_PALETTE_NAMES: readonly string[] = ['dark', 'ink-blue', 'neutral-dark']
const DARK_GROUNDS = DARK_PALETTE_NAMES.map(name => `[data-theme="${name}"]`).join(', ')
const NOT_DARK = DARK_PALETTE_NAMES.map(name => `:not([data-theme="${name}"])`).join('')

function declarations(tokens: CustomThemeTokens, indent = '  '): string {
  return CUSTOM_THEME_TOKENS
    .filter(token => tokens[token] !== undefined)
    // Re-checked here as well: the renderer never trusts what it was handed.
    .map(token => [token, normalizeCustomThemeValue(token, tokens[token])] as const)
    .filter((entry): entry is readonly [CustomThemeToken, string] => entry[1] !== null)
    .map(([token, value]) => `${indent}--cc-${token}: ${value};`)
    .join('\n')
}

function rgbOf(hex: string | undefined): string | null {
  if (!hex || !HEX_COLOR.test(hex)) return null
  const n = Number.parseInt(hex.slice(1), 16)
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`
}

const DATA_URL = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/

/**
 * The stylesheet that applies a theme. It sits on top of whichever built-in
 * palette is active: a light ground gets the pack's light variant, a dark
 * ground its dark one, so "follow the system" keeps working untouched. The
 * selectors outrank the built-in `[data-theme="…"]` blocks by specificity, not
 * by source order, so where the style element lands does not matter.
 */
export function buildCustomThemeCss(theme: Pick<CustomThemeDefinition, 'variants' | 'background'>, backgroundDataUrl?: string | null): string {
  const light = `:root[data-custom-theme]${NOT_DARK}`
  const dark = `:root[data-custom-theme]:is(${DARK_GROUNDS})`
  const derived = [
    '  --cc-paper: var(--cc-bg);',
    '  --cc-paper-rgb: var(--cc-bg-rgb);',
    '  --cc-user-msg: var(--cc-s1);',
  ].join('\n')
  const parts = [
    `${light} {\n${[declarations(theme.variants.light), derived].filter(Boolean).join('\n')}\n}`,
    `${dark} {\n${[declarations(theme.variants.dark), derived].filter(Boolean).join('\n')}\n}`,
  ]
  const bg = theme.background
  if (bg && backgroundDataUrl && DATA_URL.test(backgroundDataUrl)) {
    // Values only. Which surfaces let the picture through is decided by the
    // app's own rules in theme/globals.css (`[data-custom-theme-bg]`).
    const blur = Math.min(CUSTOM_THEME_MAX_BLUR, Math.max(0, bg.blur))
    parts.push(`:root[data-custom-theme-bg] {
  --cc-custom-wall: url("${backgroundDataUrl}");
  --cc-custom-wall-x: ${(bg.focusX * 100).toFixed(1)}%;
  --cc-custom-wall-y: ${(bg.focusY * 100).toFixed(1)}%;
  --cc-custom-wall-blur: ${blur}px;
}`)
    for (const variant of ['light', 'dark'] as const) {
      const selector = variant === 'light'
        ? `:root[data-custom-theme-bg]${NOT_DARK}`
        : `:root[data-custom-theme-bg]:is(${DARK_GROUNDS})`
      const a = bg.alpha[variant]
      const main = Math.max(CUSTOM_THEME_MIN_SURFACE_ALPHA, Math.min(1, a.main))
      const side = Math.max(CUSTOM_THEME_MIN_SURFACE_ALPHA, Math.min(1, a.sidebar))
      const s0 = rgbOf(theme.variants[variant].s0)
      parts.push(`${selector} {
  --color-background: rgba(var(--cc-bg-rgb), ${main});
  --color-surface: rgba(var(--cc-bg-rgb), ${main});
${s0 ? `  --color-surface-sidebar: rgba(${s0}, ${side});\n` : ''}}`)
    }
  }
  return parts.join('\n\n') + '\n'
}
