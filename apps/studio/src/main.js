import * as E from '../engine/index.js';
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

(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const W = 1200, H = 760, PAD = 40, K = 8;
  const REGIONS = { side: { x0: 0, x1: 27, y0: 5, y1: 95 }, tabs: { x0: 27, x1: 100, y0: 1, y1: 5 }, chat: { x0: 43, x1: 133, y0: 7, y1: 80 }, home: { x0: 56, x1: 119, y0: 31, y1: 52 } };
  const LICENSES = { remix: '允许改作，需署名', personal: '仅限个人使用', reserved: '保留所有权利' };
  const PLAIN_HUES = [25, 60, 150, 196, 250, 300];
  const TEMPLATES = [
    { id: 'dawn', label: '晨山' }, { id: 'harbor', label: '夜港' }, { id: 'ink', label: '纸本' },
    { id: 'moss', label: '苔原' }, { id: 'aurora', label: '极光' },
    { id: 'plain', label: '纯色', plain: { mode: 'light', nh: 200, nc: 0.012, ah: 196, acc: 0.095 } },
  ];
  const DEFAULT_STATE = {
    tpl: 'dawn', img: null, useImage: true, mode: 'light', nh: 80, nc: 0.01, ah: 38, acc: 0.12, cand: 'soft',
    read: { light: 0.86, dark: 0.86 }, blur: 6, radius: 1, fx: 0.5, fy: 0.5, zoom: 1, ov: { light: {}, dark: {} },
    name: '', nameEdited: false, author: '', license: 'remix', remixOf: null,
  };

  let S = structuredClone(DEFAULT_STATE);
  const view = { scene: 'chat', tab: 'basic', kit: 'vscode' };
  const IMGS = new Map();          // key -> {key,url,thumb,w,h,el,clusters,cands}
  const TPL_CANVAS = new Map();
  const hist = { stack: [], i: -1 };
  let sample = { key: null };
  let tokCache = { key: null };

  /* ── helpers ─────────────────────────────────────────── */
  const enc = new TextEncoder();
  const fmt = (x, d = 2) => Number(x).toFixed(d);
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3600);
  }
  function currentImg() { return S.useImage && S.img ? IMGS.get(S.img) || null : null; }
  function inputs() { return { mode: S.mode, nh: S.nh, nc: S.nc, ah: S.ah, acc: S.acc, boost: currentImg() ? 1 : 0 }; }
  function tokens() {
    const key = JSON.stringify([inputs(), S.ov]);
    if (tokCache.key !== key) tokCache = { key, light: HS.generate(inputs(), 'light', S.ov.light), dark: HS.generate(inputs(), 'dark', S.ov.dark) };
    return tokCache;
  }
  const round3 = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
  function alphas(read) {
    // margins open up as the reading column gets lighter; at full strength everything is solid
    const gap = HS.clamp((1 - read) * 2.4, 0, 0.42), sgap = HS.clamp((1 - read) * 1.3, 0, 0.22);
    return { col: read, amb: read - gap, side: read - sgap, home: read - gap, comp: Math.max(read, 0.9) };
  }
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
  function wallGeom(img, fx, fy, zoom) {
    const EW = W + 2 * PAD, EH = H + 2 * PAD;
    const s = Math.max(EW / img.w, EH / img.h) * zoom, dw = img.w * s, dh = img.h * s;
    const mx = EW / (2 * dw), my = EH / (2 * dh);
    fx = HS.clamp(fx, mx, 1 - mx); fy = HS.clamp(fy, my, 1 - my);
    return { dw, dh, x: EW / 2 - fx * dw, y: EH / 2 - fy * dh, fx, fy };
  }
  function bytesFromDataURL(u) {
    const b = atob(u.slice(u.indexOf(',') + 1)); const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  const sha256 = u8 => E.sha256Hex(u8);
  function loadEl(url) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('图片加载失败')); i.src = url; });
  }

  /* ── images ──────────────────────────────────────────── */
  function templateCanvas(id) {
    if (TPL_CANVAS.has(id)) return TPL_CANVAS.get(id);
    const c = document.createElement('canvas'); c.width = 1600; c.height = 1000;
    HSArt.draw[id](c.getContext('2d'), c.width, c.height);
    TPL_CANVAS.set(id, c); return c;
  }
  function templateImage(id) {
    const key = 'tpl:' + id;
    if (IMGS.has(key)) return IMGS.get(key);
    const c = templateCanvas(id);
    const clusters = analyze(c, c.width, c.height);
    const img = { key, w: c.width, h: c.height, el: c, url: null, thumb: thumbOf(c, c.width, c.height), clusters, cands: HS.candidatesFrom(clusters) };
    IMGS.set(key, img); return img;
  }
  function ensureUrl(img) { if (!img.url) img.url = encodeCanvas(img.el); return img.url; }

  async function imageFromBlob(blob) {
    if (blob.type && !blob.type.startsWith('image/')) throw new Error('这不是图片文件，请选 JPG、PNG 或 WebP。');
    if (blob.size > 40 * 1024 * 1024) throw new Error('图片超过 40 MB，请先缩小再试。');
    let src;
    try { src = await createImageBitmap(blob); }
    catch { try { src = await loadEl(URL.createObjectURL(blob)); } catch { throw new Error('浏览器打不开这张图（比如 HEIC 格式）。请先存成 JPG 或 PNG 再试。'); } }
    const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
    if (sw < 200 || sh < 120) throw new Error('图片太小了，至少需要 200×120 像素。');
    const s = Math.min(1, 2400 / Math.max(sw, sh));
    const c = document.createElement('canvas'); c.width = Math.round(sw * s); c.height = Math.round(sh * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    const clusters = analyze(c, c.width, c.height);
    const img = { key: 'user:' + Date.now().toString(36), w: c.width, h: c.height, el: c, url: encodeCanvas(c), thumb: thumbOf(c, c.width, c.height), clusters, cands: HS.candidatesFrom(clusters) };
    IMGS.set(img.key, img);
    return img;
  }
  function applyCandidate(c) {
    Object.assign(S, { mode: c.mode, nh: c.nh, nc: c.nc, ah: c.ah, acc: c.acc }); S.cand = c.id; S.ov = { light: {}, dark: {} };
    tokCache.key = null;
    if (currentImg()) for (const v of ['light', 'dark']) S.read[v] = Math.max(S.read[v], minRead(v));
  }
  /** Lowest reading-surface strength at which this variant stays readable over the image. */
  function minRead(v, from = 0.7) {
    tokCache.key = null;
    const T = tokens()[v];
    for (let r = from; r < 1; r = +(r + 0.02).toFixed(2)) if (imageChecks(T, r).every(c => c.pass)) return r;
    return 1;
  }
  function useImage(img, tplId) {
    S.img = img.key; S.useImage = true; S.tpl = tplId || null; S.fx = 0.5; S.fy = 0.5; S.zoom = 1; S.blur = 6; S.read = { light: 0.7, dark: 0.7 };
    applyCandidate(img.cands[0]);
    if (!S.nameEdited) S.name = '';
  }
  async function takeFile(file) {
    try {
      const img = await imageFromBlob(file);
      useImage(img, null); commit();
      toast('已换图，并按图片配好了 3 套颜色。照片里的拍摄信息已去除。');
    } catch (e) { toast(e.message); }
  }
  function candidatesNow() {
    const img = currentImg();
    if (img) return img.cands;
    const t = TEMPLATES.find(t => t.id === 'plain').plain;
    const base = { mode: S.mode, nh: S.tpl === 'plain' ? t.nh : S.nh, ah: S.tpl === 'plain' ? t.ah : S.ah };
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
  function imageChecks(T, read) {
    const s = sampleWall(); if (!s) return [];
    const a = alphas(read);
    const R = r => ({ x0: r.x0 + s.off, x1: r.x1 + s.off, y0: r.y0 + s.off, y1: r.y1 + s.off });
    return [
      { label: '侧栏文字 · 透出背景', ratio: HS.regionContrast(s.d, s.w, R(REGIONS.side), T.s0, a.side, T.t2), min: 4.5 },
      { label: '标签栏文字 · 透出背景', ratio: HS.regionContrast(s.d, s.w, R(REGIONS.tabs), T.s0, a.side, T.t2), min: 4.5 },
      { label: '对话里的弱文字 · 透出背景', ratio: HS.regionContrast(s.d, s.w, R(REGIONS.chat), T.bg, a.col, T.t3), min: 4.5 },
      { label: '新会话页文字 · 透出背景', ratio: HS.regionContrast(s.d, s.w, R(REGIONS.home), T.bg, a.home, T.t2), min: 4.5 },
    ].map(c => ({ ...c, pass: c.ratio >= c.min - 0.005 }));
  }
  function allChecks() {
    const t = tokens();
    return ['light', 'dark'].map(v => {
      const T = t[v];
      const list = HS.check(T).map(r => ({ label: r.label, ratio: r.ratio, min: r.min, pass: r.pass }));
      list.push(...imageChecks(T, S.read[v]));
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
  function undo() { if (hist.i > 0) { hist.i--; S = JSON.parse(hist.stack[hist.i]); render(); scheduleSave(); toast('已撤销'); } }
  function redo() { if (hist.i < hist.stack.length - 1) { hist.i++; S = JSON.parse(hist.stack[hist.i]); render(); scheduleSave(); toast('已重做'); } }

  /* ── draft autosave (this browser only) ──────────────── */
  function scheduleSave() { clearTimeout(scheduleSave.t); scheduleSave.t = setTimeout(saveDraft, 700); }
  function saveDraft() {
    const img = S.img && IMGS.get(S.img);
    const draft = { v: 1, S, img: img && img.key.startsWith('user:') ? { key: img.key, url: img.url, w: img.w, h: img.h } : null };
    const el = $('#saveState');
    try { localStorage.setItem('hs-draft', JSON.stringify(draft)); el.innerHTML = '<span class="ok">●</span> 草稿已自动保存在这台设备'; }
    catch {
      try { draft.img = null; localStorage.setItem('hs-draft', JSON.stringify(draft)); el.textContent = '草稿已保存，但图片太大没能一起保存'; }
      catch { el.textContent = '这个浏览器不允许保存草稿，关闭后改动会丢失'; }
    }
  }
  async function loadDraft() {
    let d;
    try { d = JSON.parse(localStorage.getItem('hs-draft') || 'null'); } catch { d = null; }
    if (!d || d.v !== 1 || !d.S) return false;
    const st = { ...structuredClone(DEFAULT_STATE), ...d.S };
    for (const k of ['nh', 'nc', 'ah', 'acc', 'blur', 'radius', 'fx', 'fy', 'zoom']) if (typeof st[k] !== 'number' || !isFinite(st[k])) return false;
    if (!st.read || typeof st.read.light !== 'number' || typeof st.read.dark !== 'number') return false;
    if (st.img && st.img.startsWith('user:')) {
      if (!d.img || d.img.key !== st.img) { st.img = null; st.useImage = false; }
      else {
        try {
          const el = await loadEl(d.img.url);
          const clusters = analyze(el, d.img.w, d.img.h);
          IMGS.set(d.img.key, { ...d.img, el, thumb: thumbOf(el, d.img.w, d.img.h), clusters, cands: HS.candidatesFrom(clusters) });
        } catch { st.img = null; st.useImage = false; }
      }
    } else if (st.img && st.img.startsWith('tpl:')) templateImage(st.img.slice(4));
    S = st; return true;
  }

  /* ── rendering ───────────────────────────────────────── */
  const rgbStr = h => { const p = HS.parseHex(h); return p.map(c => Math.round(c * 255)).join(', '); };
  let wallUrl = null;
  function paint(T) {
    const cc = $('#cc'), st = cc.style;
    for (const k of HS.TOKEN_ORDER) st.setProperty('--cc-' + k, T[k]);
    st.setProperty('--s0-rgb', rgbStr(T.s0)); st.setProperty('--bd-rgb', rgbStr(T.bd));
    const img = currentImg();
    const a = img ? alphas(S.read[S.mode]) : { col: 1, amb: 1, side: 1, home: 1, comp: 1 };
    for (const k of ['col', 'amb', 'side', 'home', 'comp']) st.setProperty('--' + k + '-a', a[k]);
    st.setProperty('--r', S.radius); st.setProperty('--blur', (img ? S.blur : 0) + 'px');
    const wall = $('#wall');
    if (img) {
      const url = ensureUrl(img);
      if (wallUrl !== url) { wall.style.backgroundImage = `url("${url}")`; wallUrl = url; }
      const g = wallGeom(img, S.fx, S.fy, S.zoom);
      wall.style.backgroundSize = `${g.dw}px ${g.dh}px`; wall.style.backgroundPosition = `${g.x}px ${g.y}px`;
      wall.hidden = false;
    } else { wall.hidden = true; }
    cc.dataset.scene = view.scene;
    $$('#cc [data-for]').forEach(el => el.classList.toggle('act', el.dataset.for === view.scene));
  }

  function renderCands() {
    const box = $('#cands'), cands = candidatesNow(), img = currentImg();
    const tuned = !cands.some(c => c.id === S.cand && Math.abs(c.nh - S.nh) < 0.5 && Math.abs(c.nc - S.nc) < 1e-4 && Math.abs(c.ah - S.ah) < 0.5 && Math.abs(c.acc - S.acc) < 1e-4);
    box.innerHTML = '';
    for (const c of cands) {
      const T = HS.generate({ ...c, mode: S.mode, boost: img ? 1 : 0 }, S.mode);
      const b = document.createElement('button');
      b.className = 'cand'; b.setAttribute('aria-pressed', String(S.cand === c.id));
      const nm = HS.nameFor({ ...c, mode: S.mode }, !!img);
      b.innerHTML = `<span class="sw"><i style="background:${T.bg}"></i><i style="background:${T.s1}"></i><i style="background:${T.ac}"></i><i style="background:${T.t1}"></i></span><span><b>${c.label}${S.cand === c.id && tuned ? '（已调整）' : ''}</b><small>${nm}</small></span>`;
      b.onclick = () => { applyCandidate({ ...c, mode: S.mode }); commit(); };
      box.appendChild(b);
    }
  }

  function renderTemplates() {
    const box = $('#tpls');
    if (!box.childElementCount) {
      for (const t of TEMPLATES) {
        const b = document.createElement('button'); b.className = 'tpl'; b.dataset.tpl = t.id;
        const thumb = t.plain ? null : templateImage(t.id).thumb;
        const bg = thumb ? `background-image:url(${thumb})` : `background:linear-gradient(135deg, ${HS.hex(HS.lch(0.95, 0.02, 196))}, ${HS.hex(HS.lch(0.62, 0.09, 196))})`;
        b.innerHTML = `<span style="${bg}"></span><small>${t.label}${t.plain ? ' · 不用图' : ''}</small>`;
        b.onclick = () => {
          if (t.plain) { S.useImage = false; S.img = null; S.tpl = 'plain'; applyCandidate({ id: 'soft', ...t.plain, mode: S.mode }); }
          else useImage(templateImage(t.id), t.id);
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
        b.style.background = col; b.title = '用这个颜色做强调色'; b.setAttribute('aria-label', '强调色 ' + col);
        b.dataset.h = o.h; b.dataset.acc = o.acc;
        b.onclick = () => { S.ah = o.h; S.acc = o.acc; commit(); };
        box.appendChild(b);
      }
      const lab = document.createElement('label'); lab.className = 'swatch-custom'; lab.title = '自选颜色';
      lab.innerHTML = '<span aria-hidden="true">+</span><input type="color" id="pickColor" aria-label="自选强调色">';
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
    $('#readFor').textContent = S.mode === 'dark' ? '深色版' : '浅色版';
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
    $('#readText').textContent = fails ? `可读性 · ${fails} 处待改` : `可读性 · ${total} 项全部通过`;
    if ($('#sheet').hidden) return;
    const ul = $('#checks'); ul.innerHTML = '';
    for (const g of groups) {
      const h = document.createElement('li');
      h.innerHTML = `<span></span><b>${g.v === 'light' ? '浅色版' : '深色版'}${g.v === S.mode ? '（当前）' : ''}</b><span class="r">${g.list.filter(c => c.pass).length}/${g.list.length}</span>`;
      ul.appendChild(h);
      for (const c of [...g.list].sort((a, b) => a.pass - b.pass)) {
        const li = document.createElement('li');
        li.innerHTML = `<span class="${c.pass ? 'ic-ok' : 'ic-bad'}">${c.pass ? '✓' : '✕'}</span><span>${c.label}</span><span class="r">${fmt(c.ratio)} / ${c.min}</span>`;
        ul.appendChild(li);
      }
    }
    $('#fixAll').hidden = !fails;
  }

  const EDITABLE = HS.TOKEN_ORDER.filter(k => !k.startsWith('shadow') && !k.endsWith('-rgb'));
  function renderTokens() {
    const T = tokens()[S.mode], ov = S.ov[S.mode], box = $('#tokens');
    $('#advVariant').textContent = '正在编辑' + (S.mode === 'dark' ? '深色版' : '浅色版');
    if (!box.childElementCount) {
      for (const k of EDITABLE) {
        const row = document.createElement('div'); row.className = 'tok'; row.dataset.k = k;
        row.innerHTML = `<span class="chip"><input type="color" aria-label="${k} 颜色"></span><span class="nm">--cc-${k}</span><input type="text" spellcheck="false" aria-label="--cc-${k}"><button class="rs" title="恢复自动值" aria-label="恢复 ${k}">↺</button>`;
        const [color, text] = row.querySelectorAll('input');
        const setV = v => { const p = HS.parseHex(v); if (!p) { toast('请输入 6 位十六进制颜色，例如 #1C5961'); render(); return; } S.ov[S.mode][k] = HS.hex(p); commit(); };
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
    $('#jsonView').textContent = JSON.stringify(themeJson(null), null, 2);
  }

  function themeName() { return (S.nameEdited && S.name.trim()) || HS.nameFor(inputs(), !!currentImg()); }
  function themeJson(bgFile) {
    const t = tokens(), img = currentImg();
    const pref = T => Object.fromEntries(HS.TOKEN_ORDER.map(k => ['--cc-' + k, T[k]]));
    return {
      $format: E.CUSTOM_THEME_FORMAT,
      target: { app: 'cc-haha', tokens: 'cc-haha 0.7 · 61 个颜色变量' },
      defaultVariant: S.mode,
      inputs: { neutralHue: +fmt(S.nh, 1), neutralChroma: +fmt(S.nc, 4), accentHue: +fmt(S.ah, 1), accentChroma: +fmt(S.acc, 4), textBoost: inputs().boost },
      variants: { light: pref(t.light), dark: pref(t.dark) },
      overrides: S.ov,
      shape: { radiusScale: S.radius },
      background: img ? { file: bgFile || 'background.(webp|jpg)', focus: { x: +fmt(S.fx, 4), y: +fmt(S.fy, 4) }, zoom: S.zoom, blur: S.blur, readingSurface: { ...S.read }, surfaceAlpha: { light: round3(alphas(S.read.light)), dark: round3(alphas(S.read.dark)) } } : null,
    };
  }

  function kitText() {
    const T = tokens()[S.mode];
    if (view.kit === 'wt') return HS.exportWindowsTerminal(T, inputs(), S.mode, themeName());
    if (view.kit === 'ghostty') return HS.exportGhostty(T, inputs(), S.mode);
    return HS.exportVSCode(T, inputs(), S.mode);
  }
  function renderExport() {
    const n = $('#tName'); if (document.activeElement !== n) n.value = themeName();
    const a = $('#tAuthor'); if (document.activeElement !== a) a.value = S.author;
    $('#tLicense').value = S.license;
    $('#codeOut').value = HS.encodeCode({ ...inputs(), radius: S.radius }, S.ov);
    $$('#kitSeg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.kit === view.kit)));
    $('#kitOut').textContent = kitText();
  }

  function render() {
    const t = tokens();
    paint(t[S.mode]);
    syncControls(); renderTemplates(); renderFocus(); renderSwatches(); renderCands(); renderChecks();
    if (view.tab === 'adv') renderTokens();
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
    if (currentImg()) for (const v of ['light', 'dark']) {
      let r = S.read[v];
      while (r < 1 && imageChecks(tokens()[v], r).some(c => !c.pass)) r = Math.min(1, +(r + 0.02).toFixed(2));
      if (r !== S.read[v]) { S.read[v] = r; n++; }
    }
    commit();
    const left = allChecks().reduce((m, g) => m + g.list.filter(c => !c.pass).length, 0);
    toast(n ? `已调整 ${n} 处。${left ? `还有 ${left} 处需要换一张更柔和的图或手动修改。` : '现在全部检查都通过了。'}` : '没有需要调整的地方。');
  }

  /* ── zip (packages/engine/src/pack.ts) ─────────────────── */
  function makeZip(files) { return new Blob([E.writeZip(files)], { type: 'application/zip' }); }
  async function readZip(buf) {
    try { return await E.readZip(new Uint8Array(buf)); }
    catch (e) { throw new Error(PACK_MESSAGES[e && e.code] || '主题包读不出来。'); }
  }

  async function buildZip() {
    const img = currentImg(), files = [];
    let bgName = null;
    if (img) {
      const url = ensureUrl(img); const ext = url.startsWith('data:image/webp') ? 'webp' : 'jpg';
      bgName = 'background.' + ext; files.push({ path: bgName, data: bytesFromDataURL(url) });
    }
    const theme = enc.encode(JSON.stringify(themeJson(bgName), null, 2));
    files.unshift({ path: 'theme.json', data: theme });
    const listed = [];
    for (const f of files) listed.push({ path: f.path, bytes: f.data.length, sha256: await sha256(f.data) });
    const manifest = {
      format: 'cc-haha-skin-theme', formatVersion: 1,
      id: 'hs-' + (await sha256(theme)).slice(0, 12), version: '1.0.0',
      name: themeName(), author: S.author.trim() || null,
      license: { id: S.license, label: LICENSES[S.license] },
      remixOf: S.remixOf, createdWith: 'cc-haha-skin 主题工坊', createdAt: new Date().toISOString(),
      variants: ['light', 'dark'], defaultVariant: S.mode,
      requires: { colors: 'cc-haha 0.7 起的 61 个颜色变量', background: 'cc-haha 原生自定义主题支持（提议中）' },
      files: listed,
    };
    const readme = [
      `「${manifest.name}」—— cc-haha-skin 主题包（格式 v1）`, '',
      'theme.json      浅色、深色两版 cc-haha 颜色变量，以及背景设置',
      'manifest.json   名称、作者、许可和每个文件的 SHA-256',
      bgName ? `${bgName.padEnd(16)}背景图（已去除拍摄信息）` : '（这个主题没有背景图）', '',
      `许可：${LICENSES[S.license]}`, '',
      '在 cc-haha-skin 主题工坊里选「导出 → 打开主题包」可以继续修改。',
      '装进 cc-haha 需要 cc-haha 原生支持自定义主题（提议中）。',
    ].join('\n');
    return makeZip([{ path: 'manifest.json', data: enc.encode(JSON.stringify(manifest, null, 2)) }, ...files, { path: 'README.txt', data: enc.encode(readme) }]);
  }

  async function downloadZip() {
    const btn = $('#dlZip'); btn.disabled = true;
    try {
      const blob = await buildZip();
      const filename = themeName().replace(/[\\/:*?"<>|·\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') + '.zip';
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('主题包已开始下载。');
    } catch (e) { toast('打包失败：' + e.message); }
    btn.disabled = false;
  }

  async function importZip(file) {
    try {
      if (file.size > 40 * 1024 * 1024) throw new Error('主题包超过 40 MB，已拒绝导入。');
      const files = await readZip(await file.arrayBuffer());
      const tj = files.get('theme.json'); if (!tj) throw new Error('主题包里没有 theme.json，不像是 cc-haha-skin 主题包。');
      let manifest = null;
      if (files.has('manifest.json')) {
        manifest = JSON.parse(new TextDecoder().decode(files.get('manifest.json')));
        for (const f of manifest.files || []) {
          const data = files.get(f.path);
          if (!data) throw new Error(`清单里列出的 ${f.path} 不在包里。`);
          if (data.length !== f.bytes || (await sha256(data)) !== f.sha256) throw new Error(`${f.path} 和清单记录的不一致，主题包可能被改动过。`);
        }
      }
      const theme = JSON.parse(new TextDecoder().decode(tj));
      const i = theme.inputs || {};
      const num = (x, lo, hi, d) => (typeof x === 'number' && isFinite(x) ? HS.clamp(x, lo, hi) : d);
      const next = structuredClone(DEFAULT_STATE);
      Object.assign(next, {
        mode: theme.defaultVariant === 'dark' ? 'dark' : 'light',
        nh: num(i.neutralHue, 0, 360, 80), nc: num(i.neutralChroma, 0, 0.04, 0.01), ah: num(i.accentHue, 0, 360, 38), acc: num(i.accentChroma, 0.02, 0.2, 0.12),
        radius: num(theme.shape && theme.shape.radiusScale, 0.4, 1.6, 1), useImage: false, img: null, tpl: null, cand: 'soft',
      });
      for (const v of ['light', 'dark']) {
        const o = (theme.overrides && theme.overrides[v]) || {};
        for (const [k, h] of Object.entries(o)) if (EDITABLE.includes(k) && HS.parseHex(h)) next.ov[v][k] = HS.hex(HS.parseHex(h));
      }
      const bg = theme.background;
      if (bg && bg.file && files.has(bg.file)) {
        const ext = bg.file.split('.').pop().toLowerCase();
        const type = ext === 'webp' ? 'image/webp' : ext === 'png' ? 'image/png' : 'image/jpeg';
        const img = await imageFromBlob(new Blob([files.get(bg.file)], { type }));
        Object.assign(next, { img: img.key, useImage: true, fx: num(bg.focus && bg.focus.x, 0, 1, 0.5), fy: num(bg.focus && bg.focus.y, 0, 1, 0.5),
          zoom: num(bg.zoom, 1, 2.5, 1), blur: num(bg.blur, 0, 24, 6) });
        const rs = bg.readingSurface;
        next.read = typeof rs === 'number' ? { light: num(rs, 0.5, 1, 0.86), dark: num(rs, 0.5, 1, 0.86) } : { light: num(rs && rs.light, 0.5, 1, 0.86), dark: num(rs && rs.dark, 0.5, 1, 0.86) };
      }
      const allowRemix = !manifest || !manifest.license || manifest.license.id === 'remix';
      if (manifest) {
        next.name = allowRemix ? `${manifest.name}（改）` : manifest.name; next.nameEdited = true;
        next.author = ''; next.license = manifest.license && manifest.license.id in LICENSES ? manifest.license.id : 'remix';
        next.remixOf = manifest.id ? { id: manifest.id, name: manifest.name, author: manifest.author || null } : null;
      }
      S = next; commit();
      toast(allowRemix ? '已打开主题包，可以接着改。' : '已打开。作者没有允许改作：可以预览和自用，请不要再发布改动后的版本。');
    } catch (e) { toast(e instanceof SyntaxError ? '主题包里的 JSON 格式有误。' : e.message); }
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
  $('#resetCand').onclick = () => { const c = candidatesNow().find(c => c.id === S.cand) || candidatesNow()[0]; applyCandidate({ ...c, mode: S.mode }); S.radius = 1; commit(); toast('已恢复到「' + c.label + '」候选。'); };
  $('#resetAll').onclick = () => { S.ov[S.mode] = {}; commit(); };
  $('#tokFilter').oninput = () => renderTokens();

  const openSheet = open => { $('#sheet').hidden = !open; $('#readBadge').setAttribute('aria-expanded', String(open)); if (open) renderChecks(); };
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
  $('#tLicense').onchange = e => { S.license = e.target.value; commit(); };
  $('#dlZip').onclick = downloadZip;
  $('#pickZip').onclick = () => $('#zipFile').click();
  $('#zipFile').onchange = e => { const f = e.target.files[0]; if (f) importZip(f); e.target.value = ''; };

  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { toast('浏览器不允许直接复制，已选中文字，请按 Ctrl+C。'); }
  }
  $('#copyCode').onclick = () => { $('#codeOut').select(); copy($('#codeOut').value, '主题码已复制，发给朋友就能看到同一套配色。'); };
  $('#copyKit').onclick = () => copy($('#kitOut').textContent, '配置已复制。');
  $('#copyJson').onclick = () => copy($('#jsonView').textContent, 'theme.json 已复制。');
  $('#applyCode').onclick = () => {
    try {
      const { inp, overrides } = HS.decodeCode($('#codeIn').value);
      Object.assign(S, { mode: inp.mode, nh: inp.nh, nc: HS.clamp(inp.nc, 0, 0.04), ah: inp.ah, acc: HS.clamp(inp.acc, 0.02, 0.2), radius: HS.clamp(inp.radius || 1, 0.4, 1.6) });
      S.ov = { light: { ...(overrides.light || {}) }, dark: { ...(overrides.dark || {}) } };
      for (const v of ['light', 'dark']) for (const [k, h] of Object.entries(S.ov[v])) if (!EDITABLE.includes(k) || !HS.parseHex(h)) delete S.ov[v][k];
      S.useImage = false; S.img = null; S.tpl = null; S.cand = null;
      commit(); toast('已应用主题码。主题码不含图片，可以再放一张自己的图。');
    } catch (e) { toast(e.message || '主题码读不出来，请检查是否复制完整。'); }
  };

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') openSheet(false);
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
    $('#cc').style.transform = `scale(${s})`;
  }
  new ResizeObserver(fit).observe(stage);
  new ResizeObserver(() => renderFocus()).observe(focus);

  // static activity cells for the review scene
  const heat = $('#heat'), lv = [0, 1, 0, 2, 3, 1, 0, 4, 2, 1, 3, 0, 2, 4, 3, 1, 0, 0, 2, 1, 3, 4, 2, 0, 1, 2];
  for (let i = 0; i < 78; i++) { const c = document.createElement('i'); c.style.background = `var(--cc-heat-${lv[(i * 7) % lv.length]})`; heat.appendChild(c); }

  /* ── boot ────────────────────────────────────────────── */
  (async () => {
    const restored = await loadDraft();
    if (!restored) { useImage(templateImage('dawn'), 'dawn'); }
    hist.stack = [JSON.stringify(S)]; hist.i = 0;
    render(); fit();
    if (restored) $('#saveState').innerHTML = '<span class="ok">●</span> 已恢复上次的草稿';
  })();
})();
