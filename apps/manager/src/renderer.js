// Runs inside cc-haha's window, in an isolated world of its own ("cc-haha-skin"):
// it shares the page's DOM but none of its JavaScript, and it is the only place
// the manager's message channel (`__ccHahaSkinSend`) exists. cc-haha's own
// scripts — and anything a conversation might render — cannot reach it.
//
// It does three things: puts the theme's stylesheet and picture on the page,
// tells light from dark (from the palette chosen in cc-haha's settings), and
// draws the 主题 / Themes button and panel in the sidebar.
//
// The manager substitutes INITIAL with the current theme's stylesheet before
// registering this script, so colours are there on the first paint.
;(() => {
  // The blank page a window shows before cc-haha's own page loads: nothing to dress.
  if (globalThis.__ccHahaSkin || location.href === 'about:blank') return
  const INITIAL = /*INITIAL*/ null

  const DARK_PALETTES = ['dark', 'ink-blue']
  const LIGHT_PALETTES = ['white', 'paper', 'warm-classic', 'celadon']
  const STYLE_ID = 'cc-haha-skin-style'
  const HOST_ID = 'cc-haha-skin-host'

  const state = {
    id: null,
    css: '',
    picture: null, // { sha256, mimeType }
    hero: null, // selector of the new-session title and subtitle, from the manager
    pictures: new Map(), // sha256 → object URL
    waiting: new Map(), // sha256 → [resolve]
    library: null, // { themes, current, version, verified }
    panelOpen: false,
    busy: false,
    off: false, // pet window: nothing here
  }

  const send = msg => {
    try { globalThis.__ccHahaSkinSend(JSON.stringify(msg)) } catch { /* manager gone: cc-haha closes too */ }
  }

  /* ── Words ─────────────────────────────────────────────────────── */

  const WORDS = {
    zh: {
      button: '主题', title: '主题', original: '原版 cc-haha', originalNote: '不换肤', official: '官方', using: '正在用',
      import: '导入主题包…', folder: '主题文件夹', importing: '正在导入…', imported: '已导入「{name}」', replaced: '已更新「{name}」',
      removed: '已删除「{name}」', remove: '删除', confirmRemove: '删除「{name}」？删除后要重新导入才能再用。', cancel: '取消',
      tooBig: '主题包超过 32 MB。', notZip: '请选择 .zip 主题包。', close: '关闭',
      unverified: '这个 cc-haha 版本（{version}）还没核对过，背景效果可能不完整；颜色不受影响。',
      noPicture: '纯配色', light: '浅色', dark: '深色',
      errors: {
        'not-a-zip': '这不是 .zip 文件，或者文件已损坏。',
        'unsafe-archive': '主题包里有不安全的内容（链接、奇怪的文件名或过大的文件），没有导入。',
        'too-large': '主题包超过 32 MB。',
        'checksum-mismatch': '主题包里的文件和清单对不上，可能下载不完整或被改过。',
        'no-theme-json': '主题包里没有 theme.json，不像是 cc-haha-skin 主题包。',
        'bad-json': '主题包里的 JSON 格式有误。',
        'not-a-theme': 'theme.json 读不懂，可能不是 cc-haha-skin 的主题。',
        'official-id': '这个主题包和官方主题用了同一个编号，没有导入。',
        unreadable: '读不了这个主题包。',
      },
    },
    en: {
      button: 'Themes', title: 'Themes', original: 'Original cc-haha', originalNote: 'no theme', official: 'Official', using: 'In use',
      import: 'Import a theme pack…', folder: 'Themes folder', importing: 'Importing…', imported: 'Imported “{name}”', replaced: 'Updated “{name}”',
      removed: 'Deleted “{name}”', remove: 'Delete', confirmRemove: 'Delete “{name}”? You would have to import it again to use it.', cancel: 'Cancel',
      tooBig: 'The pack is larger than 32 MB.', notZip: 'Choose a .zip theme pack.', close: 'Close',
      unverified: 'This cc-haha version ({version}) has not been checked yet; the picture may not show everywhere. Colours are not affected.',
      noPicture: 'Colours only', light: 'Light', dark: 'Dark',
      errors: {
        'not-a-zip': 'This is not a .zip file, or it is damaged.',
        'unsafe-archive': 'The pack holds something unsafe (a link, an odd file name or an oversized file) and was not imported.',
        'too-large': 'The pack is larger than 32 MB.',
        'checksum-mismatch': 'The files in the pack do not match its manifest; it may be incomplete or altered.',
        'no-theme-json': 'The pack has no theme.json; it does not look like a cc-haha-skin theme pack.',
        'bad-json': 'The pack has malformed JSON.',
        'not-a-theme': 'theme.json could not be read; it may not be a cc-haha-skin theme.',
        'official-id': 'The pack uses the id of an official theme and was not imported.',
        unreadable: 'The pack could not be read.',
      },
    },
  }
  const lang = () => (/^zh/i.test(document.documentElement?.lang || navigator.language || '') ? 'zh' : 'en')
  const w = (key, params = {}) => {
    const words = WORDS[lang()]
    const raw = key.startsWith('errors.') ? (words.errors[key.slice(7)] || words.errors.unreadable) : (words[key] ?? key)
    return raw.replace(/\{(\w+)\}/g, (m, k) => (params[k] ?? m))
  }
  const themeName = t => (lang() === 'en' && t.nameEn) || t.name

  /* ── The theme on the page ─────────────────────────────────────── */

  const html = () => document.documentElement

  function groundOf() {
    const h = html()
    const palette = h.dataset.theme || ''
    if (DARK_PALETTES.includes(palette)) return 'dark'
    if (LIGHT_PALETTES.includes(palette)) return 'light'
    // A palette this version does not know: measure cc-haha's own ground colour.
    const had = h.hasAttribute('data-skin')
    h.removeAttribute('data-skin')
    const bg = getComputedStyle(h).getPropertyValue('--cc-bg').trim()
    if (had) h.setAttribute('data-skin', '')
    const m = /^#?([0-9a-f]{6})$/i.exec(bg)
    if (!m) return 'light'
    const n = parseInt(m[1], 16)
    const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
    return lum < 0.45 ? 'dark' : 'light'
  }

  function styleElement() {
    let s = document.getElementById(STYLE_ID)
    if (!s && html()) {
      s = document.createElement('style')
      s.id = STYLE_ID
      ;(document.head || html()).appendChild(s)
    }
    return s
  }

  function render() {
    const h = html()
    if (!h) return
    if (state.off || !state.id) {
      h.removeAttribute('data-skin')
      h.removeAttribute('data-skin-ground')
      h.removeAttribute('data-skin-look')
      h.style.removeProperty('--skin-wall')
      const s = document.getElementById(STYLE_ID)
      if (s) s.textContent = ''
      return
    }
    const s = styleElement()
    if (s && s.textContent !== state.css) s.textContent = state.css
    h.setAttribute('data-skin', '')
    h.setAttribute('data-skin-ground', groundOf())
    const url = state.picture && state.pictures.get(state.picture.sha256)
    if (url) {
      h.style.setProperty('--skin-wall', `url("${url}")`)
      h.setAttribute('data-skin-look', '')
    } else {
      h.removeAttribute('data-skin-look')
      h.style.removeProperty('--skin-wall')
    }
  }

  function pictureUrl(sha256) {
    if (state.pictures.has(sha256)) return Promise.resolve(state.pictures.get(sha256))
    return new Promise(resolve => {
      const list = state.waiting.get(sha256)
      if (list) { list.push(resolve); return }
      state.waiting.set(sha256, [resolve])
      send({ t: 'picture', sha256 })
    })
  }

  function receivePicture(msg) {
    const bytes = Uint8Array.from(atob(msg.data), c => c.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes], { type: msg.mimeType }))
    state.pictures.set(msg.sha256, url)
    for (const resolve of state.waiting.get(msg.sha256) || []) resolve(url)
    state.waiting.delete(msg.sha256)
  }

  function applyTheme(msg) {
    state.id = msg.id || null
    state.css = msg.css || ''
    state.picture = msg.picture || null
    state.hero = typeof msg.hero === 'string' ? msg.hero : null
    render()
    placeHero()
    if (state.picture) pictureUrl(state.picture.sha256).then(render)
    if (state.library) { state.library.current = state.id; drawPanel() }
  }

  /* ── Button and panel ──────────────────────────────────────────── */

  let host = null
  let ui = null

  const PANEL_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap { font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; color: var(--cc-t1, #222); }
button { font: inherit; color: inherit; }
.btn { position: fixed; z-index: 2147483000; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 8px;
  border: 1px solid var(--cc-bd, #ddd); border-radius: 8px; background: var(--cc-bg, #fff); cursor: pointer; color: var(--cc-t2, #555);
  box-shadow: 0 1px 2px rgba(0,0,0,.06); }
.btn:hover { color: var(--cc-t1, #222); border-color: var(--cc-bd-strong, #bbb); }
.btn:focus-visible, .row:focus-visible, .act:focus-visible { outline: 2px solid var(--cc-ac, #c96442); outline-offset: 2px; }
.btn svg { width: 15px; height: 15px; }
.panel { position: fixed; z-index: 2147483001; width: 340px; max-height: min(560px, calc(100vh - 80px)); display: flex; flex-direction: column;
  background: var(--cc-bg, #fff); border: 1px solid var(--cc-bd, #ddd); border-radius: 14px; box-shadow: 0 18px 50px rgba(0,0,0,.28); overflow: hidden; }
.head { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 8px; font-weight: 600; font-size: 14px; }
.x { border: 0; background: transparent; cursor: pointer; width: 26px; height: 26px; border-radius: 6px; color: var(--cc-t3, #888); }
.x:hover { background: var(--cc-s1, #f2f2f2); color: var(--cc-t1, #222); }
.note { margin: 0 14px 8px; padding: 8px 10px; border-radius: 8px; background: var(--cc-wn-soft, #fff4e0); color: var(--cc-wn-ink, #7a4b00); font-size: 12px; }
.list { overflow: auto; padding: 4px 8px 8px; }
.row { display: grid; grid-template-columns: 64px 1fr auto; gap: 10px; align-items: center; width: 100%; padding: 7px 8px; border: 1px solid transparent;
  border-radius: 10px; background: transparent; cursor: pointer; text-align: left; }
.row:hover { background: var(--cc-s1, #f4f4f4); }
.row[aria-checked="true"] { border-color: var(--cc-ac-border, #c96442); background: var(--cc-ac-soft, #fbeee8); }
.thumb { width: 64px; height: 40px; border-radius: 6px; border: 1px solid var(--cc-bd, #ddd); background: var(--cc-s1, #eee) center / cover no-repeat; position: relative; overflow: hidden; }
.thumb .sw { position: absolute; bottom: 3px; left: 3px; display: flex; gap: 2px; }
.thumb .sw i { display: block; width: 8px; height: 8px; border-radius: 2px; box-shadow: 0 0 0 1px rgba(0,0,0,.15); }
.name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta { color: var(--cc-t3, #888); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag { font-size: 11px; color: var(--cc-ac-ink, #9a3f22); }
.del { border: 0; background: transparent; color: var(--cc-t3, #888); cursor: pointer; padding: 4px 6px; border-radius: 6px; font-size: 12px; visibility: hidden; }
.row:hover .del, .row:focus-within .del { visibility: visible; }
.del:hover { background: var(--cc-er-soft, #fde8e8); color: var(--cc-er-ink, #a11); }
.foot { display: flex; gap: 8px; padding: 10px 14px 12px; border-top: 1px solid var(--cc-bd, #e5e5e5); }
.act { flex: 1; height: 32px; border-radius: 8px; border: 1px solid var(--cc-bd, #ddd); background: var(--cc-s0, #fafafa); cursor: pointer; }
.act.primary { background: var(--cc-ac, #c96442); color: var(--cc-on-ac, #fff); border-color: transparent; }
.act:hover { filter: brightness(1.05); }
.act[disabled] { opacity: .6; cursor: default; }
.toast { position: fixed; z-index: 2147483002; left: 50%; bottom: 28px; transform: translateX(-50%); max-width: 520px; padding: 10px 14px; border-radius: 10px;
  background: var(--cc-t1, #222); color: var(--cc-bg, #fff); box-shadow: 0 10px 30px rgba(0,0,0,.25); font-size: 13px; }
.toast.err { background: var(--cc-er, #c33); color: #fff; }
.confirm { padding: 10px 14px; border-top: 1px solid var(--cc-bd, #e5e5e5); display: grid; gap: 8px; }
.confirm .actions { display: flex; gap: 8px; justify-content: flex-end; }
.confirm .act { flex: 0 0 auto; padding: 0 12px; }
.confirm .danger { background: var(--cc-er, #c33); color: #fff; border-color: transparent; }
@media (prefers-reduced-motion: no-preference) { .panel { animation: rise .14s ease-out; } }
@keyframes rise { from { opacity: 0; transform: translateY(6px); } }
`
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.8-1.9 0-.5-.2-.9-.5-1.3-.3-.3-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.4 17 3 12 3Z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15.5" cy="7.5" r="1"/></svg>'

  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') e.textContent = v
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : String(v))
    }
    for (const c of children) if (c) e.append(c)
    return e
  }

  function ensureUi() {
    if (ui || state.off || !document.body) return
    host = document.createElement('div')
    host.id = HOST_ID
    const root = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = PANEL_CSS
    const wrap = el('div', { class: 'wrap' })
    const btn = el('button', { class: 'btn', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => togglePanel() })
    btn.innerHTML = ICON
    btn.append(el('span', { text: w('button') }))
    wrap.append(btn)
    root.append(style, wrap)
    document.body.appendChild(host)
    ui = { root, wrap, btn, panel: null, toast: null, confirm: null, file: null }
    placeButton()
  }

  /** In the sidebar's bottom bar, left of the version number; bottom-left of the window when the sidebar is closed. */
  /** Where the new-session title and subtitle are, for the soft backing the stylesheet draws behind them. */
  function placeHero() {
    const h = html()
    const sel = state.hero
    const els = sel ? [...document.querySelectorAll(sel)] : []
    const boxes = els.map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0)
    if (!boxes.length) {
      for (const k of ['x', 'y', 'w', 'h']) h.style.removeProperty(`--skin-hero-${k}`)
      return
    }
    const left = Math.min(...boxes.map(r => r.left)), right = Math.max(...boxes.map(r => r.right))
    const top = Math.min(...boxes.map(r => r.top)), bottom = Math.max(...boxes.map(r => r.bottom))
    h.style.setProperty('--skin-hero-x', `${Math.round((left + right) / 2)}px`)
    h.style.setProperty('--skin-hero-y', `${Math.round((top + bottom) / 2)}px`)
    h.style.setProperty('--skin-hero-w', `${Math.round((right - left) / 2 + 150)}px`)
    h.style.setProperty('--skin-hero-h', `${Math.round((bottom - top) / 2 + 90)}px`)
  }

  function placeButton() {
    placeHero()
    if (!ui) return
    const b = ui.btn
    const version = document.querySelector('[data-testid="sidebar-app-version"]')
    const dock = document.querySelector('[data-testid="sidebar-settings-dock"]')
    const r = version?.getBoundingClientRect()
    const d = dock?.getBoundingClientRect()
    let left, top
    if (r && d && r.width > 0 && d.width > 120) {
      const width = b.offsetWidth || 70
      left = Math.max(d.left + 96, r.left - width - 6)
      top = d.top + (d.height - 28) / 2
    } else {
      left = 12
      top = window.innerHeight - 40
    }
    b.style.left = `${Math.round(left)}px`
    b.style.top = `${Math.round(top)}px`
    if (ui.panel) placePanel()
  }

  function placePanel() {
    const b = ui.btn.getBoundingClientRect()
    const p = ui.panel
    const left = Math.min(Math.max(8, b.left - 10), window.innerWidth - 348)
    p.style.left = `${Math.round(left)}px`
    p.style.bottom = `${Math.round(window.innerHeight - b.top + 8)}px`
  }

  function togglePanel(open = !state.panelOpen) {
    state.panelOpen = open
    ui.btn.setAttribute('aria-expanded', String(open))
    if (!open) {
      ui.panel?.remove()
      ui.panel = null
      ui.confirm = null
      return
    }
    send({ t: 'list' })
    drawPanel()
  }

  function thumbFor(t) {
    const box = el('span', { class: 'thumb', 'aria-hidden': 'true' })
    const g = (t.defaultVariant === 'dark' ? t.swatches.dark : t.swatches.light)
    box.style.background = `linear-gradient(135deg, ${g[0]} 0 55%, ${g[1]} 55% 100%)`
    const sw = el('span', { class: 'sw' })
    for (const c of [g[2], g[3]]) { const i = el('i'); i.style.background = c; sw.append(i) }
    box.append(sw)
    if (t.hasPicture && t.pictureSha) {
      pictureUrl(t.pictureSha).then(url => { box.style.backgroundImage = `url("${url}")`; box.style.backgroundSize = 'cover' })
    }
    return box
  }

  function drawPanel() {
    if (!ui || !state.panelOpen) return
    const lib = state.library
    const panel = el('div', { class: 'panel', role: 'dialog', 'aria-label': w('title') })
    const head = el('div', { class: 'head' }, [el('span', { text: w('title') }), el('button', { class: 'x', type: 'button', 'aria-label': w('close'), text: '✕', onclick: () => togglePanel(false) })])
    panel.append(head)
    if (lib && !lib.verified && lib.version) panel.append(el('div', { class: 'note', text: w('unverified', { version: lib.version }) }))
    const list = el('div', { class: 'list', role: 'radiogroup', 'aria-label': w('title') })
    const current = state.id
    const original = el('button', { class: 'row', type: 'button', role: 'radio', 'aria-checked': String(!current), onclick: () => choose(null) }, [
      (() => { const b = el('span', { class: 'thumb', 'aria-hidden': 'true' }); b.style.background = 'linear-gradient(135deg, #ffffff 0 50%, #1f1f1f 50% 100%)'; return b })(),
      el('span', {}, [el('div', { class: 'name', text: w('original') }), el('div', { class: 'meta', text: w('originalNote') })]),
      el('span'),
    ])
    list.append(original)
    for (const t of lib?.themes || []) {
      const meta = [t.source === 'official' ? w('official') : t.author, t.license, t.hasPicture ? null : w('noPicture')].filter(Boolean).join(' · ')
      const del = t.source === 'imported'
        ? el('button', { class: 'del', type: 'button', text: w('remove'), onclick: e => { e.stopPropagation(); askRemove(t) } })
        : el('span')
      list.append(el('button', { class: 'row', type: 'button', role: 'radio', 'aria-checked': String(current === t.id), title: themeName(t), onclick: () => choose(t.id) }, [
        thumbFor(t),
        el('span', { style: 'min-width:0' }, [el('div', { class: 'name', text: themeName(t) }), el('div', { class: 'meta', text: meta })]),
        del,
      ]))
    }
    panel.append(list)
    if (ui.confirm) panel.append(ui.confirm)
    const file = el('input', { type: 'file', accept: '.zip,application/zip', hidden: true, onchange: () => importFile(file) })
    const imp = el('button', { class: 'act primary', type: 'button', text: state.busy ? w('importing') : w('import'), disabled: state.busy, onclick: () => file.click() })
    const folder = el('button', { class: 'act', type: 'button', text: w('folder'), onclick: () => send({ t: 'open', what: 'folder' }) })
    panel.append(el('div', { class: 'foot' }, [imp, folder, file]))
    if (ui.panel) ui.panel.replaceWith(panel)
    else ui.wrap.append(panel)
    ui.panel = panel
    placePanel()
  }

  function choose(id) {
    send({ t: 'use', id })
  }

  function askRemove(t) {
    ui.confirm = el('div', { class: 'confirm', role: 'alertdialog' }, [
      el('div', { text: w('confirmRemove', { name: themeName(t) }) }),
      el('div', { class: 'actions' }, [
        el('button', { class: 'act', type: 'button', text: w('cancel'), onclick: () => { ui.confirm = null; drawPanel() } }),
        el('button', { class: 'act danger', type: 'button', text: w('remove'), onclick: () => { ui.confirm = null; send({ t: 'remove', id: t.id }) } }),
      ]),
    ])
    drawPanel()
  }

  function toast(text, error = false) {
    if (!ui) return
    ui.toast?.remove()
    const t = el('div', { class: `toast${error ? ' err' : ''}`, role: error ? 'alert' : 'status', text })
    ui.wrap.append(t)
    ui.toast = t
    setTimeout(() => { if (ui.toast === t) { t.remove(); ui.toast = null } }, error ? 7000 : 3500)
  }

  function importFile(input) {
    const f = input.files && input.files[0]
    input.value = ''
    if (!f) return
    if (!/\.zip$/i.test(f.name)) { toast(w('notZip'), true); return }
    if (f.size > 32 * 1024 * 1024) { toast(w('tooBig'), true); return }
    state.busy = true
    drawPanel()
    const reader = new FileReader()
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result)
      let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
      send({ t: 'import', data: btoa(bin) })
    }
    reader.onerror = () => { state.busy = false; drawPanel(); toast(w('errors.unreadable'), true) }
    reader.readAsArrayBuffer(f)
  }

  /* ── Messages from the manager ─────────────────────────────────── */

  function receive(msg) {
    if (!msg || typeof msg !== 'object') return
    switch (msg.t) {
      case 'theme': applyTheme(msg); break
      case 'picture': receivePicture(msg); break
      case 'library':
        state.library = { themes: msg.themes || [], current: msg.current ?? null, version: msg.version || null, verified: Boolean(msg.verified) }
        drawPanel()
        break
      case 'result':
        if (msg.op === 'import') {
          state.busy = false
          if (msg.ok) toast(w(msg.replaced ? 'replaced' : 'imported', { name: msg.name }))
          else toast(w('errors.' + msg.code), true)
        } else if (msg.op === 'remove' && msg.ok) toast(w('removed', { name: msg.name }))
        drawPanel()
        break
    }
  }

  globalThis.__ccHahaSkin = { receive }

  /* ── Start ─────────────────────────────────────────────────────── */

  if (INITIAL && INITIAL.id) { state.id = INITIAL.id; state.css = INITIAL.css || ''; state.picture = INITIAL.picture || null; state.hero = INITIAL.hero || null }

  function isPet() {
    return html()?.dataset.windowKind === 'pet' || /[#?&/]pet\b/.test(location.href)
  }

  function start() {
    if (isPet()) { state.off = true; render(); return }
    render()
    if (state.picture) pictureUrl(state.picture.sha256).then(render)
    new MutationObserver(() => {
      if (isPet()) { state.off = true; host?.remove(); ui = null; render(); return }
      render()
      if (ui) {
        const label = ui.btn.querySelector('span')
        if (label && label.textContent !== w('button')) label.textContent = w('button')
      }
    }).observe(html(), { attributes: true, attributeFilter: ['data-theme', 'data-window-kind', 'lang'] })
    const boot = () => {
      if (state.off) return
      ensureUi()
      send({ t: 'hello', lang: lang() })
      let queued = false
      const reflow = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; placeButton() }) }
      window.addEventListener('resize', reflow)
      new MutationObserver(reflow).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'class', 'style'] })
      // On window, in the capture phase, so cc-haha's own handlers cannot swallow the key first.
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && state.panelOpen) { togglePanel(false); e.stopPropagation() }
      }, true)
      window.addEventListener('pointerdown', e => {
        if (state.panelOpen && host && !e.composedPath().includes(host)) togglePanel(false)
      }, true)
    }
    if (document.body) boot()
    else document.addEventListener('DOMContentLoaded', boot, { once: true })
  }

  if (html()) start()
  else {
    const mo = new MutationObserver(() => { if (html()) { mo.disconnect(); start() } })
    mo.observe(document, { childList: true })
  }
})()
