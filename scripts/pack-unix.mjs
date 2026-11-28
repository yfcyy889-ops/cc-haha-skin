// macOS & Linux per-user installer bundle:
//
//   npm run pack:unix -- --version 0.1.0 [--out dist/unix]
//
// -> dist/unix/
//     cc-haha-skin-unix-v0.1.0.zip
//     cc-haha-skin-unix-v0.1.0.zip.sha256
//
// Carries the same manager payload as pack-windows.mjs plus unix/install.sh and
// unix/uninstall.sh. Pure Node (zero external tar/zip dependencies, no network).
import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeZip } from '../packages/engine/src/pack.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

export const UNIX_PAYLOAD = [
  'apps/manager/src',
  'apps/manager/version.json',
  'apps/manager/unix',
  'apps/mcp/src',
  'apps/mcp/README.md',
  'packages/engine/src',
  'themes',
  'apps/web/data/official.json',
  'LICENSE',
  'ASSETS-LICENSE.md',
]

const sha256 = data => createHash('sha256').update(data).digest('hex')

const LF_TEXT_EXT = /\.(?:ts|tsx|js|mjs|cjs|json|md|txt|sh|css|html|svg|yml|yaml)$/i
const LF_TEXT_NAMES = new Set(['LICENSE'])
function copyNormalized(from, to, relPosix) {
  const name = relPosix.split('/').pop() ?? ''
  if (LF_TEXT_EXT.test(name) || LF_TEXT_NAMES.has(name)) {
    const raw = readFileSync(from, 'utf8').replace(/\r\n/g, '\n')
    writeFileSync(to, raw, 'utf8')
    return
  }
  cpSync(from, to)
}

export function stageUnixPayload(dir, repo = ROOT, version, lstat = lstatSync) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const copied = []
  const visit = rel => {
    const from = join(repo, rel), s = lstat(from)
    if (s.isSymbolicLink()) throw new Error(`links are not shipped: ${rel}`)
    if (s.isDirectory()) {
      for (const child of readdirSync(from).sort()) visit(join(rel, child))
      return
    }
    const posix = rel.split(sep).join('/')
    mkdirSync(dirname(join(dir, rel)), { recursive: true })
    copyNormalized(from, join(dir, rel), posix)
    copied.push(posix)
  }
  for (const p of UNIX_PAYLOAD) {
    if (!existsSync(join(repo, p))) throw new Error(`missing from repository: ${p}`)
    visit(p.split('/').join(sep))
  }
  if (version !== undefined) {
    const metadata = join(dir, 'apps', 'manager', 'version.json')
    const info = JSON.parse(readFileSync(metadata, 'utf8'))
    writeFileSync(metadata, JSON.stringify({ ...info, version }, null, 2) + '\n')
  }
  return copied
}

export function packUnix({ version, out = join(ROOT, 'dist', 'unix') }, repo = ROOT) {
  if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.\d+)?)?$/.test(String(version))) {
    throw new Error('Give a semantic version, e.g. --version 0.1.0')
  }
  mkdirSync(out, { recursive: true })
  const stage = join(out, 'stage-unix')
  const files = stageUnixPayload(stage, repo, version)
  const top = `cc-haha-skin-unix-v${version}`
  const entries = files.map(f => ({
    path: `${top}/${f}`,
    data: new Uint8Array(readFileSync(join(stage, f))),
  }))
  const zipBytes = writeZip(entries)
  const zipFile = join(out, `${top}.zip`)
  writeFileSync(zipFile, zipBytes)
  const sum = sha256(zipBytes)
  writeFileSync(zipFile + '.sha256', `${sum}  ${relative(dirname(zipFile), zipFile)}\n`)
  rmSync(stage, { recursive: true, force: true })
  return { zip: zipFile, sha256: sum, files }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  let version = null, out = join(ROOT, 'dist', 'unix')
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--version') version = args[++i]
    else if (args[i] === '--out') out = args[++i]
    else throw new Error(`Unknown option: ${args[i]}`)
  }
  const res = packUnix({ version, out })
  console.log(`unix download → ${res.zip} (${res.files.length} files, sha256 ${res.sha256.slice(0, 12)}…)`)
}
