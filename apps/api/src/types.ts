/**
 * What the API needs from wherever it runs. The same code runs on Node (SQLite
 * file + a folder of files) and on Cloudflare Workers (D1 + R2); each host
 * supplies these two small interfaces and nothing else.
 */

export type SqlValue = string | number | null

export type Statement = { sql: string; params: SqlValue[] }

export interface Db {
  get<T = Record<string, SqlValue>>(sql: string, ...params: SqlValue[]): Promise<T | null>
  all<T = Record<string, SqlValue>>(sql: string, ...params: SqlValue[]): Promise<T[]>
  run(sql: string, ...params: SqlValue[]): Promise<{ changes: number }>
  /** Run every statement, or none of them. */
  batch(statements: Statement[]): Promise<void>
}

export interface Blobs {
  put(key: string, data: Uint8Array, contentType: string): Promise<void>
  get(key: string): Promise<{ data: Uint8Array; contentType: string } | null>
  delete(key: string): Promise<void>
}

export type Config = {
  /** GitHub OAuth app. Without both, GitHub login is simply not offered. */
  githubClientId?: string
  githubClientSecret?: string
  /** GitHub logins (or dev-… logins) that may review. */
  adminLogins: string[]
  /** Offer the development login. It still only works for requests to localhost. */
  devLogin: boolean
  /** Random secret; salts the daily download de-duplication hashes. */
  secret: string
  /** The site's public origin, e.g. https://skins.example.com. Defaults to the request's own origin. */
  publicOrigin?: string
}

export type Env = {
  db: Db
  blobs: Blobs
  config: Config
  /** For calls to GitHub; tests hand in a stand-in. */
  fetch?: typeof fetch
  now?: () => Date
}

export type RequestInfo = {
  /** The client address as the host saw it; only ever stored hashed, salted per day. */
  clientIp?: string
}

export type User = {
  id: number
  login: string
  name: string | null
  avatar_url: string | null
  github_id: number | null
  dev: number
  role: string
  created_at: string
}
