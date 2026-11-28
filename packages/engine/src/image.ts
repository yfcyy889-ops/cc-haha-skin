/**
 * What a picture in a theme pack is, read from its own structure without
 * decoding it: the format, the size, metadata blocks (EXIF, XMP) and whether
 * it is animated. The site, the studio, the community checks and the manager
 * all use this, so a sticker or a pet picture is refused in the same way
 * everywhere.
 */

export type ImageKind = 'webp' | 'png' | 'jpg'
export type ScannedPicture = { kind: ImageKind | null; w: number; h: number; metadata: string[]; animated: boolean }

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
const u16be = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1]
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3]
const u32le = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0

/** Read size and metadata blocks from a picture's own structure, without decoding it. */
export function scanPicture(b: Uint8Array): ScannedPicture {
  const out: ScannedPicture = { kind: null, w: 0, h: 0, metadata: [], animated: false }
  if (b.length >= 20 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const riffSize = u32le(b, 4)
    if (riffSize >= 4 && 8 + riffSize <= b.length) {
      const end = Math.min(b.length, 8 + riffSize)
      out.kind = 'webp'
      for (let at = 12; at + 8 <= end;) {
        const tag = ascii(b, at, 4), size = u32le(b, at + 4), body = at + 8
        if (body + size > end) break
        const next = body + size + (size & 1)
        if (next <= at) break
        if (tag === 'VP8X') {
          if (at === 12 && size === 10 && body + 10 <= end) {
            out.animated = out.animated || ((b[body] & 0x02) !== 0)
            out.w = 1 + (b[body + 4] | (b[body + 5] << 8) | (b[body + 6] << 16))
            out.h = 1 + (b[body + 7] | (b[body + 8] << 8) | (b[body + 9] << 16))
          }
        } else if (tag === 'VP8L' && !out.w) {
          if (size >= 5 && body + 5 <= end && b[body] === 0x2f) {
            const bits = u32le(b, body + 1)
            out.w = 1 + (bits & 0x3fff); out.h = 1 + ((bits >>> 14) & 0x3fff)
          }
        } else if (tag === 'VP8 ' && !out.w) {
          if (size >= 10 && body + 10 <= end && b[body + 3] === 0x9d && b[body + 4] === 0x01 && b[body + 5] === 0x2a) {
            out.w = (b[body + 6] | (b[body + 7] << 8)) & 0x3fff; out.h = (b[body + 8] | (b[body + 9] << 8)) & 0x3fff
          }
        } else if (tag === 'EXIF') out.metadata.push('EXIF')
        else if (tag === 'XMP ') out.metadata.push('XMP')
        else if (tag === 'ANIM' || tag === 'ANMF') out.animated = true
        at = next
      }
    }
  } else if (
    b.length >= 33
    && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
    && u32be(b, 8) === 13 && ascii(b, 12, 4) === 'IHDR'
  ) {
    out.kind = 'png'
    out.w = u32be(b, 16); out.h = u32be(b, 20)
    for (let at = 8; at + 12 <= b.length;) {
      const size = u32be(b, at), tag = ascii(b, at + 4, 4)
      if (at + 12 + size > b.length) break
      const next = at + 12 + size
      if (next <= at) break
      if (tag === 'eXIf') out.metadata.push('EXIF')
      else if (tag === 'iTXt' && size >= 17 && ascii(b, at + 8, 17).toLowerCase() === 'xml:com.adobe.xmp') out.metadata.push('XMP')
      else if (tag === 'tEXt' || tag === 'zTXt') {
        const headLen = Math.min(size, 80)
        const nul = b.subarray(at + 8, at + 8 + headLen).indexOf(0)
        const kw = ascii(b, at + 8, nul >= 0 ? nul : headLen).toLowerCase()
        if (kw === 'xml:com.adobe.xmp' || kw === 'raw profile type xmp' || (nul < 0 && kw.startsWith('xml:com.adobe.xmp'))) {
          out.metadata.push('XMP')
        } else if (kw === 'raw profile type exif' || (nul < 0 && kw.startsWith('raw profile type exif'))) {
          out.metadata.push('EXIF')
        }
      } else if (tag === 'acTL') out.animated = true
      else if (tag === 'IEND') break
      at = next
    }
  } else if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    out.kind = 'jpg'
    for (let at = 2; at < b.length;) {
      if (b[at] !== 0xff) break
      while (at < b.length && b[at] === 0xff) at++
      if (at >= b.length) break
      const marker = b[at++]
      if (marker === 0x00) break
      if (marker === 0xd9) break
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue
      if (at + 2 > b.length) break
      const size = u16be(b, at)
      if (size < 2 || at + size > b.length) break
      const payload = at + 2
      const payloadLen = size - 2
      if (marker === 0xe1 && payloadLen >= 4 && ascii(b, payload, 4) === 'Exif') out.metadata.push('EXIF')
      if (marker === 0xe1 && payloadLen >= 28 && ascii(b, payload, 28) === 'http://ns.adobe.com/xap/1.0/') out.metadata.push('XMP')
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        if (size >= 7 && at + 7 <= b.length) {
          out.h = u16be(b, at + 3); out.w = u16be(b, at + 5)
        }
      }
      if (marker === 0xda) break
      at += size
    }
  }
  return out
}

export const IMAGE_MIME: Record<ImageKind, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' }
