// Production renderer, disposable Chromium page and checked fake manager protocol.
// No build, installed app, browser profile, user settings or external network.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { DEFAULT_PRESENTATION, buildPresentationCss, compileComponentCss, presentationForProfile } from '../packages/engine/src/index.ts'
import { parsePageMessage, rendererSource } from '../apps/manager/src/manager.ts'

const root = resolve(import.meta.dirname, '..')
const out = resolve(process.env.MANAGER_CHECK_OUT || join(root, '.data/check-manager-presentation'))
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
const parts = Object.fromEntries(['sidebar', 'header', 'composer', 'message', 'code', 'starter', 'project', 'nav'].map(part => [part, `[data-demo="${part}"]`]))
parts.reading = '[data-demo="message"]'
parts.input = '[data-demo="composer"] textarea'
const themes = [
  ['official-paper', '纸本', 'Paper editorial', 'Mina', 'paper', 'official'],
  ['official-lace', '蕾丝花园', 'Lace garden', 'Aster', 'textile', 'official'],
  ['hs-carol', '森间小屋 · 超长名称也能正常显示的自定义主题', 'Woodland reading room with a deliberately long custom theme name', 'Carol Chen', 'natural', 'imported'],
  ['official-terminal', '终端工坊', 'Terminal workshop', 'Theo', 'terminal', 'official'],
].map(([id, name, nameEn, author, profile, source]) => ({
  id, name, nameEn, author, profile, source, license: 'CC0', version: '1.0.0', defaultVariant: 'light',
  swatches: { light: ['#f8f5ee', '#ece8de', '#6c8260', '#26352b'], dark: ['#1f2c27', '#2a3830', '#bdd0a9', '#f1f2e8'] },
  hasPicture: false, hasEffects: false, stickers: 0, particles: false, motion: false, pet: null,
}))
const originalById = new Map(themes.map(t => [t.id, presentationForProfile(t.profile)]))
const personal = new Map()
const messages = []
const errors = []
const rejected = []
let current = 'official-paper'
let favorites = ['official-lace']
let recent = ['official-paper', 'official-terminal']
let saves = 0
let browser

const activePresentation = id => ({ ...(personal.get(id) || originalById.get(id) || DEFAULT_PRESENTATION) })
const baseCss = ':root{--cc-bg:#f8f5ee;--cc-s0:#f2efe5;--cc-s1:#ece8de;--cc-s2:#e4e1d6;--cc-t1:#26352b;--cc-t2:#53604e;--cc-t3:#667060;--cc-bd:#c9cebe;--cc-bd2:#aebaa5;--cc-ac:#526c43;--cc-ac-ink:#3e5731;--cc-ac-soft:#e3ebd9;--cc-ac-border:#a0b48a;--cc-on-ac:#fff}'
const payload = (id, preview = false) => ({
  t: 'theme', id, preview, css: id ? baseCss + buildPresentationCss(activePresentation(id), parts, 'html[data-skin]') + compileComponentCss(activePresentation(id).css, parts, 'html[data-skin]') : '',
  picture: null, hero: null, effects: null, stickers: [], presentation: id ? activePresentation(id) : null,
})
const library = () => ({
  t: 'library', themes, current, verified: true, version: '0.7.3', favorites, recent,
  presentation: current ? activePresentation(current) : null,
  themePresentation: current ? originalById.get(current) : null,
  tweaks: current ? { surface: 0, glass: null, effects: 1, motion: true, stickers: true, ...(personal.has(current) ? { presentation: personal.get(current) } : {}) } : null,
  schedule: { on: false, day: null, night: null, dayAt: '07:00', nightAt: '19:00' },
})
const until = async (predicate, description) => {
  const deadline = Date.now() + 6000
  while (!await predicate()) {
    assert.ok(Date.now() < deadline, description)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

try {
  browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) })
  const page = await browser.newPage({ viewport: { width: 1100, height: 820 }, reducedMotion: 'reduce' })
  page.on('pageerror', error => errors.push(error.message))
  const receive = async message => page.evaluate(msg => globalThis.__ccHahaSkin?.receive(msg), message)
  const broadcast = async () => receive(library())
  await page.route('**/*', route => route.abort())
  await page.exposeFunction('__managerFixtureSend', async raw => {
    const incoming = JSON.parse(raw)
    messages.push(incoming)
    const message = parsePageMessage(raw)
    if (!message) {
      if (incoming.t === 'presentation') { rejected.push(incoming); await receive({ t: 'result', op: 'presentation', ok: false, code: 'invalid-presentation' }) }
      return
    }
    if (message.t === 'hello') await receive(payload(current))
    else if (message.t === 'list') await broadcast()
    else if (message.t === 'preview') await receive(payload(message.id || current, message.id !== null))
    else if (message.t === 'use') {
      current = message.id
      if (current) recent = [current, ...recent.filter(id => id !== current)].slice(0, 32)
      await receive(payload(current)); await broadcast()
    } else if (message.t === 'favorite') {
      favorites = message.on ? [message.id, ...favorites.filter(id => id !== message.id)] : favorites.filter(id => id !== message.id)
      await broadcast()
    } else if (message.t === 'presentation') {
      if (message.presentation === null) personal.delete(message.id)
      else personal.set(message.id, message.presentation)
      saves++
      await receive({ t: 'result', op: 'presentation', ok: true })
      await receive(payload(current)); await broadcast()
    }
  })
  await page.goto('data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><html lang="zh-CN" data-theme="white"><head><title>主题与外观 · 隔离验收</title><style>
    *{box-sizing:border-box}body{margin:0;font:15px/1.7 system-ui;background:#f8f5ee;color:#26352b}aside{position:fixed;inset:0 auto 0 0;width:230px;padding:28px;border-right:1px solid #c9cebe}main{margin-left:230px;max-width:850px;padding:42px 36px}header{font-size:12px;letter-spacing:.08em}h1{font:32px Georgia,serif;margin:10px 0 28px}.message{padding:16px;margin:20px 0}pre{padding:16px;background:#ece8de;overflow:auto}.composer{padding:18px;margin-top:28px}textarea{width:100%;min-height:80px;background:transparent;border:0;color:inherit}button{font:inherit}.sidebar-foot{position:absolute;bottom:18px;left:18px;font-size:12px}@media(max-width:600px){aside{display:none}main{margin:0;padding:24px 18px}h1{font-size:24px}}
    </style></head><body><aside data-demo="sidebar"><b>cc-haha</b><p data-demo="nav">项目与会话</p><div data-demo="project">桌面阅读工作室</div><div class="sidebar-foot">Disposable renderer fixture</div></aside><main><header data-demo="header">DESKTOP / PRESENTATION</header><section data-demo="starter"><h1>留一处安静的阅读空间</h1></section><div class="message" data-demo="message">这是隔离页面的示例消息。主题面板来自生产 renderer；不读取或修改真实会话。</div><pre data-demo="code"><code>const theme = 'paper';\nconsole.log(theme);</code></pre><div class="composer" data-demo="composer"><textarea aria-label="Example message input" placeholder="示例输入框"></textarea></div><button id="fixture-action">页面操作仍可用</button></main></body></html>`))
  await page.evaluate(() => {
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function (options) { return attach.call(this, { ...options, mode: 'open' }) }
    globalThis.__ccHahaSkinSend = text => { globalThis.__managerFixtureSend(text).catch(error => { throw error }) }
  })
  await page.addScriptTag({ content: rendererSource(payload(current)) })
  const panel = page.locator('#cc-haha-skin-host .panel')
  const control = name => page.locator(`#cc-haha-skin-host [data-control="${name}"]`)
  const activeKey = () => page.evaluate(() => document.querySelector('#cc-haha-skin-host').shadowRoot.activeElement?.dataset.focusKey)
  await page.locator('#cc-haha-skin-host .btn').click()
  await control('theme-official-paper').waitFor()
  mkdirSync(out, { recursive: true })

  // Search only metadata, including author and profile names, retaining typing focus.
  await control('theme-search').fill('Carol')
  assert.equal(await page.locator('#cc-haha-skin-host .theme-item').count(), 1)
  assert.match(await page.locator('#cc-haha-skin-host .theme-item').innerText(), /森间小屋/)
  assert.equal(await activeKey(), 'theme-search')
  await control('theme-search').fill('Lace garden')
  assert.equal(await page.locator('#cc-haha-skin-host .theme-item').count(), 1)
  await control('theme-search').fill('')
  const compositionInput = await control('theme-search').elementHandle()
  await compositionInput.evaluate(node => {
    node.focus()
    node.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }))
    node.value = '蕾'
    node.dispatchEvent(new InputEvent('input', { bubbles: true, data: '蕾', inputType: 'insertCompositionText', isComposing: true }))
  })
  assert.equal(await compositionInput.evaluate(node => node.isConnected), true, 'IME input keeps the original focused search element while composing')
  assert.equal(await page.locator('#cc-haha-skin-host .theme-item').count(), 4, 'partial IME composition does not filter the library')
  await broadcast()
  assert.equal(await compositionInput.evaluate(node => node.isConnected && node.value === '蕾'), true, 'broadcast defers redraw while IME owns the search input')
  await compositionInput.evaluate(node => {
    node.value = '蕾丝'
    node.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '蕾丝' }))
  })
  assert.equal(await page.locator('#cc-haha-skin-host .theme-item').count(), 1, 'finished Chinese composition filters the library')
  assert.equal(await activeKey(), 'theme-search', 'composition completion retains search focus')
  assert.equal(await control('theme-search').inputValue(), '蕾丝')
  const committedInput = await control('theme-search').elementHandle()
  await committedInput.evaluate(node => node.dispatchEvent(new InputEvent('input', { bubbles: true, data: '蕾丝', inputType: 'insertText', isComposing: false })))
  assert.equal(await committedInput.evaluate(node => node.isConnected), true, 'the final post-composition input event does not redraw twice')
  await control('theme-search').fill('')
  assert.equal(await page.locator('#cc-haha-skin-host .theme-item').count(), 4, 'clearing a composed query restores all themes')
  await control('favorite-official-paper').click()
  await until(() => favorites.includes('official-paper'), 'favorite reply')
  await control('filter-favorites').click()
  assert.equal(await page.locator('#cc-haha-skin-host .theme-item').count(), 2)
  await control('favorite-official-lace').click()
  await until(() => !favorites.includes('official-lace'), 'unfavorite reply')
  assert.equal(await page.locator('#cc-haha-skin-host .theme-item').count(), 1)
  await control('filter-recent').click()
  assert.deepEqual(await page.locator('#cc-haha-skin-host .theme-item .row').evaluateAll(nodes => nodes.map(node => node.dataset.control)), ['theme-official-paper', 'theme-official-terminal'])
  const beforePreview = [...recent]
  await control('theme-official-terminal').hover()
  await until(() => messages.some(m => m.t === 'preview' && m.id === 'official-terminal'), 'hover preview is delivered')
  assert.deepEqual(recent, beforePreview, 'preview does not write recent')
  await control('theme-official-terminal').click()
  await until(() => current === 'official-terminal', 'theme selection')
  assert.equal(recent[0], 'official-terminal')
  await control('theme-official-paper').click()
  await until(() => current === 'official-paper', 'return to paper')
  await page.screenshot({ path: join(out, 'manager-themes-zh.png') })

  // Tabs expose one tab stop; arrow/Home/End keys move focus and visible content.
  await control('tab-themes').focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await activeKey(), 'tab-appearance')
  assert.equal(await control('tab-appearance').getAttribute('aria-selected'), 'true')
  assert.equal(await page.locator('#cc-haha-skin-host [role="tab"][tabindex="0"]').count(), 1)
  await page.keyboard.press('End')
  assert.equal(await activeKey(), 'tab-settings')
  assert.equal(await page.locator('#cc-haha-skin-host .profile-option').count(), 0)
  await page.keyboard.press('Home')
  assert.equal(await activeKey(), 'tab-themes')
  await control('tab-appearance').click()
  assert.equal(await page.locator('#cc-haha-skin-host .profile-option').count(), 2)
  await control('frame').selectOption('lace')
  await control('material').selectOption('linen')
  const editor = control('component-css')
  await page.locator('#cc-haha-skin-host .css-details summary').click()
  const validCss = 'composer { border: 3px double var(--cc-ac); }'
  await editor.fill(validCss)
  await editor.evaluate(node => node.setSelectionRange(12, 12))
  await broadcast()
  assert.equal(await editor.inputValue(), validCss, 'unsaved draft survives a library broadcast')
  assert.equal(await activeKey(), 'component-css', 'CSS editor keeps focus across broadcast')
  assert.equal(await editor.evaluate(node => node.selectionStart), 12, 'CSS caret survives redraw')
  assert.equal(saves, 0, 'editing does not auto-save CSS or graphical controls')
  await control('save-presentation').click()
  await until(() => saves === 1, 'valid presentation saved')
  await until(() => page.locator('[data-demo="composer"]').evaluate(node => getComputedStyle(node).borderTopStyle === 'double'), 'saved CSS reaches the actual sample composer')
  assert.equal(personal.get(current).frame, 'lace')
  assert.equal(await page.locator('[data-demo="composer"]').evaluate(node => getComputedStyle(node).borderTopWidth), '3px')
  await page.screenshot({ path: join(out, 'manager-appearance-zh.png') })

  // The actual protocol parser rejects the whole save. Prior persisted value and rendered CSS survive.
  const persisted = JSON.stringify(personal.get(current))
  const invalidCss = 'composer { display: none; }'
  await editor.fill(invalidCss)
  await control('save-presentation').click()
  await until(() => rejected.length === 1, 'invalid component save rejected')
  await page.locator('#cc-haha-skin-host .appearance-error').waitFor()
  assert.match(await page.locator('#cc-haha-skin-host .appearance-error').innerText(), /没有保存/)
  assert.equal(await editor.inputValue(), invalidCss, 'invalid CSS stays editable')
  assert.equal(JSON.stringify(personal.get(current)), persisted)
  assert.equal(await page.locator('[data-demo="composer"]').evaluate(node => getComputedStyle(node).borderTopStyle), 'double')
  await page.screenshot({ path: join(out, 'manager-css-rejected-zh.png') })
  await panel.getByRole('button', { name: '恢复主题 CSS', exact: true }).click()
  assert.equal(await editor.inputValue(), originalById.get(current).css)
  assert.equal(saves, 1, 'resetting the CSS draft still requires Save')
  await control('save-presentation').click()
  await until(() => saves === 2, 'restored CSS draft saved')
  assert.equal(personal.get(current).css, '')
  await panel.getByRole('button', { name: '恢复主题外观', exact: true }).click()
  await until(() => saves === 3 && !personal.has(current), 'personal appearance cleared')
  await panel.locator('.current').getByRole('button', { name: '原版 cc-haha', exact: true }).click()
  await until(() => current === null, 'original appearance selected')
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-skin'))
  assert.equal(await control('frame').count(), 0, 'original look has no themed appearance form')
  assert.equal(messages.filter(m => m.t === 'pet').length, 0, 'theme use does not import a pet')

  // Short English viewport and 125% effective zoom retain all three pages and the fixed footer.
  await control('tab-themes').click()
  await control('filter-all').click()
  await control('theme-hs-carol').click()
  await until(() => current === 'hs-carol', 'long-name theme selected')
  await page.setViewportSize({ width: 390, height: 600 })
  await page.evaluate(() => { document.documentElement.lang = 'en' })
  await broadcast()
  await page.locator('#cc-haha-skin-host .toast').waitFor({ state: 'detached' })
  const checkLayout = async (width, height) => {
    const bounds = await panel.boundingBox()
    const footer = await panel.locator('.foot').boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1, 'panel fits the CSS viewport')
    assert.ok(footer && footer.y >= 0 && footer.y + footer.height <= height + 1, 'footer remains visible')
    assert.ok(await panel.locator('.panel-body').evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'the shared body has no horizontal overflow')
    assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'the panel has no horizontal overflow')
    assert.equal(await panel.locator('.foot').getByRole('button', { name: 'Import a theme pack…', exact: true }).isVisible(), true)
  }
  for (const tab of ['themes', 'appearance', 'settings']) {
    await control(`tab-${tab}`).click()
    await checkLayout(390, 600)
  }
  await control('tab-appearance').click()
  await page.locator('#cc-haha-skin-host .css-details summary').click()
  await panel.locator('.panel-body').evaluate(node => { node.scrollTop = node.scrollHeight })
  const scroll = await panel.locator('.panel-body').evaluate(node => node.scrollTop)
  assert.ok(scroll > 0, 'appearance controls use the common scroll body')
  await broadcast()
  assert.ok(Math.abs(await panel.locator('.panel-body').evaluate(node => node.scrollTop) - scroll) <= 1, 'broadcast preserves scrolling')
  await checkLayout(390, 600)
  await page.screenshot({ path: join(out, 'manager-small-en.png') })
  const session = await page.context().newCDPSession(page)
  // 390×600 physical pixels at 1.25 scale leaves a 312×480 CSS viewport.
  await page.setViewportSize({ width: 312, height: 480 })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 312, height: 480, deviceScaleFactor: 1.25, mobile: false })
  const zoomViewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scale: devicePixelRatio }))
  assert.deepEqual(zoomViewport, { width: 312, height: 480, scale: 1.25 })
  for (const tab of ['themes', 'appearance', 'settings']) {
    await control(`tab-${tab}`).click()
    await checkLayout(312, 480)
  }
  await control('tab-appearance').click()
  await panel.locator('.panel-body').evaluate(node => { node.scrollTop = node.scrollHeight })
  await page.screenshot({ path: join(out, 'manager-zoom125-en.png') })
  await panel.locator('.foot').getByRole('button', { name: 'Themes folder', exact: true }).focus()
  await page.keyboard.press('Enter')
  await until(() => messages.some(m => m.t === 'open' && m.what === 'folder'), 'footer folder action is keyboard reachable')
  await page.keyboard.press('Escape')
  assert.equal(await panel.count(), 0, 'Escape closes the panel')
  await page.keyboard.press('Alt+Shift+T')
  await panel.waitFor()
  assert.deepEqual(errors, [], 'no browser exceptions')
  const report = { passed: true, scenarios: ['metadata search', 'Chinese IME composition and broadcast deferral', 'favorites', 'recent use vs preview', 'tab keyboard and focus', 'draft and caret retention', 'explicit CSS save', 'atomic CSS rejection', 'CSS/appearance restoration', 'original appearance', '390x600 English layout', '125% effective viewport', 'fixed footer keyboard reachability'], saves, rejected: rejected.length, zoomViewport, screenshots: out }
  writeFileSync(join(out, 'manager-presentation-check.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
} finally {
  await browser?.close()
}
