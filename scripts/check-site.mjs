// Browser checks for the built site (npm run check:site). Needs Playwright with
// Chromium, which the repository does not depend on: install it once with
// `npm i -g playwright && npx playwright install chromium`, or point
// PLAYWRIGHT_MODULE at an existing copy.
//
// Every page at 1440, 1024 and 390 px wide: no script errors, no sideways
// scrolling. Then the flows end to end: library filters, licence gating,
// “以此制作” into a new draft, export → reopen → export giving the same theme,
// theme-code links, a picture from the home page, drafts surviving a reload,
// keyboard basics, and the community path with its backend. Then everything a
// second time in English: no string the dictionary lacks, no Chinese left on
// the page. Screenshots go to dist/check/.
import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SECURITY_HEADERS } from '../apps/api/security-headers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const site = join(root, 'dist/site')
const shots = join(root, 'dist/check')
mkdirSync(shots, { recursive: true })

async function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_MODULE, 'playwright']
  try { tries.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')) } catch { /* no npm */ }
  for (const t of tries.filter(Boolean)) {
    try { return createRequire(join(root, 'package.json'))(t) } catch { /* next */ }
  }
  console.error('Playwright not found. Install it with: npm i -g playwright && npx playwright install chromium')
  process.exit(2)
}
const { chromium } = await loadPlaywright()

/* a throwaway server on a free port, same rules as scripts/serve.mjs */
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.zip': 'application/zip', '.exe': 'application/vnd.microsoft.portable-executable', '.ico': 'image/x-icon', '.sha256': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.jpg': 'image/jpeg' }
const server = createServer((req, res) => {
  let file = normalize(join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
  if (!file.startsWith(site)) { res.writeHead(403).end(); return }
  if (file.endsWith(sep)) file = join(file, 'index.html')
  let body = null, type = types[extname(file)] ?? 'application/octet-stream'
  try { body = readFileSync(file) } catch { try { body = readFileSync(join(file, 'index.html')); type = types['.html'] } catch { body = null } }
  if (body) res.writeHead(200, { 'content-type': type, ...SECURITY_HEADERS }).end(body)
  else res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found')
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}/`

const catalog = JSON.parse(readFileSync(join(site, 'data/catalog.json'), 'utf8'))
const byId = id => catalog.themes.find(t => t.id === id)
let failures = 0, passes = 0
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓ ' + label) } else { failures++; console.log('  ✗ ' + label) } }

async function checkMissingSource(page, message) {
  let uploads = 0
  const trackUpload = request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/submissions') uploads++
  }
  page.on('request', trackUpload)
  await page.click('#go')
  const field = await page.locator('#sourceNote').evaluate(el => ({
    focused: el === document.activeElement,
    message: el.validationMessage,
  }))
  page.off('request', trackUpload)
  ok(field.focused && message.test(field.message) && uploads === 0, 'missing source is explained at the field before uploading')
}

const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {})
// Chinese first: the browser's language picks the page language (shared/lang.js).
const context = await browser.newContext({ acceptDownloads: true, locale: 'zh-CN' })
// Only HTTPS images on trusted provider avatar hosts may be requested outside
// the local site. They are still intercepted, so this check never contacts them.
const thirdParty = []
const refuseOtherSites = route => {
  const url = route.request().url()
  const parsed = new URL(url)
  const host = parsed.hostname
  const trustedHost = host === 'avatars.githubusercontent.com' || host === 'pbs.twimg.com' || host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com')
  const avatar = route.request().resourceType() === 'image' && parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.port && trustedHost
  if (!avatar) thirdParty.push(url)
  return route.abort()
}
await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, refuseOtherSites)

async function open(url, width, height = 900) {
  const page = await context.newPage()
  await page.setViewportSize({ width, height })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(BASE + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  return { page, errors }
}

/* ── 1. every page at three widths ───────────────────────────── */
const qingci = byId('demo-qingci')
const pages = [
  ['home', ''], ['library', 'themes/'], ['theme', 'theme/?id=official-harbor'], ['theme-code', `theme/?code=${encodeURIComponent(qingci.code)}`],
  ['theme-missing', 'theme/?id=nope'], ['help', 'help/'], ['studio', 'studio/'],
]
console.log('Pages')
for (const width of [1440, 1024, 390]) {
  for (const [name, url] of pages) {
    const { page, errors } = await open(url, width)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    await page.screenshot({ path: join(shots, `${name}-${width}.png`), fullPage: name !== 'studio' || width < 821 })
    ok(errors.length === 0, `${name} @${width}: no script errors${errors.length ? ' — ' + errors.join(' | ') : ''}`)
    ok(overflow <= 1, `${name} @${width}: no sideways scrolling (${overflow}px)`)
    if (width === 1440) {
      const fonts = await page.evaluate(async () => {
        await document.fonts.ready
        return [...document.fonts].filter(f => f.status === 'loaded').map(f => `${f.family} ${f.weight}`)
      })
      ok(fonts.some(f => f.includes('Bricolage')), `${name}: headings use the site's own Bricolage Grotesque (${fonts.join(', ') || 'none loaded'})`)
    }
    await page.close()
  }
}

/* ── 2. library ──────────────────────────────────────────────── */
console.log('Library')
{
  const { page } = await open('themes/', 1440)
  const count = () => page.locator('#cards .card').count()
  ok(await count() === catalog.themes.length, `shows all ${catalog.themes.length} themes`)
  ok(await page.locator('#demoNotice').isVisible(), 'says which works are demo data')
  await page.click('[data-filter="tone"] [data-v="dark"]')
  const darkIds = catalog.themes.filter(t => t.defaultVariant === 'dark').length
  ok(await count() === darkIds, `dark filter: ${darkIds} themes`)
  ok(page.url().includes('tone=dark'), 'filters are kept in the address')
  await page.click('[data-filter="tone"] [data-v=""]')
  await page.fill('#q', '夜港')
  await page.waitForTimeout(250)
  ok(await count() === 2, 'search “夜港” finds the official theme and its remix')
  await page.fill('#q', 'zzzz-nothing')
  await page.waitForTimeout(250)
  ok(await page.locator('#empty').isVisible(), 'no results: says so and offers to clear')
  await page.click('#clear')
  ok(await count() === catalog.themes.length, 'clearing brings everything back')
  await page.click('.hue[data-hue="blue"]')
  ok(await count() >= 1 && await count() < catalog.themes.length, 'colour family filter narrows the list')
  await page.locator('.site-nav [data-nav="rankings"]').click()
  const rankings = page.locator('#rankings')
  await rankings.getByRole('status').filter({ hasText: '本机预览未连接社区统计' }).waitFor()
  ok(await rankings.isVisible() && !await rankings.getByRole('table').isVisible(), 'static rankings explain why community statistics are unavailable')
  ok(await page.locator('.site-nav [aria-current]').getAttribute('data-nav') === 'rankings', 'the Rankings link is selected on its section')
  await page.goBack()
  await page.locator('.site-nav [data-nav="themes"][aria-current]').waitFor()
  ok(page.url().includes('hue=blue'), 'Back restores the filtered library and its navigation state')
  await page.close()
}

/* ── 3. theme page and licence gating ────────────────────────── */
console.log('Theme pages')
{
  const { page } = await open('theme/?id=demo-harbor-lamps', 1440)
  ok((await page.locator('#remix').getAttribute('href') || '').includes('studio/?theme=demo-harbor-lamps'), 'remixable work links to the studio')
  ok(await page.locator('#lineage').isVisible() && (await page.locator('#lineage').textContent()).includes('夜港'), 'shows what it was remixed from')
  ok((await page.locator('#download').getAttribute('href')) === '../packs/demo-harbor-lamps.zip', 'download points at the pack')
  await page.click('#variants [data-v="light"]')
  const bg = await page.evaluate(() => document.querySelector('#frame .cc').style.getPropertyValue('--cc-bg'))
  ok(bg === byId('demo-harbor-lamps').tokens.light.bg, 'light/dark switch repaints the preview')
  await page.close()
  const r = await open('theme/?id=demo-rouge', 1440)
  ok(await r.page.locator('#remix').getAttribute('aria-disabled') === 'true' && !(await r.page.locator('#remix').getAttribute('href')), '“personal use” work cannot be remixed')
  await r.page.close()
  const m = await open('theme/?id=nope', 1440)
  ok(await m.page.locator('#missing').isVisible(), 'unknown theme: a clear not-found page')
  await m.page.close()
}

/* ── 4. remix → export → reopen → export ─────────────────────── */
console.log('Studio flows')
for (const lang of ['zh', 'en']) {
  const studioContext = await browser.newContext({ locale: lang === 'en' ? 'en-US' : 'zh-CN' })
  await studioContext.route(/^https?:\/\/(?!127\.0\.0\.1)/, refuseOtherSites)
  const page = await studioContext.newPage()
  await page.setViewportSize({ width: 390, height: 844 })
  const catalogReady = Promise.withResolvers()
  await page.route('**/data/catalog.json', async route => {
    await catalogReady.promise
    await route.continue()
  })
  try {
    await page.goto(BASE + `studio/?ai=mcp&lang=${lang}`, { waitUntil: 'domcontentloaded' })
    await page.locator('#promptMcpPanel').waitFor({ state: 'visible', timeout: 5000 })
    const firstCopy = page.locator('.ai-mcp-copy').first()
    const singleLine = await firstCopy.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getClientRects().length === 1 && getComputedStyle(el).flexShrink === '0'
    })
    ok(singleLine, `MCP copy button fits one line at 390px (${lang})`)
  } finally {
    catalogReady.resolve()
  }
  await page.waitForURL(/draft=/)
  ok(await page.locator('#promptModeSeg [data-mode="mcp"]').getAttribute('aria-selected') === 'true'
    && await page.locator('#promptMcpPanel').isVisible(), `MCP deep link stays open after draft initialization (${lang})`)
  const eligible = catalog.themes.filter(e => e.kind === 'official' && e.license.id === 'cc0')
  const expected = eligible.map(e => e.id.slice('official-'.length)).sort()
  const actual = await page.locator('#tpls [data-tpl]:not([data-tpl="plain"])').evaluateAll(els => els.map(el => el.dataset.tpl).sort())
  const count = lang === 'en' ? `${eligible.length} official CC0 templates` : `${eligible.length} 套 CC0 官方模板`
  ok(JSON.stringify(actual) === JSON.stringify(expected) && await page.locator('#templateCount').textContent() === count,
    `official template picker and its count match all remixable CC0 catalog entries (${lang})`)
  await page.click('#promptClose')
  if (lang === 'zh') {
    await page.click('.tpl[data-tpl="orbit"]')
    await page.waitForFunction(() => window.__ccHahaStudioCacheStats().currentImg === 'tpl:orbit')
    const nordic = byId('official-nordic')
    await page.click('.tpl[data-tpl="nordic"]')
    await page.waitForFunction(() => document.querySelector('.tpl[data-tpl="nordic"]').getAttribute('aria-pressed') === 'true')
    ok(await page.locator('#cc .cc-wall').isHidden()
      && await page.locator('#cc').evaluate(el => el.style.getPropertyValue('--cc-ac')) === nordic.tokens[nordic.defaultVariant].ac,
      'a new illustrated template loads its own picture and a new palette-only template restores its authored colour without wallpaper')
    await page.click('#bgSourceSeg [data-bg-src="pattern"]')
    await page.locator('#pats .pat').first().click()
    await page.locator('#pats .pat[aria-pressed="true"]').waitFor()
    await page.keyboard.press('Control+z')
    ok(await page.locator('#bgSourceSeg [data-bg-src="tpl"]').getAttribute('aria-selected') === 'true',
      'undoing a pattern restores the template source tab')
    await page.keyboard.press('Control+Shift+z')
    ok(await page.locator('#bgSourceSeg [data-bg-src="pattern"]').getAttribute('aria-selected') === 'true',
      'redoing a pattern selects the pattern source tab again')
    await page.unroute('**/data/catalog.json')
    await page.route('**/data/catalog.json', route => route.fulfill({ status: 503 }))
    await page.goto(BASE + 'studio/?ai=mcp', { waitUntil: 'networkidle' })
    const offline = await page.locator('#tpls [data-tpl]:not([data-tpl="plain"])').evaluateAll(els => els.map(el => el.dataset.tpl).sort())
    ok(JSON.stringify(offline) === JSON.stringify(expected) && await page.locator('#promptMcpPanel').isVisible(),
      'a temporarily unavailable catalog preserves the bundled CC0 starters and MCP entry')
  }
  await studioContext.close()
}
{
  // Every official theme, opened in the studio over its own picture, passes every readability check —
  // the same numbers the manager paints on cc-haha (lifted sidebar and title backing included).
  const { readdirSync, statSync } = await import('node:fs')
  const official = readdirSync(join(root, 'themes')).filter(n => statSync(join(root, 'themes', n)).isDirectory())
  for (const name of official) {
    const { page } = await open(`studio/?theme=official-${name}`, 1440)
    await page.waitForURL(/draft=/)
    await page.waitForTimeout(300)
    const text = await page.locator('#readText').textContent()
    ok(/全部通过/.test(text), `official-${name} reads well in the studio over its picture (${text})`)
    await page.close()
  }
}
const readZipEntries = async (page, path) => page.evaluate(async b64 => {
  const E = await import('/engine/index.js')
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  const files = await E.readZip(bytes)
  const dec = new TextDecoder()
  const out = {}
  for (const [k, v] of files) out[k] = k.endsWith('.json') || k.endsWith('.txt') ? dec.decode(v) : await E.sha256Hex(v)
  return out
}, readFileSync(path).toString('base64'))

{
  const { page, errors } = await open('studio/?theme=official-harbor', 1440)
  await page.waitForURL(/draft=/)
  await page.click('.ptabs [data-tab="out"]')
  ok((await page.inputValue('#tName')) === '夜港（改）', 'remix opens as a new draft named after the original')
  ok((await page.locator('#remixNote').textContent()).includes('夜港'), 'export tab records what it was remixed from')
  const dl1 = page.waitForEvent('download')
  await page.click('#dlZip')
  const p1 = join(shots, 'export-1.zip'); await (await dl1).saveAs(p1)
  await page.setInputFiles('#zipFile', p1)
  await page.waitForTimeout(800)
  const dl2 = page.waitForEvent('download')
  await page.click('#dlZip')
  const p2 = join(shots, 'export-2.zip'); await (await dl2).saveAs(p2)
  const a = await readZipEntries(page, p1), b = await readZipEntries(page, p2)
  ok(a['theme.json'] === b['theme.json'], 'export → reopen → export: theme.json is identical')
  ok(a['background.webp'] && a['background.webp'] === b['background.webp'], 'export → reopen → export: the picture is byte-identical')
  ok(JSON.parse(a['manifest.json']).id === JSON.parse(b['manifest.json']).id, '…so the pack keeps its id')
  ok(JSON.parse(b['manifest.json']).remixOf?.id === 'official-harbor', '…and still credits the original')
  ok(errors.length === 0, 'no script errors in the studio' + (errors.length ? ' — ' + errors.join(' | ') : ''))
  await page.close()
}

{
  const { page } = await open(`studio/#code=${encodeURIComponent(qingci.code)}`, 1440)
  await page.waitForURL(/draft=/)
  const ac = await page.evaluate(() => document.querySelector('#cc').style.getPropertyValue('--cc-ac'))
  ok(ac === qingci.tokens[qingci.defaultVariant].ac, 'a theme-code link opens that palette')
  await page.close()
}

{
  const { page } = await open('', 1440)
  await page.setInputFiles('#file', join(root, 'themes/dawn/background.webp'))
  await page.waitForURL(/studio\/\?draft=/, { timeout: 10000 })
  await page.waitForTimeout(500)
  ok(await page.evaluate(() => !document.querySelector('#cc .cc-wall').hidden), 'a picture chosen on the home page opens in the studio')
  const id = new URL(page.url()).searchParams.get('draft')
  const name = await page.evaluate(() => document.title)
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(600)
  ok(new URL(page.url()).searchParams.get('draft') === id && await page.evaluate(() => document.title) === name, 'the draft survives a reload')
  await page.click('#draftsBtn')
  await page.waitForSelector('#draftList li') // the list is read from IndexedDB after the panel opens
  const before = await page.locator('#draftList li').count()
  ok(before >= 3, `the drafts list keeps every draft (${before})`)
  ok(await page.locator('#draftList li[aria-current="true"]').count() === 1, 'the draft being edited is marked')
  const other = page.locator('#draftList li:not([aria-current="true"]) .del').first()
  await other.click(); await other.click()
  await page.waitForFunction(n => document.querySelectorAll('#draftList li').length === n, before - 1, { timeout: 3000 }).catch(() => {})
  ok(await page.locator('#draftList li').count() === before - 1, 'deleting a draft takes two clicks and removes it')
  await page.keyboard.press('Escape')
  ok(await page.locator('#draftsSheet').isHidden(), 'Escape closes the drafts panel')
  await page.close()
}

// Item 15 regression: repeated switching between image drafts stabilizes caches,
// reuses stable keys, revokes evicted Blob URLs, and preserves undo / redo / export.
{
  const lcCtx = await browser.newContext({ acceptDownloads: true, locale: 'zh-CN' })
  await lcCtx.route(/^https?:\/\/(?!127\.0\.0\.1)/, refuseOtherSites)
  await lcCtx.addInitScript(() => {
    window.__revokedBlobUrls = []
    const origRevoke = URL.revokeObjectURL.bind(URL)
    URL.revokeObjectURL = (u) => {
      if (typeof u === 'string' && u.startsWith('blob:')) window.__revokedBlobUrls.push(u)
      return origRevoke(u)
    }
  })
  const page = await lcCtx.newPage()
  await page.setViewportSize({ width: 1440, height: 900 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(BASE + 'studio/', { waitUntil: 'networkidle' })
  await page.waitForURL(/draft=/)
  await page.waitForTimeout(300)

  // P3 lazy template loading: fresh Studio boot loads ONLY the active default template ('dawn'), not all 15 official pictures.
  const bootStats = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  ok(bootStats.tplPics <= 1 && bootStats.tplCanvases <= 1, `lazy templates: fresh boot loaded ${bootStats.tplPics} pic / ${bootStats.tplCanvases} canvas (expected <= 1)`)
  await page.click('#tpls [data-tpl="harbor"]')
  await page.waitForFunction(() => window.__ccHahaStudioCacheStats().currentImg === 'tpl:harbor', { timeout: 5000 })
  const afterTplStats = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  ok(afterTplStats.tplPics === 2, `lazy templates: clicking harbor loaded it on demand (tplPics=${afterTplStats.tplPics})`)

  // Draft A: upload picture A + custom sticker
  await page.setInputFiles('#file', join(root, 'themes/dawn/background.webp'))
  await page.waitForTimeout(700)
  await page.click('.ptabs [data-tab="decor"]')
  await page.setInputFiles('#stkFile', join(root, 'themes/ink/sticker-1.png'))
  await page.waitForTimeout(900)
  const draftAId = new URL(page.url()).searchParams.get('draft')
  const statsA0 = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  ok(statsA0.userImgs.length === 1 && statsA0.userAssets.length === 1, `draft A starts with 1 user image and 1 user sticker (${statsA0.userImgs.length}/${statsA0.userAssets.length})`)
  const keyA = statsA0.userImgs[0]
  const stickerKeyA = statsA0.userAssets[0]

  // Draft B: create new draft and upload picture B
  await page.click('#draftsBtn')
  await page.waitForSelector('#newDraft')
  await page.click('#newDraft')
  await page.waitForTimeout(600)
  await page.setInputFiles('#file', join(root, 'themes/harbor/background.webp'))
  await page.waitForTimeout(900)
  const draftBId = new URL(page.url()).searchParams.get('draft')
  const statsB0 = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  ok(draftBId !== draftAId && statsB0.userImgs.length === 1 && statsB0.userAssets.length === 0, `switching to draft B prunes draft A image and sticker (${statsB0.userImgs.length}/${statsB0.userAssets.length})`)
  const keyB = statsB0.userImgs[0]
  ok(keyA !== keyB, 'draft A and draft B have distinct content-addressed keys')

  // Repeatedly switch between Draft A and Draft B 6 times via the Drafts drawer (isolated IndexedDB has only A and B)
  const openOtherDraft = async () => {
    await page.click('#draftsBtn')
    await page.waitForSelector('#draftList li:not([aria-current="true"]) .open')
    await page.locator('#draftList li:not([aria-current="true"]) .open').first().click()
    await page.waitForTimeout(600)
  }
  const maxUserImgs = []
  const seenKeysA = []
  for (let i = 0; i < 6; i++) {
    await openOtherDraft()
    const st = await page.evaluate(() => window.__ccHahaStudioCacheStats())
    maxUserImgs.push(st.userImgs.length)
    if (st.draftId === draftAId) seenKeysA.push({ img: st.currentImg, asset: st.userAssets[0] })
  }
  const revokedCount = await page.evaluate(() => window.__revokedBlobUrls.length)
  ok(maxUserImgs.every(n => n === 1), `repeated image draft switching keeps user image cache stabilized at 1 (${maxUserImgs.join(',')})`)
  ok(seenKeysA.length === 3 && seenKeysA.every(x => x.img === keyA && x.asset === stickerKeyA), 'reopening the same image draft reuses exact stable image and asset keys')
  ok(revokedCount >= 3, `evicted user asset Blob URLs are revoked on draft switches (${revokedCount})`)

  // Ensure we are on Draft A, then test undo, redo, redo-branch eviction, and ZIP export
  const curStats = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  if (curStats.draftId !== draftAId) await openOtherDraft()
  await page.setInputFiles('#file', join(root, 'themes/harbor/background.webp'))
  await page.waitForTimeout(600)
  const afterReplace = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  ok(afterReplace.currentImg === keyB && afterReplace.userImgs.length === 2, 'undo stack retains both previous and new user images')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(300)
  const afterUndo = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  ok(afterUndo.currentImg === keyA, 'Ctrl+Z undo restores draft A image')
  await page.keyboard.press('Control+y')
  await page.waitForTimeout(300)
  const afterRedo = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  ok(afterRedo.currentImg === keyB, 'Ctrl+Y redo restores draft B image')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(300)
  // Trigger a new edit from the undone state so the redo branch (keyB) is truncated and pruned
  await page.click('.ptabs [data-tab="out"]')
  await page.fill('#tName', '生命周期回归')
  await page.press('#tName', 'Tab')
  await page.waitForTimeout(300)
  const afterTruncate = await page.evaluate(() => window.__ccHahaStudioCacheStats())
  ok(afterTruncate.currentImg === keyA && afterTruncate.userImgs.length === 1, `truncating redo branch prunes evicted user image (${afterTruncate.userImgs.length})`)
  const dl = page.waitForEvent('download')
  await page.click('#dlZip')
  const expPath = join(shots, 'lifecycle-export.zip')
  await (await dl).saveAs(expPath)
  const exported = await readZipEntries(page, expPath)
  ok(Boolean(exported['theme.json']) && Boolean(exported['background.webp']) && Boolean(exported['sticker-1.png']), 'ZIP export still succeeds with background and custom sticker after repeated draft switches and undo/redo')
  ok(errors.length === 0, 'studio lifecycle regression: no script errors' + (errors.length ? ' — ' + errors.join(' | ') : ''))
  await page.close()
  await lcCtx.close()
}

/* ── 5. keyboard ─────────────────────────────────────────────── */
console.log('Keyboard')
{
  const { page } = await open('themes/', 1440)
  await page.keyboard.press('Tab')
  ok(await page.evaluate(() => document.activeElement.classList.contains('skip')), 'first Tab reaches “skip to list”')
  let reached = false
  for (let i = 0; i < 40 && !reached; i++) {
    await page.keyboard.press('Tab')
    reached = await page.evaluate(() => document.activeElement.classList.contains('card') || document.activeElement.classList.contains('card-link'))
  }
  ok(reached, 'Tab reaches the theme cards')
  await page.keyboard.press('Enter')
  await page.waitForURL(/theme\/\?id=/)
  ok(true, 'Enter on a card opens its page')
  await page.close()
}

/* ── English: every page, the studio's panels ─────────────────── */
const CJK_RE = '[\\u3400-\\u9fff\\u3000-\\u303f\\uff01-\\uff60]'
/** Chinese still visible on an English page (the “中文” switch excepted), and dictionary misses. */
async function englishLeftovers(page) {
  return page.evaluate(re => {
    const cjk = new RegExp(re)
    const out = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement
      if (!el || !cjk.test(n.nodeValue) || el.closest('[lang^="zh"], script, style, [hidden]')) continue
      if (!el.getClientRects().length) continue
      out.push(n.nodeValue.trim().slice(0, 60))
    }
    for (const el of document.querySelectorAll('[title], [placeholder], [aria-label], [alt]')) {
      if (el.closest('[lang^="zh"]')) continue
      for (const a of ['title', 'placeholder', 'aria-label', 'alt']) { const v = el.getAttribute(a); if (v && cjk.test(v)) out.push(`${a}="${v.slice(0, 60)}"`) }
    }
    return { visible: out, missing: [...(window.__i18nMissing || [])], lang: document.documentElement.lang }
  }, CJK_RE)
}
const english = await browser.newContext({ acceptDownloads: true, locale: 'en-US' })
await english.route(/^https?:\/\/(?!127\.0\.0\.1)/, refuseOtherSites)
console.log('English')
for (const width of [1440, 390]) {
  for (const [name, url] of pages) {
    const page = await english.newPage()
    await page.setViewportSize({ width, height: 900 })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(BASE + url, { waitUntil: 'networkidle' })
    await page.waitForTimeout(400)
    const left = await englishLeftovers(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    ok(left.lang === 'en' && !left.visible.length && !left.missing.length && !errors.length,
      `${name} @${width} in English: nothing left in Chinese${left.visible.length || left.missing.length ? ' — ' + [...left.visible, ...left.missing].slice(0, 6).join(' | ') : ''}${errors.length ? ' — ' + errors.join(' | ') : ''}`)
    ok(overflow <= 1, `${name} @${width} in English: no sideways scrolling (${overflow}px)`)
    await page.screenshot({ path: join(shots, `en-${name}-${width}.png`), fullPage: name !== 'studio' || width < 821 })
    await page.close()
  }
}
{
  const page = await english.newPage()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(BASE + 'studio/', { waitUntil: 'networkidle' }); await page.waitForTimeout(500)
  for (const tab of ['more', 'adv', 'out']) { await page.click(`.ptabs [data-tab="${tab}"]`); await page.waitForTimeout(150) }
  await page.click('#readBadge'); await page.waitForTimeout(200)
  let left = await englishLeftovers(page)
  ok(!left.visible.length && !left.missing.length, 'studio panels and readability sheet in English' + (left.visible.length || left.missing.length ? ' — ' + [...left.visible, ...left.missing].slice(0, 6).join(' | ') : ''))
  await page.keyboard.press('Escape'); await page.click('#draftsBtn'); await page.waitForTimeout(300)
  left = await englishLeftovers(page)
  ok(!left.visible.length && !left.missing.length, 'drafts sheet in English' + (left.visible.length || left.missing.length ? ' — ' + [...left.visible, ...left.missing].slice(0, 6).join(' | ') : ''))
  ok(/^[\x20-\x7e·]+ · Theme studio · cc-haha-skin$/.test(await page.title()), `the studio names new themes in English (${await page.title()})`)
  // switching back to Chinese is one click away and sticks
  await page.goto(BASE + 'themes/', { waitUntil: 'networkidle' })
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.click('.site-nav .lang')])
  ok((await page.evaluate(() => document.documentElement.lang)) === 'zh-CN' && (await page.locator('h1').first().textContent()).includes('主题'), 'the “中文” switch turns the page Chinese')
  await page.goto(BASE + 'help/', { waitUntil: 'networkidle' })
  ok((await page.evaluate(() => document.documentElement.lang)) === 'zh-CN', 'and the choice is remembered on the next page')
  await page.close()
}

/* ── 6. with the backend: the community path end to end ──────── */
console.log('Community (Node server with API, development login)')
{
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { start } = await import('../apps/api/node/server.mjs')
  const data = mkdtempSync(join(tmpdir(), 'hs-check-'))
  const api = await start({ dev: true, port: 0, host: '127.0.0.1', dataDir: data, siteDir: site, adminLogins: ['dev-admin'], secret: 'check' })
  const A = api.url
  const ctx = await browser.newContext({ acceptDownloads: true, locale: 'zh-CN' })
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, refuseOtherSites)
  const errors = []
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(e.message))
  // The flow triggers 400/401/404/410/422 on purpose (missing fields, logged out, taken down); anything else is a bug.
  page.on('console', m => { if (m.type() === 'error' && !/status of (400|401|404|410|422)/.test(m.text())) errors.push(m.text()) })
  await page.setViewportSize({ width: 1440, height: 900 })
  const go = async path => { await page.goto(A + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(300) }
  const logout = async () => {
    await page.click('#acctBtn')
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.click('#logoutBtn')])
  }
  const login = async name => {
    await page.click('#loginBtn, #gateLogin')
    await page.fill('#devName', name)
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.click('#devGo')])
    await page.waitForTimeout(300)
  }

  await go('themes/')
  ok(await page.locator('#loginBtn').isVisible(), 'the header offers a login once the backend is there')
  ok(await page.locator('#demoNotice').isHidden() && (await page.locator('[data-filter="src"] [data-v="community"]').count()) === 1, 'demo works step aside; the third source is “社区”')
  await go('submit/')
  ok(await page.locator('#needLogin').isVisible(), 'submitting asks you to log in first')
  await login('alice')
  ok(await page.locator('#view').isVisible(), 'after logging in, the submit form shows')

  await page.locator('#target').focus()
  await page.keyboard.press('Shift+Tab')
  ok(await page.locator('#choosePack').evaluate(el => el === document.activeElement), 'the ZIP picker is reachable by keyboard')
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Enter')
  await (await chooser).setFiles(join(shots, 'export-1.zip'))
  await page.waitForSelector('#meta dd')
  await page.fill('#description', '保留这段介绍')
  await page.setInputFiles('#file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') })
  await page.waitForSelector('#packErr:not([hidden])')
  ok(await page.locator('#go').isDisabled() && await page.locator('#meta dd, #localChecks li, #shot .cc').count() === 0
    && await page.inputValue('#description') === '保留这段介绍', 'choosing the wrong file clears the old preview and preserves the form')
  await page.setInputFiles('#file', join(shots, 'export-1.zip'))
  await page.waitForSelector('#meta dd')
  ok(await page.locator('#packErr').isHidden() && await page.locator('#go').isEnabled(), 'a valid ZIP can be selected again')

  // studio → submit
  await go('studio/')
  await page.click('.tpl[data-tpl="aurora"]'); await page.waitForTimeout(300)
  await page.click('.ptabs [data-tab="out"]')
  await page.fill('#tName', '北斗'); await page.press('#tName', 'Tab')
  ok(await page.locator('#toSubmit').isVisible(), 'the studio offers “投稿到主题库” when the backend is there')
  await page.click('#toSubmit')
  await page.waitForURL(/submit\/\?from=studio/); await page.waitForTimeout(800)
  ok((await page.locator('#meta').textContent()).includes('北斗'), 'the pack arrives on the submit page with its name')
  await checkMissingSource(page, /来源/)
  await page.fill('#sourceNote', '工坊模板生成'); await page.check('#ownsAssets'); await page.fill('#tags', '夜空, 冷色')
  await page.click('#go'); await page.waitForSelector('#result:not([hidden])')
  ok((await page.locator('#result').textContent()).includes('等待审核'), 'submitted: waiting for review, with the checks listed')
  await page.screenshot({ path: join(shots, 'community-submitted-1440.png'), fullPage: true })
  await go('me/')
  ok((await page.locator('#works').textContent()).includes('审核中'), '“我的作品” shows it as under review')
  await go('themes/')
  ok(!(await page.locator('#cards').textContent()).includes('北斗'), 'nothing is public before review')

  // review
  await logout()
  await go('review/'); await login('bob')
  ok(await page.locator('#notAdmin').isVisible(), 'non-reviewers cannot open the review page')
  await logout()
  await go('review/'); await login('admin')
  ok((await page.locator('#queue').textContent()).includes('工坊模板生成'), 'the reviewer sees the submission with its source note')
  await page.screenshot({ path: join(shots, 'community-review-1440.png'), fullPage: true })
  await page.click('[data-decide="reject"]'); await page.waitForTimeout(400)
  ok((await page.locator('#queue .item').count()) === 1, 'rejecting without a reason is refused')
  await page.click('[data-decide="approve"]'); await page.waitForTimeout(600)
  ok((await page.locator('#queue').textContent()).includes('没有待审核'), 'approved: the queue is empty')

  await go('themes/?src=community')
  const card = page.locator('#cards .card').filter({ hasText: '北斗' })
  ok(await card.count() === 1, 'the approved theme is in the library under 社区')
  await card.click(); await page.waitForURL(/theme\/\?id=t-/); await page.waitForTimeout(500)
  const themeUrl = page.url()
  ok((await page.locator('#by').textContent()).includes('dev-alice'), 'its page credits the author and links to their page')
  ok(await page.locator('#versionsBox').isVisible(), 'and lists its versions')
  await page.click('#fav'); await page.waitForTimeout(300)
  ok(await page.locator('#fav').getAttribute('aria-pressed') === 'true', 'favourite')
  await page.click('#reportBtn'); await page.waitForSelector('#reportDialog[open]')
  await page.check('input[name="reason"][value="copyright"]'); await page.fill('#reportDetail', '测试举报'); await page.click('#reportGo'); await page.waitForTimeout(400)
  ok(await page.locator('#reportDialog[open]').count() === 0, 'report sent')
  await go('me/#favs')
  ok((await page.locator('#favs').textContent()).includes('北斗'), 'it shows under 收藏')
  await go('review/')
  await page.click('.tabs [data-tab="reports"]')
  await page.fill('#reports [data-note]', '测试下架'); await page.click('#reports [data-act="remove"]'); await page.waitForTimeout(500)
  await page.goto(themeUrl, { waitUntil: 'networkidle' }); await page.waitForTimeout(500)
  ok((await page.locator('#missingTitle').textContent()).includes('已下架') && (await page.locator('#missingWhy').textContent()).includes('测试下架'), 'taken down: the page says so, with the reason')
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.click('#restore')])
  await page.locator('#view').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
  ok(await page.locator('#view').isVisible(), 'a reviewer can restore it')
  await page.click('.tabs [data-tab="audit"]').catch(() => {})
  await go('review/'); await page.click('.tabs [data-tab="audit"]'); await page.waitForTimeout(400)
  ok((await page.locator('#audit').textContent()).includes('下架'), 'the audit log records the take-down')

  // every community page at three widths, logged in as a reviewer
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [name, path] of [['c-library', 'themes/'], ['c-theme', themeUrl.slice(A.length)], ['c-submit', 'submit/'], ['c-me', 'me/'], ['c-review', 'review/'], ['c-author', 'author/?login=dev-alice']]) {
      await go(path)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      ok(overflow <= 1, `${name} @${width}: no sideways scrolling (${overflow}px)`)
      await page.screenshot({ path: join(shots, `${name}-${width}.png`), fullPage: true })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // delete the author's account
  await logout()
  await go('me/'); await login('alice')
  await page.click('.tabs [data-tab="account"]')
  await page.fill('#confirm', 'dev-alice'); await page.click('#del'); await page.waitForTimeout(2000)
  await page.goto(themeUrl, { waitUntil: 'networkidle' }); await page.waitForTimeout(400)
  ok(await page.locator('#missing').isVisible(), 'deleting the account removes its themes')
  await go('themes/'); await page.click('#loginBtn'); await page.keyboard.press('Escape')
  ok(await page.locator('#loginDialog[open]').count() === 0, 'Escape closes the login dialog')
  ok(errors.length === 0, 'no script errors on the community pages' + (errors.length ? ' — ' + errors.join(' | ') : ''))
  await ctx.close()
  await api.close()
  rmSync(data, { recursive: true, force: true })
}

/* ── English: the community path, on a fresh backend ─────────── */
console.log('Community in English')
{
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { start } = await import('../apps/api/node/server.mjs')
  const data = mkdtempSync(join(tmpdir(), 'hs-check-en-'))
  const api = await start({ dev: true, port: 0, host: '127.0.0.1', dataDir: data, siteDir: site, adminLogins: ['dev-admin'], secret: 'check-en' })
  const A = api.url
  const ctx = await browser.newContext({ acceptDownloads: true, locale: 'en-US' })
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, refuseOtherSites)
  const errors = []
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  const go = async path => { await page.goto(A + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(300) }
  const clean = async label => {
    const left = await englishLeftovers(page)
    ok(!left.visible.length && !left.missing.length, `${label}${left.visible.length || left.missing.length ? ' — ' + [...left.visible, ...left.missing].slice(0, 6).join(' | ') : ''}`)
  }
  const login = async name => {
    await page.click('#loginBtn, #gateLogin')
    await clean('the sign-in dialog is in English')
    await page.fill('#devName', name)
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.click('#devGo')])
    await page.waitForTimeout(300)
  }

  await go('submit/')
  await clean('submit page asks you to sign in, in English')
  await login('carol')
  await go('studio/')
  await page.click('.tpl[data-tpl="aurora"]'); await page.waitForTimeout(300)
  await page.click('.ptabs [data-tab="out"]')
  await page.fill('#tName', 'Starfield'); await page.press('#tName', 'Tab')
  await page.click('#toSubmit')
  await page.waitForURL(/submit\/\?from=studio/); await page.waitForTimeout(800)
  await clean('the submit page shows the pack and the quick check in English')
  await checkMissingSource(page, /source.*colours/i)
  await page.fill('#sourceNote', 'Generated in the studio'); await page.check('#ownsAssets'); await page.fill('#tags', 'night, cool')
  await page.click('#go'); await page.waitForSelector('#result:not([hidden])')
  await clean('the server’s check list is in English')
  ok(/All \d+ light and \d+ dark rules pass/.test(await page.locator('#result').textContent()), 'check details with numbers in them are in English too')
  await page.screenshot({ path: join(shots, 'en-community-submitted-1440.png'), fullPage: true })
  await go('me/')
  await clean('“My themes” is in English')
  await page.click('#acctBtn'); await page.click('#logoutBtn'); await page.waitForTimeout(800)
  await go('review/'); await login('admin')
  await clean('the review queue is in English')
  await page.click('[data-decide="approve"]'); await page.waitForTimeout(600)
  await page.click('.tabs [data-tab="audit"]'); await page.waitForTimeout(500)
  await clean('the activity log is in English')
  await page.screenshot({ path: join(shots, 'en-community-review-1440.png'), fullPage: true })
  await go('themes/')
  await clean('the library with a community theme, in English')
  await page.click('#cards .card >> text=Starfield'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(400)
  await clean('a community theme page is in English')
  await page.click('#reportBtn'); await page.waitForTimeout(300)
  await clean('the report dialog is in English')
  await page.keyboard.press('Escape')
  ok(errors.length === 0, 'no script errors on the English community pages' + (errors.length ? ' — ' + errors.join(' | ') : ''))
  await ctx.close()
  await api.close()
  rmSync(data, { recursive: true, force: true })
}

ok(thirdParty.length === 0, 'no page asks another site for anything' + (thirdParty.length ? ' — ' + [...new Set(thirdParty)].join(' | ') : ''))
await browser.close()
server.close()
console.log(`\n${passes} passed, ${failures} failed. Screenshots: ${shots}`)
process.exit(failures ? 1 : 0)
