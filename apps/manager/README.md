# 换肤器（cc-haha-skin manager）

用你电脑上**原版的 cc-haha** 打开 cc-haha，并给它穿上主题：整窗的背景图、跟着图片调好的配色、飘雪星光这样的动效、贴在界面上的挂件、跟着主题走的消息气泡和代码颜色，还能带一只桌宠。左下角多一个“主题”按钮，选一个立刻换上，也能导入从网站下载的主题包。

它不改 cc-haha 的任何文件。用平时的 cc-haha 图标打开，还是原版；cc-haha 自动更新也不受影响。

![换肤器里的“主题”面板](../../docs/images/manager-panel-win-zh.webp)

> **正式版（`v0.1.13`）。** 已在官方 cc-haha `0.7.3–0.7.5`（Linux）与 `0.7.8–0.9.0`（Windows 11 实机）上完成安装向导、23 套官方主题浅/深色切换、`cc-haha-skin://` 协议一键安装与真渲染回滚验证、居中三列画廊弹窗、内置免 Node.js 11 工具 `cc-haha` 专属本地 MCP（含零重启热换肤）与恢复原版全流程实测（见 [docs/windows-test-2026-11.md](../../docs/windows-test-2026-11.md)）；macOS 暂无真机测试环境。遇到问题请把日志发给我们，见下面“出了问题”。

## 在 Windows 上安装

**安装程序（推荐）**：直接在本站首页「安装与使用」或「帮助 → 装进 cc-haha」卡片点击下载 `cc-haha-skin-Setup-v<版本>.exe`（也可在 [GitHub Releases](https://github.com/yfcyy889-ops/cc-haha-skin/releases) 获取同哈希镜像），双击按提示装好。它只是把下面第 2 步用到的同一批文件解到临时文件夹，再运行同一个 `install.ps1`，所以结果完全相同；装在你自己的用户目录，不需要管理员权限，不联网，并自动为启动器与桌面/开始菜单快捷方式套用专属的 `cc-haha-skin.ico` 图标（与原版 cc-haha 明显区分）。安装程序还没有代码签名，Windows 可能显示“Windows 已保护你的电脑”：点“更多信息” → “仍要运行”。

**不用安装程序**：同一页上的 `cc-haha-skin-windows-v<版本>.zip`（或 GitHub 上 **Code → Download ZIP**）：

1. 解压到任意位置。
2. 双击里面的 `cc-haha-skin-setup.cmd`。
   - Windows 可能弹出“是否运行此文件”或“Windows 已保护你的电脑”：前者点“运行”；后者点“更多信息” → “仍要运行”。
   - 一个窗口会显示每一步。它会：
     1. 找到你装的 cc-haha（从系统的已安装程序列表和默认位置找；找不到会让你自己选 `Claude Code Haha.exe`）；
     2. 确认这个 cc-haha 允许换肤器借用它的运行环境；
     3. 把换肤器的文件复制到 `%LOCALAPPDATA%\cc-haha-skin`；
     4. 用 Windows 自带的编译器生成一个小启动程序 `cc-haha-skin.exe`；
     5. 在桌面和开始菜单放一个 **“cc-haha（主题版）”**，为当前用户注册 `cc-haha-skin://` 协议（`HKCU\Software\Classes\cc-haha-skin`）用于从网站一键传给换肤器确认安装，并生成免 Node.js 的本地 MCP 启动器 `%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd`（卸载时自动清除）。
   - 不联网、不下载任何东西、不需要管理员权限。解压出来的文件夹装好后可以删掉。
3. 以后点 **“cc-haha（主题版）”** 打开 cc-haha。

## 使用

- 点之前，先**完全退出**正在运行的 cc-haha，包括任务栏右下角托盘里的图标。cc-haha 只允许开一个，已经开着的那个换肤器接不上。
- 打开后，左下角（设置旁边）有一个 **“主题”** 按钮，点击后弹出**居中三列画廊弹窗**（Studio Gallery Modal，内置 23 套官方主题：18 套 CC0 + 5 套个人自用）：
  - 点一个主题就换上，下次打开还是它；
  - **原版 cc-haha**：不用主题；
  - **导入主题包…**：选一个 `.zip`，检查通过就加进列表并换上；
  - 自己导入的主题可以删除，官方主题不能；
  - **主题文件夹**：打开存放导入主题的文件夹；
  - **内置本地 MCP**：安装包自带免 Node.js 启动器（Windows：`%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd`；macOS / Linux：`~/.local/bin/cc-haha-skin-mcp`），可直接接入 cc-haha、Claude Code、Codex、Cursor 等客户端，让 AI 本地制作、54 项体检并安全安装主题，详见 [apps/mcp/README.md](../mcp/README.md)。
  - 鼠标在主题上停一下就能**预览**，移开恢复；点了才换上。
  - 右上角的骰子：**随机换一个**主题。
  - **我的微调**：按自己的口味调当前主题，不改主题包本身——界面透明一些还是实一些、毛玻璃强弱、动效强弱、可选的“流畅动效（60 帧）”（默认关闭，省电用 30 帧），也可以关掉动效或挂件；“恢复主题原样”一键回去。每个主题各记各的。
  - **按时间切换**：选一个白天主题、一个夜晚主题和切换时间，到点自动换。
  - 带桌宠的主题会显示“放进 cc-haha”：点了才会把桌宠放进 cc-haha 的桌宠文件夹（`~/.claude/cc-haha/pets/theme-…`），然后在 cc-haha 设置的桌宠里选它；不想要了可以再移走。换肤器只动它自己放进去的文件夹。
  - 也可以把 `.zip` 直接拖到面板上导入。
  - **网页一键安装**：在主题站卡片或详情页点击“装进 cc-haha”，系统会通过 `cc-haha-skin://install?id=<编号>&v=<版本>` 通知换肤器。链接只传安全编号和版本，绝不接受任意下载 URL 或外部展示名；换肤器只从固定白名单官方站点下载（同源重定向限制、16 MB / 30 秒上限），核对 SHA-256 与完整主题包安全规则，然后在面板弹出名称、作者、版本、来源、大小和可读性确认卡片——只有你点击“安装并启用”才会切换主题，失败自动回滚到原主题。
- **Alt+Shift+T** 打开或关上主题面板。
- 动效在系统设置了“减少动态效果”时停下；cc-haha 在后台或没有焦点时暂停，不占资源。对话页上默认只留安静的部分，动效只在新会话页（主题可以选“对话时也有”）。
- cc-haha 设置里的“浅色 / 深色”照常有效，主题两套都有。
- 关掉 cc-haha，换肤器也跟着退出。

## 检查与安装更新

在“主题 → 版本与更新”中查看换肤器版本、检查正式 Release、下载并在下次启动安装。每天自动检查默认开启，自动下载默认关闭。旧版需先完全退出后运行一次新版 setup；原版 cc-haha 的升级另行处理。当前私有仓库可借用已有 GitHub CLI 登录，也可以直接导入本地程序包测试。完整步骤、版本规则和恢复方法见 [更新说明](../../docs/manager-updates.md)。

## 恢复原样、卸载

- 临时不用：在“主题”里选“原版 cc-haha”，或者直接用平时的 cc-haha 图标打开。
- 卸载：开始菜单 → cc-haha-skin → **卸载换肤器**。会删掉快捷方式和换肤器的程序，并问你要不要保留导入的主题。

## 出了问题

启动程序会用对话框说明原因：

| 提示 | 怎么办 |
| --- | --- |
| cc-haha 已经开着 | 完全退出 cc-haha（包括托盘图标），再点“cc-haha（主题版）” |
| 找不到 cc-haha 或换肤器的文件 | cc-haha 换了安装位置或改了名字：再运行一次 `cc-haha-skin-setup.cmd` |
| 这个版本的 cc-haha 不接受换肤器的连接方式 | 这个 cc-haha 关掉了换肤器要用的功能，换肤器用不了；请告诉我们是哪个版本 |
| 换肤器出错了 | 点“是”打开日志文件夹，把 `manager.log` 发给我们 |

日志在 `%LOCALAPPDATA%\cc-haha-skin\logs\`：`install.log` 是安装过程，`manager.log` 是换肤器运行时的记录。平时的日志只记启动、换主题、导入这些事，没有你的会话内容（加了 `--trace` 才会记下全部通信，只在排查时用）。

cc-haha 版本不是 0.7.3、0.7.4、0.7.5、0.7.8、0.7.9、0.8.0 或 0.9.0 时，主题面板里会提示“这个 cc-haha 版本还没核对过，背景效果可能不完整；颜色不受影响”。cc-haha 改了页面结构的话，背景透出的位置可能不对，这时选“原版 cc-haha”就行，并告诉我们版本号。

## macOS 和 Linux

可以使用用户级安装脚本（无需 `sudo`，不改动 cc-haha 安装目录，不联网；目前已完成静态与打包检查，macOS 真机尚未实测）：

```bash
# 从源码或解压 cc-haha-skin-unix-v<版本>.zip 后运行：
bash apps/manager/unix/install.sh
# 若 cc-haha 安装在自定义路径，可用 --app 指定：
bash apps/manager/unix/install.sh --app "/path/to/claude-code-desktop"
# 卸载（默认保留已导入的主题，加 --purge 一并清除）：
bash apps/manager/unix/uninstall.sh
```

也可以直接从命令行运行（需要本仓库的文件），借用 cc-haha 自带的运行环境：

```bash
# Linux（官方 .deb）
ELECTRON_RUN_AS_NODE=1 "/opt/Claude Code Haha/claude-code-desktop" apps/manager/src/run.ts

# macOS（没有测过）
ELECTRON_RUN_AS_NODE=1 "/Applications/Claude Code Haha.app/Contents/MacOS/Claude Code Haha" apps/manager/src/run.ts
```

或者用 Node.js 22.18 以上：`node apps/manager/src/main.ts --app <cc-haha 的可执行文件>`。

选项：`--app <路径>` 指定 cc-haha；`--data-dir <文件夹>` 换数据位置；`--trace` 把通信全部写进日志（排查用）；`--` 之后的参数原样交给 cc-haha。

数据位置：Windows `%LOCALAPPDATA%\cc-haha-skin`，macOS `~/Library/Application Support/cc-haha-skin`，Linux `~/.local/share/cc-haha-skin`。里面是 `themes/`（导入的主题包，原样保存，每次加载都重新检查）、`settings.json`（选的是哪个主题、每个主题的微调、按时间切换的设置、放进 cc-haha 的桌宠）和 `logs/`。

## 它是怎么做的

1. 换肤器启动 cc-haha 时加上 `--remote-debugging-pipe`。这是 Chromium 的调试协议，但走的是**两条只有换肤器和这个 cc-haha 进程持有的管道**（继承的文件句柄），不开任何网络端口，同一台电脑上的其他程序连不进来。不用 `--remote-debugging-port`。
2. cc-haha 每开一个窗口，换肤器在它里面放一段脚本（`src/renderer.js`）。脚本运行在单独的**隔离环境**里：和 cc-haha 自己的脚本共用页面，但互相看不到对方的变量和函数；和换肤器通信的入口也只在这个隔离环境里有。
3. 主题的样式由引擎（`packages/engine/src/skin.ts`、`style.ts`）用**校验过的数值**生成：颜色只能是固定格式的值，气泡样式、动效种类、挂件位置都只能从固定的几种里选，主题包里不能带 CSS 或脚本。背景图和挂件以图片字节送进页面，用本地 blob 地址显示，不访问网络。动效画在一块不接收鼠标的画布上（引擎 `ambient.ts`），默认每秒最多 30 帧（可在“我的微调”按主题开启 60 帧流畅动效）、最多 180 个粒子。
4. 页面发回来的消息（选主题、导入、删除）逐条按固定格式检查（`parsePageMessage`）；导入的包和网站用同一套规则检查（大小、文件、校验和、每个值），最大 32 MB。
5. 背景从侧栏、新会话页和对话两侧透出来；有文字的地方留一层足够不透明的底，并按图片实际像素保证对比度——和网站、工坊里看到的、检查的是同一套数（`skinRegions`）。
6. 关掉 cc-haha，管道断开，换肤器退出；换肤器退出时管道关闭，cc-haha 也会正常退出。

只用 cc-haha 已有的东西：它的运行环境（`ELECTRON_RUN_AS_NODE`）、它的颜色变量和页面上的 `data-testid` 标记（`CC_HAHA_PARTS`）。安装脚本会先检查 cc-haha 有没有关掉“作为 Node 运行”这个开关；关掉了就不装，并说明原因。

## 文件

```
windows/bootstrap.ts Windows 稳定启动入口（安装成 start.ts，先装排队更新）
src/run.ts          程序入口（bootstrap 在独立进程调用，避免新旧模块缓存混用）
src/updates.ts      检查、下载、偏好与本地程序包确认
src/update-source.ts 固定 GitHub Release 源及可选已有 gh 登录
src/update-package.ts 程序包清单、路径、版本和哈希校验
src/update-install.ts 暂存、启动替换、备份和失败恢复
src/main.ts         命令行：找 cc-haha、协议 URI 解析与入队、单实例锁、日志、退出码
src/protocol.ts     cc-haha-skin:// 协议校验、收件箱队列、同源限时限量下载与 SHA-256 核对
src/manager.ts      启动 cc-haha、调试管道、给每个窗口放脚本、处理消息与收件箱监听
src/cdp.ts          管道上的调试协议（以 NUL 分隔的 JSON）
src/library.ts      主题库：官方主题、导入、删除、当前主题、微调、按时间切换、桌宠
src/locate.ts       在 Windows / macOS / Linux 上找 cc-haha
src/renderer.js     cc-haha 窗口里的部分：样式、动效画布、挂件、“主题”按钮和面板
windows/            安装、卸载脚本和启动程序（C#，由 Windows 自带的编译器编译）
test/               单元测试、真 cc-haha 上的端到端测试、截图
```

## 打包安装程序与网页内置包同步铁律

`npm run pack:windows -- --version 0.1.0` 在 `dist/windows/` 生成 `cc-haha-skin-Setup-v0.1.0.exe`（需要 NSIS：`apt install nsis` 或 `choco install nsis`）和 `cc-haha-skin-windows-v0.1.0.zip`，各带 `.sha256`；`npm run pack:unix -- --version 0.1.0` 生成 `cc-haha-skin-unix-v0.1.0.zip`。两者装的都是 `install.ps1` / `install.sh` 复制的那批文件（清单在 `scripts/pack-windows.mjs` 的 `PAYLOAD` 与 `scripts/pack-unix.mjs` 的 `UNIX_PAYLOAD`，有测试对照校验）。安装程序的脚本是 `windows/installer/setup.nsi`，全套多端图标（`installer/icon.ico`、`windows/cc-haha-skin.ico`、`unix/cc-haha-skin.png`、`apps/web/assets/installer-icon.png`）统一由 `icon.svg` 生成（`node scripts/pack-windows.mjs --icon`）。

> **重要同步铁律**：`npm run build`（`scripts/build-site.mjs`）会自动调用 `scripts/sync-downloads.mjs`，将最新 Windows `.exe` / `.zip`、macOS/Linux `.zip`、`.sha256` 与 `manifest.json` 写入 `dist/site/downloads/` 供网页直接下载。**今后只要改动换肤器代码、主题引擎、官方主题、安装脚本或图标，发版时必须同步重新构建并部署网页（替换线上 `/downloads/`）及 GitHub Releases**，完整步骤见 [发布与网页内置安装包同步清单](../../docs/release-checklist.md)。

在 GitHub 上发布一个 Release 时，`.github/workflows/windows-installer.yml` 会自动构建这两个文件并附加到这个 Release；也可以在 Actions 里手动运行，只生成可下载的构建产物。

## 测试

桌面新外观见[部件与外观](../../docs/desktop-presentation.md)：主题搜索/收藏/最近使用、独立外观页、原创花边与材质、阅读排版、聊天背景及受校验的部件 CSS。所有个人选择仍保存在换肤器自己的目录里。

```bash
npm test                                   # 包括换肤器的单元测试和 Windows 文件检查
PWSH=/path/to/pwsh npm test                # 再用 PowerShell 7 解析安装脚本、编译启动程序
CC_HAHA_APP="/opt/Claude Code Haha/claude-code-desktop" DISPLAY=:99 \
  node --test --experimental-strip-types apps/manager/test/e2e.test.ts   # 真 cc-haha 上走一遍
CC_HAHA_APP=... DISPLAY=:99 node --experimental-strip-types apps/manager/test/screenshots.ts   # 重拍 docs/images/manager-*.webp
```

端到端测试用临时的 `HOME`、`CLAUDE_CONFIG_DIR` 和 `--user-data-dir`，不碰你自己的 cc-haha 数据：打开 cc-haha，检查按钮和面板、换主题、刷新后还在、导入好的和坏的主题包、删除、原版、打开文件夹、Esc 关面板、动效和挂件（含“减少动态效果”时停下）、代码颜色和气泡、悬停预览、微调和恢复、放进桌宠、快捷键、按时间切换、关掉后 cc-haha 正常退出。

## 许可

MIT。换肤器不包含、也不分发 cc-haha 的任何文件；它启动的是你自己安装的 cc-haha。本项目是社区项目，不是 cc-haha 官方出品。
