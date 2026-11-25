/**
 * Composition-safe background image prompt builder for cc-haha's layout:
 * quiet left 18% (sidebar), calm center 60% (title and composer), rich detail
 * at the right and bottom edges, no text/UI/watermarks/baked-in particles.
 * Kept in parity with apps/studio/src/prompt.js.
 */

export type PromptStyle = 'anime' | 'watercolor' | 'ink' | 'photo' | 'pixel' | 'minimal'
export type PromptMood = 'light' | 'dark'
export type PromptPerson = 'none' | 'right'
export type PromptLang = 'zh' | 'en'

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
