import { HttpError } from './http.ts'
import type { Db, SqlValue, Statement, User } from './types.ts'

/** Additive schema: content ownership always refers to the stable users.id. */
export const CONTENT_SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS content_profiles (
    user_id INTEGER PRIMARY KEY, nickname TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS content_follows (
    follower_id INTEGER NOT NULL, followed_id INTEGER NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY(follower_id, followed_id), CHECK(follower_id <> followed_id)
  )`,
  `CREATE INDEX IF NOT EXISTS content_follows_target ON content_follows(followed_id, created_at, follower_id)`,
  `CREATE TABLE IF NOT EXISTS content_comments (
    id TEXT PRIMARY KEY, work_id TEXT NOT NULL, user_id INTEGER NOT NULL, body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible', 'hidden', 'deleted')),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS content_comments_work ON content_comments(work_id, status, created_at, id)`,
  `CREATE INDEX IF NOT EXISTS content_comments_rate ON content_comments(user_id, created_at)`,
  // Keeping deleted comment records prevents deleting a message to reset this rolling window.
  `CREATE TRIGGER IF NOT EXISTS content_comments_limit BEFORE INSERT ON content_comments
    WHEN (SELECT COUNT(*) FROM content_comments WHERE user_id = NEW.user_id
      AND julianday(created_at) > julianday(NEW.created_at) - 5.0 / 1440) >= 10
    BEGIN SELECT RAISE(ABORT, 'content-comment-rate'); END`,
  `CREATE TABLE IF NOT EXISTS content_comment_reports (
    id TEXT PRIMARY KEY, comment_id TEXT NOT NULL, reporter_id INTEGER NOT NULL,
    reason TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'hidden', 'dismissed')),
    created_at TEXT NOT NULL, resolved_at TEXT, resolver_id INTEGER, resolution TEXT,
    UNIQUE(comment_id, reporter_id)
  )`,
  `CREATE INDEX IF NOT EXISTS content_reports_status ON content_comment_reports(status, created_at, id)`,
  `CREATE TABLE IF NOT EXISTS content_notifications (
    id TEXT PRIMARY KEY, recipient_id INTEGER NOT NULL, comment_id TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL, read_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS content_notifications_recipient ON content_notifications(recipient_id, created_at, id)`,
  `CREATE TABLE IF NOT EXISTS content_collections (
    id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('public', 'private')),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS content_collections_owner ON content_collections(owner_id, created_at, id)`,
  `CREATE TABLE IF NOT EXISTS content_collection_items (
    collection_id TEXT NOT NULL, work_id TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY(collection_id, work_id)
  )`,
  `CREATE INDEX IF NOT EXISTS content_collection_items_work ON content_collection_items(work_id)`,
  `CREATE TRIGGER IF NOT EXISTS content_collection_items_limit BEFORE INSERT ON content_collection_items
    WHEN NOT EXISTS (SELECT 1 FROM content_collection_items WHERE collection_id = NEW.collection_id AND work_id = NEW.work_id)
      AND (SELECT COUNT(*) FROM content_collection_items WHERE collection_id = NEW.collection_id) >= 100
    BEGIN SELECT RAISE(ABORT, 'content-collection-full'); END`,
  `CREATE TABLE IF NOT EXISTS content_audit (
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_id INTEGER, action TEXT NOT NULL,
    target TEXT NOT NULL, detail TEXT NOT NULL DEFAULT ''
  )`,
  // Only the winning open -> resolved transition may change visibility or create an audit record.
  `CREATE TRIGGER IF NOT EXISTS content_report_resolved AFTER UPDATE OF status ON content_comment_reports
    WHEN OLD.status = 'open' AND NEW.status IN ('hidden', 'dismissed') BEGIN
    UPDATE content_comments SET status = 'hidden', updated_at = NEW.resolved_at
      WHERE id = NEW.comment_id AND status = 'visible' AND NEW.status = 'hidden';
    DELETE FROM content_notifications WHERE comment_id = NEW.comment_id AND NEW.status = 'hidden';
    INSERT INTO content_audit(at,actor_id,action,target,detail)
      VALUES (NEW.resolved_at,NEW.resolver_id,
        CASE NEW.status WHEN 'hidden' THEN 'comment-report-hide' ELSE 'comment-report-dismiss' END,
        NEW.id,COALESCE(NEW.resolution,''));
  END`,
  `CREATE TRIGGER IF NOT EXISTS content_collection_deleted AFTER DELETE ON content_collections BEGIN
    DELETE FROM content_collection_items WHERE collection_id = OLD.id;
  END`,
  `CREATE TRIGGER IF NOT EXISTS content_comment_deleted AFTER DELETE ON content_comments BEGIN
    DELETE FROM content_notifications WHERE comment_id = OLD.id;
    DELETE FROM content_comment_reports WHERE comment_id = OLD.id;
  END`,
  // The host already deletes base account/work data. These hooks clean only this module's tables.
  `CREATE TRIGGER IF NOT EXISTS content_user_deleted AFTER DELETE ON users BEGIN
    DELETE FROM content_profiles WHERE user_id = OLD.id;
    DELETE FROM content_follows WHERE follower_id = OLD.id OR followed_id = OLD.id;
    DELETE FROM content_collection_items WHERE collection_id IN (SELECT id FROM content_collections WHERE owner_id = OLD.id);
    DELETE FROM content_collections WHERE owner_id = OLD.id;
    DELETE FROM content_notifications WHERE recipient_id = OLD.id OR comment_id IN (SELECT id FROM content_comments WHERE user_id = OLD.id);
    DELETE FROM content_comment_reports WHERE reporter_id = OLD.id OR comment_id IN (SELECT id FROM content_comments WHERE user_id = OLD.id);
    DELETE FROM content_comments WHERE user_id = OLD.id;
    UPDATE content_comment_reports SET resolver_id = NULL WHERE resolver_id = OLD.id;
    UPDATE content_audit SET actor_id = NULL WHERE actor_id = OLD.id;
  END`,
  `CREATE TRIGGER IF NOT EXISTS content_work_deleted AFTER DELETE ON themes BEGIN
    DELETE FROM content_notifications WHERE comment_id IN (SELECT id FROM content_comments WHERE work_id = OLD.id);
    DELETE FROM content_comment_reports WHERE comment_id IN (SELECT id FROM content_comments WHERE work_id = OLD.id);
    DELETE FROM content_comments WHERE work_id = OLD.id;
    DELETE FROM content_collection_items WHERE work_id = OLD.id;
  END`,
]

/** Run after the base users/themes schema. No identity, version or theme rows are rewritten. */
export async function migrateContent(db: Db): Promise<void> {
  await db.batch(CONTENT_SCHEMA.map(sql => ({ sql, params: [] })))
}

export type ContentActor = { id: number; admin?: boolean }
export type ContentPaging = { limit?: number; offset?: number }
export type ContentPage<T> = { items: T[]; total: number; limit: number; offset: number }
export type AuthorProfile = {
  id: number; login: string; nickname: string; bio: string; avatarUrl: string | null
  followers: number; following: number; followed: boolean
}
export type ContentComment = {
  id: string; workId: string; authorId: number; author: AuthorProfile; body: string; createdAt: string
}
export type ContentCollection = {
  id: string; ownerId: number; title: string; description: string; visibility: 'public' | 'private'
  workIds: string[]; createdAt: string; updatedAt: string
}
type CommentRow = { id: string; work_id: string; user_id: number; body: string; status: string; created_at: string }
type CollectionRow = { id: string; owner_id: number; title: string; description: string; visibility: 'public' | 'private'; created_at: string; updated_at: string }
type ReportRow = { id: string; comment_id: string; reporter_id: number; reason: string; detail: string; status: string; created_at: string; resolved_at: string | null; resolver_id: number | null; resolution: string | null }

type ProfileRow = {
  profile_id: number; profile_login: string; profile_nickname: string; profile_bio: string; profile_avatar: string | null
  profile_followers: number; profile_following: number; profile_followed?: number
}

// Joined profile columns keep 100-row lists within D1 Free's 50-query invocation budget.
// https://developers.cloudflare.com/d1/platform/limits/
const PROFILE_COLUMNS = `u.id AS profile_id,u.login AS profile_login,
  COALESCE(p.nickname,u.name,u.login) AS profile_nickname,COALESCE(p.bio,'') AS profile_bio,u.avatar_url AS profile_avatar,
  (SELECT COUNT(*) FROM content_follows f JOIN users source ON source.id=f.follower_id WHERE f.followed_id=u.id) AS profile_followers,
  (SELECT COUNT(*) FROM content_follows f JOIN users target ON target.id=f.followed_id WHERE f.follower_id=u.id) AS profile_following`
const profileView = (row: ProfileRow): AuthorProfile => ({ id: row.profile_id, login: row.profile_login,
  nickname: row.profile_nickname, bio: row.profile_bio, avatarUrl: row.profile_avatar,
  followers: Number(row.profile_followers), following: Number(row.profile_following), followed: Boolean(row.profile_followed) })

function fail(status: number, code: string, message: string): never { throw new HttpError(status, code, message) }
function paging(options: ContentPaging = {}): { limit: number; offset: number } {
  const { limit = 20, offset = 0 } = options
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0) fail(400, 'bad-page', '分页参数有误。')
  return { limit, offset }
}
function text(value: unknown, max: number, required = true): string {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(400, 'bad-text', '文本为空或超过长度限制。')
  return value.trim()
}
function fields(input: object, allowed: readonly string[]): void {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) fail(400, 'bad-fields', '包含不支持的字段。')
}

/** Actors and official IDs come from the server; never construct them from request JSON. */
export function createCommunityContent({ db, now = () => new Date(), officialIds = [] }: {
  db: Db; now?: () => Date; officialIds?: readonly string[]
}) {
  const officials = [...new Set(officialIds)]
  const USER_COLUMNS = 'id, github_id, login, name, avatar_url, dev, role, created_at'
  // A native/community collision retains the community slot's visibility and ownership.
  function visible(column: string): { sql: string; params: SqlValue[] } {
    const official = officials.length ? `${column} IN (${officials.map(() => '?').join(',')})` : '0'
    return { sql: `(EXISTS (SELECT 1 FROM themes t WHERE t.id = ${column} AND t.status = 'listed')
      OR (${official} AND NOT EXISTS (SELECT 1 FROM themes t WHERE t.id = ${column})))`, params: officials }
  }
  async function requireActor(actor: ContentActor): Promise<User> {
    if (!actor || !Number.isSafeInteger(actor.id) || actor.id <= 0) fail(401, 'login-required', '请先登录。')
    const user = await db.get<User>(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, actor.id)
    if (!user) fail(401, 'login-required', '请先登录。')
    return user
  }
  async function requireAdmin(actor: ContentActor): Promise<void> {
    await requireActor(actor)
    if (!actor.admin) fail(403, 'admin-required', '仅管理员可处理举报。')
  }
  async function requireUser(id: number): Promise<User> {
    if (!Number.isSafeInteger(id) || id <= 0) fail(404, 'not-found', '作者不存在。')
    const user = await db.get<User>(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id)
    if (!user) fail(404, 'not-found', '作者不存在。')
    return user
  }
  async function requirePublic(workId: string): Promise<{ owner_id: number } | null> {
    if (typeof workId !== 'string' || !workId) fail(404, 'not-found', '作品不存在。')
    const theme = await db.get<{ owner_id: number; status: string }>('SELECT owner_id,status FROM themes WHERE id = ?', workId)
    if (theme ? theme.status !== 'listed' : !officials.includes(workId)) fail(404, 'not-found', '作品不存在。')
    return theme
  }
  function audit(actor: ContentActor, action: string, target: string, detail = ''): Statement {
    return { sql: 'INSERT INTO content_audit(at,actor_id,action,target,detail) VALUES (?,?,?,?,?)', params: [now().toISOString(), actor.id, action, target, detail] }
  }
  async function getProfile(userId: number, viewer?: ContentActor): Promise<AuthorProfile> {
    if (!Number.isSafeInteger(userId) || userId <= 0) fail(404, 'not-found', '作者不存在。')
    if (viewer) await requireActor(viewer)
    const row = await db.get<ProfileRow>(`SELECT ${PROFILE_COLUMNS},
      EXISTS(SELECT 1 FROM content_follows WHERE follower_id=? AND followed_id=u.id) AS profile_followed
      FROM users u LEFT JOIN content_profiles p ON p.user_id=u.id WHERE u.id=?`, viewer?.id ?? 0, userId)
    if (!row) fail(404, 'not-found', '作者不存在。')
    return profileView(row)
  }
  async function updateProfile(actor: ContentActor, input: { nickname?: string; bio?: string }): Promise<AuthorProfile> {
    await requireActor(actor)
    fields(input, ['nickname', 'bio'])
    const old = await getProfile(actor.id)
    const nickname = input.nickname === undefined ? old.nickname : text(input.nickname, 300)
    const bio = input.bio === undefined ? old.bio : text(input.bio, 300, false)
    await db.run(`INSERT INTO content_profiles(user_id,nickname,bio,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET nickname = excluded.nickname,bio = excluded.bio,updated_at = excluded.updated_at`, actor.id, nickname, bio, now().toISOString())
    return getProfile(actor.id, actor)
  }
  async function setFollow(userId: number, actor: ContentActor, following: boolean): Promise<AuthorProfile> {
    await requireActor(actor)
    await requireUser(userId)
    if (typeof following !== 'boolean') fail(400, 'bad-follow', '关注状态有误。')
    if (userId === actor.id) fail(400, 'self-follow', '不能关注自己。')
    if (following) await db.run('INSERT INTO content_follows(follower_id,followed_id,created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING', actor.id, userId, now().toISOString())
    else await db.run('DELETE FROM content_follows WHERE follower_id = ? AND followed_id = ?', actor.id, userId)
    return getProfile(userId, actor)
  }
  async function followList(userId: number, direction: 'following' | 'followers', options: ContentPaging = {}): Promise<ContentPage<AuthorProfile>> {
    await requireUser(userId)
    const { limit, offset } = paging(options)
    const from = direction === 'following' ? 'follower_id' : 'followed_id'
    const target = direction === 'following' ? 'followed_id' : 'follower_id'
    const query = `FROM content_follows f JOIN users u ON u.id = f.${target} WHERE f.${from} = ?`
    const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n ${query}`, userId))!.n
    const rows = await db.all<ProfileRow>(`SELECT ${PROFILE_COLUMNS}
      FROM content_follows f JOIN users u ON u.id=f.${target} LEFT JOIN content_profiles p ON p.user_id=u.id
      WHERE f.${from}=? ORDER BY f.created_at DESC,u.id ASC LIMIT ? OFFSET ?`, userId, limit, offset)
    return { items: rows.map(profileView), total, limit, offset }
  }
  async function commentView(row: CommentRow): Promise<ContentComment> {
    return { id: row.id, workId: row.work_id, authorId: row.user_id, author: await getProfile(row.user_id), body: row.body, createdAt: row.created_at }
  }
  async function requireComment(id: string): Promise<CommentRow> {
    const row = await db.get<CommentRow>("SELECT * FROM content_comments WHERE id = ? AND status = 'visible'", id)
    if (!row) fail(404, 'not-found', '评论不存在。')
    await requirePublic(row.work_id)
    return row
  }
  async function listComments(workId: string, options: ContentPaging = {}): Promise<ContentPage<ContentComment>> {
    await requirePublic(workId)
    const { limit, offset } = paging(options)
    const where = "FROM content_comments c JOIN users u ON u.id = c.user_id WHERE c.work_id = ? AND c.status = 'visible'"
    const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n ${where}`, workId))!.n
    const rows = await db.all<CommentRow & ProfileRow>(`SELECT c.*,${PROFILE_COLUMNS}
      FROM content_comments c JOIN users u ON u.id=c.user_id LEFT JOIN content_profiles p ON p.user_id=u.id
      WHERE c.work_id=? AND c.status='visible' ORDER BY c.created_at ASC,c.id ASC LIMIT ? OFFSET ?`, workId, limit, offset)
    return { items: rows.map(row => ({ id: row.id, workId: row.work_id, authorId: row.user_id,
      author: profileView(row), body: row.body, createdAt: row.created_at })), total, limit, offset }
  }
  async function createComment(workId: string, actor: ContentActor, body: string): Promise<ContentComment> {
    await requireActor(actor)
    await requirePublic(workId)
    const value = text(body, 1000), id = crypto.randomUUID(), at = now().toISOString()
    const visibility = visible('candidate.work_id')
    try {
      await db.batch([
        { sql: `INSERT INTO content_comments(id,work_id,user_id,body,created_at,updated_at)
          SELECT ?,candidate.work_id,?,?,?,? FROM (SELECT ? AS work_id) candidate
          WHERE ${visibility.sql} AND EXISTS (SELECT 1 FROM users WHERE id = ?)`, params: [id, actor.id, value, at, at, workId, ...visibility.params, actor.id] },
        { sql: `INSERT INTO content_notifications(id,recipient_id,comment_id,created_at)
          SELECT ?,t.owner_id,c.id,? FROM content_comments c JOIN themes t ON t.id = c.work_id
          JOIN users u ON u.id = t.owner_id WHERE c.id = ? AND t.status = 'listed' AND t.owner_id <> c.user_id`, params: [crypto.randomUUID(), at, id] },
      ])
    } catch (error) {
      if (error instanceof Error && error.message.includes('content-comment-rate')) fail(429, 'comment-rate', '评论过于频繁，请稍后再试。')
      throw error
    }
    const row = await db.get<CommentRow>('SELECT * FROM content_comments WHERE id = ?', id)
    if (!row) fail(404, 'not-found', '作品不存在。')
    return commentView(row)
  }
  async function deleteComment(id: string, actor: ContentActor): Promise<void> {
    await requireActor(actor)
    const row = await requireComment(id)
    if (row.user_id !== actor.id && !actor.admin) fail(403, 'not-owner', '只能删除自己的评论。')
    await db.batch([
      { sql: "UPDATE content_comments SET status = 'deleted',body = '',updated_at = ? WHERE id = ?", params: [now().toISOString(), id] },
      { sql: 'DELETE FROM content_notifications WHERE comment_id = ?', params: [id] },
      audit(actor, 'comment-delete', id),
    ])
  }
  const reportView = (row: ReportRow) => ({ id: row.id, commentId: row.comment_id, reporterId: row.reporter_id, reason: row.reason,
    detail: row.detail, status: row.status, createdAt: row.created_at, resolvedAt: row.resolved_at, resolverId: row.resolver_id, resolution: row.resolution })
  const reporterReportView = (row: ReportRow) => ({ id: row.id, commentId: row.comment_id, reporterId: row.reporter_id, reason: row.reason,
    detail: row.detail, status: row.status, createdAt: row.created_at })
  async function reportComment(id: string, actor: ContentActor, input: { reason: string; detail?: string }) {
    await requireActor(actor)
    await requireComment(id)
    fields(input, ['reason', 'detail'])
    const reason = text(input.reason, 80), detail = text(input.detail ?? '', 1000, false)
    await db.run(`INSERT INTO content_comment_reports(id,comment_id,reporter_id,reason,detail,created_at)
      VALUES (?,?,?,?,?,?) ON CONFLICT(comment_id,reporter_id) DO NOTHING`, crypto.randomUUID(), id, actor.id, reason, detail, now().toISOString())
    return reporterReportView((await db.get<ReportRow>('SELECT * FROM content_comment_reports WHERE comment_id = ? AND reporter_id = ?', id, actor.id))!)
  }
  async function listCommentReports(actor: ContentActor, options: ContentPaging = {}) {
    await requireAdmin(actor)
    const { limit, offset } = paging(options)
    const total = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM content_comment_reports'))!.n
    const visibility = visible('c.work_id')
    const rows = await db.all<ReportRow & { comment_body: string | null; comment_work_id: string | null }>(`SELECT r.*,
      CASE WHEN c.status='visible' AND ${visibility.sql} THEN c.body ELSE NULL END AS comment_body,
      c.work_id AS comment_work_id FROM content_comment_reports r LEFT JOIN content_comments c ON c.id=r.comment_id
      ORDER BY r.created_at DESC,r.id ASC LIMIT ? OFFSET ?`, ...visibility.params, limit, offset)
    const items = rows.map(row => ({ ...reportView(row), body: row.comment_body, workId: row.comment_body === null ? null : row.comment_work_id }))
    return { items, total, limit, offset }
  }
  async function resolveCommentReport(id: string, actor: ContentActor, input: { action: 'hide' | 'dismiss'; detail?: string }) {
    await requireAdmin(actor)
    fields(input, ['action', 'detail'])
    if (input.action !== 'hide' && input.action !== 'dismiss') fail(400, 'bad-resolution', '举报处理方式有误。')
    const detail = text(input.detail ?? '', 1000, false)
    const status = input.action === 'hide' ? 'hidden' : 'dismissed'
    const changed = await db.run("UPDATE content_comment_reports SET status = ?,resolved_at = ?,resolver_id = ?,resolution = ? WHERE id = ? AND status = 'open'",
      status, now().toISOString(), actor.id, detail, id)
    const row = await db.get<ReportRow>('SELECT * FROM content_comment_reports WHERE id = ?', id)
    if (!row) fail(404, 'not-found', '举报不存在。')
    if (!changed.changes && row.status !== status) fail(409, 'already-resolved', '举报已处理。')
    return reportView(row)
  }
  function notificationQuery() {
    const visibility = visible('c.work_id')
    return { sql: `FROM content_notifications n JOIN content_comments c ON c.id = n.comment_id
      JOIN users u ON u.id = c.user_id WHERE n.recipient_id = ? AND c.status = 'visible' AND ${visibility.sql}`, params: visibility.params }
  }
  async function listNotifications(actor: ContentActor, options: ContentPaging = {}) {
    await requireActor(actor)
    const { limit, offset } = paging(options), query = notificationQuery()
    const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n ${query.sql}`, actor.id, ...query.params))!.n
    const rows = await db.all<{ id: string; comment_id: string; work_id: string; user_id: number; body: string; created_at: string; read_at: string | null }>(`SELECT n.id,n.comment_id,c.work_id,c.user_id,c.body,n.created_at,n.read_at ${query.sql} ORDER BY n.created_at DESC,n.id ASC LIMIT ? OFFSET ?`, actor.id, ...query.params, limit, offset)
    return { items: rows.map(row => ({ id: row.id, commentId: row.comment_id, workId: row.work_id, authorId: row.user_id, body: row.body, createdAt: row.created_at, readAt: row.read_at })), total, limit, offset }
  }
  async function markNotificationRead(id: string, actor: ContentActor): Promise<void> {
    await requireActor(actor)
    const query = notificationQuery()
    const row = await db.get(`SELECT n.id ${query.sql} AND n.id = ?`, actor.id, ...query.params, id)
    if (!row) fail(404, 'not-found', '通知不存在。')
    await db.run('UPDATE content_notifications SET read_at = COALESCE(read_at,?) WHERE id = ? AND recipient_id = ?', now().toISOString(), id, actor.id)
  }
  async function requireCollection(id: string, actor?: ContentActor, edit = false): Promise<CollectionRow> {
    if (actor) await requireActor(actor)
    const row = await db.get<CollectionRow>('SELECT c.* FROM content_collections c JOIN users u ON u.id = c.owner_id WHERE c.id = ?', id)
    if (!row || (row.owner_id !== actor?.id && (edit || row.visibility === 'private'))) fail(404, 'not-found', '合集不存在。')
    return row
  }
  async function collectionView(row: CollectionRow): Promise<ContentCollection> {
    const visibility = visible('i.work_id')
    const items = await db.all<{ work_id: string }>(`SELECT i.work_id FROM content_collection_items i WHERE i.collection_id = ? AND ${visibility.sql} ORDER BY i.created_at ASC,i.work_id ASC`, row.id, ...visibility.params)
    return collectionJson(row, items.map(item => item.work_id))
  }
  const collectionJson = (row: CollectionRow, workIds: string[]): ContentCollection => ({ id: row.id, ownerId: row.owner_id,
    title: row.title, description: row.description, visibility: row.visibility, workIds, createdAt: row.created_at, updatedAt: row.updated_at })
  async function getCollection(id: string, actor?: ContentActor): Promise<ContentCollection> { return collectionView(await requireCollection(id, actor)) }
  async function listCollections(options: ContentPaging & { ownerId?: number; actor?: ContentActor } = {}): Promise<ContentPage<ContentCollection>> {
    if (options.actor) await requireActor(options.actor)
    if (options.ownerId !== undefined) await requireUser(options.ownerId)
    const { limit, offset } = paging(options)
    const params: SqlValue[] = [options.actor?.id ?? 0]
    let where = "FROM content_collections c JOIN users u ON u.id = c.owner_id WHERE (c.visibility = 'public' OR c.owner_id = ?)"
    if (options.ownerId !== undefined) { where += ' AND c.owner_id = ?'; params.push(options.ownerId) }
    const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n ${where}`, ...params))!.n
    const visibility = visible('i.work_id')
    const rows = await db.all<CollectionRow & { work_ids: string }>(`SELECT c.*,
      (SELECT json_group_array(work_id) FROM (
        SELECT i.work_id FROM content_collection_items i WHERE i.collection_id=c.id AND ${visibility.sql}
        ORDER BY i.created_at ASC,i.work_id ASC)) AS work_ids
      ${where} ORDER BY c.created_at DESC,c.id ASC LIMIT ? OFFSET ?`, ...visibility.params, ...params, limit, offset)
    return { items: rows.map(row => collectionJson(row, JSON.parse(row.work_ids) as string[])), total, limit, offset }
  }
  function collectionFields(input: { title?: string; description?: string; visibility?: 'public' | 'private' }, old?: CollectionRow) {
    fields(input, ['title', 'description', 'visibility'])
    const title = input.title === undefined && old ? old.title : text(input.title, 80)
    const description = input.description === undefined ? old?.description ?? '' : text(input.description, 500, false)
    const visibility = input.visibility === undefined ? old?.visibility ?? 'private' : input.visibility
    if (visibility !== 'public' && visibility !== 'private') fail(400, 'bad-visibility', '合集可见范围有误。')
    return { title, description, visibility }
  }
  async function createCollection(actor: ContentActor, input: { title: string; description?: string; visibility?: 'public' | 'private' }): Promise<ContentCollection> {
    await requireActor(actor)
    const { title, description, visibility } = collectionFields(input), id = crypto.randomUUID(), at = now().toISOString()
    await db.run('INSERT INTO content_collections(id,owner_id,title,description,visibility,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', id, actor.id, title, description, visibility, at, at)
    return getCollection(id, actor)
  }
  async function updateCollection(id: string, actor: ContentActor, input: { title?: string; description?: string; visibility?: 'public' | 'private' }): Promise<ContentCollection> {
    await requireActor(actor)
    const row = await requireCollection(id, actor, true), next = collectionFields(input, row)
    await db.run('UPDATE content_collections SET title = ?,description = ?,visibility = ?,updated_at = ? WHERE id = ? AND owner_id = ?', next.title, next.description, next.visibility, now().toISOString(), id, actor.id)
    return getCollection(id, actor)
  }
  async function deleteCollection(id: string, actor: ContentActor): Promise<void> {
    await requireActor(actor)
    await requireCollection(id, actor, true)
    await db.batch([
      { sql: 'DELETE FROM content_collection_items WHERE collection_id = ?', params: [id] },
      { sql: 'DELETE FROM content_collections WHERE id = ? AND owner_id = ?', params: [id, actor.id] },
    ])
  }
  async function setCollectionItem(id: string, workId: string, actor: ContentActor, included: boolean): Promise<ContentCollection> {
    await requireActor(actor)
    await requireCollection(id, actor, true)
    if (typeof included !== 'boolean') fail(400, 'bad-item', '合集条目状态有误。')
    if (included) {
      await requirePublic(workId)
      const visibility = visible('candidate.work_id')
      try {
        await db.run(`INSERT INTO content_collection_items(collection_id,work_id,created_at)
          SELECT ?,candidate.work_id,? FROM (SELECT ? AS work_id) candidate
          WHERE ${visibility.sql} AND EXISTS (SELECT 1 FROM content_collections WHERE id = ? AND owner_id = ?)
          ON CONFLICT DO NOTHING`, id, now().toISOString(), workId, ...visibility.params, id, actor.id)
      } catch (error) {
        if (error instanceof Error && error.message.includes('content-collection-full')) fail(409, 'collection-full', '每个合集最多添加 100 个作品。')
        throw error
      }
    } else await db.run('DELETE FROM content_collection_items WHERE collection_id = ? AND work_id = ?', id, workId)
    return getCollection(id, actor)
  }
  return { getProfile, updateProfile, setFollow,
    listFollowing: (id: number, options?: ContentPaging) => followList(id, 'following', options),
    listFollowers: (id: number, options?: ContentPaging) => followList(id, 'followers', options),
    listComments, createComment, deleteComment, reportComment, listCommentReports, resolveCommentReport,
    listNotifications, markNotificationRead, listCollections, getCollection, createCollection, updateCollection, deleteCollection, setCollectionItem }
}
