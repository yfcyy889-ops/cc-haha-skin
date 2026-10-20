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

export const IMAGE_MIME: Record<ImageKind, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' }
