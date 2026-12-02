// The prompt edits a demonstration built with the same renderer as the gallery and Studio.
const presets = {
  'cyber-study': { theme:'official-rainydesk', palette:'official-neonstreet', frame:'rain-circuit', particle:'rain' },
  'cat-cafe': { theme:'official-alpinelodge', palette:'official-gruv', frame:'sky-cafe', particle:'fluff' },
  'coder-terminal': { theme:'official-obsidian' },
  'bamboo-remix': { theme:'official-bamboo', frame:'celadon-bamboo', particle:'leaf' },
}
const asset = path => new URL('../' + path, import.meta.url).href
let catalogPromise
function loadOfficials() {
  catalogPromise ??= fetch(asset('data/catalog.json'), { credentials:'omit' }).then(async response => {
    if (!response.ok) throw new Error('catalog unavailable')
    const catalog = await response.json()
    return new Map(catalog.themes.filter(entry => entry.kind === 'official').map(entry => [entry.id, entry]))
  }).catch(error => { catalogPromise = null; throw error })
  return catalogPromise
}

export const previewStyles = `
.mcp-builder { container-type:inline-size; }
.mcp-b-workbench,.mcp-b-fields { display:grid; gap:12px; min-width:0; align-items:start; }
.mcp-demo { min-width:0; margin:0; padding:12px; color:var(--ink,#25241e); background:var(--panel,#fffdf8); border:1px solid var(--line,#d6d0c5); border-radius:12px; }
.mcp-demo figcaption,.mcp-demo-zoom-head,.mcp-demo-toolbar { display:flex; align-items:center; gap:8px; margin:0 0 8px; font:600 13px/1.4 var(--f-body,system-ui); }
.mcp-demo-toolbar { flex-wrap:wrap; margin:8px 0 0; }
.mcp-demo [data-preview-label] { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.mcp-demo-controls { display:inline-flex; padding:2px; gap:2px; background:var(--well,#eeeae2); border-radius:7px; }
.mcp-demo-action { display:inline-flex; justify-content:center; align-items:center; min-height:29px; padding:4px 9px; color:var(--ink,#292824); border:1px solid var(--line,#c8c2b5); border-radius:5px; background:var(--panel,#fffdf8); font:600 12px/1.4 var(--f-body,system-ui); cursor:pointer; }
.mcp-demo-controls button { min-height:26px; padding:3px 9px; border-color:transparent; background:transparent; }
.mcp-demo-controls button[aria-pressed=true] { background:var(--panel,#fffdf8); color:var(--ink,#292824); border-color:var(--line-2,#a39d91); box-shadow:0 1px 3px #0001; }
.mcp-demo-action:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
.mcp-demo [data-preview-expand],.mcp-demo [data-preview-close],.mcp-demo [data-preview-overview] { margin-inline-start:auto; }
.mcp-demo-description { height:3.1em; margin:6px 0 0; overflow:auto; overscroll-behavior:contain; color:var(--ink-2,#49443b); font:13px/1.5 var(--f-body,system-ui); overflow-wrap:anywhere; }
.mcp-demo-description span { display:block; }
.mcp-demo [hidden] { display:none !important; }
.mcp-demo-stage { position:relative; isolation:isolate; overflow:hidden; width:100%; height:clamp(245px,56cqi,430px); border-radius:8px; background:radial-gradient(ellipse at 75% 38%,#444b54,#272c34 88%); }
.mcp-demo[data-variant=light] .mcp-demo-stage { background:radial-gradient(ellipse at 65% 40%,#f1ece0,#c7c6c1 90%); }
.mcp-demo-world { position:absolute; left:0; top:0; transform-origin:0 0; pointer-events:none; }
.mcp-demo-window { position:relative; }
.mcp-demo [data-preview-wall-outline] { position:absolute; inset:0; z-index:1; box-sizing:border-box; pointer-events:none; border:2px dashed #ffe294; border-radius:6px; box-shadow:inset 0 0 0 1px #52380a,0 0 0 1px #52380a; }
.mcp-demo [data-preview-wall-outline] span { position:absolute; top:3px; left:50%; transform:translateX(-50%); padding:2px 8px; border-radius:4px; background:#ffe294; color:#332407; white-space:nowrap; font:600 12px/1.45 var(--f-body,system-ui); }
.mcp-demo-world [data-preview-part=pet] { display:block; position:absolute; max-width:none; object-fit:contain; }
.mcp-demo .cc .cc-brand b { display:inline; margin:0 auto 0 0; color:var(--cc-t1); font-size:16px; }
.mcp-demo .cc .cc-sess { padding:0; margin:0; }
.mcp-demo .cc .cc-sess li { margin:0; padding:5px 8px 5px 26px; line-height:1.6; color:var(--cc-t1); }
.mcp-demo .cc .cc-home h2 { margin:6px 0 0; color:var(--cc-t1); font:650 26px/1.6 var(--pv-body); }
.mcp-demo .cc .cc-home p { margin:0 0 18px; color:var(--cc-t2); font:14px/1.6 var(--pv-body); }
.mcp-demo .cc .cc-nav a { color:var(--cc-t1); text-decoration:none; }
.mcp-demo[data-active=composer][data-compare=before] .cc .cc-home .cc-comp { background:var(--cc-bg); box-shadow:none; backdrop-filter:none; }
.mcp-b-preview-links { position:sticky; top:calc(var(--site-header-height,68px) + 4px); z-index:3; display:flex; align-items:center; justify-self:end; gap:5px; max-width:100%; padding:3px; border-radius:7px; background:var(--panel,#fffdf8); }
.mcp-b-preview-links button { min-height:32px; }
.mcp-b-preview-links [hidden] { display:none; }
.mcp-b-view-current { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mcp-b-preview-links [data-preview-return-main] { flex:none; }
.mcp-demo[data-view=detail] [data-preview-overview],.mcp-b-preview-links [data-preview-return-main] { border-color:var(--brass,#997239); color:var(--brass-ink,#775520); }
.mcp-builder.is-compact .mcp-b-preview-links { top:3px; }
.mcp-demo-zoom { box-sizing:border-box; width:min(1200px,96vw); max-width:96vw; max-height:94dvh; margin:auto; padding:12px; overflow:auto; border:1px solid var(--line-2,#aaa395); border-radius:12px; color:var(--ink,#282622); background:var(--panel,#fffdf9); box-shadow:0 12px 60px #0005; }
.mcp-demo-zoom[open] { display:flex; flex-direction:column; }
.mcp-demo-zoom::backdrop { background:#11151bc4; }
.mcp-demo-zoom-area { min-height:0; overflow:auto; overscroll-behavior:contain; border-radius:8px; }
.mcp-demo-zoom .mcp-demo-stage { min-width:max(660px,var(--zoom-width)); height:max(var(--zoom-height),clamp(365px,60dvh,640px)); }
.mcp-demo-zoom .mcp-demo-description { flex:none; }
.mcp-demo-zoom [data-preview-magnify] { display:none; }
@media (max-width:720px) {
  .mcp-demo-zoom [data-preview-magnify] { display:inline-flex; margin-inline-start:auto; }
  .mcp-demo-zoom [data-preview-close] { margin-inline-start:0; }
  .mcp-demo-zoom .mcp-demo-toolbar { flex-wrap:wrap; }
  .mcp-demo-zoom:not([data-magnified]) .mcp-demo-stage { min-width:0; height:clamp(185px,65vw,410px); }
}
@container (min-width:1050px) { .mcp-b-workbench { grid-template-columns:minmax(540px,1.2fr) minmax(0,1fr); } .mcp-demo { position:sticky; top:76px; } }
@container (max-width:450px) {
  .mcp-demo-toolbar:lang(en) { display:grid; justify-items:start; gap:4px; }
  .mcp-demo-toolbar:lang(en) [data-preview-overview] { margin-inline-start:0; }
  .mcp-b-row,.mcp-b-row.is-simple { grid-template-columns:minmax(0,1fr); gap:4px; } .mcp-b-habit { width:100%; } }
@media(max-height:540px) { .mcp-b-workbench .mcp-demo { position:static; } }
`

function wallFor(entry, variant) {
  if (!entry?.picture || !entry.layout) return null
  const { fx, fy, zoom, blur, glass, workBlur } = entry.layout
  return { url:asset(entry.picture.url), w:entry.picture.w, h:entry.picture.h, fx, fy, zoom, blur, glass, workBlur, alphas:entry.alphas[variant] }
}

// A single observer releases component-owned observers and system-theme listeners on Studio remount.
const cleanup = new WeakMap()
let removals
function onRemoved(el, release) {
  cleanup.set(el, release)
  removals ??= new MutationObserver(records => {
    for (const record of records) for (const node of record.removedNodes) {
      if (node.nodeType !== 1 || node.isConnected) continue
      if (cleanup.has(node)) cleanup.get(node)()
      for (const child of node.querySelectorAll('[data-mcp-preview]')) cleanup.get(child)?.()
    }
  })
  removals.observe(document.documentElement, { childList:true, subtree:true })
}

export function createBuilderPreview(bi) {
  const labels = {
    window:bi('界面风格','Window style'), wallpaper:bi('壁纸','Wallpaper'), frame:bi('输入框边框','Composer border'),
    particles:bi('环境粒子','Particles'), sticker:bi('输入框贴纸','Composer sticker'), pet:bi('窗口外桌宠','Desktop pet'),
    composer:bi('输入区域','Composer'),
  }
  const switches = { wallpaper:'wantBg', frame:'wantFrame', particles:'wantParticle', sticker:'wantSticker', pet:'wantPet' }
  const choices = {
    wallpaper:[bi('无壁纸','No wallpaper'),bi('带壁纸','With wallpaper')],
    frame:[bi('无边框','No border'),bi('带边框','With border')],
    particles:[bi('无粒子','No particles'),bi('带粒子','With particles')],
    sticker:[bi('无贴纸','No sticker'),bi('带贴纸','With sticker')],
    pet:[bi('无桌宠','No pet'),bi('带桌宠','With pet')],
    composer:[bi('纯色表面','Solid surface'),bi('主题表面','Theme surface')],
    window:[bi('基础风格','Base style'),bi('当前风格','Chosen style')],
  }
  const el = document.createElement('figure')
  el.className = 'mcp-demo'
  el.dataset.mcpPreview = ''
  el.tabIndex = -1
  el.innerHTML = `<figcaption><span data-preview-label aria-live="polite"></span><button type="button" class="mcp-demo-action" data-preview-expand aria-haspopup="dialog">${bi('放大查看','Enlarge')}</button></figcaption>
    <div class="mcp-demo-inline"><div class="mcp-demo-stage" data-preview-camera><div class="mcp-demo-world" data-preview-world>
        <div class="mcp-demo-window" data-preview-part="window"><div data-preview-wall-outline aria-hidden="true" hidden><span>${bi('壁纸范围','Wallpaper area')}</span></div></div><img data-preview-part="pet" alt="" hidden>
      </div></div>
      <div class="mcp-demo-toolbar"><div class="mcp-demo-controls" role="group" aria-label="${bi('对比当前部位','Compare this part')}">
        <button type="button" class="mcp-demo-action" data-preview-compare="before">${bi('修改前','Before')}</button>
        <button type="button" class="mcp-demo-action" data-preview-compare="after">${bi('修改后','After')}</button></div>
        <button type="button" class="mcp-demo-action" data-preview-overview></button></div>
      <div class="mcp-demo-description"><span data-preview-wallpaper-note role="status" hidden></span><span data-preview-detail></span></div></div>
    <dialog class="mcp-demo-zoom" data-preview-dialog aria-label="${bi('主题效果预览','Theme preview')}">
      <div class="mcp-demo-zoom-head"><span data-preview-dialog-title></span><button class="mcp-demo-action" type="button" data-preview-magnify></button><button class="mcp-demo-action" type="button" data-preview-close autofocus>${bi('关闭','Close')}</button></div>
      <div class="mcp-demo-zoom-area"></div></dialog>`
  const find = selector => el.querySelector(selector)
  const inline = find('.mcp-demo-inline'), toolbar = find('.mcp-demo-toolbar'), camera = find('[data-preview-camera]')
  const world = find('[data-preview-world]'), host = find('[data-preview-part=window]'), pet = find('[data-preview-part=pet]')
  const wallOutline = find('[data-preview-wall-outline]')
  const description = find('.mcp-demo-description'), note = find('[data-preview-wallpaper-note]'), detail = find('[data-preview-detail]')
  const overview = find('[data-preview-overview]'), expand = find('[data-preview-expand]'), dialog = find('dialog'), area = find('.mcp-demo-zoom-area')
  const buttons = [...el.querySelectorAll('[data-preview-compare]')]
  const jump = document.createElement('button')
  jump.type = 'button'
  jump.className = 'mcp-demo-action mcp-b-view-current'
  jump.dataset.previewCurrent = ''
  jump.setAttribute('aria-haspopup','dialog')
  jump.hidden = true
  const returnMain = document.createElement('button')
  returnMain.type = 'button'
  returnMain.className = 'mcp-demo-action'
  returnMain.dataset.previewReturnMain = ''
  const fieldLinks = document.createElement('div')
  fieldLinks.className = 'mcp-b-preview-links'
  fieldLinks.append(returnMain, jump)

  let state, example, active = 'frame', view = 'overview', compare = 'after', returnFocus
  let engine, entries, cc, composer, loading, disposed = false, inSight = false
  let paintKey, cameraKey, focusBox, lastExample, lastState, windowField = 'style'
  const media = window.matchMedia('(prefers-color-scheme:dark)')
  function variantFor(s) { return s.mode === 'auto' ? media.matches ? 'dark' : 'light' : s.mode }
  function displayed(part) {
    return active === part ? compare === 'after' : state[switches[part]]
  }

  function setCopy() {
    const enabled = state[switches[active]]
    const names = [labels[active], enabled === false ? bi('表单已关闭','Off in form') : ''].filter(Boolean).join(' · ')
    const heading = view === 'overview' ? bi('主题主视图','Main theme view') : names
    find('[data-preview-label]').textContent = heading
    find('[data-preview-dialog-title]').textContent = heading
    jump.textContent = bi('查看部位 · ','View part · ') + names
    const mainLabel = bi('返回主视图','Back to main view')
    returnMain.textContent = view === 'detail' ? mainLabel : bi('查看主视图','Show main view')
    overview.textContent = view === 'detail' ? mainLabel : bi('查看部位特写','Detail view')
    let pair = choices[active]
    if (active === 'window' && windowField === 'mode') {
      const dark = bi('深色','Dark'), light = bi('浅色','Light')
      pair = variantFor(state) === 'dark' ? [light, dark] : [dark, light]
    }
    buttons.forEach((button, i) => {
      button.textContent = pair[i]
      button.setAttribute('aria-pressed', String(compare === button.dataset.previewCompare))
    })
    Object.assign(el.dataset, { active, view, compare, mode:state.mode, profile:state.profile, habit:state.particleHabit, variant:variantFor(state) })
    const descriptions = {
      frame: state.frameDesc.trim() ? bi('九宫格效果样例，绘在输入框四边。','Sample nine-slice artwork on the four composer edges.') : bi('内置纹样装饰输入框和侧栏。','Built-in ornaments on the composer and sidebar.'),
      particles: bi('粒子效果样例','Sample particles') + ' · ' + ({fall:bi('飘落','Fall'), rise:bi('上升','Rise'), float:bi('悬浮','Float')})[state.particleHabit],
      wallpaper: state.wallpaperDesc?.trim() ? bi('图中为壁纸样例。自定义画面描述已写入 MCP 指令。','Sample wallpaper. Your wallpaper description is in the MCP prompt.') : state.remixFrom.trim() ? bi('来源主题','Source theme') + ' · ' + state.remixFrom.trim() : bi('官方壁纸效果样例','Official wallpaper sample'),
      sticker:bi('贴纸效果样例，在新会话输入框的右上沿。','Sample sticker at the top-right edge of the new-chat composer.'),
      pet:bi('桌宠效果样例，位于单独的可拖动浮窗。','Sample pet in its own movable desktop window.'),
      window:windowField === 'mode' ? bi('同一主题的明暗对比。','Light and dark versions of the same theme.') : bi('界面风格样例，对比基础样式与当前风格。','Compare the base interface with the selected style sample.'),
      composer:bi('输入区材质样例；文字要求保留在指令里。','Composer surface sample. Your written requests are included in the prompt.'),
    }
    const trial = typeof enabled === 'boolean' && enabled !== displayed(active)
      ? bi('仅切换对照，表单设定保持不变。','This comparison only changes the preview.') : ''
    detail.textContent = view === 'overview' && enabled === false && compare === 'before'
      ? bi('当前全览已移除','Full preview without ') + labels[active] + bi('。','.')
      : [descriptions[active], trial].filter(Boolean).join(' ')
  }

  function repaint() {
    if (!cc || disposed) return
    const demo = presets[example.id]
    const from = state.remixFrom.trim()
    const source = from ? entries.get(from) : null
    const allowed = source?.license?.remix
    const sample = entries.get(demo.theme)
    const entry = allowed ? source : demo.palette ? entries.get(demo.palette) : sample
    const original = compare === 'before' && active === 'window'
    const chosenVariant = variantFor(state)
    const variant = original && windowField === 'mode' ? chosenVariant === 'dark' ? 'light' : 'dark' : chosenVariant
    el.dataset.variant = variant
    const chosenProfile = state.profile === 'auto' ? entry.style?.profile : state.profile
    const profile = original && windowField !== 'mode' ? null : chosenProfile
    const customWallpaper = Boolean(state.wallpaperDesc?.trim())
    const inheritWallpaper = Boolean(from) && !customWallpaper
    const sampleWall = customWallpaper && !sample.picture ? entries.get('official-rainydesk') : sample
    const wallEntry = inheritWallpaper ? allowed ? source : null : sampleWall
    const showWall = displayed('wallpaper')
    const wall = showWall ? wallFor(wallEntry, variant) : null
    const wallState = !showWall ? 'off' : inheritWallpaper && !source ? 'unavailable' : inheritWallpaper && !allowed ? 'restricted' : !wall ? 'plain' : inheritWallpaper ? 'inherited' : 'sample'
    const message = {
      unavailable:bi('该来源的壁纸无法在网页预览','This source wallpaper is unavailable in the browser'),
      restricted:bi('此官方主题未开放二创','This official theme does not permit remixing'),
      plain:bi('该主题为纯配色，没有壁纸','This palette theme has no wallpaper'),
    }[wallState]
    el.dataset.wallpaperState = wallState
    wallOutline.hidden = active !== 'wallpaper' || view !== 'detail' || !wall
    note.textContent = message || ''
    note.hidden = !message
    const frameKind = displayed('frame') ? state.frameDesc.trim() ? 'custom' : 'builtin' : 'off'
    const family = { neon:'circuit', terminal:'circuit', paper:'print', glass:'celestial', vivid:'botanical' }[chosenProfile] || 'deco'
    const presentation = { ...entry.presentation, frame:frameKind === 'off' ? 'none' : frameKind === 'builtin' ? family : 'custom' }
    if (frameKind === 'custom') Object.assign(presentation, { frameImage:'frame.png', frameSlice:[48,48,48,48], ornamentStrength:1 })
    const frameImageUrl = frameKind === 'custom' ? asset('assets/mcp-preview/frame-' + (demo.frame || 'rain-circuit') + '.png') : null
    const sprite = state.particleDesc.trim() && state.particleDesc.trim() === bi(example.zh.particleDesc, example.en.particleDesc) ? demo.particle : null
    const spriteUrl = sprite ? asset('assets/mcp-preview/particle-' + sprite + '.png') : asset(entries.get('official-vermilion').effects.particles.spriteUrl)
    const particles = displayed('particles') && (inSight || dialog.open) ? {
      kind:'custom', sprite:'particle.png', habit:state.particleHabit, spriteUrl,
      where:'home', density:.46, speed:.48, size:sprite === 'rain' ? .46 : .6, opacity:.9,
    } : null
    const coffee = example.id === 'cat-cafe'
    const sampleSticker = entries.get('official-vermilion').stickers.find(s => s.anchor === 'composer')
    const catSticker = coffee && state.stickerDesc.trim() === bi(example.zh.stickerDesc, example.en.stickerDesc)
    const sticker = catSticker ? { ...sampleSticker, size:144, x:0, y:8, url:asset('assets/mcp-preview/sticker-cafe-tabby.png') }
      : { ...sampleSticker, url:asset(sampleSticker.url) }
    const stickers = displayed('sticker') ? [sticker] : []
    const catPet = coffee && state.petDesc.trim() === bi(example.zh.petDesc, example.en.petDesc)
    const petUrl = asset(catPet ? 'assets/mcp-preview/pet-cafe-tabby.png' : entries.get('official-ink').pet.url)
    pet.hidden = !displayed('pet')
    if (!pet.hidden && pet.src !== petUrl) pet.src = petUrl
    Object.assign(el.dataset, { frameKind, particleExample:sprite || 'generic' })
    const style = { ...entry.style, profile, customize:{ ...entry.style?.customize, surface:true, effects:true, stickers:true } }
    const options = { variant, wall, radius:entry.radius, style, syntax:entry.syntax?.[variant], presentation, frameImageUrl, effects:{particles,motion:null}, stickers }
    const key = entry.id + JSON.stringify(options)
    if (paintKey !== key) {
      engine.paintPreview(cc, entry.tokens[variant], options)
      paintKey = key
    }
    aim()
  }

  // Measure the renderer's actual composer in native window pixels. Keep this rectangle
  // unchanged when switching Before/After, including when the decoration disappears.
  function aim() {
    if (!cc || !camera.clientWidth) return
    const {W,H} = engine
    const width = camera.clientWidth, height = camera.clientHeight
    const fit = engine.fitPreview(cc, camera)
    const rect = cc.getBoundingClientRect(), comp = composer.getBoundingClientRect()
    if (!rect.width || !comp.width) return
    const x = (comp.left - rect.left) * W / rect.width, y = (comp.top - rect.top) * H / rect.height
    const w = comp.width * W / rect.width, h = comp.height * H / rect.height
    const petX = W + 20, petY = H - 161, petW = 134, petH = 111
    Object.assign(pet.style, { left:(petX*fit)+'px', top:(petY*fit)+'px', width:(petW*fit)+'px', height:(petH*fit)+'px' })
    Object.assign(host.style, { width:(W*fit)+'px', height:(H*fit)+'px' })
    const key = [view, active, example.id, state.profile, state.mode, state.wantPet, state.remixFrom].join('|')
    if (cameraKey !== key) {
      const outside = state.wantPet || active === 'pet'
      focusBox = [-8,-8,W+(outside ? 181 : 16),H+16]
      if (view === 'detail') {
        if (active === 'frame' || active === 'composer') focusBox = [x-22, y-64, w+44, h+128]
        if (active === 'sticker') focusBox = [x+w-328, y-132, 410, 235]
        if (active === 'pet') focusBox = [W-180, petY-78, 419, 258]
        if (active === 'particles') focusBox = [373, 65, 762, 450]
        // The wallpaper extends under all panels and is clipped by the window.
        if (active === 'wallpaper') focusBox = [-12,-12,W+24,H+24]
        if (active === 'window') focusBox = [0,0,W,H]
      }
      cameraKey = key
    }
    const [left,top,fw,fh] = focusBox
    const scale = Math.min(width/fw, height/fh)
    const tx = (width - fw*scale)/2 - left*scale, ty = (height - fh*scale)/2 - top*scale
    world.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale/fit + ')'
    world.dataset.scale = scale.toFixed(4)
    world.dataset.focusBox = focusBox.map(Math.round).join(',')
  }

  function start() {
    if (loading || disposed) return
    loading = Promise.all([import('./preview.js'), loadOfficials()]).then(([module, catalog]) => {
      if (disposed || !el.isConnected) return
      engine = module
      entries = catalog
      cc = engine.mountPreview(host,{scene:'home',label:bi('cc-haha 新会话效果预览','Preview of a new cc-haha chat')})
      composer = cc.querySelector('.cc-home .cc-comp')
      composer.dataset.previewPart = 'composer'
      cc.querySelector('.cc-wall').dataset.previewPart = 'wallpaper'
      cc.querySelector('.cc-fx').dataset.previewPart = 'particles'
      cc.querySelector('.cc-stk-front').dataset.previewPart = 'sticker'
      repaint()
      el.dataset.previewReady = 'true'
    }).catch(() => {
      if (disposed) return
      el.dataset.previewReady = 'error'
      el.dataset.wallpaperState = 'error'
      note.hidden = false
      note.textContent = bi('无法载入本地效果预览。','The local theme preview could not load.')
    })
  }

  function update(next, part, preset, inspect = false, field) {
    const changedField = Boolean(field && field !== windowField)
    if (field) windowField = field
    const changedPreset = lastExample !== preset || inspect === 'preset'
    const changedState = lastState !== JSON.stringify(next)
    if (changedPreset || changedState || changedField || part !== active) compare = next[switches[part]] === false ? 'before' : 'after'
    if (changedPreset || next[switches[part]] === false) view = 'overview'
    else if (part !== active || inspect) view = 'detail'
    active = part
    example = lastExample = preset
    state = next
    lastState = JSON.stringify(next)
    setCopy()
    repaint()
  }
  for (const button of buttons) button.onclick = () => {
    compare = button.dataset.previewCompare
    setCopy()
    repaint()
  }
  function showMainView() {
    view = 'overview'
    compare = state[switches[active]] === false ? 'before' : 'after'
    if (dialog.open) setMagnified(false)
    setCopy()
    repaint()
  }
  overview.onclick = () => {
    if (view === 'detail') return showMainView()
    view = 'detail'
    setCopy()
    repaint()
  }
  returnMain.onclick = () => {
    showMainView()
    el.focus({preventScroll:true})
    camera.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'})
  }
  function centerZoom() {
    area.scrollLeft = Math.max(0,(camera.clientWidth-area.clientWidth)/2)
    area.scrollTop = Math.max(0,(camera.clientHeight-area.clientHeight)/2)
  }
  const magnify = find('[data-preview-magnify]')
  function setMagnified(value) {
    dialog.toggleAttribute('data-magnified', value)
    magnify.textContent = value ? bi('适合屏宽','Fit to width') : bi('放大细节','Zoom in')
  }
  magnify.onclick = () => {
    setMagnified(!dialog.hasAttribute('data-magnified'))
    aim()
    centerZoom()
  }
  function openZoom(trigger) {
    setMagnified(false)
    returnFocus = trigger
    inline.style.height = inline.offsetHeight + 'px'
    dialog.style.setProperty('--zoom-width', Math.ceil(camera.clientWidth*1.2)+'px')
    dialog.style.setProperty('--zoom-height', Math.ceil(camera.clientHeight*1.2)+'px')
    area.before(toolbar)
    area.append(camera)
    area.after(description)
    dialog.showModal()
    start()
    repaint()
    centerZoom()
  }
  expand.onclick = () => openZoom(expand)
  jump.onclick = () => openZoom(jump)
  find('[data-preview-close]').onclick = () => dialog.close()
  dialog.addEventListener('keydown', e => { if (e.key === 'Escape') e.stopPropagation() })
  dialog.addEventListener('close', () => {
    inline.append(camera, toolbar, description)
    inline.style.removeProperty('height')
    repaint()
    returnFocus?.focus({preventScroll:true})
  })
  const resize = new ResizeObserver(() => { aim(); if (dialog.open) centerZoom() })
  resize.observe(camera)
  const visibility = new IntersectionObserver(([entry]) => {
    inSight = entry.isIntersecting
    if (!dialog.open) jump.hidden = entry.intersectionRatio >= .5 || entry.boundingClientRect.top > 110
    if (inSight) start()
    repaint()
  },{threshold:[0,.5,1]})
  visibility.observe(camera)
  const systemTheme = () => { if (state.mode === 'auto') { setCopy(); repaint() } }
  media.addEventListener('change', systemTheme)
  onRemoved(el, () => {
    disposed = true
    cleanup.delete(el)
    resize.disconnect()
    visibility.disconnect()
    media.removeEventListener('change',systemTheme)
    if (cc) engine.destroyPreview(cc)
  })
  return {el,fieldLinks,update}
}
