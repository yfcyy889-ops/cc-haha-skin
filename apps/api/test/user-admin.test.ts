import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migrate } from '../src/schema.ts'
import { createAuthService } from '../src/auth-service.ts'
import { createUserAdmin } from '../src/user-admin.ts'
import { d1, type D1PreparedStatement, type D1Database } from '../worker/worker.ts'
import type { Db, SqlValue, Statement, User } from '../src/types.ts'
// @ts-ignore — plain JS storage adapter
import { openSqlite } from '../node/storage.mjs'

const AT = '2026-11-07T00:00:00.000Z'

async function setup(adapter = false) {
  const raw = openSqlite(':memory:')
  let used = 0
  const prepared = (sql: string, params: SqlValue[] = []): D1PreparedStatement & Statement => ({
    sql, params, bind: (...values) => prepared(sql, values), first: async () => raw.get(sql, ...params),
    all: async () => ({ results: await raw.all(sql, ...params) }), run: async () => ({ meta: await raw.run(sql, ...params) }),
  })
  const database: D1Database = { prepare: sql => prepared(sql), batch: async statements => { await raw.batch(statements.map(value => { const s = value as D1PreparedStatement & Statement; return { sql: s.sql, params: s.params } })); return [] } }
  const base = adapter ? d1(database) : raw
  const charge = (values: SqlValue[]) => { used++; assert.ok(values.length <= 100); assert.ok(used <= 50, 'D1 operation stays within query budget') }
  const db: Db = {
    get: async <T>(sql: string, ...params: SqlValue[]) => { charge(params); return base.get<T>(sql, ...params) },
    all: async <T>(sql: string, ...params: SqlValue[]) => { charge(params); return base.all<T>(sql, ...params) },
    run: async (sql, ...params) => { charge(params); return base.run(sql, ...params) },
    batch: async statements => { used++; for (const s of statements) assert.ok(s.params.length <= 100); assert.ok(used <= 50); await base.batch(statements) },
  }
  await migrate(db)
  for (const [id, login, name, role] of [[1, 'root', 'Owner', 'admin'], [2, 'member-two', '百分%_号', 'user'], [3, 'other-admin', 'Admin', 'admin'], [4, 'renamed-handle', 'Trusted', 'user'], [5, 'member-five', 'Fifth', 'user']] as const) {
    await raw.run('INSERT INTO users(id,login,name,role,created_at) VALUES(?,?,?,?,?)', id, login, name, role, AT)
    await raw.run('INSERT INTO auth_identities VALUES(?,?,?,?,?,?)', id === 2 ? 'firebase' : 'github', 'PRIVATE-SUBJECT-' + id, id, id === 4 ? 'trusted-config-admin' : id === 2 ? 'email' : login, AT, id === 2 ? '2026-11-07T01:00:00.000Z' : AT)
  }
  await raw.run("INSERT INTO content_profiles VALUES(2,'Nickname','',?)", AT)
  await raw.run("INSERT INTO themes(id,owner_id,created_at) VALUES('retained',2,?)", AT)
  for (const [hash, expires] of [['PRIVATE-LIVE-HASH', '2027-01-01T00:00:00.000Z'], ['PRIVATE-EXPIRED-HASH', '2025-01-01T00:00:00.000Z']]) await raw.run('INSERT INTO sessions VALUES(?,2,?,?)', hash, AT, expires)
  await raw.run("INSERT INTO email_auth_sessions VALUES('PRIVATE-LIVE-HASH',2,'PRIVATE-FIREBASE-UID')")
  const auth = createAuthService({ db, config: { adminLogins: ['trusted-config-admin'], devLogin: false, secret: 'test' } })
  const actor = (await raw.get('SELECT * FROM users WHERE id=1')) as User
  const member = (await raw.get('SELECT * FROM users WHERE id=2')) as User
  const service = createUserAdmin({ db, now: () => new Date(AT), isAdmin: auth.isAdmin })
  const reset = () => { used = 0 }
  reset()
  return { raw, db, actor, member, service, reset, close: () => raw.close() }
}

for (const adapter of [false, true]) {
  test(`${adapter ? 'D1' : 'SQLite'} user list preserves literal search, pagination and safe fields`, async () => {
    const s = await setup(adapter)
    try {
      const first = await s.service.list(s.actor, { limit: 2, offset: 0 })
      assert.deepEqual(first.items.map((u: { id: number }) => u.id), [5, 4])
      assert.deepEqual([first.total, first.limit, first.offset], [5, 2, 0])
      s.reset()
      assert.deepEqual((await s.service.list(s.actor, { limit: 2, offset: 2 })).items.map((user: { id: number }) => user.id), [3, 2])
      s.reset()
      const exact = await s.service.list(s.actor, { q: '%_', status: 'active', limit: '20', offset: '0' })
      assert.equal(exact.total, 1)
      assert.deepEqual(exact.items[0], { id: 2, login: 'member-two', name: '百分%_号', nickname: 'Nickname', avatarUrl: null, providers: ['firebase'], createdAt: AT, lastLoginAt: '2026-11-07T01:00:00.000Z', admin: false, protected: false, banned: false, banReason: null, bannedAt: null, activeSessionCount: 1 })
      for (const q of ['2', 'member-two', 'Nickname', 'trusted-config-admin']) {
        s.reset(); assert.equal((await s.service.list(s.actor, { q })).total, 1)
      }
      s.reset(); assert.equal((await s.service.list(s.actor, { q: "' OR 1=1 --" })).total, 0)
      const safe = JSON.stringify(first) + JSON.stringify(exact)
      for (const secret of ['PRIVATE-', 'subject', 'token_hash', 'firebase_uid', 'password']) assert.equal(safe.includes(secret), false)
      assert.equal(first.items[1].admin, true)
      assert.equal(first.items[1].protected, true)
    } finally { s.close() }
  })
  test(`${adapter ? 'D1' : 'SQLite'} concurrent bans retain content, revoke all sessions and audit once`, async () => {
    const s = await setup(adapter)
    try {
      const outcomes = await Promise.all([s.service.ban(s.actor, '2', { reason: '  repeated abuse  ' }), s.service.ban(s.actor, 2, { reason: 'different reason' })])
      assert.equal(outcomes.filter(value => value.changed).length, 1)
      assert.equal((await s.raw.get('SELECT COUNT(*) n FROM sessions WHERE user_id=2')).n, 0)
      assert.equal((await s.raw.get('SELECT COUNT(*) n FROM email_auth_sessions WHERE user_id=2')).n, 0)
      assert.equal((await s.raw.get("SELECT owner_id FROM themes WHERE id='retained'")).owner_id, 2)
      assert.equal((await s.raw.get('SELECT COUNT(*) n FROM auth_identities WHERE user_id=2')).n, 1)
      const audit = await s.raw.all("SELECT * FROM audit WHERE action='user-ban'")
      assert.equal(audit.length, 1); assert.equal(audit[0].target, 'user:2'); assert.equal(audit[0].actor_login, 'root')
      s.reset(); const banned = await s.service.list(s.actor, { status: 'banned' })
      assert.equal(banned.total, 1); assert.equal(banned.items[0].bannedAt, AT); assert.equal(banned.items[0].activeSessionCount, 0)
      assert.ok(['repeated abuse', 'different reason'].includes(banned.items[0].banReason))
      s.reset(); const restored = await Promise.all([s.service.unban(s.actor, 2, {}), s.service.unban(s.actor, 2, { reason: 'appeal accepted' })])
      assert.equal(restored.filter(value => value.changed).length, 1)
      assert.equal((await s.raw.get("SELECT COUNT(*) n FROM audit WHERE action='user-unban'")).n, 1)
      assert.equal((await s.raw.get('SELECT COUNT(*) n FROM sessions WHERE user_id=2')).n, 0)
      s.reset(); assert.equal((await s.service.list(s.actor, { status: 'banned' })).total, 0)
      s.reset(); await s.service.ban(s.actor, 2, { reason: 'later incident' })
      assert.equal((await s.raw.get("SELECT COUNT(*) n FROM audit WHERE action='user-ban'")).n, 2)
    } finally { s.close() }
  })
}

test('all management operations enforce actor authorization and protect self, role admins and configured admins', async () => {
  const s = await setup()
  try {
    await assert.rejects(s.service.list(null, {}), { status: 401, code: 'login-required' })
    await assert.rejects(s.service.list(s.member, {}), { status: 403, code: 'admin-only' })
    for (const method of ['ban', 'unban', 'revokeSessions'] as const) {
      for (const actor of [null, s.member]) { s.reset(); await assert.rejects(s.service[method](actor, 2, { reason: 'abuse' }), { status: actor ? 403 : 401 }) }
      for (const id of [1, 3, 4]) { s.reset(); await assert.rejects(s.service[method](s.actor, id, method === 'ban' ? { reason: 'abuse' } : {}), { status: 403, code: 'protected-user' }) }
    }
    assert.equal((await s.raw.get('SELECT COUNT(*) n FROM audit')).n, 0)
  } finally { s.close() }
})

test('admin input validation rejects invalid IDs, unbounded search and unsupported body fields', async () => {
  const s = await setup()
  try {
    for (const id of ['2x', '2.0', ' 2 ', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, null]) {
      s.reset(); await assert.rejects(s.service.ban(s.actor, id, { reason: 'abuse' }), { status: 400 })
    }
    for (const body of [null, [], {}, { reason: 'x' }, { reason: ' '.repeat(4) }, { reason: 'a'.repeat(501) }, { reason: 'abuse', role: 'admin' }]) {
      s.reset(); await assert.rejects(s.service.ban(s.actor, 2, body), { status: 400 })
    }
    for (const [method, body] of [['unban', { reason: 'x' }], ['unban', { role: 'admin' }], ['revokeSessions', { reason: 'abuse' }]] as const) {
      s.reset(); await assert.rejects(s.service[method](s.actor, 2, body), { status: 400 })
    }
    for (const options of [{ q: 'a'.repeat(201) }, { q: 2 }, { status: 'other' }, { limit: 101 }, { offset: -1 }, { limit: '2x' }, { role: 'admin' }]) {
      s.reset(); await assert.rejects(s.service.list(s.actor, options), { status: 400 })
    }
    s.reset(); await assert.rejects(s.service.ban(s.actor, 999, { reason: 'abuse' }), { status: 404 })
    assert.equal((await s.raw.get('SELECT COUNT(*) n FROM audit')).n, 0)
  } finally { s.close() }
})

test('session revocation preserves identity and user status and records one audit per effective change', async () => {
  const s = await setup()
  try {
    assert.deepEqual(await s.service.revokeSessions(s.actor, 2, {}), { ok: true })
    assert.equal((await s.raw.get('SELECT COUNT(*) n FROM email_auth_sessions')).n, 0)
    s.reset(); assert.deepEqual(await s.service.revokeSessions(s.actor, 2, {}), { ok: true })
    assert.equal((await s.raw.get("SELECT COUNT(*) n FROM audit WHERE action='user-revoke-sessions'")).n, 1)
    assert.equal((await s.raw.get('SELECT role FROM users WHERE id=2')).role, 'user')
    assert.equal((await s.raw.get('SELECT COUNT(*) n FROM user_bans WHERE user_id=2 AND banned=1')).n, 0)
    assert.equal((await s.raw.get('SELECT COUNT(*) n FROM auth_identities WHERE user_id=2')).n, 1)
  } finally { s.close() }
})

test('repeated migrations retain bans and deleting an account cleans its moderation state', async () => {
  const s = await setup()
  try {
    await s.service.ban(s.actor, 2, { reason: 'abuse' })
    s.reset(); await migrate(s.db); await migrate(s.db)
    assert.equal((await s.raw.get('SELECT banned FROM user_bans WHERE user_id=2')).banned, 1)
    assert.equal((await s.raw.get("SELECT COUNT(*) n FROM audit WHERE action='user-ban'")).n, 1)
    await s.raw.run('DELETE FROM users WHERE id=2')
    assert.equal((await s.raw.get('SELECT COUNT(*) n FROM user_bans WHERE user_id=2')).n, 0)
  } finally { s.close() }
})



for (const change of ['delete', 'role', 'provider'] as const) {
  test(`a target ${change} change while moderation awaits cannot bypass the permission preflight`, async () => {
    const s = await setup()
    try {
      let changed = false
      const racingDb: Db = { ...s.db, run: async (sql, ...params) => {
        if (!changed && sql.includes('INSERT INTO user_bans')) {
          changed = true
          if (change === 'delete') await s.raw.run('DELETE FROM users WHERE id=2')
          else if (change === 'role') await s.raw.run("UPDATE users SET role='admin' WHERE id=2")
          else await s.raw.run("INSERT INTO auth_identities VALUES('github','trusted-subject',2,'trusted-config-admin',?,?)", AT, AT)
        }
        return s.db.run(sql, ...params)
      } }
      const auth = createAuthService({ db: racingDb, config: { adminLogins: ['trusted-config-admin'], devLogin: false, secret: 'test' } })
      const service = createUserAdmin({ db: racingDb, now: () => new Date(AT), isAdmin: auth.isAdmin })
      await assert.rejects(service.ban(s.actor, 2, { reason: 'abuse' }), { status: change === 'delete' ? 404 : 403 })
      assert.equal((await s.raw.get('SELECT COUNT(*) n FROM user_bans WHERE user_id=2')).n, 0)
      assert.equal((await s.raw.get("SELECT COUNT(*) n FROM audit WHERE action='user-ban'")).n, 0)
    } finally { s.close() }
  })
}

test('concurrent explicit session revocations write one audit and leave no binding', async () => {
  const s = await setup(true)
  try {
    await Promise.all([s.service.revokeSessions(s.actor, 2, {}), s.service.revokeSessions(s.actor, 2, {})])
    assert.equal((await s.raw.get('SELECT COUNT(*) n FROM sessions WHERE user_id=2')).n, 0)
    assert.equal((await s.raw.get('SELECT COUNT(*) n FROM email_auth_sessions WHERE user_id=2')).n, 0)
    assert.equal((await s.raw.get("SELECT COUNT(*) n FROM audit WHERE action='user-revoke-sessions'")).n, 1)
  } finally { s.close() }
})

test('migration removes orphaned email bindings while preserving a live session binding', async () => {
  const s = await setup()
  try {
    await s.raw.run("INSERT INTO email_auth_sessions VALUES('ORPHAN',2,'PRIVATE-ORPHAN-UID')")
    // Simulate upgrading from a pre-versioned schema so full migration runs.
    await s.raw.run('DELETE FROM schema_meta')
    await migrate(s.db)
    assert.deepEqual((await s.raw.all('SELECT token_hash FROM email_auth_sessions')).map((row: { token_hash: string }) => row.token_hash), ['PRIVATE-LIVE-HASH'])
  } finally { s.close() }
})
