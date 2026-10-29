/**
 * Behavioral checks for web presentation, against an already built dist/site.
 * No build, account, real cc-haha data or remote writes are used. The HTTP
 * server adds one synthetic catalog/ZIP fixture in memory, never on disk.
 *
 * Node 24: node --experimental-strip-types scripts/check-web-presentation.mjs
 * Optional: PLAYWRIGHT_MODULE, CHROMIUM_EXECUTABLE, WEB_PRESENTATION_CHECK_OUT,
 * WEB_PRESENTATION_CHECK_FILTER (scenario-name regular expression).
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const site = join(root, 'dist/site')
const out = resolve(process.env.WEB_PRESENTATION_CHECK_OUT || join(root, '../codex-report-2026-10-22/web-presentation'))
const runtime = 'C:/Users/CFYHS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node'
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || join(runtime, 'node_modules/playwright'))
const E = await import(pathToFileURL(join(root, 'packages/engine/src/index.ts')).href)
const catalog = JSON.parse(await readFile(join(site, 'data/catalog.json'), 'utf8'))
const fixtureId = 'hs-webparts-fixture'
const css = 'light composer { border: 3px solid var(--cc-ac); border-radius: 23px; } dark composer { border-radius: 7px; } code { font-size: 17px; line-height: 1.9; }'
const presentation = { ...E.DEFAULT_PRESENTATION, frame: 'lace', ornamentStrength: .7, material: 'linen', font: 'serif', textSize: 18, codeSize: 16, lineHeight: 1.8, density: 'compact', css }
const design = { mode: 'light', nh: 240, nc: .008, ah: 245, acc: .08, radius: 1, overrides: { light: {}, dark: {} }, background: null, name: 'Webparts fixture', author: 'Synthetic browser check', license: 'cc0', version: '1.0.0', remixOf: null, presentation }
const packFiles = await E.buildThemePack(design, null, { id: fixtureId, createdAt: '2026-10-24T00:00:00Z', lang: 'en' })
const fixtureZip = E.writeZip(packFiles)
const legacyDesign = { ...design, name: 'Legacy fixture' }; delete legacyDesign.presentation
const legacyZip = E.writeZip(await E.buildThemePack(legacyDesign, null, { id: 'hs-webparts-legacy', createdAt: '2026-10-24T00:00:00Z', lang: 'en' }))
const fixtureEntry = { ...structuredClone(catalog.themes[0]), id: fixtureId, name: design.name, author: design.author, en: { name: design.name, tags: [], description: '' }, tags: [], description: '', defaultVariant: 'light', radius: 1, license: { id: 'cc0', label: 'CC0', short: 'CC0', remix: true }, picture: null, layout: null, alphas: null, style: null, effects: null, stickers: [], pet: null, presentation, tokens: E.designTokens(design), pack: { url: '__webparts__/fixture.zip', bytes: fixtureZip.length, sha256: await E.sha256Hex(fixtureZip) }, inputs: { nh: design.nh, nc: design.nc, ah: design.ah, acc: design.acc } }
const testCatalog = { ...catalog, themes: [...catalog.themes, fixtureEntry] }
const fixtureHtml = '<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="/shared/preview.css"><style>.fixture-grid{display:flex;gap:16px}.fixture-slot{position:relative;width:660px;height:418px;overflow:hidden}.fixture-slot>.cc{transform:scale(.55);transform-origin:top left}</style></head><body><button id="site-control">Site control</button><div class="fixture-grid"><div class="fixture-slot" id="a"></div><div class="fixture-slot" id="b"></div></div><script type="module">window.preview = await import("/shared/preview.js"); window.ready = true;</script></body></html>'
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.zip': 'application/zip' }
const forbiddenWrites = []
const server = createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) { forbiddenWrites.push(req.url); res.writeHead(405).end(); return }
    const pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname)
    if (pathname === '/data/catalog.json') { res.writeHead(200, { 'Content-Type': types['.json'] }).end(JSON.stringify(testCatalog)); return }
    if (pathname === '/__webparts__/fixture.zip') { res.writeHead(200, { 'Content-Type': types['.zip'] }).end(fixtureZip); return }
    if (pathname === '/__webparts__/fixture.html') { res.writeHead(200, { 'Content-Type': types['.html'] }).end(fixtureHtml); return }
    if (pathname === '/api/health') { res.writeHead(200, { 'Content-Type': types['.json'] }).end(JSON.stringify({ ok: true, api: 1, github: false, devLogin: false })); return }
    if (pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': types['.json'] }).end(JSON.stringify({ user: null, themes: [], items: [], total: 0 })); return }
    let file = resolve(site, '.' + pathname)
    if (file !== site && !file.startsWith(site + sep)) { res.writeHead(403).end(); return }
    if (!extname(file)) file = join(file, 'index.html')
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(body)
  } catch { res.writeHead(404).end() }
})
await mkdir(out, { recursive: true })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
const results = [], network = [], errors = []
let browser

// Locator actions keep the browser's actionability checks. Never force-click a
// hidden or covered control, including a control beneath the resizable dock.
async function reachable(locator) {
  await locator.scrollIntoViewIfNeeded()
  assert.equal(await locator.evaluate(el => {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
    return r.width > 0 && r.height > 0 && x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && el.contains(document.elementFromPoint(x, y))
  }), true, `control is visible and uncovered: ${locator}`)
  return locator
}
async function click(page, selector) { await (await reachable(page.locator(selector))).click() }
async function tab(page, id) { await click(page, `.ptabs [data-tab="${id}"]`) }
async function parts(page) { await tab(page, 'parts') }
async function select(page, id, value) { await (await reachable(page.locator('#' + id))).selectOption(value) }
async function range(page, id, value) {
  const el = await reachable(page.locator('#' + id))
  const { min, max, step } = await el.evaluate(e => ({ min: +e.min, max: +e.max, step: +e.step || 1 }))
  const fromMin = Math.abs(value - min) <= Math.abs(max - value)
  await el.focus(); await el.press(fromMin ? 'Home' : 'End')
  for (let i = 0, n = Math.round(Math.abs(value - (fromMin ? min : max)) / step); i < n; i++) await el.press(fromMin ? 'ArrowRight' : 'ArrowLeft')
  await el.press('Tab') // range change must reach the normal history/save path
  assert.ok(Math.abs(Number(await el.inputValue()) - value) < .00001, `${id} accepts ${value}`)
}
async function studio(page, lang = 'zh', legacy = false) {
  await page.goto(`${base}/studio/?lang=${lang}&theme=${fixtureId}`, { waitUntil: 'networkidle' })
  await page.waitForURL(/draft=/)
  await page.waitForSelector('#profileCategories button')
  if (legacy) await importZip(page, legacyZip)
}
async function importZip(page, bytes) {
  const previous = new URL(page.url()).searchParams.get('draft')
  await page.locator('#zipFile').setInputFiles({ name: 'synthetic.zip', mimeType: 'application/zip', buffer: Buffer.from(bytes) })
  await page.waitForFunction(id => new URL(location.href).searchParams.get('draft') !== id, previous)
}
async function themeJson(page) { await tab(page, 'adv'); return JSON.parse(await page.locator('#jsonView').textContent()) }
async function computed(page, rootSelector = '#stage .cc') {
  return page.locator(rootSelector).evaluate(root => {
    const get = (selector, pseudo) => {
      const el = root.querySelector(selector); if (!el) throw new Error('Missing preview part: ' + selector)
      const s = getComputedStyle(el, pseudo)
      return { font: s.fontFamily, size: s.fontSize, line: s.lineHeight, radius: s.borderRadius, border: s.borderTopWidth, borderStyle: s.borderTopStyle, image: s.backgroundImage, mask: s.maskImage, opacity: s.opacity, padding: s.paddingTop, filter: s.filter, hidden: el.hidden, position: s.backgroundPosition }
    }
    return { prose: get('.cc-scene[data-scene="chat"] .cc-md'), paragraph: get('.cc-scene[data-scene="chat"] .cc-md p'), code: get('.cc-code pre'), composer: get('.cc-scene[data-scene="chat"] .cc-comp'), frame: get('.cc-side', '::after'), project: get('.cc-proj'), wall: get('.cc-wall') }
  })
}
const near = (actual, expected, label) => assert.ok(Math.abs(parseFloat(actual) - expected) < .08, `${label}: expected ${expected}, got ${actual}`)
async function download(page, name) {
  await tab(page, 'out')
  const event = page.waitForEvent('download')
  await click(page, '#dlZip')
  const path = join(out, 'webparts-' + name + '.zip')
  await (await event).saveAs(path)
  const files = await E.readZip(new Uint8Array(await readFile(path)))
  const pack = await E.readThemePack(files)
  return { path, files, pack, json: JSON.parse(new TextDecoder().decode(files.get('theme.json'))) }
}
async function pendingExports(page) {
  const downloads = []; const record = item => downloads.push(item.suggestedFilename())
  page.on('download', record)
  await page.evaluate(() => navigator.clipboard.writeText('webparts sentinel'))
  const url = page.url(), checked = []
  for (const [phase, ids] of [['adv', ['copyJson']], ['out', ['dlZip', 'copyCode', 'copyLink', 'copyKit', 'toSubmit']]]) {
    await tab(page, phase)
    if (phase === 'adv') {
      const jsonText = (await page.locator('#jsonView').textContent()).trim()
      assert.equal(jsonText, await page.locator('html').getAttribute('lang') === 'en' ? 'CSS changes are not applied. Apply or clear them first.' : 'CSS 尚未应用，请先应用或清空改动。', 'unapplied CSS also blocks manually copying stale theme JSON')
      assert.throws(() => JSON.parse(jsonText), SyntaxError, 'pending JSON output is not an exportable theme')
    }
    for (const id of ids) {
      const el = page.locator('#' + id)
      assert.equal(await el.isVisible(), true, `${id} remains discoverable`)
      if (!await el.isDisabled()) await (await reachable(el)).click()
      assert.equal(page.url(), url, `${id} cannot navigate with unapplied CSS`)
      checked.push(id)
    }
  }
  await page.waitForTimeout(120)
  assert.deepEqual(downloads, [], 'unapplied CSS cannot download a stale ZIP')
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'webparts sentinel', 'unapplied CSS cannot copy stale output')
  page.off('download', record)
  return checked
}
async function scenario(name, fn) {
  if (process.env.WEB_PRESENTATION_CHECK_FILTER && !new RegExp(process.env.WEB_PRESENTATION_CHECK_FILTER).test(name)) return
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', locale: 'zh-CN', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => { network.push(route.request().url()); return route.abort() })
  const page = await context.newPage(), localErrors = []
  page.setDefaultTimeout(6000)
  page.on('pageerror', e => localErrors.push(e.message))
  try {
    const evidence = await fn(page)
    assert.deepEqual(localErrors, [], 'no browser script exceptions')
    results.push({ name, status: 'passed', evidence })
    console.log('PASS ' + name)
  } catch (e) {
    const screenshot = join(out, `webparts-${name}-failure.png`)
    await page.screenshot({ path: screenshot, fullPage: true }).catch(() => {})
    errors.push(...localErrors)
    results.push({ name, status: 'failed', error: e.stack || String(e), screenshot })
    console.error('FAIL ' + name + ': ' + e.message)
  } finally { await context.close() }
}

try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || 'C:/Users/CFYHS/AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe' })

  await scenario('01-parts-navigation', async page => {
    await studio(page)
    const ids = ['presentationFrame', 'presentationMaterial', 'presentationStrength', 'presentationFont', 'presentationTextSize', 'presentationCodeSize', 'presentationLineHeight', 'presentationDensity', 'presentationWorkMode', 'presentationFocus', 'componentCss', 'applyComponentCss', 'componentCssStatus', 'resetPresentation']
    await parts(page)
    for (const id of ids) assert.equal(await page.locator('#' + id).count(), 1, `one ${id}`)
    const active = page.locator('.ptabs [data-tab="parts"]')
    assert.equal(await active.getAttribute('aria-selected'), 'true')
    await active.focus(); await page.keyboard.press('ArrowDown')
    assert.notEqual(await page.locator('.ptabs [aria-selected="true"]').getAttribute('data-tab'), 'parts')
    await page.keyboard.press('ArrowUp')
    assert.equal(await active.evaluate(e => e === document.activeElement), true)
    await click(page, '#focusPreview'); assert.equal(await page.locator('.panel').isVisible(), false)
    await page.keyboard.press('Escape'); assert.equal(await active.getAttribute('aria-selected'), 'true')
    await page.screenshot({ path: join(out, 'webparts-studio-zh.png') })
    return { controlCount: ids.length, keyboardAndFocus: true }
  })

  await scenario('02-frame-material-strength', async page => {
    await studio(page); await parts(page)
    await select(page, 'presentationFrame', 'none'); await select(page, 'presentationMaterial', 'plain')
    const plain = await computed(page)
    assert.equal(plain.frame.mask, 'none'); assert.equal(plain.composer.image, 'none')
    await select(page, 'presentationFrame', 'circuit'); await select(page, 'presentationMaterial', 'linen'); await range(page, 'presentationStrength', 1)
    const rich = await computed(page)
    assert.match(rich.frame.mask, /data:image\/svg\+xml/); assert.match(rich.composer.image, /repeating-linear-gradient/)
    near(rich.frame.opacity, .8, 'frame strength')
    await range(page, 'presentationStrength', .2)
    near((await computed(page)).frame.opacity, .16, 'lower frame strength')
    const value = (await themeJson(page)).presentation
    assert.equal(value.frame, 'circuit'); assert.equal(value.material, 'linen'); assert.equal(value.ornamentStrength, .2)
    return { plain: { mask: plain.frame.mask, image: plain.composer.image }, rich: { opacity: rich.frame.opacity, material: rich.composer.image } }
  })

  await scenario('03-reading-and-code-controls', async page => {
    await studio(page); await parts(page)
    await page.locator('#componentCss').fill(''); await click(page, '#applyComponentCss')
    await select(page, 'presentationFont', 'mono'); await range(page, 'presentationTextSize', 19); await range(page, 'presentationCodeSize', 15); await range(page, 'presentationLineHeight', 1.95)
    const s = await computed(page)
    assert.match(s.prose.font, /Cascadia|Consolas/); assert.equal(s.prose.size, '19px'); assert.equal(s.code.size, '15px')
    near(s.paragraph.line, 19 * 1.95, 'paragraph line height'); near(s.code.line, 15 * 1.95, 'code line height')
    const p = (await themeJson(page)).presentation
    assert.equal(p.font, 'mono'); assert.equal(p.textSize, 19); assert.equal(p.codeSize, 15); assert.equal(p.lineHeight, 1.95)
    return { prose: s.prose, code: s.code }
  })

  await scenario('04-density-controls-real-spacing', async page => {
    await studio(page); await parts(page)
    await select(page, 'presentationDensity', 'comfortable')
    const comfortable = (await computed(page)).project.padding
    await select(page, 'presentationDensity', 'compact')
    const compact = (await computed(page)).project.padding
    assert.equal(compact, '6px'); assert.notEqual(comfortable, compact, 'density changes actual project spacing')
    assert.equal((await themeJson(page)).presentation.density, 'compact')
    await click(page, '#undo'); assert.equal((await computed(page)).project.padding, comfortable, 'undo restores the prior graphical density')
    await click(page, '#redo'); assert.equal((await computed(page)).project.padding, compact, 'redo restores the graphical edit')
    return { comfortable, compact }
  })

  await scenario('05-css-explicit-apply-and-priority', async page => {
    await studio(page); await parts(page)
    const before = await computed(page)
    const next = 'composer { border: 4px dotted var(--cc-ac); border-radius: 29px; } code { font-size: 18px; line-height: 2; }'
    await page.locator('#componentCss').fill(next)
    assert.deepEqual(await computed(page), before, 'typing CSS cannot paint before Apply')
    await click(page, '#applyComponentCss')
    const after = await computed(page)
    assert.equal(after.composer.radius, '29px'); assert.equal(after.composer.border, '4px'); assert.equal(after.composer.borderStyle, 'dotted')
    assert.equal(after.code.size, '18px'); near(after.code.line, 36, 'author code line height overrides recipe')
    assert.equal((await themeJson(page)).presentation.css, next)
    return { composer: after.composer, code: after.code }
  })

  await scenario('06-invalid-css-atomic-persistent-error', async page => {
    await studio(page); await parts(page)
    const before = await computed(page), raw = 'composer { border-radius: 31px; } body { color: red; } <img src=x onerror=alert(1)>'
    await page.locator('#componentCss').fill(raw); await click(page, '#applyComponentCss')
    const status = page.locator('#componentCssStatus'), message = (await status.textContent()).trim()
    assert.ok(message.length > 0); assert.equal(await page.locator('#componentCss').getAttribute('aria-invalid'), 'true')
    assert.deepEqual(await computed(page), before, 'one invalid rule rejects the entire source')
    assert.equal(await status.locator('img,script,iframe').count(), 0, 'error is plain text')
    await select(page, 'presentationFont', 'humanist'); await click(page, '#vDark'); await click(page, '.scenes [data-scene="review"]'); await click(page, '.scenes [data-scene="chat"]')
    assert.equal(await page.locator('#componentCss').inputValue(), raw); assert.equal((await status.textContent()).trim(), message)
    await page.screenshot({ path: join(out, 'webparts-css-error.png') })
    return { message, rawPreserved: true }
  })

  for (const [number, state, source] of [['07', 'valid-unapplied', 'composer { border-radius: 30px; }'], ['08', 'invalid', 'body { color: red; }']]) {
    await scenario(`${number}-${state}-blocks-all-exports`, async page => {
      await studio(page); await parts(page); await page.locator('#componentCss').fill(source)
      if (state === 'invalid') await click(page, '#applyComponentCss')
      const checked = await pendingExports(page)
      await parts(page)
      assert.equal(await page.locator('#componentCss').inputValue(), source)
      assert.ok((await page.locator('#componentCssStatus').textContent()).trim().length > 0, 'blocking status remains visible')
      const applied = state === 'invalid' ? '' : source
      if (state === 'invalid') await page.locator('#componentCss').fill('')
      await click(page, '#applyComponentCss')
      const resumed = await download(page, `${number}-after-apply`)
      assert.equal(resumed.pack.design.presentation.css, applied, 'apply or clear unblocks export with the current checked source')
      return { checked, resumed: resumed.path }
    })
  }

  await scenario('09-reset-undo-redo', async page => {
    await studio(page); await parts(page)
    const before = await computed(page)
    await click(page, '#resetPresentation')
    const reset = await computed(page)
    assert.notEqual(reset.prose.size, before.prose.size); assert.equal(reset.frame.mask, 'none'); assert.equal(reset.composer.image, 'none')
    await click(page, '#undo'); assert.deepEqual(await computed(page), before, 'undo restores presentation and applied CSS')
    await click(page, '#redo'); assert.deepEqual(await computed(page), reset)
    await click(page, '#undo'); assert.equal(await page.locator('#componentCss').inputValue(), css)
    return { before: before.prose.size, reset: reset.prose.size }
  })

  await scenario('10-draft-restores-applied-and-unapplied-css', async page => {
    await studio(page); await parts(page)
    await range(page, 'presentationTextSize', 19)
    const raw = 'composer { border-radius: 30px; }'
    await page.locator('#componentCss').fill(raw)
    const id = new URL(page.url()).searchParams.get('draft')
    const draftEvidence = async () => page.evaluate(async id => {
      const D = await import('/shared/drafts.js'), d = await D.getDraft(id)
      return { id: new URL(location.href).searchParams.get('draft'), updatedAt: d?.updatedAt, storedRaw: d?.state?.cssDraft, storedApplied: d?.state?.presentation?.css, storedSize: d?.state?.presentation?.textSize, editor: document.querySelector('#componentCss').value, active: document.activeElement.id || document.activeElement.tagName, status: document.querySelector('#componentCssStatus').textContent, save: document.querySelector('#saveState').textContent }
    }, id)
    // waitForFunction polls synchronous predicates; an async predicate is a
    // truthy Promise even when its eventual IndexedDB result is false.
    const saveDeadline = Date.now() + 6000
    let beforeReload
    do {
      beforeReload = await draftEvidence()
      if (beforeReload.storedRaw === raw && beforeReload.storedSize === 19) break
      await new Promise(resolve => setTimeout(resolve, 50))
    } while (Date.now() < saveDeadline)
    assert.equal(beforeReload.storedRaw, raw, 'raw CSS is persisted before reload')
    assert.equal(beforeReload.storedSize, 19, 'graphical edit is persisted before reload')
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('#profileCategories button'); await parts(page)
    const afterReload = await draftEvidence()
    assert.equal(new URL(page.url()).searchParams.get('draft'), id); assert.equal(afterReload.editor, raw, `draft reload evidence: ${JSON.stringify({ beforeReload, afterReload })}`)
    const s = await computed(page)
    assert.equal(s.prose.size, '19px'); assert.equal(s.composer.radius, '23px', 'pending draft must not replace applied CSS on reload')
    const checked = await pendingExports(page)
    await parts(page); await click(page, '#applyComponentCss'); assert.equal((await computed(page)).composer.radius, '30px')
    return { draft: id, checked, beforeReload, afterReload }
  })

  await scenario('11-zip-download-read-and-reimport', async page => {
    await studio(page); await parts(page)
    await range(page, 'presentationTextSize', 19); await select(page, 'presentationFocus', 'right'); await select(page, 'presentationWorkMode', 'off')
    const before = await computed(page), first = await download(page, 'roundtrip-1')
    assert.equal(first.pack.picture, null, 'no-image theme stays image-free')
    assert.equal(first.pack.design.presentation.textSize, 19); assert.equal(first.pack.design.presentation.focus, 'right'); assert.equal(first.pack.design.presentation.workMode, 'off')
    assert.equal(first.pack.design.presentation.css, css)
    await importZip(page, new Uint8Array(await readFile(first.path))); assert.deepEqual(await computed(page), before)
    await parts(page); assert.equal(await page.locator('#componentCss').inputValue(), css)
    const second = await download(page, 'roundtrip-2')
    assert.deepEqual(second.pack.design.presentation, first.pack.design.presentation); assert.deepEqual(second.json, first.json)
    return { first: first.path, second: second.path, presentation: second.pack.design.presentation }
  })

  await scenario('12-legacy-no-image-package', async page => {
    await studio(page, 'zh', true); await parts(page)
    const s = await computed(page)
    assert.equal(s.prose.size, '14px'); assert.equal(s.code.size, '12.5px'); assert.equal(s.frame.mask, 'none'); assert.equal(s.composer.image, 'none'); assert.equal(s.wall.hidden, true)
    assert.equal(await page.locator('#componentCss').inputValue(), '')
    const exported = await download(page, 'legacy')
    assert.equal(exported.pack.picture, null); assert.deepEqual(E.parsePresentation(exported.pack.design.presentation), E.DEFAULT_PRESENTATION)
    return { prose: s.prose, legacyPresentation: exported.pack.design.presentation || null }
  })

  await scenario('13-profile-new-recipe-preserves-palette', async page => {
    await studio(page)
    const before = await themeJson(page), beforeStyle = await computed(page)
    await tab(page, 'basic'); await click(page, '#profileCategories [data-profile-group="classic"]')
    await click(page, '#profileVariants [data-profile="paper"]')
    const after = await themeJson(page), s = await computed(page)
    assert.deepEqual(after.variants, before.variants, 'new recipe keeps palette'); assert.deepEqual(after.background, before.background)
    assert.equal(s.prose.size, '16px'); assert.match(s.prose.font, /Iowan|Palatino|SimSun/); assert.match(s.composer.image, /radial-gradient/)
    await parts(page); assert.equal(await page.locator('#componentCss').inputValue(), '', 'new profile starts from its own recipe')
    await click(page, '#undo'); assert.deepEqual(await computed(page), beforeStyle)
    return { profile: 'paper', paletteUnchanged: true }
  })

  await scenario('14-preview-instance-isolation-and-priority', async page => {
    await page.goto(base + '/__webparts__/fixture.html'); await page.waitForFunction(() => window.ready)
    const siteFont = await page.locator('#site-control').evaluate(e => getComputedStyle(e).fontSize)
    await page.evaluate(({ presentation, tokens }) => {
      const { mountPreview, paintPreview } = window.preview
      window.a = mountPreview(document.querySelector('#a'), { scene: 'chat' }); window.b = mountPreview(document.querySelector('#b'), { scene: 'chat' })
      paintPreview(a, tokens.light, { presentation, variant: 'light' }); paintPreview(b, tokens.dark, { variant: 'dark' })
    }, { presentation, tokens: E.designTokens(design) })
    const a = await computed(page, '#a .cc'), b = await computed(page, '#b .cc')
    assert.equal(a.prose.size, '18px'); assert.equal(a.code.size, '17px'); near(a.code.line, 17 * 1.9, 'valid author code CSS overrides presentation')
    assert.equal(a.composer.border, '3px'); assert.equal(a.composer.radius, '23px'); assert.equal(b.prose.size, '14px'); assert.equal(b.code.size, '12.5px'); assert.equal(b.composer.image, 'none')
    assert.equal(await page.locator('#site-control').evaluate(e => getComputedStyle(e).fontSize), siteFont, 'website control keeps its original font size')
    const ids = await page.locator('.cc').evaluateAll(nodes => nodes.map(n => n.dataset.ccPreview))
    assert.equal(new Set(ids).size, 2); assert.ok(ids.every(id => /^[A-Za-z][A-Za-z0-9_-]*$/.test(id)), 'instance IDs are unique and safe CSS identifiers')
    await page.evaluate(({ tokens, defaults }) => window.preview.paintPreview(window.b, tokens, { presentation: defaults, variant: 'dark' }), { tokens: E.designTokens(design).dark, defaults: E.DEFAULT_PRESENTATION })
    const explicitDefault = await computed(page, '#b .cc')
    assert.equal(explicitDefault.code.size, '13px', 'an explicit default presentation matches the 13px code control')
    near(explicitDefault.code.line, 13 * 1.7, 'explicit default code line height')
    assert.deepEqual(await computed(page, '#a .cc'), a, 'repainting another instance leaves author styles intact')
    await page.screenshot({ path: join(out, 'webparts-isolation.png') })
    return { a: { prose: a.prose, code: a.code }, b: { prose: b.prose, code: b.code }, explicitDefault: explicitDefault.code, ids }
  })

  await scenario('15-light-dark-scene-retains-css', async page => {
    await studio(page)
    assert.equal((await computed(page)).composer.radius, '23px')
    await click(page, '#vDark'); assert.equal((await computed(page)).composer.radius, '7px')
    await click(page, '.scenes [data-scene="review"]')
    const review = await page.locator('.cc-scene[data-scene="review"] .cc-comp').evaluate(e => getComputedStyle(e).borderRadius)
    assert.equal(review, '7px')
    await click(page, '#vLight'); assert.equal(await page.locator('.cc-scene[data-scene="review"] .cc-comp').evaluate(e => getComputedStyle(e).borderRadius), '23px')
    await parts(page); assert.equal(await page.locator('#componentCss').inputValue(), css)
    return { light: '23px', dark: review }
  })

  await scenario('16-public-preview-and-remix', async page => {
    await page.goto(base + '/?lang=en'); await page.waitForSelector('#picker .pick')
    await click(page, `#picker [data-id="${fixtureId}"]`); await click(page, '#heroLight'); await click(page, '#heroScenes [data-scene="chat"]')
    assert.equal((await computed(page, '#frame .cc')).prose.size, '18px'); assert.equal((await computed(page, '#frame .cc')).composer.radius, '23px')
    await page.goto(`${base}/theme/?lang=en&id=${fixtureId}`); await page.waitForSelector('#frame .cc')
    await click(page, '#scenes [data-scene="chat"]'); assert.equal((await computed(page, '#frame .cc')).code.size, '17px')
    await click(page, '#remix'); await page.waitForURL(/draft=/); await page.waitForSelector('#profileCategories button')
    assert.equal((await computed(page)).prose.size, '18px'); assert.equal((await computed(page)).composer.radius, '23px')
    const p = await download(page, 'remix')
    assert.deepEqual(p.pack.design.presentation, presentation); assert.equal(p.pack.design.remixOf.id, fixtureId)
    return { publicAndRemix: true }
  })

  await scenario('17-mobile-chinese-controls-and-error', async page => {
    await page.setViewportSize({ width: 390, height: 844 }); await studio(page); await parts(page)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
    await select(page, 'presentationFrame', 'botanical'); await select(page, 'presentationFont', 'humanist')
    await (await reachable(page.locator('#componentCss'))).fill('body { color: red; }'); await click(page, '#applyComponentCss')
    // The transient toast repeats the validation error and can overlap the
    // persistent inline status on a phone. Check that status after it closes.
    assert.equal((await page.locator('#toast').textContent()).trim(), (await page.locator('#componentCssStatus').textContent()).trim())
    await page.locator('#toast').waitFor({ state: 'hidden' })
    const status = page.locator('#componentCssStatus'); await reachable(status)
    assert.equal(await status.isVisible(), true); assert.ok((await status.textContent()).trim().length)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
    await page.screenshot({ path: join(out, 'webparts-mobile-zh-error.png'), fullPage: true })
    return { width: 390, errorVisible: true }
  })

  await scenario('18-english-mobile-and-short-laptop', async page => {
    await studio(page, 'en')
    for (const [width, height] of [[390, 844], [900, 600], [1366, 768]]) {
      await page.setViewportSize({ width, height }); await parts(page)
      await select(page, 'presentationFrame', 'deco'); await select(page, 'presentationMaterial', 'glass')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${width}px has no horizontal overflow`)
      const text = (await page.locator('body').innerText()).replaceAll('中文', '')
      assert.deepEqual(text.match(/[^\n]{0,12}[㐀-鿿][^\n]{0,12}/g) || [], [], 'English visible interface is translated')
      await page.screenshot({ path: join(out, `webparts-en-${width}.png`), fullPage: width === 390 })
    }
    return { viewports: [390, 900, 1366] }
  })

  await scenario('19-background-mode-and-focus', async page => {
    await studio(page)
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 640; c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#778899'; x.fillRect(0, 0, 640, 400); for (let i = 350; i < 640; i += 8) { x.fillStyle = i % 16 ? '#111111' : '#eeeeee'; x.fillRect(i, 0, 4, 400) } return c.toDataURL('image/png').split(',')[1] })
    await page.locator('#file').setInputFiles({ name: 'synthetic-focus.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await page.waitForFunction(() => !document.querySelector('#stage .cc-wall').hidden)
    await parts(page); await select(page, 'presentationWorkMode', 'full'); await select(page, 'presentationFocus', 'left')
    const full = (await computed(page)).wall
    await select(page, 'presentationWorkMode', 'ambient'); await select(page, 'presentationFocus', 'right')
    const ambient = (await computed(page)).wall
    assert.notEqual(full.filter, ambient.filter, 'full and ambient modes change the real backdrop blur'); assert.notEqual(full.position, ambient.position, 'focus changes the real backdrop crop')
    await select(page, 'presentationWorkMode', 'off'); assert.equal((await computed(page)).wall.hidden, true)
    await click(page, '.scenes [data-scene="home"]'); assert.equal((await computed(page)).wall.hidden, false, 'off mode preserves home background')
    return { full, ambient, workOffHomeVisible: true }
  })
} catch (error) {
  results.push({ name: 'setup', status: 'failed', error: error.stack || String(error) })
  console.error(error.stack || error)
} finally {
  await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  const report = { at: new Date().toISOString(), builtSite: site, fixture: 'Synthetic, no image, in-memory catalog and ZIP; no real account or user data', scenarios: results.length, passed: results.filter(r => r.status === 'passed').length, failed: results.filter(r => r.status === 'failed').length, forbiddenWrites, externalRequests: network, browserErrors: errors, results }
  await writeFile(join(out, 'webparts-report.json'), JSON.stringify(report, null, 2))
  console.log(`${report.passed}/${report.scenarios} presentation scenarios passed; report: ${join(out, 'webparts-report.json')}`)
  if (report.failed || forbiddenWrites.length || network.length) process.exitCode = 1
}
