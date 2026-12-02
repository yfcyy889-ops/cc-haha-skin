import { clamp, contrast, hex, lch, parseHex, toLch, type Rgb } from './color.ts'
import { parseUiProfile } from './profiles.ts'
import type { ThemeTokens, Variant } from './generate.ts'

/**
 * The finer parts of a theme, past the 61 colours and the picture: the shape
 * of the person's message bubble, a glow round the composer while typing, the
 * sidebar's selected row in the accent colour, corners, the code colours in
 * conversations and diffs, the terminal's sixteen colours, and small details
 * (text selection, scrollbars, the caret).
 *
 * Almost all of it goes through cc-haha's own semantic variables
 * (`--color-code-*`, `--color-terminal-*`, `--radius-*`, …), which outlive
 * layout changes the way the `--cc-*` tokens do. Only the bubble border and
 * the composer glow name an element, and those selectors live in skin.ts with
 * the rest. A pack still holds values only: a style name from a short list,
 * numbers in a range, and #RRGGBB colours.
 */

export const BUBBLE_STYLES = ['plain', 'tint', 'accent', 'glass', 'outline'] as const
export type BubbleStyle = (typeof BUBBLE_STYLES)[number]

export const SYNTAX_KEYS = ['keyword', 'string', 'function', 'number', 'type', 'property', 'parameter', 'punctuation', 'comment'] as const
export type SyntaxKey = (typeof SYNTAX_KEYS)[number]
export type SyntaxColors = Record<SyntaxKey, string>

/** The least each code colour keeps against the grounds code sits on. Comments are meant to recede, a little. */
export const SYNTAX_MIN: Record<SyntaxKey, number> = {
  keyword: 4.5, string: 4.5, function: 4.5, number: 4.5, type: 4.5, property: 4.5, parameter: 4.5, punctuation: 4.5, comment: 3.5,
}
/** Where code colours appear: code blocks, the page (inline code in diffs), added and removed diff lines. */
export const SYNTAX_GROUNDS = ['code', 'bg', 'diff-add', 'diff-del'] as const

export const SYNTAX_LABELS: Record<SyntaxKey, string> = {
  keyword: '代码高亮 · 关键字', string: '代码高亮 · 字符串', function: '代码高亮 · 函数', number: '代码高亮 · 数字', type: '代码高亮 · 类型',
  property: '代码高亮 · 属性', parameter: '代码高亮 · 参数', punctuation: '代码高亮 · 标点', comment: '代码高亮 · 注释',
}

export const TERMINAL_KEYS = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'bright-black', 'bright-red', 'bright-green', 'bright-yellow', 'bright-blue', 'bright-magenta', 'bright-cyan', 'bright-white',
  'fg', 'cursor', 'selection',
] as const
export type TerminalKey = (typeof TERMINAL_KEYS)[number]
export type TerminalColors = Record<TerminalKey, string>

export type SkinStyle = {
  profile?: import('./profiles.ts').UiProfile
  customize?: Partial<Record<'bubble' | 'glow' | 'radius' | 'effects' | 'stickers' | 'surface', true>>
  bubble: BubbleStyle
  /** Accent glow round the composer while it has focus, 0–1 (0 = none). */
  glow: number
  /** The sidebar's selected conversation in the accent colour. */
  accentActive: boolean
  /** Text selection, scrollbars and the caret in the theme's colours. */
  details: boolean
  /** Corners everywhere, 0.4–1.6 times cc-haha's own. */
  radius: number
  syntax: Record<Variant, SyntaxColors> | null
  terminal: Record<Variant, TerminalColors> | null
}

/** What a pack without a style section gets: cc-haha's own look, corners as the pack says. */
export const PLAIN_STYLE: SkinStyle = { bubble: 'plain', glow: 0, accentActive: false, details: false, radius: 1, syntax: null, terminal: null }

export const STYLE_LIMITS = { radiusMin: 0.4, radiusMax: 1.6 } as const

const HEX = /^#[0-9A-Fa-f]{6}$/
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback)

function colourSet<K extends string>(raw: unknown, keys: readonly K[]): Record<K, string> | null {
  if (!isRecord(raw)) return null
  const out = {} as Record<K, string>
  for (const k of keys) {
    const v = raw[k]
    if (typeof v !== 'string' || !HEX.test(v)) return null
    out[k] = v.toUpperCase()
  }
  return out
}

function perVariant<K extends string>(raw: unknown, keys: readonly K[]): Record<Variant, Record<K, string>> | null {
  if (!isRecord(raw)) return null
  const light = colourSet(raw.light, keys)
  const dark = colourSet(raw.dark, keys)
  return light && dark ? { light, dark } : null
}

/** The style a theme.json asks for, checked. Anything missing or malformed falls back to cc-haha's own look. */
export function parseSkinStyle(theme: unknown): SkinStyle {
  const t = isRecord(theme) ? theme : {}
  const s = isRecord(t.style) ? t.style : {}
  const shape = isRecord(t.shape) ? t.shape : {}
  return {
    ...(parseUiProfile(s.profile) ? { profile: parseUiProfile(s.profile)! } : {}),
    ...(isRecord(s.customize) && Object.keys(s.customize).some(k => ['bubble', 'glow', 'radius', 'effects', 'stickers', 'surface'].includes(k) && (s.customize as Record<string, unknown>)[k] === true)
      ? { customize: Object.fromEntries(Object.entries(s.customize).filter(([k, v]) => ['bubble', 'glow', 'radius', 'effects', 'stickers', 'surface'].includes(k) && v === true)) } : {}),
    bubble: (BUBBLE_STYLES as readonly string[]).includes(s.bubble as string) ? (s.bubble as BubbleStyle) : 'plain',
    glow: num(s.glow, 0, 1, 0),
    accentActive: s.accentActive === true,
    details: s.details === true,
    radius: num(shape.radiusScale, STYLE_LIMITS.radiusMin, STYLE_LIMITS.radiusMax, 1),
    syntax: perVariant(t.syntax, SYNTAX_KEYS),
    terminal: perVariant(t.terminal, TERMINAL_KEYS),
  }
}

/* ── Code colours ──────────────────────────────────────────────────── */

const hueGap = (a: number, b: number) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return Math.min(d, 360 - d) }

/**
 * Push a colour's lightness away from its grounds until it clears `min`
 * against every one (with a little margin for rounding), keeping hue and chroma.
 */
function clear(L: number, C: number, h: number, grounds: Rgb[], min: number, dark: boolean): string {
  const dir = dark ? 1 : -1
  let l = L
  for (let i = 0; i < 90; i++) {
    const rgb = lch(l, C, h)
    if (Math.min(...grounds.map(g => contrast(rgb, g))) >= min + 0.12) return hex(rgb)
    l = clamp(l + dir * 0.01, 0, 1)
    if (l <= 0 || l >= 1) break
  }
  return hex(lch(l, C, h))
}

/**
 * Code colours that belong to the theme: the keyword takes the accent, the
 * others keep the families people expect (strings green, functions blue,
 * numbers orange, types violet) turned away from the accent where they would
 * look alike, all at the theme's own strength. Each clears its rule against
 * code blocks, the page and both kinds of diff line.
 */
export function syntaxColors(T: ThemeTokens, variant: Variant): SyntaxColors {
  const dark = variant === 'dark'
  const grounds = SYNTAX_GROUNDS.map(k => parseHex(T[k])).filter((x): x is Rgb => Boolean(x))
  const [, acC, ah] = toLch(parseHex(T.ac) ?? [0.5, 0.4, 0.3])
  const [, nC, nh] = toLch(parseHex(T.t2) ?? [0.4, 0.4, 0.4])
  const strength = clamp(acC, 0.07, 0.16)
  // A family too close to the accent takes its second hue instead.
  const away = (h: number, alt: number) => (hueGap(h, ah) < 32 ? alt : h)
  const L = dark ? 0.8 : 0.5
  const pick = (h: number, C: number, l = L, key: SyntaxKey = 'keyword') => clear(l, C, h, grounds, SYNTAX_MIN[key], dark)
  return {
    keyword: pick(ah, clamp(strength * 1.05, 0.08, 0.17), L, 'keyword'),
    string: pick(away(148, 178), strength * 0.95, L, 'string'),
    function: pick(away(256, 222), strength, L, 'function'),
    number: pick(away(62, 198), strength, L, 'number'),
    type: pick(away(304, 338), strength * 0.95, L, 'type'),
    property: pick((ah + 330) % 360, strength * 0.8, L, 'property'),
    parameter: pick(nh, Math.max(nC, 0.02), dark ? 0.84 : 0.42, 'parameter'),
    punctuation: pick(nh, Math.min(nC, 0.03), dark ? 0.74 : 0.5, 'punctuation'),
    comment: pick(nh, Math.min(nC, 0.025), dark ? 0.62 : 0.62, 'comment'),
  }
}

export type SyntaxCheck = { key: SyntaxKey; label: string; ratio: number; min: number; pass: boolean }

/** Measure code colours against the grounds code appears on, like the theme's own rules. */
export function checkSyntax(syntax: SyntaxColors, T: ThemeTokens): SyntaxCheck[] {
  const grounds = SYNTAX_GROUNDS.map(k => parseHex(T[k])).filter((x): x is Rgb => Boolean(x))
  return SYNTAX_KEYS.map(key => {
    const fg = parseHex(syntax[key]) ?? [0, 0, 0]
    const ratio = Math.min(...grounds.map(g => contrast(fg, g)))
    return { key, label: SYNTAX_LABELS[key], ratio, min: SYNTAX_MIN[key], pass: ratio >= SYNTAX_MIN[key] - 0.005 }
  })
}

/* ── Terminal colours ──────────────────────────────────────────────── */

/**
 * The terminal's sixteen colours, following the theme's status colours so a
 * red in the terminal is the red of an error in cc-haha (the same palette the
 * VS Code, Windows Terminal and Ghostty exports use).
 */
export function terminalColors(T: ThemeTokens, variant: Variant): TerminalColors {
  const dark = variant === 'dark'
  const [, nc, nh] = toLch(parseHex(T.bg) ?? [0.5, 0.5, 0.5])
  const L = dark ? 0.72 : 0.5
  const Lb = dark ? 0.8 : 0.42
  const c = (l: number, chroma: number, h: number) => hex(lch(l, chroma, h))
  return {
    black: dark ? c(0.3, nc, nh) : T.t1, red: T['er-ink'], green: T['ok-ink'], yellow: T['wn-ink'],
    blue: T['info-ink'], magenta: c(L, 0.12, 310), cyan: T.teal, white: dark ? T.t2 : c(0.86, nc, nh),
    'bright-black': T.t3, 'bright-red': c(Lb, 0.16, 25), 'bright-green': c(Lb, 0.11, 152), 'bright-yellow': c(Lb, 0.12, 80),
    'bright-blue': c(Lb, 0.12, 258), 'bright-magenta': c(Lb, 0.12, 310), 'bright-cyan': c(Lb, 0.08, 190), 'bright-white': dark ? T.t1 : c(0.95, nc, nh),
    fg: T.t1, cursor: T.ac, selection: T['ac-soft-hover'],
  }
}

/* ── The stylesheet ────────────────────────────────────────────────── */

/** cc-haha's corner sizes (theme/globals.css `@theme`), px. Includes v0.9.3 control/card-inner/key semantic radii. */
export const CC_HAHA_RADII: Readonly<Record<string, number>> = { xs: 4, sm: 6, md: 8, control: 9, 'card-inner': 10, key: 11, lg: 12, xl: 16, '2xl': 16, '3xl': 20 }

export type StyleTargets = { userBubble: string; composer: string; homeComposer: string }

const f3 = (x: number) => String(Math.round(x * 1000) / 1000)

/**
 * The rules for a style. `root` is the selector every rule hangs off (the
 * manager's `:root[data-skin]`), `ground(v)` the light/dark attribute.
 */
export function buildStyleCss(style: SkinStyle, targets: StyleTargets, root: string, ground: (v: Variant) => string): string {
  const out: string[] = []
  const vars: string[] = []
  const safeHex = (v: unknown): string | null => (typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : null)
  const radius = num(style.radius, STYLE_LIMITS.radiusMin, STYLE_LIMITS.radiusMax, 1)
  const glow = num(style.glow, 0, 1, 0)
  if (parseUiProfile(style.profile)) vars.push(`  --skin-radius: ${f3(radius)};`)
  if (Math.abs(radius - 1) > 0.001) {
    for (const [k, px] of Object.entries(CC_HAHA_RADII)) vars.push(`  --radius-${k}: ${Math.round(px * radius * 10) / 10}px;`)
  }
  if (style.accentActive) vars.push('  --color-sidebar-item-active: var(--cc-ac-soft);', '  --color-sidebar-item-active-border: var(--cc-ac-border);')
  if (style.details) vars.push('  --color-selection-bg: rgba(var(--cc-ac-rgb), 0.3);', '  --color-selection-fg: var(--cc-t1);')
  const bubbleFill: Record<BubbleStyle, string | null> = {
    plain: null, tint: 'var(--cc-ac-soft)', accent: 'var(--cc-ac2)', glass: 'rgba(var(--cc-bg-rgb), 0.55)', outline: 'transparent',
  }
  if (Object.hasOwn(bubbleFill, style.bubble) && bubbleFill[style.bubble]) vars.push(`  --color-surface-user-msg: ${bubbleFill[style.bubble]};`)
  // Raise specificity to (0,3,0) when ground is present so style tokens beat cc-haha v0.9.3's html[data-theme][data-custom-theme] (0,2,1).
  if (vars.length) out.push(`${root},\n${root}[data-skin-ground] {\n${vars.join('\n')}\n}`)

  for (const v of ['light', 'dark'] as const) {
    const lines: string[] = []
    const s = style.syntax?.[v]
    if (s) {
      for (const k of SYNTAX_KEYS) {
        const val = safeHex(s[k])
        if (val) lines.push(`  --color-code-${k}: ${val};`, `  --color-diff-syntax-${k}: ${val};`)
      }
      const strVal = safeHex(s.string)
      if (strVal) lines.push(`  --color-diff-syntax-regexp: ${strVal};`)
    }
    const t = style.terminal?.[v]
    if (t) {
      for (const k of TERMINAL_KEYS) {
        const val = safeHex(t[k])
        if (!val) continue
        if (k === 'fg' || k === 'cursor' || k === 'selection') lines.push(`  --color-terminal-${k}: ${val};`)
        else lines.push(`  --color-terminal-ansi-${k}: ${val};`)
      }
    }
    if (lines.length) out.push(`${root}${ground(v)} {\n${lines.join('\n')}\n}`)
  }

  const bubble = `${root} ${targets.userBubble}`
  if (style.bubble === 'tint') out.push(`${bubble} {\n  box-shadow: inset 0 0 0 1px var(--cc-ac-border);\n}`)
  if (style.bubble === 'outline') out.push(`${bubble} {\n  box-shadow: inset 0 0 0 1.5px var(--cc-ac-border);\n}`)
  if (style.bubble === 'accent') out.push(`${bubble},\n${bubble} * {\n  color: var(--cc-on-ac);\n}\n${bubble} a {\n  text-decoration: underline;\n}`)
  if (style.bubble === 'glass') out.push(`${bubble} {\n  box-shadow: inset 0 0 0 1px rgba(var(--cc-t1-rgb), 0.12);\n  backdrop-filter: blur(14px) saturate(1.2);\n  -webkit-backdrop-filter: blur(14px) saturate(1.2);\n}`)

  if (glow > 0) {
    const g = glow
    out.push(`${root} :is(${targets.composer}, ${targets.homeComposer}):focus-within {
  border-color: rgba(var(--cc-ac-rgb), ${f3(0.35 + 0.35 * g)});
  box-shadow: 0 0 0 1px rgba(var(--cc-ac-rgb), ${f3(0.18 + 0.3 * g)}), 0 0 ${Math.round(10 + 26 * g)}px rgba(var(--cc-ac-rgb), ${f3(0.16 + 0.34 * g)}), var(--shadow-composer);
}`)
  }

  if (style.details) {
    out.push(`${root} * {
  scrollbar-color: rgba(var(--cc-ac-rgb), 0.42) transparent;
}
${root} :is(textarea, input, [contenteditable="true"]) {
  caret-color: var(--cc-ac);
}`)
  }
  return out.join('\n\n')
}

/** The code colours a style shows for a token set: its own, or nothing to change. */
export function styleSyntaxFor(style: SkinStyle, variant: Variant): SyntaxColors | null {
  return style.syntax?.[variant] ?? null
}
