import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFirebaseAuth, FirebaseAuthError } from '../src/firebase-auth.ts'

const AT = 1793422800
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const jwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'firebase-key', alg: 'RS256', use: 'sig' }
async function token(over: Record<string, unknown> = {}, header: Record<string, unknown> = {}, signingKey = keys.privateKey) {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
  const body = `${enc({ alg: 'RS256', kid: 'firebase-key', ...header })}.${enc({ aud: 'skin-project', iss: 'https://securetoken.google.com/skin-project', sub: 'email-person', iat: AT, auth_time: AT, exp: AT + 3600, email: 'person@example.com', email_verified: true, firebase: { sign_in_provider: 'password' }, ...over })}`
  return `${body}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signingKey, new TextEncoder().encode(body))).toString('base64url')}`
}
async function rotationSetup() {
  const rotated = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const rotatedJwk = { ...await crypto.subtle.exportKey('jwk', rotated.publicKey), kid: 'rotated-key', alg: 'RS256', use: 'sig' }
  let time = AT * 1000, publishedKeys = [jwk], keyRequests = 0, lookupRequests = 0, failRefresh = false
  const fetcher: typeof fetch = async input => {
    if (String(input).includes('/jwk/')) {
      keyRequests++
      if (failRefresh) return new Response(null, { status: 503 })
      return Response.json({ keys: publishedKeys }, { headers: { 'cache-control': 'max-age=3600' } })
    }
    assert.match(String(input), /accounts:lookup\?key=/)
    lookupRequests++
    return Response.json({ users: [{ localId: 'email-person', email: 'person@example.com', emailVerified: true, validSince: String(AT), passwordUpdatedAt: AT * 1000 }] })
  }
  return {
    auth: createFirebaseAuth({ apiKey: 'public-api-key', projectId: 'skin-project', fetch: fetcher, now: () => time }),
    rotatedToken: () => token({}, { kid: 'rotated-key' }, rotated.privateKey),
    rotate: () => { publishedKeys = [rotatedJwk] }, advance: (ms: number) => { time += ms }, fail: () => { failRefresh = true },
    keyRequests: () => keyRequests, lookupRequests: () => lookupRequests,
  }
}
function setup(options: { account?: Record<string, unknown>; status?: number; body?: unknown; claims?: Record<string, unknown>; absent?: boolean } = {}) {
  const calls: { url: string; body: any; init?: RequestInit }[] = []
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ url, body, init })
    if (url.includes('/jwk/')) return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=300' } })
    if (options.status) return Response.json(options.body ?? { error: { message: 'SECRET UPSTREAM DETAILS' } }, { status: options.status })
    if (url.includes('accounts:lookup')) return Response.json({ users: options.absent ? [] : [{ localId: 'email-person', email: 'person@example.com', emailVerified: true, validSince: String(AT), passwordUpdatedAt: AT * 1000, ...options.account }] })
    if (url.includes('accounts:sign')) return Response.json({ localId: 'email-person', idToken: await token(options.claims), refreshToken: 'NEVER-RETURN-REFRESH', expiresIn: '3600' })
    return Response.json({})
  }
  return { auth: createFirebaseAuth({ apiKey: 'public-api-key', projectId: 'skin-project', fetch: fetcher, now: () => AT * 1000 }), calls }
}

test('Firebase is disabled without a complete valid public configuration', async () => {
  for (const config of [{}, { apiKey: 'key' }, { projectId: 'skin-project' }, { apiKey: 'key', projectId: '../other' }]) {
    const auth = createFirebaseAuth({ ...config, fetch: async () => { throw new Error('must not fetch') }, now: () => AT * 1000 })
    assert.equal(auth.enabled, false)
    await assert.rejects(auth.signIn('person@example.com', 'password'), FirebaseAuthError)
  }
})
test('signed Firebase password tokens are checked against live account state and keys cache', async () => {
  const s = setup(), jwt = await token()
  const user = await s.auth.verify(jwt)
  assert.deepEqual(user, { uid: 'email-person', email: 'person@example.com', emailVerified: true, expiresAt: (AT + 3600) * 1000, authTime: AT })
  await s.auth.verify(jwt)
  assert.equal(s.calls.filter(c => c.url.includes('/jwk/')).length, 1)
  assert.equal(s.calls.filter(c => c.url.includes('accounts:lookup')).length, 2)
  for (const c of s.calls) { assert.equal(new URL(c.url).protocol, 'https:'); assert.equal(c.init?.redirect, 'manual') }
})
test('Firebase refreshes unexpired cached keys for a newly rotated signing key', async () => {
  const s = await rotationSetup()
  assert.equal((await s.auth.verify(await token())).uid, 'email-person')
  s.rotate(); s.advance(60_000)
  assert.equal((await s.auth.verify(await s.rotatedToken())).uid, 'email-person')
  assert.equal(s.keyRequests(), 2)
  assert.equal(s.lookupRequests(), 2)
})
test('Firebase shares one key refresh across concurrent rotated tokens', async () => {
  const s = await rotationSetup()
  await s.auth.verify(await token())
  s.rotate(); s.advance(60_000)
  const jwt = await s.rotatedToken()
  const identities = await Promise.all(Array.from({ length: 8 }, () => s.auth.verify(jwt)))
  assert.equal(identities.every(identity => identity.uid === 'email-person'), true)
  assert.equal(s.keyRequests(), 2)
})
test('Firebase unknown signing keys respect a shared 60 second refresh cooldown', async () => {
  const s = await rotationSetup()
  await s.auth.verify(await token())
  for (let n = 0; n < 3; n++) await assert.rejects(s.auth.verify(await token({}, { kid: `unknown-before-${n}` })), FirebaseAuthError)
  assert.equal(s.keyRequests(), 1)
  s.advance(60_000)
  await assert.rejects(s.auth.verify(await token({}, { kid: 'unknown-after-cooldown' })), FirebaseAuthError)
  assert.equal(s.keyRequests(), 2)
  s.rotate(); s.advance(59_999)
  await assert.rejects(s.auth.verify(await s.rotatedToken()), FirebaseAuthError)
  assert.equal(s.keyRequests(), 2)
  s.advance(1)
  assert.equal((await s.auth.verify(await s.rotatedToken())).uid, 'email-person')
  assert.equal(s.keyRequests(), 3)
})
test('Firebase failed unknown-key refreshes cannot fetch again throughout their cooldown', async () => {
  const s = await rotationSetup()
  await s.auth.verify(await token())
  s.advance(60_000); s.fail()
  await assert.rejects(s.auth.verify(await token({}, { kid: 'unknown-during-outage' })), e => e instanceof FirebaseAuthError && e.code === 'unavailable')
  assert.equal(s.keyRequests(), 2)
  await assert.rejects(s.auth.verify(await token({}, { kid: 'another-unknown-during-outage' })), FirebaseAuthError)
  assert.equal(s.keyRequests(), 2)
  assert.equal((await s.auth.verify(await token())).uid, 'email-person')
})
test('Firebase still rejects a rotated kid signed by the former private key before account lookup', async () => {
  const s = await rotationSetup()
  await s.auth.verify(await token())
  s.rotate(); s.advance(60_000)
  await assert.rejects(s.auth.verify(await token({}, { kid: 'rotated-key' })), FirebaseAuthError)
  assert.equal(s.keyRequests(), 2)
  assert.equal(s.lookupRequests(), 1)
  assert.equal((await s.auth.verify(await s.rotatedToken())).uid, 'email-person')
  assert.equal(s.keyRequests(), 2)
})
for (const [name, claims] of Object.entries({ audience: { aud: 'other-project' }, issuer: { iss: 'https://evil.example' }, expired: { exp: AT }, future: { iat: AT + 10 }, authTime: { auth_time: AT + 1 }, subject: { sub: '' }, provider: { firebase: { sign_in_provider: 'google.com' } }, tenant: { firebase: { sign_in_provider: 'password', tenant: 'foreign' } }, longLifetime: { exp: AT + 7200 }, missingVerified: { email_verified: null } })) {
  test(`Firebase rejects invalid ${name} before lookup`, async () => {
    const s = setup()
    await assert.rejects(s.auth.verify(await token(claims)), FirebaseAuthError)
    assert.equal(s.calls.some(c => c.url.includes('accounts:lookup')), false)
  })
}
test('Firebase rejects modified signatures, missing keys, and algorithm confusion', async () => {
  for (const jwt of [(await token()).slice(0, -10) + 'aaaaaaaaaa', await token({}, { kid: 'untrusted' }), await token({}, { alg: 'none' })]) await assert.rejects(setup().auth.verify(jwt), FirebaseAuthError)
})
for (const [name, account] of Object.entries({ disabled: { disabled: true }, revoked: { validSince: String(AT + 1) }, passwordReset: { passwordUpdatedAt: (AT + 2) * 1000 }, uidMismatch: { localId: 'another-person' }, emailMismatch: { email: 'another@example.com' } })) {
  test(`Firebase live lookup rejects ${name}`, async () => { await assert.rejects(setup({ account }).auth.verify(await token()), FirebaseAuthError) })
}
test('deleted Firebase users cannot restore an otherwise valid token', async () => { await assert.rejects(setup({ absent: true }).auth.verify(await token()), FirebaseAuthError) })
test('unverified claims or current account verification cannot gain verified authority', async () => {
  assert.equal((await setup().auth.verify(await token({ email_verified: false }))).emailVerified, false)
  assert.equal((await setup({ account: { emailVerified: false } }).auth.verify(await token())).emailVerified, false)
})
test('login returns only ID token and safe claims, never refresh credentials', async () => {
  const s = setup(), result = await s.auth.signIn('person@example.com', 'correct password')
  assert.equal(result.identity.uid, 'email-person')
  assert.equal(JSON.stringify(result).includes('NEVER-RETURN-REFRESH'), false)
  assert.deepEqual(s.calls.find(c => c.url.includes('signInWithPassword'))?.body, { email: 'person@example.com', password: 'correct password', returnSecureToken: true })
})
test('registration, verification, reset, and deletion use fixed official endpoints', async () => {
  const s = setup()
  const registered = await s.auth.register('person@example.com', 'password')
  await s.auth.sendVerification(registered.idToken)
  await s.auth.sendPasswordReset('person@example.com')
  await s.auth.deleteAccount(registered.idToken)
  assert.ok(s.calls.some(c => c.body?.requestType === 'VERIFY_EMAIL'))
  assert.ok(s.calls.some(c => c.body?.requestType === 'PASSWORD_RESET'))
  assert.ok(s.calls.some(c => c.url.includes('accounts:delete')))
})
test('upstream error bodies and thrown network details are sanitized', async () => {
  await assert.rejects(setup({ status: 400 }).auth.signIn('person@example.com', 'private password'), e => e instanceof FirebaseAuthError && !e.message.includes('SECRET'))
  const auth = createFirebaseAuth({ apiKey: 'key', projectId: 'skin-project', fetch: async () => { throw new Error('private password') }, now: () => AT * 1000 })
  await assert.rejects(auth.sendPasswordReset('person@example.com'), e => e instanceof FirebaseAuthError && !e.message.includes('private'))
})


test('Firebase refuses a redirect without forwarding password or mail requests', async () => {
  let calls = 0, redirect: RequestRedirect | undefined
  const auth = createFirebaseAuth({ apiKey: 'fixture-key', projectId: 'skin-project', fetch: async (input, init) => {
    calls++
    assert.equal(new URL(String(input)).hostname, 'identitytoolkit.googleapis.com')
    redirect = init?.redirect
    return new Response('{}', { status: 307, headers: { location: 'https://untrusted.invalid/receive' } })
  } })
  await assert.rejects(auth.signIn('fixture@example.test', 'fixture-password'), FirebaseAuthError)
  await assert.rejects(auth.sendPasswordReset('fixture@example.test'), FirebaseAuthError)
  assert.equal(calls, 2)
  assert.equal(redirect, 'manual')
})
