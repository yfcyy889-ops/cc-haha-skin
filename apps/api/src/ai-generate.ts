import { IMAGE_MIME, scanPicture } from '../../../packages/engine/src/index.ts'
import { buildAiAssetPrompt, PROMPT_ASSET_TYPES, PROMPT_STYLES, type PromptAssetType, type PromptLang, type PromptMood, type PromptPerson, type PromptStyle } from '../../../packages/engine/src/prompt.ts'
import { HttpError, randomToken, sha256Text } from './http.ts'
import type { AiImageConfig, AiImageProvider, Blobs, Db, SqlValue, User } from './types.ts'

/**
 * In-site AI background image generation (default OFF).
 *
 * Security & billing boundaries (see docs/research/2026-10-31-ai-theme-apis.md):
 * - Server holds all provider keys; clients never supply endpoints, keys or arbitrary URLs.
 * - Supports Alibaba Bailian DashScope (async), Volcano Ark, OpenAI, and OpenAI-compatible
 *   gateways (so cc-haha-skin can share one relay/gateway with BlockForge Studio).
 * - Atomic per-user and global daily quotas + idempotency key deduplication before upstream calls.
 * - Timeout/network ambiguity marks the job `unknown` instead of blindly retrying a paid call.
 * - Generated images are verified with `scanPicture`, stored privately in Blobs, and served only
 *   to the owning authenticated user on the same origin.
 */

export const AI_IMAGE_PROVIDERS: readonly AiImageProvider[] = ['bailian', 'ark', 'openai', 'openai-compat']
export const MAX_AI_IMAGE_BYTES = 16 * 1024 * 1024
const MIN_DIM = 64
const MAX_DIM = 8192
const REQUEST_TIMEOUT_MS = 45_000

export const AI_GENERATE_SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS ai_image_jobs (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    idempotency_key TEXT,
    day TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed','unknown')),
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_hash TEXT NOT NULL,
    provider_task_id TEXT,
    image_key TEXT,
    mime_type TEXT,
    width INTEGER,
    height INTEGER,
    error_code TEXT,
    error_message TEXT,
    quota_charged INTEGER NOT NULL DEFAULT 1,
    delivery_url TEXT,
    asset_type TEXT NOT NULL DEFAULT 'background',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, idempotency_key)
  )`,
  `CREATE INDEX IF NOT EXISTS ai_image_jobs_user_day ON ai_image_jobs(user_id, day)`,
  `CREATE INDEX IF NOT EXISTS ai_image_jobs_day ON ai_image_jobs(day)`,
  `CREATE TRIGGER IF NOT EXISTS ai_image_jobs_user_deleted AFTER DELETE ON users BEGIN
    DELETE FROM ai_image_jobs WHERE user_id = OLD.id;
  END`,
]

export async function migrateAiGenerate(db: Db): Promise<void> {
  await db.batch(AI_GENERATE_SCHEMA.map(sql => ({ sql, params: [] })))
  const cols = await db.all<{ name: string }>('PRAGMA table_info(ai_image_jobs)')
  const names = new Set(cols.map(c => c.name))
  const alters: Array<{ sql: string; params: SqlValue[] }> = []
  if (!names.has('quota_charged')) {
    alters.push({ sql: 'ALTER TABLE ai_image_jobs ADD COLUMN quota_charged INTEGER NOT NULL DEFAULT 1', params: [] })
    alters.push({ sql: "UPDATE ai_image_jobs SET quota_charged = CASE WHEN status = 'failed' THEN 0 ELSE 1 END", params: [] })
  }
  if (!names.has('delivery_url')) {
    alters.push({ sql: 'ALTER TABLE ai_image_jobs ADD COLUMN delivery_url TEXT', params: [] })
  }
  if (!names.has('asset_type')) {
    alters.push({ sql: "ALTER TABLE ai_image_jobs ADD COLUMN asset_type TEXT NOT NULL DEFAULT 'background'", params: [] })
  }
  if (alters.length) await db.batch(alters)
}

export type AiJobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'unknown'

export type AiJobView = {
  id: string
  assetType: PromptAssetType
  status: AiJobStatus
  provider: AiImageProvider
  model: string
  imageUrl: string | null
  mimeType: string | null
  width: number | null
  height: number | null
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
  updatedAt: string
}

type AiJobRow = {
  id: string
  user_id: number
  idempotency_key: string | null
  day: string
  status: AiJobStatus
  provider: AiImageProvider
  model: string
  prompt_hash: string
  provider_task_id: string | null
  image_key: string | null
  mime_type: string | null
  width: number | null
  height: number | null
  error_code: string | null
  error_message: string | null
  quota_charged?: number
  delivery_url?: string | null
  asset_type?: string | null
  created_at: string
  updated_at: string
}

type RawAiConfig = {
  provider?: unknown
  apiKey?: unknown
  baseUrl?: unknown
  model?: unknown
  dailyLimitPerUser?: unknown
  dailyLimitGlobal?: unknown
  adminOnly?: unknown
  imageHostAllowlist?: unknown
}

const DEFAULT_MODELS: Record<AiImageProvider, string> = {
  bailian: 'qwen-image-3.0',
  ark: 'doubao-seedream-3-0-t2i-250415',
  openai: 'gpt-image-1',
  'openai-compat': 'gpt-image-1',
}

const DEFAULT_IMAGE_HOSTS: Record<AiImageProvider, readonly string[]> = {
  bailian: ['.aliyuncs.com'],
  ark: ['.volces.com', '.byteimg.com'],
  openai: ['.oaidalleapiprodscus.blob.core.windows.net', '.openai.com'],
  'openai-compat': [],
}

const BAILIAN_SUBMIT_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis'
const BAILIAN_TASK_PREFIX = 'https://dashscope.aliyuncs.com/api/v1/tasks/'
const ARK_GENERATE_URL = 'https://ark.cn-beijing.volces.com/api/v3/images/generations'
const OPENAI_GENERATE_URL = 'https://api.openai.com/v1/images/generations'

const isLoopbackHost = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
const isIpLiteral = (host: string) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':')

function cleanUrl(raw: string, allowLocalHttp: boolean): URL {
  let u: URL
  try { u = new URL(raw) } catch { throw new Error('AI_IMAGE_BASE_URL configuration is invalid.') }
  if (u.username || u.password || u.search || u.hash) throw new Error('AI_IMAGE_BASE_URL must not contain credentials, query or hash.')
  const local = isLoopbackHost(u.hostname)
  if (u.protocol === 'https:') {
    if (isIpLiteral(u.hostname) && !(allowLocalHttp && local)) throw new Error('AI_IMAGE_BASE_URL must use a hostname, not an IP literal.')
    return u
  }
  if (u.protocol === 'http:' && allowLocalHttp && local) return u
  throw new Error('AI_IMAGE_BASE_URL must use HTTPS.')
}

function parseLimit(raw: unknown, fallback: number, min: number, max: number, label: string): number {
  if (raw === undefined || raw === null || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`${label} must be an integer between ${min} and ${max}.`)
  return n
}

function parseBool(raw: unknown, fallback: boolean): boolean {
  if (raw === undefined || raw === null || raw === '') return fallback
  if (typeof raw === 'boolean') return raw
  const s = String(raw).trim().toLowerCase()
  if (s === 'true' || s === '1' || s === 'yes') return true
  if (s === 'false' || s === '0' || s === 'no') return false
  return fallback
}

function parseHostList(raw: unknown): string[] {
  if (raw === undefined || raw === null || raw === '') return []
  const parts = Array.isArray(raw) ? raw.map(String) : String(raw).split(/[,\s]+/)
  const out: string[] = []
  for (const item of parts) {
    const h = item.trim().toLowerCase()
    if (!h) continue
    if (!/^\.?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(h)) {
      throw new Error(`AI_IMAGE_ALLOWED_HOSTS contains an invalid hostname: ${h}`)
    }
    out.push(h)
  }
  return out
}

/**
 * Parse and validate server-side AI image generation settings.
 * Returns `undefined` when unconfigured (feature stays OFF).
 * Throws on half-configured or unsafe values so public hosts fail closed.
 */
export function parseAiImageConfig(raw: RawAiConfig, { allowLocalHttp = false } = {}): AiImageConfig | undefined {
  const provider = typeof raw.provider === 'string' ? raw.provider.trim().toLowerCase() : ''
  const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : ''
  const baseUrlRaw = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : ''
  const model = typeof raw.model === 'string' ? raw.model.trim() : ''

  if (!provider && !apiKey && !baseUrlRaw) return undefined
  if (!provider || !apiKey) throw new Error('AI_IMAGE_PROVIDER and AI_IMAGE_API_KEY must be configured together.')
  if (!AI_IMAGE_PROVIDERS.includes(provider as AiImageProvider)) {
    throw new Error(`AI_IMAGE_PROVIDER must be one of: ${AI_IMAGE_PROVIDERS.join(', ')}.`)
  }
  const kind = provider as AiImageProvider
  let baseUrl: string | undefined
  if (kind === 'openai-compat') {
    if (!baseUrlRaw) throw new Error('AI_IMAGE_BASE_URL is required when AI_IMAGE_PROVIDER is openai-compat.')
    baseUrl = cleanUrl(baseUrlRaw, allowLocalHttp).href.replace(/\/+$/, '')
  } else if (baseUrlRaw) {
    throw new Error(`AI_IMAGE_BASE_URL is only allowed when AI_IMAGE_PROVIDER is openai-compat.`)
  }
  if (model && !/^[A-Za-z0-9._:/-]{1,100}$/.test(model)) throw new Error('AI_IMAGE_MODEL contains invalid characters.')
  return {
    provider: kind,
    apiKey,
    model: model || DEFAULT_MODELS[kind],
    baseUrl,
    dailyLimitPerUser: parseLimit(raw.dailyLimitPerUser, 5, 1, 100, 'AI_IMAGE_DAILY_USER_LIMIT'),
    dailyLimitGlobal: parseLimit(raw.dailyLimitGlobal, 50, 1, 10000, 'AI_IMAGE_DAILY_GLOBAL_LIMIT'),
    adminOnly: parseBool(raw.adminOnly, true),
    imageHostAllowlist: parseHostList(raw.imageHostAllowlist),
  }
}

/* ── server-owned composition prompt (packages/engine/src/prompt.ts) ── */

const VALID_STYLES = new Set<string>(PROMPT_STYLES)
const VALID_ASSET_TYPES = new Set<string>(PROMPT_ASSET_TYPES)

export type GenerateInput = {
  assetType: PromptAssetType
  subject: string
  style: PromptStyle
  mood: PromptMood
  person: PromptPerson
  hex: string
  lang: PromptLang
  idempotencyKey: string | null
}

function parseGenerateInput(raw: Record<string, unknown>): GenerateInput {
  const allowedKeys = new Set(['assetType', 'subject', 'style', 'mood', 'person', 'hex', 'lang', 'idempotencyKey'])
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) throw new HttpError(400, 'bad-ai-input', '生图请求包含不支持的字段。')
  }
  let assetType: PromptAssetType = 'background'
  if (raw.assetType !== undefined && raw.assetType !== null && raw.assetType !== '') {
    if (typeof raw.assetType !== 'string' || !VALID_ASSET_TYPES.has(raw.assetType)) {
      throw new HttpError(400, 'bad-asset-type', '不支持的生图素材类型。')
    }
    assetType = raw.assetType as PromptAssetType
  }
  const subjectRaw = typeof raw.subject === 'string' ? raw.subject.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim() : ''
  if (subjectRaw.length > 80) throw new HttpError(400, 'bad-subject', '画面主题不能超过 80 个字。')
  const style = typeof raw.style === 'string' && VALID_STYLES.has(raw.style) ? (raw.style as PromptStyle) : 'anime'
  const mood: PromptMood = raw.mood === 'dark' ? 'dark' : 'light'
  const person: PromptPerson = raw.person === 'right' ? 'right' : 'none'
  const lang: PromptLang = raw.lang === 'en' ? 'en' : 'zh'
  const hexRaw = typeof raw.hex === 'string' ? raw.hex.trim().toUpperCase() : ''
  const hex = /^#[0-9A-F]{6}$/.test(hexRaw) ? hexRaw : '#6F8695'
  let idempotencyKey: string | null = null
  if (raw.idempotencyKey !== undefined && raw.idempotencyKey !== null && raw.idempotencyKey !== '') {
    if (typeof raw.idempotencyKey !== 'string' || !/^[A-Za-z0-9._-]{8,80}$/.test(raw.idempotencyKey)) {
      throw new HttpError(400, 'bad-idempotency-key', '幂等键格式无效。')
    }
    idempotencyKey = raw.idempotencyKey
  }
  return { assetType, subject: subjectRaw, style, mood, person, hex, lang, idempotencyKey }
}

export function buildServerPrompt(input: Omit<GenerateInput, 'idempotencyKey' | 'assetType'> & { assetType?: PromptAssetType }): string {
  return buildAiAssetPrompt({ ...input, assetType: input.assetType ?? 'background' })
}

function providerSizeFor(provider: AiImageProvider, assetType: PromptAssetType): string {
  const square = assetType !== 'background'
  if (provider === 'bailian') return square ? '1024*1024' : '1664*1040'
  if (provider === 'ark') return square ? '1024x1024' : '1664x1040'
  return square ? '1024x1024' : '1536x1024'
}

/* ── image decoding & safe upstream download ───────────────────────── */

function decodeBase64(b64: string): Uint8Array {
  const clean = b64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '')
  if (!clean) throw new HttpError(502, 'provider-bad-image', '生图服务返回的图片数据为空。')
  // Approximate byte size guard before decoding to protect Worker memory.
  if (Math.floor((clean.length * 3) / 4) > MAX_AI_IMAGE_BYTES + 1024) {
    throw new HttpError(502, 'provider-image-too-large', '生图服务返回的图片超过 16 MB 上限。')
  }
  let bin: string
  try { bin = atob(clean) } catch { throw new HttpError(502, 'provider-bad-image', '生图服务返回的图片编码无效。') }
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function hostAllowed(hostname: string, allowlist: readonly string[]): boolean {
  const h = hostname.toLowerCase()
  for (const rule of allowlist) {
    const r = rule.toLowerCase()
    if (r.startsWith('.')) {
      if (h.endsWith(r) && h.length > r.length) return true
    } else if (h === r) return true
  }
  return false
}

function allowedDownloadHosts(config: AiImageConfig): string[] {
  const hosts = [...DEFAULT_IMAGE_HOSTS[config.provider], ...(config.imageHostAllowlist ?? [])]
  if (config.provider === 'openai-compat' && config.baseUrl) {
    try { hosts.push(new URL(config.baseUrl).hostname.toLowerCase()) } catch { /* validated earlier */ }
  }
  return hosts
}

const MAX_SYNC_JSON_BYTES = 28 * 1024 * 1024
const MAX_CONTROL_JSON_BYTES = 256 * 1024

async function readBoundedBytes(
  response: Response,
  maxBytes: number,
  code = 'provider-image-too-large',
  message = '生图服务返回的图片超过 16 MB 上限。',
): Promise<Uint8Array> {
  const lenHeader = response.headers.get('content-length')
  if (lenHeader !== null) {
    const declared = Number(lenHeader)
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(502, code, message)
    }
  }
  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer())
    if (buf.byteLength > maxBytes) {
      throw new HttpError(502, code, message)
    }
    return buf
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new HttpError(502, code, message)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength }
  return out
}

async function fetchSafeUpstreamImage(
  imageUrl: string,
  config: AiImageConfig,
  fetchImpl: typeof fetch,
  allowLocalHttp: boolean,
): Promise<Uint8Array> {
  let parsed: URL
  try { parsed = new URL(imageUrl) } catch { throw new HttpError(502, 'provider-bad-url', '生图服务返回的图片地址无效。') }
  if (parsed.username || parsed.password) throw new HttpError(502, 'provider-bad-url', '生图服务返回的图片地址包含非法凭据。')
  const local = isLoopbackHost(parsed.hostname)
  const gatewayUrl = config.baseUrl ? new URL(config.baseUrl) : null
  const isAllowedLocal = allowLocalHttp && local && gatewayUrl !== null && parsed.origin === gatewayUrl.origin
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isAllowedLocal)) {
    throw new HttpError(502, 'provider-unsafe-url', '生图服务返回的图片地址不是受信任的 HTTPS 链接。')
  }
  if (isIpLiteral(parsed.hostname) && !isAllowedLocal) {
    throw new HttpError(502, 'provider-unsafe-url', '生图服务返回的图片地址不允许使用直接 IP。')
  }
  if (!hostAllowed(parsed.hostname, allowedDownloadHosts(config))) {
    throw new HttpError(502, 'provider-untrusted-host', '生图服务返回的图片域名不在白名单内，已拒绝拉取。')
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await fetchImpl(parsed.href, { method: 'GET', redirect: 'manual', signal: controller.signal })
    if (res.status >= 300 && res.status < 400) {
      throw new HttpError(502, 'provider-redirect-blocked', '生图图片下载不允许跨站重定向。')
    }
    if (!res.ok) throw new HttpError(502, 'provider-download-failed', '暂时拉取不到生成的图片，请稍后重试。')
    const ct = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (ct && !['image/png', 'image/webp', 'image/jpeg', 'application/octet-stream'].includes(ct)) {
      throw new HttpError(502, 'provider-bad-mime', '生图服务返回了不支持的文件类型。')
    }
    return await readBoundedBytes(res, MAX_AI_IMAGE_BYTES)
  } catch (e) {
    if (e instanceof HttpError) throw e
    throw new HttpError(502, 'provider-download-failed', '拉取生成图片时网络中断，请稍后再查看任务状态。')
  } finally {
    clearTimeout(timer)
  }
}

function validateGeneratedImage(data: Uint8Array): { ext: 'png' | 'webp' | 'jpg'; mimeType: string; width: number; height: number } {
  if (data.byteLength === 0 || data.byteLength > MAX_AI_IMAGE_BYTES) {
    throw new HttpError(502, 'provider-image-too-large', '生成图片大小超出限制。')
  }
  const scan = scanPicture(data)
  if (!scan.kind) throw new HttpError(502, 'provider-bad-image', '生成结果不是有效的 PNG、WebP 或 JPEG 图片。')
  if (scan.animated) throw new HttpError(502, 'provider-bad-image', '不接受动图作为背景图。')
  if (scan.w < MIN_DIM || scan.h < MIN_DIM || scan.w > MAX_DIM || scan.h > MAX_DIM) {
    throw new HttpError(502, 'provider-bad-dimensions', '生成图片尺寸超出安全范围。')
  }
  return { ext: scan.kind, mimeType: IMAGE_MIME[scan.kind], width: scan.w, height: scan.h }
}

function openaiCompatEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '')
  if (/\/images\/generations$/i.test(clean)) return clean
  if (/\/v1$/i.test(clean)) return `${clean}/images/generations`
  return `${clean}/v1/images/generations`
}

async function fetchJsonWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  maxJsonBytes = MAX_CONTROL_JSON_BYTES,
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await fetchImpl(url, { ...init, redirect: 'manual', signal: controller.signal })
    if (res.status >= 300 && res.status < 400) {
      throw new HttpError(502, 'provider-redirect-blocked', '生图接口不允许重定向。')
    }
    const rawBytes = await readBoundedBytes(res, maxJsonBytes, 'provider-response-too-large', '生图服务返回数据超过安全上限。')
    let body: Record<string, unknown> | null = null
    try {
      const parsed = JSON.parse(new TextDecoder('utf-8').decode(rawBytes))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>
    } catch { body = null }
    return { status: res.status, body }
  } finally {
    clearTimeout(timer)
  }
}

function mapUpstreamStatus(status: number): { code: string; message: string; httpStatus: number } {
  if (status === 400 || status === 422) return { code: 'provider-rejected', message: '生图服务拒绝了本次提示词，请换一种更平和的描述再试。', httpStatus: 400 }
  if (status === 401 || status === 403) return { code: 'provider-auth-error', message: '站内生图服务配置异常，请联系管理员检查服务端密钥。', httpStatus: 502 }
  if (status === 429) return { code: 'provider-rate-limited', message: '上游生图服务当前排队较多，请稍后再试。', httpStatus: 429 }
  return { code: 'provider-unavailable', message: '上游生图服务暂时不可用，请稍后再试。', httpStatus: 502 }
}

function toView(row: AiJobRow): AiJobView {
  const assetType: PromptAssetType = row.asset_type && VALID_ASSET_TYPES.has(row.asset_type)
    ? (row.asset_type as PromptAssetType)
    : 'background'
  return {
    id: row.id,
    assetType,
    status: row.status,
    provider: row.provider,
    model: row.model,
    imageUrl: row.status === 'succeeded' && row.image_key ? `api/ai/jobs/${encodeURIComponent(row.id)}/image` : null,
    mimeType: row.mime_type,
    width: row.width,
    height: row.height,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/* ── service ───────────────────────────────────────────────────────── */

export function createAiGenerateService({
  db,
  blobs,
  config,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  allowLocalHttp = false,
  secret = 'ai-quota-default-secret',
}: {
  db: Db
  blobs: Blobs
  config: AiImageConfig | undefined
  fetchImpl?: typeof fetch
  now?: () => Date
  allowLocalHttp?: boolean
  secret?: string
}) {
  let hmacKeyPromise: Promise<CryptoKey> | undefined
  async function hmacHex(value: string): Promise<string> {
    hmacKeyPromise ??= crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const sig = await crypto.subtle.sign('HMAC', await hmacKeyPromise, new TextEncoder().encode(value))
    return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('')
  }

  /** Persistent per-identity daily quota key (HMAC of provider:subject:day) that survives account deletion. */
  async function identityQuotaKey(owner: Pick<User, 'id' | 'login'>, today: string): Promise<string> {
    const ident = await db.get<{ provider: string; subject: string }>(
      'SELECT provider, subject FROM auth_identities WHERE user_id = ? ORDER BY created_at ASC LIMIT 1',
      owner.id,
    )
    const raw = ident ? `${ident.provider}:${ident.subject}:${today}` : `local:${owner.login}:${today}`
    return `ai-user:${await hmacHex(raw)}`
  }
  const globalQuotaKey = (today: string) => `ai-global:${today}`

  function requireConfig(user: User | null, admin: boolean): { cfg: AiImageConfig; user: User } {
    if (!config) throw new HttpError(503, 'ai-disabled', '本站尚未开启站内 AI 生图，请先复制提示词到外部绘图工具。')
    if (!user) throw new HttpError(401, 'login-required', '请先登录再使用站内 AI 生图。')
    if ((config.adminOnly ?? true) && !admin) {
      throw new HttpError(403, 'ai-admin-only', '站内 AI 生图当前处于试运行阶段，仅管理员可用。')
    }
    return { cfg: config, user }
  }

  async function persistImage(job: AiJobRow, data: Uint8Array, cfg: AiImageConfig): Promise<AiJobRow> {
    const info = validateGeneratedImage(data)
    const key = `ai-jobs/${job.id}.${info.ext}`
    try {
      await blobs.put(key, data, info.mimeType)
    } catch {
      throw new HttpError(502, 'delivery-storage-failed', '保存生成图片到对象存储失败，请稍后重试获取。')
    }
    const at = now().toISOString()
    const res = await db.run(
      `UPDATE ai_image_jobs SET status = 'succeeded', image_key = ?, mime_type = ?, width = ?, height = ?, error_code = NULL, error_message = NULL, delivery_url = NULL, quota_charged = 1, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      key, info.mimeType, info.width, info.height, at, job.id, job.user_id,
    )
    if (res.changes !== 1) {
      await blobs.delete(key).catch(() => {})
      throw new HttpError(404, 'not-found', '找不到这个生图任务。')
    }
    return { ...job, status: 'succeeded', provider: cfg.provider, image_key: key, mime_type: info.mimeType, width: info.width, height: info.height, error_code: null, error_message: null, delivery_url: null, quota_charged: 1, updated_at: at }
  }

  async function markFailed(
    job: AiJobRow,
    code: string,
    message: string,
    { releaseQuota = false, userRateKey }: { releaseQuota?: boolean; userRateKey?: string } = {},
  ): Promise<AiJobRow> {
    const at = now().toISOString()
    const charged = releaseQuota ? 0 : 1
    if (releaseQuota) {
      const res = await db.run(
        `UPDATE ai_image_jobs SET status = 'failed', quota_charged = 0, delivery_url = NULL, error_code = ?, error_message = ?, updated_at = ? WHERE id = ? AND quota_charged = 1`,
        code, message, at, job.id,
      )
      if (res.changes === 1) {
        let uKey = userRateKey
        if (!uKey) {
          const u = await db.get<Pick<User, 'id' | 'login'>>('SELECT id, login FROM users WHERE id = ?', job.user_id)
          if (u) uKey = await identityQuotaKey(u, job.day)
        }
        const decs = [
          { sql: 'UPDATE rate SET count = MAX(0, count - 1) WHERE key = ? AND day = ?', params: [globalQuotaKey(job.day), job.day] as SqlValue[] },
        ]
        if (uKey) decs.push({ sql: 'UPDATE rate SET count = MAX(0, count - 1) WHERE key = ? AND day = ?', params: [uKey, job.day] })
        await db.batch(decs)
      } else {
        await db.run(
          `UPDATE ai_image_jobs SET status = 'failed', quota_charged = 0, delivery_url = NULL, error_code = ?, error_message = ?, updated_at = ? WHERE id = ?`,
          code, message, at, job.id,
        )
      }
    } else {
      await db.run(
        `UPDATE ai_image_jobs SET status = 'failed', quota_charged = 1, delivery_url = NULL, error_code = ?, error_message = ?, updated_at = ? WHERE id = ?`,
        code, message, at, job.id,
      )
    }
    return { ...job, status: 'failed', quota_charged: charged, delivery_url: null, error_code: code, error_message: message, updated_at: at }
  }

  async function markDeliveryRetryable(job: AiJobRow, deliveryUrl: string, code: string, message: string): Promise<AiJobRow> {
    const at = now().toISOString()
    await db.run(
      `UPDATE ai_image_jobs SET status = 'running', quota_charged = 1, delivery_url = ?, error_code = ?, error_message = ?, updated_at = ? WHERE id = ?`,
      deliveryUrl, code, message, at, job.id,
    )
    return { ...job, status: 'running', quota_charged: 1, delivery_url: deliveryUrl, error_code: code, error_message: message, updated_at: at }
  }

  async function markUnknown(job: AiJobRow, code: string, message: string): Promise<AiJobRow> {
    const at = now().toISOString()
    await db.run(
      `UPDATE ai_image_jobs SET status = 'unknown', quota_charged = 1, error_code = ?, error_message = ?, updated_at = ? WHERE id = ?`,
      code, message, at, job.id,
    )
    return { ...job, status: 'unknown', quota_charged: 1, error_code: code, error_message: message, updated_at: at }
  }

  function extractSyncResult(body: Record<string, unknown> | null): { kind: 'b64'; b64: string } | { kind: 'url'; url: string } {
    const list = Array.isArray(body?.data) ? body.data : []
    const first = list[0] && typeof list[0] === 'object' ? (list[0] as Record<string, unknown>) : null
    if (!first) throw new HttpError(502, 'provider-bad-response', '生图服务没有返回图片数据。')
    if (typeof first.b64_json === 'string' && first.b64_json.trim()) return { kind: 'b64', b64: first.b64_json }
    if (typeof first.url === 'string' && first.url.trim()) return { kind: 'url', url: first.url.trim() }
    throw new HttpError(502, 'provider-bad-response', '生图服务返回的结果里没有图片。')
  }

  async function createJob(user: User | null, admin: boolean, rawBody: Record<string, unknown>): Promise<{ status: number; job: AiJobView }> {
    const { cfg, user: owner } = requireConfig(user, admin)
    const input = parseGenerateInput(rawBody)
    const prompt = buildServerPrompt(input)
    const promptHash = await sha256Text(prompt)
    const at = now().toISOString()
    const today = at.slice(0, 10)
    const model = cfg.model || DEFAULT_MODELS[cfg.provider]

    if (input.idempotencyKey) {
      const existing = await db.get<AiJobRow>(
        'SELECT * FROM ai_image_jobs WHERE user_id = ? AND idempotency_key = ?',
        owner.id, input.idempotencyKey,
      )
      if (existing) return { status: existing.status === 'running' || existing.status === 'queued' ? 202 : 200, job: toView(existing) }
    }

    const id = `ai_${randomToken(12)}`
    const userLimit = cfg.dailyLimitPerUser ?? 5
    const globalLimit = cfg.dailyLimitGlobal ?? 50
    const userRateKey = await identityQuotaKey(owner, today)
    const gRateKey = globalQuotaKey(today)

    const insertParams: SqlValue[] = [
      id, owner.id, input.idempotencyKey, today, 'queued', cfg.provider, model, promptHash, 1, input.assetType, at, at,
      userRateKey, today, userLimit,
      gRateKey, today, globalLimit,
      owner.id, today, userLimit,
      today, globalLimit,
    ]
    try {
      await db.batch([
        {
          sql: `INSERT INTO ai_image_jobs (id, user_id, idempotency_key, day, status, provider, model, prompt_hash, quota_charged, asset_type, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
           WHERE COALESCE((SELECT count FROM rate WHERE key = ? AND day = ?), 0) < ?
             AND COALESCE((SELECT count FROM rate WHERE key = ? AND day = ?), 0) < ?
             AND (SELECT COUNT(*) FROM ai_image_jobs WHERE user_id = ? AND day = ? AND quota_charged = 1) < ?
             AND (SELECT COUNT(*) FROM ai_image_jobs WHERE day = ? AND quota_charged = 1) < ?`,
          params: insertParams,
        },
        {
          sql: `INSERT INTO rate (key, day, count)
           SELECT ?, ?, 1 WHERE EXISTS (SELECT 1 FROM ai_image_jobs WHERE id = ?)
           ON CONFLICT(key, day) DO UPDATE SET count = count + 1`,
          params: [userRateKey, today, id],
        },
        {
          sql: `INSERT INTO rate (key, day, count)
           SELECT ?, ?, 1 WHERE EXISTS (SELECT 1 FROM ai_image_jobs WHERE id = ?)
           ON CONFLICT(key, day) DO UPDATE SET count = count + 1`,
          params: [gRateKey, today, id],
        },
      ])
    } catch {
      if (input.idempotencyKey) {
        const raced = await db.get<AiJobRow>(
          'SELECT * FROM ai_image_jobs WHERE user_id = ? AND idempotency_key = ?',
          owner.id, input.idempotencyKey,
        )
        if (raced) return { status: raced.status === 'running' || raced.status === 'queued' ? 202 : 200, job: toView(raced) }
      }
      throw new HttpError(409, 'ai-job-conflict', '请勿重复提交相同的生图请求。')
    }

    const inserted = await db.get<{ id: string }>('SELECT id FROM ai_image_jobs WHERE id = ?', id)
    if (!inserted) {
      const userRate = (await db.get<{ count: number }>('SELECT count FROM rate WHERE key = ? AND day = ?', userRateKey, today))?.count ?? 0
      const userCount = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM ai_image_jobs WHERE user_id = ? AND day = ? AND quota_charged = 1', owner.id, today))?.n ?? 0
      if (Math.max(Number(userRate), Number(userCount)) >= userLimit) {
        throw new HttpError(429, 'ai-user-quota', '今天已达到单人站内生图次数上限，明天再试，或复制提示词到外部绘图工具。')
      }
      throw new HttpError(429, 'ai-global-quota', '今天全站生图预算已用完，请明天再试，或复制提示词到外部绘图工具。')
    }

    const job: AiJobRow = {
      id, user_id: owner.id, idempotency_key: input.idempotencyKey, day: today, status: 'queued',
      provider: cfg.provider, model, prompt_hash: promptHash, provider_task_id: null,
      image_key: null, mime_type: null, width: null, height: null, error_code: null, error_message: null,
      quota_charged: 1, delivery_url: null, asset_type: input.assetType, created_at: at, updated_at: at,
    }

    const size = providerSizeFor(cfg.provider, input.assetType)

    if (cfg.provider === 'bailian') {
      let resp: { status: number; body: Record<string, unknown> | null }
      try {
        resp = await fetchJsonWithTimeout(fetchImpl, BAILIAN_SUBMIT_URL, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${cfg.apiKey}`,
            'content-type': 'application/json',
            'x-dashscope-async': 'enable',
          },
          body: JSON.stringify({
            model,
            input: { prompt },
            parameters: { size, n: 1, prompt_extend: false, watermark: false },
          }),
        }, MAX_CONTROL_JSON_BYTES)
      } catch (e) {
        if (e instanceof HttpError) { await markFailed(job, e.code, e.message, { releaseQuota: true, userRateKey }); throw e }
        await markUnknown(job, 'upstream-timeout', '提交生图请求时超时，为避免重复扣费未自动重试，请稍后查询状态。')
        throw new HttpError(502, 'upstream-timeout', '提交生图请求时超时，为避免重复扣费未自动重试。')
      }
      if (resp.status < 200 || resp.status >= 300) {
        const mapped = mapUpstreamStatus(resp.status)
        await markFailed(job, mapped.code, mapped.message, { releaseQuota: true, userRateKey })
        throw new HttpError(mapped.httpStatus, mapped.code, mapped.message)
      }
      const output = resp.body?.output && typeof resp.body.output === 'object' ? (resp.body.output as Record<string, unknown>) : null
      const taskId = typeof output?.task_id === 'string' && /^[A-Za-z0-9._-]{4,120}$/.test(output.task_id) ? output.task_id : null
      if (!taskId) {
        // Upstream returned 2xx; keep quota charged to prevent unbounded retries on unexpected payload.
        await markFailed(job, 'provider-bad-response', '生图服务没有返回有效的任务编号。', { releaseQuota: false, userRateKey })
        throw new HttpError(502, 'provider-bad-response', '生图服务没有返回有效的任务编号。')
      }
      const updatedAt = now().toISOString()
      await db.run(
        `UPDATE ai_image_jobs SET status = 'running', provider_task_id = ?, quota_charged = 1, updated_at = ? WHERE id = ?`,
        taskId, updatedAt, job.id,
      )
      return { status: 202, job: toView({ ...job, status: 'running', provider_task_id: taskId, updated_at: updatedAt }) }
    }

    // Synchronous providers: Volcano Ark, OpenAI, and shared OpenAI-compatible gateway (BlockForge Studio bridge)
    const endpoint = cfg.provider === 'ark'
      ? ARK_GENERATE_URL
      : cfg.provider === 'openai'
        ? OPENAI_GENERATE_URL
        : openaiCompatEndpoint(cfg.baseUrl!)
    const payload = cfg.provider === 'ark'
      ? { model, prompt, size, n: 1, response_format: 'b64_json', watermark: false }
      : { model, prompt, size, n: 1, response_format: 'b64_json' }

    let resp: { status: number; body: Record<string, unknown> | null }
    try {
      resp = await fetchJsonWithTimeout(fetchImpl, endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }, MAX_SYNC_JSON_BYTES)
    } catch (e) {
      if (e instanceof HttpError) { await markFailed(job, e.code, e.message, { releaseQuota: true, userRateKey }); throw e }
      await markUnknown(job, 'upstream-timeout', '等待生图结果时超时，为避免重复扣费未自动重试。')
      throw new HttpError(502, 'upstream-timeout', '等待生图结果时超时，为避免重复扣费未自动重试。')
    }
    if (resp.status < 200 || resp.status >= 300) {
      const mapped = mapUpstreamStatus(resp.status)
      await markFailed(job, mapped.code, mapped.message, { releaseQuota: true, userRateKey })
      throw new HttpError(mapped.httpStatus, mapped.code, mapped.message)
    }

    // Upstream generation has succeeded (2xx); quota stays charged regardless of local parse/storage outcome.
    let extracted: { kind: 'b64'; b64: string } | { kind: 'url'; url: string }
    try {
      extracted = extractSyncResult(resp.body)
    } catch (e) {
      const code = e instanceof HttpError ? e.code : 'provider-bad-response'
      const msg = e instanceof HttpError ? e.message : '生图服务返回的结果无法解析。'
      await markFailed(job, code, msg, { releaseQuota: false, userRateKey })
      throw e instanceof HttpError ? e : new HttpError(502, code, msg)
    }

    if (extracted.kind === 'url') {
      try {
        const imgBytes = await fetchSafeUpstreamImage(extracted.url, cfg, fetchImpl, allowLocalHttp)
        const done = await persistImage(job, imgBytes, cfg)
        return { status: 200, job: toView(done) }
      } catch (e) {
        if (e instanceof HttpError && (e.code === 'provider-download-failed' || e.code === 'delivery-storage-failed')) {
          // Recoverable local delivery error: keep the validated upstream URL and charge quota once;
          // client polls GET /api/ai/jobs/:id to retry local delivery ONLY without re-calling generation.
          const pending = await markDeliveryRetryable(job, extracted.url, e.code, e.message)
          return { status: 202, job: toView(pending) }
        }
        const code = e instanceof HttpError ? e.code : 'provider-image-error'
        const msg = e instanceof HttpError ? e.message : '处理生成图片失败。'
        await markFailed(job, code, msg, { releaseQuota: false, userRateKey })
        throw e instanceof HttpError ? e : new HttpError(502, code, msg)
      }
    }

    try {
      const imgBytes = decodeBase64(extracted.b64)
      const done = await persistImage(job, imgBytes, cfg)
      return { status: 200, job: toView(done) }
    } catch (e) {
      const code = e instanceof HttpError ? e.code : 'provider-image-error'
      const msg = e instanceof HttpError ? e.message : '处理生成图片失败。'
      await markFailed(job, code, msg, { releaseQuota: false, userRateKey })
      throw e instanceof HttpError ? e : new HttpError(502, code, msg)
    }
  }

  async function readOwnedJob(user: User | null, id: string): Promise<AiJobRow> {
    if (!user) throw new HttpError(401, 'login-required', '请先登录。')
    const job = await db.get<AiJobRow>('SELECT * FROM ai_image_jobs WHERE id = ?', id)
    if (!job) throw new HttpError(404, 'not-found', '找不到这个生图任务。')
    if (job.user_id !== user.id) throw new HttpError(403, 'forbidden', '只能查看自己的生图任务。')
    return job
  }

  async function getJob(user: User | null, id: string): Promise<AiJobView> {
    let job = await readOwnedJob(user, id)
    // Local-delivery-only retry: upstream generation already succeeded and supplied a delivery URL.
    if (job.status === 'running' && job.delivery_url && config) {
      const deliveryUrl = job.delivery_url
      try {
        const data = await fetchSafeUpstreamImage(deliveryUrl, config, fetchImpl, allowLocalHttp)
        job = await persistImage(job, data, config)
      } catch (e) {
        if (e instanceof HttpError && (e.code === 'provider-download-failed' || e.code === 'delivery-storage-failed')) {
          job = await markDeliveryRetryable(job, deliveryUrl, e.code, e.message)
          return toView(job)
        }
        const code = e instanceof HttpError ? e.code : 'provider-image-error'
        const msg = e instanceof HttpError ? e.message : '拉取或校验生成图片失败。'
        job = await markFailed(job, code, msg, { releaseQuota: false })
      }
      return toView(job)
    }
    if (job.status === 'running' && job.provider === 'bailian' && job.provider_task_id && config && config.provider === 'bailian') {
      let poll: { status: number; body: Record<string, unknown> | null }
      try {
        poll = await fetchJsonWithTimeout(fetchImpl, `${BAILIAN_TASK_PREFIX}${encodeURIComponent(job.provider_task_id)}`, {
          method: 'GET',
          headers: { authorization: `Bearer ${config.apiKey}` },
        }, MAX_CONTROL_JSON_BYTES)
      } catch {
        // Keep status `running` so the client can safely re-poll without re-submitting a paid job.
        return toView(job)
      }
      if (poll.status >= 200 && poll.status < 300) {
        const output = poll.body?.output && typeof poll.body.output === 'object' ? (poll.body.output as Record<string, unknown>) : null
        const taskStatus = typeof output?.task_status === 'string' ? output.task_status.toUpperCase() : ''
        if (taskStatus === 'SUCCEEDED') {
          const results = Array.isArray(output?.results) ? output.results : []
          const first = results[0] && typeof results[0] === 'object' ? (results[0] as Record<string, unknown>) : null
          const url = typeof first?.url === 'string' ? first.url.trim() : ''
          if (!url) {
            job = await markFailed(job, 'provider-bad-response', '生图任务已完成但未返回图片链接。', { releaseQuota: false })
          } else {
            try {
              const data = await fetchSafeUpstreamImage(url, config, fetchImpl, allowLocalHttp)
              job = await persistImage(job, data, config)
            } catch (e) {
              // Transient download or R2 storage error: persist delivery_url so subsequent polls
              // retry local delivery ONLY (without re-polling or re-billing upstream).
              if (e instanceof HttpError && (e.code === 'provider-download-failed' || e.code === 'delivery-storage-failed')) {
                job = await markDeliveryRetryable(job, url, e.code, e.message)
                return toView(job)
              }
              const code = e instanceof HttpError ? e.code : 'provider-image-error'
              const msg = e instanceof HttpError ? e.message : '拉取或校验生成图片失败。'
              job = await markFailed(job, code, msg, { releaseQuota: false })
            }
          }
        } else if (taskStatus === 'FAILED' || taskStatus === 'CANCELED') {
          job = await markFailed(job, 'provider-failed', '上游生图任务未生成成功，请调整描述后再试。', { releaseQuota: true })
        }
      }
    }
    return toView(job)
  }

  async function getJobImage(user: User | null, id: string): Promise<{ data: Uint8Array; contentType: string }> {
    const job = await readOwnedJob(user, id)
    if (job.status !== 'succeeded' || !job.image_key) {
      throw new HttpError(404, 'not-ready', '这张图片还没准备好或已清理。')
    }
    const blob = await blobs.get(job.image_key)
    if (!blob) throw new HttpError(404, 'not-found', '找不到这张生成图片。')
    return blob
  }

  async function getQuota(user: User | null, admin: boolean): Promise<{ used: number; limit: number; remaining: number }> {
    const { cfg, user: owner } = requireConfig(user, admin)
    const today = now().toISOString().slice(0, 10)
    const limit = cfg.dailyLimitPerUser ?? 5
    const userRateKey = await identityQuotaKey(owner, today)
    const rateUsed = (await db.get<{ count: number }>('SELECT count FROM rate WHERE key = ? AND day = ?', userRateKey, today))?.count ?? 0
    const jobUsed = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM ai_image_jobs WHERE user_id = ? AND day = ? AND quota_charged = 1', owner.id, today))?.n ?? 0
    const used = Math.max(Number(rateUsed), Number(jobUsed))
    return { used, limit, remaining: Math.max(0, limit - used) }
  }

  return { createJob, getJob, getJobImage, getQuota }
}
