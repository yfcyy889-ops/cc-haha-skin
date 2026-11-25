import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildPrompt } from '../../apps/studio/src/prompt.js'

const STYLES = ['anime', 'watercolor', 'ink', 'photo', 'pixel', 'minimal']

describe('AI background prompt builder (apps/studio/src/prompt.js)', () => {
  it('generates zh and en prompts for every style with composition zones and no-baked-particles constraints', () => {
    for (const style of STYLES) {
      const zh = buildPrompt({ lang: 'zh', style, mood: 'dark', person: 'none', subject: '冬夜书房', hex: '#C96442' })
      assert.match(zh, /16:10/)
      assert.match(zh, /左侧约 18%/)
      assert.match(zh, /中间约 60%/)
      assert.match(zh, /冬夜书房/)
      assert.match(zh, /#C96442/)
      assert.match(zh, /不要把飘雪、花瓣/)
      assert.match(zh, /画面中没有人物/)

      const en = buildPrompt({ lang: 'en', style, mood: 'light', person: 'right', subject: 'sunlit conservatory', hex: '#2E7D6F' })
      assert.match(en, /16:10/)
      assert.match(en, /LEFT 18%/)
      assert.match(en, /MIDDLE 60%/)
      assert.match(en, /sunlit conservatory/)
      assert.match(en, /#2E7D6F/)
      assert.match(en, /do not bake falling snow, petals/i)
      assert.match(en, /FAR RIGHT \(85–96%/)
    }
  })

  it('clamps overly long subjects and falls back gracefully on unknown options', () => {
    const longSubject = 'a'.repeat(120)
    const out = buildPrompt({ lang: 'fr', style: 'unknown', mood: 'unknown', person: 'unknown', subject: longSubject, hex: '#123456' })
    assert.ok(!out.includes('a'.repeat(81)), 'subject is capped at 80 chars')
    assert.match(out, /16:10/)
  })
})
