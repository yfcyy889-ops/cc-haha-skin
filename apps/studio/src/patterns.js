/* Original procedural backgrounds drawn from a theme's own colours, for people
 * without a picture of their own: classic wallpaper and textile patterns
 * (damask, seigaiha waves, a cracked-ice lattice, art deco fans, a floral
 * line drawing, auspicious clouds), an antique star chart and a soft glow.
 *
 * Every pattern is drawn on a 2400×1500 page from a seed, in low contrast
 * on the theme's ground colour, so text set over it stays easy to read; the
 * studio's readability checks still measure the result like any picture.
 * No third-party imagery: everything here is drawn with canvas paths. */

export const PATTERNS = [
  { id: 'glow', label: '光晕' },
  { id: 'damask', label: '大马士革' },
  { id: 'seigaiha', label: '青海波' },
  { id: 'lattice', label: '冰裂窗棂' },
  { id: 'fans', label: '扇贝' },
  { id: 'floral', label: '花草线描' },
  { id: 'clouds', label: '祥云' },
  { id: 'starchart', label: '星图' },
  { id: 'mesh', zh: '弥散极光', en: 'Mesh aura' },
  { id: 'contour', zh: '地形等高线', en: 'Contour lines' },
  { id: 'washi', zh: '和纸纤维', en: 'Washi paper' },
  { id: 'terrazzo', zh: '水磨石韵', en: 'Terrazzo' },
];

export const patternTitle = (p, lang = 'zh') => (p?.zh ? (lang === 'en' ? p.en : p.zh) : p?.label || '');

export const PATTERN_W = 2400, PATTERN_H = 1500;

/* ── colour ── */
const rgb = hex => { const n = parseInt(String(hex).replace('#', '').slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const lum = c => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
function hue(c, deg) {
  let [r, g, b] = c.map(v => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min; s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = (max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
  }
  h = (h + deg / 360 + 1) % 1;
  if (!s) return [l, l, l].map(v => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => Math.round(v * 255));
}

/** The few colours a pattern is drawn with, from a theme's tokens. */
export function patternColors(T) {
  const bg = rgb(T.bg), ac = rgb(T.ac), t1 = rgb(T.t1), s1 = rgb(T.s1);
  const dark = lum(bg) < 0.4;
  const deep = dark ? [0, 0, 0] : t1;
  return {
    dark, bg, ac,
    ground: [mix(bg, ac, dark ? 0.1 : 0.05), mix(bg, deep, dark ? 0.35 : 0.08)],
    panel: mix(bg, s1, 0.6),
    ink: mix(bg, ac, dark ? 0.5 : 0.5),
    ink2: mix(bg, dark ? [255, 255, 255] : t1, dark ? 0.14 : 0.18),
    light: mix(bg, dark ? mix(ac, [255, 255, 255], 0.4) : [255, 255, 255], dark ? 0.32 : 0.7),
    shade: mix(bg, deep, dark ? 0.5 : 0.14),
  };
}

/* ── shared strokes ── */
function rnd(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function ground(x, w, h, c, angle = 0) {
  const g = x.createLinearGradient(0, 0, Math.sin(angle) * w * 0.3, h);
  g.addColorStop(0, css(c.ground[0])); g.addColorStop(1, css(c.ground[1]));
  x.fillStyle = g; x.fillRect(0, 0, w, h);
}
/** Light from one side, a soft vignette and a little grain: what makes a flat pattern feel printed. */
function finish(x, w, h, c, r, { light = 0.6, grain = 0.05, vignette = 1 } = {}) {
  const lx = w * (0.15 + r() * 0.7), ly = -h * 0.1;
  const g = x.createRadialGradient(lx, ly, 0, lx, ly, h * 1.3);
  g.addColorStop(0, css(c.light, 0.35 * light)); g.addColorStop(0.5, css(c.light, 0.08 * light)); g.addColorStop(1, css(c.light, 0));
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const v = x.createRadialGradient(w / 2, h * 0.45, h * 0.35, w / 2, h * 0.5, h * 1.05);
  v.addColorStop(0, css(c.shade, 0)); v.addColorStop(1, css(c.shade, (c.dark ? 0.55 : 0.28) * vignette));
  x.fillStyle = v; x.fillRect(0, 0, w, h);
  if (grain > 0 && typeof document !== 'undefined') {
    const n = document.createElement('canvas'); n.width = n.height = 128;
    const nx = n.getContext('2d'), id = nx.createImageData(128, 128);
    for (let i = 0; i < id.data.length; i += 4) { const v2 = Math.floor(r() * 255); id.data[i] = id.data[i + 1] = id.data[i + 2] = v2; id.data[i + 3] = 255; }
    nx.putImageData(id, 0, 0);
    x.save(); x.globalAlpha = grain; x.globalCompositeOperation = 'overlay';
    x.fillStyle = x.createPattern(n, 'repeat'); x.fillRect(0, 0, w, h); x.restore();
  }
}
function rosette(x, cx, cy, R, petals, c, alpha) {
  x.save(); x.translate(cx, cy);
  for (let i = 0; i < petals; i++) {
    x.rotate((Math.PI * 2) / petals);
    x.beginPath(); x.ellipse(0, -R * 0.55, R * 0.2, R * 0.48, 0, 0, Math.PI * 2);
    x.fillStyle = css(c, alpha * 0.55); x.fill();
  }
  x.beginPath(); x.arc(0, 0, R * 0.18, 0, Math.PI * 2); x.fillStyle = css(c, alpha); x.fill();
  x.restore();
}

/* ── the patterns ── */
const DRAW = {
  /** Pools of the accent and its neighbouring hues, out of focus, with drifting discs of light: a calm modern ground. */
  glow(x, w, h, c, r) {
    ground(x, w, h, c, 0.4);
    const small = document.createElement('canvas'); small.width = w / 8; small.height = h / 8;
    const s = small.getContext('2d');
    // Neighbouring hues only: opposite hues mixed together turn muddy.
    const lift = t => mix(t, [255, 255, 255], c.dark ? 0.18 : 0.12);
    const tones = [lift(c.ac), lift(hue(c.ac, 22)), lift(hue(c.ac, -18)), mix(c.ac, [255, 255, 255], 0.5), lift(hue(c.ac, 44)), mix(hue(c.ac, -36), c.bg, 0.35)];
    s.globalCompositeOperation = c.dark ? 'lighter' : 'source-over';
    for (let i = 0; i < 8; i++) {
      // Larger pools towards the edges keep the middle, where text sits, calmer.
      const edge = i % 2 ? r() * 0.3 : 0.7 + r() * 0.3;
      const px = (i % 4 < 2 ? edge : 1 - edge) * small.width, py = r() * small.height, rad = (0.3 + r() * 0.35) * small.width, tone = tones[i % tones.length];
      const g = s.createRadialGradient(px, py, 0, px, py, rad);
      const a = c.dark ? 0.3 : 0.42;
      g.addColorStop(0, css(tone, a)); g.addColorStop(0.55, css(tone, a * 0.35)); g.addColorStop(1, css(tone, 0));
      s.fillStyle = g; s.fillRect(0, 0, small.width, small.height);
    }
    x.save(); x.filter = `blur(${(48 * x.getTransform().a).toFixed(2)}px)`; x.drawImage(small, -80, -80, w + 160, h + 160); x.restore();
    // A soft diagonal shaft of light.
    x.save(); x.translate(w * (0.25 + r() * 0.2), 0); x.rotate(0.38);
    const shaft = x.createLinearGradient(-220, 0, 220, 0);
    shaft.addColorStop(0, css(c.light, 0)); shaft.addColorStop(0.5, css(c.light, c.dark ? 0.1 : 0.32)); shaft.addColorStop(1, css(c.light, 0));
    x.fillStyle = shaft; x.fillRect(-220, -200, 440, h * 1.6); x.restore();
    // Discs of out-of-focus light (bokeh), each with a slightly brighter rim.
    const disc = c.dark ? mix(c.light, c.ac, 0.25) : [255, 255, 255];
    for (let i = 0; i < 34; i++) {
      const px = r() * w, py = r() * h, rad = 14 + r() * r() * 90, a = (c.dark ? 0.08 : 0.16) + r() * (c.dark ? 0.14 : 0.22);
      const g = x.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, css(disc, a * 0.55)); g.addColorStop(0.82, css(disc, a * 0.75)); g.addColorStop(0.94, css(disc, a)); g.addColorStop(1, css(disc, 0));
      x.fillStyle = g; x.beginPath(); x.arc(px, py, rad, 0, Math.PI * 2); x.fill();
    }
    // A few fine arcs, like light caught on glass.
    x.strokeStyle = css(c.light, c.dark ? 0.14 : 0.45); x.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) { x.beginPath(); x.ellipse(w * (0.3 + r() * 0.4), h * (0.4 + r() * 0.3), w * (0.35 + i * 0.12), h * (0.22 + i * 0.08), -0.25, 0, Math.PI * 2); x.stroke(); }
    finish(x, w, h, c, r, { light: 0.35, grain: 0.05, vignette: 0.7 });
  },

  /** An ogee lattice of onion-shaped cells, each holding a rosette: the classic damask wallpaper. */
  damask(x, w, h, c, r) {
    ground(x, w, h, c);
    const cw = 220, P = 300, a = cw / 2;
    const line = (x0, sgn, inset) => {
      x.beginPath(); x.moveTo(x0, -P);
      for (let y = -P; y < h + P; y += P) {
        x.bezierCurveTo(x0, y + P * 0.36, x0 + sgn * (a - inset), y + P * 0.18, x0 + sgn * (a - inset), y + P * 0.5);
        x.bezierCurveTo(x0 + sgn * (a - inset), y + P * 0.82, x0, y + P * 0.64, x0, y + P);
      }
    };
    x.lineCap = 'round';
    for (let k = -1, col = 0; k * cw < w + cw; k++, col++) {
      const x0 = k * cw, sgn = col % 2 ? 1 : -1;
      x.strokeStyle = css(c.ink, 0.5); x.lineWidth = 3; line(x0, sgn, 0); x.stroke();
      x.strokeStyle = css(c.ink, 0.28); x.lineWidth = 1.2; line(x0 + sgn * 9, sgn, 18); x.stroke();
    }
    // Rosettes in the cells; small leaves where the lines meet.
    for (let k = 0; k * cw < w + cw; k++) for (let y = -P; y < h + P; y += P) {
      const cx = k * cw + cw / 2 - cw / 2, cy = y + (k % 2 ? P * 0.5 : 0) + P * 0.5;
      rosette(x, cx + cw / 2, cy, 34, 8, c.ink, 0.55);
      x.strokeStyle = css(c.ink, 0.35); x.lineWidth = 1.2;
      x.beginPath(); x.arc(cx + cw / 2, cy, 46, 0, Math.PI * 2); x.stroke();
      for (const d of [-1, 1]) { x.beginPath(); x.ellipse(cx + cw / 2, cy + d * 74, 6, 14, 0, 0, Math.PI * 2); x.fillStyle = css(c.ink, 0.3); x.fill(); }
    }
    finish(x, w, h, c, r);
  },

  /** Overlapping rows of concentric half-circles (seigaiha): the sea in rows of waves. */
  seigaiha(x, w, h, c, r) {
    ground(x, w, h, c);
    const R = 66, rows = Math.ceil(h / (R * 0.5)) + 3;
    for (let row = 0; row < rows; row++) {
      const y = row * R * 0.5 - R, off = row % 2 ? R : 0;
      const depth = row / rows;
      const fillA = mix(c.ground[0], c.ground[1], depth), fillB = mix(fillA, c.ac, c.dark ? 0.08 : 0.05);
      for (let cx = -R + off; cx < w + R * 2; cx += R * 2) {
        x.beginPath(); x.arc(cx, y, R, Math.PI, 0); x.closePath(); x.fillStyle = css(fillA); x.fill();
        for (let i = 4; i >= 1; i--) {
          const rr = R * i / 4.4;
          x.beginPath(); x.arc(cx, y, rr, Math.PI, 0);
          if (i % 2 === 0) { x.closePath(); x.fillStyle = css(fillB); x.fill(); x.beginPath(); x.arc(cx, y, rr, Math.PI, 0); }
          x.strokeStyle = css(c.ink, 0.42 - i * 0.05); x.lineWidth = i === 4 ? 2.2 : 1.2; x.stroke();
        }
      }
    }
    finish(x, w, h, c, r);
  },

  /** A cracked-ice window lattice (冰裂纹): straight cuts across the long side of each pane, wooden bars with a bevel, paper lit from behind. */
  lattice(x, w, h, c, r) {
    ground(x, w, h, c);
    const polys = [];
    const areaOf = poly => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    const split = (poly, depth) => {
      if (depth > 12 || areaOf(poly) < 34000 + r() * 42000) { polys.push(poly); return; }
      // Cut across the pane's longer side, near its middle, so panes stay chunky like real ice-crack joinery.
      const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
      const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2 + (r() - 0.5) * bw * 0.3, cy = (Math.max(...ys) + Math.min(...ys)) / 2 + (r() - 0.5) * bh * 0.3;
      const ang = (bw > bh ? Math.PI / 2 : 0) + (r() - 0.5) * 1.15, nx = Math.cos(ang), ny = Math.sin(ang);
      const side = p => (p[0] - cx) * ny - (p[1] - cy) * nx;
      const a = [], b = [];
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
        (sp >= 0 ? a : b).push(p);
        if (sp * sq < 0) { const t = sp / (sp - sq); const m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; a.push(m); b.push(m); }
      }
      if (a.length < 3 || b.length < 3) { polys.push(poly); return; }
      split(a, depth + 1); split(b, depth + 1);
    };
    split([[-40, -40], [w + 40, -40], [w + 40, h + 40], [-40, h + 40]], 0);
    const path = (poly, dx = 0, dy = 0) => { x.beginPath(); poly.forEach(([px, py], i) => (i ? x.lineTo(px + dx, py + dy) : x.moveTo(px + dx, py + dy))); x.closePath(); };
    // Paper panes, lit from behind: brighter towards one upper corner.
    const lx = w * (0.2 + r() * 0.6), ly = h * 0.15;
    const paper = c.dark ? mix(c.light, c.ac, 0.2) : mix(c.panel, [255, 255, 255], 0.5);
    for (const poly of polys) {
      const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
      const near = 1 - Math.min(1, Math.hypot(cx - lx, cy - ly) / (w * 0.75));
      const a = c.dark ? 0.07 + near * 0.3 + r() * 0.05 : 0.25 + near * 0.4 + r() * 0.12;
      path(poly);
      const g = x.createLinearGradient(cx - 140, cy - 140, cx + 140, cy + 140);
      g.addColorStop(0, css(paper, a)); g.addColorStop(1, css(paper, a * 0.55));
      x.fillStyle = g; x.fill();
    }
    // The wooden bars: a dark body, a shadow below and a highlight above, so they read as joinery rather than lines.
    const wood = c.dark ? mix(c.bg, [0, 0, 0], 0.45) : mix(c.bg, mix(c.ink, [52, 38, 30], 0.55), 0.6);
    x.lineJoin = 'round'; x.lineCap = 'round';
    for (const poly of polys) { path(poly, 2.5, 3); x.strokeStyle = css(c.shade, c.dark ? 0.6 : 0.3); x.lineWidth = 15; x.stroke(); }
    for (const poly of polys) { path(poly); x.strokeStyle = css(wood, c.dark ? 0.95 : 0.74); x.lineWidth = 13; x.stroke(); }
    for (const poly of polys) { path(poly, -1.6, -1.6); x.strokeStyle = css(c.dark ? mix(c.light, c.ac, 0.3) : [255, 255, 255], c.dark ? 0.16 : 0.5); x.lineWidth = 1.6; x.stroke(); }
    for (const poly of polys) { path(poly); x.strokeStyle = css(c.ink, c.dark ? 0.28 : 0.22); x.lineWidth = 1.2; x.stroke(); }
    finish(x, w, h, c, r, { light: 0.8 });
  },

  /** Art deco fans in rows, each with its rays and a gilt rim. */
  fans(x, w, h, c, r) {
    ground(x, w, h, c);
    const R = 80, rows = Math.ceil(h / (R * 0.62)) + 2;
    // Top row first: each lower row tucks its fans over the bases of the row above.
    for (let row = 0; row <= rows; row++) {
      const y = row * R * 0.62, off = row % 2 ? R : 0;
      for (let cx = -R + off; cx < w + R * 2; cx += R * 2) {
        x.beginPath(); x.moveTo(cx, y); x.arc(cx, y, R, Math.PI, 0); x.closePath();
        x.fillStyle = css(mix(c.ground[0], c.ground[1], row / rows)); x.fill();
        x.strokeStyle = css(c.ink, 0.66); x.lineWidth = 2.2; x.stroke();
        x.strokeStyle = css(c.ink, 0.36); x.lineWidth = 1.1;
        for (let i = 1; i < 12; i++) { const a = Math.PI + (i * Math.PI) / 12; x.beginPath(); x.moveTo(cx + Math.cos(a) * R * 0.22, y + Math.sin(a) * R * 0.22); x.lineTo(cx + Math.cos(a) * R * 0.92, y + Math.sin(a) * R * 0.92); x.stroke(); }
        x.beginPath(); x.arc(cx, y, R * 0.22, Math.PI, 0); x.strokeStyle = css(c.ink, 0.6); x.lineWidth = 1.5; x.stroke();
        x.beginPath(); x.arc(cx, y, R * 0.86, Math.PI, 0); x.strokeStyle = css(c.ink, 0.3); x.stroke();
      }
    }
    finish(x, w, h, c, r);
  },

  /** Sprigs of leaves and small flowers, scattered at angles like a printed cotton. */
  floral(x, w, h, c, r) {
    ground(x, w, h, c);
    const cell = 170;
    x.lineCap = 'round';
    for (let gy = -1; gy * cell < h + cell; gy++) for (let gx = -1; gx * cell < w + cell; gx++) {
      const px = gx * cell + (gy % 2 ? cell / 2 : 0) + (r() - 0.5) * 50, py = gy * cell + (r() - 0.5) * 50;
      const s = 0.7 + r() * 0.5, rot = r() * Math.PI * 2;
      x.save(); x.translate(px, py); x.rotate(rot); x.scale(s, s);
      x.strokeStyle = css(c.ink, 0.62); x.lineWidth = 1.8;
      x.beginPath(); x.moveTo(0, 40); x.bezierCurveTo(-6, 14, 8, -6, 2, -34); x.stroke();
      for (const [ly, side] of [[18, 1], [4, -1], [-12, 1]]) {
        x.save(); x.translate(1, ly); x.rotate(side * 0.9);
        x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(side * 6, -6, side * 20, -6, side * 26, 0); x.bezierCurveTo(side * 20, 6, side * 6, 6, 0, 0);
        x.fillStyle = css(c.ink, 0.32); x.fill(); x.stroke();
        x.restore();
      }
      if (r() < 0.7) rosette(x, 2, -38, 13, 5, c.ink, 0.8);
      else { x.beginPath(); x.ellipse(2, -40, 4, 8, 0, 0, Math.PI * 2); x.fillStyle = css(c.ink, 0.45); x.fill(); }
      x.restore();
      if (r() < 0.5) { x.beginPath(); x.arc(px + 60, py + 50, 2.2, 0, Math.PI * 2); x.fillStyle = css(c.ink, 0.35); x.fill(); }
    }
    finish(x, w, h, c, r);
  },

  /** Auspicious clouds (祥云) drifting in staggered rows: lobes with curling ends. */
  clouds(x, w, h, c, r) {
    ground(x, w, h, c);
    const cloud = (cx, cy, s, flip) => {
      x.save(); x.translate(cx, cy); x.scale(flip ? -s : s, s);
      x.beginPath();
      x.moveTo(-120, 20);
      x.bezierCurveTo(-130, -6, -100, -26, -78, -12);
      x.bezierCurveTo(-74, -48, -24, -56, -12, -24);
      x.bezierCurveTo(4, -60, 62, -52, 60, -14);
      x.bezierCurveTo(86, -28, 118, -6, 104, 20);
      x.closePath();
      x.fillStyle = css(mix(c.panel, c.light, 0.3), c.dark ? 0.24 : 0.72); x.fill();
      x.strokeStyle = css(c.ink, 0.62); x.lineWidth = 2.4; x.stroke();
      // The inner curls.
      x.lineWidth = 1.5; x.strokeStyle = css(c.ink, 0.5);
      for (const [sx, sy, rr] of [[-78, -4, 14], [-14, -16, 18], [56, -6, 15]]) {
        x.beginPath();
        for (let t = 0; t < Math.PI * 3.2; t += 0.12) { const rad = rr * (1 - t / (Math.PI * 3.6)); const px = sx + Math.cos(t) * rad, py = sy + Math.sin(t) * rad; t ? x.lineTo(px, py) : x.moveTo(px, py); }
        x.stroke();
      }
      // A tail that curls away.
      x.beginPath(); x.moveTo(-120, 20); x.bezierCurveTo(-150, 24, -170, 8, -160, -6); x.bezierCurveTo(-154, -14, -142, -8, -146, 0); x.stroke();
      x.beginPath(); x.moveTo(-104, 20); x.lineTo(96, 20); x.strokeStyle = css(c.ink, 0.25); x.stroke();
      x.restore();
    };
    let row = 0;
    for (let y = 60; y < h + 120; y += 190, row++) for (let cx = (row % 2 ? 140 : -40) + r() * 40; cx < w + 200; cx += 380 + r() * 60) cloud(cx, y + (r() - 0.5) * 30, 0.75 + r() * 0.4, r() < 0.5);
    finish(x, w, h, c, r);
  },

  /** An antique star chart: a milky way, rings and meridians, the zodiac band and ecliptic, constellations with glowing stars. */
  starchart(x, w, h, c, r) {
    ground(x, w, h, c);
    const cx = w * (0.58 + (r() - 0.5) * 0.16), cy = h * 0.52, R = h * 0.62;
    const starTone = c.dark ? mix(c.ac, [255, 255, 255], 0.7) : mix(c.ac, [0, 0, 0], 0.15);
    const lineTone = c.dark ? mix(c.ac, [255, 255, 255], 0.3) : c.ac;
    // The milky way: a soft band of light across the page, thick with small stars.
    const band = (t, spread) => { const bx = t * w, by = h * 0.92 - t * h * 0.84; return [bx + (r() - 0.5) * spread * 0.4, by + (r() - 0.5) * spread]; };
    const small = document.createElement('canvas'); small.width = w / 8; small.height = h / 8;
    const s = small.getContext('2d');
    for (let i = 0; i < 16; i++) {
      const [bx, by] = band(i / 15, 160), rad = (60 + r() * 70) / 8;
      const g = s.createRadialGradient(bx / 8, by / 8, 0, bx / 8, by / 8, rad);
      g.addColorStop(0, css(c.dark ? mix(c.light, c.ac, 0.4) : c.light, c.dark ? 0.2 : 0.55)); g.addColorStop(1, css(c.light, 0));
      s.fillStyle = g; s.fillRect(0, 0, small.width, small.height);
    }
    x.save(); x.filter = `blur(${(30 * x.getTransform().a).toFixed(2)}px)`; x.drawImage(small, 0, 0, w, h); x.restore();
    const dot = (px, py, rad, a) => { x.beginPath(); x.arc(px, py, rad, 0, Math.PI * 2); x.fillStyle = css(starTone, a); x.fill(); };
    for (let i = 0; i < 1300; i++) { const [px, py] = band(r(), 300); dot(px, py, 0.5 + r() * 1.1, (c.dark ? 0.25 : 0.18) + r() * 0.35); }
    for (let i = 0; i < 1100; i++) { const sz = r(); dot(r() * w, r() * h, sz < 0.96 ? 0.6 + sz * 1.1 : 2 + sz * 1.5, (c.dark ? 0.2 : 0.14) + 0.6 * sz * sz); }
    // A faint glow behind the chart.
    const halo = x.createRadialGradient(cx, cy, 0, cx, cy, R * 1.05);
    halo.addColorStop(0, css(c.ac, c.dark ? 0.12 : 0.06)); halo.addColorStop(1, css(c.ac, 0));
    x.fillStyle = halo; x.fillRect(0, 0, w, h);
    // Rings, the zodiac band with its twelve houses, meridians and degree ticks.
    x.strokeStyle = css(lineTone, c.dark ? 0.42 : 0.42); x.lineWidth = 2;
    for (const k of [1, 0.975, 0.86, 0.835, 0.44]) { x.beginPath(); x.arc(cx, cy, R * k, 0, Math.PI * 2); x.stroke(); }
    x.lineWidth = 1.2; x.strokeStyle = css(lineTone, c.dark ? 0.26 : 0.26);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      x.beginPath(); x.moveTo(cx + Math.cos(a) * R * 0.835, cy + Math.sin(a) * R * 0.835); x.lineTo(cx + Math.cos(a) * R * 0.975, cy + Math.sin(a) * R * 0.975); x.stroke();
      const m = a + Math.PI / 12, gx = cx + Math.cos(m) * R * 0.905, gy = cy + Math.sin(m) * R * 0.905;
      x.save(); x.translate(gx, gy); x.rotate(m + Math.PI / 2);
      x.beginPath(); x.moveTo(0, -9); x.lineTo(6, 0); x.lineTo(0, 9); x.lineTo(-6, 0); x.closePath(); x.fillStyle = css(lineTone, c.dark ? 0.5 : 0.45); x.fill();
      x.beginPath(); x.arc(0, 0, 15, 0, Math.PI * 2); x.stroke();
      x.restore();
    }
    x.setLineDash([2, 9]);
    for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12; x.beginPath(); x.moveTo(cx + Math.cos(a) * R * 0.44, cy + Math.sin(a) * R * 0.44); x.lineTo(cx + Math.cos(a) * R * 0.835, cy + Math.sin(a) * R * 0.835); x.stroke(); }
    x.setLineDash([]);
    for (let i = 0; i < 180; i++) { const a = (i * Math.PI) / 90, l = i % 5 ? 10 : 22; x.beginPath(); x.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); x.lineTo(cx + Math.cos(a) * (R - l), cy + Math.sin(a) * (R - l)); x.stroke(); }
    x.setLineDash([10, 12]); x.strokeStyle = css(c.dark ? mix(c.ac, [255, 255, 255], 0.25) : c.ac, c.dark ? 0.55 : 0.5); x.lineWidth = 2;
    x.beginPath(); x.ellipse(cx, cy, R * 0.8, R * 0.34, -0.42, 0, Math.PI * 2); x.stroke(); x.setLineDash([]);
    // Constellations: chains of stars with their lines; the stars glow.
    const sparkle = (a, b, sz, alpha) => {
      const g = x.createRadialGradient(a, b, 0, a, b, sz * 3.2);
      g.addColorStop(0, css(starTone, alpha * 0.45)); g.addColorStop(1, css(starTone, 0));
      x.fillStyle = g; x.beginPath(); x.arc(a, b, sz * 3.2, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.moveTo(a, b - sz * 1.6); x.lineTo(a + sz * 0.22, b - sz * 0.22); x.lineTo(a + sz * 1.6, b); x.lineTo(a + sz * 0.22, b + sz * 0.22); x.lineTo(a, b + sz * 1.6); x.lineTo(a - sz * 0.22, b + sz * 0.22); x.lineTo(a - sz * 1.6, b); x.lineTo(a - sz * 0.22, b - sz * 0.22); x.closePath();
      x.fillStyle = css(starTone, alpha); x.fill();
    };
    for (let k = 0; k < 8; k++) {
      let px = r() * w, py = r() * h; const pts = [[px, py]];
      for (let i = 0; i < 3 + Math.floor(r() * 4); i++) { px += (r() - 0.4) * 170; py += (r() - 0.5) * 150; pts.push([px, py]); }
      x.strokeStyle = css(lineTone, c.dark ? 0.42 : 0.45); x.lineWidth = 1.4; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke();
      for (const [a, b] of pts) sparkle(a, b, 3 + r() * 4, c.dark ? 0.95 : 0.75);
    }
    finish(x, w, h, c, r, { light: 0.4, vignette: 0.5 });
  },

  /** Flowing multi-anchor organic colour mesh with gossamer prism arcs: editorial & serene. */
  mesh(x, w, h, c, r) {
    ground(x, w, h, c, 0.55);
    const small = document.createElement('canvas'); small.width = w / 8; small.height = h / 8;
    const s = small.getContext('2d');
    const sw = small.width, sh = small.height;
    const palettes = [
      mix(c.ac, [255, 255, 255], c.dark ? 0.14 : 0.08),
      hue(c.ac, 28),
      hue(c.ac, -26),
      mix(hue(c.ac, 54), c.light, 0.28),
      mix(hue(c.ac, -48), c.bg, c.dark ? 0.22 : 0.18),
    ];
    s.globalCompositeOperation = c.dark ? 'screen' : 'source-over';
    for (let i = 0; i < 11; i++) {
      const col = palettes[i % palettes.length];
      const cx = (0.06 + r() * 0.88) * sw, cy = (0.06 + r() * 0.88) * sh;
      const rx = (0.28 + r() * 0.36) * sw, ry = (0.22 + r() * 0.34) * sh;
      const ang = (r() - 0.5) * Math.PI;
      s.save(); s.translate(cx, cy); s.rotate(ang); s.scale(1, ry / rx);
      const g = s.createRadialGradient(0, 0, 0, 0, 0, rx);
      const a = c.dark ? (0.28 + r() * 0.18) : (0.32 + r() * 0.18);
      g.addColorStop(0, css(col, a));
      g.addColorStop(0.55, css(col, a * 0.36));
      g.addColorStop(1, css(col, 0));
      s.fillStyle = g;
      s.beginPath(); s.arc(0, 0, rx, 0, Math.PI * 2); s.fill();
      s.restore();
    }
    x.save(); x.filter = `blur(${(56 * x.getTransform().a).toFixed(2)}px)`; x.drawImage(small, -120, -120, w + 240, h + 240); x.restore();
    // Delicate flowing luminous silk ribbons sweeping gently across the composition.
    x.save();
    for (let k = 0; k < 5; k++) {
      const y0 = h * (0.14 + k * 0.18 + (r() - 0.5) * 0.06);
      const c1y = y0 + (r() - 0.5) * 340, c2y = y0 + (r() - 0.5) * 340;
      const y1 = y0 + (r() - 0.5) * 260;
      const grad = x.createLinearGradient(0, y0, w, y1);
      grad.addColorStop(0, css(c.light, 0));
      grad.addColorStop(0.32, css(k % 2 ? c.light : mix(c.ac, [255, 255, 255], 0.45), c.dark ? 0.14 : 0.24));
      grad.addColorStop(0.7, css(c.light, c.dark ? 0.09 : 0.16));
      grad.addColorStop(1, css(c.light, 0));
      x.strokeStyle = grad; x.lineWidth = 42 + r() * 58;
      x.beginPath(); x.moveTo(-120, y0); x.bezierCurveTo(w * 0.33, c1y, w * 0.66, c2y, w + 120, y1); x.stroke();
      x.strokeStyle = css(c.light, c.dark ? 0.16 : 0.28); x.lineWidth = 1.6;
      x.beginPath(); x.moveTo(-120, y0 - 12); x.bezierCurveTo(w * 0.33, c1y - 14, w * 0.66, c2y + 10, w + 120, y1 - 8); x.stroke();
    }
    x.restore();
    finish(x, w, h, c, r, { light: 0.55, grain: 0.045, vignette: 0.6 });
  },

  /** Topographic elevation contour lines: refined architectural ridge curves around calm peaks. */
  contour(x, w, h, c, r) {
    ground(x, w, h, c, 0.18);
    // Build 4 smooth organic elevation peaks biased toward corners/edges so central reading stays tranquil.
    const peaks = [
      { x: w * (0.12 + r() * 0.18), y: h * (0.16 + r() * 0.22), rx: 460 + r() * 200, ry: 310 + r() * 140, rot: (r() - 0.5) * 1.1, p1: r() * 6, p2: r() * 6 },
      { x: w * (0.76 + r() * 0.18), y: h * (0.18 + r() * 0.26), rx: 520 + r() * 220, ry: 340 + r() * 150, rot: (r() - 0.5) * 1.1, p1: r() * 6, p2: r() * 6 },
      { x: w * (0.64 + r() * 0.24), y: h * (0.72 + r() * 0.18), rx: 540 + r() * 180, ry: 330 + r() * 130, rot: (r() - 0.5) * 1.1, p1: r() * 6, p2: r() * 6 },
      { x: w * (0.18 + r() * 0.2), y: h * (0.74 + r() * 0.16), rx: 420 + r() * 180, ry: 290 + r() * 130, rot: (r() - 0.5) * 1.1, p1: r() * 6, p2: r() * 6 },
    ];
    const linePrimary = c.dark ? mix(c.ac, [255, 255, 255], 0.24) : mix(c.ink, c.ink2, 0.35);
    const lineSubtle = c.dark ? c.ink2 : mix(c.ink2, c.ac, 0.22);
    for (const pk of peaks) {
      // Soft elevation wash underneath each ridge.
      const wash = x.createRadialGradient(pk.x, pk.y, 0, pk.x, pk.y, pk.rx * 1.1);
      wash.addColorStop(0, css(c.ac, c.dark ? 0.11 : 0.08));
      wash.addColorStop(1, css(c.ac, 0));
      x.fillStyle = wash; x.beginPath(); x.arc(pk.x, pk.y, pk.rx * 1.1, 0, Math.PI * 2); x.fill();
      for (let ring = 1; ring <= 14; ring++) {
        const sc = 0.12 + ring * 0.105;
        const major = ring % 4 === 0;
        x.save(); x.translate(pk.x, pk.y); x.rotate(pk.rot);
        x.beginPath();
        const steps = 96;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const wobble = 1 + 0.11 * Math.sin(a * 3 + pk.p1 + ring * 0.14) + 0.065 * Math.cos(a * 5 + pk.p2 - ring * 0.1) + 0.03 * Math.sin(a * 7 + ring * 0.22);
          const px = Math.cos(a) * pk.rx * sc * wobble;
          const py = Math.sin(a) * pk.ry * sc * wobble;
          i === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
        }
        x.closePath();
        x.strokeStyle = css(major ? linePrimary : lineSubtle, major ? (c.dark ? 0.36 : 0.32) : (c.dark ? 0.16 : 0.16));
        x.lineWidth = major ? 2.1 : 1.1;
        x.stroke();
        x.restore();
      }
      // Subtle cartographic summit crosshairs.
      x.strokeStyle = css(linePrimary, c.dark ? 0.44 : 0.4); x.lineWidth = 1.4;
      x.beginPath(); x.moveTo(pk.x - 10, pk.y); x.lineTo(pk.x + 10, pk.y); x.moveTo(pk.x, pk.y - 10); x.lineTo(pk.x, pk.y + 10); x.stroke();
      x.beginPath(); x.arc(pk.x, pk.y, 4, 0, Math.PI * 2); x.stroke();
    }
    finish(x, w, h, c, r, { light: 0.48, grain: 0.04, vignette: 0.72 });
  },

  /** Handmade Japanese washi mulberry paper: organic cloud washes, kozo silk fibres & delicate gold-leaf flecks. */
  washi(x, w, h, c, r) {
    ground(x, w, h, c, 0.25);
    // Soft pulp cloud mottling (sukikomi paper thickness variations).
    const small = document.createElement('canvas'); small.width = w / 10; small.height = h / 10;
    const s = small.getContext('2d');
    for (let i = 0; i < 26; i++) {
      const px = r() * small.width, py = r() * small.height, rad = (0.14 + r() * 0.26) * small.width;
      const tone = i % 3 === 0 ? c.light : i % 3 === 1 ? mix(c.bg, c.ac, 0.14) : c.shade;
      const g = s.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, css(tone, c.dark ? 0.14 : 0.2)); g.addColorStop(1, css(tone, 0));
      s.fillStyle = g; s.fillRect(0, 0, small.width, small.height);
    }
    x.save(); x.filter = `blur(${(24 * x.getTransform().a).toFixed(2)}px)`; x.drawImage(small, -40, -40, w + 80, h + 80); x.restore();
    // Layered curved kozo mulberry fibres.
    x.lineCap = 'round';
    const fibreBright = c.dark ? mix(c.light, [255, 250, 240], 0.45) : [255, 253, 248];
    const fibreSoft = c.dark ? mix(c.ac, c.light, 0.3) : mix(c.ink2, c.ac, 0.28);
    for (let i = 0; i < 420; i++) {
      const px = r() * w, py = r() * h;
      const len = 28 + r() * 145;
      const ang = r() * Math.PI * 2;
      const bend = (r() - 0.5) * len * 0.65;
      const ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len;
      const cx = (px + ex) / 2 - Math.sin(ang) * bend, cy = (py + ey) / 2 + Math.cos(ang) * bend;
      const lightFibre = i % 3 !== 0;
      x.strokeStyle = css(lightFibre ? fibreBright : fibreSoft, lightFibre ? (c.dark ? 0.17 : 0.5) : (c.dark ? 0.22 : 0.2));
      x.lineWidth = 0.9 + r() * 2.2;
      x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(cx, cy, ex, ey); x.stroke();
    }
    // Delicate scattered gold-leaf (kinpaku) & accent foil flecks.
    const foil = c.dark ? mix(c.ac, [242, 214, 140], 0.55) : mix(c.ac, [206, 166, 86], 0.55);
    const foilHi = mix(foil, [255, 248, 224], 0.5);
    for (let i = 0; i < 62; i++) {
      const px = r() * w, py = r() * h;
      const sz = 5 + r() * 18;
      x.save(); x.translate(px, py); x.rotate(r() * Math.PI * 2);
      x.beginPath();
      const sides = 4 + Math.floor(r() * 3);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2 + (r() - 0.5) * 0.45;
        const rad = sz * (0.45 + r() * 0.55);
        k === 0 ? x.moveTo(Math.cos(a) * rad, Math.sin(a) * rad) : x.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      x.closePath();
      x.fillStyle = css(i % 4 === 0 ? foilHi : foil, c.dark ? (0.16 + r() * 0.22) : (0.18 + r() * 0.22));
      x.fill();
      x.restore();
    }
    finish(x, w, h, c, r, { light: 0.58, grain: 0.065, vignette: 0.65 });
  },

  /** Artisanal terrazzo stone: calm mineral ground inlaid with harmonious faceted aggregate chips. */
  terrazzo(x, w, h, c, r) {
    ground(x, w, h, c, 0.12);
    const chipPalette = [
      mix(c.ac, c.bg, c.dark ? 0.35 : 0.45),
      mix(hue(c.ac, 30), c.bg, c.dark ? 0.45 : 0.55),
      mix(hue(c.ac, -28), c.bg, c.dark ? 0.42 : 0.52),
      c.dark ? mix(c.light, c.bg, 0.55) : mix(c.light, c.panel, 0.25),
      mix(c.ink2, c.bg, 0.32),
    ];
    // Jittered cell grid so larger mineral chips stay evenly balanced without harsh clumping.
    const cols = 16, rows = 10, cw = w / cols, ch = h / rows;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        if (r() < 0.22) continue;
        const cx = (gx + 0.18 + r() * 0.64) * cw;
        const cy = (gy + 0.18 + r() * 0.64) * ch;
        const rad = 16 + r() * 34;
        const sides = 5 + Math.floor(r() * 3);
        const col = chipPalette[Math.floor(r() * chipPalette.length)];
        const alpha = c.dark ? (0.28 + r() * 0.26) : (0.34 + r() * 0.28);
        x.save(); x.translate(cx, cy); x.rotate(r() * Math.PI * 2);
        x.beginPath();
        for (let k = 0; k < sides; k++) {
          const a = (k / sides) * Math.PI * 2 + (r() - 0.5) * 0.32;
          const rr = rad * (0.52 + r() * 0.48);
          k === 0 ? x.moveTo(Math.cos(a) * rr, Math.sin(a) * rr) : x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        x.closePath();
        x.fillStyle = css(col, alpha); x.fill();
        x.strokeStyle = css(c.light, c.dark ? 0.08 : 0.24); x.lineWidth = 1.2; x.stroke();
        x.restore();
      }
    }
    // Fine mineral flecks scattered across the polished matrix.
    for (let i = 0; i < 380; i++) {
      const px = r() * w, py = r() * h, sz = 2.5 + r() * 7;
      const col = chipPalette[i % chipPalette.length];
      x.save(); x.translate(px, py); x.rotate(r() * Math.PI);
      x.beginPath(); x.moveTo(-sz, -sz * 0.4); x.lineTo(sz * 0.8, -sz * 0.7); x.lineTo(sz * 0.6, sz * 0.8); x.lineTo(-sz * 0.7, sz * 0.5); x.closePath();
      x.fillStyle = css(col, c.dark ? 0.24 : 0.28); x.fill();
      x.restore();
    }
    finish(x, w, h, c, r, { light: 0.5, grain: 0.05, vignette: 0.62 });
  },
};

/** Paint pattern `id` on a canvas of any size, from colours and a seed; the drawing is laid out on a 2400×1500 page. */
export function paintPattern(id, canvas, colors, seed = 1, zoom = 1) {
  const x = canvas.getContext('2d');
  const k = canvas.width / PATTERN_W;
  // `zoom` shows the middle of the page larger (the studio's small previews), so the motif reads.
  x.save(); x.scale(k * zoom, (canvas.height / PATTERN_H) * zoom);
  x.translate(-(PATTERN_W * (1 - 1 / zoom)) / 2, -(PATTERN_H * (1 - 1 / zoom)) / 2);
  (DRAW[id] || DRAW.glow)(x, PATTERN_W, PATTERN_H, colors, rnd(seed));
  x.restore();
}
