import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  collectLiveResourceKeys,
  pruneResourceMaps,
  stableResourceKey,
  usedAssetsOf,
} from '../../apps/studio/src/resource-lifecycle.js'
import { UI_PROFILES } from '../../packages/engine/src/profiles.ts'
import { ATMOSPHERE_PRESETS } from '../../packages/engine/src/decor.ts'

const ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..')

test('Item 15: stableResourceKey produces deterministic content-based user keys', () => {
  const hashA = 'a'.repeat(64)
  const hashB = 'b'.repeat(64)
  assert.equal(stableResourceKey(hashA), stableResourceKey(hashA.toUpperCase()))
  assert.equal(stableResourceKey(hashA), `user:${'a'.repeat(24)}`)
  assert.equal(stableResourceKey(hashA, 'png'), `user:${'a'.repeat(24)}-png`)
  assert.notEqual(stableResourceKey(hashA), stableResourceKey(hashB))
  assert.throws(() => stableResourceKey(''))
})

test('Item 15: repeated draft switches reuse stable keys and release unreferenced user canvases and Blob URLs while keeping undo, redo, AI history, and templates alive', () => {
  const imgs = new Map()
  const assets = new Map()
  const revokedUrls = []
  const zeroedCanvases = []

  // Official template resources must never be evicted.
  imgs.set('tpl:dawn', { key: 'tpl:dawn', el: { tagName: 'CANVAS', width: 1600, height: 1000 }, url: 'blob:tpl-dawn' })
  assets.set('tpl:ink:sticker-1', { key: 'tpl:ink:sticker-1', url: 'blob:tpl-sticker' })

  const ensureImg = (digest) => {
    const key = stableResourceKey(digest)
    if (!imgs.has(key)) {
      imgs.set(key, {
        key,
        el: { tagName: 'CANVAS', width: 1600, height: 1000, id: key },
        url: `data:image/webp;base64,${digest.slice(0, 8)}`,
        thumb: `data:image/jpeg;base64,${digest.slice(0, 8)}`,
        blob: { size: 1234 },
      })
    }
    return imgs.get(key)
  }
  const ensureAsset = (digest, ext = 'png') => {
    const key = stableResourceKey(digest, ext)
    if (!assets.has(key)) {
      assets.set(key, { key, ext, url: `blob:asset-${key}`, blob: { size: 512 }, data: new Uint8Array([1, 2, 3]) })
    }
    return assets.get(key)
  }

  const releaseImg = (img) => {
    if (img.el) {
      img.el.width = 0
      img.el.height = 0
      zeroedCanvases.push(img.el.id)
    }
  }
  const releaseAsset = (asset) => {
    if (typeof asset.url === 'string' && asset.url.startsWith('blob:')) revokedUrls.push(asset.url)
  }

  const imgADigest = '1'.repeat(64)
  const imgBDigest = '2'.repeat(64)
  const ai1Digest = '3'.repeat(64)
  const ai2Digest = '4'.repeat(64)
  const ai3Digest = '5'.repeat(64)
  const ai4Digest = '6'.repeat(64)
  const stickerADigest = '7'.repeat(64)
  const frameBDigest = '8'.repeat(64)
  const particleDigest = '9'.repeat(64)

  const aiSessionHistory = []
  let activeState = null
  let historyStack = []

  const prune = () => {
    const { liveImgs, liveAssets } = collectLiveResourceKeys({
      state: activeState,
      historyStack,
      aiSessionHistory,
    })
    return pruneResourceMaps({
      imgs,
      assets,
      liveImgs,
      liveAssets,
      onReleaseImg: releaseImg,
      onReleaseAsset: releaseAsset,
    })
  }

  // Repeatedly switch between Draft A and Draft B 10 times.
  const observedUserImgCounts = []
  const observedUserAssetCounts = []
  for (let i = 0; i < 10; i++) {
    if (i % 2 === 0) {
      const imgA = ensureImg(imgADigest)
      const stA = ensureAsset(stickerADigest, 'png')
      activeState = {
        img: imgA.key,
        stickers: [{ asset: stA.key }],
        pet: null,
        frameAsset: null,
        effects: { particles: null, second: null },
      }
    } else {
      const imgB = ensureImg(imgBDigest)
      const frB = ensureAsset(frameBDigest, 'png')
      const ptB = ensureAsset(particleDigest, 'webp')
      activeState = {
        img: imgB.key,
        stickers: [],
        pet: null,
        frameAsset: frB.key,
        effects: { particles: { kind: 'custom', asset: ptB.key }, second: null },
      }
    }
    historyStack = [JSON.stringify(activeState)]
    prune()
    observedUserImgCounts.push([...imgs.keys()].filter(k => k.startsWith('user:')).length)
    observedUserAssetCounts.push([...assets.keys()].filter(k => k.startsWith('user:')).length)
  }

  // Cache counts must remain strictly bounded across all 10 switches (1 user img, 1 or 2 user assets).
  assert.deepEqual(observedUserImgCounts, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1])
  assert.deepEqual(observedUserAssetCounts, [1, 2, 1, 2, 1, 2, 1, 2, 1, 2])
  assert.ok(revokedUrls.length >= 9, `expected revoked blob URLs across switches, got ${revokedUrls.length}`)
  assert.ok(zeroedCanvases.length >= 9, `expected zeroed canvases across switches, got ${zeroedCanvases.length}`)
  assert.ok(imgs.has('tpl:dawn'), 'official template image must never be pruned')
  assert.ok(assets.has('tpl:ink:sticker-1'), 'official template asset must never be pruned')

  // Undo / redo retention: push Draft A over current Draft B into history stack.
  const imgA = ensureImg(imgADigest)
  const stA = ensureAsset(stickerADigest, 'png')
  const stateWithA = {
    img: imgA.key,
    stickers: [{ asset: stA.key }],
    pet: null,
    frameAsset: null,
    effects: { particles: null, second: null },
  }
  historyStack.push(JSON.stringify(stateWithA))
  activeState = stateWithA
  const keepUndo = prune()
  assert.deepEqual(keepUndo.removedImgs, [], 'previous image still in undo stack must be retained')
  assert.deepEqual(keepUndo.removedAssets, [], 'previous assets still in undo stack must be retained')
  assert.ok(imgs.has(stableResourceKey(imgBDigest)))
  assert.ok(imgs.has(stableResourceKey(imgADigest)))

  // Truncating the redo branch (e.g. undo to B then edit with C) evicts A cleanly.
  const stateB = JSON.parse(historyStack[0])
  const imgC = ensureImg('c'.repeat(64))
  const stateC = { ...stateB, img: imgC.key }
  historyStack = [historyStack[0], JSON.stringify(stateC)]
  activeState = stateC
  const afterTrim = prune()
  assert.deepEqual(afterTrim.removedImgs, [stableResourceKey(imgADigest)])
  assert.deepEqual(afterTrim.removedAssets, [stableResourceKey(stickerADigest, 'png')])

  // AI session history retains up to 3 entries and frees the 4th when popped.
  for (const d of [ai1Digest, ai2Digest, ai3Digest]) {
    aiSessionHistory.unshift({ img: ensureImg(d), label: d.slice(0, 4) })
  }
  const keepAi = prune()
  assert.deepEqual(keepAi.removedImgs, [])
  assert.ok(imgs.has(stableResourceKey(ai1Digest)))

  aiSessionHistory.unshift({ img: ensureImg(ai4Digest), label: 'ai4' })
  aiSessionHistory.pop() // evicts ai1Digest
  const afterAiEvict = prune()
  assert.deepEqual(afterAiEvict.removedImgs, [stableResourceKey(ai1Digest)])
  assert.ok(!imgs.has(stableResourceKey(ai1Digest)))
  assert.ok(imgs.has(stableResourceKey(ai4Digest)))
  assert.deepEqual(usedAssetsOf(stateB), [stableResourceKey(frameBDigest, 'png'), stableResourceKey(particleDigest, 'webp')])
})

test('Item 15: apps/studio/src/main.js wires stable content keys, fallback URL cleanup, and pruning hooks', () => {
  const src = readFileSync(join(ROOT, 'apps/studio/src/main.js'), 'utf8')
  assert.match(src, /from '\.\/resource-lifecycle\.js'/)
  assert.match(src, /stableResourceKey\(/)
  assert.match(src, /decodeImageBlob\(/)
  assert.match(src, /URL\.revokeObjectURL\(tempUrl\)/)
  assert.match(src, /bmp\.close\?\.\(\)/)
  assert.match(src, /function resetHistory\(\) \{[^}]*pruneUnusedResources\(\)/)
  assert.match(src, /if \(trimmed \|\| shifted\) pruneUnusedResources\(\)/)
  assert.match(src, /if \(evictedAi\) pruneUnusedResources\(\)/)
  assert.doesNotMatch(src, /'user:' \+ Date\.now\(\)\.toString\(36\)/)
})

test('Studio presets: every profile ID and atmosphere ID in craft-ui.js and studio/src/main.js exists in UI_PROFILES and ATMOSPHERE_PRESETS', () => {
  const validProfiles = new Set(UI_PROFILES)
  const validAtmospheres = new Set(ATMOSPHERE_PRESETS.map(p => p.id))

  const craftSrc = readFileSync(join(ROOT, 'apps/studio/src/craft-ui.js'), 'utf8')
  const mainSrc = readFileSync(join(ROOT, 'apps/studio/src/main.js'), 'utf8')

  const extractStringLiterals = expr => [...expr.matchAll(/'([^']+)'/g)].map(m => m[1])

  // 1. Static inspection of recommendAiRecipe in apps/studio/src/craft-ui.js
  const recipeFnMatch = craftSrc.match(/export function recommendAiRecipe\([\s\S]*?\n\}/)
  assert.ok(recipeFnMatch, 'recommendAiRecipe function should exist in craft-ui.js')
  const recipeBody = recipeFnMatch[0]
  const craftProfiles = [...recipeBody.matchAll(/\bprofile\s*:\s*([^,\n}]+)/g)].flatMap(m => extractStringLiterals(m[1]))
  const craftAtmos = [...recipeBody.matchAll(/\batmosId\s*:\s*([^,\n}]+)/g)].flatMap(m => extractStringLiterals(m[1]))
  assert.ok(craftProfiles.length >= 10, `expected >= 10 profile references in craft-ui.js, got ${craftProfiles.length}`)
  assert.ok(craftAtmos.length >= 8, `expected >= 8 atmosphere references in craft-ui.js, got ${craftAtmos.length}`)
  for (const id of craftProfiles) {
    assert.ok(validProfiles.has(id), `invalid profile ID in craft-ui.js: "${id}"`)
  }
  for (const id of craftAtmos) {
    assert.ok(validAtmospheres.has(id), `invalid atmosphere ID in craft-ui.js: "${id}"`)
  }

  // 2. Runtime execution of recommendAiRecipe across all styles, moods and keyword branches
  const recommendAiRecipe = new Function(`${recipeBody.replace(/^export\s+/, '')}\nreturn recommendAiRecipe;`)()
  const styles = ['minimal', 'pixel', 'ink', 'watercolor', 'photo', 'anime']
  const moods = ['light', 'dark']
  const subjects = ['', 'lantern', 'rain', 'snow', 'sakura', 'cyber', 'forest']
  for (const style of styles) {
    for (const mood of moods) {
      for (const subject of subjects) {
        const recipe = recommendAiRecipe({ style, mood, subject })
        assert.ok(validProfiles.has(recipe.profile), `recommendAiRecipe({ style: "${style}", mood: "${mood}", subject: "${subject}" }) returned invalid profile "${recipe.profile}"`)
        if (recipe.atmosId !== null) {
          assert.ok(validAtmospheres.has(recipe.atmosId), `recommendAiRecipe({ style: "${style}", mood: "${mood}", subject: "${subject}" }) returned invalid atmosId "${recipe.atmosId}"`)
        }
      }
    }
  }

  // 3. Static inspection of GACHA_ARCHETYPES in apps/studio/src/main.js
  const gachaMatch = mainSrc.match(/const GACHA_ARCHETYPES\s*=\s*\[[\s\S]*?\n\s*\];/)
  assert.ok(gachaMatch, 'GACHA_ARCHETYPES should exist in apps/studio/src/main.js')
  const gachaSrc = gachaMatch[0]
  const gachaProfiles = [...gachaSrc.matchAll(/\bprofile\s*:\s*'([^']+)'/g)].map(m => m[1])
  const gachaAtmos = [...gachaSrc.matchAll(/\batmos\s*:\s*'([^']+)'/g)].map(m => m[1])
  assert.ok(gachaProfiles.length >= 8, `expected >= 8 gacha archetypes, got ${gachaProfiles.length}`)
  assert.equal(gachaProfiles.length, gachaAtmos.length, 'each gacha archetype should pair profile and atmos')
  for (const id of gachaProfiles) {
    assert.ok(validProfiles.has(id), `invalid profile ID in studio/src/main.js GACHA_ARCHETYPES: "${id}"`)
  }
  for (const id of gachaAtmos) {
    assert.ok(validAtmospheres.has(id), `invalid atmosphere ID in studio/src/main.js GACHA_ARCHETYPES: "${id}"`)
  }
})

test('Studio reliability guards: deep links, draft restore particles, AI draft isolation, atomic undo and dual-variant submit check', () => {
  const mainSrc = readFileSync(join(ROOT, 'apps/studio/src/main.js'), 'utf8')
  // ensureTemplatePic revokes blob URL on catch
  assert.match(mainSrc, /if \(url\) URL\.revokeObjectURL\(url\);/)
  // stateFromRecord scans effects.particles.asset and effects.second.asset
  assert.match(mainSrc, /collectTplDecor\(st\.effects\?\.particles\?\.asset\)/)
  assert.match(mainSrc, /collectTplDecor\(st\.effects\?\.second\?\.asset\)/)
  // generateInSite snapshots targetDraftId and checks draftSwitched
  assert.match(mainSrc, /const targetDraftId = draft\.id;/)
  assert.match(mainSrc, /const draftSwitched = \(\) => draft\.id !== targetDraftId;/)
  // startProfile supports { commit: doCommit = true } and is used with commit: false in atomic flows
  assert.match(mainSrc, /function startProfile\(profile, \{ commit: doCommit = true \} = \{\}\)/)
  assert.match(mainSrc, /startProfile\(recipe\.profile, \{ commit: false \}\)/)
  assert.match(mainSrc, /startProfile\(arch\.profile, \{ commit: false \}\)/)
  // #componentCss input renders presentation without flooding commit()
  assert.match(mainSrc, /componentCssEl\.addEventListener\('input', e => \{ S\.cssDraft = e\.target\.value; renderPresentation\(\);/)
  assert.match(mainSrc, /componentCssEl\.addEventListener\('change', \(\) => commit\(\)\)/)
  assert.match(mainSrc, /componentCssEl\.addEventListener\('blur', \(\) => commit\(\)\)/)
  // #toSubmit checks both light and dark tokens
  assert.match(mainSrc, /\['light', 'dark'\]\.reduce\(\(n, v\) => n \+ HS\.check\(all\[v\]\)\.filter\(c => !c\.pass\)\.length, 0\)/)
  // Empty sanitized name fallback
  assert.match(mainSrc, /\|\| 'theme'\) \+ '\.zip'/)
  assert.match(mainSrc, /\|\| 'theme'\) \+ '-poster\.png'/)
  // Independent ?profile= and bare ?pattern= create a new draft without overwriting existing draft
  assert.match(mainSrc, /else if \(requestedProfile\)/)
  assert.match(mainSrc, /else if \(validPattern\)/)
})

test('Studio v2 hardening: formatCssError EN splitting, draftOpenSeq reentrancy, autosave, sheet exclusivity & DOM draft list', async () => {
  const mainSrc = readFileSync(join(ROOT, 'apps/studio/src/main.js'), 'utf8')
  const { parseComponentCss } = await import('../../packages/engine/src/component-css.ts')

  // 1. Shared formatCssError used in BOTH renderPresentation and #applyComponentCss (no raw bilingual toast)
  const fmtMatch = mainSrc.match(/function formatCssError\(reason\)\s*\{[\s\S]*?\n\s*\}/)
  assert.ok(fmtMatch, 'formatCssError helper must exist in apps/studio/src/main.js')
  assert.match(mainSrc, /status\.textContent = !checked\.ok \? formatCssError\(checked\.reason\)/)
  assert.match(mainSrc, /if \(!checked\.ok\) \{ renderPresentation\(\); toast\(formatCssError\(checked\.reason\)\); return; \}/)
  assert.doesNotMatch(mainSrc, /toast\(checked\.reason\)/)

  const runFormat = (lang, reason) => {
    const pick = (zh, en) => (lang === 'en' && en != null && en !== '' ? en : zh)
    const fn = new Function('pick', `${fmtMatch[0]}\nreturn formatCssError;`)(pick)
    return fn(reason)
  }
  const badSamples = ['body { color: red; }', 'composer { bogus-prop: 1px; }', 'composer { border: 1px solid red; /* hi */ }']
  for (const css of badSamples) {
    const parsed = parseComponentCss(css)
    assert.equal(parsed.ok, false)
    const enMsg = runFormat('en', parsed.reason)
    const zhMsg = runFormat('zh', parsed.reason)
    assert.ok(enMsg.length > 0 && !/[㐀-鿿]/.test(enMsg), `EN CSS error leaked Chinese: ${enMsg}`)
    assert.ok(zhMsg.length > 0 && /[㐀-鿿]/.test(zhMsg), `ZH CSS error missing Chinese: ${zhMsg}`)
  }

  // 2. Async openDraft(id) monotonic draftOpenSeq reentrancy guard (after saveDraft, getDraft, stateFromRecord)
  const openDraftMatch = mainSrc.match(/async function openDraft\(id\)\s*\{[\s\S]*?\n  \}/)
  assert.ok(openDraftMatch, 'openDraft function should exist')
  const openDraftBody = openDraftMatch[0]
  assert.match(openDraftBody, /const seq = \+\+draftOpenSeq;/)
  assert.ok((openDraftBody.match(/if \(seq !== draftOpenSeq\)/g) || []).length >= 3, 'openDraft must check draftOpenSeq after saveDraft, getDraft, and stateFromRecord')
  assert.match(mainSrc, /draftOpenSeq\+\+;[\s\S]{0,120}hist\.stack\.push\(snap\)/)

  // 3. Unsaved input autosave + undo sync on #cssVarChips, #tName, #tAuthor, #petName, #petDesc
  assert.match(mainSrc, /#tName'\)\.oninput = e => \{ S\.name = e\.target\.value; S\.nameEdited = !!e\.target\.value\.trim\(\); scheduleSave\(\); \};/)
  assert.match(mainSrc, /#tAuthor'\)\.oninput = e => \{ S\.author = e\.target\.value; scheduleSave\(\); \};/)
  assert.match(mainSrc, /#petName'\)\.oninput = e => \{ S\.pet\.name = e\.target\.value; scheduleSave\(\); \};/)
  assert.match(mainSrc, /#petDesc'\)\.oninput = e => \{ S\.pet\.description = e\.target\.value; scheduleSave\(\); \};/)
  const varChipMatch = mainSrc.match(/varsBox\.onclick = e => \{[\s\S]*?\n        \};/)
  assert.ok(varChipMatch, 'varsBox.onclick should exist')
  assert.match(varChipMatch[0], /S\.cssDraft = ed\.value;\s*commit\(\);/)

  // 4. Floating sheets never overlap (openDrafts & openSheet close promptSheet & shortcutsSheet)
  assert.match(mainSrc, /function openDrafts\(open\) \{[\s\S]*?openSheet\(false\); openPrompt\(false\); openShortcuts\(false\);/)
  assert.match(mainSrc, /const openSheet = open => \{[\s\S]*?openDrafts\(false\); openPrompt\(false\); openShortcuts\(false\);/)

  // 5. Draft list renders thumbnails and swatches via DOM APIs + .style, never innerHTML interpolation
  const draftListMatch = mainSrc.match(/async function renderDraftList\(\) \{[\s\S]*?\n  \}/)
  assert.ok(draftListMatch, 'renderDraftList should exist')
  assert.doesNotMatch(draftListMatch[0], /background-image:url\(\$\{d\.thumb\}\)/)
  assert.doesNotMatch(draftListMatch[0], /style="background:\$\{c\}"/)
  assert.match(draftListMatch[0], /th\.style\.backgroundImage = `url\("\$\{d\.thumb\}"\)`/)
  assert.match(draftListMatch[0], /sw\.style\.background = c/)
})
