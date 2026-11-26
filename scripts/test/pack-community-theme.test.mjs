import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PRESETS, detectPreset, packIdFromSlug, slugify } from '../pack-community-theme.mjs'

test('pack-community-theme detects character-appropriate presets and safe slugs', () => {
  assert.equal(detectPreset('露西-边缘行者.png'), 'cyber')
  assert.equal(detectPreset('流萤-firefly.webp'), 'firefly')
  assert.equal(detectPreset('超天酱-choten.jpg'), 'angel')
  assert.equal(detectPreset('伊蕾娜-starfall.webp'), 'magic')
  assert.equal(detectPreset('蓝色大肥鱼-whale.png'), 'ocean')
  assert.equal(detectPreset('桌沿萌猫.png'), 'cozy')
  assert.equal(detectPreset('mystery-wallpaper', 'light'), 'sakura')
  assert.equal(detectPreset('mystery-wallpaper', 'dark'), 'magic')
  assert.ok(Object.keys(PRESETS).length >= 8)
  assert.equal(slugify('Lucy Edgerunners'), 'lucy-edgerunners')
  assert.match(slugify('露西'), /^theme-[a-z0-9]+$/)
  assert.equal(packIdFromSlug('lucy'), 'community-lucy')
  assert.equal(packIdFromSlug('community-lucy'), 'community-lucy')
})
