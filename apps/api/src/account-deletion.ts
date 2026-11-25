import type { Db, Env, SqlValue, Statement, User } from './types.ts'

const OWNED_THEMES = 'SELECT id FROM themes WHERE owner_id = ?'
const GITHUB_LOGIN = "(SELECT i.provider_login FROM auth_identities i WHERE i.user_id=u.id AND i.provider='github')"
const USER_UNCHANGED = `EXISTS (SELECT 1 FROM users u WHERE u.id=? AND u.role=? AND u.dev=? AND u.login=? AND ${GITHUB_LOGIN} IS ?)`
const permissionSnapshot = (user: User): SqlValue[] => [user.id, user.role, user.dev, user.login, user.auth_github_login ?? null]
const stmt = (sql: string, ...params: SqlValue[]): Statement => ({ sql, params })

type FileRow = { pack_key: string; picture_key: string | null; summary: string | null }
type AccountAssets = { themes: number; files: FileRow[]; aiImageKeys: string[] }
type Moderation = { actor: User; target: User; reason: string }

export function readAccountForDeletion(db: Db, id: number): Promise<User | null> {
  return db.get<User>(`SELECT u.*, ${GITHUB_LOGIN} AS auth_github_login FROM users u WHERE u.id=?`, id)
}

export async function readAccountAssets(db: Db, id: number): Promise<AccountAssets> {
  const themes = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM themes WHERE owner_id = ?', id))?.n ?? 0
  const files = themes ? await db.all<FileRow>(`SELECT pack_key, picture_key, summary FROM versions WHERE theme_id IN (${OWNED_THEMES})`, id) : []
  const aiRows = await db.all<{ image_key: string }>('SELECT image_key FROM ai_image_jobs WHERE user_id = ? AND image_key IS NOT NULL', id)
  return { themes, files, aiImageKeys: aiRows.map(r => r.image_key) }
}

/** Every file a version keeps, including media keys quoted in its summary. */
const MEDIA_KEY = /"(media\/[0-9a-f]{64}\.(?:webp|png|jpg))"/g
const blobKeys = (file: FileRow): string[] =>
  [file.pack_key, ...(file.picture_key ? [file.picture_key] : []), ...Array.from((file.summary ?? '').matchAll(MEDIA_KEY), match => match[1])]

export async function deleteLocalAccount(env: Env, id: number, at: string, assets: AccountAssets, moderation?: Moderation): Promise<boolean> {
  const { db, blobs } = env
  // Guard every destructive statement with the same permission inputs checked by the handler.
  const guard = moderation ? ` AND ${USER_UNCHANGED} AND ${USER_UNCHANGED}` : ''
  const params = moderation ? [...permissionSnapshot(moderation.target), ...permissionSnapshot(moderation.actor)] : []
  const write = (sql: string) => stmt(sql + guard, id, ...params)
  const writes: Statement[] = [
    write('DELETE FROM favorites WHERE user_id = ?'),
    write('DELETE FROM reports WHERE reporter_id = ?'),
    write('DELETE FROM sessions WHERE user_id = ?'),
    write('DELETE FROM email_auth_sessions WHERE user_id = ?'),
    write('UPDATE audit SET actor_login = NULL WHERE actor_id = ?'),
  ]
  if (assets.themes || moderation) {
    writes.push(
      write(`DELETE FROM favorites WHERE theme_id IN (${OWNED_THEMES})`),
      write(`DELETE FROM reports WHERE theme_id IN (${OWNED_THEMES})`),
      write(`DELETE FROM downloads WHERE theme_id IN (${OWNED_THEMES})`),
      write(`DELETE FROM versions WHERE theme_id IN (${OWNED_THEMES})`),
      write('DELETE FROM themes WHERE owner_id = ?'),
    )
  }
  if (moderation) {
    writes.push(stmt(`INSERT INTO audit (at, actor_id, actor_login, action, target, detail)
      SELECT ?, ?, ?, 'user-delete', ?, ? WHERE ${USER_UNCHANGED} AND ${USER_UNCHANGED}`,
      at, moderation.actor.id, moderation.actor.login, 'user:' + id, moderation.reason, ...params))
    // Keep the GitHub identity available to the final permission check.
    writes.push(write('DELETE FROM users WHERE id = ?'))
    writes.push(stmt('DELETE FROM auth_identities WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?)', id, id))
  } else {
    writes.push(write('DELETE FROM auth_identities WHERE user_id = ?'))
    writes.push(write('DELETE FROM users WHERE id = ?'))
    writes.push(stmt('INSERT INTO audit (at, actor_id, action, target, detail) VALUES (?, NULL, ?, ?, ?)', at, 'account-delete', 'user:' + id, assets.themes + ' themes'))
  }
  await db.batch(writes)
  if (moderation && await db.get('SELECT id FROM users WHERE id=?', id)) return false
  if (assets.files.length) {
    // One remaining-reference read keeps cleanup within D1's query budget, regardless of file count.
    const remaining = await db.all<FileRow>('SELECT pack_key, picture_key, summary FROM versions')
    const retained = new Set(remaining.flatMap(blobKeys))
    for (const key of new Set(assets.files.flatMap(blobKeys))) {
      if (!retained.has(key)) await blobs.delete(key)
    }
  }
  for (const key of new Set(assets.aiImageKeys)) await blobs.delete(key)
  return true
}
