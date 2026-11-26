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
