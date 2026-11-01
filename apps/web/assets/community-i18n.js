import { LANG } from '../shared/i18n.js'

// Community copy stays with its pages; the studio's translation bundle is shared.
export const c = (zh, en, values = {}) => (LANG === 'en' ? en : zh).replace(/\{(\w+)\}/g, (match, key) => key in values ? String(values[key]) : match)

export function node(tag, text = '', attrs = {}) {
  const element = document.createElement(tag)
  element.textContent = text
  for (const [key, value] of Object.entries(attrs)) if (value != null) element.setAttribute(key, String(value))
  return element
}

export const button = (text, run, attrs = {}) => {
  const element = node('button', text, { type: 'button', class: 'btn', ...attrs })
  if (run) element.onclick = async () => {
    element.disabled = true
    try { await run(element) } finally { element.disabled = false }
  }
  return element
}

export function moreButton(run) { return button(c('加载更多', 'Load more'), run, { class: 'btn community-more', hidden: '' }) }

export function field(label, control) {
  const wrapper = node('label', '', { class: 'field' })
  wrapper.append(node('span', label), control)
  return wrapper
}

export function select(options, attrs = {}) {
  const element = node('select', '', attrs)
  element.append(...options.map(([value, text]) => node('option', text, { value })))
  return element
}
