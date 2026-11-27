import type { UiProfile } from './profiles.ts'
import { DEFAULT_FRAME_SLICE, FRAME_IMAGE_FILE, FRAME_SLICE_LIMITS, FRAMES, bandClip, ornamentKit, type Frame, type FrameSlice, type OrnamentLayer } from './ornaments.ts'

export const ORNAMENT_FINISHES = ['metallic', 'glow', 'flat'] as const
export type OrnamentFinish = (typeof ORNAMENT_FINISHES)[number]

/** Checked values only; DOM selectors belong to the version adapter, never a pack. */
export type Presentation = {
  /** An ornament family (ornaments.ts), or `'custom'` for a user 9-slice border image on the composer. */
  frame: Frame
  /** For `frame === 'custom'`: pack filename (`frame.png` or `frame.webp`, static PNG/WebP ≤512×512, ≤300 KB). */
  frameImage?: string
  /** For `frame === 'custom'`: 9-slice widths [top, right, bottom, left] in integer px (4–64). */
  frameSlice?: FrameSlice
  ornamentStrength: number
  /** Optional surface finish override; omitted means automatic per frame family (`metallic` or `glow`). */
  ornamentFinish?: OrnamentFinish
  /** Optional explicit `#RRGGBB` ornament colour override; omitted follows `var(--cc-ac)`. */
  ornamentColor?: string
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
  button?: string
  popover?: string
  tab?: string
  scrollbar?: string
  reading?: string
  input?: string
  /** The session header alone (not tab bars): a fleuron sits on its lower edge. */
  banner?: string
  /** The new-session subtitle: a divider sits under it. */
  greeting?: string
}

export const DEFAULT_PRESENTATION: Readonly<Presentation> = Object.freeze({
  frame: 'none', ornamentStrength: 0.6, material: 'plain', font: 'system',
  textSize: 14, codeSize: 13, lineHeight: 1.7, density: 'comfortable',
  workMode: 'ambient', focus: 'theme', css: '',
})

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const number = (value: unknown, min: number, max: number, fallback: number): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
const choice = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => options.includes(value as T) ? value as T : fallback

function parseFrameSlice(raw: unknown): FrameSlice {
  if (!Array.isArray(raw) || raw.length !== 4) return [...DEFAULT_FRAME_SLICE]
  const { min, max } = FRAME_SLICE_LIMITS
  return [
    Math.round(number(raw[0], min, max, DEFAULT_FRAME_SLICE[0])),
    Math.round(number(raw[1], min, max, DEFAULT_FRAME_SLICE[1])),
    Math.round(number(raw[2], min, max, DEFAULT_FRAME_SLICE[2])),
    Math.round(number(raw[3], min, max, DEFAULT_FRAME_SLICE[3])),
  ]
}

const HEX6 = /^#[0-9a-fA-F]{6}$/

export function defaultOrnamentFinish(frame: Frame): OrnamentFinish {
  if (frame === 'celestial' || frame === 'circuit' || frame === 'pixel') return 'glow'
  if (frame === 'none' || frame === 'custom' || frame === 'origami') return 'flat'
  return 'metallic'
}

export function resolveOrnamentFinish(p: Pick<Presentation, 'frame' | 'ornamentFinish'>): OrnamentFinish {
  return p.ornamentFinish ?? defaultOrnamentFinish(p.frame)
}

/** Normalise a presentation object directly, without mutating it or its defaults. */
export function parsePresentation(raw: unknown): Presentation {
  const value = isRecord(raw) ? raw : {}
  const d = DEFAULT_PRESENTATION
  const isCustom = value.frame === 'custom' && typeof value.frameImage === 'string' && FRAME_IMAGE_FILE.test(value.frameImage)
  const ornamentFinish = ORNAMENT_FINISHES.includes(value.ornamentFinish as OrnamentFinish) ? (value.ornamentFinish as OrnamentFinish) : undefined
  const rawColor = typeof value.ornamentColor === 'string' ? value.ornamentColor.trim() : ''
  const ornamentColor = HEX6.test(rawColor) ? rawColor.toUpperCase() : undefined
  return {
    frame: isCustom ? 'custom' : choice(value.frame, FRAMES, d.frame),
    ...(isCustom ? { frameImage: value.frameImage as string, frameSlice: parseFrameSlice(value.frameSlice) } : {}),
    ornamentStrength: number(value.ornamentStrength, 0, 1, d.ornamentStrength),
    ...(ornamentFinish ? { ornamentFinish } : {}),
    ...(ornamentColor ? { ornamentColor } : {}),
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

  if (p.frame === 'custom' && p.frameImage && p.ornamentStrength > 0) {
    const s = p.frameSlice ?? DEFAULT_FRAME_SLICE
    const bw = Math.round((6 + 18 * p.ornamentStrength) * 10) / 10
    const sel = scope(parts.composer)
    out.push(`/* custom: 9-slice border-image along the composer edges only. */
${sel} {
  position: relative;
}
${sel}::after {
  content: "";
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  pointer-events: none;
  border: ${bw}px solid transparent;
  border-image-source: var(--skin-frame-image, none);
  border-image-slice: ${s[0]} ${s[1]} ${s[2]} ${s[3]};
  border-image-width: ${bw}px;
  border-image-repeat: round;
  opacity: ${f3(0.95 * p.ornamentStrength)};
}`)
  }

  const kit = p.frame !== 'none' && p.frame !== 'custom' && p.ornamentStrength > 0 ? ornamentKit(p.frame) : null
  if (kit) {
    // Each part gets its family's composed set of drawings, painted with metallic gilt,
    // luminous glow, or flat ink, and clipped to thin bands along its edges so nothing
    // is ever drawn over its content.
    const ink = p.ornamentColor ?? 'var(--cc-ac)'
    const finish = resolveOrnamentFinish(p)
    const mix = (color: string, amount: number, other: string): string => `color-mix(in srgb, ${color} ${amount}%, ${other})`
    const surface = (alpha: number): string => {
      if (finish === 'glow') {
        const core = mix(ink, 44, 'white')
        const halo = mix(ink, 58, 'transparent')
        return `  background-color: ${ink};
  background-image: linear-gradient(115deg, ${ink} 0%, ${core} 44%, ${ink} 64%, ${mix(ink, 52, 'white')} 86%, ${ink} 100%);
  filter: drop-shadow(0 0 2.2px ${core}) drop-shadow(0 0 6px ${halo});
  opacity: ${f3(Math.min(1, (alpha + 0.04) * p.ornamentStrength))};`
      }
      if (finish === 'metallic') {
        const hi = mix(ink, 48, 'white')
        const lo = mix(ink, 66, 'black')
        const shade = mix('black', 44, 'transparent')
        const glint = mix(ink, 30, 'transparent')
        return `  background-color: ${ink};
  background-image: linear-gradient(128deg, ${lo} 0%, ${ink} 18%, ${hi} 35%, ${ink} 52%, ${lo} 68%, ${mix(ink, 56, 'white')} 85%, ${ink} 100%);
  filter: drop-shadow(0 1px 1.2px ${shade}) drop-shadow(0 0 3px ${glint});
  opacity: ${f3(Math.min(1, alpha * p.ornamentStrength))};`
      }
      return `  background-color: ${ink};
  opacity: ${f3(Math.min(1, (alpha - 0.08) * p.ornamentStrength))};`
    }
    const masks = (layers: OrnamentLayer[]) => {
      const list = (pick: (l: OrnamentLayer) => string) => layers.map(pick).join(', ')
      return `  -webkit-mask-image: ${list(l => l.image)};
  mask-image: ${list(l => l.image)};
  -webkit-mask-position: ${list(l => l.position)};
  mask-position: ${list(l => l.position)};
  -webkit-mask-size: ${list(l => l.size)};
  mask-size: ${list(l => l.size)};
  -webkit-mask-repeat: ${list(l => l.repeat ?? 'no-repeat')};
  mask-repeat: ${list(l => l.repeat ?? 'no-repeat')};`
    }
    for (const [component, layers, edges] of [['sidebar', kit.sidebar, kit.sidebarBand], ['composer', kit.composer, kit.composerBand]] as const) {
      const sel = scope(parts[component])
      out.push(`/* ${p.frame}: the ${component}'s ornaments, along its edges only. */
${sel} {
  position: relative;
}
${sel}::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
${surface(0.94)}
${masks(layers)}
  clip-path: ${bandClip(edges)};
}`)
    }
    if (kit.reserveTop) {
      // Keep the complete crest above the editable content; removing the
      // ornament also removes this reservation instead of leaving an empty gap.
      out.push(`${scope(parts.composer)} { padding-top: max(${kit.reserveTop}px, 1.6em); }`)
    }
    const centred = (sel: string, pseudo: '::after' | '::before', art: typeof kit.header, place: string) => `${sel} {
  position: relative;
}
${sel}${pseudo} {
  content: "";
  position: absolute;
  left: 50%;
  ${place}
  width: ${art.width}px;
  height: ${art.height}px;
  transform: translateX(-50%);
  pointer-events: none;
${surface(0.88)}
${masks([art])}
  clip-path: inset(0);
}`
    if (parts.banner) out.push(`/* ${p.frame}: a fleuron on the header's lower edge. */
${centred(scope(parts.banner), '::after', kit.header, 'bottom: 0;')}`)
    if (parts.greeting) out.push(`/* ${p.frame}: a divider under the greeting, outside its text. */
${centred(scope(parts.greeting), '::before', kit.divider, 'top: calc(100% + 4px);')}`)
    out.push(`${scope(parts.header)} {
  border-bottom-color: ${mix(ink, Math.round(18 + 32 * p.ornamentStrength), 'transparent')};
}
${scope(parts.project, parts.nav)}:is([aria-selected="true"], [aria-current="page"], [data-state="active"], .sidebar-session-row--active) {
  background-image: linear-gradient(90deg, ${mix(ink, 12, 'transparent')}, transparent 85%);
  box-shadow: inset 2px 0 0 ${ink};
}`)
    // Subtle inner rim resonance on the composer so edge motifs sit in a crafted architectural bezel.
    if (finish === 'glow') {
      out.push(`${scope(parts.composer)} {
  border-color: ${mix(ink, Math.round(28 + 32 * p.ornamentStrength), 'var(--cc-bd2)')};
  box-shadow: inset 0 0 0 1px ${mix(ink, Math.round(18 * p.ornamentStrength), 'transparent')}, 0 0 ${Math.round(8 + 10 * p.ornamentStrength)}px ${mix(ink, Math.round(20 * p.ornamentStrength), 'transparent')};
}`)
    } else if (finish === 'metallic') {
      out.push(`${scope(parts.composer)} {
  border-color: ${mix(ink, Math.round(24 + 28 * p.ornamentStrength), 'var(--cc-bd2)')};
  box-shadow: inset 0 1px 0 ${mix(ink, Math.round(26 * p.ornamentStrength), 'transparent')}, inset 0 -1px 0 ${mix('black', Math.round(24 * p.ornamentStrength), 'transparent')};
}`)
    }
    // Each visual family treats the actual project label as a designed component.
    // Background-only ornaments preserve its native icon, label and focus ring.
    const label = scope(parts.project)
    const rail = scope(parts.nav)
    const accent = transparent('--cc-ac', 28)
    if (p.frame === 'filigree' || p.frame === 'lace' || p.frame === 'baroque') {
      out.push(`${label} {
  border: 1px solid ${accent};
  border-radius: ${p.frame === 'lace' ? '12px 4px 12px 4px' : p.frame === 'baroque' ? '14px 3px 14px 3px' : '4px 12px 4px 12px'};
  background-image: linear-gradient(110deg, ${transparent('--cc-ac', 13)}, transparent 44%, ${transparent('--cc-ac', 7)}), linear-gradient(0deg, ${transparent('--cc-bg', 18)}, transparent);
  box-shadow: inset 0 0 0 3px ${transparent('--cc-bg', 45)}, inset 0 -4px 8px ${transparent('--cc-ac', 5)};
  letter-spacing: .035em;
}
${rail}.sidebar-session-row--active {
  border-inline-start: 2px solid var(--cc-ac);
  border-radius: 3px 10px 10px 3px;
  box-shadow: inset 0 1px 0 ${transparent('--cc-ac', 16)}, inset 0 -1px 0 ${transparent('--cc-ac', 12)};
}`)
    } else if (p.frame === 'botanical' || p.frame === 'nouveau') {
      out.push(`${label} {
  border-radius: ${p.frame === 'nouveau' ? '16px 4px 16px 4px' : '3px 16px 4px 12px'};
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
    } else if (p.frame === 'wave') {
      out.push(`${label} {
  border-radius: 12px 3px 12px 3px;
  border-inline-start: 2px solid ${accent};
  background-image: linear-gradient(100deg, ${transparent('--cc-ac', 11)}, transparent 60%);
}
${rail}.sidebar-session-row--active { border-radius: 3px 12px 3px 12px; }`)
    } else if (p.frame === 'celestial') {
      out.push(`${label} {
  border: 1px solid ${accent};
  border-radius: 999px;
  background-image: radial-gradient(circle at 12% 50%, ${transparent('--cc-ac', 16)}, transparent 62%);
  letter-spacing: .04em;
}
${rail}.sidebar-session-row--active { border-radius: 10px; box-shadow: inset 2px 0 0 var(--cc-ac), 0 0 14px ${transparent('--cc-ac', 16)}; }`)
    } else if (p.frame === 'deco' || p.frame === 'fret') {
      out.push(`${label} { border-block: 2px double ${accent}; border-radius: 0; background-image: linear-gradient(90deg, transparent, ${transparent('--cc-ac', 7)}, transparent); letter-spacing: .065em; }
${rail}.sidebar-session-row--active { border-radius: 0; box-shadow: inset 2px 0 0 var(--cc-ac), inset -2px 0 0 ${accent}; }`)
    } else if (p.frame === 'cloud' || p.frame === 'vine') {
      out.push(`${label} { border-radius: 14px 4px 14px 4px; border-inline-start: 2px solid ${accent}; background-image: linear-gradient(100deg, ${transparent('--cc-ac', 12)}, transparent 65%); }
${rail}.sidebar-session-row--active { border-radius: 4px 12px 4px 12px; }`)
    } else if (p.frame === 'icecrack') {
      out.push(`${label} { border: 1px solid ${accent}; border-radius: 2px; background-image: linear-gradient(125deg, ${transparent('--cc-ac', 10)}, transparent 58%); letter-spacing: .04em; }
${rail}.sidebar-session-row--active { border-radius: 2px; box-shadow: inset 2px 0 0 var(--cc-ac); }`)
    } else if (p.frame === 'pixel') {
      out.push(`${label} { border: 2px solid ${accent}; border-radius: 0; letter-spacing: .05em; }
${rail}.sidebar-session-row--active { border-radius: 0; box-shadow: inset 3px 0 0 ${ink}; }
${scope(parts.composer)} { border-radius: 2px; }`)
    } else if (p.frame === 'origami') {
      out.push(`${label} { border-block: 1px solid var(--cc-bd); border-inline-start: 2px solid ${accent}; border-radius: 2px; letter-spacing: .045em; background-image: linear-gradient(90deg, ${transparent('--cc-ac', 8)}, transparent 56%); }
${rail}.sidebar-session-row--active { border-radius: 3px; box-shadow: inset 3px 0 0 var(--cc-ac); }
${scope(parts.message)} { border-radius: 4px; border-inline-start: 2px solid var(--cc-ac-border); }`)
    }
    if (p.frame === 'print' || p.frame === 'filigree' || p.frame === 'baroque' || p.frame === 'origami') {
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
