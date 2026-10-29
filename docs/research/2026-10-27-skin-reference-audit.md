# 皮肤参考核对：DSH 与 DreamSkin

核查日期：2026-10-27。目的是找出可落实的差距，不给项目排总分。

## 证据与范围

- DSH：公开 `main` 树 `dc561129f3bb3bc94c4a7c3e4007eaa274650d31`。读取仓库及两套皮肤 README、Maid CSS、署名说明，实际查看 Maid 浅色和 Orca 浅色官方效果图。
- DreamSkin：公开 `main` 树 `6fc42df48a6a5365011f55cc349e20c038e56d1d`。读取 README、背景构图指南、Gothic 主题配置及共享运行时 CSS，实际查看 Gothic 和鲸鱼娘社区示例。读取官网当前首页文字结构；未登录社区，未实测客户端。
- 本项目比较基线：`348aa7b`，以及本轮用户的六张截图。判断针对这批作品，不能推及所有社区主题。公开效果图和用户截图中的对话内容不进入设计素材。
- 本轮未安装参考项目，也未把参考项目图片或代码加入产品。图片只保存于本机临时研究目录。

## 差距在哪里

### DSH：同一种设计语言覆盖整套界面

Maid 的优势不是花边多，而是宫殿、制服、陶瓷面板、丝带、蕾丝和细金线互相呼应。侧栏有徽章与名牌，输入框有中轴蝴蝶结，顶部是一条装饰带，人物位于左右边缘；不同位置承担不同作用。源码将人物与背景分层并绑定聊天区域尺寸，输入框装饰也拆成固定端帽和可伸展中段。这比把一段花纹镜像到所有角落更完整。[Maid 说明](https://github.com/Small-tailqwq/dsh-deep-whale/blob/dc561129f3bb3bc94c4a7c3e4007eaa274650d31/maid-atelier/README.md)、[CSS](https://github.com/Small-tailqwq/dsh-deep-whale/blob/dc561129f3bb3bc94c4a7c3e4007eaa274650d31/maid-atelier/src/client/maid-atelier.module.css)、[官方效果图](https://github.com/Small-tailqwq/dsh-deep-whale/blob/dc561129f3bb3bc94c4a7c3e4007eaa274650d31/maid-atelier/preview/light.webp)。

Orca 是有价值的另一方向：机械空间、直角控件、直线图标和状态角色组成同一套机能设计。说明还区分空态与工作态的场景。它证明“二次元”是题材，不等于必须有蕾丝或大量花纹。[Orca 说明](https://github.com/Small-tailqwq/dsh-deep-whale/blob/dc561129f3bb3bc94c4a7c3e4007eaa274650d31/orca-link/README.md)、[官方效果图](https://github.com/Small-tailqwq/dsh-deep-whale/blob/dc561129f3bb3bc94c4a7c3e4007eaa274650d31/orca-link/preview/light.png)。

代价也要看见：Maid 的人物与饰边占用较多空间；是否适合长文、代码、窄窗口，不能只凭首页截图判断。没有运行其客户端，不宣称其全部交互都已验证。

### DreamSkin：优秀作品先解决画面与阅读区域的关系

Gothic 示例把复杂建筑集中在右侧，左侧留暗部，金色控件从建筑光线取色；主题配置明确声明焦点、安全区和任务页背景模式。这是“背景给界面让位置”，不依赖到处加边框。[主题配置](https://github.com/Fei-Away/Codex-Dream-Skin/blob/6fc42df48a6a5365011f55cc349e20c038e56d1d/macos/presets/preset-gothic-void-crusade/theme.json)、[效果图](https://github.com/Fei-Away/Codex-Dream-Skin/blob/6fc42df48a6a5365011f55cc349e20c038e56d1d/docs/images/presets/gothic-void-crusade-preview.jpg)。

但社区鲸鱼娘示例也有取舍：醒目的漫画文字和人物与真实卡片争抢注意力，角色部分被卡片遮挡。不能据此说 DreamSkin 每套主题都更成熟，更不能只拿我们最弱的一套与其最强的一套比较。[社区示例](https://github.com/Fei-Away/Codex-Dream-Skin/blob/6fc42df48a6a5365011f55cc349e20c038e56d1d/docs/images/DeepSeek-%E9%B2%B8%E9%B1%BC%E5%A8%98.png)。

DreamSkin 背景指南明确区分真实运行截图、纯背景、概念图；部分好看的概念图不是已实现的主题。比较时应保留这一区分。[背景指南](https://github.com/Fei-Away/Codex-Dream-Skin/blob/6fc42df48a6a5365011f55cc349e20c038e56d1d/docs/reference-background-prompt-guide.md)。

### 本项目：组合能力已有，作品完成度仍有缺口

基线 `presentation.ts` 把同一条纹样反射到四个角，并同时用于侧栏和输入框；晨山与苔原又同属 `natural`，因此用户看到的同质感有明确实现原因。`composition.ts` 已区别标题、引用、代码与项目标签，但单个控件有差异，还不足以形成整套视觉构图。

目前可保留的长处是：多种动效、挂件与部件样式可组合；同图对照能把背景影响与界面风格分开观察；主题可继续编辑。它们是制作与检验优势，不自动等于成品更美。

## 本轮实施建议

| 方向 | 具体改法 | 验收重点 |
| --- | --- | --- |
| 晨山 | 借用册页与山水留白：横向细线、局部印记、轻纸面，撤去包围式藤蔓 | 与苔原放在同一背景上仍能辨认；浅色正文清楚 |
| 苔原 | 枝叶只在侧栏边缘或输入框一侧形成局部重心，保留安静阅读区 | 不再四角镜像；标题背后不出现突兀黑斑 |
| 夜港 | 与建筑、桥梁相应的几何金属线及水平分隔，少量暖金高光 | 夜景、控件与装饰一致；不套宫廷花纹 |
| 二次元作品 | 原创人物/场景先留出阅读区，再统一面板、配色与局部标记；分别做暗色书房和浅色画室 | 人物可辨认，输入区不遮脸；不能仅在旧主题上换壁纸 |
| 网站 | 用真实共享渲染器生成的大图与局部细节展示作品；制作流程旁展示可操作结果 | 文案短，但画面不空；截图不冒充真实客户端 |
| 同图对照 | 保留分割拖柄，增加端点标签、键盘操作、原样/当前风格语义；小屏提供清楚的切换方式 | 拖柄与表单控件可操作，不抢滚动，不制造错位对照 |

实施应优先改善少量完整作品，再扩展分类数量。不要为“更豪华”让每一块区域都有图案；一个明确主视觉、几种协调材质、安静的内容区域更可持续。

## 许可与未验证项

DSH 自有代码为 MIT，全部美术资源（含 AI 生成及加工）按 CC BY-NC-SA 4.0 使用，署名链另列；代码许可不覆盖图片。本轮只学习构图方法，使用新素材。[许可说明](https://github.com/Small-tailqwq/dsh-deep-whale/blob/dc561129f3bb3bc94c4a7c3e4007eaa274650d31/LICENSE)、[Maid 署名](https://github.com/Small-tailqwq/dsh-deep-whale/blob/dc561129f3bb3bc94c4a7c3e4007eaa274650d31/maid-atelier/NOTICE)。DreamSkin 也区分 MIT 软件与人物/IP 素材权利，公开可见不等于可任意再分发。[DreamSkin 说明](https://github.com/Fei-Away/Codex-Dream-Skin/blob/6fc42df48a6a5365011f55cc349e20c038e56d1d/README.md)。

没有执行跨产品性能测试、真实账号操作或同一设备的长期阅读实验。现有证据支持以上具体设计差距，尚不支持“全面超越”的结论。是否达到目标，应看本轮真实渲染结果、交互核查和用户实际试用。
