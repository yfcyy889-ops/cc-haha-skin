/** A small, locally downsampled RGBA image; never an image URL or file. */
export type BackgroundPixels = { width: number; height: number; data: ArrayLike<number> }

export type BackgroundFocus = {
  /** Horizontal crop anchor, 0–1. A featureless image keeps its center. */
  focusX: number
  /** Average local contrast, 0–1; callers may only use this to add reading surface. */
  busyness: number
}

/**
 * Finds a horizontal focal point from local color edges and contrast against the
 * image's mean color. This is a pixel heuristic, not subject/face recognition.
 * The 64px bound keeps the synchronous work small. No imports, DOM or I/O: the
 * manager injects this same function into its isolated renderer world.
 */
export function analyzeBackgroundFocus(raw: unknown): BackgroundFocus | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const { width, height, data } = raw as BackgroundPixels
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 64 || height > 64) return null
  const count = width * height
  if (!data || typeof data !== 'object' || data.length !== count * 4) return null
  for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i]) || data[i] < 0 || data[i] > 255) return null

  const alpha = new Float64Array(count)
  const mean = [0, 0, 0]
  let coverage = 0
  for (let i = 0; i < count; i++) {
    const a = data[i * 4 + 3] / 255
    alpha[i] = a
    coverage += a
    for (let c = 0; c < 3; c++) mean[c] += data[i * 4 + c] * a
  }
  if (coverage < 0.001) return null
  for (let c = 0; c < 3; c++) mean[c] /= coverage

  const difference = (i: number, j: number) => {
    let distance = 0
    for (let c = 0; c < 3; c++) distance += Math.abs(data[i * 4 + c] - data[j * 4 + c])
    return distance / 765 * Math.min(alpha[i], alpha[j])
  }
  let weight = 0, horizontal = 0, detail = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x
    let edge = 0, neighbors = 0
    if (x > 0) { edge += difference(i, i - 1); neighbors++ }
    if (x + 1 < width) { edge += difference(i, i + 1); neighbors++ }
    if (y > 0) { edge += difference(i, i - width); neighbors++ }
    if (y + 1 < height) { edge += difference(i, i + width); neighbors++ }
    edge /= neighbors || 1
    let contrast = 0
    for (let c = 0; c < 3; c++) contrast += Math.abs(data[i * 4 + c] - mean[c])
    contrast = contrast / 765 * alpha[i]
    const salient = edge * edge + contrast * contrast * 0.1
    weight += salient
    horizontal += salient * (x + 0.5) / width
    detail += edge
  }
  const round = (n: number) => Math.round(n * 1000) / 1000
  return {
    focusX: weight < 0.000001 ? 0.5 : round(Math.max(0, Math.min(1, horizontal / weight))),
    busyness: round(Math.min(1, detail / coverage * 2)),
  }
}
