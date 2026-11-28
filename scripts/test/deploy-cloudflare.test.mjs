// Tests for scripts/deploy-cloudflare.mjs. Cloudflare, wrangler, npm, GitHub
// and the live site are simulated: wrangler answers in the formats and with the
// error codes of the pinned version's source, and the "edge" serves the
// security headers, /api/health and GitHub login the way the Worker would.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MARKER, NAMES, NPM_MIRROR, PIN, R2_NOT_ENABLED, compatibilityDate, consoleIO, findJson, githubVerdict, main,
  normalizeOrigin, npmCommand, parseArgs, parseR2Buckets, parseWindowsProxy, pickWorkersDev, readHandWrittenToml, realSystem,
  renderToml, validLogin,
} from '../deploy-cloudflare.mjs'
import { SECURITY_HEADERS } from '../../apps/api/security-headers.mjs'
import { workerConfig } from '../../apps/api/worker/worker.ts'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const temps = []
afterEach(() => { for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-cf-')); temps.push(d); return d }

const APP = { id: 'Ov23liAbCdEfGhIjKlMn', secret: '0123456789abcdef0123456789abcdef01234567' }
const WORKERS_DEV = `https://${NAMES.worker}.me.workers.dev`

/** A stand-in for this repository: only what the script reads. */
function fixture() {
  const root = tmp()
  const repo = path.join(root, 'cc-haha-skin')
  fs.mkdirSync(path.join(repo, 'apps', 'api'), { recursive: true })
  for (const f of ['security-headers.mjs', 'wrangler.example.toml']) {
    fs.copyFileSync(path.join(REPO, 'apps', 'api', f), path.join(repo, 'apps', 'api', f))
  }
  return { root, repo, tmpdir: path.join(root, 'tmp') }
}

/** The Cloudflare account, GitHub and the network, simulated. */
function world(over = {}) {
  return {
    loggedIn: false,
    email: 'me@example.com',
    accounts: [{ name: 'Me', id: 'acc1' }],
    nextAccounts: null, // accounts after logging out and in again
    r2Enabled: true,
    buckets: [],
    dbs: [],
    worker: null,
    secrets: {},
    githubUsers: ['me-on-github', 'yfcyy889-ops'],
    app: { ...APP, callback: null },
    deployFails: null,
    npmFailsWithoutMirror: false,
    offlineChecks: 0, // how many requests to the new site fail before it answers
    githubLag: 0, // how many health answers still say github: false after the secrets are uploaded
    headersOk: true,
    ...over,
  }
}

function fakeSystem(fx, w) {
  let clock = Date.parse('2026-10-22T08:00:00Z')
  const calls = []
  const opened = []
  const copied = []
  const fetches = []
  const publishes = []

  function wranglerAnswer(args, { env, input, cwd, interactive }) {
    const out = []
    const entries = []
    const fail = (message, code) => {
      entries.push({ type: 'command-failed', version: 1, code, message })
      return { code: 1, output: `✘ [ERROR] ${message}\n` }
    }
    const done = (output = out.join('\n')) => ({ code: 0, output })
    const key = args.join(' ')
    const result = (() => {
      if (key === 'whoami --json') {
        if (!w.loggedIn) return { code: 1, output: '{"loggedIn":false}\n' }
        return done(`${JSON.stringify({ loggedIn: true, authType: 'OAuth Token', email: w.email, accounts: w.accounts, tokenPermissions: [] }, null, 2)}\n`)
      }
      if (key === 'login') {
        assert.ok(interactive, 'login runs in the console')
        if (w.nextAccounts && w.loggedOut) w.accounts = w.nextAccounts
        w.loggedIn = true
        return done()
      }
      if (key === 'logout') {
        w.loggedIn = false
        w.loggedOut = true
        return done('Successfully logged out.')
      }
      if (!w.loggedIn) return fail('You are not authenticated.', undefined)
      const accountId = env.CLOUDFLARE_ACCOUNT_ID ?? (w.accounts.length === 1 ? w.accounts[0].id : null)
      if (!accountId) return fail('More than one account available but unable to select one in non-interactive mode.', undefined)
      if (key === 'r2 bucket list') {
        if (!w.r2Enabled) return fail(`A request to the Cloudflare API (/accounts/${accountId}/r2/buckets) failed.`, R2_NOT_ENABLED)
        return done(['Listing buckets...', ...w.buckets.map(n => `name:           ${n}\ncreation_date:  2026-10-01T00:00:00.000Z\n`)].join('\n'))
      }
      if (args[0] === 'r2' && args[2] === 'create') {
        if (!w.r2Enabled) return fail(`A request to the Cloudflare API (/accounts/${accountId}/r2/buckets) failed.`, R2_NOT_ENABLED)
        w.buckets.push(args[3])
        return done(`Creating bucket '${args[3]}'...\n✅ Created bucket '${args[3]}' with default storage class of Standard.`)
      }
      if (key === 'd1 list --json') return done(JSON.stringify(w.dbs, null, 2))
      if (args[0] === 'd1' && args[1] === 'create') {
        w.dbs.push({ uuid: `d1-${w.dbs.length + 1}`, name: args[2], created_at: '2026-10-22T08:00:00Z', version: 'production', num_tables: 0, file_size: 0 })
        return done(`✅ Successfully created DB '${args[2]}' in region WEUR`)
      }
      if (args[0] === 'secret' && args[1] === 'list') {
        if (!w.worker) return fail(`Worker "${NAMES.worker}" not found.`, undefined)
        return done(JSON.stringify(Object.keys(w.secrets).map(name => ({ name, type: 'secret_text' })), null, '  '))
      }
      if (args[0] === 'secret' && args[1] === 'bulk') {
        assert.ok(input, 'secrets come through standard input')
        const values = JSON.parse(input)
        Object.assign(w.secrets, values)
        return done(`🌀 Processing the secrets for the Worker "${NAMES.worker}"\n${Object.keys(values).map(k => `✨ Successfully created secret for key: ${k}`).join('\n')}`)
      }
      if (key === 'deploy') {
        assert.ok(interactive, 'deploy runs in the console')
        const toml = fs.readFileSync(path.join(cwd, 'wrangler.toml'), 'utf8')
        const get = k => new RegExp(`^${k} = "([^"]*)"`, 'm').exec(toml)?.[1]
        assert.equal(get('account_id'), accountId)
        assert.ok(w.dbs.some(d => d.uuid === get('database_id')), 'database_id points at the database')
        assert.ok(w.buckets.includes(get('bucket_name')), 'bucket exists')
        if (w.deployFails) return fail(w.deployFails, 10021)
        const custom = /pattern = "([^"]+)", custom_domain = true/.exec(toml)?.[1] ?? null
        w.worker = { admins: get('ADMIN_LOGINS'), origin: get('PUBLIC_ORIGIN') ?? null, custom, toml }
        publishes.push({ origin: w.worker.origin, secretNames: Object.keys(w.secrets) })
        entries.push({ type: 'deploy', version: 1, worker_name: NAMES.worker, worker_tag: 't', version_id: 'v', targets: [WORKERS_DEV, ...(custom ? [`${custom} (custom domain)`] : [])] })
        return done()
      }
      throw new Error(`wrangler ${key}: not simulated`)
    })()
    if (env.WRANGLER_OUTPUT_FILE_PATH) {
      for (const e of entries) fs.appendFileSync(env.WRANGLER_OUTPUT_FILE_PATH, `${JSON.stringify(e)}\n`)
    }
    return result
  }

  function answer(cmd, args, opts, interactive) {
    calls.push({ cmd, args, cwd: opts.cwd, env: { ...opts.env }, input: opts.input ?? null, interactive })
    if (args[0]?.endsWith(path.join('wrangler', 'bin', 'wrangler.js'))) {
      return wranglerAnswer(args.slice(1), { ...opts, interactive })
    }
    if (args[0]?.endsWith('npm-cli.js')) {
      assert.equal(args[1], 'install')
      assert.ok(args.includes(`wrangler@${PIN.wrangler}`))
      if (w.npmFailsWithoutMirror && !args.includes(`--registry=${NPM_MIRROR}`)) return { code: 1, output: 'npm error network ETIMEDOUT' }
      const pkg = path.join(opts.cwd, 'node_modules', 'wrangler')
      fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true })
      fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'wrangler', version: PIN.wrangler }))
      return { code: 0, output: 'added 60 packages' }
    }
    if (args[0]?.endsWith('build-site.mjs')) {
      fs.mkdirSync(path.join(fx.repo, 'dist', 'site'), { recursive: true })
      fs.writeFileSync(path.join(fx.repo, 'dist', 'site', 'index.html'), '<!doctype html>')
      return { code: 0, output: 'site → dist/site' }
    }
    throw new Error(`${cmd} ${args.join(' ')}: not simulated`)
  }

  async function edge(url, init) {
    const u = new URL(url)
    if (u.hostname === 'api.github.com') {
      const name = decodeURIComponent(u.pathname.split('/').pop())
      const found = w.githubUsers.find(n => n.toLowerCase() === name.toLowerCase())
      return found ? Response.json({ login: found, id: 1 }) : Response.json({ message: 'Not Found' }, { status: 404 })
    }
    if (u.href === 'https://github.com/login/oauth/access_token') {
      const b = JSON.parse(init.body)
      if (b.client_id !== w.app.id || b.client_secret !== w.app.secret) return Response.json({ error: 'incorrect_client_credentials' })
      if (w.app.callback && b.redirect_uri !== w.app.callback) return Response.json({ error: 'redirect_uri_mismatch' })
      return Response.json({ error: 'bad_verification_code' })
    }
    const site = w.worker && (u.origin === WORKERS_DEV || (w.worker.custom && u.hostname === w.worker.custom))
    if (!site || w.offlineChecks > 0) {
      if (w.offlineChecks > 0) w.offlineChecks--
      throw new TypeError('fetch failed')
    }
    const origin = w.worker.origin ?? u.origin
    if (u.pathname === '/api/health') {
      if (!w.secrets.SECRET) return new Response('SECRET is not set. Run: npx wrangler secret put SECRET', { status: 500 })
      try {
        workerConfig({ ...w.secrets, PUBLIC_ORIGIN: w.worker.origin ?? undefined, ADMIN_LOGINS: w.worker.admins })
      } catch {
        return new Response('Worker configuration is invalid.', { status: 500 })
      }
      let github = !!(w.secrets.GITHUB_CLIENT_ID && w.secrets.GITHUB_CLIENT_SECRET)
      if (github && w.githubLag > 0) { w.githubLag--; github = false } // new secrets still on their way
      return Response.json({ ok: true, api: 1, github, devLogin: false, limits: {} })
    }
    if (u.pathname === '/api/themes') return Response.json({ themes: [], more: false })
    if (u.pathname === '/api/auth/github') {
      if (!w.secrets.GITHUB_CLIENT_ID) return Response.json({ error: 'github-not-configured' }, { status: 404 })
      const t = new URL('https://github.com/login/oauth/authorize')
      t.searchParams.set('client_id', w.secrets.GITHUB_CLIENT_ID)
      t.searchParams.set('redirect_uri', `${origin}/api/auth/github/callback`)
      t.searchParams.set('state', 's')
      return new Response(null, { status: 302, headers: { location: t.href } })
    }
    if (u.pathname === '/') {
      const headers = { ...SECURITY_HEADERS, 'content-type': 'text/html' }
      if (!w.headersOk) delete headers['x-frame-options']
      return new Response('<!doctype html>', { headers })
    }
    return new Response('not found', { status: 404 })
  }

  return {
    platform: 'linux',
    env: { PATH: process.env.PATH, HOME: fx.root, npm_execpath: '/fake/npm/bin/npm-cli.js' },
    execPath: '/fake/node',
    nodeVersion: 'v22.22.0',
    tmpdir: fx.tmpdir,
    now: () => clock,
    sleep: async ms => { clock += ms },
    randomBytes: n => Buffer.alloc(n, 7),
    exists: () => false,
    fetch: async (url, init = {}) => { fetches.push({ url: String(url), init }); return edge(String(url), init) },
    run: async (cmd, args, opts = {}) => answer(cmd, args, opts, false),
    runInteractive: async (cmd, args, opts = {}) => ({ code: answer(cmd, args, opts, true).code }),
    openUrl: async url => { opened.push(url) },
    copy: async text => { copied.push(text); return true },
    calls,
    opened,
    copied,
    fetches,
    publishes,
    wrangler: (...prefix) => calls.filter(c => c.args[0]?.endsWith('wrangler.js') && prefix.every((p, i) => c.args[i + 1] === p)),
  }
}

/** The console, scripted. Every question must have an answer ready (a function can change the world first). */
function fakeIO(answers = [], secrets = []) {
  let out = ''
  const asked = []
  const take = (list, q) => {
    if (!list.length) throw new Error(`unexpected question: ${q}\n--- output so far ---\n${out}`)
    const a = list.shift()
    return typeof a === 'function' ? a() : a
  }
  return {
    write: t => { out += t },
    async ask(q, fallback = '') { asked.push(q); out += `${q}\n`; const a = take(answers, q); return a.trim() || fallback },
    async askSecret(q) { asked.push(q); out += `${q}\n`; return take(secrets, q) },
    release() {},
    get out() { return out },
    asked,
    left: () => answers.length + secrets.length,
  }
}

const run = (fx, sys, io, argv = []) => main(argv, { sys, io, repoRoot: fx.repo })
const settingsOf = fx => JSON.parse(fs.readFileSync(path.join(fx.repo, '.deploy', 'cloudflare.json'), 'utf8'))
const tomlOf = fx => fs.readFileSync(path.join(fx.repo, 'wrangler.toml'), 'utf8')

/** Every file under a folder, as text. */
function allText(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (e.isFile()) out.push([path.join(e.parentPath ?? e.path, e.name), fs.readFileSync(path.join(e.parentPath ?? e.path, e.name), 'utf8')])
  }
  return out
}

/** A finished first deploy with GitHub login set up. */
async function deployed(over = {}) {
  const fx = fixture()
  const w = world({ ...over })
  const sys = fakeSystem(fx, w)
  const io = fakeIO(['y', 'me-on-github', 'y', APP.id], [APP.secret])
  assert.equal(await run(fx, sys, io), 0, io.out)
  return { fx, w, sys }
}

describe('deploy-cloudflare', () => {
  it('first run: logs in, then stops at R2 until it is switched on', async () => {
    const fx = fixture()
    const w = world({ r2Enabled: false })
    const sys = fakeSystem(fx, w)
    const io = fakeIO(['y', 'q'])
    assert.equal(await run(fx, sys, io), 2, io.out)
    assert.equal(sys.wrangler('login').length, 1)
    assert.ok(sys.wrangler('login')[0].interactive)
    assert.match(io.out, /还没开通 R2/)
    assert.ok(sys.opened.includes('https://dash.cloudflare.com/acc1/r2/overview'))
    assert.match(io.out, /R2 开通后再运行一次/)
    assert.equal(settingsOf(fx).accountId, 'acc1')
    assert.ok(!fs.existsSync(path.join(fx.repo, 'wrangler.toml')), 'nothing written before the resources exist')
    // wrangler is ours, not global, and does not report usage
    const npm = sys.calls.find(c => c.args[0].endsWith('npm-cli.js'))
    assert.equal(npm.cwd, path.join(fx.repo, '.deploy', 'wrangler'))
    for (const c of sys.wrangler()) assert.equal(c.env.WRANGLER_SEND_METRICS, 'false')
    // account-level commands run outside the repository
    assert.equal(sys.wrangler('r2', 'bucket', 'list')[0].cwd, path.join(fx.tmpdir, 'cc-haha-skin-deploy'))
  })

  it('then the whole first deploy: R2, D1, settings, build, publish, SECRET, GitHub login, checks — secrets never land in a file or on screen', async () => {
    const fx = fixture()
    const w = world({ r2Enabled: false })
    const sys = fakeSystem(fx, w)
    assert.equal(await run(fx, sys, fakeIO(['y', 'q'])), 2)

    w.r2Enabled = true
    w.offlineChecks = 3
    const wrongSecret = 'ffffffffffffffffffffffffffffffffffffffff'
    const io = fakeIO(
      ['nobody-at-all', 'me-on-github', 'y', APP.id, APP.id],
      [wrongSecret, APP.secret],
    )
    assert.equal(await run(fx, sys, io), 0, io.out)
    assert.equal(io.left(), 0)
    assert.equal(sys.wrangler('login').length, 1, 'still logged in from the first run')
    assert.deepEqual(w.buckets, [NAMES.r2])
    assert.equal(w.dbs.length, 1)

    const toml = tomlOf(fx)
    assert.ok(toml.startsWith(MARKER))
    assert.match(toml, /^account_id = "acc1"$/m)
    assert.match(toml, new RegExp(`^database_id = "${w.dbs[0].uuid}"$`, 'm'))
    assert.match(toml, /^ADMIN_LOGINS = "me-on-github"$/m)
    assert.match(toml, /^workers_dev = true$/m)
    assert.equal(w.worker.origin, WORKERS_DEV)
    assert.match(toml, new RegExp(`^PUBLIC_ORIGIN = "${WORKERS_DEV}"$`, 'm'))
    assert.doesNotMatch(toml, /routes/)
    assert.match(io.out, /GitHub 上没有叫 nobody-at-all 的用户/)

    // publishing gets the console (for wrangler's workers.dev question); the rest is quiet
    assert.equal(sys.wrangler('deploy').length, 2, 'first publish discovers the free host; the second configures its origin')
    assert.ok(sys.wrangler('deploy').every(c => c.interactive && c.cwd === fx.repo))
    assert.deepEqual(sys.publishes.map(p => p.origin), [null, WORKERS_DEV])
    assert.ok(sys.publishes.every(p => !p.secretNames.includes('GITHUB_CLIENT_SECRET')), 'PUBLIC_ORIGIN is published before OAuth credentials')
    assert.ok(sys.calls.indexOf(sys.wrangler('deploy')[1]) < sys.calls.indexOf(sys.wrangler('secret', 'bulk')[0]))

    // SECRET made once; GitHub app checked (one wrong secret), then uploaded
    assert.equal(w.secrets.SECRET, Buffer.alloc(48, 7).toString('base64url'))
    assert.equal(w.secrets.GITHUB_CLIENT_ID, APP.id)
    assert.equal(w.secrets.GITHUB_CLIENT_SECRET, APP.secret)
    assert.match(io.out, /Client ID 或 secret 不对/)
    assert.ok(sys.copied.includes(`${WORKERS_DEV}/api/auth/github/callback`))
    assert.ok(sys.opened.includes('https://github.com/settings/applications/new'))

    // the site waited for, then checked
    assert.match(io.out, /等网站上线/)
    for (const line of ['后端在线', '数据库可用', 'GitHub 登录指向你的 GitHub 应用', '首页和安全响应头']) assert.match(io.out, new RegExp(`✓ ${line}`))
    assert.match(io.out, new RegExp(`网站：${WORKERS_DEV}`))

    const s = settingsOf(fx)
    assert.equal(s.workersDev, WORKERS_DEV)
    assert.equal(s.origin, null, 'the free workers.dev host is not stored as an own domain')
    assert.deepEqual(s.admins, ['me-on-github'])

    // secrets went only through standard input
    for (const value of [w.secrets.SECRET, APP.secret, wrongSecret]) {
      assert.ok(!io.out.includes(value), 'not on screen')
      for (const c of sys.calls) assert.ok(!c.args.join(' ').includes(value), 'not on a command line')
      for (const [file, text] of [...allText(fx.repo), ...allText(fx.tmpdir)]) assert.ok(!text.includes(value), `not in ${file}`)
    }
    assert.equal(sys.wrangler('secret', 'bulk').length, 2)
    assert.ok(sys.wrangler('secret', 'bulk').every(c => c.input))
    assert.ok(sys.wrangler('secret', 'bulk').every(c => !Object.hasOwn(JSON.parse(c.input), 'PUBLIC_ORIGIN')))
  })

  it('running again only publishes: SECRET and GitHub login stay as they are', async () => {
    const { fx, w, sys } = await deployed()
    const secret = w.secrets.SECRET
    const before = sys.calls.length
    const io = fakeIO()
    assert.equal(await run(fx, sys, io), 0, io.out)
    const later = sys.calls.slice(before)
    assert.ok(!later.some(c => c.args[0].endsWith('npm-cli.js')), 'wrangler already there')
    assert.ok(!later.some(c => c.args.includes('create')), 'nothing created')
    assert.ok(!later.some(c => c.args.includes('bulk')), 'no secret uploaded')
    assert.equal(later.filter(c => c.args[1] === 'deploy').length, 1, 'a known host needs only one publish')
    assert.equal(w.worker.origin, WORKERS_DEV)
    assert.equal(w.secrets.SECRET, secret)
    assert.match(io.out, /SECRET 已有，不变/)
    assert.match(io.out, /GitHub 登录\n  已经设置过/)
  })

  it('upgrades an existing free-host site with OAuth without changing credentials or saved restrictions', async () => {
    const fx = fixture()
    const w = world({
      loggedIn: true, buckets: [NAMES.r2], dbs: [{ uuid: 'existing-db', name: NAMES.d1 }],
      worker: { origin: WORKERS_DEV, custom: null },
      secrets: { SECRET: 'existing-site-key-0123456789abcdef', GITHUB_CLIENT_ID: APP.id, GITHUB_CLIENT_SECRET: APP.secret },
    })
    fs.mkdirSync(path.join(fx.repo, '.deploy'), { recursive: true })
    const noAutoChanges = { secrets: true, account: true }
    fs.writeFileSync(path.join(fx.repo, '.deploy', 'cloudflare.json'), JSON.stringify({
      v: 1, accountId: 'acc1', admins: ['me-on-github'], origin: null, workersDev: WORKERS_DEV,
      deployedAt: '2026-10-22T08:00:00.000Z', noAutoChanges,
    }))
    const originalSecrets = { ...w.secrets }
    const sys = fakeSystem(fx, w), io = fakeIO()
    assert.equal(await run(fx, sys, io), 0, io.out)
    assert.equal(w.worker.origin, WORKERS_DEV)
    assert.equal(w.worker.custom, null)
    assert.equal(sys.wrangler('deploy').length, 1)
    assert.equal(sys.wrangler('secret', 'bulk').length, 0)
    assert.deepEqual(w.secrets, originalSecrets)
    assert.equal(settingsOf(fx).origin, null)
    assert.deepEqual(settingsOf(fx).noAutoChanges, noAutoChanges)
  })

  it('--check looks at the live site only, and says what is wrong', async () => {
    const { fx, w, sys } = await deployed()
    const before = sys.calls.length
    let io = fakeIO()
    assert.equal(await run(fx, sys, io, ['--check']), 0, io.out)
    assert.equal(sys.calls.length, before, 'no wrangler, no npm')
    assert.match(io.out, /网站一切正常/)

    w.headersOk = false
    io = fakeIO()
    assert.equal(await run(fx, sys, io, ['--check']), 1, io.out)
    assert.match(io.out, /✗ 首页 HTTP 200，缺少或不一样的响应头：x-frame-options/)

    w.headersOk = true
    delete w.secrets.SECRET
    io = fakeIO()
    assert.equal(await run(fx, sys, io, ['--check']), 1, io.out)
    assert.match(io.out, /✗ 后端没回应：HTTP 500/)
    assert.match(io.out, /SECRET 没设置上/)

    const fresh = fixture()
    io = fakeIO()
    assert.equal(await run(fresh, fakeSystem(fresh, world()), io, ['--check']), 1)
    assert.match(io.out, /还没有用这个脚本发布过/)
  })

  it('--origin and --admins: own domain, new reviewers, and a reminder to update the GitHub app', async () => {
    const { fx, w, sys } = await deployed()
    let io = fakeIO()
    assert.equal(await run(fx, sys, io, ['--origin', 'https://skins.example.com/', '--admins', 'YFCYY889-ops,me-on-github']), 0, io.out)
    let toml = tomlOf(fx)
    assert.match(toml, /^PUBLIC_ORIGIN = "https:\/\/skins\.example\.com"$/m)
    assert.match(toml, /^routes = \[\{ pattern = "skins\.example\.com", custom_domain = true \}\]$/m)
    assert.match(toml, /^ADMIN_LOGINS = "yfcyy889-ops,me-on-github"$/m, 'names as GitHub spells them')
    assert.match(io.out, /GitHub 应用里的两个网址也要改/)
    assert.match(io.out, /Authorization callback URL {2}https:\/\/skins\.example\.com\/api\/auth\/github\/callback/)
    assert.match(io.out, /网站：https:\/\/skins\.example\.com/)
    assert.equal(w.worker.custom, 'skins.example.com')

    io = fakeIO()
    assert.equal(await run(fx, sys, io), 0, io.out)
    assert.doesNotMatch(io.out, /两个网址也要改/, 'reminded once')

    io = fakeIO()
    assert.equal(await run(fx, sys, io, ['--origin', 'none']), 0, io.out)
    toml = tomlOf(fx)
    assert.equal(w.worker.origin, WORKERS_DEV)
    assert.match(toml, new RegExp(`^PUBLIC_ORIGIN = "${WORKERS_DEV}"$`, 'm'))
    assert.doesNotMatch(toml, /routes/)
    assert.equal(settingsOf(fx).origin, null)
    assert.match(io.out, new RegExp(`网站：${WORKERS_DEV}`))

    io = fakeIO()
    assert.equal(await run(fx, sys, io, ['--admins', 'no-such-person-here']), 1)
    assert.match(io.out, /GitHub 上没有叫 no-such-person-here/)
  })

  it('several accounts: asks which one, and every later command uses it', async () => {
    const fx = fixture()
    const w = world({ accounts: [{ name: 'Work', id: 'acc1' }, { name: 'Personal', id: 'acc2' }] })
    const sys = fakeSystem(fx, w)
    const io = fakeIO(['5', '2', 'y', 'me-on-github', 'n'])
    assert.equal(await run(fx, sys, io), 0, io.out)
    assert.match(io.out, /2\. Personal {2}\(acc2\)/)
    assert.match(io.out, /输入列表前面的编号/)
    assert.match(tomlOf(fx), /^account_id = "acc2"$/m)
    for (const c of sys.wrangler().filter(c => !['whoami', 'login'].includes(c.args[1]))) assert.equal(c.env.CLOUDFLARE_ACCOUNT_ID, 'acc2', c.args.join(' '))
    // GitHub login skipped: the site works, the check says so
    assert.match(io.out, /先跳过/)
    assert.match(io.out, /– GitHub 登录：没设置/)
    assert.equal(w.secrets.GITHUB_CLIENT_ID, undefined)
  })

  it('wrong Cloudflare account: logs out and in again', async () => {
    const fx = fixture()
    const w = world({ loggedIn: true, nextAccounts: [{ name: 'The right one', id: 'acc9' }], r2Enabled: false })
    const sys = fakeSystem(fx, w)
    const io = fakeIO(['n', 'y', 'q'])
    assert.equal(await run(fx, sys, io), 2, io.out)
    assert.equal(sys.wrangler('logout').length, 1)
    assert.equal(sys.wrangler('login').length, 1)
    assert.equal(settingsOf(fx).accountId, 'acc9')
  })

  it('reuses a bucket and database made by hand, and keeps the hand-written wrangler.toml', async () => {
    const fx = fixture()
    const w = world({ loggedIn: true, buckets: ['other', NAMES.r2], dbs: [{ uuid: 'hand-made', name: NAMES.d1 }] })
    const handWritten = fs.readFileSync(path.join(fx.repo, 'apps', 'api', 'wrangler.example.toml'), 'utf8')
      .replace('填你的GitHub用户名', 'me-on-github').replace('database_id = "填这里"', 'database_id = "hand-made"')
    fs.writeFileSync(path.join(fx.repo, 'wrangler.toml'), handWritten)
    const sys = fakeSystem(fx, w)
    const io = fakeIO(['y', '', 'n'])
    assert.equal(await run(fx, sys, io), 0, io.out)
    assert.ok(!sys.calls.some(c => c.args.includes('create')), 'nothing created')
    assert.match(io.out, /\[回车用 me-on-github\]/)
    assert.match(tomlOf(fx), /^database_id = "hand-made"$/m)
    assert.match(tomlOf(fx), /^ADMIN_LOGINS = "me-on-github"$/m)
    assert.equal(w.worker.origin, WORKERS_DEV, 'the discovered free host replaces the placeholder address')
    assert.equal(fs.readFileSync(path.join(fx.repo, '.deploy', 'wrangler.toml.before-script'), 'utf8'), handWritten)
  })

  it('a failed deploy stops with what wrangler said', async () => {
    const fx = fixture()
    const sys = fakeSystem(fx, world({ loggedIn: true, deployFails: 'Script startup exceeded CPU time limit.' }))
    const io = fakeIO(['y', 'me-on-github'])
    assert.equal(await run(fx, sys, io), 1, io.out)
    assert.match(io.out, /✗ 发布失败。\n {2}wrangler 说：Script startup exceeded CPU time limit\./)
    assert.equal(settingsOf(fx).deployedAt, undefined)
  })

  it('downloading wrangler falls back to the China mirror when asked', async () => {
    const fx = fixture()
    const sys = fakeSystem(fx, world({ npmFailsWithoutMirror: true, r2Enabled: false }))
    const io = fakeIO(['y', 'y', 'q'])
    assert.equal(await run(fx, sys, io), 2, io.out)
    const npm = sys.calls.filter(c => c.args[0].endsWith('npm-cli.js'))
    assert.equal(npm.length, 2)
    assert.ok(npm[1].args.includes(`--registry=${NPM_MIRROR}`))
  })

  it('--github: a wrong callback address is caught before anything is uploaded', async () => {
    const fx = fixture()
    const w = world({ loggedIn: true })
    const sys = fakeSystem(fx, w)
    assert.equal(await run(fx, sys, fakeIO(['y', 'me-on-github', 'n'])), 0)
    const callback = `${WORKERS_DEV}/api/auth/github/callback`
    w.app.callback = 'https://cc-haha-skin.me.workers.dev/callback'
    w.githubLag = 2
    const io = fakeIO([APP.id, () => { w.app.callback = callback; return '' }], [APP.secret])
    assert.equal(await run(fx, sys, io, ['--github']), 0, io.out)
    assert.match(io.out, /Authorization callback URL 不是 https:\/\/cc-haha-skin\.me\.workers\.dev\/api\/auth\/github\/callback/)
    assert.match(io.out, /✓ GitHub 确认/)
    assert.equal(w.secrets.GITHUB_CLIENT_SECRET, APP.secret)
    assert.match(io.out, /✓ GitHub 登录指向你的 GitHub 应用/, 'waited for the new secrets')
    assert.equal(w.githubLag, 0)
  })

  it('small pieces', () => {
    assert.deepEqual(parseArgs([]), { github: false, origin: undefined, admins: null, check: false, mirror: false, help: false })
    assert.equal(parseArgs(['--origin', 'none']).origin, null)
    assert.equal(parseArgs(['--origin', 'https://a.example.com']).origin, 'https://a.example.com')
    assert.deepEqual(parseArgs(['--admins', 'a-b，c d']).admins, ['a-b', 'c', 'd'])
    assert.throws(() => parseArgs(['--origin', 'http://a.example.com']), /https/)
    assert.throws(() => parseArgs(['--origin', 'https://a.example.com/site']), /不要带路径/)
    assert.throws(() => parseArgs(['--admins', '-bad']), /不像 GitHub 用户名/)
    assert.throws(() => parseArgs(['--admins']), /后面要跟/)
    assert.throws(() => parseArgs(['--deploy']), /不认识的选项/)
    assert.equal(normalizeOrigin('https://Skins.Example.com/'), 'https://skins.example.com')
    assert.ok(validLogin('yfcyy889-ops') && !validLogin('-x') && !validLogin('a'.repeat(40)) && !validLogin('a_b'))

    assert.deepEqual(findJson('▲ [WARNING] update available\n[\n  {"name": "x"}\n]\n'), [{ name: 'x' }])
    assert.deepEqual(findJson('noise {"no": 1}\n{"loggedIn":false}\ntrailer', v => 'loggedIn' in v), { loggedIn: false })
    assert.equal(findJson('nothing here'), null)
    assert.deepEqual(parseR2Buckets('Listing buckets...\n\x1b[37mname:\x1b[39m           \x1b[90mcc-haha-skin-packs\x1b[39m\ncreation_date:  2026\n\nname:           b2\n'), ['cc-haha-skin-packs', 'b2'])
    assert.equal(pickWorkersDev(['skins.example.com (custom domain)', 'https://cc-haha-skin.me.workers.dev']), 'https://cc-haha-skin.me.workers.dev')
    assert.equal(pickWorkersDev(undefined), null)
    assert.equal(githubVerdict(200, { error: 'bad_verification_code' }), 'ok')
    assert.equal(githubVerdict(200, { error: 'incorrect_client_credentials' }), 'credentials')
    assert.equal(githubVerdict(404, null), 'credentials')
    assert.equal(githubVerdict(200, { error: 'redirect_uri_mismatch' }), 'callback')
    assert.equal(githubVerdict(500, null), 'unknown')

    const example = fs.readFileSync(path.join(REPO, 'apps', 'api', 'wrangler.example.toml'), 'utf8')
    assert.deepEqual(readHandWrittenToml(example), { admins: [], origin: null }, 'placeholders are not values')
    assert.equal(compatibilityDate(example), /compatibility_date = "([^"]+)"/.exec(example)[1])
    const toml = renderToml({ accountId: 'a', d1Id: 'd', admins: ['x', 'y'], origin: 'https://cc-haha-skin.me.workers.dev', compatDate: '2026-10-01' })
    assert.match(toml, /^PUBLIC_ORIGIN = "https:\/\/cc-haha-skin\.me\.workers\.dev"$/m)
    assert.doesNotMatch(toml, /routes/, 'no custom domain for a workers.dev address')
    assert.ok(toml.indexOf('preview_urls') < toml.indexOf('[assets]'), 'top-level keys before tables')
    for (const k of ['SECRET =', 'GITHUB_CLIENT_SECRET =', 'GITHUB_CLIENT_ID =']) assert.ok(!toml.includes(k))

    assert.deepEqual(npmCommand({ env: { npm_execpath: '/x/npm-cli.js' }, execPath: '/n/node', platform: 'linux', exists: () => false }), { cmd: '/n/node', args: ['/x/npm-cli.js'] })
    assert.deepEqual(npmCommand({ env: {}, execPath: '/n/bin/node', platform: 'linux', exists: () => false }), { cmd: 'npm', args: [] })
    const near = path.join('/n', 'node_modules', 'npm', 'bin', 'npm-cli.js')
    assert.deepEqual(npmCommand({ env: {}, execPath: path.join('/n', 'node'), platform: 'win32', exists: p => p === near }), { cmd: path.join('/n', 'node'), args: [near] })

    assert.deepEqual(parseWindowsProxy('    ProxyEnable    REG_DWORD    0x0\r\n    ProxyServer    REG_SZ    127.0.0.1:7890\r\n'), {})
    assert.deepEqual(parseWindowsProxy('    ProxyEnable    REG_DWORD    0x1\r\n    ProxyServer    REG_SZ    127.0.0.1:7890\r\n'), { HTTP_PROXY: 'http://127.0.0.1:7890', HTTPS_PROXY: 'http://127.0.0.1:7890' })
    assert.deepEqual(parseWindowsProxy('    ProxyEnable    REG_DWORD    0x1\r\n    ProxyServer    REG_SZ    http=127.0.0.1:7890;https=127.0.0.1:7891\r\n'), { HTTP_PROXY: 'http://127.0.0.1:7890', HTTPS_PROXY: 'http://127.0.0.1:7891' })
  })

  it('the real console refuses to ask when there is no console', async () => {
    if (process.stdin.isTTY) return
    const io = consoleIO()
    await assert.rejects(io.ask('问题：'), /命令行窗口/)
    await assert.rejects(io.askSecret('secret：'), /命令行窗口/)
  })

  it('the real runner hands input to the command without logging it', async () => {
    const dir = tmp()
    const logFile = path.join(dir, 'log.txt')
    const secret = 'do-not-log-this-0123456789'
    const r = await realSystem().run(process.execPath, ['-e', 'let n=0;process.stdin.on("data",d=>n+=d.length).on("end",()=>console.log("got",n))'], { input: secret, logFile, env: process.env })
    assert.equal(r.code, 0)
    assert.match(r.output, new RegExp(`got ${secret.length}`))
    assert.ok(!fs.readFileSync(logFile, 'utf8').includes(secret))
  })

  it('deploy-cloudflare.cmd: plain ASCII with Windows line endings, starts this script', () => {
    const cmd = fs.readFileSync(path.join(REPO, 'deploy-cloudflare.cmd'))
    assert.ok([...cmd].every(b => b < 0x80), 'ASCII only, so cmd.exe reads it under any code page')
    const text = cmd.toString('latin1')
    assert.ok(!/(^|[^\r])\n/.test(text), 'CRLF line endings')
    assert.match(text, /scripts\\deploy-cloudflare\.mjs/)
    assert.match(text, /chcp 65001/)
  })
})
