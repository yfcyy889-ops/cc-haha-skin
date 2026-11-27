// Render actual shared-preview output for the homepage's static fallback/gallery.
// Run after build-site; these are labelled mock previews, not app screenshots.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
const root = resolve(import.meta.dirname, '..'), site = join(root, 'dist/site')
const out = join(root, 'apps/web/assets/gallery')
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png' }
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://local').pathname
    if (path === '/capture') { res.writeHead(200, { 'Content-Type': types['.html'] }).end('<!doctype html><html lang="zh-CN"><link rel="stylesheet" href="/assets/fonts.css"><link rel="stylesheet" href="/shared/preview.css"><style>body{margin:0}#capture{width:1200px;height:760px;overflow:hidden}.cc{border-radius:0!important;box-shadow:none!important}</style><div id="capture"></div></html>'); return }
    const file = resolve(site, '.' + decodeURIComponent(path))
    if (!file.startsWith(site + sep)) { res.writeHead(403).end(); return }
    const bytes = await readFile(file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(bytes)
  } catch { res.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
await mkdir(out, { recursive: true })
const cases = [
  ['vermilion', 'vermilion', null, 'light', 'home'],
  ['skyport', 'skyport', null, 'light', 'home'],
  ['harbor', 'harbor', null, 'dark', 'home'],
  ['claudette', 'claudette', null, 'light', 'home'],
  ['whitedragon', 'whitedragon', null, 'light', 'home'],
  ['whale', 'whale', null, 'dark', 'home'],
  ['hakimi', 'hakimi', null, 'dark', 'home'],
  ['deskcats', 'deskcats', null, 'light', 'home'],
  ['astral', 'astral', null, 'dark', 'home'],
  ['sakura', 'sakura', null, 'light', 'home'],
  ['tactical', 'tactical', null, 'dark', 'home'],
  ['celadon', 'celadon', null, 'dark', 'home'],
  ['neonstreet', 'neonstreet', null, 'dark', 'home'],
  ['rooftop', 'rooftop', null, 'light', 'home'],
  ['flowerfield', 'flowerfield', null, 'dark', 'home'],
  ['minimal', 'ink', 'quiet', 'light', 'chat'],
  ['modern', 'aurora', 'glass', 'dark', 'chat'],
  ['classic', 'harbor', 'retro', 'dark', 'chat'],
  ['organic', 'moss', 'textile', 'light', 'chat'],
  ['expressive', 'sunset', 'pop', 'light', 'chat'],
  ['digital', 'stardust', 'neon', 'dark', 'chat'],
]
// The homepage style cards: a close crop of the new-session title and input,
// where materials, ornaments, glow and shadows differ most between styles.
const details = [
  ['style-minimal', 'ink', 'quiet', 'light'],
  ['style-modern', 'aurora', 'glass', 'dark'],
  ['style-classic', 'harbor', 'retro', 'dark'],
  ['style-organic', 'moss', 'textile', 'light'],
  ['style-expressive', 'sunset', 'pop', 'light'],
  ['style-digital', 'stardust', 'neon', 'dark'],
]
const DETAIL_W = 760, DETAIL_H = Math.round(DETAIL_W / 1.5)
let browser
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE })
  const errors = []
  const open = async scale => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: scale, reducedMotion: 'reduce', locale: 'zh-CN' })
    page.on('pageerror', e => errors.push(e.message))
    return page
  }
  const paint = async (page, { theme, profile, variant, scene }) => {
    await page.goto(base + '/capture')
    await page.evaluate(async ({ theme, profile, variant, scene }) => {
      const { mountPreview } = await import('/shared/preview.js')
      const { paintEntry } = await import('/assets/site.js')
      const { presentationForProfile } = await import('/engine/presentation.js')
      const catalog = await (await fetch('/data/catalog.json')).json()
      const item = structuredClone(catalog.themes.find(e => e.id === 'official-' + theme))
      if (profile) {
        item.style = { ...item.style, profile, customize: { effects: true, stickers: true } }
        item.presentation = presentationForProfile(profile)
      }
      item.effects = { particles: null, motion: null }
      item.stickers = []
      const cc = mountPreview(document.querySelector('#capture'), { scene })
      paintEntry(cc, item, variant, '/', catalog.tokenOrder)
      await document.fonts.ready
      if (item.picture) await new Promise((resolve, reject) => { const img = new Image(); img.onload = resolve; img.onerror = reject; img.src = '/' + item.picture.url })
      // Allow the background focus analyser and style calculation to settle.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }, { theme, profile, variant, scene })
  }
  const page = await open(1)
  for (const [name, theme, profile, variant, scene] of cases) {
    await paint(page, { theme, profile, variant, scene })
    await page.locator('#capture').screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 86, animations: 'disabled' })
  }
  const sharp = await open(1.5)
  for (const [name, theme, profile, variant] of details) {
    await paint(sharp, { theme, profile, variant, scene: 'home' })
    const box = await sharp.evaluate(() => {
      const comp = document.querySelector('.cc-scene[data-scene=home] .cc-comp').getBoundingClientRect()
      const mark = document.querySelector('.cc-scene[data-scene=home] .cc-home-mark').getBoundingClientRect()
      return { cx: comp.left + comp.width / 2, top: mark.top }
    })
    const x = Math.max(0, Math.min(1200 - DETAIL_W, Math.round(box.cx - DETAIL_W / 2)))
    const y = Math.max(0, Math.min(760 - DETAIL_H, Math.round(box.top - 36)))
    await sharp.screenshot({ clip: { x, y, width: DETAIL_W, height: DETAIL_H }, path: join(out, name + '.jpg'), type: 'jpeg', quality: 84, animations: 'disabled' })
  }
  if (errors.length) throw new Error(errors.join('\n'))
  await writeFile(join(out, 'README.md'), '# Homepage preview images\n\nRendered by scripts/capture-home-gallery.mjs from the shared preview and official CC0 themes. Static mock previews; decorative motion/stickers are paused. style-*.jpg are close crops of the new-session input for the homepage style cards. Regenerate after changing the renderer or these themes.\n')
  console.log(`Rendered ${cases.length + details.length} static previews → ${out}`)
} finally { await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
