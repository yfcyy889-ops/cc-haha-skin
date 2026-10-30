// Reuses an already built site. Isolated Chromium, never the user's cc-haha.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve, sep } from 'node:path'
import { UI_PROFILE_GROUPS } from '../packages/engine/src/profiles.ts'
import { readZip } from '../packages/engine/src/pack.ts'
import { readThemePack } from '../packages/engine/src/theme-file.ts'

const root = resolve(import.meta.dirname, '..'), site = join(root, 'dist/site')
const out = resolve(process.env.STYLE_CHECK_OUT || join(root, 'dist/check-styles'))
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.zip': 'application/zip', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.jpg': 'image/jpeg' }
const server = createServer((req, res) => {
  const path = resolve(site, '.' + decodeURIComponent(new URL(req.url, 'http://local').pathname))
  if (path !== site && !path.startsWith(site + sep)) { res.writeHead(403).end(); return }
  let file = path
  if (!extname(file)) file = req.url.split('?')[0].endsWith('/') ? join(file, 'index.html') : file
  try { const bytes = readFileSync(file); res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/json' }).end(bytes) }
  catch { res.writeHead(404).end('Not found') }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
let browser
try {
  browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', acceptDownloads: true })
  const page = await context.newPage(), errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(base + '/studio/?lang=zh')
  await page.waitForSelector('#profileCategories button')
  mkdirSync(out, { recursive: true })
  for (const group of UI_PROFILE_GROUPS) {
    await page.locator(`[data-profile-group="${group.id}"]`).click()
    assert.equal(await page.locator('#profileVariants button').count(), 2)
    for (const profile of group.profiles) {
      await page.locator(`#profileVariants [data-profile="${profile.id}"]`).click()
      assert.equal(await page.locator('#stage .cc').getAttribute('data-profile'), profile.id)
      const shape = await page.locator('#stage .cc-comp').first().evaluate(el => { const s = getComputedStyle(el); return { radius: s.borderRadius, shadow: s.boxShadow, border: s.borderBottomStyle } })
      if (profile.id === 'paper') assert.equal(shape.border, 'double')
      if (profile.id === 'terminal') assert.equal(shape.radius, '4px')
      await page.screenshot({ path: join(out, `studio-${profile.id}-zh.png`) })
    }
  }
  // Representative compositions use existing official art; these are studio
  // previews, not screenshots from the user's cc-haha installation.
  for (const [group, profile, template, mode] of [['modern', 'glass', 'aurora', 'Dark'], ['classic', 'paper', 'ink', 'Light'], ['digital', 'neon', 'stardust', 'Dark']]) {
    await page.locator(`.tpl[data-tpl="${template}"]`).click()
    await page.locator(`#v${mode}`).click()
    await page.locator('.scenes [data-scene="home"]').click()
    await page.locator(`[data-profile-group="${group}"]`).click()
    await page.locator(`#profileVariants [data-profile="${profile}"]`).click()
    await page.screenshot({ path: join(out, `studio-${profile}-home-zh.png`) })
  }
  await page.locator('.tpl[data-tpl="dawn"]').click()
  await page.locator('#vLight').click()
  await page.locator('.scenes [data-scene="chat"]').click()
  // A numeric DIY value must alter the actual rendered control.
  for (const [group, profile] of [['organic', 'natural'], ['digital', 'terminal']]) {
    await page.locator(`[data-profile-group="${group}"]`).click()
    await page.locator(`#profileVariants [data-profile="${profile}"]`).click()
    await page.locator('.ptabs [data-tab="more"]').click()
    const radii = []
    for (const value of ['0.4', '1.6']) {
      await page.locator('#radius').evaluate((el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })) }, value)
      radii.push(await page.locator('#stage .cc-comp').first().evaluate(el => getComputedStyle(el).borderRadius))
    }
    assert.notEqual(radii[0], radii[1], `${profile} actually responds to radius DIY`)
    await page.locator('.ptabs [data-tab="basic"]').click()
  }
  for (const [group, profile] of [['modern', 'glass'], ['digital', 'neon']]) {
    await page.locator(`[data-profile-group="${group}"]`).click()
    await page.locator(`#profileVariants [data-profile="${profile}"]`).click()
    await page.locator('.ptabs [data-tab="more"]').click()
    const shadows = []
    for (const value of ['0', '1']) {
      await page.locator('#glow').evaluate((el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })) }, value)
      shadows.push(await page.locator('#stage .cc-comp').first().evaluate(el => getComputedStyle(el).boxShadow))
    }
    assert.notEqual(shadows[0], shadows[1], `${profile} actually responds to glow DIY`)
    await page.locator('.ptabs [data-tab="basic"]').click()
  }
  await page.locator('[data-profile-group="digital"]').click()
  await page.locator('#profileVariants [data-profile="neon"]').click()
  // Choosing a language is a starting point, not a lock on DIY controls.
  await page.locator('.ptabs [data-tab="more"]').click()
  await page.locator('#bubbleSeg [data-bubble="accent"]').click()
  await page.locator('#glow').evaluate(el => { el.value = '0.45'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })) })
  assert.equal(await page.locator('#stage .cc').getAttribute('data-profile'), 'neon')
  assert.equal(await page.locator('#stage .cc').getAttribute('data-bubble'), 'accent')
  // Read back the asynchronous save explicitly before leaving the page.
  await page.evaluate(async () => {
    const d = await import('/shared/drafts.js'), id = new URLSearchParams(location.search).get('draft')
    for (let i = 0; i < 100; i++) {
      const rec = id && await d.getDraft(id)
      if (rec?.state.style.profile === 'neon' && rec.state.style.bubble === 'accent' && rec.state.style.glow === 0.45) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw new Error('DIY changes were not saved to the draft')
  }).catch(async error => {
    console.error(await page.evaluate(async () => { const d = await import('/shared/drafts.js'); return { save: document.querySelector('#saveState').textContent, profile: document.querySelector('#cc').dataset.profile, drafts: (await d.listDrafts()).map(x => ({ id: x.id, style: x.state.style })) } }), errors)
    throw error
  })
  await page.reload()
  // The controls render before the asynchronous IndexedDB draft is restored.
  await page.waitForFunction(() => document.querySelector('#stage .cc')?.dataset.profile === 'neon', null, { timeout: 10000 }).catch(async error => {
    console.error(await page.evaluate(async () => {
      const d = await import('/shared/drafts.js'), id = new URLSearchParams(location.search).get('draft')
      return { url: location.href, profile: document.querySelector('#stage .cc')?.dataset.profile, drafts: (await d.listDrafts()).map(x => ({ id: x.id, state: x.state })), toast: document.querySelector('#toast')?.textContent }
    }), errors)
    throw error
  })
  assert.equal(await page.locator('#stage .cc').getAttribute('data-profile'), 'neon')
  assert.equal(await page.locator('#stage .cc').getAttribute('data-bubble'), 'accent', 'draft retains DIY bubble')
  await page.locator('.ptabs [data-tab="out"]').click()
  const downloadPromise = page.waitForEvent('download')
  await page.locator('#dlZip').click()
  const download = await downloadPromise, zip = join(out, 'diy-profile-test.zip')
  await download.saveAs(zip)
  const packed = await readThemePack(await readZip(readFileSync(zip)))
  assert.equal(packed.design.style.profile, 'neon')
  assert.equal(packed.design.style.bubble, 'accent'); assert.equal(packed.design.style.glow, 0.45)
  assert.equal(packed.design.style.customize.bubble, true)
  await page.locator('.ptabs [data-tab="basic"]').click()
  await page.locator('[data-profile-group="minimal"]').click()
  assert.equal(await page.locator('#stage .cc').getAttribute('data-profile'), 'quiet')
  await page.locator('#zipFile').setInputFiles(zip)
  await page.waitForFunction(() => document.querySelector('#stage .cc')?.dataset.profile === 'neon' && document.querySelector('#stage .cc')?.dataset.bubble === 'accent')
  assert.equal(await page.locator('#stage .cc').getAttribute('data-profile'), 'neon')
  await page.goto(base + '/themes/?lang=zh')
  await page.waitForSelector('#cards .card')
  const catalog = JSON.parse(readFileSync(join(site, 'data/catalog.json'), 'utf8'))
  for (const group of UI_PROFILE_GROUPS) {
    await page.locator('#styleCategory').selectOption(group.id)
    const expected = catalog.themes.filter(e => group.profiles.some(p => p.id === e.style?.profile)).length
    assert.equal(await page.locator('#cards .card').count(), expected)
    if (!expected) assert.equal(await page.locator('#empty').isVisible(), true)
  }
  await page.goto(base + '/studio/?lang=en'); await page.waitForSelector('#profileCategories button')
  assert.equal(await page.locator('#profileCategories button').count(), 6)
  assert.doesNotMatch(await page.locator('.interface-profiles').innerText(), /[㐀-鿿]/)
  await page.screenshot({ path: join(out, 'studio-styles-en.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal overflow at 390px')
  assert.deepEqual(errors, [])
  console.log(`6 categories / 12 design languages, DIY draft/export/reimport, honest gallery filters and English passed; screenshots → ${out}`)
} finally {
  await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
}
