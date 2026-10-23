import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { runInNewContext } from 'node:vm'
import { DEFAULT_PRESENTATION } from '../../../packages/engine/src/presentation.ts'
import { rendererSource } from '../src/manager.ts'

function fixture(options: { canvasUnavailable?: boolean; canvasThrows?: boolean; noImage?: boolean; invalidDimensions?: boolean } = {}, initial: Parameters<typeof rendererSource>[0] = null) {
  const properties = new Map<string, string>()
  const attributes = new Set<string>()
  const elements = new Map<string, { id: string; textContent: string }>()
  const images: { src: string; naturalWidth: number; naturalHeight: number; onload: (() => void) | null; onerror: (() => void) | null }[] = []
  const canvases: { width: number; height: number }[] = []
  let reads = 0
  const root = {
    dataset: { theme: 'white' }, lang: 'en',
    style: { setProperty: (key: string, value: string) => properties.set(key, value), removeProperty: (key: string) => properties.delete(key) },
    setAttribute: (key: string) => attributes.add(key), removeAttribute: (key: string) => attributes.delete(key), hasAttribute: (key: string) => attributes.has(key),
  }
  const document = {
    documentElement: root, body: null,
    head: { appendChild: (element: { id: string; textContent: string }) => elements.set(element.id, element) },
    getElementById: (id: string) => elements.get(id) ?? null,
    querySelectorAll: () => [], addEventListener: () => {},
    createElement: (tag: string) => {
      if (tag === 'style') return { id: '', textContent: '' }
      assert.equal(tag, 'canvas', 'focus analysis only creates its own local canvas')
      const canvas = { width: 0, height: 0, getContext: () => options.canvasUnavailable ? null : {
        drawImage: () => { if (options.canvasThrows) throw new Error('canvas pixels unavailable') },
        getImageData: () => {
          reads++
          const data = new Uint8ClampedArray(canvas.width * canvas.height * 4)
          for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
            const tone = x > canvas.width * 0.7 ? ((x + y) % 2 ? 240 : 20) : 120
            data.set([tone, tone, tone, 255], (y * canvas.width + x) * 4)
          }
          return { width: canvas.width, height: canvas.height, data }
        },
      } }
      canvases.push(canvas)
      return canvas
    },
  }
  class LocalImage {
    src = ''; naturalWidth = options.invalidDimensions ? 0 : 1600; naturalHeight = 800
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    constructor() { images.push(this) }
  }
  const context = {
    document, location: { href: 'https://fixture.invalid/' }, navigator: { language: 'en' },
    MutationObserver: class { observe() {} }, window: {},
    __ccHahaSkinSend: () => {},
    URL: { createObjectURL: () => 'blob:local-background' }, Blob, atob,
    ...(options.noImage ? {} : { Image: LocalImage }),
  }
  runInNewContext(rendererSource(initial), context)
  const receive = (context as unknown as { __ccHahaSkin: { receive: (message: unknown) => void } }).__ccHahaSkin.receive
  const use = (id: string | null, sha256 = 'a'.repeat(64), focus = 'auto', workMode = 'ambient') => receive({ t: 'theme', id, css: '', picture: id ? { sha256, mimeType: 'image/png' } : null, presentation: { focus, workMode } })
  const picture = (sha256 = 'a'.repeat(64)) => receive({ t: 'picture', sha256, mimeType: 'image/png', data: 'AA==' })
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }
  return { properties, images, canvases, reads: () => reads, use, picture, flush }
}

describe('production renderer local background focus', () => {
  it('analyzes an existing blob locally at at most 64 pixels and reuses the result', async () => {
    const f = fixture()
    f.use('official-dawn'); f.picture(); await f.flush()
    assert.equal(f.images.length, 1, 'auto focus loads the already cached local blob')
    assert.equal(f.images[0].src, 'blob:local-background')
    f.images[0].onload!(); await f.flush()
    assert.deepEqual(f.canvases.map(c => [c.width, c.height]), [[64, 32]])
    assert.ok(parseFloat(f.properties.get('--skin-focus-x')!) > 70)
    assert.ok(Number(f.properties.get('--skin-focus-surface')) > 0 && Number(f.properties.get('--skin-focus-surface')) <= 0.12, 'busy images only add a bounded reading surface')
    f.use('official-harbor', 'a'.repeat(64)); await f.flush()
    assert.equal(f.images.length, 1, 'same image hash is not decoded again')
    assert.equal(f.reads(), 1)
  })

  it('clears previous focus and discards late results after theme, image or focus changes', async () => {
    const f = fixture()
    f.use('official-dawn'); f.picture(); await f.flush()
    const oldImage = f.images[0]
    assert.ok(oldImage, 'image analysis has started')
    f.use('official-harbor', 'b'.repeat(64), 'right')
    oldImage.onload!(); await f.flush()
    assert.equal(f.properties.get('--skin-focus-x'), undefined, 'manual focus stays in generated CSS')
    assert.equal(f.properties.get('--skin-focus-surface'), undefined)
    f.use('official-dawn'); await f.flush()
    assert.ok(parseFloat(f.properties.get('--skin-focus-x')!) > 70, 'a completed result remains reusable')
    for (const focus of ['theme', 'left', 'right']) {
      f.use('official-dawn', 'a'.repeat(64), focus); await f.flush()
      assert.equal(f.properties.get('--skin-focus-x'), undefined)
      assert.equal(f.properties.get('--skin-focus-surface'), undefined)
    }
    f.use('official-dawn'); await f.flush()
    f.use(null); await f.flush()
    assert.equal(f.properties.get('--skin-focus-x'), undefined, 'original appearance removes local focus')
    assert.equal(f.properties.get('--skin-focus-surface'), undefined)
  })

  it('does not restore a pending focus after the background is turned off', async () => {
    const f = fixture()
    f.use('official-dawn'); f.picture(); await f.flush()
    assert.ok(f.images[0])
    f.use('official-dawn', 'a'.repeat(64), 'auto', 'off')
    f.images[0].onload!(); await f.flush()
    assert.equal(f.properties.get('--skin-focus-x'), undefined)
    assert.equal(f.properties.get('--skin-focus-surface'), undefined)
  })

  it('preserves the embedded initial presentation before the first manager reply', async () => {
    const f = fixture({}, { id: 'official-dawn', css: '', picture: { sha256: 'a'.repeat(64), mimeType: 'image/png' }, presentation: { ...DEFAULT_PRESENTATION, focus: 'auto' } })
    f.picture(); await f.flush()
    assert.ok(f.images[0])
    f.images[0].onload!(); await f.flush()
    assert.ok(parseFloat(f.properties.get('--skin-focus-x')!) > 70)
  })

  it('keeps the theme usable when local decoding or canvas pixels are unavailable', async () => {
    for (const options of [{ canvasUnavailable: true }, { canvasThrows: true }, { invalidDimensions: true }, { noImage: true }, {}]) {
      const f = fixture(options)
      f.use('official-dawn'); f.picture(); await f.flush()
      if (f.images[0]) options.canvasUnavailable || options.canvasThrows || options.invalidDimensions ? f.images[0].onload!() : f.images[0].onerror!()
      await f.flush()
      assert.equal(f.properties.get('--skin-focus-x'), undefined)
      assert.equal(f.properties.get('--skin-focus-surface'), undefined)
      assert.equal(f.properties.get('--skin-wall'), 'url("blob:local-background")')
      f.use('official-dawn'); await f.flush()
      assert.ok(f.images.length <= 1, 'a failed image hash is not repeatedly decoded')
    }
  })
})
