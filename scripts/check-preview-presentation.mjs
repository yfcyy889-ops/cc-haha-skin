/** Standalone shared-preview checks; serves source modules without touching dist. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchOptions, loadPlaywright } from './lib/playwright.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { chromium } = loadPlaywright(root)
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    if (path === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end('<!doctype html><html lang="zh"><head><link rel="stylesheet" href="/shared/preview.css"></head><body><div id="site-control">Site control</div><div id="a"></div><div id="b"></div><script type="module">window.preview = await import("/shared/preview.js"); window.ready = true</script></body></html>')
      return
    }
    let source
    if (/^\/engine\/[a-z-]+\.js$/.test(path)) {
      source = stripTypeScriptTypes(await readFile(join(root, 'packages/engine/src', path.slice(8).replace(/\.js$/, '.ts')), 'utf8'), { mode: 'strip' }).replace(/(from\s+['"]\.\/[^'"]+)\.ts(['"])/g, '$1.js$2')
    } else if (/^\/shared\/[a-z0-9/.-]+\.(?:js|css)$/.test(path)) {
      source = await readFile(join(root, 'apps/web', path), 'utf8')
    } else { res.writeHead(404); res.end(); return }
    res.setHeader('Content-Type', path.endsWith('.css') ? 'text/css' : 'text/javascript')
    res.end(source)
  } catch (error) { res.writeHead(500); res.end(String(error)) }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch(launchOptions())
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  const errors = []
  const requests = []
  page.on('request', request => requests.push(request.url()))
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  page.on('response', response => { if (response.status() >= 400) console.error(response.status(), response.url()) })
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.waitForFunction(() => window.ready, null, { timeout: 5000 })
  const theme = JSON.parse(await readFile(join(root, 'themes/dawn/theme.json'), 'utf8'))
  const variants = Object.fromEntries(Object.entries(theme.variants).map(([name, values]) => [name, Object.fromEntries(Object.entries(values).map(([k, v]) => [k.replace(/^--cc-/, ''), v]))]))
  await page.evaluate(variants => {
    const { mountPreview, paintPreview } = window.preview
    window.variants = variants
    window.a = mountPreview(document.querySelector('#a'))
    window.b = mountPreview(document.querySelector('#b'))
    window.presentation = { frame: 'lace', ornamentStrength: .7, material: 'linen', font: 'serif', textSize: 18, codeSize: 16, lineHeight: 1.9, density: 'compact', workMode: 'ambient', focus: 'theme', css: 'light composer { border-radius: 23px; } dark composer { border-radius: 7px; } code { font-size: 17px; } message { line-height: 2; }' }
    paintPreview(a, variants.light, { presentation, variant: 'light' })
    paintPreview(b, variants.dark)
    window.styles = (root, selector, pseudo) => {
      const s = getComputedStyle(root.querySelector(selector), pseudo)
      return { font: s.fontFamily, size: s.fontSize, line: s.lineHeight, radius: s.borderRadius, border: s.borderTopWidth, image: s.backgroundImage, mask: s.maskImage, shadow: s.boxShadow, filter: s.filter, hidden: root.querySelector(selector).hidden }
    }
  }, variants)
  const composerWidths = await page.evaluate(() => {
    window.preview.setScene(b, 'home')
    const widths = []
    for (const [profile, frame] of [['quiet', 'none'], ['vivid', 'lace'], ['retro', 'filigree']]) {
      window.preview.paintPreview(b, variants.dark, { style: { profile }, presentation: { frame } })
      widths.push(b.querySelector('.cc-home .cc-comp').offsetWidth)
    }
    window.preview.paintPreview(b, variants.dark)
    return widths
  })
  assert.deepEqual(composerWidths, [768, 768, 768], 'all three profiles use the native desktop composer width')
  const first = await page.evaluate(() => ({ a: styles(a, '.cc-md'), paragraph: styles(a, '.cc-md p'), code: styles(a, '.cc-code pre'), approval: styles(a, '.cc-perm pre'), comp: styles(a, '.cc-comp'), frame: styles(a, '.cc-side', '::after'), project: styles(a, '.cc-proj'), active: styles(a, '.cc-sess li.act'), b: styles(b, '.cc-md'), site: getComputedStyle(document.querySelector('#site-control')).fontSize }))
  assert.equal(first.a.size, '18px', 'presentation must resize actual prose')
  assert.equal(first.a.line, '36px', 'component message CSS must reach prose')
  assert.equal(first.paragraph.line, '36px', 'component message CSS must reach explicit paragraph line-height')
  assert.match(first.a.font, /Iowan|Palatino|SimSun/, 'presentation must set prose font')
  assert.equal(first.code.size, '17px', 'code CSS must reach pre text rather than only its wrapper')
  assert.equal(first.approval.size, '12.5px', 'presentation must preserve approval fixture typography')
  assert.equal(first.comp.radius, '23px', 'light-qualified component CSS must apply')
  assert.match(first.comp.image, /repeating-linear-gradient/, 'material must reach composer')
  assert.match(first.frame.mask, /data:image\/svg\+xml/, 'engine frame must reach sidebar')
  assert.equal(first.project.border, '1px', 'project label must receive the frame treatment')
  assert.match(first.active.shadow, /inset/, 'selected session must receive its frame treatment')
  assert.equal(first.b.size, '14px', 'a theme cannot style a neighboring preview')
  assert.equal(first.site, '16px', 'a theme cannot style website controls')

  const reset = await page.evaluate(() => {
    const { paintPreview, setScene } = window.preview
    paintPreview(a, variants.dark, { presentation, variant: 'dark' })
    const dark = styles(a, '.cc-comp').radius
    paintPreview(a, variants.dark, { presentation })
    const inferred = styles(a, '.cc-comp').radius
    paintPreview(a, variants.light, { presentation: { ...presentation, css: 'composer { border-radius: 30px; } body { color: red; }' } })
    const invalid = styles(a, '.cc-comp').radius
    paintPreview(a, variants.light, { presentation: { ...presentation, css: 'composer { border-radius: 30px; background: url(/not-allowed.png); }' } })
    const invalidUrl = styles(a, '.cc-comp').radius
    for (let i = 0; i < 30; i++) paintPreview(a, variants.light, { presentation })
    const repeatedStyles = a.querySelectorAll('style').length
    paintPreview(a, variants.light, { presentation: {} })
    const neutralCode = styles(a, '.cc-code pre')
    paintPreview(a, variants.light)
    const legacy = { prose: styles(a, '.cc-md'), frame: styles(a, '.cc-side', '::after'), comp: styles(a, '.cc-comp'), code: styles(a, '.cc-code pre') }
    paintPreview(a, variants.light, { style: { profile: 'paper' } })
    const recipe = styles(a, '.cc-md').size
    setScene(a, 'review')
    return { dark, inferred, invalid, invalidUrl, repeatedStyles, neutralCode, legacy, recipe }
  })
  assert.equal(reset.dark, '7px')
  assert.equal(reset.inferred, '7px', 'legacy callers must infer a dark variant from dark tokens')
  assert.notEqual(reset.invalid, '30px', 'one invalid CSS rule must reject the complete author source')
  assert.notEqual(reset.invalidUrl, '30px', 'author image URLs must reject the complete CSS source')
  assert.equal(requests.some(url => url.endsWith('/not-allowed.png')), false, 'author CSS must never load an image')
  assert.equal(reset.repeatedStyles, 1, 'repaint must reuse its style node')
  assert.equal(reset.neutralCode.size, '13px', 'explicit neutral presentation must match its code-size control')
  assert.equal(reset.legacy.code.size, '12.5px', 'absent presentation must retain the original preview')
  assert.equal(reset.legacy.prose.size, '14px', 'legacy theme must clear prior presentation')
  assert.equal(reset.legacy.frame.mask, 'none')
  assert.equal(reset.legacy.comp.image, 'none')
  assert.equal(reset.recipe, '16px', 'profile must supply the engine presentation recipe')

  const wall = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 80
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#888'; ctx.fillRect(0, 0, 320, 80)
    for (let x = 200; x < 320; x += 4) for (let y = 0; y < 80; y += 4) { ctx.fillStyle = ((x + y) / 4) % 2 ? '#fff' : '#000'; ctx.fillRect(x, y, 4, 4) }
    window.wall = { url: canvas.toDataURL(), w: 320, h: 80, fx: .2, fy: .5, zoom: 1, blur: 2, workBlur: 10, glass: 16, alphas: { col: .1, amb: .1, home: .1, side: .1, comp: .1 } }
    return wall
  })
  const modes = await page.evaluate(wall => {
    const { paintPreview, setScene } = window.preview
    const paint = p => paintPreview(a, variants.light, { wall, presentation: { ...presentation, ...p, css: '' } })
    paint({ workMode: 'full', focus: 'left' }); setScene(a, 'chat')
    const full = styles(a, '.cc-wall'); const left = a.querySelector('.cc-wall').style.backgroundPosition
    paint({ workMode: 'ambient', focus: 'right' })
    const ambient = styles(a, '.cc-wall'); const right = a.querySelector('.cc-wall').style.backgroundPosition
    paint({ workMode: 'off' })
    const off = styles(a, '.cc-wall'); const offFloor = a.style.getPropertyValue('--col-a')
    setScene(a, 'home'); const home = styles(a, '.cc-wall')
    return { full, left, ambient, right, off, offFloor, home }
  }, wall)
  assert.equal(modes.full.filter, 'blur(2px)', 'full picture mode must omit work blur')
  assert.match(modes.full.image, /^url\(/, 'ordinary wallpaper URLs must still paint')
  assert.equal(modes.ambient.filter, 'blur(12px)', 'ambient mode must retain reading blur')
  assert.notEqual(modes.left, modes.right, 'left/right focus must reposition the picture')
  assert.equal(modes.off.hidden, true, 'off mode hides picture during work')
  assert.equal(modes.offFloor, '1', 'off mode restores opaque reading surfaces')
  assert.equal(modes.home.hidden, false, 'off mode must retain new-session wallpaper')
  await page.evaluate(() => window.preview.paintPreview(a, variants.light, { wall, presentation: { ...presentation, focus: 'auto', css: '' } }))
  await page.waitForFunction(() => Number(a.style.getPropertyValue('--skin-focus-surface')) > 0)
  const auto = await page.evaluate(() => ({ focus: Number(a.style.getPropertyValue('--skin-focus-x').replace('%', '')), col: Number(a.style.getPropertyValue('--col-a')), comp: Number(a.style.getPropertyValue('--comp-a')), side: Number(a.style.getPropertyValue('--side-a')) }))
  assert.ok(auto.focus > 55, 'local pixel analysis must move toward the detailed right region')
  assert.ok(auto.col >= .5 && auto.comp >= .6 && auto.side >= .4, 'auto focus cannot reduce reading floors')
  const failedPixels = await page.evaluate(async () => {
    const getContext = HTMLCanvasElement.prototype.getContext
    try {
      await new Promise(resolve => {
        HTMLCanvasElement.prototype.getContext = () => { resolve(); throw new Error('Canvas unavailable') }
        window.preview.paintPreview(a, variants.light, { wall: { ...wall, url: wall.url + '#no-canvas' }, presentation: { ...presentation, focus: 'auto', css: '' } })
      })
    } finally { HTMLCanvasElement.prototype.getContext = getContext }
    return { focus: a.style.getPropertyValue('--skin-focus-x'), col: Number(a.style.getPropertyValue('--col-a')), position: a.querySelector('.cc-wall').style.backgroundPosition }
  })
  assert.equal(failedPixels.focus, '', 'unreadable pixels must retain theme focus')
  assert.equal(failedPixels.col, .5, 'analysis failure must retain the safe reading floor')
  const cleanup = await page.evaluate(async () => {
    const { paintPreview } = window.preview
    paintPreview(a, variants.light, { wall, presentation: { ...presentation, focus: 'auto' } })
    paintPreview(a, variants.light, { wall, presentation: { ...presentation, focus: 'left' } })
    await new Promise(resolve => setTimeout(resolve, 100))
    const stale = a.style.getPropertyValue('--skin-focus-x')
    const style = { customize: { effects: true } }
    const effects = { particles: { kind: 'stars', density: .1, speed: .1, size: .2, opacity: .5, where: 'always' }, motion: { parallax: .3, drift: 0 } }
    paintPreview(a, variants.light, { wall, presentation, style, effects })
    await new Promise(resolve => setTimeout(resolve, 100))
    const listener = Boolean(a._lean)
    paintPreview(a, variants.light, { wall, presentation, style, effects: null })
    const disabledListener = Boolean(a._lean)
    paintPreview(a, variants.light, { wall, presentation, style, effects })
    await new Promise(resolve => setTimeout(resolve, 100))
    const outsideStyles = document.head.querySelectorAll('style').length
    a.remove(); b.remove()
    await new Promise(resolve => setTimeout(resolve, 0))
    return { stale, listener, disabledListener, removedFx: a._fx, removedListener: a._lean, outsideStyles, afterStyles: document.head.querySelectorAll('style').length, instanceStyles: document.querySelectorAll('style[data-cc-preview-style]').length }
  })
  assert.equal(cleanup.stale, '', 'late auto result must not overwrite a newer focus')
  assert.equal(cleanup.listener, true, 'existing parallax must remain available')
  assert.equal(cleanup.disabledListener, false, 'disabling motion must release its listener')
  assert.equal(cleanup.removedFx, null, 'unmount must release its ambient effect')
  assert.equal(cleanup.removedListener, null, 'unmount must release its pointer listener')
  assert.equal(cleanup.outsideStyles, 0, 'instance styles must live with their preview')
  assert.equal(cleanup.afterStyles, 0)
  assert.equal(cleanup.instanceStyles, 0)
  assert.deepEqual(errors, [], 'preview must not throw browser errors')
  console.log('Shared preview presentation: actual styles, isolation, variants, invalid CSS, recipes, lifecycle, work modes and local focus passed.')
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
