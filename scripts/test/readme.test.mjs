import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { describe, it } from 'node:test'
import { PARTICLE_KINDS } from '../../packages/engine/src/decor.ts'
import { FRAMES } from '../../packages/engine/src/ornaments.ts'
import { UI_PROFILES, UI_PROFILE_GROUPS } from '../../packages/engine/src/profiles.ts'
import { check, generate, RULES } from '../../packages/engine/src/generate.ts'
import { checkSyntax, syntaxColors } from '../../packages/engine/src/style.ts'
import { heroBacking, skinRegions } from '../../packages/engine/src/skin.ts'
import { PATTERNS } from '../../apps/studio/src/patterns.js'

const root = new URL('../../', import.meta.url)
const readmes = ['README.md', 'README.en.md'].map(name => ({ name, text: readFileSync(new URL(name, root), 'utf8') }))

// These three totals are printed in banner.webp and banner-en.webp too.
// If the catalogues change, update both banners together with the README declarations.
const BANNER_COUNTS = { effects: 21, ornaments: 16, styles: 12 }
const counts = {
  effects: PARTICLE_KINDS.length,
  ornaments: FRAMES.filter(frame => frame !== 'none').length,
  styles: UI_PROFILES.length,
}

function localReference(reference, document = 'README.md') {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(reference)) return null
  const path = reference.split(/[?#]/, 1)[0]
  if (!path) return null
  // Keep escaping intact until fs converts the file URL, including encoded # or ? characters.
  return new URL(path, new URL(document, root))
}

function references(markdown) {
  const text = markdown.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '')
  const found = [...text.matchAll(/\[[^\]]*\]\((<[^>]+>|[^\s)]+)(?:\s+"[^"]*")?\)/g)]
    .map(match => match[1].replace(/^<|>$/g, ''))
  for (const tag of text.matchAll(/<(?:img|source|a)\b[^>]*>/gi)) {
    for (const [, attribute, value] of tag[0].matchAll(/\b(src|href|srcset)="([^"]*)"/gi)) {
      found.push(...(attribute.toLowerCase() === 'srcset' ? value.split(',').map(item => item.trim().split(/\s+/)[0]) : [value]))
    }
  }
  return found
}

function declaredCount(text, pattern, label) {
  const match = pattern.exec(text)
  assert.ok(match, `README declares ${label}`)
  return Number(match[1])
}

describe('README contracts', () => {
  for (const { name, text } of readmes) {
    it(`${name}: resolves every local link and image, including picture sources`, () => {
      const paths = references(text).map(reference => ({ reference, url: localReference(reference, name) })).filter(item => item.url)
      assert.ok(paths.length > 20, 'check document links as well as the images')
      const missing = []
      for (const { reference, url } of paths) {
        let info
        try { info = statSync(url) } catch { missing.push(`${reference} → ${fileURLToPath(url)}`); continue }
        if (reference.split(/[?#]/, 1)[0].endsWith('/')) assert.ok(info.isDirectory(), `${reference} points to a directory`)
      }
      assert.deepEqual([...new Set(missing)], [], `${name}: all local references exist`)
    })

    it(`${name}: gives every content image an explicit width and nonempty alt text`, () => {
      const images = [...text.matchAll(/<img\b[^>]*>/gi)]
      assert.ok(images.length >= 10)
      for (const [image] of images) {
        assert.match(image, /\bwidth="\d+%?"/, image)
        assert.match(image, /\balt="[^"\s][^"]*"/, image)
      }
    })
  }

  it('handles encoded paths, query strings, fragments and directory links', () => {
    assert.ok(statSync(localReference('README%2Een.md?raw=1#faq')).isFile())
    assert.ok(statSync(localReference('apps/manager/#macos-和-linux')).isDirectory())
    for (const external of ['https://example.com/image.webp', '//example.com/image.webp', '#faq', 'mailto:test@example.com', 'data:image/png;base64,AA==']) {
      assert.equal(localReference(external), null)
    }
  })

  it('keeps the Chinese and English H2 structure aligned', () => {
    const headings = readmes.map(({ text }) => [...text.matchAll(/^## (.+)$/gm)])
    assert.equal(headings[0].length, 15)
    assert.equal(headings[0].length, headings[1].length)
  })

  it('matches the visible README catalogue counts to the exported catalogues and banner totals', () => {
    assert.deepEqual(counts, BANNER_COUNTS, 'catalogue changes need matching banner artwork')
    assert.deepEqual(UI_PROFILE_GROUPS.flatMap(group => group.profiles.map(profile => profile.id)), [...UI_PROFILES])
    const [zh, en] = readmes.map(({ text }) => text)
    for (const [text, patterns] of [
      [zh, { effects: /^## (\d+) 种动效$/m, ornaments: /^(\d+) 套边框花纹/m, styles: /^## \d+ 大类 · (\d+) 种风格$/m, families: /^## (\d+) 大类 · \d+ 种风格$/m, backgrounds: /工坊提供 (\d+) 种图案背景/ }],
      [en, { effects: /^## (\d+) ambient effects$/m, ornaments: /^(\d+) ornament sets/m, styles: /^## \d+ families · (\d+) styles$/m, families: /^## (\d+) families · \d+ styles$/m, backgrounds: /choose from (\d+) pattern backgrounds/ }],
    ]) {
      for (const [label, total] of Object.entries({ ...counts, families: UI_PROFILE_GROUPS.length, backgrounds: PATTERNS.length })) {
        assert.equal(declaredCount(text, patterns[label], label), total, `${label} count agrees with implementation`)
      }
    }
  })

  it('describes conditional readability totals using the studio checks that actually run', () => {
    const source = readFileSync(new URL('apps/studio/src/main.js', root), 'utf8')
    // Run these existing functions with controlled state; do not copy their counting logic.
    function studioFunction(name) {
      const start = source.indexOf(`  function ${name}(`)
      assert.ok(start >= 0, `${name} exists`)
      const end = source.indexOf('\n  function ', start + 1)
      assert.ok(end > start, `${name} has a following function`)
      return source.slice(start, end)
    }
    const program = new vm.Script(`${studioFunction('imageChecks')}\n${studioFunction('allChecks')}\nallChecks()`)
    const tokens = Object.fromEntries(['light', 'dark'].map(variant => [variant, generate({ mode: variant, nh: 220, nc: 0.012, ah: 260, acc: 0.1 }, variant)]))
    assert.equal(RULES.length, 14)
    assert.equal(checkSyntax(syntaxColors(tokens.light, 'light'), tokens.light).length, 9)

    for (const hasImage of [false, true]) {
      for (const syntax of [false, true]) {
        const groups = program.runInNewContext({
          HS: { check, regionContrast: () => 8 },
          E: { checkSyntax, syntaxColors, heroBacking, skinRegions },
          tokens: () => tokens,
          S: { read: { light: 0.8, dark: 0.8 }, lift: { light: {}, dark: {} }, style: { syntax } },
          sampleWall: () => hasImage ? { d: [], w: 100, off: 0 } : null,
          alphas: () => ({}),
          REGIONS: Object.fromEntries(['side', 'tabs', 'chat', 'home'].map(id => [id, { x0: 0, x1: 1, y0: 0, y1: 1 }])),
        })
        const expected = 14 + (hasImage ? 4 : 0) + (syntax ? 9 : 0)
        assert.equal(groups.length, 2)
        for (const group of groups) assert.equal(group.list.length, expected, `picture=${hasImage}, syntax=${syntax}`)
        if (hasImage && syntax) assert.equal(groups.reduce((total, group) => total + group.list.length, 0), 54)
      }
    }

    assert.match(readmes[0].text, /各 14 条基础规则；有背景图时各加 4 条像素检查，开启代码配色时各加 9 条代码检查。两项同时启用时，每套 27 条、合计 54 条；总数随设置变化/)
    assert.match(readmes[1].text, /14 base rules per light\/dark variant, plus 4 pixel checks when a background picture is present and 9 code checks when syntax colours are enabled\. With both enabled, that is 27 per variant, 54 in total; the count follows your settings/)
  })
})
