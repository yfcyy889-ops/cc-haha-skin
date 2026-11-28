import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { createManagerUpdate, digest } from '../src/update-package.ts'
const feature = await import('../src/updates.ts').catch(() => null)
const temps: string[] = []
afterEach(() => { for (const p of temps.splice(0)) rmSync(p, { recursive: true, force: true }) })
function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'updates-ui-')); temps.push(home)
  const root = join(home, 'app'); mkdirSync(join(root, 'apps/manager'), { recursive: true })
  writeFileSync(join(root, 'apps/manager/version.json'), '{"version":"1.0.0","updateProtocol":1}')
  writeFileSync(join(home, 'start.ts'), '// bootstrap')
  const names = ['apps/manager/src/main.ts', 'apps/manager/src/run.ts', 'apps/manager/src/updates.ts', 'apps/manager/src/update-install.ts', 'apps/manager/src/update-package.ts', 'packages/engine/src/index.ts', 'apps/web/data/official.json', 'themes/ink/theme.json']
  const bytes = createManagerUpdate(names.map(path => ({ path, data: new TextEncoder().encode('{}') })), { version: '1.0.1' })
  const raw = { tag_name: 'v1.0.1', draft: false, prerelease: false, body: 'A small fix', assets: [{ id: 42, name: 'cc-haha-skin-manager-v1.0.1.zip', state: 'uploaded', size: bytes.length, digest: `sha256:${digest(bytes)}`, browser_download_url: 'https://github.com/yfcyy889-ops/cc-haha-skin/releases/download/v1.0.1/cc-haha-skin-manager-v1.0.1.zip' }] }
  return { home, root, bytes, raw }
}

describe('release update policy and controller', () => {
  it('reports a readable public repo without releases without requiring the optional CLI', async () => {
    assert.ok(feature)
    let privateReads = 0
    const source = new feature.GithubUpdateSource({
      fetchImpl: async url => String(url).endsWith('/latest') ? new Response('', { status: 404 }) : Response.json({ private: false }),
      privateRead: async () => { privateReads++; throw new Error('no CLI') },
    })
    assert.equal(await source.latest(), null)
    assert.equal(privateReads, 0)
  })
  it('distinguishes an accessible repo without releases from failed private requests', async () => {
    assert.ok(feature, 'the update controller is implemented')
    const { UpdateSourceError } = await import('../src/update-source.ts')
    const source = new feature.GithubUpdateSource({
      fetchImpl: async () => new Response('', { status: 404 }),
      privateRead: async path => {
        if (path.endsWith('/latest')) throw new UpdateSourceError('not-found')
        return new TextEncoder().encode('{"private":true}')
      },
    })
    assert.equal(await source.latest(), null)
    const broken = new feature.GithubUpdateSource({
      fetchImpl: async () => new Response('', { status: 503 }),
      privateRead: async path => { if (path.endsWith('/latest')) throw new UpdateSourceError('network'); return new TextEncoder().encode('{"private":true}') },
    })
    await assert.rejects(broken.latest(), /network|unavailable/)
  })
  it('selects only the exact official stable asset with a SHA-256 digest', () => {
    assert.ok(feature, 'the update controller is implemented')
    const { raw } = fixture()
    assert.equal(feature.selectRelease(raw)?.version, '1.0.1')
    assert.equal(feature.selectRelease({ ...raw, prerelease: true }), null)
    assert.equal(feature.selectRelease({ ...raw, draft: true }), null)
    assert.throws(() => feature.selectRelease({ ...raw, assets: [{ ...raw.assets[0], digest: null }] }), /checksum|digest/i)
    assert.throws(() => feature.selectRelease({ ...raw, assets: [{ ...raw.assets[0], browser_download_url: 'https://evil.example/a.zip' }] }), /source|URL/i)
  })

  it('checks and shows a new version but does not download until the person confirms', async () => {
    assert.ok(feature, 'the update controller is implemented')
    const f = fixture(); let downloads = 0
    const updater = new feature.Updater({ root: f.root, dataDir: f.home, source: { latest: async () => feature.selectRelease(f.raw), download: async () => { downloads++; return f.bytes } } })
    await updater.check()
    assert.equal(updater.view().status, 'available'); assert.equal(updater.view().autoInstall, false)
    assert.equal(downloads, 0); assert.equal(existsSync(join(f.home, 'updates/pending.json')), false)
    await updater.download()
    assert.equal(downloads, 1); assert.equal(updater.view().status, 'ready')
    assert.ok(existsSync(join(f.home, 'updates/pending.json')))
  })

  it('throttles automatic checks and persists both independent switches', async () => {
    assert.ok(feature, 'the update controller is implemented')
    const f = fixture(); let checks = 0; let now = 1_000_000
    const source = { latest: async () => { checks++; return null }, download: async () => f.bytes }
    const updater = new feature.Updater({ root: f.root, dataDir: f.home, now: () => now, source })
    await updater.maybeCheck(); await updater.maybeCheck(); assert.equal(checks, 1)
    now += 86_400_001; await updater.maybeCheck(); assert.equal(checks, 2)
    updater.configure({ autoCheck: false, autoInstall: true })
    const again = new feature.Updater({ root: f.root, dataDir: f.home, source })
    assert.equal(again.view().autoCheck, false); assert.equal(again.view().autoInstall, true)
  })

  it('queues automatically only after automatic updates have explicitly been enabled', async () => {
    assert.ok(feature, 'the update controller is implemented')
    const f = fixture()
    const updater = new feature.Updater({ root: f.root, dataDir: f.home, source: { latest: async () => feature.selectRelease(f.raw), download: async () => f.bytes } })
    updater.configure({ autoCheck: true, autoInstall: true }); await updater.maybeCheck()
    assert.equal(updater.view().status, 'ready')
  })

  it('does not call no-release or a failed request up-to-date, and rejects a corrupt download', async () => {
    assert.ok(feature, 'the update controller is implemented')
    const f = fixture()
    const updater = new feature.Updater({ root: f.root, dataDir: f.home, source: { latest: async () => null, download: async () => f.bytes } })
    await updater.check(); assert.equal(updater.view().status, 'no-release')
    const broken = new feature.Updater({ root: f.root, dataDir: f.home, source: { latest: async () => { throw new Error('network') }, download: async () => f.bytes } })
    await broken.check(); assert.equal(broken.view().status, 'error')
    const tampered = new feature.Updater({ root: f.root, dataDir: f.home, source: { latest: async () => feature.selectRelease(f.raw), download: async () => new Uint8Array([1, 2]) } })
    await tampered.check(); await tampered.download(); assert.equal(tampered.view().status, 'error')
    assert.equal(existsSync(join(f.home, 'updates/pending.json')), false)
  })

  it('previews a local test package and waits for a separate install command', async () => {
    assert.ok(feature, 'the update controller is implemented')
    const f = fixture()
    const updater = new feature.Updater({ root: f.root, dataDir: f.home, source: { latest: async () => null, download: async () => { throw new Error('must not use network') } } })
    await updater.inspectLocal(f.bytes)
    assert.equal(updater.view().status, 'available'); assert.equal(updater.view().local, true)
    assert.equal(existsSync(join(f.home, 'updates/pending.json')), false)
    await updater.download(); assert.equal(updater.view().status, 'ready')
  })

  it('never lets an automatic check queue a local package while its preview is being verified', async () => {
    assert.ok(feature)
    const f = fixture(); let checks = 0
    const updater = new feature.Updater({ root: f.root, dataDir: f.home, source: { latest: async () => { checks++; return feature.selectRelease(f.raw) }, download: async () => f.bytes } })
    updater.configure({ autoInstall: true })
    const preview = updater.inspectLocal(f.bytes)
    await updater.check(true)
    await preview
    assert.equal(checks, 0)
    assert.equal(updater.view().status, 'available')
    assert.equal(updater.view().local, true)
    assert.equal(existsSync(join(f.home, 'updates/pending.json')), false)
  })

  it('enforces strict HTTPS GitHub redirect allowlist and hop cap in GithubUpdateSource', async () => {
    assert.ok(feature)
    const { isAllowedUpdateUrl } = await import('../src/update-source.ts')
    const f = fixture()
    const release = feature.selectRelease(f.raw)!

    assert.ok(isAllowedUpdateUrl('https://api.github.com/repos/a/b'))
    assert.ok(isAllowedUpdateUrl('https://github.com/a/b/releases/download/v1/x.zip'))
    assert.ok(isAllowedUpdateUrl('https://release-assets.githubusercontent.com/blob/123'))
    assert.ok(isAllowedUpdateUrl('https://objects.githubusercontent.com/github-production-release-asset/123'))
    for (const bad of [
      'http://objects.githubusercontent.com/blob/123',
      'https://evil.example/a.zip',
      'https://githubusercontent.com/a.zip',
      'https://evil-githubusercontent.com/a.zip',
      'https://user:pass@objects.githubusercontent.com/a.zip',
      'https://127.0.0.1/a.zip',
      'https://[::1]/a.zip',
    ]) {
      assert.equal(isAllowedUpdateUrl(bad), null, `must reject: ${bad}`)
    }

    // Allowed redirect chain: github.com -> release-assets.githubusercontent.com succeeds.
    let privateCalls = 0
    const okSource = new feature.GithubUpdateSource({
      fetchImpl: async (url, init) => {
        assert.equal(init?.redirect, 'manual')
        if (String(url).startsWith('https://github.com/')) {
          return new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/asset/1' } })
        }
        return new Response(Buffer.from(f.bytes), { status: 200 })
      },
      privateRead: async () => { privateCalls++; return f.bytes },
    })
    const downloaded = await okSource.download(release)
    assert.deepEqual(downloaded, f.bytes)
    assert.equal(privateCalls, 0)

    // Disallowed redirect targets fail closed without falling back to private CLI.
    for (const badLoc of [
      'https://evil.example/evil.zip',
      'http://objects.githubusercontent.com/downgrade.zip',
      'https://user:pass@objects.githubusercontent.com/cred.zip',
      'https://127.0.0.1/ssrf.zip',
    ]) {
      let cliCalled = 0
      const badSource = new feature.GithubUpdateSource({
        fetchImpl: async () => new Response(null, { status: 302, headers: { location: badLoc } }),
        privateRead: async () => { cliCalled++; return f.bytes },
      })
      await assert.rejects(badSource.download(release), /invalid-source-URL/)
      assert.equal(cliCalled, 0, `must not fall back to CLI on disallowed redirect ${badLoc}`)
    }

    // Redirect loop exceeding 5 hops fails closed.
    let loopHops = 0
    const loopSource = new feature.GithubUpdateSource({
      fetchImpl: async () => {
        loopHops++
        return new Response(null, { status: 302, headers: { location: `https://objects.githubusercontent.com/hop/${loopHops}` } })
      },
      privateRead: async () => { throw new Error('must not fall back') },
    })
    await assert.rejects(loopSource.download(release), /too-many-redirects/)
    assert.equal(loopHops, 6)
  })
})
