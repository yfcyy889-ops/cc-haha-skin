// A schematic of the theme layers. Image URLs come only from the bundled examples.
const wallpaperExamples = {
  'cyber-study': 'official-rainydesk',
  'cat-cafe': 'official-alpinelodge',
  'coder-terminal': 'official-rainydesk',
  'bamboo-remix': 'official-bamboo',
}

export const previewStyles = `
.mcp-builder { container-type: inline-size; }
.mcp-b-workbench { display: grid; gap: 12px; align-items: start; min-width: 0; }
.mcp-b-fields { display: grid; gap: 10px; min-width: 0; }
.mcp-demo { position: sticky; top: 76px; z-index: 2; margin: 0; min-width: 0; padding: 10px; background: var(--panel,#fffdf8); border: 1px solid var(--line,#d7d1c7); border-radius: 12px; }
.mcp-builder.is-compact .mcp-demo { top: 0; }
.mcp-demo figcaption { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 2px 8px; margin: 0 0 6px; color: var(--ink,#282822); font: 600 12px/1.35 var(--f-body,system-ui); }
.mcp-demo figcaption b { margin:0; color:inherit; font:inherit; }
.mcp-demo [data-preview-label] { color: var(--brass-ink,var(--ink-2,#574635)); font-size: 11px; }
.mcp-demo [data-preview-detail] { display: block; margin-top: 6px; color: var(--ink-2,#544e45); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 12px/1.45 var(--f-body,system-ui); }
.mcp-demo-stage { --desk-accent:#369280; --desk-surface:#f8f2e6; --desk-ink:#292a23; --desk-radius:8px; --desk-ring:#ffca56; position:relative; height: clamp(142px, 25cqi, 210px); isolation:isolate; overflow:hidden; border-radius:8px; background:repeating-linear-gradient(0deg,transparent 0 14px,#80776713 14px 15px),repeating-linear-gradient(90deg,transparent 0 14px,#80776713 14px 15px),#e8e3da; }
.mcp-demo[data-mode=dark] .mcp-demo-stage { --desk-surface:#202b38; --desk-ink:#ecf4fb; background-color:#36414c; }
@media (prefers-color-scheme: dark) {
 .mcp-demo[data-mode=auto] .mcp-demo-stage { --desk-surface:#202b38; --desk-ink:#ecf4fb; background-color:#36414c; }
}
.mcp-demo[data-profile=paper] .mcp-demo-stage { --desk-accent:#a25d30; --desk-radius:3px; }
.mcp-demo[data-profile=glass] .mcp-demo-stage { --desk-accent:#41909b; --desk-radius:13px; }
.mcp-demo[data-profile=vivid] .mcp-demo-stage { --desk-accent:#c45174; --desk-radius:10px; }
.mcp-demo[data-profile=quiet] .mcp-demo-stage { --desk-accent:#697485; --desk-radius:5px; }
.mcp-demo[data-profile=terminal] .mcp-demo-stage { --desk-accent:#3caa71; --desk-radius:0px; }
.mcp-demo[data-profile=neon] .mcp-demo-stage { --desk-accent:#4aafc6; --desk-radius:7px; }
.mcp-demo-scene { position:relative; height:100%; max-width:420px; margin:auto; }
.mcp-demo-window { position:absolute; inset:10px 20% 18px 5%; overflow:hidden; border:1px solid color-mix(in srgb,var(--desk-ink) 48%, transparent); border-radius:var(--desk-radius); background:var(--desk-surface); color:var(--desk-ink); box-shadow:0 4px 12px #151a2330; }
.mcp-demo-title { height:19%; min-height:17px; display:flex; align-items:center; gap:3px; padding-inline:7px; background:var(--desk-surface); border-bottom:1px solid color-mix(in srgb,var(--desk-ink) 18%,transparent); }
.mcp-demo-title i { width:4px; height:4px; border-radius:50%; background:var(--desk-accent); }
.mcp-demo .mcp-demo-title b { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin:0 0 0 4px; color:var(--desk-ink); font:600 10px/1.2 var(--f-body,system-ui); }
.mcp-demo-sidebar { position:absolute; inset:19% 76% 0 0; padding:12% 4% 0; background:color-mix(in srgb,var(--desk-accent) 14%,var(--desk-surface)); }
.mcp-demo-sidebar i { display:block; width:80%; height:3px; margin-bottom:6px; border-radius:2px; background:color-mix(in srgb,var(--desk-ink) 34%,transparent); }
.mcp-demo-sidebar i:first-child { width:52%; background:var(--desk-accent); }
.mcp-demo-chat { position:absolute; inset:19% 0 0 24%; overflow:hidden; background:var(--desk-surface); }
.mcp-demo-wall { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:.82; }
.mcp-demo-bubble,.mcp-demo-composer { position:absolute; background:color-mix(in srgb,var(--desk-surface) 91%,transparent); border:1px solid color-mix(in srgb,var(--desk-ink) 24%,transparent); border-radius:var(--desk-radius); }
.mcp-demo-bubble { top:15%; left:8%; width:43%; height:21%; display:grid; align-content:center; gap:3px; padding-inline:6px; }
.mcp-demo-bubble i,.mcp-demo-composer i { display:block; height:3px; border-radius:2px; background:color-mix(in srgb,var(--desk-ink) 55%,transparent); }
.mcp-demo-bubble i:last-child { width:61%; }
.mcp-demo-composer { bottom:10%; left:7%; right:8%; height:23%; display:flex; align-items:center; justify-content:space-between; padding:0 5px; }
.mcp-demo-composer i { width:42%; }
.mcp-demo .mcp-demo-composer b { display:block; margin:0; height:8px; width:8px; background:var(--desk-accent); border-radius:50%; }
.mcp-demo-frame { pointer-events:none; position:absolute; inset:1px; border:3px double var(--desk-accent); border-radius:inherit; }
.mcp-demo-particles { position:absolute; inset:0; pointer-events:none; }
.mcp-demo-particles i { position:absolute; width:5px; height:5px; border-radius:1px; background:#f5dca6; box-shadow:0 0 2px #3c3326; transform:rotate(45deg); }
.mcp-demo-particles i:nth-child(1) { left:16%; top:42%; }
.mcp-demo-particles i:nth-child(2) { left:47%; top:56%; animation-delay:-.7s; }
.mcp-demo-particles i:nth-child(3) { left:69%; top:29%; animation-delay:-1.2s; }
.mcp-demo-particles i:nth-child(4) { left:83%; top:48%; animation-delay:-1.7s; }
.mcp-demo[data-active=particles] .mcp-demo-particles i { animation: mcp-demo-fall 1.5s ease-in-out infinite alternate; }
.mcp-demo[data-active=particles][data-habit=rise] .mcp-demo-particles i { animation-name:mcp-demo-rise; }
.mcp-demo[data-active=particles][data-habit=float] .mcp-demo-particles i { animation-name:mcp-demo-float; }
@keyframes mcp-demo-fall { to { transform:translate(2px,8px) rotate(45deg); } }
@keyframes mcp-demo-rise { to { transform:translate(2px,-8px) rotate(45deg); } }
@keyframes mcp-demo-float { to { transform:translate(7px,-2px) rotate(65deg); } }
@media(prefers-reduced-motion:reduce) { .mcp-demo[data-active=particles] .mcp-demo-particles i { animation:none; } }
.mcp-demo-sticker { position:absolute; right:9%; bottom:30%; height:30%; max-width:34%; object-fit:contain; filter:drop-shadow(0 1px 2px #17213370); }
.mcp-demo-pet { position:absolute; right:2.5%; bottom:6px; width:13%; height:32%; object-fit:contain; filter:drop-shadow(0 2px 2px #17213365); }
.mcp-demo-window[data-highlighted],.mcp-demo-composer[data-highlighted],.mcp-demo-sticker[data-highlighted],.mcp-demo-pet[data-highlighted] { outline:2px solid var(--desk-ring); outline-offset:1px; box-shadow:0 0 0 4px #333843; }
.mcp-demo-wall[data-highlighted] { opacity:1; outline:3px dashed var(--desk-ring); outline-offset:-5px; }
.mcp-demo-frame[data-highlighted] { border:4px double var(--desk-ring); box-shadow:inset 0 0 0 1px #272b30; }
.mcp-demo-particles[data-highlighted] i { background:#43372b; outline:2px solid var(--desk-ring); outline-offset:2px; }
.mcp-demo [hidden] { display:none !important; }
@container (min-width: 610px) {
 .mcp-b-workbench { grid-template-columns:minmax(225px,.8fr) minmax(0,1.35fr); }
 .mcp-demo-stage { height:180px; }
}
@container (max-width:609px) {
 .mcp-demo-stage { height:clamp(122px,25cqi,158px); }
 .mcp-demo-scene { max-width:380px; }
}
@container (max-width:450px) {
 .mcp-b-row,.mcp-b-row.is-simple { grid-template-columns:minmax(0,1fr); gap:4px; }
 .mcp-b-habit { width:100%; }
}
@media (max-width:1000px) { .mcp-builder:not(.is-compact) .mcp-demo { top:112px; } }
@media (max-height:540px) { .mcp-b-workbench .mcp-demo { position:static; } }
`

export function createBuilderPreview(bi) {
  const labelFor = {
    window: bi('整窗', 'Window'), wallpaper: bi('壁纸', 'Wallpaper'), frame: bi('外框', 'Border'),
    particles: bi('粒子', 'Particles'), sticker: bi('输入框贴纸', 'Composer sticker'),
    pet: bi('窗口外桌宠', 'Desktop pet'), composer: bi('输入框与气泡', 'Composer & bubbles'),
  }
  const habitFor = { fall: bi('↓ 飘落', '↓ Fall'), rise: bi('↑ 上升', '↑ Rise'), float: bi('↔ 悬浮', '↔ Float') }
  const el = document.createElement('figure')
  el.className = 'mcp-demo'
  el.dataset.mcpPreview = ''
  // Only fixed markup is inserted; user-entered descriptions always become text nodes.
  el.innerHTML = `<figcaption><b></b><span data-preview-label aria-live="polite"></span></figcaption>
    <div class="mcp-demo-stage" aria-hidden="true"><div class="mcp-demo-scene">
      <div class="mcp-demo-window" data-preview-part="window">
        <div class="mcp-demo-title"><i></i><i></i><i></i><b></b></div>
        <div class="mcp-demo-sidebar"><i></i><i></i><i></i></div>
        <div class="mcp-demo-chat">
          <img class="mcp-demo-wall" data-preview-part="wallpaper" alt="" decoding="async">
          <div class="mcp-demo-bubble"><i></i><i></i></div>
          <div class="mcp-demo-particles" data-preview-part="particles"><i></i><i></i><i></i><i></i></div>
          <div class="mcp-demo-composer" data-preview-part="composer"><i></i><b></b></div>
          <img class="mcp-demo-sticker" data-preview-part="sticker" alt="" decoding="async">
        </div>
        <div class="mcp-demo-frame" data-preview-part="frame"></div>
      </div>
      <img class="mcp-demo-pet" data-preview-part="pet" alt="" decoding="async">
    </div></div><span data-preview-detail></span>`
  el.querySelector('figcaption b').textContent = bi('部位示意', 'Theme diagram')
  const label = el.querySelector('[data-preview-label]')
  const detail = el.querySelector('[data-preview-detail]')
  const title = el.querySelector('.mcp-demo-title b')
  const parts = Object.fromEntries([...el.querySelectorAll('[data-preview-part]')].map(node => [node.dataset.previewPart, node]))
  const art = (path) => new URL(path, import.meta.url).href
  const sources = {
    sticker: art('../media/official-stardust/sticker-1.png'), pet: art('../media/official-ink/pet.png'),
  }
  function update(state, active, example) {
    el.dataset.active = active
    el.dataset.mode = state.mode
    el.dataset.profile = state.profile
    el.dataset.habit = state.particleHabit
    title.textContent = state.idea.trim() || 'cc-haha'
    const enabled = { wallpaper:state.wantBg, frame:state.wantFrame, particles:state.wantParticle, sticker:state.wantSticker, pet:state.wantPet }
    for (const [part, node] of Object.entries(parts)) {
      node.hidden = enabled[part] === false
      node.toggleAttribute('data-highlighted', part === active)
    }
    const exampleWall = Object.values(wallpaperExamples).includes(state.remixFrom.trim()) ? state.remixFrom.trim() : wallpaperExamples[example]
    sources.wallpaper = art('../assets/thumbs/' + exampleWall + '.webp')
    for (const [part, src] of Object.entries(sources)) {
      if (enabled[part] && parts[part].getAttribute('src') !== src) parts[part].src = src
    }
    const newLabel = labelFor[active] + (enabled[active] === false ? bi(' · 已关闭', ' · Off') : '')
    if (label.textContent !== newLabel) label.textContent = newLabel
    const descriptions = {
      window: state.remixFrom || state.idea,
      wallpaper: state.remixFrom || state.idea,
      frame: state.frameDesc || bi('内置边框花纹', 'Built-in border'),
      particles: [habitFor[state.particleHabit],state.particleDesc].filter(Boolean).join(' · '),
      sticker: state.stickerDesc || bi('贴在输入框边缘', 'On the edge of the composer'),
      pet: state.petDesc || bi('独立于聊天窗口', 'Outside the chat window'),
      composer: state.extra || bi('输入区域与消息气泡', 'Message bubbles and input area'),
    }
    detail.textContent = descriptions[active]
    detail.title = detail.textContent
  }
  return { el, update }
}
