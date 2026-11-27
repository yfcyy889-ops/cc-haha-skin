# cc-haha-skin 本地 MCP 教学手册

面向 **cc-haha、Claude Code、OpenAI Codex、Cursor、Antigravity、OpenCode** 等所有支持 `stdio` MCP（或本地终端命令）的 AI 助手：
- **让 AI 帮你装皮肤站**：一句话让 AI 自动下载并安装桌面换肤器、配好本地 MCP。
- **让 AI 用 MCP 做皮肤、体检并换肤**：全程在你自己电脑上生成素材提示词、取色抠底、打包 `.zip`、跑 54 项可读性体检并直接装进 `cc-haha`。

## 核心安全边界

- **100% 本地运行（stdio）**：不开网络端口，不向任何网站上传你的图片或第三方生图 API Key。
- **免 Node.js 即开即用**：`v0.1.9` 起，Windows 与 Unix 换肤器安装包已内置 `cc-haha-skin-mcp` 启动器，直接复用本机 `cc-haha` 自带的 Electron 运行时；克隆源码运行则零 npm 依赖，只需 Node.js ≥ 22.18（若本机有 Python Pillow，还会自动开启 16:10 智能裁切、OKLCH 取色与装饰/边框纯白一键抠底）。
- **绝不修改原版 `cc-haha`**：安装工具仅将通过安全校验的 `.zip` 原子写入 `cc-haha-skin` 换肤器自己的主题库目录，随时可切回原版。

---

## 第一部分：让 AI 帮你一键安装换肤器与 MCP

如果你懒得自己手动找安装包或写配置，直接把下面这句话发给 **cc-haha、Claude Code、OpenAI Codex、Cursor 或 Antigravity** 等具备终端能力的 AI 助手：

```text
帮我安装 cc-haha-skin 桌面换肤器并接入它的本地 MCP：
1. 从 https://cc-haha-skin.com/help/#install 或 https://github.com/yfcyy889-ops/cc-haha-skin/releases 获取适合我系统的最新版安装包（只做用户级安装，不要修改原版 cc-haha）。
2. 安装完成后，把生成的本地 MCP 启动器（Windows 为 %LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd，macOS/Linux 为 ~/.local/bin/cc-haha-skin-mcp）配置到你当前使用的 AI 客户端里。
3. 最后调用 list_local_themes 验证 MCP 连接正常。
```

---

## 第二部分：各主流 AI 客户端接入方式

### 方式 A：使用换肤器自带启动器（推荐 · 免装 Node.js）

安装 `v0.1.9` 或更高版本的桌面换肤器后，启动器默认位于：
- **Windows**：`%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd`
- **macOS / Linux**：`~/.local/bin/cc-haha-skin-mcp`

#### 1. Claude Code / cc-haha

```bash
# Windows
claude mcp add cc-haha-skin -- "%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd"

# macOS / Linux
claude mcp add cc-haha-skin -- "$HOME/.local/bin/cc-haha-skin-mcp"
```

也可以在 **cc-haha** 桌面端左侧 **「技能·连接器」** 里新增一个 `stdio` MCP，命令填入上述启动器绝对路径即可。

#### 2. OpenAI Codex CLI

```bash
# Windows
codex mcp add cc-haha-skin -- "%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd"

# macOS / Linux
codex mcp add cc-haha-skin -- "$HOME/.local/bin/cc-haha-skin-mcp"
```

或者手动写入 `~/.codex/config.toml`（把 `<你的用户名>` 换成实际系统用户名）：

```toml
# Windows 示例
[mcp_servers.cc-haha-skin]
command = "C:/Users/<你的用户名>/AppData/Local/cc-haha-skin/cc-haha-skin-mcp.cmd"

# macOS / Linux 示例
# [mcp_servers.cc-haha-skin]
# command = "/home/<你的用户名>/.local/bin/cc-haha-skin-mcp"
```

#### 3. Cursor / Antigravity / OpenCode / 其他通用 MCP 客户端

在客户端的 MCP JSON 配置文件中加入（Windows 请填展开后的绝对路径，不要写未展开的 `%LOCALAPPDATA%`）：

```json
{
  "mcpServers": {
    "cc-haha-skin": {
      "command": "C:/Users/<你的用户名>/AppData/Local/cc-haha-skin/cc-haha-skin-mcp.cmd",
      "args": []
    }
  }
}
```

### 方式 B：从开源仓库源码运行（开发者模式 · Node.js ≥ 22.18）

```bash
# Claude Code
claude mcp add cc-haha-skin -- node "/绝对路径/cc-haha-skin/apps/mcp/src/cli.ts"

# OpenAI Codex
codex mcp add cc-haha-skin -- node "/绝对路径/cc-haha-skin/apps/mcp/src/cli.ts"
```

可选参数与环境变量：
- `--data-dir <path>` 或 `CC_HAHA_SKIN_HOME`：覆盖本地换肤器数据目录（默认使用系统标准 `cc-haha-skin` 目录）。
- `--official-dir <path>` 或 `CC_HAHA_SKIN_OFFICIAL_DIR`：指定只读官方主题目录（默认自动读取安装目录或仓库 `themes/`）。
- `CC_HAHA_PYTHON`：可选指定带有 `Pillow` 的 Python 可执行路径，用于自动 16:10 裁切、OKLCH 取色与纯白底抠空。

---

## 第三部分：保姆级实战教学（可直接复制对 AI 说）

### 场景 1：从零制作一套带图、边框、粒子与挂件的完整皮肤

连上 MCP 后，按顺序对 AI 说四句话就行（也可以直接触发内置快捷提示词 `create-theme-workflow`）：

1. **查样式 & 生成 5 类素材生图提示词**（触发 `list_design_options` + `get_asset_prompt`）
   > “我想做一套**深色雨夜霓虹咖啡馆**主题。先帮我看看有哪些适合的边框花纹和粒子，再用 `get_asset_prompt` 生成一张 16:10 背景图、一个雨滴粒子和一个小猫咖啡杯挂件的构图安全提示词。”
   - 把 AI 给出的中/英文提示词复制到你顺手的绘图工具（如豆包、即梦、Midjourney、ChatGPT、Gemini 等；若当前 AI 助手自带生图工具也可直接生图），保存成 PNG/JPG/WebP。
2. **本地自动取色、抠底并封装 `.zip`**（触发 `build_theme_pack`）
   > “图我已经存在 `D:/skins/cafe-bg.png` 和 `D:/skins/cafe-cup.png` 了。调用 `build_theme_pack` 帮我打包一套叫《雨夜咖啡馆》的主题，自动从背景图取色、把挂件的白底抠透明、去掉 EXIF，配上细雨粒子和星图边框，导出到 `D:/skins/rain-cafe.zip`。”
3. **跑 54 项可读性与安全体检并自动修复**（触发 `audit_theme_pack` → 必要时 `repair_theme_pack`）
   > “帮我用 `audit_theme_pack` 体检 `D:/skins/rain-cafe.zip`。如果有浅色或深色文字对比度不达标的项，直接用 `repair_theme_pack` 修好重新打包。”
4. **一键装进本地 cc-haha 并启用**（触发 `install_theme_pack`）
   > “把体检通过的主题包用 `install_theme_pack` 装进我的本机 `cc-haha-skin` 主题库并设为当前默认主题。”
   - 之后打开桌面上的 **「cc-haha（主题版）」** 就能直接看到新皮肤；想分享到在线社区，把 `.zip` 拖进 [https://cc-haha-skin.com/studio/](https://cc-haha-skin.com/studio/) 即可投稿。

### 场景 2：零图片快速做一套极简护眼皮肤

> “不用图片，帮我按 `moss` 或墨石护眼风格用 `build_theme_pack` 做一套低对比暖绿护眼纯色主题，开启代码高亮配色并保证 54 项可读性全绿，直接装进本地 cc-haha。”

### 场景 3：让 AI 帮你管理本地皮肤库 & 导入网上下载的 `.zip`

- 查看本机已装主题（触发 `list_local_themes`）：
  > “帮我列一下本机 cc-haha-skin 里已经装了哪些官方和自定义主题，当前用的是哪一套？”
- 体检并安全导入社区下载的 `.zip`（触发 `audit_theme_pack` + `install_theme_pack`）：
  > “先帮我体检 `~/Downloads/someone-theme.zip` 安不安全、可读性过不过关，没问题就直接装进我的 cc-haha 换肤器。”

---

## 第四部分：7 个内置工具、资源与快捷提示速查

| 工具名 | 作用 | 是否写入本地 |
| :--- | :--- | :--- |
| `get_asset_prompt` | 生成 5 类素材（背景图 / 九宫格边框 / 动态粒子 / 挂件 / 桌宠）的中英文构图安全提示词 | 只读 |
| `list_design_options` | 查询全部 16 套内置边饰（含 `origami` 纸窗折鹤）、21 种动效、8 套氛围套装、12 套界面风格、预设与许可 | 只读 |
| `build_theme_pack` | 从本地图片或纯色参数自动取色、白底抠图、去 EXIF、生成 61 个颜色变量并打出 SHA-256 校验的 `.zip` | 写出 `.zip` |
| `audit_theme_pack` | 离线校验任意 `.zip` 或主题目录的完整性、素材安全与浅/深色全部可读性规则（最高 54 项） | 只读 |
| `repair_theme_pack` | 自动修复对比度不达标的可读性配色并输出新版本 `.zip`（默认尊重 `personal`/`reserved` 禁改作许可） | 写出新 `.zip` |
| `list_local_themes` | 查看本机 `cc-haha-skin` 主题库里的全部官方与已导入主题及当前启用项 | 只读 |
| `install_theme_pack` | 原子校验并导入 `.zip` 到本机 `cc-haha-skin` 主题库（默认仅导入；`activate: true` 时设为当前主题） | 写入主题库 |

### 只读资源（Resources）与快捷工作流（Prompts）

- **Resources**：`cchaha://catalog/ornaments`、`cchaha://catalog/effects`、`cchaha://catalog/profiles`、`cchaha://library/themes`
- **Prompts**：`create-theme-workflow`（引导 AI 走完做皮肤全流程）、`generate-asset-prompt`（生成单类素材提示词）

## 常见问题排查

- **连接超时或提示找不到启动器**：确认已经安装了 `v0.1.9` 及以上版本的换肤器；在 JSON / TOML 配置中请把 `%LOCALAPPDATA%` 或 `~` 展开为完整绝对路径。
- **提示未检测到 Pillow**：不影响纯色主题与基础打包；安装 `pip install pillow`（或设置 `CC_HAHA_PYTHON`）即可解锁自动 16:10 裁切、OKLCH 图片取色和白底一键抠图。
- **导入后 cc-haha 窗口没立刻变**：若装包时 cc-haha 正在运行，在左下角 **「主题」** 面板里点一下新主题，或完全退出（含托盘图标）后重新打开 **「cc-haha（主题版）」** 即可生效。
