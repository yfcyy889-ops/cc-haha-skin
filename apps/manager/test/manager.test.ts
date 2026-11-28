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
import { parseArgs } from '../src/main.ts'
import { ambientSource, parsePageMessage, rendererSource, versionFromUserAgent } from '../src/manager.ts'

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

  it('puts the current theme into the page script as JSON', () => {
    const src = rendererSource({ id: 'official-dawn', css: ':root{--a:"\u2028"}', picture: null })
    assert.ok(!src.includes('/*INITIAL*/'))
    assert.ok(src.includes('"id":"official-dawn"'))
    assert.ok(!src.includes('\u2028'), 'line separators are escaped')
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
    return new Library({ dataDir, officialDir: join(ROOT, 'themes'), officialNames: { 'official-dawn': 'Dawn Hills' } })
  }

  it('lists the official themes first (featured flagship themes at the top), with English names where known', async () => {
    const lib = fresh()
    const list = await lib.list()
    const raw = readdirSync(join(ROOT, 'themes'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
    const featured = FEATURED_OFFICIAL_SLUGS.filter(slug => raw.includes(slug))
    const rest = raw.filter(slug => !featured.includes(slug as (typeof FEATURED_OFFICIAL_SLUGS)[number])).sort()
    const shipped = [...featured, ...rest].map(slug => `official-${slug}`)
    assert.deepEqual(list.map(t => t.id), shipped)
    assert.deepEqual(list.slice(0, featured.length).map(t => t.id), featured.map(slug => `official-${slug}`))
    assert.ok(shipped.length >= 7)
    const dawn = list.find(t => t.id === 'official-dawn')!
    assert.equal(dawn.nameEn, 'Dawn Hills')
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

  it('reads its options and passes the rest to cc-haha', () => {
    assert.deepEqual(parseArgs(['--app', '/a', '--data-dir', '/d', '--trace', '--', '--lang=zh-CN']), { app: '/a', dataDir: '/d', official: null, trace: true, passthrough: ['--lang=zh-CN'], protocolUris: [] })
    assert.deepEqual(parseArgs(['C:\\project']).passthrough, ['C:\\project'])
    const withUri = parseArgs(['--', 'cc-haha-skin://install?id=official-dawn&v=1.7.0', '--lang=en'])
    assert.deepEqual(withUri.passthrough, ['--lang=en'])
    assert.deepEqual(withUri.protocolUris, ['cc-haha-skin://install?id=official-dawn&v=1.7.0'])
  })
})
