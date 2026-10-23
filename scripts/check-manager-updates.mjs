// Isolated renderer fixture in headless Chromium. No cc-haha or user profile.
// PLAYWRIGHT_MODULE points to an existing optional development-only install.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const out = resolve(process.env.MANAGER_CHECK_OUT || join(root, 'dist/check-manager'))
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end('<!doctype html><html lang="zh-CN"><head><title>换肤器更新面板 · 隔离测试</title></head><body style="margin:0;background:#eef1ed;font-family:system-ui;color:#384233"><main style="margin:45px 420px"><h1>更新面板验证</h1><p>仅包含测试数据，没有启动 cc-haha。</p></main></body></html>')
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) })
  const page = await browser.newPage({ viewport: { width: 1100, height: 820 }, reducedMotion: 'reduce' })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.evaluate(() => {
    // Production keeps its shadow root closed; open only this disposable fixture.
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function (options) { return attach.call(this, { ...options, mode: 'open' }) }
    globalThis.sent = []
    globalThis.__ccHahaSkinSend = text => globalThis.sent.push(JSON.parse(text))
  })
  await page.addScriptTag({ content: readFileSync(join(root, 'apps/manager/src/renderer.js'), 'utf8') })
  const view = { version: '0.1.0-dev.0', status: 'available', latest: '0.1.0-test.1', notes: '测试说明 <img src=x onerror=alert(1)>', autoCheck: true, autoInstall: false, installable: true, local: false, pending: null }
  await page.evaluate(update => {
    globalThis.__ccHahaSkin.receive({ t: 'library', themes: [], current: null, update })
    const shadow = document.querySelector('#cc-haha-skin-host').shadowRoot
    shadow.querySelector('.btn').click()
    shadow.querySelector('.updates').open = true
  }, view)
  const panel = page.locator('#cc-haha-skin-host .panel')
  const section = page.locator('#cc-haha-skin-host .updates')
  assert.match(await section.innerText(), /版本与更新/)
  assert.equal(await section.locator('input[type=checkbox]').nth(0).isChecked(), true)
  assert.equal(await section.locator('input[type=checkbox]').nth(1).isChecked(), false)
  assert.equal(await section.locator('.update-notes img').count(), 0)
  await section.getByRole('button', { name: '检查更新', exact: true }).evaluate(node => node.click())
  await section.locator('input[type=checkbox]').nth(1).evaluate(node => node.click())
  assert.ok(await page.evaluate(() => globalThis.sent.some(m => m.t === 'update-check')))
  assert.ok(await page.evaluate(() => globalThis.sent.some(m => m.t === 'update-config' && m.autoInstall === true)))
  await section.locator('input[type=file]').setInputFiles({ name: 'test.zip', mimeType: 'application/zip', buffer: Buffer.from('program-package-fixture') })
  await page.waitForFunction(() => globalThis.sent.some(m => m.t === 'update-import'))
  assert.equal(await page.evaluate(() => globalThis.sent.filter(m => m.t === 'update-download').length), 0)
  await page.evaluate(update => globalThis.__ccHahaSkin.receive({ t: 'updates', update: { ...update, notes: '', local: true } }), view)
  assert.match(await section.innerText(), /确认来源可信/)
  await section.getByRole('button', { name: '确认安装这个更新包', exact: true }).evaluate(node => node.click())
  assert.equal(await page.evaluate(() => globalThis.sent.filter(m => m.t === 'update-download').length), 1)
  mkdirSync(out, { recursive: true })
  await page.screenshot({ path: join(out, 'manager-updates-zh.png') })
  await page.evaluate(update => {
    document.documentElement.lang = 'en'
    globalThis.__ccHahaSkin.receive({ t: 'updates', update: { ...update, status: 'ready', pending: update.latest } })
  }, view)
  assert.match(await section.innerText(), /Version & updates/)
  assert.match(await section.innerText(), /Quit cc-haha normally/)
  assert.equal(await section.getByRole('button', { name: 'Check for updates', exact: true }).isDisabled(), true)
  await page.screenshot({ path: join(out, 'manager-updates-en.png') })
  await page.evaluate(update => globalThis.__ccHahaSkin.receive({ t: 'updates', update: { ...update, installable: false } }), view)
  assert.match(await section.innerText(), /run the new cc-haha-skin-setup.cmd once/)
  assert.equal(await section.getByRole('button', { name: 'Download for the next start', exact: true }).isDisabled(), true)
  const box = await panel.boundingBox()
  assert.ok(box && box.y >= 0 && box.y + box.height <= 820, 'panel fits the fixture viewport')
  assert.deepEqual(errors, [])
  console.log(`manager update panel: Chinese/English, switches, local confirmation, ready/source states passed; screenshots → ${out}`)
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
