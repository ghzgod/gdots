"""Six rendered twigs into one sheet: uvx --with numpy --with pillow --with scipy python tools/bake/leafsheet.py LEAF_DIR public/field/trees/twigs.webp
Four gray sheets stacked: shade, lean across, lean up, leaf or gap. Gaps take the color of the nearest leaf."""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

src, out, C = sys.argv[1], sys.argv[2], 512
sheet = np.zeros((4, C * 2, C * 3), np.uint8)
for i in range(6):
    shade, lean = (Image.open(f"{src}/{n}_{i}.png").convert("RGBA").resize((C, C), Image.Resampling.LANCZOS) for n in ("shade", "lean"))
    a = np.asarray(shade.split()[3])
    y, x = i // 3 * C, i % 3 * C
    for k, im in enumerate([shade.split()[0], *lean.split()[:2]]):
        v = np.asarray(im, np.float32) * (a > 40)
        w = (a > 40).astype(np.float32)
        full = v.copy()
        for r in (2, 6, 20, 80):
            bv, bw = gaussian_filter(v, r, truncate=2), gaussian_filter(w, r, truncate=2)
            full = np.where((full == 0) & (bw > 0.004), bv / np.maximum(bw, 1e-4), full)
        sheet[k, y : y + C, x : x + C] = np.clip(np.where(a > 40, v, full), 0, 255)
    sheet[3, y : y + C, x : x + C] = a
Image.fromarray(sheet.reshape(C * 8, C * 3)).convert("RGB").save(out, quality=84, method=6)
