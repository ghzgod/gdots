"""Turns raw light pictures into the few gray planes the page loads.
blender -b -P pack.py -- DIR clean        fill the gaps inside each patch, then remove the grain
blender -b -P pack.py -- DIR planes M     every light as a mix of M planes; writes out/plane_N.npy and out/light.json
blender -b -P pack.py -- DIR grid         the 3D grid around the house"""
import glob, json, os, sys, time
import numpy as np

D, job, *rest = sys.argv[sys.argv.index("--") + 1 :]
T = time.time()
say = lambda *a: print(f"[{time.time() - T:5.0f}s]", *a, flush=True)
meta = json.load(open(D + "/meta.json"))
N = meta["size"]
rects = np.fromfile(D + "/rects.bin", np.float32).reshape(-1, 7)
os.makedirs(D + "/clean", exist_ok=True)
os.makedirs(D + "/out", exist_ok=True)


def patches():
    chart = np.full((N, N), -1, np.int32)
    for i, (x, y, w, h) in enumerate(rects[:, :4].astype(int)):
        chart[y : y + h, x : x + w] = i
    return chart


def filler(have, chart):
    """For every empty texel the nearest lit one in its own patch."""
    src = np.where(have, np.arange(N * N).reshape(N, N), -1)
    for _ in range(700):
        todo = np.flatnonzero((src < 0).ravel() & (chart >= 0).ravel())
        if not len(todo):
            break
        new = np.full(len(todo), -1)
        y, x = todo // N, todo % N
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            yy, xx = np.clip(y + dy, 0, N - 1), np.clip(x + dx, 0, N - 1)
            ok = (new < 0) & (chart[yy, xx] == chart[y, x]) & (src[yy, xx] >= 0)
            new[ok] = src[yy, xx][ok]
        if (new < 0).all():
            break
        src.ravel()[todo] = new
    return src


def clean():
    import bpy
    chart = patches()
    sc = bpy.context.scene
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    sc.camera = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(sc.camera)
    sc.render.resolution_percentage = 100
    sc.render.resolution_x = sc.render.resolution_y = N
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "32"
    sc.view_settings.view_transform = "Raw"
    sc.render.use_compositing = True
    t = bpy.data.node_groups.new("clean", "CompositorNodeTree")
    sc.compositing_node_group = t
    t.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    dn, out = t.nodes.new("CompositorNodeDenoise"), t.nodes.new("NodeGroupOutput")

    def picture(name, a):
        im = bpy.data.images.new(name, N, N, float_buffer=True, alpha=True)
        im.colorspace_settings.name = "Non-Color"
        px = np.ones((N, N, 4), np.float32)
        px[..., :3] = a
        im.pixels.foreach_set(px.ravel())
        im.update()
        return im

    # each patch gets its own flat color and direction, so the cleaner never smears one into the next
    rng = np.random.default_rng(1)
    tone = np.vstack([rng.uniform(0.15, 0.95, (len(rects), 3)), np.zeros((1, 3))])[chart]
    face = np.vstack([rects[:, 4:7], np.zeros((1, 3))])[chart]
    nodes = {k: t.nodes.new("CompositorNodeImage") for k in ("Image", "Albedo", "Normal")}
    nodes["Albedo"].image, nodes["Normal"].image = picture("tone", tone), picture("face", face)
    for s in dn.inputs:
        if s.name in nodes:
            t.links.new(nodes[s.name].outputs[0], s)
        if s.name == "HDR":
            s.default_value = True
        if s.name == "Quality":
            s.default_value = "High"
    t.links.new(dn.outputs[0], out.inputs[0])
    src = None
    small = (rects[:, 2] * rects[:, 3] < 60)
    files = sorted(glob.glob(D + "/raw/*.npy"))
    turn = len(files) * int(rest[0] if rest else 0) // 3  # up to three at once, each from its own place in the list
    for f in files[turn:] + files[:turn]:
        name = os.path.basename(f)
        if name[0] == "v" or os.path.exists(D + "/clean/" + name):
            continue
        a = np.load(f).astype(np.float32)
        if src is None:
            src = filler(a[..., 3] > 0.5, chart)
            say("patches with no lit texel:", len(np.setdiff1d(np.arange(len(rects)), chart[src >= 0])), "of", len(rects))
        full = np.where((src >= 0)[..., None], a[..., :3].reshape(-1, 3)[np.maximum(src, 0)], 0)
        gain = 1 / max(float(np.percentile(full[src >= 0], 99)), 1e-5)
        im = picture("src", full * gain)
        nodes["Image"].image = im
        sc.render.filepath = f"{D}/clean/tmp_{rest[0] if rest else 0}.exr"
        bpy.ops.render.render(write_still=True)
        r = bpy.data.images.load(sc.render.filepath, check_existing=False)
        r.colorspace_settings.name = "Non-Color"
        buf = np.empty(N * N * 4, np.float32)
        r.pixels.foreach_get(buf)
        b = np.maximum(buf.reshape(N, N, 4)[..., :3] / gain, 0)
        # specks too small to clean: one even tone each
        lit = src >= 0
        ids = chart[lit]
        n = np.maximum(np.bincount(ids, minlength=len(rects)), 1)
        flat = np.stack([np.bincount(ids, full[lit][:, k], len(rects)) / n for k in range(3)], 1)
        tiny = lit & small[chart]
        b[tiny] = b[tiny] * 0.4 + flat[chart[tiny]] * 0.6
        b[~lit] = 0
        np.save(D + "/clean/" + name, b.astype(np.float16))
        say(name, "mean", round(float(full.mean()), 5), "->", round(float(b.mean()), 5))
        bpy.data.images.remove(im), bpy.data.images.remove(r)


def planes(M):
    chart = patches()
    keep = np.flatnonzero(chart.ravel() >= 0)
    names = [f"sky{i}" for i in range(5)] + [f"sun{i:02d}" for i in range(39)] + ["lamps"]
    # how strongly each light counts when the planes are chosen
    power = {"sky": 1.0, "sun": 7.0, "lam": 2.5}
    X = np.empty((len(keep), len(names) * 3), np.float32)
    for i, n in enumerate(names):
        X[:, i * 3 : i * 3 + 3] = np.load(f"{D}/clean/{n}.npy").astype(np.float32).reshape(-1, 3)[keep] * power[n[:3]]
    say("loaded", X.shape)
    rng = np.random.default_rng(3)
    # errors matter by eye, so dim texels weigh more
    weight = 1 / (0.04 + X.mean(1, keepdims=True))
    pick = rng.choice(len(X), min(60000, len(X)), replace=False)
    S = X[pick] * weight[pick]
    W = S[rng.choice(len(S), M, replace=False)] + 1e-4
    for i in range(1, M):  # spread the starting mixes
        d = np.min([((S - (S @ w)[:, None] / (w @ w) * w) ** 2).sum(1) for w in W[:i]], 0)
        W[i] = S[np.argmax(d * rng.random(len(d)) ** 0.2)] + 1e-4
    C = np.maximum(S @ np.linalg.pinv(W), 1e-3)
    for k in range(900):
        C *= (S @ W.T) / (C @ (W @ W.T) + 1e-9)
        W *= (C.T @ S) / ((C.T @ C) @ W + 1e-9)
    say("mixes found, leftover", round(float(np.sqrt(((S - C @ W) ** 2).sum() / (S**2).sum())), 4))
    out = np.empty((len(X), M), np.float32)
    G = W @ W.T
    for a in range(0, len(X), 200000):
        x = X[a : a + 200000]
        c = np.maximum(x @ np.linalg.pinv(W), 1e-4)
        b = x @ W.T
        for k in range(150):
            c *= b / (c @ G + 1e-9)
        out[a : a + 200000] = c
    top = np.percentile(out, 99.95, axis=0)
    code = np.round(np.sqrt(np.clip(out / top, 0, 1)) * 255).astype(np.uint8)
    W *= top[:, None]
    back = (code / 255.0) ** 2 @ W
    for i, n in enumerate(names):
        W[:, i * 3 : i * 3 + 3] /= power[n[:3]]
    for label, cols in (("sky", range(5)), ("sun high", range(5 + 26, 5 + 39)), ("sun low", range(5, 5 + 18)), ("lamps", [44])):
        a = sum(X[:, c * 3 : c * 3 + 3] for c in cols)
        b = sum(back[:, c * 3 : c * 3 + 3] for c in cols)
        e = np.abs(np.sqrt(a) - np.sqrt(b))
        say(label, "average error", round(float(e.mean() / np.sqrt(a).mean()), 4), "worst 1%", round(float(np.percentile(e, 99) / np.sqrt(a).mean()), 4))
    for m in range(M):
        g = np.zeros(N * N, np.uint8)
        g[keep] = code[:, m]
        np.save(f"{D}/out/plane_{m}.npy", g.reshape(N, N))
    json.dump({"mix": [[round(float(v), 6) for v in w] for w in W], "suns": json.load(open(D + "/grid.json"))["suns"], "open": [round(v, 5) for v in open_share()]}, open(D + "/out/light.json", "w"))
    say("planes written")


def open_share():
    """What each part of the sky gives a level surface in the open, over pi."""
    el, az = np.meshgrid((np.arange(400) + 0.5) / 400 * np.pi / 2, (np.arange(800) + 0.5) / 800 * 2 * np.pi)
    s = np.clip((np.sin(el) - 0.3) / 0.5, 0, 1)
    top = s * s * (3 - 2 * s)
    w = np.sin(el) * np.cos(el) * (np.pi / 800) * (2 * np.pi / 800) / np.pi
    sides = [np.cos(az), np.sin(az), -np.cos(az), -np.sin(az)]
    return [float((top * w).sum())] + [float(((1 - top) * np.maximum(c, 0) ** 2 * w).sum()) for c in sides]


def grid():
    g = json.load(open(D + "/grid.json"))
    nx, ny, nz = g["dim"]
    info = {}

    def slices(c, across=8):
        d, h, w = c.shape
        return c.reshape(d // across, across, h, w).transpose(0, 2, 1, 3).reshape(d // across * h, across * w)

    for name in ("vsky", "vlamps"):
        a = np.load(f"{D}/raw/{name}.npy").astype(np.float32)
        side = np.zeros((6, nz, ny, nx, 3), np.float32)
        for axis, i, sign, x, y, w, h in g["places"]:
            p = a[y : y + h, x : x + w, :3]
            k = axis * 2 + (sign < 0)
            if axis == 2:
                side[k, i] = p
            elif axis == 0:
                side[k, :, :, i] = p
            else:
                side[k, :, i, :] = p
        lum = side.mean((0, 4))
        # cells inside walls read black: borrow from open neighbors
        good = lum > (0.012 if name == "vsky" else -1)
        for _ in range(6):
            tot, cnt = np.zeros_like(side), np.zeros_like(lum)
            for ax in (0, 1, 2):
                for s in (1, -1):
                    gg = np.roll(good, s, ax)
                    edge = [slice(None)] * 3
                    edge[ax] = 0 if s == 1 else -1
                    gg[tuple(edge)] = False
                    tot += np.roll(side, s, ax + 1) * gg[None, ..., None]
                    cnt += gg
            new = ~good & (cnt > 0)
            side[:, new] = (tot / np.maximum(cnt, 1)[None, ..., None])[:, new]
            good |= new
        if name == "vsky":
            v = side.mean(4)
            each = [v.mean(0)] + [(v[k * 2] - v[k * 2 + 1]) / 2 / 1.6 + 0.50196 for k in range(3)]
            sheet = np.concatenate([slices(c) for c in each])
            info["grid"] = {"low": g["low"], "cell": g["cell"], "dim": g["dim"], "across": 8}
        else:
            v = side.mean(0).reshape(nz // 2, 2, ny // 2, 2, nx // 2, 2, 3).mean((1, 3, 5))
            top = float(np.percentile(v, 99.9))
            sheet = np.sqrt(np.minimum(v / top, 1))
            sheet = np.stack([slices(sheet[..., k], 4) for k in range(3)], 2)
            info["glow"] = {"dim": [nx // 2, ny // 2, nz // 2], "across": 4, "top": round(top, 5)}
        np.save(f"{D}/out/{name}.npy", np.round(np.clip(sheet, 0, 1) * 255).astype(np.uint8))
        say(name, "means by side", np.round(side.mean((1, 2, 3, 4)), 4), "open", round(float(good.mean()), 3))
    json.dump(info, open(D + "/out/grid.json", "w"))


clean() if job == "clean" else planes(int(rest[0])) if job == "planes" else grid()
say("done")
