# 截图是怎么来的

对外的截图都写明是怎么拍的，不把示意图说成实测。

## 网站和工坊（`docs/images/site-*.webp`）

本仓库网站在本机运行（`npm run site`）时，用 Playwright 驱动 Chromium 在 1440×900 窗口里拍的，缩到 1200 宽、存成 WebP。`-zh` 和 `-en` 是同一页面的中文和英文（地址加 `?lang=zh` 或 `?lang=en`）。

`npm run check:site` 每次也会把所有页面在 1440 / 1024 / 390 宽下拍一遍，存在 `dist/check/`，不进仓库。

## cc-haha 套上主题（`docs/images/cc-haha-*.webp`）

2026-10-15 拍摄。用的是 **cc-haha 官方发布的 v0.7.3**（`Claude-Code-Haha-0.7.3-linux-amd64.deb`，SHA-256 `8854db30743be5a3f3c2777e6d6e5cd22f24981508ac6181ac942f9723c3e35f`），不是从补丁源码构建的：

1. 解开安装包，在 Linux 虚拟显示器（Xvfb，1440×900）里启动 cc-haha，用临时的 `HOME`、`CLAUDE_CONFIG_DIR` 和 `--user-data-dir`，不带任何登录或会话；中文截图加 `--lang=zh-CN`。
2. 用补丁里的代码处理官方主题包：`desktop/electron/services/customThemes.ts` 的 `readThemeArchive` + `prepareThemeFromArchive` 读包，`desktop/src/lib/customThemes/contract.ts` 的 `buildCustomThemeCss` 生成样式，再加上补丁写进 `globals.css` 的两段规则。
3. 通过 Chrome 开发者协议把这份样式放进页面，给 `<html>` 加上补丁运行时会加的 `data-custom-theme`、`data-custom-theme-bg`，深色图再把 `data-theme` 设成 `dark`，然后截图。

所以这些图里的颜色和背景透出程度，就是补丁装上这个主题后 cc-haha 的样子；但设置页里的“自定义主题”区块、导入流程这些补丁新增的界面，在官方构建里不存在，图里也就没有。

从补丁源码构建的 cc-haha 截图（`try-cc-haha.cmd` 在 Windows 上构建的试用版），等在真机上跑过后补上，到时文件名会带 `-build`。
