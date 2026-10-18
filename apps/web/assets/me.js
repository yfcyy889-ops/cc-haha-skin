import { THEME_STATUS, VERSION_STATUS, api, esc, fmtDate, gate, loginErrorNote, miniPreview, renderChrome, t, themeCard, toast } from './site.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'me' })
loginErrorNote()
const $ = s => document.querySelector(s)

const ctx = await gate(BASE, { needLogin: true, why: t('登录后在这里看你的投稿和收藏。') })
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
  $('#who').textContent = `${user.login}${user.dev ? t('（开发模式账号，只在本机有效）') : ''}${user.admin ? ' · ' + t('审核员') : ''}`
  tabs()
  await Promise.all([works(), favs()])
  $('#acctInfo').textContent = user.dev ? t('你用开发模式登录，账号名 {login}。', { login: user.login }) : t('你用 GitHub 账号 {login} 登录。我们只保存你的用户名、昵称和头像地址。', { login: user.login })
  $('#confirmLabel').textContent = t('输入你的用户名 {login} 确认', { login: user.login })
  $('#logout').onclick = async () => { try { await api(BASE, 'api/auth/logout', { method: 'POST' }) } catch { /* cleared anyway */ } location.href = BASE }
  $('#del').onclick = async () => {
    const err = $('#delErr'); err.hidden = true
    try {
      const r = await api(BASE, 'api/me', { method: 'DELETE', json: { confirm: $('#confirm').value.trim() } })
      toast(t('账号已删除，一起删除了 {n} 个主题。', { n: r.deletedThemes }))
      setTimeout(() => { location.href = BASE }, 1500)
    } catch (e) { err.textContent = e.code === 'confirm' ? t('请输入你的用户名 {login} 确认删除。', { login: user.login }) : e.message; err.hidden = false }
  }
}

async function works() {
  const box = $('#works')
  let themes
  try { themes = (await api(BASE, 'api/me/submissions')).themes } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return }
  $('#nWorks').textContent = themes.length || ''
  if (!themes.length) {
    box.innerHTML = `<p class="empty-note">${t('还没有投稿。在工坊里做好主题后，点“导出 → 投稿到主题库”。')}<br><br><a class="btn" href="${BASE}studio/">${t('去工坊')}</a></p>`
    return
  }
  box.innerHTML = ''
  for (const th of themes) {
    const el = document.createElement('article')
    el.className = 'panel-box work'
    const pending = th.versions.find(v => v.status === 'pending')
    el.innerHTML = `<div class="mini-shot"></div>
      <div>
        <h3>${esc(th.preview?.name || th.id)} <span class="status ${th.status}">${THEME_STATUS[th.status] || th.status}</span></h3>
        ${th.status === 'removed' ? `<p class="err">${t('已被下架：')}${esc(th.removedReason || t('未说明原因'))}</p>` : ''}
        <ul class="vers">${th.versions.map(v => `<li><b>${esc(v.version)}</b><span class="status ${v.status}">${VERSION_STATUS[v.status] || v.status}</span><span class="hint">${t('投稿于 {date}', { date: fmtDate(v.submittedAt) })}${v.reviewedAt ? t('，审核于 {date}', { date: fmtDate(v.reviewedAt) }) : ''}</span>${v.reason ? `<span class="why">${v.status === 'rejected' ? t('驳回原因') : t('审核员留言')}${t('：')}${esc(v.reason)}</span>` : ''}</li>`).join('')}</ul>
        <div class="acts">
          ${th.status === 'listed' ? `<a class="btn" href="${BASE}theme/?id=${encodeURIComponent(th.id)}">${t('查看主题页')}</a>` : ''}
          ${th.status !== 'removed' && !pending ? `<a class="btn" href="${BASE}submit/?theme=${encodeURIComponent(th.id)}">${t('投新版本')}</a>` : ''}
          ${pending ? `<button class="btn ghost" type="button" data-withdraw="${pending.id}">${t('撤回审核中的 {version}', { version: esc(pending.version) })}</button>` : ''}
        </div>
      </div>`
    box.appendChild(el)
    if (th.preview) miniPreview(el.querySelector('.mini-shot'), th.preview, th.preview.defaultVariant, BASE, th.preview.tokens ? Object.keys(th.preview.tokens.light) : undefined)
    const w = el.querySelector('[data-withdraw]')
    if (w) w.onclick = async () => {
      try { await api(BASE, `api/me/versions/${w.dataset.withdraw}/withdraw`, { method: 'POST' }); toast(t('已撤回。')); works() }
      catch (e) { toast(e.message) }
    }
  }
}

async function favs() {
  const box = $('#favs')
  let themes
  try { themes = (await api(BASE, 'api/me/favorites')).themes } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return }
  $('#nFavs').textContent = themes.length || ''
  if (!themes.length) { box.outerHTML = `<p class="empty-note" id="favs">${t('还没有收藏。在主题页点“收藏”就会出现在这里。')}</p>`; return }
  box.replaceChildren(...themes.map(x => themeCard(x, { base: BASE, order: Object.keys(x.tokens.light) })))
}
