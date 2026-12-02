import { HUES, LANG, api, authorName, esc, getApi, hueFamily, loadCatalog, loginErrorNote, renderChrome, t, themeCard, themeDescription, themeName, themeTags } from './site.js'
import { UI_PROFILE_GROUPS, profileGroup } from '../engine/profiles.js'
import { c, field, moreButton, node } from './community-i18n.js'
import { mountRankings } from './community.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'themes' })
loginErrorNote()

const $ = s => document.querySelector(s)
const FILTERS = ['q', 'tag', 'tone', 'hue', 'pic', 'src', 'feat', 'sort', 'category', 'profile']
const state = Object.fromEntries(FILTERS.map(k => [k, '']))
const params = new URLSearchParams(location.search)
for (const k of FILTERS) state[k] = params.get(k) ?? ''
const FEATURED_OFFICIAL = [
  'official-vermilion', 'official-skyport', 'official-claudette', 'official-whitedragon', 'official-whale', 'official-hakimi', 'official-deskcats',
  'official-astral', 'official-sakura',
  'official-harbor', 'official-aurora', 'official-dawn', 'official-stardust', 'official-sunset', 'official-ink', 'official-moss', 'official-press', 'official-slate',
  'official-tactical', 'official-celadon', 'official-neonstreet', 'official-rooftop', 'official-flowerfield',
]
function featuredRank(entry) {
  if (entry.kind === 'official') {
    const idx = FEATURED_OFFICIAL.indexOf(entry.id)
    return idx >= 0 ? idx : 50
  }
  if (entry.kind === 'community') return 20
  return 100
}

if (!['featured', 'new', 'name', 'likes', 'downloads', 'views'].includes(state.sort)) state.sort = 'featured'
$('#sort').prepend(node('option', c('推荐', 'Featured'), { value: 'featured' }))
for (const [value, label] of [['likes', c('最多点赞', 'Most liked')], ['downloads', c('最多下载', 'Most downloaded')], ['views', c('最多浏览', 'Most viewed')]]) $('#sort').append(node('option', label, { value }))
const tagInput = node('input', '', { type: 'text', id: 'tag', value: state.tag, placeholder: c('精确标签', 'Exact tag') })
$('#filters').append(field(c('标签', 'Tag'), tagInput))
tagInput.onchange = () => { state.tag = tagInput.value.trim(); render(); refreshCommunity() }
const featGroup = document.createElement('div')
featGroup.className = 'fgroup'
const featLab = node('span', c('特性', 'Features'), { id: 'featLab' })
const featPills = document.createElement('div')
featPills.className = 'feats'
featPills.setAttribute('role', 'group')
featPills.setAttribute('aria-labelledby', 'featLab')
featPills.innerHTML = [
  ['fx', c('有动效', 'Effects')],
  ['frame', c('有花纹', 'Ornaments')],
  ['sticker', c('有挂件', 'Stickers')],
  ['pet', c('有桌宠', 'Pet')],
].map(([id, text]) => `<button type="button" class="feat" data-feat="${id}" aria-pressed="false">${esc(text)}</button>`).join('')
featGroup.append(featLab, featPills)
$('#sort').closest('.fgroup').before(featGroup)
featPills.addEventListener('click', e => { const b = e.target.closest('.feat'); if (b) set('feat', b.dataset.feat) })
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
let health = null, community = [], communityTotal = 0, communityOffset = 0, communityRequest = 0
const cardOf = new Map()
const pagingMessage = node('p', '', { class: 'hint', role: 'status' })
const more = moreButton(() => refreshCommunity(false))
$('#communityPaging').append(pagingMessage, more)

function matches(e) {
  if (state.category && profileGroup(e.style?.profile)?.id !== state.category) return false
  if (state.profile && e.style?.profile !== state.profile) return false
  if (state.tone && e.defaultVariant !== state.tone) return false
  if (state.hue && hueFamily(e) !== state.hue) return false
  if (state.pic === 'yes' && !e.picture) return false
  if (state.pic === 'no' && e.picture) return false
  if (state.src && e.kind !== state.src) return false
  if (state.feat === 'fx' && !(e.effects?.particles || e.effects?.motion)) return false
  if (state.feat === 'frame' && !(e.presentation?.frame && e.presentation.frame !== 'none')) return false
  if (state.feat === 'sticker' && !(e.stickers?.length)) return false
  if (state.feat === 'pet' && !e.pet) return false
  if (state.tag && ![...(e.tags || []), ...(e.en?.tags || [])].some(tag => tag.toLowerCase() === state.tag.toLowerCase())) return false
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
  const p = new URLSearchParams(location.search)
  FILTERS.forEach(key => p.delete(key))
  for (const k of FILTERS) if (state[k] && !(k === 'sort' && state[k] === 'featured')) p.set(k, state[k])
  const qs = p.toString()
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash)
  document.querySelectorAll('[data-filter]').forEach(g => g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === state[g.dataset.filter]))))
  document.querySelectorAll('.hue').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.hue === state.hue)))
  document.querySelectorAll('.feat').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.feat === state.feat)))
  if ($('#q').value !== state.q) $('#q').value = state.q
  $('#sort').value = state.sort
}

function render() {
  sync()
  if (!catalog) return
  const list = [...catalog.themes, ...community].filter(matches).sort(state.sort === 'name'
    ? (a, b) => themeName(a).localeCompare(themeName(b), LANG === 'en' ? 'en' : 'zh-CN')
    : ['likes', 'downloads', 'views'].includes(state.sort) ? (a, b) => (b.stats?.[state.sort] || 0) - (a.stats?.[state.sort] || 0)
      : state.sort === 'new' ? (a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || '') || (a.kind === 'official' ? -1 : 1)
        : (a, b) => featuredRank(a) - featuredRank(b)
          || ((b.stats?.likes || 0) + (b.stats?.downloads || 0)) - ((a.stats?.likes || 0) + (a.stats?.downloads || 0))
          || (b.publishedAt || '').localeCompare(a.publishedAt || ''))
  const grid = $('#cards')
  grid.replaceChildren(...list.map((e, idx) => {
    if (!cardOf.has(e.id)) cardOf.set(e.id, themeCard(e, { base: BASE, order: catalog.tokenOrder, lazy: idx >= 8 }))
    return cardOf.get(e.id)
  }))
  const filtered = FILTERS.some(k => k !== 'sort' && state[k])
  $('#count').textContent = t(filtered ? '找到 {n} 个主题' : '全部 {n} 个主题', { n: list.length })
  $('#clearTop').hidden = !filtered || !list.length
  $('#empty').hidden = list.length > 0 || (health && communityOffset < communityTotal && state.src !== 'official')
  more.hidden = !health || state.src === 'official' || communityOffset >= communityTotal
}

function set(k, v) { state[k] = state[k] === v && k !== 'sort' && k !== 'q' ? '' : v; render() }

document.querySelectorAll('[data-filter]').forEach(g => g.addEventListener('click', e => {
  const b = e.target.closest('button'); if (b) { state[g.dataset.filter] = b.dataset.v; render() }
}))
$('#hues').addEventListener('click', e => { const b = e.target.closest('.hue'); if (b) set('hue', b.dataset.hue) })
let typing
$('#q').addEventListener('input', e => { clearTimeout(typing); typing = setTimeout(() => { state.q = e.target.value; render(); refreshCommunity() }, 180) })
$('#sort').addEventListener('change', e => { state.sort = e.target.value; render(); refreshCommunity() })
const clear = () => { for (const k of FILTERS) state[k] = k === 'sort' ? state.sort : ''; tagInput.value = ''; render(); refreshCommunity(); $('#q').focus() }
$('#clear').onclick = clear; $('#clearTop').onclick = clear

render()
loadCatalog(BASE, { community: false }).then(async c => {
  catalog = c
  health = await getApi(BASE)
  if (health) catalog = { ...c, themes: c.themes.filter(entry => entry.kind === 'official') }
  const n = k => catalog.themes.filter(e => e.kind === k).length
  if (health) {
    // With the backend, the third source is the community, not the demo works.
    const b = document.querySelector('[data-filter="src"] [data-v="demo"]')
    b.dataset.v = 'community'; b.textContent = t('社区')
    if (state.src === 'demo') state.src = 'community'
    await refreshCommunity()
  } else {
    $('#libSummary').textContent = t('{all} 个主题：官方 {official} 个，演示 {demo} 个。点开就能看到套在 cc-haha 界面上的样子。', { all: c.themes.length, official: n('official'), demo: n('demo') })
  }
  $('#demoNotice').hidden = !n('demo')
  $('#loading').hidden = true
  render()
  mountRankings(BASE, catalog, health).then(() => { if (location.hash === '#rankings') $('#rankings').scrollIntoView() }).catch(error => { pagingMessage.textContent = error.message })
}).catch(err => {
  $('#loading').innerHTML = t('主题目录读不出来：{error}。请用 <code>npm run site</code> 启动本地网站后再打开。', { error: esc(err.message) })
  $('#libSummary').textContent = ''
})

async function refreshCommunity(reset = true) {
  if (!health) return
  const version = ++communityRequest
  if (reset) { community = []; communityOffset = 0; communityTotal = 0; cardOf.clear() }
  more.disabled = true
  pagingMessage.textContent = c('正在读取社区作品…', 'Loading community works…')
  const query = new URLSearchParams({ q: state.q.trim(), tag: state.tag, sort: state.sort === 'new' || state.sort === 'featured' ? 'newest' : state.sort, limit: '24', offset: String(communityOffset) })
  try {
    const result = await api(BASE, 'api/themes?' + query)
    if (version !== communityRequest) return
    community.push(...result.themes)
    communityOffset += result.themes.length
    communityTotal = result.total
    $('#libSummary').textContent = c('官方主题与真实社区投稿。社区匹配 {n} 件。', 'Official themes and approved community works. {n} community matches.', { n: result.total })
    pagingMessage.textContent = communityOffset < communityTotal ? c('已读取 {n} / {total} 件社区作品，继续加载可查看其余作品。', 'Loaded {n} of {total} community works. Load more to browse the rest.', { n: communityOffset, total: communityTotal }) : ''
    render()
  } catch (error) { if (version === communityRequest) { pagingMessage.textContent = error.message; more.hidden = false } }
  finally { if (version === communityRequest) more.disabled = false }
}
