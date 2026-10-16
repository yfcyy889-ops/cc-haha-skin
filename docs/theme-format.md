# 主题包格式 v1

一个主题包是一个 `.zip`，里面最多有这几个文件（也可以整体包在一层文件夹里）：

```
manifest.json      必需：名字、作者、许可、文件清单
theme.json         必需：颜色和背景设置
background.webp    可选：背景图，也可以是 background.png / background.jpg
LICENSE.txt        可选：许可全文
README.txt         可选：给人看的说明，程序不读
```

格式由 `packages/engine/src/contract.ts` 定义，cc-haha 补丁里有同一份规则。本文和代码不一致时，以代码为准，并请提 Issue。

## manifest.json

```json
{
  "format": "cc-haha-skin-theme",
  "formatVersion": 1,
  "id": "official-harbor",
  "version": "1.0.0",
  "name": "夜港",
  "author": "cc-haha-skin",
  "license": { "id": "cc0", "label": "CC0 1.0（可自由使用、改作、再发布）" },
  "remixOf": null,
  "createdWith": "cc-haha-skin 主题工坊",
  "variants": ["light", "dark"],
  "defaultVariant": "dark",
  "files": [
    { "path": "theme.json", "bytes": 5386, "sha256": "…" },
    { "path": "background.webp", "bytes": 26654, "sha256": "…" }
  ]
}
```

| 字段 | 规则 |
| --- | --- |
| `id` | 3–64 个字符，小写字母、数字和 `-`，以字母或数字开头。工坊用 `hs-` 加 theme.json 的 SHA-256 前 12 位；官方主题用 `official-<名字>` |
| `version` | `主.次.修`，每段 1–4 位数字；不合规时按 `1.0.0` 处理 |
| `name` / `author` | 纯文本，不含控制字符 |
| `license` | 见 [ASSETS-LICENSE.md](../ASSETS-LICENSE.md) |
| `remixOf` | 改作自哪个主题，没有就是 `null` |
| `files` | 包里每个文件的大小和 SHA-256；导入时逐个核对，对不上就拒绝 |

## theme.json

```json
{
  "$format": "cc-haha-skin/theme@1",
  "defaultVariant": "dark",
  "inputs": { "neutralHue": 264.5, "neutralChroma": 0.0108, "accentHue": 268.2, "accentChroma": 0.07, "textBoost": 1 },
  "variants": {
    "light": { "--cc-bg": "#F8FAFE", "--cc-s0": "#EDF1F8", "…": "…" },
    "dark":  { "--cc-bg": "#1B1D22", "…": "…" }
  },
  "overrides": { "light": {}, "dark": {} },
  "shape": { "radiusScale": 1 },
  "background": {
    "file": "background.webp",
    "focus": { "x": 0.5, "y": 0.5 },
    "zoom": 1,
    "blur": 6,
    "readingSurface": { "light": 0.92, "dark": 0.7 },
    "surfaceAlpha": {
      "light": { "col": 0.92, "amb": 0.4, "side": 0.66, "home": 0.22, "comp": 0.88, "scrim": 0.5 },
      "dark":  { "col": 0.7, "amb": 0.18, "side": 0.44, "home": 0, "comp": 0.66, "scrim": 0.72 }
    },
    "glass": 16,
    "workBlur": 6
  }
}
```

### variants（必需）

`light` 和 `dark` 两套，各自给出 cc-haha 的 `--cc-*` 颜色变量。键名可以带 `--cc-` 前缀，也可以不带。每套至少要有 12 个有效值，否则整个主题被拒绝；工坊导出的主题会给全 61 个。

主题生效时，cc-haha 当前是浅色底（white、paper、warm-classic、celadon）就用 `light`，深色底（dark、ink-blue）就用 `dark`，所以“跟随系统”照常工作。

每个值只接受三种形状，和 cc-haha 的 `globals.css` 一致：

| 变量 | 形状 | 例子 |
| --- | --- | --- |
| 以 `-rgb` 结尾的 | `r, g, b`，每个 0–255 | `22, 24, 29` |
| `shadow-card` / `shadow-composer` / `shadow-overlay` | 1–3 层 `0 Npx Npx rgba(r, g, b, a)` | `0 1px 2px rgba(0, 0, 0, 0.05)` |
| 其他 | `#RRGGBB` | `#A24A2E` |

不认识的变量名和不合规的值会被丢掉并报告，不会生效。

<details>
<summary>全部 61 个变量</summary>

```
bg s0 s1 s2 bd bd2 bd-strong tab-edge tab-sep t1 t2 t3
ac ac2 ac-soft ac-soft-hover ac-border ac-ink on-ac
ok ok-soft ok-ink wn wn-soft wn-ink
er er-soft er-soft-hover er-ink info info-soft info-ink
teal teal-soft teal-border teal-icon
diff-add diff-add-gutter diff-add-word diff-del diff-del-gutter diff-del-word
diff-mark diff-mark-gutter code
heat-0 heat-1 heat-2 heat-3 heat-4
shadow-card shadow-composer shadow-overlay
bg-rgb s1-rgb t1-rgb t2-rgb bd2-rgb ac-rgb er-rgb scrim-rgb
```

</details>

### background（可选）

| 字段 | 规则 |
| --- | --- |
| `file` | 只能是 `background.png`、`background.webp`、`background.jpg` 或 `background.jpeg` |
| `focus.x` / `focus.y` | 图片的哪一点放在窗口中央，0–1 |
| `zoom` | 放大倍数，1–2.5 |
| `blur` | 整张图的模糊半径，0–24 像素 |
| `surfaceAlpha.light/dark` | 各区域盖在图上的底有多不透明（0–1），见下表 |
| `glass` | 可选：半透明区域后面的毛玻璃强度，0–32 像素，默认 16 |
| `workBlur` | 可选：对话时背景额外的模糊，0–24 像素，默认 6 |
| `readingSurface` | 工坊的“阅读面”滑块，用来还原编辑状态；`surfaceAlpha` 由它算出（可读性需要时再提高个别区域） |

`surfaceAlpha` 的区域（换肤器按这些画；括号里是下限，低于的按下限处理）：

| 键 | 区域 |
| --- | --- |
| `col` | 对话的阅读列（0.5） |
| `amb` | 对话两侧（0） |
| `side` | 侧栏和标签栏（0.4） |
| `home` | 新会话页的整页（0） |
| `comp` | 输入框和建议按钮（0.6） |
| `scrim` | 新会话页标题后面那层底；不低于按 `home` 算出的值，最高 0.9 |

旧的包只有 `col` 和 `side`（或 `main` / `sidebar`）时：`amb`、`home` 取 `col`，`comp` 取 1，`scrim` 按 `home` 算。原型补丁只读 `col` 和 `side`。

### 其他字段

`inputs`、`overrides`、`shape` 记录工坊里的生成参数和手动改过的颜色，用来“重新打开接着改”。cc-haha 不读它们。

## 限制

| 项 | 上限 |
| --- | --- |
| `.zip` 大小 | 32 MB |
| 文件数 | 32 |
| 单个文件解压后 | 16 MB |
| 解压总量 | 48 MB |

以下情况直接拒绝：符号链接、加密成员、绝对路径或含 `..` 的路径、文件名含控制字符或 `\ : * ? " < > |`、同名文件出现两次、解压后大小和声明不符。

## 版本

`$format` 里的 `@1` 是格式版本。只增加可选字段时不升版本；改变已有字段的含义时升到 `@2`，并保留读取 `@1` 的能力。

早期原型导出的 `haha-skin/theme@1` 按 `cc-haha-skin/theme@1` 读取。
