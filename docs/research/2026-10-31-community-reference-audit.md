# 社区功能对标：Codex Pets 与 DreamSkin

核查日期：2026-10-31。目标是明确 cc-haha-skin 的社区功能范围与可验证的改进目标，不以功能数量判断产品优劣。

## 核查边界

- 只读访问公开页面与 GitHub 文件；没有注册、登录、投稿、点赞、收藏、评论、下载主题包或安装参考项目。没有使用用户的私有浏览器，也没有调用任何站点写接口。
- 证据分为：**页面**（公开页面实际可读）、**声明**（项目自身文档或政策说明）、**源码**（固定提交中的实现）、**未知**（本轮没有足够证据）。页面有按钮不等于已验证完整操作。
- Codex Pets：官网首页没有返回可读正文；公开 GET 直连也连接失败。因此下表的 Pets 功能全部按源码支持列示，不宣称官网部署已验证。读取的是 [portons/codex-pet-share](https://github.com/portons/codex-pet-share/tree/27996cafa42119c86db5472af852a3ef185723f4)，固定提交 `27996cafa42119c86db5472af852a3ef185723f4`。该仓库 README 定位为可自托管应用，并说明各实例需要自己的后端；不能由仓库推断某个实例配置齐全。[README](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/README.md)
- DreamSkin：读取了官网首页、主题库、一件主题详情与法律政策。登录页、Studio、所选作者详情正文无法读取。[公开仓库](https://github.com/Fei-Away/Codex-Dream-Skin/tree/6fc42df48a6a5365011f55cc349e20c038e56d1d) 固定提交为 `6fc42df48a6a5365011f55cc349e20c038e56d1d`，主要公开桌面客户端，没有包含本站社区前后端；缺少源码不能推断线上没有该功能。
- 本项目比较基线：本轮读取的 HEAD `140b07c08c35a800ff0885fd14aedbe27e1549f6` 及当时的 `apps/api/src/app.ts`、`schema.ts`、`apps/web/assets/gallery.js`、`detail.js`、`apps/web/themes/index.html`。这是开工差距记录，不是本轮新功能完成报告，也没有验证线上配置。

## 逐项功能矩阵

| 能力 | Codex Pets：公开源码支持，部署未知 | DreamSkin：部署可见 / 官方声明 / 未知 |
| --- | --- | --- |
| 邮箱密码 | 源码：注册、密码登录、邮箱验证、重发验证和密码重置。[认证](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/auth.ts) | 声明：用邮箱和显示名注册；本轮无法确认密码表单、验证与重置流程。[隐私政策](https://dreamskin.cc/legal) |
| Google / GitHub / X | 源码：Google、X；仅配置了对应凭据的提供商才返回给前端。`AuthProvider` 没有 GitHub。[提供商枚举与配置](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/auth.ts#L267) | 声明：Google、GitHub OAuth。X 未确认；未尝试登录。[隐私政策](https://dreamskin.cc/legal) |
| 用户作品上传 | 源码：登录后传 manifest、spritesheet 与预览图；客户端预览，服务端校验尺寸和版本；作者可管理作品。[上传页](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/src/uploads/UploadPages.tsx)、[上传处理](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/pets.ts#L132) | 页面：主题库有投稿入口；声明：Studio 可换图、配色、写 Safe CSS、导出并登录投稿。[主题库](https://dreamskin.cc/gallery)、[官方 README 的社区说明](https://github.com/Fei-Away/Codex-Dream-Skin/blob/6fc42df48a6a5365011f55cc349e20c038e56d1d/README.zh-CN.md) |
| 审核与治理 | 源码：上传校验后直接插入作品；没有发现待审/通过状态流。另有管理员删除、NSFW 标记、用户 shadowban 和审计。自动格式校验不等于人工审核。[作品模型](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/migrations/0001_initial.sql)、[管理路由](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/collections.ts#L129) | 页面：主题库与详情有审核通过标记；声明：人工审核后公开，可驳回和下架，要求素材权利与 AI 生成声明。[详情](https://dreamskin.cc/themes/ver_99b6147b5fa41f3aa2a4)、[内容政策](https://dreamskin.cc/legal) |
| 画廊与分页 | 源码：卡片、分页、作品详情、上传者作品列表。[画廊](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/src/gallery/home/Gallery.tsx)、[列表 API](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/pets.ts#L67) | 页面：社区主题与官方示例分开；分页及跳页可见；作品卡进入独立详情。[主题库](https://dreamskin.cc/gallery) |
| 搜索、筛选、排序 | 源码：名称/描述/作者/标签等关键词，标签、种类、V1/V2、内容模式筛选；最新、点赞、浏览、讨论、随机排序。[检索实现](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/pets.ts#L356)、[前端选项](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/src/domain/config.ts#L182) | 页面：主题名/作者搜索，全部/浅色/深色，最新发布/下载热度/收藏最多/创作者入口。未操作控件验证查询结果。[主题库](https://dreamskin.cc/gallery) |
| 点赞与收藏 | 源码：`pet_likes` 是唯一点赞关系；`Favorites` API 直接读取该表，收藏页实际是已点赞作品，并非独立收藏关系。[点赞与 Favorites 查询](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/pets.ts#L264)、[Favorites 页](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/src/gallery/creators/FavoritesPage.tsx) | 页面：详情明确显示收藏数，未登录收藏链接指向登录；未找到可确认的独立点赞按钮。不能把收藏数改叫点赞数。[主题详情](https://dreamskin.cc/themes/ver_99b6147b5fa41f3aa2a4) |
| 评论与通知 | 源码：分页评论，最多 280 字；五种表情反应；本人、作品作者或管理员可删评论；作者收到自己作品的新评论通知及未读状态。没有发现线程回复字段。[评论](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/comments.ts)、[通知](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/commentNotifications.ts) | 未知：本轮可读主题详情未显示评论区；社区服务源码未公开，不能由此认定全站没有评论。 |
| 作者关注 | 在已审读的迁移、路由与作者页中未发现关注关系或关注按钮；作者榜单不等于关注。[迁移目录](https://github.com/portons/codex-pet-share/tree/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/migrations)、[作者页](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/src/gallery/creators/CreatorPage.tsx) | 未知：有作者链接和创作者入口，但作者页正文不可读，不能确认关注功能。 |
| 合集 | 源码：管理员合集、用户自建合集、改名/删除、管理成员；独立合集详情与分享。用户合集详情可公开 GET，并非私密收藏夹。[合集 API](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/collections.ts#L23)、[用户合集](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/src/collections/useUserCollections.ts) | 未知：已读公开页面未见用户合集入口。 |
| 分享 | 源码：作品、作者、合集分享链接与图片；可复制链接、跳转 X / Bluesky / Facebook / LinkedIn 分享；另有分享预览路由。[分享界面](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/src/share/ShareModals.tsx)、[分享服务](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/share.ts) | 页面：每件主题有独立 URL；专用分享弹窗、分享图和社交发布能力未确认。[主题详情](https://dreamskin.cc/themes/ver_99b6147b5fa41f3aa2a4) |
| 下载、统计、安装 | 源码：浏览/下载按用户或匿名访客每日去重；详情有 Codex 安装入口、终端安装命令、ZIP 下载。该计数不证明安装成功。[统计](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/pets.ts#L327)、[安装界面](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/src/pets/detail/DetailInstallPanel.tsx) | 页面：详情显示版本、许可、包体积、下载次数及下载入口；声明：兼容包可通过 `dreamskin://` 唤起客户端，经确认与校验后应用。没有执行下载、唤起或安装。[详情](https://dreamskin.cc/themes/ver_99b6147b5fa41f3aa2a4)、[一键换肤说明](https://github.com/Fei-Away/Codex-Dream-Skin/blob/6fc42df48a6a5365011f55cc349e20c038e56d1d/README.zh-CN.md) |
| 用户资料与作者榜单 | 源码：显示名修改、自定义头像、公开 handle、作者作品页；按累计点赞/浏览/上传数排作者榜；可注销账号并选择是否删除作品。没有发现简介或外链字段。[认证 API](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/auth.ts#L69)、[作者榜](https://github.com/portons/codex-pet-share/blob/27996cafa42119c86db5472af852a3ef185723f4/adapters/cloudflare-worker/src/api/collections.ts#L76) | 页面：作品作者名称链接可见、主题库有创作者入口；声明：账号页可查看修改资料和注销。具体可编辑字段及作者页详情未确认。[主题库](https://dreamskin.cc/gallery)、[隐私政策](https://dreamskin.cc/legal) |

## 对 cc-haha-skin 的实施含义

基线已经有 GitHub 登录代码、主题投稿、自动检查、人工通过/驳回、不可变版本、收藏/我的收藏、下载统计、举报与下架、作者作品页；不能把这些写成从零补齐。画廊已有双语关键词检索、风格/色系/明暗/背景筛选，但排序当时只有最新与名称。认证配置是否已上线没有在本轮验证。

下列是结合用户明确要求提出的目标，不是对参考产品未证实能力的复述，也不代表本轮已经实现：

| 目标 | 可检查的完成条件 |
| --- | --- |
| 四路登录 | 邮箱密码、Google、GitHub、X 使用同一用户体系；界面清楚说明可用方式；邮箱验证、密码重置和跨提供商身份绑定有明确结果。第三方参数未配置时显示真实状态。 |
| 点赞与收藏分开 | 点赞用于公开表达喜欢并影响点赞排序；收藏用于个人回访；各自可取消，独立存储、独立计数，重复操作不重复计数；已有收藏不自动变成点赞。 |
| 作品发现 | 保留现有丰富筛选，补点赞/收藏/下载/讨论排序及分页；刷新或分享 URL 后筛选仍在；空结果、失败、加载中和未登录状态清楚。 |
| 评论与作者反馈 | 作品页支持持久化评论、删除权限、举报与作者通知；若提供回复，明确回复对象。客户端退出/刷新后数据仍一致，未审核或下架作品不泄露。 |
| 作者主页与关注 | 头像、显示名、简介、作品和真实统计；关注与取消关注幂等，并能在个人页找到关注作者。创作者榜单与关注列表分别命名。 |
| 合集与分享 | 用户创建、改名、删除合集、管理作品；公开/私密规则明确；支持稳定的作品/作者/合集链接，分享时不夹带会话。主题包许可和署名保持可见。 |
| 上传质量与可追溯 | 沿用现有审核和版本机制；展示校验结果、审核进度和驳回原因；主题预览与实际版本绑定，版权/AI 素材声明完整，不把格式通过写成人工通过。 |
| 下载与应用可信度 | 下载计数说明统计口径并去重；下载、浏览、应用请求和实际应用成功分别记录，不用下载量冒充安装成功；展示兼容性、体积、校验和与恢复入口。 |

建议以“登录 → 投稿 → 审核 → 公开展示 → 点赞/收藏 → 评论/关注/合集 → 预览与下载”的真实持久化链路验收。没有真实作品时保留明确空态，不用虚构作者、点赞、收藏或下载量填充社区。

## 本轮限制与后续核查

- Pets 官网的当前部署功能、已启用登录提供商和账号操作均未知。
- DreamSkin 的登录、Studio、作者页完整操作与社区后端实现未知；没有把无法读取的页面判为不存在。
- 公共页面和固定源码是两类证据。上述矩阵不表示功能经过端到端实测；本项目后续开发结果应记录在当前任务交接文件，而不是回写成参考站点的既有事实。
- web-access 前置检查显示没有可用的浏览器调试连接；按本任务只读公开来源范围，继续使用静态页面工具和 GitHub 连接器，没有启动私有浏览器。Agent Reach 更新检查未执行成功（本机 conda 入口不能运行），没有尝试更改环境。

唯一下一步：实现并验证本项目获准的社区链路，在任务记录中分别标注本地测试、部署可见和第三方登录实测结果。
