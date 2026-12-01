// Dedicated regression suite for Backend API, D1/R2, Auth, Security Headers, Node Server,
// Worker Cold-Start Budget, and Personal Data Export remediations (B1-B6).
import { strict as assert } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, it } from 'node:test'
import { buildThemePack, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { createApp, MAX_UPLOAD_BYTES } from '../src/app.ts'
import {
  DEFAULT_BLOB_GC_GRACE_MS,
  deleteLocalAccount,
  drainPendingAccountDeletions,
  recordAccountDeletionProgress,
  resumePendingAccountDeletion,
  runScheduledMaintenance,
  sweepDeferredBlobs,
} from '../src/account-deletion.ts'
import { assertSameOrigin, isLocalHost, randomToken, readJson, sha256Text } from '../src/http.ts'
import { migrate, versionRank } from '../src/schema.ts'
import { createAuthService } from '../src/auth-service.ts'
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
        if (!racedOnce && sql.includes('DELETE FROM blob_gc_deferred') && sql.includes('NOT EXISTS')) {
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
    // 1. Security headers & HSTS
    assert.match(SECURITY_HEADERS['content-security-policy'], /object-src 'none'/)
    assert.match(headersFile(), /strict-transport-security:\s*max-age=31536000; includeSubDomains/i)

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
    assert.equal((await raw.get<{ version: number }>('SELECT version FROM schema_meta WHERE id = 1'))?.version, 2026112802)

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
      const metaRow = leg.prepare('SELECT version FROM schema_meta WHERE id = 1').get() as { version: number }
      assert.equal(metaRow.version, 2026112802)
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
})
