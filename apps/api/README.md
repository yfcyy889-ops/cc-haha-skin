# apps/api：社区后端

网站背后的服务器程序：GitHub 登录、投稿、自动检查、人工审核、发布、收藏、举报、下架、删除账号。

同一份代码有两种跑法：

| 跑在哪 | 数据库 | 文件 | 状态 |
| --- | --- | --- | --- |
| 自己的电脑（`npm run dev`） | SQLite 文件 | 一个文件夹 | 能用，有完整测试和浏览器检查 |
| 租的服务器（VPS） | SQLite 文件 | 一个文件夹 | 代码就是上面那份；**还没在真实服务器上部署过** |
| Cloudflare Workers | D1 | R2 | 适配代码在测试里用模拟的 D1/R2 跑过；**还没在真实的 Cloudflare 账号上部署过** |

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

数据存在仓库里的 `.data/dev/`，删掉这个文件夹就从头开始。开发模式登录只在 `localhost` / `127.0.0.1` 上有效，换成别的网址就不能用。

---

## 二、建一个 GitHub 登录应用（上线前做一次）

正式网站用 GitHub 账号登录。你需要在 GitHub 上登记一下这个网站：

1. 登录 GitHub，打开右上角头像 → **Settings** → 左侧最下面 **Developer settings** → **OAuth Apps** → **New OAuth App**。
2. 填写：
   - **Application name**：随便，比如 `cc-haha-skin`
   - **Homepage URL**：你的网站地址，比如 `https://skins.example.com`
   - **Authorization callback URL**：网站地址后面加 `/api/auth/github/callback`，比如 `https://skins.example.com/api/auth/github/callback`
3. 点 **Register application**。页面上的 **Client ID** 抄下来；再点 **Generate a new client secret**，把生成的 secret 抄下来（只显示一次）。
4. **secret 相当于密码**，不要发给别人，不要提交到 GitHub 仓库。

想先在自己电脑上试 GitHub 登录：另建一个 OAuth App，Homepage 填 `http://127.0.0.1:5175`，callback 填 `http://127.0.0.1:5175/api/auth/github/callback`，然后：

```bash
# macOS / Linux
GITHUB_CLIENT_ID=xxx GITHUB_CLIENT_SECRET=yyy ADMIN_LOGINS=你的GitHub用户名 npm run dev
```

Windows 上用 `server.json`（见下面“三”的第 4 步）更方便。

登录时只读取公开的用户名、昵称和头像，不申请任何额外权限，GitHub 给的令牌用完就丢，不保存。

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

3. 按“二”建好 GitHub 登录应用，网址用你的域名。
4. 把 `apps/api/server.example.json` 复制到仓库根目录，改名为 `server.json`，填上 `publicOrigin`（你的网址）、GitHub 的 ID 和 secret、`adminLogins`（你的 GitHub 用户名）。`server.json` 已在 `.gitignore` 里，不会被提交。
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

> 部署脚本按 wrangler 4.143.0 的源码写成，有模拟测试，**还没在真实的 Cloudflare 账号上跑过**。第一次跑时如果哪一步对不上，把窗口里的文字发给 Claude（窗口里不会出现任何 secret）。

### 用脚本（推荐）

先准备好：

- Cloudflare 账号，免费版就行。R2 要在控制台开通一次，Cloudflare 可能要求先绑定银行卡或 PayPal（免费额度内不收费，以 Cloudflare 页面为准）。
- GitHub 账号，用来建网站的登录应用。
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

**密码类的值不落地。** `SECRET` 和 GitHub 的 Client secret 只通过 wrangler 的标准输入交给 Cloudflare，不写进任何文件、日志，也不显示在屏幕上；输入 secret 时窗口里什么都不显示，粘贴后直接回车。存进 Cloudflare 的值谁都看不到，只能覆盖。上传前，脚本拿一个编造的授权码向 GitHub 的令牌接口问一次：GitHub 回答“授权码不对”就说明 Client ID、secret 和回调网址都对；回答“Client ID 或 secret 不对”或“回调网址不对”就让你改好再试。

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

按 Cloudflare 2026 年 10 月的说明（[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[价格](https://developers.cloudflare.com/workers/platform/pricing/)）：

- 免费版每天 10 万次请求。
- 每个请求最多 10 ms CPU 时间。偶尔超一点有余量，经常超会被中止，访客看到错误 1102。看页面、下载主题包用的 CPU 很少；最费的是投稿时的自动检查。在本机 Node 上测官方主题包（40–170 KB）：中位 2–5 ms，个别到 13 ms（Cloudflare 上的数字可能不同）。所以大的投稿可能会超。如果投稿常报 1102，换 Workers 付费版（每个账户每月最低 5 美元，每个请求默认 30 秒 CPU）就不会了。

`*.workers.dev` 的网址在中国大陆有时打不开（常见说法，没有找到权威来源）。访客多在大陆的话，绑自己的域名更稳。

### 手动（不用脚本）

脚本做的就是下面这些；想自己一步步来，或者脚本哪一步卡住了，可以照着做。

1. 注册 Cloudflare 账号，开通 R2。
2. 在仓库文件夹里：

   ```bash
   npx wrangler login                              # 浏览器里授权
   npx wrangler d1 create cc-haha-skin             # 记下输出里的 database_id
   npx wrangler r2 bucket create cc-haha-skin-packs
   ```

3. 把 `apps/api/wrangler.example.toml` 复制到仓库根目录，改名为 `wrangler.toml`，填上 `database_id`、`ADMIN_LOGINS`、`PUBLIC_ORIGIN`（先用 `https://cc-haha-skin.<你的子域>.workers.dev`，部署后会显示）。
4. 构建并发布：`npm run build && npx wrangler deploy`。
5. 设置三个密码类的值（每条命令会提示你粘贴）：

   ```bash
   npx wrangler secret put SECRET          # 随便一长串字母数字，比如 64 位
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   ```

6. 按“二”把 GitHub 登录应用的地址改成 workers.dev 地址（或你自己的域名）。

数据库表在第一次请求时自动建立。页面的安全响应头由 `dist/site/_headers` 提供。

---

## 配置项

| 名字 | `server.json` 里 | 环境变量 | 说明 |
| --- | --- | --- | --- |
| 端口 | `port` | `PORT` | 默认 5175 |
| 监听地址 | `host` | `HOST` | 默认 `127.0.0.1`（只在本机可访问，外面用 Caddy 转发） |
| 数据文件夹 | `dataDir` | `DATA_DIR` | 默认 `.data/site`（`--dev` 时 `.data/dev`） |
| 网站地址 | `publicOrigin` | `PUBLIC_ORIGIN` | 正式网址，GitHub 登录回调和安全检查要用 |
| 在反向代理后面 | `trustProxy` | `TRUST_PROXY` | 前面有 Caddy/Nginx 时设为 `true` |
| GitHub 登录 | `githubClientId` / `githubClientSecret` | `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 不填就没有 GitHub 登录 |
| 审核员 | `adminLogins` | `ADMIN_LOGINS` | GitHub 用户名，多个用逗号 |
| 密钥 | `secret` | `SECRET` | 不填时自动生成并存在数据文件夹里 |

---

## 安全上做了什么

- **只接受本站页面发出的写操作**：所有改数据的请求都核对 `Origin`。
- **登录 cookie**：`HttpOnly`、`SameSite=Lax`，HTTPS 下加 `Secure`；服务器只存它的哈希。
- **GitHub 登录**：带随机 state 防伪造；不申请额外权限；令牌不保存。
- **开发模式登录**：只在 `--dev` 打开时存在，并且只回应发往 `localhost` 的请求；Cloudflare 上永远没有。
- **投稿检查**：zip 安全（链接、路径、加密、压缩炸弹）、只允许主题包该有的文件、清单校验和、许可、全部可读性规则、图片格式和尺寸、图片不带 EXIF/XMP、不是动图、改作许可、不重复、版本号递增。
- **未审核的内容不公开**：主题包和背景图在通过前只有作者和审核员能看到。
- **发布的版本不可改**：修改只能投新版本，重新审核。
- **不记录访问者**：下载次数按“地址 + 主题 + 日期”加盐哈希去重，哈希每天清空，地址本身不存。
- **频率限制**：每人每天最多投稿 10 次、举报 20 次。
- **页面安全头**：只允许本站脚本，禁止被嵌入别的网站。

没有做的：验证码、对图片内容的自动识别。审核靠人。

---

## 接口

| 方法 | 地址 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 后端是否在、能用哪些登录方式 |
| GET | `/api/me` | 当前登录的人 |
| GET | `/api/auth/github`、`/api/auth/github/callback` | GitHub 登录 |
| POST | `/api/auth/dev` | 开发模式登录（仅本机） |
| POST | `/api/auth/logout` | 退出 |
| GET | `/api/themes`、`/api/themes/:id` | 已发布的主题、某个主题的详情和版本 |
| GET | `/api/themes/:id/versions/:version/pack` | 下载主题包 |
| GET | `/api/media/:key` | 背景图 |
| PUT / DELETE | `/api/themes/:id/favorite` | 收藏 / 取消 |
| POST | `/api/themes/:id/reports` | 举报 |
| GET | `/api/users/:login` | 作者页 |
| POST | `/api/submissions` | 投稿（表单：`pack` 文件和说明字段） |
| GET | `/api/me/submissions`、`/api/me/favorites` | 我的投稿、我的收藏 |
| POST | `/api/me/versions/:id/withdraw` | 撤回审核中的版本 |
| DELETE | `/api/me` | 删除账号和全部投稿 |
| GET | `/api/admin/queue`、`/api/admin/reports`、`/api/admin/audit` | 审核员：待审、举报、操作记录 |
| POST | `/api/admin/versions/:id/decision` | 审核员：通过 / 驳回 |
| POST | `/api/admin/reports/:id/resolve` | 审核员：下架 / 驳回举报 |
| POST | `/api/admin/themes/:id/remove`、`/restore` | 审核员：下架 / 恢复 |

## 已知限制

- 服务器不解码图片，背景上的文字可读性靠审核员目测（工坊导出前已经按像素检查过）。
- 主题库一次只取最新的 100 个社区主题；作品多了以后要加服务器端搜索和翻页。
- 没有邮件或站内通知：审核结果要去“我的作品和收藏”里看。
- 还没有云端草稿（草稿只在浏览器里）。
- Node 22 的 `node:sqlite` 还标着“实验性”，启动时会少量提示；功能上已经稳定。

## 代码结构

```
src/app.ts        路由和所有接口（只用 Web 标准的 Request/Response）
src/checks.ts     投稿的自动检查（用 packages/engine 的规则）
src/schema.ts     数据库表
src/http.ts       cookie、同源检查等小工具
src/types.ts      数据库和文件存储两个接口
node/             Node 上跑：node:sqlite + 文件夹，网站和接口一起提供
worker/           Cloudflare 上跑：D1 + R2 + 静态资源
test/             17 个测试：主流程、各种拒绝、版本、举报下架、权限、删除账号这 7 组在两种存储上各跑一遍，另有 GitHub 登录和 Workers 入口
```
