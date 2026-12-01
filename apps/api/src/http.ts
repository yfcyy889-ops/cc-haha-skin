/* Small helpers on top of the web-standard Request and Response. */

export class HttpError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const BASE_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'same-origin',
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...BASE_HEADERS, ...headers },
  })
}

export function errorResponse(e: HttpError): Response {
  return json({ error: e.code, message: e.message }, e.status)
}

export function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location, 'cache-control': 'no-store', ...BASE_HEADERS })
  for (const c of cookies) headers.append('set-cookie', c)
  return new Response(null, { status: 302, headers })
}

export function bytes(data: Uint8Array, contentType: string, headers: Record<string, string> = {}): Response {
  return new Response(new Uint8Array(data), { status: 200, headers: { 'content-type': contentType, 'content-length': String(data.length), ...BASE_HEADERS, ...headers } })
}

export function headResponse(contentType: string, headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 200, headers: { 'content-type': contentType, ...BASE_HEADERS, ...headers } })
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = Object.create(null)
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i <= 0) continue
    const key = part.slice(0, i).trim()
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    try { out[key] = decodeURIComponent(part.slice(i + 1).trim()) } catch { /* ignore malformed cookie value */ }
  }
  return out
}

export function setCookie(name: string, value: string, { maxAge, secure }: { maxAge: number; secure: boolean }): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
}

export function withCookies(res: Response, cookies: string[]): Response {
  for (const c of cookies) res.headers.append('set-cookie', c)
  return res
}

export const HSTS_VALUE = 'max-age=31536000; includeSubDomains'

export function withHsts(res: Response, secure: boolean): Response {
  if (secure && !res.headers.has('strict-transport-security')) {
    res.headers.set('strict-transport-security', HSTS_VALUE)
  }
  return res
}

/** The origin requests should come from: the configured public origin, or the request's own. */
export function siteOrigin(request: Request, publicOrigin?: string): string {
  return (publicOrigin || new URL(request.url).origin).replace(/\/+$/, '')
}

/**
 * Requests that change something must come from our own pages. Browsers send
 * Origin on every POST/PUT/DELETE; Sec-Fetch-Site covers the rest.
 * When `publicOrigin` is configured, never trust an arbitrary `request.url.origin`.
 */
export function assertSameOrigin(request: Request, publicOrigin?: string, legacyOrigins: readonly string[] = []): void {
  if (request.method === 'GET' || request.method === 'HEAD') return
  const origin = request.headers.get('origin')
  if (!origin) {
    if (request.headers.get('sec-fetch-site') !== 'same-origin') {
      throw new HttpError(403, 'cross-site', '请求不是从本站页面发出的，已拒绝。')
    }
    return
  }
  const expected = siteOrigin(request, publicOrigin)
  if (origin === expected) return
  if (publicOrigin && legacyOrigins.length) {
    const reqOrigin = new URL(request.url).origin
    if (origin === reqOrigin && legacyOrigins.some(item => item.replace(/\/+$/, '') === origin)) return
  }
  throw new HttpError(403, 'cross-site', '请求不是从本站页面发出的，已拒绝。')
}

/** Stream-read up to `maxBytes` UTF-8/raw bytes from a Request or Response body, aborting immediately on overflow. */
export async function readBoundedStreamBytes(
  stream: ReadableStream<Uint8Array> | null,
  fallbackBuffer: () => Promise<ArrayBuffer>,
  contentLengthHeader: string | null,
  maxBytes: number,
  onTooLarge: () => Error,
): Promise<Uint8Array> {
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader)
    if (Number.isFinite(declared) && declared > maxBytes) throw onTooLarge()
  }
  if (!stream) {
    const buf = new Uint8Array(await fallbackBuffer())
    if (buf.byteLength > maxBytes) throw onTooLarge()
    return buf
  }
  const reader = stream.getReader()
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
        throw onTooLarge()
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

export async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
  onTooLarge: () => Error,
): Promise<string> {
  const data = await readBoundedStreamBytes(
    response.body,
    () => response.arrayBuffer(),
    response.headers.get('content-length'),
    maxBytes,
    onTooLarge,
  )
  return new TextDecoder('utf-8').decode(data)
}

export async function readJson(request: Request, maxBytes = 16 * 1024): Promise<Record<string, unknown>> {
  const tooLarge = () => new HttpError(413, 'too-large', '请求太大。')
  const rawBytes = await readBoundedStreamBytes(
    request.body,
    () => request.arrayBuffer(),
    request.headers.get('content-length'),
    maxBytes,
    tooLarge,
  )
  if (!rawBytes.byteLength) return {}
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes)
  } catch {
    throw new HttpError(400, 'bad-json', '请求格式有误。')
  }
  if (!text.trim()) return {}
  try {
    const v = JSON.parse(text)
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error()
    return v as Record<string, unknown>
  } catch {
    throw new HttpError(400, 'bad-json', '请求格式有误。')
  }
}

export function isLocalHost(request: Request, info?: { localPeer?: boolean }): boolean {
  const host = new URL(request.url).hostname
  const localHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  if (!localHost) return false
  if (info?.localPeer === false) return false
  return true
}

export function randomToken(bytes = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes))
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function sha256Text(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** A filename for Content-Disposition that survives non-ASCII names. */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]+/g, '-').replace(/["\\]/g, '') || 'theme.zip'
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}
