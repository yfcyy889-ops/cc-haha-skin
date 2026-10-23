/**
 * Theme packs as .zip files, in the browser and in Node 20+ alike (no dependencies):
 * a small writer (stored, uncompressed) and a reader that refuses what a theme
 * pack never needs — links, unsafe names, encrypted or oversized members, and
 * members that inflate past the size they declare.
 *
 * cc-haha checks every pack again in its own main process; these checks exist
 * so the website and studio refuse the same packs up front.
 */

const MIB = 1024 * 1024

export const PACK_LIMITS = {
  maxArchiveBytes: 32 * MIB,
  maxEntries: 32,
  maxEntryBytes: 16 * MIB,
  maxTotalBytes: 48 * MIB,
} as const

/** Internal callers for other archive formats supply their own bounded limits.
 * Theme callers keep PACK_LIMITS; an archive cannot choose its own limits. */
export type ZipLimits = { maxArchiveBytes: number; maxEntries: number; maxEntryBytes: number; maxTotalBytes: number }

export class PackError extends Error {
  readonly code: 'not-a-zip' | 'unsafe-archive' | 'too-large' | 'checksum-mismatch'
  constructor(code: PackError['code'], message: string) {
    super(message)
    this.name = 'PackError'
    this.code = code
  }
}

export type PackFile = { path: string; data: Uint8Array }

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(data))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** A .zip with every member stored as is (pictures are already compressed). */
export function writeZip(files: PackFile[], date = new Date()): Uint8Array {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  let offset = 0
  for (const file of files) {
    const name = encoder.encode(file.path)
    const crc = crc32(file.data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true)
    local.setUint16(10, time, true); local.setUint16(12, day, true); local.setUint32(14, crc, true)
    local.setUint32(18, file.data.length, true); local.setUint32(22, file.data.length, true); local.setUint16(26, name.length, true)
    chunks.push(new Uint8Array(local.buffer), name, file.data)
    const entry = new DataView(new ArrayBuffer(46))
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x0800, true)
    entry.setUint16(12, time, true); entry.setUint16(14, day, true); entry.setUint32(16, crc, true)
    entry.setUint32(20, file.data.length, true); entry.setUint32(24, file.data.length, true); entry.setUint16(28, name.length, true)
    entry.setUint32(42, offset, true)
    central.push(new Uint8Array(entry.buffer), name)
    offset += 30 + name.length + file.data.length
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true)
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true)
  const all = [...chunks, ...central, new Uint8Array(end.buffer)]
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of all) { out.set(c, at); at += c.length }
  return out
}

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > limit) {
      await reader.cancel()
      throw new PackError('unsafe-archive', 'A member inflates past the size it declares.')
    }
    parts.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

const UNSAFE_NAME = /[\u0000-\u001f\u007f\\:*?"<>|]/

/** The members of a pack by name, with a single wrapping folder taken off. */
export async function readZip(bytes: Uint8Array, limits: ZipLimits = PACK_LIMITS): Promise<Map<string, Uint8Array>> {
  if (bytes.length > limits.maxArchiveBytes) throw new PackError('too-large', 'The pack is larger than 32 MB.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break }
  }
  if (end < 0) throw new PackError('not-a-zip', 'This is not a .zip file.')
  const count = view.getUint16(end + 10, true)
  let cursor = view.getUint32(end + 16, true)
  if (count > limits.maxEntries) throw new PackError('unsafe-archive', `The pack holds more than ${limits.maxEntries} files.`)
  const decoder = new TextDecoder()
  const raw = new Map<string, Uint8Array>()
  let total = 0
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new PackError('not-a-zip', 'The pack directory is damaged.')
    const madeBy = view.getUint16(cursor + 4, true) >> 8
    const flags = view.getUint16(cursor + 8, true)
    const method = view.getUint16(cursor + 10, true)
    const compressed = view.getUint32(cursor + 20, true)
    const size = view.getUint32(cursor + 24, true)
    const nameLength = view.getUint16(cursor + 28, true)
    const extra = view.getUint16(cursor + 30, true)
    const comment = view.getUint16(cursor + 32, true)
    const external = view.getUint32(cursor + 38, true)
    const local = view.getUint32(cursor + 42, true)
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength))
    cursor += 46 + nameLength + extra + comment
    if (flags & 1) throw new PackError('unsafe-archive', 'Encrypted members are not supported.')
    if (madeBy === 3 && ((external >>> 16) & 0o170000) === 0o120000) throw new PackError('unsafe-archive', 'The pack contains a link.')
    if (name.endsWith('/')) continue
    if (!name || name.length > 200 || name.startsWith('/') || UNSAFE_NAME.test(name) || name.split('/').some(s => s === '' || s === '.' || s === '..')) {
      throw new PackError('unsafe-archive', 'The pack contains an unsafe file name.')
    }
    if (method !== 0 && method !== 8) throw new PackError('unsafe-archive', 'The pack uses an unsupported compression method.')
    if (size > limits.maxEntryBytes) throw new PackError('unsafe-archive', 'A member is too large.')
    total += size
    if (total > limits.maxTotalBytes) throw new PackError('unsafe-archive', 'The pack inflates to too much data.')
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new PackError('not-a-zip', 'The pack is damaged.')
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    if (start + compressed > bytes.length) throw new PackError('not-a-zip', 'The pack is truncated.')
    const body = bytes.subarray(start, start + compressed)
    const data = method === 0 ? body.slice() : await inflateRaw(body, size)
    if (data.length !== size) throw new PackError('unsafe-archive', 'A member is not the size it declares.')
    if (raw.has(name)) throw new PackError('unsafe-archive', 'A file appears twice in the pack.')
    raw.set(name, data)
  }
  const names = [...raw.keys()]
  const top = names[0]?.includes('/') ? `${names[0].split('/')[0]}/` : null
  if (top && names.every(n => n.startsWith(top))) {
    return new Map([...raw].map(([n, d]) => [n.slice(top.length), d]))
  }
  return raw
}

export type ManifestFile = { path: string; bytes: number; sha256: string }

export async function describeFiles(files: PackFile[]): Promise<ManifestFile[]> {
  return Promise.all(files.map(async f => ({ path: f.path, bytes: f.data.length, sha256: await sha256Hex(f.data) })))
}

/** Every file a manifest lists must be in the pack, byte for byte. */
export async function verifyManifestFiles(files: Map<string, Uint8Array>, listed: unknown): Promise<void> {
  if (!Array.isArray(listed)) return
  for (const item of listed.slice(0, PACK_LIMITS.maxEntries)) {
    if (!item || typeof item !== 'object') continue
    const { path, bytes, sha256 } = item as Partial<ManifestFile>
    const data = typeof path === 'string' ? files.get(path) : undefined
    if (!data) throw new PackError('checksum-mismatch', `manifest.json lists ${String(path).slice(0, 80)}, which is missing.`)
    if ((typeof bytes === 'number' && bytes !== data.length) || (typeof sha256 === 'string' && sha256 !== await sha256Hex(data))) {
      throw new PackError('checksum-mismatch', `${String(path).slice(0, 80)} does not match manifest.json.`)
    }
  }
}
