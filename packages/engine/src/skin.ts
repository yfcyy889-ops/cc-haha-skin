import { clamp, hex, parseHex, toLch, triplet } from './color.ts'
import { applyRole } from './roles.ts'
import { parseEffects, parsePet, parseStickers, type SkinEffects, type Sticker, type ThemePet } from './decor.ts'
import { buildStyleCss, parseSkinStyle, type SkinStyle } from './style.ts'
import { applyUiProfile, parseUiProfile, profileCss, type UiProfile } from './profiles.ts'
import { buildPresentationCss, parsePresentation, presentationForProfile, type Presentation, type PresentationParts } from './presentation.ts'
import { buildCompositionCss } from './composition.ts'
import { compileComponentCss, parseComponentCss } from './component-css.ts'
import {
  CUSTOM_THEME_MAX_BLUR, CUSTOM_THEME_TOKENS, DARK_PALETTE_NAMES, normalizeCustomThemeValue, parseCustomThemeJson, sanitizeCustomThemeText,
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
  /** Optional component appearance; old packs remain valid. */
  presentation?: Presentation
  variants: Record<Variant, CustomThemeTokens>
  /** `null` for a theme without a picture: colours only. */
  look: SkinLook | null
  /** Bubbles, the composer's glow, corners, code and terminal colours (style.ts). */
  style: SkinStyle
  /** Things in the air and the picture's motion (decor.ts). Motion needs a picture. */
  effects: SkinEffects
  /** Stickers, at most four (decor.ts). Their pictures travel separately. */
  stickers: Sticker[]
  /** A desktop pet the theme comes with, or `null`. */
  pet: ThemePet | null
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
  const input = raw as Record<string, unknown>
  if (input.presentation !== undefined && !isRecord(input.presentation)) return { ok: false, reason: 'presentation 必须为对象 / presentation must be an object' }
  const presentation = input.presentation === undefined ? undefined : parsePresentation(input.presentation)
  if (presentation) {
    const checked = parseComponentCss(input.presentation && (input.presentation as Record<string, unknown>).css !== undefined ? (input.presentation as Record<string, unknown>).css : '')
    if (!checked.ok) return { ok: false, reason: checked.reason }
  }
  const extras = { style: parseSkinStyle(raw), effects: parseEffects(raw), stickers: parseStickers(raw), pet: parsePet(raw), ...(presentation ? { presentation } : {}) }
  const bg = parsed.background
  if (!bg) return { ok: true, theme: { variants: parsed.variants, look: null, ...extras, effects: { ...extras.effects, motion: null } } }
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
      ...extras,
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
  /** Main right-hand viewport container (cc-haha 0.8.0+ paints bg/v6c-main-canvas on #content-area). */
  contentArea?: string
  sidebar: string
  /** Non-wrapping frosted backdrop behind the sidebar in cc-haha 0.9.0+ (cleared under a wallpaper to avoid double frost). */
  sidebarBackdrop?: string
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
  /** The person's own message: the bubble. */
  userBubble: string
  /** The column the conversation is read in (stickers keep out of it). */
  readingColumn: string
  /** The greeting of a new session opened in a tab (and from 0.8.0, on the new-session page too). */
  emptyHero: string
}

const LEGACY_HOME = 'div:has(> [data-testid="empty-session-composer-shell"])'
const EMPTY_HERO = '[data-testid="empty-session-hero"]'

export const CC_HAHA_PARTS: CcHahaParts = {
  shell: '.app-shell',
  contentArea: '#content-area',
  sidebar: '.sidebar-panel',
  sidebarBackdrop: '[data-testid="sidebar-glass-backdrop"]',
  sidebarDock: '[data-testid="sidebar-settings-dock"]',
  tabBar: '[data-testid="tab-bar"]',
  // 0.7.x (and 0.8.0 mobile) puts bg-[var(--color-surface)] directly on the parent of empty-session-composer-shell;
  // 0.8.0 desktop wraps empty-session-composer-shell in an inner `.scrollbar-autohide` scroll container inside that bg wrapper.
  home: `:is(${LEGACY_HOME}:not(.scrollbar-autohide), div:has(> div.scrollbar-autohide > [data-testid="empty-session-composer-shell"]))`,
  hero: `:is(${LEGACY_HOME} > div:has(> div > h1), ${EMPTY_HERO})`,
  heroTitle: `${LEGACY_HOME} > div > div > h1, ${EMPTY_HERO} h1`,
  heroSubtitle: `${LEGACY_HOME} > div > div > h1 + p, ${EMPTY_HERO} h1 + p`,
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
  userBubble: '[data-message-body="user"]',
  readingColumn: '[data-testid="message-list"] > .chat-scroll-area > .mx-auto',
  emptyHero: EMPTY_HERO,
}

/**
 * The copy of a part that is on screen. cc-haha keeps pages it is not showing
 * mounted, transparent and `inert`: the last conversation stays behind the
 * new-session page (which the sidebar's 新建会话 opens from 0.7.5 on), a
 * hidden draft behind a conversation. "Is a conversation open" must skip
 * those. Takes one selector, not a list.
 */
export const onScreen = (selector: string): string => `${selector}:not([inert] *)`

/** Part names are mapped by application code; authors never supply DOM selectors. */
export function presentationParts(p: CcHahaParts = CC_HAHA_PARTS): PresentationParts {
  const safe = ':not([role="dialog"]):not([role="dialog"] *):not([role="alert"]):not([role="alert"] *):not([data-testid*="approval"]):not([data-testid*="approval"] *):not([data-testid*="risk"]):not([data-testid*="risk"] *)'
  return {
    sidebar: p.sidebar,
    header: p.sessionHeader,
    composer: `${p.composer}, ${p.homeComposer}`,
    message: `${p.userBubble}${safe}`,
    reading: `.chat-reading-markdown${safe}, ${p.userBubble}${safe}`,
    input: `:is(${p.composer}, ${p.homeComposer}) :is(textarea, [contenteditable="true"])${safe}`,
    code: `.chat-reading-markdown pre${safe}, [data-message-body] pre${safe}`,
    starter: p.starters,
    project: `${p.sidebar} [data-testid^="sidebar-project-group-"] > div > button[aria-expanded]`,
    nav: `${p.sidebar} [data-sidebar-session-id] > button, ${p.sidebar} button[class~="group/nav"]`,
    button: `${p.composer} button${safe}, ${p.homeComposer} button${safe}, ${p.sessionHeader} button${safe}`,
    popover: `[role="menu"]${safe}, [data-radix-popper-content-wrapper] > div${safe}, [data-testid*="popover"]${safe}`,
    tab: `${p.tabBar} .tab-strip-item${safe}, ${p.tabBar} [role="tab"]${safe}, ${p.tabBar} button${safe}, [role="tablist"] [role="tab"]${safe}`,
    scrollbar: `${p.scrollArea}${safe}, ${p.sidebar} .projects${safe}, ${p.sidebar} [data-testid="sidebar-session-scroll-area"]${safe}, ${p.sidebar} [class*="overflow-y"]${safe}`,
    banner: p.sessionHeader,
    greeting: p.heroSubtitle,
  }
}

/** Official cc-haha releases the look was checked against, by screenshot and computed style. */
export const SKIN_VERIFIED_VERSIONS: readonly string[] = ['0.7.3', '0.7.4', '0.7.5', '0.7.8', '0.7.9', '0.8.0', '0.9.0', '0.9.3']

/** cc-haha's built-in palettes that sit on a dark ground. Others are found by measuring (see the manager). */
export const CC_HAHA_DARK_PALETTES: readonly string[] = DARK_PALETTE_NAMES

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

/**
 * Derived tokens for cc-haha 0.9.0+'s V6C Pure Neutral theme layer.
 * 0.9.0 split `--cc-paper` / `--cc-paper-rgb` / `--cc-user-msg` out of `--cc-bg` / `--cc-s1`
 * and moved raised controls, recessed fields, tracks, monochrome send keys and glass overlays
 * onto literal `--v6c-*` / `--color-*-glass` tokens. Deriving them from the pack's existing
 * 61 tokens keeps every v1 theme pack harmonious on 0.9.0 without changing the pack format
 * or regressing 0.7.3–0.8.0.
 */
function v090Declarations(tokens: CustomThemeTokens, v: Variant): string {
  const dark = v === 'dark'
  const bgRgb = rgbOf(tokens.bg) ?? 'var(--cc-bg-rgb)'
  const s0Rgb = rgbOf(tokens.s0) ?? bgRgb
  const s1Rgb = rgbOf(tokens.s1) ?? bgRgb
  const s2Rgb = rgbOf(tokens.s2) ?? s1Rgb
  return [
    '  --cc-paper: var(--cc-bg);',
    '  --cc-paper-rgb: var(--cc-bg-rgb);',
    '  --cc-user-msg: var(--cc-s1);',
    '  --v6c-wall: var(--cc-s0);',
    '  --v6c-wall-base: var(--cc-s0);',
    `  --v6c-raised-fill: ${dark ? 'var(--cc-s1)' : 'var(--cc-bg)'};`,
    `  --v6c-raised-fill-hover: ${dark ? 'var(--cc-bd)' : 'var(--cc-s2)'};`,
    `  --v6c-field-fill: ${dark ? 'var(--cc-s2)' : 'var(--cc-s0)'};`,
    `  --v6c-track-fill: ${dark ? 'var(--cc-s0)' : 'var(--cc-s1)'};`,
    `  --v6c-row-highlight: ${dark ? 'var(--cc-bd)' : 'var(--cc-s1)'};`,
    '  --v6c-send-fill: var(--cc-ac);',
    '  --v6c-send-fill-hover: var(--cc-ac2);',
    '  --v6c-send-fill-pressed: var(--cc-ac2);',
    '  --v6c-send-fg: var(--cc-on-ac);',
    `  --color-surface-glass: rgba(${dark ? s2Rgb : bgRgb}, 0.94);`,
    `  --color-surface-dialog-glass: rgba(${dark ? s1Rgb : bgRgb}, 0.95);`,
    `  --color-surface-composer-glass: rgba(${dark ? s1Rgb : bgRgb}, 0.96);`,
    `  --color-sidebar-glass: rgba(${s0Rgb}, 0.92);`,
    '  --color-surface-glass-border: rgba(var(--cc-t1-rgb), 0.10);',
    '  --app-scrollbar-thumb: rgba(var(--cc-t1-rgb), 0.16);',
    '  --app-scrollbar-thumb-hover: rgba(var(--cc-t1-rgb), 0.28);',
  ].join('\n')
}

/** A CSS string literal for words a pack supplies (control characters stripped and `<` escaped). */
export function cssString(text: string): string {
  return '"' + text
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[\\"]/g, c => '\\' + c)
    .replace(/</g, '\\3c ')
    .replace(/[\u2028\u2029]/g, ' ') + '"'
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
  const presentation = theme.presentation ?? (theme.style.profile ? presentationForProfile(theme.style.profile) : undefined)
  const partMap = presentationParts(parts)
  const finish = () => {
    if (presentation) {
      out.push(buildPresentationCss(presentation, partMap, ROOT))
      out.push(buildCompositionCss(theme.style.profile, presentation, partMap, ROOT))
      out.push(compileComponentCss(presentation.css, partMap, ROOT))
    }
    return out.filter(Boolean).join('\n\n') + '\n'
  }
  for (const v of ['light', 'dark'] as const) {
    const body = [declarations(theme.variants[v]), v090Declarations(theme.variants[v], v)].filter(Boolean).join('\n')
    out.push(`${ROOT}${ground(v)} {\n${body}\n}`)
  }
  // Hide cc-haha v0.9.3 built-in DIY wallpaper & mascot DOM layers while a cc-haha-skin theme is active
  // so built-in skins ("Claude 大小姐" / "Claude 妹妹" / custom DIY) never collide with the active theme.
  out.push(`/* Coexist cleanly with cc-haha v0.9.3 built-in DIY skins. */
${ROOT} [data-testid^="theme-wallpaper-"],
${ROOT} [data-testid="theme-mascot-corner"],
${ROOT} [data-testid="theme-mascot-hero"] {
  display: none !important;
}`)
  const style = theme.style ? buildStyleCss(theme.style, { userBubble: parts.userBubble, composer: parts.composer, homeComposer: parts.homeComposer }, ROOT, ground) : ''
  if (style) out.push(style)
  const profile = profileCss(theme.style.profile, ROOT, parts)
  if (profile) out.push(profile)

  const look = theme.look
  if (!look) return finish()
  const p = look.picture
  const P = parts
  const motion = theme.effects?.motion ?? null
  const drift = motion ? clamp(motion.drift, 0, 1) : 0
  const lean = motion ? clamp(motion.parallax, 0, 1) : 0
  // A conversation is open. A new session opened in a tab sits on the same page with
  // nothing in it yet (only its greeting): that one looks like the new-session page.
  // A conversation cc-haha keeps hidden behind another page does not count.
  const WORK = `body:has(${onScreen(P.workPage)}):not(:has(${onScreen(P.emptyHero)}))`

  for (const v of ['light', 'dark'] as const) {
    const r = look.regions[v]
    const side = rgbOf(theme.variants[v].s0) ?? 'var(--cc-bg-rgb)'
    const surface = (n: number) => presentation?.focus === 'auto' ? `min(1, calc(${f3(n)} + var(--skin-focus-surface, 0)))` : f3(n)
    out.push(`${LOOK}${ground(v)} {
  --skin-home: ${f3(r.home)};
  --skin-amb: ${f3(r.amb)};
  --skin-col: ${surface(r.col)};
  --skin-side: ${surface(r.side)};
  --skin-comp: ${surface(r.comp)};
  --skin-side-rgb: ${side};
  /* The hero's own backing: as much as the page itself leaves out, and never none. */
  --skin-scrim: ${f3(r.scrim)};
}`)
  }

  const glass = Math.round(clamp(look.glass, 0, SKIN_LIMITS.glass))
  const blur = Math.round(clamp(p.blur, 0, CUSTOM_THEME_MAX_BLUR))
  const work = Math.round(clamp(look.workBlur, 0, SKIN_LIMITS.workBlur))
  const frost = glass
    ? `backdrop-filter: blur(${glass}px) saturate(1.15);\n  -webkit-backdrop-filter: blur(${glass}px) saturate(1.15);`
    : `backdrop-filter: none;\n  -webkit-backdrop-filter: none;`
  const x = (p.focusX * 100).toFixed(1) + '%'
  const y = (p.focusY * 100).toFixed(1) + '%'
  // Profiled scenes use a broad lighting gradient instead of a small dark oval
  // behind the title. The central backing opacity is unchanged, so the studio's
  // contrast estimate remains valid. Old unprofiled packs retain their look.
  const heroWidth = theme.style.profile ? 'max(var(--skin-hero-w, 0px), 70vw)' : 'var(--skin-hero-w, 0px)'
  const heroHeight = theme.style.profile ? 'max(var(--skin-hero-h, 0px), 45vh)' : 'var(--skin-hero-h, 0px)'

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
  inset: ${-2 * Math.max(blur, blur + work) - (drift || lean ? 28 : 0)}px;
  z-index: -1;
  pointer-events: none;
  background: var(--skin-wall) var(--skin-focus-x, ${presentation?.focus === 'left' ? '0%' : presentation?.focus === 'right' ? '100%' : x}) ${y} / cover no-repeat;
  transform: scale(${f3(clamp(p.zoom, 1, SKIN_LIMITS.zoom))});
  transform-origin: ${x} ${y};
  filter: blur(${blur}px);
  transition: filter 0.35s ease;${lean ? `
  translate: var(--skin-px, 0px) var(--skin-py, 0px);` : ''}
}
${LOOK} ${WORK}::before {
  filter: blur(${blur + work}px);
}
@media (prefers-reduced-motion: reduce) {
  ${LOOK} body::before { transition: none; }
}${drift ? `
/* The picture drifting, slowly enough not to notice it moving. Paused while the window is in the background. */
@keyframes cc-haha-skin-drift {
  from { transform: scale(${f3(clamp(p.zoom, 1, SKIN_LIMITS.zoom))}) translate(0, 0); }
  to { transform: scale(${f3(clamp(p.zoom, 1, SKIN_LIMITS.zoom) * (1 + 0.07 * drift))}) translate(${f3(-1.4 * drift)}%, ${f3(-0.9 * drift)}%); }
}
@media (prefers-reduced-motion: no-preference) {
  ${LOOK} body::before { animation: cc-haha-skin-drift ${Math.round(70 - 30 * drift)}s ease-in-out infinite alternate; }
  ${LOOK}[data-skin-idle] body::before { animation-play-state: paused; }
}` : ''}
${LOOK} #root,
${LOOK} ${P.shell},
${LOOK} ${P.contentArea ?? '#content-area'} {
  background-color: transparent;
  background-image: none;
}`)

  out.push(`/* Sidebar, tab bar, conversation header. */
${LOOK} ${P.sidebarBackdrop ?? '[data-testid="sidebar-glass-backdrop"]'} {
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
${LOOK} ${P.sidebar},
${LOOK} ${P.tabBar} {
  background-color: rgba(var(--skin-side-rgb), var(--skin-side));
  background-image: none;
  ${frost}
}
${LOOK} ${P.sidebarDock} {
  background-color: rgba(var(--skin-side-rgb), calc(var(--skin-side) * 0.6));
  background-image: none;
}
/* With no conversation open the tab bar keeps the picture glowing while preserving crisp contrast for tabs & window controls. */
${LOOK} body:not(:has(${onScreen(P.workPage)})) ${P.tabBar} {
  background-color: rgba(var(--skin-side-rgb), max(0.46, calc(var(--skin-home) * 0.7)));
  background-image: linear-gradient(180deg, rgba(var(--skin-side-rgb), max(0.62, var(--skin-home))) 0%, rgba(var(--skin-side-rgb), max(0.3, calc(var(--skin-home) * 0.55))) 100%);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
/* Keep native Windows controls (— / □ / ×) and right-side muted tab-bar icons crisp over bright or detailed wallpapers. */
${LOOK} body:not(:has(${onScreen(P.workPage)})) ${P.tabBar} [data-testid="window-controls"] {
  background: linear-gradient(90deg, transparent 0%, rgba(var(--skin-side-rgb), 0.44) 18%, rgba(var(--skin-side-rgb), 0.72) 100%);
}
${LOOK} ${P.tabBar} [data-testid="window-controls"] button:not(:hover) {
  color: var(--cc-t1);
}
${LOOK} ${P.tabBar} [data-testid="window-controls"] button:not(:hover) svg {
  filter: drop-shadow(0 0 1.5px rgba(var(--skin-side-rgb), 0.94));
}
${LOOK} ${P.tabBar} [data-testid="window-controls"] button svg[stroke="currentColor"] {
  stroke-width: 1.35;
}
${LOOK} ${P.tabBar} button.tab-bar-interactive:not(:hover) {
  color: var(--cc-t1);
}
${LOOK} ${P.sessionHeader} {
  background-color: rgba(var(--cc-bg-rgb), max(var(--skin-side), var(--skin-col)));
  ${frost}
}`)

  const contentArea = P.contentArea ?? '#content-area'
  out.push(`/* New-session page (prefixed with ${contentArea} to outrank v0.9.3 html[data-custom-wallpaper=true] #content-area .v6c-main-canvas). */
${LOOK} ${contentArea} ${P.home},
${LOOK} ${P.home} {
  background-color: rgba(var(--cc-bg-rgb), var(--skin-home));
  background-image: none;
}
/* The hero's own soft backing, drawn where the manager measured the title and subtitle
   (--skin-hero-*): an element of the page itself would be clipped by its overflow. */
${LOOK} body::after {
  content: "";
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: radial-gradient(${heroWidth} ${heroHeight} at var(--skin-hero-x, -9999px) var(--skin-hero-y, -9999px),
    rgba(var(--cc-bg-rgb), var(--skin-scrim)) 0%, rgba(var(--cc-bg-rgb), calc(var(--skin-scrim) * 0.86)) 32%,
    rgba(var(--cc-bg-rgb), calc(var(--skin-scrim) * 0.45)) 62%, rgba(var(--cc-bg-rgb), calc(var(--skin-scrim) * 0.12)) 84%, transparent 100%);
}
${LOOK} ${WORK}::after {
  display: none;
}
/* A halo in the page colour keeps the words clear of whatever the picture does behind them. */
${LOOK} ${P.hero} :is(h1, p),
${LOOK} ${P.emptyHero} :is(h1, p),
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
${LOOK} ${contentArea} ${P.chatSurface},
${LOOK} ${P.chatSurface} {
  background-color: rgba(var(--cc-bg-rgb), var(--skin-amb));
  background-image: none;
}
/* Clear opaque compact split-pane chat-column surface in cc-haha v0.9.3+ so Workspace split keeps the wallpaper. */
${LOOK} ${P.workPage} {
  background-color: transparent;
  background-image: none;
}
/* A new session in a tab, before its first message: as open as the new-session page. */
${LOOK} ${contentArea} ${P.chatSurface}:has(${P.emptyHero}),
${LOOK} ${P.chatSurface}:has(${P.emptyHero}) {
  background-color: rgba(var(--cc-bg-rgb), var(--skin-home));
  background-image: none;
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
  background-image: none;
}
${LOOK} ${P.composerShell}::before {
  display: none;
}`)

  const { title, subtitle } = look.hero
  if (title) out.push(heroText(LOOK, P.heroTitle, title, 26, 1.3))
  if (subtitle) out.push(heroText(LOOK, P.heroSubtitle, subtitle, 14, 1.7))

  if (presentation?.workMode === 'off') out.push(`${LOOK} ${WORK} { --skin-wall: none; }`)
  if (presentation?.workMode === 'full') out.push(`${LOOK} ${WORK}::before { filter: blur(${blur}px); }`)
  return finish()
}

/** Words of the theme's own in place of cc-haha's; the original stays in the page for screen readers. */
function heroText(scope: string, selectorList: string, text: string, size: number, lineHeight: number): string {
  const parts = selectorList.split(',').map(s => s.trim()).filter(Boolean)
  const base = parts.map(s => `${scope} ${s}`).join(',\n')
  const after = parts.map(s => `${scope} ${s}::after`).join(',\n')
  return `${base} {
  font-size: 0 !important;
  line-height: 0 !important;
}
${after} {
  content: ${cssString(text)};
  display: block;
  font-size: ${size}px;
  line-height: ${lineHeight};
}`
}

/* ── The person's own adjustments ──────────────────────────────────── */

/**
 * What someone may change about a theme in the manager without editing it:
 * how much of the picture shows, the frosted glass, how lively the effects
 * are, and whether the picture moves and the stickers show. Kept per theme in
 * the manager's settings, never in the pack.
 */
export type SkinTweaks = {
  presentation?: Presentation
  profile?: UiProfile | null
  /** Optional local accent colour override (#RRGGBB), applied via applyRole without altering the pack. */
  accent?: string
  /** −0.2 (more picture, on the regions without running text only) to +0.2 (more surface everywhere). */
  surface: number
  /** Frosted-glass blur, px, or `null` for the theme's own. */
  glass: number | null
  /** 0 turns the effects off; 1 is the theme as made. */
  effects: number
  /** Raise particle effects from 30 fps to 60 fps (off by default to save power). */
  smooth: boolean
  motion: boolean
  stickers: boolean
}

export const DEFAULT_TWEAKS: SkinTweaks = { surface: 0, glass: null, effects: 1, smooth: false, motion: true, stickers: true }

export function parseSkinTweaks(raw: unknown): SkinTweaks {
  const r = isRecord(raw) ? raw : {}
  const presentation = isRecord(r.presentation) && parseComponentCss(r.presentation.css === undefined ? '' : r.presentation.css).ok ? parsePresentation(r.presentation) : undefined
  const accentRgb = typeof r.accent === 'string' ? parseHex(r.accent) : null
  const accent = accentRgb ? hex(accentRgb) : undefined
  return {
    ...(presentation ? { presentation } : {}),
    ...(parseUiProfile(r.profile) ? { profile: parseUiProfile(r.profile)! } : {}),
    ...(accent ? { accent } : {}),
    surface: Math.round(num(r.surface, -0.2, 0.2, 0) * 100) / 100,
    glass: typeof r.glass === 'number' && Number.isFinite(r.glass) ? Math.round(clamp(r.glass, 0, SKIN_LIMITS.glass)) : null,
    effects: Math.round(num(r.effects, 0, 1, 1) * 100) / 100,
    smooth: r.smooth === true,
    motion: r.motion !== false,
    stickers: r.stickers !== false,
  }
}

export const isDefaultTweaks = (t: SkinTweaks) => !t.presentation && !t.profile && !t.accent && t.surface === 0 && t.glass === null && t.effects === 1 && !t.smooth && t.motion && t.stickers

/**
 * A theme with someone's adjustments applied. Readability never goes below the
 * floors: more picture only ever opens the new-session page and the margins
 * beside a conversation, where there is no running text.
 */
export function applySkinTweaks(theme: SkinTheme, tweaks: SkinTweaks): SkinTheme {
  theme = applyUiProfile(theme, tweaks.profile ?? theme.style.profile ?? null)
  const out: SkinTheme = {
    ...theme,
    variants: { light: { ...theme.variants.light }, dark: { ...theme.variants.dark } },
    effects: { ...theme.effects },
    stickers: tweaks.stickers ? theme.stickers : [],
  }
  const accentRgb = tweaks.accent ? parseHex(tweaks.accent) : null
  if (accentRgb) {
    const chosen = hex(accentRgb)
    for (const v of ['light', 'dark'] as const) {
      const bg = parseHex(out.variants[v].bg)
      const ac = parseHex(out.variants[v].ac)
      const [, nc = 0.01, nh = 80] = bg ? toLch(bg) : []
      const [, acc = 0.12, ah = 38] = ac ? toLch(ac) : []
      const ov = applyRole({ mode: v, nh, nc: clamp(nc, 0, 0.04), ah, acc: clamp(acc, 0.02, 0.2), boost: theme.look ? 1 : 0 }, v, { light: {}, dark: {} }, 'ac', chosen)
      Object.assign(out.variants[v], ov[v])
      out.variants[v]['ac-rgb'] = triplet(accentRgb)
    }
  }
  const presentation = tweaks.presentation ?? (tweaks.profile ? presentationForProfile(tweaks.profile) : theme.presentation ?? (theme.style.profile ? presentationForProfile(theme.style.profile) : undefined))
  if (presentation) out.presentation = presentation
  if (!tweaks.motion) out.effects.motion = null
  if (tweaks.effects <= 0) { out.effects.particles = null; delete out.effects.second }
  if (theme.look) {
    const d = tweaks.surface
    const lift = (r: SkinRegions): SkinRegions => {
      const up = (v: number, key: keyof typeof SKIN_FLOORS, text: boolean) => clamp(text && d < 0 ? v : v + d, SKIN_FLOORS[key], 1)
      const home = up(r.home, 'home', false)
      return {
        home,
        amb: up(r.amb, 'amb', false),
        col: up(r.col, 'col', true),
        side: up(r.side, 'side', true),
        comp: up(r.comp, 'comp', true),
        scrim: clamp(Math.max(r.scrim, heroScrim(home)), heroScrim(home), SKIN_MAX_SCRIM),
      }
    }
    out.look = {
      ...theme.look,
      regions: { light: lift(theme.look.regions.light), dark: lift(theme.look.regions.dark) },
      glass: tweaks.glass ?? theme.look.glass,
    }
  }
  return out
}
