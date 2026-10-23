// Offline program update artifact. It never publishes a GitHub Release.
// npm run pack:manager -- --version 0.1.0-test.1
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareVersions, createManagerUpdate, digest, isUpdatePath } from '../apps/manager/src/update-package.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export function makeManagerPackage({ version, out }, repo = ROOT) {
  compareVersions(version, version)
  const files = []
  const visit = name => {
    const file = join(repo, ...name.split('/'))
    const s = lstatSync(file)
    if (s.isSymbolicLink()) throw new Error('Program packages must not include links')
    if (s.isDirectory()) { for (const child of readdirSync(file).sort()) visit(`${name}/${child}`) }
    else if (s.isFile() && isUpdatePath(name)) files.push({ path: name, data: new Uint8Array(readFileSync(file)) })
  }
  for (const name of ['apps/manager/src', 'packages/engine/src', 'themes', 'apps/web/data/official.json']) visit(name)
  let commit
  try {
    // A dirty working tree must not claim to be the bytes of HEAD.
    if (!execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()) {
      commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    }
  } catch { /* source ZIP, no git needed */ }
  const bytes = createManagerUpdate(files, { version, commit })
  mkdirSync(out, { recursive: true })
  const file = join(out, `cc-haha-skin-manager-v${version}.zip`)
  writeFileSync(file, bytes)
  const sha256 = digest(bytes)
  writeFileSync(file + '.sha256', `${sha256}  cc-haha-skin-manager-v${version}.zip\n`)
  return { file, sha256 }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    let version, out = join(ROOT, 'dist/updates')
    for (let i = 2; i < process.argv.length; i++) {
      if (process.argv[i] === '--version') version = process.argv[++i]
      else if (process.argv[i] === '--out') out = resolve(process.argv[++i])
      else throw new Error('Use --version <version> [--out <folder>]')
    }
    const result = makeManagerPackage({ version, out })
    console.log(`manager update package → ${result.file}\nSHA-256 ${result.sha256}`)
  } catch (e) { console.error(e.message); process.exitCode = 1 }
}
