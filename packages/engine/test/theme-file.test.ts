import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  EDITABLE_TOKENS, PackError, ThemeFileError, allowsRemix, buildThemeJson, buildThemePack, designTokens,
  isCustomThemeId, parseCustomThemeJson, readThemePack, readZip, writeZip, type ThemeDesign,
} from '../src/index.ts'

const design = (over: Partial<ThemeDesign> = {}): ThemeDesign => ({
  mode: 'dark', nh: 264.537218, nc: 0.010843, ah: 268.20917, acc: 0.0712345, radius: 1.15,
  overrides: { light: { ac: '#1C5961' }, dark: {} },
  background: { fx: 0.4, fy: 0.62, zoom: 1.3, blur: 8, read: { light: 0.9, dark: 0.74 } },
  name: '夜 · 群青', author: '小林', license: 'remix', version: '1.0.0', remixOf: null,
  ...over,
})
const picture = { data: new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4, 87, 69, 66, 80]), ext: 'webp' as const }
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
      assert.equal(back.remixAllowed, true, `${folder} is CC0, so it may be remixed`)
      assert.equal(back.design.license, 'cc0')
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
})
