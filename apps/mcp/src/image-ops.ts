import { execFileSync } from 'node:child_process'
import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import {
  FRAME_IMAGE_LIMITS,
  PACK_LIMITS,
  PARTICLE_SPRITE_LIMITS,
  PET_PICTURE_LIMITS,
  STICKER_PICTURE_LIMITS,
  decorPictureProblem,
  scanPicture,
} from '../../../packages/engine/src/index.ts'

export type DecorAssetKind = 'frame' | 'particle' | 'sticker' | 'pet'

export type PreparedBackground = {
  ext: 'webp' | 'png' | 'jpg'
  data: Uint8Array
  width: number
  height: number
  sampleRgba: Uint8Array | null
  sampleWidth: number
  sampleHeight: number
  processedBy: 'pillow' | 'passthrough'
}

export type PreparedDecor = {
  ext: 'png' | 'webp'
  data: Uint8Array
  width: number
  height: number
  didCutout: boolean
  processedBy: 'pillow' | 'passthrough'
}

const MAX_RAW_INPUT_BYTES = PACK_LIMITS.maxArchiveBytes

const DECOR_LIMITS: Record<DecorAssetKind, { bytes: number; minSide: number; maxSide: number }> = {
  frame: FRAME_IMAGE_LIMITS,
  particle: PARTICLE_SPRITE_LIMITS,
  sticker: STICKER_PICTURE_LIMITS,
  pet: PET_PICTURE_LIMITS,
}

let cachedPython: string | null | undefined

/** Detect a Python executable that has Pillow (PIL) installed; cached per process. */
export function detectPillowPython(): string | null {
  if (cachedPython !== undefined) return cachedPython
  const candidates = process.platform === 'win32'
    ? [process.env.CC_HAHA_PYTHON, 'python', 'py', 'python3']
    : [process.env.CC_HAHA_PYTHON, 'python3', 'python']
  for (const bin of candidates) {
    if (!bin) continue
    try {
      const out = execFileSync(bin, ['-c', 'import PIL.Image; print("OK")'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 5000,
      }).trim()
      if (out === 'OK') {
        cachedPython = bin
        return bin
      }
    } catch { /* try next candidate */ }
  }
  cachedPython = null
  return null
}

const WINDOWS_UNC_OR_DEVICE = /^[\\/]{2}|^\\\\[?.]\\|^\/\/[?.]\//
const WINDOWS_RESERVED_SEGMENT = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])([ .]*(\..*)?)?$/i
const MACOS_ROOT_SYMLINKS = new Set(['/tmp', '/var', '/etc'])

function assertNoAlternateDataStream(pathStr: string): void {
  const rest = /^[A-Za-z]:[\\/]/.test(pathStr) ? pathStr.slice(2) : pathStr
  if (rest.includes(':')) {
    throw new Error(`Refusing path with colon / NTFS Alternate Data Stream: ${pathStr}`)
  }
}

function assertSafePathSegments(pathStr: string): void {
  for (const rawSeg of pathStr.split(/[\\/]+/)) {
    if (!rawSeg) continue
    if (/^[A-Za-z]:$/.test(rawSeg)) continue
    const seg = rawSeg.replace(/[. ]+$/, '')
    if (WINDOWS_RESERVED_SEGMENT.test(seg)) {
      throw new Error(`Refusing Windows reserved device name in path: ${rawSeg}`)
    }
  }
}

/**
 * Validate a local filesystem path before reading or writing:
 * rejects NUL bytes, Windows UNC/extended/device paths, NTFS Alternate Data Streams,
 * Windows reserved device names, and symbolic links at the target or any existing ancestor directory.
 */
export function assertSafeLocalPath(rawPath: string, lstat: typeof lstatSync = lstatSync): string {
  if (!rawPath || typeof rawPath !== 'string') {
    throw new Error('File path must be a non-empty string.')
  }
  if (rawPath.includes('\0')) {
    throw new Error('File path must not contain NUL bytes.')
  }
  if (WINDOWS_UNC_OR_DEVICE.test(rawPath)) {
    throw new Error(`Refusing UNC or Windows device path: ${rawPath}`)
  }
  assertNoAlternateDataStream(rawPath)
  assertSafePathSegments(rawPath)
  const absPath = resolve(rawPath)
  if (WINDOWS_UNC_OR_DEVICE.test(absPath)) {
    throw new Error(`Refusing UNC or Windows device path: ${absPath}`)
  }
  assertNoAlternateDataStream(absPath)
  assertSafePathSegments(absPath)

  let isTarget = true
  let cur = absPath
  for (;;) {
    let st: ReturnType<typeof lstatSync> | null = null
    try {
      st = lstat(cur)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw err
    }
    if (st) {
      if (st.isSymbolicLink()) {
        if (isTarget || !(process.platform === 'darwin' && MACOS_ROOT_SYMLINKS.has(cur))) {
          throw new Error(`Refusing symbolic link in path: ${cur}`)
        }
      } else if (!isTarget && !st.isDirectory()) {
        throw new Error(`Path ancestor is not a directory: ${cur}`)
      }
    }
    isTarget = false
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }

  return absPath
}

/** Validate and read a regular, non-symlink local file within size bounds. */
export function readSafeLocalFile(inputPath: string, maxBytes = MAX_RAW_INPUT_BYTES): { absPath: string; bytes: Uint8Array } {
  const absPath = assertSafeLocalPath(inputPath)
  let st: ReturnType<typeof lstatSync>
  try {
    st = lstatSync(absPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') throw new Error(`File not found: ${absPath}`)
    throw err
  }
  if (st.isSymbolicLink()) throw new Error(`Refusing symbolic link: ${absPath}`)
  if (!st.isFile()) throw new Error(`Not a regular file: ${absPath}`)
  if (st.size <= 0) throw new Error(`File is empty: ${absPath}`)
  if (st.size > maxBytes) throw new Error(`File exceeds limit (${st.size} > ${maxBytes} bytes): ${absPath}`)
  return { absPath, bytes: new Uint8Array(readFileSync(absPath)) }
}

const PY_PREPARE_BG = `
import base64, json, sys
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 33_554_432

src, dst, focus, crop_ratio_s, quality_s = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
quality = max(60, min(96, int(quality_s)))
im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
tw, th = 1600, 1000
sr = im.width / im.height
tr = tw / th
if sr > tr:
    nh = th
    nw = max(tw, round(im.width * th / im.height))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    x0 = (nw - tw) if focus == "right" else (0 if focus == "left" else (nw - tw) // 2)
    im = im.crop((x0, 0, x0 + tw, th))
else:
    crop_h = max(1, min(im.height, round(im.width / tr)))
    max_y = max(0, im.height - crop_h)
    if crop_ratio_s != "":
        ratio = max(0.0, min(1.0, float(crop_ratio_s)))
        y0 = round(max_y * ratio)
    else:
        y0 = max_y // 2
    im = im.crop((0, y0, im.width, y0 + crop_h)).resize((tw, th), Image.Resampling.LANCZOS)

im.save(dst, "WEBP", quality=quality, method=6)
sw, sh = 64, 40
small = im.resize((sw, sh), Image.Resampling.BILINEAR).convert("RGBA")
print(json.dumps({
    "w": tw,
    "h": th,
    "sw": sw,
    "sh": sh,
    "rgba_b64": base64.b64encode(small.tobytes()).decode("ascii")
}))
`

const PY_PREPARE_DECOR = `
import collections, json, os, sys
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 16_777_216

src, dst, kind, auto_cut_s, max_side_s, max_bytes_s = sys.argv[1:7]
auto_cut = auto_cut_s == "1"
max_side = int(max_side_s)
max_bytes = int(max_bytes_s)

im = ImageOps.exif_transpose(Image.open(src)).convert("RGBA")
pre_limit = max(64, max_side * 2)
if max(im.width, im.height) > pre_limit:
    pre_scale = pre_limit / max(im.width, im.height)
    im = im.resize((max(32, round(im.width * pre_scale)), max(32, round(im.height * pre_scale))), Image.Resampling.LANCZOS)
w, h = im.size
px = im.load()

def color_dist(a, b):
    return abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])

def has_alpha_margin():
    for y in (0, h - 1):
        for x in range(0, w, max(1, w // 24)):
            if px[x, y][3] < 245:
                return True
    return False

def plain_backdrop():
    if has_alpha_margin():
        return None
    corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
    if any(c[3] < 250 for c in corners):
        return None
    r = sum(c[0] for c in corners) // 4
    g = sum(c[1] for c in corners) // 4
    b = sum(c[2] for c in corners) // 4
    base = (r, g, b)
    if max(color_dist(c, base) for c in corners) > 28:
        return None
    return base

def flood_cut(seeds, base, tol=44):
    visited = bytearray(w * h)
    q = collections.deque()
    for sx, sy in seeds:
        if 0 <= sx < w and 0 <= sy < h:
            idx = sy * w + sx
            if not visited[idx] and color_dist(px[sx, sy], base) <= tol:
                visited[idx] = 1
                q.append((sx, sy))
    cut = 0
    while q:
        x, y = q.popleft()
        c = px[x, y]
        d = color_dist(c, base)
        if d <= tol // 2:
            px[x, y] = (c[0], c[1], c[2], 0)
        else:
            alpha = min(c[3], round(255 * (d - tol // 2) / max(1, tol - tol // 2)))
            px[x, y] = (c[0], c[1], c[2], alpha)
        cut += 1
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                nidx = ny * w + nx
                if not visited[nidx] and color_dist(px[nx, ny], base) <= tol:
                    visited[nidx] = 1
                    q.append((nx, ny))
    return cut

did_cut = False
if auto_cut:
    if kind == "frame":
        cx, cy = w // 2, h // 2
        samples = [
            px[cx, cy],
            px[max(0, cx - w // 6), max(0, cy - h // 6)],
            px[min(w - 1, cx + w // 6), min(h - 1, cy + h // 6)],
        ]
        if all(c[3] >= 250 for c in samples):
            base = (
                sum(c[0] for c in samples) // len(samples),
                sum(c[1] for c in samples) // len(samples),
                sum(c[2] for c in samples) // len(samples),
            )
            if max(color_dist(c, base) for c in samples) <= 28:
                seeds = [(cx, cy)]
                for sx, sy in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
                    if color_dist(px[sx, sy], base) <= 32:
                        seeds.append((sx, sy))
                if flood_cut(seeds, base, tol=46) > 0:
                    did_cut = True
    else:
        base = plain_backdrop()
        if base is not None:
            seeds = []
            for x in range(w):
                seeds.append((x, 0))
                seeds.append((x, h - 1))
            for y in range(h):
                seeds.append((0, y))
                seeds.append((w - 1, y))
            if flood_cut(seeds, base, tol=46) > 0:
                did_cut = True
                bbox = im.getbbox()
                if bbox:
                    pad = max(4, round(max(bbox[2] - bbox[0], bbox[3] - bbox[1]) * 0.04))
                    x0 = max(0, bbox[0] - pad)
                    y0 = max(0, bbox[1] - pad)
                    x1 = min(w, bbox[2] + pad)
                    y1 = min(h, bbox[3] + pad)
                    im = im.crop((x0, y0, x1, y1))

scale = min(1.0, max_side / max(im.width, im.height))
if scale < 1.0:
    im = im.resize((max(32, round(im.width * scale)), max(32, round(im.height * scale))), Image.Resampling.LANCZOS)

im.save(dst, "PNG", optimize=True)
if os.path.getsize(dst) > max_bytes:
    # Shrink slightly if PNG still exceeds pack byte cap
    base_im = im
    for factor in (0.85, 0.72, 0.6):
        nw, nh = max(32, round(base_im.width * factor)), max(32, round(base_im.height * factor))
        resized = base_im.resize((nw, nh), Image.Resampling.LANCZOS)
        resized.save(dst, "PNG", optimize=True)
        im = resized
        if os.path.getsize(dst) <= max_bytes:
            break

print(json.dumps({"w": im.width, "h": im.height, "didCutout": did_cut}))
`

/**
 * Prepare a local background wallpaper (16:10 1600x1000 clean WebP + RGBA palette sample when Pillow is available;
 * strict metadata-clean passthrough in pure Node otherwise).
 */
export function prepareBackgroundImage(
  filePath: string,
  opts: { focus?: 'left' | 'center' | 'right'; cropTopRatio?: number; quality?: number; usePillow?: boolean; checkSource?: (bytes: Uint8Array) => void } = {},
): PreparedBackground {
  const { absPath, bytes } = readSafeLocalFile(filePath, MAX_RAW_INPUT_BYTES)
  opts.checkSource?.(bytes)
  const py = opts.usePillow === false ? null : detectPillowPython()
  if (py) {
    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-mcp-bg-'))
    const dst = join(tmp, 'background.webp')
    try {
      const focus = opts.focus ?? 'center'
      const cropRatio = typeof opts.cropTopRatio === 'number' && Number.isFinite(opts.cropTopRatio)
        ? String(Math.max(0, Math.min(1, opts.cropTopRatio)))
        : ''
      const quality = String(Math.round(opts.quality ?? 88))
      const rawOut = execFileSync(py, ['-c', PY_PREPARE_BG, absPath, dst, focus, cropRatio, quality], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 30_000,
      }).trim()
      const meta = JSON.parse(rawOut) as { w: number; h: number; sw: number; sh: number; rgba_b64: string }
      const outBytes = new Uint8Array(readFileSync(dst))
      if (outBytes.length > PACK_LIMITS.maxEntryBytes) {
        throw new Error(`Processed background exceeds size limit (${outBytes.length} > ${PACK_LIMITS.maxEntryBytes} bytes).`)
      }
      const outScan = scanPicture(outBytes)
      if (outScan.kind !== 'webp' || outScan.animated || outScan.w < 200 || outScan.h < 120 || outScan.w > 8192 || outScan.h > 8192) {
        throw new Error('Processed background image failed validation.')
      }
      return {
        ext: 'webp',
        data: outBytes,
        width: meta.w,
        height: meta.h,
        sampleRgba: new Uint8Array(Buffer.from(meta.rgba_b64, 'base64')),
        sampleWidth: meta.sw,
        sampleHeight: meta.sh,
        processedBy: 'pillow',
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  // Pure-Node fallback: accept already compliant webp/png/jpg files without EXIF/XMP or animation.
  if (bytes.length > PACK_LIMITS.maxEntryBytes) {
    throw new Error(`Background exceeds pack entry limit (${bytes.length} > ${PACK_LIMITS.maxEntryBytes} bytes): ${absPath}`)
  }
  const scan = scanPicture(bytes)
  if (!scan.kind || scan.w <= 0 || scan.h <= 0) {
    throw new Error(`Unsupported or unreadable image format: ${absPath} (install Python Pillow for automatic conversion).`)
  }
  if (scan.w < 200 || scan.h < 120 || scan.w > 8192 || scan.h > 8192) {
    throw new Error(`Background dimensions (${scan.w}x${scan.h}) must be within 200x120 to 8192x8192: ${absPath}`)
  }
  if (scan.animated) throw new Error(`Animated backgrounds are not supported: ${absPath}`)
  if (scan.metadata.length > 0) {
    throw new Error(`Background contains ${scan.metadata.join('/')} metadata and Python Pillow is not available to strip it. Strip metadata or open the image in cc-haha-skin Studio.`)
  }
  return {
    ext: scan.kind,
    data: bytes,
    width: scan.w,
    height: scan.h,
    sampleRgba: null,
    sampleWidth: 0,
    sampleHeight: 0,
    processedBy: 'passthrough',
  }
}

/**
 * Prepare a local decor image (`frame`, `particle`, `sticker`, or `pet`) within exact engine limits,
 * optionally removing flat white/solid backdrops (or 9-slice frame centers) when Pillow is available.
 */
export function prepareDecorImage(
  filePath: string,
  kind: DecorAssetKind,
  opts: { autoCutout?: boolean; usePillow?: boolean; checkSource?: (bytes: Uint8Array) => void } = {},
): PreparedDecor {
  const { absPath, bytes } = readSafeLocalFile(filePath, MAX_RAW_INPUT_BYTES)
  opts.checkSource?.(bytes)
  const limits = DECOR_LIMITS[kind]
  const py = opts.usePillow === false ? null : detectPillowPython()
  if (py) {
    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-mcp-decor-'))
    const dst = join(tmp, `${kind}.png`)
    try {
      const autoCut = opts.autoCutout === false ? '0' : '1'
      const rawOut = execFileSync(
        py,
        ['-c', PY_PREPARE_DECOR, absPath, dst, kind, autoCut, String(limits.maxSide), String(limits.bytes)],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 },
      ).trim()
      const meta = JSON.parse(rawOut) as { w: number; h: number; didCutout: boolean }
      const outBytes = new Uint8Array(readFileSync(dst))
      const problem = decorPictureProblem(outBytes, `${kind}.png`, limits)
      if (problem) {
        throw new Error(`Processed ${kind} image still failed validation (${problem}): max ${limits.maxSide}x${limits.maxSide}, ${limits.bytes} bytes.`)
      }
      return {
        ext: 'png',
        data: outBytes,
        width: meta.w,
        height: meta.h,
        didCutout: Boolean(meta.didCutout),
        processedBy: 'pillow',
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  // Pure-Node fallback: verify the provided PNG/WebP already meets all engine rules.
  const scan = scanPicture(bytes)
  if (scan.kind !== 'png' && scan.kind !== 'webp') {
    throw new Error(`${kind} image must be PNG or WebP (received ${scan.kind ?? 'unknown'}); install Python Pillow for automatic conversion/cutout.`)
  }
  const fileName = `${kind}.${scan.kind}`
  const problem = decorPictureProblem(bytes, fileName, limits)
  if (problem) {
    throw new Error(`${kind} image failed validation (${problem}). Requirements: static PNG/WebP, ${limits.minSide}-${limits.maxSide}px, <= ${limits.bytes} bytes, no EXIF/XMP.`)
  }
  return {
    ext: scan.kind,
    data: bytes,
    width: scan.w,
    height: scan.h,
    didCutout: false,
    processedBy: 'passthrough',
  }
}
