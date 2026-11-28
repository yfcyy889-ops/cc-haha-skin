import { execFile } from 'node:child_process'
import { isIP } from 'node:net'
import { compareVersions, UPDATE_LIMITS, UPDATE_REPO } from './update-package.ts'

const MAX_UPDATE_REDIRECTS = 5
const GITHUB_USERCONTENT_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.githubusercontent\.com$/

/**
 * Strictly validate any URL (initial or redirect target) before fetching update metadata or assets.
 * Requires HTTPS, rejects credentials and IP literals, and allowlists GitHub release hosts only.
 */
export function isAllowedUpdateUrl(raw: string, base?: string): URL | null {
  let u: URL
  try {
    u = base ? new URL(raw, base) : new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'https:') return null
  if (u.username || u.password) return null
  const host = u.hostname.toLowerCase()
  if (!host || host.endsWith('.')) return null
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  if (isIP(bareHost) !== 0) return null
  if (host === 'api.github.com' || host === 'github.com' || GITHUB_USERCONTENT_HOST.test(host)) {
    return u
  }
  return null
}

export type UpdateRelease = { version: string; notes: string; assetId: number; size: number; sha256: string; url: string }
export type UpdateSource = { latest(): Promise<UpdateRelease | null>; download(release: UpdateRelease, progress?: (bytes: number) => void): Promise<Uint8Array> }
export class UpdateSourceError extends Error {
  code: string
  constructor(code: string) { super(code); this.code = code }
}

export function selectRelease(raw: unknown): UpdateRelease | null {
  if (!raw || typeof raw !== 'object') throw new UpdateSourceError('invalid-release')
  const r = raw as Record<string, unknown>
  if (r.draft === true || r.prerelease === true) return null
  if (typeof r.tag_name !== 'string') throw new UpdateSourceError('invalid-version')
  const version = r.tag_name.replace(/^v/, '')
  compareVersions(version, version)
  if (version.split('+')[0].includes('-')) return null
  const name = `cc-haha-skin-manager-v${version}.zip`
  const assets = Array.isArray(r.assets) ? r.assets : []
  const matches = assets.filter(a => a && a.name === name && a.state === 'uploaded')
  if (matches.length !== 1) throw new UpdateSourceError('missing-update-package')
  const a = matches[0]
  if (typeof a.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(a.digest)) throw new UpdateSourceError('missing-checksum-digest')
  const url = `https://github.com/${UPDATE_REPO}/releases/download/${encodeURIComponent(r.tag_name)}/${name}`
  if (a.browser_download_url !== url) throw new UpdateSourceError('invalid-source-URL')
  if (!Number.isSafeInteger(a.id) || a.id <= 0 || !Number.isSafeInteger(a.size) || a.size <= 0 || a.size > UPDATE_LIMITS.maxArchiveBytes) throw new UpdateSourceError('update-too-large')
  return { version, notes: typeof r.body === 'string' ? r.body.slice(0, 6000) : '', assetId: a.id, size: a.size, sha256: a.digest.slice(7), url }
}

type PrivateRead = (path: string, binary: boolean) => Promise<Uint8Array>

/** Reuses gh's own credential store; never requests or reads a token. Optional. */
export const readGithubWithCli: PrivateRead = (path, binary) => new Promise((resolve, reject) => {
  const env: NodeJS.ProcessEnv = { ...process.env, GH_PROMPT_DISABLED: '1' }
  delete env.GH_DEBUG
  delete env.GH_FORCE_TTY
  execFile('gh', ['api', '--hostname', 'github.com', path, '-H', `Accept: ${binary ? 'application/octet-stream' : 'application/vnd.github+json'}`], {
    env, encoding: 'buffer', windowsHide: true, timeout: 25_000,
    maxBuffer: binary ? UPDATE_LIMITS.maxArchiveBytes + 1 : 512 * 1024,
  }, (error, stdout, stderr) => {
    // Raw stderr may contain gh diagnostics: do not forward it into app logs/UI.
    if (error) { reject(new UpdateSourceError(/HTTP 404/.test(String(stderr)) ? 'not-found' : 'private-or-unavailable')); return }
    resolve(new Uint8Array(stdout))
  })
})

export class GithubUpdateSource implements UpdateSource {
  #fetch: typeof fetch
  #private: PrivateRead
  constructor(options: { fetchImpl?: typeof fetch; privateRead?: PrivateRead } = {}) {
    this.#fetch = options.fetchImpl ?? fetch
    this.#private = options.privateRead ?? readGithubWithCli
  }

  async #public(url: string, max: number, binary: boolean, progress?: (bytes: number) => void) {
    let current = isAllowedUpdateUrl(url)
    if (!current) throw new UpdateSourceError('invalid-source-URL')
    let response: Response | null = null
    for (let hop = 0; ; hop++) {
      const res = await this.#fetch(current.href, {
        headers: { Accept: binary ? 'application/octet-stream' : 'application/vnd.github+json', 'User-Agent': 'cc-haha-skin-updater' },
        signal: AbortSignal.timeout(15_000),
        redirect: 'manual',
        credentials: 'omit',
      })
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {})
        if (hop >= MAX_UPDATE_REDIRECTS) throw new UpdateSourceError('too-many-redirects')
        const loc = res.headers.get('location')
        if (!loc) throw new UpdateSourceError('invalid-source-URL')
        const next = isAllowedUpdateUrl(loc, current.href)
        if (!next) throw new UpdateSourceError('invalid-source-URL')
        current = next
        continue
      }
      response = res
      break
    }
    if (!response.ok) throw new UpdateSourceError(response.status === 404 ? 'not-found' : 'network')
    if (!response.body || Number(response.headers.get('content-length')) > max) throw new UpdateSourceError('update-too-large')
    const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break
        total += value.length
        if (total > max) { await reader.cancel(); throw new UpdateSourceError('update-too-large') }
        chunks.push(value); progress?.(total)
      }
    } finally { reader.releaseLock() }
    const bytes = new Uint8Array(total); let at = 0
    for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length }
    return bytes
  }

  async latest(): Promise<UpdateRelease | null> {
    const path = `repos/${UPDATE_REPO}/releases/latest`
    let bytes: Uint8Array
    try { bytes = await this.#public(`https://api.github.com/${path}`, 512 * 1024, false) }
    catch (publicError) {
      if (publicError instanceof UpdateSourceError && publicError.code === 'not-found') {
        try { await this.#public(`https://api.github.com/repos/${UPDATE_REPO}`, 512 * 1024, false); return null }
        catch { /* Private or unavailable: try the optional signed-in CLI. */ }
      }
      try { bytes = await this.#private(path, false) }
      catch (error) {
        // A readable repository with no latest Release is different from an
        // inaccessible/private repository. Never call either "up to date".
        if (!(error instanceof UpdateSourceError) || error.code !== 'not-found') throw new UpdateSourceError('private-or-unavailable')
        try { await this.#private(`repos/${UPDATE_REPO}`, false) } catch { throw new UpdateSourceError('private-or-unavailable') }
        return null
      }
    }
    return selectRelease(JSON.parse(new TextDecoder().decode(bytes)))
  }

  async download(release: UpdateRelease, progress?: (bytes: number) => void) {
    if (!release.url.startsWith(`https://github.com/${UPDATE_REPO}/releases/download/`) || !Number.isSafeInteger(release.assetId)) throw new UpdateSourceError('invalid-source-URL')
    let bytes: Uint8Array
    try { bytes = await this.#public(release.url, UPDATE_LIMITS.maxArchiveBytes, true, progress) }
    catch (error) {
      if (error instanceof UpdateSourceError && (error.code === 'update-too-large' || error.code === 'invalid-source-URL' || error.code === 'too-many-redirects')) throw error
      bytes = await this.#private(`repos/${UPDATE_REPO}/releases/assets/${release.assetId}`, true)
      progress?.(bytes.length)
    }
    if (bytes.length !== release.size || bytes.length > UPDATE_LIMITS.maxArchiveBytes) throw new UpdateSourceError('update-size-mismatch')
    return bytes
  }
}
