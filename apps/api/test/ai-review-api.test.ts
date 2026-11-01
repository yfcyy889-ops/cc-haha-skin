import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../src/app.ts'
import { randomToken, sha256Text } from '../src/http.ts'
// @ts-ignore — plain JS storage adapter
import { openSqlite } from '../node/storage.mjs'

test('AI review HTTP routes are administrator-only and advice cannot publish a work', async () => {
  const db = openSqlite(':memory:')
  const origin = 'https://skin.test'
  const at = '2026-10-31T00:00:00.000Z'
  const app = createApp({ db, blobs: { async put() {}, async get() { return null }, async delete() {} },
    config: { adminLogins: [], devLogin: false, secret: 'local-test' }, now: () => new Date(at) })
  const cookies: Record<string, string> = {}
  const call = (method: string, path: string, user?: string, body?: unknown, source = origin) => app.fetch(new Request(origin + path, {
    method, headers: { ...(user ? { cookie: cookies[user] } : {}), ...(method !== 'GET' ? { origin: source, 'content-type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
  try {
    await call('GET', '/api/health')
    for (const [id, login, role] of [[1, 'owner', 'user'], [2, 'reader', 'user'], [3, 'admin', 'admin']] as const) {
      await db.run('INSERT INTO users(id,login,role,created_at) VALUES(?,?,?,?)', id, login, role, at)
      const token = randomToken(); cookies[login] = 'hs_session=' + token
      await db.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)', await sha256Text(token), id, at, '2027-01-01T00:00:00.000Z')
    }
    await db.run("INSERT INTO themes(id,owner_id,created_at) VALUES('pending',1,?)", at)
    await db.run(`INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at)
      VALUES('pending','1.0.0','pending','Local fixture','remix','Original','packs/local',?,3,'{}','[]',?)`, 'a'.repeat(64), at)
    for (const user of [undefined, 'reader', 'owner']) {
      assert.equal((await call('GET', '/api/admin/ai-review-bundle', user)).status, user ? 403 : 401)
      assert.equal((await call('POST', '/api/admin/ai-review-advice', user, { admin: true })).status, user ? 403 : 401)
    }
    const packet = await (await call('GET', '/api/admin/ai-review-bundle', 'admin')).json() as any
    assert.equal(packet.total, 1)
    assert.equal(packet.items[0].packSha256, 'a'.repeat(64))
    assert.equal((await call('GET', '/api/admin/ai-review-bundle?limit=21', 'admin')).status, 400)
    const advice = { items: [{ versionId: packet.items[0].versionId, packSha256: 'a'.repeat(64), recommendation: 'approve', reasons: ['A human must check the image and source.'] }] }
    assert.equal((await call('POST', '/api/admin/ai-review-advice', 'admin', advice, 'https://elsewhere.test')).status, 403)
    const saved = await call('POST', '/api/admin/ai-review-advice', 'admin', advice)
    assert.equal(saved.status, 200)
    assert.deepEqual(await saved.json(), { saved: 1 })
    assert.equal((await db.get("SELECT status FROM versions WHERE theme_id='pending'")).status, 'pending')
    assert.equal((await db.get("SELECT current_version_id FROM themes WHERE id='pending'")).current_version_id, null)
    assert.equal((await call('POST', '/api/admin/ai-review-advice', 'admin', { items: [{ ...advice.items[0], status: 'approved' }] })).status, 400)
    assert.equal((await call('POST', '/api/admin/ai-review-advice', 'admin', { items: [{ ...advice.items[0], packSha256: 'b'.repeat(64) }] })).status, 409)
    assert.equal((await call('POST', '/api/admin/ai-review-advice', 'admin', { padding: 'x'.repeat(65537) })).status, 413)
  } finally { db.close() }
})
