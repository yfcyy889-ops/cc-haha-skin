import type { ThemeInputs } from './generate.ts'

/** Upper hue bound (degrees) → a traditional colour name. */
const HUE_NAMES: ReadonlyArray<[number, string]> = [
  [15, '胭脂'], [35, '赭石'], [55, '琥珀'], [80, '缃色'], [105, '竹青'], [140, '苔绿'], [175, '松石'],
  [205, '天青'], [240, '霁蓝'], [275, '群青'], [310, '藤紫'], [345, '茜红'], [361, '胭脂'],
]

/** A short default name such as 「夜 · 群青」, from the accent hue and the mood of the ground. */
export function nameFor(inp: Pick<ThemeInputs, 'mode' | 'nc' | 'ah'>, hasImage: boolean): string {
  const hue = ((inp.ah % 360) + 360) % 360
  const colour = (HUE_NAMES.find(([upper]) => hue < upper) ?? HUE_NAMES[0])[1]
  const mood = inp.mode === 'dark' ? (hasImage ? '夜' : '墨') : inp.nc > 0.012 ? '纸' : hasImage ? '晨' : '雾'
  return `${mood} · ${colour}`
}
