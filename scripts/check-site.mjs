// Browser checks for the built site (npm run check:site). Needs Playwright with
// Chromium, which the repository does not depend on: install it once with
// `npm i -g playwright && npx playwright install chromium`, or point
// PLAYWRIGHT_MODULE at an existing copy.
//
// Every page at 1440, 1024 and 390 px wide: no script errors, no sideways
// scrolling. Then the flows end to end: library filters, licence gating,
// “以此制作” into a new draft, export → reopen → export giving the same theme,
// theme-code links, a picture from the home page, drafts surviving a reload,
// and keyboard basics. Screenshots go to dist/check/.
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
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.zip': 'application/zip' }
const server = createServer((req, res) => {
  let file = normalize(join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
  if (!file.startsWith(site)) { res.writeHead(403).end(); return }
  if (file.endsWith(sep)) file = join(file, 'index.html')
  try { res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', ...SECURITY_HEADERS }).end(readFileSync(file)) }
  catch { try { res.writeHead(200, { 'content-type': types['.html'], ...SECURITY_HEADERS }).end(readFileSync(join(file, 'index.html'))) } catch { res.writeHead(404).end() } }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}/`

const catalog = JSON.parse(readFileSync(join(site, 'data/catalog.json'), 'utf8'))
const byId = id => catalog.themes.find(t => t.id === id)
let failures = 0, passes = 0
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓ ' + label) } else { failures++; console.log('  ✗ ' + label) } }

const browser = await chromium.launch()
const context = await browser.newContext({ acceptDownloads: true })
// The pages ask Google Fonts for two typefaces; answer locally so checks run offline.
await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.fulfill({ status: 200, contentType: 'text/css', body: '' }))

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

/* ── 5. keyboard ─────────────────────────────────────────────── */
console.log('Keyboard')
{
  const { page } = await open('themes/', 1440)
  await page.keyboard.press('Tab')
  ok(await page.evaluate(() => document.activeElement.classList.contains('skip')), 'first Tab reaches “skip to list”')
  let reached = false
  for (let i = 0; i < 40 && !reached; i++) {
    await page.keyboard.press('Tab')
    reached = await page.evaluate(() => document.activeElement.classList.contains('card'))
  }
  ok(reached, 'Tab reaches the theme cards')
  await page.keyboard.press('Enter')
  await page.waitForURL(/theme\/\?id=/)
  ok(true, 'Enter on a card opens its page')
  await page.close()
}

await browser.close()
server.close()
console.log(`\n${passes} passed, ${failures} failed. Screenshots: ${shots}`)
process.exit(failures ? 1 : 0)
