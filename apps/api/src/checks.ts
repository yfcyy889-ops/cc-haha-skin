import {
  LICENSES, PackError, ThemeFileError, check, designTokens, encodeShareCode, licenseId, layoutAlphas, readThemePack, readZip, surfaceAlphas,
  type ReadPack, type ThemeTokens, type Variant,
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
}

export type Inspection = {
  ok: boolean
  items: CheckItem[]
  pack: ReadPack | null
  picture: PictureInfo | null
  summary: Summary | null
}

const ALLOWED_FILES = new Set(['manifest.json', 'theme.json', 'background.webp', 'background.png', 'background.jpg', 'background.jpeg', 'LICENSE.txt', 'README.txt'])
const PACK_MESSAGES: Record<string, string> = {
  'not-a-zip': '这不是有效的 .zip 文件。',
  'too-large': '主题包超过 32 MB。',
  'unsafe-archive': '主题包里有不安全或过大的文件（链接、可疑路径、加密或压缩炸弹）。',
  'checksum-mismatch': '主题包里的文件和 manifest.json 记录的不一致，可能被改动过。',
}

/* ── pictures ──────────────────────────────────────────────────────── */

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
const u16be = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1]
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3]
const u32le = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0

type Scanned = { kind: 'webp' | 'png' | 'jpg' | null; w: number; h: number; metadata: string[]; animated: boolean }

/** Read size and metadata blocks from a picture's own structure, without decoding it. */
export function scanPicture(b: Uint8Array): Scanned {
  const out: Scanned = { kind: null, w: 0, h: 0, metadata: [], animated: false }
  if (b.length > 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    out.kind = 'webp'
    for (let at = 12; at + 8 <= b.length;) {
      const tag = ascii(b, at, 4), size = u32le(b, at + 4), body = at + 8
      if (tag === 'VP8X') {
        out.animated = (b[body] & 0x02) !== 0
        out.w = 1 + (b[body + 4] | (b[body + 5] << 8) | (b[body + 6] << 16))
        out.h = 1 + (b[body + 7] | (b[body + 8] << 8) | (b[body + 9] << 16))
      } else if (tag === 'VP8L' && !out.w) {
        const bits = u32le(b, body + 1)
        out.w = 1 + (bits & 0x3fff); out.h = 1 + ((bits >>> 14) & 0x3fff)
      } else if (tag === 'VP8 ' && !out.w) {
        out.w = (b[body + 6] | (b[body + 7] << 8)) & 0x3fff; out.h = (b[body + 8] | (b[body + 9] << 8)) & 0x3fff
      } else if (tag === 'EXIF') out.metadata.push('EXIF')
      else if (tag === 'XMP ') out.metadata.push('XMP')
      else if (tag === 'ANIM' || tag === 'ANMF') out.animated = true
      at = body + size + (size & 1)
    }
  } else if (b.length > 24 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') {
    out.kind = 'png'
    out.w = u32be(b, 16); out.h = u32be(b, 20)
    for (let at = 8; at + 8 <= b.length;) {
      const size = u32be(b, at), tag = ascii(b, at + 4, 4)
      if (tag === 'eXIf') out.metadata.push('EXIF')
      else if (tag === 'iTXt' && ascii(b, at + 8, 17) === 'XML:com.adobe.xmp') out.metadata.push('XMP')
      else if (tag === 'acTL') out.animated = true
      else if (tag === 'IEND') break
      at += 12 + size
    }
  } else if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    out.kind = 'jpg'
    for (let at = 2; at + 4 <= b.length;) {
      if (b[at] !== 0xff) break
      const marker = b[at + 1]
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { at += 2; continue }
      const size = u16be(b, at + 2)
      if (marker === 0xe1 && ascii(b, at + 4, 4) === 'Exif') out.metadata.push('EXIF')
      if (marker === 0xe1 && ascii(b, at + 4, 28) === 'http://ns.adobe.com/xap/1.0/') out.metadata.push('XMP')
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        out.h = u16be(b, at + 5); out.w = u16be(b, at + 7)
      }
      if (marker === 0xda) break
      at += 2 + size
    }
  }
  return out
}

/* ── the inspection ────────────────────────────────────────────────── */

export async function inspectPack(bytes: Uint8Array): Promise<Inspection> {
  const items: CheckItem[] = []
  const add = (id: string, label: string, ok: boolean, level: CheckItem['level'] = 'error', detail?: string | ReturnType<typeof withDetail>) =>
    items.push({ id, label, ok, level, ...(typeof detail === 'string' ? { detail } : detail ?? {}) })
  const done = (): Inspection => ({ ok: items.every(i => i.ok || i.level !== 'error'), items, pack, picture, summary })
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
  add('files', '只含主题包该有的文件', !stray.length, 'error', stray.length ? withDetail('多出了：{files}。主题包只能有 manifest.json、theme.json、背景图、LICENSE.txt 和 README.txt。', { files: stray.slice(0, 5).join(', ') }) : undefined)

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
  const readability = {} as Summary['readability']
  const failing: Array<{ key: string; params: CheckParams }> = []
  for (const v of ['light', 'dark'] as const) {
    const results = check(tokens[v])
    readability[v] = { pass: results.filter(r => r.pass).length, total: results.length }
    for (const r of results.filter(r => !r.pass)) failing.push({ key: '{t_variant}：{t_rule}（{ratio} / {min}）', params: { t_variant: v === 'light' ? '浅色' : '深色', t_rule: r.label, ratio: r.ratio.toFixed(2), min: r.min } })
  }
  add('readability', '浅色、深色都通过 cc-haha 的可读性规则', !failing.length, 'error', failing.length
    ? withDetail('{list}。在工坊里点“一键提高可读性”后重新导出。', { list: failing.slice(0, 6) })
    : withDetail('浅色 {light} 条、深色 {dark} 条全部通过', { light: readability.light.total, dark: readability.dark.total }))

  if (pack.picture) {
    const scan = scanPicture(pack.picture.data)
    const declared = pack.picture.mimeType === 'image/webp' ? 'webp' : pack.picture.mimeType === 'image/png' ? 'png' : 'jpg'
    const typeOk = scan.kind === declared
    add('picture-type', '背景图的格式和文件名一致', typeOk, 'error', typeOk ? undefined : '背景图的内容和扩展名对不上。')
    const sizeOk = scan.w >= 200 && scan.h >= 120 && scan.w <= 4096 && scan.h <= 4096
    add('picture-size', '背景图尺寸在 200×120 到 4096×4096 之间', typeOk && sizeOk, 'error', scan.w ? withDetail('{w}×{h}', { w: scan.w, h: scan.h }) : '读不出尺寸。')
    add('picture-metadata', '背景图不带拍摄信息', !scan.metadata.length, 'error', scan.metadata.length ? withDetail('图片里带有 {kinds} 信息，可能包含拍摄地点。在工坊里重新导出会自动去掉。', { kinds: [...new Set(scan.metadata)].join(', ') }) : undefined)
    add('picture-still', '背景图是静态图', !scan.animated, 'error', scan.animated ? '暂时不支持动图背景。' : undefined)
    add('picture-readability', '背景上的文字可读性', true, 'info', '服务器不解码图片，这一项请审核时目测。工坊导出前已按图片像素检查过。')
    if (typeOk) picture = { ext: declared, mimeType: pack.picture.mimeType, w: scan.w, h: scan.h, data: pack.picture.data }
  }

  const d = pack.design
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
  }
  return done()
}

/** Compare a.b.c versions numerically. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  return 0
}
