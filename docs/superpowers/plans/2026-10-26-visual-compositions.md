# Visual Compositions Implementation Plan

> 执行使用 subagent-driven-development：按文件分工并行实现，完成后独立审查。

**Goal:** 把已有风格升级为整套界面构图，并在网站中可比较、可继续制作。

**Architecture:** 共享引擎纯函数生成受控部件 CSS，桌面和预览使用既有适配表。网站比较仅使用已有主题数据，工坊沿用已验证的导入和草稿流程。

**Tech Stack:** 原生 TypeScript/JavaScript/CSS；Node 24；既有 Playwright 检查。

**Spec:** `docs/superpowers/specs/2026-10-26-visual-compositions-design.md`

## Global Constraints

- 不改个人对话/记忆/配置，不启动真实 cc-haha，不扩大作者 CSS 语法。
- 缺 profile 的旧包原样；显式关闭装饰必须生效；作者 CSS 优先。
- 中英、明暗、键盘、窄屏均保持可用；无远端字体/纹理依赖。

## Review Focus

- profile 查询参数不能覆盖恢复的旧草稿。
- 审批卡嵌入阅读区时仍不被装饰/排版规则命中。
- SVG 背景不能截获输入/焦点，长标题和窄屏不能溢出。
- 两个比较实例的 CSS、效果、异步背景分析不能互相污染。
- 关闭装饰/减少动态及作者 CSS 不被新增层覆盖。

### 1. 共享构图

- [x] 新建 `packages/engine/src/composition.ts` 与 `packages/engine/test/composition.test.ts`，使用既有 Presentation/PresentationParts。
- [x] 在 `skin.ts`、`preview.js`、`index.ts` 接入，受限 CSS 仍最后执行。
- [x] 验证旧包空输出、完整范围、关装饰、无远端内容与原生适配的实际样式。

### 2. 风格对照与制作入口

- [x] 新建 `apps/web/assets/style-compare.js` / `.css`，在首页接入，保留原有主题入口。
- [x] 在 `apps/studio/src/main.js` 仅成功 remix 新草稿时应用有效 profile。
- [x] 添加比较、双语/手机/键盘、无效参数、旧草稿保留与 ZIP 往返浏览器验证。

### 3. 验证与交付

- [x] 整理研究来源、设计取舍及截图，更新 README/变更日志与已有任务报告。
- [x] 完整 Node24 测试、类型检查、桌面和网站既有回归、新场景检查。
- [x] 独立审查修复；打本地更新包并校验；按授权更新网站，明确未验证的真实应用与账号功能边界。

## Delivery evidence (2026-10-26)

- Product commit: `cdcf5883868d6b13d34986664a7ae79d31adc731`; existing PR #10 is updated, not merged.
- Final full Node24 run: 227 passed, 0 failed, 1 PowerShell-dependent check skipped because PWSH was unset. The Windows group was then run with the bundled PowerShell 7: 4/4 passed, including that check. Earlier complete run with PWSH had 228/228 passed. No remaining skipped case is unverified.
- Root/manager type checks; 179 website cases; shared preview, workbench, style/DIY and official-pack checks passed. Final desktop renderer: 72 scene combinations plus 24 large-type/nested-permission cases passed.
- Comparison: 13/13 passed locally and on the live site, with no page errors or denied requests. Live browser checks allow only GET/HEAD; drafts and ZIP fixtures are local to the isolated browser.
- Twelve live assets match the built bytes; health and HTML CSP passed. Worker version: `022a4dae-c801-4284-882d-5aff245862d5` at the existing workers.dev URL. Existing D1/R2/secrets reused; GitHub login remains unconfigured.
- Local program package: `0.1.1-test.2`, 58 verified payload files; SHA-256 `3caa39e248a81f20870994bdbf753991ad82a4b3b099816fe5ed3042b2d5941c`. All payloads match the product commit; no installation or Release publication performed.
- Evidence: `../codex-report-2026-10-22/visual-compositions/` and the existing `../codex-report-2026-10-22/report.md`. Screenshots are isolated renderer fixtures, not personal cc-haha sessions.
