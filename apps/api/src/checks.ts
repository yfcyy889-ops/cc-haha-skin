import {
  LICENSES, PackError, ThemeFileError, check, checkSyntax, designTokens, encodeShareCode, licenseId, layoutAlphas, readThemePack, readZip, scanPicture, sha256Hex, surfaceAlphas, syntaxColors,
  type DesignStyle, type DesignSticker, type Presentation, type ReadPack, type SkinEffects, type SyntaxColors, type ThemeTokens, type Variant,
} from '../../../packages/engine/src/index.ts'

/**
 * The automatic checks every submission goes through before a person reviews
 * it. They reuse the engine — the same rules the studio shows and cc-haha's
 * importer applies — plus a few that only matter for publishing: no stray
 * files, no photo metadata, pictures of sane size.
 */

/**
 * One line of the automatic check. `label` and `detail` are Chinese, as shown
 * on Chinese pages. When the detail carries names or numbers, `detailKey` is
 * its template and `params` the values, so the site can show it in another
 * language: params named t_… are words to translate, arrays are lists of
 * templates ({ key, params }) or plain words.
 */
export type CheckParams = Record<string, string | number | Array<string | { key: string; params: CheckParams }>>
export type CheckItem = { id: string; label: string; ok: boolean; level: 'error' | 'warning' | 'info'; detail?: string; detailKey?: string; params?: CheckParams }

/** Fill a template the way the site does, for the Chinese `detail`. */
export function fillDetail(key: string, params: CheckParams = {}): string {
  return key.replace(/\{(\w+)\}/g, (m, k) => {
    const v = params[k]
    if (v === undefined) return m
    if (Array.isArray(v)) return v.map(x => (typeof x === 'string' ? x : fillDetail(x.key, x.params))).join('；')
    return String(v)
  })
}
/** A check item whose detail has values in it. */
export const withDetail = (key: string, params: CheckParams) => ({ detail: fillDetail(key, params), detailKey: key, params })

export type PictureInfo = { ext: 'webp' | 'png' | 'jpg'; mimeType: string; w: number; h: number; data: Uint8Array }

/** What the site needs to show a theme without opening its pack. */
export type Summary = {
  defaultVariant: Variant
  radius: number
  inputs: { nh: number; nc: number; ah: number; acc: number }
  layout: NonNullable<ReadPack['design']['background']> | null
  alphas: Record<Variant, ReturnType<typeof surfaceAlphas>> | null
  tokens: Record<Variant, ThemeTokens>
  code: string
  readability: Record<Variant, { pass: number; total: number }>
  picture: { ext: string; w: number; h: number } | null
  /** Added with effects and stickers; absent in summaries written before. */
  style?: DesignStyle | null
  presentation?: Presentation | null
  syntax?: Record<Variant, SyntaxColors> | null
  effects?: SkinEffects | null
  /** Optional custom particle sprites keyed by pack filename (`particle.png`, `particle-2.webp`). */
  particleSprites?: Record<string, { key: string; w: number; h: number }>
  /** Optional custom 9-slice composer border image (`frame.png` / `frame.webp`). */
  frameImage?: { key: string; w: number; h: number } | null
  /** Each sticker as the design places it, with where its picture is kept (`media/<sha256>.<ext>`). */
  stickers?: Array<DesignSticker & { key: string; w: number; h: number }>
  pet?: { name: string; description: string | null; key: string; w: number; h: number } | null
}

/** A sticker or pet picture to keep next to the background picture. */
export type MediaFile = { key: string; data: Uint8Array; mimeType: string }

export type Inspection = {
  ok: boolean
  items: CheckItem[]
  pack: ReadPack | null
  picture: PictureInfo | null
  summary: Summary | null
  media: MediaFile[]
}

const ALLOWED_FILES = new Set([
  'manifest.json', 'theme.json', 'background.webp', 'background.png', 'background.jpg', 'background.jpeg', 'LICENSE.txt', 'README.txt',
  'particle.png', 'particle.webp', 'particle-2.png', 'particle-2.webp', 'frame.png', 'frame.webp',
  ...[1, 2, 3, 4].flatMap(n => [`sticker-${n}.png`, `sticker-${n}.webp`]), 'pet.png', 'pet.webp',
])
const PACK_MESSAGES: Record<string, string> = {
  'not-a-zip': '这不是有效的 .zip 文件。',
  'too-large': '主题包超过 32 MB。',
  'unsafe-archive': '主题包里有不安全或过大的文件（链接、可疑路径、加密或压缩炸弹）。',
  'checksum-mismatch': '主题包里的文件和 manifest.json 记录的不一致，可能被改动过。',
}

/* ── pictures: the engine reads them (packages/engine/src/image.ts) ── */

export { scanPicture }

/* ── the inspection ────────────────────────────────────────────────── */

export async function inspectPack(bytes: Uint8Array): Promise<Inspection> {
  const items: CheckItem[] = []
  const add = (id: string, label: string, ok: boolean, level: CheckItem['level'] = 'error', detail?: string | ReturnType<typeof withDetail>) =>
    items.push({ id, label, ok, level, ...(typeof detail === 'string' ? { detail } : detail ?? {}) })
  const done = (): Inspection => ({ ok: items.every(i => i.ok || i.level !== 'error'), items, pack, picture, summary, media })
  const media: MediaFile[] = []
  let pack: ReadPack | null = null
  let picture: PictureInfo | null = null
  let summary: Summary | null = null

  let files: Map<string, Uint8Array>
  try { files = await readZip(bytes) }
  catch (e) {
    add('zip', '主题包能安全读取', false, 'error', (e instanceof PackError && PACK_MESSAGES[e.code]) || '主题包读不出来。')
    return done()
  }
  add('zip', '主题包能安全读取', true)

  const stray = [...files.keys()].filter(n => !ALLOWED_FILES.has(n))
  add('files', '只含主题包该有的文件', !stray.length, 'error', stray.length ? withDetail('多出了：{files}。主题包只能有 manifest.json、theme.json、背景图、挂件、桌宠、LICENSE.txt 和 README.txt。', { files: stray.slice(0, 5).join(', ') }) : undefined)

  if (!files.has('manifest.json')) {
    add('manifest', '有 manifest.json', false, 'error', '投稿需要完整的主题包：请从工坊的“导出”下载，再上传。')
    return done()
  }

  try { pack = await readThemePack(files) }
  catch (e) {
    const msg = e instanceof PackError ? PACK_MESSAGES[e.code] : e instanceof ThemeFileError ? withDetail(e.template, e.params) : '主题包读不出来。'
    add('theme', 'manifest.json 和 theme.json 有效、文件和清单一致', false, 'error', msg)
    return done()
  }
  add('theme', 'manifest.json 和 theme.json 有效、文件和清单一致', true)

  const info = pack.info
  add('name', '有名称', !!info?.name, 'error', info?.name ? undefined : '在工坊“导出 → 作品信息”里填一个名称。')
  const known = info?.license && licenseId(info.license)
  add('license', '写明了许可', !!known, 'error', known ? withDetail('{t_license}', { t_license: LICENSES[known].label }) : '许可没写，或不是 CC0、允许改作、仅限个人使用、保留所有权利之一。')

  const tokens = designTokens(pack.design)
  const d = pack.design
  const readability = {} as Summary['readability']
  const failingPrimary: Array<{ key: string; params: CheckParams }> = []
  const failingSecondary: Array<{ key: string; params: CheckParams }> = []
  for (const v of ['light', 'dark'] as const) {
    const results = check(tokens[v])
    readability[v] = { pass: results.filter(r => r.pass).length, total: results.length }
    for (const r of results.filter(r => !r.pass)) {
      const entry = { key: '{t_variant}：{t_rule}（{ratio} / {min}）', params: { t_variant: v === 'light' ? '浅色' : '深色', t_rule: r.label, ratio: r.ratio.toFixed(2), min: r.min } }
      if (v === d.mode) failingPrimary.push(entry)
      else failingSecondary.push(entry)
    }
  }
  const failingAll = [...failingPrimary, ...failingSecondary]
  add('readability', '浅色、深色都通过 cc-haha 的可读性规则', !failingAll.length, failingPrimary.length ? 'error' : 'warning', failingAll.length
    ? withDetail('{list}。在工坊里点“一键提高可读性”后重新导出。', { list: failingAll.slice(0, 6) })
    : withDetail('浅色 {light} 条、深色 {dark} 条全部通过', { light: readability.light.total, dark: readability.dark.total }))

  if (d.style?.syntax) {
    const bad: Array<{ key: string; params: CheckParams }> = []
    for (const v of ['light', 'dark'] as const) {
      for (const r of checkSyntax(syntaxColors(tokens[v], v), tokens[v]).filter(r => !r.pass)) bad.push({ key: '{t_variant}：{t_rule}（{ratio} / {min}）', params: { t_variant: v === 'light' ? '浅色' : '深色', t_rule: r.label, ratio: r.ratio.toFixed(2), min: r.min } })
    }
    add('syntax', '代码高亮的颜色看得清', !bad.length, 'warning', bad.length ? withDetail('{list}。', { list: bad.slice(0, 6) }) : undefined)
  }

  // Stickers and the pet: readThemePack has already refused wrong types, sizes, animation and camera data.
  const stickers: NonNullable<Summary['stickers']> = []
  for (const [i, st] of (d.stickers ?? []).entries()) {
    const pic = pack.stickers[i]
    const scan = scanPicture(pic.data)
    const key = `media/${await sha256Hex(pic.data)}.${st.ext}`
    media.push({ key, data: pic.data, mimeType: pic.mimeType })
    stickers.push({ ...st, key, w: scan.w, h: scan.h })
  }
  let pet: Summary['pet'] = null
  if (d.pet && pack.pet) {
    const scan = scanPicture(pack.pet.data)
    const key = `media/${await sha256Hex(pack.pet.data)}.${d.pet.ext}`
    media.push({ key, data: pack.pet.data, mimeType: pack.pet.mimeType })
    pet = { name: d.pet.name, description: d.pet.description, key, w: scan.w, h: scan.h }
  }
  const particleSprites: Record<string, { key: string; w: number; h: number }> = {}
  for (const [file, pic] of Object.entries(pack.particleSprites ?? {})) {
    const scan = scanPicture(pic.data)
    const ext = pic.mimeType === 'image/webp' ? 'webp' : 'png'
    const key = `media/${await sha256Hex(pic.data)}.${ext}`
    media.push({ key, data: pic.data, mimeType: pic.mimeType })
    particleSprites[file] = { key, w: scan.w, h: scan.h }
  }
  let frameImage: Summary['frameImage'] = null
  if (pack.frameImage) {
    const scan = scanPicture(pack.frameImage.data)
    const ext = pack.frameImage.mimeType === 'image/webp' ? 'webp' : 'png'
    const key = `media/${await sha256Hex(pack.frameImage.data)}.${ext}`
    media.push({ key, data: pack.frameImage.data, mimeType: pack.frameImage.mimeType })
    frameImage = { key, w: scan.w, h: scan.h }
  }
  if (stickers.length || pet || Object.keys(particleSprites).length || frameImage) {
    add('decor', '挂件和桌宠的图片格式、尺寸正确', true, 'info', withDetail(pet ? '{stickers} 个挂件，1 只桌宠' : '{stickers} 个挂件', { stickers: stickers.length }))
    add('decor-review', '挂件和桌宠的图片内容', true, 'info', '和背景图一样，请审核时看一眼图片内容。')
  }

  if (pack.picture) {
    const scan = scanPicture(pack.picture.data)
    const declared = pack.picture.mimeType === 'image/webp' ? 'webp' : pack.picture.mimeType === 'image/png' ? 'png' : 'jpg'
    const typeOk = scan.kind === declared
    add('picture-type', '背景图的格式和文件名一致', typeOk, 'error', typeOk ? undefined : '背景图的内容和扩展名对不上。')
    const sizeOk = scan.w >= 200 && scan.h >= 120 && scan.w <= 8192 && scan.h <= 8192
    add('picture-size', '背景图尺寸在 200×120 到 8192×8192 之间', typeOk && sizeOk, 'error', scan.w ? withDetail('{w}×{h}', { w: scan.w, h: scan.h }) : '读不出尺寸。')
    const hasExif = scan.metadata.includes('EXIF')
    add('picture-metadata', '背景图不带拍摄信息', !scan.metadata.length, hasExif ? 'error' : 'warning', scan.metadata.length ? withDetail('图片里带有 {kinds} 信息，可能包含拍摄地点。在工坊里重新导出会自动去掉。', { kinds: [...new Set(scan.metadata)].join(', ') }) : undefined)
    add('picture-still', '背景图是静态图', !scan.animated, 'error', scan.animated ? '暂时不支持动图背景。' : undefined)
    add('picture-readability', '背景上的文字可读性', true, 'info', '服务器不解码图片，这一项请审核时目测。工坊导出前已按图片像素检查过。')
    if (typeOk) picture = { ext: declared, mimeType: pack.picture.mimeType, w: scan.w, h: scan.h, data: pack.picture.data }
  }

  summary = {
    defaultVariant: d.mode,
    radius: d.radius,
    inputs: { nh: d.nh, nc: d.nc, ah: d.ah, acc: d.acc },
    layout: d.background,
    alphas: d.background ? { light: layoutAlphas(d.background, 'light'), dark: layoutAlphas(d.background, 'dark') } : null,
    tokens,
    code: encodeShareCode({ mode: d.mode, nh: d.nh, nc: d.nc, ah: d.ah, acc: d.acc, radius: d.radius }, d.overrides),
    readability,
    picture: picture ? { ext: picture.ext, w: picture.w, h: picture.h } : null,
    style: d.style ?? null,
    presentation: d.presentation ?? null,
    syntax: d.style?.syntax ? { light: syntaxColors(tokens.light, 'light'), dark: syntaxColors(tokens.dark, 'dark') } : null,
    effects: d.effects ?? null,
    ...(Object.keys(particleSprites).length ? { particleSprites } : {}),
    ...(frameImage ? { frameImage } : {}),
    stickers,
    pet,
  }
  return done()
}

/** Compare a.b.c versions numerically. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  return 0
}
