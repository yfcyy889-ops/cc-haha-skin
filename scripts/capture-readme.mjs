// README illustrations from the local production renderer. No user app/profile is opened.
// Build first: npm run build. Requires Playwright + Chromium and Python with Pillow.
// Optional env: PLAYWRIGHT_MODULE, CHROMIUM_EXECUTABLE, PYTHON_EXECUTABLE.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const site = join(root, 'dist/site'), tmp = join(root, 'dist/readme-capture')
const out = join(root, 'docs/images/readme')
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png' }
const shell = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="stylesheet" href="/assets/fonts.css"><style>
*{box-sizing:border-box}body{margin:0;background:#11131a;color:#ede7da;font-family:"Segoe UI","Microsoft YaHei",sans-serif}figure{margin:0;position:relative;overflow:hidden}canvas{display:block;width:100%;height:100%}.label{font-size:20px;line-height:1.4;color:#ede7da;display:flex;gap:10px;align-items:baseline}.label small{font-family:"Bricolage Grotesque",sans-serif;font-size:14px;font-weight:500;color:#b9b5aa}.tag{position:absolute;left:24px;bottom:24px;padding:10px 16px;background:#11131ae8;border:1px solid #d8b77955;border-radius:8px;z-index:2}.fx{background:center/cover no-repeat;position:relative}.fx:before{content:"";position:absolute;inset:0;background:#070a1766}.fx canvas{position:relative}.grid{display:grid;gap:12px;padding:16px}figcaption{padding:11px 14px;background:#191c26}.grid .label{font-size:18px}.grid .label small{font-size:12px}.pattern canvas{height:206px}.orn{padding:16px 20px;background:#191c26}.orn .label{padding:0 0 10px}.composer{position:relative;height:136px;border:1px solid #bba06d66;border-radius:13px;padding:34px 20px 14px;background:#1e2330;color:#b8b8ba;--cc-ac:#dbb877;--cc-bg:#1e2330;--cc-bd:#545057}.ph{font-size:14px;margin:8px 0 25px}.tools{display:flex;align-items:center;gap:12px;font-size:12px}.tools .pill{border:1px solid #ffffff18;border-radius:20px;padding:4px 8px}.send{margin-left:auto;border-radius:50%;background:#dbb877;color:#191c26;width:24px;height:24px;text-align:center;line-height:24px}
</style><main id="capture"></main></html>`
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://local').pathname
    if (pathname === '/readme-capture') { res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' }).end(shell); return }
    if (/^\/readme-image\/orn-[a-z]+\.png$/.test(pathname)) { const bytes=await readFile(join(tmp, pathname.split('/').at(-1))); res.writeHead(200, { 'Content-Type': 'image/png' }).end(bytes); return }
    const file = resolve(site, '.' + decodeURIComponent(pathname) + (pathname.endsWith('/') ? 'index.html' : ''))
    if (!file.startsWith(site + sep)) { res.writeHead(403).end(); return }
    const bytes = await readFile(file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(bytes)
  } catch { res.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
await mkdir(tmp, { recursive: true })
await mkdir(join(tmp, 'frames'), { recursive: true })
await mkdir(out, { recursive: true })
const errors = []
let browser
// Each effect is on for two seconds: long enough for a gust to pass, a firefly to flash, a meteor to cross.
const CLIP_FRAMES = 40
let frameCount = 0
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE })
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1, reducedMotion: 'no-preference', locale: 'zh-CN' })
  page.on('pageerror', e => errors.push(e.message))
  // Advance the unmodified engine's animation callbacks at exact 50 ms intervals.
  // Seed randomness for repeatable particles, without changing their rendering code.
  await page.addInitScript(() => {
    let seed = 31031, id = 0, now = 1000
    Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    window.reseed = n => { seed = n >>> 0 }
    const callbacks = new Map()
    window.requestAnimationFrame = callback => { callbacks.set(++id, callback); return id }
    window.cancelAnimationFrame = key => callbacks.delete(key)
    window.advance = (steps = 1) => { for (let i = 0; i < steps; i++) { now += 50; const list = [...callbacks.values()]; callbacks.clear(); list.forEach(fn => fn(now)) } }
  })
  await page.goto(base + '/readme-capture')
  await page.evaluate(async () => {
    window.ambient = await import('/engine/ambient.js')
    window.decor = await import('/engine/decor.js')
    window.names = { snow:['飘雪','Snow'], petals:['花瓣','Petals'], leaves:['落叶','Leaves'], rain:['细雨','Rain'], feathers:['羽毛','Feathers'], stars:['星光','Stars'], meteors:['流星雨','Meteor shower'], aurora:['极光','Aurora'], sunbeams:['光柱','Sunbeams'], bokeh:['光斑','Bokeh'], sparkles:['闪光','Sparkles'], fireflies:['萤火','Fireflies'], mist:['薄雾','Mist'], clouds:['云影','Clouds'], ripples:['涟漪','Ripples'], lanterns:['孔明灯','Sky lanterns'], bubbles:['气泡','Bubbles'], embers:['余烬','Embers'], dandelion:['蒲公英','Dandelion'], butterflies:['蝴蝶','Butterflies'], cranes:['纸鹤','Paper cranes'] }
    window.catalog = await (await fetch('/data/catalog.json')).json()
    const theme = catalog.themes.find(e => e.id === 'official-astral')
    window.background = '/' + theme.picture.url
    await new Promise((resolve, reject) => { const image = new Image(); image.onload = resolve; image.onerror = reject; image.src = background })
    window.label = kind => `<b>${names[kind][0]}</b><small>${names[kind][1]}</small>`
    window.spec = kind => { const d = decor.PARTICLE_DEFAULTS[kind]; return { particles: { kind, density: ['butterflies','meteors'].includes(kind)?1:Math.min(1,d.density+.25), speed:kind==='meteors'?.25:d.speed, size:kind==='meteors'?1:kind==='butterflies'?.85:Math.min(1,d.size+.12), opacity:Math.min(1,d.opacity+.2), color:null }, parallax:0 } }
    await document.fonts.ready
  })
  const sequence = ['petals', 'butterflies', 'rain', 'meteors', 'fireflies', 'lanterns']
  let index = 0
  for (const kind of sequence) {
    await page.evaluate(kind => {
      window.fx?.destroy()
      // Meteors come at random, so two seconds can pass with none: this seed has two in the clip, one of them bright.
      if (kind === 'meteors') reseed(4096)
      document.querySelector('#capture').innerHTML = `<figure class="fx" style="width:960px;height:540px;background-image:url('${background}')"><canvas></canvas><figcaption class="label tag">${label(kind)}</figcaption></figure>`
      window.fx = ambient.startAmbient(document.querySelector('canvas'), spec(kind), { maxRatio:1 })
      advance(kind==='meteors'?8:24) // past the moment an effect takes to come up; the shower's first meteor is then on its way
    }, kind)
    for (let n = 0; n < CLIP_FRAMES; n++) {
      await page.evaluate(() => advance())
      await page.screenshot({ path: join(tmp, 'frames', `frame-${String(index++).padStart(3,'0')}.png`) })
    }
  }
  frameCount = index
  console.log(`Captured ${index} engine frames (20 fps, ${index / 20} seconds)`)
  await page.setViewportSize({ width: 1400, height: 600 })
  await page.evaluate(() => {
    fx.destroy()
    const host = document.querySelector('#capture')
    host.className = 'grid'; host.style.gridTemplateColumns = 'repeat(7,1fr)'
    host.innerHTML = decor.PARTICLE_KINDS.map(k => `<figure><div class="fx" style="height:132px;background-image:url('${background}')"><canvas data-kind="${k}"></canvas></div><figcaption class="label">${label(k)}</figcaption></figure>`).join('')
    window.gridFx = [...host.querySelectorAll('canvas')].map(c => ambient.startAmbient(c, spec(c.dataset.kind), { maxRatio:1 }))
    advance(12)
    gridFx.forEach(f => f.setActive(false))
  })
  await page.locator('#capture').screenshot({ path: join(tmp, 'effects-grid.png') })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.evaluate(async () => {
    gridFx.forEach(f => f.destroy())
    const { PATTERNS, patternColors, paintPattern } = await import('/studio/src/patterns.js')
    const themes = { glow:'sunset', damask:'astral', seigaiha:'aurora', lattice:'ink', fans:'harbor', floral:'sakura', clouds:'dawn', starchart:'stardust', mesh:'aurora', contour:'moss', washi:'press', terrazzo:'slate' }
    const en = ['Glow','Damask','Seigaiha','Ice lattice','Fans','Floral lines','Clouds','Star chart','Mesh aura','Contour lines','Washi paper','Terrazzo']
    const host = document.querySelector('#capture'); host.style.gridTemplateColumns = 'repeat(4,1fr)'
    host.innerHTML = PATTERNS.map((p,i) => `<figure class="pattern"><canvas width="600" height="400"></canvas><figcaption class="label"><b>${p.zh || p.label}</b><small>${p.en || en[i]}</small></figcaption></figure>`).join('')
    PATTERNS.forEach((p,i) => { const item = catalog.themes.find(e => e.id === 'official-'+themes[p.id]); paintPattern(p.id,host.children[i].querySelector('canvas'),patternColors(item.tokens[item.defaultVariant]),11+i,1.7) })
  })
  await page.locator('#capture').screenshot({ path: join(tmp, 'patterns.png') })
  await page.setViewportSize({ width: 1200, height: 760 })
  await page.evaluate(async () => {
    const css = document.createElement('link'); css.rel='stylesheet'; css.href='/shared/preview.css'; document.head.append(css)
    const host = document.querySelector('#capture'); host.className=''; host.style='width:1200px;height:760px'; host.innerHTML=''
    window.preview = await import('/shared/preview.js')
    window.paintEntry = (await import('/assets/site.js')).paintEntry
    window.ornEntry = structuredClone(catalog.themes.find(e => e.id === 'official-harbor'))
    ornEntry.style=null; ornEntry.effects=null; ornEntry.stickers=[]
    window.cc = preview.mountPreview(host,{scene:'home'})
    const style=document.createElement('style'); style.textContent='.cc,.cc *{transition:none!important;animation:none!important}.cc-scene[data-scene="home"] .cc-comp{height:124px!important;width:680px!important}'; document.head.append(style)
    await document.fonts.ready
  })
  const ornamentNames = { filigree:['卷草','Filigree'], baroque:['巴洛克','Baroque'], lace:['蕾丝','Lace'], botanical:['植物','Botanical'], nouveau:['新艺术','Art nouveau'], wave:['青海波','Seigaiha'], celestial:['星图','Celestial'], deco:['几何','Art deco'], circuit:['电路','Circuit'], print:['印刷','Print'], fret:['回纹','Fretwork'], cloud:['祥云','Ruyi clouds'], icecrack:['冰裂','Ice crack'], vine:['藤蔓','Vine'], pixel:['像素边','Pixel'], origami:['纸窗折鹤','Origami lattice'] }
  for (const frame of Object.keys(ornamentNames)) {
    await page.evaluate(frame => {
      ornEntry.presentation={frame,ornamentStrength:1,material:'plain'}
      paintEntry(cc,ornEntry,'dark','/',catalog.tokenOrder)
      advance(4)
    },frame)
    const clip = await page.locator('.cc-scene[data-scene="home"] .cc-comp').boundingBox()
    await page.screenshot({ path:join(tmp,`orn-${frame}.png`), clip })
  }
  await page.setViewportSize({width:1440,height:880})
  await page.evaluate(async names => {
    preview.destroyPreview(cc)
    document.querySelector('link[href="/shared/preview.css"]').remove()
    const host=document.querySelector('#capture'); host.className='grid'; host.style='grid-template-columns:repeat(4,1fr)'
    host.innerHTML=Object.entries(names).map(([id,n])=>`<figure class="orn"><figcaption class="label"><b>${n[0]}</b><small>${n[1]}</small></figcaption><img style="display:block;width:100%;height:120px;object-fit:contain" src="/readme-image/orn-${id}.png"></figure>`).join('')
    await Promise.all([...host.querySelectorAll('img')].map(img=>img.decode()))
  },ornamentNames)
  await page.locator('#capture').screenshot({ path: join(tmp, 'ornaments.png') })
  await page.close()
  // Fresh context: all demo drafts stay in this temporary browser context.
  const studio = await browser.newPage({ viewport:{width:1440,height:1000},deviceScaleFactor:1,reducedMotion:'reduce',locale:'zh-CN' })
  studio.on('pageerror', e => errors.push(e.message))
  await studio.goto(base + '/studio/?lang=zh')
  await studio.locator('#cands button').first().waitFor()
  await studio.locator('#file').setInputFiles(join(site,'media/official-astral/background.webp'))
  await studio.waitForFunction(() => document.querySelector('#cands')?.children.length === 3 && document.querySelector('#focusImg')?.getAttribute('src'))
  await studio.locator('[data-scene="home"]').first().click()
  await studio.locator('#blur').fill('0')
  await studio.locator('#blur').dispatchEvent('input')
  await studio.locator('#blur').dispatchEvent('change')
  // Exercise the studio's actual repair control before taking the screenshot.
  await studio.locator('#readBadge').click()
  if (await studio.locator('#fixAll').isVisible()) await studio.locator('#fixAll').click()
  await studio.locator('#sheetClose').click()
  await studio.waitForFunction(() => document.querySelector('#readBadge')?.dataset.state === 'ok')
  await studio.waitForTimeout(4000)
  await studio.evaluate(() => document.fonts.ready)
  await studio.screenshot({ path: join(tmp,'studio.png') })
  await studio.close()
  if (errors.length) throw new Error(errors.join('\n'))
} finally {
  await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
}

// Pillow uses the installed libwebp encoder; no global dependencies are installed.
const encode = `from PIL import Image
from pathlib import Path
import json
root=Path(${JSON.stringify(root)})
tmp=root/'dist/readme-capture'; out=root/'docs/images/readme'
frames=[Image.open(tmp/'frames'/f'frame-{n:03}.png').convert('RGB') for n in range(${frameCount})]
frames[0].save(out/'effects.webp',save_all=True,append_images=frames[1:],duration=50,loop=0,quality=75,method=6,minimize_size=True)
for name in ['effects-grid','ornaments','patterns','studio']:
    img=Image.open(tmp/(name+'.png')).convert('RGB')
    if name=='studio': img=img.resize((1280,889),Image.Resampling.LANCZOS)
    img.save(out/(name+'.webp'),quality=88,method=6)
# The existing banner is fitted, without repainting or cropping its content.
banner=Image.open(out/'banner.webp').convert('RGB')
social=Image.new('RGB',(1280,640),banner.getpixel((0,0)))
banner.thumbnail((1216,576),Image.Resampling.LANCZOS)
social.paste(banner,((1280-banner.width)//2,(640-banner.height)//2))
social.save(out/'social-preview.png',optimize=True)
report=[]
for name in ['effects.webp','effects-grid.webp','ornaments.webp','patterns.webp','studio.webp','social-preview.png']:
    p=out/name; img=Image.open(p); duration=0
    for n in range(getattr(img,'n_frames',1)):
        img.seek(n); img.load(); duration+=img.info.get('duration',0)
    row=dict(file=name,width=img.width,height=img.height,frames=getattr(img,'n_frames',1),duration_ms=duration,bytes=p.stat().st_size)
    assert row['bytes'] <= (3*1024*1024 if name=='effects.webp' else 1024*1024 if name=='social-preview.png' else 500*1024), row
    report.append(row)
(tmp/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False,indent=2))
`
await writeFile(join(tmp,'encode.py'),encode)
console.log(execFileSync(process.env.PYTHON_EXECUTABLE || 'python',[join(tmp,'encode.py')],{encoding:'utf8'}))
