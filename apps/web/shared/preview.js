/**
 * The cc-haha preview shared by the site and the studio: a 1200×760 drawing of
 * the cc-haha window (v0.7.3 layout) whose every colour is a --cc-* variable.
 * It shows what a theme does to the variables cc-haha really has; it is not
 * cc-haha itself, and the site labels it as a mock wherever it appears.
 *
 * With a background picture it lets the picture through where, and as much as,
 * the cc-haha-skin manager does on the real cc-haha: each region by its own
 * amount, floored where there is text (see previewRegions and the engine's
 * buildSkinCss), frosted glass behind the translucent parts, the picture a
 * little softer while a conversation is open.
 */

import { LANG, t, translatePage } from './i18n.js'
// Source imports also support the engine's Node-only consistency checks.
const { applyUiProfile, profileCss } = await import(typeof window === 'undefined' ? '../../../packages/engine/src/profiles.ts' : '../engine/profiles.js')
const { parseSkinStyle } = await import(typeof window === 'undefined' ? '../../../packages/engine/src/style.ts' : '../engine/style.js')
const { parsePresentation, presentationForProfile, buildPresentationCss } = await import(typeof window === 'undefined' ? '../../../packages/engine/src/presentation.ts' : '../engine/presentation.js')
const { buildCompositionCss } = await import(typeof window === 'undefined' ? '../../../packages/engine/src/composition.ts' : '../engine/composition.js')
const { compileComponentCss } = await import(typeof window === 'undefined' ? '../../../packages/engine/src/component-css.ts' : '../engine/component-css.js')
const { analyzeBackgroundFocus } = await import(typeof window === 'undefined' ? '../../../packages/engine/src/background-focus.ts' : '../engine/background-focus.js')

export const W = 1200
export const H = 760
/** The wallpaper overhangs the window by this much, so blur never shows an edge. */
export const PAD = 40
export const SCENES = [['home', '新会话'], ['chat', '会话'], ['review', '审阅']]

const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" data-cc-sprite>
  <symbol id="cc-i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
  <symbol id="cc-i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></symbol>
  <symbol id="cc-i-grid" viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></symbol>
  <symbol id="cc-i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></symbol>
  <symbol id="cc-i-refresh" viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2-4.9M19 4v4h-4"/></symbol>
  <symbol id="cc-i-list" viewBox="0 0 24 24"><path d="M4 7h16M7 12h10M10 17h4"/></symbol>
  <symbol id="cc-i-folder" viewBox="0 0 24 24"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></symbol>
  <symbol id="cc-i-branch" viewBox="0 0 24 24"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-8 3-12 8"/></symbol>
  <symbol id="cc-i-bell" viewBox="0 0 24 24"><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4"/></symbol>
  <symbol id="cc-i-repo" viewBox="0 0 24 24"><path d="M6 4h11a1 1 0 0 1 1 1v15H8a2 2 0 0 1-2-2zM6 18a2 2 0 0 1 2-2h10"/></symbol>
  <symbol id="cc-i-left" viewBox="0 0 24 24"><path d="M14 6l-6 6 6 6"/></symbol>
  <symbol id="cc-i-down" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></symbol>
  <symbol id="cc-i-sliders" viewBox="0 0 24 24"><path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/></symbol>
  <symbol id="cc-i-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 0 1 1-1h9"/></symbol>
  <symbol id="cc-i-up" viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></symbol>
  <symbol id="cc-i-panel" viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M15 5v14"/></symbol>
  <symbol id="cc-i-help" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M10 10a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.6M12 16.5v.01"/></symbol>
  <symbol id="cc-i-tri" viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/></symbol>
</svg>`

const MARKUP = `<div class="cc-wall"></div><canvas class="cc-fx" width="1200" height="760" aria-hidden="true"></canvas><div class="cc-stk-back" aria-hidden="true"></div><div class="cc-stk-front" aria-hidden="true"></div>
<aside class="cc-side">
  <div class="cc-tl"><i></i><i></i><i></i></div>
  <div class="cc-brand"><b>cc-<em>haha</em></b><svg><use href="#cc-i-bell"/></svg><svg><use href="#cc-i-repo"/></svg><svg><use href="#cc-i-left"/></svg></div>
  <nav class="cc-nav"><a><svg><use href="#cc-i-plus"/></svg>新建会话</a><a><svg><use href="#cc-i-clock"/></svg>定时任务</a><a><svg><use href="#cc-i-grid"/></svg>技能·连接器</a></nav>
  <div class="cc-searchrow"><div class="cc-search"><svg><use href="#cc-i-search"/></svg>搜索聊天<kbd>⌘K</kbd></div></div>
  <div class="cc-label">项目</div>
  <div class="cc-proj"><svg><use href="#cc-i-folder"/></svg>cc-haha-skin</div>
  <ul class="cc-sess">
    <li><span>主题包格式草案</span><svg style="width:12px;height:12px;color:var(--cc-t3)"><use href="#cc-i-branch"/></svg><time>12 分钟前</time></li>
    <li data-for="chat"><span>把主题导入做成三步</span><time>4 分钟前</time></li>
    <li data-for="review"><span>审阅：主题导入校验</span><svg class="tri"><use href="#cc-i-tri"/></svg><time>刚刚</time></li>
    <li><span>配色生成器单测</span><time>1 小时前</time></li>
    <li><span>可读性检查规则</span><time>3 小时前</time></li>
  </ul>
  <div class="cc-more">展开显示</div>
  <div class="cc-proj"><svg><use href="#cc-i-folder"/></svg>tmp</div>
  <ul class="cc-sess">
    <li><span>整理 README 截图</span><time>2 天前</time></li>
    <li><span>修复拖拽导入</span><time>3 天前</time></li>
    <li><span>hello</span><time>4 天前</time></li>
  </ul>
  <div class="cc-settings"><svg><use href="#cc-i-sliders"/></svg>设置<span class="cc-ver">v0.9.0</span></div>
</aside>
<main class="cc-main">
  <div class="cc-tabs">
    <span class="cc-tab">主题包格式草案</span>
    <span class="cc-tab" data-for="chat">把主题导入做成三步</span>
    <span class="cc-tab" data-for="review">审阅：主题导入校验</span>
    <span class="sp"></span><span class="cc-ic"><svg><use href="#cc-i-panel"/></svg></span>
  </div>

  <section class="cc-scene" data-scene="home">
    <div class="cc-home">
      <div class="cc-home-mark">cc-<em>haha</em></div>
      <h2>今天想做点什么？</h2>
      <p>Claude 可以读取项目、修改代码并运行命令。</p>
      <div class="cc-comp"><div class="cc-ph">随便问点什么...</div><div class="cc-tool"><span class="cc-round"><svg><use href="#cc-i-plus"/></svg></span><span class="cc-pill"><i class="dot ok"></i>询问权限<svg><use href="#cc-i-down"/></svg></span><span class="cc-pill"><svg><use href="#cc-i-folder"/></svg>cc-haha-skin<svg><use href="#cc-i-down"/></svg></span><span class="sp"></span><span class="cc-model">sonnet · 最大</span><span class="cc-send"><svg><use href="#cc-i-up"/></svg></span></div></div>
      <div class="cc-sugs"><span><svg><use href="#cc-i-search"/></svg>解释这个仓库的结构</span><span><svg><use href="#cc-i-help"/></svg>修复失败的测试</span><span><svg><use href="#cc-i-copy"/></svg>审查未提交的改动</span><span><svg><use href="#cc-i-branch"/></svg>写一个新功能</span></div>
    </div>
  </section>

  <section class="cc-scene" data-scene="chat">
    <header class="cc-head"><div><h3>把主题导入做成三步</h3><p>1.2m tokens（含缓存） · 最后更新 4 分钟前 · 86 条消息</p></div><span class="cc-ic"><svg><use href="#cc-i-help"/></svg></span></header>
    <div class="cc-flow"><div class="cc-col">
      <div class="cc-run"><span>执行了 3 条命令，思考</span><span>35s</span></div>
      <div class="cc-think">已思考　用户想把导入缩短到三步。先看桌宠导入现有的校验，再决定主题要复用哪些。</div>
      <div class="cc-md">
        <p>桌宠导入已经有一套现成的校验，主题可以直接照着做：</p>
        <ol><li>读取 <code>manifest.json</code>，确认格式版本</li><li>检查图片尺寸和字节上限，拒绝符号链接</li><li>写入 <code>~/.claude/cc-haha/themes/</code>，和内置主题并列</li></ol>
        <p>参考实现见 <a>electron/services/pets.ts</a>，改动只涉及外观层。</p>
      </div>
      <div class="cc-chips"><span class="cc-chip ok">测试 128 项通过</span><span class="cc-chip wn">2 个警告</span><span class="cc-chip er">1 项失败</span><span class="cc-chip info">已同步到分支</span><span class="cc-chip ac">主题</span></div>
      <div class="cc-code"><div class="cc-code-h"><span>CODE</span><span class="dim">8 lines</span><span class="cp">Copy</span></div><pre><span class="k">const</span> root = <span class="k">await</span> <span class="f">ensureThemesRoot</span>()
<span class="k">for</span> (<span class="k">const</span> entry <span class="k">of</span> <span class="k">await</span> <span class="f">readdir</span>(root)) {
  <span class="k">if</span> (entry.<span class="f">isSymbolicLink</span>()) <span class="k">continue</span>  <span class="c">// 拒绝链接</span>
  <span class="k">const</span> manifest = <span class="k">await</span> <span class="f">readManifest</span>(entry)
  <span class="k">if</span> (manifest.formatVersion !== <span class="s">1</span>) skipped.<span class="f">push</span>(entry.name)
}</pre></div>
      <div class="cc-foot"><svg><use href="#cc-i-copy"/></svg><svg><use href="#cc-i-branch"/></svg><span>10月13日 14:20 · 耗时 1 分 12 秒</span></div>
      <div class="cc-user">好，再加一个导入前的预览确认，别直接生效。</div>
    </div></div>
    <div class="cc-comp"><div class="cc-ph">让 Claude 编辑、调试或解释代码…</div><div class="cc-tool"><span class="cc-round"><svg><use href="#cc-i-plus"/></svg></span><span class="cc-pill"><i class="dot"></i>跳过<svg><use href="#cc-i-down"/></svg></span><span class="cc-pill"><svg><use href="#cc-i-repo"/></svg>cc-haha-skin<i class="sep"></i>main</span><span class="sp"></span><span class="cc-model">sonnet · 最大</span><span class="cc-send"><svg><use href="#cc-i-up"/></svg></span></div></div>
  </section>

  <section class="cc-scene" data-scene="review">
    <header class="cc-head"><div><h3>审阅：主题导入校验</h3><p>electron/services/themes.ts · 2 个文件 · +18 −4</p></div><span class="cc-ic"><svg><use href="#cc-i-help"/></svg></span></header>
    <div class="cc-flow"><div class="cc-col">
      <div class="cc-chips"><span class="cc-chip teal">审阅员 Agent</span><span class="cc-think" style="font-style:normal">正在检查 2 个文件，发现 1 处需要你确认</span></div>
      <div class="cc-diff">
        <div class="cc-diff-h"><span>electron/services/themes.ts</span><span class="a">+18</span><span class="d">−4</span></div>
        <div class="cc-dl"><span class="g">41</span><span></span><span>export async function importTheme(zipPath: string) {</span></div>
        <div class="cc-dl del"><span class="g">42</span><span>−</span><span>  const files = await <i>unzip</i>(zipPath)</span></div>
        <div class="cc-dl add"><span class="g">42</span><span>+</span><span>  const files = await <i>unzipSafely</i>(zipPath, <i>LIMITS</i>)</span></div>
        <div class="cc-dl"><span class="g">43</span><span></span><span>  const manifest = parseManifest(files)</span></div>
        <div class="cc-dl add"><span class="g">44</span><span>+</span><span>  await verifyHashes(manifest, files)</span></div>
        <div class="cc-dl add"><span class="g">45</span><span>+</span><span>  if (!(await confirmPreview(manifest))) return</span></div>
        <div class="cc-dl mark"><span class="g">46</span><span></span><span>  return install(manifest, files)</span></div>
      </div>
      <div class="cc-perm">
        <div class="cc-perm-h"><svg class="tri"><use href="#cc-i-tri"/></svg><b>Claude 想运行一条命令</b><span class="dim">需要你确认</span></div>
        <pre>bun run verify --lane theme</pre>
        <div class="acts"><span class="p">允许</span><span class="s">本次会话都允许</span><span class="o">拒绝</span></div>
      </div>
      <div class="cc-heat"><span>本周活动</span><span class="cells"></span></div>
    </div></div>
    <div class="cc-comp"><div class="cc-ph">回复审阅员，或输入 / 调用技能…</div><div class="cc-tool"><span class="cc-round"><svg><use href="#cc-i-plus"/></svg></span><span class="cc-pill"><i class="dot"></i>跳过<svg><use href="#cc-i-down"/></svg></span><span class="cc-pill"><svg><use href="#cc-i-repo"/></svg>cc-haha-skin<i class="sep"></i>theme-import</span><span class="sp"></span><span class="cc-model">sonnet · 最大</span><span class="cc-send"><svg><use href="#cc-i-up"/></svg></span></div></div>
  </section>
</main>`

const HEAT = [0, 1, 0, 2, 3, 1, 0, 4, 2, 1, 3, 0, 2, 4, 3, 1, 0, 0, 2, 1, 3, 4, 2, 0, 1, 2]

/** The window's text in the page's language, worked out once. */
let markup = null
function localMarkup(doc) {
  if (markup) return markup
  if (LANG !== 'en') return (markup = MARKUP)
  const box = doc.createElement('div')
  box.innerHTML = MARKUP
  translatePage(box)
  return (markup = box.innerHTML)
}

function ensureSprite(doc) {
  if (doc.querySelector('[data-cc-sprite]')) return
  doc.body.insertAdjacentHTML('afterbegin', SPRITE)
}

/**
 * Put a preview into `host` and return its root element. `mini` previews are
 * thumbnails: inert, no transitions, hidden from assistive technology.
 */
export function mountPreview(host, { scene = 'chat', mini = false, label = t('cc-haha 界面示意') } = {}) {
  ensureSprite(host.ownerDocument)
  const cc = host.ownerDocument.createElement('div')
  cc.className = 'cc' + (mini ? ' cc-mini' : '')
  cc.dataset.scene = scene
  if (mini) { cc.setAttribute('aria-hidden', 'true'); cc.inert = true }
  else { cc.setAttribute('role', 'img'); cc.setAttribute('aria-label', label) }
  cc.innerHTML = localMarkup(host.ownerDocument)
  const cells = cc.querySelector('.cc-heat .cells')
  for (let i = 0; i < 78; i++) {
    const c = host.ownerDocument.createElement('i')
    c.style.background = `var(--cc-heat-${HEAT[(i * 7) % HEAT.length]})`
    cells.appendChild(c)
  }
  host.appendChild(cc)
  setScene(cc, scene)
  return cc
}

export function setScene(cc, scene) {
  cc.dataset.scene = scene
  cc.querySelectorAll('[data-for]').forEach(el => {
    const active = el.dataset.for === scene
    el.classList.toggle('act', active)
    if (el.matches('.cc-sess li')) {
      el.classList.toggle('sidebar-session-row--active', active)
      el.setAttribute('aria-selected', String(active))
    }
  })
  paintBackground(cc)
  fxActivity(cc)
  placeStickers(cc)
}

/** Where the picture lands for a focus point and zoom, in preview pixels (wallpaper box is W+2·PAD wide). */
export function wallGeom(img, fx, fy, zoom) {
  const EW = W + 2 * PAD, EH = H + 2 * PAD
  const s = Math.max(EW / img.w, EH / img.h) * zoom, dw = img.w * s, dh = img.h * s
  const mx = EW / (2 * dw), my = EH / (2 * dh)
  fx = Math.min(1 - mx, Math.max(mx, fx)); fy = Math.min(1 - my, Math.max(my, fy))
  return { dw, dh, x: EW / 2 - fx * dw, y: EH / 2 - fy * dh, fx, fy }
}

const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')

/** The least each region keeps over the picture; the same numbers as the engine's SKIN_FLOORS. */
const FLOORS = { home: 0, amb: 0, col: 0.5, side: 0.4, comp: 0.6 }

/**
 * How opaque each region is for the engine's surfaceAlphas(), floored like the
 * manager floors them — the same as the engine's skinRegions() (an engine test
 * keeps the two in step; this file does not import the engine so thumbnails
 * stay light).
 */
export function previewRegions(alphas) {
  const f = (k, fallback) => {
    const v = typeof alphas[k] === 'number' && Number.isFinite(alphas[k]) ? alphas[k] : fallback
    return Math.min(1, Math.max(FLOORS[k], v))
  }
  const col = f('col', 0.86)
  const home = f('home', col)
  const scrim = typeof alphas.scrim === 'number' && Number.isFinite(alphas.scrim) ? Math.min(0.9, Math.max(heroScrim(home), alphas.scrim)) : heroScrim(home)
  return { col, amb: f('amb', col), home, side: f('side', col), comp: f('comp', 1), scrim }
}

/** The new-session title's own backing, as the manager's stylesheet draws it (engine: heroBacking). */
export function heroScrim(home) {
  return Math.min(0.72, Math.max(0.3, 0.72 - home))
}

/**
 * Colour the preview. `tokens` is one finished variant (every token, no prefix).
 * `wall` is optional: { url, w, h, fx, fy, zoom, blur, alphas, glass?, workBlur? }
 * where `alphas` comes from the engine's surfaceAlphas() for the variant shown.
 * `presentation` uses the engine contract (or the profile recipe when absent).
 * `variant` selects light/dark author rules, inferred from tokens when absent.
 */
export function paintPreview(cc, tokens, { wall = null, radius = 1, order = Object.keys(tokens), style = null, syntax = null, effects = null, stickers = null, presentation = null, variant = null, frameImageUrl = null } = {}) {
  const rawRegions = wall ? previewRegions(wall.alphas) : { col: 1, amb: 1, home: 1, side: 1, comp: 1, scrim: 0 }
  const presented = applyUiProfile({ variants: { light: tokens, dark: tokens }, style: { ...parseSkinStyle({ style }), radius },
    look: wall ? { picture: { file: 'preview', mimeType: 'image/png', focusX: wall.fx, focusY: wall.fy, zoom: wall.zoom, blur: wall.blur }, hero: { title: null, subtitle: null }, regions: { light: rawRegions, dark: rawRegions }, glass: wall.glass ?? 16, workBlur: wall.workBlur ?? 6 } : null,
    effects: effects || { particles: null, motion: null }, stickers: stickers || [], pet: null })
  style = presented.style; effects = presented.effects; stickers = presented.stickers
  const state = previewState(cc)
  state.presentation = presentation != null ? parsePresentation(presentation) : style.profile ? presentationForProfile(style.profile) : null
  cc.dataset.frame = state.presentation?.frame || 'none'
  state.wall = wall
  state.regions = presented.look?.regions[variant === 'dark' ? 'dark' : 'light'] || rawRegions
  state.glass = presented.look?.glass ?? 0
  cc.dataset.skinGround = variant === 'light' || variant === 'dark' ? variant : inferVariant(tokens)
  cc.dataset.profile = style.profile || ''
  const st = cc.style
  st.setProperty('--skin-radius', style.radius)
  if (frameImageUrl && state.presentation?.frame === 'custom') st.setProperty('--skin-frame-image', `url(${JSON.stringify(String(frameImageUrl))})`)
  else st.removeProperty('--skin-frame-image')
  for (const k of order) st.setProperty('--cc-' + k, tokens[k])
  st.setProperty('--s0-rgb', rgbOf(tokens.s0)); st.setProperty('--bd-rgb', rgbOf(tokens.bd))
  st.setProperty('--r', style.radius)
  paintPresentation(state, style.profile)
  updateBackgroundFocus(cc, state)
  paintBackground(cc)
  paintStyle(cc, style, syntax)
  setEffects(cc, wall ? effects : (effects ? { ...effects, motion: null } : null))
  setStickers(cc, stickers, Boolean(wall))
}

/* Adapter selectors are trusted application code, never theme input. Approval
 * cards deliberately stay outside the prose/code adapter. Pre text needs its
 * own target because the fixture, like cc-haha, gives it an explicit font. */
const PRESENTATION_PARTS = {
  sidebar: '.cc-side', header: '.cc-head, .cc-tabs', composer: '.cc-comp',
  message: '.cc-md, .cc-user', code: '.cc-code, .cc-code pre, .cc-md code, .cc-diff',
  starter: '.cc-sugs span', project: '.cc-proj', nav: '.cc-nav a, .cc-sess li',
  button: '.cc-send, .cc-pill', popover: '.cc-pop', tab: '.cc-tabs, .cc-tabs span', scrollbar: '.cc-flow',
  reading: '.cc-md, .cc-user', input: '.cc-ph',
  banner: '.cc-head', greeting: '.cc-home > p',
}
const COMPONENT_PARTS = { ...PRESENTATION_PARTS,
  message: '.cc-md, .cc-user, .cc-md :is(p, li, blockquote):not([role="dialog"] *):not([data-testid*="approval"] *)',
}
const ENGINE_ROOT = 'html[data-skin]'
const previews = new WeakMap()
const removalObservers = new WeakMap()
let nextPreview = 0

function previewState(cc) {
  let state = previews.get(cc)
  if (state) return state
  // A controlled data root leaves caller IDs intact and cannot contain CSS.
  cc.dataset.ccPreview = `cc-preview-${++nextPreview}`
  const sheet = cc.ownerDocument.createElement('style')
  sheet.dataset.ccPreviewStyle = ''
  cc.prepend(sheet)
  state = { sheet, root: `.cc[data-cc-preview="${cc.dataset.ccPreview}"]`, focusKey: null, focusResult: null, cancelFocus: null }
  previews.set(cc, state)
  const doc = cc.ownerDocument
  if (!removalObservers.has(doc) && doc.defaultView?.MutationObserver) {
    // One observer per document, with no retained list of preview elements.
    const observer = new doc.defaultView.MutationObserver(records => {
      for (const record of records) for (const node of record.removedNodes) {
        if (node.nodeType !== 1) continue
        const roots = node.matches('.cc') ? [node, ...node.querySelectorAll('.cc')] : node.querySelectorAll('.cc')
        for (const root of roots) if (!root.isConnected && previews.has(root)) destroyPreview(root)
      }
    })
    observer.observe(doc.documentElement, { childList: true, subtree: true })
    removalObservers.set(doc, observer)
  }
  return state
}

function inferVariant(tokens) {
  const rgb = /^#[a-f0-9]{6}$/i.test(tokens.bg) ? [1, 3, 5].map(i => parseInt(tokens.bg.slice(i, i + 2), 16)) : [255, 255, 255]
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 < 128 ? 'dark' : 'light'
}

function paintPresentation(state, profile) {
  // Compile against the engine's fixed HTML boundary first. Only generated CSS
  // is redirected; the author grammar and its selector validation stay intact.
  const p = state.presentation
  const css = [profileCss(profile, ENGINE_ROOT, { composer: '.cc-comp', homeComposer: '.cc-comp', userBubble: '.cc-user', sidebar: '.cc-side', starters: '.cc-sugs span' }),
    // The old mock uses 12.5px/1.6. Explicit recipes use the engine's neutral
    // 13px/1.7 baseline; legacy callers without a recipe retain their old view.
    p ? `${ENGINE_ROOT} :is(${PRESENTATION_PARTS.code}), ${ENGINE_ROOT} :is(${PRESENTATION_PARTS.code}) > code { font-size: 13px !important; line-height: 1.7 !important; }` : '',
    p ? buildPresentationCss(p, PRESENTATION_PARTS, ENGINE_ROOT) : '',
    // Compose the outer code surface once, not its nested pre or inline code.
    p ? buildCompositionCss(profile, p, { ...PRESENTATION_PARTS, code: '.cc-code, .cc-diff' }, ENGINE_ROOT) : '',
    p ? compileComponentCss(p.css, COMPONENT_PARTS, ENGINE_ROOT) : ''].filter(Boolean).join('\n')
  const scoped = css.replaceAll(ENGINE_ROOT, state.root)
  if (state.sheet.textContent !== scoped) state.sheet.textContent = scoped
}

function paintBackground(cc) {
  const state = previews.get(cc)
  if (!state) return
  const { wall, presentation: p, focusResult } = state
  const work = cc.dataset.scene !== 'home'
  const active = Boolean(wall) && !(work && p?.workMode === 'off')
  const st = cc.style, el = cc.querySelector('.cc-wall')
  cc.toggleAttribute('data-wall', active)
  const extra = p?.focus === 'auto' ? (focusResult?.busyness ?? 0) * .12 : 0
  const a = state.regions
  for (const key of ['col', 'amb', 'home', 'side', 'comp']) {
    const value = active ? Math.min(1, a[key] + (['col', 'side', 'comp'].includes(key) ? extra : 0)) : 1
    st.setProperty(`--${key}-a`, value)
  }
  st.setProperty('--scrim', active ? a.scrim : 0)
  st.setProperty('--glass', (active ? state.glass : 0) + 'px')
  st.setProperty('--wblur', (active && p?.workMode !== 'full' ? wall.workBlur ?? 6 : 0) + 'px')
  st.setProperty('--blur', (active ? wall.blur : 0) + 'px')
  el.hidden = !active
  if (!wall) {
    el.style.backgroundImage = ''; delete el.dataset.url
    return
  }
  // A single property assignment handles ordinary image URLs. Author CSS can
  // never supply a URL; generated frame masks are the engine's local data SVGs.
  if (el.dataset.url !== wall.url) { el.style.backgroundImage = `url(${JSON.stringify(String(wall.url))})`; el.dataset.url = wall.url }
  const focus = p?.focus === 'left' ? 0 : p?.focus === 'right' ? 1 : p?.focus === 'auto' && focusResult ? focusResult.focusX : wall.fx
  const g = wallGeom(wall, focus, wall.fy, wall.zoom)
  el.style.backgroundSize = `${g.dw}px ${g.dh}px`; el.style.backgroundPosition = `${g.x}px ${g.y}px`
}

function updateBackgroundFocus(cc, state) {
  const key = state.wall && state.presentation?.focus === 'auto' && state.presentation.workMode !== 'off' ? state.wall.url : null
  if (key === state.focusKey) return
  state.cancelFocus?.(); state.cancelFocus = null
  state.focusKey = key; state.focusResult = null
  cc.style.removeProperty('--skin-focus-x'); cc.style.removeProperty('--skin-focus-surface')
  if (!key) return
  const pending = analyzePictureFocus(cc.ownerDocument, key)
  state.cancelFocus = pending.cancel
  pending.promise.then(result => {
    if (!result || previews.get(cc) !== state || state.focusKey !== key || state.cancelFocus !== pending.cancel || !cc.isConnected) return
    state.focusResult = result
    cc.style.setProperty('--skin-focus-x', `${Math.round(result.focusX * 1000) / 10}%`)
    cc.style.setProperty('--skin-focus-surface', String(Math.round(result.busyness * .12 * 1000) / 1000))
    paintBackground(cc)
  })
}

function analyzePictureFocus(doc, url) {
  let cancel = () => {}
  const promise = new Promise(resolve => {
    let image, timer, done = false
    const finish = value => {
      if (done) return
      done = true; clearTimeout(timer)
      if (image) { image.onload = null; image.onerror = null }
      resolve(value)
    }
    cancel = () => { finish(null); image?.removeAttribute('src') }
    try {
      if (typeof doc.defaultView?.Image !== 'function') { finish(null); return }
      image = new doc.defaultView.Image()
      image.onerror = () => finish(null)
      image.onload = () => {
        try {
          const w = image.naturalWidth, h = image.naturalHeight
          if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) { finish(null); return }
          const scale = Math.min(1, 64 / w, 64 / h), canvas = doc.createElement('canvas')
          canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale))
          const ctx = canvas.getContext('2d', { willReadFrequently: true })
          if (!ctx) { finish(null); return }
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
          finish(analyzeBackgroundFocus(ctx.getImageData(0, 0, canvas.width, canvas.height)))
        } catch { finish(null) } // Missing canvas support, tainted pixels or bad image: keep theme focus.
      }
      timer = setTimeout(() => finish(null), 5000)
      image.src = url
    } catch { finish(null) }
  })
  return { promise, cancel }
}

/** Release per-preview styles, image work, effects and listeners before reuse/removal. */
export function destroyPreview(cc) {
  const state = previews.get(cc)
  if (state) { state.cancelFocus?.(); state.sheet.remove(); previews.delete(cc) }
  cc._fx?.ambient?.destroy()
  cc._fx?.ambient2?.destroy()
  cc._fx?.blobSprites?.clear()
  cc.querySelector('.cc-fx-2')?.remove()
  if (cc._fx) { cc._fx.spec = null; cc._fx.spec2 = null; cc._fx = null }
  if (cc._lean) { cc.removeEventListener('pointermove', cc._lean); cc._lean = null }
  if (cc._stickerRo) { cc._stickerRo.disconnect(); cc._stickerRo = null }
  for (const { img } of cc._stickers || []) img.onload = null
  cc._stickers = null; cc._stickersKey = null
  cc.querySelector('.cc-stk-back')?.replaceChildren(); cc.querySelector('.cc-stk-front')?.replaceChildren()
  for (const key of ['--skin-focus-x', '--skin-focus-surface', '--skin-frame-image', '--px', '--py']) cc.style.removeProperty(key)
  delete cc.dataset.ccPreview; delete cc.dataset.skinGround
}

/* ── The finer style (engine: style.ts) ─────────────────────────── */

const SYNTAX = ['keyword', 'string', 'function', 'number', 'type', 'property', 'parameter', 'punctuation', 'comment']

function paintStyle(cc, style, syntax) {
  const st = cc.style
  cc.dataset.bubble = style?.bubble || 'plain'
  const glow = Math.max(0, Math.min(1, Number(style?.glow) || 0))
  st.setProperty('--glow', glow)
  cc.toggleAttribute('data-glow', glow > 0)
  cc.toggleAttribute('data-accent-active', Boolean(style?.accentActive))
  for (const k of SYNTAX) {
    if (syntax && syntax[k]) st.setProperty(`--code-${k}`, syntax[k])
    else st.removeProperty(`--code-${k}`)
  }
}

/* ── Effects (engine: ambient.ts, loaded only for a full-size preview) ── */

let ambientModule = null
const loadAmbient = () => (ambientModule ||= import(new URL('../engine/ambient.js', import.meta.url).href).catch(() => null))

const previewSpriteCache = new Map()
function resolvePreviewSprite(url, onReady, blobStore = null) {
  if (!url) return null
  const isBlob = typeof url === 'string' && url.startsWith('blob:')
  const store = isBlob ? blobStore : previewSpriteCache
  if (!store) return null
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
  }
  img.onerror = () => {
    entry.listeners.clear()
    if (store.get(url) === entry) store.delete(url)
  }
  img.src = url
  return null
}

function buildPreviewParticles(p, onReady, blobStore) {
  if (!p) return null
  if (p.kind !== 'custom') return { kind: p.kind, density: p.density, speed: p.speed, size: p.size, opacity: p.opacity, color: p.color || null }
  return { kind: 'custom', density: p.density, speed: p.speed, size: p.size, opacity: p.opacity, color: null, habit: p.habit || 'fall', sprite: resolvePreviewSprite(p.spriteUrl, onReady, blobStore) }
}

function setEffects(cc, effects) {
  const fx = (cc._fx ||= { ambient: null, ambient2: null, spec: null, spec2: null, where: 'home', where2: 'home', pending: false, blobSprites: new Map() })
  const p = effects?.particles || null
  const s2 = p && effects?.second && (effects.second.kind !== p.kind || (p.kind === 'custom' && effects.second.sprite !== p.sprite)) ? effects.second : null
  const activeBlobUrls = new Set([p?.spriteUrl, s2?.spriteUrl].filter(u => typeof u === 'string' && u.startsWith('blob:')))
  for (const key of fx.blobSprites.keys()) if (!activeBlobUrls.has(key)) fx.blobSprites.delete(key)
  const wind = effects?.wind || null
  const motion = effects?.motion || null
  fx.where = p?.where || 'home'
  fx.where2 = s2?.where || 'home'
  const drift = motion ? Math.max(0, Math.min(1, motion.drift || 0)) : 0
  cc.toggleAttribute('data-drift', drift > 0 && !cc.classList.contains('cc-mini'))
  if (drift > 0) {
    cc.style.setProperty('--drift-s', String(1 + 0.07 * drift))
    cc.style.setProperty('--drift-x', `${(-1.4 * drift).toFixed(2)}%`)
    cc.style.setProperty('--drift-y', `${(-0.9 * drift).toFixed(2)}%`)
    cc.style.setProperty('--drift-t', `${Math.round(70 - 30 * drift)}s`)
  }
  fx.parallax = motion ? Math.max(0, Math.min(1, motion.parallax || 0)) : 0
  if (fx.parallax && !cc._lean && !cc.classList.contains('cc-mini')) {
    cc._lean = e => {
      const r = cc.getBoundingClientRect()
      if (!r.width) return
      const max = (4 + fx.parallax * 16)
      cc.style.setProperty('--px', `${(-((e.clientX - r.left) / r.width - 0.5) * 2 * max).toFixed(1)}px`)
      cc.style.setProperty('--py', `${(-((e.clientY - r.top) / r.height - 0.5) * 1.2 * max).toFixed(1)}px`)
    }
    cc.addEventListener('pointermove', cc._lean)
  }
  if (!fx.parallax) {
    if (cc._lean) { cc.removeEventListener('pointermove', cc._lean); cc._lean = null }
    cc.style.removeProperty('--px'); cc.style.removeProperty('--py')
  }
  const refreshCustom = () => { if (cc.isConnected && cc._fx === fx) setEffects(cc, effects) }
  const tone = cc.dataset.skinGround === 'light' ? 'light' : 'dark'
  const spec = { particles: buildPreviewParticles(p, refreshCustom, fx.blobSprites), wind, parallax: 0, tone }
  const spec2 = s2 ? { particles: buildPreviewParticles(s2, refreshCustom, fx.blobSprites), wind, parallax: 0, tone } : null
  fx.spec = spec
  fx.spec2 = spec2
  const canvas = cc.querySelector('.cc-fx')
  const ensureCanvas2 = () => {
    let c2 = cc.querySelector('.cc-fx-2')
    if (!c2) {
      c2 = cc.ownerDocument.createElement('canvas')
      c2.className = 'cc-fx-2'
      c2.setAttribute('aria-hidden', 'true')
      canvas.before(c2)
    }
    return c2
  }
  if (!p || cc.classList.contains('cc-mini')) {
    fx.ambient?.destroy(); fx.ambient = null
    fx.ambient2?.destroy(); fx.ambient2 = null
    canvas.hidden = true
    const c2 = cc.querySelector('.cc-fx-2'); if (c2) c2.hidden = true
    return
  }
  canvas.hidden = false
  if (!spec2) {
    fx.ambient2?.destroy(); fx.ambient2 = null
    const c2 = cc.querySelector('.cc-fx-2'); if (c2) c2.hidden = true
  } else {
    ensureCanvas2().hidden = false
  }
  if (fx.ambient && (!spec2 || fx.ambient2)) {
    fx.ambient.update(spec)
    if (spec2 && fx.ambient2) fx.ambient2.update(spec2)
    fxActivity(cc)
    return
  }
  if (fx.ambient) fx.ambient.update(spec)
  if (fx.pending) return
  fx.pending = true
  loadAmbient().then(m => {
    fx.pending = false
    if (!m || !fx.spec?.particles || cc._fx !== fx || !cc.isConnected) return
    if (!fx.ambient) fx.ambient = m.startAmbient(canvas, fx.spec, { logicalSize: { w: W, h: H }, maxRatio: 1, maxFps: 60 })
    else fx.ambient.update(fx.spec)
    if (fx.spec2?.particles) {
      const c2 = ensureCanvas2()
      c2.hidden = false
      if (!fx.ambient2) fx.ambient2 = m.startAmbient(c2, fx.spec2, { logicalSize: { w: W, h: H }, maxRatio: 1, maxFps: 60 })
      else fx.ambient2.update(fx.spec2)
    }
    fxActivity(cc)
  })
}

/** Effects meant for the new-session page rest on the other scenes, as they do in cc-haha. */
function fxActivity(cc) {
  const fx = cc._fx
  if (!fx) return
  if (fx.ambient) {
    const away = fx.where !== 'always' && cc.dataset.scene !== 'home'
    cc.querySelector('.cc-fx').style.opacity = away ? '0' : '1'
    fx.ambient.setActive(!away && cc.isConnected)
  }
  if (fx.ambient2) {
    const away2 = fx.where2 !== 'always' && cc.dataset.scene !== 'home'
    const c2 = cc.querySelector('.cc-fx-2')
    if (c2) c2.style.opacity = away2 ? '0' : '1'
    fx.ambient2.setActive(!away2 && cc.isConnected)
  }
}

/* ── Stickers, placed as the manager places them in cc-haha ──────── */

function setStickers(cc, stickers, look) {
  const list = (stickers || []).filter(s => s && s.url && (look || s.anchor !== 'sidebar'))
  const key = JSON.stringify(list.map(s => [s.url, s.anchor, s.layer, s.size, s.x, s.y, s.opacity, s.where, s.flip]))
  if (cc._stickersKey === key) { placeStickers(cc); return }
  cc._stickersKey = key
  const back = cc.querySelector('.cc-stk-back'), front = cc.querySelector('.cc-stk-front')
  back.textContent = ''; front.textContent = ''
  cc._stickers = list.map(s => {
    const img = cc.ownerDocument.createElement('img')
    img.alt = ''
    img.className = 'cc-stk'
    img.draggable = false
    img.style.width = `${s.size}px`
    if (s.flip) img.style.transform = 'scaleX(-1)'
    img.onload = () => placeStickers(cc)
    img.src = s.url
    ;(s.layer === 'back' && look ? back : front).appendChild(img)
    return { s, img }
  })
  placeStickers(cc)
}

/** Rectangles inside the preview, in its own 1200×760 pixels. */
function boxIn(cc, el) {
  if (!el) return null
  const c = cc.getBoundingClientRect(), r = el.getBoundingClientRect()
  const k = c.width ? W / c.width : 1
  if (!r.width || !r.height) return null
  return { left: (r.left - c.left) * k, top: (r.top - c.top) * k, right: (r.right - c.left) * k, bottom: (r.bottom - c.top) * k, width: r.width * k, height: r.height * k }
}

function placeStickers(cc) {
  if (!cc._stickers?.length) {
    if (cc._stickerRo) { cc._stickerRo.disconnect(); cc._stickerRo = null }
    return
  }
  if (!cc.getBoundingClientRect().width) {
    if (!cc._stickerRo && typeof cc.ownerDocument?.defaultView?.ResizeObserver === 'function') {
      const ro = new cc.ownerDocument.defaultView.ResizeObserver(() => {
        if (!cc.isConnected) { ro.disconnect(); if (cc._stickerRo === ro) cc._stickerRo = null; return }
        if (cc.getBoundingClientRect().width > 0) {
          ro.disconnect()
          if (cc._stickerRo === ro) cc._stickerRo = null
          placeStickers(cc)
        }
      })
      cc._stickerRo = ro
      ro.observe(cc)
    }
    return
  }
  if (cc._stickerRo) { cc._stickerRo.disconnect(); cc._stickerRo = null }
  const scene = cc.dataset.scene
  const sceneEl = cc.querySelector(`.cc-scene[data-scene="${scene}"]`)
  const comp = boxIn(cc, sceneEl?.querySelector('.cc-comp'))
  const main = boxIn(cc, cc.querySelector('.cc-main'))
  const side = boxIn(cc, cc.querySelector('.cc-side'))
  const settings = boxIn(cc, cc.querySelector('.cc-settings'))
  const column = scene === 'home' ? null : boxIn(cc, sceneEl?.querySelector('.cc-col'))
  const title = scene === 'home' ? boxIn(cc, cc.querySelector('.cc-home h2')) : null
  const mark = scene === 'home' ? boxIn(cc, cc.querySelector('.cc-home-mark')) : null
  const over = (a, b) => b && a.left < b.right + 6 && a.right > b.left - 6 && a.top < b.bottom + 6 && a.bottom > b.top - 6
  for (const { s, img } of cc._stickers) {
    const w = s.size, h = img.naturalWidth ? w * img.naturalHeight / img.naturalWidth : w
    let left = null, top = null
    if (s.where === 'home' && scene !== 'home') left = null
    else if (s.anchor === 'hero' && title) { left = (title.left + title.right) / 2 - w / 2; top = Math.min(mark ? mark.top : title.top, title.top) - h - 10 }
    else if (s.anchor === 'composer' && comp) { left = comp.right - w - 26; top = comp.top - h * 0.8 }
    else if (s.anchor === 'corner' && main) { left = main.right - w - 22; top = main.bottom - h - 18 }
    else if (s.anchor === 'corner-left' && main) { left = main.left + 22; top = main.bottom - h - 18 }
    else if (s.anchor === 'sidebar' && side) { left = side.left + (side.width - w) / 2; top = (settings ? settings.top : side.bottom) - h - 10 }
    let show = left !== null && img.complete && img.naturalWidth > 0
    if (show) {
      left += s.x; top += s.y
      const box = { left, top, right: left + w, bottom: top + h }
      if (s.layer !== 'back' && s.anchor !== 'composer' && (over(box, comp) || over(box, column))) show = false
      img.style.left = `${Math.round(left)}px`
      img.style.top = `${Math.round(top)}px`
    }
    img.style.opacity = show ? String(s.opacity ?? 1) : '0'
  }
}

/** Scale a preview to fit a box, keeping its 1200×760 proportions. Returns the scale. */
export function fitPreview(cc, box, { inset = 0 } = {}) {
  const r = box.getBoundingClientRect()
  const s = Math.max(0.05, Math.min((r.width - inset) / W, (r.height - inset) / H))
  cc.style.transformOrigin = '0 0'
  cc.style.transform = `scale(${s})`
  return s
}
