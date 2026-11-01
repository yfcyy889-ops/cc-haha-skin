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
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
}

/** The same headers in Cloudflare's _headers file format. */
export function headersFile() {
  return '/*\n' + Object.entries(SECURITY_HEADERS).map(([k, v]) => `  ${k}: ${v}`).join('\n') + '\n'
}
