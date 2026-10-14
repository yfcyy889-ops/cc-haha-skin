import * as E from '../engine/index.js'
import { SCENES, W, mountPreview, setScene } from '../shared/preview.js'
import { REPO, api, copy, esc, fmtBytes, fmtDate, getMe, kindBadge, loadCatalog, loginErrorNote, openLogin, paintEntry, popularity, renderChrome, toast } from './site.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'themes' })
loginErrorNote()

const $ = s => document.querySelector(s)
const params = new URLSearchParams(location.search)
const view = { scene: 'home', variant: 'light' }

const LICENSE_TEXT = {
  cc0: '可以自由使用、修改、再发布，不需要署名。',
  remix: '可以自用，也可以改了再发布，但要写明原作者。从“以此制作”开始，原作者会自动记在“改自”里。',
  personal: '可以下载自用。不能再发布，也不能以它为起点做新作品再发布。',
  reserved: '作者保留所有权利：可以下载自用，不能再发布或改作。',
}
const KEY_COLORS = [['bg', '底色'], ['s0', '侧栏'], ['s1', '次级面'], ['bd', '边框'], ['t1', '正文'], ['t2', '次要文字'], ['t3', '弱文字'], ['ac', '强调'], ['ok', '成功'], ['wn', '警告'], ['er', '错误'], ['info', '信息']]

/** A theme that only exists as a theme code: build what the page needs in the browser. */
function entryFromCode(code) {
  const { inputs, overrides } = E.decodeShareCode(code)
  const keep = o => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => E.EDITABLE_TOKENS.includes(k) && E.parseHex(v)).map(([k, v]) => [k, E.hex(E.parseHex(v))]))
  const design = {
    mode: inputs.mode, nh: inputs.nh, nc: E.clamp(inputs.nc, 0, 0.04), ah: inputs.ah, acc: E.clamp(inputs.acc, 0.02, 0.2),
    radius: E.clamp(inputs.radius ?? 1, 0.4, 1.6), overrides: { light: keep(overrides.light), dark: keep(overrides.dark) },
    background: null, name: E.nameFor(inputs, false), author: '', license: 'remix', version: '1.0.0', remixOf: null,
  }
  const tokens = E.designTokens(design)
  const readability = Object.fromEntries(['light', 'dark'].map(v => { const r = E.check(tokens[v]); return [v, { pass: r.filter(x => x.pass).length, total: r.length }] }))
  return {
    id: null, kind: 'code', name: design.name, author: null, license: null, version: '1.0.0', publishedAt: null,
    defaultVariant: design.mode, remixOf: null, tags: [], description: '', radius: design.radius,
    inputs: { nh: design.nh, nc: design.nc, ah: design.ah, acc: design.acc }, picture: null, layout: null, alphas: null,
    tokens, code: E.encodeShareCode({ ...inputs, radius: design.radius }, design.overrides), pack: null, readability, design,
  }
}

function fileName(name) {
  return (name.replace(/[\\/:*?"<>|·\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'theme') + '.zip'
}

function show(entry, catalog, extra = null) {
  const order = catalog ? catalog.tokenOrder : E.TOKEN_ORDER
  document.title = `${entry.name} · cc-haha-skin`
  $('#crumb').textContent = entry.name
  $('#name').textContent = entry.name
  const authorHtml = entry.kind === 'community' ? `<a href="${BASE}author/?login=${encodeURIComponent(entry.author)}">${esc(entry.author)}</a>${entry.authorDev ? '（开发模式账号）' : ''}` : esc(entry.author || '未署名')
  $('#by').innerHTML = entry.kind === 'code' ? '来自主题码 · 只含配色' : `${authorHtml}${entry.publishedAt ? ' · ' + fmtDate(entry.publishedAt) : ''}`
  $('#badges').innerHTML = [
    kindBadge(entry),
    entry.license ? `<span class="badge${entry.license.remix ? '' : ' nolic'}">${esc(entry.license.short)}</span>` : '',
    `<span class="badge">${entry.picture ? '有背景图' : '纯配色'}</span>`,
    `<span class="badge">默认${entry.defaultVariant === 'dark' ? '深色' : '浅色'}</span>`,
    ...(entry.tags || []).map(t => `<span class="badge">${esc(t)}</span>`),
  ].join('')
  $('#desc').textContent = entry.description || ''
  $('#desc').hidden = !entry.description
  $('#demoNote').hidden = entry.kind !== 'demo'

  // preview
  view.variant = entry.defaultVariant
  $('#scenes').innerHTML = SCENES.map(([id, label]) => `<button type="button" data-scene="${id}">${label}</button>`).join('')
  const frame = $('#frame')
  const cc = mountPreview(frame, { scene: view.scene, label: `「${entry.name}」套在 cc-haha 界面上的示意图` })
  new ResizeObserver(([it]) => { cc.style.transform = `scale(${it.contentRect.width / W})` }).observe(frame)
  const paint = () => {
    paintEntry(cc, entry, view.variant, BASE, order)
    setScene(cc, view.scene)
    $('#scenes').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scene === view.scene)))
    $('#variants').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === view.variant)))
    const T = entry.tokens[view.variant]
    $('#pal').innerHTML = KEY_COLORS.map(([k, label]) => `<div><i style="background:${T[k]}"></i><span>${label}</span><code>${T[k]}</code></div>`).join('')
    $('#palNote').textContent = `当前是${view.variant === 'dark' ? '深色' : '浅色'}版。每个主题都带浅色、深色两版，cc-haha 跟随系统时自动切换。`
  }
  $('#scenes').onclick = e => { const b = e.target.closest('button'); if (b) { view.scene = b.dataset.scene; paint() } }
  $('#variants').onclick = e => { const b = e.target.closest('button'); if (b) { view.variant = b.dataset.v; paint() } }
  paint()

  // actions
  const remix = $('#remix')
  const remixOk = entry.kind === 'code' || entry.license?.remix
  if (remixOk) {
    remix.href = entry.kind === 'code' ? `${BASE}studio/#code=${encodeURIComponent(entry.code)}` : `${BASE}studio/?theme=${encodeURIComponent(entry.id)}`
    $('#remixWhy').hidden = false
    $('#remixWhy').textContent = entry.kind === 'code'
      ? '在工坊里打开这套配色，存成一份新草稿。'
      : `在工坊里打开它，存成一份新草稿${entry.license.id === 'cc0' ? '' : '，原作者会记在“改自”里'}。你手上的其他草稿不会被覆盖。`
  } else {
    remix.removeAttribute('href'); remix.setAttribute('aria-disabled', 'true'); remix.setAttribute('role', 'link')
    $('#remixWhy').hidden = false
    $('#remixWhy').textContent = `作者选择了“${entry.license.label}”，所以不能以它为起点再发布。可以下载自用。`
  }
  const dl = $('#download')
  dl.download = fileName(entry.name)
  if (entry.pack) dl.href = BASE + entry.pack.url
  else dl.onclick = async ev => {
    ev.preventDefault()
    const files = await E.buildThemePack(entry.design, null, { createdAt: new Date().toISOString() })
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([E.writeZip(files)], { type: 'application/zip' })); a.download = dl.download; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    toast('主题包已开始下载。')
  }
  $('#copyLink').onclick = () => copy(location.href, '链接已复制。网站上线前，这个链接只能在你自己的电脑上打开。')
  $('#copyCode').onclick = () => copy(entry.code, entry.picture ? '主题码已复制：只含配色，不含背景图。' : '主题码已复制，发给朋友就能看到同一套配色。')

  // licence, lineage, facts
  $('#lic').textContent = entry.license ? `${entry.license.label}。${LICENSE_TEXT[entry.license.id] || ''}` : '主题码只带配色，不带作者和许可信息。'
  const byId = new Map((catalog?.themes || []).map(t => [t.id, t]))
  const kids = extra?.remixes?.length ? extra.remixes : (catalog?.themes || []).filter(t => t.remixOf && t.remixOf.id === entry.id)
  const lin = $('#lineage')
  const link = (id, label) => byId.has(id) || /^t-/.test(id) ? `<a href="?id=${encodeURIComponent(id)}">${esc(label)}</a>` : esc(label)
  const rows = []
  if (entry.remixOf) rows.push(`<p>改自 ${link(entry.remixOf.id, `「${entry.remixOf.name}」`)}${entry.remixOf.author ? `，作者 ${esc(entry.remixOf.author)}` : ''}</p>`)
  if (kids.length) rows.push(`<p>以它为起点的作品：${kids.map(k => link(k.id, `「${k.name}」`)).join('、')}</p>`)
  lin.insertAdjacentHTML('beforeend', rows.join(''))
  lin.hidden = !rows.length

  const r = entry.readability
  const allPass = ['light', 'dark'].every(v => r[v].pass === r[v].total)
  $('#facts').innerHTML = [
    ['版本', entry.version],
    entry.publishedAt && ['发布', fmtDate(entry.publishedAt)],
    entry.pack && ['大小', fmtBytes(entry.pack.bytes)],
    ['背景图', entry.picture ? `有${entry.picture.w ? `（${entry.picture.w}×${entry.picture.h}）` : ''}` : '没有，纯配色'],
    ['可读性', `<span class="${allPass ? 'ok' : ''}">浅色 ${r.light.pass}/${r.light.total} · 深色 ${r.dark.pass}/${r.dark.total}</span><br><small style="color:var(--ink-3)">按 cc-haha 的规则：小字 4.5:1，控件边框 3:1${entry.picture ? '；背景上的文字在工坊里按图片像素另测' : ''}</small>`],
    ['适用于', 'cc-haha 0.7 起的 61 个颜色变量'],
    entry.pack && ['SHA-256', `<span class="mono" title="${entry.pack.sha256}">${entry.pack.sha256.slice(0, 16)}…</span>`],
  ].filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')
  $('#patchLink').href = `${REPO}/tree/main/integrations/cc-haha`
  if (extra) community(entry, extra)

  $('#loading').hidden = true
  $('#view').hidden = false
}

/* ── community themes: favourite, report, versions ─────────── */
const REPORT_REASONS = [['copyright', '侵犯版权（用了别人的图或作品）'], ['person', '涉及真人肖像或隐私'], ['offensive', '令人不适或违法的内容'], ['broken', '主题有问题（看不清、装不上）'], ['other', '其他']]

function community(entry, extra) {
  $('#socialRow').hidden = false
  const fav = $('#fav')
  const paintFav = (on, n) => { fav.setAttribute('aria-pressed', String(on)); fav.textContent = on ? `已收藏${n >= 10 ? ' · ' + n : ''}` : '收藏' }
  paintFav(extra.favorited, entry.stats.favorites)
  fav.onclick = async () => {
    if (!(await getMe(BASE))) { openLogin(BASE, '登录后可以收藏主题，在“我的作品和收藏”里找到它们。'); return }
    const on = fav.getAttribute('aria-pressed') !== 'true'
    try { const r = await api(BASE, `api/themes/${entry.id}/favorite`, { method: on ? 'PUT' : 'DELETE' }); paintFav(r.favorited, r.favorites); toast(on ? '已收藏。' : '已取消收藏。') }
    catch (e) { toast(e.message) }
  }
  $('#reportBtn').onclick = async () => {
    if (!(await getMe(BASE))) { openLogin(BASE, '举报需要登录，这样审核员有问题时可以找到你。'); return }
    reportDialog(entry)
  }
  if (extra.mine) $('#socialRow').insertAdjacentHTML('beforeend', `<a class="btn" href="${BASE}submit/?theme=${encodeURIComponent(entry.id)}">投新版本</a>`)
  const stats = popularity(entry)
  $('#stats').hidden = !stats
  $('#stats').textContent = stats
  const list = extra.versions || []
  $('#versionsBox').hidden = !list.length
  $('#versions').innerHTML = list.map((v, i) => `<li><b>${esc(v.version)}</b><span>${fmtDate(v.publishedAt)} · ${fmtBytes(v.bytes)}${i === 0 ? ' · 当前版本' : ''}</span><a href="${BASE}${v.url}" download>下载</a></li>`).join('')
}

function reportDialog(entry) {
  let dlg = document.getElementById('reportDialog')
  if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'reportDialog'; dlg.className = 'modal'; dlg.setAttribute('aria-labelledby', 'reportTitle'); document.body.appendChild(dlg) }
  dlg.innerHTML = `<form method="dialog" class="modal-box">
    <h2 id="reportTitle">举报「${esc(entry.name)}」</h2>
    <p class="hint">审核员会看到你的用户名、原因和说明。核实后主题会被下架，下架原因会显示在主题页上。</p>
    <div class="radios" role="radiogroup" aria-label="原因">${REPORT_REASONS.map(([v, l], i) => `<label class="check"><input type="radio" name="reason" value="${v}"${i === 0 ? ' checked' : ''}>${l}</label>`).join('')}</div>
    <label class="field"><span>说明（选“其他”时必填）</span><textarea id="reportDetail" maxlength="1000" placeholder="比如：背景图是某某摄影师的作品，原图在……"></textarea></label>
    <p class="err" id="reportErr" hidden></p>
    <div class="row"><button class="btn ghost" value="cancel">取消</button><button class="btn primary" type="button" id="reportGo">提交举报</button></div>
  </form>`
  dlg.querySelector('#reportGo').onclick = async () => {
    try {
      const r = await api(BASE, `api/themes/${entry.id}/reports`, { method: 'POST', json: { reason: dlg.querySelector('input[name="reason"]:checked').value, detail: dlg.querySelector('#reportDetail').value } })
      dlg.close(); toast(r.message)
    } catch (e) { const er = dlg.querySelector('#reportErr'); er.textContent = e.message; er.hidden = false }
  }
  dlg.showModal()
}

function missing(why, title) {
  $('#loading').hidden = true
  $('#crumb').textContent = title ? '已下架' : '找不到'
  if (title) $('#missingTitle').textContent = title
  if (why) $('#missingWhy').textContent = why
  $('#missing').hidden = false
}

const id = params.get('id'), code = params.get('code')
if (code) {
  let entry = null
  try { entry = entryFromCode(code) } catch (e) { missing(e.message) }
  if (entry) loadCatalog(BASE).catch(() => null).then(c => show(entry, c))
} else if (id && /^t-/.test(id)) {
  // a community theme: always ask the API, so a take-down shows at once
  loadCatalog(BASE).catch(() => null).then(async c => {
    try {
      const d = await api(BASE, `api/themes/${encodeURIComponent(id)}`)
      show(d.theme, c, d)
    } catch (e) {
      if (e.status === 410) {
        missing(`「${e.body.name}」已被下架。原因：${e.body.removed.reason || '未说明'}。已经下载的副本不受影响。`, '这个主题已下架')
        const me = await getMe(BASE)
        if (me?.admin) {
          $('#missing').insertAdjacentHTML('beforeend', '<p style="margin-top:12px"><button class="btn" type="button" id="restore">恢复这个主题（审核员）</button></p>')
          $('#restore').onclick = async () => { try { await api(BASE, `api/admin/themes/${encodeURIComponent(id)}/restore`, { method: 'POST' }); location.reload() } catch (err) { toast(err.message) } }
        }
      }
      else missing(e.status === 404 ? null : '读取失败：' + e.message)
    }
  })
} else if (id) {
  loadCatalog(BASE).then(c => {
    const entry = c.themes.find(t => t.id === id)
    entry ? show(entry, c) : missing()
  }).catch(e => missing('主题目录读不出来：' + e.message))
} else {
  missing('链接里没有指明是哪个主题。')
}
