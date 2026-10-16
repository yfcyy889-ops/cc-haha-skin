# 官方主题

这里的每个文件夹都是一个随项目发布的主题，和主题工坊导出的 `.zip` 解压后是同一个结构：

| 文件 | 作用 |
| --- | --- |
| `manifest.json` | 名字、作者、许可、版本，以及每个文件的大小和 SHA-256 |
| `theme.json` | 浅色、深色两套颜色（cc-haha 的 61 个 `--cc-*` 变量）和背景设置 |
| `background.webp` | 背景图（可选） |
| `LICENSE.txt` | 这个主题的许可 |

| 文件夹 | 名字 | 默认 | 许可 |
| --- | --- | --- | --- |
| `dawn/` | 晨山 | 浅色 | CC0 1.0 |
| `harbor/` | 夜港 | 深色 | CC0 1.0 |
| `ink/` | 纸本 | 浅色 | CC0 1.0 |
| `moss/` | 苔原 | 深色 | CC0 1.0 |
| `aurora/` | 极光 | 深色 | CC0 1.0 |
| `stardust/` | 星河 | 深色 | CC0 1.0 |
| `sunset/` | 落日 | 浅色 | CC0 1.0 |

七张背景都是用程序画出来的（[`scripts/art/paint.py`](../scripts/art/paint.py)，2560×1600，固定随机种子，重跑得到同样的像素），不含任何第三方图片或角色，所以可以用 CC0 发布。换图或调整透出程度后，运行 `node scripts/refresh-official-themes.mjs` 重写 `theme.json` 和 `manifest.json`。

## 怎么用

用换肤器打开 cc-haha 时，七个官方主题已经在「主题」面板里了。也可以把文件夹里的文件打成 `.zip` 导入，或者在主题工坊里打开它接着改。

## 加一个官方主题

1. 在主题工坊里做好，确认可读性全部通过，导出 `.zip`。
2. 解压到 `themes/<英文小写名>/`，删掉 `README.txt`，补上 `LICENSE.txt`，在 `manifest.json` 里填好 `license`。
3. 运行 `npm test`：`packages/engine/test/official-themes.test.ts` 会检查清单、校验和、颜色格式和每一条可读性规则。

背景图必须是你自己做的、或许可允许再发布的图。不要提交真人照片、他人作品或受版权保护的角色。
