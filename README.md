<div align="center">

<img src="docs/images/readme/banner.webp" alt="cc-haha-skin：给 cc-haha 换一身好看的。星穹书房、樱庭画室、夜港三套主题的界面示意" width="100%">

# cc-haha-skin

给 [cc-haha](https://github.com/NanmiCoder/cc-haha) 换一身好看的：背景画、配色、动效和边框花纹，一套主题全包。<br>
挑一套现成的，或者用自己的图在浏览器里做一套，再一键装进桌面版。

**[在线主题库](https://cc-haha-skin.cc-haha-skin.workers.dev) · [主题工坊](https://cc-haha-skin.cc-haha-skin.workers.dev/studio/) · [下载安装程序](https://github.com/yfcyy889-ops/cc-haha-skin/releases) · [English](README.en.md)**

![许可 MIT](https://img.shields.io/badge/license-MIT-2E6F45?style=flat-square)
![cc-haha 0.7.3–0.7.5](https://img.shields.io/badge/cc--haha-0.7.3%E2%80%930.7.5-20233A?style=flat-square)
![Windows](https://img.shields.io/badge/Windows-%E6%B5%8B%E8%AF%95%E7%89%88-A07B3E?style=flat-square)
![主题素材 CC0](https://img.shields.io/badge/%E5%AE%98%E6%96%B9%E4%B8%BB%E9%A2%98-CC0-7A5A26?style=flat-square)

</div>

> [!NOTE]
> 社区项目，不是 cc-haha 官方出品。换肤器**不修改** cc-haha 的任何文件，平时的 cc-haha 图标照旧是原版。

## 三步装好（Windows）

1. 在 [Releases](https://github.com/yfcyy889-ops/cc-haha-skin/releases) 下载 **`cc-haha-skin-Setup-v<版本>.exe`**。
2. 先完全退出 cc-haha（包括托盘图标），双击安装程序按提示装好。只装在你自己的用户目录，不需要管理员权限，不联网。
3. 点桌面上的 **“cc-haha（主题版）”**，在左下角 **“主题”** 里选一套（也可以按 <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd>）。

> [!TIP]
> 安装程序还没有代码签名，Windows 可能显示“Windows 已保护你的电脑”：点 **更多信息 → 仍要运行**。不想用安装程序的话，同一页有 `cc-haha-skin-windows-v<版本>.zip`，解压后双击 `cc-haha-skin-setup.cmd`，结果相同。想回到原版：在“主题”里选“原版 cc-haha”，或者用平时的 cc-haha 图标打开。卸载在开始菜单的 cc-haha-skin 文件夹里。更多见 [换肤器说明](apps/manager/)。

## 看起来什么样

<table>
<tr>
<td width="50%"><img src="apps/web/assets/gallery/astral.jpg" alt="星穹书房：月夜观星室、蓝金徽饰和玻璃输入框"></td>
<td width="50%"><img src="apps/web/assets/gallery/sakura.jpg" alt="樱庭画室：暖纸色、朱红标记和织边"></td>
</tr>
<tr>
<td align="center"><b>星穹书房</b> · 深色 · 蓝金徽饰与玻璃</td>
<td align="center"><b>樱庭画室</b> · 浅色 · 暖纸与织边</td>
</tr>
</table>

两套插画主题的背景是原创 AI 静态插画，人物留在画面右侧，不挡对话；不是 Live2D。来源见[素材记录](docs/artwork-2026-10-27.md)。以上是网站上的界面示意，不是真实对话。

### 15 种动效

<img src="docs/images/readme/effects.webp" alt="动效演示：极光、樱花花瓣、孔明灯" width="100%">

飘雪、花瓣、落叶、细雨、星光、流星雨、极光、光柱、光斑、闪光、萤火、孔明灯、气泡、余烬、蝴蝶。远近分层，近处的花瓣、叶子和蝴蝶会轻微失焦；数量、速度、大小、颜色都能调，可以只在新会话页出现。系统“减少动态效果”时停下，cc-haha 在后台时暂停。

### 12 种界面风格

<img src="docs/images/readme/styles.webp" alt="六大类界面风格：极简、现代、复古、自然、艺术、科技" width="100%">

“大类 → 设计小类 → 具体皮肤 → 个人微调”。材质、边缘、消息气泡、输入框和动效一起变化，和背景、明暗分开选。见 [风格与 DIY](docs/interface-styles.md)。

### 边框花纹与图案背景

<img src="docs/images/readme/craft.webp" alt="十套边框花纹和八种按配色生成的图案背景" width="100%">

十套边框花纹（卷草、巴洛克、蕾丝、植物、新艺术、青海波、星图、几何、电路、印刷）只画在部件边缘的细带里，不压文字。没有合适的图时，工坊按你的配色当场画一张图案背景。

### 在浏览器里做一套

<img src="docs/images/readme/studio.webp" alt="主题工坊：左侧阶段导航，中间实时画布，右侧工具" width="100%">

从四种方式开始：**自己的图**、**官方主题**、**AI 生图**（工坊按 cc-haha 的构图写好提示词，复制到常用的 AI 绘图工具里生成）、**图案背景**。放一张图会自动给出三套配色、按图片像素检查可读性并一键修复；导出主题包 `.zip`，重新打开还能接着改。图片只在你的浏览器里处理，不上传。

<details>
<summary><b>实机截图</b>（官方 cc-haha v0.7.4，通过换肤器打开）</summary>

| 纸本，浅色 | “主题”面板 |
| --- | --- |
| ![纸本主题下的 cc-haha](docs/images/manager-ink-home-zh.webp) | ![左下角的“主题”面板](docs/images/manager-panel-zh.webp) |

![夜港主题下的对话页](docs/images/manager-harbor-chat-zh.webp)

这些是**官方 cc-haha v0.7.4**（没有任何修改）通过换肤器打开、在它自己的“主题”面板里选的主题，由 [apps/manager/test/screenshots.ts](apps/manager/test/screenshots.ts) 拍摄；对话是测试用的示例，不代表最新花纹。每张图怎么来的见 [docs/screenshots.md](docs/screenshots.md)。

</details>

## 能做什么

- **外观**：cc-haha 的 61 个颜色变量（浅色、深色各一套）、铺满窗口的背景图与毛玻璃、消息气泡五种样式、输入框发光、代码和终端配色、字体与字号、边框花纹、动效、最多 4 个挂件和一只桌宠。
- **可读性**：每套配色浅色、深色各 14 条对比度规则，背景上的文字按图片实际像素测量，不过的一键修复。
- **制作**：网站工坊中英文，多份草稿自动保存在本机，主题码和分享链接，“以此制作”自动署名原作者。
- **安全**：主题包里只有经过校验的值和图片，不允许任意 CSS、脚本和外部链接；换肤器和 cc-haha 之间用管道通信，不开网络端口。
- **社区**：投稿、自动检查、人工审核、收藏、举报（后端已上线，GitHub 登录配置好后开放）。

<details>
<summary><b>完整功能与状态</b></summary>

| 能力 | 状态 |
| --- | --- |
| 换肤器：用原版 cc-haha 打开，左下角“主题”里换主题、导入主题包、回到原版；不改 cc-haha 的任何文件 | 测试版：Linux 上逐项测过；Windows 安装程序（`Setup.exe`，Release 发布时自动构建）和 `cc-haha-skin-setup.cmd` 等待真机实测；macOS 未测 |
| 九个官方主题：晨山、夜港、纸本、苔原、极光、星河、落日、星穹书房、樱庭画室，各有背景、配色和动效；后两套为原创 AI 插画。夜港、纸本、星河带挂件，纸本带一只桌宠 | 素材来源与 CC0 说明见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md) |
| 动效：飘雪、花瓣、落叶、细雨、星光、流星雨、极光、光柱、光斑、闪光、萤火、孔明灯、气泡、余烬、蝴蝶十五种，远近分层、柔光绘制，可调数量、速度、大小、颜色，可选只在新会话页；背景缓慢漂移、跟着鼠标轻微视差。系统“减少动态效果”时停下，cc-haha 在后台时暂停 | 可用 |
| 界面细节：消息气泡五种样式、输入框发光、侧栏选中项用强调色、代码高亮和终端颜色跟着配色（每种颜色都过可读性）、滚动条和选中文字染色、圆角 | 可用 |
| 部件外观：雕花、巴洛克、蕾丝、植物、新艺术、青海波、星图、几何、电路、印刷十套边框花纹（输入框主饰与四角、侧栏内侧花边、标题花饰、标语分隔花），搭配材质、字体、正文/代码字号、行高、密度与聊天背景 | 工坊可编辑，导入后在桌面使用 |
| 风格构图：徽饰、织边、枝叶、印刷标记等各有位置，侧栏、铭牌和阅读部件联动；同图滑动对照十二种设计，可放大侧栏、输入框或阅读区，再继续制作 | 见[部件说明](docs/desktop-presentation.md)与[设计依据](docs/visual-design.md) |
| CSS 部件定制：分别调整侧栏、输入框、消息、代码等；检查后应用，支持明暗限定；不能隐藏按钮或插入脚本/外部网址 | 工坊编辑、预览、草稿、导出和重新导入；见[部件说明](docs/desktop-presentation.md) |
| 图案背景：没有合适的图时，工坊按当前配色在浏览器里生成光晕、大马士革、青海波、冰裂窗棂、扇贝、花草线描、祥云、星图八种背景 | 可用 |
| 挂件：最多 4 个，贴在标题上方、输入框上沿、角落或侧栏底部，不挡按钮和文字；工坊里上传，白底图一键去底 | 可用 |
| 桌宠：主题可以带一只 cc-haha 原生格式的桌宠，装主题时问你要不要放进 cc-haha | 可用（cc-haha 0.7 起） |
| 主题面板：主题/外观/设置三页签、搜索、收藏、最近使用、悬停预览、个人微调和按时间切换 | 可用；保留 Alt+Shift+T 快捷键 |
| 主题工坊：四种开始方式（自己的图、官方主题、AI 生图提示词、图案背景）；阶段导航、实时画布，宽屏时工具在右侧、窄屏在下方，每一步有“下一步”；六大类、十二种设计小类及 DIY；专注预览 | 在线与本地可用 |
| 网站和工坊中英文：按浏览器语言自动选，右上角可以切换 | 可用 |
| 可读性检查：每套配色浅色、深色各 14 条对比度规则，不过的一键修复 | 可用 |
| 背景上的文字可读性：按图片实际像素测阅读区的对比度 | 可用 |
| 导出主题包 `.zip`，重新打开接着改；导出 → 打开 → 再导出得到同一个包 | 可用 |
| 多份草稿：自动保存在本机浏览器，打开别的主题不会覆盖手上的 | 可用 |
| 主题库：侧栏按风格大类/小类、明暗、色系、有没有背景图筛选，点开看套在界面上的效果 | 在线可用；官方主题与演示数据明确区分 |
| 作品页：许可说明、改作关系、下载、以此制作 | 在线可用 |
| 主题码和分享链接：一串文字分享一套配色 | 可用 |
| 投稿、自动检查、人工审核、发布新版本、收藏、举报、下架、删除账号 | 本地可用（`npm run dev`）；线上需先配置 GitHub 登录 |
| GitHub 登录 | 代码完成并有测试；线上应用凭据尚未配置 |
| 部署到 Cloudflare 或自己的服务器 | Cloudflare Workers + D1 + R2 已部署并通过基础检查；使用 `deploy-cloudflare.cmd` 更新。自行托管步骤见 [apps/api](apps/api/) |
| 同一套配色导出到 VS Code、Windows Terminal、Ghostty | 实验 |
| cc-haha 原生支持自定义主题 | 给 cc-haha 的提议（原型补丁），未合并；开发者可以用 `try-cc-haha.cmd` 在 Windows 上构建试用版，见 [integrations/cc-haha](integrations/cc-haha/) |

在工坊的「部件」中选择装饰、材质和阅读参数。CSS 修改后需要点「应用 CSS」；未应用或有错误时，导出与投稿会提示先处理。草稿保留未应用文本，下载包只包含已经应用并通过检查的设置。桌面和网站的收藏分别保存，网站账号功能仍需配置 GitHub 登录。

</details>

## 做主题、跑网站

需要 Node.js 22.18 或更高版本，不需要安装任何依赖。

```bash
git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
cd cc-haha-skin
npm run dev         # 网站 + 后端，打开 http://127.0.0.1:5175 （开发模式登录，名字填 admin 是审核员）
npm run site        # 只有页面，不带后端
npm test            # 引擎、官方主题、后端和换肤器的测试
```

图片只在你的浏览器里处理，不会上传。

## 仓库里有什么

```
packages/engine      主题引擎：配色生成、可读性规则、主题包读写与校验、cc-haha 里的样式，没有依赖
apps/manager         换肤器：用原版 cc-haha 打开并换主题；Windows 安装脚本
apps/web             网站：首页、主题库、作品页（本地预览版）
apps/studio          主题工坊
apps/api             社区后端：登录、投稿、审核、收藏、举报（Node 或 Cloudflare 上跑）
themes/              官方主题，每个一个文件夹，带许可
scripts/art          原七套官方主题的背景画（程序生成，CC0）；新增插画来源见 docs/artwork-2026-10-27.md
integrations/cc-haha 给 cc-haha 的提议：原生支持自定义主题的原型补丁
docs/                主题包格式、架构、安装、隐私
```

## 主题能改什么、不改什么

主题只改外观：cc-haha 的 61 个颜色变量（浅色、深色各一套）、一张铺满窗口的背景图和它从各处透出来的程度、消息气泡和输入框等细节、代码和终端的颜色、飘在空中的动效、几个固定位置的挂件，以及一只可选的桌宠。有文字的地方会留一层底，按图片的实际像素保证看得清；动效足够稀，不挡字，读对话时可以只留在新会话页。这些都不需要改 cc-haha 的源码，也不需要 cc-haha 作者批准。之后的计划见 [ROADMAP](ROADMAP.md)。

有三件事故意不做：

- **保留原有布局与操作。** 主题只调整外观；cc-haha 升级后需要重新验证适配。
- **不让审批框和高风险提示变得难认。** 任何主题下都保持清楚。
- **不允许任意 CSS、脚本和外部链接。** 主题包里每个值都按固定格式校验：动效是从十五种里选一种、挂件是从五个位置里选一个，装陌生人的主题也安全。

主题包格式见 [docs/theme-format.md](docs/theme-format.md)。

自己的图片、配色和部件外观可以打成主题包，不必从预设开始。任意脚本、全新布局运行器、Live2D 和一键换装尚未实现；不能把任意作品文件夹压成 ZIP 后直接运行。见[自定义作品的边界](docs/desktop-presentation.md#自定义作品规划未实现)。

## 参与

欢迎提 Issue 和 PR，先看 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 许可

代码使用 [MIT](LICENSE)。主题里的图片等素材各自声明许可，官方主题为 CC0 1.0，详见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md)。

本项目是社区项目，不是 cc-haha 官方出品。换肤器不包含、不修改、不分发 cc-haha 的任何文件，它启动的是你自己安装的 cc-haha。cc-haha 自 2026-10-15 起改用 cc-haha Community Source License 1.0；[integrations/cc-haha](integrations/cc-haha/) 里的补丁中我们写的代码按 MIT 提供，但打上补丁构建出来的是 cc-haha 的修改版，适用 cc-haha 的许可（详见那里的“许可”一节）。本仓库不分发改过的 cc-haha 程序，试用脚本只在你自己的电脑上构建。
