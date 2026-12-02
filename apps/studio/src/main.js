// Paths are those of the built site (npm run site): /studio/src/main.js, /engine/, /shared/.
import * as E from '../../engine/index.js';
import { mountPreview, paintPreview, setScene, wallGeom, W, H, PAD } from '../../shared/preview.js';
import * as D from '../../shared/drafts.js';
import { LANG, langSwitch, pick, t, translatePage } from '../../shared/i18n.js';
import { HSArt } from './art.js';
import { PATTERNS, PATTERN_W, PATTERN_H, paintPattern, patternColors, patternTitle } from './patterns.js';
import { FX_GLYPHS } from '../../shared/fx-glyphs.js';
import { installDockResize } from './workbench.js';
import { buildPrompt } from './prompt.js';
import { createColorPicker } from './picker.js';
import { ORNAMENT_FINISH_OPTIONS, ORNAMENT_COLOR_SWATCHES, ornText, atmosText, studioExtraText, AI_INSPIRATION_CHIPS, AI_ASSET_TYPES, AI_ASSET_PRESETS, buildAssetPrompt, aiAssetUi, aiMcpUi, recommendAiRecipe, aiStudioText, phase8Text, editorialUi, SAFE_CSS_RECIPES, SAFE_CSS_VARS } from './craft-ui.js';
import { emailAuthHeaders } from '../../assets/firebase-client.js';
import { createThemeToggle } from '../../shared/theme-toggle.js';
import { renderThemePoster } from '../../shared/poster.js';
import { copyToClipboard } from '../../shared/clipboard.js';
import { mountMcpPromptBuilder } from '../../shared/mcp-prompt-builder.js';
import { collectLiveResourceKeys, pruneResourceMaps, stableResourceKey, usedAssetsOf } from './resource-lifecycle.js';

/** The site is running on this computer, so its links only open here. */
const LOCAL_SITE = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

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
  const stageNoteText = pick('示意界面，颜色对应 cc-haha 0.7.3–0.9.3 的 61 个颜色变量，背景透出的程度、动效和挂件的位置和 cc-haha 里一致。图片只在你的浏览器里处理，不会上传。', "A mock of the interface: its colours are cc-haha 0.7.3–0.9.3's 61 colour variables, and the picture, effects and stickers show exactly as in cc-haha. Pictures are processed in your browser only and never uploaded.");
  if ($('#stageNote')) {
    $('#stageNote').textContent = stageNoteText;
    $('#stageNote').title = stageNoteText;
  }
  const stageInfoBtn = $('#stageInfoBtn');
  if (stageInfoBtn) {
    const infoLab = editorialUi.stageInfoLabel();
    stageInfoBtn.title = infoLab;
    stageInfoBtn.setAttribute('aria-label', infoLab);
    stageInfoBtn.onclick = () => {
      const wrap = $('#stageNoteWrap');
      if (!wrap) return;
      const expanded = wrap.classList.toggle('is-expanded');
      stageInfoBtn.setAttribute('aria-expanded', String(expanded));
    };
  }
  $$('.ptabs button').forEach(b => {
    if (!b.querySelector('.step-dot')) {
      const dot = document.createElement('span');
      dot.className = 'step-dot';
      dot.setAttribute('aria-hidden', 'true');
      b.appendChild(dot);
    }
  });
  $('#langSwitch')?.insertAdjacentHTML('afterbegin', langSwitch('navlink'));
  $('#langSwitch')?.after(createThemeToggle('iconbtn studio-theme-toggle'));
  if ($('#artGuideLink')) $('#artGuideLink').textContent = ' ' + studioExtraText.artGuideLink();
  const GUIDE_KEY = 'cc-haha-skin-studio-guide-v1';
  const guideBox = $('#studioGuide');
  if (guideBox) {
    let dismissed = false;
    try { dismissed = localStorage.getItem(GUIDE_KEY) === '1'; } catch { /* ignore */ }
    if (!dismissed) {
      const inlineText = studioExtraText.guideInline();
      const dismissLabel = studioExtraText.guideDismissLabel();
      guideBox.innerHTML = `<span class="sg-pill">${studioExtraText.guidePill()}</span>`
        + `<span class="sg-inline" title="${inlineText}">${inlineText}</span>`
        + `<button type="button" class="sg-close" id="guideDismiss" title="${dismissLabel}" aria-label="${dismissLabel}"><svg fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><use href="#i-x"/></svg></button>`;
      guideBox.hidden = false;
      $('#guideDismiss').onclick = () => {
        guideBox.hidden = true;
        try { localStorage.setItem(GUIDE_KEY, '1'); } catch { /* ignore */ }
      };
    }
  }
  const scBtn = $('#shortcutsBtn'), scSheet = $('#shortcutsSheet');
  const openShortcuts = open => {
    if (!scSheet || !scBtn) return;
    scSheet.hidden = !open;
    scBtn.setAttribute('aria-expanded', String(open));
  };
  if (scBtn && scSheet) {
    scBtn.title = studioExtraText.shortcutsTitle();
    scBtn.setAttribute('aria-label', studioExtraText.shortcutsTitle());
    scSheet.setAttribute('aria-label', studioExtraText.shortcutsTitle());
    scSheet.innerHTML = `<h3>${studioExtraText.shortcutsTitle()}<button class="iconbtn" id="shortcutsClose" type="button" aria-label="${studioExtraText.shortcutsClose()}"><svg fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><use href="#i-x"/></svg></button></h3>`
      + `<ul class="sc-list">${studioExtraText.shortcutsItems().map(([k, desc]) => `<li><kbd>${k}</kbd><span>${desc}</span></li>`).join('')}</ul>`;
    scBtn.onclick = () => {
      const next = scSheet.hidden;
      if (next) { openSheet(false); openDrafts(false); openPrompt(false); }
      openShortcuts(next);
    };
    $('#shortcutsClose').onclick = () => openShortcuts(false);
  }
  const K = 8;
  const REGIONS = { side: { x0: 0, x1: 27, y0: 5, y1: 95 }, tabs: { x0: 27, x1: 100, y0: 1, y1: 5 }, chat: { x0: 43, x1: 133, y0: 7, y1: 80 }, home: { x0: 56, x1: 119, y0: 31, y1: 52 } };
  const LICENSES = Object.fromEntries(Object.entries(E.LICENSES).map(([id, l]) => [id, t(l.label)]));
  const PLAIN_HUES = [25, 60, 150, 196, 250, 300];
  // These built-in starters remain available when catalog.json cannot be loaded.
  const officialTemplates = new Map([
    { id: 'vermilion', label: t('朱砂纸阁') },
    { id: 'skyport', label: t('云海星港') },
    { id: 'astral', label: t('星穹书房') }, { id: 'sakura', label: t('樱庭画室') },
    { id: 'tactical', label: t('战术终端') }, { id: 'celadon', label: t('青瓷仙舟') }, { id: 'neonstreet', label: t('霓虹电玩街') },
    { id: 'rooftop', label: t('碧空天台') }, { id: 'flowerfield', label: t('苍蓝花海') },
    { id: 'dawn', label: t('晨山') }, { id: 'harbor', label: t('夜港') }, { id: 'ink', label: t('纸本') },
    { id: 'moss', label: t('苔原') }, { id: 'aurora', label: t('极光') }, { id: 'stardust', label: t('星河') }, { id: 'sunset', label: t('落日') },
    { id: 'press', label: 'Letterpress', officialPlain: { mode: 'light', nh: 78, nc: 0.012, ah: 28, acc: 0.095 } },
    { id: 'slate', label: 'Slate Focus', officialPlain: { mode: 'dark', nh: 245, nc: 0.01, ah: 176, acc: 0.09 } },
    { id: 'alpinelodge', label: pick('雪岭暖屋', 'Alpine Hearth') },
    { id: 'bamboo', label: pick('烟雨竹林', 'Misty Bamboo') },
    { id: 'forge', label: pick('曜石锻炉', 'Obsidian Forge') },
    { id: 'kyotorain', label: pick('雨夜古巷', 'Rainy Lantern Alley') },
    { id: 'meadow', label: pick('晴空原野', 'Meadow Breeze') },
    { id: 'orbit', label: pick('近地轨道', 'Orbital Blue') },
    { id: 'rainydesk', label: pick('雨窗书桌', 'Rainy Desk') },
    { id: 'gruv', label: pick('复古暖木', 'Warm Gruv'), officialPlain: { mode: 'dark', nh: 72, nc: 0.014, ah: 68, acc: 0.125 } },
    { id: 'midnight', label: pick('午夜霓虹', 'Tokyo Midnight'), officialPlain: { mode: 'dark', nh: 262, nc: 0.022, ah: 256, acc: 0.135 } },
    { id: 'mocha', label: pick('摩卡奶油', 'Mocha Pastel'), officialPlain: { mode: 'dark', nh: 282, nc: 0.018, ah: 295, acc: 0.105 } },
    { id: 'nordic', label: pick('北欧霜蓝', 'Nordic Frost'), officialPlain: { mode: 'dark', nh: 248, nc: 0.018, ah: 218, acc: 0.095 } },
    { id: 'obsidian', label: pick('黑曜终端', 'Obsidian Terminal'), officialPlain: { mode: 'dark', nh: 156, nc: 0.008, ah: 150, acc: 0.135 } },
  ].map(tpl => [tpl.id, tpl]));
  const plainTemplate = { id: 'plain', label: t('纯色'), plain: { mode: 'light', nh: 200, nc: 0.012, ah: 196, acc: 0.095 } };
  const isPictureTemplate = id => officialTemplates.has(id) && !officialTemplates.get(id).officialPlain;
  /** The official themes' own pictures (scripts/art/paint.py), loaded once at start; see preloadTemplates. */
  const TPL_PICS = new Map();
  /** The official themes' decorations (from the catalog), with their pictures in ASSETS. */
  const TPL_DECOR = new Map();
  /** Sticker and pet pictures: key -> { key, data: Uint8Array, ext, url, w, h }. Keys starting user: are kept in drafts. */
  const ASSETS = new Map();
  const DEFAULT_STATE = {
    tpl: 'dawn', img: null, useImage: true, mode: 'light', nh: 80, nc: 0.01, ah: 38, acc: 0.12, cand: 'soft',
    read: { light: 0.86, dark: 0.86 }, lift: { light: {}, dark: {} }, blur: 6, radius: 1, fx: 0.5, fy: 0.5, zoom: 1, ov: { light: {}, dark: {} },
    name: '', nameEdited: false, author: '', license: 'remix', remixOf: null, version: '1.0.0',
    // What the manager adds on cc-haha beyond colours and a picture (engine: style.ts, decor.ts).
    style: { bubble: 'plain', glow: 0, accentActive: false, details: false, syntax: false, terminal: false },
    // presentation is optional: absent means the selected profile's recipe.
    // Raw CSS is saved separately, and only the explicit Apply action commits it.
    cssDraft: '',
    customFrame: false,
    frameAsset: null,
    frameSlice: [24, 24, 24, 24],
    effects: { particles: null, second: null, wind: null, motion: { drift: 0, parallax: 0 } },
    stickers: [],   // { asset, anchor, layer, size, x, y, opacity, where, flip }; asset is a key of ASSETS
    pet: null,      // { asset, name, description }
  };
  const PLAIN_STYLE = DEFAULT_STATE.style;

  let S = structuredClone(DEFAULT_STATE);
  const view = { scene: 'chat', tab: 'basic', kit: 'vscode', focus: false, pickPreview: true, stageMat: 'auto' };
  let lastCheckFails = 0;
  const IMGS = new Map();          // key -> {key,url,thumb,w,h,el,clusters,cands}
  const TPL_CANVAS = new Map();
  const hist = { stack: [], i: -1 };
  let sample = { key: null };
  let tokCache = { key: null };
  const cc = mountPreview($('#stageInner'), { scene: view.scene, label: t('预览：套上当前主题的 cc-haha 界面示意图') });
  cc.id = 'cc';
  let dbOk = false;
  let draft = { id: null, createdAt: null };   // the draft being edited

  function pickFromWall() {
    return new Promise(resolve => {
      const s = sampleWall();
      if (!s) { resolve(null); return; }
      const stageEl = $('#stage');
      stageEl.dataset.wallSampling = 'true';
      toast(t('点击预览里的背景图取色，按 Esc 取消。'));
      const done = hex => {
        delete stageEl.dataset.wallSampling;
        document.removeEventListener('pointerdown', onDown, true);
        document.removeEventListener('keydown', onKey, true);
        resolve(hex);
      };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } };
      const onDown = e => {
        e.preventDefault(); e.stopPropagation();
        if (!cc.contains(e.target)) { done(null); return; }
        const r = cc.getBoundingClientRect();
        const x = HS.clamp((e.clientX - r.left) / r.width, 0, 1) * W;
        const y = HS.clamp((e.clientY - r.top) / r.height, 0, 1) * H;
        const sx = HS.clamp(Math.round(s.off + x / K), 0, s.w - 1);
        const sy = HS.clamp(Math.round(s.off + y / K), 0, Math.round((H + 2 * PAD) / K) - 1);
        const i = (sy * s.w + sx) * 4;
        done(HS.hex([s.d[i] / 255, s.d[i + 1] / 255, s.d[i + 2] / 255]));
      };
      document.addEventListener('pointerdown', onDown, true);
      document.addEventListener('keydown', onKey, true);
    });
  }
  const picker = createColorPicker({
    getContext: () => {
      const img = currentImg();
      const T = tokens()[S.mode];
      return {
        imageColors: img ? img.clusters.map(c => ({ hex: c.hex, tip: c.hex })) : [],
        roleColors: E.PALETTE_ROLES.map(r => ({ hex: T[r.primary], tip: t(r.label) })),
        accentHex: T.ac,
        hasWall: Boolean(img),
      };
    },
    pickFromWall,
  });
  function openRolePicker(roleId, anchor) {
    const role = E.getPaletteRole(roleId);
    const curHex = tokens()[S.mode][role.primary];
    picker.open({
      anchor,
      title: `${t(role.label)} (--cc-${role.primary})`,
      hex: curHex,
      onPreview: hex => {
        S.ov = E.applyRole(inputs(), S.mode, S.ov, roleId, hex);
        tokCache.key = null;
        render();
      },
      onCommit: hex => {
        S.ov = E.applyRole(inputs(), S.mode, S.ov, roleId, hex);
        tokCache.key = null;
        commit();
      },
    });
  }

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

  /* ── images (lazy-loaded per template on demand) ─────── */
  const TPL_PIC_LOADING = new Map();
  const TPL_DECOR_LOADING = new Map();

  /** Load lightweight catalog metadata on boot; template pictures, stickers and pets load lazily on demand. */
  async function preloadTemplates() {
    await preloadDecor();
  }
  /** Load official theme metadata from catalog.json without fetching any sticker/pet/background binaries up front. */
  async function preloadDecor() {
    let catalog;
    try { const res = await fetch('../data/catalog.json'); if (!res.ok) return; catalog = await res.json(); } catch { return; }
    const eligible = catalog.themes.filter(e => e.kind === 'official' && e.license?.id === 'cc0');
    const available = new Set(eligible.map(e => e.id.slice('official-'.length)));
    for (const id of officialTemplates.keys()) {
      if (!available.has(id)) officialTemplates.delete(id);
    }
    for (const e of eligible) {
      const id = e.id.slice('official-'.length);
      officialTemplates.set(id, {
        id, label: (LANG === 'en' && e.en?.name) || e.name,
        ...(!e.picture ? { officialPlain: { ...e.inputs, mode: e.defaultVariant } } : {}),
      });
      const stickers = (e.stickers || []).map((st, i) => ({
        asset: `tpl:${id}:sticker-${i + 1}`,
        url: st.url,
        anchor: st.anchor, layer: st.layer, size: st.size, x: st.x, y: st.y, opacity: st.opacity, where: st.where, flip: st.flip,
      }));
      const prepLayer = (layer, slot) => {
        if (!layer) return null;
        if (layer.kind === 'custom' && layer.spriteUrl) {
          const { sprite: _s, spriteUrl, ...rest } = layer;
          return { ...rest, asset: `tpl:${id}:particle-${slot}`, url: spriteUrl };
        }
        return { ...layer };
      };
      const fxPrimary = prepLayer(e.effects?.particles, 1);
      const fxSecond = prepLayer(e.effects?.second, 2);
      const hasCustomFx = Boolean(fxPrimary?.url || fxSecond?.url);
      TPL_DECOR.set(id, {
        style: e.style ? { ...PLAIN_STYLE, ...e.style } : { ...PLAIN_STYLE },
        ...(e.presentation ? { presentation: E.parsePresentation(e.presentation) } : {}),
        effects: {
          particles: fxPrimary,
          second: fxSecond,
          wind: e.effects?.wind ? { ...e.effects.wind } : null,
          motion: e.effects?.motion ? { ...e.effects.motion } : { drift: 0, parallax: 0 },
        },
        stickers,
        pet: e.pet ? { asset: `tpl:${id}:pet`, url: e.pet.url, name: e.pet.name, description: e.pet.description || '' } : null,
        name: (LANG === 'en' && e.en?.name) || e.name,
        pictureUrl: e.picture?.url || null,
        assetsLoaded: !stickers.length && !e.pet && !hasCustomFx,
      });
    }
    $('#tpls').replaceChildren();
  }
  /** Fetch and decode a single official template's background image on demand. */
  async function ensureTemplatePic(id) {
    if (!isPictureTemplate(id)) return null;
    if (TPL_PICS.has(id)) return TPL_PICS.get(id);
    if (TPL_PIC_LOADING.has(id)) return TPL_PIC_LOADING.get(id);
    const pending = (async () => {
      let url = null;
      try {
        const picUrl = TPL_DECOR.get(id)?.pictureUrl ? '../' + TPL_DECOR.get(id).pictureUrl : `../media/official-${id}/background.webp`;
        const res = await fetch(picUrl);
        if (!res.ok) return null;
        const bytes = new Uint8Array(await res.arrayBuffer());
        url = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
        const el = await loadEl(url);
        const pic = { el, bytes };
        TPL_PICS.set(id, pic);
        return pic;
      } catch {
        if (url) URL.revokeObjectURL(url);
        return null; /* the drawn stand-in will do */
      } finally {
        TPL_PIC_LOADING.delete(id);
      }
    })();
    TPL_PIC_LOADING.set(id, pending);
    return pending;
  }
  /** Fetch a single official template's sticker and pet binaries into ASSETS on demand. */
  async function ensureTemplateDecorAssets(id) {
    const d = TPL_DECOR.get(id);
    if (!d || d.assetsLoaded) return d || null;
    if (TPL_DECOR_LOADING.has(id)) return TPL_DECOR_LOADING.get(id);
    const pending = (async () => {
      const fetchAsset = async (key, url) => {
        if (ASSETS.has(key)) return ASSETS.get(key);
        try {
          const res = await fetch('../' + url); if (!res.ok) return null;
          const data = new Uint8Array(await res.arrayBuffer());
          return await addAsset(key, data, url.endsWith('.webp') ? 'webp' : 'png');
        } catch { return null; }
      };
      const loadedStickers = [];
      for (const st of d.stickers) {
        const a = st.url ? await fetchAsset(st.asset, st.url) : ASSETS.get(st.asset);
        if (a) {
          const { url: _u, ...clean } = st;
          loadedStickers.push({ ...clean, asset: a.key });
        }
      }
      d.stickers = loadedStickers;
      if (d.pet) {
        const petAsset = d.pet.url ? await fetchAsset(d.pet.asset, d.pet.url) : ASSETS.get(d.pet.asset);
        if (petAsset) {
          const { url: _u, ...cleanPet } = d.pet;
          d.pet = { ...cleanPet, asset: petAsset.key };
        } else {
          d.pet = null;
        }
      }
      for (const k of ['particles', 'second']) {
        const layer = d.effects?.[k];
        if (layer?.kind === 'custom' && layer.url) {
          const spAsset = await fetchAsset(layer.asset, layer.url);
          if (spAsset) {
            const { url: _u, ...cleanLayer } = layer;
            d.effects[k] = { ...cleanLayer, asset: spAsset.key };
          } else {
            d.effects[k] = null;
          }
        }
      }
      d.assetsLoaded = true;
      TPL_DECOR_LOADING.delete(id);
      return d;
    })();
    TPL_DECOR_LOADING.set(id, pending);
    return pending;
  }
  /** Load a template's background + decor assets on demand, then return its cached image object. */
  async function ensureTemplate(id) {
    await Promise.all([ensureTemplatePic(id), ensureTemplateDecorAssets(id)]);
    return templateImage(id);
  }
  /** Keep a sticker or pet picture (already checked and redrawn) under `key`. */
  async function addAsset(key, data, ext) {
    if (ASSETS.has(key)) return ASSETS.get(key);
    const blob = new Blob([data], { type: ext === 'webp' ? 'image/webp' : 'image/png' });
    const url = URL.createObjectURL(blob);
    let el;
    try { el = await loadEl(url); }
    catch (e) { URL.revokeObjectURL(url); throw e; }
    const a = { key, data, ext, url, blob, w: el.naturalWidth, h: el.naturalHeight };
    ASSETS.set(key, a);
    return a;
  }
  /** Apply a template's decorations (the official theme's own), or clear them for the plain template. */
  function applyDecor(id) {
    const d = TPL_DECOR.get(id);
    delete S.presentation; S.cssDraft = ''; S.customFrame = false; S.frameAsset = null; S.frameSlice = [...E.DEFAULT_FRAME_SLICE];
    if (!d) { S.effects = { particles: null, second: null, wind: null, motion: { drift: 0, parallax: 0 } }; S.stickers = []; S.pet = null; return; }
    S.style = { ...d.style }; S.effects = structuredClone(d.effects); S.stickers = structuredClone(d.stickers); S.pet = d.pet ? { ...d.pet } : null;
    if (d.presentation) { S.presentation = structuredClone(d.presentation); S.cssDraft = S.presentation.css; }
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
  async function decodeImageBlob(blob, fallbackMessage) {
    try {
      const bmp = await createImageBitmap(blob);
      return { src: bmp, cleanup: () => bmp.close?.() };
    } catch {
      const tempUrl = URL.createObjectURL(blob);
      try {
        const el = await loadEl(tempUrl);
        return { src: el, cleanup: () => URL.revokeObjectURL(tempUrl) };
      } catch {
        URL.revokeObjectURL(tempUrl);
        throw new Error(fallbackMessage);
      }
    }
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
    const rawBytes = new Uint8Array(await blob.arrayBuffer());
    const rawMimeOk = /^image\/(webp|png|jpeg)$/.test(blob.type);
    const rawKey = keepBytes && rawMimeOk ? stableResourceKey(await sha256(rawBytes)) : null;
    if (rawKey && IMGS.has(rawKey)) return IMGS.get(rawKey);
    const { src, cleanup } = await decodeImageBlob(blob, t('浏览器打不开这张图（比如 HEIC 格式）。请先存成 JPG 或 PNG 再试。'));
    let sw, sh, s, c;
    try {
      sw = src.width || src.naturalWidth; sh = src.height || src.naturalHeight;
      if (sw < 200 || sh < 120) throw new Error(t('图片太小了，至少需要 200×120 像素。'));
      s = Math.min(1, 2400 / Math.max(sw, sh));
      c = document.createElement('canvas'); c.width = Math.round(sw * s); c.height = Math.round(sh * s);
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    } finally {
      cleanup();
    }
    const same = keepBytes && s === 1 && rawMimeOk;
    const url = same ? await blobToDataURL(blob) : encodeCanvas(c);
    const finalBytes = same ? rawBytes : bytesFromDataURL(url);
    const key = same && rawKey ? rawKey : stableResourceKey(await sha256(finalBytes));
    if (IMGS.has(key)) {
      c.width = 0; c.height = 0;
      return IMGS.get(key);
    }
    const mime = url.startsWith('data:image/webp') ? 'image/webp' : url.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
    const clusters = analyze(c, c.width, c.height);
    const img = { key, w: c.width, h: c.height, el: c, url, blob: same ? blob : new Blob([finalBytes], { type: mime }), thumb: thumbOf(c, c.width, c.height), clusters, cands: HS.candidatesFrom(clusters) };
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
    if (tplId) applyDecor(tplId);
    applyCandidate(img.cands[0]);
    if (!S.nameEdited) S.name = '';
  }
  async function takeFile(file) {
    try {
      const img = await imageFromBlob(file);
      useImage(img, null); setBgSource('upload'); commit();
      toast(t('已换图，并按图片配好了 3 套颜色。照片里的拍摄信息已去除。'));
    } catch (e) { toast(e.message); }
  }
  function candidatesNow() {
    const img = currentImg();
    if (img) return img.cands;
    const plain = plainTemplate.plain;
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
      if (S.style.syntax) list.push(...E.checkSyntax(E.syntaxColors(T, v), T).map(r => ({ label: r.label, ratio: r.ratio, min: r.min, pass: r.pass })));
      return { v, list };
    });
  }

  /* ── history ─────────────────────────────────────────── */
  let draftOpenSeq = 0;
  function commit() {
    const snap = JSON.stringify(S);
    if (hist.stack[hist.i] !== snap) {
      draftOpenSeq++;
      const trimmed = hist.i < hist.stack.length - 1;
      hist.stack = hist.stack.slice(0, hist.i + 1); hist.stack.push(snap);
      let shifted = false;
      if (hist.stack.length > 120) { hist.stack.shift(); shifted = true; }
      hist.i = hist.stack.length - 1;
      if (trimmed || shifted) pruneUnusedResources();
      scheduleSave();
    }
    render();
  }
  function undo() { if (hist.i > 0) { draftOpenSeq++; hist.i--; S = JSON.parse(hist.stack[hist.i]); syncBgSourceFromState(); render(); scheduleSave(); toast(t('已撤销')); } }
  function redo() { if (hist.i < hist.stack.length - 1) { draftOpenSeq++; hist.i++; S = JSON.parse(hist.stack[hist.i]); syncBgSourceFromState(); render(); scheduleSave(); toast(t('已重做')); } }

  /* ── drafts (IndexedDB, this browser only: shared/drafts.js) ── */
  const STATE_NUMBERS = ['nh', 'nc', 'ah', 'acc', 'blur', 'radius', 'fx', 'fy', 'zoom'];
  let saving = Promise.resolve();
  function setSaveState(html) { $('#saveState').innerHTML = html; }
  function scheduleSave() { setSaveState(t('正在保存草稿…')); clearTimeout(scheduleSave.t); scheduleSave.t = setTimeout(() => { saveDraft(); }, 600); }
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
    // Stickers and the pet the person added themselves; the official ones load again from the site.
    const assets = {};
    for (const key of usedAssets()) if (key.startsWith('user:') && ASSETS.has(key)) assets[key] = ASSETS.get(key).blob;
    await D.putDraft({ id: draft.id, name: themeName(), createdAt: draft.createdAt || now, updatedAt: now, state: structuredClone(S), picture, assets, thumb: S.useImage ? thumb : null, swatch: [T.bg, T.s1, T.ac, T.t1] });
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
      if (isPictureTemplate(id)) await ensureTemplate(id); else { st.img = null; st.useImage = false; }
    }
    const tplDecorIds = new Set();
    if (st.tpl && officialTemplates.has(st.tpl)) tplDecorIds.add(st.tpl);
    const collectTplDecor = asset => {
      if (typeof asset !== 'string') return;
      const m = /^tpl:([^:]+):/.exec(asset);
      if (m && officialTemplates.has(m[1])) tplDecorIds.add(m[1]);
    };
    for (const s of (Array.isArray(st.stickers) ? st.stickers : [])) collectTplDecor(s?.asset);
    collectTplDecor(st.pet?.asset);
    collectTplDecor(st.effects?.particles?.asset);
    collectTplDecor(st.effects?.second?.asset);
    if (tplDecorIds.size) await Promise.all([...tplDecorIds].map(id => ensureTemplateDecorAssets(id)));
    st.style = { ...PLAIN_STYLE, ...(st.style && typeof st.style === 'object' ? st.style : {}) };
    if (st.presentation && typeof st.presentation === 'object' && !Array.isArray(st.presentation)) {
      st.presentation = E.parsePresentation(st.presentation);
      // An interrupted or old draft may contain unchecked CSS. Keep its text,
      // but never promote it to the committed theme during a read.
      const appliedCss = st.presentation.css;
      if (!E.parseComponentCss(appliedCss).ok) st.presentation.css = '';
      st.cssDraft = typeof rec.state?.cssDraft === 'string' ? rec.state.cssDraft : appliedCss;
    } else {
      delete st.presentation;
      st.cssDraft = typeof rec.state?.cssDraft === 'string' ? rec.state.cssDraft : '';
    }
    // Pictures kept with the draft come back first so stickers, pets and custom particles can resolve them.
    for (const [key, blob] of Object.entries(rec.assets || {})) {
      if (ASSETS.has(key) || !(blob instanceof Blob)) continue;
      try { const data = new Uint8Array(await blob.arrayBuffer()); await addAsset(key, data, blob.type === 'image/webp' ? 'webp' : 'png'); } catch { /* dropped below */ }
    }
    const parseDraftParticles = (raw, slot) => {
      if (raw?.kind === 'custom') {
        const asset = typeof raw.asset === 'string' && ASSETS.has(raw.asset) ? raw.asset : null;
        const p = E.parseParticles({ ...raw, sprite: E.particleSpriteFileName(slot, 'png') });
        if (!p) return null;
        const { sprite: _s, ...rest } = p;
        return { ...rest, asset };
      }
      return E.parseParticles(raw);
    };
    const parsedP = parseDraftParticles(st.effects?.particles, 1);
    const parsedS2 = parseDraftParticles(st.effects?.second, 2);
    st.effects = {
      particles: parsedP,
      second: parsedP && parsedS2 && (parsedS2.kind !== parsedP.kind || parsedS2.kind === 'custom') ? parsedS2 : null,
      wind: parsedP ? E.parseWind(st.effects?.wind) : null,
      motion: { drift: num01(st.effects?.motion?.drift), parallax: num01(st.effects?.motion?.parallax) },
    };
    st.stickers = (Array.isArray(st.stickers) ? st.stickers : []).filter(x => x && ASSETS.has(x.asset)).slice(0, E.STICKER_LIMITS.count);
    st.pet = st.pet && ASSETS.has(st.pet.asset) ? { asset: st.pet.asset, name: String(st.pet.name || ''), description: String(st.pet.description || '') } : null;
    st.frameAsset = typeof st.frameAsset === 'string' && ASSETS.has(st.frameAsset) ? st.frameAsset : null;
    st.frameSlice = Array.isArray(st.frameSlice) && st.frameSlice.length === 4
      ? st.frameSlice.map(v => Math.round(HS.clamp(Number(v) || 24, E.FRAME_SLICE_LIMITS.min, E.FRAME_SLICE_LIMITS.max)))
      : [...E.DEFAULT_FRAME_SLICE];
    st.customFrame = Boolean(st.customFrame || (st.presentation?.frame === 'custom' && st.frameAsset));
    return st;
  }
  const num01 = x => (typeof x === 'number' && isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
  function usedAssets() { return usedAssetsOf(S); }
  function releaseUserImage(img, key) {
    if (sample.key && sample.key.startsWith(key + '|')) sample.key = null;
    if (!img) return;
    if (typeof img.url === 'string' && img.url.startsWith('blob:')) URL.revokeObjectURL(img.url);
    if (img.el && img.el.tagName === 'CANVAS') { img.el.width = 0; img.el.height = 0; }
    img.el = null; img.url = null; img.thumb = null; img.small = null; img.blob = null;
  }
  function releaseUserAsset(asset) {
    if (!asset) return;
    if (typeof asset.url === 'string' && asset.url.startsWith('blob:')) URL.revokeObjectURL(asset.url);
    asset.url = null; asset.blob = null; asset.data = null;
  }
  function pruneUnusedResources() {
    const { liveImgs, liveAssets } = collectLiveResourceKeys({ state: S, historyStack: hist.stack, aiSessionHistory });
    return pruneResourceMaps({
      imgs: IMGS,
      assets: ASSETS,
      liveImgs,
      liveAssets,
      onReleaseImg: releaseUserImage,
      onReleaseAsset: releaseUserAsset,
    });
  }
  window.__ccHahaStudioCacheStats = () => ({
    imgs: IMGS.size,
    userImgs: [...IMGS.keys()].filter(k => k.startsWith('user:')),
    tplPics: TPL_PICS.size,
    tplCanvases: TPL_CANVAS.size,
    assets: ASSETS.size,
    userAssets: [...ASSETS.keys()].filter(k => k.startsWith('user:')),
    histLen: hist.stack.length,
    histIndex: hist.i,
    aiHistoryLen: aiSessionHistory.length,
    currentImg: S.img,
    draftId: draft.id,
  });
  function showDraftInUrl() {
    const url = new URL(location.href);
    url.search = draft.id ? '?draft=' + encodeURIComponent(draft.id) : ''; url.hash = '';
    history.replaceState(null, '', url);
  }
  function resetHistory() { hist.stack = [JSON.stringify(S)]; hist.i = 0; tokCache.key = null; sample.key = null; swKey = null; pruneUnusedResources(); }
  /** Make `state` a new draft and switch to it. The draft being edited stays saved. */
  async function startDraft(state) {
    const seq = ++draftOpenSeq;
    if (draft.id) await saveDraft(); else await saving;
    if (seq !== draftOpenSeq) return;
    S = state;
    draft = { id: D.newDraftId(), createdAt: new Date().toISOString() };
    resetHistory(); showDraftInUrl(); syncBgSourceFromState(); render();
    await saveDraft();
  }
  async function openDraft(id) {
    if (!dbOk) return false;
    const seq = ++draftOpenSeq;
    if (draft.id) await saveDraft(); else await saving;
    if (seq !== draftOpenSeq) return false;
    const rec = await D.getDraft(id);
    if (seq !== draftOpenSeq) return false;
    const st = rec && await stateFromRecord(rec);
    if (seq !== draftOpenSeq) { pruneUnusedResources(); return false; }
    if (!st) { pruneUnusedResources(); return false; }
    S = st; draft = { id: rec.id, createdAt: rec.createdAt };
    resetHistory(); showDraftInUrl(); syncBgSourceFromState(); render();
    setSaveState('<span class="ok">●</span> ' + t('已打开草稿，改动会自动保存'));
    return true;
  }
  function stateFromImage(img, tplId) {
    const previous = S;
    try { S = structuredClone(DEFAULT_STATE); useImage(img, tplId); return S; }
    finally { S = previous; }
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
      const th = document.createElement('span');
      th.className = 'th';
      if (typeof d.thumb === 'string' && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d.thumb)) {
        th.style.backgroundImage = `url("${d.thumb}")`;
      } else {
        for (const c of (Array.isArray(d.swatch) ? d.swatch : [])) {
          const sw = document.createElement('i');
          if (typeof c === 'string') sw.style.background = c;
          th.appendChild(sw);
        }
      }
      const nm = document.createElement('span');
      nm.className = 'nm';
      const titleEl = document.createElement('b');
      titleEl.textContent = d.name || t('未命名');
      const timeEl = document.createElement('small');
      timeEl.textContent = ago(d.updatedAt);
      nm.append(titleEl, timeEl);
      const acts = document.createElement('span');
      acts.className = 'acts';
      if (d.id !== draft.id) {
        const open = document.createElement('button');
        open.className = 'open';
        open.textContent = t('打开');
        open.onclick = async () => {
          const p = openDraft(d.id);
          const seq = draftOpenSeq;
          if (await p) { openDrafts(false); toast(t('已打开「{name}」。', { name: d.name || t('未命名') })); }
          else if (seq === draftOpenSeq) toast(t('这份草稿读不出来了。'));
        };
        acts.appendChild(open);
      }
      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = t('删除');
      del.onclick = async () => {
        if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = t('确认删除'); setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = t('删除'); } }, 4000); return; }
        if (d.id === draft.id) await saveDraft();
        await D.deleteDraft(d.id);
        if (d.id === draft.id) {
          draftOpenSeq++;
          draft = { id: null, createdAt: null }; clearTimeout(scheduleSave.t);
          const rest = await D.listDrafts();
          if (!(rest.length && await openDraft(rest[0].id))) await startDraft(stateFromImage(await ensureTemplate('dawn'), 'dawn'));
        }
        toast(t('已删除「{name}」。', { name: d.name || t('未命名') }));
        renderDraftList(); refreshDraftCount();
      };
      acts.appendChild(del);
      li.append(th, nm, acts);
      ul.appendChild(li);
    }
  }
  function openDrafts(open) {
    $('#draftsSheet').hidden = !open; $('#draftsBtn').setAttribute('aria-expanded', String(open));
    if (open) { openSheet(false); openPrompt(false); openShortcuts(false); renderDraftList(); $('#newDraft').focus(); }
  }

  /* ── rendering ───────────────────────────────────────── */
  const liveFrameAsset = () => (S.frameAsset && ASSETS.has(S.frameAsset) ? ASSETS.get(S.frameAsset) : null);
  function resolvedPresentation() {
    if (!S.presentation && !S.customFrame) return undefined;
    const base = S.presentation ? E.parsePresentation(S.presentation) : E.presentationForProfile(S.style.profile);
    if (S.customFrame) {
      const a = liveFrameAsset();
      if (a) return E.parsePresentation({ ...base, frame: 'custom', frameImage: `frame.${a.ext}`, frameSlice: S.frameSlice });
      return E.parsePresentation({ ...base, frame: 'none' });
    }
    return base;
  }
  let hoverFxKind = null;
  let comparingOriginal = false;
  let dualView = false;
  let showSafeZones = false;
  let ccTwin = null;
  let safeOverlay = null;
  const origStudioCache = { light: null, dark: null };
  const studioOrigTokens = v => (origStudioCache[v] ??= HS.generate({ mode: v, nh: 250, nc: 0.004, ah: 24, acc: 0.11, boost: 0 }, v));
  function previewEffectsNow() {
    const base = effectsNow(true);
    if (!hoverFxKind || !E.PARTICLE_DEFAULTS[hoverFxKind]) return base;
    const d = E.PARTICLE_DEFAULTS[hoverFxKind];
    return {
      particles: { kind: hoverFxKind, density: Math.min(1, d.density + 0.14), speed: d.speed, size: d.size, opacity: Math.min(1, d.opacity + 0.1), color: null, where: 'always' },
      ...(base.wind ? { wind: base.wind } : {}),
      motion: base.motion,
    };
  }
  function paintOne(target, variant, T) {
    if (comparingOriginal) {
      paintPreview(target, studioOrigTokens(variant), {
        wall: null, radius: 1, order: HS.TOKEN_ORDER, presentation: null, frameImageUrl: null, variant,
        style: null, syntax: null, effects: null, stickers: [],
      });
      setScene(target, view.scene);
      return;
    }
    const img = currentImg();
    const pres = resolvedPresentation();
    paintPreview(target, T, {
      wall: img ? { url: ensureUrl(img), w: img.w, h: img.h, fx: S.fx, fy: S.fy, zoom: S.zoom, blur: S.blur, alphas: alphas(variant) } : null,
      radius: S.radius, order: HS.TOKEN_ORDER, presentation: pres, frameImageUrl: pres?.frame === 'custom' ? liveFrameAsset()?.url || null : null, variant,
      style: S.style, syntax: S.style.syntax ? E.syntaxColors(T, variant) : null,
      effects: target === cc ? previewEffectsNow() : effectsNow(true),
      stickers: S.stickers.filter(x => ASSETS.has(x.asset)).map(x => ({ ...x, url: ASSETS.get(x.asset).url })),
    });
    setScene(target, view.scene);
  }
  function paint(T) {
    paintOne(cc, S.mode, T);
    if (dualView && ccTwin) {
      const other = S.mode === 'dark' ? 'light' : 'dark';
      paintOne(ccTwin, other, tokens()[other]);
      const inner = $('#stageInner'), twinHost = $('#stageTwin');
      if (inner) inner.dataset.dualTag = S.mode === 'dark' ? phase8Text.dualDark() : phase8Text.dualLight();
      if (twinHost) twinHost.dataset.dualTag = S.mode === 'dark' ? phase8Text.dualLight() : phase8Text.dualDark();
    }
  }
  const btnIcon = id => `<svg fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#${id}"/></svg>`;
  const pickPreviewBtn = $('#pickPreviewToggle');
  if (pickPreviewBtn) {
    pickPreviewBtn.innerHTML = `${btnIcon('i-pipette')}<span>${editorialUi.pickShort()}</span>`;
    pickPreviewBtn.title = editorialUi.pickTitle();
    pickPreviewBtn.setAttribute('aria-label', editorialUi.pickTitle());
  }
  const cmpBtn = $('#compareOrigBtn');
  if (cmpBtn) {
    cmpBtn.innerHTML = `${btnIcon('i-compare')}<span>${editorialUi.compareShort()}</span>`;
    cmpBtn.title = studioExtraText.compareOrigTitle();
    const setCompare = on => {
      if (comparingOriginal === on) return;
      comparingOriginal = on;
      cmpBtn.setAttribute('aria-pressed', String(on));
      paint(tokens()[S.mode]);
    };
    cmpBtn.addEventListener('pointerdown', e => { e.preventDefault(); setCompare(true); });
    cmpBtn.addEventListener('pointerup', () => setCompare(false));
    cmpBtn.addEventListener('pointerleave', () => setCompare(false));
    cmpBtn.addEventListener('pointercancel', () => setCompare(false));
    cmpBtn.addEventListener('blur', () => setCompare(false));
    cmpBtn.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setCompare(true); } });
    cmpBtn.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') setCompare(false); });
  }
  const dualBtn = $('#dualViewBtn');
  if (dualBtn) {
    dualBtn.innerHTML = `${btnIcon('i-dual')}<span>${editorialUi.dualShort()}</span>`;
    dualBtn.title = phase8Text.dualTitle();
    dualBtn.onclick = () => {
      dualView = !dualView;
      dualBtn.setAttribute('aria-pressed', String(dualView));
      $('#stage').classList.toggle('is-dual', dualView);
      if (dualView && !ccTwin) {
        const twinHost = document.createElement('div');
        twinHost.className = 'stage-twin';
        twinHost.id = 'stageTwin';
        ccTwin = mountPreview(twinHost, { scene: view.scene, mini: true });
        $('#stageInner').after(twinHost);
      }
      const twinHost = $('#stageTwin');
      if (twinHost) twinHost.hidden = !dualView;
      fit();
      paint(tokens()[S.mode]);
    };
  }
  const safeBtn = $('#safeZoneBtn');
  if (safeBtn) {
    safeBtn.innerHTML = `${btnIcon('i-guides')}<span>${editorialUi.safeShort()}</span>`;
    safeBtn.title = phase8Text.safeTitle();
    safeBtn.onclick = () => {
      showSafeZones = !showSafeZones;
      safeBtn.setAttribute('aria-pressed', String(showSafeZones));
      if (showSafeZones && !safeOverlay) {
        safeOverlay = document.createElement('div');
        safeOverlay.className = 'safe-zones';
        safeOverlay.setAttribute('aria-hidden', 'true');
        safeOverlay.innerHTML = `<span class="sz sz-side"><b>${phase8Text.safeSide()}</b></span>`
          + `<span class="sz sz-center"><b>${phase8Text.safeCenter()}</b></span>`
          + `<span class="sz sz-comp"><b>${phase8Text.safeComp()}</b></span>`
          + `<span class="sz sz-char"><b>${phase8Text.safeChar()}</b></span>`;
        $('#stageInner').appendChild(safeOverlay);
      }
      if (safeOverlay) safeOverlay.hidden = !showSafeZones;
    };
  }
  const stageMatBtn = $('#stageMatBtn');
  function syncStageMat() {
    const tone = view.stageMat === 'auto' ? S.mode : view.stageMat;
    const stageEl = $('#stage');
    if (stageEl) {
      stageEl.dataset.stageTone = tone;
      stageEl.dataset.stageMat = view.stageMat;
    }
    if (stageMatBtn) {
      stageMatBtn.setAttribute('aria-pressed', String(view.stageMat !== 'auto'));
      stageMatBtn.dataset.mat = view.stageMat;
      stageMatBtn.innerHTML = `${btnIcon('i-mat')}<span>${editorialUi.stageMatShort(view.stageMat)}</span>`;
      stageMatBtn.title = editorialUi.stageMatTitle(view.stageMat, tone);
    }
  }
  if (stageMatBtn) {
    stageMatBtn.onclick = () => {
      const opp = S.mode === 'dark' ? 'light' : 'dark';
      view.stageMat = view.stageMat === 'auto' ? opp : view.stageMat === opp ? S.mode : 'auto';
      syncStageMat();
    };
  }
  const quickExportBtn = $('#quickExportBtn');
  function setTab(tabId) {
    if (!$(`.ptabs [data-tab="${tabId}"]`)) return;
    view.tab = tabId;
    if (view.tab === 'decor') showScene('home');
    render();
  }
  function syncQuickExport(fails = lastCheckFails, pending = hasPendingCss()) {
    if (!quickExportBtn) return;
    const state = pending ? 'bad' : fails > 0 ? 'warn' : 'ok';
    quickExportBtn.dataset.ready = state;
    quickExportBtn.title = editorialUi.quickExportTitle(state, fails);
  }
  function syncPhaseStatus(fails = lastCheckFails, pending = hasPendingCss()) {
    const pres = resolvedPresentation();
    const ovCount = Object.keys(S.ov.light || {}).length + Object.keys(S.ov.dark || {}).length;
    const hasMore = ovCount > 0 || Math.abs(S.radius - 1) > 0.01 || S.style.bubble !== 'plain' || S.style.glow > 0 || S.style.accentActive || S.style.syntax || S.style.terminal || S.style.details;
    const hasParts = S.customFrame || Boolean(pres && (pres.frame !== 'none' || pres.css || pres.material !== 'plain'));
    const hasDecor = Boolean(S.effects.particles || (currentImg() && (S.effects.motion?.drift > 0 || S.effects.motion?.parallax > 0)) || S.stickers.some(x => ASSETS.has(x.asset)) || (S.pet && ASSETS.has(S.pet.asset)));
    const statuses = {
      basic: currentImg() || S.tpl ? 'done' : '',
      more: hasMore ? 'active' : '',
      parts: pending ? 'warn' : hasParts ? 'active' : '',
      decor: hasDecor ? 'active' : '',
      adv: ovCount > 0 ? 'active' : '',
      out: pending ? 'bad' : fails > 0 ? 'warn' : 'done',
    };
    $$('.ptabs button[data-tab]').forEach(b => {
      const st = statuses[b.dataset.tab] || '';
      if (st) b.dataset.status = st;
      else delete b.dataset.status;
    });
  }
  if (quickExportBtn) {
    quickExportBtn.innerHTML = `${btnIcon('i-save')}<span>${editorialUi.quickExportText()}</span><span class="qe-pip" aria-hidden="true"></span>`;
    quickExportBtn.onclick = () => {
      openSheet(false); openDrafts(false); openPrompt(false); openShortcuts(false);
      if (view.focus) view.focus = false;
      setTab('out');
      flash($('#exportReady') || $('#dlZip'));
    };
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
      b.title = nm;
      b.innerHTML = `<span class="sw"><i style="background:${T.bg}"></i><i style="background:${T.s1}"></i><i style="background:${T.ac}"></i><i style="background:${T.t1}"></i></span><span><b>${t(c.label)}${S.cand === c.id && tuned ? t('（已调整）') : ''}</b><small>${nm}</small></span>`;
      b.onclick = () => { applyCandidate({ ...c, mode: S.mode }); commit(); };
      box.appendChild(b);
    }
  }

  let tplClickSeq = 0;
  function renderTemplates() {
    const box = $('#tpls');
    if (!box.childElementCount) {
      $('#templateCount').textContent = t('{n} 套 CC0 官方模板', { n: officialTemplates.size });
      for (const tpl of [...officialTemplates.values(), plainTemplate]) {
        const b = document.createElement('button'); b.className = 'tpl'; b.dataset.tpl = tpl.id;
        const plainSpec = tpl.officialPlain || tpl.plain;
        const plainT = plainSpec ? HS.generate(plainSpec, plainSpec.mode) : null;
        const span = document.createElement('span');
        if (plainSpec) {
          span.style.background = `linear-gradient(115deg, ${plainT.s0} 0 28%, ${plainT.bg} 28% 76%, ${plainT.ac} 76% 100%)`;
        } else {
          const picUrl = TPL_PICS.get(tpl.id)?.el.src
            || (TPL_DECOR.get(tpl.id)?.pictureUrl ? '../' + TPL_DECOR.get(tpl.id).pictureUrl : `../media/official-${tpl.id}/background.webp`);
          const imgEl = document.createElement('img');
          imgEl.alt = '';
          imgEl.loading = 'lazy';
          imgEl.decoding = 'async';
          imgEl.src = picUrl;
          imgEl.onerror = () => { imgEl.onerror = null; imgEl.src = templateImage(tpl.id).thumb; };
          span.appendChild(imgEl);
        }
        const small = document.createElement('small');
        small.textContent = tpl.label + (tpl.plain ? ' · ' + t('不用图') : '');
        b.append(span, small);
        b.onclick = async () => {
          const seq = ++tplClickSeq;
          if (tpl.officialPlain) {
            await ensureTemplateDecorAssets(tpl.id);
            if (seq !== tplClickSeq) return;
            S.useImage = false; S.img = null; S.tpl = tpl.id;
            applyDecor(tpl.id);
            applyCandidate({ id: 'soft', ...tpl.officialPlain });
          } else if (tpl.plain) {
            S.useImage = false; S.img = null; S.tpl = 'plain';
            applyDecor('plain');
            applyCandidate({ id: 'soft', ...tpl.plain, mode: S.mode });
          } else {
            const img = await ensureTemplate(tpl.id);
            if (seq !== tplClickSeq) return;
            useImage(img, tpl.id);
          }
          commit();
        };
        box.appendChild(b);
      }
    }
    $$('#tpls .tpl').forEach(b => b.setAttribute('aria-pressed', String(S.tpl === b.dataset.tpl)));
  }

  /* ── pattern backgrounds (patterns.js), drawn from the current colours ── */
  let patKey = null, patSeed = 1, patScale = 1;
  const patDisplayName = p => (p?.zh ? pick(p.zh, p.en) : t(p?.label || ''));
  function renderPatterns() {
    const box = $('#pats'); if (!box) return;
    const T = tokens()[S.mode];
    if (!box.childElementCount) {
      box.innerHTML = PATTERNS.map(p => `<button type="button" class="pat" data-pat="${p.id}"><canvas width="192" height="120"></canvas><small>${patDisplayName(p)}</small></button>`).join('');
      box.onclick = e => { const b = e.target.closest('[data-pat]'); if (b) usePattern(b.dataset.pat); };
    }
    const key = [T.bg, T.ac, T.s1, T.t1].join('|');
    if (patKey !== key) {
      patKey = key;
      const colors = patternColors(T);
      box.querySelectorAll('.pat').forEach((b, i) => paintPattern(b.dataset.pat, b.querySelector('canvas'), colors, 7 + i, 2.6));
    }
    box.querySelectorAll('.pat').forEach(b => b.setAttribute('aria-pressed', String(S.tpl === 'pattern:' + b.dataset.pat)));
    const ctrl = $('#patControls');
    if (ctrl) {
      const activePat = typeof S.tpl === 'string' && S.tpl.startsWith('pattern:') ? S.tpl.slice(8) : '';
      ctrl.hidden = !activePat;
      if (!ctrl.childElementCount) {
        ctrl.innerHTML = `<div class="pat-scale-row"><label for="patScaleRange">${studioExtraText.patScale()}</label><output id="patScaleOut">100%</output></div>`
          + `<div class="pat-ctrl-line"><input type="range" id="patScaleRange" min="0.7" max="1.6" step="0.05" value="1"><button type="button" class="btn" id="patReseedBtn">${studioExtraText.patReseed()}</button></div>`;
        $('#patScaleRange').oninput = e => { patScale = parseFloat(e.target.value) || 1; $('#patScaleOut').textContent = Math.round(patScale * 100) + '%'; };
        $('#patScaleRange').onchange = () => { const cur = typeof S.tpl === 'string' && S.tpl.startsWith('pattern:') ? S.tpl.slice(8) : ''; if (cur) usePattern(cur, false); };
        $('#patReseedBtn').onclick = () => { const cur = typeof S.tpl === 'string' && S.tpl.startsWith('pattern:') ? S.tpl.slice(8) : ''; if (cur) usePattern(cur, true); };
      }
      const range = $('#patScaleRange');
      if (range && document.activeElement !== range) { range.value = String(patScale); $('#patScaleOut').textContent = Math.round(patScale * 100) + '%'; }
    }
  }
  /** Make the chosen pattern the picture, keeping the colours (it was drawn from them). */
  async function usePattern(id, advanceSeed = true) {
    const box = $('#pats'); box.setAttribute('aria-busy', 'true');
    try {
      const c = document.createElement('canvas'); c.width = PATTERN_W; c.height = PATTERN_H;
      if (advanceSeed) patSeed = (patSeed * 7919 + 13) % 100003;
      paintPattern(id, c, patternColors(tokens()[S.mode]), patSeed, patScale);
      const blob = await new Promise(res => c.toBlob(res, 'image/webp', 0.9));
      if (!blob) throw new Error(t('这张图没能处理，请换一张试试。'));
      const img = await imageFromBlob(blob);
      Object.assign(S, { img: img.key, useImage: true, tpl: 'pattern:' + id, fx: 0.5, fy: 0.5, zoom: 1, blur: 0, read: { light: 0.7, dark: 0.7 }, lift: { light: {}, dark: {} } });
      for (const v of ['light', 'dark']) fitRegions(v);
      setBgSource('pattern');
      commit();
      const patObj = PATTERNS.find(p => p.id === id);
      toast(t('已生成「{name}」图案背景，配色保持不变。再点一次换一种排列。', { name: patObj ? patDisplayName(patObj) : id }));
    } catch (e) { toast(e.message); }
    box.removeAttribute('aria-busy');
  }

  function renderFocus() {
    const img = currentImg();
    $('#secFocus').hidden = !img;
    $('#accentN').textContent = img ? '3' : '2';
    if (!img) return;
    const fi = $('#focusImg');
    if (fi.dataset.key !== img.key) { fi.src = img.thumb; fi.dataset.key = img.key; }
    fi.hidden = false;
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
        b.onclick = () => { S.ah = o.h; S.acc = o.acc; S.ov = E.resetRole(S.ov, S.mode, 'ac'); tokCache.key = null; commit(); };
        box.appendChild(b);
      }
      const pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'swatch-custom';
      pickBtn.id = 'pickColor';
      pickBtn.title = t('自选颜色');
      pickBtn.setAttribute('aria-label', t('自选强调色'));
      pickBtn.innerHTML = '<span aria-hidden="true">+</span>';
      pickBtn.onclick = () => {
        const applyBasicAccent = hex => {
          const [, C, h] = HS.toLch(HS.parseHex(hex));
          S.ah = h; S.acc = HS.clamp(C, 0.03, 0.2);
          S.ov = E.resetRole(S.ov, S.mode, 'ac');
          tokCache.key = null;
        };
        picker.open({
          anchor: pickBtn,
          title: t('强调色'),
          hex: tokens()[S.mode].ac,
          onPreview: hex => { applyBasicAccent(hex); render(); },
          onCommit: hex => { applyBasicAccent(hex); commit(); },
        });
      };
      box.appendChild(pickBtn);
    }
    box.querySelectorAll('.swatch').forEach(b => b.setAttribute('aria-pressed', String(!E.roleIsModified(S.ov, S.mode, 'ac') && Math.abs(+b.dataset.h - S.ah) < 0.6 && Math.abs(+b.dataset.acc - S.acc) < 0.002)));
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
    const shownRadius = E.resolveProfileStyle({ ...E.parseSkinStyle({ style: S.style }), radius: S.radius }).radius;
    set('radius', shownRadius, Math.round(shownRadius * 100) + '%');
    $('#vLight').setAttribute('aria-pressed', String(S.mode === 'light'));
    $('#vDark').setAttribute('aria-pressed', String(S.mode === 'dark'));
    $$('.scenes button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.scene === view.scene)));
    $$('.ptabs button').forEach(b => { const active = b.dataset.tab === view.tab; b.setAttribute('aria-selected', String(active)); b.tabIndex = active ? 0 : -1; });
    $$('.pbody').forEach(p => { p.hidden = p.dataset.tab !== view.tab; });
    $('.app').classList.toggle('is-focused', view.focus);
    $('#focusPreview').setAttribute('aria-pressed', String(view.focus));
    $('#focusPreviewLabel').textContent = editorialUi.focusShort(view.focus);
    $('#focusPreview').title = t(view.focus ? '按 Esc 返回编辑' : '放大预览，保留当前编辑');
    $('#pickPreviewToggle').setAttribute('aria-pressed', String(view.pickPreview));
    $('#stage').dataset.pickPreview = String(view.pickPreview);
    syncStageMat();
    $('#undo').disabled = hist.i <= 0; $('#redo').disabled = hist.i >= hist.stack.length - 1;
  }

  function renderChecks() {
    const groups = allChecks();
    const fails = groups.reduce((n, g) => n + g.list.filter(c => !c.pass).length, 0);
    lastCheckFails = fails;
    const total = groups.reduce((n, g) => n + g.list.length, 0);
    const badge = $('#readBadge');
    badge.dataset.state = fails ? 'bad' : 'ok';
    $('#readText').textContent = fails ? t('可读性 · {n} 处待改', { n: fails }) : t('可读性 · {n} 项全部通过', { n: total });
    const pendingCss = hasPendingCss();
    syncQuickExport(fails, pendingCss);
    syncPhaseStatus(fails, pendingCss);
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

  function renderRoles() {
    const box = $('#rolePalette');
    if (!box) return;
    const T = tokens()[S.mode];
    $('#roleVariant').textContent = S.mode === 'dark' ? t('正在编辑深色版') : t('正在编辑浅色版');
    const fails = HS.check(T).filter(r => !r.pass);
    if (!box.childElementCount) {
      for (const role of E.PALETTE_ROLES) {
        const card = document.createElement('div');
        card.className = 'role-card';
        card.dataset.role = role.id;
        card.innerHTML = `
          <div class="role-head">
            <button type="button" class="role-swatch" aria-label="${t('选择{role}颜色', { role: t(role.label) })}"></button>
            <div class="role-meta">
              <span class="role-name">${t(role.label)}</span>
              <span class="role-hex"></span>
            </div>
          </div>
          <div class="role-warn" hidden>
            <span class="role-warn-text"></span>
            <button type="button" data-role-fix="${role.id}">${t('修复')}</button>
          </div>
          <div class="role-acts">
            <button type="button" data-role-sync="${role.id}" title="${t('把色相和浓度同步到另一明暗版')}">${t('同步到另一版')}</button>
            <button type="button" data-role-reset="${role.id}">${t('恢复自动')}</button>
          </div>
        `;
        const sw = card.querySelector('.role-swatch');
        sw.onclick = () => openRolePicker(role.id, sw);
        card.querySelector('[data-role-fix]').onclick = () => {
          const { tokens: fixed, changed } = HS.repair(tokens()[S.mode], S.mode);
          if (!changed.length) { toast(t('没有需要调整的地方。')); return; }
          for (const k of changed) S.ov[S.mode][k] = fixed[k];
          tokCache.key = null;
          commit();
          toast(t('已修复 {n} 处对比度。', { n: changed.length }));
        };
        card.querySelector('[data-role-sync]').onclick = () => {
          S.ov = E.syncRoleToOtherVariant(inputs(), S.mode, S.ov, role.id);
          tokCache.key = null;
          commit();
          toast(t('已将「{role}」同步到{variant}。', { role: t(role.label), variant: S.mode === 'dark' ? t('浅色版') : t('深色版') }));
        };
        card.querySelector('[data-role-reset]').onclick = () => {
          S.ov = E.resetRole(S.ov, S.mode, role.id);
          tokCache.key = null;
          commit();
        };
        box.appendChild(card);
      }
    }
    for (const card of box.children) {
      const id = card.dataset.role;
      const role = E.getPaletteRole(id);
      const hex = T[role.primary];
      const mod = E.roleIsModified(S.ov, S.mode, id);
      const rSet = new Set(E.roleTokens(id));
      const bad = fails.filter(r => rSet.has(r.fg) || r.bg.some(b => rSet.has(b)));
      card.classList.toggle('mod', mod);
      card.classList.toggle('bad', bad.length > 0);
      const sw = card.querySelector('.role-swatch');
      sw.style.background = hex;
      sw.title = `${t(role.label)} ${hex}`;
      card.querySelector('.role-hex').textContent = hex;
      const warn = card.querySelector('.role-warn');
      warn.hidden = !bad.length;
      if (bad.length) {
        const worst = bad.reduce((a, b) => (a.ratio < b.ratio ? a : b));
        warn.querySelector('.role-warn-text').textContent = t('对比度不足 {ratio}', { ratio: fmt(worst.ratio, 1) });
      }
      card.querySelector('[data-role-reset]').disabled = !mod;
    }
    const anyMod = Object.keys(S.ov[S.mode] || {}).length > 0;
    $('#resetAllRoles').disabled = !anyMod;
  }

  const EDITABLE = HS.TOKEN_ORDER.filter(k => !k.startsWith('shadow') && !k.endsWith('-rgb'));
  function renderTokens() {
    const T = tokens()[S.mode], ov = S.ov[S.mode], box = $('#tokens');
    $('#advVariant').textContent = S.mode === 'dark' ? t('正在编辑深色版') : t('正在编辑浅色版');
    if (!box.childElementCount) {
      for (const k of EDITABLE) {
        const row = document.createElement('div'); row.className = 'tok'; row.dataset.k = k;
        row.innerHTML = `<button type="button" class="chip" aria-label="${t('{k} 颜色', { k })}"></button><span class="nm">--cc-${k}</span><input type="text" spellcheck="false" aria-label="--cc-${k}"><button class="rs" title="${t('恢复自动值')}" aria-label="${t('恢复 {k}', { k })}">↺</button>`;
        const chip = row.querySelector('.chip');
        const text = row.querySelector('input[type="text"]');
        const setV = v => { const p = HS.parseHex(v); if (!p) { toast(t('请输入 6 位十六进制颜色，例如 #1C5961')); render(); return; } S.ov[S.mode][k] = HS.hex(p); tokCache.key = null; commit(); };
        chip.onclick = () => {
          picker.open({
            anchor: chip,
            title: `--cc-${k}`,
            hex: tokens()[S.mode][k],
            onPreview: hex => { S.ov[S.mode][k] = hex; tokCache.key = null; render(); },
            onCommit: hex => { S.ov[S.mode][k] = hex; tokCache.key = null; commit(); },
          });
        };
        text.onchange = () => setV(text.value);
        row.querySelector('.rs').onclick = () => { delete S.ov[S.mode][k]; tokCache.key = null; commit(); };
        box.appendChild(row);
      }
    }
    const q = $('#tokFilter').value.trim().toLowerCase();
    for (const row of box.children) {
      const k = row.dataset.k;
      row.hidden = q && !k.includes(q);
      row.classList.toggle('mod', k in ov);
      row.querySelector('.chip').style.background = T[k];
      const text = row.querySelector('input[type="text"]');
      if (document.activeElement !== text) text.value = T[k];
      row.querySelector('.rs').disabled = !(k in ov);
    }
    $('#jsonView').textContent = hasPendingCss() ? t(PENDING_CSS) : JSON.stringify(themeJson(currentImg() ? 'background.(webp|png|jpg)' : null), null, 2);
  }

  function themeName() { return (S.nameEdited && S.name.trim()) || HS.nameFor(inputs(), !!currentImg(), LANG); }
  /** The theme as the engine sees it (packages/engine/src/theme-file.ts). */
  function design() {
    const img = currentImg();
    const pres = resolvedPresentation();
    return {
      mode: S.mode, nh: S.nh, nc: S.nc, ah: S.ah, acc: S.acc, radius: S.radius, overrides: S.ov,
      background: img ? { fx: S.fx, fy: S.fy, zoom: S.zoom, blur: S.blur, read: { ...S.read }, lift: structuredClone(S.lift) } : null,
      name: themeName(), author: S.author.trim(), license: E.licenseId(S.license) || 'remix', version: S.version || '1.0.0', remixOf: S.remixOf,
      ...(isPlainStyle(S.style) ? {} : { style: { ...S.style } }),
      ...(pres ? { presentation: structuredClone(pres) } : {}),
      effects: effectsNow(),
      stickers: liveStickers().map(({ asset, ...rest }) => ({ ...rest, ext: ASSETS.get(asset).ext })),
      pet: livePet() ? { name: petName(), description: S.pet.description.trim() || null, ext: ASSETS.get(S.pet.asset).ext } : null,
    };
  }
  const isPlainStyle = st => !E.parseUiProfile(st.profile) && Object.keys(PLAIN_STYLE).every(k => st[k] === PLAIN_STYLE[k]);
  const liveStickers = () => S.stickers.filter(x => ASSETS.has(x.asset)).slice(0, E.STICKER_LIMITS.count);
  const livePet = () => (S.pet && ASSETS.has(S.pet.asset) ? S.pet : null);
  const petName = () => (S.pet?.name || '').trim() || t('{name}的桌宠', { name: themeName() }).slice(0, 40);
  /** The effects as the theme will carry them: motion only moves a picture. */
  function resolveParticleLayer(layer, slot, forPreview) {
    if (!layer) return null;
    if (layer.kind !== 'custom') return { ...layer };
    const a = layer.asset ? ASSETS.get(layer.asset) : null;
    if (!a) return null;
    return {
      kind: 'custom',
      sprite: E.particleSpriteFileName(slot, a.ext),
      habit: layer.habit || 'fall',
      density: layer.density,
      speed: layer.speed,
      size: layer.size,
      opacity: layer.opacity,
      color: null,
      where: layer.where,
      ...(forPreview ? { spriteUrl: a.url } : {}),
    };
  }
  function effectsNow(forPreview = false) {
    const m = S.effects.motion;
    const motion = currentImg() && m && (m.drift > 0 || m.parallax > 0) ? { drift: m.drift, parallax: m.parallax } : null;
    const particles = resolveParticleLayer(S.effects.particles, 1, forPreview);
    const rawSecond = resolveParticleLayer(S.effects.second, 2, forPreview);
    const second = particles && rawSecond && (rawSecond.kind !== particles.kind || rawSecond.kind === 'custom') ? rawSecond : null;
    const wind = particles ? E.parseWind(S.effects.wind) : null;
    return {
      particles,
      ...(second ? { second } : {}),
      ...(wind ? { wind } : {}),
      motion,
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
    const pending = hasPendingCss();
    const code = pending ? '' : shareCode();
    $('#codeOut').value = code;
    const link = $('#linkOut'); if (document.activeElement !== link || pending) link.value = pending ? '' : new URL('../theme/?code=' + encodeURIComponent(code), location.href).href;
    $$('#kitSeg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.kit === view.kit)));
    $('#kitOut').textContent = pending ? t(PENDING_CSS) : kitText();
    renderExportReady(pending);
  }

  function renderExportReady(pending = hasPendingCss()) {
    const box = $('#exportReady');
    if (!box) return;
    const groups = allChecks();
    const fails = groups.reduce((n, g) => n + g.list.filter(c => !c.pass).length, 0);
    const total = groups.reduce((n, g) => n + g.list.length, 0);
    const img = currentImg();
    const fx = effectsNow();
    const fxLayers = (fx.particles ? 1 : 0) + (fx.second ? 1 : 0);
    const pres = resolvedPresentation();
    const hasFrame = Boolean(pres?.frame && pres.frame !== 'none');
    const stCount = liveStickers().length;
    const hasPet = Boolean(livePet());
    const verOk = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(S.version || '1.0.0');
    const visParts = [
      img ? studioExtraText.bgPic(img.w, img.h) : studioExtraText.bgPlain(),
      ...(fxLayers ? [studioExtraText.fxTag(fxLayers)] : []),
      ...(hasFrame ? [studioExtraText.frameTag()] : []),
      ...(stCount ? [studioExtraText.stickerTag(stCount)] : []),
      ...(hasPet ? [studioExtraText.petTag()] : []),
    ];
    const overallState = pending ? 'bad' : (fails || !verOk) ? 'warn' : 'ok';
    const overallLabel = pending ? studioExtraText.readyBlock() : (fails || !verOk) ? studioExtraText.readyWarn() : studioExtraText.readyOk();
    const licText = LICENSES[E.licenseId(S.license) || 'remix'] || '';
    const rows = [
      {
        state: fails ? 'warn' : 'ok',
        label: studioExtraText.readLabel(),
        detail: fails ? studioExtraText.readFail(fails, total) : studioExtraText.readPass(total),
        act: fails ? { id: 'erInspectRead', text: studioExtraText.readFixBtn() } : null,
      },
      {
        state: pending ? 'bad' : 'ok',
        label: studioExtraText.cssLabel(),
        detail: pending ? studioExtraText.cssPending() : studioExtraText.cssOk(Boolean(pres?.css)),
        act: pending ? { id: 'erOpenParts', text: studioExtraText.cssGoBtn() } : null,
      },
      {
        state: 'ok',
        label: studioExtraText.bgLabel(),
        detail: visParts.join(' · '),
        act: null,
      },
      {
        state: verOk ? 'ok' : 'warn',
        label: studioExtraText.metaLabel(),
        detail: verOk ? `${themeName()} · v${S.version || '1.0.0'} · ${licText}` : studioExtraText.metaBadVer(),
        act: null,
      },
    ];
    const iconFor = st => (st === 'ok' ? '✓' : st === 'bad' ? '✕' : '!');
    box.dataset.state = overallState;
    box.innerHTML = `<div class="er-head"><b>${studioExtraText.readyTitle()}</b><span class="er-pill">${overallLabel}</span></div>`
      + `<ul class="er-list">${rows.map(r => `<li class="er-${r.state}"><span class="er-ic" aria-hidden="true">${iconFor(r.state)}</span><span class="er-txt"><b>${r.label}</b><small></small></span>${r.act ? `<button type="button" class="er-act" id="${r.act.id}">${r.act.text}</button>` : ''}</li>`).join('')}</ul>`;
    const smalls = box.querySelectorAll('.er-list small');
    rows.forEach((r, idx) => { if (smalls[idx]) smalls[idx].textContent = r.detail; });
    const readBtn = box.querySelector('#erInspectRead');
    if (readBtn) readBtn.onclick = () => openSheet(true);
    const partsBtn = box.querySelector('#erOpenParts');
    if (partsBtn) partsBtn.onclick = () => setTab('parts');
  }

  function render() {
    paint(tokens()[S.mode]);
    syncControls(); renderTemplates(); renderFocus(); renderSwatches(); renderCands(); renderChecks();
    renderPresentation();
    if (view.tab === 'adv') renderTokens();
    if (view.tab === 'more') renderRoles();
    if (view.tab === 'basic' || view.tab === 'more') renderStyle();
    if (view.tab === 'basic') renderPatterns();
    if (view.tab === 'decor') renderDecor();
    document.title = themeName() + ' · ' + t('主题工坊') + ' · cc-haha-skin';
    if (view.tab === 'out') renderExport();
  }

  /* ── decorations: interface details, effects, stickers, pet ── */
  const PENDING_CSS = 'CSS 尚未应用，请先应用或清空改动。';
  const PRESENTATION_FIELDS = {
    presentationFrame: 'frame', presentationMaterial: 'material', presentationStrength: 'ornamentStrength',
    presentationFont: 'font', presentationTextSize: 'textSize', presentationCodeSize: 'codeSize',
    presentationLineHeight: 'lineHeight', presentationDensity: 'density', presentationWorkMode: 'workMode', presentationFocus: 'focus',
  };
  const presentationNow = () => S.presentation ? E.parsePresentation(S.presentation) : E.presentationForProfile(S.style.profile);
  const hasPendingCss = () => S.cssDraft !== presentationNow().css;
  function canExport() {
    if (!hasPendingCss()) return true;
    toast(t(PENDING_CSS));
    return false;
  }
  /** The ornament families as small drawings: each tile shows the family's own divider. */
  function renderFrameTiles(p) {
    const box = $('#frameTiles'), sel = $('#presentationFrame');
    if (!box || !sel) return;
    if (!box.childElementCount) {
      box.innerHTML = [...sel.options].map(o => {
        const kit = E.ornamentKit(o.value);
        const maskImg = kit ? kit.header.image.replace(/"/g, '&quot;') : '';
        const art = kit ? `<span class="frame-swatch" aria-hidden="true"><i class="frame-art" style="-webkit-mask-image:${maskImg};mask-image:${maskImg}"></i></span>`
          : o.value === 'custom' ? '<span class="frame-swatch" aria-hidden="true"><i class="frame-art none" style="border:1.5px dashed rgba(242,217,157,.7);border-radius:4px;height:14px;width:42px"></i></span>'
          : '<span class="frame-swatch" aria-hidden="true"><i class="frame-art none"></i></span>';
        return `<button type="button" class="frame-tile" data-frame="${o.value}">${art}<span>${o.textContent}</span></button>`;
      }).join('');
      box.onclick = e => {
        const b = e.target.closest('button[data-frame]'); if (!b) return;
        sel.value = b.dataset.frame; sel.dispatchEvent(new Event('change', { bubbles: true }));
      };
    }
    const activeFrame = S.customFrame ? 'custom' : p.frame;
    box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.frame === activeFrame)));
  }
  function renderPresentation() {
    const p = resolvedPresentation() || E.presentationForProfile(S.style.profile), pending = hasPendingCss();
    renderFrameTiles(p);
    for (const [id, key] of Object.entries(PRESENTATION_FIELDS)) {
      const el = $('#' + id); if (!el) continue;
      if (document.activeElement !== el) el.value = key === 'frame' && S.customFrame ? 'custom' : p[key];
      const out = $('#' + id + 'Out');
      if (out) out.textContent = key === 'ornamentStrength' ? Math.round(p[key] * 100) + '%' : key === 'lineHeight' ? fmt(p[key]) : p[key] + ' px';
    }
    const craftBox = $('#ornamentCraftBox');
    if (craftBox) {
      const showCraft = !S.customFrame && p.frame !== 'none' && p.frame !== 'custom';
      craftBox.hidden = !showCraft;
      if (showCraft) {
        const finLabel = $('#ornFinishLabel');
        if (finLabel && !finLabel.textContent) finLabel.textContent = ornText.finishLabel();
        const finSeg = $('#ornFinishSeg');
        if (finSeg && !finSeg.childElementCount) {
          finSeg.setAttribute('aria-label', ornText.finishLabel());
          finSeg.innerHTML = ORNAMENT_FINISH_OPTIONS.map(o => `<button type="button" data-finish="${o.id}" aria-pressed="false">${ornText.item(o)}</button>`).join('');
          finSeg.onclick = e => {
            const b = e.target.closest('button[data-finish]'); if (!b) return;
            const next = { ...(resolvedPresentation() || presentationNow()) };
            if (b.dataset.finish) next.ornamentFinish = b.dataset.finish;
            else delete next.ornamentFinish;
            S.presentation = E.parsePresentation(next);
            commit();
          };
        }
        const curFin = p.ornamentFinish || '';
        finSeg?.querySelectorAll('button[data-finish]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.finish === curFin)));

        const colLabel = $('#ornColorLabel');
        if (colLabel && !colLabel.textContent) colLabel.textContent = ornText.colorLabel();
        const colBox = $('#ornColorChips');
        const T = tokens()[S.mode];
        if (colBox && colBox.dataset.k !== T.ac) {
          colBox.dataset.k = T.ac;
          colBox.innerHTML = ORNAMENT_COLOR_SWATCHES.map(sw => `<button type="button" data-orn-color="${sw.value}"><i style="width:12px;height:12px;border-radius:50%;background:${sw.accent ? T.ac : sw.value};box-shadow:0 0 0 1px rgba(0,0,0,.18)"></i>${ornText.item(sw)}</button>`).join('')
            + `<button type="button" class="swatch-custom" id="ornColorPick" style="width:28px;height:28px" title="${t('自选颜色')}" aria-label="${t('自选颜色')}"><span aria-hidden="true">+</span></button>`;
          colBox.querySelectorAll('button[data-orn-color]').forEach(b => b.onclick = () => {
            const next = { ...(resolvedPresentation() || presentationNow()) };
            if (b.dataset.ornColor) next.ornamentColor = b.dataset.ornColor;
            else delete next.ornamentColor;
            S.presentation = E.parsePresentation(next);
            commit();
          });
          const pickBtn = colBox.querySelector('#ornColorPick');
          pickBtn.onclick = () => {
            const cur = resolvedPresentation() || presentationNow();
            picker.open({
              anchor: pickBtn,
              title: ornText.colorLabel(),
              hex: cur.ornamentColor || tokens()[S.mode].ac,
              onPreview: hex => { S.presentation = E.parsePresentation({ ...(resolvedPresentation() || presentationNow()), ornamentColor: hex }); render(); },
              onCommit: hex => { S.presentation = E.parsePresentation({ ...(resolvedPresentation() || presentationNow()), ornamentColor: hex }); commit(); },
            });
          };
        }
        const curCol = p.ornamentColor || '';
        const knownCol = ORNAMENT_COLOR_SWATCHES.some(sw => sw.value === curCol);
        colBox?.querySelectorAll('button[data-orn-color]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ornColor === curCol)));
        const pickBtn = colBox?.querySelector('#ornColorPick');
        if (pickBtn) {
          pickBtn.style.borderStyle = knownCol ? 'dashed' : 'solid';
          pickBtn.style.boxShadow = !knownCol && curCol ? `inset 0 0 0 3px ${curCol}` : '';
        }
      }
    }
    const cbox = $('#frameCustomBox');
    if (cbox) {
      cbox.hidden = !S.customFrame;
      if (S.customFrame) {
        const a = liveFrameAsset();
        const th = $('#frameThumb');
        th.hidden = !a;
        if (a && th.src !== a.url) th.src = a.url;
        $('#framePick').textContent = a ? t('换一张图') : t('上传边框图');
        const sl = S.frameSlice || E.DEFAULT_FRAME_SLICE;
        for (let i = 0; i < 4; i++) {
          const el = $('#frameSlice' + i);
          if (el && document.activeElement !== el) el.value = sl[i];
          const out = $('#frameSlice' + i + 'Out');
          if (out) out.textContent = sl[i] + ' px';
        }
      }
    }
    const normCssRule = s => String(s || '').replace(/\s+/g, ' ').trim();
    const recipesBox = $('#cssRecipes');
    if (recipesBox) {
      if (!recipesBox.childElementCount) {
        const lab = $('#cssRecipesLabel');
        if (lab) lab.textContent = editorialUi.cssRecipesHeading();
        recipesBox.setAttribute('aria-label', editorialUi.cssRecipesHeading());
        recipesBox.title = editorialUi.cssRecipesHint();
        recipesBox.innerHTML = SAFE_CSS_RECIPES.map(r => `<button type="button" class="css-recipe-chip" data-recipe="${r.id}" title="${r.css}">${pick(r.zh, r.en)}</button>`).join('');
        recipesBox.onclick = e => {
          const b = e.target.closest('button[data-recipe]'); if (!b) return;
          const rec = SAFE_CSS_RECIPES.find(x => x.id === b.dataset.recipe); if (!rec) return;
          const name = pick(rec.zh, rec.en);
          if (normCssRule(S.cssDraft).includes(normCssRule(rec.css))) {
            toast(editorialUi.cssRecipeExists(name));
            $('#componentCss')?.focus();
            return;
          }
          const cur = S.cssDraft.trim();
          S.cssDraft = cur ? `${cur}\n${rec.css}` : rec.css;
          const ed = $('#componentCss');
          if (ed) ed.value = S.cssDraft;
          commit();
          toast(editorialUi.cssRecipeInserted(name));
        };
      }
      const curNorm = normCssRule(S.cssDraft);
      recipesBox.querySelectorAll('button[data-recipe]').forEach(b => {
        const rec = SAFE_CSS_RECIPES.find(x => x.id === b.dataset.recipe);
        b.dataset.present = String(Boolean(rec && curNorm.includes(normCssRule(rec.css))));
      });
    }
    const varsBox = $('#cssVarChips');
    if (varsBox) {
      const T = tokens()[S.mode];
      if (!varsBox.childElementCount) {
        const lab = $('#cssVarsLabel');
        if (lab) lab.textContent = editorialUi.cssVarsHeading();
        varsBox.setAttribute('aria-label', editorialUi.cssVarsHeading());
        varsBox.innerHTML = SAFE_CSS_VARS.map(v => `<button type="button" class="css-var-chip" data-var="${v.name}" data-tok="${v.token}" title="${pick(v.zh, v.en)} · var(${v.name})"><i class="cv-dot" aria-hidden="true"></i>${v.name}</button>`).join('');
        varsBox.onclick = e => {
          const b = e.target.closest('button[data-var]'); if (!b) return;
          const ed = $('#componentCss'); if (!ed) return;
          const name = b.dataset.var;
          const start = typeof ed.selectionStart === 'number' ? ed.selectionStart : ed.value.length;
          const end = typeof ed.selectionEnd === 'number' ? ed.selectionEnd : ed.value.length;
          const before = ed.value.slice(0, start), after = ed.value.slice(end);
          const snippet = /var\(\s*$/.test(before) ? name : `var(${name})`;
          const insideRuleBlock = before.lastIndexOf('{') > before.lastIndexOf('}');
          if (!insideRuleBlock) {
            const copyText = `var(${name})`;
            if (navigator.clipboard?.writeText) navigator.clipboard.writeText(copyText).catch(() => {});
            toast(pick(`已复制 ${copyText}，请把光标放到样式大括号 { … } 内再插入或粘贴`, `Copied ${copyText} — place the cursor inside a { … } block to insert`));
            return;
          }
          ed.value = before + snippet + after;
          const caret = start + snippet.length;
          ed.focus();
          ed.setSelectionRange(caret, caret);
          S.cssDraft = ed.value;
          commit();
        };
      }
      varsBox.querySelectorAll('button[data-tok]').forEach(b => {
        const dot = b.querySelector('.cv-dot');
        if (dot && T[b.dataset.tok]) dot.style.background = T[b.dataset.tok];
      });
    }
    const editor = $('#componentCss');
    if (editor && document.activeElement !== editor) editor.value = S.cssDraft;
    const status = $('#componentCssStatus'), checked = E.parseComponentCss(S.cssDraft);
    if (editor) editor.setAttribute('aria-invalid', String(!checked.ok));
    if (status) {
      status.dataset.state = checked.ok ? pending ? 'pending' : 'ok' : 'bad';
      status.textContent = !checked.ok ? formatCssError(checked.reason) : pending ? t(PENDING_CSS) : t(p.css ? '部件 CSS 已应用。' : '未添加部件 CSS。');
    }
    $('#applyComponentCss')?.classList.toggle('primary', pending && checked.ok);
    syncQuickExport(lastCheckFails, pending);
    syncPhaseStatus(lastCheckFails, pending);
    const note = $('#presentationExportStatus');
    if (note) { note.hidden = !pending; note.textContent = pending ? t(PENDING_CSS) : ''; }
    for (const id of ['dlZip', 'copyCode', 'copyLink', 'copyKit', 'copyJson', 'toSubmit']) {
      const el = $('#' + id); if (!el) continue;
      el.setAttribute('aria-disabled', String(pending));
      el.title = pending ? t(PENDING_CSS) : '';
    }
    // Also close manual copy paths for generated tool snippets and share codes.
    for (const id of ['codeOut', 'linkOut']) { const el = $('#' + id); if (el) { el.disabled = pending; if (pending) el.value = ''; } }
    if (pending && $('#kitOut')) $('#kitOut').textContent = t(PENDING_CSS);
    if (pending && $('#jsonView')) $('#jsonView').textContent = t(PENDING_CSS);
  }
  function formatCssError(reason) {
    const raw = String(reason || '');
    const idx = raw.indexOf(' / ');
    return idx >= 0 ? pick(raw.slice(0, idx).trim(), raw.slice(idx + 3).trim()) : raw;
  }
  function startProfile(profile, { commit: doCommit = true } = {}) {
    S.style.profile = profile; delete S.style.customize;
    delete S.presentation; S.cssDraft = ''; S.customFrame = false; S.frameAsset = null;
    if (doCommit) commit();
  }

  const BUBBLES = { plain: '原样', tint: '淡彩', accent: '强调色', glass: '毛玻璃', outline: '描边' };
  const ANCHORS = { hero: '标题上方', composer: '输入框上沿', corner: '右下角', 'corner-left': '左下角', sidebar: '侧栏底部（水印）' };
  const PRESET_WORDS = { vermilion: '朱砂纸鹤', ink: '纸鹤', harbor: '灯笼', stardust: '月亮' };
  async function stableAssetKey(data, ext) { return stableResourceKey(await sha256(data), ext); }
  const limitsFor = kind => (kind === 'pet' ? E.PET_PICTURE_LIMITS : kind === 'particle' ? E.PARTICLE_SPRITE_LIMITS : kind === 'frame' ? E.FRAME_IMAGE_LIMITS : E.STICKER_PICTURE_LIMITS);
  function canvasBytes(c, type, q) {
    return new Promise(res => c.toBlob(async b => res(b ? { type: b.type, data: new Uint8Array(await b.arrayBuffer()) } : null), type, q));
  }
  /** A sticker, particle sprite, border frame or pet picture from a canvas: PNG (keeps transparency), WebP when PNG is too big; checked like the site checks it. */
  async function assetFromCanvas(c, kind) {
    const L = limitsFor(kind);
    let out = await canvasBytes(c, 'image/png'), ext = 'png';
    if (!out || out.data.length > L.bytes) {
      const w = await canvasBytes(c, 'image/webp', 0.9);
      if (w && w.type === 'image/webp') { out = w; ext = 'webp'; }
    }
    if (!out) throw new Error(t('这张图没能处理，请换一张试试。'));
    const problem = E.decorPictureProblem(out.data, `x.${ext}`, L);
    if (problem === 'bytes') throw new Error(t('图片处理后还是太大，请换一张简单些的图。'));
    if (problem) throw new Error(t('这张图没能处理，请换一张试试。'));
    return addAsset(await stableAssetKey(out.data, ext), out.data, ext);
  }
  /** Redraw a picture someone chose, which drops what a camera writes into it and keeps it small. */
  async function decorFromBlob(blob, kind) {
    if (kind === 'frame' && (blob.type === 'image/svg+xml' || /\.svg$/i.test(blob.name || ''))) throw new Error(t('自定义边框仅支持 PNG 或 WebP，不支持 SVG。'));
    if (blob.type && !blob.type.startsWith('image/')) throw new Error(t('这不是图片文件，请选 PNG、WebP 或 JPG。'));
    if (blob.size > 20 * 1024 * 1024) throw new Error(t('图片超过 20 MB，请先缩小再试。'));
    const { src, cleanup } = await decodeImageBlob(blob, t('浏览器打不开这张图，请先存成 PNG 再试。'));
    let c;
    try {
      const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
      const L = limitsFor(kind);
      if (Math.min(sw, sh) < L.minSide) throw new Error(t('图片太小了，至少要 {n}×{n} 像素。', { n: L.minSide }));
      const maxSide = kind === 'pet' ? 768 : kind === 'particle' ? E.PARTICLE_SPRITE_LIMITS.maxSide : kind === 'frame' ? E.FRAME_IMAGE_LIMITS.maxSide : 640;
      const s = Math.min(1, maxSide / Math.max(sw, sh));
      c = document.createElement('canvas'); c.width = Math.max(L.minSide, Math.round(sw * s)); c.height = Math.max(L.minSide, Math.round(sh * s));
      c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0, c.width, c.height);
    } finally {
      cleanup();
    }
    return { asset: await assetFromCanvas(c, kind), canvas: c };
  }
  /** Whether a picture sits on a plain opaque backdrop (the four corners alike), so taking it away makes sense. */
  function plainBackdrop(c) {
    const x = c.getContext('2d', { willReadFrequently: true }), w = c.width, h = c.height;
    const px = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([a, b]) => x.getImageData(a, b, 1, 1).data);
    if (px.some(p => p[3] < 250)) return false;
    return px.every(p => Math.abs(p[0] - px[0][0]) + Math.abs(p[1] - px[0][1]) + Math.abs(p[2] - px[0][2]) < 36);
  }
  /** Take away the backdrop: everything joined to the edges in the corners' colour, with a soft rim. */
  function cutBackdrop(src) {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0);
    const img = x.getImageData(0, 0, c.width, c.height), d = img.data, w = c.width, h = c.height;
    const corners = [0, w - 1, (h - 1) * w, h * w - 1];
    const ref = [0, 1, 2].map(k => corners.reduce((m, i) => m + d[i * 4 + k], 0) / 4);
    const TOL = 48, SOFT = 42;
    const dist = i => Math.abs(d[i * 4] - ref[0]) + Math.abs(d[i * 4 + 1] - ref[1]) + Math.abs(d[i * 4 + 2] - ref[2]);
    const seen = new Uint8Array(w * h), stack = [];
    for (let i = 0; i < w; i++) stack.push(i, (h - 1) * w + i);
    for (let j = 0; j < h; j++) stack.push(j * w, j * w + w - 1);
    while (stack.length) {
      const i = stack.pop();
      if (seen[i]) continue; seen[i] = 1;
      const dd = dist(i);
      if (dd >= TOL + SOFT) continue;
      if (dd < TOL) d[i * 4 + 3] = 0;
      else { d[i * 4 + 3] = Math.round(d[i * 4 + 3] * (dd - TOL) / SOFT); continue; }
      const px = i % w, py = (i - px) / w;
      if (px > 0) stack.push(i - 1); if (px < w - 1) stack.push(i + 1);
      if (py > 0) stack.push(i - w); if (py < h - 1) stack.push(i + w);
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  /** Whether a 9-slice border frame has a plain opaque centre (e.g. pure white) that should be punched transparent. */
  function plainFrameCenter(c) {
    const x = c.getContext('2d', { willReadFrequently: true }), w = c.width, h = c.height;
    const cx = w >> 1, cy = h >> 1, dx = Math.max(4, Math.round(w * 0.16)), dy = Math.max(4, Math.round(h * 0.16));
    const px = [[cx, cy], [cx - dx, cy - dy], [cx + dx, cy - dy], [cx - dx, cy + dy], [cx + dx, cy + dy]].map(([a, b]) => x.getImageData(a, b, 1, 1).data);
    if (px.some(p => p[3] < 250)) return false;
    return px.every(p => Math.abs(p[0] - px[0][0]) + Math.abs(p[1] - px[0][1]) + Math.abs(p[2] - px[0][2]) < 36);
  }
  /** Punch the plain solid centre (and matching outer backdrop corners) of a 9-slice border frame transparent. */
  function cutFrameCenter(src) {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0);
    const img = x.getImageData(0, 0, c.width, c.height), d = img.data, w = c.width, h = c.height;
    const cx = w >> 1, cy = h >> 1, ci = cy * w + cx;
    const ref = [d[ci * 4], d[ci * 4 + 1], d[ci * 4 + 2]];
    const TOL = 48, SOFT = 42;
    const dist = i => Math.abs(d[i * 4] - ref[0]) + Math.abs(d[i * 4 + 1] - ref[1]) + Math.abs(d[i * 4 + 2] - ref[2]);
    const seen = new Uint8Array(w * h), stack = [ci];
    for (let i = 0; i < w; i++) {
      if (dist(i) < TOL) stack.push(i);
      const b = (h - 1) * w + i;
      if (dist(b) < TOL) stack.push(b);
    }
    for (let j = 0; j < h; j++) {
      const l = j * w, r = l + w - 1;
      if (dist(l) < TOL) stack.push(l);
      if (dist(r) < TOL) stack.push(r);
    }
    while (stack.length) {
      const i = stack.pop();
      if (seen[i]) continue; seen[i] = 1;
      const dd = dist(i);
      if (dd >= TOL + SOFT) continue;
      if (dd < TOL) d[i * 4 + 3] = 0;
      else { d[i * 4 + 3] = Math.round(d[i * 4 + 3] * (dd - TOL) / SOFT); continue; }
      const px = i % w, py = (i - px) / w;
      if (px > 0) stack.push(i - 1); if (px < w - 1) stack.push(i + 1);
      if (py > 0) stack.push(i - w); if (py < h - 1) stack.push(i + w);
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  async function canvasOf(asset) {
    const el = await loadEl(asset.url);
    const c = document.createElement('canvas'); c.width = el.naturalWidth; c.height = el.naturalHeight;
    c.getContext('2d', { willReadFrequently: true }).drawImage(el, 0, 0); return c;
  }

  /** Make sure the preview shows the scene where a decoration is visible. */
  function showScene(scene) { if (view.scene !== scene) { view.scene = scene; } }

  function renderStyle() {
    const st = S.style;
    const effective = E.resolveProfileStyle({ ...E.parseSkinStyle({ style: st }), radius: S.radius });
    const group = E.profileGroup(st.profile) || E.UI_PROFILE_GROUPS.find(g => g.id === 'modern');
    const text = item => LANG === 'en' ? item.en : item.name;
    $('#profileCategories').replaceChildren(...E.UI_PROFILE_GROUPS.map(g => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.profileGroup = g.id; b.textContent = text(g); b.setAttribute('aria-pressed', String(group.id === g.id));
      b.onclick = () => startProfile(g.profiles[0].id); return b;
    }));
    $('#profileVariants').replaceChildren(...group.profiles.map(p => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.profile = p.id; b.setAttribute('aria-pressed', String(st.profile === p.id));
      const title = document.createElement('b'); title.textContent = text(p); const note = document.createElement('small'); note.textContent = LANG === 'en' ? p.enNote : p.note; b.append(title, note);
      b.onclick = () => startProfile(p.id); return b;
    }));
    $$('#bubbleSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.bubble === effective.bubble)));
    const g = $('#glow'); if (document.activeElement !== g) g.value = effective.glow; $('#glowOut').textContent = effective.glow ? Math.round(effective.glow * 100) + '%' : t('关');
    $('#stAccentActive').checked = st.accentActive; $('#stSyntax').checked = st.syntax; $('#stTerminal').checked = st.terminal; $('#stDetails').checked = st.details;
  }

  const CUSTOM_FX_GLYPH = '<rect x="4" y="5" width="16" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="9.5" cy="10" r="1.4" fill="currentColor"/><path d="M20 15.5l-4.5-4.5-6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>';
  let decorKey = null;
  let secondOpen = false;
  function renderDecor() {
    const p = S.effects.particles, img = currentImg();
    if (!p) { S.effects.second = null; secondOpen = false; }
    else if (S.effects.second && S.effects.second.kind !== 'custom' && S.effects.second.kind === p.kind) S.effects.second = null;
    const s2 = p ? (S.effects.second || null) : null;
    if (s2) secondOpen = true;
    const tile = (k, label, glyph, color) => `<button type="button" class="fx-tile" data-kind="${k}"><span class="fx-glyph" aria-hidden="true" style="color:${color}"><svg viewBox="0 0 24 24">${glyph}</svg></span><span class="fx-name">${label}</span></button>`;
    const kindTilesHtml = () => [
      tile('', t('不要'), '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>', 'rgba(255,255,255,.55)'),
      ...E.PARTICLE_KINDS.map(k => tile(k, t(E.PARTICLE_DEFAULTS[k].label), FX_GLYPHS[k] || '<circle cx="12" cy="12" r="4" fill="currentColor"/>', E.PARTICLE_DEFAULTS[k].color)),
      tile('custom', t(E.CUSTOM_PARTICLE_DEFAULTS.label), CUSTOM_FX_GLYPH, 'currentColor'),
    ].join('');
    const atmosHead = $('#atmosHeading');
    if (atmosHead && !atmosHead.textContent) {
      atmosHead.textContent = atmosText.heading();
      $('#atmosAside').textContent = atmosText.aside();
      $('#atmosPresets')?.setAttribute('aria-label', atmosText.heading());
    }
    const atmosBox = $('#atmosPresets');
    if (atmosBox && !atmosBox.childElementCount) {
      atmosBox.innerHTML = E.ATMOSPHERE_PRESETS.map(pr => {
        const p1 = pr.effects.particles?.kind || 'stars';
        const p2 = pr.effects.second?.kind || '';
        const c1 = E.PARTICLE_DEFAULTS[p1]?.color || pr.accent;
        const c2 = p2 && E.PARTICLE_DEFAULTS[p2]?.color || '#FFFFFF';
        return `<button type="button" class="atmos-card" data-atmos="${pr.id}" style="--atmos-ac:${pr.accent}" aria-pressed="false">`
          + `<span class="atmos-icons" aria-hidden="true"><svg viewBox="0 0 24 24" style="color:${c1}">${FX_GLYPHS[p1] || ''}</svg>`
          + (p2 ? `<svg class="sub" viewBox="0 0 24 24" style="color:${c2}">${FX_GLYPHS[p2] || ''}</svg>` : '')
          + `</span><span class="atmos-meta"><b>${atmosText.name(pr)}</b><small>${atmosText.note(pr)}</small></span></button>`;
      }).join('');
      atmosBox.onclick = e => {
        const b = e.target.closest('button[data-atmos]'); if (!b) return;
        const preset = E.ATMOSPHERE_PRESETS.find(x => x.id === b.dataset.atmos); if (!preset) return;
        hoverFxKind = null;
        if (S.style.profile) S.style.customize = { ...S.style.customize, effects: true };
        S.effects = {
          particles: preset.effects.particles ? structuredClone(preset.effects.particles) : null,
          second: preset.effects.second ? structuredClone(preset.effects.second) : null,
          wind: preset.effects.wind ? structuredClone(preset.effects.wind) : null,
          motion: preset.effects.motion ? structuredClone(preset.effects.motion) : { drift: 0, parallax: 0 },
        };
        secondOpen = Boolean(S.effects.second);
        showScene('home');
        commit();
        toast(atmosText.applied(atmosText.name(preset)));
      };
    }
    if (atmosBox) {
      atmosBox.querySelectorAll('button[data-atmos]').forEach(b => {
        const pr = E.ATMOSPHERE_PRESETS.find(x => x.id === b.dataset.atmos);
        const match = Boolean(pr && p?.kind === pr.effects.particles?.kind && (s2?.kind || null) === (pr.effects.second?.kind || null));
        b.setAttribute('aria-pressed', String(match));
      });
    }
    // the primary kinds
    const kinds = $('#fxKinds');
    if (!kinds.childElementCount) {
      kinds.innerHTML = kindTilesHtml();
      const setHover = nextKind => {
        const clean = nextKind && E.PARTICLE_DEFAULTS[nextKind] && nextKind !== (S.effects.particles?.kind || null) ? nextKind : null;
        if (clean === hoverFxKind) return;
        hoverFxKind = clean;
        paint(tokens()[S.mode]);
      };
      kinds.addEventListener('pointerover', e => {
        const b = e.target.closest('button[data-kind]');
        if (b) setHover(b.dataset.kind || null);
      });
      kinds.addEventListener('pointerleave', () => setHover(null));
      kinds.addEventListener('focusin', e => {
        const b = e.target.closest('button[data-kind]');
        if (b) setHover(b.dataset.kind || null);
      });
      kinds.addEventListener('focusout', e => {
        if (!kinds.contains(e.relatedTarget)) setHover(null);
      });
      kinds.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        hoverFxKind = null;
        const k = b.dataset.kind;
        if (!k) { S.effects.particles = null; S.effects.second = null; secondOpen = false; }
        else if (k === 'custom') {
          const d = E.CUSTOM_PARTICLE_DEFAULTS, old = S.effects.particles;
          S.effects.particles = {
            kind: 'custom',
            asset: old?.kind === 'custom' ? old.asset : null,
            habit: old?.kind === 'custom' ? (old.habit || d.habit) : d.habit,
            density: d.density, speed: d.speed, size: d.size, opacity: d.opacity, color: null, where: old ? old.where : 'home',
          };
          if (S.effects.particles.where === 'home') showScene('home');
        } else {
          const d = E.PARTICLE_DEFAULTS[k], old = S.effects.particles;
          S.effects.particles = { kind: k, density: d.density, speed: d.speed, size: d.size, opacity: d.opacity, color: null, where: old ? old.where : 'home' };
          if (S.effects.second?.kind === k) S.effects.second = null;
          if (S.effects.particles.where === 'home') showScene('home');
        }
        commit();
      };
    }
    kinds.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.kind || null) === (p ? p.kind : null))));
    $('#fxMore').hidden = !p;
    const set = (id, v, txt) => { const el = $('#' + id); if (document.activeElement !== el) el.value = v; $('#' + id + 'Out').textContent = txt; };
    const paintColorChips = (boxId, pickId, target) => {
      const T = tokens()[S.mode];
      const colors = [[null, t('原色'), E.PARTICLE_DEFAULTS[target.kind].color], [T.ac.toUpperCase(), t('强调色'), T.ac], ['#FFFFFF', t('白'), '#FFFFFF'], ['#FFD08A', t('暖金'), '#FFD08A'], ['#BFE6F5', t('冰蓝'), '#BFE6F5']];
      const box = $('#' + boxId);
      const ck = target.kind + '|' + T.ac;
      if (box.dataset.k !== ck) {
        box.dataset.k = ck;
        box.innerHTML = colors.map(([v, label, show]) => `<button type="button" data-color="${v || ''}"><i style="width:12px;height:12px;border-radius:50%;background:${show};box-shadow:0 0 0 1px rgba(0,0,0,.18)"></i>${label}</button>`).join('')
          + `<button type="button" class="swatch-custom" id="${pickId}" style="width:28px;height:28px" title="${t('自选颜色')}" aria-label="${t('自选颜色')}"><span aria-hidden="true">+</span></button>`;
        box.querySelectorAll('button[data-color]').forEach(b => b.onclick = () => {
          const obj = boxId === 'fxColors' ? S.effects.particles : S.effects.second;
          if (obj) { obj.color = b.dataset.color || null; commit(); }
        });
        const pick = box.querySelector('#' + pickId);
        pick.onclick = () => {
          const getObj = () => (boxId === 'fxColors' ? S.effects.particles : S.effects.second);
          const obj = getObj();
          if (!obj || obj.kind === 'custom') return;
          picker.open({
            anchor: pick,
            title: t('动效颜色'),
            hex: obj.color || E.PARTICLE_DEFAULTS[obj.kind].color,
            onPreview: hex => { const cur = getObj(); if (cur) { cur.color = hex; render(); } },
            onCommit: hex => { const cur = getObj(); if (cur) { cur.color = hex; commit(); } },
          });
        };
      }
      const known = colors.some(([v]) => (v || null) === target.color);
      box.querySelectorAll('button[data-color]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.color || null) === target.color)));
      const pick = box.querySelector('#' + pickId);
      if (pick) {
        pick.style.borderStyle = known ? 'dashed' : 'solid';
        pick.style.boxShadow = !known && target.color ? `inset 0 0 0 3px ${target.color}` : '';
      }
    };
    const syncCustomLayer = (prefix, layer, boxId, pickId) => {
      const isCustom = layer.kind === 'custom';
      $(`#${prefix}CustomBox`).hidden = !isCustom;
      $(`#${prefix}ColorsField`).hidden = isCustom;
      if (isCustom) {
        const a = layer.asset ? ASSETS.get(layer.asset) : null;
        const thumb = $(`#${prefix}SpriteThumb`);
        thumb.hidden = !a;
        if (a && thumb.src !== a.url) thumb.src = a.url;
        $(`#${prefix}SpritePick`).textContent = a ? t('换一张图') : t('上传粒子图');
        $(`#${prefix}SpriteCut`).hidden = !a;
        const habit = layer.habit || 'fall';
        $$(`#${prefix}Habit button`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.habit === habit)));
      } else {
        paintColorChips(boxId, pickId, layer);
      }
    };
    if (p) {
      set('fxDensity', p.density, Math.round(p.density * 100) + '%'); set('fxSpeed', p.speed, Math.round(p.speed * 100) + '%');
      set('fxSize', p.size, Math.round(p.size * 100) + '%'); set('fxOpacity', p.opacity, Math.round(p.opacity * 100) + '%');
      $('#fxAlways').checked = p.where === 'always';
      syncCustomLayer('fx', p, 'fxColors', 'fxPick');

      // second effect layer
      const toggle = $('#fxSecondToggle');
      toggle.textContent = s2 ? t('移除第二层') : secondOpen ? t('收起第二层') : t('再加一种');
      $('#fxSecondBox').hidden = !secondOpen && !s2;
      const kinds2 = $('#fx2Kinds');
      if (!kinds2.childElementCount) {
        kinds2.innerHTML = kindTilesHtml();
        kinds2.onclick = e => {
          const b = e.target.closest('button'); if (!b || b.disabled) return;
          const k = b.dataset.kind;
          if (!k) { S.effects.second = null; secondOpen = false; }
          else if (k === 'custom' && S.effects.particles) {
            const d = E.CUSTOM_PARTICLE_DEFAULTS, old = S.effects.second;
            S.effects.second = {
              kind: 'custom',
              asset: old?.kind === 'custom' ? old.asset : null,
              habit: old?.kind === 'custom' ? (old.habit || d.habit) : d.habit,
              density: Math.min(d.density, 0.45), speed: d.speed, size: d.size, opacity: d.opacity, color: null, where: old ? old.where : S.effects.particles.where,
            };
            if (S.effects.second.where === 'home') showScene('home');
          } else if (S.effects.particles && k !== S.effects.particles.kind) {
            const d = E.PARTICLE_DEFAULTS[k], old = S.effects.second;
            S.effects.second = { kind: k, density: Math.min(d.density, 0.45), speed: d.speed, size: d.size, opacity: d.opacity, color: null, where: old ? old.where : S.effects.particles.where };
            if (S.effects.second.where === 'home') showScene('home');
          }
          commit();
        };
      }
      kinds2.querySelectorAll('button').forEach(b => {
        const k = b.dataset.kind || null;
        b.disabled = Boolean(k && k !== 'custom' && k === p.kind);
        b.setAttribute('aria-pressed', String(k === (s2 ? s2.kind : null)));
      });
      $('#fx2Controls').hidden = !s2;
      if (s2) {
        set('fx2Density', s2.density, Math.round(s2.density * 100) + '%'); set('fx2Speed', s2.speed, Math.round(s2.speed * 100) + '%');
        set('fx2Size', s2.size, Math.round(s2.size * 100) + '%'); set('fx2Opacity', s2.opacity, Math.round(s2.opacity * 100) + '%');
        $('#fx2Always').checked = s2.where === 'always';
        syncCustomLayer('fx2', s2, 'fx2Colors', 'fx2Pick');
      }

      // wind controls (shown only when either active layer responds to wind)
      const hasWindKind = E.isWindAffected(p) || E.isWindAffected(s2);
      $('#fxWindBox').hidden = !hasWindKind;
      if (hasWindKind) {
        const w = S.effects.wind || E.DEFAULT_WIND;
        set('fxWindStrength', w.strength, Math.round(w.strength * 100) + '%');
        const dirLabel = Math.abs(w.direction) < 0.05 ? t('自然') : w.direction < 0 ? t('向左 {n}%', { n: Math.round(-w.direction * 100) }) : t('向右 {n}%', { n: Math.round(w.direction * 100) });
        set('fxWindDir', w.direction, dirLabel);
      }
    }
    // motion
    $('#secMotion').hidden = !img;
    const m = S.effects.motion || { drift: 0, parallax: 0 };
    for (const [id, v] of [['mvDrift', m.drift], ['mvParallax', m.parallax]]) { const el = $('#' + id); if (document.activeElement !== el) el.value = v; $('#' + id + 'Out').textContent = v ? Math.round(v * 100) + '%' : t('关'); }
    renderStickers(); renderPresets(); renderPet();
  }

  function renderStickers() {
    const list = $('#stkList'), L = E.STICKER_LIMITS;
    $('#stkCount').textContent = t('{n}/{max} 个', { n: S.stickers.length, max: L.count });
    $('#stkAdd').disabled = S.stickers.length >= L.count;
    const key = S.stickers.map(x => x.asset).join(',');
    if (decorKey !== key) {
      const open = [...list.querySelectorAll('details')].map(d => d.open);
      decorKey = key; list.innerHTML = '';
      S.stickers.forEach((st, i) => {
        const a = ASSETS.get(st.asset); if (!a) return;
        const el = document.createElement('details'); el.className = 'stk'; el.open = open[i] ?? (i === S.stickers.length - 1);
        el.innerHTML = `<summary><img class="th" alt="" src="${a.url}"><span><b>${t('挂件 {n}', { n: i + 1 })}</b><small class="where"></small></span><button class="x" type="button">${t('删除')}</button></summary>
          <div class="body">
            <div class="field"><label>${t('放在')}</label><select class="anchor">${Object.entries(ANCHORS).map(([k, l]) => `<option value="${k}">${t(l)}</option>`).join('')}</select></div>
            <div class="seg full layer" role="group" aria-label="${t('前后')}"><button data-layer="front">${t('在界面前面')}</button><button data-layer="back">${t('在界面后面')}</button></div>
            <div class="field"><label>${t('大小')}<output class="o-size"></output></label><input type="range" class="r-size" min="${L.size.min}" step="1"></div>
            <div class="field"><label>${t('左右挪一点')}<output class="o-x"></output></label><input type="range" class="r-x" min="-120" max="120" step="1"></div>
            <div class="field"><label>${t('上下挪一点')}<output class="o-y"></output></label><input type="range" class="r-y" min="-120" max="120" step="1"></div>
            <div class="field"><label>${t('不透明度')}<output class="o-op"></output></label><input type="range" class="r-op" min="0.15" max="1" step="0.01"></div>
            <label class="check"><input type="checkbox" class="c-always"><span>${t('聊天时也显示')}</span></label>
            <label class="check"><input type="checkbox" class="c-flip"><span>${t('左右翻转')}</span></label>
            <button class="btn cut" type="button">${t('去掉纯色底')}</button>
          </div>`;
        const cur = () => S.stickers[i];
        el.querySelector('.x').onclick = e => { e.preventDefault(); S.stickers.splice(i, 1); commit(); };
        el.querySelector('.anchor').onchange = e => {
          const s2 = cur(); s2.anchor = e.target.value;
          if (s2.anchor === 'sidebar') s2.layer = 'back';
          if (s2.anchor === 'hero') s2.where = 'home';
          s2.size = Math.min(s2.size, E.STICKER_MAX_SIZE[s2.anchor]); s2.x = 0; s2.y = 0;
          if (s2.where === 'home') showScene('home');
          commit();
        };
        el.querySelectorAll('.layer button').forEach(b => b.onclick = () => { cur().layer = b.dataset.layer; commit(); });
        const bindR = (cls, prop, cast = Number) => { const r = el.querySelector(cls); r.oninput = () => { cur()[prop] = cast(r.value); render(); }; r.onchange = () => commit(); };
        bindR('.r-size', 'size', v => Math.round(+v)); bindR('.r-x', 'x', v => Math.round(+v)); bindR('.r-y', 'y', v => Math.round(+v)); bindR('.r-op', 'opacity');
        el.querySelector('.c-always').onchange = e => { cur().where = e.target.checked ? 'always' : 'home'; commit(); };
        el.querySelector('.c-flip').onchange = e => { cur().flip = e.target.checked; commit(); };
        el.querySelector('.cut').onclick = async () => {
          try { const c = cutBackdrop(await canvasOf(ASSETS.get(cur().asset))); const a2 = await assetFromCanvas(c, 'sticker'); cur().asset = a2.key; commit(); toast(t('已去掉纯色底。不满意可以撤销。')); }
          catch (e) { toast(e.message); }
        };
        list.appendChild(el);
      });
    }
    [...list.children].forEach((el, i) => {
      const st = S.stickers[i]; if (!st) return;
      const val = (cls, v) => { const r = el.querySelector(cls); if (document.activeElement !== r) r.value = v; };
      el.querySelector('.anchor').value = st.anchor;
      el.querySelector('.r-size').max = E.STICKER_MAX_SIZE[st.anchor];
      val('.r-size', st.size); val('.r-x', st.x); val('.r-y', st.y); val('.r-op', st.opacity);
      el.querySelector('.o-size').textContent = st.size + ' px'; el.querySelector('.o-x').textContent = st.x; el.querySelector('.o-y').textContent = st.y; el.querySelector('.o-op').textContent = Math.round(st.opacity * 100) + '%';
      el.querySelectorAll('.layer button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.layer === st.layer)); b.disabled = st.anchor === 'sidebar'; });
      const always = el.querySelector('.c-always'); always.checked = st.where === 'always'; always.disabled = st.anchor === 'hero';
      el.querySelector('.c-flip').checked = st.flip;
      el.querySelector('.where').textContent = `${t(ANCHORS[st.anchor])} · ${st.size} px${st.where === 'always' ? ' · ' + t('聊天时也显示') : ''}`;
      if (el.querySelector('.th').src !== ASSETS.get(st.asset)?.url) el.querySelector('.th').src = ASSETS.get(st.asset).url;
    });
  }

  function renderPresets() {
    const box = $('#stkPresets');
    const ids = [...TPL_DECOR.entries()].filter(([, d]) => d.stickers.length);
    const k = ids.map(([id]) => id).join(',') + '|' + LANG;
    if (box.dataset.k !== k) {
      box.dataset.k = k;
      const presetSrc = d => ASSETS.get(d.stickers[0].asset)?.url || (d.stickers[0].url ? '../' + d.stickers[0].url : '');
      box.innerHTML = ids.length ? `<span class="hint" style="align-self:center">${t('官方挂件：')}</span>` + ids.map(([id, d]) => `<button data-tpl="${id}"><img alt="" loading="lazy" src="${presetSrc(d)}">${t(PRESET_WORDS[id] || d.name)}</button>`).join('') : '';
      box.querySelectorAll('button').forEach(b => b.onclick = async () => {
        if (S.stickers.length >= E.STICKER_LIMITS.count) { toast(t('最多 {n} 个挂件。', { n: E.STICKER_LIMITS.count })); return; }
        const d = await ensureTemplateDecorAssets(b.dataset.tpl);
        if (!d?.stickers.length) return;
        const st = structuredClone(d.stickers[0]);
        S.stickers.push(st); if (st.where === 'home') showScene('home'); commit();
      });
    }
    box.querySelectorAll('button').forEach(b => { b.disabled = S.stickers.length >= E.STICKER_LIMITS.count; });
  }

  function renderPet() {
    const box = $('#petBox'), pet = livePet();
    const k = pet ? 'pet:' + pet.asset : 'none:' + [...TPL_DECOR.values()].filter(d => d.pet).length;
    if (box.dataset.k !== k) {
      box.dataset.k = k;
      if (!pet) {
        const presets = [...TPL_DECOR.entries()].filter(([, d]) => d.pet);
        const petSrc = d => ASSETS.get(d.pet.asset)?.url || (d.pet.url ? '../' + d.pet.url : '');
        box.innerHTML = `<div class="row"><button class="btn" id="petPick">${t('上传一张图做桌宠')}</button><button type="button" class="btn" data-ai-open="pet">${aiAssetUi.openPromptBtn()}</button></div>`
          + (presets.length ? `<div class="chips" style="margin-top:8px">${presets.map(([id, d]) => `<button data-tpl="${id}"><img alt="" loading="lazy" src="${petSrc(d)}">${t('用「{name}」的{pet}', { name: d.name, pet: t(d.pet.name) })}</button>`).join('')}</div>` : '');
        box.querySelectorAll('[data-tpl]').forEach(b => b.onclick = async () => {
          const d = await ensureTemplateDecorAssets(b.dataset.tpl);
          if (!d?.pet) return;
          S.pet = { ...d.pet }; commit();
        });
      } else {
        box.innerHTML = `<div class="pet"><img class="th" alt="" src="${ASSETS.get(pet.asset).url}"><div class="fields">
          <div class="field"><label for="petName">${t('名字')}</label><input type="text" id="petName" maxlength="40"></div>
          <div class="field"><label for="petDesc">${t('一句介绍（可不填）')}</label><input type="text" id="petDesc" maxlength="200"></div>
          <div class="row"><button class="btn" id="petPick">${t('换一张图')}</button><button class="btn" id="petCut">${t('去掉纯色底')}</button><button class="btn" id="petDrop">${t('不要桌宠')}</button></div></div></div>`;
        $('#petName').oninput = e => { S.pet.name = e.target.value; scheduleSave(); };
        $('#petName').onchange = () => commit();
        $('#petDesc').oninput = e => { S.pet.description = e.target.value; scheduleSave(); };
        $('#petDesc').onchange = () => commit();
        $('#petDrop').onclick = () => { S.pet = null; commit(); };
        $('#petCut').onclick = async () => {
          try { const a2 = await assetFromCanvas(cutBackdrop(await canvasOf(ASSETS.get(S.pet.asset))), 'pet'); S.pet.asset = a2.key; commit(); toast(t('已去掉纯色底。不满意可以撤销。')); }
          catch (e) { toast(e.message); }
        };
      }
      $('#petPick').onclick = () => $('#petFile').click();
    }
    if (pet) {
      const n = $('#petName'); if (document.activeElement !== n) n.value = pet.name; n.placeholder = petName();
      const d = $('#petDesc'); if (document.activeElement !== d) d.value = pet.description;
    }
  }

  /** A random set of decorations, for people who would rather pick from what they see. */
  function diceDecor() {
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const r = (lo, hi) => Math.round((lo + Math.random() * (hi - lo)) * 100) / 100;
    const kinds = E.PARTICLE_KINDS.filter(k => k !== S.effects.particles?.kind);
    const kind = pick(kinds), d = E.PARTICLE_DEFAULTS[kind];
    S.effects.particles = { kind, density: r(0.25, 0.55), speed: r(0.2, 0.5), size: r(0.35, 0.65), opacity: d.opacity, color: Math.random() < 0.3 ? tokens()[S.mode].ac.toUpperCase() : null, where: S.effects.particles?.where || 'home' };
    if (S.effects.second?.kind === kind) S.effects.second = null;
    if (currentImg()) S.effects.motion = { drift: r(0.2, 0.5), parallax: r(0.15, 0.4) };
    const bubble = pick(Object.keys(BUBBLES).filter(b => b !== 'plain' && b !== S.style.bubble));
    S.style = { ...S.style, bubble, glow: r(0.3, 0.7), accentActive: true, details: true, syntax: true, terminal: true };
    showScene('home');
    commit();
    toast(t('随机搭了一套：{kind}，{bubble}气泡。不满意就再点一次。', { kind: t(d.label), bubble: t(BUBBLES[bubble]) }));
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
    if (hasPendingCss()) throw new Error(t(PENDING_CSS));
    const img = currentImg();
    const particleSprites = {};
    for (const [layer, slot] of [[S.effects.particles, 1], [S.effects.second, 2]]) {
      if (layer?.kind === 'custom' && layer.asset && ASSETS.has(layer.asset)) {
        const a = ASSETS.get(layer.asset);
        particleSprites[E.particleSpriteFileName(slot, a.ext)] = { data: a.data };
      }
    }
    const d = design();
    const frameImg = d.presentation?.frame === 'custom' && liveFrameAsset() ? { data: liveFrameAsset().data } : null;
    const files = await E.buildThemePack(d, img ? pictureOf(img) : null, {
      createdAt: new Date().toISOString(), lang: LANG,
      stickers: liveStickers().map(x => ({ data: ASSETS.get(x.asset).data })),
      pet: livePet() ? { data: ASSETS.get(S.pet.asset).data } : null,
      ...(Object.keys(particleSprites).length ? { particleSprites } : {}),
      ...(frameImg ? { frameImage: frameImg } : {}),
    });
    return makeZip(files);
  }

  async function downloadZip() {
    if (!canExport()) return;
    const btn = $('#dlZip'); btn.disabled = true;
    try {
      const blob = await buildZip();
      const filename = (themeName().replace(/[\\/:*?"<>|·\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'theme') + '.zip';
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
    if (d.style) next.style = { ...PLAIN_STYLE, ...d.style };
    if (d.presentation) {
      next.presentation = E.parsePresentation(d.presentation);
      next.cssDraft = next.presentation.css;
      if (next.presentation.frame === 'custom' && pack.frameImage) {
        const ext = pack.frameImage.mimeType === 'image/webp' ? 'webp' : 'png';
        const a = await addAsset(await stableAssetKey(pack.frameImage.data, ext), pack.frameImage.data, ext);
        next.frameAsset = a.key;
        next.frameSlice = [...(next.presentation.frameSlice || E.DEFAULT_FRAME_SLICE)];
        next.customFrame = true;
      }
    }
    const restorePackLayer = async layer => {
      if (!layer) return null;
      if (layer.kind !== 'custom') return { ...layer };
      const pic = layer.sprite ? pack.particleSprites?.[layer.sprite] : null;
      if (!pic) return null;
      const ext = pic.mimeType === 'image/webp' ? 'webp' : 'png';
      const a = await addAsset(await stableAssetKey(pic.data, ext), pic.data, ext);
      const { sprite: _s, ...rest } = layer;
      return { ...rest, asset: a.key };
    };
    next.effects = {
      particles: await restorePackLayer(d.effects?.particles),
      second: await restorePackLayer(d.effects?.second),
      wind: d.effects?.wind ? { ...d.effects.wind } : null,
      motion: d.effects?.motion ? { ...d.effects.motion } : { drift: 0, parallax: 0 },
    };
    next.stickers = [];
    for (const [i, st] of (d.stickers || []).entries()) {
      const pic = pack.stickers[i]; if (!pic) continue;
      const a = await addAsset(await stableAssetKey(pic.data, st.ext), pic.data, st.ext);
      const { ext, ...place } = st;
      next.stickers.push({ asset: a.key, ...place });
    }
    if (d.pet && pack.pet) {
      const a = await addAsset(await stableAssetKey(pack.pet.data, d.pet.ext), pack.pet.data, d.pet.ext);
      next.pet = { asset: a.key, name: d.pet.name, description: d.pet.description || '' };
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
  const decorPanel = document.querySelector('.pbody[data-tab="decor"]');
  for (const event of ['click', 'input', 'change']) decorPanel.addEventListener(event, e => {
    if (!S.style.profile || !(e.target instanceof Element)) return;
    const target = e.target.closest('[id]');
    const id = target?.id || '';
    const key = e.target.closest('#stkList, #stkPresets') || id.startsWith('stk') ? 'stickers' : e.target.closest('#fxKinds, #fxColors, #fxMore') || /^(fx|mv)/.test(id) ? 'effects' : null;
    if (key) S.style.customize = { ...S.style.customize, [key]: true };
  }, true);
  function bindRange(id, key, cast = Number) {
    const el = $('#' + id);
    el.addEventListener('input', () => { if (key === 'radius') S.style.customize = { ...S.style.customize, radius: true }; if (key === 'blur') S.style.customize = { ...S.style.customize, surface: true }; S[key] = cast(el.value); render(); });
    el.addEventListener('change', () => commit());
  }
  bindRange('zoom', 'zoom'); bindRange('blur', 'blur');
  { const el = $('#read'); el.addEventListener('input', () => { S.style.customize = { ...S.style.customize, surface: true }; S.read[S.mode] = Number(el.value); render(); }); el.addEventListener('change', () => commit()); }
  bindRange('nh', 'nh'); bindRange('nc', 'nc'); bindRange('ah', 'ah'); bindRange('acc', 'acc'); bindRange('radius', 'radius');

  $$('.scenes button').forEach(b => b.onclick = () => { view.scene = b.dataset.scene; render(); });
  const choosePhase = b => setTab(b.dataset.tab);
  $$('.ptabs button').forEach(b => b.onclick = () => choosePhase(b));
  // "Next" at the foot of each phase: the same as choosing it on the rail.
  $$('.next-phase').forEach(b => b.onclick = () => {
    const tab = $(`.ptabs [data-tab="${b.dataset.next}"]`); if (!tab) return;
    choosePhase(tab); const body = $(`#tools-${b.dataset.next}`); if (body) body.scrollTop = 0; tab.focus();
  });
  $('.ptabs').addEventListener('keydown', e => {
    const b = e.target.closest('button[data-tab]'); if (!b) return;
    const tabs = $$('.ptabs button'), i = tabs.indexOf(b);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : ['ArrowRight', 'ArrowDown'].includes(e.key) ? (i + 1) % tabs.length : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? (i + tabs.length - 1) % tabs.length : null;
    if (next === null) return;
    e.preventDefault(); choosePhase(tabs[next]); tabs[next].focus();
  });
  const compactWorkbench = matchMedia('(max-width: 820px)');
  const orientPhases = () => $('.ptabs').setAttribute('aria-orientation', compactWorkbench.matches ? 'horizontal' : 'vertical');
  compactWorkbench.addEventListener('change', orientPhases); orientPhases();
  $('#focusPreview').onclick = () => { view.focus = !view.focus; render(); };
  $('#pickPreviewToggle').onclick = () => { view.pickPreview = !view.pickPreview; if (!view.pickPreview) picker.close({ restoreFocus: false }); render(); };
  $('#resetAllRoles').onclick = () => { S.ov = E.resetAllRoles(S.ov, S.mode); tokCache.key = null; commit(); };

  function roleFromPreviewClick(target, event) {
    if (!(target instanceof Element)) return null;
    if (target.closest('.cc-send, .cc-perm .acts .p, .cc-chip.ac')) return 'ac';
    if (target.closest('.cc-chip.ok, .cc-dl.add, .cc-diff-h .a, .dot.ok')) return 'ok';
    if (target.closest('.cc-chip.wn, .cc-dl.mark, .cc-perm-h .tri')) return 'wn';
    if (target.closest('.cc-chip.er, .cc-dl.del, .cc-diff-h .d, .cc-perm .acts .o')) return 'er';
    if (target.closest('.cc-chip.info')) return 'info';
    if (target.closest('.cc-chip.teal')) return 'teal';
    if (target.closest('.cc-md, .cc-user, .cc-think, .cc-run, .cc-foot, .cc-home h2, .cc-home p, .cc-home-mark, .cc-head h3, .cc-head p, .cc-brand b, .cc-nav a, .cc-sess li span, .cc-proj')) return 't1';
    const comp = target.closest('.cc-comp');
    if (comp) {
      const r = comp.getBoundingClientRect();
      const edge = 8;
      if (event && (event.clientX - r.left <= edge || r.right - event.clientX <= edge || event.clientY - r.top <= edge || r.bottom - event.clientY <= edge)) return 'bd';
      return 'bg';
    }
    if (target.closest('.cc-tabs, .cc-search, .cc-pill, .cc-sugs span, .cc-code-h, .cc-diff-h, .cc-perm, .cc-head')) return 'bd';
    if (target.closest('.cc-side, .cc-main, .cc-scene, .cc-home, .cc-flow, .cc-col, .cc-code, .cc-diff, .cc-wall')) return 'bg';
    return 'bg';
  }
  cc.addEventListener('click', e => {
    if (!view.pickPreview || picker.isWallSampling()) return;
    const roleId = roleFromPreviewClick(e.target, e);
    if (!roleId) return;
    e.stopPropagation();
    openRolePicker(roleId, e.target instanceof Element ? e.target : cc);
  });
  // Graphical parts are committed immediately; they leave the raw CSS draft alone.
  for (const [id, key] of Object.entries(PRESENTATION_FIELDS)) {
    const el = $('#' + id); if (!el) continue;
    const apply = (save) => {
      const val = el.type === 'range' ? Number(el.value) : el.value;
      if (key === 'frame') {
        if (val === 'custom') {
          S.customFrame = true;
          const base = presentationNow();
          const a = liveFrameAsset();
          S.presentation = a
            ? E.parsePresentation({ ...base, frame: 'custom', frameImage: `frame.${a.ext}`, frameSlice: S.frameSlice })
            : E.parsePresentation({ ...base, frame: 'none' });
          if (save) commit(); else render();
          return;
        }
        S.customFrame = false;
      }
      const base = resolvedPresentation() || presentationNow();
      S.presentation = E.parsePresentation({ ...base, [key]: val });
      if (save) commit(); else render();
    };
    if (el.type === 'range') {
      el.addEventListener('input', () => apply(false));
      el.addEventListener('change', () => apply(true));
    } else {
      el.addEventListener('change', () => apply(true));
    }
  }
  $('#framePick')?.addEventListener('click', () => $('#frameFile')?.click());
  $('#frameFile')?.addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const { asset } = await decorFromBlob(f, 'frame');
      S.frameAsset = asset.key;
      S.customFrame = true;
      S.presentation = E.parsePresentation({ ...presentationNow(), frame: 'custom', frameImage: `frame.${asset.ext}`, frameSlice: S.frameSlice });
      commit();
      toast(t('已换上自定义边框图，可调整四边切片宽度。'));
    } catch (err) { toast(err.message); }
  });
  for (let i = 0; i < 4; i++) {
    const el = $('#frameSlice' + i); if (!el) continue;
    const applySlice = isCommit => {
      S.frameSlice = [...(S.frameSlice || E.DEFAULT_FRAME_SLICE)];
      S.frameSlice[i] = Math.round(Number(el.value));
      if (S.customFrame && liveFrameAsset()) {
        S.presentation = E.parsePresentation({ ...presentationNow(), frame: 'custom', frameImage: `frame.${liveFrameAsset().ext}`, frameSlice: S.frameSlice });
      }
      if (isCommit) commit(); else render();
    };
    el.addEventListener('input', () => applySlice(false));
    el.addEventListener('change', () => applySlice(true));
  }
  const componentCssEl = $('#componentCss');
  if (componentCssEl) {
    componentCssEl.addEventListener('input', e => { S.cssDraft = e.target.value; renderPresentation(); scheduleSave(); });
    componentCssEl.addEventListener('change', () => commit());
    componentCssEl.addEventListener('blur', () => commit());
  }
  $('#applyComponentCss')?.addEventListener('click', () => {
    const checked = E.parseComponentCss(S.cssDraft);
    if (!checked.ok) { renderPresentation(); toast(formatCssError(checked.reason)); return; }
    S.presentation = E.parsePresentation({ ...(resolvedPresentation() || presentationNow()), css: S.cssDraft });
    commit(); toast(t('部件 CSS 已应用。'));
  });
  $('#resetPresentation')?.addEventListener('click', () => {
    delete S.presentation; S.cssDraft = ''; S.customFrame = false; S.frameAsset = null; S.frameSlice = [...E.DEFAULT_FRAME_SLICE]; commit(); toast(t('已恢复部件配方，可撤销。'));
  });
  // interface details
  $('#profileOriginal').onclick = () => { delete S.style.profile; delete S.presentation; S.cssDraft = ''; S.customFrame = false; S.frameAsset = null; commit(); };
  $$('#bubbleSeg button').forEach(b => b.onclick = () => { S.style.customize = { ...S.style.customize, bubble: true }; S.style.bubble = b.dataset.bubble; showScene('chat'); commit(); });
  { const g = $('#glow'); g.addEventListener('input', () => { S.style.customize = { ...S.style.customize, glow: true }; S.style.glow = Number(g.value); render(); }); g.addEventListener('change', () => commit()); }
  for (const [id, key, scene] of [['stAccentActive', 'accentActive', 'chat'], ['stSyntax', 'syntax', 'chat'], ['stTerminal', 'terminal', null], ['stDetails', 'details', null]]) {
    $('#' + id).onchange = e => { S.style[key] = e.target.checked; if (scene) showScene(scene); commit(); };
  }
  // effects
  for (const [id, key] of [['fxDensity', 'density'], ['fxSpeed', 'speed'], ['fxSize', 'size'], ['fxOpacity', 'opacity']]) {
    const el = $('#' + id);
    el.addEventListener('input', () => { if (S.effects.particles) { S.effects.particles[key] = Number(el.value); render(); } });
    el.addEventListener('change', () => commit());
  }
  $('#fxAlways').onchange = e => { if (S.effects.particles) { S.effects.particles.where = e.target.checked ? 'always' : 'home'; commit(); } };
  $('#fxSecondToggle').onclick = () => {
    if (S.effects.second) { S.effects.second = null; secondOpen = false; commit(); }
    else { secondOpen = !secondOpen; renderDecor(); }
  };
  for (const [id, key] of [['fx2Density', 'density'], ['fx2Speed', 'speed'], ['fx2Size', 'size'], ['fx2Opacity', 'opacity']]) {
    const el = $('#' + id);
    el.addEventListener('input', () => { if (S.effects.second) { S.effects.second[key] = Number(el.value); render(); } });
    el.addEventListener('change', () => commit());
  }
  $('#fx2Always').onchange = e => { if (S.effects.second) { S.effects.second.where = e.target.checked ? 'always' : 'home'; commit(); } };
  for (const [prefix, getLayer] of [['fx', () => S.effects.particles], ['fx2', () => S.effects.second]]) {
    $(`#${prefix}SpritePick`).onclick = () => $(`#${prefix}SpriteFile`).click();
    $(`#${prefix}SpriteFile`).onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const layer = getLayer();
      if (!layer || layer.kind !== 'custom') return;
      try {
        const { asset, canvas } = await decorFromBlob(f, 'particle');
        layer.asset = asset.key;
        if (layer.where === 'home') showScene('home');
        commit();
        if (plainBackdrop(canvas)) {
          const cut = await assetFromCanvas(cutBackdrop(canvas), 'particle');
          const cur = getLayer();
          if (cur && cur.kind === 'custom') { cur.asset = cut.key; commit(); }
          toast(t('已设为自定义粒子，并去掉了纯色底。想要原图可以撤销一步。'));
        } else toast(t('已设为自定义粒子。'));
      } catch (err) { toast(err.message); }
    };
    $(`#${prefix}SpriteCut`).onclick = async () => {
      const layer = getLayer();
      if (!layer || layer.kind !== 'custom' || !layer.asset || !ASSETS.has(layer.asset)) return;
      try {
        const a2 = await assetFromCanvas(cutBackdrop(await canvasOf(ASSETS.get(layer.asset))), 'particle');
        layer.asset = a2.key; commit();
        toast(t('已去掉纯色底。不满意可以撤销。'));
      } catch (err) { toast(err.message); }
    };
    $$(`#${prefix}Habit button`).forEach(b => b.onclick = () => {
      const layer = getLayer();
      if (layer && layer.kind === 'custom') { layer.habit = b.dataset.habit; commit(); }
    });
  }
  for (const [id, key] of [['fxWindStrength', 'strength'], ['fxWindDir', 'direction']]) {
    const el = $('#' + id);
    el.addEventListener('input', () => {
      S.effects.wind = { ...E.DEFAULT_WIND, ...(S.effects.wind || {}), [key]: Number(el.value) };
      render();
    });
    el.addEventListener('change', () => {
      S.effects.wind = E.parseWind(S.effects.wind);
      commit();
    });
  }
  for (const [id, key] of [['mvDrift', 'drift'], ['mvParallax', 'parallax']]) {
    const el = $('#' + id);
    el.addEventListener('input', () => { S.effects.motion = { drift: 0, parallax: 0, ...S.effects.motion, [key]: Number(el.value) }; render(); });
    el.addEventListener('change', () => commit());
  }
  $('#fxDice').onclick = diceDecor;
  // stickers and the pet
  $('#stkAdd').onclick = () => $('#stkFile').click();
  $('#stkFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (S.stickers.length >= E.STICKER_LIMITS.count) return;
    try {
      const { asset, canvas } = await decorFromBlob(f, 'sticker');
      const anchor = S.stickers.some(x => x.anchor === 'corner') ? 'hero' : 'corner';
      S.stickers.push({ asset: asset.key, anchor, layer: 'front', size: Math.min(140, E.STICKER_MAX_SIZE[anchor]), x: 0, y: 0, opacity: 1, where: anchor === 'hero' ? 'home' : 'always', flip: false });
      showScene('home'); commit();
      if (plainBackdrop(canvas)) {
        const cut = await assetFromCanvas(cutBackdrop(canvas), 'sticker');
        S.stickers[S.stickers.length - 1].asset = cut.key; commit();
        toast(t('已加上挂件，并去掉了图片的纯色底。想要原图可以撤销一步。'));
      } else toast(t('已加上挂件。在下面选它放在哪里、多大。'));
    } catch (err) { toast(err.message); }
  };
  $('#petFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const { asset, canvas } = await decorFromBlob(f, 'pet');
      S.pet = { asset: asset.key, name: S.pet?.name || '', description: S.pet?.description || '' }; commit();
      if (plainBackdrop(canvas)) {
        const cut = await assetFromCanvas(cutBackdrop(canvas), 'pet');
        S.pet.asset = cut.key; commit();
        toast(t('已换上桌宠，并去掉了图片的纯色底。想要原图可以撤销一步。'));
      } else toast(t('已换上桌宠。给它起个名字吧。'));
    } catch (err) { toast(err.message); }
  };
  $$('#kitSeg button').forEach(b => b.onclick = () => { view.kit = b.dataset.kit; render(); });
  $('#vLight').onclick = () => { S.mode = 'light'; commit(); };
  $('#vDark').onclick = () => { S.mode = 'dark'; commit(); };
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  $('#resetCand').onclick = () => { const c = candidatesNow().find(c => c.id === S.cand) || candidatesNow()[0]; applyCandidate({ ...c, mode: S.mode }); S.radius = 1; commit(); toast(t('已恢复到「{name}」候选。', { name: t(c.label) })); };
  $('#resetAll').onclick = () => { S.ov[S.mode] = {}; commit(); };
  $('#tokFilter').oninput = () => renderTokens();

  const openSheet = open => { $('#sheet').hidden = !open; $('#readBadge').setAttribute('aria-expanded', String(open)); if (open) { openDrafts(false); openPrompt(false); openShortcuts(false); renderChecks(); } };
  $('#readBadge').onclick = () => openSheet($('#sheet').hidden);
  $('#sheetClose').onclick = () => openSheet(false);

  /* ── where to start, and a prompt for an AI picture ─────── */
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const flash = el => { if (!el) return; el.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); };
  const prompt = { sheetMode: 'art', assetType: 'background', style: 'anime', mood: null, person: 'none', lang: LANG === 'en' ? 'en' : 'zh', autoRecipe: true };
  const promptSubjects = { background: '', frame: '', particle: '', sticker: '', pet: '' };
  const aiSessionHistory = [];
  let aiEnabledOnServer = false;
  function applyAiRecipeNow(recipe, silent = false) {
    if (!recipe) return;
    const mood = prompt.mood ?? (S.mode === 'dark' ? 'dark' : 'light');
    S.mode = mood;
    if (recipe.profile) startProfile(recipe.profile, { commit: false });
    const basePres = resolvedPresentation() || E.presentationForProfile(S.style.profile);
    const nextPres = E.parsePresentation({
      ...basePres,
      frame: recipe.frame || basePres.frame,
      ...(recipe.ornamentFinish ? { ornamentFinish: recipe.ornamentFinish } : {}),
    });
    S.customFrame = false;
    S.presentation = nextPres;
    S.cssDraft = nextPres.css;
    const preset = recipe.atmosId ? E.ATMOSPHERE_PRESETS.find(x => x.id === recipe.atmosId) : null;
    if (preset) {
      if (S.style.profile) S.style.customize = { ...S.style.customize, effects: true };
      S.effects = {
        particles: preset.effects.particles ? structuredClone(preset.effects.particles) : null,
        second: preset.effects.second ? structuredClone(preset.effects.second) : null,
        wind: preset.effects.wind ? structuredClone(preset.effects.wind) : null,
        motion: preset.effects.motion ? structuredClone(preset.effects.motion) : { drift: 0, parallax: 0 },
      };
      secondOpen = Boolean(S.effects.second);
      showScene('home');
    } else if (recipe.atmosId === null) {
      S.effects = { particles: null, second: null, wind: null, motion: { drift: 0, parallax: 0 } };
      secondOpen = false;
    }
    commit();
    if (!silent) toast(aiStudioText.recipeApplied(pick(recipe.summaryZh, recipe.summaryEn)));
  }
  function renderAiHistory() {
    const box = $('#promptHistory');
    if (!box) return;
    box.hidden = !aiSessionHistory.length;
    if (!aiSessionHistory.length) return;
    box.innerHTML = `<span class="lab">${aiStudioText.historyTitle()}</span><div class="ai-hist-row">${aiSessionHistory.map((item, idx) => `<button type="button" class="ai-hist-item" data-idx="${idx}" aria-pressed="${String(S.img === item.img.key)}"><img src="${item.img.thumb}" alt=""><small></small></button>`).join('')}</div>`;
    const labels = box.querySelectorAll('small');
    aiSessionHistory.forEach((item, idx) => { if (labels[idx]) labels[idx].textContent = item.label; });
    box.onclick = e => {
      const b = e.target.closest('button[data-idx]'); if (!b) return;
      const item = aiSessionHistory[Number(b.dataset.idx)]; if (!item) return;
      useImage(item.img, null);
      syncBgSourceFromState();
      commit();
      renderAiHistory();
      toast(aiStudioText.historySwitched());
    };
  }
  async function refreshAiQuota() {
    const qEl = $('#promptQuota');
    if (!qEl || !aiEnabledOnServer) return;
    try {
      const url = '../api/ai/quota';
      const r = await fetch(url, { cache: 'no-store', credentials: 'same-origin', headers: emailAuthHeaders(url) });
      if (!r.ok) { qEl.hidden = true; return; }
      const data = await r.json();
      if (data?.quota && typeof data.quota.remaining === 'number') {
        qEl.textContent = aiStudioText.quotaLine(data.quota.remaining, data.quota.limit);
        qEl.hidden = false;
      }
    } catch { qEl.hidden = true; }
  }
  function renderPrompt() {
    const assetType = prompt.assetType || 'background';
    const isBg = assetType === 'background';
    const mood = prompt.mood ?? (S.mode === 'dark' ? 'dark' : 'light');
    const stepsBox = $('#promptSteps');
    if (stepsBox && !stepsBox.childElementCount) {
      const steps = aiAssetUi.guideSteps();
      stepsBox.innerHTML = `<div class="ai-steps-head"><b>${aiAssetUi.guideTitle()}</b><a href="../help/#ai-creation" target="_blank" rel="noopener">${aiAssetUi.guideLink()}</a></div>`
        + `<ol class="ai-steps-ol">${steps.map(s => `<li>${s}</li>`).join('')}</ol>`;
    }
    const tabsBox = $('#promptAssetTabs');
    if (tabsBox && !tabsBox.childElementCount) {
      tabsBox.setAttribute('aria-label', aiAssetUi.tabsLabel());
      tabsBox.innerHTML = AI_ASSET_TYPES.map(item => `<button type="button" role="tab" class="ai-asset-tab" data-asset="${item.id}" aria-selected="${String(item.id === assetType)}">${aiAssetUi.tabName(item)}</button>`).join('');
      tabsBox.onclick = e => {
        const b = e.target.closest('button[data-asset]'); if (!b) return;
        const nextType = b.dataset.asset;
        if (!nextType || nextType === prompt.assetType) return;
        promptSubjects[prompt.assetType] = $('#promptSubject').value;
        prompt.assetType = nextType;
        $('#promptSubject').value = promptSubjects[nextType] || '';
        renderPrompt();
      };
    }
    tabsBox?.querySelectorAll('button[data-asset]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.asset === assetType)));
    for (const [id, v] of [['#promptStyle', prompt.style], ['#promptMood', mood], ['#promptPerson', prompt.person]]) $$(`${id} button`).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === v)));
    if ($('#promptLead')) $('#promptLead').textContent = aiAssetUi.lead(assetType);
    if ($('#promptSubject')) $('#promptSubject').placeholder = aiAssetUi.placeholder(assetType);
    if ($('#promptFooterTip')) $('#promptFooterTip').textContent = aiAssetUi.footerTip(assetType);
    if ($('#promptMoodField')) $('#promptMoodField').hidden = !isBg;
    if ($('#promptPersonField')) $('#promptPersonField').hidden = !isBg;
    if ($('#promptRecipeBox')) $('#promptRecipeBox').hidden = !isBg;
    if ($('#promptGenBtn')) {
      $('#promptGenBtn').hidden = !aiEnabledOnServer;
      $('#promptGenBtn').textContent = aiAssetUi.generateBtn(assetType);
    }
    if ($('#promptGenPrivacy')) $('#promptGenPrivacy').hidden = !aiEnabledOnServer;
    $('#promptCopy')?.classList.toggle('primary', !aiEnabledOnServer);
    const jumpBtn = $('#promptJumpUpload');
    if (jumpBtn) {
      jumpBtn.hidden = isBg;
      if (!isBg) jumpBtn.textContent = aiAssetUi.jumpBtn(assetType);
    }
    const subject = $('#promptSubject').value.trim();
    promptSubjects[assetType] = $('#promptSubject').value;
    $('#promptOut').value = buildAssetPrompt({
      assetType,
      style: prompt.style,
      mood,
      person: prompt.person,
      subject,
      hex: String(tokens()[S.mode].ac || '').toUpperCase(),
      lang: prompt.lang,
      buildBgPrompt: buildPrompt,
    });
    $('#promptLang').textContent = prompt.lang === 'en' ? t('换成中文') : t('换成英文');
    const ideas = $('#promptIdeas');
    const presets = AI_ASSET_PRESETS[assetType] || AI_INSPIRATION_CHIPS;
    if (ideas && ideas.dataset.type !== assetType) {
      ideas.dataset.type = assetType;
      ideas.innerHTML = `<span class="lab">${aiStudioText.ideasLab()}</span><div class="ai-idea-chips">${presets.map(ch => `<button type="button" class="ai-idea" data-idea="${ch.id}">${pick(ch.zh, ch.en)}</button>`).join('')}</div>`;
      ideas.onclick = e => {
        const b = e.target.closest('button[data-idea]'); if (!b) return;
        const curList = AI_ASSET_PRESETS[prompt.assetType] || AI_INSPIRATION_CHIPS;
        const ch = curList.find(x => x.id === b.dataset.idea); if (!ch) return;
        $('#promptSubject').value = pick(ch.subjectZh, ch.subjectEn);
        if (ch.style) prompt.style = ch.style;
        if (ch.mood) prompt.mood = ch.mood;
        if (ch.person) prompt.person = ch.person;
        renderPrompt();
      };
    }
    const rBox = $('#promptRecipeBox');
    if (rBox && isBg) {
      const recipe = recommendAiRecipe({ style: prompt.style, mood, subject });
      rBox.innerHTML = `<div class="ai-rec-head"><b>${aiStudioText.recipeTitle()}</b><button type="button" class="btn ai-rec-apply" id="promptApplyRecipe">${aiStudioText.recipeApply()}</button></div>`
        + `<p class="ai-rec-sum"></p>`
        + `<label class="check ai-rec-check"><input type="checkbox" id="promptAutoRecipe"${prompt.autoRecipe ? ' checked' : ''}><span>${aiStudioText.recipeAuto()}</span></label>`;
      rBox.querySelector('.ai-rec-sum').textContent = pick(recipe.summaryZh, recipe.summaryEn);
      rBox.querySelector('#promptAutoRecipe').onchange = e => { prompt.autoRecipe = e.target.checked; };
      rBox.querySelector('#promptApplyRecipe').onclick = () => applyAiRecipeNow(recipe);
    }
    if (isBg) renderAiHistory();
    else if ($('#promptHistory')) $('#promptHistory').hidden = true;
  }
  function renderMcpPanel() {
    const box = $('#promptMcpPanel');
    if (!box || box.childElementCount) return;
    const cards = aiMcpUi.cards();
    const intro = document.createElement('p');
    intro.className = 'ai-mcp-intro';
    intro.innerHTML = aiMcpUi.intro();
    box.appendChild(intro);
    const copyText = async text => {
      const copied = await copyToClipboard(text);
      toast(copied ? aiMcpUi.copiedToast() : aiMcpUi.copyFailedToast());
      return copied;
    };
    for (const card of cards) {
      const art = document.createElement('article');
      art.className = 'ai-mcp-card';
      const head = document.createElement('div');
      head.className = 'ai-mcp-head';
      const title = document.createElement('b');
      title.textContent = card.title;
      if (card.builder) {
        head.append(title);
        const host = document.createElement('div');
        art.append(head, host);
        mountMcpPromptBuilder(host, { lang: LANG, compact: true, onCopy: copyText });
      } else {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'ai-mcp-copy';
        copyBtn.textContent = aiMcpUi.copyLabel();
        copyBtn.onclick = () => copyText(card.text);
        head.append(title, copyBtn);
        const pre = document.createElement('pre');
        pre.className = card.cmd ? 'ai-mcp-pre is-cmd' : 'ai-mcp-pre';
        pre.textContent = card.text;
        art.append(head, pre);
      }
      box.appendChild(art);
    }
    const foot = document.createElement('div');
    foot.className = 'ai-mcp-foot';
    const guideLink = document.createElement('a');
    guideLink.className = 'btn primary';
    guideLink.href = '../help/#mcp';
    guideLink.target = '_blank';
    guideLink.rel = 'noopener';
    guideLink.textContent = aiMcpUi.guideBtn();
    const installLink = document.createElement('a');
    installLink.className = 'btn';
    installLink.href = '../help/#install';
    installLink.target = '_blank';
    installLink.rel = 'noopener';
    installLink.textContent = aiMcpUi.installLink();
    foot.append(guideLink, installLink);
    box.appendChild(foot);
  }
  function setPromptSheetMode(mode) {
    prompt.sheetMode = mode === 'mcp' ? 'mcp' : 'art';
    const isMcp = prompt.sheetMode === 'mcp';
    $$('#promptModeSeg button[data-mode]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === prompt.sheetMode)));
    if ($('#promptArtPanel')) $('#promptArtPanel').hidden = isMcp;
    if ($('#promptMcpPanel')) $('#promptMcpPanel').hidden = !isMcp;
    if (isMcp) renderMcpPanel();
    else renderPrompt();
  }
  const openPrompt = (open, assetType) => {
    let targetMode = prompt.sheetMode || 'art';
    if (open && assetType === 'mcp') {
      targetMode = 'mcp';
    } else if (open && assetType && AI_ASSET_TYPES.some(x => x.id === assetType)) {
      targetMode = 'art';
      if (prompt.assetType !== assetType) {
        promptSubjects[prompt.assetType] = $('#promptSubject').value;
        prompt.assetType = assetType;
        $('#promptSubject').value = promptSubjects[assetType] || '';
      }
    }
    $('#promptSheet').hidden = !open;
    $('#aiPromptTopBtn')?.setAttribute('aria-expanded', String(Boolean(open)));
    if (open) {
      openSheet(false); openDrafts(false); openShortcuts(false);
      setPromptSheetMode(targetMode);
      if (targetMode === 'art') { refreshAiQuota(); $('#promptSubject')?.focus(); }
      else $('#promptModeSeg button[data-mode="mcp"]')?.focus();
    }
  };
  $('#aiPromptTopBtn')?.addEventListener('click', () => {
    const isOpen = !$('#promptSheet').hidden;
    openPrompt(!isOpen);
  });
  $('#promptModeSeg')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (b) setPromptSheetMode(b.dataset.mode);
  });
  $('#promptSwitchMcpBtn')?.addEventListener('click', () => setPromptSheetMode('mcp'));
  $$('[data-ai-open]').forEach(b => { if (!b.textContent.trim()) b.textContent = aiAssetUi.openPromptBtn(); });
  document.addEventListener('click', e => {
    const b = e.target.closest('button[data-ai-open]');
    if (b) openPrompt(true, b.dataset.aiOpen);
  });
  $('#promptClose').onclick = () => openPrompt(false);
  $('#promptSubject').addEventListener('input', renderPrompt);
  for (const [id, key] of [['#promptStyle', 'style'], ['#promptMood', 'mood'], ['#promptPerson', 'person']]) $(id).addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) { prompt[key] = b.dataset.v; renderPrompt(); } });
  $('#promptLang').onclick = () => { prompt.lang = prompt.lang === 'en' ? 'zh' : 'en'; renderPrompt(); };
  $('#promptCopy').onclick = async () => {
    const out = $('#promptOut');
    try { await navigator.clipboard.writeText(out.value); } catch { out.select(); document.execCommand?.('copy'); }
    toast(aiAssetUi.copiedToast(prompt.assetType || 'background'));
  };
  if ($('#promptJumpUpload')) {
    $('#promptJumpUpload').onclick = () => {
      const type = prompt.assetType || 'background';
      openPrompt(false);
      if (type === 'frame') {
        view.tab = 'parts';
        S.customFrame = true;
        render();
        flash($('#frameCustomBox'));
      } else if (type === 'particle') {
        view.tab = 'decor';
        if (S.effects.particles?.kind !== 'custom') {
          const d = E.CUSTOM_PARTICLE_DEFAULTS, old = S.effects.particles;
          S.effects.particles = {
            kind: 'custom',
            asset: null,
            habit: d.habit,
            density: d.density, speed: d.speed, size: d.size, opacity: d.opacity, color: null, where: old ? old.where : 'home',
          };
          commit();
        } else {
          render();
        }
        flash($('#fxCustomBox'));
      } else if (type === 'sticker') {
        view.tab = 'decor';
        render();
        flash($('#stkAdd'));
      } else if (type === 'pet') {
        view.tab = 'decor';
        render();
        flash($('#petBox'));
      }
      toast(aiAssetUi.jumpedToast(type));
    };
  }
  let aiGenerating = false;
  async function generateInSite() {
    if (aiGenerating) return;
    const assetType = prompt.assetType || 'background';
    if (assetType === 'sticker' && S.stickers.length >= E.STICKER_LIMITS.count) {
      toast(t('最多 {n} 个挂件。', { n: E.STICKER_LIMITS.count }));
      return;
    }
    const targetDraftId = draft.id;
    const subject = $('#promptSubject').value.trim();
    const style = prompt.style;
    const person = prompt.person;
    const lang = prompt.lang;
    const autoRecipe = prompt.autoRecipe;
    const draftSwitched = () => draft.id !== targetDraftId;
    const notifySwitched = () => {
      const msg = t('生图已完成，但你已切换到其他草稿，未改动当前草稿。');
      showStatus(msg);
      toast(msg);
    };
    const btn = $('#promptGenBtn'), statusEl = $('#promptGenStatus');
    const mood = prompt.mood ?? (S.mode === 'dark' ? 'dark' : 'light');
    const hex = String(tokens()[S.mode].ac || '#6F8695').toUpperCase();
    const idempotencyKey = `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const showStatus = msg => { statusEl.textContent = msg; statusEl.hidden = !msg; };
    aiGenerating = true;
    btn.disabled = true;
    showStatus(t('正在提交生图请求…'));
    try {
      const url = '../api/ai/jobs';
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', ...emailAuthHeaders(url) },
        body: JSON.stringify({
          assetType,
          subject,
          style,
          mood,
          person,
          hex,
          lang,
          idempotencyKey,
        }),
      });
      const body = (res.headers.get('content-type') || '').includes('json') ? await res.json() : null;
      if (!res.ok) {
        const msg = res.status === 401
          ? t('请先在站点登录后再使用站内直接生图。')
          : body?.message ? t(body.message) : t('站内生图请求失败（{status}）。', { status: res.status });
        showStatus(msg);
        toast(msg);
        return;
      }
      let job = body?.job;
      const deadline = Date.now() + 90_000;
      while (job && (job.status === 'queued' || job.status === 'running')) {
        if (draftSwitched()) { notifySwitched(); refreshAiQuota(); return; }
        if (Date.now() > deadline) {
          const msg = t('等待生图结果超时，请稍后重试或复制提示词到外部绘图工具。');
          showStatus(msg);
          toast(msg);
          return;
        }
        showStatus(aiAssetUi.generatingStatus(assetType));
        await new Promise(r => setTimeout(r, 1500));
        if (draftSwitched()) { notifySwitched(); refreshAiQuota(); return; }
        const pollUrl = `../api/ai/jobs/${encodeURIComponent(job.id)}`;
        const pollRes = await fetch(pollUrl, { cache: 'no-store', credentials: 'same-origin', headers: emailAuthHeaders(pollUrl) });
        const pollBody = (pollRes.headers.get('content-type') || '').includes('json') ? await pollRes.json() : null;
        if (!pollRes.ok) {
          const msg = pollBody?.message ? t(pollBody.message) : t('站内生图请求失败（{status}）。', { status: pollRes.status });
          showStatus(msg);
          toast(msg);
          return;
        }
        job = pollBody?.job;
      }
      if (!job || job.status !== 'succeeded' || !job.imageUrl) {
        const msg = job?.errorMessage ? t(job.errorMessage) : t('站内生图请求失败（{status}）。', { status: 502 });
        showStatus(msg);
        toast(msg);
        return;
      }
      if (draftSwitched()) { notifySwitched(); refreshAiQuota(); return; }
      const imgUrl = '../' + job.imageUrl;
      const imgRes = await fetch(imgUrl, { cache: 'no-store', credentials: 'same-origin', headers: emailAuthHeaders(imgUrl) });
      if (!imgRes.ok) {
        const msg = t('已生成背景图，但载入失败。');
        showStatus(msg);
        toast(msg);
        return;
      }
      const blob = await imgRes.blob();
      if (draftSwitched()) { notifySwitched(); refreshAiQuota(); return; }
      const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/jpeg' ? 'jpg' : 'png';
      const file = new File([blob], `ai-${assetType}.${ext}`, { type: blob.type || 'image/png' });
      let didCut = false;
      if (assetType === 'background') {
        const img = await imageFromBlob(file);
        if (draftSwitched()) { pruneUnusedResources(); notifySwitched(); refreshAiQuota(); return; }
        useImage(img, null);
        setBgSource('upload');
        const subjectLabel = subject.slice(0, 14) || `#${aiSessionHistory.length + 1}`;
        aiSessionHistory.unshift({ img, label: subjectLabel });
        const evictedAi = aiSessionHistory.length > 3;
        if (evictedAi) aiSessionHistory.pop();
        if (autoRecipe) {
          applyAiRecipeNow(recommendAiRecipe({ style, mood, subject }), true);
        } else {
          commit();
        }
        if (evictedAi) pruneUnusedResources();
        renderAiHistory();
      } else if (assetType === 'frame') {
        const { asset, canvas } = await decorFromBlob(file, 'frame');
        if (draftSwitched()) { pruneUnusedResources(); notifySwitched(); refreshAiQuota(); return; }
        S.frameAsset = asset.key;
        S.customFrame = true;
        S.presentation = E.parsePresentation({ ...presentationNow(), frame: 'custom', frameImage: `frame.${asset.ext}`, frameSlice: S.frameSlice });
        view.tab = 'parts';
        commit();
        if (plainFrameCenter(canvas)) {
          const cut = await assetFromCanvas(cutFrameCenter(canvas), 'frame');
          if (!draftSwitched()) {
            S.frameAsset = cut.key;
            S.presentation = E.parsePresentation({ ...presentationNow(), frame: 'custom', frameImage: `frame.${cut.ext}`, frameSlice: S.frameSlice });
            commit();
            didCut = true;
          } else {
            pruneUnusedResources();
          }
        }
        if (!draftSwitched()) flash($('#frameCustomBox'));
      } else if (assetType === 'particle') {
        const { asset, canvas } = await decorFromBlob(file, 'particle');
        if (draftSwitched()) { pruneUnusedResources(); notifySwitched(); refreshAiQuota(); return; }
        const d = E.CUSTOM_PARTICLE_DEFAULTS, old = S.effects.particles;
        S.effects.particles = {
          kind: 'custom',
          asset: asset.key,
          habit: old?.kind === 'custom' ? (old.habit || d.habit) : d.habit,
          density: d.density, speed: d.speed, size: d.size, opacity: d.opacity, color: null, where: old ? old.where : 'home',
        };
        view.tab = 'decor';
        if (S.effects.particles.where === 'home') showScene('home');
        commit();
        if (plainBackdrop(canvas)) {
          const cut = await assetFromCanvas(cutBackdrop(canvas), 'particle');
          if (!draftSwitched() && S.effects.particles?.kind === 'custom') { S.effects.particles.asset = cut.key; commit(); didCut = true; }
          else if (draftSwitched()) pruneUnusedResources();
        }
        if (!draftSwitched()) flash($('#fxCustomBox'));
      } else if (assetType === 'sticker') {
        const { asset, canvas } = await decorFromBlob(file, 'sticker');
        if (draftSwitched()) { pruneUnusedResources(); notifySwitched(); refreshAiQuota(); return; }
        const anchor = S.stickers.some(x => x.anchor === 'composer') ? 'corner' : 'composer';
        S.stickers.push({ asset: asset.key, anchor, layer: 'front', size: Math.min(120, E.STICKER_MAX_SIZE[anchor]), x: 0, y: 0, opacity: 1, where: 'home', flip: false });
        view.tab = 'decor';
        showScene('home');
        commit();
        if (plainBackdrop(canvas)) {
          const cut = await assetFromCanvas(cutBackdrop(canvas), 'sticker');
          if (!draftSwitched() && S.stickers.length) {
            S.stickers[S.stickers.length - 1].asset = cut.key;
            commit();
            didCut = true;
          } else if (draftSwitched()) {
            pruneUnusedResources();
          }
        }
        if (!draftSwitched()) flash($('#stkList'));
      } else if (assetType === 'pet') {
        const { asset, canvas } = await decorFromBlob(file, 'pet');
        if (draftSwitched()) { pruneUnusedResources(); notifySwitched(); refreshAiQuota(); return; }
        S.pet = { asset: asset.key, name: S.pet?.name || '', description: S.pet?.description || '' };
        view.tab = 'decor';
        commit();
        if (plainBackdrop(canvas)) {
          const cut = await assetFromCanvas(cutBackdrop(canvas), 'pet');
          if (!draftSwitched() && S.pet) { S.pet.asset = cut.key; commit(); didCut = true; }
          else if (draftSwitched()) pruneUnusedResources();
        }
        if (!draftSwitched()) flash($('#petBox'));
      }
      if (body?.quota && $('#promptQuota')) {
        $('#promptQuota').textContent = aiStudioText.quotaLine(body.quota.remaining, body.quota.limit);
        $('#promptQuota').hidden = false;
      } else {
        refreshAiQuota();
      }
      showStatus('');
      openPrompt(false);
      toast(aiAssetUi.generatedToast(assetType, didCut));
    } catch {
      const msg = t('站内生图请求失败（{status}）。', { status: 0 });
      showStatus(msg);
      toast(msg);
    } finally {
      aiGenerating = false;
      btn.disabled = false;
    }
  }
  function setBgSource(src) {
    const mode = ['tpl', 'upload', 'pattern'].includes(src) ? src : 'tpl';
    $$('#bgSourceSeg button[data-bg-src]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.bgSrc === mode)));
    $$('.bg-source-pane[data-bg-pane]').forEach(p => { p.hidden = p.dataset.bgPane !== mode; });
  }
  function syncBgSourceFromState() {
    if (typeof S.tpl === 'string' && S.tpl.startsWith('pattern:')) setBgSource('pattern');
    else if (S.img && !S.tpl) setBgSource('upload');
    else setBgSource('tpl');
  }
  $('#bgSourceSeg')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-bg-src]');
    if (b) setBgSource(b.dataset.bgSrc);
  });
  $('#promptGenBtn').onclick = generateInSite;
  $$('#startRow .start').forEach(b => b.onclick = () => {
    const k = b.dataset.start;
    if (k === 'pick') { setBgSource('upload'); $('#pick').click(); }
    else if (k === 'tpl') { setBgSource('tpl'); flash($('#tpls')); }
    else if (k === 'pattern') { setBgSource('pattern'); flash($('#pats')); }
    else openPrompt(true);
  });
  $('#fixAll').onclick = () => { fixAll(); renderChecks(); };

  $('#pick').onclick = () => $('#file').click();
  $('#file').onchange = e => { const f = e.target.files[0]; if (f) { setBgSource('upload'); takeFile(f); } e.target.value = ''; };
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

  $('#tName').oninput = e => { S.name = e.target.value; S.nameEdited = !!e.target.value.trim(); scheduleSave(); };
  $('#tName').onchange = () => commit();
  $('#tAuthor').oninput = e => { S.author = e.target.value; scheduleSave(); };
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
    if (h.aiGenerate) {
      aiEnabledOnServer = true;
      $('#promptGenBtn').hidden = false;
      $('#promptGenPrivacy').hidden = false;
      $('#promptCopy').classList.remove('primary');
    }
    $('#toSubmit').onclick = async () => {
      if (!canExport()) return;
      const all = tokens();
      const left = ['light', 'dark'].reduce((n, v) => n + HS.check(all[v]).filter(c => !c.pass).length, 0);
      if (left) { toast(t('还有 {n} 项可读性没通过，先点右上角的可读性徽章修好再投稿。', { n: left })); return; }
      try { await D.putInbox(await buildZip(), 'pack'); location.href = '../submit/?from=studio'; }
      catch (e) { toast(t('没能把主题包交给投稿页：{error}。可以先下载 .zip，再在投稿页选择它。', { error: e.message })); }
    };
  }).catch(() => {});
  $('#tLicense').onchange = e => { S.license = e.target.value; commit(); };
  $('#dlZip').onclick = downloadZip;
  const posterBtn = $('#dlPoster');
  if (posterBtn) {
    posterBtn.textContent = phase8Text.posterBtn();
    posterBtn.onclick = async () => {
      if (!canExport()) return;
      posterBtn.disabled = true;
      try {
        const img = currentImg();
        const fx = effectsNow();
        const pres = resolvedPresentation();
        const tags = [
          S.mode === 'dark' ? t('深色') : t('浅色'),
          ...(fx.particles ? [t(E.PARTICLE_DEFAULTS[fx.particles.kind]?.label || '动效')] : []),
          ...(pres?.frame && pres.frame !== 'none' ? [studioExtraText.frameTag()] : []),
        ];
        const blob = await renderThemePoster({
          name: themeName(),
          author: S.author.trim(),
          tags,
          tokens: tokens(),
          picture: img ? img.el : null,
          layout: img ? { fx: S.fx, fy: S.fy, zoom: S.zoom } : null,
          code: shareCode(),
          lang: LANG,
        });
        const filename = (themeName().replace(/[\\/:*?"<>|·\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'theme') + '-poster.png';
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast(phase8Text.posterDone());
      } catch {
        toast(phase8Text.posterFail());
      } finally {
        posterBtn.disabled = false;
      }
    };
  }
  const gachaBtn = $('#gachaSkinBtn');
  if (gachaBtn) {
    gachaBtn.textContent = phase8Text.gachaBtn();
    gachaBtn.title = phase8Text.gachaTitle();
    const GACHA_ARCHETYPES = [
      { mode: 'dark', nh: 238, nc: 0.014, ah: 44, acc: 0.125, profile: 'retro', frame: 'baroque', finish: 'metallic', atmos: 'polar-aurora', pats: ['damask', 'starchart', 'mesh'] },
      { mode: 'light', nh: 36, nc: 0.011, ah: 350, acc: 0.115, profile: 'vivid', frame: 'botanical', finish: 'flat', atmos: 'sakura-flurry', pats: ['washi', 'floral', 'clouds'] },
      { mode: 'dark', nh: 175, nc: 0.015, ah: 162, acc: 0.135, profile: 'glass', frame: 'wave', finish: 'glow', atmos: 'summer-fireflies', pats: ['mesh', 'seigaiha', 'contour'] },
      { mode: 'dark', nh: 262, nc: 0.016, ah: 198, acc: 0.155, profile: 'neon', frame: 'circuit', finish: 'glow', atmos: 'misty-drizzle', pats: ['mesh', 'contour', 'terrazzo'] },
      { mode: 'light', nh: 86, nc: 0.009, ah: 152, acc: 0.105, profile: 'paper', frame: 'icecrack', finish: 'flat', atmos: 'ink-cranes', pats: ['washi', 'lattice', 'contour'] },
      { mode: 'dark', nh: 28, nc: 0.013, ah: 34, acc: 0.13, profile: 'paper', frame: 'cloud', finish: 'metallic', atmos: 'lantern-night', pats: ['fans', 'damask', 'terrazzo'] },
      { mode: 'dark', nh: 215, nc: 0.012, ah: 28, acc: 0.12, profile: 'soft', frame: 'lace', finish: 'metallic', atmos: 'hearth-snow', pats: ['glow', 'mesh', 'starchart'] },
      { mode: 'light', nh: 62, nc: 0.01, ah: 138, acc: 0.11, profile: 'natural', frame: 'vine', finish: 'flat', atmos: 'meadow-breeze', pats: ['contour', 'terrazzo', 'washi'] },
    ];
    let lastGacha = -1;
    gachaBtn.onclick = async () => {
      gachaBtn.disabled = true;
      try {
        let idx = Math.floor(Math.random() * GACHA_ARCHETYPES.length);
        if (idx === lastGacha) idx = (idx + 1) % GACHA_ARCHETYPES.length;
        lastGacha = idx;
        const arch = GACHA_ARCHETYPES[idx];
        const jitter = () => Math.round((Math.random() - 0.5) * 18);
        const nh = (arch.nh + jitter() + 360) % 360;
        const ah = (arch.ah + jitter() + 360) % 360;
        Object.assign(S, { mode: arch.mode, nh, nc: arch.nc, ah, acc: arch.acc, ov: { light: {}, dark: {} }, nameEdited: false, name: '' });
        tokCache.key = null;
        startProfile(arch.profile, { commit: false });
        const basePres = resolvedPresentation() || E.presentationForProfile(arch.profile);
        S.customFrame = false;
        S.presentation = E.parsePresentation({ ...basePres, frame: arch.frame, ornamentFinish: arch.finish, ornamentStrength: 0.85 });
        S.cssDraft = S.presentation.css;
        S.style = { ...S.style, syntax: true, details: true, accentActive: true };
        const preset = E.ATMOSPHERE_PRESETS.find(x => x.id === arch.atmos) || null;
        if (preset) {
          if (S.style.profile) S.style.customize = { ...S.style.customize, effects: true };
          S.effects = {
            particles: preset.effects.particles ? structuredClone(preset.effects.particles) : null,
            second: preset.effects.second ? structuredClone(preset.effects.second) : null,
            wind: preset.effects.wind ? structuredClone(preset.effects.wind) : null,
            motion: preset.effects.motion ? structuredClone(preset.effects.motion) : { drift: 0, parallax: 0 },
          };
          secondOpen = Boolean(S.effects.second);
        }
        const patId = arch.pats[Math.floor(Math.random() * arch.pats.length)];
        const c = document.createElement('canvas'); c.width = PATTERN_W; c.height = PATTERN_H;
        patSeed = (patSeed * 7919 + 13) % 100003;
        paintPattern(patId, c, patternColors(tokens()[S.mode]), patSeed, patScale);
        const blob = await new Promise(res => c.toBlob(res, 'image/webp', 0.9));
        if (blob) {
          const img = await imageFromBlob(blob);
          Object.assign(S, { img: img.key, useImage: true, tpl: 'pattern:' + patId, fx: 0.5, fy: 0.5, zoom: 1, blur: 0, read: { light: 0.72, dark: 0.72 }, lift: { light: {}, dark: {} } });
          setBgSource('pattern');
        }
        for (const v of ['light', 'dark']) {
          const { tokens: fixed, changed } = HS.repair(tokens()[v], v);
          for (const k of changed) S.ov[v][k] = fixed[k];
          tokCache.key = null;
          if (currentImg()) fitRegions(v);
        }
        showScene('home');
        commit();
        const patObj = PATTERNS.find(p => p.id === patId);
        toast(phase8Text.gachaDone(patObj ? patDisplayName(patObj) : patId, preset ? atmosText.name(preset) : ''));
      } catch (e) {
        toast(e.message || t('这张图没能处理，请换一张试试。'));
      } finally {
        gachaBtn.disabled = false;
      }
    };
  }
  $('#pickZip').onclick = () => $('#zipFile').click();
  $('#zipFile').onchange = e => { const f = e.target.files[0]; if (f) importZip(f); e.target.value = ''; };

  async function copy(text, done) {
    if (!canExport()) return;
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { toast(t('浏览器不允许直接复制，已选中文字，请按 Ctrl+C。')); }
  }
  $('#copyCode').onclick = () => { if (!canExport()) return; $('#codeOut').select(); copy($('#codeOut').value, t('主题码已复制，发给朋友就能看到同一套配色。')); };
  $('#copyKit').onclick = () => copy($('#kitOut').textContent, t('配置已复制。'));
  $('#copyJson').onclick = () => copy($('#jsonView').textContent, t('theme.json 已复制。'));
  $('#applyCode').onclick = async () => {
    let next;
    try { next = stateFromCode($('#codeIn').value); } catch (e) { toast(t(e.message || '主题码读不出来，请检查是否复制完整。')); return; }
    await startDraft(next); $('#codeIn').value = '';
    toast(t('已用主题码新建一份草稿，原来的草稿还在“草稿”里。主题码不含图片，可以再放一张自己的图。'));
  };
  $('#copyLink').onclick = () => { if (!canExport()) return; $('#linkOut').select(); copy($('#linkOut').value, LOCAL_SITE ? t('链接已复制。这是你电脑上的本地网站，链接只能在本机打开。') : t('链接已复制，发给别人就能打开这套配色的主题页。')); };
  $('#draftsBtn').onclick = () => openDrafts($('#draftsSheet').hidden);
  $('#draftsClose').onclick = () => openDrafts(false);
  $('#newDraft').onclick = async () => { await startDraft(stateFromImage(await ensureTemplate('dawn'), 'dawn')); openDrafts(false); toast(t('已新建草稿。原来的草稿还在“草稿”里。')); };
  $('#langSwitch a')?.addEventListener('click', async e => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); await saveDraft();
    const url = new URL(location.href); url.searchParams.set('lang', LANG === 'en' ? 'zh' : 'en'); location.href = url.href;
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { openSheet(false); openDrafts(false); openPrompt(false); openShortcuts(false); if (view.focus) { view.focus = false; render(); $('#focusPreview').focus(); } }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  });

  // scale the 1200×760 preview into the stage (single or dual side-by-side light+dark view)
  function fit() {
    const r = stage.getBoundingClientRect();
    const inner = $('#stageInner');
    const twinHost = $('#stageTwin');
    if (dualView && ccTwin && twinHost) {
      const gap = 14;
      const s = Math.max(0.1, Math.min((r.width - 24 - gap) / (W * 2), (r.height - 44) / H));
      inner.style.width = W * s + 'px'; inner.style.height = H * s + 'px';
      twinHost.style.width = W * s + 'px'; twinHost.style.height = H * s + 'px';
      cc.style.transform = `scale(${s})`;
      ccTwin.style.transform = `scale(${s})`;
      inner.dataset.dualTag = S.mode === 'dark' ? phase8Text.dualDark() : phase8Text.dualLight();
      twinHost.dataset.dualTag = S.mode === 'dark' ? phase8Text.dualLight() : phase8Text.dualDark();
    } else {
      const s = Math.max(0.1, Math.min((r.width - 24) / W, (r.height - 24) / H));
      inner.style.width = W * s + 'px'; inner.style.height = H * s + 'px';
      cc.style.transform = `scale(${s})`;
      delete inner.dataset.dualTag;
    }
  }
  new ResizeObserver(fit).observe(stage);
  new ResizeObserver(() => renderFocus()).observe(focus);
  installDockResize($('.work'), $('.panel'), $('#dockResize'), {
    side: { name: t('调整工具区宽度'), hint: t('拖动或用左右方向键调整工具区宽度；双击或 Home 恢复默认') },
    dock: { name: t('调整工具区高度'), hint: t('拖动或用上下方向键调整工具区高度；双击或 Home 恢复默认') },
  });

  /* ── boot ────────────────────────────────────────────── */
  // Entry links: ?theme=<id> (以此制作), #code=HS1-… (theme code links), ?from=inbox
  // (a picture from the home page), ?draft=<id>. Anything that brings a theme in
  // starts a new draft; otherwise the most recent draft opens.
  (async () => {
    // Capture the entry URL before draft initialization replaces it with ?draft=.
    const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
    const aiParam = q.get('ai');
    if (aiParam === 'mcp') openPrompt(true, 'mcp');
    await preloadTemplates();
    dbOk = await D.available();
    if (dbOk) { try { await migrateLegacyDraft(); } catch { /* keep going */ } }
    const requestedProfile = E.parseUiProfile(q.get('profile'));
    const patParam = q.get('pattern');
    const validPattern = patParam && PATTERNS.some(p => p.id === patParam) ? patParam : null;
    let opened = false;
    let applyPattern = false;
    try {
      if (q.get('theme')) {
        opened = await openFromCatalog(q.get('theme'));
        // A profile link starts from this successfully imported new draft only.
        // Failed imports must never apply a URL choice to a recovered old draft.
        if (opened && requestedProfile) { startProfile(requestedProfile); await saveDraft(); }
        applyPattern = Boolean(opened && validPattern);
      }
      else if (h.get('code')) { await startDraft(stateFromCode(h.get('code'))); opened = true; applyPattern = Boolean(validPattern); toast(t('已用链接里的配色新建一份草稿。')); }
      else if (q.get('from') === 'inbox') { opened = await openFromInbox(); applyPattern = Boolean(opened && validPattern); }
      else if (q.get('draft')) { opened = await openDraft(q.get('draft')); applyPattern = Boolean(opened && validPattern); }
      else if (requestedProfile) {
        await startDraft(stateFromImage(await ensureTemplate('dawn'), 'dawn'));
        startProfile(requestedProfile);
        await saveDraft();
        opened = true;
        applyPattern = Boolean(validPattern);
      }
      else if (validPattern) {
        await startDraft(stateFromImage(await ensureTemplate('dawn'), 'dawn'));
        opened = true;
        applyPattern = true;
      }
    } catch (e) { toast(t(e.message)); }
    if (!opened && dbOk) { const list = await D.listDrafts(); if (list.length) opened = await openDraft(list[0].id); }
    if (!opened) await startDraft(stateFromImage(await ensureTemplate('dawn'), 'dawn'));
    if (applyPattern && validPattern) {
      setBgSource('pattern');
      await usePattern(validPattern, false);
    }
    render(); fit(); refreshDraftCount();
    if (aiParam && aiParam !== 'mcp') openPrompt(true, AI_ASSET_TYPES.some(x => x.id === aiParam) ? aiParam : 'background');
  })();
})();
