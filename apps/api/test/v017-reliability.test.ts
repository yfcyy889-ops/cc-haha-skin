// Dedicated regression suite for v0.1.7 Batch 2 reliability fixes:
// - Item 6: Firebase account deletion persisted progress & idempotent local D1 failure recovery
// - Item 7: Shared content-addressed R2 background image survival across interleaved upload & account deletion
// - Item 8: Single-pending-per-theme DB constraint (409), non-regressing public version pointer, read-only conflict check & temp-DB migration
import { strict as assert } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, it } from 'node:test'
import { buildThemePack, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { createApp } from '../src/app.ts'
import { DEFAULT_BLOB_GC_GRACE_MS, recordAccountDeletionProgress, resumePendingAccountDeletion, runScheduledMaintenance, sweepDeferredBlobs } from '../src/account-deletion.ts'
import { randomToken, sha256Text } from '../src/http.ts'
import { migrate } from '../src/schema.ts'
import worker, { type D1Database, type R2Bucket, type WorkerEnv } from '../worker/worker.ts'
import type { Blobs, Config, Db, SqlValue } from '../src/types.ts'
// @ts-ignore plain JS module
import { openSqlite } from '../node/storage.mjs'
// @ts-ignore plain JS script
import { checkPendingVersionConflicts } from '../../../scripts/check-pending-version-conflicts.mjs'

const ORIGIN = 'https://cc-haha-skin.com'
const AT = '2026-11-26T12:00:00.000Z'
const SAMPLE_WEBP = new Uint8Array(readFileSync(new URL('../../../themes/dawn/background.webp', import.meta.url)))
const temps: string[] = []
const dbs: Array<Db & { close(): void }> = []

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function makePack(over: Partial<ThemeDesign> = {}, id?: string): Promise<Uint8Array> {
  const d: ThemeDesign = {
    mode: 'dark', nh: 250, nc: 0.012, ah: 210, acc: 0.11, radius: 1, overrides: { light: {}, dark: {} },
    background: { fx: 0.5, fy: 0.4, zoom: 1, blur: 4, read: { light: 0.9, dark: 0.8 } },
    name: '并发测试主题', author: 'tester', license: 'cc0', version: '1.0.0', remixOf: null, ...over,
  }
  const files = await buildThemePack(d, { data: SAMPLE_WEBP, ext: 'webp' }, { createdAt: AT, id })
  return writeZip(files)
}

function makeForm(pack: Uint8Array, extra: Record<string, string> = {}) {
  const form = new FormData()
  form.set('pack', new Blob([Buffer.from(pack)], { type: 'application/zip' }), 'theme.zip')
  form.set('sourceNote', 'original artwork for testing')
  form.set('ownsAssets', 'yes')
  form.set('hasPeople', 'no')
  for (const [k, v] of Object.entries(extra)) form.set(k, v)
  return form
}

describe('v0.1.7 Batch 2: account deletion recovery, shared R2 safety & single-pending DB constraints', () => {
  it('Item 6: persists confirmed deletion before remote Firebase delete and recovers idempotently when local D1 batch fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'api-fb-recover-'))
    temps.push(dir)
    const dbPath = join(dir, 'temp.sqlite')
    const raw: Db & { close(): void } = openSqlite(dbPath)
    dbs.push(raw)
    await migrate(raw)

    const seconds = Math.floor(Date.parse(AT) / 1000)
    const uid = 'fb-user-recover-1', email = 'recover@example.com'
    const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
    const jwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'fb-rec-key', alg: 'RS256', use: 'sig' }
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
    const payload = `${enc({ alg: 'RS256', kid: 'fb-rec-key' })}.${enc({ aud: 'rec-project', iss: 'https://securetoken.google.com/rec-project', sub: uid, iat: seconds, auth_time: seconds, exp: seconds + 3600, email, email_verified: true, firebase: { sign_in_provider: 'password' } })}`
    const idToken = `${payload}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(payload))).toString('base64url')}`

    let remoteDeleted = false
    let failLocalDeleteBatch = true
    const fetcher: typeof fetch = async input => {
      const url = String(input)
      if (url.includes('/jwk/')) return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=300' } })
      if (url.includes('accounts:lookup')) return Response.json({ users: remoteDeleted ? [] : [{ localId: uid, email, emailVerified: true, disabled: false, validSince: String(seconds), passwordUpdatedAt: seconds * 1000 }] })
      if (url.includes('accounts:signInWithPassword')) return Response.json({ localId: uid, idToken, refreshToken: 'r', expiresIn: '3600' })
      if (url.includes('accounts:delete')) { remoteDeleted = true; return Response.json({}) }
      throw new Error('Unexpected Firebase call: ' + url)
    }

    const db: Db = {
      ...raw,
      batch: async statements => {
        if (failLocalDeleteBatch && statements.some(s => s.sql.includes('DELETE FROM users WHERE id = ?'))) {
          throw new Error('simulated D1 batch failure after Firebase delete')
        }
        return raw.batch(statements)
      },
    }
    const stored = new Map<string, { data: Uint8Array; contentType: string }>()
    const blobs: Blobs = {
      put: async (k, d, c) => { stored.set(k, { data: new Uint8Array(d), contentType: c }) },
      get: async k => stored.get(k) ?? null,
      delete: async k => { stored.delete(k) },
    }
    const config: Config = {
      adminLogins: [], devLogin: false, secret: 'recover-secret', publicOrigin: ORIGIN,
      firebaseApiKey: 'fb-key', firebaseProjectId: 'rec-project',
    }
    const app = createApp({ db, blobs, fetch: fetcher, now: () => new Date(AT), config })
    await app.fetch(new Request(ORIGIN + '/api/health'))

    await raw.run("INSERT INTO users(id,login,name,role,created_at) VALUES (10,'email-rec','邮箱用户','user',?)", AT)
    await raw.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('firebase',?,10,'email',?,?)", uid, AT, AT)
    await raw.run("INSERT INTO themes(id,owner_id,status,created_at) VALUES ('t-rec-theme',10,'listed',?)", AT)
    const token = randomToken(), tokenHash = await sha256Text(token)
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,10,?,?)', tokenHash, AT, '2027-01-01T00:00:00.000Z')
    await raw.run('INSERT INTO email_auth_sessions(token_hash,user_id,firebase_uid) VALUES (?,10,?)', tokenHash, uid)

    // 1. User initiates DELETE /api/me -> Firebase deletes identity, then local D1 transaction fails with 500.
    const first = await app.fetch(new Request(ORIGIN + '/api/me', {
      method: 'DELETE',
      headers: { origin: ORIGIN, cookie: 'hs_session=' + token, authorization: 'Bearer ' + idToken, 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'email-rec', password: 'secret-user-password' }),
    }), { clientIp: '203.0.113.5' })
    assert.equal(first.status, 500)
    assert.equal(remoteDeleted, true, 'remote Firebase identity was deleted')
    const progress = await raw.get<{ user_id: number; status: string; firebase_uid: string }>('SELECT * FROM account_deletion_jobs WHERE user_id = 10')
    assert.ok(progress && progress.status === 'remote-deleted' && progress.firebase_uid === uid)
    // Verify no password or token is ever stored in account_deletion_jobs.
    const serialized = JSON.stringify(await raw.all('SELECT * FROM account_deletion_jobs'))
    assert.equal(serialized.includes('secret-user-password'), false)
    assert.equal(serialized.includes(idToken), false)

    // 2. D1 recovers. User retries DELETE /api/me WITHOUT password (Firebase can no longer verify session) -> recovers cleanly!
    failLocalDeleteBatch = false
    const retry = await app.fetch(new Request(ORIGIN + '/api/me', {
      method: 'DELETE',
      headers: { origin: ORIGIN, cookie: 'hs_session=' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'email-rec' }),
    }), { clientIp: '203.0.113.5' })
    const retryBody = await retry.json() as { ok: boolean; recovered: boolean; deletedThemes: number }
    assert.equal(retry.status, 200, JSON.stringify(retryBody))
    assert.equal(retryBody.ok, true)
    assert.equal(retryBody.recovered, true)
    assert.equal(retryBody.deletedThemes, 1)
    assert.equal(await raw.get('SELECT id FROM users WHERE id = 10'), null)
    assert.equal(await raw.get("SELECT id FROM themes WHERE id = 't-rec-theme'"), null)
    assert.equal(await raw.get('SELECT user_id FROM account_deletion_jobs WHERE user_id = 10'), null)

    // 3. Direct user-ID recovery helper is also idempotent (second call is a no-op).
    const noop = await resumePendingAccountDeletion({ db: raw, blobs, config }, 10, AT)
    assert.deepEqual(noop, { ok: true, recovered: false, deletedThemes: 0 })
  })

  it('Item 7: preserves shared content-addressed R2 background image when Author B uploads interleaved with Author A deleting account', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    dbs.push(raw)
    await migrate(raw)

    const stored = new Map<string, { data: Uint8Array; contentType: string }>()
    let onAuthorBPicturePut: (() => Promise<void>) | null = null
    const blobs: Blobs = {
      put: async (key, data, contentType) => {
        stored.set(key, { data: new Uint8Array(data), contentType })
        if (key.startsWith('media/') && onAuthorBPicturePut) {
          const hook = onAuthorBPicturePut
          onAuthorBPicturePut = null
          await hook()
        }
      },
      get: async key => stored.get(key) ?? null,
      delete: async key => { stored.delete(key) },
    }
    const config: Config = { adminLogins: ['admin'], devLogin: false, secret: 'shared-r2-secret', publicOrigin: ORIGIN }
    const app = createApp({ db: raw, blobs, config, now: () => new Date(AT) })
    await app.fetch(new Request(ORIGIN + '/api/health'))

    const mkUser = async (id: number, login: string, role = 'user') => {
      await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (?,?,?,?,?)', id, login, login, role, AT)
      const tok = randomToken()
      await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), id, AT, '2027-01-01T00:00:00.000Z')
      return 'hs_session=' + tok
    }
    const cookieA = await mkUser(1, 'author-a')
    const cookieB = await mkUser(2, 'author-b')
    const adminCookie = await mkUser(3, 'admin', 'admin')

    // Author A uploads a theme with SAMPLE_WEBP background.
    const packA = await makePack({ name: 'A 的背景主题', version: '1.0.0' })
    const subA = await app.fetch(new Request(ORIGIN + '/api/submissions', {
      method: 'POST', headers: { origin: ORIGIN, cookie: cookieA }, body: makeForm(packA),
    }))
    assert.equal(subA.status, 201)
    const picKeyA = (await raw.get<{ picture_key: string }>('SELECT picture_key FROM versions LIMIT 1'))!.picture_key
    assert.ok(picKeyA && picKeyA.startsWith('media/'))

    // Interleave: Author B begins uploading a different theme sharing the EXACT same background image;
    // right after Author B writes `media/<sha>.webp` to R2 (BEFORE Author B inserts into `versions`!),
    // Author A executes DELETE /api/me to completion!
    let deleteAResponse: Response | null = null
    onAuthorBPicturePut = async () => {
      deleteAResponse = await app.fetch(new Request(ORIGIN + '/api/me', {
        method: 'DELETE',
        headers: { origin: ORIGIN, cookie: cookieA, 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: 'author-a' }),
      }))
    }
    const packB = await makePack({ name: 'B 的同背景主题', version: '1.0.0', ah: 120 })
    const subB = await app.fetch(new Request(ORIGIN + '/api/submissions', {
      method: 'POST', headers: { origin: ORIGIN, cookie: cookieB }, body: makeForm(packB),
    }))
    const subBBody = await subB.json() as { themeId: string }
    assert.equal(subB.status, 201, JSON.stringify(subBBody))
    assert.equal(deleteAResponse?.status, 200)
    assert.equal(stored.has(picKeyA), true, 'R2 blob must not be deleted during interleaved account deletion')

    // Approve Author B's theme and verify the shared background image is publicly readable via GET /api/media/<key>!
    const verB = (await raw.get<{ id: number }>('SELECT id FROM versions WHERE theme_id = ?', subBBody.themeId))!
    assert.equal((await app.fetch(new Request(`${ORIGIN}/api/admin/versions/${verB.id}/decision`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    }))).status, 200)

    const mediaPath = '/api/media/' + picKeyA.slice('media/'.length)
    const imgRes = await app.fetch(new Request(ORIGIN + mediaPath))
    assert.equal(imgRes.status, 200, 'surviving author image must remain readable after interleaved account deletion')
    assert.deepEqual(new Uint8Array(await imgRes.arrayBuffer()), SAMPLE_WEBP)

    // Even after the GC grace window elapses and sweepDeferredBlobs runs, Author B's shared image stays intact!
    const afterGrace = new Date(Date.parse(AT) + DEFAULT_BLOB_GC_GRACE_MS + 1000).toISOString()
    const sweep = await sweepDeferredBlobs({ db: raw, blobs, config }, afterGrace)
    assert.equal(stored.has(picKeyA), true, 'deferred GC must retain image referenced by Author B')
    const imgAfterSweep = await app.fetch(new Request(ORIGIN + mediaPath))
    assert.equal(imgAfterSweep.status, 200)
    assert.ok(sweep.checked >= 1)
  })

  it('Item 8: enforces single-pending-per-theme DB constraint (409), blocks version pointer regression, and validates read-only check & migration on a temp DB', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    dbs.push(raw)
    await migrate(raw)
    const stored = new Map<string, { data: Uint8Array; contentType: string }>()
    const blobs: Blobs = {
      put: async (k, d, c) => { stored.set(k, { data: new Uint8Array(d), contentType: c }) },
      get: async k => stored.get(k) ?? null,
      delete: async k => { stored.delete(k) },
    }
    const config: Config = { adminLogins: ['admin'], devLogin: false, secret: 'pending-secret', publicOrigin: ORIGIN }
    const app = createApp({ db: raw, blobs, config, now: () => new Date(AT) })
    await app.fetch(new Request(ORIGIN + '/api/health'))

    const mkUser = async (id: number, login: string, role = 'user') => {
      await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (?,?,?,?,?)', id, login, login, role, AT)
      const tok = randomToken()
      await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), id, AT, '2027-01-01T00:00:00.000Z')
      return 'hs_session=' + tok
    }
    const authorCookie = await mkUser(1, 'author')
    const adminCookie = await mkUser(2, 'admin', 'admin')

    // Create theme v1.0.0 and approve it.
    const pack1 = await makePack({ name: '版本锁主题', version: '1.0.0' })
    const s1 = await app.fetch(new Request(ORIGIN + '/api/submissions', { method: 'POST', headers: { origin: ORIGIN, cookie: authorCookie }, body: makeForm(pack1) }))
    assert.equal(s1.status, 201)
    const { themeId } = await s1.json() as { themeId: string }
    const v1 = (await raw.get<{ id: number }>('SELECT id FROM versions WHERE theme_id = ? AND version = ?', themeId, '1.0.0'))!
    const approve1 = await app.fetch(new Request(`${ORIGIN}/api/admin/versions/${v1.id}/decision`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    }))
    assert.equal(approve1.status, 200)

    // Race two concurrent submissions (1.1.0 and 1.2.0) for the same theme so both pass the pre-check before INSERT!
    const pack11 = await makePack({ name: '版本锁主题', version: '1.1.0', ah: 100 })
    const pack12 = await makePack({ name: '版本锁主题', version: '1.2.0', ah: 140 })
    const [rA, rB] = await Promise.all([
      app.fetch(new Request(ORIGIN + '/api/submissions', { method: 'POST', headers: { origin: ORIGIN, cookie: authorCookie }, body: makeForm(pack11, { themeId }) })),
      app.fetch(new Request(ORIGIN + '/api/submissions', { method: 'POST', headers: { origin: ORIGIN, cookie: authorCookie }, body: makeForm(pack12, { themeId }) })),
    ])
    const statuses = [rA.status, rB.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [201, 409], 'concurrent submissions must allow exactly one pending and return 409 for the other')
    const pendingCount = (await raw.get<{ n: number }>("SELECT COUNT(*) AS n FROM versions WHERE theme_id = ? AND status = 'pending'", themeId))!.n
    assert.equal(pendingCount, 1)

    // Verify DB-level unique partial index rejects a direct second pending INSERT too.
    await assert.rejects(
      raw.run(`INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
               VALUES (?,'9.9.9','pending','Dup','cc0','src','packs/x.zip','sha-dup',10,NULL,'{}','[]',?)`, themeId, AT),
      /UNIQUE constraint failed/,
    )

    // Verify approval cannot regress public version pointer (both API check & DB trigger!).
    // Approve the currently pending 1.x version -> becomes current.
    const pendingRow = (await raw.get<{ id: number; version: string }>("SELECT id, version FROM versions WHERE theme_id = ? AND status = 'pending'", themeId))!
    assert.equal((await app.fetch(new Request(`${ORIGIN}/api/admin/versions/${pendingRow.id}/decision`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    }))).status, 200)
    const curBefore = (await raw.get<{ current_version_id: number }>('SELECT current_version_id FROM themes WHERE id = ?', themeId))!.current_version_id
    assert.equal(curBefore, pendingRow.id)

    // Simulate legacy older pending version (0.9.0 with smaller SemVer, and also smaller id via trigger test).
    await raw.run(`INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
                   VALUES (?,'0.9.0','pending','Old','cc0','src','packs/old.zip','sha-old',10,NULL,'{}','[]',?)`, themeId, AT)
    const oldPending = (await raw.get<{ id: number }>("SELECT id FROM versions WHERE theme_id = ? AND version = '0.9.0'", themeId))!
    const regressRes = await app.fetch(new Request(`${ORIGIN}/api/admin/versions/${oldPending.id}/decision`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    }))
    assert.equal(regressRes.status, 409, 'API approval must refuse regressing public version pointer')
    assert.equal((await raw.get<{ current_version_id: number }>('SELECT current_version_id FROM themes WHERE id = ?', themeId))!.current_version_id, curBefore)

    // Test read-only conflict checker + reviewable migration SQL on an isolated temporary legacy SQLite DB.
    const dir = mkdtempSync(join(tmpdir(), 'api-mig-temp-'))
    temps.push(dir)
    const legacyDbPath = join(dir, 'legacy.sqlite')
    const legacySql = new DatabaseSync(legacyDbPath)
    try {
      legacySql.exec(`
        CREATE TABLE users (id INTEGER PRIMARY KEY, login TEXT NOT NULL);
        CREATE TABLE themes (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'unlisted', current_version_id INTEGER, removed_reason TEXT, removed_at TEXT, created_at TEXT NOT NULL);
        CREATE TABLE versions (id INTEGER PRIMARY KEY, theme_id TEXT NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', license TEXT NOT NULL, source_note TEXT NOT NULL, has_people INTEGER NOT NULL DEFAULT 0, people_note TEXT NOT NULL DEFAULT '', remix_of TEXT, pack_key TEXT NOT NULL, pack_sha256 TEXT NOT NULL, pack_bytes INTEGER NOT NULL, picture_key TEXT, summary TEXT NOT NULL, checks TEXT NOT NULL, submitted_at TEXT NOT NULL, reviewed_at TEXT, reviewer_id INTEGER, review_reason TEXT, UNIQUE(theme_id, version));
        CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_id INTEGER, actor_login TEXT, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
        INSERT INTO users(id,login) VALUES (1,'admin');
        INSERT INTO themes(id,owner_id,status,current_version_id,created_at) VALUES ('t-leg',1,'listed',2,'2026-11-01T00:00:00Z');
        INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at) VALUES
          (1,'t-leg','1.0.0','pending','OldPending','cc0','s','packs/1.zip','h1',1,'{}','[]','2026-11-01T00:00:00Z'),
          (2,'t-leg','2.0.0','approved','LiveV2','cc0','s','packs/2.zip','h2',1,'{}','[]','2026-11-02T00:00:00Z'),
          (3,'t-leg','2.1.0','pending','NewPending','cc0','s','packs/3.zip','h3',1,'{}','[]','2026-11-03T00:00:00Z');
      `)
    } finally {
      legacySql.close()
    }

    // 1. Read-only checker detects both the duplicate pending rows AND the regressive pending row without writing.
    const conflictReport = checkPendingVersionConflicts(legacyDbPath)
    assert.equal(conflictReport.ok, false)
    assert.equal(conflictReport.multiPending.length, 1)
    assert.equal(conflictReport.multiPending[0].theme_id, 't-leg')
    assert.equal(conflictReport.regressivePending.length, 1)
    assert.equal(conflictReport.regressivePending[0].pending_version_id, 1)

    // 2. Resolve duplicate pending row (withdraw older id=1), re-run read-only check -> clean, then apply migration SQL.
    const migSql = readFileSync(new URL('../migrations/2026-11-27-single-pending-version.sql', import.meta.url), 'utf8')
    const migrateDb = new DatabaseSync(legacyDbPath)
    try {
      migrateDb.exec("UPDATE versions SET status='withdrawn' WHERE id = 1")
      assert.equal(checkPendingVersionConflicts(legacyDbPath).ok, true)
      migrateDb.exec(migSql)
      // Verify trigger on migrated temp DB does NOT regress current_version_id even if direct SQL approves an older id!
      migrateDb.exec("UPDATE versions SET status='pending' WHERE id = 1 AND NOT EXISTS (SELECT 1 FROM versions WHERE theme_id='t-leg' AND status='pending')")
      // Withdraw id=3 first so id=1 can be tested against trigger directly.
      migrateDb.exec("UPDATE versions SET status='withdrawn' WHERE id = 3")
      migrateDb.exec("UPDATE versions SET status='pending' WHERE id = 1")
      migrateDb.exec("UPDATE versions SET status='approved', reviewed_at='2026-11-26T00:00:00Z', reviewer_id=1 WHERE id = 1")
      const cur = migrateDb.prepare("SELECT current_version_id FROM themes WHERE id='t-leg'").get() as { current_version_id: number }
      assert.equal(cur.current_version_id, 2, 'migrated trigger must never regress current_version_id from 2 back to 1')
    } finally {
      migrateDb.close()
    }
  })

  it('v0.1.8 P1/P2: worker.scheduled() drains pending deletions, prunes expired leases, sweeps deferred blobs under D1 budget (preserving summary refs), and GET /api/me exposes pendingDeletion', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    dbs.push(raw)
    await migrate(raw)
    const stored = new Map<string, { data: Uint8Array; contentType: string }>()
    const blobs: Blobs = {
      put: async (k, d, c) => { stored.set(k, { data: new Uint8Array(d), contentType: c }) },
      get: async k => stored.get(k) ?? null,
      delete: async k => { stored.delete(k) },
    }

    // 1. Seed a half-deleted email account (remote Firebase already deleted, local D1 still has user + session + job).
    const config: Config = { adminLogins: [], devLogin: false, secret: 'cron-secret', publicOrigin: ORIGIN, firebaseApiKey: 'fb-key', firebaseProjectId: 'demo-proj' }
    const app = createApp({ db: raw, blobs, config, now: () => new Date(AT) })
    await app.fetch(new Request(ORIGIN + '/api/health'))
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (?,?,?,?,?)', 30, 'halfgone', 'HalfGone', 'user', AT)
    const tok = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), 30, AT, '2027-01-01T00:00:00.000Z')
    await raw.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('firebase','fb-uid-30',30,'halfgone@example.com',?,?)", AT, AT)
    await recordAccountDeletionProgress(raw, 30, 'fb-uid-30', 'remote-deleted', AT)

    // GET /api/me must surface pendingDeletion recovery metadata without requiring a live Firebase session.
    const meRes = await app.fetch(new Request(ORIGIN + '/api/me', { headers: { cookie: 'hs_session=' + tok } }))
    assert.equal(meRes.status, 200)
    const meJson = await meRes.json() as { user: unknown; pendingDeletion?: { login: string } }
    assert.equal(meJson.user, null)
    assert.deepEqual(meJson.pendingDeletion, { login: 'halfgone' })

    // 2. Seed another active author referencing a sticker ONLY inside versions.summary, plus unreferenced deferred blobs and expired/active leases.
    const stickerKey = `media/${'a'.repeat(64)}.png`
    const orphanPackKey = `packs/${'b'.repeat(64)}.zip`
    const orphanMediaKey = `media/${'c'.repeat(64)}.webp`
    const leasedMediaKey = `media/${'d'.repeat(64)}.webp`
    for (const k of [stickerKey, orphanPackKey, orphanMediaKey, leasedMediaKey]) {
      stored.set(k, { data: new Uint8Array([1, 2, 3]), contentType: 'application/octet-stream' })
    }
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (?,?,?,?,?)', 31, 'keeper', 'Keeper', 'user', AT)
    await raw.run("INSERT INTO themes(id,owner_id,status,created_at) VALUES ('t-keep',31,'listed',?)", AT)
    await raw.run(
      `INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
       VALUES (50,'t-keep','1.0.0','approved','Keep','cc0','s','packs/${'e'.repeat(64)}.zip','he',10,NULL,?,'[]',?)`,
      JSON.stringify({ stickers: [{ key: stickerKey }] }), AT,
    )
    const past = '2026-11-25T00:00:00.000Z'
    const future = '2026-11-28T00:00:00.000Z'
    for (const k of [stickerKey, orphanPackKey, orphanMediaKey, leasedMediaKey]) {
      await raw.run("INSERT INTO blob_gc_deferred(blob_key,reason,deferred_at,not_before) VALUES (?,'account-delete',?,?)", k, past, past)
    }
    await raw.run("INSERT INTO blob_upload_leases(blob_key,lease_id,user_id,created_at,expires_at) VALUES (?,'lease-expired',31,?,?)", orphanMediaKey, past, past)
    await raw.run("INSERT INTO blob_upload_leases(blob_key,lease_id,user_id,created_at,expires_at) VALUES (?,'lease-active',31,?,?)", leasedMediaKey, AT, future)

    // Wrap raw DB with a D1 query/binding budget monitor and wrap as D1Database for worker.scheduled().
    let queries = 0
    let maxParams = 0
    const countQuery = (sql: string, params: SqlValue[]) => {
      queries++
      if (params.length > maxParams) maxParams = params.length
      assert.ok(!/^SELECT pack_key, picture_key, summary FROM versions$/i.test(sql.trim()), 'sweep must never full-scan versions table')
    }
    const fakeD1: D1Database = {
      prepare(sql: string) {
        let bound: SqlValue[] = []
        const stmtObj = {
          bind(...vals: SqlValue[]) { bound = vals; return stmtObj },
          async first<T>() { countQuery(sql, bound); return raw.get<T>(sql, ...bound) },
          async all<T>() { countQuery(sql, bound); return { results: await raw.all<T>(sql, ...bound) } },
          async run() { countQuery(sql, bound); const r = await raw.run(sql, ...bound); return { meta: { changes: r.changes } } },
          _sql: sql,
          _bound: () => bound,
        }
        return stmtObj
      },
      async batch(stmts: Array<{ _sql?: string; _bound?: () => SqlValue[] }>) {
        const list = stmts.map(s => {
          const p = s._bound?.() ?? []
          countQuery(s._sql ?? '', p)
          return { sql: s._sql ?? '', params: p }
        })
        await raw.batch(list)
        return []
      },
    }
    const fakeR2: R2Bucket = {
      async put(k, v, o) { stored.set(k, { data: new Uint8Array(v), contentType: o?.httpMetadata?.contentType ?? 'application/octet-stream' }) },
      async get(k) { const x = stored.get(k); return x ? { arrayBuffer: async () => x.data.buffer.slice(x.data.byteOffset, x.data.byteOffset + x.data.byteLength), httpMetadata: { contentType: x.contentType } } : null },
      async delete(k) { stored.delete(k) },
    }
    const wEnv: WorkerEnv = {
      DB: fakeD1,
      PACKS: fakeR2,
      ASSETS: { fetch: async () => new Response('ok') },
      SECRET: 'cron-secret-012345678901234567890',
      PUBLIC_ORIGIN: ORIGIN,
    }
    // Reset query counter after schema migration check inside scheduled; measure maintenance budget cleanly.
    const maintenanceReport = await runScheduledMaintenance({ db: {
      get: (sql, ...p) => { countQuery(sql, p); return raw.get(sql, ...p) },
      all: (sql, ...p) => { countQuery(sql, p); return raw.all(sql, ...p) },
      run: (sql, ...p) => { countQuery(sql, p); return raw.run(sql, ...p) },
      batch: async stmts => { for (const s of stmts) countQuery(s.sql, s.params); return raw.batch(stmts) },
    }, blobs, config }, AT)
    assert.equal(maintenanceReport.drainedDeletions.processed, 1, 'half-deleted account drained cleanly')
    assert.equal(maintenanceReport.prunedLeases, 1, 'expired upload lease pruned')
    assert.equal(maintenanceReport.sweptBlobs.checked, 4)
    assert.equal(maintenanceReport.sweptBlobs.deleted, 2, 'only truly unreferenced orphan pack + orphan media deleted')
    assert.equal(maintenanceReport.sweptBlobs.retained, 2, 'summary-referenced sticker and actively leased media retained')
    assert.ok(queries <= 50, `maintenance queries (${queries}) must stay <= 50`)
    assert.ok(maxParams <= 100, `max bind params (${maxParams}) must stay <= 100`)
    assert.ok(stored.has(stickerKey), 'sticker referenced only in versions.summary must survive sweep')
    assert.ok(stored.has(leasedMediaKey), 'actively leased media must survive sweep')
    assert.ok(!stored.has(orphanPackKey), 'unreferenced orphan pack deleted')
    assert.ok(!stored.has(orphanMediaKey), 'unreferenced orphan media deleted')
    assert.equal(await raw.get('SELECT id FROM users WHERE id = 30'), null, 'half-deleted user removed')

    // Also verify worker.scheduled() entrypoint itself runs cleanly and calls ctx.waitUntil.
    let waited: Promise<unknown> | null = null
    const schedRes = await worker.scheduled({ scheduledTime: Date.parse(AT), cron: '0 3 * * *' }, wEnv, { waitUntil(p) { waited = p } })
    assert.ok(waited !== null, 'worker.scheduled registers promise with ctx.waitUntil')
    await waited
    assert.equal(schedRes.drainedDeletions.processed, 0)
    assert.equal(schedRes.sweptBlobs.checked, 0)
  })
})
