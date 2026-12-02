import { LICENSES, licenseId, sha256Hex } from '../../../packages/engine/src/index.ts'
import { compareVersions, inspectPack, withDetail, type CheckItem, type Summary } from './checks.ts'
import {
  HttpError, assertSameOrigin, attachment, bytes, errorResponse, headResponse, isLocalHost, json, randomToken, readJson,
  setCookie, sha256Text, withCookies, withHsts,
} from './http.ts'
import { migrate, versionRank } from './schema.ts'
import { createAuthService } from './auth-service.ts'
import { newUserStatements } from './user-ids.ts'
import { createCommunityMetrics, type RankingMetric, type RankingPeriod } from './community-metrics.ts'
import { createCommunityContent, type ContentActor } from './community-content.ts'
import { createAiReviewService } from './ai-review.ts'
import { createAiGenerateService } from './ai-generate.ts'
import { createUserAdmin } from './user-admin.ts'
import {
  clearConfirmedAccountDeletion, deferSharedBlobStatements, deleteLocalAccount, readAccountAssets, readAccountForDeletion,
  recordAccountDeletionProgress, resumePendingAccountDeletion,
} from './account-deletion.ts'
import { directPublishStatement, readReviewRequired, setReviewRequired } from './review-settings.ts'
import { OFFICIAL_WORK_IDS, PERSONAL_OFFICIAL_IDS } from './official-registry.ts'
import type { Blobs, Db, Env, RequestInfo, SqlValue, Statement, User } from './types.ts'

/**
 * The community API: provider login, submissions with automatic checks, human
 * review, immutable versions, favourites, reports and take-downs. Written
 * against web-standard Request/Response and two small storage interfaces
 * (types.ts), so it runs unchanged on Node and on Cloudflare Workers.
 */

export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024
const LIMITS = { submissionsPerDay: 10, reportsPerDay: 20 }
const REPORT_REASONS: Record<string, string> = {
  copyright: '侵犯版权（用了别人的图或作品）',
  person: '涉及真人肖像或隐私',
  offensive: '令人不适或违法的内容',
  broken: '主题有问题（看不清、装不上）',
  other: '其他',
}

type Ctx = {
  request: Request
  url: URL
  params: Record<string, string>
  env: Env
  info: RequestInfo
  auth: ReturnType<typeof createAuthService>
  user: User | null
  now: Date
  secure: boolean
}
type Handler = (ctx: Ctx) => Promise<Response>

/* ── small pieces ──────────────────────────────────────────────────── */

const iso = (d: Date) => d.toISOString()
const day = (d: Date) => d.toISOString().slice(0, 10)
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const USER_COLUMNS = 'id, github_id, login, name, avatar_url, dev, role, created_at'

type BlobsWithOptionalHead = Blobs & {
  head?: (key: string) => Promise<{ contentType: string; size?: number } | null>
}

/** Produce a plain, secret-redacted `{ name, message }` record safe for server error logs. */
export function sanitizeErrorForLog(error: unknown): { name: string; message: string } {
  const name = error instanceof Error && typeof error.name === 'string' && error.name
    ? error.name.replace(/[\r\n\t]+/g, ' ').slice(0, 64)
    : 'Error'
  const raw = error instanceof Error
    ? (typeof error.message === 'string' ? error.message : '')
    : typeof error === 'string'
      ? error
      : 'non-error thrown'
  const redacted = raw
    .replace(/https?:\/\/[^\s"'<>()]+/gi, match => {
      try {
        const u = new URL(match)
        const hadSensitive = !!(u.username || u.password || u.search || u.hash)
        return `${u.protocol}//${u.host}${u.pathname}${hadSensitive ? '?[REDACTED]' : ''}`
      } catch {
        return '[REDACTED_URL]'
      }
    })
    .replace(/["']?\b(api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|password|passwd|secret|token|authorization|cookie)\b["']?\s*[:=]\s*["']?(?:(Bearer|Basic)\s+)?[^\s,;'"&}]+["']?/gi, (_m, k, scheme) => (scheme ? `${k}: ${scheme} [REDACTED]` : `${k}=[REDACTED]`))
    .replace(/\b(hs_session|hs_oauth)\s*=\s*[^\s;,'"]+/gi, '$1=[REDACTED]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*\b/g, '[REDACTED_JWT]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|AIza[0-9A-Za-z_-]{16,})\b/g, '[REDACTED_KEY]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
  const message = redacted.length > 200 ? `${redacted.slice(0, 197)}...` : redacted
  return { name, message }
}

function ifNoneMatchMatches(header: string | null, etag: string): boolean {
  if (!header) return false
  for (const raw of header.split(',')) {
    const tag = raw.trim()
    if (tag === '*' || tag === etag || tag === `W/${etag}`) return true
  }
  return false
}

async function persistRemoteDeletionProgress(db: Db, userId: number, uid: string, at: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await recordAccountDeletionProgress(db, userId, uid, 'remote-deleted', at)
      return true
    } catch {
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 25 * (attempt + 1)))
    }
  }
  return false
}

function isAdmin(ctx: Ctx, user = ctx.user): boolean {
  return ctx.auth.isAdmin(user)
}

function needUser(ctx: Ctx): User {
  if (!ctx.user) throw new HttpError(401, 'login-required', '请先登录。')
  return ctx.user
}

function needAdmin(ctx: Ctx): User {
  const u = needUser(ctx)
  if (!isAdmin(ctx, u)) throw new HttpError(403, 'admin-only', '只有审核员能做这件事。')
  return u
}

function stmt(sql: string, ...params: SqlValue[]): Statement {
  return { sql, params }
}

function auditStmt(ctx: Ctx, action: string, target: string, detail = ''): Statement {
  return stmt('INSERT INTO audit (at, actor_id, actor_login, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)',
    iso(ctx.now), ctx.user?.id ?? null, ctx.user?.login ?? null, action, target, detail.slice(0, 500))
}

const metrics = (ctx: Ctx) => createCommunityMetrics({ db: ctx.env.db, secret: ctx.env.config.secret, now: () => ctx.now, officialIds: OFFICIAL_WORK_IDS })
const content = (ctx: Ctx) => createCommunityContent({ db: ctx.env.db, now: () => ctx.now, officialIds: OFFICIAL_WORK_IDS })
const actor = (ctx: Ctx): ContentActor => ({ id: needUser(ctx).id, admin: isAdmin(ctx) })
const viewer = (ctx: Ctx): ContentActor | undefined => ctx.user ? actor(ctx) : undefined
const userAdmin = (ctx: Ctx) => createUserAdmin({ db: ctx.env.db, now: () => ctx.now, isAdmin: user => ctx.auth.isAdmin(user) })

function paging(ctx: Ctx, defaultLimit = 20) {
  const limit = Number(ctx.url.searchParams.get('limit') ?? defaultLimit)
  const offset = Number(ctx.url.searchParams.get('offset') ?? 0)
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0) {
    throw new HttpError(400, 'bad-page', '分页参数有误。')
  }
  return { limit, offset }
}

/** The host supplies this address; request bodies and forwarded headers cannot choose it. */
const visitorKey = (ctx: Ctx) => ctx.info.clientIp?.trim() || 'unknown-visitor'

async function metricLimit(ctx: Ctx) {
  const key = await sha256Text(`${ctx.env.config.secret}|metric-rate|${visitorKey(ctx)}`)
  await limit(ctx, `metric:${key}`, 5000, '访问过于频繁，请稍后再试。')
}

/** A per-day counter; throws once `max` is passed. */
async function limit(ctx: Ctx, key: string, max: number, message: string) {
  await ctx.env.db.run('INSERT INTO rate (key, day, count) VALUES (?, ?, 1) ON CONFLICT(key, day) DO UPDATE SET count = count + 1', key, day(ctx.now))
  const row = await ctx.env.db.get<{ count: number }>('SELECT count FROM rate WHERE key = ? AND day = ?', key, day(ctx.now))
  if ((row?.count ?? 0) > max) throw new HttpError(429, 'rate-limited', message)
}

/* ── themes as the site sees them ──────────────────────────────────── */

const ENTRY_SELECT = `
  SELECT %EXTRA% t.id AS theme_id, t.status AS theme_status, t.removed_reason, t.removed_at, t.owner_id,
    v.id AS version_id, v.version, v.status AS version_status, v.name, v.description, v.tags, v.license, v.remix_of,
    v.pack_sha256, v.pack_bytes, v.picture_key, v.summary, v.submitted_at, v.reviewed_at,
    u.login AS owner_login, u.name AS owner_name, u.dev AS owner_dev,
    (SELECT COUNT(*) FROM favorites f WHERE f.theme_id = t.id) AS favorites,
    COALESCE((SELECT d.downloads FROM metric_download_baseline d WHERE d.work_id = t.id), 0)
      + COALESCE((SELECT SUM(d.downloads) FROM metric_daily d WHERE d.work_id = t.id), 0) AS downloads,
    (SELECT COUNT(*) FROM metric_likes l WHERE l.work_id = t.id AND l.active = 1) AS likes,
    (SELECT COALESCE(SUM(d.views), 0) FROM metric_daily d WHERE d.work_id = t.id) AS views
  FROM themes t JOIN versions v ON %JOIN% JOIN users u ON u.id = t.owner_id`

type EntryRow = {
  theme_id: string; theme_status: string; removed_reason: string | null; removed_at: string | null; owner_id: number
  version_id: number; version: string; version_status: string; name: string; description: string; tags: string; license: string
  remix_of: string | null; pack_sha256: string; pack_bytes: number; picture_key: string | null; summary: string
  submitted_at: string; reviewed_at: string | null; owner_login: string; owner_name: string | null; owner_dev: number
  favorites: number; downloads: number; likes: number; views: number
}

/** Theme rows joined to one version each: the listed one by default. */
const entrySql = (where: string, { join = 'v.id = t.current_version_id', extra = '' } = {}) =>
  ENTRY_SELECT.replace('%JOIN%', join).replace('%EXTRA%', extra ? extra + ',' : '') + ' ' + where

/** The same shape as an entry in the static catalog, so every page can show it. URLs are relative to the site root. */
function entry(row: EntryRow) {
  const s = JSON.parse(row.summary) as Summary
  const lic = licenseId(row.license) ?? 'reserved'
  return {
    id: row.theme_id,
    kind: 'community',
    name: row.name,
    author: row.owner_login,
    ownerId: row.owner_id,
    authorName: row.owner_name,
    authorDev: !!row.owner_dev,
    license: { id: lic, ...LICENSES[lic] },
    version: row.version,
    status: row.version_status,
    publishedAt: row.reviewed_at ?? row.submitted_at,
    defaultVariant: s.defaultVariant,
    remixOf: row.remix_of ? JSON.parse(row.remix_of) : null,
    tags: JSON.parse(row.tags || '[]'),
    description: row.description,
    radius: s.radius,
    inputs: s.inputs,
    picture: row.picture_key && s.picture ? { url: `api/media/${row.picture_key.slice('media/'.length)}`, w: s.picture.w, h: s.picture.h } : null,
    layout: s.layout,
    alphas: s.alphas,
    tokens: s.tokens,
    code: s.code,
    pack: { url: `api/themes/${row.theme_id}/versions/${row.version}/pack`, bytes: row.pack_bytes, sha256: row.pack_sha256 },
    readability: s.readability,
    style: s.style ?? null,
    presentation: s.presentation ?? null,
    ...(s.frameImage ? { frameImage: { url: mediaUrl(s.frameImage.key), w: s.frameImage.w, h: s.frameImage.h } } : {}),
    syntax: s.syntax ?? null,
    effects: s.effects ? {
      ...s.effects,
      particles: s.effects.particles ? { ...s.effects.particles, ...(s.effects.particles.kind === 'custom' && s.effects.particles.sprite && s.particleSprites?.[s.effects.particles.sprite] ? { spriteUrl: mediaUrl(s.particleSprites[s.effects.particles.sprite].key) } : {}) } : null,
      ...(s.effects.second ? { second: { ...s.effects.second, ...(s.effects.second.kind === 'custom' && s.effects.second.sprite && s.particleSprites?.[s.effects.second.sprite] ? { spriteUrl: mediaUrl(s.particleSprites[s.effects.second.sprite].key) } : {}) } } : {}),
    } : null,
    stickers: (s.stickers ?? []).map(({ key, ...rest }) => ({ ...rest, url: mediaUrl(key) })),
    pet: s.pet ? { name: s.pet.name, description: s.pet.description, url: mediaUrl(s.pet.key), w: s.pet.w, h: s.pet.h } : null,
    stats: { downloads: Number(row.downloads), favorites: Number(row.favorites), likes: Number(row.likes), views: Number(row.views) },
  }
}
const mediaUrl = (key: string) => `api/media/${key.slice('media/'.length)}`

/* ── handlers: session ─────────────────────────────────────────────── */

const health: Handler = async ctx => json({
  ok: true,
  api: 1,
  github: ctx.auth.providers().github,
  providers: ctx.auth.providers(),
  reviewRequired: await readReviewRequired(ctx.env.db),
  devLogin: ctx.env.config.devLogin && isLocalHost(ctx.request, ctx.info),
  publicOrigin: ctx.env.config.publicOrigin ?? null,
  aiGenerate: !!ctx.env.config.aiImage,
  limits: { uploadBytes: MAX_UPLOAD_BYTES },
  user: ctx.user ? ctx.auth.userJson(ctx.user) : null,
})

const me: Handler = async ctx => {
  if (ctx.user) return json({ user: ctx.auth.userJson(ctx.user) })
  const pending = await ctx.auth.pendingDeletionSessionUser(ctx.request, ctx.info)
  return json(pending ? { user: null, pendingDeletion: { login: pending.login } } : { user: null })
}

/** Development login: an account named dev-…, only when enabled and only for requests to this machine. */
const devLogin: Handler = async ctx => {
  if (!ctx.env.config.devLogin || !isLocalHost(ctx.request, ctx.info)) throw new HttpError(404, 'not-found', '没有这个接口。')
  const body = await readJson(ctx.request)
  const name = text(body.login, 30).toLowerCase().replace(/[^a-z0-9-]/g, '')
  if (!name) throw new HttpError(400, 'bad-login', '请输入一个名字（字母、数字或 -）。')
  const login = `dev-${name}`
  await ctx.env.db.batch(newUserStatements({ login, name: `${name}（开发模式）`, dev: true, createdAt: iso(ctx.now) }, true))
  const user = await ctx.env.db.get<User>(`SELECT ${USER_COLUMNS} FROM users WHERE login = ?`, login)
  if (!user || !user.dev) throw new HttpError(409, 'taken', '这个名字已被占用。')
  const cookie = await ctx.auth.createSession(ctx.request, user.id)
  ctx.user = user
  return withCookies(json({ user: ctx.auth.userJson(user) }), [cookie])
}

const oauthStart: Handler = async ctx => ctx.auth.start(ctx.request, ctx.params.provider, ctx.info.clientIp)
const oauthCallback: Handler = async ctx => ctx.auth.callback(ctx.request, ctx.params.provider)
const logout: Handler = async ctx => ctx.auth.logout(ctx.request)
const emailAuth: Handler = async ctx => ctx.auth.emailAction(ctx.request, ctx.params.action, ctx.info.clientIp, ctx.info)

/* ── handlers: public ──────────────────────────────────────────────── */

const listThemes: Handler = async ctx => {
  const { limit, offset } = paging(ctx, 60)
  const q = (ctx.url.searchParams.get('q') ?? '').trim()
  const words = q ? q.split(/\s+/) : []
  const tag = (ctx.url.searchParams.get('tag') ?? '').trim()
  const owner = ctx.url.searchParams.get('ownerId')
  const ownerId = owner === null ? null : Number(owner)
  const sort = ctx.url.searchParams.get('sort') ?? 'newest'
  const orders: Record<string, string> = { newest: 'v.reviewed_at DESC', likes: 'likes DESC', downloads: 'downloads DESC', views: 'views DESC', name: 'v.name COLLATE NOCASE ASC' }
  if (!Object.hasOwn(orders, sort) || q.length > 200 || words.length > 20 || tag.length > 80) throw new HttpError(400, 'bad-search', '搜索或排序参数有误。')
  if (owner !== null && (!/^[0-9]+$/.test(owner) || !Number.isSafeInteger(ownerId) || ownerId! <= 0)) {
    throw new HttpError(400, 'bad-owner', '作者编号有误。')
  }
  const tags = "json_each(CASE WHEN json_valid(v.tags) THEN v.tags ELSE '[]' END)"
  let where = "WHERE t.status = 'listed'"
  const params: SqlValue[] = []
  if (ownerId !== null) { where += ' AND t.owner_id = ?'; params.push(ownerId) }
  for (const word of words) {
    // D1 caps LIKE patterns at 50 bytes; instr keeps the 200-character literal search contract.
    // https://developers.cloudflare.com/d1/platform/limits/
    where += ` AND (instr(lower(v.name),lower(?)) > 0 OR instr(lower(v.description),lower(?)) > 0 OR instr(lower(u.login),lower(?)) > 0
      OR EXISTS (SELECT 1 FROM ${tags} search_tag WHERE instr(lower(CAST(search_tag.value AS TEXT)),lower(?)) > 0))`
    params.push(...Array(4).fill(word))
  }
  if (tag) { where += ` AND EXISTS (SELECT 1 FROM ${tags} exact_tag WHERE exact_tag.value = ? COLLATE NOCASE)`; params.push(tag) }
  const count = await ctx.env.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM themes t JOIN versions v ON v.id = t.current_version_id JOIN users u ON u.id = t.owner_id ' + where, ...params)
  const rows = await ctx.env.db.all<EntryRow>(entrySql(`${where} ORDER BY ${orders[sort]},t.id ASC LIMIT ? OFFSET ?`), ...params, limit, offset)
  const total = Number(count?.n ?? 0)
  return json({ themes: rows.map(entry), total, limit, offset, more: offset + rows.length < total })
}

const getTheme: Handler = async ctx => {
  const id = ctx.params.id
  const t = await ctx.env.db.get<{ id: string; status: string; owner_id: number; removed_reason: string | null; removed_at: string | null; current_version_id: number | null }>('SELECT * FROM themes WHERE id = ?', id)
  if (!t || !t.current_version_id) throw new HttpError(404, 'not-found', '找不到这个主题。')
  const row = await ctx.env.db.get<EntryRow>(entrySql('WHERE t.id = ?'), id)
  if (!row) throw new HttpError(404, 'not-found', '找不到这个主题。')
  if (t.status === 'removed') {
    return json({ removed: { reason: t.removed_reason, at: t.removed_at }, name: row.name, author: row.owner_login }, 410)
  }
  if (t.status !== 'listed') throw new HttpError(404, 'not-found', '找不到这个主题。')
  const versions = await ctx.env.db.all<{ version: string; reviewed_at: string; pack_bytes: number; pack_sha256: string }>(
    "SELECT version, reviewed_at, pack_bytes, pack_sha256 FROM versions WHERE theme_id = ? AND status = 'approved' ORDER BY id DESC", id)
  const favorited = ctx.user ? !!(await ctx.env.db.get('SELECT 1 AS x FROM favorites WHERE user_id = ? AND theme_id = ?', ctx.user.id, id)) : false
  const derived = await ctx.env.db.all<{ id: string; name: string }>(
    "SELECT t.id, v.name FROM themes t JOIN versions v ON v.id = t.current_version_id WHERE t.status = 'listed' AND instr(v.remix_of, ?) > 0", `"id":"${id}"`)
  return json({
    theme: entry(row),
    versions: versions.map(v => ({ version: v.version, publishedAt: v.reviewed_at, bytes: v.pack_bytes, sha256: v.pack_sha256, url: `api/themes/${id}/versions/${v.version}/pack` })),
    remixes: derived,
    favorited,
    mine: ctx.user?.id === t.owner_id,
    liked: (await metrics(ctx).stats(id, ctx.user?.id)).liked,
  })
}

/** Who may fetch an unpublished version or picture: its owner and reviewers. */
async function canSeeUnpublished(ctx: Ctx, ownerIds: number[]): Promise<boolean> {
  return !!ctx.user && (isAdmin(ctx) || ownerIds.includes(ctx.user.id))
}

const downloadPack: Handler = async ctx => {
  const { id, version } = ctx.params
  const v = await ctx.env.db.get<{ status: string; pack_key: string; pack_bytes: number; name: string; theme_status: string; owner_id: number }>(
    'SELECT v.status, v.pack_key, v.pack_bytes, v.name, t.status AS theme_status, t.owner_id FROM versions v JOIN themes t ON t.id = v.theme_id WHERE v.theme_id = ? AND v.version = ?', id, version)
  if (!v) throw new HttpError(404, 'not-found', '找不到这个版本。')
  const isPublic = v.status === 'approved' && v.theme_status === 'listed'
  if (!isPublic && !(await canSeeUnpublished(ctx, [v.owner_id]))) {
    throw new HttpError(v.theme_status === 'removed' ? 410 : 404, 'not-available', v.theme_status === 'removed' ? '这个主题已下架。' : '找不到这个版本。')
  }
  const disposition = attachment(`${v.name}-${version}.zip`)
  if (ctx.request.method === 'HEAD') {
    return headResponse('application/zip', {
      'content-length': String(v.pack_bytes),
      'content-disposition': disposition,
      'cache-control': 'no-store',
    })
  }
  if (isPublic) {
    await metricLimit(ctx)
  }
  const blob = await ctx.env.blobs.get(v.pack_key)
  if (!blob) throw new HttpError(500, 'missing-file', '主题包文件丢失了，请联系管理员。')
  if (isPublic) {
    await metrics(ctx).recordDownload(id, visitorKey(ctx))
  }
  return bytes(blob.data, 'application/zip', { 'content-disposition': disposition, 'cache-control': 'no-store' })
}

const media: Handler = async ctx => {
  const key = ctx.params.key
  if (!/^[0-9a-f]{64}\.(webp|png|jpg)$/.test(key)) throw new HttpError(404, 'not-found', '没有这张图。')
  const mediaKey = `media/${key}`
  const refs = await ctx.env.db.all<{ status: string; theme_status: string; owner_id: number }>(
    `SELECT v.status, t.status AS theme_status, t.owner_id
     FROM versions v JOIN themes t ON t.id = v.theme_id
     WHERE v.picture_key = ?
     UNION ALL
     SELECT v.status, t.status AS theme_status, t.owner_id
     FROM version_media vm
     JOIN versions v ON v.id = vm.version_id
     JOIN themes t ON t.id = v.theme_id
     WHERE vm.media_key = ?`,
    mediaKey, mediaKey,
  )
  const isPublic = refs.some(r => r.status === 'approved' && r.theme_status === 'listed')
  if (!refs.length || (!isPublic && !(await canSeeUnpublished(ctx, refs.map(r => r.owner_id))))) throw new HttpError(404, 'not-found', '没有这张图。')
  const etag = `"${key}"`
  const cacheControl = isPublic ? 'public, max-age=3600, must-revalidate' : 'private, no-store'
  if (isPublic && ifNoneMatchMatches(ctx.request.headers.get('if-none-match'), etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        'cache-control': cacheControl,
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
        'referrer-policy': 'same-origin',
      },
    })
  }
  const headers: Record<string, string> = {
    'cache-control': cacheControl,
    ...(isPublic ? { etag } : {}),
  }
  if (ctx.request.method === 'HEAD') {
    const blobs = ctx.env.blobs as BlobsWithOptionalHead
    if (typeof blobs.head === 'function') {
      const meta = await blobs.head(mediaKey)
      if (!meta) throw new HttpError(404, 'not-found', '没有这张图。')
      return headResponse(meta.contentType, {
        ...(typeof meta.size === 'number' ? { 'content-length': String(meta.size) } : {}),
        ...headers,
      })
    }
    const blob = await ctx.env.blobs.get(mediaKey)
    if (!blob) throw new HttpError(404, 'not-found', '没有这张图。')
    return headResponse(blob.contentType, { 'content-length': String(blob.data.length), ...headers })
  }
  const blob = await ctx.env.blobs.get(mediaKey)
  if (!blob) throw new HttpError(404, 'not-found', '没有这张图。')
  return bytes(blob.data, blob.contentType, headers)
}

const getUser: Handler = async ctx => {
  const u = await ctx.env.db.get<User>(`SELECT ${USER_COLUMNS} FROM users WHERE login = ?`, ctx.params.login)
  if (!u) throw new HttpError(404, 'not-found', '没有这个作者。')
  const rows = await ctx.env.db.all<EntryRow>(entrySql("WHERE t.status = 'listed' AND t.owner_id = ? ORDER BY v.reviewed_at DESC"), u.id)
  return json({ user: { id: u.id, login: u.login, name: u.name, avatarUrl: u.avatar_url, dev: !!u.dev, since: u.created_at }, profile: await content(ctx).getProfile(u.id, viewer(ctx)), themes: rows.map(entry) })
}

async function listedTheme(ctx: Ctx, id: string) {
  const t = await ctx.env.db.get<{ id: string; status: string }>('SELECT id, status FROM themes WHERE id = ?', id)
  if (t ? t.status !== 'listed' : !OFFICIAL_WORK_IDS.includes(id)) throw new HttpError(404, 'not-found', '找不到这个主题。')
  return t ?? { id, status: 'listed' }
}

const favorite = (on: boolean): Handler => async ctx => {
  const user = needUser(ctx)
  await listedTheme(ctx, ctx.params.id)
  if (on) await ctx.env.db.run('INSERT INTO favorites (user_id, theme_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', user.id, ctx.params.id, iso(ctx.now))
  else await ctx.env.db.run('DELETE FROM favorites WHERE user_id = ? AND theme_id = ?', user.id, ctx.params.id)
  const n = await ctx.env.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM favorites WHERE theme_id = ?', ctx.params.id)
  return json({ favorited: on, favorites: Number(n?.n ?? 0) })
}

const report: Handler = async ctx => {
  const user = needUser(ctx)
  await listedTheme(ctx, ctx.params.id)
  const body = await readJson(ctx.request)
  const reason = text(body.reason, 20)
  if (!Object.hasOwn(REPORT_REASONS, reason)) throw new HttpError(400, 'bad-reason', '请选择举报原因。')
  const detail = text(body.detail, 1000)
  if (reason === 'other' && detail.length < 4) throw new HttpError(400, 'need-detail', '选“其他”时请写几句说明。')
  await limit(ctx, `report:${user.id}`, LIMITS.reportsPerDay, '今天举报次数太多了，明天再试。')
  await ctx.env.db.batch([
    stmt('INSERT INTO reports (theme_id, reporter_id, reason, detail, created_at) VALUES (?, ?, ?, ?, ?)', ctx.params.id, user.id, reason, detail, iso(ctx.now)),
    auditStmt(ctx, 'report', ctx.params.id, reason),
  ])
  return json({ ok: true, message: '已收到举报，审核员会尽快处理。' }, 201)
}

/* ── handlers: submitting ──────────────────────────────────────────── */

const workStats: Handler = async ctx => {
  const stats = await metrics(ctx).stats(ctx.params.id, ctx.user?.id)
  const favorites = await ctx.env.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM favorites WHERE theme_id = ?', ctx.params.id)
  const favorited = !!ctx.user && !!await ctx.env.db.get('SELECT 1 FROM favorites WHERE theme_id = ? AND user_id = ?', ctx.params.id, ctx.user.id)
  return json({ stats, favorites: Number(favorites?.n ?? 0), favorited })
}

const like = (on: boolean): Handler => async ctx => {
  const user = needUser(ctx)
  await limit(ctx, `like:${user.id}`, 1000, '操作过于频繁，请稍后再试。')
  return json({ stats: await metrics(ctx).setLike(ctx.params.id, user.id, on) })
}

const recordView: Handler = async ctx => {
  await metricLimit(ctx)
  return json(await metrics(ctx).recordView(ctx.params.id, visitorKey(ctx)))
}

/** Official ZIPs are static assets. Community ZIPs count only when the server serves the file. */
const recordOfficialDownload: Handler = async ctx => {
  await listedTheme(ctx, ctx.params.id)
  if (!OFFICIAL_WORK_IDS.includes(ctx.params.id) || await ctx.env.db.get('SELECT id FROM themes WHERE id = ?', ctx.params.id)) {
    throw new HttpError(400, 'use-pack-download', '请通过作品的主题包下载地址下载。')
  }
  await metricLimit(ctx)
  return json(await metrics(ctx).recordDownload(ctx.params.id, visitorKey(ctx)))
}

const rankings: Handler = async ctx => json(await metrics(ctx).rankings({
  period: (ctx.url.searchParams.get('period') ?? 'week') as RankingPeriod,
  metric: (ctx.url.searchParams.get('metric') ?? 'combined') as RankingMetric,
  ...paging(ctx),
}))

const listComments: Handler = async ctx => json(await content(ctx).listComments(ctx.params.id, paging(ctx)))
const createComment: Handler = async ctx => {
  const user = actor(ctx), body = await readJson(ctx.request)
  return json({ comment: await content(ctx).createComment(ctx.params.id, user, body.body as string) }, 201)
}
const deleteComment: Handler = async ctx => {
  await content(ctx).deleteComment(ctx.params.id, actor(ctx))
  return json({ ok: true })
}
const reportComment: Handler = async ctx => {
  const user = actor(ctx)
  await limit(ctx, `comment-report:${user.id}`, 20, '今天举报次数太多了，明天再试。')
  const body = await readJson(ctx.request) as { reason: string; detail?: string }
  return json({ report: await content(ctx).reportComment(ctx.params.id, user, body) }, 201)
}
const commentReports: Handler = async ctx => {
  needAdmin(ctx)
  return json(await content(ctx).listCommentReports(actor(ctx), paging(ctx)))
}
const resolveCommentReport: Handler = async ctx => {
  needAdmin(ctx)
  const body = await readJson(ctx.request) as { action: 'hide' | 'dismiss'; detail?: string }
  return json({ report: await content(ctx).resolveCommentReport(ctx.params.id, actor(ctx), body) })
}

const getProfile: Handler = async ctx => json({ profile: await content(ctx).getProfile(Number(ctx.params.id), viewer(ctx)) })
const updateProfile: Handler = async ctx => {
  const user = actor(ctx), body = await readJson(ctx.request) as { nickname?: string; bio?: string }
  return json({ profile: await content(ctx).updateProfile(user, body) })
}
const follow = (on: boolean): Handler => async ctx => json({ profile: await content(ctx).setFollow(Number(ctx.params.id), actor(ctx), on) })
const follows = (direction: 'followers' | 'following'): Handler => async ctx =>
  json(await (direction === 'followers' ? content(ctx).listFollowers : content(ctx).listFollowing)(Number(ctx.params.id), paging(ctx)))

const listCollections: Handler = async ctx => json(await content(ctx).listCollections({
  ...paging(ctx), actor: viewer(ctx),
  ...(ctx.url.searchParams.has('ownerId') ? { ownerId: Number(ctx.url.searchParams.get('ownerId')) } : {}),
}))
const getCollection: Handler = async ctx => json({ collection: await content(ctx).getCollection(ctx.params.id, viewer(ctx)) })
const createCollection: Handler = async ctx => {
  const user = actor(ctx)
  await limit(ctx, `collection-create:${user.id}`, 20, '今天创建合集太多了，明天再试。')
  const body = await readJson(ctx.request) as { title: string; description?: string; visibility?: 'public' | 'private' }
  return json({ collection: await content(ctx).createCollection(user, body) }, 201)
}
const updateCollection: Handler = async ctx => {
  const user = actor(ctx), body = await readJson(ctx.request) as { title?: string; description?: string; visibility?: 'public' | 'private' }
  return json({ collection: await content(ctx).updateCollection(ctx.params.id, user, body) })
}
const deleteCollection: Handler = async ctx => {
  await content(ctx).deleteCollection(ctx.params.id, actor(ctx))
  return json({ ok: true })
}
const collectionItem = (on: boolean): Handler => async ctx => json({ collection: await content(ctx).setCollectionItem(ctx.params.id, ctx.params.workId, actor(ctx), on) })
const notifications: Handler = async ctx => json(await content(ctx).listNotifications(actor(ctx), paging(ctx)))
const readNotification: Handler = async ctx => {
  await content(ctx).markNotificationRead(ctx.params.id, actor(ctx))
  return json({ ok: true })
}

const submit: Handler = async ctx => {
  const user = needUser(ctx)
  const maxFormBytes = MAX_UPLOAD_BYTES + 256 * 1024
  const length = Number(ctx.request.headers.get('content-length') ?? 0)
  if (Number.isFinite(length) && length > maxFormBytes) throw new HttpError(413, 'too-large', '主题包超过 16 MB。')
  let form: FormData
  let formTooLarge = false
  try {
    let formReq = ctx.request
    if (ctx.request.body) {
      let seen = 0
      const limiter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          seen += chunk.byteLength
          if (seen > maxFormBytes) {
            formTooLarge = true
            controller.error(new HttpError(413, 'too-large', '主题包超过 16 MB。'))
            return
          }
          controller.enqueue(chunk)
        },
      })
      formReq = new Request(ctx.request.url, {
        method: ctx.request.method,
        headers: ctx.request.headers,
        body: ctx.request.body.pipeThrough(limiter),
        // @ts-expect-error Node undici requires duplex:'half' for streaming Request bodies
        duplex: 'half',
      })
    }
    form = await formReq.formData()
  } catch (e) {
    if (formTooLarge || (e instanceof HttpError && e.status === 413)) {
      throw new HttpError(413, 'too-large', '主题包超过 16 MB。')
    }
    throw new HttpError(400, 'bad-form', '表单读不出来。')
  }
  const file = form.get('pack')
  if (!file || typeof file === 'string') throw new HttpError(400, 'no-pack', '请选择一个主题包（.zip）。')
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'too-large', '主题包超过 16 MB。')
  const field = (k: string, max: number) => text(form.get(k), max)
  const sourceNote = field('sourceNote', 500)
  if (sourceNote.length < 2) throw new HttpError(400, 'need-source', '请写明背景图和配色的来源，比如“自己拍的”“程序生成”“某某网站，CC0”。')
  if (field('ownsAssets', 3) !== 'yes') throw new HttpError(400, 'need-rights', '请确认你有权发布主题里的图片。')
  const hasPeople = field('hasPeople', 3) === 'yes'
  const peopleNote = field('peopleNote', 300)
  if (hasPeople && peopleNote.length < 4) throw new HttpError(400, 'need-consent', '图里有真人时，请说明已经得到本人同意。')
  const description = field('description', 300)
  const tags = [...new Set(field('tags', 200).split(/[,，\s]+/).map(t => t.slice(0, 12)).filter(Boolean))].slice(0, 6)
  const themeId = field('themeId', 40) || null

  await limit(ctx, `submit:${user.id}`, LIMITS.submissionsPerDay, '今天投稿次数太多了，明天再试。')
  const data = new Uint8Array(await file.arrayBuffer())
  const inspection = await inspectPack(data)
  const items: CheckItem[] = inspection.items
  const sha = await sha256Hex(data)

  const dup = await ctx.env.db.get("SELECT 1 AS x FROM versions WHERE pack_sha256 = ? AND status IN ('pending', 'approved')", sha)
  items.push({ id: 'duplicate', label: '没有重复投稿', ok: !dup, level: 'error', ...(dup ? { detail: '这个主题包已经投过了。' } : {}) })

  const remix = inspection.pack?.info?.remixOf ?? null
  if (remix) {
    if (PERSONAL_OFFICIAL_IDS.includes(remix.id)) {
      items.push({ id: 'remix', label: '原作允许改作', ok: false, level: 'error', ...withDetail('「{name}」的作者没有允许改作。', { name: remix.name }) })
    } else if (OFFICIAL_WORK_IDS.includes(remix.id)) items.push({ id: 'remix', label: '改作关系', ok: true, level: 'info', ...withDetail('改自官方主题「{t_name}」（CC0）', { t_name: remix.name }) })
    else {
      const orig = await ctx.env.db.get<{ license: string; status: string; name: string }>(
        'SELECT v.license, t.status, v.name FROM themes t JOIN versions v ON v.id = t.current_version_id WHERE t.id = ?', remix.id)
      if (!orig || orig.status !== 'listed') items.push({ id: 'remix', label: '改作关系', ok: false, level: 'warning', ...withDetail('改自「{name}」（{id}），它不在主题库里。审核时请核实来源和许可。', { name: remix.name, id: remix.id }) })
      else if (!LICENSES[licenseId(orig.license) ?? 'reserved'].remix) items.push({ id: 'remix', label: '原作允许改作', ok: false, level: 'error', ...withDetail('「{name}」的作者没有允许改作。', { name: orig.name }) })
      else items.push({ id: 'remix', label: '改作关系', ok: true, level: 'info', ...withDetail('改自主题库里的「{name}」，原作允许改作', { name: orig.name }) })
    }
  }

  let isNew = true
  const version = inspection.pack?.info?.version ?? '1.0.0'
  if (themeId) {
    isNew = false
    const t = await ctx.env.db.get<{ owner_id: number; status: string }>('SELECT owner_id, status FROM themes WHERE id = ?', themeId)
    if (!t || t.owner_id !== user.id) throw new HttpError(404, 'not-found', '找不到要更新的主题，或者它不是你的。')
    if (t.status === 'removed') throw new HttpError(409, 'removed', '这个主题已被下架，不能再更新。')
    const pending = await ctx.env.db.get("SELECT 1 AS x FROM versions WHERE theme_id = ? AND status = 'pending'", themeId)
    if (pending) throw new HttpError(409, 'pending', '这个主题还有一个版本在等审核。先撤回它，再投新版本。')
    const versions = await ctx.env.db.all<{ version: string }>('SELECT version FROM versions WHERE theme_id = ?', themeId)
    const newest = versions.map(v => v.version).sort(compareVersions).pop()
    if (newest && compareVersions(version, newest) <= 0) {
      items.push({ id: 'version', label: '版本号比上一版大', ok: false, level: 'error', ...withDetail('上一版是 {previous}，这一版是 {version}。在工坊导出前把版本号改大，或用新的主题包。', { previous: newest, version }) })
    }
  }

  const ok = items.every(i => i.ok || i.level !== 'error')
  if (!ok || !inspection.pack || !inspection.summary) return json({ ok: false, checks: items }, 422)

  const id = themeId ?? 't-' + randomToken(9).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10).padEnd(10, '0')
  const packKey = `packs/${sha}.zip`
  const pictureKey = inspection.picture
    ? `media/${await sha256Hex(inspection.picture.data)}.${inspection.picture.ext}`
    : null
  const mediaKeys = [...new Set([...(pictureKey ? [pictureKey] : []), ...inspection.media.map(m => m.key)])]
  const uploadKeys = [...new Set([packKey, ...mediaKeys])]
  const leaseId = randomToken(12)
  const nowIso = iso(ctx.now)
  const leaseExpires = iso(new Date(ctx.now.getTime() + 10 * 60 * 1000))
  // Register content-hash upload leases atomically BEFORE writing shared objects to R2,
  // refusing any target key currently held by an active two-phase GC sweep lease (`sweeping_until > now`).
  const leaseWrites: Statement[] = [stmt('DELETE FROM blob_upload_leases WHERE expires_at <= ?', nowIso)]
  for (const k of uploadKeys) {
    leaseWrites.push(stmt(
      `INSERT OR REPLACE INTO blob_upload_leases (blob_key, lease_id, user_id, created_at, expires_at)
       SELECT ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM blob_gc_deferred
         WHERE blob_key = ? AND sweeping_until IS NOT NULL AND sweeping_until > ?
       )`,
      k, leaseId, user.id, nowIso, leaseExpires, k, nowIso,
    ))
  }
  await ctx.env.db.batch(leaseWrites)
  const leased = await ctx.env.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM blob_upload_leases WHERE lease_id = ?', leaseId)
  if (Number(leased?.n ?? 0) !== uploadKeys.length) {
    await ctx.env.db.run('DELETE FROM blob_upload_leases WHERE lease_id = ?', leaseId).catch(() => {})
    throw new HttpError(409, 'blob-gc-in-progress', '同名资源正在清理，请稍后重试投稿。')
  }

  const info = inspection.pack.info!
  const writes: Statement[] = []
  if (isNew) writes.push(stmt('INSERT INTO themes (id, owner_id, status, created_at) VALUES (?, ?, ?, ?)', id, user.id, 'unlisted', nowIso))
  writes.push(stmt(`INSERT INTO versions (theme_id, version, version_rank, status, name, description, tags, license, source_note, has_people, people_note, remix_of,
      pack_key, pack_sha256, pack_bytes, picture_key, summary, checks, submitted_at)
    VALUES ((SELECT t.id FROM themes t JOIN users u ON u.id=t.owner_id
      LEFT JOIN user_bans b ON b.user_id=u.id AND b.banned=1
      WHERE t.id=? AND t.owner_id=? AND t.status<>'removed' AND b.user_id IS NULL),
      ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  id, user.id, version, versionRank(version), info.name ?? id, description, JSON.stringify(tags), info.license ?? 'reserved', sourceNote, hasPeople ? 1 : 0, peopleNote,
  remix ? JSON.stringify(remix) : null, packKey, sha, data.length, pictureKey, JSON.stringify(inspection.summary), JSON.stringify(items), nowIso))
  for (const mediaKey of mediaKeys) {
    writes.push(stmt(
      'INSERT OR IGNORE INTO version_media (version_id, media_key) SELECT id, ? FROM versions WHERE theme_id = ? AND version = ?',
      mediaKey, id, version,
    ))
  }
  writes.push(auditStmt(ctx, 'submit', id, `${info.name} ${version}`))
  writes.push(directPublishStatement(id, version, sha, nowIso))
  writes.push(stmt('DELETE FROM blob_upload_leases WHERE lease_id = ?', leaseId))
  for (let i = 0; i < uploadKeys.length; i += 80) {
    const chunk = uploadKeys.slice(i, i + 80)
    writes.push(stmt(
      `DELETE FROM blob_gc_deferred WHERE (sweeping_until IS NULL OR sweeping_until <= ?) AND blob_key IN (${chunk.map(() => '?').join(', ')})`,
      nowIso, ...chunk,
    ))
  }
  const writtenKeys: string[] = []
  try {
    writtenKeys.push(packKey)
    await ctx.env.blobs.put(packKey, data, 'application/zip')
    if (inspection.picture && pictureKey) {
      writtenKeys.push(pictureKey)
      await ctx.env.blobs.put(pictureKey, inspection.picture.data, inspection.picture.mimeType)
    }
    for (const m of inspection.media) {
      writtenKeys.push(m.key)
      await ctx.env.blobs.put(m.key, m.data, m.mimeType)
    }
    await ctx.env.db.batch(writes)
  } catch (error) {
    const deferKeys = [...new Set(writtenKeys)]
    const rollbackWrites: Statement[] = [
      stmt('DELETE FROM blob_upload_leases WHERE lease_id = ?', leaseId),
      ...(deferKeys.length ? deferSharedBlobStatements(deferKeys, 'submit-rollback', nowIso) : []),
    ]
    await ctx.env.db.batch(rollbackWrites).catch(() => {})
    if (error instanceof Error) {
      // The null theme ID rolls back the batch when a deletion, ban or take-down
      // makes the submission ineligible during upload.
      if (error.message.includes('NOT NULL constraint failed: versions.theme_id')) {
        throw new HttpError(409, 'submission-stale', '投稿条件已经变化，请刷新后重试。')
      }
      if (error.message.includes('UNIQUE constraint failed: versions.theme_id, versions.version')) {
        throw new HttpError(409, 'version-exists', '这个版本号已经提交过了，请把版本号改大后重试。')
      }
      if (
        error.message.includes('UNIQUE constraint failed: versions.theme_id') ||
        error.message.includes('versions_one_pending_per_theme')
      ) {
        throw new HttpError(409, 'pending', '这个主题还有一个版本在等审核。先撤回它，再投新版本。')
      }
    }
    throw error
  }
  const submitted = await ctx.env.db.get<{ status: string }>('SELECT status FROM versions WHERE theme_id=? AND version=?', id, version)
  return json({ ok: true, themeId: id, version, status: submitted?.status ?? 'pending', checks: items }, 201)
}

const mySubmissions: Handler = async ctx => {
  const user = needUser(ctx)
  const hasPaging = ctx.url.searchParams.has('limit') || ctx.url.searchParams.has('offset')
  const page = hasPaging ? paging(ctx, 50) : null
  const themes = page
    ? await ctx.env.db.all<{ id: string; status: string; removed_reason: string | null; current_version_id: number | null }>(
      'SELECT id, status, removed_reason, current_version_id FROM themes WHERE owner_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      user.id, page.limit, page.offset)
    : await ctx.env.db.all<{ id: string; status: string; removed_reason: string | null; current_version_id: number | null }>(
      'SELECT id, status, removed_reason, current_version_id FROM themes WHERE owner_id = ? ORDER BY created_at DESC',
      user.id)
  if (!themes.length) return json({ themes: [] })

  // Constant set queries keyed by owner_id (1-3 bind params regardless of theme count) so
  // 25/100+ works always stay far inside D1's 50-query & 100-bind-parameter limits.
  const scopeFilter = page
    ? 't.id IN (SELECT id FROM themes WHERE owner_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?)'
    : 't.owner_id = ?'
  const scopeParams: SqlValue[] = page ? [user.id, page.limit, page.offset] : [user.id]

  const allVersions = await ctx.env.db.all<{
    id: number; theme_id: string; version: string; status: string; name: string
    submitted_at: string; reviewed_at: string | null; review_reason: string | null; checks: string
  }>(
    `SELECT v.id, v.theme_id, v.version, v.status, v.name, v.submitted_at, v.reviewed_at, v.review_reason, v.checks
     FROM versions v JOIN themes t ON t.id = v.theme_id
     WHERE ${scopeFilter}
     ORDER BY v.id DESC`,
    ...scopeParams,
  )
  const latestRows = await ctx.env.db.all<EntryRow>(
    entrySql(`WHERE ${scopeFilter}`, { join: 'v.id = (SELECT MAX(v2.id) FROM versions v2 WHERE v2.theme_id = t.id)' }),
    ...scopeParams,
  )

  const versionsByTheme = new Map<string, typeof allVersions>()
  for (const v of allVersions) {
    let list = versionsByTheme.get(v.theme_id)
    if (!list) { list = []; versionsByTheme.set(v.theme_id, list) }
    list.push(v)
  }
  const previewByTheme = new Map<string, ReturnType<typeof entry>>()
  for (const row of latestRows) previewByTheme.set(row.theme_id, entry(row))

  const out = themes.map(t => {
    const versions = versionsByTheme.get(t.id) ?? []
    return {
      id: t.id, status: t.status, removedReason: t.removed_reason, listedVersionId: t.current_version_id,
      preview: previewByTheme.get(t.id) ?? null,
      versions: versions.map(v => ({
        id: v.id, version: v.version, status: v.status, name: v.name,
        submittedAt: v.submitted_at, reviewedAt: v.reviewed_at, reason: v.review_reason, checks: JSON.parse(v.checks),
      })),
    }
  })
  return json({ themes: out })
}

function positiveIntParam(raw: string, code = 'bad-id', message = '编号有误。'): number {
  const n = Number(raw)
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(n)) throw new HttpError(400, code, message)
  return n
}

const withdraw: Handler = async ctx => {
  const user = needUser(ctx)
  const id = positiveIntParam(ctx.params.id, 'bad-id', '投稿编号有误。')
  const v = await ctx.env.db.get<{ theme_id: string; status: string; owner_id: number }>(
    'SELECT v.theme_id, v.status, t.owner_id FROM versions v JOIN themes t ON t.id = v.theme_id WHERE v.id = ?', id)
  if (!v || v.owner_id !== user.id) throw new HttpError(404, 'not-found', '找不到这个投稿。')
  if (v.status !== 'pending') throw new HttpError(409, 'not-pending', '只有等待审核的版本可以撤回。')
  const res = await ctx.env.db.run(
    "UPDATE versions SET status = 'withdrawn' WHERE id = ? AND status = 'pending' AND EXISTS (SELECT 1 FROM themes WHERE id = versions.theme_id AND owner_id = ?)",
    id, user.id,
  )
  if (res.changes !== 1) throw new HttpError(409, 'not-pending', '只有等待审核的版本可以撤回。')
  const a = auditStmt(ctx, 'withdraw', v.theme_id, String(id))
  await ctx.env.db.run(a.sql, ...a.params)
  return json({ ok: true })
}

const exportMyData: Handler = async ctx => {
  const user = needUser(ctx)
  if (ctx.request.method === 'HEAD') {
    return headResponse('application/json; charset=utf-8', {
      'cache-control': 'no-store',
      'content-disposition': 'attachment; filename="cc-haha-skin-my-data.json"',
    })
  }
  await limit(ctx, `export:${user.id}`, 10, '今天导出个人数据次数太多了，明天再试。')
  const db = ctx.env.db
  const profile = await db.get<{ nickname: string; bio: string; updated_at: string }>(
    'SELECT nickname, bio, updated_at FROM content_profiles WHERE user_id = ?', user.id)
  const authProviders = await db.all<{ provider: string; provider_login: string; created_at: string; last_login_at: string }>(
    'SELECT provider, provider_login, created_at, last_login_at FROM auth_identities WHERE user_id = ? ORDER BY created_at ASC', user.id)
  const themes = await db.all<{ id: string; status: string; current_version_id: number | null; removed_reason: string | null; removed_at: string | null; created_at: string }>(
    'SELECT id, status, current_version_id, removed_reason, removed_at, created_at FROM themes WHERE owner_id = ? ORDER BY created_at DESC', user.id)
  const versions = await db.all<{
    id: number; theme_id: string; version: string; status: string; name: string; description: string; tags: string
    license: string; source_note: string; has_people: number; people_note: string; remix_of: string | null
    pack_sha256: string; pack_bytes: number; submitted_at: string; reviewed_at: string | null; review_reason: string | null
  }>(
    `SELECT v.id, v.theme_id, v.version, v.status, v.name, v.description, v.tags, v.license, v.source_note,
            v.has_people, v.people_note, v.remix_of, v.pack_sha256, v.pack_bytes, v.submitted_at, v.reviewed_at, v.review_reason
     FROM versions v JOIN themes t ON t.id = v.theme_id WHERE t.owner_id = ? ORDER BY v.id DESC`,
    user.id,
  )
  const favorites = await db.all<{ theme_id: string; created_at: string }>(
    'SELECT theme_id, created_at FROM favorites WHERE user_id = ? ORDER BY created_at DESC', user.id)
  const likes = await db.all<{ work_id: string; first_liked_at: string; active: number }>(
    'SELECT work_id, first_liked_at, active FROM metric_likes WHERE user_id = ? ORDER BY first_liked_at DESC', user.id)
  const collections = await db.all<{ id: string; title: string; description: string; visibility: string; created_at: string; updated_at: string }>(
    'SELECT id, title, description, visibility, created_at, updated_at FROM content_collections WHERE owner_id = ? ORDER BY created_at DESC', user.id)
  const collectionItems = await db.all<{ collection_id: string; work_id: string; created_at: string }>(
    `SELECT i.collection_id, i.work_id, i.created_at
     FROM content_collection_items i JOIN content_collections c ON c.id = i.collection_id
     WHERE c.owner_id = ? ORDER BY i.created_at ASC`,
    user.id,
  )
  const comments = await db.all<{ id: string; work_id: string; body: string; status: string; created_at: string; updated_at: string }>(
    'SELECT id, work_id, body, status, created_at, updated_at FROM content_comments WHERE user_id = ? ORDER BY created_at DESC', user.id)
  const following = await db.all<{ user_id: number; login: string | null; created_at: string }>(
    'SELECT f.followed_id AS user_id, u.login, f.created_at FROM content_follows f LEFT JOIN users u ON u.id = f.followed_id WHERE f.follower_id = ? ORDER BY f.created_at DESC', user.id)
  const followers = await db.all<{ user_id: number; login: string | null; created_at: string }>(
    'SELECT f.follower_id AS user_id, u.login, f.created_at FROM content_follows f LEFT JOIN users u ON u.id = f.follower_id WHERE f.followed_id = ? ORDER BY f.created_at DESC', user.id)
  const themeReports = await db.all<{
    id: number; theme_id: string; reason: string; detail: string; status: string
    created_at: string; resolved_at: string | null; theme_status: string | null; removed_reason: string | null
  }>(
    `SELECT r.id, r.theme_id, r.reason, r.detail, r.status, r.created_at, r.resolved_at,
            t.status AS theme_status, t.removed_reason
     FROM reports r
     LEFT JOIN themes t ON t.id = r.theme_id
     WHERE r.reporter_id = ?
     ORDER BY r.created_at DESC`,
    user.id,
  )
  const commentReports = await db.all<{
    id: string; comment_id: string; reason: string; detail: string; status: string
    created_at: string; resolved_at: string | null
  }>(
    'SELECT id, comment_id, reason, detail, status, created_at, resolved_at FROM content_comment_reports WHERE reporter_id = ? ORDER BY created_at DESC',
    user.id,
  )
  const userNotifications = await db.all<{ id: string; comment_id: string; work_id: string | null; created_at: string; read_at: string | null }>(
    `SELECT n.id, n.comment_id, c.work_id, n.created_at, n.read_at
     FROM content_notifications n LEFT JOIN content_comments c ON c.id = n.comment_id
     WHERE n.recipient_id = ? ORDER BY n.created_at DESC`,
    user.id,
  )
  const aiJobs = await db.all<{
    id: string; asset_type: string; status: string; provider: string; model: string
    mime_type: string | null; width: number | null; height: number | null
    error_code: string | null; error_message: string | null; created_at: string; updated_at: string
  }>(
    `SELECT id, asset_type, status, provider, model, mime_type, width, height, error_code, error_message, created_at, updated_at
     FROM ai_image_jobs WHERE user_id = ? ORDER BY created_at DESC`,
    user.id,
  )

  const itemsByCollection = new Map<string, Array<{ workId: string; addedAt: string }>>()
  for (const item of collectionItems) {
    let list = itemsByCollection.get(item.collection_id)
    if (!list) { list = []; itemsByCollection.set(item.collection_id, list) }
    list.push({ workId: item.work_id, addedAt: item.created_at })
  }

  return json({
    exportedAt: iso(ctx.now),
    account: {
      id: user.id,
      login: user.login,
      name: user.name,
      avatarUrl: user.avatar_url,
      role: user.role,
      createdAt: user.created_at,
      profile: profile ? { nickname: profile.nickname, bio: profile.bio, updatedAt: profile.updated_at } : null,
    },
    authProviders: authProviders.map(p => ({
      provider: p.provider,
      providerLogin: p.provider_login,
      createdAt: p.created_at,
      lastLoginAt: p.last_login_at,
    })),
    themes: themes.map(t => ({
      id: t.id,
      status: t.status,
      currentVersionId: t.current_version_id,
      removedReason: t.removed_reason,
      removedAt: t.removed_at,
      createdAt: t.created_at,
    })),
    versions: versions.map(v => ({
      id: v.id,
      themeId: v.theme_id,
      version: v.version,
      status: v.status,
      name: v.name,
      description: v.description,
      tags: JSON.parse(v.tags || '[]'),
      license: v.license,
      sourceNote: v.source_note,
      hasPeople: Boolean(v.has_people),
      peopleNote: v.people_note,
      remixOf: v.remix_of ? JSON.parse(v.remix_of) : null,
      packSha256: v.pack_sha256,
      packBytes: v.pack_bytes,
      submittedAt: v.submitted_at,
      reviewedAt: v.reviewed_at,
      reviewReason: v.review_reason,
    })),
    favorites: favorites.map(f => ({ themeId: f.theme_id, createdAt: f.created_at })),
    likes: likes.map(l => ({ workId: l.work_id, firstLikedAt: l.first_liked_at, active: Boolean(l.active) })),
    collections: collections.map(c => ({
      id: c.id,
      title: c.title,
      description: c.description,
      visibility: c.visibility,
      items: itemsByCollection.get(c.id) ?? [],
      createdAt: c.created_at,
      updatedAt: c.updated_at,
    })),
    comments: comments.map(c => ({
      id: c.id,
      workId: c.work_id,
      body: c.body,
      status: c.status,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
    })),
    follows: {
      following: following.map(f => ({ userId: f.user_id, login: f.login, createdAt: f.created_at })),
      followers: followers.map(f => ({ userId: f.user_id, login: f.login, createdAt: f.created_at })),
    },
    reports: {
      themes: themeReports.map(r => ({
        id: r.id,
        themeId: r.theme_id,
        reason: r.reason,
        detail: r.detail,
        status: r.status,
        createdAt: r.created_at,
        resolvedAt: r.resolved_at,
        resolution: r.status === 'resolved' && r.theme_status === 'removed' ? r.removed_reason : null,
      })),
      comments: commentReports.map(r => ({
        id: r.id,
        commentId: r.comment_id,
        reason: r.reason,
        detail: r.detail,
        status: r.status,
        createdAt: r.created_at,
        resolvedAt: r.resolved_at,
        resolution: null,
      })),
    },
    notifications: userNotifications.map(n => ({
      id: n.id,
      commentId: n.comment_id,
      workId: n.work_id,
      createdAt: n.created_at,
      readAt: n.read_at,
    })),
    aiJobs: aiJobs.map(j => ({
      id: j.id,
      assetType: j.asset_type,
      status: j.status,
      provider: j.provider,
      model: j.model,
      mimeType: j.mime_type,
      width: j.width,
      height: j.height,
      errorCode: j.error_code,
      errorMessage: j.error_message,
      createdAt: j.created_at,
      updatedAt: j.updated_at,
    })),
  }, 200, {
    'cache-control': 'no-store',
    'content-disposition': 'attachment; filename="cc-haha-skin-my-data.json"',
  })
}

const myFavorites: Handler = async ctx => {
  const user = needUser(ctx)
  const rows = await ctx.env.db.all<EntryRow>(entrySql("JOIN favorites f2 ON f2.theme_id = t.id WHERE f2.user_id = ? AND t.status = 'listed' ORDER BY f2.created_at DESC"), user.id)
  const ids = await ctx.env.db.all<{ theme_id: string; has_theme: number }>(
    `SELECT f.theme_id, CASE WHEN t.id IS NOT NULL THEN 1 ELSE 0 END AS has_theme
     FROM favorites f LEFT JOIN themes t ON t.id = f.theme_id
     WHERE f.user_id = ? ORDER BY f.created_at DESC, f.theme_id ASC`,
    user.id,
  )
  const community = new Set(rows.map(row => row.theme_id))
  const workIds: string[] = []
  for (const row of ids) {
    if (community.has(row.theme_id)) workIds.push(row.theme_id)
    else if (OFFICIAL_WORK_IDS.includes(row.theme_id) && !row.has_theme) workIds.push(row.theme_id)
  }
  return json({ themes: rows.map(entry), workIds })
}

/** Delete the account and everything it published. Copies people already downloaded stay theirs. */
const deleteMe: Handler = async ctx => {
  const body = await readJson(ctx.request)
  if (!ctx.user) {
    // Allow idempotent recovery when remote Firebase deletion already succeeded but the previous
    // local D1 transaction failed (so Firebase lookup can no longer verify the session).
    const pendingUser = await ctx.auth.pendingDeletionSessionUser(ctx.request, ctx.info)
    if (!pendingUser) throw new HttpError(401, 'login-required', '请先登录。')
    if (body.confirm !== pendingUser.login) throw new HttpError(400, 'confirm', `请输入你的用户名 ${pendingUser.login} 确认删除。`)
    const clearOAuth = await ctx.auth.cancelPending(ctx.request)
    const recovered = await resumePendingAccountDeletion(ctx.env, pendingUser.id, iso(ctx.now))
    return withCookies(
      json({ ok: true, recovered: recovered.recovered, deletedThemes: recovered.deletedThemes }),
      [clearOAuth, setCookie('hs_session', '', { maxAge: 0, secure: ctx.secure })],
    )
  }
  const user = ctx.user
  if (body.confirm !== user.login) throw new HttpError(400, 'confirm', `请输入你的用户名 ${user.login} 确认删除。`)
  // Preflight asset read before any remote Firebase mutation.
  let assets = await readAccountAssets(ctx.env.db, user.id)
  const clearOAuth = await ctx.auth.cancelPending(ctx.request)
  const nowIso = iso(ctx.now)
  let remoteDeletedUid: string | null = null
  let remoteProgressRecorded = false
  if (user.auth_email_uid) {
    // Verify fresh credentials first, persist confirmed deletion progress (without any password)
    // BEFORE removing the remote Firebase identity, then complete local D1 cleanup idempotently.
    const reauth = await ctx.auth.reauthEmailForDeletion(ctx.request, user, body.password, ctx.info.clientIp, ctx.info)
    if (reauth) {
      await recordAccountDeletionProgress(ctx.env.db, user.id, reauth.uid, 'confirmed', nowIso)
      try {
        await ctx.auth.deleteEmailIdentity(reauth.idToken)
      } catch (error) {
        await clearConfirmedAccountDeletion(ctx.env.db, user.id).catch(() => {})
        throw error
      }
      remoteDeletedUid = reauth.uid
      remoteProgressRecorded = await persistRemoteDeletionProgress(ctx.env.db, user.id, reauth.uid, nowIso)
    }
  }
  try {
    if (remoteDeletedUid) {
      // Re-read assets AFTER remote Firebase deletion so deletedThemes reflects any mid-flight
      // uploads (deleteLocalAccount also captures all R2 keys atomically via SQL inside its batch).
      assets = await readAccountAssets(ctx.env.db, user.id).catch(() => assets)
    }
    await deleteLocalAccount(ctx.env, user.id, nowIso, assets)
  } catch (error) {
    if (remoteDeletedUid && !remoteProgressRecorded) {
      await persistRemoteDeletionProgress(ctx.env.db, user.id, remoteDeletedUid, nowIso)
    }
    throw error
  }
  return withCookies(json({ ok: true, deletedThemes: assets.themes }), [clearOAuth, setCookie('hs_session', '', { maxAge: 0, secure: ctx.secure })])
}

const adminDeleteUser: Handler = async ctx => {
  const actor = needAdmin(ctx)
  const rawId = ctx.params.id
  const id = Number(rawId)
  if (!/^[1-9][0-9]*$/.test(rawId) || !Number.isSafeInteger(id)) throw new HttpError(400, 'user-admin-input', '用户编号有误。')
  const body = await readJson(ctx.request)
  if (Object.keys(body).some(key => key !== 'confirm' && key !== 'reason')) throw new HttpError(400, 'user-admin-input', '用户管理请求格式有误。')
  if (body.confirm !== rawId) throw new HttpError(400, 'confirm', '请输入完整的用户编号确认删除。')
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (reason.length < 2 || reason.length > 500) throw new HttpError(400, 'need-reason', '请填写 2 至 500 字的原因。')

  const { db } = ctx.env
  const readTarget = async () => {
    const user = await readAccountForDeletion(db, id)
    if (!user) throw new HttpError(404, 'not-found', '找不到这个用户。')
    if (id === actor.id || isAdmin(ctx, user)) throw new HttpError(403, 'protected-user', '不能对自己或其他管理员执行此操作。')
    return user
  }
  const target = await readTarget()
  const assets = await readAccountAssets(db, id)
  if (!await deleteLocalAccount(ctx.env, id, iso(ctx.now), assets, { actor, target, reason })) {
    await readTarget()
    if (!isAdmin(ctx, await readAccountForDeletion(db, actor.id))) throw new HttpError(403, 'admin-only', '只有审核员能做这件事。')
    throw new HttpError(409, 'user-changed', '用户信息已经变化，请刷新后重试。')
  }
  return json({ ok: true, deletedThemes: assets.themes })
}

/* ── handlers: review ──────────────────────────────────────────────── */

const aiReviewBundle: Handler = async ctx => {
  const user = needAdmin(ctx)
  return json(await createAiReviewService({ db: ctx.env.db, now: () => ctx.now }).bundle({ id: user.id, admin: true }, paging(ctx)))
}

const aiReviewAdvice: Handler = async ctx => {
  const user = needAdmin(ctx)
  const body = await readJson(ctx.request, 64 * 1024)
  return json(await createAiReviewService({ db: ctx.env.db, now: () => ctx.now }).saveAdvice({ id: user.id, admin: true }, body))
}

const queue: Handler = async ctx => {
  needAdmin(ctx)
  const rows = await ctx.env.db.all<EntryRow & { source_note: string; has_people: number; people_note: string; checks: string; theme_current: number | null }>(
    entrySql("WHERE v.status = 'pending' ORDER BY v.submitted_at ASC LIMIT 100", {
      join: 'v.theme_id = t.id',
      extra: 'v.source_note, v.has_people, v.people_note, v.checks, t.current_version_id AS theme_current',
    }))
  const prevIds = [...new Set(rows.filter(r => r.theme_current).map(r => r.theme_id))]
  const prevByTheme = new Map<string, ReturnType<typeof entry>>()
  for (let i = 0; i < prevIds.length; i += 80) {
    const chunk = prevIds.slice(i, i + 80)
    const prevRows = await ctx.env.db.all<EntryRow>(
      entrySql(`WHERE t.id IN (${chunk.map(() => '?').join(', ')})`),
      ...chunk,
    )
    for (const p of prevRows) prevByTheme.set(p.theme_id, entry(p))
  }
  const out = rows.map(r => ({
    versionId: r.version_id,
    submittedAt: r.submitted_at,
    entry: entry(r),
    sourceNote: r.source_note,
    hasPeople: !!r.has_people,
    peopleNote: r.people_note,
    checks: JSON.parse(r.checks),
    previous: r.theme_current ? (prevByTheme.get(r.theme_id) ?? null) : null,
  }))
  return json({ queue: out })
}

const decide: Handler = async ctx => {
  needAdmin(ctx)
  const body = await readJson(ctx.request)
  const decision = body.decision
  const reason = text(body.reason, 500)
  const id = positiveIntParam(ctx.params.id, 'bad-id', '投稿编号有误。')
  if (decision !== 'approve' && decision !== 'reject') throw new HttpError(400, 'bad-decision', '只能“通过”或“驳回”。')
  if (decision === 'reject' && reason.length < 2) throw new HttpError(400, 'need-reason', '驳回时请写明原因，作者会看到。')
  if (decision === 'approve') {
    const row = await ctx.env.db.get<{
      id: number; status: string; version: string; current_version_id: number | null; current_version: string | null
    }>(
      `SELECT v.id, v.status, v.version, t.current_version_id, cv.version AS current_version
       FROM versions v
       JOIN themes t ON t.id = v.theme_id
       LEFT JOIN versions cv ON cv.id = t.current_version_id
       WHERE v.id = ?`,
      id,
    )
    if (!row) throw new HttpError(404, 'not-found', '找不到这个投稿。')
    if (row.status !== 'pending') throw new HttpError(409, 'decided', '这个投稿已经处理过了。')
    if (row.current_version && (compareVersions(row.version, row.current_version) <= 0 || (row.current_version_id !== null && row.id < row.current_version_id))) {
      throw new HttpError(409, 'version-superseded', '当前公开版本已更新，不能将公开版本倒退。请驳回该旧待审版本。')
    }
  }
  const changed = await ctx.env.db.run("UPDATE versions SET status = ?, reviewed_at = ?, reviewer_id = ?, review_reason = ? WHERE id = ? AND status = 'pending'",
    decision === 'approve' ? 'approved' : 'rejected', iso(ctx.now), ctx.user!.id, reason || null, id)
  if (changed.changes !== 1) {
    const exists = await ctx.env.db.get('SELECT id FROM versions WHERE id = ?', id)
    if (!exists) throw new HttpError(404, 'not-found', '找不到这个投稿。')
    throw new HttpError(409, 'decided', '这个投稿已经处理过了。')
  }
  return json({ ok: true })
}

const listReports: Handler = async ctx => {
  needAdmin(ctx)
  const status = ctx.url.searchParams.get('status') === 'all' ? null : 'open'
  const rows = await ctx.env.db.all<{ id: number; theme_id: string; reason: string; detail: string; status: string; created_at: string; resolution: string | null; reporter: string; name: string | null; theme_status: string | null }>(
    `SELECT r.id, r.theme_id, r.reason, r.detail, r.status, r.created_at, r.resolution, u.login AS reporter, v.name, t.status AS theme_status
     FROM reports r JOIN users u ON u.id = r.reporter_id LEFT JOIN themes t ON t.id = r.theme_id LEFT JOIN versions v ON v.id = t.current_version_id
     ${status ? 'WHERE r.status = ?' : ''} ORDER BY r.created_at DESC LIMIT 200`, ...(status ? [status] : []))
  return json({ reports: rows.map(r => ({ id: r.id, themeId: r.theme_id, themeName: r.name, themeStatus: r.theme_status, reason: r.reason, reasonLabel: Object.hasOwn(REPORT_REASONS, r.reason) ? REPORT_REASONS[r.reason] : r.reason, detail: r.detail, status: r.status, createdAt: r.created_at, resolution: r.resolution, reporter: r.reporter })) })
}

async function removeTheme(ctx: Ctx, id: string, reason: string, extra: Statement[] = []) {
  const t = await ctx.env.db.get<{ status: string }>('SELECT status FROM themes WHERE id = ?', id)
  if (!t) throw new HttpError(404, 'not-found', '找不到这个主题。')
  if (t.status === 'removed') throw new HttpError(409, 'already-removed', '这个主题已经下架了。')
  if (reason.length < 2) throw new HttpError(400, 'need-reason', '下架时请写明原因，会显示在主题页上。')
  const at = iso(ctx.now)
  await ctx.env.db.batch([
    stmt(
      "INSERT INTO audit (at, actor_id, actor_login, action, target, detail) SELECT ?, ?, ?, 'remove', ?, ? WHERE EXISTS (SELECT 1 FROM themes WHERE id = ? AND status <> 'removed')",
      at, ctx.user?.id ?? null, ctx.user?.login ?? null, id, reason.slice(0, 500), id,
    ),
    stmt("UPDATE themes SET status = 'removed', removed_reason = ?, removed_at = ? WHERE id = ? AND status <> 'removed'", reason, at, id),
    ...extra,
  ])
  const after = await ctx.env.db.get<{ status: string; removed_reason: string | null; removed_at: string | null }>('SELECT status, removed_reason, removed_at FROM themes WHERE id = ?', id)
  if (!after || after.status !== 'removed' || after.removed_at !== at || after.removed_reason !== reason) {
    throw new HttpError(409, 'already-removed', '这个主题已经下架了。')
  }
}

const resolveReport: Handler = async ctx => {
  needAdmin(ctx)
  const body = await readJson(ctx.request)
  const id = positiveIntParam(ctx.params.id, 'bad-id', '举报编号有误。')
  const r = await ctx.env.db.get<{ theme_id: string; status: string }>('SELECT theme_id, status FROM reports WHERE id = ?', id)
  if (!r) throw new HttpError(404, 'not-found', '找不到这条举报。')
  if (r.status !== 'open') throw new HttpError(409, 'resolved', '这条举报已经处理过了。')
  const note = text(body.note, 500)
  const at = iso(ctx.now)
  if (body.action === 'remove') {
    const t = await ctx.env.db.get('SELECT 1 AS x FROM themes WHERE id = ?', r.theme_id)
    if (!t) throw new HttpError(404, 'not-found', '找不到这个主题。')
    if (note.length < 2) throw new HttpError(400, 'need-reason', '下架时请写明原因，会显示在主题页上。')
    await ctx.env.db.batch([
      stmt(
        "UPDATE themes SET status = 'removed', removed_reason = ?, removed_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM reports WHERE id = ? AND status = 'open')",
        note, at, r.theme_id, id,
      ),
      stmt(
        "INSERT INTO audit (at, actor_id, actor_login, action, target, detail) SELECT ?, ?, ?, 'remove', ?, ? WHERE EXISTS (SELECT 1 FROM reports WHERE id = ? AND status = 'open')",
        at, ctx.user?.id ?? null, ctx.user?.login ?? null, r.theme_id, note.slice(0, 500), id,
      ),
      stmt(
        "UPDATE reports SET status = 'resolved', resolved_at = ?, resolver_id = ?, resolution = ? WHERE theme_id = ? AND status = 'open' AND EXISTS (SELECT 1 FROM reports WHERE id = ? AND status = 'open')",
        at, ctx.user!.id, note || null, r.theme_id, id,
      ),
    ])
    const after = await ctx.env.db.get<{ status: string; resolved_at: string | null; resolver_id: number | null; resolution: string | null }>('SELECT status, resolved_at, resolver_id, resolution FROM reports WHERE id = ?', id)
    if (!after || after.status !== 'resolved' || after.resolved_at !== at || after.resolver_id !== ctx.user!.id || (after.resolution ?? '') !== note) {
      throw new HttpError(409, 'resolved', '这条举报已经处理过了。')
    }
  } else if (body.action === 'dismiss') {
    await ctx.env.db.batch([
      stmt(
        "INSERT INTO audit (at, actor_id, actor_login, action, target, detail) SELECT ?, ?, ?, 'report-dismiss', ?, ? WHERE EXISTS (SELECT 1 FROM reports WHERE id = ? AND status = 'open')",
        at, ctx.user?.id ?? null, ctx.user?.login ?? null, r.theme_id, note.slice(0, 500), id,
      ),
      stmt("UPDATE reports SET status = 'dismissed', resolved_at = ?, resolver_id = ?, resolution = ? WHERE id = ? AND status = 'open'", at, ctx.user!.id, note || null, id),
    ])
    const after = await ctx.env.db.get<{ status: string; resolved_at: string | null; resolver_id: number | null; resolution: string | null }>('SELECT status, resolved_at, resolver_id, resolution FROM reports WHERE id = ?', id)
    if (!after || after.status !== 'dismissed' || after.resolved_at !== at || after.resolver_id !== ctx.user!.id || (after.resolution ?? '') !== note) {
      throw new HttpError(409, 'resolved', '这条举报已经处理过了。')
    }
  } else throw new HttpError(400, 'bad-action', '只能“下架”或“驳回举报”。')
  return json({ ok: true })
}

const adminRemove: Handler = async ctx => {
  needAdmin(ctx)
  const body = await readJson(ctx.request)
  await removeTheme(ctx, ctx.params.id, text(body.reason, 500))
  return json({ ok: true })
}

const adminRestore: Handler = async ctx => {
  needAdmin(ctx)
  const body = await readJson(ctx.request)
  const reason = text(body.reason, 500)
  const t = await ctx.env.db.get<{ status: string }>('SELECT status FROM themes WHERE id = ?', ctx.params.id)
  if (!t) throw new HttpError(404, 'not-found', '找不到这个主题。')
  if (t.status !== 'removed') throw new HttpError(409, 'not-removed', '这个主题不是下架状态。')
  const at = iso(ctx.now)
  await ctx.env.db.batch([
    stmt(
      "INSERT INTO audit (at, actor_id, actor_login, action, target, detail) SELECT ?, ?, ?, 'restore', ?, ? WHERE EXISTS (SELECT 1 FROM themes WHERE id = ? AND status = 'removed')",
      at, ctx.user?.id ?? null, ctx.user?.login ?? null, ctx.params.id, reason, ctx.params.id,
    ),
    stmt("UPDATE themes SET status = CASE WHEN current_version_id IS NULL THEN 'unlisted' ELSE 'listed' END, removed_reason = NULL, removed_at = NULL WHERE id = ? AND status = 'removed'", ctx.params.id),
  ])
  return json({ ok: true })
}

const adminUsers: Handler = async ctx => json(await userAdmin(ctx).list(needAdmin(ctx), {
  q: ctx.url.searchParams.get('q') ?? undefined, status: ctx.url.searchParams.get('status') ?? undefined,
  limit: ctx.url.searchParams.get('limit') ?? undefined, offset: ctx.url.searchParams.get('offset') ?? undefined,
}))
const adminBanUser: Handler = async ctx => json(await userAdmin(ctx).ban(needAdmin(ctx), ctx.params.id, await readJson(ctx.request)))
const adminUnbanUser: Handler = async ctx => json(await userAdmin(ctx).unban(needAdmin(ctx), ctx.params.id, await readJson(ctx.request)))
const adminRevokeSessions: Handler = async ctx => json(await userAdmin(ctx).revokeSessions(needAdmin(ctx), ctx.params.id, await readJson(ctx.request)))

const adminGetSettings: Handler = async ctx => {
  needAdmin(ctx)
  return json({ reviewRequired: await readReviewRequired(ctx.env.db) })
}

const adminUpdateSettings: Handler = async ctx => {
  const admin = needAdmin(ctx)
  return json({ reviewRequired: await setReviewRequired(ctx.env.db, admin, await readJson(ctx.request), iso(ctx.now)) })
}

const auditLog: Handler = async ctx => {
  needAdmin(ctx)
  const rows = await ctx.env.db.all<{ at: string; actor_login: string | null; action: string; target: string; detail: string }>(
    `SELECT at, actor_login, action, target, detail FROM (
       SELECT at, actor_login, action, target, detail, id AS sort_id, 1 AS sort_src FROM audit
       UNION ALL
       SELECT ca.at, COALESCE(u.login, '#' || CAST(ca.actor_id AS TEXT)) AS actor_login, ca.action, ca.target, ca.detail, ca.id AS sort_id, 2 AS sort_src
       FROM content_audit ca LEFT JOIN users u ON u.id = ca.actor_id
     ) ORDER BY at DESC, sort_src DESC, sort_id DESC LIMIT 200`,
  )
  return json({ audit: rows })
}

/* ── handlers: in-site AI background generation (default OFF) ──────── */

const aiGen = (ctx: Ctx) => createAiGenerateService({
  db: ctx.env.db,
  blobs: ctx.env.blobs,
  config: ctx.env.config.aiImage,
  fetchImpl: ctx.env.fetch,
  now: () => ctx.now,
  allowLocalHttp: !!ctx.env.config.allowLocalAiHttp,
  secret: ctx.env.config.secret,
})

const createAiJob: Handler = async ctx => {
  const svc = aiGen(ctx)
  const res = await svc.createJob(ctx.user, isAdmin(ctx), await readJson(ctx.request, 8 * 1024))
  const quota = await svc.getQuota(ctx.user, isAdmin(ctx)).catch(() => null)
  return json({ job: res.job, ...(quota ? { quota } : {}) }, res.status)
}

const getAiQuota: Handler = async ctx => json({ quota: await aiGen(ctx).getQuota(ctx.user, isAdmin(ctx)) })

const getAiJob: Handler = async ctx => {
  const user = needUser(ctx)
  await limit(ctx, `ai-poll:${user.id}:${iso(ctx.now).slice(0, 16)}`, 30, '查询生图状态过于频繁，请稍后再试。')
  return json({ job: await aiGen(ctx).getJob(user, ctx.params.id) })
}

const getAiJobImage: Handler = async ctx => {
  if (ctx.request.method === 'HEAD') {
    const user = needUser(ctx)
    const job = await ctx.env.db.get<{ user_id: number; status: string; image_key: string | null; mime_type: string | null }>(
      'SELECT user_id, status, image_key, mime_type FROM ai_image_jobs WHERE id = ?',
      ctx.params.id,
    )
    if (!job) throw new HttpError(404, 'not-found', '找不到这个生图任务。')
    if (job.user_id !== user.id) throw new HttpError(403, 'forbidden', '只能查看自己的生图任务。')
    if (job.status !== 'succeeded' || !job.image_key) {
      throw new HttpError(404, 'not-ready', '这张图片还没准备好或已清理。')
    }
    const blobs = ctx.env.blobs as BlobsWithOptionalHead
    if (typeof blobs.head === 'function') {
      const meta = await blobs.head(job.image_key)
      if (!meta) throw new HttpError(404, 'not-found', '找不到这张生成图片。')
      return headResponse(meta.contentType || job.mime_type || 'application/octet-stream', {
        ...(typeof meta.size === 'number' ? { 'content-length': String(meta.size) } : {}),
        'cache-control': 'private, no-store',
      })
    }
    const img = await ctx.env.blobs.get(job.image_key)
    if (!img) throw new HttpError(404, 'not-found', '找不到这张生成图片。')
    return headResponse(img.contentType, { 'content-length': String(img.data.length), 'cache-control': 'private, no-store' })
  }
  const img = await aiGen(ctx).getJobImage(ctx.user, ctx.params.id)
  return bytes(img.data, img.contentType, { 'cache-control': 'private, no-store' })
}

/* ── routing ───────────────────────────────────────────────────────── */

const ROUTES: Array<[string, string, Handler]> = [
  ['GET', '/api/admin/ai-review-bundle', aiReviewBundle],
  ['POST', '/api/admin/ai-review-advice', aiReviewAdvice],
  ['POST', '/api/ai/jobs', createAiJob],
  ['GET', '/api/ai/quota', getAiQuota],
  ['GET', '/api/ai/jobs/:id', getAiJob],
  ['GET', '/api/ai/jobs/:id/image', getAiJobImage],
  ['GET', '/api/health', health],
  ['GET', '/api/me', me],
  ['POST', '/api/auth/dev', devLogin],
  ['POST', '/api/auth/email/:action', emailAuth],
  ['GET', '/api/auth/:provider', oauthStart],
  ['GET', '/api/auth/:provider/callback', oauthCallback],
  ['POST', '/api/auth/logout', logout],
  ['GET', '/api/themes', listThemes],
  ['GET', '/api/rankings', rankings],
  ['GET', '/api/themes/:id', getTheme],
  ['GET', '/api/themes/:id/stats', workStats],
  ['PUT', '/api/themes/:id/like', like(true)],
  ['DELETE', '/api/themes/:id/like', like(false)],
  ['POST', '/api/themes/:id/view', recordView],
  ['POST', '/api/themes/:id/download', recordOfficialDownload],
  ['GET', '/api/themes/:id/comments', listComments],
  ['POST', '/api/themes/:id/comments', createComment],
  ['DELETE', '/api/comments/:id', deleteComment],
  ['POST', '/api/comments/:id/reports', reportComment],
  ['GET', '/api/themes/:id/versions/:version/pack', downloadPack],
  ['PUT', '/api/themes/:id/favorite', favorite(true)],
  ['DELETE', '/api/themes/:id/favorite', favorite(false)],
  ['POST', '/api/themes/:id/reports', report],
  ['GET', '/api/media/:key', media],
  ['GET', '/api/users/:login', getUser],
  ['GET', '/api/profiles/:id', getProfile],
  ['PATCH', '/api/me/profile', updateProfile],
  ['PUT', '/api/profiles/:id/follow', follow(true)],
  ['DELETE', '/api/profiles/:id/follow', follow(false)],
  ['GET', '/api/profiles/:id/followers', follows('followers')],
  ['GET', '/api/profiles/:id/following', follows('following')],
  ['GET', '/api/collections', listCollections],
  ['POST', '/api/collections', createCollection],
  ['GET', '/api/collections/:id', getCollection],
  ['PATCH', '/api/collections/:id', updateCollection],
  ['DELETE', '/api/collections/:id', deleteCollection],
  ['PUT', '/api/collections/:id/items/:workId', collectionItem(true)],
  ['DELETE', '/api/collections/:id/items/:workId', collectionItem(false)],
  ['GET', '/api/me/notifications', notifications],
  ['PUT', '/api/me/notifications/:id/read', readNotification],
  ['POST', '/api/submissions', submit],
  ['GET', '/api/me/submissions', mySubmissions],
  ['POST', '/api/me/versions/:id/withdraw', withdraw],
  ['GET', '/api/me/favorites', myFavorites],
  ['GET', '/api/me/export', exportMyData],
  ['DELETE', '/api/me', deleteMe],
  ['GET', '/api/admin/queue', queue],
  ['POST', '/api/admin/versions/:id/decision', decide],
  ['GET', '/api/admin/reports', listReports],
  ['GET', '/api/admin/comment-reports', commentReports],
  ['POST', '/api/admin/comment-reports/:id/resolve', resolveCommentReport],
  ['POST', '/api/admin/reports/:id/resolve', resolveReport],
  ['POST', '/api/admin/themes/:id/remove', adminRemove],
  ['POST', '/api/admin/themes/:id/restore', adminRestore],
  ['GET', '/api/admin/users', adminUsers],
  ['GET', '/api/admin/settings', adminGetSettings],
  ['PATCH', '/api/admin/settings', adminUpdateSettings],
  ['POST', '/api/admin/users/:id/ban', adminBanUser],
  ['POST', '/api/admin/users/:id/unban', adminUnbanUser],
  ['POST', '/api/admin/users/:id/revoke-sessions', adminRevokeSessions],
  ['POST', '/api/admin/users/:id/delete', adminDeleteUser],
  ['GET', '/api/admin/audit', auditLog],
]

function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/'), b = path.split('/')
  if (a.length !== b.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) {
      let v: string
      try { v = decodeURIComponent(b[i]) } catch { return null }
      if (!v || v.length > 100) return null
      params[a[i].slice(1)] = v
    } else if (a[i] !== b[i]) return null
  }
  return params
}

export function createApp(env: Env) {
  let ready: Promise<void> | null = null
  const auth = createAuthService(env)
  return {
    async fetch(request: Request, info: RequestInfo = {}): Promise<Response> {
      const url = new URL(request.url)
      const secure = url.protocol === 'https:' || (env.config.publicOrigin ?? '').startsWith('https:')
      try {
        ready ??= migrate(env.db).catch(e => { ready = null; throw e })
        await ready
        let found: [Handler, Record<string, string>] | null = null
        let pathKnown = false
        for (const [method, pattern, handler] of ROUTES) {
          const params = match(pattern, url.pathname)
          if (!params) continue
          pathKnown = true
          if (method === request.method || (method === 'GET' && request.method === 'HEAD')) { found = [handler, params]; break }
        }
        if (!found) throw new HttpError(pathKnown ? 405 : 404, pathKnown ? 'method' : 'not-found', pathKnown ? '不支持这种请求。' : '没有这个接口。')
        assertSameOrigin(request, env.config.publicOrigin, env.config.legacyOrigins)
        const now = env.now?.() ?? new Date()
        // Password recovery and local logout remain usable when an earlier token is invalid or its provider is unavailable.
        const user = url.pathname.startsWith('/api/auth/') ? null : await auth.session(request, info)
        if (user?.auth_email_verified === false && !['GET', 'HEAD'].includes(request.method) &&
          !url.pathname.startsWith('/api/auth/') && !(request.method === 'DELETE' && url.pathname === '/api/me') &&
          !/^\/api\/themes\/[^/]+\/(view|download)$/.test(url.pathname)) {
          throw new HttpError(403, 'email-unverified', '请先验证邮箱，再发布作品或参与社区互动。')
        }
        return withHsts(await found[0]({ request, url, params: found[1], env, info, auth, user, now, secure }), secure)
      } catch (e) {
        if (e instanceof HttpError) return withHsts(errorResponse(e), secure)
        console.error('api error', url.pathname.slice(0, 200), sanitizeErrorForLog(e))
        return withHsts(errorResponse(new HttpError(500, 'server-error', '服务器出错了，请稍后再试。')), secure)
      }
    },
  }
}
