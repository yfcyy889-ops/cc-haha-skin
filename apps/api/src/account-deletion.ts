import { extractSummaryMediaKeys } from './schema.ts'
import type { Db, Env, SqlValue, Statement, User } from './types.ts'

const OWNED_THEMES = 'SELECT id FROM themes WHERE owner_id = ?'
const GITHUB_LOGIN = "(SELECT i.provider_login FROM auth_identities i WHERE i.user_id=u.id AND i.provider='github')"
const USER_UNCHANGED = `EXISTS (SELECT 1 FROM users u WHERE u.id=? AND u.role=? AND u.dev=? AND u.login=? AND ${GITHUB_LOGIN} IS ?)`
const permissionSnapshot = (user: User): SqlValue[] => [user.id, user.role, user.dev, user.login, user.auth_github_login ?? null]
const stmt = (sql: string, ...params: SqlValue[]): Statement => ({ sql, params })

/** Default cooling-off window (24 h) before deferred shared R2 objects become eligible for sweep. */
export const DEFAULT_BLOB_GC_GRACE_MS = 24 * 60 * 60 * 1000
/** Two-phase sweep lease duration (5 min) protecting in-flight R2 deletes from concurrent uploads even under cron lag. */
export const SWEEP_LEASE_MS = 5 * 60 * 1000

type FileRow = { pack_key: string; picture_key: string | null; summary: string | null }
export type AccountAssets = { themes: number; files: FileRow[]; mediaKeys?: string[]; aiImageKeys: string[] }
type Moderation = { actor: User; target: User; reason: string }
export type DeletionProgressStatus = 'confirmed' | 'remote-deleted'

export function readAccountForDeletion(db: Db, id: number): Promise<User | null> {
  return db.get<User>(`SELECT u.*, ${GITHUB_LOGIN} AS auth_github_login FROM users u WHERE u.id=?`, id)
}

export async function readAccountAssets(db: Db, id: number): Promise<AccountAssets> {
  const themes = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM themes WHERE owner_id = ?', id))?.n ?? 0
  const files = themes ? await db.all<FileRow>(`SELECT pack_key, picture_key, summary FROM versions WHERE theme_id IN (${OWNED_THEMES})`, id) : []
  const mediaRows = themes
    ? await db.all<{ media_key: string }>(`SELECT DISTINCT vm.media_key FROM version_media vm JOIN versions v ON v.id = vm.version_id WHERE v.theme_id IN (${OWNED_THEMES})`, id)
    : []
  const aiRows = await db.all<{ image_key: string }>('SELECT image_key FROM ai_image_jobs WHERE user_id = ? AND image_key IS NOT NULL', id)
  return { themes, files, mediaKeys: mediaRows.map(r => r.media_key), aiImageKeys: aiRows.map(r => r.image_key) }
}

/**
 * Persist confirmed account-deletion progress BEFORE deleting the remote Firebase identity.
 * Never stores passwords, tokens, or any credential.
 */
export async function recordAccountDeletionProgress(
  db: Db,
  userId: number,
  firebaseUid: string | null,
  status: DeletionProgressStatus,
  at: string,
): Promise<void> {
  await db.run(
    `INSERT INTO account_deletion_jobs (user_id, firebase_uid, status, requested_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       firebase_uid = COALESCE(excluded.firebase_uid, account_deletion_jobs.firebase_uid),
       status = excluded.status,
       updated_at = excluded.updated_at`,
    userId, firebaseUid, status, at, at,
  )
}

/** Clear an unexecuted 'confirmed' record if remote identity deletion failed before completing. */
export async function clearConfirmedAccountDeletion(db: Db, userId: number): Promise<void> {
  await db.run("DELETE FROM account_deletion_jobs WHERE user_id = ? AND status = 'confirmed'", userId)
}

/** Every content-addressed file a version keeps, strictly from structured key fields (never free text). */
export const blobKeys = (file: FileRow): string[] =>
  [file.pack_key, ...(file.picture_key ? [file.picture_key] : []), ...extractSummaryMediaKeys(file.summary)]

export function deferSharedBlobStatements(keys: string[], reason: string, at: string, graceMs = DEFAULT_BLOB_GC_GRACE_MS): Statement[] {
  if (!keys.length) return []
  const notBefore = new Date(Date.parse(at) + graceMs).toISOString()
  // 4 bind params per row -> chunk at 25 rows (100 bind params max per D1 SQL statement).
  const out: Statement[] = []
  for (let i = 0; i < keys.length; i += 25) {
    const chunk = keys.slice(i, i + 25)
    const placeholders = chunk.map(() => '(?, ?, ?, ?)').join(', ')
    const params: SqlValue[] = []
    for (const key of chunk) params.push(key, reason, at, notBefore)
    out.push(stmt(
      `INSERT INTO blob_gc_deferred (blob_key, reason, deferred_at, not_before)
       VALUES ${placeholders}
       ON CONFLICT(blob_key) DO UPDATE SET deferred_at = excluded.deferred_at, not_before = excluded.not_before`,
      ...params,
    ))
  }
  return out
}

export async function deleteLocalAccount(
  env: Env,
  id: number,
  at: string,
  assets: AccountAssets,
  moderation?: Moderation,
  options: { blobGcGraceMs?: number } = {},
): Promise<boolean> {
  const { db, blobs } = env
  // Guard every destructive statement with the same permission inputs checked by the handler.
  const guard = moderation ? ` AND ${USER_UNCHANGED} AND ${USER_UNCHANGED}` : ''
  const params = moderation ? [...permissionSnapshot(moderation.target), ...permissionSnapshot(moderation.actor)] : []
  const write = (sql: string) => stmt(sql + guard, id, ...params)
  const reason = moderation ? 'admin-user-delete' : 'account-delete'
  const graceMs = options.blobGcGraceMs ?? DEFAULT_BLOB_GC_GRACE_MS
  const notBefore = new Date(Date.parse(at) + graceMs).toISOString()
  const writes: Statement[] = [
    // Atomically enqueue ALL user-owned R2 keys directly from D1 BEFORE any DELETE runs so
    // mid-flight theme uploads or AI image completions are captured in the same transaction.
    // Never delete shared content-addressed R2 objects (packs/*, media/*) synchronously inside
    // the deletion request: another author's concurrent upload shares the same hash key.
    stmt(
      `INSERT INTO blob_gc_deferred (blob_key, reason, deferred_at, not_before)
       SELECT DISTINCT v.pack_key, ?, ?, ?
       FROM versions v
       WHERE v.theme_id IN (${OWNED_THEMES}) AND v.pack_key IS NOT NULL AND v.pack_key <> ''${guard}
       ON CONFLICT(blob_key) DO UPDATE SET
         deferred_at = excluded.deferred_at,
         not_before = CASE WHEN excluded.not_before > blob_gc_deferred.not_before THEN excluded.not_before ELSE blob_gc_deferred.not_before END`,
      reason, at, notBefore, id, ...params,
    ),
    stmt(
      `INSERT INTO blob_gc_deferred (blob_key, reason, deferred_at, not_before)
       SELECT DISTINCT v.picture_key, ?, ?, ?
       FROM versions v
       WHERE v.theme_id IN (${OWNED_THEMES}) AND v.picture_key IS NOT NULL AND v.picture_key <> ''${guard}
       ON CONFLICT(blob_key) DO UPDATE SET
         deferred_at = excluded.deferred_at,
         not_before = CASE WHEN excluded.not_before > blob_gc_deferred.not_before THEN excluded.not_before ELSE blob_gc_deferred.not_before END`,
      reason, at, notBefore, id, ...params,
    ),
    stmt(
      `INSERT INTO blob_gc_deferred (blob_key, reason, deferred_at, not_before)
       SELECT DISTINCT vm.media_key, ?, ?, ?
       FROM version_media vm
       JOIN versions v ON v.id = vm.version_id
       WHERE v.theme_id IN (${OWNED_THEMES}) AND vm.media_key IS NOT NULL AND vm.media_key <> ''${guard}
       ON CONFLICT(blob_key) DO UPDATE SET
         deferred_at = excluded.deferred_at,
         not_before = CASE WHEN excluded.not_before > blob_gc_deferred.not_before THEN excluded.not_before ELSE blob_gc_deferred.not_before END`,
      reason, at, notBefore, id, ...params,
    ),
    // Private per-job AI images (`ai-jobs/*`) are never shared across authors -> eligible immediately (not_before = at).
    stmt(
      `INSERT INTO blob_gc_deferred (blob_key, reason, deferred_at, not_before)
       SELECT DISTINCT j.image_key, ?, ?, ?
       FROM ai_image_jobs j
       WHERE j.user_id = ? AND j.image_key IS NOT NULL AND j.image_key <> ''${guard}
       ON CONFLICT(blob_key) DO UPDATE SET
         deferred_at = excluded.deferred_at,
         not_before = CASE WHEN excluded.not_before > blob_gc_deferred.not_before THEN excluded.not_before ELSE blob_gc_deferred.not_before END`,
      reason, at, at, id, ...params,
    ),
    write('DELETE FROM favorites WHERE user_id = ?'),
    write('DELETE FROM reports WHERE reporter_id = ?'),
    write('DELETE FROM sessions WHERE user_id = ?'),
    write('DELETE FROM email_auth_sessions WHERE user_id = ?'),
    write('DELETE FROM blob_upload_leases WHERE user_id = ?'),
    write('UPDATE audit SET actor_login = NULL WHERE actor_id = ?'),
    // Always run owned-work cleanup unconditionally so mid-flight uploads can never leave orphan themes/versions.
    write(`DELETE FROM favorites WHERE theme_id IN (${OWNED_THEMES})`),
    write(`DELETE FROM reports WHERE theme_id IN (${OWNED_THEMES})`),
    write(`DELETE FROM downloads WHERE theme_id IN (${OWNED_THEMES})`),
    write(`DELETE FROM versions WHERE theme_id IN (${OWNED_THEMES})`),
    write('DELETE FROM themes WHERE owner_id = ?'),
  ]
  if (moderation) {
    writes.push(stmt(`INSERT INTO audit (at, actor_id, actor_login, action, target, detail)
      SELECT ?, ?, ?, 'user-delete', ?, ? WHERE ${USER_UNCHANGED} AND ${USER_UNCHANGED}`,
      at, moderation.actor.id, moderation.actor.login, 'user:' + id, moderation.reason, ...params))
    // Keep the GitHub identity available to the final permission check.
    writes.push(write('DELETE FROM users WHERE id = ?'))
    writes.push(stmt('DELETE FROM auth_identities WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?)', id, id))
    writes.push(stmt('DELETE FROM account_deletion_jobs WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?)', id, id))
  } else {
    writes.push(write('DELETE FROM auth_identities WHERE user_id = ?'))
    writes.push(write('DELETE FROM users WHERE id = ?'))
    writes.push(stmt('DELETE FROM account_deletion_jobs WHERE user_id = ?', id))
    writes.push(stmt('INSERT INTO audit (at, actor_id, action, target, detail) VALUES (?, NULL, ?, ?, ?)', at, 'account-delete', 'user:' + id, assets.themes + ' themes'))
  }
  await db.batch(writes)
  if (moderation && await db.get('SELECT id FROM users WHERE id=?', id)) return false
  // Best-effort immediate delete of up to 5 private AI job images without ever failing HTTP 500
  // after D1 already committed (or exceeding Workers subrequest caps). Any transient failures,
  // excess keys, or mid-flight keys stay in blob_gc_deferred for sweepDeferredBlobs to reap.
  const immediateAiKeys = [...new Set(assets.aiImageKeys)].slice(0, 5)
  const deletedImmediateAiKeys: string[] = []
  for (const key of immediateAiKeys) {
    try {
      await blobs.delete(key)
      deletedImmediateAiKeys.push(key)
    } catch {
      // Leave key in blob_gc_deferred so scheduled maintenance retries cleanly.
    }
  }
  if (deletedImmediateAiKeys.length) {
    await db.run(
      `DELETE FROM blob_gc_deferred
       WHERE (sweeping_until IS NULL OR sweeping_until <= ?)
         AND blob_key IN (${deletedImmediateAiKeys.map(() => '?').join(', ')})`,
      at, ...deletedImmediateAiKeys,
    ).catch(() => {})
  }
  return true
}

/**
 * Idempotently complete a pending local account deletion by user ID ONLY when remote deletion
 * has already succeeded (`status = 'remote-deleted'`). Does not require password or re-login.
 */
export async function resumePendingAccountDeletion(
  env: Env,
  userId: number,
  at: string,
): Promise<{ ok: true; recovered: boolean; deletedThemes: number }> {
  const job = await env.db.get<{ user_id: number; status: string }>(
    'SELECT user_id, status FROM account_deletion_jobs WHERE user_id = ?',
    userId,
  )
  if (!job || job.status !== 'remote-deleted') return { ok: true, recovered: false, deletedThemes: 0 }
  const existingUser = await env.db.get<{ id: number }>('SELECT id FROM users WHERE id = ?', userId)
  const assets = await readAccountAssets(env.db, userId)
  if (!existingUser && assets.themes === 0 && assets.aiImageKeys.length === 0) {
    await env.db.run("DELETE FROM account_deletion_jobs WHERE user_id = ? AND status = 'remote-deleted'", userId)
    return { ok: true, recovered: true, deletedThemes: 0 }
  }
  await deleteLocalAccount(env, userId, at, assets)
  return { ok: true, recovered: true, deletedThemes: assets.themes }
}

/** Idempotently drain up to `limit` pending account deletion jobs whose remote deletion has completed. */
export async function drainPendingAccountDeletions(
  env: Env,
  at: string,
  limit = 3,
): Promise<{ processed: number; deletedThemes: number }> {
  const rows = await env.db.all<{ user_id: number }>(
    "SELECT user_id FROM account_deletion_jobs WHERE status = 'remote-deleted' ORDER BY requested_at ASC LIMIT ?",
    limit,
  )
  let processed = 0
  let deletedThemes = 0
  for (const row of rows) {
    const res = await resumePendingAccountDeletion(env, row.user_id, at)
    if (res.recovered) {
      processed++
      deletedThemes += res.deletedThemes
    }
  }
  return { processed, deletedThemes }
}

/** Remove expired content-hash upload leases so stale rows do not accumulate in D1. */
export async function pruneExpiredUploadLeases(db: Db, at: string): Promise<number> {
  const res = await db.run('DELETE FROM blob_upload_leases WHERE expires_at <= ?', at)
  return res.changes
}

/** Prune expired sessions, orphaned email bindings, expired OAuth transactions, and rate-limit buckets older than 2 days. */
export async function pruneStaleEphemeralRows(db: Db, at: string): Promise<void> {
  const rateCutoffDay = new Date(Date.parse(at) - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  await db.batch([
    stmt('DELETE FROM rate WHERE day < ?', rateCutoffDay),
    stmt('DELETE FROM sessions WHERE expires_at <= ?', at),
    stmt('DELETE FROM email_auth_sessions WHERE NOT EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = email_auth_sessions.token_hash AND s.user_id = email_auth_sessions.user_id)'),
    stmt('DELETE FROM oauth_transactions WHERE expires_at <= ?', at),
  ])
}

/**
 * Safely sweep deferred R2 objects whose cooling-off window has elapsed (`not_before <= at`).
 * Re-verifies `versions`, structured `version_media`, active `blob_upload_leases`, and `ai_image_jobs`
 * using a two-phase `sweeping_until` lease so concurrent uploads can never race an in-flight R2 delete.
 */
export async function sweepDeferredBlobs(
  env: Env,
  at: string,
  options: { limit?: number } = {},
): Promise<{ checked: number; deleted: number; retained: number }> {
  const limit = Math.max(1, options.limit ?? 8)
  const due = await env.db.all<{ blob_key: string }>(
    `SELECT blob_key FROM blob_gc_deferred
     WHERE not_before <= ? AND (sweeping_until IS NULL OR sweeping_until <= ?)
     ORDER BY not_before ASC LIMIT ?`,
    at, at, limit,
  )
  if (!due.length) return { checked: 0, deleted: 0, retained: 0 }

  const dueKeys = due.map(r => r.blob_key)
  const packKeys = dueKeys.filter(k => k.startsWith('packs/'))
  const mediaKeys = dueKeys.filter(k => k.startsWith('media/'))
  const aiJobKeys = dueKeys.filter(k => k.startsWith('ai-jobs/'))
  const referenced = new Set<string>()

  // 1. Indexed set pre-checks in bounded chunks (<= 90 bind params per SQL statement, zero full-table scans).
  for (let i = 0; i < packKeys.length; i += 50) {
    const chunk = packKeys.slice(i, i + 50)
    const rows = await env.db.all<{ pack_key: string }>(
      `SELECT DISTINCT pack_key FROM versions WHERE pack_key IN (${chunk.map(() => '?').join(', ')})`,
      ...chunk,
    )
    for (const r of rows) referenced.add(r.pack_key)
  }
  for (let i = 0; i < mediaKeys.length; i += 45) {
    const chunk = mediaKeys.slice(i, i + 45)
    const ph = chunk.map(() => '?').join(', ')
    const rows = await env.db.all<{ k: string }>(
      `SELECT DISTINCT picture_key AS k FROM versions WHERE picture_key IN (${ph})
       UNION
       SELECT DISTINCT media_key AS k FROM version_media WHERE media_key IN (${ph})`,
      ...chunk, ...chunk,
    )
    for (const r of rows) referenced.add(r.k)
  }
  for (let i = 0; i < aiJobKeys.length; i += 50) {
    const chunk = aiJobKeys.slice(i, i + 50)
    const rows = await env.db.all<{ image_key: string }>(
      `SELECT DISTINCT image_key FROM ai_image_jobs WHERE image_key IN (${chunk.map(() => '?').join(', ')})`,
      ...chunk,
    )
    for (const r of rows) referenced.add(r.image_key)
  }
  for (let i = 0; i < dueKeys.length; i += 50) {
    const chunk = dueKeys.slice(i, i + 50)
    const rows = await env.db.all<{ blob_key: string }>(
      `SELECT DISTINCT blob_key FROM blob_upload_leases WHERE expires_at > ? AND blob_key IN (${chunk.map(() => '?').join(', ')})`,
      at, ...chunk,
    )
    for (const r of rows) referenced.add(r.blob_key)
  }

  const sweepingUntil = new Date(Date.parse(at) + SWEEP_LEASE_MS).toISOString()
  let deleted = 0
  let retained = 0
  const retainedKeys: string[] = []
  const sweptKeys: string[] = []
  try {
    for (const row of due) {
      if (referenced.has(row.blob_key)) {
        retained++
        retainedKeys.push(row.blob_key)
        continue
      }
      // 2. Two-phase atomic sweep lease BEFORE calling R2 delete: keeps the row visible with
      //    sweeping_until > now so concurrent submit() cannot write to R2 while R2 delete is in flight.
      const claim = await env.db.run(
        `UPDATE blob_gc_deferred
         SET sweeping_until = ?
         WHERE blob_key = ? AND not_before <= ?
           AND (sweeping_until IS NULL OR sweeping_until <= ?)
           AND NOT EXISTS (SELECT 1 FROM versions WHERE pack_key = ? OR picture_key = ?)
           AND NOT EXISTS (SELECT 1 FROM version_media WHERE media_key = ?)
           AND NOT EXISTS (SELECT 1 FROM blob_upload_leases WHERE blob_key = ? AND expires_at > ?)
           AND NOT EXISTS (SELECT 1 FROM ai_image_jobs WHERE image_key = ?)`,
        sweepingUntil, row.blob_key, at, at, row.blob_key, row.blob_key, row.blob_key, row.blob_key, at, row.blob_key,
      )
      if (claim.changes === 1) {
        let r2Deleted = false
        try {
          await env.blobs.delete(row.blob_key)
          r2Deleted = true
        } catch {
          // Clear sweep lease so a subsequent cron invocation retries cleanly.
          await env.db.run(
            'UPDATE blob_gc_deferred SET sweeping_until = NULL WHERE blob_key = ? AND sweeping_until = ?',
            row.blob_key, sweepingUntil,
          ).catch(() => {})
        }
        if (r2Deleted) {
          sweptKeys.push(row.blob_key)
          deleted++
        }
      } else {
        retained++
        retainedKeys.push(row.blob_key)
      }
    }
  } finally {
    // 3. Remove completed sweep rows (matched strictly by sweeping_until) and clear non-re-deferred
    //    retained markers (without touching active sweep leases or concurrent re-deferrals).
    const deletes: Statement[] = []
    for (let i = 0; i < sweptKeys.length; i += 80) {
      const chunk = sweptKeys.slice(i, i + 80)
      deletes.push(stmt(
        `DELETE FROM blob_gc_deferred WHERE sweeping_until = ? AND blob_key IN (${chunk.map(() => '?').join(', ')})`,
        sweepingUntil, ...chunk,
      ))
    }
    for (let i = 0; i < retainedKeys.length; i += 80) {
      const chunk = retainedKeys.slice(i, i + 80)
      deletes.push(stmt(
        `DELETE FROM blob_gc_deferred WHERE not_before <= ? AND (sweeping_until IS NULL OR sweeping_until <= ?) AND blob_key IN (${chunk.map(() => '?').join(', ')})`,
        at, at, ...chunk,
      ))
    }
    if (deletes.length) await env.db.batch(deletes)
  }
  return { checked: due.length, deleted, retained }
}

/** Periodic maintenance entrypoint for Cloudflare Cron Triggers (idempotent & D1-budget safe). */
export async function runScheduledMaintenance(
  env: Env,
  at: string,
  options: { deletionLimit?: number; blobLimit?: number } = {},
): Promise<{
  drainedDeletions: { processed: number; deletedThemes: number }
  sweptBlobs: { checked: number; deleted: number; retained: number }
  prunedLeases: number
}> {
  const drainedDeletions = await drainPendingAccountDeletions(env, at, options.deletionLimit ?? 2)
  const prunedLeases = await pruneExpiredUploadLeases(env.db, at)
  await pruneStaleEphemeralRows(env.db, at)
  const sweptBlobs = await sweepDeferredBlobs(env, at, { limit: options.blobLimit ?? 8 })
  return { drainedDeletions, sweptBlobs, prunedLeases }
}
