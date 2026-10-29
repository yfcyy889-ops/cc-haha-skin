import { LICENSES, licenseId, sanitizeCustomThemeText, sha256Hex } from '../../../packages/engine/src/index.ts'
import { compareVersions, inspectPack, withDetail, type CheckItem, type Summary } from './checks.ts'
import {
  HttpError, assertSameOrigin, attachment, bytes, errorResponse, isLocalHost, json, parseCookies, randomToken, readJson,
  redirect, setCookie, sha256Text, siteOrigin, withCookies,
} from './http.ts'
import { migrate } from './schema.ts'
import type { Env, RequestInfo, SqlValue, Statement, User } from './types.ts'

/**
 * The community API: GitHub login, submissions with automatic checks, human
 * review, immutable versions, favourites, reports and take-downs. Written
 * against web-standard Request/Response and two small storage interfaces
 * (types.ts), so it runs unchanged on Node and on Cloudflare Workers.
 */

export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024
const SESSION_DAYS = 30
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
  cookies: Record<string, string>
  user: User | null
  now: Date
  secure: boolean
}
type Handler = (ctx: Ctx) => Promise<Response>

/* ── small pieces ──────────────────────────────────────────────────── */

const iso = (d: Date) => d.toISOString()
const day = (d: Date) => d.toISOString().slice(0, 10)
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function isAdmin(ctx: Ctx, user = ctx.user): boolean {
  if (!user) return false
  return user.role === 'admin' || ctx.env.config.adminLogins.some(l => l.toLowerCase() === user.login.toLowerCase())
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

function userJson(ctx: Ctx, u: User | null) {
  return u ? { login: u.login, name: u.name, avatarUrl: u.avatar_url, dev: !!u.dev, admin: isAdmin(ctx, u) } : null
}

function stmt(sql: string, ...params: SqlValue[]): Statement {
  return { sql, params }
}

function auditStmt(ctx: Ctx, action: string, target: string, detail = ''): Statement {
  return stmt('INSERT INTO audit (at, actor_id, actor_login, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)',
    iso(ctx.now), ctx.user?.id ?? null, ctx.user?.login ?? null, action, target, detail.slice(0, 500))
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
    (SELECT COALESCE(SUM(d.count), 0) FROM downloads d WHERE d.theme_id = t.id) AS downloads
  FROM themes t JOIN versions v ON %JOIN% JOIN users u ON u.id = t.owner_id`

type EntryRow = {
  theme_id: string; theme_status: string; removed_reason: string | null; removed_at: string | null; owner_id: number
  version_id: number; version: string; version_status: string; name: string; description: string; tags: string; license: string
  remix_of: string | null; pack_sha256: string; pack_bytes: number; picture_key: string | null; summary: string
  submitted_at: string; reviewed_at: string | null; owner_login: string; owner_name: string | null; owner_dev: number
  favorites: number; downloads: number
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
    syntax: s.syntax ?? null,
    effects: s.effects ?? null,
    stickers: (s.stickers ?? []).map(({ key, ...rest }) => ({ ...rest, url: mediaUrl(key) })),
    pet: s.pet ? { name: s.pet.name, description: s.pet.description, url: mediaUrl(s.pet.key), w: s.pet.w, h: s.pet.h } : null,
    stats: { downloads: Number(row.downloads), favorites: Number(row.favorites) },
  }
}
const mediaUrl = (key: string) => `api/media/${key.slice('media/'.length)}`
/** Every picture a version keeps: its background, and the stickers and pet its summary names. */
const MEDIA_KEY = /media\/[0-9a-f]{64}\.(?:webp|png|jpg)/g
const mediaKeys = (row: { picture_key: string | null; summary: string | null }): string[] =>
  [...new Set([row.picture_key, ...((row.summary ?? '').match(MEDIA_KEY) ?? [])].filter((k): k is string => !!k))]

/* ── handlers: session ─────────────────────────────────────────────── */

async function startSession(ctx: Ctx, userId: number): Promise<string> {
  const token = randomToken()
  const expires = new Date(ctx.now.getTime() + SESSION_DAYS * 86400e3)
  await ctx.env.db.batch([
    stmt('DELETE FROM sessions WHERE expires_at < ?', iso(ctx.now)),
    stmt('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', await sha256Text(token), userId, iso(ctx.now), iso(expires)),
  ])
  return setCookie('hs_session', token, { maxAge: SESSION_DAYS * 86400, secure: ctx.secure })
}

const health: Handler = async ctx => json({
  ok: true,
  api: 1,
  github: !!(ctx.env.config.githubClientId && ctx.env.config.githubClientSecret),
  devLogin: ctx.env.config.devLogin && isLocalHost(ctx.request),
  limits: { uploadBytes: MAX_UPLOAD_BYTES },
})

const me: Handler = async ctx => json({ user: userJson(ctx, ctx.user) })

/** Development login: an account named dev-…, only when enabled and only for requests to this machine. */
const devLogin: Handler = async ctx => {
  if (!ctx.env.config.devLogin || !isLocalHost(ctx.request)) throw new HttpError(404, 'not-found', '没有这个接口。')
  const body = await readJson(ctx.request)
  const name = text(body.login, 30).toLowerCase().replace(/[^a-z0-9-]/g, '')
  if (!name) throw new HttpError(400, 'bad-login', '请输入一个名字（字母、数字或 -）。')
  const login = `dev-${name}`
  await ctx.env.db.run('INSERT INTO users (login, name, dev, created_at) VALUES (?, ?, 1, ?) ON CONFLICT(login) DO NOTHING', login, `${name}（开发模式）`, iso(ctx.now))
  const user = await ctx.env.db.get<User>('SELECT * FROM users WHERE login = ?', login)
  if (!user || !user.dev) throw new HttpError(409, 'taken', '这个名字已被占用。')
  const cookie = await startSession(ctx, user.id)
  ctx.user = user
  return withCookies(json({ user: userJson(ctx, user) }), [cookie])
}

function safeReturn(v: string | null): string {
  return v && v.startsWith('/') && !v.startsWith('//') && !v.includes('\\') && v.length < 300 ? v : '/me/'
}

const githubStart: Handler = async ctx => {
  const { githubClientId: id, githubClientSecret: secret } = ctx.env.config
  if (!id || !secret) throw new HttpError(404, 'github-not-configured', '这个站点还没有配置 GitHub 登录。')
  const state = randomToken(18)
  const back = safeReturn(ctx.url.searchParams.get('return'))
  const origin = siteOrigin(ctx.request, ctx.env.config.publicOrigin)
  const target = new URL('https://github.com/login/oauth/authorize')
  target.searchParams.set('client_id', id)
  target.searchParams.set('redirect_uri', `${origin}/api/auth/github/callback`)
  target.searchParams.set('state', state)
  target.searchParams.set('allow_signup', 'true')
  return redirect(target.href, [setCookie('hs_oauth', `${state}|${back}`, { maxAge: 600, secure: ctx.secure })])
}

const githubCallback: Handler = async ctx => {
  const { githubClientId: id, githubClientSecret: secret } = ctx.env.config
  const [state, back = '/me/'] = (ctx.cookies.hs_oauth ?? '').split('|')
  const clear = setCookie('hs_oauth', '', { maxAge: 0, secure: ctx.secure })
  const fail = (code: string) => redirect(`${safeReturn(back)}${back.includes('?') ? '&' : '?'}login_error=${code}`, [clear])
  if (!id || !secret) return fail('not-configured')
  if (!state || state !== ctx.url.searchParams.get('state')) return fail('state')
  const code = ctx.url.searchParams.get('code')
  if (!code) return fail('denied')
  const f = ctx.env.fetch ?? fetch
  const origin = siteOrigin(ctx.request, ctx.env.config.publicOrigin)
  let gh: { id?: number; login?: string; name?: string | null; avatar_url?: string }
  try {
    const tokenRes = await f('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'cc-haha-skin' },
      body: JSON.stringify({ client_id: id, client_secret: secret, code, redirect_uri: `${origin}/api/auth/github/callback` }),
    })
    const token = (await tokenRes.json() as { access_token?: string }).access_token
    if (!token) return fail('token')
    // Only the public profile is read; the token is not stored.
    const userRes = await f('https://api.github.com/user', { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'cc-haha-skin' } })
    if (!userRes.ok) return fail('profile')
    gh = await userRes.json() as typeof gh
  } catch {
    return fail('network')
  }
  if (typeof gh.id !== 'number' || typeof gh.login !== 'string' || !/^[A-Za-z0-9-]{1,39}$/.test(gh.login)) return fail('profile')
  const name = sanitizeCustomThemeText(gh.name ?? '', 80)
  const avatar = typeof gh.avatar_url === 'string' && gh.avatar_url.startsWith('https://avatars.githubusercontent.com/') ? gh.avatar_url : null
  // GitHub logins can be renamed and reused; the numeric id is what identifies a person.
  await ctx.env.db.batch([
    stmt("UPDATE users SET login = 'renamed-' || id WHERE login = ? AND (github_id IS NULL OR github_id != ?)", gh.login, gh.id),
    stmt(`INSERT INTO users (github_id, login, name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(github_id) DO UPDATE SET login = excluded.login, name = excluded.name, avatar_url = excluded.avatar_url`, gh.id, gh.login, name, avatar, iso(ctx.now)),
  ])
  const user = await ctx.env.db.get<User>('SELECT * FROM users WHERE github_id = ?', gh.id)
  if (!user) return fail('profile')
  const cookie = await startSession(ctx, user.id)
  return redirect(safeReturn(back), [clear, cookie])
}

const logout: Handler = async ctx => {
  const token = ctx.cookies.hs_session
  if (token) await ctx.env.db.run('DELETE FROM sessions WHERE token_hash = ?', await sha256Text(token))
  return withCookies(json({ ok: true }), [setCookie('hs_session', '', { maxAge: 0, secure: ctx.secure })])
}

/* ── handlers: public ──────────────────────────────────────────────── */

const listThemes: Handler = async ctx => {
  const lim = Math.min(100, Math.max(1, Number(ctx.url.searchParams.get('limit')) || 60))
  const offset = Math.max(0, Number(ctx.url.searchParams.get('offset')) || 0)
  const rows = await ctx.env.db.all<EntryRow>(entrySql("WHERE t.status = 'listed' ORDER BY v.reviewed_at DESC LIMIT ? OFFSET ?"), lim + 1, offset)
  return json({ themes: rows.slice(0, lim).map(entry), more: rows.length > lim })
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
  const versions = await ctx.env.db.all<{ version: string; reviewed_at: string; pack_bytes: number }>(
    "SELECT version, reviewed_at, pack_bytes FROM versions WHERE theme_id = ? AND status = 'approved' ORDER BY id DESC", id)
  const favorited = ctx.user ? !!(await ctx.env.db.get('SELECT 1 AS x FROM favorites WHERE user_id = ? AND theme_id = ?', ctx.user.id, id)) : false
  const derived = await ctx.env.db.all<{ id: string; name: string }>(
    "SELECT t.id, v.name FROM themes t JOIN versions v ON v.id = t.current_version_id WHERE t.status = 'listed' AND v.remix_of LIKE ?", `%"id":"${id}"%`)
  return json({
    theme: entry(row),
    versions: versions.map(v => ({ version: v.version, publishedAt: v.reviewed_at, bytes: v.pack_bytes, url: `api/themes/${id}/versions/${v.version}/pack` })),
    remixes: derived,
    favorited,
    mine: ctx.user?.id === t.owner_id,
  })
}

/** Who may fetch an unpublished version or picture: its owner and reviewers. */
async function canSeeUnpublished(ctx: Ctx, ownerIds: number[]): Promise<boolean> {
  return !!ctx.user && (isAdmin(ctx) || ownerIds.includes(ctx.user.id))
}

const downloadPack: Handler = async ctx => {
  const { id, version } = ctx.params
  const v = await ctx.env.db.get<{ status: string; pack_key: string; name: string; theme_status: string; owner_id: number }>(
    'SELECT v.status, v.pack_key, v.name, t.status AS theme_status, t.owner_id FROM versions v JOIN themes t ON t.id = v.theme_id WHERE v.theme_id = ? AND v.version = ?', id, version)
  if (!v) throw new HttpError(404, 'not-found', '找不到这个版本。')
  const isPublic = v.status === 'approved' && v.theme_status === 'listed'
  if (!isPublic && !(await canSeeUnpublished(ctx, [v.owner_id]))) {
    throw new HttpError(v.theme_status === 'removed' ? 410 : 404, 'not-available', v.theme_status === 'removed' ? '这个主题已下架。' : '找不到这个版本。')
  }
  const blob = await ctx.env.blobs.get(v.pack_key)
  if (!blob) throw new HttpError(500, 'missing-file', '主题包文件丢失了，请联系管理员。')
  if (isPublic) {
    // Counted once per address, theme and day. The address is never stored: only a hash salted with the secret and the date.
    const today = day(ctx.now)
    const seen = await sha256Text(`${ctx.env.config.secret}|${today}|${ctx.info.clientIp ?? ''}|${id}`)
    const fresh = await ctx.env.db.run('INSERT INTO download_seen (hash, day) VALUES (?, ?) ON CONFLICT(hash) DO NOTHING', seen, today)
    const writes = [stmt('DELETE FROM download_seen WHERE day < ?', today)]
    if (fresh.changes) writes.push(stmt('INSERT INTO downloads (theme_id, day, count) VALUES (?, ?, 1) ON CONFLICT(theme_id, day) DO UPDATE SET count = count + 1', id, today))
    await ctx.env.db.batch(writes)
  }
  return bytes(blob.data, 'application/zip', { 'content-disposition': attachment(`${v.name}-${version}.zip`), 'cache-control': 'no-store' })
}

const media: Handler = async ctx => {
  const key = ctx.params.key
  if (!/^[0-9a-f]{64}\.(webp|png|jpg)$/.test(key)) throw new HttpError(404, 'not-found', '没有这张图。')
  const refs = await ctx.env.db.all<{ status: string; theme_status: string; owner_id: number }>(
    'SELECT v.status, t.status AS theme_status, t.owner_id FROM versions v JOIN themes t ON t.id = v.theme_id WHERE v.picture_key = ? OR v.summary LIKE ?', `media/${key}`, `%"media/${key}"%`)
  const isPublic = refs.some(r => r.status === 'approved' && r.theme_status === 'listed')
  if (!refs.length || (!isPublic && !(await canSeeUnpublished(ctx, refs.map(r => r.owner_id))))) throw new HttpError(404, 'not-found', '没有这张图。')
  const blob = await ctx.env.blobs.get(`media/${key}`)
  if (!blob) throw new HttpError(404, 'not-found', '没有这张图。')
  return bytes(blob.data, blob.contentType, { 'cache-control': isPublic ? 'public, max-age=31536000, immutable' : 'private, no-store' })
}

const getUser: Handler = async ctx => {
  const u = await ctx.env.db.get<User>('SELECT * FROM users WHERE login = ?', ctx.params.login)
  if (!u) throw new HttpError(404, 'not-found', '没有这个作者。')
  const rows = await ctx.env.db.all<EntryRow>(entrySql("WHERE t.status = 'listed' AND t.owner_id = ? ORDER BY v.reviewed_at DESC"), u.id)
  return json({ user: { login: u.login, name: u.name, avatarUrl: u.avatar_url, dev: !!u.dev, since: u.created_at }, themes: rows.map(entry) })
}

async function listedTheme(ctx: Ctx, id: string) {
  const t = await ctx.env.db.get<{ id: string; status: string }>('SELECT id, status FROM themes WHERE id = ?', id)
  if (!t || t.status !== 'listed') throw new HttpError(404, 'not-found', '找不到这个主题。')
  return t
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
  if (!REPORT_REASONS[reason]) throw new HttpError(400, 'bad-reason', '请选择举报原因。')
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

const submit: Handler = async ctx => {
  const user = needUser(ctx)
  const length = Number(ctx.request.headers.get('content-length') ?? 0)
  if (length > MAX_UPLOAD_BYTES + 256 * 1024) throw new HttpError(413, 'too-large', '主题包超过 16 MB。')
  let form: FormData
  try { form = await ctx.request.formData() } catch { throw new HttpError(400, 'bad-form', '表单读不出来。') }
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
    if (remix.id.startsWith('official-')) items.push({ id: 'remix', label: '改作关系', ok: true, level: 'info', ...withDetail('改自官方主题「{t_name}」（CC0）', { t_name: remix.name }) })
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
  await ctx.env.blobs.put(packKey, data, 'application/zip')
  let pictureKey: string | null = null
  if (inspection.picture) {
    pictureKey = `media/${await sha256Hex(inspection.picture.data)}.${inspection.picture.ext}`
    await ctx.env.blobs.put(pictureKey, inspection.picture.data, inspection.picture.mimeType)
  }
  for (const m of inspection.media) await ctx.env.blobs.put(m.key, m.data, m.mimeType)
  const info = inspection.pack.info!
  const writes: Statement[] = []
  if (isNew) writes.push(stmt('INSERT INTO themes (id, owner_id, status, created_at) VALUES (?, ?, ?, ?)', id, user.id, 'unlisted', iso(ctx.now)))
  writes.push(stmt(`INSERT INTO versions (theme_id, version, status, name, description, tags, license, source_note, has_people, people_note, remix_of,
      pack_key, pack_sha256, pack_bytes, picture_key, summary, checks, submitted_at)
    VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  id, version, info.name ?? id, description, JSON.stringify(tags), info.license ?? 'reserved', sourceNote, hasPeople ? 1 : 0, peopleNote,
  remix ? JSON.stringify(remix) : null, packKey, sha, data.length, pictureKey, JSON.stringify(inspection.summary), JSON.stringify(items), iso(ctx.now)))
  writes.push(auditStmt(ctx, 'submit', id, `${info.name} ${version}`))
  await ctx.env.db.batch(writes)
  return json({ ok: true, themeId: id, version, status: 'pending', checks: items }, 201)
}

const mySubmissions: Handler = async ctx => {
  const user = needUser(ctx)
  const themes = await ctx.env.db.all<{ id: string; status: string; removed_reason: string | null; current_version_id: number | null }>(
    'SELECT id, status, removed_reason, current_version_id FROM themes WHERE owner_id = ? ORDER BY created_at DESC', user.id)
  const out = []
  for (const t of themes) {
    const versions = await ctx.env.db.all<{ id: number; version: string; status: string; name: string; submitted_at: string; reviewed_at: string | null; review_reason: string | null; checks: string }>(
      'SELECT id, version, status, name, submitted_at, reviewed_at, review_reason, checks FROM versions WHERE theme_id = ? ORDER BY id DESC', t.id)
    const latest = versions[0] ? await ctx.env.db.get<EntryRow>(entrySql('WHERE t.id = ?', { join: 'v.id = ?' }), versions[0].id, t.id) : null
    out.push({
      id: t.id, status: t.status, removedReason: t.removed_reason, listedVersionId: t.current_version_id,
      preview: latest ? entry(latest) : null,
      versions: versions.map(v => ({ id: v.id, version: v.version, status: v.status, name: v.name, submittedAt: v.submitted_at, reviewedAt: v.reviewed_at, reason: v.review_reason, checks: JSON.parse(v.checks) })),
    })
  }
  return json({ themes: out })
}

const withdraw: Handler = async ctx => {
  const user = needUser(ctx)
  const v = await ctx.env.db.get<{ theme_id: string; status: string; owner_id: number }>(
    'SELECT v.theme_id, v.status, t.owner_id FROM versions v JOIN themes t ON t.id = v.theme_id WHERE v.id = ?', Number(ctx.params.id))
  if (!v || v.owner_id !== user.id) throw new HttpError(404, 'not-found', '找不到这个投稿。')
  if (v.status !== 'pending') throw new HttpError(409, 'not-pending', '只有等待审核的版本可以撤回。')
  await ctx.env.db.batch([
    stmt("UPDATE versions SET status = 'withdrawn' WHERE id = ? AND status = 'pending'", Number(ctx.params.id)),
    auditStmt(ctx, 'withdraw', v.theme_id, String(ctx.params.id)),
  ])
  return json({ ok: true })
}

const myFavorites: Handler = async ctx => {
  const user = needUser(ctx)
  const rows = await ctx.env.db.all<EntryRow>(entrySql("JOIN favorites f2 ON f2.theme_id = t.id WHERE f2.user_id = ? AND t.status = 'listed' ORDER BY f2.created_at DESC"), user.id)
  return json({ themes: rows.map(entry) })
}

/** Delete the account and everything it published. Copies people already downloaded stay theirs. */
const deleteMe: Handler = async ctx => {
  const user = needUser(ctx)
  const body = await readJson(ctx.request)
  if (body.confirm !== user.login) throw new HttpError(400, 'confirm', `请输入你的用户名 ${user.login} 确认删除。`)
  const themes = (await ctx.env.db.all<{ id: string }>('SELECT id FROM themes WHERE owner_id = ?', user.id)).map(t => t.id)
  const marks = themes.map(() => '?').join(', ')
  const files = themes.length ? await ctx.env.db.all<{ pack_key: string; picture_key: string | null; summary: string | null }>(`SELECT pack_key, picture_key, summary FROM versions WHERE theme_id IN (${marks})`, ...themes) : []
  const writes: Statement[] = [
    stmt('DELETE FROM favorites WHERE user_id = ?', user.id),
    stmt('DELETE FROM reports WHERE reporter_id = ?', user.id),
    stmt('DELETE FROM sessions WHERE user_id = ?', user.id),
    stmt('UPDATE audit SET actor_login = NULL WHERE actor_id = ?', user.id),
  ]
  if (themes.length) {
    writes.push(
      stmt(`DELETE FROM favorites WHERE theme_id IN (${marks})`, ...themes),
      stmt(`DELETE FROM reports WHERE theme_id IN (${marks})`, ...themes),
      stmt(`DELETE FROM downloads WHERE theme_id IN (${marks})`, ...themes),
      stmt(`DELETE FROM versions WHERE theme_id IN (${marks})`, ...themes),
      stmt('DELETE FROM themes WHERE owner_id = ?', user.id),
    )
  }
  writes.push(stmt('DELETE FROM users WHERE id = ?', user.id))
  writes.push(stmt('INSERT INTO audit (at, actor_id, action, target, detail) VALUES (?, NULL, ?, ?, ?)', iso(ctx.now), 'account-delete', `user:${user.id}`, `${themes.length} themes`))
  await ctx.env.db.batch(writes)
  for (const key of new Set(files.flatMap(f => [f.pack_key, ...mediaKeys(f)]))) {
    const still = await ctx.env.db.get('SELECT 1 AS x FROM versions WHERE pack_key = ? OR picture_key = ? OR summary LIKE ?', key, key, `%"${key}"%`)
    if (!still) await ctx.env.blobs.delete(key)
  }
  return withCookies(json({ ok: true, deletedThemes: themes.length }), [setCookie('hs_session', '', { maxAge: 0, secure: ctx.secure })])
}

/* ── handlers: review ──────────────────────────────────────────────── */

const queue: Handler = async ctx => {
  needAdmin(ctx)
  const rows = await ctx.env.db.all<EntryRow & { source_note: string; has_people: number; people_note: string; checks: string; theme_current: number | null }>(
    entrySql("WHERE v.status = 'pending' ORDER BY v.submitted_at ASC", {
      join: 'v.theme_id = t.id',
      extra: 'v.source_note, v.has_people, v.people_note, v.checks, t.current_version_id AS theme_current',
    }))
  const out = []
  for (const r of rows) {
    const prev = r.theme_current ? await ctx.env.db.get<EntryRow>(entrySql('WHERE t.id = ?'), r.theme_id) : null
    out.push({ versionId: r.version_id, submittedAt: r.submitted_at, entry: entry(r), sourceNote: r.source_note, hasPeople: !!r.has_people, peopleNote: r.people_note, checks: JSON.parse(r.checks), previous: prev ? entry(prev) : null })
  }
  return json({ queue: out })
}

const decide: Handler = async ctx => {
  needAdmin(ctx)
  const body = await readJson(ctx.request)
  const decision = body.decision
  const reason = text(body.reason, 500)
  const id = Number(ctx.params.id)
  const v = await ctx.env.db.get<{ theme_id: string; status: string; name: string; version: string }>('SELECT theme_id, status, name, version FROM versions WHERE id = ?', id)
  if (!v) throw new HttpError(404, 'not-found', '找不到这个投稿。')
  if (v.status !== 'pending') throw new HttpError(409, 'decided', '这个投稿已经处理过了。')
  if (decision === 'approve') {
    await ctx.env.db.batch([
      stmt("UPDATE versions SET status = 'approved', reviewed_at = ?, reviewer_id = ?, review_reason = ? WHERE id = ? AND status = 'pending'", iso(ctx.now), ctx.user!.id, reason || null, id),
      stmt("UPDATE themes SET current_version_id = ?, status = CASE WHEN status = 'removed' THEN 'removed' ELSE 'listed' END WHERE id = ?", id, v.theme_id),
      auditStmt(ctx, 'approve', v.theme_id, `${v.name} ${v.version}`),
    ])
  } else if (decision === 'reject') {
    if (reason.length < 2) throw new HttpError(400, 'need-reason', '驳回时请写明原因，作者会看到。')
    await ctx.env.db.batch([
      stmt("UPDATE versions SET status = 'rejected', reviewed_at = ?, reviewer_id = ?, review_reason = ? WHERE id = ? AND status = 'pending'", iso(ctx.now), ctx.user!.id, reason, id),
      auditStmt(ctx, 'reject', v.theme_id, `${v.name} ${v.version}: ${reason}`),
    ])
  } else throw new HttpError(400, 'bad-decision', '只能“通过”或“驳回”。')
  return json({ ok: true })
}

const listReports: Handler = async ctx => {
  needAdmin(ctx)
  const status = ctx.url.searchParams.get('status') === 'all' ? null : 'open'
  const rows = await ctx.env.db.all<{ id: number; theme_id: string; reason: string; detail: string; status: string; created_at: string; resolution: string | null; reporter: string; name: string | null; theme_status: string | null }>(
    `SELECT r.id, r.theme_id, r.reason, r.detail, r.status, r.created_at, r.resolution, u.login AS reporter, v.name, t.status AS theme_status
     FROM reports r JOIN users u ON u.id = r.reporter_id LEFT JOIN themes t ON t.id = r.theme_id LEFT JOIN versions v ON v.id = t.current_version_id
     ${status ? 'WHERE r.status = ?' : ''} ORDER BY r.created_at DESC LIMIT 200`, ...(status ? [status] : []))
  return json({ reports: rows.map(r => ({ id: r.id, themeId: r.theme_id, themeName: r.name, themeStatus: r.theme_status, reason: r.reason, reasonLabel: REPORT_REASONS[r.reason] ?? r.reason, detail: r.detail, status: r.status, createdAt: r.created_at, resolution: r.resolution, reporter: r.reporter })) })
}

async function removeTheme(ctx: Ctx, id: string, reason: string, extra: Statement[] = []) {
  const t = await ctx.env.db.get('SELECT 1 AS x FROM themes WHERE id = ?', id)
  if (!t) throw new HttpError(404, 'not-found', '找不到这个主题。')
  if (reason.length < 2) throw new HttpError(400, 'need-reason', '下架时请写明原因，会显示在主题页上。')
  await ctx.env.db.batch([
    stmt("UPDATE themes SET status = 'removed', removed_reason = ?, removed_at = ? WHERE id = ?", reason, iso(ctx.now), id),
    ...extra,
    auditStmt(ctx, 'remove', id, reason),
  ])
}

const resolveReport: Handler = async ctx => {
  needAdmin(ctx)
  const body = await readJson(ctx.request)
  const id = Number(ctx.params.id)
  const r = await ctx.env.db.get<{ theme_id: string; status: string }>('SELECT theme_id, status FROM reports WHERE id = ?', id)
  if (!r) throw new HttpError(404, 'not-found', '找不到这条举报。')
  if (r.status !== 'open') throw new HttpError(409, 'resolved', '这条举报已经处理过了。')
  const note = text(body.note, 500)
  const close = (status: string) => stmt('UPDATE reports SET status = ?, resolved_at = ?, resolver_id = ?, resolution = ? WHERE id = ?', status, iso(ctx.now), ctx.user!.id, note || null, id)
  if (body.action === 'remove') await removeTheme(ctx, r.theme_id, note, [close('resolved'), stmt("UPDATE reports SET status = 'resolved', resolved_at = ?, resolver_id = ?, resolution = ? WHERE theme_id = ? AND status = 'open'", iso(ctx.now), ctx.user!.id, note || null, r.theme_id)])
  else if (body.action === 'dismiss') await ctx.env.db.batch([close('dismissed'), auditStmt(ctx, 'report-dismiss', r.theme_id, note)])
  else throw new HttpError(400, 'bad-action', '只能“下架”或“驳回举报”。')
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
  const t = await ctx.env.db.get<{ status: string }>('SELECT status FROM themes WHERE id = ?', ctx.params.id)
  if (!t) throw new HttpError(404, 'not-found', '找不到这个主题。')
  await ctx.env.db.batch([
    stmt("UPDATE themes SET status = CASE WHEN current_version_id IS NULL THEN 'unlisted' ELSE 'listed' END, removed_reason = NULL, removed_at = NULL WHERE id = ?", ctx.params.id),
    auditStmt(ctx, 'restore', ctx.params.id),
  ])
  return json({ ok: true })
}

const auditLog: Handler = async ctx => {
  needAdmin(ctx)
  const rows = await ctx.env.db.all('SELECT at, actor_login, action, target, detail FROM audit ORDER BY id DESC LIMIT 200')
  return json({ audit: rows })
}

/* ── routing ───────────────────────────────────────────────────────── */

const ROUTES: Array<[string, string, Handler]> = [
  ['GET', '/api/health', health],
  ['GET', '/api/me', me],
  ['POST', '/api/auth/dev', devLogin],
  ['GET', '/api/auth/github', githubStart],
  ['GET', '/api/auth/github/callback', githubCallback],
  ['POST', '/api/auth/logout', logout],
  ['GET', '/api/themes', listThemes],
  ['GET', '/api/themes/:id', getTheme],
  ['GET', '/api/themes/:id/versions/:version/pack', downloadPack],
  ['PUT', '/api/themes/:id/favorite', favorite(true)],
  ['DELETE', '/api/themes/:id/favorite', favorite(false)],
  ['POST', '/api/themes/:id/reports', report],
  ['GET', '/api/media/:key', media],
  ['GET', '/api/users/:login', getUser],
  ['POST', '/api/submissions', submit],
  ['GET', '/api/me/submissions', mySubmissions],
  ['POST', '/api/me/versions/:id/withdraw', withdraw],
  ['GET', '/api/me/favorites', myFavorites],
  ['DELETE', '/api/me', deleteMe],
  ['GET', '/api/admin/queue', queue],
  ['POST', '/api/admin/versions/:id/decision', decide],
  ['GET', '/api/admin/reports', listReports],
  ['POST', '/api/admin/reports/:id/resolve', resolveReport],
  ['POST', '/api/admin/themes/:id/remove', adminRemove],
  ['POST', '/api/admin/themes/:id/restore', adminRestore],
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
  return {
    async fetch(request: Request, info: RequestInfo = {}): Promise<Response> {
      const url = new URL(request.url)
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
        assertSameOrigin(request, env.config.publicOrigin)
        const cookies = parseCookies(request.headers.get('cookie'))
        const now = env.now?.() ?? new Date()
        let user: User | null = null
        if (cookies.hs_session) {
          user = await env.db.get<User>('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?', await sha256Text(cookies.hs_session), iso(now))
        }
        const secure = url.protocol === 'https:' || (env.config.publicOrigin ?? '').startsWith('https:')
        return await found[0]({ request, url, params: found[1], env, info, cookies, user, now, secure })
      } catch (e) {
        if (e instanceof HttpError) return errorResponse(e)
        console.error('api error', url.pathname, e)
        return errorResponse(new HttpError(500, 'server-error', '服务器出错了，请稍后再试。'))
      }
    },
  }
}
