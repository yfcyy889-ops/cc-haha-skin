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
  guidePill: () => pick('3 步', '3 steps'),
  guideInline: () => pick('放图/选起点 → 调风格动效 → 导出 .zip', 'Pick art → Tune style & FX → Export .zip'),
  guideSteps: () => [
    pick('放图、选模板或生成图案', 'Drop a picture, template or pattern'),
    pick('调风格、花纹与大师氛围', 'Tune style, ornaments & atmosphere'),
    pick('确认右上可读性全绿并导出 .zip', 'Verify readability & export .zip'),
  ],
  guideDismiss: () => pick('知道了', 'Got it'),
  guideDismissLabel: () => pick('收起新手提示', 'Dismiss quick-start tip'),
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
      profile: dark ? 'quiet' : 'paper',
      frame: 'print', ornamentFinish: 'flat', atmosId: null,
      summaryZh: dark ? '纯粹极简 · 印刷细线 · 零干扰' : '纸张印刷 · 素雅细线 · 专注阅读',
      summaryEn: dark ? 'Essential · Flat print line · Distraction-free' : 'Paper & print · Fine rule · Calm reading',
    }
  }
  if (style === 'pixel') {
    return {
      profile: 'terminal',
      frame: 'pixel', ornamentFinish: 'glow', atmosId: dark ? 'polar-aurora' : null,
      summaryZh: dark ? '终端工坊 · 星辉像素边 · 极夜星河' : '终端工坊 · 像素边 · 利落清晰',
      summaryEn: dark ? 'Terminal · Glowing pixel border · Polar aurora' : 'Terminal · Crisp pixel border',
    }
  }
  if (style === 'ink') {
    if (dark || /灯|夜|港|lantern/.test(s)) {
      return {
        profile: 'retro', frame: 'cloud', ornamentFinish: 'metallic', atmosId: 'lantern-night',
        summaryZh: '经典装饰 · 鎏金祥云 · 花灯夜市',
        summaryEn: 'Classic ornament · Gilt ruyi clouds · Lantern night',
      }
    }
    if (/雨|雾|rain|mist/.test(s)) {
      return {
        profile: 'paper', frame: 'icecrack', ornamentFinish: 'flat', atmosId: 'misty-drizzle',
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
        profile: 'vivid', frame: 'botanical', ornamentFinish: 'flat', atmosId: 'sakura-flurry',
        summaryZh: '叙事插画 · 植物枝叶 · 樱吹雪',
        summaryEn: 'Illustrative · Botanical · Sakura flurry',
      }
    }
    return {
      profile: 'natural', frame: 'vine', ornamentFinish: 'metallic', atmosId: 'summer-fireflies',
      summaryZh: '自然有机 · 鎏金藤蔓 · 夏夜萤火',
      summaryEn: 'Natural · Gilt vine · Summer fireflies',
    }
  }
  if (style === 'photo') {
    return {
      profile: 'glass', frame: 'deco', ornamentFinish: dark ? 'metallic' : 'flat', atmosId: dark ? 'summer-fireflies' : 'meadow-breeze',
      summaryZh: dark ? '玻璃质感 · 几何饰线 · 夏夜萤火' : '玻璃质感 · 素雅几何 · 秘境蝶林',
      summaryEn: dark ? 'Frosted glass · Deco frame · Summer fireflies' : 'Frosted glass · Subtle deco · Meadow breeze',
    }
  }
  // anime default
  if (/赛博|霓虹|cyber|neon/.test(s)) {
    return {
      profile: 'neon', frame: 'circuit', ornamentFinish: 'glow', atmosId: 'misty-drizzle',
      summaryZh: '霓虹界面 · 星辉电路 · 霓虹细雨',
      summaryEn: 'Neon · Glowing circuit · Neon drizzle',
    }
  }
  return dark
    ? {
        profile: 'retro', frame: 'celestial', ornamentFinish: 'glow', atmosId: 'polar-aurora',
        summaryZh: '经典装饰 · 星辉星图 · 极夜星河',
        summaryEn: 'Classic ornament · Glowing star chart · Polar aurora',
      }
    : {
        profile: 'vivid', frame: 'nouveau', ornamentFinish: 'metallic', atmosId: 'sakura-flurry',
        summaryZh: '叙事插画 · 鎏金新艺术 · 樱吹雪',
        summaryEn: 'Illustrative · Gilt Art Nouveau · Sakura flurry',
      }
}

export const AI_ASSET_TYPES = [
  { id: 'background', zh: '背景图', en: 'Wallpaper' },
  { id: 'frame', zh: '边框花纹', en: 'Border frame' },
  { id: 'particle', zh: '动态粒子', en: 'Particle' },
  { id: 'sticker', zh: '界面挂件', en: 'Sticker' },
  { id: 'pet', zh: '桌宠形象', en: 'Desktop pet' },
]

export const AI_ASSET_PRESETS = {
  background: AI_INSPIRATION_CHIPS,
  frame: [
    { id: 'fr-celestial', zh: '鎏金星象框', en: 'Gilt astrolabe', subjectZh: '古典星象仪与新月卷草纹样的精细鎏金细边框，四角有星芒徽饰', subjectEn: 'delicate antique brass astrolabe and crescent filigree border frame with star corner crests', style: 'anime' },
    { id: 'fr-lace', zh: '哥特蕾丝框', en: 'Gothic lace', subjectZh: '维多利亚哥特复古细蕾丝与蔷薇藤蔓边框，对称花边精致轻盈', subjectEn: 'Victorian gothic fine lace and rose-vine ornamental border frame, symmetrical and delicate', style: 'watercolor' },
    { id: 'fr-sakura', zh: '樱枝和风框', en: 'Sakura branch', subjectZh: '水彩绯樱花枝与和风金箔绳结细边框，四角轻缀樱花瓣', subjectEn: 'Japanese cherry blossom twig and gold-leaf mizuhiki knot slender border frame with petal corners', style: 'watercolor' },
    { id: 'fr-cyber', zh: '赛博 HUD 框', en: 'Cyber HUD', subjectZh: '未来科幻赛博朋克战术 HUD 细线边框，四角切角与微光刻度标尺', subjectEn: 'futuristic cyberpunk tactical HUD thin geometric frame with chamfered corners and glowing micro-ticks', style: 'anime' },
    { id: 'fr-pixel', zh: '像素街机框', en: 'Pixel RPG box', subjectZh: '16 位复古日式 RPG 对话框风格像素边框，四角宝石铆钉与清晰锯齿描边', subjectEn: '16-bit retro JRPG dialogue box pixel-art border frame with jewel corner rivets and crisp pixel edges', style: 'pixel' },
    { id: 'fr-cloud', zh: '国风祥云框', en: 'Ink ruyi cloud', subjectZh: '中式传统鎏金如意祥云与窗棂回纹细边框，清雅对称、边线细腻', subjectEn: 'traditional Chinese gilt ruyi cloud and lattice fretwork slender border frame, symmetrical and refined', style: 'ink' },
  ],
  particle: [
    { id: 'pt-star', zh: '星芒晶体', en: 'Star crystal', subjectZh: '一颗晶莹剔透的四角星芒魔导水晶，边缘带柔暖金辉', subjectEn: 'a single translucent four-point arcane star crystal with a soft golden glint', style: 'anime' },
    { id: 'pt-sakura', zh: '单片樱花', en: 'Sakura petal', subjectZh: '一片柔和渐变的淡粉樱花花瓣，带细腻叶脉与微卷边', subjectEn: 'a single soft pastel-pink cherry blossom petal with delicate veins and gentle curl', style: 'watercolor' },
    { id: 'pt-ginkgo', zh: '金色银杏', en: 'Golden ginkgo', subjectZh: '一片温润手绘质感的秋日金黄银杏叶，造型利落对称', subjectEn: 'a single warm hand-painted autumn golden ginkgo leaf with clean silhouette', style: 'watercolor' },
    { id: 'pt-heart', zh: '像素爱心', en: 'Pixel heart', subjectZh: '一颗 16 位复古像素风发光小爱心，带高光点与深色描边', subjectEn: 'a single 16-bit retro pixel-art glowing heart icon with highlight pixel and crisp outline', style: 'pixel' },
    { id: 'pt-shard', zh: '霓虹数据碎片', en: 'Neon data shard', subjectZh: '一枚赛博朋克风格棱镜菱形全息光片，边缘泛青紫霓虹', subjectEn: 'a single cyberpunk holographic prism diamond shard with cyan-violet neon rim', style: 'anime' },
    { id: 'pt-crane', zh: '和纸纸鹤', en: 'Origami crane', subjectZh: '一只精致素雅的和纸折纸千纸鹤，微染朱砂与金点', subjectEn: 'a single delicate washi-paper origami crane tinted with subtle vermilion and gold specks', style: 'ink' },
    { id: 'pt-butterfly', zh: '琉璃蓝蝶', en: 'Azure butterfly', subjectZh: '一只展翅的梦幻半透明琉璃蓝光蝶，翅脉带细碎星点', subjectEn: 'a single luminous translucent azure glass butterfly with starry wing veins', style: 'anime' },
    { id: 'pt-snow', zh: '六角雪晶', en: 'Ice snowflake', subjectZh: '一枚精致对称的冰蓝六角雪花结晶，线条清晰清透', subjectEn: 'a single ornate symmetrical ice-blue hexagonal snowflake crystal with crisp geometry', style: 'minimal' },
  ],
  sticker: [
    { id: 'st-cat', zh: '趴边黑猫', en: 'Peeking cat', subjectZh: '一只趴在横边上探出两只小爪子和耳朵的原创可爱黑猫，异色瞳', subjectEn: 'an original cute black cat peeking over a horizontal edge with two tiny paws and heterochromia eyes', style: 'anime' },
    { id: 'st-scope', zh: '复古望远镜', en: 'Brass telescope', subjectZh: '一架带星空星图卷轴的黄铜迷你观星望远镜与小罗盘摆件', subjectEn: 'a miniature antique brass stargazing telescope with a rolled star chart and pocket compass prop', style: 'anime' },
    { id: 'st-tea', zh: '樱花茶点', en: 'Sakura teacup', subjectZh: '一盏冒着轻烟的白瓷樱花茶杯与两颗和菓子小碟摆件', subjectEn: 'a delicate porcelain sakura teacup with gentle steam and two wagashi sweets on a tiny saucer', style: 'watercolor' },
    { id: 'st-tv', zh: '赛博小电视', en: 'Cyber mini TV', subjectZh: '一台带猫耳天线和像素笑脸屏幕的赛博朋克复古迷你小电视', subjectEn: 'a retro-futuristic cyberpunk mini CRT television with cat-ear antennas and a cute pixel smile screen', style: 'anime' },
    { id: 'st-lantern', zh: '书堆提灯', en: 'Book & lantern', subjectZh: '一摞精装旧书与一盏暖黄烛光的黄铜小提灯桌面摆件', subjectEn: 'a tidy stack of vintage hardcover books topped with a warm glowing brass lantern prop', style: 'watercolor' },
    { id: 'st-rocket', zh: '像素小火箭', en: 'Pixel rocket', subjectZh: '一艘 16 位像素风复古银红小火箭，造型圆润可爱', subjectEn: 'a cute chunky 16-bit pixel-art retro silver-and-red mini rocket icon', style: 'pixel' },
  ],
  pet: [
    { id: 'pet-witch', zh: '星象小魔女', en: 'Starlight witch', subjectZh: '一位二头身 Q 版原创星象小魔女，戴尖顶星空帽、抱发光星瓶，站姿乖巧灵动', subjectEn: 'an original chibi starlight witch mascot wearing a starry pointed hat and holding a glowing star jar, cute standing pose', style: 'anime' },
    { id: 'pet-shiba', zh: '柴犬程序员', en: 'Coder shiba', subjectZh: '一只戴圆框眼镜和迷你耳机、抱着小小笔记本的 Q 版原创柴犬吉祥物', subjectEn: 'an original chibi Shiba Inu coder mascot wearing round glasses and mini headphones while holding a tiny laptop', style: 'anime' },
    { id: 'pet-fox', zh: '樱花狐娘', en: 'Sakura fox', subjectZh: '一只系红白绳结铃铛、蓬松大尾巴缀着樱花瓣的 Q 版原创小白狐灵', subjectEn: 'an original chibi white fox spirit mascot with a red-and-white bell ribbon and fluffy tail dusted with sakura petals', style: 'watercolor' },
    { id: 'pet-mecha', zh: '赛博机械猫', en: 'Cyber mecha cat', subjectZh: '一只流线型白金涂装、带发光青色目镜的 Q 版原创迷你浮游机械猫', subjectEn: 'an original chibi sleek white-and-gold floating cyber mecha cat mascot with glowing cyan visor eyes', style: 'anime' },
    { id: 'pet-scholar', zh: '水墨小书童', en: 'Ink scholar', subjectZh: '一位手持毛笔与迷你画卷、青白汉服的 Q 版原创国风小书童', subjectEn: 'an original chibi Chinese ink-wash little scholar mascot in celadon robes holding a brush and mini scroll', style: 'ink' },
    { id: 'pet-slime', zh: '像素史莱姆', en: 'Pixel slime', subjectZh: '一只顶着迷你金色小皇冠、半透明果冻质感的 16 位像素风原创蓝莓史莱姆', subjectEn: 'an original 16-bit pixel-art translucent blueberry slime mascot wearing a tiny golden crown', style: 'pixel' },
  ],
}

const ASSET_STYLE_MAP = {
  zh: {
    anime: '精致日系 ACG 插画风格，线条利落、光影通透',
    watercolor: '细腻水彩手绘风格，柔和晕染与清晰轮廓',
    ink: '国风淡彩水墨与金线勾勒风格，雅致克制',
    photo: '高质感微缩静物/写实工艺质感，光影纯净',
    pixel: '16 位复古像素艺术风格，像素边缘锐利、无抗锯齿模糊',
    minimal: '极简现代平面设计风格，几何利落、配色克制',
  },
  en: {
    anime: 'crisp Japanese ACG illustration style with clean lineart and luminous shading',
    watercolor: 'delicate hand-painted watercolour style with soft washes and clean edges',
    ink: 'refined Chinese ink-wash and fine gold linework style',
    photo: 'high-craft realistic studio miniature object render with clean lighting',
    pixel: '16-bit retro pixel art style with sharp crisp pixel edges and zero blur',
    minimal: 'clean modern minimalist graphic design style with crisp geometry',
  },
}

export function buildAssetPrompt({ assetType = 'background', style = 'anime', mood = 'light', person = 'none', subject = '', hex = '#A07B3E', lang = 'zh', buildBgPrompt }) {
  if (assetType === 'background' && typeof buildBgPrompt === 'function') {
    return buildBgPrompt({ lang, style, mood, person, subject, hex })
  }
  const cleanSub = String(subject || '').trim().slice(0, 80)
  const st = (ASSET_STYLE_MAP[lang] || ASSET_STYLE_MAP.zh)[style] || (ASSET_STYLE_MAP[lang] || ASSET_STYLE_MAP.zh).anime
  const isEn = lang === 'en'

  if (assetType === 'frame') {
    const desc = cleanSub || (isEn ? 'delicate gilt filigree ornamental border frame' : '精致的鎏金卷草装饰细边框')
    return isEn
      ? `A 9-slice UI border frame sprite for a desktop chat composer, ${st}, square 1:1 (512×512). Ornament design: ${desc}. Main accent colour harmonised with ${hex}.\nStrict layout rules: place all ornamental linework, filigree and corner motifs ONLY within the outer 12%–16% border band; keep the entire inner 70% center 100% empty, flat solid pure white (#FFFFFF) with ZERO interior shading, vignette, paper grain or watermark so it slices cleanly without covering text. Perfectly symmetrical left/right and top/bottom, flat front-facing orthographic 2D view.\nForbidden: no text, letters, icons, UI buttons, drop shadows inside the frame, or 3D perspective tilt.`
      : `一套用于桌面端输入框的九宫格 UI 装饰边框素材，${st}，正方形 1:1（建议 512×512）。花纹主题：${desc}。主色与 ${hex} 协调。\n严格构图要求：所有装饰花纹、边线与四角徽饰只画在画面最外圈 12%–16% 的细边带内；中央约 70% 内部区域必须保持 100% 彻底空白的纯白底（#FFFFFF），不要任何底纹、暗角、阴影或填充物，方便做九宫格拉伸且绝不遮挡文字。正视平面 2D 视角，上下左右对称。\n禁止项：不要任何文字、字母、按钮、内部阴影、渐变背景或 3D 斜视角；不要模仿已有商业 IP。`
  }

  if (assetType === 'particle') {
    const desc = cleanSub || (isEn ? 'a single translucent glowing starlight petal' : '一片半透明微光星芒花瓣')
    return isEn
      ? `ONE single isolated floating ambient particle sprite, ${st}, square 1:1 (512×512). Subject: ${desc}. Palette harmonised with ${hex}.\nStrict cutout rules: center ONE single object with generous blank margin around all sides (occupying ~60% of the canvas); place it on a completely flat, uniform solid #FFFFFF white background (or transparent PNG if supported) so one-click background removal cuts cleanly. Clear readable silhouette even when scaled down to 20–40 px.\nForbidden: no multiple scattered copies, no floor/cast shadow, no motion blur, no background scenery, no text or watermark.`
      : `单个独立的悬浮动态粒子精灵素材，${st}，正方形 1:1（建议 512×512）。粒子造型：${desc}。配色与 ${hex} 协调。\n严格抠图要求：画面正中央只画「这 1 个」完整物体，四周留足空白边距（主体占画布约 60%）；背景必须是完全均匀的纯白纯色底（#FFFFFF，若工具支持透明底 PNG 更佳），以便在工坊中一键去纯色底。轮廓清晰利落，缩小到 20–40 px 时依然可辨识。\n禁止项：不要画多个分散副本、不要地面投影或光晕沾边、不要动态模糊、不要场景背景、不要文字和水印。`
  }

  if (assetType === 'sticker') {
    const desc = cleanSub || (isEn ? 'an original cute black cat peeking over an edge' : '一只趴在边缘探头的原创可爱小黑猫')
    return isEn
      ? `ONE isolated UI die-cut sticker decoration for a desktop app, ${st}, square 1:1 (512×512). Subject: ${desc}. Palette harmonised with ${hex}.\nStrict cutout rules: a single charming original mascot or prop with clean crisp outer contour (subtle die-cut rim optional), centered with clean margin on a completely flat, uniform solid #FFFFFF white background (or transparent PNG) for effortless one-click cutout. Readable and balanced around 120–180 px.\nForbidden: no background scene, no cast shadow touching edges, no text, watermark, frame, or copyrighted third-party characters.`
      : `单个独立的桌面应用界面挂件贴纸素材，${st}，正方形 1:1（建议 512×512）。挂件主题：${desc}。配色与 ${hex} 协调。\n严格抠图要求：单个完整的原创小物或萌物，外轮廓清晰利落，居中且四周留白，背景必须是完全平坦均匀的纯白纯色底（#FFFFFF，支持透明底 PNG 更好），方便导入工坊后一键去纯色底。缩放到 120–180 px 贴在输入框上沿或角落时依然精致。\n禁止项：不要环境背景、不要拖尾投影、不要文字和水印、不要使用已有版权角色。`
  }

  // pet
  const desc = cleanSub || (isEn ? 'an original chibi starlight witch mascot' : '一位原创 Q 版星象小魔女桌宠')
  return isEn
    ? `ONE full-body cute original desktop pet mascot sprite, ${st}, square 1:1 (512×512). Character: ${desc}. Accent colours harmonised with ${hex}.\nStrict cutout rules: full-body 2-head-tall chibi proportions, standing upright and centered with clean blank margin on all 4 sides, facing slightly toward the viewer with expressive eyes and clean silhouette; completely flat, uniform solid #FFFFFF white background (or transparent PNG) for one-click cutout in Studio.\nForbidden: no cropped feet/head, no ground shadow, no background scenery, no text, no multiple poses, and no existing copyrighted characters.`
    : `单个完整的原创 Q 版桌面宠物立绘素材，${st}，正方形 1:1（建议 512×512）。桌宠角色：${desc}。主色调与 ${hex} 协调。\n严格抠图要求：二头身可爱 Q 版全身立绘，人物完整居中、头顶和脚底四周留出干净边距，微微面向镜头、神态灵动、轮廓线清晰；背景必须是完全均匀的纯白纯色底（#FFFFFF，支持透明底 PNG 更佳），以便导入工坊时自动一键去底。\n禁止项：不要裁切头脚、不要地面投影和背景场景、不要多视图拼图、不要文字水印、不要使用已有商业版权角色。`
}

export const aiAssetUi = {
  tabsLabel: () => pick('选择要 AI 生成的素材类型', 'Choose asset type to prompt'),
  openPromptBtn: () => pick('AI 提示词', 'AI prompt'),
  guideTitle: () => pick('3 步零基础 AI 做皮肤', '3-step AI skin workflow'),
  guideSteps: () => [
    pick('选下方类型与预设词', 'Pick asset & preset'),
    pick('复制发给任意 AI 绘图工具', 'Paste in any AI art tool'),
    pick('回工坊拖入或一键上传去底', 'Drop or upload with auto-cutout'),
  ],
  guideLink: () => pick('完整 AI 创作教学 ↗', 'Full AI guide ↗'),
  tabName: item => pick(item.zh, item.en),
  lead: type => ({
    background: pick('没有合适的图，就把提示词复制到常用的 AI 绘图工具里生成一张，再拖进画布。构图已经按 cc-haha 写好：左边和中间留给侧栏和对话，细节放在右侧和底部。', 'Copy this prompt into your favourite AI image generator, then drop the result onto the canvas. The layout keeps the left and centre calm for the sidebar and chat.'),
    frame: pick('用 AI 生成专属「边框花纹」九宫格贴图！提示词已强制要求中间 70% 彻底留白、四角对称，生成后直接在「03 部件 → 边缘纹样 → 用我的图」上传即可贴合输入框。', 'Generate a custom 9-slice border frame with AI! The prompt keeps the inner 70% pure empty white for clean slicing—upload it under 03 Parts → Border ornament → Custom.'),
    particle: pick('用 AI 生成专属「动态粒子」（星晶、花瓣、纸鹤、像素心等）！提示词已锁定纯色底与单元素居中，生成后去「04 装饰 → 飘在空中 → 用我的图」上传并可一键自动去底。', 'Generate custom floating particle sprites with AI! The prompt enforces a single centred motif on a flat solid backdrop for one-click cutout under 04 Decor → Custom particle.'),
    sticker: pick('用 AI 生成专属「界面挂件」（趴边萌宠、小摆件、徽章等）！生成后去「04 装饰 → 挂件」上传，纯色底会自动一键抠图，可自由摆在输入框上沿或角落。', 'Generate custom UI stickers with AI! Upload under 04 Decor → Stickers—solid backdrops are removed automatically so it sits cleanly on the composer or corners.'),
    pet: pick('用 AI 生成专属「原创桌宠形象」！生成后去「04 装饰 → 桌宠」上传并自动去底，换肤器安装主题后会把它放进 cc-haha 桌宠窗口陪你写代码。', 'Generate an original chibi desktop pet with AI! Upload under 04 Decor → Desktop pet with automatic cutout; the manager adds it to cc-haha’s pet window.'),
  }[type] || ''),
  placeholder: type => ({
    background: pick('例如：月夜里的天文台书房', 'e.g. Moonlit antique observatory study'),
    frame: pick('例如：鎏金星象仪与新月卷草细边框', 'e.g. Gilt astrolabe & crescent filigree border'),
    particle: pick('例如：晶莹剔透的四角星芒魔导水晶', 'e.g. Translucent four-point star crystal'),
    sticker: pick('例如：趴在输入框边缘探头的原创小黑猫', 'e.g. Cute black cat peeking over an edge'),
    pet: pick('例如：戴星空帽抱星瓶的 Q 版星象小魔女', 'e.g. Chibi starlight witch holding a star jar'),
  }[type] || ''),
  footerTip: type => ({
    background: pick('建议横幅 16:10、至少 2560×1600，不要把飘雪或花瓣画死在图里（动效在“装饰”里实时叠加）。生成后拖进画布即可自动配色并查可读性。', 'Recommended 16:10 at 2560×1600+. Avoid baking snow or petals into the wallpaper (live effects overlay in Decor). Drop onto the canvas to auto-extract colours.'),
    frame: pick('导入要求：静态 PNG / WebP（≤512×512、≤300 KB）。若生成图中间是纯白底，先用透明底输出或抠掉中间留白再上传九宫格切片效果最佳。', 'Import specs: static PNG/WebP (≤512×512, ≤300 KB) with a transparent centre so 9-slice framing never covers your input text.'),
    particle: pick('导入后工坊会自动缩放到 256×256 以内（≤200 KB）并自动检测去除纯色底；在「04 装饰」可自由调飘落 / 上升 / 漂浮运动方式与风场。', 'Studio automatically resizes to ≤256×256 (≤200 KB) and strips flat solid backdrops; pick fall / rise / float motion & wind in 04 Decor.'),
    sticker: pick('支持 PNG / WebP / JPG / GIF，纯色底导入时自动一键去底；支持锚定在标题上方、输入框上沿、角落或侧栏底部水印。', 'Supports PNG/WebP/JPG/GIF with automatic solid-backdrop cutout; anchor above the title, on the composer edge, corners, or sidebar watermark.'),
    pet: pick('支持 PNG / WebP / JPG / GIF，纯色底导入时自动一键去底；上传后可给桌宠起名字并写一句介绍，随 .zip 主题包一起打包分享。', 'Supports PNG/WebP/JPG/GIF with automatic solid-backdrop cutout; name your pet and bundle it right inside your exported .zip theme pack.'),
  }[type] || ''),
  jumpBtn: type => ({
    frame: pick('去「03 部件」上传边框 ↗', 'Upload in 03 Parts ↗'),
    particle: pick('去「04 装饰」上传粒子 ↗', 'Upload in 04 Decor ↗'),
    sticker: pick('去「04 装饰」上传挂件 ↗', 'Upload in 04 Decor ↗'),
    pet: pick('去「04 装饰」上传桌宠 ↗', 'Upload in 04 Decor ↗'),
  }[type] || ''),
  copiedToast: type => ({
    background: pick('已复制背景图提示词。生成好图后直接拖进画布就行。', 'Wallpaper prompt copied. Drop the generated image onto the canvas.'),
    frame: pick('已复制边框花纹提示词。生成后点「去 03 部件上传边框」即可贴合输入框。', 'Border frame prompt copied. Upload it under 03 Parts → Custom frame.'),
    particle: pick('已复制动态粒子提示词。生成后去「04 装饰 → 用我的图」上传并可一键去底。', 'Particle prompt copied. Upload it under 04 Decor → Custom particle.'),
    sticker: pick('已复制挂件提示词。生成后去「04 装饰 → 挂件」上传，纯色底会自动抠图。', 'Sticker prompt copied. Upload it under 04 Decor → Stickers.'),
    pet: pick('已复制桌宠提示词。生成后去「04 装饰 → 桌宠」上传即可一键去底并打包。', 'Desktop pet prompt copied. Upload it under 04 Decor → Desktop pet.'),
  }[type] || ''),
  jumpedToast: type => ({
    frame: pick('已切到「03 部件 → 边框用我的图」，点「上传边框图」导入 AI 生成的九宫格花纹。', 'Opened 03 Parts → Custom frame. Click Upload frame to import your AI border.'),
    particle: pick('已切到「04 装饰 → 自定义粒子」，点「上传粒子图」导入 AI 生成的动态粒子。', 'Opened 04 Decor → Custom particle. Click Upload sprite to import your AI particle.'),
    sticker: pick('已切到「04 装饰 → 挂件」，点「上传挂件」导入 AI 生成的贴纸并自动去底。', 'Opened 04 Decor → Stickers. Click Upload sticker to import with auto-cutout.'),
    pet: pick('已切到「04 装饰 → 桌宠」，点「上传一张图做桌宠」导入你的原创 AI 桌宠。', 'Opened 04 Decor → Desktop pet. Click Upload pet image to import with auto-cutout.'),
  }[type] || ''),
  generateBtn: type => ({
    background: pick('站内直接生成背景图', 'Generate wallpaper here'),
    frame: pick('站内直接生成边框花纹', 'Generate border frame here'),
    particle: pick('站内直接生成粒子精灵', 'Generate particle sprite here'),
    sticker: pick('站内直接生成界面挂件', 'Generate sticker here'),
    pet: pick('站内直接生成桌宠形象', 'Generate desktop pet here'),
  }[type] || pick('站内直接生成', 'Generate here')),
  generatingStatus: type => ({
    background: pick('正在生成背景图，请稍候…', 'Generating wallpaper…'),
    frame: pick('正在生成九宫格边框花纹，请稍候…', 'Generating 9-slice border frame…'),
    particle: pick('正在生成动态粒子精灵，请稍候…', 'Generating particle sprite…'),
    sticker: pick('正在生成界面挂件，请稍候…', 'Generating sticker…'),
    pet: pick('正在生成 Q 版桌宠形象，请稍候…', 'Generating desktop pet…'),
  }[type] || pick('正在生成素材，请稍候…', 'Generating asset…')),
  generatedToast: (type, cut) => ({
    background: pick('已生成背景图并载入画布，可继续调整配色和可读性。', 'Generated wallpaper loaded on canvas. You can tune palette and readability.'),
    frame: cut
      ? pick('已生成专属边框花纹并自动抠空纯白中央，可微调四边切片宽度。', 'Generated border frame applied with transparent center. Adjust slice widths as needed.')
      : pick('已生成专属边框花纹并套用到输入框，可微调四边切片宽度。', 'Generated border frame applied to the composer.'),
    particle: cut
      ? pick('已生成自定义粒子精灵并自动去掉纯色底，可在「04 装饰」调整飘落与风场。', 'Generated particle sprite applied with solid backdrop removed.')
      : pick('已生成自定义粒子精灵，可在「04 装饰」调整飘落与风场。', 'Generated particle sprite applied under 04 Decor.'),
    sticker: cut
      ? pick('已生成界面挂件并自动去掉纯色底，可在下方调位置和大小。', 'Generated sticker added with solid backdrop removed.')
      : pick('已生成界面挂件，可在下方调位置和大小。', 'Generated sticker added to the preview.'),
    pet: cut
      ? pick('已生成原创桌宠并自动去掉纯色底，可以给它起个名字。', 'Generated desktop pet applied with solid backdrop removed.')
      : pick('已生成原创桌宠，可以给它起个名字。', 'Generated desktop pet applied.'),
  }[type] || pick('已生成并应用素材。', 'Generated asset applied.')),
}

export const aiMcpUi = {
  intro: () => pick(
    '这不是提示词外壳：桌面换肤器内置标准 <b>JSON-RPC 2.0 本地 stdio MCP 服务</b>（<b>11 个工具 · 5 个只读资源 · 3 个原生工作流 · 免 Node.js</b>）。接入 <b>cc-haha、Claude Code、Codex、Cursor、Antigravity、OpenCode</b> 后，AI 可直接调用工具生成并自动抠底<b>专属壁纸、九宫格边框花纹、自定义动态粒子、挂件与桌宠</b>，过完 54 项体检并零重启热更新 cc-haha。',
    'Not a prompt wrapper: the desktop manager ships a spec-compliant <b>JSON-RPC 2.0 local stdio MCP server</b> (<b>11 tools · 5 resources · 3 native prompts · zero Node.js</b>). Connect it in <b>cc-haha, Claude Code, Codex, Cursor, Antigravity or OpenCode</b> to build &amp; auto-cutout <b>custom wallpapers, bespoke 9-slice borders, custom animated particle sprites, stickers and pets</b>, pass all 54 checks and hot-apply live in cc-haha.'
  ),
  copyLabel: () => pick('复制', 'Copy'),
  copiedToast: () => pick('已复制到剪贴板，可直接发给 AI 助手或粘贴到终端。', 'Copied — paste straight into your AI assistant or terminal.'),
  copyFailedToast: () => pick('浏览器阻止了自动复制，请手动选中上方文字复制。', 'Browser blocked clipboard access — please select and copy the text above.'),
  guideBtn: () => pick('完整 MCP 协议与 11 工具文档 ↗', 'Full MCP spec & 11-tool guide ↗'),
  installLink: () => pick('下载换肤器 ↗', 'Download manager ↗'),
  cards: () => [
    {
      id: 'register',
      title: pick('1. 接入真实本地 stdio MCP（Windows 一行安全写入 ~/.claude.json，自动备份 .bak）', '1. Connect local stdio MCP (Windows one-line safe register, auto .bak)'),
      cmd: true,
      text: `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\\cc-haha-skin\\register-cchaha-mcp.ps1"`,
    },
    {
      id: 'craft',
      title: pick('2. 填空生成专属指令：勾好要 AI 定制的壁纸、边框、粒子与风格，一键复制', '2. Fill-in-the-blank MCP builder: pick wallpaper, border, particles & style, then copy'),
      builder: true,
      cmd: false,
      text: pick(
        '用 cc-haha-skin 本地 MCP 帮我做一套「雨夜赛博书房」主题：先调 get_cchaha_status 检查环境，再调 get_asset_prompt 分别生成 16:10 背景图（background）、专属九宫格边框花纹（frame）、专属动态粒子图（particle，支持 fall/rise/float 轨迹）与挂件/桌宠（sticker/pet）的构图/抠图提示词（也可调 list_design_options 选内置花纹与动效）；拿到图后传给 build_theme_pack 的 backgroundPath / frameImagePath / particleImagePath / petImagePath 自动抠白底并打包，经 audit_theme_pack 跑满 54 项体检（不达标用 repair_theme_pack 修好），再用 install_theme_pack（activate: true）零重启热更新 cc-haha。',
        'Use the cc-haha-skin local MCP to craft a custom “Rainy Cyber Study” theme: check readiness with get_cchaha_status, call get_asset_prompt for a 16:10 background, a bespoke 9-slice frame, a custom animated particle sprite (fall/rise/float) and optional sticker/pet (or pick built-ins via list_design_options), pass paths to build_theme_pack (frameImagePath, particleImagePath, particleHabit, stickerPaths, petImagePath) for auto-cutout & packing, run 54 checks with audit_theme_pack (repair_theme_pack if needed), and live-apply in cc-haha via install_theme_pack (activate: true).'
      ),
    },
    {
      id: 'tweak',
      title: pick('3. 接入后示例：实时微调通透度、毛玻璃、动效与昼夜切肤', '3. Connected example: live-tweak opacity, glass, effects & day/night'),
      cmd: false,
      text: pick(
        '用 tweak_cchaha_theme 把当前 cc-haha 主题的背景调通透一点（surface: 0.2）、开启毛玻璃、动效降到 0.4，并设置早上 07:00 自动切浅色主题、晚上 19:00 自动切深色主题。',
        'Use tweak_cchaha_theme to make my active cc-haha theme more translucent (surface: 0.2), enable frosted glass, lower effects to 0.4, and schedule light mode at 07:00 and dark mode at 19:00.'
      ),
    },
    {
      id: 'install',
      title: pick('4. 还没装换肤器？一句话让带终端权限的 AI 装好并挂载 MCP', '4. Haven’t installed yet? Let an AI with terminal access install & connect MCP'),
      cmd: false,
      text: pick(
        '帮我安装 cc-haha-skin 桌面换肤器（从 https://cc-haha-skin.com/help/#install 下载适合我系统的最新版，只装用户目录、不改原版 cc-haha），并把安装包自带的本地 MCP（cc-haha-skin-mcp）配置进当前客户端，最后用 get_cchaha_status 和 list_local_themes 验证。',
        'Please install the latest cc-haha-skin desktop manager for my OS from https://cc-haha-skin.com/help/?lang=en#install (per-user install only; do not modify cc-haha), connect its bundled local MCP launcher (cc-haha-skin-mcp) in this client, and verify with get_cchaha_status and list_local_themes.'
      ),
    },
  ],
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

export const editorialUi = {
  pickShort: () => pick('点选改色', 'Recolor'),
  pickTitle: () => pick('开启后可直接点击画布中的侧栏、输入框、按钮或正文修改配色角色', 'Click any region on the preview canvas to edit its palette role'),
  compareShort: () => pick('对比原版', 'Original'),
  dualShort: () => pick('双版同看', 'Dual'),
  safeShort: () => pick('构图线', 'Guides'),
  focusShort: focused => focused ? pick('返回编辑', 'Exit') : pick('专注', 'Focus'),
  stageMatShort: mode => ({
    auto: pick('自动衬底', 'Auto mat'),
    dark: pick('暗房衬底', 'Dark mat'),
    light: pick('浅纸衬底', 'Light mat'),
  }[mode] || pick('自动衬底', 'Auto mat')),
  stageMatTitle: (mode, tone) => {
    const toneName = tone === 'dark' ? pick('暗房', 'dark') : pick('浅纸', 'light')
    return mode === 'auto'
      ? pick(`画布衬底：自动跟随当前版本（现为${toneName}）。点击切换反差衬底`, `Stage mat: auto (${toneName}). Click to inspect against the opposite backdrop`)
      : pick(`画布衬底：锁定${toneName}。点击切换或恢复自动`, `Stage mat: locked ${toneName}. Click to cycle or return to auto`)
  },
  stageInfoLabel: () => pick('查看预览说明', 'Toggle preview disclaimer'),
  quickExportText: () => pick('导出 .zip', 'Export .zip'),
  quickExportTitle: (state, fails) => {
    if (state === 'bad') return pick('有未应用的部件 CSS，点击前往「06 导出」检查', 'Unapplied component CSS pending — click to open 06 Export')
    if (state === 'warn') return pick(`有 ${fails} 项可读性建议检查，点击前往「06 导出」查看`, `${fails} readability check(s) need review — click to open 06 Export`)
    return pick('直达「06 导出」检查清单并下载 .zip 主题包', 'Jump to 06 Export to review checklist & download .zip')
  },
  cssRecipesHeading: () => pick('起步配方', 'Starter recipes'),
  cssRecipesHint: () => pick('点按插入已验证的安全 CSS，再点“应用 CSS”预览', 'Click to insert a verified Safe CSS rule, then click Apply CSS'),
  cssVarsHeading: () => pick('插入变量', 'Insert variable'),
  cssRecipeInserted: name => pick(`已插入「${name}」，点击“应用 CSS”生效。`, `Inserted “${name}” — click Apply CSS to preview.`),
  cssRecipeExists: name => pick(`「${name}」已在 CSS 草稿中。`, `“${name}” is already in the CSS draft.`),
}

export const SAFE_CSS_RECIPES = [
  {
    id: 'quiet-sidebar',
    zh: '安静侧栏',
    en: 'Quiet sidebar',
    css: 'sidebar { border-right: 1px solid var(--cc-bd); background-color: var(--cc-s0); }',
  },
  {
    id: 'focused-composer',
    zh: '聚焦输入区',
    en: 'Focused composer',
    css: 'composer { border: 1px solid var(--cc-ac-border); border-radius: 18px; box-shadow: 0 4px 16px rgba(var(--cc-ac-rgb), 0.14); }',
  },
  {
    id: 'soft-messages',
    zh: '柔和消息',
    en: 'Soft messages',
    css: 'message { border: 1px solid var(--cc-bd); border-radius: 16px; line-height: 1.65; }',
  },
  {
    id: 'crisp-code',
    zh: '精致代码块',
    en: 'Crisp code block',
    css: 'code { border: 1px solid var(--cc-bd2); border-radius: 12px; font-size: 13px; line-height: 1.6; }',
  },
  {
    id: 'refined-popover',
    zh: '清透弹层',
    en: 'Refined popover',
    css: 'popover { background-color: var(--cc-s1); border: 1px solid var(--cc-bd2); border-radius: 14px; box-shadow: 0 6px 20px rgba(var(--cc-t1-rgb), 0.12); }',
  },
]

export const SAFE_CSS_VARS = [
  { token: 'bg', name: '--cc-bg', zh: '页面底色', en: 'Canvas bg' },
  { token: 's0', name: '--cc-s0', zh: '侧栏底色', en: 'Sidebar surface' },
  { token: 's1', name: '--cc-s1', zh: '浮层底色', en: 'Panel surface' },
  { token: 's2', name: '--cc-s2', zh: '控件底色', en: 'Control surface' },
  { token: 'ac', name: '--cc-ac', zh: '强调色（边框）', en: 'Accent (border)' },
  { token: 'ac-soft', name: '--cc-ac-soft', zh: '淡强调底色', en: 'Soft accent bg' },
  { token: 'ac-border', name: '--cc-ac-border', zh: '强调边框', en: 'Accent border' },
  { token: 'bd', name: '--cc-bd', zh: '常规边框', en: 'Subtle border' },
  { token: 'bd2', name: '--cc-bd2', zh: '清晰边框', en: 'Stronger border' },
  { token: 't1', name: '--cc-t1', zh: '主文字色（边框）', en: 'Primary ink (border)' },
]
