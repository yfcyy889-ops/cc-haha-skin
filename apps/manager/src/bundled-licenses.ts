// Materializes verified official theme LICENSE.txt files from the transition bundle
// (`apps/manager/src/theme-licenses.js`) when an update package was produced in v0.1.6-reader
// compatibility mode (where older readers reject raw .txt paths under themes/<id>/).
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const SLUG = /^[a-z0-9][a-z0-9-]*$/
const SHA256 = /^[a-f0-9]{64}$/
const encoder = new TextEncoder()

function sha256Text(text: string): string {
  return createHash('sha256').update(encoder.encode(text)).digest('hex')
}

export async function materializeBundledLicenses(appRoot: string): Promise<string[]> {
  const root = resolve(appRoot)
  const bundlePath = join(root, 'apps', 'manager', 'src', 'theme-licenses.js')
  if (!existsSync(bundlePath)) return []
  const st = lstatSync(bundlePath)
  if (st.isSymbolicLink() || !st.isFile()) return []

  let mod: { BUNDLED_THEME_LICENSES?: Record<string, { text?: unknown; sha256?: unknown }> }
  try {
    mod = await import(`${pathToFileURL(bundlePath).href}?t=${st.mtimeMs}`)
  } catch {
    return []
  }
  const map = mod?.BUNDLED_THEME_LICENSES
  if (!map || typeof map !== 'object') return []

  const written: string[] = []
  for (const [slug, entry] of Object.entries(map)) {
    if (!SLUG.test(slug) || !entry || typeof entry.text !== 'string' || typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256)) {
      continue
    }
    if (sha256Text(entry.text) !== entry.sha256) continue
    const themeDir = join(root, 'themes', slug)
    if (!existsSync(themeDir)) continue
    const dirStat = lstatSync(themeDir)
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue
    const dest = join(themeDir, 'LICENSE.txt')
    if (existsSync(dest)) {
      const destStat = lstatSync(dest)
      if (destStat.isSymbolicLink() || !destStat.isFile()) continue
      if (sha256Text(readFileSync(dest, 'utf8')) === entry.sha256) continue
    }
    writeFileSync(dest, entry.text, 'utf8')
    written.push(`themes/${slug}/LICENSE.txt`)
  }
  return written
}
