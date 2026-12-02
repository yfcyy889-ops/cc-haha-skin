// Interactive new-session diagram. Its layer ordering and composer anchors follow the
// desktop renderer and the engine's custom nine-slice / built-in ornament branches.
const wallpaperExamples = {
  'cyber-study': 'official-rainydesk',
  'cat-cafe': 'official-alpinelodge',
  'coder-terminal': 'official-rainydesk',
  'bamboo-remix': 'official-bamboo',
}

export const previewStyles = `
.mcp-builder { container-type:inline-size; }
.mcp-b-workbench,.mcp-b-fields { display:grid; gap:12px; min-width:0; align-items:start; }
.mcp-demo { min-width:0; margin:0; padding:12px; color:var(--ink,#25241e); background:var(--panel,#fffdf8); border:1px solid var(--line,#d6d0c5); border-radius:12px; }
.mcp-demo figcaption,.mcp-demo-zoom-head { display:flex; flex-wrap:wrap; align-items:center; gap:6px 12px; margin:0 0 9px; font:600 13px/1.35 var(--f-body,system-ui); }
.mcp-demo figcaption { display:grid; grid-template-columns:auto minmax(0,1fr) auto; }
.mcp-demo figcaption b { margin:0; color:inherit; font:inherit; }
.mcp-demo [data-preview-label] { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--brass-ink,var(--ink-2,#5d5036)); }
.mcp-demo-description { height:3.1em; margin-top:7px; overflow:auto; overscroll-behavior:contain; font:13px/1.5 var(--f-body,system-ui); }
.mcp-demo [data-preview-detail] { display:block; color:var(--ink-2,#49443b); font:13px/1.5 var(--f-body,system-ui); overflow-wrap:anywhere; }
.mcp-demo-action { margin-inline-start:auto; padding:5px 10px; border:1px solid var(--line-2,#aaa395); border-radius:6px; background:var(--panel,#fffdf8); color:var(--ink,#25241e); font:600 12px/1.4 var(--f-body,system-ui); cursor:pointer; }
.mcp-b-view-current { position:sticky; top:74px; z-index:3; justify-self:end; margin:0; height:30px; max-width:100%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; box-shadow:0 2px 6px #0002; }
.mcp-builder.is-compact .mcp-b-view-current { top:3px; }
.mcp-b-view-current[hidden] { display:block !important; visibility:hidden; pointer-events:none; }
@media(max-width:1000px) { .mcp-builder:not(.is-compact) .mcp-b-view-current { top:106px; } }
.mcp-demo-action:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
.mcp-demo-stage { --desk-ink:#202723; --desk-surface:#faf6ec; --desk-accent:#358275; --desk-tint:#d3dfd7; --desk-radius:9px; --desk-ring:#ffd170; position:relative; container-type:inline-size; height:clamp(248px,53cqi,370px); overflow:hidden; isolation:isolate; border-radius:9px; background:linear-gradient(130deg,#dad4c7,#efebe2 55%,#d5d0c3); }
.mcp-demo[data-mode=dark] .mcp-demo-stage { --desk-ink:#eff4f6; --desk-surface:#202b36; --desk-tint:#405161; background:linear-gradient(130deg,#34404a,#53606b 65%,#343e43); }
@media (prefers-color-scheme:dark) { .mcp-demo[data-mode=auto] .mcp-demo-stage { --desk-ink:#eff4f6; --desk-surface:#202b36; --desk-tint:#405161; background:linear-gradient(130deg,#34404a,#53606b 65%,#343e43); } }
.mcp-demo[data-profile=paper] .mcp-demo-stage { --desk-accent:#9d6439; --desk-radius:6px; }
.mcp-demo[data-profile=glass] .mcp-demo-stage { --desk-accent:#4b8896; --desk-radius:14px; }
.mcp-demo[data-profile=vivid] .mcp-demo-stage { --desk-accent:#b04b79; --desk-radius:12px; }
.mcp-demo[data-profile=quiet] .mcp-demo-stage { --desk-accent:#758196; --desk-radius:6px; }
.mcp-demo[data-profile=terminal] .mcp-demo-stage { --desk-accent:#419669; --desk-radius:2px; }
.mcp-demo[data-profile=neon] .mcp-demo-stage { --desk-accent:#53adca; --desk-radius:8px; }
.mcp-demo-stage * { box-sizing:border-box; }
.mcp-demo-scene { position:relative; height:100%; }
.mcp-demo-window { position:absolute; inset:6.2% 15% 7% 3%; isolation:isolate; overflow:hidden; color:var(--desk-ink); background:var(--desk-surface); border:1px solid color-mix(in srgb,var(--desk-ink) 45%,transparent); border-radius:9px; box-shadow:0 5px 16px #151a2342; font:500 clamp(11px,2.1cqw,17px)/1.3 system-ui,sans-serif; }
.mcp-demo-wall,.mcp-demo-particles { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; }
.mcp-demo-wall { object-fit:cover; }
.mcp-demo-particles { z-index:1; }
.mcp-demo-particles i { --tilt:0deg; position:absolute; width:clamp(5px,1cqw,10px); height:clamp(5px,1cqw,10px); border:1px solid #45515e; border-radius:50%; background:#f2f5f8; box-shadow:0 0 2px #1c283c; transform:rotate(var(--tilt)); }
.mcp-demo[data-particle-example=rain] .mcp-demo-particles i { --tilt:16deg; width:clamp(2px,.46cqw,5px); height:clamp(9px,2cqw,22px); border:0; border-radius:90% 20% 65% 65%; background:linear-gradient(#d5fbff,#56d1ff 58%,#2886df); box-shadow:0 0 3px #1476bc,0 0 5px #68e8ff; }
.mcp-demo[data-particle-example=fluff] .mcp-demo-particles i { --tilt:-18deg; width:clamp(8px,1.7cqw,16px); height:clamp(8px,1.7cqw,16px); border:0; background:radial-gradient(circle at 50% 58%,#ca903b 0 14%,transparent 20%),repeating-conic-gradient(from 0deg,transparent 0 24deg,#fff0cb 27deg 37deg,transparent 40deg 51deg); box-shadow:0 0 3px #f4d59d55; }
.mcp-demo[data-particle-example=fluff] .mcp-demo-particles i::after { content:""; position:absolute; top:53%; left:46%; height:90%; width:1px; background:#c49143; transform:rotate(-13deg); }
.mcp-demo[data-particle-example=leaf] .mcp-demo-particles i { --tilt:28deg; width:clamp(5px,.99cqw,10px); height:clamp(11px,2.1cqw,22px); border:1px solid #306e51; border-radius:90% 0 90% 0; background:linear-gradient(115deg,#a6dfa2,#54ab80 52%,#c1e7a4 55%,#478e68 61%); box-shadow:0 1px 2px #225c4740; }
.mcp-demo-particles i:nth-child(1) { left:19%; top:46%; }
.mcp-demo-particles i:nth-child(2) { left:33%; top:34%; }
.mcp-demo-particles i:nth-child(3) { left:56%; top:56%; }
.mcp-demo-particles i:nth-child(4) { left:74%; top:42%; }
.mcp-demo-particles i:nth-child(5) { left:90%; top:27%; }
.mcp-demo[data-active=particles] .mcp-demo-particles i { filter:drop-shadow(0 0 2px #192733); animation:mcp-demo-fall 2.2s linear infinite; }
.mcp-demo[data-active=particles][data-habit=rise] .mcp-demo-particles i { animation-name:mcp-demo-rise; }
.mcp-demo[data-active=particles][data-habit=float] .mcp-demo-particles i { animation-name:mcp-demo-float; }
.mcp-demo[data-active=particles] .mcp-demo-particles i:nth-child(2n) { animation-delay:-1.1s; }
@keyframes mcp-demo-fall { from { transform:translate(-3px,-8px) rotate(var(--tilt)); } to { transform:translate(3px,10px) rotate(var(--tilt)); } }
@keyframes mcp-demo-rise { from { transform:translate(-3px,10px) rotate(var(--tilt)); } to { transform:translate(3px,-8px) rotate(var(--tilt)); } }
@keyframes mcp-demo-float { 0%,100% { transform:translate(-4px,1px) rotate(var(--tilt)); } 50% { transform:translate(5px,-3px) rotate(calc(var(--tilt) + 10deg)); } }
@media(prefers-reduced-motion:reduce) { .mcp-demo[data-active=particles] .mcp-demo-particles i { animation:none; } }
.mcp-demo-sidebar { position:absolute; z-index:2; inset:0 75% 0 0; display:flex; flex-direction:column; gap:clamp(6px,1.7cqw,16px); padding:clamp(7px,1.6cqw,18px); background:color-mix(in srgb,var(--desk-surface) 88%,transparent); border-right:1px solid color-mix(in srgb,var(--desk-ink) 23%,transparent); overflow:hidden; }
.mcp-demo-sidebar span { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mcp-demo-brand { font-size:clamp(13px,2.7cqw,24px); font-weight:700; }
.mcp-demo-brand em,.mcp-demo-logo em { font:inherit; color:var(--desk-accent); }
.mcp-demo-project { margin-top:auto; border-top:1px solid var(--desk-tint); padding-top:7px; }
.mcp-demo-title { position:absolute; z-index:2; top:0; left:25%; right:0; height:16%; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:0 4%; background:color-mix(in srgb,var(--desk-surface) 95%,transparent); }
.mcp-demo .mcp-demo-title b { display:block; margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--desk-ink); font:600 clamp(11px,2.05cqw,17px)/1.3 system-ui,sans-serif; }
.mcp-demo-controls { flex-shrink:0; color:var(--desk-ink); font:500 clamp(10px,1.7cqw,15px)/1 system-ui,sans-serif; letter-spacing:.05em; }
.mcp-demo-home { position:absolute; inset:16% 0 0 25%; z-index:2; background:color-mix(in srgb,var(--desk-surface) 17%,transparent); }
.mcp-demo-greeting { position:absolute; left:7%; right:7%; top:11%; text-align:center; color:var(--desk-ink); text-shadow:0 1px 3px var(--desk-surface); }
.mcp-demo-greeting-inner { display:inline-flex; flex-direction:column; gap:2px; padding:3px 10px; border-radius:6px; background:color-mix(in srgb,var(--desk-surface) 83%,transparent); }
.mcp-demo-logo { font-size:clamp(13px,2.4cqw,22px); font-weight:700; }
.mcp-demo-greeting-text { font-size:clamp(13px,2.65cqw,25px); font-weight:600; line-height:1.25; }
.mcp-demo-composer { position:absolute; left:6%; right:6%; bottom:10%; height:36%; min-height:57px; padding:clamp(7px,1.6cqw,17px); display:flex; flex-direction:column; justify-content:space-between; gap:4px; background:color-mix(in srgb,var(--desk-surface) 96%,transparent); border:1px solid color-mix(in srgb,var(--desk-ink) 40%,transparent); border-radius:var(--desk-radius); box-shadow:0 2px 8px #1113; }
.mcp-demo-placeholder { display:block; color:var(--desk-ink); font:500 clamp(12px,2.2cqw,20px)/1.3 system-ui,sans-serif; }
.mcp-demo-tools { display:flex; align-items:center; justify-content:space-between; color:var(--desk-ink); font:600 clamp(10px,1.7cqw,16px)/1.1 system-ui,sans-serif; }
.mcp-demo-send { padding:1px 5px; background:var(--desk-tint); border-radius:50%; }
.mcp-demo-frame,.mcp-demo-side-frame { position:absolute; inset:0; pointer-events:none; border-radius:inherit; }
.mcp-demo[data-frame-kind=custom] .mcp-demo-frame { border:4px solid transparent; border-image:repeating-linear-gradient(135deg,var(--desk-accent) 0 4px,var(--desk-surface) 4px 5px,var(--desk-accent) 5px 7px,transparent 7px 9px) 9 / 4px round; }
.mcp-demo[data-frame-kind=builtin] :is(.mcp-demo-frame,.mcp-demo-side-frame) { border:1px solid var(--desk-accent); }
.mcp-demo[data-frame-kind=builtin] [data-kit-ready] { border:0; background:var(--desk-accent); }
.mcp-demo-sticker { position:absolute; right:7%; top:0; width:clamp(26px,7.5cqw,76px); height:clamp(26px,7.5cqw,76px); object-fit:contain; transform:translateY(-80%); filter:drop-shadow(0 1px 2px #17213395); }
.mcp-demo-pet { position:absolute; right:1%; bottom:5%; width:11%; height:24%; object-fit:contain; filter:drop-shadow(0 2px 3px #17213365); }
.mcp-demo-window[data-highlighted],.mcp-demo-composer[data-highlighted],.mcp-demo-sticker[data-highlighted],.mcp-demo-pet[data-highlighted] { outline:2px dashed var(--desk-ring); outline-offset:1px; box-shadow:0 0 0 4px #34332e; }
.mcp-demo-wall[data-highlighted] { outline:3px dashed var(--desk-ring); outline-offset:-5px; }
.mcp-demo-frame[data-highlighted] { outline:2px dashed var(--desk-ring); outline-offset:2px; box-shadow:0 0 0 5px #37352f; }
.mcp-demo-marker { position:absolute; z-index:4; pointer-events:none; max-width:90%; padding:3px 6px; border:1px solid #3b3321; border-radius:4px; background:#ffdf8b; color:#2e2617; box-shadow:0 1px 2px #0003; font:650 clamp(10px,1.65cqw,15px)/1.25 system-ui,sans-serif; white-space:nowrap; }
.mcp-demo[data-active=window] .mcp-demo-marker { top:1.5%; left:4.5%; }
.mcp-demo[data-active=wallpaper] .mcp-demo-marker { top:45%; right:16%; }
.mcp-demo[data-active=particles] .mcp-demo-marker { top:21%; right:22%; }
.mcp-demo[data-active=frame] .mcp-demo-marker,.mcp-demo[data-active=composer] .mcp-demo-marker { bottom:100%; margin-bottom:3px; left:0; }
.mcp-demo[data-active=sticker] .mcp-demo-marker { right:4%; bottom:100%; margin-bottom:clamp(22px,6.6cqw,65px); }
.mcp-demo[data-active=pet] .mcp-demo-marker { right:1%; bottom:31%; }
.mcp-demo [hidden] { display:none !important; }
.mcp-demo-zoom { box-sizing:border-box; width:min(1090px,96vw); max-width:96vw; max-height:94dvh; margin:auto; padding:12px; overflow:auto; border:1px solid var(--line-2,#aaa395); border-radius:12px; color:var(--ink,#282622); background:var(--panel,#fffdf9); box-shadow:0 12px 60px #0005; }
.mcp-demo-zoom[open] { display:flex; flex-direction:column; }
.mcp-demo-zoom::backdrop { background:#141719b8; }
.mcp-demo-zoom-area { min-height:0; overflow:auto; overscroll-behavior:contain; border-radius:8px; }
.mcp-demo-zoom .mcp-demo-stage { min-width:max(640px,var(--zoom-width)); height:max(var(--zoom-height),clamp(315px,56dvh,550px)); }
.mcp-demo [data-preview-wallpaper-note] { display:block; font:12px/1.4 var(--f-body,system-ui); color:var(--ink-2,#49443b); overflow-wrap:anywhere; }
.mcp-demo-pan { display:none; margin-top:5px; color:var(--ink-2,#4b483f); font:12px/1.4 system-ui,sans-serif; }
@media(max-width:700px),(max-height:540px) { .mcp-demo-pan { display:block; } }
@container (min-width:1050px) {
 .mcp-b-workbench { grid-template-columns:minmax(540px,1.2fr) minmax(0,1fr); }
 .mcp-demo { position:sticky; top:76px; }
}
@container (max-width:390px) { .mcp-demo-sidebar { padding-inline:4px; } .mcp-demo-brand { font-size:12px; } }
@container (max-width:450px) {
 .mcp-demo figcaption { grid-template-columns:minmax(0,1fr) auto; grid-template-areas:"title button" "label label"; row-gap:2px; }
 .mcp-demo figcaption b { grid-area:title; }
 .mcp-demo [data-preview-label] { grid-area:label; }
 .mcp-demo [data-preview-expand] { grid-area:button; }
 .mcp-b-row,.mcp-b-row.is-simple { grid-template-columns:minmax(0,1fr); gap:4px; } .mcp-b-habit { width:100%; } }
@media(max-height:540px) { .mcp-b-workbench .mcp-demo { position:static; } }
`

const mediaUrl = path => new URL('../media/' + path, import.meta.url).href
let catalogRequest
function officialWallpapers() {
  catalogRequest ??= fetch(new URL('../data/catalog.json', import.meta.url), { credentials:'omit' })
    .then(response => {
      if (!response.ok) throw new Error('catalog unavailable')
      return response.json()
    })
    .then(catalog => new Map(catalog.themes.filter(entry => entry.kind === 'official').map(entry => [entry.id, entry])))
    .catch(error => { catalogRequest = null; throw error })
  return catalogRequest
}

export function createBuilderPreview(bi) {
  const labelFor = {
    window: bi('整窗', 'Window'), wallpaper: bi('壁纸', 'Wallpaper'), frame: bi('输入框边框', 'Composer border'),
    particles: bi('环境粒子', 'Particles'), sticker: bi('输入框贴纸', 'Composer sticker'),
    pet: bi('窗口外桌宠', 'Desktop pet'), composer: bi('输入区域', 'Composer'),
  }
  const habitFor = { fall:bi('↓ 飘落','↓ Fall'), rise:bi('↑ 上升','↑ Rise'), float:bi('↔ 悬浮','↔ Float') }
  const el = document.createElement('figure')
  el.className = 'mcp-demo'
  el.dataset.mcpPreview = ''
  // Only fixed UI labels enter this template. Theme names and editable descriptions use textContent.
  el.innerHTML = `<figcaption><b>${bi('部位示意','Theme diagram')}</b><span data-preview-label aria-live="polite"></span>
    <button type="button" class="mcp-demo-action" data-preview-expand aria-haspopup="dialog">${bi('放大查看','Enlarge diagram')}</button></figcaption>
    <div class="mcp-demo-slot"><div class="mcp-demo-stage" aria-hidden="true"><div class="mcp-demo-scene">
      <div class="mcp-demo-window" data-preview-part="window">
        <img class="mcp-demo-wall" data-preview-part="wallpaper" alt="" decoding="async">
        <div class="mcp-demo-particles" data-preview-part="particles"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="mcp-demo-sidebar">
          <span class="mcp-demo-brand">cc-<em>haha</em></span><span>+ ${bi('新建会话','New chat')}</span>
          <span>⌕ ${bi('搜索聊天','Search chats')}</span><span class="mcp-demo-project">${bi('设置','Settings')}</span>
          <div class="mcp-demo-side-frame" data-preview-frame-secondary hidden></div>
        </div>
        <div class="mcp-demo-title"><b></b><span class="mcp-demo-controls">− □ ×</span></div>
        <div class="mcp-demo-home"><div class="mcp-demo-greeting"><span class="mcp-demo-greeting-inner"><span class="mcp-demo-logo">cc-<em>haha</em></span>
          <span class="mcp-demo-greeting-text">${bi('今天想做点什么？','What shall we work on?')}</span></span></div>
          <div class="mcp-demo-composer" data-preview-part="composer">
            <span class="mcp-demo-placeholder">${bi('给 Claude 发消息…','Message Claude…')}</span>
            <span class="mcp-demo-tools"><span>+</span><span class="mcp-demo-send">↑</span></span>
            <div class="mcp-demo-frame" data-preview-part="frame"></div>
            <img class="mcp-demo-sticker" data-preview-part="sticker" alt="" decoding="async">
          </div>
        </div>
      </div>
      <img class="mcp-demo-pet" data-preview-part="pet" alt="" decoding="async">
      <span class="mcp-demo-marker" data-preview-callout></span>
    </div></div></div><div class="mcp-demo-description"><span data-preview-wallpaper-note role="status" hidden></span><span data-preview-detail></span></div>
    <dialog class="mcp-demo-zoom" data-preview-dialog aria-label="${bi('放大部位示意','Enlarged theme diagram')}">
      <div class="mcp-demo-zoom-head">${bi('部位示意','Theme diagram')}<button class="mcp-demo-action" type="button" data-preview-close autofocus>${bi('关闭','Close')}</button></div>
      <div class="mcp-demo-zoom-area"></div><span class="mcp-demo-pan">${bi('滑动查看全图','Scroll to see the full diagram')}</span>
    </dialog>`
  const find = selector => el.querySelector(selector)
  const parts = Object.fromEntries([...el.querySelectorAll('[data-preview-part]')].map(n => [n.dataset.previewPart, n]))
  const stage = find('.mcp-demo-stage'), slot = find('.mcp-demo-slot'), dialog = find('dialog')
  const area = find('.mcp-demo-zoom-area'), expand = find('[data-preview-expand]')
  const wallNote = find('[data-preview-wallpaper-note]')
  const label = find('[data-preview-label]'), detail = find('[data-preview-detail]'), marker = find('[data-preview-callout]')
  const sideFrame = find('[data-preview-frame-secondary]'), title = find('.mcp-demo-title b')
  const sources = { sticker: mediaUrl('official-vermilion/sticker-1.png'), pet: mediaUrl('official-ink/pet.png') }

  const jump = document.createElement('button')
  jump.type = 'button'
  jump.className = 'mcp-demo-action mcp-b-view-current'
  jump.dataset.previewCurrent = ''
  jump.setAttribute('aria-haspopup', 'dialog')
  jump.hidden = true
  let returnFocus = expand
  function openZoom(trigger) {
    returnFocus = trigger
    const inline = stage.getBoundingClientRect()
    slot.style.height = inline.height + 'px'
    dialog.style.setProperty('--zoom-width', Math.ceil(inline.width * 1.2) + 'px')
    dialog.style.setProperty('--zoom-height', Math.ceil(inline.height * 1.2) + 'px')
    area.append(stage)
    area.after(wallNote)
    dialog.showModal()
    const target = parts[el.dataset.active]
    const visibleTarget = target.hidden ? marker : target
    const box = visibleTarget.getBoundingClientRect()
    const viewport = area.getBoundingClientRect()
    area.scrollLeft += box.left + box.width / 2 - viewport.left - area.clientWidth / 2
    area.scrollTop += box.top + box.height / 2 - viewport.top - area.clientHeight / 2
  }
  expand.onclick = () => openZoom(expand)
  jump.onclick = () => openZoom(jump)
  if (typeof IntersectionObserver === 'function') {
    const visibility = new IntersectionObserver(([entry]) => {
      if (!dialog.open) jump.hidden = entry.intersectionRatio >= 0.5 || entry.boundingClientRect.top > 110
    }, { threshold:[0, 0.5, 1] })
    visibility.observe(slot)
  } else {
    jump.hidden = false
  }
  find('[data-preview-close]').onclick = () => dialog.close()
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation()
  })
  dialog.addEventListener('close', () => {
    slot.append(stage)
    find('.mcp-demo-description').prepend(wallNote)
    slot.style.removeProperty('height')
    returnFocus.focus({ preventScroll:true })
  })

  // Use the same local vector kit that presentation.ts paints on the desktop sidebar and composer.
  let family = null
  function setBuiltinFamily(next) {
    if (family === next) return
    family = next
    if (!next) return
    import('../engine/ornaments.js').then(({ ornamentKit, bandClip }) => {
      if (family !== next) return
      const kit = ornamentKit(next)
      for (const [node, layers, band] of [[parts.frame, kit.composer, kit.composerBand], [sideFrame, kit.sidebar, kit.sidebarBand]]) {
        node.style.clipPath = bandClip(band)
        node.toggleAttribute('data-kit-ready', true)
        node.style.maskImage = layers.map(l => l.image).join(',')
        node.style.maskPosition = layers.map(l => l.position).join(',')
        node.style.maskSize = layers.map(l => l.size).join(',')
        node.style.maskRepeat = layers.map(l => l.repeat ?? 'no-repeat').join(',')
      }
    }).catch(() => { /* The component border remains visible without the optional ornament module. */ })
  }

  let wallpaperKey
  function setWallpaper(status, url, message = '') {
    el.dataset.wallpaperState = status
    parts.wallpaper.hidden = !url
    if (url) {
      if (parts.wallpaper.getAttribute('src') !== url) parts.wallpaper.src = url
    } else {
      parts.wallpaper.removeAttribute('src')
    }
    wallNote.textContent = message
    wallNote.hidden = !message
  }
  function updateWallpaper(enabled, source, example) {
    const key = !enabled ? 'off' : source ? 'source:' + source : 'example:' + example
    if (key === wallpaperKey) return
    wallpaperKey = key
    if (!enabled) return setWallpaper('off', null)
    if (!source) return setWallpaper('sample', mediaUrl(wallpaperExamples[example] + '/background.webp'))
    const unavailable = bi('该来源的壁纸无法在网页预览', 'This source wallpaper is unavailable in the browser')
    if (!/^official-[a-z0-9-]+$/.test(source)) return setWallpaper('unavailable', null, unavailable)
    setWallpaper('loading', null, bi('正在读取来源主题…', 'Loading the source theme…'))
    officialWallpapers().then(entries => {
      // A different preset, source, or checkbox may have been selected during the fetch.
      if (wallpaperKey !== key) return
      const entry = entries.get(source)
      if (!entry) return setWallpaper('unavailable', null, unavailable)
      if (!entry.license?.remix) return setWallpaper('restricted', null, bi('此官方主题未开放二创', 'This official theme does not permit remixing'))
      if (!entry.picture) return setWallpaper('plain', null, bi('来源主题为纯配色，没有壁纸', 'This source is a palette theme without wallpaper'))
      const path = entry.picture.url
      if (!/^media\/official-[a-z0-9-]+\/background\.(webp|png)$/.test(path) || !path.startsWith('media/' + source + '/')) {
        return setWallpaper('unavailable', null, unavailable)
      }
      setWallpaper('inherited', new URL('../' + path, import.meta.url).href)
    }).catch(() => {
      if (wallpaperKey === key) setWallpaper('error', null, bi('来源目录暂时不可用', 'The source catalog is currently unavailable'))
    })
  }

  function update(state, active, example) {
    const frameKind = !state.wantFrame ? 'off' : state.frameDesc.trim() ? 'custom' : 'builtin'
    Object.assign(el.dataset, {active,mode:state.mode,profile:state.profile,habit:state.particleHabit,frameKind})
    const examples = { 'cyber-study':'rain', 'cat-cafe':'fluff', 'bamboo-remix':'leaf' }
    const presetParticles = bi(example.zh.particleDesc, example.en.particleDesc)
    const particleExample = state.particleDesc.trim() === presetParticles ? examples[example.id] : null
    el.dataset.particleExample = particleExample || 'generic'
    title.textContent = state.idea.trim() || bi('新建会话','New chat')
    const enabled = { wallpaper:state.wantBg,frame:state.wantFrame,particles:state.wantParticle,sticker:state.wantSticker,pet:state.wantPet }
    for (const [part, node] of Object.entries(parts)) {
      if (part !== 'wallpaper') node.hidden = enabled[part] === false
      node.toggleAttribute('data-highlighted', part === active)
    }
    const builtin = frameKind === 'builtin'
    sideFrame.hidden = !builtin
    if (!builtin && family) {
      for (const node of [parts.frame, sideFrame]) {
        node.removeAttribute('style')
        node.removeAttribute('data-kit-ready')
      }
    }
    setBuiltinFamily(builtin ? ({ paper:'print', glass:'celestial', vivid:'botanical', neon:'circuit', terminal:'circuit' }[state.profile] || 'deco') : null)
    const from = state.remixFrom.trim()
    updateWallpaper(state.wantBg, from, example.id)
    for (const [part, src] of Object.entries(sources)) {
      if (enabled[part] && parts[part].getAttribute('src') !== src) parts[part].src = src
    }
    const newLabel = labelFor[active] + (enabled[active] === false ? bi(' · 已关闭',' · Off') : '')
    if (label.textContent !== newLabel) label.textContent = newLabel
    marker.textContent = newLabel
    jump.textContent = bi('查看部位 · ', 'View part · ') + newLabel
    const nearComposer = ['frame','sticker','composer'].includes(active)
    const markerParent = nearComposer ? parts.composer : find('.mcp-demo-scene')
    if (marker.parentElement !== markerParent) markerParent.append(marker)
    const descriptions = {
      window: state.idea,
      wallpaper: from ? bi('来源主题','Source theme') + ' · ' + from : state.idea,
      frame: builtin ? bi('内置边饰：输入框和侧栏','Built-in ornaments on the composer and sidebar')
        : bi('九宫格位置示例','Nine-slice placement example') + ' · ' + state.frameDesc,
      particles: [!particleExample && bi('粒子位置示例','Particle placement example'),habitFor[state.particleHabit],state.particleDesc].filter(Boolean).join(' · '),
      sticker: state.stickerDesc || bi('新会话输入框上沿','Top edge of the new-chat composer'),
      pet: [bi('独立浮窗，可拖动','Separate, movable pet window'),state.petDesc].filter(Boolean).join(' · '),
      composer: state.extra || bi('输入区域与消息样式','Message input and chat styling'),
    }
    detail.textContent = enabled[active] === false ? newLabel : descriptions[active]
  }
  return { el, jump, update }
}
