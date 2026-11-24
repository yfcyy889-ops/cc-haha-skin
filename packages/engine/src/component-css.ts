/**
 * A deliberately small CSS language, not a sanitizer for general CSS.
 *
 * Syntax: `composer { border: 1px solid var(--cc-ac); }`, optionally prefixed
 * with `light ` or `dark `, and optionally followed by :hover/:focus-within.
 * Comments, escapes, quoted values, at-rules and real selectors are rejected.
 * An invalid declaration rejects the entire source; nothing is partly applied.
 *
 * Decorations: borders (0–4px), radii (0–32px), up to two small box shadows.
 * Surface colours: only bg/s0/s1/s2/ac-soft palette variables, never text or
 * arbitrary colours. Foreground colour, outlines and layout are not exposed.
 * Type: 13–20px (code 11–18px), line-height 1.4–2, weights 400/500/600/700,
 * normal/italic, four generic font families, small nonnegative letter spacing,
 * and normal/tabular numerals. Shadow alpha is limited to 0.25.
 */
export const COMPONENT_PARTS = ['sidebar', 'header', 'composer', 'message', 'code', 'starter', 'project', 'nav', 'button', 'popover', 'tab', 'scrollbar'] as const
export type ComponentPart = typeof COMPONENT_PARTS[number]
export type ComponentCssRule = {
  part: ComponentPart
  variant: 'light' | 'dark' | null
  state: '' | ':hover' | ':focus-within'
  declarations: { property: string; value: string }[]
}

type ParseResult = { ok: true; rules: ComponentCssRule[] } | { ok: false; reason: string }
const MAX_SOURCE = 8192
const MAX_RULES = 32
const MAX_DECLARATIONS = 16
const MAX_TOTAL_DECLARATIONS = 128
const NUMBER = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$|^\.\d{1,2}$/
const BORDER_STYLE = /^(?:solid|dashed|dotted|double)$/
const SURFACE = /^var\(--cc-(?:bg|s0|s1|s2|ac-soft)\)$/
const BORDER_COLOR = /^(?:#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?|transparent|currentcolor|var\(--cc-(?:bg|s0|s1|s2|bd|bd2|bd-strong|ac|ac2|ac-soft|ac-border|ac-ink|t1|t2|t3)\))$/

function within(value: string, min: number, max: number): boolean {
  return NUMBER.test(value) && Number(value) >= min && Number(value) <= max
}

/** Unitless zero or a bounded px length; no signs except small shadow offsets. */
function pixels(value: string, min: number, max: number): boolean {
  if (value === '0') return min <= 0 && max >= 0
  if (!value.endsWith('px')) return false
  const number = value.slice(0, -2)
  if (number.startsWith('-')) return min < 0 && within(number.slice(1), 0, -min)
  return within(number, Math.max(min, 0), max)
}

function list(value: string, accepts: (item: string) => boolean, max = 4): boolean {
  const items = value.split(' ')
  return items.length <= max && items.every(accepts)
}

function shadowColour(value: string): boolean {
  if (/^var\(--cc-(?:bd|bd2|bd-strong|ac-border|ac-soft)\)$/.test(value)) return true
  const rgba = /^rgba\(var\(--cc-(?:bg|t1|ac)-rgb\), ?([^ ]+)\)$/.exec(value)
  return !!rgba && within(rgba[1], 0, 0.25)
}

function shadow(value: string): boolean {
  if (value === 'none') return true
  // Split commas only outside the two explicitly supported colour functions.
  const shadows: string[] = []
  let depth = 0, start = 0
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (char === '(') depth++
    if (char === ')') depth--
    if (depth < 0 || depth > 2) return false
    if (char === ',' && depth === 0) {
      shadows.push(value.slice(start, i).trim())
      start = i + 1
    }
  }
  if (depth !== 0) return false
  shadows.push(value.slice(start).trim())
  return shadows.length <= 2 && shadows.every(item => {
    const match = /^(?:inset )?(.+?) ((?:var|rgba)\(.+\))$/.exec(item)
    if (!match || !shadowColour(match[2])) return false
    const lengths = match[1].split(' ')
    return (lengths.length === 3 || lengths.length === 4)
      && pixels(lengths[0], -8, 8) && pixels(lengths[1], -8, 8)
      && pixels(lengths[2], 0, 24) && (lengths.length === 3 || pixels(lengths[3], 0, 4))
  })
}

function validDeclaration(part: ComponentPart, property: string, value: string): boolean {
  if (/^border(?:-(?:top|right|bottom|left))?$/.test(property)) {
    if (value === '0' || value === 'none') return true
    const tokens = value.split(' ')
    return tokens.length === 3 && pixels(tokens[0], 0, 4) && BORDER_STYLE.test(tokens[1]) && BORDER_COLOR.test(tokens[2])
  }
  const border = /^border(?:-(?:top|right|bottom|left))?-(width|style|color)$/.exec(property)
  if (border) {
    const max = property === `border-${border[1]}` ? 4 : 1
    if (border[1] === 'width') return list(value, item => pixels(item, 0, 4), max)
    if (border[1] === 'style') return list(value, item => BORDER_STYLE.test(item), max)
    return list(value, item => BORDER_COLOR.test(item), max)
  }
  if (property === 'border-radius') return list(value, item => pixels(item, 0, 32))
  if (/^border-(?:top|bottom)-(?:left|right)-radius$/.test(property)) return pixels(value, 0, 32)
  switch (property) {
    case 'background': case 'background-color': return SURFACE.test(value)
    case 'box-shadow': return shadow(value)
    case 'font-size': return part === 'code' ? pixels(value, 11, 18) : pixels(value, 13, 20)
    case 'line-height': return within(value, 1.4, 2)
    case 'font-weight': return /^(?:400|500|600|700)$/.test(value)
    case 'font-family': return /^(?:system-ui|serif|sans-serif|monospace)$/.test(value)
    case 'font-style': return value === 'normal' || value === 'italic'
    case 'font-variant-numeric': return value === 'normal' || value === 'tabular-nums'
    case 'letter-spacing': return pixels(value, 0, 1) || (value.endsWith('em') && within(value.slice(0, -2), 0, 0.08))
    default: return false
  }
}

/** Check the full source before an importer or personal-settings save accepts it. */
export function parseComponentCss(raw: unknown): ParseResult {
  if (typeof raw !== 'string') return { ok: false, reason: '部件 CSS 必须为文本 / Component CSS must be text.' }
  if (raw.length > MAX_SOURCE) return { ok: false, reason: '部件 CSS 最多 8192 字符 / Component CSS is limited to 8192 characters.' }
  // Restrict tokenization before parsing: CSS comments, escapes, HTML, Unicode
  // lookalikes and CSS-only whitespace cannot change the browser's interpretation.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\uffff\\/@<>"'!]/.test(raw)) {
    return { ok: false, reason: '部件 CSS 含禁用字符、转义或注释 / Forbidden characters, escapes or comments in component CSS.' }
  }
  const source = raw.trim()
  const rules: ComponentCssRule[] = []
  const pattern = /[ \t\r\n]*(?:(light|dark)[ \t\r\n]+)?(sidebar|header|composer|message|code|starter|project|nav|button|popover|tab|scrollbar)(:(?:hover|focus-within))?[ \t\r\n]*\{([^{}]*)\}/y
  let cursor = 0, total = 0
  while (cursor < source.length) {
    if (rules.length >= MAX_RULES) return { ok: false, reason: '部件 CSS 最多 32 条规则 / Component CSS is limited to 32 rules.' }
    pattern.lastIndex = cursor
    const match = pattern.exec(source)
    if (!match) return { ok: false, reason: '只允许部件名、明暗限定与受支持状态 / Use only named parts, light/dark qualifiers and supported states.' }
    const body = match[4].trim().replace(/;$/, '')
    const items = body.split(';')
    if (items.length > MAX_DECLARATIONS || total + items.length > MAX_TOTAL_DECLARATIONS) {
      return { ok: false, reason: '每规则最多 16 条声明，合计最多 128 条 / At most 16 declarations per rule and 128 in total.' }
    }
    const part = match[2] as ComponentPart
    const declarations: ComponentCssRule['declarations'] = []
    const used = new Set<string>()
    for (const item of items) {
      const declaration = /^([a-z][a-z-]*)[ \t\r\n]*:[ \t\r\n]*(.+)$/.exec(item.trim().replace(/[ \t\r\n]+/g, ' '))
      if (!declaration) return { ok: false, reason: 'CSS 声明格式无效或为空 / Invalid or empty CSS declaration.' }
      const [, property, value] = declaration
      if (used.has(property) || !validDeclaration(part, property, value)) {
        return { ok: false, reason: `CSS 属性或值不受支持，或属性重复：${property} / Unsupported property/value or duplicate property: ${property}.` }
      }
      used.add(property)
      declarations.push({ property, value })
    }
    rules.push({ part, variant: (match[1] as 'light' | 'dark' | undefined) ?? null,
      state: (match[3] as ComponentCssRule['state'] | undefined) ?? '', declarations })
    total += declarations.length
    cursor = pattern.lastIndex
  }
  return { ok: true, rules }
}

/** Keep even accidental adapter punctuation from escaping the generated :is(). */
function adapterSelector(raw: string): string | null {
  if (raw.length > 2048 || !/^[a-zA-Z0-9 \t\r\n_.*#:\[\]()=~|^$+>,"'/-]+$/.test(raw)) return null
  const value = raw.trim().replace(/[ \t\r\n]+/g, ' ')
  if (!value) return null
  const brackets: string[] = []
  let quote: '"' | "'" | null = null
  for (const char of value) {
    if (quote) {
      if (char === quote) quote = null
    } else if (char === '/') {
      return null
    } else if (char === '"' || char === "'") {
      if (brackets.at(-1) !== '[') return null
      quote = char
    } else if (char === '(' || char === '[') {
      brackets.push(char)
    } else if (char === ')' || char === ']') {
      if (brackets.pop() !== (char === ')' ? '(' : '[')) return null
    }
  }
  return !quote && brackets.length === 0 ? value : null
}

/**
 * Adapter selectors are application code, never author input. :is() keeps their
 * comma-separated branches scoped together. The root must remain the skinned
 * HTML element; variant selectors use the engine's existing ground attribute.
 * Missing adapter parts produce no rule. Any invalid source/boundary emits none.
 */
export function compileComponentCss(source: unknown, selectors: Partial<Record<ComponentPart, string>>, root = 'html[data-skin]'): string {
  const parsed = parseComponentCss(source)
  if (!parsed.ok || typeof root !== 'string' || !/^(?:html|:root)\[data-skin\](?:\[data-skin-[a-z][a-z0-9-]*(?:="[-a-z0-9]+")?\])*$/.test(root)
    || !selectors || typeof selectors !== 'object' || Array.isArray(selectors)) return ''
  const output: string[] = []
  for (const rule of parsed.rules) {
    const raw = selectors[rule.part]
    if (raw === undefined) continue
    if (typeof raw !== 'string') return ''
    const selector = adapterSelector(raw)
    if (!selector) return ''
    const ground = rule.variant ? `[data-skin-ground="${rule.variant}"]` : ''
    const declarations = rule.declarations.map(({ property, value }) => `${property}: ${value} !important;`).join(' ')
    if (rule.part === 'scrollbar') {
      const target = rule.state === ':focus-within'
        ? `${root}${ground} :is(${selector}):focus-within::-webkit-scrollbar-thumb`
        : `${root}${ground} :is(${selector})::-webkit-scrollbar-thumb${rule.state}`
      output.push(`${target} { ${declarations} }`)
      continue
    }
    const target = `${root}${ground} :is(${selector})${rule.state}`
    const codeVariables = rule.part === 'code' ? rule.declarations.flatMap(({ property, value }) =>
      property === 'font-size' ? [`--code-viewer-font-size: ${value};`] : property === 'font-family' ? [`--font-mono: ${value};`] : []).join(' ') : ''
    output.push(`${target} { ${codeVariables ? codeVariables + ' ' : ''}${declarations} }`)
    if (rule.part === 'code') {
      const type = rule.declarations.filter(({ property }) => /^(?:font-|line-height|letter-spacing)/.test(property))
      if (type.length) output.push(`${target} > code { ${type.map(({ property, value }) => `${property}: ${value} !important;`).join(' ')} }`)
    }
    // A decorative shadow must never erase the native keyboard focus indicator.
    if (rule.declarations.some(({ property }) => property === 'box-shadow')) output.push(`${target}:focus-visible { outline: 2px solid var(--cc-ac) !important; outline-offset: 2px !important; }`)
  }
  return output.join('\n')
}
