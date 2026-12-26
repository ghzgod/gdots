"""Path-traces the house light. blender -b -P bake.py -- DIR dark | build | NAME...
dark measures how much open air each face sees (seen.json); build saves scene.blend; every other name bakes that light alone:
sky0..sky4 (overhead, east, north, west, south), sunNN (light bounced from one sun position), lamps, vsky, vlamps (3D grid)."""
import json, math, os, sys, time
import bpy
import numpy as np
from mathutils import Vector

D, *jobs = sys.argv[sys.argv.index("--") + 1 :]
T = time.time()
say = lambda *a: print(f"[{time.time() - T:5.0f}s]", *a, flush=True)
load = lambda n, w, t=np.float32: np.fromfile(f"{D}/{n}.bin", t).reshape((-1, w) if w > 1 else -1)
meta = json.load(open(D + "/meta.json"))
SIZE = meta["size"]
# 3D grid around the house: first corner, cell, counts
LOW, CELL, DIM = (-18.0, -8.0, 0.0), 0.25, (208, 176, 32)
# sun positions: height and compass offset from south, in degrees
SUNS = [(e, a) for e, az in ((4, range(-120, 121, 30)), (15, range(-120, 121, 30)), (30, range(-105, 106, 30)), (47, range(-90, 91, 30)), (64, range(-80, 81, 40)), (76, (0,))) for a in az]


def sun_dir(i):
    e, a = map(math.radians, SUNS[i])
    return Vector((-math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))


def mesh(name, pos, rgb=None, uv=None):
    n = len(pos)
    me = bpy.data.meshes.new(name)
    me.vertices.add(n)
    me.vertices.foreach_set("co", pos.ravel())
    me.loops.add(n)
    me.loops.foreach_set("vertex_index", np.arange(n, dtype=np.int32))
    me.polygons.add(n // 3)
    me.polygons.foreach_set("loop_start", np.arange(0, n, 3, dtype=np.int32))
    if rgb is not None:
        a = me.attributes.new("Col", "FLOAT_COLOR", "POINT")
        a.data.foreach_set("color", np.hstack([rgb, np.ones((n, 1), np.float32)]).ravel())
    if uv is not None:
        me.uv_layers.new(name="Light").data.foreach_set("uv", uv.ravel())
    me.update()
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def matte(name, ground=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out, d = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeBsdfDiffuse")
    if ground:
        t, g, v = nt.nodes.new("ShaderNodeTexImage"), nt.nodes.new("ShaderNodeNewGeometry"), nt.nodes.new("ShaderNodeVectorMath")
        v.operation = "MULTIPLY_ADD"
        v.inputs[1].default_value, v.inputs[2].default_value = (1 / 128, 1 / 128, 0), (0.5, 0.5, 0)
        t.image, t.extension = ground, "EXTEND"
        nt.links.new(g.outputs["Position"], v.inputs[0])
        nt.links.new(v.outputs[0], t.inputs[0])
        nt.links.new(t.outputs[0], d.inputs[0])
    else:
        c = nt.nodes.new("ShaderNodeAttribute")
        c.attribute_name = "Col"
        nt.links.new(c.outputs["Color"], d.inputs[0])
    nt.links.new(d.outputs[0], out.inputs[0])
    return m


def grid():
    """The 3D grid as flat slices: one texel per cell and direction. Returns corners, uv, image size and slice places."""
    nx, ny, nz = DIM
    pos, uv, places, W = [], [], [], 2816
    x = y = row = 0
    for axis, w, h, count in ((2, nx, ny, nz), (0, ny, nz, nx), (1, nx, nz, ny)):
        for i in range(count):
            for sign in (1, -1):
                if x + w > W:
                    x, y, row = 0, y + row, 0
                row = max(row, h)
                places.append((axis, i, sign, x, y, w, h))
                x += w
        x, y, row = 0, y + row, 0
    H = y
    for axis, i, sign, x, y, w, h in places:
        a, b = [k for k in range(3) if k != axis]
        c = np.zeros((4, 3), np.float32)
        for k, (s, t) in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
            c[k, a], c[k, b], c[k, axis] = LOW[a] + s * w * CELL, LOW[b] + t * h * CELL, LOW[axis] + (i + 0.5) * CELL
        q = np.array([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], np.float32) / (W, H)
        n = np.cross(c[1] - c[0], c[2] - c[0])[axis]
        o = (0, 1, 2, 0, 2, 3) if n * sign > 0 else (0, 2, 1, 0, 3, 2)
        pos.append(c[list(o)])
        uv.append(q[list(o)])
    return np.concatenate(pos), np.concatenate(uv).astype(np.float32), (W, H), places


def dark():
    """How much of the open air each face sees, on average and at its best point: sealed rooms and gaps come out near 0."""
    from mathutils.bvhtree import BVHTree
    pos, face = load("pos", 3).astype(np.float64), load("face", 1, np.uint32)
    tree = BVHTree.FromPolygons(pos.tolist(), np.arange(len(pos)).reshape(-1, 3).tolist())
    say("tree")
    rng = np.random.default_rng(4)
    tri, tf = pos.reshape(-1, 3, 3), face[::3]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    area = np.linalg.norm(n, axis=1)
    n /= np.maximum(area, 1e-12)[:, None]
    uvw = load("uv", 2)[::3, 0]
    order = np.argsort(tf, kind="stable")
    starts = np.flatnonzero(np.r_[True, np.diff(tf[order]) > 0, True])
    seen = {}
    for a, b in zip(starts[:-1], starts[1:]):
        ids = order[a:b]
        if uvw[ids[0]] < 0:
            continue
        k = min(160, max(16, int(area[ids].sum() * 12)))
        got = []
        for t in rng.choice(ids, k, p=area[ids] / area[ids].sum() if area[ids].sum() > 0 else None):
            r = np.sort(rng.random(2))
            p = Vector(tri[t].T @ np.array([r[0], r[1] - r[0], 1 - r[1]]) + n[t] * 0.004)
            out = 0
            for d in rng.normal(size=(24, 3)):
                d = d / np.linalg.norm(d)
                d = d if d @ n[t] > 0 else -d
                if p.z < 0 or (d[2] < 0 and p.z / -d[2] < 0.4):
                    continue
                out += tree.ray_cast(p, Vector(d), 12)[0] is None
            got.append(out / 24)
        seen[int(tf[ids[0]])] = [round(float(np.mean(got)), 4), round(float(np.max(got)), 3)]
    json.dump(seen, open(D + "/seen.json", "w"))
    say(len(seen), "faces measured")


def build():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    m = matte("paint")
    bpy.data.materials["paint"].use_fake_user = True
    main = mesh("main", load("pos", 3), load("rgb", 3), load("uv", 2))
    for ob in (main, mesh("rest", load("rest_pos", 3), load("rest_rgb", 3)), mesh("trees", load("tree_pos", 3), load("tree_rgb", 3))):
        ob.data.materials.append(m)
    g = load("ground", 3).reshape(1024, 1024, 3)
    im = bpy.data.images.new("ground", 1024, 1024, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(np.dstack([g, np.ones((1024, 1024, 1), np.float32)]).astype(np.float32).ravel())
    im.pack()
    R = 400.0
    q = np.array([[-R, -R, 0], [R, -R, 0], [R, R, 0], [-R, -R, 0], [R, R, 0], [-R, R, 0]], np.float32)
    mesh("ground", q).data.materials.append(matte("ground", im))
    p, uv, wh, places = grid()
    v = mesh("grid", p, np.full((len(p), 3), 0.5, np.float32), uv)
    v.data.materials.append(matte("gridm"))
    for k in ("visible_camera", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_shadow", "visible_volume_scatter"):
        setattr(v, k, False)
    json.dump({"size": wh, "places": places, "low": LOW, "cell": CELL, "dim": DIM, "suns": SUNS}, open(D + "/grid.json", "w"))
    bpy.ops.wm.save_as_mainfile(filepath=D + "/scene.blend", compress=False)
    say("built", {o.name: len(o.data.polygons) for o in bpy.data.objects})


def sky(k):
    """One fifth of the sky at brightness 1; the five add up to an even sky."""
    W, H = 512, 256
    az = -(np.arange(W) + 0.5 - W / 2) / W * 2 * math.pi
    el = (np.arange(H) + 0.5) / H * math.pi - math.pi / 2
    z = np.sin(el)[:, None] * np.ones((1, W))
    s = np.clip((z - 0.3) / 0.5, 0, 1)
    top = s * s * (3 - 2 * s)
    c = [np.cos(az), np.sin(az), -np.cos(az), -np.sin(az)]
    v = np.ones((H, W)) if k < 0 else top if k == 0 else (1 - top) * np.maximum(c[k - 1], 0)[None] ** 2
    v = np.where(z > 0, v, 0).astype(np.float32)
    im = bpy.data.images.new("sky", W, H, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(np.dstack([v, v, v, np.ones_like(v)]).ravel())
    im.update()
    return im


def bake(name):
    bpy.ops.wm.open_mainfile(filepath=D + "/scene.blend")
    sc = bpy.context.scene
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "CUDA"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "CUDA"
    vol = name[0] == "v"
    light = name[1:] if vol else name
    sc.render.engine, sc.cycles.device = "CYCLES", "GPU"
    sc.cycles.samples = int(os.environ.get("SPP") or (256 if vol else 512))
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.max_bounces = sc.cycles.diffuse_bounces = 6
    sc.cycles.sample_clamp_indirect = 8 if light == "lamps" else 3
    sc.world = w = bpy.data.worlds.new("w")
    w.use_nodes = True
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    bg.inputs["Strength"].default_value = 0
    passes = {"DIRECT", "INDIRECT"}
    if light.startswith("sky"):
        t = nt.nodes.new("ShaderNodeTexEnvironment")
        t.image = sky(int(light[3:]) if light[3:] else -1)
        nt.links.new(t.outputs[0], bg.inputs[0])
        bg.inputs["Strength"].default_value = 1
        w.cycles.sampling_method = "MANUAL"
        w.cycles.sample_map_resolution = 512
    elif light.startswith("sun"):
        L = bpy.data.lights.new("sun", "SUN")
        L.energy, L.angle = 1.0, math.radians(4)
        o = bpy.data.objects.new("sun", L)
        o.rotation_euler = sun_dir(int(light[3:])).to_track_quat("Z", "Y").to_euler()
        sc.collection.objects.link(o)
        passes = {"INDIRECT"}
    else:
        for l in meta["lamps"]:
            size = max(l["half"])
            flat = l["half"][2] < 0.02
            L = bpy.data.lights.new("lamp", "POINT")
            L.energy, L.color, L.shadow_soft_size = (9 if flat else 14), (1.0, 0.66, 0.36), max(0.04, min(size, 0.17))
            o = bpy.data.objects.new("lamp", L)
            o.location = Vector(l["at"]) - Vector((0, 0, 0.09 if flat else 0))
            if flat:
                L.shadow_soft_size = 0.05
            sc.collection.objects.link(o)
        # the glass itself must not trap its own light
        me = bpy.data.objects["main"].data
        kind = load("kind", 1)
        co = load("pos", 3).copy()
        for l in meta["lamps"]:
            r = np.array(l["half"]) + 0.012
            near = (np.abs(co - np.array(l["at"])) < r).all(1)
            tri = near.reshape(-1, 3).all(1).repeat(3) & (kind == 24)
            co[tri] = (0, 0, -9)
        me.vertices.foreach_set("co", co.ravel())
        me.update()
        rp = load("rest_pos", 3).copy()
        for l in meta["lamps"]:
            near = (np.abs(rp - np.array(l["at"])) < np.array(l["half"]) + 0.004).all(1).reshape(-1, 3).all(1).repeat(3)
            rp[near] = (0, 0, -9)
        bpy.data.objects["rest"].data.vertices.foreach_set("co", rp.ravel())
        bpy.data.objects["rest"].data.update()
    ob = bpy.data.objects["grid" if vol else "main"]
    W, H = json.load(open(D + "/grid.json"))["size"] if vol else (SIZE, SIZE)
    im = bpy.data.images.new("bake", W, H, float_buffer=True, alpha=True)
    im.colorspace_settings.name = "Non-Color"
    im.generated_color = (0, 0, 0, 0)
    for s in ob.material_slots:
        n = s.material.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = im
        s.material.node_tree.nodes.active = n
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    say("start", name)
    bpy.ops.object.bake(type="DIFFUSE", pass_filter=passes, use_clear=True, margin=0)
    a = np.empty(W * H * 4, np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(H, W, 4)
    np.save(f"{D}/raw/{name}.npy", a.astype(np.float16))
    c = a[..., 3] > 0.5
    say(name, "covered", round(float(c.mean()), 3), "mean", np.round(a[c][:, :3].mean(0), 4), "99%", np.round(np.percentile(a[c][:, :3], 99, axis=0), 3))


os.makedirs(D + "/raw", exist_ok=True)
for j in jobs:
    if j == "suns":
        jobs += [f"sun{i:02d}" for i in range(len(SUNS))]
        continue
    dark() if j == "dark" else build() if j == "build" else bake(j)
say("done")
