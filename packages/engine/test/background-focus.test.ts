import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

const modulePath = '../src/background-focus.ts'
const feature = await import(modulePath).catch(() => null)

function pixels(width: number, height: number, color: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(color(x, y), (y * width + x) * 4)
  return { width, height, data }
}

describe('local background focus', () => {
  it('keeps an opaque uniform image centered without claiming detail', () => {
    assert.ok(feature, 'the background focus module is implemented')
    assert.deepEqual(feature.analyzeBackgroundFocus(pixels(32, 16, () => [90, 130, 160, 255])), { focusX: 0.5, busyness: 0 })
    assert.deepEqual(feature.analyzeBackgroundFocus(pixels(1, 1, () => [0, 0, 0, 255])), { focusX: 0.5, busyness: 0 })
  })

  it('rejects malformed, oversized, nonfinite and fully transparent pixel buffers', () => {
    assert.ok(feature)
    for (const invalid of [
      null, {}, { width: 0, height: 1, data: [] }, { width: 1.5, height: 1, data: [0, 0, 0, 255] },
      { width: 1, height: Infinity, data: [] }, { width: 65, height: 1, data: new Uint8Array(260) },
      { width: 1, height: 1, data: [0, 0, 0] }, { width: 1, height: 1, data: [0, NaN, 0, 255] },
      { width: 1, height: 1, data: [256, 0, 0, 255] }, pixels(8, 8, () => [255, 0, 40, 0]),
    ]) assert.equal(feature.analyzeBackgroundFocus(invalid), null)
  })

  it('preserves the side with concentrated detail instead of cropping to the empty center', () => {
    assert.ok(feature)
    const right = feature.analyzeBackgroundFocus(pixels(64, 32, (x, y) => {
      const tone = x >= 45 && y >= 5 && y < 27 ? ((x + y) % 2 ? 240 : 20) : 120
      return [tone, tone, tone, 255]
    }))
    assert.ok(right.focusX > 0.7 && right.focusX < 0.95, `right detail focus: ${right.focusX}`)
    const left = feature.analyzeBackgroundFocus(pixels(64, 32, (x, y) => {
      const tone = x <= 18 && y >= 5 && y < 27 ? ((x + y) % 2 ? 240 : 20) : 120
      return [tone, tone, tone, 255]
    }))
    assert.ok(left.focusX < 0.3 && left.focusX > 0.05, `left detail focus: ${left.focusX}`)
    assert.ok(right.busyness > 0 && right.busyness <= 1)
    assert.ok(Math.abs(right.focusX + left.focusX - 1) < 0.02, 'mirroring the image mirrors the focus')
  })

  it('reports greater visual noise for full-image detail and ignores invisible detail', () => {
    assert.ok(feature)
    const busy = feature.analyzeBackgroundFocus(pixels(64, 32, (x, y) => {
      const tone = (x + y) % 2 ? 255 : 0
      return [tone, tone, tone, 255]
    }))
    assert.equal(busy.focusX, 0.5)
    assert.ok(busy.busyness > 0.7 && busy.busyness <= 1)
    const hidden = feature.analyzeBackgroundFocus(pixels(64, 32, (x, y) => x < 32 ? [120, 120, 120, 255] : [(x + y) % 2 ? 255 : 0, 0, 0, 0]))
    assert.deepEqual(hidden, { focusX: 0.5, busyness: 0 })
  })
})
