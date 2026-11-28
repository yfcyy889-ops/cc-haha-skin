// The manager against a real cc-haha. Runs when CC_HAHA_APP points at cc-haha's
// executable and a display is available (Xvfb is fine); skipped otherwise.
//
//   CC_HAHA_APP="/opt/Claude Code Haha/claude-code-desktop" DISPLAY=:99 npm test
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { buildThemePack, readZip, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { APP, ROOT, startManaged, type Run } from './harness.ts'

const runnable = Boolean(APP && existsSync(APP) && (process.platform !== 'linux' || process.env.DISPLAY))

const WEBP = new Uint8Array(Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64'))
const design: ThemeDesign = {
  mode: 'light', nh: 30, nc: 0.01, ah: 150, acc: 0.12, radius: 1, overrides: { light: {}, dark: {} },
  background: { fx: 0.5, fy: 0.5, zoom: 1, blur: 0, read: { light: 0.9, dark: 0.8 } },
  name: '端到端', author: 'test', license: 'cc0', version: '1.0.0', remixOf: null,
}

describe('the manager in a real cc-haha', { skip: runnable ? false : 'set CC_HAHA_APP (and DISPLAY on Linux) to run' }, () => {
  let r: Run
  const html = (attr: string) => r.evaluate<boolean>(`document.documentElement.hasAttribute(${JSON.stringify(attr)})`)
  const openPanel = async () => {
    const [btn] = await r.find('btn')
    if ((await r.find('panel')).length || btn?.attrs['aria-expanded'] === 'true') {
      for (let i = 0; i < 20 && !(await r.find('panel')).length; i++) await r.sleep(50)
      return
    }
    await r.click(btn.x, btn.y)
    // The list is complete once the library has arrived: the original look and every theme.
    for (let i = 0; i < 40 && (await r.find('row')).length < 8; i++) await r.sleep(100)
    await r.sleep(150)
  }
  const openTab = async (name: string) => {
    await openPanel()
    let tab = (await r.find('tab')).find(x => x.attrs['data-control'] === `tab-${name}`)
    for (let i = 0; i < 20 && !tab; i++) {
      await r.sleep(100)
      tab = (await r.find('tab')).find(x => x.attrs['data-control'] === `tab-${name}`)
    }
    assert.ok(tab, `tab ${name}`)
    await r.click(tab.x, tab.y)
    await r.sleep(200)
  }
  const pick = async (pattern: RegExp) => {
    await openTab('themes')
    for (let i = 0; i < 30; i++) {
      const row = (await r.find('row')).find(x => pattern.test(x.text))
      if (row) { await r.clickNode(row.backendNodeId); return }
      await r.sleep(100)
    }
    throw new Error(`no row matching ${pattern}`)
  }
  async function chooseFile(bytes: Uint8Array) {
    const dir = mkdtempSync(join(tmpdir(), 'skin-file-'))
    const file = join(dir, 'theme.zip')
    writeFileSync(file, bytes)
    await openPanel()
    const { root } = await r.send<{ root: { nodeName: string; attributes?: string[]; backendNodeId: number; children?: unknown[]; shadowRoots?: unknown[] } }>('DOM.getDocument', { depth: -1, pierce: true })
    let input: number | null = null
    const walk = (n: { nodeName: string; attributes?: string[]; backendNodeId: number; children?: unknown[]; shadowRoots?: unknown[] }) => {
      if (n.nodeName === 'INPUT' && (n.attributes ?? []).includes('file')) input = n.backendNodeId
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c as typeof n)
    }
    walk(root)
    assert.ok(input, 'the panel has a file input')
    await r.send('DOM.setFileInputFiles', { files: [file], backendNodeId: input })
  }
  const toast = async () => {
    for (let i = 0; i < 50; i++) {
      const t = await r.find('toast')
      if (t.length) return t[0]
      await r.sleep(100)
    }
    return null
  }

  before(async () => { r = await startManaged({ lang: 'zh' }) })
  after(async () => { if (r) await r.stop() })

  it('puts a 主题 button in the sidebar and starts in the original look', async () => {
    const [btn] = await r.find('btn')
    assert.equal(btn?.text, '主题')
    const dock = await r.evaluate<{ top: number; bottom: number }>(`(() => { const b = document.querySelector('[data-testid="sidebar-settings-dock"]').getBoundingClientRect(); return { top: b.top, bottom: b.bottom } })()`)
    assert.ok(btn.y > dock.top && btn.y < dock.bottom, 'inside the sidebar\'s bottom bar')
    assert.equal(await html('data-skin'), false)
  })

  it('keeps the 主题 button clear of the settings button when the sidebar collapses', async () => {
    const toggle = await r.evaluate<{ x: number; y: number } | null>(`(() => {
      const b = document.querySelector('[data-testid="sidebar-title-region"] button[aria-label*="折叠"], [data-testid="sidebar-title-region"] button[aria-label*="收起"], [data-testid="sidebar-title-region"] button[aria-label*="Collapse"]')
      if (!b) return null
      const rc = b.getBoundingClientRect()
      return { x: rc.x + rc.width / 2, y: rc.y + rc.height / 2 }
    })()`)
    if (!toggle) return
    await r.click(toggle.x, toggle.y)
    await r.waitFor(`document.querySelector('.sidebar-panel')?.getAttribute('data-state') === 'closed'`, 5000)
    await r.sleep(400)
    const [btn] = await r.find('btn')
    assert.ok(btn, '主题 button stays rendered while sidebar is collapsed')
    const rail = await r.evaluate<{ sideRight: number; settingsRight: number }>(`(() => {
      const s = document.querySelector('.sidebar-panel').getBoundingClientRect()
      const gear = document.querySelector('[data-testid="sidebar-settings-dock"] button')?.getBoundingClientRect()
      return { sideRight: s.right, settingsRight: gear ? gear.right : 0 }
    })()`)
    assert.ok(btn.x > rail.sideRight && btn.x > rail.settingsRight, `主题 button (${btn.x}) must sit clear of collapsed rail (${rail.sideRight}) and settings icon (${rail.settingsRight})`)
    const expand = await r.evaluate<{ x: number; y: number } | null>(`(() => {
      const b = document.querySelector('[data-testid="sidebar-title-region"] button[aria-label*="展开"], [data-testid="sidebar-title-region"] button[aria-label*="Expand"], [data-testid="sidebar-title-region"] button')
      if (!b) return null
      const rc = b.getBoundingClientRect()
      return { x: rc.x + rc.width / 2, y: rc.y + rc.height / 2 }
    })()`)
    assert.ok(expand, 'expand sidebar toggle found')
    await r.click(expand.x, expand.y)
    await r.waitFor(`document.querySelector('.sidebar-panel')?.getAttribute('data-state') === 'open'`, 5000)
    await r.sleep(400)
  })

  it('lists the original look and the official themes', async () => {
    await openPanel()
    let rows: string[] = []
    for (let i = 0; i < 50 && rows.length < 6; i++) { rows = (await r.find('row')).map(x => x.text); await r.sleep(100) }
    assert.match(rows[0], /原版 cc-haha/)
    for (const name of ['晨山', '夜港', '纸本', '苔原', '极光']) assert.ok(rows.some(t => t.includes(name)), name)
  })

  it('dresses the window in a theme: colours, picture, translucent sidebar, a reading column', async () => {
    await pick(/夜港/)
    await r.waitFor(`document.documentElement.hasAttribute('data-skin-look')`)
    // cc-haha eases its surfaces' colours; read them once the change has settled.
    await r.waitFor(`/rgba\\(.+, 0\\.\\d+\\)/.test(getComputedStyle(document.querySelector('.sidebar-panel')).backgroundColor)`, 4000).catch(() => {})
    const look = await r.evaluate<{ wall: string; sidebar: string; contentArea: string | null; ground: string | null; bg: string }>(`(() => ({
      wall: getComputedStyle(document.documentElement).getPropertyValue('--skin-wall'),
      sidebar: getComputedStyle(document.querySelector('.sidebar-panel')).backgroundColor,
      contentArea: document.querySelector('#content-area') ? getComputedStyle(document.querySelector('#content-area')).backgroundColor : null,
      ground: document.documentElement.getAttribute('data-skin-ground'),
      bg: getComputedStyle(document.documentElement).getPropertyValue('--cc-bg').trim(),
    }))()`)
    assert.match(look.wall, /blob:/)
    assert.match(look.sidebar, /^rgba\(.+, 0\.\d+\)$/, `sidebar lets the picture through: ${look.sidebar}`)
    if (look.contentArea !== null) {
      assert.match(look.contentArea, /^rgba\(0, 0, 0, 0\)$/, `#content-area must stay transparent so wallpaper shows through: ${look.contentArea}`)
    }
    assert.equal(look.ground, 'light')
    await r.setPalette('dark')
    assert.equal(await r.evaluate(`document.documentElement.getAttribute('data-skin-ground')`), 'dark')
    // cc-haha 0.7.9's 深灰 palette must also resolve to the theme's dark ground.
    await r.setPalette('neutral-dark')
    assert.equal(await r.evaluate(`document.documentElement.getAttribute('data-skin-ground')`), 'dark')
    await r.setPalette('dark')
    await r.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await r.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    for (let i = 0; i < 20 && (await r.find('panel')).length; i++) await r.sleep(100)
    assert.equal((await r.find('panel')).length, 0, 'Escape closes the panel')
    await r.openConversation()
    const column = await r.evaluate<string>(`getComputedStyle(document.querySelector('[data-testid="message-list"] > .chat-scroll-area')).backgroundImage`)
    assert.match(column, /linear-gradient/)
    assert.equal(await r.evaluate<string>(`getComputedStyle(document.body, '::after').display`), 'none', 'hero scrim hides once a conversation is open')
  })

  it('remembers the theme across a reload, with no second panel', async () => {
    await r.evaluate('location.reload()').catch(() => {})
    await r.sleep(1500)
    await r.waitFor(`document.querySelector('[data-testid="sidebar-settings-dock"]')`)
    await r.waitFor(`document.documentElement.hasAttribute('data-skin-look')`)
    assert.equal(await r.evaluate(`document.querySelectorAll('#cc-haha-skin-host').length`), 1)
    assert.equal(r.library.current(), 'official-harbor')
  })

  it('imports a pack chosen in the panel and switches to it', async () => {
    const zip = writeZip(await buildThemePack(design, { data: WEBP, ext: 'webp' }, { createdAt: '2026-10-16T00:00:00Z', id: 'hs-e2e-import' }))
    await chooseFile(zip)
    const t = await toast()
    assert.match(t?.text ?? '', /已导入「端到端」/)
    await r.waitFor(`true`)
    for (let i = 0; i < 30 && r.library.current() !== 'hs-e2e-import'; i++) await r.sleep(100)
    assert.equal(r.library.current(), 'hs-e2e-import')
    // The panel redraws once the new library arrives.
    for (let i = 0; i < 30 && !(await r.find('row')).some(x => x.text.includes('端到端')); i++) await r.sleep(100)
    assert.ok((await r.find('row')).some(x => x.text.includes('端到端')))
  })

  it('refuses a damaged pack and says why', async () => {
    const files = await readZip(writeZip(await buildThemePack(design, { data: WEBP, ext: 'webp' }, { createdAt: '2026-10-16T00:00:00Z', id: 'hs-e2e-broken' })))
    files.set('background.webp', new Uint8Array([9, 9, 9]))
    await r.sleep(4000) // let the previous message go
    await chooseFile(writeZip([...files].map(([path, data]) => ({ path, data }))))
    const t = await toast()
    assert.match(t?.text ?? '', /对不上/)
    assert.equal(r.library.current(), 'hs-e2e-import')
  })

  it('goes back to the original look', async () => {
    await pick(/原版 cc-haha/)
    for (let i = 0; i < 30 && (await html('data-skin')); i++) await r.sleep(100)
    assert.equal(await html('data-skin'), false)
    assert.equal(await r.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--skin-wall')`), '')
    assert.equal(r.library.current(), null)
  })

  const key = async (k: { key: string; code: string; modifiers?: number; windowsVirtualKeyCode?: number }) => {
    for (const type of ['keyDown', 'keyUp']) await r.send('Input.dispatchKeyEvent', { type, ...k })
  }
  const closePanel = async () => {
    for (let i = 0; i < 5 && (await r.find('panel')).length; i++) { await key({ key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await r.sleep(300) }
  }
  const cssVar = (name: string) => r.evaluate<string>(`getComputedStyle(document.documentElement).getPropertyValue(${JSON.stringify(name)}).trim()`)

  it('wears a theme with things in the air, a sticker on the composer, its own code colours, bubbles and corners', async () => {
    await pick(/纸本/)
    await r.waitFor(`document.getElementById('cc-haha-skin-fx')`)
    await closePanel()
    // The sticker belongs to the new-session page: go there.
    // 0.8.0 uses an icon button with data-testid="sidebar-new-session-button"; 0.7.x uses text "新建会话".
    const [nx, ny] = await r.evaluate<[number, number]>(`(() => {
      const byTestId = document.querySelector('[data-testid="sidebar-new-session-button"]')
      const e = byTestId || [...document.querySelectorAll('aside *, nav *, [data-testid="sidebar-shell"] *')].find(x => x.children.length === 0 && x.textContent.trim() === '新建会话')
      const b = (e.closest('button, a, [role="button"]') || e).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]
    })()`)
    await r.click(nx, ny)
    await r.waitFor(`document.querySelector('[data-testid="empty-session-hero"], [data-testid="empty-session-composer-panel"]')`)
    await r.waitFor(`[...document.querySelectorAll('#cc-haha-skin-stickers img')].some(i => i.style.opacity === '1')`, 8000)
    const theme = JSON.parse(readFileSync(join(ROOT, 'themes', 'ink', 'theme.json'), 'utf8'))
    const ground = await r.evaluate<'light' | 'dark'>(`document.documentElement.getAttribute('data-skin-ground')`)
    assert.equal(await cssVar('--color-code-keyword'), theme.syntax[ground].keyword)
    assert.equal(await cssVar('--color-terminal-ansi-red'), theme.terminal[ground].red)
    // Ink uses the paper profile, whose resolved bubble style is tint (--cc-ac-soft).
    assert.equal((await cssVar('--color-surface-user-msg')).toLowerCase(), theme.variants[ground]['--cc-ac-soft'].toLowerCase(), 'the paper profile bubble')
    // The sticker sits on the composer's top edge, at its right end, in front of it.
    const geo = await r.evaluate<{ s: DOMRect; c: DOMRect }>(`(() => ({ s: document.querySelector('#cc-haha-skin-stickers img').getBoundingClientRect().toJSON(), c: [...document.querySelectorAll('[data-testid="empty-session-composer-panel"], [data-testid="chat-input-panel"]')].find(e => !e.closest('[inert]')).getBoundingClientRect().toJSON() }))()`)
    assert.ok(geo.s.bottom > geo.c.top && geo.s.top < geo.c.top && geo.s.right <= geo.c.right, JSON.stringify(geo))
    // A new session opened from the sidebar has the new-session look: the greeting keeps its backing.
    // 0.7.4 opens it in a tab on the conversation page; from 0.7.5 it is the new-session page itself,
    // over the last conversation, which cc-haha keeps mounted but inert. Both count as the new-session page.
    assert.notEqual(await r.evaluate<string>(`getComputedStyle(document.body, '::after').display`), 'none', 'the backing behind the greeting')
    const liveChatSurface = await r.evaluate<string | null>(`(() => {
      const el = [...document.querySelectorAll('[data-testid="session-chat-surface"]')].find(e => !e.closest('[inert], [hidden]'))
      return el ? getComputedStyle(el).backgroundColor : null
    })()`)
    if (liveChatSurface !== null) {
      const home = await cssVar('--skin-home')
      assert.match(liveChatSurface, new RegExp(`, ${Number(home)}\\)$|^rgba\\(0, 0, 0, 0\\)$|, 0\\)$`), `as open as the new-session page (${liveChatSurface}, home ${home})`)
    } else {
      const home = await cssVar('--skin-home')
      const homeSurface = await r.evaluate<string | null>(`(() => {
        const el = [...document.querySelectorAll(':is(div:has(> [data-testid="empty-session-composer-shell"]):not(.scrollbar-autohide), div:has(> div.scrollbar-autohide > [data-testid="empty-session-composer-shell"]))')].find(e => !e.closest('[inert], [hidden]'))
        return el ? getComputedStyle(el).backgroundColor : null
      })()`)
      assert.ok(homeSurface !== null, 'new-session home surface exists')
      assert.match(homeSurface, new RegExp(`, ${Number(home)}\\)$|^rgba\\(0, 0, 0, 0\\)$|, 0\\)$`), `new-session home surface lets wallpaper through (${homeSurface}, home ${home})`)
    }
    // Opening an opaque overlay page (Settings) must hide foreground stickers and pause/hide background effects,
    // then restore both cleanly upon returning to the new-session page.
    const settingsBtn = await r.evaluate<{ x: number; y: number } | null>(`(() => {
      const b = document.querySelector('[data-testid="sidebar-settings-dock"] button')
      if (!b) return null
      const rc = b.getBoundingClientRect()
      return { x: rc.x + rc.width / 2, y: rc.y + rc.height / 2 }
    })()`)
    if (settingsBtn) {
      await r.click(settingsBtn.x, settingsBtn.y)
      await r.waitFor(`document.querySelector('[data-testid="desktop-settings-root"]')`, 8000)
      await r.waitFor(`[...document.querySelectorAll('#cc-haha-skin-stickers img')].every(i => i.style.opacity === '0')`, 5000)
      assert.equal(await r.evaluate<string>(`document.getElementById('cc-haha-skin-fx')?.style.opacity ?? ''`), '0', 'ambient effects pause/hide behind opaque Settings page')
      const [bx, by] = await r.evaluate<[number, number]>(`(() => {
        const byTestId = document.querySelector('[data-testid="sidebar-new-session-button"]')
        const e = byTestId || [...document.querySelectorAll('aside *, nav *, [data-testid="sidebar-shell"] *')].find(x => x.children.length === 0 && x.textContent.trim() === '新建会话')
        const b = (e.closest('button, a, [role="button"]') || e).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]
      })()`)
      await r.click(bx, by)
      await r.waitFor(`document.querySelector('[data-testid="empty-session-hero"], [data-testid="empty-session-composer-panel"]')`, 8000)
      await r.waitFor(`[...document.querySelectorAll('#cc-haha-skin-stickers img')].some(i => i.style.opacity === '1')`, 5000)
      assert.equal(await r.evaluate<string>(`document.getElementById('cc-haha-skin-fx')?.style.opacity ?? ''`), '1', 'ambient effects restore on returning to new-session page')
    }
  })

  it('previews a theme while the pointer is on it, and puts the chosen one back after', async () => {
    await openPanel()
    const before = await cssVar('--cc-bg')
    const row = (await r.find('row')).find(x => /极光/.test(x.text))!
    await r.send('DOM.scrollIntoViewIfNeeded', { backendNodeId: row.backendNodeId }).catch(() => {})
    const { model } = await r.send<{ model: { content: number[] } }>('DOM.getBoxModel', { backendNodeId: row.backendNodeId })
    const rx = (model.content[0] + model.content[2]) / 2, ry = (model.content[1] + model.content[5]) / 2
    await r.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rx, y: ry })
    await r.waitFor(`getComputedStyle(document.documentElement).getPropertyValue('--cc-bg').trim() !== ${JSON.stringify(before)}`, 5000)
    assert.equal(r.library.current(), 'official-ink', 'a preview is not a choice')
    await r.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1300, y: 420 })
    await r.waitFor(`getComputedStyle(document.documentElement).getPropertyValue('--cc-bg').trim() === ${JSON.stringify(before)}`, 5000)
    await closePanel()
  })

  it('keeps someone’s own adjustments across a reload, and puts the theme back as made', async () => {
    await openTab('appearance')
    const summary = (await r.find('sum')).find(x => x.text.includes('我的微调'))!
    await r.clickNode(summary.backendNodeId)
    await r.sleep(300)
    const box = (await r.find('check')).find(x => x.text.includes('显示挂件'))!
    await r.clickNode(box.backendNodeId)
    for (let i = 0; i < 30 && r.library.tweaks('official-ink').stickers; i++) await r.sleep(100)
    assert.equal(r.library.tweaks('official-ink').stickers, false)
    await r.waitFor(`!document.querySelector('#cc-haha-skin-stickers img')`, 5000)
    await r.evaluate('location.reload()').catch(() => {})
    await r.sleep(1500)
    await r.waitFor(`document.documentElement.hasAttribute('data-skin-look')`)
    assert.equal(await r.evaluate(`Boolean(document.querySelector('#cc-haha-skin-stickers img'))`), false)
    await openTab('appearance')
    const sum2 = (await r.find('sum')).find(x => x.text.includes('我的微调'))!
    await r.clickNode(sum2.backendNodeId)
    await r.sleep(300)
    const reset = (await r.find('chip')).find(x => x.text.includes('恢复主题原样'))!
    await r.clickNode(reset.backendNodeId)
    for (let i = 0; i < 30 && !r.library.tweaks('official-ink').stickers; i++) await r.sleep(100)
    assert.equal(r.library.settings().tweaks['official-ink'], undefined)
    await closePanel()
  })

  it('puts the theme’s pet into cc-haha’s pet folder when asked', async () => {
    await openTab('settings')
    const put = (await r.find('chip')).find(x => x.text.includes('放进 cc-haha'))!
    await r.clickNode(put.backendNodeId)
    const t = await toast()
    assert.match(t?.text ?? '', /红纸鹤/)
    const dir = join(r.configDir, 'cc-haha', 'pets', 'theme-official-ink')
    assert.ok(existsSync(join(dir, 'pet.json')) && existsSync(join(dir, 'pet.png')))
    await closePanel()
  })

  it('opens and closes the panel with Alt+Shift+T', async () => {
    await closePanel()
    await r.sleep(300)
    assert.equal((await r.find('panel')).length, 0, 'closed to begin with')
    // The window has to have the keyboard: in a virtual display another window (cc-haha's pet window,
    // for one) can hold it, so the page is told it is focused, and a second press is allowed.
    await r.send('Page.bringToFront').catch(() => {})
    await r.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
    for (let tries = 0; tries < 2 && !(await r.find('panel')).length; tries++) {
      await key({ key: 'T', code: 'KeyT', modifiers: 9, windowsVirtualKeyCode: 84 })
      for (let i = 0; i < 30 && !(await r.find('panel')).length; i++) await r.sleep(100)
    }
    // The panel redraws once the fresh theme list arrives (replaceWith); let that settle before checking.
    await r.sleep(250)
    assert.ok((await r.find('panel')).length, 'opened')
    await r.sleep(400)
    await key({ key: 'T', code: 'KeyT', modifiers: 9, windowsVirtualKeyCode: 84 })
    for (let i = 0; i < 30 && (await r.find('panel')).length; i++) await r.sleep(100)
    assert.equal((await r.find('panel')).length, 0, 'closed again')
  })

  it('switches between a day and a night theme by the clock', async () => {
    r.library.setSchedule({ on: true, day: 'official-dawn', night: 'official-harbor', dayAt: '07:00', nightAt: '19:00' })
    await r.manager.tick(new Date(2026, 9, 19, 12, 0))
    assert.equal(r.library.current(), 'official-dawn')
    await r.manager.tick(new Date(2026, 9, 19, 12, 30))
    assert.equal(r.library.current(), 'official-dawn', 'nothing happens until the part of the day changes')
    await r.manager.tick(new Date(2026, 9, 19, 20, 0))
    assert.equal(r.library.current(), 'official-harbor')
    await r.waitFor(`getComputedStyle(document.documentElement).getPropertyValue('--skin-wall').includes('blob:')`)
    r.library.setSchedule({ on: false })
  })

  it('holds the picture still when the system asks for less motion', async () => {
    const animated = await r.evaluate<string>(`getComputedStyle(document.body, '::before').animationName`)
    assert.equal(animated, 'cc-haha-skin-drift')
    await r.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    assert.equal(await r.evaluate<string>(`getComputedStyle(document.body, '::before').animationName`), 'none')
    await r.send('Emulation.setEmulatedMedia', { features: [] })
  })

  it('opens the themes folder through the manager, nothing else', async () => {
    await openPanel()
    const folder = (await r.find('act')).find(x => x.text === '主题文件夹')!
    await r.click(folder.x, folder.y)
    for (let i = 0; i < 20 && !r.opened.length; i++) await r.sleep(100)
    assert.deepEqual(r.opened, [r.library.themesDir])
  })

  it('closes cc-haha when the manager lets go of the pipe', async () => {
    const result = await r.stop()
    assert.equal(result.status, 'closed')
    r = null as unknown as Run
  })
})
