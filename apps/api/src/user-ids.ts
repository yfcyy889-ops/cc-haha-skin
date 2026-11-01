import type { SqlValue, Statement } from './types.ts'

const stmt = (sql: string, ...params: SqlValue[]): Statement => ({ sql, params })
const seed = () => stmt(`INSERT INTO user_id_allocations(id)
  SELECT MAX(id) FROM users
  HAVING MAX(id) > COALESCE((SELECT seq FROM sqlite_sequence WHERE name='user_id_allocations'), 0)`)
const clear = () => stmt('DELETE FROM user_id_allocations')

/** Keep existing users.id values while remembering IDs even after their accounts are deleted. */
export function userIdMigrationStatements(): Statement[] {
  return [
    stmt('CREATE TABLE IF NOT EXISTS user_id_allocations(id INTEGER PRIMARY KEY AUTOINCREMENT)'),
    seed(),
    clear(),
  ]
}

/** Run in one batch: reserve an ID, create the user, then discard the reservation but keep sqlite_sequence. */
export function newUserStatements(user: {
  login: string; name: string; avatarUrl?: string | null; githubId?: number | null; dev?: boolean; createdAt: string
}, ignoreLoginConflict = false): Statement[] {
  return [
    seed(),
    stmt('INSERT INTO user_id_allocations DEFAULT VALUES'),
    stmt(`INSERT INTO users(id,github_id,login,name,avatar_url,dev,created_at)
      VALUES((SELECT MAX(id) FROM user_id_allocations),?,?,?,?,?,?)
      ${ignoreLoginConflict ? 'ON CONFLICT(login) DO NOTHING' : ''}`,
    user.githubId ?? null, user.login, user.name, user.avatarUrl ?? null, user.dev ? 1 : 0, user.createdAt),
    clear(),
  ]
}
