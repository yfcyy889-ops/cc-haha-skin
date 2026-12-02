import { createHash, randomBytes } from 'node:crypto'
import { linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  ATMOSPHERE_PRESETS,
  BUBBLE_STYLES,
  CUSTOM_PARTICLE_DEFAULTS,
  CUSTOM_THEME_TOKENS,
  DEFAULT_FRAME_SLICE,
  DEFAULT_PRESENTATION,
  DEFAULT_TWEAKS,
  FRAMES,
  FRAME_SLICE_LIMITS,
  LICENSES,
  PACK_LIMITS,
  PARTICLE_DEFAULTS,
  PARTICLE_HABITS,
  PARTICLE_KINDS,
  PROMPT_ASSET_TYPES,
  PROMPT_STYLES,
  SKIN_DEFAULT_GLASS,
  SKIN_LIMITS,
  STICKER_ANCHORS,
  STICKER_MAX_SIZE,
  STYLE_LIMITS,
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
  parseSkinTweaks,
  parseUiProfile,
  petFolderName,
  presentationForProfile,
  readThemePack,
  readZip,
  repair,
  sanitizeCustomThemeText,
  syntaxColors,
  writeZip,
  type BubbleStyle,
  type BuiltinFrame,
  type BuiltinParticleKind,
  type CustomThemeToken,
  type DesignPet,
  type DesignSticker,
  type DesignStyle,
  type FrameSlice,
  type ParticleHabit,
  type Particles,
  type Presentation,
  type ReadPack,
  type PromptAssetType,
  type PromptLang,
  type PromptMood,
  type PromptPerson,
  type PromptStyle,
  type SkinEffects,
  type SkinTweaks,
  type StickerAnchor,
  type ThemeDesign,
  type TokenOverrides,
  type UiProfile,
  type Variant,
} from '../../../packages/engine/src/index.ts'
import { Library, type Schedule } from '../../manager/src/library.ts'
import {
  DEFAULT_LIVE_WAIT_MS,
  MAX_LIVE_WAIT_MS,
  inspectCcHahaEnvironment,
  readLiveStatus,
  sendLiveCommand,
  type SendLiveCommandResult,
} from './cchaha-bridge.ts'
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
const TIME_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const MAX_STICKERS = 4
const MATERIALS = ['plain', 'parchment', 'linen', 'brushed', 'glass'] as const
const FONTS = ['system', 'serif', 'humanist', 'mono'] as const
const FINISHES = ['metallic', 'glow', 'flat'] as const
const COLOR_TOKENS = new Set<string>(CUSTOM_THEME_TOKENS.filter(k => !k.startsWith('shadow-') && !k.endsWith('-rgb')))

function parseOverridesArg(raw: unknown): Record<Variant, TokenOverrides> {
  const out: Record<Variant, TokenOverrides> = { light: {}, dark: {} }
  if (raw === undefined || raw === null) return out
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('overrides must be an object with optional light and dark maps.')
  const rec = raw as Record<string, unknown>
  assertAllowedKeys(rec, ['light', 'dark'], 'overrides')
  for (const variant of ['light', 'dark'] as const) {
    const map = rec[variant]
    if (map === undefined || map === null) continue
    if (typeof map !== 'object' || Array.isArray(map)) throw new Error(`overrides.${variant} must be an object mapping token names to #RRGGBB hex colours.`)
    for (const [rawKey, rawVal] of Object.entries(map as Record<string, unknown>)) {
      const key = rawKey.replace(/^--cc-/, '')
      if (!COLOR_TOKENS.has(key)) throw new Error(`Unknown or non-colour token "${rawKey}" in overrides.${variant}.`)
      const val = asString(rawVal)
      if (!val || !HEX_COLOR.test(val)) throw new Error(`overrides.${variant}.${rawKey} must be a #RRGGBB hex colour.`)
      out[variant][key as CustomThemeToken] = val.toUpperCase()
    }
  }
  return out
}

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

function assertAllowedKeys(obj: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const allowedSet = new Set(allowed)
  const unknown = Object.keys(obj).filter(k => !allowedSet.has(k))
  if (unknown.length > 0) {
    throw new Error(`Unknown field(s) in ${label}: ${unknown.join(', ')}`)
  }
}

function resolveWaitMs(raw: unknown): number {
  if (raw === undefined) return DEFAULT_LIVE_WAIT_MS
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 50 || raw > MAX_LIVE_WAIT_MS) {
    throw new Error(`waitMs must be a finite number between 50 and ${MAX_LIVE_WAIT_MS}.`)
  }
  return Math.round(raw)
}

async function buildCcHahaStatus(ctx: McpContext): Promise<Record<string, unknown>> {
  const lib = createLibrary(ctx)
  const all = await lib.list()
  const settings = lib.settings()
  const env = inspectCcHahaEnvironment(ctx.dataDir, lib.petsRoot, settings.pets)
  return {
    liveRunning: env.liveRunning,
    liveStatusSymlinkBlocked: env.liveStatusSymlinkBlocked,
    ...(env.liveStatusSymlinkBlocked
      ? { warning: 'Refused symlinked live-status.json; live bridge disabled for safety.' }
      : {}),
    ccHahaVersion: env.liveStatus?.ccHahaVersion ?? env.ccHahaInstallation.version ?? null,
    managerVersion: env.liveStatus?.managerVersion ?? ctx.version,
    mcpVersion: ctx.version,
    currentThemeId: env.liveRunning ? (env.liveStatus?.currentThemeId ?? settings.current) : settings.current,
    savedThemeId: settings.current,
    pages: env.liveRunning ? (env.liveStatus?.pages ?? 0) : 0,
    verified: env.liveRunning ? Boolean(env.liveStatus?.verified) : false,
    updatedAt: env.liveStatus?.updatedAt ?? null,
    lastCommand: env.liveStatus?.lastCommand ?? null,
    library: {
      dataDir: lib.dataDir,
      officialCount: all.filter(t => t.source === 'official').length,
      importedCount: all.filter(t => t.source === 'imported').length,
      total: all.length,
      schedule: settings.schedule,
    },
    capabilities: {
      pillowAvailable: env.pillowAvailable,
      liveHotReload: env.liveRunning,
    },
    launcher: env.launcher,
    ccHahaInstallation: env.ccHahaInstallation,
    pets: {
      count: env.installedPetsCount,
      managedCount: Object.keys(settings.pets).length,
      installed: env.installedPets,
    },
  }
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

function normalizePathForPrefixCheck(p: string): string {
  const resolved = resolve(p).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? resolved.replace(/\//g, '\\').toLowerCase() : resolved
}

function isWithinOrEqualPath(candidate: string, root: string): boolean {
  const normCandidate = normalizePathForPrefixCheck(candidate)
  const normRoot = normalizePathForPrefixCheck(root)
  if (!normRoot) return false
  const slash = process.platform === 'win32' ? '\\' : sep
  return normCandidate === normRoot || normCandidate.startsWith(normRoot + slash)
}

function assertNotForbiddenOutputPath(absPath: string, dataDir: string, buildsDir: string): void {
  const safeDataDir = assertSafeLocalPath(dataDir)
  const updatesDir = join(safeDataDir, 'updates')
  if (isWithinOrEqualPath(absPath, updatesDir)) {
    throw new Error(`Refusing to write pack into manager updates directory: ${absPath}`)
  }

  for (const seg of absPath.split(/[\\/]+/)) {
    const lower = seg.trim().toLowerCase()
    if (lower === 'claude code haha' || lower === 'claude code haha.app') {
      throw new Error(`Refusing to write pack into Claude Code Haha installation path: ${absPath}`)
    }
  }

  const forbiddenRoots: string[] = []
  if (process.platform === 'win32') {
    forbiddenRoots.push('C:\\Program Files\\Claude Code Haha')
    for (const base of [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs') : undefined,
    ]) {
      if (base && base.trim()) forbiddenRoots.push(join(base, 'Claude Code Haha'))
    }
  } else if (process.platform === 'darwin') {
    forbiddenRoots.push('/Applications/Claude Code Haha.app')
  }

  // Also block the recorded cc-haha installation folder from <dataDir>/cc-haha-path.txt
  try {
    const pathTxt = join(safeDataDir, 'cc-haha-path.txt')
    const st = lstatSync(pathTxt)
    if (!st.isSymbolicLink() && st.isFile() && st.size > 0 && st.size <= 4096) {
      const firstLine = readFileSync(pathTxt, 'utf8').trim().split(/\r?\n/, 1)[0]?.trim() ?? ''
      if (firstLine && !firstLine.includes('\0')) {
        const installDir = dirname(resolve(firstLine))
        if (installDir && dirname(installDir) !== installDir && !isWithinOrEqualPath(buildsDir, installDir)) {
          forbiddenRoots.push(installDir)
        }
      }
    }
  } catch {
    /* ignore missing or unreadable cc-haha-path.txt */
  }

  for (const root of forbiddenRoots) {
    if (isWithinOrEqualPath(absPath, root)) {
      throw new Error(`Refusing to write pack into Claude Code Haha installation path: ${absPath}`)
    }
  }
}

function resolveSafeOutputZipPath(
  rawOutput: string | undefined,
  defaultFileName: string,
  buildsDir: string,
  overwrite: boolean,
  dataDir: string,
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
  assertNotForbiddenOutputPath(abs, dataDir, safeBuildsDir)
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
  if (!overwrite) {
    let wroteTmp = false
    try {
      writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 })
      wroteTmp = true
      linkSync(tmp, abs)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'EEXIST') {
        throw new Error(`Output file already exists: ${abs}. Pass overwrite=true to replace it.`)
      }
      if (wroteTmp && (code === 'EXDEV' || code === 'ENOTSUP' || code === 'ENOSYS' || code === 'EPERM')) {
        try {
          writeFileSync(abs, data, { flag: 'wx', mode: 0o600 })
          return
        } catch (wxErr) {
          if ((wxErr as NodeJS.ErrnoException)?.code === 'EEXIST') {
            throw new Error(`Output file already exists: ${abs}. Pass overwrite=true to replace it.`)
          }
          throw wxErr
        }
      }
      throw err
    } finally {
      if (wroteTmp) {
        try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
      }
    }
  }
  try {
    writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 })
    try {
      const latest = lstatSync(abs)
      if (latest.isSymbolicLink()) throw new Error(`Refusing to overwrite symbolic link: ${abs}`)
      if (!latest.isFile()) throw new Error(`Refusing to overwrite non-file path: ${abs}`)
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
    }
    renameSync(tmp, abs)
  } catch (err) {
    try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw err
  }
}

function createLibrary(ctx: McpContext): Library {
  const safeDataDir = assertSafeLocalPath(ctx.dataDir)
  return new Library({
    dataDir: safeDataDir,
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

function assertCanEditPack(pack: ReadPack, path: string, ctx: McpContext, allowPersonalEdit: unknown, sourceId?: string): void {
  if (pack.remixAllowed) return
  const name = pack.info?.id ?? sourceId ?? path
  const reason = `Base theme "${name}" has non-remixable license "${pack.design.license}".`
  if (sourceId?.startsWith('official-') || pack.info?.id?.startsWith('official-') || (ctx.officialDir && isWithinOrEqualPath(path, ctx.officialDir))) {
    throw new Error(`${reason} Official themes do not allow a personal-edit override.`)
  }
  if (allowPersonalEdit !== true) throw new Error(`${reason} Pass allowPersonalEdit=true only if you own this theme.`)
}

function restrictedAssetCheck(base: ReadPack, outputLicense: string): (bytes: Uint8Array) => void {
  const assets = [base.picture, base.frameImage, ...Object.values(base.particleSprites), ...base.stickers, base.pet]
  const hashes = new Set(assets.flatMap(asset => asset ? [sha256Hex(asset.data)] : []))
  return bytes => {
    if (hashes.has(sha256Hex(bytes))) {
      throw new Error(`Cannot use license "${outputLicense}" while retaining assets from a "${base.design.license}" theme. Remove or replace all restricted images first.`)
    }
  }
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
  const buildThemeSchema = {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Display name of the theme (1-60 chars).' },
      remixFrom: {
        type: 'string',
        description:
          'Optional base theme to remix incrementally: pass an existing local theme ID (e.g. "official-rainydesk" or an imported ID from list_local_themes) or a local .zip / theme folder path. Unspecified assets carry over. Token overrides carry over only when the wallpaper and palette inputs are unchanged.',
      },
      allowPersonalEdit: {
        type: 'boolean',
        description: 'Set true only for your own non-remixable pack. Unavailable for non-remixable official themes (default: false).',
      },
      clearBackground: {
        type: 'boolean',
        description: 'When remixFrom is set, set true to drop the base wallpaper and build a pure-palette remix (default: false).',
      },
      author: { type: 'string', description: 'Author name (default: "local").' },
      id: { type: 'string', description: 'Optional lowercase theme ID slug (letters, digits, hyphens; must not collide with official-*).' },
      license: { type: 'string', enum: Object.keys(LICENSES), description: 'License ID (default: personal). Reused personal/reserved images cannot be relicensed as cc0 or remix.' },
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
      bubble: { type: 'string', enum: [...BUBBLE_STYLES], description: 'Optional message bubble style (tint, outline, glass, accent, plain).' },
      glow: { type: 'number', minimum: 0, maximum: 1, description: 'Optional composer glow intensity (0-1).' },
      radius: { type: 'number', minimum: STYLE_LIMITS.radiusMin, maximum: STYLE_LIMITS.radiusMax, description: 'Optional corner radius scale (0.4=sharp, 1=default, 1.6=rounded).' },
      overrides: {
        type: 'object',
        properties: {
          light: { type: 'object', additionalProperties: { type: 'string' } },
          dark: { type: 'object', additionalProperties: { type: 'string' } },
        },
        additionalProperties: false,
        description: 'Optional exact #RRGGBB token overrides per variant (accepts short token keys like "ac", "bg", "t1" or "--cc-ac").',
      },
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
  }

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
      inputSchema: buildThemeSchema,
      handler: async args => {
        assertAllowedKeys(args, Object.keys(buildThemeSchema.properties), 'build_theme_pack')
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

        // 0. Optional incremental remix base (existing local theme ID or .zip/folder path)
        const extFromFile = (f: string): 'webp' | 'png' | 'jpg' =>
          f.endsWith('.png') ? 'png' : f.endsWith('.jpg') || f.endsWith('.jpeg') ? 'jpg' : 'webp'
        const remixFrom = asString(args.remixFrom)
        let basePack: Awaited<ReturnType<typeof readThemePack>> | null = null
        let baseId: string | null = null
        if (remixFrom) {
          let sourcePath = remixFrom
          if (isCustomThemeId(remixFrom)) {
            if (remixFrom.startsWith('official-') && ctx.officialDir) {
              const cand = join(ctx.officialDir, remixFrom.slice('official-'.length))
              try {
                if (lstatSync(cand).isDirectory()) sourcePath = cand
              } catch { /* fall through */ }
            }
            if (sourcePath === remixFrom) {
              const candZip = join(assertSafeLocalPath(ctx.dataDir), 'themes', `${remixFrom}.zip`)
              try {
                if (lstatSync(candZip).isFile()) sourcePath = candZip
              } catch { /* fall through */ }
            }
          }
          const { files: baseFiles, absPath: baseAbsPath } = await readPackOrFolder(sourcePath)
          basePack = await readThemePack(baseFiles)
          assertCanEditPack(basePack, baseAbsPath, ctx, args.allowPersonalEdit, isCustomThemeId(remixFrom) ? remixFrom : undefined)
          baseId = basePack.info?.id ?? (isCustomThemeId(remixFrom) ? remixFrom : 'hs-' + sha256Hex(baseFiles.get('theme.json')!).slice(0, 12))
        }
        const baseDesign = basePack?.design ?? null
        const checkAsset = basePack && !basePack.remixAllowed && allowsRemix(lic) ? restrictedAssetCheck(basePack, lic) : undefined

        // 1. Background image + OKLCH palette extraction
        const bgPath = asString(args.backgroundPath)
        const clearBackground = args.clearBackground === true
        const focusArg = args.focus === 'left' || args.focus === 'right' ? args.focus : 'center'
        const preparedBg = bgPath
          ? prepareBackgroundImage(bgPath, {
              focus: focusArg,
              cropTopRatio: asNumber(args.cropTopRatio),
              checkSource: checkAsset,
            })
          : null
        const effectiveBg: { data: Uint8Array; ext: 'webp' | 'png' | 'jpg' } | null = preparedBg
          ? { data: preparedBg.data, ext: preparedBg.ext }
          : !clearBackground && basePack?.picture
            ? { data: basePack.picture.data, ext: extFromFile(basePack.picture.file) }
            : null

        let extractedMode: Variant = preset?.defaultMode ?? baseDesign?.mode ?? 'light'
        let nh = baseDesign?.nh ?? 45
        let nc = baseDesign?.nc ?? 0.012
        let ah = baseDesign?.ah ?? 26
        let acc = baseDesign?.acc ?? 0.11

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
        const preparedFrame = frameImagePath ? prepareDecorImage(frameImagePath, 'frame', { autoCutout, checkSource: checkAsset }) : null
        if (preparedFrame) cutoutReport.frame = preparedFrame.didCutout

        const particleImagePath = asString(args.particleImagePath)
        const preparedParticle = particleImagePath ? prepareDecorImage(particleImagePath, 'particle', { autoCutout, checkSource: checkAsset }) : null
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
            const prep = prepareDecorImage(sp, 'sticker', { autoCutout: asBoolean(raw.autoCutout) ?? autoCutout, checkSource: checkAsset })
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
        } else if (basePack && baseDesign?.stickers?.length && basePack.stickers.length === baseDesign.stickers.length) {
          for (let i = 0; i < baseDesign.stickers.length; i++) {
            designStickers.push({ ...baseDesign.stickers[i] })
            stickerFiles.push({ data: basePack.stickers[i].data })
          }
        }

        const petImagePath = asString(args.petImagePath)
        const preparedPet = petImagePath ? prepareDecorImage(petImagePath, 'pet', { autoCutout, checkSource: checkAsset }) : null
        if (preparedPet) cutoutReport.pet = preparedPet.didCutout
        const carriedPet = !preparedPet && basePack?.pet && baseDesign?.pet ? { design: baseDesign.pet, data: basePack.pet.data } : null
        const designPet: DesignPet | null = preparedPet
          ? {
              name: sanitizeCustomThemeText(args.petName, 40) ?? (name.slice(0, 40).trim() || 'pet'),
              description: null,
              ext: preparedPet.ext,
            }
          : carriedPet
            ? {
                ...carriedPet.design,
                name: sanitizeCustomThemeText(args.petName, 40) ?? carriedPet.design.name,
              }
            : null
        const effectivePetFile: { data: Uint8Array } | null = preparedPet
          ? { data: preparedPet.data }
          : carriedPet
            ? { data: carriedPet.data }
            : null

        // 3. Presentation & effects
        const explicitProfile = parseUiProfile(args.profile)
        const profile = explicitProfile ?? preset?.profile ?? baseDesign?.style?.profile ?? (effectiveBg ? 'paper' : 'quiet')
        const basePres: Presentation = {
          ...DEFAULT_PRESENTATION,
          ...presentationForProfile(profile),
          ...(!explicitProfile && !preset && baseDesign?.presentation ? baseDesign.presentation : {}),
          ...(preset?.presentation ?? {}),
        }
        const frameArg = asString(args.frame)
        let effectiveFrameImage: { data: Uint8Array } | null = null
        if (preparedFrame) {
          basePres.frame = 'custom'
          basePres.frameImage = `frame.${preparedFrame.ext}`
          basePres.frameSlice = parseFrameSliceArg(args.frameSlice)
          if (basePres.ornamentStrength <= 0) basePres.ornamentStrength = 0.72
          effectiveFrameImage = { data: preparedFrame.data }
        } else if (frameArg) {
          if (frameArg === 'custom') {
            if (!basePack?.frameImage || !baseDesign?.presentation?.frameImage) {
              throw new Error('frame="custom" requires frameImagePath.')
            }
            basePres.frame = 'custom'
            basePres.frameImage = baseDesign.presentation.frameImage
            basePres.frameSlice = args.frameSlice ? parseFrameSliceArg(args.frameSlice) : (baseDesign.presentation.frameSlice ?? [...DEFAULT_FRAME_SLICE])
            effectiveFrameImage = { data: basePack.frameImage.data }
          } else {
            if (!(FRAMES as readonly string[]).includes(frameArg)) {
              throw new Error(`Unknown frame "${frameArg}". Valid frames: ${FRAMES.join(', ')}, or "custom".`)
            }
            basePres.frame = frameArg as BuiltinFrame
            delete basePres.frameImage
            delete basePres.frameSlice
            if (frameArg !== 'none' && basePres.ornamentStrength <= 0) basePres.ornamentStrength = 0.62
          }
        } else if (basePres.frame === 'custom' && basePack?.frameImage) {
          if (args.frameSlice) basePres.frameSlice = parseFrameSliceArg(args.frameSlice)
          effectiveFrameImage = { data: basePack.frameImage.data }
        } else if (basePres.frame === 'custom' && !basePack?.frameImage) {
          basePres.frame = 'none'
          delete basePres.frameImage
          delete basePres.frameSlice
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

        const baseEffects = preset?.effects ?? baseDesign?.effects
        let particles: Particles | null = baseEffects?.particles ? { ...baseEffects.particles } : null
        let second: Particles | null = baseEffects?.second ? { ...baseEffects.second } : null
        const particleSprites: Record<string, { data: Uint8Array }> = {}
        if (!preset && basePack?.particleSprites) {
          for (const [k, v] of Object.entries(basePack.particleSprites)) {
            particleSprites[k] = { data: v.data }
          }
        }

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
        } else if (particles?.kind === 'custom' && asString(args.particleHabit)) {
          const habitRaw = asString(args.particleHabit)!
          if ((PARTICLE_HABITS as readonly string[]).includes(habitRaw)) {
            particles = { ...particles, habit: habitRaw as ParticleHabit }
          }
        }
        if ('secondParticles' in args) {
          second = buildParticleLayer(args.secondParticles, second)
        }
        if (!particles) second = null
        // Prune any inherited custom particle sprites no longer referenced by either layer.
        const usedSprites = new Set<string>()
        for (const layer of [particles, second]) {
          if (layer?.kind === 'custom' && layer.sprite) usedSprites.add(layer.sprite)
        }
        for (const key of Object.keys(particleSprites)) {
          if (!usedSprites.has(key)) delete particleSprites[key]
        }

        const effects: SkinEffects = {
          particles,
          ...(second ? { second } : {}),
          ...(baseEffects?.wind ? { wind: baseEffects.wind } : {}),
          motion: baseEffects?.motion ?? null,
        }

        const bubbleArg = asString(args.bubble)
        const bubble: BubbleStyle = bubbleArg && (BUBBLE_STYLES as readonly string[]).includes(bubbleArg)
          ? (bubbleArg as BubbleStyle)
          : preset?.style.bubble ?? baseDesign?.style?.bubble ?? (effectiveBg ? 'tint' : 'outline')
        const glowVal = asNumber(args.glow) !== undefined ? clamp(asNumber(args.glow)!, 0, 1) : (preset?.style.glow ?? baseDesign?.style?.glow ?? (effectiveBg ? 0.2 : 0))
        const radiusVal = asNumber(args.radius) !== undefined ? clamp(asNumber(args.radius)!, STYLE_LIMITS.radiusMin, STYLE_LIMITS.radiusMax) : (baseDesign?.radius ?? 1)
        const parsedOverrides = parseOverridesArg(args.overrides)
        const newPalette = bgPath || ['nh', 'nc', 'ah', 'acc', 'candidate'].some(key => Object.hasOwn(args, key))
        const inheritedOverrides = newPalette ? undefined : baseDesign?.overrides
        const overrides: Record<Variant, TokenOverrides> = {
          light: { ...inheritedOverrides?.light, ...parsedOverrides.light },
          dark: { ...inheritedOverrides?.dark, ...parsedOverrides.dark },
        }

        const inheritedStyle = preset ? undefined : baseDesign?.style
        const customize: NonNullable<DesignStyle['customize']> = { ...inheritedStyle?.customize }
        if (!inheritedStyle || args.bubble !== undefined) customize.bubble = true
        if (!inheritedStyle || args.glow !== undefined) customize.glow = true
        if (!inheritedStyle || bgPath || args.readLight !== undefined || args.readDark !== undefined) customize.surface = true
        if (args.radius !== undefined) customize.radius = true
        if ((!inheritedStyle && effects.particles) || preparedParticle || args.particles !== undefined || args.secondParticles !== undefined || args.particleHabit !== undefined) customize.effects = true
        if ((!inheritedStyle && designStickers.length) || Array.isArray(args.stickerPaths)) customize.stickers = true
        const baseStyle = preset?.style ?? inheritedStyle
        const style: DesignStyle = {
          profile: inheritedStyle && !explicitProfile ? inheritedStyle.profile : profile,
          bubble,
          glow: glowVal,
          customize,
          accentActive: baseStyle?.accentActive ?? true,
          details: baseStyle?.details ?? true,
          syntax: baseStyle?.syntax ?? true,
          terminal: baseStyle?.terminal ?? true,
        }

        const fxVal = args.focus ? (focusArg === 'left' ? 0.22 : focusArg === 'right' ? 0.78 : 0.5) : (baseDesign?.background?.fx ?? 0.5)
        const design: ThemeDesign = {
          mode,
          nh: Math.round(nh * 10) / 10,
          nc: Math.round(nc * 10000) / 10000,
          ah: Math.round(ah * 10) / 10,
          acc: Math.round(acc * 10000) / 10000,
          radius: Math.round(radiusVal * 100) / 100,
          overrides,
          background: effectiveBg
            ? {
                ...baseDesign?.background,
                fx: fxVal,
                fy: baseDesign?.background?.fy ?? 0.5,
                zoom: baseDesign?.background?.zoom ?? 1,
                blur: baseDesign?.background?.blur ?? 0,
                read: {
                  light: clamp(asNumber(args.readLight) ?? baseDesign?.background?.read?.light ?? 0.88, 0.5, 1),
                  dark: clamp(asNumber(args.readDark) ?? baseDesign?.background?.read?.dark ?? 0.84, 0.5, 1),
                },
                glass: baseDesign?.background?.glass ?? 14,
                workBlur: baseDesign?.background?.workBlur ?? 6,
              }
            : null,
          name,
          author,
          license: lic,
          version,
          remixOf: basePack && baseId
            ? {
                id: baseId,
                name: basePack.info?.name || basePack.design.name || baseId,
                author: basePack.info?.author ?? (basePack.design.author || null),
              }
            : null,
          presentation,
          style,
          effects,
          ...(designStickers.length ? { stickers: designStickers } : {}),
          ...(designPet ? { pet: designPet } : {}),
        }

        const audit = auditTokens(design)
        const packFiles = await buildThemePack(
          design,
          effectiveBg,
          {
            id,
            lang,
            createdAt: new Date().toISOString(),
            createdWith: `cc-haha-skin MCP v${ctx.version}`,
            ...(stickerFiles.length ? { stickers: stickerFiles } : {}),
            ...(effectivePetFile ? { pet: effectivePetFile } : {}),
            ...(Object.keys(particleSprites).length ? { particleSprites } : {}),
            ...(effectiveFrameImage ? { frameImage: effectiveFrameImage } : {}),
          },
        )
        if (checkAsset) {
          for (const file of packFiles) {
            if (/\.(?:webp|png|jpe?g)$/i.test(file.path)) checkAsset(file.data)
          }
        }
        const zipBytes = writeZip(packFiles)

        // Read-back verification using the exact same engine validator the manager runs.
        const verifiedFiles = await readZip(zipBytes)
        const readBack = await readThemePack(verifiedFiles)

        const overwrite = args.overwrite === true
        const outPath = resolveSafeOutputZipPath(asString(args.outputPath), `${id}.zip`, join(ctx.dataDir, 'mcp-builds'), overwrite, ctx.dataDir)
        atomicWriteZip(outPath, zipBytes, overwrite)

        return {
          ok: true,
          id: readBack.info?.id ?? id,
          name,
          version,
          license: lic,
          mode,
          ...(baseId ? { remixedFrom: baseId } : {}),
          outputPath: outPath,
          zipBytes: zipBytes.length,
          sha256: sha256Hex(zipBytes),
          files: packFiles.map(f => f.path),
          imageProcessing: {
            background: preparedBg
              ? { width: preparedBg.width, height: preparedBg.height, ext: preparedBg.ext, processedBy: preparedBg.processedBy }
              : effectiveBg
                ? { reusedFrom: baseId, ext: effectiveBg.ext }
                : null,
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
        assertCanEditPack(pack, absPath, ctx, args.allowPersonalEdit)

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
        const outPath = resolveSafeOutputZipPath(asString(args.outputPath), `${safeBase}-repaired.zip`, join(ctx.dataDir, 'mcp-builds'), overwrite, ctx.dataDir)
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
        'Atomically validate and import a local .zip theme pack into the user cc-haha-skin manager library (never modifies Claude Code Haha itself). When activate=true and cc-haha（主题版） is running live, hot-reloads the theme immediately with render verification; when offline, saves it as the active default theme.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          packPath: { type: 'string', description: 'Local path to the verified .zip theme pack to import.' },
          activate: { type: 'boolean', description: 'Also activate this theme (live hot-reload if cc-haha is running, or save as default when offline; default: false).' },
          waitMs: { type: 'number', minimum: 50, maximum: MAX_LIVE_WAIT_MS, description: 'Max milliseconds to wait for live render verification receipt when activate=true and cc-haha is running (default: 5000, max: 15000).' },
        },
        required: ['packPath'],
        additionalProperties: false,
      },
      handler: async args => {
        const packPath = asString(args.packPath)
        if (!packPath) throw new Error('packPath is required.')
        const activate = args.activate === true
        const waitMs = activate ? resolveWaitMs(args.waitMs) : DEFAULT_LIVE_WAIT_MS
        const { absPath, bytes } = readSafeLocalFile(packPath)
        const lib = createLibrary(ctx)
        const staged = await lib.beginImport(bytes)
        if (!staged.ok) {
          throw new Error(`Import rejected (${staged.code}): ${staged.message}`)
        }
        if (!activate) {
          staged.commit()
          return {
            ok: true,
            sourcePackPath: absPath,
            dataDir: lib.dataDir,
            id: staged.entry.id,
            name: staged.entry.name,
            version: staged.entry.version,
            replaced: staged.replaced,
            activated: false,
            currentThemeId: lib.current(),
            note: 'Theme imported into cc-haha-skin library. Open the Themes panel in cc-haha to preview and apply it.',
          }
        }

        const live = readLiveStatus(ctx.dataDir)
        if (live.liveRunning) {
          let liveRes: SendLiveCommandResult
          try {
            liveRes = await sendLiveCommand(ctx.dataDir, { action: 'apply-theme', themeId: staged.entry.id }, { waitMs })
          } catch (err) {
            staged.rollback()
            throw err
          }
          if (liveRes.delivered && liveRes.receipt?.ok === true) {
            staged.commit()
            return {
              ok: true,
              sourcePackPath: absPath,
              dataDir: lib.dataDir,
              id: staged.entry.id,
              name: staged.entry.name,
              version: staged.entry.version,
              replaced: staged.replaced,
              activated: true,
              mode: 'live',
              commandId: liveRes.commandId,
              renderVerified: liveRes.receipt.renderVerified,
              rollback: liveRes.receipt.rollback,
              receipt: liveRes.receipt,
              currentThemeId: liveRes.receipt.themeId ?? lib.current() ?? staged.entry.id,
              note: liveRes.receipt.message || 'Theme imported and applied live in cc-haha with render verification.',
            }
          }

          staged.rollback()
          if (staged.replaced && live.status?.currentThemeId === staged.entry.id && liveRes.receipt && !liveRes.receipt.ok) {
            try {
              await sendLiveCommand(ctx.dataDir, { action: 'apply-theme', themeId: staged.entry.id }, { waitMs: Math.min(waitMs, 3000) })
            } catch { /* best-effort restore of previous version in live manager */ }
          }
          if (liveRes.receipt) {
            return {
              ok: false,
              sourcePackPath: absPath,
              dataDir: lib.dataDir,
              id: staged.entry.id,
              name: staged.entry.name,
              version: staged.entry.version,
              replaced: staged.replaced,
              activated: false,
              importRolledBack: true,
              mode: 'live',
              commandId: liveRes.commandId,
              renderVerified: liveRes.receipt.renderVerified,
              rollback: liveRes.receipt.rollback,
              receipt: liveRes.receipt,
              currentThemeId: lib.current(),
              note: liveRes.receipt.message || 'Live activation failed or rolled back in cc-haha; staged library import was rolled back.',
            }
          }
          return {
            ok: false,
            sourcePackPath: absPath,
            dataDir: lib.dataDir,
            id: staged.entry.id,
            name: staged.entry.name,
            version: staged.entry.version,
            replaced: staged.replaced,
            activated: false,
            importRolledBack: true,
            mode: 'live',
            timedOut: true,
            commandId: liveRes.commandId,
            renderVerified: false,
            rollback: null,
            receipt: null,
            currentThemeId: lib.current(),
            note: 'Waiting for live render verification receipt from cc-haha timed out; staged library import was rolled back.',
          }
        }

        staged.commit()
        lib.setCurrent(staged.entry.id)
        return {
          ok: true,
          sourcePackPath: absPath,
          dataDir: lib.dataDir,
          id: staged.entry.id,
          name: staged.entry.name,
          version: staged.entry.version,
          replaced: staged.replaced,
          activated: true,
          mode: 'offline-saved',
          renderVerified: false,
          currentThemeId: lib.current(),
          ...(live.symlinkBlocked ? { liveStatusSymlinkBlocked: true, warning: 'Refused symlinked live-status.json; treated as offline.' } : {}),
          note: 'Theme imported and set as active in cc-haha-skin. Open or reload cc-haha via the cc-haha-skin manager to see it live.',
        }
      },
    },

    {
      name: 'get_cchaha_status',
      description:
        'Inspect local cc-haha（主题版）live runtime status (running state, cc-haha & manager version, active theme, attached windows, last command receipt), local theme library counts, Pillow image-processing capability, MCP launcher readiness, and installed cc-haha custom pets.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async args => {
        assertAllowedKeys(args, [], 'get_cchaha_status')
        return buildCcHahaStatus(ctx)
      },
    },

    {
      name: 'apply_live_theme',
      description:
        'Switch or preview a theme in a running cc-haha（主题版）window with render verification and rollback receipt. Pass themeId=null to restore original unskinned cc-haha. When cc-haha（主题版）is offline, saves the theme as default (unless previewOnly=true).',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          themeId: {
            type: ['string', 'null'],
            description: 'Theme ID from list_local_themes, or null to restore original unskinned cc-haha.',
          },
          previewOnly: {
            type: 'boolean',
            description: 'Temporarily preview the theme in the running cc-haha window without saving it as the default (default: false).',
          },
          waitMs: {
            type: 'number',
            minimum: 50,
            maximum: MAX_LIVE_WAIT_MS,
            description: 'Max milliseconds to wait for live render verification receipt (default: 5000, max: 15000).',
          },
        },
        required: ['themeId'],
        additionalProperties: false,
      },
      handler: async args => {
        assertAllowedKeys(args, ['themeId', 'previewOnly', 'waitMs'], 'apply_live_theme')
        if (!('themeId' in args) || args.themeId === undefined) {
          throw new Error('themeId is required (pass a valid theme ID string or null to restore original cc-haha).')
        }
        if (args.previewOnly !== undefined && typeof args.previewOnly !== 'boolean') {
          throw new Error('previewOnly must be a boolean.')
        }
        const previewOnly = args.previewOnly === true
        const waitMs = resolveWaitMs(args.waitMs)

        let themeId: string | null
        if (args.themeId === null) {
          themeId = null
        } else if (typeof args.themeId === 'string' && isCustomThemeId(args.themeId)) {
          themeId = args.themeId
        } else {
          throw new Error(`Invalid themeId "${String(args.themeId)}". Pass a valid theme ID from list_local_themes or null.`)
        }

        const lib = createLibrary(ctx)
        if (themeId !== null) {
          const loaded = await lib.get(themeId)
          if (!loaded) {
            throw new Error(`Theme "${themeId}" not found in local library. Call list_local_themes to see available themes.`)
          }
        }

        const live = readLiveStatus(ctx.dataDir)
        if (live.liveRunning) {
          const action = previewOnly ? 'preview-theme' : 'apply-theme'
          const liveRes = await sendLiveCommand(ctx.dataDir, { action, themeId }, { waitMs })
          if (liveRes.receipt) {
            return {
              ok: liveRes.receipt.ok,
              mode: 'live',
              themeId,
              previewOnly,
              commandId: liveRes.commandId,
              renderVerified: liveRes.receipt.renderVerified,
              rollback: liveRes.receipt.rollback,
              receipt: liveRes.receipt,
              message: liveRes.receipt.message || (liveRes.receipt.ok
                ? (previewOnly ? '已在运行中的 cc-haha 窗口临时预览该主题。' : '已在运行中的 cc-haha 窗口实时生效。')
                : '实时换肤未通过渲染验收。'),
            }
          }
          return {
            ok: false,
            mode: 'live',
            timedOut: true,
            themeId,
            previewOnly,
            commandId: liveRes.commandId,
            renderVerified: false,
            rollback: null,
            receipt: null,
            message: '等待 cc-haha（主题版）实时渲染回执超时，请确认窗口仍在运行并查看换肤器日志。',
          }
        }

        if (previewOnly) {
          return {
            ok: false,
            mode: 'offline',
            themeId,
            previewOnly: true,
            renderVerified: false,
            rollback: null,
            receipt: null,
            ...(live.symlinkBlocked ? { liveStatusSymlinkBlocked: true, warning: 'Refused symlinked live-status.json; treated as offline.' } : {}),
            message: 'cc-haha（主题版）未在运行，无法临时预览。请先通过桌面「cc-haha（主题版）」启动。',
          }
        }

        lib.setCurrent(themeId)
        return {
          ok: true,
          mode: 'offline-saved',
          themeId,
          previewOnly: false,
          renderVerified: false,
          rollback: null,
          receipt: null,
          ...(live.symlinkBlocked ? { liveStatusSymlinkBlocked: true, warning: 'Refused symlinked live-status.json; treated as offline.' } : {}),
          message: '已保存为默认主题；下次打开「cc-haha（主题版）」即生效。',
        }
      },
    },

    {
      name: 'tweak_cchaha_theme',
      description:
        'Conversationally fine-tune a cc-haha theme (background translucency, frosted glass, ambient effect intensity, 60fps smooth motion, parallax motion, stickers, accent color, UI style profile, reset) and/or day/night auto-switching schedule. Persists safely and pushes live updates when cc-haha（主题版）is running.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          themeId: { type: 'string', description: 'Optional target theme ID (defaults to currently active theme).' },
          surface: {
            type: 'number',
            minimum: 0,
            maximum: 1,
            description: 'Background surface opacity balance (0 = most translucent / more wallpaper, 0.5 = theme default, 1 = clearest solid surface).',
          },
          glass: {
            type: ['boolean', 'number', 'null'],
            minimum: 0,
            maximum: SKIN_LIMITS.glass,
            description: 'Frosted glass blur toggle (true = 16px, false = 0px off, null = theme default, or explicit 0-32 px number).',
          },
          effects: {
            type: 'number',
            minimum: 0,
            maximum: 1,
            description: 'Ambient particle effect intensity (0 = off, 1 = full theme default).',
          },
          smoothMotion: { type: 'boolean', description: 'Raise ambient particle frame rate from 30 fps to 60 fps.' },
          motion: { type: 'boolean', description: 'Enable or disable gentle background drift and pointer parallax.' },
          stickers: { type: 'boolean', description: 'Show or hide bundled theme stickers.' },
          accent: {
            type: ['string', 'null'],
            description: 'Optional local accent colour override (#RRGGBB) or null to restore theme default.',
          },
          profile: {
            type: ['string', 'null'],
            description: `Optional UI style profile override (${UI_PROFILES.join(', ')}) or null to restore theme default.`,
          },
          reset: { type: 'boolean', description: 'Reset all personal tweaks on the target theme back to defaults before applying any additional fields.' },
          schedule: {
            type: 'object',
            properties: {
              on: { type: 'boolean', description: 'Enable or disable automatic day/night theme switching.' },
              day: { type: ['string', 'null'], description: 'Theme ID for daytime (or null).' },
              night: { type: ['string', 'null'], description: 'Theme ID for nighttime (or null).' },
              dayAt: { type: 'string', description: 'Daytime start in 24h HH:MM format (e.g. "07:00").' },
              nightAt: { type: 'string', description: 'Nighttime start in 24h HH:MM format (e.g. "19:00").' },
            },
            additionalProperties: false,
            description: 'Optional day/night automatic theme switching schedule.',
          },
          waitMs: {
            type: 'number',
            minimum: 50,
            maximum: MAX_LIVE_WAIT_MS,
            description: 'Max milliseconds to wait for live command receipts when cc-haha is running (default: 5000, max: 15000).',
          },
        },
        additionalProperties: false,
      },
      handler: async args => {
        const ALLOWED_TOP = [
          'themeId', 'surface', 'glass', 'effects', 'smoothMotion', 'motion',
          'stickers', 'accent', 'profile', 'reset', 'schedule', 'waitMs',
        ] as const
        assertAllowedKeys(args, ALLOWED_TOP, 'tweak_cchaha_theme')

        if (args.reset !== undefined && typeof args.reset !== 'boolean') {
          throw new Error('reset must be a boolean.')
        }
        const waitMs = resolveWaitMs(args.waitMs)

        const TWEAK_FIELDS = ['surface', 'glass', 'effects', 'smoothMotion', 'motion', 'stickers', 'accent', 'profile'] as const
        const hasExplicitTweakFields = TWEAK_FIELDS.some(k => args[k] !== undefined)
        const hasTweakMutation = args.reset === true || hasExplicitTweakFields
        const hasScheduleMutation = args.schedule !== undefined
        if (!hasTweakMutation && !hasScheduleMutation) {
          throw new Error('Provide at least one tweak field, reset=true, or schedule.')
        }

        const lib = createLibrary(ctx)
        const live = readLiveStatus(ctx.dataDir)

        let targetThemeId: string | null = null
        let nextTweaks: SkinTweaks | null = null

        if (hasTweakMutation) {
          if (args.themeId !== undefined) {
            if (typeof args.themeId !== 'string' || !isCustomThemeId(args.themeId)) {
              throw new Error(`Invalid themeId "${String(args.themeId)}".`)
            }
            targetThemeId = args.themeId
          } else {
            targetThemeId = live.liveRunning ? (live.status?.currentThemeId ?? lib.current()) : lib.current()
          }
          if (!targetThemeId) {
            throw new Error('No active theme to tweak. Pass themeId or activate a theme first with apply_live_theme.')
          }
          if (!(await lib.get(targetThemeId))) {
            throw new Error(`Theme "${targetThemeId}" not found in local library.`)
          }

          const base: SkinTweaks = args.reset === true ? { ...DEFAULT_TWEAKS } : { ...lib.tweaks(targetThemeId) }

          if (args.surface !== undefined) {
            if (typeof args.surface !== 'number' || !Number.isFinite(args.surface) || args.surface < 0 || args.surface > 1) {
              throw new Error('surface must be a finite number between 0 and 1.')
            }
            base.surface = Math.round(((args.surface - 0.5) * 0.4) * 100) / 100
          }

          if (args.glass !== undefined) {
            if (args.glass === null) {
              base.glass = null
            } else if (typeof args.glass === 'boolean') {
              base.glass = args.glass ? SKIN_DEFAULT_GLASS : 0
            } else if (typeof args.glass === 'number' && Number.isFinite(args.glass) && args.glass >= 0 && args.glass <= SKIN_LIMITS.glass) {
              base.glass = Math.round(args.glass)
            } else {
              throw new Error(`glass must be boolean, null, or a finite number between 0 and ${SKIN_LIMITS.glass}.`)
            }
          }

          if (args.effects !== undefined) {
            if (typeof args.effects !== 'number' || !Number.isFinite(args.effects) || args.effects < 0 || args.effects > 1) {
              throw new Error('effects must be a finite number between 0 and 1.')
            }
            base.effects = Math.round(args.effects * 100) / 100
          }

          if (args.smoothMotion !== undefined) {
            if (typeof args.smoothMotion !== 'boolean') throw new Error('smoothMotion must be a boolean.')
            base.smooth = args.smoothMotion
          }

          if (args.motion !== undefined) {
            if (typeof args.motion !== 'boolean') throw new Error('motion must be a boolean.')
            base.motion = args.motion
          }

          if (args.stickers !== undefined) {
            if (typeof args.stickers !== 'boolean') throw new Error('stickers must be a boolean.')
            base.stickers = args.stickers
          }

          if (args.accent !== undefined) {
            if (args.accent === null) {
              delete base.accent
            } else if (typeof args.accent === 'string' && HEX_COLOR.test(args.accent.trim())) {
              base.accent = args.accent.trim().toUpperCase()
            } else {
              throw new Error('accent must be a #RRGGBB hex string or null.')
            }
          }

          if (args.profile !== undefined) {
            if (args.profile === null) {
              if (base.profile) delete base.presentation
              delete base.profile
            } else if (typeof args.profile === 'string') {
              const parsedProfile: UiProfile | null = parseUiProfile(args.profile)
              if (!parsedProfile) {
                throw new Error(`Invalid profile "${args.profile}". Valid profiles: ${UI_PROFILES.join(', ')}, or null.`)
              }
              if (base.profile !== parsedProfile) delete base.presentation
              base.profile = parsedProfile
            } else {
              throw new Error(`profile must be a valid UI profile string (${UI_PROFILES.join(', ')}) or null.`)
            }
          }

          nextTweaks = base
        }

        let nextSchedule: Schedule | null = null
        if (hasScheduleMutation) {
          if (!args.schedule || typeof args.schedule !== 'object' || Array.isArray(args.schedule)) {
            throw new Error('schedule must be an object.')
          }
          const rawSched = args.schedule as Record<string, unknown>
          assertAllowedKeys(rawSched, ['on', 'day', 'night', 'dayAt', 'nightAt'], 'schedule')
          if (Object.keys(rawSched).length === 0) {
            throw new Error('schedule must specify at least one of: on, day, night, dayAt, nightAt.')
          }
          const merged: Schedule = { ...lib.settings().schedule }
          if ('on' in rawSched && rawSched.on !== undefined) {
            if (typeof rawSched.on !== 'boolean') throw new Error('schedule.on must be a boolean.')
            merged.on = rawSched.on
          }
          for (const slot of ['day', 'night'] as const) {
            if (slot in rawSched && rawSched[slot] !== undefined) {
              const val = rawSched[slot]
              if (val === null) {
                merged[slot] = null
              } else if (typeof val === 'string' && isCustomThemeId(val)) {
                if (!(await lib.get(val))) {
                  throw new Error(`schedule.${slot} theme "${val}" not found in local library.`)
                }
                merged[slot] = val
              } else {
                throw new Error(`schedule.${slot} must be a valid theme ID or null.`)
              }
            }
          }
          for (const clockKey of ['dayAt', 'nightAt'] as const) {
            if (clockKey in rawSched && rawSched[clockKey] !== undefined) {
              const val = rawSched[clockKey]
              if (typeof val !== 'string' || !TIME_HHMM.test(val)) {
                throw new Error(`schedule.${clockKey} must match 24-hour HH:MM format (e.g. "07:00").`)
              }
              merged[clockKey] = val
            }
          }
          nextSchedule = merged
        }

        const normalizedTweaks = nextTweaks ? parseSkinTweaks(nextTweaks) : null
        const normalizedSchedule = nextSchedule

        let savedTweaks: SkinTweaks | null = normalizedTweaks
        let savedSchedule: Schedule | null = normalizedSchedule
        let liveTweaksRes: SendLiveCommandResult | null = null
        let liveScheduleRes: SendLiveCommandResult | null = null

        if (live.liveRunning) {
          // Live Manager is the single writer to settings.json; share one waitMs deadline across both commands.
          const deadline = Date.now() + waitMs
          if (normalizedTweaks && targetThemeId) {
            const plainTweaks: Record<string, unknown> =
              args.reset === true && !hasExplicitTweakFields
                ? {}
                : {
                    surface: normalizedTweaks.surface,
                    glass: normalizedTweaks.glass,
                    effects: normalizedTweaks.effects,
                    smooth: normalizedTweaks.smooth,
                    motion: normalizedTweaks.motion,
                    stickers: normalizedTweaks.stickers,
                    ...(normalizedTweaks.accent ? { accent: normalizedTweaks.accent } : {}),
                    ...(normalizedTweaks.profile
                      ? { profile: normalizedTweaks.profile }
                      : (args.reset === true || args.profile === null ? { profile: null } : {})),
                  }
            const remaining = Math.max(0, deadline - Date.now())
            liveTweaksRes = await sendLiveCommand(
              ctx.dataDir,
              { action: 'set-tweaks', themeId: targetThemeId, tweaks: plainTweaks },
              { waitMs: remaining },
            )
          }
          if (normalizedSchedule) {
            const remaining = Math.max(0, deadline - Date.now())
            if (liveTweaksRes?.timedOut && remaining <= 0) {
              liveScheduleRes = { delivered: false, timedOut: true, commandId: '', receipt: null }
            } else {
              liveScheduleRes = await sendLiveCommand(
                ctx.dataDir,
                { action: 'set-schedule', schedule: normalizedSchedule },
                { waitMs: remaining },
              )
            }
          }
        } else {
          savedTweaks = nextTweaks && targetThemeId ? lib.setTweaks(targetThemeId, nextTweaks) : null
          savedSchedule = nextSchedule ? lib.setSchedule(nextSchedule) : null
        }

        const liveResults = [liveTweaksRes, liveScheduleRes].filter((r): r is SendLiveCommandResult => r !== null)
        const liveOk = liveResults.length > 0 && liveResults.every(r => r.delivered && r.receipt?.ok === true)
        const liveNotified = liveOk
        const ok = live.liveRunning ? liveOk : true

        return {
          ok,
          mode: live.liveRunning ? 'live' : 'offline-saved',
          themeId: targetThemeId,
          tweaks: savedTweaks,
          schedule: savedSchedule,
          liveNotified,
          ...(live.symlinkBlocked ? { liveStatusSymlinkBlocked: true, warning: 'Refused symlinked live-status.json; treated as offline.' } : {}),
          receipts: {
            ...(liveTweaksRes ? { tweaks: liveTweaksRes.receipt, tweaksTimedOut: liveTweaksRes.timedOut } : {}),
            ...(liveScheduleRes ? { schedule: liveScheduleRes.receipt, scheduleTimedOut: liveScheduleRes.timedOut } : {}),
          },
          message: live.liveRunning
            ? (ok ? '微调设置已通过运行中的 cc-haha 管理器保存并实时生效。' : '实时推送微调设置到 cc-haha 未确认或超时，未覆盖本地配置。')
            : '微调设置已保存到本机配置；下次打开「cc-haha（主题版）」即生效。',
        }
      },
    },

    {
      name: 'install_theme_pet',
      description:
        'Install a theme pack\'s bundled desktop pet mascot into cc-haha\'s custom pets directory (never overwrites non-managed user pets). Also notifies a running cc-haha（主题版）instance if live.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          themeId: { type: 'string', description: 'Theme ID from list_local_themes that includes a bundled desktop pet.' },
          waitMs: {
            type: 'number',
            minimum: 50,
            maximum: MAX_LIVE_WAIT_MS,
            description: 'Max milliseconds to wait for live notification receipt when cc-haha is running (default: 5000, max: 15000).',
          },
        },
        required: ['themeId'],
        additionalProperties: false,
      },
      handler: async args => {
        assertAllowedKeys(args, ['themeId', 'waitMs'], 'install_theme_pet')
        const themeId = asString(args.themeId)
        if (!themeId || !isCustomThemeId(themeId)) {
          throw new Error(`Invalid themeId "${String(args.themeId)}".`)
        }
        const waitMs = resolveWaitMs(args.waitMs)
        const lib = createLibrary(ctx)
        const loaded = await lib.get(themeId)
        if (!loaded) {
          throw new Error(`Theme "${themeId}" not found in local library. Call list_local_themes to see available themes.`)
        }

        const reasonMap: Record<string, string> = {
          'no-pet': '该主题未附带桌宠素材。',
          'pet-exists': 'cc-haha 桌宠目录中已存在同名手动桌宠目录，为避免覆盖已跳过。',
          'pet-folder': 'cc-haha 桌宠目录路径不安全（符号链接），已拒绝写入。',
          'pet-write': '写入 cc-haha 桌宠目录失败，请检查文件权限。',
        }
        if (!loaded.pet || !loaded.theme.pet) {
          return {
            ok: false,
            code: 'no-pet',
            themeId,
            petName: null,
            petDir: null,
            liveNotified: false,
            note: reasonMap['no-pet'],
          }
        }

        const petFolder = petFolderName(themeId)
        const petDir = join(lib.petsRoot, petFolder)
        const petName = loaded.theme.pet.name
        const live = readLiveStatus(ctx.dataDir)
        if (live.liveRunning) {
          // Live Manager is the single writer to petsRoot and settings.json.
          const liveRes = await sendLiveCommand(ctx.dataDir, { action: 'install-pet', themeId }, { waitMs })
          const liveOk = Boolean(liveRes.delivered && liveRes.receipt?.ok === true)
          const code = liveOk ? null : (liveRes.receipt?.code ?? (liveRes.timedOut ? 'live-timeout' : 'live-failed'))
          const failNote =
            (code && reasonMap[code]) ||
            liveRes.receipt?.message ||
            (liveRes.timedOut
              ? '等待运行中的 cc-haha 桌宠安装回执超时，未写入桌宠目录。'
              : `运行中的 cc-haha 桌宠安装失败（${code ?? 'unknown'}）。`)
          return {
            ok: liveOk,
            mode: 'live',
            ...(code ? { code } : {}),
            themeId,
            petName: liveOk ? petName : null,
            petFolder: liveOk ? petFolder : null,
            petDir: liveOk ? petDir : null,
            liveNotified: liveOk,
            receipt: liveRes.receipt,
            timedOut: liveRes.timedOut,
            note: liveOk
              ? `桌宠「${petName}」已通过运行中的 cc-haha 管理器安装到桌宠目录并刷新。`
              : failNote,
          }
        }

        const res = await lib.installPet(themeId)
        if (!res.ok) {
          return {
            ok: false,
            mode: 'offline',
            code: res.code,
            themeId,
            petName: null,
            petDir: null,
            liveNotified: false,
            note: reasonMap[res.code] ?? `桌宠安装失败（${res.code}）。`,
          }
        }

        const installedPetDir = join(lib.petsRoot, res.folder)
        return {
          ok: true,
          mode: 'offline-saved',
          themeId,
          petName: res.name,
          petFolder: res.folder,
          petDir: installedPetDir,
          liveNotified: false,
          ...(live.symlinkBlocked ? { liveStatusSymlinkBlocked: true, warning: 'Refused symlinked live-status.json; treated as offline.' } : {}),
          note: `桌宠「${res.name}」已安装到 cc-haha 桌宠目录（${installedPetDir}）；在 cc-haha 桌宠设置中即可启用。`,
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
    {
      uri: 'cchaha://runtime/status',
      name: 'Live cc-haha Runtime & Environment Status',
      description: 'Live snapshot of running cc-haha（主题版）status, current theme, library counts, Pillow capability, MCP launcher readiness, and installed custom pets.',
      mimeType: 'application/json',
      read: async () => JSON.stringify(await buildCcHahaStatus(ctx), null, 2),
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
                '1. Call list_design_options to inspect built-in ornament frames, UI profiles, and ambient effects (or plan bespoke AI art).',
                '2. Call get_asset_prompt for any custom AI assets requested: 16:10 wallpaper ("background"), unique 9-slice border frame ("frame"), custom animated particle sprite ("particle" with fall/rise/float habit), UI stickers ("sticker"), or desktop pet ("pet").',
                '3. If a local image generator is available, generate the artwork locally; otherwise present the prompts so I can supply local image paths.',
                '4. Call build_theme_pack with backgroundPath / frameImagePath (+ frameSlice) / particleImagePath (+ particleHabit) / stickerPaths / petImagePath (autoCutout=true removes white backdrops automatically), tune bubble/glow/radius/overrides if needed, audit with audit_theme_pack (auto-fix with repair_theme_pack if needed), and install live via install_theme_pack(activate=true) once I approve.',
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
    {
      name: 'cchaha-instant-makeover',
      description: 'cc-haha 特供一句话实时换装工作流：环境体检 → 设计打包 → 可读性审计 → 实时热更新校验 → 对话微调与桌宠安装。',
      arguments: [
        { name: 'idea', description: '期望的 cc-haha 皮肤风格或场景（如“雨夜赛博书房”或“青瓷纸窗工坊”）。', required: true },
        { name: 'mood', description: 'light 或 dark（可选）。', required: false },
      ],
      get: args => ({
        description: 'cc-haha 特供一句话实时换装工作流。',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `请为我的 cc-haha 执行一站式实时换装，风格构想：「${args.idea || '静谧通透的夜间代码工坊'}」${args.mood ? `（偏好模式：${args.mood}）` : ''}。`,
                '请严格按以下 cc-haha 专属 MCP 工作流推进：',
                '1. 先调用 get_cchaha_status 检查「cc-haha（主题版）」是否正在实时运行、本地 Pillow 抠图能力与现有主题库状态。',
                '2. 调用 list_design_options 查看内置界面风格/花纹/动效；如需全原创独一无二的视觉，调用 get_asset_prompt 分别生成背景图（background）、专属九宫格边框（frame）、专属动态粒子（particle，配 fall/rise/float 运动轨迹）、挂件（sticker）或桌宠（pet）提示词，拿到本地图后传给 build_theme_pack（frameImagePath / particleImagePath / stickerPaths / petImagePath，默认自动抠白底，支持 bubble/glow/radius/overrides 精细调色）打包 .zip。',
                '3. 调用 audit_theme_pack 核验浅色/深色全部可读性规则与素材安全；若有不达标项，用 repair_theme_pack 修复后复查。',
                '4. 调用 install_theme_pack（activate=true）直接安装并实时热更新 cc-haha 窗口，向我如实回报 renderVerified / rollback 验收回执（若离线则说明已保存为默认主题）。',
                '5. 换装完成后，根据我的反馈用 tweak_cchaha_theme 做背景通透度、毛玻璃、动效强度、界面风格或昼夜自动切肤微调；若主题附带桌宠，询问后调用 install_theme_pet 安装。',
              ].join('\n'),
            },
          },
        ],
      }),
    },
  ]

  return { tools, resources, prompts }
}
