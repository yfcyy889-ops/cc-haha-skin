import { strict as assert } from 'node:assert'
import { afterEach, describe, it } from 'node:test'
import { createCommunityContent, migrateContent } from '../src/community-content.ts'
import { migrate } from '../src/schema.ts'
import type { Db } from '../src/types.ts'
// @ts-ignore — plain JS module
import { openSqlite } from '../node/storage.mjs'

const open: Array<Db & { close(): void }> = []
afterEach(() => { for (const db of open.splice(0)) db.close() })
const owner = { id: 1 }, author = { id: 2 }, other = { id: 3 }, admin = { id: 4, admin: true }

async function fixture() {
  const db: Db & { close(): void } = openSqlite(':memory:')
  open.push(db)
  await migrate(db)
  for (const id of [1, 2, 3, 4]) await db.run('INSERT INTO users(id,login,name,role,created_at) VALUES (?,?,?,?,?)', id, `user-${id}`, `Name ${id}`, id === 4 ? 'admin' : 'user', '2026-10-01T00:00:00.000Z')
  for (const [id, status] of [['a', 'listed'], ['b', 'listed'], ['pending', 'unlisted'], ['removed', 'removed']]) await db.run('INSERT INTO themes(id,owner_id,status,created_at) VALUES (?,?,?,?)', id, 1, status, '2026-10-01T00:00:00.000Z')
  let at = new Date('2026-10-31T00:00:00.000Z')
  await migrateContent(db)
  const options = { db, officialIds: ['official-one'], now: () => at }
  return { db, content: createCommunityContent(options), other: () => createCommunityContent(options), at: (iso: string) => { at = new Date(iso) } }
}

describe('community content', () => {
  it('migrates repeatedly without touching existing identities or comments', async () => {
    const { db, content } = await fixture()
    await content.createComment('a', author, 'hello')
    await migrateContent(db)
    await migrateContent(db)
    assert.equal((await content.listComments('a')).total, 1)
    assert.equal((await db.get<{ login: string }>('SELECT login FROM users WHERE id = 2'))?.login, 'user-2')
  })

  it('stores comments as plain text and paginates deterministically, including owner replies', async () => {
    const { content, at } = await fixture()
    const first = await content.createComment('a', author, '<script>alert("x")</script>')
    at('2026-10-31T00:01:00.000Z')
    const reply = await content.createComment('a', owner, '作者回复')
    const page = await content.listComments('a', { limit: 1 })
    assert.equal(page.total, 2)
    assert.deepEqual(page.items.map(x => [x.id, x.body, x.authorId]), [[first.id, '<script>alert("x")</script>', 2]])
    assert.equal((await content.listComments('a', { limit: 1, offset: 1 })).items[0].id, reply.id)
  })

  it('rejects unauthenticated users, empty text, overlength and invalid pagination', async () => {
    const { content } = await fixture()
    for (const actor of [{ id: 0 }, { id: 99 }, { id: 1.5 }]) await assert.rejects(content.createComment('a', actor, 'hello'), { status: 401 })
    for (const body of ['', '  ', 'a'.repeat(1001), null, 1]) await assert.rejects(content.createComment('a', author, body as string), { status: 400 })
    assert.equal((await content.createComment('a', author, 'a'.repeat(1000))).body.length, 1000)
    for (const paging of [{ limit: 0 }, { limit: 101 }, { offset: -1 }, { offset: 1.1 }, { limit: NaN }]) await assert.rejects(content.listComments('a', paging), { status: 400 })
  })

  it('enforces a persistent comment rate limit even across service instances and deletion', async () => {
    const { content, other: again, at } = await fixture()
    const results = await Promise.allSettled(Array.from({ length: 14 }, () => again().createComment('a', author, 'message')))
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 10)
    for (const result of results) if (result.status === 'rejected') assert.equal(result.reason.status, 429)
    const first = (await content.listComments('a')).items[0]
    await content.deleteComment(first.id, author)
    await assert.rejects(content.createComment('a', author, 'still limited'), { status: 429 })
    at('2026-10-31T00:05:00.001Z')
    await content.createComment('a', author, 'allowed again')
  })

  it('permits only the comment author or an administrator to delete and cleans notifications', async () => {
    const { content, db } = await fixture()
    const comment = await content.createComment('a', author, 'private after deletion')
    await assert.rejects(content.deleteComment(comment.id, other), { status: 403 })
    await assert.rejects(content.deleteComment(comment.id, owner), { status: 403 })
    await content.deleteComment(comment.id, author)
    assert.equal((await content.listComments('a')).total, 0)
    assert.equal((await content.listNotifications(owner)).total, 0)
    assert.equal((await db.get<{ body: string }>('SELECT body FROM content_comments WHERE id = ?', comment.id))?.body, '')
    const second = await content.createComment('a', author, 'moderated')
    await content.deleteComment(second.id, admin)
    assert.equal((await content.listComments('a')).total, 0)
  })

  it('reports idempotently and only admins can hide or dismiss with an audit trail', async () => {
    const { content, db } = await fixture()
    const comment = await content.createComment('a', author, 'reported')
    const report = await content.reportComment(comment.id, other, { reason: 'spam', detail: 'repeated message' })
    assert.equal((await content.reportComment(comment.id, other, { reason: 'spam' })).id, report.id)
    await assert.rejects(content.listCommentReports(owner), { status: 403 })
    await assert.rejects(content.resolveCommentReport(report.id, owner, { action: 'hide' }), { status: 403 })
    await assert.rejects(content.resolveCommentReport(report.id, admin, { action: 'invalid' as never }), { status: 400 })
    await content.resolveCommentReport(report.id, admin, { action: 'hide', detail: 'confirmed' })
    assert.equal((await content.listComments('a')).total, 0)
    assert.equal((await content.listNotifications(owner)).total, 0)
    assert.equal((await content.listCommentReports(admin)).items[0].status, 'hidden')
    assert.ok((await db.all('SELECT * FROM content_audit')).length > 0)
    const next = await content.createComment('a', author, 'allowed')
    const nextReport = await content.reportComment(next.id, other, { reason: 'other' })
    await content.resolveCommentReport(nextReport.id, admin, { action: 'dismiss' })
    assert.equal((await content.listComments('a')).total, 1)
    assert.equal((await content.listCommentReports(admin)).items.find(x => x.id === nextReport.id)?.status, 'dismissed')
  })

  it('commits only one of two conflicting concurrent moderation decisions and keeps all side effects consistent', async () => {
    const { content, db, other: again } = await fixture()
    await db.run("UPDATE users SET role = 'admin' WHERE id = 3")
    const secondAdmin = { id: 3, admin: true }
    for (const actions of [['dismiss', 'hide'], ['hide', 'dismiss']] as const) {
      const comment = await content.createComment('a', author, 'concurrent review')
      const report = await content.reportComment(comment.id, owner, { reason: 'spam' })
      const results = await Promise.allSettled([
        content.resolveCommentReport(report.id, admin, { action: actions[0], detail: 'first decision' }),
        again().resolveCommentReport(report.id, secondAdmin, { action: actions[1], detail: 'second decision' }),
      ])
      const stored = (await db.get<{ status: string; resolver_id: number; resolution: string; resolved_at: string }>('SELECT * FROM content_comment_reports WHERE id = ?', report.id))!
      const storedComment = (await db.get<{ status: string }>('SELECT status FROM content_comments WHERE id = ?', comment.id))!
      assert.equal(storedComment.status, stored.status === 'hidden' ? 'hidden' : 'visible')
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
      const rejected = results.find(result => result.status === 'rejected')
      assert.equal(rejected?.status === 'rejected' && rejected.reason.status, 409)
      const winner = results.findIndex(result => result.status === 'fulfilled')
      assert.equal(stored.status, actions[winner] === 'hide' ? 'hidden' : 'dismissed')
      const audits = await db.all<{ actor_id: number; action: string; detail: string; at: string }>('SELECT * FROM content_audit WHERE target = ?', report.id)
      assert.equal(audits.length, 1)
      assert.deepEqual([audits[0].actor_id, audits[0].detail, audits[0].at], [stored.resolver_id, stored.resolution, stored.resolved_at])
      assert.equal(audits[0].action, 'comment-report-' + actions[winner])
      const notification = (await content.listNotifications(owner)).items.find(item => item.commentId === comment.id)
      assert.equal(Boolean(notification), stored.status !== 'hidden')
      const rawNotifications = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM content_notifications WHERE comment_id = ?', comment.id)
      assert.equal(rawNotifications?.n, stored.status === 'hidden' ? 0 : 1)
      const settled = await content.resolveCommentReport(report.id, admin, { action: actions[winner], detail: 'retry must not overwrite' })
      assert.equal(settled.resolution, stored.resolution)
      assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM content_audit WHERE target = ?', report.id))?.n, 1)
    }
  })

  it('makes concurrent identical moderation decisions idempotent with a single audit record', async () => {
    const { content, db, other: again } = await fixture()
    const comment = await content.createComment('a', author, 'one resolution')
    const report = await content.reportComment(comment.id, owner, { reason: 'spam' })
    const results = await Promise.allSettled([
      content.resolveCommentReport(report.id, admin, { action: 'hide', detail: 'confirmed' }),
      again().resolveCommentReport(report.id, admin, { action: 'hide', detail: 'duplicate' }),
    ])
    assert.ok(results.every(result => result.status === 'fulfilled'))
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM content_audit WHERE target = ?', report.id))?.n, 1)
    assert.equal((await content.listNotifications(owner)).total, 0)
  })

  it('preserves pending and resolved reports and their effects through repeated migrations', async () => {
    const { content, db } = await fixture()
    const first = await content.createComment('a', author, 'hide this')
    const hidden = await content.reportComment(first.id, owner, { reason: 'spam' })
    const second = await content.createComment('a', author, 'keep this')
    const pending = await content.reportComment(second.id, owner, { reason: 'other' })
    await content.resolveCommentReport(hidden.id, admin, { action: 'hide', detail: 'confirmed' })
    const tables = ['content_comments', 'content_comment_reports', 'content_notifications', 'content_audit']
    const before = await Promise.all(tables.map(table => db.all('SELECT * FROM ' + table + ' ORDER BY id')))
    await migrateContent(db)
    await migrateContent(db)
    const after = await Promise.all(tables.map(table => db.all('SELECT * FROM ' + table + ' ORDER BY id')))
    assert.deepEqual(after, before)
    await content.resolveCommentReport(pending.id, admin, { action: 'dismiss', detail: 'allowed' })
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM content_audit'))?.n, 2)
    assert.equal((await content.listComments('a')).total, 1)
    assert.equal((await content.listNotifications(owner)).total, 1)
  })

  it('does not expose unavailable works or allow official-id collisions to bypass them', async () => {
    const { content, db } = await fixture()
    for (const id of ['pending', 'removed', 'missing']) {
      await assert.rejects(content.listComments(id), { status: 404 })
      await assert.rejects(content.createComment(id, author, 'hello'), { status: 404 })
    }
    const collision = createCommunityContent({ db, officialIds: ['pending', 'removed'] })
    await assert.rejects(collision.createComment('pending', author, 'hello'), { status: 404 })
    await assert.rejects(collision.listComments('removed'), { status: 404 })
    await content.createComment('official-one', author, 'official work')
    assert.equal((await content.listComments('official-one')).total, 1)
    assert.equal((await content.listNotifications(owner)).total, 0)
  })

  it('isolates notifications and immediately filters hidden or downlisted content', async () => {
    const { content, db } = await fixture()
    const comment = await content.createComment('a', author, 'notification')
    await content.createComment('a', owner, 'self reply')
    const inbox = await content.listNotifications(owner, { limit: 1 })
    assert.equal(inbox.total, 1)
    assert.equal(inbox.items[0].commentId, comment.id)
    assert.equal(inbox.items[0].body, 'notification')
    assert.equal(inbox.items[0].readAt, null)
    assert.equal((await content.listNotifications(author)).total, 0)
    await assert.rejects(content.markNotificationRead(inbox.items[0].id, author), { status: 404 })
    await content.markNotificationRead(inbox.items[0].id, owner)
    assert.ok((await content.listNotifications(owner)).items[0].readAt)
    await db.run("UPDATE themes SET status='removed' WHERE id='a'")
    assert.equal((await content.listNotifications(owner)).total, 0)
    await assert.rejects(content.markNotificationRead(inbox.items[0].id, owner), { status: 404 })
    await assert.rejects(content.reportComment(comment.id, other, { reason: 'spam' }), { status: 404 })
    await assert.rejects(content.deleteComment(comment.id, author), { status: 404 })
  })

  it('updates only display profile fields while preserving login, role and trusted avatar', async () => {
    const { content, db } = await fixture()
    await db.run("UPDATE users SET avatar_url='https://trusted.example/avatar.png' WHERE id=2")
    const profile = await content.updateProfile(author, { nickname: '<b>名字</b>', bio: 'a'.repeat(300) })
    assert.equal(profile.nickname, '<b>名字</b>')
    assert.equal(profile.bio.length, 300)
    assert.equal(profile.login, 'user-2')
    assert.equal(profile.avatarUrl, 'https://trusted.example/avatar.png')
    for (const patch of [{ role: 'admin' }, { login: 'hijack' }, { avatarUrl: 'javascript:alert(1)' }, { email: 'a@example.com' }, { bio: 'a'.repeat(301) }, { nickname: 'a'.repeat(301) }, { nickname: '' }]) await assert.rejects(content.updateProfile(author, patch as never), { status: 400 })
    assert.equal((await db.get<{ role: string }>('SELECT role FROM users WHERE id=2'))?.role, 'user')
    await assert.rejects(content.getProfile(999), { status: 404 })
  })

  it('follows stable user ids idempotently and paginates both directions', async () => {
    const { content, db, other: again } = await fixture()
    await Promise.all(Array.from({ length: 8 }, () => again().setFollow(1, author, true)))
    await content.setFollow(3, author, true)
    await content.setFollow(1, other, true)
    assert.equal((await content.getProfile(1, author)).followed, true)
    assert.equal((await content.getProfile(1)).followers, 2)
    assert.equal((await content.listFollowing(2, { limit: 1 })).total, 2)
    assert.equal((await content.listFollowing(2, { limit: 1, offset: 1 })).items.length, 1)
    assert.equal((await content.listFollowers(1, { limit: 1 })).total, 2)
    await db.run("UPDATE users SET login='renamed' WHERE id=1")
    assert.equal((await content.getProfile(1, author)).followed, true)
    await content.setFollow(1, author, false)
    await content.setFollow(1, author, false)
    assert.equal((await content.getProfile(1)).followers, 1)
    await assert.rejects(content.setFollow(2, author, true), { status: 400 })
    await assert.rejects(content.setFollow(99, author, true), { status: 404 })
  })

  it('defaults collections to private and allows only their owner to edit or read private contents', async () => {
    const { content } = await fixture()
    const privateOne = await content.createCollection(author, { title: 'Private' })
    assert.match(privateOne.id, /^[0-9a-f-]{36}$/)
    assert.equal(privateOne.visibility, 'private')
    await content.setCollectionItem(privateOne.id, 'a', author, true)
    assert.deepEqual((await content.getCollection(privateOne.id, author)).workIds, ['a'])
    for (const actor of [undefined, other, admin]) await assert.rejects(content.getCollection(privateOne.id, actor), { status: 404 })
    await assert.rejects(content.updateCollection(privateOne.id, other, { title: 'Steal' }), { status: 404 })
    await assert.rejects(content.setCollectionItem(privateOne.id, 'a', other, false), { status: 404 })
    await assert.rejects(content.deleteCollection(privateOne.id, admin), { status: 404 })
    assert.equal((await content.listCollections({ ownerId: 2 })).total, 0)
    assert.equal((await content.listCollections({ ownerId: 2, actor: author })).total, 1)
    const updated = await content.updateCollection(privateOne.id, author, { title: 'Public', visibility: 'public' })
    assert.equal(updated.id, privateOne.id)
    assert.deepEqual((await content.getCollection(updated.id)).workIds, ['a'])
  })

  it('filters removed items from public and private collections and preserves item idempotency', async () => {
    const { content, db, other: again } = await fixture()
    const c = await content.createCollection(author, { title: 'Mixed', visibility: 'public', description: '<img src=x onerror=alert(1)>' })
    await Promise.all(Array.from({ length: 6 }, () => again().setCollectionItem(c.id, 'a', author, true)))
    await content.setCollectionItem(c.id, 'official-one', author, true)
    assert.deepEqual((await content.getCollection(c.id)).workIds, ['a', 'official-one'])
    for (const id of ['pending', 'removed', 'missing']) await assert.rejects(content.setCollectionItem(c.id, id, author, true), { status: 404 })
    await db.run("UPDATE themes SET status='removed' WHERE id='a'")
    assert.deepEqual((await content.getCollection(c.id)).workIds, ['official-one'])
    assert.deepEqual((await content.getCollection(c.id, author)).workIds, ['official-one'])
    assert.deepEqual((await content.listCollections()).items[0].workIds, ['official-one'])
    await content.setCollectionItem(c.id, 'a', author, false)
    await content.setCollectionItem(c.id, 'a', author, false)
    assert.equal((await content.getCollection(c.id)).description, '<img src=x onerror=alert(1)>')
  })

  it('validates collection fields and enforces the 100 item cap across service instances', async () => {
    const { content, db, other: again } = await fixture()
    for (const patch of [{ title: '' }, { title: 'a'.repeat(81) }, { title: 'ok', description: 'a'.repeat(501) }, { title: 'ok', visibility: 'invalid' }, { title: 'ok', ownerId: 1 }]) await assert.rejects(content.createCollection(author, patch as never), { status: 400 })
    const c = await content.createCollection(author, { title: 'a'.repeat(80), description: 'a'.repeat(500) })
    for (let i = 0; i < 105; i++) await db.run('INSERT INTO themes(id,owner_id,status,created_at) VALUES (?,?,?,?)', `many-${i}`, 1, 'listed', '2026-10-01T00:00:00.000Z')
    const results = await Promise.allSettled(Array.from({ length: 105 }, (_, i) => again().setCollectionItem(c.id, `many-${i}`, author, true)))
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 100)
    for (const result of results) if (result.status === 'rejected') assert.equal(result.reason.status, 409)
    assert.equal((await content.getCollection(c.id, author)).workIds.length, 100)
    await content.setCollectionItem(c.id, 'many-0', author, true)
    await assert.rejects(content.updateCollection(c.id, author, { ownerId: 1 } as never), { status: 400 })
  })

  it('paginates collection visibility and removes all items when a collection is deleted', async () => {
    const { content, db, at } = await fixture()
    const first = await content.createCollection(author, { title: 'First', visibility: 'public' })
    at('2026-10-31T00:01:00.000Z')
    await content.createCollection(author, { title: 'Second', visibility: 'public' })
    await content.createCollection(author, { title: 'Hidden' })
    const page = await content.listCollections({ limit: 1 })
    assert.equal(page.total, 2)
    assert.equal((await content.listCollections({ limit: 1, offset: 1 })).items[0].id, first.id)
    await content.setCollectionItem(first.id, 'a', author, true)
    await content.deleteCollection(first.id, author)
    await assert.rejects(content.getCollection(first.id, author), { status: 404 })
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM content_collection_items WHERE collection_id = ?', first.id))?.n, 0)
  })

  it('accepts public community comments and collection items when no official registry is configured', async () => {
    const { db } = await fixture()
    const content = createCommunityContent({ db })
    await content.createComment('a', author, 'community only')
    const c = await content.createCollection(author, { title: 'Community only' })
    await content.setCollectionItem(c.id, 'a', author, true)
    assert.deepEqual((await content.getCollection(c.id, author)).workIds, ['a'])
    await assert.rejects(content.createComment('official-one', author, 'unknown'), { status: 404 })
  })

  it('does not commit a comment when notification creation fails', async () => {
    const { db, content } = await fixture()
    await db.run("CREATE TRIGGER reject_notification BEFORE INSERT ON content_notifications BEGIN SELECT RAISE(ABORT, 'notifications unavailable'); END")
    await assert.rejects(content.createComment('a', author, 'must roll back'), /notifications unavailable/)
    assert.equal((await content.listComments('a')).total, 0)
    assert.equal((await content.listNotifications(owner)).total, 0)
  })

  it('cleans account content relationships and work references on actual host deletion', async () => {
    const { db, content } = await fixture()
    await content.updateProfile(author, { nickname: 'Deleted', bio: 'personal profile' })
    await content.setFollow(1, author, true)
    await content.setFollow(2, other, true)
    const comment = await content.createComment('a', author, 'delete me')
    await content.reportComment(comment.id, other, { reason: 'spam' })
    const c = await content.createCollection(author, { title: 'Owned collection' })
    await content.setCollectionItem(c.id, 'a', author, true)
    await db.run('DELETE FROM users WHERE id = 2')
    for (const table of ['content_profiles', 'content_follows', 'content_comments', 'content_comment_reports', 'content_notifications', 'content_collections', 'content_collection_items']) assert.equal((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n, 0)
    const survivor = await content.createCollection(other, { title: 'Surviving collection' })
    await content.setCollectionItem(survivor.id, 'a', other, true)
    const remaining = await content.createComment('a', other, 'work deletion')
    await content.reportComment(remaining.id, owner, { reason: 'spam' })
    await db.run("DELETE FROM themes WHERE id = 'a'")
    assert.deepEqual((await content.getCollection(survivor.id, other)).workIds, [])
    for (const table of ['content_comments', 'content_comment_reports', 'content_notifications', 'content_collection_items']) assert.equal((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n, 0)
  })

  it('validates reports and explicit invalid collection visibility', async () => {
    const { content } = await fixture()
    const comment = await content.createComment('a', author, 'reported')
    for (const input of [{ reason: '' }, { reason: 'a'.repeat(81) }, { reason: 'spam', detail: 'a'.repeat(1001) }, { reason: 'spam', reporterId: 1 }]) await assert.rejects(content.reportComment(comment.id, other, input), { status: 400 })
    await assert.rejects(content.createCollection(author, { title: 'Null', visibility: null as never }), { status: 400 })
  })
})
