import { THEME_STATUS, VERSION_STATUS, api, esc, fmtDate, gate, getMeTransientError, initAccount, loadCatalog, loginErrorNote, miniPreview, openLogin, renderChrome, t, themeCard, toast } from './site.js'
import { c, field, node } from './community-i18n.js'
import { mountNotifications, mountProfileEditor } from './community-profile.js'
import { emailAuthHeaders } from './firebase-client.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'me' })
loginErrorNote()
const $ = s => document.querySelector(s)
let worksSeq = 0

const baseCtx = await gate(BASE, { needLogin: false })
if (baseCtx?.user) {
  init(baseCtx.user)
} else if (baseCtx) {
  if (getMeTransientError()) {
    const retryCtx = await gate(BASE, { needLogin: true, why: t('登录后在这里看你的投稿和收藏。') })
    if (retryCtx?.user) {
      initAccount(BASE, 'me')
      init(retryCtx.user)
    }
  } else {
    const meState = await api(BASE, 'api/me').catch(() => null)
    if (meState?.user) {
      initAccount(BASE, 'me')
      init(meState.user)
    } else if (meState?.pendingDeletion?.login) {
      initPendingDeletionRecovery(meState.pendingDeletion.login)
    } else {
      const retryCtx = await gate(BASE, { needLogin: true, why: t('登录后在这里看你的投稿和收藏。') })
      if (retryCtx?.user) {
        initAccount(BASE, 'me')
        init(retryCtx.user)
      }
    }
  }
}

function initPendingDeletionRecovery(login) {
  const needLogin = $('#needLogin')
  if (needLogin) needLogin.hidden = true
  $('#view').hidden = false
  $('#who').textContent = c('{login}（注销待收尾）', '{login} (deletion pending)', { login })
  const tabsEl = $('.tabs')
  if (tabsEl) tabsEl.hidden = true
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== 'account' })
  const notice = node('div', '', { id: 'pendingDeletionNotice', class: 'panel-box email-notice' })
  notice.append(node('p', c('远端登录身份已注销，但上次清理本站数据时中断。现在无需再输入密码，只需输入用户名确认即可完成注销。', 'Your remote sign-in identity is already deleted, but local cleanup was interrupted. No password is needed now — confirm your username to finish deleting local data.')))
  $('#view').prepend(notice)
  $('#acctInfo').textContent = c('待完成注销账号：{login}', 'Account awaiting final cleanup: {login}', { login })
  const logoutBtn = $('#logout')
  if (logoutBtn) logoutBtn.hidden = true
  const exportBox = $('#exportBox')
  if (exportBox) exportBox.hidden = true
  $('#confirmLabel').textContent = t('输入你的用户名 {login} 确认', { login })
  $('#del').onclick = async () => {
    if ($('#del').disabled) return
    const err = $('#delErr'); err.hidden = true
    $('#del').disabled = true
    try {
      const r = await api(BASE, 'api/me', { method: 'DELETE', json: { confirm: $('#confirm').value.trim() } })
      toast(t('账号已删除，一起删除了 {n} 个主题。', { n: r.deletedThemes }))
      setTimeout(() => { location.href = BASE }, 1500)
    } catch (e) {
      err.textContent = e.code === 'confirm' ? t('请输入你的用户名 {login} 确认删除。', { login }) : e.message
      err.hidden = false
      $('#del').disabled = false
    }
  }
}

function tabs() {
  const all = document.querySelectorAll('.tabs button')
  const pick = id => {
    all.forEach(b => { b.setAttribute('aria-selected', String(b.dataset.tab === id)); b.tabIndex = b.dataset.tab === id ? 0 : -1 })
    document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== id })
    document.querySelector(`.tabs [data-tab="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  all.forEach((b, index) => {
    b.id = 'tab-' + b.dataset.tab
    const panel = document.querySelector(`[data-panel="${b.dataset.tab}"]`)
    panel.id = 'panel-' + b.dataset.tab; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', b.id)
    b.setAttribute('aria-controls', panel.id)
    b.onclick = () => { pick(b.dataset.tab); history.replaceState(null, '', '#' + b.dataset.tab) }
    b.onkeydown = event => {
      let target
      if (event.key === 'ArrowRight') target = (index + 1) % all.length
      if (event.key === 'ArrowLeft') target = (index + all.length - 1) % all.length
      if (event.key === 'Home') target = 0
      if (event.key === 'End') target = all.length - 1
      if (target !== undefined) { event.preventDefault(); all[target].click(); all[target].focus() }
    }
  })
  pick([...all].some(button => '#' + button.dataset.tab === location.hash) ? location.hash.slice(1) : 'works')
}

async function init(user) {
  $('#view').hidden = false
  $('#who').textContent = `${user.login}${user.dev ? t('（开发模式账号，只在本机有效）') : ''}${user.admin ? ' · ' + t('审核员') : ''}`
  const panels = {}
  for (const [id, label] of [['profile', c('资料', 'Profile')], ['notifications', c('通知', 'Notifications')]]) {
    $('.tabs').append(node('button', label, { type: 'button', role: 'tab', 'data-tab': id, 'aria-selected': 'false' }))
    const panel = node('section', '', { 'data-panel': id, hidden: '' }); $('#view').append(panel); panels[id] = panel
  }
  const links = node('div', '', { class: 'community-inline-links' })
  links.append(node('a', c('管理合集', 'Manage collections'), { href: BASE + 'collections/' }), node('a', c('我的作者页', 'My profile'), { href: BASE + 'author/?id=' + user.id }))
  $('#who').after(links)
  const emailAccount = user.providers?.includes('firebase')
  if (emailAccount) {
    const notice = node('div', '', { id: 'emailVerification', class: 'panel-box email-notice' })
    notice.append(node('p', user.emailVerified ? t('邮箱已验证。') : t('邮箱尚未验证。你可以浏览和下载；验证后重新登录，才能投稿或参与社区互动。')))
    if (!user.emailVerified) {
      const resend = node('button', t('重发验证邮件'), { class: 'btn', type: 'button' })
      resend.onclick = () => openLogin(BASE, t('完成邮箱验证后，请重新登录。'), { emailMode: 'resend' })
      notice.append(resend)
    }
    $('#view').prepend(notice)
    const password = node('input', '', { id: 'deletePassword', type: 'password', autocomplete: 'current-password', maxlength: 128, 'aria-describedby': 'deletePasswordHint' })
    const wrapper = field(t('当前密码'), password)
    wrapper.append(node('small', t('密码仅发送至 Firebase 验证，本地不会保存。'), { id: 'deletePasswordHint' }))
    $('#delErr').before(wrapper)
  }
  tabs()
  await Promise.all([works(), favs(), mountProfileEditor(panels.profile, user, BASE), mountNotifications(panels.notifications, BASE)])
  $('#acctInfo').textContent = user.dev ? t('你用开发模式登录，账号名 {login}。', { login: user.login }) : c('本站账号：{login}。登录身份与公开昵称分别管理。', 'Site account: {login}. Sign-in identities and public display names are managed separately.', { login: user.login })
  if (!user.dev) $('#acctInfo').after(node('p', c('登录方式：{providers}', 'Sign-in methods: {providers}', { providers: (user.providers || []).map(provider => ({ github: 'GitHub', google: 'Google', x: 'X', firebase: t('邮箱') })[provider] || provider).join(' · ') || c('当前登录身份', 'Current identity') })))
  $('#confirmLabel').textContent = t('输入你的用户名 {login} 确认', { login: user.login })
  $('#logout').onclick = async () => {
    const btn = $('#logout')
    if (btn.disabled) return
    btn.disabled = true
    try { await api(BASE, 'api/auth/logout', { method: 'POST' }); location.href = BASE }
    catch (error) { toast(error.message); btn.disabled = false }
  }
  const exportBtn = $('#exportData'), exportErr = $('#exportErr')
  if (exportBtn) {
    const idleLabel = exportBtn.textContent || c('导出我的数据 (.json)', 'Export my data (.json)')
    exportBtn.onclick = async () => {
      if (exportBtn.disabled) return
      exportBtn.disabled = true
      exportBtn.setAttribute('aria-busy', 'true')
      exportBtn.textContent = c('正在导出…', 'Exporting…')
      if (exportErr) { exportErr.hidden = true; exportErr.textContent = '' }
      try {
        const url = BASE + 'api/me/export'
        const response = await fetch(url, {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: emailAuthHeaders(url),
        })
        const ct = response.headers.get('content-type') || ''
        if (!response.ok) {
          const body = ct.includes('json') ? await response.json().catch(() => null) : null
          throw new Error(body?.message ? t(body.message) : t('请求失败（{status}）', { status: response.status }))
        }
        let blob
        if (ct.includes('json')) {
          const text = await response.text()
          try { blob = new Blob([JSON.stringify(JSON.parse(text), null, 2)], { type: 'application/json' }) }
          catch { blob = new Blob([text], { type: 'application/json' }) }
        } else {
          blob = await response.blob()
        }
        const safeLogin = String(user.login || 'account').replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'account'
        const stamp = new Date().toISOString().slice(0, 10)
        const downloadUrl = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = downloadUrl
        a.download = `cc-haha-skin-data-${safeLogin}-${stamp}.json`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000)
        toast(c('个人数据已开始下载。', 'Your data export download has started.'))
      } catch (error) {
        const msg = error?.message || c('导出失败，请稍后重试。', 'Export failed. Please try again.')
        if (exportErr) { exportErr.textContent = msg; exportErr.hidden = false }
        else toast(msg)
      } finally {
        exportBtn.disabled = false
        exportBtn.removeAttribute('aria-busy')
        exportBtn.textContent = idleLabel
      }
    }
  }
  let deletionRecovery = false
  $('#del').onclick = async () => {
    if ($('#del').disabled) return
    const err = $('#delErr'); err.hidden = true
    const password = $('#deletePassword')
    const needPassword = emailAccount && !deletionRecovery
    if (needPassword && !password.value) { err.textContent = t('删除邮箱账号前，请再次输入当前密码。'); err.hidden = false; password.focus(); return }
    const json = { confirm: $('#confirm').value.trim(), ...(needPassword ? { password: password.value } : {}) }
    if (password) password.value = ''
    $('#del').disabled = true
    try {
      const r = await api(BASE, 'api/me', { method: 'DELETE', json })
      toast(t('账号已删除，一起删除了 {n} 个主题。', { n: r.deletedThemes }))
      setTimeout(() => { location.href = BASE }, 1500)
    } catch (e) {
      const probe = await api(BASE, 'api/me').catch(() => null)
      if (probe?.pendingDeletion?.login) {
        deletionRecovery = true
        if (password) password.closest('.field')?.setAttribute('hidden', '')
        err.textContent = c('远端身份已注销，但本站清理中断。无需再填密码，请直接再次点击删除按钮完成收尾。', 'Your remote identity is already deleted, but local cleanup was interrupted. No password is needed now — click Delete again to finish.')
      } else {
        err.textContent = e.code === 'confirm' ? t('请输入你的用户名 {login} 确认删除。', { login: user.login }) : e.message
      }
      err.hidden = false; $('#del').disabled = false
    }
  }
}

async function works() {
  const seq = ++worksSeq
  const box = $('#works')
  let themes
  try { themes = (await api(BASE, 'api/me/submissions')).themes } catch (e) {
    if (seq !== worksSeq) return
    box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return
  }
  if (seq !== worksSeq) return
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
      if (w.disabled) return
      w.disabled = true
      try { await api(BASE, `api/me/versions/${encodeURIComponent(w.dataset.withdraw)}/withdraw`, { method: 'POST' }); toast(t('已撤回。')); works() }
      catch (e) { toast(e.message); w.disabled = false }
    }
  }
}

async function favs() {
  const box = $('#favs')
  let themes
  try {
    const result = await api(BASE, 'api/me/favorites')
    const catalog = await loadCatalog(BASE, { community: false })
    themes = [...catalog.themes.filter(entry => entry.kind === 'official' && result.workIds?.includes(entry.id)), ...result.themes]
  } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return }
  $('#nFavs').textContent = themes.length || ''
  if (!themes.length) { box.outerHTML = `<p class="empty-note" id="favs">${t('还没有收藏。在主题页点“收藏”就会出现在这里。')}</p>`; return }
  box.replaceChildren(...themes.map(x => themeCard(x, { base: BASE, order: Object.keys(x.tokens.light) })))
}
