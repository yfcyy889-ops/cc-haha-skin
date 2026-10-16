import { clamp } from './color.ts'
import {
  CUSTOM_THEME_MAX_BLUR, CUSTOM_THEME_TOKENS, normalizeCustomThemeValue, parseCustomThemeJson, sanitizeCustomThemeText,
  type CustomThemeBackgroundMime, type CustomThemeToken, type CustomThemeTokens, type CustomThemeVariant,
} from './contract.ts'

/**
 * How a theme dresses an unmodified cc-haha through the cc-haha-skin manager
 * (apps/manager): the colour tokens, and — when the theme has a picture — a
 * picture behind the whole window with each region of the app letting it
 * through by its own amount.
 *
 * A pack still carries values only. Which element is "the sidebar" or "the
 * reading column" is decided here, per cc-haha version, from the `data-testid`
 * attributes cc-haha's own tests rely on; a pack can never name a selector.
 */

type Variant = CustomThemeVariant

/** Opacity of each region over the picture, 0–1. */
export type SkinRegions = {
  /** The new-session page around the hero and the composer. */
  home: number
  /** A conversation page outside the reading column. */
  amb: number
  /** The reading column behind the messages. */
  col: number
  /** Sidebar, tab bar and the conversation header. */
  side: number
  /** The composer and the suggestion buttons. */
  comp: number
  /** The soft backing behind the new-session title and subtitle (see heroScrim). */
  scrim: number
}

/**
 * The least each region keeps, whatever a pack asks: wherever there is text
 * to read there is a surface under it. The new-session page and the margins
 * beside the reading column carry no running text, so the picture may show
 * there in full; the hero title gets its own soft backing instead.
 */
export const SKIN_FLOORS: Readonly<Omit<SkinRegions, 'scrim'>> = { home: 0, amb: 0, col: 0.5, side: 0.4, comp: 0.6 }
/** The most the title's backing may take: past this it is a box, not a glow. */
export const SKIN_MAX_SCRIM = 0.9

export const SKIN_LIMITS = {
  glass: 32,
  workBlur: 24,
  zoom: 2.5,
  heroTitle: 40,
  heroSubtitle: 80,
} as const

/** Frosted-glass blur the regions over the picture get when a pack does not say. */
export const SKIN_DEFAULT_GLASS = 16
/** Extra softening of the picture on conversation pages when a pack does not say. */
export const SKIN_DEFAULT_WORK_BLUR = 6

export type SkinLook = {
  picture: { file: string; mimeType: CustomThemeBackgroundMime; focusX: number; focusY: number; zoom: number; blur: number }
  regions: Record<Variant, SkinRegions>
  /** Blur behind the translucent regions, px. */
  glass: number
  /** Extra blur of the picture while a conversation is open, px. */
  workBlur: number
  /** Optional words in place of cc-haha's new-session title and subtitle. */
  hero: { title: string | null; subtitle: string | null }
}

export type SkinTheme = {
  variants: Record<Variant, CustomThemeTokens>
  /** `null` for a theme without a picture: colours only. */
  look: SkinLook | null
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback)

/** The new-session title's own soft backing over the picture: as much as the page leaves out, never none. */
export function heroScrim(home: number): number {
  return clamp(0.72 - home, 0.3, 0.72)
}

/** How opaque the new-session title's background ends up: the page's veil and the scrim together. */
export function heroBacking(home: number, scrim: number = heroScrim(home)): number {
  return 1 - (1 - home) * (1 - scrim)
}

/** Regions as a pack states them, floored. Older packs state `{main, sidebar}` only, or the studio's `{col, amb, side, home, comp}`. */
export function skinRegions(raw: unknown): SkinRegions {
  const r = isRecord(raw) ? raw : {}
  const col = num(r.col ?? r.main, SKIN_FLOORS.col, 1, 0.86)
  const pick = (key: keyof typeof SKIN_FLOORS, fallback: number) => num(r[key], SKIN_FLOORS[key], 1, Math.max(SKIN_FLOORS[key], fallback))
  const home = pick('home', col)
  return {
    col,
    amb: pick('amb', col),
    home,
    side: num(r.side ?? r.sidebar, SKIN_FLOORS.side, 1, col),
    comp: pick('comp', 1),
    scrim: num(r.scrim, heroScrim(home), SKIN_MAX_SCRIM, heroScrim(home)),
  }
}

/** Read a theme.json for the manager: the checked colours and, with a picture, the look. */
export function parseSkinTheme(raw: unknown): { ok: true; theme: SkinTheme } | { ok: false; reason: string } {
  const parsed = parseCustomThemeJson(raw)
  if (!parsed.ok) return parsed
  const bg = parsed.background
  if (!bg) return { ok: true, theme: { variants: parsed.variants, look: null } }
  const b = (raw as Record<string, unknown>).background as Record<string, unknown>
  const alphas = isRecord(b.surfaceAlpha) ? b.surfaceAlpha : isRecord(b.alpha) ? b.alpha : {}
  const hero = isRecord(b.hero) ? b.hero : {}
  return {
    ok: true,
    theme: {
      variants: parsed.variants,
      look: {
        picture: { file: bg.file, mimeType: bg.mimeType, focusX: bg.focusX, focusY: bg.focusY, zoom: num(b.zoom, 1, SKIN_LIMITS.zoom, 1), blur: bg.blur },
        regions: { light: skinRegions(alphas.light), dark: skinRegions(alphas.dark) },
        glass: num(b.glass, 0, SKIN_LIMITS.glass, SKIN_DEFAULT_GLASS),
        workBlur: num(b.workBlur, 0, SKIN_LIMITS.workBlur, SKIN_DEFAULT_WORK_BLUR),
        hero: {
          title: sanitizeCustomThemeText(hero.title, SKIN_LIMITS.heroTitle),
          subtitle: sanitizeCustomThemeText(hero.subtitle, SKIN_LIMITS.heroSubtitle),
        },
      },
    },
  }
}

/* ── Where things are in cc-haha ───────────────────────────────────── */

/**
 * The elements a look touches, as selectors into cc-haha's renderer. Built
 * from `data-testid` attributes and a few stable class names; checked against
 * the official builds listed in SKIN_VERIFIED_VERSIONS.
 */
export type CcHahaParts = {
  shell: string
  sidebar: string
  /** Inside the sidebar; gets colour without a second blur (nested backdrop filters misdraw). */
  sidebarDock: string
  tabBar: string
  home: string
  hero: string
  heroTitle: string
  heroSubtitle: string
  homeComposer: string
  starters: string
  /** Suggestions and recent conversations under the new-session composer: their labels get the halo too. */
  starterArea: string
  /** "Recent conversations" and the like: small labels straight on the picture. */
  starterHeading: string
  chatSurface: string
  sessionHeader: string
  scrollArea: string
  composerShell: string
  composer: string
  /** Present only while a conversation is open. */
  workPage: string
}

const HOME = 'div:has(> [data-testid="empty-session-composer-shell"])'

export const CC_HAHA_PARTS: CcHahaParts = {
  shell: '.app-shell',
  sidebar: '.sidebar-panel',
  sidebarDock: '[data-testid="sidebar-settings-dock"]',
  tabBar: '[data-testid="tab-bar"]',
  home: HOME,
  hero: `${HOME} > div:has(> div > h1)`,
  heroTitle: `${HOME} > div > div > h1`,
  heroSubtitle: `${HOME} > div > div > h1 + p`,
  homeComposer: '[data-testid="empty-session-composer-panel"]',
  starters: '[data-testid="new-session-starter"] button',
  starterArea: '[data-testid="new-session-starter"]',
  starterHeading: '[data-testid="new-session-starter"] section > h2',
  chatSurface: '[data-testid="session-chat-surface"]',
  sessionHeader: '[data-testid="session-header"]',
  scrollArea: '[data-testid="message-list"] > .chat-scroll-area',
  composerShell: '[data-testid="chat-input-shell"]',
  composer: '[data-testid="chat-input-panel"]',
  workPage: '[data-testid="active-session-chat-column"]',
}

/** Official cc-haha releases the look was checked against, by screenshot and computed style. */
export const SKIN_VERIFIED_VERSIONS: readonly string[] = ['0.7.3']

/** cc-haha's built-in palettes that sit on a dark ground. Others are found by measuring (see the manager). */
export const CC_HAHA_DARK_PALETTES: readonly string[] = ['dark', 'ink-blue']

/* ── The stylesheet ────────────────────────────────────────────────── */

const ROOT = ':root[data-skin]'
const LOOK = ':root[data-skin][data-skin-look]'
const ground = (v: Variant) => `[data-skin-ground="${v}"]`

function declarations(tokens: CustomThemeTokens): string {
  return CUSTOM_THEME_TOKENS
    .map(token => [token, normalizeCustomThemeValue(token, tokens[token])] as const)
    .filter((entry): entry is readonly [CustomThemeToken, string] => entry[1] !== null)
    .map(([token, value]) => `  --cc-${token}: ${value};`)
    .join('\n')
}

function rgbOf(hex: string | undefined): string | null {
  if (!hex || !/^#[0-9A-Fa-f]{6}$/.test(hex)) return null
  const n = Number.parseInt(hex.slice(1), 16)
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`
}

/** A CSS string literal for words a pack supplies (already free of control characters). */
export function cssString(text: string): string {
  return '"' + text.replace(/[\\"]/g, c => '\\' + c).replace(/[\u2028\u2029]/g, ' ') + '"'
}

const f3 = (x: number) => String(Math.round(x * 1000) / 1000)

/**
 * The whole stylesheet for a theme. Every rule hangs off attributes the manager
 * sets on <html> — `data-skin`, `data-skin-ground` (light or dark, from the
 * palette the person chose in cc-haha), `data-skin-look` once the picture is
 * loaded — so taking a theme off is removing three attributes. The picture
 * itself arrives as the `--skin-wall` custom property (a blob: URL).
 */
export function buildSkinCss(theme: SkinTheme, parts: CcHahaParts = CC_HAHA_PARTS): string {
  const out: string[] = []
  for (const v of ['light', 'dark'] as const) out.push(`${ROOT}${ground(v)} {\n${declarations(theme.variants[v])}\n}`)

  const look = theme.look
  if (!look) return out.join('\n\n') + '\n'
  const p = look.picture
  const P = parts

  for (const v of ['light', 'dark'] as const) {
    const r = look.regions[v]
    const side = rgbOf(theme.variants[v].s0) ?? 'var(--cc-bg-rgb)'
    out.push(`${LOOK}${ground(v)} {
  --skin-home: ${f3(r.home)};
  --skin-amb: ${f3(r.amb)};
  --skin-col: ${f3(r.col)};
  --skin-side: ${f3(r.side)};
  --skin-comp: ${f3(r.comp)};
  --skin-side-rgb: ${side};
  /* The hero's own backing: as much as the page itself leaves out, and never none. */
  --skin-scrim: ${f3(r.scrim)};
}`)
  }

  const glass = Math.round(clamp(look.glass, 0, SKIN_LIMITS.glass))
  const blur = Math.round(clamp(p.blur, 0, CUSTOM_THEME_MAX_BLUR))
  const work = Math.round(clamp(look.workBlur, 0, SKIN_LIMITS.workBlur))
  const frost = glass ? `backdrop-filter: blur(${glass}px) saturate(1.15);\n  -webkit-backdrop-filter: blur(${glass}px) saturate(1.15);` : ''
  const x = (p.focusX * 100).toFixed(1) + '%'
  const y = (p.focusY * 100).toFixed(1) + '%'

  out.push(`/* The picture, behind everything. */
${LOOK},
${LOOK} body {
  background-color: var(--cc-bg);
}
${LOOK} body {
  isolation: isolate;
}
${LOOK} body::before {
  content: "";
  position: fixed;
  inset: ${-2 * Math.max(blur, blur + work)}px;
  z-index: -1;
  pointer-events: none;
  background: var(--skin-wall) ${x} ${y} / cover no-repeat;
  transform: scale(${f3(clamp(p.zoom, 1, SKIN_LIMITS.zoom))});
  transform-origin: ${x} ${y};
  filter: blur(${blur}px);
  transition: filter 0.35s ease;
}
${LOOK} body:has(${P.workPage})::before {
  filter: blur(${blur + work}px);
}
@media (prefers-reduced-motion: reduce) {
  ${LOOK} body::before { transition: none; }
}
${LOOK} #root,
${LOOK} ${P.shell} {
  background-color: transparent;
}`)

  out.push(`/* Sidebar, tab bar, conversation header. */
${LOOK} ${P.sidebar},
${LOOK} ${P.tabBar} {
  background-color: rgba(var(--skin-side-rgb), var(--skin-side));
  ${frost}
}
${LOOK} ${P.sidebarDock} {
  background-color: rgba(var(--skin-side-rgb), calc(var(--skin-side) * 0.6));
}
/* With no conversation open the tab bar has nothing to hold: let the picture run to the top. */
${LOOK} body:not(:has(${P.workPage})) ${P.tabBar} {
  background-color: rgba(var(--skin-side-rgb), calc(var(--skin-home) * 0.5));
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
${LOOK} ${P.sessionHeader} {
  background-color: rgba(var(--cc-bg-rgb), max(var(--skin-side), var(--skin-col)));
  ${frost}
}`)

  out.push(`/* New-session page. */
${LOOK} ${P.home} {
  background-color: rgba(var(--cc-bg-rgb), var(--skin-home));
}
/* The hero's own soft backing, drawn where the manager measured the title and subtitle
   (--skin-hero-*): an element of the page itself would be clipped by its overflow. */
${LOOK} body::after {
  content: "";
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: radial-gradient(var(--skin-hero-w, 0px) var(--skin-hero-h, 0px) at var(--skin-hero-x, -9999px) var(--skin-hero-y, -9999px),
    rgba(var(--cc-bg-rgb), var(--skin-scrim)) 0%, rgba(var(--cc-bg-rgb), calc(var(--skin-scrim) * 0.86)) 32%,
    rgba(var(--cc-bg-rgb), calc(var(--skin-scrim) * 0.45)) 62%, rgba(var(--cc-bg-rgb), calc(var(--skin-scrim) * 0.12)) 84%, transparent 100%);
}
${LOOK} body:has(${P.workPage})::after {
  display: none;
}
/* A halo in the page colour keeps the words clear of whatever the picture does behind them. */
${LOOK} ${P.hero} :is(h1, p),
${LOOK} ${P.starterArea} {
  text-shadow: 0 0 2px rgba(var(--cc-bg-rgb), 0.9), 0 0 10px rgba(var(--cc-bg-rgb), 0.75), 0 0 26px rgba(var(--cc-bg-rgb), 0.55);
}
${LOOK} ${P.starterHeading} {
  color: var(--color-text-primary);
}
${LOOK} ${P.homeComposer},
${LOOK} ${P.composer} {
  background-color: rgba(var(--cc-bg-rgb), var(--skin-comp));
  ${frost}
}
${LOOK} ${P.starters} {
  background-color: rgba(var(--cc-bg-rgb), calc(var(--skin-comp) * 0.9));
  ${frost}
}`)

  out.push(`/* Conversation page: the margins let the picture through, the reading column keeps a surface. */
${LOOK} ${P.chatSurface} {
  background-color: rgba(var(--cc-bg-rgb), var(--skin-amb));
}
${LOOK} ${P.scrollArea} {
  --skin-col-w: min(100%, calc(var(--chat-content-max-width, 800px) + 72px));
  background-image: linear-gradient(90deg,
    transparent calc(50% - var(--skin-col-w) / 2),
    rgba(var(--cc-bg-rgb), var(--skin-col)) calc(50% - var(--skin-col-w) / 2),
    rgba(var(--cc-bg-rgb), var(--skin-col)) calc(50% + var(--skin-col-w) / 2),
    transparent calc(50% + var(--skin-col-w) / 2));
}
${LOOK} ${P.composerShell} {
  background-color: transparent;
}
${LOOK} ${P.composerShell}::before {
  display: none;
}`)

  const { title, subtitle } = look.hero
  if (title) out.push(heroText(`${LOOK} ${P.heroTitle}`, title, 26, 1.3))
  if (subtitle) out.push(heroText(`${LOOK} ${P.heroSubtitle}`, subtitle, 14, 1.7))

  return out.join('\n\n') + '\n'
}

/** Words of the theme's own in place of cc-haha's; the original stays in the page for screen readers. */
function heroText(selector: string, text: string, size: number, lineHeight: number): string {
  return `${selector} {
  font-size: 0 !important;
  line-height: 0 !important;
}
${selector}::after {
  content: ${cssString(text)};
  display: block;
  font-size: ${size}px;
  line-height: ${lineHeight};
}`
}
