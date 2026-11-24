// The home page's Craft room: the engine's own effects running over a painting,
// its ornament families on a small cc-haha, and the studio's pattern backgrounds
// drawn in the official themes' colours. Loaded only when the room comes near
// the screen; everything here is decoration, so a failure leaves the static text.
import { LANG, t, themeName } from './site.js'
import { FX_GLYPHS } from '../shared/fx-glyphs.js'

const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
const FRAME_WORDS = { filigree: '卷草', baroque: '巴洛克', lace: '蕾丝', botanical: '植物', nouveau: '新艺术', wave: '青海波', celestial: '星图', deco: '几何', circuit: '电路', print: '印刷', fret: '回纹', cloud: '祥云', icecrack: '冰裂', vine: '藤蔓', pixel: '像素边', custom: '自定义边框' }
/** Which official theme lends its colours to each pattern. */
const PATTERN_THEMES = {
  glow: 'official-sunset', damask: 'official-astral', seigaiha: 'official-aurora', lattice: 'official-ink',
  fans: 'official-harbor', floral: 'official-sakura', clouds: 'official-dawn', starchart: 'official-stardust',
  mesh: 'official-aurora', contour: 'official-moss', washi: 'official-press', terrazzo: 'official-slate',
}
const pad = n => String(n).padStart(2, '0')

export async function initCraft(root, catalog) {
  if (!root) return
  const [ambient, decor, presentation, ornaments, patterns] = await Promise.all([
    import('../engine/ambient.js'), import('../engine/decor.js'), import('../engine/presentation.js'),
    import('../engine/ornaments.js'), import('../studio/src/patterns.js'),
  ])
  effects(root, ambient.startAmbient, decor)
  frames(root, presentation, ornaments)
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

function effects(root, startAmbient, { PARTICLE_KINDS, PARTICLE_DEFAULTS }) {
  const canvas = root.querySelector('#fxCanvas'), chips = root.querySelector('#fxChips')
  if (!canvas || !chips) return
  const kinds = [...PARTICLE_KINDS]
  const fxCount = root.querySelector('#fxCount')
  if (fxCount) fxCount.textContent = String(kinds.length)
  // A little livelier than a theme's defaults: this is a showcase, not a work page.
  const spec = kind => {
    const d = PARTICLE_DEFAULTS[kind]
    return { particles: { kind, density: Math.min(1, d.density + 0.15), speed: d.speed, size: d.size, opacity: Math.min(1, d.opacity + 0.1), color: null }, parallax: 0 }
  }
  chips.innerHTML = kinds.map(k => `<button type="button" class="craft-chip" data-kind="${k}" aria-pressed="false"><span class="glyph" style="color:${PARTICLE_DEFAULTS[k].color}"><svg viewBox="0 0 24 24" aria-hidden="true">${FX_GLYPHS[k] || ''}</svg></span>${t(PARTICLE_DEFAULTS[k].label)}</button>`).join('')
  let i = Math.max(0, kinds.indexOf('aurora'))
  // The showcase runs as smoothly as the screen allows; inside cc-haha the same effects keep to 30 frames a second.
  const fx = startAmbient(canvas, spec(kinds[i]), { maxFps: 60 })
  const show = n => {
    i = (n + kinds.length) % kinds.length
    fx.update(spec(kinds[i]))
    root.querySelector('#fxNow').textContent = t(PARTICLE_DEFAULTS[kinds[i]].label)
    root.querySelector('#fxIndex').textContent = `${pad(i + 1)} / ${pad(kinds.length)}`
    chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kinds[i])))
  }
  // Long enough to see a gust pass, a firefly answer its neighbour, a meteor or two.
  const auto = cycle(canvas, () => show(i + 1), 9000)
  auto.onVisible(on => fx.setActive(on && !document.hidden))
  chips.addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (b) { auto.stop(); show(kinds.indexOf(b.dataset.kind)) } })
  new ResizeObserver(() => fx.resize()).observe(canvas)
  show(i)
}

function frames(root, { buildPresentationCss, parsePresentation }, { FRAMES, ornamentKit }) {
  const stage = root.querySelector('#ornStage'), chips = root.querySelector('#ornChips')
  if (!stage || !chips) return
  const list = FRAMES.filter(f => f !== 'none')
  const ornCount = root.querySelector('#ornCount')
  if (ornCount) ornCount.textContent = String(list.length)
  const style = document.createElement('style')
  style.dataset.craft = 'ornaments'
  document.head.appendChild(style)
  // The same stylesheet the manager puts into cc-haha, scoped to the little window.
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
    style.textContent = buildPresentationCss(parsePresentation({ frame: list[i], ornamentStrength: 1 }), parts, '#ornStage[data-skin]')
    root.querySelector('#ornNow').textContent = t(FRAME_WORDS[list[i]] || list[i])
    root.querySelector('#ornIndex').textContent = `${pad(i + 1)} / ${pad(list.length)}`
    chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.frame === list[i])))
  }
  const auto = cycle(stage, () => show(i + 1), 4200)
  chips.addEventListener('click', e => { const b = e.target.closest('[data-frame]'); if (b) { auto.stop(); show(list.indexOf(b.dataset.frame)) } })
  show(0)
}

function backgrounds(root, { PATTERNS, paintPattern, patternColors }, catalog) {
  const grid = root.querySelector('#patGrid')
  if (!grid) return
  const patCount = root.querySelector('#patCount')
  if (patCount) patCount.textContent = String(PATTERNS.length)
  const patTitle = p => (p.zh ? (LANG === 'en' ? p.en : p.zh) : t(p.label))
  const byId = new Map((catalog?.themes || []).map(e => [e.id, e]))
  grid.innerHTML = PATTERNS.map(p => `<figure class="pat-tile"><canvas width="560" height="350" aria-hidden="true"></canvas><figcaption><b>${patTitle(p)}</b><small></small></figcaption></figure>`).join('')
  // One at a time, so drawing never holds up scrolling.
  PATTERNS.forEach((p, k) => setTimeout(() => {
    const entry = byId.get(PATTERN_THEMES[p.id])
    const T = entry?.tokens?.[entry.defaultVariant]
    const tile = grid.children[k]
    if (!T || !tile) return
    paintPattern(p.id, tile.querySelector('canvas'), patternColors(T), 11 + k, 1.7)
    tile.querySelector('small').textContent = t('「{name}」的配色', { name: themeName(entry) })
  }, 60 * k))
}
