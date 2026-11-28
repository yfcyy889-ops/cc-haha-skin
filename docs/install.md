# 安装与使用

> 线上站点 [https://cc-haha-skin.com](https://cc-haha-skin.com) 已正式上线，桌面换肤器最新版本为 `v0.1.12`（官网直连下载与 GitHub Releases 产物逐字节同 SHA-256）。既可直接在线使用，也可按下方步骤在本机运行或安装桌面换肤器与内置本地 MCP。

## 做一个主题

1. 直接打开在线工坊 [https://cc-haha-skin.com/studio/](https://cc-haha-skin.com/studio/)（或在本地克隆仓库并安装 Node.js 22.18+ 后运行 `npm run site`，访问 `http://127.0.0.1:5175/studio/`）。
2. 放一张图、选一套官方主题、用内置五合一 AI 提示词生成素材，或选一种程序图案背景；也可以在主题库里挑一个允许改作的主题，点“以此制作”。选一套配色，按需要调构图、阅读面、边框花纹、动效、挂件与桌宠。
3. 看可读性检查，有不通过的就点“一键提高可读性”。
4. 在“导出”里填名字和作者，选好许可，下载 `.zip`。

编辑中的草稿会自动保存在这个浏览器里，可以同时有好几份，在工坊右上角的“草稿”里切换。之后也可以在工坊里打开导出的 `.zip` 接着改，或者复制主题码分享配色。

## 找一个现成的主题

直接访问 [https://cc-haha-skin.com/themes/](https://cc-haha-skin.com/themes/)（本地预览为 `http://127.0.0.1:5175/themes/`）浏览 23 套官方主题与社区作品。点开一个主题能看到它套在 cc-haha 界面上的样子、许可和改作关系，可下载 `.zip`，或在装好换肤器后点击 **“装进 cc-haha”** 通过 `cc-haha-skin://` 协议一键传入换肤器确认安装。

## 投稿

在 [https://cc-haha-skin.com](https://cc-haha-skin.com) 登录账号（支持邮箱密码、Google、GitHub、X，以当前站点开通为准；邮箱账号需先完成验证）即可在工坊“导出 → 投稿到主题库”提交作品。

想在自己电脑上离线试完整流程，运行 `npm run dev`（不是 `npm run site`），打开 `http://127.0.0.1:5175`，右上角“登录”用开发模式登录（名字填 `admin` 即审核员）。正式部署与自托管步骤见 [apps/api/README.md](../apps/api/README.md)。

## 装进 cc-haha（换肤器与内置本地 MCP）

主题由换肤器装进 cc-haha。换肤器用你电脑上原版的 cc-haha 打开它，把主题放进窗口，并在左下角加一个“主题”按钮；cc-haha 的程序文件、设置和会话都不动。安装换肤器还会同步在用户目录生成免 Node.js 的本地 MCP 启动器（`cc-haha-skin-mcp`），方便 cc-haha、Claude Code、Codex、Cursor、Antigravity 等 AI 助手直接本地制包与安装，详见 [apps/mcp/README.md](../apps/mcp/README.md)。

### Windows

1. 在 [官网下载页](https://cc-haha-skin.com/help/#install) 或 [GitHub Releases](https://github.com/yfcyy889-ops/cc-haha-skin/releases) 下载 `cc-haha-skin-Setup-v0.1.12.exe` 并双击运行（也可下载同一页的绿色版 `cc-haha-skin-windows-v0.1.12.zip`，解压后双击 `cc-haha-skin-setup.cmd`）。
2. Windows 可能显示“Windows 已保护你的电脑”：安装程序暂未购买商业代码签名，核对 SHA-256 后点“更多信息” → “仍要运行”。
3. 安装会自动找到你装的 cc-haha（找不到时让你自己选 `Claude Code Haha.exe`），在桌面和开始菜单放一个 **“cc-haha（主题版）”**，为当前用户注册 `cc-haha-skin://` 一键安装协议，并生成 `%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd` 本地 MCP 启动器。不联网、不下载、不需要管理员权限。装好后解压出来的文件夹可以删掉。
4. 先完全退出正在运行的 cc-haha（包括任务栏右下角托盘里的图标），再点“cc-haha（主题版）”。
5. 点左下角“主题”（或按 `Alt+Shift+T`）：选一个官方主题、“导入主题包…”选下载的 `.zip`，或在官网主题页直接点 **“装进 cc-haha”** 并在换肤器确认卡片点击“安装并启用”。下次打开还是这个主题。

cc-haha 设置里的浅色 / 深色照常有效。出了问题，启动程序会弹窗说明原因；日志在 `%LOCALAPPDATA%\cc-haha-skin\logs\`。详见 [换肤器说明](../apps/manager/README.md)。

### macOS 和 Linux

已提供用户级安装脚本 `apps/manager/unix/install.sh`（无需 `sudo`、不改原版 cc-haha 文件、不联网，并在 `~/.local/bin/cc-haha-skin-mcp` 生成免 Node.js 的本地 MCP 启动器；Linux 已完成核心流程实测，macOS 真机待实测）：

```bash
# 下载并解压 cc-haha-skin-unix-v0.1.12.zip，或在仓库根目录执行：
bash apps/manager/unix/install.sh
# 自定义 cc-haha 路径：
bash apps/manager/unix/install.sh --app "/path/to/claude-code-desktop"
# 卸载（默认保留已导入主题，加 --purge 全部清除）：
bash apps/manager/unix/uninstall.sh
```

也可以直接从命令行运行，详见 [换肤器说明](../apps/manager/README.md#macos-和-linux)。

### cc-haha 原生支持（提议）

我们也给 cc-haha 准备了一份原生支持自定义主题的提议，原型补丁在 [integrations/cc-haha](../integrations/cc-haha/)。开发者可以在 Windows 上双击 `try-cc-haha.cmd` 构建一个带这个功能的试用版（第一次要下载 1–2 GB、构建十几分钟）。如果 cc-haha 接受了，以后不用换肤器也能导入主题。

## 导出到其他软件（实验）

工坊的“导出”里可以把同一套配色导出为：

- VS Code 颜色主题
- Windows Terminal 配色
- Ghostty 配色

这些导出还在实验阶段，效果可能和 cc-haha 里不完全一样。

## 恢复原样

- 在“主题”里选“原版 cc-haha”；或者直接用平时的 cc-haha 图标打开，那就是原版。
- 不想要换肤器了：开始菜单 → cc-haha-skin → **卸载换肤器**。它删掉快捷方式和换肤器的程序，并问你要不要保留导入的主题（在 `%LOCALAPPDATA%\cc-haha-skin\themes`）。cc-haha 本身不受影响。
