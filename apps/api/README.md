# apps/api：社区后端

网站背后的服务器程序：平台登录、投稿检查与审核、发布、点赞与收藏、浏览及下载统计、周期榜单、评论、关注、合集、通知、举报、个人数据导出和删除账号。

生产环境已正式部署在 Cloudflare Workers + D1 + R2（规范站点：`https://cc-haha-skin.com`），支持邮箱密码（通过 Firebase 认证）、Google、GitHub 与 X 登录；各登录方式按实际服务器配置开启，未配置时对应入口自动隐藏。

同一份代码有两种跑法：

| 跑在哪 | 数据库 | 文件 | 状态 |
| --- | --- | --- | --- |
| 自己的电脑（`npm run dev`） | SQLite 文件 | 一个文件夹 | 能用，有完整测试和浏览器检查 |
| 租的服务器（VPS） | SQLite 文件 | 一个文件夹 | 代码就是上面那份；**还没在真实服务器上部署过** |
| Cloudflare Workers | D1 | R2 | 已正式上线于 `https://cc-haha-skin.com`（支持 `npm run deploy:safe` 防漂移部署与 `npm run backup:prod` 全量冷备） |

没有任何依赖，Node.js 22.18 或更高版本就能跑。

---

## 一、在自己电脑上试

1. 装 Node.js 22.18 或更高版本（<https://nodejs.org>，选 LTS）。
2. 在仓库文件夹里打开终端（Windows 上可以在文件夹地址栏输入 `cmd` 回车），运行：

   ```bash
   npm run dev
   ```

3. 浏览器打开它显示的地址（默认 <http://127.0.0.1:5175>）。
4. 右上角点“登录”，用**开发模式登录**：随便填个名字就是一个普通用户；名字填 `admin` 就是审核员。
5. 试一遍：在工坊做个主题 → “导出 → 投稿到主题库” → 填来源 → 提交；退出，用 `admin` 登录 → 右上角菜单“审核” → 通过；回主题库就能看到它。

数据存在仓库里的 `.data/dev/`，与正式数据分开。开发模式登录只在明确启用开发模式且请求来自本机地址时有效；Cloudflare 始终禁用。不要用删除数据目录代替升级迁移。

---

## 二、配置登录提供商

GitHub、Google、X 和邮箱分别配置，不需要用户把个人平台 token 交给网站。本站按 `(provider, subject)` 识别身份，保留旧 GitHub 数字 ID 对应的本站账号与作品归属；邮箱账号按 Firebase UID 识别，不按同名或相同邮箱自动合并。当前没有账号绑定、解绑。

### 正式回调地址

当前站点 origin 是 `https://cc-haha-skin.com`。提供商控制台中的回调必须逐字对应：

| 提供商 | 回调地址 | 服务端配置 |
| --- | --- | --- |
| GitHub | `https://cc-haha-skin.com/api/auth/github/callback` | `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET` |
| Google | `https://cc-haha-skin.com/api/auth/google/callback` | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` |
| X | `https://cc-haha-skin.com/api/auth/x/callback` | `X_CLIENT_ID`、`X_CLIENT_SECRET` |

正式配置同时设置 `PUBLIC_ORIGIN=https://cc-haha-skin.com`。换域名时同时修改它和三个应用的回调；授权请求须从这个 origin 发起。Workers 要求 HTTPS origin，Client ID 和 secret 必须成对提供。`/api/health` 的 `providers` 只表示配置是否齐全，不证明真实授权已成功。

### GitHub

1. 登录 GitHub，打开右上角头像 → **Settings** → 左侧最下面 **Developer settings** → **OAuth Apps** → **New OAuth App**。
2. 填写：
   - **Application name**：随便，比如 `cc-haha-skin`
   - **Homepage URL**：`https://cc-haha-skin.com`
   - **Authorization callback URL**：上表的 GitHub 回调。
3. 点 **Register application**。页面上的 **Client ID** 抄下来；再点 **Generate a new client secret**，把生成的 secret 抄下来（只显示一次）。
4. **secret 相当于密码**，不要发给别人，不要提交到 GitHub 仓库。

### Google 与 X

在对应开发者控制台建立适用于服务器回调的 OAuth 应用，登记上表回调，把应用的 Client ID 与 secret 作为服务端配置。Google 使用 `openid email profile` 并校验 ID token 签名、issuer、audience、时效和 nonce；X 使用 PKCE 与 `tweet.read users.read`，本站只读取账号资料，不请求发帖、私信或离线权限。X 的应用权限、费用和可用性需在用户自己的控制台确认。

本地验证可使用单独应用，origin 为 `http://127.0.0.1:5175`，回调分别为 `/api/auth/github/callback`、`/api/auth/google/callback`、`/api/auth/x/callback`。在本机未提交的 `server.json` 中填写实际应用配置，然后运行 `npm run dev`；提供商是否接受本机回调仍须实际验证。

Client secret 不进入源码、浏览器或聊天。Node 可使用受保护的服务端配置或环境变量；Cloudflare 用 `wrangler secret put`。平台访问令牌只用于当前协议交换，不落库。

### 邮箱密码（Firebase）

`https://cc-haha-skin.com` 已接入 Firebase Email/Password 认证；自托管部署只需在自己的 Firebase Spark 项目启用 Email/Password 并配置 Web API key 与 Project ID，无需服务账号私钥。Firebase 只承接邮箱密码；Google、GitHub、X 在本站分别配置原生 OAuth，不在 Firebase 重复启用。

- Node：在本机未提交的 `server.json` 填 `firebaseApiKey`、`firebaseProjectId`，或使用 `FIREBASE_API_KEY`、`FIREBASE_PROJECT_ID` 环境变量。
- Workers：成对配置 `FIREBASE_API_KEY`、`FIREBASE_PROJECT_ID`（示例在 `apps/api/wrangler.example.toml`），同时设置正式 HTTPS `PUBLIC_ORIGIN`。Web API key 是 Firebase 项目配置，不是服务账号私钥；不要把 Client secret 或服务账号文件当成这个值。
- 两项未填写时邮箱入口关闭；Workers 对缺少配对配置、无效 Project ID 或缺少 `PUBLIC_ORIGIN` 的配置拒绝启动。正式邮箱请求必须走 HTTPS，本机预览例外。

`POST /api/auth/email/register` 接受 `{email,password}`（注册密码至少 8 位），创建 Firebase 身份并请求验证邮件，不直接建立本站登录会话；`login` 接受同样字段，返回本站 HttpOnly 会话 Cookie 与短期 `emailAuth`；`resend` 也要邮箱和当前密码，验证身份后仅为未验证邮箱请求重发；`reset` 只要 `{email}`，请求重置密码邮件。注册、重发和重置统一返回 202 提示，不透露账号是否存在，也不保证邮件送达。验证邮件完成后需重新登录；未验证邮箱可浏览、下载及删自己的账号，不能投稿或参与社区互动。

邮箱密码仅为当前请求转交 Firebase；本站服务器不持久保存密码、Firebase ID token 或 refresh token。浏览器仅在当前标签页 `sessionStorage` 临时保存 ID token，最长一小时，不保存密码或 refresh token。本站只存会话 Cookie 哈希及 Firebase UID 绑定，会话不超过 ID token 剩余寿命、最长一小时，不自动续期。每次使用邮箱会话都需要 Cookie 与 `Authorization: Bearer <ID token>`；校验固定 Google JWKS 的签名、项目 audience/issuer、时效及 password 提供商后，再向固定 Firebase `accounts:lookup` 核查禁用、删号、改密及撤销状态。失效时重新登录，Firebase 不可用时不凭 Cookie 放行。

删除邮箱账号还需重新输入当前密码。服务器重新认证后先记录待删进度并请求删除 Firebase 身份，再删除本站账号与作品；若罕见出现远端删除后本地事务中断，支持在 `/me/#account` 自助重试收尾，并由每日定时任务（`account_deletion_jobs`）自动补偿清理。Firebase 处理邮箱认证与邮件，作品及社区数据仍留在 Cloudflare D1 / R2。

---

## 三、部署到自己的服务器（VPS）

> 下面的步骤按常见做法写成，**还没有在真实服务器上走过一遍**。第一次部署时如果哪一步对不上，告诉我具体报错。

以 Ubuntu 为例，需要一个域名指向这台服务器。

1. 装 Node.js 22（用 <https://github.com/nvm-sh/nvm> 或 NodeSource）和 git。
2. 取代码并构建页面：

   ```bash
   git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
   cd cc-haha-skin
   npm run build
   ```

3. 按“二”配置要启用的登录应用，网址用你的域名。
4. 把 `apps/api/server.example.json` 复制到仓库根目录，改名为 `server.json`，填上 `publicOrigin`、所选提供商的 ID 和 secret、`adminLogins`（经过 GitHub 身份验证的审核员用户名）。未启用的提供商留空。`server.json` 已在 `.gitignore` 里，仍须限制文件读取权限，不要分享或提交。
5. 先试运行：`npm start`，能看到 `site: http://127.0.0.1:5175/` 就行，按 Ctrl+C 停掉。
6. 用 systemd 让它开机自启、崩溃自动重启，新建 `/etc/systemd/system/cc-haha-skin.service`：

   ```ini
   [Unit]
   Description=cc-haha-skin
   After=network.target

   [Service]
   WorkingDirectory=/home/你的用户名/cc-haha-skin
   ExecStart=/usr/bin/env node apps/api/node/server.mjs --config server.json
   Restart=always
   User=你的用户名

   [Install]
   WantedBy=multi-user.target
   ```

   然后 `sudo systemctl enable --now cc-haha-skin`。
7. 用 Caddy 提供 HTTPS（自动申请证书）。`/etc/caddy/Caddyfile`：

   ```
   skins.example.com {
     reverse_proxy 127.0.0.1:5175
   }
   ```

   `sudo systemctl reload caddy`。因为前面有 Caddy，`server.json` 里要有 `"trustProxy": true`。
8. **备份**：数据全在 `.data/site/`（`site.db` 和 `files/`）。定期把整个文件夹复制到别处；复制前最好先 `sudo systemctl stop cc-haha-skin`，复制完再 `start`。
9. **更新**：`git pull && npm run build && sudo systemctl restart cc-haha-skin`。

---

## 四、部署到 Cloudflare

> 主站 `https://cc-haha-skin.com` 已正式部署运行于 Cloudflare Workers + D1 + R2。维护者日常发布请优先使用 `npm run deploy:safe`（`scripts/deploy-guard.mjs`，自动完成锁定绑定检查、增量迁移审计、D1+R2 冷备、强制 `esbuild` 压缩构建及上线非回退核验）；首次将项目部署到你自己的 Cloudflare 账号时，使用下方引导脚本或手动步骤。

### 用脚本（推荐）

先准备好：

- Cloudflare 账号，免费版就行。R2 要在控制台开通一次，Cloudflare 可能要求先绑定银行卡或 PayPal（免费额度内不收费，以 Cloudflare 页面为准）。
- 要启用的登录提供商账号，用来建立该平台的 OAuth 应用。
- Node.js 22.18 或更高版本（<https://nodejs.org>，选 LTS）。

Windows 上双击仓库根目录的 **`deploy-cloudflare.cmd`**；macOS / Linux 上运行 `npm run deploy:cloudflare`。它一共 9 步：

| 步 | 脚本做什么 | 你要做什么 |
| --- | --- | --- |
| 1 | 把 wrangler 4.143.0（Cloudflare 的命令行工具）装进 `.deploy/wrangler/`，不装到全局 | 下载失败时它会问要不要改用国内镜像 |
| 2 | 登录 Cloudflare | 浏览器里点 **Allow**；看窗口里显示的邮箱和账户对不对；有几个账户时选一个 |
| 3 | 建 R2 存储桶 `cc-haha-skin-packs`（放主题包和背景图） | 没开通 R2 时，它会打开控制台页面：按页面提示开通，回来按回车 |
| 4 | 建 D1 数据库 `cc-haha-skin` | — |
| 5 | 生成 `wrangler.toml` | 填审核员的 GitHub 用户名（会去 GitHub 核对这个人存在） |
| 6 | 构建页面（`dist/site`） | — |
| 7 | 发布；第一次还会生成网站密钥 `SECRET` | 第一次发布时 wrangler 可能让你起一个 workers.dev 子域名，网址就是 `https://cc-haha-skin.<子域名>.workers.dev` |
| 8 | 设置 GitHub 登录 | 按窗口里的说明在 GitHub 建 OAuth 应用（三个格子怎么填会写出来，回调网址已复制好），把 Client ID 和 Client secret 粘进窗口 |
| 9 | 检查线上网站：后端、数据库、GitHub 登录、页面安全响应头 | — |

中途停下（比如等 R2 开通），再运行一次会接着做，做完的不会重做。不想现在设置 GitHub 登录也可以跳过：网站能看、能下载，只是不能登录和投稿。

部署脚本仍只引导配置 GitHub；Google、X 和 Firebase 邮箱需按“二”和下方手动方式补充配置。`SECRET` 与 Client secret 通过 wrangler 标准输入交给 Cloudflare，不写入项目文件或日志。脚本对 GitHub 配置的探测不能代替一次真实授权、回调及登录验收。

#### 以后

| 想做的事 | 怎么做 |
| --- | --- |
| 发布新代码 | 更新仓库（`git pull`）后再双击 `deploy-cloudflare.cmd` |
| 换审核员 | `deploy-cloudflare.cmd --admins 名字1,名字2` |
| 用自己的域名 | 域名先加到同一个 Cloudflare 账户里（DNS 由 Cloudflare 管），再运行 `deploy-cloudflare.cmd --origin https://skins.example.com`。脚本把它设成这个网站的自定义域，并提醒你把 GitHub 应用里的两个网址改成新的；workers.dev 地址仍然能打开。换回来：`--origin none` |
| 换 GitHub 应用或 secret | `deploy-cloudflare.cmd --github` |
| 只检查线上网站，不发布 | `deploy-cloudflare.cmd --check` |
| 用国内镜像下载 wrangler | `deploy-cloudflare.cmd --mirror` |

在命令行里运行时，选项跟在后面，比如在仓库文件夹的地址栏输入 `cmd` 回车，再输入 `deploy-cloudflare.cmd --check`。

#### 电脑上留下了什么

都在 `.gitignore` 里，不会被提交：

- `.deploy/wrangler/`：脚本用的 wrangler。删掉的话下次会重新下载。
- `.deploy/cloudflare.json`：用哪个账户、数据库编号、审核员、网址。没有任何密码类的值。
- `.deploy/logs/deploy.log`：脚本运行的命令和输出，出错时看。
- `.deploy/wrangler.toml.before-script`：如果原来有手写的 `wrangler.toml`，第一次运行时移到这里。
- `wrangler.toml`：脚本生成，每次运行都会重写。
- Cloudflare 的登录状态由 wrangler 存在你的用户文件夹里。要退出登录：`node .deploy/wrangler/node_modules/wrangler/bin/wrangler.js logout`。

#### 免费版够不够用

平台配额与费用以部署账户的控制台和 Cloudflare 当前说明为准。投稿校验、周期榜单和统计会消耗请求与计算资源；本地或模拟测试不能代替真实账户下的容量验证。

### 手动（不用脚本）

脚本做的就是下面这些；想自己一步步来，或者脚本哪一步卡住了，可以照着做。

1. 注册 Cloudflare 账号，开通 R2。
2. 在仓库文件夹里：

   ```bash
   npx wrangler login                              # 浏览器里授权
   npx wrangler d1 create cc-haha-skin             # 记下输出里的 database_id
   npx wrangler r2 bucket create cc-haha-skin-packs
   ```

3. 把 `apps/api/wrangler.example.toml` 复制到仓库根目录，改名为 `wrangler.toml`，填上自己的 `database_id`、`ADMIN_LOGINS`、`PUBLIC_ORIGIN`。更新现有站点时先核对真实绑定，不要重复新建数据库或存储桶。
4. 构建并发布：`npm run build && npx wrangler deploy`。
5. 设置站点密钥，以及准备启用的提供商配置（每条命令提示输入真实值；未启用的整对省略）：

   ```bash
   npx wrangler secret put SECRET          # 随便一长串字母数字，比如 64 位
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put X_CLIENT_ID
   npx wrangler secret put X_CLIENT_SECRET
   ```

6. 按“二”核对所选平台的回调、权限与应用状态；邮箱还需在 Firebase 启用 Email/Password，并在 Workers 配置同一项目的 `FIREBASE_API_KEY`、`FIREBASE_PROJECT_ID`。没有配置的方式不显示为可用，最后逐一完成真实登录；邮箱另验收验证邮件、重置密码和删号。

数据库在 API 请求初始化时执行幂等增量迁移，保留旧用户、作品和累计下载；先备份再正式发布。页面的安全响应头由 `dist/site/_headers` 提供。

---

## 配置项

| 名字 | `server.json` 里 | 环境变量 | 说明 |
| --- | --- | --- | --- |
| 端口 | `port` | `PORT` | 默认 5175 |
| 监听地址 | `host` | `HOST` | 默认 `127.0.0.1`（只在本机可访问，外面用 Caddy 转发） |
| 数据文件夹 | `dataDir` | `DATA_DIR` | 默认 `.data/site`（`--dev` 时 `.data/dev`） |
| 网站地址 | `publicOrigin` | `PUBLIC_ORIGIN` | 正式 HTTPS origin，三个平台的回调和同源检查要用 |
| 在反向代理后面 | `trustProxy` | `TRUST_PROXY` | 前面有 Caddy/Nginx 时设为 `true` |
| GitHub 登录 | `githubClientId` / `githubClientSecret` | `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 不填就没有 GitHub 登录 |
| Google 登录 | `googleClientId` / `googleClientSecret` | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 不填就没有 Google 登录 |
| X 登录 | `xClientId` / `xClientSecret` | `X_CLIENT_ID` / `X_CLIENT_SECRET` | 不填就没有 X 登录 |
| Firebase 邮箱 | `firebaseApiKey` / `firebaseProjectId` | `FIREBASE_API_KEY` / `FIREBASE_PROJECT_ID` | 同一项目的 Web API key / Project ID，两项都填才开放邮箱入口；无需服务账号私钥 |
| 审核员 | `adminLogins` | `ADMIN_LOGINS` | 以可信 GitHub 身份匹配，多个用逗号；同名 Google/X 用户不会因此获得权限 |
| 密钥 | `secret` | `SECRET` | Node 未填时自动生成并存在数据文件夹里；Workers 必须配置 |

---

## 安全上做了什么

- **只接受本站页面发出的写操作**：所有改数据的请求都核对 `Origin`。
- **登录 cookie**：`HttpOnly`、`SameSite=Lax`，HTTPS 下加 `Secure`；服务器只存它的哈希。
- **平台登录**：10 分钟的一次性服务器事务、state、PKCE、固定回调；Google 另校验 OIDC 签名与 nonce。令牌不保存，不按邮箱或同名合并账号。
- **邮箱登录**：Cookie 哈希与 Firebase UID 绑定；每次需要短期 Bearer ID token 并实时核查账号状态；密码、ID token、refresh token 不落库；未验证邮箱不能投稿或互动。注册、登录、重发、重置及删号按邮箱和请求来源的 HMAC 哈希限流。
- **开发模式登录**：只在 `--dev` 打开时存在，并且只回应发往 `localhost` 的请求；Cloudflare 上永远没有。
- **投稿检查**：zip 安全（链接、路径、加密、压缩炸弹）、只允许主题包该有的文件、清单校验和、许可、全部可读性规则、图片格式和尺寸、图片不带 EXIF/XMP、不是动图、改作许可、不重复、版本号递增。
- **未审核的内容不公开**：主题包和背景图在通过前只有作者和审核员能看到。
- **AI 辅助审核**：仅管理员界面和 API 可用；只导出资料、复制提示词并保存导入的建议，没有连接 AI 模型，不自动通过或驳回。
- **发布的版本不可改**：修改只能投新版本，重新审核。
- **统计隐私**：浏览、下载按可信访客标识、作品、北京时间日期和指标做 HMAC 去重，应用数据库不存明文 IP；统计请求清理早于 35 天前日期的新去重记录。旧下载以累计基线参与新统计，不补造历史浏览或点赞。
- **社区权限**：点赞与收藏独立；禁止自赞。评论为纯文本，私有合集仅所有者可读写；隐藏或下架内容立即从通知、合集和榜单中过滤。并发审核仅赢家改变可见性并写一条审计。
- **频率限制**：每人每天投稿 10 次、作品或评论举报各 20 次、点赞操作 1000 次、建合集 20 次；评论每 5 分钟最多 10 条，合集最多 100 项；统计请求按访客每日限制 5000 次。
- **页面安全头**：只允许本站脚本，禁止被嵌入别的网站。

没有做的：验证码、对图片内容的自动识别。审核靠人。

---

## 接口

| 方法 | 地址 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 后端是否在、能用哪些登录方式 |
| GET | `/api/me` | 当前登录的人 |
| GET | `/api/auth/:provider`、`/api/auth/:provider/callback` | `github`、`google`、`x` 登录，配置后才开放 |
| POST | `/api/auth/email/register`、`/login`、`/resend`、`/reset` | Firebase 邮箱注册、登录、重发验证、重置；字段和限制见“邮箱密码” |
| POST | `/api/auth/dev` | 开发模式登录（仅本机） |
| POST | `/api/auth/logout` | 退出 |
| GET | `/api/themes`、`/api/themes/:id` | 已发布的主题、某个主题的详情和版本 |
| GET | `/api/themes/:id/versions/:version/pack` | 下载主题包 |
| GET | `/api/media/:key` | 背景图 |
| PUT / DELETE | `/api/themes/:id/favorite` | 收藏 / 取消 |
| PUT / DELETE | `/api/themes/:id/like` | 点赞 / 取消，与收藏独立 |
| GET | `/api/themes/:id/stats` | 点赞、收藏、下载、浏览及当前用户状态 |
| POST | `/api/themes/:id/view`、`/api/themes/:id/download` | 详情浏览；官方静态主题包下载点击 |
| GET | `/api/rankings` | `period=day\|week\|month\|all`、`metric=combined\|likes\|downloads\|views` |
| GET / POST | `/api/themes/:id/comments` | 评论列表 / 发表纯文本评论 |
| DELETE | `/api/comments/:id` | 本人或审核员删除评论 |
| POST | `/api/comments/:id/reports` | 举报评论，`{reason, detail}` |
| POST | `/api/themes/:id/reports` | 举报 |
| GET | `/api/users/:login` | 作者页 |
| GET | `/api/profiles/:id` | 按本站稳定 ID 读取作者资料 |
| PATCH | `/api/me/profile` | 编辑昵称与简介，`{nickname, bio}` |
| PUT / DELETE | `/api/profiles/:id/follow` | 关注 / 取消关注 |
| GET | `/api/profiles/:id/followers`、`/following` | 粉丝 / 关注列表 |
| GET / POST | `/api/collections` | 查询 / 创建合集，`{title, description, visibility}`，默认私有 |
| GET / PATCH / DELETE | `/api/collections/:id` | 查看 / 所有者修改 / 删除合集 |
| PUT / DELETE | `/api/collections/:id/items/:workId` | 所有者添加 / 移除作品 |
| GET | `/api/me/notifications` | 当前用户收到的作品评论通知 |
| PUT | `/api/me/notifications/:id/read` | 标为已读 |
| POST | `/api/submissions` | 投稿（表单：`pack` 文件和说明字段） |
| GET | `/api/me/submissions`、`/api/me/favorites` | 我的投稿、我的收藏 |
| GET | `/api/me/export` | 自助导出当前登录用户的全部非机密个人数据（JSON 附件，`Cache-Control: no-store`，每日限 10 次，`HEAD` 不计额） |
| POST | `/api/me/versions/:id/withdraw` | 撤回审核中的版本 |
| DELETE | `/api/me` | `{confirm: 用户名}` 删除账号和全部投稿；邮箱账号还须 `{password: 当前密码}`，先删除 Firebase 身份 |
| GET | `/api/admin/queue`、`/api/admin/reports`、`/api/admin/audit` | 审核员：待审、举报、操作记录 |
| GET | `/api/admin/users` | 管理员用户列表；`q` 字面搜索、`status`（`all`、`active`、`banned`）、`limit`/`offset` 分页；不返回登录凭据或第三方 subject |
| POST | `/api/admin/users/:id/ban`、`/unban` | 封禁需 `{reason}`（2–500 字）；解封可用 `{}`；保护当前管理员和其他可信管理员 |
| POST | `/api/admin/users/:id/revoke-sessions` | `{}` 撤销普通用户全部本地会话，保留账号、身份和作品 |
| GET | `/api/admin/ai-review-bundle` | 管理员导出待审资料，`limit=1..20`、`offset>=0`；含提示词及已有建议 |
| POST | `/api/admin/ai-review-advice` | 管理员保存 JSON 建议；只存建议，不改审核状态 |
| POST | `/api/admin/versions/:id/decision` | 审核员：通过 / 驳回 |
| POST | `/api/admin/reports/:id/resolve` | 审核员：下架 / 驳回举报 |
| GET | `/api/admin/comment-reports` | 审核员：评论举报 |
| POST | `/api/admin/comment-reports/:id/resolve` | `{action: "hide"\|"dismiss", detail}`；相同决定幂等，冲突决定 409 |
| POST | `/api/admin/themes/:id/remove`、`/restore` | 审核员：下架 / 恢复 |

`/api/themes` 支持 `q`、`tag`、`ownerId`、`sort=newest|likes|downloads|views|name`，返回 `{themes,total,limit,offset,more}`。`q` 最长 200 字符、20 个空白分词，每词在名称、描述、作者或标签任一处命中，词之间取 AND；`tag` 精确匹配，`ownerId` 为本站正整数 ID。分页使用 `limit/offset`，每页最多 100；作品列表默认 60，其余新分页默认 20。`/api/collections` 可用 `ownerId` 筛选；私有内容不会计入其他人的结果。

榜单采用北京时间自然日、周一开始的自然周、自然月及累计范围，综合分为 `5*ln(1+likes)+3*ln(1+downloads)+ln(1+views)`，响应同时给原始计数、范围、公式与 `trackingSince`。历史数据缺口不会回填。官方作品只接受服务器登记的 ID；私有社区作品同 ID 不会被绕过。社区主题包在实际 GET 下载时计数，HEAD 不计数；POST `/download` 仅供官方静态包记录点击，不代表文件传输成功。

### AI 辅助审核

管理员可在审核页分页导出资料、复制提示词，交给自己选定的 AI 后导入 JSON；普通用户不显示入口，API 也拒绝访问。目前没有配置模型、执行识图或自动审核。导出含未公开投稿的名称、介绍、素材来源及真人同意声明、检查结果、摘要、图片和主题包链接；文本可能含个人信息，不保证匿名化。文件链接仍需管理员登录，无法看图、缺少权利证明或结论不确定时应转人工核查，最终逐项通过/驳回仍使用原审核接口。

导入格式为 `{items:[{versionId,packSha256,recommendation,reasons}]}`，每次 1–20 条、最多 64 KB，只接受规定字段；`recommendation` 为 `approve|reject|manual`，每项 1–8 条单行纯文本理由、每条最多 300 字符。仅待审且主题包 SHA-256 一致的版本可保存；已处理、已删除或包已变化时返回 409，整批不保存。建议表独立存版本及包哈希、结论、理由、时间和操作管理员编号，更新建议不改变投稿状态。建议不自动到期；删版本、作品或投稿账号时清理，操作管理员删号时清空其操作人关联。交给外部 AI 的副本需管理员自行管理。

## 已知限制

- 服务器不解码图片，背景上的文字可读性靠审核员目测（工坊导出前已经按像素检查过）。
封禁状态存于独立 `user_bans` 表。封禁通过数据库触发器结束现有会话并写审计；统一会话闸门阻止再次登录，Firebase 远程核查返回后也会重新检查本地撤销状态。解封后必须重新登录，旧会话不会复活。账户与作品保留；不提供删除他人账号或角色编辑接口。

审核页的“用户管理”提供搜索、分页、状态筛选和上述操作；管理员可在社区作品详情直接填写原因下架，已下架页面保留恢复入口。官方静态主题没有社区下架按钮。

- 各平台配置及真人登录、邮件收取的验收状态以项目任务记录为准；自动测试使用替身响应，不等同于真实发信。不同登录方式的账号绑定未实现。
- 邮箱令牌最多一小时，不自动续期，验证邮件后也需重新登录；Firebase 身份与本站数据删除不能原子提交，罕见后续数据库失败需管理员清理。
- 站内通知目前仅用于作品评论；审核结果仍需去“我的作品和收藏”查看，没有邮件提醒。
- 还没有云端草稿（草稿只在浏览器里）。
- Node 的 `node:sqlite` 状态以所用运行时为准；专项测试不代表已在真实 Cloudflare 或平台账号上完成验收。

## 代码结构

```
src/app.ts        路由和所有接口（只用 Web 标准的 Request/Response）
src/checks.ts     投稿的自动检查（用 packages/engine 的规则）
src/schema.ts     数据库表
src/auth-providers.ts  GitHub / Google / X 协议与 Google ID token 验证
src/auth-service.ts    稳定身份、一次性登录事务与会话
src/firebase-auth.ts   Firebase 邮箱密码、固定端点令牌与账号状态校验
src/ai-review.ts       管理员待审资料导出与建议存储，不执行审核决定
src/community-metrics.ts  点赞、去重统计与周期榜单
src/community-content.ts  评论、资料、关注、合集、通知与审核
src/official-registry.ts  可信官方作品 ID
src/http.ts       cookie、同源检查等小工具
src/types.ts      数据库和文件存储两个接口
node/             Node 上跑：node:sqlite + 文件夹，网站和接口一起提供
worker/           Cloudflare 上跑：D1 + R2 + 静态资源
test/             原 API 双适配器回归、平台协议与身份、统计边界、社区权限及 HTTP 集成测试
```
