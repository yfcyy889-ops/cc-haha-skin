/* Pieces every page of the site shares: header and footer, the catalog, theme cards, small helpers. */
import { mountPreview, paintPreview, W } from '../shared/preview.js'
import { profileGroup } from '../engine/profiles.js'
import { LANG, fmtDate as fmtDateIn, langSwitch, pick, t, translatePage } from '../shared/i18n.js'
import { c } from './community-i18n.js'
import { clearEmailAuth, emailAuthHeaders, saveEmailAuth } from './firebase-client.js'
import { providerIcon } from '../shared/provider-icons.js'
import { copyToClipboard } from '../shared/clipboard.js'
import { createThemeToggle } from '../shared/theme-toggle.js'

export { LANG, pick, t }

export const REPO = 'https://github.com/yfcyy889-ops/cc-haha-skin'

/** Served from this computer (npm run site / npm run dev) rather than from the public site. */
export const IS_LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

const NAV_ICONS = {
  themes: `<svg class="nav-ic" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.4" y="3.1" width="13.2" height="11.8" rx="2.2"/><path d="M2.8 12.1 6.4 8.7l2.9 2.6 2.1-1.9 3.8 3.2"/><path class="nav-ic-gem" d="M12.3 5.5 13.1 6.3 12.3 7.1 11.5 6.3Z" fill="currentColor" stroke="none"/></svg>`,
  rankings: `<svg class="nav-ic" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 12.7 4 6.1l3.2 2.8L9 4.5l1.8 4.4L14 6.1l1.2 6.6Z"/><path d="M3.4 14.9h11.2"/><circle class="nav-ic-gem" cx="9" cy="3.1" r="1.1" fill="currentColor" stroke="none"/></svg>`,
  studio: `<svg class="nav-ic" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.9 3.1 14.9 6.1 6.9 14.1 3.3 14.7 3.9 11.1Z"/><path d="M10.2 4.8 13.2 7.8"/><path class="nav-ic-gem" d="M4.6 3.2 5.3 4.6 6.7 5.3 5.3 6 4.6 7.4 3.9 6 2.5 5.3 3.9 4.6Z" fill="currentColor" stroke="none"/></svg>`,
  mcp: `<svg class="nav-ic" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2.4 10.6 7.4 15.6 9 10.6 10.6 9 15.6 7.4 10.6 2.4 9 7.4 7.4Z"/><circle class="nav-ic-gem" cx="14.3" cy="3.7" r="1.2" fill="currentColor" stroke="none"/><circle class="nav-ic-gem" cx="3.7" cy="14.3" r="1.0" fill="currentColor" stroke="none"/></svg>`,
  install: `<svg class="nav-ic" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2.9v7.6"/><path d="M5.9 7.8 9 10.9l3.1-3.1"/><path d="M3.1 11.9v1.5a1.8 1.8 0 0 0 1.8 1.8h8.2a1.8 1.8 0 0 0 1.8-1.8v-1.5"/><circle class="nav-ic-gem" cx="13.2" cy="13.2" r=".9" fill="currentColor" stroke="none"/></svg>`,
  help: `<svg class="nav-ic" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4.6C7.6 3.5 5.4 3.2 3.1 3.7v10.2c2.3-.5 4.5-.2 5.9.9 1.4-1.1 3.6-1.4 5.9-.9V3.7c-2.3-.5-4.5-.2-5.9.9Z"/><path d="M9 4.6v10.2"/><path class="nav-ic-gem" d="M12.2 3.6v3.1l-.9-.7-.9.7V3.6Z" fill="currentColor" stroke="none"/></svg>`,
}

/** Paths are relative so the site works from any folder, e.g. a GitHub Pages sub-path. */
export function renderChrome({ base, active }) {
  translatePage()
  const top = document.querySelector('[data-site-top]')
  if (top) {
    const link = (key, href, label) => `<a class="nav-item" data-nav="${key}" href="${base}${href}"${active === key ? ' aria-current="page"' : ''}>${NAV_ICONS[key] || ''}<span>${label}</span></a>`
    top.className = 'site-top'
    top.innerHTML = `<div class="wrap">
      <a class="brand" href="${base}"><span class="brand-mark" aria-hidden="true"></span><b>cc-haha-skin</b></a>
      <nav class="site-nav" aria-label="${t('主导航')}">${link('themes', 'themes/', t('发现主题'))}${link('rankings', 'themes/#rankings', c('排行榜', 'Rankings'))}${link('studio', 'studio/', t('制作主题'))}<a class="nav-item nav-mcp" href="${active === 'home' ? '#mcp-craft' : base + 'help/#helpMcpBuilder'}">${NAV_ICONS.mcp}<span>${c('AI / MCP', 'AI / MCP')}</span></a><a class="nav-item" href="${active === 'home' ? '#install' : base + 'help/#install'}">${NAV_ICONS.install}<span>${c('下载安装', 'Download')}</span></a>${link('help', 'help/', t('帮助'))}<a class="ext repo-link" href="${REPO}" rel="noopener" aria-label="GitHub">${providerIcon('github')}<span>GitHub</span></a>${langSwitch('lang')}</nav>
      ${IS_LOCAL ? `<span class="tag" title="${t('在你电脑上运行的版本')}">${t('本地运行')}</span>` : ''}
      <span class="acct" id="acct"></span>
    </div>`
    top.querySelector('.site-nav')?.append(createThemeToggle('theme-toggle'))
    if (active === 'themes') {
      const themes = top.querySelector('[data-nav="themes"]')
      const rankings = top.querySelector('[data-nav="rankings"]')
      const syncLibraryNav = () => {
        const atRankings = location.hash === '#rankings'
        const current = atRankings ? rankings : themes
        const other = atRankings ? themes : rankings
        other.removeAttribute('aria-current')
        current.setAttribute('aria-current', 'page')
      }
      syncLibraryNav()
      addEventListener('hashchange', syncLibraryNav)
    }
    const measureHeader = () => document.documentElement.style.setProperty('--site-header-height', top.offsetHeight + 'px')
    measureHeader()
    new ResizeObserver(measureHeader).observe(top)
    const onScroll = () => top.classList.toggle('scrolled', scrollY > 4)
    addEventListener('scroll', onScroll, { passive: true }); onScroll()
    initAccount(base, active)
  }
  const foot = document.querySelector('[data-site-foot]')
  if (foot) {
    foot.className = 'site-foot'
    foot.innerHTML = `<div class="wrap">
      <div class="foot-brand">
        <a class="brand" href="${base}"><span class="brand-mark" aria-hidden="true"></span><b>cc-haha-skin</b></a>
        <p>${t('给 cc-haha 做主题、找主题的地方。浏览、下载和制作都不用登录，图片只在你的浏览器里处理。')}</p>
      </div>
      <nav aria-label="${t('说明文档')}">
        <a href="${base}themes/">${t('发现主题')}</a>
        <a href="${base}help/">${t('帮助')}</a>
        <a href="${base}studio/">${t('制作主题')}</a>
        <a href="${base}help/#mcp">${c('AI 与 MCP 教程', 'AI & MCP guide')}</a>
        <a href="${base}help/#install">${t('安装与恢复')}</a>
        <a href="${REPO}/blob/main/docs/theme-format.md" rel="noopener">${t('主题包格式')}</a>
        <a href="${REPO}/blob/main/docs/privacy.md" rel="noopener">${t('隐私')}</a>
        <a href="${base}help/#takedown">${t('版权与下架')}</a>
        <a href="${REPO}" rel="noopener">GitHub</a>
        <a href="${REPO}/blob/main/ASSETS-LICENSE.md" rel="noopener">${t('素材许可')}</a>
        <a href="${REPO}/blob/main/TRADEMARK.md" rel="noopener">${t('品牌声明')}</a>
      </nav>
      <div class="foot-base"><span>${t('cc-haha-skin 是社区项目，不是 cc-haha 官方出品。引擎与换肤器 MIT，网站前后端 AGPL-3.0，品牌与非 CC0 美术保留权利。')}</span><span class="mono">cc-haha 0.7.3 – 0.9.3</span></div>
    </div>`
  }
  loginErrorNote()
}

export function toast(msg, { persistent = false } = {}) {
  let t = document.querySelector('.toast')
  if (!t) {
    t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite')
    document.body.appendChild(t)
  }
  t.setAttribute('role', persistent ? 'alert' : 'status')
  t.textContent = msg; t.hidden = false
  clearTimeout(toast.t)
  if (!persistent) toast.t = setTimeout(() => { t.hidden = true }, 3600)
}

export async function copy(text, done) {
  const copied = await copyToClipboard(text)
  toast(copied ? done : t('浏览器不允许直接复制。请手动选中复制：') + (text.length > 60 ? text.slice(0, 60) + '…' : text))
  return copied
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Dates are shown as written (UTC), so a theme published “on the 14th” says the 14th everywhere. */
export const fmtDate = fmtDateIn

export function fmtBytes(n) {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
}

/* ── the community API (only when the site runs with its backend) ── */
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message ? t(body.message) : t('请求失败（{status}）', { status }))
    this.status = status; this.code = body?.error; this.body = body
  }
}

let healthPromise = null
let lastHealthTransientError = null
export function hasTransientHealthError() { return Boolean(lastHealthTransientError) }
/** The API's /health, or null when the site is served without a backend (npm run site, static hosting). */
export function getApi(base) {
  if (!healthPromise) {
    lastHealthTransientError = null
    const pending = fetch(base + 'api/health', { cache: 'no-store', credentials: 'same-origin', headers: emailAuthHeaders(base + 'api/health') })
      .then(async r => {
        const body = (r.headers.get('content-type') || '').includes('json') ? await r.json().catch(() => null) : null
        if (r.status >= 500) {
          lastHealthTransientError = new ApiError(r.status, body)
          if (healthPromise === pending) healthPromise = null
          return null
        }
        return r.ok && body && body.api === 1 ? body : null
      })
      .catch(error => {
        lastHealthTransientError = error
        if (healthPromise === pending) healthPromise = null
        return null
      })
    healthPromise = pending
  }
  return healthPromise
}

export async function api(base, path, { method = 'GET', json, form } = {}) {
  const init = { method, credentials: 'same-origin', headers: emailAuthHeaders(base + path) }
  if (json !== undefined) { init.body = JSON.stringify(json); init.headers['content-type'] = 'application/json' }
  if (form) init.body = form
  const r = await fetch(base + path, init)
  const body = (r.headers.get('content-type') || '').includes('json') ? await r.json().catch(() => null) : null
  if (!r.ok) {
    // A failed deletion can mean a wrong reauthentication password. Keep the
    // current session so the person can correct it without losing their place.
    if (r.status === 401 && !path.startsWith('api/auth/') && !(path === 'api/me' && method === 'DELETE')) {
      clearEmailAuth(); mePromise = null; healthUserConsumed = true; lastMeTransientError = null
    }
    throw new ApiError(r.status, body)
  }
  if (path === 'api/auth/logout' || (path === 'api/me' && method === 'DELETE')) { clearEmailAuth(); mePromise = null; healthUserConsumed = true; lastMeTransientError = null }
  return body
}

let mePromise = null
let healthUserConsumed = false
let lastMeTransientError = null
export function getMeTransientError() { return lastMeTransientError }
export function getMe(base) {
  if (!mePromise) {
    lastMeTransientError = null
    const pending = getApi(base).then(h => {
      if (!h) {
        if (lastHealthTransientError) {
          lastMeTransientError = lastHealthTransientError
          if (mePromise === pending) mePromise = null
        }
        return null
      }
      if (!healthUserConsumed && Object.hasOwn(h, 'user')) {
        healthUserConsumed = true
        if (!h.user?.providers?.includes('firebase')) clearEmailAuth()
        return h.user
      }
      return api(base, 'api/me').then(b => {
        if (!b.user?.providers?.includes('firebase')) clearEmailAuth()
        return b.user
      }).catch(error => {
        const transient = !(error instanceof ApiError) || error.status >= 500
        if (transient) {
          lastMeTransientError = error
          if (mePromise === pending) mePromise = null
        }
        return null
      })
    })
    mePromise = pending
  }
  return mePromise
}

/* ── account: header menu and the login dialog ─────────────── */
let acctSeq = 0
let acctMenuAbort = null
export async function initAccount(base, active = '') {
  const box = document.getElementById('acct')
  if (!box) return
  const seq = ++acctSeq
  const health = await getApi(base)
  if (seq !== acctSeq) return
  if (!health) {
    if (lastHealthTransientError) {
      box.innerHTML = `<button type="button" class="btn ghost" id="acctRetryBtn">${t('重试')}</button>`
      box.querySelector('#acctRetryBtn').onclick = () => initAccount(base, active)
    }
    return
  }
  // No way to sign in on this site yet: no button that only leads to a dead end.
  if (!canLogin(health)) return
  const user = await getMe(base)
  if (seq !== acctSeq) return
  if (!user) {
    if (lastMeTransientError) {
      box.innerHTML = `<button type="button" class="btn ghost" id="acctRetryBtn">${t('重试')}</button>`
      box.querySelector('#acctRetryBtn').onclick = () => initAccount(base, active)
      return
    }
    const canRegister = health.providers?.email || ['google', 'github', 'x'].some(provider => health.providers?.[provider] ?? (provider === 'github' && health.github))
    box.innerHTML = `<button type="button" class="btn ghost" id="loginBtn" aria-haspopup="dialog">${t('登录')}</button>${canRegister ? `<button type="button" class="btn primary" id="registerBtn" aria-haspopup="dialog">${t('注册')}</button>` : ''}`
    box.querySelector('#loginBtn').onclick = () => openLogin(base)
    box.querySelector('#registerBtn')?.addEventListener('click', () => openLogin(base, '', { emailMode: 'register' }))
    return
  }
  const face = user.avatarUrl ? `<img src="${esc(user.avatarUrl)}" alt="">` : `<span class="avatar" aria-hidden="true">${esc(user.login.replace(/^dev-/, '').slice(0, 1).toUpperCase())}</span>`
  box.innerHTML = `<button type="button" class="acct-btn" id="acctBtn" aria-haspopup="menu" aria-expanded="false">${face}<span class="nm">${esc(displayName(user))}</span>${user.admin ? `<span class="acct-role">${c('管理员', 'Admin')}</span>` : ''}</button>
    <div class="acct-menu" id="acctMenu" role="menu" hidden>
      <div class="who">${esc(displayName(user))}${user.dev ? ' · ' + t('开发模式账号') : ''}${user.admin ? ' · ' + c('管理员', 'Admin') : ''}</div>
      ${user.emailVerified === false ? `<a role="menuitem" href="${base}me/#account">${t('邮箱尚未验证')}</a>` : ''}
      <a role="menuitem" href="${base}me/"${active === 'me' ? ' aria-current="page"' : ''}>${t('我的作品和收藏')}</a>
      <a role="menuitem" href="${base}submit/">${t('投稿')}</a>
      ${user.admin ? `<a role="menuitem" href="${base}review/">${c('管理后台', 'Admin console')}</a>` : ''}
      <a role="menuitem" href="${base}author/?id=${encodeURIComponent(user.id)}">${t('我的作者页')}</a>
      <a role="menuitem" href="${base}collections/">${c('我的合集', 'My collections')}</a>
      <button type="button" role="menuitem" id="switchAccountBtn" aria-haspopup="dialog">${t('切换账号')}</button>
      <button type="button" role="menuitem" id="logoutBtn">${t('退出登录')}</button>
    </div>`
  const btn = box.querySelector('#acctBtn'), menu = box.querySelector('#acctMenu')
  const set = open => { menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)) }
  btn.onclick = e => { e.stopPropagation(); set(menu.hidden) }
  acctMenuAbort?.abort()
  acctMenuAbort = new AbortController()
  document.addEventListener('click', e => { if (!box.contains(e.target)) set(false) }, { signal: acctMenuAbort.signal })
  document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false) }, { signal: acctMenuAbort.signal })
  box.querySelector('#switchAccountBtn').onclick = () => {
    set(false)
    btn.focus()
    return openLogin(base, t('选择登录方式。新账号登录成功后才会切换。'), { switchAccount: true })
  }
  box.querySelector('#logoutBtn').onclick = async () => {
    try { await api(base, 'api/auth/logout', { method: 'POST' }); location.reload() }
    catch (error) { toast(error.message) }
  }
}

/** Ask the person to sign in. `why` explains what for (favouriting, submitting…). */
export async function openLogin(base, why = '', { emailMode = 'login', switchAccount = false } = {}) {
  const health = await getApi(base)
  let dlg = document.getElementById('loginDialog')
  if (!dlg) {
    dlg = document.createElement('dialog')
    dlg.id = 'loginDialog'; dlg.className = 'modal auth-modal'; dlg.setAttribute('aria-labelledby', 'loginTitle'); dlg.setAttribute('aria-describedby', 'loginWhy')
    document.body.appendChild(dlg)
  }
  if (dlg.open) return
  const rawBack = location.pathname + location.search + location.hash
  const back = rawBack.startsWith('/') && !rawBack.startsWith('//') && !/[\\\u0000-\u0020\u007f]/.test(rawBack) ? rawBack : '/me/'
  let oauthBase = base
  if (typeof health?.publicOrigin === 'string' && /^https:\/\/[^/\s]+$/.test(health.publicOrigin) && health.publicOrigin !== location.origin && location.hostname.toLowerCase().endsWith('.workers.dev')) {
    oauthBase = health.publicOrigin + '/'
  }
  const providers = ['google', 'github', 'x'].filter(provider => health?.providers?.[provider] ?? (provider === 'github' && health?.github))
  const hasAccountMethods = health?.providers?.email || providers.length > 0
  const loginLabel = t(switchAccount ? '切换账号' : '登录')
  const footnote = providers.length
    ? health?.providers?.email ? t('第三方首次登录会自动创建账号；邮箱登录 1 小时后需重新登录。') : t('第三方首次登录会自动创建账号。')
    : health?.providers?.email ? t('邮箱登录 1 小时后需重新登录。') : ''
  dlg.innerHTML = `<div class="modal-box">
    <header class="auth-header">
      <div class="auth-heading">
        <h2 id="loginTitle" tabindex="-1">${loginLabel}</h2>
        <button type="button" class="auth-icon auth-close" id="loginCancel" aria-label="${t('关闭')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
      </div>
      <p class="hint" id="loginWhy">${esc(why || t('浏览、下载、制作都不用登录。登录后可以投稿和收藏。'))}</p>
    </header>
    <div class="auth-panel" id="authPanel">
    ${providers.length ? `<div class="auth-providers" id="authProviders">${providers.map(provider => `<a class="btn auth-provider auth-provider-${provider}" href="${oauthBase}api/auth/${provider}?return=${encodeURIComponent(back)}${switchAccount ? '&amp;switch=1' : ''}">${providerIcon(provider, base)}<span>${c('用 {provider} 继续', 'Continue with {provider}', { provider: { google: 'Google', github: 'GitHub', x: 'X' }[provider] })}</span></a>`).join('')}</div>` : ''}
    ${providers.length && health?.providers?.email ? `<div class="auth-divider" id="authDivider"><span>${t('或用邮箱')}</span></div>` : ''}
    ${health?.providers?.email ? `<form id="emailForm" class="email-form">
      <h3 id="emailHeading" hidden></h3>
      <p class="hint" id="emailHint" hidden></p>
      <label class="field"><span>${t('邮箱地址')}</span><input type="email" id="emailAddress" name="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" maxlength="254" required></label>
      <div class="field" id="emailPasswordField">
        <label for="emailPassword">${t('密码')}</label>
        <div class="password-input">
          <input type="password" id="emailPassword" name="password" autocomplete="current-password" maxlength="128" required>
          <button type="button" class="auth-icon password-toggle" id="emailPasswordToggle" aria-label="${t('显示密码')}" aria-controls="emailPassword" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/><path class="auth-eye-slash" d="m4 4 16 16"/></svg></button>
        </div>
        <button type="button" class="auth-text auth-forgot" data-email-mode="reset">${t('忘记密码')}</button>
      </div>
      <p class="hint" id="emailMessage" role="status" aria-live="polite" hidden><span id="emailMessageText"></span> <button type="button" class="auth-text" data-email-mode="resend" hidden>${t('重发验证邮件')}</button></p>
      <button type="submit" class="btn primary" id="emailSubmit"></button>
    </form>` : ''}
    ${footnote ? `<p class="hint auth-footnote">${footnote}</p>` : ''}
    ${hasAccountMethods ? `<div class="auth-switch">
      <span id="authSwitchHint"></span>
      <button type="button" class="auth-text" id="authLoginTab" data-auth-tab="login" data-email-mode="login" aria-controls="authPanel" hidden>${t('登录')}</button>
      <button type="button" class="auth-text" id="authRegisterTab" data-auth-tab="register" data-email-mode="register" aria-controls="authPanel">${t('注册')}</button>
    </div>` : ''}
    </div>
    ${health?.devLogin ? `<h3>${t('开发模式登录')} <span class="badge demo">${t('只在本机')}</span></h3>
      <p class="hint">${t('在自己电脑上试流程用，换到别的网址就不能用了。名字填 <b>admin</b> 就是审核员。')}</p>
      <label class="field"><span>${t('名字（字母、数字或 -）')}</span><input type="text" id="devName" autocomplete="off" maxlength="30" value="me"></label>
      <p class="err" id="devErr" hidden></p>
      <button type="button" class="btn" id="devGo">${t('用开发模式登录')}</button>` : ''}
    ${!canLogin(health) ? `<p>${t('这个站点还没有配置登录。')}</p>` : ''}
  </div>`
  dlg.querySelector('#loginCancel').onclick = () => dlg.close()
  const emailForm = dlg.querySelector('#emailForm')
  let mode = 'login', busy = false
  const labels = { login: loginLabel, register: t('注册'), resend: t('发送验证邮件'), reset: t('发送密码重置邮件') }
  const titles = { login: loginLabel, register: t('注册'), resend: t('重发验证邮件'), reset: t('重置密码') }
  const password = dlg.querySelector('#emailPassword'), passwordToggle = dlg.querySelector('#emailPasswordToggle')
  const message = dlg.querySelector('#emailMessage'), messageText = dlg.querySelector('#emailMessageText')
  const resend = dlg.querySelector('[data-email-mode="resend"]')
  const showMessage = (text, canResend = false) => {
    messageText.textContent = text
    resend.hidden = !canResend
    message.hidden = !text
  }
  const setPasswordVisible = show => {
    password.type = show ? 'text' : 'password'
    passwordToggle.setAttribute('aria-label', show ? t('隐藏密码') : t('显示密码'))
    passwordToggle.setAttribute('aria-pressed', String(show))
  }
  const clearPassword = () => {
    if (!password) return
    password.value = ''
    setPasswordVisible(false)
  }
  const choose = next => {
    mode = next in labels && (emailForm || ['login', 'register'].includes(next)) ? next : 'login'
    const register = mode === 'register', auxiliary = mode === 'reset' || mode === 'resend'
    dlg.querySelector('#loginTitle').textContent = titles[mode]
    if (hasAccountMethods) {
      dlg.querySelector('#authLoginTab').hidden = mode === 'login'
      dlg.querySelector('#authRegisterTab').hidden = mode !== 'login'
      dlg.querySelector('#authSwitchHint').textContent = auxiliary ? '' : register ? t('已有账号？') : t('还没有账号？')
    }
    const note = dlg.querySelector('.auth-footnote')
    if (note) note.hidden = auxiliary
    const providerGroup = dlg.querySelector('#authProviders'), divider = dlg.querySelector('#authDivider')
    if (providerGroup) providerGroup.hidden = auxiliary
    if (divider) divider.hidden = auxiliary
    if (!emailForm) return
    clearPassword()
    password.disabled = mode === 'reset'; password.required = mode !== 'reset'
    password.minLength = register ? 8 : 1
    password.autocomplete = register ? 'new-password' : 'current-password'
    dlg.querySelector('#emailPasswordField').hidden = mode === 'reset'
    dlg.querySelector('#emailHeading').textContent = register ? t('注册邮箱账号') : auxiliary ? titles[mode] : t('邮箱登录')
    const hint = dlg.querySelector('#emailHint')
    hint.hidden = mode === 'login'
    hint.textContent = mode === 'reset' ? t('输入邮箱，我们会发送密码重置邮件。') : register ? t('密码至少 8 位。注册后请验证邮箱，再重新登录。') : mode === 'resend' ? t('输入邮箱和当前密码，重新发送验证邮件。') : ''
    dlg.querySelector('#emailSubmit').textContent = labels[mode]
    showMessage('')
    emailForm.querySelector('[data-email-mode="reset"]').hidden = mode !== 'login'
  }
  choose(emailMode)
  dlg.querySelectorAll('[data-email-mode]').forEach(button => {
    button.onclick = () => {
      if (busy) return
      choose(button.dataset.emailMode)
      dlg.querySelector('#loginTitle').focus()
    }
  })
  dlg.addEventListener('close', clearPassword, { once: true })
  dlg.oncancel = event => { if (switchAccount && busy) event.preventDefault() }
  dlg.querySelectorAll('#authProviders a').forEach(link => {
    link.onclick = event => { if (busy) event.preventDefault() }
  })
  const busyButtons = dlg.querySelectorAll('[data-email-mode], #emailPasswordToggle, #emailSubmit, #devGo' + (switchAccount ? ', #loginCancel' : ''))
  const setBusy = value => {
    busy = value
    emailForm?.setAttribute('aria-busy', String(value))
    busyButtons.forEach(button => { button.disabled = value })
  }
  if (emailForm) {
    passwordToggle.onclick = () => setPasswordVisible(password.type === 'password')
    emailForm.onsubmit = async event => {
      event.preventDefault()
      if (busy || !emailForm.reportValidity()) return
      setBusy(true); showMessage('')
      const json = { email: dlg.querySelector('#emailAddress').value.trim(), ...(mode !== 'reset' ? { password: password.value } : {}) }
      clearPassword()
      try {
        const storageError = c('请允许本站使用浏览器会话存储，再重新登录。', 'Please allow session storage for this site, then sign in again.')
        if (mode === 'login') {
          // Check storage before sending credentials because a successful response rotates the cookie.
          const key = 'cc-haha-email-storage-test'
          const probe = '0'.repeat(17 * 1024) // Firebase accepts ID tokens up to 16 KiB, plus JSON metadata.
          try {
            sessionStorage.setItem(key, probe)
            if (sessionStorage.getItem(key) !== probe) throw new Error()
            sessionStorage.removeItem(key)
          } catch { throw new Error(storageError) }
        }
        const result = await api(base, 'api/auth/email/' + mode, { method: 'POST', json })
        if (mode === 'login') {
          try { saveEmailAuth(result.emailAuth) }
          catch {
            clearEmailAuth(); mePromise = null
            let cleanup = ''
            try { await api(base, 'api/auth/logout', { method: 'POST' }) }
            catch (error) { cleanup = ' ' + error.message }
            throw new Error(storageError + cleanup)
          }
          mePromise = null; location.reload(); return
        }
        showMessage(t(result.message), mode === 'register')
      } catch (error) { showMessage(error.message, mode === 'login' && error.code === 'email-unverified') }
      finally { clearPassword(); setBusy(false) }
    }
  }
  const go = dlg.querySelector('#devGo')
  if (go) {
    const run = async () => {
      if (busy) return
      setBusy(true)
      try { await api(base, 'api/auth/dev', { method: 'POST', json: { login: dlg.querySelector('#devName').value } }); clearEmailAuth(); location.reload() }
      catch (e) { const er = dlg.querySelector('#devErr'); er.textContent = e.message; er.hidden = false }
      finally { setBusy(false) }
    }
    go.onclick = run
    dlg.querySelector('#devName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); run() } })
  }
  const address = dlg.querySelector('#emailAddress')
  const focusEmail = address && !matchMedia('(max-width: 720px), (pointer: coarse)').matches
  address?.toggleAttribute('autofocus', Boolean(focusEmail))
  dlg.toggleAttribute('autofocus', !focusEmail)
  dlg.showModal()
}

export const canLogin = health => Boolean(health && (health.devLogin || health.github || ['google', 'github', 'x', 'email'].some(provider => health.providers?.[provider])))

/** A login error handed back by a provider round trip (?login_error=…). */
let loginErrorShown = false
export function loginErrorNote() {
  if (loginErrorShown) return
  const params = new URLSearchParams(location.search)
  const code = params.get('login_error')
  if (!code) return
  const messages = {
    'account-banned': t('该账号已被封禁，请联系管理员。'),
    state: c('登录过程已过期或被打断，请重新登录。', 'Sign-in expired or was interrupted. Please try again.'),
    denied: c('你取消了本次登录授权。', 'You cancelled sign-in.'),
    'not-configured': c('这个登录方式还没有开通。', 'This sign-in method is not configured yet.'),
  }
  const stages = { token: c('授权令牌', 'token'), profile: c('读取账号资料', 'profile'), account: c('建立账号', 'account'), session: c('建立登录会话', 'session'), provider: c('授权服务', 'provider') }
  const stage = Object.hasOwn(stages, params.get('login_stage')) ? stages[params.get('login_stage')] : null
  const status = /^[45][0-9]{2}$/.test(params.get('login_status') || '') ? params.get('login_status') : null
  const detail = code === 'oauth-failed' && stage ? ` (${stage}${status ? ` HTTP ${status}` : ''})` : ''
  loginErrorShown = true
  // Consume transient diagnostics so the next OAuth return cannot replay an old error.
  const clean = new URL(location.href)
  for (const key of ['login_error', 'login_stage', 'login_status']) clean.searchParams.delete(key)
  history.replaceState(history.state, '', clean.pathname + clean.search + clean.hash)
  toast((messages[code] || c('登录没有成功，请重新尝试。', 'Sign-in failed. Please try again.')) + detail, { persistent: true })
}

/* ── catalog ───────────────────────────────────────────────── */
let catalogPromise = null
let communityCatalogPromise = null
/**
 * Static previews, optionally with one page of recent community works for
 * related suggestions. Discovery uses its own server search and pagination.
 */
export function loadCatalog(base, { community = true } = {}) {
  catalogPromise ??= (async () => {
    const r = await fetch(base + 'data/catalog.json', { credentials: 'same-origin' })
    if (!r.ok) throw new Error(t('主题目录读取失败（{status}）', { status: r.status }))
    const c = await r.json()
    return { ...c, mode: 'static' }
  })()
  if (!community) return catalogPromise
  if (!communityCatalogPromise) {
    const pending = catalogPromise.then(async catalog => {
      if (!(await getApi(base))) {
        if (hasTransientHealthError() && communityCatalogPromise === pending) communityCatalogPromise = null
        return catalog
      }
      let entries = []
      try { entries = (await api(base, 'api/themes?limit=60&offset=0')).themes } catch { /* official works remain usable */ }
      return { ...catalog, mode: 'community', themes: [...catalog.themes.filter(entry => entry.kind === 'official'), ...entries] }
    })
    communityCatalogPromise = pending
  }
  return communityCatalogPromise
}

/** Popularity only once there is enough of it to mean something. */
export function popularity(entry) {
  const s = entry.stats
  if (!s) return ''
  const parts = []
  if (s.likes > 0) parts.push(c('{n} 赞', s.likes === 1 ? '1 like' : '{n} likes', { n: s.likes }))
  if (s.downloads > 0) parts.push(c('{n} 次下载', s.downloads === 1 ? '1 download' : '{n} downloads', { n: s.downloads }))
  return parts.join(' · ')
}

/** Colour families for browsing, by accent hue. Below this accent chroma a theme counts as neutral. */
export const HUES = [
  { id: 'red', label: t('红'), swatch: '#C2453D', test: h => h >= 345 || h < 20 },
  { id: 'orange', label: t('橙黄'), swatch: '#C98A2B', test: h => h >= 20 && h < 95 },
  { id: 'green', label: t('绿'), swatch: '#4F8F4A', test: h => h >= 95 && h < 170 },
  { id: 'blue', label: t('青蓝'), swatch: '#2F7FA8', test: h => h >= 170 && h < 255 },
  { id: 'purple', label: t('紫'), swatch: '#8A5CC2', test: h => h >= 255 && h < 345 },
  { id: 'neutral', label: t('中性'), swatch: '#8A9096', test: () => false },
]
export function hueFamily(entry) {
  if (entry.inputs.acc < 0.06) return 'neutral'
  const h = ((entry.inputs.ah % 360) + 360) % 360
  return (HUES.find(f => f.test(h)) || HUES[5]).id
}

/** Wallpaper settings for paintPreview, or null for a theme without a picture. */
export function wallFor(entry, variant, base) {
  if (!entry.picture || !entry.layout) return null
  return { url: base + entry.picture.url, w: entry.picture.w || 1600, h: entry.picture.h || 1000, fx: entry.layout.fx, fy: entry.layout.fy, zoom: entry.layout.zoom, blur: entry.layout.blur, glass: entry.layout.glass, workBlur: entry.layout.workBlur, alphas: entry.alphas[variant] }
}

export function paintEntry(cc, entry, variant, base, order, mediaUrls = null) {
  const resolve = url => mediaUrls?.has(url) ? mediaUrls.get(url) : url
  const wall = wallFor(entry, variant, base)
  if (wall) wall.url = resolve(wall.url)
  const resolveFxLayer = layer => (layer?.kind === 'custom' && layer.spriteUrl ? { ...layer, spriteUrl: resolve(base + layer.spriteUrl) } : layer)
  const effects = entry.effects ? {
    ...entry.effects,
    particles: resolveFxLayer(entry.effects.particles),
    ...(entry.effects.second ? { second: resolveFxLayer(entry.effects.second) } : {}),
  } : null
  paintPreview(cc, entry.tokens[variant], {
    wall: wall?.url ? wall : null,
    radius: entry.radius,
    order,
    style: entry.style ?? null,
    presentation: entry.presentation ?? null,
    frameImageUrl: entry.frameImage?.url ? resolve(base + entry.frameImage.url) : null,
    variant,
    syntax: entry.syntax?.[variant] ?? null,
    effects,
    stickers: (entry.stickers ?? []).map(s => ({ ...s, url: resolve(base + s.url) })).filter(s => s.url),
  })
}

/** Short words for what a theme adds beyond colours and a picture (动效 · 挂件 · 桌宠). */
export function extrasOf(entry) {
  const out = []
  if (entry.effects?.particles) {
    const first = t(PARTICLE_WORDS[entry.effects.particles.kind] ?? '动效')
    const second = entry.effects.second ? t(PARTICLE_WORDS[entry.effects.second.kind] ?? '') : ''
    out.push(second ? `${first} + ${second}` : first)
  } else if (entry.effects?.motion) out.push(t('画面微动'))
  if (entry.stickers?.length) out.push(t('{n} 个挂件', { n: entry.stickers.length }))
  if (entry.pet) out.push(t('桌宠'))
  return out
}

const PARTICLE_WORDS = { snow: '飘雪', stars: '星光', fireflies: '萤火', petals: '花瓣', rain: '细雨', bubbles: '气泡', embers: '余烬', leaves: '落叶', sparkles: '闪光', meteors: '流星雨', aurora: '极光', sunbeams: '光柱', bokeh: '光斑', lanterns: '孔明灯', butterflies: '蝴蝶', mist: '薄雾', dandelion: '蒲公英', ripples: '涟漪', feathers: '羽毛', clouds: '云影', cranes: '纸鹤', custom: '自定义粒子' }

/* ── cards ─────────────────────────────────────────────────── */
const sizer = new ResizeObserver(items => {
  for (const it of items) {
    const cc = it.target.querySelector('.cc')
    if (cc) cc.style.transform = `scale(${it.contentRect.width / W})`
  }
})
const lazyMounts = new WeakMap()
const lazyObserver = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver(entries => {
      for (const it of entries) {
        if (!it.isIntersecting) continue
        lazyObserver.unobserve(it.target)
        const mount = lazyMounts.get(it.target)
        if (mount) { lazyMounts.delete(it.target); mount() }
      }
    }, { rootMargin: '600px 0px' })
  : null

export function kindBadge(entry) {
  return entry.kind === 'official' ? `<span class="badge official">${t('官方')}</span>` : entry.kind === 'demo' ? `<span class="badge demo" title="${t('示例数据，不是真实投稿')}">${t('演示')}</span>`
    : entry.status === 'pending' ? `<span class="status pending">${t('审核中')}</span>` : entry.status === 'rejected' ? `<span class="status rejected">${t('已驳回')}</span>` : ''
}

/**
 * Words that come with a theme: official themes and demo works carry English
 * in the catalog (entry.en); community themes are shown as their authors wrote them.
 */
export const themeName = entry => pick(entry.name, entry.en?.name)
export const themeDescription = entry => pick(entry.description || '', entry.en?.description)
export const themeTags = entry => (LANG === 'en' && entry.en?.tags ? entry.en.tags : entry.tags || [])
export const authorName = entry => pick(entry.author, entry.en?.author) || t('未署名')
/** The dev-mode backend names people “x（开发模式）”; show that part in the page's language. */
export const displayName = user => (user.name || user.login).replace(/（开发模式）$/, t('（开发模式）'))

export function installProtocolUrl(entry) {
  if (!entry?.id || !entry.pack || !['official', 'community'].includes(entry.kind)) return null
  const params = new URLSearchParams({ id: entry.id })
  if (entry.version) params.set('v', entry.version)
  return `cc-haha-skin://install?${params.toString()}`
}

export function triggerProtocolInstall(url, onNoResponse) {
  let reacted = false
  const mark = () => { reacted = true; cleanup() }
  const onVis = () => { if (document.hidden) mark() }
  const cleanup = () => {
    window.removeEventListener('blur', mark)
    document.removeEventListener('visibilitychange', onVis)
    clearTimeout(timer)
  }
  window.addEventListener('blur', mark)
  document.addEventListener('visibilitychange', onVis)
  const timer = setTimeout(() => {
    cleanup()
    if (!reacted) onNoResponse?.()
  }, 1500)
  const link = document.createElement('a')
  link.href = url
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export function themeCard(entry, { base, order, lazy = false }) {
  const card = document.createElement('article')
  card.className = 'card'
  const a = document.createElement('a')
  a.className = 'card-link'
  a.href = `${base}theme/?id=${encodeURIComponent(entry.id)}`
  let curVariant = entry.defaultVariant
  const T = entry.tokens[curVariant]
  const group = profileGroup(entry.style?.profile)
  const language = group?.profiles.find(p => p.id === entry.style?.profile)
  // One line of who/what, then small tags: the picture is the card; the words only label it.
  const style = group ? `${LANG === 'en' ? group.en : group.name} · ${LANG === 'en' ? language.en : language.name}` : (entry.picture ? t('有背景图') : t('纯配色'))
  const who = entry.kind === 'official' ? '' : `${authorName(entry)} · `
  const extraTags = extrasOf(entry)
  const tags = [curVariant === 'dark' ? t('深色') : t('浅色'), ...extraTags]
  const dlCount = Number(entry.stats?.downloads || 0)
  const likeCount = Number(entry.stats?.likes || 0)
  const statsHtml = entry.stats
    ? `<span class="card-stats" aria-label="${esc(c('{d} 次下载，{l} 个点赞', '{d} downloads, {l} likes', { d: dlCount, l: likeCount }))}">`
      + `<span class="card-stat is-dl${dlCount > 0 ? ' has-val' : ''}" title="${esc(c('下载热度', 'Downloads'))}">`
      + `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.2v7.6m0 0-2.8-2.8M8 9.8l2.8-2.8M3 12.8h10" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      + `<strong>${esc(String(dlCount))}</strong><span>${esc(c('下载', 'DL'))}</span>`
      + `</span>`
      + `<span class="card-stat is-like${likeCount > 0 ? ' has-val' : ''}" title="${esc(c('点赞量', 'Likes'))}">`
      + `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 13.5S2.4 9.9 2.4 5.8A3.1 3.1 0 0 1 8 4a3.1 3.1 0 0 1 5.6 1.8c0 4.1-5.6 7.7-5.6 7.7Z" fill="${likeCount > 0 ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`
      + `<strong>${esc(String(likeCount))}</strong><span>${esc(c('赞', 'Likes'))}</span>`
      + `</span>`
      + `</span>`
    : ''
  a.innerHTML = `<div class="card-shot"></div>
    <div class="card-meta">
      <b>${esc(themeName(entry))}</b>
      <span class="badges">${kindBadge(entry)}<span class="sw" aria-hidden="true"><i style="background:${esc(T.bg)}"></i><i style="background:${esc(T.s1)}"></i><i style="background:${esc(T.ac)}"></i></span></span>
      <span class="by">${esc(who + style)}</span>
      <span class="extras">${tags.map(w => `<i>${esc(w)}</i>`).join('')}${statsHtml}</span>
    </div>`
  a.setAttribute('aria-label', `${themeName(entry)}${t('，')}${authorName(entry)}${entry.kind === 'demo' ? t('，演示数据') : entry.kind === 'official' ? t('，官方主题') : ''}`)
  const shot = a.querySelector('.card-shot')
  shot.style.background = `linear-gradient(115deg, ${T.s0} 0 18%, ${T.bg} 18% 100%)`
  let cc = null
  const ensureMounted = () => {
    if (cc) return cc
    lazyMounts.delete(shot)
    lazyObserver?.unobserve(shot)
    cc = mountPreview(shot, { scene: 'home', mini: true })
    paintEntry(cc, entry, curVariant, base, order)
    const width = shot.getBoundingClientRect().width
    if (width > 0) cc.style.transform = `scale(${width / W})`
    sizer.observe(shot)
    return cc
  }
  if (entry.stickers != null && !Array.isArray(entry.stickers)) throw new TypeError('Invalid theme stickers')
  if (lazy && lazyObserver) {
    lazyMounts.set(shot, ensureMounted)
    lazyObserver.observe(shot)
  } else {
    ensureMounted()
  }
  card.append(a)
  const foot = document.createElement('div')
  foot.className = 'card-foot'
  const toneBtn = document.createElement('button')
  toneBtn.type = 'button'
  toneBtn.className = 'card-tone'
  const syncToneBtn = () => {
    const isDark = curVariant === 'dark'
    const tok = entry.tokens[curVariant]
    toneBtn.setAttribute('aria-pressed', String(curVariant !== entry.defaultVariant))
    toneBtn.setAttribute('aria-label', LANG === 'en'
      ? `Switch ${themeName(entry)} preview to ${isDark ? 'light' : 'dark'}`
      : `切换「${themeName(entry)}」为${isDark ? '浅色' : '深色'}预览`)
    toneBtn.innerHTML = `<span class="tone-dot" aria-hidden="true">${isDark ? '☾' : '☀'}</span><span>${isDark ? t('深色') : t('浅色')}</span>`
    const swDots = a.querySelectorAll('.sw i')
    if (swDots.length === 3) { swDots[0].style.background = tok.bg; swDots[1].style.background = tok.s1; swDots[2].style.background = tok.ac }
    const firstTag = a.querySelector('.extras i')
    if (firstTag) firstTag.textContent = isDark ? t('深色') : t('浅色')
  }
  syncToneBtn()
  toneBtn.onclick = () => {
    curVariant = curVariant === 'dark' ? 'light' : 'dark'
    syncToneBtn()
    const mounted = ensureMounted()
    paintEntry(mounted, entry, curVariant, base, order)
  }
  foot.append(toneBtn)
  const installUrl = installProtocolUrl(entry)
  if (installUrl) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'card-install'
    btn.dataset.installUri = installUrl
    btn.textContent = t('装进 cc-haha')
    btn.setAttribute('aria-label', t('把「{name}」装进 cc-haha', { name: themeName(entry) }))
    btn.onclick = () => triggerProtocolInstall(installUrl, () => {
      toast(t('没反应？请先在“帮助 → 安装与恢复”装好换肤器，或点进详情页下载主题包。'))
    })
    foot.append(btn)
  }
  card.append(foot)
  return card
}

/**
 * For pages that need the backend (and maybe a login): shows the right notice
 * and returns { health, user }, or null when the page cannot go on.
 */
export async function gate(base, { needLogin = false, why = '' } = {}) {
  const show = id => { const el = document.getElementById(id); if (el) el.hidden = false }
  const hide = id => { const el = document.getElementById(id); if (el) el.hidden = true }
  const showTransient = error => {
    hide('needApi'); hide('needLogin')
    let box = document.getElementById('needRetry')
    if (!box) {
      box = document.createElement('div')
      box.id = 'needRetry'
      box.className = 'panel-box gate'
      box.setAttribute('role', 'alert')
      const anchor = document.getElementById('needLogin') || document.getElementById('needApi') || document.getElementById('loading')
      if (anchor) anchor.after(box)
      else (document.getElementById('main') || document.body).prepend(box)
    }
    const detail = error instanceof ApiError && error.message
      ? error.message
      : c('网络或登录服务暂时不可用，你的登录状态未被清除，请稍后重试。', 'Network or sign-in service is temporarily unavailable. Your session has not been cleared; please retry shortly.')
    box.innerHTML = `<h2>${esc(c('连接暂时中断', 'Connection temporarily unavailable'))}</h2>
      <p class="hint" id="needRetryWhy">${esc(detail)}</p>
      <p><button class="btn primary" type="button" id="gateRetry">${esc(t('重试'))}</button></p>`
    box.hidden = false
    const btn = box.querySelector('#gateRetry')
    if (btn) btn.onclick = () => { btn.disabled = true; location.reload() }
  }
  hide('needRetry')
  const health = await getApi(base)
  const loading = document.getElementById('loading')
  if (loading) loading.hidden = true
  if (!health) {
    if (lastHealthTransientError) { showTransient(lastHealthTransientError); return null }
    show('needApi')
    return null
  }
  const user = await getMe(base)
  if (needLogin && !user) {
    if (lastMeTransientError) { showTransient(lastMeTransientError); return null }
    show('needLogin')
    const w = document.getElementById('needLoginWhy'), b = document.getElementById('gateLogin')
    if (!canLogin(health)) {
      // The backend is up but sign-in isn't configured yet: say so plainly and point at what works today.
      const h = document.querySelector('#needLogin h2'); if (h) h.textContent = t('投稿和收藏还没开放')
      if (w) w.textContent = t('网站的登录还在配置，开通后就能投稿和收藏。现在可以先在工坊做好主题、导出 .zip 留着，开放后直接投。')
      if (b) { const a = document.createElement('a'); a.className = 'btn primary'; a.href = base + 'studio/'; a.textContent = t('去工坊做主题'); b.replaceWith(a) }
      return null
    }
    if (w && why) w.textContent = why
    if (b) b.onclick = () => openLogin(base, why)
    return null
  }
  return { health, user }
}

const privatePreviewMedia = new Map()
let privatePreviewObserver = null
function clearPreviewMedia(box) {
  const state = privatePreviewMedia.get(box)
  if (!state) return
  privatePreviewMedia.delete(box); state.controller.abort()
  for (const url of state.urls.values()) if (url) URL.revokeObjectURL(url)
  if (privatePreviewMedia.size === 0) privatePreviewObserver?.disconnect()
}

/** A small live preview of an entry inside `box` (any element with class mini-shot). */
export function miniPreview(box, entry, variant, base, order) {
  clearPreviewMedia(box)
  box.querySelector('.cc')?.remove()
  const cc = mountPreview(box, { scene: 'home', mini: true })
  const media = [
    entry.picture?.url,
    entry.frameImage?.url,
    entry.effects?.particles?.spriteUrl,
    entry.effects?.second?.spriteUrl,
    entry.pet?.url,
    ...(entry.stickers ?? []).map(s => s.url),
  ].filter(Boolean)
    .map(url => base + url).filter(url => {
      const target = new URL(url, location.href)
      return target.origin === location.origin && target.pathname.startsWith('/api/media/') && emailAuthHeaders(url).Authorization
    })
  if (!media.length) paintEntry(cc, entry, variant, base, order)
  else {
    const state = { controller: new AbortController(), urls: new Map(media.map(url => [url, null])) }
    privatePreviewMedia.set(box, state)
    paintEntry(cc, entry, variant, base, order, state.urls)
    privatePreviewObserver ??= new MutationObserver(() => {
      for (const element of privatePreviewMedia.keys()) if (!element.isConnected) clearPreviewMedia(element)
    })
    if (privatePreviewMedia.size === 1) privatePreviewObserver.observe(document.body, { childList: true, subtree: true })
    Promise.all([...state.urls.keys()].map(async url => {
      try {
        const response = await fetch(url, { credentials: 'same-origin', headers: emailAuthHeaders(url), redirect: 'error', signal: state.controller.signal })
        if (!response.ok) return
        const image = await response.blob()
        if (privatePreviewMedia.get(box) !== state || state.controller.signal.aborted) return
        state.urls.set(url, URL.createObjectURL(image))
      } catch { /* An unavailable private image stays hidden. */ }
    })).then(() => {
      if (privatePreviewMedia.get(box) === state && box.isConnected) paintEntry(cc, entry, variant, base, order, state.urls)
      else if (privatePreviewMedia.get(box) === state) clearPreviewMedia(box)
    })
  }
  sizer.observe(box)
  return cc
}

export const VERSION_STATUS = { pending: t('审核中'), approved: t('已通过'), rejected: t('已驳回'), withdrawn: t('已撤回') }
export const THEME_STATUS = { listed: t('已公开'), unlisted: t('未公开'), removed: t('已下架') }

/** A check template in the page's language: params named t_… are words to translate, arrays are lists. */
function fillCheck(key, params = {}) {
  const vals = {}
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) vals[k] = v.map(x => (typeof x === 'string' ? t(x) : fillCheck(x.key, x.params))).join(t('；'))
    else vals[k] = k.startsWith('t_') ? t(String(v)) : v
  }
  return t(key, vals)
}

export function checklist(items) {
  const cls = c => (c.ok ? 'ok' : c.level === 'error' ? 'bad' : c.level === 'warning' ? 'warn' : 'info')
  const icon = c => (c.ok ? (c.level === 'info' ? 'i' : '✓') : c.level === 'error' ? '✕' : c.level === 'warning' ? '!' : 'i')
  // Labels are fixed strings; details may carry names and numbers, so the server also
  // sends the template (detailKey) and its values (params) — see apps/api/src/checks.ts.
  const detail = c => (c.detailKey ? fillCheck(c.detailKey, c.params) : c.detail ? t(c.detail) : '')
  return items.map(c => `<li class="${cls(c)}"><span class="ic" aria-hidden="true">${icon(c)}</span><span>${esc(t(c.label))}${detail(c) ? `<small>${esc(detail(c))}</small>` : ''}</span></li>`).join('')
}
