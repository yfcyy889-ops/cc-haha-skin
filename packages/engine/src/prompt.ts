/**
 * Composition-safe AI prompt builders for all 5 cc-haha-skin asset types:
 * - background: 16:10 layout (quiet left 18% sidebar, calm center 60% title/composer, rich right/bottom edges)
 * - frame:      1:1 9-slice composer border frame (outer 12–16% ornaments, inner 70% pure #FFFFFF empty center)
 * - particle:   1:1 isolated single floating ambient sprite on flat #FFFFFF for clean auto-cutout
 * - sticker:    1:1 isolated die-cut UI sticker on flat #FFFFFF
 * - pet:        1:1 full-body chibi desktop pet mascot on flat #FFFFFF
 *
 * Kept in verbatim parity with apps/studio/src/prompt.js and apps/studio/src/craft-ui.js.
 */

export type PromptAssetType = 'background' | 'frame' | 'particle' | 'sticker' | 'pet'
export type PromptStyle = 'anime' | 'watercolor' | 'ink' | 'photo' | 'pixel' | 'minimal'
export type PromptMood = 'light' | 'dark'
export type PromptPerson = 'none' | 'right'
export type PromptLang = 'zh' | 'en'

export const PROMPT_ASSET_TYPES: readonly PromptAssetType[] = ['background', 'frame', 'particle', 'sticker', 'pet']
export const PROMPT_STYLES: readonly PromptStyle[] = ['anime', 'watercolor', 'ink', 'photo', 'pixel', 'minimal']

const PROMPT = {
  zh: {
    style: {
      anime: '日系 ACG 动画电影风格的手绘背景插画，光影和材质细节精致',
      watercolor: '水彩绘本风格插画，纸张肌理柔和，晕染自然',
      ink: '国风水墨淡彩插画，留白讲究，笔触含蓄',
      photo: '写实风格摄影，自然光，浅景深，画面干净',
      pixel: '精致的像素艺术场景，16 位游戏风格，色彩克制',
      minimal: '极简建筑光影与纸张/织物细腻肌理背景，层次克制、大片留白',
    } as Record<PromptStyle, string>,
    mood: {
      light: '明亮柔和的白天光线，整体偏浅',
      dark: '安静的夜晚或黄昏色调，整体偏暗',
    } as Record<PromptMood, string>,
    person: {
      none: '画面中没有人物。',
      right: '画面最右侧（横向 85%–96% 的位置）有一位原创成年角色，身高约占画面高度的 30%，侧身望向画面中间，衣着得体；角色不进入中间区域。',
    } as Record<PromptPerson, string>,
    build: (st: string, subject: string, mood: string, hex: string, person: string) =>
      `一张原创的${st}，用作电脑桌面应用的背景图，横幅 16:10，高分辨率（建议 2560×1600）。画面主题：${subject || '安静的风景'}。${mood}，主色调与 ${hex} 协调。\n构图要求：画面左侧约 18% 保持安静、低细节（会被侧栏盖住）；中间约 60% 是大块、平缓、低细节的天空、墙面或远景，明暗过渡均匀，不要中央亮斑或暗块（标题和输入框在这里）；丰富的细节集中在画面右侧边缘和底部边缘。${person}\n禁止项：不要任何文字、界面、logo、边框和水印；不要把飘雪、花瓣、雨丝、光斑或粒子特效画死在图里（动效会由 cc-haha-skin 实时叠加）；不要模仿任何已有的角色、作品或画师。`,
  },
  en: {
    style: {
      anime: 'hand-painted Japanese anime film background illustration with refined lighting and material detail',
      watercolor: 'watercolour storybook illustration with soft paper texture and gentle washes',
      ink: 'Chinese ink-wash painting in light colour, with generous empty space and restrained brushwork',
      photo: 'realistic photograph, natural light, shallow depth of field, clean composition',
      pixel: 'detailed pixel-art scene in a 16-bit game style with a restrained palette',
      minimal: 'minimalist architectural light and subtle paper or linen texture with restrained contrast and generous negative space',
    } as Record<PromptStyle, string>,
    mood: {
      light: 'Bright, soft daylight, light overall',
      dark: 'A quiet night or dusk mood, dark overall',
    } as Record<PromptMood, string>,
    person: {
      none: 'No people.',
      right: 'An ORIGINAL adult character stands at the FAR RIGHT (85–96% across), about 30% of the image height, half turned toward the middle, modestly dressed, never entering the central area.',
    } as Record<PromptPerson, string>,
    build: (st: string, subject: string, mood: string, hex: string, person: string) =>
      `ONE original ${st}, used as a desktop app wallpaper, landscape 16:10, high resolution (2560×1600 recommended). Subject: ${subject || 'a quiet landscape'}. ${mood}, palette in harmony with ${hex}.\nComposition for a productivity app: the LEFT 18% stays quiet and low-detail (a sidebar covers it); the MIDDLE 60% is a calm, low-detail sky, wall or distant view with even tones and no central bright spot or dark blot (the title and input box sit there); put the rich detail along the RIGHT edge and the BOTTOM edge. ${person}\nDo not include any text, UI, logo, frame or watermark; do not bake falling snow, petals, rain, bokeh or particle effects into the static image (live ambient effects are overlaid by cc-haha-skin); no existing characters or works, and no imitation of a specific artist.`,
  },
}

const ASSET_STYLE_MAP: Record<PromptLang, Record<PromptStyle, string>> = {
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

export function buildAiPrompt({
  lang = 'zh',
  style = 'anime',
  mood = 'light',
  person = 'none',
  subject = '',
  hex = '',
}: {
  lang?: PromptLang
  style?: PromptStyle
  mood?: PromptMood
  person?: PromptPerson
  subject?: string
  hex?: string
}): string {
  const L = PROMPT[lang] || PROMPT.zh
  return L.build(
    L.style[style] || L.style.anime,
    String(subject).slice(0, 80),
    L.mood[mood] || L.mood.light,
    hex,
    L.person[person] || L.person.none,
  )
}

export function buildAiAssetPrompt({
  assetType = 'background',
  lang = 'zh',
  style = 'anime',
  mood = 'light',
  person = 'none',
  subject = '',
  hex = '#A07B3E',
}: {
  assetType?: PromptAssetType
  lang?: PromptLang
  style?: PromptStyle
  mood?: PromptMood
  person?: PromptPerson
  subject?: string
  hex?: string
}): string {
  if (assetType === 'background') {
    return buildAiPrompt({ lang, style, mood, person, subject, hex })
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
