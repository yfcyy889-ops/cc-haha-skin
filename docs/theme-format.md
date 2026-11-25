# 主题包格式 v1

一个主题包是一个 `.zip`，里面最多有这几个文件（也可以整体包在一层文件夹里）：

```
manifest.json      必需：名字、作者、许可、文件清单
theme.json         必需：颜色、背景、界面细节、动效、挂件和桌宠的设置
background.webp    可选：背景图，也可以是 background.png / background.jpg
sticker-1.png      可选：挂件图片，最多 4 个（sticker-1 到 sticker-4，.png 或 .webp）
pet.png            可选：桌宠图片（.png 或 .webp）
LICENSE.txt        可选：许可全文
README.txt         可选：给人看的说明，程序不读
```

主题包里只有数值和图片：没有 CSS、没有脚本、没有网址。“挂件放在输入框上沿”“飘雪”这样的选项都是从固定的几种里选一个，cc-haha 的页面结构由换肤器自己知道，主题包说不了。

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

cc-haha 0.7.5 起还有 5 个图表颜色 `series-1`…`series-5`（Token 用量图）。它们不属于主题：写进主题包也会被丢掉，图表用 cc-haha 为当前浅色或深色底准备的那一套，它们的可读性由 cc-haha 检查。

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

### style、syntax、terminal（可选：界面细节）

```json
"style": { "bubble": "glass", "glow": 0.6, "accentActive": true, "details": true },
"syntax": { "light": { "keyword": "#…", "string": "#…", "…": "…" }, "dark": { "…": "…" } },
"terminal": { "light": { "black": "#…", "red": "#…", "…": "…", "fg": "#…", "cursor": "#…", "selection": "#…" }, "dark": { "…": "…" } }
```

| 字段 | 规则 |
| --- | --- |
| `style.bubble` | 你发的消息的样子：`plain`（原样）、`tint`（淡彩）、`accent`（强调色）、`glass`（毛玻璃）、`outline`（描边） |
| `style.glow` | 输入框获得焦点时的发光，0–1，0 是不发光 |
| `style.accentActive` | 侧栏里选中的会话用强调色 |
| `style.details` | 滚动条、选中文字和光标染上强调色 |
| `syntax` | 代码高亮的 9 种颜色（keyword、string、function、number、type、property、parameter、punctuation、comment），由工坊按配色生成；每种颜色在代码块、背景、增删行的底色上都要过可读性（注释 3.5:1，其余 4.5:1），没过的投稿会被拒绝 |
| `terminal` | 终端的 16 色和前景、光标、选区，按配色的状态色生成 |

没有这几项的主题，cc-haha 的这些地方保持原样。

### effects（可选：动效）

```json
"effects": {
  "particles": { "kind": "snow", "density": 0.4, "speed": 0.3, "size": 0.45, "opacity": 0.8, "color": null, "where": "home" },
  "second": { "kind": "aurora", "density": 0.35, "speed": 0.25, "size": 0.5, "opacity": 0.65, "color": null, "where": "home" },
  "wind": { "strength": 0.65, "direction": -0.4 },
  "motion": { "drift": 0.35, "parallax": 0.35 }
}
```

| 字段 | 规则 |
| --- | --- |
| `particles.kind` | `snow` 飘雪、`petals` 花瓣、`leaves` 落叶、`rain` 细雨、`feathers` 羽毛、`stars` 星光、`meteors` 流星雨、`aurora` 极光、`sunbeams` 光柱、`bokeh` 光斑、`sparkles` 闪光、`fireflies` 萤火、`mist` 薄雾、`clouds` 云影、`ripples` 涟漪、`lanterns` 孔明灯、`bubbles` 气泡、`embers` 余烬、`dandelion` 蒲公英、`butterflies` 蝴蝶、`cranes` 纸鹤，或 `custom` 自定义粒子图。旧的换肤器不认识的种类会被当成没有动效 |
| `sprite` / `habit` | 仅当 `kind` 为 `custom` 时必填/有效：`sprite` 为包内 `particle.png` / `particle.webp`（第二层为 `particle-2.png` / `particle-2.webp`，静态图、16–256 像素、≤200 KB、无拍摄信息）；`habit` 为运动方式：`fall` 飘落（默认）、`rise` 上升、`float` 漂浮 |
| `second` | 可选：第二层动效，字段与 `particles` 相同，叠画在主层后方；若与主层内置 `kind` 相同（或两层 `custom` 指向同一文件）或没有主层则自动忽略 |
| `wind` | 可选：风场覆盖，影响飘雪、花瓣、落叶、细雨、余烬、孔明灯、气泡以及 `habit` 为 `fall`/`rise` 的自定义粒子；`strength` 为 0–1（默认 0.5），`direction` 为 −1 到 1（负值向左吹，正值向右吹，默认 0）；均为默认值时省略 |
| `density` / `speed` / `size` | 0–1；最密时也足够稀，能透过它看字 |
| `opacity` | 0.1–1 |
| `color` | `#RRGGBB`，或 `null` 用这种动效自己的颜色 |
| `where` | `home` 只在新会话页；`always` 对话时也有 |
| `motion.drift` | 背景图缓慢推拉，0–1 |
| `motion.parallax` | 背景图跟着鼠标轻微移动，0–1；没有背景图时不生效 |

系统设置了“减少动态效果”时，动效停在一帧上，背景不动；cc-haha 在后台或没有焦点时暂停。

### stickers（可选：挂件）

```json
"stickers": [
  { "file": "sticker-1.png", "anchor": "composer", "layer": "front", "size": 96, "x": 0, "y": 6, "opacity": 1, "where": "home", "flip": false }
]
```

| 字段 | 规则 |
| --- | --- |
| `file` | `sticker-1` 到 `sticker-4`，`.png` 或 `.webp`；最多 4 个 |
| `anchor` | `hero` 新会话标题上方（只在新会话页）、`composer` 输入框上沿右端、`corner` 主区域右下角、`corner-left` 左下角、`sidebar` 侧栏底部（总在界面后面，像水印） |
| `layer` | `front` 在界面前面，`back` 在界面后面（像背景的一部分） |
| `size` | 宽度 24–280 像素；`composer` 最大 96，`corner` 220，`sidebar` 200 |
| `x` / `y` | 在位置上再挪一点，−240 到 240 像素 |
| `opacity` | 0.15–1 |
| `where` | `home` 只在新会话页；`always` 对话时也有 |
| `flip` | 左右翻转 |

挂件不接收鼠标；在前面的挂件如果会盖住对话列或输入框，换肤器就不显示它。图片：PNG 或 WebP，静态，16–1024 像素，不超过 2 MB，不带拍摄信息。

### pet（可选：桌宠）

```json
"pet": { "file": "pet.png", "name": "红纸鹤", "description": "「纸本」主题附带的一只红纸鹤。" }
```

用 cc-haha 0.7 自己的“单张图片”桌宠格式：换肤器在用户同意后把它写进 `<CLAUDE_CONFIG_DIR 或 ~/.claude>/cc-haha/pets/theme-<主题 id>/`（`pet.json` 和图片），cc-haha 自己读取、检查、让它动起来。换肤器不会改动别的桌宠，也不会覆盖不是它放进去的文件夹。图片：PNG 或 WebP，静态，32–2048 像素，不超过 4 MB。`name` 最多 40 个字。

### presentation（可选：部件外观与自定义边框）

控制边缘纹样、表面材质、阅读排版、聊天背景模式、图片焦点与受限部件 CSS（详见 [桌面部件与外观](desktop-presentation.md)）。当 `presentation.frame` 为 `"custom"` 时，额外支持两项九宫格自定义边框字段：

| 字段 | 规则 |
| --- | --- |
| `frameImage` | 包内文件名，只能是 `frame.png` 或 `frame.webp`（不接受 SVG）；静态图、16–512 像素、≤300 KB、无拍摄信息 |
| `frameSlice` | `[上, 右, 下, 左]` 四个整数像素值，各在 4–64 之间（默认 `[24, 24, 24, 24]`）；通过 `border-image` 仅贴在输入框外沿，宽度由 `ornamentStrength` 控制，不遮挡文字且不画侧栏/标题/分隔花饰 |

### 其他字段

`inputs`、`overrides` 记录工坊里的生成参数和手动改过的颜色，用来“重新打开接着改”。`shape.radiusScale`（0.4–1.6）是圆角的倍数，换肤器按它调整 cc-haha 的圆角。

## 限制

| 项 | 上限 |
| --- | --- |
| `.zip` 大小 | 32 MB |
| 文件数 | 32 |
| 单个文件解压后 | 16 MB |
| 解压总量 | 48 MB |

以下情况直接拒绝：符号链接、加密成员、绝对路径或含 `..` 的路径、文件名含控制字符或 `\ : * ? " < > |`、同名文件出现两次、解压后大小和声明不符。

## 版本

`$format` 里的 `@1` 是格式版本。只增加可选字段时不升版本（`style`、`syntax`、`terminal`、`effects`、`stickers`、`pet` 都是这样加进来的，旧的换肤器会忽略它们）；改变已有字段的含义时升到 `@2`，并保留读取 `@1` 的能力。

早期原型导出的 `haha-skin/theme@1` 按 `cc-haha-skin/theme@1` 读取。
