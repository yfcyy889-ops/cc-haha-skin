import { strict as assert } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { buildThemePack, designTokens, parsePresentation, writeZip, type PackFile, type Picture, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { createApp } from '../src/app.ts'
import type { Blobs, Config, Db } from '../src/types.ts'
import worker, { d1, r2, type D1Database, type D1PreparedStatement, type R2Bucket } from '../worker/worker.ts'
// @ts-ignore — plain JS module
import { fileBlobs, openSqlite } from '../node/storage.mjs'

process.removeAllListeners('warning')

const ORIGIN = 'http://127.0.0.1:5175'
const harborPicture: Picture = { data: new Uint8Array(readFileSync(new URL('../../../themes/harbor/background.webp', import.meta.url))), ext: 'webp' }

const design = (over: Partial<ThemeDesign> = {}): ThemeDesign => ({
  mode: 'light', nh: 190, nc: 0.012, ah: 182, acc: 0.09, radius: 1, overrides: { light: {}, dark: {} }, background: null,
  name: '青瓷', author: 'tester', license: 'remix', version: '1.0.0', remixOf: null, ...over,
})
const withPicture = (over: Partial<ThemeDesign> = {}) => design({ mode: 'dark', name: '夜色', background: { fx: 0.5, fy: 0.5, zoom: 1, blur: 6, read: { light: 0.92, dark: 0.8 } }, ...over })

async function packOf(d: ThemeDesign, picture: Picture | null = null, edit?: (files: PackFile[]) => PackFile[]): Promise<Blob> {
  let files = await buildThemePack(d, picture, { createdAt: '2026-10-14T00:00:00.000Z' })
  if (edit) files = edit(files)
  return new Blob([writeZip(files, new Date('2026-10-14T00:00:00.000Z'))], { type: 'application/zip' })
}

function form(pack: Blob, fields: Record<string, string> = {}): FormData {
  const f = new FormData()
  f.set('pack', pack, 'theme.zip')
  const all = { sourceNote: '程序生成', ownsAssets: 'yes', hasPeople: 'no', ...fields }
  for (const [k, v] of Object.entries(all)) f.set(k, v)
  return f
}

/* ── backends: node:sqlite + files, and the Workers adapters over an emulated D1/R2 ── */

function fakeD1(): D1Database {
  const db = new DatabaseSync(':memory:')
  const stmt = (sql: string, params: unknown[] = []): D1PreparedStatement => ({
    bind: (...p) => stmt(sql, p),
    first: async () => { const r = db.prepare(sql).get(...(params as never[])); return (r ? { ...r } : null) as never },
    all: async () => ({ results: db.prepare(sql).all(...(params as never[])).map(r => ({ ...r })) as never[] }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(params as never[])).changes) } }),
    // the batch below needs the raw pieces
    ...({ sql, params } as object),
  })
  return {
    prepare: sql => stmt(sql),
    batch: async list => {
      db.exec('BEGIN')
      try { for (const s of list as unknown as Array<{ sql: string; params: never[] }>) db.prepare(s.sql).run(...s.params); db.exec('COMMIT') }
      catch (e) { db.exec('ROLLBACK'); throw e }
      return []
    },
  }
}
function fakeR2(): R2Bucket & { size(): number } {
  const m = new Map<string, { data: Uint8Array; type?: string }>()
  return {
    put: async (k, v, o) => { m.set(k, { data: v.slice(), type: o?.httpMetadata?.contentType }) },
    get: async k => { const o = m.get(k); return o ? { arrayBuffer: async () => o.data.slice().buffer, httpMetadata: { contentType: o.type } } : null },
    delete: async k => { m.delete(k) },
    size: () => m.size,
  }
}

const dirs: string[] = []
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

type Backend = { name: string; make(): { db: Db; blobs: Blobs } }
const BACKENDS: Backend[] = [
  { name: 'Node (SQLite + files)', make: () => { const d = mkdtempSync(join(tmpdir(), 'hs-api-')); dirs.push(d); return { db: openSqlite(':memory:'), blobs: fileBlobs(d) } } },
  { name: 'Workers adapters (emulated D1 + R2)', make: () => ({ db: d1(fakeD1()), blobs: r2(fakeR2()) }) },
]

function setup(backend: Backend, config: Partial<Config> = {}, extra: { fetch?: typeof fetch } = {}) {
  const { db, blobs } = backend.make()
  const app = createApp({ db, blobs, config: { adminLogins: ['dev-admin'], devLogin: true, secret: 'test-secret', ...config }, ...extra })
  const client = () => {
    let cookie = ''
    const call = async (method: string, path: string, opts: { json?: unknown; form?: FormData; ip?: string; origin?: string | null; base?: string; headers?: Record<string, string> } = {}) => {
      const h = new Headers(opts.headers)
      if (cookie) h.set('cookie', cookie)
      if (method !== 'GET' && opts.origin !== null) h.set('origin', opts.origin ?? ORIGIN)
      let body: BodyInit | undefined
      if (opts.json !== undefined) { body = JSON.stringify(opts.json); h.set('content-type', 'application/json') }
      if (opts.form) body = opts.form
      const res = await app.fetch(new Request((opts.base ?? ORIGIN) + path, { method, headers: h, body }), { clientIp: opts.ip ?? '10.0.0.1' })
      for (const c of res.headers.getSetCookie()) {
        const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1)
        if (k === 'hs_session') cookie = v ? `hs_session=${v}` : ''
        if (k === 'hs_oauth') cookie = [cookie.split('; ').filter(x => x && !x.startsWith('hs_oauth=')).join('; '), v ? `hs_oauth=${v}` : ''].filter(Boolean).join('; ')
      }
      return res
    }
    return {
      call,
      get cookie() { return cookie },
      json: async (method: string, path: string, opts = {}) => { const r = await call(method, path, opts); return { status: r.status, body: await r.json() as any } },
      login: async (name: string) => { const r = await call('POST', '/api/auth/dev', { json: { login: name } }); assert.equal(r.status, 200); return (await r.json() as any).user },
    }
  }
  return { app, db, blobs, client }
}

for (const backend of BACKENDS) {
  describe(`community API — ${backend.name}`, () => {
    it('applies the review policy only to new submissions that pass automatic checks', async () => {
      const { client } = setup(backend)
      const admin = client(), author = client(), anonymous = client()
      await admin.login('admin')
      await author.login('author')
      assert.equal((await anonymous.json('GET', '/api/health')).body.reviewRequired, true)
      assert.equal((await anonymous.json('GET', '/api/admin/settings')).status, 401)
      assert.equal((await author.json('PATCH', '/api/admin/settings', { json: { reviewRequired: false } })).status, 403)
      assert.equal((await admin.json('PATCH', '/api/admin/settings', { json: { reviewRequired: 'false' } })).status, 400)
      assert.equal((await admin.json('PATCH', '/api/admin/settings', { json: { reviewRequired: false }, origin: 'https://example.test' })).status, 403)
      const pending = await author.json('POST', '/api/submissions', { form: form(await packOf(design())) })
      assert.equal(pending.status, 201)
      assert.equal(pending.body.status, 'pending')
      assert.equal((await admin.json('PATCH', '/api/admin/settings', { json: { reviewRequired: false } })).body.reviewRequired, false)
      assert.equal((await admin.json('GET', '/api/admin/settings')).body.reviewRequired, false)
      assert.equal((await anonymous.json('GET', '/api/health')).body.reviewRequired, false)
      const invalid = await author.json('POST', '/api/submissions', { form: form(new Blob(['bad zip'])) })
      assert.equal(invalid.status, 422)
      const published = await author.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 55 }))) })
      assert.equal(published.status, 201)
      assert.equal(published.body.status, 'approved')
      assert.equal((await anonymous.json('GET', '/api/themes/' + published.body.themeId)).status, 200)
      assert.equal((await anonymous.json('GET', '/api/themes/' + pending.body.themeId)).status, 404)
      assert.equal((await admin.json('PATCH', '/api/admin/settings', { json: { reviewRequired: true } })).body.reviewRequired, true)
      const after = await author.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 85 }))) })
      assert.equal(after.body.status, 'pending')
      assert.equal((await anonymous.json('GET', '/api/themes/' + published.body.themeId)).status, 200)
      const audit = (await admin.json('GET', '/api/admin/audit')).body.audit
      assert.deepEqual(audit.filter((row: { action: string }) => row.action === 'review-policy').map((row: { detail: string }) => row.detail), ['required', 'direct'])
    })

    it('does not publish a submission after its author is deleted during upload', async () => {
      const { blobs, client, db } = setup(backend)
      const admin = client(), author = client()
      await admin.login('admin')
      const user = await author.login('author')
      await admin.json('PATCH', '/api/admin/settings', { json: { reviewRequired: false } })
      const put = blobs.put.bind(blobs)
      blobs.put = async (...args) => {
        await put(...args)
        await db.run('DELETE FROM users WHERE id=?', user.id)
      }
      const result = await author.json('POST', '/api/submissions', { form: form(await packOf(design())) })
      assert.equal(result.status, 409)
      assert.equal(await db.get('SELECT id FROM themes WHERE owner_id=?', user.id), null)
    })

    it('runs the whole path: submit → checks → review → listed → download → favourite', async () => {
      const { client, db } = setup(backend)
      const alice = client(), admin = client(), anon = client()
      assert.equal((await anon.json('GET', '/api/health')).body.devLogin, true)
      assert.equal((await alice.login('alice')).login, 'dev-alice')
      assert.equal((await admin.login('admin')).admin, true)

      const presentation = parsePresentation({ frame: 'lace', material: 'linen', font: 'serif', textSize: 17, codeSize: 14, lineHeight: 1.85, workMode: 'off', focus: 'auto', css: 'composer { border: 2px double var(--cc-ac); }' })
      const sub = await alice.json('POST', '/api/submissions', { form: form(await packOf(withPicture({ presentation }), harborPicture), { description: '夜里的港口', tags: '夜景, 冷色' }) })
      assert.equal(sub.status, 201, JSON.stringify(sub.body))
      assert.equal(sub.body.status, 'pending')
      const id = sub.body.themeId
      assert.match(id, /^t-[a-z0-9]{10}$/)
      assert.ok(sub.body.checks.some((c: any) => c.id === 'picture-readability' && c.level === 'info'), 'says the picture is checked by a person')

      // not public until reviewed
      assert.equal((await anon.json('GET', '/api/themes')).body.themes.length, 0)
      assert.equal((await anon.call('GET', `/api/themes/${id}`)).status, 404)
      assert.equal((await anon.call('GET', `/api/themes/${id}/versions/1.0.0/pack`)).status, 404)
      assert.equal((await alice.call('GET', `/api/themes/${id}/versions/1.0.0/pack`)).status, 200, 'the author can fetch their own pending pack')

      assert.equal((await alice.call('GET', '/api/admin/queue')).status, 403)
      const q = await admin.json('GET', '/api/admin/queue')
      assert.equal(q.body.queue.length, 1)
      const item = q.body.queue[0]
      assert.equal(item.sourceNote, '程序生成')
      assert.deepEqual(item.entry.presentation, presentation, 'review sees the same checked component appearance as the pack')
      const pic = await admin.call('GET', '/' + item.entry.picture.url)
      assert.equal(pic.status, 200, 'reviewers see the picture before it is public')
      assert.equal((await anon.call('GET', '/' + item.entry.picture.url)).status, 404, 'nobody else does')

      assert.equal((await admin.json('POST', `/api/admin/versions/${item.versionId}/decision`, { json: { decision: 'approve' } })).status, 200)
      const list = (await anon.json('GET', '/api/themes')).body.themes
      assert.equal(list.length, 1)
      const e = list[0]
      assert.deepEqual(e.presentation, presentation, 'public gallery retains author component appearance')
      assert.equal(e.name, '夜色'); assert.equal(e.author, 'dev-alice'); assert.deepEqual(e.tags, ['夜景', '冷色'])
      assert.deepEqual(e.tokens, designTokens(withPicture()), 'the site gets exactly the colours the pack holds')
      assert.equal(e.license.id, 'remix'); assert.equal(e.license.remix, true)
      const pub = await anon.call('GET', '/' + e.picture.url)
      assert.equal(pub.status, 200)
      assert.equal(pub.headers.get('cache-control'), 'public, max-age=3600, must-revalidate')
      assert.ok(pub.headers.get('etag'), 'public media includes ETag for conditional revalidation')

      // downloads: once per address and day, and the address itself is not stored
      for (const ip of ['10.0.0.1', '10.0.0.1', '10.0.0.2']) assert.equal((await anon.call('GET', `/${e.pack.url}`, { ip })).status, 200)
      const detail = (await anon.json('GET', `/api/themes/${id}`)).body
      assert.deepEqual(detail.theme.presentation, presentation, 'detail preview does not drop CSS or typography')
      assert.equal(detail.theme.stats.downloads, 2)
      const seen = await db.all<{ hash: string }>('SELECT hash FROM download_seen')
      assert.ok(seen.every(r => /^[0-9a-f]{64}$/.test(r.hash) && !r.hash.includes('10.0.0')))
      assert.equal(detail.versions.length, 1)

      const fav = await alice.json('PUT', `/api/themes/${id}/favorite`)
      assert.deepEqual(fav.body, { favorited: true, favorites: 1 })
      assert.equal((await alice.json('GET', '/api/me/favorites')).body.themes[0].id, id)
      assert.equal((await alice.json('DELETE', `/api/themes/${id}/favorite`)).body.favorites, 0)
      assert.equal((await anon.call('PUT', `/api/themes/${id}/favorite`)).status, 401)

      const author = (await anon.json('GET', '/api/users/dev-alice')).body
      assert.equal(author.themes.length, 1)
    })

    it('turns away packs that fail a check, and says why', async () => {
      const { client } = setup(backend)
      const bob = client()
      await bob.login('bob')
      const reject = async (pack: Blob, check: string, fields = {}) => {
        const r = await bob.json('POST', '/api/submissions', { form: form(pack, fields) })
        assert.equal(r.status, 422, `${check}: ${JSON.stringify(r.body)}`)
        const failed = r.body.checks.filter((c: any) => !c.ok && c.level === 'error').map((c: any) => c.id)
        assert.ok(failed.includes(check), `${check} should fail, failed: ${failed}`)
        return r.body.checks.find((c: any) => c.id === check)
      }
      const unreadable = await reject(await packOf(design({ overrides: { light: { t1: '#F6FAFA', t2: '#F0F4F4' }, dark: {} } })), 'readability')
      assert.match(unreadable.detail, /一键提高可读性/)

      // a JPEG that still carries its camera data
      const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, ...new TextEncoder().encode('Exif\0\0'), 0, 0, 0, 0, 0, 0, 0, 0,
        0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x20, 0x05, 0x00, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xda, 0x00, 0x02])
      const exif = await reject(await packOf(withPicture(), { data: jpeg, ext: 'jpg' }), 'picture-metadata')
      assert.match(exif.detail, /EXIF/)

      // XMP-only artist tool metadata (e.g. Photoshop/Procreate) warns without blocking, and secondary-variant-only contrast warns without blocking
      const xmpJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x22, ...new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0\0\0\0'),
        0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x20, 0x05, 0x00, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xda, 0x00, 0x02])
      const xmpOk = await bob.json('POST', '/api/submissions', { form: form(await packOf(withPicture({ name: 'XMP 画作' }), { data: xmpJpeg, ext: 'jpg' })) })
      assert.equal(xmpOk.status, 201, `XMP-only artwork should not be rejected: ${JSON.stringify(xmpOk.body)}`)
      const xmpCheck = xmpOk.body.checks.find((c: any) => c.id === 'picture-metadata')
      assert.equal(xmpCheck?.level, 'warning')

      const secondaryWarn = await bob.json('POST', '/api/submissions', {
        form: form(await packOf(design({ mode: 'dark', name: '深色为主', overrides: { light: { t1: '#F6FAFA', t2: '#F0F4F4' }, dark: {} } }))),
      })
      assert.equal(secondaryWarn.status, 201, `Secondary-variant-only contrast issue should warn instead of rejecting: ${JSON.stringify(secondaryWarn.body)}`)
      assert.equal(secondaryWarn.body.checks.find((c: any) => c.id === 'readability')?.level, 'warning')

      await reject(await packOf(withPicture(), harborPicture, files => files.map(f => (f.path === 'background.webp' ? { ...f, data: f.data.slice(0, -10) } : f))), 'theme')
      await reject(await packOf(design(), null, files => [...files, { path: 'run-me.js', data: new TextEncoder().encode('alert(1)') }]), 'files')
      await reject(await packOf(design(), null, files => files.map(f => {
        if (f.path !== 'manifest.json') return f
        const m = JSON.parse(new TextDecoder().decode(f.data)); m.license = { id: 'all-yours', label: '?' }
        return { ...f, data: new TextEncoder().encode(JSON.stringify(m)) }
      })), 'license')
      await reject(await packOf(design(), null, files => files.filter(f => f.path !== 'manifest.json')), 'manifest')

      // the form itself
      const missing = await bob.json('POST', '/api/submissions', { form: form(await packOf(design()), { sourceNote: '' }) })
      assert.equal(missing.body.error, 'need-source')
      const rights = await bob.json('POST', '/api/submissions', { form: form(await packOf(design()), { ownsAssets: 'no' }) })
      assert.equal(rights.body.error, 'need-rights')
      const people = await bob.json('POST', '/api/submissions', { form: form(await packOf(design()), { hasPeople: 'yes' }) })
      assert.equal(people.body.error, 'need-consent')
      const big = await bob.json('POST', '/api/submissions', { form: form(await packOf(design())), headers: { 'content-length': String(40 * 1024 * 1024) } })
      assert.equal(big.status, 413)
    })

    it('keeps published versions immutable: changes are new versions, reviewed again', async () => {
      const { client } = setup(backend)
      const carol = client(), admin = client()
      await carol.login('carol'); await admin.login('admin')
      const first = await carol.json('POST', '/api/submissions', { form: form(await packOf(design())) })
      const id = first.body.themeId
      const approveNext = async () => {
        const q = (await admin.json('GET', '/api/admin/queue')).body.queue
        assert.equal((await admin.json('POST', `/api/admin/versions/${q[0].versionId}/decision`, { json: { decision: 'approve' } })).status, 200)
      }
      await approveNext()
      assert.equal((await carol.json('POST', '/api/submissions', { form: form(await packOf(design())) })).body.checks.find((c: any) => c.id === 'duplicate').ok, false)

      const same = await carol.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 30 })), { themeId: id }) })
      assert.equal(same.status, 422)
      assert.ok(same.body.checks.some((c: any) => c.id === 'version' && !c.ok))

      const next = await carol.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 30, version: '1.1.0' })), { themeId: id }) })
      assert.equal(next.status, 201)
      const again = await carol.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 60, version: '1.2.0' })), { themeId: id }) })
      assert.equal(again.body.error, 'pending', 'one pending version at a time')

      // the listed version does not change while the new one waits
      assert.equal((await carol.json('GET', `/api/themes/${id}`)).body.theme.version, '1.0.0')
      const mine = (await carol.json('GET', '/api/me/submissions')).body.themes[0]
      const pending = mine.versions.find((v: any) => v.status === 'pending')
      assert.equal((await carol.json('POST', `/api/me/versions/${pending.id}/withdraw`)).status, 200)
      assert.equal((await carol.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 60, version: '1.2.0' })), { themeId: id }) })).status, 201)
      await approveNext()
      const d = (await carol.json('GET', `/api/themes/${id}`)).body
      assert.equal(d.theme.version, '1.2.0')
      assert.deepEqual(d.versions.map((v: any) => v.version), ['1.2.0', '1.0.0'])
      assert.equal((await carol.call('GET', `/api/themes/${id}/versions/1.0.0/pack`)).status, 200, 'older versions stay downloadable')

      // someone else cannot add versions to it
      const dave = client(); await dave.login('dave')
      assert.equal((await dave.json('POST', '/api/submissions', { form: form(await packOf(design({ version: '9.0.0', ah: 90 })), { themeId: id }) })).status, 404)

      // rejected: the author sees the reason
      await carol.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 120, version: '2.0.0' })), { themeId: id }) })
      const q = (await admin.json('GET', '/api/admin/queue')).body.queue
      assert.equal((await admin.json('POST', `/api/admin/versions/${q[0].versionId}/decision`, { json: { decision: 'reject' } })).body.error, 'need-reason')
      await admin.json('POST', `/api/admin/versions/${q[0].versionId}/decision`, { json: { decision: 'reject', reason: '强调色太刺眼' } })
      const rejected = (await carol.json('GET', '/api/me/submissions')).body.themes[0].versions.find((v: any) => v.status === 'rejected')
      assert.equal(rejected.reason, '强调色太刺眼')
    })

    it('handles reports, take-downs and restores, with an audit trail', async () => {
      const { client } = setup(backend)
      const erin = client(), admin = client(), frank = client(), anon = client()
      await erin.login('erin'); await admin.login('admin'); await frank.login('frank')
      const id = (await erin.json('POST', '/api/submissions', { form: form(await packOf(design())) })).body.themeId
      const q = (await admin.json('GET', '/api/admin/queue')).body.queue
      await admin.json('POST', `/api/admin/versions/${q[0].versionId}/decision`, { json: { decision: 'approve' } })

      assert.equal((await frank.json('POST', `/api/themes/${id}/reports`, { json: { reason: 'nope' } })).status, 400)
      assert.equal((await frank.json('POST', `/api/themes/${id}/reports`, { json: { reason: 'other' } })).body.error, 'need-detail')
      assert.equal((await frank.json('POST', `/api/themes/${id}/reports`, { json: { reason: 'copyright', detail: '背景图是某摄影师的作品' } })).status, 201)
      const reports = (await admin.json('GET', '/api/admin/reports')).body.reports
      assert.equal(reports.length, 1)
      assert.equal(reports[0].reporter, 'dev-frank')
      assert.equal((await admin.json('POST', `/api/admin/reports/${reports[0].id}/resolve`, { json: { action: 'remove' } })).body.error, 'need-reason')
      assert.equal((await admin.json('POST', `/api/admin/reports/${reports[0].id}/resolve`, { json: { action: 'remove', note: '核实为他人作品' } })).status, 200)

      const gone = await anon.json('GET', `/api/themes/${id}`)
      assert.equal(gone.status, 410)
      assert.equal(gone.body.removed.reason, '核实为他人作品')
      assert.equal((await anon.json('GET', '/api/themes')).body.themes.length, 0)
      assert.equal((await anon.call('GET', `/api/themes/${id}/versions/1.0.0/pack`)).status, 410)
      assert.equal((await erin.json('POST', '/api/submissions', { form: form(await packOf(design({ version: '1.0.1', ah: 50 })), { themeId: id }) })).body.error, 'removed')

      assert.equal((await admin.json('POST', `/api/admin/themes/${id}/restore`)).status, 200)
      assert.equal((await anon.json('GET', '/api/themes')).body.themes.length, 1)
      const audit = (await admin.json('GET', '/api/admin/audit')).body.audit.map((a: any) => a.action)
      for (const a of ['submit', 'approve', 'report', 'remove', 'restore']) assert.ok(audit.includes(a), `audit has ${a}`)
    })

    it('checks remix licences against the original', async () => {
      const { client } = setup(backend)
      const gina = client(), hank = client(), admin = client()
      await gina.login('gina'); await hank.login('hank'); await admin.login('admin')
      const own = (await gina.json('POST', '/api/submissions', { form: form(await packOf(design({ license: 'personal', name: '只给自己' }))) })).body.themeId
      await admin.json('POST', `/api/admin/versions/${(await admin.json('GET', '/api/admin/queue')).body.queue[0].versionId}/decision`, { json: { decision: 'approve' } })
      const remixOf = { id: own, name: '只给自己', author: 'dev-gina' }
      const r = await hank.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 300, remixOf }))) })
      assert.equal(r.status, 422)
      assert.ok(r.body.checks.some((c: any) => c.id === 'remix' && !c.ok && c.level === 'error'))
      const official = await hank.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 310, remixOf: { id: 'official-harbor', name: '夜港', author: 'cc-haha-skin' } }))) })
      assert.equal(official.status, 201)
      assert.ok(official.body.checks.some((c: any) => c.id === 'remix' && c.ok))
      const personal = await hank.json('POST', '/api/submissions', { form: form(await packOf(design({ ah: 320, remixOf: { id: 'official-claudette', name: '暖金书房', author: 'yfcyy889-ops' } }))) })
      assert.equal(personal.status, 422)
      assert.ok(personal.body.checks.some((c: any) => c.id === 'remix' && !c.ok && c.level === 'error'))
    })

    it('protects accounts: same-origin writes, dev login on localhost only, admin rights, daily limits', async () => {
      const { client } = setup(backend)
      const ivy = client()
      await ivy.login('ivy')
      assert.equal((await ivy.call('POST', '/api/auth/logout', { origin: null })).status, 403, 'no Origin, no write')
      assert.equal((await ivy.call('POST', '/api/auth/logout', { origin: 'https://evil.example' })).status, 403)
      const away = client()
      assert.equal((await away.call('POST', '/api/auth/dev', { json: { login: 'x' }, base: 'https://skins.example.com', origin: 'https://skins.example.com' })).status, 404)
      assert.equal((await away.json('GET', '/api/health', { base: 'https://skins.example.com' })).body.devLogin, false)
      assert.equal((await ivy.call('POST', '/api/admin/themes/t-0000000000/remove', { json: { reason: 'x' } })).status, 403)
      for (let i = 0; i < 10; i++) await ivy.call('POST', '/api/submissions', { form: form(new Blob([new Uint8Array([1, 2, 3])])) })
      assert.equal((await ivy.json('POST', '/api/submissions', { form: form(await packOf(design())) })).status, 429)
      assert.equal((await ivy.json('POST', '/api/auth/logout')).status, 200)
      assert.equal((await ivy.json('GET', '/api/me')).body.user, null)

      const off = setup(backend, { devLogin: false }).client()
      assert.equal((await off.call('POST', '/api/auth/dev', { json: { login: 'x' } })).status, 404)
    })

    it('keeps a theme\'s stickers and pet with the version, private until it is approved', async () => {
      const { client, blobs } = setup(backend)
      const lee = client(), admin = client(), anon = client()
      await lee.login('lee'); await admin.login('admin')
      const ink = (f: string) => new Uint8Array(readFileSync(new URL(`../../../themes/ink/${f}`, import.meta.url)))
      const d = withPicture({
        name: '纸鹤',
        style: { bubble: 'outline', glow: 0.4, accentActive: true, details: true, syntax: true, terminal: true },
        effects: { particles: { kind: 'petals', density: 0.3, speed: 0.3, size: 0.5, opacity: 0.8, color: '#C8463B', where: 'home' }, motion: { drift: 0.3, parallax: 0.2 } },
        stickers: [{ anchor: 'composer', layer: 'front', size: 96, x: 0, y: 6, opacity: 1, where: 'home', flip: false, ext: 'png' }],
        pet: { name: '红纸鹤', description: null, ext: 'png' },
      })
      const files = await buildThemePack(d, harborPicture, { createdAt: '2026-10-14T00:00:00.000Z', stickers: [{ data: ink('sticker-1.png') }], pet: { data: ink('pet.png') } })
      const sub = await lee.json('POST', '/api/submissions', { form: form(new Blob([writeZip(files)], { type: 'application/zip' })) })
      assert.equal(sub.status, 201, JSON.stringify(sub.body))
      assert.ok(sub.body.checks.some((c: any) => c.id === 'syntax' && c.ok), 'code colours are checked')
      assert.ok(sub.body.checks.some((c: any) => c.id === 'decor'))
      const item = (await admin.json('GET', '/api/admin/queue')).body.queue[0]
      const sticker = item.entry.stickers[0]
      assert.equal(sticker.anchor, 'composer'); assert.match(sticker.url, /^api\/media\/[0-9a-f]{64}\.png$/)
      assert.equal(item.entry.pet.name, '红纸鹤')
      assert.equal(item.entry.effects.particles.kind, 'petals')
      assert.equal(item.entry.style.bubble, 'outline')
      assert.equal((await admin.call('GET', '/' + sticker.url)).status, 200, 'reviewers see the sticker')
      assert.equal((await anon.call('GET', '/' + sticker.url)).status, 404, 'nobody else does yet')
      await admin.json('POST', `/api/admin/versions/${item.versionId}/decision`, { json: { decision: 'approve' } })
      const e = (await anon.json('GET', `/api/themes/${sub.body.themeId}`)).body.theme
      const pic = await anon.call('GET', '/' + e.pet.url)
      assert.equal(pic.status, 200); assert.equal(pic.headers.get('content-type'), 'image/png')
      assert.deepEqual(new Uint8Array(await pic.arrayBuffer()), ink('pet.png'))
      // and they become inaccessible immediately on account deletion (and are reclaimed after deferred GC sweep)
      await lee.json('DELETE', '/api/me', { json: { confirm: 'dev-lee' } })
      assert.equal((await anon.call('GET', '/' + sticker.url)).status, 404, 'the sticker is no longer served after account deletion')
      assert.equal((await anon.call('GET', '/' + e.pet.url)).status, 404, 'so is the pet')
    })

    it('deletes an account with everything it published', async () => {
      const { client, blobs } = setup(backend)
      const jo = client(), admin = client(), kim = client()
      await jo.login('jo'); await admin.login('admin'); await kim.login('kim')
      const id = (await jo.json('POST', '/api/submissions', { form: form(await packOf(withPicture(), harborPicture), {}) })).body.themeId
      await admin.json('POST', `/api/admin/versions/${(await admin.json('GET', '/api/admin/queue')).body.queue[0].versionId}/decision`, { json: { decision: 'approve' } })
      const e = (await kim.json('GET', `/api/themes/${id}`)).body.theme
      await kim.json('PUT', `/api/themes/${id}/favorite`)
      const packKey = `packs/${e.pack.sha256}.zip`
      assert.ok(await blobs.get(packKey))

      assert.equal((await jo.json('DELETE', '/api/me', { json: {} })).body.error, 'confirm')
      const del = await jo.json('DELETE', '/api/me', { json: { confirm: 'dev-jo' } })
      assert.equal(del.body.deletedThemes, 1)
      assert.equal((await kim.call('GET', `/api/themes/${id}`)).status, 404)
      assert.equal((await kim.json('GET', '/api/me/favorites')).body.themes.length, 0)
      assert.equal((await kim.call('GET', '/' + e.pack.url)).status, 404, 'the pack is no longer downloadable')
      assert.equal((await kim.call('GET', '/' + e.picture.url)).status, 404, 'the picture is no longer served')
      assert.equal((await jo.json('GET', '/api/me')).body.user, null)
    })
  })
}

describe('GitHub login', () => {
  const ghFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('https://github.com/login/oauth/access_token')) {
      const body = new URLSearchParams(String(init?.body))
      assert.match(body.get('code_verifier')!, /^[A-Za-z0-9_-]{43}$/)
      assert.equal(body.get('redirect_uri'), `${ORIGIN}/api/auth/github/callback`)
      return Response.json(body.get('code') === 'good' ? { access_token: 'gho_test', token_type: 'bearer' } : { error: 'bad_verification_code' })
    }
    if (url === 'https://api.github.com/user') return Response.json({ id: 42, login: 'octo-cat', name: 'Octo', avatar_url: 'https://avatars.githubusercontent.com/u/42' })
    throw new Error('unexpected ' + url)
  }) as typeof fetch

  it('signs in through GitHub with a state check, and keeps only the public profile', async () => {
    const { client, db } = setup(BACKENDS[0], { githubClientId: 'cid', githubClientSecret: 'secret', devLogin: false }, { fetch: ghFetch })
    const c = client()
    assert.equal((await c.json('GET', '/api/health')).body.github, true)
    const start = await c.call('GET', '/api/auth/github?return=/submit/')
    assert.equal(start.status, 302)
    const loc = new URL(start.headers.get('location')!)
    assert.equal(loc.origin + loc.pathname, 'https://github.com/login/oauth/authorize')
    assert.equal(loc.searchParams.get('redirect_uri'), `${ORIGIN}/api/auth/github/callback`)
    assert.equal(loc.searchParams.get('scope'), '', 'no extra permissions asked')
    assert.equal(loc.searchParams.get('code_challenge_method'), 'S256')
    const state = loc.searchParams.get('state')!

    const bad = await c.call('GET', `/api/auth/github/callback?code=good&state=forged`)
    assert.match(bad.headers.get('location')!, /login_error=state/)

    const again = await c.call('GET', '/api/auth/github?return=/submit/')
    const state2 = new URL(again.headers.get('location')!).searchParams.get('state')!
    assert.notEqual(state2, state)
    const ok = await c.call('GET', `/api/auth/github/callback?code=good&state=${state2}`)
    assert.equal(ok.status, 302)
    assert.equal(ok.headers.get('location'), '/submit/')
    const cookie = ok.headers.getSetCookie().find(x => x.startsWith('hs_session='))!
    assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/)
    const me = (await c.json('GET', '/api/me')).body.user
    assert.equal(me.login, 'octo-cat')
    const row = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE github_id = 42')
    assert.ok(row && !Object.values(row).includes('gho_test'), 'the GitHub token is not stored')
  })

  it('does not offer GitHub login until it is configured', async () => {
    const { client } = setup(BACKENDS[0], { devLogin: false })
    const c = client()
    assert.equal((await c.json('GET', '/api/health')).body.github, false)
    assert.equal((await c.call('GET', '/api/auth/github')).status, 404)
  })
})

describe('Workers entry', () => {
  it('serves pages from static assets and /api from the app', async () => {
    const assets = { fetch: async (r: Request) => new Response('asset:' + new URL(r.url).pathname) }
    const env = { DB: fakeD1(), PACKS: fakeR2(), ASSETS: assets, SECRET: 's'.repeat(32), ADMIN_LOGINS: 'someone' }
    assert.equal(await (await worker.fetch(new Request('https://x.example/themes/'), env)).text(), 'asset:/themes/')
    const healthRes = await worker.fetch(new Request('https://x.example/api/health'), env)
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY')
    assert.match(healthRes.headers.get('content-security-policy') || '', /frame-ancestors 'none'/)
    const health = await healthRes.json() as any
    assert.equal(health.ok, true)
    assert.equal(health.devLogin, false, 'never a development login on Workers')

    // Canonical 301 redirects for www.<canonical> and *.workers.dev HTML routes (preserving /api/* compatibility)
    const canonicalEnv = { ...env, PUBLIC_ORIGIN: 'https://cc-haha-skin.com' }
    const wwwRes = await worker.fetch(new Request('https://www.cc-haha-skin.com/themes/?tone=dark'), canonicalEnv)
    assert.equal(wwwRes.status, 301)
    assert.equal(wwwRes.headers.get('location'), 'https://cc-haha-skin.com/themes/?tone=dark')
    assert.ok(wwwRes.headers.get('strict-transport-security'))
    const devRes = await worker.fetch(new Request('https://cc-haha-skin.cc-haha-skin.workers.dev/studio/'), canonicalEnv)
    assert.equal(devRes.status, 301)
    assert.equal(devRes.headers.get('location'), 'https://cc-haha-skin.com/studio/')
    const canonicalPass = await worker.fetch(new Request('https://cc-haha-skin.com/themes/'), canonicalEnv)
    assert.equal(canonicalPass.status, 200)
    assert.equal(await canonicalPass.text(), 'asset:/themes/')
    const legacyApi = await worker.fetch(new Request('https://cc-haha-skin.cc-haha-skin.workers.dev/api/health'), canonicalEnv)
    assert.equal(legacyApi.status, 200)
  })

  it('rejects malformed numeric IDs with 400 and allows ai-jobs keys in fileBlobs', async () => {
    const { client, blobs } = setup(BACKENDS[0])
    const admin = client()
    await admin.login('admin')
    assert.equal((await admin.call('POST', '/api/me/versions/not-a-number/withdraw')).status, 400)
    assert.equal((await admin.call('POST', '/api/admin/versions/abc/decision', { json: { decision: 'approve' } })).status, 400)
    assert.equal((await admin.call('POST', '/api/admin/reports/0/resolve', { json: { action: 'dismiss', note: 'ok' } })).status, 400)
    // Node fileBlobs must support private AI job images while rejecting traversal keys
    await blobs.put('ai-jobs/job_test_001.png', new Uint8Array([1, 2, 3]), 'image/png')
    const got = await blobs.get('ai-jobs/job_test_001.png')
    assert.deepEqual(got?.data, new Uint8Array([1, 2, 3]))
    await blobs.delete('ai-jobs/job_test_001.png')
    await assert.rejects(() => blobs.put('ai-jobs/../escape.png', new Uint8Array([1]), 'image/png'), /unexpected storage key/)
  })
})
