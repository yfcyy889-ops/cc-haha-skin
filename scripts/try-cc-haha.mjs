// Try the custom-theme patch in a real cc-haha on Windows, without touching
// the cc-haha you already use.
//
//   Double-click try-cc-haha.cmd in the repository root. It downloads a
//   pinned Bun, then runs this script, which:
//
//   1. checks the tools (Git, Node.js — a portable copy is downloaded when
//      there is no suitable one — disk space, the system proxy)
//   2. fetches cc-haha at a pinned commit into its own folder
//   3. applies integrations/cc-haha/0001-custom-themes.patch
//   4. installs cc-haha's dependencies (offers China mirrors when it fails)
//   5. runs the patch's own tests and cc-haha's type check for the main process
//   6. builds an unpacked Windows app (no installer, nothing installed)
//   7. builds this repository's theme packs to import
//   8. opens the app with its own data folders: CLAUDE_CONFIG_DIR and Electron's
//      --user-data-dir both point into the work folder, so sessions, settings
//      and themes of the everyday cc-haha are never read or written
//
// Everything lives in one work folder (default <drive of this repo>:\cc-haha-try);
// deleting it removes all of it. Running again skips finished steps and just
// opens the app. Options: --dir <folder>, --from <local cc-haha clone>,
// --mirror, --rebuild, --skip-checks, --no-open, --help.
//
// Runs under Bun (what try-cc-haha.cmd starts) or Node 22.18+; only node: APIs.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

export const PIN = {
  ccHaha: {
    url: 'https://github.com/NanmiCoder/cc-haha.git',
    version: '0.7.3',
    commit: 'd83a1891c0077c78cfcf7ab7dd73efcdf9ca413c',
  },
  bun: '1.4.3',
  node: { version: '22.22.0', min: [22, 18, 0] },
}

export const MIRROR = {
  npm: 'https://registry.npmmirror.com/',
  electron: 'https://npmmirror.com/mirrors/electron/',
  electronBuilder: 'https://npmmirror.com/mirrors/electron-builder-binaries/',
  node: 'https://npmmirror.com/mirrors/node/',
}

export const APP_EXE = 'Claude Code Haha.exe'
const MIN_FREE_BYTES = 8 * 1024 ** 3
const STATE_FILE = 'state.json'
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/* ── small helpers ─────────────────────────────────────────────────── */

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

/** "v22.18.0" or "22.18.0" → [22, 18, 0]; anything else → null. */
export function parseVersion(text) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(text).trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

export function versionAtLeast(v, min) {
  if (!v) return false
  for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] > min[i]
  return true
}

/**
 * The proxy Windows is set to use (Settings → Network → Proxy, or what Clash and
 * similar tools switch on), from `reg query` output. Returns "host:port" or null.
 */
export function parseWindowsProxy(enableOut, serverOut) {
  if (!/ProxyEnable\s+REG_DWORD\s+0x0*1\b/i.test(enableOut || '')) return null
  const m = /ProxyServer\s+REG_SZ\s+(\S+)/i.exec(serverOut || '')
  if (!m) return null
  const value = m[1]
  if (!value.includes('=')) return /^[\w.-]+:\d+$/.test(value) ? value : null
  // Per-protocol form: "http=127.0.0.1:7890;https=127.0.0.1:7890;socks=…"
  const parts = Object.fromEntries(value.split(';').map(p => p.split('=')).filter(p => p.length === 2))
  const pick = parts.https || parts.http
  return pick && /^[\w.-]+:\d+$/.test(pick) ? pick : null
}

/** The default work folder: the root of the drive this repository is on. */
export function defaultWorkDir(repoRoot, platform) {
  if (platform === 'win32') return path.win32.join(path.win32.parse(repoRoot).root || 'C:\\', 'cc-haha-try')
  return path.join(repoRoot, '.try')
}

export function parseArgs(argv) {
  const opts = { dir: null, from: null, mirror: false, rebuild: false, skipChecks: false, open: true, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const value = () => {
      const v = argv[++i]
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} 后面要跟一个文件夹路径`)
      return v
    }
    if (a === '--dir') opts.dir = value()
    else if (a === '--from') opts.from = value()
    else if (a === '--mirror') opts.mirror = true
    else if (a === '--rebuild') opts.rebuild = true
    else if (a === '--skip-checks') opts.skipChecks = true
    else if (a === '--no-open') opts.open = false
    else if (a === '--help' || a === '-h' || a === '/?') opts.help = true
    else throw new UsageError(`不认识的选项：${a}`)
  }
  return opts
}

export class UsageError extends Error {}
/** A failure already explained to the user; main() prints nothing more than the message. */
export class StepError extends Error {
  constructor(message, { logFile = null, hint = null, report = true } = {}) {
    super(message)
    this.logFile = logFile
    this.hint = hint
    this.report = report
  }
}
export class Aborted extends Error {}

const HELP = `用法：双击 try-cc-haha.cmd，或在命令行里运行 try-cc-haha.cmd [选项]

  --dir <文件夹>    工作文件夹放哪（默认：本仓库所在盘的 \\cc-haha-try）
  --from <文件夹>   从你电脑上已有的 cc-haha 仓库取源码，不连 GitHub
                    （只读取，不会改动那个文件夹）
  --mirror          一开始就用国内镜像下载依赖
  --rebuild         不管之前做到哪，重新安装依赖并构建
  --skip-checks     跳过补丁测试和类型检查
  --no-open         构建完不打开
`

/* ── the real system ──────────────────────────────────────────────── */

/** Everything that touches the machine goes through here, so tests can stand in for it. */
export function realSystem() {
  return {
    platform: process.platform,
    arch: process.arch,
    env: process.env,
    runtime: process.versions.bun ? `Bun ${process.versions.bun}` : `Node ${process.version}`,
    execPath: process.execPath,
    isBun: Boolean(process.versions.bun),
    fetch: (...args) => fetch(...args),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    now: () => Date.now(),

    /** Run a command; stream its output to the console (unless quiet) and to a log file. */
    run(cmd, args, { cwd, env, logFile, quiet = false } = {}) {
      return new Promise(resolve => {
        let log = null
        if (logFile) {
          fs.mkdirSync(path.dirname(logFile), { recursive: true })
          log = fs.createWriteStream(logFile, { flags: 'a' })
          log.write(`\n$ ${[cmd, ...args].join(' ')}\n  (in ${cwd || process.cwd()})\n`)
        }
        let output = ''
        let child
        try {
          child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
        } catch (error) {
          log?.end(`spawn failed: ${error.message}\n`)
          resolve({ code: -1, output: '', error })
          return
        }
        const onData = chunk => {
          const text = chunk.toString()
          output = (output + text).slice(-200_000)
          log?.write(text)
          if (!quiet) process.stdout.write(text)
        }
        child.stdout.on('data', onData)
        child.stderr.on('data', onData)
        child.on('error', error => {
          log?.end(`error: ${error.message}\n`)
          resolve({ code: -1, output, error })
        })
        child.on('close', code => {
          log?.end(`exit ${code}\n`)
          resolve({ code: code ?? -1, output })
        })
      })
    },

    /** Start the app and leave it running after this script and its console window are gone. */
    async launch(exe, args, { env, cwd }) {
      if (process.platform === 'win32') {
        // Start-Process gives the app a life of its own, the way double-clicking it would;
        // it inherits the environment handed to PowerShell here.
        const q = text => `'${String(text).replace(/'/g, "''")}'`
        const argLine = args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')
        const r = await this.run('powershell', [
          '-NoProfile', '-NonInteractive', '-Command',
          `Start-Process -FilePath ${q(exe)} -WorkingDirectory ${q(cwd)} -ArgumentList ${q(argLine)}`,
        ], { env, quiet: true })
        if (r.code !== 0) throw new StepError('打不开试用版。', { hint: r.output.trim().slice(-400) })
        return
      }
      const child = spawn(exe, args, { env, cwd, detached: true, stdio: 'ignore' })
      child.unref()
    },

    async freeBytes(dir) {
      try {
        const s = await fsp.statfs(dir)
        return s.bavail * s.bsize
      } catch {
        return null
      }
    },

    async extractZip(zipFile, destDir) {
      fs.mkdirSync(destDir, { recursive: true })
      // tar.exe ships with Windows 10 1803 and later and reads .zip files.
      const tool = process.platform === 'win32'
        ? { cmd: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), args: ['-xf', zipFile, '-C', destDir] }
        : { cmd: 'unzip', args: ['-q', '-o', zipFile, '-d', destDir] }
      const r = await this.run(tool.cmd, tool.args, { quiet: true })
      if (r.code !== 0) throw new Error(`解压失败：${r.output.trim().slice(-300)}`)
    },

    async windowsProxy() {
      if (process.platform !== 'win32') return null
      const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
      const a = await this.run('reg', ['query', key, '/v', 'ProxyEnable'], { quiet: true })
      const b = await this.run('reg', ['query', key, '/v', 'ProxyServer'], { quiet: true })
      return parseWindowsProxy(a.output, b.output)
    },

    /** Paths of running "Claude Code Haha.exe" processes (Windows only). */
    async appProcesses() {
      if (process.platform !== 'win32') return []
      const r = await this.run('powershell', [
        '-NoProfile', '-NonInteractive', '-Command',
        "Get-Process -Name 'Claude Code Haha' -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }",
      ], { quiet: true })
      return r.output.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    },
  }
}

/* ── console ──────────────────────────────────────────────────────── */

export function consoleIO() {
  let rl = null
  const lines = []
  let waiting = null
  return {
    write: text => process.stdout.write(text),
    async ask(question, fallback) {
      if (!process.stdin.isTTY) {
        process.stdout.write(`${question}${fallback}\n`)
        return fallback
      }
      if (!rl) {
        rl = readline.createInterface({ input: process.stdin })
        rl.on('line', line => { if (waiting) { const w = waiting; waiting = null; w(line) } else lines.push(line) })
      }
      process.stdout.write(question)
      const answer = lines.length ? lines.shift() : await new Promise(resolve => { waiting = resolve })
      return answer.trim() || fallback
    },
    close() { rl?.close() },
  }
}

/* ── state ────────────────────────────────────────────────────────── */

function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'))
    return s && s.v === 1 ? s : { v: 1, steps: {} }
  } catch {
    return { v: 1, steps: {} }
  }
}

function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`)
  fs.renameSync(tmp, file)
}

/* ── the run ──────────────────────────────────────────────────────── */

/**
 * @param {string[]} argv
 * @param {{ sys?: ReturnType<typeof realSystem>, io?: ReturnType<typeof consoleIO>, repoRoot?: string, pin?: typeof PIN }} deps
 * @returns {Promise<number>} exit code: 0 done, 1 failed, 2 stopped by the user
 */
export async function main(argv, deps = {}) {
  const sys = deps.sys ?? realSystem()
  const io = deps.io ?? consoleIO()
  const repoRoot = deps.repoRoot ?? REPO_ROOT
  const pin = deps.pin ?? PIN
  const say = text => io.write(`${text}\n`)
  let opts
  try {
    opts = parseArgs(argv)
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    say(error.message)
    say(HELP)
    return 1
  }
  if (opts.help) { say(HELP); return 0 }

  const ctx = createRun({ sys, io, say, repoRoot, pin, opts })
  try {
    await ctx.execute()
    return 0
  } catch (error) {
    if (error instanceof Aborted) {
      say(`\n已停止。${error.message || ''}下次双击 try-cc-haha.cmd 会接着做。`)
      return 2
    }
    if (error instanceof StepError) {
      say(`\n✗ ${error.message}`)
      if (error.hint) say(`  ${error.hint.split('\n').join('\n  ')}`)
      if (error.logFile) say(`  完整日志：${error.logFile}`)
      if (error.report) {
        ctx.writeReport({ failed: error.message })
        say(`  把 ${ctx.paths.report} 和日志发给 Claude，一起看哪里不对。`)
      }
      return 1
    }
    say(`\n✗ 出了意料之外的错误：${error?.stack || error}`)
    return 1
  } finally {
    io.close?.()
  }
}

function createRun({ sys, io, say, repoRoot, pin, opts }) {
  const win = sys.platform === 'win32'
  const pathApi = win ? path.win32 : path
  const work = pathApi.resolve(opts.dir ?? defaultWorkDir(repoRoot, sys.platform))
  const paths = {
    work,
    state: pathApi.join(work, STATE_FILE),
    logs: pathApi.join(work, 'logs'),
    tools: pathApi.join(work, 'tools'),
    src: pathApi.join(work, 'cc-haha'),
    desktop: pathApi.join(work, 'cc-haha', 'desktop'),
    packs: pathApi.join(work, 'theme-packs'),
    sandbox: pathApi.join(work, 'sandbox'),
    report: pathApi.join(work, 'report.txt'),
    checklist: pathApi.join(work, 'CHECKLIST.txt'),
    patch: path.join(repoRoot, 'integrations', 'cc-haha', '0001-custom-themes.patch'),
  }
  paths.app = pathApi.join(paths.desktop, 'build-artifacts', 'electron', 'win-unpacked')
  paths.exe = pathApi.join(paths.app, APP_EXE)
  paths.sandboxClaude = pathApi.join(paths.sandbox, 'claude-config')
  paths.sandboxElectron = pathApi.join(paths.sandbox, 'electron-data')

  const state = readState(paths.state)
  const save = () => writeState(paths.state, state)
  const report = { started: new Date(sys.now()).toISOString(), steps: [], checks: state.checks ?? null }
  const childEnv = { ...sys.env }
  let nodeExe = 'node'
  let bunExe = sys.isBun ? sys.execPath : 'bun'
  let gitVersion = null
  let nodeVersion = null
  let patchSha = null
  let useMirror = opts.mirror || state.mirror === true

  const logFile = name => pathApi.join(paths.logs, `${name}.log`)
  const ask = async (q, fallback) => (await io.ask(`${q} `, fallback)).toLowerCase()
  const yes = answer => answer === 'y' || answer === 'yes' || answer === '是'

  async function must(cmd, args, { cwd, log, what, quiet = false, env = childEnv, hint }) {
    const r = await sys.run(cmd, args, { cwd, env, logFile: log, quiet })
    if (r.code === 0) return r
    if (r.error?.code === 'ENOENT') throw new StepError(`找不到 ${cmd}。`, { hint })
    throw new StepError(`${what}失败（退出码 ${r.code}）。`, { logFile: log, hint })
  }

  function mirrorEnv(on) {
    for (const k of ['BUN_CONFIG_REGISTRY', 'NPM_CONFIG_REGISTRY', 'npm_config_registry', 'ELECTRON_MIRROR', 'ELECTRON_BUILDER_BINARIES_MIRROR']) delete childEnv[k]
    if (!on) return
    childEnv.BUN_CONFIG_REGISTRY = MIRROR.npm
    childEnv.NPM_CONFIG_REGISTRY = MIRROR.npm
    childEnv.ELECTRON_MIRROR = MIRROR.electron
    childEnv.ELECTRON_BUILDER_BINARIES_MIRROR = MIRROR.electronBuilder
  }

  async function download(urls, file) {
    let last = null
    for (const url of urls) {
      try {
        say(`  下载 ${url}`)
        const res = await sys.fetch(url)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = Buffer.from(await res.arrayBuffer())
        fs.mkdirSync(pathApi.dirname(file), { recursive: true })
        fs.writeFileSync(file, data)
        return { url, data }
      } catch (error) {
        last = error
        say(`  没下载成功（${error.message}），换下一个地址`)
      }
    }
    throw new StepError('下载失败，所有地址都试过了。', {
      hint: `最后的错误：${last?.message}\n检查网络或代理后再双击一次；在国内可以加 --mirror。`,
    })
  }

  /* ── steps ── */

  const steps = [
    { id: 'tools', title: '检查工具', run: stepTools },
    { id: 'source', title: `取 cc-haha v${pin.ccHaha.version} 的源码`, run: stepSource },
    { id: 'patch', title: '打上自定义主题补丁', run: stepPatch },
    { id: 'install', title: '安装 cc-haha 的依赖（第一次要下载约 1–2 GB）', run: stepInstall },
    { id: 'checks', title: '跑补丁的测试和类型检查', run: stepChecks },
    { id: 'build', title: '构建试用版（不安装，十几分钟）', run: stepBuild },
    { id: 'packs', title: '准备主题包', run: stepPacks },
    { id: 'open', title: '打开试用版', run: stepOpen },
  ]

  async function stepTools() {
    if (!win && !sys.allowOtherPlatforms) {
      throw new StepError('这个脚本只在 Windows 上用。', { hint: 'macOS 和 Linux 可以照 integrations/cc-haha/README.md 里的命令手动构建。', report: false })
    }
    if (sys.arch && sys.arch !== 'x64') say(`  注意：这台电脑是 ${sys.arch}，脚本按 x64 构建，靠系统的 x64 兼容层运行。`)
    try {
      fs.mkdirSync(paths.work, { recursive: true })
      fs.accessSync(paths.work, fs.constants.W_OK)
    } catch (error) {
      throw new StepError(`没法在 ${paths.work} 建工作文件夹（${error.code || error.message}）。`, {
        hint: '换一个地方：在命令行里运行 try-cc-haha.cmd --dir D:\\cc-haha-try（换成你想放的位置）。',
        report: false,
      })
    }
    say(`  工作文件夹：${paths.work}（以后不想要了，整个删掉即可）`)

    const free = await sys.freeBytes(paths.work)
    if (free !== null && free < MIN_FREE_BYTES) {
      const gb = (free / 1024 ** 3).toFixed(1)
      const a = await ask(`  这个盘只剩 ${gb} GB，构建大约要 6–8 GB。换个地方可以加 --dir。还要继续吗？[y/N]`, 'n')
      if (!yes(a)) throw new Aborted('空间不够。')
    }

    const git = await sys.run('git', ['--version'], { quiet: true })
    if (git.code !== 0) {
      throw new StepError('找不到 Git。', { hint: '到 https://git-scm.com/download/win 下载安装（一路“下一步”即可），装完再双击 try-cc-haha.cmd。' })
    }
    gitVersion = git.output.trim()
    say(`  ${gitVersion}`)

    if (!sys.env.HTTPS_PROXY && !sys.env.https_proxy) {
      const proxy = await sys.windowsProxy()
      if (proxy) {
        for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) childEnv[k] = `http://${proxy}`
        childEnv.NO_PROXY = childEnv.no_proxy = 'localhost,127.0.0.1,::1'
        say(`  检测到系统代理 ${proxy}，下载会走它。`)
      }
    }

    // Node.js: cc-haha's build scripts call `node` directly.
    const found = await sys.run('node', ['--version'], { quiet: true, env: childEnv })
    const v = found.code === 0 ? parseVersion(found.output) : null
    if (versionAtLeast(v, pin.node.min)) {
      nodeVersion = found.output.trim()
      say(`  Node.js ${nodeVersion}`)
    } else {
      if (v) say(`  电脑上的 Node.js ${found.output.trim()} 太旧，另外下载一份便携版（不影响原来的）。`)
      else say('  电脑上没有 Node.js，下载一份便携版放进工作文件夹（不安装、不改系统设置）。')
      nodeExe = await portableNode()
      nodeVersion = `v${pin.node.version}（便携版）`
      const dir = pathApi.dirname(nodeExe)
      const key = Object.keys(childEnv).find(k => k.toLowerCase() === 'path') ?? 'PATH'
      childEnv[key] = `${dir}${pathApi.delimiter}${childEnv[key] ?? ''}`
    }
    if (bunExe !== 'bun') {
      const key = Object.keys(childEnv).find(k => k.toLowerCase() === 'path') ?? 'PATH'
      childEnv[key] = `${pathApi.dirname(bunExe)}${pathApi.delimiter}${childEnv[key] ?? ''}`
    }
    say(`  Bun ${pin.bun}（${sys.runtime}）`)
    mirrorEnv(useMirror)
    if (useMirror) say('  依赖从国内镜像下载。')
  }

  async function portableNode() {
    const v = pin.node.version
    const name = `node-v${v}-win-x64`
    const exe = pathApi.join(paths.tools, name, 'node.exe')
    if (fs.existsSync(exe)) return exe
    const official = `https://nodejs.org/dist/v${v}/`
    const mirror = `${MIRROR.node}v${v}/`
    const bases = useMirror ? [mirror, official] : [official, mirror]
    const zip = pathApi.join(paths.tools, `${name}.zip`)
    const got = await download(bases.map(b => `${b}${name}.zip`), zip)
    // The checksum list comes from nodejs.org when it is reachable, whichever copy we downloaded.
    let sums = null
    for (const base of [official, mirror]) {
      try {
        const res = await sys.fetch(`${base}SHASUMS256.txt`)
        if (res.ok) { sums = await res.text(); break }
      } catch { /* try the next one */ }
    }
    const expected = sums && new RegExp(`^([0-9a-f]{64})\\s+${name}\\.zip$`, 'm').exec(sums)?.[1]
    if (!expected) throw new StepError('拿不到 Node.js 的校验和，无法确认下载的文件没问题。', { hint: '检查网络后再试；或者自己装 Node.js 22（https://nodejs.org）后再双击。' })
    if (sha256(got.data) !== expected) {
      fs.rmSync(zip, { force: true })
      throw new StepError('下载的 Node.js 和官方校验和对不上，已删除。', { hint: '可能是网络中途出错，再双击一次重试。' })
    }
    await sys.extractZip(zip, paths.tools)
    fs.rmSync(zip, { force: true })
    if (!fs.existsSync(exe)) throw new StepError(`解压后没找到 ${exe}。`)
    return exe
  }

  const git = (args, what, extra = {}) => must('git', args, { cwd: paths.src, log: logFile('2-source'), what, quiet: true, ...extra })

  async function headCommit() {
    const r = await sys.run('git', ['rev-parse', 'HEAD'], { cwd: paths.src, env: childEnv, quiet: true })
    return r.code === 0 ? r.output.trim() : null
  }

  async function stepSource() {
    const commit = pin.ccHaha.commit
    fs.mkdirSync(paths.src, { recursive: true })
    if (!fs.existsSync(pathApi.join(paths.src, '.git'))) await git(['init', '-q'], '建立源码文件夹')
    // LF line endings exactly as upstream, so the patch applies as written; long paths for node_modules.
    await git(['config', 'core.autocrlf', 'false'], '设置 Git')
    await git(['config', 'core.longpaths', 'true'], '设置 Git')
    const remote = await sys.run('git', ['remote', 'get-url', 'origin'], { cwd: paths.src, env: childEnv, quiet: true })
    await git(remote.code === 0 ? ['remote', 'set-url', 'origin', pin.ccHaha.url] : ['remote', 'add', 'origin', pin.ccHaha.url], '设置 Git')

    const before = await headCommit()
    if (before === commit) {
      say(`  已经是 ${commit.slice(0, 8)}，跳过下载。`)
      return
    }
    const source = opts.from ? pathApi.resolve(opts.from) : 'origin'
    say(opts.from ? `  从 ${source} 取源码（只读取）` : `  从 ${pin.ccHaha.url} 取 ${commit.slice(0, 8)}（只下这一个版本）`)
    await git(['fetch', '--depth', '1', source, commit], '下载 cc-haha 源码', {
      quiet: false,
      hint: opts.from
        ? `${source} 里没有提交 ${commit.slice(0, 8)}（v${pin.ccHaha.version}）。在那个文件夹里先 git fetch 一下，或者去掉 --from 直接从 GitHub 下载。`
        : '连不上 GitHub。检查网络或代理后再双击一次；如果你电脑上已经有 cc-haha 的仓库，可以加 --from <那个文件夹>。',
    })
    if (before) {
      // An older version was checked out here: drop its files (and the old patch) first.
      await git(['reset', '-q', '--hard'], '清理源码文件夹')
      await git(['clean', '-q', '-fd'], '清理源码文件夹')
    }
    await git(['checkout', '-q', '--detach', commit], '切换到 v' + pin.ccHaha.version)
    if ((await headCommit()) !== commit) throw new StepError('源码版本不对。', { logFile: logFile('2-source') })
    delete state.steps.patch
    save()
    say(`  cc-haha ${commit.slice(0, 8)}（v${pin.ccHaha.version}）`)
  }

  async function stepPatch() {
    patchSha = sha256(fs.readFileSync(paths.patch))
    const fp = `${pin.ccHaha.commit}:${patchSha}`
    const log = logFile('3-patch')
    const applied = await sys.run('git', ['apply', '--check', '--reverse', paths.patch], { cwd: paths.src, env: childEnv, quiet: true, logFile: log })
    if (state.steps.patch?.fp === fp && applied.code === 0) {
      say(`  补丁已经打好（${patchSha.slice(0, 12)}），跳过。`)
      return
    }
    // Start from the clean upstream tree; node_modules and build output are ignored files and stay.
    await must('git', ['reset', '-q', '--hard'], { cwd: paths.src, log, what: '清理源码', quiet: true })
    await must('git', ['clean', '-q', '-fd'], { cwd: paths.src, log, what: '清理源码', quiet: true })
    await must('git', ['apply', '--check', paths.patch], {
      cwd: paths.src, log, what: '检查补丁', quiet: true,
      hint: '补丁和这个版本的 cc-haha 对不上。这不是你的操作问题，把日志发给 Claude。',
    })
    await must('git', ['apply', paths.patch], { cwd: paths.src, log, what: '打补丁', quiet: true })
    state.steps.patch = { fp, at: new Date(sys.now()).toISOString() }
    delete state.steps.install
    save()
    say(`  已打上补丁（SHA-256 ${patchSha.slice(0, 12)}…），改动 20 个文件。`)
  }

  function lockHash() {
    const read = p => { try { return fs.readFileSync(p) } catch { return Buffer.alloc(0) } }
    return sha256(Buffer.concat([read(pathApi.join(paths.src, 'bun.lock')), read(pathApi.join(paths.desktop, 'bun.lock'))])).slice(0, 16)
  }

  async function stepInstall() {
    const fp = `${state.steps.patch?.fp}:${lockHash()}:${pin.bun}`
    if (!opts.rebuild && state.steps.install?.fp === fp && fs.existsSync(pathApi.join(paths.desktop, 'node_modules'))) {
      say('  依赖已经装好，跳过。')
      return
    }
    const log = logFile('4-install')
    for (;;) {
      let failed = null
      for (const [label, cwd] of [['根目录', paths.src], ['桌面端', paths.desktop]]) {
        say(`  ${label}：bun install`)
        const r = await sys.run(bunExe, ['install'], { cwd, env: childEnv, logFile: log })
        if (r.code !== 0) { failed = r; break }
      }
      if (!failed) break
      if (!useMirror) {
        const a = await ask('\n  安装依赖没成功，多半是下载太慢或被拦。换成国内镜像（npmmirror）重试吗？[Y/n]', 'y')
        if (yes(a)) {
          useMirror = true
          state.mirror = true
          save()
          mirrorEnv(true)
          continue
        }
      }
      throw new StepError('安装依赖失败。', { logFile: log, hint: '常见原因是网络。可以过一会儿再双击一次，已经下载的部分不会重下。' })
    }
    state.steps.install = { fp, at: new Date(sys.now()).toISOString() }
    delete state.steps.build
    save()
  }

  async function stepChecks() {
    const fp = state.steps.install?.fp
    if (opts.skipChecks) { say('  按 --skip-checks 跳过。'); return }
    if (state.checks?.fp === fp && state.checks.ok) { say('  上次已经全部通过，跳过。'); report.checks = state.checks; return }
    const log = logFile('5-checks')
    const items = [
      { name: '主题包读写和安全检查（bun test，20 项）', cmd: bunExe, args: ['test', 'electron/services/customThemes.test.ts'] },
      { name: '主题契约（Vitest，5 项）', cmd: nodeExe, args: ['node_modules/vitest/vitest.mjs', 'run', 'src/lib/customThemes/contract.test.ts'] },
      { name: '主进程类型检查（tsc）', cmd: nodeExe, args: ['node_modules/typescript/bin/tsc', '-p', 'electron/tsconfig.json'] },
    ]
    const results = []
    for (const item of items) {
      say(`  ${item.name}`)
      const r = await sys.run(item.cmd, item.args, { cwd: paths.desktop, env: childEnv, logFile: log, quiet: true })
      results.push({ name: item.name, ok: r.code === 0 })
      say(r.code === 0 ? '    ✓ 通过' : `    ✗ 没通过（退出码 ${r.code}）`)
    }
    const ok = results.every(r => r.ok)
    state.checks = { fp, ok, results, at: new Date(sys.now()).toISOString() }
    report.checks = state.checks
    save()
    if (!ok) {
      const a = await ask(`\n  有检查没通过（日志：${log}）。可以先继续构建试一试，之后把日志发给 Claude。继续吗？[Y/n]`, 'y')
      if (!yes(a)) throw new Aborted('检查没通过。')
    }
  }

  async function stepBuild() {
    const fp = `${state.steps.install?.fp}:${nodeVersion}`
    if (!opts.rebuild && state.steps.build?.fp === fp && fs.existsSync(paths.exe)) {
      say('  已经构建好了，跳过（要重新构建，加 --rebuild）。')
      return
    }
    const running = (await sys.appProcesses()).filter(p => p.toLowerCase().startsWith(paths.app.toLowerCase()))
    if (running.length) {
      throw new StepError('试用版还开着，构建会覆盖它的文件。', { hint: '先退出试用版（托盘图标右键 → 退出），再双击一次。' })
    }
    const log = logFile('6-build')
    const env = { ...childEnv, SIDECAR_TARGET_TRIPLE: 'x86_64-pc-windows-msvc' }
    const parts = [
      ['后台程序（sidecar）', bunExe, ['run', 'build:sidecars']],
      ['界面（含 TypeScript 检查）', bunExe, ['run', 'build']],
      ['主进程', bunExe, ['run', 'build:electron']],
      // An unpacked app folder: no installer, nothing written outside the work folder.
      // See package-dir.cjs for why the .exe is left unstamped.
      ['打包成可运行的文件夹', nodeExe, [path.join(repoRoot, 'scripts', 'try-cc-haha', 'package-dir.cjs')]],
    ]
    for (const [label, cmd, args] of parts) {
      say(`  ${label}`)
      await must(cmd, args, { cwd: paths.desktop, env, log, what: `构建${label}`, hint: '把日志发给 Claude。网络问题（下载 Electron 失败）可以加 --mirror 重试。' })
    }
    if (!fs.existsSync(paths.exe)) throw new StepError(`构建结束了，但没找到 ${paths.exe}。`, { logFile: log })
    // Without app-update.yml the updater stays off, so the test build never offers to
    // replace itself with an official release.
    fs.rmSync(pathApi.join(paths.app, 'resources', 'app-update.yml'), { force: true })
    state.steps.build = { fp, at: new Date(sys.now()).toISOString() }
    save()
    say(`  构建好了：${paths.exe}`)
  }

  async function stepPacks() {
    const log = logFile('7-packs')
    await must(nodeExe, [path.join(repoRoot, 'scripts', 'build-site.mjs')], { cwd: repoRoot, log, what: '生成主题包', quiet: true })
    const built = path.join(repoRoot, 'dist', 'site', 'packs')
    fs.rmSync(paths.packs, { recursive: true, force: true })
    fs.mkdirSync(paths.packs, { recursive: true })
    const names = fs.readdirSync(built).filter(n => n.endsWith('.zip')).sort()
    for (const n of names) fs.copyFileSync(path.join(built, n), pathApi.join(paths.packs, n))
    const bad = pathApi.join(paths.packs, '_for-testing')
    fs.mkdirSync(bad, { recursive: true })
    fs.writeFileSync(pathApi.join(bad, 'broken-pack.zip'), brokenPack())
    say(`  ${names.length} 个主题包在 ${paths.packs}`)
    report.packs = names
  }

  async function stepOpen() {
    writeChecklist()
    if (!opts.open) { say('  按 --no-open 不打开。'); return }
    const others = (await sys.appProcesses()).filter(p => !p.toLowerCase().startsWith(paths.app.toLowerCase()))
    if (others.length) {
      say('  你平时用的 cc-haha 正开着。两个同时开可能互相抢端口，建议先退出它（托盘图标右键 → 退出）。')
      await io.ask('  退出后按回车继续（不退出也可以直接回车）：', '')
    }
    fs.mkdirSync(paths.sandboxClaude, { recursive: true })
    fs.mkdirSync(paths.sandboxElectron, { recursive: true })
    const env = { ...sys.env, CLAUDE_CONFIG_DIR: paths.sandboxClaude }
    delete env.CC_HAHA_APP_PORTABLE_DIR
    await sys.launch(paths.exe, [`--user-data-dir=${paths.sandboxElectron}`], { env, cwd: paths.app })
    say('  已经打开，等它启动……')
    await sys.sleep(15_000)
    const isolated = fs.readdirSync(paths.sandboxElectron).length > 0
    report.isolation = isolated
    say(isolated
      ? `  ✓ 试用版把界面数据写进了 ${paths.sandboxElectron}，和你平时的 cc-haha 分开。`
      : '  ? 试用版的界面数据文件夹还是空的：可能还没启动完，也可能它用了平时那份界面数据（窗口位置、标签页之类）。会话和设置不受影响，它们在 sandbox\\claude-config 里。把这条告诉 Claude。')
    say(`  会话、设置和导入的主题都在 ${paths.sandboxClaude}。`)
  }

  function writeChecklist() {
    const text = checklistText(paths)
    fs.writeFileSync(paths.checklist, `\ufeff${text.replace(/\n/g, '\r\n')}`)
    say('')
    say(text)
  }

  function writeReport(extra = {}) {
    const lines = [
      'cc-haha 自定义主题补丁 · Windows 试用记录',
      `时间：${report.started}`,
      `系统：${os.type()} ${os.release()} ${sys.arch ?? ''}`.trim(),
      `运行环境：${sys.runtime}；Node.js ${nodeVersion ?? '未检查'}；${gitVersion ?? 'Git 未检查'}`,
      `cc-haha：${pin.ccHaha.commit}（v${pin.ccHaha.version}）`,
      `补丁 SHA-256：${patchSha ?? '未读取'}`,
      `国内镜像：${useMirror ? '是' : '否'}`,
      '',
      '步骤：',
      ...report.steps.map(s => `  ${s.ok ? '✓' : '✗'} ${s.title}（${Math.round(s.ms / 1000)} 秒）`),
    ]
    if (report.checks) {
      lines.push('', '检查：', ...report.checks.results.map(r => `  ${r.ok ? '✓' : '✗'} ${r.name}`))
    }
    if (report.packs) lines.push('', `主题包：${report.packs.length} 个`)
    if (report.isolation !== undefined) lines.push(`界面数据隔离：${report.isolation ? '已确认' : '没确认'}`)
    if (extra.failed) lines.push('', `停在：${extra.failed}`)
    lines.push('', `日志文件夹：${paths.logs}`)
    try {
      fs.mkdirSync(paths.work, { recursive: true })
      fs.writeFileSync(paths.report, `\ufeff${lines.join('\r\n')}\r\n`)
    } catch { /* the work folder may not exist yet */ }
  }

  async function execute() {
    say(`cc-haha 主题功能试用 · cc-haha v${pin.ccHaha.version} + 自定义主题补丁\n`)
    if (opts.rebuild) { delete state.steps.install; delete state.steps.build; delete state.checks }
    for (const [i, step] of steps.entries()) {
      say(`\n【${i + 1}/${steps.length}】${step.title}`)
      const t0 = sys.now()
      try {
        await step.run()
        report.steps.push({ title: step.title, ok: true, ms: sys.now() - t0 })
      } catch (error) {
        report.steps.push({ title: step.title, ok: false, ms: sys.now() - t0 })
        throw error
      }
    }
    writeReport()
    say(`\n全部完成。试用记录：${paths.report}`)
  }

  return { execute, writeReport, paths }
}

/* ── the checklist the user follows in the app ────────────────────── */

export function checklistText(paths) {
  return `cc-haha 主题功能核对清单
================================

试用版只用 ${paths.sandbox} 里的数据，不碰你平时的 cc-haha。
主题包在 ${paths.packs}

1. 打开 设置 → 通用，往下找到“自定义主题”。                       【截图 1】
2. 点“导入主题包…”，选 official-dawn.zip（晨山）。
   应该马上变色，列表里出现“晨山”，标着“使用中”。                 【截图 2：整个窗口】
3. 回到对话页（新建一个对话就行），看背景图和文字是否清楚。         【截图 3】
4. 再导入 official-harbor.zip（夜港）。在 设置 → 通用 的外观里
   切换浅色 / 深色，主题会换成对应的一版。                           【截图 4：深色】
5. 完全退出试用版（右下角托盘图标右键 → 退出），再双击
   try-cc-haha.cmd 打开。主题应该还在，打开时不闪回默认颜色。
6. 点“换回内置主题”，回到 cc-haha 原来的配色。
7. 导入 _for-testing\\broken-pack.zip，应该提示
   “主题包里的文件和清单对不上”，列表里不会多出东西。
8. 删除一个主题，它从列表里消失。

做完把截图 1–4 和 report.txt 发给 Claude。哪一步和上面说的不一样，写一句就行。

不想要了：退出试用版，删掉整个 ${paths.work} 文件夹。
`
}

/* ── a deliberately broken pack for step 7 of the checklist ───────── */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(data) {
  let c = 0xffffffff
  for (const b of data) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** A minimal stored (uncompressed) zip. */
export function storedZip(files) {
  const local = []
  const central = []
  let offset = 0
  for (const { name, data } of files) {
    const n = Buffer.from(name)
    const h = Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc32(data), 14)
    h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26)
    local.push(h, n, data)
    const d = Buffer.alloc(46)
    d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); d.writeUInt16LE(20, 6); d.writeUInt32LE(crc32(data), 16)
    d.writeUInt32LE(data.length, 20); d.writeUInt32LE(data.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(offset, 42)
    central.push(d, n)
    offset += 30 + n.length + data.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, dir, end])
}

/** manifest.json promises a theme.json that is not the one in the archive. */
export function brokenPack() {
  const theme = Buffer.from('{"$format":"cc-haha-skin/theme@1","variants":{}}')
  const manifest = Buffer.from(JSON.stringify({
    format: 'cc-haha-skin-theme', formatVersion: 1, id: 'broken-pack-test', version: '1.0.0', name: '测试用坏包',
    files: [{ path: 'theme.json', bytes: theme.length, sha256: sha256(Buffer.from('something else')) }],
  }))
  return storedZip([{ name: 'manifest.json', data: manifest }, { name: 'theme.json', data: theme }])
}

/* ── entry ────────────────────────────────────────────────────────── */

const invokedDirectly = (() => {
  try {
    return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
})()

if (invokedDirectly) {
  process.exitCode = await main(process.argv.slice(2))
}
