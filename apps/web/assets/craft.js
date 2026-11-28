// The home page's Craft room: the engine's own effects running over a painting,
// its ornament families on a small cc-haha, and the studio's pattern backgrounds
// drawn in the official themes' colours — each with silky cross-fade background
// transitions when switching choices.
import { LANG, t, themeName } from './site.js'
import { c } from './community-i18n.js'
import { FX_GLYPHS } from '../shared/fx-glyphs.js'

const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
const FRAME_WORDS = { filigree: '卷草', baroque: '巴洛克', lace: '蕾丝', botanical: '植物', nouveau: '新艺术', wave: '青海波', celestial: '星图', deco: '几何', circuit: '电路', print: '印刷', fret: '回纹', cloud: '祥云', icecrack: '冰裂', vine: '藤蔓', pixel: '像素边', origami: '纸窗折鹤', custom: '自定义边框' }

/** Curated atmospheric backdrop per ambient effect (21 effects → matching official paintings). */
const FX_BACKGROUNDS = {
  snow: 'official-aurora',
  petals: 'official-sakura',
  leaves: 'official-sunset',
  rain: 'official-harbor',
  feathers: 'official-dawn',
  stars: 'official-astral',
  meteors: 'official-stardust',
  aurora: 'official-aurora',
  sunbeams: 'official-dawn',
  bokeh: 'official-sunset',
  sparkles: 'official-astral',
  fireflies: 'official-moss',
  embers: 'official-harbor',
  mist: 'official-moss',
  clouds: 'official-dawn',
  ripples: 'official-harbor',
  lanterns: 'official-harbor',
  bubbles: 'official-aurora',
  dandelion: 'official-sakura',
  butterflies: 'official-sakura',
  cranes: 'official-ink',
}

/** Curated mood (backdrop painting + accent glow) per ornament family. */
const ORN_MOODS = {
  filigree: { theme: 'official-astral', ac: '#CDA862', soft: 'rgba(205,168,98,.18)', bd: 'rgba(205,168,98,.52)' },
  baroque: { theme: 'official-harbor', ac: '#E3B970', soft: 'rgba(227,185,112,.18)', bd: 'rgba(227,185,112,.52)' },
  lace: { theme: 'official-sakura', ac: '#E8A8BF', soft: 'rgba(232,168,191,.18)', bd: 'rgba(232,168,191,.50)' },
  botanical: { theme: 'official-moss', ac: '#8FD0A6', soft: 'rgba(143,208,166,.18)', bd: 'rgba(143,208,166,.48)' },
  nouveau: { theme: 'official-sunset', ac: '#E5B084', soft: 'rgba(229,176,132,.18)', bd: 'rgba(229,176,132,.50)' },
  wave: { theme: 'official-aurora', ac: '#7CCCE0', soft: 'rgba(124,204,224,.18)', bd: 'rgba(124,204,224,.50)' },
  celestial: { theme: 'official-stardust', ac: '#D8B46C', soft: 'rgba(216,180,108,.18)', bd: 'rgba(216,180,108,.55)' },
  deco: { theme: 'official-astral', ac: '#D4B67A', soft: 'rgba(212,182,122,.18)', bd: 'rgba(212,182,122,.50)' },
  circuit: { theme: 'official-aurora', ac: '#5BE3EA', soft: 'rgba(91,227,234,.18)', bd: 'rgba(91,227,234,.55)' },
  print: { theme: 'official-ink', ac: '#D9A773', soft: 'rgba(217,167,115,.18)', bd: 'rgba(217,167,115,.48)' },
  fret: { theme: 'official-harbor', ac: '#DF9D6B', soft: 'rgba(223,157,107,.18)', bd: 'rgba(223,157,107,.50)' },
  cloud: { theme: 'official-dawn', ac: '#E6BE86', soft: 'rgba(230,190,134,.18)', bd: 'rgba(230,190,134,.50)' },
  icecrack: { theme: 'official-aurora', ac: '#A7D8F5', soft: 'rgba(167,216,245,.18)', bd: 'rgba(167,216,245,.52)' },
  vine: { theme: 'official-moss', ac: '#9FD396', soft: 'rgba(159,211,150,.18)', bd: 'rgba(159,211,150,.50)' },
  pixel: { theme: 'official-stardust', ac: '#F09BC2', soft: 'rgba(240,155,194,.18)', bd: 'rgba(240,155,194,.52)' },
  origami: { theme: 'official-vermilion', ac: '#C85A46', soft: 'rgba(200,90,70,.16)', bd: 'rgba(200,90,70,.50)' },
}

/** Which official theme lends its colours to each pattern. */
const PATTERN_THEMES = {
  glow: 'official-sunset', damask: 'official-astral', seigaiha: 'official-aurora', lattice: 'official-ink',
  fans: 'official-harbor', floral: 'official-sakura', clouds: 'official-dawn', starchart: 'official-stardust',
  mesh: 'official-aurora', contour: 'official-moss', washi: 'official-press', terrazzo: 'official-slate',
}
const pad = n => String(n).padStart(2, '0')

/** Smooth cross-fade for an <img> inside a stage without flashing empty background. */
function makeImageCrossfader(stage, baseImg, className) {
  let currentSrc = baseImg.getAttribute('src') || ''
  let cancel = () => {}
  return nextSrc => {
    if (!nextSrc || nextSrc === currentSrc) return
    currentSrc = nextSrc
    cancel()
    if (reduce.matches) {
      baseImg.src = nextSrc
      return
    }
    const incoming = document.createElement('img')
    incoming.className = `${className} is-entering`
    incoming.alt = ''
    incoming.decoding = 'async'
    let aborted = false
    cancel = () => { aborted = true; incoming.remove() }
    incoming.onload = () => {
      if (aborted) return
      baseImg.after(incoming)
      void incoming.offsetWidth
      incoming.classList.add('is-shown')
      const finish = () => {
        if (aborted) return
        baseImg.src = nextSrc
        incoming.remove()
      }
      const anim = incoming.getAnimations().find(a => a.transitionProperty === 'opacity')
      if (anim) anim.finished.then(finish, finish)
      else setTimeout(finish, 780)
    }
    incoming.src = nextSrc
  }
}

export async function initCraft(root, catalog) {
  if (!root) return
  const [ambient, decor, presentation, ornaments, patterns] = await Promise.all([
    import('../engine/ambient.js'), import('../engine/decor.js'), import('../engine/presentation.js'),
    import('../engine/ornaments.js'), import('../studio/src/patterns.js'),
  ])
  effects(root, ambient.startAmbient, decor, catalog)
  frames(root, presentation, ornaments, catalog)
  backgrounds(root, patterns, catalog)
}

/** Run something every few seconds while it is on screen, until someone picks for themselves. */
function cycle(el, step, every) {
  let auto = !reduce.matches, visible = false, timer = 0
  const tick = () => {
    clearTimeout(timer)
    if (auto && visible && !document.hidden) timer = setTimeout(() => { step(); tick() }, every)
  }
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; tick() })
  io.observe(el)
  document.addEventListener('visibilitychange', tick)
  return { stop() { auto = false; clearTimeout(timer) }, onVisible(fn) { new IntersectionObserver(([e]) => fn(e.isIntersecting), { rootMargin: '80px' }).observe(el) } }
}

function picUrlOf(byId, id) {
  const entry = byId.get(id)
  return entry?.picture?.url || ''
}

function effects(root, startAmbient, { PARTICLE_KINDS, PARTICLE_DEFAULTS }, catalog) {
  const stage = root.querySelector('#fxStage')
  const canvas = root.querySelector('#fxCanvas'), chips = root.querySelector('#fxChips')
  if (!stage || !canvas || !chips) return
  const byId = new Map((catalog?.themes || []).map(e => [e.id, e]))
  const baseImg = stage.querySelector('img')
  const swapWall = baseImg ? makeImageCrossfader(stage, baseImg, 'fx-wall-layer') : () => {}
  const kinds = [...PARTICLE_KINDS]
  const fxCount = root.querySelector('#fxCount')
  if (fxCount) fxCount.textContent = String(kinds.length)
  const spec = kind => {
    const d = PARTICLE_DEFAULTS[kind]
    return { particles: { kind, density: Math.min(1, d.density + 0.15), speed: d.speed, size: d.size, opacity: Math.min(1, d.opacity + 0.1), color: null }, parallax: 0 }
  }
  chips.innerHTML = kinds.map(k => `<button type="button" class="craft-chip" data-kind="${k}" aria-pressed="false"><span class="glyph" style="color:${PARTICLE_DEFAULTS[k].color}"><svg viewBox="0 0 24 24" aria-hidden="true">${FX_GLYPHS[k] || ''}</svg></span>${t(PARTICLE_DEFAULTS[k].label)}</button>`).join('')
  let i = Math.max(0, kinds.indexOf('aurora'))
  const fx = startAmbient(canvas, spec(kinds[i]), { maxFps: 60 })
  const show = n => {
    i = (n + kinds.length) % kinds.length
    const kind = kinds[i]
    fx.update(spec(kind))
    const wallSrc = picUrlOf(byId, FX_BACKGROUNDS[kind] || 'official-harbor')
    if (wallSrc) swapWall(wallSrc)
    root.querySelector('#fxNow').textContent = t(PARTICLE_DEFAULTS[kind].label)
    root.querySelector('#fxIndex').textContent = `${pad(i + 1)} / ${pad(kinds.length)}`
    chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)))
  }
  const auto = cycle(canvas, () => show(i + 1), 9000)
  auto.onVisible(on => fx.setActive(on && !document.hidden))
  chips.addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (b) { auto.stop(); show(kinds.indexOf(b.dataset.kind)) } })
  new ResizeObserver(() => fx.resize()).observe(canvas)
  show(i)
}

function frames(root, { buildPresentationCss, parsePresentation }, { FRAMES, ornamentKit }, catalog) {
  const stage = root.querySelector('#ornStage'), chips = root.querySelector('#ornChips')
  if (!stage || !chips) return
  const byId = new Map((catalog?.themes || []).map(e => [e.id, e]))
  // Add a smooth cross-fading atmospheric backdrop behind the ornament mock window.
  let bgImg = stage.querySelector('.orn-bg-img')
  if (!bgImg) {
    bgImg = document.createElement('img')
    bgImg.className = 'orn-bg-img'
    bgImg.alt = ''
    bgImg.decoding = 'async'
    bgImg.src = picUrlOf(byId, 'official-astral') || 'media/official-astral/background.webp'
    stage.prepend(bgImg)
  }
  const swapOrnBg = makeImageCrossfader(stage, bgImg, 'orn-bg-img')

  const list = FRAMES.filter(f => f !== 'none')
  const ornCount = root.querySelector('#ornCount')
  if (ornCount) ornCount.textContent = String(list.length)
  const style = document.createElement('style')
  style.dataset.craft = 'ornaments'
  document.head.appendChild(style)
  const parts = {
    sidebar: '.orn-side', header: '.orn-head', composer: '.orn-comp', message: '.orn-none', code: '.orn-none', starter: '.orn-none',
    project: '.orn-proj', nav: '.orn-nav', banner: '.orn-head', greeting: '.orn-greet',
  }
  chips.innerHTML = list.map(f => {
    const art = ornamentKit(f)?.header.image || 'none'
    return `<button type="button" class="craft-chip" data-frame="${f}" aria-pressed="false"><span class="orn-glyph" style="--art:${art.replace(/"/g, '&quot;')}" aria-hidden="true"></span>${t(FRAME_WORDS[f] || f)}</button>`
  }).join('')
  let i = 0
  const show = n => {
    i = (n + list.length) % list.length
    const frameId = list[i]
    const mood = ORN_MOODS[frameId] || ORN_MOODS.filigree
    stage.style.setProperty('--cc-ac', mood.ac)
    stage.style.setProperty('--cc-ac-ink', mood.ac)
    stage.style.setProperty('--cc-ac-soft', mood.soft)
    stage.style.setProperty('--cc-ac-border', mood.bd)
    const bgSrc = picUrlOf(byId, mood.theme)
    if (bgSrc) swapOrnBg(bgSrc)
    style.textContent = buildPresentationCss(parsePresentation({ frame: frameId, ornamentStrength: 1 }), parts, '#ornStage[data-skin]')
    root.querySelector('#ornNow').textContent = t(FRAME_WORDS[frameId] || frameId)
    root.querySelector('#ornIndex').textContent = `${pad(i + 1)} / ${pad(list.length)}`
    chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.frame === frameId)))
  }
  const auto = cycle(stage, () => show(i + 1), 4200)
  chips.addEventListener('click', e => { const b = e.target.closest('[data-frame]'); if (b) { auto.stop(); show(list.indexOf(b.dataset.frame)) } })
  show(0)
}

function backgrounds(root, { PATTERNS, paintPattern, patternColors }, catalog) {
  const patsSection = root.querySelector('.craft-pats')
  const grid = root.querySelector('#patGrid')
  if (!grid || !patsSection) return
  const patCount = root.querySelector('#patCount')
  if (patCount) patCount.textContent = String(PATTERNS.length)
  const patTitle = p => (p.zh ? (LANG === 'en' ? p.en : p.zh) : t(p.label))
  const byId = new Map((catalog?.themes || []).map(e => [e.id, e]))
  const tryBtn = patsSection.querySelector('.craft-pats-head a.btn')

  // Full-section ambient pattern wall with silky cross-fade when clicking any of the 12 tiles.
  let wallHost = patsSection.querySelector('.pat-wall-host')
  if (!wallHost) {
    wallHost = document.createElement('div')
    wallHost.className = 'pat-wall-host'
    wallHost.setAttribute('aria-hidden', 'true')
    patsSection.prepend(wallHost)
  }

  let activePatId = null
  const activatePattern = (p, k) => {
    const themeId = PATTERN_THEMES[p.id] || 'official-astral'
    const entry = byId.get(themeId)
    const T = entry?.tokens?.[entry.defaultVariant]
    if (!T) return
    activePatId = p.id
    grid.querySelectorAll('.pat-tile').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pat === p.id)))
    if (tryBtn) {
      const qp = new URLSearchParams({ pattern: p.id, theme: themeId })
      if (LANG === 'en') qp.set('lang', 'en')
      tryBtn.href = `studio/?${qp}`
      tryBtn.textContent = c('用「{name}」进工坊 ↗', 'Open “{name}” in studio ↗', { name: patTitle(p) })
    }
    // Render high-res pattern onto a fresh canvas and smoothly cross-fade over the previous ambient wall.
    const cv = document.createElement('canvas')
    cv.width = 960
    cv.height = 600
    cv.className = 'pat-wall-layer'
    paintPattern(p.id, cv, patternColors(T), 11 + k, 1.45)
    wallHost.appendChild(cv)
    if (reduce.matches) {
      while (wallHost.children.length > 1) wallHost.firstElementChild.remove()
      cv.classList.add('is-shown')
    } else {
      void cv.offsetWidth
      cv.classList.add('is-shown')
      setTimeout(() => {
        while (wallHost.children.length > 1 && wallHost.firstElementChild !== cv) wallHost.firstElementChild.remove()
      }, 820)
    }
    patsSection.classList.add('has-pat-wall')
  }

  grid.innerHTML = PATTERNS.map(p => `<button type="button" class="pat-tile" data-pat="${p.id}" aria-pressed="false"><canvas width="560" height="350" aria-hidden="true"></canvas><span class="pat-cap"><b>${patTitle(p)}</b><small></small></span></button>`).join('')
  grid.addEventListener('click', e => {
    const btn = e.target.closest('button.pat-tile')
    if (!btn) return
    const idx = PATTERNS.findIndex(p => p.id === btn.dataset.pat)
    if (idx >= 0) activatePattern(PATTERNS[idx], idx)
  })
  // Paint tiles progressively so initial scrolling stays instant; activate first pattern subtly.
  PATTERNS.forEach((p, k) => setTimeout(() => {
    const entry = byId.get(PATTERN_THEMES[p.id])
    const T = entry?.tokens?.[entry.defaultVariant]
    const tile = grid.children[k]
    if (!T || !tile) return
    paintPattern(p.id, tile.querySelector('canvas'), patternColors(T), 11 + k, 1.7)
    tile.querySelector('small').textContent = t('「{name}」的配色', { name: themeName(entry) })
    if (k === 1 && !activePatId) activatePattern(p, k)
  }, 45 * k))
}
