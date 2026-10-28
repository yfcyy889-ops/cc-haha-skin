// Isolated homepage startup checks; only fixture data and a read-only local server.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'

const root = resolve(import.meta.dirname, '..'), built = join(root, 'dist/site')
const official = JSON.parse(await readFile(join(built, 'data/catalog.json'), 'utf8')).themes.filter(entry => entry.kind === 'official')
const defaultTheme = official.find(entry => entry.id === 'official-astral') || official.find(entry => entry.id === 'official-harbor') || official[0]
const out = resolve(process.env.HOME_STARTUP_CHECK_OUT || join(root, '../codex-report-2026-10-22/home-startup'))
const runtime = 'C:/Users/CFYHS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node'
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || join(runtime, 'node_modules/playwright'))
const observe = process.argv.includes('--observe'), snapshots = [], denied = [], checks = []
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' }
const server = createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) { denied.push(req.url); res.writeHead(405).end(); return }
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname)
    if (path === '/api/health') { res.writeHead(200, { 'Content-Type': types['.json'] }).end(JSON.stringify({ ok: true, api: 1, github: false })); return }
    if (path.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': types['.json'] }).end(JSON.stringify({ user: null, themes: [], items: [], total: 0 })); return }
    let file = resolve(built, '.' + path)
    if (file !== built && !file.startsWith(built + sep)) { res.writeHead(403).end(); return }
    if (!extname(file)) file = join(file, 'index.html')
    // Use source HTML/assets over the already-built engine, without changing dist.
    let contents
    if (path === '/' || path.startsWith('/assets/') || path.startsWith('/shared/')) {
      const source = path === '/' ? join(root, 'apps/web/index.html') : resolve(root, 'apps/web', '.' + path)
      try { contents = await readFile(source) } catch { /* generated files live in dist */ }
    }
    contents ??= await readFile(file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(contents)
  } catch { res.writeHead(404).end() }
})
await mkdir(out, { recursive: true })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
let browser
const ready = async page => {
  await page.waitForSelector('#frame[data-ready="true"]')
  await page.waitForSelector('#compareMake')
}
async function record(name, run) { await run(); checks.push(name); console.log(`PASS ${name}`) }
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || 'C:/Users/CFYHS/AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe' })
  const cases = ['healthy', 'health-stalled', 'community-stalled', 'catalog-http-error', 'catalog-invalid', 'catalog-empty', 'catalog-partial', 'catalog-render-error', 'catalog-stalled', 'compare-module-error', 'compare-module-stalled', 'home-module-error', 'home-module-stalled', 'engine-module-error', 'javascript-disabled', 'english-module-error', 'english-mobile']
  for (const fault of process.env.HOME_STARTUP_CASES?.split(',') || cases) {
    const context = await browser.newContext({ viewport: fault.startsWith('english-') ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, reducedMotion: 'reduce', javaScriptEnabled: fault !== 'javascript-disabled' })
    const errors = [], requests = [], paused = []
    let faultActive = true
    await context.route('**/*', async route => {
      const url = new URL(route.request().url()), path = url.pathname
      if (url.origin !== base && !['data:', 'blob:'].includes(url.protocol)) { denied.push(url.href); return route.abort() }
      requests.push(path)
      if (faultActive) {
        if ((fault === 'health-stalled' && path === '/api/health') || (fault === 'community-stalled' && path === '/api/themes') || (fault === 'catalog-stalled' && path === '/data/catalog.json') || (fault === 'compare-module-stalled' && path === '/assets/style-compare.js') || (fault === 'home-module-stalled' && path === '/assets/home.js')) { paused.push(route); return }
        if (fault === 'catalog-http-error' && path === '/data/catalog.json') return route.fulfill({ status: 503, body: 'fixture outage' })
        if (fault === 'catalog-invalid' && path === '/data/catalog.json') return route.fulfill({ contentType: 'application/json', body: '{broken' })
        if (fault === 'catalog-empty' && path === '/data/catalog.json') return route.fulfill({ contentType: 'application/json', body: '{"themes":[],"tokenOrder":[]}' })
        if (['catalog-partial', 'catalog-render-error'].includes(fault) && path === '/data/catalog.json') {
          const catalog = JSON.parse(await readFile(join(built, 'data/catalog.json'), 'utf8'))
          const dawn = catalog.themes.find(entry => entry.id === 'official-dawn')
          if (fault === 'catalog-partial') delete dawn.alphas
          else dawn.stickers = {} // valid JSON that throws inside themeCard/paintEntry
          return route.fulfill({ contentType: 'application/json', body: JSON.stringify(catalog) })
        }
        if ((fault === 'compare-module-error' && path === '/assets/style-compare.js') || (['home-module-error', 'english-module-error'].includes(fault) && path === '/assets/home.js') || (fault === 'engine-module-error' && path === '/engine/profiles.js')) return route.abort('failed')
      }
      return route.continue()
    })
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(base + (fault.startsWith('english-') ? '/?lang=en' : '/?lang=zh'), { waitUntil: 'commit' })
    if (['catalog-stalled', 'compare-module-stalled', 'home-module-stalled'].includes(fault)) await page.waitForSelector('#homeStatus:not([hidden])', { timeout: 12000 })
    else await page.waitForTimeout(1800)
    const state = await page.evaluate(() => ({
      preview: !!document.querySelector('#frame .cc') && getComputedStyle(document.querySelector('#frame .cc')).visibility !== 'hidden',
      header: !!document.querySelector('[data-site-top] .brand'),
      styles: document.querySelectorAll('#styleShelf a[data-category]').length,
      picks: document.querySelectorAll('#picker .pick').length,
      compare: !!document.querySelector('#compareMake'),
      caption: document.querySelector('#cap')?.textContent,
      featured: document.querySelector('#featured')?.children.length,
      poster: !!document.querySelector('#heroPoster') && !document.querySelector('#heroPoster').hidden && document.querySelector('#heroPoster').complete && document.querySelector('#heroPoster').naturalWidth > 0,
      status: document.querySelector('#homeStatus')?.hidden === false,
      statusText: document.querySelector('#homeStatusText')?.textContent,
      stage: document.querySelector('#homeStatus')?.dataset.stage,
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      missing: Array.from(window.__i18nMissing || []),
      bodyVisible: getComputedStyle(document.body).visibility !== 'hidden',
      criticalText: Array.from(document.querySelectorAll('.site-nav, .ctas, #heroMake, #homeRetry, #styleShelf b, #styleShelf small')).map(el => el.textContent).join(' '),
    }))
    const result = { fault, ...state, errors, requests }
    snapshots.push(result)
    console.log(JSON.stringify({ ...result, requests: undefined }))
    await page.screenshot({ path: join(out, `${observe ? 'before' : 'after'}-${fault}.png`), fullPage: true })
    if (['healthy', 'javascript-disabled', 'english-mobile'].includes(fault)) await page.screenshot({ path: join(out, `${observe ? 'before' : 'after'}-${fault}-viewport.png`) })
    if (!observe) {
      await record(fault, async () => {
        assert.equal(state.styles, 6, `${fault}: all six style links remain usable`)
        assert.equal(state.header, true, `${fault}: navigation remains usable`)
        assert.equal(state.overflow, false, `${fault}: no horizontal overflow`)
        assert.deepEqual(errors, [], `${fault}: no uncaught page errors`)
        assert.equal(state.bodyVisible, true, `${fault}: failed modules must not leave the body hidden`)
        if (fault.startsWith('catalog-') || ['home-module-error', 'home-module-stalled', 'engine-module-error', 'javascript-disabled', 'english-module-error'].includes(fault)) {
          assert.equal(state.poster, true, `${fault}: a loaded static preview must remain visible`)
          assert.equal(state.preview, false, `${fault}: an unpainted live preview must not cover the poster`)
          if (fault !== 'javascript-disabled') assert.equal(state.status, true, `${fault}: a recoverable failure is explained`)
          if (['catalog-partial', 'catalog-render-error'].includes(fault)) {
            assert.equal(state.compare, false, 'a partial render must not initialize comparison listeners')
            assert.equal(requests.includes('/assets/style-compare.js'), false, 'do not schedule comparison before all cards render')
          }
        } else {
          assert.equal(state.preview, true, `${fault}: official preview must not wait for an optional service`)
          assert.equal(state.poster, false, `${fault}: a painted preview replaces the poster`)
          assert.equal(state.picks, official.length, `${fault}: all official themes remain available`)
          assert.equal(state.featured, official.length)
          if (!fault.startsWith('compare-module-')) assert.equal(state.compare, true, `${fault}: style comparison loads`)
          else assert.equal(state.status, true, `${fault}: comparison failure is explained`)
        }
        if (fault === 'english-mobile') assert.deepEqual(state.missing, [], 'English homepage has all translations')
        if (fault === 'english-module-error') assert.equal(/[\u3400-\u9fff]/.test(state.criticalText), false, 'essential English fallback links must not depend on translation imports')
      })
      if (fault.startsWith('catalog-') || fault.endsWith('module-error') || fault.endsWith('module-stalled')) {
        await record(`${fault}: retry recovers`, async () => {
          faultActive = false
          for (const route of paused.splice(0)) await route.abort().catch(() => {})
          await page.locator('#homeRetry').click()
          await ready(page)
          assert.equal(await page.locator('#heroPoster').evaluate(el => el.hidden), true)
          assert.equal(await page.locator('#homeStatus').evaluate(el => el.hidden), true)
          assert.equal(await page.locator('#frame .cc').count(), 1, 'retry does not duplicate the main preview')
          assert.equal(await page.locator('#compareMake').count(), 1, 'retry does not duplicate comparison controls')
        })
      }
      if (fault === 'healthy') {
        await record('all hero themes, variants, scenes and create link work', async () => {
          const choices = await page.locator('#picker .pick').evaluateAll(nodes => nodes.map(node => node.dataset.id))
          assert.equal(await page.locator('#heroThemeName').textContent(), defaultTheme.name)
          assert.equal(await page.locator('#heroIndex').textContent(), `${String(official.indexOf(defaultTheme) + 1).padStart(2, '0')} / ${String(official.length).padStart(2, '0')}`)
          for (const id of choices) {
            await page.locator(`#picker [data-id="${id}"]`).click()
            assert.equal(await page.locator(`#picker [data-id="${id}"]`).getAttribute('aria-pressed'), 'true')
            assert.equal(await page.locator('#heroMake').evaluate(el => new URL(el.href).searchParams.get('theme')), id)
          }
          for (const mode of ['Light', 'Dark']) {
            await page.locator(`#hero${mode}`).click()
            assert.equal(await page.locator(`#hero${mode}`).getAttribute('aria-pressed'), 'true')
          }
          for (const scene of ['home', 'chat', 'review']) {
            await page.locator(`#heroScenes [data-scene="${scene}"]`).click()
            assert.equal(await page.locator('#frame .cc').getAttribute('data-scene'), scene)
          }
          assert.equal(await page.locator('#picker .pick img').evaluateAll(nodes => nodes.every(img => img.complete && img.naturalWidth > 0)), true)
        })
        // Stop only the destination document to inspect the real IndexedDB handoff.
        // This is a tiny synthetic PNG, never a user's image or existing browser data.
        await context.route(/\/studio\/\?from=inbox$/, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Inbox fixture</title>' }))
        for (const action of ['file input', 'image drop']) {
          await record(`${action} keeps the studio handoff`, async () => {
            if (action === 'image drop') { await page.goto(base); await ready(page) }
            const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jv1kAAAAASUVORK5CYII=', 'base64')
            if (action === 'file input') await page.locator('#file').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: bytes })
            else await page.locator('#frame').evaluate((frame, data) => {
              const transfer = new DataTransfer()
              transfer.items.add(new File([new Uint8Array(data)], 'fixture.png', { type: 'image/png' }))
              frame.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
            }, Array.from(bytes))
            await page.waitForURL('**/studio/?from=inbox')
            const received = await page.evaluate(async () => {
              const { takeInbox } = await import('/shared/drafts.js')
              const file = await takeInbox()
              return file ? { name: file.name, type: file.type, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) } : null
            })
            assert.deepEqual(received, { name: 'fixture.png', type: 'image/png', bytes: Array.from(bytes) })
          })
        }
      }
    }
    for (const route of paused) await route.abort().catch(() => {})
    await context.close()
  }
  assert.deepEqual(denied, [])
} finally {
  await writeFile(join(out, `${observe ? 'before' : 'after'}-report.json`), JSON.stringify({ snapshots, checks, denied }, null, 2))
  await browser?.close()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
