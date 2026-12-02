import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { createContext, runInContext, runInNewContext } from 'node:vm'
import { buildThemePack, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { Library } from '../src/library.ts'
import {
  MCP_COMMAND_MAX_QUEUE, MCP_COMMAND_TTL_MS, MCP_RECEIPT_TTL_MS,
  liveStatusPath, mcpCommandsDir, mcpReceiptsDir, parseMcpCommand, readMcpCommands, writeCommandReceipt,
  type LiveCommandReceipt, type LiveStatus,
} from '../src/live-bridge.ts'
import { Manager, isAuxiliaryTargetUrl, rendererSource } from '../src/manager.ts'
import { enqueueInstallRequest } from '../src/protocol.ts'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const WEBP = new Uint8Array(Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64'))
const ORIGIN = 'https://cc-haha-skin.com'

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function makePack(over: Partial<ThemeDesign> = {}, id = 'hs-verify-demo'): Promise<Uint8Array> {
  const design: ThemeDesign = {
    mode: 'dark', nh: 250, nc: 0.012, ah: 210, acc: 0.11, radius: 1, overrides: { light: {}, dark: {} },
    background: { fx: 0.5, fy: 0.4, zoom: 1, blur: 4, read: { light: 0.9, dark: 0.8 } },
    name: '渲染核验主题', author: 'alice', license: 'cc0', version: '1.2.0', remixOf: null, ...over,
  }
  const files = await buildThemePack(design, { data: WEBP, ext: 'webp' }, { createdAt: '2026-12-01T00:00:00Z', id })
  return writeZip(files)
}

function fakeFetch(routes: Record<string, () => Response | Promise<Response>>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const handler = routes[url]
    if (!handler) return new Response('Not found', { status: 404 })
    return handler()
  }) as typeof fetch
}

type VerifyPayload = {
  id: string | null
  expectCss: boolean
  pictureSha256: string | null
  timeoutMs: number
}

type VerifyResponse =
  | { result: { type: 'object'; value: Record<string, unknown> } }
  | { exceptionDetails: { text: string } }
  | Record<string, never>

/** Fake cc-haha DevTools host that supports modern Runtime.evaluate verifyRender responses. */
function fakeVerifyHost(onVerify: (expected: VerifyPayload, callIndex: number) => VerifyResponse, initialFrameUrl?: string) {
  const child = new EventEmitter() as EventEmitter & { stdio: unknown[]; kill: () => void }
  const toApp = new PassThrough()
  const fromApp = new PassThrough()
  child.stdio = [null, null, null, toApp, fromApp]
  child.kill = () => child.emit('exit', 0)
  const received: Array<Record<string, unknown>> = []
  const verifyCalls: VerifyPayload[] = []
  let buf = ''
  let nextScript = 1
  toApp.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8')
    let i: number
    while ((i = buf.indexOf('\0')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i)) as { id: number; method: string; params?: Record<string, unknown>; sessionId?: string }
      buf = buf.slice(i + 1)
      if (msg.method === 'Browser.getVersion') {
        fromApp.write(JSON.stringify({ id: msg.id, result: { userAgent: 'Claude Code Haha/0.9.0 Chrome/150.0.0.0' } }) + '\0')
      } else if (msg.method === 'Target.getTargets') {
        fromApp.write(JSON.stringify({ id: msg.id, result: { targetInfos: [{ targetId: 'T1', type: 'page', url: 'about:blank', attached: false }] } }) + '\0')
      } else if (msg.method === 'Target.attachToTarget') {
        fromApp.write(JSON.stringify({ id: msg.id, result: { sessionId: 'S1' } }) + '\0')
      } else if (msg.method === 'Page.getFrameTree' && initialFrameUrl) {
        fromApp.write(JSON.stringify({ id: msg.id, result: { frameTree: { frame: { id: 'main', url: initialFrameUrl } } } }) + '\0')
      } else if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
        fromApp.write(JSON.stringify({ id: msg.id, result: { identifier: String(nextScript++) } }) + '\0')
      } else if (msg.method === 'Runtime.evaluate') {
        const expr = String(msg.params?.expression ?? '')
        const recvMatch = /receive\((.*)\)$/.exec(expr)
        const verifyMatch = /verifyRender\((\{.*\})\)/.exec(expr)
        if (recvMatch) {
          received.push(JSON.parse(recvMatch[1]))
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        } else if (verifyMatch) {
          const payload = JSON.parse(verifyMatch[1]) as VerifyPayload
          const idx = verifyCalls.length
          verifyCalls.push(payload)
          const reply = onVerify(payload, idx)
          fromApp.write(JSON.stringify({ id: msg.id, result: reply }) + '\0')
        } else {
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        }
      } else {
        fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
      }
    }
  })
  const sendFromPage = (payload: Record<string, unknown>) => {
    fromApp.write(JSON.stringify({
      method: 'Runtime.bindingCalled',
      sessionId: 'S1',
      params: { name: '__ccHahaSkinSend', payload: JSON.stringify(payload), executionContextId: 10 },
    }) + '\0')
  }
  const navigate = (frame: { id: string; url: string; parentId?: string }) => {
    fromApp.write(JSON.stringify({ method: 'Page.frameNavigated', sessionId: 'S1', params: { frame } }) + '\0')
  }
  return { child, received, verifyCalls, sendFromPage, navigate, close: () => child.emit('exit', 0) }
}

async function waitUntil<T>(fn: () => T | undefined, timeoutMs = 3000): Promise<T> {
  const end = Date.now() + timeoutMs
  for (;;) {
    const v = fn()
    if (v !== undefined) return v
    if (Date.now() > end) throw new Error('timed out waiting for condition')
    await new Promise(r => setTimeout(r, 15))
  }
}

/* ── 1. renderer.js verifyRender unit tests ───────────────────────── */

describe('renderer.js verifyRender and render state tracking', () => {
  class StubStyle {
    tagName = 'STYLE'
    id = ''
    textContent = ''
    media = ''
    disabled = false
    isConnected = true
  }

  class StubNode {
    tagName: string
    id = ''
    textContent = ''
    innerHTML = ''
    className = ''
    dataset: Record<string, string> = {}
    attrs: Record<string, string> = {}
    cssProps = new Map<string, string>()
    style: Record<string, unknown> = {
      setProperty: (k: string, v: string) => { this.cssProps.set(k, v) },
      removeProperty: (k: string) => { this.cssProps.delete(k) },
      getPropertyValue: (k: string) => this.cssProps.get(k) ?? '',
    }
    children: StubNode[] = []
    parentElement: StubNode | null = null
    constructor(tag: string) { this.tagName = tag.toUpperCase() }
    setAttribute(k: string, v: string) {
      this.attrs[k] = v
      if (k === 'class') this.className = v
      if (k === 'id') this.id = v
    }
    getAttribute(k: string) { return this.attrs[k] ?? null }
    removeAttribute(k: string) { delete this.attrs[k] }
    hasAttribute(k: string) { return k in this.attrs }
    toggleAttribute(k: string, force: boolean) { if (force) this.setAttribute(k, ''); else this.removeAttribute(k) }
    append(...nodes: unknown[]) {
      for (const n of nodes) {
        if (n instanceof StubNode) { n.parentElement = this; this.children.push(n) }
      }
    }
    appendChild(n: StubNode) { this.append(n); return n }
    attachShadow() { return new StubNode('shadow-root') }
    addEventListener() {}
    removeEventListener() {}
    remove() {
      if (!this.parentElement) return
      const idx = this.parentElement.children.indexOf(this)
      if (idx >= 0) this.parentElement.children.splice(idx, 1)
      this.parentElement = null
    }
    querySelectorAll() { return [] }
    querySelector() { return null }
  }

  function makeRendererHarness(opts: { lang?: 'zh' | 'en'; withImage?: boolean; imageMode?: 'ok' | 'error' | 'zero-dim' | 'manual'; href?: string; windowKind?: string; builtinCustomStyleCss?: string; coldStart?: boolean } = {}) {
    const styles = new Map<string, StubStyle>()
    if (opts.builtinCustomStyleCss) {
      const builtin = new StubStyle()
      builtin.id = 'cc-haha-custom-theme'
      builtin.textContent = opts.builtinCustomStyleCss
      styles.set(builtin.id, builtin)
    }
    const toasts: Array<{ text: string; isErr: boolean }> = []
    const images: Array<{ src: string; naturalWidth: number; naturalHeight: number; complete: boolean; onload: (() => void) | null; onerror: (() => void) | null }> = []
    const sent: unknown[] = []
    let blobSeq = 0
    let headReady = !opts.coldStart
    let bodyReady = !opts.coldStart
    let onDomReady: (() => void) | undefined
    type RecordStub = { type: 'attributes' | 'childList' | 'characterData'; target: unknown; attributeName?: string; addedNodes?: unknown[] }
    const watches = new Set<{ node: unknown; options: MutationObserverInit; callback: (records: RecordStub[]) => void }>()
    function deliver(node: unknown, record: RecordStub) {
      for (const watch of [...watches]) {
        if (watch.node !== node || !watch.options[record.type]) continue
        if (node !== record.target && !watch.options.subtree) continue
        if (record.attributeName && !watch.options.attributeFilter?.includes(record.attributeName)) continue
        watch.callback([record])
      }
    }

    const root = new StubNode('html')
    root.dataset.theme = 'white'
    if (opts.windowKind) root.dataset.windowKind = opts.windowKind
    ;(root as unknown as { lang: string }).lang = opts.lang ?? 'en'
    const body = new StubNode('body')
    const head = {
      appendChild: (node: StubStyle) => {
        if (node.id) styles.set(node.id, node)
        return node
      },
    }
    const winObj: Record<string, unknown> = {
      innerWidth: 1280, innerHeight: 800,
      addEventListener() {}, removeEventListener() {},
    }
    winObj.top = winObj

    class FakeImage {
      src = ''
      naturalWidth = 0
      naturalHeight = 0
      complete = false
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      constructor() {
        images.push(this)
        const mode = opts.imageMode ?? 'ok'
        if (mode !== 'manual') {
          queueMicrotask(() => {
            if (mode === 'ok') {
              this.naturalWidth = 1280
              this.naturalHeight = 720
              this.complete = true
              this.onload?.()
            } else if (mode === 'zero-dim') {
              this.naturalWidth = 0
              this.naturalHeight = 0
              this.onload?.()
            } else if (mode === 'error') {
              this.onerror?.()
            }
          })
        }
      }
    }

    const ctx: Record<string, unknown> = {
      window: winObj,
      HTMLStyleElement: StubStyle,
      HTMLInputElement: class {},
      setTimeout, clearTimeout, TextEncoder,
      requestAnimationFrame: (fn: () => void) => { fn(); return 1 },
      document: {
        documentElement: root,
        get body() { return bodyReady ? body : null },
        get head() { return headReady ? head : null },
        hidden: false,
        hasFocus: () => true,
        getElementById: (id: string) => styles.get(id) ?? null,
        querySelector: (sel: string) => sel === 'style#cc-haha-skin-style' ? (styles.get('cc-haha-skin-style') ?? null) : null,
        querySelectorAll: () => [],
        addEventListener(type: string, fn: () => void) { if (type === 'DOMContentLoaded') onDomReady = fn },
        removeEventListener() {},
        createElement: (tag: string) => {
          if (tag === 'style') return new StubStyle()
          const node = new StubNode(tag)
          const origSetAttr = node.setAttribute.bind(node)
          node.setAttribute = (k: string, v: string) => {
            origSetAttr(k, v)
            if (k === 'class' && v.startsWith('toast')) {
              queueMicrotask(() => toasts.push({ text: node.textContent, isErr: v.includes('err') }))
            }
          }
          return node
        },
      },
      location: { href: opts.href ?? 'https://main.invalid/' },
      navigator: { language: opts.lang === 'zh' ? 'zh-CN' : 'en-US' },
      getComputedStyle: () => ({
        colorScheme: styles.get('cc-haha-custom-theme')?.media === 'screen' ? 'dark' : 'light',
        getPropertyValue: () => '',
      }),
      MutationObserver: class {
        callback: (records: RecordStub[]) => void
        constructor(callback: (records: RecordStub[]) => void) { this.callback = callback }
        observe(node: unknown, options: MutationObserverInit) { watches.add({ node, options, callback: this.callback }) }
        disconnect() { for (const w of watches) if (w.callback === this.callback) watches.delete(w) }
      },
      __ccHahaSkinSend: (raw: string) => sent.push(JSON.parse(raw)),
      URL: {
        createObjectURL: () => `blob:pic-${++blobSeq}`,
        revokeObjectURL: () => {},
      },
      Blob, atob,
      ...(opts.withImage === false ? {} : { Image: FakeImage }),
    }
    runInNewContext(rendererSource(null), ctx)
    const api = ctx.__ccHahaSkin as {
      receive: (m: unknown) => void
      verifyRender: (expected: { id: string | null; expectCss?: boolean; pictureSha256?: string | null; timeoutMs?: number }) => Promise<{
        ok: boolean
        renderedId: string | null
        styleMounted: boolean
        styleBytes: number
        rootMatched: boolean
        pictureOk: boolean
        reason: string | null
      }>
    }
    return {
      api, root, head, styles, images, toasts, sent, deliver,
      mountHead() { headReady = true; deliver(root, { type: 'childList', target: root, addedNodes: [head] }) },
      boot() { bodyReady = true; onDomReady?.() },
    }
  }

  it('verifies active theme render (root data-skin-theme, mounted CSS, and decoded picture)', async () => {
    const h = makeRendererHarness({ withImage: true, imageMode: 'ok' })
    const picSha = 'a'.repeat(64)
    h.api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--cc-bg:#faf8f5;}', picture: { sha256: picSha, mimeType: 'image/webp' } })
    assert.equal(h.root.dataset.skinTheme, 'official-dawn')
    assert.equal(h.root.getAttribute('data-skin-theme'), 'official-dawn')

    // Deliver picture asynchronously while verifyRender waits for decode.
    const verifyPromise = h.api.verifyRender({ id: 'official-dawn', expectCss: true, pictureSha256: picSha, timeoutMs: 1000 })
    setTimeout(() => {
      h.api.receive({ t: 'picture', sha256: picSha, mimeType: 'image/webp', data: Buffer.from(WEBP).toString('base64') })
    }, 15)
    const res = await verifyPromise
    assert.equal(res.ok, true)
    assert.equal(res.renderedId, 'official-dawn')
    assert.equal(res.styleMounted, true)
    assert.ok(res.styleBytes > 10)
    assert.equal(res.rootMatched, true)
    assert.equal(res.pictureOk, true)
    assert.equal(res.reason, null)
  })

  it('opts out of cc-haha v0.9.3 auxiliary windows (usage widget, Theme DIY popup, data: P2P host) and suppresses built-in DIY style non-destructively', async () => {
    assert.equal(isAuxiliaryTargetUrl('file:///app/dist/index.html'), false)
    assert.equal(isAuxiliaryTargetUrl('file:///app/dist/index.html?usageWidgetWindow=1'), true)
    assert.equal(isAuxiliaryTargetUrl('file:///app/dist/index.html?themeDiyWindow=1'), true)
    assert.equal(isAuxiliaryTargetUrl('file:///app/dist/index.html?petWindow=1'), true)
    assert.equal(isAuxiliaryTargetUrl('data:text/html;charset=utf-8,%3Cscript%3E'), true)

    for (const opts of [
      { href: 'file:///app/dist/index.html?usageWidgetWindow=1' },
      { href: 'file:///app/dist/index.html?themeDiyWindow=1' },
      { href: 'data:text/html;charset=utf-8,hello' },
      { href: 'file:///app/index.html#/pet' },
      { windowKind: 'usage-widget' },
    ]) {
      const aux = makeRendererHarness(opts)
      aux.api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--cc-bg:#faf8f5;}', picture: null })
      assert.equal(aux.root.hasAttribute('data-skin'), false)
      const res = await aux.api.verifyRender({ id: 'official-dawn', expectCss: true, pictureSha256: null, timeoutMs: 200 })
      assert.equal(res.ok, true)
      assert.equal((res as { skipped?: string }).skipped, 'pet-window')
    }

    // Main window with cc-haha v0.9.3 built-in <style id="cc-haha-custom-theme"> pauses it while skinned and restores on original.
    const main = makeRendererHarness({ builtinCustomStyleCss: 'html[data-theme="dark"][data-custom-theme]{--radius-control:2px;}' })
    const builtin = main.styles.get('cc-haha-custom-theme')!
    assert.equal(builtin.disabled, false)
    assert.equal(builtin.media, '')
    main.api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--cc-bg:#faf8f5;}', picture: null })
    assert.equal(builtin.disabled, true)
    assert.equal(builtin.media, 'not all')
    main.api.receive({ t: 'theme', id: null, css: '', picture: null })
    assert.equal(builtin.disabled, false)
    assert.equal(builtin.media, '')
  })

  it('skins a main window installed in a pet directory while recognizing query/hash pet routes', () => {
    for (const url of ['file:///pet/app/index.html', 'file:///app/desk&petWindow=1/index.html', 'file:///app/index.html?name=pet']) {
      assert.equal(isAuxiliaryTargetUrl(url), false)
      const main = makeRendererHarness({ href: url })
      main.api.receive({ t: 'theme', id: 'official-dawn', css: 'html{}' })
      assert.equal(main.root.dataset.skinTheme, 'official-dawn')
    }
    for (const route of ['?pet', '#/pet', '#pet', '?petWindow=1']) {
      assert.equal(isAuxiliaryTargetUrl('file:///app/index.html' + route), true)
    }
  })

  it('observes a late head and suppresses in-place DIY style changes until the user selects Original', () => {
    const main = makeRendererHarness({ coldStart: true })
    main.root.dataset.theme = 'custom'
    main.api.receive({ t: 'theme', id: 'official-dawn', css: 'html{}' })
    main.mountHead()
    main.boot()
    const sheet = new StubStyle()
    sheet.id = 'cc-haha-custom-theme'
    sheet.media = 'screen'
    main.styles.set(sheet.id, sheet)
    main.deliver(main.head, { type: 'childList', target: main.head, addedNodes: [sheet] })
    assert.equal(sheet.media, 'not all')
    assert.equal(sheet.disabled, true)
    assert.equal(main.root.getAttribute('data-skin-ground'), 'dark', 'a late sheet supplies the custom ground')
    for (const record of [
      { type: 'attributes', target: sheet, attributeName: 'media' },
      { type: 'attributes', target: sheet, attributeName: 'disabled' },
      { type: 'childList', target: sheet },
      { type: 'characterData', target: { parentElement: sheet } },
    ] as const) {
      sheet.media = 'screen'
      sheet.disabled = false
      main.deliver(main.head, record)
      assert.equal(sheet.media, 'not all', record.type)
      assert.equal(sheet.disabled, true, record.type)
    }
    main.api.receive({ t: 'theme', id: 'official-dawn', css: 'html{}' })
    assert.equal(main.root.getAttribute('data-skin-ground'), 'dark', 'measure the native custom palette before suppression')
    main.api.receive({ t: 'theme', id: null, css: '' })
    assert.equal(sheet.media, 'screen', 'restore the native media condition')
    assert.equal(sheet.disabled, false)
    main.deliver(main.head, { type: 'attributes', target: sheet, attributeName: 'media' })
    assert.equal(sheet.media, 'screen')
  })

  it('detects missing/detached style element and mismatched root attribute', async () => {
    const h = makeRendererHarness({ withImage: false })
    h.api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--cc-bg:#111;}', picture: null })

    // 1. Detached style element
    const style = h.styles.get('cc-haha-skin-style')!
    style.isConnected = false
    const detached = await h.api.verifyRender({ id: 'official-dawn', expectCss: true })
    assert.equal(detached.ok, false)
    assert.equal(detached.styleMounted, false)
    assert.equal(detached.reason, 'style-missing')

    // 2. Removed style element
    h.styles.delete('cc-haha-skin-style')
    const missing = await h.api.verifyRender({ id: 'official-dawn', expectCss: true })
    assert.equal(missing.ok, false)
    assert.equal(missing.styleMounted, false)
    assert.equal(missing.reason, 'style-missing')

    // 3. Re-mount style, tamper root dataset.skinTheme
    style.isConnected = true
    h.styles.set('cc-haha-skin-style', style)
    h.root.dataset.skinTheme = 'wrong-theme'
    const badRoot = await h.api.verifyRender({ id: 'official-dawn', expectCss: true })
    assert.equal(badRoot.ok, false)
    assert.equal(badRoot.rootMatched, false)
    assert.equal(badRoot.reason, 'root-attr-mismatch')
  })

  it('detects picture failure on missing reply, Image.onerror, zero naturalWidth, and timeout', async () => {
    // 1. Missing picture reply
    const hMissing = makeRendererHarness({ withImage: true, imageMode: 'ok' })
    const sha1 = '1'.repeat(64)
    hMissing.api.receive({ t: 'theme', id: 'hs-pic-miss', css: ':root{--x:1}', picture: { sha256: sha1, mimeType: 'image/webp' } })
    const p1 = hMissing.api.verifyRender({ id: 'hs-pic-miss', pictureSha256: sha1, timeoutMs: 800 })
    setTimeout(() => hMissing.api.receive({ t: 'picture', sha256: sha1, missing: true }), 10)
    const r1 = await p1
    assert.equal(r1.ok, false)
    assert.equal(r1.pictureOk, false)
    assert.equal(r1.reason, 'picture-load-failed')

    // 2. Image.onerror
    const hErr = makeRendererHarness({ withImage: true, imageMode: 'error' })
    const sha2 = '2'.repeat(64)
    hErr.api.receive({ t: 'theme', id: 'hs-pic-err', css: ':root{--x:1}', picture: { sha256: sha2, mimeType: 'image/webp' } })
    hErr.api.receive({ t: 'picture', sha256: sha2, mimeType: 'image/webp', data: 'AA==' })
    const r2 = await hErr.api.verifyRender({ id: 'hs-pic-err', pictureSha256: sha2, timeoutMs: 800 })
    assert.equal(r2.ok, false)
    assert.equal(r2.pictureOk, false)
    assert.equal(r2.reason, 'picture-load-failed')

    // 3. Zero naturalWidth
    const hZero = makeRendererHarness({ withImage: true, imageMode: 'zero-dim' })
    const sha3 = '3'.repeat(64)
    hZero.api.receive({ t: 'theme', id: 'hs-pic-zero', css: ':root{--x:1}', picture: { sha256: sha3, mimeType: 'image/webp' } })
    hZero.api.receive({ t: 'picture', sha256: sha3, mimeType: 'image/webp', data: 'AA==' })
    const r3 = await hZero.api.verifyRender({ id: 'hs-pic-zero', pictureSha256: sha3, timeoutMs: 800 })
    assert.equal(r3.ok, false)
    assert.equal(r3.pictureOk, false)
    assert.equal(r3.reason, 'picture-load-failed')

    // 4. Timeout waiting for picture
    const hSlow = makeRendererHarness({ withImage: true, imageMode: 'manual' })
    const sha4 = '4'.repeat(64)
    hSlow.api.receive({ t: 'theme', id: 'hs-pic-slow', css: ':root{--x:1}', picture: { sha256: sha4, mimeType: 'image/webp' } })
    const r4 = await hSlow.api.verifyRender({ id: 'hs-pic-slow', pictureSha256: sha4, timeoutMs: 60 })
    assert.equal(r4.ok, false)
    assert.equal(r4.pictureOk, false)
    assert.equal(r4.reason, 'picture-load-failed')
  })

  it('verifies restore to original (id: null) and catches stale style/root attributes', async () => {
    const h = makeRendererHarness({ withImage: false })
    h.api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--cc-bg:#111;}', picture: null })
    assert.equal(h.root.dataset.skinTheme, 'official-dawn')

    // Restore original
    h.api.receive({ t: 'theme', id: null, css: '', picture: null })
    assert.equal(h.root.dataset.skinTheme, undefined)
    assert.equal(h.root.getAttribute('data-skin-theme'), null)
    const clean = await h.api.verifyRender({ id: null })
    assert.deepEqual({ ...clean }, {
      ok: true,
      renderedId: null,
      styleMounted: false,
      styleBytes: 0,
      rootMatched: true,
      pictureOk: true,
      reason: null,
    })

    // Leftover style content must fail original verification
    const style = h.styles.get('cc-haha-skin-style')!
    style.textContent = ':root{--stale:1}'
    const staleStyle = await h.api.verifyRender({ id: null })
    assert.equal(staleStyle.ok, false)
    assert.equal(staleStyle.reason, 'style-not-cleared')

    // Leftover data-skin-theme must fail original verification
    style.textContent = ''
    h.root.dataset.skinTheme = 'official-dawn'
    const staleRoot = await h.api.verifyRender({ id: null })
    assert.equal(staleRoot.ok, false)
    assert.equal(staleRoot.reason, 'root-attr-not-cleared')
  })

  it('shows bilingual render-verified and rollback toasts for protocol-install results', async () => {
    const zh = makeRendererHarness({ lang: 'zh', withImage: false })
    zh.api.receive({ t: 'result', op: 'protocol-install', ok: true, name: '星海', replaced: false, verified: true })
    zh.api.receive({ t: 'result', op: 'protocol-install', ok: true, name: '晨山', replaced: true, verified: true })
    zh.api.receive({ t: 'result', op: 'protocol-install', ok: false, code: 'render-verify-failed', rollback: 'verified' })
    zh.api.receive({ t: 'result', op: 'protocol-install', ok: false, code: 'rollback-unconfirmed', rollback: 'unconfirmed' })
    await new Promise(r => setTimeout(r, 10))
    assert.equal(zh.toasts[0]?.text, '已安装、启用并核验渲染「星海」')
    assert.equal(zh.toasts[1]?.text, '已启用并核验渲染「晨山」')
    assert.match(zh.toasts[2]?.text ?? '', /已自动回滚并核验恢复/)
    assert.equal(zh.toasts[2]?.isErr, true)
    assert.match(zh.toasts[3]?.text ?? '', /自动回滚未能确认恢复状态/)
    assert.equal(zh.toasts[3]?.isErr, true)

    const en = makeRendererHarness({ lang: 'en', withImage: false })
    en.api.receive({ t: 'result', op: 'protocol-install', ok: true, name: 'Starlight', replaced: false, verified: true })
    en.api.receive({ t: 'result', op: 'protocol-install', ok: false, code: 'render-verify-failed', rollback: 'verified' })
    en.api.receive({ t: 'result', op: 'protocol-install', ok: false, code: 'rollback-unconfirmed', rollback: 'unconfirmed' })
    await new Promise(r => setTimeout(r, 10))
    assert.equal(en.toasts[0]?.text, 'Installed, applied and render-verified “Starlight”')
    assert.match(en.toasts[1]?.text ?? '', /rolled back and verified/)
    assert.match(en.toasts[2]?.text ?? '', /automatic rollback could not be confirmed/)
  })

  it('returns skipped: pet-window on pet windows, checks data-skin/data-skin-look/--skin-wall, and prefers ownStyle over DOM spoofing', async () => {
    // 1. Pet window returns { ok: true, skipped: 'pet-window' } immediately.
    const petRoot = new StubNode('html')
    petRoot.dataset.windowKind = 'pet'
    const petWin: Record<string, unknown> = { innerWidth: 400, innerHeight: 400, addEventListener() {}, removeEventListener() {} }
    petWin.top = petWin
    const petCtx: Record<string, unknown> = {
      window: petWin,
      HTMLStyleElement: StubStyle,
      setTimeout, clearTimeout, TextEncoder,
      document: {
        documentElement: petRoot, body: new StubNode('body'), head: { appendChild: (n: unknown) => n },
        getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, createElement: (t: string) => t === 'style' ? new StubStyle() : new StubNode(t),
      },
      location: { href: 'https://main.invalid/#pet' },
      navigator: { language: 'en-US' },
      MutationObserver: class { observe() {} disconnect() {} },
      __ccHahaSkinSend: () => {},
      URL: { createObjectURL: () => 'blob:pet', revokeObjectURL: () => {} },
      Blob, atob,
    }
    runInNewContext(rendererSource(null), petCtx)
    const petApi = petCtx.__ccHahaSkin as { verifyRender: (e: unknown) => Promise<Record<string, unknown>> }
    const petRes = await petApi.verifyRender({ id: 'official-dawn', expectCss: true })
    assert.equal(petRes.ok, true)
    assert.equal(petRes.skipped, 'pet-window')

    // 2. Stricter verifyRender: data-skin, data-skin-look, --skin-wall, and ownStyle preference.
    const h = makeRendererHarness({ withImage: true, imageMode: 'ok' })
    const picSha = 'c'.repeat(64)
    h.api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--cc-bg:#111;}', picture: { sha256: picSha, mimeType: 'image/webp' } })
    h.api.receive({ t: 'picture', sha256: picSha, mimeType: 'image/webp', data: Buffer.from(WEBP).toString('base64') })
    const okBefore = await h.api.verifyRender({ id: 'official-dawn', expectCss: true, pictureSha256: picSha, timeoutMs: 500 })
    assert.equal(okBefore.ok, true)

    // Spoofing document.getElementById(STYLE_ID) with an empty impostor <style> must NOT fool verifyRender when ownStyle is mounted.
    const impostorStyle = new StubStyle()
    impostorStyle.id = 'cc-haha-skin-style'
    impostorStyle.textContent = ''
    const realStyle = h.styles.get('cc-haha-skin-style')!
    h.styles.set('cc-haha-skin-style', impostorStyle)
    const stillOk = await h.api.verifyRender({ id: 'official-dawn', expectCss: true, pictureSha256: picSha, timeoutMs: 500 })
    assert.equal(stillOk.ok, true, 'ownStyle must take precedence over impostor getElementById')
    h.styles.set('cc-haha-skin-style', realStyle)

    // Missing data-skin attribute must fail root-attr-mismatch.
    h.root.removeAttribute('data-skin')
    const missingDataSkin = await h.api.verifyRender({ id: 'official-dawn', expectCss: true, pictureSha256: picSha, timeoutMs: 500 })
    assert.equal(missingDataSkin.ok, false)
    assert.equal(missingDataSkin.reason, 'root-attr-mismatch')
    h.root.setAttribute('data-skin', '')

    // Missing data-skin-look or --skin-wall when picture is expected must fail picture-load-failed.
    h.root.removeAttribute('data-skin-look')
    const missingLook = await h.api.verifyRender({ id: 'official-dawn', expectCss: true, pictureSha256: picSha, timeoutMs: 500 })
    assert.equal(missingLook.ok, false)
    assert.equal(missingLook.reason, 'picture-load-failed')
    h.root.setAttribute('data-skin-look', '')

    ;(h.root.style as { removeProperty: (k: string) => void }).removeProperty('--skin-wall')
    const missingWall = await h.api.verifyRender({ id: 'official-dawn', expectCss: true, pictureSha256: picSha, timeoutMs: 500 })
    assert.equal(missingWall.ok, false)
    assert.equal(missingWall.reason, 'picture-load-failed')

    // Restore original: leftover data-skin or --skin-wall must fail root-attr-not-cleared.
    h.api.receive({ t: 'theme', id: null, css: '', picture: null })
    h.root.setAttribute('data-skin', '')
    const staleSkin = await h.api.verifyRender({ id: null })
    assert.equal(staleSkin.ok, false)
    assert.equal(staleSkin.reason, 'root-attr-not-cleared')
    h.root.removeAttribute('data-skin')
    ;(h.root.style as { setProperty: (k: string, v: string) => void }).setProperty('--skin-wall', 'url("blob:stale")')
    const staleWall = await h.api.verifyRender({ id: null })
    assert.equal(staleWall.ok, false)
    assert.equal(staleWall.reason, 'root-attr-not-cleared')
  })

  it('evicts failed decodePicture entries (no permanent poison), times out stalled decodes, guards toast after teardown, evicts on panel close, and handles prototype error codes', async () => {
    // 1. Transient decode failure must NOT permanently poison pictureDecodeCache.
    let mode: 'error' | 'ok' | 'hang' = 'error'
    let decodeCount = 0
    const timers: Array<() => void> = []
    let htmlObserverCb: (() => void) | null = null
    const revoked: string[] = []
    const toasts: string[] = []
    let blobSeq = 0
    let createdBtn: StubNode | null = null
    const root = new StubNode('html')
    root.dataset.theme = 'white'
    ;(root as unknown as { lang: string }).lang = 'en'
    const body = new StubNode('body')
    const styles = new Map<string, StubStyle>()
    const winObj: Record<string, unknown> = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} }
    winObj.top = winObj

    class ToggleImage {
      src = ''
      naturalWidth = 0
      naturalHeight = 0
      complete = false
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      constructor() {
        decodeCount++
        const cur = mode
        if (cur === 'ok') {
          queueMicrotask(() => { this.naturalWidth = 800; this.naturalHeight = 600; this.complete = true; this.onload?.() })
        } else if (cur === 'error') {
          queueMicrotask(() => { this.onerror?.() })
        }
        // 'hang': never fires onload/onerror -> relies on internal decode timeout
      }
    }

    const mkEl = (tag: string): StubNode => {
      const n = new StubNode(tag)
      const origSet = n.setAttribute.bind(n)
      n.setAttribute = (k: string, v: string) => {
        origSet(k, v)
        if (k === 'class' && v.startsWith('toast')) queueMicrotask(() => toasts.push(n.textContent))
      }
      ;(n as unknown as { listeners: Record<string, Array<() => void>> }).listeners = {}
      n.addEventListener = ((type: string, fn: () => void) => {
        const l = (n as unknown as { listeners: Record<string, Array<() => void>> }).listeners
        ;(l[type] ||= []).push(fn)
      }) as never
      ;(n as unknown as { classList: { add: () => void; remove: () => void; contains: () => boolean } }).classList = { add() {}, remove() {}, contains: () => false }
      ;(n as unknown as { toggleAttribute: (k: string, f?: boolean) => void }).toggleAttribute = (k: string, f?: boolean) => { if (f === false) n.removeAttribute(k); else n.setAttribute(k, '') }
      ;(n as unknown as { replaceWith: () => void }).replaceWith = () => {}
      ;(n as unknown as { getBoundingClientRect: () => Record<string, number> }).getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 })
      const walkImgs = (node: StubNode, acc: StubNode[]) => {
        for (const ch of node.children) {
          if (ch.tagName === 'IMG' && ch.dataset.sha) acc.push(ch)
          walkImgs(ch, acc)
        }
      }
      n.querySelectorAll = ((sel: string) => {
        if (sel === 'img[data-sha]') {
          const out: StubNode[] = []
          walkImgs(n, out)
          return out
        }
        return []
      }) as never
      if (tag === 'button' && !createdBtn) createdBtn = n
      return n
    }

    const ctx: Record<string, unknown> = {
      window: winObj,
      HTMLStyleElement: StubStyle,
      HTMLInputElement: class {},
      Image: ToggleImage,
      TextEncoder,
      setTimeout: (fn: () => void, ms?: number) => {
        if (ms && ms >= 3000) {
          timers.push(fn)
          return timers.length
        }
        return setTimeout(fn, ms)
      },
      clearTimeout,
      requestAnimationFrame: (fn: () => void) => { fn(); return 1 },
      document: {
        documentElement: root, body,
        head: { appendChild: (s: StubStyle) => { if (s.id) styles.set(s.id, s); return s } },
        hidden: false, hasFocus: () => true,
        getElementById: (id: string) => styles.get(id) ?? null,
        querySelector: (sel: string) => sel === 'style#cc-haha-skin-style' ? (styles.get('cc-haha-skin-style') ?? null) : null,
        querySelectorAll: () => [],
        addEventListener() {}, removeEventListener() {},
        createElement: (tag: string) => tag === 'style' ? new StubStyle() : mkEl(tag),
      },
      location: { href: 'https://main.invalid/' },
      navigator: { language: 'en-US' },
      MutationObserver: class {
        cb: () => void
        constructor(cb: () => void) { this.cb = cb }
        observe(target: unknown) { if (target === root) htmlObserverCb = this.cb }
        disconnect() {}
      },
      __ccHahaSkinSend: () => {},
      URL: {
        createObjectURL: () => `blob:hard-${++blobSeq}`,
        revokeObjectURL: (u: string) => revoked.push(u),
      },
      Blob, atob,
    }
    runInNewContext(rendererSource(null), ctx)
    const api = ctx.__ccHahaSkin as {
      receive: (m: unknown) => void
      verifyRender: (e: unknown) => Promise<{ ok: boolean; pictureOk: boolean; reason: string | null }>
    }

    // Attempt 1 fails transiently.
    const shaA = 'a'.repeat(64)
    api.receive({ t: 'theme', id: 'hs-retry', css: ':root{--x:1}', picture: { sha256: shaA, mimeType: 'image/webp' } })
    api.receive({ t: 'picture', sha256: shaA, mimeType: 'image/webp', data: Buffer.from(WEBP).toString('base64') })
    const rFail = await api.verifyRender({ id: 'hs-retry', pictureSha256: shaA, timeoutMs: 200 })
    assert.equal(rFail.ok, false)
    assert.equal(decodeCount, 1)

    // Switch away to original, then retry same shaA with Image now succeeding -> MUST decode again and pass!
    api.receive({ t: 'theme', id: null, css: '', picture: null })
    mode = 'ok'
    api.receive({ t: 'theme', id: 'hs-retry', css: ':root{--x:1}', picture: { sha256: shaA, mimeType: 'image/webp' } })
    const rRecover = await api.verifyRender({ id: 'hs-retry', pictureSha256: shaA, timeoutMs: 500 })
    assert.equal(rRecover.ok, true, 'failed decodePicture must be evicted so retries recover')
    assert.equal(decodeCount, 2)

    // 2. Stalled decode hits internal 8000ms timeout and resolves failed without leaking.
    mode = 'hang'
    const shaHang = 'b'.repeat(64)
    api.receive({ t: 'theme', id: 'hs-hang', css: ':root{--x:1}', picture: { sha256: shaHang, mimeType: 'image/webp' } })
    api.receive({ t: 'picture', sha256: shaHang, mimeType: 'image/webp', data: Buffer.from(WEBP).toString('base64') })
    await new Promise(r => setTimeout(r, 15))
    const hangVerify = api.verifyRender({ id: 'hs-hang', pictureSha256: shaHang, timeoutMs: 500 })
    // Fire the captured 8000ms decode timeout callback immediately.
    const pendingDecodeTimers = timers.splice(0)
    assert.ok(pendingDecodeTimers.length >= 1, 'decodePicture must arm an internal timeout')
    for (const fn of pendingDecodeTimers) fn()
    const rHang = await hangVerify
    assert.equal(rHang.ok, false)
    assert.equal(rHang.reason, 'picture-load-failed')

    // 3. Prototype property error codes in w() never crash with raw.replace is not a function.
    for (const protoCode of ['toString', 'constructor', '__proto__', 'valueOf']) {
      assert.doesNotThrow(() => api.receive({ t: 'result', op: 'import', ok: false, code: protoCode }))
    }
    await new Promise(r => setTimeout(r, 10))
    assert.ok(toasts.length >= 4)
    assert.ok(toasts.every(t => t === 'The pack could not be read.'), 'prototype error codes must fall back to unreadable message')

    // 4. togglePanel(false) immediately evicts unpinned gallery thumbnail Blob URLs (> 24).
    const btnListeners = (createdBtn as unknown as { listeners: Record<string, Array<() => void>> }).listeners
    btnListeners.click[0]() // open panel
    const galleryShas = Array.from({ length: 28 }, (_, i) => (i + 1).toString(16).padStart(64, '0'))
    api.receive({
      t: 'library',
      current: null,
      themes: galleryShas.map((sha, i) => ({
        id: `official-g-${i}`, name: `G${i}`, source: 'official', author: 'o', license: 'CC0',
        hasPicture: true, pictureSha: sha, defaultVariant: 'light',
        swatches: { light: ['#fff', '#eee', '#c64', '#222'], dark: ['#111', '#222', '#c64', '#eee'] },
      })),
    })
    for (const sha of galleryShas) api.receive({ t: 'picture', sha256: sha, mimeType: 'image/png', data: 'AA==' })
    const revokedBeforeClose = revoked.length
    btnListeners.click[0]() // togglePanel(false) -> closes panel and calls evictPictures()
    assert.ok(revoked.length >= revokedBeforeClose + 4, 'closing panel must immediately evict excess gallery Blob URLs')

    // 5. Toast timer firing after teardown() sets ui = null must NOT throw TypeError.
    api.receive({ t: 'result', op: 'import', ok: false, code: 'not-a-zip' })
    const toastTimers = timers.splice(0)
    assert.ok(toastTimers.length >= 1)
    root.dataset.windowKind = 'pet'
    htmlObserverCb!() // triggers teardown() -> ui = null
    for (const fn of toastTimers) {
      assert.doesNotThrow(() => fn(), 'toast timer callback must guard ui !== null after teardown')
    }
  })
})

/* ── 2. Protocol install & local import live render verification ──── */

describe('Manager live render verification and verified rollback', () => {
  it('keeps a main page on subframe navigation and drops a blank target once its main frame becomes auxiliary', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-rv-navigation-'))
    const library = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    const host = fakeVerifyHost(() => ({}))
    const opened: string[] = []
    const mgr = new Manager({ app: 'fixture', library, log: () => {}, openFolder: () => {}, openUrl: url => opened.push(url), spawnImpl: (() => host.child) as never })
    const running = mgr.run()
    try {
      const pages = () => existsSync(liveStatusPath(dataDir)) ? (JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8')) as LiveStatus).pages : null
      await waitUntil(() => pages() === 1 ? true : undefined)
      const url = 'file:///app/index.html?themeDiyWindow=1'
      host.navigate({ id: 'frame-main', url: 'file:///pet/app/index.html' })
      host.navigate({ id: 'frame-child', parentId: 'frame-main', url })
      host.sendFromPage({ t: 'open', what: 'mcp-help', url: 'https://invalid.test/' })
      host.sendFromPage({ t: 'open', what: 'mcp-studio', id: 'official-dawn' })
      host.sendFromPage({ t: 'open', what: 'mcp-help' })
      host.sendFromPage({ t: 'open', what: 'mcp-studio' })
      await waitUntil(() => opened.length >= 2 ? true : undefined)
      assert.deepEqual(opened, [ORIGIN + '/help/#mcp', ORIGIN + '/studio/?ai=mcp'])
      assert.deepEqual(mgr.connection.sessions, ['S1'])
      host.navigate({ id: 'frame-main', url })
      await waitUntil(() => pages() === 0 ? true : undefined)
      assert.deepEqual(mgr.connection.sessions, [])
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('drops a blank target that already navigated to the usage widget before Page.enable', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-rv-frame-tree-'))
    const library = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    const host = fakeVerifyHost(() => ({}), 'file:///app/index.html?usageWidgetWindow=1')
    const mgr = new Manager({ app: 'fixture', library, log: () => {}, openFolder: () => {}, spawnImpl: (() => host.child) as never })
    const running = mgr.run()
    try {
      await waitUntil(() => existsSync(liveStatusPath(dataDir)) ? true : undefined)
      const status = JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8')) as LiveStatus
      assert.equal(status.running, true)
      assert.equal(status.pages, 0)
      assert.deepEqual(mgr.connection.sessions, [])
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('protocol install happy path passes render verification and replies with verified: true', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-rv-ok-'))
    const zip = await makePack({ name: '流光验证' }, 'hs-rv-ok')
    const sum = sha256(zip)
    const fetchImpl = fakeFetch({
      [`${ORIGIN}/api/themes/t-rv-ok`]: () => Response.json({
        versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-rv-ok/versions/1.2.0/pack' }],
      }),
      [`${ORIGIN}/api/themes/t-rv-ok/versions/1.2.0/pack`]: () => new Response(Buffer.from(zip), { status: 200 }),
    })
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    const host = fakeVerifyHost(expected => ({
      result: {
        type: 'object',
        value: {
          ok: true,
          renderedId: expected.id,
          styleMounted: Boolean(expected.id),
          styleBytes: expected.id ? 2048 : 0,
          rootMatched: true,
          pictureOk: true,
          reason: null,
        },
      },
    }))
    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => host.child) as never,
      verifyRenderTimeoutMs: 500,
      protocol: { origin: ORIGIN, allowedOrigins: [ORIGIN], fetchImpl },
    })
    const running = mgr.run()
    try {
      await new Promise(r => setTimeout(r, 80))
      host.sendFromPage({ t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      enqueueInstallRequest(dataDir, { id: 't-rv-ok', version: '1.2.0' })
      await mgr.processInbox()
      const prompt = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string } }
      assert.ok(prompt)

      host.sendFromPage({ t: 'install-confirm', requestId: prompt.prompt.requestId })
      const resMsg = await waitUntil(() =>
        host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install' && m.requestId === prompt.prompt.requestId),
      )
      assert.deepEqual(resMsg, {
        t: 'result',
        op: 'protocol-install',
        requestId: prompt.prompt.requestId,
        ok: true,
        name: '流光验证',
        replaced: false,
        verified: true,
      })
      assert.equal(mgr.currentId, 'hs-rv-ok')
      assert.equal(host.verifyCalls.length, 1)
      assert.equal(host.verifyCalls[0].id, 'hs-rv-ok')
      assert.equal(host.verifyCalls[0].expectCss, true)
      assert.equal(host.verifyCalls[0].pictureSha256, sha256(WEBP))
      assert.ok(existsSync(join(lib.themesDir, 'hs-rv-ok.zip')))
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('protocol install render failure rolls back automatically and verifies previous theme render', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-rv-rb-ok-'))
    const zip = await makePack({ name: '渲染失败回滚' }, 'hs-rv-fail')
    const sum = sha256(zip)
    const fetchImpl = fakeFetch({
      [`${ORIGIN}/api/themes/t-rv-fail`]: () => Response.json({
        versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-rv-fail/versions/1.2.0/pack' }],
      }),
      [`${ORIGIN}/api/themes/t-rv-fail/versions/1.2.0/pack`]: () => new Response(Buffer.from(zip), { status: 200 }),
    })
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    const dawn = (await lib.get('official-dawn'))!
    const host = fakeVerifyHost(expected => {
      if (expected.id === 'hs-rv-fail') {
        return {
          result: {
            type: 'object',
            value: {
              ok: false,
              renderedId: 'hs-rv-fail',
              styleMounted: true,
              styleBytes: 512,
              rootMatched: true,
              pictureOk: false,
              reason: 'picture-load-failed',
            },
          },
        }
      }
      return {
        result: {
          type: 'object',
          value: {
            ok: true,
            renderedId: expected.id,
            styleMounted: true,
            styleBytes: 1024,
            rootMatched: true,
            pictureOk: true,
            reason: null,
          },
        },
      }
    })
    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => host.child) as never,
      verifyRenderTimeoutMs: 500,
      protocol: { origin: ORIGIN, allowedOrigins: [ORIGIN], fetchImpl },
    })
    const running = mgr.run()
    try {
      await new Promise(r => setTimeout(r, 80))
      host.sendFromPage({ t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      enqueueInstallRequest(dataDir, { id: 't-rv-fail', version: '1.2.0' })
      await mgr.processInbox()
      const prompt = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string } }
      assert.ok(prompt)

      host.sendFromPage({ t: 'install-confirm', requestId: prompt.prompt.requestId })
      const errMsg = await waitUntil(() =>
        host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install' && m.requestId === prompt.prompt.requestId),
      )
      assert.deepEqual(errMsg, {
        t: 'result',
        op: 'protocol-install',
        requestId: prompt.prompt.requestId,
        ok: false,
        code: 'render-verify-failed',
        rollback: 'verified',
      })
      assert.equal(mgr.currentId, 'official-dawn')
      assert.equal(existsSync(join(lib.themesDir, 'hs-rv-fail.zip')), false, 'staged zip rolled back cleanly')
      assert.equal(await lib.get('hs-rv-fail'), null)
      assert.equal(host.verifyCalls.length, 2, 'must verify target first, then verify rollback')
      assert.equal(host.verifyCalls[0].id, 'hs-rv-fail')
      assert.equal(host.verifyCalls[1].id, 'official-dawn')
      assert.equal(host.verifyCalls[1].pictureSha256, dawn.picture!.sha256)
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('protocol install reports rollback-unconfirmed honestly when rollback verification also fails', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-rv-rb-bad-'))
    const zip = await makePack({ name: '双失败主题' }, 'hs-rv-both-fail')
    const sum = sha256(zip)
    const fetchImpl = fakeFetch({
      [`${ORIGIN}/api/themes/t-rv-both`]: () => Response.json({
        versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-rv-both/versions/1.2.0/pack' }],
      }),
      [`${ORIGIN}/api/themes/t-rv-both/versions/1.2.0/pack`]: () => new Response(Buffer.from(zip), { status: 200 }),
    })
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    const host = fakeVerifyHost((_expected, callIndex) => {
      if (callIndex === 0) {
        return {
          result: {
            type: 'object',
            value: { ok: false, renderedId: 'hs-rv-both-fail', styleMounted: false, styleBytes: 0, rootMatched: false, pictureOk: false, reason: 'style-missing' },
          },
        }
      }
      // Second call (rollback verification) also fails with an eval exception.
      return { exceptionDetails: { text: 'Uncaught ReferenceError: renderer crashed' } }
    })
    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => host.child) as never,
      verifyRenderTimeoutMs: 500,
      protocol: { origin: ORIGIN, allowedOrigins: [ORIGIN], fetchImpl },
    })
    const running = mgr.run()
    try {
      await new Promise(r => setTimeout(r, 80))
      host.sendFromPage({ t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      enqueueInstallRequest(dataDir, { id: 't-rv-both', version: '1.2.0' })
      await mgr.processInbox()
      const prompt = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string } }
      assert.ok(prompt)

      host.sendFromPage({ t: 'install-confirm', requestId: prompt.prompt.requestId })
      const errMsg = await waitUntil(() =>
        host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install' && m.requestId === prompt.prompt.requestId),
      )
      assert.deepEqual(errMsg, {
        t: 'result',
        op: 'protocol-install',
        requestId: prompt.prompt.requestId,
        ok: false,
        code: 'rollback-unconfirmed',
        rollback: 'unconfirmed',
      })
      assert.equal(existsSync(join(lib.themesDir, 'hs-rv-both-fail.zip')), false)
      assert.equal(host.verifyCalls.length, 2)
      assert.equal(host.verifyCalls[0].id, 'hs-rv-both-fail')
      assert.equal(host.verifyCalls[1].id, 'official-dawn')
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('local ZIP import also enforces render verification and verified/unconfirmed rollback', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-rv-local-import-'))
    const zipGood = await makePack({ name: '本地通过' }, 'hs-local-ok')
    const zipBad = await makePack({ name: '本地失败' }, 'hs-local-fail')
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    let failRollback = false
    const host = fakeVerifyHost(expected => {
      if (expected.id === 'hs-local-fail') {
        return { result: { type: 'object', value: { ok: false, reason: 'style-missing' } } }
      }
      if (failRollback) {
        return { result: { type: 'object', value: { ok: false, reason: 'root-attr-mismatch' } } }
      }
      return { result: { type: 'object', value: { ok: true, renderedId: expected.id, styleMounted: true, styleBytes: 900, rootMatched: true, pictureOk: true, reason: null } } }
    })
    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => host.child) as never,
      verifyRenderTimeoutMs: 500,
    })
    const running = mgr.run()
    try {
      await new Promise(r => setTimeout(r, 80))
      host.sendFromPage({ t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      // 1. Happy local import
      host.sendFromPage({ t: 'import', data: Buffer.from(zipGood).toString('base64') })
      const okRes = await waitUntil(() => host.received.findLast(m => m.t === 'result' && m.op === 'import'))
      assert.deepEqual(okRes, { t: 'result', op: 'import', ok: true, name: '本地通过', replaced: false, verified: true })
      assert.equal(mgr.currentId, 'hs-local-ok')

      // 2. Failing local import -> verified rollback to hs-local-ok
      const countBeforeFail = host.received.filter(m => m.t === 'result' && m.op === 'import').length
      host.sendFromPage({ t: 'import', data: Buffer.from(zipBad).toString('base64') })
      const rbOk = await waitUntil(() => {
        const all = host.received.filter(m => m.t === 'result' && m.op === 'import')
        return all.length > countBeforeFail ? all.at(-1) : undefined
      })
      assert.deepEqual(rbOk, { t: 'result', op: 'import', ok: false, code: 'render-verify-failed', rollback: 'verified' })
      assert.equal(mgr.currentId, 'hs-local-ok')
      assert.equal(existsSync(join(lib.themesDir, 'hs-local-fail.zip')), false)

      // 3. Failing local import when rollback verify also fails -> rollback-unconfirmed
      failRollback = true
      const countBeforeUnconf = host.received.filter(m => m.t === 'result' && m.op === 'import').length
      host.sendFromPage({ t: 'import', data: Buffer.from(zipBad).toString('base64') })
      const rbBad = await waitUntil(() => {
        const all = host.received.filter(m => m.t === 'result' && m.op === 'import')
        return all.length > countBeforeUnconf ? all.at(-1) : undefined
      })
      assert.deepEqual(rbBad, { t: 'result', op: 'import', ok: false, code: 'rollback-unconfirmed', rollback: 'unconfirmed' })
      assert.equal(existsSync(join(lib.themesDir, 'hs-local-fail.zip')), false)
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})

/* ── 3. Live MCP Bridge contract & Manager queue execution ────────── */

describe('live-bridge contract and MCP command queue', () => {
  it('validates McpCommand strictly, bounds queue size, expires stale commands, and prunes old receipts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skin-bridge-unit-'))
    try {
      const now = 1_760_000_000_000
      assert.ok(parseMcpCommand({ v: 1, id: '0123456789abcdef', action: 'apply-theme', themeId: 'official-dawn', createdAt: now }, now))
      assert.ok(parseMcpCommand({ v: 1, id: '0123456789abcdef', action: 'apply-theme', themeId: null, createdAt: now }, now))
      assert.ok(parseMcpCommand({ v: 1, id: '0123456789abcdef', action: 'preview-theme', themeId: null, createdAt: now }, now))
      assert.ok(parseMcpCommand({ v: 1, id: '0123456789abcdef', action: 'set-tweaks', themeId: 'official-dawn', tweaks: { surface: -0.1, motion: false }, createdAt: now }, now))
      assert.ok(parseMcpCommand({ v: 1, id: '0123456789abcdef', action: 'set-schedule', schedule: { on: true, day: 'official-dawn', night: 'official-harbor' }, createdAt: now }, now))
      assert.ok(parseMcpCommand({ v: 1, id: '0123456789abcdef', action: 'install-pet', themeId: 'official-ink', createdAt: now }, now))

      for (const bad of [
        null, [], 'str',
        { v: 2, id: '0123456789abcdef', action: 'apply-theme', themeId: null, createdAt: now },
        { v: 1, id: 'not-hex', action: 'apply-theme', themeId: null, createdAt: now },
        { v: 1, id: '0123456789abcdef', action: 'exec', themeId: null, createdAt: now },
        { v: 1, id: '0123456789abcdef', action: 'apply-theme', themeId: '../etc/passwd', createdAt: now },
        { v: 1, id: '0123456789abcdef', action: 'apply-theme', themeId: null, createdAt: now, extra: 1 },
        { v: 1, id: '0123456789abcdef', action: 'apply-theme', themeId: null, createdAt: now - MCP_COMMAND_TTL_MS - 1 },
        { v: 1, id: '0123456789abcdef', action: 'set-tweaks', themeId: null, tweaks: {}, createdAt: now },
        { v: 1, id: '0123456789abcdef', action: 'set-tweaks', themeId: 'official-dawn', tweaks: { nested: { a: 1 } }, createdAt: now },
        { v: 1, id: '0123456789abcdef', action: 'install-pet', themeId: null, createdAt: now },
      ]) {
        assert.equal(parseMcpCommand(bad, now), null, `must reject ${JSON.stringify(bad)}`)
      }

      // Queue cap (5), corrupt/oversized/expired cleanup, oldest-first ordering.
      const cmdDir = mcpCommandsDir(dir)
      mkdirSync(cmdDir, { recursive: true })
      writeFileSync(join(cmdDir, 'bad.json'), '{broken')
      writeFileSync(join(cmdDir, 'oversized.json'), JSON.stringify({ pad: 'x'.repeat(20_000) }))
      writeFileSync(join(cmdDir, 'expired.json'), JSON.stringify({ v: 1, id: 'aaaaaaaaaaaaaaaa', action: 'apply-theme', themeId: null, createdAt: now - MCP_COMMAND_TTL_MS - 5000 }))
      for (let i = 0; i < 7; i++) {
        const id = (i + 1).toString(16).padStart(16, '0')
        writeFileSync(join(cmdDir, `cmd-${6 - i}.json`), JSON.stringify({ v: 1, id, action: 'preview-theme', themeId: null, createdAt: now - (7 - i) * 1000 }))
      }
      const queued = readMcpCommands(dir, now)
      assert.equal(queued.length, MCP_COMMAND_MAX_QUEUE)
      assert.equal(queued[0].id, '0000000000000001')
      assert.equal(queued[4].id, '0000000000000005')
      assert.equal(existsSync(join(cmdDir, 'bad.json')), false)
      assert.equal(existsSync(join(cmdDir, 'oversized.json')), false)
      assert.equal(existsSync(join(cmdDir, 'expired.json')), false)

      // Receipt pruning + strict receipt ID check.
      assert.throws(() => writeCommandReceipt(dir, {
        id: '../escape', action: 'apply-theme', themeId: null, ok: true, renderVerified: true, rollback: null, code: null, message: 'x', at: now,
      }, now))
      const oldPath = writeCommandReceipt(dir, {
        id: '1111111111111111', action: 'apply-theme', themeId: null, ok: true, renderVerified: true, rollback: null, code: null, message: 'old', at: now - MCP_RECEIPT_TTL_MS - 10_000,
      }, now)
      assert.equal(existsSync(oldPath), true)
      const freshPath = writeCommandReceipt(dir, {
        id: '2222222222222222', action: 'apply-theme', themeId: null, ok: true, renderVerified: true, rollback: null, code: null, message: 'new', at: now,
      }, now)
      assert.equal(existsSync(freshPath), true)
      assert.equal(existsSync(oldPath), false, 'expired receipts must be pruned')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('executes apply-theme (verified + rollback + unconfirmed), preview-theme, set-tweaks, set-schedule, and install-pet via mcp-commands and updates live-status.json', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-mcp-live-'))
    const petsRoot = join(mkdtempSync(join(tmpdir(), 'skin-mcp-pets-')), 'pets')
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes'), petsRoot })
    lib.setCurrent('official-dawn')

    let verifyMode: 'ok' | 'fail-target' | 'fail-both' = 'ok'
    let failTargetId: string | null = null
    const host = fakeVerifyHost(expected => {
      if (verifyMode === 'fail-both') {
        return { result: { type: 'object', value: { ok: false, reason: 'style-missing' } } }
      }
      if (verifyMode === 'fail-target' && expected.id === failTargetId) {
        return { result: { type: 'object', value: { ok: false, renderedId: expected.id, styleMounted: true, styleBytes: 100, rootMatched: true, pictureOk: false, reason: 'picture-load-failed' } } }
      }
      return {
        result: {
          type: 'object',
          value: {
            ok: true,
            renderedId: expected.id,
            styleMounted: Boolean(expected.id),
            styleBytes: expected.id ? 1024 : 0,
            rootMatched: true,
            pictureOk: true,
            reason: null,
          },
        },
      }
    })

    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => host.child) as never,
      verifyRenderTimeoutMs: 500,
      protocol: { managerVersion: '0.2.0' },
    })

    const enqueueCmd = (cmd: Record<string, unknown>) => {
      const dir = mcpCommandsDir(dataDir)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, `${cmd.id}.json`), JSON.stringify({ v: 1, createdAt: Date.now(), ...cmd }) + '\n')
    }
    const readReceipt = (id: string): LiveCommandReceipt => JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), `${id}.json`), 'utf8'))
    const readStatus = (): LiveStatus => JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8'))

    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      host.sendFromPage({ t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 40))

      const initStatus = readStatus()
      assert.equal(initStatus.v, 1)
      assert.equal(initStatus.pid, process.pid)
      assert.equal(initStatus.running, true)
      assert.equal(initStatus.ccHahaVersion, '0.9.0')
      assert.equal(initStatus.managerVersion, '0.2.0')
      assert.equal(initStatus.currentThemeId, 'official-dawn')
      assert.equal(initStatus.pages, 1)
      assert.equal(initStatus.lastCommand, null)

      // 1. apply-theme happy path (verified)
      enqueueCmd({ id: '0000000000000001', action: 'apply-theme', themeId: 'official-harbor' })
      await mgr.processMcpCommands()
      const r1 = readReceipt('0000000000000001')
      assert.equal(r1.ok, true)
      assert.equal(r1.action, 'apply-theme')
      assert.equal(r1.themeId, 'official-harbor')
      assert.equal(r1.renderVerified, true)
      assert.equal(r1.rollback, null)
      assert.equal(r1.code, null)
      assert.equal(mgr.currentId, 'official-harbor')
      assert.equal(readStatus().currentThemeId, 'official-harbor')
      assert.equal(readStatus().lastCommand?.id, '0000000000000001')
      assert.deepEqual(readdirSync(mcpCommandsDir(dataDir)), [], 'command file removed after processing')

      // 2. apply-theme render failure -> automatic verified rollback to official-harbor
      verifyMode = 'fail-target'
      failTargetId = 'official-ink'
      enqueueCmd({ id: '0000000000000002', action: 'apply-theme', themeId: 'official-ink' })
      await mgr.processMcpCommands()
      const r2 = readReceipt('0000000000000002')
      assert.equal(r2.ok, false)
      assert.equal(r2.renderVerified, false)
      assert.equal(r2.rollback, 'verified')
      assert.equal(r2.code, 'render-verify-failed')
      assert.equal(mgr.currentId, 'official-harbor')
      assert.equal(readStatus().currentThemeId, 'official-harbor')

      // 3. apply-theme render failure -> rollback verify also fails -> rollback-unconfirmed
      verifyMode = 'fail-both'
      enqueueCmd({ id: '0000000000000003', action: 'apply-theme', themeId: 'official-dawn' })
      await mgr.processMcpCommands()
      const r3 = readReceipt('0000000000000003')
      assert.equal(r3.ok, false)
      assert.equal(r3.renderVerified, false)
      assert.equal(r3.rollback, 'unconfirmed')
      assert.equal(r3.code, 'rollback-unconfirmed')
      verifyMode = 'ok'

      // 4. preview-theme (on & off) does not change currentId
      enqueueCmd({ id: '0000000000000004', action: 'preview-theme', themeId: 'official-ink' })
      await mgr.processMcpCommands()
      const r4 = readReceipt('0000000000000004')
      assert.equal(r4.ok, true)
      assert.equal(r4.themeId, 'official-ink')
      assert.equal(mgr.currentId, 'official-harbor', 'preview must not mutate current theme')
      const previewOn = host.received.findLast(m => m.t === 'theme')
      assert.equal(previewOn?.preview, true)
      assert.equal(previewOn?.id, 'official-ink')

      enqueueCmd({ id: '0000000000000005', action: 'preview-theme', themeId: null })
      await mgr.processMcpCommands()
      const previewOff = host.received.findLast(m => m.t === 'theme')
      assert.equal(previewOff?.preview, false)
      assert.equal(previewOff?.id, 'official-harbor')

      // 5. set-tweaks updates settings and refreshes live current theme
      const themeCountBefore = host.received.filter(m => m.t === 'theme').length
      enqueueCmd({ id: '0000000000000006', action: 'set-tweaks', themeId: 'official-harbor', tweaks: { surface: -0.12, effects: 0.4, smooth: true } })
      await mgr.processMcpCommands()
      const r6 = readReceipt('0000000000000006')
      assert.equal(r6.ok, true)
      assert.equal(lib.tweaks('official-harbor').surface, -0.12)
      assert.equal(lib.tweaks('official-harbor').smooth, true)
      assert.ok(host.received.filter(m => m.t === 'theme').length > themeCountBefore, 'current theme must refresh live after tweaks')

      // 6. set-schedule persists schedule and broadcasts library
      enqueueCmd({ id: '0000000000000007', action: 'set-schedule', schedule: { on: true, day: 'official-dawn', night: 'official-harbor', dayAt: '07:00', nightAt: '19:00' } })
      await mgr.processMcpCommands()
      const r7 = readReceipt('0000000000000007')
      assert.equal(r7.ok, true)
      assert.equal(lib.settings().schedule.on, true)
      assert.equal(lib.settings().schedule.day, 'official-dawn')

      // 7. install-pet installs official-ink's pet and reports no-pet for official-dawn
      enqueueCmd({ id: '0000000000000008', action: 'install-pet', themeId: 'official-ink' })
      await mgr.processMcpCommands()
      const r8 = readReceipt('0000000000000008')
      assert.equal(r8.ok, true)
      assert.equal(lib.petInstalled('official-ink', petsRoot), true)

      enqueueCmd({ id: '0000000000000009', action: 'install-pet', themeId: 'official-dawn' })
      await mgr.processMcpCommands()
      const r9 = readReceipt('0000000000000009')
      assert.equal(r9.ok, false)
      assert.equal(r9.code, 'no-pet')
    } finally {
      mgr.stop()
      host.close()
      await running
    }

    // live-status.json must reflect running: false after stop/exit
    const finalStatus = JSON.parse(readFileSync(liveStatusPath(dataDir), 'utf8')) as LiveStatus
    assert.equal(finalStatus.running, false)
    assert.equal(finalStatus.pages, 0)
    rmSync(dataDir, { recursive: true, force: true })
    rmSync(join(petsRoot, '..'), { recursive: true, force: true })
  })

  it('round-trips real renderer.js verifyRender over CDP pipe (picture fetch + decode + verified rollback)', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-vm-cdp-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    const harbor = (await lib.get('official-harbor'))!
    const ink = (await lib.get('official-ink'))!

    const child = new EventEmitter() as EventEmitter & { stdio: unknown[]; kill: () => void }
    const toApp = new PassThrough()
    const fromApp = new PassThrough()
    child.stdio = [null, null, null, toApp, fromApp]
    child.kill = () => child.emit('exit', 0)

    class VmStyle {
      tagName = 'STYLE'
      id = ''
      textContent = ''
      isConnected = true
    }
    const styles = new Map<string, VmStyle>()
    const rootCssProps = new Map<string, string>()
    const root: Record<string, unknown> = {
      dataset: { theme: 'white' } as Record<string, string>,
      lang: 'zh',
      style: {
        setProperty: (k: string, v: string) => { rootCssProps.set(k, v) },
        removeProperty: (k: string) => { rootCssProps.delete(k) },
        getPropertyValue: (k: string) => rootCssProps.get(k) ?? '',
      },
      attrs: {} as Record<string, string>,
      setAttribute(k: string, v: string) { (this.attrs as Record<string, string>)[k] = v },
      getAttribute(k: string) { return (this.attrs as Record<string, string>)[k] ?? null },
      removeAttribute(k: string) { delete (this.attrs as Record<string, string>)[k] },
      hasAttribute(k: string) { return k in (this.attrs as Record<string, string>) },
    }
    let blobSeq = 0
    const blobToSha = new Map<string, string>()
    let failSha: string | null = null
    let lastCreatedSha: string | null = null

    class VmImage {
      src = ''
      naturalWidth = 0
      naturalHeight = 0
      complete = false
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      constructor() {
        queueMicrotask(() => {
          const sha = blobToSha.get(this.src) ?? null
          if (failSha && sha === failSha) {
            this.onerror?.()
          } else {
            this.naturalWidth = 1024
            this.naturalHeight = 768
            this.complete = true
            this.onload?.()
          }
        })
      }
    }

    const winObj: Record<string, unknown> = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} }
    winObj.top = winObj
    const vmCtx = createContext({
      window: winObj,
      HTMLStyleElement: VmStyle,
      Image: VmImage,
      setTimeout, clearTimeout, TextEncoder,
      document: {
        documentElement: root,
        body: null,
        head: { appendChild: (s: VmStyle) => { if (s.id) styles.set(s.id, s); return s } },
        getElementById: (id: string) => styles.get(id) ?? null,
        querySelector: (sel: string) => sel === 'style#cc-haha-skin-style' ? (styles.get('cc-haha-skin-style') ?? null) : null,
        querySelectorAll: () => [],
        addEventListener() {},
        createElement: (tag: string) => tag === 'style' ? new VmStyle() : { id: '', style: {} },
      },
      location: { href: 'https://cc-haha.local/' },
      navigator: { language: 'zh-CN' },
      MutationObserver: class { observe() {} disconnect() {} },
      __ccHahaSkinSend: (payload: string) => {
        try {
          const parsed = JSON.parse(payload) as { t?: string; sha256?: string }
          if (parsed.t === 'picture' && typeof parsed.sha256 === 'string') lastCreatedSha = parsed.sha256
        } catch { /* ignore */ }
        fromApp.write(JSON.stringify({
          method: 'Runtime.bindingCalled',
          sessionId: 'S1',
          params: { name: '__ccHahaSkinSend', payload, executionContextId: 10 },
        }) + '\0')
      },
      URL: {
        createObjectURL: () => {
          const url = `blob:vm-${++blobSeq}`
          if (lastCreatedSha) blobToSha.set(url, lastCreatedSha)
          return url
        },
        revokeObjectURL: () => {},
      },
      Blob, atob,
    })

    let buf = ''
    let nextScript = 1
    toApp.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8')
      let i: number
      while ((i = buf.indexOf('\0')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i)) as { id: number; method: string; params?: Record<string, unknown> }
        buf = buf.slice(i + 1)
        if (msg.method === 'Browser.getVersion') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { userAgent: 'Claude Code Haha/0.9.0 Chrome/150.0.0.0' } }) + '\0')
        } else if (msg.method === 'Target.getTargets') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { targetInfos: [{ targetId: 'T1', type: 'page', attached: false }] } }) + '\0')
        } else if (msg.method === 'Target.attachToTarget') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { sessionId: 'S1' } }) + '\0')
        } else if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          if (msg.params?.runImmediately && typeof msg.params.source === 'string') {
            runInContext(msg.params.source, vmCtx)
            // Notify manager as if DOMContentLoaded sent hello.
            fromApp.write(JSON.stringify({
              method: 'Runtime.bindingCalled',
              sessionId: 'S1',
              params: { name: '__ccHahaSkinSend', payload: JSON.stringify({ t: 'hello', lang: 'zh' }), executionContextId: 10 },
            }) + '\0')
          }
          fromApp.write(JSON.stringify({ id: msg.id, result: { identifier: String(nextScript++) } }) + '\0')
        } else if (msg.method === 'Runtime.evaluate') {
          const expr = String(msg.params?.expression ?? '')
          const awaitPromise = Boolean(msg.params?.awaitPromise)
          void (async () => {
            try {
              const raw = runInContext(expr, vmCtx)
              const value = awaitPromise ? await raw : raw
              fromApp.write(JSON.stringify({ id: msg.id, result: { result: { type: typeof value, value } } }) + '\0')
            } catch (err) {
              fromApp.write(JSON.stringify({ id: msg.id, result: { exceptionDetails: { text: String(err) } } }) + '\0')
            }
          })()
        } else {
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        }
      }
    })

    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => child) as never,
      verifyRenderTimeoutMs: 1000,
    })
    const enqueueCmd = (cmd: Record<string, unknown>) => {
      const dir = mcpCommandsDir(dataDir)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, `${cmd.id}.json`), JSON.stringify({ v: 1, createdAt: Date.now(), ...cmd }) + '\n')
    }
    const readReceipt = (id: string): LiveCommandReceipt => JSON.parse(readFileSync(join(mcpReceiptsDir(dataDir), `${id}.json`), 'utf8'))

    const running = mgr.run()
    try {
      await waitUntil(() => (existsSync(liveStatusPath(dataDir)) ? true : undefined))
      await new Promise(r => setTimeout(r, 50))

      // 1. Real renderer.js fetches official-harbor picture over CDP, decodes Image, and verifies render!
      enqueueCmd({ id: 'aaaaaaaaaaaaaaaa', action: 'apply-theme', themeId: 'official-harbor' })
      await mgr.processMcpCommands()
      const rOk = readReceipt('aaaaaaaaaaaaaaaa')
      assert.equal(rOk.ok, true)
      assert.equal(rOk.renderVerified, true)
      assert.equal((root.dataset as Record<string, string>).skinTheme, 'official-harbor')
      assert.ok((styles.get('cc-haha-skin-style')?.textContent ?? '').length > 50)
      assert.ok(harbor.picture?.sha256)

      // 2. Simulate decode failure for official-ink's background -> real renderer.js fails verifyRender -> Manager rolls back to official-harbor and verifies!
      failSha = ink.picture!.sha256
      enqueueCmd({ id: 'bbbbbbbbbbbbbbbb', action: 'apply-theme', themeId: 'official-ink' })
      await mgr.processMcpCommands()
      const rRb = readReceipt('bbbbbbbbbbbbbbbb')
      assert.equal(rRb.ok, false)
      assert.equal(rRb.code, 'render-verify-failed')
      assert.equal(rRb.rollback, 'verified')
      assert.equal(mgr.currentId, 'official-harbor')
      assert.equal((root.dataset as Record<string, string>).skinTheme, 'official-harbor')

      // 3. Restore original (null) -> real renderer.js clears style & data-skin-theme and verifies!
      failSha = null
      enqueueCmd({ id: 'cccccccccccccccc', action: 'apply-theme', themeId: null })
      await mgr.processMcpCommands()
      const rOrig = readReceipt('cccccccccccccccc')
      assert.equal(rOrig.ok, true)
      assert.equal(rOrig.renderVerified, true)
      assert.equal((root.dataset as Record<string, string>).skinTheme, undefined)
      assert.equal((styles.get('cc-haha-skin-style')?.textContent ?? '').trim(), '')
    } finally {
      mgr.stop()
      child.emit('exit', 0)
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})
