import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { buildThemePack, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { Library } from '../src/library.ts'
import { Manager, parsePageMessage } from '../src/manager.ts'
import {
  INBOX_MAX_QUEUE, INBOX_TTL_MS, compareSemverCore, enqueueInstallRequest, inboxDir,
  parseInstallUri, readInbox, resolveAndDownloadInstall,
} from '../src/protocol.ts'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const WEBP = new Uint8Array(Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64'))
const ORIGIN = 'https://cc-haha-skin.com'
const LEGACY_ORIGIN = 'https://cc-haha-skin.cc-haha-skin.workers.dev'

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function makePack(over: Partial<ThemeDesign> = {}, id = 'hs-proto-demo', requiresManager?: string): Promise<Uint8Array> {
  const design: ThemeDesign = {
    mode: 'dark', nh: 250, nc: 0.012, ah: 210, acc: 0.11, radius: 1, overrides: { light: {}, dark: {} },
    background: { fx: 0.5, fy: 0.4, zoom: 1, blur: 4, read: { light: 0.9, dark: 0.8 } },
    name: '协议测试主题', author: 'alice', license: 'cc0', version: '1.2.0', remixOf: null, ...over,
  }
  const files = await buildThemePack(design, { data: WEBP, ext: 'webp' }, { createdAt: '2026-11-24T00:00:00Z', id })
  if (requiresManager) {
    const manifestEntry = files.find(f => f.path === 'manifest.json')!
    const manifest = JSON.parse(new TextDecoder().decode(manifestEntry.data))
    manifest.requires = { manager: requiresManager }
    manifestEntry.data = new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n')
  }
  return writeZip(files)
}

function fakeFetch(routes: Record<string, () => Response | Promise<Response>>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const handler = routes[url]
    if (!handler) return new Response('Not found', { status: 404 })
    return handler()
  }) as typeof fetch
}

describe('protocol URI parsing & inbox queue', () => {
  it('accepts only safe official/community install URIs and rejects forbidden params', () => {
    assert.deepEqual(parseInstallUri('cc-haha-skin://install?id=official-astral'), {
      ok: true, request: { id: 'official-astral', version: null },
    })
    assert.deepEqual(parseInstallUri('cc-haha-skin://install?id=official-harbor&v=1.7.0'), {
      ok: true, request: { id: 'official-harbor', version: '1.7.0' },
    })
    assert.deepEqual(parseInstallUri('cc-haha-skin://install?id=t-abc12345&v=1.2.0'), {
      ok: true, request: { id: 't-abc12345', version: '1.2.0' },
    })
    for (const bad of [
      'https://cc-haha-skin.cc-haha-skin.workers.dev/packs/a.zip',
      'cc-haha-skin://exec?id=official-dawn',
      'cc-haha-skin://install/extra?id=official-dawn',
      'cc-haha-skin://user@install?id=official-dawn',
      'cc-haha-skin://install?id=t-abc12345', // community requires version
      'cc-haha-skin://install?id=../etc/passwd&v=1.0.0',
      'cc-haha-skin://install?id=official-dawn&v=badver',
      'cc-haha-skin://install?id=t-abc12345&v=1.0.0&u=https://evil.example/a.zip',
      'cc-haha-skin://install?id=t-abc12345&v=1.0.0&url=https://evil.example/a.zip',
      'cc-haha-skin://install?id=t-abc12345&v=1.0.0&n=SpoofedName',
      'cc-haha-skin://install?id=t-abc12345&v=1.0.0&name=SpoofedName',
      'cc-haha-skin://install?id=t-abc12345&v=1.0.0&cmd=calc.exe',
      'cc-haha-skin://install?id=t-abc12345&v=1.0.0&file=C:\\Windows\\win.ini',
      'cc-haha-skin://install?id=' + 'a'.repeat(600),
    ]) {
      const r = parseInstallUri(bad)
      assert.equal(r.ok, false, `must reject: ${bad}`)
    }
  })

  it('compares SemVer cores for requires.manager warnings', () => {
    assert.ok(compareSemverCore('0.2.0', '0.1.0') > 0)
    assert.ok(compareSemverCore('0.1.0', '0.1.0') === 0)
    assert.ok(compareSemverCore('0.1.0', '0.1.0-beta.1') > 0)
    assert.ok(compareSemverCore('0.1.0', '1.0.0') < 0)
  })

  it('enqueues atomically, expires after 10 minutes, cleans corrupt files, and caps at 5 items', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skin-inbox-'))
    try {
      const t0 = 1_700_000_000_000
      for (let i = 0; i < INBOX_MAX_QUEUE; i++) {
        const res = enqueueInstallRequest(dir, { id: `official-theme-${i}`, version: '1.0.0' }, t0 + i * 1000)
        assert.equal(res.ok, true)
      }
      const overflow = enqueueInstallRequest(dir, { id: 'official-extra', version: '1.0.0' }, t0 + 10_000)
      assert.deepEqual(overflow, { ok: false, code: 'queue-full' })
      // Corrupt file is cleaned up automatically.
      writeFileSync(join(inboxDir(dir), '99999999999999-bad.json'), '{broken')
      const items = readInbox(dir, t0 + 20_000)
      assert.equal(items.length, INBOX_MAX_QUEUE)
      assert.equal(items[0].id, 'official-theme-0')
      // After TTL, all expire and are removed from disk.
      const expired = readInbox(dir, t0 + INBOX_TTL_MS + 60_000)
      assert.equal(expired.length, 0)
      assert.deepEqual(readdirSync(inboxDir(dir)), [])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('bounded same-origin download & pack verification', () => {
  it('downloads and verifies a community pack, flagging requires.manager warnings', async () => {
    const zip = await makePack({}, 'hs-community-ok', '0.9.0')
    const sum = sha256(zip)
    const fetchImpl = fakeFetch({
      [`${ORIGIN}/api/themes/t-community1`]: () => Response.json({
        theme: { id: 't-community1', version: '1.2.0', pack: { url: 'api/themes/t-community1/versions/1.2.0/pack', sha256: sum, bytes: zip.length } },
        versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-community1/versions/1.2.0/pack' }],
      }),
      [`${ORIGIN}/api/themes/t-community1/versions/1.2.0/pack`]: () => new Response(Buffer.from(zip), { status: 200, headers: { 'content-type': 'application/zip' } }),
    })
    const res = await resolveAndDownloadInstall({ id: 't-community1', version: '1.2.0' }, { fetchImpl, managerVersion: '0.1.0' })
    assert.equal(res.ok, true)
    if (!res.ok) return
    assert.equal(res.candidate.name, '协议测试主题')
    assert.equal(res.candidate.author, 'alice')
    assert.equal(res.candidate.packId, 'hs-community-ok')
    assert.equal(res.candidate.sha256, sum)
    assert.equal(res.candidate.requiresManager, '0.9.0')
    assert.equal(res.candidate.requiresWarning, true)
    assert.ok(res.candidate.readability.light.total > 0)
  })

  it('allows same-origin redirects and rejects cross-origin redirects, untrusted origins, SHA mismatch, 404, spoofed official IDs, and oversized files', async () => {
    const zip = await makePack({}, 'hs-redir-ok')
    const sum = sha256(zip)

    // 1. Untrusted origin rejected; legacy workers.dev origin remains allowlisted for transition compatibility
    const badOrigin = await resolveAndDownloadInstall({ id: 'official-dawn', version: '1.7.0' }, { origin: 'https://evil.example' })
    assert.equal(badOrigin.ok, false)
    if (!badOrigin.ok) assert.equal(badOrigin.code, 'origin-not-allowed')
    const legacyOk = await resolveAndDownloadInstall(
      { id: 't-legacy1', version: '1.2.0' },
      {
        origin: LEGACY_ORIGIN,
        fetchImpl: fakeFetch({
          [`${LEGACY_ORIGIN}/api/themes/t-legacy1`]: () => Response.json({
            versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-legacy1/versions/1.2.0/pack' }],
          }),
          [`${LEGACY_ORIGIN}/api/themes/t-legacy1/versions/1.2.0/pack`]: () => new Response(Buffer.from(zip), { status: 200 }),
        }),
      },
    )
    assert.equal(legacyOk.ok, true)

    // 2. Cross-origin redirect
    const xOrigin = await resolveAndDownloadInstall(
      { id: 't-redir1', version: '1.2.0' },
      {
        fetchImpl: fakeFetch({
          [`${ORIGIN}/api/themes/t-redir1`]: () => Response.json({
            versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-redir1/versions/1.2.0/pack' }],
          }),
          [`${ORIGIN}/api/themes/t-redir1/versions/1.2.0/pack`]: () => new Response(null, { status: 302, headers: { location: 'https://evil.example/pack.zip' } }),
        }),
      },
    )
    assert.equal(xOrigin.ok, false)
    if (!xOrigin.ok) assert.equal(xOrigin.code, 'cross-origin-redirect')

    // 3. Same-origin redirect allowed
    const sameOrigin = await resolveAndDownloadInstall(
      { id: 't-redir2', version: '1.2.0' },
      {
        fetchImpl: fakeFetch({
          [`${ORIGIN}/api/themes/t-redir2`]: () => Response.json({
            versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-redir2/versions/1.2.0/pack' }],
          }),
          [`${ORIGIN}/api/themes/t-redir2/versions/1.2.0/pack`]: () => new Response(null, { status: 302, headers: { location: '/api/themes/t-redir2/versions/1.2.0/pack?v=final' } }),
          [`${ORIGIN}/api/themes/t-redir2/versions/1.2.0/pack?v=final`]: () => new Response(Buffer.from(zip), { status: 200 }),
        }),
      },
    )
    assert.equal(sameOrigin.ok, true)

    // 4. SHA-256 mismatch
    const badSha = await resolveAndDownloadInstall(
      { id: 't-badsha1', version: '1.2.0' },
      {
        fetchImpl: fakeFetch({
          [`${ORIGIN}/api/themes/t-badsha1`]: () => Response.json({
            versions: [{ version: '1.2.0', bytes: zip.length, sha256: '0'.repeat(64), url: 'api/themes/t-badsha1/versions/1.2.0/pack' }],
          }),
          [`${ORIGIN}/api/themes/t-badsha1/versions/1.2.0/pack`]: () => new Response(Buffer.from(zip), { status: 200 }),
        }),
      },
    )
    assert.equal(badSha.ok, false)
    if (!badSha.ok) assert.equal(badSha.code, 'sha256-mismatch')

    // 5. Unapproved / missing version (404)
    const missing = await resolveAndDownloadInstall(
      { id: 't-unapproved', version: '1.0.0' },
      { fetchImpl: fakeFetch({}) },
    )
    assert.equal(missing.ok, false)
    if (!missing.ok) assert.equal(missing.code, 'not-found')

    // 6. Community pack spoofing official ID
    const spoofZip = await makePack({}, 'official-dawn')
    const spoofSum = sha256(spoofZip)
    const spoof = await resolveAndDownloadInstall(
      { id: 't-spoof1', version: '1.2.0' },
      {
        fetchImpl: fakeFetch({
          [`${ORIGIN}/api/themes/t-spoof1`]: () => Response.json({
            versions: [{ version: '1.2.0', bytes: spoofZip.length, sha256: spoofSum, url: 'api/themes/t-spoof1/versions/1.2.0/pack' }],
          }),
          [`${ORIGIN}/api/themes/t-spoof1/versions/1.2.0/pack`]: () => new Response(Buffer.from(spoofZip), { status: 200 }),
        }),
      },
    )
    assert.equal(spoof.ok, false)
    if (!spoof.ok) assert.equal(spoof.code, 'official-id')

    // 7. Streaming size limit (> maxBytes)
    const bigChunk = new Uint8Array(2048)
    const tooBig = await resolveAndDownloadInstall(
      { id: 't-toobig1', version: '1.2.0' },
      {
        maxBytes: 1024,
        fetchImpl: fakeFetch({
          [`${ORIGIN}/api/themes/t-toobig1`]: () => Response.json({
            versions: [{ version: '1.2.0', bytes: 512, sha256: 'a'.repeat(64), url: 'api/themes/t-toobig1/versions/1.2.0/pack' }],
          }),
          [`${ORIGIN}/api/themes/t-toobig1/versions/1.2.0/pack`]: () => new Response(new ReadableStream({
            start(c) { c.enqueue(bigChunk); c.close() },
          }), { status: 200 }),
        }),
      },
    )
    assert.equal(tooBig.ok, false)
    if (!tooBig.ok) assert.equal(tooBig.code, 'too-large')
  })
})

describe('Manager one-click install flow (confirm, cancel, never silent)', () => {
  function fakeHost() {
    const child = new EventEmitter() as EventEmitter & { stdio: unknown[]; kill: () => void }
    const toApp = new PassThrough()
    const fromApp = new PassThrough()
    child.stdio = [null, null, null, toApp, fromApp]
    child.kill = () => child.emit('exit', 0)
    const received: Array<Record<string, unknown>> = []
    let buf = ''
    let nextScript = 1
    toApp.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8')
      let i: number
      while ((i = buf.indexOf('\0')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i)) as { id: number; method: string; params?: Record<string, unknown>; sessionId?: string }
        buf = buf.slice(i + 1)
        if (msg.method === 'Browser.getVersion') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { userAgent: 'Claude Code Haha/0.7.9 Chrome/148.0.0.0' } }) + '\0')
        } else if (msg.method === 'Target.getTargets') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { targetInfos: [{ targetId: 'T1', type: 'page', attached: false }] } }) + '\0')
        } else if (msg.method === 'Target.attachToTarget') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { sessionId: 'S1' } }) + '\0')
        } else if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { identifier: String(nextScript++) } }) + '\0')
        } else if (msg.method === 'Runtime.evaluate') {
          const expr = String(msg.params?.expression ?? '')
          const m = /receive\((.*)\)$/.exec(expr)
          if (m) received.push(JSON.parse(m[1]))
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        } else {
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        }
      }
    })
    const sendFromPage = (payload: Record<string, unknown>) => {
      fromApp.write(JSON.stringify({
        method: 'Runtime.bindingCalled',
        sessionId: 'S1',
        params: { name: '__ccHahaSkinSend', payload: JSON.stringify(payload), executionContextId: 10 },
      }) + '\0')
    }
    return { child, received, sendFromPage, close: () => child.emit('exit', 0) }
  }

  it('validates install-confirm and install-cancel page messages strictly', () => {
    assert.deepEqual(parsePageMessage('{"t":"install-confirm","requestId":"0123456789abcdef"}'), { t: 'install-confirm', requestId: '0123456789abcdef' })
    assert.deepEqual(parsePageMessage('{"t":"install-cancel","requestId":"0123456789abcdef"}'), { t: 'install-cancel', requestId: '0123456789abcdef' })
    assert.equal(parsePageMessage('{"t":"install-confirm","requestId":"short"}'), null)
    assert.equal(parsePageMessage('{"t":"install-confirm","requestId":"0123456789abcdef","extra":1}'), null)
  })

  it('prompts first without silent install, respects cancel, and installs + switches on confirm', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-mgr-proto-'))
    const zip = await makePack({ name: '云海流光' }, 'hs-cloud-sea')
    const sum = sha256(zip)
    const fetchImpl = fakeFetch({
      [`${ORIGIN}/api/themes/t-cloudsea`]: () => Response.json({
        theme: { id: 't-cloudsea', version: '1.2.0', pack: { url: 'api/themes/t-cloudsea/versions/1.2.0/pack', sha256: sum, bytes: zip.length } },
        versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-cloudsea/versions/1.2.0/pack' }],
      }),
      [`${ORIGIN}/api/themes/t-cloudsea/versions/1.2.0/pack`]: () => new Response(Buffer.from(zip), { status: 200 }),
    })
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    const host = fakeHost()
    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => host.child) as never,
      protocol: { origin: ORIGIN, allowedOrigins: [ORIGIN], fetchImpl },
    })
    const running = mgr.run()
    try {
      await new Promise(r => setTimeout(r, 80))
      host.sendFromPage({ t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 50))

      // 1. Enqueue & process: must prompt, NEVER install silently.
      const enq1 = enqueueInstallRequest(dataDir, { id: 't-cloudsea', version: '1.2.0' })
      assert.equal(enq1.ok, true)
      await mgr.processInbox()
      assert.equal(mgr.currentId, 'official-dawn', 'must not switch silently before confirm')
      assert.equal(await lib.get('hs-cloud-sea'), null, 'must not import silently before confirm')
      const prompt1 = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string; name: string } } | undefined
      assert.ok(prompt1 && prompt1.prompt.name === '云海流光')

      // 2. Cancel: clears prompt, removes inbox file, leaves current theme untouched.
      host.sendFromPage({ t: 'install-cancel', requestId: prompt1.prompt.requestId })
      await new Promise(r => setTimeout(r, 50))
      assert.equal(mgr.currentId, 'official-dawn')
      assert.equal(await lib.get('hs-cloud-sea'), null)
      assert.equal(existsSync(enq1.ok ? enq1.file : ''), false)

      // 3. Enqueue again & confirm: imports, switches, clears inbox, reports success.
      const enq2 = enqueueInstallRequest(dataDir, { id: 't-cloudsea', version: '1.2.0' })
      assert.equal(enq2.ok, true)
      await mgr.processInbox()
      const prompt2 = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string } } | undefined
      assert.ok(prompt2)
      host.sendFromPage({ t: 'install-confirm', requestId: prompt2.prompt.requestId })
      let resultMsg: Record<string, unknown> | undefined
      for (let i = 0; i < 100 && !resultMsg; i++) {
        resultMsg = host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install')
        if (!resultMsg) await new Promise(r => setTimeout(r, 20))
      }
      assert.equal(mgr.currentId, 'hs-cloud-sea')
      assert.ok(await lib.get('hs-cloud-sea'))
      assert.equal(existsSync(enq2.ok ? enq2.file : ''), false)
      assert.deepEqual(resultMsg, { t: 'result', op: 'protocol-install', ok: true, name: '云海流光', replaced: false })
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('rolls back to the previous theme if applying a confirmed theme fails', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-mgr-rb-'))
    const zip = await makePack({ name: '回滚主题' }, 'hs-rollback-test')
    const sum = sha256(zip)
    const fetchImpl = fakeFetch({
      [`${ORIGIN}/api/themes/t-rollback`]: () => Response.json({
        versions: [{ version: '1.2.0', bytes: zip.length, sha256: sum, url: 'api/themes/t-rollback/versions/1.2.0/pack' }],
      }),
      [`${ORIGIN}/api/themes/t-rollback/versions/1.2.0/pack`]: () => new Response(Buffer.from(zip), { status: 200 }),
    })
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    const origGet = lib.get.bind(lib)
    let breakApply = false
    lib.get = async (id: string) => {
      if (breakApply && id === 'hs-rollback-test') return null
      return origGet(id)
    }
    const host = fakeHost()
    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => host.child) as never,
      protocol: { origin: ORIGIN, allowedOrigins: [ORIGIN], fetchImpl },
    })
    const running = mgr.run()
    try {
      await new Promise(r => setTimeout(r, 80))
      host.sendFromPage({ t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 50))
      enqueueInstallRequest(dataDir, { id: 't-rollback', version: '1.2.0' })
      await mgr.processInbox()
      const prompt = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string } }
      assert.ok(prompt)
      breakApply = true
      host.sendFromPage({ t: 'install-confirm', requestId: prompt.prompt.requestId })
      let errMsg: Record<string, unknown> | undefined
      for (let i = 0; i < 100 && !errMsg; i++) {
        errMsg = host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install')
        if (!errMsg) await new Promise(r => setTimeout(r, 20))
      }
      assert.equal(mgr.currentId, 'official-dawn', 'rolled back to previous theme')
      assert.deepEqual(errMsg, { t: 'result', op: 'protocol-install', ok: false, code: 'apply-failed' })
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('resolves already-bundled official themes locally offline (never silent), falls back on version mismatch, and strips only launcher-injected proxy env from GUI cc-haha', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-mgr-local-off-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    const host = fakeHost()
    let fetchCalls = 0
    const fetchImpl = (async () => {
      fetchCalls++
      throw new Error('offline')
    }) as unknown as typeof fetch
    let spawnedEnv: NodeJS.ProcessEnv | undefined
    const mgr = new Manager({
      app: 'fake-cc-haha',
      env: {
        ...process.env,
        HTTPS_PROXY: 'http://127.0.0.1:19828',
        HTTP_PROXY: 'http://127.0.0.1:7890',
        NO_PROXY: 'localhost,127.0.0.1',
        NODE_USE_ENV_PROXY: '1',
        CC_HAHA_SKIN_PROXY_ENV: 'HTTPS_PROXY,NO_PROXY,NODE_USE_ENV_PROXY',
      },
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: ((_app: string, _args: string[], opts?: { env?: NodeJS.ProcessEnv }) => {
        spawnedEnv = opts?.env
        return host.child
      }) as never,
      protocol: { origin: ORIGIN, allowedOrigins: [ORIGIN], fetchImpl },
    })
    const running = mgr.run()
    try {
      await new Promise(r => setTimeout(r, 80))
      host.sendFromPage({ t: 'hello', lang: 'zh' })
      await new Promise(r => setTimeout(r, 50))

      // Launcher-injected proxy keys are stripped from GUI cc-haha, while explicit user HTTP_PROXY stays intact.
      assert.equal(spawnedEnv?.HTTPS_PROXY, undefined)
      assert.equal(spawnedEnv?.NO_PROXY, undefined)
      assert.equal(spawnedEnv?.NODE_USE_ENV_PROXY, undefined)
      assert.equal(spawnedEnv?.CC_HAHA_SKIN_PROXY_ENV, undefined)
      assert.equal(spawnedEnv?.HTTP_PROXY, 'http://127.0.0.1:7890')

      // 1. Matching bundled official theme resolves locally with zero network calls, still prompts & never switches silently.
      const enq = enqueueInstallRequest(dataDir, { id: 'official-skyport', version: '1.7.0' })
      assert.equal(enq.ok, true)
      await mgr.processInbox()
      assert.equal(fetchCalls, 0, 'matching bundled official theme must not hit network')
      assert.equal(mgr.currentId, 'official-dawn', 'must not switch silently before confirm')
      const prompt = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string; id: string; sourceUrl: string; existing: boolean } } | undefined
      assert.ok(prompt && prompt.prompt.id === 'official-skyport')
      assert.equal(prompt.prompt.sourceUrl, 'local://official')
      assert.equal(prompt.prompt.existing, true)

      // Confirm switches to official-skyport cleanly.
      host.sendFromPage({ t: 'install-confirm', requestId: prompt.prompt.requestId })
      let okMsg: Record<string, unknown> | undefined
      for (let i = 0; i < 100 && !okMsg; i++) {
        okMsg = host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install')
        if (!okMsg) await new Promise(r => setTimeout(r, 20))
      }
      assert.equal(mgr.currentId, 'official-skyport')
      assert.equal(okMsg?.ok, true)

      // 2. Newer/mismatched official version falls through to network fetch rather than silently using stale local copy.
      enqueueInstallRequest(dataDir, { id: 'official-skyport', version: '9.9.9' })
      await mgr.processInbox()
      assert.equal(fetchCalls, 1, 'mismatched official version must fall through to remote fetch')
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})
