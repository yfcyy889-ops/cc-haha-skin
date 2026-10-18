"""Paint the official themes' background pictures.

Every picture is drawn here from numbers alone — gradients, noise and simple
shapes, with fixed seeds — so they contain no third-party imagery and can be
published under CC0 1.0. Run it again and you get the same pixels.

    python3 scripts/art/paint.py               # all scenes into themes/<name>/background.webp
    python3 scripts/art/paint.py aurora --out /tmp/a.webp --size 1280x800

Needs Python 3.10+, NumPy, SciPy and Pillow. Only used when the pictures change;
nothing at run time depends on it.
"""
from __future__ import annotations

import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = Path(__file__).resolve().parents[2]
W, H = 2560, 1600


# ── tools ────────────────────────────────────────────────────────────────────

def hexrgb(h: str) -> np.ndarray:
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32) / 255.0


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def gradient(stops: list[tuple[float, str]], h: int, w: int, axis=0) -> np.ndarray:
    """Vertical (axis 0) or horizontal colour ramp through (position, colour) stops."""
    n = h if axis == 0 else w
    t = np.linspace(0, 1, n, dtype=np.float32)
    pos = np.array([p for p, _ in stops], dtype=np.float32)
    cols = np.stack([hexrgb(c) for _, c in stops])
    ramp = np.stack([np.interp(t, pos, cols[:, i]) for i in range(3)], axis=-1)
    if axis == 0:
        return np.broadcast_to(ramp[:, None, :], (h, w, 3)).copy()
    return np.broadcast_to(ramp[None, :, :], (h, w, 3)).copy()


def resize(a: np.ndarray, w: int, h: int) -> np.ndarray:
    return np.asarray(Image.fromarray(a.astype(np.float32), mode='F').resize((w, h), Image.BICUBIC), dtype=np.float32)


def fbm2(h: int, w: int, seed: int, base: int = 4, octaves: int = 6, gain: float = 0.5, aspect: float = 1.0) -> np.ndarray:
    """Fractal value noise in [0, 1], from random grids blown up with bicubic resampling.

    `aspect` > 1 packs more cells across than down (tall, vertical streaks, like rays);
    < 1 stretches features sideways (clouds, ripples)."""
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        gw = max(2, int(base * (2 ** o) * aspect))
        gh = max(2, int(base * (2 ** o)))
        grid = rng.random((gh + 3, gw + 3), dtype=np.float32)
        big = resize(grid, w + int(w * 3 / gw), h + int(h * 3 / gh))
        out += amp * big[:h, :w]
        total += amp
        amp *= gain
    out /= total
    lo, hi = np.percentile(out, 1), np.percentile(out, 99)
    return np.clip((out - lo) / (hi - lo + 1e-6), 0, 1)


def fbm1(n: int, seed: int, base: int = 3, octaves: int = 7, gain: float = 0.55) -> np.ndarray:
    """1-D fractal noise in roughly [-1, 1] for ridge lines."""
    rng = np.random.default_rng(seed)
    x = np.linspace(0, 1, n, dtype=np.float32)
    out = np.zeros(n, np.float32)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        k = base * (2 ** o) + 1
        pts = rng.random(k + 2, dtype=np.float32) * 2 - 1
        xs = np.linspace(0, 1, k + 2, dtype=np.float32)
        # Cosine interpolation between the random points.
        idx = np.clip(np.searchsorted(xs, x) - 1, 0, k)
        t = (x - xs[idx]) / (xs[idx + 1] - xs[idx])
        t = (1 - np.cos(t * math.pi)) / 2
        out += amp * (pts[idx] * (1 - t) + pts[idx + 1] * t)
        total += amp
        amp *= gain
    return out / total


def blur(a: np.ndarray, r: float) -> np.ndarray:
    if r <= 0:
        return a
    sigma = (r, r) if a.ndim == 2 else (r, r, 0)
    return gaussian_filter(a.astype(np.float32), sigma=sigma, mode='nearest')


def over(dst: np.ndarray, color, alpha: np.ndarray) -> np.ndarray:
    """Paint `color` (rgb or image) over dst with coverage `alpha` (h, w)."""
    a = np.clip(alpha, 0, 1)[..., None]
    c = color if isinstance(color, np.ndarray) and color.ndim == 3 else np.asarray(color, np.float32)
    return dst * (1 - a) + c * a


def add(dst: np.ndarray, color, amount: np.ndarray) -> np.ndarray:
    """Additive light."""
    c = np.asarray(color, np.float32)
    return dst + c * np.clip(amount, 0, None)[..., None]


def screen(dst: np.ndarray, color, amount: np.ndarray) -> np.ndarray:
    c = np.asarray(color, np.float32) * np.clip(amount, 0, 1)[..., None]
    return 1 - (1 - dst) * (1 - c)


def coords(h: int, w: int):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    return x / w, y / h


def radial(h: int, w: int, cx: float, cy: float, r: float, aspect_fix=True) -> np.ndarray:
    x, y = coords(h, w)
    sx = w / h if aspect_fix else 1.0
    return np.sqrt(((x - cx) * sx) ** 2 + (y - cy) ** 2) / r


def ridge_mask(h: int, w: int, line: np.ndarray, soft: float = 1.5) -> np.ndarray:
    """Coverage below a ridge line given in pixels per column, with a soft edge."""
    y = np.arange(h, dtype=np.float32)[:, None]
    return np.clip((y - line[None, :]) / soft + 0.5, 0, 1)


def stars(h: int, w: int, seed: int, count: int, max_y: float = 1.0, size=(0.6, 2.2), mask=None) -> np.ndarray:
    rng = np.random.default_rng(seed)
    field = np.zeros((h, w), np.float32)
    xs = rng.integers(0, w, count)
    ys = (rng.random(count) ** 1.6 * max_y * h).astype(int)
    mags = rng.random(count) ** 3
    for x, y, m in zip(xs, ys, mags):
        field[min(y, h - 1), x] += 0.35 + 2.5 * m
    small = blur(field, size[0])
    big = blur(np.where(field > 1.6, field, 0), size[1] * 2.2) * 6
    out = small * 3 + big
    if mask is not None:
        out *= mask
    return out


def grain(img: np.ndarray, seed: int, amount: float = 0.012) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return img + (rng.random(img.shape[:2], dtype=np.float32)[..., None] - 0.5) * amount


def finish(img: np.ndarray, seed: int) -> Image.Image:
    img = grain(img, seed)
    # Ordered noise before quantising keeps the long gradients free of bands.
    rng = np.random.default_rng(seed + 1)
    img = img + (rng.random(img.shape, dtype=np.float32) - 0.5) / 255.0
    return Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')


def tonemap(img: np.ndarray, knee: float = 0.88) -> np.ndarray:
    """Leave everything below the knee alone; roll additive light above it off smoothly instead of clipping."""
    over_knee = np.maximum(img - knee, 0)
    return np.where(img < knee, img, knee + (1 - knee) * np.tanh(over_knee / (1 - knee)))


# ── shapes ───────────────────────────────────────────────────────────────────

def ridge_line(w: int, h: int, base: float, amp: float, seed: int, sharp: float = 0.6, scale: int = 2) -> np.ndarray:
    """A mountain skyline in pixels per column: soft hills plus ridged peaks."""
    soft = fbm1(w, seed, base=scale, octaves=8)
    ridged = 1 - np.abs(fbm1(w, seed + 1000, base=scale + 1, octaves=7))
    shape = (1 - sharp) * (soft * 0.5 + 0.5) + sharp * ridged ** 2.2
    return (base - amp * shape) * h


def smooth_line(line: np.ndarray, r: float) -> np.ndarray:
    return gaussian_filter(line.astype(np.float32), r, mode='nearest')


def layer(img, line, top, bottom, depth=0.25, haze=None, haze_amount=0.0, haze_height=0.08, soft=1.4, texture=None, texture_amount=0.0, seed=0):
    """A silhouette below `line`: `top` near the crest fading to `bottom` lower down.

    The fade follows a smoothed copy of the crest, so sharp peaks do not drag
    vertical streaks down the face; `texture` (0-1 noise) breaks it into
    patches, like snow on rock.
    """
    h, w = img.shape[:2]
    y = np.arange(h, dtype=np.float32)[:, None]
    ref = smooth_line(line, w * 0.012)
    t = np.clip((y - ref[None, :]) / (h * depth), 0, 1)
    if texture is not None and texture_amount:
        t = np.clip(t + (texture - 0.5) * texture_amount, 0, 1)
    col = lerp(hexrgb(top), hexrgb(bottom), smooth(t)[..., None])
    m = ridge_mask(h, w, line, soft)
    img = over(img, col, m)
    if haze is not None and haze_amount > 0:
        foot = float(line.max()) + h * 0.02
        mist = np.exp(-np.clip(foot - y, 0, None) / (h * haze_height)) * np.clip(1 - (y - foot) / (h * 0.2), 0, 1)
        img = over(img, hexrgb(haze), (mist * haze_amount * np.ones((1, w))).astype(np.float32))
    return img


def ridged(h: int, w: int, seed: int, base: int, octaves: int = 5, aspect: float = 1.0) -> np.ndarray:
    n = fbm2(h, w, seed, base=base, octaves=octaves, aspect=aspect)
    return 1 - np.abs(n * 2 - 1)


def snowy_range(img, line, rock_top, rock_bottom, snow, snow_shadow, seed, snow_depth=0.07, depth=0.16, light=(-0.65, -0.45, 0.6), relief=0.9):
    """A lit mountain face: a height field from the crest down plus ridged noise
    for spurs and gullies, shaded by one light, with snow on the high, gentle parts."""
    h, w = img.shape[:2]
    y = np.arange(h, dtype=np.float32)[:, None]
    below = np.clip((y - line[None, :]) / h, 0, 1)
    spurs = ridged(h, w, seed, base=7, octaves=5, aspect=0.55)
    z = -below * 5.0 + relief * 0.22 * spurs + 0.03 * fbm2(h, w, seed + 7, base=20, octaves=3)
    gy, gx = np.gradient(z * h)
    n = np.stack([-gx, -gy, np.ones_like(gx) * 1.0], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    L = np.array(light, np.float32); L /= np.linalg.norm(L)
    lam = np.clip((n * L).sum(-1), 0, 1)
    steep = np.clip(np.hypot(gx, gy) / 12.0, 0, 1)
    patches = fbm2(h, w, seed + 1, base=6, octaves=4)
    reach = snow_depth * (0.35 + 0.9 * patches)
    cover = np.clip((reach - below) * h / 2.0, 0, 1) * (1 - steep * 0.7)
    rock = lerp(hexrgb(rock_bottom), hexrgb(rock_top), (0.35 + 0.65 * lam)[..., None])
    rock = lerp(rock, hexrgb(rock_bottom), smooth(np.clip(below / depth, 0, 1))[..., None] * 0.6)
    sn = lerp(hexrgb(snow_shadow), hexrgb(snow), smooth(lam * 1.15)[..., None])
    face = lerp(rock, sn, cover[..., None])
    return over(img, face, ridge_mask(h, w, line, 1.3))


def pines(h: int, w: int, ground: np.ndarray, seed: int, count: int, height: tuple[float, float], width: float = 0.32) -> np.ndarray:
    """Coverage of a row of pine silhouettes standing on `ground` (pixels per column)."""
    rng = np.random.default_rng(seed)
    cov = np.zeros((h, w), np.float32)
    xs = np.sort(rng.random(count) * w)
    for cx in xs:
        th = (height[0] + rng.random() * (height[1] - height[0])) * h
        bw = th * width * (0.8 + rng.random() * 0.4)
        gx = int(np.clip(cx, 0, w - 1))
        base = ground[gx] + th * 0.04
        top = base - th
        x0, x1 = int(max(0, cx - bw)), int(min(w, cx + bw + 1))
        y0, y1 = int(max(0, top)), int(min(h, base + 1))
        if x1 <= x0 or y1 <= y0:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        t = (yy - top) / th  # 0 at tip, 1 at base
        # Tiers of branches: the half-width saws in and out as it widens.
        tiers = 5 + int(rng.random() * 3)
        saw = (t * tiers) % 1.0
        half = bw * t * (0.62 + 0.38 * saw)
        trunk = (np.abs(xx - cx) < max(1.0, bw * 0.06)) & (t > 0.9)
        c = np.clip(half - np.abs(xx - cx) + 0.5, 0, 1)
        c = np.maximum(c, trunk.astype(np.float32))
        cov[y0:y1, x0:x1] = np.maximum(cov[y0:y1, x0:x1], c)
    return cov


def reflect(img: np.ndarray, horizon: float, seed: int, wobble: float = 14.0, dim: float = 0.5, water='#03070f', blur_r: float = 1.8) -> np.ndarray:
    """Mirror everything above `horizon` (0–1) into water below it, broken by ripples."""
    h, w = img.shape[:2]
    hz = int(horizon * h)
    ripple = fbm2(h, w, seed, base=12, octaves=4, aspect=0.12)
    rows = np.arange(h)[:, None]
    depth = np.clip((rows - hz) / (h - hz), 0, 1)
    dx = ((ripple - 0.5) * wobble * (0.4 + depth * 1.6)).astype(int)
    src_y = np.clip(2 * hz - rows - (np.sin(rows * 0.9) * 1.5 * depth).astype(int), 0, h - 1)
    src_x = (np.arange(w)[None, :] + dx) % w
    refl = img[src_y, src_x]
    refl = blur(refl, blur_r) * (1 - dim) + hexrgb(water) * dim
    # Thin bright streaks where ripples catch the light.
    streak = np.clip((ripple - 0.72) * 4, 0, 1) * (depth < 0.9)
    refl = refl + refl * streak[..., None] * 0.35
    below = (rows >= hz).astype(np.float32) * np.ones((1, w), np.float32)
    return over(img, refl, below)


# ── scenes ───────────────────────────────────────────────────────────────────

def aurora(w=W, h=H) -> Image.Image:
    x, y = coords(h, w)
    horizon = 0.72
    img = gradient([(0, '#02040c'), (0.32, '#050f24'), (0.6, '#0a2039'), (0.72, '#102a40'), (1, '#040912')], h, w)
    sky = smooth((horizon - y) / 0.01)
    img = add(img, hexrgb('#dfe9ff'), stars(h, w, 7, 1300, 0.68) * np.clip(1 - y / horizon, 0, 1) ** 0.5 * sky * 0.8)
    # One folded curtain and a faint second one: a bright lower hem, fine rays rising from it,
    # green low and a violet fringe high up, a soft glow spilling below.
    rays = blur(fbm2(h, w, 22, base=12, octaves=4, aspect=34.0), 0.6)
    drift = fbm2(h, w, 21, base=2, octaves=3, aspect=1.5)
    curtain = np.zeros((h, w), np.float32)
    lift = np.zeros((h, w), np.float32)
    for cy, amp, freq, phase, length, strength, span in [
        (0.40, 0.10, 0.75, 0.9, 0.17, 1.0, (0.05, 1.05)),
        (0.24, 0.04, 1.4, 2.8, 0.08, 0.45, (0.35, 1.1)),
    ]:
        edge = cy + amp * np.sin(x * freq * math.tau + phase) + 0.035 * np.sin(x * 3.3 * math.tau + phase * 2) + 0.04 * (drift - 0.5)
        edge = edge + (rays - 0.5) * 0.06  # rays hang to different lengths: a fringed hem
        d = edge - y  # >0 above the hem
        band = np.where(d < 0, np.exp(-(d / 0.006) ** 2), np.exp(-d / length))
        spill = np.where(d < 0, np.exp(d / 0.09), 0) * 0.22
        reach = smooth((x - span[0]) / 0.2) * smooth((span[1] - x) / 0.2)
        curtain += (band * (0.15 + 1.25 * rays ** 2.6) + spill) * strength * reach
        lift = np.maximum(lift, np.clip(d / (length * 2.2), 0, 1) * (d > 0) * strength * reach)
    curtain *= sky
    col = lerp(lerp(hexrgb('#4cf7a8'), hexrgb('#2bd1c4'), x[..., None] * 0.6), hexrgb('#9c6dff'), smooth(lift)[..., None] * 0.75)
    img = img + col * (curtain * 0.55 + blur(curtain, 10) * 0.35)[..., None]
    img = add(img, hexrgb('#1a6e60'), blur(curtain, 140) * 0.25)
    light = blur(curtain, 180)
    # A far snowy range with lit crests, a nearer dark range, pines on the shore.
    far = ridge_line(w, h, 0.67, 0.16, 31, sharp=0.8, scale=2)
    img = layer(img, far, '#3b5672', '#0e1a2b', depth=0.13)
    rim = np.clip(1 - (y * h - far[None, :]) / 3.0, 0, 1) * ridge_mask(h, w, far, 1.2)
    img = add(img, hexrgb('#9ff5dc'), rim * (0.25 + light * 1.4))
    mid = ridge_line(w, h, 0.705, 0.05, 33, sharp=0.35, scale=3)
    img = layer(img, mid, '#1a2c40', '#0a1420', depth=0.04)
    shore = np.full(w, horizon * h, np.float32) - 1
    img = over(img, hexrgb('#050a12'), pines(h, w, shore, 35, 150, (0.018, 0.06)))
    img = reflect(img, horizon, 41, wobble=10, dim=0.62, water='#020610')
    img = tonemap(img)
    return finish(img, 1)


def birds(h: int, w: int, seed: int, count: int, cx: float, cy: float, spread: float, size: float) -> np.ndarray:
    """A loose flock of small 'v' strokes."""
    rng = np.random.default_rng(seed)
    cov = np.zeros((h, w), np.float32)
    for _ in range(count):
        bx = (cx + (rng.random() - 0.5) * spread) * w
        by = (cy + (rng.random() - 0.5) * spread * 0.4) * h
        s = size * h * (0.6 + rng.random() * 0.7)
        flap = 0.25 + rng.random() * 0.35
        x0, x1 = int(bx - s), int(bx + s) + 1
        y0, y1 = int(by - s * 0.6), int(by + s * 0.4) + 1
        if x0 < 0 or y0 < 0 or x1 >= w or y1 >= h:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        u = (xx - bx) / s
        curve = by - s * flap * (1 - (np.abs(u) * 2 - 1) ** 2) * (np.abs(u) <= 1) + np.abs(u) * s * 0.18
        d = np.abs(yy - curve)
        cov[y0:y1, x0:x1] = np.maximum(cov[y0:y1, x0:x1], np.clip(1.2 - d / max(0.6, s * 0.06), 0, 1) * (np.abs(u) <= 1))
    return cov


def dawn(w=W, h=H) -> Image.Image:
    x, y = coords(h, w)
    img = gradient([(0, '#9fb6d6'), (0.28, '#c9cbe0'), (0.46, '#ecd3cb'), (0.6, '#f7dfc8'), (1, '#f3e3d2')], h, w)
    sun = radial(h, w, 0.74, 0.40, 1.0)
    img = screen(img, hexrgb('#ffe2b8'), np.exp(-sun / 0.16) * 0.9)
    img = screen(img, hexrgb('#ffc99a'), np.exp(-sun / 0.5) * 0.4)
    img = over(img, hexrgb('#fff4df'), smooth((0.036 - sun) / 0.004))
    # Thin cloud streaks lit from below.
    cl = fbm2(h, w, 5, base=6, octaves=5, aspect=0.25)
    streak = np.clip((cl - 0.58) * 3, 0, 1) * smooth((0.42 - y) / 0.12) * smooth((y - 0.08) / 0.1)
    img = over(img, hexrgb('#f8e6dc'), streak * 0.55)
    img = add(img, hexrgb('#ffd2a6'), streak * np.exp(-sun / 0.35) * 0.25)
    img = over(img, hexrgb('#4f5d78'), birds(h, w, 9, 9, 0.62, 0.30, 0.16, 0.007) * 0.8)
    ranges = [
        (0.56, 0.17, 0.7, '#c4c6d8', '#d9d1d6', 0.55),
        (0.62, 0.15, 0.6, '#a7aec6', '#c8c4cf', 0.45),
        (0.69, 0.13, 0.55, '#8792b0', '#adaebf', 0.4),
        (0.77, 0.12, 0.5, '#66738f', '#8b90a6', 0.32),
        (0.87, 0.10, 0.45, '#46526b', '#5f6880', 0.22),
    ]
    for i, (base, amp, sharp, top, bottom, mist) in enumerate(ranges):
        line = ridge_line(w, h, base, amp, 100 + i, sharp=sharp, scale=2 + (i % 2))
        img = layer(img, line, top, bottom, depth=0.18)
        # Morning mist pooling at each range's foot, lit by the sun.
        foot = smooth_line(line, w * 0.05)[None, :] + h * (0.05 + 0.02 * i)
        band = np.exp(-((y * h - foot) / (h * 0.035)) ** 2)
        img = over(img, lerp(hexrgb('#fbeee3'), hexrgb('#ffe8cc'), np.exp(-sun / 0.5)[..., None]), band * mist)
    img = tonemap(img)
    return finish(img, 2)


def harbor(w=W, h=H) -> Image.Image:
    x, y = coords(h, w)
    horizon = 0.64
    img = gradient([(0, '#050913'), (0.35, '#0b1630'), (0.55, '#1b2a4d'), (0.63, '#3a3253'), (0.645, '#0b1222'), (1, '#04070f')], h, w)
    sky = smooth((horizon - y) / 0.004)
    img = add(img, hexrgb('#e4ebff'), stars(h, w, 3, 520, 0.5) * sky * np.clip((horizon - 0.08 - y) / 0.3, 0, 1) * 0.75)
    # The city's glow on the haze above it.
    img = add(img, hexrgb('#ff8a5c'), np.exp(-np.abs(y - horizon) / 0.06) * 0.16 * sky)
    img = add(img, hexrgb('#c25d8f'), np.exp(-np.abs(y - horizon + 0.05) / 0.09) * 0.07 * sky)
    moon = radial(h, w, 0.80, 0.19, 1.0)
    img = screen(img, hexrgb('#f6efd8'), np.exp(-moon / 0.09) * 0.55)
    img = screen(img, hexrgb('#8fa6d8'), np.exp(-moon / 0.4) * 0.18)
    disc = smooth((0.032 - moon) / 0.003)
    craters = fbm2(h, w, 4, base=30, octaves=3)
    img = over(img, lerp(hexrgb('#e9e2c9'), hexrgb('#fffbea'), craters[..., None]), disc)
    # Low clouds lit by the city.
    cl = fbm2(h, w, 6, base=6, octaves=5, aspect=0.25)
    img = over(img, hexrgb('#2b3156'), np.clip((cl - 0.55) * 2.5, 0, 1) * smooth((y - 0.32) / 0.2) * sky * 0.6)
    img = add(img, hexrgb('#ff9a5a'), np.clip((cl - 0.5) * 2, 0, 1) * smooth((y - 0.45) / 0.15) * sky * 0.12)
    # Skyline: blocks of towers with lit windows; hills behind.
    rng = np.random.default_rng(12)
    hills = ridge_line(w, h, horizon - 0.02, 0.07, 13, sharp=0.2, scale=2)
    img = layer(img, hills, '#141b33', '#0c1224', depth=0.05)
    # A suspension bridge on the left, its lights strung along the cables.
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    deck_y = (horizon - 0.035) * h
    bx0, bx1 = 0.02 * w, 0.46 * w
    towers = [0.13 * w, 0.35 * w]
    top_y = deck_y - 0.11 * h
    bridge = np.zeros((h, w), np.float32)
    bulbs = np.zeros((h, w), np.float32)
    span = (xx >= bx0) & (xx <= bx1)
    bridge += (np.abs(yy - deck_y) < 0.004 * h) * span
    for tx in towers:
        bridge += (np.abs(xx - tx) < 0.0035 * w) * (yy > top_y) * (yy < horizon * h)
    segments = [(bx0, towers[0], 1.0), (towers[0], towers[1], 0.0), (towers[1], bx1, 1.0)]
    for a, b, side in segments:
        sx = np.linspace(a, b, 600)
        t = (sx - a) / (b - a)
        if side:  # half sag from tower down to the deck at the ends
            sag = top_y + (deck_y - top_y) * (t if a > towers[0] else 1 - t) ** 1.6
        else:
            sag = top_y + (deck_y - top_y) * 0.82 * (1 - (2 * t - 1) ** 2)
        for px, py in zip(sx.astype(int), sag.astype(int)):
            bridge[max(0, py - 1):py + 1, px] = 1
        for px, py in zip(sx[::25].astype(int), sag[::25].astype(int)):
            bulbs[py, px] = 30
            bridge[py:int(deck_y), px] = np.maximum(bridge[py:int(deck_y), px], 0.35)
    for px in np.arange(bx0, bx1, 0.011 * w).astype(int):
        bulbs[int(deck_y) - 2, px] = 22
    img = over(img, hexrgb('#0b1020'), np.clip(bridge, 0, 1))
    img = img + hexrgb('#ffd59a') * blur(bulbs, 1.2)[..., None] * 0.5 + hexrgb('#ff9f5a') * blur(bulbs, 9)[..., None] * 0.35
    city = np.zeros((h, w), np.float32)
    windows = np.zeros((h, w), np.float32)
    hz = int(horizon * h)
    xpos = 0
    while xpos < w:
        bw = int(w * (0.008 + rng.random() * 0.03))
        tall = rng.random()
        bh = int(h * (0.02 + (0.16 if tall > 0.86 else 0.06) * rng.random()))
        if xpos / w < 0.48:
            bh = int(bh * 0.35)
        city[hz - bh:hz, xpos:xpos + bw] = 1
        # Lit windows on a grid, some floors dark.
        gx, gy = max(3, int(w * 0.0028)), max(4, int(h * 0.006))
        for yy in range(hz - bh + gy, hz - 2, gy):
            if rng.random() < 0.25:
                continue
            for xx in range(xpos + 2, xpos + bw - 2, gx):
                if rng.random() < 0.55:
                    windows[yy:yy + max(1, gy // 3), xx:xx + max(1, gx // 2)] = 0.6 + rng.random() * 0.6
        xpos += bw + int(rng.random() * w * 0.004)
    img = over(img, hexrgb('#070b17'), city)
    warm = lerp(hexrgb('#ffcf87'), hexrgb('#9fe6ff'), (rng.random((h, w)) < 0.15)[..., None].astype(np.float32))
    img = img + warm * (windows + blur(windows, 3) * 1.6)[..., None] * 1.1
    img = add(img, hexrgb('#ff9a5c'), blur(windows, 60) * 2.2 * (y < horizon + 0.01))
    # Harbour lamps along the quay.
    lamps = np.zeros((h, w), np.float32)
    for lx in np.linspace(0.04, 0.98, 26):
        jx = int((lx + (rng.random() - 0.5) * 0.02) * w)
        lamps[hz + 2, jx] = 40
    img = img + hexrgb('#ffb267') * blur(lamps, 2.5)[..., None] * 0.6 + hexrgb('#ff9850') * blur(lamps, 14)[..., None] * 0.5
    # Water: the lights stretched into long trembling columns.
    src = img.copy()
    img = reflect(img, horizon + 0.002, 14, wobble=6, dim=0.62, water='#03060d', blur_r=1.2)
    lights = np.clip(src.max(-1) - 0.45, 0, None) * (y < horizon)[..., :]
    col_light = blur(np.flipud(lights), 1.0)
    shift = int(h * (1 - 2 * (horizon + 0.002)))
    col_light = np.roll(col_light, -shift, axis=0)
    stretch = gaussian_filter(col_light, sigma=(h * 0.035, 2.2))
    ripple = fbm2(h, w, 15, base=40, octaves=3, aspect=0.15)
    img = add(img, hexrgb('#ffc37a'), stretch * (y > horizon) * (0.4 + ripple) * 9)
    img = tonemap(img)
    return finish(img, 3)


def ink(w=W, h=H) -> Image.Image:
    x, y = coords(h, w)
    fibre = fbm2(h, w, 70, base=60, octaves=3, aspect=1.0)
    blotch = fbm2(h, w, 71, base=3, octaves=4)
    paper = gradient([(0, '#f3ede0'), (1, '#ebe2d0')], h, w)
    paper = paper * (0.985 + 0.02 * fibre[..., None]) - (blotch[..., None] - 0.5) * 0.012
    img = paper
    ink_col = hexrgb('#1e2124')

    def wash(img, line, strength, seed, fade=0.16, dry=0.0):
        hh, ww = img.shape[:2]
        yy = np.arange(hh, dtype=np.float32)[:, None]
        ref = smooth_line(line, ww * 0.006)
        t = np.clip((yy - ref[None, :]) / (hh * fade), 0, 1)
        tex = fbm2(hh, ww, seed, base=9, octaves=6, aspect=0.6)
        density = strength * (1 - smooth(t) * 0.92) * (0.75 + 0.5 * tex)
        if dry:
            streaks = fbm2(hh, ww, seed + 3, base=40, octaves=3, aspect=0.12)
            density *= 1 - dry * np.clip((streaks - 0.55) * 3, 0, 1) * (t < 0.4)
        cov = ridge_mask(hh, ww, line, 1.2) * density
        # A darker edge where the brush first touched.
        edge = np.clip(1 - (yy - line[None, :]) / 4.0, 0, 1) * ridge_mask(hh, ww, line, 1.0) * strength * 0.35
        return over(img, ink_col, np.clip(cov + edge, 0, 1))

    for i, (base, amp, sharp, strength, fade, dry, open_left) in enumerate([
        (0.46, 0.34, 0.9, 0.18, 0.24, 0.0, 0.16),
        (0.58, 0.28, 0.85, 0.32, 0.2, 0.2, 0.1),
        (0.72, 0.17, 0.75, 0.55, 0.14, 0.45, 0.04),
        (0.84, 0.07, 0.5, 0.8, 0.09, 0.6, 0.0),
    ]):
        line = ridge_line(w, h, base, amp, 200 + i, sharp=sharp, scale=1 + (i > 1))
        # Peaks gather to the right; the left keeps empty paper (留白) for the sidebar and the title.
        line = line + (1 - smooth((x[0] - 0.1) / 0.55)) * h * open_left
        img = wash(img, line, strength, 210 + i, fade, dry)
        mist = np.exp(-((y * h - smooth_line(line, w * 0.04)[None, :] - h * fade * 0.9) / (h * 0.04)) ** 2)
        img = over(img, paper, mist * 0.55)
    # A small boat and its ripples.
    bx, by = 0.63, 0.885
    boat = np.zeros((h, w), np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (xx / w - bx) / 0.028
    v = (yy / h - by) / 0.006
    boat = np.clip(1 - np.maximum(np.abs(u) ** 2.4 + np.clip(v, 0, None) ** 2 * 3, 0) , 0, 1) * (v > -1.2) * (v < 1.0) * (np.abs(u) < 1)
    man = np.clip(1 - (((xx / w - bx - 0.004) / 0.0025) ** 2 + ((yy / h - by + 0.012) / 0.011) ** 2), 0, 1)
    rip = sum(np.exp(-((v - k * 1.6) / 0.22) ** 2) * np.exp(-(u / (1.3 + k * 0.7)) ** 2) * (0.35 / k) for k in (2, 3, 4))
    img = over(img, ink_col, np.clip(boat * 0.9 + man * 0.9 + rip * 0.5, 0, 1))
    # The seal: a red square of 印泥 with a carved pattern (no characters).
    sx0, sy0, ss = int(w * 0.88), int(h * 0.12), int(h * 0.055)
    seal = np.zeros((h, w), np.float32)
    seal[sy0:sy0 + ss, sx0:sx0 + ss] = 1
    rngs = np.random.default_rng(77)
    carve = np.zeros((ss, ss), np.float32)
    for _ in range(9):
        if rngs.random() < 0.5:
            r0 = int(rngs.random() * ss * 0.8) + 3; carve[r0:r0 + max(2, ss // 14), 4:ss - 4] = 1
        else:
            c0 = int(rngs.random() * ss * 0.8) + 3; carve[4:ss - 4, c0:c0 + max(2, ss // 14)] = 1
    carve[:4, :] = carve[-4:, :] = 0; carve[:, :4] = carve[:, -4:] = 0
    wear = fbm2(ss, ss, 78, base=8, octaves=3) > 0.25
    seal[sy0:sy0 + ss, sx0:sx0 + ss] *= (1 - carve) * wear
    img = over(img, hexrgb('#b23a2c'), seal * 0.92)
    img = img * (0.97 + 0.03 * fibre[..., None])
    img = tonemap(img)
    return finish(img, 4)


def moss(w=W, h=H) -> Image.Image:
    x, y = coords(h, w)
    img = gradient([(0, '#8aa596'), (0.3, '#647f6f'), (0.6, '#3c5648'), (1, '#16231c')], h, w)
    sun = radial(h, w, 0.82, 0.12, 1.0)
    img = screen(img, hexrgb('#f6f1c8'), np.exp(-sun / 0.32) * 0.85)
    # Light shafts through the fog.
    ang = np.arctan2(y - 0.12, x - 0.82)
    shafts = fbm2(h, w, 60, base=4, octaves=3)
    beams = (0.5 + 0.5 * np.sin(ang * 46 + shafts * 6)) ** 3 * np.exp(-sun / 0.9) * smooth((y - 0.05) / 0.3)
    img = screen(img, hexrgb('#f6f2d2'), blur(beams, 6) * 0.38)
    rows = [
        (0.40, 0.06, (0.03, 0.07), 140, '#71897a', 0.0),
        (0.52, 0.07, (0.04, 0.10), 110, '#55705f', 0.0),
        (0.65, 0.08, (0.06, 0.15), 80, '#385243', 0.0),
        (0.80, 0.09, (0.09, 0.22), 50, '#1f3027', 0.0),
        (0.95, 0.10, (0.14, 0.32), 26, '#0f1913', 0.0),
    ]
    for i, (base, amp, tall, count, col, _) in enumerate(rows):
        ground = ridge_line(w, h, base, amp, 300 + i, sharp=0.2, scale=2)
        hill = ridge_mask(h, w, ground, 2.0)
        img = over(img, hexrgb(col), hill)
        trees = pines(h, w, ground, 310 + i, count, tall, width=0.26)
        img = over(img, hexrgb(col), trees)
        # Fog settles between the rows.
        fog_line = smooth_line(ground, w * 0.05)[None, :] + h * 0.01
        fog = np.exp(-np.clip(y * h - fog_line + h * 0.06, 0, None) / (h * 0.05)) * (y * h < fog_line + h * 0.03)
        img = over(img, hexrgb('#9fb5a5'), fog * (0.42 - i * 0.07))
    img = tonemap(img)
    return finish(img, 5)


def stardust(w=W, h=H) -> Image.Image:
    """星河: the Milky Way arching over dunes, one tree on the crest."""
    x, y = coords(h, w)
    img = gradient([(0, '#04050d'), (0.45, '#0b0f24'), (0.72, '#1d1a36'), (0.8, '#3a2440'), (1, '#0a0812')], h, w)
    # The band: a tilted strip of dense faint stars, dust lanes and a warm core.
    t = (y - (0.62 - 0.55 * x)) / 0.16  # distance across the band
    along = x
    band = np.exp(-t ** 2)
    cloud = fbm2(h, w, 81, base=5, octaves=6)
    dust = fbm2(h, w, 82, base=9, octaves=5, aspect=1.6)
    glow = band * (0.45 + 0.8 * cloud) * smooth((along - 0.05) / 0.4)
    lanes = np.clip((dust - 0.55) * 3, 0, 1) * np.exp(-(t * 1.6) ** 2)
    img = add(img, hexrgb('#9fb0ff'), blur(glow, 6) * 0.3)
    img = add(img, hexrgb('#ffd6b0'), blur(glow, 10) * np.exp(-((along - 0.6) / 0.16) ** 2) * 0.42)
    img = img * (1 - blur(lanes, 3)[..., None] * 0.7)
    dense = stars(h, w, 83, 7000, 1.0, size=(0.45, 1.4)) * (0.04 + band ** 1.5 * 1.3) * (1 - lanes * 0.8)
    img = add(img, hexrgb('#e6ecff'), dense * 0.5)
    img = add(img, hexrgb('#fff4e0'), stars(h, w, 84, 500, 0.75) * 0.65)
    img = add(img, hexrgb('#ff8a6a'), np.exp(-np.abs(y - 0.74) / 0.05) * 0.1)
    img = add(img, hexrgb('#7a5cff'), np.exp(-np.abs(y - 0.68) / 0.12) * 0.06)
    # Dunes: smooth crests, the near one lit along its edge.
    for i, (base, amp, col_top, col_bot, seed) in enumerate([
        (0.76, 0.07, '#2a2140', '#140f22', 90),
        (0.84, 0.10, '#1a1428', '#0b0912', 91),
    ]):
        line = (base - amp * (0.5 + 0.5 * fbm1(w, seed, base=2, octaves=4, gain=0.4))) * h
        img = layer(img, line, col_top, col_bot, depth=0.12)
        rim = np.clip(1 - (y * h - line[None, :]) / 2.5, 0, 1) * ridge_mask(h, w, line, 1.0)
        img = add(img, hexrgb('#ffb48a'), rim * (0.25 + 0.2 * i))
    # A lone tree on the near crest.
    near = (0.84 - 0.08 * (0.5 + 0.5 * fbm1(w, 91, base=2, octaves=4, gain=0.4))) * h
    tx = int(w * 0.8)
    ty = near[tx]
    tree = np.zeros((h, w), np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    trunk = (np.abs(xx - tx - (ty - yy) * 0.08) < h * 0.004) & (yy < ty + 2) & (yy > ty - h * 0.07)
    tree += trunk
    # An umbrella of a canopy: a flat, slightly ragged ellipse on short branches.
    crown_y = ty - h * 0.085
    for k in range(-3, 4):
        bx_ = tx + k * h * 0.012
        branch = (np.abs(xx - (tx + (bx_ - tx) * (ty - h * 0.05 - yy).clip(0) / (h * 0.035))) < h * 0.0022) & (yy > crown_y) & (yy < ty - h * 0.05)
        tree += branch
    rag = fbm1(w, 93, base=40, octaves=3)[None, :]
    crown = (((xx - tx) / (h * 0.075)) ** 2 + ((yy - crown_y) / (h * 0.016 * (1 + 0.25 * rag))) ** 2) < 1
    tree += crown
    img = over(img, hexrgb('#07050c'), np.clip(tree, 0, 1))
    img = tonemap(img)
    return finish(img, 6)


def sunset(w=W, h=H) -> Image.Image:
    """落日: the sun going down into the sea under long bands of cloud."""
    x, y = coords(h, w)
    horizon = 0.66
    img = gradient([(0, '#2b3a6b'), (0.25, '#6b5a8c'), (0.45, '#d9849a'), (0.58, '#f7b27a'), (0.66, '#ffd59a'), (0.661, '#3d4a78'), (1, '#141a33')], h, w)
    sun = radial(h, w, 0.68, horizon - 0.02, 1.0)
    img = screen(img, hexrgb('#ffe6b0'), np.exp(-sun / 0.2) * 0.8)
    img = over(img, hexrgb('#fff3d6'), smooth((0.05 - sun) / 0.004) * (y < horizon))
    # Long clouds lit from beneath.
    cl = fbm2(h, w, 101, base=5, octaves=6, aspect=0.18)
    clouds = np.clip((cl - 0.52) * 3.2, 0, 1) * smooth((horizon - 0.05 - y) / 0.1) * smooth((y - 0.05) / 0.1)
    under = np.clip((cl - 0.5) * 4, 0, 1) - np.clip((np.roll(cl, 6, axis=0) - 0.5) * 4, 0, 1)
    cloud_col = lerp(hexrgb('#5a4a7a'), hexrgb('#a86a8c'), smooth((y - 0.2) / 0.4)[..., None])
    img = over(img, cloud_col, clouds * 0.85)
    img = add(img, hexrgb('#ffb070'), np.clip(under, 0, 1) * clouds * np.exp(-sun / 0.5) * 0.8)
    # Sea: the sky's colours broken into waves, and the sun's road.
    waves = fbm2(h, w, 102, base=30, octaves=4, aspect=0.12)
    depth = np.clip((y - horizon) / (1 - horizon), 0, 1)
    sea = gradient([(0, '#e79a7c'), (0.04, '#8b6a8f'), (0.3, '#3a4676'), (1, '#121831')], h, w)
    sea_mix = smooth((y - horizon) / 0.002)
    img = over(img, sea * (0.85 + 0.3 * waves[..., None]), sea_mix)
    road = np.exp(-((x - 0.68) / (0.025 + depth * 0.12)) ** 2) * (y > horizon) * np.clip((waves - 0.35) * 2.2, 0, 1)
    img = add(img, hexrgb('#ffd19a'), road * (1 - depth * 0.6) * 0.9)
    # A headland and a lighthouse on the left.
    xs = x[0]
    land = (horizon - (0.07 * smooth((0.36 - xs) / 0.28) + 0.012 * fbm1(w, 103, base=6, octaves=5))) * h
    land = np.where(xs < 0.4, land, h * 2)
    foot = (horizon + 0.012 * smooth((0.34 - xs) / 0.3)) * h
    yy0 = np.arange(h, dtype=np.float32)[:, None]
    land_mask = ridge_mask(h, w, land, 1.2) * (yy0 < foot[None, :])
    img = over(img, lerp(hexrgb('#2c2442'), hexrgb('#151122'), smooth((y - 0.58) / 0.1)[..., None]), land_mask)
    rim = np.clip(1 - (y * h - land[None, :]) / 2.5, 0, 1) * ridge_mask(h, w, land, 1.0)
    img = add(img, hexrgb('#ff9a6a'), rim * 0.5)
    lx, ly = int(w * 0.27), int(land[int(w * 0.27)])
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    tower = (np.abs(xx - lx) < (h * 0.006 + (yy - (ly - h * 0.09)) * 0.04)) & (yy > ly - h * 0.09) & (yy < ly + 2)
    img = over(img, hexrgb('#120f1e'), tower.astype(np.float32))
    lamp = np.exp(-(((xx - lx) / (h * 0.01)) ** 2 + ((yy - (ly - h * 0.095)) / (h * 0.01)) ** 2))
    img = add(img, hexrgb('#fff0c0'), lamp * 1.4 + blur(lamp, 20) * 2)
    img = tonemap(img)
    return finish(img, 7)


SCENES = {
    'dawn': dawn,
    'harbor': harbor,
    'ink': ink,
    'moss': moss,
    'aurora': aurora,
    'stardust': stardust,
    'sunset': sunset,
}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('scenes', nargs='*', help=f'which to paint (default all: {", ".join(SCENES)})')
    p.add_argument('--out', help='write here instead of themes/<name>/background.webp (one scene only)')
    p.add_argument('--size', default=f'{W}x{H}', help='WIDTHxHEIGHT')
    p.add_argument('--quality', type=int, default=84)
    a = p.parse_args()
    w, h = (int(v) for v in a.size.lower().split('x'))
    names = a.scenes or list(SCENES)
    for name in names:
        im = SCENES[name](w, h)
        out = Path(a.out) if a.out and len(names) == 1 else ROOT / 'themes' / name / 'background.webp'
        out.parent.mkdir(parents=True, exist_ok=True)
        if out.suffix == '.png':
            im.save(out)
        else:
            im.save(out, 'WEBP', quality=a.quality, method=6)
        print(f'{name}: {out} {out.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
