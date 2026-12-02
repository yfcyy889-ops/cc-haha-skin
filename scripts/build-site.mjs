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
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { freshDir } from './fresh-dir.mjs'
import { minifySiteDir } from './lib/minify.mjs'
import { syncSiteDownloads } from './sync-downloads.mjs'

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
const notDocs = src => !src.endsWith(`${sep}README.md`) && !src.endsWith(`${sep}LICENSE`)
cpSync(join(root, 'apps/web'), out, { recursive: true, filter: src => notDocs(src) && !src.includes(`${sep}apps${sep}web${sep}data`) })
cpSync(join(root, 'apps/studio'), join(out, 'studio'), { recursive: true, filter: src => notDocs(src) && !src.includes(`${sep}apps${sep}studio${sep}engine`) })

const SITE_ORIGIN = 'https://cc-haha-skin.com'

// Inject consistent Open Graph & Twitter Card tags into every built HTML page (local asset only, no third-party requests).
function injectSocialMeta(relPath) {
  const full = join(out, relPath)
  let html = readFileSync(full, 'utf8')
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/)
  const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"/)
  const ogTitle = titleMatch ? titleMatch[1] : 'cc-haha-skin'
  const ogDesc = descMatch ? descMatch[1] : 'cc-haha 主题下载与在线工坊：背景画、61 个颜色变量、21 种动效与 16 套边框花纹。'
  const ogImg = `${SITE_ORIGIN}/assets/social-preview.png`
  const canonicalPath = relPath === 'index.html' ? '' : relPath.replace(/index\.html$/, '')
  const canonicalUrl = `${SITE_ORIGIN}/${canonicalPath}`
  const block = [
    `<link rel="canonical" href="${canonicalUrl}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="cc-haha-skin">`,
    `<meta property="og:url" content="${canonicalUrl}">`,
    `<meta property="og:title" content="${ogTitle}" translate="no">`,
    `<meta property="og:description" content="${ogDesc}" translate="no">`,
    `<meta property="og:image" content="${ogImg}">`,
    `<meta property="og:image:width" content="1280">`,
    `<meta property="og:image:height" content="640">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${ogTitle}" translate="no">`,
    `<meta name="twitter:description" content="${ogDesc}" translate="no">`,
    `<meta name="twitter:image" content="${ogImg}">`,
  ].join('\n')
  if (!html.includes('property="og:image"')) html = html.replace('</head>', `${block}\n</head>`)
  if (relPath === 'index.html') html = html.replace('src="assets/gallery/modern.jpg" width="1200" height="760" loading="lazy"', 'src="assets/gallery/modern.jpg" width="1200" height="760" loading="lazy" decoding="async"')
  writeFileSync(full, html)
}
for (const rel of [
  'index.html', 'themes/index.html', 'theme/index.html', 'help/index.html',
  'studio/index.html', 'submit/index.html', 'me/index.html', 'author/index.html', 'collections/index.html',
]) injectSocialMeta(rel)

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
  const { design, info, picture, stickers, pet, particleSprites, frameImage } = read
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
    const thumbFile = `assets/thumbs/${info.id}.webp`
    pic = {
      url: `media/${info.id}/${picture.file}`,
      ...(existsSync(join(root, 'apps/web', thumbFile)) ? { thumbUrl: thumbFile } : {}),
      ...(pictureSize(picture.data) ?? {}),
    }
  }
  // Stickers, pet, custom particle sprites and custom frame images go next to the picture, for the previews.
  const media = f => { mkdirSync(join(out, 'media', info.id), { recursive: true }); writeFileSync(join(out, 'media', info.id, f.file), f.data); return { url: `media/${info.id}/${f.file}`, ...(pictureSize(f.data) ?? {}) } }
  const stickerEntries = (design.stickers ?? []).map((s, i) => ({ ...s, ...media(stickers[i]) }))
  const petEntry = design.pet && pet ? { name: design.pet.name, description: design.pet.description, ...media(pet) } : null
  const frameImageEntry = frameImage ? media(frameImage) : null
  const spriteUrls = {}
  for (const [name, asset] of Object.entries(particleSprites ?? {})) spriteUrls[name] = media(asset).url
  const enrichFxLayer = layer => (layer?.kind === 'custom' && layer.sprite && spriteUrls[layer.sprite] ? { ...layer, spriteUrl: spriteUrls[layer.sprite] } : layer)
  const effectsEntry = design.effects ? {
    ...design.effects,
    particles: enrichFxLayer(design.effects.particles),
    ...(design.effects.second ? { second: enrichFxLayer(design.effects.second) } : {}),
  } : null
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
    ...(extra.aiGenerated ? { aiGenerated: true } : {}),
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
    ...(frameImageEntry ? { frameImage: frameImageEntry } : {}),
    syntax: design.style?.syntax ? { light: E.syntaxColors(tokens.light, 'light'), dark: E.syntaxColors(tokens.dark, 'dark') } : null,
    effects: effectsEntry,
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
  await addTheme('official', files, { source: `themes/${folder}`, publishedAt: meta.publishedAt ?? '2026-10-14T00:00:00Z', tags: meta.tags, description: meta.description, en: meta.en, aiGenerated: Boolean(meta.aiGenerated) })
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
  target: 'cc-haha v0.7.3–0.9.3 · 61 个颜色变量',
  tokenOrder: E.TOKEN_ORDER,
  themes: entries,
}
writeFileSync(join(out, 'data/catalog.json'), JSON.stringify(catalog))
writeFileSync(join(out, '_headers'), headersFile()) // security headers on Cloudflare (Workers static assets)
writeFileSync(
  join(out, 'robots.txt'),
  [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /review/',
    'Disallow: /me/',
    'Disallow: /submit/',
    '',
    `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
    '',
  ].join('\n'),
)
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const sitemapUrls = [
  { loc: `${SITE_ORIGIN}/`, changefreq: 'weekly', priority: '1.0' },
  { loc: `${SITE_ORIGIN}/themes/`, changefreq: 'daily', priority: '0.9' },
  { loc: `${SITE_ORIGIN}/studio/`, changefreq: 'weekly', priority: '0.9' },
  { loc: `${SITE_ORIGIN}/collections/`, changefreq: 'weekly', priority: '0.7' },
  { loc: `${SITE_ORIGIN}/help/`, changefreq: 'weekly', priority: '0.8' },
  ...entries.filter(e => e.kind === 'official').map(e => ({
    loc: `${SITE_ORIGIN}/theme/?id=${encodeURIComponent(e.id)}`,
    lastmod: String(e.publishedAt ?? '').slice(0, 10) || undefined,
    changefreq: 'monthly',
    priority: '0.7',
  })),
]
writeFileSync(
  join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.map(u => `  <url><loc>${xmlEsc(u.loc)}</loc>${u.lastmod ? `<lastmod>${xmlEsc(u.lastmod)}</lastmod>` : ''}<changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`).join('\n')}\n</urlset>\n`,
)
// Served as-is by static hosts, so pages learn there is no backend without a 404 in the console.
// With a backend, /api/* reaches the app first (Node server; run_worker_first on Cloudflare).
mkdirSync(join(out, 'api'))
writeFileSync(join(out, 'api', 'health'), JSON.stringify({ ok: true, api: 0, note: 'static site, no backend' }))
if (process.env.CC_HAHA_NO_MINIFY !== '1') {
  const min = minifySiteDir(out, { repoRoot: root, allowFallback: process.env.CC_HAHA_REQUIRE_ESBUILD !== '1' })
  console.log(`minified → ${min.jsFiles} JS, ${min.cssFiles} CSS (${min.bytesBefore} → ${min.bytesAfter} B, -${min.savedPct}%, ${min.removedMaps} .map stripped, mode=${min.mode})`)
}
if (process.env.CC_HAHA_SKIP_DOWNLOADS !== '1') {
  const dl = syncSiteDownloads({ siteDir: out, repo: root })
  const dlFiles = [dl.manifest.windowsExe?.file, dl.manifest.windowsZip?.file, dl.manifest.unixZip?.file].filter(Boolean)
  console.log(`downloads → ${dl.outDir}  (v${dl.manifest.version}: ${dlFiles.join(', ')})`)
}
const counts = entries.reduce((m, e) => ({ ...m, [e.kind]: (m[e.kind] ?? 0) + 1 }), {})
console.log(`site → ${out}  (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')})`)
