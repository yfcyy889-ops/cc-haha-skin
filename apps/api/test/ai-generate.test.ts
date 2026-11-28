import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createApp } from '../src/app.ts'
import { buildServerPrompt, migrateAiGenerate, parseAiImageConfig } from '../src/ai-generate.ts'
import { buildPrompt } from '../../studio/src/prompt.js'
import { PROMPT_ASSET_TYPES, type PromptAssetType } from '../../../packages/engine/src/prompt.ts'
import { workerConfig, type WorkerEnv } from '../worker/worker.ts'
import { randomToken, sha256Text } from '../src/http.ts'
import type { AiImageConfig, Blobs, Db, SqlValue } from '../src/types.ts'

const ORIGIN = 'http://127.0.0.1:5175'
const AT = '2026-11-24T12:00:00.000Z'
// Real static WebP from an official theme so scanPicture checks real headers and dimensions.
const SAMPLE_WEBP = new Uint8Array(readFileSync(new URL('../../../themes/dawn/background.webp', import.meta.url)))
const SAMPLE_B64 = Buffer.from(SAMPLE_WEBP).toString('base64')

async function setup(aiImage?: AiImageConfig, fetchImpl?: typeof fetch, allowLocalAiHttp = false) {
  const sql = new DatabaseSync(':memory:')
  const db: Db = {
    get: async <T>(q: string, ...p: SqlValue[]) => (sql.prepare(q).get(...p) ?? null) as T | null,
    all: async <T>(q: string, ...p: SqlValue[]) => sql.prepare(q).all(...p) as T[],
    run: async (q, ...p) => ({ changes: Number(sql.prepare(q).run(...p).changes) }),
    batch: async statements => {
      sql.exec('BEGIN')
      try { for (const s of statements) sql.prepare(s.sql).run(...s.params); sql.exec('COMMIT') }
      catch (error) { sql.exec('ROLLBACK'); throw error }
    },
  }
  const files = new Map<string, { data: Uint8Array; contentType: string }>()
  const blobs: Blobs = {
    put: async (key, data, contentType) => { files.set(key, { data: new Uint8Array(data), contentType }) },
    get: async key => files.get(key) ?? null,
    delete: async key => { files.delete(key) },
  }
  const app = createApp({
    db,
    blobs,
    config: {
      adminLogins: ['admin-gh'],
      devLogin: false,
      secret: 'ai-gen-test-secret',
      aiImage,
      allowLocalAiHttp,
    },
    fetch: fetchImpl,
    now: () => new Date(AT),
  })
  await app.fetch(new Request(ORIGIN + '/api/health'))
  async function user(login: string, role = 'user') {
    await db.run('INSERT INTO users(login,name,role,created_at) VALUES (?,?,?,?)', login, login, role, AT)
    const id = (await db.get<{ id: number }>('SELECT id FROM users WHERE login = ?', login))!.id
    const token = randomToken()
    await db.run('INSERT INTO sessions VALUES (?,?,?,?)', await sha256Text(token), id, AT, '2027-01-01T00:00:00.000Z')
    return { id, login, cookie: 'hs_session=' + token }
  }
  const admin = await user('admin-gh', 'admin')
  const alice = await user('alice', 'user')
  const bob = await user('bob', 'user')

  async function call(method: string, path: string, who?: { cookie: string }, body?: unknown, opts: { origin?: string } = {}) {
    const headers: Record<string, string> = {}
    if (who) headers.cookie = who.cookie
    if (method !== 'GET') headers.origin = opts.origin ?? ORIGIN
    if (body !== undefined) headers['content-type'] = 'application/json'
    const response = await app.fetch(
      new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      { clientIp: '192.0.2.10' },
    )
    const ct = response.headers.get('content-type') ?? ''
    const data = ct.includes('application/json') ? await response.json() as any : new Uint8Array(await response.arrayBuffer())
    return { status: response.status, headers: response.headers, body: data }
  }
  return { db, files, app, admin, alice, bob, call }
}

describe('in-site AI image generation (mocked providers, zero live calls)', () => {
  it('stays OFF by default and validates server configuration fail-closed', async () => {
    const { call, admin } = await setup(undefined)
    const h = await call('GET', '/api/health')
    assert.equal(h.status, 200)
    assert.equal(h.body.aiGenerate, false)
    assert.equal('aiProvider' in h.body, false)
    assert.equal('aiAdminOnly' in h.body, false)
    const disabled = await call('POST', '/api/ai/jobs', admin, { subject: '雪夜木屋' })
    assert.equal(disabled.status, 503)
    assert.equal(disabled.body.error, 'ai-disabled')

    assert.equal(parseAiImageConfig({}), undefined)
    assert.throws(() => parseAiImageConfig({ provider: 'bailian' }), /configured together/)
    assert.throws(() => parseAiImageConfig({ apiKey: 'sk-only' }), /configured together/)
    assert.throws(() => parseAiImageConfig({ provider: 'unknown', apiKey: 'sk-x' }), /must be one of/)
    assert.throws(() => parseAiImageConfig({ provider: 'openai-compat', apiKey: 'sk-x' }), /AI_IMAGE_BASE_URL is required/)
    assert.throws(() => parseAiImageConfig({ provider: 'openai', apiKey: 'sk-x', baseUrl: 'https://relay.example.com/v1' }), /only allowed/)
    assert.throws(() => parseAiImageConfig({ provider: 'openai-compat', apiKey: 'sk-x', baseUrl: 'http://127.0.0.1:8787/v1' }, { allowLocalHttp: false }), /HTTPS/)
    assert.throws(() => parseAiImageConfig({ provider: 'openai-compat', apiKey: 'sk-x', baseUrl: 'https://user:pass@relay.example.com/v1' }), /credentials/)
    const localOk = parseAiImageConfig({ provider: 'openai-compat', apiKey: 'sk-x', baseUrl: 'http://127.0.0.1:8787/v1/' }, { allowLocalHttp: true })
    assert.equal(localOk?.baseUrl, 'http://127.0.0.1:8787/v1')
    assert.equal(localOk?.adminOnly, true)

    // Worker fails closed on HTTP openai-compat baseUrl while allowing HTTPS shared gateway.
    const baseWorkerEnv = { DB: {} as any, PACKS: {} as any, ASSETS: {} as any, SECRET: 's'.repeat(32) } as WorkerEnv
    assert.throws(() => workerConfig({ ...baseWorkerEnv, AI_IMAGE_PROVIDER: 'openai-compat', AI_IMAGE_API_KEY: 'sk-test', AI_IMAGE_BASE_URL: 'http://127.0.0.1:8787/v1' }), /HTTPS/)
    const wCfg = workerConfig({ ...baseWorkerEnv, AI_IMAGE_PROVIDER: 'openai-compat', AI_IMAGE_API_KEY: 'sk-test', AI_IMAGE_BASE_URL: 'https://relay.example.com/v1', AI_IMAGE_MODEL: 'flux-pro', AI_IMAGE_ADMIN_ONLY: 'false' })
    assert.equal(wCfg.aiImage?.provider, 'openai-compat')
    assert.equal(wCfg.aiImage?.baseUrl, 'https://relay.example.com/v1')
    assert.equal(wCfg.aiImage?.model, 'flux-pro')
    assert.equal(wCfg.aiImage?.adminOnly, false)

    // Server prompt builder matches Studio prompt.js verbatim across zh/en and all styles.
    for (const lang of ['zh', 'en'] as const) {
      for (const style of ['anime', 'watercolor', 'ink', 'photo', 'pixel', 'minimal'] as const) {
        const opts = { lang, style, mood: 'dark' as const, person: 'right' as const, subject: '雪夜木屋', hex: '#446688' }
        assert.equal(buildServerPrompt(opts), buildPrompt(opts))
      }
    }
  })

  it('enforces auth, adminOnly rollout, same-origin CSRF, strict input schema and owner-only image access', async () => {
    const calls: string[] = []
    const mockFetch: typeof fetch = async (input) => {
      calls.push(String(input))
      return new Response(JSON.stringify({ data: [{ b64_json: SAMPLE_B64 }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const { call, admin, alice } = await setup(
      { provider: 'openai-compat', apiKey: 'sk-secret', baseUrl: 'https://relay.example.com/v1', adminOnly: true, dailyLimitPerUser: 5, dailyLimitGlobal: 20 },
      mockFetch,
    )
    const h = await call('GET', '/api/health')
    assert.equal(h.body.aiGenerate, true)
    assert.equal('aiProvider' in h.body, false)
    assert.equal('aiAdminOnly' in h.body, false)
    assert.equal(JSON.stringify(h.body).includes('sk-secret'), false)
    assert.equal(JSON.stringify(h.body).includes('relay.example.com'), false)

    assert.equal((await call('POST', '/api/ai/jobs', undefined, { subject: '山林' })).status, 401)
    assert.equal((await call('POST', '/api/ai/jobs', admin, { subject: '山林' }, { origin: 'https://evil.test' })).status, 403)
    assert.equal((await call('POST', '/api/ai/jobs', alice, { subject: '山林' })).status, 403)
    assert.equal((await call('POST', '/api/ai/jobs', admin, { subject: '山林', url: 'https://evil.test' })).status, 400)
    assert.equal((await call('POST', '/api/ai/jobs', admin, { subject: 'a'.repeat(81) })).status, 400)
    assert.equal(calls.length, 0)

    const ok = await call('POST', '/api/ai/jobs', admin, { subject: '雪夜书房', style: 'minimal', mood: 'dark', person: 'none', hex: '#3A6B7C' })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.job.status, 'succeeded')
    assert.equal(calls[0], 'https://relay.example.com/v1/images/generations')

    // Non-owner cannot read job status or private image bytes.
    assert.equal((await call('GET', `/api/ai/jobs/${ok.body.job.id}`, alice)).status, 403)
    assert.equal((await call('GET', `/api/ai/jobs/${ok.body.job.id}/image`, alice)).status, 403)
    const img = await call('GET', `/api/ai/jobs/${ok.body.job.id}/image`, admin)
    assert.equal(img.status, 200)
    assert.equal(img.headers.get('content-type'), 'image/webp')
    assert.equal(img.headers.get('cache-control'), 'private, no-store')
    assert.equal(img.headers.get('x-content-type-options'), 'nosniff')
    assert.deepEqual(img.body, SAMPLE_WEBP)
  })

  it('supports Bailian DashScope async submit -> poll -> safe download -> private serve without exposing upstream URLs', async () => {
    let pollStep = 0
    const seen: Array<{ url: string; method: string; headers: Headers; body?: any }> = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const headers = new Headers(init?.headers)
      seen.push({ url, method: init?.method ?? 'GET', headers, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
      if (url === 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis') {
        assert.equal(headers.get('x-dashscope-async'), 'enable')
        assert.equal(headers.get('authorization'), 'Bearer bailian-key')
        return new Response(JSON.stringify({ output: { task_id: 'ds_task_001', task_status: 'PENDING' } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url === 'https://dashscope.aliyuncs.com/api/v1/tasks/ds_task_001') {
        pollStep++
        if (pollStep === 1) {
          return new Response(JSON.stringify({ output: { task_status: 'RUNNING' } }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return new Response(JSON.stringify({
          output: { task_status: 'SUCCEEDED', results: [{ url: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/temp/out.webp' }] },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url === 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/temp/out.webp') {
        assert.equal(init?.redirect, 'manual')
        return new Response(SAMPLE_WEBP, { status: 200, headers: { 'content-type': 'image/webp' } })
      }
      throw new Error('Unexpected fetch: ' + url)
    }

    const { call, admin, files } = await setup(
      { provider: 'bailian', apiKey: 'bailian-key', model: 'qwen-image-3.0', adminOnly: true },
      mockFetch,
    )
    const created = await call('POST', '/api/ai/jobs', admin, { subject: '秋日枫林书桌', style: 'anime', mood: 'light', person: 'right', hex: '#C86446' })
    assert.equal(created.status, 202)
    assert.equal(created.body.job.status, 'running')
    assert.equal(created.body.job.imageUrl, null)
    // Prompt carries cc-haha layout & no-baked-particles rules.
    assert.match(seen[0].body.input.prompt, /左侧约 18%/)
    assert.match(seen[0].body.input.prompt, /不要把飘雪、花瓣、雨丝/)
    assert.equal(seen[0].body.parameters.n, 1)

    const p1 = await call('GET', `/api/ai/jobs/${created.body.job.id}`, admin)
    assert.equal(p1.status, 200)
    assert.equal(p1.body.job.status, 'running')

    const p2 = await call('GET', `/api/ai/jobs/${created.body.job.id}`, admin)
    assert.equal(p2.status, 200)
    assert.equal(p2.body.job.status, 'succeeded')
    assert.equal(p2.body.job.imageUrl, `api/ai/jobs/${created.body.job.id}/image`)
    assert.equal(JSON.stringify(p2.body).includes('aliyuncs.com'), false)
    assert.equal(files.has(`ai-jobs/${created.body.job.id}.webp`), true)

    const img = await call('GET', `/api/ai/jobs/${created.body.job.id}/image`, admin)
    assert.equal(img.status, 200)
    assert.deepEqual(img.body, SAMPLE_WEBP)
  })

  it('supports Volcano Ark sync generation and OpenAI-compat URL delivery (BlockForge Studio shared gateway)', async () => {
    const arkCalls: any[] = []
    const arkFetch: typeof fetch = async (input, init) => {
      arkCalls.push({ url: String(input), body: JSON.parse(String(init?.body)) })
      return new Response(JSON.stringify({ data: [{ b64_json: SAMPLE_B64 }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const arkEnv = await setup({ provider: 'ark', apiKey: 'ark-key', adminOnly: false }, arkFetch)
    const arkRes = await arkEnv.call('POST', '/api/ai/jobs', arkEnv.alice, { subject: '雪松木屋', style: 'watercolor', mood: 'dark', hex: '#284560' })
    assert.equal(arkRes.status, 200)
    assert.equal(arkRes.body.job.status, 'succeeded')
    assert.equal(arkCalls[0].url, 'https://ark.cn-beijing.volces.com/api/v3/images/generations')
    assert.equal(arkCalls[0].body.watermark, false)

    // Shared BlockForge Studio local OpenAI-compatible gateway returning a URL on the gateway host.
    const gwFetch: typeof fetch = async (input) => {
      const url = String(input)
      if (url === 'http://127.0.0.1:8787/v1/images/generations') {
        return new Response(JSON.stringify({ data: [{ url: 'http://127.0.0.1:8787/files/gen-1.webp' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url === 'http://127.0.0.1:8787/files/gen-1.webp') {
        return new Response(SAMPLE_WEBP, { status: 200, headers: { 'content-type': 'image/webp' } })
      }
      throw new Error('Unexpected fetch: ' + url)
    }
    const gwEnv = await setup(
      { provider: 'openai-compat', apiKey: 'shared-relay-key', baseUrl: 'http://127.0.0.1:8787/v1', model: 'qwen-image', adminOnly: false },
      gwFetch,
      true,
    )
    const gwRes = await gwEnv.call('POST', '/api/ai/jobs', gwEnv.alice, { subject: '像素风格塔楼', style: 'pixel', mood: 'light', lang: 'en', hex: '#557799' })
    assert.equal(gwRes.status, 200)
    assert.equal(gwRes.body.job.status, 'succeeded')
    assert.ok(gwRes.body.job.width > 64 && gwRes.body.job.height > 64)
  })

  it('enforces idempotency deduplication, atomic per-user/global daily quotas and no blind retry on timeout', async () => {
    let upstreamCount = 0
    let failMode: 'none' | 'timeout' = 'none'
    const mockFetch: typeof fetch = async () => {
      upstreamCount++
      if (failMode === 'timeout') throw new Error('network timeout')
      return new Response(JSON.stringify({ data: [{ b64_json: SAMPLE_B64 }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const { call, alice, bob, db } = await setup(
      { provider: 'openai', apiKey: 'sk-oai', adminOnly: false, dailyLimitPerUser: 2, dailyLimitGlobal: 3 },
      mockFetch,
    )

    // Quota endpoint requires login and reports live per-user remaining counts.
    assert.equal((await call('GET', '/api/ai/quota')).status, 401)
    const q0 = await call('GET', '/api/ai/quota', alice)
    assert.equal(q0.status, 200)
    assert.equal(q0.body.quota.used, 0)
    assert.equal(q0.body.quota.limit, 2)
    assert.equal(q0.body.quota.remaining, 2)

    // Same idempotencyKey returns existing job without calling upstream again.
    const r1 = await call('POST', '/api/ai/jobs', alice, { subject: '海边灯塔', idempotencyKey: 'idem-key-0001' })
    const r1Dup = await call('POST', '/api/ai/jobs', alice, { subject: '海边灯塔', idempotencyKey: 'idem-key-0001' })
    assert.equal(r1.status, 200)
    assert.equal(r1.body.quota.remaining, 1)
    assert.equal(r1Dup.status, 200)
    assert.equal(r1Dup.body.job.id, r1.body.job.id)
    assert.equal(upstreamCount, 1)
    const q1 = await call('GET', '/api/ai/quota', alice)
    assert.equal(q1.body.quota.used, 1)
    assert.equal(q1.body.quota.remaining, 1)

    // Network timeout records `unknown` and still counts toward quota (never auto-retries paid call).
    failMode = 'timeout'
    const r2 = await call('POST', '/api/ai/jobs', alice, { subject: '雨夜窗台', idempotencyKey: 'idem-key-0002' })
    assert.equal(r2.status, 502)
    assert.equal(r2.body.error, 'upstream-timeout')
    const unknownRow = await db.get<{ status: string }>('SELECT status FROM ai_image_jobs WHERE user_id = ? AND idempotency_key = ?', alice.id, 'idem-key-0002')
    assert.equal(unknownRow?.status, 'unknown')
    assert.equal(upstreamCount, 2)

    // Alice hit per-user daily limit (2).
    failMode = 'none'
    const r3 = await call('POST', '/api/ai/jobs', alice, { subject: '清晨山谷' })
    assert.equal(r3.status, 429)
    assert.equal(r3.body.error, 'ai-user-quota')
    assert.equal(upstreamCount, 2)

    // Bob uses the 3rd global slot, then hits global cap on 4th.
    const b1 = await call('POST', '/api/ai/jobs', bob, { subject: '银杏街道' })
    assert.equal(b1.status, 200)
    const b2 = await call('POST', '/api/ai/jobs', bob, { subject: '雪原' })
    assert.equal(b2.status, 429)
    assert.equal(b2.body.error, 'ai-global-quota')
    assert.equal(upstreamCount, 3)
  })

  it('blocks SSRF URLs, redirects, non-image payloads and cleans up private images on account deletion', async () => {
    const contacted: string[] = []
    let mode: 'ssrf' | 'redirect' | 'svg' | 'ok' = 'ssrf'
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input)
      contacted.push(url)
      if (url.endsWith('/images/generations')) {
        if (mode === 'ssrf') return new Response(JSON.stringify({ data: [{ url: 'http://169.254.169.254/latest/meta-data/' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
        if (mode === 'redirect') return new Response(JSON.stringify({ data: [{ url: 'https://relay.example.com/img/redir.webp' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
        if (mode === 'svg') return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64') }] }), { status: 200, headers: { 'content-type': 'application/json' } })
        return new Response(JSON.stringify({ data: [{ b64_json: SAMPLE_B64 }] }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url === 'https://relay.example.com/img/redir.webp') {
        return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret' } })
      }
      throw new Error('Should not have contacted: ' + url)
    }

    const { call, alice, files, db } = await setup(
      { provider: 'openai-compat', apiKey: 'sk-relay', baseUrl: 'https://relay.example.com/v1', adminOnly: false, dailyLimitPerUser: 10 },
      mockFetch,
    )

    mode = 'ssrf'
    assert.equal((await call('POST', '/api/ai/jobs', alice, { subject: '测试1' })).status, 502)
    assert.equal(contacted.some(u => u.includes('169.254.169.254')), false)

    mode = 'redirect'
    const redir = await call('POST', '/api/ai/jobs', alice, { subject: '测试2' })
    assert.equal(redir.status, 502)
    assert.equal(redir.body.error, 'provider-redirect-blocked')

    mode = 'svg'
    const svg = await call('POST', '/api/ai/jobs', alice, { subject: '测试3' })
    assert.equal(svg.status, 502)
    assert.equal(svg.body.error, 'provider-bad-image')

    // Valid image stored, then deleted when user deletes their account.
    mode = 'ok'
    const ok = await call('POST', '/api/ai/jobs', alice, { subject: '正常生成' })
    assert.equal(ok.status, 200)
    const key = `ai-jobs/${ok.body.job.id}.webp`
    assert.equal(files.has(key), true)

    const del = await call('DELETE', '/api/me', alice, { confirm: alice.login })
    assert.equal(del.status, 200)
    assert.equal(files.has(key), false)
    assert.equal((await db.all('SELECT id FROM ai_image_jobs WHERE user_id = ?', alice.id)).length, 0)
  })

  it('keeps quota charged when upstream succeeds but local parse or R2 write fails, and retries local delivery only when recoverable', async () => {
    let genCalls = 0
    let imgFetchCalls = 0
    let failMode: 'bad-image' | 'r2-transient' = 'bad-image'
    let failR2Put = false
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input)
      if (url === 'https://relay.example.com/v1/images/generations') {
        genCalls++
        if (failMode === 'bad-image') {
          return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('not-a-real-image').toString('base64') }] }), {
            status: 200, headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({ data: [{ url: 'https://relay.example.com/files/gen-retry.webp' }] }), {
          status: 200, headers: { 'content-type': 'application/json' },
        })
      }
      if (url === 'https://relay.example.com/files/gen-retry.webp') {
        imgFetchCalls++
        return new Response(SAMPLE_WEBP, { status: 200, headers: { 'content-type': 'image/webp' } })
      }
      throw new Error('Unexpected fetch: ' + url)
    }

    const sql = new DatabaseSync(':memory:')
    const db: Db = {
      get: async <T>(q: string, ...p: SqlValue[]) => (sql.prepare(q).get(...p) ?? null) as T | null,
      all: async <T>(q: string, ...p: SqlValue[]) => sql.prepare(q).all(...p) as T[],
      run: async (q, ...p) => ({ changes: Number(sql.prepare(q).run(...p).changes) }),
      batch: async statements => {
        sql.exec('BEGIN')
        try { for (const s of statements) sql.prepare(s.sql).run(...s.params); sql.exec('COMMIT') }
        catch (error) { sql.exec('ROLLBACK'); throw error }
      },
    }
    const files = new Map<string, { data: Uint8Array; contentType: string }>()
    const blobs: Blobs = {
      put: async (key, data, contentType) => {
        if (failR2Put) throw new Error('simulated R2 transient failure')
        files.set(key, { data: new Uint8Array(data), contentType })
      },
      get: async key => files.get(key) ?? null,
      delete: async key => { files.delete(key) },
    }
    const app = createApp({
      db,
      blobs,
      config: {
        adminLogins: ['admin-gh'],
        devLogin: false,
        secret: 'ai-delivery-secret',
        aiImage: { provider: 'openai-compat', apiKey: 'sk-x', baseUrl: 'https://relay.example.com/v1', adminOnly: false, dailyLimitPerUser: 2, dailyLimitGlobal: 10 },
      },
      fetch: mockFetch,
      now: () => new Date(AT),
    })
    await app.fetch(new Request(ORIGIN + '/api/health'))
    await db.run('INSERT INTO users(login,name,role,created_at) VALUES (?,?,?,?)', 'alice', 'alice', 'user', AT)
    const aliceId = (await db.get<{ id: number }>("SELECT id FROM users WHERE login='alice'"))!.id
    const token = randomToken()
    await db.run('INSERT INTO sessions VALUES (?,?,?,?)', await sha256Text(token), aliceId, AT, '2027-01-01T00:00:00.000Z')
    const call = async (method: string, path: string, body?: unknown) => {
      const headers: Record<string, string> = { cookie: 'hs_session=' + token }
      if (method !== 'GET') headers.origin = ORIGIN
      if (body !== undefined) headers['content-type'] = 'application/json'
      const res = await app.fetch(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { clientIp: '192.0.2.10' })
      const ct = res.headers.get('content-type') ?? ''
      return { status: res.status, body: ct.includes('application/json') ? await res.json() as any : new Uint8Array(await res.arrayBuffer()) }
    }

    // 1. Upstream succeeds (200), local image validation fails -> job failed, BUT quota stays charged (1/2)!
    failMode = 'bad-image'
    const badRes = await call('POST', '/api/ai/jobs', { subject: '星港夜景', idempotencyKey: 'idem-bad-img-1' })
    assert.equal(badRes.status, 502)
    assert.equal(genCalls, 1)
    const qAfterBad = await call('GET', '/api/ai/quota')
    assert.equal(qAfterBad.body.quota.used, 1, 'accepted upstream job must remain charged on local parse failure')
    assert.equal(qAfterBad.body.quota.remaining, 1)

    // 2. Upstream succeeds with URL, R2 put fails transiently -> returns 202 running (quota charged 2/2).
    failMode = 'r2-transient'
    failR2Put = true
    const r2Fail = await call('POST', '/api/ai/jobs', { subject: '晴空飞艇', idempotencyKey: 'idem-r2-retry-1' })
    assert.equal(r2Fail.status, 202)
    assert.equal(r2Fail.body.job.status, 'running')
    assert.equal(r2Fail.body.job.errorCode, 'delivery-storage-failed')
    assert.equal(genCalls, 2)
    assert.equal(imgFetchCalls, 1)
    const qAfterR2 = await call('GET', '/api/ai/quota')
    assert.equal(qAfterR2.body.quota.used, 2, 'recoverable R2 failure still occupies budget')
    assert.equal(qAfterR2.body.quota.remaining, 0)

    // Quota is full (2/2): a 3rd new generation is blocked with 429.
    const blocked = await call('POST', '/api/ai/jobs', { subject: '第三次生成' })
    assert.equal(blocked.status, 429)
    assert.equal(genCalls, 2)

    // 3. R2 recovers: polling GET /api/ai/jobs/:id retries ONLY local delivery without re-calling /images/generations!
    failR2Put = false
    const recovered = await call('GET', `/api/ai/jobs/${r2Fail.body.job.id}`)
    assert.equal(recovered.status, 200)
    assert.equal(recovered.body.job.status, 'succeeded')
    assert.equal(genCalls, 2, 'local delivery retry must NOT call upstream generation again')
    assert.equal(imgFetchCalls, 2, 'local delivery retry fetches only the saved delivery URL and writes R2')
    const img = await call('GET', `/api/ai/jobs/${r2Fail.body.job.id}/image`)
    assert.equal(img.status, 200)
    assert.deepEqual(img.body, SAMPLE_WEBP)
    const qFinal = await call('GET', '/api/ai/quota')
    assert.equal(qFinal.body.quota.used, 2)
  })

  it('supports frame, particle, sticker and pet asset types with 1:1 dimensions, strict validation and legacy DB migration', async () => {
    // 1. Validate server prompts across all 5 asset types x zh/en x styles.
    for (const assetType of PROMPT_ASSET_TYPES) {
      for (const lang of ['zh', 'en'] as const) {
        const p = buildServerPrompt({ assetType, lang, style: 'watercolor', mood: 'light', person: 'none', subject: '红枫与折鹤', hex: '#C85A46' })
        assert.ok(p.includes('#C85A46'), `${assetType}/${lang} includes accent hex`)
        if (assetType === 'background') assert.match(p, /16:10/)
        else assert.match(p, /1:1/)
        if (assetType === 'frame') assert.match(p, /70%/)
        if (assetType === 'particle' || assetType === 'sticker' || assetType === 'pet') assert.match(p, /#FFFFFF/)
      }
    }

    // 2. Legacy ai_image_jobs migration adds asset_type cleanly with 'background' default.
    const legacySql = new DatabaseSync(':memory:')
    legacySql.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, login TEXT UNIQUE NOT NULL, name TEXT, role TEXT NOT NULL DEFAULT 'user', created_at TEXT NOT NULL)`)
    legacySql.exec(`CREATE TABLE ai_image_jobs (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, idempotency_key TEXT, day TEXT NOT NULL,
      status TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, prompt_hash TEXT NOT NULL,
      provider_task_id TEXT, image_key TEXT, mime_type TEXT, width INTEGER, height INTEGER,
      error_code TEXT, error_message TEXT, quota_charged INTEGER NOT NULL DEFAULT 1, delivery_url TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    )`)
    const legacyDb: Db = {
      get: async <T>(q: string, ...p: SqlValue[]) => (legacySql.prepare(q).get(...p) ?? null) as T | null,
      all: async <T>(q: string, ...p: SqlValue[]) => legacySql.prepare(q).all(...p) as T[],
      run: async (q, ...p) => ({ changes: Number(legacySql.prepare(q).run(...p).changes) }),
      batch: async stmts => { legacySql.exec('BEGIN'); try { for (const s of stmts) legacySql.prepare(s.sql).run(...s.params); legacySql.exec('COMMIT') } catch (e) { legacySql.exec('ROLLBACK'); throw e } },
    }
    await migrateAiGenerate(legacyDb)
    const cols = await legacyDb.all<{ name: string }>('PRAGMA table_info(ai_image_jobs)')
    assert.ok(cols.some(c => c.name === 'asset_type'), 'migration adds asset_type column')

    // 3. OpenAI-compat sends 1024x1024 for frame/particle/sticker/pet and rejects invalid assetType with 400.
    const seenCompat: Array<{ size: string; prompt: string }> = []
    const compatFetch: typeof fetch = async (_input, init) => {
      const req = JSON.parse(String(init?.body))
      seenCompat.push({ size: req.size, prompt: req.prompt })
      return new Response(JSON.stringify({ data: [{ b64_json: SAMPLE_B64 }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const { call, admin } = await setup(
      { provider: 'openai-compat', apiKey: 'sk-test', baseUrl: 'https://relay.example.com/v1', adminOnly: true, dailyLimitPerUser: 10, dailyLimitGlobal: 20 },
      compatFetch,
    )
    const badType = await call('POST', '/api/ai/jobs', admin, { assetType: 'video', subject: 'test' })
    assert.equal(badType.status, 400)
    assert.equal(badType.body.error, 'bad-asset-type')
    assert.equal(seenCompat.length, 0)

    const nonBgTypes: PromptAssetType[] = ['frame', 'particle', 'sticker', 'pet']
    for (const assetType of nonBgTypes) {
      const res = await call('POST', '/api/ai/jobs', admin, { assetType, subject: '朱砂纸鹤', style: 'ink', hex: '#C85A46', lang: 'zh' })
      assert.equal(res.status, 200)
      assert.equal(res.body.job.assetType, assetType)
      assert.equal(res.body.job.status, 'succeeded')
      const polled = await call('GET', `/api/ai/jobs/${res.body.job.id}`, admin)
      assert.equal(polled.status, 200)
      assert.equal(polled.body.job.assetType, assetType)
    }
    assert.equal(seenCompat.length, 4)
    assert.ok(seenCompat.every(r => r.size === '1024x1024'), 'all 4 decor asset types request 1024x1024 square size')
    assert.match(seenCompat[0].prompt, /九宫格 UI 装饰边框/)
    assert.match(seenCompat[1].prompt, /悬浮动态粒子精灵/)
    assert.match(seenCompat[2].prompt, /界面挂件贴纸/)
    assert.match(seenCompat[3].prompt, /桌面宠物立绘/)

    // 4. Bailian async sends 1024*1024 for particle sprites and 1664*1040 for backgrounds.
    const bailianSizes: string[] = []
    const bailianFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      if (url.includes('image-synthesis')) {
        const req = JSON.parse(String(init?.body))
        bailianSizes.push(req.parameters.size)
        return new Response(JSON.stringify({ output: { task_id: `ds_sq_${bailianSizes.length}`, task_status: 'PENDING' } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      throw new Error('Unexpected URL: ' + url)
    }
    const b = await setup({ provider: 'bailian', apiKey: 'bk', model: 'qwen-image-3.0', adminOnly: true, dailyLimitPerUser: 10 }, bailianFetch)
    const bBg = await b.call('POST', '/api/ai/jobs', b.admin, { assetType: 'background', subject: '暖昼工坊' })
    const bPt = await b.call('POST', '/api/ai/jobs', b.admin, { assetType: 'particle', subject: '红枫叶' })
    assert.equal(bBg.status, 202)
    assert.equal(bBg.body.job.assetType, 'background')
    assert.equal(bPt.status, 202)
    assert.equal(bPt.body.job.assetType, 'particle')
    assert.deepEqual(bailianSizes, ['1664*1040', '1024*1024'])
  })
})
