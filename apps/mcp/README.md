# cc-haha-skin 本地 MCP Server

面向 **Claude Code / cc-haha / Cursor / Antigravity** 等支持 MCP 的客户端，让你在对话里直接用自然语言制作、体检、修复并安装 `cc-haha` 皮肤主题包。

## 核心安全边界

- **100% 本地运行（stdio）**：不启动任何公网服务，不向任何网站上传你的图片或第三方生图 API Key。
- **零第三方 npm 运行依赖**：直接复用本仓库的 `packages/engine` 与 `apps/manager`，需要 Node.js ≥ 22.18（若本机装有 Python Pillow，还会自动开启 16:10 裁切、OKLCH 智能取色与装饰图/九宫格边框纯白自动抠底）。
- **绝不修改原版 `cc-haha`**：安装工具仅将校验通过的 `.zip` 原子写入 `cc-haha-skin` 换肤器自己的主题库目录。

---

## 快速接入

### 1. Claude Code / cc-haha CLI 一行添加

```bash
claude mcp add cc-haha-skin -- node "/绝对路径/cc-haha-skin/apps/mcp/src/cli.ts"
```

### 2. 通用 MCP JSON 配置（Claude Code / Cursor / Antigravity）

```json
{
  "mcpServers": {
    "cc-haha-skin": {
      "command": "node",
      "args": ["F:/你的路径/cc-haha-skin/apps/mcp/src/cli.ts"]
    }
  }
}
```

可选参数与环境变量：
- `--data-dir <path>` 或 `CC_HAHA_SKIN_HOME`：覆盖本地换肤器数据目录（默认使用系统标准 `cc-haha-skin` 目录）。
- `--official-dir <path>` 或 `CC_HAHA_SKIN_OFFICIAL_DIR`：指定只读官方主题目录（默认自动读取仓库 `themes/`）。
- `CC_HAHA_PYTHON`：可选指定带有 `Pillow` 的 Python 可执行路径，用于自动 16:10 裁切与纯白底抠空。

---

## 提供的工具（7 个）

| 工具名 | 作用 | 是否写入本地 |
| :--- | :--- | :--- |
| `get_asset_prompt` | 生成 5 类素材（背景图 / 九宫格边框 / 动态粒子 / 挂件 / 桌宠）的中英文构图安全提示词 | 只读 |
| `list_design_options` | 查询全部 16 套内置边饰（含 `origami` 纸窗折鹤）、12 套界面风格、粒子、预设与许可 | 只读 |
| `build_theme_pack` | 从本地图片或纯色参数自动取色、抠底、生成 61 个颜色变量、过 54 项可读性校验并打出 `.zip` | 写出 `.zip` |
| `audit_theme_pack` | 校验任意 `.zip` 或主题目录的清单 SHA-256、素材规范与浅/深色全部可读性规则 | 只读 |
| `repair_theme_pack` | 自动修复不达标的可读性配色并输出新版本 `.zip`（默认尊重 `personal`/`reserved` 禁改作许可） | 写出新 `.zip` |
| `list_local_themes` | 查看本机 `cc-haha-skin` 主题库里的全部官方与已导入主题及当前启用项 | 只读 |
| `install_theme_pack` | 原子校验并导入 `.zip` 到本机 `cc-haha-skin` 主题库（默认仅导入；`activate: true` 时设为当前主题） | 写入主题库 |

## 提供的只读资源与快捷提示

- **Resources**：`cchaha://catalog/ornaments`、`cchaha://catalog/effects`、`cchaha://catalog/profiles`、`cchaha://library/themes`
- **Prompts**：`create-theme-workflow`（全流程做一套皮肤）、`generate-asset-prompt`（生成单类素材提示词）
