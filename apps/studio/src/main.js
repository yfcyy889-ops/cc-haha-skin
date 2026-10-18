// Paths are those of the built site (npm run site): /studio/src/main.js, /engine/, /shared/.
import * as E from '../../engine/index.js';
import { mountPreview, paintPreview, setScene, wallGeom, W, H, PAD } from '../../shared/preview.js';
import * as D from '../../shared/drafts.js';
import { LANG, langSwitch, t, translatePage } from '../../shared/i18n.js';
import { HSArt } from './art.js';

/* The studio's view of the engine (packages/engine), under the names the page uses. */
const HS = {
  ...E,
  encodeCode: (inputs, overrides) => E.encodeShareCode(inputs, overrides),
  decodeCode: code => { const r = E.decodeShareCode(code); return { inp: r.inputs, overrides: r.overrides } },
};

const PACK_MESSAGES = {
  'not-a-zip': '这不是有效的 .zip 文件。',
  'too-large': '主题包超过 32 MB，已拒绝导入。',
  'unsafe-archive': '主题包里有不安全或过大的文件，已拒绝导入。',
  'checksum-mismatch': '主题包里的文件和清单对不上，可能被改动过。',
};
const packMessage = e => (e && e.code && PACK_MESSAGES[e.code] ? t(PACK_MESSAGES[e.code]) : e instanceof E.ThemeFileError ? t(e.template || e.message, e.params) : null);

(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  translatePage();
  $('#langSwitch')?.insertAdjacentHTML('afterbegin', langSwitch('navlink'));
  const K = 8;
  const REGIONS = { side: { x0: 0, x1: 27, y0: 5, y1: 95 }, tabs: { x0: 27, x1: 100, y0: 1, y1: 5 }, chat: { x0: 43, x1: 133, y0: 7, y1: 80 }, home: { x0: 56, x1: 119, y0: 31, y1: 52 } };
  const LICENSES = Object.fromEntries(Object.entries(E.LICENSES).map(([id, l]) => [id, t(l.label)]));
  const PLAIN_HUES = [25, 60, 150, 196, 250, 300];
  const TEMPLATES = [
    { id: 'dawn', label: t('晨山') }, { id: 'harbor', label: t('夜港') }, { id: 'ink', label: t('纸本') },
    { id: 'moss', label: t('苔原') }, { id: 'aurora', label: t('极光') }, { id: 'stardust', label: t('星河') }, { id: 'sunset', label: t('落日') },
    { id: 'plain', label: t('纯色'), plain: { mode: 'light', nh: 200, nc: 0.012, ah: 196, acc: 0.095 } },
  ];
  const TEMPLATE_IDS = new Set(TEMPLATES.filter(x => !x.plain).map(x => x.id));
  /** The official themes' own pictures (scripts/art/paint.py), loaded once at start; see preloadTemplates. */
  const TPL_PICS = new Map();
  const DEFAULT_STATE = {
    tpl: 'dawn', img: null, useImage: true, mode: 'light', nh: 80, nc: 0.01, ah: 38, acc: 0.12, cand: 'soft',
    read: { light: 0.86, dark: 0.86 }, lift: { light: {}, dark: {} }, blur: 6, radius: 1, fx: 0.5, fy: 0.5, zoom: 1, ov: { light: {}, dark: {} },
    name: '', nameEdited: false, author: '', license: 'remix', remixOf: null, version: '1.0.0',
  };

  let S = structuredClone(DEFAULT_STATE);
  const view = { scene: 'chat', tab: 'basic', kit: 'vscode' };
  const IMGS = new Map();          // key -> {key,url,thumb,w,h,el,clusters,cands}
  const TPL_CANVAS = new Map();
  const hist = { stack: [], i: -1 };
  let sample = { key: null };
  let tokCache = { key: null };
  const cc = mountPreview($('#stageInner'), { scene: view.scene, label: t('预览：套上当前主题的 cc-haha 界面示意图') });
  cc.id = 'cc';
  let dbOk = false;
  let draft = { id: null, createdAt: null };   // the draft being edited

  /* ── helpers ─────────────────────────────────────────── */
  const enc = new TextEncoder();
  const fmt = (x, d = 2) => Number(x).toFixed(d);
  function toast(msg) {
    const el = $('#toast'); el.textContent = msg; el.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3600);
  }
  function currentImg() { return S.useImage && S.img ? IMGS.get(S.img) || null : null; }
  function inputs() { return { mode: S.mode, nh: S.nh, nc: S.nc, ah: S.ah, acc: S.acc, boost: currentImg() ? 1 : 0 }; }
  function tokens() {
    const key = JSON.stringify([inputs(), S.ov]);
    if (tokCache.key !== key) tokCache = { key, light: HS.generate(inputs(), 'light', S.ov.light), dark: HS.generate(inputs(), 'dark', S.ov.dark) };
    return tokCache;
  }
  /** Opacities of the regions for one variant: the reading strength's, raised where the readability fixes lifted them. */
  const alphas = (v, read = S.read[v], lift = S.lift[v]) => E.layoutAlphas({ read: { [v]: read }, lift: { [v]: lift || {} } }, v);
  function encodeCanvas(c, q = 0.86) {
    let u = c.toDataURL('image/webp', q);
    if (!u.startsWith('data:image/webp')) u = c.toDataURL('image/jpeg', 0.9);
    return u;
  }
  function thumbOf(src, w, h, max = 480) {
    const s = Math.min(1, max / Math.max(w, h)); const c = document.createElement('canvas');
    c.width = Math.round(w * s); c.height = Math.round(h * s); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  }
  function analyze(src, w, h) {
    const c = document.createElement('canvas'); c.width = 120; c.height = Math.max(1, Math.round(120 * h / w));
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, c.width, c.height);
    return HS.extractPalette(x.getImageData(0, 0, c.width, c.height).data, 6);
  }
  function bytesFromDataURL(u) {
    const b = atob(u.slice(u.indexOf(',') + 1)); const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  const sha256 = u8 => E.sha256Hex(u8);
  function loadEl(url) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(t('图片加载失败'))); i.src = url; });
  }

  /* ── images ──────────────────────────────────────────── */
  /** Load the official pictures the templates start from. Where one cannot load (offline, a bare checkout), a drawn stand-in is used. */
  async function preloadTemplates() {
    await Promise.all([...TEMPLATE_IDS].map(async id => {
      try {
        const res = await fetch(`../media/official-${id}/background.webp`);
        if (!res.ok) return;
        const bytes = new Uint8Array(await res.arrayBuffer());
        const el = await loadEl(URL.createObjectURL(new Blob([bytes], { type: 'image/webp' })));
        TPL_PICS.set(id, { el, bytes });
      } catch { /* the drawn stand-in will do */ }
    }));
  }
  function templateCanvas(id) {
    if (TPL_CANVAS.has(id)) return TPL_CANVAS.get(id);
    const pic = TPL_PICS.get(id);
    const c = document.createElement('canvas');
    c.width = pic ? pic.el.naturalWidth : 1600; c.height = pic ? pic.el.naturalHeight : 1000;
    const x = c.getContext('2d');
    if (pic) x.drawImage(pic.el, 0, 0);
    else if (HSArt.draw[id]) HSArt.draw[id](x, c.width, c.height);
    else { const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, '#2b3a6b'); g.addColorStop(1, '#f2b38a'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); }
    TPL_CANVAS.set(id, c); return c;
  }
  function templateImage(id) {
    const key = 'tpl:' + id;
    if (IMGS.has(key)) return IMGS.get(key);
    const c = templateCanvas(id);
    const clusters = analyze(c, c.width, c.height);
    const img = { key, w: c.width, h: c.height, el: c, url: null, thumb: thumbOf(c, c.width, c.height), clusters, cands: HS.candidatesFrom(clusters) };
    // An official picture goes into the pack as it is, not re-encoded from the canvas.
    if (TPL_PICS.has(id)) { img.original = { data: TPL_PICS.get(id).bytes, ext: 'webp' }; img.url = TPL_PICS.get(id).el.src; }
    IMGS.set(key, img); return img;
  }
  function ensureUrl(img) { if (!img.url) img.url = encodeCanvas(img.el); return img.url; }

  function blobToDataURL(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  }
  /**
   * A picture ready for the preview. Photos are always redrawn, which drops their
   * EXIF/GPS data. `keepBytes` (pictures from a theme pack or a saved draft, which
   * were redrawn once already) keeps the original file when it needs no resizing,
   * so saving again writes the same bytes.
   */
  async function imageFromBlob(blob, { keepBytes = false } = {}) {
    if (blob.type && !blob.type.startsWith('image/')) throw new Error(t('这不是图片文件，请选 JPG、PNG 或 WebP。'));
    if (blob.size > 40 * 1024 * 1024) throw new Error(t('图片超过 40 MB，请先缩小再试。'));
    let src;
    try { src = await createImageBitmap(blob); }
    catch { try { src = await loadEl(URL.createObjectURL(blob)); } catch { throw new Error(t('浏览器打不开这张图（比如 HEIC 格式）。请先存成 JPG 或 PNG 再试。')); } }
    const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
    if (sw < 200 || sh < 120) throw new Error(t('图片太小了，至少需要 200×120 像素。'));
    const s = Math.min(1, 2400 / Math.max(sw, sh));
    const c = document.createElement('canvas'); c.width = Math.round(sw * s); c.height = Math.round(sh * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    const clusters = analyze(c, c.width, c.height);
    const same = keepBytes && s === 1 && /^image\/(webp|png|jpeg)$/.test(blob.type);
    const url = same ? await blobToDataURL(blob) : encodeCanvas(c);
    const img = { key: 'user:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), w: c.width, h: c.height, el: c, url, blob: same ? blob : null, thumb: thumbOf(c, c.width, c.height), clusters, cands: HS.candidatesFrom(clusters) };
    IMGS.set(img.key, img);
    return img;
  }
  function applyCandidate(c) {
    Object.assign(S, { mode: c.mode, nh: c.nh, nc: c.nc, ah: c.ah, acc: c.acc }); S.cand = c.id; S.ov = { light: {}, dark: {} };
    tokCache.key = null;
    if (currentImg()) for (const v of ['light', 'dark']) fitRegions(v);
  }
  /**
   * Raise, only where the picture needs it, what carries text: the reading
   * strength (conversation text), the sidebar, and the backing behind the
   * new-session title. The picture stays as open as it can everywhere else.
   * Returns how many of the three moved.
   */
  function fitRegions(v) {
    tokCache.key = null;
    const T = tokens()[v];
    const ok = (id, read, lift) => imageChecks(T, read, lift, v).every(c => c.id !== id || c.pass);
    const before = JSON.stringify([S.read[v], S.lift[v]]);
    let read = S.read[v];
    while (read < 1 && !ok('chat', read, S.lift[v])) read = Math.min(1, +(read + 0.02).toFixed(2));
    const lift = { ...(S.lift[v] || {}) };
    const base = alphas(v, read, lift), plain = E.surfaceAlphas(read);
    let side = base.side;
    while (side < 1 && !(ok('side', read, { ...lift, side }) && ok('tabs', read, { ...lift, side }))) side = Math.min(1, +(side + 0.02).toFixed(2));
    if (side > plain.side) lift.side = side; else delete lift.side;
    let scrim = base.scrim;
    while (scrim < 0.9 && !ok('home', read, { ...lift, scrim })) scrim = Math.min(0.9, +(scrim + 0.02).toFixed(2));
    if (scrim > plain.scrim) lift.scrim = scrim; else delete lift.scrim;
    S.read[v] = read; S.lift[v] = lift;
    return before === JSON.stringify([S.read[v], S.lift[v]]) ? 0 : 1;
  }
  function useImage(img, tplId) {
    S.img = img.key; S.useImage = true; S.tpl = tplId || null; S.fx = 0.5; S.fy = 0.5; S.zoom = 1; S.blur = 6; S.read = { light: 0.7, dark: 0.7 }; S.lift = { light: {}, dark: {} };
    applyCandidate(img.cands[0]);
    if (!S.nameEdited) S.name = '';
  }
  async function takeFile(file) {
    try {
      const img = await imageFromBlob(file);
      useImage(img, null); commit();
      toast(t('已换图，并按图片配好了 3 套颜色。照片里的拍摄信息已去除。'));
    } catch (e) { toast(e.message); }
  }
  function candidatesNow() {
    const img = currentImg();
    if (img) return img.cands;
    const plain = TEMPLATES.find(x => x.id === 'plain').plain;
    const base = { mode: S.mode, nh: S.tpl === 'plain' ? plain.nh : S.nh, ah: S.tpl === 'plain' ? plain.ah : S.ah };
    return [
      { id: 'soft', label: '柔和', ...base, nc: 0.012, acc: 0.095 },
      { id: 'vivid', label: '鲜明', ...base, nc: 0.02, acc: 0.15 },
      { id: 'quiet', label: '素雅', ...base, nc: 0.003, acc: 0.06 },
    ];
  }

  /* ── wall sampling for readability over images ───────── */
  function sampleWall() {
    const img = currentImg(); if (!img) return null;
    const key = [img.key, S.fx, S.fy, S.zoom, S.blur].join('|');
    if (sample.key === key) return sample;
    const cw = (W + 2 * PAD) / K, ch = (H + 2 * PAD) / K;
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const x = c.getContext('2d', { willReadFrequently: true });
    const g = wallGeom(img, S.fx, S.fy, S.zoom);
    if (S.blur) x.filter = `blur(${S.blur / K}px)`;
    x.drawImage(img.el, g.x / K, g.y / K, g.dw / K, g.dh / K);
    sample = { key, d: x.getImageData(0, 0, cw, ch).data, w: cw, off: PAD / K };
    return sample;
  }
  function imageChecks(T, read, lift, v) {
    const s = sampleWall(); if (!s) return [];
    // Measured with the opacities the manager really paints on cc-haha (E.skinRegions, E.heroBacking).
    const a = E.skinRegions(alphas(v, read, lift));
    const R = r => ({ x0: r.x0 + s.off, x1: r.x1 + s.off, y0: r.y0 + s.off, y1: r.y1 + s.off });
    return [
      { id: 'side', label: '侧栏文字 · 透出背景', ratio: HS.regionContrast(s.d, s.w, R(REGIONS.side), T.s0, a.side, T.t2), min: 4.5 },
      { id: 'tabs', label: '标签栏文字 · 透出背景', ratio: HS.regionContrast(s.d, s.w, R(REGIONS.tabs), T.s0, a.side, T.t2), min: 4.5 },
      { id: 'chat', label: '对话里的弱文字 · 透出背景', ratio: HS.regionContrast(s.d, s.w, R(REGIONS.chat), T.bg, a.col, T.t3), min: 4.5 },
      { id: 'home', label: '新会话页文字 · 透出背景', ratio: HS.regionContrast(s.d, s.w, R(REGIONS.home), T.bg, E.heroBacking(a.home, a.scrim), T.t3), min: 4.5 },
    ].map(c => ({ ...c, pass: c.ratio >= c.min - 0.005 }));
  }
  function allChecks() {
    const all = tokens();
    return ['light', 'dark'].map(v => {
      const T = all[v];
      const list = HS.check(T).map(r => ({ label: r.label, ratio: r.ratio, min: r.min, pass: r.pass }));
      list.push(...imageChecks(T, S.read[v], S.lift[v], v));
      return { v, list };
    });
  }

  /* ── history ─────────────────────────────────────────── */
  function commit() {
    const snap = JSON.stringify(S);
    if (hist.stack[hist.i] !== snap) {
      hist.stack = hist.stack.slice(0, hist.i + 1); hist.stack.push(snap);
      if (hist.stack.length > 120) hist.stack.shift();
      hist.i = hist.stack.length - 1;
      scheduleSave();
    }
    render();
  }
  function undo() { if (hist.i > 0) { hist.i--; S = JSON.parse(hist.stack[hist.i]); render(); scheduleSave(); toast(t('已撤销')); } }
  function redo() { if (hist.i < hist.stack.length - 1) { hist.i++; S = JSON.parse(hist.stack[hist.i]); render(); scheduleSave(); toast(t('已重做')); } }

  /* ── drafts (IndexedDB, this browser only: shared/drafts.js) ── */
  const STATE_NUMBERS = ['nh', 'nc', 'ah', 'acc', 'blur', 'radius', 'fx', 'fy', 'zoom'];
  let saving = Promise.resolve();
  function setSaveState(html) { $('#saveState').innerHTML = html; }
  function scheduleSave() { clearTimeout(scheduleSave.t); scheduleSave.t = setTimeout(() => { saveDraft(); }, 600); }
  /** Save now, after any save already running; resolves when the draft is on disk. */
  function saveDraft() {
    clearTimeout(scheduleSave.t);
    saving = saving.then(writeDraft).catch(() => setSaveState(t('草稿没能保存：浏览器拒绝了本地存储，关闭后改动会丢失')));
    return saving;
  }
  async function writeDraft() {
    if (!dbOk || !draft.id) { setSaveState(t('这个浏览器不允许保存草稿，关闭后改动会丢失。可以先下载主题包。')); return; }
    const img = S.img ? IMGS.get(S.img) : null;
    let picture = null, thumb = null;
    if (img && img.key.startsWith('user:')) {
      if (!img.blob) img.blob = await (await fetch(img.url)).blob();
      picture = img.blob;
    }
    if (img) { if (!img.small) img.small = thumbOf(img.el, img.w, img.h, 160); thumb = img.small; }
    const T = tokens()[S.mode];
    const now = new Date().toISOString();
    await D.putDraft({ id: draft.id, name: themeName(), createdAt: draft.createdAt || now, updatedAt: now, state: structuredClone(S), picture, thumb: S.useImage ? thumb : null, swatch: [T.bg, T.s1, T.ac, T.t1] });
    setSaveState('<span class="ok">●</span> ' + t('草稿已自动保存在这台设备'));
    refreshDraftCount();
  }
  /** Rebuild a state saved in a draft; returns null when it is not usable. */
  async function stateFromRecord(rec) {
    const st = { ...structuredClone(DEFAULT_STATE), ...(rec && rec.state) };
    for (const k of STATE_NUMBERS) if (typeof st[k] !== 'number' || !isFinite(st[k])) return null;
    if (!st.read || typeof st.read.light !== 'number' || typeof st.read.dark !== 'number') return null;
    if (!st.lift || typeof st.lift !== 'object') st.lift = { light: {}, dark: {} };
    if (!st.ov || typeof st.ov !== 'object') st.ov = { light: {}, dark: {} };
    if (st.img && st.img.startsWith('user:')) {
      if (!rec.picture) { st.img = null; st.useImage = false; }
      else {
        try { st.img = (await imageFromBlob(rec.picture, { keepBytes: true })).key; }
        catch { st.img = null; st.useImage = false; }
      }
    } else if (st.img && st.img.startsWith('tpl:')) {
      const id = st.img.slice(4);
      if (TEMPLATE_IDS.has(id)) templateImage(id); else { st.img = null; st.useImage = false; }
    }
    return st;
  }
  function showDraftInUrl() {
    const url = new URL(location.href);
    url.search = draft.id ? '?draft=' + encodeURIComponent(draft.id) : ''; url.hash = '';
    history.replaceState(null, '', url);
  }
  function resetHistory() { hist.stack = [JSON.stringify(S)]; hist.i = 0; tokCache.key = null; sample.key = null; swKey = null; }
  /** Make `state` a new draft and switch to it. The draft being edited stays saved. */
  async function startDraft(state) {
    await saving;
    S = state;
    draft = { id: D.newDraftId(), createdAt: new Date().toISOString() };
    resetHistory(); showDraftInUrl(); render();
    await saveDraft();
  }
  async function openDraft(id) {
    if (!dbOk) return false;
    await saving;
    const rec = await D.getDraft(id);
    const st = rec && await stateFromRecord(rec);
    if (!st) return false;
    S = st; draft = { id: rec.id, createdAt: rec.createdAt };
    resetHistory(); showDraftInUrl(); render();
    setSaveState('<span class="ok">●</span> ' + t('已打开草稿，改动会自动保存'));
    return true;
  }
  function stateFromImage(img, tplId) {
    S = structuredClone(DEFAULT_STATE);
    useImage(img, tplId);
    return S;
  }
  /** Drafts kept by earlier versions of the studio in localStorage move to IndexedDB once. */
  async function migrateLegacyDraft() {
    let old;
    try { old = JSON.parse(localStorage.getItem('hs-draft') || 'null'); } catch { return; }
    if (!old || old.v !== 1 || !old.S || !dbOk) return;
    let picture = null;
    if (old.img && old.img.url) { try { picture = await (await fetch(old.img.url)).blob(); } catch { picture = null; } }
    const now = new Date().toISOString();
    await D.putDraft({ id: D.newDraftId(), name: old.S.name || t('之前的草稿'), createdAt: now, updatedAt: now, state: old.S, picture, thumb: null, swatch: null });
    try { localStorage.removeItem('hs-draft'); } catch { /* ignore */ }
  }

  /* drafts sheet */
  async function refreshDraftCount() {
    if (!dbOk) { $('#draftCount').textContent = ''; return; }
    const n = (await D.listDrafts()).length;
    $('#draftCount').textContent = n > 1 ? String(n) : '';
  }
  const ago = iso => {
    const s = (Date.now() - new Date(iso)) / 1000;
    return s < 60 ? t('刚刚') : s < 3600 ? t('{n} 分钟前', { n: Math.floor(s / 60) }) : s < 86400 ? t('{n} 小时前', { n: Math.floor(s / 3600) }) : t('{n} 天前', { n: Math.floor(s / 86400) });
  };
  async function renderDraftList() {
    const ul = $('#draftList');
    if (!dbOk) { ul.innerHTML = `<li><span></span><span class="hint">${t('这个浏览器不允许保存草稿。')}</span><span></span></li>`; return; }
    await saving;
    const list = await D.listDrafts();
    ul.innerHTML = '';
    for (const d of list) {
      const li = document.createElement('li');
      if (d.id === draft.id) li.setAttribute('aria-current', 'true');
      const th = d.thumb ? `<span class="th" style="background-image:url(${d.thumb})"></span>`
        : `<span class="th">${(d.swatch || []).map(c => `<i style="background:${c}"></i>`).join('')}</span>`;
      li.innerHTML = `${th}<span class="nm"><b></b><small>${ago(d.updatedAt)}</small></span><span class="acts">${d.id === draft.id ? '' : `<button class="open">${t('打开')}</button>`}<button class="del">${t('删除')}</button></span>`;
      li.querySelector('b').textContent = d.name || t('未命名');
      const open = li.querySelector('.open');
      if (open) open.onclick = async () => { if (await openDraft(d.id)) { openDrafts(false); toast(t('已打开「{name}」。', { name: d.name || t('未命名') })); } else toast(t('这份草稿读不出来了。')); };
      const del = li.querySelector('.del');
      del.onclick = async () => {
        if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = t('确认删除'); setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = t('删除'); } }, 4000); return; }
        await D.deleteDraft(d.id);
        if (d.id === draft.id) {
          const rest = await D.listDrafts();
          if (!(rest.length && await openDraft(rest[0].id))) await startDraft(stateFromImage(templateImage('dawn'), 'dawn'));
        }
        toast(t('已删除「{name}」。', { name: d.name || t('未命名') }));
        renderDraftList(); refreshDraftCount();
      };
      ul.appendChild(li);
    }
  }
  function openDrafts(open) {
    $('#draftsSheet').hidden = !open; $('#draftsBtn').setAttribute('aria-expanded', String(open));
    if (open) { openSheet(false); renderDraftList(); $('#newDraft').focus(); }
  }

  /* ── rendering ───────────────────────────────────────── */
  function paint(T) {
    const img = currentImg();
    paintPreview(cc, T, {
      wall: img ? { url: ensureUrl(img), w: img.w, h: img.h, fx: S.fx, fy: S.fy, zoom: S.zoom, blur: S.blur, alphas: alphas(S.mode) } : null,
      radius: S.radius, order: HS.TOKEN_ORDER,
    });
    setScene(cc, view.scene);
  }

  function renderCands() {
    const box = $('#cands'), cands = candidatesNow(), img = currentImg();
    const tuned = !cands.some(c => c.id === S.cand && Math.abs(c.nh - S.nh) < 0.5 && Math.abs(c.nc - S.nc) < 1e-4 && Math.abs(c.ah - S.ah) < 0.5 && Math.abs(c.acc - S.acc) < 1e-4);
    box.innerHTML = '';
    for (const c of cands) {
      const T = HS.generate({ ...c, mode: S.mode, boost: img ? 1 : 0 }, S.mode);
      const b = document.createElement('button');
      b.className = 'cand'; b.setAttribute('aria-pressed', String(S.cand === c.id));
      const nm = HS.nameFor({ ...c, mode: S.mode }, !!img, LANG);
      b.innerHTML = `<span class="sw"><i style="background:${T.bg}"></i><i style="background:${T.s1}"></i><i style="background:${T.ac}"></i><i style="background:${T.t1}"></i></span><span><b>${t(c.label)}${S.cand === c.id && tuned ? t('（已调整）') : ''}</b><small>${nm}</small></span>`;
      b.onclick = () => { applyCandidate({ ...c, mode: S.mode }); commit(); };
      box.appendChild(b);
    }
  }

  function renderTemplates() {
    const box = $('#tpls');
    if (!box.childElementCount) {
      for (const tpl of TEMPLATES) {
        const b = document.createElement('button'); b.className = 'tpl'; b.dataset.tpl = tpl.id;
        const thumb = tpl.plain ? null : templateImage(tpl.id).thumb;
        const bg = thumb ? `background-image:url(${thumb})` : `background:linear-gradient(135deg, ${HS.hex(HS.lch(0.95, 0.02, 196))}, ${HS.hex(HS.lch(0.62, 0.09, 196))})`;
        b.innerHTML = `<span style="${bg}"></span><small>${tpl.label}${tpl.plain ? ' · ' + t('不用图') : ''}</small>`;
        b.onclick = () => {
          if (tpl.plain) { S.useImage = false; S.img = null; S.tpl = 'plain'; applyCandidate({ id: 'soft', ...tpl.plain, mode: S.mode }); }
          else useImage(templateImage(tpl.id), tpl.id);
          commit();
        };
        box.appendChild(b);
      }
    }
    $$('#tpls .tpl').forEach(b => b.setAttribute('aria-pressed', String(S.tpl === b.dataset.tpl)));
  }

  function renderFocus() {
    const img = currentImg();
    $('#secFocus').hidden = !img;
    $('#accentN').textContent = img ? '3' : '2';
    if (!img) return;
    const fi = $('#focusImg');
    if (fi.dataset.key !== img.key) { fi.src = img.thumb; fi.dataset.key = img.key; }
    const box = $('#focus'), bw = box.clientWidth, bh = bw * img.h / img.w;
    const g = wallGeom(img, S.fx, S.fy, S.zoom);
    const vp = $('#vp');
    vp.style.left = ((PAD - g.x) / g.dw) * bw + 'px'; vp.style.top = ((PAD - g.y) / g.dh) * bh + 'px';
    vp.style.width = (W / g.dw) * bw + 'px'; vp.style.height = (H / g.dh) * bh + 'px';
  }

  let swKey = null;
  function renderSwatches() {
    const box = $('#swatches'), img = currentImg(), dark = S.mode === 'dark';
    const key = (img ? img.key : 'plain') + '|' + S.mode;
    if (swKey !== key) {
      swKey = key; box.innerHTML = '';
      const opts = img
        ? img.clusters.filter(c => c.C > 0.025).slice(0, 6).map(c => ({ h: c.h, acc: HS.clamp(c.C * 1.1, 0.06, 0.17) }))
        : PLAIN_HUES.map(h => ({ h, acc: 0.12 }));
      if (!opts.length) opts.push(...PLAIN_HUES.slice(0, 4).map(h => ({ h, acc: 0.11 })));
      for (const o of opts) {
        const b = document.createElement('button'); b.className = 'swatch';
        const col = HS.hex(HS.lch(dark ? 0.667 : 0.505, o.acc, o.h));
        b.style.background = col; b.title = t('用这个颜色做强调色'); b.setAttribute('aria-label', t('强调色 {color}', { color: col }));
        b.dataset.h = o.h; b.dataset.acc = o.acc;
        b.onclick = () => { S.ah = o.h; S.acc = o.acc; commit(); };
        box.appendChild(b);
      }
      const lab = document.createElement('label'); lab.className = 'swatch-custom'; lab.title = t('自选颜色');
      lab.innerHTML = `<span aria-hidden="true">+</span><input type="color" id="pickColor" aria-label="${t('自选强调色')}">`;
      box.appendChild(lab);
      const inp = lab.querySelector('input');
      inp.oninput = () => { const [, C, h] = HS.toLch(HS.parseHex(inp.value)); S.ah = h; S.acc = HS.clamp(C, 0.03, 0.2); render(); };
      inp.onchange = () => commit();
    }
    box.querySelectorAll('.swatch').forEach(b => b.setAttribute('aria-pressed', String(Math.abs(+b.dataset.h - S.ah) < 0.6 && Math.abs(+b.dataset.acc - S.acc) < 0.002)));
    const inp = $('#pickColor'); if (inp && document.activeElement !== inp) inp.value = tokens()[S.mode].ac.toLowerCase();
  }

  function syncControls() {
    const set = (id, v, out) => { const el = $('#' + id); if (document.activeElement !== el) el.value = v; if (out) $('#' + id + 'Out').textContent = out; };
    set('zoom', S.zoom, Math.round(S.zoom * 100) + '%');
    set('read', S.read[S.mode], Math.round(S.read[S.mode] * 100) + '%');
    $('#readFor').textContent = S.mode === 'dark' ? t('深色版') : t('浅色版');
    set('blur', S.blur, S.blur + ' px');
    set('nh', Math.round(S.nh), Math.round(S.nh) + '°');
    set('nc', S.nc, fmt(S.nc, 3));
    set('ah', Math.round(S.ah), Math.round(S.ah) + '°');
    set('acc', S.acc, fmt(S.acc, 3));
    set('radius', S.radius, Math.round(S.radius * 100) + '%');
    $('#vLight').setAttribute('aria-pressed', String(S.mode === 'light'));
    $('#vDark').setAttribute('aria-pressed', String(S.mode === 'dark'));
    $$('.scenes button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.scene === view.scene)));
    $$('.ptabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === view.tab)));
    $$('.pbody').forEach(p => { p.hidden = p.dataset.tab !== view.tab; });
    $('#undo').disabled = hist.i <= 0; $('#redo').disabled = hist.i >= hist.stack.length - 1;
  }

  function renderChecks() {
    const groups = allChecks();
    const fails = groups.reduce((n, g) => n + g.list.filter(c => !c.pass).length, 0);
    const total = groups.reduce((n, g) => n + g.list.length, 0);
    const badge = $('#readBadge');
    badge.dataset.state = fails ? 'bad' : 'ok';
    $('#readText').textContent = fails ? t('可读性 · {n} 处待改', { n: fails }) : t('可读性 · {n} 项全部通过', { n: total });
    if ($('#sheet').hidden) return;
    const ul = $('#checks'); ul.innerHTML = '';
    for (const g of groups) {
      const h = document.createElement('li');
      h.innerHTML = `<span></span><b>${g.v === 'light' ? t('浅色版') : t('深色版')}${g.v === S.mode ? t('（当前）') : ''}</b><span class="r">${g.list.filter(c => c.pass).length}/${g.list.length}</span>`;
      ul.appendChild(h);
      for (const c of [...g.list].sort((a, b) => a.pass - b.pass)) {
        const li = document.createElement('li');
        li.innerHTML = `<span class="${c.pass ? 'ic-ok' : 'ic-bad'}">${c.pass ? '✓' : '✕'}</span><span>${t(c.label)}</span><span class="r">${fmt(c.ratio)} / ${c.min}</span>`;
        ul.appendChild(li);
      }
    }
    $('#fixAll').hidden = !fails;
  }

  const EDITABLE = HS.TOKEN_ORDER.filter(k => !k.startsWith('shadow') && !k.endsWith('-rgb'));
  function renderTokens() {
    const T = tokens()[S.mode], ov = S.ov[S.mode], box = $('#tokens');
    $('#advVariant').textContent = S.mode === 'dark' ? t('正在编辑深色版') : t('正在编辑浅色版');
    if (!box.childElementCount) {
      for (const k of EDITABLE) {
        const row = document.createElement('div'); row.className = 'tok'; row.dataset.k = k;
        row.innerHTML = `<span class="chip"><input type="color" aria-label="${t('{k} 颜色', { k })}"></span><span class="nm">--cc-${k}</span><input type="text" spellcheck="false" aria-label="--cc-${k}"><button class="rs" title="${t('恢复自动值')}" aria-label="${t('恢复 {k}', { k })}">↺</button>`;
        const [color, text] = row.querySelectorAll('input');
        const setV = v => { const p = HS.parseHex(v); if (!p) { toast(t('请输入 6 位十六进制颜色，例如 #1C5961')); render(); return; } S.ov[S.mode][k] = HS.hex(p); commit(); };
        color.oninput = () => { S.ov[S.mode][k] = color.value.toUpperCase(); render(); };
        color.onchange = () => commit();
        text.onchange = () => setV(text.value);
        row.querySelector('.rs').onclick = () => { delete S.ov[S.mode][k]; commit(); };
        box.appendChild(row);
      }
    }
    const q = $('#tokFilter').value.trim().toLowerCase();
    for (const row of box.children) {
      const k = row.dataset.k;
      row.hidden = q && !k.includes(q);
      row.classList.toggle('mod', k in ov);
      row.querySelector('.chip').style.background = T[k];
      const [color, text] = row.querySelectorAll('input');
      if (document.activeElement !== text) text.value = T[k];
      if (document.activeElement !== color) color.value = T[k].toLowerCase();
      row.querySelector('.rs').disabled = !(k in ov);
    }
    $('#jsonView').textContent = JSON.stringify(themeJson(currentImg() ? 'background.(webp|png|jpg)' : null), null, 2);
  }

  function themeName() { return (S.nameEdited && S.name.trim()) || HS.nameFor(inputs(), !!currentImg(), LANG); }
  /** The theme as the engine sees it (packages/engine/src/theme-file.ts). */
  function design() {
    const img = currentImg();
    return {
      mode: S.mode, nh: S.nh, nc: S.nc, ah: S.ah, acc: S.acc, radius: S.radius, overrides: S.ov,
      background: img ? { fx: S.fx, fy: S.fy, zoom: S.zoom, blur: S.blur, read: { ...S.read }, lift: structuredClone(S.lift) } : null,
      name: themeName(), author: S.author.trim(), license: E.licenseId(S.license) || 'remix', version: S.version || '1.0.0', remixOf: S.remixOf,
    };
  }
  function themeJson(bgFile) { return E.buildThemeJson(design(), bgFile); }
  function shareCode() { return HS.encodeCode({ ...inputs(), radius: S.radius }, S.ov); }

  function kitText() {
    const T = tokens()[S.mode];
    if (view.kit === 'wt') return HS.exportWindowsTerminal(T, inputs(), S.mode, themeName());
    if (view.kit === 'ghostty') return HS.exportGhostty(T, inputs(), S.mode);
    return HS.exportVSCode(T, inputs(), S.mode);
  }
  function renderExport() {
    const n = $('#tName'); if (document.activeElement !== n) n.value = themeName();
    const a = $('#tAuthor'); if (document.activeElement !== a) a.value = S.author;
    const ver = $('#tVersion'); if (document.activeElement !== ver) ver.value = S.version || '1.0.0';
    const sel = $('#tLicense');
    if (!sel.options.length) sel.innerHTML = Object.entries(LICENSES).map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
    sel.value = E.licenseId(S.license) || 'remix';
    const rn = $('#remixNote');
    rn.hidden = !S.remixOf;
    if (S.remixOf) rn.textContent = S.remixOf.author
      ? t('改自「{name}」（作者 {author}）。导出的主题包会记下这层关系。', { name: S.remixOf.name, author: S.remixOf.author })
      : t('改自「{name}」。导出的主题包会记下这层关系。', { name: S.remixOf.name });
    const code = shareCode();
    $('#codeOut').value = code;
    const link = $('#linkOut'); if (document.activeElement !== link) link.value = new URL('../theme/?code=' + encodeURIComponent(code), location.href).href;
    $$('#kitSeg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.kit === view.kit)));
    $('#kitOut').textContent = kitText();
  }

  function render() {
    paint(tokens()[S.mode]);
    syncControls(); renderTemplates(); renderFocus(); renderSwatches(); renderCands(); renderChecks();
    if (view.tab === 'adv') renderTokens();
    document.title = themeName() + ' · ' + t('主题工坊') + ' · cc-haha-skin';
    if (view.tab === 'out') renderExport();
  }

  /* ── readability repair ──────────────────────────────── */
  function fixAll() {
    let n = 0;
    for (const v of ['light', 'dark']) {
      const { tokens: fixed, changed } = HS.repair(tokens()[v], v);
      for (const k of changed) { S.ov[v][k] = fixed[k]; n++; }
    }
    tokCache.key = null;
    if (currentImg()) for (const v of ['light', 'dark']) n += fitRegions(v);
    commit();
    const left = allChecks().reduce((m, g) => m + g.list.filter(c => !c.pass).length, 0);
    toast(n ? t('已调整 {n} 处。', { n }) + (left ? t('还有 {left} 处需要换一张更柔和的图或手动修改。', { left }) : t('现在全部检查都通过了。')) : t('没有需要调整的地方。'));
  }

  /* ── zip (packages/engine/src/pack.ts) ─────────────────── */
  function makeZip(files) { return new Blob([E.writeZip(files)], { type: 'application/zip' }); }
  async function readZip(buf) {
    try { return await E.readZip(new Uint8Array(buf)); }
    catch (e) { throw new Error(PACK_MESSAGES[e && e.code] ? t(PACK_MESSAGES[e.code]) : t('主题包读不出来。')); }
  }

  function pictureOf(img) {
    if (img.original) return img.original;
    const url = ensureUrl(img);
    const ext = url.startsWith('data:image/webp') ? 'webp' : url.startsWith('data:image/png') ? 'png' : 'jpg';
    return { data: bytesFromDataURL(url), ext };
  }
  async function buildZip() {
    const img = currentImg();
    const files = await E.buildThemePack(design(), img ? pictureOf(img) : null, { createdAt: new Date().toISOString(), lang: LANG });
    return makeZip(files);
  }

  async function downloadZip() {
    const btn = $('#dlZip'); btn.disabled = true;
    try {
      const blob = await buildZip();
      const filename = themeName().replace(/[\\/:*?"<>|·\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') + '.zip';
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(t('主题包已开始下载。'));
    } catch (e) { toast(t('打包失败：') + e.message); }
    btn.disabled = false;
  }

  /**
   * Open a theme pack as a new draft. `remix` starts a new work from someone
   * else's (their name goes into remixOf); `continue` reopens a pack to keep
   * working on it, keeping its name, author and licence.
   */
  async function openPack(buf, intent) {
    const files = await readZip(buf);
    let pack;
    try { pack = await E.readThemePack(files); }
    catch (e) { throw new Error(packMessage(e) || t('主题包读不出来。')); }
    const d = pack.design;
    const next = structuredClone(DEFAULT_STATE);
    Object.assign(next, { mode: d.mode, nh: d.nh, nc: d.nc, ah: d.ah, acc: d.acc, radius: d.radius, ov: structuredClone(d.overrides), useImage: false, img: null, tpl: null, cand: null });
    if (pack.picture && d.background) {
      const img = await imageFromBlob(new Blob([pack.picture.data], { type: pack.picture.mimeType }), { keepBytes: true });
      Object.assign(next, { img: img.key, useImage: true, fx: d.background.fx, fy: d.background.fy, zoom: d.background.zoom, blur: d.background.blur, read: { ...d.background.read },
        lift: { light: { ...(d.background.lift?.light || {}) }, dark: { ...(d.background.lift?.dark || {}) } } });
    }
    const info = pack.info;
    if (intent === 'remix' && info) {
      Object.assign(next, { name: t('{name}（改）', { name: info.name || t('未命名') }), nameEdited: true, author: '', license: 'remix', version: '1.0.0',
        remixOf: info.id ? { id: info.id, name: info.name || info.id, author: info.author } : null });
    } else {
      Object.assign(next, { name: d.name, nameEdited: !!d.name, author: d.author, license: d.license, version: d.version, remixOf: d.remixOf });
    }
    await startDraft(next);
    return pack;
  }

  async function importZip(file) {
    try {
      if (file.size > 40 * 1024 * 1024) throw new Error(t('主题包超过 40 MB，已拒绝导入。'));
      const pack = await openPack(await file.arrayBuffer(), 'continue');
      toast(pack.remixAllowed ? t('已打开主题包，存成了一份新草稿，可以接着改。') : t('已打开。作者没有允许改作：可以预览和自用，请不要再发布改动后的版本。'));
    } catch (e) { toast(e.message); }
  }

  /** ?theme=<id>: “以此制作” from the theme library (official and demo themes from the catalog, community themes from the API). */
  async function openFromCatalog(id) {
    let entry = null;
    if (/^t-/.test(id)) {
      const res = await fetch('../api/themes/' + encodeURIComponent(id), { cache: 'no-store' });
      if (res.ok) entry = (await res.json()).theme;
    } else {
      const res = await fetch('../data/catalog.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(t('主题目录读不出来，没能打开这个主题。'));
      entry = (await res.json()).themes.find(x => x.id === id);
    }
    if (!entry) throw new Error(t('主题库里没有这个主题，已打开你最近的草稿。'));
    const name = (LANG === 'en' && entry.en?.name) || entry.name;
    if (!entry.license.remix) throw new Error(t('「{name}」的作者选择了“{license}”，不能以它为起点。已打开你最近的草稿。', { name, license: t(entry.license.label) }));
    const pack = await fetch('../' + entry.pack.url);
    if (!pack.ok) throw new Error(t('主题包下载失败，已打开你最近的草稿。'));
    await openPack(await pack.arrayBuffer(), 'remix');
    toast(t(entry.license.id === 'cc0' ? '已从「{name}」开始一份新草稿。你的其他草稿都还在。' : '已从「{name}」开始一份新草稿，原作者记在“改自”里。你的其他草稿都还在。', { name }));
    return true;
  }

  function stateFromCode(code) {
    const { inp, overrides } = HS.decodeCode(code);
    const next = structuredClone(DEFAULT_STATE);
    Object.assign(next, { mode: inp.mode, nh: inp.nh, nc: HS.clamp(inp.nc, 0, 0.04), ah: inp.ah, acc: HS.clamp(inp.acc, 0.02, 0.2), radius: HS.clamp(inp.radius || 1, 0.4, 1.6), useImage: false, img: null, tpl: null, cand: null });
    next.ov = { light: { ...(overrides.light || {}) }, dark: { ...(overrides.dark || {}) } };
    for (const v of ['light', 'dark']) for (const [k, h] of Object.entries(next.ov[v])) { if (!EDITABLE.includes(k) || !HS.parseHex(h)) delete next.ov[v][k]; else next.ov[v][k] = HS.hex(HS.parseHex(h)); }
    return next;
  }

  /** ?from=inbox: a picture handed over by the home page. */
  async function openFromInbox() {
    let blob = null;
    try { blob = await D.takeInbox(); } catch { blob = null; }
    if (!blob) return false;
    const img = await imageFromBlob(blob);
    await startDraft(stateFromImage(img, null));
    toast(t('已用这张图新建一份草稿，配好了 3 套颜色。照片里的拍摄信息已去除。'));
    return true;
  }

  /* ── events ──────────────────────────────────────────── */
  function bindRange(id, key, cast = Number) {
    const el = $('#' + id);
    el.addEventListener('input', () => { S[key] = cast(el.value); render(); });
    el.addEventListener('change', () => commit());
  }
  bindRange('zoom', 'zoom'); bindRange('blur', 'blur');
  { const el = $('#read'); el.addEventListener('input', () => { S.read[S.mode] = Number(el.value); render(); }); el.addEventListener('change', () => commit()); }
  bindRange('nh', 'nh'); bindRange('nc', 'nc'); bindRange('ah', 'ah'); bindRange('acc', 'acc'); bindRange('radius', 'radius');

  $$('.scenes button').forEach(b => b.onclick = () => { view.scene = b.dataset.scene; render(); });
  $$('.ptabs button').forEach(b => b.onclick = () => { view.tab = b.dataset.tab; render(); });
  $$('#kitSeg button').forEach(b => b.onclick = () => { view.kit = b.dataset.kit; render(); });
  $('#vLight').onclick = () => { S.mode = 'light'; commit(); };
  $('#vDark').onclick = () => { S.mode = 'dark'; commit(); };
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  $('#resetCand').onclick = () => { const c = candidatesNow().find(c => c.id === S.cand) || candidatesNow()[0]; applyCandidate({ ...c, mode: S.mode }); S.radius = 1; commit(); toast(t('已恢复到「{name}」候选。', { name: t(c.label) })); };
  $('#resetAll').onclick = () => { S.ov[S.mode] = {}; commit(); };
  $('#tokFilter').oninput = () => renderTokens();

  const openSheet = open => { $('#sheet').hidden = !open; $('#readBadge').setAttribute('aria-expanded', String(open)); if (open) { openDrafts(false); renderChecks(); } };
  $('#readBadge').onclick = () => openSheet($('#sheet').hidden);
  $('#sheetClose').onclick = () => openSheet(false);
  $('#fixAll').onclick = () => { fixAll(); renderChecks(); };

  $('#pick').onclick = () => $('#file').click();
  $('#file').onchange = e => { const f = e.target.files[0]; if (f) takeFile(f); e.target.value = ''; };
  document.addEventListener('paste', e => {
    const item = [...(e.clipboardData ? e.clipboardData.items : [])].find(i => i.type.startsWith('image/'));
    if (item && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); takeFile(item.getAsFile()); }
  });
  const stage = $('#stage'); let dragDepth = 0;
  stage.addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; $('#dropHint').hidden = false; });
  stage.addEventListener('dragover', e => e.preventDefault());
  stage.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropHint').hidden = true; } });
  stage.addEventListener('drop', e => {
    e.preventDefault(); dragDepth = 0; $('#dropHint').hidden = true;
    const f = [...e.dataTransfer.files][0]; if (!f) return;
    if (/\.zip$/i.test(f.name)) importZip(f); else takeFile(f);
  });

  // focus box: drag the window frame across the image
  const focus = $('#focus'); let drag = null;
  focus.addEventListener('pointerdown', e => {
    const img = currentImg(); if (!img) return;
    const r = focus.getBoundingClientRect();
    if (e.target !== $('#vp')) { S.fx = (e.clientX - r.left) / r.width; S.fy = (e.clientY - r.top) / r.height; }
    drag = { x: e.clientX, y: e.clientY, fx: S.fx, fy: S.fy, w: r.width, h: r.height };
    focus.setPointerCapture(e.pointerId); render();
  });
  focus.addEventListener('pointermove', e => {
    if (!drag) return; const img = currentImg();
    const g = wallGeom(img, drag.fx + (e.clientX - drag.x) / drag.w, drag.fy + (e.clientY - drag.y) / drag.h, S.zoom);
    S.fx = g.fx; S.fy = g.fy; render();
  });
  const endDrag = () => { if (drag) { drag = null; const img = currentImg(); if (img) { const g = wallGeom(img, S.fx, S.fy, S.zoom); S.fx = g.fx; S.fy = g.fy; } commit(); } };
  focus.addEventListener('pointerup', endDrag); focus.addEventListener('pointercancel', endDrag);

  $('#tName').oninput = e => { S.name = e.target.value; S.nameEdited = !!e.target.value.trim(); };
  $('#tName').onchange = () => commit();
  $('#tAuthor').onchange = e => { S.author = e.target.value; commit(); };
  $('#tVersion').onchange = e => {
    const v = e.target.value.trim();
    if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v)) { toast(t('版本号要写成 主.次.修 三段数字，例如 1.0.1')); render(); return; }
    S.version = v; commit();
  };
  // With the site's backend running, a finished theme can go straight to the submit page.
  fetch('../api/health', { cache: 'no-store' }).then(r => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null)).then(h => {
    if (!h || h.api !== 1) return;
    $('#toSubmit').hidden = false;
    $('#toSubmit').onclick = async () => {
      const left = allChecks().reduce((n, g) => n + g.list.filter(c => !c.pass).length, 0);
      if (left) { toast(t('还有 {n} 项可读性没通过，先点右上角的可读性徽章修好再投稿。', { n: left })); return; }
      try { await D.putInbox(await buildZip(), 'pack'); location.href = '../submit/?from=studio'; }
      catch (e) { toast(t('没能把主题包交给投稿页：{error}。可以先下载 .zip，再在投稿页选择它。', { error: e.message })); }
    };
  }).catch(() => {});
  $('#tLicense').onchange = e => { S.license = e.target.value; commit(); };
  $('#dlZip').onclick = downloadZip;
  $('#pickZip').onclick = () => $('#zipFile').click();
  $('#zipFile').onchange = e => { const f = e.target.files[0]; if (f) importZip(f); e.target.value = ''; };

  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { toast(t('浏览器不允许直接复制，已选中文字，请按 Ctrl+C。')); }
  }
  $('#copyCode').onclick = () => { $('#codeOut').select(); copy($('#codeOut').value, t('主题码已复制，发给朋友就能看到同一套配色。')); };
  $('#copyKit').onclick = () => copy($('#kitOut').textContent, t('配置已复制。'));
  $('#copyJson').onclick = () => copy($('#jsonView').textContent, t('theme.json 已复制。'));
  $('#applyCode').onclick = async () => {
    let next;
    try { next = stateFromCode($('#codeIn').value); } catch (e) { toast(t(e.message || '主题码读不出来，请检查是否复制完整。')); return; }
    await startDraft(next); $('#codeIn').value = '';
    toast(t('已用主题码新建一份草稿，原来的草稿还在“草稿”里。主题码不含图片，可以再放一张自己的图。'));
  };
  $('#copyLink').onclick = () => { $('#linkOut').select(); copy($('#linkOut').value, t('链接已复制。网站上线前，它只能在你自己的电脑上打开。')); };
  $('#draftsBtn').onclick = () => openDrafts($('#draftsSheet').hidden);
  $('#draftsClose').onclick = () => openDrafts(false);
  $('#newDraft').onclick = async () => { await startDraft(stateFromImage(templateImage('dawn'), 'dawn')); openDrafts(false); toast(t('已新建草稿。原来的草稿还在“草稿”里。')); };

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { openSheet(false); openDrafts(false); }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  });

  // scale the 1200×760 preview into the stage
  function fit() {
    const r = stage.getBoundingClientRect();
    const s = Math.max(0.1, Math.min((r.width - 24) / W, (r.height - 24) / H));
    const inner = $('#stageInner'); inner.style.width = W * s + 'px'; inner.style.height = H * s + 'px';
    cc.style.transform = `scale(${s})`;
  }
  new ResizeObserver(fit).observe(stage);
  new ResizeObserver(() => renderFocus()).observe(focus);

  /* ── boot ────────────────────────────────────────────── */
  // Entry links: ?theme=<id> (以此制作), #code=HS1-… (theme code links), ?from=inbox
  // (a picture from the home page), ?draft=<id>. Anything that brings a theme in
  // starts a new draft; otherwise the most recent draft opens.
  (async () => {
    await preloadTemplates();
    dbOk = await D.available();
    if (dbOk) { try { await migrateLegacyDraft(); } catch { /* keep going */ } }
    const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
    let opened = false;
    try {
      if (q.get('theme')) opened = await openFromCatalog(q.get('theme'));
      else if (h.get('code')) { await startDraft(stateFromCode(h.get('code'))); opened = true; toast(t('已用链接里的配色新建一份草稿。')); }
      else if (q.get('from') === 'inbox') opened = await openFromInbox();
      else if (q.get('draft')) opened = await openDraft(q.get('draft'));
    } catch (e) { toast(t(e.message)); }
    if (!opened && dbOk) { const list = await D.listDrafts(); if (list.length) opened = await openDraft(list[0].id); }
    if (!opened) await startDraft(stateFromImage(templateImage('dawn'), 'dawn'));
    render(); fit(); refreshDraftCount();
  })();
})();
