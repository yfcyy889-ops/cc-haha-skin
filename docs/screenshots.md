# 截图是怎么来的

对外的截图都写明是怎么拍的，不把示意图说成实测。

## 网站和工坊（`docs/images/site-*.webp`）

本仓库网站在本机运行（`npm run site`）时，用 Playwright 驱动 Chromium 在 1440×900 窗口里拍的（2026-10-16 按新的官方主题重拍），缩到 1200 宽、存成 WebP。`-zh` 和 `-en` 是同一页面的中文和英文（地址加 `?lang=zh` 或 `?lang=en`）。

`npm run check:site` 每次也会把所有页面在 1440 / 1024 / 390 宽下拍一遍，存在 `dist/check/`，不进仓库。

## cc-haha 套上主题（`docs/images/manager-*.webp`）

2026-10-16 拍摄，由 [apps/manager/test/screenshots.ts](../apps/manager/test/screenshots.ts) 自动完成。用的是 **cc-haha 官方发布的 v0.7.3**（`Claude-Code-Haha-0.7.3-linux-amd64.deb`，SHA-256 `8854db30743be5a3f3c2777e6d6e5cd22f24981508ac6181ac942f9723c3e35f`），一个文件都没改：

1. 解开安装包，在 Linux 虚拟显示器（Xvfb）里**由换肤器启动** cc-haha，用临时的 `HOME`、`CLAUDE_CONFIG_DIR` 和 `--user-data-dir`，不带任何登录；页面按 1440×900 显示（调试协议的设备尺寸），中文截图加 `--lang=zh-CN`，英文加 `--lang=en-US`。
2. 在临时的 `CLAUDE_CONFIG_DIR` 里放一段示例对话（Claude Code 的会话文件格式，内容是虚构的“按钮在暗色下看不清”），对话页截图打开的就是它。
3. 像用户一样操作：点左下角“主题”，在面板里点主题名，按 Esc 关面板；`-panel-` 那张是面板开着的样子。
4. 浅色 / 深色通过 `<html data-theme>` 切换，和 cc-haha 设置里切换的效果相同。
5. 用调试协议截图，缩到 1200 宽，存成 WebP。

所以图里的就是装了换肤器的人看到的 cc-haha。重拍：

```bash
CC_HAHA_APP="/opt/Claude Code Haha/claude-code-desktop" DISPLAY=:99 \
  node --experimental-strip-types apps/manager/test/screenshots.ts
```

Windows 上的实测截图，等安装脚本在真机上跑过后补上，文件名会带 `-windows`。

## 以前的截图

2026-10-15 的 `cc-haha-*.webp` 是把原型补丁生成的样式通过调试协议注入官方 cc-haha 拍的，已被上面这些取代并删除。
