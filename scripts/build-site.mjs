// Build the local site into dist/site (no dependencies, Node 22.18+):
//
//   /              apps/web        home, theme library, theme pages
//   /studio/       apps/studio     the theme studio
//   /engine/       packages/engine, types stripped so the browser loads it as is
//   /data/catalog.json             every theme the library shows
//   /packs/<id>.zip                each theme as the pack you would download
//   /media/<id>/                   each theme's background picture
//
// Official themes come from themes/; demo works from apps/web/data/demo-works.json.
// Every pack is read back with the same reader the studio uses and must pass
// every readability rule, or the build stops.
import { cpSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { freshDir } from './fresh-dir.mjs'

process.removeAllListeners('warning') // type stripping is still marked experimental

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'dist/site')
const E = await import(pathToFileURL(join(root, 'packages/engine/src/index.ts')).href)
const { headersFile } = await import(pathToFileURL(join(root, 'apps/api/security-headers.mjs')).href)

freshDir(out)

/* ── engine → plain ES modules ─────────────────────────────────────── */
const engineSrc = join(root, 'packages/engine/src')
mkdirSync(join(out, 'engine'))
for (const name of readdirSync(engineSrc).filter(n => n.endsWith('.ts'))) {
  const js = stripTypeScriptTypes(readFileSync(join(engineSrc, name), 'utf8'), { mode: 'strip' })
    .replace(/(from\s+['"]\.\/[^'"]+)\.ts(['"])/g, '$1.js$2')
  writeFileSync(join(out, 'engine', name.replace(/\.ts$/, '.js')), `// Generated from packages/engine/src/${name} by scripts/build-site.mjs. Do not edit.\n${js}`)
}

/* ── pages ─────────────────────────────────────────────────────────── */
const notDocs = src => !src.endsWith(`${sep}README.md`)
cpSync(join(root, 'apps/web'), out, { recursive: true, filter: src => notDocs(src) && !src.includes(`${sep}apps${sep}web${sep}data`) })
cpSync(join(root, 'apps/studio'), join(out, 'studio'), { recursive: true, filter: src => notDocs(src) && !src.includes(`${sep}apps${sep}studio${sep}engine`) })

/* ── catalog ───────────────────────────────────────────────────────── */
const readJson = p => JSON.parse(readFileSync(p, 'utf8'))
const official = readJson(join(root, 'apps/web/data/official.json'))
const demo = readJson(join(root, 'apps/web/data/demo-works.json'))

/** Width and height of a WebP or PNG, read from its header; null for anything else. */
function pictureSize(b) {
  const tag = String.fromCharCode(...b.subarray(12, 16))
  if (String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && tag === 'VP8X') {
    return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) }
  }
  if (tag === 'VP8L') {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)
    return { w: 1 + (bits & 0x3fff), h: 1 + ((bits >>> 14) & 0x3fff) }
  }
  if (tag === 'VP8 ') return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff }
  if (b[0] === 0x89 && b[1] === 0x50) {
    const v = new DataView(b.buffer, b.byteOffset)
    return { w: v.getUint32(16), h: v.getUint32(20) }
  }
  return null
}

function folderFiles(dir) {
  const names = readdirSync(dir).filter(n => statSync(join(dir, n)).isFile()).sort((a, b) => (a === 'manifest.json' ? -1 : b === 'manifest.json' ? 1 : a.localeCompare(b)))
  return names.map(n => ({ path: n, data: new Uint8Array(readFileSync(join(dir, n))) }))
}

const packsByid = new Map()
const entries = []
mkdirSync(join(out, 'packs'))
mkdirSync(join(out, 'data'))

async function addTheme(kind, files, extra) {
  const zip = E.writeZip(files, new Date(extra.publishedAt))
  const read = await E.readThemePack(await E.readZip(zip)) // the studio's own reader, on the bytes people download
  const { design, info, picture, stickers, pet } = read
  if (!info?.id) throw new Error(`${extra.source}: the pack has no valid id`)
  const tokens = E.designTokens(design)
  const readability = {}
  for (const v of ['light', 'dark']) {
    const results = E.check(tokens[v])
    const failing = results.filter(r => !r.pass)
    if (failing.length) throw new Error(`${info.id} ${v}: ${failing.map(r => `${r.label} ${r.ratio.toFixed(2)}`).join(', ')}`)
    readability[v] = { pass: results.length, total: results.length }
    if (design.style?.syntax) {
      const bad = E.checkSyntax(E.syntaxColors(tokens[v], v), tokens[v]).filter(r => !r.pass)
      if (bad.length) throw new Error(`${info.id} ${v}: ${bad.map(r => `${r.label} ${r.ratio.toFixed(2)}`).join(', ')}`)
    }
  }
  writeFileSync(join(out, 'packs', `${info.id}.zip`), zip)
  let pic = null
  if (picture) {
    mkdirSync(join(out, 'media', info.id), { recursive: true })
    writeFileSync(join(out, 'media', info.id, picture.file), picture.data)
    pic = { url: `media/${info.id}/${picture.file}`, ...(pictureSize(picture.data) ?? {}) }
  }
  // Stickers and the pet go next to the picture, for the previews.
  const media = f => { mkdirSync(join(out, 'media', info.id), { recursive: true }); writeFileSync(join(out, 'media', info.id, f.file), f.data); return { url: `media/${info.id}/${f.file}`, ...(pictureSize(f.data) ?? {}) } }
  const stickerEntries = (design.stickers ?? []).map((s, i) => ({ ...s, ...media(stickers[i]) }))
  const petEntry = design.pet && pet ? { name: design.pet.name, description: design.pet.description, ...media(pet) } : null
  const license = design.license
  const entry = {
    id: info.id,
    kind,
    name: info.name ?? info.id,
    author: info.author,
    license: { id: license, ...E.LICENSES[license] },
    version: info.version,
    publishedAt: extra.publishedAt,
    defaultVariant: design.mode,
    remixOf: info.remixOf,
    tags: extra.tags ?? [],
    description: extra.description ?? '',
    // Words for the English pages; the theme itself (manifest.json) keeps its own name.
    ...(extra.en ? { en: extra.en } : {}),
    radius: design.radius,
    inputs: { nh: design.nh, nc: design.nc, ah: design.ah, acc: design.acc },
    picture: pic,
    layout: design.background,
    alphas: design.background ? { light: E.layoutAlphas(design.background, 'light'), dark: E.layoutAlphas(design.background, 'dark') } : null,
    tokens,
    code: E.encodeShareCode({ mode: design.mode, nh: design.nh, nc: design.nc, ah: design.ah, acc: design.acc, radius: design.radius }, design.overrides),
    pack: { url: `packs/${info.id}.zip`, bytes: zip.length, sha256: await E.sha256Hex(zip) },
    readability,
    style: design.style ?? null,
    presentation: design.presentation ?? null,
    syntax: design.style?.syntax ? { light: E.syntaxColors(tokens.light, 'light'), dark: E.syntaxColors(tokens.dark, 'dark') } : null,
    effects: design.effects ?? null,
    stickers: stickerEntries,
    pet: petEntry,
  }
  packsByid.set(info.id, { files, read })
  entries.push(entry)
}

const themesDir = join(root, 'themes')
for (const folder of readdirSync(themesDir).filter(n => statSync(join(themesDir, n)).isDirectory()).sort()) {
  const files = folderFiles(join(themesDir, folder))
  const id = readJson(join(themesDir, folder, 'manifest.json')).id
  const meta = official[id] ?? {}
  await addTheme('official', files, { source: `themes/${folder}`, publishedAt: meta.publishedAt ?? '2026-10-14T00:00:00Z', tags: meta.tags, description: meta.description, en: meta.en })
}

for (const work of demo.works) {
  let design, picture = null, remixOf = null, assets = {}
  if (work.base) {
    const base = packsByid.get(work.base)
    if (!base) throw new Error(`${work.id}: base ${work.base} is not an official theme`)
    design = structuredClone(base.read.design)
    design.overrides = { light: {}, dark: {} }
    if (base.read.picture) picture = { data: base.read.picture.data, ext: base.read.picture.file.split('.').pop() }
    assets = { stickers: base.read.stickers, pet: base.read.pet }
    remixOf = { id: base.read.info.id, name: base.read.info.name, author: base.read.info.author }
  } else {
    design = { mode: 'light', nh: 80, nc: 0.01, ah: 38, acc: 0.12, radius: 1, overrides: { light: {}, dark: {} }, background: null }
  }
  Object.assign(design, work.design, { name: work.name, author: work.author, license: work.license, version: '1.0.0', remixOf })
  const files = await E.buildThemePack(design, picture, { createdAt: work.createdAt, id: work.id, createdWith: 'cc-haha-skin 演示数据', ...assets })
  await addTheme('demo', files, { source: `demo ${work.id}`, publishedAt: work.createdAt, tags: work.tags, description: work.description, en: work.en })
}

const catalog = {
  $comment: 'Generated by scripts/build-site.mjs. kind "demo" entries are made-up examples for testing the site.',
  generatedAt: new Date().toISOString(),
  target: 'cc-haha v0.7.9 · 61 个颜色变量',
  tokenOrder: E.TOKEN_ORDER,
  themes: entries,
}
writeFileSync(join(out, 'data/catalog.json'), JSON.stringify(catalog))
writeFileSync(join(out, '_headers'), headersFile()) // security headers on Cloudflare (Workers static assets)
// Served as-is by static hosts, so pages learn there is no backend without a 404 in the console.
// With a backend, /api/* reaches the app first (Node server; run_worker_first on Cloudflare).
mkdirSync(join(out, 'api'))
writeFileSync(join(out, 'api', 'health'), JSON.stringify({ ok: true, api: 0, note: 'static site, no backend' }))
const counts = entries.reduce((m, e) => ({ ...m, [e.kind]: (m[e.kind] ?? 0) + 1 }), {})
console.log(`site → ${out}  (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')})`)
