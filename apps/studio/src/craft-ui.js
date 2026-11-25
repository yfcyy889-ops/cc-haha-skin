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

export const studioExtraText = {
  compareOrig: () => pick('按住对比原版', 'Hold original'),
  compareOrigTitle: () => pick('按住预览未换肤的原版 cc-haha 界面，松开恢复当前主题', 'Hold to preview unmodified cc-haha; release to restore your theme'),
  patScale: () => pick('纹理疏密', 'Pattern scale'),
  patReseed: () => pick('换一种排列', 'New seed'),
  readyTitle: () => pick('导出前体检', 'Pre-export checklist'),
  readyOk: () => pick('可以导出', 'Ready'),
  readyWarn: () => pick('建议先检查', 'Review items'),
  readyBlock: () => pick('请先处理阻塞项', 'Action needed'),
  readLabel: () => pick('可读性', 'Readability'),
  readPass: total => pick(`${total}/${total} 项全部通过`, `${total}/${total} checks pass`),
  readFail: (fails, total) => pick(`${fails} 项对比度偏低（共 ${total} 项）`, `${fails} of ${total} checks need attention`),
  readFixBtn: () => pick('去查看', 'Inspect'),
  cssLabel: () => pick('部件 CSS', 'Component CSS'),
  cssOk: hasCss => hasCss ? pick('已校验并应用', 'Validated and applied') : pick('默认外观（无未应用草稿）', 'Clean (no pending draft)'),
  cssPending: () => pick('有未应用的 CSS 改动，导出前需先应用或清空', 'Unapplied CSS edits block export'),
  cssGoBtn: () => pick('去部件页', 'Open Parts'),
  bgLabel: () => pick('画面与装饰', 'Visuals & decor'),
  bgPic: (w, h) => pick(`背景图 ${w}×${h}`, `Picture ${w}×${h}`),
  bgPlain: () => pick('纯配色主题', 'Palette-only theme'),
  fxTag: n => pick(`${n} 层动效`, `${n} effect layer${n > 1 ? 's' : ''}`),
  frameTag: () => pick('边框花纹', 'Ornament frame'),
  stickerTag: n => pick(`${n} 个挂件`, `${n} sticker${n > 1 ? 's' : ''}`),
  petTag: () => pick('桌宠', 'Desktop pet'),
  metaLabel: () => pick('作品信息', 'Metadata'),
  metaBadVer: () => pick('版本号需为 主.次.修 三段数字', 'Version must use major.minor.patch'),
  artGuideLink: () => pick('构图避坑指南 ↗', 'Composition guide ↗'),
  guideTitle: () => pick('3 步快速出成品', '3-step quick start'),
  guideSteps: () => [
    pick('放图、选模板或生成图案', 'Drop a picture, template or pattern'),
    pick('调风格、花纹与大师氛围', 'Tune style, ornaments & atmosphere'),
    pick('确认右上可读性全绿并导出 .zip', 'Verify readability & export .zip'),
  ],
  guideDismiss: () => pick('知道了', 'Got it'),
  shortcutsTitle: () => pick('快捷键速查', 'Keyboard shortcuts'),
  shortcutsClose: () => pick('关闭快捷键面板', 'Close shortcuts'),
  shortcutsItems: () => [
    ['Ctrl + Z', pick('撤销上一步改动', 'Undo last edit')],
    ['Ctrl + Shift + Z / Ctrl + Y', pick('重做', 'Redo')],
    ['Esc', pick('关闭浮层或退出专注预览', 'Close sheets or exit focus preview')],
    ['Space / Enter', pick('聚焦“按住对比原版”时按住对比', 'Hold while focused on Hold original')],
    ['← / →', pick('在顶部阶段或调宽分隔条上移动', 'Navigate phase tabs or resize dock')],
  ],
}
