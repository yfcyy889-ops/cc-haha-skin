# 素材许可

代码许可（[MIT](LICENSE)）只管代码，不等于图片、字体等素材的授权。素材按下面的规则分别声明。

| 内容 | 许可 |
| --- | --- |
| 仓库里的代码、文档、脚本 | MIT |
| `themes/` 下的官方主题（配色和背景图） | 每个主题文件夹里的 `LICENSE.txt` 为准；目前五个都是 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)，背景图由程序生成 |
| `apps/web/assets/fonts/` 里的字体 | [SIL Open Font License 1.1](https://openfontlicense.org)：Bricolage Grotesque（Copyright 2022 The Bricolage Grotesque Project Authors）、JetBrains Mono（Copyright 2020 The JetBrains Mono Project Authors）。只保留了拉丁字符，许可全文在同一文件夹 |
| 主题工坊程序画出的背景图 | 和代码一起以 MIT 提供；你用它导出的主题，许可由你自己在主题包里填写 |
| `packages/engine/test/fixtures/cc-haha-builtin-palettes.json` | 摘自 cc-haha（MIT，Copyright (c) 2026 cc-haha）的内置配色，用于兼容测试 |
| `integrations/cc-haha/*.patch` | 本项目写的改动，按 MIT 提供。它改的 cc-haha v0.7.3 适用 cc-haha Community Source License 1.0，打上补丁构建出的程序是 cc-haha 的修改版，按那份许可使用，见 [integrations/cc-haha](integrations/cc-haha/README.md#许可) |

## 投稿主题的许可

将来社区投稿时，每个主题要在 `manifest.json` 的 `license` 里三选一：

- **CC0 1.0**：任何人可以自由使用、改作、再发布。
- **CC BY 4.0**：可以使用、改作、再发布，但要署原作者名。
- **仅个人使用**：可以下载使用，不允许改作和再发布。

投稿人要保证图片是自己创作的，或者来源的许可允许这样发布，并写明来源。不接受未经授权的他人作品、受版权保护的角色形象和真人照片。
