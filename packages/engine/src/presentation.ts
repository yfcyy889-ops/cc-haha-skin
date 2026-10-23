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

/**
 * Original linework, drawn here rather than loaded from an illustration library.
 * Each horizontal frieze occupies y=1..7 of a 128px square. Its transposed copy
 * becomes the vertical arm; reflections put the same carving at all four corners.
 * The extra ring clip below is independent protection against content overlap.
 */
const FRIEZES: Record<Exclude<Presentation['frame'], 'none'>, string> = {
  filigree: '<path d="M3 7C3 3 7 1 12 4C17 7 22 7 27 4C34 0 41 2 42 5C43 8 35 8 35 4C35 1 47 1 53 4C59 7 65 7 71 4C77 1 86 1 89 4C92 7 87 8 85 5C83 2 95 1 101 4C107 7 116 7 124 3M12 2C17 2 18 5 15 6M52 2C56 1 59 2 61 4M100 2C105 1 108 2 110 4"/><path d="M18 6Q22 1 26 6M63 6Q68 1 73 6M108 6Q113 1 118 6" stroke-width=".65"/>',
  lace: '<path d="M2 2H126M2 4Q8 10 14 4Q20 10 26 4Q32 10 38 4Q44 10 50 4Q56 10 62 4Q68 10 74 4Q80 10 86 4Q92 10 98 4Q104 10 110 4Q116 10 122 4"/><path d="M2 4Q8 0 14 4Q20 0 26 4Q32 0 38 4Q44 0 50 4Q56 0 62 4Q68 0 74 4Q80 0 86 4Q92 0 98 4Q104 0 110 4Q116 0 122 4" stroke-width=".6"/><path d="M8 4h.1M20 4h.1M32 4h.1M44 4h.1M56 4h.1M68 4h.1M80 4h.1M92 4h.1M104 4h.1M116 4h.1" stroke-width="2"/>',
  botanical: '<path d="M2 6C22 1 34 8 51 4S82 8 102 4S119 4 126 2"/><path d="M10 5Q16 0 22 2Q17 7 10 5ZM28 5Q35 9 41 6Q35 2 28 5ZM48 5Q52 0 59 1Q56 6 48 5ZM66 5Q73 9 79 6Q73 2 66 5ZM88 5Q93 0 100 1Q97 6 88 5ZM106 4Q112 8 119 6Q113 2 106 4Z" stroke-width=".75"/>',
  deco: '<path d="M2 7V2H126M7 7V5H22L26 1H43L47 5H65L69 1H86L90 5H108L112 1H126"/><path d="M26 1L30 5L26 7L22 5ZM69 1L73 5L69 7L65 5ZM112 1L116 5L112 7L108 5Z" stroke-width=".65"/>',
  circuit: '<path d="M2 2H21L26 7H43L48 2H73L78 7H94L99 2H126M7 7H15M53 7H65M104 7H117"/><circle cx="18" cy="2" r="1.5"/><circle cx="43" cy="7" r="1.5"/><circle cx="73" cy="2" r="1.5"/><circle cx="99" cy="2" r="1.5"/><circle cx="119" cy="7" r="1.5"/>',
  print: '<path d="M2 2H44M84 2H126M2 6H48M80 6H126M53 4H75"/><path d="M57 4Q61 0 64 4Q67 8 71 4Q67 0 64 4Q61 8 57 4ZM52 2L50 4L52 6M76 2L78 4L76 6" stroke-width=".85"/>',
}

const f3 = (value: number): string => String(Math.round(value * 1000) / 1000)
const transparent = (token: string, amount: number): string => `color-mix(in srgb, var(${token}) ${amount}%, transparent)`

/** Pure, local SVG masks inherit their visible colour from the app's accent. */
function cornerMasks(frame: Exclude<Presentation['frame'], 'none'>): string {
  const line = FRIEZES[frame]
  return ['', 'translate(128 0) scale(-1 1)', 'translate(0 128) scale(1 -1)', 'translate(128 128) scale(-1 -1)'].map(transform => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><g fill="none" stroke="white" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" transform="${transform}">${line}<g transform="matrix(0 1 1 0 0 0)">${line}</g></g></svg>`
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
  }).join(', ')
}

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
    const edges = scope(parts.sidebar, parts.composer)
    const masks = cornerMasks(p.frame)
    out.push(`/* Original ${p.frame} edge frieze. The 8px ring keeps the centre clear. */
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
  -webkit-mask-image: ${masks};
  mask-image: ${masks};
  -webkit-mask-position: left top, right top, left bottom, right bottom;
  mask-position: left top, right top, left bottom, right bottom;
  -webkit-mask-size: 128px 128px;
  mask-size: 128px 128px;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  clip-path: polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, 8px 8px, 8px calc(100% - 8px), calc(100% - 8px) calc(100% - 8px), calc(100% - 8px) 8px, 8px 8px);
}
${scope(parts.header)} {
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
