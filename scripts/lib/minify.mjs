import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'

const cachedEsbuildByKey = new Map()

function loadEsbuild(repoRoot) {
  const rootResolved = resolve(repoRoot || process.cwd())
  const cacheKey = `${rootResolved}|${process.env.CC_HAHA_ESBUILD_PATH ?? ''}`
  if (cachedEsbuildByKey.has(cacheKey)) return cachedEsbuildByKey.get(cacheKey)
  const parent = dirname(rootResolved)
  const candidates = [
    process.env.CC_HAHA_ESBUILD_PATH,
    join(rootResolved, '.deploy', 'wrangler', 'node_modules', 'esbuild', 'lib', 'main.js'),
    join(parent, 'cc-haha-skin', '.deploy', 'wrangler', 'node_modules', 'esbuild', 'lib', 'main.js'),
  ].filter(Boolean)
  const req = createRequire(import.meta.url)
  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        const mod = req(p)
        cachedEsbuildByKey.set(cacheKey, mod)
        return mod
      } catch { /* try next */ }
    }
  }
  try {
    const mod = req('esbuild')
    cachedEsbuildByKey.set(cacheKey, mod)
    return mod
  } catch {
    cachedEsbuildByKey.set(cacheKey, null)
    return null
  }
}

/**
 * Zero-dependency lexical fallback minifier for JS:
 * strips // and /* comments and trims blank lines/leading indentation outside template literals
 * while preserving single/double-quoted strings, multiline template literals (including nested ${...}
 * with regex literals inside expressions), and regex literals.
 */
export function lexicalMinifyJs(source) {
  const n = source.length
  const lines = []
  let lineBuf = ''
  let i = 0
  let prevNonSpace = ''
  let prevWord = ''
  const regexAllowedBefore = new Set(['', '(', '[', '{', ',', ';', '=', ':', '!', '&', '|', '?', '+', '-', '*', '%', '~', '^', '<', '>', '\n'])
  const regexKeywords = new Set(['return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await', 'else', 'do'])

  const flushLine = () => {
    const trimmed = lineBuf.trim()
    if (trimmed) lines.push(trimmed)
    lineBuf = ''
  }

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

  const readRegex = () => {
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
        let innerPrevNonSpace = '{'
        let innerPrevWord = ''
        while (i < n && depth > 0) {
          const tc = source[i]
          if (tc === "'" || tc === '"') {
            s += readString(tc)
            innerPrevNonSpace = tc
            innerPrevWord = ''
            continue
          }
          if (tc === '`') {
            s += readTemplate()
            innerPrevNonSpace = '`'
            innerPrevWord = ''
            continue
          }
          if (tc === '/' && source[i + 1] === '/') {
            i += 2
            while (i < n && source[i] !== '\n') i++
            continue
          }
          if (tc === '/' && source[i + 1] === '*') {
            i += 2
            while (i + 1 < n && !(source[i] === '*' && source[i + 1] === '/')) i++
            i += 2
            s += ' '
            continue
          }
          if (tc === '/' && (regexAllowedBefore.has(innerPrevNonSpace) || regexKeywords.has(innerPrevWord))) {
            s += readRegex()
            innerPrevNonSpace = '/'
            innerPrevWord = ''
            continue
          }
          if (/[A-Za-z0-9_$]/.test(tc)) {
            let w = ''
            while (i < n && /[A-Za-z0-9_$]/.test(source[i])) { w += source[i]; i++ }
            s += w
            innerPrevNonSpace = w[w.length - 1]
            innerPrevWord = w
            continue
          }
          if (tc === '{') depth++
          else if (tc === '}') depth--
          if (tc !== ' ' && tc !== '\t' && tc !== '\r') {
            innerPrevNonSpace = tc
            innerPrevWord = ''
          }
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
      lineBuf += readString(ch)
      prevNonSpace = ch
      prevWord = ''
      continue
    }
    if (ch === '`') {
      lineBuf += readTemplate()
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
      lineBuf += ' '
      continue
    }
    if (ch === '/' && (regexAllowedBefore.has(prevNonSpace) || regexKeywords.has(prevWord))) {
      lineBuf += readRegex()
      prevNonSpace = '/'
      prevWord = ''
      continue
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      let w = ''
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) { w += source[i]; i++ }
      lineBuf += w
      prevNonSpace = w[w.length - 1]
      prevWord = w
      continue
    }
    if (ch === '\r') {
      i++
      continue
    }
    if (ch === '\n') {
      flushLine()
      prevNonSpace = '\n'
      prevWord = ''
      i++
      continue
    }
    if (ch !== ' ' && ch !== '\t') {
      prevNonSpace = ch
      prevWord = ''
    }
    lineBuf += ch
    i++
  }
  flushLine()

  return lines.join('\n') + '\n'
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
      out += ' '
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

/**
 * Recursively minify all .js and .css files in dist/site and strip any .map files.
 * Fails closed when `esbuild` is unavailable unless `allowFallback: true` is explicitly passed.
 */
export function minifySiteDir(siteDir, { repoRoot, allowFallback = false } = {}) {
  const esb = loadEsbuild(repoRoot || process.cwd())
  if (!esb && !allowFallback) {
    throw new Error('esbuild is required for minifySiteDir() (install esbuild or pass { allowFallback: true } explicitly).')
  }
  let jsFiles = 0
  let cssFiles = 0
  let removedMaps = 0
  let bytesBefore = 0
  let bytesAfter = 0
  let mode = esb ? 'esbuild' : 'lexical'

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
