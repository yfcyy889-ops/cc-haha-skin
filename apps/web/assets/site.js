/* Pieces every page of the site shares: header and footer, the catalog, theme cards, small helpers. */
import { mountPreview, paintPreview, W } from '../shared/preview.js'

export const REPO = 'https://github.com/yfcyy889-ops/cc-haha-skin'

/** Paths are relative so the site works from any folder, e.g. a GitHub Pages sub-path. */
export function renderChrome({ base, active }) {
  const top = document.querySelector('[data-site-top]')
  if (top) {
    const link = (key, href, label) => `<a href="${base}${href}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`
    top.className = 'site-top'
    top.innerHTML = `<div class="wrap">
      <a class="brand" href="${base}"><b>cc-haha-skin</b></a>
      <nav class="site-nav" aria-label="主导航">${link('themes', 'themes/', '发现主题')}${link('studio', 'studio/', '制作主题')}${link('help', 'help/', '帮助')}<a class="ext" href="${REPO}" rel="noopener">GitHub</a></nav>
      <span class="tag" title="网站还没上线，这是在你电脑上运行的版本">本地预览版</span>
    </div>`
    const onScroll = () => top.classList.toggle('scrolled', scrollY > 4)
    addEventListener('scroll', onScroll, { passive: true }); onScroll()
  }
  const foot = document.querySelector('[data-site-foot]')
  if (foot) {
    foot.className = 'site-foot'
    foot.innerHTML = `<div class="wrap">
      <p>cc-haha-skin 是社区项目，不是 cc-haha 官方出品。代码 MIT，官方主题素材 CC0。</p>
      <nav aria-label="说明文档">
        <a href="${base}help/">帮助</a>
        <a href="${base}help/#install">安装与恢复</a>
        <a href="${REPO}/blob/main/docs/theme-format.md" rel="noopener">主题包格式</a>
        <a href="${REPO}/blob/main/docs/privacy.md" rel="noopener">隐私</a>
        <a href="${REPO}/blob/main/ASSETS-LICENSE.md" rel="noopener">素材许可</a>
      </nav>
    </div>`
  }
}

export function toast(msg) {
  let t = document.querySelector('.toast')
  if (!t) {
    t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite')
    document.body.appendChild(t)
  }
  t.textContent = msg; t.hidden = false
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true }, 3600)
}

export async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done) }
  catch { toast('浏览器不允许直接复制。请手动选中复制：' + (text.length > 60 ? text.slice(0, 60) + '…' : text)) }
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Dates are shown as written (UTC), so a theme published “on the 14th” says the 14th everywhere. */
export function fmtDate(iso) {
  const d = new Date(iso)
  return isNaN(d) ? '' : `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`
}

export function fmtBytes(n) {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
}

/* ── catalog ───────────────────────────────────────────────── */
let catalogPromise = null
export function loadCatalog(base) {
  if (!catalogPromise) {
    catalogPromise = fetch(base + 'data/catalog.json', { cache: 'no-store' }).then(r => {
      if (!r.ok) throw new Error('主题目录读取失败（' + r.status + '）')
      return r.json()
    })
  }
  return catalogPromise
}

/** Colour families for browsing, by accent hue. Below this accent chroma a theme counts as neutral. */
export const HUES = [
  { id: 'red', label: '红', swatch: '#C2453D', test: h => h >= 345 || h < 20 },
  { id: 'orange', label: '橙黄', swatch: '#C98A2B', test: h => h >= 20 && h < 95 },
  { id: 'green', label: '绿', swatch: '#4F8F4A', test: h => h >= 95 && h < 170 },
  { id: 'blue', label: '青蓝', swatch: '#2F7FA8', test: h => h >= 170 && h < 255 },
  { id: 'purple', label: '紫', swatch: '#8A5CC2', test: h => h >= 255 && h < 345 },
  { id: 'neutral', label: '中性', swatch: '#8A9096', test: () => false },
]
export function hueFamily(entry) {
  if (entry.inputs.acc < 0.06) return 'neutral'
  const h = ((entry.inputs.ah % 360) + 360) % 360
  return (HUES.find(f => f.test(h)) || HUES[5]).id
}

/** Wallpaper settings for paintPreview, or null for a theme without a picture. */
export function wallFor(entry, variant, base) {
  if (!entry.picture || !entry.layout) return null
  return { url: base + entry.picture.url, w: entry.picture.w || 1600, h: entry.picture.h || 1000, fx: entry.layout.fx, fy: entry.layout.fy, zoom: entry.layout.zoom, blur: entry.layout.blur, alphas: entry.alphas[variant] }
}

export function paintEntry(cc, entry, variant, base, order) {
  paintPreview(cc, entry.tokens[variant], { wall: wallFor(entry, variant, base), radius: entry.radius, order })
}

/* ── cards ─────────────────────────────────────────────────── */
const sizer = new ResizeObserver(items => {
  for (const it of items) {
    const cc = it.target.querySelector('.cc')
    if (cc) cc.style.transform = `scale(${it.contentRect.width / W})`
  }
})

export function kindBadge(entry) {
  return entry.kind === 'official' ? '<span class="badge official">官方</span>' : entry.kind === 'demo' ? '<span class="badge demo" title="示例数据，不是真实投稿">演示</span>' : ''
}

export function themeCard(entry, { base, order }) {
  const a = document.createElement('a')
  a.className = 'card'
  a.href = `${base}theme/?id=${encodeURIComponent(entry.id)}`
  const v = entry.defaultVariant, T = entry.tokens[v]
  a.innerHTML = `<div class="card-shot"></div>
    <div class="card-meta">
      <b>${esc(entry.name)}</b>
      <span class="badges">${kindBadge(entry)}<span class="sw" aria-hidden="true"><i style="background:${T.bg}"></i><i style="background:${T.s1}"></i><i style="background:${T.ac}"></i></span></span>
      <span class="by">${esc(entry.author || '未署名')} · ${entry.picture ? '有背景图' : '纯配色'} · 默认${v === 'dark' ? '深色' : '浅色'}</span>
    </div>`
  a.setAttribute('aria-label', `${entry.name}，${entry.author || '未署名'}${entry.kind === 'demo' ? '，演示数据' : entry.kind === 'official' ? '，官方主题' : ''}`)
  const shot = a.querySelector('.card-shot')
  const cc = mountPreview(shot, { scene: 'home', mini: true })
  paintEntry(cc, entry, v, base, order)
  sizer.observe(shot)
  return a
}
