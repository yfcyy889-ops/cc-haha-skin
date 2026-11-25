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

export const AI_INSPIRATION_CHIPS = [
  { id: 'obs', zh: '月夜天文台', en: 'Moonlit observatory', subjectZh: '月夜里的古典天文台书房，窗外群星与远山', subjectEn: 'Moonlit antique observatory study with distant stars and hills', style: 'anime', mood: 'dark', person: 'right' },
  { id: 'sakura', zh: '樱花庭院', en: 'Sakura courtyard', subjectZh: '春日樱花飘落的木质画室庭院，柔和晨光', subjectEn: 'Spring courtyard studio with cherry blossoms and soft morning light', style: 'watercolor', mood: 'light', person: 'none' },
  { id: 'rain', zh: '江南雨巷', en: 'Misty water town', subjectZh: '江南烟雨青瓦白墙与远山雾气，留白淡雅', subjectEn: 'Misty Jiangnan water town in soft ink wash with calm negative space', style: 'ink', mood: 'light', person: 'none' },
  { id: 'cyber', zh: '赛博雨夜', en: 'Cyber rain night', subjectZh: '未来雨夜高空露台，远处霓虹城市天际线与微光', subjectEn: 'Rainy futuristic high-rise balcony overlooking distant neon skyline', style: 'anime', mood: 'dark', person: 'none' },
  { id: 'snow', zh: '林间雪屋', en: 'Forest snow cabin', subjectZh: '冬夜松林里的温暖木屋窗景，壁炉微光与静雪', subjectEn: 'Cozy wooden cabin window in snowy pines with warm hearth glow', style: 'watercolor', mood: 'dark', person: 'none' },
  { id: 'minimal', zh: '极简暖纸', en: 'Warm minimalist', subjectZh: '安静的极简美术馆墙面，斜射柔和午后光影与宣纸肌理', subjectEn: 'Quiet minimalist gallery wall with soft afternoon shadow and fine paper grain', style: 'minimal', mood: 'light', person: 'none' },
  { id: 'pixel', zh: '像素星港', en: 'Pixel starport', subjectZh: '16 位复古像素风海边灯塔与璀璨星空', subjectEn: '16-bit pixel art coastal lighthouse under a clear starry sky', style: 'pixel', mood: 'dark', person: 'none' },
  { id: 'harbor', zh: '花灯夜市', en: 'Lantern harbour', subjectZh: '古风河畔夜色与远处暖金灯火倒影，水面平静', subjectEn: 'Peaceful ancient riverside night with distant warm golden lantern reflections', style: 'ink', mood: 'dark', person: 'none' },
]

export function recommendAiRecipe({ style = 'anime', mood = 'dark', subject = '' }) {
  const s = String(subject || '').toLowerCase()
  const dark = mood === 'dark'
  if (style === 'minimal') {
    return {
      profile: dark ? 'minimal' : 'paper',
      frame: 'print', ornamentFinish: 'flat', atmosId: null,
      summaryZh: dark ? '纯粹极简 · 印刷细线 · 零干扰' : '纸张印刷 · 素雅细线 · 专注阅读',
      summaryEn: dark ? 'Minimal · Flat print line · Distraction-free' : 'Paper & print · Fine rule · Calm reading',
    }
  }
  if (style === 'pixel') {
    return {
      profile: 'terminal',
      frame: 'pixel', ornamentFinish: 'glow', atmosId: dark ? 'polar-starlight' : null,
      summaryZh: dark ? '终端工坊 · 星辉像素边 · 极夜星河' : '终端工坊 · 像素边 · 利落清晰',
      summaryEn: dark ? 'Terminal · Glowing pixel border · Polar starlight' : 'Terminal · Crisp pixel border',
    }
  }
  if (style === 'ink') {
    if (dark || /灯|夜|港|lantern/.test(s)) {
      return {
        profile: 'ornate', frame: 'cloud', ornamentFinish: 'metallic', atmosId: 'lantern-night',
        summaryZh: '经典装饰 · 鎏金祥云 · 花灯夜市',
        summaryEn: 'Classic ornament · Gilt ruyi clouds · Lantern night',
      }
    }
    if (/雨|雾|rain|mist/.test(s)) {
      return {
        profile: 'paper', frame: 'icecrack', ornamentFinish: 'flat', atmosId: 'jiangnan-rain',
        summaryZh: '纸张印刷 · 冰裂窗棂 · 江南烟雨',
        summaryEn: 'Paper & print · Ice crack · Misty drizzle',
      }
    }
    return {
      profile: 'paper', frame: 'fret', ornamentFinish: 'flat', atmosId: 'ink-cranes',
      summaryZh: '纸张印刷 · 回纹雅饰 · 水墨归鹤',
      summaryEn: 'Paper & print · Fretwork · Ink cranes',
    }
  }
  if (style === 'watercolor') {
    if (/雪|冬|snow|cabin/.test(s)) {
      return {
        profile: 'soft', frame: 'lace', ornamentFinish: 'metallic', atmosId: 'hearth-snow',
        summaryZh: '柔和界面 · 鎏金蕾丝 · 寒夜炉火',
        summaryEn: 'Soft surfaces · Gilt lace · Hearth & snow',
      }
    }
    if (!dark || /樱|花|春|sakura/.test(s)) {
      return {
        profile: 'illustrated', frame: 'botanical', ornamentFinish: 'flat', atmosId: 'sakura-breeze',
        summaryZh: '叙事插画 · 植物枝叶 · 樱吹雪',
        summaryEn: 'Illustrative · Botanical · Sakura breeze',
      }
    }
    return {
      profile: 'organic', frame: 'vine', ornamentFinish: 'metallic', atmosId: 'summer-fireflies',
      summaryZh: '自然有机 · 鎏金藤蔓 · 夏夜萤火',
      summaryEn: 'Organic · Gilt vine · Summer fireflies',
    }
  }
  if (style === 'photo') {
    return {
      profile: 'glass', frame: 'deco', ornamentFinish: dark ? 'metallic' : 'flat', atmosId: dark ? 'summer-fireflies' : 'butterfly-glade',
      summaryZh: dark ? '玻璃质感 · 几何饰线 · 夏夜萤火' : '玻璃质感 · 素雅几何 · 秘境蝶林',
      summaryEn: dark ? 'Frosted glass · Deco frame · Summer fireflies' : 'Frosted glass · Subtle deco · Butterfly glade',
    }
  }
  // anime default
  if (/赛博|霓虹|cyber|neon/.test(s)) {
    return {
      profile: 'neon', frame: 'circuit', ornamentFinish: 'glow', atmosId: 'jiangnan-rain',
      summaryZh: '霓虹界面 · 星辉电路 · 霓虹细雨',
      summaryEn: 'Neon · Glowing circuit · Neon drizzle',
    }
  }
  return dark
    ? {
        profile: 'ornate', frame: 'celestial', ornamentFinish: 'glow', atmosId: 'polar-starlight',
        summaryZh: '经典装饰 · 星辉星图 · 极夜星河',
        summaryEn: 'Classic ornament · Glowing star chart · Polar starlight',
      }
    : {
        profile: 'illustrated', frame: 'nouveau', ornamentFinish: 'metallic', atmosId: 'sakura-breeze',
        summaryZh: '叙事插画 · 鎏金新艺术 · 樱吹雪',
        summaryEn: 'Illustrative · Gilt Art Nouveau · Sakura breeze',
      }
}

export const aiStudioText = {
  ideasLab: () => pick('一键灵感词条', 'Quick inspiration'),
  recipeTitle: () => pick('配套整套皮肤配方', 'Matched full-skin recipe'),
  recipeAuto: () => pick('站内生图后自动套用配套风格与氛围', 'Auto-apply matched style & atmosphere after generation'),
  recipeApply: () => pick('立即套用这套风格与氛围', 'Apply matched style & atmosphere'),
  recipeApplied: summary => pick(`已套用 AI 配套方案：${summary}`, `Applied matched recipe: ${summary}`),
  quotaLine: (rem, limit) => pick(`今日剩余站内生图额度：${rem} / ${limit} 次`, `Daily in-site generation quota left: ${rem} / ${limit}`),
  historyTitle: () => pick('本会话已生成（点击切换）', 'Generated this session (click to switch)'),
  historySwitched: () => pick('已切换到该次生成的背景图。', 'Switched to that generated background.'),
}

export const phase8Text = {
  gachaBtn: () => pick('🎲 随机皮肤灵感', '🎲 Random skin'),
  gachaTitle: () => pick('一键随机搭配图案、色系、界面风格、边框花纹与氛围套装，并自动修复可读性', 'Roll a complete harmonious skin (pattern, palette, style, frame & atmosphere) with auto readability check'),
  gachaDone: (pat, atmos) => atmos
    ? pick(`已随机生成原创皮肤：${pat} + ${atmos}（可读性已自动校准，可撤销）。`, `Rolled original skin: ${pat} + ${atmos} (readability checked; undoable).`)
    : pick(`已随机生成极简原创皮肤：${pat}（可读性已自动校准，可撤销）。`, `Rolled minimal skin: ${pat} (readability checked; undoable).`),
  dualBtn: () => pick('双版同看', 'Dual view'),
  dualTitle: () => pick('在画布中同时并排预览浅色版与深色版', 'Preview light and dark variants side by side'),
  dualLight: () => pick('浅色版', 'Light'),
  dualDark: () => pick('深色版', 'Dark'),
  safeBtn: () => pick('构图参考线', 'Safe zones'),
  safeTitle: () => pick('在画布上显示侧栏、中央阅读区与右侧角色安全构图参考框', 'Show sidebar, central reading column and right-edge character safe zones'),
  safeSide: () => pick('侧栏 18%（宜安静）', 'Sidebar 18% (quiet)'),
  safeCenter: () => pick('标题与阅读区 60%（宜留白）', 'Title & reading 60% (calm)'),
  safeComp: () => pick('输入框安全区', 'Composer zone'),
  safeChar: () => pick('角色位', 'Character'),
  posterBtn: () => pick('保存展示海报 .png', 'Save showcase poster .png'),
  posterDone: () => pick('展示海报（1600×960 双版视图 + 色卡）已开始下载。', 'Showcase poster (1600×960 light + dark + swatches) downloaded.'),
  posterFail: () => pick('海报生成失败，请稍后重试。', 'Could not generate poster.'),
}
