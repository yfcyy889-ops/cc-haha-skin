import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'

let cachedEsbuild

function loadEsbuild(repoRoot) {
  if (cachedEsbuild !== undefined) return cachedEsbuild
  const parent = dirname(resolve(repoRoot))
  const candidates = [
    process.env.CC_HAHA_ESBUILD_PATH,
    join(repoRoot, '.deploy', 'wrangler', 'node_modules', 'esbuild', 'lib', 'main.js'),
    join(parent, 'cc-haha-skin', '.deploy', 'wrangler', 'node_modules', 'esbuild', 'lib', 'main.js'),
  ].filter(Boolean)
  const req = createRequire(import.meta.url)
  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        cachedEsbuild = req(p)
        return cachedEsbuild
      } catch { /* try next */ }
    }
  }
  try {
    cachedEsbuild = req('esbuild')
    return cachedEsbuild
  } catch {
    cachedEsbuild = null
    return null
  }
}

/**
 * Zero-dependency lexical fallback minifier for JS:
 * strips // and /* comments and trims blank lines/leading indentation while preserving
 * single/double-quoted strings, template literals (including nested ${...}), and regex literals.
 */
export function lexicalMinifyJs(source) {
  const n = source.length
  let out = ''
  let i = 0
  let prevNonSpace = ''
  let prevWord = ''
  const regexAllowedBefore = new Set(['', '(', '[', '{', ',', ';', '=', ':', '!', '&', '|', '?', '+', '-', '*', '%', '~', '^', '<', '>', '\n'])
  const regexKeywords = new Set(['return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await', 'else', 'do'])

  const readString = q => {
    let s = q
    i++
    while (i < n) {
      const c = source[i]
      s += c
      i++
      if (c === '\\' && i < n) { s += source[i]; i++; continue }
      if (c === q) break
    }
    return s
  }

  const readTemplate = () => {
    let s = '`'
    i++
    while (i < n) {
      const c = source[i]
      if (c === '\\' && i + 1 < n) { s += c + source[i + 1]; i += 2; continue }
      if (c === '`') { s += '`'; i++; break }
      if (c === '$' && source[i + 1] === '{') {
        s += '${'
        i += 2
        let depth = 1
        while (i < n && depth > 0) {
          const tc = source[i]
          if (tc === "'" || tc === '"') { s += readString(tc); continue }
          if (tc === '`') { s += readTemplate(); continue }
          if (tc === '/' && source[i + 1] === '/') {
            i += 2
            while (i < n && source[i] !== '\n') i++
            continue
          }
          if (tc === '/' && source[i + 1] === '*') {
            i += 2
            while (i + 1 < n && !(source[i] === '*' && source[i + 1] === '/')) i++
            i += 2
            continue
          }
          if (tc === '{') depth++
          else if (tc === '}') depth--
          s += tc
          i++
        }
        continue
      }
      s += c
      i++
    }
    return s
  }

  while (i < n) {
    const ch = source[i]
    const next = source[i + 1]
    if (ch === "'" || ch === '"') {
      out += readString(ch)
      prevNonSpace = ch
      prevWord = ''
      continue
    }
    if (ch === '`') {
      out += readTemplate()
      prevNonSpace = '`'
      prevWord = ''
      continue
    }
    if (ch === '/' && next === '/') {
      i += 2
      while (i < n && source[i] !== '\n') i++
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i + 1 < n && !(source[i] === '*' && source[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }
    if (ch === '/' && (regexAllowedBefore.has(prevNonSpace) || regexKeywords.has(prevWord))) {
      let s = '/'
      i++
      let inClass = false
      while (i < n) {
        const rc = source[i]
        s += rc
        i++
        if (rc === '\\' && i < n) { s += source[i]; i++; continue }
        if (rc === '[') inClass = true
        else if (rc === ']') inClass = false
        else if (rc === '/' && !inClass) break
      }
      while (i < n && /[a-z]/i.test(source[i])) { s += source[i]; i++ }
      out += s
      prevNonSpace = '/'
      prevWord = ''
      continue
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      let w = ''
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) { w += source[i]; i++ }
      out += w
      prevNonSpace = w[w.length - 1]
      prevWord = w
      continue
    }
    if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
      prevNonSpace = ch
      prevWord = ''
    }
    out += ch
    i++
  }

  return out
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .join('\n') + '\n'
}

/** Zero-dependency safe CSS comment & blank-line stripper preserving quoted strings and data URIs. */
export function lexicalMinifyCss(source) {
  let out = ''
  let i = 0
  const n = source.length
  while (i < n) {
    const ch = source[i]
    if (ch === "'" || ch === '"') {
      const q = ch
      out += ch
      i++
      while (i < n) {
        const c = source[i]
        out += c
        i++
        if (c === '\\' && i < n) { out += source[i]; i++; continue }
        if (c === q) break
      }
      continue
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2
      while (i + 1 < n && !(source[i] === '*' && source[i + 1] === '/')) i++
      i += 2
      continue
    }
    out += ch
    i++
  }
  return out
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .join('\n') + '\n'
}

/** Minify a single JS string using esbuild AST minification if present, else lexical fallback. */
export function minifyJs(code, { repoRoot, forceLexical = false } = {}) {
  const esb = forceLexical ? null : loadEsbuild(repoRoot || process.cwd())
  if (esb) {
    const res = esb.transformSync(code, {
      loader: 'js',
      format: 'esm',
      target: 'es2022',
      minify: true,
      legalComments: 'none',
      sourcemap: false,
    })
    return { code: res.code, mode: 'esbuild' }
  }
  return { code: lexicalMinifyJs(code), mode: 'lexical' }
}

/** Minify a single CSS string using esbuild if present, else lexical fallback. */
export function minifyCss(code, { repoRoot, forceLexical = false } = {}) {
  const esb = forceLexical ? null : loadEsbuild(repoRoot || process.cwd())
  if (esb) {
    const res = esb.transformSync(code, {
      loader: 'css',
      minify: true,
      legalComments: 'none',
      sourcemap: false,
    })
    return { code: res.code, mode: 'esbuild' }
  }
  return { code: lexicalMinifyCss(code), mode: 'lexical' }
}

/** Recursively minify all .js and .css files in dist/site and strip any .map files. */
export function minifySiteDir(siteDir, { repoRoot } = {}) {
  let jsFiles = 0
  let cssFiles = 0
  let removedMaps = 0
  let bytesBefore = 0
  let bytesAfter = 0
  let mode = 'lexical'

  const walk = dir => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      const st = statSync(full)
      if (st.isDirectory()) {
        walk(full)
        continue
      }
      const ext = extname(name).toLowerCase()
      if (ext === '.map') {
        rmSync(full, { force: true })
        removedMaps++
        continue
      }
      if (ext === '.js' || ext === '.css') {
        const raw = readFileSync(full, 'utf8')
        bytesBefore += Buffer.byteLength(raw, 'utf8')
        const res = ext === '.js' ? minifyJs(raw, { repoRoot }) : minifyCss(raw, { repoRoot })
        mode = res.mode
        writeFileSync(full, res.code, 'utf8')
        bytesAfter += Buffer.byteLength(res.code, 'utf8')
        if (ext === '.js') jsFiles++
        else cssFiles++
      }
    }
  }

  walk(siteDir)
  const savedPct = bytesBefore > 0 ? Math.round(((bytesBefore - bytesAfter) / bytesBefore) * 1000) / 10 : 0
  return { mode, jsFiles, cssFiles, removedMaps, bytesBefore, bytesAfter, savedPct }
}
