# cc-haha-skin

[English](README.en.md) · 中文

给 [cc-haha](https://github.com/NanmiCoder/cc-haha) 做主题：放一张图，得到一套浅色、深色都看得清的配色和背景，导出成主题包，装进 cc-haha。

> **开发中，尚未发布。** 现在能用的是在你电脑上运行的网站（首页、主题库、作品页、主题工坊，以及投稿、审核、收藏的后端）、主题引擎和五个官方主题。网站还没有上线；不带后端运行时，主题库里除官方主题外都是标明了的演示数据。“装进 cc-haha”需要 cc-haha 原生支持自定义主题，这一步还在原型阶段，见 [integrations/cc-haha](integrations/cc-haha/)。
>
> 本项目是社区项目，不是 cc-haha 官方出品。

## 现在能做什么

| 能力 | 状态 |
| --- | --- |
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
| 在 cc-haha 里导入主题包并生效 | 原型补丁，未合并进 cc-haha；Windows 上双击 `try-cc-haha.cmd` 可以构建一个带这个功能的试用版（不影响你平时用的 cc-haha） |

## 看起来什么样

![网站首页：两个入口和官方主题的实时预览](docs/images/site-home-zh.webp)

![主题工坊：放一张图，选一套配色，看可读性](docs/images/site-studio-zh.webp)

上面两张是本仓库网站在本机运行时的截图。

| 晨山，浅色 | 夜港，深色 |
| --- | --- |
| ![晨山主题下的 cc-haha](docs/images/cc-haha-dawn-zh.webp) | ![夜港主题下的 cc-haha](docs/images/cc-haha-harbor-zh.webp) |

这两张是**官方 cc-haha v0.7.3** 的界面，套上了原型补丁为这两个主题生成的样式（通过开发者工具注入）。它们不是从补丁源码构建出来的 cc-haha；从源码构建的实测截图，等 Windows 一键试用脚本在真机上跑过后补上。每张图怎么来的见 [docs/screenshots.md](docs/screenshots.md)。

## 快速开始

需要 Node.js 22.18 或更高版本，不需要安装任何依赖。

```bash
git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
cd cc-haha-skin
npm run dev         # 网站 + 后端，打开 http://127.0.0.1:5175 （开发模式登录，名字填 admin 是审核员）
npm run site        # 只有页面，不带后端
npm test            # 引擎、官方主题和后端的测试
```

图片只在你的浏览器里处理，不会上传。

## 仓库里有什么

```
packages/engine      主题引擎：配色生成、可读性规则、主题包读写与校验，没有依赖
apps/web             网站：首页、主题库、作品页（本地预览版）
apps/studio          主题工坊
apps/api             社区后端：登录、投稿、审核、收藏、举报（Node 或 Cloudflare 上跑）
themes/              官方主题，每个一个文件夹，带许可
integrations/cc-haha 给 cc-haha 的原生主题支持原型补丁
docs/                主题包格式、架构、安装、隐私
```

## 主题能改什么、不改什么

主题只改外观：cc-haha 的 61 个颜色变量和背景图（之后会逐步开放区域样式、字体、装饰，见 [ROADMAP](ROADMAP.md)）。

有三件事故意不做：

- **不挪按钮、不改布局。** 装任何主题 cc-haha 都一样好用，cc-haha 升级后主题也不会坏。
- **不让审批框和高风险提示变得难认。** 任何主题下都保持清楚。
- **不允许任意 CSS、脚本和外部链接。** 主题包里每个值都按固定格式校验，装陌生人的主题也安全。

主题包格式见 [docs/theme-format.md](docs/theme-format.md)。

## 参与

欢迎提 Issue 和 PR，先看 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 许可

代码使用 [MIT](LICENSE)。主题里的图片等素材各自声明许可，官方主题为 CC0 1.0，详见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md)。

本项目是社区项目，不是 cc-haha 官方出品。cc-haha 自 2026-10-15 起改用 cc-haha Community Source License 1.0；[integrations/cc-haha](integrations/cc-haha/) 里的补丁中我们写的代码按 MIT 提供，但打上补丁构建出来的是 cc-haha 的修改版，适用 cc-haha 的许可（详见那里的“许可”一节）。本仓库不分发改过的 cc-haha 程序，试用脚本只在你自己的电脑上构建。
