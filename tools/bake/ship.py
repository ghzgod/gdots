"""Packs the finished light pictures for the page: uvx --with numpy --with pillow python tools/bake/ship.py BAKE_DIR public/bake"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image

src, out = map(Path, sys.argv[1:3])
out.mkdir(parents=True, exist_ok=True)
light = json.loads((src / "out/light.json").read_text())
house = json.loads((src / "house.json").read_text())
info = {**house, "planes": len(light["mix"]), **light, **json.loads((src / "out/grid.json").read_text())}


def save(name, a, quality):
    Image.fromarray(a).convert("RGB").save(out / f"{name}.webp", quality=quality, method=6)
    print(name, a.shape, (out / f"{name}.webp").stat().st_size // 1024, "KB")


for m in range(info["planes"]):
    save(f"light_{m}", np.load(src / f"out/plane_{m}.npy"), 86)
save("volume", np.load(src / "out/vsky.npy"), 90)
save("glow", np.load(src / "out/vlamps.npy"), 88)
(out / "light.json").write_text(json.dumps(info, separators=(",", ":")))
