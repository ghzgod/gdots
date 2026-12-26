"""Renders the leaf cards the trees are built from: blender -b -P leaves.py -- OUT_DIR
Six leafy twigs, seen flat, stem at the bottom: spruce, oak, elm, magnolia, birch, stone fruit.
Each picture: red = shade, green and blue = which way the leaf leans, alpha = leaf or gap."""
import math, os, sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

OUT = sys.argv[sys.argv.index("--") + 1]
os.makedirs(OUT, exist_ok=True)
S = 1024
rng = np.random.default_rng(8)
U = lambda a, b: float(rng.uniform(a, b))


def reset():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)


def add(name, verts, faces, shade):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    a = me.attributes.new("tone", "FLOAT", "POINT")
    a.data.foreach_set("value", shade)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    me.materials.append(MAT)


def outline(kind, t):
    """Half width of a blade at t from stalk to tip."""
    if kind == "oak":
        return (0.17 + 0.17 * math.sin(math.pi * min(1, t * 1.02)) ** 0.8) * (1 + 0.42 * math.cos(t * 6.283 * 3.6)) * (1 - t**7) * min(1, t * 7)
    if kind == "narrow":
        return 0.13 * math.sin(math.pi * t**0.8) ** 0.8
    if kind == "big":
        return 0.21 * math.sin(math.pi * t**0.95) ** 0.7
    if kind == "birch":
        return 0.33 * math.sin(math.pi * t**0.55) ** 1.1
    return 0.25 * math.sin(math.pi * t**0.8) ** 0.85


class Twig:
    def __init__(self):
        self.v, self.f, self.t = [], [], []

    def blade(self, at, heading, length, kind, roll, pitch, tone):
        n = 14 if kind == "oak" else 9
        m = Matrix.Translation(at) @ Matrix.Rotation(heading, 4, "Z") @ Matrix.Rotation(pitch, 4, "X") @ Matrix.Rotation(roll, 4, "Y")
        curl, fold, base = U(-0.5, 0.15), U(0.1, 0.5), len(self.v)
        for i in range(n + 1):
            t = i / n
            w = outline(kind, t) * length
            z = curl * t * t * length * 0.5
            for s in (-1, -0.5, 0, 0.5, 1):
                self.v.append(m @ Vector((s * w, t * length, z + abs(s) * w * fold)))
                self.t.append(tone * (1.13 if s == 0 else 1.0) * (0.96 + 0.08 * math.cos(t * 40 + abs(s) * 5)))
        for i in range(n):
            for k in range(4):
                a = base + i * 5 + k
                self.f.append((a, a + 1, a + 6, a + 5))

    def stem(self, a, b, r0, r1, tone=0.42):
        d = (b - a).normalized()
        x = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))).normalized()
        y = d.cross(x)
        base = len(self.v)
        for p, r in ((a, r0), (b, r1)):
            for k in range(6):
                c = k / 6 * 2 * math.pi
                self.v.append(p + x * math.cos(c) * r + y * math.sin(c) * r)
                self.t.append(tone)
        for k in range(6):
            self.f.append((base + k, base + (k + 1) % 6, base + 6 + (k + 1) % 6, base + 6 + k))

    def bough(self, a, heading, length, depth, leaf, size, gap, r):
        """A twig that bends a little, with leaves alternating along it and side twigs."""
        p, h, step, side, arm = Vector(a), heading, gap, 1, 1 if U(0, 1) < 0.5 else -1
        n = max(2, int(length / step))
        for i in range(n):
            t = i / n
            h += U(-0.13, 0.13) - 0.25 * (h - heading)
            q = p + Vector((-math.sin(h), math.cos(h), U(-0.25, 0.2))) * step
            self.stem(p, q, r * (1 - 0.7 * t), r * (1 - 0.7 * (t + 1 / n)))
            side = -side
            if depth and 0.03 < t < 0.9:
                arm = -arm
                self.bough(q, h + arm * U(0.65, 1.05), length * (0.56 - 0.36 * t) * U(0.85, 1.15), depth - 1, leaf, size, gap, r * 0.6)
            if t > 0.05 or not depth:
                for s in ([side] if leaf != "small" else [side, -side]):
                    self.blade(q, h + s * U(0.55, 1.25), size * U(0.72, 1.15), leaf, U(-0.8, 0.8), U(-0.7, 0.5), U(0.62, 1.0))
            p = q
        for s in (-0.5, 0, 0.5):
            self.blade(p, h + s + U(-0.15, 0.15), size * U(0.8, 1.05), leaf, U(-0.5, 0.5), U(-0.5, 0.3), U(0.75, 1.05))

    def needles(self, a, b, length, tone):
        d = (b - a)
        n = int(d.length / 0.0042)
        for i in range(n):
            t = i / n
            p = a + d * t
            for _ in range(2):
                c = U(0, 2 * math.pi)
                axis = d.normalized()
                x = axis.cross(Vector((0, 0, 1))).normalized()
                out = (x * math.cos(c) + axis.cross(x) * math.sin(c)) * 0.85 + axis * U(0.5, 0.9)
                e = p + out.normalized() * length * U(0.75, 1.1) * (1 - 0.35 * t)
                w = Vector((-(e - p).y, (e - p).x, 0)).normalized() * 0.0028
                k = len(self.v)
                self.v += [p - w, p + w, e]
                self.t += [tone * U(0.55, 0.8)] * 2 + [tone * U(0.85, 1.15)]
                self.f.append((k, k + 1, k + 2))


def twig(i):
    t, o = Twig(), Vector((0, -0.49, 0))
    if i == 0:
        t.stem(o, Vector((0, 0.44, 0)), 0.007, 0.003)
        t.needles(o, Vector((0, 0.47, 0)), 0.06, 0.95)
        for k in range(11):
            y, l = -0.42 + k * 0.079, 0.42 - k * 0.032
            for s in (-1, 1):
                a, b = Vector((0, y, 0)), Vector((s * l * 0.86, y + l * 0.55 + U(-0.02, 0.02), U(-0.08, 0.02)))
                t.stem(a, b, 0.004, 0.0015)
                t.needles(a, b, 0.05, U(0.75, 1.0))
                for q in (0.45, 0.7):
                    c = a.lerp(b, q)
                    for r in (-1, 1):
                        e = c + (b - a).normalized() @ Matrix.Rotation(r * 0.7, 3, "Z") * (l * (0.42 - 0.3 * (q - 0.45)))
                        t.needles(c, e, 0.04, U(0.75, 1.0))
    elif i == 1:
        t.bough(o, 0, 0.76, 2, "oak", 0.125, 0.075, 0.007)
    elif i == 2:
        t.bough(o, 0, 0.84, 2, "small", 0.085, 0.07, 0.006)
    elif i == 3:
        t.bough(o, 0, 0.74, 1, "big", 0.21, 0.072, 0.01)
    elif i == 4:
        t.bough(o, 0, 0.84, 2, "birch", 0.08, 0.07, 0.005)
    else:
        t.bough(o, 0, 0.78, 2, "narrow", 0.15, 0.075, 0.006)
    add("twig", t.v, t.f, t.t)


bpy.context.scene.render.engine = "CYCLES"
MAT = bpy.data.materials.new("leaf")
MAT.use_nodes = True
nt = MAT.node_tree
nt.nodes.clear()
at, em, df, ng, sep, out = (nt.nodes.new(n) for n in ("ShaderNodeAttribute", "ShaderNodeEmission", "ShaderNodeBsdfDiffuse", "ShaderNodeNewGeometry", "ShaderNodeVectorMath", "ShaderNodeOutputMaterial"))
at.attribute_name = "tone"
nt.links.new(at.outputs["Fac"], df.inputs[0])
sep.operation = "MULTIPLY_ADD"
sep.inputs[1].default_value = sep.inputs[2].default_value = (0.5, 0.5, 0.5)
nt.links.new(ng.outputs["Normal"], sep.inputs[0])
nt.links.new(sep.outputs[0], em.inputs[0])
sc = bpy.context.scene
p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "CUDA"
p.get_devices()
for d in p.devices:
    d.use = d.type == "CUDA"
sc.cycles.device = "GPU"
sc.render.film_transparent = True
sc.render.resolution_x = sc.render.resolution_y = S
sc.render.resolution_percentage = 100
sc.view_settings.view_transform = "Raw"
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.world = w = bpy.data.worlds.new("w")
w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value, bg.inputs[1].default_value = (1, 1, 1, 1), 1
for i in range(6):
    reset()
    twig(i)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale, cam.location = "ORTHO", 1.09, (0, 0.045, 3)
    sc.collection.objects.link(cam)
    sc.camera = cam
    for name, shader, spp in (("shade", df, 96), ("lean", em, 16)):
        nt.links.new(shader.outputs[0], out.inputs[0])
        sc.cycles.samples, sc.cycles.use_denoising = spp, False
        sc.render.filepath = f"{OUT}/{name}_{i}.png"
        bpy.ops.render.render(write_still=True)
    print("twig", i, len(bpy.data.objects["twig"].data.polygons), "faces", flush=True)
