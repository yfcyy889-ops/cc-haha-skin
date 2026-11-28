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

### 2026-10-31 README 配图（`docs/images/readme/`）

本轮图片由 [scripts/capture-readme.mjs](../scripts/capture-readme.mjs) 从本地构建生成，使用 Playwright 和独立无界面 Chromium，再由本机已有的 Python Pillow / libwebp 编码。脚本只读取仓库内的官方主题和构建产物；工坊草稿保存在临时浏览器上下文中，不打开用户的 cc-haha，不读取真实会话或用户资料。

- `effects.webp`：960×540、12 秒循环动画。花瓣 / Petals、蝴蝶 / Butterflies、细雨 / Rain、流星雨 / Meteor shower、萤火 / Fireflies、孔明灯 / Sky lanterns 各 2 秒，左下角有双语名称。背景为官方 CC0「星穹书房」；前景直接调用共享 `engine/ambient.js` 的 `startAmbient` 绘制。通过固定随机种子、每 50 毫秒推进一次真实引擎的动画回调采集 240 张 PNG，不绘制替代动效；WebP 编码器可合并相同帧，因此成品帧数可能少于 240，累计时长仍为 12 秒。展示参数比工坊默认值更醒目，具体值保存在脚本中。流星是随机出现的，两秒里可能一颗都没有，所以这一段单独换了一个随机种子（脚本里写明），引擎本身不变。
  - 2026-11-10 随动效重写重新生成 `effects.webp` 和 `effects-grid.webp`（Linux，标签用 Noto Sans CJK）；其余配图未动。
- `effects-grid.webp`：15 种引擎动效，5 列 3 行，各格使用相同背景、双语名称和真实引擎运行中的静帧。
- `ornaments.webp`：10 套边缘纹样，2 列 5 行。先将每套纹样应用到共享 `mountPreview` / `paintEntry` 的新会话输入框，再裁出同一个 composer 区域；统一为「夜港」深色配色、相同背景、680×124 的输入框，纹样强度为 1。保留每套的原始饰冠与边角设计；植物等非对称家族按引擎原样展示，不额外补画四角。
- `patterns.webp`：8 种图案背景，4 列 2 行。调用工坊的 `paintPattern`，保留与首页一致的官方主题配色、固定种子及 1.7 倍图案展示比例；只呈现图案与双语名称，不带网站标题或按钮。
- `studio.webp`：1440×1000 本地工坊的实际页面截图，缩至 1280×889。通过选择图片控件导入仓库的「星穹书房」背景，在“基础”页显示图片提取的 3 套候选配色、新会话示意画布和图片调整区；背景柔化设为 0 px，并通过工坊的可读性修复控件调整后拍摄。画布是共享引擎的模拟界面，不是 cc-haha 实机。
- `social-preview.png`：1280×640 社交预览。将原 `banner.webp` 等比缩放至 1216×547，居中放入深色画布，主体完整保留在中央区域；只进行尺寸适配，没有重画、生成或修改原 banner。

当时未重拍的素材：`banner.webp`、`banner-en.webp` 是 2026-10-30 的 1600×720 浏览器排版图，使用网站字体和 `apps/web/assets/gallery/{harbor,sakura,astral}.jpg`；`styles.webp` 是首页六类风格卡片特写的拼图（不是全部 12 种风格的逐一展示）。这三张的后续刷新方式见下一节。`craft.webp` 是原首页“细节”区的截图，保留供历史引用。

复现需要 Node 22.18+、可用的 Playwright / Chromium，以及带 WebP 编解码能力的 Pillow。先构建，再在仓库根目录执行：

```powershell
npm run build
# 如果依赖不在默认位置，填入本机实际路径；已可直接解析时无需设置。
$env:PLAYWRIGHT_MODULE = 'C:/path/to/node_modules/playwright'
$env:CHROMIUM_EXECUTABLE = 'C:/path/to/chrome.exe'
$env:PYTHON_EXECUTABLE = 'python'
node scripts/capture-readme.mjs
```

脚本只在 `127.0.0.1` 的随机端口提供临时只读服务，完成后关闭服务和浏览器。中间 PNG、编码脚本与实际尺寸 / 帧数 / 时长 / 字节报告写入忽略提交的 `dist/readme-capture/`；最终文件写入 `docs/images/readme/`。`capture-readme.mjs` 本身不覆盖 banner、`styles.webp`、`craft.webp`。单张静态 WebP 不超过 500 KB，动画不超过 3 MB，社交 PNG 不超过 1 MB，脚本在编码后检查这些上限。

以上 README 图片均来自本地页面或共享引擎的演示输出，不能作为 Windows 上 cc-haha 安装、换肤或兼容性的实机证据。真实 Windows cc-haha 截图仍待另行补拍。

### 2026-11 七套背景刷新与九套对照

七张插画在 11 月 17 日生成。11 月 19 日按原版新会话输入框的比例重拍对照图、首页海报和 README 配图。原版桌面外层使用 `px-8` 留白，内层限制为 `max-w-3xl`，插画风格也保留这块输入空间。[原版 v0.7.8 实现](https://github.com/NanmiCoder/cc-haha/blob/v0.7.8/desktop/src/pages/EmptySession.tsx#L1261-L1276) · [插画来源和提示词](artwork-2026-11-10.md)

首页海报、六类风格小样和 README 配图使用同一批主题资产，按下面的顺序重拍：

```powershell
npm run build
node scripts/capture-home-gallery.mjs
node scripts/capture-readme-banner.mjs
node scripts/capture-readme.mjs
```

Playwright、Chromium、Python 的路径设置沿用上一节。新增的 [capture-readme-banner.mjs](../scripts/capture-readme-banner.mjs) 直接读取最新的首页图库，以网站字体和浏览器排版生成中英文 banner（1600×720）及六类风格拼图 `styles.webp`（1200×666），转成 quality 90 WebP。保留原来的三张主题卡片构图及 15 种动效 / 10 套纹样 / 12 种风格数字。中间图和尺寸报告在 `dist/readme-banner-capture/`。最后一步据新 banner 更新社交预览；`craft.webp` 继续作为历史素材保留。

`docs/images/official-themes-2026-11.webp` 是九套官方主题默认明暗版本的新会话场景 3×3 拼图。每格先用共享 `mountPreview` / `paintEntry` 在 1280×811 画布中绘制，再由浏览器排成对照；没有用原画替换界面截图。对照使用“减少动态效果”以便静态比较，保留独立挂件，不代表动效或 Windows 实机验收。

同批核对九套主题 × 浅色 / 深色 × 新会话 / 会话 / 审阅，共 54 个场景。工坊检查使用完整加载后的实际主题，每套包括 28 条基础规则、8 条背景像素检查和18条代码颜色检查。原始场景截图、检查结果和七套 `read` / `lift` 调整记录保存在本机忽略目录 `dist/task1-artwork-review/`；不读取用户个人会话。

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

### Windows 11 实机截图（`docs/images/manager-*-win-{zh,en}.webp` 与 `docs/images/readme/switch.webp`）

2026-11-24 在 Windows 11 上对未修改的官方 **cc-haha v0.7.9**（独立解包目录，隔离 `HOME`/`USERPROFILE`/`APPDATA`/`LOCALAPPDATA`/`CLAUDE_CONFIG_DIR` 与 `--user-data-dir`）通过换肤器拍摄：

- 中文与英文各四张（1440×900 缩至 1200 宽 WebP）：星穹书房新会话页、樱庭画室新会话页、夜港主题面板、夜港示例对话页；英文界面通过隔离资料内的 `cc-haha-locale=en` 切换。
- `docs/images/readme/switch.webp`：在主题面板中连续切换星穹书房 → 樱庭画室 → 夜港后关闭面板，46 帧、720×450、244 KB（不超过 2 MB）。
- 仅验证运行中的换肤器与界面显示；未签名 Windows 安装向导仍待人工验收，见 [docs/windows-test-2026-11.md](windows-test-2026-11.md)。

### 2026-11-27 Windows 11 官方 cc-haha v0.8.0 实机更新

2026-11-27 在 Windows 11 上对未修改的官方 **cc-haha v0.8.0** 通过换肤器（隔离临时环境 + 示例会话 `demo-app`，不含个人真实聊天或本地用户路径）重新拍摄并缩至 1200×750 WebP：

- `manager-vermilion-home-win-zh.webp`、`manager-vermilion-chat-win-zh.webp`：第 23 套官方旗舰主题《朱砂纸阁 · 暖昼工坊》的新会话与示例对话页。
- `manager-claudette-home-win-zh.webp`、`manager-hakimi-chat-win-zh.webp`、`manager-whale-chat-win-zh.webp`：新版 AI 拟人官方主题（Claude 娘 · 银杏书廊、Gemini 猫娘 · 双子星殿、DeepSeek 鲸鱼娘 · 深海研究舱）的实机界面。

### 2026-11-28 Windows 11 官方 cc-haha v0.9.0 与 v0.1.10 焕新面板实机更新

2026-11-28 在 Windows 11 上对未修改的官方 **cc-haha v0.9.0**（V6C 纯净中性主题重构版）通过 `v0.1.10` 换肤器（隔离临时环境 + 示例会话 `demo-app`，不含个人真实聊天或本地用户路径）重新拍摄并缩至 1200×750 WebP：

- `manager-vermilion-home-win-zh.webp`、`manager-vermilion-chat-win-zh.webp`、`manager-hakimi-chat-win-zh.webp`：展示 `v0.9.0` 侧栏单层磨砂通透与 V6C 中性控件随主题配色的实机效果。
- `manager-panel-win-zh.webp`、`manager-panel-win-en.webp`：展示 `v0.1.10` 焕新后的毛玻璃主题面板、16:10 宽幅主题卡片与顶栏/底栏官网/工坊/GitHub 官方入口（中英文双语实拍）。

## 以前的截图

2026-10-15 的 `cc-haha-*.webp` 是把原型补丁生成的样式通过调试协议注入官方 cc-haha 拍的，已被上面这些取代并删除。
