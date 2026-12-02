// Rewrite theme.json and manifest.json of the official themes after their
// pictures or the engine's look settings change, keeping each theme's name,
// id, licence, inputs and hand-picked colours.
//
//   node scripts/refresh-official-themes.mjs          # all of themes/*
//   node scripts/refresh-official-themes.mjs --check  # only report what would change
//
// Picture provenance: docs/artwork-2026-10-27.md and docs/artwork-2026-11-10.md.
// Run `npm test` afterwards:
// packages/engine/test/official-themes.test.ts checks every readability rule.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const E = await import(pathToFileURL(join(root, 'packages/engine/src/index.ts')).href)

/**
 * How each official theme sits over its picture. `lift` raises the sidebar
 * and the new-session title's backing where the picture needs it: the values
 * the studio's readability fixes arrive at for these pictures, with a little margin (the browser
 * check in scripts/check-site.mjs opens every official theme in the studio and
 * fails if any readability check does).
 */
export const LOOK = {
  vermilion: { fx: 0.85, fy: 0.5, read: { light: 0.82, dark: 0.9 }, lift: { light: { side: 0.8, scrim: 0.68 }, dark: { side: 0.88, scrim: 0.84 } }, glass: 12, workBlur: 6, blur: 0 },
  skyport: { read: { light: 0.9, dark: 0.94 }, lift: { light: { side: 0.88, scrim: 0.72 }, dark: { side: 0.94, scrim: 0.88 } }, glass: 15, workBlur: 9, blur: 0 },
  dawn: { read: { light: 0.52, dark: 0.9 }, lift: { light: {}, dark: { side: 0.82, scrim: 0.86 } }, glass: 18, workBlur: 8, blur: 0 },
  harbor: { read: { light: 0.82, dark: 0.68 }, lift: { light: { side: 0.74, scrim: 0.76 }, dark: {} }, glass: 18, workBlur: 8, blur: 0 },
  ink: { read: { light: 0.52, dark: 0.9 }, lift: { light: {}, dark: { side: 0.82, scrim: 0.86 } }, glass: 14, workBlur: 6, blur: 0 },
  moss: { read: { light: 0.82, dark: 0.58 }, lift: { light: { side: 0.74, scrim: 0.78 }, dark: {} }, glass: 18, workBlur: 8, blur: 0 },
  aurora: { read: { light: 0.82, dark: 0.62 }, lift: { light: { side: 0.76, scrim: 0.8 }, dark: {} }, glass: 18, workBlur: 8, blur: 0 },
  stardust: { read: { light: 0.82, dark: 0.72 }, lift: { light: { side: 0.76, scrim: 0.8 }, dark: {} }, glass: 18, workBlur: 8, blur: 0 },
  sunset: { read: { light: 0.7, dark: 0.88 }, lift: { light: {}, dark: { side: 0.8, scrim: 0.86 } }, glass: 18, workBlur: 8, blur: 0 },
  astral: { read: { light: 0.94, dark: 0.92 }, lift: { light: { side: 0.94, scrim: 0.78 }, dark: { side: 0.92, scrim: 0.74 } }, glass: 16, workBlur: 10, blur: 0 },
  sakura: { read: { light: 0.96, dark: 0.94 }, lift: { light: { side: 0.96, scrim: 0.65 }, dark: { side: 0.96, scrim: 0.86 } }, glass: 12, workBlur: 10, blur: 0 },
  tactical: { read: { light: 0.92, dark: 0.86 }, lift: { light: { side: 0.92, scrim: 0.84 }, dark: { side: 0.84, scrim: 0.76 } }, glass: 16, workBlur: 8, blur: 0 },
  celadon: { read: { light: 0.94, dark: 0.86 }, lift: { light: { side: 0.94, scrim: 0.84 }, dark: { side: 0.84, scrim: 0.74 } }, glass: 14, workBlur: 8, blur: 0 },
  neonstreet: { read: { light: 0.94, dark: 0.86 }, lift: { light: { side: 0.94, scrim: 0.84 }, dark: { side: 0.86, scrim: 0.72 } }, glass: 18, workBlur: 10, blur: 0 },
  rooftop: { read: { light: 0.88, dark: 0.94 }, lift: { light: { side: 0.84, scrim: 0.66 }, dark: { side: 0.94, scrim: 0.88 } }, glass: 14, workBlur: 8, blur: 0 },
  flowerfield: { read: { light: 0.94, dark: 0.88 }, lift: { light: { side: 0.94, scrim: 0.84 }, dark: { side: 0.86, scrim: 0.74 } }, glass: 16, workBlur: 10, blur: 0 },
  rainydesk: { fx: 0.78, fy: 0.5, read: { light: 0.9, dark: 0.84 }, lift: { light: { side: 0.86, scrim: 0.8 }, dark: { side: 0.74, scrim: 0.68 } }, glass: 14, workBlur: 8, blur: 0 },
  meadow: { fx: 0.78, fy: 0.5, read: { light: 0.88, dark: 0.92 }, lift: { light: { side: 0.86, scrim: 0.72 }, dark: { side: 0.9, scrim: 0.86 } }, glass: 14, workBlur: 8, blur: 0 },
  orbit: { fx: 0.8, fy: 0.5, read: { light: 0.92, dark: 0.88 }, lift: { light: { side: 0.88, scrim: 0.84 }, dark: { side: 0.7, scrim: 0.82 } }, glass: 16, workBlur: 8, blur: 0 },
  bamboo: { fx: 0.8, fy: 0.5, read: { light: 0.76, dark: 0.9 }, lift: { light: { side: 0.72, scrim: 0.64 }, dark: { side: 0.88, scrim: 0.84 } }, glass: 12, workBlur: 6, blur: 0 },
  forge: { fx: 0.8, fy: 0.5, read: { light: 0.92, dark: 0.7 }, lift: { light: { side: 0.88, scrim: 0.84 }, dark: { side: 0.7, scrim: 0.64 } }, glass: 14, workBlur: 8, blur: 0 },
  kyotorain: { fx: 0.8, fy: 0.5, read: { light: 0.92, dark: 0.74 }, lift: { light: { side: 0.88, scrim: 0.82 }, dark: { side: 0.74, scrim: 0.86 } }, glass: 16, workBlur: 8, blur: 0 },
  alpinelodge: { fx: 0.78, fy: 0.5, read: { light: 0.92, dark: 0.84 }, lift: { light: { side: 0.88, scrim: 0.82 }, dark: { side: 0.74, scrim: 0.76 } }, glass: 14, workBlur: 8, blur: 0 },
}

/**
 * What each official theme adds on top of its colours and picture: the finer
 * style (bubbles, the composer's glow, code and terminal colours), something
 * in the air, the picture's motion, stickers and a pet. The stickers and the
 * pet are drawn by scripts/art/decor.py.
 */
const FULL_STYLE = { accentActive: true, details: true, syntax: true, terminal: true }
const PROFILES = { vermilion: 'paper', skyport: 'glass', dawn: 'paper', harbor: 'retro', ink: 'paper', moss: 'natural', aurora: 'glass', stardust: 'neon', sunset: 'soft', astral: 'retro', sakura: 'vivid', tactical: 'terminal', celadon: 'retro', neonstreet: 'neon', rooftop: 'vivid', flowerfield: 'soft', press: 'paper', slate: 'line', midnight: 'line', mocha: 'soft', gruv: 'paper', nordic: 'quiet', obsidian: 'terminal', rainydesk: 'soft', meadow: 'glass', orbit: 'glass', bamboo: 'paper', forge: 'line', kyotorain: 'retro', alpinelodge: 'natural' }
// Art direction belongs to the whole work: frame placement, type and material
// are chosen together, rather than putting the same border over every picture.
const PRESENTATIONS = {
  vermilion: { frame: 'origami', ornamentStrength: 0.56, ornamentFinish: 'flat', material: 'parchment', font: 'serif', textSize: 15, codeSize: 13, lineHeight: 1.86, density: 'comfortable', workMode: 'ambient', focus: 'theme' },
  skyport: { frame: 'celestial', ornamentStrength: 0.62, ornamentFinish: 'metallic', ornamentColor: '#C59B48', material: 'glass', font: 'humanist', textSize: 15, lineHeight: 1.82, focus: 'theme' },
  dawn: { frame: 'print', ornamentStrength: 0.36, material: 'plain', font: 'humanist', textSize: 15, lineHeight: 1.8 },
  harbor: { frame: 'deco', ornamentStrength: 0.64, material: 'brushed', font: 'system', textSize: 15, lineHeight: 1.75 },
  moss: { frame: 'botanical', ornamentStrength: 0.48, material: 'plain', font: 'humanist' },
  astral: { frame: 'filigree', ornamentStrength: 0.72, material: 'glass', font: 'serif', textSize: 15, lineHeight: 1.8, focus: 'right' },
  sakura: { frame: 'lace', ornamentStrength: 0.52, material: 'linen', font: 'humanist', textSize: 15, lineHeight: 1.85, focus: 'right' },
  tactical: { frame: 'circuit', ornamentStrength: 0.66, ornamentFinish: 'glow', material: 'brushed', font: 'mono', textSize: 15, lineHeight: 1.75, focus: 'right' },
  celadon: { frame: 'cloud', ornamentStrength: 0.72, ornamentFinish: 'metallic', material: 'parchment', font: 'serif', textSize: 15, lineHeight: 1.82, focus: 'right' },
  neonstreet: { frame: 'pixel', ornamentStrength: 0.68, ornamentFinish: 'glow', material: 'glass', font: 'system', textSize: 15, lineHeight: 1.75, focus: 'right' },
  rooftop: { frame: 'deco', ornamentStrength: 0.44, ornamentFinish: 'flat', material: 'plain', font: 'humanist', textSize: 15, lineHeight: 1.82, focus: 'right' },
  flowerfield: { frame: 'nouveau', ornamentStrength: 0.66, ornamentFinish: 'metallic', material: 'glass', font: 'serif', textSize: 15, lineHeight: 1.82, focus: 'right' },
  stardust: { frame: 'celestial', ornamentStrength: 0.62 },
  sunset: { frame: 'nouveau', ornamentStrength: 0.5 },
  press: { frame: 'print', ornamentStrength: 0.52, material: 'parchment', font: 'serif', textSize: 16, codeSize: 13, lineHeight: 1.9, density: 'comfortable' },
  slate: { frame: 'fret', ornamentStrength: 0.34, material: 'plain', font: 'humanist', textSize: 15, codeSize: 13, lineHeight: 1.8, density: 'compact' },
  midnight: { frame: 'none', ornamentStrength: 0, material: 'plain', font: 'system', textSize: 15, codeSize: 13, lineHeight: 1.78, density: 'compact' },
  mocha: { frame: 'none', ornamentStrength: 0, material: 'plain', font: 'humanist', textSize: 15, codeSize: 13, lineHeight: 1.82, density: 'comfortable' },
  gruv: { frame: 'print', ornamentStrength: 0.28, material: 'parchment', font: 'mono', textSize: 15, codeSize: 13, lineHeight: 1.8, density: 'compact' },
  nordic: { frame: 'none', ornamentStrength: 0, material: 'plain', font: 'humanist', textSize: 15, codeSize: 13, lineHeight: 1.8, density: 'comfortable' },
  obsidian: { frame: 'circuit', ornamentStrength: 0.36, ornamentFinish: 'glow', material: 'plain', font: 'mono', textSize: 14, codeSize: 13, lineHeight: 1.74, density: 'compact' },
  rainydesk: { frame: 'deco', ornamentStrength: 0.42, material: 'plain', font: 'humanist', textSize: 15, codeSize: 13, lineHeight: 1.82, focus: 'right' },
  meadow: { frame: 'botanical', ornamentStrength: 0.44, material: 'glass', font: 'humanist', textSize: 15, codeSize: 13, lineHeight: 1.82, focus: 'right' },
  orbit: { frame: 'celestial', ornamentStrength: 0.5, ornamentFinish: 'glow', material: 'glass', font: 'system', textSize: 15, codeSize: 13, lineHeight: 1.78, focus: 'right' },
  bamboo: { frame: 'cloud', ornamentStrength: 0.46, material: 'parchment', font: 'serif', textSize: 15, codeSize: 13, lineHeight: 1.86, focus: 'right' },
  forge: { frame: 'fret', ornamentStrength: 0.44, ornamentFinish: 'metallic', material: 'brushed', font: 'mono', textSize: 15, codeSize: 13, lineHeight: 1.78, focus: 'right' },
  kyotorain: { frame: 'icecrack', ornamentStrength: 0.5, ornamentFinish: 'metallic', material: 'parchment', font: 'serif', textSize: 15, codeSize: 13, lineHeight: 1.82, focus: 'right' },
  alpinelodge: { frame: 'filigree', ornamentStrength: 0.44, material: 'linen', font: 'humanist', textSize: 15, codeSize: 13, lineHeight: 1.82, focus: 'right' },
}
// One colour direction per work, used by every surface and semantic token.
// Existing explicit hand-picked overrides remain intact. Pictures are unchanged.
const ART_DIRECTION = {
  dawn: { nh: 78, nc: 0.012, ah: 69.4, acc: 0.07 },
  harbor: { nh: 264, nc: 0.024, ah: 82, acc: 0.095 },
  aurora: { nh: 230, nc: 0.014, ah: 184, acc: 0.075 },
  sunset: { nh: 58, nc: 0.012, ah: 40, acc: 0.11 },
}
export const DECOR = {
  vermilion: {
    style: { bubble: 'outline', glow: 0.14, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'custom', sprite: 'particle.png', habit: 'fall', density: 0.16, speed: 0.22, size: 0.48, opacity: 0.8, color: null, where: 'home' },
      second: { kind: 'dandelion', density: 0.12, speed: 0.16, size: 0.28, opacity: 0.34, color: '#FFF0C4', where: 'home' },
      wind: { strength: 0.34, direction: 0.65 },
      motion: { drift: 0.2, parallax: 0.14 },
    },
    stickers: [{ file: 'sticker-1.png', anchor: 'composer', layer: 'front', size: 84, x: -10, y: 10, opacity: 0.98, where: 'home', flip: false }],
    pet: { file: 'pet.png', name: '朱砂纸鹤', description: '「朱砂纸阁 · 暖昼工坊」专属手绘和纸朱砂千纸鹤。' },
  },
  skyport: {
    style: { bubble: 'glass', glow: 0.24, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'sunbeams', density: 0.32, speed: 0.18, size: 0.52, opacity: 0.42, color: '#FFF0C8', where: 'home' },
      second: { kind: 'sparkles', density: 0.14, speed: 0.18, size: 0.28, opacity: 0.45, color: '#FFE7A8', where: 'home' },
      motion: null,
    },
  },
  astral: {
    style: { bubble: 'glass', glow: 0.3, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: { particles: { kind: 'stars', density: 0.16, speed: 0.14, size: 0.25, opacity: 0.4, color: '#E9D6A9', where: 'home' }, motion: null },
  },
  sakura: {
    style: { bubble: 'tint', glow: 0.2, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: { particles: { kind: 'petals', density: 0.13, speed: 0.18, size: 0.35, opacity: 0.45, color: '#D997A5', where: 'home' }, motion: null },
  },
  tactical: {
    style: { bubble: 'glass', glow: 0.32, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: { particles: { kind: 'rain', density: 0.28, speed: 0.46, size: 0.38, opacity: 0.36, color: '#8DC4D4', where: 'home' }, motion: null },
  },
  celadon: {
    style: { bubble: 'glass', glow: 0.28, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'lanterns', density: 0.2, speed: 0.2, size: 0.38, opacity: 0.58, color: '#F0C77B', where: 'home' },
      second: { kind: 'leaves', density: 0.14, speed: 0.22, size: 0.36, opacity: 0.45, color: '#E2BA74', where: 'home' },
      motion: null,
    },
  },
  neonstreet: {
    style: { bubble: 'glass', glow: 0.46, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'bokeh', density: 0.24, speed: 0.22, size: 0.42, opacity: 0.42, color: '#5AE8F4', where: 'home' },
      second: { kind: 'rain', density: 0.22, speed: 0.48, size: 0.34, opacity: 0.28, color: '#EB78BC', where: 'home' },
      motion: null,
    },
  },
  rooftop: {
    style: { bubble: 'tint', glow: 0.16, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: { particles: { kind: 'dandelion', density: 0.2, speed: 0.22, size: 0.4, opacity: 0.5, color: '#FFFFFF', where: 'home' }, motion: null },
  },
  flowerfield: {
    style: { bubble: 'glass', glow: 0.3, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'butterflies', density: 0.18, speed: 0.24, size: 0.42, opacity: 0.56, color: '#9FD2FF', where: 'home' },
      second: { kind: 'fireflies', density: 0.22, speed: 0.2, size: 0.38, opacity: 0.62, color: '#EAD59A', where: 'home' },
      motion: null,
    },
  },
  dawn: {
    style: { bubble: 'tint', glow: 0.2, customize: { surface: true }, ...FULL_STYLE },
    effects: { particles: { kind: 'petals', density: 0.28, speed: 0.32, size: 0.5, opacity: 0.75, color: '#F2C2C8', where: 'home' }, motion: { drift: 0.4, parallax: 0.3 } },
  },
  harbor: {
    style: { bubble: 'glass', glow: 0.6, ...FULL_STYLE },
    effects: { particles: { kind: 'rain', density: 0.42, speed: 0.55, size: 0.45, opacity: 0.42, color: null, where: 'home' }, motion: { drift: 0.25, parallax: 0.25 } },
    stickers: [{ file: 'sticker-1.png', anchor: 'corner', layer: 'back', size: 118, x: -12, y: -6, opacity: 0.95, where: 'always', flip: false }],
  },
  ink: {
    style: { bubble: 'outline', glow: 0.4, customize: { surface: true }, ...FULL_STYLE },
    effects: { particles: { kind: 'petals', density: 0.22, speed: 0.28, size: 0.42, opacity: 0.8, color: '#C8463B', where: 'home' }, motion: { drift: 0.3, parallax: 0.2 } },
    stickers: [{ file: 'sticker-1.png', anchor: 'composer', layer: 'front', size: 96, x: 0, y: 6, opacity: 1, where: 'home', flip: false }],
    pet: { file: 'pet.png', name: '红纸鹤', description: '「纸本」主题附带的一只红纸鹤。' },
  },
  moss: {
    style: { bubble: 'tint', glow: 0.5, ...FULL_STYLE },
    effects: { particles: { kind: 'fireflies', density: 0.42, speed: 0.32, size: 0.55, opacity: 0.9, color: null, where: 'always' }, motion: { drift: 0.3, parallax: 0.2 } },
  },
  aurora: {
    style: { bubble: 'glass', glow: 0.7, ...FULL_STYLE },
    effects: { particles: { kind: 'aurora', density: 0.45, speed: 0.25, size: 0.6, opacity: 0.6, color: null, where: 'home' }, motion: { drift: 0.35, parallax: 0.35 } },
  },
  stardust: {
    style: { bubble: 'glass', glow: 0.6, ...FULL_STYLE },
    effects: { particles: { kind: 'meteors', density: 0.4, speed: 0.45, size: 0.5, opacity: 0.8, color: null, where: 'home' }, motion: { drift: 0.3, parallax: 0.4 } },
    stickers: [{ file: 'sticker-1.png', anchor: 'hero', layer: 'front', size: 104, x: 0, y: 0, opacity: 1, where: 'home', flip: false }],
  },
  sunset: {
    style: { bubble: 'accent', glow: 0.5, ...FULL_STYLE },
    effects: { particles: { kind: 'sunbeams', density: 0.45, speed: 0.25, size: 0.55, opacity: 0.7, color: '#FFE0B0', where: 'home' }, motion: { drift: 0.4, parallax: 0.25 } },
  },
  press: {
    style: { bubble: 'outline', glow: 0, ...FULL_STYLE },
    effects: { particles: null, motion: null },
  },
  slate: {
    style: { bubble: 'tint', glow: 0, ...FULL_STYLE },
    effects: { particles: null, motion: null },
  },
  midnight: {
    style: { bubble: 'tint', glow: 0.14, ...FULL_STYLE },
    effects: { particles: null, motion: null },
  },
  mocha: {
    style: { bubble: 'tint', glow: 0, ...FULL_STYLE },
    effects: { particles: null, motion: null },
  },
  gruv: {
    style: { bubble: 'outline', glow: 0, ...FULL_STYLE },
    effects: { particles: null, motion: null },
  },
  nordic: {
    style: { bubble: 'outline', glow: 0, ...FULL_STYLE },
    effects: { particles: null, motion: null },
  },
  obsidian: {
    style: { bubble: 'outline', glow: 0.24, ...FULL_STYLE },
    effects: { particles: null, motion: null },
  },
  rainydesk: {
    style: { bubble: 'tint', glow: 0.2, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'rain', density: 0.24, speed: 0.42, size: 0.36, opacity: 0.3, color: '#9EB4CC', where: 'home' },
      second: { kind: 'bokeh', density: 0.12, speed: 0.14, size: 0.34, opacity: 0.26, color: '#E8B870', where: 'home' },
      motion: null,
    },
  },
  meadow: {
    style: { bubble: 'glass', glow: 0.14, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'dandelion', density: 0.18, speed: 0.2, size: 0.38, opacity: 0.48, color: '#FFFFFF', where: 'home' },
      motion: null,
    },
  },
  orbit: {
    style: { bubble: 'glass', glow: 0.26, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'stars', density: 0.16, speed: 0.12, size: 0.24, opacity: 0.42, color: '#B6E2FF', where: 'home' },
      motion: null,
    },
  },
  bamboo: {
    style: { bubble: 'outline', glow: 0.08, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'leaves', density: 0.14, speed: 0.2, size: 0.34, opacity: 0.45, color: '#4E8F6A', where: 'home' },
      second: { kind: 'mist', density: 0.16, speed: 0.14, size: 0.5, opacity: 0.22, color: '#EAEFE8', where: 'home' },
      motion: null,
    },
  },
  forge: {
    style: { bubble: 'outline', glow: 0.22, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'embers', density: 0.16, speed: 0.2, size: 0.3, opacity: 0.46, color: '#E38B4F', where: 'home' },
      motion: null,
    },
  },
  kyotorain: {
    style: { bubble: 'glass', glow: 0.24, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'rain', density: 0.26, speed: 0.44, size: 0.36, opacity: 0.32, color: '#95AEC9', where: 'home' },
      second: { kind: 'bokeh', density: 0.14, speed: 0.16, size: 0.36, opacity: 0.32, color: '#F0BD72', where: 'home' },
      motion: null,
    },
  },
  alpinelodge: {
    style: { bubble: 'tint', glow: 0.18, customize: { bubble: true, glow: true, surface: true, effects: true }, ...FULL_STYLE },
    effects: {
      particles: { kind: 'snow', density: 0.22, speed: 0.22, size: 0.36, opacity: 0.45, color: '#E8F2FF', where: 'home' },
      motion: null,
    },
  },
}

/** Official themes added after the first five: created from these when their folder has no theme.json yet. */
export const NEW = {
  vermilion: { name: '朱砂纸阁 · 暖昼工坊', mode: 'light', nh: 82, nc: 0.011, ah: 30, acc: 0.12, createdAt: '2026-11-27T08:00:00Z' },
  skyport: { name: '云海星港 · 晨曦浮岛', mode: 'light', nh: 222, nc: 0.014, ah: 232, acc: 0.11, createdAt: '2026-11-27T00:00:00Z' },
  astral: { name: '星穹书房', mode: 'dark', nh: 268, nc: 0.022, ah: 83, acc: 0.075, createdAt: '2026-10-27T00:00:00Z' },
  sakura: { name: '樱庭画室', mode: 'light', nh: 75, nc: 0.015, ah: 18, acc: 0.085, createdAt: '2026-10-27T00:00:00Z' },
  tactical: { name: '战术终端', mode: 'dark', nh: 242, nc: 0.015, ah: 52, acc: 0.115, createdAt: '2026-11-25T00:00:00Z' },
  celadon: { name: '青瓷仙舟', mode: 'dark', nh: 205, nc: 0.02, ah: 78, acc: 0.095, createdAt: '2026-11-25T00:00:00Z' },
  neonstreet: { name: '霓虹电玩街', mode: 'dark', nh: 282, nc: 0.026, ah: 202, acc: 0.12, createdAt: '2026-11-25T00:00:00Z' },
  rooftop: { name: '碧空天台', mode: 'light', nh: 232, nc: 0.013, ah: 248, acc: 0.115, createdAt: '2026-11-25T00:00:00Z' },
  flowerfield: { name: '苍蓝花海', mode: 'dark', nh: 266, nc: 0.022, ah: 256, acc: 0.095, createdAt: '2026-11-25T00:00:00Z' },
  stardust: { name: '星河', mode: 'dark', nh: 285, nc: 0.012, ah: 52, acc: 0.09 },
  sunset: { name: '落日', mode: 'light', nh: 300, nc: 0.01, ah: 40, acc: 0.11 },
  press: { name: '铅字书房', mode: 'light', nh: 78, nc: 0.012, ah: 28, acc: 0.095, noBackground: true, createdAt: '2026-11-24T00:00:00Z' },
  slate: { name: '墨石护眼', mode: 'dark', nh: 245, nc: 0.01, ah: 176, acc: 0.09, noBackground: true, createdAt: '2026-11-24T00:00:00Z' },
  midnight: { name: '午夜霓虹', mode: 'dark', nh: 262, nc: 0.022, ah: 256, acc: 0.135, noBackground: true, createdAt: '2026-12-02T03:00:00Z' },
  mocha: { name: '摩卡奶油', mode: 'dark', nh: 282, nc: 0.018, ah: 295, acc: 0.105, noBackground: true, createdAt: '2026-12-02T03:00:00Z' },
  gruv: { name: '复古暖木', mode: 'dark', nh: 72, nc: 0.014, ah: 68, acc: 0.125, noBackground: true, createdAt: '2026-12-02T03:00:00Z' },
  nordic: { name: '北欧霜蓝', mode: 'dark', nh: 248, nc: 0.018, ah: 218, acc: 0.095, noBackground: true, createdAt: '2026-12-02T03:00:00Z' },
  obsidian: { name: '黑曜终端', mode: 'dark', nh: 156, nc: 0.008, ah: 150, acc: 0.135, noBackground: true, createdAt: '2026-12-02T03:00:00Z' },
  rainydesk: { version: '1.7.1', name: '雨窗书桌', mode: 'dark', nh: 255, nc: 0.016, ah: 64, acc: 0.115, createdAt: '2026-12-02T03:00:00Z' },
  meadow: { name: '晴空原野', mode: 'light', nh: 220, nc: 0.014, ah: 148, acc: 0.105, createdAt: '2026-12-02T03:00:00Z' },
  orbit: { version: '1.7.1', name: '近地轨道', mode: 'dark', nh: 252, nc: 0.022, ah: 214, acc: 0.12, createdAt: '2026-12-02T03:00:00Z' },
  bamboo: { name: '烟雨竹林', mode: 'light', nh: 112, nc: 0.012, ah: 158, acc: 0.095, createdAt: '2026-12-02T03:00:00Z' },
  forge: { name: '曜石锻炉', mode: 'dark', nh: 48, nc: 0.008, ah: 44, acc: 0.13, createdAt: '2026-12-02T03:00:00Z' },
  kyotorain: { version: '1.7.1', name: '雨夜古巷', mode: 'dark', nh: 258, nc: 0.018, ah: 58, acc: 0.12, createdAt: '2026-12-02T03:00:00Z' },
  alpinelodge: { version: '1.7.1', name: '雪岭暖屋', mode: 'dark', nh: 244, nc: 0.02, ah: 54, acc: 0.11, createdAt: '2026-12-02T03:00:00Z' },
}

/** Baseline for official packs; NEW can specify a patch version for an individual theme. */
export const VERSION = '1.7.0'

const json = v => JSON.stringify(v, null, 2) + '\n'

/** theme.json, manifest.json and LICENSE.txt for a new official theme (with or without a background picture). */
export async function create(dir, id, spec) {
  const design = {
    mode: spec.mode, nh: spec.nh, nc: spec.nc, ah: spec.ah, acc: spec.acc, radius: 1, overrides: { light: {}, dark: {} },
    background: spec.noBackground ? null : { fx: 0.5, fy: 0.5, zoom: 1, blur: 0, read: { light: 0.9, dark: 0.8 } },
    name: spec.name, author: 'cc-haha-skin', license: 'cc0', version: spec.version ?? VERSION, remixOf: null,
  }
  const picture = spec.noBackground ? null : { data: new Uint8Array(readFileSync(join(dir, 'background.webp'))), ext: 'webp' }
  const files = await E.buildThemePack(design, picture, { createdAt: spec.createdAt ?? '2026-10-16T00:00:00Z', id })
  for (const f of files) if (f.path === 'theme.json' || f.path === 'manifest.json') writeFileSync(join(dir, f.path), f.path === 'manifest.json' ? json(JSON.parse(new TextDecoder().decode(f.data))) : new TextDecoder().decode(f.data))
  if (!existsSync(join(dir, 'LICENSE.txt'))) {
    writeFileSync(join(dir, 'LICENSE.txt'), spec.noBackground
      ? `「${spec.name}」主题（纯配色与排版，不含背景图）由 cc-haha-skin 制作，以 CC0 1.0 公共领域贡献发布：\nhttps://creativecommons.org/publicdomain/zero/1.0/\n`
      : `「${spec.name}」主题（含背景图）由 cc-haha-skin 程序生成，以 CC0 1.0 公共领域贡献发布：\nhttps://creativecommons.org/publicdomain/zero/1.0/\n`)
  }
}

/** A theme's decoration in the shape a design holds it. */
function applyDecor(design, decor) {
  if (!decor) return
  design.style = { ...decor.style }
  design.effects = {
    particles: decor.effects?.particles ?? null,
    ...(decor.effects?.second ? { second: decor.effects.second } : {}),
    ...(decor.effects?.wind ? { wind: decor.effects.wind } : {}),
    motion: decor.effects?.motion ?? null,
  }
  design.stickers = (decor.stickers ?? []).map(({ file, ...s }) => ({ ...s, ext: file.endsWith('.png') ? 'png' : 'webp' }))
  design.pet = decor.pet ? { name: decor.pet.name, description: decor.pet.description ?? null, ext: decor.pet.file.endsWith('.png') ? 'png' : 'webp' } : null
}

export async function refresh(dir, look, decor = null) {
  const files = new Map()
  for (const n of readdirSync(dir)) if (statSync(join(dir, n)).isFile() && n !== 'LICENSE.txt') files.set(n, new Uint8Array(readFileSync(join(dir, n))))
  const manifest = JSON.parse(new TextDecoder().decode(files.get('manifest.json')))
  // Personal-use imports keep their packer's design and version. Verify their shipped bytes.
  if (manifest.license?.id === 'personal' && !Object.hasOwn(PROFILES, manifest.id.replace(/^official-/, ''))) {
    await E.readThemePack(files)
    return {
      theme: new TextDecoder().decode(files.get('theme.json')),
      manifest: new TextDecoder().decode(files.get('manifest.json')),
    }
  }
  // The manifest's checksums describe the old files; read the theme without them.
  const { design } = await E.readThemePack(new Map([...files].filter(([n]) => n !== 'manifest.json')))
  Object.assign(design, ART_DIRECTION[manifest.id.replace(/^official-/, '')] ?? {})
  design.version = NEW[manifest.id.replace(/^official-/, '')]?.version ?? VERSION
  if (look && design.background) Object.assign(design.background, look)
  applyDecor(design, decor)
  const profile = PROFILES[manifest.id.replace(/^official-/, '')]
  if (profile && design.style) design.style.profile = profile
  const presentation = PRESENTATIONS[manifest.id.replace(/^official-/, '')]
  if (presentation) design.presentation = { ...E.presentationForProfile(profile), ...presentation }
  const bgName = design.background ? 'background.webp' : null
  const themeBytes = new TextEncoder().encode(JSON.stringify(E.buildThemeJson(design, bgName), null, 2))
  const content = [{ path: 'theme.json', data: themeBytes }]
  if (bgName) content.push({ path: bgName, data: files.get(bgName) })
  ;(design.stickers ?? []).forEach((s, i) => {
    const name = E.stickerFileName(i, s.ext)
    if (!files.has(name)) throw new Error(`${dir}: ${name} is missing (run scripts/art/decor.py)`)
    content.push({ path: name, data: files.get(name) })
  })
  if (design.pet) {
    const name = `pet.${design.pet.ext}`
    if (!files.has(name)) throw new Error(`${dir}: ${name} is missing (run scripts/art/decor.py)`)
    content.push({ path: name, data: files.get(name) })
  }
  const seenSprites = new Set()
  for (const layer of [design.effects?.particles, design.effects?.second]) {
    if (layer?.kind === 'custom' && layer.sprite && !seenSprites.has(layer.sprite)) {
      seenSprites.add(layer.sprite)
      if (!files.has(layer.sprite)) throw new Error(`${dir}: ${layer.sprite} is missing`)
      content.push({ path: layer.sprite, data: files.get(layer.sprite) })
    }
  }
  const next = {
    ...manifest,
    version: design.version,
    requires: { colors: 'cc-haha 0.7 起的 61 个颜色变量', background: 'cc-haha-skin 换肤器，或 cc-haha 原生自定义主题支持（提议中）' },
    files: await E.describeFiles(content),
  }
  return { theme: new TextDecoder().decode(themeBytes), manifest: json(next) }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check')
  let changed = 0
  for (const name of readdirSync(join(root, 'themes')).sort()) {
    const dir = join(root, 'themes', name)
    if (!statSync(dir).isDirectory()) continue
    if (!existsSync(join(dir, 'theme.json')) && NEW[name] && !check) {
      await create(dir, `official-${name}`, NEW[name])
      console.log(`${name}: created`)
    }
    const out = await refresh(dir, LOOK[name], DECOR[name])
    const same = readFileSync(join(dir, 'theme.json'), 'utf8') === out.theme && readFileSync(join(dir, 'manifest.json'), 'utf8') === out.manifest
    if (!same) changed++
    if (!check && !same) {
      writeFileSync(join(dir, 'theme.json'), out.theme)
      writeFileSync(join(dir, 'manifest.json'), out.manifest)
    }
    console.log(`${name}: ${same ? 'up to date' : check ? 'would change' : 'updated'}`)
  }
  if (check && changed) process.exitCode = 1
}
