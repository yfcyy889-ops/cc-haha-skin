import { createHash, randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  ATMOSPHERE_PRESETS,
  BUBBLE_STYLES,
  CUSTOM_PARTICLE_DEFAULTS,
  DEFAULT_FRAME_SLICE,
  DEFAULT_PRESENTATION,
  FRAMES,
  FRAME_SLICE_LIMITS,
  LICENSES,
  PACK_LIMITS,
  PARTICLE_DEFAULTS,
  PARTICLE_HABITS,
  PARTICLE_KINDS,
  PROMPT_ASSET_TYPES,
  PROMPT_STYLES,
  STICKER_ANCHORS,
  STICKER_MAX_SIZE,
  UI_PROFILES,
  UI_PROFILE_GROUPS,
  allowsRemix,
  buildAiAssetPrompt,
  buildThemePack,
  candidatesFrom,
  check,
  checkSyntax,
  clamp,
  designTokens,
  extractPalette,
  isCustomThemeId,
  licenseId,
  parseCustomThemeVersion,
  parsePresentation,
  parseSkinTheme,
  parseUiProfile,
  presentationForProfile,
  readThemePack,
  readZip,
  repair,
  sanitizeCustomThemeText,
  syntaxColors,
  writeZip,
  type BuiltinFrame,
  type BuiltinParticleKind,
  type DesignPet,
  type DesignSticker,
  type DesignStyle,
  type FrameSlice,
  type ParticleHabit,
  type Particles,
  type Presentation,
  type PromptAssetType,
  type PromptLang,
  type PromptMood,
  type PromptPerson,
  type PromptStyle,
  type SkinEffects,
  type StickerAnchor,
  type ThemeDesign,
  type TokenOverrides,
  type Variant,
} from '../../../packages/engine/src/index.ts'
import { Library } from '../../manager/src/library.ts'
import { assertSafeLocalPath, detectPillowPython, prepareBackgroundImage, prepareDecorImage, readSafeLocalFile } from './image-ops.ts'
import { THEME_PRESETS, THEME_PRESET_IDS, isThemePresetId } from './presets.ts'

export type McpToolAnnotations = {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export type McpToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: McpToolAnnotations
  handler: (args: Record<string, unknown>) => Promise<Record<string, unknown>>
}

export type McpResourceDef = {
  uri: string
  name: string
  description: string
  mimeType: string
  read: () => Promise<string>
}

export type McpPromptDef = {
  name: string
  description: string
  arguments?: Array<{ name: string; description: string; required?: boolean }>
  get: (args: Record<string, string>) => {
    description: string
    messages: Array<{ role: 'user'; content: { type: 'text'; text: string } }>
  }
}

export type McpContext = {
  repoRoot: string
  dataDir: string
  officialDir: string | null
  officialNames: Record<string, string>
  version: string
  petsRoot?: string
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const MAX_STICKERS = 4
const MATERIALS = ['plain', 'parchment', 'linen', 'brushed', 'glass'] as const
const FONTS = ['system', 'serif', 'humanist', 'mono'] as const
const FINISHES = ['metallic', 'glow', 'flat'] as const

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

function asBoolean(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined
}

function slugifyId(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28)
  if (ascii.length >= 2) return `mcp-${ascii}`
  const h = createHash('sha256').update(name).digest('hex').slice(0, 10)
  return `mcp-${h}`
}

const UNSAFE_PACK_ENTRY = /[\u0000-\u001f\u007f\\:*?"<>|]/

function resolveSafeOutputZipPath(
  rawOutput: string | undefined,
  defaultFileName: string,
  buildsDir: string,
  overwrite: boolean,
): string {
  const safeBuildsDir = assertSafeLocalPath(buildsDir)
  let candidate: string
  if (rawOutput === undefined) {
    candidate = join(safeBuildsDir, defaultFileName)
  } else {
    if (rawOutput.includes('\0')) throw new Error('File path must not contain NUL bytes.')
    if (/^[\\/]{2}|^\\\\[?.]\\|^\/\/[?.]\//.test(rawOutput)) {
      throw new Error(`Refusing UNC or Windows device path: ${rawOutput}`)
    }
    if (!isAbsolute(rawOutput)) {
      candidate = resolve(safeBuildsDir, rawOutput)
      const rel = relative(safeBuildsDir, candidate)
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
        throw new Error(`Relative outputPath must stay within ${safeBuildsDir}: ${rawOutput}`)
      }
    } else {
      candidate = resolve(rawOutput)
    }
  }
  const abs = assertSafeLocalPath(candidate)
  if (!abs.toLowerCase().endsWith('.zip') || basename(abs).length <= 4) {
    throw new Error(`outputPath must end with .zip: ${abs}`)
  }
  let existing: ReturnType<typeof lstatSync> | null = null
  try {
    existing = lstatSync(abs)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
  }
  if (existing) {
    if (existing.isSymbolicLink()) throw new Error(`Refusing to overwrite symbolic link: ${abs}`)
    if (!existing.isFile()) throw new Error(`Refusing to overwrite non-file path: ${abs}`)
    if (!overwrite) {
      throw new Error(`Output file already exists: ${abs}. Pass overwrite=true to replace it.`)
    }
  }
  return abs
}

function atomicWriteZip(filePath: string, data: Uint8Array, overwrite: boolean): void {
  const abs = assertSafeLocalPath(filePath)
  if (!abs.toLowerCase().endsWith('.zip') || basename(abs).length <= 4) {
    throw new Error(`outputPath must end with .zip: ${abs}`)
  }
  let existing: ReturnType<typeof lstatSync> | null = null
  try {
    existing = lstatSync(abs)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
  }
  if (existing) {
    if (existing.isSymbolicLink()) throw new Error(`Refusing to overwrite symbolic link: ${abs}`)
    if (!existing.isFile()) throw new Error(`Refusing to overwrite non-file path: ${abs}`)
    if (!overwrite) throw new Error(`Output file already exists: ${abs}. Pass overwrite=true to replace it.`)
  }
  mkdirSync(dirname(abs), { recursive: true })
  assertSafeLocalPath(abs)
  const tmp = `${abs}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, data, { flag: 'wx' })
    renameSync(tmp, abs)
  } catch (err) {
    try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw err
  }
}

function createLibrary(ctx: McpContext): Library {
  return new Library({
    dataDir: ctx.dataDir,
    officialDir: ctx.officialDir,
    officialNames: ctx.officialNames,
    ...(ctx.petsRoot ? { petsRoot: ctx.petsRoot } : {}),
  })
}

function auditTokens(design: ThemeDesign) {
  const allTokens = designTokens(design)
  const runVariant = (variant: Variant) => {
    const tokens = allTokens[variant]
    const baseRules = check(tokens)
    const syntax = design.style?.syntax ? syntaxColors(tokens, variant) : null
    const syntaxRules = syntax ? checkSyntax(syntax, tokens) : []
    const all = [
      ...baseRules.map(r => ({ kind: 'ui' as const, label: r.label, fg: r.fg, bg: r.bg.join('/'), ratio: Number(r.ratio.toFixed(2)), min: r.min, pass: r.pass })),
      ...syntaxRules.map(r => ({ kind: 'syntax' as const, label: r.label, fg: r.key, bg: 'code/bg/diff', ratio: Number(r.ratio.toFixed(2)), min: r.min, pass: r.pass })),
    ]
    const failed = all.filter(r => !r.pass)
    return {
      variant,
      passed: all.length - failed.length,
      total: all.length,
      allPassed: failed.length === 0,
      failed,
      tokens,
    }
  }
  const light = runVariant('light')
  const dark = runVariant('dark')
  return {
    allPassed: light.allPassed && dark.allPassed,
    passed: light.passed + dark.passed,
    total: light.total + dark.total,
    light: { passed: light.passed, total: light.total, allPassed: light.allPassed, failed: light.failed },
    dark: { passed: dark.passed, total: dark.total, allPassed: dark.allPassed, failed: dark.failed },
    _tokens: { light: light.tokens, dark: dark.tokens },
  }
}

async function readPackOrFolder(inputPath: string): Promise<{ files: Map<string, Uint8Array>; absPath: string; sourceType: 'zip' | 'folder' }> {
  const absPath = assertSafeLocalPath(inputPath)
  let st: ReturnType<typeof lstatSync>
  try {
    st = lstatSync(absPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') throw new Error(`Path not found: ${absPath}`)
    throw err
  }
  if (st.isSymbolicLink()) throw new Error(`Refusing symbolic link: ${absPath}`)
  if (st.isDirectory()) {
    const files = new Map<string, Uint8Array>()
    const seenLower = new Set<string>()
    let totalBytes = 0
    for (const name of readdirSync(absPath)) {
      if (!name || name.length > 200 || name === '.' || name === '..' || name.includes('/') || UNSAFE_PACK_ENTRY.test(name)) {
        throw new Error(`Unsafe file name in pack folder: ${name}`)
      }
      const p = join(absPath, name)
      const entryStat = lstatSync(p)
      if (entryStat.isSymbolicLink()) throw new Error(`Refusing symbolic link in pack folder: ${p}`)
      if (!entryStat.isFile()) continue
      if (name === 'README.txt') continue
      const lower = name.toLowerCase()
      if (seenLower.has(lower)) throw new Error(`Case-insensitive duplicate file name in pack folder: ${name}`)
      seenLower.add(lower)
      if (files.size + 1 > PACK_LIMITS.maxEntries) {
        throw new Error(`Pack folder exceeds maximum file count (${PACK_LIMITS.maxEntries}).`)
      }
      if (entryStat.size > PACK_LIMITS.maxEntryBytes) {
        throw new Error(`File in pack folder exceeds size limit (${entryStat.size} > ${PACK_LIMITS.maxEntryBytes} bytes): ${name}`)
      }
      totalBytes += entryStat.size
      if (totalBytes > PACK_LIMITS.maxTotalBytes) {
        throw new Error(`Pack folder exceeds total size limit (${PACK_LIMITS.maxTotalBytes} bytes).`)
      }
      files.set(name, new Uint8Array(readFileSync(p)))
    }
    return { files, absPath, sourceType: 'folder' }
  }
  const { bytes } = readSafeLocalFile(absPath)
  return { files: await readZip(bytes), absPath, sourceType: 'zip' }
}

function parseFrameSliceArg(raw: unknown): FrameSlice {
  if (Array.isArray(raw) && raw.length === 4 && raw.every(v => typeof v === 'number' && Number.isFinite(v))) {
    return raw.map(v => clamp(Math.round(v as number), FRAME_SLICE_LIMITS.min, FRAME_SLICE_LIMITS.max)) as FrameSlice
  }
  return [...DEFAULT_FRAME_SLICE] as FrameSlice
}

function buildParticleLayer(kindInput: unknown, fallback: Particles | null): Particles | null {
  if (kindInput === null || kindInput === 'none' || kindInput === '') return null
  if (typeof kindInput !== 'string') return fallback
  if ((PARTICLE_KINDS as readonly string[]).includes(kindInput)) {
    const kind = kindInput as BuiltinParticleKind
    const d = PARTICLE_DEFAULTS[kind]
    return {
      kind,
      density: d.density,
      speed: d.speed,
      size: d.size,
      opacity: d.opacity,
      color: null,
      where: 'home',
    }
  }
  throw new Error(`Unknown particle kind "${kindInput}". Valid kinds: ${PARTICLE_KINDS.join(', ')}, or "none".`)
}

export function createMcpRegistry(ctx: McpContext): {
  tools: McpToolDef[]
  resources: McpResourceDef[]
  prompts: McpPromptDef[]
} {
  const tools: McpToolDef[] = [
    {
      name: 'get_asset_prompt',
      description:
        'Generate composition-safe Chinese or English AI image prompts for all 5 cc-haha-skin asset types (background wallpaper, 9-slice composer border frame, floating particle sprite, UI sticker, or desktop pet). Use this before invoking any image generator so the output fits cc-haha without covering text or breaking cutout.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          assetType: { type: 'string', enum: [...PROMPT_ASSET_TYPES], description: 'Target asset slot (default: background).' },
          subject: { type: 'string', description: 'Scene or object description (e.g. "月夜天文台书房" or "朱砂和纸千纸鹤").' },
          style: { type: 'string', enum: [...PROMPT_STYLES], description: 'Art style (default: anime).' },
          mood: { type: 'string', enum: ['light', 'dark'], description: 'Lighting key (default: light).' },
          person: { type: 'string', enum: ['none', 'right'], description: 'For background only: place an optional figure on the far right (default: none).' },
          hex: { type: 'string', description: 'Optional accent colour hex like #C84B31 to harmonize the art.' },
          lang: { type: 'string', enum: ['zh', 'en'], description: 'Prompt language (default: zh).' },
        },
        additionalProperties: false,
      },
      handler: async args => {
        const assetTypeRaw = asString(args.assetType) ?? 'background'
        if (!(PROMPT_ASSET_TYPES as readonly string[]).includes(assetTypeRaw)) {
          throw new Error(`Unsupported assetType "${assetTypeRaw}". Must be one of: ${PROMPT_ASSET_TYPES.join(', ')}`)
        }
        const assetType = assetTypeRaw as PromptAssetType
        const styleRaw = asString(args.style) ?? 'anime'
        const style = ((PROMPT_STYLES as readonly string[]).includes(styleRaw) ? styleRaw : 'anime') as PromptStyle
        const mood: PromptMood = args.mood === 'dark' ? 'dark' : 'light'
        const person: PromptPerson = args.person === 'right' ? 'right' : 'none'
        const lang: PromptLang = args.lang === 'en' ? 'en' : 'zh'
        const subject = asString(args.subject) ?? ''
        const hex = asString(args.hex) && HEX_COLOR.test(asString(args.hex)!) ? asString(args.hex)!.toUpperCase() : '#A07B3E'

        const prompt = buildAiAssetPrompt({ assetType, lang, style, mood, person, subject, hex })
        const recommendedSize = assetType === 'background' ? '16:10 landscape (e.g. 1536x1024 or 2560x1600)' : '1:1 square (1024x1024)'
        const layoutNotes =
          assetType === 'background'
            ? 'Left 18% quiet for sidebar; middle 60% calm for title & composer; details on right & bottom edges; no baked particles/text/UI.'
            : assetType === 'frame'
              ? 'Outer 12-16% ornamental border, inner 70% pure solid #FFFFFF empty center so 9-slice cutout leaves the composer text unobstructed.'
              : 'Single isolated motif centered on pure flat #FFFFFF background with generous margins for automatic transparent cutout.'

        return {
          assetType,
          style,
          mood,
          lang,
          recommendedSize,
          prompt,
          layoutNotes,
          nextStep: 'Generate the image using your local image tool or AI subscription, then pass the saved file path into build_theme_pack.',
        }
      },
    },

    {
      name: 'list_design_options',
      description:
        'List all supported built-in cc-haha-skin design options: 16 ornament frame families (including origami), UI profiles, particle effects, atmosphere presets, style presets, and license IDs. Also reports whether local Python Pillow image processing is available.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => ({
        pillowAvailable: Boolean(detectPillowPython()),
        presets: THEME_PRESET_IDS.map(id => ({
          id,
          labelZh: THEME_PRESETS[id].labelZh,
          labelEn: THEME_PRESETS[id].labelEn,
          defaultMode: THEME_PRESETS[id].defaultMode,
          profile: THEME_PRESETS[id].profile,
          frame: THEME_PRESETS[id].presentation.frame ?? 'none',
        })),
        frames: [...FRAMES, 'custom'],
        ornamentFinishes: [...FINISHES],
        materials: [...MATERIALS],
        fonts: [...FONTS],
        profiles: [...UI_PROFILES],
        profileGroups: UI_PROFILE_GROUPS,
        bubbleStyles: [...BUBBLE_STYLES],
        particleKinds: [...PARTICLE_KINDS, 'custom'],
        particleHabits: [...PARTICLE_HABITS],
        atmospherePresets: ATMOSPHERE_PRESETS.map(a => ({ id: a.id, zh: a.zh, en: a.en, noteZh: a.noteZh, noteEn: a.noteEn })),
        stickerAnchors: [...STICKER_ANCHORS],
        stickerMaxCount: MAX_STICKERS,
        licenses: Object.entries(LICENSES).map(([id, info]) => ({ id, label: info.label, short: info.short, remixAllowed: info.remix })),
      }),
    },

    {
      name: 'build_theme_pack',
      description:
        'Build a verified cc-haha-skin .zip theme pack (format v1) from local image files or pure-palette parameters. Automatically crops wallpapers to 16:10 WebP, extracts OKLCH palettes, performs solid-backdrop / 9-slice-frame cutouts (when Pillow is available), enforces all 54 readability contrast rules for light & dark variants, and verifies the resulting .zip by reading it back.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Display name of the theme (1-60 chars).' },
          author: { type: 'string', description: 'Author name (default: "local").' },
          id: { type: 'string', description: 'Optional lowercase theme ID slug (letters, digits, hyphens; must not collide with official-*).' },
          license: { type: 'string', enum: Object.keys(LICENSES), description: 'License ID (default: personal).' },
          version: { type: 'string', description: 'Semver version (default: 1.0.0).' },
          backgroundPath: { type: 'string', description: 'Optional local path to a wallpaper image (PNG/WebP/JPG). Omit for a pure-palette theme.' },
          focus: { type: 'string', enum: ['left', 'center', 'right'], description: 'Horizontal crop anchor when wallpaper is wider than 16:10 (default: center).' },
          cropTopRatio: { type: 'number', minimum: 0, maximum: 1, description: 'Vertical crop position 0 (top) to 1 (bottom) when wallpaper is taller than 16:10.' },
          mode: { type: 'string', enum: ['auto', 'light', 'dark'], description: 'Default theme variant (default: auto from wallpaper luminance, or preset default).' },
          candidate: { type: 'string', enum: ['soft', 'vivid', 'quiet'], description: 'Palette extraction style (default: soft).' },
          preset: { type: 'string', enum: [...THEME_PRESET_IDS], description: 'Optional curated style/ornament/effect preset.' },
          profile: { type: 'string', enum: [...UI_PROFILES], description: 'Optional UI profile override.' },
          frame: { type: 'string', enum: [...FRAMES, 'custom'], description: 'Optional ornament frame family (16 built-in including origami, or custom when frameImagePath is given).' },
          ornamentFinish: { type: 'string', enum: [...FINISHES], description: 'Ornament finish: metallic, glow, or flat.' },
          ornamentColor: { type: 'string', description: 'Optional #RRGGBB ornament tint.' },
          material: { type: 'string', enum: [...MATERIALS], description: 'Surface texture material.' },
          font: { type: 'string', enum: [...FONTS], description: 'Typography family.' },
          particles: { type: 'string', description: 'Built-in particle kind (e.g. petals, leaves, stars, rain, dandelion) or "none". Overridden if particleImagePath is provided.' },
          secondParticles: { type: 'string', description: 'Optional second-layer built-in particle kind or "none".' },
          frameImagePath: { type: 'string', description: 'Optional local path to a custom 9-slice composer border PNG/WebP.' },
          frameSlice: { type: 'array', items: { type: 'integer' }, minItems: 4, maxItems: 4, description: 'Optional [top, right, bottom, left] slice px (4-64, default [24,24,24,24]).' },
          particleImagePath: { type: 'string', description: 'Optional local path to a custom particle sprite image (auto-cutout supported).' },
          particleHabit: { type: 'string', enum: [...PARTICLE_HABITS], description: 'Motion habit for custom particle sprite (fall, rise, float; default: fall).' },
          stickerPaths: {
            type: 'array',
            maxItems: MAX_STICKERS,
            items: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                anchor: { type: 'string', enum: [...STICKER_ANCHORS] },
                size: { type: 'number' },
                x: { type: 'number' },
                y: { type: 'number' },
                layer: { type: 'string', enum: ['front', 'back'] },
                where: { type: 'string', enum: ['home', 'always'] },
                autoCutout: { type: 'boolean' },
              },
              required: ['path'],
              additionalProperties: false,
            },
            description: 'Optional up to 4 local sticker images placed on composer/corner/sidebar.',
          },
          petImagePath: { type: 'string', description: 'Optional local path to a desktop pet mascot image.' },
          petName: { type: 'string', description: 'Display name for the desktop pet (defaults to theme name).' },
          autoCutout: { type: 'boolean', description: 'Automatically remove flat white/solid backdrops on decor assets & inner center on custom frames (default: true).' },
          readLight: { type: 'number', minimum: 0.5, maximum: 1, description: 'Reading surface opacity for light variant (0.5-1, default 0.88).' },
          readDark: { type: 'number', minimum: 0.5, maximum: 1, description: 'Reading surface opacity for dark variant (0.5-1, default 0.84).' },
          nh: { type: 'number', minimum: 0, maximum: 360, description: 'Optional manual neutral hue (0-360).' },
          nc: { type: 'number', minimum: 0, maximum: 0.04, description: 'Optional manual neutral chroma (0-0.04).' },
          ah: { type: 'number', minimum: 0, maximum: 360, description: 'Optional manual accent hue (0-360).' },
          acc: { type: 'number', minimum: 0.02, maximum: 0.2, description: 'Optional manual accent chroma (0.02-0.2).' },
          outputPath: { type: 'string', description: 'Optional target .zip file path. Omitted or relative paths are confined to <dataDir>/mcp-builds/.' },
          overwrite: { type: 'boolean', description: 'Allow replacing an existing .zip file at outputPath (default: false).' },
          lang: { type: 'string', enum: ['zh', 'en'], description: 'Pack README/license label language (default: zh).' },
        },
        required: ['name'],
        additionalProperties: false,
      },
      handler: async args => {
        const name = sanitizeCustomThemeText(args.name, 60)
        if (!name) throw new Error('Theme name is required (1-60 visible characters).')
        const author = sanitizeCustomThemeText(args.author, 60) ?? 'local'
        const lic = licenseId(args.license) ?? 'personal'
        const version = parseCustomThemeVersion(args.version ?? '1.0.0')
        const rawId = asString(args.id)
        const id = rawId ?? slugifyId(name)
        if (!isCustomThemeId(id)) throw new Error(`Invalid theme ID "${id}". Use lowercase letters, digits and hyphens (2-48 chars).`)
        if (id.startsWith('official-')) throw new Error(`Custom theme ID "${id}" must not start with reserved prefix "official-".`)
        const lang: 'zh' | 'en' = args.lang === 'en' ? 'en' : 'zh'
        const autoCutout = args.autoCutout !== false

        const presetId = isThemePresetId(args.preset) ? args.preset : undefined
        const preset = presetId ? THEME_PRESETS[presetId] : undefined

        // 1. Background image + OKLCH palette extraction
        const bgPath = asString(args.backgroundPath)
        const focusArg = args.focus === 'left' || args.focus === 'right' ? args.focus : 'center'
        const preparedBg = bgPath
          ? prepareBackgroundImage(bgPath, {
              focus: focusArg,
              cropTopRatio: asNumber(args.cropTopRatio),
            })
          : null

        let extractedMode: Variant = preset?.defaultMode ?? 'light'
        let nh = 45
        let nc = 0.012
        let ah = 26
        let acc = 0.11

        if (preparedBg?.sampleRgba) {
          const clusters = extractPalette(preparedBg.sampleRgba, 6)
          const cands = candidatesFrom(clusters)
          const candId = args.candidate === 'vivid' || args.candidate === 'quiet' ? args.candidate : 'soft'
          const picked = cands.find(c => c.id === candId) ?? cands[0]
          if (picked) {
            extractedMode = picked.mode
            nh = picked.nh
            nc = picked.nc
            ah = picked.ah
            acc = picked.acc
          }
        }

        const mode: Variant = args.mode === 'light' || args.mode === 'dark' ? args.mode : extractedMode
        if (asNumber(args.nh) !== undefined) nh = ((asNumber(args.nh)! % 360) + 360) % 360
        if (asNumber(args.nc) !== undefined) nc = clamp(asNumber(args.nc)!, 0, 0.04)
        if (asNumber(args.ah) !== undefined) ah = ((asNumber(args.ah)! % 360) + 360) % 360
        if (asNumber(args.acc) !== undefined) acc = clamp(asNumber(args.acc)!, 0.02, 0.2)

        // 2. Decor assets (frame, custom particle, stickers, pet)
        const cutoutReport: Record<string, boolean> = {}
        const frameImagePath = asString(args.frameImagePath)
        const preparedFrame = frameImagePath ? prepareDecorImage(frameImagePath, 'frame', { autoCutout }) : null
        if (preparedFrame) cutoutReport.frame = preparedFrame.didCutout

        const particleImagePath = asString(args.particleImagePath)
        const preparedParticle = particleImagePath ? prepareDecorImage(particleImagePath, 'particle', { autoCutout }) : null
        if (preparedParticle) cutoutReport.particle = preparedParticle.didCutout

        const designStickers: DesignSticker[] = []
        const stickerFiles: Array<{ data: Uint8Array }> = []
        if (Array.isArray(args.stickerPaths)) {
          if (args.stickerPaths.length > MAX_STICKERS) {
            throw new Error(`At most ${MAX_STICKERS} stickers are allowed.`)
          }
          for (let i = 0; i < args.stickerPaths.length; i++) {
            const raw = args.stickerPaths[i] as Record<string, unknown>
            const sp = asString(raw?.path)
            if (!sp) throw new Error(`stickerPaths[${i}].path is required.`)
            const prep = prepareDecorImage(sp, 'sticker', { autoCutout: asBoolean(raw.autoCutout) ?? autoCutout })
            cutoutReport[`sticker-${i + 1}`] = prep.didCutout
            const anchorRaw = asString(raw.anchor)
            const anchor: StickerAnchor = (STICKER_ANCHORS as readonly string[]).includes(anchorRaw ?? '')
              ? (anchorRaw as StickerAnchor)
              : i === 0
                ? 'composer'
                : 'corner'
            const maxSz = STICKER_MAX_SIZE[anchor]
            designStickers.push({
              anchor,
              layer: raw.layer === 'back' ? 'back' : 'front',
              size: clamp(Math.round(asNumber(raw.size) ?? Math.min(96, maxSz)), 24, maxSz),
              x: clamp(Math.round(asNumber(raw.x) ?? 0), -80, 80),
              y: clamp(Math.round(asNumber(raw.y) ?? 0), -80, 80),
              opacity: 1,
              where: raw.where === 'always' ? 'always' : 'home',
              flip: false,
              ext: prep.ext,
            })
            stickerFiles.push({ data: prep.data })
          }
        }

        const petImagePath = asString(args.petImagePath)
        const preparedPet = petImagePath ? prepareDecorImage(petImagePath, 'pet', { autoCutout }) : null
        if (preparedPet) cutoutReport.pet = preparedPet.didCutout
        const designPet: DesignPet | null = preparedPet
          ? {
              name: sanitizeCustomThemeText(args.petName, 40) ?? (name.slice(0, 40).trim() || 'pet'),
              description: null,
              ext: preparedPet.ext,
            }
          : null

        // 3. Presentation & effects
        const profile = parseUiProfile(args.profile) ?? preset?.profile ?? (preparedBg ? 'paper' : 'quiet')
        const basePres: Presentation = {
          ...DEFAULT_PRESENTATION,
          ...presentationForProfile(profile),
          ...(preset?.presentation ?? {}),
        }
        const frameArg = asString(args.frame)
        if (preparedFrame) {
          basePres.frame = 'custom'
          basePres.frameImage = `frame.${preparedFrame.ext}`
          basePres.frameSlice = parseFrameSliceArg(args.frameSlice)
          if (basePres.ornamentStrength <= 0) basePres.ornamentStrength = 0.72
        } else if (frameArg) {
          if (frameArg === 'custom') throw new Error('frame="custom" requires frameImagePath.')
          if (!(FRAMES as readonly string[]).includes(frameArg)) {
            throw new Error(`Unknown frame "${frameArg}". Valid frames: ${FRAMES.join(', ')}, or "custom".`)
          }
          basePres.frame = frameArg as BuiltinFrame
          if (frameArg !== 'none' && basePres.ornamentStrength <= 0) basePres.ornamentStrength = 0.62
        }
        if (args.ornamentFinish === 'metallic' || args.ornamentFinish === 'glow' || args.ornamentFinish === 'flat') {
          basePres.ornamentFinish = args.ornamentFinish
        }
        const ornColor = asString(args.ornamentColor)
        if (ornColor && HEX_COLOR.test(ornColor)) basePres.ornamentColor = ornColor.toUpperCase()
        if ((MATERIALS as readonly string[]).includes(String(args.material ?? ''))) {
          basePres.material = args.material as Presentation['material']
        }
        if ((FONTS as readonly string[]).includes(String(args.font ?? ''))) {
          basePres.font = args.font as Presentation['font']
        }
        const presentation = parsePresentation(basePres)

        let particles: Particles | null = preset?.effects.particles ? { ...preset.effects.particles } : null
        let second: Particles | null = preset?.effects.second ? { ...preset.effects.second } : null
        const particleSprites: Record<string, { data: Uint8Array }> = {}

        if (preparedParticle) {
          const spriteFile = `particle.${preparedParticle.ext}`
          const habitRaw = asString(args.particleHabit)
          const habit: ParticleHabit = (PARTICLE_HABITS as readonly string[]).includes(habitRaw ?? '')
            ? (habitRaw as ParticleHabit)
            : CUSTOM_PARTICLE_DEFAULTS.habit
          particles = {
            kind: 'custom',
            sprite: spriteFile,
            habit,
            density: CUSTOM_PARTICLE_DEFAULTS.density,
            speed: CUSTOM_PARTICLE_DEFAULTS.speed,
            size: CUSTOM_PARTICLE_DEFAULTS.size,
            opacity: CUSTOM_PARTICLE_DEFAULTS.opacity,
            color: null,
            where: 'home',
          }
          particleSprites[spriteFile] = { data: preparedParticle.data }
        } else if ('particles' in args) {
          particles = buildParticleLayer(args.particles, particles)
        }
        if ('secondParticles' in args) {
          second = buildParticleLayer(args.secondParticles, second)
        }
        if (!particles) second = null

        const effects: SkinEffects = {
          particles,
          ...(second ? { second } : {}),
          motion: preset?.effects.motion ?? null,
        }

        const style: DesignStyle = {
          profile,
          bubble: preset?.style.bubble ?? (preparedBg ? 'tint' : 'outline'),
          glow: preset?.style.glow ?? (preparedBg ? 0.2 : 0),
          customize: {
            bubble: true,
            glow: true,
            surface: true,
            ...(effects.particles ? { effects: true as const } : {}),
            ...(designStickers.length > 0 ? { stickers: true as const } : {}),
          },
          accentActive: true,
          details: true,
          syntax: true,
          terminal: true,
        }

        const fxVal = focusArg === 'left' ? 0.22 : focusArg === 'right' ? 0.78 : 0.5
        const design: ThemeDesign = {
          mode,
          nh: Math.round(nh * 10) / 10,
          nc: Math.round(nc * 10000) / 10000,
          ah: Math.round(ah * 10) / 10,
          acc: Math.round(acc * 10000) / 10000,
          radius: 1,
          overrides: { light: {}, dark: {} },
          background: preparedBg
            ? {
                fx: fxVal,
                fy: 0.5,
                zoom: 1,
                blur: 0,
                read: {
                  light: clamp(asNumber(args.readLight) ?? 0.88, 0.5, 1),
                  dark: clamp(asNumber(args.readDark) ?? 0.84, 0.5, 1),
                },
                glass: 14,
                workBlur: 6,
              }
            : null,
          name,
          author,
          license: lic,
          version,
          remixOf: null,
          presentation,
          style,
          effects,
          ...(designStickers.length ? { stickers: designStickers } : {}),
          ...(designPet ? { pet: designPet } : {}),
        }

        const audit = auditTokens(design)
        const packFiles = await buildThemePack(
          design,
          preparedBg ? { data: preparedBg.data, ext: preparedBg.ext } : null,
          {
            id,
            lang,
            createdAt: new Date().toISOString(),
            createdWith: `cc-haha-skin MCP v${ctx.version}`,
            ...(stickerFiles.length ? { stickers: stickerFiles } : {}),
            ...(preparedPet ? { pet: { data: preparedPet.data } } : {}),
            ...(Object.keys(particleSprites).length ? { particleSprites } : {}),
            ...(preparedFrame ? { frameImage: { data: preparedFrame.data } } : {}),
          },
        )
        const zipBytes = writeZip(packFiles)

        // Read-back verification using the exact same engine validator the manager runs.
        const verifiedFiles = await readZip(zipBytes)
        const readBack = await readThemePack(verifiedFiles)

        const overwrite = args.overwrite === true
        const outPath = resolveSafeOutputZipPath(asString(args.outputPath), `${id}.zip`, join(ctx.dataDir, 'mcp-builds'), overwrite)
        atomicWriteZip(outPath, zipBytes, overwrite)

        return {
          ok: true,
          id: readBack.info?.id ?? id,
          name,
          version,
          license: lic,
          mode,
          outputPath: outPath,
          zipBytes: zipBytes.length,
          sha256: sha256Hex(zipBytes),
          files: packFiles.map(f => f.path),
          imageProcessing: {
            background: preparedBg ? { width: preparedBg.width, height: preparedBg.height, ext: preparedBg.ext, processedBy: preparedBg.processedBy } : null,
            cutouts: cutoutReport,
          },
          palette: {
            nh: design.nh,
            nc: design.nc,
            ah: design.ah,
            acc: design.acc,
            lightSwatches: { bg: audit._tokens.light.bg, sidebar: audit._tokens.light.s0, accent: audit._tokens.light.ac, text: audit._tokens.light.t1 },
            darkSwatches: { bg: audit._tokens.dark.bg, sidebar: audit._tokens.dark.s0, accent: audit._tokens.dark.ac, text: audit._tokens.dark.t1 },
          },
          readability: {
            allPassed: audit.allPassed,
            passed: audit.passed,
            total: audit.total,
            light: audit.light,
            dark: audit.dark,
          },
          nextStep: 'Call install_theme_pack with outputPath to import this verified pack into your local cc-haha-skin manager.',
        }
      },
    },

    {
      name: 'audit_theme_pack',
      description:
        'Validate and audit any cc-haha-skin .zip theme pack or theme folder: verifies manifest SHA-256 checksums, asset size/dimension/metadata limits, license remix rights, and all readability contrast checks for light and dark variants.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          packPath: { type: 'string', description: 'Local path to a .zip theme pack or unpacked theme directory.' },
        },
        required: ['packPath'],
        additionalProperties: false,
      },
      handler: async args => {
        const packPath = asString(args.packPath)
        if (!packPath) throw new Error('packPath is required.')
        const { files, absPath, sourceType } = await readPackOrFolder(packPath)
        const pack = await readThemePack(files)
        const parsedSkin = parseSkinTheme(JSON.parse(new TextDecoder().decode(files.get('theme.json'))))
        if (!parsedSkin.ok) throw new Error(`Invalid theme.json: ${parsedSkin.reason}`)
        const audit = auditTokens(pack.design)

        return {
          ok: audit.allPassed,
          path: absPath,
          sourceType,
          id: pack.info?.id ?? basename(absPath, '.zip'),
          name: pack.info?.name ?? pack.design.name,
          author: pack.info?.author ?? pack.design.author,
          version: pack.info?.version ?? pack.design.version,
          license: pack.info?.license ?? pack.design.license,
          remixAllowed: pack.remixAllowed,
          defaultVariant: pack.design.mode,
          frame: pack.design.presentation?.frame ?? 'none',
          profile: pack.design.style?.profile ?? null,
          assets: {
            background: pack.picture ? { file: pack.picture.file, bytes: pack.picture.data.length, mimeType: pack.picture.mimeType } : null,
            frameImage: pack.frameImage ? { file: pack.frameImage.file, bytes: pack.frameImage.data.length } : null,
            particleSprites: Object.values(pack.particleSprites).map(s => ({ file: s.file, bytes: s.data.length })),
            stickers: pack.stickers.map(s => ({ file: s.file, bytes: s.data.length })),
            pet: pack.pet ? { file: pack.pet.file, bytes: pack.pet.data.length, name: pack.design.pet?.name ?? null } : null,
          },
          readability: {
            allPassed: audit.allPassed,
            passed: audit.passed,
            total: audit.total,
            light: audit.light,
            dark: audit.dark,
          },
        }
      },
    },

    {
      name: 'repair_theme_pack',
      description:
        'Repair failing readability contrast tokens in an existing cc-haha-skin .zip theme pack using the engine contrast solver, respecting remix licenses, and write a new verified .zip pack.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          packPath: { type: 'string', description: 'Local path to the source .zip theme pack.' },
          outputPath: { type: 'string', description: 'Optional output .zip path (omitted or relative paths are confined to <dataDir>/mcp-builds/).' },
          overwrite: { type: 'boolean', description: 'Allow replacing an existing .zip file at outputPath (default: false).' },
          allowPersonalEdit: { type: 'boolean', description: 'Must be true if you are the owner repairing your own personal/reserved pack (default: false).' },
          bumpVersion: { type: 'boolean', description: 'Increment patch version automatically (default: true).' },
        },
        required: ['packPath'],
        additionalProperties: false,
      },
      handler: async args => {
        const packPath = asString(args.packPath)
        if (!packPath) throw new Error('packPath is required.')
        const { files, absPath } = await readPackOrFolder(packPath)
        const pack = await readThemePack(files)
        if (!allowsRemix(pack.info?.license ?? pack.design.license) && args.allowPersonalEdit !== true) {
          throw new Error(
            `Pack "${pack.info?.id ?? absPath}" has non-remixable license "${pack.info?.license ?? pack.design.license}". Pass allowPersonalEdit=true only if you own this pack.`,
          )
        }

        const beforeAudit = auditTokens(pack.design)
        const nextOverrides: Record<Variant, TokenOverrides> = {
          light: { ...pack.design.overrides.light },
          dark: { ...pack.design.overrides.dark },
        }
        const changedByVariant: Record<Variant, string[]> = { light: [], dark: [] }

        for (const variant of ['light', 'dark'] as const) {
          const curTokens = beforeAudit._tokens[variant]
          const fixed = repair(curTokens, variant)
          changedByVariant[variant] = fixed.changed
          for (const key of fixed.changed) {
            nextOverrides[variant][key] = fixed.tokens[key]
          }
        }

        let nextVersion = pack.info?.version ?? pack.design.version
        if (args.bumpVersion !== false) {
          const parts = parseCustomThemeVersion(nextVersion).split('.').map(Number)
          nextVersion = `${parts[0]}.${parts[1]}.${parts[2] + 1}`
        }

        const nextDesign: ThemeDesign = {
          ...pack.design,
          version: nextVersion,
          overrides: nextOverrides,
        }
        const afterAudit = auditTokens(nextDesign)

        const extFromFile = (f: string): 'webp' | 'png' | 'jpg' =>
          f.endsWith('.png') ? 'png' : f.endsWith('.jpg') || f.endsWith('.jpeg') ? 'jpg' : 'webp'

        const particleSprites: Record<string, { data: Uint8Array }> = {}
        for (const [k, v] of Object.entries(pack.particleSprites)) particleSprites[k] = { data: v.data }

        const rebuilt = await buildThemePack(
          nextDesign,
          pack.picture ? { data: pack.picture.data, ext: extFromFile(pack.picture.file) } : null,
          {
            id: pack.info?.id ?? undefined,
            createdAt: new Date().toISOString(),
            createdWith: `cc-haha-skin MCP v${ctx.version}`,
            ...(pack.stickers.length ? { stickers: pack.stickers.map(s => ({ data: s.data })) } : {}),
            ...(pack.pet ? { pet: { data: pack.pet.data } } : {}),
            ...(Object.keys(particleSprites).length ? { particleSprites } : {}),
            ...(pack.frameImage ? { frameImage: { data: pack.frameImage.data } } : {}),
          },
        )
        const zipBytes = writeZip(rebuilt)
        await readThemePack(await readZip(zipBytes))

        const rawBase = basename(absPath).replace(/\.zip$/i, '') || 'pack'
        const safeBase = rawBase.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'pack'
        const overwrite = args.overwrite === true
        const outPath = resolveSafeOutputZipPath(asString(args.outputPath), `${safeBase}-repaired.zip`, join(ctx.dataDir, 'mcp-builds'), overwrite)
        atomicWriteZip(outPath, zipBytes, overwrite)

        return {
          ok: afterAudit.allPassed,
          inputPath: absPath,
          outputPath: outPath,
          version: nextVersion,
          sha256: sha256Hex(zipBytes),
          changedTokens: changedByVariant,
          before: { passed: beforeAudit.passed, total: beforeAudit.total, allPassed: beforeAudit.allPassed },
          after: { passed: afterAudit.passed, total: afterAudit.total, allPassed: afterAudit.allPassed },
        }
      },
    },

    {
      name: 'list_local_themes',
      description:
        'List all official and imported themes available in the local cc-haha-skin manager library, along with the currently active theme ID.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          source: { type: 'string', enum: ['all', 'official', 'imported'], description: 'Filter by theme source (default: all).' },
        },
        additionalProperties: false,
      },
      handler: async args => {
        const lib = createLibrary(ctx)
        const all = await lib.list()
        const filter = args.source === 'official' || args.source === 'imported' ? args.source : 'all'
        const themes = filter === 'all' ? all : all.filter(t => t.source === filter)
        return {
          dataDir: lib.dataDir,
          officialDir: lib.officialDir,
          currentThemeId: lib.current(),
          total: all.length,
          officialCount: all.filter(t => t.source === 'official').length,
          importedCount: all.filter(t => t.source === 'imported').length,
          themes: themes.map(t => ({
            id: t.id,
            name: t.name,
            nameEn: t.nameEn,
            source: t.source,
            version: t.version,
            defaultVariant: t.defaultVariant,
            license: t.license.id,
            hasPicture: t.hasPicture,
            hasEffects: t.hasEffects,
            stickers: t.stickers,
            pet: t.pet,
            swatches: t.swatches,
          })),
        }
      },
    },

    {
      name: 'install_theme_pack',
      description:
        'Atomically validate and import a local .zip theme pack into the user cc-haha-skin manager library (never modifies Claude Code Haha itself). Optionally sets it as the active theme in cc-haha-skin settings.json when activate=true.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          packPath: { type: 'string', description: 'Local path to the verified .zip theme pack to import.' },
          activate: { type: 'boolean', description: 'Also select this theme as active in cc-haha-skin settings.json (default: false; import only).' },
        },
        required: ['packPath'],
        additionalProperties: false,
      },
      handler: async args => {
        const packPath = asString(args.packPath)
        if (!packPath) throw new Error('packPath is required.')
        const { absPath, bytes } = readSafeLocalFile(packPath)
        const lib = createLibrary(ctx)
        const staged = await lib.beginImport(bytes)
        if (!staged.ok) {
          throw new Error(`Import rejected (${staged.code}): ${staged.message}`)
        }
        staged.commit()
        const activate = args.activate === true
        if (activate) lib.setCurrent(staged.entry.id)
        return {
          ok: true,
          sourcePackPath: absPath,
          dataDir: lib.dataDir,
          id: staged.entry.id,
          name: staged.entry.name,
          version: staged.entry.version,
          replaced: staged.replaced,
          activated: activate,
          currentThemeId: lib.current(),
          note: activate
            ? 'Theme imported and set as active in cc-haha-skin. Open or reload cc-haha via the cc-haha-skin manager to see it live.'
            : 'Theme imported into cc-haha-skin library. Open the Themes panel in cc-haha to preview and apply it.',
        }
      },
    },
  ]

  const resources: McpResourceDef[] = [
    {
      uri: 'cchaha://catalog/ornaments',
      name: 'Ornament Frame Families (16 built-in + custom)',
      description: 'All 16 built-in ornament border families (including origami) plus custom 9-slice border configuration.',
      mimeType: 'application/json',
      read: async () => JSON.stringify({ builtIn: FRAMES, supportsCustom9Slice: true, finishes: FINISHES, defaultSlice: DEFAULT_FRAME_SLICE }, null, 2),
    },
    {
      uri: 'cchaha://catalog/effects',
      name: 'Ambient Particle Effects & Atmosphere Presets',
      description: 'All built-in particle kinds, custom sprite motion habits, and dual-layer atmosphere presets.',
      mimeType: 'application/json',
      read: async () => JSON.stringify({ particleKinds: PARTICLE_KINDS, customHabits: PARTICLE_HABITS, atmospherePresets: ATMOSPHERE_PRESETS }, null, 2),
    },
    {
      uri: 'cchaha://catalog/profiles',
      name: 'UI Style Profiles & Theme Presets',
      description: 'All 12 UI profiles, 6 design groups, and curated theme presets.',
      mimeType: 'application/json',
      read: async () => JSON.stringify({ profiles: UI_PROFILES, groups: UI_PROFILE_GROUPS, presets: THEME_PRESETS }, null, 2),
    },
    {
      uri: 'cchaha://library/themes',
      name: 'Local cc-haha-skin Theme Library',
      description: 'Live snapshot of official and imported themes in the local cc-haha-skin manager directory.',
      mimeType: 'application/json',
      read: async () => {
        const lib = createLibrary(ctx)
        const list = await lib.list()
        return JSON.stringify({ dataDir: lib.dataDir, currentThemeId: lib.current(), count: list.length, themes: list }, null, 2)
      },
    },
  ]

  const prompts: McpPromptDef[] = [
    {
      name: 'create-theme-workflow',
      description: 'End-to-end guided workflow to craft a custom cc-haha theme locally from a mood/subject or local artwork.',
      arguments: [
        { name: 'idea', description: 'Theme concept or mood (e.g. "雨夜赛博咖啡馆" or "秋日红枫书房").', required: true },
        { name: 'mood', description: 'light or dark (optional).', required: false },
      ],
      get: args => ({
        description: 'Step-by-step local theme creation workflow using cc-haha-skin MCP tools.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Help me design and build a custom cc-haha theme locally for: "${args.idea || 'a calm reading workspace'}"${args.mood ? ` (preferred mode: ${args.mood})` : ''}.`,
                'Follow these steps using cc-haha-skin MCP tools:',
                '1. Call list_design_options to pick a fitting ornament frame, UI profile, and ambient effects (avoid over-decorating).',
                '2. Call get_asset_prompt for the background (and optionally particle/sticker/frame/pet if bespoke decor adds real value).',
                '3. If a local image generator is available, generate the artwork locally; otherwise present the prompts so I can supply local image paths.',
                '4. Call build_theme_pack with the local image path(s), verify readability is 100% passing for both light and dark, and offer to call install_theme_pack once I approve.',
              ].join('\n'),
            },
          },
        ],
      }),
    },
    {
      name: 'generate-asset-prompt',
      description: 'Build a composition-safe AI image prompt for any of the 5 cc-haha-skin asset types.',
      arguments: [
        { name: 'assetType', description: 'background, frame, particle, sticker, or pet.', required: true },
        { name: 'subject', description: 'Subject description.', required: true },
      ],
      get: args => ({
        description: 'Generate a composition-safe cc-haha-skin asset prompt.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Call cc-haha-skin tool get_asset_prompt with assetType="${args.assetType || 'background'}" and subject="${args.subject || ''}", then present the prompt ready to copy.`,
            },
          },
        ],
      }),
    },
  ]

  return { tools, resources, prompts }
}
