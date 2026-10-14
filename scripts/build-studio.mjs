// Turn packages/engine/src/*.ts into plain ES modules the studio page can load:
// type annotations are stripped (Node's built-in stripTypeScriptTypes, no
// dependencies) and `.ts` import specifiers become `.js`.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.removeAllListeners('warning') // stripTypeScriptTypes is still marked experimental

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'packages/engine/src')
const out = join(root, 'apps/studio/engine')

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
for (const name of readdirSync(src).filter(n => n.endsWith('.ts'))) {
  const js = stripTypeScriptTypes(readFileSync(join(src, name), 'utf8'), { mode: 'strip' })
    .replace(/(from\s+['"]\.\/[^'"]+)\.ts(['"])/g, '$1.js$2')
  writeFileSync(join(out, name.replace(/\.ts$/, '.js')), `// Generated from packages/engine/src/${name} by scripts/build-studio.mjs. Do not edit.\n${js}`)
}
console.log(`studio engine → ${out}`)
