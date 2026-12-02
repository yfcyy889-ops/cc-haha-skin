import { W, mountPreview, setScene, destroyPreview } from '../shared/preview.js'
import { putInbox } from '../shared/drafts.js'
import { LANG, api, canLogin, copy, esc, getApi, paintEntry, renderChrome, t, themeCard, themeName, toast } from './site.js'
import { UI_PROFILE_GROUPS } from '../engine/profiles.js'
import { c, node } from './community-i18n.js'
import { mountDownloadCard, primaryDownloadFor } from '../shared/downloads.js'
import { effectiveShellTheme } from '../shared/theme-toggle.js'
import { mountMcpPromptBuilder } from '../shared/mcp-prompt-builder.js'

const BASE = './'
renderChrome({ base: BASE, active: 'home' })
// The header floats over the showroom painting until the page scrolls (home.css).
document.querySelector('[data-site-top]')?.classList.add('floating')
const $ = s => document.querySelector(s)

const heroDownload = $('#heroDownload')
if (heroDownload) {
  heroDownload.textContent = c('下载换肤器', 'Download manager')
  heroDownload.hidden = false
}
mountDownloadCard($('#homeDownloadMount'), {
  base: BASE,
  onLoaded(manifest) {
    const firstStep = document.querySelector('.install-steps li:first-child span')
    if (firstStep && manifest) {
      const primary = primaryDownloadFor(manifest, BASE)
      const name = primary?.file || manifest.windowsExe?.file || manifest.windowsZip?.file || 'cc-haha-skin-Setup.exe'
      firstStep.innerHTML = c(
        '点击上方按钮直接从本站下载 <code>{file}</code>（含 SHA-256 校验，无需跳转外站）。',
        'Click the button above to download <code>{file}</code> directly from this site (with SHA-256 checksum).',
        { file: esc(name) },
      )
    }
  },
})

document.querySelectorAll('[data-copy-target]').forEach(btn => {
  btn.addEventListener('click', () => {
    const el = document.getElementById(btn.dataset.copyTarget)
    if (!el) return
    const scoped = el.querySelector(LANG === 'en' ? '.bi-en' : '.bi-zh')
    const text = (scoped ? scoped.textContent : el.textContent || '').trim()
    if (!text) return
    copy(text, c('已复制到剪贴板，可直接发给 AI 助手或粘贴到终端。', 'Copied to clipboard — paste straight into your AI assistant or terminal.'))
  })
})

const homeMcpBuilderHost = $('#homeMcpBuilder')
if (homeMcpBuilderHost) {
  mountMcpPromptBuilder(homeMcpBuilderHost, {
    lang: LANG,
    onCopy: text => copy(text, c('已复制专属 MCP 指令，直接粘贴发给你的 AI 助手即可！', 'Copied your custom MCP prompt — paste straight into your AI assistant!')),
  })
}

const frame = $('#frame')
const cc = mountPreview(frame, { scene: 'home', label: t('套上主题的 cc-haha 界面示意图') })
cc.style.visibility = 'hidden' // the HTML poster remains until a theme is painted
new ResizeObserver(([it]) => { cc.style.transform = `scale(${it.contentRect.width / W})` }).observe(frame)
const previewControls = [$('#heroLight'), $('#heroDark'), ...$('#heroScenes').querySelectorAll('button')]
previewControls.forEach(button => { button.disabled = true })
$('#heroScenes').onclick = e => {
  const button = e.target.closest('button[data-scene]'); if (!button) return
  setScene(cc, button.dataset.scene)
  $('#heroScenes').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === button)))
}

/* ── a picture straight into the studio ────────────────────── */
async function openInStudio(file) {
  if (!file) return
  if (file.type && !file.type.startsWith('image/')) { toast(t('这不是图片文件，请选 JPG、PNG 或 WebP。')); return }
  try {
    await putInbox(file)
    location.href = `${BASE}studio/?from=inbox`
  } catch {
    toast(t('这个浏览器不允许在本地暂存图片。已打开工坊，请在里面再选一次图片。'))
    setTimeout(() => { location.href = `${BASE}studio/` }, 1600)
  }
}
$('#pickImg').onclick = () => $('#file').click()
$('#pickImg').disabled = false
$('#file').onchange = e => openInStudio(e.target.files[0])
let depth = 0
frame.addEventListener('dragenter', e => { e.preventDefault(); depth++; $('#drop').hidden = false })
frame.addEventListener('dragover', e => e.preventDefault())
frame.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('#drop').hidden = true } })
frame.addEventListener('drop', e => { e.preventDefault(); depth = 0; $('#drop').hidden = true; openInStudio([...e.dataTransfer.files][0]) })

/* ── showcase and featured themes ──────────────────────────── */
// Categories are local data, so neither account nor catalog requests gate them.
$('#styleShelf').innerHTML = UI_PROFILE_GROUPS.map(g => `<a data-category="${g.id}" href="${BASE}themes/?category=${g.id}"><span class="style-mark style-mark-${g.id}" aria-hidden="true"><img src="${BASE}assets/gallery/style-${g.id}.jpg" width="1140" height="760" loading="lazy" alt=""></span><span class="style-copy"><b>${esc(LANG === 'en' ? g.en : g.name)}</b><small>${g.profiles.map(p => esc(LANG === 'en' ? p.en : p.name)).join(' / ')}</small></span><span class="style-arrow" aria-hidden="true">↗</span></a>`).join('')

function homeStatus(stage, text, retry) {
  const status = $('#homeStatus'), button = $('#homeRetry')
  if (!status || !button) return
  status.dataset.stage = stage
  $('#homeStatusText').textContent = text
  status.hidden = false
  button.disabled = false
  button.onclick = retry
}
function clearStatus(stage) {
  const status = $('#homeStatus')
  if (status?.dataset.stage === stage) status.hidden = true
}

const OFFICIAL_SHOWCASE_ORDER = [
  'official-vermilion', 'official-rainydesk', 'official-midnight', 'official-meadow', 'official-obsidian', 'official-orbit', 'official-bamboo',
  'official-mocha', 'official-forge', 'official-kyotorain', 'official-claudette', 'official-hakimi',
  'official-alpinelodge', 'official-gruv', 'official-nordic', 'official-skyport', 'official-whitedragon', 'official-whale', 'official-deskcats',
  'official-press', 'official-slate',
  'official-harbor', 'official-aurora', 'official-ink', 'official-dawn', 'official-moss', 'official-stardust', 'official-sunset',
  'official-astral', 'official-sakura', 'official-tactical', 'official-celadon', 'official-neonstreet', 'official-rooftop', 'official-flowerfield',
]
// The horizontal picker alternates thumbnail brightness, hue and artwork type.
// Genre shelves keep their own editorial order.
const PICKER_ORDER = [
  'official-vermilion', 'official-orbit', 'official-whitedragon', 'official-obsidian', 'official-astral',
  'official-meadow', 'official-rainydesk', 'official-whale', 'official-sunset', 'official-midnight',
  'official-celadon', 'official-deskcats', 'official-kyotorain', 'official-rooftop', 'official-gruv',
  'official-moss', 'official-sakura', 'official-tactical', 'official-stardust', 'official-press',
  'official-forge', 'official-hakimi', 'official-bamboo', 'official-mocha', 'official-harbor',
  'official-claudette', 'official-aurora', 'official-dawn', 'official-nordic', 'official-neonstreet',
  'official-skyport', 'official-alpinelodge', 'official-slate', 'official-ink', 'official-flowerfield',
]
function orderOfficial(list, order = OFFICIAL_SHOWCASE_ORDER) {
  const rank = id => { const i = order.indexOf(id); return i < 0 ? 999 : i }
  return [...list].sort((a, b) => rank(a.id) - rank(b.id))
}

function renderCatalog(catalog) {
  const official = orderOfficial(catalog.themes.filter(e => e.kind === 'official'))
  if (!official.length || official.some(e => !e.tokens?.light || !e.tokens?.dark || !['light', 'dark'].includes(e.defaultVariant))) throw new Error('Invalid official catalog')
  if (official.some(e => e.picture && e.layout && (!e.alphas?.light || !e.alphas?.dark))) throw new Error('Invalid official theme wallpaper')
  // Finish all fallible card rendering before publishing the hero or scheduling
  // comparison listeners. A partial catalog can then be retried as one unit.
  const cards = []
  try {
    for (const entry of official) cards.push(themeCard(entry, { base: BASE, order: catalog.tokenOrder, lazy: true }))
  } catch (error) {
    for (const card of cards) for (const preview of card.querySelectorAll('.cc')) destroyPreview(preview)
    throw error
  }
  const first = official.find(e => e.id === 'official-vermilion') || official.find(e => e.id === 'official-skyport') || official.find(e => e.id === 'official-claudette') || official.find(e => e.id === 'official-astral') || official[0]
  // N°01 multi-genre collection tabs: lets visitors browse scenery, coder palettes, guofeng, sci-fi and ACG right on the homepage.
  const KNOWN_POSTERS = new Set(['official-vermilion', 'official-skyport', 'official-claudette', 'official-whitedragon', 'official-whale', 'official-hakimi', 'official-deskcats', 'official-astral', 'official-sakura', 'official-tactical', 'official-celadon', 'official-neonstreet', 'official-rooftop', 'official-flowerfield'])
  const FEATURED_MIX_IDS = ['official-vermilion', 'official-rainydesk', 'official-midnight', 'official-meadow', 'official-orbit', 'official-claudette', 'official-kyotorain']
  const SCENERY_IDS = new Set(['official-rainydesk', 'official-meadow', 'official-alpinelodge', 'official-kyotorain', 'official-bamboo', 'official-dawn', 'official-harbor', 'official-ink', 'official-moss', 'official-aurora', 'official-stardust', 'official-sunset'])
  const GUOFENG_IDS = new Set(['official-vermilion', 'official-bamboo', 'official-celadon', 'official-ink', 'official-kyotorain'])
  const SCIFI_IDS = new Set(['official-orbit', 'official-forge', 'official-obsidian', 'official-neonstreet', 'official-tactical'])
  const ACG_IDS = new Set(['official-vermilion', 'official-skyport', 'official-claudette', 'official-whitedragon', 'official-whale', 'official-hakimi', 'official-deskcats', 'official-astral', 'official-sakura', 'official-tactical', 'official-celadon', 'official-neonstreet', 'official-rooftop', 'official-flowerfield'])
  const GENRE_DEFS = [
    { id: 'featured', zh: '精选混排', en: 'Featured mix', match: list => FEATURED_MIX_IDS.map(id => list.find(e => e.id === id)).filter(Boolean) },
    { id: 'scenery', zh: '风景', en: 'Scenery', match: list => list.filter(e => SCENERY_IDS.has(e.id)) },
    { id: 'palette', zh: '纯配色', en: 'Palettes', match: list => list.filter(e => !e.picture) },
    { id: 'acg', zh: 'ACG', en: 'ACG', match: list => list.filter(e => ACG_IDS.has(e.id)) },
    { id: 'guofeng', zh: '国风', en: 'Guofeng', match: list => list.filter(e => GUOFENG_IDS.has(e.id)) },
    { id: 'scifi', zh: '科幻 & 终端', en: 'Sci-Fi & Terminal', match: list => list.filter(e => SCIFI_IDS.has(e.id)) },
  ]
  const illustratedHost = $('#illustratedCollection')
  const genreTabs = $('#genreTabs')
  if (illustratedHost) {
    const renderGenre = genreId => {
      const def = GENRE_DEFS.find(g => g.id === genreId) || GENRE_DEFS[0]
      const list = def.match(official)
      if (genreTabs) {
        genreTabs.querySelectorAll('button[data-genre]').forEach(btn => {
          const selected = btn.dataset.genre === def.id
          btn.setAttribute('aria-selected', String(selected))
          btn.tabIndex = selected ? 0 : -1
          if (selected) illustratedHost.setAttribute('aria-labelledby', btn.id)
        })
      }
      illustratedHost.replaceChildren(...list.map(entry => {
        const card = document.createElement('article')
        card.className = 'illustrated-work'
        card.dataset.illustrated = entry.id
        const params = new URLSearchParams({ theme: entry.id })
        if (LANG === 'en') params.set('lang', LANG)
        const hasPicture = Boolean(entry.picture?.url)
        const knownPoster = KNOWN_POSTERS.has(entry.id)
        const T = entry.tokens[entry.defaultVariant]
        let shotInner
        if (hasPicture) {
          const src = knownPoster ? `${BASE}assets/gallery/${entry.id.slice(9)}.jpg` : `${BASE}${entry.picture.url}`
          const artworkLabel = knownPoster ? t('界面示意') : c('无人物场景', 'Scenery backdrop')
          shotInner = `<img src="${esc(src)}" width="1200" height="760" loading="lazy" decoding="async" fetchpriority="low" alt="${esc(themeName(entry))} · ${artworkLabel}"><span class="work-caption">${artworkLabel}</span>`
        } else {
          const swatches = [T.bg, T.s0, T.s1, T.ac, T.t1].map(hex => `<i style="background:${esc(hex)}"></i>`).join('')
          shotInner = `<div class="palette-plate" style="--pp-bg:${esc(T.bg)};--pp-s0:${esc(T.s0)};--pp-s1:${esc(T.s1)};--pp-bd:${esc(T.bd)};--pp-t1:${esc(T.t1)};--pp-t2:${esc(T.t2)};--pp-ac:${esc(T.ac)};--pp-on-ac:${esc(T['on-ac'])}"><div class="pp-side"><span class="pp-brand">cc-<em>haha</em></span><span class="pp-nav is-act"></span><span class="pp-nav"></span><span class="pp-nav"></span></div><div class="pp-main"><div class="pp-head"><span></span><em></em></div><div class="pp-msg-user"></div><div class="pp-code"><span></span><span></span><span></span></div><div class="pp-comp"><span class="pp-swatches">${swatches}</span><b class="pp-send"></b></div></div></div><span class="work-caption">${c('零壁纸纯配色', 'Pure coder palette')}</span>`
        }
        const originLabel = !hasPicture
          ? c('纯配色主题', 'Pure palette')
          : entry.aiGenerated
            ? (entry.license?.id === 'personal' ? c('AI 辅助插画', 'AI-assisted art') : c('CC0 原创视觉', 'CC0 original art'))
            : t('插画')
        const remixable = entry.license?.remix !== false
        const actionHref = remixable ? `${BASE}studio/?${params}` : `${BASE}theme/?id=${encodeURIComponent(entry.id)}`
        const actionLabel = remixable ? `${t('以此制作')} <span aria-hidden="true">↗</span>` : `${t('查看主题')} <span aria-hidden="true">→</span>`
        card.innerHTML = `<a class="illustrated-shot" href="${BASE}theme/?id=${encodeURIComponent(entry.id)}">${shotInner}</a><div class="illustrated-meta"><div><span class="work-type">${esc(originLabel)} · ${t(entry.defaultVariant === 'light' ? '浅色' : '深色')}</span><h3>${esc(themeName(entry))}</h3></div><a class="work-create" href="${actionHref}">${actionLabel}</a></div>`
        return card
      }))
    }
    if (genreTabs) {
      genreTabs.innerHTML = GENRE_DEFS.map(g => {
        const count = g.match(official).length
        return `<button type="button" class="genre-tab" role="tab" id="genre-${g.id}" data-genre="${g.id}" aria-controls="illustratedCollection"><span>${esc(LANG === 'en' ? g.en : g.zh)}</span><b class="mono">${count}</b></button>`
      }).join('')
      const tabs = [...genreTabs.querySelectorAll('button[data-genre]')]
      tabs.forEach((tab, index) => {
        tab.onclick = () => renderGenre(tab.dataset.genre)
        tab.onkeydown = event => {
          let next
          switch (event.key) {
            case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
            case 'ArrowRight': next = (index + 1) % tabs.length; break
            case 'Home': next = 0; break
            case 'End': next = tabs.length - 1; break
            default: return
          }
          event.preventDefault()
          tabs[next].focus()
          renderGenre(tabs[next].dataset.genre)
        }
      })
    }
    renderGenre('featured')
    $('#illustrated').hidden = !official.length
    $('.hero-collection').hidden = !official.length
  }
  const picker = $('#picker')
  const pickerThemes = orderOfficial(official, PICKER_ORDER)
  const shellTheme = effectiveShellTheme()
  const darkInitial = shellTheme === 'dark' ? official.find(o => o.id === 'official-astral') || official.find(o => o.id === 'official-harbor') : null
  let selected = darkInitial || first
  let variant = selected.defaultVariant
  const show = entry => {
    selected = entry
    const mode = variant || entry.defaultVariant
    paintEntry(cc, entry, mode, BASE, catalog.tokenOrder)
    dressShowroom(entry, mode)
    heroAir(entry)
    cc.style.visibility = ''
    if ($('#heroPoster')) $('#heroPoster').hidden = true
    frame.dataset.ready = 'true'
    previewControls.forEach(button => { button.disabled = false })
    picker.querySelectorAll('.pick').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === entry.id)))
    $('#heroThemeName').textContent = themeName(entry)
    $('#heroIndex').textContent = `${String(pickerThemes.indexOf(entry) + 1).padStart(2, '0')} / ${String(official.length).padStart(2, '0')}`
    $('#heroLight').setAttribute('aria-pressed', String(mode === 'light')); $('#heroDark').setAttribute('aria-pressed', String(mode === 'dark'))
    const params = new URLSearchParams({ theme: entry.id })
    if (LANG === 'en') params.set('lang', LANG)
    const heroMake = $('#heroMake')
    if (heroMake) {
      const remixable = entry.license?.remix !== false
      heroMake.href = remixable ? `${BASE}studio/?${params}` : `${BASE}theme/?id=${encodeURIComponent(entry.id)}`
      heroMake.innerHTML = remixable ? `${t('以此制作')}<span aria-hidden="true"> ↗</span>` : `${t('查看主题')}<span aria-hidden="true"> →</span>`
    }
    $('#cap').innerHTML = `${t('界面示意（已适配 cc-haha v0.7.3–0.9.3）')} · <a href="${BASE}theme/?id=${encodeURIComponent(entry.id)}">${t('主题详情')}</a>`
  }
  picker.innerHTML = pickerThemes.map((e, idx) => {
    const T = e.tokens[e.defaultVariant]
    const thumbSrc = e.picture?.thumbUrl || e.picture?.url
    const lazyAttr = idx >= 10 ? ' loading="lazy"' : ''
    const thumb = thumbSrc
      ? `<img class="pick-image" src="${esc(BASE + thumbSrc)}" alt="" width="112" height="70" decoding="async"${lazyAttr} style="background:${esc(T.bg)}">`
      : `<span class="pick-image pick-plain" aria-hidden="true" style="--p-bg:${esc(T.bg)};--p-s0:${esc(T.s0)};--p-s1:${esc(T.s1)};--p-bd:${esc(T.bd)};--p-t1:${esc(T.t1)};--p-t2:${esc(T.t2)};--p-ac:${esc(T.ac)}"><span class="pick-plain-side"><i></i><i></i><i></i></span><span class="pick-plain-main"><span class="pick-plain-line"></span><span class="pick-plain-comp"><b></b></span></span></span>`
    return `<button type="button" class="pick" data-id="${esc(e.id)}" aria-pressed="false">${thumb}<span class="sw" aria-hidden="true"><i style="background:${esc(T.bg)}"></i><i style="background:${esc(T.ac)}"></i></span><span class="pick-name">${esc(themeName(e))}</span></button>`
  }).join('') + `<a class="more" href="${BASE}themes/">${t('更多主题 →')}</a>`
  picker.onclick = e => {
    const b = e.target.closest('.pick')
    if (!b) return
    const next = official.find(o => o.id === b.dataset.id)
    if (!next) return
    variant = next.defaultVariant
    show(next)
  }
  $('#heroLight').onclick = () => { variant = 'light'; show(selected) }
  $('#heroDark').onclick = () => { variant = 'dark'; show(selected) }
  // Sync homepage showroom smoothly when the visitor clicks the site-wide Day/Night toggle in the header.
  window.addEventListener('cc-site-theme-change', e => {
    const next = e.detail?.theme
    if (next !== 'light' && next !== 'dark') return
    variant = next
    const vermilion = official.find(o => o.id === 'official-vermilion')
    const skyport = official.find(o => o.id === 'official-skyport')
    const claudette = official.find(o => o.id === 'official-claudette')
    const hakimi = official.find(o => o.id === 'official-hakimi')
    const astral = official.find(o => o.id === 'official-astral')
    const sakura = official.find(o => o.id === 'official-sakura')
    if (next === 'dark' && (selected?.id === 'official-vermilion' || selected?.id === 'official-skyport' || selected?.id === 'official-claudette') && hakimi) show(hakimi)
    else if (next === 'light' && selected?.id === 'official-hakimi' && (vermilion || skyport || claudette)) show(vermilion || skyport || claudette)
    else if (next === 'light' && selected?.id === 'official-astral' && sakura) show(sakura)
    else if (next === 'dark' && selected?.id === 'official-sakura' && astral) show(astral)
    else show(selected)
  })
  show(selected)
  // An optional comparison-module outage must not disable the whole homepage.
  let timer
  Promise.race([
    import('./style-compare.js'),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Comparison module timed out')), 8000) }),
  ]).then(({ initStyleCompare }) => {
    initStyleCompare($('#styleCompare'), catalog, BASE)
    clearStatus('compare')
  }).catch(error => {
    console.warn('Home style comparison unavailable:', error)
    homeStatus('compare', t('风格对照暂未加载，其他功能仍可使用。'), () => location.reload())
  }).finally(() => clearTimeout(timer))
  $('#featured').replaceChildren(...cards)
  $('#allLink').textContent = t('全部主题 →')
  // The Craft room loads its engine pieces when it comes near the screen, or after first idle
  // so full-page captures and quick jumps never see an empty section (animations stay paused off-screen).
  const craft = $('#craft')
  if (craft) {
    let loaded = false
    const loadCraft = () => {
      if (loaded) return
      loaded = true
      import('./craft.js').then(m => m.initCraft(craft, catalog)).catch(error => console.warn('Craft room unavailable:', error))
    }
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return
        io.disconnect()
        loadCraft()
      }, { rootMargin: '1200px 0px' })
      io.observe(craft)
    } else {
      loadCraft()
    }
  }
}

/* The first screen borrows the painting and the colours of the theme on show.
   Text sits on the theme's own ground (t1/t2 on bg), the button on its accent
   (on-ac on ac): pairs the theme already passed cc-haha's readability rules with. */
const showroom = $('#showroom'), wall = $('#heroWall')
let cancelWallFade = () => {}
function rgbOf(hex) {
  const n = Number.parseInt(String(hex).slice(1), 16)
  return Number.isFinite(n) ? `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}` : null
}
function dressShowroom(entry, mode) {
  const T = entry.tokens[mode]
  if (!showroom || !T) return
  // On <body>, so the header floating over the painting reads in the same colours.
  const set = (name, value) => { if (value) document.body.style.setProperty(name, value) }
  set('--show-bg', T.bg); set('--show-bg-rgb', rgbOf(T.bg)); set('--show-t1', T.t1); set('--show-t2', T.t2)
  set('--show-ac', T.ac); set('--show-on-ac', T['on-ac'])
  showroom.dataset.tone = mode
  const src = entry.picture?.url ? BASE + entry.picture.url : ''
  if (!wall) return
  if (src && wall.getAttribute('src') === src && (!wall.complete || wall.naturalWidth)) {
    if (wall.complete && wall.naturalWidth) wall.classList.add('ready')
    return
  }
  cancelWallFade()
  wall.onload = null
  if (!src) {
    wall.classList.remove('ready')
    wall.parentElement.querySelectorAll('.wall-under').forEach(el => el.remove())
    return
  }
  // A cross-fade: a copy of the painting on show stays underneath while the next one loads and
  // comes up over it, then goes. (Hiding the old one first would flash the bare wall between them.)
  // A second selection while loading must keep the last fully visible painting.
  if (wall.classList.contains('ready') && wall.complete && wall.naturalWidth && Number(getComputedStyle(wall).opacity) === 1) {
    wall.parentElement.querySelectorAll('.wall-under').forEach(el => el.remove())
    const under = wall.cloneNode(false)
    under.removeAttribute('id'); under.className = 'wall-under'
    wall.before(under)
  }
  // The new one starts clear, at once: only its coming up is a transition.
  wall.style.transition = 'none'
  wall.classList.remove('ready')
  void wall.offsetWidth
  wall.style.transition = ''
  wall.onload = () => {
    if (wall.getAttribute('src') !== src) return
    wall.classList.add('ready')
    const old = [...wall.parentElement.querySelectorAll('.wall-under')]
    const fade = wall.getAnimations().find(animation => animation.transitionProperty === 'opacity')
    let cancelled = false
    cancelWallFade = () => { cancelled = true }
    const done = () => { if (!cancelled) old.forEach(el => el.remove()) }
    // Waiting starts after the new image has loaded. Reduced motion has no transition.
    if (fade) fade.finished.then(done, () => {})
    else done()
  }
  wall.src = src
}
/* The theme's own effect drifts over the whole painting, softly, behind the words. */
let air = null, airLoad = null, airEntry = null
const heroSpriteCache = new Map()
const heroBlobSprites = new Map()
function heroSpriteFor(url, onReady) {
  if (!url) return null
  const isBlob = typeof url === 'string' && url.startsWith('blob:')
  const store = isBlob ? heroBlobSprites : heroSpriteCache
  const hit = store.get(url)
  if (hit) {
    if (hit.img.complete && hit.img.naturalWidth) return hit.img
    if (typeof onReady === 'function') hit.listeners.add(onReady)
    return null
  }
  if (typeof Image !== 'function') return null
  const img = new Image()
  const entry = { img, listeners: new Set(typeof onReady === 'function' ? [onReady] : []) }
  store.set(url, entry)
  img.onload = () => {
    const callbacks = [...entry.listeners]
    entry.listeners.clear()
    for (const fn of callbacks) fn()
    if (isBlob && store.get(url) === entry) store.delete(url)
  }
  img.onerror = () => {
    entry.listeners.clear()
    if (store.get(url) === entry) store.delete(url)
  }
  img.src = url
  return null
}
function heroAir(entry) {
  airEntry = entry
  const canvas = $('#heroFx')
  const p = entry.effects?.particles
  if (!canvas) return
  const onSpriteReady = () => { if (airEntry === entry) heroAir(entry) }
  const particles = p
    ? (p.kind === 'custom'
      ? { kind: 'custom', density: p.density, speed: p.speed, size: p.size, opacity: p.opacity, color: null, habit: p.habit || 'fall', sprite: heroSpriteFor(p.spriteUrl ? BASE + p.spriteUrl : null, onSpriteReady) }
      : { kind: p.kind, density: p.density, speed: p.speed, size: p.size, opacity: p.opacity, color: p.color || null })
    : null
  const spec = { particles, wind: entry.effects?.wind || null, parallax: 0, intensity: 0.75, tone: showroom?.dataset.tone === 'light' ? 'light' : 'dark' }
  canvas.hidden = !p
  if (air) { air.update(spec); return }
  if (!p) return
  airLoad ||= import('../engine/ambient.js').then(m => {
    air = m.startAmbient(canvas, spec, { maxFps: 60 })
    new IntersectionObserver(([e]) => air.setActive(e.isIntersecting && !document.hidden)).observe(showroom)
    new ResizeObserver(() => air.resize()).observe(canvas)
    if (airEntry) heroAir(airEntry)
  }).catch(() => {})
}
if (wall) {
  showroom.classList.add('wall-live')
  const ready = () => wall.classList.add('ready')
  if (wall.complete && wall.naturalWidth) ready(); else wall.addEventListener('load', ready, { once: true })
}

async function loadHomepage(isRetry = false) {
  clearStatus('catalog')
  if ($('#homeRetry')) $('#homeRetry').disabled = true
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    // The first preview stays independent of community health and moderation.
    const response = await fetch(BASE + 'data/catalog.json', {
      credentials: 'same-origin',
      ...(isRetry ? { cache: 'reload' } : {}),
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`)
    const catalog = await response.json()
    if (!Array.isArray(catalog?.themes) || !Array.isArray(catalog.tokenOrder)) throw new Error('Invalid theme catalog')
    renderCatalog(catalog)
    loadCommunity(catalog)
    clearStatus('catalog')
  } catch (error) {
    console.warn('Home catalog unavailable:', error)
    homeStatus('catalog', t('主题加载失败，可重试或直接进入主题库。'), () => loadHomepage(true))
  } finally {
    clearTimeout(timer)
  }
}
loadHomepage()
getApi(BASE).then(h => {
  const el = $('#communityStatus')
  const ready = canLogin(h)
  el.textContent = ready ? t('登录后可用') : h ? c('登录待开通', 'Sign-in not configured') : t('连接网站后可用')
  el.classList.toggle('ok', ready)
  el.classList.toggle('wip', !ready)
})

async function loadCommunity(catalog) {
  const section = document.querySelector('#communityWorks')
  if (!section || section.dataset.loaded) return
  section.dataset.loaded = 'true'
  if (!(await getApi(BASE))) return
  let activeSort = 'downloads'
  let reqSeq = 0
  const sorts = [
    ['downloads', c('下载热度', 'Most downloaded')],
    ['likes', c('最多点赞', 'Most liked')],
    ['newest', c('最新发布', 'Latest')],
  ]
  async function renderSort(sortKey) {
    const seq = ++reqSeq
    activeSort = sortKey
    section.querySelectorAll('.community-bar .seg button').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.sort === activeSort))
    })
    try {
      const result = await api(BASE, `api/themes?sort=${encodeURIComponent(sortKey)}&limit=6&offset=0`)
      if (seq !== reqSeq) return
      const wrap = node('div', '', { class: 'wrap' })
      wrap.append(node('p', 'COMMUNITY', { class: 'kicker' }))
      const head = node('div', '', { class: 'sec-h' })
      head.append(
        node('h2', c('社区热门主题', 'Community showcase')),
        node('p', c('由创作者分享的角色与风格主题，按原作者声明非商用分享，支持一键预览与下载。', 'Creator-shared character and style themes, previewed live and ready to download.')),
        node('a', c('全部社区主题 →', 'All community works →'), { class: 'more', href: 'themes/?src=community' }),
      )
      const bar = node('div', '', { class: 'community-bar' })
      const seg = node('div', '', { class: 'seg', role: 'group', 'aria-label': c('排序', 'Sort') })
      for (const [key, label] of sorts) {
        const b = node('button', label, { type: 'button', 'data-sort': key, 'aria-pressed': String(key === activeSort) })
        b.onclick = () => { if (key !== activeSort) renderSort(key) }
        seg.append(b)
      }
      const actions = node('div', '', { class: 'community-actions' })
      actions.append(
        node('a', c('投稿角色主题 →', 'Submit a theme →'), { class: 'btn primary', href: 'submit/' }),
        node('a', c('进工坊现做', 'Open studio'), { class: 'btn', href: 'studio/' }),
      )
      bar.append(seg, actions)
      wrap.append(head, bar)
      if (result.themes.length) {
        const cards = node('div', '', { class: 'cards community-grid' })
        cards.append(...result.themes.map(entry => themeCard(entry, { base: BASE, order: catalog.tokenOrder, lazy: true })))
        wrap.append(cards)
      } else {
        const launch = node('div', '', { class: 'community-launch' })
        const copy = node('div', '', { class: 'community-launch-copy' })
        copy.append(
          node('h3', c('欢迎投稿你喜欢的角色与二创主题', 'Share your favourite character & fan-art themes')),
          node('p', c('把收藏的高清壁纸拖进工坊自动配色、加上粒子和花纹，一键导出 .zip 即可投稿上架社区精选池（建议标注「仅限个人使用」并注明来源）。', 'Drop any wallpaper into the studio for instant palettes, particles and ornaments, then export a .zip and publish to the community gallery.')),
        )
        const cta = node('div', '', { class: 'community-launch-cta' })
        cta.append(
          node('a', c('去工坊制作 →', 'Make in studio →'), { class: 'btn primary', href: 'studio/' }),
          node('a', c('直接上传 .zip 投稿', 'Upload .zip pack'), { class: 'btn', href: 'submit/' }),
        )
        launch.append(copy, cta)
        wrap.append(launch)
      }
      section.replaceChildren(wrap)
      section.hidden = false
    } catch { /* discovery remains available through the library */ }
  }
  await renderSort(activeSort)
}
