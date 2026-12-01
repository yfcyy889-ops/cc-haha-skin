import { HttpError } from './http.ts'
import type { Db, Statement, User } from './types.ts'

export const REVIEW_SETTINGS_SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS review_settings (
    id INTEGER PRIMARY KEY CHECK(id=1),
    review_required INTEGER NOT NULL CHECK(review_required IN (0,1))
  )`,
  'INSERT OR IGNORE INTO review_settings(id,review_required) VALUES (1,1)',
]

export async function migrateReviewSettings(db: Db): Promise<void> {
  await db.batch(REVIEW_SETTINGS_SCHEMA.map(sql => ({ sql, params: [] })))
}

export async function readReviewRequired(db: Db): Promise<boolean> {
  const row = await db.get<{ review_required: number }>('SELECT review_required FROM review_settings WHERE id=1')
  return row?.review_required !== 0
}

/** The admin route authorizes the actor before calling this function. */
export async function setReviewRequired(db: Db, actor: Pick<User, 'id'>, body: Record<string, unknown>, at: string): Promise<boolean> {
  const { reviewRequired } = body
  if (typeof reviewRequired !== 'boolean' || Object.keys(body).length !== 1) {
    throw new HttpError(400, 'review-settings-input', '请提供布尔值 reviewRequired。')
  }
  const value = Number(reviewRequired)
  await db.batch([
    {
      sql: `INSERT INTO audit(at,actor_id,actor_login,action,target,detail)
        SELECT ?,?,(SELECT login FROM users WHERE id=?),'review-policy','submissions',?
        FROM review_settings WHERE id=1 AND review_required<>?`,
      params: [at, actor.id, actor.id, reviewRequired ? 'required' : 'direct', value],
    },
    { sql: 'UPDATE review_settings SET review_required=? WHERE id=1 AND review_required<>?', params: [value, value] },
  ])
  return reviewRequired
}

/** Run in the submission batch, after inserting the pending version and its submission audit. */
export function directPublishStatement(themeId: string, version: string, hash: string, at: string): Statement {
  return {
    sql: `UPDATE versions SET status='approved', reviewed_at=?
      WHERE theme_id=? AND version=? AND pack_sha256=? AND status='pending'
      AND EXISTS (SELECT 1 FROM review_settings WHERE id=1 AND review_required=0)`,
    params: [at, themeId, version, hash],
  }
}
