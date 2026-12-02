// Isolated local API/browser regression. Never uses production accounts or data.
// Provider avatars use intercepted local image fixtures under the real CSP;
// these checks do not authenticate with Google, GitHub or X.
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { start, readSettings } from '../apps/api/node/server.mjs'
import { fileBlobs, openSqlite } from '../apps/api/node/storage.mjs'
import { launchOptions, loadPlaywright } from './lib/playwright.mjs'

const root = resolve(import.meta.dirname, '..')
const out = resolve(process.env.COMMUNITY_CHECK_OUT || join(root, 'dist/check-community'))
// Fail meaningfully before launching when the feature has not been implemented.
assert.ok((await readFile(join(root, 'apps/web/theme/index.html'), 'utf8')).includes('id="like"'), 'Theme details need independent like and favorite controls')
const { chromium } = loadPlaywright(root)
const temp = await mkdtemp(join(tmpdir(), 'cc-haha-community-'))
let app, browser, page
const errors = []
const checks = []
const pass = name => { checks.push(name); console.log('PASS ' + name) }

// Every browser page is disposable, and unexpected external traffic is blocked.
async function isolatedContext(options) {
  const context = await browser.newContext(options)
  await context.route('**/*', route => new URL(route.request().url()).origin === new URL(app.url).origin ? route.continue() : route.abort())
  return context
}

async function failureEvidence(target, error) {
  if (!target || target.isClosed()) return
  await target.screenshot({ path: join(out, 'failure.png'), fullPage: true }).catch(() => {})
  await writeFile(join(out, 'failure.json'), JSON.stringify({ verifiedAt: new Date().toISOString(), message: error.message, checks, errors, url: target.url() }, null, 2)).catch(() => {})
  error.communityEvidenceSaved = true
}

// Exercise the real browser client with isolated same-origin auth responses.
// No Firebase key, password or token here belongs to a real account.
async function checkEmailClient() {
  const context = await isolatedContext({ viewport: { width: 390, height: 844 } })
  const emailPage = await context.newPage()
  emailPage.on('pageerror', error => errors.push(error.message))
  let enabled = false, oauthEnabled = true, signedIn = false, verified = false, rejectDelete = true, revoked = false, legacy = false, admin = false, rejectLogout = false
  const requests = []
  const fixtureToken = 'isolated.browser.token'
  const preview = structuredClone(JSON.parse(await readFile(join(root, 'dist/site/data/catalog.json'), 'utf8')).themes.find(entry => entry.id === 'official-astral'))
  preview.id = 't-email-pending'; preview.picture.url = 'api/media/' + 'a'.repeat(64) + '.png'
  preview.stickers = [{ file: 'sticker.png', url: 'api/media/' + 'b'.repeat(64) + '.png', anchor: 'sidebar', layer: 'front', size: 60, x: 0, y: 0, opacity: 1, where: 'all', flip: false }]
  const user = () => ({ id: 9000, login: 'firebase-browser', name: 'Email user', avatarUrl: null, dev: false, admin, providers: ['firebase'], emailVerified: verified })
  await context.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname
    if (url.origin !== new URL(app.url).origin) return route.fallback()
    const headers = await request.allHeaders(), body = request.postDataJSON()
    requests.push({ path, method: request.method(), headers, body })
    const respond = (data, status = 200, extra = {}) => route.fulfill({ status, contentType: 'application/json', headers: extra, body: JSON.stringify(data) })
    if (path === '/api/health') return respond({ ok: true, api: 1, devLogin: false, providers: { email: enabled, google: oauthEnabled, github: oauthEnabled, x: oauthEnabled } })
    if (path === '/api/auth/google') return route.fulfill({ contentType: 'text/html', body: '<title>Isolated OAuth navigation</title>' })
    if (path.startsWith('/api/auth/email/')) {
      const action = path.split('/').at(-1)
      if (action === 'login') {
        if (body.password === 'fixture-unverified') return respond({ error: 'email-unverified', message: '请先验证邮箱，再发布作品或参与社区互动。' }, 403)
        if (body.password !== 'fixture-password') return respond({ error: 'email-login-failed', message: '邮箱或密码有误，或此账号暂时无法登录。' }, 401)
        signedIn = true; revoked = false
        return respond({ user: user(), emailAuth: { idToken: fixtureToken, expiresAt: Date.now() + 3600_000, emailVerified: verified } }, 200, { 'set-cookie': 'hs_session=email-browser; Path=/; HttpOnly; SameSite=Lax' })
      }
      return respond({ ok: true, message: '如果该邮箱可以接收此操作的邮件，请检查收件箱和垃圾邮件。' }, 202)
    }
    const authenticated = signedIn && !revoked && headers.authorization === `Bearer ${fixtureToken}` && headers.cookie?.includes('hs_session=email-browser')
    if (path.startsWith('/api/media/')) return authenticated
      ? route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0h8AAAAASUVORK5CYII=', 'base64') })
      : respond({ error: 'not-found', message: '没有这张图。' }, 404)
    if (path === '/api/me' && request.method() === 'GET') return respond({ user: legacy ? { ...user(), login: 'google-browser', name: 'Google user', providers: ['google'], emailVerified: undefined } : authenticated ? user() : null })
    if (path === '/api/me' && request.method() === 'DELETE') {
      if (!authenticated) return respond({ error: 'login', message: '请先登录。' }, 401)
      if (rejectDelete || body.password !== 'fixture-password') return respond({ error: 'email-login-failed', message: '邮箱或密码有误，或此账号暂时无法登录。' }, 401)
      signedIn = false
      return respond({ ok: true, deletedThemes: 0 }, 200, { 'set-cookie': 'hs_session=; Path=/; Max-Age=0' })
    }
    if (path === '/api/auth/logout') {
      if (rejectLogout) return respond({ error: 'logout-unavailable', message: 'Isolated session cleanup failed. Please try signing out again.' }, 503)
      signedIn = false
      return respond({ ok: true }, 200, { 'set-cookie': 'hs_session=; Path=/; Max-Age=0' })
    }
    if (path === '/api/admin/queue') return respond({ queue: [{ versionId: 9000, submittedAt: new Date().toISOString(), entry: preview, sourceNote: 'Isolated email preview fixture', hasPeople: false, peopleNote: '', checks: [], previous: preview }] })
    if (path === '/api/admin/reports') return respond({ reports: [] })
    if (path === '/api/admin/comment-reports') return respond({ items: [], total: 0 })
    if (path === '/api/me/submissions') return respond({ themes: legacy ? [] : [{ id: preview.id, status: 'unlisted', preview, versions: [{ id: 9000, version: '1.0.0', status: 'pending', submittedAt: new Date().toISOString() }] }] })
    if (path === '/api/me/favorites') return respond({ themes: [], workIds: [] })
    if (path === '/api/me/notifications') return respond({ items: [], total: 0 })
    if (path === '/api/profiles/9000') return respond({ profile: { id: 9000, nickname: 'Email user', bio: '' } })
    if (path === '/api/me/profile' && !verified) return respond({ error: 'email-unverified', message: '请先验证邮箱，再发布作品或参与社区互动。' }, 403)
    return route.fallback()
  })
  try {
    await emailPage.goto(app.url + '?lang=en&login_error=oauth-failed&login_stage=profile&login_status=402#retry')
    await emailPage.locator('.toast').waitFor({ state: 'visible' })
    assert.match(await emailPage.locator('.toast').textContent(), /Sign-in failed.*profile.*402/i, 'The homepage exposes a safe callback failure stage')
    await emailPage.waitForTimeout(3800)
    assert.equal(await emailPage.locator('.toast').isVisible(), true, 'Callback failure remains visible until the user takes another action')
    assert.equal(await emailPage.locator('.toast').getAttribute('role'), 'alert')
    assert.equal(new URL(emailPage.url()).search, '?lang=en', 'Failure metadata is consumed without losing business query parameters')
    assert.equal(new URL(emailPage.url()).hash, '#retry', 'Failure metadata cleanup preserves the anchor')
    await emailPage.locator('#loginBtn').click()
    const retryUrl = new URL(await emailPage.locator('#loginDialog a[href*="api/auth/google"]').getAttribute('href'), app.url)
    assert.equal(retryUrl.searchParams.get('return'), '/?lang=en#retry', 'A successful retry preserves the anchor without reusing failure metadata')
    await emailPage.locator('#loginCancel').click()
    await emailPage.goto(app.url + 'submit/?lang=en&login_error=oauth-failed&login_stage=private-secret&login_status=private-secret')
    await emailPage.locator('.toast').waitFor({ state: 'visible' })
    assert.match(await emailPage.locator('.toast').textContent(), /Sign-in failed/)
    assert.ok(!(await emailPage.locator('.toast').textContent()).includes('private-secret'), 'Untrusted query details are not reflected')
    pass('callback failures are visible on home and submission pages without reflecting private query data')
    await emailPage.goto(app.url + '?lang=en')
    await emailPage.locator('#loginBtn').click()
    assert.equal(await emailPage.locator('#emailForm').count(), 0, 'Email controls stay hidden when the backend has not enabled them')
    assert.equal(await emailPage.locator('#loginDialog a[href*="api/auth/"]').count(), 3, 'All three OAuth methods remain available')
    enabled = true; oauthEnabled = false
    await emailPage.reload()
    await emailPage.locator('#registerBtn').waitFor()
    assert.equal(await emailPage.locator('#registerBtn').count(), 1, 'Email registration must be directly discoverable in the site header')
    await emailPage.locator('#registerBtn').click()
    assert.equal(await emailPage.locator('#loginTitle').textContent(), await emailPage.locator('#registerBtn').textContent(), 'Header registration opens registration directly')
    assert.equal(await emailPage.locator('#authLoginTab').isVisible(), true)
    assert.equal(await emailPage.locator('#emailPassword').getAttribute('autocomplete'), 'new-password')
    await emailPage.locator('#loginCancel').click()
    await emailPage.locator('#loginBtn').click()
    assert.equal(await emailPage.locator('#emailForm').count(), 1, 'Enabled email sign-in exposes a working form')
    assert.equal(await emailPage.locator('#loginDialog a[href*="api/auth/"]').count(), 0, 'Email sign-in works as the only configured method')
    oauthEnabled = true
    await emailPage.reload()
    await emailPage.locator('#loginBtn').click()
    assert.equal(await emailPage.locator('.site-nav a.repo-link svg').count(), 1, 'The repository link includes its GitHub brand mark')
    assert.equal(await emailPage.locator('#loginDialog a[href*="api/auth/"] .provider-icon').count(), 3, 'Each available provider has a visible brand mark and readable button text')
    await emailPage.waitForFunction(() => {
      const icon = document.querySelector('#loginDialog a[href*="api/auth/google"] img')
      return icon?.complete && icon.naturalWidth > 0
    })
    assert.equal(await emailPage.locator('#loginTitle').textContent(), await emailPage.locator('#loginBtn').textContent())
    assert.ok(await emailPage.evaluate(() => ['loginDialog', 'loginTitle'].includes(document.activeElement.id)), 'Mobile opening keeps focus on the dialog or its heading without opening the keyboard')
    for (const selector of ['#loginCancel', '.auth-provider-google', '.auth-provider-github', '.auth-provider-x', '#emailAddress', '#emailPassword', '#emailPasswordToggle', '.auth-forgot', '#emailSubmit', '#authRegisterTab']) {
      await emailPage.keyboard.press('Tab')
      assert.equal(await emailPage.locator(selector).evaluate(el => el === document.activeElement && el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'), true, 'Visible keyboard focus: ' + selector)
    }
    await emailPage.keyboard.press('Escape')
    assert.equal(await emailPage.locator('#loginDialog').isVisible(), false)
    await emailPage.locator('#loginBtn').click()
    await emailPage.setViewportSize({ width: 390, height: 568 })
    const dialog = emailPage.locator('#loginDialog')
    assert.ok(await dialog.evaluate(el => {
      const box = el.getBoundingClientRect()
      return box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth
    }), 'The dialog stays inside a short mobile screen')
    await emailPage.locator('#emailAddress').fill('browser@example.test')
    await emailPage.locator('#authRegisterTab').focus()
    await emailPage.keyboard.press('Enter')
    assert.equal(await emailPage.locator('#loginTitle').textContent(), await emailPage.locator('#registerBtn').textContent(), 'Keyboard activates the footer registration link')
    assert.equal(await emailPage.locator('#emailAddress').inputValue(), 'browser@example.test', 'Switching mode keeps the typed email')
    await emailPage.locator('#emailSubmit').scrollIntoViewIfNeeded()
    assert.ok(await emailPage.locator('#emailSubmit').evaluate(el => {
      const box = el.getBoundingClientRect()
      return box.top >= 0 && box.bottom <= innerHeight
    }), 'The registration action remains reachable by scrolling')
    await emailPage.screenshot({ path: join(out, 'mobile-auth-register-short-en.png') })
    await emailPage.locator('[data-auth-tab="login"]').click()
    await emailPage.screenshot({ path: join(out, 'mobile-auth-login-short-en.png') })
    await emailPage.setViewportSize({ width: 390, height: 844 })
    await emailPage.locator('#emailAddress').fill('browser@example.test')
    await emailPage.locator('#emailPassword').fill('wrong-password')
    await emailPage.locator('#emailPasswordToggle').click()
    assert.equal(await emailPage.locator('#emailPassword').getAttribute('type'), 'text', 'The person can inspect a password before submitting it')
    await emailPage.locator('#emailPasswordToggle').click()
    assert.equal(await emailPage.locator('#emailPassword').getAttribute('type'), 'password')
    await emailPage.locator('#emailSubmit').click()
    await emailPage.locator('#emailMessage').filter({ hasText: 'email or password' }).waitFor()
    assert.equal(await emailPage.locator('#loginDialog').evaluate(dialog => dialog.open), true, 'Invalid credentials keep the sign-in dialog open')
    assert.equal(await emailPage.locator('#emailPassword').inputValue(), '', 'The password field is cleared after a failed request')
    const resendAction = emailPage.locator('[data-email-mode="resend"]')
    assert.equal(await resendAction.isVisible(), false, 'A generic sign-in error does not offer resend')
    await emailPage.locator('#emailPassword').fill('fixture-unverified')
    await emailPage.locator('#emailSubmit').click()
    await resendAction.waitFor()
    assert.equal(await emailPage.locator('#emailMessage').isVisible(), true, 'An explicit unverified email error offers resend in the message')
    for (const mode of ['register', 'resend', 'reset']) {
      if (mode === 'reset') await emailPage.locator('#authLoginTab').click()
      await emailPage.locator(`[data-email-mode="${mode}"]`).click()
      if (mode !== 'reset') await emailPage.locator('#emailPassword').fill('fixture-password')
      await emailPage.locator('#emailSubmit').click()
      await emailPage.locator('#emailMessage').filter({ hasText: 'inbox' }).waitFor()
      assert.equal(requests.at(-1).path, `/api/auth/email/${mode}`)
      assert.equal('password' in requests.at(-1).body, mode !== 'reset', 'Password reset sends only an email address')
      assert.equal(await resendAction.isVisible(), mode === 'register', 'Only the registration response offers resend')
    }
    assert.deepEqual(await emailPage.evaluate(() => [...(window.__i18nMissing || [])]), [], 'Every email form mode has English copy')
    assert.equal(await emailPage.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    await emailPage.screenshot({ path: join(out, 'mobile-email-sign-in-en.png') })
    pass('email controls follow configuration; register, resend, reset and failed sign-in use real forms')
    const loginGates = [Promise.withResolvers(), Promise.withResolvers()]
    let gateIndex = 0
    const holdLogin = route => { loginGates[gateIndex++].resolve(route) }
    await emailPage.route('**/api/auth/email/login', holdLogin)
    try {
      await emailPage.locator('#loginCancel').click()
      await emailPage.locator('#loginBtn').click()
      await emailPage.locator('#emailAddress').fill('browser@example.test')
      await emailPage.locator('#emailPassword').fill('wrong-password')
      await emailPage.locator('#emailSubmit').click()
      const firstLogin = await loginGates[0].promise
      const firstForm = await emailPage.locator('#emailForm').elementHandle()
      await emailPage.locator('#loginCancel').click()
      await emailPage.locator('#loginBtn').click()
      await emailPage.locator('#emailAddress').fill('browser@example.test')
      await emailPage.locator('#emailPassword').fill('wrong-password')
      await emailPage.locator('#emailSubmit').click()
      const secondLogin = await loginGates[1].promise
      const failedLogin = { status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'email-login-failed', message: '邮箱或密码有误，或此账号暂时无法登录。' }) }
      await firstLogin.fulfill(failedLogin)
      await emailPage.waitForFunction(form => form.getAttribute('aria-busy') === 'false', firstForm)
      assert.deepEqual(await emailPage.locator('#emailForm').evaluate(form => ({
        busy: form.getAttribute('aria-busy'),
        submitDisabled: form.querySelector('#emailSubmit').disabled,
        toggleDisabled: form.querySelector('#emailPasswordToggle').disabled,
        tabsDisabled: [...document.querySelectorAll('[data-auth-tab]')].every(tab => tab.disabled),
      })), { busy: 'true', submitDisabled: true, toggleDisabled: true, tabsDisabled: true }, 'An old response cannot enable a newer dialog request')
      await secondLogin.fulfill(failedLogin)
      await emailPage.waitForFunction(() => document.querySelector('#emailForm').getAttribute('aria-busy') === 'false')
      assert.equal(await emailPage.locator('#emailPassword').inputValue(), '')
      assert.equal(await emailPage.locator('#emailSubmit').isEnabled(), true)
      await firstForm.dispose()
    } finally { await emailPage.unroute('**/api/auth/email/login', holdLogin) }
    pass('late responses from a closed dialog cannot enable a new pending form')
    await emailPage.locator('#emailPassword').fill('fixture-password')
    await emailPage.locator('#emailSubmit').click()
    await emailPage.locator('#acctBtn').waitFor()
    assert.equal(await emailPage.locator('#acctBtn .nm').textContent(), 'Email user', 'Account labels show display names')
    const openSwitch = async () => {
      await emailPage.locator('#acctBtn').click()
      await emailPage.locator('#switchAccountBtn').click()
    }
    await openSwitch()
    assert.equal(await emailPage.locator('#loginTitle').textContent(), 'Switch account')
    const switchUrl = new URL(await emailPage.locator('#loginDialog a[href*="api/auth/google"]').getAttribute('href'), app.url)
    assert.equal(switchUrl.searchParams.get('switch'), '1')
    await emailPage.locator('#loginCancel').click()
    assert.equal(await emailPage.locator('#acctBtn .nm').textContent(), 'Email user')
    await openSwitch()
    await emailPage.locator('#emailAddress').fill('another@example.test')
    await emailPage.locator('#emailPassword').fill('wrong-password')
    await emailPage.locator('#emailSubmit').click()
    await emailPage.locator('#emailMessage').filter({ hasText: 'email or password' }).waitFor()
    await emailPage.locator('#loginCancel').click()
    assert.equal(await emailPage.locator('#acctBtn .nm').textContent(), 'Email user')
    pass('cancelled and unsuccessful account switches preserve the current sign-in')
    await emailPage.goto(app.url + 'me/?lang=en#account')
    await emailPage.locator('#deletePassword').waitFor()
    await emailPage.waitForFunction(() => document.querySelector('#works .cc-wall')?.style.backgroundImage.includes('blob:'))
    await emailPage.waitForFunction(() => {
      const image = document.querySelector('#works .cc-stk-front img')
      return image?.src.startsWith('blob:') && image.complete && image.naturalWidth > 0
    })
    const ownerMedia = requests.filter(request => request.path.startsWith('/api/media/'))
    assert.ok(ownerMedia.length >= 2, 'The owner preview requests both the background and sticker')
    assert.equal(ownerMedia.every(request => request.headers.authorization === `Bearer ${fixtureToken}` && request.headers.cookie?.includes('hs_session=email-browser')), true, 'Private owner preview media always carries both the cookie and bearer token')
    assert.equal(await emailPage.locator('#deletePassword').getAttribute('type'), 'password')
    assert.equal(await emailPage.locator('#deletePassword').getAttribute('autocomplete'), 'current-password')
    assert.ok(await emailPage.locator('#emailVerification').isVisible(), 'An unverified email account explains its write restriction')
    await emailPage.locator('[data-tab="profile"]').click()
    await emailPage.locator('#profileSave').click()
    await emailPage.locator('#profileMessage').filter({ hasText: 'verify your email' }).waitFor()
    assert.equal(requests.findLast(request => request.path === '/api/me/profile').headers.authorization, `Bearer ${fixtureToken}`)
    assert.ok(requests.findLast(request => request.path === '/api/me').headers.cookie.includes('hs_session=email-browser'))
    assert.equal(await emailPage.evaluate(() => JSON.stringify({ local: { ...localStorage }, url: location.href, dom: document.body.innerHTML }).includes('isolated.browser.token')), false, 'Tokens never enter persistent local storage, URLs or the DOM')
    assert.equal(await emailPage.evaluate(() => JSON.stringify({ ...sessionStorage }).includes('fixture-password')), false, 'Passwords never enter session storage')
    assert.deepEqual(await emailPage.evaluate(() => [...(window.__i18nMissing || [])]), [])
    assert.equal(await emailPage.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    await emailPage.screenshot({ path: join(out, 'mobile-email-account-en.png'), fullPage: true })
    pass('email sessions survive navigation, send cookie plus bearer and explain verification restrictions without token leaks')
    await emailPage.locator('[data-tab="account"]').click()
    await emailPage.locator('#confirm').fill('firebase-browser')
    await emailPage.locator('#deletePassword').fill('wrong-password')
    await emailPage.locator('#del').click()
    await emailPage.locator('#delErr').waitFor({ state: 'visible' })
    assert.ok(emailPage.url().includes('/me/'), 'Failed reauthentication never redirects')
    assert.equal(await emailPage.locator('#deletePassword').inputValue(), '')
    rejectDelete = false
    // Failed deletion must preserve this session for another password attempt.
    await emailPage.locator('#deletePassword').fill('fixture-password')
    await emailPage.locator('#del').click()
    await emailPage.waitForURL(url => url.pathname === '/')
    assert.equal(requests.findLast(request => request.method === 'DELETE' && request.path === '/api/me').body.confirm, 'firebase-browser')
    assert.equal(await emailPage.evaluate(() => JSON.stringify({ ...sessionStorage }).includes('isolated.browser.token')), false)
    pass('email deletion requires the current password, preserves failed attempts and clears the token only on success')
    // Re-sign in verified, then check logout and switching to a legacy identity.
    verified = true
    await emailPage.locator('#loginBtn').click()
    await emailPage.locator('#emailAddress').fill('browser@example.test')
    await emailPage.locator('#emailPassword').fill('fixture-password')
    await emailPage.locator('#emailSubmit').click()
    await emailPage.locator('#acctBtn').waitFor()
    await emailPage.goto(app.url + 'me/?lang=en#account')
    await emailPage.locator('#emailVerification').filter({ hasText: 'Email verified.' }).waitFor()
    assert.equal(await emailPage.locator('#emailVerification button').count(), 0, 'Verified accounts do not prompt for another verification email')
    admin = true
    const adminMediaStart = requests.length
    await emailPage.goto(app.url + 'review/?lang=en')
    await emailPage.waitForFunction(() => [...document.querySelectorAll('#queue .cc-wall')].length === 3 && [...document.querySelectorAll('#queue .cc-wall')].every(wall => wall.style.backgroundImage.includes('blob:')))
    await emailPage.waitForFunction(() => [...document.querySelectorAll('#queue .cc-stk-front img')].length === 3 && [...document.querySelectorAll('#queue .cc-stk-front img')].every(image => image.src.startsWith('blob:') && image.complete && image.naturalWidth > 0))
    const adminMedia = requests.slice(adminMediaStart).filter(request => request.path.startsWith('/api/media/'))
    assert.ok(adminMedia.length >= 2, 'Administrator queue previews request protected media')
    assert.equal(adminMedia.every(request => request.headers.authorization === `Bearer ${fixtureToken}` && request.headers.cookie?.includes('hs_session=email-browser')), true)
    assert.deepEqual(await emailPage.evaluate(() => [...(window.__i18nMissing || [])]), [])
    assert.equal(await emailPage.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    await emailPage.screenshot({ path: join(out, 'mobile-email-admin-preview-en.png'), fullPage: true })
    pass('email administrator queue and comparison previews fetch private backgrounds and stickers as cookie-plus-bearer blobs')
    admin = false
    await emailPage.goto(app.url + 'me/?lang=en#account')
    await emailPage.locator('#logout').waitFor()
    await emailPage.locator('#logout').click()
    await emailPage.waitForURL(url => url.pathname === '/')
    assert.equal(await emailPage.evaluate(() => JSON.stringify({ ...sessionStorage }).includes('isolated.browser.token')), false)
    pass('verified email accounts display their status and logout clears the tab session')
    await emailPage.locator('#loginBtn').click()
    await emailPage.locator('#emailAddress').fill('browser@example.test')
    await emailPage.locator('#emailPassword').fill('fixture-password')
    await emailPage.locator('#emailSubmit').click()
    await emailPage.locator('#acctBtn').waitFor()
    assert.equal(await emailPage.evaluate(async () => {
      const client = await import('./assets/firebase-client.js')
      return 'Authorization' in client.emailAuthHeaders('https://external.invalid/api/me')
    }), false, 'A token is never attached to a different origin')
    const externalRequest = await emailPage.evaluate(async () => {
      const originalFetch = window.fetch
      let recorded
      window.fetch = async (url, init) => { recorded = { url, authorization: new Headers(init?.headers).get('authorization'), credentials: init?.credentials }; return new Response('{}', { headers: { 'content-type': 'application/json' } }) }
      try { const { api } = await import('./assets/site.js'); await api('https://external.invalid/', 'api/me'); return recorded }
      finally { window.fetch = originalFetch }
    })
    assert.deepEqual(externalRequest, { url: 'https://external.invalid/api/me', authorization: null, credentials: 'same-origin' }, 'The API request builder never attaches an email token to external requests')
    await emailPage.evaluate(async () => {
      const originalNow = Date.now
      Date.now = () => originalNow() + 3600_001
      try { const { api } = await import('./assets/site.js'); await api('./', 'api/me') }
      finally { Date.now = originalNow }
    })
    assert.equal(requests.findLast(request => request.path === '/api/me').headers.authorization, undefined, 'An expired email token is removed before the next request')
    await emailPage.reload()
    await emailPage.locator('#loginBtn').click()
    await emailPage.locator('#emailAddress').fill('browser@example.test')
    await emailPage.locator('#emailPassword').fill('fixture-password')
    await emailPage.locator('#emailSubmit').click()
    await emailPage.locator('#acctBtn').waitFor()
    revoked = true
    await emailPage.reload()
    await emailPage.locator('#loginBtn').waitFor()
    assert.equal(await emailPage.evaluate(() => JSON.stringify({ ...sessionStorage }).includes('isolated.browser.token')), false, 'A rejected email identity clears the old token')
    assert.equal(requests.some(request => /refresh|securetoken/.test(request.path)), false, 'Email sessions never silently refresh')
    pass('expired and revoked email sessions require a new sign-in and never send bearer tokens across origins')
    await emailPage.locator('#loginBtn').click()
    await emailPage.evaluate(async () => {
      const { saveEmailAuth } = await import('./assets/firebase-client.js')
      saveEmailAuth({ idToken: 'isolated.browser.token', expiresAt: Date.now() + 3600_000 })
    })
    await emailPage.locator('#loginDialog a[href*="api/auth/google"]').click()
    await emailPage.waitForURL(url => url.pathname === '/api/auth/google')
    assert.equal(await emailPage.evaluate(() => JSON.stringify({ ...sessionStorage }).includes('isolated.browser.token')), true, 'Starting OAuth retains the email token until the replacement identity is confirmed')
    legacy = true
    await emailPage.goto(app.url + 'me/?lang=en#account')
    await emailPage.locator('#acctBtn').filter({ hasText: 'Google user' }).waitFor()
    assert.equal(await emailPage.evaluate(() => JSON.stringify({ ...sessionStorage }).includes('isolated.browser.token')), false, 'A confirmed OAuth identity clears the previous email token')
    assert.equal(await emailPage.locator('#acctBtn .nm').textContent(), 'Google user', 'The header shows the provider display name rather than the generated site handle')
    assert.equal(await emailPage.locator('#deletePassword').count(), 0, 'OAuth accounts keep their original account deletion flow')
    await emailPage.reload()
    await emailPage.locator('#acctBtn').filter({ hasText: 'Google user' }).waitFor()
    assert.equal(requests.findLast(request => request.path === '/api/me').headers.authorization, undefined)
    pass('switching to OAuth clears email credentials and preserves cookie-only account controls')
    legacy = false; signedIn = false
    await emailPage.goto(app.url + '?lang=en')
    await emailPage.locator('#loginBtn').click()
    const blockedStorageStart = requests.length
    await emailPage.evaluate(() => {
      window.__originalSetItem = Storage.prototype.setItem
      Storage.prototype.setItem = () => { throw new DOMException('Storage unavailable', 'SecurityError') }
    })
    await emailPage.locator('#emailAddress').fill('browser@example.test')
    await emailPage.locator('#emailPassword').fill('fixture-password')
    await emailPage.locator('#emailSubmit').click()
    await emailPage.locator('#emailMessage').filter({ hasText: 'session storage' }).waitFor()
    assert.equal(await emailPage.locator('#loginDialog').evaluate(dialog => dialog.open), true, 'Storage restrictions explain how to sign in without a reload loop')
    assert.equal(await emailPage.locator('#emailPassword').inputValue(), '')
    assert.equal(signedIn, false, 'Storage preflight prevents an unusable session')
    assert.equal(requests.slice(blockedStorageStart).some(request => request.path === '/api/auth/email/login'), false, 'Blocked storage is detected before credentials are submitted')
    await emailPage.screenshot({ path: join(out, 'mobile-email-storage-blocked-en.png'), fullPage: true })
    pass('blocked browser storage produces an actionable sign-in error before creating a session')
    await emailPage.evaluate(() => {
      Storage.prototype.setItem = function (key, value) {
        if (key === 'cc-haha-email-storage-test') return window.__originalSetItem.call(this, key, value)
        throw new DOMException('Storage unavailable after sign-in', 'SecurityError')
      }
    })
    rejectLogout = true
    const failedCleanupStart = requests.length
    await emailPage.locator('#emailPassword').fill('fixture-password')
    await emailPage.locator('#emailSubmit').click()
    await emailPage.locator('#emailMessage').filter({ hasText: 'session storage' }).waitFor()
    await emailPage.locator('#emailMessage').filter({ hasText: 'cleanup failed' }).waitFor()
    assert.equal(await emailPage.locator('#loginDialog').evaluate(dialog => dialog.open), true, 'Failed cleanup cannot appear as successful sign-in')
    assert.equal(await emailPage.locator('#emailPassword').inputValue(), '')
    assert.ok(requests.slice(failedCleanupStart).some(request => request.path === '/api/auth/logout'), 'Storage failure attempts server-side session cleanup')
    const retainedHeaders = await emailPage.evaluate(async () => {
      const { emailAuthHeaders } = await import('./assets/firebase-client.js')
      return emailAuthHeaders('api/me')
    })
    assert.equal('Authorization' in retainedHeaders, false, 'A failed cleanup never retains an unusable token in page memory')
    await emailPage.screenshot({ path: join(out, 'mobile-email-storage-cleanup-failed-en.png'), fullPage: true })
    pass('failed storage cleanup stays visible, clears the password and never falsely completes sign-in')
    rejectLogout = false
    await emailPage.evaluate(async () => { const { api } = await import('./assets/site.js'); await api('./', 'api/auth/logout', { method: 'POST' }) })
  } catch (error) { await failureEvidence(emailPage, error); throw error }
  finally { await context.close() }
}

async function checkAiReviewClient(readerContext, readerPage, ownerId, template, packKey, hash, packBytes) {
  const origin = new URL(app.url).origin
  const adminContext = await isolatedContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  const adminPage = await adminContext.newPage()
  adminPage.on('pageerror', error => errors.push(error.message))
  const db = openSqlite(join(temp, 'data/site.db'))
  const at = new Date().toISOString()
  try {
    for (let index = 0; index < 21; index++) {
      const id = 't-ai-browser-' + String(index).padStart(3, '0')
      await db.run('INSERT INTO themes(id,owner_id,created_at) VALUES (?,?,?)', id, ownerId, at)
      await db.run(`INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at)
        VALUES (?,'1.0.0','pending',?,'cc0','Isolated AI review fixture',?,?,?,?,'[]',?)`, id, 'Pending browser fixture ' + index, packKey, hash, packBytes, JSON.stringify(template), at)
    }
    await readerPage.goto(app.url + 'review/?lang=en')
    await readerPage.locator('#notAdmin').waitFor({ state: 'visible' })
    assert.equal(await readerPage.locator('#view').isVisible(), false, 'Regular accounts cannot see the moderation workspace')
    assert.equal(await readerPage.locator('[data-tab="aiReview"]').count(), 0, 'Regular accounts have no AI review control')
    assert.equal((await readerContext.request.get(app.url + 'api/admin/ai-review-bundle')).status(), 403)
    assert.equal((await readerContext.request.post(app.url + 'api/admin/ai-review-advice', { headers: { origin }, data: { items: [] } })).status(), 403)
    pass('regular accounts cannot see AI review and both administrative AI endpoints enforce HTTP 403')
    const login = await adminContext.request.post(app.url + 'api/auth/dev', { headers: { origin }, data: { login: 'admin' } })
    assert.equal(login.ok(), true)
    assert.equal((await (await adminContext.request.get(app.url + 'api/me')).json()).user.admin, true)
    const decisions = []
    adminPage.on('request', request => { if (/\/api\/admin\/versions\/\d+\/decision$/.test(new URL(request.url()).pathname)) decisions.push(request.url()) })
    await adminPage.goto(app.url + 'review/?lang=en')
    await adminPage.locator('[data-tab="aiReview"]').click()
    await adminPage.waitForFunction(() => document.querySelectorAll('#aiReview .ai-review-list article').length === 20)
    assert.ok(await adminPage.locator('#aiReview').innerText().then(text => text.includes('No AI service is connected')))
    const prompt = await adminPage.locator('#aiReview textarea[readonly]').inputValue()
    assert.ok(prompt.includes('untrusted') && prompt.includes('manual') && prompt.includes('packSha256'), 'The export prompt retains evidence limits and the return format')
    const [download] = await Promise.all([adminPage.waitForEvent('download'), adminPage.getByRole('button', { name: 'Export this page as JSON', exact: true }).click()])
    assert.equal(await download.failure(), null)
    const packet = JSON.parse(await readFile(await download.path(), 'utf8'))
    assert.equal(packet.total, 21)
    assert.equal(packet.items.length, 20, 'Export is explicitly limited to the current page')
    assert.equal(packet.items.every(item => new URL(item.packUrl).origin === origin && item.packSha256 === hash), true)
    await adminPage.getByRole('button', { name: 'Next', exact: true }).click()
    await adminPage.waitForFunction(() => document.querySelectorAll('#aiReview .ai-review-list article').length === 1)
    await adminPage.getByRole('button', { name: 'Previous', exact: true }).click()
    await adminPage.waitForFunction(() => document.querySelectorAll('#aiReview .ai-review-list article').length === 20)
    pass('administrator AI exports contain only the selected page, retain moderation instructions and paginate 21 pending fixtures')
    const item = packet.items[0]
    const advice = { items: [{ versionId: item.versionId, packSha256: item.packSha256, recommendation: 'approve', reasons: ['A human must verify the image and asset rights before publication.'] }] }
    const imported = adminPage.locator('#aiReview textarea:not([readonly])')
    const save = adminPage.getByRole('button', { name: 'Import advice for manual review', exact: true })
    await imported.fill('```json\n' + JSON.stringify(advice) + '\n```')
    await save.click()
    await adminPage.locator('#aiReview .community-message').filter({ hasText: 'without Markdown fences' }).waitFor()
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM ai_review_advice')).n, 0, 'Invalid fenced JSON is rejected before persistence')
    const stale = structuredClone(advice); stale.items[0].packSha256 = 'f'.repeat(64)
    assert.equal((await adminContext.request.post(app.url + 'api/admin/ai-review-advice', { headers: { origin }, data: stale })).status(), 409)
    await adminPage.locator('#aiReview input[type="file"]').setInputFiles({ name: 'isolated-ai-advice.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(advice)) })
    await adminPage.locator('#aiReview .community-message').filter({ hasText: 'File loaded' }).waitFor()
    assert.deepEqual(JSON.parse(await imported.inputValue()), advice)
    const auditBefore = await db.get('SELECT COUNT(*) AS n FROM audit')
    await save.click()
    await adminPage.locator('#aiReview .community-message').filter({ hasText: 'Saved 1 suggestions' }).waitFor()
    await adminPage.locator(`#ai-review-${item.versionId} .ai-review-verdict`).filter({ hasText: 'pending manual confirmation' }).waitFor()
    const state = await db.get('SELECT v.status,v.reviewed_at,t.status AS theme_status,t.current_version_id FROM versions v JOIN themes t ON t.id=v.theme_id WHERE v.id=?', item.versionId)
    assert.deepEqual(state, { status: 'pending', reviewed_at: null, theme_status: 'unlisted', current_version_id: null })
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM audit')).n, auditBefore.n, 'Importing advice never records a moderation decision')
    assert.equal((await db.get('SELECT recommendation FROM ai_review_advice WHERE version_id=?', item.versionId)).recommendation, 'approve')
    assert.deepEqual(decisions, [], 'The advice UI never sends an approve or reject decision request')
    assert.equal((await readerContext.request.get(app.url + 'api/themes/' + item.themeId)).status(), 404, 'Advice does not publish the private pending work')
    assert.deepEqual(await adminPage.evaluate(() => [...(window.__i18nMissing || [])]), [])
    await adminPage.evaluate(() => scrollTo(0, 0))
    await adminPage.screenshot({ path: join(out, 'desktop-ai-review-advice-en.png'), fullPage: true })
    await adminPage.setViewportSize({ width: 390, height: 844 })
    assert.equal(await adminPage.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'The AI review workspace fits a mobile viewport')
    await adminPage.evaluate(() => scrollTo(0, 0))
    await adminPage.screenshot({ path: join(out, 'mobile-ai-review-advice-en.png'), fullPage: true })
    await adminPage.getByRole('button', { name: 'Return to the pending queue', exact: true }).click()
    assert.equal(await adminPage.locator('#queue [data-decide="approve"]').count(), 21, 'Suggestions remain in the manual moderation queue')
    pass('administrator imports reject invalid/stale JSON, save advice and keep every version pending until a separate human decision')
  } catch (error) { await failureEvidence(adminPage, error); throw error }
  finally { db.close(); await adminContext.close() }
}
async function checkUserAdministration(readerContext, readerPage, template, packKey, hash, packBytes) {
  const adminContext = await isolatedContext({ viewport: { width: 1280, height: 800 } })
  const targetContext = await isolatedContext()
  const adminPage = await adminContext.newPage()
  adminPage.on('pageerror', error => errors.push(error.message))
  const db = openSqlite(join(temp, 'data/site.db')), origin = new URL(app.url).origin
  const signIn = (context, login) => context.request.post(app.url + 'api/auth/dev', { headers: { origin }, data: { login } })
  try {
    assert.equal((await signIn(adminContext, 'admin')).status(), 200)
    assert.equal((await signIn(targetContext, 'moderation-target')).status(), 200)
    const admin = (await (await adminContext.request.get(app.url + 'api/me')).json()).user
    const target = (await (await targetContext.request.get(app.url + 'api/me')).json()).user
    assert.equal(admin.admin, true)
    await db.run('UPDATE users SET name=? WHERE id=?', '<img src=x onerror=alert(1)>', target.id)
    const at = new Date().toISOString()
    for (let index = 0; index < 22; index++) await db.run('INSERT INTO users(login,name,dev,created_at) VALUES(?,?,1,?)', 'dev-moderation-list-' + index, 'List fixture ' + index, at)
    const work = 't-user-admin-browser'
    await db.run('INSERT INTO themes(id,owner_id,status,created_at) VALUES(?,?,?,?)', work, target.id, 'listed', at)
    await db.run(`INSERT INTO versions(theme_id,version,status,name,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at,reviewed_at)
      VALUES(?,'1.0.0','approved','Moderation browser fixture','cc0','Isolated moderation fixture',?,?,?,?,'[]',?,?)`, work, packKey, hash, packBytes, JSON.stringify(template), at, at)
    await db.run('UPDATE themes SET current_version_id=(SELECT id FROM versions WHERE theme_id=?) WHERE id=?', work, work)
    await readerPage.goto(app.url + 'review/?lang=en')
    await readerPage.locator('#notAdmin').waitFor({ state: 'visible' })
    assert.equal(await readerPage.locator('#review-users-tab').count(), 0)
    assert.equal((await readerContext.request.get(app.url + 'api/admin/users')).status(), 403)
    await adminPage.goto(app.url + 'review/?lang=en')
    await adminPage.locator('#review-users-tab').click()
    await adminPage.waitForFunction(() => document.querySelectorAll('#user-admin-list [data-user-id]').length === 20)
    assert.equal(await adminPage.locator('#user-admin-next').isEnabled(), true)
    await adminPage.locator('#user-admin-next').click()
    await adminPage.waitForFunction(() => !document.querySelector('#user-admin-prev').disabled)
    await adminPage.locator('#user-admin-search').fill(admin.login)
    const protectedRow = adminPage.locator(`[data-user-id="${admin.id}"]`)
    await protectedRow.waitFor()
    assert.equal(await protectedRow.locator('[data-user-action]:enabled').count(), 0)
    await adminPage.locator('#user-admin-search').fill('moderation-target')
    const row = adminPage.locator(`[data-user-id="${target.id}"]`)
    await row.waitFor()
    assert.ok((await row.textContent()).includes('<img src=x onerror=alert(1)>'))
    assert.equal(await row.locator('img').count(), 0, 'User display names remain plain text')
    await row.locator('[data-user-action="revoke-sessions"]').click()
    await adminPage.locator('#user-admin-dialog').waitFor({ state: 'visible' })
    await adminPage.locator('#user-admin-confirm').click()
    assert.equal((await (await targetContext.request.get(app.url + 'api/me')).json()).user?.id, target.id)
    await adminPage.locator('#user-admin-dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.equal((await (await targetContext.request.get(app.url + 'api/me')).json()).user?.id, target.id)
    await row.locator('[data-user-action="revoke-sessions"]').click()
    await adminPage.locator('#user-admin-confirm').click()
    await adminPage.locator('#user-admin-confirm').click()
    await adminPage.waitForFunction(() => document.querySelector('#user-admin-message').textContent.includes('signed out on all devices'))
    assert.equal((await (await targetContext.request.get(app.url + 'api/me')).json()).user, null)
    assert.equal((await signIn(targetContext, 'moderation-target')).status(), 200)
    await row.locator('[data-user-action="ban"]').click()
    await adminPage.locator('#user-admin-reason').fill('Isolated browser moderation')
    await adminPage.locator('#user-admin-confirm').click()
    await adminPage.locator('#user-admin-confirm').click()
    await row.locator('[data-user-action="unban"]').waitFor()
    assert.equal((await (await targetContext.request.get(app.url + 'api/me')).json()).user, null)
    assert.equal((await signIn(targetContext, 'moderation-target')).status(), 403)
    await adminPage.locator('#user-admin-status').selectOption('banned')
    await adminPage.waitForFunction(() => document.querySelectorAll('#user-admin-list [data-user-id]').length === 1)
    await adminPage.evaluate(() => scrollTo(0, 0))
    await adminPage.screenshot({ path: join(out, 'desktop-user-management-en.png'), fullPage: true })
    await adminPage.setViewportSize({ width: 390, height: 844 })
    assert.equal(await adminPage.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    await adminPage.locator('#review-users-tab').scrollIntoViewIfNeeded()
    await adminPage.evaluate(() => scrollTo(0, 0))
    await adminPage.screenshot({ path: join(out, 'mobile-user-management-en.png'), fullPage: true })
    await row.locator('[data-user-action="unban"]').click()
    await adminPage.locator('#user-admin-confirm').click()
    await adminPage.locator('#user-admin-confirm').click()
    await adminPage.waitForFunction(() => document.querySelector('#user-admin-message').textContent.includes('User unbanned'))
    assert.equal((await (await targetContext.request.get(app.url + 'api/me')).json()).user, null)
    assert.equal((await signIn(targetContext, 'moderation-target')).status(), 200)
    pass('administrator user search, pagination, protection, session revocation and ban/unban work through real UI and API')
    await readerPage.goto(app.url + 'theme/?lang=en&id=' + work)
    await readerPage.waitForFunction(() => document.querySelector('#kick').textContent === 'Community')
    assert.equal(await readerPage.locator('#detail-remove').count(), 0)
    await adminPage.setViewportSize({ width: 1280, height: 800 })
    await adminPage.goto(app.url + 'theme/?lang=en&id=official-astral')
    await adminPage.waitForFunction(() => document.querySelector('#kick').textContent === 'Official theme')
    assert.equal(await adminPage.locator('#detail-remove').count(), 0)
    await adminPage.goto(app.url + 'theme/?lang=en&id=' + work)
    await adminPage.locator('#detail-remove').click()
    await adminPage.locator('#detail-remove-reason').fill('Isolated direct removal')
    await adminPage.screenshot({ path: join(out, 'desktop-direct-removal-en.png'), fullPage: true })
    await adminPage.locator('#detail-remove-confirm').click()
    await adminPage.locator('#restore').waitFor()
    assert.equal((await readerContext.request.get(app.url + 'api/themes/' + work)).status(), 410)
    await adminPage.locator('#restore').click()
    await adminPage.locator('#detail-remove').waitFor()
    assert.equal((await readerContext.request.get(app.url + 'api/themes/' + work)).status(), 200)
    assert.deepEqual(await adminPage.evaluate(() => [...(window.__i18nMissing || [])]), [])
    pass('administrators directly remove and restore community works; ordinary users and official works have no remove control')
    await adminPage.goto(app.url + 'review/?lang=en')
    await adminPage.locator('#review-users-tab').click()
    await adminPage.locator('#user-admin-search').fill('moderation-target')
    await row.locator('[data-user-action="delete"]').click()
    await adminPage.locator('#user-admin-reason').fill('Isolated browser deletion')
    await adminPage.locator('#user-admin-confirm').click()
    const confirmId = adminPage.locator('#user-admin-confirm-id')
    await confirmId.fill(String(target.id + 1))
    await adminPage.locator('#user-admin-confirm').click()
    await adminPage.locator('#user-admin-dialog').getByRole('alert').waitFor({ state: 'visible' })
    assert.equal((await readerContext.request.get(app.url + 'api/themes/' + work)).status(), 200)
    assert.equal((await (await targetContext.request.get(app.url + 'api/me')).json()).user?.id, target.id)
    await confirmId.fill(String(target.id))
    await adminPage.locator('#user-admin-confirm').click()
    await adminPage.waitForFunction(() => document.querySelector('#user-admin-message').textContent.includes('Account deleted'))
    assert.equal(await row.count(), 0)
    assert.equal((await readerContext.request.get(app.url + 'api/themes/' + work)).status(), 404)
    assert.equal((await (await targetContext.request.get(app.url + 'api/me')).json()).user, null)
    pass('account deletion requires a second step and the exact user ID, then removes the account and its work')
  } catch (error) { await failureEvidence(adminPage, error); throw error }
  finally { db.close(); await adminContext.close(); await targetContext.close() }
}

try {
  await mkdir(out, { recursive: true })
  await rm(join(out, 'results.json'), { force: true })
  const site = join(temp, 'site')
  await cp(join(root, 'dist/site'), site, { recursive: true })
  await cp(join(root, 'apps/web'), site, { recursive: true, filter: source => !source.endsWith('README.md') && !source.includes(`${join('apps', 'web', 'data')}`) })
  app = await start({ ...readSettings(['--dev'], {}), port: 0, dataDir: join(temp, 'data'), siteDir: site })
  browser = await chromium.launch(launchOptions())
  await checkEmailClient()
  const context = await isolatedContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(app.url)
  const origin = new URL(app.url).origin
  const login = await context.request.post(app.url + 'api/auth/dev', { headers: { origin }, data: { login: 'reader' } })
  assert.equal(login.ok(), true, 'Local development sign-in succeeds with a same-origin request')
  const me = (await (await context.request.get(app.url + 'api/me')).json()).user
  const other = await isolatedContext()
  await other.request.post(app.url + 'api/auth/dev', { headers: { origin }, data: { login: 'author' } })
  const otherUser = (await (await other.request.get(app.url + 'api/me')).json()).user
  // More than 100 approved fixtures reveal fixed-size catalog truncation. Their
  // bytes and preview data come from a real local pack; all rows live in temp.
  const catalog = JSON.parse(await readFile(join(site, 'data/catalog.json'), 'utf8'))
  const template = catalog.themes.find(entry => entry.id === 'official-astral')
  const pack = await readFile(join(site, template.pack.url))
  const hash = createHash('sha256').update(pack).digest('hex'), packKey = `packs/${hash}.zip`
  await fileBlobs(join(temp, 'data/files')).put(packKey, new Uint8Array(pack))
  const db = openSqlite(join(temp, 'data/site.db'))
  try {
    // Exercise the actual account avatar DOM with the response CSP. Interception
    // supplies local bytes, so no request reaches any external avatar host.
    const avatarImage = await readFile(join(root, 'apps/web/assets/favicon.svg'))
    for (const host of ['avatars.githubusercontent.com', 'googleusercontent.com', 'lh3.googleusercontent.com', 'pbs.twimg.com']) {
      const target = `https://${host}/avatar-check.svg`
      let requests = 0
      await context.route(target, route => { requests++; return route.fulfill({ contentType: 'image/svg+xml', body: avatarImage }) })
      await db.run('UPDATE users SET avatar_url=? WHERE id=?', target, me.id)
      await page.goto(app.url + 'me/?lang=en&avatarCheck=' + encodeURIComponent(host) + '#profile')
      await page.locator('#acct img').waitFor()
      await page.waitForFunction(target => {
        const image = document.querySelector('#acct img')
        return image?.currentSrc === target && image.complete && image.naturalWidth > 0
      }, target)
      assert.equal(requests, 1, `CSP permits the trusted ${host} avatar image`)
      await context.unroute(target)
    }
    const untrusted = 'https://lh3.googleusercontent.com.evil.invalid/avatar-check.svg'
    let untrustedRequests = 0
    await context.route(untrusted, route => { untrustedRequests++; return route.abort() })
    await db.run('UPDATE users SET avatar_url=? WHERE id=?', untrusted, me.id)
    await page.goto(app.url + 'me/?lang=en&avatarCheck=untrusted#profile')
    await page.locator('#acct img').waitFor()
    await page.waitForFunction(() => {
      const image = document.querySelector('#acct img')
      return image?.complete && image.naturalWidth === 0
    })
    assert.equal(untrustedRequests, 0, 'CSP blocks a deceptive provider suffix before any network request')
    await context.unroute(untrusted)
    await db.run('UPDATE users SET avatar_url=NULL WHERE id=?', me.id)
    pass('real CSP permits trusted provider avatar fixtures and blocks a deceptive domain')
    const at = new Date().toISOString()
    for (let index = 0; index < 105; index++) {
      const id = 't-browser-' + String(index).padStart(3, '0'), name = 'Browser fixture ' + String(index).padStart(3, '0')
      await db.run('INSERT INTO themes(id,owner_id,status,created_at) VALUES (?,?,?,?)', id, otherUser.id, 'listed', at)
      await db.run(`INSERT INTO versions(theme_id,version,status,name,description,tags,license,source_note,pack_key,pack_sha256,pack_bytes,summary,checks,submitted_at,reviewed_at)
        VALUES (?,'1.0.0','approved',?,'Browser regression fixture','["browser-fixture"]','cc0','Isolated browser regression',?,?,?,?,'[]',?,?)`, id, name, packKey, hash, pack.length, JSON.stringify(template), at, at)
      await db.run('UPDATE themes SET current_version_id=(SELECT id FROM versions WHERE theme_id=?) WHERE id=?', id, id)
    }
  } finally { db.close() }
  await checkAiReviewClient(context, page, otherUser.id, template, packKey, hash, pack.length)
  await checkUserAdministration(context, page, template, packKey, hash, pack.length)
  await page.goto(app.url + '?lang=zh')
  await page.locator('#communityWorks[data-observed="true"]').waitFor({ state: 'attached' })
  await page.locator('#communityWorks').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelectorAll('#communityWorks .card').length === 6)
  assert.equal((await (await context.request.get(app.url + 'api/themes/t-browser-000/stats')).json()).stats.views, 0)
  pass('homepage displays real API works without counting list exposure as a view')
  await page.goto(app.url + 'themes/?src=community&lang=zh')
  await page.waitForFunction(() => document.querySelectorAll('#cards > .card').length === 24)
  await page.locator('#communityPaging .community-more').click()
  await page.waitForFunction(() => document.querySelectorAll('#cards > .card').length === 48)
  await page.locator('#q').fill('Browser fixture 104')
  await page.waitForFunction(() => document.querySelectorAll('#cards > .card').length === 1 && document.querySelector('#cards .card-meta > b').textContent === 'Browser fixture 104')
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot({ path: join(out, 'desktop-community-search.png'), fullPage: true })
  pass('server search reaches beyond 100 works and load-more appends the next page')
  await page.goto(app.url + 'theme/?id=official-astral')
  await page.locator('#socialRow').waitFor({ state: 'visible' })
  await page.locator('#like').click()
  await page.waitForFunction(() => document.querySelector('#like').getAttribute('aria-pressed') === 'true')
  assert.equal(await page.locator('#fav').getAttribute('aria-pressed'), 'false')
  await page.locator('#fav').click()
  await page.waitForFunction(() => document.querySelector('#fav').getAttribute('aria-pressed') === 'true')
  await page.locator('#like').click()
  await page.waitForFunction(() => document.querySelector('#like').getAttribute('aria-pressed') === 'false')
  assert.equal(await page.locator('#fav').getAttribute('aria-pressed'), 'true')
  pass('likes and favorites remain independent')
  const payload = '<img src=x onerror="window.commentExecuted=true"> plain text'
  await page.locator('#commentBody').fill(payload)
  await page.locator('#commentSend').click()
  await page.locator('.comment-body').filter({ hasText: payload }).waitFor()
  assert.equal(await page.locator('.comment-body img').count(), 0)
  assert.equal(await page.evaluate(() => window.commentExecuted === true), false)
  await page.locator('[data-comment-delete]').click()
  await page.waitForFunction(() => document.querySelectorAll('.comment-body').length === 0)
  pass('comments render as plain text and author deletion removes them')
  // A real community detail and ZIP request exercise notifications and avoid
  // adding a second client-side download count for community packs.
  await page.goto(app.url + 'theme/?id=t-browser-104')
  await page.locator('#commentBody').fill('A notification for the work owner')
  await page.locator('#commentSend').click()
  await page.locator('.comment-body').filter({ hasText: 'A notification for the work owner' }).waitFor()
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()])
  assert.equal(await download.failure(), null)
  const workStats = (await (await context.request.get(app.url + 'api/themes/t-browser-104/stats')).json()).stats
  assert.equal(workStats.downloads, 1)
  assert.equal(workStats.views, 1)
  const ownerPage = await other.newPage()
  await ownerPage.goto(app.url + 'me/#notifications')
  await ownerPage.locator('[data-panel="notifications"] .comment-body').filter({ hasText: 'A notification for the work owner' }).waitFor()
  await ownerPage.locator('[data-panel="notifications"] button').filter({ hasText: /已读|Mark as read/ }).click()
  assert.ok((await (await other.request.get(app.url + 'api/me/notifications')).json()).items[0].readAt)
  pass('community ZIP counts once and private owner notification can be marked read')
  // Let the first rankings request fail while the community service is healthy.
  await page.route('**/api/rankings?**', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.goto(app.url + 'themes/?period=week&metric=likes#rankings')
  const rankingBox = page.locator('#rankings')
  const retryRanking = rankingBox.getByRole('button', { name: /重试|Retry/ })
  await retryRanking.click()
  await page.waitForFunction(() => document.querySelector('#rankings').dataset.period === 'week')
  assert.equal(await retryRanking.isVisible(), false)
  assert.equal(await page.locator('.site-nav [aria-current]').getAttribute('data-nav'), 'rankings')
  pass('rankings recover in place from a failed request and keep the requested period')
  await page.locator('#rankPeriod').selectOption('month')
  await page.locator('#rankMetric').selectOption('downloads')
  await page.waitForFunction(() => document.querySelector('#rankings').dataset.period === 'month' && document.querySelector('#rankings').dataset.metric === 'downloads')
  await page.locator('#rankings').scrollIntoViewIfNeeded()
  await page.evaluate(() => scrollBy(0, -120))
  await page.screenshot({ path: join(out, 'desktop-rankings.png') })
  for (const period of ['day', 'week', 'month', 'all']) {
    await page.locator('#rankPeriod').selectOption(period)
    await page.waitForFunction(value => document.querySelector('#rankings').dataset.period === value, period)
  }
  pass('day, week, month and all-time rankings show a real selected metric')
  await page.goto(app.url + 'me/#profile')
  await page.locator('#nickname').fill('Reader profile')
  await page.locator('#bio').fill('A local test biography')
  await page.locator('#profileSave').click()
  await page.waitForFunction(() => document.querySelector('#profileMessage').textContent.length > 0)
  assert.equal((await (await context.request.get(app.url + `api/profiles/${me.id}`)).json()).profile.nickname, 'Reader profile')
  await page.goto(app.url + 'collections/')
  await page.locator('#collectionNew').click()
  await page.locator('#collectionTitle').fill('Local collection')
  await page.locator('#collectionVisibility').selectOption('public')
  await page.locator('#collectionSave').click()
  await page.locator('.collection-link').filter({ hasText: 'Local collection' }).waitFor()
  await page.goto(app.url + 'theme/?id=official-astral')
  await page.locator('#addCollection').click()
  await page.locator('[data-collection-item]').click()
  await page.waitForFunction(() => document.querySelector('[data-collection-item]').getAttribute('aria-pressed') === 'true')
  await page.goto(app.url + `author/?id=${otherUser.id}`)
  await page.locator('#followAuthor').click()
  await page.waitForFunction(() => document.querySelector('#followAuthor').getAttribute('aria-pressed') === 'true')
  assert.equal((await (await context.request.get(app.url + `api/profiles/${otherUser.id}`)).json()).profile.followed, true)
  // Owner-only visibility and write permissions are enforced by the API too.
  const privateResponse = await context.request.post(app.url + 'api/collections', { headers: { origin }, data: { title: 'Private browser collection' } })
  const privateCollection = (await privateResponse.json()).collection
  assert.equal((await other.request.get(app.url + 'api/collections/' + privateCollection.id)).status(), 404)
  assert.equal((await other.request.patch(app.url + 'api/collections/' + privateCollection.id, { headers: { origin }, data: { visibility: 'public' } })).status(), 404)
  pass('profile, follows, collection membership and private collection permissions')
  await other.close()
  for (const path of ['themes/?lang=en', 'theme/?id=official-astral&lang=en', `author/?id=${me.id}&lang=en`, 'me/?lang=en#profile', 'collections/?lang=en']) {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(app.url + path)
    await page.locator('header .brand').waitFor()
    await page.waitForTimeout(250)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `No mobile overflow: ${path}`)
    assert.deepEqual(await page.evaluate(() => [...(window.__i18nMissing || [])]), [], `Translations: ${path}`)
    await page.evaluate(() => scrollTo(0, 0))
    if (path.startsWith('theme/')) await page.screenshot({ path: join(out, 'mobile-detail-en.png'), fullPage: true })
    if (path.startsWith('me/')) await page.screenshot({ path: join(out, 'mobile-profile-en.png'), fullPage: true })
    if (path.startsWith('collections/')) await page.screenshot({ path: join(out, 'mobile-collections-en.png'), fullPage: true })
  }
  for (const width of [768, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(app.url + 'me/?lang=en#profile')
    await page.locator('#profileSave').waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `No tablet overflow at ${width}px`)
  }
  assert.deepEqual(errors, [])
  pass('English mobile/tablet pages have no overflow, missing translations or browser errors')
  await writeFile(join(out, 'results.json'), JSON.stringify({ verifiedAt: new Date().toISOString(), groupCount: checks.length, checks, errors, screenshots: ['desktop-community-search.png', 'desktop-rankings.png', 'mobile-detail-en.png', 'mobile-profile-en.png', 'mobile-collections-en.png', 'mobile-email-sign-in-en.png', 'mobile-email-account-en.png', 'mobile-email-admin-preview-en.png', 'mobile-email-storage-blocked-en.png', 'mobile-email-storage-cleanup-failed-en.png', 'desktop-ai-review-advice-en.png', 'mobile-ai-review-advice-en.png'] }, null, 2))
  await rm(join(out, 'failure.json'), { force: true })
  await rm(join(out, 'failure.png'), { force: true })
  console.log(`Passed ${checks.length} regression groups; ${errors.length} browser errors. Evidence: ${out}`)
} catch (error) {
  if (page && !page.isClosed() && !error.communityEvidenceSaved) await failureEvidence(page, error)
  throw error
} finally {
  await browser?.close()
  await app?.close()
  assert.ok(resolve(temp).startsWith(resolve(tmpdir()) + sep) && basename(temp).startsWith('cc-haha-community-'), 'Only remove this regression’s temporary folder')
  await rm(temp, { recursive: true, force: true })
}
