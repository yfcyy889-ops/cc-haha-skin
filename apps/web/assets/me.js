import { THEME_STATUS, VERSION_STATUS, api, esc, fmtDate, gate, loginErrorNote, miniPreview, renderChrome, themeCard, toast } from './site.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'me' })
loginErrorNote()
const $ = s => document.querySelector(s)

const ctx = await gate(BASE, { needLogin: true, why: '登录后在这里看你的投稿和收藏。' })
if (ctx) init(ctx.user)

function tabs() {
  const all = document.querySelectorAll('.tabs button')
  const pick = id => {
    all.forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === id)))
    document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== id })
  }
  all.forEach(b => { b.onclick = () => pick(b.dataset.tab) })
  if (location.hash === '#favs' || location.hash === '#account') pick(location.hash.slice(1))
}

async function init(user) {
  $('#view').hidden = false
  $('#who').textContent = `${user.login}${user.dev ? '（开发模式账号，只在本机有效）' : ''}${user.admin ? ' · 审核员' : ''}`
  tabs()
  await Promise.all([works(), favs()])
  $('#acctInfo').textContent = user.dev ? `你用开发模式登录，账号名 ${user.login}。` : `你用 GitHub 账号 ${user.login} 登录。我们只保存你的用户名、昵称和头像地址。`
  $('#confirmLabel').textContent = `输入你的用户名 ${user.login} 确认`
  $('#logout').onclick = async () => { try { await api(BASE, 'api/auth/logout', { method: 'POST' }) } catch { /* cleared anyway */ } location.href = BASE }
  $('#del').onclick = async () => {
    const err = $('#delErr'); err.hidden = true
    try {
      const r = await api(BASE, 'api/me', { method: 'DELETE', json: { confirm: $('#confirm').value.trim() } })
      toast(`账号已删除，一起删除了 ${r.deletedThemes} 个主题。`)
      setTimeout(() => { location.href = BASE }, 1500)
    } catch (e) { err.textContent = e.message; err.hidden = false }
  }
}

async function works() {
  const box = $('#works')
  let themes
  try { themes = (await api(BASE, 'api/me/submissions')).themes } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return }
  $('#nWorks').textContent = themes.length || ''
  if (!themes.length) {
    box.innerHTML = `<p class="empty-note">还没有投稿。在工坊里做好主题后，点“导出 → 投稿到主题库”。<br><br><a class="btn" href="${BASE}studio/">去工坊</a></p>`
    return
  }
  box.innerHTML = ''
  for (const t of themes) {
    const el = document.createElement('article')
    el.className = 'panel-box work'
    const pending = t.versions.find(v => v.status === 'pending')
    el.innerHTML = `<div class="mini-shot"></div>
      <div>
        <h3>${esc(t.preview?.name || t.id)} <span class="status ${t.status}">${THEME_STATUS[t.status] || t.status}</span></h3>
        ${t.status === 'removed' ? `<p class="err">已被下架：${esc(t.removedReason || '未说明原因')}</p>` : ''}
        <ul class="vers">${t.versions.map(v => `<li><b>${esc(v.version)}</b><span class="status ${v.status}">${VERSION_STATUS[v.status] || v.status}</span><span class="hint">投稿于 ${fmtDate(v.submittedAt)}${v.reviewedAt ? '，审核于 ' + fmtDate(v.reviewedAt) : ''}</span>${v.reason ? `<span class="why">${v.status === 'rejected' ? '驳回原因' : '审核员留言'}：${esc(v.reason)}</span>` : ''}</li>`).join('')}</ul>
        <div class="acts">
          ${t.status === 'listed' ? `<a class="btn" href="${BASE}theme/?id=${encodeURIComponent(t.id)}">查看主题页</a>` : ''}
          ${t.status !== 'removed' && !pending ? `<a class="btn" href="${BASE}submit/?theme=${encodeURIComponent(t.id)}">投新版本</a>` : ''}
          ${pending ? `<button class="btn ghost" type="button" data-withdraw="${pending.id}">撤回审核中的 ${esc(pending.version)}</button>` : ''}
        </div>
      </div>`
    box.appendChild(el)
    if (t.preview) miniPreview(el.querySelector('.mini-shot'), t.preview, t.preview.defaultVariant, BASE, t.preview.tokens ? Object.keys(t.preview.tokens.light) : undefined)
    const w = el.querySelector('[data-withdraw]')
    if (w) w.onclick = async () => {
      try { await api(BASE, `api/me/versions/${w.dataset.withdraw}/withdraw`, { method: 'POST' }); toast('已撤回。'); works() }
      catch (e) { toast(e.message) }
    }
  }
}

async function favs() {
  const box = $('#favs')
  let themes
  try { themes = (await api(BASE, 'api/me/favorites')).themes } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return }
  $('#nFavs').textContent = themes.length || ''
  if (!themes.length) { box.outerHTML = `<p class="empty-note" id="favs">还没有收藏。在主题页点“收藏”就会出现在这里。</p>`; return }
  box.replaceChildren(...themes.map(t => themeCard(t, { base: BASE, order: Object.keys(t.tokens.light) })))
}
