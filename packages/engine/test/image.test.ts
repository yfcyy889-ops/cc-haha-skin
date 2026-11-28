import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { crc32, scanPicture } from '../src/index.ts'
import { png } from './fixtures/png.ts'

const enc = new TextEncoder()

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const v = new DataView(out.buffer)
  v.setUint32(0, data.length)
  out.set(enc.encode(type), 4)
  out.set(data, 8)
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

function insertPngChunk(base: Uint8Array, chunk: Uint8Array): Uint8Array {
  const out = new Uint8Array(base.length + chunk.length)
  out.set(base.subarray(0, 33), 0)
  out.set(chunk, 33)
  out.set(base.subarray(33), 33 + chunk.length)
  return out
}

function webpChunk(tag: string, payload: Uint8Array): Uint8Array {
  const pad = payload.length & 1
  const out = new Uint8Array(8 + payload.length + pad)
  out.set(enc.encode(tag), 0)
  new DataView(out.buffer).setUint32(4, payload.length, true)
  out.set(payload, 8)
  return out
}

function makeWebp(chunks: Uint8Array[], riffSizeOverride?: number, trailing?: Uint8Array): Uint8Array {
  const bodyLen = chunks.reduce((n, c) => n + c.length, 0)
  const riffSize = riffSizeOverride ?? (4 + bodyLen)
  const out = new Uint8Array(12 + bodyLen + (trailing?.length ?? 0))
  out.set(enc.encode('RIFF'), 0)
  new DataView(out.buffer).setUint32(4, riffSize, true)
  out.set(enc.encode('WEBP'), 8)
  let at = 12
  for (const c of chunks) { out.set(c, at); at += c.length }
  if (trailing) out.set(trailing, at)
  return out
}

function vp8xPayload(w: number, h: number, flags = 0): Uint8Array {
  const p = new Uint8Array(10)
  p[0] = flags
  const wm = w - 1, hm = h - 1
  p[4] = wm & 0xff; p[5] = (wm >> 8) & 0xff; p[6] = (wm >> 16) & 0xff
  p[7] = hm & 0xff; p[8] = (hm >> 8) & 0xff; p[9] = (hm >> 16) & 0xff
  return p
}

function vp8Payload(w: number, h: number, validKeyframe = true): Uint8Array {
  const p = new Uint8Array(10)
  if (validKeyframe) { p[3] = 0x9d; p[4] = 0x01; p[5] = 0x2a }
  p[6] = w & 0xff; p[7] = (w >> 8) & 0x3f
  p[8] = h & 0xff; p[9] = (h >> 8) & 0x3f
  return p
}

function vp8lPayload(w: number, h: number, magic = 0x2f): Uint8Array {
  const p = new Uint8Array(5)
  p[0] = magic
  const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14)
  new DataView(p.buffer).setUint32(1, bits, true)
  return p
}

describe('scanPicture hardening (E1)', () => {
  it('validates WebP RIFF bounds, ignores trailing chunks, and enforces VP8X/VP8L/VP8 signatures', () => {
    const valid = makeWebp([webpChunk('VP8 ', vp8Payload(320, 200))])
    assert.deepEqual(scanPicture(valid), { kind: 'webp', w: 320, h: 200, metadata: [], animated: false })

    // Truncated RIFF (8 + riffSize > b.length) or riffSize < 4 is rejected as kind=null.
    const truncated = makeWebp([webpChunk('VP8 ', vp8Payload(320, 200))], 9999)
    assert.equal(scanPicture(truncated).kind, null)
    const tinyRiff = makeWebp([webpChunk('VP8 ', vp8Payload(320, 200))], 2)
    assert.equal(scanPicture(tinyRiff).kind, null)

    // Trailing chunks appended past 8 + riffSize are NOT parsed.
    const withTrailing = makeWebp(
      [webpChunk('VP8 ', vp8Payload(320, 200))],
      undefined,
      webpChunk('ANIM', new Uint8Array(6)),
    )
    assert.equal(scanPicture(withTrailing).animated, false)
    assert.equal(scanPicture(withTrailing).w, 320)

    // VP8X only accepted at offset 12 with size === 10, and never clears animated=true.
    const animThenFakeVp8x = makeWebp([
      webpChunk('VP8X', vp8xPayload(640, 480, 0x02)),
      webpChunk('ANIM', new Uint8Array(6)),
      webpChunk('VP8X', vp8xPayload(10, 10, 0x00)),
    ])
    const sAnim = scanPicture(animThenFakeVp8x)
    assert.equal(sAnim.animated, true)
    assert.equal(sAnim.w, 640)
    assert.equal(sAnim.h, 480)

    const lateVp8x = makeWebp([webpChunk('JUNK', new Uint8Array(4)), webpChunk('VP8X', vp8xPayload(640, 480, 0x00))])
    assert.equal(scanPicture(lateVp8x).w, 0)

    // Invalid VP8L magic or VP8 keyframe bytes do not produce bogus dimensions.
    assert.equal(scanPicture(makeWebp([webpChunk('VP8L', vp8lPayload(100, 80, 0x2f))])).w, 100)
    assert.equal(scanPicture(makeWebp([webpChunk('VP8L', vp8lPayload(100, 80, 0x00))])).w, 0)
    assert.equal(scanPicture(makeWebp([webpChunk('VP8 ', vp8Payload(100, 80, false))])).w, 0)

    // Oversized chunk size (0xffffffff) breaks cleanly without hanging.
    const evilChunk = new Uint8Array(16)
    evilChunk.set(enc.encode('JUNK'), 0)
    new DataView(evilChunk.buffer).setUint32(4, 0xffffffff, true)
    const badSize = makeWebp([evilChunk])
    assert.equal(scanPicture(badSize).kind, 'webp')
    assert.equal(scanPicture(badSize).w, 0)
  })

  it('hardens JPEG marker scanning against 0xFF fill bytes, EOI, and truncated/zero-length segments', () => {
    // Multiple 0xFF fill bytes before APP1 and SOF0, followed by EOI (0xD9).
    const jpg = Uint8Array.from([
      0xff, 0xd8,
      0xff, 0xff, 0xff, 0xe1, 0x00, 0x08, ...enc.encode('Exif\0\0'),
      0xff, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0x90, 0x02, 0x80, 0x01, 0x01, 0x11, 0x00,
      0xff, 0xd9,
    ])
    const scan = scanPicture(jpg)
    assert.equal(scan.kind, 'jpg')
    assert.equal(scan.w, 640)
    assert.equal(scan.h, 400)
    assert.deepEqual(scan.metadata, ['EXIF'])

    // size < 2 (0x0000 or 0x0001) terminates cleanly instead of looping infinitely.
    const zeroLen = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00, 0xff, 0xd9])
    assert.equal(scanPicture(zeroLen).w, 0)

    // Truncated SOF segment does not read past end of buffer.
    const shortSof = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x05, 0x08, 0x01, 0x00])
    assert.equal(scanPicture(shortSof).w, 0)
  })

  it('hardens PNG signature/IHDR verification and detects EXIF/XMP in tEXt and zTXt chunks', () => {
    const base = png(64, 48)
    assert.deepEqual(scanPicture(base), { kind: 'png', w: 64, h: 48, metadata: [], animated: false })

    // Bad tail of 8-byte PNG signature or non-IHDR first chunk is rejected.
    const badSig = base.slice()
    badSig[7] = 0x00
    assert.equal(scanPicture(badSig).kind, null)

    const badFirst = base.slice()
    badFirst.set(enc.encode('XXXX'), 12)
    assert.equal(scanPicture(badFirst).kind, null)

    // Truncated (< 33 bytes) is rejected.
    assert.equal(scanPicture(base.subarray(0, 32)).kind, null)

    // Detects XMP and EXIF in tEXt and zTXt chunks.
    const textXmp = insertPngChunk(base, pngChunk('tEXt', enc.encode('XML:com.adobe.xmp\0<x:xmpmeta/>')))
    assert.deepEqual(scanPicture(textXmp).metadata, ['XMP'])

    const ztxtExif = insertPngChunk(base, pngChunk('zTXt', enc.encode('Raw profile type exif\0\x00dummy')))
    assert.deepEqual(scanPicture(ztxtExif).metadata, ['EXIF'])

    // Corrupt chunk length (0xffffffff) breaks safely without hanging.
    const badLen = insertPngChunk(base, Uint8Array.from([0xff, 0xff, 0xff, 0xff, 0x74, 0x45, 0x58, 0x74, 0, 0, 0, 0]))
    const s = scanPicture(badLen)
    assert.equal(s.kind, 'png')
    assert.equal(s.w, 64)
  })
})
