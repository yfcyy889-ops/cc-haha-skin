// Shared light/dark site-shell toggle (used by site.js header and studio topbar).
// Respects prefers-color-scheme until the visitor explicitly switches; persists in localStorage.
import { pick } from './i18n.js'

const STORAGE_KEY = 'cc-haha-skin-theme'
const SUN_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.2M12 19.8V22M4.93 4.93l1.56 1.56M17.51 17.51l1.56 1.56M2 12h2.2M19.8 12H22M4.93 19.07l1.56-1.56M17.51 6.49l1.56-1.56"/></svg>'
const MOON_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11z"/></svg>'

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
    btn.innerHTML = cur === 'dark' ? SUN_SVG : MOON_SVG
  }
  sync()
  btn.addEventListener('click', () => {
    const next = effectiveShellTheme() === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* ignore storage restrictions */ }
    sync()
    window.dispatchEvent(new CustomEvent('cc-site-theme-change', { detail: { theme: next } }))
  })
  if (typeof matchMedia === 'function') {
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (!document.documentElement.dataset.theme) sync()
    })
  }
  return btn
}
