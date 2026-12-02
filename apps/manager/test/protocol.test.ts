import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { spawn } from 'node:child_process'
import { buildThemePack, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { Library } from '../src/library.ts'
import { acquireManagerLock } from '../src/main.ts'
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
      assert.deepEqual(resultMsg, { t: 'result', op: 'protocol-install', requestId: prompt2.prompt.requestId, ok: true, name: '云海流光', replaced: false })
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
      assert.equal(existsSync(join(lib.themesDir, 'hs-rollback-test.zip')), false, 'new failed import must not leave zip behind')
      assert.equal(await lib.get('hs-rollback-test'), null, 'new failed import must not stay cached')
      assert.deepEqual(errMsg, { t: 'result', op: 'protocol-install', requestId: prompt.prompt.requestId, ok: false, code: 'apply-failed' })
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
        CC_HAHA_SKIN_LAUNCHER_CAP: 'proxy-v2',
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
      assert.equal(spawnedEnv?.CC_HAHA_SKIN_LAUNCHER_CAP, undefined)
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

  it('refuses mismatched official version after remote download (local whitedragon 1.0.0 vs requested 1.1.1) and succeeds only on exact local official match', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-mgr-offver-'))
    const officialDir = mkdtempSync(join(tmpdir(), 'skin-offdir-'))
    const writeOfficialFolder = async (slug: string, over: Partial<ThemeDesign>) => {
      const files = await buildThemePack(
        {
          mode: 'light', nh: 220, nc: 0.01, ah: 210, acc: 0.12, radius: 1, overrides: { light: {}, dark: {} },
          background: { fx: 0.5, fy: 0.5, zoom: 1, blur: 4, read: { light: 0.85, dark: 0.85 } },
          name: '白龙娘', author: 'cc-haha-skin', license: 'personal', version: '1.0.0', remixOf: null, ...over,
        },
        { data: WEBP, ext: 'webp' },
        { createdAt: '2026-11-24T00:00:00Z', id: `official-${slug}` },
      )
      const dir = join(officialDir, slug)
      mkdirSync(dir, { recursive: true })
      for (const f of files) writeFileSync(join(dir, f.path), f.data)
    }
    try {
      await writeOfficialFolder('dawn', { name: '晨山', version: '1.0.0', ah: 40 })
      await writeOfficialFolder('whitedragon', { name: '白龙娘 1.0.0', version: '1.0.0', ah: 200 })

      const remoteZip111 = await makePack({ name: '白龙娘 1.1.1', version: '1.1.1', ah: 320, license: 'personal' }, 'official-whitedragon')
      const sum111 = sha256(remoteZip111)
      let remoteCalls = 0
      const fetchImpl = fakeFetch({
        [`${ORIGIN}/data/catalog.json`]: () => {
          remoteCalls++
          return Response.json({
            themes: [{
              id: 'official-whitedragon', kind: 'official', version: '1.1.1',
              pack: { url: 'packs/whitedragon.zip', sha256: sum111, bytes: remoteZip111.length },
            }],
          })
        },
        [`${ORIGIN}/packs/whitedragon.zip`]: () => new Response(Buffer.from(remoteZip111), { status: 200 }),
      })

      const lib = new Library({ dataDir, officialDir })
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

        // Local is 1.0.0, web asks 1.1.1 -> downloads & verifies 1.1.1, confirm must NOT fall back to 1.0.0 or report ok.
        enqueueInstallRequest(dataDir, { id: 'official-whitedragon', version: '1.1.1' })
        await mgr.processInbox()
        assert.equal(remoteCalls, 1)
        const prompt = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string; version: string; sourceUrl: string } } | undefined
        assert.ok(prompt)
        assert.equal(prompt.prompt.version, '1.1.1')
        assert.equal(prompt.prompt.sourceUrl, `${ORIGIN}/packs/whitedragon.zip`)

        host.sendFromPage({ t: 'install-confirm', requestId: prompt.prompt.requestId })
        let resMsg: Record<string, unknown> | undefined
        for (let i = 0; i < 100 && !resMsg; i++) {
          resMsg = host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install' && m.requestId === prompt.prompt.requestId)
          if (!resMsg) await new Promise(r => setTimeout(r, 20))
        }
        assert.equal(resMsg?.ok, false, 'must never report success when local official version mismatches')
        assert.equal(resMsg?.code, 'official-update-required')
        assert.match(String(resMsg?.message ?? ''), /更新换肤器/)
        assert.equal(mgr.currentId, 'official-dawn', 'must not fall back to local 1.0.0 official theme')

        // Now upgrade local official folder to 1.1.1 and verify matching request succeeds with exact 1.1.1 version & CSS content.
        await writeOfficialFolder('whitedragon', { name: '白龙娘 1.1.1', version: '1.1.1', ah: 320, overrides: { light: { ac: '#cc2288' }, dark: { ac: '#ee44aa' } } })
        await lib.list()
        const beforeRemote = remoteCalls
        enqueueInstallRequest(dataDir, { id: 'official-whitedragon', version: '1.1.1' })
        await mgr.processInbox()
        assert.equal(remoteCalls, beforeRemote, 'matching local official 1.1.1 uses local fast-path without network')
        const promptMatch = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string; version: string; sourceUrl: string } }
        assert.equal(promptMatch.prompt.sourceUrl, 'local://official')
        assert.equal(promptMatch.prompt.version, '1.1.1')

        host.sendFromPage({ t: 'install-confirm', requestId: promptMatch.prompt.requestId })
        let okMsg: Record<string, unknown> | undefined
        for (let i = 0; i < 100 && !okMsg; i++) {
          okMsg = host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install' && m.requestId === promptMatch.prompt.requestId)
          if (!okMsg) await new Promise(r => setTimeout(r, 20))
        }
        assert.equal(okMsg?.ok, true)
        assert.equal(mgr.currentId, 'official-whitedragon')
        const loaded = await lib.get('official-whitedragon')
        assert.equal(loaded?.entry.source, 'official')
        assert.equal(loaded?.entry.version, '1.1.1')
        assert.equal(loaded?.entry.name, '白龙娘 1.1.1')
        const themeMsg = host.received.findLast(m => m.t === 'theme' && m.id === 'official-whitedragon') as { css: string } | undefined
        assert.ok(themeMsg && themeMsg.css.includes('#CC2288') && themeMsg.css.includes('#EE44AA'), 'applied theme CSS must match 1.1.1 content')
      } finally {
        host.close()
        await running
      }
    } finally {
      rmSync(dataDir, { recursive: true, force: true })
      rmSync(officialDir, { recursive: true, force: true })
    }
  })

  it('restores exact old ZIP SHA-256, cache and selection when same-ID update fails during apply', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-mgr-sameid-rb-'))
    const zipV1 = await makePack({ name: '老版本主题', version: '1.0.0', overrides: { light: { ac: '#114477' }, dark: { ac: '#2266aa' } } }, 'hs-same-id')
    const zipV2 = await makePack({ name: '新版本主题', version: '2.0.0', overrides: { light: { ac: '#992211' }, dark: { ac: '#cc3322' } } }, 'hs-same-id')
    const shaV1 = sha256(zipV1)
    const shaV2 = sha256(zipV2)
    assert.notEqual(shaV1, shaV2)
    const fetchImpl = fakeFetch({
      [`${ORIGIN}/api/themes/t-sameid`]: () => Response.json({
        versions: [{ version: '2.0.0', bytes: zipV2.length, sha256: shaV2, url: 'api/themes/t-sameid/versions/2.0.0/pack' }],
      }),
      [`${ORIGIN}/api/themes/t-sameid/versions/2.0.0/pack`]: () => new Response(Buffer.from(zipV2), { status: 200 }),
    })
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    const initialImport = await lib.import(zipV1)
    assert.equal(initialImport.ok, true)
    lib.setCurrent('hs-same-id')
    const zipPath = join(lib.themesDir, 'hs-same-id.zip')
    assert.equal(sha256(readFileSync(zipPath)), shaV1)

    const origGet = lib.get.bind(lib)
    let failNextV2Get = false
    lib.get = async (id: string) => {
      const loaded = await origGet(id)
      if (failNextV2Get && id === 'hs-same-id' && loaded?.entry.version === '2.0.0') {
        failNextV2Get = false
        return null
      }
      return loaded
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

      enqueueInstallRequest(dataDir, { id: 't-sameid', version: '2.0.0' })
      await mgr.processInbox()
      const prompt = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string } }
      assert.ok(prompt)

      failNextV2Get = true
      host.sendFromPage({ t: 'install-confirm', requestId: prompt.prompt.requestId })
      let errMsg: Record<string, unknown> | undefined
      for (let i = 0; i < 100 && !errMsg; i++) {
        errMsg = host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install' && m.requestId === prompt.prompt.requestId)
        if (!errMsg) await new Promise(r => setTimeout(r, 20))
      }
      assert.equal(errMsg?.ok, false)
      assert.equal(errMsg?.code, 'apply-failed')
      assert.equal(mgr.currentId, 'hs-same-id')
      assert.equal(sha256(readFileSync(zipPath)), shaV1, 'old ZIP SHA-256 must be restored byte-for-byte')
      const restored = await origGet('hs-same-id')
      assert.equal(restored?.entry.version, '1.0.0', 'library cache must be restored to v1.0.0')
      assert.equal(restored?.entry.name, '老版本主题')
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('serializes sequential install prompts with requestId-scoped install-clear so B stays interactive for confirm or cancel', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-mgr-seq-'))
    const zipA = await makePack({ name: '连续主题 A', version: '1.0.0' }, 'hs-seq-a')
    const zipB = await makePack({ name: '连续主题 B', version: '1.0.0' }, 'hs-seq-b')
    const zipC = await makePack({ name: '连续主题 C', version: '1.0.0' }, 'hs-seq-c')
    const sumA = sha256(zipA), sumB = sha256(zipB), sumC = sha256(zipC)
    const fetchImpl = fakeFetch({
      [`${ORIGIN}/api/themes/t-seq-a`]: () => Response.json({ versions: [{ version: '1.0.0', bytes: zipA.length, sha256: sumA, url: 'api/themes/t-seq-a/versions/1.0.0/pack' }] }),
      [`${ORIGIN}/api/themes/t-seq-a/versions/1.0.0/pack`]: () => new Response(Buffer.from(zipA), { status: 200 }),
      [`${ORIGIN}/api/themes/t-seq-b`]: () => Response.json({ versions: [{ version: '1.0.0', bytes: zipB.length, sha256: sumB, url: 'api/themes/t-seq-b/versions/1.0.0/pack' }] }),
      [`${ORIGIN}/api/themes/t-seq-b/versions/1.0.0/pack`]: () => new Response(Buffer.from(zipB), { status: 200 }),
      [`${ORIGIN}/api/themes/t-seq-c`]: () => Response.json({ versions: [{ version: '1.0.0', bytes: zipC.length, sha256: sumC, url: 'api/themes/t-seq-c/versions/1.0.0/pack' }] }),
      [`${ORIGIN}/api/themes/t-seq-c/versions/1.0.0/pack`]: () => new Response(Buffer.from(zipC), { status: 200 }),
    })
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    // Inject async delay into beginImport so concurrent processInbox calls happen while A is confirming.
    const origBegin = lib.beginImport.bind(lib)
    lib.beginImport = async (bytes: Uint8Array) => {
      await new Promise(r => setTimeout(r, 40))
      return origBegin(bytes)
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

      const now = Date.now()
      enqueueInstallRequest(dataDir, { id: 't-seq-a', version: '1.0.0' }, now)
      enqueueInstallRequest(dataDir, { id: 't-seq-b', version: '1.0.0' }, now + 10)
      enqueueInstallRequest(dataDir, { id: 't-seq-c', version: '1.0.0' }, now + 20)
      await mgr.processInbox()

      const promptA = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string; id: string } }
      assert.equal(promptA.prompt.id, 't-seq-a')

      // Confirm A and try to trigger processInbox mid-flight.
      host.sendFromPage({ t: 'install-confirm', requestId: promptA.prompt.requestId })
      void mgr.processInbox()

      let promptB: { prompt: { requestId: string; id: string } } | undefined
      for (let i = 0; i < 150 && !promptB; i++) {
        const candidate = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string; id: string } } | undefined
        if (candidate?.prompt.id === 't-seq-b') promptB = candidate
        else await new Promise(r => setTimeout(r, 20))
      }
      assert.ok(promptB, 'B prompt must appear after A completes')
      const idxClearA = host.received.findIndex(m => m.t === 'install-clear' && m.requestId === promptA.prompt.requestId)
      const idxPromptB = host.received.findIndex(m => m.t === 'install-prompt' && (m.prompt as { requestId: string }).requestId === promptB!.prompt.requestId)
      assert.ok(idxClearA >= 0, 'A must emit install-clear with requestId')
      assert.ok(idxClearA < idxPromptB, 'A clear must be broadcast strictly before B prompt is sent')

      // Cancel B -> clears B with reqB, then releases C.
      host.sendFromPage({ t: 'install-cancel', requestId: promptB.prompt.requestId })
      let promptC: { prompt: { requestId: string; id: string } } | undefined
      for (let i = 0; i < 150 && !promptC; i++) {
        const candidate = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string; id: string } } | undefined
        if (candidate?.prompt.id === 't-seq-c') promptC = candidate
        else await new Promise(r => setTimeout(r, 20))
      }
      assert.ok(promptC, 'C prompt must appear after B is cancelled')
      assert.equal(await lib.get('hs-seq-b'), null, 'cancelled B must not be installed')

      // Confirm C -> succeeds and applies C.
      host.sendFromPage({ t: 'install-confirm', requestId: promptC.prompt.requestId })
      let resC: Record<string, unknown> | undefined
      for (let i = 0; i < 150 && !resC; i++) {
        resC = host.received.findLast(m => m.t === 'result' && m.op === 'protocol-install' && m.requestId === promptC!.prompt.requestId)
        if (!resC) await new Promise(r => setTimeout(r, 20))
      }
      assert.equal(resC?.ok, true)
      assert.equal(mgr.currentId, 'hs-seq-c')
      const idxClearB = host.received.findIndex(m => m.t === 'install-clear' && m.requestId === promptB.prompt.requestId)
      const idxPromptC = host.received.findIndex(m => m.t === 'install-prompt' && (m.prompt as { requestId: string }).requestId === promptC.prompt.requestId)
      assert.ok(idxClearB >= 0 && idxClearB < idxPromptC)
    } finally {
      host.close()
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  it('acquires manager lock exclusively, enforces owner-only release, detects PID reuse, and processes both protocol requests on dual cold start', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'skin-lock-'))
    try {
      // 1. Exclusive acquisition & owner-only release.
      const l1 = acquireManagerLock(dir, {
        pid: 10001, execPath: '/bin/cc-haha', argv1: '/app/main.ts', now: () => 1_700_000_000_000, processStartTimeMs: 1_700_000_000_000,
        inspectProcess: () => ({ alive: true, execPath: '/bin/cc-haha', commandLine: '/bin/cc-haha /app/main.ts', startTimeMs: 1_700_000_000_000 }),
      })
      assert.equal(l1.ours, true)
      const l2 = acquireManagerLock(dir, {
        pid: 10002, execPath: '/bin/cc-haha', argv1: '/app/main.ts', now: () => 1_700_000_001_000, processStartTimeMs: 1_700_000_001_000,
        inspectProcess: () => ({ alive: true, execPath: '/bin/cc-haha', commandLine: '/bin/cc-haha /app/main.ts', startTimeMs: 1_700_000_000_000 }),
      })
      assert.equal(l2.ours, false)
      l2.release()
      assert.equal(existsSync(join(dir, 'manager.lock')), true, 'non-holder release must not delete lock')

      // 2. PID reuse detection: same PID is alive, but started later / different executable -> stale, reclaimed cleanly.
      const l3 = acquireManagerLock(dir, {
        pid: 10003, execPath: '/bin/cc-haha', argv1: '/app/main.ts', now: () => 1_700_000_060_000, processStartTimeMs: 1_700_000_060_000,
        inspectProcess: () => ({ alive: true, execPath: '/usr/bin/other-app', commandLine: 'other-app --serve', startTimeMs: 1_700_000_050_000 }),
      })
      assert.equal(l3.ours, true, 'PID reused by unrelated process must be reclaimed as stale')
      // Stale l1.release() must NOT remove l3's lock.
      l1.release()
      assert.equal(existsSync(join(dir, 'manager.lock')), true, 'old holder release must not remove new holder lock')
      l3.release()
      assert.equal(existsSync(join(dir, 'manager.lock')), false)

      // 3. Real simultaneous dual cold-start with two valid protocol URIs.
      const raceDir = mkdtempSync(join(tmpdir(), 'skin-dual-cold-'))
      try {
        const mainPath = join(ROOT, 'apps', 'manager', 'src', 'main.ts')
        const protoPath = join(ROOT, 'apps', 'manager', 'src', 'protocol.ts')
        const raceWorker = join(raceDir, 'race-worker.mjs')
        writeFileSync(raceWorker, `
          import { once } from 'node:events';
          import { pathToFileURL } from 'node:url';
          const { acquireManagerLock } = await import(pathToFileURL(${JSON.stringify(mainPath)}).href);
          const { parseInstallUri, enqueueInstallRequest } = await import(pathToFileURL(${JSON.stringify(protoPath)}).href);
          const [dataDir, uri] = process.argv.slice(2);
          const parsed = parseInstallUri(uri);
          if (parsed.ok) enqueueInstallRequest(dataDir, parsed.request);
          const start = once(process, 'message');
          process.send('ready');
          if ((await start)[0] !== 'acquire') throw new Error('expected acquire');
          const lock = acquireManagerLock(dataDir);
          const finish = once(process, 'message');
          process.send({ ours: lock.ours });
          if ((await finish)[0] !== 'release') throw new Error('expected release');
          lock.release();
          process.disconnect();
        `)
        const workers = ['official-dawn', 'official-skyport'].map(id =>
          spawn(process.execPath, [raceWorker, raceDir, `cc-haha-skin://install?id=${id}&v=1.7.0`], {
            stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
          }))
        const exits = Promise.all(workers.map(worker => once(worker, 'exit')))
        const signal = AbortSignal.timeout(30_000)
        const messages = () => Promise.all(workers.map(async worker => (await once(worker, 'message', { signal }))[0]))
        try {
          assert.deepEqual(await messages(), ['ready', 'ready'])
          const decisions = messages()
          for (const worker of workers) worker.send('acquire')
          // Hold the winning lock until even a slow process identity lookup has returned.
          const entries = await decisions
          assert.equal(entries.length, 2)
          assert.equal(entries.filter(e => e.ours).length, 1, 'simultaneous cold starts must produce exactly one lock winner')
          for (const worker of workers) worker.send('release')
          for (const [code] of await exits) assert.equal(code, 0)
        } finally {
          for (const worker of workers) if (worker.exitCode === null && worker.signalCode === null) worker.kill()
          await exits
        }

        // Both valid protocol requests are queued in inbox and processed sequentially by the single Manager.
        const queued = readInbox(raceDir)
        assert.deepEqual(queued.map(q => q.id).sort(), ['official-dawn', 'official-skyport'])
        const lib = new Library({ dataDir: raceDir, officialDir: join(ROOT, 'themes') })
        const host = fakeHost()
        const mgr = new Manager({
          app: 'fake-cc-haha',
          library: lib,
          log: () => {},
          openFolder: () => {},
          spawnImpl: (() => host.child) as never,
          protocol: { origin: ORIGIN, allowedOrigins: [ORIGIN] },
        })
        const running = mgr.run()
        try {
          await new Promise(r => setTimeout(r, 80))
          host.sendFromPage({ t: 'hello', lang: 'zh' })
          const seenIds: string[] = []
          for (let step = 0; step < 2; step++) {
            let prompt: { prompt: { requestId: string; id: string } } | undefined
            for (let i = 0; i < 100 && !prompt; i++) {
              const p = host.received.findLast(m => m.t === 'install-prompt') as { prompt: { requestId: string; id: string } } | undefined
              if (p && !seenIds.includes(p.prompt.id)) prompt = p
              else await new Promise(r => setTimeout(r, 20))
            }
            assert.ok(prompt, `expected prompt #${step + 1}`)
            seenIds.push(prompt.prompt.id)
            host.sendFromPage({ t: 'install-confirm', requestId: prompt.prompt.requestId })
          }
          assert.deepEqual(seenIds.sort(), ['official-dawn', 'official-skyport'])
          let doneCount = 0
          for (let i = 0; i < 100 && doneCount < 2; i++) {
            doneCount = host.received.filter(m => m.t === 'result' && m.op === 'protocol-install' && m.ok === true).length
            if (doneCount < 2) await new Promise(r => setTimeout(r, 20))
          }
          assert.equal(doneCount, 2, 'single manager must process both queued protocol requests')
          assert.equal(readInbox(raceDir).length, 0)
        } finally {
          host.close()
          await running
        }
      } finally {
        rmSync(raceDir, { recursive: true, force: true })
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('ignores Runtime.bindingCalled from subframes and returns { missing: true } for unknown picture SHAs', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-mgr-subframe-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes') })
    lib.setCurrent('official-dawn')
    const child = new EventEmitter() as EventEmitter & { stdio: unknown[]; kill: () => void }
    const toApp = new PassThrough()
    const fromApp = new PassThrough()
    child.stdio = [null, null, null, toApp, fromApp]
    child.kill = () => child.emit('exit', 0)
    const received: Array<{ contextId: number; msg: Record<string, unknown> }> = []
    let buf = ''
    let nextScript = 1
    toApp.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8')
      let i: number
      while ((i = buf.indexOf('\0')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i)) as { id: number; method: string; params?: Record<string, unknown> }
        buf = buf.slice(i + 1)
        if (msg.method === 'Browser.getVersion') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { userAgent: 'Claude Code Haha/0.9.0 Chrome/150.0.0.0' } }) + '\0')
        } else if (msg.method === 'Target.getTargets') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { targetInfos: [{ targetId: 'T1', type: 'page', attached: false }] } }) + '\0')
        } else if (msg.method === 'Target.attachToTarget') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { sessionId: 'S1' } }) + '\0')
        } else if (msg.method === 'Page.getFrameTree') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { frameTree: { frame: { id: 'MAIN-FRAME' } } } }) + '\0')
        } else if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          fromApp.write(JSON.stringify({ id: msg.id, result: { identifier: String(nextScript++) } }) + '\0')
        } else if (msg.method === 'Runtime.evaluate') {
          const expr = String(msg.params?.expression ?? '')
          const m = /receive\((.*)\)$/.exec(expr)
          if (m) received.push({ contextId: Number(msg.params?.contextId), msg: JSON.parse(m[1]) })
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        } else {
          fromApp.write(JSON.stringify({ id: msg.id, result: {} }) + '\0')
        }
      }
    })
    const mgr = new Manager({
      app: 'fake-cc-haha',
      library: lib,
      log: () => {},
      openFolder: () => {},
      spawnImpl: (() => child) as never,
    })
    const running = mgr.run()
    try {
      await new Promise(r => setTimeout(r, 80))
      fromApp.write(JSON.stringify({
        method: 'Runtime.executionContextCreated',
        sessionId: 'S1',
        params: { context: { id: 10, name: 'cc-haha-skin', auxData: { frameId: 'MAIN-FRAME' } } },
      }) + '\0')
      fromApp.write(JSON.stringify({
        method: 'Runtime.executionContextCreated',
        sessionId: 'S1',
        params: { context: { id: 20, name: 'cc-haha-skin', auxData: { frameId: 'SUB-FRAME-1' } } },
      }) + '\0')
      await new Promise(r => setTimeout(r, 30))

      // Main frame says hello (establishes contextId = 10).
      fromApp.write(JSON.stringify({
        method: 'Runtime.bindingCalled',
        sessionId: 'S1',
        params: { name: '__ccHahaSkinSend', payload: JSON.stringify({ t: 'hello', lang: 'zh' }), executionContextId: 10 },
      }) + '\0')
      await new Promise(r => setTimeout(r, 40))

      // Subframe attempts to switch theme to null -> must be ignored and must NOT overwrite contextId!
      fromApp.write(JSON.stringify({
        method: 'Runtime.bindingCalled',
        sessionId: 'S1',
        params: { name: '__ccHahaSkinSend', payload: JSON.stringify({ t: 'use', id: null }), executionContextId: 20 },
      }) + '\0')
      await new Promise(r => setTimeout(r, 50))
      assert.equal(mgr.currentId, 'official-dawn', 'subframe binding call must not change theme')

      // Missing picture SHA request from main frame returns { t: 'picture', sha256, missing: true } to contextId 10.
      const missingSha = 'e'.repeat(64)
      fromApp.write(JSON.stringify({
        method: 'Runtime.bindingCalled',
        sessionId: 'S1',
        params: { name: '__ccHahaSkinSend', payload: JSON.stringify({ t: 'picture', sha256: missingSha }), executionContextId: 10 },
      }) + '\0')
      let picReply: { contextId: number; msg: Record<string, unknown> } | undefined
      for (let i = 0; i < 60 && !picReply; i++) {
        picReply = received.find(r => r.msg.t === 'picture' && r.msg.sha256 === missingSha)
        if (!picReply) await new Promise(r => setTimeout(r, 20))
      }
      assert.ok(picReply, 'manager must reply to unknown picture SHA')
      assert.equal(picReply.contextId, 10, 'reply must stay routed to main-frame contextId')
      assert.deepEqual(picReply.msg, { t: 'picture', sha256: missingSha, missing: true })
    } finally {
      child.emit('exit', 0)
      await running
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})
