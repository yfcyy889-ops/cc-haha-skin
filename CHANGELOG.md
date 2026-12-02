# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.1.17] - 2026-12-02

- 桌面换肤器在冷启动和原地更新内置 DIY 样式后继续管理该样式，并在主帧导航后重新识别辅助窗口。主题弹窗可直达 MCP 教程和工坊。
- 本地 MCP 校验官方个人主题和继承素材的许可，按新的壁纸、调色输入处理覆盖色，并校验构建参数及圆角范围。
- 工坊提供 30 套 CC0 官方模板，支持 MCP 深链。修正双语指令生成与复制反馈、首页题材键盘操作、纯配色预览和窗口关闭按钮的悬停效果。
- 雪岭暖屋、雨夜古巷、近地轨道、雨窗书桌四套壁纸主题更新至 `1.7.1`，调整深色遮罩和局部衬底，提高实图预览中的文字对比度。
- 自 v0.1.17 起，端内更新包默认携带同版本 MCP。官网下载仅同步校验过的安装包、哈希与清单，并保留其他构建可能正在读取的缓存。

## [0.1.16] - 2026-12-02

### 桌面端顶栏窗口按钮对比度强化与主题弹窗 6 题材筛选升级

- **原生窗口控制按钮（`— / □ / ×`）与顶栏图标清晰度增强**（`packages/engine/src/skin.ts`）：
  - 在浅色/深色壁纸模式下，为 `[data-testid="window-controls"]` 增加柔和右侧渐变衬底（未开对话首页态）、主文字前景色（`--cc-t1`，悬停关闭按钮红底白字保持原生）、贴边光晕，并将细线描边（`svg[stroke="currentColor"]`，含最大化 `□` 框线）略微加粗至 `1.35`，同时提升顶栏右侧弱化图标按钮可读性，消除浅色壁纸下最大化图标偏柔的问题。
- **桌面端「主题」弹窗多题材筛选、首屏均衡混排与纯配色预览卡片升级**（`apps/manager/src/{library,main,manager}.ts`、`apps/manager/src/renderer.js`）：
  - 桌面端「主题」弹窗同步上线与官网 `N°01` 一致的题材筛选栏（`全部题材 / 风景 & 居家 / 程序员纯配色 / ACG & 拟人 / 国风 & 水墨 / 科幻 & 终端`，并在有自导/AI 定制包时自动出现 `已导入 / AI`）；支持按中英文标签搜索（如「国风」「纯配色」「编程」「terminal」）。
  - 优化 `FEATURED_OFFICIAL_SLUGS` 首屏排布，打开桌面端弹窗首屏即可均衡看到暖纸旗舰、无人物写实书桌、经典程序员纯配色、自然风景、科幻太空与插画拟人；升级纯配色预览卡片（新增代码区示意、悬浮色卡点与「纯配色」角标）。

## [0.1.15] - 2026-12-02

### 适配 cc-haha v0.9.3、12 套非二次元官方主题与 MCP 体验全面升级

- **官方 `cc-haha v0.9.3` 深度适配与内置 DIY 工坊和平共存**（`packages/engine/src/{skin,style}.ts`、`apps/manager/src/{manager.ts,renderer.js}`）：
  - `SKIN_VERIFIED_VERSIONS` 纳入 `0.9.3`；自动隐藏 v0.9.3 内置角色皮肤（如「Claude 大小姐」「Claude 妹妹」与自定义 DIY）的 `[data-testid^="theme-wallpaper-"]` / `[data-testid="theme-mascot-*"]` 图层，并在换肤生效期间无损暂停 `<style id="cc-haha-custom-theme">`、恢复「原版 cc-haha」时完整还原，不改动原版 `localStorage` 与设置。
  - 提升 `#content-area` 表面选择器与样式变量特异性以压过 v0.9.3 `html[data-custom-wallpaper=true] #content-area .v6c-main-canvas`；清通工作区分栏模式下的 `[data-testid="active-session-chat-column"]` 实底遮罩；补齐 v0.9.3 语义圆角（`--radius-control` / `--radius-card-inner` / `--radius-key`）、滚动条变量与 `.tab-strip-item` 页签目标；优化未开对话时顶栏渐变衬底以保障非激活页签与右上角窗口按钮可读性。
  - `manager.ts` 与 `renderer.js` 安全跳过 v0.9.3 新增辅助窗口（悬浮 Token 小组件 `usageWidgetWindow=1`、DIY 皮肤弹窗 `themeDiyWindow=1`、隐藏 P2P `data:` 宿主页与桌宠窗口），杜绝误注入与误触发渲染回滚。
- **桌面端与本地 MCP 能力补齐**（`apps/mcp/src/{tools,server}.ts`、`apps/manager/src/renderer.js`）：
  - `build_theme_pack` 正式打包并新增 `remixFrom`（支持基于已有官方 CC0 或本地主题 ID / `.zip` 做增量微调，自动继承未改动壁纸与素材并严格校验许可）、`clearBackground`、`bubble`、`glow`、`radius`、`overrides` 参数；桌面端「主题」面板新增轻量可折叠本地 MCP 入口提示条。
- **35 套官方主题、首页 N°01 分类切换与填空式 MCP 指令生成器**（`themes/*`、`apps/web/`、`apps/studio/`）：
  - 新增 7 套无人物高质感 16:10 CC0 场景壁纸（雨窗书桌、晴空原野、近地轨道、烟雨竹林、曜石锻炉、雨夜古巷、雪岭暖屋）与 5 套零壁纸经典程序员纯配色（午夜霓虹、摩卡奶油、复古暖木、北欧霜蓝、黑曜终端），官方主题扩充至 35 套（30 CC0 + 5 自用）。
  - 首页 `N°01` 升级为「主题分类精选」，支持一键切换「精选混排 / 风景 & 居家 / 程序员纯配色 / ACG & 拟人 / 国风 & 水墨 / 科幻 & 终端」，纯配色主题配专属极简界面预览板。
  - 首页 `N°06`、在线工坊 `AI / MCP` 抽屉与帮助页 `/help/#mcp` 统一上线**交互式 MCP 指令填空器**（4 组快速预设 + 壁纸/专属边框/动态粒子轨迹/贴纸/桌宠/remixFrom 勾选与填空 + 一键复制完整可执行指令）。

## [0.1.14] - 2026-12-01

### 安全、用户数据保护与灾备终审加固（双路独立红队复核清零）

- **后端隐私保护、防误删与账号注销原子化**（`apps/api/src/{schema,account-deletion,app,auth-service,review-settings}.ts`、`apps/api/worker/worker.ts`、`apps/api/migrations/2026-11-28-version-media-and-rank.sql`）：
  - `blob_gc_deferred` 新增两阶段租约列 `sweeping_until`（`SCHEMA_VERSION = 2026120101` 增量自动迁移），彻底封堵并发投稿与 Cron 延迟 R2 GC 之间的 TOCTOU 误删竞态，并缩短单次定时维护批量以稳居 Workers 子请求配额内。
  - `deleteMe` 对 Firebase 远端删除进度增加重试防僵尸态；`deleteLocalAccount` 在单次 D1 事务内通过 SQL 原子入队全部 `versions`、`version_media` 与 `ai_image_jobs` 对象键，消除删号后 R2 异常导致 HTTP 500 漏发登出 Cookie 或遗留孤儿媒体。
  - `GET /api/me/export` 严格隔离内部审核备注（`reports.comments` 恒为 `null`，`reports.themes` 仅对仍处下架状态的作品返回公开下架原因）；`GET /api/media/:key` 将 `immutable` 1 年缓存改为可吊销 `public, max-age=3600, must-revalidate` + `ETag` / `If-None-Match` `304` 并在 `HEAD` 请求中零缓冲直查元数据；全面脱敏 Worker/API 异常日志，不再输出原始 Error 对象、凭据或 Cookie。
- **桌面换肤器、真渲染状态机与本地 MCP 桥安全加固**（`apps/manager/src/{live-bridge,library,manager}.ts`、`apps/manager/src/renderer.js`、`apps/mcp/src/{cchaha-bridge,image-ops,server,tools}.ts`）：
  - 移除 `writeJsonAtomic` 跟随符号链接的直接写回退，全面采用 `wx`+`0o600` 与 `lstatSync` 悬空符号链接拦截、回执 16 KiB/50 条防 DoS 上限、目录型 `.json` 与孤儿 `.tmp` 清理，以及 `Library.installPet` 祖先符号链接校验与备份互换。
  - `Manager` 升级为单飞 MCP 队列消费与全局 `#themeOpQueue` 互斥锁（核验期间自动屏蔽悬停预览与排程抢占），并行执行多窗口 `verifyRender` 并安全跳过桌宠窗口（`state.off`），杜绝部分旧响应或跳过校验被误报为 `rollback: 'verified'`，同时新增 10 秒心跳保活与内部错误脱敏回执。
  - MCP `readLiveStatus` 严格要求 `alive && fresh`（立即识别死进程并暴露符号链接拦截），超时自动清理排队命令防幽灵执行，`install_theme_pack` 等热验证通过后才提交暂存包，`tweak_cchaha_theme` / `install_theme_pet` 在运行态由 Manager 单点落盘；拦截 Windows NTFS ADS 冒号路径及 `Claude Code Haha` / `updates/` 写路径，补齐 stdio 超大帧丢弃恢复与排队上限。
- **Windows 安装/卸载/接入脚本、工坊与定时冷备加固**（`apps/manager/windows/{register-cchaha-mcp,install,uninstall}.ps1`、`apps/studio/src/main.js`、`apps/web/shared/i18n/en.js`、`scripts/{backup-prod.mjs,lib/deploy-safety.mjs,install-backup-schedule.ps1}`）：
  - `register-cchaha-mcp.ps1` 改用本地 Node 无损编辑 `~/.claude.json`（兼容大小写重名项目路径与空键且零凭据输出），为 `.claude.json.bak` 设置仅当前用户可读写 ACL 与重解析点校验；`install.ps1` / `uninstall.ps1` 补齐顶层文件与 `$Home_` 重解析点守卫、回滚对称性、`disabledelayedexpansion` 及卸载期自动反注册 MCP 与残留清理。
  - 修复工坊 `/studio/` 英文模式 5 个按钮翻译缺口与 CSS 报错双语透出，补齐草稿异步切换竞态守卫、DOM 构造草稿列表及即时草稿保存。
  - `backup-prod.mjs` 改为直接从 T0 SQLite 校验快照提取权威 R2 键消除快照漂移，扩展全核心表行数核验，新增原子 `latest.json`、`--keep` 保留轮转清理及 Windows 定时冷备脚本 `scripts/install-backup-schedule.ps1`；`deploy-safety.mjs` 纳入 `AUTH_SCHEMA`/`REVIEW_SETTINGS_SCHEMA` 与无 `WHERE` 的 `UPDATE` 静态拦截。

## [0.1.13] - 2026-12-01

### 体验升级、真渲染回滚验证与 cc-haha 专属本地 MCP 特供改良

- **一键协议与本地导入「真渲染核验 + 二次复验回滚」**（`apps/manager/src/{manager.ts,renderer.js,live-bridge.ts}`）：
  - `renderer.js` 新增 `verifyRender` 探针，实时核验 `data-skin-theme`、`<style id="cc-haha-skin-style">` 挂载及背景图真实解码（`naturalWidth > 0`）。
  - 换肤渲染失败或超时自动回滚暂存包并切回原主题，同时执行二次可见性核验；若回滚未能确认则明确回报 `rollback-unconfirmed`，绝不谎报回滚成功。
- **`cc-haha` 专属本地 MCP 升级（7 → 11 工具）与安全一键接入**（`apps/mcp/src/{tools.ts,cchaha-bridge.ts}`、`apps/manager/windows/register-cchaha-mcp.ps1`）：
  - 新增 `get_cchaha_status`、`apply_live_theme`（零重启热换肤/临时预览 + 真渲染回执）、`tweak_cchaha_theme`（对话式实时微调与昼夜排程）、`install_theme_pet`（一键写入 `cc-haha` 桌宠目录），升级 `install_theme_pack(activate=true)` 支持运行态热生效，并新增 `cchaha://runtime/status` 资源与 `cchaha-instant-makeover` 提示词。
  - 新增 Windows 安全幂等接入脚本 `register-cchaha-mcp.ps1`（支持 `-DryRun` / `-Unregister`，原子写盘自动 `.bak`，绝不触碰任何凭据字段或 `Claude Code Haha` 安装目录）。
- **在线主题工坊 `/studio/` 排版与视觉重构**（`apps/studio/`）：
  - 画布顶栏重构为单行不折行工具条 + 底部配色停靠条（`.canvas-dock`）；新增随浅/深色自适应的暗房画布衬底（`data-stage-tone` + 三态手动切换）；顶栏新增常驻主按钮「导出 .zip」；压缩右侧首屏引导与焦点滑块布局；部件 CSS 新增 5 套经 `parseComponentCss` 校验的 Safe CSS 一键起步配方与 10 个带实时色点的变量芯片。
- **线上稳定性与发布体验修复**（PR #45–#48）：
  - 修复 `me.js` / `review.js` / `submit.js` 顶层 `await` 引起的 P0 TDZ 崩溃并新增全站前端静态防回归测试；修复移动端 `390×844` 横向溢出；补齐 `robots.txt`、`sitemap.xml`、双语 `404`、绝对 `og:image` 与 `www.`/`workers.dev` `301` 规范跳转。

## [0.1.12] - 2026-11-28

### 修复与公开上架就绪收口（二次独立复审清零）

- **老版本客户端平滑升级与本地 MCP 零丢失桥接**：
  - `scripts/pack-manager.mjs` 过渡版默认保持旧端兼容白名单（`includeMcp=false`，`--include-mcp` 供后续版本启用），确保所有已安装 `v0.1.6–v0.1.10` 客户端均可零报错端内升级至 `v0.1.12`；同时 `apps/manager/src/main.ts` 新增 `restoreBundledMcpIfMissing()`，升级首启时自动从 `app.previous/apps/mcp` 无损恢复已安装的本地 MCP Server（严格拒绝符号链接），彻底避免老客户端升级丢 MCP。
- **跨平台安装/卸载与桌面画廊细节修复**：
  - 修复 Linux `apps/manager/unix/install.sh` 生成的 `.desktop` 菜单无参启动静默退出问题（`.desktop` 恢复 `Exec=<launcher> %u`，由生成的启动脚本仅在单参 `cc-haha-skin:*` 时转交 `--protocol-uri`）。
  - 修复 Windows 开始菜单「卸载换肤器 → 不保留主题」因快捷方式工作目录占用 `%LOCALAPPDATA%\cc-haha-skin` 导致报错残留的问题（`install.ps1` 改用 `$env:LOCALAPPDATA`、`uninstall.ps1` 主动切出 CWD，并在 `Remove-TreeSafe` 删除目录与重解析点前清 `ReadOnly`）。
  - `apps/manager/src/renderer.js` `activePictureShas()` 固定当前面板内已挂载缩略图 SHA（避免 23+4 套主题滚动时 LRU 提前 `revokeObjectURL`）并在 `teardown()` 彻底回收；`apps/mcp/src/cli.ts` 修复 `official.json` 对象结构解析，恢复 MCP 返回全部官方主题英文名。
- **后端 SQLite、Clean-Clone 构建、灾备与门面文档/CI 收口**：
  - 修复 `apps/api/src/schema.ts`（`SCHEMA_VERSION=2026112802`）与迁移 SQL 中 `json_each` `typeof(m.value)='text'` 导致的 `summary.media` 对象项死代码问题，统一改为 `m.type` / `s.type` / `p.type` 类型守卫。
  - 补齐 `auth-service.ts` 邮箱流程 `isLocalHost(request, info)` 对端校验、`HEAD /api/me/export` 免扣限额；`scripts/build-site.mjs` 默认允许零依赖全新 `git clone` 走已修复词法压缩（生产 `deploy-guard.mjs` / `deploy-cloudflare.mjs` 传 `CC_HAHA_REQUIRE_ESBUILD=1` 仍保持 Fail-Closed）；`backup-prod.mjs` 合并单次 SQLite 回放校验并容忍活跃线上微小行差；修正 `site.js` / `collections.js` / `me.js` 弱网边缘状态。
  - 新增 GitHub Actions PR 自动测试工作流 `.github/workflows/ci.yml`，并全面同步 `README.md` / `README.en.md` / `ROADMAP.md` / `docs/{install,privacy,release-checklist}.md` / `apps/{manager,api}/README.md` / `SECURITY.md` / `CONTRIBUTING.md` 至最新正式版状态。

## [0.1.11] - 2026-11-28

### 安全加固（全栈 5 路独立审计清零）

- **桌面端协议处理器、自动更新与安装器安全加固**：
  - 修复 `cc-haha-skin://` 协议处理器参数透传风险：Windows 注册表启用专用 `--protocol-uri "%1"` 标志，`launcher.cs` 严格校验单参数协议 URI、`main.ts` 在协议模式下清空透传并全面拦截所有 `-`/`--` 开关，防止 Electron/Chromium 命令行标志走私；Unix `install.sh` 补齐 `-- "$@"` 与 `--protocol-uri %u`。
  - 修复 `apps/manager/src/manager.ts` `rendererSource()` 链式 `.replace(str, str)` 注入，改为单遍正则回调替换。
  - 修复端内自动更新静默删除本地 MCP Server（`apps/mcp`）的问题：`pack-manager.mjs` 与 `update-package.ts` 正式纳入 `apps/mcp/src/*.ts` 与 `README.md`，并在更新旧包时自动保留已有 `apps/mcp/`。
  - 升级 `update-install.ts` `install.lock` 为带随机 Token、年轻文件宽限与进程身份校验的原子锁，`bootstrap.ts` 仅对启动初期真实退出码 `1` 回滚；`update-source.ts` 改为 `redirect: 'manual'` 并限定 HTTPS + GitHub 白名单域名；Unix `install.sh` / `uninstall.sh` 增加关键目录/符号链接/归属哨兵防误删与 `printf '%q'` 安全转义；Windows `install.ps1` / `uninstall.ps1` 新增防 NTFS Junction 穿透删除与运行态拦截。
- **主题引擎、自研 ZIP / 图片解析器与本地 MCP 加固**：
  - `packages/engine/src/image.ts` 封堵 WebP RIFF 长度越界与尾部伪造 `VP8X` 绕过动图/尺寸检查、修复 JPEG 合法 `0xFF` 填充字节绕过 EXIF 检查，并补齐 PNG 8 字节魔数/`IHDR`/块界限校验。
  - `packages/engine/src/pack.ts` 封堵 ZIP 解析器差分（精确 EOCD 闭合、封杀 macOS `madeBy=19` 符号链接与 NTFS 重解析点、目录名先验安全再跳过、LFH/CD 一致性与 CRC-32 校验）并强化 `verifyManifestFiles` 严格数组/哈希/全包覆盖校验；`theme-file.ts` 在 `readThemePack` 中补齐背景图魔数与非动图校验。
  - 本地 MCP（`apps/mcp/src/{tools,image-ops,server}.ts`）拒收 Windows UNC/设备路径与祖先符号链接、要求 `.zip` 后缀与显式 `overwrite` 防误覆写、限制文件夹读取大小与条目上限、限制 stdio JSON-RPC 帧缓冲上限并修复 `auditTokens` 背景提亮偏差。
- **后端 API、D1 / R2 架构、灾备与合规加固**：
  - 新增结构化索引表 `version_media` 与增量迁移 `2026-11-28-version-media-and-rank.sql`，彻底替代 `instr(v.summary)` 扫描，封堵利用 `pet.description` 伪造媒体引用绕过下架/未公开访问控制与锁死 R2 GC 的漏洞，同时消除 `/api/media/:key` 全表扫描。
  - `drainPendingAccountDeletions()` 与 `pendingDeletionSessionUser()` 严格限定 `status = 'remote-deleted'`，`deleteLocalAccount()` 无条件清理作品与后置重读资产；`sweepDeferredBlobs()` 改用原子条件 `DELETE ... NOT EXISTS (...)` 消除与并发投稿的 R2 GC 竞态，并把 `blobs.put` 纳入异常回滚。
  - 修复 `scripts/backup-prod.mjs` 与 `deploy-safety.mjs`：改用 D1 SQL 权威查询活对象键（修复 `ai/` 与 `ai-jobs/` 错配并杜绝用户评论注入假 key 打爆备份/部署）、引入 `node:sqlite` 内存回放校验整库备份完整性、R2 下载改为 `.tmp` 校验后原子落盘；`pack-windows.mjs` / `pack-unix.mjs` 将失效的 `statSync` 符号链接守卫修复为 `lstatSync`；`minify.mjs` 修复模板字符串正则词法状态翻转并在生产缺失 `esbuild` 时 Fail-Closed。
  - 补齐 `readJson()`、`submit()` (`formData`)、`ai-generate.ts` (`fetchJsonWithTimeout`) 与 OAuth/Firebase 流式字节上限；`ai-generate.ts` 将日配额移出可随删号清空的 `ai_image_jobs`；新增 `version_rank` 防止免审直发并发版本倒退；优化 `worker.scheduled()` 稳居 Cloudflare D1 Free 50 查询预算内并定时清理 `rate`/过期会话；补齐 `object-src 'none'`、HSTS、Node 部署协议相对 URL 源投毒与最右 `X-Forwarded-For` 修复、`REPORT_REASONS` 原型查表修复及封禁账号登录前拦截。
  - **新增个人数据导出（`GET /api/me/export`）**：登录用户可在 `/me/#account` 一键下载本人完整档案与作品记录 JSON，并同步对齐 `/help/` 隐私说明与 `docs/privacy.md`。

### 修复与体验优化

- **桌面新画廊与渲染端修复**：修正 `thumbFor` 色板索引 `g[2]/g[3]` 互换（纯配色主题卡片与插画色板芯片恢复准确强调色）、删除确认条置顶防滚出视口、`Library.asset()` 内存索引消除开面板 $O(N^2)$ 重复解压、Blob URL 限额 LRU 回收与 `thumbObserver`/`MutationObserver` 完整释放、`"constructor"` 主题 ID 防崩与 Windows 大小写无关环境变量清理。
- **Web 前端与在线主题工坊修复**：消除 `site.js` 永久负缓存导致的弱网一次 502 误判登出（支持可重试提示）；修正工坊扭蛋机与 AI 配方中 9 个无效风格/氛围 ID、修复 `?profile=` 深链与裸 `?pattern=` 覆写草稿、补齐换背景后官方自定义粒子精灵恢复、隔离 90s AI 生图跨草稿竞态与优化组件 CSS 撤销栈；`preview.js` 改用 `ResizeObserver` 消除隐藏页签 60fps 空转；修复 `ambient.ts` 鼠标扰动永久流失粒子与 `share-code.ts` 畸形码崩溃。

## [0.1.10] - 2026-11-28

### 适配与升级

- **全面适配 Claude Code Haha v0.9.0（V6C 纯净中性主题重构，100% 向后兼容 0.7.3–0.8.0）**：
  - 引擎 `packages/engine/src/skin.ts` 与 `contract.ts` 新增 `v0.9.0` 派生变量映射：`--cc-paper` / `--cc-paper-rgb` / `--cc-user-msg`，以及 V6C 中性控件/发送键/磨砂层变量（`--v6c-wall*`、`--v6c-raised-fill*`、`--v6c-field-fill`、`--v6c-track-fill`、`--v6c-row-highlight`、`--v6c-send-*`、`--color-surface-glass`、`--color-surface-dialog-glass`、`--color-surface-composer-glass`、`--color-sidebar-glass`、`--color-surface-glass-border`），确保现有全部 v1 纯配色与插画主题包无需修改即完美融入 `v0.9.0` 浅/深色界面。
  - 背景图模式（`${LOOK}`）自动清除 `v0.9.0` 侧栏新增的 `[data-testid="sidebar-glass-backdrop"]` 独立灰底磨砂层（消除双层磨砂遮挡壁纸）以及 `.v6c-main-canvas` / `.v6c-ambient-shell` 渐变背景图，并将 `'0.9.0'` 加入 `SKIN_VERIFIED_VERSIONS`（零未核对告警）。
  - 官网首页、主题库、详情页、在线工坊、下载卡片与双语文档同步更新适配版本为 `cc-haha 0.7.3–0.9.0`。
- **桌面端内置「主题」面板全面重构为官网级居中画廊弹窗并接入官方入口**：
  - 将 `apps/manager/src/renderer.js` 由原左下窄条浮窗升级为 `888px` 居中毛玻璃 3 列视觉画廊弹窗：单行顶栏集成 `cc-haha-skin` 品牌徽标、版本角标、居中分段标签栏（主题 / 外观 / 设置）与带标签胶囊入口（**官网** / **工坊** / **GitHub**）；次栏整合当前启用主题看板（支持一键恢复原版）、圆角搜索框与实时计数筛选胶囊；主区采用 3 列 16:10 宽幅封面卡片网格（支持可视优先懒加载、悬停缩放、底部色板芯片、悬浮特性徽标、原版浅/深双分示意卡片及纯配色迷你界面示意卡片）；「外观」与「设置」标签页同步升级为对称双栏工作台布局。
  - 顶栏、底栏与「设置 → 官方入口」4 磁贴卡片直达官网主题库（`cc-haha-skin.com`）、在线主题工坊、GitHub 仓库与帮助/MCP 教程；后端 `apps/manager/src/manager.ts` 采用零参数严格白名单路由（`what: 'site' | 'studio' | 'help' | 'github' | 'folder'`），拒绝渲染端传入任意外部 URL。

## [0.1.9] - 2026-11-27

### 新增

- **桌面安装包正式内置零依赖本地 MCP Server 与免 Node.js 启动器**：
  - `scripts/pack-windows.mjs`、`apps/manager/windows/{install,uninstall}.ps1`、`scripts/pack-unix.mjs` 与 `apps/manager/unix/{install,uninstall}.sh` 正式内置 `apps/mcp/src`（7 个工具、4 项只读 Resources、2 个 Prompts），安装时自动生成复用 `cc-haha` 自带运行时的免 Node 启动器（Windows：`%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd`；macOS / Linux：`~/.local/bin/cc-haha-skin-mcp`），卸载时同步清理。
  - 全程 100% 本地运行、零第三方依赖、无需向任何网站上传 API Key，已通过真实 `Claude Code Haha.exe`（`ELECTRON_RUN_AS_NODE=1`）端到端 MCP `initialize` / `tools/list` 实机握手验证。
- **官网与工坊双语 MCP 教程上线**：
  - 官网 `/help/#mcp` 新增中英双语本地 MCP 接入教程与 7 工具速查表；工坊 AI 生图提示词弹窗同步新增零上传密钥引导入口。
- **分层双许可与生产防丢数据护栏**：
  - 采用 `MIT`（核心引擎、桌面换肤器、本地 MCP 与构建脚本）+ `GNU AGPL-3.0-or-later`（网站前端、在线工坊与社区后端）分层许可，补齐 `TRADEMARK.md` 与 `/help/#takedown` 版权投诉及下架说明。
  - 新增 `scripts/backup-prod.mjs`（D1 + R2 增量 SHA-256 冷备）、`scripts/deploy-guard.mjs`（六道防丢数据上线门禁）与 `scripts/lib/minify.mjs`（`esbuild` 前端压缩、零 `.map` 源码映射与 `<link rel="canonical">`）。

### 修复与优化

- **修复主题库侧栏 `<select>` 双重下拉箭头**：`apps/web/assets/site.css` 补齐 `-moz-appearance: none`、`::-ms-expand` 与 `::picker-icon { display: none; }` 并将表单底色改为 `background-color`。
- **社区投稿素材白名单补齐**：`apps/api/src/checks.ts` `ALLOWED_FILES` 新增自定义粒子（`particle*.{png,webp}`）与九宫格边框（`frame.{png,webp}`），支持社区投稿携带自定义装饰素材。
- **线上 6 套社区角色主题升级至不可变 `v2.0.0`**：保留全部原有 `1.0.0` 版本历史与伊蕾娜两套原包。

## [0.1.8] - 2026-11-27

### 新增与美术升级

- **第 23 套官方旗舰看板主题《朱砂纸阁 · 暖昼工坊》（`official-vermilion`，CC0 1.0，官方主题 22 → 23）**：
  - 全新暖宣纸米白与陶土朱砂同源配色主题，设为主页昼间默认首选看板（`01 / 23`，与夜间默认《Gemini 猫娘 · 双子星殿》昼夜呼应），并置顶官网主题库、主题工坊与桌面换肤器内置列表首位。
  - 完整随包封装手绘透明水彩红枫叶粒子（`particle.png`）+ 暖晨微尘双层动效、和纸朱砂千纸鹤挂件（`sticker-1.png`）与同名桌宠（`pet.png`）；官网首页展厅与主题工坊同步支持原生渲染自定义粒子精灵。
- **第 16 套原生边框花纹家族 `origami`（`纸窗折鹤` / `Origami lattice`）**：
  - `packages/engine/src/{ornaments,composition,presentation}.ts` 新增可复用折纸窗格与折鹤印章家族（迷你折鹤顶徽、木窗格栅侧轨、朱砂榫卯角饰与侧栏左下折鹤障子暗纹），同步升级全端选择器与对称 `4×4` README 视觉矩阵。
- **四套 AI 拟人官方主题升级剧场级新版插画与差异化调校**：
  - 全面焕新 `official-claudette`（银杏书廊）、`official-whitedragon`（紫藤云阶）、`official-whale`（深海研究舱）、`official-hakimi`（双子星殿）16:10 无拉伸背景与逐套独立配色/透明度/焦点/动效参数，严格保留 `personal` 仅限个人使用许可。
- **在线工坊与后端 `/api/ai/jobs` 五类素材站内直出**：
  - `packages/engine/src/prompt.ts` 统一 `background` / `frame` / `particle` / `sticker` / `pet` 五类中英文单源提示词；`apps/api/src/ai-generate.ts` 新增 `assetType` 白名单校验、非背景类 1:1（`1024×1024`）尺寸适配与 `ai_jobs.asset_type` 幂等迁移；工坊前端开放五类素材一键站内生图与自动入槽，并为九宫格边框新增纯白内中区自动抠空（保留一步撤销还原）。

### 修复与优化

- **后端定时维护（Cloudflare Cron Trigger）与可扩展回收**：
  - `apps/api/worker/worker.ts` 新增 `scheduled()` 处理器并在 `wrangler.toml` / `wrangler.example.toml` / `scripts/deploy-cloudflare.mjs` 配置每日定时触发（`0 3 * * *`），自动执行 `drainPendingAccountDeletions`、`pruneExpiredUploadLeases` 与 `sweepDeferredBlobs`。
  - 重写 `sweepDeferredBlobs()` 为分批按 key 精准查询 + 限额 `instr(summary, ?)` 探测，消除对整张 `versions` 表的全表扫描并严格遵守 D1 查询/绑定预算。
- **发布工作流跨平台防误红与跨平台一致 ZIP 打包**：
  - `scripts/verify-release-assets.mjs` 新增 `--verify-remote-only` 远端自洽校验；`.github/workflows/windows-installer.yml` 在 Release 触发时先核对远端 6 件套与 `.sha256` 是否已齐全自洽，已齐全则跳过 Ubuntu 重编直接通过，缺件时仅补传缺件；`pack-windows.mjs` / `pack-unix.mjs` 统一规范文本文件换行符以消除跨平台 3 字节差异。
- **桌面端 v0.8.0 覆盖页体验修复**：
  - `apps/manager/src/renderer.js` 新增 `onOverlayPage()` 检测，打开 `v0.8.0`「设置」「扩展市场」等不透明覆盖页时自动隐藏前景挂件（避免 `z-index: 40` 穿透浮在设置页上）并暂停不可见的背后粒子动画，返回新会话或对话页立即恢复。
- **邮箱账号半完成注销前端无密码收尾**：
  - `GET /api/me` 在远端身份已删且存在待恢复 `account_deletion_jobs` 时返回 `pendingDeletion`；`/me/` 页面在刷新或首轮删除 D1 中断后自动进入无密码收尾模式，只需输入用户名确认即可完成清理。
- **在线工坊官方模板按需懒加载**：
  - `apps/studio/src/main.js` 不再在打开工坊时一次性预下载全部 15 张官方背景 WebP 与全套挂件/桌宠素材，改为仅加载 `catalog.json` 元数据，缩略图按需显示，点击模板或挂件/桌宠预设时才实时拉取并缓存对应素材。

## [0.1.7] - 2026-11-27

### 适配与新增

- **全面适配 Claude Code Haha v0.8.0（向后兼容 0.7.3–0.7.9）**：
  - 引擎 `packages/engine/src/skin.ts` 新增 `#content-area` 透明适配、兼容 `v0.8.0` 桌面端新会话 `.scrollbar-autohide` 滚动容器与 `[data-testid="empty-session-hero"]` 标题结构、清除 `.sidebar-panel` / `[data-testid="tab-bar"]` / `[data-testid="sidebar-settings-dock"]` 的默认背景图、支持 `glass=0` 显式关闭 `.composer-glass` 模糊，并将 `'0.8.0'` 加入 `SKIN_VERIFIED_VERSIONS`。
  - 渲染端 `apps/manager/src/renderer.js` 适配 `v0.8.0` 折叠 72px 图标轨，使「主题」按钮与挂件避开左下角设置图标与图标轨；`apps/manager/src/manager.ts` 针对 Electron 42 增加优雅 `Browser.close` 退出。
  - 官网首页首屏、桌面换肤器下载卡片、主题详情页、帮助页与工坊同步标注当前已适配版本范围 `cc-haha 0.7.3–0.8.0`。

### 修复与可靠性加固

- **桌面端版本与状态一致性**：严格校验本机内置官方主题来源/ID/版本一致才直切，版本不匹配返回 `official-update-required` 绝不回退旧版；统一主题库 `list()`/`get()` 官方优先去重并保留用户原 ZIP；同 ID 导入拆分为暂存/应用/提交事务，失败完整回滚原 ZIP、缓存与选中状态；连续协议安装确认按 `requestId` 串行清卡；采用排他文件锁与进程归属校验解决双冷启动争锁与 PID 复用误判。
- **后端账户、作品与共享素材保护**：Firebase 远端注销前持久化 `account_deletion_jobs`（不存密码）以支持本地 D1 事务失败后幂等恢复；上传租约 `blob_upload_leases` 与 24 小时宽限延迟回收 `blob_gc_deferred` 防止注销误删其他作者共享 R2 图片；通过部分唯一索引 `versions_one_pending_per_theme` 与非倒退触发器防止并发双 pending 与公开版本指针倒退（冲突返回 `409`）；重写“我的作品”与收藏为常量查询以严格控制在 D1 查询与绑定参数预算内；AI 生图（默认关闭）将配额记账与本地交付状态解耦，避免上游成功后重复扣费或漏计费。
- **升级、代理、旧域登录与发布链**：Windows 启动器注入 `CC_HAHA_SKIN_LAUNCHER_CAP=proxy-v2` 并在新管理器检出旧启动器时给出准确完整安装包提示；严格解析 Windows 系统代理（仅给裸 `host[:port]` 补协议，拒绝不支持 scheme，保护用户显式环境变量，明示 PAC-only 边界）；旧 `*.workers.dev` 域的 OAuth 起始 GET 先 302 跳转至规范主域名 `https://cc-haha-skin.com` 再建事务写 Cookie，同时保持旧桌面端同源下载；发布校验脚本 `scripts/verify-release-assets.mjs` 逐件核对 6 份正式附件并区分缺件与哈希冲突；更新包放行 `themes/<id>/LICENSE.txt` 并为 `v0.1.7` 提供兼容旧 `v0.1.6` 读取器的过渡内嵌许可物化机制。
- **在线工坊资源生命周期**：新增 `apps/studio/src/resource-lifecycle.js`，按内容哈希稳定复用用户图片与装饰资源 key，在切换草稿、撤销栈截断与历史淘汰时释放未引用 canvas/缩略图与 Blob URL。

## [0.1.6] - 2026-11-27

### 变更

- **正式启用独立主域名 `https://cc-haha-skin.com`**：
  - `wrangler.toml` 绑定 Cloudflare Custom Domain `cc-haha-skin.com` 并将 `PUBLIC_ORIGIN` 切换为 `https://cc-haha-skin.com`，彻底摆脱 `*.workers.dev` 国内访问受限问题。
  - 桌面换肤器 `apps/manager/src/protocol.ts` 将默认站点源 `DEFAULT_SITE_ORIGIN` 切换为 `https://cc-haha-skin.com`（同步覆盖「在在线工坊中二次创作」与网页一键安装默认来源），并在 `DEFAULT_ALLOWED_ORIGINS` 中兼容保留旧 `https://cc-haha-skin.cc-haha-skin.workers.dev` 平滑过渡。
  - 同步更新中英文 README、API OAuth 回调文档、站点说明与三端安装包至 `v0.1.6`。

## [0.1.5] - 2026-11-27

### 修复与优化

- **Windows 系统代理透传（修复代理环境下「装进 cc-haha」与检查更新连不上外网的问题）**：
  - `apps/manager/windows/launcher.cs` 启动换肤器时自动读取 `HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings`（仅在 `ProxyEnable = 1` 且用户未手工指定 `HTTP_PROXY` / `HTTPS_PROXY` 时生效），将 HTTP/HTTPS 系统代理与 `ProxyOverride` 规范化并配合 `NODE_USE_ENV_PROXY=1` 透传给换肤器 Node 进程，使网页一键安装社区主题与检查 GitHub Release 更新在系统代理模式下开箱即用；同时通过 `CC_HAHA_SKIN_PROXY_ENV` 标记在拉起 GUI `cc-haha` 子进程前清理自动注入项，保证原版应用继续实时跟随 Windows 动态代理开关。
- **已内置官方主题网页协议本地直切**：
  - 网页点击「装进 cc-haha」触发 `cc-haha-skin://install?id=official-*` 时，若本机换肤器已内置同版本只读官方主题，则直接从本机校验可读性并弹出标准确认卡片（来源标注「本机内置官方主题（无需下载）」，仍严格遵循先确认、取消不静默切换的安全边界），离线或弱网环境也能秒切；版本不一致或未内置的新主题仍按原白名单同源下载与 SHA-256 校验路径处理。
- **在线主题工坊起点与文案同步**：
  - 工坊快捷模板九宫格新增并置顶第 17 套 CC0 官方模板《云海星港》（`official-skyport`），同步将「从官方主题改」卡片副标题更新为「十七套现成的起点 / seventeen ready starting points」。

## [0.1.4] - 2026-11-27

### 新增与变更

- **全新史诗级首页首要看板官方主题《云海星港 · 晨曦浮岛》（`official-skyport`，CC0 1.0，官方主题 21 → 22）**：
  - 原创 16:10 宽屏晨曦浮岛云海主题（无裁切无痕天穹延展，双浮空白玉水桥 + 远景飞艇 + 右侧鎏金琉璃露台回眸少女），搭配鎏金星图边框（`celestial` / `metallic`）、玻璃材质与「光柱 + 闪光」双层实时动效，54/54 可读性全通过，并按 CC0 1.0 开源可改作。
  - 设为官网日间默认首屏看板（`01 / 22`，支持与夜间默认《Gemini 猫娘 · 哈基米星轨》平滑日夜切换），同步置顶于网站主题库与桌面换肤器推荐首位。
- **更名《GPT 龙娘 · 月白星庭》**：将 `official-whitedragon` 的显示名称统一由「GPT 白龙娘 · 月白星庭 / GPT White Dragon」简化更名为「GPT 龙娘 · 月白星庭 / GPT Dragon」（包版本升至 `1.1.1`，保留主题 ID 兼容已有用户配置）。

## [0.1.3] - 2026-11-27

### 变更与修复

- **桌面换肤器面板两项 UX 修正**：
  - 修复网页 `cc-haha-skin://` 协议拉起一键安装确认卡时，若用户此前滚动过主题列表会导致确认卡片顶部标题与大小行被裁切的问题（收到 `install-prompt` 时强制归零面板滚动条，确保首屏完整露出标题、来源与确认按钮）。
  - 统一桌面端官方主题列表顺序：将 5 套主打旗舰主题（`claudette`/`whitedragon`/`whale`/`hakimi`/`deskcats`）置顶展示，与官网主题库保持一致。
- **哈基米桌面小窗取景微调（`themes/hakimi` 升至 `1.1.1`）**：微调顶部留白与水平焦点（`focus.x = 0.48`），使真实 `cc-haha 0.7.9` 在 `1024×768` 中小窗口下异色瞳双眼也清晰浮在输入框上方。
- **详情页中窄屏断点优化**：将 `/theme/` 紧凑双栏下限从 `960px` 放宽至 `880px`，带侧边栏的半屏浏览器窗口（如 `900–959px` 内容宽）也能在首屏直接展示标题与下载按钮。
- **发布流水线防哈希漂移与文档门面更新**：
  - 修正 `.github/workflows/windows-installer.yml`，当 Release 已存在本地构建上传的 Windows 安装包时跳过重复上传，彻底消除 Actions 反向覆写造成的 SHA-256 漂移。
  - 全面更新 `README.md` 与 `README.en.md` 至 21 套官方主题（16 CC0 + 5 仅限个人使用）、`v0.1.3` 直连下载/Release 入口及真实 Windows 11 `cc-haha v0.7.9` 旗舰实拍截图；移除过时的“尚未发布安装包”过渡文案，并将本地临时审图预览目录移出 `apps/web/`。

## [0.1.2] - 2026-11-26

### 变更

- **四套新增官方内置主题构图与裁切精调（包版本升至 `1.1.0`）**：
  - 针对桌面与网页预览的 `-40px` 溢边区与新会话标语/输入框/快捷建议胶囊位置，对 `whitedragon`（GPT 白龙娘 · 月白星庭）、`whale`（DeepSeek 鲸鱼娘 · 深海工坊）、`hakimi`（Gemini 猫娘 · 哈基米星轨）、`deskcats`（桌沿萌猫 · 午后猫咖）四套背景图做无痕氛围延展与精准重新取景，统一焦点为 `presentation.focus = "theme"`（`background.focus = (0.55, 0.5)`）并重绘全套 16:10 示意海报：
    - 白龙娘角尖、鲸鱼娘头饰花边与哈基米猫耳尖不再贴切顶缘；
    - 哈基米整体微移至右侧安全区，异色瞳双眼避开新会话标语与输入框；
    - 桌沿萌猫四只猫耳完整退至 4 枚快捷建议胶囊下方，同时保留底部桌沿观感。
  - 同步刷新三端安装包与网页直连下载为 `v0.1.2`，并与 GitHub Release 保持 SHA-256 字节一致。

## [0.1.1] - 2026-11-26

### 新增

- **新增 5 套精选 AI 看板娘与萌猫官方内置主题（16 → 21）与全站展位重排**：
  - 新增 `claudette`（Claude 娘 · 暖金书房 / Claude Muse · Honey Study，暖阳书房半身特写 + 鎏金雕花边框 + 晨光光柱与落叶）、`whitedragon`（GPT 白龙娘 · 月白星庭 / GPT White Dragon，清冷月华冰晶庭院 + 冰裂边框 + 飘雪与星光）、`whale`（DeepSeek 鲸鱼娘 · 深海工坊 / DeepSeek Whale Atelier，蔚蓝海窗深海工坊 + 辉光波纹边框 + 气泡与涟漪）、`hakimi`（Gemini 猫娘 · 哈基米星轨 / Gemini Neko · Hakimi，蓝紫异瞳星轨观测台 + 鎏金星图边框 + 流星雨与闪光）、`deskcats`（桌沿萌猫 · 午后猫咖 / Desk Cats Café，午后暖阳三花猫与布偶猫 + 素雅印记边框 + 蒲公英）；全部通过 54/54 可读性与 16:10 示意海报渲染，采用「仅限个人使用（`personal`）」许可（禁止二次改作与商用，详见 [ASSETS-LICENSE.md](ASSETS-LICENSE.md) 与 [docs/ai-mascot-prompts.md](docs/ai-mascot-prompts.md)）。
  - 首页 Hero 展厅默认切换为「日：Claude 娘 · 暖金书房 / 夜：Gemini 猫娘 · 哈基米星轨」并保持平滑交叉淡入；首页 `N°01 ACG 主题` 精选 7 套代表作，主题库默认推荐首位展示 5 套精选主题，原 16 套 CC0 官方主题全部保留且直链兼容。
- **首页社区精选展区前置与主题库投稿入口**：
  - 将首页社区作品展区（`#communityWorks`）提至 `N°01 ACG 主题` 正下方并默认展示「下载热度 / 最多点赞 / 最新发布」排序切换与「投稿角色主题 →」引导，主题库页头同步新增「投稿主题」直达按钮。
- **本地壁纸一键社区主题打包工具与个人包支持**：
  - 新增 `scripts/pack-community-theme.mjs` 与对应单元测试，支持单图或整文件夹按角色关键词自动匹配预设、OKLCH 配色提取、1600×1000 WebP 裁切、54/54 可读性校验并输出兼容桌面换肤器与社区投稿的 `community-*.zip` 主题包。
  - Windows 安装脚本 `apps/manager/windows/install.ps1` 支持 `-PayloadOnly` 与保留用户已导入的 `community-*` 主题；`scripts/pack-windows.mjs` 支持 `--community-packs <dir>` 打包可选个人社区主题。

### 修复

- **中屏（1024px）顶栏单行防换行**：优化 `881px–1200px` 紧凑导航排布与按钮留白，仅在 `<=880px` 窄屏才折行。
- **首页切换深色主题保留原生暗色外观**：点击首页底部缩略图（`#picker`）切换深色内置主题时自动同步应用其 `defaultVariant`，避免深色插画在浅色壳下被洗白；`personal` 官方主题卡片按钮正确指向「查看主题 →」并由后端拒绝非法改作投稿。

## [0.1.0] - 2026-11-25

### 新增

- **新增 5 套原创 AI ACG 官方主题（11 → 16）与全站 AI 创作教学闭环**：
  - **5 套全新原创 CC0 ACG 展示主题**：新增 `tactical`（战术终端 / Tactical Ops，工业机能雨暮甲板 + 发光电路边框 + 细雨）、`celadon`（青瓷仙舟 / Celadon Pavilion，新中式青瓷琼楼 + 鎏金祥云边框 + 孔明灯/落叶双层动效）、`neonstreet`（霓虹电玩街 / Neon Arcade，赛博雨夜天台 + 辉光像素边 + 光斑/细雨双层动效）、`rooftop`（碧空天台 / Skyline Rooftop，晴空海滨学园 + 几何细框 + 蒲公英）、`flowerfield`（苍蓝花海 / Azure Flowerfield，新月蓝花原野 + 鎏金新艺术花纹 + 蝴蝶/萤火双层动效）；首页 `N°01 ACG 主题` 展示墙升级为 7 套作品画廊网格，全部通过 54/54 可读性与 16:10 示意海报渲染，来源记录于 [docs/artwork-2026-11-25.md](docs/artwork-2026-11-25.md)。
  - **全站「二次元 → ACG」统一命名与 AI 来源透明标注**：统一首页、主题库、工坊与英文词典命名；`apps/web/data/official.json` 与目录构建新增 `aiGenerated` 标记，14 套原创 AI 插画主题在首页卡片与详情页清晰标注「AI 原创插画」（纯配色主题铅字书房、墨石护眼不标此徽章）。
  - **五合一 AI 全素材提示词工坊与网页端直观教学**：工坊 AI 提示词面板升级支持「背景图 / 边框花纹 / 动态粒子 / 界面挂件 / 桌宠形象」5 大页签与 34 条中英预制灵感词条（自动写入九宫格 70% 留白或纯白底一键抠图规则），支持一键直达 `03 部件` / `04 装饰` 上传位与 `?ai=<type>` URL 直达；帮助页新增 `#ai-creation`「AI 创作教程」（4 步流程卡 + 五类素材出图规格速查表），首页制作流程与工坊面板内嵌直达引导。
  - **首页日月切换同步、工艺背景丝滑渐变与工坊启动提速**：修复顶部悬浮栏日/月图标对比度并打通首页 `#showroom` 日（樱庭画室）/ 夜（星穹书房）1.1s 丝滑交叉淡入；首页 21 种动效、15 套花纹与 12 种图案背景全面支持点击切换与 GPU 平滑背景过渡（图案卡片支持 `?pattern=<id>` 直达工坊自动重绘）；优化工坊模板缩略图按需解析，消除启动时同步聚类卡顿。
- **网页内直接便捷下载安装 + 多端专属应用图标 + 自动防漂移构建同步**：
  - **多端统一品牌图标**：重制 `apps/manager/windows/installer/icon.svg`（深空蓝紫圆角底砖 + 鎏金双边菱框 + 四色主题色板棱镜 + 四芒星），通过 `node scripts/pack-windows.mjs --icon` 同步输出 4 端产物：`installer/icon.ico`（NSIS 安装器）、`windows/cc-haha-skin.ico`（嵌入本机编译的 `cc-haha-skin.exe` 启动器、桌面/开始菜单「cc-haha（主题版）」快捷方式与 `cc-haha-skin://` 协议图标）、`unix/cc-haha-skin.png`（Linux `.desktop` 启动器图标）及 `apps/web/assets/installer-icon.png`（网页下载卡片图标）。
  - **网页直连一键下载**：新增 `scripts/sync-downloads.mjs` 并接入 `scripts/build-site.mjs`，每次 `npm run build` 自动按源码指纹打包并同步最新 Windows `.exe` / `.zip`、macOS/Linux `.zip`、`.sha256` 与 `manifest.json` 至 `dist/site/downloads/`；新增共享卡片组件 `apps/web/shared/downloads.js`，同步接入全站顶栏「下载安装」、首页 Hero 与 `#install`、帮助页 `help/#install` 及详情页未安装回退卡片（按系统自动推荐主包、内置可复制 SHA-256 与 GitHub Releases 镜像）。
  - **发布同步防遗忘保障**：新增 `scripts/test/site-downloads.test.mjs` 自动化校验四端图标一致与网页安装包版本/哈希一致，并在 [docs/release-checklist.md](docs/release-checklist.md) 与跨项目经验库沉淀「改动换肤器/引擎/主题/图标必同步替换网页安装包」长期铁律。
- **视觉精工全面升级（Phase 1–5）**：
  - **首页与发现页**：首页首屏缩略图支持无图官方主题微缩界面卡（`press`/`slate`）、取消延迟占位并同步动效/花纹/图案真实计数；发现页默认按「推荐」排序，新增「特性」筛选（有动效 / 有花纹 / 有挂件 / 有桌宠）、卡片底部原地秒切浅/深色预览与 `IntersectionObserver` 懒挂载；全站补齐本地自托管 Open Graph / Twitter Card 元信息。
  - **15 套边框花纹精工与质感引擎**：全面重绘 15 套边框纹样几何细节（多笔宽、实心宝石/花瓣/铆扣、底缘收口与像素边锐利折角）；`Presentation` 新增可选 `ornamentFinish`（`metallic` 鎏金浮雕 / `glow` 星辉发光 / `flat` 素雅线描）与 `ornamentColor`（`#RRGGBB`），工坊「03 部件」与桌面换肤器「外观」面板双向打通，且完全向后兼容既有主题包。
  - **21 种实时动效质感与 8 套大师氛围套装**：全面升级极光、孔明灯、气泡、光斑、羽毛、纸鹤、细雨、涟漪、薄雾、云影、蒲公英、飘雪、流星雨、光柱等视觉表现；新增浅/深色主题自动粒子对比度适配（`AmbientSpec.tone`）与受限鼠标微风微互动（遵守系统“减少动态效果”）；工坊「04 装饰」新增 8 套一键双层大师氛围套装与悬停即时预览。
  - **详情页、工坊效率与 12 种程序图案**：主题详情页新增「对比原版」交互分屏拉帘、主色一键复制 HEX 与可展开全部 61 个颜色变量表（含一键复制全部 CSS 变量）；工坊新增工具栏「按住对比原版」、「06 导出」实时导出前体检卡片，程序图案背景扩充至 12 种（新增弥散极光、地形等高线、和纸纤维、水磨石韵，4×3 对称排列）并支持「纹理疏密」与「换一种排列」。
  - **macOS 与 Linux 用户级安装/卸载脚本**：新增 `apps/manager/unix/install.sh`、`apps/manager/unix/uninstall.sh` 与 `npm run pack:unix` 打包脚本，零 `sudo`、零修改原版 cc-haha 文件，支持自动探测宿主路径、创建用户级启动器与 Linux `cc-haha-skin://` 协议注册（已完成静态与打包回归测试，待真机环境实测）。
- **用户指引、AI 整套配方与工坊专业体验升级（Phase 6–9）**：
  - **全站手动深/浅色外观切换与用户指引对齐**：导航栏与工坊顶栏新增 `☀/☾` 外观切换（防首屏闪烁、本地持久化）；同步帮助页最新 UI/登录/多端安装说明；工坊新增可关闭的 3 步快速引导条、选图区直达构图指南入口、顶栏 `?` 快捷键速查与详情页一键安装引导回退卡。
  - **AI 制作整套皮肤配方与会话历史**：工坊 AI 弹窗新增 8 个一键灵感词条与「配套整套皮肤配方」智能联动（按画风/明暗推荐并一键套用界面小类、边框花纹与大师双层氛围）；新增 `GET /api/ai/quota` 剩余日配额查询与本会话最近 3 张 AI 生图缩略图回切。
  - **工坊创作效率与展示裂变**：新增「随机皮肤灵感（扭蛋）」一键直出 54/54 全绿原创主题、「双版同看」浅/深色同屏并排实时画布、「构图参考线」安全区叠加层（侧栏 18% / 阅读区 60% / 角色位），以及工坊与详情页本地 Canvas 合成 **1600×960 双版展示海报 `.png`**。
  - **桌面换肤器双向联动与配置备份**：桌面主题面板新增官方主题「在在线工坊中二次创作 ↗」安全跳转，以及设置页「个人微调备份 .json」导入/导出（严格校验格式与部件 CSS，不含本地路径与隐私）。
- **站内 AI 直接生图后端适配与共享网关支持（默认关闭）**：新增 `apps/api/src/ai-generate.ts` 与 `POST /api/ai/jobs`、`GET /api/ai/jobs/:id`、`GET /api/ai/jobs/:id/image`，支持阿里云百炼异步（`bailian`）、火山方舟（`ark`）、OpenAI（`openai`）以及可与 MC 建设站（BlockForge Studio）共用的 OpenAI 兼容网关（`openai-compat`）；具备服务端固定构图提示词、原子单人/全站日配额、幂等防重复扣费、超时记 `unknown` 不盲目重试、SSRF/重定向/非图拦截、仅本人可读私有存储及删号联动清理。工坊 `#promptSheet` 按 `/api/health` 的 `aiGenerate` 能力标志自动显隐“站内直接生成”按钮与隐私提示，生成后直接载入画布提取配色并过可读性检查。补齐 `apps/api/test/ai-generate.test.ts` 全链路 Mock 测试与 [docs/ai-gateway-bridge.md](docs/ai-gateway-bridge.md) 配置文档（生产未填密钥前默认关闭）。
- **新增 2 套无背景图极简官方主题（9 → 11）**：新增 `press`（铅字书房 / Letterpress，浅色暖纸面、衬线排版与宽松行高，适合长文阅读）和 `slate`（墨石护眼 / Slate Focus，深蓝灰低眩光、青碧强调色与紧凑间距，适合长时间编程），均无背景图、零动效，支持深浅双版、CC0 1.0 许可，并通过官方可读性与工坊全链路检查。
- **受限部件 CSS 开放 4 个新安全部件（8 → 12）**：在既有 8 个部件基础上新增 `button`（普通操作按钮）、`popover`（普通弹出菜单）、`tab`（标签页）与 `scrollbar`（滚动条滑块），沿用同一套安全白名单属性与范围检查，严格排除审批框、对话框与高风险提示；并在 `scripts/check-desktop-presentation.mjs` 补充四类新部件的可点击性、可读性与审批隔离回归检查。
- **新增 6 种实时动效与 5 套边框花纹**：动效从 15 种扩充到 21 种，新增薄雾（`mist`）、蒲公英（`dandelion`）、涟漪（`ripples`）、羽毛（`feathers`）、云影（`clouds`）和纸鹤（`cranes`），均采用噪声驱动自然运动与风场联动；边框花纹从 10 套扩充到 15 套，新增回纹（`fret`）、祥云（`cloud`）、冰裂（`icecrack`）、藤蔓（`vine`）和像素边（`pixel`），同步更新工坊图标、桌面换肤器、双语 README 与重拍配图。
- **自定义九宫格边框花纹**：`presentation.frame` 新增 `"custom"`，支持上传静态 PNG/WebP（16–512 像素、≤300 KB，拒绝 SVG / 动图 / EXIF）作为输入框九宫格边框图（包内 `frame.png` / `frame.webp`），并支持 `frameSlice`（上/右/下/左 4–64 px 整数切片）与 `ornamentStrength` 宽度控制；仅在输入框边缘生效、不覆盖文字，工坊、主题包、社区预览与桌面换肤器全链路打通。
- **自定义粒子图动效**：`theme.json.effects.particles` 与 `second` 新增 `kind: "custom"`，支持上传静态 PNG/WebP（16–256 像素、≤200 KB，无 EXIF/动图）作为自定义粒子贴图（包内 `particle.*` / `particle-2.*`），并在 `fall`（飘落）、`rise`（上升）、`float`（漂浮）三种运动方式间切换；支持自动去纯色底、风场联动、主层与第二层独立叠加，工坊预览、草稿、主题包、社区投稿页及桌面换肤器全链路打通。
- **背景图 AI 生图构图指南与提示词生成器增强**：工坊“用 AI 生一张”新增“极简纹理”画风及“不要把飘雪/花瓣/雨丝/光斑画死在静态图里（留给实时动效叠加）”负面约束；帮助页新增“背景图构图指南”章节（含分区表、避坑原则、改词速查与四步工坊验收，中英文同步），并新增 [docs/background-art-guide.md](docs/background-art-guide.md) 独立参考文档及 `scripts/test/prompt.test.mjs` 单元测试。
- **主题工坊十角色调色盘、共用页内取色器与点预览改色**：
  - 引擎新增 `packages/engine/src/roles.ts`（导出 `PALETTE_ROLES` 与 `applyRole` 等纯函数），将 50 个可编辑颜色变量归纳为十个中文语义角色（背景、边框、文字、强调色、强调色上的字、成功、警告、错误、信息、青色标记）；选色后主变量逐字符保留所选 HEX，同类派生变量基于 OKLCH 自动值同步色相并按比例缩放浓度（上限 0.2），明暗两版隔离，支持“同步到另一版”“恢复自动”“全部恢复自动”及即时可读性检查与显式“修复”。
  - 工坊新增共用页内取色器浮层（`apps/studio/src/picker.js`）：2D 明暗饱和度方块、色相带、HEX 输入、`EyeDropper` 吸管 / “从背景图取色”、图片色 / 主题十角色 / 强调色搭配色 / 最近 12 色四排色块；拖动仅预览、松手提交单次撤销，完整支持键盘操作与 390px 窄屏；替换工坊全部原生 `<input type="color">`（基础强调色、动效色、高级变量列表）。
  - 工坊画布上方新增默认开启的“点预览改颜色”开关，点击预览中的侧栏、背景、输入框、发送按钮、正文文字或边框直接打开对应角色取色器；原底色/强调色滑块折叠保留在“按色相和浓度调”中。换肤器“我的微调”同步新增个人强调色快捷覆盖（复用 `applyRole`，不改动主题包本身）。
- **双层动效叠加与风力/风向控制**：`theme.json.effects` 新增可选 `second`（第二层粒子，禁止与主层同种，叠画在主层后方）和 `wind`（`strength` 0–1、`direction` −1…1，影响飘雪、花瓣、落叶、细雨、余烬、孔明灯与气泡）；工坊“装饰”页新增“再加一种”和“风力/风向”滑块，网站预览、详情页和桌面换肤器同步渲染；换肤器把“动效强度”拉到 0 时同时关闭两层动效。
- **换肤器“流畅动效（60 帧）”按主题微调开关**：`SkinTweaks` 新增默认关闭的 `smooth` 选项，在“外观 → 我的微调”开启后可将当前主题的粒子动效上限从 30 帧提高到 60 帧（仍遵守后台失焦暂停与系统“减少动态效果”规则）；并在 [桌面部件与外观](docs/desktop-presentation.md) 记录 1920×1080 下 30 帧与 60 帧的实测绘制耗时对比。
- **主题详情页三层操作层级**：主操作突出“装进 cc-haha”（无主题包的主题码/示例页自动以“下载 .zip”为主操作），次操作并排“下载 .zip”与“以此制作”，第三层将点赞、收藏、加入合集、复制链接、复制主题码和举报收拢为紧凑图标工具栏（含 `aria-label` 与悬浮提示），在 390px 窄屏单行容纳不换行。
- **网页一键装进 cc-haha（`cc-haha-skin://` 协议）**：Windows 安装脚本注册当前用户级协议处理器 `cc-haha-skin://install?id=<主题编号>&v=<版本>`（卸载时自动清理）；网站详情页与主题卡片新增“装进 cc-haha”入口（保留“下载主题包”，未检测到换肤器时给出安装提示）。协议链接只允许安全主题编号与版本，拒绝 `u=`/`url=`/`n=` 等任意下载或展示参数；换肤器仅从固定白名单站点匿名下载（禁止跨源重定向、16 MB / 30 秒上限），核对 SHA-256 与完整安全检查并在主题面板展示名称、作者、版本、来源、大小和可读性供用户确认，绝不静默安装，应用失败自动回滚。
- 晨山、夜港、纸本、苔原、极光、星河、落日换为原创 AI 插画背景，官方主题版本更新为 1.7.0；保留实时动效与原有挂件。同步双语简介、素材来源与许可、首页及 README 配图，增加九套主题对照。
- 星穹书房和樱庭画室的新会话输入框沿用 cc-haha 的原生宽度。网站的九套桌面预览统一采用 v0.7.8 的输入框宽度和左右留白，便于在同一布局下比较。纸本的阅读区透明度按主题设定生效，浅色山水保留墨色层次。
- 账号菜单增加“切换账号”：取消或登录失败保留当前账号，新账号登录成功后切换会话；Google 和 GitHub 请求选择账号。
- 用户管理增加删除站内账号，封禁、解封、退出所有设备和删号均需二次确认；删号还需填写理由并输入用户编号，当前账号和管理员受保护。删除清理站内内容与关联数据，不删除第三方账号。
- 审核后台增加投稿审核开关，默认开启；关闭后新投稿通过原有校验即可发布，已有待审作品仍留在审核队列。设置变更记录审核日志。

### 修复

- 适配 cc-haha 0.7.9：它新增的深色外观“深灰”（`neutral-dark`）按深色底处理，套用主题的深色版本。原生主题原型补丁的样式表同样把它算作深色。主题面板不再对 0.7.8、0.7.9 提示“版本还没核对过”。
- Windows 安装器和 ZIP 中的换肤器现在显示打包时指定的版本号。打开已选的 cc-haha 后再次安装，会提示先退出，并显示安装日志位置。
- 首页切换背景时保留上一张已加载的图片，直到新图加载并完成淡入；慢网、连续切换和图片加载失败不再提前露出空背景，减少动态效果时立即清理旧图层。首屏“制作主题”按钮的悬停亮度也使用平滑过渡。
- 萤火虫动效的速度滑块即时生效且不重置粒子位置；修正帧率上限在 70 Hz 等刷新率下失效的问题，保留真实时间步长，避免动效随刷新率变速。补充速度更新、非 60 Hz 帧率和首页背景交接回归检查。
- **网站浅色模式的墙面是白的**：`site.css` 用了 `--grain`，但它只在深色模式里定义过；浅色模式下整条 `background` 声明失效，页面底色退回浏览器默认的白色，设计里的暖白纸面和纸纹都没有显示。现在浅色模式有自己的纸纹，并且就算纸纹缺失，底色也照常显示。
- **网站上的过渡全都没有生效**：`home.css`、`site.css`、`help.css` 里 21 处过渡都写了 `var(--ease)`，但这个变量从来没有定义，浏览器把整条 `transition` 当作无效，于是按钮、导航、卡片的悬停变化和首屏换主题都是瞬间跳变。现在定义了这条缓动曲线。
- 登录弹窗提供独立注册页签、平台图标、密码显隐与短屏滚动；修复关闭重开后旧请求提前启用新表单的问题，导航补充 GitHub 图标。
- Windows 安装程序的 GitHub 构建流程通过环境变量传递版本号，避免手动输入被当作构建命令执行。

### 变更

- **动效重写：照实物的样子动**（引擎 `ambient.ts`，15 种动效的种类、参数和主题包格式都不变）。以前每个粒子各套一条正弦曲线：所有雪花用同一个频率左右摆，所有花瓣用同一个速度翻面，萤火虫原地呼吸，余烬的轨迹是整齐的波浪线，东西均匀地撒满窗口——看起来像屏保。现在：
  - **一阵风管所有东西**：风有缓慢的涨落，还有从左向右扫过窗口的阵风；相邻的雪花、花瓣、雨丝一起偏过去，阵风来时花瓣成群出现，风停时稀疏。
  - **没有共用的时钟**：摇摆、闪烁、明暗改用带各自种子的平滑噪声，没有两样东西同步，也没有哪一样会原样重复。
  - **各有各的习性**：花瓣和落叶左右摇摆着落，摆到两头最慢、从中间俯冲过去，另有一部分翻着跟头落；萤火虫暗几秒、慢慢亮起、停一下再慢慢暗下去，亮的时候飞出一小段弧线，还会带动旁边的一起亮；余烬成簇从火堆里迸出，起初很快，随后被翻卷的气流带着走，由白变橙再变暗红，快的时候拖成一道火星；流星都从同一个辐射点飞出，多数暗、少数亮，亮的留下余迹，出现的间隔是随机的而不是固定节拍；蝴蝶一小段一小段地飞，每段换一次方向，每次扇翅身体往上一送，偶尔张着翅膀滑翔；孔明灯和气泡从几处成批放出，气泡会破；雨丝的倾斜跟着风一起变，按下落方向画成拖影，任何帧率下都不会断成虚线，落地除了水圈还溅起一两滴。
  - **极光**从一团柔和的彩色雾改成真正的光幕：一排细长的竖直光柱立在一条清晰的下沿上，底部最亮，向上淡成偏紫的顶；下沿缓慢起伏，光柱沿着它漂移，光幕折回的地方亮度叠加；几道光幕同一色系，不再各染一种颜色。
  - **光柱**都从窗外同一个太阳射出、略微发散，每道各自明暗；**星光**是不规则的闪烁（越靠近地平线越明显），多数暗、少数亮，将近一半沿一条星带分布；**闪光**是瞬间亮起、慢慢消失的十字光芒，不再旋转；**光斑**随镜头缓慢漂移，各自淡入淡出；**飘雪**去掉了旋转的六角冰晶，近处的雪是失焦的光斑。
  - 换一种动效时新的淡入约一秒，不再突然出现。新增 `maxFps` 选项：cc-haha 里仍是最多 30 帧/秒，网站上的展示用 60 帧/秒。
  - **极光和光柱省了大半开销**：这两种是大片的柔光，现在画在比窗口小的画布上（极光为三分之一，光柱为一半），由浏览器拉伸，本来就该是柔的；极光不再每帧画两千多条渐变细条，改为逐像素累加后一次贴上。在没有显卡加速的无界面 Chromium 里实测，1920×1080 下极光每帧从约 19 毫秒降到约 6 毫秒，光柱从约 10 毫秒降到约 5 毫秒；2560×1440 下极光从约 37 毫秒降到约 8 毫秒。其余 13 种每帧都在 1–4 毫秒，和以前相当。
  - 新增 `packages/engine/test/ambient.test.ts`：15 种动效各跑两分钟，检查没有异常数值、画面没有空掉，以及极光的画布大小和发光位置、帧率上限、静止帧、暂停与恢复、切换种类。
- **网站动效去掉套路**：首屏文字不再一行接一行地浮上来，打开就在；首屏换主题改为真正的交叉淡入（旧画留在下面，新画淡入盖上去；以前是先变空再淡入，还带一次缩放）；卡片、缩略图、工坊里的选项悬停时不再整体上浮，只有边框变成黄铜色。首页“细节”展厅每种动效展示 9 秒（原 6.5 秒）。
- **README**：开头改成一句话说明是什么、和别的换肤有什么不同；新增“不只是换一张壁纸”一节；还没有发布安装包，所以“安装”一节移到展示内容之后，并写明当前状态；“15 种动效”说明和动图按新动效更新（`effects.webp` 现为 12 秒）。中英文同步。发布首个 Release 后应把“安装”移回最前面。
- README：修正与事实不符的说法，更新配图，调整结构。
- **工坊布局**：宽屏（1180px 起）工具移到画布右侧、占满整列高度（以前在画布下方只有约 200px 高，大部分内容要在小框里滚动）；画布也随之变大（1280×720 下从约 465px 宽到约 735px 宽）。分隔条在宽屏时调宽度（左右方向键），窄屏仍在下方调高度；专注预览、草稿、所有输入 ID 不变。
- **工坊引导**：“基础”开头加“从哪里开始”四个入口（用我的图片、从官方主题改、用 AI 生一张、图案背景）；每个阶段末尾有“下一步”；“放一张图 → 摆好图片 → 强调色”排在前面，界面风格随后。
- **动效质感**：花瓣、落叶、蝴蝶、孔明灯改为预先画好的柔边贴图（带明暗、叶脉/翅脉、纸面肋条），最近和最远的一层轻微失焦；蝴蝶改成前翅尖、后翅带尾突的形状；光斑去掉偏绿的色相和硬边；光柱改为五层叠加、横向渐隐；极光下沿更柔；气泡的彩虹边更淡。帧率、数量上限和后台暂停的规则不变。
- **网站细节**：墙面加极淡的纸纹；所有过渡统一一条缓动曲线；下拉框统一画箭头；滚动条变细并跟随主题颜色；正文避免孤字换行。
- **安装说明**：网站首页、帮助页、README 和换肤器说明改为先下载 `cc-haha-skin-Setup.exe`，并说明未签名时的 Windows 提示；ZIP + `cc-haha-skin-setup.cmd` 保留为备选。
- **README 重写**：首图、徽章、三步安装、插画主题、动效动图、风格、花纹与图案、工坊配图（`docs/images/readme/`，来源见 `docs/screenshots.md`），完整功能表折叠；中英文同步。
- 首页“主题风格”六张卡片改用新会话标题和输入框的特写（`assets/gallery/style-*.jpg`，由 `scripts/capture-home-gallery.mjs` 生成）：以前六张都是同一张代码截图换底色，缩小后分不出风格；现在材质、花纹、发光和投影一眼能看出区别。
- 工坊图案背景重画三种：**光晕**只用相邻色相（不再混成泥色），加柔光斜束和失焦光斑；**冰裂窗棂**沿长边切分，格子更匀称，木条带阴影和高光，纸面有背光；**星图**加银河光带、黄道十二宫环、发光的星座，深色下不再看不见。
- 网站还没配置登录时，不再显示只会弹出“还没有配置登录”的“登录”按钮；投稿页和“我的作品”页改为说明“投稿和收藏还没开放”，并引导先去工坊做主题、导出 .zip。帮助页支持情况更新：投稿“待开通”，一键安装“开发中”。
- **网站外观改版：展厅**（只改网站和工坊外壳，主题包格式和引擎不变）
  - 全站统一一套外观：暖白（深色时为夜色）的墙、象牙色衬纸、墨色文字和一条黄铜色细线。以前首页是棕色、其他页面是青绿色，看起来像两个网站。工坊用同一组颜色。
  - 标题改用衬线字（Noto Serif SC SemiBold，只保留网站用到的约 1000 个字，154 KB，自托管）；正文仍用系统字体，中文标题不再压字距。
  - 首页首屏改成“展厅”：背景是当前展示主题自己的画，文字、按钮颜色取自这个主题的底色和强调色；顶栏浮在画上，往下滚动时恢复成普通顶栏。下面是一排主题小图，点哪个，整屏连同按钮颜色一起换。
  - 首页各节加编号小标签；插画作品、六类风格、官方主题都放进衬纸框；风格卡片放大到侧栏、代码块和输入框这一角，不同风格的差别看得出来；官方主题按“两大、三中、四小”排列；制作流程改成带连线的三步。
  - 主题卡片的说明精简成一行风格加几个小标签，官方作品不再重复写作者。
  - 主题库、作品页、帮助页重新排版：作品页像展签（编号小标签、衬线大标题、简介加黄铜竖线、配色色卡）；帮助页目录带编号，并标出正在读的那一节。
  - 工坊：三套候选配色移到画布上方的工具栏里，画布更大；阶段导航、分区标题与网站统一。
  - 页脚改为品牌、说明和两列链接；所有页面加了图标（favicon）和浏览器顶栏颜色。
- 网站已经上线，去掉“网站还没上线”的旧说法：帮助页开头、“分享链接打不开”问答、支持情况表，以及作品页和工坊里“复制链接”的提示（在本机运行时仍会提醒链接只能在本机打开）。
- 浏览器检查脚本不再写死某台 Windows 电脑上的 Playwright 和 Chromium 路径，改为和 `check:site` 一样自动查找（也可以用 `PLAYWRIGHT_MODULE`、`CHROMIUM_EXECUTABLE` 指定）；截图默认存进 `dist/` 下，不再写到仓库外面的文件夹。

### 新增

- **账号与作品社区（未发布）**：增加 GitHub、Google、X 的稳定身份与一次性 PKCE 登录事务，保留旧账号和作品归属；实现 Firebase 邮箱注册、登录、重发验证与重置密码，最多一小时的邮箱会话实时校验账号状态，未验证邮箱不能投稿或互动，删号需重新认证并先删 Firebase 身份（跨服务删除非原子）。增加独立点赞、浏览与下载统计、北京时间日/周/月/总榜、完整搜索分页、评论举报与站内通知、作者资料关注和默认私有合集；迁移保留旧累计下载，删号清理关联内容。管理员可导出 AI 审核资料、复制提示词、导入并保存 JSON 建议，未连接 AI 模型，不自动通过或驳回。2026-11-01 已批准 Firebase，创建免费 Spark 项目并启用 Email/Password；项目配置接入、真实发信及登录验收仍待完成；账号绑定未实现，本条不表示生产已开通。
- **Windows 安装程序**：`npm run pack:windows -- --version x.y.z` 生成 `cc-haha-skin-Setup-vx.y.z.exe`（NSIS，按用户安装，不需要管理员权限）和 `cc-haha-skin-windows-vx.y.z.zip`，各带 `.sha256`。安装程序把与 `cc-haha-skin-setup.cmd` 相同的文件解到临时目录后运行同一个 `install.ps1`，只有一条安装路径。中英文界面跟随系统，带新图标（`apps/manager/windows/installer/`）。发布 GitHub Release 时 `.github/workflows/windows-installer.yml` 自动构建并附加。
- **AI 生图提示词**（工坊）：选画什么、画风（二次元、水彩、水墨、摄影、像素）、明暗、要不要人物，生成中英文提示词，构图按 cc-haha 写好（左侧和中间留白，细节在右侧和底部），并带上当前强调色。提示词文本在 `apps/studio/src/prompt.js`。
- **首页“细节”展厅**（N°03 Craft，`apps/web/assets/craft.js`）：夜色底的一节，三样东西都是真的在跑——引擎的动效在一张画上实时播放（15 种可点选，看得见时每 6.5 秒自动换一种）；一个小 cc-haha 上换着展示 10 套边框花纹（用的就是装进 cc-haha 的同一份样式）；8 种图案背景按官方主题的配色当场画出来。滚动到附近才加载，失败时只留静态文字；“减少动态效果”时不自动轮换。后面各节编号顺延。
- 首页首屏：当前展示主题的动效轻轻飘在整幅画上（在文字遮罩之下，看不见时暂停）。
- 作品页：“动效”和“边框花纹”单独成行，带小图标和花纹图样。
- 页脚上沿加一枚黄铜花饰。效果图标移到共用的 `apps/web/shared/fx-glyphs.js`，工坊和网站共用。

- **动效 15 种**（引擎 `ambient.ts`）：新增极光、流星雨、光柱（带浮尘）、光斑、孔明灯、蝴蝶。原有九种重画：远近分层（远处小、慢、淡，近处大、快、跟着鼠标多挪一点），雪有六角冰晶和失焦的近雪，花瓣是带缺口的樱花瓣，星星有冷暖色和十字星芒，萤火一明一灭，雨滴落地有涟漪，气泡有彩虹膜，落叶分色并带叶脉。光晕从缓存的小贴图画，极光和光柱画在四分之一大小的缓冲层再放大（边缘像雾一样柔，也更省电）。帧率、数量上限、后台暂停、“减少动态效果”的规矩不变。工坊的动效选择改成带小图的夜空色块。
- **边框花纹 10 套**（引擎新文件 `ornaments.ts`）：新增巴洛克卷饰、新艺术藤线、青海波与云纹、星图。每套是一整组：输入框主饰与角饰、侧栏内侧连续花边、会话标题下的小花饰、新会话标语下的分隔花；全部裁在部件边缘的细带里，不压文字。工坊“部件”页的纹样选择加了图样卡片，换肤器面板同步十个选项。见[桌面部件与外观](docs/desktop-presentation.md)。
- **图案背景**（工坊 `apps/studio/src/patterns.js`）：没有合适的图时，按当前配色在浏览器里生成光晕、大马士革、青海波、冰裂窗棂、扇贝、花草线描、祥云、星图八种背景；生成后保留配色，并按图片像素重新做可读性调整。主题包格式不变（生成的就是一张普通背景图）。
- 官方主题 1.6.0：极光换上“极光”动效；星河换成“流星雨”和“星图”边框；落日换成“光柱”和“新艺术”边框。首页风格海报按新花纹重新生成。

- **插画主题与独立装饰构图**：新增「星穹书房」「樱庭画室」，官方主题共九套、包版本 1.5.0。背景为原创 AI 静态插画，搭配蓝金徽饰/玻璃与暖纸/织边；不包含 Live2D 或换装。雕花、蕾丝、植物、几何、电路和印刷装饰使用不同位置与图形；晨山改用印刷标记、夜港用几何接点、苔原用局部枝叶。来源见[素材记录](docs/artwork-2026-10-27.md)。
- **对照细节**：同图滑动对照增加完整界面、侧栏、输入框和阅读区四种视图，两侧保持同一缩放；支持拖动、方向键、Shift 加速、Page Up/Down 和 Home/End。窄屏下放大局部，滑块到边缘时保留可操作的键盘焦点。
- **首页主题展台**：暖白与深色页面、九套主题缩略图、双主题插画展区、六类风格画廊、图示制作流程和所选主题的制作入口。静态海报由共享皮肤引擎生成，文案保持简短。

- **整套风格构图与同图对照**：十二小类增加协调的侧栏纹样、项目标签、阅读标题、引用和代码细节；网页首页支持同图分割对照与带风格的新草稿入口。官方主题升级至 1.4.0，统一夜港、极光、晨山、落日的配色方向。详见[设计依据](docs/visual-design.md)。
- **网站部件编辑**：工坊新增「部件」，可编辑桌面已有的装饰、材质、字体、阅读参数、背景模式与部件 CSS。CSS 检查后才应用，未应用文本保留在草稿，并暂停全部导出、复制和投稿。预览彼此隔离；主题包往返、公开作品与改作保留已应用设置。README 增加线上入口和功能说明。
- **网站展览与创作工作台**：首页展示实际主题、独立明暗/三场景切换和六大类入口；主题库使用侧栏筛选；工坊改为阶段导航、中央画布及下方工具台，支持鼠标/键盘调工具台高度、专注预览、Esc 返回和方向键切换阶段。保留既有草稿、DIY、导入导出和中英文流程。
- **桌面部件外观**：现有风格扩展到字体、阅读节奏、项目标签、原创雕花/蕾丝/植物/几何/电路/印刷装饰及材质。新增受校验的部件 CSS，主题包和个人覆盖可保留、恢复；主题面板分为主题/外观/设置，增加搜索、收藏和最近使用。聊天背景支持模式选择、本地自动焦点和安全阅读面增强。见[桌面部件与外观](docs/desktop-presentation.md)。本次不改网站。

- **分层界面风格与 DIY**：六个风格大类、十二种设计小类，覆盖极简、现代、复古、自然、艺术与科技；共用材质、边缘、阴影、消息和动态配方。工坊可选择预设后继续改参数、保存草稿、导出重开；主题库按大类/小类筛选，桌面按皮肤记住个人覆盖。七套官方主题增加主小类，包版本升至 1.3.0。见 [风格与 DIY](docs/interface-styles.md)。

### 修复

- 新会话标题后采用更宽的柔和阅读底，减少中央突兀的暗斑；插画主题在宽窗口收窄首页输入框，聊天和窄窗口保留原有空间。
- 首页官方主题不再等待可选社区接口；目录与对照模块独立加载，超时或失败时保留静态图片、分类与制作入口，并可重试。主模块失败时保留英文关键入口；损坏目录重试不会重复初始化对照。

- API 重复投稿测试固定 ZIP 时间，避免同一份测试内容跨 DOS 时间戳边界后被打成不同校验值；产品打包与去重规则保持原样。
- 换肤面板改为中间内容统一滚动，标题和底部导入操作固定；小窗口全部展开时更新选项可滚动到达，重绘保留滚动位置。

### 新增（此前未发布）

- **换肤器更新**：“主题 → 版本与更新”检查正式 GitHub Release，核对整包和逐文件 SHA-256，下载后下次启动安装；每天自动检查和默认关闭的自动下载分开设置。旧版需运行一次新版 setup。增加本地程序包预览、确认和递增版本测试；安装失败恢复旧版，保留个人主题和设置。提交/合并不触发更新，草稿和预发布版不推送；私有仓库可选复用已有 gh 登录。见 [更新说明](docs/manager-updates.md)。

- **一键部署到 Cloudflare**（Windows 双击 `deploy-cloudflare.cmd`，或 `npm run deploy:cloudflare`）：装固定版本的 wrangler、登录（多个账户时选一个）、建 R2 存储桶和 D1 数据库、生成 `wrangler.toml`、构建、发布、第一次生成网站密钥、引导建 GitHub 登录应用并先向 GitHub 核对 Client ID 和 secret、最后检查线上网站（后端、数据库、GitHub 登录、安全响应头）。中途停下再运行会接着做；`--admins`、`--origin`、`--github`、`--check` 用来换审核员、换域名、换 GitHub 应用、只检查。密码类的值只经 wrangler 的标准输入交给 Cloudflare，不写进文件和日志。还没在真实账号上跑过。
- **动效**（引擎 `decor.ts`、`ambient.ts`）：主题可以带飘雪、星光、萤火、花瓣、细雨、气泡、余烬、落叶、闪光之一，数量、速度、大小、明显程度、颜色可调，可选只在新会话页；背景图可以缓慢漂移、跟着鼠标轻微移动。画在不接收鼠标的画布上，最多 30 帧/秒、180 个粒子；系统“减少动态效果”时停在一帧，cc-haha 在后台或没有焦点时暂停。
- **界面细节**（引擎 `style.ts`）：消息气泡五种样式（原样、淡彩、强调色、毛玻璃、描边）、输入框获得焦点时发光、侧栏选中的会话用强调色、滚动条/选中文字/光标染色、圆角按主题缩放；代码高亮 9 种颜色和终端 16 色按配色生成，每种代码颜色在代码块、背景、增删行上都检查可读性。
- **挂件**：最多 4 个，放在新会话标题上方、输入框上沿、主区域两个角或侧栏底部，界面前面或后面；不接收鼠标，会盖住对话列或输入框时不显示。
- **主题附带桌宠**：cc-haha 0.7 的“单张图片”格式；面板里点“放进 cc-haha”才写进 cc-haha 的桌宠文件夹，可以再移走，不碰别的桌宠。
- **主题面板**：鼠标停在主题上预览、移开恢复；“我的微调”（界面虚实、毛玻璃、动效强弱，关掉动效或挂件，每个主题各记各的，一键恢复）；随机换一个；按白天/夜晚自动切换；Alt+Shift+T 打开或关上；把 `.zip` 拖到面板上导入；列表里标出动效、挂件、桌宠。
- 七个官方主题都配上各自的动效和界面细节；夜港（灯笼）、纸本（纸鹤）、星河（月亮）带挂件，纸本带一只红纸鹤桌宠（`scripts/art/decor.py`，程序生成，CC0）。官方主题版本升到 1.2.0。
- 工坊新增 **“装饰”页**：选动效和参数、背景漂移和视差、上传挂件（选位置、大小、前后、翻转、透明度，白底一键去底）或用官方挂件、上传桌宠并起名字；“随便来一套”随机搭配。“细调”页新增“界面细节”。草稿会连同上传的挂件和桌宠图片一起保存。
- 网站的预览里能看到动效、挂件、气泡、输入框发光和代码颜色；主题卡片和作品页标出动效、挂件、桌宠；投稿页和审核队列也显示挂件和桌宠。
- 后端接受带挂件和桌宠的主题包：图片和背景图一样存起来、审核通过前只有作者和审核员看得到，删除账号时一起删掉；代码颜色不达标的投稿会被拒绝。
- 换肤器核对了 cc-haha 0.7.4（2026-10-16 发布）和 0.7.5（2026-10-20 发布），在 0.7.3、0.7.4、0.7.5 上都有端到端测试。

- **换肤器 `apps/manager`**（测试版）：用用户电脑上原版的 cc-haha 打开它并换上主题，不改 cc-haha 的任何文件。左下角“主题”按钮：选官方主题、导入主题包、删除导入的主题、回到原版、打开主题文件夹；选择会记住。通过 `--remote-debugging-pipe` 和 cc-haha 通信，不开网络端口；窗口里的脚本运行在隔离环境里，页面发来的消息逐条校验。中英文跟随 cc-haha 的语言。在官方 cc-haha 0.7.3 上有端到端测试（打开、换主题、刷新、导入好的和坏的包、删除、原版、退出）。
- Windows 一键安装 `cc-haha-skin-setup.cmd`：找到已安装的 cc-haha，检查它允许“作为 Node 运行”，把换肤器复制到 `%LOCALAPPDATA%\cc-haha-skin`，用 Windows 自带的编译器生成启动程序，放“cc-haha（主题版）”快捷方式和卸载入口。不联网、不需要管理员权限。还没在真机上实测。
- 新外观：背景图铺满整个窗口；侧栏、标签栏、输入框是半透明的毛玻璃，新会话页让整幅图透出来，对话时只在两侧透出；标题和“最近会话”等文字后面按图片实际像素留一层底，保证看得清（引擎 `skin.ts`：`skinRegions`、`buildSkinCss`）。
- 主题包的背景设置新增 `glass`（毛玻璃强度）、`workBlur`（对话时背景的模糊）和按区域的透明度提升；旧包照常读取。工坊的“适配可读性”会按需要提高侧栏和标题后面的底。
- 官方主题新增 **星河**、**落日**，共七个；七个主题都换成了新画的背景（`scripts/art/paint.py`，程序生成，CC0）。
- `apps/manager/test/screenshots.ts`：用真的 cc-haha 重拍文档里的截图。
- 主题引擎 `@cc-haha-skin/engine`：OKLCH 配色生成、从图片取色、14 条可读性规则与自动修复、背景上文字的像素级可读性测量、主题码、主题包 `.zip` 读写与安全检查、VS Code / Windows Terminal / Ghostty 配色导出（实验）。
- 引擎 `theme-file`：主题包的写入和读回放在一处；读回时把数字算不出来的颜色保留为手动修改，主题打开后和保存时一模一样。
- 主题包格式 `cc-haha-skin/theme@1`，兼容早期原型导出的 `haha-skin/theme@1`。
- 主题工坊 `apps/studio`：多份草稿存在浏览器的 IndexedDB 里，有草稿面板；从主题库以此制作、打开主题包、主题码和链接都会新建草稿，不覆盖正在改的；分享链接；许可可选 CC0；导出页显示“改自”。
- 网站本地预览版 `apps/web`（`npm run site`）：首页（两个入口、官方主题实时预览、拖一张图直接进工坊）、主题库（搜索，按明暗、色系、有无背景图、来源筛选，筛选条件写进地址）、作品页（三个场景和明暗切换的预览、许可说明、改作关系、下载、以此制作、主题码页面）、帮助页。主题库里的非官方作品是标明了的演示数据。
- 官方主题：晨山、夜港、纸本、苔原、极光（CC0 1.0）。
- cc-haha 原生导入主题的原型补丁 `integrations/cc-haha/`，基线 cc-haha v0.7.3。
- `try-cc-haha.cmd`：在 Windows 上一键构建并打开带自定义主题功能的 cc-haha 试用版，数据和平时用的 cc-haha 分开；附核对清单和一个故意做坏的主题包。
- `npm run check:site`：浏览器检查，每个页面 1440 / 1024 / 390 三种宽度，以及主要流程（包括带后端的社区流程）。
- 社区后端 `apps/api`：GitHub 登录（本机另有开发模式登录）、投稿与自动检查、人工审核、不可变版本、收藏、举报、下架与恢复、操作记录、删除账号。同一份代码跑在 Node（SQLite + 文件夹，`npm run dev` / `npm start`）和 Cloudflare Workers（D1 + R2，未实测部署）上。
- 网站的投稿、我的作品和收藏、审核、作者页；工坊里的“投稿到主题库”和版本号。
- 所有页面统一的安全响应头（只允许本站脚本、禁止被嵌入）。
- 网站和工坊的英文版：按浏览器语言自动选择，右上角可以切换（`?lang=en|zh`，会记住）。英文覆盖每个页面、工坊、登录和投稿审核流程、后端的提示和检查结果；官方主题和演示作品有英文名称和介绍；工坊用英文时，默认主题名和主题包里的 README 也是英文。浏览器检查用英文把所有页面和社区流程再走一遍，`npm test` 检查词典有没有漏词。
- `npm run release -- --version x.y.z`：准备 GitHub Release 的附件（官方主题包、原型补丁、校验和、发布说明），不联网、不自动发布。
- 字体改由本站自己提供（Bricolage Grotesque、JetBrains Mono 的拉丁字符子集，OFL 1.1），页面不再向 Google Fonts 请求任何东西：在中国大陆打开不会卡在加载字体上，也不会把访问者的地址交给第三方。浏览器检查会确认页面不向其他网站发请求。

### 相对首个提交的变更

- 主题包格式只增加了可选字段（`style`、`syntax`、`terminal`、`effects`、`stickers`、`pet`，以及挂件和桌宠图片），格式版本仍是 `@1`，旧包照常读取。
- 主题面板里的滚动条在深色主题下改为深色。
- 从侧栏“新建会话”打开的空白会话（cc-haha 0.7.4 里它在一个标签页里，和对话页是同一个页面）现在也按新会话页的样子显示：整幅图透出、标题后面留一层底、动效和挂件照常出现。以前它按对话页处理，背景更模糊、标题后面没有底。
- 工坊“导出”页“装进 cc-haha”的说明改为用换肤器导入；不再说背景要等 cc-haha 原生支持。
- 适配 cc-haha 0.7.5：它的侧栏“新建会话”改为打开新会话页本身，上一个对话还藏在页面后面（透明、不可操作）。换肤器以前把它当成“正在对话”，于是新会话页上的挂件不见了、只在新会话页的动效停了、标题后面的底没了、背景按对话页加了模糊。现在只认屏幕上真正显示的页面（引擎 `onScreen`）。
- cc-haha 0.7.5 新加的 5 个图表颜色 `--cc-series-1…5`（Token 用量图）留给 cc-haha 自己：主题包不带、换肤器不改，图表用 cc-haha 为当前浅色或深色底准备的那一套。七个官方主题上，这几种颜色和各层底色的对比度都在 3:1 以上。

- 网站、作品页和帮助里“装进 cc-haha”改为用换肤器；原型补丁改称给 cc-haha 的提议。
- 工坊的模板改用官方主题的新背景画；预览和可读性检查按 cc-haha 里的新外观计算（每个区域的透明度、标题后面的底）。
- 官方主题版本升到 1.1.0。
- 文档里 cc-haha 的截图换成通过换肤器拍的官方 cc-haha 0.7.3；以前通过开发者工具注入补丁样式拍的截图已删除。
- 网站和工坊的 cc-haha 预览改按 v0.7.3 绘制（起始页的标题、建议按钮、侧栏搜索）。带背景图时，只让主区域和侧栏（含标签栏）透出图片，透明度和装上原型补丁的 cc-haha 完全一致（在官方 v0.7.3 上核对过）；原来“对话列两边更透”的画法 cc-haha 做不到，已去掉。工坊的“背景上文字可读性”也改按实际透明度测。主题包内容不变。

- CC0 主题允许改作；不认识的许可按最严格的处理，不会被当成“允许改作”。
- 主题包里的生成参数改为完整精度；晨山、夜港按各自保存的参数重新生成（分别有 2、3 个颜色变了一级），重新打开不再出现多余的“手动修改”。
- 草稿从 localStorage 搬到 IndexedDB；旧草稿会自动迁移一次。
- `npm run studio` 现在构建整个网站，工坊在 `/studio/`。`scripts/build-studio.mjs` 由 `scripts/build-site.mjs` 取代，构建结果在 `dist/site/`。
