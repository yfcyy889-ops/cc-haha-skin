import { api, esc, fmtDate, gate, renderChrome, themeCard } from './site.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'author' })
const $ = s => document.querySelector(s)
const login = new URLSearchParams(location.search).get('login') || ''

const ctx = await gate(BASE)
if (ctx) {
  try {
    const d = await api(BASE, `api/users/${encodeURIComponent(login)}`)
    const u = d.user
    document.title = `${u.login} · 作者 · cc-haha-skin`
    const face = u.avatarUrl ? `<img src="${esc(u.avatarUrl)}" alt="">` : `<span class="avatar" aria-hidden="true">${esc(u.login.replace(/^dev-/, '').slice(0, 1).toUpperCase())}</span>`
    $('#prof').innerHTML = `${face}<div><h1>${esc(u.name || u.login)}</h1><p>${esc(u.login)}${u.dev ? ' · 开发模式账号' : ''} · ${fmtDate(u.since)} 加入 · ${d.themes.length} 个主题</p></div>`
    $('#prof').hidden = false
    $('#themes').replaceChildren(...d.themes.map(t => themeCard(t, { base: BASE, order: Object.keys(t.tokens.light) })))
    $('#none').hidden = d.themes.length > 0
  } catch (e) {
    $('#none').textContent = e.status === 404 ? '没有这位作者。' : e.message
    $('#none').hidden = false
  }
}
