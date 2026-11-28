import type { SkinTheme, SkinRegions } from './skin.ts'
import type { SkinStyle } from './style.ts'

/** Interface recipes are independent of the wallpaper/palette; no CSS in packs. */
export const UI_PROFILES = ['quiet', 'line', 'glass', 'soft', 'paper', 'retro', 'natural', 'textile', 'vivid', 'pop', 'terminal', 'neon'] as const
export type UiProfile = typeof UI_PROFILES[number]
/** Category → design language. A theme is a separate work with one primary language. */
export const UI_PROFILE_GROUPS = [
  { id: 'minimal', name: '极简主义', en: 'Minimalism', profiles: [{ id: 'quiet', name: '纯粹极简', en: 'Essential', note: '实色阅读 · 无动态', enNote: 'Solid reading · no motion' }, { id: 'line', name: '线性设计', en: 'Linear', note: '细线轮廓 · 轻量层次', enNote: 'Fine outlines · light layers' }] },
  { id: 'modern', name: '现代设计', en: 'Contemporary', profiles: [{ id: 'glass', name: '玻璃质感', en: 'Frosted glass', note: '磨砂材质 · 细边光', enNote: 'Frosted surfaces · highlights' }, { id: 'soft', name: '柔和界面', en: 'Soft surfaces', note: '柔和圆角 · 低对比阴影', enNote: 'Soft corners · subtle shadows' }] },
  { id: 'classic', name: '复古经典', en: 'Classic & retro', profiles: [{ id: 'paper', name: '纸张印刷', en: 'Paper & print', note: '纸面层次 · 印刷细线', enNote: 'Paper layers · print rules' }, { id: 'retro', name: '经典装饰', en: 'Classic ornament', note: '双线边缘 · 克制装饰', enNote: 'Double rules · restrained detail' }] },
  { id: 'organic', name: '自然有机', en: 'Organic design', profiles: [{ id: 'natural', name: '自然留白', en: 'Natural', note: '舒展曲线 · 安静层次', enNote: 'Relaxed curves · quiet layers' }, { id: 'textile', name: '织物肌理', en: 'Textile', note: '细微纹理 · 柔软边界', enNote: 'Subtle texture · soft edges' }] },
  { id: 'expressive', name: '艺术表现', en: 'Expressive design', profiles: [{ id: 'vivid', name: '叙事插画', en: 'Illustrative', note: '鲜明画面 · 首页动态', enNote: 'Expressive scenes · home motion' }, { id: 'pop', name: '波普图形', en: 'Pop graphics', note: '鲜明轮廓 · 错位投影', enNote: 'Bold outlines · offset shadows' }] },
  { id: 'digital', name: '未来科技', en: 'Digital futures', profiles: [{ id: 'terminal', name: '终端界面', en: 'Terminal', note: '方角网格 · 工具细节', enNote: 'Square geometry · tool details' }, { id: 'neon', name: '霓虹界面', en: 'Neon', note: '强调色轮廓 · 局部辉光', enNote: 'Accent contours · local glow' }] },
] as const
export function profileGroup(profile: unknown) { return UI_PROFILE_GROUPS.find(group => group.profiles.some(item => item.id === profile)) ?? null }
export function parseUiProfile(value: unknown): UiProfile | null {
  return (UI_PROFILES as readonly unknown[]).includes(value) ? value as UiProfile : null
}
const RECIPES: Record<UiProfile, Pick<SkinStyle, 'bubble' | 'glow' | 'radius'>> = {
  glass: { bubble: 'glass', glow: 0.28, radius: 1.15 },
  vivid: { bubble: 'tint', glow: 0.65, radius: 1.3 },
  quiet: { bubble: 'outline', glow: 0, radius: 0.85 },
  paper: { bubble: 'tint', glow: 0, radius: 0.65 },
  terminal: { bubble: 'outline', glow: 0, radius: 0.4 },
  neon: { bubble: 'outline', glow: 0.85, radius: 1.05 },
  line: { bubble: 'outline', glow: 0, radius: 0.75 },
  soft: { bubble: 'tint', glow: 0.12, radius: 1.5 },
  retro: { bubble: 'outline', glow: 0, radius: 0.65 },
  natural: { bubble: 'tint', glow: 0.12, radius: 1.45 },
  textile: { bubble: 'glass', glow: 0, radius: 1.2 },
  pop: { bubble: 'tint', glow: 0.15, radius: 0.75 },
}

export function resolveProfileStyle(style: SkinStyle): SkinStyle {
  const profile = parseUiProfile(style.profile)
  if (!profile) return style
  const c = style.customize || {}
  return { ...style, ...RECIPES[profile], ...(c.bubble ? { bubble: style.bubble } : {}), ...(c.glow ? { glow: style.glow } : {}), ...(c.radius ? { radius: style.radius } : {}) }
}

/** Idempotent and immutable. Text surfaces can only become more opaque. */
export function applyUiProfile(theme: SkinTheme, requested: UiProfile | null = theme.style.profile ?? null): SkinTheme {
  const profile = parseUiProfile(requested)
  if (!profile) return theme
  const custom = profile === theme.style.profile ? theme.style.customize || {} : {}
  const still = ['quiet', 'line', 'terminal'].includes(profile)
  const flat = still || profile === 'paper' || profile === 'retro'
  const floor = custom.surface ? 0 : profile === 'quiet' ? 0.96 : profile === 'paper' ? 0.92 : profile === 'terminal' ? 0.94 : 0
  const regions = (r: SkinRegions): SkinRegions => floor ? { ...r, home: Math.max(r.home, floor), amb: Math.max(r.amb, floor), side: Math.max(r.side, floor), col: Math.max(r.col, floor), comp: Math.max(r.comp, floor) } : { ...r }
  const particles = theme.effects.particles
  const second = theme.effects.second
  const cap = (p: NonNullable<typeof particles>) => ({ ...p, density: Math.min(p.density, profile === 'glass' ? 0.24 : 0.6), where: 'home' as const })
  return {
    ...theme,
    style: resolveProfileStyle({ ...theme.style, profile, customize: custom }),
    look: theme.look ? { ...theme.look, glass: custom.surface ? theme.look.glass : flat ? 0 : Math.max(theme.look.glass, profile === 'glass' ? 20 : 16),
      regions: { light: regions(theme.look.regions.light), dark: regions(theme.look.regions.dark) } } : null,
    effects: custom.effects ? theme.effects : still ? { particles: null, motion: null } : {
      particles: particles ? cap(particles) : profile === 'vivid' || profile === 'neon' ? { kind: profile === 'neon' ? 'stars' : 'sparkles', density: 0.32, speed: 0.22, size: 0.3, opacity: 0.65, color: null, where: 'home' } : null,
      ...(particles && second ? { second: cap(second) } : {}),
      ...(theme.effects.wind ? { wind: theme.effects.wind } : {}),
      motion: theme.look ? theme.effects.motion : null,
    },
    stickers: custom.stickers ? theme.stickers : still ? [] : theme.stickers,
  }
}

/** Decorative treatment only on ordinary surfaces, never risk/approval dialogs. */
export function profileCss(profile: UiProfile | undefined, root: string, targets: { composer: string; homeComposer: string; userBubble: string; sidebar?: string; tabBar?: string; starters?: string }): string {
  const valid = parseUiProfile(profile)
  if (!valid) return ''
  profile = valid
  const comp = `${root} :is(${targets.composer}, ${targets.homeComposer})`
  const bubble = `${root} ${targets.userBubble}`
  const side = targets.sidebar ? `${root} ${targets.sidebar}` : null
  const starters = targets.starters ? `${root} ${targets.starters}` : null
  const lines = [`${root} { --skin-profile: ${profile}; }`, `${comp} { transition: border-color .18s ease, box-shadow .18s ease; }`]
  if (['glass', 'soft', 'vivid', 'natural', 'textile', 'pop', 'neon'].includes(profile)) {
    const neon = profile === 'neon'
    lines.push(`${comp} { border: 1px solid rgba(var(--cc-ac-rgb), ${neon ? '.55' : '.24'}); box-shadow: inset 0 1px 0 rgba(var(--cc-t1-rgb), .08), 0 12px 32px rgba(var(--cc-t1-rgb), .09)${neon ? ', 0 0 24px rgba(var(--cc-ac-rgb), .18)' : ''}; }`)
    if (side) lines.push(`${side} { border-right: 1px solid rgba(var(--cc-ac-rgb), .18); box-shadow: inset -1px 0 0 rgba(var(--cc-t1-rgb), .03); }`)
    if (starters) lines.push(`${starters} { border: 1px solid rgba(var(--cc-ac-rgb), .22); box-shadow: inset 0 1px 0 rgba(var(--cc-t1-rgb), .06); }`)
    if (neon) lines.push(`${bubble} { border-left: 2px solid var(--cc-ac); box-shadow: 0 0 18px rgba(var(--cc-ac-rgb), .1); }`)
    if (profile === 'vivid') lines.push(`${comp} { border-left: 4px solid var(--cc-ac); }`)
    if (profile === 'soft') lines.push(`${comp} { border-color: transparent; box-shadow: 5px 8px 20px rgba(var(--cc-t1-rgb), .1), inset 0 1px 0 rgba(var(--cc-bg-rgb), .6); }`)
    if (profile === 'natural') lines.push(`${comp} { border-radius: calc(16px * var(--skin-radius, 1.45)) calc(16px * var(--skin-radius, 1.45)) calc(12px * var(--skin-radius, 1.45)) calc(12px * var(--skin-radius, 1.45)); border-bottom-color: rgba(var(--cc-ac-rgb), .4); box-shadow: 0 6px 20px rgba(var(--cc-t1-rgb), .06); }`)
    if (profile === 'textile') lines.push(`${comp} { background-image: repeating-linear-gradient(0deg, transparent 0 3px, rgba(var(--cc-t1-rgb), .018) 3px 4px), repeating-linear-gradient(90deg, transparent 0 3px, rgba(var(--cc-t1-rgb), .018) 3px 4px); box-shadow: inset 0 0 0 2px rgba(var(--cc-bg-rgb), .25); }`)
    if (profile === 'pop') lines.push(`${comp}, ${bubble} { border: 2px solid var(--cc-ac-border); box-shadow: 4px 4px 0 var(--cc-ac-soft); }`)
  } else {
    lines.push(`${comp} { box-shadow: none; border-color: var(--cc-bd2); }`, `${bubble} { box-shadow: none; border: 1px solid var(--cc-bd); }`)
    if (side) lines.push(`${side} { border-right: 1px solid var(--cc-bd); box-shadow: none; }`)
    if (profile === 'paper') lines.push(`${comp} { border-bottom: 3px double var(--cc-bd2); }`, `${bubble} { border-left: 3px solid var(--cc-ac-border); }`)
    if (profile === 'retro') lines.push(`${comp}, ${bubble} { outline: 1px solid var(--cc-ac-border); outline-offset: 3px; border: 1px solid var(--cc-ac-border); }`)
    if (profile === 'terminal') lines.push(`${comp} { border-radius: calc(10px * var(--skin-radius, .4)); border-top: 2px solid var(--cc-ac); }`, `${bubble} { border-radius: calc(10px * var(--skin-radius, .4)); font-variant-numeric: tabular-nums; }`)
  }
  lines.push(`@media (prefers-reduced-motion: reduce) { ${comp} { transition: none; } }`)
  return lines.join('\n')
}
