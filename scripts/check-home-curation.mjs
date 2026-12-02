// Read-only fixture server and isolated browser; never opens the installed app.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { launchOptions, loadPlaywright } from './lib/playwright.mjs'

const root = resolve(import.meta.dirname, '..'), built = join(root, 'dist/site')
const out = resolve(process.env.HOME_CURATION_CHECK_OUT || join(root, 'dist/check-home-curation'))
const { chromium } = loadPlaywright(root)
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }
const denied = [], errors = [], checks = []
const server = createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) { denied.push(req.url); res.writeHead(405).end(); return }
    const pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname)
    if (pathname === '/api/health') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, github: false })); return }
    if (pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ user: null, themes: [], total: 0 })); return }
    let file = resolve(built, '.' + pathname)
    if (file !== built && !file.startsWith(built + sep)) { res.writeHead(403).end(); return }
    if (!extname(file)) file = join(file, 'index.html')
    let body
    // Source assets can be reviewed without rebuilding while another worker
    // owns the build. Compiled engine and catalog still come from dist/site.
    if (pathname === '/' || pathname.startsWith('/assets/') || pathname.startsWith('/shared/')) {
      try { body = await readFile(pathname === '/' ? join(root, 'apps/web/index.html') : resolve(root, 'apps/web', '.' + pathname)) } catch { /* generated assets */ }
    }
    body ??= await readFile(file)
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' }).end(body)
  } catch { res.writeHead(404).end() }
})
await mkdir(out, { recursive: true })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
const catalog = JSON.parse(await readFile(join(built, 'data/catalog.json'), 'utf8'))
const official = catalog.themes.filter(entry => entry.kind === 'official')
let browser
async function check(name, action) { await action(); checks.push(name); console.log(`PASS ${name}`) }
async function mountCompare(page) {
  await page.waitForSelector('#compareMake')
  await page.locator('#styleCompare').scrollIntoViewIfNeeded()
  await page.waitForSelector('#styleCompare[data-compare-ready="true"]')
}
try {
  browser = await chromium.launch(launchOptions())
  for (const mode of ['desktop-zh', 'mobile-en', 'dark', 'forced-colors']) {
    const context = await browser.newContext({ viewport: mode === 'mobile-en' ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, reducedMotion: 'reduce', colorScheme: mode === 'dark' ? 'dark' : 'light', forcedColors: mode === 'forced-colors' ? 'active' : 'none' })
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (!['GET', 'HEAD'].includes(route.request().method()) || !['data:', 'blob:'].includes(url.protocol) && url.origin !== base) { denied.push(url.href); return route.abort() }
      return route.continue()
    })
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(`${mode}: ${error.message}`))
    await page.goto(base + (mode === 'mobile-en' ? '/?lang=en' : '/?lang=zh'))
    await page.waitForSelector('#frame[data-ready="true"]')
    await check(`${mode}: genre tabs select their panel by keyboard and preserve the palette controls`, async () => {
      const panel = page.getByRole('tabpanel', { name: mode === 'mobile-en' ? /Featured mix/ : /精选混排/ })
      assert.equal(await panel.locator('.illustrated-work').count(), 7)
      await page.locator('#genre-featured').focus()
      for (const [key, genre] of [['ArrowLeft', 'scifi'], ['ArrowRight', 'featured'], ['End', 'scifi'], ['Home', 'featured'], ['ArrowRight', 'scenery'], ['ArrowRight', 'palette']]) {
        await page.keyboard.press(key)
        const tab = page.locator(`#genre-${genre}`)
        assert.equal(await tab.evaluate(el => el === document.activeElement), true)
        assert.equal(await tab.getAttribute('aria-controls'), 'illustratedCollection')
        assert.equal(await tab.getAttribute('aria-selected'), 'true')
        assert.equal(await page.locator('#genreTabs [role="tab"][tabindex="0"]').count(), 1)
        assert.equal(await page.locator('#illustratedCollection').getAttribute('aria-labelledby'), `genre-${genre}`)
        assert.equal(await page.locator('#illustratedCollection .illustrated-work').count(), Number(await tab.locator('b').textContent()))
        if (genre === 'scenery') {
          assert.equal(await tab.locator('b').textContent(), '12')
          assert.equal(await page.locator('#illustratedCollection [data-illustrated="official-orbit"]').count(), 0)
        }
      }
      const plates = page.locator('#illustratedCollection .palette-plate')
      assert.ok(await plates.count() > 0)
      assert.ok(await plates.evaluateAll(nodes => nodes.every(plate => {
        const dot = plate.querySelector('.pp-send').getBoundingClientRect()
        const badge = plate.nextElementSibling.getBoundingClientRect()
        return dot.width > 0 && dot.height > 0 && dot.bottom <= badge.top
      })))
    })
    await check(`${mode}: all catalog themes, illustrated links and images`, async () => {
      assert.equal(await page.locator('#picker .pick').count(), official.length)
      const expectedHero = mode === 'dark' ? 'official-astral' : 'official-vermilion'
      assert.equal(await page.locator('#heroMake').evaluate(el => new URL(el.href).searchParams.get('theme')), expectedHero)
      await page.locator('#genre-acg').focus()
      await page.keyboard.press('Enter')
      const illustrated = page.locator('#illustratedCollection .illustrated-work')
      const acg = ['vermilion', 'skyport', 'claudette', 'whitedragon', 'whale', 'hakimi', 'deskcats', 'astral', 'sakura', 'tactical', 'celadon', 'neonstreet', 'rooftop', 'flowerfield'].map(name => 'official-' + name)
      assert.deepEqual((await illustrated.evaluateAll(cards => cards.map(card => card.dataset.illustrated))).sort(), [...acg].sort())
      for (const id of acg) {
        const card = page.locator(`[data-illustrated="${id}"]`)
        await card.scrollIntoViewIfNeeded()
        await card.locator('img').evaluate(img => img.decode())
        assert.equal(await card.locator('.illustrated-shot').evaluate(el => new URL(el.href).searchParams.get('id')), id)
      }
      for (const id of ['official-claudette', 'official-hakimi']) {
        const action = new URL(await page.locator(`[data-illustrated="${id}"] .work-create`).evaluate(el => el.href))
        assert.equal(action.pathname, '/theme/')
        assert.equal(action.searchParams.get('id'), id)
      }
      for (const id of ['official-astral', 'official-sakura']) {
        const card = page.locator(`[data-illustrated="${id}"]`)
        assert.equal(await card.locator('.work-create').evaluate(el => new URL(el.href).searchParams.get('theme')), id)
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
      assert.deepEqual(await page.evaluate(() => [...window.__i18nMissing]), [])
    })
    await mountCompare(page)
    await check(`${mode}: detailed crops keep both sides aligned`, async () => {
      let previous
      for (const scene of ['home', 'chat', 'review']) {
        await page.locator('#compareScene').selectOption(scene)
        for (const detail of ['sidebar', 'composer', 'reading', 'whole']) {
          await page.locator(`[data-compare-detail="${detail}"]`).click()
          const transforms = await page.locator('#styleCompare .cc').evaluateAll(nodes => nodes.map(node => node.style.transform))
          assert.equal(transforms.length, 2); assert.equal(transforms[0], transforms[1])
          if (detail === 'whole' && previous) assert.notEqual(transforms[0], previous)
          previous = transforms[0]
          assert.equal(await page.locator(`[data-compare-detail="${detail}"]`).getAttribute('aria-pressed'), 'true')
        }
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    })
    await check(`${mode}: accessible slider keeps value and crop`, async () => {
      await page.locator('[data-compare-detail="composer"]').click()
      await page.locator('[data-compare-view="50"]').click()
      const transform = await page.locator('#compareAfter .cc').evaluate(el => el.style.transform)
      await page.locator('#compareHandle').focus()
      await page.keyboard.press('Shift+ArrowRight')
      assert.equal(await page.locator('#compareHandle').getAttribute('aria-valuenow'), '60')
      assert.equal(await page.locator('#compareSplit').inputValue(), '60')
      await page.keyboard.press('PageDown')
      assert.equal(await page.locator('#compareSplit').inputValue(), '50')
      assert.equal(await page.locator('#compareAfter .cc').evaluate(el => el.style.transform), transform)
      if (mode === 'mobile-en') await page.locator('#compareStage').screenshot({ path: join(out, 'mobile-en-composer-detail.png') })
      await page.locator('[data-compare-detail="whole"]').click()
    })
    await page.locator('#compareScene').selectOption('chat')
    await page.screenshot({ path: join(out, `${mode}-comparison.png`), fullPage: false })
    await page.evaluate(async () => {
      const images = [...document.images]
      images.forEach(image => { image.loading = 'eager' })
      await Promise.all(images.map(image => image.decode().catch(() => {})))
    })
    await page.evaluate(() => scrollTo(0, 0))
    await page.screenshot({ path: join(out, `${mode}-home.png`), fullPage: true })
    await context.close()
  }
  assert.deepEqual(errors, []); assert.deepEqual(denied, [])
  await writeFile(join(out, 'report.json'), JSON.stringify({ at: new Date().toISOString(), checks, errors, denied }, null, 2))
  console.log(`Home curation: ${checks.length} checks passed. ${out}`)
} finally { await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
