import type { ThemeInputs } from './generate.ts'

/** Upper hue bound (degrees) → a traditional colour name, in Chinese and in English. */
const HUE_NAMES: ReadonlyArray<[number, string, string]> = [
  [15, '胭脂', 'Rouge'], [35, '赭石', 'Ochre'], [55, '琥珀', 'Amber'], [80, '缃色', 'Straw'], [105, '竹青', 'Bamboo'],
  [140, '苔绿', 'Moss'], [175, '松石', 'Turquoise'], [205, '天青', 'Sky'], [240, '霁蓝', 'Azure'], [275, '群青', 'Ultramarine'],
  [310, '藤紫', 'Wisteria'], [345, '茜红', 'Madder'], [361, '胭脂', 'Rouge'],
]
const MOODS = { night: ['夜', 'Night'], ink: ['墨', 'Ink'], paper: ['纸', 'Paper'], dawn: ['晨', 'Dawn'], mist: ['雾', 'Mist'] } as const

/**
 * A short default name such as 「夜 · 群青」 (or “Night · Ultramarine” with
 * lang 'en'), from the accent hue and the mood of the ground.
 */
export function nameFor(inp: Pick<ThemeInputs, 'mode' | 'nc' | 'ah'>, hasImage: boolean, lang: 'zh' | 'en' = 'zh'): string {
  const hue = ((inp.ah % 360) + 360) % 360
  const entry = HUE_NAMES.find(([upper]) => hue < upper) ?? HUE_NAMES[0]
  const mood = MOODS[inp.mode === 'dark' ? (hasImage ? 'night' : 'ink') : inp.nc > 0.012 ? 'paper' : hasImage ? 'dawn' : 'mist']
  const i = lang === 'en' ? 1 : 0
  return `${mood[i]} · ${entry[1 + i]}`
}
