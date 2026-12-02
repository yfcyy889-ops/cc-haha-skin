<div align="center">

<img src="docs/images/readme/banner.webp" alt="cc-haha-skin：给 cc-haha 换一身好看的。星穹书房、樱庭画室、夜港三套主题的界面示意" width="100%">

# cc-haha-skin

给 [cc-haha](https://github.com/NanmiCoder/cc-haha) 换一整套外观：背景画、61 个颜色、会动的效果、边框花纹和界面风格，装在一个主题包里。
不修改 cc-haha 的任何文件，不开网络端口；每套配色都逐条过可读性检查。

**[在线主题库](https://cc-haha-skin.com) · [主题工坊](https://cc-haha-skin.com/studio/) · [下载安装（Windows / Unix）](#安装) · [AI / MCP 教学](#用-ai-助手安装与-mcp-制作皮肤) · [English](README.en.md)**

![许可 MIT / AGPL-3.0](https://img.shields.io/badge/license-MIT%20%2F%20AGPL--3.0-2E6F45?style=flat-square)
![cc-haha 0.7.3–0.7.5 · 0.7.8–0.9.3](https://img.shields.io/badge/cc--haha-0.7.3%E2%80%930.7.5%20%C2%B7%200.7.8%E2%80%930.9.3-20233A?style=flat-square)
![Windows v0.1.16 已实测](https://img.shields.io/badge/Windows-v0.1.16%20%E5%B7%B2%E5%AE%9E%E6%B5%8B-2E6F45?style=flat-square)
![本地 MCP 11 工具](https://img.shields.io/badge/MCP-11%20%E4%B8%AA%E6%9C%AC%E5%9C%B0%E5%B7%A5%E5%85%B7-A07B3E?style=flat-square)
![官方主题 35 套（30 CC0 · 5 仅自用）](https://img.shields.io/badge/%E5%AE%98%E6%96%B9%E4%B8%BB%E9%A2%98-35%20%E5%A5%97%EF%BC%8830%20CC0%20%C2%B7%205%20%E4%BB%85%E8%87%AA%E7%94%A8%EF%BC%89-7A5A26?style=flat-square)

</div>

> [!NOTE]
> 社区项目，不是 cc-haha 官方出品。换肤器**不修改** cc-haha 的任何文件，平时的 cc-haha 图标照旧是原版。

## 30 秒快速上手

| 想怎么用 | 一步直达 |
| --- | --- |
| **直接装现成皮肤** | 去 [官网下载页](https://cc-haha-skin.com/help/#install) 装桌面换肤器（免管理员、不改原版）→ 打开「cc-haha（主题版）」→ 左下角「主题」或按 `Alt+Shift+T` 切换，或在网页任意主题页点「装进 cc-haha」一键导入 |
| **用自己的图在线做一套** | 打开 [在线主题工坊](https://cc-haha-skin.com/studio/) → 选官方模板 / 拖进自己的图 / 用图案背景 → 调配色、动效与边饰 → 过完 54 项可读性体检导出 `.zip`（图片仅在本地浏览器处理） |
| **在 AI 助手里一句话对话制肤** | 装好换肤器即自带**免 Node.js 本地 MCP（11 个工具）**，支持 `cc-haha / Claude Code / Codex / Cursor / Antigravity / OpenCode`，直接发一句话即可打包体检并**零重启实时热换肤**（见[下方 MCP 教学](#用-ai-助手安装与-mcp-制作皮肤)） |

## 看起来什么样

<table>
<tr>
<td width="50%"><img src="apps/web/assets/gallery/vermilion.jpg" alt="朱砂纸阁 · 暖昼工坊：暖宣纸米白与陶土朱砂同源配色、纸窗折鹤边饰、水彩红枫粒子与朱砂千纸鹤挂件" width="100%"></td>
<td width="50%"><img src="apps/web/assets/gallery/hakimi.jpg" alt="Gemini 猫娘 · 双子星殿：蓝紫异瞳猫娘、彩绘琉璃双子星殿穹顶与星砂星光" width="100%"></td>
</tr>
<tr>
<td align="center"><b>朱砂纸阁 · 暖昼工坊</b> · 浅色 · 首页看板（CC0）</td>
<td align="center"><b>Gemini 猫娘 · 双子星殿</b> · 深色 · 星图边框与星光</td>
</tr>
</table>

共三十五套官方主题：三十套 `CC0 1.0` 原创主题——涵盖七套**无背景图、零动效经典程序员纯配色**（**午夜霓虹**、**摩卡奶油**、**复古暖木**、**北欧霜蓝**、**黑曜终端**、**铅字书房**、**墨石护眼**）、十四套**无人物自然风景/写实/太空/工业极简壁纸**（含新增的**雨窗书桌**、**晴空原野**、**近地轨道**、**烟雨竹林**、**曜石锻炉**、**雨夜古巷**、**雪岭暖屋**，及晨山、夜港、纸本、苔原、极光、星河、落日）与九套原创静态插画主题（人物留在画面右侧、不挡对话、非 Live2D；来源见[星穹书房与樱庭画室](docs/artwork-2026-10-27.md)、[其余七套的新背景](docs/artwork-2026-11-10.md)、[五套新增 ACG 主题](docs/artwork-2026-11-25.md)与[朱砂纸阁与云海星港](docs/artwork-2026-11-27.md)）；另含五套「仅限个人使用（`personal`，不可二次改作或商用）」的 AI 拟人/萌猫官方主题（**Claude 娘 · 银杏书廊**、**GPT 龙娘 · 紫藤云阶**、**DeepSeek 鲸鱼娘 · 深海研究舱**、**Gemini 猫娘 · 双子星殿**、**桌沿萌猫 · 午后猫咖**；来源见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md) 与 [docs/ai-mascot-prompts.md](docs/ai-mascot-prompts.md)）。以上是网站上的界面示意，不是真实对话。

<img src="docs/images/official-themes-2026-11.webp" alt="九套官方主题的新会话示意界面对照，各自使用默认的浅色或深色" width="100%">

<details open>
<summary><b>Windows 实机截图</b>（官方 cc-haha v0.9.3 / v0.9.0 / v0.8.0，Windows 11，通过换肤器打开）</summary>

| 朱砂纸阁 · 暖昼工坊（浅色 · 新会话） | Claude 娘 · 银杏书廊（浅色 · 新会话） |
| --- | --- |
| <img src="docs/images/manager-vermilion-home-win-zh.webp" alt="Windows 11 上朱砂纸阁 · 暖昼工坊主题的真实 cc-haha v0.9.0 新会话界面" width="480"> | <img src="docs/images/manager-claudette-home-win-zh.webp" alt="Windows 11 上 Claude 娘 · 银杏书廊主题的真实 cc-haha v0.8.0 新会话界面" width="480"> |

| 朱砂纸阁 · 对话页（浅色） | Gemini 猫娘 · 双子星殿（深色 · 对话页） |
| --- | --- |
| <img src="docs/images/manager-vermilion-chat-win-zh.webp" alt="Windows 11 上朱砂纸阁 · 暖昼工坊主题的真实 cc-haha v0.9.0 对话页" width="480"> | <img src="docs/images/manager-hakimi-chat-win-zh.webp" alt="Windows 11 上 Gemini 猫娘 · 双子星殿主题的真实 cc-haha v0.9.0 对话页" width="480"> |

| DeepSeek 鲸鱼娘 · 深海研究舱（深色 · 对话页） | 焕新「主题」面板（朱砂纸阁） |
| --- | --- |
| <img src="docs/images/manager-whale-chat-win-zh.webp" alt="Windows 11 上 DeepSeek 鲸鱼娘 · 深海研究舱主题的真实 cc-haha v0.8.0 对话页" width="480"> | <img src="docs/images/manager-panel-win-zh.webp" alt="Windows 11 上 cc-haha v0.9.0 中焕新后的左下角主题面板（含官网与 GitHub 入口）" width="480"> |

<p align="center">
  <img src="docs/images/readme/switch.webp" alt="在主题面板中连续切换星穹书房、樱庭画室与夜港三套主题的实机动画" width="720">
</p>

以上为未修改的**官方 cc-haha v0.9.0 / v0.8.0**（切换动图为 v0.7.9 实拍）在 Windows 11 中通过换肤器打开后的真实截图与切换动图，对话为测试示例；详见 [docs/windows-test-2026-11.md](docs/windows-test-2026-11.md) 与 [docs/screenshots.md](docs/screenshots.md)。

</details>

## 不只是换一张壁纸

| 你在意的 | 这里怎么做 |
| --- | --- |
| 整个界面一起变，而不是只有背景 | 一个主题管 cc-haha 的 61 个颜色变量（浅色、深色各一套）、气泡和输入框、代码与终端配色、边框花纹、字体与疏密；放一张图自动给出三套配色 |
| 换了皮肤还看得清字 | 每套配色 14–27 条可读性规则逐条检查，有背景图时按图片像素量文字后面的对比度，不过的一键修复；审批框和高风险提示在任何主题下都保持清楚 |
| 画面是活的，但不打扰 | 21 种动效共用一阵风、各有各的节奏（还支持上传自己的粒子图与双层叠加）；cc-haha 到后台就停，系统“减少动态效果”时只留一帧；可以只在新会话页出现 |
| 装上去安全、能撤回 | 不改 cc-haha 的任何文件，用管道通信、不开网络端口；主题包里的内容逐项校验，没有脚本，也没有任意 CSS；随时回到原版 |
| 自己做一套 | 浏览器里的工坊：自己的图、官方主题、AI 生图提示词、图案背景四种开始方式；多份草稿存在本机，导出的 `.zip` 重新打开还能接着改 |

## 21 种动效

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/readme/effects-grid.webp">
  <img src="docs/images/readme/effects.webp" alt="六种动效依次演示：花瓣、蝴蝶、细雨、流星雨、萤火和孔明灯" width="100%">
</picture>

<details>
<summary>查看全部 21 种动效（静态）</summary>

<img src="docs/images/readme/effects-grid.webp" alt="二十一种动效静态图，七列三行排列" width="100%">

</details>

飘雪、花瓣、落叶、细雨、羽毛、星光、流星雨、极光、光柱、光斑、闪光、萤火、薄雾、云影、涟漪、孔明灯、气泡、余烬、蒲公英、蝴蝶、纸鹤；还支持上传自己的静态 PNG/WebP 粒子图与双层叠加。

它们照着实物的样子动，而不是各自套一条正弦曲线：整个窗口共用一阵风，阵风扫过时花瓣一起斜过去；花瓣左右摇摆着落，摆到两头最慢；萤火虫暗几秒、亮一下，还会带着旁边的一起亮；余烬离开火堆时快，被气流卷着慢下来，由白变橙再变暗红；流星都从同一个辐射点飞出来。远近分层，近处的花瓣、叶子和蝴蝶会轻微失焦。

动效是可选的：做主题时可以一种都不加。加了的，数量、速度、大小、明显程度和颜色都能调，可以只在新会话页出现；用主题的人还能在换肤器里把它调弱或关掉。系统“减少动态效果”时停下，cc-haha 在后台时暂停。

## 6 大类 · 12 种风格

<img src="docs/images/readme/styles.webp" alt="六大类界面风格：极简、现代、复古、自然、艺术、科技" width="100%">

“大类 → 设计小类 → 具体皮肤 → 个人微调”。材质、边缘、消息气泡、输入框和动效一起变化，和背景、明暗分开选。见 [风格与 DIY](docs/interface-styles.md)。

## 边框花纹与图案背景

<img src="docs/images/readme/ornaments.webp" alt="16 套边框花纹：同一输入框下比较卷草、巴洛克、蕾丝、植物、新艺术、青海波、星图、几何、电路、印刷、回纹、祥云、冰裂、藤蔓、像素边和纸窗折鹤" width="100%">

16 套边框花纹只画在部件边缘的细带里，不压文字（也支持上传自定义 PNG/WebP 九宫格边框图）。没有合适的图时，工坊提供 12 种图案背景，按你的配色当场生成（可调纹理疏密与随机排列）。

<img src="docs/images/readme/patterns.webp" alt="12 种图案背景：光晕、大马士革、青海波、冰裂窗棂、扇贝、花草线描、祥云、星图、弥散极光、地形等高线、和纸纤维和水磨石韵" width="100%">

## 在浏览器里做一套

<img src="docs/images/readme/studio.webp" alt="主题工坊：清晰背景图、三套候选配色和实时预览" width="100%">

从四种方式开始：**自己的图**、**官方主题**、**AI 提示词 / MCP**、**图案背景**。工坊已升级为画廊式三栏工作台：左侧六步阶段导航、中央暗房衬底实时画布（支持点击预览改色、按住对比原版、浅/深双版同看、构图安全线与专注预览）、右侧按卡片分区并收拢「官方模板 / 我的图片 / 图案背景」三切页；顶部常驻 **「AI 提示词 / MCP」** 面板，一键切换五合一素材生图提示词与本地 MCP 对话制肤话术，详见[背景图 AI 生图构图指南](docs/background-art-guide.md)。

站内 AI 直接生图后端与工坊入口已按默认关闭方式实现（支持百炼异步、火山方舟、OpenAI 及通用 OpenAI 兼容网关，带原子日配额、幂等防重复扣费与私有落盘），并已通过 Mock 集成测试；**线上生产尚未配置真实密钥与预算，默认关闭且不宣称免费开放**。密钥仅由服务器 Secrets 保管，生成后仍可在工坊调整配色、部件和动效；见[接口调研与接入方案](docs/research/2026-10-31-ai-theme-apis.md)与[共享网关配置指南](docs/ai-gateway-bridge.md)。

放一张图会自动给出三套配色、按图片像素检查可读性并一键修复；“细调”里的十角色调色盘、页内取色器和“点预览改颜色”让你直接点画布挑任意颜色，所选主色逐字保留且同类派生色自动跟随；导出主题包 `.zip`，重新打开还能接着改。图片只在你的浏览器里处理，不上传。

## 安装

换肤器 `v0.1.17` 包含桌面窗口兼容修复、MCP 素材许可校验和 30 套工坊 CC0 模板。本版已在独立的 Windows cc-haha 0.9.3 环境通过 17 项桌面回归，日用环境安装与升级待实测。

主题库和工坊在浏览器里即开即用，做好的主题导出成 `.zip`。把主题装进桌面端 cc-haha 只需安装换肤器（`v0.1.16` 已在 Windows 11 + 官方 cc-haha v0.8.0 / v0.9.0 / v0.9.3 上完成安装、切肤、v0.9.3 内置 DIY 工坊和平共存、`cc-haha-skin://` 网页拉起、内置 11 工具本地 MCP 零重启热换肤与渲染验收回滚全流程实测，Linux 已测核心流程，macOS 真机待测）。

先安装**官方 cc-haha**（已核对 0.7.3–0.7.5、0.7.8、0.7.9、0.8.0、0.9.0、0.9.3）。

1. 前往**[官网下载页](https://cc-haha-skin.com/help/#install)**下载对应平台的最新版本，可在同一页复制 SHA-256 校验值。
   - Windows：`cc-haha-skin-Setup-v*.exe`（推荐）或免安装绿色版 `cc-haha-skin-windows-v*.zip`（解压后双击 `cc-haha-skin-setup.cmd`）
   - macOS / Linux：`cc-haha-skin-unix-v*.zip`（内含用户级 `install.sh`）
2. 先完全退出 cc-haha（包括托盘图标），运行安装程序，按提示安装。只装在你自己的用户目录，不需要管理员权限，安装过程不联网。
3. 点桌面上的 **“cc-haha（主题版）”**，在左下角 **“主题”** 里选一套（也可以按 <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd>），或在官网任意主题页点击 **“装进 cc-haha”** 经显式确认后一键导入。

> [!TIP]
> Windows 安装包暂未购买商业代码签名，SmartScreen 可能提示“Windows 已保护你的电脑”。核对 SHA-256 与网站/Release 一致后，点 **更多信息 → 仍要运行** 即可（也可使用绿色 `.zip` 核对源码后运行）。

- **导入主题 ZIP**：在“主题”里点“导入主题包…”，选择从主题库或工坊导出的 `.zip`。
- **回到原版**：选“原版 cc-haha”，或用平时的 cc-haha 图标打开。
- **卸载**：开始菜单 → cc-haha-skin → 卸载换肤器（可选保留已导入主题或全部清空）。

macOS 和 Linux 提供用户级安装脚本 `apps/manager/unix/install.sh`（零 `sudo`、不改原版文件），也可从命令行运行；Linux 已在官方 cc-haha 上实测核心流程，macOS 真机尚未实测。命令与日志位置见[换肤器说明](apps/manager/#macos-和-linux)。

> [!TIP]
> 不想手动下载和配置？可以直接让 **cc-haha、Claude Code、OpenAI Codex、Cursor、Antigravity** 等 AI 助手替你完成安装与 MCP 配置，见下方教学。

## 用 AI 助手安装与 MCP 制作皮肤

桌面换肤器内置了一套**标准 JSON-RPC 2.0 本地 `stdio` MCP 服务**（兼容协议 `2025-06-18 / 2025-03-26 / 2024-11-05`，提供 **11 个可执行 Tools、5 个只读 Resources、3 个原生 Prompts**），复用 cc-haha 自带 Electron 运行时实现**免装 Node.js、全程离线、零 API Key 上传**，并针对 cc-haha 深度适配了本地原子热更新桥（`renderVerified` 渲染验收 + 失败自动回滚）、61 变量 54 项可读性审计修复与原生桌宠目录直装。

### 1. 接入本地 stdio MCP 服务（免装 Node.js）

安装 `v0.1.14+` 换肤器后，会自动在用户目录生成免 Node.js 启动器（Windows：`%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd`；macOS / Linux：`~/.local/bin/cc-haha-skin-mcp`）以及 Windows 一键安全注册脚本 `register-cchaha-mcp.ps1`（不静默改写 `~/.claude.json`，支持 `-DryRun` 预览、原子写回 + `.bak` 备份与 `-Unregister` 撤销）：

```powershell
# Windows PowerShell 推荐：一键安全注册到 cc-haha / Claude Code（可先加 -DryRun 预览，撤销加 -Unregister）
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\cc-haha-skin\register-cchaha-mcp.ps1"

# Claude Code / cc-haha CLI（macOS/Linux 把路径换成 "$HOME/.local/bin/cc-haha-skin-mcp"）
claude mcp add cc-haha-skin -- "$env:LOCALAPPDATA\cc-haha-skin\cc-haha-skin-mcp.cmd"

# OpenAI Codex CLI（或在 ~/.codex/config.toml 中配置 [mcp_servers.cc-haha-skin]）
codex mcp add cc-haha-skin -- "$env:LOCALAPPDATA\cc-haha-skin\cc-haha-skin-mcp.cmd"
```

cc-haha 桌面端也可在左侧 **「技能·连接器」** 中新增 `stdio` MCP 并填入启动器绝对路径；Cursor、Antigravity、OpenCode 等通用 `mcpServers` JSON 配置见 [apps/mcp/README.md](apps/mcp/README.md) 或 [官网帮助页](https://cc-haha-skin.com/help/#mcp)。

### 2. 一张表看懂：接入 MCP 后，哪些地方都能直接让 AI 改？

| 可定制维度 | 能改到什么程度 | 对应工具 / 参数 |
| --- | --- | --- |
| **背景图 / 纯配色** | 可做纯色极简皮肤，也可让 AI 生 16:10 留白壁纸自动裁切、去 EXIF 并提取 OKLCH 全套浅/深 61 色 | `get_asset_prompt("background")` → `build_theme_pack(backgroundPath)` |
| **专属边框花纹** | 既能从内置 16 套花纹挑（含纸窗折鹤、冰裂、星图、电路等，支持金属/微光/哑光与染色），也能**用 AI 生成你独一无二的 1:1 九宫格边框图**，自动抠掉中央 70% 纯白区 | `get_asset_prompt("frame")` → `build_theme_pack(frameImagePath, frameSlice)` |
| **专属动态粒子** | 既能从内置 21 种特效挑或叠双层，也能**用 AI 生成专属动态粒子图**（花瓣、符箓、星屑、脚印等），自动去白底并指定 `fall` 飘落 / `rise` 上浮 / `float` 漂浮轨迹 | `get_asset_prompt("particle")` → `build_theme_pack(particleImagePath, particleHabit, secondParticles)` |
| **风格、材质、字体与增量改造** | 12 套界面风格、5 种材质（纯色/宣纸/亚麻/拉丝金属/玻璃）、4 套字体、5 种消息气泡、输入框辉光、圆角比例、精确覆盖任意 `--cc-*` 十六进制色，以及基于现有主题只改局部资产/参数（`remixFrom`） | `list_design_options` + `build_theme_pack(remixFrom, profile, material, font, bubble, glow, radius, overrides)` |
| **挂件与 cc-haha 原生桌宠** | 最多 4 个 AI 定制挂件（贴在输入框上沿/角落/侧栏，自动抠白底）+ 1 只专属桌宠直接装进 cc-haha 原生桌宠目录（绝不覆盖手动桌宠） | `get_asset_prompt("sticker" / "pet")` → `build_theme_pack(stickerPaths, petImagePath)` → `install_theme_pet` |
| **可读性审计与自动修复** | 离线核验浅/深双版全部对比度与代码语法高亮（最高 54 项），不达标自动求解修复并重打 SHA-256 校验包 | `audit_theme_pack` → `repair_theme_pack` |
| **零重启热换肤与实时微调** | 在运行中的「cc-haha（主题版）」里直接热更新并返回 `renderVerified` 渲染验收回执（失败自动回滚）；对话式实时改背景通透度、毛玻璃、动效强度、60 帧丝滑、昼夜自动切肤，或传 `null` 恢复原版 | `install_theme_pack(activate: true)` / `apply_live_theme` / `tweak_cchaha_theme` |

> [!NOTE]
> 以上全部 11 个工具（含 `bubble`/`glow`/`radius`/`overrides`/`remixFrom` 增量改造与专属边框/动态粒子/挂件/桌宠自动抠底）均已随 `v0.1.16` 桌面安装包完整发布；首页 `N°06`、在线工坊 `AI / MCP` 抽屉与帮助页 `/help/#mcp` 还内置了**填空式 MCP 指令生成器**，勾选想要定制的内容即可一键拼出完整指令。自动抠白底依赖本机 Python Pillow（`get_cchaha_status` 会自动检测），未装 Pillow 时可使用透明底 PNG 或在网页工坊用浏览器 Canvas 零依赖去底。

### 3. 接入后怎么用（自然语言示例 & AI 一键代装）

- **全原创定制皮肤并零重启热换肤**（连上 MCP 后发给 AI）：

```text
用 cc-haha-skin 本地 MCP 帮我做一套「雨夜赛博书房」主题：先调 get_cchaha_status 检查环境，再调 get_asset_prompt 分别生成 16:10 背景图（background）、专属九宫格边框花纹（frame）、专属动态粒子图（particle，支持 fall/rise/float 轨迹）和桌宠（pet）的构图/抠图提示词（也可调 list_design_options 选内置花纹与动效，或做纯色极简版）；拿到本地图后传给 build_theme_pack（backgroundPath / frameImagePath / particleImagePath / petImagePath 自动抠白底）打包，经 audit_theme_pack 跑满 54 项体检（不达标用 repair_theme_pack 修复），最后用 install_theme_pack（activate: true）零重启热更新 cc-haha。
```

- **还没装换肤器？** 也可以直接让带终端权限的 cc-haha / Claude Code / Codex / Cursor / Antigravity 替你下载并挂载 MCP：

```text
帮我安装 cc-haha-skin 桌面换肤器（从 https://cc-haha-skin.com/help/#install 下载适合我系统的最新版，只装到用户目录、不要修改原版 cc-haha），装完后把自带的本地 MCP（cc-haha-skin-mcp）配置进你当前使用的客户端，最后用 get_cchaha_status 和 list_local_themes 验证。
```

完整 **11 个工具**参数、5 个只读资源、3 个原生 MCP Prompts 与多客户端配置模板，见 **[完整 MCP 教学手册（apps/mcp/README.md）](apps/mcp/README.md)** 与 **[官网帮助页](https://cc-haha-skin.com/help/#mcp)**。

## 能做什么

- **外观**：cc-haha 的 61 个颜色变量（浅色、深色各一套）、铺满窗口的背景图与毛玻璃、消息气泡五种样式、输入框发光、代码和终端配色、字体与字号、边框花纹、动效、最多 4 个挂件和一只桌宠。
- **可读性**：浅色、深色各 14 条基础规则；有背景图时各加 4 条像素检查，开启代码配色时各加 9 条代码检查。两项同时启用时，每套 27 条、合计 54 条；总数随设置变化，不过的一键修复。
- **制作**：网站工坊中英文，十角色调色盘、共用页内取色器与点预览改色（明暗独立、即时可读性提示），多份草稿自动保存在本机，主题码和分享链接，“以此制作”自动署名原作者。
- **部件定制**：工坊支持受校验的部件 CSS，限定部件、属性与数值；应用通过后可随主题包导出，不支持任意 CSS。
- **社区**：投稿、自动检查、人工审核、点赞、收藏、浏览与下载统计、日/周/月/总榜、评论、关注和合集。支持邮箱密码、Google、GitHub、X 登录；各方式分别配置，已开通的方式会显示在登录弹窗中。邮箱用户验证后才能投稿和参与互动。

账号菜单支持切换账号，取消或登录失败会保留当前登录。管理员可二次确认封禁、解封、退出所有设备和删除站内账号；也可在 `/review/` 一键切换投稿人工审核与自动体检通过直发（当前线上站默认采用自动体检通过直发，切换仅影响新投稿）。

<details>
<summary><b>完整功能与状态</b></summary>

| 能力 | 状态 |
| --- | --- |
| 换肤器：用原版 cc-haha 打开，左下角“主题”里换主题、导入主题包、网页一键安装确认、内置 11 工具本地 MCP（支持零重启实时热换肤与渲染验收回滚）与回到原版；不改 cc-haha 的任何文件 | 可用（v0.1.17）。本版通过 Windows 上 cc-haha 0.9.3 的隔离桌面回归。历史版本已在 Windows 11 和 Linux 实测，macOS 真机待测。 |
| 三十五套官方主题：三十套 `CC0 1.0` 原创主题（七套无背景图经典程序员纯配色：午夜霓虹、摩卡奶油、复古暖木、北欧霜蓝、黑曜终端、铅字书房、墨石护眼；十四套无人物自然/居家/太空/工业风景：雨窗书桌、晴空原野、近地轨道、烟雨竹林、曜石锻炉、雨夜古巷、雪岭暖屋、晨山、夜港、纸本、苔原、极光、星河、落日；九套原创插画主题：朱砂纸阁 · 暖昼工坊、云海星港 · 晨曦浮岛、星穹书房、樱庭画室、战术终端、青瓷仙舟、霓虹电玩街、碧空天台、苍蓝花海），以及五套 `仅限个人使用` AI 拟人/萌猫主题（Claude 娘 · 银杏书廊、GPT 龙娘 · 紫藤云阶、DeepSeek 鲸鱼娘 · 深海研究舱、Gemini 猫娘 · 双子星殿、桌沿萌猫 · 午后猫咖）。朱砂纸阁、夜港、纸本、星河带挂件，朱砂纸阁与纸本附带桌宠，朱砂纸阁另带专属红枫粒子图 | 素材来源与许可明细见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md) |
| 动效：飘雪、花瓣、落叶、细雨、羽毛、星光、流星雨、极光、光柱、光斑、闪光、萤火、薄雾、云影、涟漪、孔明灯、气泡、余烬、蒲公英、蝴蝶、纸鹤二十一种（另支持自定义粒子图与双层叠加），共用一阵风、各有各的节奏，远近分层、柔光绘制，可调数量、速度、大小、颜色与风场，可选只在新会话页；背景缓慢漂移、跟着鼠标轻微视差。系统“减少动态效果”时停下，cc-haha 在后台时暂停 | 可用 |
| 界面细节：消息气泡五种样式、输入框发光、侧栏选中项用强调色、代码高亮和终端颜色跟着配色（每种颜色都过可读性）、滚动条和选中文字染色、圆角 | 可用 |
| 部件外观：雕花、巴洛克、蕾丝、植物、新艺术、青海波、星图、几何、电路、印刷、回纹、祥云、冰裂、藤蔓、像素边、纸窗折鹤十六套边框花纹（另支持自定义 PNG/WebP 九宫格边框图），搭配材质、字体、正文/代码字号、行高、密度与聊天背景 | 工坊可编辑，导入后在桌面使用 |
| 风格构图：徽饰、织边、枝叶、印刷标记等各有位置，侧栏、铭牌和阅读部件联动；同图滑动对照十二种设计，可放大侧栏、输入框或阅读区，再继续制作 | 见[部件说明](docs/desktop-presentation.md)与[设计依据](docs/visual-design.md) |
| CSS 部件定制：分别调整侧栏、输入框、消息、代码等；检查后应用，支持明暗限定；不能隐藏按钮或插入脚本/外部网址 | 工坊编辑、预览、草稿、导出和重新导入；见[部件说明](docs/desktop-presentation.md) |
| 图案背景：没有合适的图时，工坊按当前配色在浏览器里生成光晕、大马士革、青海波、冰裂窗棂、扇贝、花草线描、祥云、星图、弥散极光、地形等高线、和纸纤维、水磨石韵十二种背景（支持疏密调节与换排列） | 可用 |
| 挂件：最多 4 个，贴在标题上方、输入框上沿、角落或侧栏底部，不挡按钮和文字；工坊里上传，白底图一键去底 | 可用 |
| 桌宠：主题可以带一只 cc-haha 原生格式的桌宠，装主题时问你要不要放进 cc-haha | 可用（cc-haha 0.7 起） |
| 主题面板：主题/外观/设置三页签、搜索、收藏、最近使用、悬停预览、个人微调和按时间切换 | 可用；保留 Alt+Shift+T 快捷键 |
| 主题工坊：四种开始方式（自己的图、官方主题、AI 生图提示词、图案背景）；阶段导航、实时画布，宽屏时工具在右侧、窄屏在下方，每一步有“下一步”；六大类、十二种设计小类及 DIY；专注预览 | 在线与本地可用 |
| 网站和工坊中英文：按浏览器语言自动选，右上角可以切换 | 可用 |
| 可读性检查：每套明暗配色各 14 条基础规则；背景图增加 4 条像素检查，代码配色增加 9 条代码检查，不过的一键修复 | 按启用项计数；两项同时启用时合计 54 条 |
| 导出主题包 `.zip`，重新打开接着改；导出 → 打开 → 再导出得到同一个包 | 可用 |
| 多份草稿：自动保存在本机浏览器，打开别的主题不会覆盖手上的 | 可用 |
| 主题库：侧栏按风格大类/小类、明暗、色系、有没有背景图筛选，点开看套在界面上的效果 | 在线可用；官方主题与演示数据明确区分 |
| 作品页：许可说明、改作关系、下载、以此制作 | 在线可用 |
| 主题码和分享链接：一串文字分享一套配色 | 可用 |
| 投稿、审核、点赞、收藏、评论、合集、周期榜单、举报、下架、删除账号 | 已实现；线上使用已开通的登录方式，邮箱用户需先验证 |
| 邮箱密码、Google、GitHub、X 登录 | 代码与测试完成；各方式需分别配置，线上以登录弹窗为准 |
| 部署到 Cloudflare 或自己的服务器 | Cloudflare Workers + D1 + R2 已部署上线；提供 `npm run deploy:safe` 防漂移部署、`npm run backup:prod` 全量冷备与 `deploy-cloudflare.cmd`。自行托管见 [apps/api](apps/api/) |
| 同一套配色导出到 VS Code、Windows Terminal、Ghostty | 实验 |
| cc-haha 原生支持自定义主题 | 给 cc-haha 的提议（原型补丁），未合并；开发者可以用 `try-cc-haha.cmd` 在 Windows 上构建试用版，见 [integrations/cc-haha](integrations/cc-haha/) |

在工坊的「部件」中选择装饰、材质和阅读参数。CSS 修改后需要点「应用 CSS」；未应用或有错误时，导出与投稿会提示先处理。草稿保留未应用文本，下载包只包含已经应用并通过检查的设置。桌面和网站的收藏分别保存，网站收藏使用登录账号。

</details>

## 主题能改什么、不改什么

**故意不做的边界：**

- **保留原有布局与操作。** 主题只调整外观；cc-haha 升级后需要重新验证适配。
- **不让审批框和高风险提示变得难认。** 任何主题下都保持清楚。
- **不允许任意 CSS、脚本和外部链接。** 主题包里的值按固定格式校验；受限部件 CSS 已实现，需要检查后应用，不能隐藏按钮或引入外部内容。换肤器用管道与 cc-haha 通信，不开网络端口。

主题包格式见 [docs/theme-format.md](docs/theme-format.md)。

**尚未实现的能力：** Live2D、全新布局运行器与人物一键换装（网站“装进 cc-haha”一键安装协议已随 Windows 安装包正式启用）。当前不能把任意作品文件夹压成 ZIP 后直接运行；自己的图片、配色、十角色调色盘和受限部件外观可以自由制作，不必从预设开始。见[自定义作品的边界](docs/desktop-presentation.md#自定义作品规划未实现)和 [ROADMAP](ROADMAP.md)。

## 常见问题

<details>
<summary>可以直接用官方 cc-haha 导入吗？</summary>

目前要通过换肤器导入主题 ZIP。官方 cc-haha 原生导入主题仍是[原型提议](integrations/cc-haha/)，尚未合并；不需要为了使用本项目自行修改 cc-haha。

</details>

<details>
<summary>打开后为什么没有“主题”按钮？</summary>

先完全退出 cc-haha，包括托盘图标，再用“cc-haha（主题版）”打开。已有的 cc-haha 进程会使换肤器接不上。仍有问题时，按[换肤器排查说明](apps/manager/#出了问题)查看日志，并附上 cc-haha 版本。

</details>

<details>
<summary>换图或改色后文字看不清，怎么办？</summary>

在工坊里运行可读性检查并修复，再调整图片位置和阅读区底色。检查按浅色、深色分别计算，背景图和代码配色会增加检查项；不要只以一张预览判断两套配色都可读。

</details>

<details>
<summary>官方 cc-haha 更新了怎么办？</summary>

换肤器**从不修改**原版 cc-haha 的任何安装文件，所以官方自动更新或覆盖安装可以照常进行，你导入的主题包也独立保存在用户目录（`%LOCALAPPDATA%\cc-haha-skin`），不会丢失。更新完 cc-haha 后完全退出托盘进程，再通过「cc-haha（主题版）」启动即可；如果某个新版 cc-haha 改了内部界面变量导致某项外观异常，可先用原版图标照常使用，或在 Issue 反馈版本号等待适配更新。

</details>

<details>
<summary>为什么无法导出或投稿？</summary>

如果改过部件 CSS，先点“应用 CSS”并处理错误；未应用文本会留在草稿里，不会直接写入主题包。线上投稿需要登录，邮箱账号还需完成邮箱验证；本地制作和导出不用登录。

</details>

## 本地开发

需要 Node.js 22.18 或更高版本，不需要安装任何依赖。

```bash
git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
cd cc-haha-skin
npm run dev         # 网站 + 后端，打开 http://127.0.0.1:5175 （开发模式登录，名字填 admin 是审核员）
npm run site        # 只有页面，不带后端
npm run mcp         # 本地 stdio MCP Server（零密钥上传，供 Claude Code / cc-haha 直接制包换肤，见 apps/mcp/README.md）
npm test            # 引擎、官方主题、后端、MCP 和换肤器的测试
```

```
packages/engine      主题引擎：配色生成、可读性规则、主题包读写与校验、cc-haha 里的样式，没有依赖
apps/manager         换肤器：用原版 cc-haha 打开并换主题；Windows 安装脚本
apps/mcp             本地 MCP Server（stdio）：五类 AI 提示词、本地取色抠底制包、54 项体检修复与安全导入
apps/web             网站：首页、主题库、作品页
apps/studio          主题工坊
apps/api             社区后端：登录、投稿、审核、收藏、举报（Node 或 Cloudflare 上跑）
themes/              官方主题，每个一个文件夹，带许可
scripts/art          旧版程序画与挂件工具；现行背景来源见 docs/artwork-2026-10-27.md、docs/artwork-2026-11-10.md
integrations/cc-haha 给 cc-haha 的提议：原生支持自定义主题的原型补丁
docs/                主题包格式、架构、安装、隐私
```

## 参与

欢迎提 Issue 和 PR，先看 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 许可

- 代码采用分层开源协议（详见 [LICENSE](LICENSE)）：`packages/engine/`、`apps/manager/`、`apps/mcp/`、`scripts/` 使用 [MIT](LICENSE-MIT)；网站前端（`apps/web/`）、在线工坊（`apps/studio/`）与社区后端（`apps/api/`）使用 [GNU AGPL-3.0-or-later](LICENSE-AGPL-3.0)（部署运行或改站提供网络服务须公开完整对应源码）。
- 品牌名、`cc-haha-skin.com` 规范域名及侵权下架渠道见 [TRADEMARK.md](TRADEMARK.md)。
- 图片等素材各自声明许可：30 套官方主题为 CC0 1.0（含 7 套经典程序员纯配色、14 套无人物风景/写实与 9 套原创插画主题），5 套 AI 拟人/萌猫官方主题为仅限个人使用（不可商用或再发布），详见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md)。
- 换肤器启动你自己安装的 cc-haha，不包含、不修改、不分发 cc-haha 的文件。
- cc-haha 使用 Community Source License 1.0；[原型补丁](integrations/cc-haha/)中本项目写的代码按 MIT 提供，打补丁后的 cc-haha 仍适用其自身许可。本仓库不分发修改版程序，试用脚本只在本机构建。
