import assert from 'node:assert/strict'
import type { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { Library } from '../src/library.ts'
import { Manager, parsePageMessage } from '../src/manager.ts'

const presentation = {
  frame: 'lace', ornamentStrength: 0.6, material: 'linen', font: 'serif', textSize: 16, codeSize: 13,
  lineHeight: 1.6, density: 'comfortable', workMode: 'ambient', focus: 'theme',
  css: 'composer { border: 1px solid var(--cc-ac); }',
}
const fresh = () => {
  const root = join(import.meta.dirname, '..', '..', '..', '.data', 'manager-tests')
  mkdirSync(root, { recursive: true })
  return new Library({ dataDir: mkdtempSync(join(root, 'skin-presentation-')) })
}

async function isolatedManager(library: Library) {
  const toApp = new PassThrough(), fromApp = new PassThrough()
  const events = new EventEmitter()
  const child = Object.assign(events, { stdio: [null, null, null, toApp, fromApp], kill: () => { events.emit('exit', 0) } })
  const messages: Record<string, unknown>[] = []
  let buffer = ''
  toApp.on('data', bytes => {
    buffer += String(bytes)
    let end
    while ((end = buffer.indexOf('\0')) !== -1) {
      const request = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1)
      let result = {}
      if (request.method === 'Browser.getVersion') result = { userAgent: ' claude-code-desktop/0.7.3 Chrome/148' }
      if (request.method === 'Target.getTargets') result = { targetInfos: [{ type: 'page', targetId: 'fixture', attached: false }] }
      if (request.method === 'Target.attachToTarget') result = { sessionId: 'fixture-session' }
      if (request.method === 'Page.addScriptToEvaluateOnNewDocument') result = { identifier: `fixture-script-${request.id}` }
      if (request.method === 'Runtime.evaluate') {
        const expression: string = request.params.expression
        const marker = 'globalThis.__ccHahaSkin.receive('
        if (expression.includes(marker)) messages.push(JSON.parse(expression.slice(expression.indexOf(marker) + marker.length, -1)))
      }
      queueMicrotask(() => fromApp.write(JSON.stringify({ id: request.id, result }) + '\0'))
    }
  })
  const manager = new Manager({ app: 'fixture-only', library, log: () => {}, openFolder: () => {}, startTimeoutMs: 100, spawnImpl: (() => child) as unknown as typeof spawn })
  const done = manager.run()
  const waitFor = async (predicate: () => boolean) => {
    for (let i = 0; i < 300; i++) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    assert.fail('isolated manager did not deliver the expected protocol message')
  }
  await waitFor(() => manager.connection.sessions.length === 1)
  return {
    manager, messages, waitFor,
    send(message: unknown) { fromApp.write(JSON.stringify({ method: 'Runtime.bindingCalled', sessionId: 'fixture-session', params: { name: '__ccHahaSkinSend', payload: JSON.stringify(message), executionContextId: 1 } }) + '\0') },
    async stop() { child.emit('exit', 0); await done },
  }
}

describe('manager presentation messages', () => {
  it('accepts checked presentation and explicit restoration, with strict field shapes', () => {
    const msg = { t: 'presentation', id: 'official-dawn', presentation }
    assert.deepEqual(parsePageMessage(JSON.stringify(msg)), msg)
    assert.deepEqual(parsePageMessage('{"t":"presentation","id":"official-dawn","presentation":null}'), { t: 'presentation', id: 'official-dawn', presentation: null })
    for (const bad of [
      { ...msg, id: '../theme' }, { ...msg, presentation: [] },
      { ...msg, presentation: { ...presentation, textSize: 99 } },
      { ...msg, presentation: { ...presentation, frame: 'unknown' } },
      { ...msg, presentation: { ...presentation, css: 1 } },
      { ...msg, presentation: { ...presentation, extra: true } },
      { ...msg, presentation: { ...presentation, frame: 'custom' } },
      { ...msg, presentation: { ...presentation, frame: 'custom', frameImage: 'frame.svg', frameSlice: [16, 16, 16, 16] } },
      { ...msg, presentation: { ...presentation, frame: 'custom', frameImage: 'frame.png', frameSlice: [2, 16, 16, 16] } },
      { ...msg, presentation: { ...presentation, frame: 'custom', frameImage: 'frame.png', frameSlice: [16.5, 16, 16, 16] } },
      { ...msg, extra: true },
    ]) assert.equal(parsePageMessage(JSON.stringify(bad)), null, JSON.stringify(bad))
    const customMsg = { t: 'presentation', id: 'official-dawn', presentation: { ...presentation, frame: 'custom', frameImage: 'frame.png', frameSlice: [16, 20, 16, 20] } }
    assert.deepEqual(parsePageMessage(JSON.stringify(customMsg)), customMsg)
  })

  it('rejects unsafe and oversized component CSS before settings can change', () => {
    for (const css of ['body { color: red; }', 'composer { display: none; }', 'composer { background: url(https://evil.test/a); }', 'x'.repeat(8193)]) {
      assert.equal(parsePageMessage(JSON.stringify({ t: 'presentation', id: 'official-dawn', presentation: { ...presentation, css } })), null, css.slice(0, 90))
    }
  })

  it('checks favorite messages without coercing flags or accepting extra fields', () => {
    assert.deepEqual(parsePageMessage('{"t":"favorite","id":"official-dawn","on":true}'), { t: 'favorite', id: 'official-dawn', on: true })
    for (const msg of [{ t: 'favorite', id: '../x', on: true }, { t: 'favorite', id: 'official-dawn', on: 1 }, { t: 'favorite', id: 'official-dawn' }, { t: 'favorite', id: 'official-dawn', on: false, extra: 1 }]) {
      assert.equal(parsePageMessage(JSON.stringify(msg)), null)
    }
  })
})

describe('manager presentation settings', () => {
  it('migrates old settings and bounds, checks and deduplicates theme collections', () => {
    const lib = fresh()
    writeFileSync(lib.settingsFile, JSON.stringify({ version: 1, current: 'official-dawn' }))
    assert.deepEqual(lib.settings().favorites, [])
    assert.deepEqual(lib.settings().recent, [])
    const ids = Array.from({ length: 180 }, (_, i) => `hs-test-${i}`)
    writeFileSync(lib.settingsFile, JSON.stringify({ favorites: ['../x', null, ids[0], ...ids], recent: ['bad id', ids[0], ...ids] }))
    assert.equal(lib.settings().favorites.length, 128)
    assert.equal(lib.settings().recent.length, 32)
    assert.equal(new Set(lib.settings().favorites).size, 128)
    assert.equal(lib.settings().recent[0], ids[0])
  })

  it('treats non-object settings as an empty legacy file', () => {
    const lib = fresh()
    for (const raw of ['null', '[]', '42', '"old"']) {
      writeFileSync(lib.settingsFile, raw)
      assert.equal(lib.settings().current, null)
      assert.deepEqual(lib.settings().favorites, [])
    }
  })

  it('records actual use most recently first, favorites independently, and purges missing themes', () => {
    const lib = fresh()
    lib.setCurrent('official-dawn')
    lib.setCurrent('official-ink')
    lib.setCurrent('official-dawn')
    lib.setCurrent(null)
    assert.deepEqual(lib.settings().recent, ['official-dawn', 'official-ink'])
    lib.setFavorite('official-dawn', true)
    lib.setFavorite('official-dawn', true)
    lib.setFavorite('official-ink', true)
    lib.setFavorite('official-dawn', false)
    assert.deepEqual(lib.settings().favorites, ['official-ink'])
    lib.reconcileCollections(['official-dawn'])
    assert.deepEqual(lib.settings().recent, ['official-dawn'])
    assert.deepEqual(lib.settings().favorites, [])
  })

  it('saves personal presentation without losing existing adjustments and rejects invalid CSS atomically', () => {
    const lib = fresh()
    lib.setTweaks('official-dawn', { surface: -0.1, effects: 0.4, profile: 'paper' })
    assert.equal(lib.setPresentation('official-dawn', presentation).ok, true)
    assert.equal(lib.tweaks('official-dawn').surface, -0.1)
    assert.equal(lib.tweaks('official-dawn').effects, 0.4)
    assert.equal(lib.tweaks('official-dawn').presentation?.frame, 'lace')
    const before = readFileSync(lib.settingsFile, 'utf8')
    assert.equal(lib.setPresentation('official-dawn', { ...presentation, css: 'composer { opacity: 0; }' }).ok, false)
    assert.equal(readFileSync(lib.settingsFile, 'utf8'), before)
    assert.equal(lib.setPresentation('official-dawn', null).ok, true)
    assert.equal(lib.tweaks('official-dawn').presentation, undefined)
    assert.equal(lib.tweaks('official-dawn').surface, -0.1)
  })

  it('validates optional ornamentFinish and ornamentColor strictly on personal presentation saves', () => {
    const lib = fresh()
    assert.equal(lib.setPresentation('official-dawn', { ...presentation, ornamentFinish: 'glow', ornamentColor: '#D8B46C' }).ok, true)
    assert.equal(lib.tweaks('official-dawn').presentation?.ornamentFinish, 'glow')
    assert.equal(lib.tweaks('official-dawn').presentation?.ornamentColor, '#D8B46C')
    assert.equal(lib.setPresentation('official-dawn', { ...presentation, ornamentFinish: 'neon' as never }).ok, false)
    assert.equal(lib.setPresentation('official-dawn', { ...presentation, ornamentColor: 'red' }).ok, false)
    assert.equal(lib.setPresentation('official-dawn', { ...presentation, ornamentColor: '#12345' }).ok, false)
    assert.equal(lib.tweaks('official-dawn').presentation?.ornamentFinish, 'glow')
  })

  it('exports and strictly validates portable settings backup JSON (tweaks, presentation, favorites & schedule)', () => {
    const lib = fresh()
    lib.setTweaks('official-dawn', { surface: -0.08, effects: 0.75, profile: 'paper' })
    assert.equal(lib.setPresentation('official-dawn', { ...presentation, ornamentFinish: 'metallic', ornamentColor: '#D8B46C' }).ok, true)
    lib.setFavorite('official-dawn', true)
    lib.setSchedule({ on: true, day: 'official-dawn', night: 'official-harbor', dayAt: '08:00', nightAt: '20:00' })
    const backup = lib.exportSettingsJson()
    const target = fresh()
    assert.equal(target.importSettingsJson(backup).ok, true)
    assert.equal(target.tweaks('official-dawn').surface, -0.08)
    assert.equal(target.tweaks('official-dawn').presentation?.ornamentFinish, 'metallic')
    assert.equal(target.tweaks('official-dawn').presentation?.ornamentColor, '#D8B46C')
    assert.deepEqual(target.settings().favorites, ['official-dawn'])
    assert.equal(target.settings().schedule.on, true)
    assert.equal(target.importSettingsJson('not json').ok, false)
    assert.equal(target.importSettingsJson(JSON.stringify({ format: 'wrong', version: 1 })).ok, false)
    assert.equal(target.importSettingsJson(JSON.stringify({ format: 'cc-haha-skin-settings', version: 1, tweaks: { 'official-dawn': { presentation: { ...presentation, css: 'composer { display: none; }' } } } })).ok, false)
  })

  it('accepts safe studio deep-link & settings messages while rejecting arbitrary URLs', () => {
    assert.deepEqual(parsePageMessage(JSON.stringify({ t: 'open', what: 'studio', id: 'official-astral' })), { t: 'open', what: 'studio', id: 'official-astral' })
    assert.deepEqual(parsePageMessage(JSON.stringify({ t: 'open', what: 'studio' })), { t: 'open', what: 'studio', id: null })
    assert.equal(parsePageMessage(JSON.stringify({ t: 'open', what: 'studio', id: 'https://evil.example' })), null)
    assert.deepEqual(parsePageMessage(JSON.stringify({ t: 'settings-export' })), { t: 'settings-export' })
    assert.equal(parsePageMessage(JSON.stringify({ t: 'settings-import', json: '' })), null)
  })
})

describe('isolated manager presentation protocol', () => {
  it('exposes effective presentation, leaves previews out of recent, and reports rejected saves visibly', async () => {
    const empty = fresh()
    const lib = new Library({ dataDir: empty.dataDir, officialDir: join(import.meta.dirname, '..', '..', '..', 'themes') })
    const fixture = await isolatedManager(lib)
    try {
      fixture.send({ t: 'preview', id: 'official-dawn' })
      await fixture.waitFor(() => fixture.messages.some(m => m.t === 'theme' && m.preview === true))
      assert.deepEqual(lib.settings().recent, [])
      fixture.send({ t: 'use', id: 'official-dawn' })
      await fixture.waitFor(() => fixture.messages.some(m => m.t === 'library' && m.current === 'official-dawn'))
      const library = fixture.messages.findLast(m => m.t === 'library')!
      assert.equal(typeof (library.presentation as Record<string, unknown>).textSize, 'number')
      assert.deepEqual(library.recent, ['official-dawn'])
      fixture.send({ t: 'favorite', id: 'official-dawn', on: true })
      await fixture.waitFor(() => fixture.messages.some(m => m.t === 'library' && (m.favorites as string[]).includes('official-dawn')))
      const before = readFileSync(lib.settingsFile, 'utf8')
      fixture.send({ t: 'presentation', id: 'official-dawn', presentation: { ...presentation, css: 'composer { display: none; }' } })
      await fixture.waitFor(() => fixture.messages.some(m => m.t === 'result' && m.op === 'presentation' && m.ok === false))
      assert.equal(readFileSync(lib.settingsFile, 'utf8'), before)
      fixture.send({ t: 'presentation', id: 'official-dawn', presentation })
      await fixture.waitFor(() => fixture.messages.some(m => m.t === 'result' && m.op === 'presentation' && m.ok === true))
      assert.equal(lib.tweaks('official-dawn').presentation?.frame, 'lace')
      fixture.send({ t: 'tweak', id: 'official-dawn', tweak: { surface: -0.1 } })
      await fixture.waitFor(() => lib.tweaks('official-dawn').surface === -0.1)
      assert.equal(lib.tweaks('official-dawn').presentation?.frame, 'lace', 'ordinary tweaks retain personal presentation')
      fixture.send({ t: 'tweak', id: 'official-dawn', tweak: { surface: -0.1, profile: 'terminal' } })
      await fixture.waitFor(() => fixture.messages.some(m => m.t === 'library' && (m.presentation as Record<string, unknown>)?.frame === 'circuit'))
      assert.equal(lib.tweaks('official-dawn').presentation, undefined, 'a new full-style preset clears personal presentation')
      assert.deepEqual(lib.settings().recent, ['official-dawn'], 'appearance changes do not reorder recent themes')
    } finally { await fixture.stop() }
  })
})
