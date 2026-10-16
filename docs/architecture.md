# 架构

```
                        packages/engine
  contract  generate  palette  pack  theme-file  share-code  exports  names
         |                      |                          |
   apps/web + apps/studio    apps/api (planned)    integrations/cc-haha
   site and studio           submissions, review   cc-haha main process + UI
         |                      |                          |
         +------- theme pack .zip (docs/theme-format.md) --+
```

三处用的是同一份规则：网站和工坊在浏览器里，后端在服务器上，补丁在 cc-haha 的主进程里。

## packages/engine

- TypeScript，只用浏览器和 Node 都有的标准接口（`crypto.subtle`、`DecompressionStream`、`TextEncoder`），没有依赖。
- 只用可擦除的类型语法（不用 `enum`、`namespace`），Node 22.18+ 可以直接运行 `.ts` 文件。
- `contract.ts` 是和 cc-haha 之间的约定。`test/fixtures/cc-haha-builtin-palettes.json` 记录了 cc-haha 内置的六套配色；cc-haha 增删变量时，测试会先失败。
- `theme-file.ts` 把一个主题（几个生成参数、手动改过的颜色、背景摆放）写成 theme.json 和 manifest.json，也负责读回。工坊导出、网站构建和测试都用它，所以“导出 → 打开 → 再导出”得到同一个包。

## 网站和工坊（apps/web、apps/studio）

`npm run site` 运行 `scripts/build-site.mjs`，把下面这些拼成 `dist/site/`，再用 `scripts/serve.mjs` 在本机打开：

| 地址 | 来自 | 内容 |
| --- | --- | --- |
| `/` | `apps/web/index.html` | 首页 |
| `/themes/` | `apps/web/themes/` | 主题库 |
| `/theme/?id=…`、`/theme/?code=…` | `apps/web/theme/` | 作品页；`code` 是只含配色的主题码 |
| `/help/` | `apps/web/help/` | 帮助 |
| `/submit/`、`/me/`、`/review/`、`/author/` | `apps/web/…` | 投稿、我的作品和收藏、审核、作者页（需要后端） |
| `/studio/` | `apps/studio/` | 主题工坊 |
| `/shared/` | `apps/web/shared/` | 网站和工坊共用：cc-haha 界面示意（`preview.js/.css`）、本机草稿（`drafts.js`）、中英文（`lang.js`、`i18n.js`、`i18n/en.js`） |
| `/engine/` | `packages/engine/src/` | 用 Node 自带的 `stripTypeScriptTypes` 去掉类型，浏览器直接加载 |
| `/data/catalog.json`、`/packs/`、`/media/` | `themes/`、`apps/web/data/` | 主题目录、每个主题的 `.zip` 和背景图 |

- **构建时读回每个主题包。** 目录里的每一项都是先打成 `.zip`，再用工坊同一个读取函数读回来生成的；任何一条可读性规则不过，构建就停下。用户下载到的就是被检查过的那个文件。
- **演示数据。** `apps/web/data/demo-works.json` 里是虚构作者的示例作品，用来测试主题库、作品页和以此制作。页面上每一件都标着“演示”。投稿功能上线后删除。
- **草稿在浏览器里。** 工坊的草稿存在 IndexedDB（`shared/drafts.js`），图片以 Blob 存放。任何“带进一个主题”的动作（以此制作、打开主题包、主题码、链接、首页拖图）都新建一份草稿。
- **为什么暂时不用框架。** 原计划网站用 React + Vite。现在的页面量不大，用原生 ES 模块写，贡献者不用安装任何东西，构建也只是复制文件。等账号、投稿这些需要较多状态的功能开工时，再评估是否引入框架；共用的部分（引擎、示意界面、草稿）都是普通模块，到时可以直接复用。
- **中文和英文。** 页面用中文写，中文本身就是键：脚本里写 `t('发现主题')`，页面里的静态文字由 `translatePage()` 就地替换（句子里带链接或代码的，整句按 HTML 查）。英文全在 `apps/web/shared/i18n/en.js` 一个文件里。语言由 `shared/lang.js` 在画页面之前决定：地址里的 `?lang=en|zh`（会记住），然后是上次的选择，最后看浏览器语言。英文页面在翻译完之前不显示，不会闪一下中文。官方主题和演示作品的英文名称、标签、介绍写在各自的数据文件里（`en` 字段），社区作品按作者写的原样显示。后端的检查结果除了中文 `detail`，还带模板 `detailKey` 和参数 `params`，网站按模板翻译。工坊用英文时，默认主题名和主题包里的 README 也是英文，`theme.json` 不变，所以主题包的 id 不随语言变。
- **浏览器检查。** `npm run check:site` 用 Playwright 打开每个页面（1440 / 1024 / 390 宽），检查脚本错误和横向滚动，并把主要流程走一遍；再用英文把所有页面、工坊的面板和社区流程走一遍，词典缺词或页面上还有中文都会失败。`npm test` 里的 `scripts/test/i18n.test.mjs` 检查脚本、后端和引擎会显示的每句中文都有英文。

## apps/api

社区后端：GitHub 登录、投稿、自动检查、人工审核、不可变版本、收藏、举报、下架、删除账号。

- `src/` 只用 Web 标准的 `Request`/`Response`，存储只通过两个接口（`types.ts`）：一个 SQL 数据库、一个文件存储。
- `node/`：`node:sqlite` + 文件夹，网站和接口在同一个端口（同源，登录 cookie 才好用）。`npm run dev` 用于本机，`npm start` 用于服务器。
- `worker/`：Cloudflare Workers，D1 + R2，页面走 Workers 静态资源，`/api/*` 先交给后端。还没在真实账号上部署过。
- 投稿检查用引擎的同一套规则（`src/checks.ts`），再加发布才需要的几项：不许多余文件、图片不带 EXIF/XMP、不是动图、改作许可、版本号递增。
- 页面通过 `api/health` 判断有没有后端：静态托管时这是构建出的一个静态文件（`{"api":0}`），有后端时由后端回答。所以同一份 `dist/site` 既能静态托管，也能配后端。

详见 [apps/api/README.md](../apps/api/README.md)。

## integrations/cc-haha

给 cc-haha 加原生“导入主题”功能的原型，照着 cc-haha 现有的自定义桌宠实现：主进程校验并存到 `~/.claude/cc-haha/themes/`，界面只把校验过的值写成 CSS 变量。详见该目录的 README。

## 为什么只依赖颜色变量

cc-haha 更新很快，界面的 class 名和页面结构经常变。颜色变量这一层在一次大改版里名字一个都没变，所以主题只依赖这一层；需要按区域定制时，由 cc-haha 提供稳定的区域标记，而不是让主题去猜页面结构。

网站里的 cc-haha 界面是按 v0.7.3 的布局画出来的示意图，不是 cc-haha 本身；页面上凡是出现它的地方都这样标注。颜色就是 cc-haha 的 61 个变量；带背景图时，只有主区域和侧栏（含标签栏）透出图片，透明度用引擎的 `ccHahaSurfaces()` 算，和装上原型补丁的 cc-haha 一致（2026-10-15 在官方 v0.7.3 上核对过）。
