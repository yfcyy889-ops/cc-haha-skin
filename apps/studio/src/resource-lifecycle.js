/**
 * Studio user-resource lifecycle helpers:
 * - Deterministic content-addressed keys (`user:<sha256-prefix>`) so reopening
 *   the same image draft or asset reuses existing entries instead of minting new ones.
 * - Reachability collection across the active state, undo/redo history stack,
 *   and AI session history so unreferenced `user:*` canvases, thumbnails, and
 *   Blob URLs are released while official `tpl:*` entries remain untouched.
 */

export function stableResourceKey(digestHex, suffix = '') {
  const head = String(digestHex || '').trim().toLowerCase().slice(0, 24);
  if (!head) throw new Error('stableResourceKey requires a non-empty digest');
  return suffix ? `user:${head}-${suffix}` : `user:${head}`;
}

export function usedAssetsOf(state) {
  if (!state || typeof state !== 'object') return [];
  const out = [];
  if (Array.isArray(state.stickers)) {
    for (const s of state.stickers) {
      if (s && typeof s.asset === 'string' && s.asset) out.push(s.asset);
    }
  }
  if (state.pet && typeof state.pet.asset === 'string' && state.pet.asset) out.push(state.pet.asset);
  if (typeof state.frameAsset === 'string' && state.frameAsset) out.push(state.frameAsset);
  if (state.effects?.particles?.kind === 'custom' && typeof state.effects.particles.asset === 'string' && state.effects.particles.asset) {
    out.push(state.effects.particles.asset);
  }
  if (state.effects?.second?.kind === 'custom' && typeof state.effects.second.asset === 'string' && state.effects.second.asset) {
    out.push(state.effects.second.asset);
  }
  return out;
}

export function collectLiveResourceKeys({ state = null, historyStack = [], aiSessionHistory = [] } = {}) {
  const liveImgs = new Set();
  const liveAssets = new Set();
  const markState = st => {
    if (!st || typeof st !== 'object') return;
    if (typeof st.img === 'string' && st.img) liveImgs.add(st.img);
    for (const key of usedAssetsOf(st)) liveAssets.add(key);
  };
  markState(state);
  for (const entry of historyStack) {
    if (!entry) continue;
    if (typeof entry === 'string') {
      try { markState(JSON.parse(entry)); } catch { /* ignore malformed snapshot */ }
    } else {
      markState(entry);
    }
  }
  for (const item of aiSessionHistory) {
    const key = typeof item === 'string' ? item : item?.img?.key || item?.key;
    if (typeof key === 'string' && key) liveImgs.add(key);
  }
  return { liveImgs, liveAssets };
}

export function pruneResourceMaps({
  imgs,
  assets,
  liveImgs,
  liveAssets,
  onReleaseImg = null,
  onReleaseAsset = null,
}) {
  const removedImgs = [];
  const removedAssets = [];
  if (imgs) {
    for (const [key, img] of [...imgs.entries()]) {
      if (!key.startsWith('user:') || liveImgs.has(key)) continue;
      imgs.delete(key);
      removedImgs.push(key);
      if (onReleaseImg) onReleaseImg(img, key);
    }
  }
  if (assets) {
    for (const [key, asset] of [...assets.entries()]) {
      if (!key.startsWith('user:') || liveAssets.has(key)) continue;
      assets.delete(key);
      removedAssets.push(key);
      if (onReleaseAsset) onReleaseAsset(asset, key);
    }
  }
  return { removedImgs, removedAssets };
}
