# 换肤器更新机制

用户于 2026-10-23 要求立即实现更新功能，以便在后续改动时持续测试；网站部署待此功能完成后继续。使用已为本任务新克隆的源码目录和独立 `codex/manager-updates` 分支，不改 main，不操作鼠标，不发布 Release、不改变私有仓库可见性。

## 用户流程

“主题”面板内增加“版本与更新”：当前换肤器版本、最新版本及说明、检查更新、下载并在下次启动安装、每天自动检查开关、默认关闭的自动更新开关。原版 cc-haha 版本与换肤器版本分开。下载不退出用户会话；正常退出后，下次点击原有主题版快捷方式，启动器先安装已验证的更新，再启动 cc-haha。

GitHub Releases 是正式渠道，仅接受固定仓库 `yfcyy889-ops/cc-haha-skin` 的正式非草稿版本。读取 Release asset 的 SHA-256，下载后核对全部字节，再核对包内清单。公开仓库直接 HTTPS 请求；私有仓库可选借用已安装且已登录的 GitHub CLI（不读 token，不提供账号密码输入框，不强制安装 CLI）。没有 Release 或无法授权时明确提示，不影响主题使用。

当前仓库私有且无 Release，增加“本地更新包测试”：选择本地程序更新包，先展示版本，用户再次点击安装后才排队。每次开发可生成一个递增的测试版本更新包，测试与线上相同的校验、暂存和启动安装流程。不自动把 main 的每次提交当成正式更新，不自动创建线上版本。

## 程序与数据边界

更新只替换换肤器安装目录的 `app`，保留同级导入主题、settings.json、日志、cc-haha 路径及更新偏好；不修改 cc-haha 安装目录。初次使用需从源码运行一次现有 setup，使快捷方式启动稳定的 `start.ts` 引导文件。引导文件在 manager 未运行时安装排队更新；安装失败恢复旧 app，旧版备份保留供恢复。运行中的 manager 不被强制结束。

启动协议为 1。引导文件调用当前 app 的更新模块，随后在独立进程运行新 app 的 run.ts，避免复用旧模块缓存；不执行更新包中的安装脚本。安装中断导致 app 缺失时，先用 app.previous 的安装模块核查锁并恢复旧版。manager 程序包与普通主题包是不同格式及入口，不能经导入主题执行程序更新。

## 更新包

ZIP 内为严格清单及安装用代码/官方主题：manager/src、engine/src、themes、official.json、manager/version.json。每个文件都有长度和 SHA-256；拒绝路径穿越、Windows 保留名、符号链接、大小超限、大小写重名、未列出的文件及缺失入口。默认主题 ZIP 限额不变；共用 ZIP reader 可接收内部指定的独立限额，程序更新包最多 512 项、32 MiB 压缩、48 MiB 展开。

更新包只接受严格递增版本。版本取版本文件/打包参数，不把 cc-haha 的 0.7.5 当换肤器版本。发布脚本准备 manager 更新附件及 SHA256SUMS，不联网发布。下载及暂存失败不损坏已安装 app；安装时将旧 app 重命名为备份，新 app 验证后替换；失败回退。所有文件操作校验路径位于指定安装根目录，拒绝链接目录。

## 验收

版本比较（含预发布）、Release 解析、固定源与校验和、恶意/过大包、真实临时目录暂存/安装/回滚、运行中拒绝替换、偏好持久化、每日检查节流、默认不自动安装、本地包先确认、消息边界及中英文 UI。Windows 脚本解析和 C# 启动器编译，完整 npm test、类型检查及真实本地生成更新包校验。所有应用写入验证使用临时目录，首次不替换用户当前正在使用的换肤器。

官方依据：
- https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases
- https://docs.github.com/en/rest/releases/releases#get-the-latest-release
- https://github.blog/changelog/2025-06-03-releases-now-expose-digests-for-release-assets/

边界：本轮不能声称验证过尚未发布的真实 Release 下载；记录私有仓库/无 Release 的实际检查结果及本地完整更新实验。
