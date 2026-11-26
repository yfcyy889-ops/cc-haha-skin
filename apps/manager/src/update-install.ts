import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { compareVersions, installedVersion, readManagerUpdate } from './update-package.ts'
import { materializeBundledLicenses } from './bundled-licenses.ts'

/** These are all under the install home; personal themes/settings are siblings. */
function paths(home: string) {
  const root = resolve(home)
  return { root, app: join(root, 'app'), backup: join(root, 'app.previous'), updates: join(root, 'updates'), pid: join(root, 'manager.pid') }
}

function plain(path: string, directory: boolean) {
  let s
  try { s = lstatSync(path) } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e }
  if (s.isSymbolicLink() || (directory ? !s.isDirectory() : !s.isFile())) throw new Error('Update path is not a plain file or folder')
}

function prepare(home: string) {
  const p = paths(home)
  plain(p.root, true); plain(p.app, true); plain(p.backup, true); plain(p.updates, true)
  mkdirSync(p.updates, { recursive: true })
  for (const name of ['pending.json', 'pending.zip', 'result.json', 'install.lock']) plain(join(p.updates, name), false)
  return p
}

function atomic(file: string, value: string | Uint8Array) {
  const temp = `${file}.${randomUUID()}.tmp`
  try { writeFileSync(temp, value, { flag: 'wx' }); renameSync(temp, file) }
  finally { if (existsSync(temp)) rmSync(temp) }
}

export function updateResult(home: string): { status: string; version?: string } | null {
  try { const p = prepare(home); return JSON.parse(readFileSync(join(p.updates, 'result.json'), 'utf8')) } catch { return null }
}

export function pendingUpdate(home: string): { version: string; sha256: string } | null {
  try {
    const p = prepare(home)
    const v = JSON.parse(readFileSync(join(p.updates, 'pending.json'), 'utf8'))
    if (typeof v.version !== 'string' || typeof v.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.sha256)) return null
    compareVersions(v.version, v.version)
    return { version: v.version, sha256: v.sha256 }
  } catch { return null }
}

/** Saves the bytes, not an install script. It never changes the running app. */
export async function stageUpdate(home: string, bytes: Uint8Array, current: string) {
  const verified = await readManagerUpdate(bytes)
  if (compareVersions(verified.version, current) <= 0) throw new Error('The update must be newer than the installed version')
  const p = prepare(home)
  if (existsSync(join(p.updates, 'install.lock'))) throw new Error('An update is being installed')
  atomic(join(p.updates, 'pending.zip'), bytes)
  atomic(join(p.updates, 'pending.json'), JSON.stringify({ version: verified.version, sha256: verified.sha256 }) + '\n')
  return { version: verified.version, sha256: verified.sha256 }
}

function alive(pidFile: string): boolean {
  try {
    plain(pidFile, false)
    const pid = Number(readFileSync(pidFile, 'utf8').trim())
    if (!Number.isSafeInteger(pid) || pid <= 0) return false
    try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code !== 'ESRCH' }
  } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false; throw e }
}

export function managerIsRunning(home: string) { return alive(paths(home).pid) }

/** Runs only before main is imported, with cc-haha closed. */
export async function applyPendingUpdate(home: string, options: { rename?: typeof renameSync } = {}): Promise<'none' | 'busy' | 'applied'> {
  const p = prepare(home)
  if (alive(p.pid)) return 'busy'
  const pending = pendingUpdate(home)
  if (!pending && existsSync(p.app)) return 'none'
  const lock = join(p.updates, 'install.lock')
  if (existsSync(lock)) {
    if (alive(lock)) return 'busy'
    rmSync(lock)
  }
  let fd: number
  try { fd = openSync(lock, 'wx') } catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') return 'busy'; throw e }
  writeFileSync(fd, String(process.pid)); closeSync(fd)
  const staging = join(p.updates, `stage-${randomUUID()}`)
  const rename = options.rename ?? renameSync
  let movedOld = false
  try {
    if (!existsSync(p.app) && existsSync(p.backup)) {
      renameSync(p.backup, p.app)
      if (existsSync(join(p.updates, 'pending.json'))) rmSync(join(p.updates, 'pending.json'))
      atomic(join(p.updates, 'result.json'), JSON.stringify({ status: 'rolled-back', version: installedVersion(p.app) }) + '\n')
      return 'none'
    }
    if (!pending) return 'none'
    const archive = await readManagerUpdate(readFileSync(join(p.updates, 'pending.zip')), { expectedHash: pending.sha256, expectedVersion: pending.version })
    if (compareVersions(archive.version, installedVersion(p.app)) <= 0) throw new Error('The update must be newer than the installed version')
    mkdirSync(staging)
    for (const [name, data] of archive.files) {
      const file = resolve(staging, ...name.split('/'))
      if (!file.startsWith(staging + sep)) throw new Error('Unsafe update path')
      mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data, { flag: 'wx' })
    }
    await materializeBundledLicenses(staging)
    plain(p.app, true); plain(p.backup, true)
    if (!existsSync(p.app)) throw new Error('The installed program is missing')
    if (existsSync(p.backup)) rmSync(p.backup, { recursive: true, force: true })
    rename(p.app, p.backup); movedOld = true
    rename(staging, p.app)
    atomic(join(p.updates, 'result.json'), JSON.stringify({ status: 'installed', version: archive.version }) + '\n')
    rmSync(join(p.updates, 'pending.json'))
    rmSync(join(p.updates, 'pending.zip'))
    return 'applied'
  } catch (e) {
    if (movedOld) {
      if (existsSync(p.app)) { plain(p.app, true); rmSync(p.app, { recursive: true, force: true }) }
      renameSync(p.backup, p.app)
    }
    atomic(join(p.updates, 'result.json'), JSON.stringify({ status: 'failed', version: pending?.version }) + '\n')
    // Do not retry a broken update on every launch. Keep the archive for diagnosis.
    if (existsSync(join(p.updates, 'pending.json'))) rmSync(join(p.updates, 'pending.json'))
    throw e
  } finally {
    if (existsSync(staging)) rmSync(staging, { recursive: true, force: true })
    if (existsSync(lock)) rmSync(lock)
  }
}

/** If the new entry point cannot start, a later launch can still run the old app. */
export function restorePreviousUpdate(home: string) {
  const p = prepare(home)
  if (!existsSync(p.backup)) return
  if (existsSync(p.app)) rmSync(p.app, { recursive: true, force: true })
  renameSync(p.backup, p.app)
  atomic(join(p.updates, 'result.json'), JSON.stringify({ status: 'rolled-back', version: installedVersion(p.app) }) + '\n')
}
