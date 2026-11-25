// Pure local Canvas 1600x960 exhibition poster generator for cc-haha-skin themes.
// Renders both Light and Dark miniature cc-haha windows, title, author, tags,
// 8 key colour swatches with HEX labels, and the theme share code — zero external assets.

const PW = 1600
const PH = 960

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function rgb(hex) {
  const n = parseInt(String(hex || '#1b1d24').replace('#', '').slice(0, 6), 16) || 0
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgba(hex, a) {
  const [r, g, b] = rgb(hex)
  return `rgba(${r},${g},${b},${a})`
}

function drawCover(ctx, img, x, y, w, h, fx = 0.5, fy = 0.5, zoom = 1) {
  const iw = img.naturalWidth || img.width || 1600
  const ih = img.naturalHeight || img.height || 1000
  const base = Math.max(w / iw, h / ih) * Math.max(1, zoom)
  const dw = iw * base
  const dh = ih * base
  const dx = x + Math.min(0, Math.max(w - dw, w / 2 - fx * dw))
  const dy = y + Math.min(0, Math.max(h - dh, h / 2 - fy * dh))
  ctx.drawImage(img, dx, dy, dw, dh)
}

function loadImg(src) {
  if (!src) return Promise.resolve(null)
  if (typeof HTMLCanvasElement !== 'undefined' && src instanceof HTMLCanvasElement) return Promise.resolve(src)
  if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement && src.complete && src.naturalWidth) return Promise.resolve(src)
  return new Promise(resolve => {
    const im = new Image()
    im.crossOrigin = 'anonymous'
    im.onload = () => resolve(im)
    im.onerror = () => resolve(null)
    im.src = String(src)
  })
}

function drawMockWindow(ctx, x, y, w, h, T, pic, layout, badgeText) {
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.34)'
  ctx.shadowBlur = 32
  ctx.shadowOffsetY = 14
  roundRect(ctx, x, y, w, h, 16)
  ctx.fillStyle = T.bg
  ctx.fill()
  ctx.restore()

  ctx.save()
  roundRect(ctx, x, y, w, h, 16)
  ctx.clip()

  ctx.fillStyle = T.bg
  ctx.fillRect(x, y, w, h)

  if (pic) {
    drawCover(ctx, pic, x, y, w, h, layout?.fx ?? 0.5, layout?.fy ?? 0.5, layout?.zoom ?? 1)
    ctx.fillStyle = rgba(T.bg, 0.24)
    ctx.fillRect(x, y, w, h)
  }

  // Sidebar (left 20%)
  const sw = Math.round(w * 0.21)
  ctx.fillStyle = pic ? rgba(T.s0, 0.84) : T.s0
  ctx.fillRect(x, y, sw, h)
  ctx.fillStyle = rgba(T.bd, 0.8)
  ctx.fillRect(x + sw - 1, y, 1, h)

  // macOS traffic lights + brand bar
  const dots = ['#ED6A5E', '#F4BF4F', '#61C554']
  dots.forEach((col, i) => {
    ctx.beginPath()
    ctx.arc(x + 18 + i * 14, y + 18, 4.2, 0, Math.PI * 2)
    ctx.fillStyle = col
    ctx.fill()
  })
  ctx.textAlign = 'left'
  ctx.fillStyle = T.t1
  ctx.font = '700 13px "Bricolage Grotesque", system-ui, sans-serif'
  ctx.fillText('cc-haha', x + 16, y + 46)

  // Sidebar items
  for (let i = 0; i < 6; i++) {
    const iy = y + 66 + i * 28
    if (i === 2) {
      roundRect(ctx, x + 10, iy - 5, sw - 20, 22, 6)
      ctx.fillStyle = rgba(T.ac, 0.22)
      ctx.fill()
      ctx.strokeStyle = rgba(T.ac, 0.55)
      ctx.lineWidth = 1
      ctx.stroke()
    }
    roundRect(ctx, x + 18, iy + 2, sw * (i === 2 ? 0.62 : 0.44 + (i % 3) * 0.1), 7, 3.5)
    ctx.fillStyle = i === 2 ? T.ac : rgba(T.t2, 0.55)
    ctx.fill()
  }

  // Top tab bar
  const mx = x + sw
  const mw = w - sw
  ctx.fillStyle = pic ? rgba(T.s0, 0.7) : T.s0
  ctx.fillRect(mx, y, mw, 34)
  roundRect(ctx, mx + 12, y + 7, 134, 27, 7)
  ctx.fillStyle = pic ? rgba(T.bg, 0.88) : T.bg
  ctx.fill()
  roundRect(ctx, mx + 24, y + 17, 78, 6, 3)
  ctx.fillStyle = rgba(T.t1, 0.78)
  ctx.fill()

  // Center hero greeting & composer
  const cx = mx + mw / 2
  if (pic) {
    const scrim = ctx.createRadialGradient(cx, y + h * 0.42, 20, cx, y + h * 0.42, mw * 0.42)
    scrim.addColorStop(0, rgba(T.bg, 0.62))
    scrim.addColorStop(1, rgba(T.bg, 0))
    ctx.fillStyle = scrim
    ctx.fillRect(mx, y + 34, mw, h - 34)
  }
  ctx.textAlign = 'center'
  ctx.fillStyle = T.ac
  ctx.font = '700 18px "Bricolage Grotesque", system-ui, sans-serif'
  ctx.fillText('cc-haha', cx, y + h * 0.34)
  ctx.fillStyle = T.t1
  ctx.font = '600 22px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(badgeText.greeting, cx, y + h * 0.43)
  ctx.fillStyle = T.t2
  ctx.font = '400 11.5px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(badgeText.sub, cx, y + h * 0.49)

  // Composer card
  const cw = Math.round(mw * 0.72), ch = 84
  const compX = cx - cw / 2, compY = y + h * 0.56
  roundRect(ctx, compX, compY, cw, ch, 12)
  ctx.fillStyle = pic ? rgba(T.s1, 0.9) : T.s1
  ctx.fill()
  ctx.strokeStyle = rgba(T.ac, 0.52)
  ctx.lineWidth = 1.4
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.fillStyle = T.t3
  ctx.font = '400 12px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(badgeText.placeholder, compX + 16, compY + 26)

  // Send pill
  ctx.beginPath()
  ctx.arc(compX + cw - 22, compY + ch - 20, 11, 0, Math.PI * 2)
  ctx.fillStyle = T.ac
  ctx.fill()
  // Status chip
  roundRect(ctx, compX + 14, compY + ch - 28, 76, 16, 8)
  ctx.fillStyle = rgba(T.ok || T.ac, 0.2)
  ctx.fill()
  roundRect(ctx, compX + 98, compY + ch - 28, 62, 16, 8)
  ctx.fillStyle = rgba(T.wn || T.ac, 0.2)
  ctx.fill()

  // Corner variant label pill
  roundRect(ctx, x + w - 90, y + 10, 78, 22, 11)
  ctx.fillStyle = 'rgba(14,16,24,0.72)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.fillStyle = '#F5F1E8'
  ctx.font = '600 11px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(badgeText.pill, x + w - 51, y + 25)

  ctx.restore()

  // Crisp outer stroke
  roundRect(ctx, x, y, w, h, 16)
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'
  ctx.lineWidth = 1.2
  ctx.stroke()
}

export async function renderThemePoster({
  name = 'Untitled',
  author = '',
  tags = [],
  tokens,
  picture = null,
  layout = null,
  code = '',
  lang = 'zh',
}) {
  const canvas = document.createElement('canvas')
  canvas.width = PW
  canvas.height = PH
  const ctx = canvas.getContext('2d')
  const darkT = tokens.dark
  const lightT = tokens.light
  const img = await loadImg(picture)

  // 1. Rich exhibition backdrop anchored in theme's dark palette
  const bgGrad = ctx.createLinearGradient(0, 0, PW, PH)
  bgGrad.addColorStop(0, darkT.s0)
  bgGrad.addColorStop(0.55, darkT.bg)
  bgGrad.addColorStop(1, darkT.s1)
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, PW, PH)

  if (img) {
    ctx.save()
    ctx.globalAlpha = 0.16
    ctx.filter = 'blur(34px)'
    drawCover(ctx, img, -40, -40, PW + 80, PH + 80, 0.5, 0.5, 1.05)
    ctx.restore()
  }

  // Soft accent atmospheric glow
  const glow = ctx.createRadialGradient(PW * 0.82, PH * 0.12, 20, PW * 0.82, PH * 0.12, 620)
  glow.addColorStop(0, rgba(darkT.ac, 0.22))
  glow.addColorStop(1, rgba(darkT.ac, 0))
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, PW, PH)

  // Editorial double hairline frame
  ctx.strokeStyle = rgba(darkT.ac, 0.42)
  ctx.lineWidth = 1.5
  roundRect(ctx, 24, 24, PW - 48, PH - 48, 20)
  ctx.stroke()
  ctx.strokeStyle = rgba(darkT.t1, 0.1)
  ctx.lineWidth = 1
  roundRect(ctx, 32, 32, PW - 64, PH - 64, 15)
  ctx.stroke()

  // 2. Header: title, author, brand mark, tags
  ctx.textAlign = 'left'
  ctx.fillStyle = darkT.ac
  ctx.font = '600 14px "JetBrains Mono", ui-monospace, monospace'
  ctx.fillText('CC-HAHA-SKIN  ·  THEME SHOWCASE', 64, 78)

  ctx.fillStyle = darkT.t1
  ctx.font = '700 46px "Site Serif", "Noto Serif SC", "Microsoft YaHei", serif'
  ctx.fillText(String(name).slice(0, 26), 64, 134)

  const metaLine = [author ? (lang === 'en' ? `by ${author}` : `作者 ${author}`) : '', ...tags.slice(0, 4)].filter(Boolean).join('  ·  ')
  if (metaLine) {
    ctx.fillStyle = darkT.t2
    ctx.font = '400 17px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText(metaLine, 64, 168)
  }

  // Right-side brand diamond badge
  ctx.textAlign = 'right'
  ctx.fillStyle = darkT.t1
  ctx.font = '700 20px "Bricolage Grotesque", system-ui, sans-serif'
  ctx.fillText('cc-haha-skin', PW - 64, 92)
  ctx.fillStyle = darkT.t3
  ctx.font = '400 13px "JetBrains Mono", ui-monospace, monospace'
  ctx.fillText(lang === 'en' ? '61 variables · Light & Dark' : '61 颜色变量 · 浅深双版', PW - 64, 116)

  // 3. Side-by-side Dark & Light live app mockups
  const winW = 716, winH = 456, winY = 204
  const copy = lang === 'en'
    ? { greeting: 'What shall we build?', sub: 'Readability verified · Zero host file edits', placeholder: 'Ask anything…' }
    : { greeting: '今天想做点什么？', sub: '可读性已通过 · 零修改原版文件', placeholder: '随便问点什么…' }
  drawMockWindow(ctx, 64, winY, winW, winH, darkT, img, layout, { ...copy, pill: lang === 'en' ? 'Dark' : '深色版' })
  drawMockWindow(ctx, PW - 64 - winW, winY, winW, winH, lightT, img, layout, { ...copy, pill: lang === 'en' ? 'Light' : '浅色版' })

  // 4. Bottom colour palette strip + share code
  const swKeys = [
    ['bg', lang === 'en' ? 'Ground' : '底色'],
    ['s0', lang === 'en' ? 'Sidebar' : '侧栏'],
    ['s1', lang === 'en' ? 'Surface' : '次级面'],
    ['bd', lang === 'en' ? 'Border' : '边框'],
    ['t1', lang === 'en' ? 'Text' : '正文'],
    ['ac', lang === 'en' ? 'Accent' : '强调'],
    ['ok', lang === 'en' ? 'Success' : '成功'],
    ['wn', lang === 'en' ? 'Warn' : '警告'],
  ]
  const swY = 706
  const swW = 122, swH = 112, gap = 12
  swKeys.forEach(([k, label], idx) => {
    const sx = 64 + idx * (swW + gap)
    roundRect(ctx, sx, swY, swW, swH, 12)
    ctx.fillStyle = rgba(darkT.s1, 0.85)
    ctx.fill()
    ctx.strokeStyle = rgba(darkT.bd, 0.8)
    ctx.lineWidth = 1
    ctx.stroke()

    roundRect(ctx, sx + 8, swY + 8, swW - 16, 52, 8)
    ctx.fillStyle = darkT[k]
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.fillStyle = darkT.t1
    ctx.font = '600 13px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText(label, sx + 10, swY + 80)
    ctx.fillStyle = darkT.t3
    ctx.font = '500 11.5px "JetBrains Mono", ui-monospace, monospace'
    ctx.fillText(String(darkT[k] || '').toUpperCase(), sx + 10, swY + 99)
  })

  // Share code box on bottom right
  const boxX = 64 + swKeys.length * (swW + gap) + 14
  const boxW = PW - 64 - boxX
  roundRect(ctx, boxX, swY, boxW, swH, 12)
  ctx.fillStyle = rgba(darkT.s0, 0.85)
  ctx.fill()
  ctx.strokeStyle = rgba(darkT.ac, 0.45)
  ctx.lineWidth = 1.2
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.fillStyle = darkT.ac
  ctx.font = '600 12.5px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(lang === 'en' ? 'THEME CODE' : '配色主题码', boxX + 16, swY + 30)
  ctx.fillStyle = darkT.t2
  ctx.font = '500 12px "JetBrains Mono", ui-monospace, monospace'
  const shortCode = code ? (code.length > 52 ? code.slice(0, 52) + '…' : code) : 'cc-haha-skin'
  ctx.fillText(shortCode.slice(0, 28), boxX + 16, swY + 58)
  if (shortCode.length > 28) ctx.fillText(shortCode.slice(28, 56), boxX + 16, swY + 78)
  ctx.fillStyle = darkT.t3
  ctx.font = '400 11.5px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(lang === 'en' ? 'Import via cc-haha-skin Studio' : '在 cc-haha-skin 工坊粘贴即可还原配色', boxX + 16, swY + 100)

  // Footer note
  ctx.fillStyle = darkT.t3
  ctx.font = '400 13px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(lang === 'en' ? 'Generated locally in browser · cc-haha-skin' : '由浏览器本地合成 · cc-haha-skin 主题工坊', 64, PH - 46)

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Failed to encode poster PNG'))), 'image/png')
  })
}
