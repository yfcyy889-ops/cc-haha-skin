/**
 * Shared in-page custom colour picker for the Theme Studio.
 * Replaces native `<input type="color">` everywhere in the studio:
 *   - 2D saturation/brightness square + hue strip (pointer & keyboard)
 *   - HEX input (#RRGGBB)
 *   - EyeDropper when available, otherwise "Pick from background" via sampleWall
 *   - 4 swatch rows: image clusters, current 10 role primaries, accent harmonies, recent 12 (localStorage)
 *   - Dragging previews via `onPreview` (render only); releasing commits once via `onCommit`.
 */
import * as E from '../../engine/index.js'
import { t } from '../../shared/i18n.js'

const RECENT_KEY = 'cc-haha-skin.recent-colors'
const MAX_RECENT = 12

function rgbToHsv([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  const v = max
  const s = max === 0 ? 0 : d / max
  let h = 0
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
    else if (max === g) h = ((b - r) / d + 2) * 60
    else h = ((r - g) / d + 4) * 60
  }
  return [h, s, v]
}

function hsvToRgb(h, s, v) {
  h = ((h % 360) + 360) % 360
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let r = 0, g = 0, b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return [r + m, g + m, b + m]
}

export function readRecentColors() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    return raw.filter(x => typeof x === 'string' && /^#[0-9A-F]{6}$/i.test(x)).map(x => x.toUpperCase()).slice(0, MAX_RECENT)
  } catch { return [] }
}

export function pushRecentColor(hexColor) {
  const rgb = E.parseHex(hexColor)
  if (!rgb) return
  const norm = E.hex(rgb)
  try {
    const list = [norm, ...readRecentColors().filter(c => c !== norm)].slice(0, MAX_RECENT)
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch { /* storage blocked */ }
}

export function createColorPicker({ getContext, pickFromWall }) {
  const pop = document.createElement('div')
  pop.className = 'cp-pop'
  pop.id = 'colorPickerPopover'
  pop.setAttribute('role', 'dialog')
  pop.setAttribute('aria-label', t('取色器'))
  pop.hidden = true
  pop.innerHTML = `
    <div class="cp-head">
      <span class="cp-title" id="cpTitle"></span>
      <button type="button" class="cp-close" id="cpClose" aria-label="${t('关闭取色器')}">✕</button>
    </div>
    <div class="cp-sv" id="cpSv" tabindex="0" role="slider" aria-label="${t('明暗与饱和度')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
      <div class="cp-sv-white"></div>
      <div class="cp-sv-black"></div>
      <span class="cp-sv-dot" id="cpSvDot" aria-hidden="true"></span>
    </div>
    <div class="cp-hue" id="cpHue" tabindex="0" role="slider" aria-label="${t('色相')}" aria-valuemin="0" aria-valuemax="360" aria-valuenow="0">
      <span class="cp-hue-thumb" id="cpHueThumb" aria-hidden="true"></span>
    </div>
    <div class="cp-row">
      <span class="cp-preview" id="cpPreview" aria-hidden="true"></span>
      <input type="text" class="cp-hex" id="cpHex" maxlength="7" spellcheck="false" autocomplete="off" aria-label="${t('十六进制颜色')}">
      <button type="button" class="cp-eye" id="cpEye" aria-label="${t('吸管取色')}"></button>
    </div>
    <div class="cp-rows" id="cpRows"></div>
  `
  document.body.appendChild(pop)

  const titleEl = pop.querySelector('#cpTitle')
  const closeBtn = pop.querySelector('#cpClose')
  const svEl = pop.querySelector('#cpSv')
  const svDot = pop.querySelector('#cpSvDot')
  const hueEl = pop.querySelector('#cpHue')
  const hueThumb = pop.querySelector('#cpHueThumb')
  const previewEl = pop.querySelector('#cpPreview')
  const hexInput = pop.querySelector('#cpHex')
  const eyeBtn = pop.querySelector('#cpEye')
  const rowsEl = pop.querySelector('#cpRows')

  let state = {
    open: false,
    h: 0, s: 0.5, v: 0.5,
    currentHex: '#808080',
    anchor: null,
    onPreview: null,
    onCommit: null,
    wallSampling: false,
    keyDirty: false,
  }

  function currentHexFromHsv() {
    return E.hex(hsvToRgb(state.h, state.s, state.v))
  }

  function syncUi({ updateInput = true } = {}) {
    const pure = E.hex(hsvToRgb(state.h, 1, 1))
    svEl.style.backgroundColor = pure
    svDot.style.left = `${(state.s * 100).toFixed(2)}%`
    svDot.style.top = `${((1 - state.v) * 100).toFixed(2)}%`
    svEl.setAttribute('aria-valuenow', String(Math.round(state.v * 100)))
    svEl.setAttribute('aria-valuetext', `${Math.round(state.s * 100)}%, ${Math.round(state.v * 100)}%`)
    hueThumb.style.left = `${((state.h / 360) * 100).toFixed(2)}%`
    hueEl.setAttribute('aria-valuenow', String(Math.round(state.h)))
    previewEl.style.background = state.currentHex
    if (updateInput && document.activeElement !== hexInput) hexInput.value = state.currentHex
  }

  function setFromHex(hexStr, { updateInput = true } = {}) {
    const rgb = E.parseHex(hexStr)
    if (!rgb) return false
    const norm = E.hex(rgb)
    const [h, s, v] = rgbToHsv(rgb)
    if (s > 1e-4 && v > 1e-4) state.h = h
    state.s = s
    state.v = v
    state.currentHex = norm
    syncUi({ updateInput })
    return true
  }

  function emitPreview(hexStr) {
    state.currentHex = hexStr
    syncUi({ updateInput: document.activeElement !== hexInput })
    state.onPreview?.(hexStr)
  }

  function emitCommit(hexStr) {
    state.currentHex = hexStr
    pushRecentColor(hexStr)
    syncUi({ updateInput: true })
    renderSwatchRows()
    state.onCommit?.(hexStr)
  }

  function renderSwatchRows() {
    const ctx = getContext()
    const rows = []
    if (ctx.imageColors?.length) {
      rows.push({ label: t('图片色'), colors: ctx.imageColors })
    }
    if (ctx.roleColors?.length) {
      rows.push({ label: t('主题角色'), colors: ctx.roleColors })
    }
    if (ctx.accentHex) {
      const h = E.colorHarmonies(ctx.accentHex)
      rows.push({
        label: t('搭配色'),
        colors: [
          { hex: h.complementary, tip: t('互补色') },
          { hex: h.analogous[0], tip: t('邻近色 −30°') },
          { hex: h.analogous[1], tip: t('邻近色 +30°') },
          { hex: h.triadic[0], tip: t('三角配色 −120°') },
          { hex: h.triadic[1], tip: t('三角配色 +120°') },
        ],
      })
    }
    const recent = readRecentColors()
    if (recent.length) {
      rows.push({ label: t('最近使用'), colors: recent.map(c => ({ hex: c, tip: c })) })
    }
    rowsEl.innerHTML = ''
    for (const row of rows) {
      const wrap = document.createElement('div')
      wrap.className = 'cp-srow'
      const lab = document.createElement('span')
      lab.className = 'cp-srow-lab'
      lab.textContent = row.label
      const grid = document.createElement('div')
      grid.className = 'cp-srow-sw'
      for (const item of row.colors) {
        const c = typeof item === 'string' ? item : item.hex
        const tip = typeof item === 'string' ? c : (item.tip ? `${item.tip} ${c}` : c)
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'cp-sw'
        b.style.background = c
        b.title = tip
        b.setAttribute('aria-label', tip)
        b.onclick = () => {
          setFromHex(c)
          emitCommit(c)
        }
        grid.append(b)
      }
      wrap.append(lab, grid)
      rowsEl.append(wrap)
    }
  }

  function positionPopover(anchor) {
    const pad = 8
    const vw = window.innerWidth, vh = window.innerHeight
    const w = Math.min(304, vw - pad * 2)
    pop.style.width = `${w}px`
    pop.style.left = `${pad}px`
    pop.style.top = `${pad}px`
    const ph = pop.offsetHeight || 360
    const r = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: vw / 2 - w / 2, top: 80, right: vw / 2 + w / 2, bottom: 110 }
    let left = r.left
    if (left + w > vw - pad) left = vw - w - pad
    if (left < pad) left = pad
    let top = r.bottom + 8
    if (top + ph > vh - pad) top = r.top - ph - 8
    if (top < pad) top = Math.max(pad, vh - ph - pad)
    pop.style.left = `${Math.round(left)}px`
    pop.style.top = `${Math.round(top)}px`
  }

  function updateEyeDropperButton() {
    const hasNative = typeof window !== 'undefined' && typeof window.EyeDropper === 'function'
    const ctx = getContext()
    if (hasNative) {
      eyeBtn.hidden = false
      eyeBtn.textContent = t('吸管')
      eyeBtn.title = t('从屏幕吸取颜色')
      eyeBtn.setAttribute('aria-label', t('从屏幕吸取颜色'))
    } else if (ctx.hasWall) {
      eyeBtn.hidden = false
      eyeBtn.textContent = t('从背景图取色')
      eyeBtn.title = t('点击预览里的背景图取色')
      eyeBtn.setAttribute('aria-label', t('从背景图取色'))
    } else {
      eyeBtn.hidden = true
    }
  }

  function close({ restoreFocus = true } = {}) {
    if (!state.open) return
    state.open = false
    state.wallSampling = false
    pop.hidden = true
    const anchor = state.anchor
    state.anchor = null
    if (restoreFocus && anchor && anchor.isConnected && typeof anchor.focus === 'function') {
      anchor.focus({ preventScroll: true })
    }
  }

  function open({ anchor, title, hex: initialHex, onPreview, onCommit }) {
    state.anchor = anchor || null
    state.onPreview = onPreview
    state.onCommit = onCommit
    state.open = true
    state.wallSampling = false
    titleEl.textContent = title || t('选择颜色')
    setFromHex(initialHex || '#808080', { updateInput: true })
    updateEyeDropperButton()
    renderSwatchRows()
    pop.hidden = false
    positionPopover(anchor)
    hexInput.focus({ preventScroll: true })
    hexInput.select()
  }

  // 2D SV square pointer drag
  let svDragging = false
  function svAt(e) {
    const r = svEl.getBoundingClientRect()
    if (!r.width || !r.height) return
    state.s = E.clamp((e.clientX - r.left) / r.width, 0, 1)
    state.v = E.clamp(1 - (e.clientY - r.top) / r.height, 0, 1)
    emitPreview(currentHexFromHsv())
  }
  svEl.addEventListener('pointerdown', e => {
    svDragging = true
    svEl.focus()
    svEl.setPointerCapture?.(e.pointerId)
    svAt(e)
  })
  svEl.addEventListener('pointermove', e => { if (svDragging) svAt(e) })
  const endSv = () => { if (!svDragging) return; svDragging = false; emitCommit(currentHexFromHsv()) }
  svEl.addEventListener('pointerup', endSv)
  svEl.addEventListener('pointercancel', endSv)

  // 2D SV square keyboard arrows
  svEl.addEventListener('keydown', e => {
    const step = e.shiftKey ? 0.1 : 0.03
    let moved = false
    if (e.key === 'ArrowLeft') { state.s = E.clamp(state.s - step, 0, 1); moved = true }
    else if (e.key === 'ArrowRight') { state.s = E.clamp(state.s + step, 0, 1); moved = true }
    else if (e.key === 'ArrowUp') { state.v = E.clamp(state.v + step, 0, 1); moved = true }
    else if (e.key === 'ArrowDown') { state.v = E.clamp(state.v - step, 0, 1); moved = true }
    if (moved) {
      e.preventDefault()
      state.keyDirty = true
      emitPreview(currentHexFromHsv())
    }
  })
  svEl.addEventListener('keyup', e => {
    if (state.keyDirty && /^Arrow/.test(e.key)) { state.keyDirty = false; emitCommit(currentHexFromHsv()) }
  })
  svEl.addEventListener('blur', () => {
    if (state.keyDirty) { state.keyDirty = false; emitCommit(currentHexFromHsv()) }
  })

  // Hue strip pointer drag
  let hueDragging = false
  function hueAt(e) {
    const r = hueEl.getBoundingClientRect()
    if (!r.width) return
    state.h = E.clamp((e.clientX - r.left) / r.width, 0, 1) * 360
    emitPreview(currentHexFromHsv())
  }
  hueEl.addEventListener('pointerdown', e => {
    hueDragging = true
    hueEl.focus()
    hueEl.setPointerCapture?.(e.pointerId)
    hueAt(e)
  })
  hueEl.addEventListener('pointermove', e => { if (hueDragging) hueAt(e) })
  const endHue = () => { if (!hueDragging) return; hueDragging = false; emitCommit(currentHexFromHsv()) }
  hueEl.addEventListener('pointerup', endHue)
  hueEl.addEventListener('pointercancel', endHue)

  // Hue strip keyboard arrows
  hueEl.addEventListener('keydown', e => {
    const step = e.shiftKey ? 15 : 3
    let moved = false
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { state.h = (state.h - step + 360) % 360; moved = true }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { state.h = (state.h + step) % 360; moved = true }
    if (moved) {
      e.preventDefault()
      state.keyDirty = true
      emitPreview(currentHexFromHsv())
    }
  })
  hueEl.addEventListener('keyup', e => {
    if (state.keyDirty && /^Arrow/.test(e.key)) { state.keyDirty = false; emitCommit(currentHexFromHsv()) }
  })
  hueEl.addEventListener('blur', () => {
    if (state.keyDirty) { state.keyDirty = false; emitCommit(currentHexFromHsv()) }
  })

  // HEX text input
  hexInput.addEventListener('input', () => {
    const rgb = E.parseHex(hexInput.value)
    if (rgb) {
      const norm = E.hex(rgb)
      setFromHex(norm, { updateInput: false })
      state.onPreview?.(norm)
    }
  })
  const commitHexInput = () => {
    const rgb = E.parseHex(hexInput.value)
    if (!rgb) { hexInput.value = state.currentHex; return }
    const norm = E.hex(rgb)
    setFromHex(norm, { updateInput: true })
    emitCommit(norm)
  }
  hexInput.addEventListener('change', commitHexInput)
  hexInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commitHexInput() }
  })

  // EyeDropper or pick-from-background
  eyeBtn.onclick = async () => {
    if (typeof window !== 'undefined' && typeof window.EyeDropper === 'function') {
      try {
        const res = await new window.EyeDropper().open()
        if (res?.sRGBHex && setFromHex(res.sRGBHex)) emitCommit(state.currentHex)
      } catch { /* user cancelled EyeDropper */ }
      return
    }
    if (!pickFromWall) return
    state.wallSampling = true
    pop.hidden = true
    const picked = await pickFromWall()
    state.wallSampling = false
    if (!state.open) return
    pop.hidden = false
    positionPopover(state.anchor)
    if (picked && setFromHex(picked)) emitCommit(state.currentHex)
  }

  closeBtn.onclick = () => close({ restoreFocus: true })

  // Keyboard Escape and outside click
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && state.open && !state.wallSampling) {
      e.preventDefault()
      e.stopPropagation()
      close({ restoreFocus: true })
    }
  }, true)
  document.addEventListener('pointerdown', e => {
    if (!state.open || state.wallSampling) return
    if (pop.contains(e.target)) return
    if (state.anchor && state.anchor.contains(e.target)) return
    close({ restoreFocus: false })
  })
  window.addEventListener('resize', () => {
    if (state.open && !state.wallSampling) positionPopover(state.anchor)
  })

  return {
    open,
    close,
    isOpen: () => state.open,
    isWallSampling: () => state.wallSampling,
    refresh: () => { if (state.open) renderSwatchRows() },
  }
}
