# cc-haha-skin

[English](README.en.md) · 中文

给 [cc-haha](https://github.com/NanmiCoder/cc-haha) 做主题：放一张图，得到一套浅色、深色都看得清的配色和背景，导出成主题包，装进 cc-haha。

> **开发中，尚未发布。** 现在能用的是本地主题工坊、主题引擎和三个官方主题。“装进 cc-haha”需要 cc-haha 原生支持自定义主题，这一步还在原型阶段，见 [integrations/cc-haha](integrations/cc-haha/)。
>
> 本项目是社区项目，不是 cc-haha 官方出品。

## 现在能做什么

| 能力 | 状态 |
| --- | --- |
| 主题工坊：放一张图，自动给出 3 套配色，可以拖动构图、调透明度 | 可在本地运行 |
| 可读性检查：每套配色浅色、深色各 14 条对比度规则，不过的一键修复 | 可用 |
| 背景上的文字可读性：按图片实际像素测阅读区的对比度 | 可用 |
| 导出主题包 `.zip`，以及重新打开接着改 | 可用 |
| 主题码：一串文字分享一套配色 | 可用 |
| 同一套配色导出到 VS Code、Windows Terminal、Ghostty | 实验 |
| 在 cc-haha 里导入主题包并生效 | 原型补丁，未合并进 cc-haha |

截图会在首个公开版本时补上，并标明哪些是实测、哪些是示意。

## 快速开始

需要 Node.js 22.18 或更高版本，不需要安装任何依赖。

```bash
git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
cd cc-haha-skin
npm run studio      # 打开 http://127.0.0.1:5175
npm test            # 引擎和官方主题的测试
```

图片只在你的浏览器里处理，不会上传。

## 仓库里有什么

```
packages/engine      主题引擎：配色生成、可读性规则、主题包读写与校验，没有依赖
apps/studio          主题工坊（本地版）
apps/web             网站（规划中）
apps/api             投稿与审核后端（规划中）
themes/              官方主题，每个一个文件夹，带许可
integrations/cc-haha 给 cc-haha 的原生主题支持原型补丁
docs/                主题包格式、架构、安装、隐私
```

## 主题能改什么、不改什么

主题只改外观：cc-haha 的 61 个颜色变量和背景图（之后会逐步开放区域样式、字体、装饰，见 [ROADMAP](ROADMAP.md)）。

有三件事故意不做：

- **不挪按钮、不改布局。** 装任何主题 cc-haha 都一样好用，cc-haha 升级后主题也不会坏。
- **不让审批框和高风险提示变得难认。** 任何主题下都保持清楚。
- **不允许任意 CSS、脚本和外部链接。** 主题包里每个值都按固定格式校验，装陌生人的主题也安全。

主题包格式见 [docs/theme-format.md](docs/theme-format.md)。

## 参与

欢迎提 Issue 和 PR，先看 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 许可

代码使用 [MIT](LICENSE)。主题里的图片等素材各自声明许可，官方主题为 CC0 1.0，详见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md)。
