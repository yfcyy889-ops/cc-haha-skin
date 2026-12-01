// The English dictionary (apps/web/shared/i18n/en.js) against the sources:
// every Chinese string the scripts, the API and the engine can show has an
// English entry with the same {placeholders} and HTML tags, and no English
// entry still contains Chinese. Static page text is covered by check:site.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { collectKeys, placeholders } from '../i18n-keys.mjs'
import EN from '../../apps/web/shared/i18n/en.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const tags = s => [...s.matchAll(/<(\/?[a-z]+)/gi)].map(m => m[1].toLowerCase()).sort()

describe('English dictionary', async () => {
  const keys = await collectKeys()

  it('has every string the scripts, the API and the engine use', () => {
    const missing = [...keys.keys()].filter(k => !(k in EN))
    assert.deepEqual(missing, [], `missing from en.js (run node scripts/i18n-keys.mjs): ${missing.slice(0, 10).join(' | ')}`)
  })

  it('covers all Studio toolbar fallback button labels consistently with craft-ui.js', () => {
    const studioHtml = readFileSync(join(ROOT, 'apps/studio/index.html'), 'utf8')
    const expectedButtons = [
      ['导出 .zip', 'Export .zip'],
      ['对比原版', 'Original'],
      ['双版同看', 'Dual'],
      ['构图线', 'Guides'],
      ['自动衬底', 'Auto mat'],
    ]
    for (const [zh, en] of expectedButtons) {
      assert.ok(studioHtml.includes(`>${zh}</button>`), `expected Studio fallback label "${zh}" in apps/studio/index.html`)
      assert.equal(EN[zh], en, `expected EN["${zh}"] to equal "${en}"`)
    }
  })

  it('keeps placeholders and tags, and leaves no Chinese in the English', () => {
    for (const [zh, en] of Object.entries(EN)) {
      assert.deepEqual(placeholders(en), placeholders(zh), `placeholders differ: ${zh}`)
      assert.deepEqual(tags(en), tags(zh), `tags differ: ${zh}`)
      assert.doesNotMatch(en, /[㐀-鿿]/, `Chinese left in the English for: ${zh}`)
    }
  })
})
