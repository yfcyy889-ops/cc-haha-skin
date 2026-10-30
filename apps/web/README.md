# apps/web

cc-haha-skin 的网站：首页、主题库、作品页。主题工坊在 [apps/studio](../studio/)，构建时放到 `/studio/`。

```bash
npm run dev          # 网站 + 后端（投稿、审核、收藏）
npm run site         # 只有页面
npm run check:site   # 浏览器检查（需要 Playwright）
```

线上地址：<https://cc-haha-skin.cc-haha-skin.workers.dev/>（部署见根目录的 `deploy-cloudflare.cmd`）。

## 结构

```
index.html           首页
themes/index.html    主题库
theme/index.html     作品页（?id=主题 id，或 ?code=主题码）
help/index.html      帮助：做主题、用主题、装进 cc-haha、恢复、隐私、许可、支持情况
submit/ me/ review/ author/   投稿、我的作品和收藏、审核、作者页（需要后端：npm run dev）
assets/              页面脚本和样式（site.css 是全站共用的外观，home/gallery/detail/help.css 各管一页）
shared/              和工坊共用：preview.js/.css（cc-haha 界面示意）、drafts.js（本机草稿）
data/official.json   官方主题在网站上的说明和标签
data/demo-works.json 演示数据：虚构作者的示例作品，投稿上线后删除
```

页面是浏览器直接加载的 ES 模块，没有依赖。链接都用相对路径，整个 `dist/site` 放在任何子目录下都能用。

## 原则

- 不登录也能浏览、试用、制作和导出；图片只在浏览器里处理。
- 不造社区数字：没有真实数据时不显示热度、下载量、收藏数。
- 演示数据处处标明。
- cc-haha 界面是示意图，标明对应的 cc-haha 版本。

## 外观

网站是一间“展厅”：主题是挂在墙上的作品，网站只做墙（暖白或夜色的底）、衬纸（作品外面一圈象牙色的边）和说明牌（衬线字的标题、等宽字的小标签），再加一条黄铜色的细线做点缀。真正的颜色只来自正在展示的主题——首页首屏会借用当前主题的画、底色、文字色和强调色，其他页面保持中性。

- 颜色、字体、圆角都是 `assets/site.css` 顶部的变量；工坊（`apps/studio/index.html`）用同一组值。改一处要两处一起改。
- 标题用 Noto Serif SC 的子集（只含网站用到的字，约 150 KB），正文用系统黑体。改了标题或官方主题名后，运行 `python scripts/fonts/subset-serif.py <NotoSerifSC[wght].ttf>` 重新生成；漏掉的字会用系统宋体显示，不会出错。
- 首页首屏的文字放在主题自己的底色上（`t1`/`t2` 配 `bg`，按钮是 `on-ac` 配 `ac`），这几对颜色已经过主题的可读性检查。
- 浅色、深色（跟随系统）、390 px 手机宽度、减少动态效果、高对比度模式都要能用；`npm run check:site` 会在 1440 / 1024 / 390 三种宽度下检查。
