// Windows downloads for a release, so nobody has to download the whole repository:
//
//   npm run pack:windows -- --version 0.1.0 [--out dist/windows] [--require-exe] [--community-packs <directory>]
//
// → dist/windows/
//     cc-haha-skin-Setup-v0.1.0.exe        installer (NSIS, per user), when makensis is available
//     cc-haha-skin-windows-v0.1.0.zip      the same files with cc-haha-skin-setup.cmd, for people who prefer a zip
//     *.sha256                             `sha256sum -c` format
//
// Both carry exactly what apps/manager/windows/install.ps1 copies, laid out as in the
// repository, so the installer and the .cmd run the same script on the same files.
// Nothing here talks to the network. makensis comes from the `nsis` package
// (apt install nsis / choco install nsis); without it only the .zip is made, unless
// --require-exe asks for a failure instead (the release workflow does).
//
//   node scripts/pack-windows.mjs --icon   re-render installer/icon.ico from icon.svg (needs Playwright)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PACK_LIMITS, readZip, writeZip } from '../packages/engine/src/pack.ts'
import { readThemePack } from '../packages/engine/src/theme-file.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const INSTALLER = join(ROOT, 'apps', 'manager', 'windows', 'installer')

/** What install.ps1 copies from the repository, plus the scripts it runs from apps/manager/windows. */
export const PAYLOAD = ['apps/manager/src', 'apps/manager/version.json', 'apps/manager/windows', 'apps/mcp/src', 'apps/mcp/README.md', 'packages/engine/src', 'themes', 'apps/web/data/official.json']
/** Only in the .zip: how to start, and the licences. */
export const ZIP_EXTRAS = ['cc-haha-skin-setup.cmd', 'LICENSE', 'ASSETS-LICENSE.md']
/** Never shipped: the installer's own sources. */
const SKIP = [join('apps', 'manager', 'windows', 'installer')]

const sha256 = data => createHash('sha256').update(data).digest('hex')

/** Windows wants four numbers: 0.1.0-test.2 → 0.1.0.2, 1.2.3 → 1.2.3.0. */
export function windowsVersion(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z-]+(?:\.(\d+))?)?$/.exec(String(version))
  if (!m) throw new Error(`not a version: ${version}`)
  return [m[1], m[2], m[3], m[4] ?? '0'].map(n => String(Math.min(65535, Number(n)))).join('.')
}

/** Validate an opt-in directory of manager-ready ZIPs before producing either download. */
export async function readCommunityPacks(dir) {
  const packs = []
  for (const file of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!file.isFile() || !/^community-[a-z0-9][a-z0-9-]*\.zip$/.test(file.name)) continue
    const path = join(dir, file.name)
    if (statSync(path).size > PACK_LIMITS.maxArchiveBytes) throw new Error(`community theme is too large: ${file.name}`)
    const data = readFileSync(path)
    const { info } = await readThemePack(await readZip(data))
    if (info?.id !== file.name.slice(0, -4)) throw new Error(`community theme id must match its filename: ${file.name}`)
    packs.push({ name: file.name, data })
  }
  if (!packs.length) throw new Error(`no community-*.zip theme packs in ${dir}`)
  return packs
}

const LF_TEXT_EXT = /\.(?:ts|tsx|js|mjs|cjs|json|md|txt|cs|sh|css|html|svg|yml|yaml|nsi)$/i
const LF_TEXT_NAMES = new Set(['LICENSE'])
function copyNormalized(from, to, relPosix) {
  const name = relPosix.split('/').pop() ?? ''
  if (/\.cmd$/i.test(name)) {
    const raw = readFileSync(from, 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')
    writeFileSync(to, raw, 'utf8')
    return
  }
  if (LF_TEXT_EXT.test(name) || LF_TEXT_NAMES.has(name)) {
    const raw = readFileSync(from, 'utf8').replace(/\r\n/g, '\n')
    writeFileSync(to, raw, 'utf8')
    return
  }
  cpSync(from, to)
}

/** Copy the payload into `dir`, keeping the repository layout. Returns the relative paths copied. */
export function stagePayload(dir, repo = ROOT, extras = [], version, communityPacks = [], lstat = lstatSync) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const copied = []
  const visit = rel => {
    if (SKIP.some(s => rel === s || rel.startsWith(s + sep))) return
    const from = join(repo, rel), s = lstat(from)
    if (s.isSymbolicLink()) throw new Error(`links are not shipped: ${rel}`)
    if (s.isDirectory()) { for (const child of readdirSync(from).sort()) visit(join(rel, child)); return }
    const posix = rel.split(sep).join('/')
    mkdirSync(dirname(join(dir, rel)), { recursive: true })
    copyNormalized(from, join(dir, rel), posix)
    copied.push(posix)
  }
  for (const p of [...PAYLOAD, ...extras]) {
    if (!existsSync(join(repo, p))) throw new Error(`missing from the repository: ${p}`)
    visit(p.split('/').join(sep))
  }
  if (version !== undefined) {
    const metadata = join(dir, 'apps', 'manager', 'version.json')
    const info = JSON.parse(readFileSync(metadata, 'utf8'))
    writeFileSync(metadata, JSON.stringify({ ...info, version }, null, 2) + '\n')
  }
  if (communityPacks.length) {
    mkdirSync(join(dir, 'community-packs'), { recursive: true })
    for (const pack of communityPacks) {
      const rel = 'community-packs/' + pack.name
      writeFileSync(join(dir, rel), pack.data)
      copied.push(rel)
    }
  }
  return copied
}

function hasMakensis(cmd) {
  try { execFileSync(cmd, ['-VERSION'], { stdio: 'ignore' }); return true } catch { return false }
}

function writeSum(file) {
  const sum = sha256(readFileSync(file))
  writeFileSync(file + '.sha256', `${sum}  ${relative(dirname(file), file)}\n`)
  return sum
}

export function packWindows({ version, out = join(ROOT, 'dist', 'windows'), requireExe = false, communityPacks = [], makensis = process.env.MAKENSIS || 'makensis' }, repo = ROOT) {
  const v4 = windowsVersion(version)
  mkdirSync(out, { recursive: true })
  const result = { zip: null, exe: null }

  // The .zip: payload + the .cmd and licences at the top.
  const zipStage = join(out, 'stage-zip')
  const files = stagePayload(zipStage, repo, ZIP_EXTRAS, version, communityPacks)
  const top = `cc-haha-skin-windows-v${version}`
  const zip = writeZip(files.map(f => ({ path: `${top}/${f}`, data: new Uint8Array(readFileSync(join(zipStage, f))) })))
  result.zip = join(out, `${top}.zip`)
  writeFileSync(result.zip, zip)
  writeSum(result.zip)
  rmSync(zipStage, { recursive: true, force: true })

  // The installer.
  if (hasMakensis(makensis)) {
    const stage = join(out, 'stage-exe')
    stagePayload(stage, repo, [], version, communityPacks)
    result.exe = join(out, `cc-haha-skin-Setup-v${version}.exe`)
    execFileSync(makensis, ['-V2', '-INPUTCHARSET', 'UTF8', `-DVERSION=${version}`, `-DVERSION4=${v4}`, `-DPAYLOAD=${resolve(stage)}`, `-DOUTFILE=${resolve(result.exe)}`, join(INSTALLER, 'setup.nsi')], { stdio: 'inherit' })
    writeSum(result.exe)
    rmSync(stage, { recursive: true, force: true })
  } else if (requireExe) {
    throw new Error('makensis was not found (install the nsis package, or set MAKENSIS)')
  } else {
    console.warn('makensis not found: made the .zip only (install the nsis package for the Setup.exe)')
  }
  return result
}

/** Re-render the installer & app icons from icon.svg: 16–256 px .ico + 256 px .png across Windows, Unix & Web. */
async function renderIcon() {
  const { createRequire } = await import('node:module')
  const { chromium } = createRequire(join(ROOT, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
  const svg = readFileSync(join(INSTALLER, 'icon.svg'), 'utf8')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })
  try {
    const page = await browser.newPage({ viewport: { width: 256, height: 256 } })
    const pngs = []
    for (const size of [16, 24, 32, 48, 64, 128, 256]) {
      await page.setViewportSize({ width: size, height: size })
      await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`)
      pngs.push({ size, data: await page.screenshot({ omitBackground: true, type: 'png' }) })
    }
    // ICO: a directory of PNG images (Windows Vista and later read PNG entries at every size).
    const head = Buffer.alloc(6 + 16 * pngs.length)
    head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4)
    let offset = head.length
    pngs.forEach(({ size, data }, i) => {
      const e = 6 + 16 * i
      head.writeUInt8(size === 256 ? 0 : size, e); head.writeUInt8(size === 256 ? 0 : size, e + 1)
      head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3); head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6)
      head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12)
      offset += data.length
    })
    const icoBuf = Buffer.concat([head, ...pngs.map(p => p.data)])
    const png256 = pngs.find(p => p.size === 256).data
    const targets = [
      [join(INSTALLER, 'icon.ico'), icoBuf],
      [join(ROOT, 'apps', 'manager', 'windows', 'cc-haha-skin.ico'), icoBuf],
      [join(ROOT, 'apps', 'manager', 'unix', 'cc-haha-skin.png'), png256],
      [join(ROOT, 'apps', 'web', 'assets', 'installer-icon.png'), png256],
    ]
    for (const [file, buf] of targets) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, buf)
      console.log(`icon → ${file} (${buf.length} bytes)`)
    }
  } finally { await browser.close() }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    if (args.includes('--icon')) await renderIcon()
    else {
      let version = JSON.parse(readFileSync(join(ROOT, 'apps', 'manager', 'version.json'), 'utf8')).version
      let out
      let communityPacks = []
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--version') version = args[++i]
        else if (args[i] === '--out') out = resolve(args[++i])
        else if (args[i] === '--community-packs') {
          const dir = args[++i]
          if (!dir || dir.startsWith('--')) throw new Error('--community-packs requires a directory')
          communityPacks = await readCommunityPacks(resolve(dir))
        }
      }
      const r = packWindows({ version, out, communityPacks, requireExe: args.includes('--require-exe') })
      console.log(`windows downloads → ${r.exe ?? '(no .exe)'}, ${r.zip}`)
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
