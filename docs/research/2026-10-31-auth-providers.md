# 四种登录方式的实施调研

核查时间：2026-10-31（Asia/Shanghai）。范围：邮箱密码、Google、GitHub、X；现有 Cloudflare Workers + D1 + R2 与 Node + SQLite 双运行时。本文只记录公开官方资料与本地只读核查，不代表任何服务已经注册、付费、配置或完成真实登录测试。

## 2026-11-02 配置进展

下文保留 10 月 31 日调研时的判断与待办，不作为当前完成状态。账号社区实现已随 PR #15 合并；用户已确认 Firebase 仅托管邮箱密码，并自行创建免费 Spark 项目、启用 Email/Password。生产环境已配置 Google 与邮箱，GitHub 与 X 尚未启用；`/api/health` 的启用标志和隔离浏览器的 OAuth 起始跳转不等于真人授权、回站或邮件投递成功，这些仍待本人验收。

X 继续采用本站原生 OAuth 2.0。用户已完成开发者申请，正在设置 Web App / Confidential client；回调为 `https://cc-haha-skin.cc-haha-skin.workers.dev/api/auth/x/callback`。仅请求登录所需读取权限，不申请发帖、私信、邮箱或离线授权；Client ID/Secret 尚未接入。Firebase 控制台的 Twitter 提供方仍需 X 应用凭据，不能绕过申请；本项目未重复启用这一接法。任何充值与自动充值均未获授权，平台实际费用与可用额度仍需在本人控制台确认。

登录界面另外提供清楚的注册入口和提供商标识；未配置的提供商保持隐藏。技术回归使用临时数据库、替身上游和隔离浏览器，不使用真实密码、密钥或投稿数据。

## 结论与当前阻碍

建议保留本站 `users`、主题归属、审核权限和随机 Session，新增独立身份映射；三个社交提供商使用服务端 OAuth。邮箱密码有两条可实施路线：

1. **当前没有自有域名时，优先评估 Firebase Auth 只承接邮箱密码、验证邮件和找回邮件。** 不迁移主题数据库，不把三个原生 OAuth 强制迁入 Firebase。官方提供 Auth REST API 与默认托管邮件操作页；可保持没有 npm runtime 依赖。这里的“可实施”是基于文档的设计判断，仍需用户本人创建项目、配置并做真实发信验收。[Auth REST API](https://firebase.google.com/docs/reference/rest/auth)、[默认邮件操作页](https://firebase.google.com/docs/auth/custom-email-handler)
2. **完全自管密码时，先解决发信出口和密码哈希运行预算。** 不应把 Resend 的测试发件域、Supabase 默认 SMTP 或降低密码哈希成本当成已经解决的生产方案。取得自有发信域名后，Resend 是直接的 HTTP API 候选；Workers Free 是否能运行选定强度的 KDF，必须用真实运行指标验证。

目前不能声明“四种已全部可上线”：平台凭据与 Google/X 控制台状态未检查；X 新计费下登录所需用户读取的具体收费/豁免未知；邮箱真实收件未验收；Workers 的本地密码 KDF 未做生产基准。上述事项均不允许用成功页面或模拟用户代替。

## 本地已确认的基础

- `apps/api/src/schema.ts`：用户有稳定整数主键及唯一 `github_id`；Session 仅保存随机令牌哈希。
- `apps/api/src/app.ts`：GitHub 授权换取 access token，再请求 `/user`；按 GitHub 数字 ID 识别人；不保存 GitHub access token；已有 `state` 与安全站内返回路径处理。
- `apps/api/src/types.ts`：共享处理器依赖小型 `Db`、`Blobs` 接口及可替换 `fetch`；适合将身份验证结果归一化后继续签发原 Session。
- `wrangler.toml`：使用 `workers.dev`，兼容日期为 `2026-10-01`。该日期只说明当前配置，不证明付费计划、平台凭据或远端生效状态。
- `package.json`：现有运行方式无 npm runtime 依赖。托管 Auth 可以通过标准 HTTPS REST 接入，但必须把超时、错误归一化、令牌校验、撤销处理纳入实现成本。

## Google：OIDC、PKCE 与生产状态

使用服务端 Authorization Code + PKCE S256；推荐 scope 为 `openid email profile`，不申请 Drive、Gmail 或离线访问。Google 的实时 Discovery 文档明确列出 S256，以及以下端点：[Google OIDC Discovery](https://accounts.google.com/.well-known/openid-configuration)

| 用途 | 端点 |
|---|---|
| 授权 | `https://accounts.google.com/o/oauth2/v2/auth` |
| code 换 token | `https://oauth2.googleapis.com/token` |
| JWKS | `https://www.googleapis.com/oauth2/v3/certs` |
| 可选 userinfo | `https://openidconnect.googleapis.com/v1/userinfo` |

身份键必须用 `sub`，不能用 email。验证 ID token 时检查签名、固定允许的算法、可信 JWKS 的 `kid`、`iss`、`aud`、`exp`，并核对本次请求的 `nonce`；对 `iat` 做合理时间检查。JWKS 应按缓存头缓存，未知 `kid` 只做受限刷新，不能信任 JWT 中任意远端密钥地址。生产使用本地验签，Google `tokeninfo` 是调试工具。本站不应接收“只解码、未验签”的 JWT。[Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect)

`email_verified` 是提供商属性，不能直接推出所有来源的同名邮箱都应合并。尤其 Google 对非 Gmail、非受管 Workspace 的第三方邮箱不一定持续拥有权威性。[Google 后端验证说明](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

**不要把 Google 的三个层次混淆：**

- 官方帮助中心说仅使用非敏感 scope 时，不强制完成应用验证；希望授权页显示自定义应用名称和 logo 时才需要品牌验证。[OAuth App Verification Help Center](https://support.google.com/cloud/answer/13463073?hl=en)
- 官方状态表说明 Published + External + Unverified 可以让任意 Google 用户访问；未品牌验证时不显示自定义名称/logo。只有基础身份 scope 的 Testing 状态还存在测试名单例外，不能沿用“所有测试态都只能 100 人”的笼统说法。[OAuth app state overview](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)
- 生产政策仍要求公开主页、功能说明、隐私与条款链接，以及授权使用的安全回调域名；品牌验证要求核实域名。Search Console 支持 URL-prefix 的 HTML 文件或 meta 标签验证，但这不自动证明 Google OAuth 会接受当前 `workers.dev` 品牌域名登记。不要直接宣称必须购域名，也不要宣称已获准。[OAuth Policies](https://developers.google.com/identity/protocols/oauth2/policies)、[验证要求](https://support.google.com/cloud/answer/13464321?hl=en)、[Search Console 验证](https://support.google.com/webmasters/answer/9008080?hl=en)

## GitHub：延续现有实现并补 PKCE

官方当前支持并强烈推荐 PKCE，且只支持 `S256`，不支持 `plain`。这与“GitHub OAuth 不支持 PKCE”的旧资料不同。每次 code 换取 access token 后都应重新请求用户身份，不能依赖上次缓存的用户名。[Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)

| 用途 | 端点 / 建议 |
|---|---|
| 授权 | `https://github.com/login/oauth/authorize` |
| code 换 token | `https://github.com/login/oauth/access_token` |
| 用户身份 | `https://api.github.com/user`，使用数字 `id` 作为 subject |
| 权限 | 保持只读公开资料；不为登录索取仓库、组织管理或邮件权限 |

增加 PKCE 不要求重建现有用户，迁移时将既有 `github_id` 回填到身份表并指向原 `users.id`。权限继续由本地角色与已经确认的 GitHub 身份决定；不能让新邮箱或同名的其他 provider 用户命中 `ADMIN_LOGINS` 而取得审核权限。

## X：OAuth2 PKCE、scope 与计费未知项

使用 Web App 类型的 confidential client、Authorization Code + PKCE S256。X 官方示例仍展示 `plain`，实现应采用 S256。服务端 client secret 不能出现在浏览器、URL 或仓库内。[X OAuth2](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)、[X 授权流程](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token)

| 用途 | 端点 / 参数 |
|---|---|
| 授权 | `https://x.com/i/oauth2/authorize` |
| code 换 token | `https://api.x.com/2/oauth2/token`；表单编码，含 `code_verifier`；confidential client 用 HTTP Basic 验证 |
| 当前用户 | `https://api.x.com/2/users/me?user.fields=profile_image_url` |
| 登录 scope | 官方身份端点映射为 `tweet.read users.read` |
| 身份键 | `data.id` 的字符串，不使用可改名的 `username`，不转成 JS Number |

仅登录不申请 `offline.access`、写推文、私信或关注权限，不保存长期 X token。拿到可信用户信息后建立本站 Session。[身份端点](https://docs.x.com/x-api/users/get-my-user)、[scope 映射](https://docs.x.com/fundamentals/authentication/guides/v2-authentication-mapping)

**当前文档已包含 `users.email`，用户字段也包含 `confirmed_email`，因此不能再写“X OAuth2 永远拿不到邮箱”。** 本项目登录不需要这项权限，建议不索取；是否对该应用可授权、返回条件及与计费的关系尚未真实验收。[X scopes](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)、[用户字段](https://docs.x.com/x-api/users/get-my-user)

**计费：** 目前官方公开页为 pay-per-use，声明不采用订阅；用户读取公开价目为 `$0.010 / resource`。但本次读取的公开页没有明确说明 `/2/users/me` 的登录用途是否免费豁免，也没有查看用户的开发者控制台，因此不能以普通用户读取单价推算确定的“每次登录成本”，不能承诺免费，更不应沿用 Basic 月费的旧价格。需用户本人在控制台确认端点权限、单价、额度及支出上限；未经同意不绑卡、不充值、不开自动充值。[X Pricing](https://docs.x.com/x-api/getting-started/pricing)

## 密码哈希：Workers 的真实约束

- Workers 官方免费计划 CPU 预算为每请求 10 ms；等待网络不计 CPU。不能把 Node 或本地 workerd 的成功当成远端免费 Worker 已通过。[Workers Limits](https://developers.cloudflare.com/workers/platform/limits/)
- 当前 workerd 一手源码仍有 `DEFAULT_MAX_PBKDF2_ITERATIONS = 100'000`，并注明远低于推荐值；实际生产上限还受宿主限制实现影响。不要直接写 600,000 后仅跑 Node 测试就宣布可上线。[workerd limit-enforcer.h](https://github.com/cloudflare/workerd/blob/main/src/workerd/io/limit-enforcer.h)
- OWASP 当前建议 PBKDF2-HMAC-SHA256 为 600,000 次、SHA512 为 220,000 次；首选 Argon2id，不能使用纯 SHA256 存储密码。仅添加 pepper 不能宣称把低迭代参数变为等价的现代 KDF 配置。[OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- Cloudflare 当前 `node:crypto` 文档说除列出的例外外均支持，Argon2 是明确例外，scrypt 不是。兼容日期不早于 `2026-08-04` 时 Node 兼容默认开启。因此“Workers 不支持 scrypt”也不是可靠结论；scrypt 的 CPU、内存及 workerd 成本限制需要分别验证。[Cloudflare node:crypto](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/)

如果决定自管密码，实施前先选定有版本的哈希封装、随机 salt、可升级参数和密码长度上限，再验证 Native scrypt 在 Node 和目标 Worker 的行为与资源开销。若强度要求与免费资源不能同时满足，应选择已确认的运行预算或托管密码认证，不能悄悄降到薄弱参数。此次没有部署基准 Worker，也没有测量生产 CPU，不能断言免费 Worker 一定能够或一定不能承载选定配置。

## 无自有域名时的邮件出口

| 服务 | 已确认限制 | 对本项目的意义 |
|---|---|---|
| Resend | 免费配额当前 3,000/月、100/日；`resend.dev` 测试发件域只能向 Resend 账号自身邮箱发送。给其他人发信需验证自己的 DNS 域名 | 免费配额不等于可直接给公众发信；`workers.dev` 子域的 HTTPS 控制权不等于拥有其邮件 DNS |
| Supabase 默认 SMTP | 仅项目团队成员邮箱；当前 2 封/小时；官方明确不供生产使用 | 不解决公众邮箱注册、验证、重置 |
| Brevo | 免费当前 300 封/日；官方说明未认证域/公共邮箱发件域可能暂时改写为 `brevosend.com`；同时要求尽早认证自己控制的域名 | 可作为需要本人账户审核和真实投递验证的候选；“暂时改写”不是稳定长期、无需域名生产发信承诺 |
| Firebase Auth | Spark 当前验证邮件 1,000/日、密码重置 150/日；默认托管邮件操作页；邮箱链接登录配额只有 5/日，不能与邮箱密码混淆 | 可不自建 SMTP，但专用于认证操作；配额、反滥用和服务可达性仍需验收 |

资料：[Resend 测试域限制](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)、[Resend Pricing](https://resend.com/pricing)、[Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp)、[Brevo 免费计划](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan)、[Brevo 域名故障说明](https://help.brevo.com/hc/en-us/articles/16045394674066-Troubleshooting-Domain-authentication)、[Brevo 新域名流程](https://help.brevo.com/hc/en-us/articles/35852083084178-Domain-setup-for-better-email-deliverability)、[Firebase 配额](https://firebase.google.com/docs/auth/limits)、[Firebase 默认邮件页](https://firebase.google.com/docs/auth/custom-email-handler)

不能以关闭邮箱验证、在日志显示验证链接或让任意用户占有一个未验证邮箱来绕过发信问题。注册、重发与找回还需限流、统一响应与一次性短期凭据；真实发信错误应留在服务端诊断中，不能误报成功。

## 自管账号与托管 Auth 对比

下表“成本”指相对改造和运维复杂度，不是未经确认的报价。

| 路线 | 集成成本与数据 | 当前约束下的判断 |
|---|---|---|
| 全部继续自管 | 最容易保留双运行时和既有用户归属；本站负责密码哈希、验证/重置、限流、Session 撤销、身份绑定；邮件商处理收件地址与内容 | 需要先验证 KDF 与邮件出口；安全运维负担最高 |
| Supabase 全托管认证 | 接入现成四类 provider，但增加 Auth 项目与外部用户库；需将 hosted subject 映射到原用户；不必迁移主题/R2 | 默认邮件不能生产；官方会自动链接相同邮箱，违反本次“不自动同邮箱合并”的要求，不能未经额外设计直接启用 |
| Clerk 全托管认证 | 组件和管理面板省工；替换前端认证与服务端验签，处理现有身份迁移；身份与登录活动流经 Clerk | 官方生产前置要求自己拥有域名且可配 DNS，当前只有 workers.dev 不符合其标准生产流程；Development 不能充当生产方案 |
| Firebase 全托管认证 | 内置四类登录、验证与重置；可用默认域名；REST 或 SDK；需外部身份迁移与撤销同步 | 默认可能同邮箱自动链接；需显式改为允许同邮箱独立账号。Twitter 接口使用 token + secret 的原有接法，不应当作原生 X OAuth2 的直接替换 |
| 自有账号 + Firebase 仅管密码（推荐评估） | 保留原 Session、GitHub、主题归属；Google/X 原生 OAuth；仅密码身份与邮件交 Firebase；标准 REST 无 npm 运行依赖 | 无需为邮件购买域名，也避开密码 KDF 的 Worker CPU 预算；仍增加外部认证依赖，必须处理验证状态与 Session 撤销 |

资料：[Supabase 自动绑定规则](https://supabase.com/docs/guides/auth/auth-identity-linking)、[Clerk Production 前置要求](https://clerk.com/docs/guides/development/deployment/production)、[Clerk Development 限制](https://clerk.com/docs/guides/development/managing-environments)、[Firebase 用户自动链接](https://firebase.google.com/docs/auth/users)、[Firebase 允许同邮箱独立账号](https://support.google.com/firebase/answer/9134820?hl=en-GB)、[Firebase Twitter 接入](https://firebase.google.com/docs/auth/web/twitter-login)

**隐私差别需要明说：** 保留本地账号不代表不处理个人信息；Cloudflare 托管的数据、OAuth 返回的 ID/资料与发信收件地址仍需披露。完整托管 Auth 将邮箱、密码认证资料和登录活动交给额外处理方。Firebase 官方目前明确 Auth 在美国数据中心处理，列出的处理数据包括邮箱、密码、IP 和 User-Agent；相关信息应进入隐私说明与账号删除流程，不应为此开启不需要的 Analytics。[Firebase Privacy](https://firebase.google.com/support/privacy)

## 推荐实现边界

1. 新增 `auth_identities`，唯一键 `(provider, subject)`，指向 `users.id`；原 GitHub 用户原地回填。邮箱与各 provider 的 subject 都不充当本站用户主键。
2. OAuth 事务采用服务端短期、一次性记录，保存 state、provider、PKCE verifier、nonce、允许的返回路径、意图（登录/绑定）及发起用户。cookie 只承载难猜事务引用，HttpOnly/Secure/SameSite=Lax；回调核对并原子消费事务，防止 provider 混淆、重放与并发错绑。
3. 只有服务端收到可信认证结果后才能签发本站 Session；未配置的方式不显示可用登录入口，不能回退开发登录或虚构成功。
4. 默认各登录身份互相独立。同邮箱只显示“可在账号设置中绑定”的引导，不触发合并。绑定要求已有登录状态、近期重新认证、明确确认及对新 provider 的控制；provider 身份已属于另一个用户时拒绝静默转移。禁止移除最后一种可用登录方式。
5. 使用 Firebase 密码路线时只启用 Email/Password。可通过 REST 注册/登录/发送验证/重置，`email_verified` 为真后才授予正式账号能力；服务端核对项目 `aud`、`iss`、签名、时效与身份。不能只信前端传来的 uid、email 或 verified 标志。[REST](https://firebase.google.com/docs/reference/rest/auth)、[ID token 校验](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
6. **不要将一次 Firebase 登录直接换成无法撤销的长寿命本地 Session。** 密码重置、账号禁用/删除与 Firebase 撤销应同步影响本站 Session。第一版可将密码来源 Session 上限限定为已验证 Firebase ID token 的剩余寿命，并在重新签发时重新验证上游状态；若提供长时间“记住我”，需额外完成安全的 refresh/revocation 设计。默认 Firebase 托管重置页不会自动通知本站撤销全部 Session；若采用自有重置处理页，完成密码变更后应撤销本站相关 Session。仅验 JWT 签名不等于已检查撤销。[Firebase Verify ID Tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
   本地实现按秒比较 `auth_time`、`validSince` 及取整后的 `passwordUpdatedAt`，同秒内登录与改密存在时间精度窗口，不能保证该窗口内旧令牌立即失效；此边界已用本地模拟确认，真实 Firebase 响应尚未验收。
7. `ADMIN_LOGINS` 现有语义依赖 GitHub；跨 provider 后应以明确的本地角色/稳定受信身份授予权限，不能从邮箱前缀、显示名称或 Google/X username 推导管理员。
8. 注销撤销当前本站 Session；删除账号要处理所有身份、本站 Session、拥有资源及托管密码账号。验证邮件、密码和 access/refresh token 不进入日志、追踪 URL 或公开构建产物。

以上是建议边界，并未在本轮添加表、路由或修改认证代码。

## 需要用户一次性决定的最少问题

1. **是否接受 Firebase 仅托管邮箱密码与认证邮件？** 推荐接受，保留站点数据和三个社交 OAuth；需本人创建 Spark 项目，接受该认证服务的数据处理位置。如果要求密码完全自管，则先确定可用发信服务/域名及实际运行预算，不能承诺现状下免费、安全、完整兼得。
2. **X 控制台若要求付费额度，是否接受本人设置的小额预算？** 推荐先核对登录端点是否豁免再决定；未确认前不充值、不绑卡、不自动开销。若拒绝所有付费且该账号没有可用免费额度，应如实标记 X 尚不能上线。

提供 Client ID/Secret、Firebase 项目设置等是后续配置步骤，不应重复追问多个架构问题。凭据通过本机配置或 Cloudflare Secret 设置，不写文档、仓库或聊天正文；此次没有创建或索取任何凭据。

## 验收与唯一下一步

配置前可完成的验收：D1/SQLite 迁移幂等、原 GitHub 用户资源归属不变、subject 不被名称取代、OAuth 错误与 state/nonce/PKCE 异常、并发回调消费、同邮箱不合并、管理员不能冒领、限流与重置 Session 行为。

配置后必须真实验收：四种登录分别成功与取消授权；新用户、重复用户、已绑定用户；普通用户真实收到验证/重置邮件；过期/重复邮件链接；密码重置后旧会话失效；X 无额度/无权限时明确失败；Google 外部普通账号可进入。若采用自管 KDF，还需目标 Worker 的 CPU/内存证据。模拟测试只能覆盖协议分支，不能替代平台可用性与实际投递。

唯一下一步：确认上面两个选择后，按获准路线编写本地实现与双运行时测试；第三方注册、付费、控制台授权及凭据配置由用户本人完成。

## 调研工具与证据限制

已读取 agent-reach 与 web-access Skill；只获取公开文档，没有执行授权、发信、购买或账户设置操作。Exa 后端在本环境 DNS 解析失败，Jina GET 未获取到正文；按 web-access 的公开搜索/网页读取路线使用可用搜索服务定位并打开一手来源。CDP 预检显示日常浏览器未开启远程调试，本任务不依赖登录态，未启动或操作用户浏览器。`agent-reach check-update` 因网络连接失败未确认新版。

官方网页按当时内容记录；浮动价格、配额、控制台要求在实施时须再核对。没有访问开发者私有控制台、没有真实 OAuth 凭据、没有发信测试、没有部署 KDF 基准，因此这些项目均保持未验证。
