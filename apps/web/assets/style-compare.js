import { W, mountPreview, setScene, destroyPreview } from '../shared/preview.js'
import { UI_PROFILE_GROUPS, parseUiProfile } from '../engine/profiles.js'
import { presentationForProfile } from '../engine/presentation.js'
import { LANG, esc, paintEntry, t, themeName } from './site.js'

/** The comparison owns its two previews; it never changes catalog entries. */
export function initStyleCompare(host, catalog, base = './') {
  if (!host) return () => {}
  const themes = catalog.themes.filter(entry => entry.kind === 'official')
  if (!themes.length) { host.hidden = true; return () => {} }
  let theme = themes.find(entry => entry.id === 'official-harbor') || themes[0]
  let profile = 'retro', variant = theme.defaultVariant, scene = 'chat', split = 50
  let before, after, sizeObserver, disposed = false
  const label = item => LANG === 'en' ? item.en : item.name
  const select = (name, id, options) => `<label class="compare-select">${t(name)}<select id="${id}">${options}</select></label>`
  host.innerHTML = `<div class="compare-heading"><div><span class="compare-kicker">${t('同图对照')}</span><h2 id="compareTitle">${t('看看风格的区别')}</h2><p>${t('图片与配色相同，比较排版、材质和部件。')}</p></div><a id="compareMake" class="btn primary" href="${base}studio/">${t('用这个风格制作')} <span aria-hidden="true">↗</span></a></div>
    <div class="compare-groups" role="group" aria-label="${t('风格大类')}">${UI_PROFILE_GROUPS.map((group, i) => `<button type="button" data-compare-group="${group.id}" aria-pressed="false"><span class="compare-number" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>${esc(label(group))}</button>`).join('')}</div>
    <div class="compare-toolbar"><div id="compareProfiles" class="compare-profiles" role="group" aria-label="${t('设计小类')}"></div><div class="compare-options">${select('示例主题', 'compareTheme', themes.map(entry => `<option value="${esc(entry.id)}">${esc(themeName(entry))}</option>`).join(''))}${select('预览场景', 'compareScene', [['home', '新会话'], ['chat', '会话'], ['review', '审阅']].map(([id, text]) => `<option value="${id}">${t(text)}</option>`).join(''))}${select('明暗', 'compareVariant', [['light', '浅色'], ['dark', '深色']].map(([id, text]) => `<option value="${id}">${t(text)}</option>`).join(''))}</div></div>
    <div class="compare-stage" id="compareStage" style="--split:50%"><div class="compare-preview compare-after" id="compareAfter"></div><div class="compare-preview compare-before" id="compareBefore"></div><div class="compare-loading">${t('滚动到这里查看对照')}</div><div class="compare-divider"><button type="button" id="compareHandle" aria-label="${t('拖动分隔线')}"><span aria-hidden="true">↔</span></button></div><div class="compare-corner compare-label-before">${t('基础界面')}</div><div class="compare-corner compare-label-after" id="compareAfterLabel"></div></div>
    <div class="compare-footer"><div class="compare-view" role="group" aria-label="${t('对照方式')}"><button type="button" data-compare-view="100" aria-pressed="false">${t('看基础界面')}</button><button type="button" data-compare-view="50" aria-pressed="true">${t('左右对照')}</button><button type="button" data-compare-view="0" aria-pressed="false">${t('看所选风格')}</button></div><label class="compare-range-label" for="compareSplit">${t('拖动分隔线')}<input id="compareSplit" type="range" min="0" max="100" value="50" step="1" aria-label="${t('基础界面占比')}" aria-valuetext="50%"></label><p>${t('界面示意；对照时暂停动效与挂件。')}</p></div>`
  const $ = selector => host.querySelector(selector)
  $('#compareTheme').value = theme.id
  $('#compareScene').value = scene
  $('#compareVariant').value = variant

  function paint() {
    if (!before || disposed) return
    // Freeze decorative motion on both sides, including profile-generated FX.
    const shared = { ...theme, effects: { particles: null, motion: null }, stickers: [], pet: null }
    const baseStyle = { ...theme.style, customize: { ...theme.style?.customize, effects: true, stickers: true } }
    delete baseStyle.profile
    paintEntry(before, { ...shared, style: baseStyle, presentation: null }, variant, base, catalog.tokenOrder)
    paintEntry(after, { ...shared, style: { ...baseStyle, profile, customize: { effects: true, stickers: true } }, presentation: presentationForProfile(profile) }, variant, base, catalog.tokenOrder)
    setScene(before, scene); setScene(after, scene)
  }
  function renderSelection() {
    const group = UI_PROFILE_GROUPS.find(group => group.profiles.some(item => item.id === profile))
    const selected = group.profiles.find(item => item.id === profile)
    host.querySelectorAll('[data-compare-group]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.compareGroup === group.id)))
    const choices = $('#compareProfiles')
    if (choices.dataset.group !== group.id) {
      choices.dataset.group = group.id
      choices.innerHTML = group.profiles.map(item => `<button type="button" data-compare-profile="${item.id}" aria-pressed="${item.id === profile}">${esc(label(item))}</button>`).join('')
    } else {
      // Keep the focused button alive for repeated keyboard selections.
      choices.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.compareProfile === profile)))
    }
    $('#compareAfterLabel').textContent = label(selected)
    const params = new URLSearchParams({ theme: theme.id, profile })
    if (LANG === 'en') params.set('lang', 'en')
    $('#compareMake').href = `${base}studio/?${params}`
    host.dataset.compareSelection = profile
    paint()
  }
  function setSplit(value) {
    split = Math.max(0, Math.min(100, Number(value)))
    $('#compareStage').style.setProperty('--split', `${split}%`)
    $('#compareStage').dataset.view = split === 100 ? 'before' : split === 0 ? 'after' : 'both'
    $('#compareSplit').value = String(split)
    $('#compareSplit').setAttribute('aria-valuetext', t('{n}% 基础界面', { n: split }))
    host.querySelectorAll('[data-compare-view]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.compareView) === split)))
  }
  host.addEventListener('click', event => {
    const groupButton = event.target.closest('[data-compare-group]')
    if (groupButton) { profile = UI_PROFILE_GROUPS.find(group => group.id === groupButton.dataset.compareGroup).profiles[0].id; renderSelection() }
    const profileButton = event.target.closest('[data-compare-profile]')
    if (profileButton && parseUiProfile(profileButton.dataset.compareProfile)) { profile = profileButton.dataset.compareProfile; renderSelection() }
    const viewButton = event.target.closest('[data-compare-view]')
    if (viewButton) setSplit(viewButton.dataset.compareView)
  })
  $('#compareTheme').onchange = event => { theme = themes.find(entry => entry.id === event.target.value) || theme; renderSelection() }
  $('#compareScene').onchange = event => { scene = event.target.value; paint() }
  $('#compareVariant').onchange = event => { variant = event.target.value; paint() }
  $('#compareSplit').oninput = event => setSplit(event.target.value)
  const stage = $('#compareStage'), handle = $('#compareHandle')
  let dragging = null
  const moveDivider = event => {
    const rect = stage.getBoundingClientRect()
    if (rect.width) setSplit(Math.round((event.clientX - rect.left) / rect.width * 100))
  }
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || dragging !== null) return
    dragging = event.pointerId; stage.classList.add('is-dragging')
    handle.setPointerCapture(dragging); moveDivider(event)
  })
  handle.addEventListener('pointermove', event => { if (event.pointerId === dragging) moveDivider(event) })
  const stopDragging = event => {
    if (event.pointerId !== dragging) return
    if (handle.hasPointerCapture(dragging)) handle.releasePointerCapture(dragging)
    dragging = null; stage.classList.remove('is-dragging')
  }
  handle.addEventListener('pointerup', stopDragging)
  handle.addEventListener('pointercancel', stopDragging)
  handle.addEventListener('lostpointercapture', stopDragging)
  handle.addEventListener('keydown', event => {
    const value = { ArrowLeft: split - 1, ArrowRight: split + 1, Home: 0, End: 100 }[event.key]
    if (value === undefined) return
    event.preventDefault(); setSplit(value)
    // At either edge the handle hides; keep keyboard focus on the equivalent slider.
    if (value <= 0 || value >= 100) $('#compareSplit').focus()
  })

  function mount() {
    if (before || disposed) return
    before = mountPreview($('#compareBefore'), { scene, label: t('基础界面') })
    after = mountPreview($('#compareAfter'), { scene, label: t('所选风格界面') })
    // Both drawings use exactly the same canvas and scale. No reflow on drag.
    sizeObserver = new ResizeObserver(([entry]) => {
      const scale = entry.contentRect.width / W
      before.style.transform = after.style.transform = `scale(${scale})`
    })
    sizeObserver.observe($('#compareStage'))
    $('.compare-loading').hidden = true
    host.dataset.compareReady = 'true'
    paint()
  }
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) { mount(); observer.disconnect() }
  }, { rootMargin: '200px 0px' }) : null
  if (observer) observer.observe(host); else mount()
  renderSelection(); setSplit(50)
  const dispose = () => {
    if (disposed) return
    disposed = true; observer?.disconnect(); sizeObserver?.disconnect(); removed.disconnect()
    if (before) destroyPreview(before)
    if (after) destroyPreview(after)
    removeEventListener('pagehide', onPageHide)
  }
  // Do not tear down a document preserved in the browser's back/forward cache.
  const onPageHide = event => { if (!event.persisted) dispose() }
  const removed = new MutationObserver(() => { if (!host.isConnected) dispose() })
  removed.observe(host.ownerDocument.documentElement, { childList: true, subtree: true })
  addEventListener('pagehide', onPageHide)
  return dispose
}
