/**
 * The ornament families a theme can choose (`presentation.frame`), as original
 * line drawings for the edges of cc-haha's parts: the sidebar, the composer,
 * the session header and the new-session greeting.
 *
 * Each family is a small, composed set rather than one motif repeated: a main
 * piece where that family puts its weight (a crest on top, a hem along an
 * edge, a branch growing from a corner), corner clasps, a running border down
 * the sidebar's inner edge, a fleuron under the header and a divider under the
 * greeting. Classical families are symmetrical and frame all four corners;
 * natural and celestial ones grow organically from an edge.
 *
 * Everything here is a crisp multi-weight vector mask: primary strokes, fine
 * filigree hairlines, and solid jewel/petal accents painted with metallic gilt,
 * luminous glow, or flat ink by presentation.ts and strictly clipped to thin
 * edge bands so no drawing ever touches text or controls.
 */

export const FRAMES = ['none', 'filigree', 'baroque', 'lace', 'botanical', 'nouveau', 'wave', 'celestial', 'deco', 'circuit', 'print', 'fret', 'cloud', 'icecrack', 'vine', 'pixel', 'origami'] as const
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

function svg(w: number, h: number, body: string, stroke = 1.25): string {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g fill="none" stroke="white" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(doc)}")`
}
const flipX = (w: number, body: string) => `<g transform="translate(${w} 0) scale(-1 1)">${body}</g>`
const flipY = (h: number, body: string) => `<g transform="translate(0 ${h}) scale(1 -1)">${body}</g>`
const flipXY = (w: number, h: number, body: string) => `<g transform="translate(${w} ${h}) scale(-1 -1)">${body}</g>`
/** A left half and its mirror image. */
const sym = (w: number, half: string) => half + flipX(w, half)
const dot = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="white" stroke="none"/>`
const ring = (x: number, y: number, r: number, sw = 0.85) => `<circle cx="${x}" cy="${y}" r="${r}" stroke-width="${sw}"/>`
const thin = (d: string, sw = 0.78) => `<path d="${d}" stroke-width="${sw}"/>`
const bold = (d: string, sw = 1.55) => `<path d="${d}" stroke-width="${sw}"/>`
const fill = (d: string) => `<path d="${d}" fill="white" stroke="none"/>`
const diamond = (x: number, y: number, rx: number, ry = rx) => fill(`M${x} ${y - ry}L${x + rx} ${y}L${x} ${y + ry}L${x - rx} ${y}Z`)
/** A crisp four-pointed star with bright diamond core. */
const star = (x: number, y: number, r: number) => {
  const k = r * 0.28
  return fill(`M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`)
}
/** An eight-pointed astrolabe compass star. */
const star8 = (x: number, y: number, r: number) => {
  const s = r * 0.52
  const k = r * 0.22
  return star(x, y, r) + fill(`M${x - s} ${y - s}L${x - k * 0.6} ${y - k}L${x} ${y}L${x - k} ${y - k * 0.6}Z`)
    + fill(`M${x + s} ${y - s}L${x + k} ${y - k * 0.6}L${x} ${y}L${x + k * 0.6} ${y - k}Z`)
    + fill(`M${x + s} ${y + s}L${x + k * 0.6} ${y + k}L${x} ${y}L${x + k} ${y + k * 0.6}Z`)
    + fill(`M${x - s} ${y + s}L${x - k} ${y + k * 0.6}L${x} ${y}L${x - k * 0.6} ${y + k}Z`)
}
/** The four corners of a box from one drawing made for its top-left corner. */
function corners(w: number, h: number, topLeft: string, bottom = topLeft, bh = h, stroke = 1.25): OrnamentLayer[] {
  return [
    { image: svg(w, h, topLeft, stroke), position: 'left top', size: `${w}px ${h}px` },
    { image: svg(w, h, flipX(w, topLeft), stroke), position: 'right top', size: `${w}px ${h}px` },
    { image: svg(w, bh, flipY(bh, bottom), stroke), position: 'left bottom', size: `${w}px ${bh}px` },
    { image: svg(w, bh, flipXY(w, bh, bottom), stroke), position: 'right bottom', size: `${w}px ${bh}px` },
  ]
}
const layer = (w: number, h: number, body: string, position: string, repeat?: OrnamentLayer['repeat'], stroke?: number): OrnamentLayer =>
  ({ image: svg(w, h, body, stroke), position, size: `${w}px ${h}px`, ...(repeat ? { repeat } : {}) })
const piece = (w: number, h: number, body: string, stroke?: number) => ({ image: svg(w, h, body, stroke), position: 'center', size: `${w}px ${h}px`, width: w, height: h })
const band = (top: number, right: number, bottom: number, left: number): Band => ({ top, right, bottom, left })

/* ── Shared motifs ── */

/** A running border for the sidebar's inner edge: a rule with a motif every `h` pixels. */
const rail = (h: number, motif: string, rule = 'M6.5 0V' + h) => layer(9, h, `<path d="${rule}" stroke-width="1.2"/>${motif}`, 'right top', 'repeat-y')

/* ── The 15 crafted families ── */

function filigree(): OrnamentKit {
  // Gilded Renaissance filigree: sculpted diamond fleur-de-lis crest, opposed volutes, pearl filigree & bottom jewel clasp.
  const crestHalf = `${fill('M150 2.4C147.6 5.4 147.2 8.8 150 11.4C152.8 8.8 152.4 5.4 150 2.4Z')}${fill('M150 21.6C147.6 18.6 147.2 15.2 150 12.6C152.8 15.2 152.4 18.6 150 21.6Z')}
${diamond(150, 12, 3.2, 3.2)}${fill('M144.8 12C141.2 8.2 135.4 8.2 132 11.2C135.4 14.4 141.2 15.2 144.8 12Z')}
${bold('M132 11.2C124.6 3.2 111.5 2.8 105.6 9.2C101.6 13.8 105.4 19.6 110.8 17.8C114.2 16.6 113.4 12.6 110.4 13', 1.5)}
${thin('M128.4 12C123.2 7.2 114.8 6.8 110 10.6', 0.8)}
<path d="M126.5 14.6C121 21 112.4 21.8 107.6 20.2" stroke-width="1.25"/>${fill('M118.4 18.6C115.8 21.6 111.2 22.4 108.4 20.8C111.2 19.2 114.8 18.4 118.4 18.6Z')}
${bold('M103 12H42', 1.15)}${thin('M98 8.8H58', 0.72)}${thin('M94 15.2H66', 0.65)}
<path d="M84 12C81.2 8 76.4 7.4 73.6 9.8M84 12C81.2 16 76.4 16.6 73.6 14.2" stroke-width="1.1"/>
${diamond(40, 12, 2.8, 2.1)}${dot(32.5, 12, 1.25)}${dot(26.5, 12, 0.85)}`
  const topCorner = `${bold('M2.2 25V12C2.2 6.2 6.2 2.2 12 2.2H38', 1.6)}${thin('M6.2 25V13.8C6.2 9.2 9.2 6.2 13.8 6.2H31', 0.85)}
<path d="M12 2.2C17.2 2.2 18.4 8.6 13.8 9.6C11.2 10.2 10 7.4 12.2 6.4" stroke-width="1.25"/>
${fill('M4.4 6.2C7.4 4.2 10.6 5.4 9.6 8.4C7.2 9.4 4.8 8.2 4.4 6.2Z')}${diamond(38, 2.2, 1.9, 1.5)}<path d="M2.2 18.2C5.6 17.4 8 19.4 7.8 22.8" stroke-width="1.05"/>`
  const bottomCorner = `${bold('M2.2 0.8V3.2C2.2 6.6 4.4 8.2 8.2 8.2H38', 1.5)}${thin('M5.6 0.8V2.6C5.6 4.6 6.8 5.2 9 5.2H26', 0.8)}${diamond(38, 8.2, 1.8, 1.4)}`
  const bottomCenter = sym(188, `${diamond(94, 5.2, 3.6, 2.4)}<path d="M87 5.2C82.4 1.6 76.4 2.2 75 5.4C74.2 7.8 77.2 8.8 78.6 7" stroke-width="1.2"/>${bold('M73 5.2H18', 1.05)}${thin('M66 2.8H32', 0.65)}${dot(13, 5.2, 1.25)}`)
  return {
    sidebar: [
      layer(220, 10, sym(220, `${diamond(110, 5, 3.2, 2.8)}<path d="M105 5C98.8 0.6 90.8 0.8 87 4.4C85 6.8 87.6 8.8 90 7.2" stroke-width="1.25"/>${bold('M85 5H18', 1.05)}${dot(13, 5, 1.2)}`), 'center top'),
      rail(44, `${diamond(6.5, 22, 2.4, 4.4)}${dot(6.5, 11, 1.1)}${dot(6.5, 33, 1.1)}${thin('M3.2 0V44', 0.72)}`),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [
      layer(300, 24, sym(300, crestHalf), 'center top'),
      ...corners(40, 26, topCorner, bottomCorner, 10),
      layer(188, 10, bottomCenter, 'center bottom'),
    ],
    composerBand: band(26, 10, 10, 10),
    reserveTop: 26,
    header: piece(128, 10, sym(128, `${diamond(64, 5, 3.8, 3.4)}${bold('M56 5H16', 1.1)}<path d="M16 5C11.4 5 9.6 2 12.2 1.4" stroke-width="1.15"/>${dot(7, 5, 1.25)}`)),
    divider: piece(180, 12, sym(180, `${diamond(90, 6, 4.2, 3.8)}${dot(90, 6, 1.2)}<path d="M82 6C77.4 2 71.8 2.6 70.6 6.2C69.8 8.8 72.8 9.6 74.2 7.8" stroke-width="1.25"/>${bold('M68 6H18', 1.1)}${dot(12, 6, 1.25)}`)),
  }
}

function baroque(): OrnamentKit {
  // Royal Baroque cartouche: deeply fluted gilded scallop shell, carved acanthus leaves, bold double volutes & base clasp.
  const crestHalf = `${bold('M180 4C173.4 4 167.8 6.8 164 12.6L180 26', 1.55)}
${fill('M180 24.4L168.4 11.4C171.6 7.4 175.6 5.6 180 5.6Z')}
<path d="M180 26L168.8 11M180 26L173.8 6.6M180 26V4" stroke-width="1.15"/>
${bold('M163.5 14.4C155.2 3.2 138.8 3.2 134 12C130.8 18.2 137.4 22.8 142 18.8C144.8 16.4 142.2 13 139.6 14.6', 1.6)}
${thin('M158.6 14.2C152.8 7.4 142.2 7.2 138.4 12.2', 0.82)}
${bold('M134 12C124.4 21 109.6 21.4 101.6 14.6C96 10 89 11.4 86.4 15.6', 1.4)}
${fill('M154 18.2C149.8 23.2 142.6 24.8 136.8 23C141.4 20.6 147.8 18.8 154 18.2Z')}
${fill('M120 17C117 22 111.4 24 107 23.2C109.8 20.6 114.4 18.8 120 17Z')}
${bold('M86 15.6H40', 1.2)}${thin('M80 12H50', 0.72)}${dot(36, 15.6, 1.7)}${dot(29.6, 15.6, 1.05)}`
  const topCorner = `${bold('M2.2 27V14C2.2 6.8 6.8 2.2 14 2.2H40', 1.65)}${thin('M6.4 27V15.4C6.4 10.2 10.2 6.4 15.4 6.4H33', 0.85)}
<path d="M14 2.2C20 2.2 21.4 9.6 16 10.8C12.8 11.4 11.4 8.2 14 7.2" stroke-width="1.35"/>
${fill('M5 6.8C8.4 4.4 12 5.6 10.8 9.2C8.2 10.4 5.4 9.2 5 6.8Z')}
<path d="M2.2 19.6C6.4 18.2 10.2 20.8 9.6 25.4" stroke-width="1.2"/>${fill('M22 2.4C24.8 6 29.4 7 32.8 5C29.4 3.4 25.8 2.4 22 2.4Z')}${diamond(40, 2.2, 2, 1.5)}`
  const bottomCorner = `${bold('M2.2 0.8V2.8C2.2 6.6 4.6 8.4 8.6 8.4H40', 1.55)}${thin('M5.8 0.8V2.2C5.8 4.4 7 5.2 9.2 5.2H27', 0.82)}<path d="M8.6 8.4C11.6 8.4 12 5.4 9.8 5.2" stroke-width="1.1"/>${diamond(40, 8.4, 1.9, 1.5)}`
  const bottomClasp = sym(204, `${fill('M102 1.2C98 1.2 95.4 4.2 94.6 8.6L102 8.6Z')}<path d="M93.5 6.4C88.2 1.6 81.4 2.2 79.4 5.8C78.2 8.2 81.6 9.4 83.2 7.4" stroke-width="1.35"/>${bold('M77 6H20', 1.15)}${thin('M68 3.2H34', 0.7)}${dot(15, 6, 1.35)}`)
  return {
    sidebar: [
      layer(230, 10, sym(230, `${fill('M115 1.4C111.8 1.4 109.6 3.6 108.8 6.4L115 9.2Z')}<path d="M107.6 6.4C102.4 1 94.2 1 91.4 5.2C90 7.6 92.6 9.2 94.6 7.6" stroke-width="1.3"/>${bold('M89 5.6H20', 1.1)}${dot(15, 5.6, 1.3)}`), 'center top'),
      rail(20, `<ellipse cx="6.5" cy="6" rx="2.2" ry="3.9" fill="white" stroke="none"/>${dot(6.5, 12.8, 1.15)}${dot(6.5, 16.4, 1.15)}`, 'M3.2 0V20'),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [
      layer(360, 28, sym(360, crestHalf), 'center top'),
      ...corners(42, 28, topCorner, bottomCorner, 10),
      layer(204, 10, bottomClasp, 'center bottom'),
    ],
    composerBand: band(28, 10, 10, 10),
    reserveTop: 28,
    header: piece(96, 10, sym(96, `${fill('M48 1C44.4 1 41.4 3.4 40 6.8L48 9.4Z')}${bold('M38 6.6H12', 1.15)}${dot(7, 6.6, 1.3)}`)),
    divider: piece(190, 14, sym(190, `${fill('M95 1.4C91.8 4.4 91.8 8.2 95 12.8C98.2 8.2 98.2 4.4 95 1.4Z')}<path d="M88 6C83.6 2.2 78.2 3 77.4 6.6C76.8 9.2 79.8 10 81.2 8.2" stroke-width="1.3"/>${bold('M75 6.6H18', 1.15)}${thin('M66 9.8H30', 0.7)}${dot(13, 6.6, 1.35)}`)),
  }
}

function lace(): OrnamentKit {
  // Embroidered Victorian bobbin-lace: full scalloped eyelet hems along top & bottom + lush 4-corner rosettes.
  const hem = `${bold('M0 1.6H28', 1.25)}<path d="M0 3.2C2.4 10 11.6 10 14 3.2C16.4 10 25.6 10 28 3.2" stroke-width="1.2"/>
${thin('M3 3.2C4.8 7.6 9.2 7.6 11 3.2M17 3.2C18.8 7.6 23.2 7.6 25 3.2', 0.72)}
${ring(7, 5.4, 1.35, 0.78)}${ring(21, 5.4, 1.35, 0.78)}${dot(14, 3.2, 1.05)}${dot(7, 9.6, 1.05)}${dot(21, 9.6, 1.05)}${dot(3.2, 8.2, 0.7)}${dot(10.8, 8.2, 0.7)}${dot(17.2, 8.2, 0.7)}${dot(24.8, 8.2, 0.7)}`
  const cornerRosette = `${ring(6.5, 6.5, 4.4, 1.1)}${ring(6.5, 6.5, 2.2, 0.75)}${dot(6.5, 6.5, 1.45)}
${dot(6.5, 1.1, 1.05)}${dot(11.9, 6.5, 1.05)}${dot(6.5, 11.9, 1.05)}${dot(1.1, 6.5, 1.05)}
${dot(2.7, 2.7, 0.85)}${dot(10.3, 2.7, 0.85)}${dot(10.3, 10.3, 0.85)}${dot(2.7, 10.3, 0.85)}`
  return {
    sidebar: [
      layer(28, 11, flipY(11, hem), 'left bottom', 'repeat-x', 1.05),
      layer(10, 28, `<g transform="translate(10 0) rotate(90)">${hem}</g>`, 'right top', 'repeat-y', 1.05),
    ],
    sidebarBand: band(0, 10, 11, 0),
    composer: [
      layer(28, 11, hem, 'left top', 'repeat-x', 1.05),
      layer(28, 11, flipY(11, hem), 'left bottom', 'repeat-x', 1.05),
      ...corners(14, 14, cornerRosette, cornerRosette, 14, 1.05),
    ],
    composerBand: band(12, 12, 12, 12),
    reserveTop: 0,
    header: piece(96, 10, `${sym(96, '<path d="M48 5C42.2 0.8 37.2 1.8 38.4 5C37.2 8.2 42.2 9.2 48 5Z" stroke-width="1.15"/><path d="M36 5H14" stroke-width=".95" stroke-dasharray="1.4 2.4"/>')}${dot(48, 5, 1.8)}${dot(10, 5, 1.1)}`, 1.05),
    divider: piece(210, 14, `${sym(210, `<path d="M90 7H18" stroke-width="1" stroke-dasharray="1.4 2.8"/><path d="M90 7C85.6 2.2 80.2 2.2 77 7C80.2 11.8 85.6 11.8 90 7" stroke-width="1.15"/>${dot(71, 7, 1.2)}${dot(13, 7, 1.15)}`)}${ring(105, 7, 5.2, 1.15)}${ring(105, 7, 2.7, 0.8)}${dot(105, 7, 1.35)}`, 1.05),
  }
}

function botanical(): OrnamentKit {
  // Sculpted herbal branch growing from bottom-right + flowering sprig top-left (keeps exact 180×12 & 70×10 composition).
  const branch = `${bold('M178 10.6C136 9.8 84 7 4 3.4', 1.8)}
${thin('M176 7.8C152 7 124 5.4 98 4.4', 0.85)}
${fill('M146 10.2C148.4 2.6 159.8 1 165.6 4.8C162.4 10.2 154 11.4 146 10.2Z')}
${fill('M128 9.2C124.6 2.2 114.2 1.2 109.6 5C113.6 9.6 121 10.6 128 9.2Z')}
${fill('M96 7.8C99 1.6 108.4 0.6 112.8 4C109.4 8.2 102.4 9 96 7.8Z')}
${fill('M74 6.6C70.8 1.2 62 0.6 58 3.6C61.8 7.2 68 8 74 6.6Z')}
${fill('M42 5.2C44.8 0.8 52.2 0.2 55.6 2.6C52.6 6 47 6.8 42 5.2Z')}
${fill('M18 4C20.2 1 25.4 0.6 28 2.4C25.8 4.8 21.8 5.2 18 4Z')}
${ring(86, 4, 3, 1.2)}${dot(86, 4, 1.4)}${dot(171, 8.2, 1.6)}${dot(33, 4.4, 1.5)}${dot(12, 3.6, 1.2)}`
  const sprig = `${bold('M2 2.4C20 3.4 42 6 67 8.4', 1.7)}
${fill('M13 3C16 8.2 24.4 10 28.6 7.2C25.8 3.2 19.6 2 13 3Z')}
${fill('M34 4.8C37.4 0.4 45 0 48.8 2.4C46 6 40.2 6.8 34 4.8Z')}
${fill('M51 6.6C53.2 3.2 58.8 2.8 61.6 4.8C59.4 7.4 55 8 51 6.6Z')}
${dot(65, 8.2, 1.55)}`
  return {
    sidebar: [
      layer(158, 10, `${bold('M156 8.6C116 7.6 72 5.6 4 2.4', 1.5)}${fill('M124 7.8C126.4 3 133.6 1.8 137 4.2C134.8 7.4 129.2 8.4 124 7.8Z')}${fill('M98 6.6C95.4 2.2 88.6 1.6 85.2 4C88 7 93.2 7.6 98 6.6Z')}${fill('M66 4.8C68.2 1.2 74 0.6 76.8 2.6C74.8 5.2 70.4 6 66 4.8Z')}${dot(42, 3.4, 1.4)}${dot(34, 3, 1.1)}`, 'right bottom'),
      layer(9, 68, `${bold('M6.2 0C2.6 12 9 23 5.8 34C2.6 45 9 56 6.2 68', 1.35)}${fill('M5.4 16.5C1.4 13.4 0.8 8.4 2.6 5.6C5.4 7.6 6.4 11.8 5.4 16.5Z')}${fill('M6.4 51.5C8.8 48.2 9 43.8 7.2 41.2C5.4 43.8 5.4 48 6.4 51.5Z')}${dot(3.2, 32, 1.2)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(0, 9, 10, 0),
    composer: [layer(180, 12, branch, 'right bottom'), layer(70, 10, sprig, 'left top')],
    composerBand: band(10, 10, 12, 10),
    reserveTop: 0,
    header: piece(84, 10, `${sym(84, `${fill('M42 8.2C36.4 2.2 27.6 1.4 22.8 5C28.2 9 35.4 9.8 42 8.2Z')}${bold('M22 5.4H8', 1.2)}`)}${dot(42, 8.2, 1.4)}`),
    divider: piece(216, 16, `${sym(216, `${bold('M100 9C78 9 50 8 18 7', 1.4)}${fill('M84 8.8C87 3.4 95 2 98.8 4.8C96.2 8.6 90 9.8 84 8.8Z')}${fill('M62 8.4C59.2 3.4 51.8 2.4 48.2 5C51.2 8.4 57 9.4 62 8.4Z')}${fill('M38 7.6C40.2 3.8 46.2 3.2 49 5.2C46.4 7.8 41.8 8.4 38 7.6Z')}${dot(13, 7, 1.4)}`)}${ring(108, 8, 3.8, 1.15)}${dot(108, 8, 1.5)}`),
  }
}

function nouveau(): OrnamentKit {
  // Mucha-inspired Art Nouveau whiplash: bold sinuous corner tendrils, filled lily buds + top & bottom arched clasps.
  const corner = `${bold('M1.6 11C1.6 4.4 4.8 1.8 11 1.8C19.4 1.8 22.8 7.2 31 5.6C38 4.2 43 1.8 64 1.8', 1.6)}
${thin('M5.4 11C5.4 7.2 7.8 5.4 11 5.4C15.2 5.4 16.8 8.2 20.6 8.4', 0.85)}
${fill('M30.8 5.6C29.4 9.2 32.2 11.4 35.2 8.4C34.4 6.4 32.6 5.4 30.8 5.6Z')}
${fill('M6.4 2.4C10 2.4 12.2 4.8 9.6 6.4C7.2 6.8 5.4 4.6 6.4 2.4Z')}${diamond(64, 1.8, 2.2, 1.5)}`
  const topArch = sym(184, `${bold('M92 2.2C84 2.2 78 7.4 68 7.4C58 7.4 52 2.6 18 2.6', 1.45)}${thin('M92 5.4C86 5.4 81 9.2 73 9.2', 0.8)}${fill('M92 1.2C89.6 4.2 89.6 7.4 92 9.8C94.4 7.4 94.4 4.2 92 1.2Z')}${dot(14, 2.6, 1.25)}`)
  const botTie = sym(156, `${bold('M78 7.6C70 3.2 60 2.6 52 5.6C44 8.2 34 7.8 14 7.8', 1.35)}${dot(78, 7.6, 1.6)}${dot(10, 7.8, 1.1)}`)
  return {
    sidebar: [
      layer(172, 10, `${bold('M2 9.2C10 3.8 34 1.6 86 1.6C138 1.6 162 3.8 170 9.2', 1.5)}${thin('M16 9.2C24 6 42 4.8 86 4.8C130 4.8 148 6 156 9.2', 0.85)}${fill('M86 0.8C83.8 3.6 83.8 6.4 86 8.4C88.2 6.4 88.2 3.6 86 0.8Z')}`, 'center top'),
      layer(9, 88, `${bold('M6.4 0V88', 1.35)}${fill('M6.4 38C2.2 34 1.4 27.6 3.8 23.6C5.8 28.4 6.4 32.6 6.4 38Z')}<path d="M6.4 66C3.2 68 2.4 72.4 4.2 75" stroke-width="1.15"/>${dot(4.2, 75.4, 1.25)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [...corners(68, 12, corner), layer(184, 11, topArch, 'center top'), layer(156, 10, botTie, 'center bottom')],
    composerBand: band(12, 12, 12, 12),
    reserveTop: 0,
    header: piece(84, 10, `${sym(84, `${bold('M42 9C39.6 4.6 35 3 29.4 4.2C23.6 5.4 18.4 3.2 14 1.6', 1.25)}`)}${fill('M42 9.2C40 6.2 40.2 3 42 0.8C43.8 3 44 6.2 42 9.2Z')}`),
    divider: piece(226, 16, sym(226, `${bold('M113 13C106.4 5.6 97.6 3.2 87.4 5.8C75 9 66.8 13.2 54.4 11C44 9.2 35.6 5.8 18 6.8', 1.4)}${thin('M113 13C108.4 9.2 103 7.6 96.4 8.8', 0.8)}${fill('M54.4 11C53.2 14.4 56 16 58.4 13.6C57.4 11.6 56 10.8 54.4 11Z')}${dot(13, 6.8, 1.35)}`)),
  }
}

function wave(): OrnamentKit {
  // Traditional Japanese Seigaiha (青海波): crisp layered ocean scallops + bold auspicious cloud corner scrolls + crest tie.
  const seigaiha = `${bold('M0 10.5A11 11 0 0 1 22 10.5', 1.35)}<path d="M3.6 10.5A7.4 7.4 0 0 1 18.4 10.5" stroke-width="0.95"/>${thin('M7.2 10.5A3.8 3.8 0 0 1 14.8 10.5', 0.8)}${dot(11, 9.8, 0.95)}`
  const cloud = `${bold('M2.2 9.6C1.2 5.2 4.6 2 8.4 3.6C9.6 0.6 15.8 0.6 17 4.2C19.4 2 24 3.2 23.4 7C22.8 9.2 20 9.6 18.8 7.8', 1.4)}
<path d="M8.4 3.6C10.2 5.2 9.2 7.6 7.2 7.2" stroke-width="1.1"/>${bold('M23.6 7H62', 1.15)}${thin('M28 4.4H50', 0.7)}${dot(65.5, 7, 1.25)}`
  const topCrest = sym(128, `${bold('M64 8.6C60.6 3.6 54 2.4 50.6 5.6C48.6 7.6 51.4 9.2 53 7.6', 1.25)}${thin('M48 6.8H14', 0.9)}${dot(10, 6.8, 1.1)}`)
  return {
    sidebar: [
      layer(22, 11, seigaiha, 'left bottom', 'repeat-x', 1.15),
      layer(9, 36, `${bold('M6.5 0V11.5M6.5 23.5V36', 1.3)}${bold('M6.5 11.5C2.2 11.5 1.4 17 4.8 17.5C1.4 18 2.2 23.5 6.5 23.5', 1.25)}${dot(3.8, 17.5, 0.9)}`, 'right top', 'repeat-y', 1.15),
    ],
    sidebarBand: band(0, 9, 11, 0),
    composer: [
      layer(22, 11, seigaiha, 'left bottom', 'repeat-x', 1.15),
      layer(68, 11, cloud, 'left top'),
      layer(68, 11, flipX(68, cloud), 'right top'),
      layer(128, 10, topCrest, 'center top'),
    ],
    composerBand: band(11, 10, 11, 10),
    reserveTop: 0,
    header: piece(92, 10, `${sym(92, `${bold('M32 6H10', 1.1)}${dot(7, 6, 1.1)}`)}${bold('M36 8.8C35 5.2 38.4 2.8 41.6 4.4C42.8 1.2 49.2 1.2 50.4 4.4C53.6 2.8 57 5.2 56 8.8', 1.3)}<path d="M41.6 4.4C43.2 5.8 42.4 7.6 40.6 7.4" stroke-width="1"/>`, 1.15),
    divider: piece(216, 16, `${sym(216, `${bold('M82 10H18', 1.15)}${dot(13, 10, 1.3)}<path d="M90 14.5A8.5 8.5 0 0 1 107 14.5" stroke-width="1"/>`)}${bold('M95 9.8C94 5.2 98.4 2.2 102.2 4.2C103.8 0.8 112.2 0.8 113.8 4.2C117.6 2.2 122 5.2 121 9.8', 1.35)}<path d="M102.2 4.2C104.2 6 103 8.2 100.8 7.8" stroke-width="1.1"/>`, 1.15),
  }
}

function celestial(): OrnamentKit {
  // Illuminated astrolabe star chart (paired with glow finish; <4 corners to stay organic & asymmetric).
  const constellation = `${bold('M232 6L192 3.2L156 8.4L120 4.4L80 7.2L48 5.5', 1.1)}
${star8(232, 6, 5.4)}${star(192, 3.2, 3.2)}${star8(156, 8.4, 3.8)}${star(120, 4.4, 2.8)}${star(80, 7.2, 3.2)}
${fill('M44 0.8A4.8 4.8 0 1 0 44 10.4A3.5 3.5 0 1 1 44 0.8Z')}${star(49, 5.6, 2.2)}${dot(26, 5.4, 1.35)}${dot(14, 3.2, 1.1)}${dot(6, 6.4, 0.9)}`
  const orbit = `<path d="M4 9.8C54 1.2 146 1.2 214 8.2" stroke-width="1.35" stroke-dasharray="5 3.5"/>
${thin('M28 7.8C78 3 136 3.2 184 7.4', 0.9)}
${dot(144, 3.6, 2.8)}<ellipse cx="144" cy="3.6" rx="6.8" ry="2.1" stroke-width="1.2"/>
${star8(48, 6.4, 4.2)}${star(100, 4.4, 2.6)}${star(198, 7.2, 2.4)}`
  const astrolabe = `${bold('M4 10.2C20 3 56 1.6 106 2.2', 1.35)}<path d="M26 5V1.8M50 2.8V0.8M76 2.4V0.8M98 2.4V0.8" stroke-width="0.95"/>${star8(14, 6.6, 3.8)}${ring(56, 3.6, 2.2, 1.05)}${dot(102, 2.2, 1.4)}`
  return {
    sidebar: [
      layer(208, 10, `${thin('M10 8.2C64 1.2 144 1.2 198 8.2', 1)}${star8(104, 3.8, 4.2)}${star(64, 5.2, 2.4)}${star(144, 5.2, 2.4)}${dot(30, 6.6, 1.15)}${dot(178, 6.6, 1.15)}`, 'center top'),
      layer(9, 54, `<path d="M6.5 0V54" stroke-width="1.05" stroke-dasharray="2 3.8"/>${star8(6.5, 27, 3.8)}${dot(6.5, 11, 1.05)}${dot(6.5, 43, 1.05)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(10, 9, 0, 0),
    composer: [
      layer(244, 12, constellation, 'right top'),
      layer(222, 12, orbit, 'left bottom'),
      layer(110, 12, astrolabe, 'left top'),
    ],
    composerBand: band(12, 11, 12, 11),
    reserveTop: 0,
    header: piece(88, 11, `<ellipse cx="44" cy="5.5" rx="18" ry="3.8" stroke-width="1.05"/>${star8(44, 5.5, 5.2)}${bold('M22 5.5H8M66 5.5H80', 1.15)}${dot(5, 5.5, 1.2)}${dot(83, 5.5, 1.2)}`),
    divider: piece(228, 16, `${sym(228, `${bold('M94 8H20', 1.05)}${dot(80, 8, 1.25)}${dot(66, 8, 1)}${star(46, 8, 2.8)}${dot(15, 8, 1.2)}`)}${star8(114, 8, 7.2)}${ring(114, 8, 3.8, 0.95)}`),
  }
}

function deco(): OrnamentKit {
  // 1920s Chrysler-Building Art Deco: bold stepped brass corners, sunburst top fan, stepped diamond pedestal below.
  const corner = `${bold('M1.6 11V1.6H42', 1.75)}<path d="M5 11V5H31" stroke-width="1.1"/>${thin('M8.2 11V8.2H18', 0.85)}${diamond(42, 1.6, 2.2, 1.6)}${diamond(1.6, 11, 1.4, 1.8)}`
  const sunFan = `${[-62, -40, -18, 0, 18, 40, 62].map(a => { const r = (a * Math.PI) / 180; return `<path d="M84 10.5L${(84 + Math.sin(r) * 9.2).toFixed(2)} ${(10.5 - Math.cos(r) * 9.2).toFixed(2)}" stroke-width="${a === 0 ? 1.5 : 1.05}"/>` }).join('')}
${bold('M14 10.5H68M100 10.5H154', 1.25)}${thin('M28 7.5H62M106 7.5H140', 0.78)}${diamond(84, 8.8, 3.2, 2.2)}`
  const base = `${bold('M2 10.2V2.6H58L65 9.2H147L154 2.6H210V10.2', 1.5)}${thin('M16 6.2H52M160 6.2H196', 0.8)}
${diamond(106, 5.6, 4.4, 3.6)}${bold('M84 5.6H98M114 5.6H128', 1.2)}${dot(78, 5.6, 1.2)}${dot(134, 5.6, 1.2)}`
  return {
    sidebar: [
      layer(212, 11, base, 'center bottom'),
      rail(26, `${thin('M3.2 0V26', 0.85)}<path d="M3.2 10L5.2 13L3.2 16M6.5 10L4.5 13L6.5 16" stroke-width="1.05"/>`),
    ],
    sidebarBand: band(0, 9, 11, 0),
    composer: [
      layer(168, 11, sunFan, 'center top'),
      layer(212, 11, base, 'center bottom'),
      ...corners(46, 12, corner),
    ],
    composerBand: band(12, 12, 12, 12),
    reserveTop: 0,
    header: piece(88, 10, `${[-60, -36, -12, 12, 36, 60].map(a => { const r = (a * Math.PI) / 180; return `<path d="M44 9.5L${(44 + Math.sin(r) * 9).toFixed(2)} ${(9.5 - Math.cos(r) * 9).toFixed(2)}" stroke-width="1.05"/>` }).join('')}${bold('M32 9.5H6M56 9.5H82', 1.3)}${diamond(44, 8.5, 2.4, 1.8)}`),
    divider: piece(226, 14, `${sym(226, `${bold('M100 7H32L27 2.6H10', 1.35)}${thin('M100 10.6H36L32 13H15', 0.85)}`)}${bold('M113 1L120 7L113 13L106 7Z', 1.35)}${diamond(113, 7, 2.8, 2.8)}`),
  }
}

function circuit(): OrnamentKit {
  // Precision illuminated PCB / HUD circuitry (paired with glow finish): dual bus traces, chamfered brackets & solder vias.
  const bracket = `${bold('M1.6 11V5.2L5.2 1.6H46', 1.65)}${dot(49.5, 1.6, 2.1)}
<path d="M6.4 11V7.6L8.8 5.2H28" stroke-width="1.05"/>${ring(32, 5.2, 1.65, 1.05)}${fill('M14 1.6H20V3.8H14ZM24 1.6H28V3.8H24Z')}`
  const topBus = `${bold('M2 3.2H54L60 8.2H132L138 3.2H190', 1.45)}${thin('M20 6.4H50M142 6.4H172', 0.85)}
${dot(60, 8.2, 1.7)}${dot(132, 8.2, 1.7)}${fill('M86 5.6H92V9.2H86ZM96 5.6H100V9.2H96ZM104 5.6H110V9.2H104Z')}`
  const bottomTrack = `${bold('M2 7.6H64L70 2.6H134L140 7.6H206', 1.45)}${dot(134, 2.6, 1.9)}${ring(196, 4.6, 2.1, 1.05)}
${fill('M152 8.2H156V10.6H152ZM160 8.2H164V10.6H160ZM168 8.2H172V10.6H168ZM176 8.2H180V10.6H176Z')}`
  return {
    sidebar: [
      layer(192, 11, flipY(11, topBus), 'left top'),
      layer(9, 60, `${bold('M6.5 0V20L3.2 24V38L6.5 42V60', 1.35)}${dot(3.2, 31, 1.7)}${ring(6.5, 50, 1.5, 0.95)}${thin('M3.2 0V14', 0.75)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(11, 9, 0, 0),
    composer: [
      layer(54, 12, bracket, 'left top'),
      layer(54, 12, flipX(54, bracket), 'right top'),
      layer(54, 12, flipXY(54, 12, bracket), 'right bottom'),
      layer(192, 11, topBus, 'center top'),
      layer(208, 11, flipX(208, bottomTrack), 'left bottom'),
    ],
    composerBand: band(12, 12, 12, 12),
    reserveTop: 0,
    header: piece(98, 10, `${bold('M4 5H36M62 5H94', 1.35)}${fill('M40 2.4H45V7.6H40ZM47 2.4H51V7.6H47ZM53 2.4H58V7.6H53Z')}${dot(4, 5, 1.7)}${dot(94, 5, 1.7)}`),
    divider: piece(226, 14, `${sym(226, `${bold('M96 7H60L54 2.4H18', 1.3)}${ring(13.5, 2.4, 2, 1.05)}${dot(60, 7, 1.65)}`)}${ring(113, 7, 4.4, 1.2)}${dot(113, 7, 2.1)}`),
  }
}

function print(): OrnamentKit {
  // Fine-press Aldine folio bookplate: bold mitered double corner rules, wide top hedera frieze & bottom registration bar.
  const crop = `${bold('M1.6 11.4V1.6H24', 1.65)}<path d="M5.4 11.4V5.4H20" stroke-width="1.05"/>${diamond(1.6, 1.6, 2, 2)}<path d="M12 0.4V3.8M0.4 8.2H3.8" stroke-width="1"/>`
  const topHedera = `${bold('M8 4.4H102M138 4.4H232', 1.4)}${thin('M22 8H96M144 8H218', 0.85)}
${fill('M120 10.6C113.8 8.6 110.2 5.2 111.8 2.4C113.4 0.2 117.4 0.6 120 3.4C122.6 0.6 126.6 0.2 128.2 2.4C129.8 5.2 126.2 8.6 120 10.6Z')}
${diamond(102, 4.4, 2.2, 1.6)}${diamond(138, 4.4, 2.2, 1.6)}${dot(5, 4.4, 1.35)}${dot(235, 4.4, 1.35)}`
  const register = `${bold('M4 1V10.4M0.5 5.8H14M20 5.8H132M146 1V10.4M138 5.8H160', 1.4)}${thin('M28 9H124M28 2.6H124', 0.82)}${ring(146, 5.8, 4, 1.3)}${dot(146, 5.8, 1.5)}${fill('M166 2.8H171V8.8H166ZM174 2.8H179V8.8H174ZM182 2.8H187V8.8H182Z')}`
  return {
    sidebar: [
      layer(9, 240, `${bold('M6.5 0V240', 1.45)}${thin('M2.6 10V230', 0.9)}<path d="M0 24H6.5M0 60H6.5M0 96H6.5M0 132H6.5M0 168H6.5M0 204H6.5" stroke-width="1"/>`, 'left center'),
      layer(26, 12, flipX(26, crop), 'right top'),
      layer(26, 12, flipXY(26, 12, crop), 'right bottom'),
    ],
    sidebarBand: band(12, 26, 12, 9),
    composer: [
      layer(240, 11, topHedera, 'center top'),
      layer(194, 11, register, 'left bottom'),
      ...corners(26, 12, crop),
    ],
    composerBand: band(12, 12, 12, 12),
    reserveTop: 0,
    header: piece(112, 10, `${bold('M4 5H44M68 5H108', 1.2)}${thin('M16 7.8H42M70 7.8H96', 0.78)}${fill('M56 9.2C51.4 7.8 48.8 5 50 2.6C51.2 0.6 54.2 0.8 56 3.2C57.8 0.8 60.8 0.6 62 2.6C63.2 5 60.6 7.8 56 9.2Z')}`),
    divider: piece(212, 12, `${bold('M10 6H92M120 6H202', 1.25)}${thin('M28 9.2H86M126 9.2H184', 0.82)}${fill('M106 11.2C101 9.4 98 6.2 99.4 3.6C100.8 1.2 104 1.4 106 4.2C108 1.4 111.2 1.2 112.6 3.6C114 6.2 111 9.4 106 11.2Z')}`),
  }
}

function fret(): OrnamentKit {
  // Song/Ming Chinese key-fret meander (回纹): bold interlocking lacquer-gold right angles framed by twin hairline rails.
  const tile = `${thin('M0 1H24M0 9.6H24', 0.72)}${bold('M0 7.8H6.5V2.6H19V6.2H12.5V4.4H16M19 7.8H24', 1.35)}`
  const corner = `${bold('M1.6 15V1.6H15V6.8H6.8V10.6H10.6V4.6', 1.55)}${dot(1.6, 1.6, 1.3)}`
  return {
    sidebar: [
      layer(24, 11, tile, 'left top', 'repeat-x', 1.2),
      rail(24, `${bold('M1.8 2H6.5V11H2.8V6.5H5M6.5 15.5H1.8V22H6.5', 1.15)}`),
    ],
    sidebarBand: band(11, 9, 0, 0),
    composer: [
      layer(24, 11, tile, 'left top', 'repeat-x', 1.2),
      layer(24, 11, flipY(11, tile), 'left bottom', 'repeat-x', 1.2),
      ...corners(17, 17, corner),
    ],
    composerBand: band(11, 11, 11, 11),
    reserveTop: 0,
    header: piece(116, 10, `${sym(116, `${bold('M46 2.2H35V8H24V4.2H30M20 5H8', 1.25)}`)}<rect x="52" y="1.8" width="12" height="6.4" stroke-width="1.3"/><rect x="55.5" y="3.8" width="5" height="2.4" fill="white" stroke="none"/>`, 1.2),
    divider: piece(224, 12, `${sym(224, `${bold('M96 2.8H82V9.2H68V4.8H75M64 6H20V2.8H13V9.2H24', 1.25)}`)}<rect x="105" y="1.8" width="14" height="8.4" stroke-width="1.35"/><rect x="109" y="4.4" width="6" height="3.2" fill="white" stroke="none"/>`, 1.2),
  }
}

function cloud(): OrnamentKit {
  // Sculptural Chinese auspicious ruyi clouds (祥云): bold double-scroll cloud heads, vortex curls & flowing tails on all 4 corners + crests.
  const corner = `${bold('M2.2 10C2.2 4.8 6.2 1.8 10.6 3.6C12.8 0.8 19 1.2 20.2 4.8C23 2.8 28.4 4 27.6 7.4C27 9.8 23.2 10.2 22 8.2', 1.5)}
<path d="M10.6 3.6C12.4 5.6 11 8 8.6 7.6" stroke-width="1.15"/>${bold('M28 7.6H58', 1.2)}${thin('M32 4.6H50', 0.78)}${dot(61, 7.6, 1.35)}`
  const crest = sym(188, `${fill('M94 2.2C90.6 2.2 89 5 91 7.2L94 9.2L97 7.2C99 5 97.4 2.2 94 2.2Z')}
${bold('M88.4 6.8C83.2 1.8 74 2 71.2 6C69 8.8 72.6 10.4 74.6 8.4', 1.45)}
<path d="M71.2 6C66.4 3.4 60 3.8 57.6 6.8" stroke-width="1.15"/>${bold('M56 6.8H16', 1.15)}${thin('M48 4H24', 0.72)}${dot(11.5, 6.8, 1.3)}`)
  const botTie = sym(150, `${bold('M75 7.8C71 3.4 64 2.8 60.6 6C58.8 8 61.6 9.4 63.4 7.8', 1.3)}${bold('M58 7.2H16', 1.1)}${dot(12, 7.2, 1.2)}`)
  return {
    sidebar: [
      layer(192, 11, sym(192, `${bold('M96 8.8C91.6 3.2 83 2.4 79.6 6.2C77.4 8.6 80.8 10 83 8.2', 1.4)}${bold('M77.5 7H18', 1.15)}${dot(13, 7, 1.2)}`), 'center bottom'),
      layer(9, 44, `${bold('M6.5 0V13.5C2 14.8 1.4 20.6 5.4 22C1.4 23.4 2 29.2 6.5 30.5V44', 1.35)}${dot(3.4, 22, 1.2)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(0, 9, 11, 0),
    composer: [
      layer(188, 11, crest, 'center top'),
      layer(150, 10, botTie, 'center bottom'),
      ...corners(64, 12, corner),
    ],
    composerBand: band(12, 12, 12, 12),
    reserveTop: 0,
    header: piece(104, 10, sym(104, `${bold('M52 8.4C47.6 8.4 45 5 47.4 2.6C49.4 0.8 52 1.8 52 4', 1.3)}<path d="M46 6.2C41 2.2 34.4 2.8 32 6.2" stroke-width="1.2"/>${bold('M30 6.2H10', 1.1)}${dot(6, 6.2, 1.2)}`)),
    divider: piece(222, 14, sym(222, `${bold('M111 10.6C105.6 3.8 95.8 2.2 91.6 6.6C89.4 9.2 92.6 11.2 95 9.2', 1.4)}<path d="M90.4 7.8C84 4.2 76.4 4.6 73 8" stroke-width="1.2"/>${bold('M71 8H18', 1.15)}${dot(13, 8, 1.35)}`)),
  }
}

function icecrack(): OrnamentKit {
  // Song Ge-ware porcelain ice-crack glaze (哥窑冰裂): crisp geometric fracture veins, faceted crystal prisms & full edge continuity.
  const shard = `${bold('M0 8.5L20 2L42 7.6L66 1.4L92 6.8L116 2L138 8.4L156 3.2', 1.45)}
<path d="M20 2L31 9.8M66 1.4L56 9.8M92 6.8L104 9.8M116 2L126 9.8" stroke-width="1.05"/>
${thin('M42 7.6L50 1.4M138 8.4L146 1.4M8 5.6L16 9.8', 0.85)}
${fill('M66 1.4L70.5 4.2L66 6.2L61.5 4.2Z')}${fill('M116 2L119.5 4.5L116 6.2L112.5 4.5Z')}`
  const cornerFacet = `${bold('M1.5 11L12 2L28 7.5L40 1.6', 1.5)}<path d="M12 2L18 11M28 7.5L34 11M1.5 11L18 11" stroke-width="1.05"/>${diamond(12, 2, 2, 1.6)}`
  return {
    sidebar: [
      layer(156, 11, shard, 'left bottom', 'repeat-x'),
      layer(9, 52, `${bold('M6.8 0L1.8 14L7.2 27L2.2 40L6.8 52', 1.35)}<path d="M1.8 14L8.6 18M7.2 27L0.8 31M2.2 40L8.6 44" stroke-width="1"/>`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(0, 9, 11, 0),
    composer: [
      layer(156, 11, shard, 'left top', 'repeat-x'),
      layer(156, 11, flipXY(156, 11, shard), 'right bottom', 'repeat-x'),
      layer(42, 12, cornerFacet, 'left top'),
      layer(42, 12, flipX(42, cornerFacet), 'right top'),
    ],
    composerBand: band(11, 11, 11, 11),
    reserveTop: 0,
    header: piece(100, 10, `${bold('M4 5.2L22 1.6L38 8.4L50 1.6L62 8.4L78 1.6L96 5.2', 1.35)}<path d="M22 1.6L29 9.4M50 1.6V9.4M78 1.6L71 9.4" stroke-width="1"/>${diamond(50, 5.2, 2.2, 2.2)}`),
    divider: piece(220, 14, `${bold('M12 7L42 1.8L68 11.6L98 2.6L110 11.6L122 2.6L152 11.6L178 1.8L208 7', 1.35)}<path d="M42 1.8L53 12.6M98 2.6L89 12.6M122 2.6L131 12.6M178 1.8L167 12.6" stroke-width="1"/>${diamond(110, 7, 3.2, 3.2)}`),
  }
}

function vine(): OrnamentKit {
  // Lush intertwining climbing vine (藤蔓): twin braided stems, plump alternating ivy leaves, curling tendrils & berry triads.
  const runner = `${bold('M0 5.5C15 1.2 31 9.8 46 5.5C61 1.2 77 9.8 92 5.5', 1.45)}
${thin('M0 6.8C15 10.2 31 1.8 46 6.8C61 10.2 77 1.8 92 6.8', 0.78)}
${fill('M14 3.6C16.8 0.4 22.4 0.4 24.4 3.2C21.6 5.8 17 5.8 14 3.6Z')}
${fill('M60 3.6C62.8 0.4 68.4 0.4 70.4 3.2C67.6 5.8 63 5.8 60 3.6Z')}
${fill('M36 7.4C38.8 10.4 44.4 10.4 46.2 7.8C43.4 5.4 38.8 5.4 36 7.4Z')}
<path d="M29 6.6C31.4 9.8 36 9.4 36.8 6.8" stroke-width="0.95"/>
${dot(78, 8.2, 1.3)}${dot(81.2, 7.2, 1.05)}${dot(78.6, 5.6, 0.95)}`
  const cornerLeaf = `${bold('M2 10.5C2.5 4.8 7.5 2 15 2H30', 1.45)}${fill('M8 4.4C11 0.8 17.5 0.6 19.6 3.6C16.4 6.4 11 6.6 8 4.4Z')}${dot(26, 5, 1.25)}`
  return {
    sidebar: [
      layer(176, 11, `${bold('M4 7.4C32 2 60 8.6 88 4.2C116 8.6 144 2 172 7.4', 1.45)}${fill('M42 4.6C45.6 0.8 52.8 0.6 55.4 3.4C52 6.2 46 6.4 42 4.6Z')}${fill('M134 4.6C130.4 0.8 123.2 0.6 120.6 3.4C124 6.2 130 6.4 134 4.6Z')}${dot(88, 8.2, 1.4)}${dot(84.4, 7.4, 1)}${dot(91.6, 7.4, 1)}`, 'left top'),
      layer(9, 58, `${bold('M6 0C2 10 8.4 19 5 29C2 39 8.4 48 6 58', 1.35)}${fill('M4.6 14.5C0.6 12 0.6 7.4 3 5.6C5.6 8 6.2 11.6 4.6 14.5Z')}${dot(3.2, 42, 1.3)}${dot(5.2, 45.2, 1)}`, 'right top', 'repeat-y'),
    ],
    sidebarBand: band(11, 9, 0, 0),
    composer: [
      layer(92, 11, runner, 'left top', 'repeat-x'),
      layer(92, 11, flipY(11, runner), 'right bottom', 'repeat-x'),
      layer(32, 11, cornerLeaf, 'left top'),
      layer(32, 11, flipX(32, cornerLeaf), 'right top'),
    ],
    composerBand: band(11, 11, 11, 11),
    reserveTop: 0,
    header: piece(102, 10, sym(102, `${bold('M51 5C42.6 1.2 34 8.8 25 5C18.6 2.6 13 3.8 8 6.2', 1.3)}${fill('M36 4C38.6 0.8 44.4 0.6 46.2 3C43.2 5.6 38.6 5.8 36 4Z')}${dot(18, 7.6, 1.25)}`)),
    divider: piece(224, 14, `${sym(224, `${bold('M102 7C87.4 1.6 73 12.4 58.6 7C44.2 1.6 30 11.4 15 7', 1.35)}${fill('M79 6C82.4 1.8 89.2 1.6 91.6 4.4C88.2 7.8 82.6 8 79 6Z')}${fill('M37 6C40.4 2 46.4 1.8 48.6 4.4C45.4 7.4 40.4 7.6 37 6Z')}${dot(58.6, 11, 1.35)}`)}${ring(112, 7, 3.6, 1.15)}${dot(112, 7, 1.45)}`),
  }
}

function pixel(): OrnamentKit {
  // Crisp 16-bit JRPG dialogue-window pixel border (paired with glow finish): pure 2px pixel blocks, zero curves.
  const px = (x: number, y: number, w = 2, h = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="white" stroke="none"/>`
  const hRun = px(0, 2, 16, 2) + px(2, 4, 4, 2) + px(10, 4, 4, 2)
  const vRun = px(4, 0, 2, 16) + px(2, 2, 2, 4) + px(2, 10, 2, 4)
  const corner = px(0, 0, 14, 2) + px(0, 2, 2, 10) + px(2, 2, 4, 4) + px(6, 4, 6, 2) + px(4, 6, 2, 4) + px(16, 0, 6, 2) + px(24, 0, 2, 2) + px(14, 4, 2, 2)
  return {
    sidebar: [
      layer(16, 8, hRun, 'left top', 'repeat-x', 0.5),
      layer(8, 16, vRun, 'right top', 'repeat-y', 0.5),
    ],
    sidebarBand: band(8, 8, 0, 0),
    composer: [
      layer(16, 8, hRun, 'left top', 'repeat-x', 0.5),
      layer(16, 8, flipY(8, hRun), 'left bottom', 'repeat-x', 0.5),
      ...corners(28, 12, corner, corner, 12, 0.5),
    ],
    composerBand: band(12, 12, 12, 12),
    reserveTop: 0,
    header: piece(96, 10, px(46, 1, 4, 2) + px(44, 3, 8, 4) + px(46, 7, 4, 2) + px(10, 4, 30, 2) + px(56, 4, 30, 2) + px(4, 4, 4, 2) + px(88, 4, 4, 2), 0.5),
    divider: piece(216, 12, px(106, 1, 4, 2) + px(104, 3, 8, 6) + px(106, 9, 4, 2) + px(102, 5, 12, 2) + px(24, 5, 74, 2) + px(118, 5, 74, 2) + px(16, 5, 4, 2) + px(196, 5, 4, 2) + px(8, 5, 4, 2) + px(204, 5, 4, 2), 0.5),
  }
}

function origami(): OrnamentKit {
  // Paper-atelier timber lattice & folded origami crane (纸窗折鹤): architectural joinery corners,
  // central folded-crane crest, wooden window-mullion rail & tiny vermilion-seal mortise clasps.
  const miniCrane = (cx: number, cy: number, s = 1) => {
    const p = (dx: number, dy: number) => `${(cx + dx * s).toFixed(1)} ${(cy + dy * s).toFixed(1)}`
    return `${fill(`M${p(-9, 1.4)}L${p(-2.2, -0.6)}L${p(-4.8, -5.2)}L${p(0.6, -1.2)}L${p(5.2, -5.6)}L${p(3.2, -0.4)}L${p(9.2, -2.4)}L${p(7.6, -0.2)}L${p(3.2, 1.8)}L${p(0, 4.2)}L${p(-3.4, 1.8)}Z`)}`
  }
  const seal = (x: number, y: number, r = 2.1) => `<rect x="${(x - r).toFixed(1)}" y="${(y - r).toFixed(1)}" width="${(r * 2).toFixed(1)}" height="${(r * 2).toFixed(1)}" stroke-width="1"/>${dot(x, y, 0.95)}`
  const crestHalf = `${bold('M86 6.8H22', 1.25)}${thin('M80 3.6H42', 0.72)}${thin('M74 9.8H48', 0.65)}
${seal(80, 6.8, 2.2)}${seal(22, 6.8, 1.9)}${diamond(54, 6.8, 2.4, 1.8)}${dot(15, 6.8, 1.1)}`
  const corner = `${bold('M1.8 11V2.2H44', 1.45)}${thin('M5.4 11V5.6H34', 0.8)}
<rect x="8.2" y="2.2" width="4.4" height="3.4" stroke-width="0.9"/>
${thin('M18 2.2V5.6M26 2.2V5.6', 0.85)}${diamond(44, 2.2, 2.0, 1.5)}`
  const botClasp = sym(164, `${bold('M72 5.2H18', 1.15)}${thin('M64 2.4H34', 0.68)}${seal(66, 5.2, 1.9)}${dot(13, 5.2, 1.15)}`) + diamond(82, 5.2, 3.6, 2.4)
  const sidebarTop = `${miniCrane(92, 5.8, 0.82)}${sym(184, `${bold('M74 6H18', 1.15)}${thin('M68 3.2H36', 0.68)}${seal(68, 6, 1.85)}${dot(13, 6, 1.1)}`)}`
  return {
    sidebar: [
      layer(184, 11, sidebarTop, 'center top'),
      rail(44, `${thin('M3.0 13H6.5V31H3.0Z', 0.95)}${diamond(4.8, 22, 1.4, 2.3)}${thin('M3.2 0V13M3.2 31V44', 0.65)}`),
    ],
    sidebarBand: band(11, 9, 0, 0),
    composer: [
      layer(212, 13, `${miniCrane(106, 6.6, 1.05)}${sym(212, crestHalf)}`, 'center top'),
      layer(164, 10, botClasp, 'center bottom'),
      ...corners(48, 12, corner),
    ],
    composerBand: band(13, 12, 12, 12),
    reserveTop: 0,
    header: piece(108, 10, `${miniCrane(54, 5.2, 0.82)}${sym(108, `${bold('M40 5.2H12', 1.1)}${seal(36, 5.2, 1.7)}${dot(7.5, 5.2, 1.1)}`)}`),
    divider: piece(224, 14, `${miniCrane(112, 7.2, 1.1)}${sym(224, `${bold('M94 7.2H20', 1.2)}${thin('M86 4.2H46', 0.72)}${seal(88, 7.2, 2.1)}${seal(20, 7.2, 1.8)}${dot(13, 7.2, 1.15)}`)}`),
  }
}

const KITS: Record<Exclude<BuiltinFrame, 'none'>, () => OrnamentKit> = {
  filigree, baroque, lace, botanical, nouveau, wave, celestial, deco, circuit, print,
  fret, cloud, icecrack, vine, pixel, origami,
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
