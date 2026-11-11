import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migrate } from '../src/schema.ts'
import { directPublishStatement, readReviewRequired, setReviewRequired } from '../src/review-settings.ts'
import type { Statement } from '../src/types.ts'
// @ts-ignore — plain JS storage adapter
import { openSqlite } from '../node/storage.mjs'

const AT = '2026-11-07T00:00:00.000Z'
const actor = { id: 1 }

test('review policy defaults to required and audits each actual change once', async t => {
  const db = openSqlite(':memory:')
  t.after(() => db.close())
  await migrate(db)
  await db.run("INSERT INTO users(id,login,created_at) VALUES (1,'admin',?)", AT)
  assert.equal(await readReviewRequired(db), true)
  for (const body of [{}, { reviewRequired: 'false' }, { reviewRequired: 0 }, { reviewRequired: false, anotherField: true }]) {
    await assert.rejects(setReviewRequired(db, actor, body, AT), { status: 400, code: 'review-settings-input' })
  }
  const disable = { reviewRequired: false }
  assert.deepEqual(await Promise.all([
    setReviewRequired(db, actor, disable, AT),
    setReviewRequired(db, actor, disable, AT),
  ]), [false, false])
  await migrate(db)
  assert.equal(await readReviewRequired(db), false)
  assert.equal(await setReviewRequired(db, actor, { reviewRequired: true }, AT), true)
  assert.equal(await readReviewRequired(db), true)
  assert.deepEqual(await db.all("SELECT actor_id,actor_login,detail FROM audit WHERE action='review-policy' ORDER BY id"), [
    { actor_id: 1, actor_login: 'admin', detail: 'direct' },
    { actor_id: 1, actor_login: 'admin', detail: 'required' },
  ])
})

test('direct publication only decides the new version and rolls back with the submission', async t => {
  const db = openSqlite(':memory:')
  t.after(() => db.close())
  await migrate(db)
  await db.run("INSERT INTO users(id,login,created_at) VALUES (1,'admin',?)", AT)
  const submit = (id: string, version: string, hash: string): Statement[] => [
    { sql: 'INSERT OR IGNORE INTO themes(id,owner_id,created_at) VALUES (?,1,?)', params: [id, AT] },
    {
      sql: `INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at)
        VALUES (?,?,'pending','Theme','reserved','original','pack',?,1,'{}','[]',?)`,
      params: [id, version, hash, AT],
    },
    directPublishStatement(id, version, hash, AT),
  ]
  const disable = { reviewRequired: false }
  await db.batch(submit('legacy', '1.0.0', 'legacy'))
  await setReviewRequired(db, actor, disable, AT)
  const broken = submit('rolled-back', '1.0.0', 'failed')
  await assert.rejects(db.batch([...broken, { sql: 'INSERT INTO no_such_table VALUES (1)', params: [] }]))
  assert.equal(await db.get("SELECT id FROM themes WHERE id='rolled-back'"), null)
  await db.batch(submit('public', '1.0.0', 'first'))
  await db.batch(submit('public', '2.0.0', 'update'))
  await db.batch([directPublishStatement('public', '2.0.0', 'update', AT)])
  await setReviewRequired(db, actor, { reviewRequired: true }, AT)
  await db.batch(submit('back-to-review', '1.0.0', 'last'))

  assert.deepEqual(await db.all('SELECT theme_id,version,status FROM versions ORDER BY id'), [
    { theme_id: 'legacy', version: '1.0.0', status: 'pending' },
    { theme_id: 'public', version: '1.0.0', status: 'approved' },
    { theme_id: 'public', version: '2.0.0', status: 'approved' },
    { theme_id: 'back-to-review', version: '1.0.0', status: 'pending' },
  ])
  assert.deepEqual(await db.get("SELECT t.status,v.version FROM themes t JOIN versions v ON v.id=t.current_version_id WHERE t.id='public'"), {
    status: 'listed', version: '2.0.0',
  })
  assert.deepEqual(await db.all("SELECT actor_id,target,detail FROM audit WHERE action='approve' ORDER BY id"), [
    { actor_id: null, target: 'public', detail: 'Theme 1.0.0' },
    { actor_id: null, target: 'public', detail: 'Theme 2.0.0' },
  ])
})
