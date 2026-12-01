/**
 * The site and the API on Cloudflare Workers: static files from dist/site
 * (Workers static assets), /api/* from the same code that runs on Node, with
 * D1 as the database and R2 for theme packs and pictures.
 *
 * Deployed on Cloudflare Workers (cc-haha-skin.com); adapters are also exercised
 * in apps/api/test against an emulation of the D1 and R2 APIs.
 * Setup: apps/api/README.md and wrangler.example.toml.
 */
import { createApp, sanitizeErrorForLog } from '../src/app.ts'
import { runScheduledMaintenance } from '../src/account-deletion.ts'
import { parseAiImageConfig } from '../src/ai-generate.ts'
import { HttpError, errorResponse, withHsts } from '../src/http.ts'
import { migrate } from '../src/schema.ts'
import type { Blobs, Config, Db, SqlValue, Statement } from '../src/types.ts'

/* The parts of the Workers runtime this file uses (declared here so no type package is needed). */
export interface D1PreparedStatement {
  bind(...values: SqlValue[]): D1PreparedStatement
  first<T = Record<string, SqlValue>>(): Promise<T | null>
  all<T = Record<string, SqlValue>>(): Promise<{ results: T[] }>
  run(): Promise<{ meta?: { changes?: number } }>
}
export interface D1Database {
  prepare(sql: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>
}
export interface R2ObjectHead { size?: number; httpMetadata?: { contentType?: string } }
export interface R2ObjectBody extends R2ObjectHead { arrayBuffer(): Promise<ArrayBuffer> }
export interface R2Bucket {
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>
  get(key: string): Promise<R2ObjectBody | null>
  head?(key: string): Promise<R2ObjectHead | null>
  delete(key: string): Promise<void>
}
export interface Fetcher { fetch(request: Request): Promise<Response> }

export type WorkerEnv = {
  DB: D1Database
  PACKS: R2Bucket
  ASSETS: Fetcher
  SECRET: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  X_CLIENT_ID?: string
  X_CLIENT_SECRET?: string
  FIREBASE_API_KEY?: string
  FIREBASE_PROJECT_ID?: string
  ADMIN_LOGINS?: string
  PUBLIC_ORIGIN?: string
  /** Optional server-side AI background generation (default OFF when omitted). */
  AI_IMAGE_PROVIDER?: string
  AI_IMAGE_API_KEY?: string
  AI_IMAGE_BASE_URL?: string
  AI_IMAGE_MODEL?: string
  AI_IMAGE_DAILY_USER_LIMIT?: string
  AI_IMAGE_DAILY_GLOBAL_LIMIT?: string
  AI_IMAGE_ADMIN_ONLY?: string
  AI_IMAGE_ALLOWED_HOSTS?: string
}

/** Workers are public hosts: reject half-configured OAuth and unsafe callback origins. */
export function workerConfig(env: WorkerEnv): Config {
  if (typeof env.SECRET !== 'string' || env.SECRET.trim().length < 32) {
    throw new Error('SECRET configuration must be at least 32 characters.')
  }
  const values = [env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.X_CLIENT_ID, env.X_CLIENT_SECRET]
  if (values.some(value => value !== undefined && typeof value !== 'string')) throw new Error('OAuth configuration must use strings.')
  let configured = false
  for (let i = 0; i < values.length; i += 2) {
    const id = !!values[i]?.trim(), secret = !!values[i + 1]?.trim()
    if (id !== secret) throw new Error('OAuth client ID and secret must be configured together.')
    configured ||= id
  }
  let origin: URL | undefined
  if (env.PUBLIC_ORIGIN !== undefined) {
    try { origin = new URL(env.PUBLIC_ORIGIN) } catch { throw new Error('PUBLIC_ORIGIN configuration is invalid.') }
    if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('PUBLIC_ORIGIN must be an HTTPS origin.')
  }
  if (configured && !origin) throw new Error('PUBLIC_ORIGIN is required when OAuth is configured.')
  const emailKey = !!env.FIREBASE_API_KEY?.trim(), emailProject = !!env.FIREBASE_PROJECT_ID?.trim()
  if (emailKey !== emailProject) throw new Error('Firebase API key and project ID must be configured together.')
  if (emailProject && !/^[a-z][a-z0-9-]{4,62}$/.test(env.FIREBASE_PROJECT_ID!)) throw new Error('Firebase project ID configuration is invalid.')
  if (emailKey && !origin) throw new Error('PUBLIC_ORIGIN is required when email authentication is configured.')
  const aiImage = parseAiImageConfig({
    provider: env.AI_IMAGE_PROVIDER,
    apiKey: env.AI_IMAGE_API_KEY,
    baseUrl: env.AI_IMAGE_BASE_URL,
    model: env.AI_IMAGE_MODEL,
    dailyLimitPerUser: env.AI_IMAGE_DAILY_USER_LIMIT,
    dailyLimitGlobal: env.AI_IMAGE_DAILY_GLOBAL_LIMIT,
    adminOnly: env.AI_IMAGE_ADMIN_ONLY,
    imageHostAllowlist: env.AI_IMAGE_ALLOWED_HOSTS,
  }, { allowLocalHttp: false })
  return {
    githubClientId: env.GITHUB_CLIENT_ID, githubClientSecret: env.GITHUB_CLIENT_SECRET,
    googleClientId: env.GOOGLE_CLIENT_ID, googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    xClientId: env.X_CLIENT_ID, xClientSecret: env.X_CLIENT_SECRET,
    firebaseApiKey: env.FIREBASE_API_KEY, firebaseProjectId: env.FIREBASE_PROJECT_ID,
    adminLogins: (env.ADMIN_LOGINS ?? '').split(/[,\s]+/).filter(Boolean),
    devLogin: false, secret: env.SECRET, publicOrigin: origin?.origin,
    aiImage, allowLocalAiHttp: false,
  }
}

export function d1(db: D1Database): Db {
  const prep = (sql: string, params: SqlValue[]) => db.prepare(sql).bind(...params.map(p => (p === undefined ? null : p)))
  return {
    get: (sql, ...params) => prep(sql, params).first(),
    all: async (sql, ...params) => (await prep(sql, params).all()).results as never,
    run: async (sql, ...params) => ({ changes: Number((await prep(sql, params).run()).meta?.changes ?? 0) }),
    // D1 runs a batch as one transaction.
    batch: async (statements: Statement[]) => { if (statements.length) await db.batch(statements.map(s => prep(s.sql, s.params))) },
  }
}

export function r2(bucket: R2Bucket): Blobs & { head?: (key: string) => Promise<{ contentType: string; size?: number } | null> } {
  return {
    async put(key, data, contentType) { await bucket.put(key, data, { httpMetadata: { contentType } }) },
    async get(key) {
      const obj = await bucket.get(key)
      return obj ? { data: new Uint8Array(await obj.arrayBuffer()), contentType: obj.httpMetadata?.contentType ?? 'application/octet-stream' } : null
    },
    ...(typeof bucket.head === 'function' ? {
      async head(key: string) {
        const obj = await bucket.head!(key)
        return obj ? { contentType: obj.httpMetadata?.contentType ?? 'application/octet-stream', ...(typeof obj.size === 'number' ? { size: obj.size } : {}) } : null
      },
    } : {}),
    async delete(key) { await bucket.delete(key) },
  }
}

let cached: { env: WorkerEnv; app: ReturnType<typeof createApp> } | null = null

function canonicalPageRedirect(request: Request, url: URL, publicOrigin?: string): Response | null {
  if (!publicOrigin || url.pathname.startsWith('/api/')) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  let canonical: URL
  try { canonical = new URL(publicOrigin) } catch { return null }
  if (canonical.protocol !== 'https:' || url.origin === canonical.origin) return null
  const host = url.hostname.toLowerCase()
  const canonicalHost = canonical.hostname.toLowerCase()
  if (host === `www.${canonicalHost}` || host.endsWith('.workers.dev')) {
    const safePath = url.pathname.replace(/^\/+/, '/')
    return withHsts(new Response(null, {
      status: 301,
      headers: {
        location: `${canonical.origin}${safePath}${url.search}`,
        'cache-control': 'public, max-age=3600',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'same-origin',
      },
    }), true)
  }
  return null
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)
    const canonicalRedirect = canonicalPageRedirect(request, url, env.PUBLIC_ORIGIN)
    if (canonicalRedirect) return canonicalRedirect
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (!cached || cached.env !== env) {
      let config: Config
      try { config = workerConfig(env) } catch (error) {
        console.error('worker config error', sanitizeErrorForLog(error))
        return withHsts(
          errorResponse(new HttpError(500, 'server-config', '服务器配置异常，请联系管理员。')),
          url.protocol === 'https:',
        )
      }
      cached = {
        env,
        app: createApp({
          db: d1(env.DB),
          blobs: r2(env.PACKS),
          config,
        }),
      }
    }
    return cached.app.fetch(request, { clientIp: request.headers.get('cf-connecting-ip') ?? undefined, localPeer: false })
  },
  async scheduled(
    controller: { scheduledTime?: number; cron?: string } | undefined,
    env: WorkerEnv,
    ctx?: { waitUntil?(promise: Promise<unknown>): void },
  ): Promise<{
    drainedDeletions: { processed: number; deletedThemes: number }
    sweptBlobs: { checked: number; deleted: number; retained: number }
    prunedLeases: number
  }> {
    const config = workerConfig(env)
    const db = d1(env.DB)
    const blobs = r2(env.PACKS)
    const at = new Date(controller?.scheduledTime ?? Date.now()).toISOString()
    const job = (async () => {
      await migrate(db)
      return runScheduledMaintenance({ db, blobs, config }, at, { deletionLimit: 2, blobLimit: 8 })
    })()
    ctx?.waitUntil?.(job)
    return job
  },
}
