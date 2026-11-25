// A tiny read-only static server for the built site (`npm run site`), no dependencies.
// Binds to 127.0.0.1 only and logs nothing.
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SECURITY_HEADERS } from '../apps/api/security-headers.mjs'

const root = resolve(join(dirname(fileURLToPath(import.meta.url)), '..', process.argv[2] ?? 'dist/site'))
const port = Number(process.env.PORT ?? 5175)
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.zip': 'application/zip',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.exe': 'application/vnd.microsoft.portable-executable', '.ico': 'image/x-icon', '.sha256': 'text/plain; charset=utf-8',
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  let file = normalize(join(root, decodeURIComponent(url.pathname)))
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html')
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store', ...SECURITY_HEADERS }).end(body)
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found')
  }
}).listen(port, '127.0.0.1', () => console.log(`site:   http://127.0.0.1:${port}/\nstudio: http://127.0.0.1:${port}/studio/`))
