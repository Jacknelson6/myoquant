"""Turn raw Codex renders into Myo's layered 512px webp set.

Layers share one 512 canvas so the component just stacks them:
  body.webp  flame drop + coal base, no face, tip faded out
  tip.webp   the flame tip alone (complement of the body fade), pivots at its base
  face-*.webp face states, positioned on the body
Poses: pose-*.webp, full composites, trimmed and centred.
usage: python3 -I process.py RAW_DIR OUT_DIR [face_y face_w cut feather]
"""
import sys, os, io
from PIL import Image, ImageChops

RAW, OUT = sys.argv[1], sys.argv[2]
FACE_Y = float(sys.argv[3]) if len(sys.argv) > 3 else 0.60   # face centre, fraction of canvas height
FACE_W = float(sys.argv[4]) if len(sys.argv) > 4 else 0.50   # face crop box width, fraction of canvas
CUT = float(sys.argv[5]) if len(sys.argv) > 5 else 0.30      # tip/body split, fraction of body bbox height
FEATHER = float(sys.argv[6]) if len(sys.argv) > 6 else 0.07
S = 512
MAX_BYTES = 50_000
os.makedirs(OUT, exist_ok=True)


def alpha_bbox(im, thresh=8):
    a = im.getchannel("A").point(lambda v: 255 if v > thresh else 0)
    return a.getbbox()


def save(im, name):
    path = os.path.join(OUT, name)
    for q in (86, 80, 74, 68, 60, 52):
        buf = io.BytesIO()
        im.save(buf, "WEBP", quality=q, alpha_quality=80, method=6)
        if buf.tell() <= MAX_BYTES:
            break
    with open(path, "wb") as f:
        f.write(buf.getvalue())
    return buf.tell()


def fit_square(im, margin=0.04):
    """Trim to alpha, centre on a square canvas with a small margin, bottom-aligned feet."""
    im = im.crop(alpha_bbox(im))
    w, h = im.size
    side = int(max(w, h) * (1 + 2 * margin))
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(im, ((side - w) // 2, side - h - int(side * margin)), im)
    return canvas.resize((S, S), Image.LANCZOS)


def vertical_ramp(size, y0, y1, invert=False):
    """Alpha mask: 0 above y0, 255 below y1 (or the reverse)."""
    w, h = size
    col = Image.new("L", (1, h))
    for y in range(h):
        t = 0 if y <= y0 else 255 if y >= y1 else int(255 * (y - y0) / (y1 - y0))
        col.putpixel((0, y), 255 - t if invert else t)
    return col.resize((w, h))


sizes = {}

# Body and tip
body = fit_square(Image.open(os.path.join(RAW, "body.png")).convert("RGBA"))
bx0, by0, bx1, by1 = alpha_bbox(body)
cut = by0 + (by1 - by0) * CUT
fe = (by1 - by0) * FEATHER
a = body.getchannel("A")
lower = ImageChops.multiply(a, vertical_ramp(body.size, cut - fe, cut + fe))
upper = ImageChops.multiply(a, vertical_ramp(body.size, cut - fe, cut + fe, invert=True))
b = body.copy(); b.putalpha(lower)
t = body.copy(); t.putalpha(upper)
sizes["body.webp"] = save(b, "body.webp")
sizes["tip.webp"] = save(t, "tip.webp")
sizes["body-full.webp"] = save(body, "body-full.webp")
print(f"tip pivot (fraction of canvas): x={(bx0 + bx1) / 2 / S:.3f} y={cut / S:.3f}")
print(f"body bbox: {bx0},{by0},{bx1},{by1}")

# Faces: one shared crop box (union of every face) so states line up exactly
faces = sorted(f for f in os.listdir(RAW) if f.startswith("face-"))
ims = {f: Image.open(os.path.join(RAW, f)).convert("RGBA") for f in faces}
boxes = [alpha_bbox(im, 24) for im in ims.values()]
ux0, uy0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
ux1, uy1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
cx, cy = (ux0 + ux1) / 2, (uy0 + uy1) / 2
fw = S * FACE_W
scale = fw / (ux1 - ux0)
for f, im in ims.items():
    small = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ox = int(S * (bx0 + bx1) / 2 / S - cx * scale)
    oy = int(S * FACE_Y - cy * scale)
    layer.paste(small, (ox, oy), small)
    name = f.replace(".png", ".webp")
    sizes[name] = save(layer, name)

# Composite poses
for f in sorted(x for x in os.listdir(RAW) if x.startswith("pose-")):
    im = fit_square(Image.open(os.path.join(RAW, f)).convert("RGBA"))
    name = f.replace(".png", ".webp")
    sizes[name] = save(im, name)

for k, v in sorted(sizes.items()):
    print(f"{k:22s} {v / 1000:5.1f} KB")
