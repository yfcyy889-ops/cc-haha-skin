import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../src/app.ts'
import { migrate } from '../src/schema.ts'
import { randomToken, sha256Text } from '../src/http.ts'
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
  const app = createApp({ db, blobs: { put: async () => {}, get: async () => null, delete: async () => {} }, config: { adminLogins: ['trusted'], devLogin: false, secret: 'fixture', publicOrigin: ORIGIN }, now: () => AT, fetch: async () => { throw new Error('No external traffic allowed') } })
  async function session(id: number) {
    const token = randomToken()
    await db.run('INSERT INTO sessions VALUES(?,?,?,?)', await sha256Text(token), id, AT.toISOString(), new Date(AT.getTime() + 3600_000).toISOString())
    return 'hs_session=' + token
  }
  const admin = await session(1), ordinary = await session(2)
  const call = (path: string, cookie = '', body?: unknown, origin = ORIGIN) => app.fetch(new Request(ORIGIN + path, {
    method: body === undefined ? 'GET' : 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }))
  return { db, call, session, admin, ordinary, close: () => db.close() }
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
