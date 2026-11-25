// Decides the page language before anything is drawn. Loaded as a classic
// script at the top of every page (the site's CSP allows no inline scripts).
//
// Order: ?lang=en|zh in the address (and remembered), then the remembered
// choice, then the browser's first language — Chinese gets 中文, anything
// else English. English pages stay invisible until shared/i18n.js has
// translated them, so no one sees a flash of Chinese; if that never happens
// the page is shown anyway after a moment.
(function () {
  var KEY = 'cc-haha-skin-lang'
  var lang = null
  try {
    var asked = new URLSearchParams(location.search).get('lang')
    if (asked === 'en' || asked === 'zh') { lang = asked; localStorage.setItem(KEY, asked) }
    else lang = localStorage.getItem(KEY)
  } catch (e) { /* storage blocked: fall back to the browser language */ }
  if (lang !== 'en' && lang !== 'zh') {
    var first = (navigator.languages && navigator.languages[0]) || navigator.language || 'zh'
    lang = /^zh\b/i.test(first) ? 'zh' : 'en'
  }
  var root = document.documentElement
  try {
    var savedTheme = localStorage.getItem('cc-haha-skin-theme')
    if (savedTheme === 'light' || savedTheme === 'dark') root.dataset.theme = savedTheme
  } catch (e) { /* storage blocked */ }
  root.lang = lang === 'en' ? 'en' : 'zh-CN'
  if (lang === 'en') {
    root.classList.add('i18n-pending')
    var style = document.createElement('style')
    style.textContent = 'html.i18n-pending body{visibility:hidden}'
    document.head.appendChild(style)
    setTimeout(function () { root.classList.remove('i18n-pending') }, 2500)
  }
})()
