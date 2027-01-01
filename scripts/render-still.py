"""CPU port of src/scripts/signal.ts fragment shader, used to render still
fallback frames (what the live patch looks like at rest) for each palette.
Usage: python3 -I render_still.py OUT.jpg c1 c2 c3 [width height]
"""
import sys
import numpy as np
from PIL import Image

out, c1, c2, c3 = sys.argv[1:5]
W = int(sys.argv[5]) if len(sys.argv) > 5 else 1600
H = int(sys.argv[6]) if len(sys.argv) > 6 else 1000

def hexc(h):
    h = h.lstrip('#')
    # three.js Color.set(hex) converts sRGB -> linear, and a ShaderMaterial without
    # colorspace_fragment writes those values straight out, so match that
    v = np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float64)
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)

C1, C2, C3 = hexc(c1), hexc(c2), hexc(c3)

def fract(x):
    return x - np.floor(x)

def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)

def hash2(px, py):
    px = fract(px * 123.34); py = fract(py * 456.21)
    d = px * (px + 45.32) + py * (py + 45.32)
    px = px + d; py = py + d
    return fract(px * py)

def noise(px, py):
    ix, iy = np.floor(px), np.floor(py)
    fx, fy = px - ix, py - iy
    a = hash2(ix, iy); b = hash2(ix + 1, iy); c = hash2(ix, iy + 1); d = hash2(ix + 1, iy + 1)
    ux = fx * fx * (3 - 2 * fx); uy = fy * fy * (3 - 2 * fy)
    return a + (b - a) * ux + (c - a) * uy * (1 - ux) + (d - b) * ux * uy

OCT = 5
def fbm(px, py):
    v = np.zeros_like(px); a = 0.5
    for _ in range(OCT):
        v = v + a * noise(px, py)
        # mat2(0.8,-0.6,0.6,0.8) * p  (column-major)
        px, py = (0.8 * px + 0.6 * py) * 2.03, (-0.6 * px + 0.8 * py) * 2.03
        a *= 0.5
    return v

# pixel grid; GL uv origin is bottom-left
xs = (np.arange(W) + 0.5) / W
ys = (np.arange(H) + 0.5) / H
ux, uy = np.meshgrid(xs, ys[::-1])
aspect = W / H
px = (ux - 0.5) * aspect; py = uy - 0.5
mx, my = 0.0, 0.0  # cursor at rest in the middle
bands = (0.0, 0.0, 0.35)  # low, mid, high at rest

dmx, dmy = px - mx, py - my
md = np.sqrt(dmx ** 2 + dmy ** 2)
lens = np.exp(-md * md * 7.0)
k = lens * (0.35 + bands[1] * 0.5)
px = px - dmx * k; py = py - dmy * k

t = 20 * 0.06  # the reduced-motion frame
qx = fbm(px * 1.4, py * 1.4 + t)
qy = fbm(px * 1.4 + 5.2, py * 1.4 + 1.3 - t)
rx = fbm(px * 1.6 + 3 * qx + 1.7 + t * 1.4, py * 1.6 + 3 * qy + 9.2 + t * 1.4)
ry = fbm(px * 1.6 + 3 * qx + 8.3 - t, py * 1.6 + 3 * qy + 2.8 - t)
s = 2.6 + bands[0] * 1.6
f = fbm(px * 1.2 + s * rx, py * 1.2 + s * ry)

freq = 15.0 + bands[2] * 6.0
ff = f * freq
c = np.abs(fract(ff) - 0.5)
gy, gx = np.gradient(ff)
w = np.abs(gx) + np.abs(gy)  # fwidth
lines = 1.0 - smoothstep(0.0, np.maximum(w * 1.6, 1e-6), c)

body = smoothstep(0.25, 0.95, f)
ql = np.sqrt(qx ** 2 + qy ** 2)
col = np.broadcast_to(C3, (H, W, 3)).copy()
col = col + (C1 * 0.55 - col) * (body * 0.55)[..., None]
col = col + C2 * (ql ** 3 * 0.35)[..., None]
mixc = C1 + (C2 - C1) * rx[..., None]
col = col + mixc * (lines * (0.35 + body * 0.9 + lens * 0.8))[..., None]
col = col * (0.88 + 0.12 * np.sin(uy * H * 1.4))[..., None]
vig = smoothstep(1.25, 0.25, np.sqrt(((ux - 0.5) * aspect * 0.8) ** 2 + (uy - 0.5) ** 2))
col = col * vig[..., None]

img = (np.clip(col, 0, 1) * 255 + 0.5).astype(np.uint8)
Image.fromarray(img, 'RGB').save(out, quality=68, optimize=True, progressive=True)
print(out)
