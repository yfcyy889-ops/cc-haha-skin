// Shared light/dark site-shell toggle (used by site.js header and studio topbar).
// Respects prefers-color-scheme until the visitor explicitly switches; persists in localStorage.
import { pick } from './i18n.js'

const STORAGE_KEY = 'cc-haha-skin-theme'

export function effectiveShellTheme() {
  const explicit = document.documentElement.dataset.theme
  if (explicit === 'light' || explicit === 'dark') return explicit
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function createThemeToggle(className = 'theme-toggle') {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = className
  const sync = () => {
    const cur = effectiveShellTheme()
    const nextDark = cur !== 'dark'
    btn.setAttribute('aria-pressed', String(cur === 'dark'))
    const label = nextDark
      ? pick('切换网站为深色外观', 'Switch site to dark appearance')
      : pick('切换网站为浅色外观', 'Switch site to light appearance')
    btn.setAttribute('aria-label', label)
    btn.title = label
    btn.innerHTML = cur === 'dark'
      ? '<span aria-hidden="true">☀</span>'
      : '<span aria-hidden="true">☾</span>'
  }
  sync()
  btn.addEventListener('click', () => {
    const next = effectiveShellTheme() === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* ignore storage restrictions */ }
    sync()
  })
  if (typeof matchMedia === 'function') {
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (!document.documentElement.dataset.theme) sync()
    })
  }
  return btn
}
