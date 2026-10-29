# cc-haha-skin

[English](README.en.md) · 中文

给 [cc-haha](https://github.com/NanmiCoder/cc-haha) 换皮肤。选一套直接用，或者在浏览器里调整背景、配色、材质、花边和字体，再导入桌面主题版。

**[在线主题库](https://cc-haha-skin.cc-haha-skin.workers.dev) · [制作主题](https://cc-haha-skin.cc-haha-skin.workers.dev/studio/) · [Windows 安装](#装进-cc-hahawindows)**

![星穹书房：月夜观星室、蓝金徽饰和玻璃输入框，界面示意](apps/web/assets/gallery/astral.jpg)

星穹书房，界面示意。背景为原创 AI 静态插画，人物留在右侧；不是 Live2D。

> **开发中。** 当前源码包含**换肤器**（测试版，在官方 cc-haha 0.7.3、0.7.4 和 0.7.5 上测过；Windows 安装脚本等待真机实测）、九个官方主题、网站和主题引擎。[在线网站](https://cc-haha-skin.cc-haha-skin.workers.dev)已部署到 Cloudflare，支持浏览、制作和下载；源码中的新功能需部署或安装更新后使用。GitHub 登录尚待配置，线上投稿、审核与收藏还不能使用。不带后端运行时，主题库里除官方主题外都是标明了的演示数据。
>
> 本项目是社区项目，不是 cc-haha 官方出品。

## 现在能做什么

| 能力 | 状态 |
| --- | --- |
| 换肤器：用原版 cc-haha 打开，左下角“主题”里换主题、导入主题包、回到原版；不改 cc-haha 的任何文件 | 测试版：Linux 上逐项测过，Windows 一键安装（`cc-haha-skin-setup.cmd`）等待实测，macOS 未测 |
| 九个官方主题：晨山、夜港、纸本、苔原、极光、星河、落日、星穹书房、樱庭画室，各有背景、配色和动效；后两套为原创 AI 插画。夜港、纸本、星河带挂件，纸本带一只桌宠 | 素材来源与 CC0 说明见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md) |
| 动效：飘雪、星光、萤火、花瓣、细雨、气泡、余烬、落叶、闪光九种，可调数量、速度、大小、颜色，可选只在新会话页；背景缓慢漂移、跟着鼠标轻微视差。系统“减少动态效果”时停下，cc-haha 在后台时暂停 | 可用 |
| 界面细节：消息气泡五种样式、输入框发光、侧栏选中项用强调色、代码高亮和终端颜色跟着配色（每种颜色都过可读性）、滚动条和选中文字染色、圆角 | 可用 |
| 部件外观：雕花、蕾丝、植物、几何、电路、印刷装饰，搭配材质、字体、正文/代码字号、行高、密度与聊天背景 | 工坊可编辑，导入后在桌面使用 |
| 风格构图：徽饰、织边、枝叶、印刷标记等各有位置，侧栏、铭牌和阅读部件联动；同图滑动对照十二种设计，可放大侧栏、输入框或阅读区，再继续制作 | 见[部件说明](docs/desktop-presentation.md)与[设计依据](docs/visual-design.md) |
| CSS 部件定制：分别调整侧栏、输入框、消息、代码等；检查后应用，支持明暗限定；不能隐藏按钮或插入脚本/外部网址 | 工坊编辑、预览、草稿、导出和重新导入；见[部件说明](docs/desktop-presentation.md) |
| 挂件：最多 4 个，贴在标题上方、输入框上沿、角落或侧栏底部，不挡按钮和文字；工坊里上传，白底图一键去底 | 可用 |
| 桌宠：主题可以带一只 cc-haha 原生格式的桌宠，装主题时问你要不要放进 cc-haha | 可用（cc-haha 0.7 起） |
| 主题面板：主题/外观/设置三页签、搜索、收藏、最近使用、悬停预览、个人微调和按时间切换 | 可用；保留 Alt+Shift+T 快捷键 |
| 主题工坊：六大类、十二种设计小类及 DIY；阶段导航、实时画布和下方工具台，支持专注预览；原有构图、配色、装饰、草稿和导出保持 | 在线与本地可用 |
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

## 看起来什么样

![樱庭画室：暖纸色、朱红标记和局部织边，界面示意](apps/web/assets/gallery/sakura.jpg)

樱庭画室采用明亮的花园插画和暖纸色表面，与星穹书房的蓝金玻璃搭配不同。两套人物都画在静态背景中，没有换装或独立人物动画。来源见[素材记录](docs/artwork-2026-10-27.md)。以上为网站预览，不是用户的真实对话。

原有主题也有各自的处理：晨山用印刷标记，夜港用几何接点，苔原用局部枝叶。首页可切换九套主题、明暗与三个场景；同图对照保持两侧图片、配色、内容和缩放一致，只比较所选风格。可单独放大侧栏、输入框或阅读区。

以下是 2026-10-26 的历史构图样例，保留作对照，不代表最新花纹：下图使用生产皮肤引擎和合成内容，是隔离样例。

| 夜港 · 经典装饰 | 极光 · 玻璃质感 |
| --- | --- |
| ![深蓝与暖金的侧栏、铭牌和阅读区](docs/images/composition-retro-dark.png) | ![青色磨砂表面和统一阅读层次](docs/images/composition-glass-dark.png) |

![纸本的印刷标记与阅读层级](docs/images/composition-paper-light.png)

以下保留此前版本的实机样例，方便区分真实应用与模拟预览：

| 纸本，浅色 | “主题”面板 |
| --- | --- |
| ![纸本主题下的 cc-haha](docs/images/manager-ink-home-zh.webp) | ![左下角的“主题”面板](docs/images/manager-panel-zh.webp) |

![夜港主题下的对话页](docs/images/manager-harbor-chat-zh.webp)

上面这些是**官方 cc-haha v0.7.4**（没有任何修改）通过换肤器打开、在它自己的“主题”面板里选的主题，由 [apps/manager/test/screenshots.ts](apps/manager/test/screenshots.ts) 拍摄；对话是测试用的示例。每张图怎么来的见 [docs/screenshots.md](docs/screenshots.md)。

![网站首页：夜港实时预览与主题缩略图](docs/images/site-gallery-home-zh.png)

这张首页截图记录的是 2026-10-26 的七主题版本。当前源码增加双主题插画展区与图示制作流程；交互加载失败时，仍保留静态主题图、入口与重试。

![主题工作台：阶段导航、实时画布与下方工具](docs/images/site-workbench-studio-zh.png)

首页截图为 2026-10-26，工坊截图为 2026-10-24，均来自隔离浏览器。画布里的 cc-haha 是示意预览，不是用户真实对话。工作台工具区上沿可拖动调整高度，也可聚焦后按上下方向键调整、Home 恢复默认。“专注预览”可以扩大画布，按 Esc 回到编辑。

## 装进 cc-haha（Windows）

1. 下载本项目（GitHub 上 **Code → Download ZIP**），解压。
2. 双击 `cc-haha-skin-setup.cmd`。它会找到你装的 cc-haha，在桌面和开始菜单放一个 **“cc-haha（主题版）”**。不联网、不需要管理员权限。
3. 先完全退出正在运行的 cc-haha（包括托盘图标），再点“cc-haha（主题版）”，在左下角“主题”里选一个。

想回到原版：在“主题”里选“原版 cc-haha”，或者用平时的 cc-haha 图标打开。卸载、出问题怎么办、macOS 和 Linux 的用法，以及它是怎么做到不改 cc-haha 的，见 [换肤器说明](apps/manager/)。

“主题 → 版本与更新”支持检查正式 GitHub Release、下载后下次启动安装，以及默认关闭的自动更新。旧版需先手动运行一次新版 setup；现在也可以用本地程序包反复测试更新。见 [更新与测试说明](docs/manager-updates.md)。

界面风格采用“大类 → 设计小类 → 具体皮肤 → 个人微调”：六个大类、十二种配方可在工坊 DIY、导出再修改，在桌面也能按皮肤选个人风格。材质、消息、输入框、圆角和动态一起变化，分类与背景题材、明暗分开。见 [风格与 DIY](docs/interface-styles.md)。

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
- **不允许任意 CSS、脚本和外部链接。** 主题包里每个值都按固定格式校验：动效是从九种里选一种、挂件是从五个位置里选一个，装陌生人的主题也安全。

主题包格式见 [docs/theme-format.md](docs/theme-format.md)。

自己的图片、配色和部件外观可以打成主题包，不必从预设开始。任意脚本、全新布局运行器、Live2D 和一键换装尚未实现；不能把任意作品文件夹压成 ZIP 后直接运行。见[自定义作品的边界](docs/desktop-presentation.md#自定义作品规划未实现)。

## 参与

欢迎提 Issue 和 PR，先看 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 许可

代码使用 [MIT](LICENSE)。主题里的图片等素材各自声明许可，官方主题为 CC0 1.0，详见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md)。

本项目是社区项目，不是 cc-haha 官方出品。换肤器不包含、不修改、不分发 cc-haha 的任何文件，它启动的是你自己安装的 cc-haha。cc-haha 自 2026-10-15 起改用 cc-haha Community Source License 1.0；[integrations/cc-haha](integrations/cc-haha/) 里的补丁中我们写的代码按 MIT 提供，但打上补丁构建出来的是 cc-haha 的修改版，适用 cc-haha 的许可（详见那里的“许可”一节）。本仓库不分发改过的 cc-haha 程序，试用脚本只在你自己的电脑上构建。
