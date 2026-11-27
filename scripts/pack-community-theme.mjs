#!/usr/bin/env node
/**
 * Build ready-to-upload community character/ACG theme packs (.zip) from local wallpapers.
 *
 * Uses the same @cc-haha-skin/engine OKLCH palette extractor, presentation builder,
 * ZIP packer and 54-rule readability verifier as the browser studio and site build.
 *
 * Usage:
 *   node scripts/pack-community-theme.mjs --image path/to/lucy.png --name "露西 · 边缘行者" --author "yfcyy889-ops"
 *   node scripts/pack-community-theme.mjs --dir path/to/wallpapers --author "yfcyy889-ops" --out dist/community-packs
 *
 * Optional manifest inside `--dir`: `themes.json` (array of objects with `file`, `name`, `preset`, `mode`, `tags`, `description`, `sourceNote`, `license`).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const E = await import(pathToFileURL(join(root, 'packages/engine/src/index.ts')).href)

const FULL_STYLE = { accentActive: true, details: true, syntax: true, terminal: true }

export const PRESETS = {
  cyber: {
    profile: 'neon',
    presentation: { frame: 'pixel', ornamentStrength: 0.66, ornamentFinish: 'glow', material: 'glass', font: 'system', textSize: 15, lineHeight: 1.75, focus: 'right' },
    style: { bubble: 'glass', glow: 0.45, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'bokeh', density: 0.22, speed: 0.22, size: 0.4, opacity: 0.42, color: '#5AE8F4', where: 'home' },
      second: { kind: 'rain', density: 0.18, speed: 0.46, size: 0.34, opacity: 0.26, color: '#F078C8', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '赛博', '角色'],
  },
  sakura: {
    profile: 'vivid',
    presentation: { frame: 'lace', ornamentStrength: 0.52, ornamentFinish: 'flat', material: 'linen', font: 'humanist', textSize: 15, lineHeight: 1.84, focus: 'right' },
    style: { bubble: 'tint', glow: 0.2, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'petals', density: 0.18, speed: 0.22, size: 0.4, opacity: 0.55, color: '#F2A6B8', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '角色', '柔和'],
  },
  magic: {
    profile: 'retro',
    presentation: { frame: 'celestial', ornamentStrength: 0.66, ornamentFinish: 'metallic', material: 'glass', font: 'serif', textSize: 15, lineHeight: 1.82, focus: 'right' },
    style: { bubble: 'glass', glow: 0.3, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'stars', density: 0.2, speed: 0.18, size: 0.34, opacity: 0.52, color: '#E8D9B0', where: 'home' },
      second: { kind: 'fireflies', density: 0.16, speed: 0.2, size: 0.36, opacity: 0.5, color: '#B5D6FF', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '奇幻', '角色'],
  },
  firefly: {
    profile: 'soft',
    presentation: { frame: 'nouveau', ornamentStrength: 0.62, ornamentFinish: 'metallic', material: 'glass', font: 'serif', textSize: 15, lineHeight: 1.82, focus: 'right' },
    style: { bubble: 'glass', glow: 0.32, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'fireflies', density: 0.26, speed: 0.22, size: 0.42, opacity: 0.68, color: '#A6F4DC', where: 'home' },
      second: { kind: 'butterflies', density: 0.14, speed: 0.22, size: 0.38, opacity: 0.48, color: '#9FD2FF', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '星夜', '角色'],
  },
  angel: {
    profile: 'vivid',
    presentation: { frame: 'circuit', ornamentStrength: 0.6, ornamentFinish: 'glow', material: 'glass', font: 'humanist', textSize: 15, lineHeight: 1.8, focus: 'right' },
    style: { bubble: 'glass', glow: 0.4, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'sparkles', density: 0.24, speed: 0.24, size: 0.4, opacity: 0.58, color: '#FFB8F0', where: 'home' },
      second: { kind: 'bokeh', density: 0.18, speed: 0.2, size: 0.38, opacity: 0.36, color: '#8AE8FF', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '电波', '角色'],
  },
  ocean: {
    profile: 'glass',
    presentation: { frame: 'wave', ornamentStrength: 0.6, ornamentFinish: 'glow', material: 'glass', font: 'humanist', textSize: 15, lineHeight: 1.8, focus: 'right' },
    style: { bubble: 'glass', glow: 0.3, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'bubbles', density: 0.22, speed: 0.22, size: 0.4, opacity: 0.52, color: '#AEE4FF', where: 'home' },
      second: { kind: 'ripples', density: 0.14, speed: 0.2, size: 0.42, opacity: 0.38, color: '#9BD5FA', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '海洋', '角色'],
  },
  guofeng: {
    profile: 'retro',
    presentation: { frame: 'cloud', ornamentStrength: 0.68, ornamentFinish: 'metallic', material: 'parchment', font: 'serif', textSize: 15, lineHeight: 1.84, focus: 'right' },
    style: { bubble: 'glass', glow: 0.26, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'lanterns', density: 0.18, speed: 0.2, size: 0.38, opacity: 0.56, color: '#F0C77B', where: 'home' },
      second: { kind: 'leaves', density: 0.14, speed: 0.22, size: 0.36, opacity: 0.44, color: '#E2BA74', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '国风', '角色'],
  },
  cozy: {
    profile: 'soft',
    presentation: { frame: 'print', ornamentStrength: 0.4, ornamentFinish: 'flat', material: 'linen', font: 'humanist', textSize: 15, lineHeight: 1.84, focus: 'right' },
    style: { bubble: 'tint', glow: 0.14, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'dandelion', density: 0.18, speed: 0.22, size: 0.38, opacity: 0.48, color: '#FFF6E6', where: 'home' },
      motion: null,
    },
    tags: ['ACG', '治愈', '日常'],
  },
}

const KEYWORD_PRESET = [
  [/露西|lucy|赛博|cyber|银狼|silverwolf|2077|霓虹|neon/i, 'cyber'],
  [/流萤|firefly|萤|崩铁|星穹/i, 'firefly'],
  [/超天|choten|kangel|ame|初音|miku|电波|偶像/i, 'angel'],
  [/芙宁娜|furina|鲸鱼|大肥鱼|whale|orca|深海|ocean|水/i, 'ocean'],
  [/芙莉莲|frieren|伊蕾娜|elaina|魔女|白龙|dragon|薇尔莉特|violet|星|magic/i, 'magic'],
  [/悟空|wukong|国风|山水|水墨|青瓷|汉服|钟离/i, 'guofeng'],
  [/蕾塞|reze|绫波|rei|红莉栖|kurisu|绘梨衣|樱|sakura/i, 'sakura'],
  [/猫|cat|晴空|草地|天台|日常|cozy/i, 'cozy'],
]

export function detectPreset(nameOrFile, fallbackMode = 'dark') {
  for (const [re, preset] of KEYWORD_PRESET) if (re.test(nameOrFile)) return preset
  return fallbackMode === 'light' ? 'sakura' : 'magic'
}

export function slugify(text, fallback = 'theme') {
  const ascii = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28)
  if (ascii.length >= 2) return ascii
  let hash = 2166136261
  for (const ch of String(text || fallback)) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619)
  return `${fallback}-${(hash >>> 0).toString(36)}`
}

export function packIdFromSlug(slug, fallback = 'theme') {
  const clean = slugify(slug, fallback)
  return clean.startsWith('community-') ? clean : `community-${clean}`
}

const PY_CONVERT = `
import base64, json, sys
from PIL import Image, ImageOps
src, dst, focus = sys.argv[1], sys.argv[2], sys.argv[3]
crop_top = sys.argv[4] if len(sys.argv) > 4 else ""
quality = int(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5] else 88
im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
tw, th = 1600, 1000
sr = im.width / im.height
tr = tw / th
if sr > tr:
    nh = th
    nw = max(tw, round(im.width * th / im.height))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    x0 = (nw - tw) if focus == "right" else (0 if focus == "left" else (nw - tw) // 2)
    im = im.crop((x0, 0, x0 + tw, th))
else:
    if crop_top != "":
        crop_h = max(1, min(im.height, round(im.width / tr)))
        max_y0 = max(0, im.height - crop_h)
        y0 = max(0, min(max_y0, int(round(float(crop_top)))))
        im = im.crop((0, y0, im.width, y0 + crop_h)).resize((tw, th), Image.Resampling.LANCZOS)
    else:
        nw = tw
        nh = max(th, round(im.height * tw / im.width))
        im = im.resize((nw, nh), Image.Resampling.LANCZOS)
        y0 = max(0, (nh - th) // 3)
        im = im.crop((0, y0, tw, y0 + th))
im.save(dst, "WEBP", quality=quality, method=6)
sample = im.resize((120, 75), Image.Resampling.BILINEAR).convert("RGBA")
print(json.dumps({"w": tw, "h": th, "rgba": base64.b64encode(sample.tobytes()).decode("ascii")}))
`.trim()

function findPython() {
  for (const cmd of ['python', 'python3', 'py']) {
    try {
      execFileSync(cmd, ['-c', 'import PIL'], { stdio: 'ignore' })
      return cmd
    } catch { /* next */ }
  }
  throw new Error('Python with Pillow (PIL) is required to convert images into 1600x1000 WebP.')
}

export async function packWallpaper({
  imagePath,
  name,
  slug: explicitSlug = '',
  author = 'community',
  preset = 'auto',
  mode = 'auto',
  license = 'personal',
  focus = 'right',
  fx = null,
  fy = null,
  cropTopPx = null,
  webpQuality = 88,
  webpOut = '',
  palette = null,
  look: explicitLook = null,
  style: explicitStyle = null,
  presentation: explicitPresentation = null,
  effects: explicitEffects = undefined,
  stickers: explicitStickers = [],
  stickerFiles: explicitStickerFiles = [],
  pet: explicitPet = null,
  petFile = null,
  particleSprites: explicitParticleSprites = null,
  version = '1.0.0',
  createdAt = null,
  description = '',
  sourceNote = '',
  tags = null,
  outDir = join(root, 'dist/community-packs'),
  pythonBin = null,
}) {
  const absImg = resolve(imagePath)
  if (!existsSync(absImg)) throw new Error(`Image not found: ${absImg}`)
  const py = pythonBin || findPython()
  mkdirSync(outDir, { recursive: true })

  const baseName = basename(absImg, extname(absImg))
  const displayName = (name || baseName).trim()
  const packId = packIdFromSlug(explicitSlug || displayName, 'theme')
  const slug = packId.replace(/^community-/, '')
  const tmpWebp = join(outDir, `.tmp-${packId}.webp`)
  const pyArgs = ['-c', PY_CONVERT, absImg, tmpWebp, focus, cropTopPx === null || cropTopPx === undefined ? '' : String(cropTopPx), String(webpQuality)]
  const out = JSON.parse(execFileSync(py, pyArgs, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }))
  const webpBytes = new Uint8Array(readFileSync(tmpWebp))
  if (webpOut) {
    mkdirSync(dirname(resolve(webpOut)), { recursive: true })
    writeFileSync(resolve(webpOut), webpBytes)
  }
  const rgba = new Uint8Array(Buffer.from(out.rgba, 'base64'))

  const clusters = E.extractPalette(rgba, 6)
  const candidates = E.candidatesFrom(clusters)
  const picked = candidates[0] || { mode: 'dark', nh: 240, nc: 0.015, ah: 210, acc: 0.1 }
  const resolvedMode = mode === 'light' || mode === 'dark' ? mode : picked.mode
  const resolvedPresetKey = preset && preset !== 'auto' && PRESETS[preset] ? preset : detectPreset(`${displayName} ${baseName}`, resolvedMode)
  const recipe = PRESETS[resolvedPresetKey]
  const lic = E.licenseId(license) || 'personal'

  const defaultLook = resolvedMode === 'light'
    ? { read: { light: 0.94, dark: 0.94 }, lift: { light: { side: 0.94, scrim: 0.8 }, dark: { side: 0.94, scrim: 0.88 } }, glass: 15, workBlur: 8, blur: 0 }
    : { read: { light: 0.94, dark: 0.92 }, lift: { light: { side: 0.94, scrim: 0.86 }, dark: { side: 0.92, scrim: 0.84 } }, glass: 16, workBlur: 9, blur: 0 }
  const look = explicitLook ? { ...defaultLook, ...explicitLook } : defaultLook
  const chosenNh = palette?.nh ?? picked.nh
  const chosenNc = palette?.nc ?? Math.max(0.01, picked.nc)
  const chosenAh = palette?.ah ?? picked.ah
  const chosenAcc = palette?.acc ?? Math.max(0.085, picked.acc)
  const resolvedFocusX = typeof fx === 'number' ? fx : (focus === 'right' ? 0.65 : focus === 'left' ? 0.35 : 0.5)
  const resolvedFocusY = typeof fy === 'number' ? fy : 0.5
  const resolvedStyle = explicitStyle
    ? { profile: explicitStyle.profile ?? recipe.profile, ...recipe.style, ...explicitStyle }
    : { profile: recipe.profile, ...recipe.style }
  const resolvedPresentation = explicitPresentation
    ? { ...E.presentationForProfile(resolvedStyle.profile), ...recipe.presentation, focus, ...explicitPresentation }
    : { ...E.presentationForProfile(resolvedStyle.profile), ...recipe.presentation, focus }
  const resolvedEffects = explicitEffects !== undefined ? structuredClone(explicitEffects) : structuredClone(recipe.effects)

  const design = {
    mode: resolvedMode,
    nh: Math.round(chosenNh * 10) / 10,
    nc: Math.round(chosenNc * 1000) / 1000,
    ah: Math.round(chosenAh * 10) / 10,
    acc: Math.round(chosenAcc * 1000) / 1000,
    radius: 1,
    overrides: { light: {}, dark: {} },
    background: { fx: resolvedFocusX, fy: resolvedFocusY, zoom: 1, ...look },
    style: resolvedStyle,
    presentation: resolvedPresentation,
    effects: resolvedEffects,
    stickers: Array.isArray(explicitStickers) ? structuredClone(explicitStickers) : [],
    pet: explicitPet ? structuredClone(explicitPet) : null,
    name: displayName,
    author,
    license: lic,
    version,
    remixOf: null,
  }

  const tokens = E.designTokens(design)
  for (const v of ['light', 'dark']) {
    const failing = E.check(tokens[v]).filter(r => !r.pass)
    if (failing.length) throw new Error(`${displayName} (${v}) failed readability: ${failing.map(r => `${r.label} ${r.ratio.toFixed(2)}`).join(', ')}`)
    const badSyn = E.checkSyntax(E.syntaxColors(tokens[v], v), tokens[v]).filter(r => !r.pass)
    if (badSyn.length) throw new Error(`${displayName} (${v}) failed syntax contrast: ${badSyn.map(r => `${r.label} ${r.ratio.toFixed(2)}`).join(', ')}`)
  }

  const packOpts = { createdAt: createdAt || new Date().toISOString(), id: packId }
  if (explicitStickerFiles?.length) packOpts.stickers = explicitStickerFiles.map(data => ({ data: data instanceof Uint8Array ? data : new Uint8Array(data) }))
  if (petFile) packOpts.pet = { data: petFile instanceof Uint8Array ? petFile : new Uint8Array(petFile) }
  if (explicitParticleSprites) {
    packOpts.particleSprites = Object.fromEntries(
      Object.entries(explicitParticleSprites).map(([k, v]) => [k, { data: v instanceof Uint8Array ? v : new Uint8Array(v) }])
    )
  }
  const files = await E.buildThemePack(design, { data: webpBytes, ext: 'webp' }, packOpts)
  const zip = E.writeZip(files)
  // Round-trip verify with the exact reader used by the API and desktop manager.
  await E.readThemePack(await E.readZip(zip))

  const zipPath = join(outDir, `${packId}.zip`)
  writeFileSync(zipPath, zip)
  try { readFileSync(tmpWebp); await import('node:fs/promises').then(fs => fs.unlink(tmpWebp)) } catch { /* ignore */ }

  const finalTags = Array.isArray(tags) && tags.length
    ? tags.slice(0, 6)
    : [...new Set([...recipe.tags, resolvedMode === 'light' ? '浅色' : '深色'])].slice(0, 6)

  const meta = {
    id: packId,
    name: displayName,
    slug,
    zipFile: basename(zipPath),
    zipBytes: zip.length,
    sha256: await E.sha256Hex(zip),
    mode: resolvedMode,
    preset: resolvedPresetKey,
    license: lic,
    author,
    tags: finalTags,
    description: description || `${displayName} 社区主题，自动匹配色盘、毛玻璃侧栏与专属氛围动效（非商用个人分享）。`,
    sourceNote: sourceNote || '个人收藏壁纸 / 社区同人非商用主题，角色与插画权利归原版权方与原作者所有。',
  }
  writeFileSync(join(outDir, `${packId}.meta.json`), JSON.stringify(meta, null, 2) + '\n')
  return { zipPath, meta, webpBytes, design }
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const k = a.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) args[k] = true
    else { args[k] = next; i++ }
  }
  return args
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || (!args.image && !args.dir)) {
    console.log([
      'Pack local wallpapers into ready-to-upload cc-haha-skin community theme .zip packs.',
      '',
      'Single image:',
      '  node scripts/pack-community-theme.mjs --image path/to/art.png --name "露西 · 边缘行者" [--slug lucy] --author "yourname" [--preset cyber|sakura|magic|firefly|angel|ocean|guofeng|cozy|auto] [--mode light|dark|auto] [--license personal|remix|reserved|cc0] [--out dist/community-packs]',
      '',
      'Batch folder:',
      '  node scripts/pack-community-theme.mjs --dir path/to/folder --author "yourname" [--out dist/community-packs]',
    ].join('\n'))
    process.exit(0)
  }

  const outDir = resolve(args.out || join(root, 'dist/community-packs'))
  const py = findPython()
  const results = []

  if (args.image) {
    const res = await packWallpaper({
      imagePath: args.image,
      name: args.name,
      slug: args.slug || '',
      author: args.author || 'community',
      preset: args.preset || 'auto',
      mode: args.mode || 'auto',
      license: args.license || 'personal',
      focus: args.focus || 'right',
      description: args.description || '',
      sourceNote: args.sourceNote || '',
      tags: args.tags ? String(args.tags).split(/[,，\s]+/).filter(Boolean) : null,
      outDir,
      pythonBin: py,
    })
    results.push(res.meta)
    console.log(`✓ ${res.meta.name} → ${res.zipPath} (${Math.round(res.meta.zipBytes / 1024)} KB, ${res.meta.mode}, preset=${res.meta.preset})`)
  }

  if (args.dir) {
    const dir = resolve(args.dir)
    const manifestPath = join(dir, 'themes.json')
    const manifestMap = new Map()
    if (existsSync(manifestPath)) {
      const list = JSON.parse(readFileSync(manifestPath, 'utf8'))
      for (const item of Array.isArray(list) ? list : []) if (item?.file) manifestMap.set(item.file.toLowerCase(), item)
    }
    const imgs = readdirSync(dir).filter(n => /\.(png|jpe?g|webp)$/i.test(n) && statSync(join(dir, n)).isFile()).sort()
    if (!imgs.length) throw new Error(`No PNG/JPG/WebP images found in ${dir}`)
    for (const file of imgs) {
      const cfg = manifestMap.get(file.toLowerCase()) || {}
      const res = await packWallpaper({
        imagePath: join(dir, file),
        name: cfg.name || basename(file, extname(file)),
        slug: cfg.slug || '',
        author: cfg.author || args.author || 'community',
        preset: cfg.preset || args.preset || 'auto',
        mode: cfg.mode || args.mode || 'auto',
        license: cfg.license || args.license || 'personal',
        focus: cfg.focus || args.focus || 'right',
        description: cfg.description || '',
        sourceNote: cfg.sourceNote || '',
        tags: cfg.tags || null,
        outDir,
        pythonBin: py,
      })
      results.push(res.meta)
      console.log(`✓ ${res.meta.name} → ${res.zipPath} (${Math.round(res.meta.zipBytes / 1024)} KB, ${res.meta.mode}, preset=${res.meta.preset})`)
    }
  }

  writeFileSync(join(outDir, 'index.json'), JSON.stringify({ generatedAt: new Date().toISOString(), count: results.length, packs: results }, null, 2) + '\n')
  console.log(`\nPacked ${results.length} community theme(s) → ${outDir}`)
}
