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
];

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
function finish(x, w, h, c, r, { light = 0.6, grain = 0.05 } = {}) {
  const lx = w * (0.15 + r() * 0.7), ly = -h * 0.1;
  const g = x.createRadialGradient(lx, ly, 0, lx, ly, h * 1.3);
  g.addColorStop(0, css(c.light, 0.35 * light)); g.addColorStop(0.5, css(c.light, 0.08 * light)); g.addColorStop(1, css(c.light, 0));
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const v = x.createRadialGradient(w / 2, h * 0.45, h * 0.35, w / 2, h * 0.5, h * 1.05);
  v.addColorStop(0, css(c.shade, 0)); v.addColorStop(1, css(c.shade, c.dark ? 0.55 : 0.28));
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
  /** Soft pools of the accent and its neighbours, out of focus: a calm modern ground. */
  glow(x, w, h, c, r) {
    ground(x, w, h, c, 0.4);
    const small = document.createElement('canvas'); small.width = w / 8; small.height = h / 8;
    const s = small.getContext('2d');
    const tones = [c.ac, hue(c.ac, 38), hue(c.ac, -46), mix(c.ac, c.dark ? [255, 255, 255] : c.bg, 0.4), hue(c.ac, 160)];
    for (let i = 0; i < 7; i++) {
      const px = r() * small.width, py = r() * small.height, rad = (0.25 + r() * 0.4) * small.width, tone = tones[i % tones.length];
      const g = s.createRadialGradient(px, py, 0, px, py, rad);
      const a = (c.dark ? 0.42 : 0.3) * (i === 4 ? 0.4 : 1);
      g.addColorStop(0, css(tone, a)); g.addColorStop(1, css(tone, 0));
      s.fillStyle = g; s.fillRect(0, 0, small.width, small.height);
    }
    x.save(); x.filter = `blur(${(40 * x.getTransform().a).toFixed(2)}px)`; x.drawImage(small, -60, -60, w + 120, h + 120); x.restore();
    // A few fine arcs, like light caught on glass.
    x.strokeStyle = css(c.light, c.dark ? 0.12 : 0.35); x.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) { x.beginPath(); x.ellipse(w * (0.3 + r() * 0.4), h * (0.4 + r() * 0.3), w * (0.35 + i * 0.12), h * (0.22 + i * 0.08), -0.25, 0, Math.PI * 2); x.stroke(); }
    finish(x, w, h, c, r, { light: 0.4, grain: 0.06 });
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

  /** A cracked-ice window lattice (冰裂纹): random straight cuts, each pane its own tint of paper. */
  lattice(x, w, h, c, r) {
    ground(x, w, h, c);
    const polys = [];
    const split = (poly, depth) => {
      const area = Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
      if (depth > 9 || area < 26000 + r() * 30000) { polys.push(poly); return; }
      // A cut through a point inside, at a random slant.
      const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length + (r() - 0.5) * 60, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length + (r() - 0.5) * 60;
      const ang = r() * Math.PI, nx = Math.cos(ang), ny = Math.sin(ang);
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
    for (const poly of polys) {
      const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
      const inset = poly.map(([px, py]) => { const dx = cx - px, dy = cy - py, d = Math.hypot(dx, dy) || 1; return [px + dx / d * 7, py + dy / d * 7]; });
      x.beginPath(); inset.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath();
      const tint = mix(c.panel, c.light, r() * 0.35);
      const g = x.createLinearGradient(cx - 120, cy - 120, cx + 120, cy + 120);
      g.addColorStop(0, css(tint, c.dark ? 0.16 : 0.55)); g.addColorStop(1, css(tint, c.dark ? 0.04 : 0.2));
      x.fillStyle = g; x.fill();
      x.strokeStyle = css(c.ink, 0.22); x.lineWidth = 1.2; x.stroke();
    }
    // The wooden bars between the panes.
    x.lineJoin = 'round';
    for (const poly of polys) {
      x.beginPath(); poly.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath();
      x.strokeStyle = css(c.ink2, c.dark ? 0.55 : 0.5); x.lineWidth = 9; x.stroke();
      x.strokeStyle = css(c.ink, 0.35); x.lineWidth = 1.4; x.stroke();
    }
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

  /** An antique star chart: rings and meridians, the ecliptic, constellations and a field of stars. */
  starchart(x, w, h, c, r) {
    ground(x, w, h, c);
    const cx = w * (0.55 + (r() - 0.5) * 0.2), cy = h * 0.52, R = h * 0.62;
    for (let i = 0; i < 900; i++) {
      const px = r() * w, py = r() * h, s = r();
      x.beginPath(); x.arc(px, py, s < 0.97 ? 0.6 + s * 0.9 : 2 + s, 0, Math.PI * 2); x.fillStyle = css(c.dark ? c.light : c.ink, 0.15 + 0.5 * s * s); x.fill();
    }
    x.strokeStyle = css(c.ink, 0.56); x.lineWidth = 1.8;
    for (const k of [1, 0.985, 0.72, 0.44]) { x.beginPath(); x.arc(cx, cy, R * k, 0, Math.PI * 2); x.stroke(); }
    x.lineWidth = 1; x.strokeStyle = css(c.ink, 0.32);
    for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12; x.beginPath(); x.moveTo(cx + Math.cos(a) * R * 0.44, cy + Math.sin(a) * R * 0.44); x.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); x.stroke(); }
    for (let i = 0; i < 180; i++) { const a = (i * Math.PI) / 90, l = i % 5 ? 10 : 22; x.beginPath(); x.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); x.lineTo(cx + Math.cos(a) * (R - l), cy + Math.sin(a) * (R - l)); x.stroke(); }
    x.setLineDash([6, 10]); x.strokeStyle = css(c.ink, 0.5); x.lineWidth = 1.5;
    x.beginPath(); x.ellipse(cx, cy, R * 0.86, R * 0.36, -0.42, 0, Math.PI * 2); x.stroke(); x.setLineDash([]);
    // Constellations: a few chains of stars with their lines.
    for (let k = 0; k < 7; k++) {
      let px = r() * w, py = r() * h; const pts = [[px, py]];
      for (let i = 0; i < 3 + Math.floor(r() * 4); i++) { px += (r() - 0.4) * 160; py += (r() - 0.5) * 140; pts.push([px, py]); }
      x.strokeStyle = css(c.ink, 0.55); x.lineWidth = 1.3; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke();
      for (const [a, b] of pts) {
        const s = 3 + r() * 5;
        x.beginPath(); x.moveTo(a, b - s); x.lineTo(a + s * 0.25, b - s * 0.25); x.lineTo(a + s, b); x.lineTo(a + s * 0.25, b + s * 0.25); x.lineTo(a, b + s); x.lineTo(a - s * 0.25, b + s * 0.25); x.lineTo(a - s, b); x.lineTo(a - s * 0.25, b - s * 0.25); x.closePath();
        x.fillStyle = css(c.ink, 0.9); x.fill();
      }
    }
    finish(x, w, h, c, r, { light: 0.5 });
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
