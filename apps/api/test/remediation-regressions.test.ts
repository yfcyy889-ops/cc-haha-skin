// Dedicated regression suite for Backend API, D1/R2, Auth, Security Headers, Node Server,
// Worker Cold-Start Budget, and Personal Data Export remediations (B1-B6).
import { strict as assert } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, it } from 'node:test'
import { buildThemePack, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { createApp, MAX_UPLOAD_BYTES, sanitizeErrorForLog } from '../src/app.ts'
import {
  DEFAULT_BLOB_GC_GRACE_MS,
  SWEEP_LEASE_MS,
  deleteLocalAccount,
  drainPendingAccountDeletions,
  recordAccountDeletionProgress,
  resumePendingAccountDeletion,
  runScheduledMaintenance,
  sweepDeferredBlobs,
} from '../src/account-deletion.ts'
import { assertSameOrigin, isLocalHost, randomToken, readJson, sha256Text } from '../src/http.ts'
import { migrate, SCHEMA_VERSION, versionRank } from '../src/schema.ts'
import { AUTH_SCHEMA, createAuthService } from '../src/auth-service.ts'
import { REVIEW_SETTINGS_SCHEMA } from '../src/review-settings.ts'
import { createFirebaseAuth } from '../src/firebase-auth.ts'
import { exchangeAuthorizationCode } from '../src/auth-providers.ts'
import worker, { d1, r2, type D1Database, type R2Bucket, type WorkerEnv } from '../worker/worker.ts'
import type { Blobs, Config, Db, SqlValue, Statement } from '../src/types.ts'
// @ts-ignore plain JS module
import { openSqlite } from '../node/storage.mjs'
// @ts-ignore plain JS module
import { extractClientIp, readSettings, start as startNodeServer } from '../node/server.mjs'
// @ts-ignore plain JS module
import { headersFile, SECURITY_HEADERS } from '../security-headers.mjs'

const ORIGIN = 'https://cc-haha-skin.com'
const AT = '2026-11-28T12:00:00.000Z'
const SAMPLE_WEBP = new Uint8Array(readFileSync(new URL('../../../themes/dawn/background.webp', import.meta.url)))
const SAMPLE_PNG = new Uint8Array(readFileSync(new URL('../../../themes/ink/pet.png', import.meta.url)))
const SAMPLE_B64 = Buffer.from(SAMPLE_WEBP).toString('base64')

const openDbs: Array<Db & { close(): void }> = []
const tempDirs: string[] = []
const servers: Array<{ close(): Promise<void> }> = []

afterEach(async () => {
  for (const s of servers.splice(0)) await s.close()
  for (const db of openDbs.splice(0)) db.close()
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function makeMemoryBlobs() {
  const map = new Map<string, { data: Uint8Array; contentType: string }>()
  let getCalls = 0
  const blobs: Blobs = {
    put: async (k, d, c) => { map.set(k, { data: new Uint8Array(d), contentType: c }) },
    get: async k => { getCalls++; return map.get(k) ?? null },
    delete: async k => { map.delete(k) },
  }
  return { blobs, map, getCalls: () => getCalls, resetGetCalls: () => { getCalls = 0 } }
}

async function makePack(over: Partial<ThemeDesign> = {}, opts: { pet?: boolean; picture?: boolean } = {}) {
  const d: ThemeDesign = {
    mode: 'dark', nh: 250, nc: 0.012, ah: 210, acc: 0.11, radius: 1, overrides: { light: {}, dark: {} },
    background: opts.picture === false ? null : { fx: 0.5, fy: 0.4, zoom: 1, blur: 4, read: { light: 0.9, dark: 0.8 } },
    name: '测试主题', author: 'tester', license: 'cc0', version: '1.0.0', remixOf: null,
    ...over,
  }
  const files = await buildThemePack(
    d,
    opts.picture === false ? null : { data: SAMPLE_WEBP, ext: 'webp' },
    { createdAt: AT, ...(opts.pet ? { pet: { data: SAMPLE_PNG } } : {}) },
  )
  return writeZip(files)
}

function makeForm(pack: Uint8Array, extra: Record<string, string> = {}) {
  const form = new FormData()
  form.set('pack', new Blob([Buffer.from(pack)], { type: 'application/zip' }), 'theme.zip')
  form.set('sourceNote', 'original artwork')
  form.set('ownsAssets', 'yes')
  form.set('hasPeople', 'no')
  for (const [k, v] of Object.entries(extra)) form.set(k, v)
  return form
}

describe('B1-B6 Backend Remediation Regressions', () => {
  it('B1: structured version_media blocks pet.description authorization & GC bypass and backfills cleanly via migration SQL', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs, map } = makeMemoryBlobs()
    const config: Config = { adminLogins: ['admin'], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN }
    const app = createApp({ db: raw, blobs, config, now: () => new Date(AT) })

    const mkUser = async (id: number, login: string, role = 'user') => {
      await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (?,?,?,?,?)', id, login, login, role, AT)
      const tok = randomToken()
      await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), id, AT, '2027-01-01T00:00:00.000Z')
      return 'hs_session=' + tok
    }
    const aliceCookie = await mkUser(1, 'alice')
    const bobCookie = await mkUser(2, 'bob')
    const adminCookie = await mkUser(3, 'admin', 'admin')

    // Alice submits an UNPUBLISHED private theme with background SAMPLE_WEBP.
    const packA = await makePack({ name: 'Alice Private' })
    const subA = await app.fetch(new Request(ORIGIN + '/api/submissions', {
      method: 'POST', headers: { origin: ORIGIN, cookie: aliceCookie }, body: makeForm(packA),
    }))
    assert.equal(subA.status, 201)
    const privKey = (await raw.get<{ picture_key: string }>('SELECT picture_key FROM versions LIMIT 1'))!.picture_key
    assert.ok(privKey.startsWith('media/'))
    const privSlug = privKey.slice('media/'.length)

    // Bob submits a PUBLIC approved theme whose pet.description embeds `"media/<alice-sha>.webp"`.
    const packB = await makePack(
      { name: 'Bob Public', ah: 120, pet: { name: 'Spy', description: `quoted "${privKey}"`, ext: 'png' } },
      { pet: true, picture: false },
    )
    const subB = await app.fetch(new Request(ORIGIN + '/api/submissions', {
      method: 'POST', headers: { origin: ORIGIN, cookie: bobCookie }, body: makeForm(packB),
    }))
    assert.equal(subB.status, 201)
    const { themeId: bobThemeId } = await subB.json() as { themeId: string }
    const bobVer = (await raw.get<{ id: number }>('SELECT id FROM versions WHERE theme_id = ?', bobThemeId))!
    assert.equal((await app.fetch(new Request(`${ORIGIN}/api/admin/versions/${bobVer.id}/decision`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    }))).status, 200)

    // Anonymous user MUST NOT read Alice's unpublished picture via Bob's pet.description!
    assert.equal((await app.fetch(new Request(`${ORIGIN}/api/media/${privSlug}`))).status, 404)

    // Delete Alice's account; after grace window, sweepDeferredBlobs MUST delete Alice's unreferenced picture
    // even though Bob's pet.description still quotes `"media/<alice-sha>.webp"`!
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/me', {
      method: 'DELETE', headers: { origin: ORIGIN, cookie: aliceCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'alice' }),
    }))).status, 200)
    const afterGrace = new Date(Date.parse(AT) + DEFAULT_BLOB_GC_GRACE_MS + 1000).toISOString()
    const sweep = await sweepDeferredBlobs({ db: raw, blobs, config }, afterGrace)
    assert.equal(map.has(privKey), false, 'pet.description must not block GC of unreferenced media')
    assert.ok(sweep.deleted >= 1)

    // Verify 2026-11-28-version-media-and-rank.sql migration runs cleanly on a legacy pre-rank DB and ignores pet.description.
    const leg = new DatabaseSync(':memory:')
    const realKey = `media/${'1'.repeat(64)}.png`
    const poisonKey = `media/${'2'.repeat(64)}.webp`
    try {
      leg.exec(`
        CREATE TABLE users (id INTEGER PRIMARY KEY, login TEXT NOT NULL);
        CREATE TABLE themes (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'unlisted', current_version_id INTEGER, removed_reason TEXT, removed_at TEXT, created_at TEXT NOT NULL);
        CREATE TABLE versions (id INTEGER PRIMARY KEY, theme_id TEXT NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', license TEXT NOT NULL, source_note TEXT NOT NULL, has_people INTEGER NOT NULL DEFAULT 0, people_note TEXT NOT NULL DEFAULT '', remix_of TEXT, pack_key TEXT NOT NULL, pack_sha256 TEXT NOT NULL, pack_bytes INTEGER NOT NULL, picture_key TEXT, summary TEXT NOT NULL, checks TEXT NOT NULL, submitted_at TEXT NOT NULL, reviewed_at TEXT, reviewer_id INTEGER, review_reason TEXT, UNIQUE(theme_id, version));
        CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_id INTEGER, actor_login TEXT, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
        INSERT INTO users(id,login) VALUES (1,'u');
        INSERT INTO themes(id,owner_id,status,current_version_id,created_at) VALUES ('t1',1,'listed',1,'2026-11-01T00:00:00Z');
        INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
        VALUES (1,'t1','2.3.4','approved','T','cc0','s','packs/x.zip','h',1,NULL,'{"pet":{"key":"${realKey}","description":"quoted ${poisonKey}"}}','[]','2026-11-01T00:00:00Z');
      `)
      const migSql = readFileSync(new URL('../migrations/2026-11-28-version-media-and-rank.sql', import.meta.url), 'utf8')
      leg.exec(migSql)
      const vmRows = leg.prepare('SELECT version_id, media_key FROM version_media').all() as Array<{ version_id: number; media_key: string }>
      assert.deepEqual(vmRows.map(r => r.media_key), [realKey])
      const rankRow = leg.prepare('SELECT version_rank FROM versions WHERE id = 1').get() as { version_rank: number }
      assert.equal(rankRow.version_rank, versionRank('2.3.4'))
    } finally {
      leg.close()
    }
  })

  it('B2: ignores confirmed-only account deletion jobs, guards pendingDeletionSessionUser, and runs owned-theme cleanup unconditionally', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs } = makeMemoryBlobs()
    const config: Config = { adminLogins: [], devLogin: true, secret: 's'.repeat(32), publicOrigin: ORIGIN }
    const auth = createAuthService({ db: raw, config, now: () => new Date(AT) })

    await raw.run('INSERT INTO users(id,login,name,role,dev,created_at) VALUES (10,?,?,?,?,?)', 'u-conf', 'Conf', 'user', 0, AT)
    const tok = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), 10, AT, '2027-01-01T00:00:00.000Z')
    await recordAccountDeletionProgress(raw, 10, 'fb-10', 'confirmed', AT)

    // status='confirmed' MUST NOT be drained, resumed, or exposed via pendingDeletionSessionUser.
    assert.deepEqual(await drainPendingAccountDeletions({ db: raw, blobs, config }, AT), { processed: 0, deletedThemes: 0 })
    assert.deepEqual(await resumePendingAccountDeletion({ db: raw, blobs, config }, 10, AT), { ok: true, recovered: false, deletedThemes: 0 })
    assert.equal(await auth.pendingDeletionSessionUser(new Request(ORIGIN + '/api/me', { headers: { cookie: 'hs_session=' + tok } })), null)
    assert.ok(await raw.get('SELECT id FROM users WHERE id = 10'))

    // Once status='remote-deleted', banned users are rejected even if a session exists; unbanned user succeeds.
    await recordAccountDeletionProgress(raw, 10, 'fb-10', 'remote-deleted', AT)
    await raw.run('INSERT INTO user_bans(user_id,banned,reason,banned_at,updated_at) VALUES (10,1,?,?,?)', 'banned', AT, AT)
    // Re-insert session directly to prove pendingDeletionSessionUser checks user_bans independently of session revocation trigger.
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), 10, AT, '2027-01-01T00:00:00.000Z')
    assert.equal(await auth.pendingDeletionSessionUser(new Request(ORIGIN + '/api/me', { headers: { cookie: 'hs_session=' + tok } })), null)
    await raw.run('UPDATE user_bans SET banned = 0 WHERE user_id = 10')
    assert.equal((await auth.pendingDeletionSessionUser(new Request(ORIGIN + '/api/me', { headers: { cookie: 'hs_session=' + tok } })))?.id, 10)

    // Unconditional cleanup: even if assets.themes was 0 (mid-flight theme inserted after initial asset read), deleteLocalAccount deletes it!
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (20,?,?,?,?)', 'midflight', 'Mid', 'user', AT)
    await raw.run("INSERT INTO themes(id,owner_id,status,created_at) VALUES ('t-mid',20,'listed',?)", AT)
    await deleteLocalAccount({ db: raw, blobs, config }, 20, AT, { themes: 0, files: [], aiImageKeys: [] })
    assert.equal(await raw.get("SELECT id FROM themes WHERE id = 't-mid'"), null)
    assert.equal(await raw.get('SELECT id FROM users WHERE id = 20'), null)
  })

  it('B3: sweepDeferredBlobs atomically guards R2 delete against concurrent refs/re-deferrals and submit() rolls back partial blobs.put failures', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs, map } = makeMemoryBlobs()
    const config: Config = { adminLogins: [], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN }

    // 1. Atomic conditional GC: simulate a concurrent re-deferral bumping not_before into the future right before DELETE!
    const key = `media/${'9'.repeat(64)}.webp`
    map.set(key, { data: SAMPLE_WEBP, contentType: 'image/webp' })
    const past = '2026-11-25T00:00:00.000Z'
    const future = '2026-11-30T00:00:00.000Z'
    await raw.run("INSERT INTO blob_gc_deferred(blob_key,reason,deferred_at,not_before) VALUES (?,'account-delete',?,?)", key, past, past)
    let racedOnce = false
    const racingDb: Db = {
      ...raw,
      run: async (sql, ...params) => {
        if (!racedOnce && sql.includes('UPDATE blob_gc_deferred') && sql.includes('NOT EXISTS')) {
          racedOnce = true
          await raw.run('UPDATE blob_gc_deferred SET not_before = ? WHERE blob_key = ?', future, key)
        }
        return raw.run(sql, ...params)
      },
    }
    const sweepRes = await sweepDeferredBlobs({ db: racingDb, blobs, config }, AT)
    assert.equal(sweepRes.deleted, 0)
    assert.equal(sweepRes.retained, 1)
    assert.equal(map.has(key), true, 'raced R2 blob must NOT be deleted')
    const stillDeferred = await raw.get<{ not_before: string }>('SELECT not_before FROM blob_gc_deferred WHERE blob_key = ?', key)
    assert.equal(stillDeferred?.not_before, future, 'concurrent re-deferral must NOT be wiped')

    // 2. submit() blobs.put partial failure rolls back lease and defers written keys to blob_gc_deferred!
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (1,?,?,?,?)', 'uploader', 'U', 'user', AT)
    const tok = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), 1, AT, '2027-01-01T00:00:00.000Z')
    let puts = 0
    const failingBlobs: Blobs = {
      ...blobs,
      put: async (k, d, c) => {
        puts++
        if (puts === 2) throw new Error('simulated R2 partial failure on picture put')
        await blobs.put(k, d, c)
      },
    }
    const app = createApp({ db: raw, blobs: failingBlobs, config, now: () => new Date(AT) })
    const pack = await makePack({ name: 'PartialFail' })
    const res = await app.fetch(new Request(ORIGIN + '/api/submissions', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok }, body: makeForm(pack),
    }))
    assert.equal(res.status, 500)
    assert.equal((await raw.get<{ n: number }>('SELECT COUNT(*) AS n FROM blob_upload_leases'))!.n, 0, 'upload leases cleaned up on blobs.put failure')
    const deferred = await raw.all<{ blob_key: string; reason: string }>("SELECT blob_key, reason FROM blob_gc_deferred WHERE reason = 'submit-rollback'")
    assert.ok(deferred.length >= 1, 'written R2 keys deferred for GC on blobs.put failure')
  })

  it('B5: enforces streaming caps on JSON/multipart/upstream auth & AI, tightens AI local origin, rate-limits AI poll, and persists AI daily quota across account deletion', async () => {
    // 1. Streaming readJson rejects chunked oversized UTF-8 payload without Content-Length.
    const bigStream = new ReadableStream<Uint8Array>({
      start(c) {
        const chunk = new TextEncoder().encode('{"x":"' + '中'.repeat(1000) + '"}')
        c.enqueue(chunk)
        c.close()
      },
    })
    const streamReq = new Request(ORIGIN + '/api/test', {
      method: 'POST',
      body: bigStream,
      // @ts-expect-error undici duplex
      duplex: 'half',
    })
    await assert.rejects(readJson(streamReq, 1024), { status: 413, code: 'too-large' })

    // 2. Streaming multipart cap in submit() rejects oversized chunked upload without Content-Length.
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs, map } = makeMemoryBlobs()
    let aiMode: 'ok' | 'wrong-port' | 'huge-json' = 'ok'
    const aiFetch: typeof fetch = async input => {
      const u = String(input)
      if (u.endsWith('/images/generations')) {
        if (aiMode === 'wrong-port') {
          return Response.json({ data: [{ url: 'http://127.0.0.1:9999/files/x.webp' }] })
        }
        if (aiMode === 'huge-json') {
          return new Response('x'.repeat(10), { status: 200, headers: { 'content-length': String(30 * 1024 * 1024) } })
        }
        return Response.json({ data: [{ b64_json: SAMPLE_B64 }] })
      }
      throw new Error('Unexpected fetch: ' + u)
    }
    const config: Config = {
      adminLogins: [], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN, allowLocalAiHttp: true,
      aiImage: {
        provider: 'openai-compat', apiKey: 'sk-test', baseUrl: 'http://127.0.0.1:8787/v1',
        adminOnly: false, dailyLimitPerUser: 1, dailyLimitGlobal: 2,
      },
    }
    const app = createApp({ db: raw, blobs, config, fetch: aiFetch, now: () => new Date(AT) })
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (1,?,?,?,?)', 'alice', 'Alice', 'user', AT)
    await raw.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('github','4242',1,'alice',?,?)", AT, AT)
    const tok1 = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok1), 1, AT, '2027-01-01T00:00:00.000Z')

    // Chunked oversized multipart without Content-Length -> 413
    const hugeMultipart = new ReadableStream<Uint8Array>({
      start(c) {
        const block = new Uint8Array(1024 * 1024)
        for (let i = 0; i < 18; i++) c.enqueue(block)
        c.close()
      },
    })
    const form413 = await app.fetch(new Request(ORIGIN + '/api/submissions', {
      method: 'POST',
      headers: { origin: ORIGIN, cookie: 'hs_session=' + tok1, 'content-type': 'multipart/form-data; boundary=----b' },
      body: hugeMultipart,
      // @ts-expect-error undici duplex
      duplex: 'half',
    }))
    assert.equal(form413.status, 413)
    assert.ok(MAX_UPLOAD_BYTES === 16 * 1024 * 1024)

    // AI wrong port on localhost is blocked (origin mismatch with gatewayUrl http://127.0.0.1:8787).
    aiMode = 'wrong-port'
    const badPort = await app.fetch(new Request(ORIGIN + '/api/ai/jobs', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok1, 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'port test' }),
    }))
    assert.equal(badPort.status, 502)

    // Delete Alice's account and re-create with the SAME GitHub identity (provider='github', subject='4242'):
    // Daily per-identity quota (1/1 already consumed by the accepted upstream call) MUST persist across account deletion!
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/me', {
      method: 'DELETE', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok1, 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'alice' }),
    }))).status, 200)
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (2,?,?,?,?)', 'alice-new', 'Alice2', 'user', AT)
    await raw.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('github','4242',2,'alice-new',?,?)", AT, AT)
    const tok2 = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok2), 2, AT, '2027-01-01T00:00:00.000Z')
    aiMode = 'ok'
    const blockedAfterRejoin = await app.fetch(new Request(ORIGIN + '/api/ai/jobs', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok2, 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'bypass attempt' }),
    }))
    assert.equal(blockedAfterRejoin.status, 429)
    assert.equal((await blockedAfterRejoin.json() as { error: string }).error, 'ai-user-quota')

    // Bob uses global slot #2; oversized upstream JSON (content-length > 28 MiB) is rejected and releases quota.
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (3,?,?,?,?)', 'bob', 'Bob', 'user', AT)
    const tok3 = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok3), 3, AT, '2027-01-01T00:00:00.000Z')
    aiMode = 'huge-json'
    const hugeRes = await app.fetch(new Request(ORIGIN + '/api/ai/jobs', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok3, 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'huge' }),
    }))
    assert.equal(hugeRes.status, 502)

    // Bob succeeds on retry, then GET /api/ai/jobs/:id rate-limits after 30 polls/min.
    aiMode = 'ok'
    const bobJob = await app.fetch(new Request(ORIGIN + '/api/ai/jobs', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok3, 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'valid' }),
    }))
    assert.equal(bobJob.status, 200)
    const { job } = await bobJob.json() as { job: { id: string } }
    assert.equal(map.has(`ai-jobs/${job.id}.webp`), true)
    let lastPollStatus = 200
    for (let i = 0; i < 31; i++) {
      lastPollStatus = (await app.fetch(new Request(`${ORIGIN}/api/ai/jobs/${job.id}`, {
        headers: { cookie: 'hs_session=' + tok3 },
      }))).status
    }
    assert.equal(lastPollStatus, 429)

    // Firebase & OAuth provider bounded response caps reject > 128 KiB payloads.
    const fbOversized = createFirebaseAuth({
      apiKey: 'k', projectId: 'demo-proj',
      fetch: async () => new Response('a'.repeat(130 * 1024), { status: 200 }),
    })
    await assert.rejects(fbOversized.sendPasswordReset('a@example.com'))
    await assert.rejects(
      exchangeAuthorizationCode(
        'github',
        { githubClientId: 'id', githubClientSecret: 'sec' },
        { code: 'c', callbackUrl: ORIGIN + '/api/auth/github/callback', codeVerifier: 'a'.repeat(43) },
        { fetch: async () => new Response('a'.repeat(130 * 1024), { status: 200 }), now: () => Date.now() },
      ),
    )
  })

  it('B6: enforces strict origin, HSTS/CSP, Worker config sanitization, non-regressing version_rank, atomic withdraw/resolveReport, auth hardening, Node server guards, and GET /api/me/export', async () => {
    // 1. Security headers, HSTS, and version-skew-safe static asset caching
    assert.match(SECURITY_HEADERS['content-security-policy'], /object-src 'none'/)
    const hdrs = headersFile()
    assert.match(hdrs, /strict-transport-security:\s*max-age=31536000; includeSubDomains/i)
    assert.match(hdrs, /^\/media\/\*\n  cache-control: public, max-age=86400/m)
    assert.match(hdrs, /^\/assets\/fonts\/\*\n  cache-control: public, max-age=604800/m)
    assert.match(hdrs, /^\/assets\/thumbs\/\*\n  cache-control: public, max-age=86400/m)
    for (const unhashed of ['/assets/*', '/shared/*', '/engine/*', '/studio/src/*', '/data/*', '/downloads/manifest.json']) {
      assert.equal(hdrs.includes(`\n${unhashed}\n`), false, `unhashed code/data route ${unhashed} must stay ETag-revalidated`)
    }

    // 2. assertSameOrigin never trusts spoofed request.url.origin when publicOrigin is set
    assert.throws(
      () => assertSameOrigin(new Request('https://evil.example/api/me', { method: 'POST', headers: { origin: 'https://evil.example' } }), ORIGIN),
      { status: 403, code: 'cross-site' },
    )
    assert.doesNotThrow(
      () => assertSameOrigin(new Request(ORIGIN + '/api/me', { method: 'POST', headers: { origin: ORIGIN } }), ORIGIN),
    )

    // 3. isLocalHost honors localPeer: false
    assert.equal(isLocalHost(new Request('http://localhost:5175/api/auth/dev'), { localPeer: false }), false)
    assert.equal(isLocalHost(new Request('http://localhost:5175/api/auth/dev'), { localPeer: true }), true)

    // 4. extractClientIp reads rightmost XFF hop ONLY when peer is loopback and trustProxy=true
    assert.equal(extractClientIp('127.0.0.1', '1.2.3.4, 203.0.113.9', true), '203.0.113.9')
    assert.equal(extractClientIp('198.51.100.5', '1.2.3.4, 203.0.113.9', true), '198.51.100.5')
    assert.equal(extractClientIp('127.0.0.1', '203.0.113.9', false), '127.0.0.1')

    // 5. readSettings ties allowLocalHttp to --dev (rejects http://127.0.0.1 in non-dev mode)
    assert.throws(() => readSettings([], {
      AI_IMAGE_PROVIDER: 'openai-compat', AI_IMAGE_API_KEY: 'sk-x', AI_IMAGE_BASE_URL: 'http://127.0.0.1:8787/v1',
    }), /HTTPS/)
    assert.ok(readSettings(['--dev'], {
      AI_IMAGE_PROVIDER: 'openai-compat', AI_IMAGE_API_KEY: 'sk-x', AI_IMAGE_BASE_URL: 'http://127.0.0.1:8787/v1',
    }).aiImage)

    // 6. Node server rejects short SECRET in non-dev mode and rejects protocol-relative // URLs with 400
    const tmpDir = mkdtempSync(join(tmpdir(), 'node-srv-test-'))
    tempDirs.push(tmpDir)
    await assert.rejects(
      startNodeServer({ dev: false, port: 0, host: '127.0.0.1', dataDir: tmpDir, siteDir: tmpDir, adminLogins: [], secret: 'too-short' }),
      /at least 32/,
    )
    const srv = await startNodeServer({ dev: true, port: 0, host: '127.0.0.1', dataDir: tmpDir, siteDir: tmpDir, adminLogins: ['dev-admin'], secret: 's'.repeat(32) })
    servers.push(srv)
    // Send raw protocol-relative path `//evil.com/api/health` over HTTP via Node http.request
    const { request: httpRequest } = await import('node:http')
    const protoRelStatus = await new Promise<number>((resolveStatus, reject) => {
      const parsed = new URL(srv.url)
      const req = httpRequest({ hostname: parsed.hostname, port: parsed.port, path: '//evil.com/api/health', method: 'GET' }, res => {
        res.resume()
        resolveStatus(res.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
    assert.equal(protoRelStatus, 400)

    // 7. Worker sanitizes workerConfig failure and emits HSTS on HTTPS
    const badWorkerRes = await worker.fetch(new Request(ORIGIN + '/api/health'), {
      DB: {} as D1Database, PACKS: {} as R2Bucket, ASSETS: { fetch: async () => new Response('ok') },
      SECRET: 'short-secret-never-leak',
    } as WorkerEnv)
    assert.equal(badWorkerRes.status, 500)
    assert.match(badWorkerRes.headers.get('strict-transport-security') ?? '', /max-age=31536000/)
    const badBody = await badWorkerRes.json() as { error: string; message: string }
    assert.equal(badBody.error, 'server-config')
    assert.equal(badBody.message.includes('32'), false, 'must not leak raw config error details')

    // 8. API behavioral checks: HSTS, version_rank direct-publish guard, REPORT_REASONS prototype guard,
    //    atomic withdraw/resolveReport, downloadPack metricLimit before blobs.get, cookie isolation,
    //    banned user non-mutation, email login 15m (ip, email) window, scheduled pruning, and GET /api/me/export!
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)

    // Warm schema check: a second migrate(raw) executes ONLY 1 query!
    let migQueries = 0
    await migrate({
      get: (s, ...p) => { migQueries++; return raw.get(s, ...p) },
      all: (s, ...p) => { migQueries++; return raw.all(s, ...p) },
      run: (s, ...p) => { migQueries++; return raw.run(s, ...p) },
      batch: stmts => { migQueries++; return raw.batch(stmts) },
    })
    assert.equal(migQueries, 1, 'warm migrate() must exit in a single schema_meta query')

    const { blobs, getCalls, resetGetCalls } = makeMemoryBlobs()
    const config: Config = { adminLogins: ['admin'], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN }
    const app = createApp({ db: raw, blobs, config, now: () => new Date(AT) })

    const mkUser = async (id: number, login: string, role = 'user') => {
      await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (?,?,?,?,?)', id, login, login, role, AT)
      await raw.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('github',?,?,?, ?,?)", `subj-${id}`, id, login, AT, AT)
      const tok = randomToken()
      await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), id, AT, '2027-01-01T00:00:00.000Z')
      return { id, login, tok, cookie: 'hs_session=' + tok }
    }
    const alice = await mkUser(1, 'alice')
    const bob = await mkUser(2, 'bob')
    const admin = await mkUser(3, 'admin', 'admin')

    // HTTPS response carries HSTS
    const hRes = await app.fetch(new Request(ORIGIN + '/api/health'))
    assert.match(hRes.headers.get('strict-transport-security') ?? '', /max-age=31536000; includeSubDomains/)

    // Duplicate/malformed third-party cookies do NOT break hs_session, while duplicate hs_session IS rejected
    const thirdPartyMe = await app.fetch(new Request(ORIGIN + '/api/me', {
      headers: { cookie: `cf_x=%E0%A4%A; _ga=1; _ga=2; ${alice.cookie}` },
    }))
    assert.equal((await thirdPartyMe.json() as { user: { id: number } }).user.id, alice.id)
    const dupAuthMe = await app.fetch(new Request(ORIGIN + '/api/me', {
      headers: { cookie: `${alice.cookie}; ${bob.cookie}` },
    }))
    assert.equal((await dupAuthMe.json() as { user: unknown }).user, null)

    // Submit & direct-publish v2.0.0, then verify version_rank trigger prevents regressing to v1.5.0 even with higher version ID!
    await raw.run('UPDATE review_settings SET review_required = 0 WHERE id = 1')
    const p2 = await makePack({ name: 'Ranked', version: '2.0.0' })
    const s2 = await app.fetch(new Request(ORIGIN + '/api/submissions', {
      method: 'POST', headers: { origin: ORIGIN, cookie: alice.cookie }, body: makeForm(p2, { description: 'desc', tags: 'dark' }),
    }))
    assert.equal(s2.status, 201)
    const { themeId } = await s2.json() as { themeId: string }
    const v2 = (await raw.get<{ id: number; version_rank: number }>('SELECT id, version_rank FROM versions WHERE theme_id = ? AND version = ?', themeId, '2.0.0'))!
    assert.equal(v2.version_rank, versionRank('2.0.0'))
    // Insert a lower-SemVer pending row with a HIGHER row id and approve it -> trigger must NOT regress current_version_id!
    await raw.run(
      `INSERT INTO versions(theme_id,version,version_rank,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at)
       VALUES (?,'1.5.0',?,'pending','Old','cc0','src','packs/o.zip','sha-o',10,'{}','[]',?)`,
      themeId, versionRank('1.5.0'), AT,
    )
    const vOld = (await raw.get<{ id: number }>("SELECT id FROM versions WHERE theme_id = ? AND version = '1.5.0'", themeId))!
    assert.ok(vOld.id > v2.id)
    await raw.run("UPDATE versions SET status = 'approved', reviewed_at = ? WHERE id = ?", AT, vOld.id)
    const curAfter = (await raw.get<{ current_version_id: number }>('SELECT current_version_id FROM themes WHERE id = ?', themeId))!
    assert.equal(curAfter.current_version_id, v2.id, 'version_rank trigger must never regress current_version_id to lower version rank')

    // REPORT_REASONS rejects Object.prototype keys like 'toString' and 'constructor'
    for (const protoKey of ['toString', 'constructor', '__proto__']) {
      const badRep = await app.fetch(new Request(`${ORIGIN}/api/themes/${themeId}/reports`, {
        method: 'POST', headers: { origin: ORIGIN, cookie: bob.cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ reason: protoKey, detail: 'attempt' }),
      }))
      assert.equal(badRep.status, 400, protoKey)
    }

    // Concurrent resolveReport writes audit exactly once and returns one 200 + one 409
    assert.equal((await app.fetch(new Request(`${ORIGIN}/api/themes/${themeId}/reports`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: bob.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'broken', detail: 'bad' }),
    }))).status, 201)
    const rep = (await raw.get<{ id: number }>('SELECT id FROM reports WHERE theme_id = ?', themeId))!
    const [res1, res2] = await Promise.all([
      app.fetch(new Request(`${ORIGIN}/api/admin/reports/${rep.id}/resolve`, {
        method: 'POST', headers: { origin: ORIGIN, cookie: admin.cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'dismiss', note: 'ok' }),
      })),
      app.fetch(new Request(`${ORIGIN}/api/admin/reports/${rep.id}/resolve`, {
        method: 'POST', headers: { origin: ORIGIN, cookie: admin.cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'dismiss', note: 'ok' }),
      })),
    ])
    assert.deepEqual([res1.status, res2.status].sort((a, b) => a - b), [200, 409])
    assert.equal((await raw.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit WHERE action = 'report-dismiss'"))!.n, 1)

    // downloadPack checks metricLimit BEFORE calling blobs.get
    const rateKeyHash = await sha256Text(`${config.secret}|metric-rate|198.51.100.7`)
    await raw.run('INSERT INTO rate(key,day,count) VALUES (?,?,5000)', `metric:${rateKeyHash}`, AT.slice(0, 10))
    resetGetCalls()
    const dlLimited = await app.fetch(new Request(`${ORIGIN}/api/themes/${themeId}/versions/2.0.0/pack`), { clientIp: '198.51.100.7' })
    assert.equal(dlLimited.status, 429)
    assert.equal(getCalls(), 0, 'blobs.get must not run when metricLimit rejects download')

    // Scheduled maintenance prunes old rate (>2d), expired sessions, and expired oauth_transactions
    await raw.run("INSERT INTO rate(key,day,count) VALUES ('old-rate','2026-11-20',1)")
    await raw.run("INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES ('exp-sess',1,'2026-11-01T00:00:00Z','2026-11-20T00:00:00Z')")
    await raw.run("INSERT INTO oauth_transactions(state_hash,browser_hash,provider,code_verifier,nonce,return_path,callback_url,created_at,expires_at) VALUES ('s','b','github','v','n','/','https://x','2026-11-01T00:00:00Z','2026-11-20T00:00:00Z')")
    await runScheduledMaintenance({ db: raw, blobs, config }, AT)
    assert.equal(await raw.get("SELECT key FROM rate WHERE key = 'old-rate'"), null)
    assert.equal(await raw.get("SELECT token_hash FROM sessions WHERE token_hash = 'exp-sess'"), null)
    assert.equal(await raw.get("SELECT state_hash FROM oauth_transactions WHERE state_hash = 's'"), null)

    // Personal Data Export (GET /api/me/export): 401 when anon, full non-secret export when signed in, rate-limited at 10/day
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/me/export'))).status, 401)
    await app.fetch(new Request(ORIGIN + '/api/me/profile', {
      method: 'PATCH', headers: { origin: ORIGIN, cookie: alice.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'AliceNick', bio: 'Hello' }),
    }))
    await app.fetch(new Request(`${ORIGIN}/api/themes/${themeId}/favorite`, { method: 'PUT', headers: { origin: ORIGIN, cookie: alice.cookie } }))
    await app.fetch(new Request(`${ORIGIN}/api/collections`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: alice.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'My Col', visibility: 'private' }),
    }))
    const expRes = await app.fetch(new Request(ORIGIN + '/api/me/export', { headers: { cookie: alice.cookie } }))
    assert.equal(expRes.status, 200)
    assert.equal(expRes.headers.get('cache-control'), 'no-store')
    assert.equal(expRes.headers.get('content-disposition'), 'attachment; filename="cc-haha-skin-my-data.json"')
    const expText = await expRes.text()
    const expJson = JSON.parse(expText) as any
    assert.equal(expJson.account.login, 'alice')
    assert.equal(expJson.account.profile.nickname, 'AliceNick')
    assert.equal(expJson.authProviders.length, 1)
    assert.equal(expJson.authProviders[0].provider, 'github')
    assert.equal('subject' in expJson.authProviders[0], false, 'export must never leak provider subject')
    assert.equal(expText.includes('subj-1'), false)
    assert.equal(expText.includes(alice.tok), false)
    assert.equal(expJson.themes.length, 1)
    assert.ok(expJson.versions.some((v: any) => v.sourceNote === 'original artwork'))
    assert.equal(expJson.favorites.length, 1)
    assert.equal(expJson.collections.length, 1)
    assert.ok(Array.isArray(expJson.likes) && Array.isArray(expJson.comments) && Array.isArray(expJson.notifications) && Array.isArray(expJson.aiJobs))
    assert.ok(Array.isArray(expJson.follows.following) && Array.isArray(expJson.follows.followers))
    assert.ok(Array.isArray(expJson.reports.themes) && Array.isArray(expJson.reports.comments))
    // Rate limit hits 429 on 11th export in same day
    let lastExp = 200
    for (let i = 0; i < 10; i++) {
      lastExp = (await app.fetch(new Request(ORIGIN + '/api/me/export', { headers: { cookie: alice.cookie } }))).status
    }
    assert.equal(lastExp, 429)
  })

  it('B6+: preserves banned user profile, prevents cross-IP email login lockout, rate-limits OAuth start, makes withdraw atomic, and cleans R2 blob if AI job deleted mid-flight', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs, map } = makeMemoryBlobs()

    const seconds = Math.floor(Date.parse(AT) / 1000)
    const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
    const jwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'k1', alg: 'RS256', use: 'sig' }
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
    const mkJwt = async (uid: string, email: string) => {
      const p = `${enc({ alg: 'RS256', kid: 'k1' })}.${enc({ aud: 'proj-x', iss: 'https://securetoken.google.com/proj-x', sub: uid, iat: seconds, auth_time: seconds, exp: seconds + 3600, email, email_verified: true, firebase: { sign_in_provider: 'password' } })}`
      return `${p}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(p))).toString('base64url')}`
    }

    let deleteJobMidAi = false
    const fetcher: typeof fetch = async (input, init) => {
      const u = String(input)
      if (u.includes('/jwk/')) return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=300' } })
      if (u.includes('accounts:lookup')) return Response.json({ users: [{ localId: 'uid-v', email: 'victim@example.com', emailVerified: true, disabled: false, validSince: String(seconds), passwordUpdatedAt: seconds * 1000 }] })
      if (u.includes('signInWithPassword')) {
        const b = JSON.parse(String(init?.body))
        if (b.password === 'wrong') return Response.json({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }, { status: 400 })
        return Response.json({ localId: 'uid-v', idToken: await mkJwt('uid-v', 'victim@example.com'), expiresIn: '3600' })
      }
      if (u === 'https://github.com/login/oauth/access_token') return Response.json({ access_token: 'tok', token_type: 'bearer' })
      if (u === 'https://api.github.com/user') return Response.json({ id: 77, login: 'banned-gh', name: 'MUTATED NAME', avatar_url: 'https://avatars.githubusercontent.com/u/77' })
      if (u.endsWith('/images/generations')) {
        if (deleteJobMidAi) await raw.run('DELETE FROM ai_image_jobs')
        return Response.json({ data: [{ b64_json: SAMPLE_B64 }] })
      }
      throw new Error('Unexpected fetch: ' + u)
    }

    const config: Config = {
      adminLogins: [], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN,
      githubClientId: 'gh-id', githubClientSecret: 'gh-sec',
      firebaseApiKey: 'fb-key', firebaseProjectId: 'proj-x',
      aiImage: { provider: 'openai-compat', apiKey: 'sk', baseUrl: 'https://relay.example.com/v1', adminOnly: false, dailyLimitPerUser: 10, dailyLimitGlobal: 10 },
    }
    const app = createApp({ db: raw, blobs, config, fetch: fetcher, now: () => new Date(AT) })

    // 1. Banned user OAuth login must NOT mutate users.name, avatar_url, or auth_identities.last_login_at
    await raw.run("INSERT INTO users(id,login,name,avatar_url,role,created_at) VALUES (50,'banned-gh','Original Name',NULL,'user',?)", '2026-11-01T00:00:00Z')
    await raw.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('github','77',50,'banned-gh',?,?)", '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')
    await raw.run('INSERT INTO user_bans(user_id,banned,reason,banned_at,updated_at) VALUES (50,1,?,?,?)', 'ban', AT, AT)
    const startGh = await app.fetch(new Request(ORIGIN + '/api/auth/github'), { clientIp: '198.51.100.1' })
    const st = new URL(startGh.headers.get('location')!).searchParams.get('state')!
    const oauthCookie = startGh.headers.getSetCookie().find(c => c.startsWith('hs_oauth='))!.split(';')[0]
    const cbRes = await app.fetch(new Request(`${ORIGIN}/api/auth/github/callback?code=ok&state=${st}`, { headers: { cookie: oauthCookie } }))
    assert.match(cbRes.headers.get('location')!, /login_error=account-banned/)
    const afterBanRow = (await raw.get<{ name: string; avatar_url: string | null }>('SELECT name, avatar_url FROM users WHERE id = 50'))!
    const afterIdent = (await raw.get<{ last_login_at: string }>('SELECT last_login_at FROM auth_identities WHERE user_id = 50'))!
    assert.equal(afterBanRow.name, 'Original Name')
    assert.equal(afterBanRow.avatar_url, null)
    assert.equal(afterIdent.last_login_at, '2026-11-01T00:00:00Z')

    // 2. Email login 15-min (ip, email) window: attacker from IP A saturating 16 attempts gets 429,
    //    while legitimate victim from IP B logs in cleanly with 200!
    let attackerStatus = 401
    for (let i = 0; i < 16; i++) {
      attackerStatus = (await app.fetch(new Request(ORIGIN + '/api/auth/email/login', {
        method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'victim@example.com', password: 'wrong' }),
      }), { clientIp: '203.0.113.10' })).status
    }
    assert.equal(attackerStatus, 429)
    const victimRes = await app.fetch(new Request(ORIGIN + '/api/auth/email/login', {
      method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'victim@example.com', password: 'correct-password' }),
    }), { clientIp: '203.0.113.99' })
    assert.equal(victimRes.status, 200, 'victim from different IP must not be locked out')

    // 3. GET /api/auth/:provider rate-limits per IP after 60 starts in 15 min
    let oauthStatus = 302
    for (let i = 0; i < 61; i++) {
      oauthStatus = (await app.fetch(new Request(ORIGIN + '/api/auth/github'), { clientIp: '198.51.100.55' })).status
    }
    assert.equal(oauthStatus, 429)

    // 4. Atomic withdraw race: only one 200, one 409, and one audit row
    await raw.run("INSERT INTO users(id,login,name,role,created_at) VALUES (60,'author60','A60','user',?)", AT)
    const tok60 = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok60), 60, AT, '2027-01-01T00:00:00Z')
    await raw.run("INSERT INTO themes(id,owner_id,status,created_at) VALUES ('t-wd',60,'unlisted',?)", AT)
    await raw.run("INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at) VALUES (600,'t-wd','1.0.0','pending','W','cc0','s','packs/w.zip','sw',1,'{}','[]',?)", AT)
    const [w1, w2] = await Promise.all([
      app.fetch(new Request(ORIGIN + '/api/me/versions/600/withdraw', { method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok60 } })),
      app.fetch(new Request(ORIGIN + '/api/me/versions/600/withdraw', { method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok60 } })),
    ])
    assert.deepEqual([w1.status, w2.status].sort((a, b) => a - b), [200, 409])
    assert.equal((await raw.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit WHERE action = 'withdraw' AND target = 't-wd'"))!.n, 1)

    // 5. persistImage deletes R2 blob if ai_image_jobs row was deleted mid-flight (changes === 0)
    deleteJobMidAi = true
    const midDelRes = await app.fetch(new Request(ORIGIN + '/api/ai/jobs', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok60, 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'mid-delete' }),
    }))
    assert.equal(midDelRes.status, 404)
    assert.equal([...map.keys()].filter(k => k.startsWith('ai-jobs/')).length, 0, 'orphaned ai-jobs R2 blob must be deleted when job row disappeared')
  })

  it('B1+/B6+: version_media SQL guards handle object/text media & plain-string stickers/particleSprites, HEAD /api/me/export skips rate limit, and emailAction/reauth honor localPeer: false', async () => {
    const mediaObjKey = `media/${'a'.repeat(64)}.png`
    const mediaStrKey = `media/${'b'.repeat(64)}.webp`
    const stickerKey = `media/${'c'.repeat(64)}.png`
    const spriteKey = `media/${'d'.repeat(64)}.webp`
    const mixedMediaSummary = JSON.stringify({
      media: [{ key: mediaObjKey }, mediaStrKey, 123, null],
      stickers: ['plain-string', { key: stickerKey }],
      particleSprites: { bad: 'plain-string', good: { key: spriteKey } },
    })
    const nonObjectOnlySummary = JSON.stringify({
      stickers: ['plain-string'],
      particleSprites: { a: 'plain-string' },
    })
    const expectedMixed = [mediaObjKey, mediaStrKey, stickerKey, spriteKey].sort()

    // 1. Triggers (INSERT + UPDATE) and migrate() backfill on schema.ts
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    await raw.run("INSERT INTO users(id,login,name,role,created_at) VALUES (1,'u1','U1','user',?)", AT)
    await raw.run("INSERT INTO themes(id,owner_id,status,created_at) VALUES ('t-mix',1,'listed',?)", AT)
    await raw.run(
      `INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
       VALUES (1,'t-mix','1.0.0','approved','M','cc0','s','packs/m.zip','hm',1,NULL,?,'[]',?)`,
      mixedMediaSummary, AT,
    )
    const afterInsert = (await raw.all<{ media_key: string }>('SELECT media_key FROM version_media WHERE version_id = 1 ORDER BY media_key')).map(r => r.media_key)
    assert.deepEqual(afterInsert, expectedMixed, 'insert trigger must index both object and text media items and skip plain-string stickers/sprites')

    // Update trigger handles plain-string stickers & particleSprites without malformed JSON error, then restores mixed
    await raw.run('UPDATE versions SET summary = ? WHERE id = 1', nonObjectOnlySummary)
    assert.deepEqual(await raw.all('SELECT media_key FROM version_media WHERE version_id = 1'), [])
    await raw.run('UPDATE versions SET summary = ? WHERE id = 1', mixedMediaSummary)
    const afterUpdate = (await raw.all<{ media_key: string }>('SELECT media_key FROM version_media WHERE version_id = 1 ORDER BY media_key')).map(r => r.media_key)
    assert.deepEqual(afterUpdate, expectedMixed)

    // Backfill path in migrate() re-indexes cleanly when schema_meta is lowered
    await raw.run('DELETE FROM version_media WHERE version_id = 1')
    await raw.run('UPDATE schema_meta SET version = 20261128 WHERE id = 1')
    await migrate(raw)
    const afterBackfill = (await raw.all<{ media_key: string }>('SELECT media_key FROM version_media WHERE version_id = 1 ORDER BY media_key')).map(r => r.media_key)
    assert.deepEqual(afterBackfill, expectedMixed)
    assert.equal((await raw.get<{ version: number }>('SELECT version FROM schema_meta WHERE id = 1'))?.version, SCHEMA_VERSION)

    // 2. Standalone migration SQL file (2026-11-28-version-media-and-rank.sql) backfills & triggers cleanly on both shapes
    const leg = new DatabaseSync(':memory:')
    try {
      leg.exec(`
        CREATE TABLE users (id INTEGER PRIMARY KEY, login TEXT NOT NULL);
        CREATE TABLE themes (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'unlisted', current_version_id INTEGER, removed_reason TEXT, removed_at TEXT, created_at TEXT NOT NULL);
        CREATE TABLE versions (id INTEGER PRIMARY KEY, theme_id TEXT NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', license TEXT NOT NULL, source_note TEXT NOT NULL, has_people INTEGER NOT NULL DEFAULT 0, people_note TEXT NOT NULL DEFAULT '', remix_of TEXT, pack_key TEXT NOT NULL, pack_sha256 TEXT NOT NULL, pack_bytes INTEGER NOT NULL, picture_key TEXT, summary TEXT NOT NULL, checks TEXT NOT NULL, submitted_at TEXT NOT NULL, reviewed_at TEXT, reviewer_id INTEGER, review_reason TEXT, UNIQUE(theme_id, version));
        CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_id INTEGER, actor_login TEXT, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
        INSERT INTO users(id,login) VALUES (1,'u');
        INSERT INTO themes(id,owner_id,status,current_version_id,created_at) VALUES ('t1',1,'listed',1,'2026-11-01T00:00:00Z');
      `)
      leg.prepare(
        `INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
         VALUES (1,'t1','1.0.0','approved','T1','cc0','s','packs/1.zip','h1',1,NULL,?,'[]','2026-11-01T00:00:00Z')`,
      ).run(mixedMediaSummary)
      leg.prepare(
        `INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
         VALUES (2,'t1','1.1.0','approved','T2','cc0','s','packs/2.zip','h2',1,NULL,?,'[]','2026-11-01T00:00:00Z')`,
      ).run(nonObjectOnlySummary)
      const migSql = readFileSync(new URL('../migrations/2026-11-28-version-media-and-rank.sql', import.meta.url), 'utf8')
      leg.exec(migSql)
      const migRows = leg.prepare('SELECT version_id, media_key FROM version_media ORDER BY version_id, media_key').all() as Array<{ version_id: number; media_key: string }>
      assert.deepEqual(migRows.map(r => r.media_key), expectedMixed)
      const metaRow = leg.prepare('SELECT version FROM schema_meta WHERE id = 1').get() as { version: number } | undefined
      assert.equal(metaRow, undefined, 'manual migration SQL must not stamp schema_meta.version and short-circuit runtime migrate()')
    } finally {
      leg.close()
    }

    // 3. HEAD /api/me/export does NOT charge the daily export rate limit
    const { blobs } = makeMemoryBlobs()
    const tok = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), 1, AT, '2027-01-01T00:00:00Z')
    const app = createApp({
      db: raw, blobs,
      config: { adminLogins: [], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN },
      now: () => new Date(AT),
    })
    for (let i = 0; i < 12; i++) {
      const headRes = await app.fetch(new Request(ORIGIN + '/api/me/export', { method: 'HEAD', headers: { cookie: 'hs_session=' + tok } }))
      assert.equal(headRes.status, 200)
    }
    const getAfterHead = await app.fetch(new Request(ORIGIN + '/api/me/export', { method: 'GET', headers: { cookie: 'hs_session=' + tok } }))
    assert.equal(getAfterHead.status, 200, 'HEAD /api/me/export must not exhaust GET export quota')

    // 4. emailAction & reauthEmailForDeletion enforce localPeer: false on http://localhost
    const httpApp = createApp({
      db: raw, blobs,
      config: { adminLogins: [], devLogin: false, secret: 's'.repeat(32), firebaseApiKey: 'fb-k', firebaseProjectId: 'proj-y' },
      now: () => new Date(AT),
    })
    const spoofedEmail = await httpApp.fetch(new Request('http://localhost:5175/api/auth/email/login', {
      method: 'POST',
      headers: { origin: 'http://localhost:5175', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'u@example.com', password: 'password123' }),
    }), { localPeer: false, clientIp: '203.0.113.5' })
    assert.equal(spoofedEmail.status, 403)
    assert.equal((await spoofedEmail.json() as { error: string }).error, 'email-https')

    const authSvc = createAuthService({
      db: raw,
      config: { adminLogins: [], devLogin: false, secret: 's'.repeat(32), firebaseApiKey: 'fb-k', firebaseProjectId: 'proj-y' },
      now: () => new Date(AT),
    })
    const fakeEmailUser = {
      id: 1, github_id: null, login: 'u1', name: 'U1', avatar_url: null, role: 'user', dev: 0, created_at: AT,
      auth_email_uid: 'uid-1', auth_email: 'u@example.com', auth_email_verified: true,
    }
    await assert.rejects(
      authSvc.reauthEmailForDeletion(
        new Request('http://localhost:5175/api/me', { method: 'DELETE' }),
        fakeEmailUser,
        'password123',
        '203.0.113.5',
        { localPeer: false },
      ),
      { status: 403, code: 'email-https' },
    )
  })

  it('P2-redteam: short-circuits HEAD export/pack, masks moderator internals, merges content_audit, and guards admin remove/restore/resolve atomicity', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs } = makeMemoryBlobs()
    let blobReads = 0
    const trackedBlobs: Blobs = {
      ...blobs,
      get: async key => { blobReads++; return blobs.get(key) },
    }
    let queryCount = 0
    const trackedDb: Db = {
      get: async (sql, ...p) => { queryCount++; return raw.get(sql, ...p) },
      all: async (sql, ...p) => { queryCount++; return raw.all(sql, ...p) },
      run: async (sql, ...p) => { queryCount++; return raw.run(sql, ...p) },
      batch: async stmts => { queryCount += stmts.length; return raw.batch(stmts) },
    }

    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (1,?,?,?,?)', 'alice', 'Alice', 'user', AT)
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (2,?,?,?,?)', 'mod', 'Mod', 'admin', AT)
    const aliceTok = randomToken(), modTok = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(aliceTok), 1, AT, '2027-01-01T00:00:00Z')
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(modTok), 2, AT, '2027-01-01T00:00:00Z')
    await raw.run("INSERT INTO themes(id,owner_id,status,current_version_id,created_at) VALUES ('t-p2',1,'listed',1,?)", AT)
    await raw.run(
      `INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at,reviewed_at)
       VALUES (1,'t-p2','1.0.0','approved','ThemeP2','cc0','self','packs/p2.zip','h',4321,NULL,'{}','[]',?,?)`,
      AT, AT,
    )
    await blobs.put('packs/p2.zip', new Uint8Array([1, 2, 3, 4]), 'application/zip')

    const app = createApp({
      db: trackedDb, blobs: trackedBlobs,
      config: { adminLogins: [], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN },
      now: () => new Date(AT),
    })

    // 1. HEAD /api/me/export short-circuits without running 14 export queries
    queryCount = 0
    const headExp = await app.fetch(new Request(ORIGIN + '/api/me/export', { method: 'HEAD', headers: { cookie: 'hs_session=' + aliceTok } }))
    assert.equal(headExp.status, 200)
    assert.equal(await headExp.text(), '')
    assert.equal(headExp.headers.get('content-disposition'), 'attachment; filename="cc-haha-skin-my-data.json"')
    assert.ok(queryCount <= 2, `HEAD /api/me/export ran too many queries: ${queryCount}`)

    // 2. HEAD /api/themes/:id/versions/:v/pack avoids R2 blob read and returns pack_bytes Content-Length
    blobReads = 0
    const headPack = await app.fetch(new Request(ORIGIN + '/api/themes/t-p2/versions/1.0.0/pack', { method: 'HEAD' }))
    assert.equal(headPack.status, 200)
    assert.equal(headPack.headers.get('content-length'), '4321')
    assert.equal(blobReads, 0, 'HEAD pack must not read R2 blob')

    // 3. Comment report omits resolverId/resolution for ordinary reporters, dismissed resolution masked in export, and content_audit appears in /api/admin/audit
    const cRes = await app.fetch(new Request(ORIGIN + '/api/themes/t-p2/comments', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'nice theme' }),
    }))
    const commentId = (await cRes.json() as { comment: { id: string } }).comment.id
    const repRes = await app.fetch(new Request(ORIGIN + `/api/comments/${commentId}/reports`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + aliceTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'spam', detail: 'test' }),
    }))
    const repBody = await repRes.json() as { report: Record<string, unknown> }
    assert.equal('resolverId' in repBody.report, false)
    assert.equal('resolution' in repBody.report, false)
    const reportId = String(repBody.report.id)
    assert.equal((await app.fetch(new Request(ORIGIN + `/api/admin/comment-reports/${reportId}/resolve`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'dismiss', detail: 'internal moderator note' }),
    }))).status, 200)
    // Repeat report call still never leaks internal resolution or resolverId
    const repAgain = await (await app.fetch(new Request(ORIGIN + `/api/comments/${commentId}/reports`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + aliceTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'spam' }),
    }))).json() as { report: Record<string, unknown> }
    assert.equal('resolverId' in repAgain.report, false)
    assert.equal('resolution' in repAgain.report, false)
    // Export masks dismissed comment report resolution
    const exported = await (await app.fetch(new Request(ORIGIN + '/api/me/export', { headers: { cookie: 'hs_session=' + aliceTok } }))).json() as {
      reports: { comments: Array<{ status: string; resolution: string | null }> }
    }
    assert.equal(exported.reports.comments[0].status, 'dismissed')
    assert.equal(exported.reports.comments[0].resolution, null)
    // /api/admin/audit includes content_audit entries with resolved actor_login
    const auditBody = await (await app.fetch(new Request(ORIGIN + '/api/admin/audit', { headers: { cookie: 'hs_session=' + modTok } }))).json() as {
      audit: Array<{ actor_login: string | null; action: string; target: string; detail: string }>
    }
    assert.ok(auditBody.audit.some(a => a.action === 'comment-report-dismiss' && a.actor_login === 'mod' && a.target === reportId))

    // 4. Admin remove/restore guard against duplicate transitions and log optional restore reason
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/admin/themes/t-p2/restore', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok },
    }))).status, 409)
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/admin/themes/t-p2/remove', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'policy violation' }),
    }))).status, 200)
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/admin/themes/t-p2/remove', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'second removal' }),
    }))).status, 409)
    assert.equal((await raw.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit WHERE action = 'remove' AND target = 't-p2'"))?.n, 1)
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/admin/themes/t-p2/restore', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'appeal granted' }),
    }))).status, 200)
    const restoreAudit = await raw.get<{ detail: string }>("SELECT detail FROM audit WHERE action = 'restore' AND target = 't-p2'")
    assert.equal(restoreAudit?.detail, 'appeal granted')

    // 5. Atomic resolveReport (dismiss + remove) and dismissed theme-report resolution masking in /api/me/export
    const trRes = await app.fetch(new Request(ORIGIN + '/api/themes/t-p2/reports', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + aliceTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'other', detail: 'theme check' }),
    }))
    assert.equal(trRes.status, 201)
    const themeReportRow = (await raw.get<{ id: number }>("SELECT id FROM reports WHERE theme_id = 't-p2' ORDER BY id DESC LIMIT 1"))!
    assert.equal((await app.fetch(new Request(ORIGIN + `/api/admin/reports/${themeReportRow.id}/resolve`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'dismiss', note: 'private internal dismiss note' }),
    }))).status, 200)
    assert.equal((await app.fetch(new Request(ORIGIN + `/api/admin/reports/${themeReportRow.id}/resolve`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'dismiss', note: 'second dismiss' }),
    }))).status, 409)
    const expAfterThemeDismiss = await (await app.fetch(new Request(ORIGIN + '/api/me/export', { headers: { cookie: 'hs_session=' + aliceTok } }))).json() as {
      reports: { themes: Array<{ status: string; resolution: string | null }> }
    }
    assert.equal(expAfterThemeDismiss.reports.themes[0].status, 'dismissed')
    assert.equal(expAfterThemeDismiss.reports.themes[0].resolution, null)
  })

  it('P1-1: two-phase sweeping_until lease blocks concurrent submit() during R2 delete, protects leased blobs, and resets sweeping_until on R2 failure', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs, map } = makeMemoryBlobs()
    const config: Config = { adminLogins: [], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN }
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (1,?,?,?,?)', 'author1', 'Author1', 'user', AT)
    const tok = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(tok), 1, AT, '2027-01-01T00:00:00.000Z')

    // Pre-compute the exact media key for SAMPLE_WEBP by doing one dry upload on a separate DB or computing sha256.
    const pack = await makePack({ name: 'LeaseTest' })
    const webpSha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', SAMPLE_WEBP))].map(b => b.toString(16).padStart(2, '0')).join('')
    const mediaKey = `media/${webpSha}.webp`
    map.set(mediaKey, { data: SAMPLE_WEBP, contentType: 'image/webp' })
    const past = '2026-11-25T00:00:00.000Z'
    await raw.run("INSERT INTO blob_gc_deferred(blob_key,reason,deferred_at,not_before) VALUES (?,'account-delete',?,?)", mediaKey, past, past)

    // 1. Hook blobs.delete during sweepDeferredBlobs: while R2 delete is in-flight (`sweeping_until > now`),
    //    a concurrent submit() targeting the same mediaKey MUST reject with 409 without calling blobs.put or leaking leases!
    let putCalledDuringSweep = false
    let submitStatusDuringSweep = 0
    let submitErrorCode = ''
    let seenSweepingUntil: string | null = null
    const app = createApp({
      db: raw,
      blobs: {
        ...blobs,
        put: async (k, d, c) => {
          putCalledDuringSweep = true
          return blobs.put(k, d, c)
        },
      },
      config,
      now: () => new Date(AT),
    })
    const hookedSweepBlobs: Blobs = {
      ...blobs,
      delete: async key => {
        const row = await raw.get<{ sweeping_until: string | null }>('SELECT sweeping_until FROM blob_gc_deferred WHERE blob_key = ?', key)
        seenSweepingUntil = row?.sweeping_until ?? null
        const res = await app.fetch(new Request(ORIGIN + '/api/submissions', {
          method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok }, body: makeForm(pack),
        }))
        submitStatusDuringSweep = res.status
        submitErrorCode = ((await res.json()) as { error?: string }).error ?? ''
        await blobs.delete(key)
      },
    }
    const sweep1 = await sweepDeferredBlobs({ db: raw, blobs: hookedSweepBlobs, config }, AT)
    assert.equal(sweep1.deleted, 1)
    assert.equal(seenSweepingUntil, new Date(Date.parse(AT) + SWEEP_LEASE_MS).toISOString())
    assert.equal(submitStatusDuringSweep, 409, 'concurrent submit() must be rejected while R2 sweep lease is active')
    assert.equal(submitErrorCode, 'blob-gc-in-progress')
    assert.equal(putCalledDuringSweep, false, 'submit() must not write to R2 when blocked by active sweep lease')
    assert.equal((await raw.get<{ n: number }>('SELECT COUNT(*) AS n FROM blob_upload_leases'))!.n, 0, 'no partial leases left after 409')
    assert.equal(await raw.get('SELECT blob_key FROM blob_gc_deferred WHERE blob_key = ?', mediaKey), null)

    // 2. Conversely, if submit() acquires blob_upload_leases BEFORE sweepDeferredBlobs runs,
    //    sweepDeferredBlobs MUST NOT delete the leased blob (even during blobs.put)!
    map.set(mediaKey, { data: SAMPLE_WEBP, contentType: 'image/webp' })
    await raw.run("INSERT INTO blob_gc_deferred(blob_key,reason,deferred_at,not_before) VALUES (?,'account-delete',?,?)", mediaKey, past, past)
    let sweepDuringPutResult: { deleted: number; retained: number } | null = null
    const appWithMidSweep = createApp({
      db: raw,
      blobs: {
        ...blobs,
        put: async (k, d, c) => {
          await blobs.put(k, d, c)
          if (k === mediaKey && !sweepDuringPutResult) {
            sweepDuringPutResult = await sweepDeferredBlobs({ db: raw, blobs, config }, AT)
          }
        },
      },
      config,
      now: () => new Date(AT),
    })
    const subOk = await appWithMidSweep.fetch(new Request(ORIGIN + '/api/submissions', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + tok }, body: makeForm(pack),
    }))
    assert.equal(subOk.status, 201)
    assert.equal(sweepDuringPutResult!.deleted, 0)
    assert.equal(sweepDuringPutResult!.retained, 1)
    assert.equal(map.has(mediaKey), true, 'actively leased blob must survive concurrent sweep')

    // 3. When R2 delete throws transiently, sweepDeferredBlobs resets sweeping_until = NULL so a later cron retries cleanly.
    const orphanKey = `media/${'f'.repeat(64)}.png`
    map.set(orphanKey, { data: SAMPLE_PNG, contentType: 'image/png' })
    await raw.run("INSERT INTO blob_gc_deferred(blob_key,reason,deferred_at,not_before) VALUES (?,'account-delete',?,?)", orphanKey, past, past)
    let failDelete = true
    const flakyBlobs: Blobs = {
      ...blobs,
      delete: async key => {
        if (failDelete) throw new Error('simulated transient R2 delete failure')
        await blobs.delete(key)
      },
    }
    const failedSweep = await sweepDeferredBlobs({ db: raw, blobs: flakyBlobs, config }, AT)
    assert.equal(failedSweep.deleted, 0)
    const afterFailRow = await raw.get<{ blob_key: string; sweeping_until: string | null }>('SELECT blob_key, sweeping_until FROM blob_gc_deferred WHERE blob_key = ?', orphanKey)
    assert.ok(afterFailRow, 'failed R2 delete must keep row in blob_gc_deferred')
    assert.equal(afterFailRow.sweeping_until, null, 'failed R2 delete must reset sweeping_until to NULL')
    assert.equal(map.has(orphanKey), true)

    failDelete = false
    const retrySweep = await sweepDeferredBlobs({ db: raw, blobs: flakyBlobs, config }, AT)
    assert.equal(retrySweep.deleted, 1)
    assert.equal(map.has(orphanKey), false)
    assert.equal(await raw.get('SELECT blob_key FROM blob_gc_deferred WHERE blob_key = ?', orphanKey), null)
  })

  it('P1-3: deleteMe retries remote-deleted progress, deleteLocalAccount atomically enqueues all R2 keys (including mid-flight & AI jobs) without throwing 500 on R2 error, and sweepDeferredBlobs respects ai_image_jobs', async () => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs, map } = makeMemoryBlobs()

    const seconds = Math.floor(Date.parse(AT) / 1000)
    const uid = 'fb-uid-retry-1', email = 'retry@example.com'
    const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
    const jwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'rk1', alg: 'RS256', use: 'sig' }
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
    const payload = `${enc({ alg: 'RS256', kid: 'rk1' })}.${enc({ aud: 'proj-r', iss: 'https://securetoken.google.com/proj-r', sub: uid, iat: seconds, auth_time: seconds, exp: seconds + 3600, email, email_verified: true, firebase: { sign_in_provider: 'password' } })}`
    const idToken = `${payload}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(payload))).toString('base64url')}`

    let remoteDeleted = false
    const fetcher: typeof fetch = async input => {
      const u = String(input)
      if (u.includes('/jwk/')) return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=300' } })
      if (u.includes('accounts:lookup')) return Response.json({ users: remoteDeleted ? [] : [{ localId: uid, email, emailVerified: true, disabled: false, validSince: String(seconds), passwordUpdatedAt: seconds * 1000 }] })
      if (u.includes('signInWithPassword')) return Response.json({ localId: uid, idToken, refreshToken: 'r', expiresIn: '3600' })
      if (u.includes('accounts:delete')) { remoteDeleted = true; return Response.json({}) }
      throw new Error('Unexpected fetch: ' + u)
    }

    // 1. Simulate ALL 3 post-remote-delete progress attempts failing AND deleteLocalAccount batch failing,
    //    then D1 recovering for the catch-block retry -> status MUST become 'remote-deleted' (never stranded in 'confirmed')!
    let remoteDeletedRunCalls = 0
    let failLocalBatch = true
    const flakyDb: Db = {
      get: (s, ...p) => raw.get(s, ...p),
      all: (s, ...p) => raw.all(s, ...p),
      run: async (sql, ...p) => {
        if (sql.includes('INSERT INTO account_deletion_jobs') && p.includes('remote-deleted')) {
          remoteDeletedRunCalls++
          if (remoteDeletedRunCalls <= 3) throw new Error('simulated transient D1 blip recording remote-deleted')
        }
        return raw.run(sql, ...p)
      },
      batch: async stmts => {
        if (failLocalBatch && stmts.some(s => s.sql.includes('DELETE FROM users WHERE id = ?'))) {
          throw new Error('simulated D1 batch failure')
        }
        return raw.batch(stmts)
      },
    }
    const config: Config = { adminLogins: [], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN, firebaseApiKey: 'fb-k', firebaseProjectId: 'proj-r' }
    const app = createApp({ db: flakyDb, blobs, config, fetch: fetcher, now: () => new Date(AT) })

    await raw.run("INSERT INTO users(id,login,name,role,created_at) VALUES (101,'zombie-guard','ZG','user',?)", AT)
    await raw.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('firebase',?,101,'email',?,?)", uid, AT, AT)
    const tok101 = randomToken(), tokHash101 = await sha256Text(tok101)
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,101,?,?)', tokHash101, AT, '2027-01-01T00:00:00.000Z')
    await raw.run('INSERT INTO email_auth_sessions(token_hash,user_id,firebase_uid) VALUES (?,101,?)', tokHash101, uid)

    const delFail = await app.fetch(new Request(ORIGIN + '/api/me', {
      method: 'DELETE',
      headers: { origin: ORIGIN, cookie: 'hs_session=' + tok101, authorization: 'Bearer ' + idToken, 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'zombie-guard', password: 'password123' }),
    }), { clientIp: '203.0.113.11' })
    assert.equal(delFail.status, 500)
    assert.equal(remoteDeleted, true)
    assert.equal(remoteDeletedRunCalls, 4, 'must retry 3x after Firebase delete AND retry in catch block on deleteLocalAccount failure')
    const jobRow = await raw.get<{ status: string }>('SELECT status FROM account_deletion_jobs WHERE user_id = 101')
    assert.equal(jobRow?.status, 'remote-deleted', 'Firebase-deleted user must never remain stranded in confirmed state')

    // Passwordless recovery now succeeds!
    failLocalBatch = false
    const delRecover = await app.fetch(new Request(ORIGIN + '/api/me', {
      method: 'DELETE',
      headers: { origin: ORIGIN, cookie: 'hs_session=' + tok101, 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'zombie-guard' }),
    }), { clientIp: '203.0.113.11' })
    assert.equal(delRecover.status, 200)
    assert.equal(await raw.get('SELECT id FROM users WHERE id = 101'), null)

    // 2. deleteLocalAccount atomically enqueues versions (pack_key, picture_key), version_media, AND ai_image_jobs
    //    even if passed empty preflight assets (simulating mid-flight upload/AI job), AND R2 delete failure on
    //    post-delete AI cleanup NEVER throws 500 or omits Set-Cookie logout headers!
    await raw.run("INSERT INTO users(id,login,name,role,created_at) VALUES (102,'r2-resilient','R2','user',?)", AT)
    const tok102 = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,102,?,?)', await sha256Text(tok102), AT, '2027-01-01T00:00:00.000Z')
    const midPack = `packs/${'1'.repeat(64)}.zip`
    const midPic = `media/${'2'.repeat(64)}.webp`
    const midSticker = `media/${'3'.repeat(64)}.png`
    await raw.run("INSERT INTO themes(id,owner_id,status,created_at) VALUES ('t-mid-r2',102,'listed',?)", AT)
    await raw.run(
      `INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
       VALUES (1020,'t-mid-r2','1.0.0','approved','Mid','cc0','s',?,'h1',10,?,?,'[]',?)`,
      midPack, midPic, JSON.stringify({ stickers: [{ key: midSticker }] }), AT,
    )
    const aiKeys = Array.from({ length: 7 }, (_, i) => `ai-jobs/job-${i}.webp`)
    for (let i = 0; i < aiKeys.length; i++) {
      await raw.run(
        `INSERT INTO ai_image_jobs(id,user_id,day,status,provider,model,prompt_hash,image_key,created_at,updated_at)
         VALUES (?,102,'2026-11-28','succeeded','openai','gpt-image-1','ph',?,?,?)`,
        `job-${i}`, aiKeys[i], AT, AT,
      )
      map.set(aiKeys[i], { data: SAMPLE_WEBP, contentType: 'image/webp' })
    }
    for (const k of [midPack, midPic, midSticker]) map.set(k, { data: SAMPLE_WEBP, contentType: 'application/octet-stream' })

    // Also add an active AI image belonging to another user (103) and verify sweepDeferredBlobs skips it!
    await raw.run("INSERT INTO users(id,login,name,role,created_at) VALUES (103,'active-ai','ActiveAI','user',?)", AT)
    const activeAiKey = 'ai-jobs/active-103.webp'
    await raw.run(
      `INSERT INTO ai_image_jobs(id,user_id,day,status,provider,model,prompt_hash,image_key,created_at,updated_at)
       VALUES ('job-active-103',103,'2026-11-28','succeeded','openai','gpt-image-1','ph',?,?,?)`,
      activeAiKey, AT, AT,
    )
    map.set(activeAiKey, { data: SAMPLE_WEBP, contentType: 'image/webp' })
    await raw.run("INSERT INTO blob_gc_deferred(blob_key,reason,deferred_at,not_before) VALUES (?,'stale-check',?,?)", activeAiKey, AT, AT)

    let immediateDeleteAttempts = 0
    const throwingDeleteBlobs: Blobs = {
      ...blobs,
      delete: async key => {
        immediateDeleteAttempts++
        if (key === aiKeys[0]) throw new Error('simulated transient R2 delete failure on AI image')
        await blobs.delete(key)
      },
    }
    const appR2Resilient = createApp({ db: raw, blobs: throwingDeleteBlobs, config, now: () => new Date(AT) })
    const del102 = await appR2Resilient.fetch(new Request(ORIGIN + '/api/me', {
      method: 'DELETE',
      headers: { origin: ORIGIN, cookie: 'hs_session=' + tok102, 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'r2-resilient' }),
    }))
    assert.equal(del102.status, 200, 'transient R2 failure during AI image cleanup must not return 500 after D1 commit')
    const setCookies = del102.headers.getSetCookie()
    assert.ok(setCookies.some(c => c.startsWith('hs_session=;') && c.includes('Max-Age=0')), 'logout Set-Cookie header must still be emitted')
    assert.equal(immediateDeleteAttempts, 5, 'best-effort immediate AI image cleanup must be capped at 5 per request')
    assert.equal(await raw.get('SELECT id FROM users WHERE id = 102'), null)
    // Shared theme keys were atomically enqueued into blob_gc_deferred with 24h cooling-off;
    // failed aiKeys[0] and excess aiKeys[5..6] remain in blob_gc_deferred with not_before = AT.
    for (const k of [midPack, midPic, midSticker]) {
      const r = await raw.get<{ not_before: string }>('SELECT not_before FROM blob_gc_deferred WHERE blob_key = ?', k)
      assert.ok(r && r.not_before > AT, `shared key ${k} must be deferred with grace period`)
    }
    for (const k of [aiKeys[0], aiKeys[5], aiKeys[6]]) {
      const r = await raw.get<{ not_before: string }>('SELECT not_before FROM blob_gc_deferred WHERE blob_key = ?', k)
      assert.equal(r?.not_before, AT, `uncleaned private AI key ${k} must remain immediately sweepable`)
    }
    // Sweep at AT: reaps orphaned aiKeys[0], aiKeys[5], aiKeys[6], while preserving activeAiKey (still in ai_image_jobs)!
    const aiSweep = await sweepDeferredBlobs({ db: raw, blobs, config }, AT, { limit: 20 })
    assert.equal(aiSweep.deleted, 3)
    assert.equal(aiSweep.retained, 1)
    assert.equal(map.has(activeAiKey), true, 'sweepDeferredBlobs must never delete an ai_image_jobs-referenced blob')
    for (const k of aiKeys) assert.equal(map.has(k), false, `orphaned AI image ${k} must be reaped`)

    // Also test direct deleteLocalAccount with empty assets (simulating mid-flight theme & AI job created after readAccountAssets)
    await raw.run("INSERT INTO users(id,login,name,role,created_at) VALUES (104,'midflight-r2','MR2','user',?)", AT)
    const mfPack = `packs/${'4'.repeat(64)}.zip`
    const mfAi = 'ai-jobs/midflight-104.webp'
    await raw.run("INSERT INTO themes(id,owner_id,status,created_at) VALUES ('t-mf-104',104,'listed',?)", AT)
    await raw.run(
      `INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at)
       VALUES (1040,'t-mf-104','1.0.0','approved','MF','cc0','s',?,'h4',10,NULL,'{}','[]',?)`,
      mfPack, AT,
    )
    await raw.run(
      `INSERT INTO ai_image_jobs(id,user_id,day,status,provider,model,prompt_hash,image_key,created_at,updated_at)
       VALUES ('job-mf-104',104,'2026-11-28','succeeded','openai','gpt-image-1','ph',?,?,?)`,
      mfAi, AT, AT,
    )
    await deleteLocalAccount({ db: raw, blobs, config }, 104, AT, { themes: 0, files: [], aiImageKeys: [] })
    assert.ok(await raw.get('SELECT blob_key FROM blob_gc_deferred WHERE blob_key = ?', mfPack), 'mid-flight pack_key captured via SQL')
    assert.ok(await raw.get('SELECT blob_key FROM blob_gc_deferred WHERE blob_key = ?', mfAi), 'mid-flight ai image_key captured via SQL')
  })

  it('P2-1/P2-2/P2-3/P2-4/P3-1/Obs: export hides internal mod notes, media cache revokes on takedown with ETag/304 & zero-buffer HEAD, migrations upgrade cleanly, error logs redact secrets, and cron respects 2/8 limits', async t => {
    const raw: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(raw)
    await migrate(raw)
    const { blobs, map, getCalls, resetGetCalls } = makeMemoryBlobs()
    let headCalls = 0
    const blobsWithHead: Blobs & { head(key: string): Promise<{ contentType: string; size?: number } | null> } = {
      ...blobs,
      head: async key => {
        headCalls++
        const found = map.get(key)
        return found ? { contentType: found.contentType, size: found.data.length } : null
      },
    }
    const config: Config = { adminLogins: ['mod'], devLogin: false, secret: 's'.repeat(32), publicOrigin: ORIGIN }
    const app = createApp({ db: raw, blobs: blobsWithHead, config, now: () => new Date(AT) })

    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (1,?,?,?,?)', 'reporter', 'Rep', 'user', AT)
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES (2,?,?,?,?)', 'mod', 'Mod', 'admin', AT)
    const repTok = randomToken(), modTok = randomToken()
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(repTok), 1, AT, '2027-01-01T00:00:00.000Z')
    await raw.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', await sha256Text(modTok), 2, AT, '2027-01-01T00:00:00.000Z')
    const mediaSlug = `${'e'.repeat(64)}.webp`
    const mediaKey = `media/${mediaSlug}`
    await blobs.put(mediaKey, SAMPLE_WEBP, 'image/webp')
    await raw.run("INSERT INTO themes(id,owner_id,status,current_version_id,created_at) VALUES ('t-priv',2,'listed',1,?)", AT)
    await raw.run(
      `INSERT INTO versions(id,theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,picture_key,summary,checks,submitted_at,reviewed_at)
       VALUES (1,'t-priv','1.0.0','approved','PrivTheme','cc0','s','packs/p.zip','hp',10,?,'{}','[]',?,?)`,
      mediaKey, AT, AT,
    )

    // 1. P2-1: GET /api/me/export NEVER leaks internal moderator notes on hidden comment reports or dismissed/restored theme reports
    const cRes = await app.fetch(new Request(ORIGIN + '/api/themes/t-priv/comments', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'hello' }),
    }))
    const commentId = (await cRes.json() as { comment: { id: string } }).comment.id
    const crRes = await app.fetch(new Request(ORIGIN + `/api/comments/${commentId}/reports`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + repTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'spam', detail: 'bad' }),
    }))
    const crId = (await crRes.json() as { report: { id: string } }).report.id
    assert.equal((await app.fetch(new Request(ORIGIN + `/api/admin/comment-reports/${crId}/resolve`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'hide', detail: 'INTERNAL_HIDDEN_COMMENT_NOTE' }),
    }))).status, 200)

    assert.equal((await app.fetch(new Request(ORIGIN + '/api/themes/t-priv/reports', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + repTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'copyright', detail: 'stolen' }),
    }))).status, 201)
    const trId = (await raw.get<{ id: number }>("SELECT id FROM reports WHERE theme_id = 't-priv' ORDER BY id DESC LIMIT 1"))!.id
    assert.equal((await app.fetch(new Request(ORIGIN + `/api/admin/reports/${trId}/resolve`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'remove', note: 'PUBLIC_REMOVAL_REASON' }),
    }))).status, 200)
    // Inject a distinct private internal note in reports.resolution to verify export reads only public themes.removed_reason
    await raw.run("UPDATE reports SET resolution = 'PRIVATE_MOD_REPORT_NOTE' WHERE id = ?", trId)

    const expWhileRemovedText = await (await app.fetch(new Request(ORIGIN + '/api/me/export', { headers: { cookie: 'hs_session=' + repTok } }))).text()
    assert.equal(expWhileRemovedText.includes('INTERNAL_HIDDEN_COMMENT_NOTE'), false, 'hidden comment report internal note must never leak')
    assert.equal(expWhileRemovedText.includes('PRIVATE_MOD_REPORT_NOTE'), false, 'private reports.resolution must never leak')
    const expWhileRemoved = JSON.parse(expWhileRemovedText) as {
      reports: { themes: Array<{ status: string; resolution: string | null }>; comments: Array<{ status: string; resolution: string | null }> }
    }
    assert.equal(expWhileRemoved.reports.comments[0].status, 'hidden')
    assert.equal(expWhileRemoved.reports.comments[0].resolution, null)
    assert.equal(expWhileRemoved.reports.themes[0].status, 'resolved')
    assert.equal(expWhileRemoved.reports.themes[0].resolution, 'PUBLIC_REMOVAL_REASON')

    // Restore the theme -> even the prior removal reason must no longer appear on the theme report export!
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/admin/themes/t-priv/restore', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'restored after review' }),
    }))).status, 200)
    const expAfterRestoreText = await (await app.fetch(new Request(ORIGIN + '/api/me/export', { headers: { cookie: 'hs_session=' + repTok } }))).text()
    assert.equal(expAfterRestoreText.includes('PUBLIC_REMOVAL_REASON'), false)
    assert.equal(expAfterRestoreText.includes('PRIVATE_MOD_REPORT_NOTE'), false)
    const expAfterRestore = JSON.parse(expAfterRestoreText) as { reports: { themes: Array<{ resolution: string | null }> } }
    assert.equal(expAfterRestore.reports.themes[0].resolution, null)

    // 2. P2-2 & Obs 3: GET /api/media/:key sets bounded revocable cache + ETag, returns 304 on If-None-Match (0 R2 reads),
    //    returns 404 on If-None-Match after takedown, and HEAD uses zero-buffer blobs.head()!
    resetGetCalls()
    headCalls = 0
    const mediaGet = await app.fetch(new Request(ORIGIN + '/api/media/' + mediaSlug))
    assert.equal(mediaGet.status, 200)
    assert.equal(mediaGet.headers.get('cache-control'), 'public, max-age=3600, must-revalidate')
    assert.equal((mediaGet.headers.get('cache-control') ?? '').includes('immutable'), false)
    assert.equal(mediaGet.headers.get('etag'), `"${mediaSlug}"`)
    assert.equal(getCalls(), 1)

    // Conditional GET with matching ETag -> 304 with ZERO R2 reads!
    resetGetCalls()
    headCalls = 0
    const media304 = await app.fetch(new Request(ORIGIN + '/api/media/' + mediaSlug, {
      headers: { 'if-none-match': `"${mediaSlug}"` },
    }))
    assert.equal(media304.status, 304)
    assert.equal(media304.headers.get('etag'), `"${mediaSlug}"`)
    assert.equal(media304.headers.get('cache-control'), 'public, max-age=3600, must-revalidate')
    assert.equal(getCalls(), 0, '304 response must incur zero R2 body reads')
    assert.equal(headCalls, 0)

    // HEAD /api/media/:key uses blobs.head() without calling blobs.get()!
    resetGetCalls()
    headCalls = 0
    const mediaHead = await app.fetch(new Request(ORIGIN + '/api/media/' + mediaSlug, { method: 'HEAD' }))
    assert.equal(mediaHead.status, 200)
    assert.equal(mediaHead.headers.get('content-length'), String(SAMPLE_WEBP.length))
    assert.equal(mediaHead.headers.get('etag'), `"${mediaSlug}"`)
    assert.equal(await mediaHead.text(), '')
    assert.equal(headCalls, 1)
    assert.equal(getCalls(), 0, 'HEAD /api/media/:key must not buffer R2 body')

    // HEAD /api/ai/jobs/:id/image uses blobs.head() without calling blobs.get()!
    const aiHeadKey = 'ai-jobs/head-check.webp'
    await blobs.put(aiHeadKey, SAMPLE_WEBP, 'image/webp')
    await raw.run(
      `INSERT INTO ai_image_jobs(id,user_id,day,status,provider,model,prompt_hash,image_key,mime_type,created_at,updated_at)
       VALUES ('ai_head_1',1,'2026-11-28','succeeded','openai','gpt-image-1','ph',?,'image/webp',?,?)`,
      aiHeadKey, AT, AT,
    )
    resetGetCalls()
    headCalls = 0
    const aiHead = await app.fetch(new Request(ORIGIN + '/api/ai/jobs/ai_head_1/image', {
      method: 'HEAD', headers: { cookie: 'hs_session=' + repTok },
    }))
    assert.equal(aiHead.status, 200)
    assert.equal(aiHead.headers.get('content-length'), String(SAMPLE_WEBP.length))
    assert.equal(aiHead.headers.get('cache-control'), 'private, no-store')
    assert.equal(await aiHead.text(), '')
    assert.equal(headCalls, 1)
    assert.equal(getCalls(), 0, 'HEAD /api/ai/jobs/:id/image must not buffer R2 body')

    // Takedown the theme -> conditional GET with previously valid If-None-Match MUST return 404 (not 304)!
    assert.equal((await app.fetch(new Request(ORIGIN + '/api/admin/themes/t-priv/remove', {
      method: 'POST', headers: { origin: ORIGIN, cookie: 'hs_session=' + modTok, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'taken down' }),
    }))).status, 200)
    resetGetCalls()
    const mediaRevoked = await app.fetch(new Request(ORIGIN + '/api/media/' + mediaSlug, {
      headers: { 'if-none-match': `"${mediaSlug}"` },
    }))
    assert.equal(mediaRevoked.status, 404, 'taken-down media must return 404 on If-None-Match revalidation')
    assert.equal(getCalls(), 0)

    // 3. P2-3 & P2-4: migrate() idempotently adds sweeping_until on pre-upgrade DB, and manual SQL does NOT skip migrate()
    const preUpgrade: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(preUpgrade)
    await preUpgrade.batch([
      { sql: 'CREATE TABLE users (id INTEGER PRIMARY KEY, github_id INTEGER UNIQUE, login TEXT NOT NULL UNIQUE, name TEXT, avatar_url TEXT, role TEXT NOT NULL DEFAULT \'user\', dev INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)', params: [] },
      { sql: 'CREATE TABLE themes (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT \'unlisted\', current_version_id INTEGER, removed_reason TEXT, removed_at TEXT, created_at TEXT NOT NULL)', params: [] },
      { sql: 'CREATE TABLE versions (id INTEGER PRIMARY KEY, theme_id TEXT NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT \'\', tags TEXT NOT NULL DEFAULT \'[]\', license TEXT NOT NULL, source_note TEXT NOT NULL, has_people INTEGER NOT NULL DEFAULT 0, people_note TEXT NOT NULL DEFAULT \'\', remix_of TEXT, pack_key TEXT NOT NULL, pack_sha256 TEXT NOT NULL, pack_bytes INTEGER NOT NULL, picture_key TEXT, summary TEXT NOT NULL, checks TEXT NOT NULL, submitted_at TEXT NOT NULL, reviewed_at TEXT, reviewer_id INTEGER, review_reason TEXT, UNIQUE(theme_id, version))', params: [] },
      { sql: 'CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_id INTEGER, actor_login TEXT, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL DEFAULT \'\')', params: [] },
      { sql: 'CREATE TABLE blob_gc_deferred (blob_key TEXT PRIMARY KEY, reason TEXT NOT NULL, deferred_at TEXT NOT NULL, not_before TEXT NOT NULL)', params: [] },
      { sql: 'CREATE TABLE schema_meta (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)', params: [] },
      { sql: 'INSERT INTO schema_meta (id, version) VALUES (1, 2026112802)', params: [] },
    ])
    await migrate(preUpgrade)
    const gcCols = await preUpgrade.all<{ name: string }>('PRAGMA table_info(blob_gc_deferred)')
    assert.ok(gcCols.some(c => c.name === 'sweeping_until'), 'migrate() must add sweeping_until to pre-upgrade blob_gc_deferred')
    assert.equal((await preUpgrade.get<{ version: number }>('SELECT version FROM schema_meta WHERE id = 1'))?.version, SCHEMA_VERSION)
    // Idempotent re-run
    await migrate(preUpgrade)

    // Applying 2026-11-28-version-media-and-rank.sql on a legacy DB must NOT prevent runtime migrate() from creating all tables!
    const sqlThenMigrate = new DatabaseSync(':memory:')
    try {
      sqlThenMigrate.exec(`
        CREATE TABLE users (id INTEGER PRIMARY KEY, github_id INTEGER UNIQUE, login TEXT NOT NULL UNIQUE, name TEXT, avatar_url TEXT, role TEXT NOT NULL DEFAULT 'user', dev INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
        CREATE TABLE themes (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'unlisted', current_version_id INTEGER, removed_reason TEXT, removed_at TEXT, created_at TEXT NOT NULL);
        CREATE TABLE versions (id INTEGER PRIMARY KEY, theme_id TEXT NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', license TEXT NOT NULL, source_note TEXT NOT NULL, has_people INTEGER NOT NULL DEFAULT 0, people_note TEXT NOT NULL DEFAULT '', remix_of TEXT, pack_key TEXT NOT NULL, pack_sha256 TEXT NOT NULL, pack_bytes INTEGER NOT NULL, picture_key TEXT, summary TEXT NOT NULL, checks TEXT NOT NULL, submitted_at TEXT NOT NULL, reviewed_at TEXT, reviewer_id INTEGER, review_reason TEXT, UNIQUE(theme_id, version));
        CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_id INTEGER, actor_login TEXT, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
      `)
      sqlThenMigrate.exec(readFileSync(new URL('../migrations/2026-11-28-version-media-and-rank.sql', import.meta.url), 'utf8'))
      const wrappedSqlDb: Db = {
        get: async <T>(sql: string, ...p: SqlValue[]) => (sqlThenMigrate.prepare(sql).get(...p) as T | undefined) ?? null,
        all: async <T>(sql: string, ...p: SqlValue[]) => sqlThenMigrate.prepare(sql).all(...p) as T[],
        run: async (sql: string, ...p: SqlValue[]) => ({ changes: Number(sqlThenMigrate.prepare(sql).run(...p).changes) }),
        batch: async stmts => {
          sqlThenMigrate.exec('BEGIN IMMEDIATE')
          try { for (const s of stmts) sqlThenMigrate.prepare(s.sql).run(...s.params); sqlThenMigrate.exec('COMMIT') }
          catch (e) { sqlThenMigrate.exec('ROLLBACK'); throw e }
        },
      }
      await migrate(wrappedSqlDb)
      const tables = new Set((sqlThenMigrate.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(r => r.name))
      for (const required of ['auth_identities', 'review_settings', 'ai_image_jobs', 'blob_gc_deferred', 'user_bans', 'content_comments']) {
        assert.ok(tables.has(required), `migrate() after manual SQL must create ${required}`)
      }
      const postCols = sqlThenMigrate.prepare('PRAGMA table_info(blob_gc_deferred)').all() as Array<{ name: string }>
      assert.ok(postCols.some(c => c.name === 'sweeping_until'))
    } finally {
      sqlThenMigrate.close()
    }

    assert.ok(Array.isArray(AUTH_SCHEMA) && AUTH_SCHEMA.length >= 4)
    assert.ok(Array.isArray(REVIEW_SETTINGS_SCHEMA) && REVIEW_SETTINGS_SCHEMA.length >= 2)

    // 4. P3-1: sanitizeErrorForLog strips Bearer tokens, JWTs, API keys, URL secrets, newlines, truncates >200 chars, and never passes raw Error objects
    const secretErr = new Error(
      'Upstream failed with Authorization: Bearer super-secret-tok-12345 at https://user:pass@api.example.com/v1?api_key=sk-1234567890abcdef&token=abc '
      + 'jwt=eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sig '
      + 'x'.repeat(300),
    )
    const clean = sanitizeErrorForLog(secretErr)
    assert.equal(clean instanceof Error, false)
    assert.deepEqual(Object.keys(clean).sort(), ['message', 'name'])
    assert.equal(clean.name, 'Error')
    assert.ok(clean.message.length <= 200)
    for (const leaked of ['super-secret-tok-12345', 'user:pass', 'sk-1234567890abcdef', 'eyJhbGciOiJSUzI1NiJ9', 'token=abc']) {
      assert.equal(clean.message.includes(leaked), false, `must redact ${leaked}`)
    }
    assert.ok(clean.message.includes('Bearer [REDACTED]'))
    assert.deepEqual(sanitizeErrorForLog({ secret: 'raw-obj' }), { name: 'Error', message: 'non-error thrown' })

    // Verify worker.fetch config error logging uses sanitized plain object (no raw Error)
    const logged: unknown[][] = []
    t.mock.method(console, 'error', (...args: unknown[]) => { logged.push(args) })
    const badWorker = await worker.fetch(new Request(ORIGIN + '/api/health'), {
      DB: {} as D1Database, PACKS: {} as R2Bucket, ASSETS: { fetch: async () => new Response('ok') },
      SECRET: 'short',
    } as WorkerEnv)
    assert.equal(badWorker.status, 500)
    assert.ok(logged.length >= 1)
    const workerLogObj = logged[0][1] as Record<string, unknown>
    assert.equal(workerLogObj instanceof Error, false)
    assert.deepEqual(Object.keys(workerLogObj).sort(), ['message', 'name'])

    // 5. Obs 1 & Obs 3: worker.scheduled() enforces lowered batch limit (blobLimit: 8) and r2() adapter exposes zero-buffer head()
    const cronDb: Db & { close(): void } = openSqlite(':memory:')
    openDbs.push(cronDb)
    await migrate(cronDb)
    const past = '2026-11-25T00:00:00.000Z'
    const cronMap = new Map<string, { data: Uint8Array; contentType: string }>()
    for (let i = 0; i < 12; i++) {
      const k = `packs/${i.toString(16).padStart(64, '0')}.zip`
      cronMap.set(k, { data: new Uint8Array([1, 2, 3]), contentType: 'application/zip' })
      await cronDb.run("INSERT INTO blob_gc_deferred(blob_key,reason,deferred_at,not_before) VALUES (?,'account-delete',?,?)", k, past, past)
    }
    const fakeD1: D1Database = {
      prepare(sql: string) {
        let bound: SqlValue[] = []
        const st = {
          bind(...vals: SqlValue[]) { bound = vals; return st },
          first: <T>() => cronDb.get<T>(sql, ...bound),
          all: async <T>() => ({ results: await cronDb.all<T>(sql, ...bound) }),
          run: async () => ({ meta: { changes: (await cronDb.run(sql, ...bound)).changes } }),
          _sql: sql,
          _bound: () => bound,
        }
        return st
      },
      batch: async (stmts: Array<{ _sql?: string; _bound?: () => SqlValue[] }>) => {
        await cronDb.batch(stmts.map(s => ({ sql: s._sql ?? '', params: s._bound?.() ?? [] })))
        return []
      },
    }
    let r2GetCalls = 0
    let r2HeadCalls = 0
    const fakeR2: R2Bucket = {
      put: async (k, v, o) => { cronMap.set(k, { data: new Uint8Array(v), contentType: o?.httpMetadata?.contentType ?? 'application/octet-stream' }) },
      get: async k => { r2GetCalls++; const x = cronMap.get(k); return x ? { arrayBuffer: async () => x.data.buffer.slice(x.data.byteOffset, x.data.byteOffset + x.data.byteLength), size: x.data.length, httpMetadata: { contentType: x.contentType } } : null },
      head: async k => { r2HeadCalls++; const x = cronMap.get(k); return x ? { size: x.data.length, httpMetadata: { contentType: x.contentType } } : null },
      delete: async k => { cronMap.delete(k) },
    }
    const r2Adapter = r2(fakeR2)
    const sampleKey = `packs/${(0).toString(16).padStart(64, '0')}.zip`
    const headMeta = await r2Adapter.head!(sampleKey)
    assert.deepEqual(headMeta, { contentType: 'application/zip', size: 3 })
    assert.equal(r2HeadCalls, 1)
    assert.equal(r2GetCalls, 0)

    const schedReport = await worker.scheduled(
      { scheduledTime: Date.parse(AT), cron: '0 3 * * *' },
      { DB: fakeD1, PACKS: fakeR2, ASSETS: { fetch: async () => new Response('ok') }, SECRET: 's'.repeat(32), PUBLIC_ORIGIN: ORIGIN },
    )
    assert.equal(schedReport.sweptBlobs.checked, 8, 'worker.scheduled must cap blob sweep batch at 8 to stay within Workers subrequest budget')
    assert.equal(schedReport.sweptBlobs.deleted, 8)
  })
})
