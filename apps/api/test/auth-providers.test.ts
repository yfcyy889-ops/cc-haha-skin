import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildAuthorizationUrl, exchangeAuthorizationCode, verifyGoogleIdToken,
  type OAuthProvider, type OAuthProviderConfig,
} from '../src/auth-providers.ts'

const config: OAuthProviderConfig = {
  githubClientId: 'github+id&value', githubClientSecret: 'github-secret',
  googleClientId: 'google-client', googleClientSecret: 'google-secret',
  xClientId: 'x:client', xClientSecret: 'x+secret&value',
}
const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const callbackUrl = 'https://skin.example/api/auth/github/callback?part=a&b=1'
const now = () => 1_800_000_000_000
const request = { code: 'code+&=', callbackUrl, codeVerifier: verifier, nonce: 'nonce+&=' }
const json = (value: unknown, status = 200, headers?: HeadersInit) => new Response(JSON.stringify(value), { status, headers })
type Step = { url: string; reply: Response; check?: (init: RequestInit) => void }
function fixtureFetch(steps: Step[]) {
  let count = 0
  const seen: { url: string; init: RequestInit }[] = []
  const fetcher: typeof fetch = async (input, init = {}) => {
    seen.push({ url: String(input), init })
    const step = steps[count++]
    assert.ok(step, `Unexpected HTTP call ${String(input)}`)
    assert.equal(String(input), step.url)
    assert.equal(init.redirect, 'manual')
    assert.ok(init.signal instanceof AbortSignal)
    step.check?.(init)
    return step.reply
  }
  return { fetch: fetcher, now, done: () => {
    assert.equal(count, steps.length)
    // Transport assertions run outside the protocol's error sanitization boundary.
    for (const [index, call] of seen.entries()) {
      assert.equal(call.url, steps[index].url)
      assert.equal(call.init.redirect, 'manual')
      assert.ok(call.init.signal instanceof AbortSignal)
    }
  } }
}
const tokenUrl = {
  github: 'https://github.com/login/oauth/access_token',
  google: 'https://oauth2.googleapis.com/token',
  x: 'https://api.x.com/2/oauth2/token',
}
const jwksUrl = 'https://www.googleapis.com/oauth2/v3/certs'
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const publicKey = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'fixture-key', alg: 'RS256', use: 'sig' }
const claims = { iss: 'https://accounts.google.com', aud: 'google-client', sub: '100000000000000000001', iat: now() / 1000 - 10, exp: now() / 1000 + 3600, nonce: request.nonce, name: 'Google User', picture: 'https://lh3.googleusercontent.com/avatar=s96-c', email: 'same@example.com', email_verified: true }
async function jwt(payload: Record<string, unknown> = claims, header: Record<string, unknown> = { alg: 'RS256', kid: 'fixture-key', typ: 'JWT' }) {
  const input = `${encode(header)}.${encode(payload)}`
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(input))
  return `${input}.${Buffer.from(signature).toString('base64url')}`
}
function googleRuntime() { return fixtureFetch([{ url: jwksUrl, reply: json({ keys: [publicKey] }, 200, { 'cache-control': 'public, max-age=300' }) }]) }

test('all authorization URLs carry encoded state, fixed endpoints and RFC7636 S256 challenge', async () => {
  const endpoints = { github: 'https://github.com/login/oauth/authorize', google: 'https://accounts.google.com/o/oauth2/v2/auth', x: 'https://x.com/i/oauth2/authorize' }
  for (const provider of ['github', 'google', 'x'] as const) {
    const url = new URL(await buildAuthorizationUrl(provider, config, { ...request, state: 'state+&=' }))
    assert.equal(url.origin + url.pathname, endpoints[provider])
    assert.equal(url.searchParams.get('state'), 'state+&=')
    assert.equal(url.searchParams.get('redirect_uri'), callbackUrl)
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(url.searchParams.get('code_challenge'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
    assert.equal(url.searchParams.get('scope'), provider === 'google' ? 'openid email profile' : provider === 'x' ? 'tweet.read users.read' : '')
    assert.equal(url.searchParams.get('nonce'), provider === 'google' ? request.nonce : null)
    assert.ok(!url.href.includes('secret'))
  }
})

test('unknown or incompletely configured providers and invalid transaction fields fail before HTTP', async () => {
  for (const provider of ['email', '__proto__', 'toString'] as OAuthProvider[]) {
    await assert.rejects(buildAuthorizationUrl(provider, config, { ...request, state: 'state' }), /provider/i)
    await assert.rejects(exchangeAuthorizationCode(provider, config, request, { fetch: async () => assert.fail('No HTTP permitted'), now }), /provider/i)
  }
  await assert.rejects(buildAuthorizationUrl('github', { githubClientId: 'only-id' }, { ...request, state: 'state' }), /configured/i)
  await assert.rejects(buildAuthorizationUrl('google', config, { ...request, nonce: '', state: 'state' }), /request/i)
  await assert.rejects(buildAuthorizationUrl('x', config, { ...request, codeVerifier: 'short', state: 'state' }), /request/i)
  await assert.rejects(buildAuthorizationUrl('x', config, { ...request, state: '' }), /request/i)
  await assert.rejects(buildAuthorizationUrl('x', config, { ...request, callbackUrl: 'https://evil@example.com/callback', state: 'state' }), /request/i)
})

test('GitHub exchanges PKCE credentials and preserves numeric subject as a string without leaking tokens', async () => {
  const runtime = fixtureFetch([
    { url: tokenUrl.github, reply: json({ access_token: 'private-token', token_type: 'bearer', scope: '' }), check(init) {
      const body = new URLSearchParams(String(init.body))
      assert.equal(body.get('client_id'), config.githubClientId)
      assert.equal(body.get('client_secret'), config.githubClientSecret)
      assert.equal(body.get('code_verifier'), verifier)
      assert.equal(body.get('code'), request.code)
      assert.equal(body.get('redirect_uri'), callbackUrl)
    } },
    { url: 'https://api.github.com/user', reply: new Response('{"id":9007199254740993123,"login":"octocat","name":" Octo  Cat ","avatar_url":"https://avatars.githubusercontent.com/u/1#fragment","email":null}'), check(init) {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer private-token')
    } },
  ])
  assert.deepEqual(await exchangeAuthorizationCode('github', config, request, runtime), {
    provider: 'github', subject: '9007199254740993123', login: 'octocat', displayName: 'Octo Cat', avatarUrl: 'https://avatars.githubusercontent.com/u/1',
  })
  runtime.done()
})

test('X uses Basic and form encoding, preserves its snowflake string and normalizes profile', async () => {
  const runtime = fixtureFetch([
    { url: tokenUrl.x, reply: json({ access_token: 'x-private', token_type: 'bearer', scope: 'tweet.read users.read' }), check(init) {
      assert.equal(new Headers(init.headers).get('authorization'), `Basic ${Buffer.from('x%3Aclient:x%2Bsecret%26value').toString('base64')}`)
      assert.equal(new Headers(init.headers).get('content-type'), 'application/x-www-form-urlencoded')
      const body = new URLSearchParams(String(init.body))
      assert.equal(body.get('code_verifier'), verifier)
      assert.equal(body.get('grant_type'), 'authorization_code')
      assert.equal(body.get('code'), request.code)
      assert.equal(body.get('client_secret'), null)
    } },
    { url: 'https://api.x.com/2/users/me?user.fields=profile_image_url', reply: json({ data: { id: '18446744073709551615', username: 'x_user', name: ' X User ', profile_image_url: 'https://pbs.twimg.com/profile_images/1/avatar_normal.jpg' } }) },
  ])
  assert.deepEqual(await exchangeAuthorizationCode('x', config, request, runtime), { provider: 'x', subject: '18446744073709551615', login: 'x_user', displayName: 'X User', avatarUrl: 'https://pbs.twimg.com/profile_images/1/avatar_normal.jpg' })
  runtime.done()
})

test('Google exchanges code, verifies RS256 and uses sub even when two accounts share an email', async () => {
  const profiles = []
  for (const sub of ['100000000000000000001', '100000000000000000002']) {
    const runtime = fixtureFetch([
      { url: tokenUrl.google, reply: json({ access_token: 'google-private', token_type: 'Bearer', expires_in: 3600, id_token: await jwt({ ...claims, sub }) }), check(init) {
        const body = new URLSearchParams(String(init.body))
        assert.equal(body.get('client_secret'), config.googleClientSecret)
        assert.equal(body.get('code_verifier'), verifier)
        assert.equal(body.get('redirect_uri'), callbackUrl)
      } },
      { url: jwksUrl, reply: json({ keys: [publicKey] }) },
    ])
    profiles.push(await exchangeAuthorizationCode('google', config, request, runtime))
    runtime.done()
  }
  assert.equal(profiles[0].email, profiles[1].email)
  assert.notEqual(profiles[0].subject, profiles[1].subject)
  assert.equal(profiles[0].login, '100000000000000000001')
  assert.equal(profiles[0].emailVerified, true)
  assert.equal(profiles[0].avatarUrl, claims.picture)
  assert.ok(!JSON.stringify(profiles).includes('private'))
})

test('provider-specific profile shapes cannot be exchanged for another provider identity', async () => {
  for (const [provider, profile, url] of [
    ['github', { data: { id: '123', username: 'x_user' } }, 'https://api.github.com/user'],
    ['x', { id: 123, login: 'octocat' }, 'https://api.x.com/2/users/me?user.fields=profile_image_url'],
  ] as const) {
    const runtime = fixtureFetch([{ url: tokenUrl[provider], reply: json({ access_token: 'token', token_type: 'bearer' }) }, { url, reply: json(profile) }])
    await assert.rejects(exchangeAuthorizationCode(provider, config, request, runtime), /response/i)
    runtime.done()
  }
})

test('OAuth errors, non-2xx, non-bearer and malformed responses fail without exposing response secrets', async () => {
  for (const provider of ['github', 'google', 'x'] as const) {
    for (const reply of [json({ access_token: 'must-not-leak', token_type: 'bearer' }, 400), json({ error: 'invalid_grant', error_description: 'must-not-leak' }), json({ access_token: 'must-not-leak', token_type: 'mac' }), json({ token_type: 'bearer' }), new Response('must-not-leak')]) {
      const runtime = fixtureFetch([{ url: tokenUrl[provider], reply }])
      await assert.rejects(exchangeAuthorizationCode(provider, config, request, runtime), (error: Error) => {
        assert.ok(!error.message.includes('must-not-leak'))
        return /request|response/i.test(error.message)
      })
      runtime.done()
    }
  }
})

test('profile HTTP failure and unsafe avatar URLs never become trusted profile images', async () => {
  const runtime = fixtureFetch([{ url: tokenUrl.github, reply: json({ access_token: 'token', token_type: 'bearer' }) }, { url: 'https://api.github.com/user', reply: json({ id: 123, login: 'octocat' }, 401) }])
  await assert.rejects(exchangeAuthorizationCode('github', config, request, runtime), /request/i)
  for (const avatar_url of ['https://avatars.githubusercontent.com.evil.example/1', 'https://evil@avatars.githubusercontent.com/1', 'javascript:alert(1)', 'http://avatars.githubusercontent.com/1']) {
    const rt = fixtureFetch([{ url: tokenUrl.github, reply: json({ access_token: 'token', token_type: 'bearer' }) }, { url: 'https://api.github.com/user', reply: json({ id: '123', login: 'octocat', name: null, avatar_url }) }])
    const profile = await exchangeAuthorizationCode('github', config, request, rt)
    assert.equal(profile.avatarUrl, null)
    assert.equal(profile.displayName, 'octocat')
  }
})

test('every HTTP phase times out even if the injected transport does not honor abort', async () => {
  const slow: typeof fetch = () => new Promise(() => {})
  await assert.rejects(exchangeAuthorizationCode('github', config, request, { fetch: slow, now, timeoutMs: 10 }), /request/i)
  await assert.rejects(verifyGoogleIdToken(await jwt(), { clientId: 'google-client', nonce: request.nonce }, { fetch: slow, now, timeoutMs: 10 }), /request/i)
  const runtime = fixtureFetch([
    { url: tokenUrl.github, reply: json({ access_token: 'token', token_type: 'bearer' }) },
    { url: 'https://api.github.com/user', reply: new Response(new ReadableStream()) },
  ])
  await assert.rejects(exchangeAuthorizationCode('github', config, request, { ...runtime, timeoutMs: 10 }), /request/i)
  runtime.done()
})

test('Google rejects wrong signatures and invalid OIDC claims', async () => {
  const invalidClaims = [
    { ...claims, iss: 'https://evil.example' }, { ...claims, iss: ['accounts.google.com'] }, { ...claims, aud: 'another-client' },
    { ...claims, aud: ['google-client', 'other'], azp: 'other' },
    { ...claims, exp: now() / 1000 }, { ...claims, iat: now() / 1000 + 61 },
    { ...claims, iat: '1800000000' }, { ...claims, nonce: 'other' },
    { ...claims, sub: '' }, { ...claims, exp: undefined },
  ]
  for (const payload of invalidClaims) {
    const runtime = googleRuntime()
    await assert.rejects(verifyGoogleIdToken(await jwt(payload), { clientId: 'google-client', nonce: request.nonce }, runtime), /token/i)
  }
  const signed = await jwt()
  const parts = signed.split('.')
  parts[2] = Buffer.alloc(256, 1).toString('base64url')
  await assert.rejects(verifyGoogleIdToken(parts.join('.'), { clientId: 'google-client', nonce: request.nonce }, googleRuntime()), /token/i)
})

test('Google rejects non-RS256, missing kid and JWT-controlled remote keys before any network', async () => {
  for (const header of [
    { alg: 'none', kid: 'fixture-key' }, { alg: 'HS256', kid: 'fixture-key' }, { alg: 'RS256' },
    { alg: 'RS256', kid: 'fixture-key', jku: 'https://evil.example/keys' },
    { alg: 'RS256', kid: 'fixture-key', x5u: 'https://evil.example/cert' },
    { alg: 'RS256', kid: 'fixture-key', jwk: publicKey },
  ]) {
    await assert.rejects(verifyGoogleIdToken(await jwt(claims, header), { clientId: 'google-client', nonce: request.nonce }, { fetch: async () => assert.fail('Untrusted header must not fetch keys'), now }), /token/i)
  }
})

test('Google rejects unknown, duplicate and incompatible JWKS keys and key HTTP errors', async () => {
  for (const reply of [
    json({ keys: [{ ...publicKey, kid: 'other' }] }), json({ keys: [publicKey, publicKey] }),
    json({ keys: [{ ...publicKey, alg: 'RS512' }] }), json({ keys: [{ ...publicKey, use: 'enc' }] }),
    json({ keys: [] }), json({ keys: [publicKey] }, 500), json({ keys: 'invalid' }),
  ]) {
    const runtime = fixtureFetch([{ url: jwksUrl, reply }])
    await assert.rejects(verifyGoogleIdToken(await jwt(), { clientId: 'google-client', nonce: request.nonce }, runtime), /token|request|response/i)
    runtime.done()
  }
})

test('Google reuses cache headers and limits unknown-kid refreshes', async () => {
  const runtime = googleRuntime()
  const token = await jwt()
  await verifyGoogleIdToken(token, { clientId: 'google-client', nonce: request.nonce }, runtime)
  await verifyGoogleIdToken(token, { clientId: 'google-client', nonce: request.nonce }, runtime)
  const unknown = await jwt(claims, { alg: 'RS256', kid: 'unknown' })
  await assert.rejects(verifyGoogleIdToken(unknown, { clientId: 'google-client', nonce: request.nonce }, runtime), /token/i)
  await assert.rejects(verifyGoogleIdToken(unknown, { clientId: 'google-client', nonce: request.nonce }, runtime), /token/i)
  runtime.done()
})

test('Google accepts documented issuer and multi-audience tokens only with its authorized party', async () => {
  const profile = await verifyGoogleIdToken(await jwt({ ...claims, iss: 'accounts.google.com', aud: ['google-client', 'other'], azp: 'google-client' }), { clientId: 'google-client', nonce: request.nonce }, googleRuntime())
  assert.equal(profile.subject, claims.sub)
})

test('unknown Google kid cannot bypass refresh cooldown when a short cache lifetime expires', async () => {
  let clock = now()
  const runtime = fixtureFetch([{ url: jwksUrl, reply: json({ keys: [publicKey] }, 200, { 'cache-control': 'max-age=1' }) }])
  const dynamicRuntime = { ...runtime, now: () => clock }
  await verifyGoogleIdToken(await jwt(), { clientId: 'google-client', nonce: request.nonce }, dynamicRuntime)
  clock += 2_000
  await assert.rejects(verifyGoogleIdToken(await jwt(claims, { alg: 'RS256', kid: 'unknown' }), { clientId: 'google-client', nonce: request.nonce }, dynamicRuntime), /token/i)
  runtime.done()
})

test('Google refreshes a rotated kid after the cooldown and caches the replacement', async () => {
  let clock = now()
  const runtime = fixtureFetch([
    { url: jwksUrl, reply: json({ keys: [publicKey] }, 200, { 'cache-control': 'max-age=300' }) },
    { url: jwksUrl, reply: json({ keys: [{ ...publicKey, kid: 'rotated' }] }, 200, { 'cache-control': 'max-age=300' }) },
  ])
  const dynamicRuntime = { ...runtime, now: () => clock }
  await verifyGoogleIdToken(await jwt(), { clientId: 'google-client', nonce: request.nonce }, dynamicRuntime)
  clock += 61_000
  const rotated = await jwt(claims, { alg: 'RS256', kid: 'rotated' })
  assert.equal((await verifyGoogleIdToken(rotated, { clientId: 'google-client', nonce: request.nonce }, dynamicRuntime)).subject, claims.sub)
  await verifyGoogleIdToken(rotated, { clientId: 'google-client', nonce: request.nonce }, dynamicRuntime)
  runtime.done()
})

test('X refuses numeric JSON subjects rather than silently rounding snowflake IDs', async () => {
  const runtime = fixtureFetch([
    { url: tokenUrl.x, reply: json({ access_token: 'token', token_type: 'bearer' }) },
    { url: 'https://api.x.com/2/users/me?user.fields=profile_image_url', reply: new Response('{"data":{"id":18446744073709551615,"username":"x_user","name":"X User"}}') },
  ])
  await assert.rejects(exchangeAuthorizationCode('x', config, request, runtime), /response/i)
  runtime.done()
})

test('concurrent Google verifications share one in-flight JWKS refresh', async () => {
  const runtime = googleRuntime()
  const token = await jwt()
  const profiles = await Promise.all([
    verifyGoogleIdToken(token, { clientId: 'google-client', nonce: request.nonce }, runtime),
    verifyGoogleIdToken(token, { clientId: 'google-client', nonce: request.nonce }, runtime),
  ])
  assert.equal(profiles[0].subject, claims.sub)
  assert.equal(profiles[1].subject, claims.sub)
  runtime.done()
})


test('OAuth refuses token, profile and key redirects without sending credentials to the target', async () => {
  for (const provider of ['github', 'google', 'x'] as const) {
    const token = fixtureFetch([{ url: tokenUrl[provider], reply: new Response('{}', { status: 307, headers: { location: 'https://untrusted.invalid/token' } }) }])
    await assert.rejects(exchangeAuthorizationCode(provider, config, request, token))
    token.done()
  }
  const profile = fixtureFetch([{ url: tokenUrl.x, reply: json({ access_token: 'private-token', token_type: 'bearer' }) }, { url: 'https://api.x.com/2/users/me?user.fields=profile_image_url', reply: new Response('{}', { status: 302, headers: { location: 'https://untrusted.invalid/profile' } }) }])
  await assert.rejects(exchangeAuthorizationCode('x', config, request, profile))
  profile.done()
  const keys = fixtureFetch([{ url: jwksUrl, reply: new Response('{}', { status: 308, headers: { location: 'https://untrusted.invalid/keys' } }) }])
  await assert.rejects(verifyGoogleIdToken(await jwt(), { clientId: 'google-client', nonce: request.nonce }, keys))
  keys.done()
})

test('OAuth calls the injected transport without binding an object receiver', async () => {
  let calls = 0
  const transport: typeof fetch = async function (this: unknown, input, init) {
    assert.equal(this, undefined, 'Workers global fetch rejects a foreign receiver')
    assert.equal(init?.redirect, 'manual')
    calls++
    return String(input).includes('/oauth2/token')
      ? json({ access_token: 'fixture-access', token_type: 'bearer' })
      : json({ data: { id: '12345', username: 'fixture_user' } })
  }
  const profile = await exchangeAuthorizationCode('x', config, request, { fetch: transport, now })
  assert.equal(profile.subject, '12345')
  assert.equal(calls, 2)
})
