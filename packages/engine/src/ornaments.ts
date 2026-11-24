/**
 * The ornament families a theme can choose (`presentation.frame`), as original
 * line drawings for the edges of cc-haha's parts: the sidebar, the composer,
 * the session header and the new-session greeting.
 *
 * Each family is a small, composed set rather than one motif repeated: a main
 * piece where that family puts its weight (a crest on top, a hem along an
 * edge, a branch growing from a corner), quieter corner pieces, a running
 * border down the sidebar's inner edge, a fleuron under the header and a
 * divider under the greeting. Classical families are symmetrical and use all
 * four corners; natural ones grow from one side.
 *
 * Everything here is a mask: white lines on nothing, painted in the theme's
 * accent by presentation.ts and clipped there to a thin band along each edge,
 * so no drawing ever sits over text. The drawings are sized in CSS pixels.
 */

export const FRAMES = ['none', 'filigree', 'baroque', 'lace', 'botanical', 'nouveau', 'wave', 'celestial', 'deco', 'circuit', 'print', 'fret', 'cloud', 'icecrack', 'vine', 'pixel'] as const
export type BuiltinFrame = (typeof FRAMES)[number]
export type Frame = BuiltinFrame | 'custom'
export type FrameSlice = [number, number, number, number]

export const FRAME_IMAGE_LIMITS = { bytes: 300 * 1024, minSide: 16, maxSide: 512 } as const
export const FRAME_IMAGE_FILE = /^frame\.(png|webp)$/
export const FRAME_SLICE_LIMITS = { min: 4, max: 64 } as const
export const DEFAULT_FRAME_SLICE: readonly [number, number, number, number] = [24, 24, 24, 24]

export type OrnamentLayer = { image: string; position: string; size: string; repeat?: 'repeat-x' | 'repeat-y' }
/** Bands (px) along each edge where a component's drawings may show. */
export type Band = { top: number; right: number; bottom: number; left: number }
export type OrnamentKit = {
  sidebar: OrnamentLayer[]
  sidebarBand: Band
  composer: OrnamentLayer[]
  composerBand: Band
  /** The composer's top band is taller than its own padding: the editor starts below it. */
  reserveTop: number
  /** A small piece centred on the session header's lower edge. */
  header: OrnamentLayer & { width: number; height: number }
  /** A divider under the new-session greeting. */
  divider: OrnamentLayer & { width: number; height: number }
}

/* ── Drawing helpers ── */

function svg(w: number, h: number, body: string, stroke = 1): string {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g fill="none" stroke="white" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(doc)}")`
}
const flipX = (w: number, body: string) => `<g transform="translate(${w} 0) scale(-1 1)">${body}</g>`
const flipY = (h: number, body: string) => `<g transform="translate(0 ${h}) scale(1 -1)">${body}</g>`
const flipXY = (w: number, h: number, body: string) => `<g transform="translate(${w} ${h}) scale(-1 -1)">${body}</g>`
/** A left half and its mirror image. */
const sym = (w: number, half: string) => half + flipX(w, half)
const dot = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="white" stroke="none"/>`
const ring = (x: number, y: number, r: number, sw = 0.7) => `<circle cx="${x}" cy="${y}" r="${r}" stroke-width="${sw}"/>`
const thin = (d: string, sw = 0.6) => `<path d="${d}" stroke-width="${sw}"/>`
const fill = (d: string) => `<path d="${d}" fill="white" stroke="none"/>`
/** A four-pointed star. */
const star = (x: number, y: number, r: number) => {
  const k = r * 0.28
  return fill(`M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`)
}
/** The four corners of a box from one drawing made for its top-left corner. */
function corners(w: number, h: number, topLeft: string, bottom = topLeft, bh = h): OrnamentLayer[] {
  return [
    { image: svg(w, h, topLeft), position: 'left top', size: `${w}px ${h}px` },
    { image: svg(w, h, flipX(w, topLeft)), position: 'right top', size: `${w}px ${h}px` },
    { image: svg(w, bh, flipY(bh, bottom)), position: 'left bottom', size: `${w}px ${bh}px` },
    { image: svg(w, bh, flipXY(w, bh, bottom)), position: 'right bottom', size: `${w}px ${bh}px` },
  ]
}
const layer = (w: number, h: number, body: string, position: string, repeat?: OrnamentLayer['repeat'], stroke?: number): OrnamentLayer =>
  ({ image: svg(w, h, body, stroke), position, size: `${w}px ${h}px`, ...(repeat ? { repeat } : {}) })
const piece = (w: number, h: number, body: string, stroke?: number) => ({ image: svg(w, h, body, stroke), position: 'center', size: `${w}px ${h}px`, width: w, height: h })
const band = (top: number, right: number, bottom: number, left: number): Band => ({ top, right, bottom, left })

/* ── Shared motifs ── */

/** A running border for the sidebar's inner edge: a rule with a motif every `h` pixels. */
const rail = (h: number, motif: string, rule = 'M6.5 0V' + h) => layer(9, h, `<path d="${rule}"/>${motif}`, 'right top', 'repeat-y')

/* ── The families ── */

function filigree(): OrnamentKit {
  // A crest of opposed C-scrolls round a four-petalled rosette, tapering into fine rules.
  const crestHalf = `<path d="M150 3.5C146.6 6.5 146.6 9.5 150 12C146.6 14.5 146.6 17.5 150 20.5"/>${dot(150, 12, 1.7)}
<path d="M144.5 12C141 8 135.5 8 132.5 11C135.5 14 141 15 144.5 12Z"/>
<path d="M132.5 11C125 3.5 112.5 3 106.5 9C102.5 13.5 106 19 110.8 17.4C113.8 16.3 113.2 12.6 110.6 12.9"/>
<path d="M126 14.5C121 20.5 113 21.5 108.5 20.2"/>${thin('M104 12H46')}<path d="M98 9.3H62" stroke-width=".55" stroke-dasharray="1 3"/>
<path d="M84 12C81.5 8.5 77 8 74.5 10"/><path d="M84 12C81.5 15.5 77 16 74.5 14"/>${dot(42, 12, 1.25)}${dot(36.5, 12, 0.8)}`
  const topCorner = `<path d="M2 26V12C2 6.2 6.2 2 12 2H38"/>${thin('M5.6 26V13.6C5.6 9.2 9.2 5.6 13.6 5.6H30', 0.6)}
<path d="M12 2C16.6 2 17.6 7.8 13.6 8.8C11.2 9.4 10.2 7 12.1 6.2"/>${dot(38.5, 2, 1)}<path d="M2 18C5 17.2 7.4 19 7.4 22"/>`
  const bottomCorner = `<path d="M2 0V3C2 6.5 4 8 7.5 8H38"/>${thin('M5 0V2.4C5 4.4 6 5 8 5H24', 0.6)}${dot(38.5, 8, 0.9)}`
  return {
    sidebar: [
      layer(220, 10, sym(220, `<path d="M110 2L112.4 5L110 8"/><path d="M106 5C100 0.5 92 0.8 88 4.4C86 6.4 88 8.6 90.2 7.2"/>${thin('M86 5H20')}${dot(16, 5, 1)}`), 'center top'),
      rail(48, `<path d="M6.5 19.5L8.6 24L6.5 28.5L4.4 24Z" fill="white" stroke="none"/>${thin('M3.6 0V48', 0.55)}`),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [layer(300, 24, sym(300, crestHalf), 'center top'), ...corners(40, 26, topCorner, bottomCorner, 10)],
    composerBand: band(26, 10, 10, 10),
    reserveTop: 26,
    header: piece(120, 10, sym(120, `<path d="M60 1.5L63.4 5L60 8.5L56.6 5Z"/>${thin('M53 5H14')}<path d="M14 5C10 5 8.6 2.2 11 1.6"/>${dot(6, 5, 1)}`)),
    // Lighter than the crest just below it on the composer: a diamond between two tendrils.
    divider: piece(170, 12, sym(170, `<path d="M85 2L88.6 6L85 10L81.4 6Z"/>${dot(85, 6, 1)}<path d="M78 6C74 2.4 69 3 68 6.2C67.4 8.4 70 9.2 71 7.6"/>${thin('M66 6H18')}${dot(13, 6, 1)}`)),
  }
}

function baroque(): OrnamentKit {
  // A scallop shell on a cartouche of S- and C-scrolls with acanthus tips: the grandest crest.
  const crestHalf = `<path d="M180 5C174.5 5 169.5 7.5 165.8 12.4L180 25.5"/><path d="M180 25.5L169.8 11.2M180 25.5L174.2 7.2M180 25.5V5"/>
<path d="M165 14.5C157 4 141 3.8 136.5 12C133.4 17.8 139.4 22 143.4 18.4C145.8 16.2 143.4 13.2 141.2 14.6"/>
<path d="M136.5 12C127 20.5 112 20.8 104 14.4C98.6 10.2 92 11.6 89.6 15.4"/>
<path d="M152 18.8C148.6 22.6 142.6 24 137.6 22.6"/><path d="M121 17.2C118.4 21.6 113.6 23.4 109.6 22.8C112 20.6 116 19 121 17.2Z" fill="white" stroke="none"/>
${thin('M89 15.4H44')}<path d="M80 12.4H54" stroke-width=".55" stroke-dasharray="1 2.6"/>${dot(40, 15.4, 1.3)}${dot(34.6, 15.4, 0.8)}`
  const topCorner = `<path d="M2 28V14C2 7 7 2 14 2H40"/>${thin('M6 28V15.4C6 10.2 10.2 6 15.4 6H32', 0.6)}
<path d="M14 2C19.4 2 20.6 9 15.6 10.2C12.6 10.8 11.4 8 13.8 7.2"/><path d="M2 20C6 18.6 9.6 21.2 9 25.4"/><path d="M24 2C26 5 30 6 33 4.6" stroke-width=".7"/>${dot(41, 2, 1.1)}`
  const bottomCorner = `<path d="M2 0V2.6C2 6.4 4.2 8.2 8 8.2H40"/>${thin('M5.4 0V2C5.4 4.2 6.6 5 8.6 5H26', 0.6)}<path d="M8 8.2C10.6 8.2 11 5.6 9.2 5.4" stroke-width=".7"/>${dot(41, 8.2, 1)}`
  return {
    sidebar: [
      layer(230, 10, sym(230, `<path d="M115 1.5C112 1.5 110 3.6 109.2 6L115 9.5"/><path d="M108 6.4C103 1 95 1 92.4 5C91 7.4 93.4 9 95 7.6"/>${thin('M90 5.6H22')}${dot(18, 5.6, 1.1)}`), 'center top'),
      // Bead and reel, the moulding of carved frames.
      rail(20, `<ellipse cx="6.5" cy="6" rx="1.9" ry="3.6" fill="white" stroke="none"/>${dot(6.5, 12.6, 0.95)}${dot(6.5, 15.8, 0.95)}`, 'M3.4 0V20'),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [layer(360, 28, sym(360, crestHalf), 'center top'), ...corners(42, 28, topCorner, bottomCorner, 10)],
    composerBand: band(28, 10, 10, 10),
    reserveTop: 28,
    header: piece(90, 10, sym(90, `<path d="M45 1C41.6 1 38.8 3.2 37.6 6.6L45 9.4"/><path d="M45 9.4L39.6 4M45 9.4L42 2"/>${thin('M36 6.6H12')}${dot(8, 6.6, 1)}`)),
    // A pendant drop between rules: the shell itself waits on the composer's crest.
    divider: piece(180, 14, sym(180, `<path d="M90 1.6C87.4 4.2 87.4 7.6 90 12.4"/>${dot(90, 12.4, 1.2)}<path d="M84 6C80 2.6 75 3.4 74.4 6.6C74 8.8 76.6 9.6 77.6 8"/>${thin('M72 6.6H20')}<path d="M64 9.6H30" stroke-width=".5" stroke-dasharray="1 2.6"/>${dot(15, 6.6, 1.1)}`)),
  }
}

function lace(): OrnamentKit {
  // Scalloped lace with eyelets and picots, as a hem; small rosettes where a hem would be stitched down.
  const hem = `<path d="M0 1.2H24"/><path d="M0 2.6C2 8.6 10 8.6 12 2.6C14 8.6 22 8.6 24 2.6"/>${ring(6, 4.4, 0.95, 0.55)}${ring(18, 4.4, 0.95, 0.55)}${dot(12, 2.6, 0.55)}${dot(6, 8.1, 0.6)}${dot(18, 8.1, 0.6)}`
  const rosette = `${ring(5, 5, 3.4, 0.65)}${dot(5, 5, 1.2)}${dot(5, 0.8, 0.55)}${dot(9.2, 5, 0.55)}${dot(5, 9.2, 0.55)}${dot(0.8, 5, 0.55)}`
  return {
    sidebar: [
      layer(24, 9, flipY(9, hem), 'left bottom', 'repeat-x', 0.75),
      layer(9, 24, `<g transform="translate(9 0) rotate(90)">${hem}</g>`, 'right top', 'repeat-y', 0.75),
    ],
    sidebarBand: band(0, 9, 9, 0),
    composer: [
      layer(24, 9, hem, 'left top', 'repeat-x', 0.75),
      layer(10, 10, rosette, 'left bottom'), layer(10, 10, rosette, 'right bottom'),
    ],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(80, 10, `${sym(80, '<path d="M40 5C35 0.6 30.6 1.6 31.6 5C30.6 8.4 35 9.4 40 5Z"/><path d="M30 5H14" stroke-width=".55" stroke-dasharray="1 2.4"/>')}${dot(40, 5, 1.3)}`, 0.75),
    divider: piece(200, 14, `${sym(200, `<path d="M88 7H20" stroke-width=".7" stroke-dasharray="1 3"/><path d="M88 7C84 2.6 79.4 2.6 76.6 7C79.4 11.4 84 11.4 88 7"/>${dot(70, 7, 0.9)}${dot(16, 7, 0.9)}`)}${ring(100, 7, 5, 0.75)}${ring(100, 7, 2.6, 0.6)}${dot(100, 7, 0.9)}`, 0.8),
  }
}

function botanical(): OrnamentKit {
  // A branch grows in from one corner; a sprig answers it from the opposite one.
  const branch = `<path d="M178 10.6C140 9.6 92 7 2 2.8"/>
${fill('M148 10C150 4.6 158 3.2 162 5.6C159.6 9.4 153.6 10.6 148 10Z')}<path d="M126 8.8C123.4 3.6 115.6 2.8 112 5.4C115 8.8 120.6 9.6 126 8.8Z"/>
${fill('M98 7.6C100.4 3 107.4 2 110.6 4.2C108.2 7.4 103 8.2 98 7.6Z')}<path d="M74 6.2C71.8 2.2 65.4 1.6 62.4 3.8C65 6.4 69.6 7 74 6.2Z"/>
${fill('M44 4.8C46 1.4 51.6 0.6 54.2 2.4C52.2 5 48 5.6 44 4.8Z')}${ring(88, 3.4, 2, 0.7)}${dot(88, 3.4, 0.8)}${dot(30, 3.2, 1)}${dot(24, 2.4, 0.8)}`
  const sprig = `<path d="M2 2C20 3 40 5.6 66 8"/>${fill('M18 3C20 7 26 8.4 29 6.6C27 3.6 22.6 2.6 18 3Z')}<path d="M36 4.6C38.4 1 43.8 0.4 46.6 2.2C44.6 4.8 40.6 5.6 36 4.6Z"/>${dot(56, 7.2, 0.9)}`
  return {
    sidebar: [
      layer(150, 10, `<path d="M148 8.6C110 7.6 70 5.6 2 2.4"/>${fill('M120 7.6C122 3.4 128.6 2.4 131.6 4.4C129.6 7.2 124.6 8 120 7.6Z')}<path d="M96 6.4C93.8 2.6 87.6 2 84.6 4C87 6.6 91.6 7.2 96 6.4Z"/>${fill('M64 4.8C66 1.6 71 1 73.4 2.6C71.6 4.8 67.8 5.6 64 4.8Z')}${dot(40, 3.4, 1)}`, 'right bottom'),
      // A vine down the inner edge.
      layer(9, 72, `<path d="M6 0C3 12 9 24 6 36C3 48 9 60 6 72"/>${fill('M5.4 16C2 13 1.2 8.6 2.6 6C5 7.8 6 11.6 5.4 16Z')}<path d="M6.6 52C8.6 48.6 8.6 44.6 7.4 42"/>${dot(6.8, 32, 0.8)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(0, 9, 10, 0),
    composer: [layer(180, 12, branch, 'right bottom'), layer(70, 10, sprig, 'left top')],
    composerBand: band(10, 10, 12, 10),
    reserveTop: 0,
    header: piece(76, 10, `${sym(76, `<path d="M38 8C33 2.4 25 1.8 20.6 5C25.6 8.6 32 9.4 38 8Z"/>${thin('M20 5.4H8')}`)}${dot(38, 8, 1)}`),
    divider: piece(210, 16, `${sym(210, `<path d="M98 9C76 9 50 8 18 7"/>${fill('M84 8.8C86.6 3.8 94 2.6 97.4 5C95 8.4 89.4 9.6 84 8.8Z')}<path d="M62 8.4C59.6 3.8 52.6 3 49.4 5.2C52 8.2 57.2 9.2 62 8.4Z"/>${fill('M40 7.8C41.8 4.4 47 3.8 49.4 5.4')}${dot(14, 7, 1)}`)}${ring(105, 8, 3.6, 0.75)}${dot(105, 8, 1.2)}`),
  }
}

function nouveau(): OrnamentKit {
  // Whiplash lines that dip and rise, ending in buds: the corners answer each other.
  const corner = `<path d="M1 10C1 4.4 4.2 1.6 10 1.6C17.6 1.6 20.6 6.4 28 5C34 3.8 38 1.4 56 1.4"/>${thin('M4.2 10C4.2 6.6 6.4 5 9.4 5C13 5 14.4 7.4 17.6 7.6', 0.6)}
<path d="M28 5C27.2 8 29.4 9.6 31.4 7.4"/>${dot(31.6, 7.2, 0.9)}${dot(57, 1.4, 1)}`
  return {
    sidebar: [
      layer(160, 10, `<path d="M2 10C8 4.4 30 1.6 80 1.6C130 1.6 152 4.4 158 10"/>${thin('M14 10C20 6.4 38 5 80 5C122 5 140 6.4 146 10', 0.6)}${dot(80, 1.6, 1.3)}`, 'center top'),
      layer(9, 96, `<path d="M6.4 0V96"/><path d="M6.4 40C2.6 36 2 30 4 26C5.6 30.6 6.4 34.6 6.4 40"/><path d="M6.4 70C3.6 72 3 76 4.4 78"/>${dot(4.4, 78.4, 0.9)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: corners(58, 10, corner),
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(70, 10, `${sym(70, `<path d="M35 9C33 5 29 3.4 24 4.4C19 5.4 15 3.4 12 1.6"/>`)}<path d="M35 9C33.4 6.4 33.6 3.4 35 1.2C36.4 3.4 36.6 6.4 35 9Z"/>`),
    divider: piece(220, 16, sym(220, `<path d="M110 13C104 6 96 3.6 86 6C74 9 66 13 54 11C44 9.4 36 6 18 7"/>${thin('M110 13C106 9.4 101 8 95 9', 0.6)}<path d="M54 11C53 14 55.4 15.4 57.4 13.4"/>${dot(57.6, 13.2, 0.9)}${dot(14, 7, 1.1)}`)),
  }
}

function wave(): OrnamentKit {
  // Seigaiha waves along the lower hem; cloud scrolls in the upper corners.
  const seigaiha = `<path d="M0 10A10 10 0 0 1 20 10"/>${thin('M3.6 10A6.4 6.4 0 0 1 16.4 10', 0.65)}${thin('M7 10A3 3 0 0 1 13 10', 0.6)}`
  const cloud = `<path d="M2 9C1 5 4.2 2 7.6 3.6C8.6 0.6 14.2 0.6 15.2 4C17.2 2 21.4 3 21 6.6C20.6 8.6 18 9 17 7.4"/><path d="M7.6 3.6C9.2 5 8.2 7.2 6.4 6.8"/>${thin('M21 6.6H58')}${dot(61, 6.6, 0.9)}`
  return {
    sidebar: [
      layer(20, 10, seigaiha, 'left bottom', 'repeat-x', 0.8),
      layer(9, 36, `<path d="M6.5 0V12"/><path d="M6.5 23V36"/><path d="M6.5 12C2.6 12 1.8 17 4.8 17.5C1.8 18 2.6 23 6.5 23"/>`, 'right top', 'repeat-y', 0.8),
    ],
    sidebarBand: band(0, 9, 10, 0),
    composer: [layer(20, 10, seigaiha, 'left bottom', 'repeat-x', 0.8), layer(62, 10, cloud, 'left top', undefined, 0.85), layer(62, 10, flipX(62, cloud), 'right top', undefined, 0.85)],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(84, 10, `${sym(84, `${thin('M30 6H10')}`)}<path d="M33 8.6C32 5.4 35 3 38 4.4C39 1.4 45 1.4 46 4.4C49 3 52 5.4 51 8.6"/><path d="M38 4.4C39.6 5.6 38.8 7.4 37.2 7.2"/>`, 0.85),
    divider: piece(210, 16, `${sym(210, `${thin('M80 10H18')}${dot(14, 10, 1)}<path d="M88 14A8 8 0 0 1 104 14" stroke-width=".7"/>`)}<path d="M93 9.6C92 5.4 96 2.4 99.6 4.2C101 0.8 109 0.8 110.4 4.2C114 2.4 118 5.4 117 9.6"/><path d="M99.6 4.2C101.4 5.8 100.4 8 98.4 7.6"/>`, 0.85),
  }
}

function celestial(): OrnamentKit {
  // Star charts: a constellation along the top, an orbit below, a crescent moon.
  const constellation = `${thin('M190 5L160 3L132 7L104 4L70 6', 0.5)}${star(190, 5, 3.4)}${star(160, 3, 1.9)}${star(132, 7, 2.3)}${star(104, 4, 1.5)}${star(70, 6, 1.9)}
${fill('M44 1.2A4 4 0 1 0 44 8.8A3.1 3.1 0 1 1 44 1.2Z')}${dot(26, 5, 0.6)}${dot(14, 3, 0.5)}`
  const orbit = `<path d="M2 9C40 1 110 1 158 7" stroke-width=".6" stroke-dasharray="2 3"/>${dot(118, 2.7, 1.7)}<ellipse cx="118" cy="2.7" rx="3.6" ry="1.1" stroke-width=".5"/>${star(40, 5.6, 1.6)}`
  return {
    sidebar: [
      layer(200, 10, `${thin('M10 8C60 1 140 1 190 8', 0.5)}${star(100, 3, 2.6)}${star(62, 4.8, 1.4)}${star(140, 4.6, 1.6)}${dot(30, 6.4, 0.6)}${dot(170, 6.6, 0.6)}`, 'center top'),
      layer(9, 56, `<path d="M6.5 0V56" stroke-width=".7" stroke-dasharray="1 4"/>${star(6.5, 28, 2.4)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [layer(200, 10, constellation, 'right top'), layer(160, 10, orbit, 'left bottom')],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(76, 10, `<ellipse cx="38" cy="5" rx="16" ry="3.4" stroke-width=".6"/>${star(38, 5, 4.4)}${thin('M18 5H6')}${thin('M58 5H70')}`),
    divider: piece(220, 16, `${sym(220, `${thin('M92 8H22', 0.55)}${dot(80, 8, 0.8)}${dot(66, 8, 0.6)}${star(48, 8, 1.8)}${dot(18, 8, 0.8)}`)}${star(110, 8, 6.2)}${ring(110, 8, 3, 0.5)}`),
  }
}

function deco(): OrnamentKit {
  // Art deco: stepped corners, and a fan and diamond at the centre of the lower edge.
  const corner = `<path d="M1 10V1H38"/>${thin('M4 10V4H28', 0.7)}${thin('M7 10V7H16', 0.7)}`
  const base = `<path d="M1 9V2H54L60 8H132L138 2H191V9"/><path d="M96 1L99 4.5L96 8L93 4.5Z" fill="white" stroke="none"/>${thin('M80 4.5H90M102 4.5H112', 0.7)}`
  return {
    sidebar: [
      layer(192, 10, base, 'center bottom', undefined, 0.85),
      rail(28, `${thin('M3.4 0V28', 0.6)}<path d="M3.4 12L5 14.2L6.5 12" stroke-width=".7"/>`),
    ],
    sidebarBand: band(0, 9, 10, 0),
    composer: [layer(192, 10, base, 'center bottom', undefined, 0.85), ...corners(40, 10, corner)],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(80, 10, `${[-60, -36, -12, 12, 36, 60].map(a => { const r = (a * Math.PI) / 180; return thin(`M40 9.5L${(40 + Math.sin(r) * 9).toFixed(2)} ${(9.5 - Math.cos(r) * 9).toFixed(2)}`, 0.7) }).join('')}<path d="M29 9.5H6M51 9.5H74"/>`),
    divider: piece(220, 14, `${sym(220, `<path d="M98 7H30L26 3H10"/>${thin('M98 10H34L31 12H14', 0.6)}`)}<path d="M110 1L116 7L110 13L104 7Z"/>${dot(110, 7, 1.6)}`),
  }
}

function circuit(): OrnamentKit {
  // Traces with nodes and vias, bracketing two opposite corners.
  const bracket = `<path d="M1 10V5L5 1H40"/>${dot(43, 1, 1.3)}${thin('M6 10V7.4L8.4 5H22', 0.6)}${ring(25, 5, 1, 0.6)}`
  const track = `<path d="M1 7H62L68 2H122L128 7H191"/>${dot(122, 2, 1.4)}${ring(183, 4, 1.6, 0.6)}${thin('M150 9.5V10M158 9.5V10M166 9.5V10', 1)}`
  return {
    sidebar: [
      layer(192, 10, flipY(10, track), 'left top', undefined, 0.85),
      layer(9, 64, `<path d="M6.5 0V24L3.4 28V40L6.5 44V64"/>${dot(3.4, 34, 1.1)}${ring(6.5, 52, 1, 0.6)}`, 'right top', 'repeat-y', 0.85),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [
      layer(48, 10, bracket, 'left top', undefined, 0.85), layer(48, 10, flipXY(48, 10, bracket), 'right bottom', undefined, 0.85),
      layer(192, 10, flipX(192, track), 'left bottom', undefined, 0.85),
    ],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(90, 10, `<path d="M2 5H34M56 5H88"/>${fill('M38 3H42V7H38ZM44 3H46V7H44ZM48 3H52V7H48Z')}${dot(2, 5, 1.1)}${dot(88, 5, 1.1)}`, 0.85),
    divider: piece(220, 14, `${sym(220, `<path d="M96 7H60L54 2H18"/>${ring(14, 2, 1.6, 0.7)}${dot(60, 7, 1.2)}`)}${ring(110, 7, 4, 0.8)}${dot(110, 7, 1.6)}`, 0.85),
  }
}

function print(): OrnamentKit {
  // A printed sheet: crop marks in the corners, a registration target, a spine of rules, a hedera leaf.
  const crop = `${thin('M1 9.5V1H9.5', 0.75)}${thin('M4 10V4H10', 0.5)}`
  const register = `<path d="M2 1V9M0 5H10M16 5H76M86 1V9M80 5H96M22 8H70"/>${ring(86, 5, 3, 0.8)}`
  return {
    sidebar: [
      layer(8, 240, `<path d="M6 0V240"/>${thin('M2.4 14V226', 0.6)}${thin('M0 24H6M0 60H6M0 96H6M0 132H6M0 168H6M0 204H6', 0.5)}`, 'left center'),
      layer(10, 10, crop, 'right top'), layer(10, 10, flipY(10, flipX(10, crop)), 'right bottom'),
    ],
    sidebarBand: band(10, 10, 10, 8),
    composer: [layer(98, 10, register, 'left bottom', undefined, 0.9), layer(10, 10, crop, 'left top'), layer(10, 10, flipX(10, crop), 'right top'), layer(10, 10, flipXY(10, 10, crop), 'right bottom')],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    // A hedera, the printer's leaf, between two rules.
    header: piece(100, 10, `${thin('M4 5H40M60 5H96', 0.7)}${fill('M50 9C46 7.6 43.6 5 44.6 2.8C45.6 0.8 48.4 1 50 3.2C51.6 1 54.4 0.8 55.4 2.8C56.4 5 54 7.6 50 9Z')}`),
    divider: piece(200, 12, `${thin('M12 6H88M112 6H188', 0.7)}${thin('M30 9H82M118 9H170', 0.45)}${fill('M100 11C95.4 9.4 92.6 6.4 93.8 3.8C95 1.4 98.2 1.6 100 4.2C101.8 1.6 105 1.4 106.2 3.8C107.4 6.4 104.6 9.4 100 11Z')}`),
  }
}

function fret(): OrnamentKit {
  // Traditional Chinese key-fret meander (回纹): continuous interlocking right angles.
  const tile = '<path d="M0 8H6V2H18V6H12V4H15M18 8H22"/>'
  const corner = '<path d="M1 14V1H14V6H6V10H10V4"/>'
  return {
    sidebar: [
      layer(22, 10, tile, 'left top', 'repeat-x', 0.85),
      rail(22, '<path d="M2 2H6.5V10H3V6H5M6.5 14H2V20H6.5" stroke-width=".8"/>'),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [
      layer(22, 9, tile, 'left top', 'repeat-x', 0.8),
      layer(22, 9, flipY(9, tile), 'left bottom', 'repeat-x', 0.8),
      ...corners(16, 16, corner),
    ],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(108, 10, `${sym(108, '<path d="M44 2H34V8H24V4H29M20 5H8"/>')}<rect x="49" y="2" width="10" height="6"/><rect x="52" y="4" width="4" height="2"/>`, 0.85),
    divider: piece(216, 12, `${sym(216, '<path d="M92 3H80V9H68V5H74M64 6H20V3H14V9H24"/>')}<rect x="102" y="2" width="12" height="8"/><rect x="105" y="4.5" width="6" height="3"/>`, 0.85),
  }
}

function cloud(): OrnamentKit {
  // Auspicious ruyi clouds (祥云): double-scroll cloud heads and trailing mist tails.
  const corner = '<path d="M2 9C2 4.5 5.5 2 9.5 3.4C11.5 0.8 17 1.2 18 4.4C20.5 2.6 25 3.6 24.4 6.8C23.8 9 20.5 9.2 19.6 7.4"/><path d="M9.5 3.4C11 5.2 9.8 7.2 7.8 6.8"/>' + thin('M25 6.8H52', 0.7) + dot(52, 6.8, 0.9)
  const crest = sym(164, '<path d="M82 8.5C78 8.5 76 5.2 78.5 3.2C80.5 1.6 82 2.4 82 4"/><path d="M77.5 6.2C73 2 65 2.2 62.5 5.6C60.5 8 63.5 9.5 65.2 7.8"/>' + thin('M61 6.4H16', 0.65) + dot(12, 6.4, 0.9))
  return {
    sidebar: [
      layer(188, 10, sym(188, '<path d="M94 8C90 3 82 2.4 79 5.8C77 8 80 9.4 82 7.8"/>' + thin('M77 6.6H20', 0.7)), 'center bottom', undefined, 0.85),
      layer(9, 44, '<path d="M6.5 0V14C2.4 15 1.8 20.5 5.4 22C1.8 23.5 2.4 29 6.5 30V44"/>' + dot(3.4, 22, 0.85), 'right top', 'repeat-y', 0.85),
    ],
    sidebarBand: band(0, 9, 10, 0),
    composer: [layer(164, 10, crest, 'center top', undefined, 0.85), ...corners(54, 10, corner)],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(96, 10, sym(96, '<path d="M48 8.2C44 8.2 41.5 5 43.8 2.8C45.5 1.2 48 2 48 4"/><path d="M42.5 6C38 2.4 32 3 30 6"/>' + thin('M28 6H10', 0.65)), 0.85),
    divider: piece(214, 14, sym(214, '<path d="M107 10C102 4 93 2.5 89 6.5C87 8.8 90 10.6 92 8.8"/><path d="M88 7.5C82 4.2 75 4.6 72 7.8"/>' + thin('M70 7.8H18', 0.65) + dot(14, 7.8, 1)), 0.85),
  }
}

function icecrack(): OrnamentKit {
  // Classical Chinese ice-crack lattice (冰裂): crisp polygonal crystal facets along the rim.
  const shard = '<path d="M0 8L18 2L38 7L60 1L84 6L106 2L126 8L144 3"/><path d="M18 2L28 9M60 1L52 9M84 6L96 9M106 2L114 9"/>' + thin('M38 7L46 1M126 8L134 1', 0.65)
  const cap = '<path d="M1 9L11 2L24 7L33 1"/><path d="M11 2L16 9M24 7L29 9"/>'
  return {
    sidebar: [
      layer(144, 10, shard, 'left bottom', undefined, 0.85),
      layer(9, 52, '<path d="M6.5 0L2 14L7 27L2.5 40L6.5 52"/><path d="M2 14L8.5 18M7 27L1 31M2.5 40L8.5 44"/>', 'right top', 'repeat-y', 0.8),
    ],
    sidebarBand: band(0, 9, 10, 0),
    composer: [
      layer(144, 10, shard, 'left top', undefined, 0.85),
      layer(144, 10, flipXY(144, 10, shard), 'right bottom', undefined, 0.85),
      layer(34, 10, cap, 'right top', undefined, 0.85),
    ],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(92, 10, '<path d="M6 5L22 2L36 8L46 2L56 8L70 2L86 5"/><path d="M22 2L28 9M46 2V9M70 2L64 9"/>', 0.8),
    divider: piece(212, 14, '<path d="M14 7L42 2L66 11L94 3L106 11L118 3L146 11L170 2L198 7"/><path d="M42 2L52 12M94 3L86 12M118 3L126 12M170 2L160 12"/>', 0.8),
  }
}

function vine(): OrnamentKit {
  // Intertwining climbing vine (藤蔓): flowing double stems with spiral tendrils and berries.
  const runner = '<path d="M0 5C14 1 28 9 42 5C56 1 70 9 84 5"/><path d="M14 3.5C16 1 20 1 21 3C19 5 16 5 14 3.5Z" fill="white" stroke="none"/><path d="M56 3.5C58 1 62 1 63 3C61 5 58 5 56 3.5Z" fill="white" stroke="none"/>' + thin('M30 6.5C32 9 36 8.6 36.5 6.4', 0.7) + dot(72, 7.6, 1)
  return {
    sidebar: [
      layer(168, 10, '<path d="M4 7C30 2 58 8 84 4C110 8 138 2 164 7"/>' + fill('M42 4.5C45 1.2 51 1 53 3.2C50 5.6 45 5.8 42 4.5Z') + fill('M126 4.5C123 1.2 117 1 115 3.2C118 5.6 123 5.8 126 4.5Z') + dot(84, 7.6, 1.1), 'left top', undefined, 0.85),
      layer(9, 60, '<path d="M6 0C2.2 10 8.2 20 5 30C2.2 40 8.2 50 6 60"/>' + fill('M4.5 14C1 12 1 8 3 6.5C5 8.5 5.5 11.5 4.5 14Z') + dot(3.2, 44, 1), 'right top', 'repeat-y', 0.85),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [
      layer(84, 10, runner, 'left top', 'repeat-x', 0.8),
      layer(84, 10, flipY(10, runner), 'right bottom', 'repeat-x', 0.8),
    ],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(94, 10, sym(94, '<path d="M47 5C39 1.5 31 8.5 23 5C17 2.8 12 4 8 6"/>' + fill('M34 4C36 1.2 41 1 42.5 3C40 5.2 36 5.4 34 4Z') + dot(18, 7.5, 0.9)), 0.8),
    divider: piece(218, 14, `${sym(218, '<path d="M100 7C86 2 72 12 58 7C44 2 30 11 16 7"/>' + fill('M78 6C81 2.2 87 2 89 4.5C86 7.4 81 7.6 78 6Z') + fill('M38 6C41 2.4 46 2.2 48 4.4') + dot(58, 10.6, 1))}${ring(109, 7, 3.2, 0.8)}${dot(109, 7, 1.1)}`, 0.85),
  }
}

function pixel(): OrnamentKit {
  // Crisp stepped retro-pixel borders (像素边): pure 2px pixel blocks, zero curves.
  const px = (x: number, y: number, w = 2, h = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="white" stroke="none"/>`
  const hRun = px(0, 2, 4, 2) + px(4, 4, 4, 2) + px(8, 2, 4, 2) + px(12, 4, 4, 2)
  const vRun = px(4, 0, 2, 4) + px(2, 4, 2, 4) + px(4, 8, 2, 4) + px(2, 12, 2, 4)
  const corner = px(0, 0, 10, 2) + px(0, 2, 2, 8) + px(4, 4, 4, 2) + px(12, 0, 4, 2) + px(18, 0, 2, 2) + px(0, 8, 2, 2)
  return {
    sidebar: [
      layer(16, 8, hRun, 'left top', 'repeat-x', 0.5),
      layer(8, 16, vRun, 'right top', 'repeat-y', 0.5),
    ],
    sidebarBand: band(8, 8, 0, 0),
    composer: [
      layer(16, 8, hRun, 'left bottom', 'repeat-x', 0.5),
      ...corners(24, 10, corner),
    ],
    composerBand: band(10, 10, 10, 10),
    reserveTop: 0,
    header: piece(88, 10, px(42, 2, 4, 2) + px(40, 4, 8, 2) + px(42, 6, 4, 2) + px(10, 4, 26, 2) + px(52, 4, 26, 2) + px(4, 4, 2, 2) + px(82, 4, 2, 2), 0.5),
    divider: piece(204, 12, px(100, 2, 4, 2) + px(98, 4, 8, 4) + px(100, 8, 4, 2) + px(24, 5, 68, 2) + px(112, 5, 68, 2) + px(16, 5, 4, 2) + px(184, 5, 4, 2) + px(10, 5, 2, 2) + px(192, 5, 2, 2), 0.5),
  }
}

const KITS: Record<Exclude<BuiltinFrame, 'none'>, () => OrnamentKit> = {
  filigree, baroque, lace, botanical, nouveau, wave, celestial, deco, circuit, print,
  fret, cloud, icecrack, vine, pixel,
}
const cache = new Map<string, OrnamentKit>()

/** The drawings for one family, or `null` for none. */
export function ornamentKit(frame: string): OrnamentKit | null {
  if (!Object.hasOwn(KITS, frame)) return null
  let kit = cache.get(frame)
  if (!kit) { kit = KITS[frame as Exclude<BuiltinFrame, 'none'>](); cache.set(frame, kit) }
  return kit
}

/** A clip that keeps only the bands along a box's edges (the middle, where its content is, stays clear). */
export function bandClip(b: Band): string {
  const t = `${b.top}px`, l = `${b.left}px`, r = `calc(100% - ${b.right}px)`, bo = `calc(100% - ${b.bottom}px)`
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l} ${t}, ${l} ${bo}, ${r} ${bo}, ${r} ${t}, ${l} ${t})`
}
