"""Draw the official themes' stickers and desktop pet.

Like paint.py, everything here is drawn from numbers alone — polygons,
gradients and soft glows — so the pictures contain no third-party imagery and
are published under CC0 1.0. Each shape is drawn four times larger and scaled
down, which smooths the edges.

    python3 scripts/art/decor.py            # every sticker and pet into themes/<name>/
    python3 scripts/art/decor.py crane --out /tmp/crane.png --size 512

Needs Python 3.10+, NumPy, SciPy and Pillow. Only used when the pictures change.
"""
from __future__ import annotations

import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter

ROOT = Path(__file__).resolve().parents[2]
SS = 4  # supersampling


def rgba(h: str, a: float = 1.0) -> tuple[int, int, int, int]:
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(round(a * 255)))


def canvas(w: int, h: int) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def pts(points, s=SS, dx=0.0, dy=0.0):
    return [((x + dx) * s, (y + dy) * s) for x, y in points]


def glow(size: tuple[int, int], cx: float, cy: float, r: float, colour: str, strength: float) -> Image.Image:
    """A soft round glow, as its own layer."""
    w, h = size
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2) / r
    a = np.clip(1 - d, 0, 1) ** 2.2 * strength
    c = rgba(colour)
    arr = np.zeros((h, w, 4), dtype=np.float32)
    arr[..., 0], arr[..., 1], arr[..., 2] = c[0], c[1], c[2]
    arr[..., 3] = a * 255
    return Image.fromarray(arr.astype(np.uint8), 'RGBA')


def finish(img: Image.Image, width: int) -> Image.Image:
    w, h = img.size
    return img.resize((width, round(h * width / w)), Image.LANCZOS)


# ── a red paper crane (纸本) ───────────────────────────────────────────────────

def crane(width: int, *, perch: bool = True) -> Image.Image:
    """A folded crane in seal-red paper, facing right; `perch` gives it a soft shadow to sit on."""
    W, H = 1000, 720
    img, d = canvas(W, H)
    light, mid, dark, deep = '#D9614F', '#C8463B', '#A6382F', '#842A24'
    edge = rgba('#6E211C', 0.55)
    if perch:
        sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
        ImageDraw.Draw(sh).ellipse([330 * SS, 640 * SS, 700 * SS, 690 * SS], fill=(40, 20, 16, 70))
        img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(14 * SS)))
    faces = [
        # tail, raised to the left
        ([(405, 520), (70, 300), (450, 560)], light),
        ([(450, 560), (70, 300), (470, 605)], dark),
        # far wing
        ([(505, 515), (700, 70), (575, 470)], mid),
        ([(575, 470), (700, 70), (625, 505)], deep),
        # body
        ([(395, 505), (505, 515), (470, 625)], mid),
        ([(505, 515), (625, 500), (535, 625)], dark),
        ([(470, 625), (505, 515), (535, 625), (502, 665)], deep),
        # near wing
        ([(505, 515), (215, 95), (440, 470)], light),
        ([(440, 470), (215, 95), (385, 505)], mid),
        # neck and head
        ([(600, 510), (885, 290), (575, 560)], light),
        ([(575, 560), (885, 290), (552, 602)], dark),
        ([(866, 282), (936, 300), (900, 356)], mid),
    ]
    for poly, colour in faces:
        d.polygon(pts(poly), fill=rgba(colour), outline=edge, width=2 * SS)
    # creases
    for a, b in [((505, 515), (502, 665)), ((215, 95), (505, 515)), ((700, 70), (505, 515))]:
        d.line(pts([a, b]), fill=rgba('#F2B3A6', 0.35), width=2 * SS)
    return finish(img, width)


# ── a paper lantern (夜港) ─────────────────────────────────────────────────────

def lantern(width: int) -> Image.Image:
    W, H = 600, 980
    img, d = canvas(W, H)
    cx, cy, rx, ry = 300, 470, 200, 250
    img.alpha_composite(glow(img.size, cx * SS, cy * SS, 300 * SS, '#FFB25C', 0.55))
    # the paper, lit from inside
    body = Image.new('RGBA', img.size, (0, 0, 0, 0))
    y, x = np.mgrid[0:H * SS, 0:W * SS].astype(np.float32)
    nx, ny = (x / SS - cx) / rx, (y / SS - cy) / ry
    inside = nx ** 2 + ny ** 2 <= 1
    t = np.clip(np.sqrt(nx ** 2 + ny ** 2), 0, 1)
    inner, outer = np.array(rgba('#FFC370')[:3], np.float32), np.array(rgba('#C83A22')[:3], np.float32)
    col = inner[None, None] * (1 - t[..., None] ** 1.6) + outer[None, None] * (t[..., None] ** 1.6)
    arr = np.zeros((H * SS, W * SS, 4), np.float32)
    arr[..., :3] = col
    arr[..., 3] = inside * 255
    body = Image.fromarray(arr.astype(np.uint8), 'RGBA')
    img.alpha_composite(body)
    # ribs
    for k in range(-3, 4):
        f = k / 3.6
        rib = [((cx + rx * f * math.cos(a)) * SS, (cy + ry * math.sin(a)) * SS) for a in np.linspace(-math.pi / 2, math.pi / 2, 60)]
        d.line(rib, fill=rgba('#8E2416', 0.5), width=3 * SS)
    for k in (-0.62, 0, 0.62):
        yy = cy + ry * k
        half = rx * math.sqrt(max(0, 1 - k * k))
        d.line([((cx - half) * SS, yy * SS), ((cx + half) * SS, yy * SS)], fill=rgba('#8E2416', 0.25), width=2 * SS)
    # caps, hook and tassel
    gold, wood = rgba('#E3B45A'), rgba('#5A2C18')
    d.rounded_rectangle([(cx - 92) * SS, (cy - ry - 26) * SS, (cx + 92) * SS, (cy - ry + 12) * SS], radius=10 * SS, fill=wood)
    d.rounded_rectangle([(cx - 92) * SS, (cy + ry - 12) * SS, (cx + 92) * SS, (cy + ry + 26) * SS], radius=10 * SS, fill=wood)
    for yy in (cy - ry - 8, cy + ry + 8):
        d.line([((cx - 80) * SS, yy * SS), ((cx + 80) * SS, yy * SS)], fill=gold, width=4 * SS)
    d.line([(cx * SS, (cy - ry - 26) * SS), (cx * SS, (cy - ry - 110) * SS)], fill=wood, width=6 * SS)
    d.ellipse([(cx - 18) * SS, (cy - ry - 132) * SS, (cx + 18) * SS, (cy - ry - 96) * SS], outline=wood, width=6 * SS)
    d.line([(cx * SS, (cy + ry + 26) * SS), (cx * SS, (cy + ry + 70) * SS)], fill=gold, width=5 * SS)
    d.ellipse([(cx - 14) * SS, (cy + ry + 62) * SS, (cx + 14) * SS, (cy + ry + 90) * SS], fill=gold)
    for k in range(-5, 6):
        d.line([((cx + k * 3) * SS, (cy + ry + 86) * SS), ((cx + k * 6) * SS, (cy + ry + 200) * SS)], fill=rgba('#C8322A'), width=4 * SS)
    return finish(img, width)


# ── a crescent moon with two small stars (星河) ───────────────────────────────

def moon(width: int) -> Image.Image:
    W, H = 900, 640
    img, d = canvas(W, H)
    cx, cy, r = 330, 330, 230
    m = Image.new('L', img.size, 0)
    md = ImageDraw.Draw(m)
    md.ellipse([(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS], fill=255)
    md.ellipse([(cx - r + 120) * SS, (cy - r - 40) * SS, (cx + r + 120) * SS, (cy + r - 40) * SS], fill=0)
    # The glow follows the lit crescent itself: blur its own shape.
    halo = np.array(m, np.float32) / 255
    halo = gaussian_filter(halo, 38 * SS) * 0.75
    hl = np.zeros((H * SS, W * SS, 4), np.float32)
    hl[..., :3] = rgba('#FFE3A0')[:3]
    hl[..., 3] = np.clip(halo, 0, 1) * 255
    img.alpha_composite(Image.fromarray(hl.astype(np.uint8), 'RGBA'))
    face = Image.new('RGBA', img.size, rgba('#FFF1C9'))
    face.alpha_composite(glow(img.size, (cx - 150) * SS, (cy + 110) * SS, 260 * SS, '#F2C878', 0.65))
    img.paste(face, (0, 0), m)

    def star(x: float, y: float, s: float):
        p = []
        for i in range(8):
            a = i * math.pi / 4 - math.pi / 2
            rr = s if i % 2 == 0 else s * 0.22
            p.append((x + rr * math.cos(a), y + rr * math.sin(a)))
        img.alpha_composite(glow(img.size, x * SS, y * SS, s * 2.2 * SS, '#FFF4D6', 0.5))
        d.polygon(pts(p), fill=rgba('#FFF8E6'))

    star(700, 170, 46)
    star(790, 330, 26)
    star(640, 470, 18)
    return finish(img, width)


SCENES = {
    'ink': [('sticker-1.png', lambda: crane(360)), ('pet.png', lambda: crane(512, perch=False))],
    'harbor': [('sticker-1.png', lambda: lantern(300))],
    'stardust': [('sticker-1.png', lambda: moon(360))],
}

DRAW = {'crane': crane, 'lantern': lantern, 'moon': moon}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('only', nargs='?', help='one drawing: ' + ', '.join(DRAW))
    ap.add_argument('--out')
    ap.add_argument('--size', type=int, default=400)
    a = ap.parse_args()
    if a.only:
        DRAW[a.only](a.size).save(a.out or f'/tmp/{a.only}.png', optimize=True)
        return
    for theme, items in SCENES.items():
        for name, make in items:
            out = ROOT / 'themes' / theme / name
            make().save(out, optimize=True)
            print('wrote', out.relative_to(ROOT), out.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
