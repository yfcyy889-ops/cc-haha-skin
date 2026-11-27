// Isolated homepage startup checks; only fixture data and a read-only local server.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { launchOptions, loadPlaywright } from './lib/playwright.mjs'

const root = resolve(import.meta.dirname, '..'), built = join(root, 'dist/site')
const official = JSON.parse(await readFile(join(built, 'data/catalog.json'), 'utf8')).themes.filter(entry => entry.kind === 'official')
const defaultTheme = official.find(entry => entry.id === 'official-vermilion') || official.find(entry => entry.id === 'official-skyport') || official.find(entry => entry.id === 'official-claudette') || official.find(entry => entry.id === 'official-astral') || official[0]
const out = resolve(process.env.HOME_STARTUP_CHECK_OUT || join(root, 'dist/check-home-startup'))
const { chromium } = loadPlaywright(root)
const observe = process.argv.includes('--observe'), snapshots = [], denied = [], checks = []
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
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
  browser = await chromium.launch(launchOptions())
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
          assert.equal(await page.locator('#heroIndex').textContent(), `${String(choices.indexOf(defaultTheme.id) + 1).padStart(2, '0')} / ${String(official.length).padStart(2, '0')}`)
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
  // Use delayed image responses to cover the actual image handoff, not just CSS declarations.
  if (!observe) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' })
    const page = await context.newPage(), failures = [], held = new Map()
    const candidates = official.filter(entry => entry.id !== defaultTheme.id && entry.picture?.url).slice(0, 2)
    let released = false, failImages = false
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== base) { denied.push(url.href); return route.abort() }
      if (url.pathname === '/data/catalog.json') {
        const catalog = JSON.parse(await readFile(join(built, 'data/catalog.json'), 'utf8'))
        for (const theme of catalog.themes) if (candidates.some(entry => entry.id === theme.id)) theme.picture.url += '?handoff-check'
        return route.fulfill({ contentType: types['.json'], body: JSON.stringify(catalog) })
      }
      if (url.search === '?handoff-check') {
        if (failImages) return route.fulfill({ status: 404, body: 'fixture image failure' })
        if (!released) { held.set(route, url.pathname); return }
      }
      return route.continue()
    })
    const check = async (name, run) => {
      try { await record(name, run) } catch (error) { failures.push(`${name}: ${error.message}`); console.log(`FAIL ${name}: ${error.message}`) }
    }
    const pick = id => page.locator(`#picker [data-id="${id}"]`).click()
    const visibleWall = () => page.locator('.showroom-wall img').evaluateAll(images => images.some(img => img.complete && img.naturalWidth > 0 && Number(getComputedStyle(img).opacity) > 0.99))
    try {
      await page.goto(base)
      await ready(page)
      await page.waitForFunction(() => document.querySelector('#heroWall').naturalWidth > 0 && getComputedStyle(document.querySelector('#heroWall')).opacity === '1')
      await pick(candidates[0].id)
      await page.waitForTimeout(1900)
      await page.screenshot({ path: join(out, 'wall-delayed.png') })
      await check('slow wallpaper keeps the previous painting visible', async () => assert.equal(await visibleWall(), true))
      await pick(candidates[1].id)
      await check('another selection while loading keeps the previous painting', async () => assert.equal(await visibleWall(), true))
      released = true
      for (const [route, path] of held) {
        if (path.endsWith(candidates[0].picture.url)) await route.abort()
        else await route.fulfill({ contentType: types[extname(path)], body: await readFile(resolve(built, '.' + path)) })
      }
      held.clear()
      await page.waitForFunction(() => document.querySelector('#heroWall').naturalWidth > 0 && getComputedStyle(document.querySelector('#heroWall')).opacity === '1')
      await check('finished wallpaper removes its old layer', async () => {
        await page.waitForFunction(() => !document.querySelector('.wall-under'))
        assert.ok((await page.locator('#heroWall').getAttribute('src')).includes(candidates[1].picture.url))
      })
      // A new URL prevents the successful image above from hiding a subsequent load error.
      failImages = true
      await page.route('**/*?handoff-check', route => route.fulfill({ status: 404, body: 'fixture image failure' }))
      await pick(candidates[0].id)
      await page.waitForFunction(() => document.querySelector('#heroWall').complete && document.querySelector('#heroWall').naturalWidth === 0)
      await page.waitForTimeout(1900)
      await check('failed wallpaper keeps the last loaded painting', async () => assert.equal(await visibleWall(), true))
      await page.screenshot({ path: join(out, 'wall-failed.png') })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await pick(defaultTheme.id)
      await page.waitForFunction(() => document.querySelector('#heroWall').naturalWidth > 0 && getComputedStyle(document.querySelector('#heroWall')).opacity === '1')
      await page.waitForTimeout(100)
      await check('reduced motion clears the old layer without a transition event', async () => assert.equal(await page.locator('.wall-under').count(), 0))
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      const button = page.locator('.ctas .btn.primary')
      await button.scrollIntoViewIfNeeded()
      await page.mouse.move(0, 0)
      await page.waitForTimeout(250)
      await page.evaluate(() => {
        window.__hoverSamples = new Promise(resolve => {
          const start = performance.now(), samples = []
          const tick = () => {
            samples.push(getComputedStyle(document.querySelector('.ctas .btn.primary')).filter)
            if (performance.now() - start < 600) requestAnimationFrame(tick); else resolve(samples)
          }
          tick()
        })
      })
      await button.hover()
      await check('primary button brightness changes gradually', async () => {
        const samples = await page.evaluate(() => window.__hoverSamples)
        assert.ok(new Set(samples).size > 2, 'expected intermediate brightness values')
      })
      assert.deepEqual(failures, [])
    } finally {
      for (const route of held.keys()) await route.abort().catch(() => {})
      await context.close()
    }
  }
  assert.deepEqual(denied, [])
} finally {
  await writeFile(join(out, `${observe ? 'before' : 'after'}-report.json`), JSON.stringify({ snapshots, checks, denied }, null, 2))
  await browser?.close()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
