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

/** The same headers in Cloudflare's _headers file format (served over HTTPS). */
export function headersFile() {
  return '/*\n' + Object.entries({
    ...SECURITY_HEADERS,
    'strict-transport-security': HSTS_HEADER,
  }).map(([k, v]) => `  ${k}: ${v}`).join('\n') + '\n'
}
