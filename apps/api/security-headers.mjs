// Security headers for every page of the site, wherever it is served from:
// scripts/serve.mjs, the Node server (apps/api/node/server.mjs) and, through
// dist/site/_headers, Cloudflare. No inline scripts and nothing from other
// sites except the configured login providers' avatars; fonts are self-hosted.
export const SECURITY_HEADERS = {
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https://avatars.githubusercontent.com https://googleusercontent.com https://*.googleusercontent.com https://pbs.twimg.com",
    "connect-src 'self' data: blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
}

export const HSTS_HEADER = 'max-age=31536000; includeSubDomains'

/** The same headers in Cloudflare's _headers file format (served over HTTPS), plus version-skew-safe media/font caching. */
export function headersFile() {
  const globalHeaders = '/*\n' + Object.entries({
    ...SECURITY_HEADERS,
    'strict-transport-security': HSTS_HEADER,
  }).map(([k, v]) => `  ${k}: ${v}`).join('\n')
  // Only cache static binary media & font folders long-term. Unhashed HTML, JS, CSS,
  // catalog.json and downloads/manifest.json stay on Cloudflare Assets' default
  // `max-age=0, must-revalidate` (ETag 304) so deployments never cause HTML/JS skew.
  const cacheRules = [
    ['/media/*', 'public, max-age=86400, stale-while-revalidate=604800'],
    ['/assets/fonts/*', 'public, max-age=604800, stale-while-revalidate=2592000'],
    ['/assets/gallery/*', 'public, max-age=86400, stale-while-revalidate=604800'],
    ['/assets/thumbs/*', 'public, max-age=86400, stale-while-revalidate=604800'],
  ].map(([path, cc]) => `${path}\n  cache-control: ${cc}`).join('\n\n')
  return `${globalHeaders}\n\n${cacheRules}\n`
}
