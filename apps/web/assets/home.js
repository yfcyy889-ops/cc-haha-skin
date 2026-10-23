import { W, mountPreview, setScene } from '../shared/preview.js'
import { putInbox } from '../shared/drafts.js'
import { LANG, esc, getApi, loadCatalog, paintEntry, renderChrome, t, themeCard, themeName, toast } from './site.js'
import { UI_PROFILE_GROUPS } from '../engine/profiles.js'

const BASE = './'
renderChrome({ base: BASE, active: 'home' })
const $ = s => document.querySelector(s)

const frame = $('#frame')
const cc = mountPreview(frame, { scene: 'home', label: t('套上主题的 cc-haha 界面示意图') })
cc.style.visibility = 'hidden' // until the first theme is painted
new ResizeObserver(([it]) => { cc.style.transform = `scale(${it.contentRect.width / W})` }).observe(frame)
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
$('#file').onchange = e => openInStudio(e.target.files[0])
let depth = 0
frame.addEventListener('dragenter', e => { e.preventDefault(); depth++; $('#drop').hidden = false })
frame.addEventListener('dragover', e => e.preventDefault())
frame.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('#drop').hidden = true } })
frame.addEventListener('drop', e => { e.preventDefault(); depth = 0; $('#drop').hidden = true; openInStudio([...e.dataTransfer.files][0]) })

/* ── showcase and featured themes ──────────────────────────── */
loadCatalog(BASE).then(catalog => {
  const official = catalog.themes.filter(e => e.kind === 'official')
  const first = official.find(e => e.id === 'official-aurora') || official[0]
  const picker = $('#picker')
  let selected = first, variant = null
  const show = entry => {
    selected = entry
    const mode = variant || entry.defaultVariant
    paintEntry(cc, entry, mode, BASE, catalog.tokenOrder)
    cc.style.visibility = ''
    picker.querySelectorAll('.pick').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === entry.id)))
    $('#heroThemeName').textContent = themeName(entry)
    $('#heroIndex').textContent = `${String(official.indexOf(entry) + 1).padStart(2, '0')} / ${String(official.length).padStart(2, '0')}`
    $('#heroLight').setAttribute('aria-pressed', String(mode === 'light')); $('#heroDark').setAttribute('aria-pressed', String(mode === 'dark'))
    $('#cap').innerHTML = `${esc(t(mode === 'dark' ? '「{name}」，深色版。' : '「{name}」，浅色版。', { name: themeName(entry) }))}${t('示意界面，按 cc-haha v0.7.3 绘制，背景透出的程度和 cc-haha 实际一致。')} <a href="${BASE}theme/?id=${encodeURIComponent(entry.id)}">${t('查看这个主题')}</a>`
  }
  picker.innerHTML = official.map(e => {
    const T = e.tokens[e.defaultVariant]
    return `<button type="button" class="pick" data-id="${e.id}" aria-pressed="false"><span class="sw" aria-hidden="true"><i style="background:${T.bg}"></i><i style="background:${T.ac}"></i></span>${esc(themeName(e))}</button>`
  }).join('') + `<a class="more" href="${BASE}themes/">${t('更多主题 →')}</a>`
  picker.onclick = e => { const b = e.target.closest('.pick'); if (b) show(official.find(o => o.id === b.dataset.id)) }
  $('#heroLight').onclick = () => { variant = 'light'; show(selected) }
  $('#heroDark').onclick = () => { variant = 'dark'; show(selected) }
  $('#styleShelf').innerHTML = UI_PROFILE_GROUPS.map((g, i) => `<a data-category="${g.id}" href="${BASE}themes/?category=${g.id}"><span class="style-mark style-mark-${g.id}" aria-hidden="true"><i></i><i></i><i></i></span><span><b>${esc(LANG === 'en' ? g.en : g.name)}</b><small>${g.profiles.map(p => esc(LANG === 'en' ? p.en : p.name)).join(' / ')}</small></span><span class="style-arrow" aria-hidden="true">↗</span></a>`).join('')
  if (first) show(first)
  $('#featured').replaceChildren(...official.map(e => themeCard(e, { base: BASE, order: catalog.tokenOrder })))
  $('#allLink').textContent = t('看全部 {n} 个主题 →', { n: catalog.themes.length })
}).catch(() => {
  $('#cap').textContent = t('主题目录读不出来。请用 npm run site 启动本地网站后再打开。')
})
getApi(BASE).then(h => {
  const el = $('#communityStatus')
  const ready = h?.github === true || h?.devLogin === true
  el.textContent = t(ready ? '登录后可用' : h ? '待配置 GitHub 登录' : '连接网站后可用')
  el.classList.toggle('ok', ready)
  el.classList.toggle('wip', !ready)
})
