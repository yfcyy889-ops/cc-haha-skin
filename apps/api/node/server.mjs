// The site and the API on one Node server (one origin, so the login cookie
// just works). Used for local development (npm run dev) and for running on
// your own server (a VPS); see apps/api/README.md.
//
//   node apps/api/node/server.mjs --dev           local: development login, data in .data/dev
//   node apps/api/node/server.mjs --config x.json  a server: settings from a file (see server.example.json)
//
// Settings can also come from environment variables: PORT, HOST, DATA_DIR,
// SITE_DIR, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GOOGLE_CLIENT_ID,
// GOOGLE_CLIENT_SECRET, X_CLIENT_ID, X_CLIENT_SECRET, ADMIN_LOGINS, SECRET,
// PUBLIC_ORIGIN, TRUST_PROXY.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// node:sqlite still prints an "experimental" warning once; keep every other warning.
process.removeAllListeners('warning')
process.on('warning', w => { if (w.name !== 'ExperimentalWarning') console.warn(w) })

const { createApp, MAX_UPLOAD_BYTES } = await import('../src/app.ts')
const { parseAiImageConfig } = await import('../src/ai-generate.ts')
const { openSqlite, fileBlobs } = await import('./storage.mjs')
const { SECURITY_HEADERS } = await import('../security-headers.mjs')

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')


const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg', '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8',
  '.exe': 'application/vnd.microsoft.portable-executable', '.ico': 'image/x-icon', '.sha256': 'text/plain; charset=utf-8',
}

export function isLoopbackAddress(addr) {
  const ip = String(addr ?? '').trim().toLowerCase()
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
}

/**
 * Extract the real client IP: only trust X-Forwarded-For when `trustProxy` is enabled
 * AND the immediate TCP peer is loopback/trusted, reading the rightmost hop appended by the proxy.
 */
export function extractClientIp(remoteAddress, forwardedFor, trustProxy) {
  if (trustProxy && isLoopbackAddress(remoteAddress)) {
    const hops = String(forwardedFor ?? '').split(',').map(s => s.trim()).filter(Boolean)
    if (hops.length) return hops[hops.length - 1]
  }
  return remoteAddress
}

export function readSettings(argv = process.argv.slice(2), env = process.env) {
  const flag = name => argv.includes(name)
  const value = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const file = value('--config') ? JSON.parse(readFileSync(resolve(value('--config')), 'utf8')) : {}
  const pick = (key, envKey, fallback) => file[key] ?? env[envKey] ?? fallback
  const dev = flag('--dev')
  const s = {
    dev,
    port: Number(value('--port') ?? pick('port', 'PORT', 5175)),
    host: pick('host', 'HOST', '127.0.0.1'),
    dataDir: resolve(root, value('--data') ?? pick('dataDir', 'DATA_DIR', dev ? '.data/dev' : '.data/site')),
    siteDir: resolve(root, pick('siteDir', 'SITE_DIR', 'dist/site')),
    githubClientId: pick('githubClientId', 'GITHUB_CLIENT_ID', undefined) || undefined,
    githubClientSecret: pick('githubClientSecret', 'GITHUB_CLIENT_SECRET', undefined) || undefined,
    googleClientId: pick('googleClientId', 'GOOGLE_CLIENT_ID', undefined) || undefined,
    googleClientSecret: pick('googleClientSecret', 'GOOGLE_CLIENT_SECRET', undefined) || undefined,
    xClientId: pick('xClientId', 'X_CLIENT_ID', undefined) || undefined,
    xClientSecret: pick('xClientSecret', 'X_CLIENT_SECRET', undefined) || undefined,
    firebaseApiKey: pick('firebaseApiKey', 'FIREBASE_API_KEY', undefined) || undefined,
    firebaseProjectId: pick('firebaseProjectId', 'FIREBASE_PROJECT_ID', undefined) || undefined,
    adminLogins: String(pick('adminLogins', 'ADMIN_LOGINS', dev ? 'dev-admin' : '')).split(/[,\s]+/).filter(Boolean),
    publicOrigin: pick('publicOrigin', 'PUBLIC_ORIGIN', undefined) || undefined,
    trustProxy: String(pick('trustProxy', 'TRUST_PROXY', '')) === 'true' || String(pick('trustProxy', 'TRUST_PROXY', '')) === '1',
    secret: pick('secret', 'SECRET', undefined),
    aiImage: parseAiImageConfig({
      provider: pick('aiImageProvider', 'AI_IMAGE_PROVIDER', undefined),
      apiKey: pick('aiImageApiKey', 'AI_IMAGE_API_KEY', undefined),
      baseUrl: pick('aiImageBaseUrl', 'AI_IMAGE_BASE_URL', undefined),
      model: pick('aiImageModel', 'AI_IMAGE_MODEL', undefined),
      dailyLimitPerUser: pick('aiImageDailyUserLimit', 'AI_IMAGE_DAILY_USER_LIMIT', undefined),
      dailyLimitGlobal: pick('aiImageDailyGlobalLimit', 'AI_IMAGE_DAILY_GLOBAL_LIMIT', undefined),
      adminOnly: pick('aiImageAdminOnly', 'AI_IMAGE_ADMIN_ONLY', undefined),
      imageHostAllowlist: pick('aiImageAllowedHosts', 'AI_IMAGE_ALLOWED_HOSTS', undefined),
    }, { allowLocalHttp: dev }),
  }
  if (Array.isArray(file.adminLogins)) s.adminLogins = file.adminLogins
  return s
}

/** Start the server. Returns { server, url, close }. */
export async function start(settings) {
  mkdirSync(settings.dataDir, { recursive: true })
  let secret = settings.secret
  if (!secret) {
    // A random secret kept next to the data, so download counts survive restarts.
    const secretFile = join(settings.dataDir, 'secret.txt')
    if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString('hex'), { mode: 0o600 })
    secret = readFileSync(secretFile, 'utf8').trim()
  }
  if (!settings.dev && (typeof secret !== 'string' || secret.trim().length < 32)) {
    throw new Error('SECRET must be at least 32 characters in non-dev mode.')
  }
  const db = openSqlite(join(settings.dataDir, 'site.db'))
  const app = createApp({
    db,
    blobs: fileBlobs(join(settings.dataDir, 'files')),
    config: {
      githubClientId: settings.githubClientId, githubClientSecret: settings.githubClientSecret,
      googleClientId: settings.googleClientId, googleClientSecret: settings.googleClientSecret,
      xClientId: settings.xClientId, xClientSecret: settings.xClientSecret,
      firebaseApiKey: settings.firebaseApiKey, firebaseProjectId: settings.firebaseProjectId,
      adminLogins: settings.adminLogins, devLogin: !!settings.dev, secret, publicOrigin: settings.publicOrigin,
      aiImage: settings.aiImage, allowLocalAiHttp: !!settings.dev,
    },
  })
  const siteRoot = settings.siteDir

  const server = createServer(async (req, res) => {
    try {
      const rawUrl = req.url ?? '/'
      if (!rawUrl.startsWith('/') || rawUrl.startsWith('//')) {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Bad request')
        return
      }
      const peerAddr = req.socket.remoteAddress
      const peerIsLoopback = isLoopbackAddress(peerAddr)
      const proto = settings.trustProxy && peerIsLoopback && req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
      const host = req.headers.host ?? `${settings.host}:${settings.port}`
      const url = new URL(rawUrl, `${proto}://${host}`)
      if (url.pathname.startsWith('/api/')) {
        let body
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          const chunks = []
          let size = 0
          const bodyLimit = url.pathname.startsWith('/api/auth/email/') ? 4096 : MAX_UPLOAD_BYTES + 1024 * 1024
          for await (const c of req) {
            size += c.length
            if (size > bodyLimit) {
              res.writeHead(413, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS }).end('{"error":"too-large","message":"请求太大。"}')
              return
            }
            chunks.push(c)
          }
          body = Buffer.concat(chunks)
        }
        const headers = new Headers()
        for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
        const clientIp = extractClientIp(peerAddr, req.headers['x-forwarded-for'], settings.trustProxy)
        const localPeer = peerIsLoopback && (!settings.trustProxy || isLoopbackAddress(clientIp))
        const response = await app.fetch(new Request(url, { method: req.method, headers, body }), { clientIp, localPeer })
        const out = {}
        response.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v })
        const cookies = response.headers.getSetCookie()
        if (cookies.length) out['set-cookie'] = cookies
        res.writeHead(response.status, out)
        res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()))
        return
      }
      // static site
      let decodedPath
      try { decodedPath = decodeURIComponent(url.pathname) } catch {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Bad request')
        return
      }
      let file = normalize(join(siteRoot, decodedPath))
      if (file !== siteRoot && !file.startsWith(siteRoot + sep)) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Forbidden')
        return
      }
      try {
        if ((await stat(file)).isDirectory()) file = join(file, 'index.html')
        const body = await readFile(file)
        res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', ...SECURITY_HEADERS }).end(req.method === 'HEAD' ? undefined : body)
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Not found')
      }
    } catch (e) {
      console.error(e)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Internal server error')
    }
  })
  await new Promise(r => server.listen(settings.port, settings.host, r))
  const url = `http://${settings.host === '0.0.0.0' ? '127.0.0.1' : settings.host}:${server.address().port}/`
  return { server, url, close: () => new Promise(r => server.close(() => { db.close(); r() })) }
}

// Started directly (not imported by the checks)? Windows paths may differ in drive-letter case.
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const settings = readSettings()
  if (!existsSync(join(settings.siteDir, 'index.html'))) {
    console.error(`找不到网站文件 ${settings.siteDir}。先运行 npm run build。`)
    process.exit(1)
  }
  const { url } = await start(settings)
  console.log(`site:   ${url}`)
  console.log(`studio: ${url}studio/`)
  console.log(`data:   ${settings.dataDir}`)
  if (settings.dev) console.log('开发模式：可以用“开发模式登录”，名字填 admin 就是审核员（dev-admin）。只在本机有效。')
  if (!settings.githubClientId) console.log('没有配置 GitHub 登录（GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET），登录框里不会有“用 GitHub 登录”。')
}
