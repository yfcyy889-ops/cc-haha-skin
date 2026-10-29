// Only viewport layout: no draft, theme or persistent storage is modified.
export function installDockResize(work, panel, handle) {
  const compact = matchMedia('(max-width: 820px)')
  let wanted = null, drag = null
  const limits = () => {
    const s = getComputedStyle(work)
    const available = work.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) - parseFloat(s.rowGap) - 300
    return { min: 180, max: Math.max(180, Math.min(480, Math.floor(available))) }
  }
  const sync = () => {
    if (compact.matches || !panel.getClientRects().length) return
    const { min, max } = limits()
    const size = Math.max(min, Math.min(max, wanted ?? Math.max(228, Math.min(300, innerHeight * .28))))
    if (work.style.getPropertyValue('--dock-size') !== `${size}px`) work.style.setProperty('--dock-size', `${size}px`)
    const current = Math.round(panel.getBoundingClientRect().height)
    handle.setAttribute('aria-valuemin', String(min)); handle.setAttribute('aria-valuemax', String(max))
    handle.setAttribute('aria-valuenow', String(current)); handle.setAttribute('aria-valuetext', `${current} px`)
  }
  const resize = height => { wanted = Math.round(height); sync() }
  const reset = () => { wanted = null; work.style.removeProperty('--dock-size'); sync() }
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || compact.matches) return
    e.preventDefault(); handle.focus(); handle.setPointerCapture(e.pointerId)
    drag = { y: e.clientY, height: panel.getBoundingClientRect().height }
  })
  handle.addEventListener('pointermove', e => { if (drag) resize(drag.height + drag.y - e.clientY) })
  const stop = () => { drag = null }
  handle.addEventListener('pointerup', stop); handle.addEventListener('pointercancel', stop); handle.addEventListener('lostpointercapture', stop)
  handle.addEventListener('dblclick', reset)
  handle.addEventListener('keydown', e => {
    if (compact.matches || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    if (e.key === 'Home') reset()
    else resize(e.key === 'End' ? limits().max : panel.getBoundingClientRect().height + (e.key === 'ArrowUp' ? 32 : -32))
  })
  new ResizeObserver(sync).observe(work)
  new ResizeObserver(sync).observe(panel)
  compact.addEventListener('change', sync)
  sync()
}
