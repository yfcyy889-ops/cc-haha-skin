// Optional real Workers-runtime regression. Uses the existing deployment toolchain,
// fake credentials and an outbound mock; no request reaches Google, Firebase or X.
// AUTH_WORKER_MODULE_ROOT may point at an existing .deploy/wrangler directory.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
import { writeFile } from 'node:fs/promises'
const root = resolve(import.meta.dirname, '..')
const load = createRequire(join(resolve(process.env.AUTH_WORKER_MODULE_ROOT || join(root, '.deploy/wrangler')), 'package.json'))
const { Miniflare, convertV4MiniflareOptions } = load('miniflare')
const { build } = load('esbuild')
const bundled = await build({ stdin: { resolveDir: root, loader: 'ts', contents: `
  import { exchangeAuthorizationCode } from './apps/api/src/auth-providers.ts'
  import { createFirebaseAuth } from './apps/api/src/firebase-auth.ts'
  export default { async fetch(request) {
    try {
      if (new URL(request.url).pathname.startsWith('/firebase')) {
        await createFirebaseAuth({ apiKey: 'fixture-key', projectId: 'skin-project' }).sendPasswordReset('fixture@example.test')
        return Response.json({ ok: true })
      }
      const profile = await exchangeAuthorizationCode('x', { xClientId: 'fixture-client', xClientSecret: 'fixture-secret' }, {
        code: 'fixture-code', callbackUrl: 'https://fixture.invalid/callback', codeVerifier: 'a'.repeat(43)
      }, { fetch, now: Date.now })
      return Response.json({ provider: profile.provider, subject: profile.subject })
    } catch (error) { return Response.json({ error: error.code || 'runtime-failed' }, { status: 502 }) }
  } }
` }, bundle: true, format: 'esm', platform: 'browser', write: false })
let scenario = '', calls = []
const options = { modules: true, compatibilityDate: '2026-10-01', port: 0, script: bundled.outputFiles[0].text,
  outboundService: request => {
    const url = new URL(request.url)
    calls.push(url.origin + url.pathname)
    if (url.hostname === 'api.x.com' && url.pathname === '/2/oauth2/token') return scenario === 'oauth-token-redirect'
      ? new Response('{}', { status: 307, headers: { location: 'https://untrusted.invalid/token' } })
      : Response.json({ access_token: 'fixture-access', token_type: 'bearer' })
    if (url.hostname === 'api.x.com' && url.pathname === '/2/users/me') return scenario === 'oauth-profile-redirect'
      ? new Response('{}', { status: 302, headers: { location: 'https://untrusted.invalid/profile' } })
      : Response.json({ data: { id: '12345', username: 'fixture_user' } })
    if (url.hostname === 'identitytoolkit.googleapis.com' && url.pathname === '/v1/accounts:sendOobCode') return scenario === 'firebase-redirect'
      ? new Response('{}', { status: 307, headers: { location: 'https://untrusted.invalid/mail' } })
      : Response.json({})
    throw new Error('Unexpected outbound request; all external network access is blocked.')
  },
}
const mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options)
const results = []
try {
  for (scenario of ['oauth-ok', 'oauth-token-redirect', 'oauth-profile-redirect', 'firebase-ok', 'firebase-redirect']) {
    calls = []
    const response = await mf.dispatchFetch('http://fixture.invalid/' + scenario)
    const body = await response.json()
    assert.equal(response.status, scenario.endsWith('-ok') ? 200 : 502, scenario + ' ' + JSON.stringify({ body, calls }))
    if (scenario === 'oauth-ok') assert.deepEqual(body, { provider: 'x', subject: '12345' })
    if (scenario === 'firebase-ok') assert.equal(body.ok, true)
    assert.equal(calls.length, scenario === 'oauth-ok' || scenario === 'oauth-profile-redirect' ? 2 : 1, scenario + ' outbound count')
    assert.ok(calls.every(url => !url.includes('untrusted.invalid')))
    results.push({ scenario, status: response.status, outboundCalls: calls.length })
    console.log('PASS ' + scenario)
  }
} finally { await mf.dispose() }
if (process.env.AUTH_WORKER_CHECK_OUT) await writeFile(process.env.AUTH_WORKER_CHECK_OUT, JSON.stringify({ checkedAt: new Date().toISOString(), realNetworkRequests: 0, results }, null, 2))
console.log('Passed 5 actual Workers-runtime auth checks; no real credentials or upstream traffic.')
