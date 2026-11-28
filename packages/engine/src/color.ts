/**
 * Colour math: sRGB ⇄ OKLab/OKLCH, hex, WCAG contrast and alpha compositing.
 * Every channel is a number from 0 to 1.
 */

export type Rgb = [number, number, number]
/** [lightness 0–1, chroma ≥ 0, hue in degrees] */
export type Lch = [number, number, number]

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
const toGamma = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)

export function rgbToOklab(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function oklabToLinear([L, a, b]: [number, number, number]): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

export function oklabToRgb(lab: [number, number, number]): Rgb {
  return oklabToLinear(lab).map(c => clamp(toGamma(clamp(c, 0, 1)), 0, 1)) as Rgb
}

const inGamut = (lin: Rgb): boolean => lin.every(c => c >= -1e-4 && c <= 1 + 1e-4)

/** OKLCH → sRGB, giving up chroma (never lightness or hue) until the colour fits. */
export function lch(L: number, C: number, h: number): Rgb {
  const lightness = Number.isFinite(L) ? clamp(L, 0, 1) : 0.5
  const chroma = Number.isFinite(C) ? Math.max(0, C) : 0
  const hue = Number.isFinite(h) ? (() => { const r = h % 360; return r < 0 ? r + 360 : r === 0 ? 0 : r })() : 0
  const hr = (hue * Math.PI) / 180
  const at = (c: number) => oklabToLinear([lightness, c * Math.cos(hr), c * Math.sin(hr)])
  let lin = at(chroma)
  if (!inGamut(lin)) {
    let lo = 0
    let hi = chroma
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2
      if (inGamut(at(mid))) lo = mid
      else hi = mid
    }
    lin = at(lo)
  }
  return lin.map(c => clamp(toGamma(clamp(c, 0, 1)), 0, 1)) as Rgb
}

export function toLch(rgb: Rgb): Lch {
  const [L, a, b] = rgbToOklab(rgb)
  return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]
}

export const hex = (rgb: Rgb): string =>
  '#' + rgb.map(c => Math.round(clamp(c, 0, 1) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()

export function parseHex(value: unknown): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(value).trim())
  if (!m) return null
  const n = Number.parseInt(m[1], 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** `r, g, b` with 0–255 channels, the shape globals.css uses for `*-rgb` tokens. */
export const triplet = (rgb: Rgb): string => rgb.map(c => Math.round(c * 255)).join(', ')

export function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(toLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2 contrast ratio, 1–21. */
export function contrast(a: Rgb, b: Rgb): number {
  const x = relativeLuminance(a)
  const y = relativeLuminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** `fg` at `alpha` over an opaque `bg`. */
export const over = (fg: Rgb, bg: Rgb, alpha: number): Rgb =>
  fg.map((c, i) => c * alpha + bg[i] * (1 - alpha)) as Rgb
