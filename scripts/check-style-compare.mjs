// Isolated browser checks against an already built site. No accounts or real app data.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..'), site = join(root, 'dist/site')
const out = resolve(process.env.STYLE_COMPARE_CHECK_OUT || join(root, '../codex-report-2026-10-22/visual-compositions/compare'))
const runtime = 'C:/Users/CFYHS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node'
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || join(runtime, 'node_modules/playwright'))
const E = await import(pathToFileURL(join(root, 'packages/engine/src/index.ts')).href)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.zip': 'application/zip' }
const denied = [], errors = [], checks = []
const server = createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) { denied.push(req.url); res.writeHead(405).end(); return }
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname)
    if (path === '/api/health') { res.writeHead(200, { 'Content-Type': types['.json'] }).end(JSON.stringify({ ok: true, api: 1, github: false })); return }
    if (path.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': types['.json'] }).end(JSON.stringify({ user: null, themes: [], items: [], total: 0 })); return }
    let file = resolve(site, '.' + path)
    if (file !== site && !file.startsWith(site + sep)) { res.writeHead(403).end(); return }
    if (!extname(file)) file = join(file, 'index.html')
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(await readFile(file))
  } catch { res.writeHead(404).end() }
})
await mkdir(out, { recursive: true })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = process.env.STYLE_COMPARE_BASE?.replace(/\/$/, '') || `http://127.0.0.1:${server.address().port}`
let browser
async function record(name, run) { await run(); checks.push(name); console.log(`PASS ${name}`) }
async function sectionImage(page, name) {
  const previous = page.viewportSize(), section = page.locator('#styleCompare')
  const bounds = await section.boundingBox()
  // A tall export viewport fits the complete section without a sticky header
  // overlapping an element screenshot; narrow-layout checks run at 390×844.
  await page.setViewportSize({ width: previous.width, height: Math.ceil(bounds.height) + 240 })
  await section.evaluate(el => el.scrollIntoView({ block: 'center' }))
  await section.screenshot({ path: join(out, name) })
  await page.setViewportSize(previous)
}
const waitDraft = async (page, profile) => {
  // Await the actual IndexedDB promise; Playwright waitForFunction doesn't await it.
  const end = Date.now() + 10000
  while (Date.now() < end) {
    const draft = await page.evaluate(async () => {
      const D = await import('/shared/drafts.js')
      return D.getDraft(new URL(location.href).searchParams.get('draft'))
    })
    if (draft?.state?.style?.profile === profile) return draft
    await page.waitForTimeout(70)
  }
  throw new Error(`draft did not persist ${profile}`)
}
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || 'C:/Users/CFYHS/AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe', ...(process.env.STYLE_COMPARE_PROXY ? { proxy: { server: process.env.STYLE_COMPARE_PROXY, bypass: 'localhost,127.0.0.1' } } : {}) })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', acceptDownloads: true })
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (!['GET', 'HEAD'].includes(route.request().method())) { denied.push(`${route.request().method()} ${url.href}`); return route.abort() }
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== base) { denied.push(route.request().url()); return route.abort() }
    return route.continue()
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/?lang=zh')
  await page.waitForSelector('#compareMake')
  await page.locator('#styleCompare').scrollIntoViewIfNeeded()
  await page.waitForSelector('#styleCompare[data-compare-ready="true"]')
  await record('same palette and image; two isolated previews', async () => {
    const values = await page.locator('#styleCompare .cc').evaluateAll(nodes => nodes.map(node => ({ id: node.dataset.ccPreview, profile: node.dataset.profile, bg: node.style.getPropertyValue('--cc-bg'), image: getComputedStyle(node.querySelector('.cc-wall')).backgroundImage })))
    assert.equal(values.length, 2); assert.notEqual(values[0].id, values[1].id)
    assert.equal(values[0].bg, values[1].bg); assert.equal(values[0].image, values[1].image)
    assert.equal(await page.locator('#compareBefore .cc').getAttribute('data-profile'), '')
    assert.equal(await page.locator('#compareAfter .cc').getAttribute('data-profile'), 'retro')
    assert.equal(await page.locator('#styleShelf a[data-category]').count(), 6)
  })
  await record('all twelve profile choices preserve the base side', async () => {
    for (const group of E.UI_PROFILE_GROUPS) {
      await page.locator(`[data-compare-group="${group.id}"]`).click()
      for (const item of group.profiles) {
        await page.locator(`[data-compare-profile="${item.id}"]`).click()
        assert.equal(await page.locator('#compareAfter .cc').getAttribute('data-profile'), item.id)
        assert.equal(await page.locator('#compareBefore .cc').getAttribute('data-profile'), '')
        assert.equal(await page.locator('#compareMake').evaluate(el => new URL(el.href).searchParams.get('profile')), item.id)
      }
    }
  })
  await record('keyboard divider and three view modes', async () => {
    const range = page.locator('#compareSplit')
    await range.focus(); await page.keyboard.press('Home')
    assert.equal(await range.inputValue(), '0')
    assert.equal(await page.locator('#compareStage').getAttribute('data-view'), 'after')
    await page.keyboard.press('End')
    assert.equal(await range.inputValue(), '100')
    assert.equal(await page.locator('#compareStage').getAttribute('data-view'), 'before')
    await page.locator('[data-compare-view="50"]').click()
    await range.focus(); await page.keyboard.press('ArrowLeft')
    assert.equal(await range.inputValue(), '49')
    assert.equal(await page.locator('#compareStage').getAttribute('data-view'), 'both')
  })
  await record('keyboard profile switching retains focus', async () => {
    await page.locator('[data-compare-group="classic"]').click()
    await page.locator('[data-compare-profile="paper"]').focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('[data-compare-profile="paper"]').evaluate(el => el === document.activeElement), true)
    await page.keyboard.press('Tab'); await page.keyboard.press('Enter')
    assert.equal(await page.locator('[data-compare-profile="retro"]').evaluate(el => el === document.activeElement), true)
    assert.equal(await page.locator('#compareAfter .cc').getAttribute('data-profile'), 'retro')
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Enter')
    assert.equal(await page.locator('[data-compare-profile="paper"]').evaluate(el => el === document.activeElement), true)
  })
  await record('pointer drag updates the divider without moving page content', async () => {
    await page.locator('#compareHandle').evaluate(el => el.scrollIntoView({ block: 'center' }))
    const stage = await page.locator('#compareStage').boundingBox(), handle = await page.locator('#compareHandle').boundingBox()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(stage.x + stage.width * .72, handle.y + handle.height / 2, { steps: 8 })
    await page.mouse.up()
    assert.ok(Math.abs(Number(await page.locator('#compareSplit').inputValue()) - 72) <= 1)
    assert.equal(await page.locator('#compareStage').evaluate(el => el.classList.contains('is-dragging')), false)
    assert.equal(await page.locator('#compareHandle').evaluate(el => getComputedStyle(el).touchAction), 'none')
  })
  await record('both variants and all scenes stay synchronized', async () => {
    for (const variant of ['light', 'dark']) {
      await page.locator('#compareVariant').selectOption(variant)
      for (const scene of ['home', 'chat', 'review']) {
        await page.locator('#compareScene').selectOption(scene)
        const values = await page.locator('#styleCompare .cc').evaluateAll(nodes => nodes.map(node => [node.dataset.scene, node.dataset.skinGround]))
        assert.deepEqual(values, [[scene, variant], [scene, variant]])
      }
    }
    await page.locator('[data-compare-group="classic"]').click()
    await page.locator('[data-compare-profile="retro"]').click()
    await page.locator('#compareScene').selectOption('chat')
    await page.locator('[data-compare-view="0"]').click()
    await sectionImage(page, 'style-compare-desktop-zh.png')
  })
  let makeHref
  await record('English mobile layout and labels', async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(base + '/?lang=en')
    await page.waitForSelector('#compareMake')
    await page.locator('#styleCompare').scrollIntoViewIfNeeded()
    await page.waitForSelector('#styleCompare[data-compare-ready="true"]')
    await page.locator('[data-compare-group="classic"]').click()
    await page.locator('[data-compare-profile="paper"]').click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    assert.deepEqual(await page.evaluate(() => [...window.__i18nMissing]), [])
    assert.equal(await page.locator('#compareMake').evaluate(el => new URL(el.href).searchParams.get('lang')), 'en')
    makeHref = await page.locator('#compareMake').getAttribute('href')
    await sectionImage(page, 'style-compare-mobile-en.png')
  })
  await record('touch drag on a narrow screen', async () => {
    await page.locator('[data-compare-view="50"]').click()
    await page.locator('#compareHandle').evaluate(el => el.scrollIntoView({ block: 'center' }))
    const stage = await page.locator('#compareStage').boundingBox(), handle = await page.locator('#compareHandle').boundingBox()
    const cdp = await context.newCDPSession(page)
    try {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
      const y = handle.y + handle.height / 2
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: handle.x + handle.width / 2, y }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: stage.x + stage.width * .74, y }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      assert.ok(Math.abs(Number(await page.locator('#compareSplit').inputValue()) - 74) <= 1)
      assert.equal(await page.locator('#compareStage').evaluate(el => el.classList.contains('is-dragging')), false)
    } finally { await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await cdp.detach() }
  })
  let saved
  await record('create link makes and persists a new chosen-profile draft', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(new URL(makeHref, base + '/').href)
    await page.waitForURL(/draft=/)
    await page.waitForFunction(() => document.querySelector('#stage .cc')?.dataset.profile === 'paper')
    saved = await waitDraft(page, 'paper')
    assert.ok(saved.id)
    await page.reload()
    await page.waitForFunction(() => document.querySelector('#stage .cc')?.dataset.profile === 'paper')
  })
  await record('failed theme import cannot alter the recovered old draft', async () => {
    await page.goto(base + '/studio/?theme=missing-theme&profile=neon&lang=en')
    await page.waitForURL(/draft=/)
    const recovered = await waitDraft(page, 'paper')
    assert.equal(recovered.id, saved.id)
    assert.deepEqual(recovered.state, saved.state)
  })
  await record('draft-only profile query is ignored', async () => {
    await page.goto(base + '/studio/?draft=' + encodeURIComponent(saved.id) + '&profile=neon&lang=en')
    await page.waitForSelector('#stage .cc[data-profile="paper"]')
    assert.deepEqual((await waitDraft(page, 'paper')).state, saved.state)
  })
  await record('unknown profile keeps the imported theme profile', async () => {
    const catalog = JSON.parse(await readFile(join(site, 'data/catalog.json'), 'utf8'))
    const entry = catalog.themes.find(entry => entry.id === 'official-aurora')
    await page.goto(base + '/studio/?theme=official-aurora&profile=unknown&lang=en')
    await page.waitForURL(/draft=/)
    await page.waitForSelector(`#stage .cc[data-profile="${entry.style.profile}"]`)
    assert.notEqual(new URL(page.url()).searchParams.get('draft'), saved.id)
  })
  await record('chosen profile survives ZIP export and import', async () => {
    await page.goto(base + '/studio/?draft=' + encodeURIComponent(saved.id) + '&lang=en')
    await page.waitForSelector('#stage .cc[data-profile="paper"]')
    await page.locator('.ptabs [data-tab="out"]').click()
    const download = page.waitForEvent('download')
    await page.locator('#dlZip').click()
    const file = await download, path = await file.path()
    const read = await E.readThemePack(await E.readZip(new Uint8Array(await readFile(path))))
    assert.equal(read.design.style.profile, 'paper')
    const input = page.locator('input[type="file"][accept*="zip"]').first()
    assert.equal(await input.count(), 1)
    await input.setInputFiles({ name: 'comparison.zip', mimeType: 'application/zip', buffer: await readFile(path) })
    await page.waitForFunction(id => new URL(location.href).searchParams.get('draft') !== id, saved.id)
    await page.waitForSelector('#stage .cc[data-profile="paper"]')
  })
  assert.deepEqual(errors, []); assert.deepEqual(denied, [])
  await writeFile(join(out, 'report.json'), JSON.stringify({ at: new Date().toISOString(), checks, errors, denied }, null, 2))
  console.log(`Style comparison: ${checks.length} checks passed. ${out}`)
} finally { await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
