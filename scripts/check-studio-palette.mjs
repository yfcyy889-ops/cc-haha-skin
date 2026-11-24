// Browser verification for Studio 10-role palette, custom colour picker, and click-to-recolor (Task 4e).
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve, sep } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const site = join(root, 'dist/site')
const out = resolve(process.env.PALETTE_CHECK_OUT || join(root, 'dist/check-palette'))
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg',
}

const server = createServer((req, res) => {
  let file = resolve(site, '.' + decodeURIComponent(new URL(req.url, 'http://local').pathname))
  if (file !== site && !file.startsWith(site + sep)) { res.writeHead(403).end(); return }
  if (!extname(file)) file = join(file, 'index.html')
  try {
    const bytes = readFileSync(file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(bytes)
  } catch { res.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`

let browser
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', acceptDownloads: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  mkdirSync(out, { recursive: true })

  await page.goto(base + '/studio/?lang=zh')
  await page.waitForURL(/draft=/)
  await page.waitForSelector('#profileCategories button')

  // 1. Verify zero native <input type="color"> across all studio tabs (including primary + second effects and advanced tokens).
  assert.equal(await page.locator('input[type="color"]').count(), 0, 'basic tab has no native color input')
  await page.locator('.ptabs [data-tab="decor"]').click()
  await page.locator('#fxKinds button[data-kind="petals"]').click()
  await page.locator('#fxSecondToggle').click()
  await page.locator('#fx2Kinds button[data-kind="stars"]').click()
  assert.equal(await page.locator('input[type="color"]').count(), 0, 'decor tab has no native color input')
  await page.locator('.ptabs [data-tab="adv"]').click()
  await page.waitForSelector('#tokens .tok')
  assert.equal(await page.locator('input[type="color"]').count(), 0, 'advanced tab has no native color input')

  // 2. Palette roles in "细调" (more) tab: 10 roles, folded hue/chroma sliders, exact HEX + readability refresh + Undo.
  await page.locator('.ptabs [data-tab="more"]').click()
  await page.waitForSelector('#rolePalette .role-card')
  assert.equal(await page.locator('#rolePalette .role-card').count(), 10, '10 palette roles rendered')
  assert.equal(await page.locator('#hslFold').evaluate(el => el.open), false, 'hue/chroma fold starts collapsed')

  // Switch to light mode to ensure bright yellow accent fails readability cleanly.
  await page.locator('#vLight').click()
  const origAc = (await page.locator('#cc').evaluate(el => el.style.getPropertyValue('--cc-ac').trim())).toUpperCase()
  const acSwatch = page.locator('.role-card[data-role="ac"] .role-swatch')
  await acSwatch.click()
  await page.waitForSelector('#colorPickerPopover:not([hidden])')
  await page.screenshot({ path: join(out, 'palette-picker-zh-1440.png') })

  await page.locator('#cpHex').fill('#FFEB3B')
  await page.locator('#cpHex').press('Enter')
  const pickedAc = (await page.locator('#cc').evaluate(el => el.style.getPropertyValue('--cc-ac').trim())).toUpperCase()
  assert.equal(pickedAc, '#FFEB3B', 'chosen accent hex is applied verbatim to --cc-ac')
  assert.equal(await page.locator('#readBadge').getAttribute('data-state'), 'bad', 'readability badge refreshes to bad on low contrast')
  assert.equal(await page.locator('.role-card[data-role="ac"] .role-warn').isVisible(), true, 'failing role shows inline warning & fix button')

  // Close picker with Escape and test Ctrl+Z Undo.
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#colorPickerPopover').isVisible(), false, 'Escape closes picker')
  await page.keyboard.press('Control+z')
  const afterUndo = (await page.locator('#cc').evaluate(el => el.style.getPropertyValue('--cc-ac').trim())).toUpperCase()
  assert.equal(afterUndo, origAc, 'Ctrl+Z reverts accent role change in one step')

  // 3. Apply a crisp exact hex, export .zip, switch away, re-import .zip, and verify exact hex round-trip.
  const exactHex = '#2A5D8F'
  await acSwatch.click()
  await page.waitForSelector('#colorPickerPopover:not([hidden])')
  await page.locator('#cpHex').fill(exactHex)
  await page.locator('#cpHex').press('Enter')
  await page.keyboard.press('Escape')
  assert.equal((await page.locator('#cc').evaluate(el => el.style.getPropertyValue('--cc-ac').trim())).toUpperCase(), exactHex)

  await page.locator('.ptabs [data-tab="out"]').click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#dlZip').click(),
  ])
  const zipPath = join(out, 'palette-roundtrip.zip')
  await download.saveAs(zipPath)
  assert.ok(readFileSync(zipPath).length > 500, 'exported theme pack zip is non-empty')

  // Switch template to change colours, then import exported zip and confirm exact hex returns.
  await page.locator('.ptabs [data-tab="basic"]').click()
  await page.locator('#tpls button[data-tpl="sunset"]').click()
  await page.locator('#vLight').click()
  assert.notEqual((await page.locator('#cc').evaluate(el => el.style.getPropertyValue('--cc-ac').trim())).toUpperCase(), exactHex)

  await page.locator('.ptabs [data-tab="out"]').click()
  await page.locator('#zipFile').setInputFiles(zipPath)
  await page.waitForFunction(expected => document.querySelector('#cc')?.style.getPropertyValue('--cc-ac').trim().toUpperCase() === expected, exactHex)

  // 4. Click-to-recolor toggle on Studio preview.
  assert.equal(await page.locator('#pickPreviewToggle').getAttribute('aria-pressed'), 'true', 'click-to-recolor defaults to on')
  await page.locator('.scenes button[data-scene="chat"]').click()
  const sendBtn = page.locator('#cc .cc-scene[data-scene="chat"] .cc-send')
  await sendBtn.click()
  await page.waitForSelector('#colorPickerPopover:not([hidden])')
  assert.match(await page.locator('#cpTitle').textContent(), /--cc-ac/, 'clicking send button opens accent picker')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#colorPickerPopover').isVisible(), false)

  await page.locator('#pickPreviewToggle').click()
  assert.equal(await page.locator('#pickPreviewToggle').getAttribute('aria-pressed'), 'false')
  await sendBtn.click()
  assert.equal(await page.locator('#colorPickerPopover').isVisible(), false, 'clicking preview does nothing when toggle is off')
  await page.locator('#pickPreviewToggle').click()

  // 5. Full keyboard flow: open swatch with Enter, adjust SV square and Hue strip with Arrow keys, Escape closes and restores focus.
  await page.locator('.ptabs [data-tab="more"]').click()
  await acSwatch.focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('#colorPickerPopover:not([hidden])')
  const beforeKey = (await page.locator('#cc').evaluate(el => el.style.getPropertyValue('--cc-ac').trim())).toUpperCase()
  await page.locator('#cpSv').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  await page.locator('#cpHue').focus()
  await page.keyboard.press('Shift+ArrowRight')
  const afterKey = (await page.locator('#cc').evaluate(el => el.style.getPropertyValue('--cc-ac').trim())).toUpperCase()
  assert.notEqual(afterKey, beforeKey, 'keyboard arrow keys on SV square and hue strip update --cc-ac')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#colorPickerPopover').isVisible(), false)
  assert.equal(await acSwatch.evaluate(el => el === document.activeElement), true, 'Escape restores focus to the trigger swatch')

  // 6. Responsive 1440 / 1024 / 390 zero horizontal overflow & bilingual i18n check (zh + en).
  for (const lang of ['zh', 'en']) {
    for (const [width, height] of [[1440, 1000], [1024, 768], [390, 844]]) {
      await page.setViewportSize({ width, height })
      await page.goto(`${base}/studio/?lang=${lang}`)
      await page.waitForSelector('#profileCategories button')
      await page.locator('.ptabs [data-tab="more"]').click()
      await page.waitForSelector('#rolePalette .role-card')
      const sw = page.locator('.role-card[data-role="ac"] .role-swatch')
      await sw.scrollIntoViewIfNeeded()
      await sw.click()
      await page.waitForSelector('#colorPickerPopover:not([hidden])')
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
      assert.equal(overflow, true, `${lang} ${width}px has no horizontal overflow`)
      const box = await page.locator('#colorPickerPopover').boundingBox()
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `${lang} ${width}px picker popover fits inside viewport`)
      if (lang === 'en') {
        const text = (await page.locator('body').innerText()).replaceAll('中文', '')
        assert.deepEqual(text.match(/[^\n]{0,18}[㐀-鿿][^\n]{0,18}/g) || [], [], `en ${width}px studio palette has no untranslated Chinese`)
      }
      if (width === 390) await page.screenshot({ path: join(out, `palette-${lang}-390.png`) })
      await page.keyboard.press('Escape')
    }
  }

  assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`)
  console.log(`Studio 10-role palette, custom picker, click-to-recolor, undo, zip round-trip, keyboard, bilingual & 1440/1024/390 checks passed; screenshots -> ${out}`)
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
