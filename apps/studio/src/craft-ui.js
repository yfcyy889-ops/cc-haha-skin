import { pick } from '../../shared/i18n.js'

export const ORNAMENT_FINISH_OPTIONS = [
  { id: '', zh: '自动', en: 'Auto' },
  { id: 'metallic', zh: '鎏金浮雕', en: 'Gilt' },
  { id: 'glow', zh: '星辉发光', en: 'Glow' },
  { id: 'flat', zh: '素雅线描', en: 'Flat' },
]

export const ORNAMENT_COLOR_SWATCHES = [
  { value: '', zh: '强调色', en: 'Accent', accent: true },
  { value: '#D8B46C', zh: '暖鎏金', en: 'Gold' },
  { value: '#DCE6F5', zh: '冰银', en: 'Silver' },
  { value: '#5BE3EA', zh: '霓虹青', en: 'Cyan' },
  { value: '#F2A8C2', zh: '樱粉', en: 'Blush' },
]

export const ornText = {
  finishLabel: () => pick('纹样质感', 'Ornament finish'),
  colorLabel: () => pick('纹样颜色', 'Ornament colour'),
  item: o => pick(o.zh, o.en),
}

export const atmosText = {
  heading: () => pick('大师氛围套装', 'Atmosphere presets'),
  aside: () => pick('一键双层动效与风场', 'Dual-layer & wind'),
  name: p => pick(p.zh, p.en),
  note: p => pick(p.noteZh, p.noteEn),
  applied: name => pick(`已套用「${name}」双层氛围套装，随时可微调或撤销。`, `Applied “${name}” atmosphere preset.`),
}
