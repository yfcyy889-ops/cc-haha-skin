import { W, mountPreview, setScene, destroyPreview } from '../shared/preview.js'
import { putInbox } from '../shared/drafts.js'
import { LANG, esc, getApi, paintEntry, renderChrome, t, themeCard, themeName, toast } from './site.js'
import { UI_PROFILE_GROUPS } from '../engine/profiles.js'

const BASE = './'
renderChrome({ base: BASE, active: 'home' })
const $ = s => document.querySelector(s)

const frame = $('#frame')
const cc = mountPreview(frame, { scene: 'home', label: t('套上主题的 cc-haha 界面示意图') })
cc.style.visibility = 'hidden' // the HTML poster remains until a theme is painted
new ResizeObserver(([it]) => { cc.style.transform = `scale(${it.contentRect.width / W})` }).observe(frame)
const previewControls = [$('#heroLight'), $('#heroDark'), ...$('#heroScenes').querySelectorAll('button')]
previewControls.forEach(button => { button.disabled = true })
$('#heroScenes').onclick = e => {
  const button = e.target.closest('button[data-scene]'); if (!button) return
  setScene(cc, button.dataset.scene)
  $('#heroScenes').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === button)))
}

/* ── a picture straight into the studio ────────────────────── */
async function openInStudio(file) {
  if (!file) return
  if (file.type && !file.type.startsWith('image/')) { toast(t('这不是图片文件，请选 JPG、PNG 或 WebP。')); return }
  try {
    await putInbox(file)
    location.href = `${BASE}studio/?from=inbox`
  } catch {
    toast(t('这个浏览器不允许在本地暂存图片。已打开工坊，请在里面再选一次图片。'))
    setTimeout(() => { location.href = `${BASE}studio/` }, 1600)
  }
}
$('#pickImg').onclick = () => $('#file').click()
$('#pickImg').disabled = false
$('#file').onchange = e => openInStudio(e.target.files[0])
let depth = 0
frame.addEventListener('dragenter', e => { e.preventDefault(); depth++; $('#drop').hidden = false })
frame.addEventListener('dragover', e => e.preventDefault())
frame.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('#drop').hidden = true } })
frame.addEventListener('drop', e => { e.preventDefault(); depth = 0; $('#drop').hidden = true; openInStudio([...e.dataTransfer.files][0]) })

/* ── showcase and featured themes ──────────────────────────── */
// Categories are local data, so neither account nor catalog requests gate them.
$('#styleShelf').innerHTML = UI_PROFILE_GROUPS.map(g => `<a data-category="${g.id}" href="${BASE}themes/?category=${g.id}"><span class="style-mark style-mark-${g.id}" aria-hidden="true"><img src="${BASE}assets/gallery/${g.id}.jpg" width="720" height="456" loading="lazy" alt=""></span><span class="style-copy"><b>${esc(LANG === 'en' ? g.en : g.name)}</b><small>${g.profiles.map(p => esc(LANG === 'en' ? p.en : p.name)).join(' / ')}</small></span><span class="style-arrow" aria-hidden="true">↗</span></a>`).join('')

function homeStatus(stage, text, retry) {
  const status = $('#homeStatus'), button = $('#homeRetry')
  if (!status || !button) return
  status.dataset.stage = stage
  $('#homeStatusText').textContent = text
  status.hidden = false
  button.disabled = false
  button.onclick = retry
}
function clearStatus(stage) {
  const status = $('#homeStatus')
  if (status?.dataset.stage === stage) status.hidden = true
}

function renderCatalog(catalog) {
  const official = catalog.themes.filter(e => e.kind === 'official')
  if (!official.length || official.some(e => !e.tokens?.light || !e.tokens?.dark || !['light', 'dark'].includes(e.defaultVariant))) throw new Error('Invalid official catalog')
  if (official.some(e => e.picture && e.layout && (!e.alphas?.light || !e.alphas?.dark))) throw new Error('Invalid official theme wallpaper')
  // Finish all fallible card rendering before publishing the hero or scheduling
  // comparison listeners. A partial catalog can then be retried as one unit.
  const cards = []
  try {
    for (const entry of official) cards.push(themeCard(entry, { base: BASE, order: catalog.tokenOrder }))
  } catch (error) {
    for (const card of cards) for (const preview of card.querySelectorAll('.cc')) destroyPreview(preview)
    throw error
  }
  const first = official.find(e => e.id === 'official-astral') || official.find(e => e.id === 'official-harbor') || official[0]
  // The collection is artwork-led, but every action still resolves to a real
  // catalog entry. New illustrated works join without changing a theme count.
  const illustrated = official.filter(entry => entry.tags?.some(tag => /^(anime|二次元)$/i.test(tag)))
  const illustratedHost = $('#illustratedCollection')
  if (illustratedHost) {
    const existing = new Map([...illustratedHost.children].map(el => [el.dataset.illustrated, el]))
    illustratedHost.replaceChildren(...illustrated.map(entry => {
      const card = existing.get(entry.id) || document.createElement('article')
      card.className = 'illustrated-work'; card.dataset.illustrated = entry.id
      const params = new URLSearchParams({ theme: entry.id })
      if (LANG === 'en') params.set('lang', LANG)
      const knownPoster = ['official-astral', 'official-sakura'].includes(entry.id)
      const src = knownPoster ? `${BASE}assets/gallery/${entry.id.slice(9)}.jpg` : `${BASE}${entry.picture?.url || ''}`
      const artworkLabel = knownPoster ? t('界面示意') : t('背景图片')
      card.innerHTML = `<a class="illustrated-shot" href="${BASE}theme/?id=${encodeURIComponent(entry.id)}"><img src="${esc(src)}" width="1200" height="760" loading="lazy" alt="${esc(themeName(entry))} · ${artworkLabel}"><span class="work-caption">${artworkLabel}</span></a><div class="illustrated-meta"><div><span class="work-type">${t('插画')} · ${t(entry.defaultVariant === 'light' ? '浅色' : '深色')}</span><h3>${esc(themeName(entry))}</h3></div><a class="work-create" href="${BASE}studio/?${params}">${t('以此制作')} <span aria-hidden="true">↗</span></a></div>`
      return card
    }))
    $('#illustrated').hidden = !illustrated.length
    $('.hero-collection').hidden = !illustrated.length
  }
  const picker = $('#picker')
  let selected = first, variant = null
  const show = entry => {
    selected = entry
    const mode = variant || entry.defaultVariant
    paintEntry(cc, entry, mode, BASE, catalog.tokenOrder)
    cc.style.visibility = ''
    if ($('#heroPoster')) $('#heroPoster').hidden = true
    frame.dataset.ready = 'true'
    previewControls.forEach(button => { button.disabled = false })
    picker.querySelectorAll('.pick').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === entry.id)))
    $('#heroThemeName').textContent = themeName(entry)
    $('#heroIndex').textContent = `${String(official.indexOf(entry) + 1).padStart(2, '0')} / ${String(official.length).padStart(2, '0')}`
    $('#heroLight').setAttribute('aria-pressed', String(mode === 'light')); $('#heroDark').setAttribute('aria-pressed', String(mode === 'dark'))
    const params = new URLSearchParams({ theme: entry.id })
    if (LANG === 'en') params.set('lang', LANG)
    if ($('#heroMake')) $('#heroMake').href = `${BASE}studio/?${params}`
    $('#cap').innerHTML = `${t('界面示意（cc-haha v0.7.3）')} · <a href="${BASE}theme/?id=${encodeURIComponent(entry.id)}">${t('主题详情')}</a>`
  }
  picker.innerHTML = official.map(e => {
    const T = e.tokens[e.defaultVariant]
    return `<button type="button" class="pick" data-id="${esc(e.id)}" aria-pressed="false">${e.picture?.url ? `<img class="pick-image" src="${esc(BASE + e.picture.url)}" alt="" width="112" height="70">` : ''}<span class="sw" aria-hidden="true"><i style="background:${T.bg}"></i><i style="background:${T.ac}"></i></span><span class="pick-name">${esc(themeName(e))}</span></button>`
  }).join('') + `<a class="more" href="${BASE}themes/">${t('更多主题 →')}</a>`
  picker.onclick = e => { const b = e.target.closest('.pick'); if (b) show(official.find(o => o.id === b.dataset.id)) }
  $('#heroLight').onclick = () => { variant = 'light'; show(selected) }
  $('#heroDark').onclick = () => { variant = 'dark'; show(selected) }
  show(first)
  // An optional comparison-module outage must not disable the whole homepage.
  let timer
  Promise.race([
    import('./style-compare.js'),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Comparison module timed out')), 8000) }),
  ]).then(({ initStyleCompare }) => {
    initStyleCompare($('#styleCompare'), catalog, BASE)
    clearStatus('compare')
  }).catch(error => {
    console.warn('Home style comparison unavailable:', error)
    homeStatus('compare', t('风格对照暂未加载，其他功能仍可使用。'), () => location.reload())
  }).finally(() => clearTimeout(timer))
  $('#featured').replaceChildren(...cards)
  $('#allLink').textContent = t('全部主题 →')
}

async function loadHomepage() {
  clearStatus('catalog')
  if ($('#homeRetry')) $('#homeRetry').disabled = true
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    // The homepage shows official themes only. Community health and moderation
    // are separate requests and must never delay this static catalog.
    const response = await fetch(BASE + 'data/catalog.json', { cache: 'no-store', signal: controller.signal })
    if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`)
    const catalog = await response.json()
    if (!Array.isArray(catalog?.themes) || !Array.isArray(catalog.tokenOrder)) throw new Error('Invalid theme catalog')
    renderCatalog(catalog)
    clearStatus('catalog')
  } catch (error) {
    console.warn('Home catalog unavailable:', error)
    homeStatus('catalog', t('主题加载失败，可重试或直接进入主题库。'), loadHomepage)
  } finally {
    clearTimeout(timer)
  }
}
loadHomepage()
getApi(BASE).then(h => {
  const el = $('#communityStatus')
  const ready = h?.github === true || h?.devLogin === true
  el.textContent = t(ready ? '登录后可用' : h ? '待配置 GitHub 登录' : '连接网站后可用')
  el.classList.toggle('ok', ready)
  el.classList.toggle('wip', !ready)
})
