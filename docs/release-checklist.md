# 发布与网页内置安装包同步清单（Release & Web-Bundled Installer Sync Checklist）

> **长期硬性铁律（每次改动换肤器、引擎、官方主题或图标后必须执行）：**  
> 本站支持在网页内直接下载桌面换肤器安装包（`/downloads/`，由首页 `#install`、帮助页 `help/#install` 与主题详情页回退卡片共同读取 `/downloads/manifest.json`）。  
> **今后只要修改了桌面换肤器、主题引擎、官方主题包、安装脚本或应用图标，都必须同步重新生成安装包并替换网页内的 `/downloads/` 产物，随后一并部署网站与 GitHub Release，严禁只发 Release 而漏更网页内置安装包，也严禁让网页继续挂旧版 `.exe` / `.zip`！**

---

## 一、图标变更时的同步流程（单一权威源：`icon.svg`）

唯一图标源文件：`apps/manager/windows/installer/icon.svg`。修改后执行：

```powershell
node scripts/pack-windows.mjs --icon
```

该命令会自动以 16 / 24 / 32 / 48 / 64 / 128 / 256 px 无损重绘并同步覆盖全部 4 处目标文件（受 `scripts/test/site-downloads.test.mjs` 一致性校验保护）：

1. `apps/manager/windows/installer/icon.ico` — Windows NSIS 安装程序（`Setup-v*.exe`）文件图标与向导窗口图标
2. `apps/manager/windows/cc-haha-skin.ico` — 随安装包下发，嵌入本机编译的 `cc-haha-skin.exe` 启动器、桌面/开始菜单「cc-haha（主题版）」快捷方式及 `cc-haha-skin://` 协议图标
3. `apps/manager/unix/cc-haha-skin.png` — Linux `.desktop` 启动器与 macOS 安装包图标
4. `apps/web/assets/installer-icon.png` — 网页直接下载卡片展示图标（与实装桌面图标 1:1 一致）

---

## 二、构建与同步网页内安装包（自动防漂移机制）

`scripts/build-site.mjs` 已内置自动调用 `scripts/sync-downloads.mjs`：

- 自动读取 `apps/manager/version.json` 中的当前版本号；
- 自动探测 `MAKENSIS`（环境变量 → 仓库本地 `dist/windows-tooling/nsis/Bin/makensis.exe` → 系统 PATH）；
- 对全部进入安装包的文件（`PAYLOAD`、`ZIP_EXTRAS`、`UNIX_PAYLOAD`、`setup.nsi`、`icon.ico`）计算内容指纹 `sourceHash`；
- 只要以上任意文件变动，即自动重新打包 `cc-haha-skin-Setup-v<ver>.exe`、`cc-haha-skin-windows-v<ver>.zip`、`cc-haha-skin-unix-v<ver>.zip`、对应 `.sha256` 与 `manifest.json` 并写入 `dist/site/downloads/`；
- 若需强保证 `.exe` 必须生成（禁止缺 NSIS 时静默跳过），运行：

```powershell
node scripts/sync-downloads.mjs --require-exe
```

---

## 三、每次正式发版 / 更新上线前的必检五步

1. **升级版本号**：更新 `apps/manager/version.json` 与 `CHANGELOG.md`；如改动图标，先跑 `node scripts/pack-windows.mjs --icon`。
2. **构建并核对网页内置安装包**：执行 `npm run build`（自动刷新 `dist/site/downloads/` 与 `manifest.json`），检查输出日志中的版本号与 3 个安装包文件名是否与 `apps/manager/version.json` 一致，确认 `windowsExe` 不为 `null`。
3. **运行全量验证**：
   - `npm test`（含 `scripts/test/site-downloads.test.mjs` 核验图标一致性、文件字节数与 SHA-256、`apps/manager/test/windows.test.ts` 核验 BOM 与安装脚本）
   - `npm run check:site`（核验首页/帮助页/详情页无报错、双语完整、1440/1024/390 零横向溢出）
4. **同步部署网页（Cloudflare Workers）**：执行 `npm run deploy:safe`（即 `scripts/deploy-guard.mjs`，会自动核验锁定的 D1/R2/Origin/Cron 绑定、审计增量迁移、执行生产 D1+R2 冷备、强制 `esbuild` 压缩且零 `.map` 构建，并在部署后核验线上非回退；如本次发布了新版桌面安装包，请传 `--rebuild-downloads`，即 `node scripts/deploy-guard.mjs --rebuild-downloads`，使线上 `/downloads/` 立即可用最新安装包；首次初始化新 Cloudflare 账号时再使用 `npm run deploy:cloudflare`）。
5. **同步更新 GitHub Releases 镜像**：生成并上传 `dist/windows/`、`dist/unix/`、`dist/release/v<ver>/` 至对应 Tag 的 Release，保持「网页直连包」与「GitHub Releases 镜像」同版本、同 SHA-256。
