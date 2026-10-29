# 风格设计依据

2026-10-26。本文记录本轮的设计取舍，不是审美排名或用户实验结果。

## 为什么这样改

现有十二种风格已有字体、材质和细边框，但完整页面的区别不够。新的构图层让侧栏、项目标题、正文标题、引用、代码与输入框沿用同一套视觉语言。原始主题颜色继续参与所有部件，避免局部颜色与整页脱节。

| 大类 | 构图方向 |
| --- | --- |
| 极简主义 | 明确的分组、阅读层级与线性节奏 |
| 现代设计 | 有光向的表面、轻层次与稳定阅读区 |
| 复古经典 | 印刷分隔、铭牌、原创雕饰与书刊排版 |
| 自然有机 | 植物线描、纤维/织纹、舒展的留白 |
| 艺术表现 | 图形、块面与鲜明的结构重点 |
| 未来科技 | 刻度、轨道、等宽细节与局部发光 |

构图按已有小类选择，不增加主题格式。装饰仍可关闭，字体、材质和强度可继续调整；受校验的部件 CSS 最后覆盖。所有图形为本项目原创 CSS/内嵌 SVG，不复制参考作品的图片、人物或图案。

官方主题 1.4.0 沿用原图片：夜港用深蓝与暖金、极光用偏青的强调色，晨山与落日统一暖中性色。其余主题保持原配色方向。检查纯色 token、实际图片上的阅读区与代码高亮，不能用其中一项代替所有可读性验证。

网站增加同图、同内容的风格对照。左侧是同一主题的基础界面，右侧是选定的设计小类；并非与原版 cc-haha 的逐像素比较。对照暂停粒子和贴纸，避免动画差异干扰观察。“以此制作”新建草稿，不覆盖其他草稿。

## 研究来源与适用边界

- [Lavie & Tractinsky, 2004](https://www.bgu.ac.il/en/researcher/noam-tractinsky/publications/327435009/) 区分偏清晰秩序与偏原创表现的审美维度。由此推导：华丽和清楚可以同时追求；不是装饰越少越好。这些维度不是本项目风格分类的同义词。
- [Moshagen & Thielsch, 2010, VisAWI](https://www.uni-muenster.de/OWMS/uploads/drafts_thielsch/pdf/moshagen_2010.pdf) 分别考虑简洁、多样性、色彩和协调完成度。我们据此检查整套部件的一致性；没有施测问卷，不能宣称获得评分认证。
- [Tuch 等, 2012](https://research.google/pubs/the-role-of-visual-complexity-and-prototypicality-regarding-first-impression-of-websites-working-towards-understanding-aesthetic-judgments/) 研究网站截图的第一印象与复杂度/熟悉度。网站因此保留清楚的导航和制作入口；不能从这个实验推出所有工作界面必须极简。
- [Reinecke & Gajos, CHI 2014](https://www.eecs.harvard.edu/~kgajos/papers/2014/reinecke14visual.shtml) 发现视觉偏好存在个体和群体差异。因此保留多个完整方向，由用户选择，不按人口属性替用户决定。
- [W3C 文本对比度](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) 与[文本间距](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) 指导对比和内容增长检查。间距条款是允许用户调整后仍不丢内容，不是规定作者必须使用某组默认值。
- [W3C 中文排版需求](https://www.w3.org/TR/clreq/) 与 [Apple UI 字体讲解](https://developer.apple.com/videos/play/wwdc2020/10175/) 提醒中西混排、字号角色与光学间距的差异。正文不套用夸张英文大字距，代码保留等宽。
- [Fluent 材质](https://fluent2.microsoft.design/material) 指导不同表面的职责；[Fluent 动效](https://fluent2.microsoft.design/motion)、[W3C 交互动画](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions)与[暂停动态](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)指导减少动态和静止状态。CSS 模拟表面不是 Windows 原生 Mica/Acrylic。

## DreamSkin 参考核对

本轮阅读 [DreamSkin 官方仓库](https://github.com/Fei-Away/Codex-Dream-Skin)、[主题与平台契约](https://github.com/Fei-Away/Codex-Dream-Skin/blob/main/docs/platforms.md)、[Safe CSS](https://github.com/Fei-Away/Codex-Dream-Skin/blob/main/runtime/safe-css-policy.json)和[官网](https://dreamskin.cc/)，并查看官方 Gothic 与 Studio 示例。

优秀之处是整套配色统一、工作场景背景策略与清楚的预览。当前已经提供受控一键换肤；以前只描述为手动导入的比较不完整。我们的目标是完整构图、可自由组合的风格与实用的对照制作流程，不把控件数量当成美感证据，也不从少数截图推断全部社区作品。

## 验证方式

使用同一段合成内容，对比浅深色、新会话、聊天和审阅；检查长标题、引用、行内与块级代码、审批、窄短窗口、大字号、焦点和装饰关闭。网页与桌面复用构图生成器。

隔离浏览器样例可以证明样式响应与操作可用，不等于真实 cc-haha 全版本实测，更不能代替用户审美判断。原版对话、记忆、配置和安装不在本轮操作范围内。
