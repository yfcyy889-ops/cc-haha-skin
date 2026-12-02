// Interactive fill-in-the-blank MCP prompt builder shared by Homepage (N°06),
// Studio (AI / MCP drawer), and Help (/help/#mcp). Pure DOM construction; user
// inputs are never interpolated into HTML.

import { copyToClipboard } from './clipboard.js'
import { createBuilderPreview, previewStyles } from './mcp-builder-preview.js'

const PRESETS = [
  {
    id: 'cyber-study',
    wallpaperExample: { zh: '雨夜的书桌，暖灯旁蜷着一只猫', en: 'a rainy desk with a cat curled up by a warm lamp' },
    zhLabel: '雨夜赛博书房',
    enLabel: 'Rainy Cyber Study',
    zh: {
      idea: '雨夜赛博书房',
      mode: 'dark',
      profile: 'neon',
      wantBg: true,
      wantFrame: true,
      frameDesc: '深青霓虹电路九宫格边框',
      wantParticle: true,
      particleDesc: '细小霓虹蓝雨滴',
      particleHabit: 'fall',
      wantSticker: false,
      stickerDesc: '',
      wantPet: false,
      petDesc: '',
      remixFrom: '',
      extra: '代码区高对比、玻璃气泡、输入框微光',
    },
    en: {
      idea: 'Rainy Cyber Study',
      mode: 'dark',
      profile: 'neon',
      wantBg: true,
      wantFrame: true,
      frameDesc: 'deep cyan neon circuit 9-slice border',
      wantParticle: true,
      particleDesc: 'fine neon-blue raindrops',
      particleHabit: 'fall',
      wantSticker: false,
      stickerDesc: '',
      wantPet: false,
      petDesc: '',
      remixFrom: '',
      extra: 'high-contrast code blocks, glass bubbles, subtle composer glow',
    },
  },
  {
    id: 'cat-cafe',
    wallpaperExample: { zh: '阳光洒在木桌上，窗边放着一杯咖啡', en: 'a sunlit wooden table with coffee by the window' },
    zhLabel: '晴空橘猫咖啡馆',
    enLabel: 'Sunlit Cat Café',
    zh: {
      idea: '晴空橘猫咖啡馆',
      mode: 'light',
      profile: 'paper',
      wantBg: true,
      wantFrame: true,
      frameDesc: '暖木手绘咖啡纹九宫格边框',
      wantParticle: true,
      particleDesc: '暖金蒲公英绒毛',
      particleHabit: 'float',
      wantSticker: true,
      stickerDesc: '趴在输入框边打盹的小橘猫',
      wantPet: true,
      petDesc: '咖啡杯小橘猫',
      remixFrom: '',
      extra: '暖宣纸阅读面、护眼低眩光',
    },
    en: {
      idea: 'Sunlit Cat Café',
      mode: 'light',
      profile: 'paper',
      wantBg: true,
      wantFrame: true,
      frameDesc: 'warm wood & coffee-leaf 9-slice border',
      wantParticle: true,
      particleDesc: 'warm golden dandelion fluff',
      particleHabit: 'float',
      wantSticker: true,
      stickerDesc: 'sleeping ginger tabby resting on the composer edge',
      wantPet: true,
      petDesc: 'Latte Tabby',
      remixFrom: '',
      extra: 'warm paper reading surfaces, eye-friendly contrast',
    },
  },
  {
    id: 'coder-terminal',
    wallpaperExample: { zh: '深色桌面，边缘有微弱的绿色终端光', en: 'a dark desk lit by a faint green terminal glow' },
    zhLabel: '黑曜极客纯配色',
    enLabel: 'Obsidian Terminal',
    zh: {
      idea: '黑曜磷绿极客终端',
      mode: 'dark',
      profile: 'terminal',
      wantBg: false,
      wantFrame: true,
      frameDesc: '',
      wantParticle: false,
      particleDesc: '',
      particleHabit: 'fall',
      wantSticker: false,
      stickerDesc: '',
      wantPet: false,
      petDesc: '',
      remixFrom: '',
      extra: '高对比度磷绿配色、等宽字体、方角紧凑布局、电路细框',
    },
    en: {
      idea: 'Obsidian Phosphor Terminal',
      mode: 'dark',
      profile: 'terminal',
      wantBg: false,
      wantFrame: true,
      frameDesc: '',
      wantParticle: false,
      particleDesc: '',
      particleHabit: 'fall',
      wantSticker: false,
      stickerDesc: '',
      wantPet: false,
      petDesc: '',
      remixFrom: '',
      extra: 'high-contrast phosphor-green palette, monospace font, crisp corners, circuit trim',
    },
  },
  {
    id: 'bamboo-remix',
    wallpaperExample: { zh: '雾中的竹林，右下方露出青瓷茶盏', en: 'misty bamboo with a celadon teacup in the lower right' },
    zhLabel: '青瓷竹林（基于官方改）',
    enLabel: 'Bamboo Remix',
    zh: {
      idea: '烟雨竹林 · 金箔细雨改版',
      mode: 'light',
      profile: 'paper',
      wantBg: true,
      wantFrame: true,
      frameDesc: '宋韵冰裂青瓷金线边框',
      wantParticle: true,
      particleDesc: '水彩嫩绿竹叶',
      particleHabit: 'fall',
      wantSticker: false,
      stickerDesc: '',
      wantPet: false,
      petDesc: '',
      remixFrom: 'official-bamboo',
      extra: '青瓷金线边框，嫩绿竹叶粒子如细雨飘落',
    },
    en: {
      idea: 'Misty Bamboo · Gilt Rain Remix',
      mode: 'light',
      profile: 'paper',
      wantBg: true,
      wantFrame: true,
      frameDesc: 'Song-dynasty celadon ice-crack gilt border',
      wantParticle: true,
      particleDesc: 'watercolor emerald bamboo leaves',
      particleHabit: 'fall',
      wantSticker: false,
      stickerDesc: '',
      wantPet: false,
      petDesc: '',
      remixFrom: 'official-bamboo',
      extra: 'celadon and gilt border with green bamboo leaves falling like fine rain',
    },
  },
]

const PROFILE_OPTIONS = [
  ['auto', '自动匹配', 'Auto'],
  ['paper', '纸感编辑', 'Paper editorial'],
  ['glass', '通透玻璃', 'Frosted glass'],
  ['vivid', '插画剧场', 'Illustrated stage'],
  ['quiet', '静谧纯配色', 'Quiet solid'],
  ['terminal', '终端工坊', 'Terminal'],
  ['neon', '霓虹夜航', 'Neon glow'],
]

const MODE_OPTIONS = [
  ['auto', '自动', 'Auto'],
  ['dark', '深色为主', 'Dark'],
  ['light', '浅色为主', 'Light'],
]

const HABIT_OPTIONS = [
  ['fall', '飘落 (fall)', 'Fall'],
  ['rise', '上升 (rise)', 'Rise'],
  ['float', '悬浮 (float)', 'Float'],
]

let styleInjected = false
function ensureBuilderStyles() {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = 'cc-mcp-builder-styles'
  style.textContent = `
.mcp-builder { display: grid; gap: 12px; min-width: 0; }
.mcp-b-presets { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mcp-b-presets-lbl { font-size: 11.5px; color: var(--ink-3, #777); margin-right: 2px; }
.mcp-b-preset { border: 1px solid var(--line-2, rgba(128,128,128,.28)); background: var(--paper, transparent); color: var(--ink-2, inherit); border-radius: 999px; padding: 3px 10px; font-size: 11.5px; cursor: pointer; transition: border-color .16s ease, background-color .16s ease, color .16s ease; }
.mcp-b-preset:hover, .mcp-b-preset[aria-pressed="true"] { border-color: var(--brass, #b5893a); background: color-mix(in srgb, var(--brass, #b5893a) 13%, var(--panel, transparent)); color: var(--ink, inherit); }
.mcp-b-grid { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, .8fr) minmax(0, .9fr); gap: 8px 10px; }
.mcp-b-field { display: grid; gap: 4px; min-width: 0; }
.mcp-b-field span { font-size: 11.5px; font-weight: 600; color: var(--ink-2, inherit); }
.mcp-b-input, .mcp-b-select { width: 100%; min-width: 0; height: 34px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--line-2, rgba(128,128,128,.3)); background: var(--paper, rgba(255,255,255,.04)); color: var(--ink, inherit); font: 12.5px/1.3 var(--f-body, inherit); }
.mcp-b-input:focus, .mcp-b-select:focus { outline: 2px solid color-mix(in srgb, var(--brass, #b5893a) 65%, transparent); outline-offset: 1px; border-color: var(--brass, #b5893a); }
.mcp-b-assets { display: grid; gap: 6px; padding: 10px 12px; border-radius: 11px; border: 1px solid var(--line, rgba(128,128,128,.2)); background: color-mix(in srgb, var(--paper, transparent) 60%, var(--panel, transparent)); }
.mcp-b-assets-head { font-size: 11.5px; font-weight: 600; color: var(--ink-2, inherit); margin-bottom: 2px; }
.mcp-b-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px; min-width: 0; }
.mcp-b-row.is-simple { grid-template-columns: auto minmax(0, 1fr); }
.mcp-b-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink, inherit); cursor: pointer; white-space: nowrap; }
.mcp-b-check input { accent-color: var(--brass, #b5893a); width: 14px; height: 14px; margin: 0; }
.mcp-b-inline { height: 30px; font-size: 12px; padding: 0 8px; }
.mcp-b-inline:disabled { opacity: .45; cursor: not-allowed; }
.mcp-b-habit { width: 108px; height: 30px; font-size: 11.5px; padding: 0 6px; }
.mcp-b-adv { display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.3fr); gap: 8px 10px; }
.mcp-b-out-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.mcp-b-out-lbl { font-size: 11.5px; font-weight: 600; color: var(--brass-ink, var(--ink-2, inherit)); }
.mcp-b-out-head [role=status]:empty, .mcp-b-quick-actions [role=status]:empty { display: none; }
.mcp-b-quick-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-inline-start: auto; max-width: 100%; }
.mcp-b-quick-actions [role=status] { font-size: 12px; }
.mcp-b-out-actions { display: flex; align-items: center; gap: 8px; }
.mcp-b-copy { min-height: 34px; padding: 5px 15px; border-radius: 999px; font-size: 12.5px; font-weight: 600; cursor: pointer; border: 1px solid var(--brass, #b5893a); background: var(--ink, #1e1d1b); color: var(--paper, #fff); transition: opacity .16s ease, transform .12s ease; }
.mcp-b-copy:hover { opacity: .9; }
.mcp-b-copy:active { transform: scale(.98); }
.mcp-b-out { margin: 0; padding: 12px 14px; border-radius: 11px; border: 1px solid var(--line, rgba(128,128,128,.22)); background: var(--well, rgba(128,128,128,.08)); color: var(--ink, inherit); font: 12.5px/1.75 var(--f-body, inherit); white-space: pre-wrap; overflow-wrap: anywhere; }
.mcp-builder.is-compact .mcp-b-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.mcp-builder.is-compact .mcp-b-grid > :first-child { grid-column: 1 / -1; }
.mcp-builder.is-compact .mcp-b-adv { grid-template-columns: minmax(0, 1fr); }
@media (max-width: 680px) {
  .mcp-b-grid, .mcp-b-adv { grid-template-columns: minmax(0, 1fr); }
  .mcp-b-row { grid-template-columns: minmax(0, 1fr); gap: 5px; }
  .mcp-b-habit { width: 100%; }
}
`
  style.textContent += previewStyles
  document.head.appendChild(style)
}

export function buildCustomMcpPrompt(s, lang = 'zh') {
  const isEn = lang === 'en'
  const idea = (s.idea || '').trim() || (isEn ? 'Rainy Cyber Study' : '雨夜赛博书房')
  const mode = s.mode === 'light' || s.mode === 'dark' ? s.mode : 'auto'
  const profile = s.profile && s.profile !== 'auto' ? s.profile : null
  const remixFrom = (s.remixFrom || '').trim()
  const extra = (s.extra || '').trim()
  const wallpaperDesc = (s.wallpaperDesc || '').trim()
  const frameDesc = (s.frameDesc || '').trim()
  const particleDesc = (s.particleDesc || '').trim()
  const particleHabit = ['fall', 'rise', 'float'].includes(s.particleHabit) ? s.particleHabit : 'fall'
  const stickerDesc = (s.stickerDesc || '').trim()
  const petDesc = (s.petDesc || '').trim()

  if (isEn) {
    const modeNote = mode === 'auto' ? 'auto light/dark mode' : `${mode} default variant`
    const profileNote = profile ? `, UI profile "${profile}"` : ''
    const basePart = remixFrom
      ? `remixing from "${remixFrom}" (pass remixFrom: "${remixFrom}" to build_theme_pack so untouched assets carry over)`
      : `building a brand-new "${idea}" theme`
    const assetPrompts = []
    const buildParams = []
    if (s.wantBg) {
      if (!remixFrom || wallpaperDesc) {
        assetPrompts.push(`16:10 wallpaper (assetType: "background", subject: ${JSON.stringify(wallpaperDesc || idea)})`)
        buildParams.push(remixFrom ? 'backgroundPath (replace the source wallpaper)' : 'backgroundPath')
      }
    } else {
      buildParams.push(remixFrom ? 'clearBackground: true' : 'omit backgroundPath')
    }
    if (s.wantFrame) {
      if (frameDesc) {
        assetPrompts.push(`custom 9-slice border frame (assetType: "frame", subject: "${frameDesc}")`)
        buildParams.push('frameImagePath + frameSlice')
      } else {
        buildParams.push('a matching built-in ornament frame from list_design_options')
      }
    } else {
      buildParams.push('frame: "none"')
    }
    if (s.wantParticle) {
      if (particleDesc) {
        assetPrompts.push(`custom animated particle sprite (assetType: "particle", subject: "${particleDesc}")`)
        buildParams.push(`particleImagePath + particleHabit: "${particleHabit}"`)
      } else {
        buildParams.push('a matching built-in particle effect from list_design_options')
      }
    } else {
      buildParams.push('particles: "none"')
    }
    if (s.wantSticker) {
      assetPrompts.push(`corner/composer sticker (assetType: "sticker", subject: "${stickerDesc || idea}")`)
      buildParams.push('stickerPaths')
    }
    if (s.wantPet) {
      assetPrompts.push(`cc-haha desktop pet (assetType: "pet", subject: "${petDesc || idea}")`)
      buildParams.push('petImagePath + petName')
    }

    const lines = [
      `Use the cc-haha-skin local MCP to create a "${idea}" theme (${modeNote}${profileNote}), ${basePart}:`,
      '1. Call get_cchaha_status to check live cc-haha readiness and local Pillow cutout support.',
    ]
    if (assetPrompts.length) {
      lines.push(`2. Call get_asset_prompt for ${assetPrompts.join('; ')} — generate/save the artwork locally (or ask me for local image paths).`)
    } else if (remixFrom && s.wantBg) {
      lines.push('2. Keep the original wallpaper and use list_design_options to choose matching styles.')
    } else {
      lines.push('2. Call list_design_options and build a crisp pure-palette theme (no wallpaper or heavy clutter).')
    }
    lines.push(
      `3. Call build_theme_pack with name "${idea}"${mode !== 'auto' ? `, mode: "${mode}"` : ''}${profile ? `, profile: "${profile}"` : ''}${buildParams.length ? `, configuring ${buildParams.join(', ')}` : ''} (autoCutout: true${extra ? `; extra preferences: ${extra}` : ''}).`,
    )
    lines.push('4. Run audit_theme_pack for all 54 light/dark readability checks (auto-fix with repair_theme_pack if any fail).')
    lines.push(
      `5. Live-apply in cc-haha with install_theme_pack (activate: true) and report the renderVerified receipt${s.wantPet ? ', then install the bundled desktop pet via install_theme_pet' : ''}.`,
    )
    return lines.join('\n')
  }

  const modeNote = mode === 'auto' ? '自动判断明暗' : mode === 'dark' ? '深色为主' : '浅色为主'
  const profileMap = Object.fromEntries(PROFILE_OPTIONS.map(([k, zh]) => [k, zh]))
  const profileNote = profile ? `、界面风格选「${profileMap[profile]}」（profile: "${profile}"）` : ''
  const basePart = remixFrom
    ? `请基于现有主题「${remixFrom}」用 cc-haha-skin 本地 MCP 做增量改造（给 build_theme_pack 传 remixFrom: "${remixFrom}"，未改动的壁纸与素材自动继承）`
    : `请用 cc-haha-skin 本地 MCP 从零定制一套「${idea}」主题`

  const assetPrompts = []
  const buildParams = []
  if (s.wantBg) {
    if (!remixFrom || wallpaperDesc) {
      assetPrompts.push(`16:10 壁纸（assetType: "background"，画面主题：${wallpaperDesc || idea}）`)
      buildParams.push(remixFrom ? 'backgroundPath（替换原壁纸）' : 'backgroundPath')
    }
  } else {
    buildParams.push(remixFrom ? 'clearBackground: true（移除原壁纸）' : '不传 backgroundPath（不添加壁纸）')
  }
  if (s.wantFrame) {
    if (frameDesc) {
      assetPrompts.push(`专属九宫格边框花纹（assetType: "frame"，纹样要求：${frameDesc}）`)
      buildParams.push('frameImagePath + frameSlice')
    } else {
      buildParams.push('从 list_design_options 挑一套契合的内置边框花纹 frame')
    }
  } else {
    buildParams.push('frame: "none"')
  }
  if (s.wantParticle) {
    if (particleDesc) {
      assetPrompts.push(`专属动态粒子图（assetType: "particle"，粒子内容：${particleDesc}）`)
      buildParams.push(`particleImagePath + particleHabit: "${particleHabit}"`)
    } else {
      buildParams.push('从 list_design_options 挑一组契合的内置动效 particles')
    }
  } else {
    buildParams.push('particles: "none"')
  }
  if (s.wantSticker) {
    assetPrompts.push(`界面角标贴纸（assetType: "sticker"，内容：${stickerDesc || idea}）`)
    buildParams.push('stickerPaths')
  }
  if (s.wantPet) {
    assetPrompts.push(`cc-haha 原生桌宠（assetType: "pet"，角色：${petDesc || idea}）`)
    buildParams.push('petImagePath + petName')
  }

  const lines = [
    `${basePart}（名称：「${idea}」，${modeNote}${profileNote}）：`,
    '1. 先调用 get_cchaha_status 检查运行中的 cc-haha（主题版）状态和本机 Pillow 自动抠图能力。',
  ]
  if (assetPrompts.length) {
    lines.push(`2. 调用 get_asset_prompt 分别生成构图与抠图提示词：${assetPrompts.join('；')}——若你有生图能力请直接出图保存到本地，否则把提示词给我由我提供本地图片路径。`)
  } else if (remixFrom && s.wantBg) {
    lines.push('2. 沿用原主题壁纸，调用 list_design_options 挑选与它搭配的配色、字体、气泡与边框参数。')
  } else {
    lines.push('2. 调用 list_design_options 挑选最契合的配色、字体、气泡与边框参数（无需生成壁纸，专注高对比纯配色）。')
  }
  lines.push(
    `3. 调用 build_theme_pack（name: "${idea}"${mode !== 'auto' ? `, mode: "${mode}"` : ''}${profile ? `, profile: "${profile}"` : ''}，配置 ${buildParams.join('、')}，默认 autoCutout: true 自动抠白底${extra ? `；额外细节要求：${extra}` : ''}）打包 .zip。`,
  )
  lines.push('4. 调用 audit_theme_pack 跑满浅色/深色 54 项可读性体检；若有不达标项用 repair_theme_pack 自动修复并复查。')
  lines.push(
    `5. 调用 install_theme_pack（activate: true）零重启热更新进 cc-haha，并向我汇报 renderVerified 验收回执${s.wantPet ? '；随后调用 install_theme_pet 把配套桌宠装进 cc-haha' : ''}。`,
  )
  return lines.join('\n')
}

export function mountMcpPromptBuilder(container, opts = {}) {
  if (!container) return null
  ensureBuilderStyles()
  const lang = opts.lang === 'en' ? 'en' : 'zh'
  const isEn = lang === 'en'
  const bi = (zh, en) => (isEn ? en : zh)
  const copyFn = typeof opts.onCopy === 'function'
    ? opts.onCopy
    : copyToClipboard

  const state = { ...(isEn ? PRESETS[0].en : PRESETS[0].zh), wallpaperDesc: '' }
  let activePreset = PRESETS[0].id
  let previewExample = PRESETS[0]
  let previewPart = 'frame'
  const preview = createBuilderPreview(bi)

  const root = document.createElement('div')
  root.className = opts.compact ? 'mcp-builder is-compact' : 'mcp-builder'
  root.dataset.mcpBuilder = 'true'

  // 1. Preset pills
  const presetBar = document.createElement('div')
  presetBar.className = 'mcp-b-presets'
  const presetLbl = document.createElement('span')
  presetLbl.className = 'mcp-b-presets-lbl'
  presetLbl.textContent = bi('快速填入示例：', 'Quick presets:')
  presetBar.appendChild(presetLbl)
  const presetBtns = new Map()
  for (const p of PRESETS) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'mcp-b-preset'
    b.dataset.preset = p.id
    b.textContent = isEn ? p.enLabel : p.zhLabel
    b.setAttribute('aria-pressed', String(p.id === activePreset))
    b.onclick = () => applyPreset(p)
    presetBtns.set(p.id, b)
    presetBar.appendChild(b)
  }

  const quickActions = document.createElement('div')
  quickActions.className = 'mcp-b-quick-actions'
  const quickCopy = document.createElement('button')
  quickCopy.type = 'button'
  quickCopy.className = 'mcp-b-copy'
  quickCopy.dataset.mcpBuilderQuickCopy = 'true'
  quickCopy.textContent = bi('复制 MCP 指令', 'Copy MCP prompt')
  const quickStatus = document.createElement('span')
  quickStatus.setAttribute('role', 'status')
  quickActions.append(quickCopy, quickStatus)
  presetBar.appendChild(quickActions)

  // 2. Core inputs (idea, mode, profile)
  const grid = document.createElement('div')
  grid.className = 'mcp-b-grid'

  const makeField = (labelText, control) => {
    const wrap = document.createElement('label')
    wrap.className = 'mcp-b-field'
    const sp = document.createElement('span')
    sp.textContent = labelText
    wrap.append(sp, control)
    return wrap
  }

  const ideaInput = document.createElement('input')
  ideaInput.type = 'text'
  ideaInput.className = 'mcp-b-input'
  ideaInput.maxLength = 60
  ideaInput.placeholder = bi('如：雨夜赛博书房', 'e.g. Rainy Cyber Study')

  const modeSelect = document.createElement('select')
  modeSelect.className = 'mcp-b-select'
  for (const [val, zh, en] of MODE_OPTIONS) {
    const opt = document.createElement('option')
    opt.value = val
    opt.textContent = bi(zh, en)
    modeSelect.appendChild(opt)
  }

  const profileSelect = document.createElement('select')
  profileSelect.className = 'mcp-b-select'
  for (const [val, zh, en] of PROFILE_OPTIONS) {
    const opt = document.createElement('option')
    opt.value = val
    opt.textContent = bi(zh, en)
    profileSelect.appendChild(opt)
  }

  grid.append(
    makeField(bi('① 主题名称', '1. Theme name'), ideaInput),
    makeField(bi('② 明暗模式', '2. Mode'), modeSelect),
    makeField(bi('③ 界面风格', '3. UI profile'), profileSelect),
  )

  // 3. Asset checkboxes + inline fill-in blanks
  const assetsBox = document.createElement('div')
  assetsBox.className = 'mcp-b-assets'
  const assetsHead = document.createElement('div')
  assetsHead.className = 'mcp-b-assets-head'
  assetsHead.textContent = bi('④ 勾选要定制的部分', '4. Choose what to customize')
  assetsBox.appendChild(assetsHead)

  const makeCheckRow = (labelText, inputEl, extraEl) => {
    const row = document.createElement('div')
    row.className = extraEl ? 'mcp-b-row' : 'mcp-b-row is-simple'
    const lbl = document.createElement('label')
    lbl.className = 'mcp-b-check'
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    const span = document.createElement('span')
    span.textContent = labelText
    lbl.append(cb, span)
    row.appendChild(lbl)
    if (inputEl) {
      if (inputEl.tagName === 'INPUT') inputEl.setAttribute('aria-label', labelText)
      row.appendChild(inputEl)
    }
    if (extraEl) row.appendChild(extraEl)
    assetsBox.appendChild(row)
    return cb
  }

  const wallpaperInput = document.createElement('input')
  wallpaperInput.type = 'text'
  wallpaperInput.className = 'mcp-b-input mcp-b-inline'
  wallpaperInput.maxLength = 240
  const wantBgCb = makeCheckRow(bi('16:10 专属壁纸', '16:10 wallpaper'), wallpaperInput)
  wallpaperInput.setAttribute('aria-label', bi('壁纸画面描述', 'Wallpaper description'))

  const frameInput = document.createElement('input')
  frameInput.type = 'text'
  frameInput.className = 'mcp-b-input mcp-b-inline'
  frameInput.maxLength = 80
  frameInput.placeholder = bi('想要的边框花纹（如：青铜电路纹；留空选内置 16 套）', 'Border style (e.g. gilt filigree; blank = built-in)')
  const wantFrameCb = makeCheckRow(bi('专属边框花纹', 'Custom border'), frameInput)

  const particleInput = document.createElement('input')
  particleInput.type = 'text'
  particleInput.className = 'mcp-b-input mcp-b-inline'
  particleInput.maxLength = 60
  particleInput.placeholder = bi('想要的动态粒子（如：霓虹雨滴、银杏叶；留空选内置）', 'Animated particle (e.g. maple leaves; blank = built-in)')
  const habitSelect = document.createElement('select')
  habitSelect.className = 'mcp-b-select mcp-b-habit'
  habitSelect.setAttribute('aria-label', bi('粒子运动轨迹', 'Particle motion'))
  for (const [val, zh, en] of HABIT_OPTIONS) {
    const opt = document.createElement('option')
    opt.value = val
    opt.textContent = bi(zh, en)
    habitSelect.appendChild(opt)
  }
  const wantParticleCb = makeCheckRow(bi('专属动态粒子', 'Custom particles'), particleInput, habitSelect)

  const stickerInput = document.createElement('input')
  stickerInput.type = 'text'
  stickerInput.className = 'mcp-b-input mcp-b-inline'
  stickerInput.maxLength = 60
  stickerInput.placeholder = bi('输入框/边角贴纸内容（如：蜷睡小橘猫）', 'Sticker subject (e.g. sleeping ginger cat)')
  const wantStickerCb = makeCheckRow(bi('角标贴纸', 'UI sticker'), stickerInput)

  const petInput = document.createElement('input')
  petInput.type = 'text'
  petInput.className = 'mcp-b-input mcp-b-inline'
  petInput.maxLength = 60
  petInput.placeholder = bi('cc-haha 原生桌宠角色（如：和纸小红鹤）', 'cc-haha desktop pet mascot (e.g. paper crane)')
  const wantPetCb = makeCheckRow(bi('cc-haha 桌宠', 'Desktop pet'), petInput)

  // 4. Optional remix & extra notes
  const adv = document.createElement('div')
  adv.className = 'mcp-b-adv'
  const remixInput = document.createElement('input')
  remixInput.type = 'text'
  remixInput.className = 'mcp-b-input'
  remixInput.maxLength = 48
  remixInput.placeholder = 'official-bamboo'
  const extraInput = document.createElement('input')
  extraInput.type = 'text'
  extraInput.className = 'mcp-b-input'
  extraInput.maxLength = 120
  extraInput.placeholder = bi('如：等宽字体、代码高对比、玻璃气泡', 'e.g. monospace font, high-contrast code, glass bubbles')
  adv.append(
    makeField(bi('⑤ 基于已有主题微调（可选 remixFrom）', '5. Remix existing theme ID (optional)'), remixInput),
    makeField(bi('⑥ 额外细节要求（气泡 / 字体 / 配色等，可选）', '6. Extra details (bubbles / font / hex, optional)'), extraInput),
  )

  // 5. Generated live prompt + Copy button
  const outHead = document.createElement('div')
  outHead.className = 'mcp-b-out-head'
  const outLbl = document.createElement('span')
  outLbl.className = 'mcp-b-out-lbl'
  outLbl.textContent = bi('已自动拼装好的完整 MCP 指令（填完直接一键复制发给 AI）', 'Generated MCP prompt (copy & send straight to your AI)')
  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'mcp-b-copy'
  copyBtn.dataset.mcpBuilderCopy = 'true'
  copyBtn.textContent = bi('复制完整指令', 'Copy full prompt')
  const copyStatus = document.createElement('span')
  copyStatus.setAttribute('role', 'status')
  outHead.append(outLbl, copyBtn, copyStatus)

  const pre = document.createElement('pre')
  pre.className = 'mcp-b-out'
  pre.dataset.mcpBuilderOutput = 'true'

  const targets = {
    window: [ideaInput, modeSelect, profileSelect, remixInput],
    wallpaper: [wantBgCb, wallpaperInput], frame: [wantFrameCb, frameInput],
    particles: [wantParticleCb, particleInput, habitSelect],
    sticker: [wantStickerCb, stickerInput], pet: [wantPetCb, petInput],
    composer: [extraInput],
  }
  for (const [part, controls] of Object.entries(targets)) {
    for (const control of controls) control.dataset.previewTarget = part
  }
  modeSelect.dataset.previewField = 'mode'
  for (const control of [ideaInput, profileSelect, remixInput]) control.dataset.previewField = 'style'
  function selectPart(event) {
    const control = event.target.closest('[data-preview-target]')
    if (!control) return
    // A pointer toggles a checkbox on release. Reframe only after that native change.
    if (control.type === 'checkbox' && (event.type === 'click' || !control.matches(':focus-visible'))) return
    const part = control.dataset.previewTarget
    previewPart = part
    preview.update(state, previewPart, previewExample, true, event.target.dataset.previewField)
  }
  root.addEventListener('focusin', selectPart)
  root.addEventListener('click', selectPart)

  function updateOutput(inspect = false) {
    quickStatus.textContent = ''
    copyStatus.textContent = ''
    wallpaperInput.disabled = !state.wantBg
    wallpaperInput.placeholder = state.remixFrom.trim()
      ? bi('留空沿用原壁纸，填写描述可替换', 'Leave blank to keep the original, or describe its replacement')
      : bi('如：', 'e.g. ') + previewExample.wallpaperExample[lang]
    frameInput.disabled = !state.wantFrame
    particleInput.disabled = !state.wantParticle
    habitSelect.disabled = !state.wantParticle
    stickerInput.disabled = !state.wantSticker
    petInput.disabled = !state.wantPet
    for (const [id, btn] of presetBtns) {
      btn.setAttribute('aria-pressed', String(id === activePreset))
    }
    pre.textContent = buildCustomMcpPrompt(state, lang)
    preview.update(state, previewPart, previewExample, inspect)
  }

  function syncFromState(resetPreview = false) {
    ideaInput.value = state.idea
    modeSelect.value = state.mode
    profileSelect.value = state.profile
    wantBgCb.checked = state.wantBg
    wallpaperInput.value = state.wallpaperDesc
    wantFrameCb.checked = state.wantFrame
    frameInput.value = state.frameDesc
    wantParticleCb.checked = state.wantParticle
    particleInput.value = state.particleDesc
    habitSelect.value = state.particleHabit
    wantStickerCb.checked = state.wantSticker
    stickerInput.value = state.stickerDesc
    wantPetCb.checked = state.wantPet
    petInput.value = state.petDesc
    remixInput.value = state.remixFrom
    extraInput.value = state.extra
    updateOutput(resetPreview ? 'preset' : false)
  }

  function applyPreset(preset) {
    activePreset = preset.id
    previewExample = preset
    previewPart = 'frame'
    Object.assign(state, isEn ? preset.en : preset.zh, { wallpaperDesc: '' })
    syncFromState(true)
  }

  const onEdit = fn => event => {
    activePreset = null
    previewPart = event.currentTarget.dataset.previewTarget
    fn()
    updateOutput(event.currentTarget.type === 'checkbox')
  }

  ideaInput.addEventListener('input', onEdit(() => { state.idea = ideaInput.value }))
  modeSelect.addEventListener('change', onEdit(() => { state.mode = modeSelect.value }))
  profileSelect.addEventListener('change', onEdit(() => { state.profile = profileSelect.value }))
  wantBgCb.addEventListener('change', onEdit(() => { state.wantBg = wantBgCb.checked }))
  wallpaperInput.addEventListener('input', onEdit(() => { state.wallpaperDesc = wallpaperInput.value }))
  wantFrameCb.addEventListener('change', onEdit(() => { state.wantFrame = wantFrameCb.checked }))
  frameInput.addEventListener('input', onEdit(() => { state.frameDesc = frameInput.value }))
  wantParticleCb.addEventListener('change', onEdit(() => { state.wantParticle = wantParticleCb.checked }))
  particleInput.addEventListener('input', onEdit(() => { state.particleDesc = particleInput.value }))
  habitSelect.addEventListener('change', onEdit(() => { state.particleHabit = habitSelect.value }))
  wantStickerCb.addEventListener('change', onEdit(() => { state.wantSticker = wantStickerCb.checked }))
  stickerInput.addEventListener('input', onEdit(() => { state.stickerDesc = stickerInput.value }))
  wantPetCb.addEventListener('change', onEdit(() => { state.wantPet = wantPetCb.checked }))
  petInput.addEventListener('input', onEdit(() => { state.petDesc = petInput.value }))
  remixInput.addEventListener('input', onEdit(() => { state.remixFrom = remixInput.value }))
  extraInput.addEventListener('input', onEdit(() => { state.extra = extraInput.value }))

  async function copyPrompt(event) {
    const status = event.currentTarget === quickCopy ? quickStatus : copyStatus
    quickStatus.textContent = copyStatus.textContent = ''
    const text = pre.textContent || ''
    if (!text) return
    let copied
    try { copied = await copyFn(text) } catch { copied = false }
    if (copied === false) {
      status.textContent = bi('复制失败，请选中下方完整指令手动复制。', 'Copy failed. Select the full prompt below and copy it manually.')
    } else if (copyFn === copyToClipboard) {
      status.textContent = bi('已复制完整指令。', 'Full prompt copied.')
    }
  }
  quickCopy.addEventListener('click', copyPrompt)
  copyBtn.addEventListener('click', copyPrompt)

  const workbench = document.createElement('div')
  workbench.className = 'mcp-b-workbench'
  const fields = document.createElement('div')
  fields.className = 'mcp-b-fields'
  fields.append(preview.fieldLinks, grid, assetsBox, adv)
  workbench.append(preview.el, fields)
  root.append(presetBar, workbench, outHead, pre)
  container.replaceChildren(root)
  syncFromState()

  return {
    getText: () => pre.textContent || '',
    setPreset: id => {
      const found = PRESETS.find(p => p.id === id)
      if (found) applyPreset(found)
    },
  }
}
