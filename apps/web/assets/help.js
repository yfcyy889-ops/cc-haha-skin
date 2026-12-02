import { LANG, REPO, copy, esc, renderChrome } from './site.js'
import { c } from './community-i18n.js'
import { mountDownloadCard, primaryDownloadFor } from '../shared/downloads.js'
import { mountMcpPromptBuilder } from '../shared/mcp-prompt-builder.js'

renderChrome({ base: '../', active: 'help' })
const helpMcpBuilderHost = document.getElementById('helpMcpBuilder')
if (helpMcpBuilderHost) {
  mountMcpPromptBuilder(helpMcpBuilderHost, {
    lang: LANG,
    onCopy: text => copy(text, c('已复制专属 MCP 指令，直接粘贴发给你的 AI 助手即可！', 'Copied your custom MCP prompt — paste straight into your AI assistant!')),
  })
}
document.getElementById('patchLink').href = `${REPO}/tree/main/integrations/cc-haha`
document.getElementById('managerLink').href = `${REPO}/tree/main/apps/manager`
document.getElementById('roadmapLink').href = `${REPO}/blob/main/ROADMAP.md`

// Attach one-click copy buttons to every copyable prompt/command block in /help/#mcp.
for (const pre of document.querySelectorAll('pre[data-copy-pre]')) {
  const wrap = document.createElement('div')
  wrap.className = 'code-wrap'
  pre.before(wrap)
  wrap.append(pre)
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'pre-copy-btn'
  btn.textContent = c('复制', 'Copy')
  btn.addEventListener('click', () => {
    const scoped = pre.querySelector(LANG === 'en' ? '.bi-en' : '.bi-zh')
    const text = (scoped ? scoped.textContent : pre.textContent || '').trim()
    if (!text) return
    copy(text, c('已复制到剪贴板，可直接发给 AI 助手或粘贴到终端。', 'Copied to clipboard — paste straight into your AI assistant or terminal.'))
  })
  wrap.append(btn)
}

// Keep dynamic help facts synchronized with the current Studio, Detail, Library & cross-platform manager UI.
const makeSteps = document.querySelectorAll('#make ol li')
if (makeSteps[1]) {
  makeSteps[1].textContent = c(
    '画布上方工具栏提供柔和、鲜明、素雅三套候选配色，点一套即可切换；按住“按住对比原版”可随时核对原版 cc-haha，拖动“摆好图片”方框调整构图，“阅读面”越高，文字底面越实。',
    'Above the canvas sit three palettes (Soft, Vivid and Quiet). Hold “Hold original” anytime to compare with unmodified cc-haha, drag the framing box to adjust composition, and raise the reading surface for clearer text.'
  )
}
if (makeSteps[2]) {
  makeSteps[2].textContent = c(
    '想更有氛围：在“装饰”里直接套用 8 套大师双层氛围套装，或从 21 种物理动效里自由叠层与调风场，上传挂件（白底一键去底）或一只桌宠；“细调”里可换消息气泡、输入框发光和代码配色。',
    'For atmosphere, pick one of 8 dual-layer presets in Decor or combine any of the 21 live effects with wind controls, stickers (with one-click backdrop removal) and a desktop pet; Tune covers bubbles, glow and syntax colours.'
  )
}
if (makeSteps[3]) {
  makeSteps[3].textContent = c(
    '没有合适的图：在“基础”里选 12 种程序艺术图案（光晕、大马士革、青海波、弥散极光、地形等高线、和纸纤维、水磨石韵……）并调纹理疏密与换排列；再到“部件”里选 16 套边框花纹、鎏金/星辉/素雅三质感与自由配色。',
    'No picture handy? Pick from 12 procedural patterns in Basic (glow, damask, seigaiha, mesh aura, contour lines, washi paper, terrazzo…) with scale and reseed controls, then choose from 16 ornament sets with Gilt/Glow/Flat finishes in Parts.'
  )
}
const useLead = document.querySelector('#use > p')
if (useLead) {
  useLead.textContent = c(
    '在主题库里按风格、明暗、色系或特性（有动效/有花纹/有挂件/有桌宠）筛选，卡片底部可直接原地切换浅/深色预览；点进详情页可用“对比原版”分屏拉帘、点击色卡复制 HEX 或展开全部 61 个颜色变量。',
    'Filter the library by style, tone, colour or features (effects, ornaments, stickers, pet) and flip any card between light and dark in place. Open a theme page to drag the “Compare original” split curtain, copy HEX swatches or inspect all 61 CSS variables.'
  )
}
const submitLead = document.querySelector('#submit > p')
if (submitLead) {
  submitLead.textContent = c(
    '投稿需要先登录账号（支持邮箱密码、Google、GitHub、X，以当前站点开通的登录方式为准；邮箱账号需先验证）。在工坊过完“导出前体检”与可读性后，点“导出 → 投稿到主题库”即可提交。',
    'Submitting requires signing in (email/password, Google, GitHub or X, depending on enabled methods; email accounts must verify first). Once the studio pre-export checklist and readability checks pass, click “Submit to library” under Export.'
  )
}
const installNotes = document.querySelectorAll('#install > p')
const installHead = document.querySelector('#install h2')
if (installHead && !document.getElementById('helpDownloadMount')) {
  const mount = document.createElement('div')
  mount.id = 'helpDownloadMount'
  mount.dataset.cardId = 'helpDownloadCard'
  installHead.after(mount)
  mountDownloadCard(mount, {
    base: '../',
    onLoaded(manifest) {
      const firstInstallLi = document.querySelector('#install ol li:first-child')
      if (firstInstallLi && manifest) {
        const primary = primaryDownloadFor(manifest, '../')
        const file = primary?.file || manifest.windowsExe?.file || manifest.windowsZip?.file || 'cc-haha-skin-Setup.exe'
        firstInstallLi.innerHTML = c(
          '点击上方卡片直接下载 <code>{file}</code> 并双击运行（也可从 <a href="{repo}/releases" rel="noopener">GitHub Releases</a> 获取镜像）。它会自动找到你装的 cc-haha，在桌面和开始菜单生成带专属图标的「cc-haha（主题版）」快捷方式，仅安装在用户目录，免管理员权限、不联网。',
          'Download <code>{file}</code> directly from the card above and run it (or use <a href="{repo}/releases" rel="noopener">GitHub Releases</a> as a mirror). It locates cc-haha automatically and adds a “cc-haha (themes)” shortcut with its own icon in your user folder — no admin rights, no network access.',
          { file: esc(file), repo: REPO },
        )
      }
    },
  })
}
if (installNotes[2]) {
  installNotes[2].textContent = c(
    '点“cc-haha（主题版）”之前，先完全退出正在运行的 cc-haha（包括托盘图标）。Windows 提供免管理员安装器与 .cmd 脚本；macOS 和 Linux 现也提供用户级安装脚本 apps/manager/unix/install.sh（不改原版文件、无需 sudo，macOS 真机待实测）。',
    'Quit any running cc-haha window (including the tray icon) before opening “cc-haha (themes)”. Windows ships with a per-user installer and .cmd script; macOS and Linux also include a per-user bash installer (apps/manager/unix/install.sh, no sudo, zero changes to cc-haha; native macOS verification pending).'
  )
}
const supportRows = document.querySelectorAll('#support tbody tr')
if (supportRows[5]) {
  const tds = supportRows[5].querySelectorAll('td')
  if (tds[1]) tds[1].innerHTML = `<span class="st ok">${c('已上线', 'Live')}</span>`
  if (tds[2]) tds[2].textContent = c(
    '后端已部署至 Cloudflare（D1 + R2），支持邮箱密码、Google、GitHub、X 登录与审核流程（线上实际可用方式以登录弹窗为准）；本地运行 npm run dev 可完整体验。',
    'Deployed on Cloudflare (D1 + R2) with email/password, Google, GitHub and X sign-in plus moderation workflows (live methods appear in the sign-in dialog); run npm run dev locally to test everything.'
  )
}

// Mark the section being read in the table of contents.
const links = new Map([...document.querySelectorAll('.toc a[href^="#"]')].map(a => [a.getAttribute('href').slice(1), a]))
const sections = [...links.keys()].map(id => document.getElementById(id)).filter(Boolean)
if ('IntersectionObserver' in window && sections.length) {
  const visible = new Set()
  const io = new IntersectionObserver(entries => {
    for (const e of entries) { if (e.isIntersecting) visible.add(e.target); else visible.delete(e.target) }
    const current = sections.find(section => visible.has(section))
    for (const [id, link] of links) {
      if (current?.id === id) link.setAttribute('aria-current', 'true')
      else link.removeAttribute('aria-current')
    }
  }, { rootMargin: '-90px 0px -55% 0px' })
  sections.forEach(section => io.observe(section))
}
