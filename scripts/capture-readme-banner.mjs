// Rebuild the README banners and six style-family tiles from the homepage gallery.
// Run capture-home-gallery.mjs first, then this script, then capture-readme.mjs.
// The cards are shared-renderer mock previews, not native cc-haha screenshots.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { extname, join, resolve, sep } from 'node:path'

const root = resolve(import.meta.dirname, '..'), assets = join(root, 'apps/web/assets')
const tmp = join(root, 'dist/readme-banner-capture'), out = join(root, 'docs/images/readme')
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
const types = { '.css': 'text/css', '.woff': 'font/woff', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' }
const counts = { effects: 15, ornaments: 10, styles: 12 }
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://local').pathname
    if (path === '/') { res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' }).end('<!doctype html><html><body></body></html>'); return }
    const file = resolve(assets, '.' + decodeURIComponent(path))
    if (!file.startsWith(assets + sep)) { res.writeHead(403).end(); return }
    const bytes = await readFile(file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(bytes)
  } catch { res.writeHead(404).end() }
})
await mkdir(tmp, { recursive: true })
await mkdir(out, { recursive: true })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
const banner = lang => {
  const en = lang === 'en'
  const heading = en ? 'Dress up<br><em>cc-haha</em>' : '给 <em>cc-haha</em><br>换一身好看的'
  const description = en
    ? 'Paintings, palettes, ambient effects and ornamental borders in one theme. Pick one, or make your own in the browser.'
    : '背景画、配色、动效和边框花纹，一套主题全包。挑一套现成的，或者用自己的图在浏览器里做一套。'
  const badges = en
    ? [`${counts.effects} effects`, `${counts.ornaments} ornament sets`, `${counts.styles} interface styles`]
    : [`${counts.effects} 种动效`, `${counts.ornaments} 套边框花纹`, `${counts.styles} 种界面风格`]
  return `<!doctype html><html lang="${en ? 'en' : 'zh-CN'}"><meta charset="utf-8"><link rel="stylesheet" href="${base}/fonts.css"><style>
*{box-sizing:border-box}body{margin:0;background:#121317;color:#ede9e0;font-family:"Bricolage Grotesque","Microsoft YaHei",sans-serif}.banner{position:relative;isolation:isolate;width:1600px;height:720px;overflow:hidden;background:radial-gradient(ellipse at 89% 0%,#292e48 0%,#1b1e2d 44%,#121317 87%)}.copy{position:absolute;left:96px;top:148px;width:560px;z-index:3}.kicker{display:flex;gap:14px;align-items:center;margin:0 0 36px;color:#c8b17d;font:500 14px/1.4 "JetBrains Mono",monospace;letter-spacing:.24em}.kicker:before{content:"";height:1px;width:36px;background:currentColor}h1{margin:0 0 30px;font:500 ${en ? '98px/.96' : '96px/1.05'} "Site Serif","Noto Serif SC",Georgia,"Songti SC",serif;letter-spacing:.005em;white-space:nowrap}h1 em{font-style:normal;color:#d1b97f}.description{margin:0;font-size:24px;line-height:1.72;color:#bcb9ad}.badges{display:flex;gap:10px;margin-top:34px}.badges span{padding:8px 16px;border:1px solid #776b50;border-radius:30px;color:#e0d1aa;font-size:16px;white-space:nowrap}.orn{display:flex;gap:12px;align-items:center;width:272px;margin-top:${en ? 38 : 60}px;color:#a58f5e}.orn:before,.orn:after{content:"";height:1px;flex:1;background:linear-gradient(90deg,transparent,currentColor)}.orn:after{transform:rotate(180deg)}.orn i{width:10px;height:10px;transform:rotate(45deg);border:1px solid currentColor}.card{margin:0;position:absolute;padding:12px;border:1px solid #5d574a;border-radius:8px;background:#1a1b22;box-shadow:0 32px 50px #0005}.card img{display:block;width:100%;height:auto}.harbor{left:710px;top:224px;width:630px;transform:rotate(-6deg);z-index:0}.sakura{left:906px;top:88px;width:630px;transform:rotate(5deg);z-index:1}.astral{left:830px;top:300px;width:665px;transform:rotate(-.4deg);z-index:2}
</style><main class="banner" id="capture"><section class="copy"><p class="kicker">${en ? 'THEMES FOR CC-HAHA' : 'CC-HAHA 主题 · 在线工坊'}</p><h1>${heading}</h1><p class="description">${description}</p><div class="badges">${badges.map(text => `<span>${text}</span>`).join('')}</div><div class="orn"><i></i></div></section><figure class="card harbor"><img alt="" src="${base}/gallery/harbor.jpg"></figure><figure class="card sakura"><img alt="" src="${base}/gallery/sakura.jpg"></figure><figure class="card astral"><img alt="" src="${base}/gallery/astral.jpg"></figure></main></html>`
}
const families = [
  ['minimal', '极简主义', '纯粹极简 / 线性设计'],
  ['modern', '现代设计', '玻璃质感 / 柔和界面'],
  ['classic', '复古经典', '纸张印刷 / 经典装饰'],
  ['organic', '自然有机', '自然留白 / 织物肌理'],
  ['expressive', '艺术表现', '叙事插画 / 波普图形'],
  ['digital', '未来科技', '终端界面 / 霓虹界面'],
]
const styles = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="stylesheet" href="${base}/fonts.css"><style>
*{box-sizing:border-box}body{margin:0;background:#f4f1ea;color:#1d1b16;font-family:"Bricolage Grotesque","Microsoft YaHei",sans-serif}main{width:1200px;height:666px;padding:42px 48px;display:grid;grid-template-columns:repeat(3,1fr);gap:26px 24px}figure{margin:0;min-width:0}img{display:block;width:100%;height:240px;object-fit:cover;border:7px solid #fffdf8;border-radius:2px;box-shadow:0 1px 2px #2820120f,0 14px 24px #28201214}figcaption{display:flex;align-items:baseline;gap:10px;margin-top:12px;white-space:nowrap}small{font:400 9px/1.4 "JetBrains Mono",monospace;letter-spacing:.1em;color:#7a5a26}b{font:600 20px/1.4 "Site Serif","Noto Serif SC",serif}span{font-size:10px;color:#6a6458;margin-left:auto}
</style><main id="capture">${families.map(([id, label, description], index) => `<figure><img alt="" src="${base}/gallery/style-${id}.jpg"><figcaption><small>${String(index + 1).padStart(2, '0')}</small><b>${label}</b><span>${description}</span></figcaption></figure>`).join('')}</main></html>`

const errors = []
let browser
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE })
  const page = await browser.newPage({ viewport: { width: 1600, height: 720 }, deviceScaleFactor: 1, locale: 'zh-CN', reducedMotion: 'reduce' })
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.goto(base)
  for (const [name, markup, width, height] of [['banner', banner('zh'), 1600, 720], ['banner-en', banner('en'), 1600, 720], ['styles', styles, 1200, 666]]) {
    await page.setViewportSize({ width, height })
    await page.setContent(markup)
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(image => image.decode())) })
    await page.locator('#capture').screenshot({ path: join(tmp, name + '.png'), animations: 'disabled' })
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
const encode = `from pathlib import Path
from PIL import Image
import json
root=Path(${JSON.stringify(root)})
tmp=root/'dist/readme-banner-capture'; out=root/'docs/images/readme'
report=[]
for name, size in [('banner',(1600,720)),('banner-en',(1600,720)),('styles',(1200,666))]:
    image=Image.open(tmp/(name+'.png')).convert('RGB')
    assert image.size==size, (name,image.size)
    target=out/(name+'.webp'); image.save(target,quality=90,method=6)
    row=dict(file=target.name,width=image.width,height=image.height,bytes=target.stat().st_size)
    assert row['bytes']<=500*1024, row
    report.append(row)
(tmp/'report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
`
await writeFile(join(tmp, 'encode.py'), encode)
console.log(execFileSync(process.env.PYTHON_EXECUTABLE || 'python', [join(tmp, 'encode.py')], { encoding: 'utf8' }))
