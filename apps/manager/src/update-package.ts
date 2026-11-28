import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PACK_LIMITS, readZip, writeZip, type PackFile } from '../../../packages/engine/src/pack.ts'

export const UPDATE_REPO = 'yfcyy889-ops/cc-haha-skin'
export const UPDATE_LIMITS = { ...PACK_LIMITS, maxEntries: 512 }
export const VERSION_PATH = 'apps/manager/version.json'
const MANIFEST = 'manager-update.json'
const FORMAT = 'cc-haha-skin-manager-update'
const REQUIRED = [
  'apps/manager/src/main.ts', 'apps/manager/src/run.ts', 'apps/manager/src/updates.ts',
  'apps/manager/src/update-package.ts', 'apps/manager/src/update-install.ts',
  'packages/engine/src/index.ts', 'apps/web/data/official.json', VERSION_PATH,
]
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
export const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

function versionParts(version: string) {
  if (typeof version !== 'string' || version.length > 80) throw new Error('Invalid version')
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(version)
  if (!m) throw new Error('Invalid version')
  const core = m.slice(1, 4).map(Number)
  const pre = m[4]?.split('.') ?? []
  if (core.some(n => !Number.isSafeInteger(n)) || pre.some(s => /^\d+$/.test(s) && (s.length > 1 && s[0] === '0' || !Number.isSafeInteger(Number(s))))) throw new Error('Invalid version')
  return { core, pre }
}

/** SemVer precedence; build metadata does not make an installed version older. */
export function compareVersions(a: string, b: string): number {
  const x = versionParts(a), y = versionParts(b)
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] > y.core[i] ? 1 : -1
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i]
    if (p === undefined || q === undefined) return p === q ? 0 : p === undefined ? -1 : 1
    if (p === q) continue
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q)
    if (pn !== qn) return pn ? -1 : 1
    return (pn ? Number(p) > Number(q) : p > q) ? 1 : -1
  }
  return 0
}

/** Exactly the program paths shipped by the installer, never user data or scripts. */
export function isUpdatePath(path: string): boolean {
  if (typeof path !== 'string' || path.length > 180 || /[\\:\s\u0000-\u001f]/.test(path)) return false
  if (path.split('/').some(s => !s || s === '.' || s === '..' || /[. ]$/.test(s) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))) return false
  return path === VERSION_PATH || path === 'apps/web/data/official.json'
    || path === 'apps/mcp/README.md'
    || /^(apps\/manager|packages\/engine)\/src\/[a-z0-9][a-z0-9-]*\.(ts|js)$/.test(path)
    || /^apps\/mcp\/src\/[a-z0-9][a-z0-9-]*\.ts$/.test(path)
    || /^themes\/[a-z0-9][a-z0-9-]*\/(?:[a-z0-9][a-z0-9._-]*\.(json|webp|png|jpg|jpeg)|LICENSE\.txt)$/.test(path)
}

function validateFiles(files: PackFile[]) {
  if (!files.length || files.length + 1 > UPDATE_LIMITS.maxEntries) throw new Error('Too many update files')
  const seen = new Set<string>()
  let total = 0
  for (const f of files) {
    if (!isUpdatePath(f.path) || seen.has(f.path.toLowerCase())) throw new Error('Unsafe or duplicate update path')
    seen.add(f.path.toLowerCase())
    total += f.data.length
    if (f.data.length > UPDATE_LIMITS.maxEntryBytes || total > UPDATE_LIMITS.maxTotalBytes) throw new Error('Update files are too large')
  }
  for (const name of REQUIRED) if (!seen.has(name)) throw new Error(`Missing update file: ${name}`)
  if (!files.some(f => /^themes\/[^/]+\/theme.json$/.test(f.path))) throw new Error('Missing official themes')
}

export function createManagerUpdate(input: PackFile[], info: { version: string; commit?: string }): Uint8Array {
  versionParts(info.version)
  if (info.commit && !/^[a-f0-9]{40}$/.test(info.commit)) throw new Error('Invalid commit')
  const files = input.filter(f => f.path !== VERSION_PATH).map(f => ({ ...f }))
  files.push({ path: VERSION_PATH, data: encoder.encode(JSON.stringify({ version: info.version, commit: info.commit ?? null, updateProtocol: 1 }) + '\n') })
  validateFiles(files)
  files.sort((a, b) => a.path.localeCompare(b.path))
  const manifest = { format: FORMAT, formatVersion: 1, repository: UPDATE_REPO, version: info.version, files: files.map(f => ({ path: f.path, bytes: f.data.length, sha256: digest(f.data) })) }
  const zip = writeZip([{ path: MANIFEST, data: encoder.encode(JSON.stringify(manifest) + '\n') }, ...files])
  if (zip.length > UPDATE_LIMITS.maxArchiveBytes) throw new Error('Update archive is too large')
  return zip
}

export async function readManagerUpdate(bytes: Uint8Array, expected: { expectedHash?: string; expectedVersion?: string } = {}) {
  const hash = digest(bytes)
  if (expected.expectedHash && hash !== expected.expectedHash) throw new Error('Update checksum mismatch')
  const contents = await readZip(bytes, UPDATE_LIMITS)
  const raw = contents.get(MANIFEST)
  if (!raw || raw.length > 256 * 1024) throw new Error('Missing or oversized update manifest')
  const m = JSON.parse(decoder.decode(raw))
  if (m?.format !== FORMAT || m.formatVersion !== 1 || m.repository !== UPDATE_REPO || !Array.isArray(m.files)) throw new Error('Invalid update manifest')
  versionParts(m.version)
  if (expected.expectedVersion && m.version !== expected.expectedVersion) throw new Error('Update version mismatch')
  contents.delete(MANIFEST)
  const files = [...contents].map(([path, data]) => ({ path, data }))
  validateFiles(files)
  if (m.files.length !== contents.size) throw new Error('Unexpected update files')
  const seen = new Set<string>()
  for (const f of m.files) {
    if (!f || typeof f.path !== 'string' || seen.has(f.path) || !contents.has(f.path)) throw new Error('Invalid update files')
    seen.add(f.path)
    const data = contents.get(f.path)!
    if (f.bytes !== data.length || f.sha256 !== digest(data)) throw new Error('Update file checksum mismatch')
  }
  const version = JSON.parse(decoder.decode(contents.get(VERSION_PATH)!))
  if (version.version !== m.version || version.updateProtocol !== 1) throw new Error('Update version mismatch')
  return { version: m.version as string, files: contents, sha256: hash }
}

export function installedVersion(root: string): string {
  try {
    const v = JSON.parse(readFileSync(join(root, VERSION_PATH), 'utf8')).version
    versionParts(v)
    return v
  } catch { return '0.0.0' }
}
