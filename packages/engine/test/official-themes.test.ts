import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { CUSTOM_THEME_TOKENS, check, checkSyntax, isCustomThemeId, parseCustomThemeJson, parseSkinStyle, readThemePack, verifyManifestFiles, type ThemeTokens } from '../src/index.ts'

// Every folder under themes/ is a theme that ships with the project, so it has to
// pass the same checks cc-haha runs on import, plus every readability rule.
const root = join(import.meta.dirname, '../../../themes')
const folders = readdirSync(root).filter(name => statSync(join(root, name)).isDirectory())

test('the repository ships at least one official theme', () => {
  assert.ok(folders.length > 0)
})

for (const folder of folders) {
  test(`themes/${folder} imports cleanly and reads well`, async () => {
    const dir = join(root, folder)
    const files = new Map(readdirSync(dir).map(name => [name, new Uint8Array(readFileSync(join(dir, name)))]))
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    assert.equal(manifest.format, 'cc-haha-skin-theme')
    assert.ok(isCustomThemeId(manifest.id), `${manifest.id} is not a valid theme id`)
    assert.ok(manifest.license?.id, 'every shipped theme states its licence')
    assert.ok(files.has('LICENSE.txt'), 'every shipped theme carries LICENSE.txt')
    await verifyManifestFiles(files, manifest.files)

    const parsed = parseCustomThemeJson(JSON.parse(readFileSync(join(dir, 'theme.json'), 'utf8')))
    assert.ok(parsed.ok, parsed.ok ? '' : parsed.reason)
    if (!parsed.ok) return
    assert.deepEqual(parsed.rejected, [])
    if (parsed.background) assert.ok(files.has(parsed.background.file), 'the background the theme names is in the folder')

    for (const variant of ['light', 'dark'] as const) {
      const tokens = parsed.variants[variant]
      assert.equal(Object.keys(tokens).length, CUSTOM_THEME_TOKENS.length, `${variant} sets every token`)
      const failing = check(tokens as ThemeTokens).filter(r => !r.pass).map(r => `${r.label} ${r.ratio.toFixed(2)}`)
      assert.deepEqual(failing, [], `${variant} readability`)
      const style = parseSkinStyle(JSON.parse(readFileSync(join(dir, 'theme.json'), 'utf8')))
      if (style.syntax) {
        const bad = checkSyntax(style.syntax[variant], tokens as ThemeTokens).filter(r => !r.pass).map(r => `${r.label} ${r.ratio.toFixed(2)}`)
        assert.deepEqual(bad, [], `${variant} code colours`)
      }
    }
    // Stickers and the pet are real, still PNG or WebP pictures within the limits.
    const read = await readThemePack(files)
    assert.equal(read.stickers.length, read.design.stickers?.length ?? 0)
  })
}
