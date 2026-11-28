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

export type AiImageProvider = 'bailian' | 'ark' | 'openai' | 'openai-compat'

export type AiImageConfig = {
  /** Provider family; omitting disables in-site AI image generation completely. */
  provider: AiImageProvider
  /** Server-side secret API key. Never logged or exposed to clients. */
  apiKey: string
  /** Optional model override; defaults per provider. */
  model?: string
  /** OpenAI-compatible base URL (only used for provider: 'openai-compat', e.g. shared BlockForge Studio relay). */
  baseUrl?: string
  /** Daily job cap per authenticated user (default 5). */
  dailyLimitPerUser?: number
  /** Global daily job cap across all users (default 50). */
  dailyLimitGlobal?: number
  /** Restrict generation to site admins during staged rollout (default true). */
  adminOnly?: boolean
  /** Extra HTTPS hostnames allowed when downloading upstream temporary image URLs. */
  imageHostAllowlist?: string[]
}

export type Config = {
  /** GitHub OAuth app. Without both, GitHub login is simply not offered. */
  githubClientId?: string
  githubClientSecret?: string
  googleClientId?: string
  googleClientSecret?: string
  xClientId?: string
  xClientSecret?: string
  /** Firebase Web API key + project ID; both are required to offer email/password. */
  firebaseApiKey?: string
  firebaseProjectId?: string
  /** Trusted GitHub identity logins (or explicitly enabled local dev-… logins) that may review. */
  adminLogins: string[]
  /** Offer the development login. It still only works for requests to localhost. */
  devLogin: boolean
  /** Random secret; salts the daily download de-duplication hashes. */
  secret: string
  /** The site's public origin. OAuth requires an HTTPS origin outside localhost. */
  publicOrigin?: string
  /** Optional explicit legacy origins allowed for same-origin requests on their own host. */
  legacyOrigins?: string[]
  /** Optional server-side AI background generation config. Absent = disabled (default OFF). */
  aiImage?: AiImageConfig
  /** Allow loopback HTTP for openai-compat gateways in local Node dev/test only (always false on Workers). */
  allowLocalAiHttp?: boolean
}

export type Env = {
  db: Db
  blobs: Blobs
  config: Config
  /** For OAuth provider requests; tests hand in a stand-in. */
  fetch?: typeof fetch
  now?: () => Date
}

export type RequestInfo = {
  /** The client address as the host saw it; only ever stored hashed, salted per day. */
  clientIp?: string
  /** True only when the host confirmed the peer connection is loopback (prevents Host-header spoofing for devLogin). */
  localPeer?: boolean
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
  /** Server-derived identity metadata; never accepted from profile updates. */
  auth_github_login?: string | null
  auth_providers?: string | null
  /** Request-only state from a verified Firebase ID token and live lookup; never persisted on users. */
  auth_email_uid?: string
  auth_email?: string
  auth_email_verified?: boolean
}
