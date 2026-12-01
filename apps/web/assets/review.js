import { api, checklist, esc, fmtBytes, fmtDate, gate, miniPreview, renderChrome, t, toast } from './site.js'
import { button, c, field, moreButton, node } from './community-i18n.js'
import { createUserAdminPanel } from './user-admin.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'review' })
const $ = s => document.querySelector(s)
const ACTIONS = Object.fromEntries(Object.entries({ submit: '投稿', withdraw: '撤回', approve: '通过', reject: '驳回', report: '举报', 'report-dismiss': '驳回举报', remove: '下架', restore: '恢复', 'account-delete': '删除账号', 'user-ban': '封禁用户', 'user-unban': '解封用户', 'user-revoke-sessions': '结束用户会话' }).map(([k, v]) => [k, t(v)]))
ACTIONS['review-policy'] = c('更改投稿审核设置', 'Change submission review policy')
ACTIONS['user-delete'] = c('删除用户账号', 'Delete user account')
ACTIONS['comment-report-hide'] = c('隐藏被举报评论', 'Hide reported comment')
ACTIONS['comment-report-dismiss'] = c('驳回评论举报', 'Dismiss comment report')
ACTIONS['comment-delete'] = c('删除评论', 'Delete comment')
let aiReview = null, userAdmin = null, reviewSettings = null

const ctx = await gate(BASE, { needLogin: true, why: t('审核需要用审核员账号登录。') })
if (ctx && !ctx.user.admin) $('#notAdmin').hidden = false
else if (ctx) init()

function tabs() {
  const all = document.querySelectorAll('.tabs button')
  all.forEach(b => {
    b.onclick = () => {
      all.forEach(x => x.setAttribute('aria-selected', String(x === b)))
      document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== b.dataset.tab })
      if (b.dataset.tab === 'audit') audit()
      if (b.dataset.tab === 'aiReview') aiReview.load()
      if (b.dataset.tab === 'users') userAdmin.load()
      if (b.dataset.tab === 'settings') reviewSettings.load()
    }
  })
}

async function init() {
  $('#view').hidden = false
  const commentsPanel = node('section', '', { 'data-panel': 'commentReports', hidden: '' })
  $('.tabs').append(node('button', c('评论举报', 'Comment reports'), { type: 'button', role: 'tab', 'data-tab': 'commentReports', 'aria-selected': 'false' }))
  $('.tabs').append(node('button', c('AI 辅助审核', 'AI-assisted review'), { type: 'button', role: 'tab', 'data-tab': 'aiReview', 'aria-selected': 'false' }))
  $('#view').append(commentsPanel)
  const usersPanel = node('section', '', { id: 'user-admin-panel', 'data-panel': 'users', role: 'tabpanel', 'aria-labelledby': 'review-users-tab', hidden: '' })
  $('.tabs').append(node('button', c('用户管理', 'User management'), { id: 'review-users-tab', type: 'button', role: 'tab', 'aria-controls': 'user-admin-panel', 'data-tab': 'users', 'aria-selected': 'false' }))
  $('#view').append(usersPanel)
  userAdmin = createUserAdminPanel(usersPanel, BASE)
  const settingsPanel = node('section', '', { id: 'review-settings-panel', class: 'panel-box', 'data-panel': 'settings', role: 'tabpanel', 'aria-labelledby': 'review-settings-tab', hidden: '' })
  $('.tabs').append(node('button', c('审核设置', 'Review settings'), { id: 'review-settings-tab', type: 'button', role: 'tab', 'aria-controls': 'review-settings-panel', 'data-tab': 'settings', 'aria-selected': 'false' }))
  $('#view').append(settingsPanel)
  reviewSettings = createReviewSettingsPanel(settingsPanel)
  aiReview = createAiReviewPanel($('#aiReview'))
  tabs()
  await Promise.all([queue(), reports(), commentReports(commentsPanel)])
}

function createReviewSettingsPanel(box) {
  let required = null, busy = false
  const status = node('p', '', { id: 'review-policy-status', role: 'status' })
  const message = node('p', '', { class: 'community-message', role: 'status' })
  const toggle = button('', null, { 'aria-describedby': status.id })
  const refresh = button(c('刷新设置', 'Refresh settings'), null, { class: 'btn ghost' })
  const actions = node('div', '', { class: 'community-actions' })
  actions.append(toggle, refresh)
  box.append(
    node('h2', c('投稿人工审核', 'Manual submission review')),
    node('p', c('此设置仅影响之后收到的新投稿和新版本。已在队列里的投稿仍需人工处理。', 'This setting applies to future submissions and new versions. Items already in the queue still require manual review.')),
    node('p', c('关闭后，新投稿通过自动检查便会直接公开。仍需填写素材来源和权利声明，管理员仍可处理举报和下架作品。', 'When off, new submissions go public as soon as they pass the automatic checks. Asset sources and rights declarations are still required, and administrators can handle reports and take works down.'), { class: 'hint' }),
    status, actions, message,
  )

  function render() {
    box.setAttribute('aria-busy', String(busy))
    status.textContent = required === null
      ? c('当前设置尚未读取。', 'Current policy unavailable.')
      : required ? c('当前已开启人工审核。', 'Manual review is on.') : c('当前通过自动检查后直接发布。', 'Submissions go live after passing the automatic checks.')
    toggle.textContent = required
      ? c('关闭人工审核', 'Turn off manual review')
      : c('开启人工审核', 'Turn on manual review')
    toggle.hidden = required === null
    toggle.disabled = busy || required === null
    refresh.disabled = busy
  }

  async function update(reviewRequired) {
    if (busy) return
    const saving = reviewRequired !== undefined
    busy = true
    message.textContent = saving ? c('正在保存…', 'Saving…') : c('正在读取…', 'Loading…')
    render()
    try {
      const result = await api(BASE, 'api/admin/settings', saving ? { method: 'PATCH', json: { reviewRequired } } : {})
      if (typeof result?.reviewRequired !== 'boolean') throw new Error(c('无法读取审核设置。', 'Could not read the review policy.'))
      required = result.reviewRequired
      message.textContent = saving ? c('审核设置已保存。', 'Review policy saved.') : ''
    } catch (error) {
      required = null
      message.textContent = error.message
    } finally {
      busy = false
      render()
    }
  }

  refresh.onclick = () => update()
  toggle.onclick = () => {
    const next = !required
    const confirmation = next
      ? c('开启人工审核？之后的投稿通过自动检查后会进入待审队列，已公开的版本仍可访问。', 'Turn on manual review? Future submissions will join the queue after passing the automatic checks. Published versions will remain accessible.')
      : c('关闭人工审核？之后的投稿通过自动检查便会公开，已有待审投稿仍留在队列里。', 'Turn off manual review? Future submissions will go public after passing the automatic checks. Existing pending submissions will stay in the queue.')
    if (window.confirm(confirmation)) update(next)
  }
  render()
  return { load: () => update() }
}

function createAiReviewPanel(box) {
  let bundle = null, offset = 0, busy = false
  const message = node('p', '', { class: 'community-message', role: 'status', 'aria-live': 'polite' })
  const range = node('span', '', { class: 'hint' }), list = node('div', '', { class: 'community-list ai-review-list' })
  const prompt = node('textarea', '', { rows: 10, readonly: '', spellcheck: 'false', 'aria-label': c('审核提示词', 'Review prompt') })
  const promptDetails = node('details', '', { class: 'ai-review-prompt' })
  promptDetails.append(node('summary', c('查看审核提示词与返回格式', 'View the review prompt and response format')), prompt)
  const imported = node('textarea', '', { rows: 6, maxlength: 65536, spellcheck: 'false', placeholder: '{"items":[{"versionId":1,"packSha256":"…","recommendation":"manual","reasons":["…"]}]}' })
  const file = node('input', '', { type: 'file', accept: '.json,application/json' })
  const refresh = button(c('刷新待审资料', 'Refresh pending submissions'))
  const previous = button(c('上一页', 'Previous'))
  const next = button(c('下一页', 'Next'))
  refresh.onclick = () => load(offset)
  previous.onclick = () => load(Math.max(0, offset - 20))
  next.onclick = () => load(offset + 20)
  const download = button(c('导出本页待审 JSON', 'Export this page as JSON'), () => {
    if (!bundle) return
    const data = { ...bundle, items: bundle.items.map(item => ({ ...item, pictureUrl: item.pictureUrl ? absolute(item.pictureUrl) : null, packUrl: absolute(item.packUrl) })) }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const anchor = node('a', '', { href: url, download: `ai-review-${offset + 1}.json` })
    document.body.append(anchor); anchor.click(); anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    message.textContent = c('已导出本页 {count} 条待审资料。图片链接需要管理员登录，AI 可能无法访问。', 'Exported {count} pending submissions from this page. Image links require an administrator session; AI may be unable to access them.', { count: bundle.items.length })
  })
  const copyPrompt = button(c('复制审核提示词', 'Copy review prompt'), async () => {
    try {
      await navigator.clipboard.writeText(prompt.value)
      message.textContent = c('审核提示词已复制。请另行提供本页待审 JSON。', 'Review prompt copied. Provide the exported JSON from this page separately.')
    } catch {
      promptDetails.open = true; prompt.focus(); prompt.select()
      message.textContent = c('浏览器未允许自动复制，已选中完整提示词，请手动复制。', 'The browser blocked clipboard access. The complete prompt is selected for manual copying.')
    }
  })
  const save = button(c('导入建议，仅保存供人工参考', 'Import advice for manual review'), async () => {
    if (busy) return
    try {
      const body = adviceInput(imported.value)
      setBusy(true)
      const result = await api(BASE, 'api/admin/ai-review-advice', { method: 'POST', json: body })
      imported.value = ''; file.value = ''
      await load(offset, true)
      message.textContent = c('已保存 {count} 条建议。请回到待审核页逐项人工决定。', 'Saved {count} suggestions. Return to the pending queue to make each decision manually.', { count: result.saved })
    } catch (error) { message.textContent = error.message }
    finally { setBusy(false) }
  })
  const controls = node('div', '', { class: 'community-actions' }), paging = node('div', '', { class: 'community-actions' })
  controls.append(download, copyPrompt, refresh)
  paging.append(previous, range, next)
  const form = node('div', '', { class: 'community-form ai-review-import' })
  form.append(field(c('选择 AI 返回的建议 JSON 文件（最多 64 KB）', 'Choose the AI advice JSON file (up to 64 KB)'), file), field(c('或粘贴建议 JSON', 'Or paste advice JSON'), imported), node('p', c('只接受包含 items 的纯 JSON，每次 1–20 条。不接受 Markdown 代码块；过期版本或不匹配的包指纹会被拒绝。', 'Use plain JSON containing items, 1–20 per import. Markdown fences are not accepted; stale versions or mismatched pack hashes will be rejected.'), { class: 'hint' }), save)
  const back = button(c('返回待审核，人工决定', 'Return to the pending queue'), () => $('.tabs [data-tab="queue"]').click(), { class: 'btn ghost' })
  box.append(node('h2', c('AI 辅助审核', 'AI-assisted review')), node('p', c('这里没有连接 AI 服务，也没有执行 AI 识图。导出资料后交给你信任的 AI，再导入建议；队列中的待审投稿仍由管理员逐项决定是否发布。', 'No AI service is connected and no AI image inspection is performed here. Export the data for an AI you trust, then import its advice. Administrators still decide whether to publish each submission in the queue.')), node('p', c('资料包含尚未公开的投稿。图片和主题包链接需要管理员登录，AI 不一定能访问；无法看图、资料不足或权利证明待确认时，应建议人工核查。', 'The export contains unpublished submissions. Image and theme pack links require an administrator session and may be inaccessible to AI. Unavailable images, missing information and unverified rights should be referred for manual review.'), { class: 'hint' }), controls, promptDetails, form, paging, message, list, back)
  file.onchange = async () => {
    const selected = file.files?.[0]
    if (!selected) return
    try {
      if (selected.size > 65536) throw new Error(c('建议 JSON 不能超过 64 KB。', 'Advice JSON must not exceed 64 KB.'))
      imported.value = await selected.text()
      message.textContent = c('文件已读取。检查内容后点击导入建议。', 'File loaded. Check its contents, then import the advice.')
    } catch (error) { file.value = ''; message.textContent = error.message }
  }
  function absolute(path) { return new URL(BASE + path, location.href).href }
  function setBusy(value) {
    busy = value
    box.setAttribute('aria-busy', String(value))
    for (const control of [refresh, save, file, imported]) control.disabled = value
    previous.disabled = value || offset === 0
    next.disabled = value || !bundle || offset + bundle.items.length >= bundle.total
    download.disabled = value || !bundle?.items.length
    copyPrompt.disabled = value || !bundle?.items.length
  }
  function makePrompt(data) {
    const example = data.items[0]
    const format = { items: [{ versionId: example?.versionId ?? 1, packSha256: example?.packSha256 ?? '0'.repeat(64), recommendation: 'manual', reasons: [c('请人工核对图片与素材权利。', 'Please verify the images and asset rights manually.')] }] }
    return [c('请协助审阅随附的待审主题资料，遵循以下审核规则。只输出纯 JSON，不要 Markdown。', 'Help review the accompanying pending theme data using the following rules. Return only plain JSON without Markdown.'), t(data.instructions), c('返回格式示例（其他条目使用各自的版本编号和原始包指纹）：', 'Example response (use each item’s own version ID and original pack hash):'), JSON.stringify(format, null, 2)].filter(Boolean).join('\n\n')
  }
  async function load(page = offset, importing = false) {
    if (busy && !importing) return
    setBusy(true)
    message.textContent = c('正在读取待审资料…', 'Loading pending submissions…')
    try {
      const result = await api(BASE, `api/admin/ai-review-bundle?limit=20&offset=${page}`)
      offset = result.offset; bundle = result
      if (!result.items.length && offset > 0 && result.total > 0) {
        await load(Math.floor((result.total - 1) / 20) * 20, true)
        return
      }
      prompt.value = makePrompt(result)
      range.textContent = result.total ? c('{start}–{end} / {total}', '{start}–{end} of {total}', { start: Math.min(offset + 1, result.total), end: offset + result.items.length, total: result.total }) : c('暂无待审投稿', 'No pending submissions')
      list.replaceChildren(...result.items.map(item => {
        const article = node('article', '', { id: `ai-review-${item.versionId}` })
        article.append(node('h3', `${item.name} · ${item.version}`), node('p', c('版本编号 {id} · 主题包 SHA-256：{hash}', 'Version ID {id} · Pack SHA-256: {hash}', { id: item.versionId, hash: item.packSha256 }), { class: 'hint ai-review-hash' }))
        const advice = item.advice
        if (advice) {
          const labels = { approve: c('建议通过，待人工确认', 'Suggest approval, pending manual confirmation'), reject: c('建议驳回，待人工确认', 'Suggest rejection, pending manual confirmation'), manual: c('需要人工核查', 'Manual review needed') }
          const reasons = node('ul', '', { class: 'ai-review-reasons' })
          reasons.append(...advice.reasons.map(reason => node('li', reason)))
          article.append(node('p', labels[advice.recommendation] || labels.manual, { class: 'ai-review-verdict' }), reasons, node('p', c('建议保存于 {date}。此建议尚未作出审核决定。', 'Advice saved on {date}. This advice has not made a moderation decision.', { date: fmtDate(advice.createdAt) }), { class: 'hint' }))
        } else article.append(node('p', c('尚无建议。请导出资料进行辅助审核。', 'No advice yet. Export the data for assisted review.'), { class: 'hint' }))
        const links = node('div', '', { class: 'community-inline-links' })
        if (item.pictureUrl) links.append(node('a', c('查看背景图', 'View background image'), { href: absolute(item.pictureUrl), target: '_blank', rel: 'noopener' }))
        links.append(node('a', c('下载主题包', 'Download theme pack'), { href: absolute(item.packUrl), download: '' }))
        article.append(links)
        return article
      }))
      message.textContent = result.items.length ? c('本页 {count} 条；导出只包含本页。导入建议后仍需人工决定。', '{count} items on this page; exports include this page only. Imported advice still requires a manual decision.', { count: result.items.length }) : c('没有待审核的投稿。', 'No pending submissions.')
    } catch (error) {
      bundle = null; list.replaceChildren(); range.textContent = ''; prompt.value = ''
      message.textContent = error.message
    } finally { setBusy(false) }
  }
  setBusy(false)
  return { load }
}

function adviceInput(raw) {
  if (new TextEncoder().encode(raw).byteLength > 65536) throw new Error(c('建议 JSON 不能超过 64 KB。', 'Advice JSON must not exceed 64 KB.'))
  let body
  try { body = JSON.parse(raw) } catch { throw new Error(c('请提供有效的纯 JSON，不要包含 Markdown 代码块。', 'Provide valid plain JSON without Markdown fences.')) }
  const fields = (object, keys) => object && typeof object === 'object' && !Array.isArray(object) && Object.keys(object).length === keys.length && Object.keys(object).every(key => keys.includes(key))
  if (!fields(body, ['items']) || !Array.isArray(body.items) || !body.items.length || body.items.length > 20 || body.items.some(item => !fields(item, ['versionId', 'packSha256', 'recommendation', 'reasons']) || !Number.isSafeInteger(item.versionId) || item.versionId < 1 || typeof item.packSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.packSha256) || !['approve', 'reject', 'manual'].includes(item.recommendation) || !Array.isArray(item.reasons) || !item.reasons.length || item.reasons.length > 8 || item.reasons.some(reason => typeof reason !== 'string' || !reason.trim() || reason.length > 300))) throw new Error(c('建议格式不正确。请按提示词中的 JSON 格式返回 1–20 条建议。', 'Invalid advice format. Use the JSON format in the review prompt with 1–20 items.'))
  return body
}

let commentReportsViewSeq = 0
async function commentReports(box) {
  const myView = ++commentReportsViewSeq
  const list = node('div', '', { class: 'community-list' }), message = node('p', '', { role: 'status' })
  let offset = 0, reqSeq = 0, loading = false
  const more = moreButton(() => load())
  box.replaceChildren(list, message, more)
  async function load() {
    if (loading) return
    const seq = ++reqSeq
    loading = true; more.disabled = true
    try {
      const result = await api(BASE, `api/admin/comment-reports?limit=20&offset=${offset}`)
      if (seq !== reqSeq || myView !== commentReportsViewSeq) return
      for (const report of result.items) {
        const item = node('article')
        item.append(node('h3', report.reason), node('p', report.body || c('内容当前不可见。', 'Content is currently unavailable.'), { class: 'comment-body' }), node('p', report.detail), node('p', `${fmtDate(report.createdAt)} · ${report.status}`, { class: 'hint' }))
        if (report.workId) item.append(node('a', c('查看作品', 'View work'), { href: `${BASE}theme/?id=${encodeURIComponent(report.workId)}#comments` }))
        if (report.status === 'open') {
          const detail = node('textarea', '', { rows: 2, maxlength: 1000 })
          item.append(field(c('处理说明', 'Resolution details'), detail))
          const controls = node('div', '', { class: 'community-actions' })
          let resolving = false
          const actionButtons = []
          for (const [action, label] of [['hide', c('隐藏评论', 'Hide comment')], ['dismiss', c('驳回举报', 'Dismiss report')]]) {
            const btn = button(label, async () => {
              if (resolving) return
              resolving = true
              actionButtons.forEach(b => { b.disabled = true })
              detail.disabled = true
              try {
                await api(BASE, `api/admin/comment-reports/${encodeURIComponent(report.id)}/resolve`, { method: 'POST', json: { action, detail: detail.value } })
                await commentReports(box)
              } catch (error) {
                message.textContent = error.message
                resolving = false
                actionButtons.forEach(b => { b.disabled = false })
                detail.disabled = false
              }
            })
            actionButtons.push(btn)
            controls.append(btn)
          }
          item.append(controls)
        }
        list.append(item)
      }
      offset += result.items.length; more.hidden = offset >= result.total
      message.textContent = offset ? '' : c('暂无评论举报。', 'No comment reports.')
    } catch (error) { if (seq === reqSeq && myView === commentReportsViewSeq) message.textContent = error.message }
    finally { if (seq === reqSeq && myView === commentReportsViewSeq) { loading = false; more.disabled = false } }
  }
  await load()
}

let queueSeq = 0
async function queue() {
  const seq = ++queueSeq
  const box = $('#queue')
  let items
  try { items = (await api(BASE, 'api/admin/queue')).queue } catch (error) {
    if (seq !== queueSeq) return
    toast(error.message)
    box.innerHTML = `<p class="empty-note">${esc(error.message)}</p>`
    return
  }
  if (seq !== queueSeq) return
  $('#nQueue').textContent = items.length || ''
  if (!items.length) { box.innerHTML = `<p class="empty-note">${t('没有待审核的投稿。')}</p>`; return }
  box.innerHTML = ''
  for (const it of items) {
    const e = it.entry
    const el = document.createElement('article')
    el.className = 'panel-box item'
    el.innerHTML = `<div>
        <div class="bar"><div class="seg" role="group" aria-label="${t('明暗')}"><button type="button" data-v="light">${t('浅色')}</button><button type="button" data-v="dark">${t('深色')}</button></div>
          <a class="btn" href="${BASE}${e.pack.url}" download>${t('下载主题包')} · ${fmtBytes(e.pack.bytes)}</a></div>
        <div class="mini-shot big"></div>
        ${it.previous ? `<div class="compare"><figure><div class="mini-shot prev"></div><figcaption>${t('现在公开的 {version}', { version: esc(it.previous.version) })}</figcaption></figure><figure><div class="mini-shot next"></div><figcaption>${t('这次投稿的 {version}', { version: esc(e.version) })}</figcaption></figure></div>` : ''}
      </div>
      <div>
        <h3>${esc(e.name)} <span class="hint">${esc(e.version)}</span></h3>
        <p class="hint">${esc(e.author)}${e.authorDev ? t('（开发模式账号）') : ''} · ${t('投稿于 {date}', { date: fmtDate(it.submittedAt) })}${it.previous ? ' · ' + t('这是新版本') : ' · ' + t('新主题')}</p>
        <dl>
          <dt>${t('素材来源')}</dt><dd>${esc(it.sourceNote)}</dd>
          <dt>${t('真人')}</dt><dd>${it.hasPeople ? t('有。作者说明：') + esc(it.peopleNote) : t('作者说没有')}</dd>
          <dt>${t('许可')}</dt><dd>${esc(t(e.license.label))}</dd>
          ${e.remixOf ? `<dt>${t('改自')}</dt><dd>${t('「{name}」', { name: esc(e.remixOf.name) })}（${esc(e.remixOf.id)}）</dd>` : ''}
          ${e.description ? `<dt>${t('介绍')}</dt><dd>${esc(e.description)}</dd>` : ''}
          ${e.tags?.length ? `<dt>${t('标签')}</dt><dd>${e.tags.map(esc).join(t('、'))}</dd>` : ''}
        </dl>
        <ul class="checklist">${checklist(it.checks)}</ul>
        <div class="decide">
          <label class="field"><span>${t('留言（驳回时必填，作者会看到）')}</span><textarea maxlength="500" data-reason></textarea></label>
          <div class="row"><button class="btn primary" type="button" data-decide="approve">${t('通过')}</button><button class="btn" type="button" data-decide="reject">${t('驳回')}</button></div>
        </div>
      </div>`
    box.appendChild(el)
    let variant = e.defaultVariant
    const paint = () => {
      miniPreview(el.querySelector('.big'), e, variant, BASE, Object.keys(e.tokens.light))
      if (it.previous) { miniPreview(el.querySelector('.prev'), it.previous, variant, BASE, Object.keys(e.tokens.light)); miniPreview(el.querySelector('.next'), e, variant, BASE, Object.keys(e.tokens.light)) }
      el.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === variant)))
    }
    el.querySelector('.seg').onclick = ev => { const b = ev.target.closest('button'); if (b) { variant = b.dataset.v; paint() } }
    paint()
    const decideBtns = [...el.querySelectorAll('[data-decide]')]
    const reasonEl = el.querySelector('[data-reason]')
    let deciding = false
    decideBtns.forEach(b => {
      b.onclick = async () => {
        if (deciding) return
        deciding = true
        decideBtns.forEach(btn => { btn.disabled = true })
        if (reasonEl) reasonEl.disabled = true
        try {
          await api(BASE, `api/admin/versions/${encodeURIComponent(it.versionId)}/decision`, { method: 'POST', json: { decision: b.dataset.decide, reason: reasonEl.value } })
          toast(t(b.dataset.decide === 'approve' ? '已通过「{name}」，它现在出现在主题库里了。' : '已驳回「{name}」。', { name: e.name }))
          queue()
        } catch (err) {
          toast(err.message)
          deciding = false
          decideBtns.forEach(btn => { btn.disabled = false })
          if (reasonEl) reasonEl.disabled = false
        }
      }
    })
  }
}

let reportsSeq = 0
async function reports() {
  const seq = ++reportsSeq
  const box = $('#reports')
  let list
  try { list = (await api(BASE, 'api/admin/reports')).reports } catch (error) {
    if (seq !== reportsSeq) return
    toast(error.message)
    box.innerHTML = `<p class="empty-note">${esc(error.message)}</p>`
    return
  }
  if (seq !== reportsSeq) return
  $('#nReports').textContent = list.length || ''
  if (!list.length) { box.innerHTML = `<p class="empty-note">${t('没有待处理的举报。')}</p>`; return }
  box.innerHTML = list.map(r => `<div class="panel-box rep" data-id="${r.id}">
      <div class="row"><b>${r.themeName ? `<a href="${BASE}theme/?id=${encodeURIComponent(r.themeId)}">${esc(r.themeName)}</a>` : esc(r.themeId)}</b><span class="status ${esc(r.themeStatus || '')}">${esc(t(r.reasonLabel))}</span><span class="hint">${esc(r.reporter)} · ${fmtDate(r.createdAt)}</span></div>
      ${r.detail ? `<p style="margin:0">${esc(r.detail)}</p>` : ''}
      <label class="field"><span>${t('处理说明（下架时必填，会显示在主题页上）')}</span><input type="text" maxlength="500" data-note></label>
      <div class="row"><button class="btn" type="button" data-act="remove">${t('下架主题')}</button><button class="btn ghost" type="button" data-act="dismiss">${t('驳回举报')}</button></div>
    </div>`).join('')
  box.querySelectorAll('.rep').forEach(el => {
    const actBtns = [...el.querySelectorAll('[data-act]')]
    const noteEl = el.querySelector('[data-note]')
    let resolving = false
    actBtns.forEach(b => {
      b.onclick = async () => {
        if (resolving) return
        resolving = true
        actBtns.forEach(btn => { btn.disabled = true })
        if (noteEl) noteEl.disabled = true
        try {
          await api(BASE, `api/admin/reports/${encodeURIComponent(el.dataset.id)}/resolve`, { method: 'POST', json: { action: b.dataset.act, note: noteEl.value } })
          toast(b.dataset.act === 'remove' ? t('已下架。') : t('已驳回这条举报。')); reports()
        } catch (e) {
          toast(e.message)
          resolving = false
          actBtns.forEach(btn => { btn.disabled = false })
          if (noteEl) noteEl.disabled = false
        }
      }
    })
  })
}

let auditSeq = 0
async function audit() {
  const seq = ++auditSeq
  let rows
  try { rows = (await api(BASE, 'api/admin/audit')).audit } catch (error) {
    if (seq !== auditSeq) return
    toast(error.message)
    $('#audit').innerHTML = `<tr><td colspan="5" class="hint">${esc(error.message)}</td></tr>`
    return
  }
  if (seq !== auditSeq) return
  $('#audit').innerHTML = rows.map(r => {
    let detail = r.detail
    if (r.action === 'review-policy') {
      detail = r.detail === 'required' ? c('开启人工审核', 'Manual review enabled') : c('自动检查通过后直接发布', 'Publish after automatic checks')
    }
    return `<tr><td class="mono">${esc(r.at.replace('T', ' ').slice(0, 16))}</td><td>${esc(r.actor_login || '—')}</td><td>${esc(ACTIONS[r.action] || r.action)}</td><td class="mono">${esc(r.target)}</td><td>${esc(detail)}</td></tr>`
  }).join('') || `<tr><td colspan="5" class="hint">${t('还没有记录。')}</td></tr>`
}

