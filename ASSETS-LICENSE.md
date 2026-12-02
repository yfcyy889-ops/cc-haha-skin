# 素材许可

代码许可（[LICENSE](LICENSE)：引擎、换肤器、本地 MCP 与脚本为 [MIT](LICENSE-MIT)，网站前后端与工坊为 [GNU AGPL-3.0-or-later](LICENSE-AGPL-3.0)）只管代码，不等于图片、字体或品牌标识的授权（见 [TRADEMARK.md](TRADEMARK.md)）。素材按下面的规则分别声明。

| 内容 | 许可 |
| --- | --- |
| `packages/engine/`、`apps/manager/`、`apps/mcp/`、`scripts/` 代码与文档 | [MIT](LICENSE-MIT) |
| `apps/web/`、`apps/studio/`、`apps/api/` 网站前端、主题工坊与社区后端 | [GNU AGPL-3.0-or-later](LICENSE-AGPL-3.0)（网络运行需向用户提供完整对应源码） |
| 站点品牌名称、`cc-haha-skin.com` 域名与官方标识 | 保留所有权利，详见 [TRADEMARK.md](TRADEMARK.md) |
| `themes/` 下的内置主题（配色和背景图） | 按各目录的 `manifest.json` 和 `LICENSE.txt` 使用。共 35 套，其中 30 套标记为 CC0 1.0（含 2026-11-27 新增的首页看板《朱砂纸阁 · 暖昼工坊》及《云海星港 · 晨曦浮岛》）；5 套 AI 拟人/萌猫主题（Claude 娘 · 银杏书廊、GPT 龙娘 · 紫藤云阶、DeepSeek 鲸鱼娘 · 深海研究舱、Gemini 猫娘 · 双子星殿、桌沿萌猫 · 午后猫咖）标记为仅个人使用。 |
| `apps/web/assets/gallery/` 里的主题预览 | 由本项目皮肤引擎、官方主题与合成界面内容生成；其中背景图沿用对应主题的素材许可 |
| `apps/web/assets/fonts/` 里的字体 | [SIL Open Font License 1.1](https://openfontlicense.org)：Bricolage Grotesque（Copyright 2022 The Bricolage Grotesque Project Authors）、JetBrains Mono（Copyright 2020 The JetBrains Mono Project Authors），只保留了拉丁字符；Noto Serif SC（Copyright 2012 Google Inc.），取 SemiBold 并只保留网站用到的字（`scripts/fonts/subset-serif.py`）。许可全文在同一文件夹 |
| 主题工坊程序画出的背景图 | 生成器代码属于 `apps/studio/`（[GNU AGPL-3.0-or-later](LICENSE-AGPL-3.0)）；你在工坊中按自己配色导出的背景图片与主题包，许可由你自己在主题包里填写 |
| `packages/engine/test/fixtures/cc-haha-builtin-palettes.json` | 摘自 cc-haha（MIT，Copyright (c) 2026 cc-haha）的内置配色，用于兼容测试 |
| `integrations/cc-haha/*.patch` | 本项目写的改动，按 MIT 提供。它改的 cc-haha v0.7.3 适用 cc-haha Community Source License 1.0，打上补丁构建出的程序是 cc-haha 的修改版，按那份许可使用，见 [integrations/cc-haha](integrations/cc-haha/README.md#许可) |

## 插画与纹样来源

「星穹书房」（`themes/astral/`）和「樱庭画室」（`themes/sakura/`）的背景于 2026-10-27 使用 Codex 内置图像生成工具制作。它们是原创设定的 AI 插画，不是人工绘制声明，也未使用 DSH、DreamSkin 的人物或图片作为输入。生成记录、提示词和转换方式见 [docs/artwork-2026-10-27.md](docs/artwork-2026-10-27.md)。

晨山、夜港、纸本、苔原、极光、星河、落日于 2026-11-17 使用同一内置工具生成新背景，替换原程序画。没有使用第三方图片作为输入；提示词、尺寸与转换方式见 [docs/artwork-2026-11-10.md](docs/artwork-2026-11-10.md)。`scripts/art/paint.py` 保留为旧版程序画的历史来源，不代表现行背景的生成方式。

九套早期主题及 2026-11-25、2026-11-27 新增的原创插画主题（含 `themes/vermilion/` 与 `themes/skyport/`，来源见 [docs/artwork-2026-11-27.md](docs/artwork-2026-11-27.md)）均按 CC0 1.0 提供本项目可授予的权利，不承诺 AI 输出在所有司法辖区都具有版权。人物属于静态背景，没有 Live2D 模型、服装图层或独立动画。

界面上的徽饰、织边、枝叶、印刷标记和电路线稿由本项目代码生成；未复制参考项目的图案或素材。参考项目的链接仅用于设计研究，不改变其原有许可。

## 平台标识

- `apps/web/assets/brands/google-g.png` 使用 [Google 官方 G 图标](https://developers.google.com/static/identity/images/g-logo.png)，仅用于识别 Google 登录，按 [Google 登录品牌规范](https://developers.google.com/identity/branding-guidelines) 使用，不纳入官方主题的 CC0 授权。
- `apps/web/shared/provider-icons.js` 的 GitHub 标识来自 [Primer Octicons](https://github.com/primer/octicons/blob/main/icons/mark-github-16.svg)，MIT，Copyright (c) 2026 GitHub Inc.，许可全文见 [LICENSE-octicons.txt](apps/web/assets/brands/LICENSE-octicons.txt)。
- 同文件的 X 标识来自 [Simple Icons](https://github.com/simple-icons/simple-icons/blob/develop/icons/x.svg)，按该项目 [CC0 许可](https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md) 使用。

平台名称和商标仍归各自权利人，代码和图标文件的许可不代表商标授权或平台背书。

## 投稿主题的许可

社区投稿时，每个主题须在 `manifest.json` 的 `license` 中四选一：

- **CC0 1.0**（`cc0`）：任何人可以自由使用、改作、再发布，无需署名。
- **允许改作，需署名**（`remix`）：可以按主题声明改作和分享，须保留原作者署名。
- **仅个人使用**（`personal`）：可以下载自用，不允许改作和再发布。
- **保留所有权利**（`reserved`）：可以下载自用，不允许改作、再发布或商用。

投稿人要保证图片是自己创作的，或者来源的许可允许这样发布，并写明来源。不接受未经授权的他人作品、受版权保护的角色形象和真人照片。
