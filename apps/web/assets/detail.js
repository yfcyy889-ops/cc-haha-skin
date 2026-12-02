import * as E from '../engine/index.js'
import { SCENES, W, mountPreview, paintPreview, setScene } from '../shared/preview.js'
import { renderThemePoster } from '../shared/poster.js'
import { loadDownloadsManifest, primaryDownloadFor } from '../shared/downloads.js'
import { IS_LOCAL, LANG, REPO, api, authorName, copy, esc, extrasOf, fmtBytes, fmtDate, getMe, getMeTransientError, installProtocolUrl, kindBadge, loadCatalog, loginErrorNote, openLogin, paintEntry, popularity, renderChrome, t, themeCard, themeDescription, themeName, themeTags, toast, triggerProtocolInstall } from './site.js'
import { profileGroup } from '../engine/profiles.js'
import { FX_GLYPHS } from '../shared/fx-glyphs.js'
import { mountSocial } from './community.js'
import { c, field, node } from './community-i18n.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'themes' })
loginErrorNote()

const $ = s => document.querySelector(s)
const params = new URLSearchParams(location.search)
const view = { scene: 'home', variant: 'light' }

const LICENSE_TEXT = {
  cc0: t('可以自由使用、修改、再发布，不需要署名。'),
  remix: t('可以自用，也可以改了再发布，但要写明原作者。从“以此制作”开始，原作者会自动记在“改自”里。'),
  personal: t('可以下载自用。不能再发布，也不能以它为起点做新作品再发布。'),
  reserved: t('作者保留所有权利：可以下载自用，不能再发布或改作。'),
}
const KEY_COLORS = [['bg', '底色'], ['s0', '侧栏'], ['s1', '次级面'], ['bd', '边框'], ['t1', '正文'], ['t2', '次要文字'], ['t3', '弱文字'], ['ac', '强调'], ['ok', '成功'], ['wn', '警告'], ['er', '错误'], ['info', '信息']].map(([k, l]) => [k, t(l)])

/** A theme that only exists as a theme code: build what the page needs in the browser. */
function entryFromCode(code) {
  const { inputs, overrides } = E.decodeShareCode(code)
  const keep = o => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => E.EDITABLE_TOKENS.includes(k) && E.parseHex(v)).map(([k, v]) => [k, E.hex(E.parseHex(v))]))
  const design = {
    mode: inputs.mode, nh: inputs.nh, nc: E.clamp(inputs.nc, 0, 0.04), ah: inputs.ah, acc: E.clamp(inputs.acc, 0.02, 0.2),
    radius: E.clamp(inputs.radius ?? 1, 0.4, 1.6), overrides: { light: keep(overrides.light), dark: keep(overrides.dark) },
    background: null, name: E.nameFor(inputs, false, LANG), author: '', license: 'remix', version: '1.0.0', remixOf: null,
  }
  const tokens = E.designTokens(design)
  const readability = Object.fromEntries(['light', 'dark'].map(v => { const r = E.check(tokens[v]); return [v, { pass: r.filter(x => x.pass).length, total: r.length }] }))
  return {
    id: null, kind: 'code', name: design.name, author: null, license: null, version: '1.0.0', publishedAt: null,
    defaultVariant: design.mode, remixOf: null, tags: [], description: '', radius: design.radius,
    inputs: { nh: design.nh, nc: design.nc, ah: design.ah, acc: design.acc }, picture: null, layout: null, alphas: null,
    tokens, code: E.encodeShareCode({ ...inputs, radius: design.radius }, design.overrides), pack: null, readability, design,
  }
}

function fileName(name) {
  return (name.replace(/[\\/:*?"<>|·\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'theme') + '.zip'
}

function show(entry, catalog, extra = null) {
  const order = catalog ? catalog.tokenOrder : E.TOKEN_ORDER
  const name = themeName(entry), description = themeDescription(entry)
  document.title = `${name} · cc-haha-skin`
  $('#crumb').textContent = name
  $('#name').textContent = name
  $('#kick').textContent = { official: 'Official theme', demo: 'Demo work', community: 'Community', code: 'Theme code' }[entry.kind] || 'Theme'
  const authorHtml = entry.kind === 'community' ? `<a href="${BASE}author/?${entry.ownerId ? 'id=' + encodeURIComponent(entry.ownerId) : 'login=' + encodeURIComponent(entry.author)}">${esc(entry.author)}</a>${entry.authorDev ? t('（开发模式账号）') : ''}` : esc(authorName(entry))
  $('#by').innerHTML = entry.kind === 'code' ? t('来自主题码 · 只含配色') : `${authorHtml}${entry.publishedAt ? ' · ' + fmtDate(entry.publishedAt) : ''}`
  $('#badges').innerHTML = [
    kindBadge(entry),
    entry.license ? `<span class="badge${entry.license.remix ? '' : ' nolic'}">${esc(t(entry.license.short))}</span>` : '',
    `<span class="badge">${entry.picture ? t('有背景图') : t('纯配色')}</span>`,
    entry.aiGenerated ? `<span class="badge extra">${esc(entry.license?.id === 'personal' ? c('AI 辅助插画', 'AI-assisted art') : c('AI 原创插画', 'AI original art'))}</span>` : '',
    `<span class="badge">${entry.defaultVariant === 'dark' ? t('默认深色') : t('默认浅色')}</span>`,
    ...extrasOf(entry).map(w => `<span class="badge extra">${esc(w)}</span>`),
    ...themeTags(entry).map(tag => `<span class="badge">${esc(tag)}</span>`),
  ].join('')
  $('#desc').textContent = description
  $('#desc').hidden = !description
  $('#demoNote').hidden = entry.kind !== 'demo'

  // preview + interactive "Compare original cc-haha" split curtain
  view.variant = entry.defaultVariant
  view.comparing = false
  view.split = 50
  $('#scenes').innerHTML = SCENES.map(([id, label]) => `<button type="button" data-scene="${id}">${t(label)}</button>`).join('')
  const compareBtn = node('button', c('对比原版', 'Compare original'), { type: 'button', class: 'compare-toggle', id: 'compareOrig', 'aria-pressed': 'false' })
  $('.d-bar').append(compareBtn)
  const frame = $('#frame')
  const cc = mountPreview(frame, { scene: view.scene, label: t('「{name}」套在 cc-haha 界面上的示意图', { name }) })
  const origCache = { light: null, dark: null }
  const origTokens = v => (origCache[v] ??= E.generate({ mode: v, nh: 250, nc: 0.004, ah: 24, acc: 0.11, boost: 0 }, v))
  let origWrap = null, origCc = null, splitHandle = null, splitLabels = null
  const syncScale = width => {
    const sc = width / W
    cc.style.transform = `scale(${sc})`
    if (origCc) origCc.style.transform = `scale(${sc})`
  }
  new ResizeObserver(([it]) => syncScale(it.contentRect.width)).observe(frame)

  const setSplit = pct => {
    view.split = Math.max(6, Math.min(94, pct))
    frame.style.setProperty('--split', view.split.toFixed(1) + '%')
    if (splitHandle) splitHandle.setAttribute('aria-valuenow', String(Math.round(view.split)))
  }

  const ensureCompareUi = () => {
    if (origWrap) return
    origWrap = document.createElement('div')
    origWrap.className = 'd-compare-orig'
    origWrap.hidden = true
    origCc = mountPreview(origWrap, { scene: view.scene, mini: true })
    splitHandle = document.createElement('div')
    splitHandle.className = 'd-compare-handle'
    splitHandle.setAttribute('role', 'slider')
    splitHandle.setAttribute('tabindex', '0')
    splitHandle.setAttribute('aria-label', c('拖动对比原版与当前主题', 'Drag to compare original cc-haha and this theme'))
    splitHandle.setAttribute('aria-valuemin', '6')
    splitHandle.setAttribute('aria-valuemax', '94')
    splitHandle.setAttribute('aria-valuenow', '50')
    splitHandle.hidden = true
    splitHandle.innerHTML = '<span class="d-compare-knob" aria-hidden="true">⇄</span>'
    splitLabels = document.createElement('div')
    splitLabels.className = 'd-compare-tags'
    splitLabels.hidden = true
    splitLabels.innerHTML = `<span class="tag-orig">${esc(c('原版 cc-haha', 'Original cc-haha'))}</span><span class="tag-skin">${esc(c('当前主题', 'This theme'))}</span>`
    frame.append(origWrap, splitHandle, splitLabels)
    let dragging = false
    const moveTo = clientX => {
      const r = frame.getBoundingClientRect()
      if (!r.width) return
      setSplit(((clientX - r.left) / r.width) * 100)
    }
    splitHandle.addEventListener('pointerdown', ev => {
      dragging = true
      splitHandle.setPointerCapture(ev.pointerId)
      moveTo(ev.clientX)
    })
    splitHandle.addEventListener('pointermove', ev => { if (dragging) moveTo(ev.clientX) })
    const stopDrag = () => { dragging = false }
    splitHandle.addEventListener('pointerup', stopDrag)
    splitHandle.addEventListener('pointercancel', stopDrag)
    splitHandle.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); setSplit(view.split - 5) }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); setSplit(view.split + 5) }
      else if (ev.key === 'Home') { ev.preventDefault(); setSplit(10) }
      else if (ev.key === 'End') { ev.preventDefault(); setSplit(90) }
    })
    syncScale(frame.getBoundingClientRect().width || W)
  }

  // Expandable full 61-variable inspector below key colours
  const allBox = document.createElement('details')
  allBox.className = 'all-tokens'
  allBox.id = 'allTokensBox'
  allBox.innerHTML = `<summary><span class="at-title"></span><span class="at-badge" id="allTokensVariant"></span></summary>
    <div class="at-body">
      <div class="at-bar">
        <span class="at-hint">${esc(c('点击任意颜色卡片即可复制色值', 'Click any token chip to copy its value'))}</span>
        <button type="button" class="btn" id="copyCssVars">${esc(c('复制全部 CSS 变量', 'Copy all CSS variables'))}</button>
      </div>
      <div class="at-grid" id="allTokensGrid"></div>
    </div>`
  allBox.querySelector('.at-title').textContent = c('查看全部 {n} 个颜色变量', 'View all {n} colour variables', { n: order.length })
  $('#pal').after(allBox)

  const paint = () => {
    paintEntry(cc, entry, view.variant, BASE, order)
    setScene(cc, view.scene)
    if (view.comparing && origCc) {
      paintPreview(origCc, origTokens(view.variant), { wall: null, radius: 1, order, style: null, presentation: null, variant: view.variant, syntax: null, effects: null, stickers: [] })
      setScene(origCc, view.scene)
    }
    $('#scenes').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scene === view.scene)))
    $('#variants').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === view.variant)))
    compareBtn.setAttribute('aria-pressed', String(view.comparing))
    frame.classList.toggle('is-comparing', view.comparing)
    if (origWrap) { origWrap.hidden = !view.comparing; splitHandle.hidden = !view.comparing; splitLabels.hidden = !view.comparing }
    const T = entry.tokens[view.variant]
    const copyHint = c('点击复制色值', 'Click to copy')
    $('#pal').innerHTML = KEY_COLORS.map(([k, label]) => `<button type="button" class="pal-chip" data-hex="${esc(T[k])}" title="${esc(copyHint)}"><i style="background:${esc(T[k])}"></i><span>${esc(label)}</span><code>${esc(T[k])}</code></button>`).join('')
    $('#palNote').textContent = t(view.variant === 'dark' ? '当前是深色版。每个主题都带浅色、深色两版，cc-haha 跟随系统时自动切换。' : '当前是浅色版。每个主题都带浅色、深色两版，cc-haha 跟随系统时自动切换。')
    $('#allTokensVariant').textContent = view.variant === 'dark' ? c('深色版', 'Dark') : c('浅色版', 'Light')
    $('#allTokensGrid').innerHTML = order.map(k => {
      const val = T[k] ?? ''
      const swatch = /^(#|rgb|hsl)/i.test(val) ? val : /^\d+,\s*\d+,\s*\d+$/.test(val) ? `rgb(${val})` : 'var(--well)'
      return `<button type="button" class="tok-pill" data-val="${esc(val)}" title="${esc(copyHint)}"><i style="background:${esc(swatch)}"></i><span class="tok-k">--cc-${esc(k)}</span><code class="tok-v">${esc(val)}</code></button>`
    }).join('')
  }
  $('#pal').onclick = e => {
    const b = e.target.closest('button[data-hex]'); if (!b) return
    const hex = b.dataset.hex
    copy(hex, c('已复制颜色 {hex}', 'Copied colour {hex}', { hex }))
    b.classList.add('copied')
    setTimeout(() => b.classList.remove('copied'), 900)
  }
  $('#allTokensGrid').onclick = e => {
    const b = e.target.closest('button[data-val]'); if (!b) return
    const val = b.dataset.val
    copy(val, c('已复制 {val}', 'Copied {val}', { val }))
    b.classList.add('copied')
    setTimeout(() => b.classList.remove('copied'), 900)
  }
  $('#copyCssVars').onclick = () => {
    const T = entry.tokens[view.variant]
    const css = `:root {\n${order.map(k => `  --cc-${k}: ${T[k]};`).join('\n')}\n}\n`
    copy(css, c('已复制全部 {n} 个 CSS 变量。', 'Copied all {n} CSS variables.', { n: order.length }))
  }
  compareBtn.onclick = () => {
    ensureCompareUi()
    view.comparing = !view.comparing
    setSplit(view.split)
    paint()
  }
  $('#scenes').onclick = e => { const b = e.target.closest('button'); if (b) { view.scene = b.dataset.scene; paint() } }
  $('#variants').onclick = e => { const b = e.target.closest('button'); if (b) { view.variant = b.dataset.v; paint() } }
  paint()

  // actions (3-tier hierarchy: primary install/download → secondary download+remix → compact icon toolbar)
  const installBtn = $('#installApp')
  const installHint = $('#installHint')
  const secondaryRow = $('#secondaryRow')
  const dl = $('#download')
  const remix = $('#remix')
  const installUrl = installProtocolUrl(entry)
  const dlManifestPromise = loadDownloadsManifest(BASE)
  if (installBtn && installUrl) {
    installBtn.hidden = false
    installBtn.dataset.installUri = installUrl
    installBtn.onclick = () => {
      if (installHint) installHint.hidden = true
      triggerProtocolInstall(installUrl, async () => {
        if (installHint) {
          const manifest = await dlManifestPromise
          const primary = primaryDownloadFor(manifest, BASE)
          const dlLink = primary
            ? `<a class="btn primary" href="${esc(primary.href)}" download="${esc(primary.file)}">${esc(c('直接下载换肤器（v{ver} · {size}）', 'Download manager (v{ver} · {size})', { ver: manifest.version, size: fmtBytes(primary.bytes) }))}</a>`
            : `<a class="btn primary" href="${REPO}/releases" rel="noopener">${esc(c('下载安装程序 ↗', 'Download installer ↗'))}</a>`
          installHint.classList.add('install-fallback')
          installHint.innerHTML = `<b>${esc(c('还没有安装换肤器？', 'Theme manager not installed yet?'))}</b>`
            + `<span>${esc(c('一键安装需要本机先装好 cc-haha-skin 换肤器（零改原版 cc-haha，免管理员权限）。', 'One-click install requires the cc-haha-skin manager (never modifies cc-haha, no admin needed).'))}</span>`
            + `<span class="if-links">${dlLink}`
            + `<a class="btn ghost" href="${BASE}help/#install">${esc(c('安装说明与全部版本', 'Install guide & all builds'))}</a></span>`
          installHint.hidden = false
        }
      })
    }
  } else {
    if (installBtn) installBtn.hidden = true
    // Without one-click install (e.g. theme-code or demo preview), promote Download .zip as Tier 1 primary.
    dl.classList.add('primary', 'big')
    secondaryRow.before(dl)
    secondaryRow.classList.add('single')
  }
  const remixOk = entry.kind === 'code' || entry.license?.remix
  if (remixOk) {
    remix.href = entry.kind === 'code' ? `${BASE}studio/#code=${encodeURIComponent(entry.code)}` : `${BASE}studio/?theme=${encodeURIComponent(entry.id)}`
    $('#remixWhy').hidden = false
    $('#remixWhy').textContent = entry.kind === 'code'
      ? t('在工坊里打开这套配色，存成一份新草稿。')
      : entry.license.id === 'cc0' ? t('在工坊里打开它，存成一份新草稿。你手上的其他草稿不会被覆盖。') : t('在工坊里打开它，存成一份新草稿，原作者会记在“改自”里。你手上的其他草稿不会被覆盖。')
  } else {
    remix.removeAttribute('href'); remix.setAttribute('aria-disabled', 'true'); remix.setAttribute('role', 'link')
    $('#remixWhy').hidden = false
    $('#remixWhy').textContent = t('作者选择了“{license}”，所以不能以它为起点再发布。可以下载自用。', { license: t(entry.license.label) })
  }
  dl.download = fileName(entry.name)
  if (entry.pack) dl.href = BASE + entry.pack.url
  else dl.onclick = async ev => {
    ev.preventDefault()
    const files = await E.buildThemePack(entry.design, null, { createdAt: new Date().toISOString() })
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([E.writeZip(files)], { type: 'application/zip' })); a.download = dl.download; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    toast(t('主题包已开始下载。'))
  }
  $('#copyLink').onclick = () => copy(location.href, IS_LOCAL ? t('链接已复制。这是你电脑上的本地网站，链接只能在本机打开。') : t('链接已复制，发给别人就能打开这个主题页。'))
  $('#copyCode').onclick = () => copy(entry.code, entry.picture ? t('主题码已复制：只含配色，不含背景图。') : t('主题码已复制，发给朋友就能看到同一套配色。'))
  if (!$('#savePoster')) {
    const posterBtn = document.createElement('button')
    posterBtn.type = 'button'
    posterBtn.id = 'savePoster'
    posterBtn.className = 'icon-act'
    const posterLab = c('保存展示海报 .png', 'Save showcase poster .png')
    posterBtn.setAttribute('aria-label', posterLab)
    posterBtn.title = posterLab
    posterBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg>'
    $('#copyCode').after(posterBtn)
    posterBtn.onclick = async () => {
      posterBtn.disabled = true
      try {
        const blob = await renderThemePoster({
          name,
          author: entry.kind === 'code' ? '' : authorName(entry),
          tags: [entry.defaultVariant === 'dark' ? t('深色') : t('浅色'), ...extrasOf(entry)],
          tokens: entry.tokens,
          picture: entry.picture?.url ? BASE + entry.picture.url : null,
          layout: entry.layout,
          code: entry.code,
          lang: LANG,
        })
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = fileName(entry.name).replace(/\.zip$/i, '') + '-poster.png'
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 4000)
        toast(c('展示海报已生成并开始下载。', 'Showcase poster downloaded.'))
      } catch {
        toast(c('海报生成失败，请稍后重试。', 'Could not render poster.'))
      } finally {
        posterBtn.disabled = false
      }
    }
  }

  // licence, lineage, facts
  $('#lic').textContent = entry.license ? `${t(entry.license.label)}${t('。')}${LICENSE_TEXT[entry.license.id] || ''}` : t('主题码只带配色，不带作者和许可信息。')
  const byId = new Map((catalog?.themes || []).map(e => [e.id, e]))
  const kids = extra?.remixes?.length ? extra.remixes : (catalog?.themes || []).filter(e => e.remixOf && e.remixOf.id === entry.id)
  const lin = $('#lineage')
  const link = (id, label) => byId.has(id) || /^t-/.test(id) ? `<a href="?id=${encodeURIComponent(id)}">${esc(label)}</a>` : esc(label)
  const rows = []
  const titled = (id, name) => { const known = byId.get(id); return t('「{name}」', { name: known ? themeName(known) : name }) }
  if (entry.remixOf) rows.push(`<p>${t('改自')} ${link(entry.remixOf.id, titled(entry.remixOf.id, entry.remixOf.name))}${entry.remixOf.author ? t('，作者 {author}', { author: esc(entry.remixOf.author) }) : ''}</p>`)
  if (kids.length) rows.push(`<p>${t('以它为起点的作品：')}${kids.map(k => link(k.id, titled(k.id, k.name))).join(t('、'))}</p>`)
  lin.insertAdjacentHTML('beforeend', rows.join(''))
  lin.hidden = !rows.length

  const r = entry.readability
  const allPass = ['light', 'dark'].every(v => r[v].pass === r[v].total)
  $('#facts').innerHTML = [
    [t('版本'), esc(entry.version)],
    entry.publishedAt && [t('发布'), fmtDate(entry.publishedAt)],
    entry.pack && [t('大小'), fmtBytes(entry.pack.bytes)],
    [t('背景图'), entry.picture ? (entry.picture.w ? t('有（{w}×{h}）', { w: entry.picture.w, h: entry.picture.h }) : t('有')) : t('没有，纯配色')],
    effectFact(entry),
    frameFact(entry),
    decorFact(entry),
    [t('可读性'), `<span class="${allPass ? 'ok' : ''}">${t('浅色 {lp}/{lt} · 深色 {dp}/{dt}', { lp: r.light.pass, lt: r.light.total, dp: r.dark.pass, dt: r.dark.total })}</span><br><small style="color:var(--ink-3)">${entry.picture ? t('按 cc-haha 的规则：小字 4.5:1，控件边框 3:1；背景上的文字在工坊里按图片像素另测') : t('按 cc-haha 的规则：小字 4.5:1，控件边框 3:1')}</small>`],
    [t('适用于'), c('cc-haha 0.7.3 – 0.9.3 的 61 个颜色变量', '61 colour variables (cc-haha 0.7.3 – 0.9.3)')],
    entry.pack && ['SHA-256', `<span class="mono" title="${entry.pack.sha256}">${entry.pack.sha256.slice(0, 16)}…</span>`],
  ].filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')
  if (extra) community(entry, extra)
  else $('#reportBtn').hidden = true
  mountSocial(entry, BASE).catch(error => toast(error.message))
  if (entry.kind === 'community') mountRemoval(entry).catch(error => toast(error.message))
  related(entry, catalog)

  $('#loading').hidden = true
  $('#view').hidden = false
}

/** Three more works to walk on to: the same style first, then the same kind of work. */
function related(entry, catalog) {
  const box = $('#relatedCards')
  if (!catalog || !box) return
  const group = profileGroup(entry.style?.profile)?.id
  const score = e => (group && profileGroup(e.style?.profile)?.id === group ? 2 : 0) + (e.kind === entry.kind ? 1 : 0) + (e.defaultVariant === entry.defaultVariant ? 0.5 : 0)
  const picks = catalog.themes
    .filter(e => e.id && e.id !== entry.id && e.tokens?.light && e.tokens?.dark)
    .map((e, i) => ({ e, i, s: score(e) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, 3)
    .map(x => x.e)
  if (!picks.length) return
  try {
    box.replaceChildren(...picks.map(e => themeCard(e, { base: BASE, order: catalog.tokenOrder })))
  } catch { return }
  $('#relatedNote').textContent = t('同一种风格的作品排在前面。')
  $('#related').hidden = false
}

const BUBBLE_WORDS = { tint: '淡强调色', accent: '强调色', glass: '毛玻璃', outline: '描边' }
const FRAME_WORDS = { filigree: '卷草', baroque: '巴洛克', lace: '蕾丝', botanical: '植物', nouveau: '新艺术', wave: '青海波', celestial: '星图', deco: '几何', circuit: '电路', print: '印刷', fret: '回纹', cloud: '祥云', icecrack: '冰裂', vine: '藤蔓', pixel: '像素边', origami: '纸窗折鹤', custom: '自定义边框' }

/** The effect in the air, with its little drawing. */
function effectFact(entry) {
  const p = entry.effects?.particles
  const isCustom1 = p?.kind === 'custom'
  const d = p && !isCustom1 ? E.PARTICLE_DEFAULTS[p.kind] : null
  if (!isCustom1 && !d) return null
  const label1 = isCustom1 ? c('自定义粒子', 'Custom particles') : t(d.label)
  const glyph = !isCustom1 && FX_GLYPHS[p.kind] ? `<span class="fx-badge" style="color:${esc(p.color || d.color)}" aria-hidden="true"><svg viewBox="0 0 24 24">${FX_GLYPHS[p.kind]}</svg></span>` : ''
  const s2 = entry.effects?.second
  const isCustom2 = s2?.kind === 'custom'
  const d2 = s2 && !isCustom2 ? E.PARTICLE_DEFAULTS[s2.kind] : null
  const label2 = isCustom2 ? c('自定义粒子', 'Custom particles') : (d2 ? t(d2.label) : null)
  const label = label2 ? `${label1} + ${label2}` : label1
  const where = p.where === 'always' || s2?.where === 'always' ? t('新会话和对话页都有') : t('只在新会话页')
  return [t('动效'), `${glyph}${label} · ${where}${entry.effects.motion ? ' · ' + t('画面微动') : ''}`]
}

/** The ornament family, drawn: the divider it puts under the greeting. */
function frameFact(entry) {
  const frame = entry.presentation?.frame
  if (!frame || frame === 'none') return null
  if (frame === 'custom') return [t('边框花纹'), esc(t(FRAME_WORDS.custom || '自定义边框'))]
  const kit = E.ornamentKit(frame)
  if (!kit) return null
  return [t('边框花纹'), `<span class="frame-badge" style="--art:${kit.divider.image.replace(/"/g, '&quot;')}" aria-hidden="true"></span>${t(FRAME_WORDS[frame] || frame)}`]
}

/** What the theme adds beyond colours and a picture, in words (and the pet's picture). */
function decorFact(entry) {
  const parts = []
  const s = entry.style
  if (s?.bubble && s.bubble !== 'plain') parts.push(esc(t('消息气泡：{kind}', { kind: t(BUBBLE_WORDS[s.bubble] || s.bubble) })))
  if (s?.glow) parts.push(esc(t('输入框发光')))
  if (entry.syntax) parts.push(esc(t('代码高亮跟着配色')))
  const fx = extrasOf(entry)
  if (effectFact(entry)) fx.shift() // shown on its own row, with its drawing
  parts.push(...fx.filter(w => w !== t('桌宠')).map(esc))
  if (entry.pet) parts.push(`${t('桌宠「{name}」', { name: esc(entry.pet.name) })}<img class="pet-thumb" src="${esc(BASE + entry.pet.url)}" alt="" width="40" height="40">`)
  if (!parts.length) return null
  return [t('装饰'), `${parts.join(' · ')}<br><small style="color:var(--ink-3)">${t('动效、挂件和桌宠由 cc-haha-skin 换肤器加上去；系统设置了“减少动态效果”时，动效会停下。')}</small>`]
}

/* ── community themes: favourite, report, versions ─────────── */
const REPORT_REASONS = [['copyright', '侵犯版权（用了别人的图或作品）'], ['person', '涉及真人肖像或隐私'], ['offensive', '令人不适或违法的内容'], ['broken', '主题有问题（看不清、装不上）'], ['other', '其他']].map(([k, l]) => [k, t(l)])

function community(entry, extra) {
  $('#reportBtn').onclick = async () => {
    if (!(await getMe(BASE))) {
      const transient = getMeTransientError()
      if (transient) { toast(transient.message || c('网络或登录服务暂时不可用，请稍后重试。', 'Network or sign-in service is temporarily unavailable. Please try again.')); return }
      openLogin(BASE, t('举报需要登录，这样审核员有问题时可以找到你。')); return
    }
    reportDialog(entry)
  }
  if (extra.mine) {
    const ownerRow = $('#ownerRow')
    ownerRow.hidden = false
    ownerRow.innerHTML = `<a class="btn" href="${BASE}submit/?theme=${encodeURIComponent(entry.id)}">${t('投新版本')}</a>`
  }
  const stats = popularity(entry)
  $('#stats').hidden = !stats
  $('#stats').textContent = stats
  const list = extra.versions || []
  $('#versionsBox').hidden = !list.length
  $('#versions').innerHTML = list.map((v, i) => `<li><b>${esc(v.version)}</b><span>${esc(fmtDate(v.publishedAt))} · ${esc(fmtBytes(v.bytes))}${i === 0 ? ' · ' + esc(t('当前版本')) : ''}</span><a href="${esc(BASE + v.url)}" download>${esc(t('下载'))}</a></li>`).join('')
}

/** Community work moderation uses the same remove/audit API as report resolution. */
async function mountRemoval(entry) {
  const me = await getMe(BASE)
  if (!me?.admin || entry.kind !== 'community' || $('#detail-remove')) return
  const trigger = node('button', c('下架这个主题（管理员）', 'Remove this theme (administrator)'), { id: 'detail-remove', type: 'button', class: 'btn ghost' })
  $('.d-actions').append(trigger)
  const dialog = node('dialog', '', { id: 'detail-remove-dialog', class: 'modal', 'aria-labelledby': 'detail-remove-title', 'aria-describedby': 'detail-remove-description' })
  const form = node('form', '', { method: 'dialog', class: 'modal-box' })
  const title = node('h2', c('下架「{name}」', 'Remove “{name}”', { name: themeName(entry) }), { id: 'detail-remove-title' })
  const description = node('p', c('主题会停止公开展示和下载，下架原因会显示在主题页上。管理员可以恢复主题；已经下载的副本不受影响。', 'This theme will no longer be publicly visible or downloadable. The reason will appear on its page. An administrator can restore it; downloaded copies are unaffected.'), { id: 'detail-remove-description', class: 'hint' })
  const reason = node('textarea', '', { id: 'detail-remove-reason', rows: 3, required: '', minlength: 2, maxlength: 500 })
  const error = node('p', '', { class: 'err', role: 'alert', hidden: '' })
  const cancel = node('button', c('取消', 'Cancel'), { type: 'button', class: 'btn ghost' })
  const confirm = node('button', c('确认下架', 'Confirm removal'), { id: 'detail-remove-confirm', type: 'submit', class: 'btn primary' })
  const actions = node('div', '', { class: 'row' })
  actions.append(cancel, confirm)
  form.append(title, description, field(c('下架原因（2–500 字）', 'Reason for removal (2–500 characters)'), reason), error, actions)
  dialog.append(form); document.body.append(dialog)
  let busy = false
  trigger.onclick = () => {
    if (busy) return
    reason.value = ''; error.textContent = ''; error.hidden = true
    dialog.showModal(); reason.focus()
  }
  cancel.onclick = () => { if (!busy) dialog.close() }
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault() })
  dialog.addEventListener('close', () => trigger.focus())
  form.onsubmit = async event => {
    event.preventDefault()
    if (busy) return
    const note = reason.value.trim()
    if (note.length < 2 || note.length > 500) {
      error.textContent = c('请填写 2 至 500 字的原因。', 'Enter a reason between 2 and 500 characters.'); error.hidden = false; reason.focus(); return
    }
    busy = true; error.hidden = true
    for (const control of [trigger, reason, cancel, confirm]) control.disabled = true
    dialog.setAttribute('aria-busy', 'true')
    try {
      await api(BASE, `api/admin/themes/${encodeURIComponent(entry.id)}/remove`, { method: 'POST', json: { reason: note } })
      dialog.close(); location.reload()
    } catch (failure) { error.textContent = failure.message; error.hidden = false }
    finally {
      busy = false; dialog.setAttribute('aria-busy', 'false')
      for (const control of [trigger, reason, cancel, confirm]) control.disabled = false
    }
  }
}

function reportDialog(entry) {
  let dlg = document.getElementById('reportDialog')
  if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'reportDialog'; dlg.className = 'modal'; dlg.setAttribute('aria-labelledby', 'reportTitle'); document.body.appendChild(dlg) }
  dlg.innerHTML = `<form method="dialog" class="modal-box">
    <h2 id="reportTitle">${t('举报「{name}」', { name: esc(themeName(entry)) })}</h2>
    <p class="hint">${t('审核员会看到你的用户名、原因和说明。核实后主题会被下架，下架原因会显示在主题页上。')}</p>
    <div class="radios" role="radiogroup" aria-label="${t('原因')}">${REPORT_REASONS.map(([v, l], i) => `<label class="check"><input type="radio" name="reason" value="${v}"${i === 0 ? ' checked' : ''}>${l}</label>`).join('')}</div>
    <label class="field"><span>${t('说明（选“其他”时必填）')}</span><textarea id="reportDetail" maxlength="1000" placeholder="${t('比如：背景图是某某摄影师的作品，原图在……')}"></textarea></label>
    <p class="err" id="reportErr" hidden></p>
    <div class="row"><button class="btn ghost" value="cancel">${t('取消')}</button><button class="btn primary" type="button" id="reportGo">${t('提交举报')}</button></div>
  </form>`
  let busy = false
  const submitBtn = dlg.querySelector('#reportGo')
  const cancelBtn = dlg.querySelector('button[value="cancel"]')
  const detailEl = dlg.querySelector('#reportDetail')
  const errEl = dlg.querySelector('#reportErr')
  dlg.oncancel = ev => { if (busy) ev.preventDefault() }
  submitBtn.onclick = async () => {
    if (busy) return
    busy = true
    submitBtn.disabled = true
    if (cancelBtn) cancelBtn.disabled = true
    if (detailEl) detailEl.disabled = true
    errEl.hidden = true
    try {
      const r = await api(BASE, `api/themes/${encodeURIComponent(entry.id)}/reports`, { method: 'POST', json: { reason: dlg.querySelector('input[name="reason"]:checked').value, detail: detailEl.value } })
      dlg.close(); toast(t(r.message))
    } catch (e) { errEl.textContent = e.message; errEl.hidden = false }
    finally {
      busy = false
      submitBtn.disabled = false
      if (cancelBtn) cancelBtn.disabled = false
      if (detailEl) detailEl.disabled = false
    }
  }
  dlg.showModal()
}

function missing(why, title) {
  $('#loading').hidden = true
  $('#crumb').textContent = title ? t('已下架') : t('找不到')
  if (title) $('#missingTitle').textContent = title
  if (why) $('#missingWhy').textContent = why
  $('#missing').hidden = false
}

const id = params.get('id'), code = params.get('code')
if (code) {
  let entry = null
  try { entry = entryFromCode(code) } catch (e) { missing(e.message) }
  if (entry) loadCatalog(BASE).catch(() => null).then(c => show(entry, c))
} else if (id && /^t-/.test(id)) {
  // a community theme: always ask the API, so a take-down shows at once
  loadCatalog(BASE).catch(() => null).then(async c => {
    try {
      const d = await api(BASE, `api/themes/${encodeURIComponent(id)}`)
      show(d.theme, c, d)
    } catch (e) {
      if (e.status === 410) {
        missing(t('「{name}」已被下架。原因：{reason}。已经下载的副本不受影响。', { name: e.body?.name || id, reason: e.body?.removed?.reason || t('未说明') }), t('这个主题已下架'))
        const me = await getMe(BASE)
        if (me?.admin) {
          $('#missing').insertAdjacentHTML('beforeend', `<p style="margin-top:12px"><button class="btn" type="button" id="restore">${t('恢复这个主题（审核员）')}</button></p>`)
          const restoreBtn = $('#restore')
          restoreBtn.onclick = async () => {
            if (restoreBtn.disabled) return
            restoreBtn.disabled = true
            try { await api(BASE, `api/admin/themes/${encodeURIComponent(id)}/restore`, { method: 'POST' }); location.reload() }
            catch (err) { toast(err.message); restoreBtn.disabled = false }
          }
        }
      }
      else missing(e.status === 404 ? null : t('读取失败：') + e.message)
    }
  })
} else if (id) {
  loadCatalog(BASE).then(c => {
    const entry = c.themes.find(e => e.id === id)
    entry ? show(entry, c) : missing()
  }).catch(e => missing(t('主题目录读不出来：') + e.message))
} else {
  missing(t('链接里没有指明是哪个主题。'))
}
