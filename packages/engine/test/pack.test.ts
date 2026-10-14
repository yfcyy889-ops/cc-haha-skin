import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { PackError, describeFiles, readZip, verifyManifestFiles, writeZip } from '../src/index.ts'

const enc = new TextEncoder()
const file = (path: string, text: string) => ({ path, data: enc.encode(text) })

/** A zip whose one member is deflated and may lie about its size. */
function deflatedZip(name: string, data: Uint8Array, declared = data.length): Uint8Array {
  const body = deflateRawSync(data)
  const n = enc.encode(name)
  const out = new Uint8Array(30 + n.length + body.length + 46 + n.length + 22)
  const v = new DataView(out.buffer)
  v.setUint32(0, 0x04034b50, true); v.setUint16(8, 8, true); v.setUint32(18, body.length, true); v.setUint32(22, declared, true); v.setUint16(26, n.length, true)
  out.set(n, 30); out.set(body, 30 + n.length)
  const c = 30 + n.length + body.length
  v.setUint32(c, 0x02014b50, true); v.setUint16(c + 10, 8, true); v.setUint32(c + 20, body.length, true); v.setUint32(c + 24, declared, true); v.setUint16(c + 28, n.length, true)
  out.set(n, c + 46)
  const e = c + 46 + n.length
  v.setUint32(e, 0x06054b50, true); v.setUint16(e + 8, 1, true); v.setUint16(e + 10, 1, true); v.setUint32(e + 12, 46 + n.length, true); v.setUint32(e + 16, c, true)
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
})
