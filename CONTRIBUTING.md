# 参与贡献

谢谢你愿意帮忙。项目还在早期，结构可能会变；动手做大改动前，先开一个 Issue 说一下想法。

## 准备

- Node.js 22.18 或更高（见 `.nvmrc`）。
- 不需要安装依赖：引擎用 TypeScript 写，靠 Node 自带的类型擦除直接运行；网站和工坊是浏览器直接加载的 ES 模块。

```bash
npm test             # 引擎测试 + 官方主题检查
npm run dev          # 网站 + 后端，http://127.0.0.1:5175 ，数据在 .data/dev（开发模式登录，名字 admin 是审核员）
npm run site         # 只有页面，不带后端
npm run typecheck    # 严格类型检查（会临时下载 TypeScript）
npm run check:site   # 浏览器检查：每个页面三种宽度、主要流程（需要 Playwright，见下）
```

`check:site` 用 Playwright 驱动 Chromium，仓库本身不依赖它。第一次运行前装一次：`npm i -g playwright && npx playwright install chromium`。截图在 `dist/check/`。

## 原则

- **引擎不加运行时依赖。** 它要同时跑在浏览器、后端、换肤器（cc-haha 自带的 Node）和 cc-haha 主进程里。
- **规则只写一份。** 颜色变量清单、取值格式、可读性规则都在 `packages/engine`；网站、后端、换肤器和 cc-haha 补丁都用同一套。
- **改 `packages/engine/src/contract.ts` 时，同步改 `integrations/cc-haha/` 里的补丁**，并在 PR 里说明。
- **主题包不支持任意选择器与自由 CSS**，仅通过 cc-haha 的颜色变量层、声明式外观参数及受严格白名单校验的有限部件 CSS 生效。cc-haha 的页面结构只写在引擎的 `CC_HAHA_PARTS` 一处，优先用 `data-testid`；改它（或 cc-haha 出了新版本）要在真的 cc-haha 上跑一遍换肤器的端到端测试，见 [apps/manager/README.md](apps/manager/README.md#测试)。
- **换肤器不改 cc-haha 的文件，不开网络端口。** 和 cc-haha 之间只用调试管道；页面里的部分只在隔离环境里运行；页面发来的消息逐条校验。
- **测试跟着改动走。** 修 bug 先写一个能复现的测试。
- **后端只用 Web 标准接口**（`Request`/`Response`、`crypto.subtle`），存储只通过 `apps/api/src/types.ts` 的两个接口，这样 Node 和 Cloudflare 两边都能跑。
- **界面文字中英两份。** 照常写中文；脚本里的文字用 `t('…')` 包起来（带变量写成 `t('{n} 个主题', { n })`），再把英文加进 `apps/web/shared/i18n/en.js`。`node scripts/i18n-keys.mjs` 列出缺的词，`npm test` 和 `npm run check:site` 会拦住漏掉的。

## 提交主题

官方主题放在 `themes/<英文小写名>/`，步骤见 [themes/README.md](themes/README.md)。要求：

- 浅色、深色两套都通过全部可读性规则（`npm test` 会检查）。
- 背景图是你自己做的，或来源许可允许再发布；写明许可和来源。
- 不提交真人照片、他人作品或受版权保护的角色形象。

## 提交 PR

- 一个 PR 做一件事，标题说清楚改了什么。
- 说明影响范围和你怎么测的；界面改动附截图，并说明是实测还是示意。
- 提交前跑一遍 `npm test`；改了网站或工坊，再跑一遍 `npm run check:site`。
- PR 与推送到 `main` 会自动运行 [`.github/workflows/ci.yml`](.github/workflows/ci.yml)（Ubuntu + Node 24：i18n 键检查、引擎/后端/MCP/换肤器非 E2E 及跨平台脚本测试）；Windows 专属脚本测试与 `npm run check:site` 仍需在本地复跑。

## 发版（维护者）

```bash
npm run release -- --version 0.1.0
```

在 `dist/release/v0.1.0/` 准备好要附在 GitHub Release 上的文件：官方主题包、换肤器程序更新包、cc-haha 原型补丁、`SHA256SUMS.txt`，以及从 `CHANGELOG.md`“未发布”一节整理出的 `RELEASE-NOTES.md`。脚本只准备文件，不联网；建 Release、上传附件由人在 GitHub 上手动做。发版前整理 `CHANGELOG.md` 并更新 `apps/manager/version.json`。换肤器只检查正式 Release，不追踪每次提交和合并，详见 [发布与本地测试约定](docs/manager-updates.md)。

## 行为准则

就事论事，友善待人。骚扰、歧视和人身攻击的内容会被删除。
