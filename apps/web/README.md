# apps/web（本地预览版）

cc-haha-skin 的网站：首页、主题库、作品页。主题工坊在 [apps/studio](../studio/)，构建时放到 `/studio/`。

```bash
npm run dev          # 网站 + 后端（投稿、审核、收藏）
npm run site         # 只有页面
npm run check:site   # 浏览器检查（需要 Playwright）
```

网站还没有上线；现在只能在自己电脑上运行。

## 结构

```
index.html           首页
themes/index.html    主题库
theme/index.html     作品页（?id=主题 id，或 ?code=主题码）
help/index.html      帮助：做主题、用主题、装进 cc-haha、恢复、隐私、许可、支持情况
submit/ me/ review/ author/   投稿、我的作品和收藏、审核、作者页（需要后端：npm run dev）
assets/              页面脚本和样式（site.css、site.js、home.js、gallery.js、detail.js）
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
