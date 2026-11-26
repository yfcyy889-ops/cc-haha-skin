// One-click installation via `cc-haha-skin://install?id=<themeId>&v=<version>`.
//
// Security boundary: the URI carries ONLY safe identifiers (`id`, optional `v`).
// It never accepts arbitrary download URLs (`u=`), file paths, commands, or
// display names (`n=`) from the web page. Metadata (name, author, approval
// status, expected SHA-256, pack path) is fetched solely from the fixed
// allowlisted site origin, redirects may never leave that origin, downloads
// are bounded to 16 MB and 30 s, SHA-256 must match, and the pack goes through
// the exact same ZIP/manifest/theme/readability checks as manual import.
// Nothing is ever installed or switched until the user clicks Install inside
// the Themes panel.
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  LICENSES, PackError, ThemeFileError, check, designTokens, parseSkinTheme, readThemePack, readZip,
  type ThemeDesign,
} from '../../../packages/engine/src/index.ts'

export const PROTOCOL_SCHEME = 'cc-haha-skin'
export const DEFAULT_SITE_ORIGIN = 'https://cc-haha-skin.com'
export const LEGACY_SITE_ORIGINS = ['https://cc-haha-skin.cc-haha-skin.workers.dev'] as const
export const DEFAULT_ALLOWED_ORIGINS = [DEFAULT_SITE_ORIGIN, ...LEGACY_SITE_ORIGINS] as const
export const LOCAL_OFFICIAL_SOURCE = 'local://official'
export const ONE_CLICK_MAX_BYTES = 16 * 1024 * 1024
export const ONE_CLICK_TIMEOUT_MS = 30_000
export const INBOX_TTL_MS = 10 * 60 * 1000
export const INBOX_MAX_QUEUE = 5

const OFFICIAL_ID = /^official-[a-z0-9][a-z0-9-]{0,62}$/
const COMMUNITY_ID = /^t-[a-zA-Z0-9_-]{4,64}$/
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/
const SHA256_HEX = /^[0-9a-f]{64}$/
const OFFICIAL_PACK_PATH = /^packs\/[a-z0-9-]+\.zip$/
const COMMUNITY_PACK_PATH = /^api\/themes\/[a-zA-Z0-9_-]+\/versions\/[0-9A-Za-z._-]+\/pack$/

export function isOfficialThemeId(id: string): boolean {
  return OFFICIAL_ID.test(id)
}

export type InstallRequest = {
  id: string
  version: string | null
}

export type ParseInstallResult =
  | { ok: true; request: InstallRequest }
  | { ok: false; code: string; message: string }

/** Parse a `cc-haha-skin://install?id=...&v=...` URI. Never accepts arbitrary URLs or names. */
export function parseInstallUri(raw: string): ParseInstallResult {
  if (typeof raw !== 'string' || raw.length > 512) return { ok: false, code: 'invalid-uri', message: '无效的安装链接。' }
  let u: URL
  try { u = new URL(raw.trim()) } catch { return { ok: false, code: 'invalid-uri', message: '无效的安装链接。' } }
  if (u.protocol.toLowerCase() !== `${PROTOCOL_SCHEME}:`) return { ok: false, code: 'invalid-scheme', message: '不是 cc-haha-skin 协议链接。' }
  if (u.hostname.toLowerCase() !== 'install' || (u.pathname && u.pathname !== '/')) {
    return { ok: false, code: 'invalid-action', message: '不支持的协议动作。' }
  }
  if (u.username || u.password || u.port) return { ok: false, code: 'invalid-uri', message: '协议链接格式不正确。' }
  // Explicitly reject arbitrary URL or untrusted display-name parameters.
  for (const forbidden of ['u', 'url', 'file', 'path', 'cmd', 'n', 'name']) {
    if (u.searchParams.has(forbidden)) {
      return { ok: false, code: 'forbidden-param', message: `协议链接不允许携带 ${forbidden} 参数。` }
    }
  }
  const id = u.searchParams.get('id')?.trim() ?? ''
  const vRaw = u.searchParams.get('v')?.trim() ?? ''
  const isOfficial = OFFICIAL_ID.test(id)
  const isCommunity = COMMUNITY_ID.test(id)
  if (!isOfficial && !isCommunity) return { ok: false, code: 'invalid-id', message: '主题编号格式无效。' }
  if (isCommunity && !vRaw) return { ok: false, code: 'missing-version', message: '社区主题安装链接缺少版本号。' }
  if (vRaw && !SEMVER.test(vRaw)) return { ok: false, code: 'invalid-version', message: '版本号格式无效。' }
  return { ok: true, request: { id, version: vRaw || null } }
}

/** Compare dotted numeric SemVer cores (returns >0 if a > b, <0 if a < b, 0 if equal). */
export function compareSemverCore(a: string, b: string): number {
  const ma = SEMVER.exec(a.trim())
  const mb = SEMVER.exec(b.trim())
  if (!ma || !mb) return 0
  for (let i = 1; i <= 3; i++) {
    const diff = Number(ma[i]) - Number(mb[i])
    if (diff !== 0) return diff
  }
  // A release beats a prerelease with the same core.
  if (!ma[4] && mb[4]) return 1
  if (ma[4] && !mb[4]) return -1
  return (ma[4] ?? '').localeCompare(mb[4] ?? '')
}

/* ── Inbox queue (%LOCALAPPDATA%\cc-haha-skin\inbox) ───────────────── */

export type InboxItem = {
  file: string
  id: string
  version: string | null
  createdAt: number
}

export function inboxDir(dataDir: string): string {
  return join(dataDir, 'inbox')
}

/** Remove expired or unreadable inbox files, returning the valid items oldest-first. */
export function readInbox(dataDir: string, now = Date.now()): InboxItem[] {
  const dir = inboxDir(dataDir)
  if (!existsSync(dir)) return []
  const items: InboxItem[] = []
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue
    const file = join(dir, name)
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0
      const id = typeof raw.id === 'string' ? raw.id : ''
      const version = typeof raw.version === 'string' && SEMVER.test(raw.version) ? raw.version : null
      const validId = OFFICIAL_ID.test(id) || (COMMUNITY_ID.test(id) && Boolean(version))
      if (!validId || createdAt <= 0 || now - createdAt > INBOX_TTL_MS || createdAt - now > 60_000) {
        rmSync(file, { force: true })
        continue
      }
      items.push({ file, id, version, createdAt })
    } catch {
      try { rmSync(file, { force: true }) } catch { /* ignore */ }
    }
  }
  return items
}

/** Atomically enqueue one validated protocol install request. Caps queue at INBOX_MAX_QUEUE. */
export function enqueueInstallRequest(
  dataDir: string,
  request: InstallRequest,
  now = Date.now(),
): { ok: true; file: string } | { ok: false; code: 'queue-full' } {
  const dir = inboxDir(dataDir)
  mkdirSync(dir, { recursive: true })
  const existing = readInbox(dataDir, now)
  if (existing.length >= INBOX_MAX_QUEUE) return { ok: false, code: 'queue-full' }
  const stem = `${String(now).padStart(14, '0')}-${randomBytes(4).toString('hex')}`
  const tmp = join(dir, `${stem}.${process.pid}.tmp`)
  const dest = join(dir, `${stem}.json`)
  writeFileSync(tmp, JSON.stringify({ v: 1, id: request.id, version: request.version, createdAt: now }) + '\n')
  renameSync(tmp, dest)
  return { ok: true, file: dest }
}

export function removeInboxItem(file: string): void {
  try { rmSync(file, { force: true }) } catch { /* gone */ }
}

/* ── Bounded same-origin fetch & full pack verification ────────────── */

export type InstallCandidate = {
  requestId: string
  inboxFile?: string
  id: string
  packId: string
  isOfficial: boolean
  name: string
  author: string | null
  version: string
  license: string | null
  sourceUrl: string
  bytes: number
  sha256: string
  readability: { light: { pass: number; total: number }; dark: { pass: number; total: number } }
  requiresManager: string | null
  requiresWarning: boolean
  existing: boolean
  zipBytes: Uint8Array
}

export type ResolveInstallResult =
  | { ok: true; candidate: InstallCandidate }
  | { ok: false; code: string; message: string }

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export type LocalOfficialTheme = {
  entry: {
    id: string
    name: string
    author: string | null
    version: string
    license: { short: string | null }
  }
  theme: {
    variants: { light: Record<string, string>; dark: Record<string, string> }
  }
  picture?: { data: Uint8Array } | null
  frameImage?: { data: Uint8Array } | null
  stickers?: Array<{ data: Uint8Array }>
  pet?: { data: Uint8Array } | null
  particleSprites?: Record<string, { data: Uint8Array }>
}

/**
 * Build a confirmation-card candidate directly from an already-bundled,
 * read-only official theme matching the requested ID/version, avoiding an
 * unnecessary network round-trip while keeping the explicit confirmation flow.
 */
export function candidateFromLocalOfficial(loaded: LocalOfficialTheme): InstallCandidate {
  const checkVariant = (tokens: Record<string, string>) => {
    const res = check(tokens as Parameters<typeof check>[0])
    return { pass: res.filter(r => r.pass).length, total: res.length }
  }
  let bytes = new TextEncoder().encode(JSON.stringify(loaded.theme)).byteLength
  if (loaded.picture) bytes += loaded.picture.data.byteLength
  if (loaded.frameImage) bytes += loaded.frameImage.data.byteLength
  if (loaded.pet) bytes += loaded.pet.data.byteLength
  for (const s of loaded.stickers ?? []) bytes += s.data.byteLength
  for (const sp of Object.values(loaded.particleSprites ?? {})) bytes += sp.data.byteLength

  return {
    requestId: randomBytes(8).toString('hex'),
    id: loaded.entry.id,
    packId: loaded.entry.id,
    isOfficial: true,
    name: loaded.entry.name,
    author: loaded.entry.author,
    version: loaded.entry.version,
    license: loaded.entry.license.short,
    sourceUrl: LOCAL_OFFICIAL_SOURCE,
    bytes,
    sha256: '',
    readability: {
      light: checkVariant(loaded.theme.variants.light),
      dark: checkVariant(loaded.theme.variants.dark),
    },
    requiresManager: null,
    requiresWarning: false,
    existing: true,
    zipBytes: new Uint8Array(0),
  }
}

export function normalizeAllowedOrigin(raw: string, allowLoopbackHttp = false): string | null {
  try {
    const u = new URL(raw)
    if (u.username || u.password) return null
    if (u.protocol === 'https:') return u.origin
    if (allowLoopbackHttp && u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return u.origin
    return null
  } catch {
    return null
  }
}

async function boundedSameOriginFetch(
  url: string,
  expectedOrigin: string,
  { fetchImpl = fetch, maxBytes = ONE_CLICK_MAX_BYTES, timeoutMs = ONE_CLICK_TIMEOUT_MS }: { fetchImpl?: typeof fetch; maxBytes?: number; timeoutMs?: number },
): Promise<{ ok: true; bytes: Uint8Array; finalUrl: string } | { ok: false; code: string; message: string }> {
  let current = new URL(url)
  if (current.origin !== expectedOrigin) return { ok: false, code: 'origin-not-allowed', message: '来源网址不在允许的白名单中。' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    for (let hop = 0; hop < 4; hop++) {
      let res: Response
      try {
        res = await fetchImpl(current.href, { method: 'GET', redirect: 'manual', credentials: 'omit', signal: controller.signal })
      } catch (error) {
        if (controller.signal.aborted) return { ok: false, code: 'timeout', message: '下载超时（30 秒）。' }
        return { ok: false, code: 'network', message: `网络请求失败：${error instanceof Error ? error.message : String(error)}` }
      }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        if (!loc) return { ok: false, code: 'redirect-invalid', message: '重定向响应缺少目标地址。' }
        let next: URL
        try { next = new URL(loc, current) } catch { return { ok: false, code: 'redirect-invalid', message: '重定向目标地址无效。' } }
        if (next.origin !== expectedOrigin) {
          return { ok: false, code: 'cross-origin-redirect', message: '拒绝跳转到非官方站点。' }
        }
        current = next
        continue
      }
      if (res.status === 404 || res.status === 410) {
        return { ok: false, code: 'not-found', message: '未找到该已审核主题版本（可能未过审或已下架）。' }
      }
      if (!res.ok) return { ok: false, code: 'http-error', message: `服务器返回 HTTP ${res.status}。` }
      const contentLength = Number(res.headers.get('content-length'))
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        return { ok: false, code: 'too-large', message: `文件超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制。` }
      }
      if (!res.body) {
        const buf = new Uint8Array(await res.arrayBuffer())
        if (buf.length > maxBytes) return { ok: false, code: 'too-large', message: `文件超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制。` }
        return { ok: true, bytes: buf, finalUrl: current.href }
      }
      const reader = res.body.getReader()
      const chunks: Uint8Array[] = []
      let total = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          return { ok: false, code: 'too-large', message: `文件超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制。` }
        }
        chunks.push(value)
      }
      const out = new Uint8Array(total)
      let offset = 0
      for (const c of chunks) { out.set(c, offset); offset += c.byteLength }
      return { ok: true, bytes: out, finalUrl: current.href }
    }
    return { ok: false, code: 'too-many-redirects', message: '重定向次数过多。' }
  } finally {
    clearTimeout(timer)
  }
}

export async function resolveAndDownloadInstall(
  request: InstallRequest,
  opts: {
    origin?: string
    allowedOrigins?: readonly string[]
    allowLoopbackHttp?: boolean
    managerVersion?: string
    existingIds?: ReadonlySet<string>
    fetchImpl?: typeof fetch
    maxBytes?: number
    timeoutMs?: number
  } = {},
): Promise<ResolveInstallResult> {
  const allowLoopback = opts.allowLoopbackHttp === true
  const rawAllowed = opts.allowedOrigins?.length ? opts.allowedOrigins : [...DEFAULT_ALLOWED_ORIGINS]
  const allowed = rawAllowed.map(o => normalizeAllowedOrigin(o, allowLoopback)).filter((x): x is string => Boolean(x))
  const chosen = normalizeAllowedOrigin(opts.origin ?? allowed[0] ?? DEFAULT_SITE_ORIGIN, allowLoopback)
  if (!chosen || !allowed.includes(chosen)) {
    return { ok: false, code: 'origin-not-allowed', message: '来源站点不在允许的白名单中。' }
  }
  const fetchOpts = {
    fetchImpl: opts.fetchImpl ?? fetch,
    maxBytes: opts.maxBytes ?? ONE_CLICK_MAX_BYTES,
    timeoutMs: opts.timeoutMs ?? ONE_CLICK_TIMEOUT_MS,
  }
  const isOfficial = OFFICIAL_ID.test(request.id)
  let packPath = ''
  let expectedSha = ''
  let expectedBytes: number | null = null

  if (isOfficial) {
    const meta = await boundedSameOriginFetch(`${chosen}/data/catalog.json`, chosen, { ...fetchOpts, maxBytes: 4 * 1024 * 1024 })
    if (!meta.ok) return meta
    let catalog: { themes?: Array<Record<string, unknown>> }
    try { catalog = JSON.parse(new TextDecoder().decode(meta.bytes)) } catch {
      return { ok: false, code: 'bad-metadata', message: '主题目录数据格式无效。' }
    }
    const entry = (catalog.themes ?? []).find(t => t.id === request.id && t.kind === 'official')
    if (!entry) return { ok: false, code: 'not-found', message: '找不到这个官方主题。' }
    if (request.version && entry.version !== request.version) {
      return { ok: false, code: 'version-mismatch', message: '请求的官方主题版本与目录不一致。' }
    }
    const pack = entry.pack as { url?: unknown; sha256?: unknown; bytes?: unknown } | null
    if (!pack || typeof pack.url !== 'string' || !OFFICIAL_PACK_PATH.test(pack.url) || typeof pack.sha256 !== 'string' || !SHA256_HEX.test(pack.sha256)) {
      return { ok: false, code: 'bad-metadata', message: '官方主题包元数据不完整。' }
    }
    packPath = pack.url
    expectedSha = pack.sha256
    expectedBytes = typeof pack.bytes === 'number' ? pack.bytes : null
  } else {
    const meta = await boundedSameOriginFetch(`${chosen}/api/themes/${encodeURIComponent(request.id)}`, chosen, { ...fetchOpts, maxBytes: 2 * 1024 * 1024 })
    if (!meta.ok) return meta
    let payload: { theme?: Record<string, unknown>; versions?: Array<Record<string, unknown>> }
    try { payload = JSON.parse(new TextDecoder().decode(meta.bytes)) } catch {
      return { ok: false, code: 'bad-metadata', message: '主题元数据格式无效。' }
    }
    const versions = Array.isArray(payload.versions) ? payload.versions : []
    const ver = versions.find(v => v.version === request.version)
    if (!ver) return { ok: false, code: 'not-found', message: '找不到这个已审核的主题版本。' }
    const pack = payload.theme?.pack as { url?: unknown; sha256?: unknown; bytes?: unknown } | undefined
    const candidateSha = typeof ver.sha256 === 'string'
      ? ver.sha256
      : (payload.theme?.version === request.version && typeof pack?.sha256 === 'string' ? pack.sha256 : '')
    const candidateUrl = typeof ver.url === 'string' ? ver.url : ''
    if (!COMMUNITY_PACK_PATH.test(candidateUrl) || !SHA256_HEX.test(candidateSha)) {
      return { ok: false, code: 'bad-metadata', message: '主题版本元数据缺少校验信息。' }
    }
    packPath = candidateUrl
    expectedSha = candidateSha
    expectedBytes = typeof ver.bytes === 'number' ? ver.bytes : null
  }

  if (expectedBytes !== null && expectedBytes > fetchOpts.maxBytes) {
    return { ok: false, code: 'too-large', message: `主题包超过 ${Math.round(fetchOpts.maxBytes / (1024 * 1024))} MB 限制。` }
  }

  const packUrl = `${chosen}/${packPath}`
  const downloaded = await boundedSameOriginFetch(packUrl, chosen, fetchOpts)
  if (!downloaded.ok) return downloaded
  const actualSha = sha256Hex(downloaded.bytes)
  if (actualSha !== expectedSha) {
    return { ok: false, code: 'sha256-mismatch', message: '下载的主题包 SHA-256 校验和不匹配。' }
  }

  // Exact same validation as manual ZIP import.
  let read: Awaited<ReturnType<typeof readThemePack>>
  let rawTheme: unknown = null
  let manifestRaw: Record<string, unknown> | null = null
  try {
    const files = await readZip(downloaded.bytes)
    read = await readThemePack(files)
    const themeBytes = files.get('theme.json')
    if (themeBytes) rawTheme = JSON.parse(new TextDecoder().decode(themeBytes))
    const mBytes = files.get('manifest.json')
    if (mBytes) manifestRaw = JSON.parse(new TextDecoder().decode(mBytes)) as Record<string, unknown>
  } catch (error) {
    if (error instanceof PackError || error instanceof ThemeFileError) {
      return { ok: false, code: error.code, message: error.message }
    }
    return { ok: false, code: 'invalid-pack', message: error instanceof Error ? error.message : '主题包校验失败。' }
  }

  const parsed = parseSkinTheme(rawTheme)
  if (!parsed.ok) return { ok: false, code: 'invalid-theme', message: parsed.reason }

  const packId = read.info?.id || request.id
  if (!isOfficial && OFFICIAL_ID.test(packId)) {
    return { ok: false, code: 'official-id', message: '社区主题不能冒用官方主题编号。' }
  }
  if (isOfficial && packId !== request.id) {
    return { ok: false, code: 'bad-metadata', message: '官方主题包编号与请求不一致。' }
  }
  const packVersion = read.info?.version ?? null
  if (request.version && packVersion && packVersion !== request.version) {
    return { ok: false, code: 'version-mismatch', message: '主题包内版本号与请求版本不一致。' }
  }

  const tokens = designTokens(read.design)
  const checkVariant = (v: 'light' | 'dark') => {
    const res = check(tokens[v])
    return { pass: res.filter(r => r.pass).length, total: res.length }
  }
  const reqObj = manifestRaw?.requires as Record<string, unknown> | undefined
  const requiresManager = typeof reqObj?.manager === 'string' && SEMVER.test(reqObj.manager) ? reqObj.manager : null
  const managerVersion = opts.managerVersion ?? '0.1.0'
  const requiresWarning = Boolean(requiresManager && compareSemverCore(requiresManager, managerVersion) > 0)

  const licKey = read.info?.license && read.info.license in LICENSES ? (read.info.license as keyof typeof LICENSES) : null
  const design = read.design as ThemeDesign
  return {
    ok: true,
    candidate: {
      requestId: randomBytes(8).toString('hex'),
      id: request.id,
      packId,
      isOfficial,
      name: read.info?.name || design.name || packId,
      author: read.info?.author ?? null,
      version: read.info?.version ?? request.version ?? '1.0.0',
      license: licKey ? LICENSES[licKey].short : (read.info?.license ?? null),
      sourceUrl: downloaded.finalUrl,
      bytes: downloaded.bytes.length,
      sha256: actualSha,
      readability: { light: checkVariant('light'), dark: checkVariant('dark') },
      requiresManager,
      requiresWarning,
      existing: Boolean(opts.existingIds?.has(packId)),
      zipBytes: downloaded.bytes,
    },
  }
}
