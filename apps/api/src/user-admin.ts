import { HttpError } from './http.ts'
import type { Db, SqlValue, User } from './types.ts'

/** Additive moderation state. Accounts, identities and published content stay intact. */
export const USER_ADMIN_SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS user_bans (
    user_id INTEGER PRIMARY KEY, banned INTEGER NOT NULL CHECK(banned IN (0,1)),
    reason TEXT NOT NULL, banned_at TEXT, updated_at TEXT NOT NULL, actor_id INTEGER
  )`,
  // The winning transition owns its audit and revocation in the same statement.
  `CREATE TRIGGER IF NOT EXISTS user_ban_created AFTER INSERT ON user_bans WHEN NEW.banned=1 BEGIN
    DELETE FROM sessions WHERE user_id=NEW.user_id;
    DELETE FROM email_auth_sessions WHERE user_id=NEW.user_id;
    INSERT INTO audit(at,actor_id,actor_login,action,target,detail)
      VALUES(NEW.updated_at,NEW.actor_id,(SELECT login FROM users WHERE id=NEW.actor_id),'user-ban','user:' || NEW.user_id,NEW.reason);
  END`,
  `CREATE TRIGGER IF NOT EXISTS user_ban_changed AFTER UPDATE OF banned ON user_bans WHEN OLD.banned<>NEW.banned BEGIN
    DELETE FROM sessions WHERE user_id=NEW.user_id AND NEW.banned=1;
    DELETE FROM email_auth_sessions WHERE user_id=NEW.user_id AND NEW.banned=1;
    INSERT INTO audit(at,actor_id,actor_login,action,target,detail)
      VALUES(NEW.updated_at,NEW.actor_id,(SELECT login FROM users WHERE id=NEW.actor_id),
        CASE NEW.banned WHEN 1 THEN 'user-ban' ELSE 'user-unban' END,'user:' || NEW.user_id,NEW.reason);
  END`,
  `CREATE TRIGGER IF NOT EXISTS user_admin_session_deleted AFTER DELETE ON sessions BEGIN
    DELETE FROM email_auth_sessions WHERE token_hash=OLD.token_hash;
  END`,
  `CREATE TRIGGER IF NOT EXISTS user_admin_user_deleted AFTER DELETE ON users BEGIN
    DELETE FROM user_bans WHERE user_id=OLD.id;
    UPDATE user_bans SET actor_id=NULL WHERE actor_id=OLD.id;
  END`,
]

export async function migrateUserAdmin(db: Db): Promise<void> {
  await db.batch([...USER_ADMIN_SCHEMA, 'DELETE FROM email_auth_sessions WHERE NOT EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash=email_auth_sessions.token_hash AND s.user_id=email_auth_sessions.user_id)'].map(sql => ({ sql, params: [] })))
}

export type UserAdminActor = User | null
export type UserAdminQuery = { q?: unknown; status?: unknown; limit?: unknown; offset?: unknown }
export type UserAdminItem = {
  id: number; login: string; name: string | null; nickname: string | null; avatarUrl: string | null
  providers: string[]; createdAt: string; lastLoginAt: string | null; admin: boolean; protected: boolean
  banned: boolean; banReason: string | null; bannedAt: string | null; activeSessionCount: number
}
export type UserAdminPage = { items: UserAdminItem[]; total: number; limit: number; offset: number }
export type UserAdminOptions = { db: Db; now?: () => Date; isAdmin: (user: User | null) => boolean }
type TargetRow = User & { auth_github_login: string | null }
type ListRow = TargetRow & {
  nickname: string | null; providers: string | null; last_login_at: string | null
  banned: number | null; ban_reason: string | null; banned_at: string | null; active_sessions: number
}
const IDENTITY = `(SELECT i.provider_login FROM auth_identities i WHERE i.user_id=u.id AND i.provider='github')`
function fail(status: number, code: string, message: string): never { throw new HttpError(status, code, message) }
function fields(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    fail(400, 'user-admin-input', '用户管理请求格式有误。')
  }
  return value as Record<string, unknown>
}
function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value) ? Number(value) : NaN
  if (!Number.isSafeInteger(n) || n < min || n > max) fail(400, 'user-admin-input', '用户编号或分页参数有误。')
  return n
}
function reason(value: unknown, required: boolean): string {
  if (value === undefined && !required) return ''
  if (typeof value !== 'string' || value.trim().length < 2 || value.trim().length > 500) fail(400, 'need-reason', '请填写 2 至 500 字的原因。')
  return value.trim()
}

export function createUserAdmin(options: UserAdminOptions) {
  const { db, isAdmin } = options
  const now = () => (options.now?.() ?? new Date()).toISOString()
  function needAdmin(actor: UserAdminActor): User {
    if (!actor || !Number.isSafeInteger(actor.id) || actor.id < 1) fail(401, 'login-required', '请先登录。')
    if (!isAdmin(actor)) fail(403, 'admin-only', '只有审核员能做这件事。')
    return actor
  }
  async function target(actor: User, id: number): Promise<TargetRow> {
    const user = await db.get<TargetRow>(`SELECT u.*,${IDENTITY} AS auth_github_login FROM users u WHERE u.id=?`, id)
    if (!user) fail(404, 'not-found', '找不到这个用户。')
    if (actor.id === user.id || isAdmin(user)) fail(403, 'protected-user', '不能对自己或其他管理员执行此操作。')
    return user
  }
  // Recheck permission inputs in the write, so a concurrent role/provider change cannot bypass protection.
  const unchanged = `EXISTS (SELECT 1 FROM users u WHERE u.id=? AND u.role=? AND u.dev=? AND ${IDENTITY} IS ?)`
  const permissionParams = (user: TargetRow): SqlValue[] => [user.id, user.role, user.dev, user.auth_github_login]
  async function list(actorValue: UserAdminActor, query: UserAdminQuery = {}): Promise<UserAdminPage> {
    const actor = needAdmin(actorValue), body = fields(query, ['q', 'status', 'limit', 'offset'])
    if (body.q !== undefined && (typeof body.q !== 'string' || body.q.length > 200)) fail(400, 'user-admin-input', '搜索内容最多 200 字。')
    const q = typeof body.q === 'string' ? body.q.trim() : '', status = body.status ?? 'all'
    if (typeof status !== 'string' || !['all', 'active', 'banned'].includes(status)) fail(400, 'user-admin-input', '用户状态筛选有误。')
    const limit = integer(body.limit ?? 20, 1, 100), offset = integer(body.offset ?? 0, 0)
    let where = status === 'banned' ? 'WHERE b.banned=1' : status === 'active' ? 'WHERE COALESCE(b.banned,0)=0' : 'WHERE 1=1'
    const params: SqlValue[] = []
    if (q) {
      where += ` AND (CAST(u.id AS TEXT)=? OR instr(lower(u.login),lower(?))>0 OR instr(lower(COALESCE(u.name,'')),lower(?))>0
        OR instr(lower(COALESCE(p.nickname,'')),lower(?))>0 OR EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id=u.id AND instr(lower(i.provider_login),lower(?))>0))`
      params.push(q, q, q, q, q)
    }
    const from = `FROM users u LEFT JOIN content_profiles p ON p.user_id=u.id LEFT JOIN user_bans b ON b.user_id=u.id ${where}`
    const count = await db.get<{ total: number }>(`SELECT COUNT(*) AS total ${from}`, ...params)
    const rows = await db.all<ListRow>(`SELECT u.*,p.nickname,${IDENTITY} AS auth_github_login,
      (SELECT group_concat(provider) FROM auth_identities i WHERE i.user_id=u.id) AS providers,
      (SELECT MAX(last_login_at) FROM auth_identities i WHERE i.user_id=u.id) AS last_login_at,
      b.banned,b.reason AS ban_reason,b.banned_at,
      (SELECT COUNT(*) FROM sessions s WHERE s.user_id=u.id AND s.expires_at>?) AS active_sessions
      ${from} ORDER BY u.id DESC LIMIT ? OFFSET ?`, now(), ...params, limit, offset)
    return { items: rows.map(user => {
      const admin = isAdmin(user), banned = user.banned === 1
      return { id: user.id, login: user.login, name: user.name, nickname: user.nickname, avatarUrl: user.avatar_url,
        providers: (user.providers ?? '').split(',').filter(Boolean).sort(), createdAt: user.created_at, lastLoginAt: user.last_login_at,
        admin, protected: admin || actor.id === user.id, banned, banReason: banned ? user.ban_reason : null,
        bannedAt: banned ? user.banned_at : null, activeSessionCount: Number(user.active_sessions) }
    }), total: Number(count?.total ?? 0), limit, offset }
  }
  async function ban(actorValue: UserAdminActor, idValue: unknown, value: unknown) {
    const actor = needAdmin(actorValue), id = integer(idValue, 1), body = fields(value, ['reason']), note = reason(body.reason, true)
    const user = await target(actor, id), at = now()
    const result = await db.run(`INSERT INTO user_bans(user_id,banned,reason,banned_at,updated_at,actor_id)
      SELECT ?,1,?,?,?,? WHERE ${unchanged}
      ON CONFLICT(user_id) DO UPDATE SET banned=1,reason=excluded.reason,banned_at=excluded.banned_at,updated_at=excluded.updated_at,actor_id=excluded.actor_id
      WHERE user_bans.banned=0`, id, note, at, at, actor.id, ...permissionParams(user))
    if (!result.changes) await target(actor, id)
    return { ok: true as const, changed: result.changes > 0 }
  }
  async function unban(actorValue: UserAdminActor, idValue: unknown, value: unknown) {
    const actor = needAdmin(actorValue), id = integer(idValue, 1), body = fields(value, ['reason']), note = reason(body.reason, false)
    const user = await target(actor, id)
    const result = await db.run(`UPDATE user_bans SET banned=0,reason=?,banned_at=NULL,updated_at=?,actor_id=?
      WHERE user_id=? AND banned=1 AND ${unchanged}`, note, now(), actor.id, id, ...permissionParams(user))
    if (!result.changes) await target(actor, id)
    return { ok: true as const, changed: result.changes > 0 }
  }
  async function revokeSessions(actorValue: UserAdminActor, idValue: unknown, value: unknown) {
    const actor = needAdmin(actorValue), id = integer(idValue, 1)
    fields(value, [])
    const user = await target(actor, id), guard = permissionParams(user)
    await db.batch([
      { sql: `INSERT INTO audit(at,actor_id,actor_login,action,target,detail)
        SELECT ?,?,?,'user-revoke-sessions',?,'' WHERE ${unchanged}
        AND (EXISTS (SELECT 1 FROM sessions WHERE user_id=?) OR EXISTS (SELECT 1 FROM email_auth_sessions WHERE user_id=?))`, params: [now(), actor.id, actor.login, `user:${id}`, ...guard, id, id] },
      { sql: `DELETE FROM sessions WHERE user_id=? AND ${unchanged}`, params: [id, ...guard] },
      { sql: `DELETE FROM email_auth_sessions WHERE user_id=? AND ${unchanged}`, params: [id, ...guard] },
    ])
    await target(actor, id)
    return { ok: true as const }
  }
  return { list, ban, unban, revokeSessions }
}
