import type { UiProfile } from './profiles.ts'

/** Checked values only; DOM selectors belong to the version adapter, never a pack. */
export type Presentation = {
  frame: 'none' | 'filigree' | 'lace' | 'botanical' | 'deco' | 'circuit' | 'print'
  ornamentStrength: number
  material: 'plain' | 'parchment' | 'linen' | 'brushed' | 'glass'
  font: 'system' | 'serif' | 'humanist' | 'mono'
  textSize: number
  codeSize: number
  lineHeight: number
  density: 'comfortable' | 'compact'
  workMode: 'ambient' | 'full' | 'off'
  focus: 'theme' | 'left' | 'right' | 'auto'
  /** Transported as source. Validate and compile separately with component-css.ts. */
  css: string
}

/**
 * Ordinary app parts only. `reading` should name prose bodies, not their parent
 * conversation column (which can also contain approval cards). `input` names
 * the ordinary composer editor, not dialogs or approval inputs.
 */
export type PresentationParts = {
  sidebar: string
  header: string
  composer: string
  message: string
  code: string
  starter: string
  project: string
  nav: string
  reading?: string
  input?: string
}

export const DEFAULT_PRESENTATION: Readonly<Presentation> = Object.freeze({
  frame: 'none', ornamentStrength: 0.6, material: 'plain', font: 'system',
  textSize: 14, codeSize: 13, lineHeight: 1.7, density: 'comfortable',
  workMode: 'ambient', focus: 'theme', css: '',
})

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const number = (value: unknown, min: number, max: number, fallback: number): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
const choice = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => options.includes(value as T) ? value as T : fallback

/** Normalise a presentation object directly, without mutating it or its defaults. */
export function parsePresentation(raw: unknown): Presentation {
  const value = isRecord(raw) ? raw : {}
  const d = DEFAULT_PRESENTATION
  return {
    frame: choice(value.frame, ['none', 'filigree', 'lace', 'botanical', 'deco', 'circuit', 'print'], d.frame),
    ornamentStrength: number(value.ornamentStrength, 0, 1, d.ornamentStrength),
    material: choice(value.material, ['plain', 'parchment', 'linen', 'brushed', 'glass'], d.material),
    font: choice(value.font, ['system', 'serif', 'humanist', 'mono'], d.font),
    textSize: number(value.textSize, 13, 20, d.textSize),
    codeSize: number(value.codeSize, 11, 18, d.codeSize),
    lineHeight: number(value.lineHeight, 1.4, 2, d.lineHeight),
    density: choice(value.density, ['comfortable', 'compact'], d.density),
    workMode: choice(value.workMode, ['ambient', 'full', 'off'], d.workMode),
    focus: choice(value.focus, ['theme', 'left', 'right', 'auto'], d.focus),
    css: typeof value.css === 'string' ? value.css : '',
  }
}

/** The twelve existing languages, with their own material, lettering and rhythm. */
const PROFILE_PRESENTATIONS: Record<UiProfile, Partial<Presentation>> = {
  quiet: { density: 'compact', lineHeight: 1.75 },
  line: { frame: 'deco', ornamentStrength: 0.22, density: 'compact', lineHeight: 1.65 },
  glass: { material: 'glass', font: 'humanist', textSize: 15, lineHeight: 1.75 },
  soft: { frame: 'lace', ornamentStrength: 0.25, material: 'plain', font: 'humanist', textSize: 15, lineHeight: 1.85 },
  paper: { frame: 'print', ornamentStrength: 0.72, material: 'parchment', font: 'serif', textSize: 16, lineHeight: 1.9 },
  retro: { frame: 'filigree', ornamentStrength: 0.86, material: 'parchment', font: 'serif', textSize: 15, lineHeight: 1.8 },
  natural: { frame: 'botanical', ornamentStrength: 0.62, material: 'plain', font: 'humanist', textSize: 15, lineHeight: 1.9 },
  textile: { frame: 'lace', ornamentStrength: 0.76, material: 'linen', font: 'humanist', textSize: 15, lineHeight: 1.8 },
  vivid: { frame: 'botanical', ornamentStrength: 0.94, material: 'linen', font: 'humanist', textSize: 16, lineHeight: 1.75 },
  pop: { frame: 'deco', ornamentStrength: 0.96, material: 'brushed', font: 'system', textSize: 15, lineHeight: 1.6, density: 'compact' },
  terminal: { frame: 'circuit', ornamentStrength: 0.52, material: 'brushed', font: 'mono', textSize: 14, codeSize: 13, lineHeight: 1.6, density: 'compact' },
  neon: { frame: 'circuit', ornamentStrength: 0.94, material: 'glass', font: 'mono', textSize: 15, codeSize: 14, lineHeight: 1.75 },
}

export function presentationForProfile(profile: unknown): Presentation {
  const recipe = typeof profile === 'string' && Object.hasOwn(PROFILE_PRESENTATIONS, profile) ? PROFILE_PRESENTATIONS[profile as UiProfile] : {}
  return { ...DEFAULT_PRESENTATION, ...recipe }
}

const FONTS: Record<Presentation['font'], string> = {
  system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", sans-serif',
  serif: '"Iowan Old Style", "Palatino Linotype", "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", SimSun, serif',
  humanist: '"Segoe UI", "Trebuchet MS", "Noto Sans CJK SC", "Microsoft YaHei UI", sans-serif',
  mono: '"Cascadia Code", "SFMono-Regular", Consolas, "Noto Sans Mono CJK SC", monospace',
}

/** Original artwork with a different composition for each material. These are
 * deliberately not one frieze reflected around four corners. A printed page
 * gets registration marks; a textile gets one hem; foliage grows from one end.
 * Each accent is clipped to a narrow edge, independently protecting contents. */
type Frame = Exclude<Presentation['frame'], 'none'>
type EdgeArt = { image: string; position: string; size: string; clip?: string }
function drawing(width: number, height: number, paths: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><g fill="none" stroke="white" stroke-width=".85" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}
const CREST = drawing(280, 16, '<path d="M2 8H72C87 8 92 2 105 3C115 4 118 10 111 12C106 13 102 10 105 7M278 8H208C193 8 188 2 175 3C165 4 162 10 169 12C174 13 178 10 175 7M118 8H128M152 8H162M124 10Q140 18 156 10M132 8Q140 1 148 8"/><path d="M140 1L142 6L148 8L142 10L140 15L138 10L132 8L138 6Z"/><circle cx="90" cy="8" r="1.3"/><circle cx="190" cy="8" r="1.3"/>')
const LACE = drawing(160, 12, '<path d="M0 2H160M0 5H160" stroke-dasharray="1 3"/><path d="M0 5Q8 17 16 5Q24 17 32 5Q40 17 48 5Q56 17 64 5Q72 17 80 5Q88 17 96 5Q104 17 112 5Q120 17 128 5Q136 17 144 5Q152 17 160 5"/><path d="M8 5V8M24 5V8M40 5V8M56 5V8M72 5V8M88 5V8M104 5V8M120 5V8M136 5V8M152 5V8"/>')
const BRANCH = drawing(148, 22, '<path d="M2 20C30 18 67 6 144 3M26 17Q19 3 38 4Q43 13 26 17ZM53 11Q52 0 72 1Q69 9 53 11ZM78 7Q88 17 106 10Q97 2 78 7ZM111 4Q117 13 135 8Q129 1 111 4Z"/>')
const SPINE = drawing(10, 240, '<path d="M7 0V240M3 14V226"/><path d="M1 24H7M1 60H7M1 96H7M1 132H7M1 168H7M1 204H7" stroke-width=".6"/>')
const REGISTER = drawing(98, 12, '<path d="M2 1V11M0 6H12M18 6H76M86 1V11M80 6H98M24 9H70"/><circle cx="86" cy="6" r="3"/>')
const DECO = drawing(192, 12, '<path d="M1 10V2H54L60 8H132L138 2H191V10M6 10V6H49L55 12M186 10V6H143L137 12M80 4H112"/><path d="M96 1L99 4L96 7L93 4Z"/>')
const TRACK = drawing(192, 16, '<path d="M1 13H62L73 2H122L133 13H191M1 8H58L66 0M143 7H183"/><circle cx="122" cy="2" r="1.5"/><circle cx="183" cy="7" r="2"/><path d="M153 13V16M161 13V16M169 13V16"/>')
function edgeArt(frame: Frame, component: 'sidebar' | 'composer'): EdgeArt {
  if (frame === 'filigree') return component === 'sidebar'
    ? { image: CREST, position: 'center top', size: '90% 16px' }
    : { image: CREST, position: 'center top', size: '320px 24px', clip: 'inset(0 0 calc(100% - 24px) 0)' }
  if (frame === 'lace') return component === 'sidebar'
    ? { image: LACE, position: 'center bottom', size: '100% 8px' }
    : { image: LACE, position: 'left top', size: '160px 8px' }
  if (frame === 'botanical') return component === 'sidebar'
    ? { image: BRANCH, position: 'right bottom', size: '148px 22px' }
    : { image: BRANCH, position: 'right bottom', size: '148px 12px', clip: 'inset(calc(100% - 12px) 0 0 0)' }
  if (frame === 'print') return component === 'sidebar'
    ? { image: SPINE, position: 'left center', size: '8px 240px' }
    : { image: REGISTER, position: 'left bottom', size: '98px 8px' }
  if (frame === 'deco') return component === 'sidebar'
    ? { image: DECO, position: 'center bottom', size: '92% 8px' }
    : { image: DECO, position: 'center bottom', size: '192px 8px' }
  return component === 'sidebar'
    ? { image: TRACK, position: 'left top', size: '192px 8px' }
    : { image: TRACK, position: 'right bottom', size: '192px 8px' }
}

const f3 = (value: number): string => String(Math.round(value * 1000) / 1000)
const transparent = (token: string, amount: number): string => `color-mix(in srgb, var(${token}) ${amount}%, transparent)`

function materialLayers(material: Presentation['material']): string | null {
  const grain = transparent('--cc-bd', 18)
  const ink = transparent('--cc-ac', 5)
  switch (material) {
    case 'plain': return null
    case 'parchment': return `radial-gradient(ellipse at 12% 0%, ${ink}, transparent 65%), repeating-linear-gradient(0deg, ${grain} 0 0.5px, transparent 0.5px 5px)`
    case 'linen': return `repeating-linear-gradient(0deg, ${grain} 0 1px, transparent 1px 4px), repeating-linear-gradient(90deg, ${transparent('--cc-bd', 12)} 0 1px, transparent 1px 5px)`
    case 'brushed': return `repeating-linear-gradient(100deg, ${grain} 0 0.5px, transparent 0.5px 3px), linear-gradient(115deg, ${transparent('--cc-bg', 12)}, transparent 60%)`
    case 'glass': return `linear-gradient(115deg, ${transparent('--cc-bg', 48)}, ${transparent('--cc-bg', 8)} 45%, ${transparent('--cc-ac', 6)}), linear-gradient(0deg, transparent 80%, ${transparent('--cc-bg', 18)})`
  }
}

/**
 * Paint checked presentation, excluding the separately compiled author CSS.
 * No global font or body rules, no interactive overlay, no remote resources.
 * The neutral recipe emits nothing, preserving legacy themes without a profile.
 * Background work mode/focus are applied by skin.ts, not by these surface rules.
 */
export function buildPresentationCss(presentation: Presentation, parts: PresentationParts, root = 'html[data-skin]'): string {
  const p = parsePresentation(presentation)
  const out: string[] = []
  const scope = (...selectors: string[]): string => `${root} :is(${selectors.join(', ')})`
  const reading = parts.reading ?? parts.message
  const input = parts.input ?? `${parts.composer} :is(textarea, [contenteditable="true"])`

  if (p.font !== 'system' || p.textSize !== 14 || p.lineHeight !== 1.7) {
    out.push(`${scope(reading, input)} {
  --chat-font-family: ${FONTS[p.font]};
  --chat-font-size: ${f3(p.textSize)}px;
  font-family: ${FONTS[p.font]};
  font-size: ${f3(p.textSize)}px;
  line-height: ${f3(p.lineHeight)};
}
${scope(reading)} :is(p, li, blockquote):not([role="dialog"] *):not([data-testid*="approval"] *) {
  line-height: ${f3(p.lineHeight)} !important;
}`)
    if (p.font !== 'system') out.push(`${scope(parts.project, parts.header)} { font-family: ${FONTS[p.font]}; }`)
  }
  if (p.font !== 'system' || p.codeSize !== 13 || p.textSize !== 14 || p.lineHeight !== 1.7) {
    out.push(`${scope(parts.code)}, ${scope(parts.code)} > code {
  --code-viewer-font-size: ${f3(p.codeSize)}px;
  --font-mono: ${FONTS.mono};
  font-family: ${FONTS.mono} !important;
  font-size: ${f3(p.codeSize)}px !important;
  line-height: ${f3(Math.max(1.5, p.lineHeight))} !important;
  font-variant-ligatures: none;
}`)
  }
  if (p.density === 'compact') {
    out.push(`${scope(parts.starter, parts.project, parts.nav)} {
  padding-block: 6px;
}`)
  }
  const material = materialLayers(p.material)
  if (material) {
    out.push(`${scope(parts.composer, parts.code, parts.starter)} {
  background-image: ${material};
}`)
    if (p.material === 'glass') {
      out.push(`${scope(parts.composer, parts.starter)} {
  box-shadow: inset 0 1px 0 ${transparent('--cc-bg', 55)}, inset 0 -1px 0 ${transparent('--cc-ac', 12)};
}`)
    }
  }

  if (p.frame !== 'none' && p.ornamentStrength > 0) {
    for (const component of ['sidebar', 'composer'] as const) {
      const edges = scope(parts[component])
      const art = edgeArt(p.frame, component)
      const clip = art.clip ?? 'polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, 8px 8px, 8px calc(100% - 8px), calc(100% - 8px) calc(100% - 8px), calc(100% - 8px) 8px, 8px 8px)'
      out.push(`/* ${p.frame}: a ${component} accent, not a repeated four-corner frame. */
${edges} {
  position: relative;
}
${edges}::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background-color: var(--cc-ac);
  opacity: ${f3(0.8 * p.ornamentStrength)};
  -webkit-mask-image: ${art.image};
  mask-image: ${art.image};
  -webkit-mask-position: ${art.position};
  mask-position: ${art.position};
  -webkit-mask-size: ${art.size};
  mask-size: ${art.size};
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  clip-path: ${clip};
}`)
    }
    if (p.frame === 'filigree') {
      // Keep the complete crest above the editable content; removing the
      // ornament also removes this reservation instead of leaving an empty gap.
      out.push(`${scope(parts.composer)} { padding-top: max(26px, 1.6em); }`)
    }
    out.push(`${scope(parts.header)} {
  border-bottom-color: ${transparent('--cc-ac', Math.round(18 + 32 * p.ornamentStrength))};
}
${scope(parts.project, parts.nav)}:is([aria-selected="true"], [aria-current="page"], [data-state="active"], .sidebar-session-row--active) {
  background-image: linear-gradient(90deg, ${transparent('--cc-ac', 12)}, transparent 85%);
  box-shadow: inset 2px 0 0 var(--cc-ac);
}`)
    // Each visual family treats the actual project label as a designed component.
    // Background-only ornaments preserve its native icon, label and focus ring.
    const label = scope(parts.project)
    const rail = scope(parts.nav)
    const accent = transparent('--cc-ac', 28)
    if (p.frame === 'filigree' || p.frame === 'lace') {
      out.push(`${label} {
  border: 1px solid ${accent};
  border-radius: ${p.frame === 'lace' ? '12px 4px 12px 4px' : '4px 12px 4px 12px'};
  background-image: linear-gradient(110deg, ${transparent('--cc-ac', 13)}, transparent 44%, ${transparent('--cc-ac', 7)}), linear-gradient(0deg, ${transparent('--cc-bg', 18)}, transparent);
  box-shadow: inset 0 0 0 3px ${transparent('--cc-bg', 45)}, inset 0 -4px 8px ${transparent('--cc-ac', 5)};
  letter-spacing: .035em;
}
${rail}.sidebar-session-row--active {
  border-inline-start: 2px solid var(--cc-ac);
  border-radius: 3px 10px 10px 3px;
  box-shadow: inset 0 1px 0 ${transparent('--cc-ac', 16)}, inset 0 -1px 0 ${transparent('--cc-ac', 12)};
}`)
    } else if (p.frame === 'botanical') {
      out.push(`${label} {
  border-radius: 3px 16px 4px 12px;
  border-inline-start: 2px solid ${accent};
  background-image: radial-gradient(ellipse at 0 100%, ${transparent('--cc-ac', 14)}, transparent 75%);
}
${rail}.sidebar-session-row--active { border-radius: 4px 14px 5px 14px; }`)
    } else if (p.frame === 'circuit') {
      out.push(`${label} {
  border: 1px solid ${accent};
  border-radius: 2px;
  background-image: linear-gradient(90deg, ${transparent('--cc-ac', 12)} 0 3px, transparent 3px), repeating-linear-gradient(90deg, transparent 0 15px, ${transparent('--cc-ac', 4)} 15px 16px);
  font-variant-numeric: tabular-nums;
  letter-spacing: .045em;
}
${rail}.sidebar-session-row--active { border-radius: 2px; box-shadow: inset 3px 0 0 var(--cc-ac), inset 0 0 0 1px ${accent}; }`)
    } else if (p.frame === 'print') {
      out.push(`${label} { border-block: 1px solid var(--cc-bd); border-radius: 0; letter-spacing: .06em; }
${scope(parts.message)} { border-radius: 3px; border-inline-start: 3px double var(--cc-ac-border); }
${scope(reading)} :is(h1, h2, h3) { font-weight: 600; letter-spacing: .035em; }`)
    } else if (p.frame === 'deco') {
      out.push(`${label} { border-block: 2px double ${accent}; border-radius: 0; background-image: linear-gradient(90deg, transparent, ${transparent('--cc-ac', 7)}, transparent); letter-spacing: .065em; }
${rail}.sidebar-session-row--active { border-radius: 0; box-shadow: inset 2px 0 0 var(--cc-ac), inset -2px 0 0 ${accent}; }`)
    }
    if (p.frame === 'print' || p.frame === 'filigree') {
      out.push(`${scope(parts.code)} {
  border-top: 1px solid var(--cc-bd);
  border-bottom: 3px double var(--cc-bd);
}`)
    } else if (p.frame === 'circuit') {
      out.push(`${scope(parts.code)} {
  border-inline-start: 2px solid ${transparent('--cc-ac', 42)};
  font-variant-numeric: tabular-nums;
}`)
    }
  }
  return out.join('\n\n')
}
