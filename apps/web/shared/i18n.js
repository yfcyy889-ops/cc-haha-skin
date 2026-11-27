/**
 * English for the site and the studio. Chinese is written in the source as is
 * and doubles as the key: t('发现主题') is “发现主题” on a Chinese page and the
 * dictionary's English (shared/i18n/en.js) on an English one. Placeholders
 * look like {name}. Static page text is translated in place by translatePage().
 *
 * The language itself is chosen by shared/lang.js before the page is drawn.
 * Anything an English page asks for that the dictionary lacks is collected in
 * window.__i18nMissing; the browser checks fail on it.
 */
export const LANG = typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'zh'
export const EN_DICT = LANG === 'en' ? (await import('./i18n/en.js')).default : null

const missing = new Set()
if (typeof window !== 'undefined') window.__i18nMissing = missing

const norm = s => s.replace(/\s+/g, ' ').trim()
const CJK = /[㐀-鿿　-〿！-｠]/

function lookup(zh) {
  if (!EN_DICT) return zh
  const hit = EN_DICT[zh] ?? EN_DICT[norm(zh)]
  if (hit === undefined) { if (CJK.test(zh)) missing.add(zh); return zh }
  return hit
}

/** The text in the page's language, with {placeholders} filled in from `vars`. */
export function t(zh, vars) {
  const s = lookup(zh)
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s
}

/** Pick between a Chinese and an English version of something that is not a dictionary string. */
export const pick = (zh, en) => (LANG === 'en' && en != null && en !== '' ? en : zh)

const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'content']
const SKIP = 'script, style, [translate="no"], [lang^="zh"]:not(html)'
/** Inline markup that belongs to a sentence: a sentence containing any of these is translated whole. */
const INLINE = new Set(['A', 'B', 'CODE', 'EM', 'STRONG', 'KBD', 'I', 'BR'])

function isSentenceWithMarkup(el) {
  let cjk = false, inline = false
  for (const n of el.childNodes) {
    if (n.nodeType === 3 && CJK.test(n.nodeValue)) cjk = true
    else if (n.nodeType === 1 && INLINE.has(n.tagName)) inline = true
  }
  return cjk && inline
}

/**
 * Translate the static text of a page (or of one element) in place. A
 * sentence with links, code or emphasis inside is looked up whole, by its
 * inner HTML, so the English can put the link where English puts it; every
 * other text node and the usual text attributes are looked up one by one.
 */
export function translatePage(root = document) {
  const doc = root.ownerDocument || root
  if (EN_DICT) {
    if (root === document) document.title = lookup(norm(document.title))
    const scope = root === document ? document.documentElement : root
    const done = new Set()
    for (const el of [scope, ...scope.querySelectorAll('*')]) {
      if (el.closest(SKIP) || !isSentenceWithMarkup(el)) continue
      let inside = false
      for (let p = el.parentElement; p && !inside; p = p.parentElement) inside = done.has(p)
      if (inside) continue
      el.innerHTML = lookup(norm(el.innerHTML))
      done.add(el)
    }
    const walker = doc.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
    const nodes = []
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n)
    for (const n of nodes) {
      const raw = n.nodeValue
      if (!CJK.test(raw)) continue
      const p = n.parentElement
      if (!p || p.closest(SKIP)) continue
      let inside = false
      for (let a = p; a && !inside; a = a.parentElement) inside = done.has(a)
      if (inside) continue
      const key = norm(raw)
      const out = lookup(key)
      if (out !== key) n.nodeValue = raw.replace(raw.trim(), out)
    }
    for (const el of scope.querySelectorAll(ATTRS.map(a => `[${a}]`).join(','))) {
      if (el.closest(SKIP)) continue
      for (const a of ATTRS) {
        const v = el.getAttribute(a)
        if (v && CJK.test(v)) el.setAttribute(a, lookup(norm(v)))
      }
    }
  }
  if (root === document) document.documentElement.classList.remove('i18n-pending')
}

/** A link that switches the page to the other language, keeping where you are. */
export function langSwitch(className = '') {
  const other = LANG === 'en' ? 'zh' : 'en'
  const url = new URL(location.href)
  url.searchParams.set('lang', other)
  const href = `${url.pathname}${url.search}${url.hash}`.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return other === 'en'
    ? `<a class="${className}" href="${href}" lang="en" hreflang="en">English</a>`
    : `<a class="${className}" href="${href}" lang="zh-CN" hreflang="zh-CN">中文</a>`
}

/** Dates as written (UTC): “2026 年 10 月 14 日” or “Oct 14, 2026”. */
export function fmtDate(iso) {
  const d = new Date(iso)
  if (isNaN(d)) return ''
  if (LANG === 'en') return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
  return `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`
}
