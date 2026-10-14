import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { decodeShareCode, encodeShareCode } from '../src/index.ts'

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
})
