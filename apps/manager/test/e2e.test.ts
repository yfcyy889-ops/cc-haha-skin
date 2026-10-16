// The manager against a real cc-haha. Runs when CC_HAHA_APP points at cc-haha's
// executable and a display is available (Xvfb is fine); skipped otherwise.
//
//   CC_HAHA_APP="/opt/Claude Code Haha/claude-code-desktop" DISPLAY=:99 npm test
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { buildThemePack, readZip, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { APP, startManaged, type Run } from './harness.ts'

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
    if ((await r.find('panel')).length) return
    const [btn] = await r.find('btn')
    await r.click(btn.x, btn.y)
    for (let i = 0; i < 30 && !(await r.find('row')).length; i++) await r.sleep(100)
  }
  const pick = async (pattern: RegExp) => {
    await openPanel()
    for (let i = 0; i < 30; i++) {
      const row = (await r.find('row')).find(x => pattern.test(x.text))
      if (row) { await r.click(row.x, row.y); return }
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
    const look = await r.evaluate<{ wall: string; sidebar: string; ground: string | null; bg: string }>(`(() => ({
      wall: getComputedStyle(document.documentElement).getPropertyValue('--skin-wall'),
      sidebar: getComputedStyle(document.querySelector('.sidebar-panel')).backgroundColor,
      ground: document.documentElement.getAttribute('data-skin-ground'),
      bg: getComputedStyle(document.documentElement).getPropertyValue('--cc-bg').trim(),
    }))()`)
    assert.match(look.wall, /blob:/)
    assert.match(look.sidebar, /^rgba\(.+, 0\.\d+\)$/, `sidebar lets the picture through: ${look.sidebar}`)
    assert.equal(look.ground, 'light')
    await r.setPalette('dark')
    assert.equal(await r.evaluate(`document.documentElement.getAttribute('data-skin-ground')`), 'dark')
    await r.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await r.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    for (let i = 0; i < 20 && (await r.find('panel')).length; i++) await r.sleep(100)
    assert.equal((await r.find('panel')).length, 0, 'Escape closes the panel')
    await r.openConversation()
    const column = await r.evaluate<string>(`getComputedStyle(document.querySelector('[data-testid="message-list"] > .chat-scroll-area')).backgroundImage`)
    assert.match(column, /linear-gradient/)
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
