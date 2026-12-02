import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildCustomMcpPrompt } from '../../apps/web/shared/mcp-prompt-builder.js'
import { copyToClipboard } from '../../apps/web/shared/clipboard.js'

test('remixing without new artwork retains the wallpaper in both languages', () => {
  const options = { idea: 'Bamboo', remixFrom: 'official-bamboo', wantBg: true }
  const zh = buildCustomMcpPrompt(options)
  assert.match(zh, /^请基于现有主题「official-bamboo」/)
  assert.match(zh, /2\. 沿用原主题壁纸/)
  assert.doesNotMatch(zh, /纯配色|clearBackground|backgroundPath/)
  const en = buildCustomMcpPrompt(options, 'en')
  assert.match(en, /2\. Keep the original wallpaper/)
  assert.doesNotMatch(en, /pure-palette|clearBackground|backgroundPath/)
})

test('a custom frame can be requested independently of wallpaper in either language', () => {
  const options = { wantBg: false, wantFrame: true, frameDesc: 'celadon' }
  for (const lang of ['zh', 'en']) {
    const prompt = buildCustomMcpPrompt(options, lang)
    assert.match(prompt, /assetType: "frame"/)
    assert.match(prompt, /frameImagePath \+ frameSlice/)
    assert.match(prompt, lang === 'en' ? /omit backgroundPath/ : /不传 backgroundPath/)
    assert.doesNotMatch(prompt, /assetType: "background"|clearBackground/)
    const remix = buildCustomMcpPrompt({ ...options, remixFrom: 'official-bamboo' }, lang)
    assert.match(remix, /clearBackground: true/)
  }
})

test('a new wallpaper still requests an image and passes its path', () => {
  for (const lang of ['zh', 'en']) {
    const prompt = buildCustomMcpPrompt({ wantBg: true }, lang)
    assert.match(prompt, /assetType: "background"/)
    assert.match(prompt, /backgroundPath/)
    assert.doesNotMatch(prompt, /omit backgroundPath|不传 backgroundPath|clearBackground/)
  }
})

test('wallpaper artwork has its own brief, both for new themes and for remix replacements', () => {
  for (const lang of ['zh', 'en']) {
    const options = { idea: 'Blue hour', wantBg: true, wallpaperDesc: 'A reading lamp by the lake' }
    for (const remixFrom of ['', 'official-bamboo']) {
      const prompt = buildCustomMcpPrompt({ ...options, remixFrom }, lang)
      const assetLine = prompt.split('\n').find(line => line.startsWith('2.'))
      assert.match(assetLine, /assetType: "background".*A reading lamp by the lake/)
      assert.doesNotMatch(assetLine, /Blue hour/)
      assert.match(prompt, /Blue hour/)
      assert.match(prompt, /backgroundPath/)
      if (remixFrom) assert.match(prompt, /replace the source wallpaper|替换原壁纸/)
      assert.doesNotMatch(prompt, /clearBackground/)
    }
    const inherited = buildCustomMcpPrompt({ ...options, remixFrom: 'official-bamboo', wallpaperDesc: '  ' }, lang)
    assert.doesNotMatch(inherited, /assetType: "background"|backgroundPath/)
    const disabled = buildCustomMcpPrompt({ ...options, remixFrom: 'official-bamboo', wantBg: false }, lang)
    assert.match(disabled, /clearBackground: true/)
    assert.doesNotMatch(disabled, /A reading lamp by the lake|assetType: "background"|backgroundPath/)
    const fallback = buildCustomMcpPrompt({ ...options, wallpaperDesc: '' }, lang)
    assert.match(fallback, /assetType: "background".*Blue hour/)
  }
})

test('successful Clipboard API writes do not need a DOM fallback', async t => {
  const writes = []
  t.mock.getter(globalThis, 'navigator', () => ({ clipboard: { writeText: async value => writes.push(value) } }))
  assert.equal(await copyToClipboard('first\nsecond'), true)
  assert.deepEqual(writes, ['first\nsecond'])
})

test('legacy copy preserves text, removes its field, restores focus and reports failure accurately', async t => {
  const text = 'first\nsecond'
  let failModern = false
  const writeText = async () => { throw new Error('clipboard access denied') }
  t.mock.getter(globalThis, 'navigator', () => failModern ? { clipboard: { writeText } } : {})

  let selected, removed, restored, outcome
  const field = { style: {}, focus() {}, select() { selected = field.value }, remove() { removed = true } }
  const doc = {
    activeElement: { focus() { restored = true } },
    createElement(name) { assert.equal(name, 'textarea'); return field },
    body: { appendChild(node) { assert.equal(node, field) } },
    execCommand(command) {
      assert.equal(command, 'copy')
      assert.equal(selected, text)
      if (outcome instanceof Error) throw outcome
      return outcome
    },
  }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc })
  t.after(() => { delete globalThis.document })
  for (failModern of [false, true]) {
    for (outcome of [true, false, new Error('legacy copy denied')]) {
      selected = ''; removed = false; restored = false
      assert.equal(await copyToClipboard(text), outcome === true)
      assert.equal(selected, text)
      assert.equal(removed, true)
      assert.equal(restored, true)
    }
  }
})
