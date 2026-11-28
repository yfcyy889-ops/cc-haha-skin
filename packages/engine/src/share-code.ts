import { clamp, hex, parseHex } from './color.ts'
import type { ThemeInputs, TokenOverrides, Variant } from './generate.ts'
import { EDITABLE_TOKENS } from './theme-file.ts'

/**
 * Theme codes: a palette (no picture) as one short line, e.g. `HS1-eyJ2Ijox…`,
 * small enough to paste into a chat. Version 1 carries the generator inputs
 * and any hand-edited colours.
 */

export type ShareableInputs = Omit<ThemeInputs, 'boost'> & { radius?: number }
export type ShareOverrides = Record<Variant, TokenOverrides>

const PREFIX = 'HS1-'
const KEYS = ['mode', 'nh', 'nc', 'ah', 'acc', 'radius'] as const
const MAX_SHARE_CODE_LENGTH = 8192
const EDITABLE = new Set<string>(EDITABLE_TOKENS)
const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const normHue = (h: number) => {
  const r = h % 360
  return r < 0 ? r + 360 : r === 0 ? 0 : r
}

function toBase64Url(text: string): string {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(code: string): string {
  let s = code.replace(/-/g, '+').replace(/_/g, '/')
  while (s.length % 4) s += '='
  const binary = atob(s)
  return new TextDecoder().decode(Uint8Array.from(binary, ch => ch.charCodeAt(0)))
}

export function encodeShareCode(inputs: ShareableInputs, overrides?: ShareOverrides): string {
  const out: Record<string, unknown> = { v: 1 }
  for (const k of KEYS) {
    const value = inputs[k]
    if (value !== undefined) out[k] = typeof value === 'number' ? Math.round(value * 1000) / 1000 : value
  }
  if (overrides && (Object.keys(overrides.light ?? {}).length || Object.keys(overrides.dark ?? {}).length)) out.ov = overrides
  return PREFIX + toBase64Url(JSON.stringify(out))
}

export function decodeShareCode(code: string): { inputs: ShareableInputs; overrides: ShareOverrides } {
  if (typeof code !== 'string') throw new Error('主题码应以 HS1- 开头，请检查是否复制完整。')
  if (code.length > MAX_SHARE_CODE_LENGTH) throw new Error('主题码过长，请检查是否复制了多余内容。')
  const m = /^\s*HS1-([A-Za-z0-9_-]+)\s*$/.exec(code)
  if (!m) throw new Error('主题码应以 HS1- 开头，请检查是否复制完整。')
  let parsed: unknown
  try {
    parsed = JSON.parse(fromBase64Url(m[1]))
  } catch {
    throw new Error('主题码读不出来，请检查是否复制完整。')
  }
  if (!isPlainObject(parsed)) throw new Error('主题码读不出来，请检查是否复制完整。')
  const data = parsed
  if (data.v !== 1) throw new Error('这个主题码来自更新的版本，当前工坊还读不懂。')
  if (data.mode !== 'light' && data.mode !== 'dark') throw new Error('主题码里缺少明暗设置。')
  for (const k of ['nh', 'nc', 'ah', 'acc']) {
    if (typeof data[k] !== 'number' || !Number.isFinite(data[k])) throw new Error('主题码里的颜色参数不完整。')
  }
  const inputs: ShareableInputs = {
    mode: data.mode,
    nh: normHue(data.nh as number),
    nc: clamp(data.nc as number, 0, 0.04),
    ah: normHue(data.ah as number),
    acc: clamp(data.acc as number, 0.02, 0.2),
    ...(typeof data.radius === 'number' && Number.isFinite(data.radius) ? { radius: clamp(data.radius, 0.4, 1.6) } : {}),
  }
  const overrides: ShareOverrides = { light: {}, dark: {} }
  const rawOv = isPlainObject(data.ov) ? data.ov : null
  if (rawOv) {
    for (const variant of ['light', 'dark'] as const) {
      const src = isPlainObject(rawOv[variant]) ? rawOv[variant] : null
      if (!src) continue
      for (const [k, v] of Object.entries(src)) {
        if (!EDITABLE.has(k) || typeof v !== 'string') continue
        const rgb = parseHex(v)
        if (rgb) overrides[variant][k as keyof TokenOverrides] = hex(rgb)
      }
    }
  }
  return { inputs, overrides }
}
