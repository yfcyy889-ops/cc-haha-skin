# 架构

```
           ┌──────────────── packages/engine ────────────────┐
           │ contract   61 个变量、取值格式、背景规则          │
           │ generate   OKLCH 配色生成、可读性规则与修复       │
           │ palette    从图片取色，给出 3 套候选              │
           │ pack       .zip 读写、安全检查、清单校验          │
           │ share-code / exports / names                     │
           └──────┬──────────────┬───────────────┬────────────┘
                  │              │               │ 同一份规则
           apps/studio      apps/web (规划)   integrations/cc-haha
           本地工坊          网站 + apps/api   cc-haha 主进程与界面
                  │              │               │
                  └──── 主题包 .zip（docs/theme-format.md）────┘
```

## packages/engine

- TypeScript，只用浏览器和 Node 都有的标准接口（`crypto.subtle`、`DecompressionStream`、`TextEncoder`），没有依赖。
- 只用可擦除的类型语法（不用 `enum`、`namespace`），Node 22.18+ 可以直接运行 `.ts` 文件。
- `contract.ts` 是和 cc-haha 之间的约定。`test/fixtures/cc-haha-builtin-palettes.json` 记录了 cc-haha 内置的六套配色；cc-haha 增删变量时，测试会先失败。

## apps/studio

本地主题工坊。`scripts/build-studio.mjs` 用 Node 自带的 `stripTypeScriptTypes` 把引擎转成浏览器能直接加载的 ES 模块，放到 `apps/studio/engine/`（生成文件，不提交）。`scripts/serve.mjs` 是一个只读的本地静态服务器。

## apps/web 与 apps/api（规划中）

- 网站：React + Vite，和 cc-haha 的技术栈一致。不登录也能浏览、制作和导出；图片只在浏览器里处理。
- 后端：负责 GitHub 登录、投稿、审核、不可变版本和举报。投稿先过引擎的自动检查，再人工审核。
- 引入依赖后会加上包管理器的工作区配置；在那之前仓库不需要安装任何东西。

## integrations/cc-haha

给 cc-haha 加原生“导入主题”功能的原型，照着 cc-haha 现有的自定义桌宠实现：主进程校验并存到 `~/.claude/cc-haha/themes/`，界面只把校验过的值写成 CSS 变量。详见该目录的 README。

## 为什么只依赖颜色变量

cc-haha 更新很快，界面的 class 名和页面结构经常变。颜色变量这一层在一次大改版里名字一个都没变，所以主题只依赖这一层；需要按区域定制时，由 cc-haha 提供稳定的区域标记，而不是让主题去猜页面结构。
