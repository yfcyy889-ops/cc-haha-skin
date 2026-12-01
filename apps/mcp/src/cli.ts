#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defaultDataDir } from '../../manager/src/library.ts'
import { McpServer, attachStdio } from './server.ts'

function readVersion(repoRoot: string): string {
  try {
    const v = JSON.parse(readFileSync(join(repoRoot, 'apps/manager/version.json'), 'utf8')) as { version?: string }
    if (typeof v.version === 'string' && v.version.trim()) return v.version.trim()
  } catch { /* fallback */ }
  return '0.1.14'
}

export function loadOfficialNames(repoRoot: string): Record<string, string> {
  try {
    const raw = JSON.parse(readFileSync(join(repoRoot, 'apps/web/data/official.json'), 'utf8')) as unknown
    const out: Record<string, string> = Object.create(null)
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue
        const rec = item as { id?: unknown; nameEn?: unknown; en?: { name?: unknown } }
        const id = typeof rec.id === 'string' ? rec.id : null
        const name = typeof rec.en?.name === 'string' ? rec.en.name : typeof rec.nameEn === 'string' ? rec.nameEn : null
        if (id && name) out[id] = name
      }
      return out
    }
    if (raw && typeof raw === 'object') {
      for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') continue
        const rec = value as { en?: { name?: unknown }; nameEn?: unknown }
        const name = typeof rec.en?.name === 'string' ? rec.en.name : typeof rec.nameEn === 'string' ? rec.nameEn : null
        if (name) out[id] = name
      }
    }
    return out
  } catch {
    return Object.create(null)
  }
}

export function parseCliArgs(argv: string[]): { dataDir?: string; officialDir?: string; help: boolean; version: boolean } {
  const out: { dataDir?: string; officialDir?: string; help: boolean; version: boolean } = { help: false, version: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') out.help = true
    else if (a === '--version' || a === '-v') out.version = true
    else if (a === '--data-dir' && argv[i + 1]) out.dataDir = resolve(argv[++i])
    else if (a === '--official-dir' && argv[i + 1]) out.officialDir = resolve(argv[++i])
  }
  return out
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const version = readVersion(repoRoot)

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const opts = parseCliArgs(process.argv.slice(2))
  if (opts.help) {
    process.stderr.write(
      [
        `cc-haha-skin local MCP server v${version}`,
        '',
        'Runs 100% locally over stdio (JSON-RPC 2.0). Never uploads API keys or modifies cc-haha files.',
        'Includes live hot-reload & render verification tools (get_cchaha_status, apply_live_theme, tweak_cchaha_theme, install_theme_pet).',
        '',
        'Usage:',
        '  node apps/mcp/src/cli.ts [--data-dir <path>] [--official-dir <path>]',
        '',
        'Environment variables:',
        '  CC_HAHA_SKIN_HOME          Override local cc-haha-skin library data directory',
        '  CC_HAHA_SKIN_OFFICIAL_DIR  Override read-only official themes directory',
        '  CC_HAHA_PYTHON             Optional Python executable with Pillow for 16:10 crop & cutout',
        '',
      ].join('\n'),
    )
    process.exit(0)
  }
  if (opts.version) {
    process.stdout.write(`${version}\n`)
    process.exit(0)
  }

  const dataDir = opts.dataDir ?? defaultDataDir()
  const envOfficial = process.env.CC_HAHA_SKIN_OFFICIAL_DIR ? resolve(process.env.CC_HAHA_SKIN_OFFICIAL_DIR) : null
  const repoThemes = join(repoRoot, 'themes')
  const officialDir = opts.officialDir ?? envOfficial ?? (existsSync(repoThemes) ? repoThemes : null)

  const server = new McpServer({
    repoRoot,
    dataDir,
    officialDir,
    officialNames: loadOfficialNames(repoRoot),
    version,
  })
  attachStdio(server, process.stdin, process.stdout, err => {
    process.stderr.write(`[cc-haha-skin-mcp] ${err.message}\n`)
  })
}
