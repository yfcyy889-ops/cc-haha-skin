# cc-haha-skin

[English](README.en.md) · 中文

给 [cc-haha](https://github.com/NanmiCoder/cc-haha) 换皮肤：整窗的背景图、跟着图片调好的配色，浅色、深色都看得清。用换肤器打开你电脑上原版的 cc-haha，左下角点“主题”就能换；也可以放一张自己的图，做一套主题。

![夜港主题下的 cc-haha](docs/images/manager-harbor-home-zh.webp)

> **开发中，尚未发布。** 现在能用的：**换肤器**（测试版，在官方 cc-haha 0.7.3 上测过；Windows 安装脚本等待真机实测）、七个官方主题、在你电脑上运行的网站（首页、主题库、作品页、主题工坊，以及投稿、审核、收藏的后端）和主题引擎。网站还没有上线；不带后端运行时，主题库里除官方主题外都是标明了的演示数据。
>
> 本项目是社区项目，不是 cc-haha 官方出品。

## 现在能做什么

| 能力 | 状态 |
| --- | --- |
| 换肤器：用原版 cc-haha 打开，左下角“主题”里换主题、导入主题包、回到原版；不改 cc-haha 的任何文件 | 测试版：Linux 上逐项测过，Windows 一键安装（`cc-haha-skin-setup.cmd`）等待实测，macOS 未测 |
| 七个官方主题：晨山、夜港、纸本、苔原、极光、星河、落日，每个都有原创背景画（CC0） | 可用 |
| 主题工坊：放一张图，自动给出 3 套配色，可以拖动构图、调透明度 | 可在本地运行 |
| 网站和工坊中英文：按浏览器语言自动选，右上角可以切换 | 可用 |
| 可读性检查：每套配色浅色、深色各 14 条对比度规则，不过的一键修复 | 可用 |
| 背景上的文字可读性：按图片实际像素测阅读区的对比度 | 可用 |
| 导出主题包 `.zip`，重新打开接着改；导出 → 打开 → 再导出得到同一个包 | 可用 |
| 多份草稿：自动保存在本机浏览器，打开别的主题不会覆盖手上的 | 可用 |
| 主题库：按明暗、色系、有没有背景图筛选，点开看套在界面上的效果 | 本地预览版，作品为演示数据 |
| 作品页：许可说明、改作关系、下载、以此制作 | 本地预览版 |
| 主题码和分享链接：一串文字分享一套配色 | 可用（链接要等网站上线才能发给别人） |
| 投稿、自动检查、人工审核、发布新版本、收藏、举报、下架、删除账号 | 本地可用（`npm run dev`），还没部署上线 |
| GitHub 登录 | 代码完成并有测试；需要你建一个 GitHub 登录应用才能用 |
| 部署到 Cloudflare 或自己的服务器 | 代码和步骤写好了，还没在真实环境部署过，见 [apps/api](apps/api/) |
| 同一套配色导出到 VS Code、Windows Terminal、Ghostty | 实验 |
| cc-haha 原生支持自定义主题 | 给 cc-haha 的提议（原型补丁），未合并；开发者可以用 `try-cc-haha.cmd` 在 Windows 上构建试用版，见 [integrations/cc-haha](integrations/cc-haha/) |

## 看起来什么样

| 纸本，浅色 | “主题”面板 |
| --- | --- |
| ![纸本主题下的 cc-haha](docs/images/manager-ink-home-zh.webp) | ![左下角的“主题”面板](docs/images/manager-panel-zh.webp) |

![夜港主题下的对话页](docs/images/manager-harbor-chat-zh.webp)

上面这些是**官方 cc-haha v0.7.3**（没有任何修改）通过换肤器打开、在它自己的“主题”面板里选的主题，由 [apps/manager/test/screenshots.ts](apps/manager/test/screenshots.ts) 拍摄；对话是测试用的示例。每张图怎么来的见 [docs/screenshots.md](docs/screenshots.md)。

![主题工坊：放一张图，选一套配色，看可读性](docs/images/site-studio-zh.webp)

这张是本仓库网站在本机运行时的主题工坊。

## 装进 cc-haha（Windows）

1. 下载本项目（GitHub 上 **Code → Download ZIP**），解压。
2. 双击 `cc-haha-skin-setup.cmd`。它会找到你装的 cc-haha，在桌面和开始菜单放一个 **“cc-haha（主题版）”**。不联网、不需要管理员权限。
3. 先完全退出正在运行的 cc-haha（包括托盘图标），再点“cc-haha（主题版）”，在左下角“主题”里选一个。

想回到原版：在“主题”里选“原版 cc-haha”，或者用平时的 cc-haha 图标打开。卸载、出问题怎么办、macOS 和 Linux 的用法，以及它是怎么做到不改 cc-haha 的，见 [换肤器说明](apps/manager/)。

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
scripts/art          官方主题的背景画（程序生成，CC0）
integrations/cc-haha 给 cc-haha 的提议：原生支持自定义主题的原型补丁
docs/                主题包格式、架构、安装、隐私
```

## 主题能改什么、不改什么

主题只改外观：cc-haha 的 61 个颜色变量（浅色、深色各一套）、一张铺满窗口的背景图，以及背景从侧栏、新会话页、对话两侧透出来的程度。有文字的地方会留一层底，按图片的实际像素保证看得清。之后会逐步开放更多区域样式、字体、装饰，见 [ROADMAP](ROADMAP.md)。

有三件事故意不做：

- **不挪按钮、不改布局。** 装任何主题 cc-haha 都一样好用，cc-haha 升级后主题也不会坏。
- **不让审批框和高风险提示变得难认。** 任何主题下都保持清楚。
- **不允许任意 CSS、脚本和外部链接。** 主题包里每个值都按固定格式校验，装陌生人的主题也安全。

主题包格式见 [docs/theme-format.md](docs/theme-format.md)。

## 参与

欢迎提 Issue 和 PR，先看 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 许可

代码使用 [MIT](LICENSE)。主题里的图片等素材各自声明许可，官方主题为 CC0 1.0，详见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md)。

本项目是社区项目，不是 cc-haha 官方出品。换肤器不包含、不修改、不分发 cc-haha 的任何文件，它启动的是你自己安装的 cc-haha。cc-haha 自 2026-10-15 起改用 cc-haha Community Source License 1.0；[integrations/cc-haha](integrations/cc-haha/) 里的补丁中我们写的代码按 MIT 提供，但打上补丁构建出来的是 cc-haha 的修改版，适用 cc-haha 的许可（详见那里的“许可”一节）。本仓库不分发改过的 cc-haha 程序，试用脚本只在你自己的电脑上构建。

跨项目工程经验可按需参考 [AI-Engineering-Lab](https://github.com/yfcyy889-ops/AI-Engineering-Lab)。仅查阅与当前任务相关的内容，项目自身的规范与验收要求优先。
