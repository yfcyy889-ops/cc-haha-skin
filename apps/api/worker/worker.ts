/**
 * The site and the API on Cloudflare Workers: static files from dist/site
 * (Workers static assets), /api/* from the same code that runs on Node, with
 * D1 as the database and R2 for theme packs and pictures.
 *
 * Not yet deployed or tested on Cloudflare itself; the adapters below are
 * exercised in apps/api/test against an emulation of the D1 and R2 APIs.
 * Setup: apps/api/README.md and wrangler.example.toml.
 */
import { createApp } from '../src/app.ts'
import type { Blobs, Db, SqlValue, Statement } from '../src/types.ts'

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
export interface R2ObjectBody { arrayBuffer(): Promise<ArrayBuffer>; httpMetadata?: { contentType?: string } }
export interface R2Bucket {
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>
  get(key: string): Promise<R2ObjectBody | null>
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
  ADMIN_LOGINS?: string
  PUBLIC_ORIGIN?: string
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

export function r2(bucket: R2Bucket): Blobs {
  return {
    async put(key, data, contentType) { await bucket.put(key, data, { httpMetadata: { contentType } }) },
    async get(key) {
      const obj = await bucket.get(key)
      return obj ? { data: new Uint8Array(await obj.arrayBuffer()), contentType: obj.httpMetadata?.contentType ?? 'application/octet-stream' } : null
    },
    async delete(key) { await bucket.delete(key) },
  }
}

let cached: { env: WorkerEnv; app: ReturnType<typeof createApp> } | null = null

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (!cached || cached.env !== env) {
      if (!env.SECRET) return new Response('SECRET is not set. Run: npx wrangler secret put SECRET', { status: 500 })
      cached = {
        env,
        app: createApp({
          db: d1(env.DB),
          blobs: r2(env.PACKS),
          config: {
            githubClientId: env.GITHUB_CLIENT_ID,
            githubClientSecret: env.GITHUB_CLIENT_SECRET,
            adminLogins: (env.ADMIN_LOGINS ?? '').split(/[,\s]+/).filter(Boolean),
            devLogin: false,
            secret: env.SECRET,
            publicOrigin: env.PUBLIC_ORIGIN,
          },
        }),
      }
    }
    return cached.app.fetch(request, { clientIp: request.headers.get('cf-connecting-ip') ?? undefined })
  },
}
