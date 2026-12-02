import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, resolve, win32 } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { buildThemePack, readZip, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { CdpPipe } from '../src/cdp.ts'
import { FEATURED_OFFICIAL_SLUGS, Library, ccHahaPetsRoot, defaultDataDir, periodAt } from '../src/library.ts'
import { png } from '../../../packages/engine/test/fixtures/png.ts'
import { candidatePaths, isCcHahaExecutable, locateCcHaha, parseRegQuery } from '../src/locate.ts'
import { officialTags, parseArgs } from '../src/main.ts'
import { ambientSource, buildCcHahaArgs, cleanChildEnv, parsePageMessage, rendererSource, versionFromUserAgent } from '../src/manager.ts'
import { runInNewContext } from 'node:vm'

const ROOT = join(import.meta.dirname, '..', '..', '..')

function design(over: Partial<ThemeDesign> = {}): ThemeDesign {
  return {
    mode: 'dark', nh: 250, nc: 0.012, ah: 210, acc: 0.11, radius: 1, overrides: { light: {}, dark: {} },
    background: { fx: 0.5, fy: 0.4, zoom: 1, blur: 4, read: { light: 0.9, dark: 0.8 } },
    name: '测试主题', author: 'tester', license: 'cc0', version: '1.0.0', remixOf: null, ...over,
  }
}
// A 1×1 webp is enough: the library checks bytes and checksums, not pixels.
const WEBP = new Uint8Array(Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64'))
async function pack(over: Partial<ThemeDesign> = {}, id?: string) {
  const files = await buildThemePack(design(over), { data: WEBP, ext: 'webp' }, { createdAt: '2026-10-16T00:00:00Z', id })
  return writeZip(files)
}

describe('DevTools protocol over the pipe', () => {
  it('pairs answers with requests, delivers events, and splits messages at NUL bytes however they arrive', async () => {
    const toApp = new PassThrough()
    const fromApp = new PassThrough()
    const cdp = new CdpPipe(toApp, fromApp)
    const sent: string[] = []
    toApp.on('data', (b: Buffer) => sent.push(...b.toString().split('\0').filter(Boolean)))
    const events: string[] = []
    cdp.on(e => events.push(`${e.method}@${e.sessionId ?? '-'}`))
    const answer = cdp.send<{ product: string }>('Browser.getVersion')
    await new Promise(r => setImmediate(r))
    assert.deepEqual(JSON.parse(sent[0]), { id: 1, method: 'Browser.getVersion', params: {} })
    // An event and the answer, in pieces, with a multi-byte character cut in half.
    const bytes = Buffer.from(JSON.stringify({ method: 'Target.attachedToTarget', params: { title: '晨山' }, sessionId: 'S1' }) + '\0' + JSON.stringify({ id: 1, result: { product: 'Chrome/148' } }) + '\0')
    const cut = bytes.indexOf(Buffer.from('晨')) + 1
    fromApp.write(bytes.subarray(0, cut))
    fromApp.write(bytes.subarray(cut, cut + 30))
    fromApp.write(bytes.subarray(cut + 30))
    assert.equal((await answer).product, 'Chrome/148')
    assert.deepEqual(events, ['Target.attachedToTarget@S1'])
  })

  it('rejects errors and everything pending when the pipe closes', async () => {
    const toApp = new PassThrough()
    const fromApp = new PassThrough()
    const cdp = new CdpPipe(toApp, fromApp)
    const failing = cdp.send('Nope.nothing')
    fromApp.write(JSON.stringify({ id: 1, error: { message: 'not found' } }) + '\0')
    await assert.rejects(failing, /Nope\.nothing: not found/)
    const waiting = cdp.send('Browser.getVersion')
    let closed = false
    cdp.onClose(() => { closed = true })
    fromApp.end()
    await assert.rejects(waiting, /connection closed/)
    assert.ok(closed && cdp.closed)
    await assert.rejects(cdp.send('Browser.getVersion'), /connection closed/)
  })
})

describe('messages from the page', () => {
  it('accepts only the known shapes', () => {
    assert.deepEqual(parsePageMessage('{"t":"hello","lang":"en"}'), { t: 'hello', lang: 'en' })
    assert.deepEqual(parsePageMessage('{"t":"use","id":null}'), { t: 'use', id: null })
    assert.deepEqual(parsePageMessage('{"t":"use","id":"official-dawn"}'), { t: 'use', id: 'official-dawn' })
    assert.deepEqual(parsePageMessage('{"t":"open","what":"folder"}'), { t: 'open', what: 'folder' })
    assert.deepEqual(parsePageMessage('{"t":"open","what":"site"}'), { t: 'open', what: 'site' })
    assert.deepEqual(parsePageMessage('{"t":"open","what":"help"}'), { t: 'open', what: 'help' })
    assert.deepEqual(parsePageMessage('{"t":"open","what":"github"}'), { t: 'open', what: 'github' })
    assert.deepEqual(parsePageMessage(JSON.stringify({ t: 'picture', sha256: 'a'.repeat(64) })), { t: 'picture', sha256: 'a'.repeat(64) })
    for (const bad of [
      'not json', '[]', '{"t":"use","id":"../../etc/passwd"}', '{"t":"use","id":"X"}', '{"t":"remove"}',
      '{"t":"open","what":"/bin/sh"}', '{"t":"open","what":"site","url":"https://evil.example"}', '{"t":"open","what":"github","url":"https://evil.example"}', '{"t":"picture","sha256":"../x"}',
      '{"t":"import","data":"not base64!"}', '{"t":"exec","cmd":"calc"}', 42,
    ]) assert.equal(parsePageMessage(bad), null, String(bad))
    assert.equal(parsePageMessage(JSON.stringify({ t: 'import', data: 'A'.repeat(45 * 1024 * 1024) })), null, 'larger than a 32 MB pack')
  })

  it('reads the cc-haha version from the user agent', () => {
    assert.equal(versionFromUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) claude-code-desktop/0.7.3 Chrome/148.0.7778.280 Electron/42.7.0 Safari/537.36'), '0.7.3')
    assert.equal(versionFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude Code Haha/0.8.0 Chrome/150.0.0.0 Electron/43.0.0 Safari/537.36'), '0.8.0')
    assert.equal(versionFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude Code Haha/0.9.0 Chrome/150.0.0.0 Electron/43.0.0 Safari/537.36'), '0.9.0')
    assert.equal(versionFromUserAgent('Mozilla/5.0 Chrome/148'), null)
  })

  it('puts the current theme into the page script as JSON without chained-replace injection', () => {
    const hostileCss = ':root{--a:"\u2028";--b:"/*AMBIENT*/ null /*FOCUS*/ null /*PROFILES*/ [] $& $$ $\'"}'
    const src = rendererSource({ id: 'official-dawn', css: hostileCss, picture: null })
    assert.ok(!src.includes('const INITIAL = /*INITIAL*/'))
    assert.ok(src.includes('"id":"official-dawn"'))
    assert.ok(!src.includes('\u2028'), 'line separators are escaped')
    assert.ok(src.includes('/*AMBIENT*/ null /*FOCUS*/ null /*PROFILES*/ [] $& $$ $\''), 'sentinel-like tokens and $ patterns in CSS remain literal inside JSON')
    assert.doesNotThrow(() => new Function(src), 'generated renderer script remains valid JS')
    assert.ok(rendererSource(null).includes('const INITIAL = null'))
  })

  it('accepts the panel’s newer messages, checked as strictly', () => {
    assert.deepEqual(parsePageMessage('{"t":"preview","id":"official-ink"}'), { t: 'preview', id: 'official-ink' })
    assert.deepEqual(parsePageMessage('{"t":"preview","id":null}'), { t: 'preview', id: null })
    assert.deepEqual(parsePageMessage('{"t":"random"}'), { t: 'random' })
    assert.deepEqual(parsePageMessage('{"t":"pet","id":"official-ink"}'), { t: 'pet', id: 'official-ink' })
    assert.deepEqual(parsePageMessage('{"t":"tweak","id":"official-ink","tweak":{"surface":-0.1,"motion":false}}'), { t: 'tweak', id: 'official-ink', tweak: { surface: -0.1, motion: false } })
    assert.deepEqual(parsePageMessage('{"t":"schedule","schedule":{"on":true,"day":"official-dawn","night":null,"dayAt":"07:00"}}'), { t: 'schedule', schedule: { on: true, day: 'official-dawn', night: null, dayAt: '07:00' } })
    for (const bad of [
      '{"t":"preview","id":"../x"}', '{"t":"pet","id":null}', '{"t":"tweak","id":"official-ink","tweak":{"a":{"nested":1}}}',
      '{"t":"tweak","id":"official-ink","tweak":[1]}', `{"t":"schedule","schedule":{"x":"${'a'.repeat(200)}"}}`, '{"t":"tweak","tweak":{}}',
    ]) assert.equal(parsePageMessage(bad), null, bad)
  })

  it('puts the engine’s effects into the page script as plain script', () => {
    const src = ambientSource()
    assert.doesNotMatch(src, /\bexport\b|: AmbientSpec|import /)
    const make = new Function(`return ${src}`)
    assert.equal(typeof make().startAmbient, 'function')
    assert.ok(!rendererSource(null).includes('/*AMBIENT*/'))
  })
})

describe('theme library', () => {
  const fresh = () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-lib-'))
    return new Library({ dataDir, officialDir: join(ROOT, 'themes'), officialNames: { 'official-dawn': 'Dawn Hills' }, officialTags: officialTags() })
  }

  it('lists the official themes first (featured flagship themes at the top), with English names and tags where known', async () => {
    const lib = fresh()
    const list = await lib.list()
    const raw = readdirSync(join(ROOT, 'themes'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
    const featured = FEATURED_OFFICIAL_SLUGS.filter(slug => raw.includes(slug))
    const rest = raw.filter(slug => !featured.includes(slug as (typeof FEATURED_OFFICIAL_SLUGS)[number])).sort()
    const shipped = [...featured, ...rest].map(slug => `official-${slug}`)
    assert.deepEqual(list.map(t => t.id), shipped)
    assert.deepEqual(list.slice(0, featured.length).map(t => t.id), featured.map(slug => `official-${slug}`))
    assert.ok(shipped.length >= 7)
    // First screen balances flagship illustrated, cozy scenery and pure coder palettes.
    assert.ok(list.slice(0, 6).some(t => !t.hasPicture), 'a pure coder palette appears on the first screen')
    assert.ok(list.slice(0, 6).some(t => t.id === 'official-rainydesk'), 'cozy non-ACG scenery appears on the first screen')
    const dawn = list.find(t => t.id === 'official-dawn')!
    assert.equal(dawn.nameEn, 'Dawn Hills')
    assert.ok(Array.isArray(dawn.tags) && dawn.tags.includes('山景') && dawn.tags.includes('mountains'))
    assert.equal(dawn.source, 'official')
    assert.equal(dawn.license.short, 'CC0')
    assert.ok(dawn.hasPicture)
    assert.equal(dawn.swatches.light.length, 4)
  })

  it('imports a pack, keeps it, uses its id, and replaces it on a second import', async () => {
    const lib = fresh()
    const first = await lib.import(await pack({}, 'hs-test-theme'))
    assert.ok(first.ok && !first.replaced && first.entry.id === 'hs-test-theme' && first.entry.source === 'imported')
    assert.deepEqual(readdirSync(lib.themesDir), ['hs-test-theme.zip'])
    const again = await lib.import(await pack({ name: '测试主题 2' }, 'hs-test-theme'))
    assert.ok(again.ok && again.replaced && again.entry.name === '测试主题 2')
    assert.equal((await lib.list()).filter(t => t.id === 'hs-test-theme').length, 1)
    const t = await lib.get('hs-test-theme')
    assert.ok(t?.picture && t.theme.look, 'the picture and the look came with it')
    const payload = Library.payload(t!)
    assert.match(payload.css, /--cc-bg:/)
    assert.match(payload.css, /var\(--skin-wall\)/)
  })

  it('resolves official-over-imported source priority identically in list() and get(), while preserving the user ZIP on disk', async () => {
    const lib = fresh()
    const userZip = await pack({ name: '用户旧导入版晨山', version: '0.9.0', author: 'old-user' }, 'official-dawn')
    const userZipSha = createHash('sha256').update(userZip).digest('hex')
    const userZipPath = join(lib.themesDir, 'official-dawn.zip')
    writeFileSync(userZipPath, userZip)

    // Both list()-then-get() and get()-first on a cold Library must return the official theme.
    const entries = await lib.list()
    const matching = entries.filter(e => e.id === 'official-dawn')
    assert.equal(matching.length, 1)
    assert.equal(matching[0].source, 'official')
    const loaded = await lib.get('official-dawn')
    assert.equal(loaded?.entry.source, 'official')
    assert.notEqual(loaded?.entry.name, '用户旧导入版晨山')

    const coldLib = new Library({ dataDir: lib.dataDir, officialDir: join(ROOT, 'themes'), officialNames: { 'official-dawn': 'Dawn Hills' } })
    const coldLoaded = await coldLib.get('official-dawn')
    assert.equal(coldLoaded?.entry.source, 'official')
    assert.equal(coldLoaded?.entry.nameEn, 'Dawn Hills')

    // User's original ZIP remains untouched on disk, and remove() refuses to delete an official theme or its shadowed user ZIP.
    assert.equal(existsSync(userZipPath), true)
    assert.equal(createHash('sha256').update(readFileSync(userZipPath)).digest('hex'), userZipSha)
    assert.equal(await coldLib.remove('official-dawn'), false)
    assert.equal(existsSync(userZipPath), true)
  })

  it('refuses what is not a theme pack, damaged packs and official ids, and writes nothing', async () => {
    const lib = fresh()
    const notZip = await lib.import(new TextEncoder().encode('hello'))
    assert.ok(!notZip.ok && notZip.code === 'not-a-zip')
    const files = await readZip(await pack())
    files.set('background.webp', new Uint8Array([1, 2, 3]))
    const tampered = await lib.import(writeZip([...files].map(([path, data]) => ({ path, data }))))
    assert.ok(!tampered.ok && tampered.code === 'checksum-mismatch')
    const noTheme = await lib.import(writeZip([{ path: 'readme.txt', data: new TextEncoder().encode('x') }]))
    assert.ok(!noTheme.ok && noTheme.code === 'no-theme-json')
    const official = await lib.import(await pack({}, 'official-dawn'))
    assert.ok(!official.ok && official.code === 'official-id')
    assert.deepEqual(readdirSync(lib.themesDir), [])
  })

  it('remembers the current theme, and forgets it when that theme is deleted; official ones cannot be deleted', async () => {
    const lib = fresh()
    assert.equal(lib.current(), null)
    await lib.import(await pack({}, 'hs-keep-me'))
    lib.setCurrent('hs-keep-me')
    assert.equal(lib.current(), 'hs-keep-me')
    assert.equal(await lib.remove('official-dawn'), false)
    assert.equal(await lib.remove('../settings'), false)
    assert.equal(await lib.remove('hs-keep-me'), true)
    assert.equal(lib.current(), null)
    writeFileSync(lib.settingsFile, '{ broken')
    assert.equal(lib.current(), null)
  })

  it('leaves out an imported pack that was damaged on disk later', async () => {
    const lib = fresh()
    await lib.import(await pack({}, 'hs-will-break'))
    const path = join(lib.themesDir, 'hs-will-break.zip')
    const bytes = readFileSync(path)
    bytes[bytes.indexOf('WEBPVP8') + 12] ^= 0xff // inside the stored picture
    writeFileSync(path, bytes)
    const fresh2 = new Library({ dataDir: lib.dataDir, officialDir: null })
    assert.deepEqual((await fresh2.list()).map(t => t.id), [])
  })

  it('reads an older settings file, and keeps tweaks and the schedule beside the current theme', async () => {
    const lib = fresh()
    writeFileSync(lib.settingsFile, JSON.stringify({ version: 1, current: 'official-dawn' }))
    assert.equal(lib.current(), 'official-dawn')
    assert.deepEqual(lib.tweaks('official-dawn'), { surface: 0, glass: null, effects: 1, smooth: false, motion: true, stickers: true })
    lib.setTweaks('official-dawn', { surface: -0.1, effects: 0.5, smooth: true })
    lib.setSchedule({ on: true, day: 'official-dawn', night: 'official-harbor', dayAt: '06:30', nightAt: '25:00' })
    lib.setCurrent('official-harbor')
    const s = lib.settings()
    assert.equal(s.current, 'official-harbor')
    assert.equal(s.tweaks['official-dawn'].surface, -0.1)
    assert.equal(s.tweaks['official-dawn'].smooth, true)
    assert.deepEqual(s.schedule, { on: true, day: 'official-dawn', night: 'official-harbor', dayAt: '06:30', nightAt: '19:00' })
    const dawn = (await lib.get('official-dawn'))!
    assert.equal(Library.payload(dawn, undefined, lib.tweaks('official-dawn')).effects.smooth, true)
    lib.setTweaks('official-dawn', {})
    assert.equal(lib.settings().tweaks['official-dawn'], undefined, 'back to the theme as made: nothing kept')
    assert.equal(Library.payload(dawn, undefined, lib.tweaks('official-dawn')).effects.smooth, false)
    // The payload follows the tweaks.
    lib.setTweaks('official-ink', { effects: 0, stickers: false })
    const ink = (await lib.get('official-ink'))!
    const p = Library.payload(ink, undefined, lib.tweaks('official-ink'))
    assert.equal(p.effects.particles, null)
    assert.deepEqual(p.stickers, [])
    assert.equal(p.pet, '红纸鹤')
    const plain = Library.payload(ink)
    assert.equal(plain.effects.particles?.kind, 'petals')
    assert.equal(plain.stickers.length, 1)
    assert.ok(await lib.asset(plain.stickers[0].sha256), 'a sticker is found by its checksum')
  })

  it('tells day from night, across midnight too', () => {
    const at = (h: number, m = 0) => new Date(2026, 9, 19, h, m)
    const sch = { dayAt: '07:00', nightAt: '19:00' }
    assert.equal(periodAt(sch, at(6, 59)), 'night')
    assert.equal(periodAt(sch, at(7)), 'day')
    assert.equal(periodAt(sch, at(18, 59)), 'day')
    assert.equal(periodAt(sch, at(23)), 'night')
    const late = { dayAt: '22:00', nightAt: '04:00' }
    assert.equal(periodAt(late, at(23)), 'day')
    assert.equal(periodAt(late, at(3)), 'day')
    assert.equal(periodAt(late, at(12)), 'night')
  })

  it('puts a theme’s pet into cc-haha’s pet folder, as cc-haha’s single-image pet, and takes it back with the theme', async () => {
    const lib = fresh()
    const root = join(mkdtempSync(join(tmpdir(), 'skin-pets-')), 'cc-haha', 'pets')
    const d = design({ pet: { name: '测试宠物', description: null, ext: 'png' } })
    const files = await buildThemePack(d, { data: WEBP, ext: 'webp' }, { createdAt: '2026-10-19T00:00:00Z', id: 'hs-with-pet', pet: { data: png(64, 64) } })
    assert.ok((await lib.import(writeZip(files))).ok)
    const r = await lib.installPet('hs-with-pet', root)
    assert.deepEqual(r, { ok: true, name: '测试宠物', folder: 'theme-hs-with-pet' })
    const manifest = JSON.parse(readFileSync(join(root, 'theme-hs-with-pet', 'pet.json'), 'utf8'))
    assert.deepEqual(manifest.renderer, { kind: 'single-image', version: 1, motionProfile: 'soft-spring-v1', imagePath: 'pet.png' })
    assert.deepEqual(readFileSync(join(root, 'theme-hs-with-pet', 'pet.png')), Buffer.from(png(64, 64)))
    assert.ok(lib.petInstalled('hs-with-pet', root))
    // A folder of that name the manager did not make is left alone.
    const lib2 = fresh()
    assert.ok((await lib2.import(writeZip(files))).ok)
    assert.deepEqual(await lib2.installPet('hs-with-pet', root), { ok: false, code: 'pet-exists' })
    assert.deepEqual(await lib.installPet('official-dawn', root), { ok: false, code: 'no-pet' })
    lib.removePet('hs-with-pet', root)
    assert.equal(existsSync(join(root, 'theme-hs-with-pet')), false)
  })

  it('finds cc-haha’s pet folder the way cc-haha does', () => {
    // Resolved as cc-haha resolves them: on Windows '/home/a' gains the current drive.
    const home = resolve('/home/a')
    assert.equal(ccHahaPetsRoot({}, '/home/a'), join(home, '.claude', 'cc-haha', 'pets'))
    assert.equal(ccHahaPetsRoot({ CLAUDE_CONFIG_DIR: '~/cfg' }, '/home/a'), join(home, 'cfg', 'cc-haha', 'pets'))
    assert.equal(ccHahaPetsRoot({ CLAUDE_CONFIG_DIR: '/etc/claude' }, '/home/a'), join(resolve('/etc/claude'), 'cc-haha', 'pets'))
  })

  it('keeps its files per user on each system', () => {
    // Each system's own way of writing paths, whichever system the tests run on.
    assert.equal(defaultDataDir({ LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'win32'), win32.join('C:\\Users\\a\\AppData\\Local', 'cc-haha-skin'))
    assert.equal(defaultDataDir({ CC_HAHA_SKIN_HOME: '/x' }, 'linux'), '/x')
    assert.equal(defaultDataDir({ XDG_DATA_HOME: '/d' }, 'linux'), posix.join('/d', 'cc-haha-skin'))
  })
})

describe('finding cc-haha', () => {
  it('knows its executable names and install places', () => {
    assert.ok(isCcHahaExecutable('C:\\Users\\a\\AppData\\Local\\Programs\\Claude Code Haha\\Claude Code Haha.exe'.replace(/\\/g, '/'), 'win32'))
    assert.ok(!isCcHahaExecutable('/usr/bin/node', 'linux'))
    assert.ok(isCcHahaExecutable('/opt/Claude Code Haha/claude-code-desktop', 'linux'))
    const win = candidatePaths({ LOCALAPPDATA: 'C:/L', ProgramFiles: 'C:/P' }, 'win32')
    assert.deepEqual(win, [join('C:/L', 'Programs', 'Claude Code Haha', 'Claude Code Haha.exe'), join('C:/P', 'Claude Code Haha', 'Claude Code Haha.exe')])
  })

  it('reads InstallLocation from the uninstall entries', () => {
    const out = [
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{abc}',
      '    DisplayName    REG_SZ    Claude Code Haha 0.7.3',
      '    InstallLocation    REG_SZ    C:\\Users\\a\\AppData\\Local\\Programs\\Claude Code Haha',
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{other}',
      '    DisplayName    REG_SZ    Something Else',
      '    InstallLocation    REG_SZ    C:\\Other',
    ].join('\r\n')
    assert.deepEqual(parseRegQuery(out), ['C:\\Users\\a\\AppData\\Local\\Programs\\Claude Code Haha'])
  })

  it('uses the runtime it runs on when that runtime is cc-haha', () => {
    assert.equal(locateCcHaha({ env: { ELECTRON_RUN_AS_NODE: '1' }, platform: 'linux', execPath: '/opt/Claude Code Haha/claude-code-desktop' }), '/opt/Claude Code Haha/claude-code-desktop')
    assert.equal(locateCcHaha({ explicit: '/definitely/not/here' }), null)
  })

  it('reads its options, strips untrusted flags, and drops passthrough in protocol mode', () => {
    assert.deepEqual(
      parseArgs(['--app', '/a', '--data-dir', '/d', '--trace', '--', '--gpu-launcher=calc', '--remote-debugging-port=9222', '--lang=zh-CN', 'C:\\project']),
      { app: '/a', dataDir: '/d', official: null, trace: true, passthrough: ['C:\\project'], protocolUris: [] },
    )
    assert.deepEqual(parseArgs(['C:\\project']).passthrough, ['C:\\project'])
    assert.deepEqual(parseArgs(['--no-sandbox', '--inspect', '-v', 'D:\\repo']).passthrough, ['D:\\repo'])

    // Protocol URIs (explicit --protocol-uri or scheme-prefixed, even without //) drop ALL passthrough args.
    const withUri = parseArgs(['--', 'cc-haha-skin://install?id=official-dawn&v=1.7.0', '--lang=en', 'C:\\project'])
    assert.deepEqual(withUri.passthrough, [])
    assert.deepEqual(withUri.protocolUris, ['cc-haha-skin://install?id=official-dawn&v=1.7.0'])

    const explicitProto = parseArgs(['--app', '/a', '--', '--protocol-uri', 'CC-HAHA-SKIN://install?id=official-dawn', '--gpu-launcher=evil', 'C:\\project'])
    assert.deepEqual(explicitProto.passthrough, [])
    assert.deepEqual(explicitProto.protocolUris, ['CC-HAHA-SKIN://install?id=official-dawn'])

    const bareScheme = parseArgs(['CC-HAHA-SKIN:install?id=official-dawn', '--utility-cmd-prefix=evil'])
    assert.deepEqual(bareScheme.passthrough, [])
    assert.deepEqual(bareScheme.protocolUris, ['CC-HAHA-SKIN:install?id=official-dawn'])

    const missingUri = parseArgs(['--protocol-uri'])
    assert.deepEqual(missingUri.passthrough, [])
    assert.deepEqual(missingUri.protocolUris, [''])
  })

  it('builds cc-haha spawn arguments keeping internal flags before -- and positional args after --', () => {
    assert.deepEqual(buildCcHahaArgs(), ['--remote-debugging-pipe'])
    assert.deepEqual(buildCcHahaArgs(['C:\\project']), ['--remote-debugging-pipe', '--', 'C:\\project'])
    assert.deepEqual(buildCcHahaArgs(['--', 'C:\\project']), ['--remote-debugging-pipe', '--', 'C:\\project'])
    assert.deepEqual(buildCcHahaArgs(['--user-data-dir=/tmp/u', '--no-sandbox']), ['--remote-debugging-pipe', '--user-data-dir=/tmp/u', '--no-sandbox'])
    assert.deepEqual(buildCcHahaArgs(['--no-sandbox', 'C:\\project']), ['--remote-debugging-pipe', '--no-sandbox', '--', 'C:\\project'])
  })

  it('strips runtime and launcher proxy env vars case-insensitively on Windows', () => {
    const cleaned = cleanChildEnv({
      electron_run_as_node: '1',
      Node_Options: '--require=evil.js',
      https_proxy: 'http://127.0.0.1:7890',
      HTTP_PROXY: 'http://user:8080',
      no_proxy: 'localhost',
      node_use_env_proxy: '1',
      cc_haha_skin_proxy_env: 'HTTPS_PROXY,NO_PROXY,NODE_USE_ENV_PROXY',
      Cc_Haha_Skin_Launcher_Cap: 'proxy-v2',
    }, 'win32')
    assert.equal(cleaned.electron_run_as_node, undefined)
    assert.equal(cleaned.Node_Options, undefined)
    assert.equal(cleaned.https_proxy, undefined)
    assert.equal(cleaned.no_proxy, undefined)
    assert.equal(cleaned.node_use_env_proxy, undefined)
    assert.equal(cleaned.cc_haha_skin_proxy_env, undefined)
    assert.equal(cleaned.Cc_Haha_Skin_Launcher_Cap, undefined)
    assert.equal(cleaned.HTTP_PROXY, 'http://user:8080')
  })
})

describe('library cache, prototype safety, and renderer hardening', () => {
  it('serves cached assets in O(1) without rescanning and handles Object.prototype theme IDs safely', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'skin-lib-proto-'))
    const lib = new Library({ dataDir, officialDir: join(ROOT, 'themes'), officialNames: { 'official-dawn': 'Dawn Hills' } })
    await lib.list()
    const dawn = (await lib.get('official-dawn'))!
    const origList = lib.list.bind(lib)
    let listCalls = 0
    lib.list = async () => { listCalls++; return origList() }
    const hit = await lib.asset(dawn.picture!.sha256)
    assert.ok(hit && hit.sha256 === dawn.picture!.sha256)
    assert.equal(listCalls, 0, 'cached asset lookup must not rescan library')

    // Valid or reserved Object.prototype property names must never crash settings/pet/tweak/officialNames helpers.
    for (const id of ['constructor', 'prototype', 'toString', '__proto__']) {
      assert.equal(lib.petInstalled(id), false)
      assert.doesNotThrow(() => lib.removePet(id))
      assert.equal(lib.tweaks(id).surface, 0)
      assert.equal(lib.settings().pets[id], undefined)
      assert.equal(lib.settings().tweaks[id], undefined)
      assert.equal(Object.getPrototypeOf(lib.settings().pets), null)
      assert.equal(Object.getPrototypeOf(lib.settings().tweaks), null)
    }
    // Even if a ZIP on disk is named "constructor.zip" (fallback ID "constructor"), listing never crashes or leaks Object.prototype.
    const zipBytes = await pack({ name: 'Fallback Constructor Theme' })
    const files = await readZip(zipBytes)
    const manifest = JSON.parse(new TextDecoder().decode(files.get('manifest.json')!))
    delete manifest.id
    files.set('manifest.json', new TextEncoder().encode(JSON.stringify(manifest)))
    writeFileSync(join(lib.themesDir, 'constructor.zip'), writeZip([...files].map(([path, data]) => ({ path, data }))))
    const listed = await lib.list()
    const entry = listed.find(e => e.id === 'constructor')
    if (entry) assert.equal(entry.nameEn, null, 'Object.prototype.constructor must never leak into nameEn')
  })

  it('guards subframes, handles missing pictures, bounds LRU picture cache, and protects style elements', async () => {
    // 1. Top-frame guard: refuses to initialize inside an iframe.
    const iframeCtx: Record<string, unknown> = {
      window: { top: {} },
      document: { documentElement: null, addEventListener: () => {} },
      location: { href: 'https://iframe.invalid/' },
      navigator: { language: 'en' },
      MutationObserver: class { observe() {} disconnect() {} },
      __ccHahaSkinSend: () => {},
    }
    runInNewContext(rendererSource(null), iframeCtx)
    assert.equal(iframeCtx.__ccHahaSkin, undefined, 'renderer must not initialize in subframes')

    // 2. LRU eviction with active-theme pinning, missing picture resolution, and HTMLStyleElement check.
    const revoked: string[] = []
    const sent: unknown[] = []
    let blobSeq = 0
    class FakeStyle { id = ''; textContent = ''; isConnected = true }
    const rogueDiv = { id: 'cc-haha-skin-style', textContent: 'untouched', tagName: 'DIV' }
    const createdStyles: FakeStyle[] = []
    const root = {
      dataset: { theme: 'white' }, lang: 'en',
      style: { setProperty: () => {}, removeProperty: () => {} },
      setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false,
    }
    const winObj: Record<string, unknown> = {}
    winObj.top = winObj
    const ctx: Record<string, unknown> = {
      window: winObj,
      HTMLStyleElement: FakeStyle,
      document: {
        documentElement: root, body: null,
        head: { appendChild: (el: FakeStyle) => createdStyles.push(el) },
        getElementById: (id: string) => id === 'cc-haha-skin-style' ? rogueDiv : null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        createElement: (tag: string) => tag === 'style' ? new FakeStyle() : { id: '', style: {} },
      },
      location: { href: 'https://main.invalid/' },
      navigator: { language: 'en' },
      MutationObserver: class { observe() {} disconnect() {} },
      __ccHahaSkinSend: (raw: string) => sent.push(JSON.parse(raw)),
      URL: {
        createObjectURL: () => `blob:item-${++blobSeq}`,
        revokeObjectURL: (u: string) => revoked.push(u),
      },
      Blob, atob,
    }
    runInNewContext(rendererSource(null), ctx)
    const api = ctx.__ccHahaSkin as { receive: (m: unknown) => void }
    const activeSha = 'a'.repeat(64)
    api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--x:1}', picture: { sha256: activeSha, mimeType: 'image/png' } })
    assert.equal(rogueDiv.textContent, 'untouched', 'non-HTMLStyleElement with STYLE_ID must not be clobbered')
    assert.equal(createdStyles.length, 1)
    assert.equal(createdStyles[0].textContent, ':root{--x:1}')

    // Missing picture reply cleanly clears waiting state instead of leaking.
    const missingSha = 'f'.repeat(64)
    api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--x:1}', picture: { sha256: missingSha, mimeType: 'image/png' } })
    api.receive({ t: 'picture', sha256: missingSha, missing: true })

    // Re-pin activeSha and pump 30 distinct pictures through receivePicture -> oldest non-pinned blobs revoked, activeSha never revoked.
    api.receive({ t: 'theme', id: 'official-dawn', css: ':root{--x:1}', picture: { sha256: activeSha, mimeType: 'image/png' } })
    api.receive({ t: 'picture', sha256: activeSha, mimeType: 'image/png', data: 'AA==' })
    const pinnedBlob = 'blob:item-1'
    for (let i = 0; i < 30; i++) {
      const sha = i.toString(16).padStart(64, '0')
      api.receive({ t: 'picture', sha256: sha, mimeType: 'image/png', data: 'AA==' })
    }
    assert.ok(revoked.length >= 6, 'LRU cache must evict and revoke object URLs beyond cap')
    assert.equal(revoked.includes(pinnedBlob), false, 'active theme picture blob must never be evicted')

    // Verify thumbFor swatch mapping in renderer source uses g[2] for accent and g[3] for text.
    const rawRenderer = readFileSync(join(ROOT, 'apps', 'manager', 'src', 'renderer.js'), 'utf8')
    assert.match(rawRenderer, /--p-bd:\$\{g\[3\]\}33;--p-t1:\$\{g\[3\]\};--p-t2:\$\{g\[3\]\};--p-ac:\$\{g\[2\]\}/)
    assert.match(rawRenderer, /linear-gradient\(135deg, \$\{g\[0\]\} 0%, \$\{g\[1\]\} 65%, \$\{g\[2\]\}38 100%\)/)
    assert.match(rawRenderer, /for \(const c of \[g\[0\], g\[1\], g\[2\]\]\)/)
  })

  it('renders gallery genre counts and MCP actions, pins open thumbnails and revokes URLs on teardown', async () => {
    const sent: Array<Record<string, unknown>> = []
    const revoked: string[] = []
    const created: string[] = []
    let blobSeq = 0
    let htmlObserverCb = null as (() => void) | null

    class FakeEl {
      tagName: string
      id = ''
      textContent = ''
      innerHTML = ''
      value = ''
      type = ''
      src = ''
      scrollTop = 0
      offsetWidth = 100
      offsetHeight = 100
      isConnected = true
      complete = false
      naturalWidth = 0
      dataset: Record<string, string> = {}
      attrs: Record<string, string> = {}
      style: Record<string, unknown> = {
        setProperty() {},
        removeProperty() {},
      }
      children: FakeEl[] = []
      listeners: Record<string, Array<(...a: unknown[]) => void>> = {}
      parentElement: FakeEl | null = null
      classList = {
        _set: new Set<string>(),
        add: (c: string) => { this.classList._set.add(c) },
        remove: (c: string) => { this.classList._set.delete(c) },
        contains: (c: string) => this.classList._set.has(c),
      }
      constructor(tag: string) { this.tagName = tag.toUpperCase() }
      append(...nodes: unknown[]) {
        for (const n of nodes) {
          if (n instanceof FakeEl) { n.parentElement = this; this.children.push(n) }
        }
      }
      appendChild(n: FakeEl) { this.append(n); return n }
      attachShadow() { return new FakeEl('shadow-root') }
      setAttribute(k: string, v: string) {
        this.attrs[k] = v
        if (k === 'class') for (const c of v.split(/\s+/).filter(Boolean)) this.classList.add(c)
        if (k === 'id') this.id = v
      }
      getAttribute(k: string) { return this.attrs[k] ?? null }
      removeAttribute(k: string) { delete this.attrs[k] }
      hasAttribute(k: string) { return k in this.attrs }
      toggleAttribute(k: string, force?: boolean) {
        if (force === false) delete this.attrs[k]
        else this.attrs[k] = ''
      }
      addEventListener(type: string, fn: (...a: unknown[]) => void) {
        ;(this.listeners[type] ||= []).push(fn)
      }
      removeEventListener(type: string, fn: (...a: unknown[]) => void) {
        const list = this.listeners[type]
        if (!list) return
        const idx = list.indexOf(fn)
        if (idx >= 0) list.splice(idx, 1)
      }
      replaceWith(next: FakeEl) {
        if (!this.parentElement) return
        const idx = this.parentElement.children.indexOf(this)
        if (idx >= 0) { next.parentElement = this.parentElement; this.parentElement.children[idx] = next }
      }
      remove() {
        if (!this.parentElement) return
        const idx = this.parentElement.children.indexOf(this)
        if (idx >= 0) this.parentElement.children.splice(idx, 1)
        this.parentElement = null
      }
      focus() {}
      getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } }
      matches(sel: string): boolean {
        return sel.split(',').map(s => s.trim()).some(part => {
          if (part === 'img[data-sha]') return this.tagName === 'IMG' && typeof this.dataset.sha === 'string' && this.dataset.sha.length > 0
          if (part.startsWith('.')) return this.classList.contains(part.slice(1))
          return this.tagName === part.toUpperCase()
        })
      }
      querySelectorAll(sel: string): FakeEl[] {
        const out: FakeEl[] = []
        const walk = (node: FakeEl) => {
          for (const child of node.children) {
            if (child.matches(sel)) out.push(child)
            walk(child)
          }
        }
        walk(this)
        return out
      }
      querySelector(sel: string): FakeEl | null { return this.querySelectorAll(sel)[0] ?? null }
    }

    const root = new FakeEl('html')
    root.dataset.theme = 'white'
    const body = new FakeEl('body')
    const head = new FakeEl('head')
    let createdBtn = null as FakeEl | null
    const winObj: Record<string, unknown> = {
      innerWidth: 1280, innerHeight: 800,
      addEventListener: () => {}, removeEventListener: () => {},
    }
    winObj.top = winObj
    const ctx: Record<string, unknown> = {
      window: winObj,
      HTMLStyleElement: FakeEl,
      HTMLInputElement: class {},
      setTimeout, clearTimeout,
      requestAnimationFrame: (fn: () => void) => { fn(); return 1 },
      document: {
        documentElement: root, body, head, hidden: false,
        hasFocus: () => true,
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        createElement: (tag: string) => {
          const node = new FakeEl(tag)
          if (tag === 'button' && !createdBtn) createdBtn = node
          return node
        },
      },
      location: { href: 'https://main.invalid/' },
      navigator: { language: 'en' },
      MutationObserver: class {
        cb: () => void
        constructor(cb: () => void) { this.cb = cb }
        observe(target: unknown) { if (target === root) htmlObserverCb = this.cb }
        disconnect() {}
      },
      __ccHahaSkinSend: (raw: string) => sent.push(JSON.parse(raw)),
      URL: {
        createObjectURL: () => {
          const url = `blob:thumb-${++blobSeq}`
          created.push(url)
          return url
        },
        revokeObjectURL: (u: string) => revoked.push(u),
      },
      Blob, atob,
    }

    runInNewContext(rendererSource(null), ctx)
    const api = ctx.__ccHahaSkin as { receive: (m: unknown) => void }
    assert.ok(createdBtn, 'Themes button should be created on boot')

    // Open the gallery panel and populate 28 pictured themes (> MAX_PICTURES = 24).
    createdBtn!.listeners.click[0]()
    const galleryShas = Array.from({ length: 28 }, (_, i) => (i + 1).toString(16).padStart(64, '0'))
    api.receive({
      t: 'library',
      current: null,
      themes: galleryShas.map((sha, i) => ({
        id: i === 0 ? 'official-orbit' : i === 1 ? 'hs-garden' : `official-t-${i}`,
        name: `Theme ${i}`,
        source: i === 1 ? 'imported' : 'official',
        tags: i <= 1 ? ['scenery'] : [],
        author: 'official',
        license: 'CC0',
        hasPicture: true,
        pictureSha: sha,
        defaultVariant: 'light',
        swatches: { light: ['#fff', '#eee', '#c64', '#222'], dark: ['#111', '#222', '#c64', '#eee'] },
      })),
    })

    const buttons = createdBtn!.parentElement!.parentElement!.querySelectorAll('button')
    const control = (name: string) => {
      const button = buttons.find(b => b.getAttribute('data-control') === name)
      assert.ok(button, name)
      return button
    }
    assert.equal(control('genre-scenery').querySelector('b')?.textContent, '1', 'imported tags apply; official-orbit stays in sci-fi')
    control('mcp-tip-help').listeners.click[0]()
    control('mcp-tip-studio').listeners.click[0]()
    assert.deepEqual(sent.slice(-2), [{ t: 'open', what: 'mcp-help' }, { t: 'open', what: 'mcp-studio' }])
    for (const sha of galleryShas) {
      api.receive({ t: 'picture', sha256: sha, mimeType: 'image/png', data: 'AA==' })
    }
    assert.equal(created.length, 28)
    assert.equal(revoked.length, 0, 'rendered gallery thumbnails must stay pinned and never be revoked while panel is open')

    // An unmounted picture still gets evicted once unpinned entries push past cap, without revoking mounted gallery thumbnails.
    const unmountedSha1 = 'd'.repeat(64)
    const unmountedSha2 = 'e'.repeat(64)
    api.receive({ t: 'picture', sha256: unmountedSha1, mimeType: 'image/png', data: 'AA==' })
    api.receive({ t: 'picture', sha256: unmountedSha2, mimeType: 'image/png', data: 'AA==' })
    assert.equal(revoked.includes('blob:thumb-29'), true, 'unmounted blob URL is evicted')
    for (let i = 1; i <= 28; i++) {
      assert.equal(revoked.includes(`blob:thumb-${i}`), false, `mounted thumbnail blob:thumb-${i} must not be revoked`)
    }

    // Trigger teardown() via pet window transition -> every remaining Blob URL in state.pictures must be revoked.
    assert.ok(htmlObserverCb, 'html MutationObserver should be registered')
    root.dataset.windowKind = 'pet'
    htmlObserverCb!()
    assert.equal(new Set(revoked).size, created.length, 'teardown() must revoke every remaining cached Blob URL')
  })
})
