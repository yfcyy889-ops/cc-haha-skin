// Offline program update artifact. It never publishes a GitHub Release.
// npm run pack:manager -- --version 0.1.0-test.1
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareVersions, createManagerUpdate, digest, isUpdatePath } from '../apps/manager/src/update-package.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LICENSE_PATH = /^themes\/([a-z0-9][a-z0-9-]*)\/LICENSE\.txt$/

/**
 * Build an offline manager update ZIP.
 *
 * `licenseMode`:
 * - `'compat'` (default for v0.1.7 transition): omits raw `themes/<id>/LICENSE.txt` entries so
 *   existing v0.1.6 readers (whose allowlist rejects `.txt`) accept the package cleanly, and
 *   bundles every verified license text + SHA-256 into `apps/manager/src/theme-licenses.js`
 *   so v0.1.7's `update-install.ts` and `main.ts` materialize all `LICENSE.txt` files into
 *   the active `app/themes/<id>/` directory.
 * - `'direct'` (`--direct-licenses`, for v0.1.8+ once clients run v0.1.7's allowlist): includes
 *   `themes/<id>/LICENSE.txt` directly in the ZIP.
 * `includeMcp`:
 * - `false` (default for v0.1.6–v0.1.10 auto-update compatibility): omits `apps/mcp/*` so
 *   existing clients whose `isUpdatePath()` allowlist predates MCP still accept the update ZIP.
 *   On first launch after upgrade, `main.ts` calls `restoreBundledMcpIfMissing()` to preserve
 *   any previously installed `apps/mcp/` from `../app.previous/apps/mcp`.
 * - `true` (`--include-mcp`, opt-in for future v0.1.13+ once clients run the MCP allowlist):
 *   bundles `apps/mcp/src` and `apps/mcp/README.md` directly in the ZIP.
 */
export function makeManagerPackage({ version, out, licenseMode = 'compat', includeMcp = false }, repo = ROOT) {
  compareVersions(version, version)
  if (licenseMode !== 'compat' && licenseMode !== 'direct') {
    throw new Error('licenseMode must be "compat" or "direct"')
  }
  const files = []
  const licenses = {}
  const visit = name => {
    const file = join(repo, ...name.split('/'))
    const s = lstatSync(file)
    if (s.isSymbolicLink()) throw new Error('Program packages must not include links')
    if (s.isDirectory()) { for (const child of readdirSync(file).sort()) visit(`${name}/${child}`) }
    else if (s.isFile() && isUpdatePath(name)) {
      const data = new Uint8Array(readFileSync(file))
      const licMatch = LICENSE_PATH.exec(name)
      if (licMatch && licenseMode === 'compat') {
        const text = readFileSync(file, 'utf8')
        licenses[licMatch[1]] = { text, sha256: digest(new TextEncoder().encode(text)) }
        return
      }
      if (name === 'apps/manager/src/theme-licenses.js') return
      files.push({ path: name, data })
    }
  }
  const roots = ['apps/manager/src', 'packages/engine/src', 'themes', 'apps/web/data/official.json']
  if (includeMcp) roots.splice(1, 0, 'apps/mcp/src', 'apps/mcp/README.md')
  for (const name of roots) visit(name)
  if (licenseMode === 'compat' && Object.keys(licenses).length > 0) {
    const ordered = Object.fromEntries(Object.keys(licenses).sort().map(k => [k, licenses[k]]))
    const js = `// Auto-generated transition license bundle for v0.1.6 reader compatibility.\nexport const BUNDLED_THEME_LICENSES = ${JSON.stringify(ordered, null, 2)}\n`
    files.push({ path: 'apps/manager/src/theme-licenses.js', data: new TextEncoder().encode(js) })
  }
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
  return { file, sha256, licenseMode, includeMcp, licenseCount: Object.keys(licenses).length }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    let version, out = join(ROOT, 'dist/updates'), licenseMode = 'compat', includeMcp = false
    for (let i = 2; i < process.argv.length; i++) {
      if (process.argv[i] === '--version') version = process.argv[++i]
      else if (process.argv[i] === '--out') out = resolve(process.argv[++i])
      else if (process.argv[i] === '--direct-licenses') licenseMode = 'direct'
      else if (process.argv[i] === '--compat-licenses') licenseMode = 'compat'
      else if (process.argv[i] === '--include-mcp') includeMcp = true
      else if (process.argv[i] === '--no-mcp') includeMcp = false
      else throw new Error('Use --version <version> [--out <folder>] [--direct-licenses|--compat-licenses] [--include-mcp|--no-mcp]')
    }
    const result = makeManagerPackage({ version, out, licenseMode, includeMcp })
    console.log(`manager update package → ${result.file} (${result.licenseMode})\nSHA-256 ${result.sha256}`)
  } catch (e) { console.error(e.message); process.exitCode = 1 }
}
