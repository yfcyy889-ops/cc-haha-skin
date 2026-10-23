# Manager Updates Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 为当前换肤器增加检查、下载、下次启动更新与本地更新包测试。
**Architecture:** 更新包契约与校验、更新控制器、启动安装事务分别隔离；Manager 传递有限消息，renderer 只展示状态和用户选择。
**Tech Stack:** 现有 Node/TypeScript、原生 HTTPS/fs/crypto、现有 ZIP 工具、Windows C# 启动器；零 npm 运行时依赖。
**Spec:** `docs/superpowers/specs/2026-10-23-manager-updates-design.md`。

## Task 1: 更新包契约与发布附件
- [x] 先写版本比较、清单完整性、路径和哈希拒绝、超过主题默认文件数仍保持原主题限额的测试，观察失败。
- [x] 实现 `update-package.ts`、独立 ZIP 限额、版本文件及打包脚本。
- [x] 让 release 准备 manager 附件，更新产物断言以验证新增附件及 checksum（不放宽已有校验）。
- [x] 定向测试通过，记录结果。

## Task 2: 下载、偏好及启动安装事务
- [x] 先写 Release 解析/网络故障/哈希不符、默认关闭自动安装、真实临时目录更新和失败恢复测试，观察失败。
- [x] 实现固定源客户端、可选已有 gh 私有读取、更新控制器、本地包先检查后确认。
- [x] 实现暂存/待安装状态、启动时事务替换与保留个人数据；增加稳定 bootstrap 与安装路径适配。
- [x] 验证运行中的 manager 不被替换；Windows 启动器仍兼容旧 run.ts。

## Task 3: 面板和文档
- [x] 先写有限消息校验、控制器通知及 renderer 入口的测试，观察失败。
- [x] 接入 Manager/main、双语“版本与更新”区域与本地包输入，保持原主题行为。
- [x] 写用户手动测试说明、私有/无 Release 行为、升级引导与发布约定，更新隐私说明。

## Task 4: 验证与交付
- [x] 完整 npm test、typecheck、PowerShell 解析与 C# 编译；不与其他构建并行运行。
- [x] 在临时目录用真实打包脚本准备并安装递增版本，验证回退和主题/设置保留，不操作用户应用或鼠标。
- [x] 一次独立只读审查，处理实际问题后再验证。
- [ ] 更新任务报告，提交任务分支，明确 refspec 推送，创建 PR，等待用户合并。

## Review Focus
1. 启动时存在活动 manager.pid，不得替换运行中的 app。
2. 恶意包路径、链接目录、额外文件及大小写碰撞不能写到安装根外。
3. 下载失败、哈希不符和替换失败均保持旧版和个人数据。
4. 无 Release、私有仓库与离线状态不会被误报为“已经最新”。
5. 自动检查与自动安装分开，明确开启自动更新之前不会自动排队程序替换。

## Progress

- 2026-10-23：main 基线为 PR #7 合并结果，最近完整测试 152 项、151 通过、0 失败、1 跳过；用户授权现在制作并继续，不增加重复确认环节。仓库私有且 Releases 为空。

- 2026-10-23：完整 npm test 178 项通过、0 失败（真实 cc-haha 套件因未设置 CC_HAHA_APP 未执行）；PWSH 解析与 C# 编译通过。
- TypeScript 6.0.3 缓存编译器检查根项目、manager 和 bootstrap 全部通过；manager 使用显式缓存 @types/node 目录，标准 npm run typecheck 的原有 npx 类型发现问题见外部报告。
- 隔离无界面 Chromium 双语验证通过；截图是实际 renderer 与假数据，不是真实 cc-haha 实测。
- 独立审查发现本地确认并发、安装中断恢复、公开仓库无 Release 误报；分别添加回归并修复。另复现修复启动模块混用及安装 busy 吞错。
- 固定 GitHub 源真实只读检查返回 accessible repository: no stable release；尚无真实 Release 附件下载可测。
