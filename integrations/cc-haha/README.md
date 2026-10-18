# cc-haha 原生自定义主题（原型补丁）

`0001-custom-themes.patch` 让 cc-haha 桌面端能导入主题包（`.zip`）并立刻生效。它是给上游讨论用的**原型**，还没有提交给 cc-haha，也不代表 cc-haha 官方的计划。

> **只想给 cc-haha 换主题？** 用[换肤器](../../apps/manager/)就行：它用原版 cc-haha 打开，不用构建、不改 cc-haha。这里的补丁是给 cc-haha 的提议和给开发者的试用，补丁只认颜色变量和一张背景图，换肤器的新外观（各区域的透出程度、毛玻璃、文字后面的底）它没有。

> 非官方修改。补丁修改的是 cc-haha 的源码，其中的上下文行来自 cc-haha：
>
> ```text
> Based on cc-haha: https://github.com/NanmiCoder/cc-haha
> Copyright (c) 2026 cc-haha
> ```
>
> cc-haha v0.7.3 的许可全文见 [LICENSE-cc-haha.txt](LICENSE-cc-haha.txt)。补丁做的实质修改：新增“导入自定义主题”（主进程校验并保存主题包、5 个 IPC 通道、设置 → 通用里的管理界面、`globals.css` 里一层只认 `--cc-*` 颜色变量和背景图的样式）。

## 基于哪个版本

| 项 | 值 |
| --- | --- |
| 仓库 | https://github.com/NanmiCoder/cc-haha |
| 基线 | v0.7.3，提交 `d83a1891c0077c78cfcf7ab7dd73efcdf9ca413c` |
| 改动 | 20 个文件，新增 1660 行，不删除已有代码，不加依赖 |

补丁最早写在 `0894dc8`（v0.7.1 之后）上。到 v0.7.3 为止，它改到的文件上游只多了几行翻译和一段无关的样式，补丁内容没变，只是行号跟着更新了。

## 在 Windows 上试（一键）

在仓库根目录双击 **`try-cc-haha.cmd`**。它会：

1. 下载固定版本的 Bun（约 40 MB，校验 SHA-256）；电脑上没有 Node.js 22.18 以上时，再下载一份便携版 Node.js（按 nodejs.org 公布的校验和核对）。都放在工作文件夹里，不安装、不改系统设置。
2. 从 GitHub 取 cc-haha v0.7.3 的源码（只下这一个版本），打上补丁。
3. 安装 cc-haha 的依赖（第一次要下载 1–2 GB）。下载失败时会问你要不要换国内镜像。
4. 跑补丁自带的测试和 cc-haha 主进程的类型检查。
5. 构建一个不用安装的试用版（十几分钟）。
6. 生成本仓库的主题包，另外放一个故意做坏的包，用来确认坏包会被拒绝。
7. 打开试用版。

**不会碰你平时用的 cc-haha。** 试用版的会话、设置和导入的主题都在工作文件夹的 `sandbox\claude-config` 里（通过 `CLAUDE_CONFIG_DIR`），窗口和界面数据在 `sandbox\electron-data` 里（通过 Electron 的 `--user-data-dir`）。试用版去掉了自动更新，图标是 Electron 的默认图标，和正式版一眼能分开。

**工作文件夹** 默认是本仓库所在盘的 `\cc-haha-try`（比如仓库在 F 盘，就是 `F:\cc-haha-try`），大约占 6–8 GB。不想要了，退出试用版后整个删掉即可。

**再次双击** 会跳过已经做完的步骤，直接打开试用版。补丁更新后会自动重新打补丁、安装和构建。

打开后照工作文件夹里的 **`CHECKLIST.txt`** 走一遍：导入 → 生效 → 切换明暗 → 重启后还在 → 换回内置 → 导入坏包被拒 → 删除。截图和 `report.txt` 是这一步的实测证据。

| 选项 | 作用 |
| --- | --- |
| `--dir <文件夹>` | 工作文件夹放别处 |
| `--from <文件夹>` | 从你电脑上已有的 cc-haha 仓库取源码（只读取，不改动那个文件夹） |
| `--mirror` | 一开始就用国内镜像 |
| `--rebuild` | 重新安装依赖并构建 |
| `--skip-checks` | 跳过测试和类型检查 |
| `--no-open` | 构建完不打开 |

在命令行里用：`try-cc-haha.cmd --mirror`。

需要：Windows 10 1803 以上（x64）、[Git](https://git-scm.com/download/win)、能连上 GitHub 和 npm 镜像的网络。脚本会自动使用 Windows 的系统代理设置。

上游自己的 Windows 构建脚本要求先装 Visual Studio C++ 构建工具；这里不需要，因为用到的原生模块都有预编译版本，打包时也不对 `.exe` 做签名和改写。这是读源码得出的判断，还没在真实 Windows 上跑过（脚本逻辑有 22 个模拟测试，见 `scripts/test/try-cc-haha.test.mjs`）。

## 手动试（macOS、Linux 或想自己控制每一步）

```bash
git clone https://github.com/NanmiCoder/cc-haha.git
cd cc-haha
git checkout d83a1891c0077c78cfcf7ab7dd73efcdf9ca413c
git apply /path/to/cc-haha-skin/integrations/cc-haha/0001-custom-themes.patch
cd desktop
bun install
bun test electron/services/customThemes.test.ts
bunx vitest run src/lib/customThemes/contract.test.ts
```

然后按 cc-haha 自己的说明构建或启动桌面端，在 设置 → 通用 → 自定义主题 里导入 `.zip`。在本仓库运行 `npm run build` 后，`dist/site/packs/` 里有每个官方主题打好的包。

试的时候建议设 `CLAUDE_CONFIG_DIR` 指向一个空文件夹，并给 Electron 加 `--user-data-dir=<另一个空文件夹>`，免得动到平时的数据。

## 它做了什么

照着 cc-haha 现有的“自定义桌宠”写法实现，没有引入新依赖：

- **主进程**（`desktop/electron/services/customThemes.ts`）：读取 `.zip`，拒绝链接、不安全路径、加密或超大文件；核对 `manifest.json` 里的大小和 SHA-256；把颜色逐个校验后存到 `~/.claude/cc-haha/themes/<id>/`。先写到临时目录，校验通过再改名，导入一半失败不会留下坏主题。
- **IPC**：新增 `themesList / themesImport / themesRead / themesRemove / themesOpenFolder`，参数都有校验器。导入只走原生文件对话框，界面进程不能传路径。
- **界面**（`desktop/src/features/customThemes/`）：设置页里列出、导入、应用、删除主题；应用后在下次启动前就从缓存恢复，避免闪一下默认色。
- **样式**：主题只改 61 个 `--cc-*` 颜色变量和一张背景图；背景相关的结构规则写在 `globals.css` 里，主题包本身不能带任意 CSS。
- **5 种界面语言**各加 27 条文案。

### 背景图实际怎么透出来

装上带背景图的主题后，cc-haha 里是这样的（2026-10-15 在官方 v0.7.3 上核对过）：

| 区域 | 用的变量 | 透明度 |
| --- | --- | --- |
| 侧栏、顶部标签栏 | `--color-surface-sidebar` | 主题的“侧栏”值 |
| 主区域（起始页和对话页整片） | `--color-background`、`--color-surface` | 主题的“阅读面”值 |
| 输入框、弹出层 | 各自的不透明变量 | 不透明 |

主区域是**整片同一个透明度**。网站和工坊的预览按这张表画，工坊的“背景上文字可读性”也按这两个透明度测。“对话列两边更透”这类分区域的效果，要等 cc-haha 给页面区域加上稳定标记才能做到。

## 测试结果

2026-10-15，Linux，Bun 1.4.3，v0.7.3 打补丁后（没有装 cc-haha 的依赖，所以没跑 Vitest、eslint、tsc 和构建）：

- `customThemes.test.ts` 20 项、`contract.test.ts` 5 项通过；连同 cc-haha 原有的 IPC 和桌宠测试一起跑，99 项通过。
- 本仓库的 5 个官方主题包能经补丁的主进程服务导入；`try-cc-haha` 生成的坏包被拒绝，错误是 `checksum-mismatch`，不留下任何文件。
- 用官方 v0.7.3 Linux 安装包启动 cc-haha，把补丁生成的样式注入进去截图核对（不是从补丁源码构建出来的）。

2026-10-14 在 `0894dc8` 上：网站生成的 14 个主题包和一个工坊导出包全部导入、重启后列出、读回的 61 个颜色和网站上显示的逐个相同。

还差：在真实 Windows 上从补丁源码构建并实测（就是上面的一键脚本要做的事）；macOS 没有测试环境。

## 许可

- **补丁本身**是本项目写的代码，按本仓库的 MIT 提供。
- **cc-haha 从 2026-10-15 起改用 cc-haha Community Source License 1.0**（提交 `755a18e` 之前的版本仍是 MIT）。v0.7.3 是新许可下的版本。打上补丁构建出来的是 cc-haha 的修改版，适用它的许可：
  - 自己构建、自己用：允许。
  - 把构建好的修改版发给别人：只能免费、非商业，要附上它的许可证和 `Based on cc-haha` 署名，并标明是非官方修改版、说明改了什么。
  - 本项目不分发修改版的 cc-haha，`try-cc-haha.cmd` 只在你自己的电脑上构建。
- 补丁文件里有 cc-haha 的源码片段（上下文行），所以本目录按它的要求附上许可全文（`LICENSE-cc-haha.txt`）和来源署名，并标明是非官方修改。
- 如果补丁提交给 cc-haha，上游要求贡献者说明新代码按什么许可提供，到时由提交的人在 PR 里写明。

以上是对条款的理解，不是法律意见；以 cc-haha 仓库里的 `LICENSE` 为准。

## 已知限制

- 背景图整个窗口共用一张，主区域整片一个透明度（见上表）。分区域的背景和样式，需要 cc-haha 先给页面加上稳定的区域标记，见 [ROADMAP](../../ROADMAP.md)。
- 只在 Linux 上实际跑过；Windows 有一键脚本待实测，macOS 还没测。
- 浏览器版（H5）只做了接口占位，导入功能只在桌面端可用。
- 合并与否由 cc-haha 维护者决定。在那之前，主题包也能在 cc-haha-skin 主题工坊里预览和导出到其他软件。

## 和本仓库的关系

`packages/engine/src/contract.ts` 是补丁里 `desktop/src/lib/customThemes/contract.ts` 的同一份规则（颜色变量清单、取值格式、背景设置）。两边要一起改；`packages/engine/test/fixtures/cc-haha-builtin-palettes.json` 记录了 `0894dc8` 里六套内置配色（当时是 MIT），用来发现 cc-haha 增删变量。
