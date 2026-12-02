// Keep this entry free of imports: even a dependency download failure must
// leave the server-rendered poster, navigation and category links usable.
const status = document.getElementById('homeStatus')
const message = document.getElementById('homeStatusText')
const retry = document.getElementById('homeRetry')
function translateFallback() {
  if (document.documentElement.lang !== 'en') return
  for (const element of document.querySelectorAll('[data-fallback-en]')) element.textContent = element.dataset.fallbackEn
  for (const element of document.querySelectorAll('[data-fallback-aria-en]')) element.setAttribute('aria-label', element.dataset.fallbackAriaEn)
  for (const element of document.querySelectorAll('[data-fallback-alt-en]')) element.setAttribute('alt', element.dataset.fallbackAltEn)
}
// Essential static links stay English even if the main translation graph stalls.
translateFallback()
function unavailable() {
  translateFallback()
  document.documentElement.classList.remove('i18n-pending')
  if (!status || !message || !retry) return
  status.dataset.stage = 'module'
  message.textContent = document.documentElement.lang === 'en'
    ? 'Interactive preview could not load. You can still browse or create a theme.'
    : '交互预览暂未加载，仍可浏览或制作主题。'
  status.hidden = false
  retry.disabled = false
  retry.onclick = () => location.reload()
}
const timer = setTimeout(unavailable, 9500)
import('./home.js').then(() => {
  if (status?.dataset.stage === 'module') status.hidden = true
}).catch(error => {
  console.warn('Home interactive module unavailable:', error)
  unavailable()
}).finally(() => clearTimeout(timer))
