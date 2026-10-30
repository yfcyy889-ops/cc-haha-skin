# 截图是怎么来的

对外的截图都写明是怎么拍的，不把示意图说成实测。

## 网站和工坊（`docs/images/site-*.webp`）

本仓库网站在本机运行（`npm run site`）时，用 Playwright 驱动 Chromium 在 1440×900 窗口里拍的（首页 2026-10-16；工坊 2026-10-20 重拍，从“星河”开始、开着“装饰”页），缩到 1200 宽、存成 WebP。`-zh` 和 `-en` 是同一页面的中文和英文（地址加 `?lang=zh` 或 `?lang=en`）。

`npm run check:site` 每次也会把所有页面在 1440 / 1024 / 390 宽下拍一遍，存在 `dist/check/`，不进仓库。

### 2026-10-24 工作台改版（`site-workbench-*.png`）

通过 `node scripts/check-site-workbench.mjs` 访问已构建的本地网站，用独立无界面 Chromium、1440×1000 窗口拍摄，PNG 原样保存。首页展示“极光”；中文工坊在晨山基础上选择“未来科技 / 霓虹界面”；英文工坊展示深色工作台外壳和浅色主题预览。画布中的对话来自项目自带的示例预览，没有打开用户个人 cc-haha 或读取真实聊天。该检查另验证三场景、工具台鼠标/键盘调整、600px 短屏、390px 双语页面和多个中间宽度的控件实际点击目标。

### 2026-10-26 首页展台（`site-gallery-home-*.png`）

从当前构建的网站在独立无界面 Chromium 中拍摄，1440×1000，PNG 原样保存。中文首页来自 `scripts/check-site-workbench.mjs`；英文首页以同样窗口在隔离检查中拍摄。默认主题为「夜港」，画布是共享生产皮肤引擎绘制的示意界面，不是用户真实会话。

`apps/web/assets/gallery/*.jpg` 是 `scripts/capture-home-gallery.mjs` 用同一共享预览生成的静态图：夜港首屏海报和六类风格小样，1200×760。用于首屏降级与分类卡片，不是新增主题或实机截图。启动异常覆盖见 `scripts/check-home-startup.mjs`。

### 2026-10-28 展厅改版（`site-home-2026-10-28-*.webp`、`site-studio-2026-10-28-*.webp`）

`npm run dev` 启动本地网站后，用 Playwright 驱动无界面 Chromium 在 1440×900 窗口里拍摄：首页是默认的「星穹书房」首屏；工坊从 `studio/?theme=official-astral` 打开，等提示消失后拍。缩到 1200×750，存成 WebP（质量 86）。`-zh`、`-en` 分别加了 `?lang=zh`、`?lang=en`。画布里的 cc-haha 是共享预览画的示意界面，不是用户真实会话。

### 2026-10-30 README 配图（`docs/images/readme/`）

- `banner.webp`、`banner-en.webp`：1600×720 的排版图，用网站自带字体和首页海报 `apps/web/assets/gallery/{harbor,sakura,astral}.jpg` 在浏览器里排好后截图。是界面示意，不是用户的真实对话。
- `effects.webp`：动图，引擎的动效（极光、花瓣、孔明灯）直接画在星河、樱庭画室、夜港的背景图上，每 90 毫秒截一帧，720×450。
- `styles.webp`：首页风格卡片的六张特写（`style-*.jpg`，由 `scripts/capture-home-gallery.mjs` 生成）排在一起。
- `craft.webp`：首页“细节”一节（边框花纹与图案背景）的截图，1440 宽缩到 1200。
- `studio.webp`：工坊在 1440×900、放入星穹书房背景图后的新会话场景，缩到 1200 宽。

以上都在隔离的浏览器里、用本地网站拍摄。真实 Windows 上的 cc-haha 截图还待补拍。

## cc-haha 套上主题（`docs/images/manager-*.webp`）

2026-10-20 拍摄，由 [apps/manager/test/screenshots.ts](../apps/manager/test/screenshots.ts) 自动完成。用的是 **cc-haha 官方发布的 v0.7.4**（Linux 版 `.deb`，解开即用），一个文件都没改。动效是动的，截图是其中一帧：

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
