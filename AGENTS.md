# cc-haha-skin 仓库协作约定

本文件适用于 `cc-haha-skin` 真实仓库根目录，优先级高于通用全局规则。

## 1. 运行环境（Node 24）
- 本地测试、构建与打包须使用 **Node 24**（`package.json` 要求 `>=22.18`），避开 Node 25.2.1 递归删目录崩溃。
- `npm test` 与 `npm run check:site` 共用 `dist/site`，须顺序执行、不得并发。

## 2. 工作树与目录边界
- **切勿修改过时 worktree `cc-haha-skin-community`**（落后 `main` 多提交，仅作历史只读参照）。
- 切勿覆盖外部现用桌面换肤器宿主目录；管理器运行测试须隔离 `LOCALAPPDATA`、`CLAUDE_CONFIG_DIR` 与 `--user-data-dir`。

## 3. 安全与逐次审批红线
- **严禁读取、打印、复制或提交任何 `client_secret*.json`** 及 OAuth、Firebase、Cloudflare、`.env`、`auth.json` 等凭据。
- **Cloudflare 生产部署**（`deploy:cloudflare` / `wrangler deploy`）、**OAuth 登录配置变更**、**缓存或历史目录清理**，以及 `git push` / `gh release create` / 仓库公开化，须先列清影响范围并获用户**逐次明确确认**。
- Windows 下不使用鼠标自动化 / Computer Use，GUI 安装与登录步骤交由用户实机执行。

## 4. 四层验收严格分账
- 正式交付必须分账汇报，互不替代，未实跑一律标注「未验证」：
  1. **离线静态 / 单测**：`npm run typecheck`、`npm test`、`npm run check:site`。
  2. **构建与打包**：`npm run release`、`npm run pack:windows`（如实注明签名状态与 SHA-256）。
  3. **隔离运行实测**：隔离目录的便携宿主 / Electron E2E 与截图回执。
  4. **用户真机 / 线上验收**：实机安装卸载、协议唤起、线上域名与 OAuth 实测；未过此层不得标 Done。
