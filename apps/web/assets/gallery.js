import { HUES, LANG, authorName, esc, hueFamily, loadCatalog, loginErrorNote, renderChrome, t, themeCard, themeDescription, themeName, themeTags } from './site.js'
import { UI_PROFILE_GROUPS, profileGroup } from '../engine/profiles.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'themes' })
loginErrorNote()

const $ = s => document.querySelector(s)
const FILTERS = ['q', 'tone', 'hue', 'pic', 'src', 'sort', 'category', 'profile']
const state = Object.fromEntries(FILTERS.map(k => [k, '']))
const params = new URLSearchParams(location.search)
for (const k of FILTERS) state[k] = params.get(k) ?? ''
if (!['new', 'name'].includes(state.sort)) state.sort = 'new'
const label = item => LANG === 'en' ? item.en : item.name
const option = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; return o }
$('#styleCategory').replaceChildren(option('', t('全部风格')), ...UI_PROFILE_GROUPS.map(g => option(g.id, label(g))))
function syncProfiles() {
  const group = UI_PROFILE_GROUPS.find(g => g.id === state.category)
  $('#styleProfile').replaceChildren(option('', t('全部小类')), ...(group ? group.profiles : UI_PROFILE_GROUPS.flatMap(g => g.profiles)).map(p => option(p.id, label(p))))
  $('#styleCategory').value = state.category; $('#styleProfile').value = state.profile
}
$('#styleCategory').onchange = e => { state.category = e.target.value; state.profile = ''; render() }
$('#styleProfile').onchange = e => { state.profile = e.target.value; if (state.profile) state.category = profileGroup(state.profile)?.id || ''; render() }

$('#filters').addEventListener('submit', e => e.preventDefault())
$('#hues').innerHTML = HUES.map(h => `<button type="button" class="hue" data-hue="${h.id}" aria-pressed="false"><i class="dot" style="background:${h.swatch}"></i>${h.label}</button>`).join('')

let catalog = null
const cardOf = new Map()

function matches(e) {
  if (state.category && profileGroup(e.style?.profile)?.id !== state.category) return false
  if (state.profile && e.style?.profile !== state.profile) return false
  if (state.tone && e.defaultVariant !== state.tone) return false
  if (state.hue && hueFamily(e) !== state.hue) return false
  if (state.pic === 'yes' && !e.picture) return false
  if (state.pic === 'no' && e.picture) return false
  if (state.src && e.kind !== state.src) return false
  const q = state.q.trim().toLowerCase()
  if (q) {
    // Both languages are searchable, whichever the page is in.
    const hay = [e.name, e.en?.name, e.author, ...(e.tags || []), ...(e.en?.tags || []), e.description, e.en?.description].join(' ').toLowerCase()
    if (!q.split(/\s+/).every(w => hay.includes(w))) return false
  }
  return true
}

function sync() {
  syncProfiles()
  const p = new URLSearchParams()
  for (const k of FILTERS) if (state[k] && !(k === 'sort' && state[k] === 'new')) p.set(k, state[k])
  const qs = p.toString()
  history.replaceState(null, '', qs ? '?' + qs : location.pathname)
  document.querySelectorAll('[data-filter]').forEach(g => g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === state[g.dataset.filter]))))
  document.querySelectorAll('.hue').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.hue === state.hue)))
  if ($('#q').value !== state.q) $('#q').value = state.q
  $('#sort').value = state.sort
}

function render() {
  sync()
  if (!catalog) return
  const list = catalog.themes.filter(matches).sort(state.sort === 'name'
    ? (a, b) => themeName(a).localeCompare(themeName(b), LANG === 'en' ? 'en' : 'zh-CN')
    : (a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || '') || (a.kind === 'official' ? -1 : 1))
  const grid = $('#cards')
  grid.replaceChildren(...list.map(e => {
    if (!cardOf.has(e.id)) cardOf.set(e.id, themeCard(e, { base: BASE, order: catalog.tokenOrder }))
    return cardOf.get(e.id)
  }))
  const filtered = FILTERS.some(k => k !== 'sort' && state[k])
  $('#count').textContent = t(filtered ? '找到 {n} 个主题' : '全部 {n} 个主题', { n: list.length })
  $('#clearTop').hidden = !filtered || !list.length
  $('#empty').hidden = list.length > 0
}

function set(k, v) { state[k] = state[k] === v && k !== 'sort' && k !== 'q' ? '' : v; render() }

document.querySelectorAll('[data-filter]').forEach(g => g.addEventListener('click', e => {
  const b = e.target.closest('button'); if (b) { state[g.dataset.filter] = b.dataset.v; render() }
}))
$('#hues').addEventListener('click', e => { const b = e.target.closest('.hue'); if (b) set('hue', b.dataset.hue) })
let typing
$('#q').addEventListener('input', e => { clearTimeout(typing); typing = setTimeout(() => { state.q = e.target.value; render() }, 120) })
$('#sort').addEventListener('change', e => { state.sort = e.target.value; render() })
const clear = () => { for (const k of FILTERS) state[k] = k === 'sort' ? state.sort : ''; render(); $('#q').focus() }
$('#clear').onclick = clear; $('#clearTop').onclick = clear

render()
loadCatalog(BASE).then(c => {
  catalog = c
  const n = k => c.themes.filter(e => e.kind === k).length
  if (c.mode === 'community') {
    // With the backend, the third source is the community, not the demo works.
    const b = document.querySelector('[data-filter="src"] [data-v="demo"]')
    b.dataset.v = 'community'; b.textContent = t('社区')
    if (state.src === 'demo') state.src = 'community'
    $('#libSummary').textContent = t('{all} 个主题：官方 {official} 个，社区投稿 {community} 个。点开就能看到套在 cc-haha 界面上的样子。', { all: c.themes.length, official: n('official'), community: n('community') })
    if (!n('community')) $('#libSummary').textContent += ' ' + t('还没有通过审核的投稿。')
  } else {
    $('#libSummary').textContent = t('{all} 个主题：官方 {official} 个，演示 {demo} 个。点开就能看到套在 cc-haha 界面上的样子。', { all: c.themes.length, official: n('official'), demo: n('demo') })
  }
  $('#demoNotice').hidden = !n('demo')
  $('#loading').hidden = true
  render()
}).catch(err => {
  $('#loading').innerHTML = t('主题目录读不出来：{error}。请用 <code>npm run site</code> 启动本地网站后再打开。', { error: esc(err.message) })
  $('#libSummary').textContent = ''
})
