# 架构

```
                             packages/engine
  contract  generate  palette  pack  theme-file  skin  share-code  exports  names
        |                    |                    |                     |
  apps/web + apps/studio   apps/api          apps/manager          integrations/cc-haha
  site and studio          submissions,      opens an unmodified   proposal: native
                           review            cc-haha in a theme    support in cc-haha
        |                    |                    |                     |
        +-------------- theme pack .zip (docs/theme-format.md) ---------+
```

四处用的是同一份规则：网站和工坊在浏览器里，后端在服务器上，换肤器在你的电脑上（借 cc-haha 自己的运行环境），补丁在 cc-haha 的主进程里。

## packages/engine

- TypeScript，只用浏览器和 Node 都有的标准接口（`crypto.subtle`、`DecompressionStream`、`TextEncoder`），没有依赖。
- 只用可擦除的类型语法（不用 `enum`、`namespace`），Node 22.18+ 可以直接运行 `.ts` 文件。
- `contract.ts` 是和 cc-haha 之间的约定。`test/fixtures/cc-haha-builtin-palettes.json` 记录了 cc-haha 内置的六套配色；cc-haha 增删变量时，测试会先失败。
- `skin.ts` 是 cc-haha 里看到的样子：`skinRegions()` 从主题包的透明度算出侧栏、新会话页、对话两侧、输入框各透出多少背景，以及标题后面那层底（`heroScrim`、`heroBacking`）；`buildSkinCss()` 用这些数和 `CC_HAHA_PARTS`（cc-haha 页面上的 `data-testid` 标记）生成换肤器放进 cc-haha 的样式。工坊的预览和可读性检查用的是同一组数，所以工坊里通过的，在 cc-haha 里也看得清。
- `style.ts`：界面细节（消息气泡、输入框发光、侧栏选中项、滚动条和选区、圆角）和按配色生成的代码高亮、终端颜色；`checkSyntax()` 按 cc-haha 的规则检查每种代码颜色。
- `decor.ts`：动效、挂件和桌宠的取值范围（种类、位置都是固定的几种），挂件和桌宠图片的检查，以及 cc-haha 桌宠的 `pet.json`。
- `ambient.ts`：画动效的画布（没有依赖，换肤器把它放进 cc-haha 的窗口，网站和工坊的预览也用它）。遵守“减少动态效果”，默认最多 30 帧/秒（网站的展示用 `maxFps: 60`）。所有动效共用一阵风，摆动、闪烁用各自种子的平滑噪声而不是正弦，做法写在文件开头的注释里。
- `image.ts`：不解码图片就读出格式、尺寸、是否动图、有没有拍摄信息；后端和主题包读取共用。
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
- `worker/`：Cloudflare Workers，D1 + R2，页面走 Workers 静态资源，`/api/*` 先交给后端。部署用 `scripts/deploy-cloudflare.mjs`（根目录 `deploy-cloudflare.cmd`）：建资源、生成 `wrangler.toml`、发布、设置 GitHub 登录、检查线上网站；密码类的值只经 wrangler 的标准输入交给 Cloudflare。还没在真实账号上部署过。
- 投稿检查用引擎的同一套规则（`src/checks.ts`），再加发布才需要的几项：不许多余文件、图片不带 EXIF/XMP、不是动图、改作许可、版本号递增。
- 页面通过 `api/health` 判断有没有后端：静态托管时这是构建出的一个静态文件（`{"api":0}`），有后端时由后端回答。所以同一份 `dist/site` 既能静态托管，也能配后端。

详见 [apps/api/README.md](../apps/api/README.md)。

## apps/manager

换肤器。用户的 cc-haha 不改一个文件，主题从外面放进去：

1. 用 cc-haha 自己的可执行文件以 `ELECTRON_RUN_AS_NODE=1` 运行 `src/run.ts`（Node 24，直接跑 `.ts`），不用另装 Node。Windows 上由一个本机编译的小启动程序 `cc-haha-skin.exe` 来做这一步，并把退出码翻译成对话框。
2. 换肤器再以 `--remote-debugging-pipe` 启动 cc-haha 本身，在 fd 3 / fd 4 上说 Chromium 调试协议（`src/cdp.ts`，以 NUL 分隔的 JSON）。不开端口。
3. `Target.setAutoAttach`（`waitForDebuggerOnStart`）让每个新窗口先停住；换肤器给它注册隔离环境里的脚本（`Page.addScriptToEvaluateOnNewDocument`，`worldName: cc-haha-skin`）和通信入口（`Runtime.addBinding`，只在这个环境里），再放行。所以窗口第一次画出来就已经是主题的样子，刷新后也还在。
4. 窗口里的 `src/renderer.js` 负责：把样式放进页面、给 `<html>` 加 `data-skin*` 属性、测量标题的位置（标题后面那层底画在 `body::after` 上）、左下角的“主题”按钮和面板。消息经 binding 发给换肤器，换肤器用 `Runtime.evaluate` 在同一个隔离环境里回话。
5. `src/library.ts` 管主题：官方主题来自仓库的 `themes/`，导入的以原样 `.zip` 存在数据文件夹，每次加载都用引擎重新检查；当前主题记在 `settings.json`。

只依赖 cc-haha 已有的东西：运行环境、61 个颜色变量、页面上的 `data-testid`。cc-haha 改了页面结构时，颜色照常，背景透出的位置可能不对；面板会提示“这个版本还没核对过”（`SKIN_VERIFIED_VERSIONS`）。端到端测试（`test/e2e.test.ts`）在真的 cc-haha 上跑，换版本时先跑它。详见 [apps/manager/README.md](../apps/manager/README.md)。

## integrations/cc-haha

给 cc-haha 的提议：原生“导入主题”功能的原型，照着 cc-haha 现有的自定义桌宠实现：主进程校验并存到 `~/.claude/cc-haha/themes/`，界面只把校验过的值写成 CSS 变量。如果 cc-haha 接受，换肤器就不再需要。详见该目录的 README。

## 主题依赖 cc-haha 的哪些部分

cc-haha 更新很快，界面的 class 名和页面结构经常变。颜色变量这一层在一次大改版里名字一个都没变，所以**主题包**只写颜色、图片和几个透明度，不写选择器、不写 CSS。页面结构只出现在一个地方：引擎的 `CC_HAHA_PARTS`，优先用 cc-haha 自己的 `data-testid`。cc-haha 改版时只改这一处，已经发布的主题包不用动。

网站里的 cc-haha 界面是按 v0.7.3 的布局画出来的示意图，不是 cc-haha 本身；页面上凡是出现它的地方都这样标注。颜色就是 cc-haha 的 61 个变量；背景透出的程度用引擎的 `skinRegions()` 算，和换肤器在 cc-haha 里用的是同一组数（2026-10-16 在官方 v0.7.3 上核对过）。
