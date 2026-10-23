# 换肤器更新与本地测试

这是 **cc-haha-skin 换肤器**的更新，原版 cc-haha 仍按它自己的方式升级。两个版本号分别显示；cc-haha 的 0.7.5 不代表换肤器的版本。

## 已经装过旧版的人

旧版没有更新入口，需要先手动装一次带更新功能的版本：

1. 等本功能 PR 合并后，重新下载仓库的 ZIP 并解压，或把源码更新到最新 main。
2. 保存工作，完全退出 cc-haha，包括托盘图标。
3. 在新源码文件夹里双击 `cc-haha-skin-setup.cmd`。导入的主题、微调和按时间切换设置会保留。
4. 用桌面上的“cc-haha（主题版）”打开，在左下角 **主题 → 版本与更新** 中查看。

从源码直接运行时可以检查和预览本地包，但安装按钮不可用。Windows setup 会准备独立的启动入口；当前 macOS/Linux 源码运行方式尚不支持程序自动替换。

![版本与更新面板](images/manager-updates-fixture-zh.png)

上图为实际 renderer 在独立无界面浏览器中的测试截图，只含测试数据，没有启动真实 cc-haha；用于展示本地程序包需要另一次确认。

## 平时怎么用

- **检查更新**：读取本仓库最新正式 GitHub Release，显示版本和发布说明。
- **下载并在下次启动安装**：下载、核对 SHA-256 和包内文件后暂存。保存工作、正常退出 cc-haha，下次点击主题版快捷方式时安装。不会强行关闭正在使用的程序。
- **每天自动检查更新**：默认开启，启动时最多每天检查一次；检查失败也会等待一天。随时可以手动检查。
- **自动下载，下次启动安装**：默认关闭。开启后，自动检查发现正式新版时会下载并排队；仍需正常退出、下次启动才替换。自动检查关闭时不会自动下载。

没有 Release 会显示“尚无正式发布版本”，离线或没有权限会显示读取失败；这些情况都不会显示“已是最新”。私有仓库可借用本机**已有、已登录且有仓库访问权限的 GitHub CLI**。不强制安装 CLI，不在换肤器中输入或保存 GitHub 密码/token。本地更新包测试不需要 GitHub 登录。

安装只替换 `%LOCALAPPDATA%\cc-haha-skin\app`，保留同级 `themes/`、`settings.json`、`logs/`、cc-haha 路径和更新偏好。旧程序保存在 `app.previous`。替换失败会恢复旧版；新版入口启动失败时恢复旧版，重新打开主题版即可。安装中断且 app 尚未放回时，下次启动会检查安装锁并恢复旧版。日志在 `logs/manager.log`。启动协议不兼容时应重新运行 setup。

## 现在就反复测试更新

先按上面的步骤安装本功能版本。开发者每次改完代码，生成递增版本的测试包：

```powershell
npm run pack:manager -- --version 0.1.0-test.1
# 下一次测试改用 0.1.0-test.2，以此类推
```

产物为 `dist/updates/cc-haha-skin-manager-v0.1.0-test.1.zip`，旁边有 `.sha256` 文件。打包不联网、不发布、不修改当前运行程序，也不会触发网站构建。

1. 主题 → 版本与更新 → **导入本地更新包测试…**，选择这个 ZIP。
2. 核对显示的版本，再点击 **确认安装这个更新包**。只有这一步之后才排队；开启自动更新也不会跳过本地包确认。
3. 保存工作，正常退出 cc-haha（包括托盘），再次打开“cc-haha（主题版）”。
4. 查看版本是否增加，确认原来的主题、微调和时间切换设置仍在。

本地程序更新包含可执行代码，只安装来源可信的包。普通主题 ZIP 仍从 **导入主题包…** 进入，不能用它更新程序。测试版可以通过本地导入安装，普通在线检查不会推送预发布版本。版本必须比已安装版本新；正式 0.1.0 高于 0.1.0-test.1，之后测试用 0.1.1-test.1。

## 维护者何时发布

**提交和合并不触发更新。** 可以累计多次提交和 PR，确认稳定后再发布一个正式 Release；用户只在该次发布后看到新版。草稿和预发布版本不会提示给普通用户。

1. 测试完成后整理 CHANGELOG，确定递增的正式版本号，例如 `0.1.0`。源码中的 `apps/manager/version.json` 也应更新成正式版本号，方便手动安装者显示正确版本。
2. `npm run release -- --version 0.1.0` 准备 `dist/release/v0.1.0/`；它只准备文件，不联网发布。
3. 在 GitHub Releases 新建对应 `v0.1.0`，选择已测试的提交，填发布说明。上传 **`cc-haha-skin-manager-v0.1.0.zip`** 和 `SHA256SUMS.txt`，以及需要发布的其他产物。
4. 确认附件上传完毕、GitHub API 已提供附件的 SHA-256 digest，再发布正式 Release。缺失正确程序附件或 digest 时，更新器会拒绝安装。

程序包最多 512 项、32 MiB 压缩、48 MiB 展开；整包 SHA-256 来自固定仓库的 GitHub Release asset，包内每个文件另有哈希和长度校验。包不能携带安装脚本、快捷方式或写到 app 之外的路径。协议 1 的稳定引导入口由 setup 安装，不通过程序包替换；后续如需改变启动协议，应另行升级 setup。

官方说明：[GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)、[最新 Release API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)、[Release asset digest](https://github.blog/changelog/2025-06-03-releases-now-expose-digests-for-release-assets/)。

## 开发验证

`npm test` 包含程序包、控制器、真实临时目录替换/回退和启动入口测试；不会安装到个人换肤器目录。可选的 `node scripts/check-manager-updates.mjs` 使用已有 Playwright/Chromium 在独立无界面测试页检查中英文、开关、本地包确认和待安装状态，通过 `PLAYWRIGHT_MODULE`、`CHROMIUM_EXECUTABLE`、`MANAGER_CHECK_OUT` 指定现有工具及截图目录。它不启动真实 cc-haha，不读取个人会话。
