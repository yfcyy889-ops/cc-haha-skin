import { parseUiProfile, type UiProfile } from './profiles.ts'
import { parsePresentation, type Presentation, type PresentationParts } from './presentation.ts'

/**
 * A profile's visual grammar. Only trusted adapter selectors enter this module.
 * It has no DOM, persistence, network or author-CSS access. The final checked
 * author stylesheet is deliberately emitted after this one by both adapters.
 */
type Family = 'minimal' | 'modern' | 'classic' | 'organic' | 'expressive' | 'digital'
const FAMILIES: Record<UiProfile, Family> = {
  quiet: 'minimal', line: 'minimal', glass: 'modern', soft: 'modern',
  paper: 'classic', retro: 'classic', natural: 'organic', textile: 'organic',
  vivid: 'expressive', pop: 'expressive', terminal: 'digital', neon: 'digital',
}

// The exclusions apply to each selected element, not only its reading parent.
// Native permission/risk cards can be nested inside a conversation body.
const SAFE = ':not([role="dialog"]):not([role="dialog"] *):not([role="alert"]):not([role="alert"] *):not([data-testid*="approval"]):not([data-testid*="approval"] *):not([data-testid*="risk"]):not([data-testid*="risk"] *)'
const n = (value: number): string => String(Math.round(value * 1000) / 1000)
const mix = (token: string, amount: number): string => `color-mix(in srgb, var(${token}) ${n(amount)}%, transparent)`

/** Original 240×360 drawings. They are large, quiet side-panel watermarks, not
 * a tiled texture under every line of prose. Different scales give the fine
 * edge ornaments in presentation.ts something larger to belong to. */
const MARKS: Record<Family, string> = {
  minimal: '<path d="M24 324H216M24 308H96M200 96V324M184 252V324"/><circle cx="200" cy="96" r="5"/>',
  modern: '<rect x="74" y="154" width="146" height="146" rx="42"/><rect x="28" y="204" width="142" height="142" rx="42"/><path d="M110 154V108M110 108H196M74 250H28"/>',
  classic: '<path d="M120 350V158M120 280C76 282 46 256 57 232C64 215 94 220 87 240C83 251 65 248 68 238M120 280C164 282 194 256 183 232C176 215 146 220 153 240C157 251 175 248 172 238M120 240C88 224 75 195 89 179C101 166 118 183 106 193M120 240C152 224 165 195 151 179C139 166 122 183 134 193M120 324C62 319 23 282 29 249M120 324C178 319 217 282 211 249M120 302C87 306 60 321 49 342M120 302C153 306 180 321 191 342"/><path d="M120 147L132 165L120 183L108 165ZM120 285L131 300L120 315L109 300Z"/><path d="M32 304Q61 298 77 315Q49 325 32 304ZM208 304Q179 298 163 315Q191 325 208 304ZM81 164Q81 144 97 136Q106 156 81 164ZM159 164Q159 144 143 136Q134 156 159 164Z"/>',
  organic: '<path d="M204 356C172 292 132 244 46 184M126 270C88 268 58 247 49 221C78 218 116 235 126 270ZM157 302C121 306 80 292 65 268C98 261 141 275 157 302ZM93 234C71 229 39 207 35 184C64 185 91 207 93 234ZM126 270C135 234 127 201 108 184C94 209 101 247 126 270ZM157 302C172 275 174 234 156 212C136 236 138 273 157 302ZM186 336C165 344 119 339 101 322C130 308 164 318 186 336Z"/><path d="M23 314C44 289 60 284 76 283M39 350C60 319 79 305 97 304"/>',
  expressive: '<path d="M27 238L89 176L152 239L88 302ZM124 300L174 250L224 300L174 350Z"/><circle cx="168" cy="174" r="37"/><circle cx="168" cy="174" r="24"/><path d="M35 333H116M35 344H93M170 227H214M192 205V249"/>',
  digital: '<path d="M18 344H91L116 319H218V204H194V148H153M18 328H77L103 302H203V218H179V164H153M20 250H65L94 279H146M220 81V115H199V179M120 359V344H188M38 98H88V145H112"/><circle cx="153" cy="148" r="5"/><circle cx="153" cy="164" r="3"/><circle cx="146" cy="279" r="5"/><circle cx="112" cy="145" r="5"/><path d="M25 302h4m8 0h4m8 0h4m8 0h4M156 234h20m-20 8h12M199 52v8m10-8v8m10-8v8"/>',
}

const VARIANT_MARKS: Partial<Record<UiProfile, string>> = {
  // Print registration and a page spine; paper does not inherit ornamental
  // scrollwork merely because it shares the Classic category with retro.
  paper: '<path d="M28 204V332H212M36 216V324H200M28 188V200M15 204H24M216 332H228M212 336V348M52 300H180M52 306H144M52 312H164M60 240H180M60 252H180M60 264H180M60 276H180"/><circle cx="192" cy="204" r="9"/><path d="M192 188V220M176 204H208"/>',
  textile: '<path d="M36 212L84 164L132 212L84 260ZM84 260L132 212L180 260L132 308ZM132 308L180 260L228 308L180 356ZM-12 260L36 212L84 260L36 308ZM36 308L84 260L132 308L84 356ZM-12 356L36 308L84 356"/><path d="M48 212L84 176L120 212L84 248ZM96 260L132 224L168 260L132 296ZM144 308L180 272L216 308L180 344ZM0 260L36 224L72 260L36 296ZM48 308L84 272L120 308L84 344" stroke-dasharray="3 5"/>',
  neon: '<path d="M28 340H172L220 292V228M44 324H164L204 284V242M162 156A84 84 0 0 1 222 236M162 174A66 66 0 0 1 204 236M162 192A48 48 0 0 1 186 236M95 290H146L167 269M82 312V277H39M173 340V352M190 323L198 331M208 306L216 314"/><circle cx="162" cy="236" r="10"/><path d="M162 220V252M146 236H178M24 212h5m8 0h5m8 0h5m8 0h5"/>',
}

/** Overlapping rows of concentric arcs (seigaiha), filling the lower part of the 240×360 drawing. */
function seigaiha(): string {
  const arcs: string[] = []
  for (let row = 0; row < 8; row++) {
    const y = 380 - row * 20
    for (let x = (row % 2) * 20 - 20; x <= 260; x += 40) for (const r of [20, 13, 6]) arcs.push(`M${x - r} ${y}A${r} ${r} 0 0 1 ${x + r} ${y}`)
  }
  return `<path d="${arcs.join('')}"/>`
}

type Watermark = { image: string; position: string; size: string; opacity: number }
function watermark(profile: UiProfile, family: Family, frame: Presentation['frame']): Watermark | null {
  // A quiet/linear UI needs no decorative stamp. The selected material also
  // wins over a profile's family: a geometric harbour must not inherit the
  // scrolling acanthus of every other "retro" theme.
  if (profile === 'quiet' || profile === 'line') return null
  const placements = {
    filigree: { position: 'center top', size: '220px 330px', opacity: .13,
      paths: '<path d="M120 122V232M65 177H175M81 138L159 216M81 216L159 138"/><circle cx="120" cy="177" r="45"/><circle cx="120" cy="177" r="53"/><path d="M120 132L129 167L164 177L129 186L120 222L111 186L76 177L111 167ZM72 226Q120 258 168 226M85 239L81 247M155 239L159 247M120 251V260"/><circle cx="120" cy="177" r="7"/><path d="M55 128L58 136L66 139L58 142L55 150L52 142L44 139L52 136ZM185 224L187 230L193 232L187 234L185 240L183 234L177 232L183 230Z"/>' },
    lace: { position: 'right bottom', size: '200px 300px', opacity: .09, paths: VARIANT_MARKS.textile! },
    botanical: { position: 'left bottom', size: '210px 315px', opacity: .16, paths: MARKS.organic },
    print: { position: 'left center', size: '100px 150px', opacity: .10, paths: VARIANT_MARKS.paper! },
    deco: { position: 'right center', size: '160px 240px', opacity: .12,
      paths: '<path d="M120 126V294M36 210H204M60 150L180 270M60 270L180 150"/><circle cx="120" cy="210" r="58"/><circle cx="120" cy="210" r="65"/><path d="M120 154L131 199L176 210L131 221L120 266L109 221L64 210L109 199ZM40 298H166L195 269M40 306H170L203 273M40 314H175"/><path d="M120 133V143M187 210H197M120 277V287M43 210H53"/>' },
    circuit: { position: 'right center', size: '180px 270px', opacity: .11, paths: VARIANT_MARKS[profile] ?? MARKS.digital },
    baroque: { position: 'center top', size: '220px 330px', opacity: .12, paths: '<path d="M120 60C96 60 76 74 66 100L120 170L174 100C164 74 144 60 120 60Z"/><path d="M120 170L80 92M120 170L96 70M120 170V62M120 170L144 70M120 170L160 92"/><path d="M120 170C90 190 60 186 52 210C46 230 70 240 80 226C86 216 74 208 68 216M120 170C150 190 180 186 188 210C194 230 170 240 160 226C154 216 166 208 172 216"/><path d="M120 190V296M104 240C112 248 128 248 136 240M110 278C116 284 124 284 130 278"/><circle cx="120" cy="304" r="6"/><path d="M66 100C48 96 36 106 40 120C44 130 56 128 56 120M174 100C192 96 204 106 200 120C196 130 184 128 184 120"/>' },
    nouveau: { position: 'left bottom', size: '200px 300px', opacity: .13, paths: '<path d="M120 352C116 300 130 250 120 200C112 160 92 140 70 130M120 200C128 160 150 142 172 136"/><path d="M70 130C60 110 70 90 88 92C98 94 100 108 90 112M172 136C184 118 176 98 158 98C148 98 144 112 154 116"/><path d="M120 200C108 170 112 140 120 120C128 140 132 170 120 200Z"/><path d="M112 300C90 290 74 270 72 250M128 300C150 290 166 270 168 250"/><path d="M72 250C66 240 72 232 80 236M168 250C174 240 168 232 160 236"/>' },
    wave: { position: 'right bottom', size: '200px 300px', opacity: .1, paths: seigaiha() },
    celestial: { position: 'center', size: '220px 330px', opacity: .12, paths: '<circle cx="120" cy="180" r="92"/><circle cx="120" cy="180" r="62" stroke-dasharray="2 6"/><path d="M28 180H212M120 88V272"/><path d="M66 118L102 148L150 134L178 170L160 224L118 236" stroke-dasharray="1 0"/><circle cx="66" cy="118" r="3"/><circle cx="102" cy="148" r="2"/><circle cx="150" cy="134" r="4"/><circle cx="178" cy="170" r="2.5"/><circle cx="160" cy="224" r="3"/><circle cx="118" cy="236" r="2"/><path d="M196 92A20 20 0 1 0 196 132A15 15 0 1 1 196 92Z"/>' },
    fret: { position: 'right bottom', size: '180px 270px', opacity: .11, paths: '<path d="M40 320V200H180V320H80V240H140V280H104"/><path d="M24 336H196V184H24Z"/>' },
    cloud: { position: 'center bottom', size: '200px 300px', opacity: .11, paths: '<path d="M36 280C28 248 56 226 84 240C96 206 144 206 156 240C184 226 212 248 204 280Z"/><path d="M62 296C80 282 104 282 120 296C136 282 160 282 178 296"/>' },
    icecrack: { position: 'left bottom', size: '200px 300px', opacity: .1, paths: '<path d="M20 340L72 260L148 290L210 210M72 260L44 190L124 166L148 290M124 166L196 140M72 260L128 340"/>' },
    vine: { position: 'left bottom', size: '200px 300px', opacity: .13, paths: '<path d="M188 352C140 310 110 260 120 200C130 150 90 120 52 108"/><path d="M120 200C86 196 66 176 74 156C96 158 114 176 120 200ZM136 270C166 254 184 224 174 204C152 214 138 242 136 270Z"/><circle cx="72" cy="134" r="4"/><circle cx="164" cy="240" r="4"/>' },
    pixel: { position: 'right bottom', size: '180px 270px', opacity: .1, paths: '<path d="M40 320H180V200H140V240H100V280H40Z"/><rect x="148" y="160" width="24" height="24"/><rect x="180" y="128" width="16" height="16"/><rect x="116" y="192" width="16" height="16"/>' },
    origami: { position: 'left bottom', size: '210px 315px', opacity: .11, paths: '<path d="M24 332V168H188V332Z"/><path d="M24 222H188M24 278H188M78 168V332M134 168V332" stroke-opacity="0.55"/><path d="M56 246L98 232L86 184L118 224L154 176L136 232L182 214L170 232L134 252L108 272L86 254Z"/><path d="M98 232L108 272L136 232"/><rect x="150" y="294" width="22" height="22"/><rect x="155" y="299" width="12" height="12"/>' },
  }
  const art = frame === 'none' || frame === 'custom' ? null : placements[frame]
  if (!art) return null
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 360"><g fill="none" stroke="white" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${art.paths || MARKS[family]}</g></svg>`
  return { ...art, image: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }
}

/** Full component composition without changing native application structure. */
export function buildCompositionCss(requested: unknown, presentation: Presentation, parts: PresentationParts, root = 'html[data-skin]'): string {
  const profile = parseUiProfile(requested)
  if (!profile) return ''
  const p = parsePresentation(presentation)
  const family = FAMILIES[profile]
  const strength = p.ornamentStrength
  const decorated = p.frame !== 'none' && strength > 0
  const rules: string[] = []
  const part = (selector: string): string => `${root} :is(${selector})${SAFE}`
  const prose = (selector: string): string => `${root} :is(${parts.reading ?? parts.message}) :is(${selector})${SAFE}`
  const add = (selector: string, declarations: string): void => { rules.push(`${selector} {\n${declarations}\n}`) }
  const sidebar = part(parts.sidebar)
  const project = part(parts.project)
  const nav = part(parts.nav)
  const header = part(parts.header)
  const composer = part(parts.composer)
  const starter = part(parts.starter)
  // The preview's code adapter includes inline <code>; give only block code
  // surfaces a frame. Typography of code text remains presentation.ts's job.
  const code = `${part(parts.code)}:not(code)`
  const h2 = prose('h2')
  const h3 = prose('h3')
  const quote = prose('blockquote')
  const active = `${nav}:is([aria-selected="true"], [aria-current="page"], [data-state="active"], .sidebar-session-row--active, .active)`
  const faint = mix('--cc-ac', 5 + strength * 7)
  const line = mix('--cc-ac', 18 + strength * 24)

  // Readable hierarchy survives both ornament-off switches. No font changes
  // on the conversation container, so nested approval UI never inherits them.
  add(h2, `  font-size: 1.25em;\n  line-height: 1.4;\n  font-weight: ${family === 'expressive' ? 750 : 650};\n  letter-spacing: ${family === 'classic' ? '.035em' : family === 'digital' ? '.025em' : '-.015em'};\n  text-wrap: balance;\n  margin-block: 1.6em .65em;`)
  add(h3, '  font-size: 1.08em;\n  line-height: 1.45;\n  font-weight: 650;\n  margin-block: 1.4em .55em;')
  add(prose('p, li'), '  text-wrap: pretty;')
  add(prose('li') + '::marker', '  color: var(--cc-ac-ink);\n  font-variant-numeric: tabular-nums;')
  add(quote, '  margin-inline: 0;\n  padding-inline: 1em;\n  border-inline-start: 2px solid var(--cc-ac-border);\n  color: var(--cc-t2);')
  add(prose('th'), '  font-weight: 650;\n  text-align: start;\n  border-bottom: 1px solid var(--cc-bd2);')

  // Structural distinctions are useful even with ornamental imagery disabled.
  if (family === 'minimal') {
    add(project, `  font-weight: 600;\n  letter-spacing: ${profile === 'line' ? '.04em' : '-.01em'};\n  border-radius: 0;\n  background-color: transparent;\n  box-shadow: none;`)
    add(active, '  box-shadow: inset 2px 0 0 var(--cc-ac);\n  font-weight: 600;\n  border-radius: 3px;')
    add(header, '  box-shadow: none;\n  border-bottom: 1px solid var(--cc-bd);')
    add(code, '  border-radius: 4px;\n  border: 1px solid var(--cc-bd);')
    add(quote, '  background-color: transparent;\n  font-style: normal;')
  } else if (family === 'modern') {
    add(project, '  font-weight: 650;\n  letter-spacing: -.02em;\n  border: 1px solid var(--cc-bd);\n  border-radius: 9px;')
    add(active, `  box-shadow: inset 0 1px 0 ${mix('--cc-t1', 7)}, inset 2px 0 0 var(--cc-ac);\n  border-radius: ${profile === 'soft' ? '12px' : '7px'};\n  font-weight: 600;`)
    add(header, `  border-bottom: 1px solid var(--cc-bd);\n  background-image: linear-gradient(115deg, ${mix('--cc-bg', 24)}, transparent 60%);`)
    add(quote, `  background-color: ${mix('--cc-s1', 45)};\n  border-radius: ${profile === 'soft' ? '0 12px 12px 0' : '0 5px 5px 0'};`)
    add(code, `  border: 1px solid var(--cc-bd);\n  border-radius: ${profile === 'soft' ? '12px' : '7px'};`)
  } else if (family === 'classic') {
    add(project, '  font-weight: 650;\n  letter-spacing: .055em;\n  border-radius: 2px;')
    add(header, '  letter-spacing: .025em;\n  border-bottom: 3px double var(--cc-bd2);')
    add(quote, '  font-style: italic;\n  border-inline-start: 3px double var(--cc-ac-border);\n  background-color: transparent;')
    add(code, '  border-radius: 2px;\n  border-block: 1px solid var(--cc-bd2);')
    add(active, '  border-radius: 2px;\n  box-shadow: inset 3px 0 0 var(--cc-ac);\n  font-weight: 600;')
  } else if (family === 'organic') {
    add(project, '  letter-spacing: .02em;\n  font-weight: 650;\n  border-radius: 4px 15px 4px 15px;')
    add(quote, `  border-radius: 0 18px 5px 0;\n  background-color: ${mix('--cc-s1', 40)};\n  font-style: normal;`)
    add(active, `  border-radius: ${profile === 'textile' ? '5px' : '4px 16px 4px 12px'};\n  box-shadow: inset 2px 0 0 var(--cc-ac);\n  font-weight: 600;`)
    add(code, '  border: 1px solid var(--cc-bd);\n  border-radius: 8px 8px 3px 3px;')
  } else if (family === 'expressive') {
    add(project, '  font-weight: 750;\n  letter-spacing: -.015em;')
    add(active, '  font-weight: 700;\n  box-shadow: inset 3px 0 0 var(--cc-ac);\n  border-radius: 4px;')
    add(quote, '  border-inline-start: 4px solid var(--cc-ac-border);\n  font-style: normal;')
    add(code, `  border: 1px solid var(--cc-bd2);\n  border-radius: ${profile === 'pop' ? '2px' : '10px 10px 2px 2px'};`)
  } else {
    add(project, '  letter-spacing: .075em;\n  font-variant-numeric: tabular-nums;\n  font-weight: 600;\n  border-radius: 2px;')
    add(header, '  font-variant-numeric: tabular-nums;\n  border-bottom: 1px solid var(--cc-bd2);')
    add(quote, '  border-radius: 0;\n  border-inline-start: 2px solid var(--cc-ac);\n  font-style: normal;')
    add(code, '  border-radius: 2px;\n  border: 1px solid var(--cc-bd2);\n  font-variant-numeric: tabular-nums;')
    add(active, '  border-radius: 0;\n  font-weight: 650;\n  box-shadow: inset 3px 0 0 var(--cc-ac), inset 0 -1px 0 var(--cc-ac-border);')
  }

  if (!decorated) return rules.join('\n\n')

  // Empty pseudo-element: no new focus target, accessible content or hit area.
  // Fixed-in-component, not fixed-in-viewport: native sidebar scrolling stays
  // owned by cc-haha. All ink is a translucent accent over existing surfaces.
  const mark = watermark(profile, family, p.frame)
  if (mark) {
    add(sidebar, '  position: relative;')
    add(sidebar + '::before', `  content: "";\n  position: absolute;\n  inset: 0;\n  pointer-events: none;\n  background-color: var(--cc-ac);\n  opacity: ${n(mark.opacity * strength)};\n  -webkit-mask-image: ${mark.image};\n  mask-image: ${mark.image};\n  -webkit-mask-position: ${mark.position};\n  mask-position: ${mark.position};\n  -webkit-mask-size: ${mark.size};\n  mask-size: ${mark.size};\n  -webkit-mask-repeat: no-repeat;\n  mask-repeat: no-repeat;`)
  }

  if (profile === 'quiet' || profile === 'line') {
    add(project, `  border-block: 1px solid ${line};\n  background-image: linear-gradient(90deg, ${faint}, transparent 70%);`)
    add(h2, `  border-bottom: 1px solid ${line};\n  padding-bottom: .45em;`)
    add(starter, '  border-radius: 3px;\n  border-bottom: 2px solid var(--cc-ac-border);')
  } else if (profile === 'glass' || profile === 'soft') {
    add(project, `  background-image: linear-gradient(120deg, ${faint}, transparent 70%);\n  box-shadow: inset 0 1px 0 ${mix('--cc-t1', 10 * strength)}, inset 0 -1px 0 ${line};`)
    add(h2, `  border-inline-start: 2px solid ${line};\n  padding-inline-start: .65em;`)
    add(starter, `  background-image: radial-gradient(ellipse at 0 0, ${faint}, transparent 75%);`)
  } else if (profile === 'paper') {
    add(project, `  border-block: 3px double ${line};\n  background-image: linear-gradient(90deg, ${faint}, transparent);`)
    add(h2, `  border-block: 1px solid ${line};\n  padding-block: .4em;`)
    add(h3, '  font-variant: small-caps;\n  letter-spacing: .06em;')
    add(code, '  border-bottom: 3px double var(--cc-bd2);')
    add(starter, '  border-radius: 0;\n  border-block: 1px solid var(--cc-bd2);')
    add(composer, `  border-top: 1px solid ${line};\n  border-bottom: 3px double ${line};\n  background-position: left top;`)
  } else if (profile === 'retro') {
    // Inset cartouche and a pair of rails echo the sidebar engraving without
    // clipping labels/icons or using fake ornamental characters as content.
    add(project, `  border: 1px solid ${line};\n  background-image: linear-gradient(110deg, ${faint}, transparent 50%, ${mix('--cc-ac', 5 * strength)});\n  box-shadow: inset 0 0 0 3px var(--cc-s0), inset 0 0 0 4px ${line};`)
    add(h2, `  border-bottom: 3px double ${line};\n  padding-bottom: .5em;\n  color: var(--cc-ac-ink);`)
    add(quote, `  border-block: 1px solid ${line};\n  padding-block: .6em;`)
    add(code, `  border-inline: 1px solid ${line};\n  box-shadow: inset 0 0 0 3px ${mix('--cc-bg', 55)}, inset 0 0 0 4px ${mix('--cc-ac', 14 * strength)};`)
    add(starter, `  border: 1px solid ${line};\n  border-radius: 2px 10px 2px 10px;\n  box-shadow: inset 0 0 0 3px ${mix('--cc-bg', 65)};`)
    add(composer, `  border: 1px solid ${line};\n  outline: 1px solid ${mix('--cc-ac', 13 * strength)};\n  outline-offset: 3px;`)
    if (p.frame === 'deco') {
      add(project, `  border: 0;\n  border-block: 1px solid ${line};\n  border-radius: 0;\n  background-image: linear-gradient(90deg, ${faint}, transparent 75%);\n  box-shadow: none;\n  letter-spacing: .06em;`)
      add(composer, `  outline: none;\n  border-radius: 6px;\n  border-top: 1px solid ${line};\n  box-shadow: inset 0 2px 0 ${mix('--cc-t1', 5 * strength)};`)
      add(starter, '  border-radius: 3px;\n  box-shadow: none;')
    }
  } else if (profile === 'natural') {
    add(project, `  border-inline-start: 3px solid ${line};\n  background-image: radial-gradient(ellipse at 0 100%, ${faint}, transparent 80%);`)
    add(h2, `  border-bottom: 1px solid ${line};\n  padding-bottom: .45em;\n  color: var(--cc-ac-ink);`)
    add(starter, `  border-radius: 4px 18px 4px 14px;\n  border-bottom: 2px solid ${line};`)
    add(quote, `  background-image: radial-gradient(ellipse at 0 50%, ${faint}, transparent 85%);`)
  } else if (profile === 'textile') {
    add(project, `  border: 1px dashed ${line};\n  border-radius: 5px;\n  background-image: linear-gradient(90deg, ${faint}, transparent);`)
    add(h2, `  border-bottom: 1px dashed ${line};\n  padding-bottom: .5em;`)
    add(starter, `  border: 1px dashed ${line};\n  border-radius: 5px;`)
    add(quote, `  border-inline-start: 2px dashed ${line};`)
    add(code, `  border-block: 1px dashed ${line};`)
  } else if (profile === 'vivid') {
    add(project, `  border-inline-start: 4px solid var(--cc-ac);\n  background-image: linear-gradient(110deg, ${faint}, transparent 80%);\n  border-radius: 2px 14px 2px 2px;`)
    add(h2, `  border-inline-start: 4px solid var(--cc-ac);\n  padding-inline-start: .65em;\n  background-image: linear-gradient(90deg, ${faint}, transparent 75%);`)
    add(starter, `  border-inline-start: 3px solid ${line};\n  border-radius: 3px 14px 3px 3px;`)
    add(quote, `  background-image: linear-gradient(90deg, ${faint}, transparent);`)
  } else if (profile === 'pop') {
    add(project, `  border: 2px solid ${line};\n  border-radius: 0;\n  box-shadow: 3px 3px 0 ${faint};`)
    add(h2, `  border-inline-start: 6px solid var(--cc-ac);\n  padding-inline-start: .6em;\n  text-decoration: underline;\n  text-decoration-color: ${line};\n  text-decoration-thickness: 3px;\n  text-underline-offset: .22em;`)
    add(starter, `  border: 2px solid ${line};\n  border-radius: 2px;\n  box-shadow: 3px 3px 0 ${faint};`)
    add(quote, `  border: 2px solid ${line};\n  box-shadow: 3px 3px 0 ${faint};\n  padding-block: .5em;`)
  } else {
    const glow = profile === 'neon'
    add(project, `  border: 1px solid ${line};\n  border-inline-start: 4px solid var(--cc-ac);\n  background-image: linear-gradient(90deg, ${faint}, transparent 65%);`)
    add(h2, `  border-bottom: 1px solid ${line};\n  border-inline-start: 3px solid var(--cc-ac);\n  padding: .2em .65em .45em;\n  color: var(--cc-ac-ink);`)
    add(h3, '  letter-spacing: .06em;\n  font-variant-numeric: tabular-nums;')
    add(code, `  border-inline-start: 3px solid ${line};\n  border-top: 1px solid ${line};`)
    add(starter, `  border-radius: 2px;\n  border-inline-start: 3px solid ${line};\n  background-image: linear-gradient(135deg, ${faint}, transparent 65%);`)
    if (glow) add(header, `  box-shadow: inset 0 -1px 0 ${line}, inset 0 -8px 20px ${mix('--cc-ac', 4 * strength)};`)
  }
  return rules.join('\n\n')
}
