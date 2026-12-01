import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { PACK_LIMITS, PackError, crc32, describeFiles, readZip, verifyManifestFiles, writeZip } from '../src/index.ts'

const enc = new TextEncoder()
const file = (path: string, text: string) => ({ path, data: enc.encode(text) })

/** A zip whose one member is deflated and may lie about its size. */
function deflatedZip(name: string, data: Uint8Array, declared = data.length): Uint8Array {
  const body = deflateRawSync(data)
  const crc = crc32(data)
  const n = enc.encode(name)
  const out = new Uint8Array(30 + n.length + body.length + 46 + n.length + 22)
  const v = new DataView(out.buffer)
  v.setUint32(0, 0x04034b50, true); v.setUint16(8, 8, true); v.setUint32(14, crc, true); v.setUint32(18, body.length, true); v.setUint32(22, declared, true); v.setUint16(26, n.length, true)
  out.set(n, 30); out.set(body, 30 + n.length)
  const c = 30 + n.length + body.length
  v.setUint32(c, 0x02014b50, true); v.setUint16(c + 10, 8, true); v.setUint32(c + 16, crc, true); v.setUint32(c + 20, body.length, true); v.setUint32(c + 24, declared, true); v.setUint16(c + 28, n.length, true)
  out.set(n, c + 46)
  const e = c + 46 + n.length
  v.setUint32(e, 0x06054b50, true); v.setUint16(e + 8, 1, true); v.setUint16(e + 10, 1, true); v.setUint32(e + 12, 46 + n.length, true); v.setUint32(e + 16, c, true)
  return out
}

function zipWithEntryMeta(name: string, data: Uint8Array, opts: {
  madeBy?: number
  external?: number
  flags?: number
  lfhFlags?: number
  lfhName?: string
  lfhZeroSizes?: boolean
  appendDataDescriptor?: 'sig' | 'raw' | 'bad' | 'none'
} = {}): Uint8Array {
  const n = enc.encode(name)
  const ln = enc.encode(opts.lfhName ?? name)
  const crc = crc32(data)
  const flags = opts.flags ?? 0x0800
  const lfhFlags = opts.lfhFlags ?? flags
  const ddLen = opts.appendDataDescriptor === 'sig' ? 16 : opts.appendDataDescriptor === 'raw' || opts.appendDataDescriptor === 'bad' ? 12 : 0
  const cdOff = 30 + ln.length + data.length + ddLen
  const out = new Uint8Array(cdOff + 46 + n.length + 22)
  const v = new DataView(out.buffer)
  v.setUint32(0, 0x04034b50, true)
  v.setUint16(4, 20, true)
  v.setUint16(6, lfhFlags, true)
  v.setUint32(14, opts.lfhZeroSizes ? 0 : crc, true)
  v.setUint32(18, opts.lfhZeroSizes ? 0 : data.length, true)
  v.setUint32(22, opts.lfhZeroSizes ? 0 : data.length, true)
  v.setUint16(26, ln.length, true)
  out.set(ln, 30)
  out.set(data, 30 + ln.length)
  const dd = 30 + ln.length + data.length
  if (opts.appendDataDescriptor === 'sig') {
    v.setUint32(dd, 0x08074b50, true)
    v.setUint32(dd + 4, crc, true)
    v.setUint32(dd + 8, data.length, true)
    v.setUint32(dd + 12, data.length, true)
  } else if (opts.appendDataDescriptor === 'raw') {
    v.setUint32(dd, crc, true)
    v.setUint32(dd + 4, data.length, true)
    v.setUint32(dd + 8, data.length, true)
  } else if (opts.appendDataDescriptor === 'bad') {
    v.setUint32(dd, crc ^ 1, true)
    v.setUint32(dd + 4, data.length, true)
    v.setUint32(dd + 8, data.length, true)
  }
  v.setUint32(cdOff, 0x02014b50, true)
  v.setUint16(cdOff + 4, ((opts.madeBy ?? 0) << 8) | 20, true)
  v.setUint16(cdOff + 6, 20, true)
  v.setUint16(cdOff + 8, flags, true)
  v.setUint32(cdOff + 16, crc, true)
  v.setUint32(cdOff + 20, data.length, true)
  v.setUint32(cdOff + 24, data.length, true)
  v.setUint16(cdOff + 28, n.length, true)
  v.setUint32(cdOff + 38, opts.external ?? 0, true)
  v.setUint32(cdOff + 42, 0, true)
  out.set(n, cdOff + 46)
  const e = cdOff + 46 + n.length
  v.setUint32(e, 0x06054b50, true)
  v.setUint16(e + 8, 1, true)
  v.setUint16(e + 10, 1, true)
  v.setUint32(e + 12, 46 + n.length, true)
  v.setUint32(e + 16, cdOff, true)
  return out
}

describe('theme packs', () => {
  it('round-trips files and takes off a single wrapping folder', async () => {
    const files = [file('my-theme/theme.json', '{"a":1}'), file('my-theme/background.webp', 'RIFFxxxxWEBP')]
    const read = await readZip(writeZip(files))
    assert.deepEqual([...read.keys()].sort(), ['background.webp', 'theme.json'])
    assert.equal(new TextDecoder().decode(read.get('theme.json')), '{"a":1}')
  })

  it('reads deflated members, as zipped by any ordinary tool', async () => {
    const read = await readZip(deflatedZip('theme.json', enc.encode('x'.repeat(5000))))
    assert.equal(read.get('theme.json')?.length, 5000)
  })

  it('refuses unsafe names and members that inflate past their declared size', async () => {
    await assert.rejects(readZip(writeZip([file('../escape.json', '{}')])), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(writeZip([file('a\\b', '{}')])), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(deflatedZip('bomb.bin', new Uint8Array(4 * 1024 * 1024), 100)), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(enc.encode('just text')), (e: unknown) => e instanceof PackError && e.code === 'not-a-zip')
  })

  it('checks every file the manifest lists, byte for byte', async () => {
    const files = [file('theme.json', '{}')]
    const listed = await describeFiles(files)
    const read = await readZip(writeZip(files))
    await verifyManifestFiles(read, listed)
    await assert.rejects(verifyManifestFiles(read, [{ ...listed[0], sha256: '0'.repeat(64) }]), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
    await assert.rejects(verifyManifestFiles(read, [{ path: 'background.webp', bytes: 1, sha256: '' }]), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
  })

  it('hardens readZip against EOCD spoofing, multi-disk, ZIP64, symlinks, unsafe dirs, collisions, LFH drift and bad CRC (E2)', async () => {
    // Trailing garbage past EOCD comment length is rejected.
    const base = writeZip([file('theme.json', '{"ok":true}')])
    const withGarbage = new Uint8Array(base.length + 5)
    withGarbage.set(base, 0)
    await assert.rejects(readZip(withGarbage), (e: unknown) => e instanceof PackError && e.code === 'not-a-zip')

    // Multi-disk EOCD rejected.
    const multiDisk = base.slice()
    new DataView(multiDisk.buffer).setUint16(multiDisk.length - 22 + 4, 1, true)
    await assert.rejects(readZip(multiDisk), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')

    // ZIP64 sentinel rejected.
    const zip64 = base.slice()
    new DataView(zip64.buffer).setUint32(zip64.length - 22 + 12, 0xffffffff, true)
    await assert.rejects(readZip(zip64), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')

    // UNIX (madeBy=3) and macOS/Darwin (madeBy=19) symlinks & special files rejected; regular/dir accepted.
    await assert.rejects(readZip(zipWithEntryMeta('link.txt', enc.encode('x'), { madeBy: 3, external: 0o120777 << 16 })), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(zipWithEntryMeta('maclink.txt', enc.encode('x'), { madeBy: 19, external: 0o120777 << 16 })), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(zipWithEntryMeta('fifo.txt', enc.encode('x'), { madeBy: 19, external: 0o010644 << 16 })), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(zipWithEntryMeta('ntfslink.txt', enc.encode('x'), { madeBy: 10, external: 0x0400 })), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    const okMac = await readZip(zipWithEntryMeta('ok.txt', enc.encode('hi'), { madeBy: 19, external: 0o100644 << 16 }))
    assert.equal(new TextDecoder().decode(okMac.get('ok.txt')), 'hi')

    // Unsafe directory entry names are rejected before skipping; clean directory entry is skipped.
    await assert.rejects(readZip(zipWithEntryMeta('../evil/', new Uint8Array())), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(zipWithEntryMeta('sub/./', new Uint8Array())), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    const safeDir = await readZip(zipWithEntryMeta('my-theme/', new Uint8Array(), { madeBy: 3, external: 0o040755 << 16 }))
    assert.equal(safeDir.size, 0)

    // Case-insensitive filename collision rejected.
    await assert.rejects(readZip(writeZip([file('theme.json', '{}'), file('THEME.JSON', '{}')])), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')

    // LFH filename / flags / data descriptor mismatches rejected; valid bit-3 data descriptor accepted.
    await assert.rejects(readZip(zipWithEntryMeta('theme.json', enc.encode('{}'), { lfhName: 'other.json' })), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(zipWithEntryMeta('theme.json', enc.encode('{}'), { flags: 0x0800, lfhFlags: 0x0808 })), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(zipWithEntryMeta('theme.json', enc.encode('{}'), { flags: 0x0808, lfhZeroSizes: true, appendDataDescriptor: 'none' })), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    await assert.rejects(readZip(zipWithEntryMeta('theme.json', enc.encode('{}'), { flags: 0x0808, lfhZeroSizes: true, appendDataDescriptor: 'bad' })), (e: unknown) => e instanceof PackError && e.code === 'unsafe-archive')
    const ddOk = await readZip(zipWithEntryMeta('theme.json', enc.encode('{"dd":1}'), { flags: 0x0808, lfhZeroSizes: true, appendDataDescriptor: 'sig' }))
    assert.equal(new TextDecoder().decode(ddOk.get('theme.json')), '{"dd":1}')

    // Corrupted member payload failing CRC-32 verification rejected.
    // Start search after the 30-byte LFH + filename so DOS mtime bytes never collide with '{' (0x7B).
    const badCrc = base.slice()
    const payloadAt = badCrc.indexOf('{'.charCodeAt(0), 30 + 'theme.json'.length)
    assert.ok(payloadAt >= 30 + 'theme.json'.length, 'payload offset must sit past the local file header')
    badCrc[payloadAt + 1] ^= 0x01
    await assert.rejects(readZip(badCrc), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
  })

  it('hardens verifyManifestFiles against non-arrays, malformed entries, duplicates, and unlisted files (E2)', async () => {
    const theme = file('theme.json', '{"a":1}')
    const listed = await describeFiles([theme])
    const baseMap = new Map([
      ['manifest.json', enc.encode('{}')],
      ['theme.json', theme.data],
      ['README.txt', enc.encode('readme')],
      ['LICENSE.txt', enc.encode('cc0')],
    ])
    await verifyManifestFiles(baseMap, listed)

    await assert.rejects(verifyManifestFiles(baseMap, null), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
    await assert.rejects(verifyManifestFiles(baseMap, {}), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
    await assert.rejects(verifyManifestFiles(baseMap, []), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
    await assert.rejects(verifyManifestFiles(baseMap, new Array(PACK_LIMITS.maxEntries + 1).fill(listed[0])), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
    await assert.rejects(verifyManifestFiles(baseMap, [listed[0], listed[0]]), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
    await assert.rejects(verifyManifestFiles(baseMap, [{ ...listed[0], sha256: listed[0].sha256.toUpperCase() }]), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
    await assert.rejects(verifyManifestFiles(baseMap, [{ ...listed[0], bytes: 1.5 }]), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')

    const withUnlisted = new Map(baseMap)
    withUnlisted.set('sneaky.js', enc.encode('alert(1)'))
    await assert.rejects(verifyManifestFiles(withUnlisted, listed), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
  })
})
