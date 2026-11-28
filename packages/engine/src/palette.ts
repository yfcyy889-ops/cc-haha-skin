import { clamp, hex, oklabToRgb, rgbToOklab } from './color.ts'
import type { ThemeInputs } from './generate.ts'

/** One colour cluster of a picture, in OKLCH, with its share of the pixels. */
export type Cluster = { L: number; C: number; h: number; w: number; hex: string }

export type Candidate = ThemeInputs & { id: 'soft' | 'vivid' | 'quiet'; label: string }

/** Deterministic, so the same picture always gives the same palette. */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

/**
 * k-means in OKLab over RGBA pixels (as from `getImageData`). Returns the
 * clusters largest first. About 3,500 pixels are sampled whatever the size.
 */
export function extractPalette(data: ArrayLike<number>, k = 6): Cluster[] {
  const pts: Array<[number, number, number]> = []
  const step = Math.max(1, Math.floor(data.length / 4 / 3500))
  for (let i = 0; i + 3 < data.length; i += 4 * step) {
    if (data[i + 3] < 128) continue
    pts.push(rgbToOklab([data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]))
  }
  if (!pts.length) return []

  const rand = seeded(pts.length * 7919)
  const dist = (p: number[], q: number[]) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2
  const cents: Array<[number, number, number]> = [[...pts[Math.floor(rand() * pts.length)]]]
  while (cents.length < k) {
    const d = pts.map(p => Math.min(...cents.map(c => dist(p, c))))
    const sum = d.reduce((a, b) => a + b, 0)
    if (sum === 0) break
    let r = rand() * sum
    let j = 0
    while (r > d[j] && j < d.length - 1) { r -= d[j]; j++ }
    cents.push([...pts[j]])
  }

  const assign = new Array<number>(pts.length).fill(0)
  for (let it = 0; it < 10; it++) {
    for (let i = 0; i < pts.length; i++) {
      let best = 0
      let bestDist = Infinity
      for (let c = 0; c < cents.length; c++) {
        const dd = dist(pts[i], cents[c])
        if (dd < bestDist) { bestDist = dd; best = c }
      }
      assign[i] = best
    }
    const acc = cents.map(() => [0, 0, 0, 0])
    pts.forEach((p, i) => { const a = acc[assign[i]]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++ })
    acc.forEach((a, c) => { if (a[3]) cents[c] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]] })
  }

  const counts = cents.map(() => 0)
  assign.forEach(c => counts[c]++)
  return cents
    .map((c, i) => ({
      L: c[0],
      C: Math.hypot(c[1], c[2]),
      h: ((Math.atan2(c[2], c[1]) * 180) / Math.PI + 360) % 360,
      w: counts[i] / pts.length,
      hex: hex(oklabToRgb(c)),
    }))
    .filter(c => c.w > 0)
    .sort((a, b) => b.w - a.w)
}

/** Three starting palettes for a picture: soft, vivid and quiet. */
export function candidatesFrom(clusters: Cluster[]): Candidate[] {
  const avgL = clusters.reduce((s, c) => s + c.L * c.w, 0) || 0.6
  const mode = avgL > 0.6 ? 'light' : 'dark'
  const dom = clusters[0] ?? { C: 0, h: 80 }
  const chromatic = clusters.filter(c => c.C > 0.03).sort((a, b) => b.C * Math.sqrt(b.w) - a.C * Math.sqrt(a.w))
  const nh = dom.C > 0.012 ? dom.h : chromatic[0] ? chromatic[0].h : 80
  const vivid = chromatic[0] ?? { h: 38, C: 0.12 }
  const second = chromatic.find(c => Math.abs(((c.h - vivid.h + 540) % 360) - 180) > 40) ?? vivid
  return [
    { id: 'soft', label: '柔和', mode, nh, nc: clamp(dom.C * 0.35, 0.004, 0.016), ah: vivid.h, acc: clamp(vivid.C * 0.9, 0.07, 0.12) },
    { id: 'vivid', label: '鲜明', mode, nh, nc: clamp(dom.C * 0.5, 0.007, 0.022), ah: second.h, acc: clamp(second.C * 1.3, 0.12, 0.17) },
    { id: 'quiet', label: '素雅', mode, nh, nc: 0.003, ah: dom.C > 0.02 ? dom.h : vivid.h, acc: 0.06 },
  ]
}
