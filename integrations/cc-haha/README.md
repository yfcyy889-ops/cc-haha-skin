# cc-haha 原生自定义主题（原型补丁）

`0001-custom-themes.patch` 让 cc-haha 桌面端能导入主题包（`.zip`）并立刻生效。它是给上游讨论用的**原型**，还没有提交给 cc-haha，也不代表 cc-haha 官方的计划。

## 基于哪个版本

| 项 | 值 |
| --- | --- |
| 仓库 | https://github.com/NanmiCoder/cc-haha |
| 基线提交 | `0894dc813cabde284cfdffaf4b0a4311c319a433` |
| 改动 | 20 个文件，新增 1660 行，不删除已有代码 |

## 怎么试

```bash
git clone https://github.com/NanmiCoder/cc-haha.git
cd cc-haha
git checkout 0894dc813cabde284cfdffaf4b0a4311c319a433
git apply /path/to/cc-haha-skin/integrations/cc-haha/0001-custom-themes.patch
cd desktop
bun test electron/services/customThemes.test.ts src/lib/customThemes/contract.test.ts
```

然后按 cc-haha 自己的说明启动桌面端，在 设置 → 通用 → 自定义主题 里导入 `themes/` 下任意一个主题打成的 `.zip`。在本仓库运行 `npm run build` 后，`dist/site/packs/` 里有每个官方主题打好的包。

## 它做了什么

照着 cc-haha 现有的“自定义桌宠”写法实现，没有引入新依赖：

- **主进程**（`desktop/electron/services/customThemes.ts`）：读取 `.zip`，拒绝链接、不安全路径、加密或超大文件；核对 `manifest.json` 里的大小和 SHA-256；把颜色逐个校验后存到 `~/.claude/cc-haha/themes/<id>/`。先写到临时目录，校验通过再改名，导入一半失败不会留下坏主题。
- **IPC**：新增 `themesList / themesImport / themesRead / themesRemove / themesOpenFolder`，参数都有校验器。
- **界面**（`desktop/src/features/customThemes/`）：设置页里列出、导入、应用、删除主题；应用后在下次启动前就从缓存恢复，避免闪一下默认色。
- **样式**：主题只改 61 个 `--cc-*` 颜色变量和一张背景图；背景相关的结构规则写在 `globals.css` 里，主题包本身不能带任意 CSS。
- **5 种界面语言**各加 27 条文案。

## 测试结果

2026-10-14 在 Linux 上、基线提交上打补丁后，用 Bun 1.4.2 运行（没有安装 cc-haha 的依赖，所以没跑 Vitest、eslint、tsc 和构建）：

- `customThemes.test.ts`：20 项通过
- `contract.test.ts`：5 项通过（cc-haha 本身用 Vitest，正式提交前要在 Vitest 下再跑一遍）
- 本仓库 `npm run build` 生成的 14 个主题包（5 个官方主题、9 个演示作品）和一个工坊导出的包，全部经补丁的主进程服务导入、重启后列出、读回；读回的 61 个颜色和网站上显示的逐个相同

## 已知限制

- 背景图目前整个窗口共用一张；对话区和起始页分别用不同图，需要 cc-haha 先给页面加上稳定的区域标记，见 [ROADMAP](../../ROADMAP.md)。
- 只在 Linux 上实际跑过；macOS 和 Windows 还没测。
- 浏览器版（H5）只做了接口占位，导入功能只在桌面端可用。
- 合并与否由 cc-haha 维护者决定。在那之前，主题包也能在 cc-haha-skin 主题工坊里预览和导出到其他软件。

## 和本仓库的关系

`packages/engine/src/contract.ts` 是补丁里 `desktop/src/lib/customThemes/contract.ts` 的同一份规则（颜色变量清单、取值格式、背景设置）。两边要一起改；`packages/engine/test/fixtures/cc-haha-builtin-palettes.json` 记录了基线版本里六套内置配色，用来发现 cc-haha 增删变量。
