# Draws the Barquill icon: a feather whose barbs are barcode bars. Writes icon.svg, the Android vector and the PNG/ICO files.
# Usage: python3 assets/make-icon.py  (needs cairosvg and Pillow)
import math, io, os, cairosvg
from PIL import Image
INK, PAPER = '#1f2c6d', '#ffffff'
TILT = math.radians(38)                       # the shaft leans to the right
NIB = (34.0, 81.0)
LEN = 66.0
ux, uy = math.sin(TILT), -math.cos(TILT)      # along the shaft, upwards
def side(s):                                  # half width of the feather at s (0 = foot of the barbs, 1 = tip)
    return 17.5 * (math.sin(math.pi * min(1, s * 0.98 + 0.02) ** 0.72) ** 0.75) if 0 <= s <= 1 else 0
outline = []
start = 13.0
for sgn in (1, -1):
    pts = []
    for k in range(121):
        s = k / 120; a = start + s * (LEN - start); w = side(s) * (1.0 if sgn > 0 else 0.86)
        pts.append((NIB[0] + ux * a - uy * w * sgn, NIB[1] + uy * a + ux * w * sgn))
    outline += pts if sgn > 0 else pts[::-1]
def span(x):                                  # where the vertical line x crosses the feather
    ys = []
    for (x0, y0), (x1, y1) in zip(outline, outline[1:] + outline[:1]):
        if (x0 <= x) != (x1 <= x): ys.append(y0 + (y1 - y0) * (x - x0) / (x1 - x0))
    return (min(ys), max(ys)) if len(ys) >= 2 else None
xs = [p[0] for p in outline]; x, end = min(xs) + .8, max(xs) - .8
paths = []
for i, w in enumerate([2, 5, 2, 7, 2, 4, 2, 5, 2, 4, 2]):   # bar widths, gaps of 2 units between
    w *= .8
    if x + w > end: break
    n = 8; top, bot = [], []
    for k in range(n + 1):
        q = span(x + w * k / n)
        if q: top.append((x + w * k / n, q[0])); bot.append((x + w * k / n, q[1]))
    if len(top) > 1 and max(b[1] - t[1] for t, b in zip(top, bot)) > 2.5: paths.append('M' + 'L'.join(f'{a:.2f},{b:.2f}' for a, b in top + bot[::-1]) + 'z')
    x += w + 2.0
BARS = ''.join(paths)
def at(a, o=0): return f'{NIB[0] + ux * a - uy * o:.2f},{NIB[1] + uy * a + ux * o:.2f}'
SHAFT = f'M{at(-1)}L{at(5, 1.5)}L{at(15, 1.3)}L{at(15, -1.3)}L{at(5, -1.5)}z'
def svg(size, bg, pad=0, radius=0, ink=INK):
    v = 108 - 2 * pad
    back = f'<rect x="{pad}" y="{pad}" width="{v}" height="{v}" rx="{radius}" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{pad} {pad} {v} {v}" width="{size}" height="{size}">{back}<path fill="{ink}" d="{BARS}"/><path fill="{ink}" d="{SHAFT}"/></svg>'
def png(size, **k): return Image.open(io.BytesIO(cairosvg.svg2png(svg(size, **k).encode(), output_width=size, output_height=size))).convert('RGBA')
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
open(f'{here}/icon.svg', 'w').write(svg(512, INK, pad=19, radius=16, ink=PAPER))
open(f'{here}/mark.svg', 'w').write(svg(64, None, pad=20, ink='currentColor'))
res = f'{root}/android/app/src/main/res'
open(f'{res}/drawable/ic_feather.xml', 'w').write(f'<?xml version="1.0" encoding="utf-8"?>\n<!-- Made by assets/make-icon.py -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n    <path android:fillColor="#ffffff" android:pathData="{BARS}" />\n    <path android:fillColor="#ffffff" android:pathData="{SHAFT}" />\n</vector>\n')
app = dict(bg=INK, pad=19, radius=16, ink=PAPER)
os.makedirs(f'{root}/desktop/icons', exist_ok=True)
png(1024, **app).save(f'{here}/icon-1024.png')
for n, s in (('32x32', 32), ('128x128', 128), ('128x128@2x', 256), ('icon', 512)): png(s, **app).save(f'{root}/desktop/icons/{n}.png')
png(256, **app).save(f'{root}/desktop/icons/icon.ico', sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
png(192, **app).save(f'{root}/web/icon-192.png'); png(512, **app).save(f'{root}/web/icon-512.png'); png(512, bg=INK, pad=4, radius=0, ink=PAPER).save(f'{root}/web/icon-maskable-512.png')
sheet = Image.new('RGBA', (900, 420), '#dfe3ea'); x = 20
for s in (380, 128, 64, 32, 16): sheet.alpha_composite(png(s, **app), (x, 20)); x += s + 20
sheet.save('/tmp/icon.png')
