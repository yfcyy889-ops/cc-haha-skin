# 站内 AI 生图与 MC 建设站（BlockForge Studio）共用网关指南

本指南说明如何在服务端安全配置 `cc-haha-skin` 的站内 AI 背景生图，以及如何与 **MC 建设站（`BlockForge Studio`）** 共用同一套 OpenAI 兼容 AI 网关／合作中转站，做到**一套网关配置与账单、零前端密钥暴露、双站各自独立配额与安全边界**。

> [!NOTE]
> 站内直接生图默认**关闭**。未配置服务端密钥与配额时，工坊“用 AI 生一张”只显示构图提示词生成器与复制按钮；绝不把 API Key 写入仓库、前端代码或浏览器本地存储。

## 为什么可以共用同一套网关

- **MC 建设站（BlockForge Studio）** 通过标准 OpenAI 兼容端点（`https://<gateway>/v1`）访问模型服务（如 `PARTNER_RELAY_PRESET` 或自建 OpenAI 兼容中转网关）。
- **`cc-haha-skin` 后端（`apps/api`）** 支持四类服务端生图通道：
  1. `openai-compat`：**直接复用与 MC 建设站相同的 OpenAI 兼容网关地址**（自动请求 `<AI_IMAGE_BASE_URL>/images/generations`，兼容 `b64_json` 与受白名单校验的同域 `url` 返回）；
  2. `bailian`：阿里云百炼 DashScope 原生异步任务通道（`qwen-image-3.0`，自动提交 `task_id`、轮询并转存私有对象存储）；
  3. `ark`：火山方舟 Seedream 同步通道（`/api/v3/images/generations`）；
  4. `openai`：OpenAI 官方 `/v1/images/generations`。

## 架构与安全隔离

```text
浏览器（工坊 #promptSheet）
  │  仅发结构化参数：{ subject, style, mood, person, hex, lang, idempotencyKey }
  │  （同源 CSRF 校验 + 已登录且邮箱已验证会话 + 默认仅管理员试运行）
  ▼
cc-haha-skin 后端（Node SQLite+FS 或 Cloudflare Workers D1+R2）
  │  1. 服务端拼接 cc-haha 构图提示词（左侧 18% + 中间 60% 留白、禁止烘焙粒子/水印）
  │  2. 原子扣减单人/全站日配额 + 幂等键防重复扣费；超时记 unknown 不盲目重试
  │  3. 仅由服务端持有的 AI_IMAGE_API_KEY 调用上游网关（如与 MC 建设站共用的中转站）
  │  4. 校验返回图片头、尺寸、非动图、≤16 MB（拒绝跨站重定向与内网/IP SSRF）
  │  5. 私有落盘到 R2 / 本地 files（ai-jobs/<id>.<ext>），仅任务本人同源可读
  ▼
工坊自动载入画布 → 本地提取 3 套配色 → 去除拍摄信息 → 像素级可读性检查与一键修复
```

## 快速接入配置

### 方案 A：Cloudflare Workers（线上生产推荐）

在 `wrangler.toml` 的 `[vars]` 中配置非敏感项（不要写密钥！）：

```toml
AI_IMAGE_PROVIDER = "openai-compat"
AI_IMAGE_BASE_URL = "https://你的共享中转站域名/v1"
AI_IMAGE_MODEL = "gpt-image-1"          # 按中转站实际支持的生图模型名填写
AI_IMAGE_DAILY_USER_LIMIT = "5"         # 每人每天上限
AI_IMAGE_DAILY_GLOBAL_LIMIT = "50"      # 全站每天预算硬顶
AI_IMAGE_ADMIN_ONLY = "true"            # 试运行期仅管理员可用；放开给全体登录用户时改为 "false"
# 若中转站返回的是独立 CDN 图床链接，再把对应 HTTPS 域名加入白名单（逗号分隔）：
# AI_IMAGE_ALLOWED_HOSTS = ".your-cdn.example.com"
```

再通过 Wrangler Secrets 注入密钥（与 MC 建设站共用同一中转站的专用生图 Key，或单独开子 Key 方便按站对账）：

```powershell
npx wrangler secret put AI_IMAGE_API_KEY
```

> Cloudflare Workers 强制要求 `AI_IMAGE_BASE_URL` 必须为 `https://` 域名，禁止明文 `http://`、内网 IP 或带凭据的 URL。

### 方案 B：本地 Node 联调（`npm run dev`）

适合在本机同时启动 `BlockForge Studio` 共享中转代理或本地模拟服务时验证：

```powershell
$env:AI_IMAGE_PROVIDER = "openai-compat"
$env:AI_IMAGE_BASE_URL = "http://127.0.0.1:8787/v1"   # 本地 Node 仅允许回环地址 HTTP
$env:AI_IMAGE_API_KEY = "填入本地测试或中转站密钥"
$env:AI_IMAGE_MODEL = "gpt-image-1"
$env:AI_IMAGE_ADMIN_ONLY = "true"
npm run dev
```

或在 `server.json` 中填写同名小驼峰字段（参见 [apps/api/server.example.json](../apps/api/server.example.json)）。

## 启用前核对清单

1. **预算与子 Key 隔离**：建议在共享中转站为 `cc-haha-skin` 单独签发一枚带月度/日度消费硬顶的 API Key，与 MC 建设站账单分开统计、互不影响。
2. **先开 `AI_IMAGE_ADMIN_ONLY = "true"` 小额实测**：部署后仅用管理员账号在工坊生成 1–2 张背景，核对画质、耗时、扣费与像素可读性，再决定是否改为 `"false"`。
3. **如实对外说明**：在未配置真实密钥并完成线上实测前，页面与 README 保持默认关闭状态，不宣称“免费无限生图”。
