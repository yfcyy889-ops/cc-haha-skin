// The screenshots of cc-haha in docs/images/manager-*.webp: the real cc-haha,
// opened through the manager, with the official themes picked in its own
// 主题 / Themes panel. See docs/screenshots.md.
//
//   CC_HAHA_APP="/opt/Claude Code Haha/claude-code-desktop" DISPLAY=:99 \
//     node --experimental-strip-types apps/manager/test/screenshots.ts [out-dir]
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, startManaged, type Run } from './harness.ts'

const OUT = process.argv[2] ?? join(ROOT, 'docs', 'images')

type Shot = { file: string; theme: RegExp; palette: 'white' | 'dark'; scene: 'home' | 'chat' | 'panel' }
// New-session pages first: that is where cc-haha opens; conversations last.
const PLAN: Record<'zh' | 'en', Shot[]> = {
  zh: [
    { file: 'manager-harbor-home-zh', theme: /夜港/, palette: 'dark', scene: 'home' },
    { file: 'manager-ink-home-zh', theme: /纸本/, palette: 'white', scene: 'home' },
    { file: 'manager-panel-zh', theme: /极光/, palette: 'dark', scene: 'panel' },
    { file: 'manager-harbor-chat-zh', theme: /夜港/, palette: 'dark', scene: 'chat' },
  ],
  en: [
    { file: 'manager-aurora-home-en', theme: /Aurora/, palette: 'dark', scene: 'home' },
    { file: 'manager-sunset-home-en', theme: /Sunset Sea/, palette: 'white', scene: 'home' },
    { file: 'manager-stardust-home-en', theme: /Stardust/, palette: 'dark', scene: 'home' },
    { file: 'manager-dawn-chat-en', theme: /Dawn Hills/, palette: 'white', scene: 'chat' },
  ],
}

async function panel(r: Run, open: boolean) {
  // The panel redraws when the theme list arrives; look twice before trusting what is seen.
  const shown = async () => (await r.find('panel')).length > 0 || (await r.sleep(250), (await r.find('panel')).length > 0)
  for (let i = 0; i < 5; i++) {
    if ((await shown()) === open) return
    if (open) { const [b] = await r.find('btn'); await r.click(b.x, b.y) }
    else for (const type of ['keyDown', 'keyUp']) await r.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await r.sleep(400)
  }
}

async function pick(r: Run, theme: RegExp) {
  await panel(r, true)
  for (let i = 0; i < 50; i++) {
    const row = (await r.find('row')).find(x => theme.test(x.text))
    if (row) { await r.click(row.x, row.y); break }
    await r.sleep(100)
  }
  await r.waitFor(`document.documentElement.hasAttribute('data-skin-look')`)
}

async function shoot(r: Run, file: string) {
  // 1440×900 window, saved at 1200 wide.
  const res = await r.send<{ data: string }>('Page.captureScreenshot', { format: 'webp', quality: 86, clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1200 / 1440 } })
  writeFileSync(join(OUT, file + '.webp'), Buffer.from(res.data, 'base64'))
  console.log('wrote', file)
}

for (const lang of ['zh', 'en'] as const) {
  const r = await startManaged({ lang })
  try {
    await r.sleep(1000)
    for (const s of PLAN[lang]) {
      await pick(r, s.theme)
      await panel(r, false)
      await r.setPalette(s.palette)
      if (s.scene === 'chat') await r.openConversation()
      if (s.scene === 'panel') await panel(r, true)
      await r.sleep(900)
      await shoot(r, s.file)
      if (s.scene === 'panel') await panel(r, false)
    }
  } finally {
    await r.stop()
  }
}
process.exit(0)
