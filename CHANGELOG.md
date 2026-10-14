# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [未发布]

### 新增

- 主题引擎 `@cc-haha-skin/engine`：OKLCH 配色生成、从图片取色、14 条可读性规则与自动修复、背景上文字的像素级可读性测量、主题码、主题包 `.zip` 读写与安全检查、VS Code / Windows Terminal / Ghostty 配色导出（实验）。
- 引擎 `theme-file`：主题包的写入和读回放在一处；读回时把数字算不出来的颜色保留为手动修改，主题打开后和保存时一模一样。
- 主题包格式 `cc-haha-skin/theme@1`，兼容早期原型导出的 `haha-skin/theme@1`。
- 主题工坊 `apps/studio`：多份草稿存在浏览器的 IndexedDB 里，有草稿面板；从主题库以此制作、打开主题包、主题码和链接都会新建草稿，不覆盖正在改的；分享链接；许可可选 CC0；导出页显示“改自”。
- 网站本地预览版 `apps/web`（`npm run site`）：首页（两个入口、官方主题实时预览、拖一张图直接进工坊）、主题库（搜索，按明暗、色系、有无背景图、来源筛选，筛选条件写进地址）、作品页（三个场景和明暗切换的预览、许可说明、改作关系、下载、以此制作、主题码页面）、帮助页。主题库里的非官方作品是标明了的演示数据。
- 官方主题：晨山、夜港、纸本、苔原、极光（CC0 1.0）。
- cc-haha 原生导入主题的原型补丁 `integrations/cc-haha/`。
- `npm run check:site`：浏览器检查，每个页面 1440 / 1024 / 390 三种宽度，以及主要流程。

### 相对首个提交的变更

- CC0 主题允许改作；不认识的许可按最严格的处理，不会被当成“允许改作”。
- 主题包里的生成参数改为完整精度；晨山、夜港按各自保存的参数重新生成（分别有 2、3 个颜色变了一级），重新打开不再出现多余的“手动修改”。
- 草稿从 localStorage 搬到 IndexedDB；旧草稿会自动迁移一次。
- `npm run studio` 现在构建整个网站，工坊在 `/studio/`。`scripts/build-studio.mjs` 由 `scripts/build-site.mjs` 取代，构建结果在 `dist/site/`。
