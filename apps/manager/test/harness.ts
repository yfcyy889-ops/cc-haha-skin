// Drive a real cc-haha through the manager, for the end-to-end test and for
// the screenshots in docs/. Needs cc-haha's executable (CC_HAHA_APP) and a
// display (DISPLAY, e.g. Xvfb); everything it writes goes to a temporary home.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Library } from '../src/library.ts'
import { Manager } from '../src/manager.ts'
import { officialNames, officialTags } from '../src/main.ts'

export const APP = process.env.CC_HAHA_APP ?? ''
export const ROOT = join(import.meta.dirname, '..', '..', '..')

type Node = { nodeId: number; backendNodeId: number; nodeName: string; attributes?: string[]; children?: Node[]; shadowRoots?: Node[]; nodeValue?: string }

/** A short conversation in Claude Code's transcript format, so the conversation page has something to show. */
export function writeConversation(configDir: string, cwd: string, lang: 'zh' | 'en' = 'zh') {
  const sid = randomUUID()
  const dir = join(configDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(dir, { recursive: true })
  mkdirSync(cwd, { recursive: true })
  let parent: string | null = null
  let t = Date.parse('2026-10-16T09:00:00Z')
  const lines: object[] = []
  const base = () => ({ parentUuid: parent, isSidechain: false, userType: 'external', cwd, sessionId: sid, version: '2.1.0', gitBranch: 'main', timestamp: new Date(t += 4000).toISOString() })
  const user = (content: unknown) => { const uuid = randomUUID(); lines.push({ ...base(), type: 'user', message: { role: 'user', content }, uuid }); parent = uuid }
  const asst = (content: unknown) => { const uuid = randomUUID(); lines.push({ ...base(), type: 'assistant', message: { id: 'msg_' + uuid.slice(0, 8), type: 'message', role: 'assistant', model: 'claude-sonnet-4-5', content, stop_reason: 'end_turn', usage: { input_tokens: 1200, output_tokens: 300 } }, requestId: 'req_' + uuid.slice(0, 8), uuid }); parent = uuid }
  const zh = lang === 'zh'
  user(zh ? '帮我看看为什么首页的按钮在暗色主题下看不清' : 'Why is the home button hard to read in the dark theme?')
  asst([{ type: 'text', text: zh ? '我先看一下按钮的样式定义。' : 'Let me look at how the button is styled first.' }, { type: 'tool_use', id: 'toolu_1', name: 'Read', input: { file_path: cwd + '/src/Button.css' } }])
  user([{ type: 'tool_result', tool_use_id: 'toolu_1', content: '.btn {\n  color: #6b6b6b;\n  background: #2a2a2a;\n}' }])
  asst([{ type: 'text', text: zh
    ? '问题在这里：文字颜色 `#6b6b6b` 和背景 `#2a2a2a` 的对比度只有 2.9:1，低于 4.5:1。改成用主题变量：\n\n```css\n.btn {\n  color: var(--color-text-primary);\n  background: var(--color-surface);\n}\n```\n\n这样换任何主题都能看清。要我直接改吗？'
    : 'Here is the problem: `#6b6b6b` on `#2a2a2a` is only 2.9:1, below 4.5:1. Use the theme variables instead:\n\n```css\n.btn {\n  color: var(--color-text-primary);\n  background: var(--color-surface);\n}\n```\n\nThat stays readable in every theme. Shall I make the change?' }])
  user(zh ? '改吧' : 'Go ahead')
  asst([{ type: 'tool_use', id: 'toolu_2', name: 'Edit', input: { file_path: cwd + '/src/Button.css', old_string: '  color: #6b6b6b;\n  background: #2a2a2a;', new_string: '  color: var(--color-text-primary);\n  background: var(--color-surface);' } }])
  user([{ type: 'tool_result', tool_use_id: 'toolu_2', content: 'The file has been updated.' }])
  asst([{ type: 'text', text: zh ? '改好了。按钮现在跟着主题走，暗色下对比度 12.6:1。' : 'Done. The button now follows the theme; in dark it is 12.6:1.' }])
  writeFileSync(join(dir, sid + '.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n')
}

export type Run = Awaited<ReturnType<typeof startManaged>>

export async function startManaged(opts: { lang?: 'zh' | 'en'; dataDir?: string; width?: number; height?: number } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'cc-haha-skin-e2e-'))
  const configDir = join(home, 'claude')
  writeConversation(configDir, join(home, 'work', 'demo-app'), opts.lang ?? 'zh')
  const roaming = join(home, 'roaming'), local = join(home, 'local'), cfg = join(home, 'config'), cache = join(home, 'cache')
  for (const dir of [roaming, local, cfg, cache]) mkdirSync(dir, { recursive: true })
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: roaming,
    LOCALAPPDATA: local,
    XDG_CONFIG_HOME: cfg,
    XDG_CACHE_HOME: cache,
    CLAUDE_CONFIG_DIR: configDir,
    LANG: opts.lang === 'en' ? 'en_US.UTF-8' : 'zh_CN.UTF-8',
    LANGUAGE: opts.lang === 'en' ? 'en' : 'zh_CN',
  }
  const logs: string[] = []
  const library = new Library({ dataDir: opts.dataDir ?? join(home, 'skin'), officialDir: join(ROOT, 'themes'), officialNames: officialNames(), officialTags: officialTags(), log: l => logs.push(l), petsRoot: join(configDir, 'cc-haha', 'pets') })
  const opened: string[] = []
  const manager = new Manager({
    app: APP, env, library, log: l => logs.push(l), openFolder: p => opened.push(p),
    args: [
      `--user-data-dir=${join(home, 'electron')}`,
      '--no-sandbox',
      `--lang=${opts.lang === 'en' ? 'en-US' : 'zh-CN'}`,
      // Keep animations and hit testing live even when Windows fully occludes the test window.
      ...(process.env.CC_HAHA_OFFSCREEN === '1' ? [
        '--window-position=-32000,-32000',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-background-timer-throttling',
        '--disable-features=CalculateNativeWinOcclusion',
      ] : []),
    ],
  })
  const done = manager.run()
  const cdp = () => manager.connection.cdp!
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
  async function session(): Promise<string> {
    for (let i = 0; i < 100; i++) {
      const s = manager.connection.sessions[0]
      if (s) return s
      await sleep(200)
    }
    throw new Error('cc-haha opened no window; log:\n' + logs.join('\n'))
  }
  const sid = await session()
  const send = <T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}) => cdp().send<T>(method, params, sid)
  await send('Emulation.setDeviceMetricsOverride', { width: opts.width ?? 1440, height: opts.height ?? 900, deviceScaleFactor: 1, mobile: false })
  /** Evaluate in the page's main world. */
  async function evaluate<T = unknown>(expression: string): Promise<T> {
    const r = await send<{ result: { value: T }; exceptionDetails?: unknown }>('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400))
    return r.result.value
  }
  async function waitFor(expression: string, timeoutMs = 20_000) {
    const end = Date.now() + timeoutMs
    for (;;) {
      if (await evaluate<boolean>(`Boolean(${expression})`).catch(() => false)) return
      if (Date.now() > end) throw new Error(`timed out waiting for ${expression}; log:\n${logs.slice(-20).join('\n')}`)
      await sleep(200)
    }
  }
  /** Centres of elements with a class, including inside the panel's closed shadow root (the protocol sees through it). */
  async function find(cls: string): Promise<Array<{ x: number; y: number; text: string; attrs: Record<string, string>; backendNodeId: number }>> {
    const { root } = await send<{ root: Node }>('DOM.getDocument', { depth: -1, pierce: true })
    const hits: Node[] = []
    const textOf = (n: Node): string => (n.nodeValue ?? '') + (n.children ?? []).map(textOf).join('')
    const walk = (n: Node) => {
      const a = n.attributes ?? []
      const i = a.indexOf('class')
      if (i >= 0 && a[i + 1].split(/\s+/).includes(cls)) hits.push(n)
      for (const c of n.children ?? []) walk(c)
      for (const c of n.shadowRoots ?? []) walk(c)
    }
    walk(root)
    const out = []
    for (const n of hits) {
      try {
        const { model } = await send<{ model: { content: number[] } }>('DOM.getBoxModel', { backendNodeId: n.backendNodeId })
        const q = model.content
        const attrs: Record<string, string> = {}
        for (let i = 0; i + 1 < (n.attributes ?? []).length; i += 2) attrs[n.attributes![i]] = n.attributes![i + 1]
        out.push({ x: (q[0] + q[2]) / 2, y: (q[1] + q[5]) / 2, text: textOf(n).trim(), attrs, backendNodeId: n.backendNodeId })
      } catch { /* not rendered */ }
    }
    return out
  }
  async function click(x: number, y: number) {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  }
  async function clickNode(backendNodeId: number) {
    await send('DOM.scrollIntoViewIfNeeded', { backendNodeId }).catch(() => {})
    const { model } = await send<{ model: { content: number[] } }>('DOM.getBoxModel', { backendNodeId })
    const q = model.content
    await click((q[0] + q[2]) / 2, (q[1] + q[5]) / 2)
  }
  async function shot(path: string) {
    const r = await send<{ data: string }>('Page.captureScreenshot', { format: path.endsWith('.png') ? 'png' : 'jpeg', quality: 90 })
    writeFileSync(path, Buffer.from(r.data, 'base64'))
  }
  /** Open the conversation writeConversation() left (by its title, not just the first entry in the sidebar). */
  async function openConversation() {
    const [x, y] = await evaluate<[number, number]>(`(() => {
      const items = [...document.querySelectorAll('[data-sidebar-session-id]')]
      const it = items.find(e => /帮我看看|Why is the home button/.test(e.textContent)) || items[0]
      const r = it.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]
    })()`)
    await click(x, y)
    await waitFor(`document.querySelector('[data-testid="message-list"] .markdown-prose')`)
    await sleep(600)
  }
  async function setPalette(palette: string) {
    // What cc-haha's appearance setting does to the page.
    await evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(palette)}`)
    await sleep(300)
  }
  async function stop() {
    manager.stop()
    return done
  }
  await waitFor(`document.querySelector('[data-testid="sidebar-settings-dock"]')`)
  return { manager, library, home, configDir, logs, opened, send, evaluate, waitFor, find, click, clickNode, shot, openConversation, setPalette, stop, done, sleep }
}
