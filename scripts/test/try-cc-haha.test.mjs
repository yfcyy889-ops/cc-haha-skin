// Tests for scripts/try-cc-haha.mjs. Git is real (a throw-away "upstream"
// repository stands in for cc-haha); Bun, Node, the build tools, downloads and
// launching the app are simulated, so the whole flow runs in a second on any OS.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import {
  APP_EXE, MIRROR, brokenPack, checklistText, defaultWorkDir, main, parseArgs, parseVersion,
  parseWindowsProxy, realSystem, sha256, versionAtLeast,
} from '../try-cc-haha.mjs'

const temps = []
afterEach(() => { for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'try-cc-haha-')); temps.push(d); return d }
const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** A tiny stand-in for cc-haha, and a patch for it in a stand-in for this repository. */
function fixture() {
  const root = tmp()
  const up = path.join(root, 'upstream')
  fs.mkdirSync(path.join(up, 'desktop'), { recursive: true })
  fs.writeFileSync(path.join(up, 'bun.lock'), 'root lock\n')
  fs.writeFileSync(path.join(up, 'desktop', 'bun.lock'), 'desktop lock\n')
  fs.writeFileSync(path.join(up, 'desktop', 'settings.ts'), 'export const themes = 6\n')
  fs.writeFileSync(path.join(up, '.gitignore'), 'node_modules/\nbuild-artifacts/\n')
  gitIn(up, 'init', '-q')
  gitIn(up, 'add', '-A')
  gitIn(up, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'v0.7.3')
  const commit = gitIn(up, 'rev-parse', 'HEAD')
  // A later upstream commit, so the pinned one is not the tip.
  fs.writeFileSync(path.join(up, 'desktop', 'later.ts'), 'x\n')
  gitIn(up, 'add', '-A')
  gitIn(up, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'later')

  const repo = path.join(root, 'cc-haha-skin')
  fs.mkdirSync(path.join(repo, 'integrations', 'cc-haha'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'integrations', 'cc-haha', '0001-custom-themes.patch'), [
    'diff --git a/desktop/settings.ts b/desktop/settings.ts',
    '--- a/desktop/settings.ts',
    '+++ b/desktop/settings.ts',
    '@@ -1 +1,2 @@',
    ' export const themes = 6',
    "+export const customThemes = 'yes'",
    'diff --git a/desktop/customThemes.ts b/desktop/customThemes.ts',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/desktop/customThemes.ts',
    '@@ -0,0 +1 @@',
    '+export {}',
    '',
  ].join('\n'))
  return { root, up, repo, work: path.join(root, 'work'), pin: { ccHaha: { url: up, version: '0.7.3', commit }, bun: '1.4.3', node: { version: '22.22.0', min: [22, 18, 0] } } }
}

/**
 * The machine, simulated. `behave` overrides how individual commands answer.
 * Every call is recorded in `calls` with the environment it got.
 */
function fakeSystem(fx, behave = {}) {
  const real = realSystem()
  const calls = []
  const launches = []
  const sys = {
    platform: 'linux',
    allowOtherPlatforms: true,
    arch: 'x64',
    env: { PATH: process.env.PATH, HOME: fx.root },
    runtime: 'Bun 1.4.3',
    execPath: '/fake/bun',
    isBun: true,
    now: () => 0,
    sleep: async () => {},
    freeBytes: async () => behave.free ?? 100 * 1024 ** 3,
    windowsProxy: async () => behave.proxy ?? null,
    appProcesses: async () => behave.processes ?? [],
    extractZip: behave.extractZip ?? (async () => { throw new Error('no zip expected') }),
    fetch: behave.fetch ?? (async () => { throw new Error('no network in tests') }),
    launch(exe, args, opts) { launches.push({ exe, args, env: opts.env }); return 4242 },
    calls,
    launches,
    async run(cmd, args, opts = {}) {
      calls.push({ cmd, args, cwd: opts.cwd, env: { ...opts.env } })
      const key = `${path.basename(cmd)} ${args.join(' ')}`
      for (const [pattern, answer] of Object.entries(behave.commands ?? {})) {
        if (key.includes(pattern)) {
          const r = typeof answer === 'function' ? answer({ cmd, args, opts, calls }) : answer
          if (r) return r
        }
      }
      if (cmd === 'git') return real.run(cmd, args, { ...opts, quiet: true })
      if (cmd === 'node' && args[0] === '--version') return { code: 0, output: 'v22.20.0\n' }
      if (cmd === 'reg' || cmd === 'powershell') return { code: 0, output: '' }
      if (args[0] === 'install') {
        fs.mkdirSync(path.join(opts.cwd, 'node_modules'), { recursive: true })
        return { code: 0, output: 'installed' }
      }
      if (args.some(a => a.endsWith('package-dir.cjs'))) {
        const app = path.join(opts.cwd, 'build-artifacts', 'electron', 'win-unpacked')
        fs.mkdirSync(path.join(app, 'resources'), { recursive: true })
        fs.writeFileSync(path.join(app, APP_EXE), 'exe')
        fs.writeFileSync(path.join(app, 'resources', 'app-update.yml'), 'provider: github')
        return { code: 0, output: '' }
      }
      if (args.some(a => a.endsWith('build-site.mjs'))) {
        const packs = path.join(fx.repo, 'dist', 'site', 'packs')
        fs.mkdirSync(packs, { recursive: true })
        for (const n of ['official-dawn.zip', 'official-harbor.zip']) fs.writeFileSync(path.join(packs, n), n)
        return { code: 0, output: '' }
      }
      return { code: 0, output: '' }
    },
  }
  return sys
}

function fakeIO(answers = []) {
  let out = ''
  const asked = []
  return {
    write: t => { out += t },
    async ask(q, fallback) { asked.push(q); return answers.length ? answers.shift() : fallback },
    get out() { return out },
    asked,
  }
}

const run = (fx, sys, io, argv = []) => main(['--dir', fx.work, ...argv], { sys, io, repoRoot: fx.repo, pin: fx.pin })
const bunInstalls = sys => sys.calls.filter(c => c.args[0] === 'install')

describe('try-cc-haha', () => {
  it('first run: fetches the pinned commit, patches, installs, checks, builds, prepares packs and opens the app apart from everyday data', async () => {
    const fx = fixture()
    const sys = fakeSystem(fx)
    const io = fakeIO()
    assert.equal(await run(fx, sys, io), 0, io.out)

    const src = path.join(fx.work, 'cc-haha')
    assert.equal(gitIn(src, 'rev-parse', 'HEAD'), fx.pin.ccHaha.commit, 'the pinned commit, not the tip')
    assert.equal(gitIn(src, 'config', 'core.autocrlf'), 'false')
    assert.match(fs.readFileSync(path.join(src, 'desktop', 'settings.ts'), 'utf8'), /customThemes/)
    assert.ok(fs.existsSync(path.join(src, 'desktop', 'customThemes.ts')))

    assert.deepEqual(bunInstalls(sys).map(c => path.relative(src, c.cwd)), ['', 'desktop'])
    const checks = sys.calls.filter(c => c.args.includes('test') || c.args.some(a => a.includes('vitest') || a.includes('typescript')))
    assert.equal(checks.length, 3)
    const builds = sys.calls.filter(c => c.args[0] === 'run' && c.args[1]?.startsWith('build'))
    assert.deepEqual(builds.map(c => c.args[1]), ['build:sidecars', 'build', 'build:electron'])
    assert.equal(builds[0].env.SIDECAR_TARGET_TRIPLE, 'x86_64-pc-windows-msvc')
    const pack = sys.calls.find(c => c.args.some(a => a.endsWith('package-dir.cjs')))
    assert.equal(pack.cwd, path.join(src, 'desktop'))

    const app = path.join(src, 'desktop', 'build-artifacts', 'electron', 'win-unpacked')
    assert.ok(!fs.existsSync(path.join(app, 'resources', 'app-update.yml')), 'updater switched off')
    assert.deepEqual(fs.readdirSync(path.join(fx.work, 'theme-packs')).sort(), ['_for-testing', 'official-dawn.zip', 'official-harbor.zip'])

    assert.equal(sys.launches.length, 1)
    const { exe, args, env } = sys.launches[0]
    assert.equal(exe, path.join(app, APP_EXE))
    assert.deepEqual(args, [`--user-data-dir=${path.join(fx.work, 'sandbox', 'electron-data')}`])
    assert.equal(env.CLAUDE_CONFIG_DIR, path.join(fx.work, 'sandbox', 'claude-config'))

    const report = fs.readFileSync(path.join(fx.work, 'report.txt'), 'utf8')
    assert.match(report, new RegExp(fx.pin.ccHaha.commit))
    assert.match(report, /✓ 主题契约/)
    assert.ok(fs.readFileSync(path.join(fx.work, 'CHECKLIST.txt'), 'utf8').startsWith('\ufeff'))
  })

  it('second run: everything is up to date, so it only refreshes the packs and opens the app', async () => {
    const fx = fixture()
    assert.equal(await run(fx, fakeSystem(fx), fakeIO()), 0)
    const sys = fakeSystem(fx)
    const io = fakeIO()
    assert.equal(await run(fx, sys, io), 0, io.out)
    assert.equal(bunInstalls(sys).length, 0)
    assert.equal(sys.calls.filter(c => c.args[0] === 'run').length, 0, 'no build')
    assert.equal(sys.calls.filter(c => c.args.some(a => a.includes('vitest'))).length, 0, 'checks remembered')
    assert.equal(sys.launches.length, 1)
    assert.match(io.out, /已经构建好了/)
  })

  it('a new patch is re-applied to a clean tree and triggers a fresh install and build', async () => {
    const fx = fixture()
    assert.equal(await run(fx, fakeSystem(fx), fakeIO()), 0)
    const patchFile = path.join(fx.repo, 'integrations', 'cc-haha', '0001-custom-themes.patch')
    fs.writeFileSync(patchFile, fs.readFileSync(patchFile, 'utf8').replace("'yes'", "'v2'"))
    const sys = fakeSystem(fx)
    assert.equal(await run(fx, sys, fakeIO()), 0)
    const settings = fs.readFileSync(path.join(fx.work, 'cc-haha', 'desktop', 'settings.ts'), 'utf8')
    assert.match(settings, /'v2'/)
    assert.doesNotMatch(settings, /'yes'/)
    assert.equal(bunInstalls(sys).length, 2)
    assert.ok(sys.calls.some(c => c.args[1] === 'build:sidecars'))
  })

  it('--rebuild installs and builds again', async () => {
    const fx = fixture()
    assert.equal(await run(fx, fakeSystem(fx), fakeIO()), 0)
    const sys = fakeSystem(fx)
    assert.equal(await run(fx, sys, fakeIO(), ['--rebuild']), 0)
    assert.equal(bunInstalls(sys).length, 2)
    assert.ok(sys.calls.some(c => c.args[1] === 'build:sidecars'))
  })

  it('offers the China mirrors when installing fails, and remembers the choice', async () => {
    const fx = fixture()
    let attempts = 0
    const sys = fakeSystem(fx, { commands: { 'bun install': ({ opts }) => (++attempts === 1 ? { code: 1, output: 'ETIMEDOUT' } : (fs.mkdirSync(path.join(opts.cwd, 'node_modules'), { recursive: true }), { code: 0, output: '' })) } })
    const io = fakeIO(['y'])
    assert.equal(await run(fx, sys, io), 0, io.out)
    const installs = bunInstalls(sys)
    assert.equal(installs[0].env.BUN_CONFIG_REGISTRY, undefined)
    assert.equal(installs.at(-1).env.BUN_CONFIG_REGISTRY, MIRROR.npm)
    assert.equal(installs.at(-1).env.ELECTRON_MIRROR, MIRROR.electron)
    const build = sys.calls.find(c => c.args[1] === 'build:sidecars')
    assert.equal(build.env.ELECTRON_BUILDER_BINARIES_MIRROR, MIRROR.electronBuilder)
    assert.equal(JSON.parse(fs.readFileSync(path.join(fx.work, 'state.json'), 'utf8')).mirror, true)
  })

  it('stops with the log path when installing keeps failing', async () => {
    const fx = fixture()
    const sys = fakeSystem(fx, { commands: { 'bun install': { code: 1, output: 'nope' } } })
    const io = fakeIO(['y'])
    assert.equal(await run(fx, sys, io), 1)
    assert.match(io.out, /安装依赖失败/)
    assert.match(io.out, /4-install\.log/)
    assert.match(fs.readFileSync(path.join(fx.work, 'report.txt'), 'utf8'), /停在：安装依赖失败/)
  })

  it('downloads a portable Node.js when there is none, checks it against the official checksum, and puts it first on PATH', async () => {
    const fx = fixture()
    const zip = Buffer.from('pretend node zip')
    const name = 'node-v22.22.0-win-x64'
    const sys = fakeSystem(fx, {
      commands: { 'node --version': { code: -1, output: '', error: Object.assign(new Error('x'), { code: 'ENOENT' }) } },
      fetch: async url => url.endsWith('SHASUMS256.txt')
        ? new Response(`${'0'.repeat(64)}  other.zip\n${sha256(zip)}  ${name}.zip\n`)
        : new Response(zip),
      extractZip: async (file, dest) => {
        assert.ok(fs.existsSync(file))
        fs.mkdirSync(path.join(dest, name), { recursive: true })
        fs.writeFileSync(path.join(dest, name, 'node.exe'), '')
      },
    })
    const io = fakeIO()
    assert.equal(await run(fx, sys, io), 0, io.out)
    const nodeExe = path.join(fx.work, 'tools', name, 'node.exe')
    const vitest = sys.calls.find(c => c.args.some(a => a.includes('vitest')))
    assert.equal(vitest.cmd, nodeExe)
    const build = sys.calls.find(c => c.args[1] === 'build')
    assert.ok(build.env.PATH.split(path.delimiter).slice(0, 2).includes(path.dirname(nodeExe)), 'portable Node ahead of the system one')
    assert.ok(!fs.existsSync(path.join(fx.work, 'tools', `${name}.zip`)), 'zip removed after extracting')
  })

  it('refuses a Node.js download that does not match the checksum', async () => {
    const fx = fixture()
    const sys = fakeSystem(fx, {
      commands: { 'node --version': { code: 0, output: 'v18.19.0\n' } },
      fetch: async url => url.endsWith('SHASUMS256.txt') ? new Response(`${'a'.repeat(64)}  node-v22.22.0-win-x64.zip\n`) : new Response('tampered'),
    })
    const io = fakeIO()
    assert.equal(await run(fx, sys, io), 1)
    assert.match(io.out, /太旧/)
    assert.match(io.out, /校验和对不上/)
  })

  it('uses the Windows system proxy for downloads when no proxy is set', async () => {
    const fx = fixture()
    const sys = fakeSystem(fx, { proxy: '127.0.0.1:7890' })
    const io = fakeIO()
    assert.equal(await run(fx, sys, io), 0)
    assert.equal(bunInstalls(sys)[0].env.HTTPS_PROXY, 'http://127.0.0.1:7890')
    assert.equal(sys.launches[0].env.HTTPS_PROXY, undefined, 'the app itself gets the untouched environment')
    assert.match(io.out, /系统代理 127\.0\.0\.1:7890/)
  })

  it('takes the source from a local clone with --from, without changing it', async () => {
    const fx = fixture()
    const before = gitIn(fx.up, 'rev-parse', 'HEAD')
    const sys = fakeSystem(fx)
    fx.pin.ccHaha.url = 'https://unreachable.invalid/cc-haha.git'
    assert.equal(await run(fx, sys, fakeIO(), ['--from', fx.up]), 0)
    assert.equal(gitIn(path.join(fx.work, 'cc-haha'), 'rev-parse', 'HEAD'), fx.pin.ccHaha.commit)
    assert.equal(gitIn(fx.up, 'rev-parse', 'HEAD'), before)
    assert.equal(gitIn(fx.up, 'status', '--porcelain'), '')
  })

  it('explains what to do when GitHub cannot be reached', async () => {
    const fx = fixture()
    fx.pin.ccHaha.url = path.join(fx.root, 'does-not-exist')
    const io = fakeIO()
    assert.equal(await run(fx, fakeSystem(fx), io), 1)
    assert.match(io.out, /下载 cc-haha 源码失败/)
    assert.match(io.out, /--from/)
  })

  it('recovers when the first download was cut off, and moves to a new pinned version cleanly', async () => {
    const fx = fixture()
    const realUrl = fx.pin.ccHaha.url
    fx.pin.ccHaha.url = path.join(fx.root, 'offline')
    assert.equal(await run(fx, fakeSystem(fx), fakeIO()), 1)
    fx.pin.ccHaha.url = realUrl
    const io = fakeIO()
    assert.equal(await run(fx, fakeSystem(fx), io), 0, io.out)
    const src = path.join(fx.work, 'cc-haha')
    assert.equal(gitIn(src, 'remote', 'get-url', 'origin'), realUrl)

    // Upstream moves on and the pin follows: old files and the old patch go, the new version is patched.
    fx.pin.ccHaha.commit = gitIn(fx.up, 'rev-parse', 'HEAD')
    const sys = fakeSystem(fx)
    assert.equal(await run(fx, sys, fakeIO()), 0)
    assert.equal(gitIn(src, 'rev-parse', 'HEAD'), fx.pin.ccHaha.commit)
    assert.ok(fs.existsSync(path.join(src, 'desktop', 'later.ts')))
    assert.match(fs.readFileSync(path.join(src, 'desktop', 'settings.ts'), 'utf8'), /customThemes/)
    assert.equal(bunInstalls(sys).length, 2)
  })

  it('stops before touching anything when the patch does not fit', async () => {
    const fx = fixture()
    const patchFile = path.join(fx.repo, 'integrations', 'cc-haha', '0001-custom-themes.patch')
    fs.writeFileSync(patchFile, fs.readFileSync(patchFile, 'utf8').replace(' export const themes = 6', ' export const themes = 7'))
    const sys = fakeSystem(fx)
    const io = fakeIO()
    assert.equal(await run(fx, sys, io), 1)
    assert.match(io.out, /检查补丁失败/)
    assert.equal(bunInstalls(sys).length, 0)
    assert.equal(gitIn(path.join(fx.work, 'cc-haha'), 'status', '--porcelain'), '')
  })

  it('asks before going on when a check fails, and stops if told to', async () => {
    const fx = fixture()
    const sys = fakeSystem(fx, { commands: { vitest: { code: 1, output: 'FAIL' } } })
    const io = fakeIO(['n'])
    assert.equal(await run(fx, sys, io), 2)
    assert.equal(sys.calls.filter(c => c.args[1] === 'build:sidecars').length, 0)
    const again = fakeSystem(fx, { commands: { vitest: { code: 1, output: 'FAIL' } } })
    const io2 = fakeIO(['y'])
    assert.equal(await run(fx, again, io2), 0, io2.out)
    assert.match(fs.readFileSync(path.join(fx.work, 'report.txt'), 'utf8'), /✗ 主题契约/)
  })

  it('will not rebuild while the test build is open', async () => {
    const fx = fixture()
    assert.equal(await run(fx, fakeSystem(fx), fakeIO()), 0)
    const app = path.join(fx.work, 'cc-haha', 'desktop', 'build-artifacts', 'electron', 'win-unpacked', APP_EXE)
    const io = fakeIO()
    assert.equal(await run(fx, fakeSystem(fx, { processes: [app] }), io, ['--rebuild']), 1)
    assert.match(io.out, /试用版还开着/)
  })

  it('suggests closing the everyday cc-haha before opening the test build', async () => {
    const fx = fixture()
    const io = fakeIO([''])
    const sys = fakeSystem(fx, { processes: ['C:\\Users\\me\\AppData\\Local\\Programs\\Claude Code Haha\\Claude Code Haha.exe'] })
    assert.equal(await run(fx, sys, io), 0)
    assert.match(io.out, /平时用的 cc-haha 正开着/)
    assert.equal(sys.launches.length, 1)
  })

  it('asks before building on a nearly full disk', async () => {
    const fx = fixture()
    const io = fakeIO(['n'])
    assert.equal(await run(fx, fakeSystem(fx, { free: 3 * 1024 ** 3 }), io), 2)
    assert.match(io.asked.join('\n'), /只剩 3\.0 GB/)
  })

  it('says how to pick another place when the work folder cannot be created', async () => {
    const fx = fixture()
    fs.mkdirSync(fx.work, { recursive: true })
    fs.writeFileSync(path.join(fx.work, 'blocker'), '')
    const io = fakeIO()
    assert.equal(await main(['--dir', path.join(fx.work, 'blocker', 'inside')], { sys: fakeSystem(fx), io, repoRoot: fx.repo, pin: fx.pin }), 1)
    assert.match(io.out, /没法在 .* 建工作文件夹/)
    assert.match(io.out, /--dir/)
  })

  it('refuses to run anywhere but Windows', async () => {
    const fx = fixture()
    const sys = fakeSystem(fx)
    sys.allowOtherPlatforms = false
    const io = fakeIO()
    assert.equal(await run(fx, sys, io), 1)
    assert.match(io.out, /只在 Windows 上用/)
  })

  it('small pieces', () => {
    assert.deepEqual(parseVersion('v22.18.0\n'), [22, 18, 0])
    assert.equal(parseVersion('nope'), null)
    assert.ok(versionAtLeast([22, 18, 0], [22, 18, 0]))
    assert.ok(versionAtLeast([24, 0, 0], [22, 18, 0]))
    assert.ok(!versionAtLeast([22, 17, 9], [22, 18, 0]))
    assert.ok(!versionAtLeast(null, [22, 18, 0]))

    const on = '    ProxyEnable    REG_DWORD    0x1'
    assert.equal(parseWindowsProxy(on, '    ProxyServer    REG_SZ    127.0.0.1:7890'), '127.0.0.1:7890')
    assert.equal(parseWindowsProxy(on, '    ProxyServer    REG_SZ    http=127.0.0.1:8080;https=127.0.0.1:8443;socks=127.0.0.1:1080'), '127.0.0.1:8443')
    assert.equal(parseWindowsProxy(on, '    ProxyServer    REG_SZ    socks=127.0.0.1:1080'), null)
    assert.equal(parseWindowsProxy('    ProxyEnable    REG_DWORD    0x0', '    ProxyServer    REG_SZ    127.0.0.1:7890'), null)

    assert.equal(defaultWorkDir('D:\\work\\cc-haha-skin', 'win32'), 'D:\\cc-haha-try')
    assert.deepEqual(parseArgs(['--mirror', '--dir', 'D:\\x']), { dir: 'D:\\x', from: null, mirror: true, rebuild: false, skipChecks: false, open: true, help: false })
    assert.throws(() => parseArgs(['--dir']), /文件夹路径/)
    assert.throws(() => parseArgs(['--what']), /不认识/)
    assert.match(checklistText({ sandbox: 'S', packs: 'P', work: 'W' }), /official-dawn\.zip/)
  })

  it('the broken test pack really is a zip whose manifest does not match its files', () => {
    const dir = tmp()
    const file = path.join(dir, 'broken.zip')
    fs.writeFileSync(file, brokenPack())
    const listed = spawnSync('unzip', ['-Z1', file], { encoding: 'utf8' })
    if (listed.error) return // no unzip on this machine; the reader test below still covers it
    assert.deepEqual(listed.stdout.trim().split('\n'), ['manifest.json', 'theme.json'])
    const theme = spawnSync('unzip', ['-p', file, 'theme.json']).stdout
    const manifest = JSON.parse(spawnSync('unzip', ['-p', file, 'manifest.json'], { encoding: 'utf8' }).stdout)
    assert.notEqual(manifest.files[0].sha256, sha256(theme))
  })

  it('package-dir.cjs asks electron-builder for an unpacked Windows x64 folder with exe stamping off, as a real boolean', () => {
    const desktop = tmp()
    const eb = path.join(desktop, 'node_modules', 'electron-builder')
    fs.mkdirSync(eb, { recursive: true })
    fs.writeFileSync(path.join(eb, 'package.json'), JSON.stringify({ name: 'electron-builder', main: 'out/index.js' }))
    fs.mkdirSync(path.join(eb, 'out'))
    fs.writeFileSync(path.join(eb, 'out', 'index.js'), `
      const fs = require('node:fs')
      exports.Arch = { x64: 1 }
      exports.Platform = { WINDOWS: { createTarget: (type, arch) => ({ platform: 'win', type, arch }) } }
      exports.build = async options => { fs.writeFileSync('seen.json', JSON.stringify(options)); return ['win-unpacked'] }
    `)
    const script = path.join(import.meta.dirname, '..', 'try-cc-haha', 'package-dir.cjs')
    const r = spawnSync(process.execPath, [script], { cwd: desktop, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    const seen = JSON.parse(fs.readFileSync(path.join(desktop, 'seen.json'), 'utf8'))
    assert.deepEqual(seen.targets, { platform: 'win', type: 'dir', arch: 1 })
    assert.equal(seen.publish, 'never')
    assert.strictEqual(seen.config.win.signAndEditExecutable, false)
    assert.equal(seen.projectDir, desktop)
  })
})
