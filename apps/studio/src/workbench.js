// Only viewport layout: no draft, theme or persistent storage is modified.
// The tools sit beside the canvas on wide screens (the separator then changes their width)
// and beneath it on narrower ones (it changes their height); on small screens the page scrolls.
export function installDockResize(work, panel, handle, labels = {}) {
  const compact = matchMedia('(max-width: 820px)')
  const side = matchMedia('(min-width: 1180px)')
  const wanted = { side: null, dock: null }
  let drag = null
  const mode = () => (side.matches ? 'side' : 'dock')
  const limits = () => {
    const s = getComputedStyle(work)
    if (side.matches) {
      // Keep the canvas at least 460 px wide.
      const railW = document.documentElement.lang === 'en' ? 114 : 104
      const available = work.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - railW - 2 * parseFloat(s.columnGap || 0) - 460
      return { min: 340, max: Math.max(340, Math.min(600, Math.floor(available))) }
    }
    const available = work.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) - parseFloat(s.rowGap) - 220
    return { min: 180, max: Math.max(180, Math.min(480, Math.floor(available))) }
  }
  const preferred = () => (side.matches ? Math.max(396, Math.min(476, Math.round(innerWidth * 0.31))) : Math.max(228, Math.min(300, Math.round(innerHeight * .28))))
  const measure = () => { const r = panel.getBoundingClientRect(); return Math.round(side.matches ? r.width : r.height) }
  const prop = () => (side.matches ? '--side-size' : '--dock-size')
  const sync = () => {
    if (compact.matches || !panel.getClientRects().length) return
    const { min, max } = limits()
    const size = Math.max(min, Math.min(max, wanted[mode()] ?? preferred()))
    if (work.style.getPropertyValue(prop()) !== `${size}px`) work.style.setProperty(prop(), `${size}px`)
    const current = measure()
    handle.setAttribute('aria-orientation', side.matches ? 'vertical' : 'horizontal')
    const label = side.matches ? labels.side : labels.dock
    if (label) { handle.setAttribute('aria-label', label.name); handle.title = label.hint }
    handle.setAttribute('aria-valuemin', String(min)); handle.setAttribute('aria-valuemax', String(max))
    handle.setAttribute('aria-valuenow', String(current)); handle.setAttribute('aria-valuetext', `${current} px`)
  }
  const resize = size => { wanted[mode()] = Math.round(size); sync() }
  const reset = () => { wanted[mode()] = null; work.style.removeProperty(prop()); sync() }
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || compact.matches) return
    e.preventDefault(); handle.focus(); handle.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, size: measure() }
  })
  handle.addEventListener('pointermove', e => {
    if (!drag) return
    // The separator is on the tools' leading edge: dragging it away from them makes them bigger.
    resize(drag.size + (side.matches ? drag.x - e.clientX : drag.y - e.clientY))
  })
  const stop = () => { drag = null }
  handle.addEventListener('pointerup', stop); handle.addEventListener('pointercancel', stop); handle.addEventListener('lostpointercapture', stop)
  handle.addEventListener('dblclick', reset)
  handle.addEventListener('keydown', e => {
    const grow = side.matches ? 'ArrowLeft' : 'ArrowUp', shrink = side.matches ? 'ArrowRight' : 'ArrowDown'
    if (compact.matches || ![grow, shrink, 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    if (e.key === 'Home') reset()
    else resize(e.key === 'End' ? limits().max : measure() + (e.key === grow ? 32 : -32))
  })
  new ResizeObserver(sync).observe(work)
  new ResizeObserver(sync).observe(panel)
  compact.addEventListener('change', sync)
  side.addEventListener('change', sync)
  addEventListener('resize', sync)
  sync()
}
