import * as E from '../engine/index.js'
import { W, mountPreview, paintPreview } from '../shared/preview.js'
import { takeInbox } from '../shared/drafts.js'
import { THEME_STATUS, api, checklist, esc, fmtBytes, gate, getApi, renderChrome, t } from './site.js'
import { c } from './community-i18n.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'submit' })
const $ = s => document.querySelector(s)
const params = new URLSearchParams(location.search)
const PACK_MESSAGES = { 'not-a-zip': '这不是有效的 .zip 文件。', 'too-large': '主题包超过 32 MB。', 'unsafe-archive': '主题包里有不安全或过大的文件。', 'checksum-mismatch': '主题包里的文件和清单对不上，可能被改动过。' }
const packError = e => (e && e.code && PACK_MESSAGES[e.code] ? t(PACK_MESSAGES[e.code]) : e?.template ? t(e.template, e.params) : e?.message ? t(e.message) : t('主题包读不出来。'))

let pack = null       // { blob, read }
let decorUrls = []
let objectUrl = null
let packSeq = 0

const direct = (await getApi(BASE))?.reviewRequired === false
const submitLabel = direct ? c('提交发布', 'Submit for publication') : t('提交审核')
if (direct) {
  const policy = $('#submitPolicy')
  if (policy) policy.textContent = c('主题通过自动检查后会直接出现在主题库里。', 'Themes appear in the library as soon as they pass the automatic checks.')
  const hint = $('#submitPolicyHint')
  if (hint) hint.textContent = c('发布后的版本会保留。之后的修改请作为新版本提交，新版本也须通过自动检查。', 'Published versions are preserved. Submit later changes as a new version, which must also pass the automatic checks.')
}

const ctx = await gate(BASE, { needLogin: true, why: t('投稿需要登录。浏览、下载、制作主题都不用。') })
if (ctx) init()

async function init() {
  $('#go').textContent = submitLabel
  $('#view').hidden = false
  // where it can go: a new theme, or a new version of one of mine
  try {
    const mine = (await api(BASE, 'api/me/submissions')).themes.filter(x => x.status !== 'removed')
    $('#target').insertAdjacentHTML('beforeend', mine.map(x => `<option value="${esc(x.id)}">${t('新版本：{name}（{status}）', { name: esc(x.preview?.name || x.id), status: THEME_STATUS[x.status] || x.status })}</option>`).join(''))
    const want = params.get('theme')
    if (want && mine.some(x => x.id === want)) $('#target').value = want
  } catch { /* new theme only */ }

  if (params.get('from') === 'studio') {
    let blob = null
    try { blob = await takeInbox('pack') } catch { blob = null }
    if (blob) await usePack(blob, t('从工坊带过来的主题包'))
    else $('#packNote').textContent = t('没收到工坊带过来的主题包（可能等太久了）。回工坊再点一次“投稿到主题库”，或者选一个 .zip。')
  }
  $('#choosePack').onclick = () => $('#file').click()
  $('#file').onchange = e => { const f = e.target.files[0]; if (f) usePack(f, f.name); e.target.value = '' }
  const form = $('#form')
  const source = $('#sourceNote')
  const rights = $('#ownsAssets')
  const consent = $('#peopleNote')
  const updatePeople = () => {
    const hasPeople = form.elements.hasPeople.value === 'yes'
    $('#peopleBox').hidden = !hasPeople
    consent.disabled = !hasPeople
    consent.required = hasPeople
    consent.setCustomValidity('')
  }
  for (const radio of form.elements.hasPeople) radio.onchange = updatePeople
  updatePeople()
  form.noValidate = true
  form.oninput = event => event.target.setCustomValidity?.('')
  form.onsubmit = event => {
    event.preventDefault()
    source.setCustomValidity(source.value.trim().length < source.minLength ? t('请用至少 2 个字符说明背景图和配色的来源。') : '')
    rights.setCustomValidity(rights.checked ? '' : t('请确认你有权发布主题里的图片。'))
    consent.setCustomValidity(consent.required && consent.value.trim().length < consent.minLength ? t('请用至少 4 个字符说明真人肖像已得到本人同意。') : '')
    if (form.reportValidity()) send()
  }
}

async function usePack(blob, label) {
  const seq = ++packSeq
  const error = $('#packErr')
  error.hidden = true
  error.textContent = ''
  $('#formErr').hidden = true
  $('#go').disabled = true
  pack = null
  usePack.observer?.disconnect()
  $('#shot .cc')?.remove()
  $('#shotEmpty').hidden = false
  $('#meta').replaceChildren()
  $('#localChecks').replaceChildren()
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = null
  for (const url of decorUrls) URL.revokeObjectURL(url)
  decorUrls = []
  let read
  try {
    read = await E.readThemePack(await E.readZip(new Uint8Array(await blob.arrayBuffer())))
  } catch (e) {
    if (seq !== packSeq) return
    error.hidden = false
    error.textContent = packError(e)
    return
  }
  if (seq !== packSeq) return
  const d = read.design, info = read.info || {}
  const tokens = E.designTokens(d)

  let nextObjectUrl = null
  let wall = null
  if (read.picture && d.background) {
    nextObjectUrl = URL.createObjectURL(new Blob([read.picture.data], { type: read.picture.mimeType }))
    const img = new Image(); img.src = nextObjectUrl
    try { await img.decode() } catch { /* painted without the picture */ }
    if (seq !== packSeq) { URL.revokeObjectURL(nextObjectUrl); return }
    if (img.naturalWidth) wall = { url: nextObjectUrl, w: img.naturalWidth, h: img.naturalHeight, fx: d.background.fx, fy: d.background.fy, zoom: d.background.zoom, blur: d.background.blur, glass: d.background.glass, workBlur: d.background.workBlur, alphas: E.layoutAlphas(d.background, d.mode) }
  }
  if (seq !== packSeq) { if (nextObjectUrl) URL.revokeObjectURL(nextObjectUrl); return }

  pack = { blob, read }
  objectUrl = nextObjectUrl

  // preview
  const box = $('#shot')
  $('#shotEmpty').hidden = true
  const cc = mountPreview(box, { scene: 'home', mini: true })
  usePack.observer = new ResizeObserver(([it]) => { cc.style.transform = `scale(${it.contentRect.width / W})` })
  usePack.observer.observe(box)
  const blobUrl = f => { const u = URL.createObjectURL(new Blob([f.data], { type: f.mimeType })); decorUrls.push(u); return u }
  const stickers = (d.stickers ?? []).map((s, i) => read.stickers[i] && ({ ...s, url: blobUrl(read.stickers[i]) })).filter(Boolean)
  const attachSprite = layer => (layer?.kind === 'custom' && layer.sprite && read.particleSprites?.[layer.sprite]
    ? { ...layer, spriteUrl: blobUrl(read.particleSprites[layer.sprite]) }
    : layer)
  const previewEffects = d.effects ? {
    ...d.effects,
    particles: attachSprite(d.effects.particles),
    ...(d.effects.second ? { second: attachSprite(d.effects.second) } : {}),
  } : null
  paintPreview(cc, tokens[d.mode], {
    wall, radius: d.radius, order: E.TOKEN_ORDER, presentation: d.presentation ?? null, frameImageUrl: read.frameImage ? blobUrl(read.frameImage) : null, variant: d.mode,
    style: d.style ?? null, syntax: d.style?.syntax ? E.syntaxColors(tokens[d.mode], d.mode) : null, effects: previewEffects, stickers,
  })
  const extras = []
  const particleLabel = layer => t(layer.kind === 'custom' ? E.CUSTOM_PARTICLE_DEFAULTS.label : E.PARTICLE_DEFAULTS[layer.kind].label)
  if (d.effects?.particles) {
    extras.push(d.effects.second ? `${particleLabel(d.effects.particles)} + ${particleLabel(d.effects.second)}` : particleLabel(d.effects.particles))
  }
  if (d.effects?.motion) extras.push(t('画面微动'))
  if (stickers.length) extras.push(t('{n} 个挂件', { n: stickers.length }))
  if (d.pet && read.pet) extras.push(t('桌宠「{name}」', { name: esc(d.pet.name) }) + `<img class="pet-thumb" alt="" src="${blobUrl(read.pet)}">`)

  const lic = info.license ? E.LICENSES[info.license] : null
  $('#meta').innerHTML = [
    [t('来自'), esc(label)],
    [t('名称'), esc(info.name || t('（没有名称）'))],
    [t('作者'), esc(info.author || t('（没填，会显示你的用户名）'))],
    [t('许可'), esc(lic ? t(lic.label) : t('（没写）'))],
    [t('版本'), esc(info.version || '1.0.0')],
    [t('背景图'), read.picture ? t('有') : t('没有，纯配色')],
    extras.length && [t('装饰'), extras.join(' · ')],
    info.remixOf && [t('改自'), `${t('「{name}」', { name: esc(info.remixOf.name) })}${info.remixOf.author ? t('，') + esc(info.remixOf.author) : ''}`],
    [t('大小'), fmtBytes(blob.size)],
  ].filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')

  const primaryFail = E.check(tokens[d.mode]).filter(r => !r.pass).length
  const secondaryFail = E.check(tokens[d.mode === 'light' ? 'dark' : 'light']).filter(r => !r.pass).length
  const failing = primaryFail + secondaryFail
  $('#localChecks').innerHTML = checklist([
    { label: '本地预检，提交后服务器会再完整查一遍', ok: true, level: 'info' },
    { label: '有名称', ok: !!info.name, level: 'error', detail: info.name ? '' : '回工坊“导出 → 作品信息”里填一个名称，重新导出。' },
    { label: '写明了许可', ok: !!lic, level: 'error' },
    { label: '浅色、深色都通过可读性规则', ok: !failing, level: primaryFail ? 'error' : 'warning', ...(failing ? { detailKey: '有 {n} 条没过。回工坊点“一键提高可读性”，重新导出。', params: { n: failing } } : {}) },
  ])
  $('#go').disabled = false
}

async function send() {
  const go = $('#go')
  if (go.disabled) return
  const err = $('#formErr')
  err.hidden = true
  if (!pack) { err.textContent = t('先选一个主题包。'); err.hidden = false; return }
  const people = document.querySelector('input[name="hasPeople"]:checked').value
  const form = new FormData()
  form.set('pack', pack.blob, 'theme.zip')
  form.set('themeId', $('#target').value)
  form.set('description', $('#description').value)
  form.set('tags', $('#tags').value)
  form.set('sourceNote', $('#sourceNote').value)
  form.set('ownsAssets', $('#ownsAssets').checked ? 'yes' : 'no')
  form.set('hasPeople', people)
  form.set('peopleNote', people === 'yes' ? $('#peopleNote').value : '')
  go.disabled = true; go.textContent = t('正在检查…')
  try {
    const r = await api(BASE, 'api/submissions', { method: 'POST', form })
    result(true, r)
  } catch (e) {
    if (e.status === 422 && e.body?.checks) result(false, e.body)
    else { err.textContent = e.message; err.hidden = false }
  } finally {
    go.disabled = false; go.textContent = submitLabel
  }
}

function result(ok, body) {
  const box = $('#result')
  const name = pack?.read.info?.name || t('主题')
  const published = body.status === 'approved'
  const heading = published
    ? c('已发布「{name}」', 'Published “{name}”', { name: esc(name) })
    : t('已提交「{name}」，等待审核', { name: esc(name) })
  const hint = published
    ? c('这个版本已通过自动检查。你可以在主题库或“我的作品和收藏”里查看。', 'This version passed the automatic checks. Find it in the theme library or under My themes and favourites.')
    : t('审核员通过后，它会出现在主题库里。审核进度和驳回原因都在“我的作品和收藏”里。')
  const primary = published
    ? `<a class="btn primary" href="${BASE}theme/?id=${encodeURIComponent(body.themeId)}">${c('查看已发布主题', 'View published theme')}</a>`
    : `<a class="btn primary" href="${BASE}me/">${t('查看我的作品')}</a>`
  box.innerHTML = ok
    ? `<h2>${heading}</h2>
       <p class="hint">${hint}</p>
       <ul class="checklist" style="margin:12px 0">${checklist(body.checks)}</ul>
       <p style="display:flex;gap:8px;flex-wrap:wrap">${primary}<a class="btn" href="${BASE}studio/">${t('回工坊')}</a></p>`
    : `<h2>${t('没有通过自动检查')}</h2>
       <p class="hint">${t('下面标 ✕ 的项目需要改。大多数可以在工坊里改好后重新导出。')}</p>
       <ul class="checklist" style="margin:12px 0">${checklist(body.checks)}</ul>
       <p><button class="btn" type="button" id="back">${t('返回修改')}</button></p>`
  box.hidden = false
  $('#view').hidden = ok
  box.scrollIntoView({ block: 'start' })
  const back = box.querySelector('#back')
  if (back) back.onclick = () => { box.hidden = true; $('#view').hidden = false }
}
