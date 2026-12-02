// Actual browser checks against a prebuilt site, never the user's cc-haha.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve, sep } from 'node:path'
const root = resolve(import.meta.dirname, '..'), site = join(root, 'dist/site')
const out = resolve(process.env.WORKBENCH_CHECK_OUT || join(root, 'dist/check-workbench'))
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' }
const server = createServer((req, res) => {
  let file = resolve(site, '.' + decodeURIComponent(new URL(req.url, 'http://local').pathname))
  if (file !== site && !file.startsWith(site + sep)) { res.writeHead(403).end(); return }
  if (!extname(file)) file = join(file, 'index.html')
  try { const bytes = readFileSync(file); res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/json' }).end(bytes) }
  catch { res.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
let browser
try {
  browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' }), errors = []
  page.on('pageerror', e => errors.push(e.message)); mkdirSync(out, { recursive: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + '/?lang=en#ai-mcp')
  const homeBuilder = page.locator('#homeMcpBuilder')
  await homeBuilder.locator('[data-preview-camera]').scrollIntoViewIfNeeded()
  await homeBuilder.locator('[data-preview-ready="true"]').waitFor({ state: 'attached' })
  for (const preset of ['cyber-study', 'cat-cafe']) {
    await homeBuilder.locator(`[data-preset="${preset}"]`).click()
    for (const [part, previous, initial] of [['frame', 'wallpaper', true], ['sticker', 'particles', preset === 'cat-cafe']]) {
      const checkbox = homeBuilder.locator(`input[type="checkbox"][data-preview-target="${part}"]`)
      await homeBuilder.locator(`input[type="checkbox"][data-preview-target="${previous}"]`).focus()
      assert.equal(await checkbox.isChecked(), initial)
      for (const checked of [!initial, initial]) {
        // Focusing a different part used to shift the checkbox between pointer down and up.
        await checkbox.click({ delay: 60 })
        assert.equal(await checkbox.isChecked(), checked, `390px English ${preset} ${part}: pointer must toggle once`)
        await page.waitForFunction(({ part, checked }) => {
          const preview = document.querySelector('#homeMcpBuilder .cc')
          const sticker = preview.querySelector('.cc-stk-front img')
          const painted = part === 'frame'
            ? getComputedStyle(preview.querySelector('.cc-home .cc-comp'), '::after').borderImageSource !== 'none'
            : Boolean(sticker?.naturalWidth && Number(getComputedStyle(sticker).opacity) > 0)
          return painted === checked
        }, { part, checked }, { timeout: 5000 })
      }
    }
  }
  const builder = page.locator('#helpMcpBuilder')
  const quickCopy = builder.locator('[data-mcp-builder-quick-copy]')
  const firstPreset = builder.locator('[data-preset]').first()
  const visibleAndUncovered = locator => locator.evaluate(el => {
    const rect = el.getBoundingClientRect()
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
    return rect.width > 0 && rect.height > 0 && el.contains(document.elementFromPoint(x, y))
  })
  for (const [width, lang] of [[320, 'en'], [390, 'zh'], [1440, 'zh']]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(base + '/help/?lang=' + lang)
    await quickCopy.waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await builder.evaluate(el => Boolean(el.compareDocumentPosition(document.querySelector('#make')) & Node.DOCUMENT_POSITION_FOLLOWING)),
      'the interactive builder precedes the theme-making guide')
    assert.ok(await visibleAndUncovered(firstPreset), width + 'px: a preset is directly accessible on the first screen')
    assert.ok(await visibleAndUncovered(quickCopy), width + 'px: quick copy is directly accessible on the first screen')
    await page.screenshot({ path: join(out, `help-first-screen-${lang}-${width}.png`) })
  }
  // Read Chromium's painted pseudo-element box: the custom frame has no DOM element.
  for (const [width, lang] of [[320, 'en'], [390, 'zh'], [1440, 'zh']]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(base + '/help/?lang=' + lang + '#helpMcpBuilder')
    await builder.locator('[data-mcp-builder]').waitFor()
    await page.evaluate(() => document.fonts.ready)
    const landing = await builder.evaluate(el => ({
      top: el.getBoundingClientRect().top,
      nav: document.querySelector('[data-site-top]').getBoundingClientRect().bottom,
    }))
    assert.ok(landing.top >= landing.nav - 1 && landing.top < 240,
      width + 'px: shared link must land on the visible builder heading ' + JSON.stringify(landing))
  }
  await builder.locator('[data-preview-camera]').scrollIntoViewIfNeeded()
  await builder.locator('[data-preview-ready="true"]').waitFor({ state: 'attached' })
  const frameToggle = builder.locator('input[type="checkbox"][data-preview-target="frame"]')
  await frameToggle.uncheck()
  await frameToggle.check()
  await builder.locator('input[type="text"][data-preview-target="frame"]').fill('青瓷回纹')
  const cdp = await page.context().newCDPSession(page)
  const assertComposerFrame = async (scope, mode) => {
    const { root } = await cdp.send('DOM.getDocument')
    const query = async selector => (await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: scope + ' ' + selector })).nodeId
    const composer = await query('.cc-home .cc-comp')
    const win = await query('.cc')
    const { node } = await cdp.send('DOM.describeNode', { nodeId: composer, depth: 1 })
    const frame = node.pseudoElements?.find(pseudo => pseudo.pseudoType === 'after')
    assert.ok(frame, mode + ': expected the painted nine-slice border on the real composer')
    const image = await page.locator(scope + ' .cc-home .cc-comp').evaluate(el => getComputedStyle(el, '::after').borderImageSource)
    assert.notEqual(image, 'none', mode + ': nine-slice border has an image')
    const edges = async target => {
      const { model } = await cdp.send('DOM.getBoxModel', target)
      const [left, top, right, , , bottom] = model.border
      return [top, right, bottom, left]
    }
    const [painted, input, windowBox] = await Promise.all([edges({ backendNodeId: frame.backendNodeId }), edges({ nodeId: composer }), edges({ nodeId: win })])
    const gaps = box => painted.map((edge, i) => +(edge - box[i]).toFixed(2))
    const inputGaps = gaps(input), windowGaps = gaps(windowBox)
    const offsets = `top/right/bottom/left offsets in px: composer [${inputGaps}], window [${windowGaps}]`
    assert.ok(inputGaps.every(gap => Math.abs(gap) <= 2) && windowGaps.some(gap => Math.abs(gap) > 2),
      `${mode}: custom frame must follow the composer (${offsets})`)
    console.log(`  ✓ ${mode}: custom composer border (${offsets})`)
  }
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 })
    await assertComposerFrame('#helpMcpBuilder .mcp-demo', `${width}px inline`)
    await builder.locator('[data-preview-expand]').click()
    await assertComposerFrame('#helpMcpBuilder dialog:modal', `${width}px enlarged`)
    if (width === 390) {
      const dialog = builder.locator('dialog:modal')
      const camera = dialog.locator('[data-preview-camera]')
      const fits = () => camera.evaluate(el => el.clientWidth <= el.parentElement.clientWidth + 1)
      assert.ok(await fits(), 'narrow dialog starts with both edges visible')
      await dialog.locator('[data-preview-magnify]').click()
      assert.equal(await fits(), false, 'magnification allows horizontal inspection')
      await dialog.locator('[data-preview-magnify]').click()
      assert.ok(await fits(), 'fit to width restores the entire frame')
    }
    await builder.locator('dialog:modal [data-preview-close]').click()
  }
  await cdp.detach()
  const demo = builder.locator('[data-mcp-preview]')
  const world = demo.locator('[data-preview-world]')
  const formChecks = builder.locator('input[type="checkbox"][data-preview-target]')
  const checkboxFor = part => builder.locator(`input[type="checkbox"][data-preview-target="${part}"]`)
  const wallToggle = checkboxFor('wallpaper')
  const outline = demo.locator('[data-preview-wall-outline]')
  const output = builder.locator('[data-mcp-builder-output]')
  const wallpaperField = builder.locator('input[type="text"][data-preview-target="wallpaper"]')
  const remixField = builder.locator('input[placeholder="official-bamboo"]')
  const frameField = builder.locator('input[type="text"][data-preview-target="frame"]')
  const returnMain = builder.locator('[data-preview-return-main]')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
  for (const [width, lang] of [[390, 'zh'], [1440, 'en']]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(base + '/help/?lang=' + lang + '#helpMcpBuilder')
    await firstPreset.waitFor()
    assert.deepEqual(await formChecks.evaluateAll(nodes => nodes.map(el => el.dataset.previewTarget)),
      ['wallpaper', 'frame', 'particles', 'sticker'])
    for (const preset of await builder.locator('[data-preset]').all()) {
      await preset.click()
      assert.equal(await builder.locator('[data-preview-target="pet"], [data-preview-part="pet"]').count(), 0)
      const prompt = await output.textContent()
      assert.doesNotMatch(prompt, /install_theme_pet|petImagePath|petName|assetType: "pet"|desktop pet|桌宠/i)
      if (await preset.getAttribute('data-preset') === 'cat-cafe') {
        assert.ok(await checkboxFor('sticker').isChecked())
        assert.match(prompt, /assetType: "sticker"/)
        if (lang === 'zh') await builder.locator('.mcp-b-assets').screenshot({ path: join(out, 'theme-assets-zh.png') })
      }
    }
    await builder.locator('[data-preset="cyber-study"]').click()
    const wallText = lang === 'zh' ? '雪夜车站，左侧站牌亮着蓝灯' : 'A snowy station, with a blue sign on the left'
    await wallpaperField.fill(wallText)
    assert.ok((await output.textContent()).includes(wallText), 'the new-theme prompt contains the wallpaper description')
    await remixField.fill('official-bamboo')
    assert.ok((await output.textContent()).includes('backgroundPath') && (await output.textContent()).includes(wallText),
      'custom wallpaper replaces the inherited wallpaper when remixing')
    await wallToggle.uncheck()
    assert.equal(await wallpaperField.isDisabled(), true)
    assert.ok(!(await output.textContent()).includes(wallText) && (await output.textContent()).includes('clearBackground: true'))
    await wallToggle.check()
    assert.equal(await wallpaperField.inputValue(), wallText)
    await wallpaperField.fill('')
    assert.ok(!(await output.textContent()).includes('backgroundPath') && !(await output.textContent()).includes('clearBackground'),
      'a remix without a new description inherits the original wallpaper')
    await wallpaperField.fill(wallText)
    await frameField.fill(lang === 'zh' ? '细金线梅花' : 'Plum blossom in fine gold lines')
    const prompt = await output.textContent()
    assert.equal(await demo.getAttribute('data-view'), 'detail')
    assert.ok(await visibleAndUncovered(returnMain), width + 'px: the return button is reachable while editing the frame')
    await page.screenshot({ path: join(out, 'wallpaper-field-and-main-control-' + width + '.png') })
    await returnMain.click()
    assert.equal(await demo.getAttribute('data-view'), 'overview')
    await page.waitForFunction(() => {
      const camera = document.querySelector('#helpMcpBuilder [data-preview-camera]')
      const r = camera.getBoundingClientRect()
      return camera.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })
    assert.equal(await frameToggle.isChecked(), true)
    assert.equal(await output.textContent(), prompt)
    for (const scope of [demo, demo.locator('dialog:modal')]) {
      if (scope !== demo) await demo.locator('[data-preview-expand]').click()
      const viewButton = scope.locator('[data-preview-overview]')
      await viewButton.click()
      assert.equal(await demo.getAttribute('data-view'), 'detail')
      await viewButton.click()
      assert.equal(await demo.getAttribute('data-view'), 'overview')
      assert.equal(await output.textContent(), prompt)
      if (scope !== demo) await scope.locator('[data-preview-close]').click()
    }
    for (const copy of [quickCopy, builder.locator('[data-mcp-builder-copy]')]) {
      await page.evaluate(() => navigator.clipboard.writeText(''))
      await copy.click()
      await page.waitForFunction(async expected =>
        (await navigator.clipboard.readText()).replace(/\r\n/g, '\n') === expected, prompt, { timeout: 5000 })
    }
  }
  await builder.locator('[data-preset="cat-cafe"]').click()
  for (const [part, input] of [['wallpaper', 'pointer'], ['frame', 'label'], ['particles', 'keyboard'], ['sticker', 'pointer']]) {
    const checkbox = checkboxFor(part)
    const toggle = () => input === 'keyboard' ? checkbox.press('Space')
      : input === 'label' ? checkbox.locator('..').locator('span').click() : checkbox.click()
    const original = await output.textContent()
    await toggle()
    assert.equal(await checkbox.isChecked(), false, part + ' is disabled in the form')
    assert.equal(await demo.getAttribute('data-view'), 'overview', part + ' returns to the main window')
    assert.equal(await formChecks.evaluateAll(nodes => nodes.filter(el => el.checked).length), 3)
    assert.equal(await outline.isVisible(), false)
    await toggle()
    assert.equal(await checkbox.isChecked(), true)
    assert.equal(await demo.getAttribute('data-active'), part)
    assert.equal(await demo.getAttribute('data-view'), 'detail', part + ' is inspected after enabling')
    const position = await world.getAttribute('data-focus-box')
    for (const side of ['before', 'after']) {
      await demo.locator(`[data-preview-compare="${side}"]`).click()
      assert.equal(await demo.getAttribute('data-view'), 'detail')
      assert.equal(await world.getAttribute('data-focus-box'), position, 'comparison keeps the camera on ' + part)
      assert.equal(await checkbox.isChecked(), true)
      assert.equal(await output.textContent(), original)
    }
  }

  // The renderer extends the wall beyond the clipped desktop window to support motion.
  await builder.locator('[data-preset="cyber-study"]').click()
  await wallToggle.uncheck()
  await wallToggle.check()
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 })
    for (const expanded of [false, true]) {
      if (expanded) await demo.locator('[data-preview-expand]').click()
      await outline.waitFor()
      const geometry = await demo.evaluate(el => {
        const rect = selector => el.querySelector(selector).getBoundingClientRect()
        const wall = rect('.cc-wall'), clip = rect('.cc'), box = rect('[data-preview-wall-outline]'), camera = rect('[data-preview-camera]')
        const expected = [Math.max(wall.left, clip.left), Math.max(wall.top, clip.top), Math.min(wall.right, clip.right), Math.min(wall.bottom, clip.bottom)]
        return {
          edges: [box.left, box.top, box.right, box.bottom].map((edge, i) => edge - expected[i]),
          visible: box.width > 0 && box.height > 0 && box.left >= camera.left - 2 && box.top >= camera.top - 2 && box.right <= camera.right + 2 && box.bottom <= camera.bottom + 2,
        }
      })
      assert.ok(geometry.visible && geometry.edges.every(delta => Math.abs(delta) <= 2), `${width}px wallpaper frame, expanded=${expanded}: ${JSON.stringify(geometry)}`)
      const surface = expanded ? demo.locator('dialog:modal') : demo
      await surface.screenshot({ path: join(out, `wallpaper-bounds-${width}-${expanded ? 'expanded' : 'inline'}.png`) })
      if (expanded) await surface.locator('[data-preview-close]').click()
    }
  }
  await builder.locator('input[placeholder="official-bamboo"]').fill('private-missing-theme')
  await wallToggle.uncheck()
  await wallToggle.check()
  assert.equal(await demo.getAttribute('data-wallpaper-state'), 'unavailable')
  assert.equal(await outline.isVisible(), false, 'unavailable source wallpaper has no rendered boundary')
  await page.goto(base + '/?lang=zh'); await page.waitForSelector('#picker .pick')
  await page.screenshot({ path: join(out, 'home-viewport-zh.png') })
  await page.screenshot({ path: join(out, 'home-zh.png'), fullPage: true })
  assert.equal(await page.locator('#heroDark').count(), 1, 'homepage offers an explicit live appearance control')
  await page.locator('#heroLight').click()
  const light = await page.locator('#frame .cc').evaluate(el => el.style.getPropertyValue('--cc-bg'))
  await page.locator('#heroDark').click()
  assert.notEqual(await page.locator('#frame .cc').evaluate(el => el.style.getPropertyValue('--cc-bg')), light)
  assert.equal(await page.locator('#heroScenes').count(), 1, 'homepage offers scene preview controls')
  await page.locator('#heroScenes [data-scene="chat"]').click()
  assert.equal(await page.locator('#frame .cc').getAttribute('data-scene'), 'chat')
  assert.equal(await page.locator('#heroDark').getAttribute('aria-pressed'), 'true')
  await page.locator('#picker .pick').nth(1).click()
  assert.equal(await page.locator('#frame .cc').getAttribute('data-scene'), 'chat')
  await page.locator('#heroScenes [data-scene="review"]').click()
  assert.equal(await page.locator('#frame .cc').getAttribute('data-scene'), 'review')
  await page.locator('#heroScenes [data-scene="home"]').click()
  assert.equal(await page.locator('#styleShelf a[data-category]').count(), 6)
  await page.setViewportSize({ width: 1366, height: 768 })
  const cta = await page.locator('.hero .ctas').boundingBox(); assert.ok(cta.y + cta.height < 768, 'primary action fits a laptop viewport')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(base + '/studio/?lang=zh'); await page.waitForURL(/draft=/)
  await page.waitForSelector('#profileCategories button')
  const canvas = await page.locator('#stage').boundingBox(), tools = await page.locator('.panel').boundingBox()
  assert.ok(tools.x >= canvas.x + canvas.width, 'on a wide screen the tools sit beside the canvas')
  assert.ok(tools.height > 600, 'the tool column uses the full height')
  await page.locator('[data-profile-group="digital"]').click(); await page.locator('#profileVariants [data-profile="neon"]').click()
  await page.screenshot({ path: join(out, 'studio-workbench-zh.png') })
  const before = await page.locator('#stage').boundingBox()
  const dock = page.locator('.panel'), divider = page.locator('#dockResize')
  assert.equal(await divider.getAttribute('aria-orientation'), 'vertical')
  const initialDock = await dock.boundingBox()
  await divider.focus(); await page.keyboard.press('ArrowLeft')
  assert.ok((await dock.boundingBox()).width >= initialDock.width + 20)
  await page.keyboard.press('Home')
  assert.ok(Math.abs((await dock.boundingBox()).width - initialDock.width) < 2)
  const grip = await divider.boundingBox()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2); await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2 - 55, grip.y + grip.height / 2, { steps: 5 }); await page.mouse.up()
  const resizedDock = (await dock.boundingBox()).width
  assert.ok(resizedDock >= initialDock.width + 40)
  await page.locator('#focusPreview').click()
  assert.equal(await page.locator('.panel').isVisible(), false)
  const focused = await page.locator('#stage').boundingBox()
  assert.ok(focused.width * focused.height > before.width * before.height * 1.15, 'focus preview gives the canvas more room')
  await page.screenshot({ path: join(out, 'studio-focus-zh.png') })
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.panel').isVisible(), true)
  assert.ok(Math.abs((await dock.boundingBox()).width - resizedDock) < 2)
  await divider.dblclick()
  assert.ok(Math.abs((await dock.boundingBox()).width - initialDock.width) < 2)
  // "Next" moves along the phases; the start row opens the AI prompt helper.
  await page.locator('#tools-basic .next-phase').click()
  assert.equal(await page.locator('.ptabs [data-tab="more"]').getAttribute('aria-selected'), 'true')
  await page.locator('.ptabs [data-tab="basic"]').click()
  await page.locator('#startRow [data-start="ai"]').click()
  assert.equal(await page.locator('#promptSheet').isVisible(), true)
  await page.locator('#promptSubject').fill('test subject')
  assert.match(await page.locator('#promptOut').inputValue(), /test subject/)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#promptSheet').isVisible(), false)
  // Narrower desktop: the tools go back beneath the canvas.
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.waitForFunction(() => document.querySelector('#dockResize').getAttribute('aria-orientation') === 'horizontal')
  { const c = await page.locator('#stage').boundingBox(), d = await page.locator('.panel').boundingBox(); assert.ok(d.y >= c.y + c.height, 'below 1180px the tools sit beneath the canvas') }
  await page.setViewportSize({ width: 1440, height: 1000 })
  assert.equal(await page.locator('#stage .cc').getAttribute('data-profile'), 'neon')
  await page.locator('.ptabs [data-tab="basic"]').focus(); await page.keyboard.press('ArrowDown')
  assert.equal(await page.locator('.ptabs [data-tab="more"]').getAttribute('aria-selected'), 'true')
  assert.equal(await page.locator('.ptabs [data-tab="more"]').evaluate(el => el === document.activeElement), true)
  // A control can fit the page yet be covered by a neighbouring grid column.
  // Verify the real pointer target before clicking, in both UI languages.
  for (const lang of ['zh', 'en']) {
    await page.goto(base + '/studio/?lang=' + lang); await page.waitForSelector('#profileCategories button')
    for (const width of [821, 900, 1024, 1366]) {
      await page.setViewportSize({ width, height: 768 })
      for (const [phase, selector, attr] of [['more', '#bubbleSeg [data-bubble="outline"]', 'aria-pressed'], ['out', '#kitSeg [data-kit="ghostty"]', 'aria-selected']]) {
        await page.locator(`.ptabs [data-tab="${phase}"]`).click()
        const control = page.locator(selector); await control.scrollIntoViewIfNeeded()
        assert.equal(await control.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }), true, `${lang} ${width}px ${selector} is not covered`)
        await control.click(); assert.equal(await control.getAttribute(attr), 'true')
      }
    }
    await page.setViewportSize({ width: 900, height: 600 })
    await page.waitForFunction(() => { const h = document.querySelector('#dockResize'); return h.getAttribute('aria-orientation') === 'horizontal' && +h.getAttribute('aria-valuenow') >= +h.getAttribute('aria-valuemin') && +h.getAttribute('aria-valuenow') <= +h.getAttribute('aria-valuemax') })
    assert.ok((await page.locator('.panel').boundingBox()).y + (await page.locator('.panel').boundingBox()).height <= 601, 'dock stays reachable on a short laptop display')
    await page.screenshot({ path: join(out, `studio-short-${lang}.png`) })
  }
  await page.route('**/api/health', route => route.fulfill({ json: { ok: true, api: 1, github: false, devLogin: true } }))
  await page.goto(base + '/?lang=zh')
  await page.waitForFunction(() => document.querySelector('#communityStatus')?.textContent === '登录后可用')
  assert.equal(await page.locator('#communityStatus').textContent(), '登录后可用')
  assert.equal(await page.locator('#communityStatus').evaluate(el => el.classList.contains('wip')), false)
  await page.unroute('**/api/health')
  await page.goto(base + '/themes/?lang=zh&category=organic'); await page.waitForSelector('#cards .card')
  assert.equal(await page.locator('#styleCategory').inputValue(), 'organic')
  await page.screenshot({ path: join(out, 'gallery-zh.png'), fullPage: true })
  for (const lang of ['zh', 'en']) for (const path of ['/', '/themes/', '/studio/']) {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(base + path + '?lang=' + lang)
    await page.waitForSelector(path === '/studio/' ? '#profileCategories button' : path === '/themes/' ? '#cards .card' : '#picker .pick')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${lang} ${path} has no horizontal overflow`)
    if (path === '/studio/') assert.equal(await page.locator('#dockResize').isVisible(), false)
    if (lang === 'en') {
      // The language switch intentionally says 中文 on an English page.
      const text = (await page.locator('body').innerText()).replaceAll('中文', '')
      assert.deepEqual(text.match(/[^\n]{0,18}[㐀-鿿][^\n]{0,18}/g) || [], [], `${path} has no untranslated interface text`)
    }
    await page.screenshot({ path: join(out, `${path === '/' ? 'home' : path.split('/')[1]}-${lang}-mobile.png`), fullPage: true })
  }
  const omittedPet = /install_theme_pet|petImagePath|petName|assetType: "pet"|desktop pet|sticker\/pet|桌宠/i
  const entries = ['/?lang=LANG#mcp-craft', '/help/?lang=LANG#helpMcpBuilder', '/studio/?ai=mcp&lang=LANG']
  for (const lang of ['zh', 'en']) for (const entry of entries) {
    const path = entry.replace('LANG', lang)
    const response = await page.goto(base + path)
    const form = page.locator('[data-mcp-builder]:visible')
    await form.locator('[data-preset="cat-cafe"]').click()
    const parts = await form.locator('input[type="checkbox"][data-preview-target]').evaluateAll(nodes => nodes.map(el => el.dataset.previewTarget))
    assert.deepEqual(parts, ['wallpaper', 'frame', 'particles', 'sticker'], path)
    assert.equal(await form.locator('[data-preview-target="pet"], [data-preview-part="pet"]').count(), 0, path)
    const prompt = await form.locator('[data-mcp-builder-output]').textContent()
    assert.match(prompt, /assetType: "sticker"/)
    assert.doesNotMatch(prompt, omittedPet)
    if (lang === 'en' && (entry.startsWith('/?') || entry.startsWith('/help/'))) {
      let sample, copyButton, expected
      if (entry.startsWith('/?')) {
        // The interactive home builder replaces its static sample on mount.
        sample = await page.evaluate(html => new DOMParser().parseFromString(html, 'text/html')
          .querySelector('#homePromptCraft .bi-en').textContent.trim(), await response.text())
        copyButton = form.locator('[data-mcp-builder-quick-copy]')
        expected = prompt
      } else {
        const example = page.locator('#mcp .code-wrap').filter({ has: page.locator('pre .bi-en', { hasText: 'get_asset_prompt' }) })
        sample = (await example.locator('pre .bi-en').textContent()).trim()
        copyButton = example.locator('.pre-copy-btn')
        expected = sample
      }
      assert.match(sample, /stickerPaths/)
      assert.match(sample, /passed and total/)
      assert.match(sample, /If I ask to try it,.*install_theme_pack/)
      assert.doesNotMatch(sample, omittedPet)
      await page.evaluate(() => navigator.clipboard.writeText(''))
      await copyButton.click()
      await page.waitForFunction(async value =>
        (await navigator.clipboard.readText()).replace(/\r\n/g, '\n') === value, expected, { timeout: 5000 })
    }
    const submitLink = form.locator('[data-mcp-submit-link]')
    assert.equal(await submitLink.innerText(), lang === 'en' ? 'Submit a theme ZIP' : '上传主题包投稿')
    const destination = base + '/submit/' + (lang === 'en' ? '?lang=en' : '')
    assert.equal(await submitLink.getAttribute('href'), destination)
    await submitLink.click()
    await page.waitForURL(destination)
    await page.locator('#needApi').waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), lang === 'en' ? 'en' : 'zh-CN')
    console.log(path + ' → ' + new URL(page.url()).pathname + new URL(page.url()).search + ' passed')
  }
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(base + '/studio/?lang=en'); await page.waitForSelector('#profileCategories button')
  await page.screenshot({ path: join(out, 'studio-workbench-en-dark.png') })
  assert.deepEqual(errors, [])
  console.log(`Home appearance and 3 scenes / 6 categories / side tools and dock, resizable with pointer and keyboard, next step and AI prompt / focus / short screen / bilingual mobile passed; screenshots → ${out}`)
} finally { await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
