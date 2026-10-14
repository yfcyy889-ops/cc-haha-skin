/* Original procedural backgrounds for the starter templates (no third-party imagery). */
export const HSArt = (() => {
  function rnd(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  function ridge(ctx, w, h, base, amp, r, color, rough) {
    const p = [r() * 6, r() * 6, r() * 6];
    ctx.beginPath(); ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) {
      const t = x / w;
      const y = base - amp * (0.55 * Math.sin(t * 5.1 + p[0]) + 0.3 * Math.sin(t * 11.7 + p[1]) + 0.15 * Math.sin(t * 27 + p[2]) * rough + 0.4);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  }
  function lerpHex(a, b, t) {
    const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
    return 'rgb(' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',') + ')';
  }
  function stars(ctx, w, h, r, n, maxY) {
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = 0.25 + r() * 0.65; ctx.fillStyle = '#F4F1E6';
      ctx.beginPath(); ctx.arc(r() * w, r() * h * maxY, 0.5 + r() * 1.3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function glow(ctx, x, y, rad, color, a) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, color.replace('A', a)); g.addColorStop(1, color.replace('A', 0));
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  const draw = {
    dawn(ctx, w, h) {
      const r = rnd(11);
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#A9BEDA'); sky.addColorStop(0.46, '#E8D2C6'); sky.addColorStop(0.72, '#F5E4D4'); sky.addColorStop(1, '#F1E2D6');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
      glow(ctx, w * 0.7, h * 0.42, h * 0.55, 'rgba(255,236,206,A)', 0.85);
      ctx.fillStyle = '#FFF4E2'; ctx.beginPath(); ctx.arc(w * 0.7, h * 0.42, h * 0.045, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 5; i++) {
        ridge(ctx, w, h, h * (0.56 + i * 0.085), h * (0.16 - i * 0.012), r, lerpHex('#B9C3D4', '#46546B', i / 4), 1);
        const m = ctx.createLinearGradient(0, h * (0.5 + i * 0.085), 0, h * (0.64 + i * 0.085));
        m.addColorStop(0, 'rgba(250,240,232,0)'); m.addColorStop(1, 'rgba(250,240,232,0.32)');
        ctx.fillStyle = m; ctx.fillRect(0, h * (0.5 + i * 0.085), w, h * 0.14);
      }
    },
    harbor(ctx, w, h) {
      const r = rnd(29), hz = h * 0.66;
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#091121'); sky.addColorStop(0.52, '#182648'); sky.addColorStop(0.66, '#3B2C45'); sky.addColorStop(0.67, '#0C1424'); sky.addColorStop(1, '#060A14');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
      stars(ctx, w, h, r, 260, 0.55);
      glow(ctx, w * 0.2, h * 0.2, 90, 'rgba(243,238,220,A)', 0.35);
      ctx.fillStyle = '#F3EEDC'; ctx.beginPath(); ctx.arc(w * 0.2, h * 0.2, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0A0F1E';
      for (let x = 0; x < w;) { const bw = 18 + r() * 60, bh = 10 + r() * (r() < 0.15 ? 120 : 50); ctx.fillRect(x, hz - bh, bw, bh + 2); x += bw + r() * 6; }
      const cols = ['242,166,90', '246,211,139', '92,201,192', '232,111,122'];
      for (let i = 0; i < 170; i++) {
        const x = r() * w, y = hz - r() * 70, c = cols[Math.floor(r() * cols.length)], rad = 3 + r() * 13;
        glow(ctx, x, y, rad, 'rgba(' + c + ',A)', 0.55);
        const g = ctx.createLinearGradient(0, hz, 0, hz + 60 + r() * 140);
        g.addColorStop(0, 'rgba(' + c + ',0.22)'); g.addColorStop(1, 'rgba(' + c + ',0)');
        ctx.fillStyle = g; ctx.fillRect(x - 1.5, hz + 2, 3, 200);
      }
    },
    ink(ctx, w, h) {
      const r = rnd(7);
      ctx.fillStyle = '#EFE7D5'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(140,120,90,0.05)'; ctx.lineWidth = 1;
      for (let i = 0; i < 7000; i++) { const x = r() * w, y = r() * h, a = r() * Math.PI; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9); ctx.stroke(); }
      const layers = [[0.62, 0.2, 'rgba(46,58,64,0.16)', 'blur(10px)'], [0.72, 0.17, 'rgba(46,58,64,0.3)', 'blur(4px)'], [0.84, 0.12, 'rgba(34,42,46,0.58)', 'none']];
      for (const [b, a, c, f] of layers) { ctx.filter = f; ridge(ctx, w, h, h * b, h * a, r, c, 1.6); }
      ctx.filter = 'none';
      ctx.fillStyle = '#B5372A'; ctx.fillRect(w * 0.84, h * 0.16, 64, 64);
      ctx.fillStyle = '#EFE7D5'; ctx.font = '700 42px "Songti SC", "SimSun", serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('印', w * 0.84 + 32, h * 0.16 + 34);
    },
    moss(ctx, w, h) {
      const r = rnd(41);
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#1F3529'); g.addColorStop(0.5, '#4D6C48'); g.addColorStop(1, '#A7BA84');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      const cols = ['127,159,101', '201,211,155', '46,74,58', '230,226,184'];
      for (let i = 0; i < 46; i++) glow(ctx, r() * w, r() * h, 80 + r() * 240, 'rgba(' + cols[Math.floor(r() * 4)] + ',A)', 0.28);
      const f = ctx.createLinearGradient(0, h * 0.55, 0, h);
      f.addColorStop(0, 'rgba(236,240,222,0)'); f.addColorStop(1, 'rgba(236,240,222,0.22)');
      ctx.fillStyle = f; ctx.fillRect(0, 0, w, h);
    },
    aurora(ctx, w, h) {
      const r = rnd(73);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#050913'); g.addColorStop(1, '#0E1628');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      stars(ctx, w, h, r, 300, 0.8);
      ctx.filter = 'blur(38px)'; ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, 'rgba(62,230,176,0.0)'); grad.addColorStop(0.3, 'rgba(62,230,176,0.42)'); grad.addColorStop(0.65, 'rgba(79,184,232,0.36)'); grad.addColorStop(1, 'rgba(154,108,240,0.3)');
        ctx.strokeStyle = grad; ctx.lineWidth = 90 + r() * 110;
        ctx.beginPath(); const y0 = h * (0.22 + i * 0.09);
        ctx.moveTo(-100, y0 + r() * 80);
        ctx.bezierCurveTo(w * 0.3, y0 - 160 + r() * 120, w * 0.6, y0 + 140 - r() * 120, w + 100, y0 - 40 + r() * 80);
        ctx.stroke();
      }
      ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over';
      ridge(ctx, w, h, h * 0.9, h * 0.1, r, '#03050B', 1.2);
    },
  };
  return { draw };
})();
