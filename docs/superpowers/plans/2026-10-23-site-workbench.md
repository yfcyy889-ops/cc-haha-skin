# Site workbench implementation plan

> Inline execution with superpowers:executing-plans; verify each meaningful behavior before claiming it works.

**Goal:** 美化首页/主题库并提供有独立布局的创作工作台。
**Architecture:** 保留原生页面和共享预览，增加独立页面 CSS 及少量视图状态，不迁移框架或修改主题合约。
**Tech Stack:** HTML/CSS/ES modules、现有 Node TS 引擎、可选 Playwright/Chromium。
**Spec:** ../specs/2026-10-23-site-workbench-design.md

## Global constraints

零 npm 运行时依赖；双语；390px 无横向溢出；既有字段、草稿、导入导出、六大类十二小类和隐私承诺保持；不碰原版 cc-haha 数据；不购买域名或自动合并。

## Review focus

长英文标题和小屏；阶段切换或专注模式丢数据/键盘焦点；隐藏面板误触发保存；已有图片/草稿重开；主题库无作品和网络错误状态。

## 2026-10-24 继续执行

- [x] 固定 API 测试辅助函数的 ZIP 时间，复测既有失败，不改产品去重规则。
- [x] 扩展工作台浏览器检查：首页三场景保持主题/明暗；桌面分隔条鼠标/键盘调整、重置、专注切换保留高度和草稿；确认旧构建先失败。
- [x] 在 home.js/index.html/home.css 增加场景控件；在 studio main.js/index.html/workbench.css 增加只属视图的工具台分隔条，补英文字典。
- [x] 检查截图和短屏/双语/手机，运行完整测试、既有网站及风格检查、独立审查；之后完成下面交付清单。

- [x] 新增 scripts/check-site-workbench.mjs，确认现有网站缺少新交互而失败。
- [x] 首页和全站样式：独立版式、实际作品、明暗与分类入口；主题库筛选侧栏。
- [x] 工坊结构/样式：阶段导航、画布、下方工具；专注预览与键盘切换，不改创作数据模型。
- [x] 补齐字典；构建并通过新检查、既有网站流程和风格/草稿/ZIP 检查，检查截图与小屏/英文/深色。
- [x] 完整测试/类型检查、独立只读审查、修正确认问题。
- [x] 更新现有外部任务记录，提交、推送独立分支并创建 PR；在授权范围内验证上线，OAuth 状态如实报告。

2026-10-24 验证：npm test 183/183，0 跳过（含 PowerShell/C# 隔离用例）；既有 check-site 179/179；check-style-profiles 与 check-site-workbench 全过；根/manager TypeScript 通过，git diff --check 通过。独立审查覆盖分隔条短屏/手机往返/ARIA/键盘边界，无新增问题。直接在受限沙箱运行 API 测试曾因临时目录 rename EPERM 失败，同一测试在既有沙箱外测试方式下 19/19，通过后完整套件 183/183；没有为环境问题修改产品文件操作规则。生产 OAuth 尚待用户配置，不等同完整上线冒烟通过。

交付：PR https://github.com/yfcyy889-ops/cc-haha-skin/pull/10，保持未合并。功能提交 972a97e0031ff10380937643bc34a69cbf759710 已发布至 https://cc-haha-skin.cc-haha-skin.workers.dev，Worker 版本 a7c2e486-1e6b-4e32-b8f9-4d75db571aaa；原脚本基础检查及独立匿名生产浏览器检查通过，首页/主题库/工作台/手机交互、6 个关键资源逐字节一致，0 页面错误。复用原 D1/R2/网站密钥；GitHub 凭据配置跳过，未验证真实登录、投稿和审核。仅文档补充不改变已发布代码。

文案跟进：按用户反馈精简首页及英文，更新首页实拍示意截图，追加到同一未合并 PR。完整 npm test 183/183；浏览器检查发现安装段落含 code/link 需要整句翻译，补齐后双语/手机/场景/工作台检查通过，最终词典测试通过。后续生产版本与实际验证记入既有外部 report.md。
