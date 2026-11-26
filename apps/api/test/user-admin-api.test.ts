import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../src/app.ts'
import { DEFAULT_BLOB_GC_GRACE_MS, sweepDeferredBlobs } from '../src/account-deletion.ts'
import { migrate } from '../src/schema.ts'
import { randomToken, sha256Text } from '../src/http.ts'
import type { Blobs, Db } from '../src/types.ts'
// @ts-ignore — plain JS storage adapter
import { openSqlite } from '../node/storage.mjs'
const ORIGIN = 'https://skin.example', AT = new Date('2026-11-07T00:00:00Z')
async function setup() {
  const db = openSqlite(':memory:')
  await migrate(db)
  for (const [id, login, name, role] of [[1, 'owner', 'Owner', 'admin'], [2, 'x-fixture', 'Ordinary user', 'user'], [3, 'trusted', 'Trusted reviewer', 'user']] as const) {
    await db.run('INSERT INTO users(id,login,name,role,created_at) VALUES(?,?,?,?,?)', id, login, name, role, AT.toISOString())
    await db.run('INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES(?,?,?,?,?,?)', id === 3 ? 'github' : 'x', 'private-subject-' + id, id, login, AT.toISOString(), AT.toISOString())
  }
  const stored = new Map<string, { data: Uint8Array; contentType: string }>()
  const blobs: Blobs = {
    async put(key, data, contentType) { stored.set(key, { data, contentType }) },
    async get(key) { return stored.get(key) ?? null },
    async delete(key) { stored.delete(key) },
  }
  const app = createApp({ db, blobs, config: { adminLogins: ['trusted'], devLogin: false, secret: 'fixture', publicOrigin: ORIGIN }, now: () => AT, fetch: async () => { throw new Error('No external traffic allowed') } })
  async function session(id: number) {
    const token = randomToken()
    await db.run('INSERT INTO sessions VALUES(?,?,?,?)', await sha256Text(token), id, AT.toISOString(), new Date(AT.getTime() + 3600_000).toISOString())
    return 'hs_session=' + token
  }
  const admin = await session(1), ordinary = await session(2)
  const call = (path: string, cookie = '', body?: unknown, origin = ORIGIN) => app.fetch(new Request(ORIGIN + path, {
    method: body === undefined ? 'GET' : 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }))
  return { db, blobs, call, session, admin, ordinary, close: () => db.close() }
}
test('user administration HTTP boundaries enforce authority and literal paging/search without private fields', async () => {
  const s = await setup()
  try {
    assert.equal((await s.call('/api/admin/users')).status, 401)
    assert.equal((await s.call('/api/admin/users', s.ordinary)).status, 403)
    const response = await s.call('/api/admin/users?limit=1&offset=0', s.admin)
    assert.equal(response.status, 200)
    const page = await response.json()
    assert.equal(page.total, 3); assert.equal(page.items.length, 1)
    assert.ok(!JSON.stringify(page).includes('private-subject'))
    assert.ok(!JSON.stringify(page).includes('token_hash'))
    const searched = await (await s.call('/api/admin/users?q=Ordinary', s.admin)).json()
    assert.deepEqual(searched.items.map((user: { id: number }) => user.id), [2])
    assert.equal((await s.call('/api/admin/users/2/ban', s.admin, { reason: 'Fixture ban' }, 'https://other.invalid')).status, 403)
    for (const id of ['2x', '0', '-1', '2.5']) assert.equal((await s.call(`/api/admin/users/${id}/ban`, s.admin, { reason: 'Fixture ban' })).status, 400)
    assert.equal((await s.call('/api/admin/users/2/ban', s.admin, { reason: 'Fixture ban', role: 'admin' })).status, 400)
    assert.equal((await s.call('/api/admin/users/1/ban', s.admin, { reason: 'Fixture ban' })).status, 403)
    assert.equal((await s.call('/api/admin/users/3/ban', s.admin, { reason: 'Fixture ban' })).status, 403)
    assert.equal((await s.call('/api/admin/users/99/unban', s.admin, {})).status, 404)
    assert.equal((await s.call('/api/admin/users/2/role', s.admin, { role: 'admin' })).status, 404)
  } finally { s.close() }
})
test('user moderation HTTP actions revoke sessions and retain accounts, with an auditable recovery path', async () => {
  const s = await setup()
  try {
    assert.equal((await s.call('/api/admin/users/2/ban', s.admin, { reason: 'Fixture moderation' })).status, 200)
    assert.equal((await (await s.call('/api/me', s.ordinary)).json()).user, null)
    const banned = await (await s.call('/api/admin/users?status=banned', s.admin)).json()
    assert.deepEqual(banned.items.map((user: { id: number }) => user.id), [2])
    assert.equal((await s.call('/api/admin/users/2/unban', s.admin, {})).status, 200)
    assert.equal((await (await s.call('/api/me', s.ordinary)).json()).user, null, 'Unban cannot revive a revoked session')
    const fresh = await s.session(2)
    assert.equal((await (await s.call('/api/me', fresh)).json()).user.id, 2)
    assert.equal((await s.call('/api/admin/users/2/revoke-sessions', s.admin, {})).status, 200)
    assert.equal((await (await s.call('/api/me', fresh)).json()).user, null)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM users')).n, 3)
    const events = await s.db.all('SELECT action FROM audit ORDER BY id')
    assert.deepEqual(events.map((row: { action: string }) => row.action), ['user-ban', 'user-unban', 'user-revoke-sessions'])
  } finally { s.close() }
})

const DELETE_BODY = { confirm: '2', reason: '  Duplicate account  ' }
const SHARED_PACK = 'packs/shared'
const OWN_PACK = 'packs/own'
const SHARED_MEDIA = 'media/' + 'a'.repeat(64) + '.png'
const OWN_MEDIA = 'media/' + 'b'.repeat(64) + '.png'

async function seedDeletion(db: Db, blobs: Blobs) {
  const at = AT.toISOString()
  for (const [theme, owner, pack, picture, summary] of [
    ['target-work', 2, SHARED_PACK, SHARED_MEDIA, JSON.stringify({ stickers: [{ key: OWN_MEDIA }] })],
    ['survivor-work', 3, SHARED_PACK, null, JSON.stringify({ stickers: [{ key: SHARED_MEDIA }], note: 'prefix-' + OWN_MEDIA })],
  ] as const) {
    await db.run("INSERT INTO themes(id, owner_id, status, created_at) VALUES (?, ?, 'listed', ?)", theme, owner, at)
    await db.run(`INSERT INTO versions(theme_id, version, status, name, license, source_note, pack_key, pack_sha256, pack_bytes, picture_key, summary, checks, submitted_at)
      VALUES (?, '1.0.0', 'approved', ?, 'CC0-1.0', '', ?, 'hash', 1, ?, ?, '[]', ?)`, theme, theme, pack, picture, summary, at)
  }
  await db.run("INSERT INTO versions(theme_id, version, status, name, license, source_note, pack_key, pack_sha256, pack_bytes, summary, checks, submitted_at) VALUES ('target-work', '2.0.0', 'pending', 'Next version', 'CC0-1.0', '', ?, 'hash', 1, '{}', '[]', ?)", OWN_PACK, at)
  await db.run("INSERT INTO favorites(user_id, theme_id, created_at) VALUES (2, 'survivor-work', ?), (3, 'target-work', ?)", at, at)
  await db.run("INSERT INTO reports(theme_id, reporter_id, reason, created_at) VALUES ('survivor-work', 2, 'other', ?), ('target-work', 3, 'other', ?)", at, at)
  await db.run("INSERT INTO email_auth_sessions(token_hash, user_id, firebase_uid) SELECT token_hash, user_id, 'fixture-firebase' FROM sessions WHERE user_id=2")
  await db.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('firebase','fixture-firebase',2,'email',?,?)", at, at)
  for (const key of [SHARED_PACK, OWN_PACK, SHARED_MEDIA, OWN_MEDIA]) await blobs.put(key, new Uint8Array([1]), 'application/octet-stream')
}

test('permanent account deletion validates authorization, protection, and the exact typed confirmation', async () => {
  const s = await setup()
  try {
    await s.db.run("INSERT INTO users(id,login,role,created_at) VALUES(4,'explicit-admin','admin',?)", AT.toISOString())
    const remove = (id: string, cookie: string, body: unknown = DELETE_BODY, origin = ORIGIN) => s.call('/api/admin/users/' + id + '/delete', cookie, body, origin)
    assert.equal((await remove('2', '')).status, 401)
    assert.equal((await remove('2', s.ordinary)).status, 403)
    assert.equal((await remove('2', s.admin, DELETE_BODY, 'https://other.invalid')).status, 403)
    for (const id of ['0', '-1', '2x', '2.5', '02', '2%20', '9007199254740992']) {
      assert.equal((await remove(id, s.admin)).status, 400, id)
    }
    for (const body of [
      null, [], {}, { reason: 'Valid reason' },
      { confirm: '3', reason: 'Valid reason' }, { confirm: 2, reason: 'Valid reason' },
      { confirm: ' 2 ', reason: 'Valid reason' }, { confirm: '2', reason: ' a ' },
      { confirm: '2', reason: 'a'.repeat(501) }, { ...DELETE_BODY, role: 'admin' },
    ]) assert.equal((await remove('2', s.admin, body)).status, 400, JSON.stringify(body))
    for (const id of ['1', '3', '4']) assert.equal((await remove(id, s.admin, { ...DELETE_BODY, confirm: id })).status, 403, id)
    assert.equal((await remove('99', s.admin, { ...DELETE_BODY, confirm: '99' })).status, 404)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM users')).n, 4)
    assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM audit')).n, 0)
  } finally { s.close() }
})

test('permanent account deletion removes local data and keeps referenced blobs and the administrator session', async () => {
  const s = await setup()
  try {
    await seedDeletion(s.db, s.blobs)
    await s.db.run("INSERT INTO audit(at,actor_id,actor_login,action,target) VALUES(?,2,'x-fixture','submit','target-work')", AT.toISOString())
    const response = await s.call('/api/admin/users/2/delete', s.admin, DELETE_BODY)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true, deletedThemes: 1 })
    assert.equal(response.headers.get('set-cookie'), null)
    assert.equal((await (await s.call('/api/me', s.admin)).json()).user.id, 1)
    for (const [table, column] of [['users', 'id'], ['auth_identities', 'user_id'], ['sessions', 'user_id'], ['email_auth_sessions', 'user_id'], ['themes', 'owner_id'], ['favorites', 'user_id'], ['reports', 'reporter_id']]) {
      assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM ' + table + ' WHERE ' + column + '=2')).n, 0, table)
    }
    for (const table of ['versions', 'favorites', 'reports']) {
      assert.equal((await s.db.get("SELECT COUNT(*) AS n FROM " + table + " WHERE theme_id='target-work'")).n, 0, table)
    }
    assert.ok(await s.db.get("SELECT id FROM versions WHERE theme_id='survivor-work'"))
    assert.ok(await s.blobs.get(SHARED_PACK))
    assert.ok(await s.blobs.get(SHARED_MEDIA))
    const afterGrace = new Date(AT.getTime() + DEFAULT_BLOB_GC_GRACE_MS + 1000).toISOString()
    await sweepDeferredBlobs({ db: s.db, blobs: s.blobs, config: { adminLogins: ['owner'], devLogin: false, secret: 'x' } }, afterGrace)
    assert.ok(await s.blobs.get(SHARED_PACK))
    assert.ok(await s.blobs.get(SHARED_MEDIA))
    assert.equal(await s.blobs.get(OWN_PACK), null)
    assert.equal(await s.blobs.get(OWN_MEDIA), null)
    assert.equal((await s.db.get("SELECT actor_login FROM audit WHERE actor_id=2")).actor_login, null)
    assert.deepEqual(await s.db.all("SELECT actor_id,actor_login,target,detail FROM audit WHERE action='user-delete'"), [
      { actor_id: 1, actor_login: 'owner', target: 'user:2', detail: 'Duplicate account' },
    ])
    assert.equal((await s.call('/api/admin/users/2/delete', s.admin, DELETE_BODY)).status, 404)
  } finally { s.close() }
})

for (const promotion of ['role', 'github identity']) {
  test('permanent account deletion preserves all local data when protected by a concurrent ' + promotion + ' change', async () => {
    const s = await setup()
    try {
      await seedDeletion(s.db, s.blobs)
      await s.call('/api/me', s.admin)
      const batch = s.db.batch.bind(s.db)
      s.db.batch = async (statements: Parameters<Db['batch']>[0]) => {
        if (promotion === 'role') await s.db.run("UPDATE users SET role='admin' WHERE id=2")
        else await s.db.run("INSERT INTO auth_identities(provider,subject,user_id,provider_login,created_at,last_login_at) VALUES ('github','promotion',2,'TrUsTeD',?,?)", AT.toISOString(), AT.toISOString())
        await batch(statements)
      }
      const response = await s.call('/api/admin/users/2/delete', s.admin, DELETE_BODY)
      assert.equal(response.status, 403)
      assert.equal((await response.json()).error, 'protected-user')
      assert.ok(await s.db.get('SELECT id FROM users WHERE id=2'))
      assert.ok(await s.db.get('SELECT user_id FROM sessions WHERE user_id=2'))
      assert.ok(await s.db.get('SELECT user_id FROM email_auth_sessions WHERE user_id=2'))
      assert.ok(await s.db.get("SELECT user_id FROM auth_identities WHERE user_id=2 AND provider='x'"))
      assert.ok(await s.db.get("SELECT id FROM versions WHERE theme_id='target-work'"))
      assert.ok(await s.db.get("SELECT user_id FROM favorites WHERE theme_id='target-work'"))
      assert.ok(await s.db.get("SELECT reporter_id FROM reports WHERE theme_id='target-work'"))
      assert.ok(await s.blobs.get(OWN_MEDIA))
      assert.equal((await s.db.get("SELECT COUNT(*) AS n FROM audit WHERE action='user-delete'")).n, 0)
    } finally { s.close() }
  })
}
