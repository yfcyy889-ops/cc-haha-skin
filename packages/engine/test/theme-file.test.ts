import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  EDITABLE_TOKENS, PackError, ThemeFileError, allowsRemix, buildCustomThemeCss, buildThemeJson, buildThemePack, ccHahaSurfaces,
  designTokens, heroScrim, isCustomThemeId, layoutAlphas, nameFor, parseCustomThemeJson, readThemePack, readZip, skinRegions, surfaceAlphas, writeZip, type ThemeDesign,
} from '../src/index.ts'

import { png } from './fixtures/png.ts'

const design = (over: Partial<ThemeDesign> = {}): ThemeDesign => ({
  mode: 'dark', nh: 264.537218, nc: 0.010843, ah: 268.20917, acc: 0.0712345, radius: 1.15,
  overrides: { light: { ac: '#1C5961' }, dark: {} },
  background: { fx: 0.4, fy: 0.62, zoom: 1.3, blur: 8, read: { light: 0.9, dark: 0.74 } },
  name: '夜 · 群青', author: '小林', license: 'remix', version: '1.0.0', remixOf: null,
  ...over,
})
// Real 1×1 static VP8 WebP fixture (valid RIFF/WEBP header and keyframe).
const picture = { data: new Uint8Array(Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64')), ext: 'webp' as const }
const createdAt = '2026-10-14T00:00:00.000Z'

async function roundTrip(d: ThemeDesign, pic = picture as typeof picture | null) {
  const files = await buildThemePack(d, pic, { createdAt })
  return readThemePack(await readZip(writeZip(files)))
}

describe('theme files', () => {
  it('reads back exactly the design that was written, picture included', async () => {
    const d = design()
    const back = await roundTrip(d)
    assert.deepEqual(back.design, d)
    assert.deepEqual(back.picture?.data, picture.data)
    assert.equal(back.picture?.mimeType, 'image/webp')
    assert.equal(back.info?.name, d.name)
    assert.equal(back.info?.createdAt, createdAt)
    assert.ok(back.info?.id && isCustomThemeId(back.info.id))
    assert.equal(back.remixAllowed, true)
  })

  it('reads back a theme without a picture, and the same theme twice gets the same id', async () => {
    const d = design({ background: null, mode: 'light', overrides: { light: {}, dark: { t3: '#9AA0A8' } } })
    const back = await roundTrip(d, null)
    assert.deepEqual(back.design, d)
    assert.equal(back.picture, null)
    const a = await buildThemePack(d, null, { createdAt })
    const b = await buildThemePack(d, null, { createdAt: '2027-01-01T00:00:00.000Z' })
    assert.equal(JSON.parse(new TextDecoder().decode(a[0].data)).id, JSON.parse(new TextDecoder().decode(b[0].data)).id)
  })

  it('writes theme.json that cc-haha accepts without dropping anything', () => {
    const parsed = parseCustomThemeJson(buildThemeJson(design(), 'background.webp'))
    assert.ok(parsed.ok)
    if (!parsed.ok) return
    assert.deepEqual(parsed.rejected, [])
    assert.equal(parsed.background?.file, 'background.webp')
    assert.equal(parsed.background?.alpha.dark.main, 0.74)
  })

  it('keeps the saved colours when the numbers alone would give different ones', async () => {
    const d = design({ background: null })
    const files = await buildThemePack(d, null, { createdAt })
    const theme = JSON.parse(new TextDecoder().decode(files.find(f => f.path === 'theme.json')!.data))
    // A pack from a generator that no longer exists: no inputs, one colour nobody overrode on purpose.
    delete theme.inputs
    delete theme.overrides
    theme.variants.dark['--cc-ac'] = '#C0FFEE'
    const back = await readThemePack(new Map([['theme.json', new TextEncoder().encode(JSON.stringify(theme))]]))
    const tokens = designTokens(back.design)
    for (const v of ['light', 'dark'] as const) {
      for (const k of EDITABLE_TOKENS) assert.equal(tokens[v][k], theme.variants[v]['--cc-' + k], `${v} ${k}`)
    }
    assert.equal(back.info, null)
  })

  it('reads every official theme back to the colours it ships', async () => {
    const root = join(import.meta.dirname, '../../../themes')
    const personalUse = new Set(['claudette', 'whitedragon', 'whale', 'hakimi', 'deskcats'])
    for (const folder of readdirSync(root).filter(n => statSync(join(root, n)).isDirectory())) {
      const dir = join(root, folder)
      const files = new Map(readdirSync(dir).map(n => [n, new Uint8Array(readFileSync(join(dir, n)))]))
      const back = await readThemePack(files)
      const shipped = JSON.parse(readFileSync(join(dir, 'theme.json'), 'utf8')).variants
      const tokens = designTokens(back.design)
      for (const v of ['light', 'dark'] as const) {
        for (const k of EDITABLE_TOKENS) assert.equal(tokens[v][k], shipped[v]['--cc-' + k], `${folder} ${v} ${k}`)
      }
      assert.deepEqual(back.design.overrides, { light: {}, dark: {} }, `${folder} reopens without stray hand edits`)
      const personal = personalUse.has(folder)
      assert.equal(back.remixAllowed, !personal, `${folder} remix permission`)
      assert.equal(back.design.license, personal ? 'personal' : 'cc0')
    }
  })

  it('knows which licences allow a remix, and never widens one it does not know', async () => {
    assert.equal(allowsRemix('cc0'), true)
    assert.equal(allowsRemix({ id: 'remix' }), true)
    assert.equal(allowsRemix('personal'), false)
    assert.equal(allowsRemix('reserved'), false)
    assert.equal(allowsRemix('cc-by-nc-nd'), false)
    assert.equal(allowsRemix(null), true)

    const files = await buildThemePack(design(), picture, { createdAt })
    const manifest = JSON.parse(new TextDecoder().decode(files[0].data))
    manifest.license = { id: 'some-future-licence', label: '?' }
    files[0] = { path: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(manifest)) }
    const back = await readThemePack(await readZip(writeZip(files)))
    assert.equal(back.design.license, 'reserved')
    assert.equal(back.remixAllowed, false)
  })

  it('refuses packs that were changed after they were made, or are not themes', async () => {
    const files = await buildThemePack(design(), picture, { createdAt })
    const tampered = files.map(f => (f.path === 'background.webp' ? { ...f, data: new Uint8Array([1, 2, 3]) } : f))
    await assert.rejects(readThemePack(await readZip(writeZip(tampered))), (e: unknown) => e instanceof PackError && e.code === 'checksum-mismatch')
    await assert.rejects(readThemePack(new Map()), (e: unknown) => e instanceof ThemeFileError && e.code === 'no-theme-json')
    await assert.rejects(readThemePack(new Map([['theme.json', new TextEncoder().encode('{nope')]])), (e: unknown) => e instanceof ThemeFileError && e.code === 'bad-json')
    await assert.rejects(readThemePack(new Map([['theme.json', new TextEncoder().encode('{"$format":"other"}')]])), (e: unknown) => e instanceof ThemeFileError && e.code === 'not-a-theme')
  })

  it('validates background image magic, format match, animation, and dimension bounds in readThemePack (E3)', async () => {
    // Corrupt / truncated background rejected as bad-picture.
    const corruptFiles = await buildThemePack(design(), { data: new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4, 87, 69, 66, 80]), ext: 'webp' }, { createdAt })
    await assert.rejects(readThemePack(await readZip(writeZip(corruptFiles))), (e: unknown) => e instanceof ThemeFileError && e.code === 'bad-picture')

    // PNG bytes claiming .webp extension rejected.
    const mismatchFiles = await buildThemePack(design(), { data: png(16, 16), ext: 'webp' }, { createdAt })
    await assert.rejects(readThemePack(await readZip(writeZip(mismatchFiles))), (e: unknown) => e instanceof ThemeFileError && e.code === 'bad-picture')

    // Animated PNG background rejected.
    const apngBase = png(16, 16)
    const apng = new Uint8Array(apngBase.length + 20)
    apng.set(apngBase.subarray(0, 33), 0)
    apng.set([0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], 33)
    apng.set(apngBase.subarray(33), 53)
    const animFiles = await buildThemePack(design(), { data: apng, ext: 'png' }, { createdAt })
    await assert.rejects(readThemePack(await readZip(writeZip(animFiles))), (e: unknown) => e instanceof ThemeFileError && e.code === 'bad-picture')

    // Oversized dimensions (> 8192) rejected.
    const hugeHeader = png(16, 16)
    new DataView(hugeHeader.buffer).setUint32(16, 9000)
    const hugeFiles = await buildThemePack(design(), { data: hugeHeader, ext: 'png' }, { createdAt })
    await assert.rejects(readThemePack(await readZip(writeZip(hugeFiles))), (e: unknown) => e instanceof ThemeFileError && e.code === 'bad-picture')
  })
})

describe('what cc-haha paints', () => {
  it('keeps the reading surface for the column and opens up the regions without running text', () => {
    assert.deepEqual(surfaceAlphas(0.9), { col: 0.9, amb: 0.38, side: 0.64, home: 0.2, comp: 0.86, scrim: 0.52 })
    // Floors where there is text to read; the new-session page may show the picture in full.
    assert.deepEqual(surfaceAlphas(0.5), { col: 0.5, amb: 0, side: 0.4, home: 0, comp: 0.6, scrim: 0.72 })
  })

  it('lifts the sidebar and the title backing where a layout says so, and reads the lift back', async () => {
    const lifted = { ...design().background!, lift: { dark: { side: 0.82, scrim: 0.8 } } }
    assert.deepEqual(layoutAlphas(lifted, 'dark'), { ...surfaceAlphas(lifted.read.dark), side: 0.82, scrim: 0.8 })
    assert.deepEqual(layoutAlphas(lifted, 'light'), surfaceAlphas(lifted.read.light))
    // Never lower than the reading strength gives, and the backing never past 0.9.
    assert.equal(layoutAlphas({ read: lifted.read, lift: { dark: { side: 0.1, scrim: 2 } } }, 'dark').side, surfaceAlphas(lifted.read.dark).side)
    assert.equal(layoutAlphas({ read: lifted.read, lift: { dark: { scrim: 2 } } }, 'dark').scrim, 0.9)
    const files = await buildThemePack(design({ background: lifted }), picture, { createdAt })
    const back = await readThemePack(await readZip(writeZip(files)))
    assert.deepEqual(back.design.background!.lift, { dark: { side: 0.82, scrim: 0.8 } })
  })

  it('with the patch, uses the reading surface for the whole main area and floors both surfaces', () => {
    assert.deepEqual(ccHahaSurfaces(surfaceAlphas(0.82)), { main: 0.82, sidebar: 0.56 })
    assert.deepEqual(ccHahaSurfaces(surfaceAlphas(0.5)), { main: 0.5, sidebar: 0.5 })
    assert.deepEqual(ccHahaSurfaces(surfaceAlphas(1)), { main: 1, sidebar: 0.74 })
  })

  it('the site preview draws the same opacities as the manager (apps/web/shared/preview.js)', async () => {
    const { previewRegions, heroScrim: previewScrim } = await import('../../../apps/web/shared/preview.js')
    for (let read = 0.5; read <= 1.0001; read += 0.01) {
      const a = surfaceAlphas(read)
      assert.deepEqual(previewRegions(a), skinRegions(a), `read ${read.toFixed(2)}`)
      assert.equal(previewScrim(a.home), heroScrim(a.home))
    }
    assert.deepEqual(previewRegions({ col: 0.1, amb: 0, side: 0, home: 0, comp: 0 }), skinRegions({ col: 0.1, amb: 0, side: 0, home: 0, comp: 0 }))
  })

  it('matches the stylesheet the patch builds from a stored theme', async () => {
    const files = await buildThemePack(design(), picture, { createdAt })
    const theme = parseCustomThemeJson(JSON.parse(new TextDecoder().decode(files.find(f => f.path === 'theme.json')!.data)))
    assert.ok(theme.ok)
    if (!theme.ok) return
    const css = buildCustomThemeCss(theme, 'data:image/webp;base64,AAAA')
    for (const v of ['light', 'dark'] as const) {
      const want = ccHahaSurfaces(surfaceAlphas(design().background!.read[v]))
      assert.ok(css.includes(`--color-background: rgba(var(--cc-bg-rgb), ${Math.round(want.main * 1000) / 1000});`), `${v} main ${want.main}`)
    }
  })
})

describe('English', () => {
  it('names themes in English when asked, from the same inputs', () => {
    const inp = { mode: 'dark' as const, nc: 0.01, ah: 268 }
    assert.equal(nameFor(inp, true), '夜 · 群青')
    assert.equal(nameFor(inp, true, 'en'), 'Night · Ultramarine')
    assert.equal(nameFor({ mode: 'light', nc: 0.02, ah: 10 }, false, 'en'), 'Paper · Rouge')
  })

  it('writes README.txt and the manifest words in English without touching theme.json or the id', async () => {
    const zh = await buildThemePack(design(), picture, { createdAt })
    const en = await buildThemePack(design(), picture, { createdAt, lang: 'en' })
    const file = (files: typeof zh, path: string) => new TextDecoder().decode(files.find(f => f.path === path)!.data)
    assert.equal(file(en, 'theme.json'), file(zh, 'theme.json'))
    assert.equal(JSON.parse(file(en, 'manifest.json')).id, JSON.parse(file(zh, 'manifest.json')).id)
    assert.match(file(en, 'README.txt'), /theme pack/)
    assert.doesNotMatch(file(en, 'README.txt').split('\n').slice(1).join('\n'), /[\u4e00-\u9fff]/, 'only the theme’s own name may be Chinese')
    assert.equal(JSON.parse(file(en, 'manifest.json')).license.label, 'Remixes allowed, with credit')
    const back = await readThemePack(await readZip(writeZip(en)))
    assert.deepEqual(back.design, design())
  })

  it('round-trips second effect layer and wind through theme pack export and import', async () => {
    const layered = design({
      effects: {
        particles: { kind: 'aurora', density: 0.4, speed: 0.3, size: 0.5, opacity: 0.75, color: null, where: 'home' },
        second: { kind: 'snow', density: 0.45, speed: 0.35, size: 0.5, opacity: 0.85, color: '#FFFFFF', where: 'always' },
        wind: { strength: 0.75, direction: -0.6 },
        motion: { drift: 0.25, parallax: 0.3 },
      },
    })
    const files = await buildThemePack(layered, picture, { createdAt })
    const back = await readThemePack(await readZip(writeZip(files)))
    assert.deepEqual(back.design.effects, layered.effects)
  })

  it('keeps the message template and its values on a pack error', async () => {
    const files = (await buildThemePack(design(), picture, { createdAt })).map(f => f.path === 'theme.json' ? { ...f, data: new TextEncoder().encode('{not json') } : f)
    await assert.rejects(readThemePack(await readZip(writeZip(files))), (e: unknown) => {
      assert.ok(e instanceof ThemeFileError || e instanceof PackError)
      if (e instanceof ThemeFileError) {
        assert.equal(e.template, '{file} 里的 JSON 格式有误。')
        assert.equal(e.message, 'theme.json 里的 JSON 格式有误。')
      }
      return true
    })
  })
})

