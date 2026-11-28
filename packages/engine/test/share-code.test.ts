import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { decodeShareCode, encodeShareCode, lch } from '../src/index.ts'

const b64url = (obj: unknown) =>
  'HS1-' + Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')

describe('theme codes', () => {
  it('round-trips inputs and hand-edited colours', () => {
    const code = encodeShareCode({ mode: 'dark', nh: 85.12345, nc: 0.01, ah: 200, acc: 0.12, radius: 1 }, { light: {}, dark: { ac: '#FF0000' } })
    assert.match(code, /^HS1-[A-Za-z0-9_-]+$/)
    const { inputs, overrides } = decodeShareCode(code)
    assert.deepEqual(inputs, { mode: 'dark', nh: 85.123, nc: 0.01, ah: 200, acc: 0.12, radius: 1 })
    assert.deepEqual(overrides, { light: {}, dark: { ac: '#FF0000' } })
  })

  it('explains what is wrong with a bad code', () => {
    assert.throws(() => decodeShareCode('hello'), /HS1-/)
    assert.throws(() => decodeShareCode('HS1-@@@'), /HS1-/)
    assert.throws(() => decodeShareCode('HS1-bm90IGpzb24'), /读不出来/)
  })

  it('rejects oversized or non-object payloads, clamps ranges, and sanitizes overrides', () => {
    assert.throws(() => decodeShareCode('HS1-' + 'A'.repeat(9000)), /过长/)
    for (const nonObj of [null, [], 'str', 123]) {
      assert.throws(() => decodeShareCode(b64url(nonObj)), /读不出来/)
    }
    const rawJson = '{"v":1,"mode":"light","nh":-30,"nc":9,"ah":750,"acc":-2,"radius":99,"ov":{"light":{"ac":"#11aa22","__proto__":{"polluted":"#ffffff"},"constructor":"#ffffff","bg-rgb":"0,0,0","evil":"#ffffff","t1":"red; } body{display:none"},"dark":{"bg":"#123456"}}}'
    const hostile = 'HS1-' + Buffer.from(rawJson, 'utf8').toString('base64url')
    const decoded = decodeShareCode(hostile)
    assert.deepEqual(decoded.inputs, { mode: 'light', nh: 330, nc: 0.04, ah: 30, acc: 0.02, radius: 1.6 })
    assert.deepEqual(decoded.overrides, { light: { ac: '#11AA22' }, dark: { bg: '#123456' } })
    assert.equal(({} as Record<string, unknown>).polluted, undefined)
  })

  it('guards color.lch against non-finite inputs and huge/negative hues', () => {
    for (const rgb of [lch(NaN, NaN, NaN), lch(Infinity, -1, Infinity), lch(0.5, 0.1, 1e12), lch(0.5, 0.1, -750)]) {
      assert.equal(rgb.length, 3)
      for (const ch of rgb) assert.ok(Number.isFinite(ch) && ch >= 0 && ch <= 1, `bad channel: ${ch}`)
    }
  })
})
