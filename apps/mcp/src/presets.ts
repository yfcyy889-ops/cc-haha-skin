import type { DesignStyle, Presentation, SkinEffects, UiProfile } from '../../../packages/engine/src/index.ts'

export type ThemePresetId =
  | 'vermilion'
  | 'cyber'
  | 'sakura'
  | 'magic'
  | 'firefly'
  | 'angel'
  | 'ocean'
  | 'guofeng'
  | 'cozy'
  | 'minimal'

export type ThemePreset = {
  id: ThemePresetId
  labelZh: string
  labelEn: string
  defaultMode: 'light' | 'dark'
  profile: UiProfile
  presentation: Partial<Presentation>
  style: DesignStyle
  effects: SkinEffects
  tags: string[]
}

const FULL_STYLE = { accentActive: true, details: true, syntax: true, terminal: true } as const

export const THEME_PRESETS: Record<ThemePresetId, ThemePreset> = {
  vermilion: {
    id: 'vermilion',
    labelZh: '朱砂纸阁（暖昼工坊）',
    labelEn: 'Vermilion Atelier',
    defaultMode: 'light',
    profile: 'paper',
    presentation: {
      frame: 'origami',
      ornamentStrength: 0.68,
      ornamentFinish: 'flat',
      material: 'parchment',
      font: 'serif',
      textSize: 15,
      lineHeight: 1.84,
      focus: 'right',
    },
    style: {
      profile: 'paper',
      bubble: 'tint',
      glow: 0.14,
      customize: { bubble: true, glow: true, surface: true, effects: true, stickers: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'leaves', density: 0.16, speed: 0.22, size: 0.44, opacity: 0.72, color: '#C84B31', where: 'home' },
      second: { kind: 'dandelion', density: 0.1, speed: 0.16, size: 0.3, opacity: 0.34, color: '#FFF5E0', where: 'home' },
      motion: null,
    },
    tags: ['国风', '工坊', '浅色'],
  },
  cyber: {
    id: 'cyber',
    labelZh: '赛博霓虹',
    labelEn: 'Cyber Neon',
    defaultMode: 'dark',
    profile: 'neon',
    presentation: {
      frame: 'pixel',
      ornamentStrength: 0.66,
      ornamentFinish: 'glow',
      material: 'glass',
      font: 'system',
      textSize: 15,
      lineHeight: 1.75,
      focus: 'right',
    },
    style: {
      profile: 'neon',
      bubble: 'glass',
      glow: 0.45,
      customize: { bubble: true, glow: true, surface: true, effects: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'bokeh', density: 0.22, speed: 0.22, size: 0.4, opacity: 0.42, color: '#5AE8F4', where: 'home' },
      second: { kind: 'rain', density: 0.18, speed: 0.46, size: 0.34, opacity: 0.26, color: '#F078C8', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '赛博', '深色'],
  },
  sakura: {
    id: 'sakura',
    labelZh: '樱庭柔光',
    labelEn: 'Sakura Soft',
    defaultMode: 'light',
    profile: 'vivid',
    presentation: {
      frame: 'lace',
      ornamentStrength: 0.52,
      ornamentFinish: 'flat',
      material: 'linen',
      font: 'humanist',
      textSize: 15,
      lineHeight: 1.84,
      focus: 'right',
    },
    style: {
      profile: 'vivid',
      bubble: 'tint',
      glow: 0.2,
      customize: { bubble: true, glow: true, surface: true, effects: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'petals', density: 0.18, speed: 0.22, size: 0.4, opacity: 0.55, color: '#F2A6B8', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '柔和', '浅色'],
  },
  magic: {
    id: 'magic',
    labelZh: '星穹奇幻',
    labelEn: 'Astral Fantasy',
    defaultMode: 'dark',
    profile: 'retro',
    presentation: {
      frame: 'celestial',
      ornamentStrength: 0.66,
      ornamentFinish: 'metallic',
      material: 'glass',
      font: 'serif',
      textSize: 15,
      lineHeight: 1.82,
      focus: 'right',
    },
    style: {
      profile: 'retro',
      bubble: 'glass',
      glow: 0.3,
      customize: { bubble: true, glow: true, surface: true, effects: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'stars', density: 0.2, speed: 0.18, size: 0.34, opacity: 0.52, color: '#E8D9B0', where: 'home' },
      second: { kind: 'fireflies', density: 0.16, speed: 0.2, size: 0.36, opacity: 0.5, color: '#B5D6FF', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '奇幻', '深色'],
  },
  firefly: {
    id: 'firefly',
    labelZh: '流萤钟庭',
    labelEn: 'Firefly Dream',
    defaultMode: 'dark',
    profile: 'soft',
    presentation: {
      frame: 'nouveau',
      ornamentStrength: 0.62,
      ornamentFinish: 'metallic',
      material: 'glass',
      font: 'serif',
      textSize: 15,
      lineHeight: 1.82,
      focus: 'right',
    },
    style: {
      profile: 'soft',
      bubble: 'glass',
      glow: 0.32,
      customize: { bubble: true, glow: true, surface: true, effects: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'fireflies', density: 0.26, speed: 0.22, size: 0.42, opacity: 0.68, color: '#A6F4DC', where: 'home' },
      second: { kind: 'butterflies', density: 0.14, speed: 0.22, size: 0.38, opacity: 0.48, color: '#9FD2FF', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '星夜', '深色'],
  },
  angel: {
    id: 'angel',
    labelZh: '电波舞台',
    labelEn: 'Pop Stage',
    defaultMode: 'light',
    profile: 'vivid',
    presentation: {
      frame: 'circuit',
      ornamentStrength: 0.6,
      ornamentFinish: 'glow',
      material: 'glass',
      font: 'humanist',
      textSize: 15,
      lineHeight: 1.8,
      focus: 'right',
    },
    style: {
      profile: 'vivid',
      bubble: 'glass',
      glow: 0.4,
      customize: { bubble: true, glow: true, surface: true, effects: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'sparkles', density: 0.24, speed: 0.24, size: 0.4, opacity: 0.58, color: '#FFB8F0', where: 'home' },
      second: { kind: 'bokeh', density: 0.18, speed: 0.2, size: 0.38, opacity: 0.36, color: '#8AE8FF', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '电波', '音乐'],
  },
  ocean: {
    id: 'ocean',
    labelZh: '深海潜舱',
    labelEn: 'Abyssal Ocean',
    defaultMode: 'dark',
    profile: 'glass',
    presentation: {
      frame: 'wave',
      ornamentStrength: 0.6,
      ornamentFinish: 'glow',
      material: 'glass',
      font: 'humanist',
      textSize: 15,
      lineHeight: 1.8,
      focus: 'right',
    },
    style: {
      profile: 'glass',
      bubble: 'glass',
      glow: 0.3,
      customize: { bubble: true, glow: true, surface: true, effects: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'bubbles', density: 0.22, speed: 0.22, size: 0.4, opacity: 0.52, color: '#AEE4FF', where: 'home' },
      second: { kind: 'ripples', density: 0.14, speed: 0.2, size: 0.42, opacity: 0.38, color: '#9BD5FA', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '海洋', '深色'],
  },
  guofeng: {
    id: 'guofeng',
    labelZh: '国风仙舟',
    labelEn: 'Ink & Cloud',
    defaultMode: 'dark',
    profile: 'retro',
    presentation: {
      frame: 'cloud',
      ornamentStrength: 0.68,
      ornamentFinish: 'metallic',
      material: 'parchment',
      font: 'serif',
      textSize: 15,
      lineHeight: 1.84,
      focus: 'right',
    },
    style: {
      profile: 'retro',
      bubble: 'glass',
      glow: 0.26,
      customize: { bubble: true, glow: true, surface: true, effects: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'lanterns', density: 0.18, speed: 0.2, size: 0.38, opacity: 0.56, color: '#F0C77B', where: 'home' },
      second: { kind: 'leaves', density: 0.14, speed: 0.22, size: 0.36, opacity: 0.44, color: '#E2BA74', where: 'home' },
      motion: null,
    },
    tags: ['国风', '水墨', '典雅'],
  },
  cozy: {
    id: 'cozy',
    labelZh: '日常治愈',
    labelEn: 'Cozy Daily',
    defaultMode: 'light',
    profile: 'soft',
    presentation: {
      frame: 'print',
      ornamentStrength: 0.4,
      ornamentFinish: 'flat',
      material: 'linen',
      font: 'humanist',
      textSize: 15,
      lineHeight: 1.84,
      focus: 'right',
    },
    style: {
      profile: 'soft',
      bubble: 'tint',
      glow: 0.14,
      customize: { bubble: true, glow: true, surface: true, effects: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: { kind: 'dandelion', density: 0.18, speed: 0.22, size: 0.38, opacity: 0.48, color: '#FFF6E6', where: 'home' },
      motion: null,
    },
    tags: ['治愈', '日常', '浅色'],
  },
  minimal: {
    id: 'minimal',
    labelZh: '纯粹极简',
    labelEn: 'Pure Minimal',
    defaultMode: 'light',
    profile: 'quiet',
    presentation: {
      frame: 'none',
      ornamentStrength: 0,
      ornamentFinish: 'flat',
      material: 'plain',
      font: 'system',
      textSize: 15,
      lineHeight: 1.8,
      focus: 'theme',
    },
    style: {
      profile: 'quiet',
      bubble: 'outline',
      glow: 0,
      customize: { bubble: true, glow: true, surface: true },
      ...FULL_STYLE,
    },
    effects: {
      particles: null,
      motion: null,
    },
    tags: ['极简', '专注'],
  },
}

export const THEME_PRESET_IDS: readonly ThemePresetId[] = Object.keys(THEME_PRESETS) as ThemePresetId[]

export function isThemePresetId(value: unknown): value is ThemePresetId {
  return typeof value === 'string' && Object.hasOwn(THEME_PRESETS, value)
}
