// Runs inside cc-haha's window, in an isolated world of its own ("cc-haha-skin"):
// it shares the page's DOM but none of its JavaScript, and it is the only place
// the manager's message channel (`__ccHahaSkinSend`) exists. cc-haha's own
// scripts — and anything a conversation might render — cannot reach it.
//
// It puts the theme on the page — the stylesheet, the picture, the effects in
// the air, the stickers — tells light from dark (from the palette chosen in
// cc-haha's settings), and draws the 主题 / Themes button and panel in the
// sidebar: choosing, previewing on hover, a theme at random, someone's own
// adjustments, day and night themes, a theme's desktop pet, importing.
//
// The manager substitutes INITIAL with the current theme's stylesheet before
// registering this script, so colours are there on the first paint, and
// AMBIENT with the engine's effects (packages/engine/src/ambient.ts).
;(() => {
  // Never run inside embedded subframes, or on the blank page before cc-haha loads.
  if (typeof window !== 'undefined' && window.top && window !== window.top) return
  if (globalThis.__ccHahaSkin || location.href === 'about:blank') return
  const INITIAL = /*INITIAL*/ null
  const Ambient = /*AMBIENT*/ null
  const BackgroundFocus = /*FOCUS*/ null
  const PROFILE_GROUPS = /*PROFILES*/ []

  const DARK_PALETTES = ['dark', 'ink-blue', 'neutral-dark']
  const LIGHT_PALETTES = ['white', 'paper', 'warm-classic', 'celadon']
  const STYLE_ID = 'cc-haha-skin-style'
  const HOST_ID = 'cc-haha-skin-host'
  const FX_ID = 'cc-haha-skin-fx'

  const state = {
    id: null, // the theme on the page (a hovered one while previewing)
    css: '',
    picture: null, // { sha256, mimeType }
    frameImage: null, // { sha256, mimeType }
    presentation: null, // effective checked appearance, including background mode and focus
    focusCache: new Map(), // sha256 → Promise<local pixel analysis | null>
    focusKey: null,
    focusRequest: 0,
    hero: null, // selector of the new-session title and subtitle, from the manager
    effects: null, // { particles, where, parallax, intensity }
    stickers: [], // [{ sha256, mimeType, anchor, layer, size, x, y, opacity, where, flip }]
    pet: null,
    parts: null, // selectors the manager knows for this cc-haha version
    previewing: false,
    pictures: new Map(), // sha256 → object URL
    waiting: new Map(), // sha256 → [resolve]
    pictureStatus: { sha256: null, status: 'idle', width: 0, height: 0, url: null },
    pictureCheckGen: 0,
    pictureDecodeCache: new Map(), // sha256 → Promise<{ ok, width, height }>
    library: null, // { themes, current, version, verified, tweaks, schedule }
    update: null,
    panelOpen: false,
    busy: false,
    tab: 'themes', search: '', filter: 'all', genre: 'all',
    searchComposing: false, searchDrawPending: false,
    presentationDrafts: new Map(),
    presentationErrors: new Map(),
    presentationPending: null,
    installPrompt: null,
    installBusy: false,
    off: false, // auxiliary window (pet / usage widget / theme DIY / data: host): nothing here
    open: { tweaks: false, schedule: false, updates: false, backup: false, mcp: false },
  }

  const send = msg => {
    try { globalThis.__ccHahaSkinSend(JSON.stringify(msg)) } catch { /* manager gone: cc-haha closes too */ }
  }

  /* ── Words ─────────────────────────────────────────────────────── */

  const WORDS = {
    zh: {
      button: '主题', title: '主题', original: '原版 cc-haha', originalNote: '不换肤 · 恢复默认外观', official: '官方', using: '使用中',
      activeLabel: '当前主题', restoreOriginal: '恢复原版',
      siteShort: '官网', studioShort: '工坊',
      siteLink: '官网主题库', siteDesc: '浏览 35 套官方与社区主题，一键装进 cc-haha', siteLabel: '访问官网主题库（cc-haha-skin.com）',
      studioLink: '在线主题工坊', studioDesc: '上传图片自动取色、配动效与边框并导出主题包', studioLabel: '打开在线主题工坊制作或改色',
      githubLink: 'GitHub 仓库', githubDesc: '开源代码、Release 校验和与问题反馈', githubLabel: '在 GitHub 查看开源仓库',
      helpLink: '帮助与 MCP 教程', helpDesc: '安装指南、常见问题与 AI 本地 MCP 制肤教程', helpLabel: '查看安装帮助与本地 MCP 教程',
      exploreMore: '官网发现更多 ↗',
      aboutTitle: 'cc-haha-skin 官方入口', aboutNote: '主题库、在线工坊与开源仓库直达入口（点击在系统浏览器中打开）。',
      mcpTipTitle: '✨ 本地 MCP 已内置 · 让 AI 改壁纸、边框与动态粒子',
      mcpTipBody: '支持接入 Claude Code / Codex / Cursor 等客户端：除壁纸与纯色配色外，AI 还可生成专属九宫格边框、动态粒子、挂件与桌宠，或用 remixFrom 基于现有主题二次微调，并自动过 54 项体检后零重启热更新。',
      mcpTipGuide: '打开 MCP 教程与填空器 ↗',
      mcpTipStudio: '去工坊看提示词 ↗',
      tabThemes: '主题', tabAppearance: '外观', tabSettings: '设置', searchThemes: '搜索主题名称、标签、作者或风格…', allThemes: '全部', favorites: '收藏', recent: '最近',
      genreLabel: '主题题材', genreAll: '全部题材', genreScenery: '风景 & 居家', genrePalette: '程序员纯配色', genreAcg: 'ACG & 拟人', genreGuofeng: '国风 & 水墨', genreScifi: '科幻 & 终端', genreImported: '已导入 / AI',
      favoriteAdd: '收藏「{name}」', favoriteRemove: '取消收藏「{name}」', noThemes: '没有匹配的主题。', currentTheme: '当前：{name}',
      appearanceEmpty: '先选择一个主题，再调整它的外观。', appearanceNote: '这些设置仅保存在本机。编辑后点击保存，主题包保持原样。',
      ornamentTitle: '装饰与材质', readingTitle: '阅读', backgroundTitle: '聊天背景', frame: '边缘装饰', ornamentStrength: '装饰强度', ornamentFinish: '纹样质感', ornamentColor: '纹样颜色', material: '材质', font: '字体',
      finishAuto: '自动', finishMetallic: '鎏金浮雕', finishGlow: '星辉发光', finishFlat: '素雅线描',
      colorAccent: '跟随强调色', colorGold: '暖鎏金', colorSilver: '冰银', colorCyan: '霓虹青', colorBlush: '樱粉',
      textSize: '正文字号', codeSize: '代码字号', lineHeight: '行高', density: '密度', workMode: '聊天页背景', focus: '背景焦点',
      frameNone: '无装饰', frameFiligree: '雕花角饰', frameBaroque: '巴洛克卷饰', frameLace: '蕾丝', frameBotanical: '植物线饰', frameNouveau: '新艺术藤线', frameWave: '青海波与云纹', frameCelestial: '星图', frameDeco: '几何饰线', frameCircuit: '电路', framePrint: '印刷线', frameFret: '回纹', frameCloud: '祥云', frameIcecrack: '冰裂', frameVine: '藤蔓', framePixel: '像素边', frameOrigami: '纸窗折鹤', frameCustom: '自定义边框',
      materialPlain: '纯色', materialParchment: '纸张', materialLinen: '亚麻', materialBrushed: '拉丝', materialGlass: '玻璃',
      fontSystem: '系统字体', fontSerif: '衬线', fontHumanist: '人文无衬线', fontMono: '等宽', densityComfortable: '舒适', densityCompact: '紧凑',
      modeAmbient: '柔和遮罩', modeFull: '完整背景', modeOff: '关闭', focusTheme: '跟随主题', focusLeft: '偏左', focusRight: '偏右', focusAuto: '自动（本机分析）',
      advancedCss: '高级：部件 CSS', cssHelp: '部件：sidebar、header、composer、message、code、starter、project、nav、button、popover、tab、scrollbar。可写 dark composer:hover 或 light composer:focus-within；不能用网页选择器、URL 或隐藏内容。最多 8192 字符。',
      cssExample: '例如 composer { border: 1px solid var(--cc-ac); }', cssReset: '恢复主题 CSS', appearanceSave: '保存外观', appearanceSaving: '正在保存…',
      appearanceSaved: '外观已保存。', appearanceRestore: '恢复主题外观', editInStudio: '在在线工坊中二次创作 ↗',
      backupTitle: '个人微调备份', backupNote: '导出或恢复你在本机保存的主题微调、外观覆盖、收藏与定时切换（不含图片和隐私路径）。', backupExport: '导出微调备份 .json', backupImport: '导入微调备份 .json', backupExported: '已导出个人微调备份。', backupImported: '已恢复个人微调配置（含 {n} 个主题设置）。', backupInvalid: '备份文件格式无效，未改动当前设置。', appearanceInvalid: '没有保存：请检查外观值和部件 CSS。只支持指定部件及装饰属性，不能使用 URL、隐藏或任意选择器。', cssTooLong: '没有保存：部件 CSS 不能超过 8192 字符。', themeUnavailable: '主题已不可用，请重新选择。',
      import: '导入主题包…', folder: '主题文件夹', importing: '正在导入…', imported: '已导入「{name}」', replaced: '已更新「{name}」',
      removed: '已删除「{name}」', remove: '删除', confirmRemove: '删除「{name}」？删除后要重新导入才能再用。', cancel: '取消',
      tooBig: '主题包超过 32 MB。', notZip: '请选择 .zip 主题包。', close: '关闭', random: '随机换一个', dropHere: '松开就导入这个主题包',
      unverified: '这个 cc-haha 版本（{version}）还没核对过，背景效果可能不完整；颜色不受影响。',
      noPicture: '纯配色', light: '浅色', dark: '深色', fx: '动效', stickers: '挂件', pet: '桌宠',
      tweaks: '我的微调', tweaksFor: '只改你这台电脑上的「{name}」，主题本身不变', surface: '背景', surfaceLess: '更通透', surfaceMore: '更清楚',
      glass: '毛玻璃', effects: '动效强度', effectsOff: '关', smoothMotion: '流畅动效（60 帧）', accent: '强调色', accentDefault: '默认', motion: '背景缓缓移动、跟随鼠标', showStickers: '显示挂件', reset: '恢复主题原样',
      schedule: '按时间切换', scheduleOn: '白天、夜晚自动换主题', day: '白天', night: '夜晚', from: '从',
      petHas: '这个主题附带桌宠「{name}」', petPut: '放进 cc-haha', petDone: '已放进 cc-haha 的桌宠里：在 cc-haha 设置的桌宠里选「{name}」。',
      petIn: '已放进 cc-haha，在设置的桌宠里可以选它', shortcut: 'Alt+Shift+T 打开或关上这里',
      updateTitle: '版本与更新', managerVersion: '换肤器 {version}', updateCheck: '检查更新', updateInstall: '下载并在下次启动安装',
      profileTitle: '外观风格', profileNote: '同一套配色与背景，也能换一种界面质感。', profileOriginal: '跟随主题原样',
      profileGlass: '通透玻璃', profileVivid: '插画剧场', profileQuiet: '静谧专注', profilePaper: '纸感编辑', profileTerminal: '终端工坊', profileNeon: '霓虹夜航',
      profileGlassNote: '磨砂 · 细边光', profileVividNote: '鲜明 · 动态装饰', profileQuietNote: '实色 · 无动态', profilePaperNote: '纸面 · 细线条', profileTerminalNote: '方角 · 工具感', profileNeonNote: '轮廓 · 局部辉光',
      updateLocalInstall: '确认安装这个更新包', updateLocal: '导入本地更新包测试…', updateLocalNote: '这是程序更新包。确认来源可信后，再点击安装；普通主题包请用下面的“导入主题包”。',
      updateAutoCheck: '每天自动检查更新', updateAutoInstall: '自动下载，下次启动安装（默认关闭）',
      updateIdle: '可以检查是否有新版。', updateChecking: '正在检查…', updateAvailable: '有新版 {version}', updateLatest: '已是最新正式版。',
      updateNone: '尚无正式发布版本。现在可用本地更新包测试。', updateDownloading: '正在下载和校验… {progress}%',
      updateReady: '已准备 {version}。正常退出 cc-haha，下次启动主题版时安装。',
      updateSetup: '从源码运行时不能替换程序。请完全退出后，运行一次新版 cc-haha-skin-setup.cmd 以启用更新。',
      updateError: '更新未完成，现有版本仍可使用。请重试或用本地更新包测试。',
      updatePrivate: '无法读取 GitHub 更新。私有仓库需本机已有并已登录的 GitHub CLI；也可能是网络暂不可用。',
      updateNoAsset: '这个 Release 尚未包含合格的换肤器更新包和校验和。', updateFailedStart: '上次更新未完成或已恢复旧版，可查看日志。',
      updateLauncherOutdated: '当前 Windows 启动器（cc-haha-skin.exe）仍是旧版，内置更新只替换了 app/，无法更新启动器的系统代理支持。请下载并运行一次最新完整安装包（cc-haha-skin-Setup.exe 或 cc-haha-skin-setup.cmd）；已导入的主题与个人微调会完整保留。',
      installTitle: '从网页安装主题', installSwitchTitle: '切换到官方主题', installAuthor: '作者', installVersion: '版本',
      installSource: '来源', installSourceLocal: '本机内置官方主题（无需下载）', installSize: '大小', installReadability: '可读性', installReadabilityVal: '浅色 {lp}/{lt} · 深色 {dp}/{dt}',
      installRequiresWarn: '这个主题要求换肤器 {version} 或更高版本，当前版本可能无法完整显示。',
      installOfficialUpdateWarn: '当前换肤器内置的官方主题版本与网页请求不同，不能直接替换内置官方包；请先在「设置 → 版本与更新」升级换肤器。',
      installAction: '安装并启用', installSwitchAction: '切换并启用', installReplaceAction: '更新并启用',
      installInstalling: '正在安装…', installDone: '已安装并启用「{name}」', installSwitched: '已启用「{name}」',
      installDoneVerified: '已安装、启用并核验渲染「{name}」', installSwitchedVerified: '已启用并核验渲染「{name}」',
      errors: {
        'not-a-zip': '这不是 .zip 文件，或者文件已损坏。',
        'unsafe-archive': '主题包里有不安全的内容（链接、奇怪的文件名或过大的文件），没有导入。',
        'too-large': '主题包超过大小限制，没有导入。',
        'checksum-mismatch': '主题包里的文件和清单对不上，可能下载不完整或被改过。',
        'sha256-mismatch': '下载的主题包 SHA-256 校验和不匹配，没有安装。',
        'origin-not-allowed': '来源站点不在官方白名单中，已拒绝安装。',
        'cross-origin-redirect': '下载时跳转到非官方站点，已拒绝安装。',
        'not-found': '找不到这个已审核的主题版本（可能未过审或已下架）。',
        'version-mismatch': '请求的主题版本与官方目录不一致。',
        'bad-metadata': '站点返回的主题元数据不完整或格式无效。',
        timeout: '下载主题包超时（30 秒），请稍后重试。',
        network: '无法连接到官方主题站，请检查网络后重试。',
        'http-error': '主题站暂时无法提供下载，请稍后重试。',
        expired: '这条安装请求已失效，请在网页重新点击“装进 cc-haha”。',
        'apply-failed': '应用主题失败，已自动恢复之前的主题。',
        'render-verify-failed': '主题未能确认渲染生效，已自动回滚并核验恢复到原主题。',
        'rollback-unconfirmed': '应用主题失败，且自动回滚未能确认恢复状态。请手动切换主题或重启 cc-haha。',
        'no-theme-json': '主题包里没有 theme.json，不像是 cc-haha-skin 主题包。',
        'bad-json': '主题包里的 JSON 格式有误。',
        'not-a-theme': 'theme.json 读不懂，可能不是 cc-haha-skin 的主题。',
        'bad-picture': '主题包里的挂件或桌宠图片不合格（只能是 PNG 或 WebP 静态图，尺寸和大小有上限）。',
        'official-id': '这个主题包和官方主题用了同一个编号，没有导入。',
        'official-update-required': '本机内置的官方主题版本与网页请求不一致，请先更新换肤器后再使用。',
        'no-pet': '这个主题没有桌宠。',
        'pet-exists': 'cc-haha 的桌宠里已经有同名的文件夹，不是换肤器放的，没有覆盖。',
        'pet-folder': 'cc-haha 的桌宠文件夹不是普通文件夹，没有写入。',
        'pet-write': '没能把桌宠写进 cc-haha 的桌宠文件夹。',
        unreadable: '读不了这个主题包。',
      },
    },
    en: {
      button: 'Themes', title: 'Themes', original: 'Original cc-haha', originalNote: 'Default look · no skin', official: 'Official', using: 'Active',
      activeLabel: 'Active', restoreOriginal: 'Restore',
      siteShort: 'Website', studioShort: 'Studio',
      siteLink: 'Theme Library', siteDesc: 'Browse 35 official & community skins with one-click install', siteLabel: 'Open theme library (cc-haha-skin.com)',
      studioLink: 'Online Studio', studioDesc: 'Extract palettes from images, tune motion & export packs', studioLabel: 'Open online theme studio',
      githubLink: 'GitHub Repo', githubDesc: 'Open-source code, release checksums & issue tracker', githubLabel: 'View open-source repository on GitHub',
      helpLink: 'Help & MCP Guide', helpDesc: 'Setup guide, FAQ and local AI MCP crafting docs', helpLabel: 'Open install guide & local MCP docs',
      exploreMore: 'Explore online ↗',
      aboutTitle: 'cc-haha-skin Links', aboutNote: 'Quick links to the theme library, online studio and GitHub repository (opens in your browser).',
      mcpTipTitle: '✨ Local MCP built-in · Ask AI to craft wallpapers, borders & particles',
      mcpTipBody: 'Connect Claude Code, Codex, Cursor or any stdio MCP client: beyond wallpapers & pure palettes, AI can craft bespoke 9-slice borders, custom animated particles, stickers & pets (or tweak existing skins via remixFrom), pass 54 readability checks and hot-apply live.',
      mcpTipGuide: 'Open MCP guide & builder ↗',
      mcpTipStudio: 'Open Studio prompts ↗',
      tabThemes: 'Themes', tabAppearance: 'Appearance', tabSettings: 'Settings', searchThemes: 'Search themes, tags, author…', allThemes: 'All', favorites: 'Favorites', recent: 'Recent',
      genreLabel: 'Theme genres', genreAll: 'All genres', genreScenery: 'Scenery & Cozy', genrePalette: 'Coder Palettes', genreAcg: 'ACG & Mascots', genreGuofeng: 'Guofeng & Ink', genreScifi: 'Sci-Fi & Terminal', genreImported: 'Imported / AI',
      favoriteAdd: 'Favorite “{name}”', favoriteRemove: 'Unfavorite “{name}”', noThemes: 'No matching themes.', currentTheme: 'Current: {name}',
      appearanceEmpty: 'Choose a theme to customize its appearance.', appearanceNote: 'Saved on this computer only. Click Save after editing; the theme pack stays as made.',
      ornamentTitle: 'Ornaments & material', readingTitle: 'Reading', backgroundTitle: 'Chat background', frame: 'Edge ornament', ornamentStrength: 'Ornament strength', ornamentFinish: 'Ornament finish', ornamentColor: 'Ornament colour', material: 'Material', font: 'Font',
      finishAuto: 'Auto', finishMetallic: 'Gilt', finishGlow: 'Glow', finishFlat: 'Flat',
      colorAccent: 'Accent colour', colorGold: 'Warm gold', colorSilver: 'Ice silver', colorCyan: 'Neon cyan', colorBlush: 'Sakura blush',
      textSize: 'Text size', codeSize: 'Code size', lineHeight: 'Line height', density: 'Density', workMode: 'Chat background', focus: 'Picture focus',
      frameNone: 'None', frameFiligree: 'Filigree', frameBaroque: 'Baroque scrolls', frameLace: 'Lace', frameBotanical: 'Botanical', frameNouveau: 'Art nouveau', frameWave: 'Waves and clouds', frameCelestial: 'Star chart', frameDeco: 'Geometric deco', frameCircuit: 'Circuit', framePrint: 'Print rules', frameFret: 'Fretwork', frameCloud: 'Ruyi clouds', frameIcecrack: 'Ice crack', frameVine: 'Climbing vine', framePixel: 'Pixel border', frameOrigami: 'Origami lattice', frameCustom: 'Custom border',
      materialPlain: 'Plain', materialParchment: 'Parchment', materialLinen: 'Linen', materialBrushed: 'Brushed', materialGlass: 'Glass',
      fontSystem: 'System', fontSerif: 'Serif', fontHumanist: 'Humanist', fontMono: 'Monospace', densityComfortable: 'Comfortable', densityCompact: 'Compact',
      modeAmbient: 'Soft reading veil', modeFull: 'Full picture', modeOff: 'Off', focusTheme: 'Theme original', focusLeft: 'Left', focusRight: 'Right', focusAuto: 'Auto (analyzed locally)',
      advancedCss: 'Advanced: component CSS', cssHelp: 'Parts: sidebar, header, composer, message, code, starter, project, nav, button, popover, tab, scrollbar. Optional: dark composer:hover or light composer:focus-within. Page selectors, URLs and hiding content are rejected. Maximum 8192 characters.',
      cssExample: 'Example: composer { border: 1px solid var(--cc-ac); }', cssReset: 'Restore theme CSS', appearanceSave: 'Save appearance', appearanceSaving: 'Saving…',
      appearanceSaved: 'Appearance saved.', appearanceRestore: 'Restore theme appearance', editInStudio: 'Remix in online Studio ↗',
      backupTitle: 'Backup personal adjustments', backupNote: 'Export or restore your local theme tweaks, appearance overrides, favorites and schedule (no images or paths).', backupExport: 'Export backup .json', backupImport: 'Import backup .json', backupExported: 'Exported personal adjustments backup.', backupImported: 'Restored personal adjustments ({n} theme settings).', backupInvalid: 'Invalid backup file; existing settings were kept.', appearanceInvalid: 'Not saved: check the appearance values and component CSS. Only named parts and decorative properties are supported; URLs, hiding content and arbitrary selectors are rejected.', cssTooLong: 'Not saved: component CSS must be at most 8192 characters.', themeUnavailable: 'This theme is no longer available. Choose another theme.',
      import: 'Import a theme pack…', folder: 'Themes folder', importing: 'Importing…', imported: 'Imported “{name}”', replaced: 'Updated “{name}”',
      removed: 'Deleted “{name}”', remove: 'Delete', confirmRemove: 'Delete “{name}”? You would have to import it again to use it.', cancel: 'Cancel',
      tooBig: 'The pack is larger than 32 MB.', notZip: 'Choose a .zip theme pack.', close: 'Close', random: 'Pick one at random', dropHere: 'Drop to import this theme pack',
      unverified: 'This cc-haha version ({version}) has not been checked yet; the picture may not show everywhere. Colours are not affected.',
      noPicture: 'Colours only', light: 'Light', dark: 'Dark', fx: 'Effects', stickers: 'Stickers', pet: 'Pet',
      tweaks: 'My adjustments', tweaksFor: 'Only “{name}” on this computer changes; the theme itself stays as it is', surface: 'Background', surfaceLess: 'More picture', surfaceMore: 'Clearer',
      glass: 'Frosted glass', effects: 'Effects', effectsOff: 'Off', smoothMotion: 'Smooth motion (60 fps)', accent: 'Accent colour', accentDefault: 'Default', motion: 'Let the picture drift and follow the pointer', showStickers: 'Show stickers', reset: 'Back to the theme as made',
      schedule: 'By the clock', scheduleOn: 'Switch themes for day and night', day: 'Day', night: 'Night', from: 'from',
      petHas: 'This theme comes with a desktop pet, “{name}”', petPut: 'Add to cc-haha', petDone: 'Added to cc-haha’s pets: pick “{name}” under pets in cc-haha’s settings.',
      petIn: 'Added to cc-haha; pick it under pets in the settings', shortcut: 'Alt+Shift+T opens or closes this',
      updateTitle: 'Version & updates', managerVersion: 'Theme manager {version}', updateCheck: 'Check for updates', updateInstall: 'Download for the next start',
      profileTitle: 'Interface style', profileNote: 'One palette and background, different interface materials.', profileOriginal: 'Use the theme original',
      profileGlass: 'Frosted glass', profileVivid: 'Illustrated stage', profileQuiet: 'Quiet focus', profilePaper: 'Paper editorial', profileTerminal: 'Terminal workshop', profileNeon: 'Neon voyage',
      profileGlassNote: 'Frost · fine highlights', profileVividNote: 'Color · animated decor', profileQuietNote: 'Solid · no motion', profilePaperNote: 'Paper · fine rules', profileTerminalNote: 'Square · precise', profileNeonNote: 'Contours · soft glow',
      updateLocalInstall: 'Confirm this program update', updateLocal: 'Test a local update package…', updateLocalNote: 'This updates the program. Confirm that you trust its source before installing. Use Import a theme pack below for themes.',
      updateAutoCheck: 'Check automatically once a day', updateAutoInstall: 'Download automatically; install on next start (off by default)',
      updateIdle: 'Check whether a newer version is available.', updateChecking: 'Checking…', updateAvailable: 'Version {version} is available', updateLatest: 'The latest stable version is installed.',
      updateNone: 'No stable release yet. You can test a local update package.', updateDownloading: 'Downloading and verifying… {progress}%',
      updateReady: '{version} is ready. Quit cc-haha normally; it will be installed on the next themed start.',
      updateSetup: 'A source checkout cannot replace the installed program. Quit completely and run the new cc-haha-skin-setup.cmd once to enable updates.',
      updateError: 'The update did not complete. The current version remains usable. Retry or test a local update package.',
      updatePrivate: 'GitHub updates could not be read. Private repositories need an existing signed-in GitHub CLI, or the network may be unavailable.',
      updateNoAsset: 'This release does not include a valid manager update package and checksum yet.', updateFailedStart: 'The previous update failed or was rolled back. See the logs for details.',
      updateLauncherOutdated: 'Your Windows launcher (cc-haha-skin.exe) is from an older build. In-app updates only replace app/ and cannot update launcher proxy forwarding. Run the latest full installer (cc-haha-skin-Setup.exe or cc-haha-skin-setup.cmd) once; your themes and settings are preserved.',
      installTitle: 'Install theme from site', installSwitchTitle: 'Switch to official theme', installAuthor: 'Author', installVersion: 'Version',
      installSource: 'Source', installSourceLocal: 'Built-in official theme (local)', installSize: 'Size', installReadability: 'Readability', installReadabilityVal: 'Light {lp}/{lt} · Dark {dp}/{dt}',
      installRequiresWarn: 'This theme asks for manager {version} or newer; some details may not show in this build.',
      installOfficialUpdateWarn: 'The bundled official theme version in this manager differs from the requested version. Update the manager under Settings → Version & updates first.',
      installAction: 'Install & apply', installSwitchAction: 'Switch & apply', installReplaceAction: 'Update & apply',
      installInstalling: 'Installing…', installDone: 'Installed and applied “{name}”', installSwitched: 'Applied “{name}”',
      installDoneVerified: 'Installed, applied and render-verified “{name}”', installSwitchedVerified: 'Applied and render-verified “{name}”',
      errors: {
        'not-a-zip': 'This is not a .zip file, or it is damaged.',
        'unsafe-archive': 'The pack holds something unsafe (a link, an odd file name or an oversized file) and was not imported.',
        'too-large': 'The pack exceeds the size limit and was not imported.',
        'checksum-mismatch': 'The files in the pack do not match its manifest; it may be incomplete or altered.',
        'sha256-mismatch': 'The downloaded pack failed SHA-256 verification and was not installed.',
        'origin-not-allowed': 'The source site is not on the allowlist; installation was refused.',
        'cross-origin-redirect': 'The download redirected to another origin and was refused.',
        'not-found': 'This approved theme version could not be found (it may be unapproved or removed).',
        'version-mismatch': 'The requested theme version does not match the catalog.',
        'bad-metadata': 'The site returned incomplete or invalid theme metadata.',
        timeout: 'Downloading the theme pack timed out (30 s). Please try again.',
        network: 'Could not reach the theme site. Check your connection and try again.',
        'http-error': 'The theme site returned an error. Please try again later.',
        expired: 'This install request expired. Click “Install in cc-haha” on the site again.',
        'apply-failed': 'Could not apply the theme; restored your previous theme.',
        'render-verify-failed': 'Theme render could not be confirmed; rolled back and verified your previous theme.',
        'rollback-unconfirmed': 'Applying the theme failed and automatic rollback could not be confirmed. Switch themes manually or restart cc-haha.',
        'no-theme-json': 'The pack has no theme.json; it does not look like a cc-haha-skin theme pack.',
        'bad-json': 'The pack has malformed JSON.',
        'not-a-theme': 'theme.json could not be read; it may not be a cc-haha-skin theme.',
        'bad-picture': 'A sticker or pet picture in the pack is not usable (still PNG or WebP only, within the size limits).',
        'official-id': 'The pack uses the id of an official theme and was not imported.',
        'official-update-required': 'The bundled official theme version does not match the requested version. Update the theme manager first.',
        'no-pet': 'This theme has no pet.',
        'pet-exists': 'cc-haha already has a pet folder of that name that the manager did not make; it was left alone.',
        'pet-folder': 'cc-haha’s pet folder is not a plain folder; nothing was written.',
        'pet-write': 'The pet could not be written into cc-haha’s pet folder.',
        unreadable: 'The pack could not be read.',
      },
    },
  }
  const lang = () => (/^zh/i.test(document.documentElement?.lang || navigator.language || '') ? 'zh' : 'en')
  const w = (key, params = {}) => {
    const words = WORDS[lang()]
    let raw
    if (key.startsWith('errors.')) {
      const subKey = key.slice(7)
      raw = Object.prototype.hasOwnProperty.call(words.errors, subKey) ? words.errors[subKey] : words.errors.unreadable
    } else {
      raw = Object.prototype.hasOwnProperty.call(words, key) && typeof words[key] === 'string' ? words[key] : key
    }
    return raw.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(params, k) && params[k] !== undefined ? params[k] : m))
  }
  const themeName = t => (lang() === 'en' && t.nameEn) || t.name
  const licenseText = lic => (lang() === 'en' && lic === '仅个人使用' ? 'Personal use' : lic)

  /* ── The theme on the page ─────────────────────────────────────── */

  const html = () => document.documentElement

  function groundOf() {
    const h = html()
    const palette = h.dataset.theme || ''
    if (DARK_PALETTES.includes(palette)) return 'dark'
    if (LIGHT_PALETTES.includes(palette)) return 'light'
    // A palette this version does not know: check color-scheme first, then measure cc-haha's own ground colour.
    const had = h.hasAttribute('data-skin')
    h.removeAttribute('data-skin')
    // Measure the host's custom palette even on subsequent renders while its sheet is paused.
    syncBuiltinCustomThemeStyle(false)
    const cs = getComputedStyle(h)
    const scheme = (cs.colorScheme || '').trim().toLowerCase()
    const bg = cs.getPropertyValue('--cc-bg').trim()
    if (had) h.setAttribute('data-skin', '')
    if (scheme === 'dark' || scheme === 'only dark') return 'dark'
    if (scheme === 'light' || scheme === 'only light') return 'light'
    const m = /^#?([0-9a-f]{6})$/i.exec(bg)
    if (!m) return 'light'
    const n = parseInt(m[1], 16)
    const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
    return lum < 0.45 ? 'dark' : 'light'
  }

  const MAX_PICTURES = 24
  const BUILTIN_CUSTOM_THEME_STYLE_ID = 'cc-haha-custom-theme'
  let ownStyle = null
  const suppressedBuiltinStyles = new WeakMap()

  function isStyleElement(node) {
    if (!node) return false
    if (typeof HTMLStyleElement === 'function') return node instanceof HTMLStyleElement
    return !node.tagName || String(node.tagName).toUpperCase() === 'STYLE'
  }

  /**
   * Non-destructively pause cc-haha v0.9.3's runtime `<style id="cc-haha-custom-theme">`
   * while a cc-haha-skin theme is active so built-in DIY skins never leak surfaceOpacity/radius
   * overrides, and restore it untouched when the user returns to Original cc-haha.
   */
  function syncBuiltinCustomThemeStyle(suppress) {
    const el = typeof document.getElementById === 'function' ? document.getElementById(BUILTIN_CUSTOM_THEME_STYLE_ID) : null
    if (!isStyleElement(el)) return
    const saved = suppressedBuiltinStyles.get(el)
    if (suppress) {
      const original = saved || { media: el.media, disabled: el.disabled }
      if (el.media !== 'not all') { original.media = el.media; el.media = 'not all' }
      if ('disabled' in el && !el.disabled) { original.disabled = false; el.disabled = true }
      if (!saved) suppressedBuiltinStyles.set(el, original)
    } else if (saved) {
      suppressedBuiltinStyles.delete(el)
      if (el.media === 'not all' && el.media !== saved.media) el.media = saved.media
      if ('disabled' in el && el.disabled && !saved.disabled) el.disabled = false
    }
  }

  function styleElement() {
    if (ownStyle && isStyleElement(ownStyle) && ownStyle.isConnected !== false) return ownStyle
    let s = document.getElementById(STYLE_ID)
    if (s && !isStyleElement(s)) {
      s = typeof document.querySelector === 'function' ? document.querySelector(`style#${STYLE_ID}`) : null
    }
    if (!isStyleElement(s) && html()) {
      s = document.createElement('style')
      s.id = STYLE_ID
      ;(document.head || html()).appendChild(s)
    }
    ownStyle = isStyleElement(s) ? s : null
    return ownStyle
  }

  function render() {
    const h = html()
    if (!h) return
    if (!state.off) observeBuiltinStyle()
    const active = Boolean(!state.off && state.id)
    const ground = ui || active ? groundOf() : null
    if (ui) {
      ui.wrap.dataset.ground = ground
      ui.btn.dataset.active = String(active)
    }
    if (state.off || !state.id) {
      syncBuiltinCustomThemeStyle(false)
      h.removeAttribute('data-skin')
      if (h.dataset) delete h.dataset.skinTheme
      h.removeAttribute('data-skin-theme')
      h.removeAttribute('data-skin-ground')
      h.removeAttribute('data-skin-look')
      h.removeAttribute('data-skin-idle')
      h.style.removeProperty('--skin-wall')
      h.style.removeProperty('--skin-frame-image')
      renderBackgroundFocus(null)
      const s = isStyleElement(ownStyle) ? ownStyle : document.getElementById(STYLE_ID)
      if (isStyleElement(s)) s.textContent = ''
      renderFx()
      renderStickers()
      return
    }
    syncBuiltinCustomThemeStyle(true)
    const s = styleElement()
    if (s && s.textContent !== state.css) s.textContent = state.css
    h.setAttribute('data-skin', '')
    if (h.dataset) h.dataset.skinTheme = state.id
    h.setAttribute('data-skin-theme', state.id)
    h.setAttribute('data-skin-ground', ground)
    const url = state.picture && state.pictures.get(state.picture.sha256)
    if (url) {
      h.style.setProperty('--skin-wall', `url("${url}")`)
      h.setAttribute('data-skin-look', '')
    } else {
      h.removeAttribute('data-skin-look')
      h.style.removeProperty('--skin-wall')
    }
    const frameUrl = state.frameImage && state.pictures.get(state.frameImage.sha256)
    if (frameUrl) h.style.setProperty('--skin-frame-image', `url("${frameUrl}")`)
    else h.style.removeProperty('--skin-frame-image')
    renderBackgroundFocus(url)
    renderFx()
    renderStickers()
  }

  function activePictureShas() {
    const pinned = new Set()
    if (state.picture?.sha256) pinned.add(state.picture.sha256)
    if (state.frameImage?.sha256) pinned.add(state.frameImage.sha256)
    for (const s of state.stickers) if (s?.sha256) pinned.add(s.sha256)
    if (state.effects?.particles?.spriteSha256) pinned.add(state.effects.particles.spriteSha256)
    if (state.effects?.second?.spriteSha256) pinned.add(state.effects.second.spriteSha256)
    for (const img of ui?.panel?.querySelectorAll?.('img[data-sha]') || []) {
      const sha = img?.dataset?.sha
      if (sha) pinned.add(sha)
    }
    return pinned
  }

  function revokePictureUrl(url) {
    if (typeof url === 'string' && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(url) } catch { /* ignore */ }
    }
  }

  function evictPictures() {
    if (state.pictures.size <= MAX_PICTURES) return
    const pinned = activePictureShas()
    for (const [sha, url] of state.pictures) {
      if (state.pictures.size <= MAX_PICTURES) break
      if (pinned.has(sha)) continue
      state.pictures.delete(sha)
      state.focusCache.delete(sha)
      state.pictureDecodeCache.delete(sha)
      inflightDecodeImages.delete(sha)
      fxSprites.delete(sha)
      fxSpriteLoading.delete(sha)
      revokePictureUrl(url)
    }
  }

  const pictureStatusWaiters = new Set()
  function notifyPictureStatus() {
    for (const fn of [...pictureStatusWaiters]) {
      try { fn() } catch { /* ignore */ }
    }
  }

  function pictureUrl(sha256) {
    if (state.pictures.has(sha256)) {
      const url = state.pictures.get(sha256)
      state.pictures.delete(sha256)
      state.pictures.set(sha256, url)
      return Promise.resolve(url)
    }
    return new Promise(resolve => {
      const list = state.waiting.get(sha256)
      if (list) { list.push(resolve); return }
      state.waiting.set(sha256, [resolve])
      send({ t: 'picture', sha256 })
    })
  }

  function receivePicture(msg) {
    if (!msg || typeof msg.sha256 !== 'string') return
    if (msg.missing || typeof msg.data !== 'string') {
      if (state.picture?.sha256 === msg.sha256) {
        state.pictureStatus = { sha256: msg.sha256, status: 'failed', width: 0, height: 0, url: null }
        notifyPictureStatus()
      }
      for (const resolve of state.waiting.get(msg.sha256) || []) resolve(null)
      state.waiting.delete(msg.sha256)
      return
    }
    let url = null
    try {
      const bytes = Uint8Array.from(atob(msg.data), c => c.charCodeAt(0))
      url = URL.createObjectURL(new Blob([bytes], { type: msg.mimeType }))
    } catch {
      if (state.picture?.sha256 === msg.sha256) {
        state.pictureStatus = { sha256: msg.sha256, status: 'failed', width: 0, height: 0, url: null }
        notifyPictureStatus()
      }
      for (const resolve of state.waiting.get(msg.sha256) || []) resolve(null)
      state.waiting.delete(msg.sha256)
      return
    }
    const prev = state.pictures.get(msg.sha256)
    if (prev && prev !== url) revokePictureUrl(prev)
    state.pictures.delete(msg.sha256)
    state.pictures.set(msg.sha256, url)
    state.pictureDecodeCache.delete(msg.sha256)
    inflightDecodeImages.delete(msg.sha256)
    evictPictures()
    for (const resolve of state.waiting.get(msg.sha256) || []) resolve(url)
    state.waiting.delete(msg.sha256)
  }

  const DECODE_TIMEOUT_MS = 8000
  const inflightDecodeImages = new Map() // sha256 → in-flight Promise<{ ok, width, height, image }> (cleared on settle)

  function startImageDecode(sha256, url) {
    const existing = inflightDecodeImages.get(sha256)
    if (existing) return existing
    if (typeof Image !== 'function') {
      return Promise.resolve({ ok: true, width: 0, height: 0, image: null })
    }
    const raw = new Promise(resolve => {
      let settled = false
      let timer = null
      const image = new Image()
      const finish = value => {
        if (settled) return
        settled = true
        if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer)
        image.onload = null
        image.onerror = null
        resolve(value)
      }
      if (typeof setTimeout === 'function') {
        timer = setTimeout(() => finish({ ok: false, width: 0, height: 0, image: null }), DECODE_TIMEOUT_MS)
      }
      image.onerror = () => finish({ ok: false, width: 0, height: 0, image: null })
      image.onload = () => {
        const width = Number(image.naturalWidth || 0)
        const height = Number(image.naturalHeight || 0)
        if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
          finish({ ok: false, width: 0, height: 0, image: null })
          return
        }
        if (typeof image.decode === 'function') {
          Promise.resolve(image.decode()).then(
            () => finish({ ok: true, width, height, image }),
            () => finish({ ok: false, width: 0, height: 0, image: null }),
          )
        } else {
          finish({ ok: true, width, height, image })
        }
      }
      try {
        image.src = url // An existing manager-owned blob URL; no network request.
        if (image.complete && Number(image.naturalWidth || 0) > 0 && Number(image.naturalHeight || 0) > 0) {
          finish({ ok: true, width: Number(image.naturalWidth), height: Number(image.naturalHeight), image })
        }
      } catch {
        finish({ ok: false, width: 0, height: 0, image: null })
      }
    })
    inflightDecodeImages.set(sha256, raw)
    raw.finally(() => {
      if (inflightDecodeImages.get(sha256) === raw) inflightDecodeImages.delete(sha256)
    })
    return raw
  }

  function decodePicture(sha256, url) {
    const cached = state.pictureDecodeCache.get(sha256)
    if (cached) return cached
    if (typeof Image !== 'function') {
      const p = Promise.resolve({ ok: true, width: 0, height: 0 })
      state.pictureDecodeCache.set(sha256, p)
      return p
    }
    const p = startImageDecode(sha256, url).then(res => {
      if (!res || !res.ok) {
        if (state.pictureDecodeCache.get(sha256) === p) state.pictureDecodeCache.delete(sha256)
        return { ok: false, width: 0, height: 0 }
      }
      // Keep only lightweight metadata; never retain decoded HTMLImageElement objects in cache.
      return { ok: true, width: res.width, height: res.height }
    })
    state.pictureDecodeCache.set(sha256, p)
    return p
  }

  function trackBackgroundPicture(pic) {
    const sha = pic && typeof pic.sha256 === 'string' && pic.sha256 ? pic.sha256 : null
    if (!sha) {
      state.pictureCheckGen++
      state.pictureStatus = { sha256: null, status: 'idle', width: 0, height: 0, url: null }
      notifyPictureStatus()
      return
    }
    const cachedUrl = state.pictures.get(sha) || null
    if (
      state.pictureStatus.sha256 === sha &&
      cachedUrl &&
      state.pictureStatus.url === cachedUrl &&
      (
        (state.pictureStatus.status === 'loaded' && (typeof Image !== 'function' || state.pictureStatus.width > 0)) ||
        state.pictureStatus.status === 'failed'
      )
    ) {
      notifyPictureStatus()
      return
    }
    const gen = ++state.pictureCheckGen
    state.pictureStatus = { sha256: sha, status: 'loading', width: 0, height: 0, url: cachedUrl }
    notifyPictureStatus()
    pictureUrl(sha).then(url => {
      if (gen !== state.pictureCheckGen || state.picture?.sha256 !== sha) return
      if (!url) {
        state.pictureStatus = { sha256: sha, status: 'failed', width: 0, height: 0, url: null }
        notifyPictureStatus()
        return
      }
      render()
      decodePicture(sha, url).then(decoded => {
        if (gen !== state.pictureCheckGen || state.picture?.sha256 !== sha) return
        if (decoded && decoded.ok) {
          state.pictureStatus = { sha256: sha, status: 'loaded', width: decoded.width, height: decoded.height, url }
        } else {
          state.pictureStatus = { sha256: sha, status: 'failed', width: 0, height: 0, url }
        }
        notifyPictureStatus()
      })
    }).catch(() => {
      if (gen !== state.pictureCheckGen || state.picture?.sha256 !== sha) return
      state.pictureStatus = { sha256: sha, status: 'failed', width: 0, height: 0, url: null }
      notifyPictureStatus()
    })
  }

  function clearBackgroundFocus() {
    const h = html()
    h?.style.removeProperty('--skin-focus-x')
    h?.style.removeProperty('--skin-focus-surface')
  }

  function analyzePictureFocus(hash, url) {
    if (!BackgroundFocus || typeof Image !== 'function') return Promise.resolve(null)
    return startImageDecode(hash, url).then(decoded => {
      try {
        if (!decoded || !decoded.ok || !decoded.image) return null
        const { image, width, height } = decoded
        const scale = Math.min(1, 64 / width, 64 / height)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale))
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return null
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
        return BackgroundFocus.analyzeBackgroundFocus(ctx.getImageData(0, 0, canvas.width, canvas.height))
      } catch {
        return null
      }
    })
  }

  function renderBackgroundFocus(url) {
    const focus = state.presentation?.focus
    const mode = state.presentation?.workMode || 'ambient'
    const active = !state.off && state.id && state.picture && url && focus === 'auto' && mode !== 'off'
    if (!active) {
      state.focusKey = null; state.focusRequest++
      clearBackgroundFocus()
      return
    }
    const id = state.id, hash = state.picture.sha256
    const key = `${id}|${hash}|${focus}|${mode}`
    if (key === state.focusKey) return
    state.focusKey = key
    const request = ++state.focusRequest
    clearBackgroundFocus()
    let pending = state.focusCache.get(hash)
    if (!pending) {
      pending = analyzePictureFocus(hash, url)
      state.focusCache.set(hash, pending)
    }
    pending.then(result => {
      if (!result || request !== state.focusRequest || state.focusKey !== key || state.off || state.id !== id || state.picture?.sha256 !== hash || state.presentation?.focus !== focus || (state.presentation?.workMode || 'ambient') !== mode || state.pictures.get(hash) !== url) return
      html()?.style.setProperty('--skin-focus-x', `${Math.round(result.focusX * 1000) / 10}%`)
      html()?.style.setProperty('--skin-focus-surface', String(Math.round(result.busyness * 0.12 * 1000) / 1000))
    })
  }

  function applyTheme(msg) {
    state.focusKey = null; state.focusRequest++
    clearBackgroundFocus()
    state.id = msg.id || null
    state.css = msg.css || ''
    state.picture = msg.picture || null
    state.frameImage = msg.frameImage || null
    state.presentation = msg.presentation && typeof msg.presentation === 'object' ? msg.presentation : null
    state.hero = typeof msg.hero === 'string' ? msg.hero : null
    state.effects = msg.effects && typeof msg.effects === 'object' ? msg.effects : null
    state.stickers = Array.isArray(msg.stickers) ? msg.stickers : []
    state.pet = typeof msg.pet === 'string' ? msg.pet : null
    if (msg.parts && typeof msg.parts === 'object') state.parts = msg.parts
    state.previewing = Boolean(msg.preview)
    render()
    placeHero()
    evictPictures()
    trackBackgroundPicture(state.picture)
    if (state.frameImage) pictureUrl(state.frameImage.sha256).then(url => { if (url) render() })
    if (state.library && !msg.preview) { state.library.current = state.id; drawPanel() }
  }

  /* ── Effects in the air (engine: ambient.ts) ───────────────────── */

  let fx = null // { canvas, ambient, maxFps }
  let fx2 = null // { canvas, ambient, maxFps } — optional second layer behind primary
  const fxSprites = new Map() // sha256 -> HTMLImageElement (loaded)
  const fxSpriteLoading = new Set()

  function spriteImageFor(sha) {
    if (!sha) return null
    const cached = fxSprites.get(sha)
    if (cached) return cached
    if (!fxSpriteLoading.has(sha) && typeof Image === 'function') {
      fxSpriteLoading.add(sha)
      pictureUrl(sha).then(url => {
        if (!url) { fxSpriteLoading.delete(sha); return }
        const img = new Image()
        img.onload = () => { fxSprites.set(sha, img); fxSpriteLoading.delete(sha); renderFx() }
        img.onerror = () => { fxSpriteLoading.delete(sha) }
        img.src = url
      }).catch(() => { fxSpriteLoading.delete(sha) })
    }
    return null
  }

  function fxLayerParticles(p) {
    if (!p) return null
    if (p.kind !== 'custom') return { kind: p.kind, density: p.density, speed: p.speed, size: p.size, opacity: p.opacity, color: p.color || null }
    return { kind: 'custom', density: p.density, speed: p.speed, size: p.size, opacity: p.opacity, color: null, habit: p.habit || 'fall', sprite: spriteImageFor(p.spriteSha256) }
  }

  function fxSpec() {
    const e = state.effects || {}
    return {
      particles: fxLayerParticles(e.particles || null),
      wind: e.wind || null,
      parallax: Number(e.parallax) || 0,
      intensity: typeof e.intensity === 'number' ? e.intensity : 1,
      tone: html().dataset.skinGround === 'light' ? 'light' : 'dark',
    }
  }

  function fx2Spec() {
    const e = state.effects || {}
    const s = e.second || null
    if (!s || !e.particles) return null
    if (s.kind === e.particles.kind && (s.kind !== 'custom' || s.spriteSha256 === e.particles.spriteSha256)) return null
    return {
      particles: fxLayerParticles(s),
      wind: e.wind || null,
      parallax: 0,
      intensity: typeof e.intensity === 'number' ? e.intensity : 1,
      tone: html().dataset.skinGround === 'light' ? 'light' : 'dark',
    }
  }

  function renderFx() {
    const spec = fxSpec()
    const spec2 = fx2Spec()
    const maxFps = state.effects?.smooth ? 60 : 30
    const baseOk = !state.off && state.id && Ambient && html().hasAttribute('data-skin-look') && document.body
    const want = baseOk && (spec.particles || spec.parallax > 0)
    const want2 = baseOk && Boolean(spec2?.particles)
    if (!want && !want2) {
      if (fx) { fx.ambient.destroy(); fx.canvas.remove(); fx = null }
      if (fx2) { fx2.ambient.destroy(); fx2.canvas.remove(); fx2 = null }
      return
    }
    if (!want) {
      if (fx) { fx.ambient.destroy(); fx.canvas.remove(); fx = null }
    } else if (!fx) {
      const canvas = document.createElement('canvas')
      canvas.id = FX_ID
      canvas.setAttribute('aria-hidden', 'true')
      canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:-1;pointer-events:none;transition:opacity .6s ease;'
      document.body.appendChild(canvas)
      fx = { canvas, ambient: Ambient.startAmbient(canvas, spec, { parallaxTarget: html(), maxFps }), maxFps }
    } else {
      if (!fx.canvas.isConnected) document.body.appendChild(fx.canvas)
      if (fx.maxFps !== maxFps) {
        fx.ambient.destroy()
        fx.ambient = Ambient.startAmbient(fx.canvas, spec, { parallaxTarget: html(), maxFps })
        fx.maxFps = maxFps
      } else {
        fx.ambient.update(spec)
      }
    }
    if (!want2) {
      if (fx2) { fx2.ambient.destroy(); fx2.canvas.remove(); fx2 = null }
    } else if (!fx2) {
      const canvas = document.createElement('canvas')
      canvas.id = FX_ID + '-2'
      canvas.setAttribute('aria-hidden', 'true')
      canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:-1;pointer-events:none;transition:opacity .6s ease;'
      if (fx?.canvas?.isConnected) fx.canvas.before(canvas)
      else document.body.appendChild(canvas)
      fx2 = { canvas, ambient: Ambient.startAmbient(canvas, spec2, { maxRatio: 1, maxFps }), maxFps }
    } else {
      if (!fx2.canvas.isConnected) {
        if (fx?.canvas?.isConnected) fx.canvas.before(fx2.canvas)
        else document.body.appendChild(fx2.canvas)
      }
      if (fx2.maxFps !== maxFps) {
        fx2.ambient.destroy()
        fx2.ambient = Ambient.startAmbient(fx2.canvas, spec2, { maxRatio: 1, maxFps })
        fx2.maxFps = maxFps
      } else {
        fx2.ambient.update(spec2)
      }
    }
    fxActivity()
  }

  /** A conversation is open, with something in it (a new session in a tab still greets like the new-session page). */
  // cc-haha keeps pages it is not showing mounted, transparent and `inert` (from 0.7.5 the last
  // conversation stays behind the new-session page): those are not on screen (engine: onScreen).
  const live = e => !e.closest('[inert], [hidden]')
  const shown = sel => [...document.querySelectorAll(sel)].some(live)
  const working = () => Boolean(state.parts && state.parts.workPage && shown(state.parts.workPage) && !(state.parts.emptyHero && shown(state.parts.emptyHero)))
  const onOverlayPage = () => {
    if (shown('[data-testid="desktop-settings-root"], [data-testid="market-scroll"], [data-testid="extensions-page"], [data-testid="connectors-page"]')) return true
    const P = state.parts || {}
    if (!document.querySelector('#content-area') || !document.querySelector('[data-testid="sidebar-shell"], .sidebar-panel')) return false
    const onSkinnedView = Boolean((P.emptyHero && shown(P.emptyHero)) || (P.homeComposer && shown(P.homeComposer)) || (P.workPage && shown(P.workPage)))
    return !onSkinnedView
  }

  /** Nothing moves while the window is in the background; effects meant for the new-session page rest during a conversation or opaque overlay pages. */
  function fxActivity() {
    const idle = document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus())
    if (state.id) html().toggleAttribute('data-skin-idle', idle)
    const busy = working()
    const covered = onOverlayPage()
    if (fx) {
      const away = covered || (state.effects && state.effects.where !== 'always' && busy)
      fx.canvas.style.opacity = away ? '0' : '1'
      fx.ambient.setActive(!idle && !away)
    }
    if (fx2) {
      const away2 = covered || (state.effects?.second?.where !== 'always' && busy)
      fx2.canvas.style.opacity = away2 ? '0' : '1'
      fx2.ambient.setActive(!idle && !away2)
    }
  }

  /* ── Stickers ──────────────────────────────────────────────────── */

  let deco = null // { front, back, key, items: [{ s, img }] }

  function renderStickers() {
    const list = state.off || !state.id ? [] : state.stickers
    if (!list.length || !document.body) {
      if (deco) { deco.front.remove(); deco.back.remove(); deco = null }
      return
    }
    if (!deco) {
      const layer = z => { const d = document.createElement('div'); d.setAttribute('aria-hidden', 'true'); d.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:${z};overflow:hidden;`; return d }
      deco = { front: layer(40), back: layer(-1), key: '', items: [] }
      deco.front.id = 'cc-haha-skin-stickers'
      deco.back.id = 'cc-haha-skin-stickers-back'
    }
    for (const d of [deco.back, deco.front]) if (!d.isConnected) document.body.appendChild(d)
    const key = JSON.stringify(list)
    if (key !== deco.key) {
      deco.key = key
      deco.front.textContent = ''
      deco.back.textContent = ''
      deco.items = list.map(s => {
        const img = document.createElement('img')
        img.alt = ''
        img.draggable = false
        img.style.cssText = `position:absolute;left:0;top:0;width:${Math.round(s.size)}px;height:auto;opacity:0;transition:opacity .4s ease;${s.flip ? 'transform:scaleX(-1);' : ''}`
        img.onload = () => placeStickers()
        pictureUrl(s.sha256).then(url => { if (url) img.src = url })
        ;(s.layer === 'back' ? deco.back : deco.front).appendChild(img)
        return { s, img }
      })
    }
    placeStickers()
  }

  const rectOf = sel => {
    if (!sel) return null
    let best = null
    for (const e of document.querySelectorAll(sel)) {
      if (!live(e)) continue
      const r = e.getBoundingClientRect()
      if (r.width > 0 && r.height > 0 && (!best || r.width * r.height > best.width * best.height)) best = r
    }
    return best
  }
  const overlaps = (a, b, pad = 6) => b && a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad

  function heroSelector() {
    const empty = state.parts && state.parts.emptyHero
    return empty && shown(empty) ? `${empty} h1, ${empty} h1 + p` : state.hero
  }

  function heroRect() {
    const sel = heroSelector()
    const boxes = (sel ? [...document.querySelectorAll(sel)] : []).filter(live).map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0)
    if (!boxes.length) return null
    return { left: Math.min(...boxes.map(r => r.left)), right: Math.max(...boxes.map(r => r.right)), top: Math.min(...boxes.map(r => r.top)), bottom: Math.max(...boxes.map(r => r.bottom)) }
  }

  function placeStickers() {
    if (!deco) return
    if (onOverlayPage()) {
      for (const { img } of deco.items) img.style.opacity = '0'
      return
    }
    const P = state.parts || {}
    const W = window.innerWidth, H = window.innerHeight
    const busy = working()
    const side = rectOf(P.sidebar)
    const sideVisible = Boolean(side && side.width > 0 && side.left < 40)
    const sideOpen = Boolean(sideVisible && side.width > 120)
    const mainLeft = sideVisible ? side.right : 0
    const comp = rectOf(P.composer) || rectOf(P.homeComposer)
    const column = busy ? rectOf(P.column) : null
    const hero = busy ? null : heroRect()
    const dock = rectOf(P.sidebarDock)
    for (const { s, img } of deco.items) {
      const ratio = img.naturalWidth ? img.naturalHeight / img.naturalWidth : 1
      const width = s.size, height = width * ratio
      let left = null, top = null
      if (s.where === 'home' && busy) left = null
      else if (s.anchor === 'hero' && hero) {
        // Above the title and whatever cc-haha puts over it (its mark): the title's own group.
        const group = [...document.querySelectorAll(heroSelector())].find(live)?.parentElement?.getBoundingClientRect()
        left = (hero.left + hero.right) / 2 - width / 2; top = Math.min(group ? group.top : hero.top, hero.top) - height - 10
      }
      else if (s.anchor === 'composer' && comp) { left = comp.right - width - 26; top = comp.top - height * 0.8 }
      else if (s.anchor === 'corner') { left = W - width - 22; top = H - height - 18 }
      else if (s.anchor === 'corner-left') { left = mainLeft + 22; top = H - height - 18 }
      else if (s.anchor === 'sidebar' && sideOpen) { left = side.left + (side.width - width) / 2; top = (dock ? dock.top : side.bottom) - height - 10 }
      let show = left !== null && img.complete && img.naturalWidth > 0
      if (show) {
        left += s.x; top += s.y
        const box = { left, top, right: left + width, bottom: top + height }
        // In front of cc-haha, a sticker keeps out of what people read and press.
        if (s.layer !== 'back' && s.anchor !== 'composer' && (overlaps(box, comp) || overlaps(box, column))) show = false
        if (s.layer !== 'back' && s.anchor === 'hero' && box.top < 8) show = false
        if (s.layer !== 'back' && (s.anchor === 'corner' || s.anchor === 'corner-left') && box.left < mainLeft) show = false
        img.style.left = `${Math.round(left)}px`
        img.style.top = `${Math.round(top)}px`
      }
      img.style.opacity = show ? String(s.opacity) : '0'
    }
  }

  /* ── Button and panel ──────────────────────────────────────────── */

  let host = null
  let ui = null

  const PANEL_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap { font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; color: var(--cc-t1, #222); color-scheme: light; -webkit-font-smoothing: antialiased; }
.wrap[data-ground="dark"] { color-scheme: dark; }
button, input, select, textarea { font: inherit; color: inherit; }

/* Dock trigger button */
.btn { position: fixed; z-index: 2147483000; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 8px;
  border: 1px solid var(--cc-bd, #ddd); border-radius: 9px; background: rgba(var(--cc-bg-rgb, 255, 255, 255), 0.88); cursor: pointer; color: var(--cc-t2, #555);
  backdrop-filter: blur(12px) saturate(1.15); -webkit-backdrop-filter: blur(12px) saturate(1.15);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.45), 0 1px 2px rgba(0,0,0,.06); transition: color .15s ease, border-color .15s ease, background-color .15s ease, transform .14s ease; }
.wrap[data-ground="dark"] .btn { box-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 1px 3px rgba(0,0,0,.28); }
.btn:hover { color: var(--cc-t1, #222); border-color: var(--cc-ac-border, var(--cc-bd-strong, #bbb)); background: var(--cc-bg, #fff); }
.btn:active { transform: scale(0.97); }
.btn[data-active="true"] svg { color: var(--cc-ac, #c96442); }
.btn:focus-visible, .row:focus-visible, .act:focus-visible, .x:focus-visible, .nav-pill:focus-visible, .chip:focus-visible, .link-pill:focus-visible, .about-link:focus-visible, summary:focus-visible { outline: 2px solid var(--cc-ac, #c96442); outline-offset: 2px; }
.btn svg { width: 15px; height: 15px; flex-shrink: 0; }

/* Centered Studio Gallery Modal */
.panel { position: fixed; z-index: 2147483001; width: min(888px, calc(100vw - 44px)); height: min(676px, calc(100dvh - 76px)); display: flex; flex-direction: column;
  background: rgba(var(--cc-bg-rgb, 255, 255, 255), 0.94); border: 1px solid rgba(var(--cc-t1-rgb, 26, 28, 31), 0.12); border-radius: 20px;
  backdrop-filter: blur(26px) saturate(1.3); -webkit-backdrop-filter: blur(26px) saturate(1.3);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.55), 0 30px 80px -18px rgba(0,0,0,.30), 0 6px 20px rgba(0,0,0,.09); overflow: hidden; }
.wrap[data-ground="dark"] .panel { border-color: rgba(var(--cc-t1-rgb, 255, 255, 255), 0.13);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.09), 0 32px 86px -14px rgba(0,0,0,.68), 0 6px 22px rgba(0,0,0,.38); }
.panel-body { min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; flex: 1 1 auto; scrollbar-width: thin; scrollbar-color: rgba(var(--cc-t1-rgb, 120, 120, 120), 0.22) transparent; }
.head, .footbar { flex: 0 0 auto; }
.panel.drop { outline: 2px dashed var(--cc-ac, #c96442); outline-offset: -8px; }

/* Website-style Top Header Bar */
.head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px;
  border-bottom: 1px solid var(--cc-bd, #e6e6e6); background: rgba(var(--cc-bg-rgb, 255, 255, 255), 0.48); }
.brand { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; min-width: 0; }
.brand-mark { width: 24px; height: 24px; border-radius: 7.5px; flex-shrink: 0; position: relative;
  background: linear-gradient(135deg, var(--cc-ac, #c96442), var(--cc-ac2, #a84829));
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.38), 0 2px 7px rgba(var(--cc-ac-rgb, 201, 100, 66), 0.34); }
.brand-mark::after { content: ""; position: absolute; inset: 4.5px; border-radius: 3.5px; border: 1.5px solid rgba(255,255,255,0.9);
  background: linear-gradient(135deg, rgba(255,255,255,0.30) 0 50%, transparent 50% 100%); }
.brand-text { display: flex; align-items: center; gap: 6px; min-width: 0; }
.head .t { font-weight: 700; font-size: 14px; letter-spacing: -0.02em; color: var(--cc-t1, #222); white-space: nowrap; }
.brand-ver { font: 500 10.5px/1 ui-monospace, SFMono-Regular, Consolas, monospace; padding: 3px 6px; border-radius: 6px;
  background: var(--cc-s1, #efefef); color: var(--cc-t3, #777); border: 1px solid var(--cc-bd, #e2e2e2); white-space: nowrap; }

/* Center Segmented Tabs */
.tabs { display: inline-grid; grid-template-columns: repeat(3, minmax(60px, auto)); gap: 3px; padding: 3px; border-radius: 11px; flex: 0 0 auto;
  background: var(--cc-s0, #f4f4f4); border: 1px solid var(--cc-bd, #e5e5e5); }
.tab { min-height: 28px; padding: 0 11px; border: 0; border-radius: 8px; background: transparent; cursor: pointer; font-size: 12.5px; font-weight: 500; color: var(--cc-t2, #666); white-space: nowrap;
  transition: background-color .15s ease, color .15s ease, box-shadow .15s ease; }
.tab:hover:not([aria-selected="true"]) { color: var(--cc-t1, #222); }
.tab[aria-selected="true"] { background: var(--cc-bg, #fff); color: var(--cc-t1, #222); font-weight: 650;
  box-shadow: 0 1px 3px rgba(0,0,0,.09), 0 0 0 0.5px rgba(var(--cc-t1-rgb, 0, 0, 0), 0.06); }
.wrap[data-ground="dark"] .tab[aria-selected="true"] { background: var(--cc-s2, #252525); color: var(--cc-t1, #eee);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 1px 4px rgba(0,0,0,.35); }
.tab:focus-visible, .favorite:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--cc-ac, #c96442); outline-offset: 2px; }

/* Header Official Links + Actions */
.head-tools { display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex: 0 0 auto; }
.nav-pill { height: 28px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--cc-bd, #e2e2e2); background: var(--cc-s0, #f6f6f6);
  color: var(--cc-t2, #555); cursor: pointer; display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 550; white-space: nowrap;
  transition: border-color .14s ease, background-color .14s ease, color .14s ease, transform .12s ease; }
.nav-pill:hover { border-color: var(--cc-ac-border, #c96442); background: var(--cc-ac-soft, #fbeee8); color: var(--cc-ac-ink, var(--cc-t1, #222)); }
.nav-pill:active { transform: scale(0.96); }
.nav-pill span { display: inline-flex; align-items: center; }
.nav-pill svg { width: 13.5px; height: 13.5px; flex-shrink: 0; }
.head-sep { width: 1px; height: 16px; background: var(--cc-bd, #ddd); margin: 0 2px; flex-shrink: 0; }
.x { border: 0; background: transparent; cursor: pointer; width: 28px; height: 28px; border-radius: 8px; color: var(--cc-t2, #666); display: grid; place-items: center; flex-shrink: 0;
  transition: background-color .14s ease, color .14s ease, transform .12s ease; }
.x:hover { background: var(--cc-s1, #f0f0f0); color: var(--cc-t1, #222); }
.x:active { transform: scale(0.94); }
.x svg { width: 15px; height: 15px; }

/* Compact Studio Sub-Toolbar (Active theme + Search + Filters) */
.toolbar-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px 16px 10px; }
.current { flex: 1 1 250px; min-width: 0; padding: 7px 10px; border-radius: 12px; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 9px;
  background: linear-gradient(135deg, var(--cc-ac-soft, #fbeee8) 0%, var(--cc-s0, #f7f7f7) 100%);
  border: 1px solid var(--cc-ac-border, var(--cc-bd, #e2e2e2)); }
.current.is-original { background: var(--cc-s0, #f7f7f7); border-color: var(--cc-bd, #e2e2e2); }
.current-thumb { width: 42px; height: 28px; border-radius: 6px; border: 1px solid rgba(var(--cc-t1-rgb, 0, 0, 0), 0.12);
  background: var(--cc-s1, #eee) center / cover no-repeat; position: relative; overflow: hidden; flex-shrink: 0; box-shadow: 0 1px 4px rgba(0,0,0,.1); }
.current-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.current-copy { min-width: 0; display: grid; gap: 1px; }
.current-kicker { font-size: 10px; font-weight: 650; letter-spacing: 0.04em; color: var(--cc-ac-ink, var(--cc-t3, #777)); text-transform: uppercase; }
.current.is-original .current-kicker { color: var(--cc-t3, #888); }
.current .hint { color: var(--cc-t1, #222); font-size: 12.5px; font-weight: 650; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.search-tools { flex: 1 1 340px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-box { position: relative; flex: 1 1 180px; min-width: 150px; display: flex; align-items: center; }
.search-ic { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); width: 14px; height: 14px; color: var(--cc-t3, #888); pointer-events: none; }
input[type="search"] { width: 100%; min-width: 0; height: 34px; background: var(--cc-s0, #fafafa); border: 1px solid var(--cc-bd, #ddd); border-radius: 10px; padding: 0 10px 0 31px; font-size: 12.5px;
  transition: border-color .15s ease, background-color .15s ease, box-shadow .15s ease; }
input[type="search"]:focus { border-color: var(--cc-ac, #c96442); background: var(--cc-bg, #fff); outline: none; box-shadow: 0 0 0 2px rgba(var(--cc-ac-rgb, 201, 100, 66), 0.18); }
.filters { display: flex; gap: 5px; align-items: center; flex-shrink: 0; }
.filters .chip { height: 30px; padding: 0 10px; border-radius: 9px; font-size: 12px; display: inline-flex; align-items: center; gap: 5px; }
.filters .chip b { font-weight: 600; font-size: 11px; opacity: 0.72; }
.filters [aria-pressed="true"] { border-color: var(--cc-ac-border, var(--cc-ac, #c96442)); background: var(--cc-ac-soft, #fbeee8); color: var(--cc-ac-ink, var(--cc-t1, #222)); font-weight: 650; }
.genre-bar { padding: 0 16px 9px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.genre-bar .chip { height: 27px; padding: 0 10px; border-radius: 99px; font-size: 11.5px; display: inline-flex; align-items: center; gap: 5px; background: var(--cc-s0, #f7f7f7); }
.genre-bar .chip b { font-weight: 600; font-size: 10.5px; opacity: 0.7; font-variant-numeric: tabular-nums; }
.genre-bar [aria-pressed="true"] { border-color: var(--cc-ac-border, var(--cc-ac, #c96442)); background: var(--cc-ac-soft, #fbeee8); color: var(--cc-ac-ink, var(--cc-t1, #222)); font-weight: 650; }

/* 3-Column Visual Gallery Grid */
.list { padding: 4px 16px 16px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-content: start; }
.theme-item { position: relative; min-width: 0; }
.row { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; padding: 0;
  border: 1.5px solid var(--cc-bd, #e2e2e2); border-radius: 14px; background: var(--cc-s0, #f8f8f8); cursor: pointer; text-align: left; overflow: hidden;
  transition: border-color .16s ease, transform .16s cubic-bezier(0.22, 1, 0.36, 1), box-shadow .16s ease, background-color .16s ease; }
.row:hover { border-color: var(--cc-ac-border, var(--cc-bd2, #bbb)); transform: translateY(-2px);
  box-shadow: 0 12px 26px -12px rgba(0,0,0,.22); }
.wrap[data-ground="dark"] .row:hover { box-shadow: 0 14px 30px -10px rgba(0,0,0,.55); }
.row[aria-checked="true"] { border-color: var(--cc-ac, #c96442); background: var(--cc-ac-soft, #fbeee8);
  box-shadow: 0 0 0 1px rgba(var(--cc-ac-rgb, 201, 100, 66), 0.35), 0 12px 26px -12px rgba(var(--cc-ac-rgb, 201, 100, 66), 0.36); }

/* 16:10 Card Cover Artwork */
.thumb { width: 100%; aspect-ratio: 16 / 10; position: relative; overflow: hidden; background: var(--cc-s1, #eee); border-bottom: 1px solid rgba(var(--cc-t1-rgb, 0,0,0), 0.07); flex-shrink: 0; display: block; }
.thumb-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .24s ease, transform .32s cubic-bezier(0.22, 1, 0.36, 1); }
.thumb-img.loaded { opacity: 1; }
.row:hover .thumb-img.loaded { transform: scale(1.045); }
.thumb-scrim { position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(180deg, rgba(0,0,0,0.14) 0%, transparent 32%, transparent 62%, rgba(0,0,0,0.34) 100%); }

/* Original cc-haha Split Light/Dark Schematic */
.thumb-orig { display: grid; grid-template-columns: 1fr 1fr; }
.thumb-orig .half { padding: 10px 8px; display: flex; flex-direction: column; justify-content: space-between; position: relative; }
.thumb-orig .half-l { background: #ffffff; border-right: 1px solid #e4e4e7; }
.thumb-orig .half-d { background: #18181b; }
.thumb-orig .bar { height: 5px; width: 58%; border-radius: 3px; }
.thumb-orig .half-l .bar { background: #d4d4d8; }
.thumb-orig .half-d .bar { background: #3f3f46; }
.thumb-orig .mini-comp { height: 24px; border-radius: 6px; padding: 4px 5px; display: flex; align-items: flex-end; justify-content: flex-end; }
.thumb-orig .half-l .mini-comp { background: #f4f4f5; border: 1px solid #e4e4e7; }
.thumb-orig .half-d .mini-comp { background: #27272a; border: 1px solid #3f3f46; }
.thumb-orig .dot { width: 9px; height: 9px; border-radius: 3px; }
.thumb-orig .half-l .dot { background: #18181b; }
.thumb-orig .half-d .dot { background: #fafafa; }

/* Pure-color Minimal Theme Schematic */
.thumb-plain { display: grid; grid-template-columns: 30% 1fr; background: var(--p-bg, #fff); }
.thumb-plain .pside { background: var(--p-s0, #eee); border-right: 1px solid var(--p-bd, #ddd); padding: 10px 8px; display: grid; gap: 5px; align-content: start; }
.thumb-plain .pside i { display: block; height: 4px; border-radius: 2px; background: var(--p-t2, #888); opacity: 0.28; }
.thumb-plain .pside i:first-child { width: 78%; background: var(--p-ac, #c96442); opacity: 0.92; }
.thumb-plain .pside i:nth-child(3) { width: 62%; }
.thumb-plain .pmain { padding: 10px 10px 26px; display: flex; flex-direction: column; justify-content: space-between; gap: 6px; }
.thumb-plain .plines { display: grid; gap: 4px; }
.thumb-plain .pline { height: 4.5px; width: 76%; border-radius: 2.5px; background: var(--p-t1, #222); opacity: 0.3; }
.thumb-plain .pline.s { width: 48%; opacity: 0.18; }
.thumb-plain .pcode { padding: 5px 6px; border-radius: 5px; background: var(--p-s0, #eee); border: 1px solid var(--p-bd, #ddd); display: grid; gap: 3.5px; }
.thumb-plain .pcode i { display: block; height: 3.5px; border-radius: 2px; background: var(--p-t1, #222); opacity: 0.28; width: 78%; }
.thumb-plain .pcode i:first-child { width: 52%; background: var(--p-ac, #c96442); opacity: 0.85; }
.thumb-plain .pcode i:last-child { width: 64%; opacity: 0.2; }
.thumb-plain .pcomp { height: 22px; border-radius: 6px; border: 1px solid var(--p-bd, #ddd); background: var(--p-s1, #f5f5f5); display: flex; justify-content: flex-end; align-items: center; padding: 0 5px; }
.thumb-plain .pcomp b { width: 9px; height: 9px; border-radius: 3px; background: var(--p-ac, #c96442); }
.current-thumb.thumb-plain .pmain { padding: 6px; gap: 4px; }
.current-thumb.thumb-plain .pcode { display: none; }

/* Floating Cover Swatches, Active Pill, Badges & Star */
.thumb .sw { position: absolute; bottom: 7px; left: 7px; display: inline-flex; gap: 3px; padding: 3px 5px; border-radius: 99px;
  background: rgba(15, 17, 22, 0.42); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.thumb .sw i { display: block; width: 8px; height: 8px; border-radius: 99px; box-shadow: 0 0 0 1px rgba(255,255,255,0.5); }
.cover-badges { position: absolute; bottom: 7px; right: 7px; display: inline-flex; gap: 3px; }
.cover-badge { font-size: 9.5px; font-weight: 650; line-height: 1; padding: 3px 6px; border-radius: 99px;
  background: rgba(15, 17, 22, 0.56); color: #fff; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
  border: 0.5px solid rgba(255,255,255,0.22); }
.active-pill { position: absolute; top: 8px; left: 8px; display: inline-flex; align-items: center; gap: 4px;
  padding: 3px 8px; border-radius: 99px; background: var(--cc-ac, #c96442); color: var(--cc-on-ac, #fff);
  font-size: 10.5px; font-weight: 700; letter-spacing: 0.01em; box-shadow: 0 3px 10px rgba(0,0,0,.26); }

/* Card Footer Info */
.row-info { width: 100%; min-width: 0; padding: 9px 11px 10px; display: grid; gap: 3px; }
.name { font-weight: 650; font-size: 13px; line-height: 1.3; color: var(--cc-t1, #222); display: flex; align-items: center; gap: 5px; min-width: 0; }
.name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta-row { display: flex; align-items: center; gap: 5px; min-width: 0; }
.meta { color: var(--cc-t3, #777); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row[aria-checked="true"] .meta { color: var(--cc-ac-ink, var(--cc-t2, #555)); opacity: 0.88; }

/* Overlaid Top-Right Card Actions (Star & Delete) */
.row-actions { position: absolute; top: 7px; right: 7px; z-index: 2; display: flex; align-items: center; gap: 4px; }
.favorite { width: 27px; height: 27px; border: 0.5px solid rgba(255,255,255,0.25); border-radius: 99px;
  background: rgba(15, 17, 22, 0.42); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
  color: rgba(255,255,255,0.88); cursor: pointer; display: grid; place-items: center;
  transition: color .14s ease, background-color .14s ease, transform .14s ease; }
.favorite:hover { background: rgba(15, 17, 22, 0.68); color: #ffd166; transform: scale(1.06); }
.favorite:active { transform: scale(0.92); }
.favorite svg { width: 14px; height: 14px; }
.favorite[aria-pressed="true"] { background: rgba(15, 17, 22, 0.72); color: #ffd166; border-color: rgba(255, 209, 102, 0.55); }
.del { border: 0.5px solid rgba(255,255,255,0.25); background: rgba(180, 38, 35, 0.85); color: #fff; cursor: pointer;
  padding: 3px 7px; border-radius: 99px; font-size: 10.5px; font-weight: 600; visibility: hidden; backdrop-filter: blur(6px); }
.theme-item:hover .del, .theme-item:focus-within .del { visibility: visible; }
.del:hover { background: #c5221f; }
.empty { grid-column: 1 / -1; padding: 36px 16px; text-align: center; color: var(--cc-t3, #888); font-size: 13px; }

/* Balanced 2-Column Layouts for Appearance & Settings */
.studio-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 12px; padding: 4px 16px 16px; align-items: start; }
.studio-col { display: grid; gap: 10px; min-width: 0; }
.appearance { padding: 0; display: grid; gap: 10px; }
.appearance fieldset { min-width: 0; margin: 0; padding: 11px 12px; border: 1px solid var(--cc-bd, #e2e2e2); border-radius: 13px; background: var(--cc-s0, #f7f7f7); display: grid; gap: 10px; }
.appearance legend { padding: 0 6px; font-size: 11.5px; font-weight: 650; color: var(--cc-t2, #555); }
.appearance-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.appearance-grid label { min-width: 0; }
.appearance select { height: 32px; }
.appearance-actions { display: flex; flex-wrap: wrap; gap: 7px; }
.appearance-actions .act { padding: 0 11px; }
.css-details { border: 1px solid var(--cc-bd, #e2e2e2); border-radius: 12px; background: var(--cc-s0, #f7f7f7); margin: 0; }
.css-details summary { padding: 9px 11px; font-size: 12px; }
.css-details .box, .css-details > p, .css-details > button { margin-inline: 11px; }
.css-editor { display: block; width: calc(100% - 22px); min-height: 110px; resize: vertical; max-height: 220px; margin: 8px 11px; border: 1px solid var(--cc-bd, #ddd); border-radius: 8px; padding: 8px; background: var(--cc-bg, #fff); font: 12px/1.6 ui-monospace, Consolas, monospace; tab-size: 2; }
.appearance-error { font-size: 12px; color: var(--cc-er-ink, #a11); padding: 9px 10px; background: var(--cc-er-soft, #fde8e8); border-radius: 9px; overflow-wrap: anywhere; }
.note { margin: 0 16px 8px; padding: 9px 12px; border-radius: 10px; background: var(--cc-wn-soft, #fff4e0); color: var(--cc-wn-ink, #7a4b00); font-size: 12px; border: 1px solid rgba(var(--cc-t1-rgb, 0,0,0), 0.06); }
.mcp-tip { margin: 0 16px 8px; border: 1px solid var(--cc-ac-border, var(--cc-bd, #e2e2e2)); border-radius: 11px; background: color-mix(in srgb, var(--cc-ac-soft, #f7f3ee) 60%, var(--cc-s0, #f7f7f7)); }
.mcp-tip summary { padding: 8px 11px; font-size: 12px; font-weight: 600; color: var(--cc-t1, #222); }
.mcp-tip .box { padding: 0 11px 10px; gap: 8px; }
.mcp-tip .hint { font-size: 11.5px; color: var(--cc-t2, #555); }
.mcp-tip-actions { display: flex; flex-wrap: wrap; gap: 6px; }

details { border: 1px solid var(--cc-bd, #e2e2e2); border-radius: 13px; background: var(--cc-s0, #f7f7f7); overflow: hidden; }
.tweaks-card { margin: 0; }
summary { list-style: none; cursor: pointer; padding: 10px 12px; font-weight: 600; font-size: 12.5px; display: flex; align-items: center; gap: 8px; }
summary::-webkit-details-marker { display: none; }
summary::after { content: ""; margin-left: auto; width: 6.5px; height: 6.5px; border-right: 1.6px solid var(--cc-t3, #888); border-bottom: 1.6px solid var(--cc-t3, #888); transform: rotate(-45deg); transition: transform .15s; }
details[open] summary::after { transform: rotate(45deg); }
summary .sub { font-weight: 400; color: var(--cc-t3, #888); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.box { padding: 0 12px 12px; display: grid; gap: 10px; }
.hint { color: var(--cc-t3, #888); font-size: 12px; margin: 0; line-height: 1.5; }
.field { display: grid; gap: 5px; }
.field .lab { display: flex; justify-content: space-between; font-size: 12px; color: var(--cc-t2, #555); }
.field .ends { display: flex; justify-content: space-between; font-size: 11px; color: var(--cc-t3, #888); }
input[type="range"] { width: 100%; accent-color: var(--cc-ac, #c96442); margin: 0; }
.check { display: flex; align-items: center; gap: 8px; font-size: 12.5px; cursor: pointer; }
.check input { accent-color: var(--cc-ac, #c96442); margin: 0; }
.pair { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto 74px; gap: 6px; align-items: center; font-size: 12px; }
select, input[type="time"] { width: 100%; height: 29px; border: 1px solid var(--cc-bd2, #ccc); border-radius: 8px; background: var(--cc-bg, #fff); padding: 0 7px; font-size: 12px; }
.chip { justify-self: start; height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--cc-bd, #ddd); background: var(--cc-bg, #fff); cursor: pointer; font-size: 12px; font-weight: 550; white-space: nowrap;
  transition: border-color .14s ease, background-color .14s ease, transform .12s ease; }
.chip:hover { border-color: var(--cc-ac-border, var(--cc-bd-strong, #bbb)); }
.chip:active { transform: scale(0.97); }
.chip.primary { background: var(--cc-ac, #c96442); color: var(--cc-on-ac, #fff); border-color: transparent; }
.accent-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.accent-dot { width: 22px; height: 22px; border-radius: 7px; border: 1px solid rgba(0,0,0,.18); padding: 0; cursor: pointer; }
.accent-dot[aria-pressed="true"] { outline: 2px solid var(--cc-t1, #222); outline-offset: 2px; }
.accent-hex { width: 82px; height: 26px; padding: 0 6px; border: 1px solid var(--cc-bd2, #ccc); border-radius: 7px; background: var(--cc-bg, #fff); font: 11.5px ui-monospace, Consolas, monospace; text-transform: uppercase; }
.petrow { display: flex; align-items: center; gap: 10px; padding: 11px 12px; border: 1px solid var(--cc-bd, #e2e2e2); border-radius: 13px; background: var(--cc-s0, #f7f7f7); font-size: 12.5px; }
.petrow span { flex: 1; min-width: 0; }

/* About / Official Links card in Settings */
.about-card { border: 1px solid var(--cc-bd, #e2e2e2); border-radius: 14px; background: var(--cc-s0, #f7f7f7); padding: 14px; display: grid; gap: 10px; }
.about-head { display: flex; align-items: center; gap: 9px; }
.about-head b { font-size: 13.5px; font-weight: 700; }
.about-grid { display: grid; gap: 8px; }
.about-link { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 11px; border: 1px solid var(--cc-bd, #ddd); background: var(--cc-bg, #fff);
  cursor: pointer; text-align: left; color: var(--cc-t1, #222);
  transition: border-color .14s ease, background-color .14s ease, transform .14s ease, box-shadow .14s ease; }
.about-link:hover { border-color: var(--cc-ac-border, #c96442); background: var(--cc-ac-soft, #fbeee8); transform: translateY(-1px); box-shadow: 0 4px 12px -6px rgba(0,0,0,.18); }
.about-ic { width: 32px; height: 32px; border-radius: 9px; background: var(--cc-ac-soft, #fbeee8); color: var(--cc-ac, #c96442); display: grid; place-items: center; flex-shrink: 0; }
.about-ic svg { width: 16px; height: 16px; }
.about-copy { min-width: 0; display: grid; gap: 2px; }
.about-copy b { font-size: 12.5px; font-weight: 650; }
.about-copy small { font-size: 11px; color: var(--cc-t3, #777); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.about-link .ext { font-size: 13px; color: var(--cc-t3, #888); }

/* Profiles section */
.profiles { margin: 0; padding: 12px; border: 1px solid var(--cc-bd, #e2e2e2); border-radius: 13px; background: var(--cc-s0, #f7f7f7); }
.profiles h3 { margin: 0 0 3px; font-size: 12.5px; font-weight: 650; }
.profiles .hint { line-height: 1.5; }
.profile-options { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin: 9px 0; }
.profile-groups { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; margin: 9px 0; }
.profile-groups button { border: 1px solid transparent; padding: 6px 2px; border-radius: 7px; font-size: 11px; background: var(--cc-bg, #fff); cursor: pointer; }
.profile-groups [aria-pressed="true"] { color: var(--cc-ac-ink, #86452b); border-color: var(--cc-ac-border, #c79b85); background: var(--cc-ac-soft, #f5e9e2); font-weight: 600; }
.profile-option { text-align: left; position: relative; display: grid; grid-template-columns: 34px 1fr; align-items: center; gap: 8px; padding: 8px; border: 1px solid var(--cc-bd, #ddd); border-radius: 10px; background: var(--cc-bg, #fff); cursor: pointer; min-width: 0; }
.profile-option b { font-size: 12px; font-weight: 600; }
.profile-option small { display: block; color: var(--cc-t3, #888); font-size: 10px; margin-top: 2px; }
.profile-option[aria-pressed="true"] { background: var(--cc-ac-soft, #f2ebe5); border-color: var(--cc-ac, #b86b45); box-shadow: inset 0 0 0 1px var(--cc-ac, #b86b45); }
.profile-option:focus-visible { outline: 2px solid var(--cc-ac, #b86b45); outline-offset: 2px; }
.profile-sample { height: 34px; border: 1px solid var(--cc-ac-border, #b7bcc2); border-radius: 8px; background: linear-gradient(135deg, var(--cc-s1, #eee), var(--cc-ac-soft, #f8eee9)); padding: 6px 4px; display: grid; gap: 3px; }
.profile-sample::before, .profile-sample::after { content: ''; background: var(--cc-ac, #b86b45); opacity: .35; height: 4px; border-radius: 3px; }
.profile-sample::after { width: 65%; justify-self: end; opacity: .65; }
[data-profile="vivid"] .profile-sample { background: var(--cc-ac-soft, #f8eee9); border-left: 3px solid var(--cc-ac, #b86b45); }
[data-profile="quiet"] .profile-sample { background: var(--cc-bg, #fff); border-radius: 5px; }
[data-profile="paper"] .profile-sample { background: #f0e9d9; border-radius: 2px; border-bottom: 3px double #b5a589; }
[data-profile="terminal"] .profile-sample { border-radius: 1px; background: var(--cc-s2, #eee); border-top: 2px solid var(--cc-ac, #b86b45); }
[data-profile="neon"] .profile-sample { background: var(--cc-s0, #222); box-shadow: inset 0 0 8px var(--cc-ac-soft, #988899), 0 0 6px var(--cc-ac-border, #988899); }
@media (prefers-reduced-motion: no-preference) { .profile-option { transition: border-color .18s ease, background-color .18s ease; } }
.update-notes { white-space: pre-wrap; max-height: 90px; overflow: auto; font-size: 12px; }

/* Unified Bottom Studio Footer */
.footbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; border-top: 1px solid var(--cc-bd, #e5e5e5);
  background: rgba(var(--cc-bg-rgb, 255, 255, 255), 0.56); flex-wrap: wrap; }
.foot-actions { display: flex; align-items: center; gap: 8px; }
.act { min-height: 33px; height: auto; padding: 6px 13px; border-radius: 10px; border: 1px solid var(--cc-bd, #ddd); background: var(--cc-s0, #fafafa); cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-size: 12.5px; font-weight: 550; white-space: nowrap;
  transition: filter .14s ease, border-color .14s ease, transform .12s ease; }
.act span { display: inline-flex; align-items: center; }
.act svg { width: 14px; height: 14px; flex-shrink: 0; }
.act.primary { background: var(--cc-ac, #c96442); color: var(--cc-on-ac, #fff); border-color: transparent;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.22), 0 2px 8px -2px rgba(var(--cc-ac-rgb, 201, 100, 66), 0.45); }
.act:hover { filter: brightness(1.04); border-color: var(--cc-bd2, #ccc); }
.act.primary:hover { border-color: transparent; }
.act:active { transform: scale(0.98); }
.act[disabled] { opacity: .6; cursor: default; transform: none; }
.foot-meta { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.foot-links { display: inline-flex; align-items: center; gap: 4px; min-width: 0; flex-wrap: wrap; }
.link-pill { border: 0; background: transparent; padding: 4px 7px; border-radius: 7px; color: var(--cc-t2, #666); cursor: pointer;
  display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 550; transition: color .14s ease, background-color .14s ease; }
.link-pill:hover { color: var(--cc-ac, #c96442); background: var(--cc-ac-soft, rgba(var(--cc-ac-rgb, 201, 100, 66), 0.1)); }
.link-pill span { display: inline-flex; align-items: center; }
.link-pill svg { width: 13px; height: 13px; flex-shrink: 0; }
.link-dot { opacity: 0.4; user-select: none; }
.kbd { font: 500 10.5px/1 ui-monospace, SFMono-Regular, Consolas, monospace; padding: 4px 7px; border-radius: 6px;
  background: var(--cc-s1, #efefef); border: 1px solid var(--cc-bd, #ddd); color: var(--cc-t3, #777); white-space: nowrap; }

.toast { position: fixed; z-index: 2147483002; left: 50%; bottom: 28px; transform: translateX(-50%); max-width: 520px; padding: 10px 14px; border-radius: 10px;
  background: var(--cc-t1, #222); color: var(--cc-bg, #fff); box-shadow: 0 10px 30px rgba(0,0,0,.25); font-size: 13px; }
.toast.err { background: var(--cc-er, #c33); color: #fff; }
.confirm { margin: 12px 16px 4px; padding: 11px 13px; border: 1px solid var(--cc-bd, #e5e5e5); border-radius: 13px; background: var(--cc-s0, #f7f7f7); display: grid; gap: 8px; }
.confirm .actions { display: flex; gap: 8px; justify-content: flex-end; }
.confirm .act { padding: 0 12px; }
.confirm .danger { background: var(--cc-er, #c33); color: #fff; border-color: transparent; }
.install-card { margin: 12px 16px 4px; padding: 13px 14px; border-radius: 14px; border: 1px solid var(--cc-ac-border, #c96442); background: var(--cc-ac-soft, #fbeee8); display: grid; gap: 8px; }
.install-card h3 { margin: 0; font-size: 13.5px; font-weight: 650; }
.install-card .install-name { font-size: 14px; font-weight: 650; overflow-wrap: anywhere; }
.install-card dl { margin: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 3px 10px; font-size: 12px; }
.install-card dt { color: var(--cc-t3, #666); white-space: nowrap; }
.install-card dd { margin: 0; color: var(--cc-t1, #222); overflow-wrap: anywhere; }
.install-card .install-warn { padding: 6px 8px; border-radius: 7px; background: var(--cc-wn-soft, #fff4e0); color: var(--cc-wn-ink, #7a4b00); font-size: 11.5px; }
.install-card .actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 2px; }
.install-card .act { padding: 4px 12px; }

@media (max-width: 820px) {
  .head { flex-wrap: wrap; row-gap: 8px; }
  .head .tabs { order: 3; width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); }
  .list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .studio-cols { grid-template-columns: 1fr; }
}
@media (max-width: 520px) {
  .list { grid-template-columns: 1fr; }
  .nav-pill .nav-lbl { display: none; }
}
@media (prefers-reduced-motion: no-preference) { .panel { animation: rise .18s cubic-bezier(0.22, 1, 0.36, 1); } }
@keyframes rise { from { opacity: 0; transform: translateY(10px) scale(0.98); } }
`
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.8-1.9 0-.5-.2-.9-.5-1.3-.3-.3-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.4 17 3 12 3Z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15.5" cy="7.5" r="1"/></svg>'
  const DICE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.1" fill="currentColor"/><circle cx="15" cy="15" r="1.1" fill="currentColor"/><circle cx="15" cy="9" r="1.1" fill="currentColor"/><circle cx="9" cy="15" r="1.1" fill="currentColor"/></svg>'
  const CROSS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>'
  const GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/></svg>'
  const SPARKLE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M19 3v3M20.5 4.5h-3M5 17v3M6.5 18.5h-3"/></svg>'
  const GITHUB = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.2a9.8 9.8 0 0 0-3.1 19.1c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.7 1a9.4 9.4 0 0 1 5 0c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A9.8 9.8 0 0 0 12 2.2Z"/></svg>'
  const BOOK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M8 7h8M8 11h6"/></svg>'
  const SEARCH_IC = '<svg class="search-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
  const STAR_ON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.4 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17.3l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3.4Z"/></svg>'
  const STAR_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.4 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17.3l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3.4Z"/></svg>'
  const UPLOAD_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg>'
  const FOLDER_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>'

  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') e.textContent = v
      else if (k === 'html') e.innerHTML = v
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : String(v))
    }
    for (const c of children) if (c) e.append(c)
    return e
  }

  function ensureUi() {
    if (ui || state.off || !document.body) return
    host = document.createElement('div')
    host.id = HOST_ID
    const root = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = PANEL_CSS
    const wrap = el('div', { class: 'wrap' })
    const btn = el('button', { class: 'btn', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => togglePanel() })
    btn.innerHTML = ICON
    btn.append(el('span', { text: w('button') }))
    wrap.append(btn)
    root.append(style, wrap)
    document.body.appendChild(host)
    ui = { root, wrap, btn, panel: null, toast: null, confirm: null, file: null }
    placeButton()
  }

  /** Where the new-session title and subtitle are, for the soft backing the stylesheet draws behind them. */
  function placeHero() {
    const h = html()
    const r = heroRect()
    if (!r) {
      for (const k of ['x', 'y', 'w', 'h']) h.style.removeProperty(`--skin-hero-${k}`)
      return
    }
    h.style.setProperty('--skin-hero-x', `${Math.round((r.left + r.right) / 2)}px`)
    h.style.setProperty('--skin-hero-y', `${Math.round((r.top + r.bottom) / 2)}px`)
    h.style.setProperty('--skin-hero-w', `${Math.round((r.right - r.left) / 2 + 150)}px`)
    h.style.setProperty('--skin-hero-h', `${Math.round((r.bottom - r.top) / 2 + 90)}px`)
  }

  /** In the sidebar's bottom bar, left of the version number; bottom-left of the window when the sidebar is closed. */
  function placeButton() {
    placeHero()
    placeStickers()
    fxActivity()
    if (!ui) return
    const b = ui.btn
    const version = document.querySelector('[data-testid="sidebar-app-version"]')
    const dock = document.querySelector('[data-testid="sidebar-settings-dock"]')
    const side = rectOf(state.parts?.sidebar || '.sidebar-panel')
    const r = version?.getBoundingClientRect()
    const d = dock?.getBoundingClientRect()
    const vw = document.documentElement.clientWidth || window.innerWidth
    const vh = document.documentElement.clientHeight || window.innerHeight
    const width = b.offsetWidth || 70
    let left, top
    if (r && d && r.width > 0 && d.width > 120) {
      left = Math.max(d.left + 96, r.left - width - 6)
      top = d.top + (d.height - 28) / 2
    } else if (side && side.width > 0 && side.left < 40) {
      // cc-haha 0.8.0 collapses the sidebar into a 72px icon rail with a bottom settings icon;
      // place the Themes button cleanly to the right of the rail so it never overlaps the dock icon.
      left = side.right + 12
      top = d && d.height > 0 ? d.top + (d.height - 28) / 2 : vh - 40
    } else {
      left = 12
      top = vh - 40
    }
    left = Math.max(8, Math.min(left, vw - width - 8))
    top = Math.max(8, Math.min(top, vh - 36))
    b.style.left = `${Math.round(left)}px`
    b.style.top = `${Math.round(top)}px`
    if (ui.panel) placePanel()
  }

  function placePanel() {
    const p = ui.panel
    const vw = document.documentElement.clientWidth || window.innerWidth
    const vh = document.documentElement.clientHeight || window.innerHeight
    const pw = p.offsetWidth || Math.min(888, vw - 44)
    const ph = p.offsetHeight || Math.min(676, vh - 76)
    const left = Math.max(12, Math.round((vw - pw) / 2))
    const top = Math.max(16, Math.round((vh - ph) / 2))
    p.style.left = `${left}px`
    p.style.top = `${top}px`
    p.style.bottom = 'auto'
  }

  function togglePanel(open = !state.panelOpen) {
    if (!ui) return
    state.panelOpen = open
    ui.btn.setAttribute('aria-expanded', String(open))
    if (!open) {
      state.searchComposing = false
      state.searchDrawPending = false
      endHover()
      if (thumbObserver) { thumbObserver.disconnect(); thumbObserver = null }
      ui.panel?.remove()
      ui.panel = null
      ui.confirm = null
      evictPictures()
      return
    }
    send({ t: 'list' })
    drawPanel()
  }

  function originalThumb(cls = 'thumb') {
    return el('span', { class: `${cls} thumb-orig`, 'aria-hidden': 'true' }, [
      el('span', { class: 'half half-l' }, [el('span', { class: 'bar' }), el('span', { class: 'mini-comp' }, [el('span', { class: 'dot' })])]),
      el('span', { class: 'half half-d' }, [el('span', { class: 'bar' }), el('span', { class: 'mini-comp' }, [el('span', { class: 'dot' })])]),
    ])
  }

  let thumbObserver = null
  function loadThumbImg(img, sha) {
    if (!sha || img.dataset.loading) return
    img.dataset.loading = '1'
    pictureUrl(sha).then(url => {
      if (!url) return
      img.onload = () => img.classList.add('loaded')
      img.src = url
      if (img.complete && img.naturalWidth > 0) img.classList.add('loaded')
    })
  }

  function thumbFor(t, cls = 'thumb', { active = false, badges = [], eager = false } = {}) {
    // library.ts emits [bg, s0 ?? s1, ac, t1] -> g[2] is accent, g[3] is text.
    const g = (t.defaultVariant === 'dark' ? t.swatches.dark : t.swatches.light)
    if (!t.hasPicture) {
      const box = el('span', {
        class: `${cls} thumb-plain`, 'aria-hidden': 'true',
        style: `--p-bg:${g[0]};--p-s0:${g[1]};--p-s1:${g[1]};--p-bd:${g[3]}33;--p-t1:${g[3]};--p-t2:${g[3]};--p-ac:${g[2]}`,
      }, [
        el('span', { class: 'pside' }, [el('i'), el('i'), el('i')]),
        el('span', { class: 'pmain' }, [
          el('span', { class: 'plines' }, [el('span', { class: 'pline' }), el('span', { class: 'pline s' })]),
          el('span', { class: 'pcode' }, [el('i'), el('i'), el('i')]),
          el('span', { class: 'pcomp' }, [el('b')]),
        ]),
      ])
      if (cls === 'thumb') {
        const sw = el('span', { class: 'sw' })
        for (const c of [g[0], g[1], g[2]]) { const i = el('i'); i.style.background = c; sw.append(i) }
        box.append(sw)
        if (active) box.append(el('span', { class: 'active-pill', text: `✓ ${w('using')}` }))
        const plainBadges = [w('noPicture'), ...badges]
        box.append(el('span', { class: 'cover-badges' }, plainBadges.map(b => el('span', { class: 'cover-badge', text: b }))))
      }
      return box
    }
    const box = el('span', { class: cls, 'aria-hidden': 'true' })
    box.style.background = `linear-gradient(135deg, ${g[0]} 0%, ${g[1]} 65%, ${g[2]}38 100%)`
    if (t.pictureSha) {
      const img = el('img', { class: cls === 'thumb' ? 'thumb-img' : '', alt: '', draggable: 'false' })
      img.dataset.sha = t.pictureSha
      box.append(img)
      if (state.pictures.has(t.pictureSha) || eager || cls !== 'thumb') loadThumbImg(img, t.pictureSha)
      else if (thumbObserver) thumbObserver.observe(img)
      else loadThumbImg(img, t.pictureSha)
    }
    if (cls === 'thumb') {
      box.append(el('span', { class: 'thumb-scrim' }))
      const sw = el('span', { class: 'sw' })
      for (const c of [g[0], g[1], g[2]]) { const i = el('i'); i.style.background = c; sw.append(i) }
      box.append(sw)
      if (active) box.append(el('span', { class: 'active-pill', text: `✓ ${w('using')}` }))
      if (badges.length) box.append(el('span', { class: 'cover-badges' }, badges.map(b => el('span', { class: 'cover-badge', text: b }))))
    }
    return box
  }

  /* hover to preview: the theme shows on the page; leaving the list or closing the panel puts the chosen one back */
  let hoverTimer = null
  let hovered = null
  function hoverTheme(id) {
    clearTimeout(hoverTimer)
    hoverTimer = setTimeout(() => {
      const chosen = state.library ? state.library.current : null
      if (id === hovered) return
      hovered = id
      if (id === chosen) { send({ t: 'preview', id: null }); return }
      send({ t: 'preview', id })
    }, 260)
  }
  function endHover() {
    clearTimeout(hoverTimer)
    if (hovered !== null || state.previewing) { hovered = null; send({ t: 'preview', id: null }) }
  }

  let tweakTimer = null
  function sendTweak(id, tweak, now = false) {
    clearTimeout(tweakTimer)
    const { presentation: ignored, ...plain } = tweak
    const go = () => send({ t: 'tweak', id, tweak: plain })
    if (now) go(); else tweakTimer = setTimeout(go, 140)
  }

  function rangeField(label, value, min, max, step, onInput, ends) {
    const out = el('span', { text: '' })
    const input = el('input', { type: 'range', min, max, step, value })
    const update = () => { out.textContent = onInput.format ? onInput.format(Number(input.value)) : '' }
    input.addEventListener('input', () => { update(); onInput(Number(input.value), false) })
    input.addEventListener('change', () => onInput(Number(input.value), true))
    update()
    return el('label', { class: 'field' }, [
      el('span', { class: 'lab' }, [el('span', { text: label }), out]),
      input,
      ends ? el('span', { class: 'ends' }, [el('span', { text: ends[0] }), el('span', { text: ends[1] })]) : null,
    ])
  }

  function tweaksSection(t, tw) {
    const box = el('div', { class: 'box' }, [el('p', { class: 'hint', text: w('tweaksFor', { name: themeName(t) }) })])
    const cur = { ...tw }
    const commit = (patch, now) => { Object.assign(cur, patch); sendTweak(t.id, cur, now) }
    const accentPresets = ['#C96442', '#2E7D6F', '#3A6EA5', '#7C5BB5', '#B56B8A', '#A8792A']
    const accentHex = el('input', {
      type: 'text', class: 'accent-hex', 'data-control': 'tweak-accent-hex', maxlength: '7',
      value: cur.accent || '', placeholder: '#RRGGBB', 'aria-label': w('accent'),
      onchange: () => {
        const v = accentHex.value.trim()
        if (!v) { delete cur.accent; sendTweak(t.id, cur, true); return }
        if (/^#[0-9a-f]{6}$/i.test(v)) commit({ accent: v.toUpperCase() }, true)
        else accentHex.value = cur.accent || ''
      },
    })
    box.append(el('div', { class: 'field' }, [
      el('span', { class: 'lab' }, [el('span', { text: w('accent') }), el('span', { text: cur.accent || w('accentDefault') })]),
      el('div', { class: 'accent-row' }, [
        ...accentPresets.map(hex => el('button', {
          type: 'button', class: 'accent-dot', style: `background:${hex}`, 'data-control': `tweak-accent-${hex.slice(1)}`,
          'aria-label': `${w('accent')} ${hex}`, 'aria-pressed': String(cur.accent === hex),
          onclick: () => commit({ accent: hex }, true),
        })),
        accentHex,
        cur.accent ? el('button', { class: 'chip', type: 'button', text: w('accentDefault'), onclick: () => { delete cur.accent; sendTweak(t.id, cur, true) } }) : null,
      ]),
    ]))
    if (t.hasPicture) {
      box.append(rangeField(w('surface'), cur.surface, -0.2, 0.2, 0.02, Object.assign((v, done) => commit({ surface: v }, done), { format: v => (v > 0 ? '+' : '') + Math.round(v * 100) }), [w('surfaceLess'), w('surfaceMore')]))
      const g = cur.glass ?? (typeof t.glass === 'number' ? t.glass : 16)
      box.append(rangeField(w('glass'), g, 0, 32, 1, Object.assign((v, done) => commit({ glass: v }, done), { format: v => `${v}px` })))
    }
    if (t.particles) {
      box.append(rangeField(w('effects'), cur.effects, 0, 1, 0.05, Object.assign((v, done) => commit({ effects: v }, done), { format: v => (v <= 0 ? w('effectsOff') : `${Math.round(v * 100)}%`) })))
      const sm = el('input', { type: 'checkbox', 'data-control': 'tweak-smooth', checked: Boolean(cur.smooth), onchange: () => commit({ smooth: sm.checked }, true) })
      box.append(el('label', { class: 'check' }, [sm, el('span', { text: w('smoothMotion') })]))
    }
    if (t.motion) {
      const c = el('input', { type: 'checkbox', checked: cur.motion, onchange: () => commit({ motion: c.checked }, true) })
      box.append(el('label', { class: 'check' }, [c, el('span', { text: w('motion') })]))
    }
    if (t.stickers) {
      const c = el('input', { type: 'checkbox', checked: cur.stickers, onchange: () => commit({ stickers: c.checked }, true) })
      box.append(el('label', { class: 'check' }, [c, el('span', { text: w('showStickers') })]))
    }
    box.append(el('button', { class: 'chip', type: 'button', text: w('reset'), onclick: () => { state.presentationDrafts.delete(t.id); state.presentationErrors.delete(t.id); sendTweak(t.id, {}, true) } }))
    const d = el('details', { class: 'tweaks-card', open: state.open.tweaks, ontoggle: () => { state.open.tweaks = d.open } }, [
      el('summary', { class: 'sum' }, [el('span', { text: w('tweaks') }), el('span', { class: 'sub', text: themeName(t) })]),
      box,
    ])
    return d
  }

  function profilesSection(t, tw) {
    const chosen = tw?.profile || t.profile || null
    const group = PROFILE_GROUPS.find(g => g.profiles.some(p => p.id === chosen)) || PROFILE_GROUPS.find(g => g.id === 'modern')
    if (!group) return el('span', {})
    const english = lang() === 'en'
    const changeProfile = profile => {
      state.presentationDrafts.delete(t.id)
      state.presentationErrors.delete(t.id)
      sendTweak(t.id, { ...tw, profile }, true)
    }
    const box = el('section', { class: 'profiles', 'aria-label': w('profileTitle') }, [
      el('h3', { text: w('profileTitle') }), el('p', { class: 'hint', text: w('profileNote') }),
      el('div', { class: 'profile-groups', role: 'group', 'aria-label': w('profileTitle') }, PROFILE_GROUPS.map(g => el('button', { type: 'button', 'data-profile-group': g.id, 'aria-pressed': String(g.id === group.id), text: english ? g.en : g.name, onclick: () => changeProfile(g.profiles[0].id) }))),
      el('div', { class: 'profile-options', role: 'group', 'aria-label': english ? group.en : group.name }, group.profiles.map(p =>
        el('button', { class: 'profile-option', type: 'button', 'data-profile': p.id, 'aria-pressed': String(chosen === p.id), onclick: () => changeProfile(p.id) }, [
          el('span', { class: 'profile-sample', 'aria-hidden': 'true' }), el('span', {}, [el('b', { text: english ? p.en : p.name }), el('small', { text: english ? p.enNote : p.note })]),
        ]))),
      el('button', { class: 'chip', type: 'button', text: w('profileOriginal'), onclick: () => changeProfile(null) }),
    ])
    return box
  }

  function appearanceSection(t, lib) {
    if (!lib.presentation) return el('p', { class: 'empty', text: w('appearanceEmpty') })
    let draft = state.presentationDrafts.get(t.id)
    if (!draft || !draft.dirty) {
      draft = { value: { ...lib.presentation }, dirty: false }
      state.presentationDrafts.set(t.id, draft)
    }
    const change = (key, value) => {
      if ((key === 'ornamentFinish' || key === 'ornamentColor') && !value) {
        delete draft.value[key]
      } else {
        draft.value[key] = value
      }
      if (key === 'frame') {
        if (value === 'custom' && lib.themePresentation?.frameImage) {
          draft.value.frameImage = lib.themePresentation.frameImage
          draft.value.frameSlice = lib.themePresentation.frameSlice || [24, 24, 24, 24]
        } else {
          delete draft.value.frameImage
          delete draft.value.frameSlice
        }
      }
      draft.dirty = true
      state.presentationErrors.delete(t.id)
    }
    const select = (key, title, options) => {
      const cur = draft.value[key] ?? ''
      const input = el('select', { 'data-control': key, onchange: () => change(key, input.value) }, options.map(([value, label]) => el('option', { value, selected: cur === value, text: label.startsWith('#') ? label : w(label) })))
      return el('label', { class: 'field' }, [el('span', { class: 'lab', text: w(title) }), input])
    }
    const range = (key, title, min, max, step, unit = '') => rangeField(w(title), draft.value[key], min, max, step,
      Object.assign(v => change(key, v), { format: v => key === 'ornamentStrength' ? `${Math.round(v * 100)}%` : `${Number(v.toFixed(2))}${unit}` }))
    const section = (title, children) => el('fieldset', {}, [el('legend', { text: w(title) }), ...children])
    const grid = children => el('div', { class: 'appearance-grid' }, children)
    const cap = s => s[0].toUpperCase() + s.slice(1)
    const options = (prefix, values) => values.map(v => [v, prefix + cap(v)])
    const submit = () => {
      if (state.presentationPending) return
      if (draft.value.css.length > 8192) { state.presentationErrors.set(t.id, 'cssTooLong'); drawPanel(); return }
      state.presentationErrors.delete(t.id)
      state.presentationPending = { id: t.id, snapshot: JSON.stringify(draft.value) }
      send({ t: 'presentation', id: t.id, presentation: { ...draft.value } })
      drawPanel()
    }
    const css = el('textarea', {
      class: 'css-editor', 'data-control': 'component-css', 'aria-label': w('advancedCss'), spellcheck: 'false',
      placeholder: w('cssExample'), oninput: () => change('css', css.value),
    })
    css.value = draft.value.css
    const error = state.presentationErrors.get(t.id)
    const advanced = el('details', { class: 'css-details', open: state.open.css || Boolean(error), ontoggle: e => { state.open.css = e.currentTarget.open } }, [
      el('summary', { text: w('advancedCss') }), el('p', { class: 'hint', text: w('cssHelp') }), css,
      el('button', { class: 'chip', type: 'button', text: w('cssReset'), onclick: () => { change('css', lib.themePresentation?.css || ''); drawPanel() } }),
    ])
    const frameChoices = ['none', 'filigree', 'baroque', 'lace', 'botanical', 'nouveau', 'wave', 'celestial', 'deco', 'circuit', 'print', 'fret', 'cloud', 'icecrack', 'vine', 'pixel', 'origami',
      ...(lib.themePresentation?.frame === 'custom' && lib.themePresentation.frameImage ? ['custom'] : [])]
    const finishChoices = [['', 'finishAuto'], ['metallic', 'finishMetallic'], ['glow', 'finishGlow'], ['flat', 'finishFlat']]
    const colorPresets = [['', 'colorAccent'], ['#D8B46C', 'colorGold'], ['#DCE6F5', 'colorSilver'], ['#5BE3EA', 'colorCyan'], ['#F2A8C2', 'colorBlush']]
    const curOrnColor = draft.value.ornamentColor || ''
    const colorChoices = curOrnColor && !colorPresets.some(([v]) => v.toLowerCase() === curOrnColor.toLowerCase())
      ? [...colorPresets, [curOrnColor, curOrnColor.toUpperCase()]]
      : colorPresets
    return el('section', { class: 'appearance', 'aria-label': w('tabAppearance') }, [
      el('p', { class: 'hint', text: w('appearanceNote') }),
      section('ornamentTitle', [
        grid([select('frame', 'frame', options('frame', frameChoices)), select('material', 'material', options('material', ['plain', 'parchment', 'linen', 'brushed', 'glass']))]),
        grid([select('ornamentFinish', 'ornamentFinish', finishChoices), select('ornamentColor', 'ornamentColor', colorChoices)]),
        range('ornamentStrength', 'ornamentStrength', 0, 1, 0.05),
      ]),
      section('readingTitle', [
        grid([select('font', 'font', options('font', ['system', 'serif', 'humanist', 'mono'])), select('density', 'density', options('density', ['comfortable', 'compact']))]),
        range('textSize', 'textSize', 13, 20, 1, 'px'), range('codeSize', 'codeSize', 11, 18, 1, 'px'), range('lineHeight', 'lineHeight', 1.4, 2, 0.05),
      ]),
      section('backgroundTitle', [grid([
        select('workMode', 'workMode', options('mode', ['ambient', 'full', 'off'])), select('focus', 'focus', options('focus', ['theme', 'left', 'right', 'auto'])),
      ])]),
      advanced,
      error ? el('div', { class: 'appearance-error', role: 'alert', text: w(error) }) : null,
      el('div', { class: 'appearance-actions' }, [
        el('button', { class: 'act primary', type: 'button', 'data-control': 'save-presentation', text: w(state.presentationPending?.id === t.id ? 'appearanceSaving' : 'appearanceSave'), disabled: Boolean(state.presentationPending), onclick: submit }),
        el('button', { class: 'act', type: 'button', text: w('appearanceRestore'), disabled: Boolean(state.presentationPending), onclick: () => {
          state.presentationDrafts.delete(t.id); state.presentationErrors.delete(t.id); state.presentationPending = { id: t.id, snapshot: null }
          send({ t: 'presentation', id: t.id, presentation: null }); drawPanel()
        } }),
        t.source === 'official' ? el('button', { class: 'act', type: 'button', 'data-control': 'edit-in-studio', text: w('editInStudio'), onclick: () => send({ t: 'open', what: 'studio', id: t.id }) }) : null,
      ]),
    ])
  }

  function scheduleSection(lib) {
    const sch = { ...(lib.schedule || { on: false, day: null, night: null, dayAt: '07:00', nightAt: '19:00' }) }
    const save = () => send({ t: 'schedule', schedule: sch })
    const options = sel => [el('option', { value: '', text: w('original'), selected: !sel }), ...(lib.themes || []).map(t => el('option', { value: t.id, text: themeName(t), selected: t.id === sel }))]
    const on = el('input', { type: 'checkbox', checked: sch.on, onchange: () => { sch.on = on.checked; save() } })
    const pair = (key, atKey, label) => {
      const s = el('select', { 'aria-label': label, onchange: () => { sch[key] = s.value || null; save() } }, options(sch[key]))
      const time = el('input', { type: 'time', value: sch[atKey], 'aria-label': `${label} ${w('from')}`, onchange: () => { if (/^\d\d:\d\d$/.test(time.value)) { sch[atKey] = time.value; save() } } })
      return el('div', { class: 'pair' }, [el('span', { text: label }), s, el('span', { text: w('from') }), time])
    }
    const d = el('details', { open: state.open.schedule, ontoggle: () => { state.open.schedule = d.open } }, [
      el('summary', { class: 'sum' }, [el('span', { text: w('schedule') }), sch.on ? el('span', { class: 'sub', text: '●' }) : null]),
      el('div', { class: 'box' }, [el('label', { class: 'check' }, [on, el('span', { text: w('scheduleOn') })]), pair('day', 'dayAt', w('day')), pair('night', 'nightAt', w('night'))]),
    ])
    return d
  }

  function updatesSection(u) {
    const busy = u.status === 'checking' || u.status === 'downloading'
    let message = w('updateIdle')
    if (u.status === 'checking') message = w('updateChecking')
    else if (u.status === 'available') message = w('updateAvailable', { version: u.latest })
    else if (u.status === 'latest') message = w('updateLatest')
    else if (u.status === 'no-release') message = w('updateNone')
    else if (u.status === 'downloading') message = w('updateDownloading', { progress: u.progress || 0 })
    else if (u.status === 'ready') message = w('updateReady', { version: u.pending || u.latest })
    else if (u.status === 'error') message = w(u.code === 'private-or-unavailable' ? 'updatePrivate' : /missing-.*(package|digest)/.test(u.code || '') ? 'updateNoAsset' : 'updateError')
    const check = el('button', { class: 'chip', type: 'button', text: w('updateCheck'), disabled: busy || Boolean(u.pending), onclick: () => send({ t: 'update-check' }) })
    const box = el('div', { class: 'box' }, [
      el('div', { class: 'hint', text: w('managerVersion', { version: u.version }) }),
      el('div', { class: 'hint', role: 'status', 'aria-live': 'polite', text: message }), check,
    ])
    if (u.notes) box.append(el('div', { class: 'update-notes', text: u.notes }))
    if (!u.installable) box.append(el('div', { class: 'hint', text: w('updateSetup') }))
    if (u.local) box.append(el('p', { class: 'hint', text: w('updateLocalNote') }))
    if (u.status === 'available') box.append(el('button', { class: 'act primary', type: 'button', text: w(u.local ? 'updateLocalInstall' : 'updateInstall'), disabled: !u.installable, onclick: () => send({ t: 'update-download' }) }))
    for (const [key, label] of [['autoCheck', 'updateAutoCheck'], ['autoInstall', 'updateAutoInstall']]) {
      const input = el('input', { type: 'checkbox', checked: u[key], disabled: busy, onchange: () => send({ t: 'update-config', [key]: input.checked }) })
      box.append(el('label', { class: 'check' }, [input, el('span', { text: w(label) })]))
    }
    const file = el('input', { type: 'file', accept: '.zip,application/zip', hidden: true, onchange: () => { readUpdateFile(file.files?.[0]); file.value = '' } })
    box.append(el('button', { class: 'chip', type: 'button', text: w('updateLocal'), disabled: busy || Boolean(u.pending), onclick: () => file.click() }), file)
    if (u.lastResult === 'failed' || u.lastResult === 'rolled-back') box.append(el('div', { class: 'hint', text: w('updateFailedStart') }))
    if (u.launcherOutdated) box.append(el('div', { class: 'note', 'data-control': 'launcher-outdated-notice', text: w('updateLauncherOutdated') }))
    return el('details', { class: 'updates', open: state.open.updates, ontoggle: e => { state.open.updates = e.currentTarget.open } }, [
      el('summary', { class: 'sum' }, [el('span', { text: w('updateTitle') }), u.status === 'available' || u.pending || u.launcherOutdated ? el('span', { class: 'sub', text: '●' }) : null]), box,
    ])
  }

  function aboutLinksSection() {
    const linkBtn = (ctrl, icon, label, desc, tip, msg) => el('button', {
      class: 'about-link', type: 'button', 'data-control': ctrl, title: tip, 'aria-label': tip,
      onclick: () => send(msg),
    }, [
      el('span', { class: 'about-ic', html: icon, 'aria-hidden': 'true' }),
      el('span', { class: 'about-copy' }, [el('b', { text: label }), el('small', { text: desc })]),
      el('span', { class: 'ext', text: '↗', 'aria-hidden': 'true' }),
    ])
    return el('section', { class: 'about-card', 'aria-label': w('aboutTitle') }, [
      el('div', { class: 'about-head' }, [
        el('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
        el('b', { text: w('aboutTitle') }),
      ]),
      el('p', { class: 'hint', text: w('aboutNote') }),
      el('div', { class: 'about-grid' }, [
        linkBtn('about-site', GLOBE, w('siteLink'), w('siteDesc'), w('siteLabel'), { t: 'open', what: 'site' }),
        linkBtn('about-studio', SPARKLE, w('studioLink'), w('studioDesc'), w('studioLabel'), { t: 'open', what: 'studio', id: null }),
        linkBtn('about-github', GITHUB, w('githubLink'), w('githubDesc'), w('githubLabel'), { t: 'open', what: 'github' }),
        linkBtn('about-help', BOOK, w('helpLink'), w('helpDesc'), w('helpLabel'), { t: 'open', what: 'help' }),
      ]),
    ])
  }

  function backupSection() {
    const file = el('input', {
      type: 'file', accept: '.json,application/json', hidden: true,
      onchange: () => {
        const f = file.files?.[0]; file.value = ''
        if (!f) return
        if (f.size > 256 * 1024) { toast(w('backupInvalid'), true); return }
        const r = new FileReader()
        r.onload = () => send({ t: 'settings-import', json: String(r.result || '') })
        r.onerror = () => toast(w('backupInvalid'), true)
        r.readAsText(f)
      },
    })
    return el('details', { open: state.open.backup, ontoggle: e => { state.open.backup = e.currentTarget.open } }, [
      el('summary', { class: 'sum' }, [el('span', { text: w('backupTitle') })]),
      el('div', { class: 'box' }, [
        el('p', { class: 'hint', text: w('backupNote') }),
        el('div', { class: 'appearance-actions' }, [
          el('button', { class: 'chip', type: 'button', 'data-control': 'backup-export', text: w('backupExport'), onclick: () => send({ t: 'settings-export' }) }),
          el('button', { class: 'chip', type: 'button', 'data-control': 'backup-import', text: w('backupImport'), onclick: () => file.click() }),
          file,
        ]),
      ]),
    ])
  }

  function readUpdateFile(file) {
    if (!file) return
    if (!/\.zip$/i.test(file.name) || file.size > 32 * 1024 * 1024) { toast(w('updateError'), true); return }
    const reader = new FileReader()
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result); let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
      send({ t: 'update-import', data: btoa(bin) })
    }
    reader.onerror = () => toast(w('updateError'), true)
    reader.readAsArrayBuffer(file)
  }

  // While a slider is held, the panel is not rebuilt under the pointer; it catches up when let go.
  let holding = false
  let behind = false
  function drawPanel() {
    if (!ui || !state.panelOpen) return
    // The IME owns this node until composition ends. Keep incoming state, then redraw once.
    if (state.searchComposing) { state.searchDrawPending = true; return }
    if (holding) { behind = true; return }
    const lib = state.library
    const oldBody = ui.panel?.querySelector('.panel-body')
    state.scrolls ||= {}
    const reset = Boolean(state.scrollReset)
    state.scrollReset = false
    if (ui.panel && !reset) state.scrolls[ui.panel.dataset.tab] = oldBody?.scrollTop ?? 0
    if (reset) state.scrolls[state.tab] = 0
    const keep = state.scrolls[state.tab] ?? 0
    const focusedKey = ui.root.activeElement?.dataset.focusKey
    const selection = ui.root.activeElement && 'selectionStart' in ui.root.activeElement ? [ui.root.activeElement.selectionStart, ui.root.activeElement.selectionEnd] : null
    const panel = el('div', { class: 'panel', 'data-tab': state.tab, role: 'dialog', 'aria-label': w('title') })
    const managerVerRaw = state.update?.version || lib?.managerVersion || null
    const managerVer = managerVerRaw ? `v${managerVerRaw}` : null
    const setTab = tab => { endHover(); if (ui) ui.confirm = null; state.tab = tab; drawPanel() }
    const tabs = ['themes', 'appearance', 'settings']
    const tabBar = el('div', { class: 'tabs', role: 'tablist', 'aria-label': w('title') }, tabs.map((tab, i) => el('button', {
      class: 'tab', type: 'button', role: 'tab', id: `skin-tab-${tab}`, 'data-control': `tab-${tab}`,
      'aria-controls': 'skin-panel-content', 'aria-selected': String(tab === state.tab), tabindex: tab === state.tab ? '0' : '-1', text: w('tab' + tab[0].toUpperCase() + tab.slice(1)),
      onclick: () => setTab(tab), onkeydown: e => {
        const at = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
        if (at === null) return
        e.preventDefault(); setTab(tabs[at]); ui.panel.querySelector(`[data-control="tab-${tabs[at]}"]`)?.focus()
      },
    })))
    const navPill = (ctrl, icon, text, tip, msg) => el('button', {
      class: 'nav-pill', type: 'button', 'data-control': ctrl, title: tip, 'aria-label': tip,
      onclick: () => send(msg),
    }, [el('span', { html: icon, 'aria-hidden': 'true' }), el('span', { class: 'nav-lbl', text })])
    const head = el('div', { class: 'head' }, [
      el('div', { class: 'brand' }, [
        el('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
        el('div', { class: 'brand-text' }, [
          el('span', { class: 't', text: 'cc-haha-skin' }),
          managerVer ? el('span', { class: 'brand-ver', text: managerVer }) : null,
        ]),
      ]),
      tabBar,
      el('div', { class: 'head-tools' }, [
        navPill('open-site', GLOBE, w('siteShort'), w('siteLabel'), { t: 'open', what: 'site' }),
        navPill('open-studio', SPARKLE, w('studioShort'), w('studioLabel'), { t: 'open', what: 'studio', id: null }),
        navPill('open-github', GITHUB, 'GitHub', w('githubLabel'), { t: 'open', what: 'github' }),
        el('span', { class: 'head-sep', 'aria-hidden': 'true' }),
        el('button', { class: 'x', type: 'button', title: w('random'), 'aria-label': w('random'), html: DICE, onclick: () => send({ t: 'random' }) }),
        el('button', { class: 'x', type: 'button', 'aria-label': w('close'), html: CROSS, onclick: () => togglePanel(false) }),
      ]),
    ])
    panel.append(head)
    const body = el('div', { class: 'panel-body', id: 'skin-panel-content', role: 'tabpanel', tabindex: '0', 'aria-labelledby': `skin-tab-${state.tab}` })
    panel.append(body)
    if (thumbObserver) { thumbObserver.disconnect(); thumbObserver = null }
    if (typeof IntersectionObserver === 'function') {
      thumbObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const img = entry.target
          thumbObserver?.unobserve(img)
          loadThumbImg(img, img.dataset.sha)
        }
      }, { root: body, rootMargin: '220px 0px' })
    }
    if (state.installPrompt) body.append(installPromptCard(state.installPrompt))
    if (state.tab === 'themes' && ui.confirm) body.append(ui.confirm)
    if (lib && !lib.verified && lib.version) body.append(el('div', { class: 'note', text: w('unverified', { version: lib.version }) }))
    const current = lib ? lib.current : state.id
    const chosen = (lib?.themes || []).find(t => t.id === current)
    const currentThumb = chosen ? thumbFor(chosen, 'current-thumb', { eager: true }) : originalThumb('current-thumb')
    const currentCard = el('div', { class: `current${chosen ? '' : ' is-original'}` }, [
      currentThumb,
      el('div', { class: 'current-copy' }, [
        el('span', { class: 'current-kicker', text: w('activeLabel') }),
        el('p', { class: 'hint', text: chosen ? themeName(chosen) : w('original') }),
      ]),
      current
        ? el('button', { class: 'chip', type: 'button', 'data-control': 'restore-original', text: w('restoreOriginal'), onclick: () => choose(null) })
        : el('button', { class: 'chip', type: 'button', 'data-control': 'explore-online', text: w('exploreMore'), onclick: () => send({ t: 'open', what: 'site' }) }),
    ])
    if (state.tab === 'themes') {
      const commitSearch = () => {
        if (state.search === search.value && !state.searchDrawPending) return
        state.searchDrawPending = false
        endHover(); state.search = search.value; drawPanel()
      }
      const search = el('input', {
        type: 'search', value: state.search, placeholder: w('searchThemes'), 'aria-label': w('searchThemes'), 'data-control': 'theme-search',
        oncompositionstart: () => { state.searchComposing = true },
        oncompositionend: () => { state.searchComposing = false; commitSearch() },
        oninput: event => { if (!state.searchComposing && !event.isComposing) commitSearch() },
      })
      const allThemes = lib?.themes || []
      const SCENERY_IDS = new Set(['official-rainydesk', 'official-meadow', 'official-alpinelodge', 'official-kyotorain', 'official-bamboo', 'official-dawn', 'official-harbor', 'official-ink', 'official-moss', 'official-aurora', 'official-stardust', 'official-sunset'])
      const GUOFENG_IDS = new Set(['official-vermilion', 'official-bamboo', 'official-celadon', 'official-ink', 'official-kyotorain'])
      const SCIFI_IDS = new Set(['official-orbit', 'official-forge', 'official-obsidian', 'official-neonstreet', 'official-tactical'])
      const ACG_IDS = new Set(['official-vermilion', 'official-skyport', 'official-claudette', 'official-whitedragon', 'official-whale', 'official-hakimi', 'official-deskcats', 'official-astral', 'official-sakura', 'official-tactical', 'official-celadon', 'official-neonstreet', 'official-rooftop', 'official-flowerfield'])
      const hasTag = (t, re) => t.source === 'imported' && Array.isArray(t.tags) && t.tags.some(tag => re.test(tag))
      const GENRE_DEFS = [
        { id: 'all', key: 'genreAll', match: () => true },
        { id: 'scenery', key: 'genreScenery', match: t => SCENERY_IDS.has(t.id) || hasTag(t, /^(风景|居家|自然|书桌|山景|海景|雪景|scenery|cozy|nature|mountains|seascape|snow)$/i) },
        { id: 'palette', key: 'genrePalette', match: t => !t.hasPicture },
        { id: 'acg', key: 'genreAcg', match: t => ACG_IDS.has(t.id) || hasTag(t, /^(acg|anime|二次元|ai 拟人|ai mascot)$/i) },
        { id: 'guofeng', key: 'genreGuofeng', match: t => GUOFENG_IDS.has(t.id) || hasTag(t, /^(国风|水墨|guofeng|ink wash)$/i) },
        { id: 'scifi', key: 'genreScifi', match: t => SCIFI_IDS.has(t.id) || hasTag(t, /^(科幻|赛博|终端|太空|工业|sci-fi|cyberpunk|terminal|space|industrial)$/i) },
        { id: 'imported', key: 'genreImported', match: t => t.source === 'imported', onlyWhenNonEmpty: true },
      ]
      const visibleGenres = GENRE_DEFS.map(g => ({ ...g, count: allThemes.filter(g.match).length })).filter(g => !g.onlyWhenNonEmpty || g.count > 0)
      if (!visibleGenres.some(g => g.id === state.genre)) state.genre = 'all'
      const allCount = allThemes.length
      const favCount = (lib?.favorites || []).length
      const recCount = (lib?.recent || []).length
      const counts = { all: allCount, favorites: favCount, recent: recCount }
      body.append(el('div', { class: 'toolbar-strip' }, [
        currentCard,
        el('div', { class: 'search-tools' }, [
          el('div', { class: 'search-box' }, [el('span', { html: SEARCH_IC, 'aria-hidden': 'true' }), search]),
          el('div', { class: 'filters', role: 'group', 'aria-label': w('tabThemes') }, ['all', 'favorites', 'recent'].map(filter => el('button', {
            class: 'chip', type: 'button', 'aria-pressed': String(filter === state.filter), 'data-control': `filter-${filter}`,
            onclick: () => { endHover(); state.filter = filter; state.genre = 'all'; state.scrolls.themes = 0; drawPanel() },
          }, [el('span', { text: w(filter === 'all' ? 'allThemes' : filter) }), counts[filter] ? el('b', { text: String(counts[filter]) }) : null]))),
        ]),
      ]))
      if (allThemes.length) {
        body.append(el('div', { class: 'genre-bar', role: 'group', 'aria-label': w('genreLabel') }, visibleGenres.map(g => el('button', {
          class: 'chip', type: 'button', 'aria-pressed': String(state.filter === 'all' && state.genre === g.id), 'data-control': `genre-${g.id}`,
          onclick: () => { endHover(); state.filter = 'all'; state.genre = g.id; state.scrolls.themes = 0; drawPanel() },
        }, [el('span', { text: w(g.key) }), el('b', { text: String(g.count) })]))))
      }
      const mcpTip = el('details', { class: 'mcp-tip', 'data-control': 'mcp-tip', open: state.open.mcp, ontoggle: e => { state.open.mcp = e.currentTarget.open } }, [
        el('summary', {}, [el('span', { text: w('mcpTipTitle') })]),
        el('div', { class: 'box' }, [
          el('p', { class: 'hint', text: w('mcpTipBody') }),
          el('div', { class: 'mcp-tip-actions' }, [
            el('button', { class: 'chip primary', type: 'button', 'data-control': 'mcp-tip-help', text: w('mcpTipGuide'), onclick: () => send({ t: 'open', what: 'mcp-help' }) }),
            el('button', { class: 'chip', type: 'button', 'data-control': 'mcp-tip-studio', text: w('mcpTipStudio'), onclick: () => send({ t: 'open', what: 'mcp-studio' }) }),
          ]),
        ]),
      ])
      body.append(mcpTip)
      const list = el('div', { class: 'list', role: 'radiogroup', 'aria-label': w('tabThemes'), onmouseleave: () => endHover() })
      const query = state.search.trim().toLocaleLowerCase()
      if (state.filter === 'all' && state.genre === 'all' && !query) {
        const origCover = originalThumb('thumb')
        if (!current) origCover.append(el('span', { class: 'active-pill', text: `✓ ${w('using')}` }))
        list.append(el('div', { class: 'theme-item' }, [el('button', {
          class: 'row', type: 'button', role: 'radio', 'aria-checked': String(!current), onclick: () => choose(null), onmouseenter: () => endHover(), onfocus: () => endHover(),
        }, [
          origCover,
          el('span', { class: 'row-info' }, [el('div', { class: 'name' }, [el('span', { class: 'name-text', text: w('original') })]), el('div', { class: 'meta', text: w('originalNote') })]),
        ])]))
      }
      let themes = allThemes
      if (state.filter === 'favorites') themes = themes.filter(t => (lib.favorites || []).includes(t.id))
      if (state.filter === 'recent') themes = (lib.recent || []).map(id => themes.find(t => t.id === id)).filter(Boolean)
      const activeGenreDef = state.filter === 'all' ? visibleGenres.find(g => g.id === state.genre) : null
      if (activeGenreDef && activeGenreDef.id !== 'all') themes = themes.filter(activeGenreDef.match)
      if (query) themes = themes.filter(t => {
        const profile = PROFILE_GROUPS.flatMap(g => g.profiles).find(p => p.id === t.profile)
        return [t.name, t.nameEn, t.author, t.license, t.id, t.profile, t.source, profile?.name, profile?.en, ...(t.tags || [])].filter(Boolean).join(' ').toLocaleLowerCase().includes(query)
      })
      themes.forEach((t, idx) => {
        const favorite = (lib.favorites || []).includes(t.id)
        const isCurrent = current === t.id
        const meta = [t.source === 'official' ? w('official') : t.author, licenseText(t.license), t.hasPicture ? null : w('noPicture')].filter(Boolean).join(' · ')
        const actions = el('span', { class: 'row-actions' }, [
          t.source === 'imported' ? el('button', { class: 'del', type: 'button', text: w('remove'), onfocus: () => endHover(), onclick: () => askRemove(t) }) : null,
          el('button', { class: 'favorite', type: 'button', 'data-control': `favorite-${t.id}`, 'aria-pressed': String(favorite), title: w(favorite ? 'favoriteRemove' : 'favoriteAdd', { name: themeName(t) }), 'aria-label': w(favorite ? 'favoriteRemove' : 'favoriteAdd', { name: themeName(t) }), html: favorite ? STAR_ON : STAR_OFF, onfocus: () => endHover(), onclick: () => send({ t: 'favorite', id: t.id, on: !favorite }) }),
        ])
        const badges = [t.hasEffects ? w('fx') : null, t.stickers ? w('stickers') : null, t.pet ? w('pet') : null].filter(Boolean)
        const name = el('div', { class: 'name' }, [el('span', { class: 'name-text', text: themeName(t) })])
        list.append(el('div', { class: 'theme-item' }, [el('button', {
          class: 'row', type: 'button', role: 'radio', 'data-control': `theme-${t.id}`, 'aria-checked': String(isCurrent), title: themeName(t),
          onclick: () => choose(t.id), onmouseenter: () => hoverTheme(t.id), onfocus: () => hoverTheme(t.id),
        }, [
          thumbFor(t, 'thumb', { active: isCurrent, badges, eager: idx < 8 }),
          el('span', { class: 'row-info' }, [name, el('div', { class: 'meta-row' }, [el('span', { class: 'meta', text: meta })])]),
        ]), actions]))
      })
      if (!themes.length) list.append(el('div', { class: 'empty', role: 'status', text: w('noThemes') }))
      body.append(list)
    } else if (state.tab === 'appearance') {
      body.append(el('div', { class: 'toolbar-strip' }, [currentCard]))
      if (chosen && lib.tweaks) {
        body.append(el('div', { class: 'studio-cols' }, [
          el('div', { class: 'studio-col' }, [profilesSection(chosen, lib.tweaks), tweaksSection(chosen, lib.tweaks)]),
          el('div', { class: 'studio-col' }, [appearanceSection(chosen, lib)]),
        ]))
      } else body.append(el('p', { class: 'empty', text: w('appearanceEmpty') }))
    } else {
      body.append(el('div', { class: 'toolbar-strip' }, [currentCard]))
      const leftCol = el('div', { class: 'studio-col' })
      if (lib && (lib.themes || []).length) leftCol.append(scheduleSection(lib))
      if (state.update) leftCol.append(updatesSection(state.update))
      leftCol.append(backupSection())
      if (chosen && chosen.pet) leftCol.append(el('div', { class: 'petrow' }, [
        el('span', { text: chosen.petInstalled ? w('petIn') : w('petHas', { name: chosen.pet }) }),
        chosen.petInstalled ? null : el('button', { class: 'chip primary', type: 'button', text: w('petPut'), onclick: () => send({ t: 'pet', id: chosen.id }) }),
      ]))
      const rightCol = el('div', { class: 'studio-col' }, [aboutLinksSection()])
      body.append(el('div', { class: 'studio-cols' }, [leftCol, rightCol]))
    }
    const file = el('input', { type: 'file', accept: '.zip,application/zip', hidden: true, onchange: () => { importFile(file.files && file.files[0]); file.value = '' } })
    const imp = el('button', { class: 'act primary', type: 'button', disabled: state.busy, onclick: () => file.click() }, [el('span', { html: UPLOAD_IC, 'aria-hidden': 'true' }), el('span', { text: state.busy ? w('importing') : w('import') })])
    const folder = el('button', { class: 'act', type: 'button', onclick: () => send({ t: 'open', what: 'folder' }) }, [el('span', { html: FOLDER_IC, 'aria-hidden': 'true' }), el('span', { text: w('folder') })])
    const footLinks = el('div', { class: 'foot-links' }, [
      el('button', { class: 'link-pill', type: 'button', 'data-control': 'footer-site', title: w('siteLabel'), onclick: () => send({ t: 'open', what: 'site' }) }, [el('span', { html: GLOBE, 'aria-hidden': 'true' }), el('span', { text: 'cc-haha-skin.com ↗' })]),
      el('span', { class: 'link-dot', text: '·', 'aria-hidden': 'true' }),
      el('button', { class: 'link-pill', type: 'button', 'data-control': 'footer-github', title: w('githubLabel'), onclick: () => send({ t: 'open', what: 'github' }) }, [el('span', { html: GITHUB, 'aria-hidden': 'true' }), el('span', { text: 'GitHub ↗' })]),
    ])
    panel.append(el('div', { class: 'footbar' }, [
      el('div', { class: 'foot-actions' }, [imp, folder, file]),
      el('div', { class: 'foot-meta' }, [footLinks, el('span', { class: 'kbd', title: w('shortcut'), text: 'Alt+Shift+T' })]),
    ]))
    // A pack dragged onto the panel is imported.
    panel.addEventListener('dragover', e => { if ([...(e.dataTransfer?.items || [])].some(i => i.kind === 'file')) { e.preventDefault(); e.stopPropagation(); panel.classList.add('drop') } })
    panel.addEventListener('dragleave', () => panel.classList.remove('drop'))
    panel.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); panel.classList.remove('drop'); importFile(e.dataTransfer?.files?.[0]) })
    panel.addEventListener('pointerdown', e => { if (e.target instanceof HTMLInputElement && e.target.type === 'range') holding = true })
    const controls = [...panel.querySelectorAll('button, input, select, textarea, summary, .panel-body')]
    controls.forEach((node, index) => { node.dataset.focusKey = node.dataset.control || (node.dataset.profileGroup ? `group:${node.dataset.profileGroup}` : node.dataset.profile ? `profile:${node.dataset.profile}` : node.classList.contains('panel-body') ? 'body' : `control:${index}:${node.type || node.tagName}`) })
    if (ui.panel) ui.panel.replaceWith(panel)
    else ui.wrap.append(panel)
    ui.panel = panel
    body.scrollTop = keep
    if (focusedKey) {
      const target = controls.find(node => node.dataset.focusKey === focusedKey) || body
      target.focus({ preventScroll: true })
      if (selection && typeof target.setSelectionRange === 'function' && selection[0] !== null) target.setSelectionRange(...selection)
    }
    placePanel()
  }

  function choose(id) {
    clearTimeout(hoverTimer)
    hovered = null
    send({ t: 'use', id })
  }

  function fmtBytes(n) {
    return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
  }

  function installPromptCard(p) {
    const localOfficial = p.isOfficial && p.sourceUrl === 'local://official'
    const remoteOfficial = p.isOfficial && !localOfficial
    const title = localOfficial ? w('installSwitchTitle') : w('installTitle')
    const actLabel = state.installBusy
      ? w('installInstalling')
      : localOfficial
        ? w('installSwitchAction')
        : p.existing
          ? w('installReplaceAction')
          : w('installAction')
    const rows = [
      p.author ? [w('installAuthor'), p.author] : null,
      [w('installVersion'), p.version + (p.license ? ` · ${p.license}` : '')],
      [w('installSize'), fmtBytes(p.bytes)],
      p.readability ? [w('installReadability'), w('installReadabilityVal', { lp: p.readability.light.pass, lt: p.readability.light.total, dp: p.readability.dark.pass, dt: p.readability.dark.total })] : null,
      [w('installSource'), localOfficial ? w('installSourceLocal') : p.sourceUrl],
    ].filter(Boolean)
    const dl = el('dl', {}, rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]))
    return el('section', { class: 'install-card', role: 'alertdialog', 'aria-label': title, 'data-control': 'install-prompt', 'data-request-id': p.requestId }, [
      el('h3', { text: title }),
      el('div', { class: 'install-name', text: p.name }),
      dl,
      p.requiresWarning ? el('div', { class: 'install-warn', text: w('installRequiresWarn', { version: p.requiresManager }) }) : null,
      remoteOfficial ? el('div', { class: 'install-warn', text: w('installOfficialUpdateWarn') }) : null,
      el('div', { class: 'actions' }, [
        el('button', {
          class: 'act', type: 'button', 'data-control': 'install-cancel', text: w('cancel'), disabled: state.installBusy,
          onclick: () => {
            send({ t: 'install-cancel', requestId: p.requestId })
            if (state.installPrompt?.requestId === p.requestId) { state.installPrompt = null; state.installBusy = false }
            drawPanel()
          },
        }),
        el('button', {
          class: 'act primary', type: 'button', 'data-control': 'install-confirm', text: actLabel, disabled: state.installBusy,
          onclick: () => { state.installBusy = true; drawPanel(); send({ t: 'install-confirm', requestId: p.requestId }) },
        }),
      ]),
    ])
  }

  function askRemove(t) {
    ui.confirm = el('div', { class: 'confirm', role: 'alertdialog' }, [
      el('div', { text: w('confirmRemove', { name: themeName(t) }) }),
      el('div', { class: 'actions' }, [
        el('button', { class: 'act', type: 'button', 'data-control': 'confirm-cancel', text: w('cancel'), onclick: () => { ui.confirm = null; drawPanel() } }),
        el('button', { class: 'act danger', type: 'button', 'data-control': 'confirm-remove', text: w('remove'), onclick: () => { ui.confirm = null; send({ t: 'remove', id: t.id }) } }),
      ]),
    ])
    state.scrollReset = true
    drawPanel()
    ui.panel?.querySelector('[data-control="confirm-cancel"]')?.focus()
  }

  function toast(text, error = false) {
    if (!ui) return
    ui.toast?.remove()
    const t = el('div', { class: `toast${error ? ' err' : ''}`, role: error ? 'alert' : 'status', text })
    ui.wrap.append(t)
    ui.toast = t
    setTimeout(() => { if (ui && ui.toast === t) { t.remove(); ui.toast = null } }, error ? 7000 : 3500)
  }

  function importFile(f) {
    if (!f) return
    if (!/\.zip$/i.test(f.name)) { toast(w('notZip'), true); return }
    if (f.size > 32 * 1024 * 1024) { toast(w('tooBig'), true); return }
    state.busy = true
    drawPanel()
    const reader = new FileReader()
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result)
      let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
      send({ t: 'import', data: btoa(bin) })
    }
    reader.onerror = () => { state.busy = false; drawPanel(); toast(w('errors.unreadable'), true) }
    reader.readAsArrayBuffer(f)
  }

  /* ── Messages from the manager ─────────────────────────────────── */

  function receive(msg) {
    if (!msg || typeof msg !== 'object') return
    switch (msg.t) {
      case 'theme': applyTheme(msg); break
      case 'picture': receivePicture(msg); break
      case 'library':
        if (msg.update) state.update = msg.update
        state.library = {
          themes: msg.themes || [], current: msg.current ?? null, version: msg.version || null, verified: Boolean(msg.verified),
          managerVersion: msg.managerVersion || null,
          tweaks: msg.tweaks || null, schedule: msg.schedule || null,
          presentation: msg.presentation || null, themePresentation: msg.themePresentation || null,
          favorites: msg.favorites || [], recent: msg.recent || [],
        }
        drawPanel()
        break
      case 'updates':
        if (msg.update && typeof msg.update === 'object') state.update = msg.update
        drawPanel()
        break
      case 'install-prompt':
        if (msg.prompt && typeof msg.prompt === 'object') {
          state.installPrompt = msg.prompt
          state.installBusy = false
          state.tab = 'themes'
          state.scrollReset = true
          if (!state.panelOpen) togglePanel(true)
          else drawPanel()
        }
        break
      case 'install-clear':
        if (!msg.requestId || state.installPrompt?.requestId === msg.requestId) {
          state.installPrompt = null
          state.installBusy = false
          drawPanel()
        }
        break
      case 'settings-backup':
        if (typeof msg.json === 'string') {
          const blob = new Blob([msg.json], { type: 'application/json' })
          const a = document.createElement('a')
          a.href = URL.createObjectURL(blob)
          a.download = 'cc-haha-skin-settings.json'
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 4000)
          toast(w('backupExported'))
        }
        break
      case 'result':
        if (msg.op === 'protocol-install') {
          if (!msg.requestId || !state.installPrompt || state.installPrompt.requestId === msg.requestId) {
            state.installBusy = false
          }
          if (msg.ok) {
            const key = msg.verified === true
              ? (msg.replaced ? 'installSwitchedVerified' : 'installDoneVerified')
              : (msg.replaced ? 'installSwitched' : 'installDone')
            toast(w(key, { name: msg.name }))
          } else {
            toast(msg.message && lang() === 'zh' ? msg.message : w('errors.' + msg.code), true)
          }
        } else if (msg.op === 'presentation') {
          const pending = state.presentationPending
          const id = pending?.id
          state.presentationPending = null
          if (msg.ok) {
            const draft = state.presentationDrafts.get(id)
            if (draft && JSON.stringify(draft.value) === pending?.snapshot) draft.dirty = false
            state.presentationErrors.delete(id)
            toast(w('appearanceSaved'))
          } else {
            state.presentationErrors.set(id, msg.code === 'theme-unavailable' ? 'themeUnavailable' : 'appearanceInvalid')
            toast(w(msg.code === 'theme-unavailable' ? 'themeUnavailable' : 'appearanceInvalid'), true)
          }
        } else if (msg.op === 'import') {
          state.busy = false
          if (msg.ok) toast(w(msg.replaced ? 'replaced' : 'imported', { name: msg.name }))
          else toast(w('errors.' + msg.code), true)
        } else if (msg.op === 'remove' && msg.ok) toast(w('removed', { name: msg.name }))
        else if (msg.op === 'settings-import') toast(msg.ok ? w('backupImported', { n: msg.count || 0 }) : w('backupInvalid'), !msg.ok)
        else if (msg.op === 'pet') toast(msg.ok ? w('petDone', { name: msg.name }) : w('errors.' + msg.code), !msg.ok)
        drawPanel()
        break
    }
  }

  function verifyRender(expected) {
    if (state.off) {
      return Promise.resolve({
        ok: true,
        skipped: 'pet-window',
        renderedId: null,
        styleMounted: false,
        styleBytes: 0,
        rootMatched: true,
        pictureOk: true,
        reason: null,
      })
    }
    const exp = expected && typeof expected === 'object' ? expected : { id: null }
    const expectedId = typeof exp.id === 'string' && exp.id.length > 0 ? exp.id : null
    const expectCss = exp.expectCss !== false
    const expectedPicSha = typeof exp.pictureSha256 === 'string' && exp.pictureSha256.length > 0 ? exp.pictureSha256 : null
    const rawTimeout = typeof exp.timeoutMs === 'number' && Number.isFinite(exp.timeoutMs) ? exp.timeoutMs : 2500
    const timeoutMs = Math.max(0, Math.min(rawTimeout, 4000))

    const snapshot = () => {
      const h = html()
      const rawStyleEl = typeof document.getElementById === 'function' ? document.getElementById(STYLE_ID) : null
      const styleEl = isStyleElement(ownStyle) && ownStyle.isConnected !== false
        ? ownStyle
        : (isStyleElement(rawStyleEl)
          ? rawStyleEl
          : (typeof document.querySelector === 'function' ? document.querySelector(`style#${STYLE_ID}`) : null))
      const styleText = styleEl && typeof styleEl.textContent === 'string' ? styleEl.textContent : ''
      const styleBytes = typeof TextEncoder === 'function' ? new TextEncoder().encode(styleText).byteLength : styleText.length
      const styleMounted = Boolean(styleEl && styleEl.isConnected !== false && styleText.trim().length > 0)
      const renderedId = state.off ? null : (state.id || null)
      const rootTheme = h?.dataset ? (h.dataset.skinTheme || '') : (h?.getAttribute?.('data-skin-theme') || '')
      const hasSkinAttr = Boolean(h && typeof h.hasAttribute === 'function' && h.hasAttribute('data-skin'))
      const hasSkinLookAttr = Boolean(h && typeof h.hasAttribute === 'function' && h.hasAttribute('data-skin-look'))
      const skinWall = h?.style && typeof h.style.getPropertyValue === 'function'
        ? String(h.style.getPropertyValue('--skin-wall') || '').trim()
        : ''
      return { h, rawStyleEl, styleEl, styleText, styleBytes, styleMounted, renderedId, rootTheme, hasSkinAttr, hasSkinLookAttr, skinWall }
    }

    const snap = snapshot()

    if (expectedId === null) {
      const ownHasText = Boolean(isStyleElement(ownStyle) && ownStyle.isConnected !== false && String(ownStyle.textContent || '').trim().length > 0)
      const byIdHasText = Boolean(snap.rawStyleEl && isStyleElement(snap.rawStyleEl) && snap.rawStyleEl.isConnected !== false && String(snap.rawStyleEl.textContent || '').trim().length > 0)
      const styleCleared = !ownHasText && !byIdHasText && !snap.styleText.trim()
      const rootMatched = Boolean(snap.h && !snap.rootTheme && !snap.hasSkinAttr && !snap.hasSkinLookAttr && !snap.skinWall)
      if (snap.renderedId !== null) {
        return Promise.resolve({ ok: false, renderedId: snap.renderedId, styleMounted: snap.styleMounted, styleBytes: snap.styleBytes, rootMatched, pictureOk: true, reason: 'theme-id-mismatch' })
      }
      if (!rootMatched) {
        return Promise.resolve({ ok: false, renderedId: snap.renderedId, styleMounted: snap.styleMounted, styleBytes: snap.styleBytes, rootMatched: false, pictureOk: true, reason: 'root-attr-not-cleared' })
      }
      if (!styleCleared) {
        return Promise.resolve({ ok: false, renderedId: snap.renderedId, styleMounted: snap.styleMounted, styleBytes: snap.styleBytes, rootMatched: true, pictureOk: true, reason: 'style-not-cleared' })
      }
      return Promise.resolve({ ok: true, renderedId: null, styleMounted: false, styleBytes: snap.styleBytes, rootMatched: true, pictureOk: true, reason: null })
    }

    const rootMatched = Boolean(snap.h && snap.rootTheme === expectedId && snap.hasSkinAttr)
    if (snap.renderedId !== expectedId) {
      return Promise.resolve({ ok: false, renderedId: snap.renderedId, styleMounted: snap.styleMounted, styleBytes: snap.styleBytes, rootMatched, pictureOk: !expectedPicSha, reason: 'theme-id-mismatch' })
    }
    if (!rootMatched) {
      return Promise.resolve({ ok: false, renderedId: snap.renderedId, styleMounted: snap.styleMounted, styleBytes: snap.styleBytes, rootMatched: false, pictureOk: !expectedPicSha, reason: 'root-attr-mismatch' })
    }
    if (expectCss && !snap.styleMounted) {
      return Promise.resolve({ ok: false, renderedId: snap.renderedId, styleMounted: false, styleBytes: snap.styleBytes, rootMatched: true, pictureOk: !expectedPicSha, reason: 'style-missing' })
    }
    if (!expectedPicSha) {
      return Promise.resolve({ ok: true, renderedId: snap.renderedId, styleMounted: snap.styleMounted, styleBytes: snap.styleBytes, rootMatched: true, pictureOk: true, reason: null })
    }

    const checkPictureState = () => {
      if (state.off) return 'pet-window'
      if (state.id !== expectedId) return 'mismatch'
      if (state.picture?.sha256 !== expectedPicSha) return 'failed'
      const st = state.pictureStatus
      if (st && st.sha256 === expectedPicSha) {
        if (st.status === 'failed') return 'failed'
        if (st.status === 'loaded') {
          if (!state.pictures.has(expectedPicSha)) return 'failed'
          if (typeof Image === 'function' && !(st.width > 0)) return 'failed'
          return 'loaded'
        }
      }
      if (typeof Image !== 'function' && state.pictures.has(expectedPicSha) && (!st || st.sha256 !== expectedPicSha || st.status !== 'failed')) {
        return 'loaded'
      }
      return 'pending'
    }

    const finishWith = picState => {
      if (state.off || picState === 'pet-window') {
        return {
          ok: true,
          skipped: 'pet-window',
          renderedId: null,
          styleMounted: false,
          styleBytes: 0,
          rootMatched: true,
          pictureOk: true,
          reason: null,
        }
      }
      const s = snapshot()
      const rm = Boolean(s.h && s.rootTheme === expectedId && s.hasSkinAttr)
      if (s.renderedId !== expectedId) {
        return { ok: false, renderedId: s.renderedId, styleMounted: s.styleMounted, styleBytes: s.styleBytes, rootMatched: rm, pictureOk: false, reason: 'theme-id-mismatch' }
      }
      if (!rm) {
        return { ok: false, renderedId: s.renderedId, styleMounted: s.styleMounted, styleBytes: s.styleBytes, rootMatched: false, pictureOk: false, reason: 'root-attr-mismatch' }
      }
      if (expectCss && !s.styleMounted) {
        return { ok: false, renderedId: s.renderedId, styleMounted: false, styleBytes: s.styleBytes, rootMatched: true, pictureOk: false, reason: 'style-missing' }
      }
      if (picState !== 'loaded' || !s.hasSkinLookAttr || !s.skinWall) {
        return { ok: false, renderedId: s.renderedId, styleMounted: s.styleMounted, styleBytes: s.styleBytes, rootMatched: true, pictureOk: false, reason: 'picture-load-failed' }
      }
      return { ok: true, renderedId: s.renderedId, styleMounted: s.styleMounted, styleBytes: s.styleBytes, rootMatched: true, pictureOk: true, reason: null }
    }

    const immediate = checkPictureState()
    if (immediate !== 'pending') return Promise.resolve(finishWith(immediate))

    return new Promise(resolve => {
      let settled = false
      let timer = null
      const done = picState => {
        if (settled) return
        settled = true
        pictureStatusWaiters.delete(onUpdate)
        if (timer !== null) clearTimeout(timer)
        resolve(finishWith(picState))
      }
      const onUpdate = () => {
        const cur = checkPictureState()
        if (cur !== 'pending') done(cur)
      }
      pictureStatusWaiters.add(onUpdate)
      if (typeof setTimeout === 'function') {
        timer = setTimeout(() => done(checkPictureState()), timeoutMs)
      } else {
        done(checkPictureState())
      }
    })
  }

  globalThis.__ccHahaSkin = { receive, verifyRender }

  /* ── Start ─────────────────────────────────────────────────────── */

  if (INITIAL && INITIAL.id) {
    state.id = INITIAL.id; state.css = INITIAL.css || ''; state.picture = INITIAL.picture || null; state.frameImage = INITIAL.frameImage || null; state.hero = INITIAL.hero || null
    state.presentation = INITIAL.presentation || null
    state.effects = INITIAL.effects || null; state.stickers = INITIAL.stickers || []; state.pet = INITIAL.pet || null; state.parts = INITIAL.parts || null
  }

  function isAuxiliaryWindow() {
    const kind = html()?.dataset?.windowKind
    if (kind === 'pet' || kind === 'usage-widget') return true
    const href = typeof location !== 'undefined' && typeof location.href === 'string' ? location.href : ''
    if (/^data:/i.test(href)) return true
    const route = href.match(/[?#].*$/)?.[0] || ''
    return /[?#&](?:petWindow|usageWidgetWindow|themeDiyWindow)=1(?:[&#]|$)/i.test(route)
      || /(?:[?#&]pet|#\/pet)(?:=1)?(?:[&#/?]|$)/i.test(route)
  }

  let htmlObserver = null
  let headObserver = null
  let observedHead = null
  let bodyObserver = null
  const cleanupListeners = []

  // At document-start <html> may exist before <head>. Watch its immediate children
  // for head insertion/replacement; only the head needs subtree observation.
  function observeBuiltinStyle() {
    if (headObserver && observedHead === document.head) return
    headObserver?.disconnect()
    observedHead = document.head
    headObserver = new MutationObserver(records => {
      if (observedHead !== document.head) {
        observeBuiltinStyle()
        if (state.id && !state.off) render()
        return
      }
      if (!state.id || state.off) return
      const sheet = document.getElementById(BUILTIN_CUSTOM_THEME_STYLE_ID)
      if (!sheet || !records.some(r => r.target === sheet || r.target.parentElement === sheet
        || Array.from(r.addedNodes || []).some(n => n === sheet || n.contains?.(sheet)))) return
      // Attribute mutations from our own suppression already have the desired state.
      if (sheet.media === 'not all' && sheet.disabled && records.every(r => r.type === 'attributes')) return
      const palette = html().dataset.theme
      if (DARK_PALETTES.includes(palette) || LIGHT_PALETTES.includes(palette)) syncBuiltinCustomThemeStyle(true)
      else render()
    })
    headObserver.observe(html(), { childList: true })
    if (observedHead) headObserver.observe(observedHead, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['media', 'disabled'],
    })
  }

  function teardown() {
    syncBuiltinCustomThemeStyle(false)
    htmlObserver?.disconnect(); htmlObserver = null
    headObserver?.disconnect(); headObserver = null; observedHead = null
    bodyObserver?.disconnect(); bodyObserver = null
    thumbObserver?.disconnect(); thumbObserver = null
    for (const off of cleanupListeners.splice(0)) {
      try { off() } catch { /* ignore */ }
    }
    clearTimeout(hoverTimer); clearTimeout(tweakTimer)
    host?.remove(); host = null; ui = null
    for (const url of state.pictures.values()) revokePictureUrl(url)
    state.pictures.clear()
    state.focusCache.clear()
    state.pictureDecodeCache.clear()
    inflightDecodeImages.clear()
    state.pictureCheckGen++
    state.pictureStatus = { sha256: null, status: 'idle', width: 0, height: 0, url: null }
    notifyPictureStatus()
    fxSprites.clear()
    fxSpriteLoading.clear()
  }

  function isOwnNode(node) {
    let cur = node && node.nodeType === 1 ? node : node?.parentElement
    while (cur) {
      if (typeof cur.id === 'string' && cur.id.startsWith('cc-haha-skin-')) return true
      cur = cur.parentElement
    }
    return false
  }

  function isOwnMutation(record) {
    if (isOwnNode(record.target)) return true
    if (record.type === 'childList') {
      const nodes = [...(record.addedNodes || []), ...(record.removedNodes || [])]
      if (nodes.length > 0 && nodes.every(isOwnNode)) return true
    }
    return false
  }

  function start() {
    if (isAuxiliaryWindow()) { state.off = true; teardown(); render(); return }
    render()
    if (state.picture) trackBackgroundPicture(state.picture)
    if (state.frameImage) pictureUrl(state.frameImage.sha256).then(url => { if (url) render() })
    htmlObserver = new MutationObserver(() => {
      if (isAuxiliaryWindow()) { state.off = true; teardown(); render(); return }
      render()
      if (ui) {
        const label = ui.btn.querySelector('span')
        if (label && label.textContent !== w('button')) label.textContent = w('button')
      }
    })
    htmlObserver.observe(html(), { attributes: true, attributeFilter: ['data-theme', 'data-window-kind', 'data-custom-theme', 'data-custom-wallpaper', 'lang'] })
    const listen = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts)
      cleanupListeners.push(() => target.removeEventListener(type, fn, opts))
    }
    const boot = () => {
      if (state.off) return
      ensureUi()
      render()
      send({ t: 'hello', lang: lang() })
      let queued = false
      const reflow = () => { if (queued || state.off) return; queued = true; requestAnimationFrame(() => { queued = false; if (!state.off) placeButton() }) }
      listen(window, 'resize', () => { fx?.ambient.resize(); fx2?.ambient.resize(); reflow() })
      bodyObserver = new MutationObserver(records => {
        if (records.every(isOwnMutation)) return
        reflow()
      })
      bodyObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'class', 'style', 'inert', 'hidden'] })
      const letGo = () => { if (!holding) return; holding = false; if (behind) { behind = false; setTimeout(drawPanel, 180) } }
      listen(window, 'focus', () => fxActivity())
      listen(window, 'blur', () => { letGo(); fxActivity() })
      listen(document, 'visibilitychange', () => fxActivity())
      // On window, in the capture phase, so cc-haha's own handlers cannot swallow the key first.
      listen(window, 'keydown', e => {
        if (e.key === 'Escape' && state.panelOpen) { togglePanel(false); e.stopPropagation() }
        else if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.isComposing && (e.code === 'KeyT' || e.key === 'T' || e.key === 't')) {
          e.preventDefault(); e.stopPropagation(); togglePanel()
        }
      }, true)
      listen(window, 'pointerdown', e => {
        if (state.panelOpen && host && !e.composedPath().includes(host)) togglePanel(false)
      }, true)
      listen(window, 'pointerup', letGo, true)
      listen(window, 'pointercancel', letGo, true)
    }
    if (document.body) boot()
    else document.addEventListener('DOMContentLoaded', boot, { once: true })
  }

  if (html()) start()
  else {
    const mo = new MutationObserver(() => { if (html()) { mo.disconnect(); start() } })
    mo.observe(document, { childList: true })
  }
})()
