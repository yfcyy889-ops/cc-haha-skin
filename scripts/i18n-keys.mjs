// Every Chinese string the site, the studio and the API can show, collected
// from the source (the dictionary is apps/web/shared/i18n/en.js):
//
// - first arguments of t('…') in the site and studio scripts
// - Chinese string literals in the API (apps/api/src), the error messages and
//   labels of the engine that pages show, and the pack messages of the pages
//
// Static page text (HTML) is checked in the browser by `npm run check:site`,
// which opens every page in English. `node scripts/i18n-keys.mjs` prints the
// keys the dictionary is missing; scripts/test/i18n.test.mjs fails on them.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const CJK = /[㐀-鿿　-〿！-｠]/
const read = p => readFileSync(join(root, p), 'utf8')
const files = (dir, ext) => readdirSync(join(root, dir)).filter(n => n.endsWith(ext)).map(n => `${dir}/${n}`)

/** The value of a JS string literal written with ' or ", or a ` literal without ${…}. */
function unquote(lit) {
  const q = lit[0]
  const body = lit.slice(1, -1)
  if (q === '`' && body.includes('${')) return null
  return body.replace(/\\(.)/g, (m, c) => ({ n: '\n', t: '\t' })[c] ?? c)
}
const LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g

function stripComments(src) {
  // Good enough for this code base: block comments, and line comments that start a line.
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** Keys passed to t() as literals. */
function tCalls(src) {
  const keys = []
  for (const m of stripComments(src).matchAll(/\bt\(\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)/g)) {
    const v = unquote(m[1])
    if (v && CJK.test(v)) keys.push(v)
  }
  // t(cond ? '…' : '…')
  for (const m of stripComments(src).matchAll(/\bt\(\s*[^'"`()]+?\?\s*('(?:[^'\\\n]|\\.)*')\s*:\s*('(?:[^'\\\n]|\\.)*')/g)) {
    for (const lit of [m[1], m[2]]) { const v = unquote(lit); if (v && CJK.test(v)) keys.push(v) }
  }
  return keys
}

/** Every Chinese literal in a file (for sources whose strings all reach the page). */
function chineseLiterals(src) {
  const keys = []
  for (const m of stripComments(src).matchAll(LITERAL)) {
    const v = unquote(m[0])
    if (v && CJK.test(v)) keys.push(v)
  }
  return keys
}

export async function collectKeys() {
  const keys = new Map() // key → where
  const add = (list, where) => { for (const k of list) if (!keys.has(k)) keys.set(k, where) }

  for (const f of [...files('apps/web/assets', '.js'), ...files('apps/web/shared', '.js'), ...files('apps/studio/src', '.js')]) {
    if (f.endsWith('/lang.js')) continue
    const src = read(f)
    add(tCalls(src), f)
    // Lists translated with .map(… t(l)): their literals are keys too.
    for (const m of src.matchAll(/(PACK_MESSAGES|REPORT_REASONS|KEY_COLORS|ACTIONS|LICENSE_TEXT|SCENES|TEMPLATES)\s*=\s*([\s\S]*?)\n(?:const|let|function|export|\/\*|\(|$)/g)) add(chineseLiterals(m[2]), `${f} ${m[1]}`)
    for (const m of src.matchAll(/const text = (\{[^\n]*\})\[code\] \|\| ('[^']*')/g)) add(chineseLiterals(m[1] + m[2]), `${f} login errors`)
    // Check items and candidates built in the page: { label: '…', detail: '…', detailKey: '…' }
    for (const m of stripComments(src).matchAll(/\b(?:label|detail|detailKey):\s*('(?:[^'\\\n]|\\.)*')/g)) { const v = unquote(m[1]); if (v && CJK.test(v)) add([v], `${f} label/detail`) }
  }
  for (const f of files('apps/api/src', '.ts')) add(chineseLiterals(read(f)), f)

  const E = await import(pathToFileURL(join(root, 'packages/engine/src/index.ts')).href)
  for (const l of Object.values(E.LICENSES)) add([l.label, l.short], 'engine LICENSES')
  const tokens = E.generate({ mode: 'light', nh: 80, nc: 0.01, ah: 38, acc: 0.12, boost: 0 }, 'light')
  add(E.check(tokens).map(r => r.label), 'engine check()')
  add(chineseLiterals(read('packages/engine/src/palette.ts')), 'engine candidates')
  add(chineseLiterals(read('packages/engine/src/share-code.ts')), 'engine share codes')
  for (const m of read('packages/engine/src/theme-file.ts').matchAll(/ThemeFileError\('[\w-]+', ('[^']*')/g)) add([unquote(m[1])], 'engine ThemeFileError')
  return keys
}

/** {placeholders} in a string, sorted. */
export const placeholders = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.removeAllListeners('warning')
  const keys = await collectKeys()
  const dict = (await import(pathToFileURL(join(root, 'apps/web/shared/i18n/en.js')).href)).default
  const missing = [...keys].filter(([k]) => !(k in dict))
  for (const [k, where] of missing) console.log(JSON.stringify(k), ' // ' + where)
  console.error(`${keys.size} keys, ${missing.length} missing from apps/web/shared/i18n/en.js`)
}
