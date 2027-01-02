"""
The 3D models of the games (docs/game.md), built by Blender from this script, so
that every model can be changed as code. «jailoo» is what both games use,
«otara» is what only the second one needs:

    python3 -m venv /tmp/bl && /tmp/bl/bin/pip install bpy
    /tmp/bl/bin/python scripts/game/models.py jailoo src/assets/game/jailoo.glb
    /tmp/bl/bin/python scripts/game/models.py otara src/assets/game/otara.glb

One file, no textures: a colour is a material. Blender's +Y is «forward» (−Z in
the game), Z is up, a unit is a metre. Each top-level object is one model; the
rider («Rider») is a skinned mesh with the actions gallop, jump, duck, idle, fall.
"""

import math
import random
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector, noise

SET, OUT = sys.argv[-2:]
rnd = random.Random(7)
X = Vector((1, 0, 0))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

# ---------------------------------------------------------------- helpers

COLORS = {
    "coat": "9a5530",
    "coat_dark": "7c4226",
    "sock": "f0e6da",
    "mane": "2c1b17",
    "hoof": "2f2523",
    "eye": "17110f",
    "fleece": "f6dcbf",
    "skin": "fbe9dc",
    "blush": "ee9c8c",
    "horn": "1f6f73",
    "horn_tip": "b07a45",
    "pack": "12565c",
    "pack_light": "1f7b80",
    "roll": "e5942f",
    "strap": "4a3a33",
    "felt_red": "b8322b",
    "felt_cream": "f2e6cf",
    "felt": "f4eee0",
    "wood": "8d5f3c",
    "wood_dark": "5f3f29",
    "wood_cut": "d9ad74",
    "spruce": "2c5f4a",
    "spruce_light": "3b7a5a",
    "leaf": "7fae4e",
    "trunk": "5b4130",
    "rock": "8b8f92",
    "rock_light": "a9adad",
    "rock_dark": "6d7276",
    "snow": "fbfdff",
    "hill": "6f8f6a",
    "hill_far": "7d93a6",
    "grass": "7fb24f",
    "hay": "e3b94e",
    "hay_dark": "c6983a",
    "gold": "f6b92c",
    "gold_dark": "d08a17",
    "white": "ffffff",
    "cloud": "ffffff",
    "poppy": "e2412f",
    "yellow": "f7cf3f",
    "violet": "8a6fc4",
    "milk": "fdf8ee",
    "bowl": "a8532b",
    "eagle": "5a3c28",
    "eagle_light": "c8a06a",
    "beak": "f0b53a",
    "wool_dark": "5d4a40",
    "face": "e0a67c",
    "chapan": "ffffff",
    "chapan_trim": "f2c14e",
    "belt": "7a2f23",
    "boot": "33241f",
    "kalpak": "fbf7ee",
    "kalpak_trim": "1c1a1a",
    "elechek": "ffffff",
    "elechek_band": "d9483b",
    "braid": "1d1412",
    "braid_long": "1d1412",
    "beard": "ece7df",
    "wolf": "7f858c",
    "wolf_dark": "4f555c",
    "wolf_light": "c9c6bf",
    "wolf_eye": "ffc12e",
    "dog": "2a2523",
    "dog_light": "f1e9dd",
    "paint": "ffffff",
}


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    h = COLORS[name]
    rgb = [lin(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4)]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    gold = name.startswith("gold")
    b.inputs["Roughness"].default_value = 0.35 if gold else 0.9
    b.inputs["Metallic"].default_value = 0.15 if gold else 0
    return m


def active(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    return o


def bake(o):
    """Location, rotation and scale go into the mesh."""
    o.data.transform(o.matrix_basis)
    o.matrix_basis = Matrix.Identity(4)
    return o


def paint(o, name, smooth=False):
    o.data.materials.clear()
    o.data.materials.append(mat(name))
    for p in o.data.polygons:
        p.use_smooth = smooth
        p.material_index = 0
    return o


def last():
    return bpy.context.view_layer.objects.active


def ball(name, at, r, detail=2, smooth=True, rot=(0, 0, 0)):
    """r: a number or the three half-axes."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=1)
    o = last()
    o.scale = r if hasattr(r, "__len__") else (r, r, r)
    o.location, o.rotation_euler = at, rot
    bpy.context.view_layer.update()
    return paint(bake(o), name, smooth)


def tube(name, a, b, r1, r2=None, sides=10, smooth=True):
    """A cone or a cylinder from a to b."""
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cone_add(
        vertices=sides, radius1=r1, radius2=r1 if r2 is None else r2, depth=(b - a).length
    )
    o = last()
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(b - a)
    o.location = (a + b) / 2
    bpy.context.view_layer.update()
    return paint(bake(o), name, smooth)


def box(name, at, size, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = last()
    o.scale = size
    bpy.context.view_layer.update()
    bake(o)
    if bevel:
        m = o.modifiers.new("b", "BEVEL")
        m.width, m.segments = bevel, 2
        bpy.ops.object.modifier_apply(modifier="b")
    o.location, o.rotation_euler = at, rot
    bpy.context.view_layer.update()
    return paint(bake(o), name, False)


def ring(name, at, R, r, rot=(0, 0, 0), seg=24, sides=8):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=R, minor_radius=r, major_segments=seg, minor_segments=sides
    )
    o = last()
    o.location, o.rotation_euler = at, rot
    bpy.context.view_layer.update()
    return paint(bake(o), name, True)


def rope(name, points, radii, sides=8, resolution=3):
    """A soft tube through the points with its own thickness at each."""
    c = bpy.data.curves.new("rope", "CURVE")
    c.dimensions, c.bevel_depth, c.use_fill_caps = "3D", 1, True
    c.bevel_resolution, c.resolution_u = max(0, sides // 4 - 1), resolution
    s = c.splines.new("NURBS")
    s.points.add(len(points) - 1)
    for p, at, r in zip(s.points, points, radii):
        p.co, p.radius = (*at, 1), r
    s.use_endpoint_u, s.order_u = True, 4
    o = bpy.data.objects.new("rope", c)
    scene.collection.objects.link(o)
    active(o)
    bpy.ops.object.convert(target="MESH")
    return paint(last(), name, True)


def surface(name, rows, smooth=True, both=False):
    """A sheet through rows of points (all rows of one length)."""
    n = len(rows[0])
    verts = [v for row in rows for v in row]
    faces = [
        (i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j)
        for i in range(len(rows) - 1)
        for j in range(n - 1)
    ]
    m = bpy.data.meshes.new("surface")
    m.from_pydata(verts, [], faces)
    m.update()
    o = bpy.data.objects.new("surface", m)
    scene.collection.objects.link(o)
    return paint(o, name, smooth)


def join(name, parts):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    o = last()
    o.name = o.data.name = name
    return o


def rough(o, amount, scale=1.0, seed=0.0):
    """Moves the points by noise: stones, hay, snow."""
    for v in o.data.vertices:
        d = noise.noise_vector(v.co * scale + Vector((seed, seed * 2, -seed)))
        v.co += d * amount
    o.data.update()
    return o


def recolor(o, rule):
    """rule(centre, normal) → a material's name or None."""
    index = {m.name: i for i, m in enumerate(o.data.materials)}
    for p in o.data.polygons:
        name = rule(p.center, p.normal)
        if name:
            if name not in index:
                index[name] = len(o.data.materials)
                o.data.materials.append(mat(name))
            p.material_index = index[name]
    return o


def fib(n):
    """n directions, evenly over a sphere."""
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n
        a = math.pi * (3 - math.sqrt(5)) * i
        r = math.sqrt(1 - z * z)
        yield Vector((math.cos(a) * r, math.sin(a) * r, z))


# ---------------------------------------------------------------- the horse

LEGS = {
    # top, knee, fetlock, hoof
    "FL": [(0.17, 0.46, 1.06), (0.19, 0.52, 0.60), (0.19, 0.49, 0.22), (0.19, 0.53, 0.06)],
    "FR": [(-0.17, 0.46, 1.06), (-0.19, 0.52, 0.60), (-0.19, 0.49, 0.22), (-0.19, 0.53, 0.06)],
    "HL": [(0.18, -0.56, 1.06), (0.21, -0.72, 0.62), (0.21, -0.64, 0.22), (0.21, -0.59, 0.06)],
    "HR": [(-0.18, -0.56, 1.06), (-0.21, -0.72, 0.62), (-0.21, -0.64, 0.22), (-0.21, -0.59, 0.06)],
}


def horse_body():
    spine = [
        ((0, -0.71, 1.25), 0.19),
        ((0, -0.30, 1.27), 0.33),
        ((0, 0.10, 1.25), 0.33),
        ((0, 0.46, 1.28), 0.31),
        ((0, 0.74, 1.56), 0.22),
        ((0, 0.93, 1.86), 0.165),
        ((0, 1.07, 2.10), 0.155),
        ((0, 1.30, 2.00), 0.125),
        ((0, 1.52, 1.87), 0.105),
    ]
    verts = [Vector(p) for p, _ in spine]
    radii = [r for _, r in spine]
    edges = [(i, i + 1) for i in range(len(spine) - 1)]
    for key, pts in LEGS.items():
        start = 3 if key[0] == "F" else 0
        rs = [0.165 if key[0] == "F" else 0.2, 0.085, 0.066, 0.088]
        for p, r in zip(pts, rs):
            verts.append(Vector(p))
            radii.append(r)
            edges.append((start, len(verts) - 1))
            start = len(verts) - 1
    m = bpy.data.meshes.new("horse")
    m.from_pydata(verts, edges, [])
    o = bpy.data.objects.new("horse", m)
    scene.collection.objects.link(o)
    active(o)
    o.modifiers.new("skin", "SKIN")
    for v, r in zip(o.data.skin_vertices[0].data, radii):
        v.radius = (r, r)
    o.data.skin_vertices[0].data[1].use_root = True
    s = o.modifiers.new("sub", "SUBSURF")
    s.levels = 2
    bpy.ops.object.modifier_apply(modifier="skin")
    bpy.ops.object.modifier_apply(modifier="sub")
    paint(o, "coat", True)

    def rule(c, n):
        if c.z < 0.115:
            return "hoof"
        if c.z < 0.36:
            return "sock"
        if c.y > 1.50 and c.z < 1.99:
            return "coat_dark"
        return None

    return recolor(o, rule)


def give(o, bone, weight=1.0):
    """The whole part follows one bone."""
    g = o.vertex_groups.new(name=bone)
    g.add(range(len(o.data.vertices)), weight, "REPLACE")
    return o


def horse_parts():
    parts = []
    for s in (1, -1):
        parts.append(give(tube("coat", (0.085 * s, 1.03, 2.18), (0.12 * s, 1.07, 2.41), 0.062, 0.008, 6), "head"))
        parts.append(give(ball("eye", (0.118 * s, 1.20, 2.09), 0.03, 1), "head"))
        parts.append(give(ball("eye", (0.05 * s, 1.545, 1.885), 0.014, 1), "head"))
    parts.append(give(ball("sock", (0, 1.335, 2.10), (0.035, 0.12, 0.03), 1, rot=(-0.5, 0, 0)), "head"))
    # The mane: locks along the neck, each half over the next.
    line = [((0, 1.12, 2.27), "head"), ((0, 0.98, 2.22), "head"), ((0, 0.86, 2.08), "neck"),
            ((0, 0.76, 1.93), "neck"), ((0, 0.66, 1.78), "neck"), ((0, 0.55, 1.65), "neck")]
    for i, (at, bone) in enumerate(line):
        side = 0.05 if i % 2 else -0.05
        parts.append(give(ball("mane", (at[0] + side, at[1], at[2]), (0.075, 0.13, 0.15), 1, rot=(0.7, side * 4, 0)), bone))
    parts.append(give(ball("mane", (0, 1.19, 2.22), (0.05, 0.11, 0.055), 1, rot=(-0.5, 0, 0)), "head"))
    # The skin ends flat at the rump and the chest: these round it off.
    parts.append(give(ball("coat", (0, -0.62, 1.245), (0.345, 0.36, 0.355), 3), "rump"))
    parts.append(give(ball("coat", (0, 0.50, 1.22), (0.265, 0.25, 0.29), 3), "spine"))
    # The tail is two pieces on two bones.
    parts.append(give(rope("mane", [(0, -0.86, 1.42), (0, -1.03, 1.47), (0, -1.16, 1.29), (0, -1.215, 1.02)],
                           [0.055, 0.08, 0.11, 0.12]), "tail1"))
    parts.append(give(rope("mane", [(0, -1.215, 1.08), (0, -1.24, 0.9), (0, -1.24, 0.72), (0, -1.20, 0.50)],
                           [0.12, 0.13, 0.10, 0.012]), "tail2"))
    # The bridle.
    parts.append(give(ring("strap", (0, 1.43, 1.925), 0.128, 0.013, (math.radians(62), 0, 0), 16, 5), "head"))
    parts.append(give(ring("strap", (0, 1.11, 2.10), 0.165, 0.013, (math.radians(75), 0, 0), 16, 5), "head"))

    def over(y0, y1, r, a, z=1.26, steps=14):
        """A cloth over the back: an arc of a degrees to each side."""
        return [
            [(math.sin(t) * r, y, z + math.cos(t) * r) for t in
             [math.radians(-a + 2 * a * i / steps) for i in range(steps + 1)]]
            for y in (y0, (y0 + y1) / 2, y1)
        ]

    parts.append(give(surface("felt_red", over(0.34, -0.44, 0.352, 98)), "spine"))
    parts.append(give(surface("felt_cream", over(0.29, -0.39, 0.360, 90)), "spine"))
    parts.append(give(surface("pack_light", over(0.24, -0.34, 0.367, 82)), "spine"))
    parts.append(give(ball("strap", (0, -0.05, 1.60), (0.22, 0.30, 0.055), 2), "spine"))
    return parts


# ---------------------------------------------------------------- the ram

def curls(centre, axes, n, r, keep, bone, detail=1):
    out = []
    for d in fib(n):
        if not keep(d):
            continue
        at = Vector(centre) + Vector((d.x * axes[0], d.y * axes[1], d.z * axes[2]))
        out.append(ball("fleece", at, r * rnd.uniform(0.88, 1.12), detail))
    return give(join("curls", out), bone)


def horn(s):
    """A spiral at the side of the head, thick at the root, its tip forward."""
    pts, radii = [], []
    n = 15
    for i in range(n):
        t = i / (n - 1)
        a = math.radians(75 + 430 * t)
        R = 0.215 * (1 - 0.62 * t)
        pts.append((s * (0.20 + 0.20 * t + 0.05 * math.sin(a)), 0.06 - math.cos(a) * R * 1.0 - 0.02, 2.67 + math.sin(a) * R))
        radii.append(0.098 * (1 - 0.72 * t))
    o = rope("horn", pts, radii, 12, 2)
    tip = Vector(pts[-1])
    return recolor(o, lambda c, _n: "horn_tip" if (c - tip).length < 0.06 else None)


def ram_parts():
    p = []
    # body
    p.append(give(ball("fleece", (0, -0.06, 2.02), (0.27, 0.24, 0.36), 2), "rider"))
    p.append(curls((0, -0.06, 2.02), (0.28, 0.25, 0.37), 62, 0.092,
                   lambda d: not (d.y < -0.55 and abs(d.x) < 0.75) and d.z > -0.85, "rider"))
    # head: the face looks forward, the camera sees the curls, the horns and the pack
    H = (0, 0.05, 2.66)
    p.append(give(ball("skin", (0, 0.11, 2.63), (0.225, 0.235, 0.235), 3), "rhead"))
    p.append(give(ball("skin", (0, 0.31, 2.55), (0.115, 0.09, 0.085), 2), "rhead"))
    p.append(give(ball("blush", (0, 0.395, 2.585), (0.035, 0.02, 0.022), 1), "rhead"))
    p.append(curls(H, (0.235, 0.225, 0.245), 64, 0.083,
                   lambda d: d.y < 0.42 and (d.z > -0.62) or d.z > 0.72, "rhead"))
    for s in (1, -1):
        p.append(give(ball("eye", (0.095 * s, 0.315, 2.67), (0.036, 0.022, 0.05), 2), "rhead"))
        p.append(give(ball("white", (0.085 * s, 0.338, 2.69), 0.011, 1), "rhead"))
        p.append(give(ball("blush", (0.155 * s, 0.285, 2.585), (0.04, 0.02, 0.03), 1), "rhead"))
        p.append(give(ball("skin", (0.27 * s, 0.05, 2.545), (0.10, 0.03, 0.05), 2, rot=(0, 0.35 * s, 0)), "rhead"))
        p.append(give(horn(s), "rhead"))
        # arms to the reins, legs around the horse
        arm = [(0.25 * s, -0.02, 2.20), (0.29 * s, 0.10, 2.08), (0.26 * s, 0.23, 1.99), (0.19 * s, 0.33, 1.95)]
        p.append(give(join("arm", [ball("fleece", a, r, 2) for a, r in zip(arm, (0.11, 0.105, 0.095, 0.08))]), "rider"))
        p.append(give(ball("hoof", (0.15 * s, 0.42, 1.94), (0.055, 0.07, 0.055), 2), "rider"))
        leg = [(0.22 * s, 0.02, 1.74), (0.33 * s, 0.10, 1.62), (0.40 * s, 0.14, 1.47), (0.42 * s, 0.13, 1.32)]
        p.append(give(join("leg", [ball("fleece", a, r, 2) for a, r in zip(leg, (0.15, 0.13, 0.115, 0.095))]), "spine"))
        p.append(give(ball("hoof", (0.42 * s, 0.17, 1.19), (0.065, 0.105, 0.065), 2), "spine"))
        # straps over the shoulders
        p.append(give(rope("pack_light", [(0.15 * s, -0.30, 2.33), (0.17 * s, -0.10, 2.43), (0.18 * s, 0.13, 2.33),
                                         (0.19 * s, 0.21, 2.10), (0.20 * s, 0.10, 1.88)], [0.035] * 5, 8, 3), "rider"))
        # the reins
        p.append(rein(s))
    # the pack with the orange roll: what one sees all the time
    p.append(give(box("pack", (0, -0.43, 2.07), (0.50, 0.27, 0.54), bevel=0.07), "rider"))
    p.append(give(box("pack_light", (0, -0.58, 1.97), (0.36, 0.10, 0.26), bevel=0.035), "rider"))
    p.append(give(box("pack_light", (0, -0.45, 2.335), (0.52, 0.30, 0.07), bevel=0.03), "rider"))
    p.append(give(box("felt_cream", (0, -0.637, 2.02), (0.15, 0.012, 0.03)), "rider"))
    for s in (1, -1):
        p.append(give(box("strap", (0.13 * s, -0.575, 2.20), (0.035, 0.02, 0.22)), "rider"))
        p.append(give(tube("rock_light", (0.285 * s, -0.42, 1.86), (0.285 * s, -0.42, 2.08), 0.05, sides=10), "rider"))
        p.append(give(tube("strap", (0.18 * s, -0.43, 2.465), (0.215 * s, -0.43, 2.465), 0.118, sides=14), "rider"))
    p.append(give(tube("roll", (-0.33, -0.43, 2.465), (0.33, -0.43, 2.465), 0.108, sides=14), "rider"))
    for s in (1, -1):
        p.append(give(tube("hay_dark", (0.33 * s, -0.43, 2.465), (0.336 * s, -0.43, 2.465), 0.07, sides=12), "rider"))
    return p


def rein(s):
    """From the bridle to the hand: one end follows the head, the other the rider."""
    a, b = Vector((0.125 * s, 1.41, 1.92)), Vector((0.15 * s, 0.44, 1.95))
    pts = [a.lerp(b, i / 5) + Vector((0.05 * s * math.sin(math.pi * i / 5), 0, -0.10 * math.sin(math.pi * i / 5))) for i in range(6)]
    o = rope("strap", pts, [0.012] * 6, 4, 2)
    h, r = o.vertex_groups.new(name="head"), o.vertex_groups.new(name="rider")
    for v in o.data.vertices:
        t = max(0.0, min(1.0, (a.y - v.co.y) / (a.y - b.y)))
        h.add([v.index], 1 - t, "REPLACE")
        r.add([v.index], t, "REPLACE")
    return o


# ---------------------------------------------------------------- bones and motion

def rig():
    a = bpy.data.armatures.new("RiderRig")
    o = bpy.data.objects.new("Rider", a)
    scene.collection.objects.link(o)
    active(o)
    bpy.ops.object.mode_set(mode="EDIT")

    def bone(name, head, tail, parent=None):
        b = a.edit_bones.new(name)
        b.head, b.tail = head, tail
        b.parent = a.edit_bones[parent] if parent else None

    bone("root", (0, 0, 0), (0, 0.3, 0))
    bone("spine", (0, -0.15, 1.25), (0, 0.4, 1.28), "root")
    bone("rump", (0, -0.2, 1.27), (0, -0.7, 1.26), "spine")
    bone("neck", (0, 0.5, 1.34), (0, 0.96, 1.94), "spine")
    bone("head", (0, 0.98, 2.02), (0, 1.5, 1.88), "neck")
    bone("tail1", (0, -0.90, 1.38), (0, -1.21, 1.05), "rump")
    bone("tail2", (0, -1.21, 1.05), (0, -1.20, 0.5), "tail1")
    for key, (top, knee, fet, hoof) in LEGS.items():
        up = "spine" if key[0] == "F" else "rump"
        bone(key + "1", top, knee, up)
        bone(key + "2", knee, fet, key + "1")
        bone(key + "3", fet, (hoof[0], hoof[1], 0.0), key + "2")
    bone("rider", (0, -0.06, 1.62), (0, -0.06, 2.35), "spine")
    bone("rhead", (0, 0.0, 2.40), (0, 0.05, 2.9), "rider")
    bpy.ops.object.mode_set(mode="OBJECT")
    # Only the horse's own body is weighed by Blender; the rider's bones hold rigid parts.
    for n in ("rider", "rhead", "root", "tail1", "tail2"):
        a.bones[n].use_deform = False
    return o


def build_rider(parts):
    arm = rig()
    body = horse_body()
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    for b in arm.data.bones:
        b.use_deform = b.name != "root"
    mesh = join("RiderMesh", [body, *horse_parts(), *parts])
    active(mesh)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    return arm


def actions(arm, names=("gallop", "jump", "duck", "idle", "fall")):
    """Each action is a function of the time 0…1; all turns are about the axis X."""
    rest = {b.name: b.matrix_local.to_quaternion() for b in arm.data.bones}
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"

    def pose(deg, lift=0.0, ahead=0.0, roll=0.0):
        for pb in arm.pose.bones:
            q = Quaternion(X, math.radians(deg.get(pb.name, 0)))
            if pb.name == "root" and roll:
                q = Quaternion(Vector((0, 1, 0)), math.radians(roll)) @ q
            r = rest[pb.name]
            pb.rotation_quaternion = r.inverted() @ q @ r
            pb.location = (0, 0, 0)
        root = arm.pose.bones["root"]
        root.location = rest["root"].inverted() @ Vector((0, ahead, lift))

    def write(name, frames, f):
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data_create()
        arm.animation_data.action = act
        for i in range(frames + 1):
            pose(**f(i / frames))
            for pb in arm.pose.bones:
                pb.keyframe_insert("rotation_quaternion", frame=i)
            arm.pose.bones["root"].keyframe_insert("location", frame=i)

    tau = 2 * math.pi

    def leg(deg, key, p, swing, mid, fold):
        """p: the phase; + of the upper bone is forward."""
        s = math.sin(tau * p)
        up = mid + swing * s
        # The leg folds while it comes forward and is straight on the ground.
        f = max(0.0, math.cos(tau * p)) ** 1.0
        front = key[0] == "F"
        deg[key + "1"] = up
        deg[key + "2"] = (-fold * f) if front else (fold * 0.75 * f - 6)
        deg[key + "3"] = (-fold * 0.7 * f) if front else (-fold * 0.9 * f)

    def gallop(t):
        d = {}
        leg(d, "HL", t + 0.00, 38, 4, 72)
        leg(d, "HR", t + 0.10, 38, 4, 72)
        leg(d, "FL", t + 0.48, 40, 4, 82)
        leg(d, "FR", t + 0.60, 40, 4, 82)
        rock = math.sin(tau * (t + 0.30))
        d["spine"] = 5.5 * rock
        d["rump"] = -7 * math.sin(tau * (t + 0.05))
        d["neck"] = -9 * rock - 10
        d["head"] = 6 * rock + 6
        d["tail1"] = -34 + 8 * math.sin(tau * (t + 0.5))
        d["tail2"] = -22 + 16 * math.sin(tau * (t + 0.3))
        d["rider"] = -7.5 * rock - 9
        d["rhead"] = 5 * rock + 7
        return {"deg": d, "lift": 0.085 * math.sin(tau * (t + 0.52))}

    def soft(x):
        x = max(0.0, min(1.0, x))
        return x * x * (3 - 2 * x)

    def jump(t):
        """Up with the front legs folded, over, down on the front legs."""
        up, down = 1 - soft(t / 0.55), soft((t - 0.45) / 0.55)
        d = {"spine": 17 * up - 13 * down, "neck": -4 - 8 * up + 10 * down, "head": 8,
             "rider": -20 * up + 6 * down - 6, "rhead": 10 * up, "tail1": -45, "tail2": -25, "rump": 0}
        fold = 1 - soft((t - 0.6) / 0.4)
        for k, e in (("FL", 0), ("FR", 8)):
            d[k + "1"], d[k + "2"], d[k + "3"] = 58 * fold + 22 * (1 - fold) - e, -105 * fold, -50 * fold
        for k, e in (("HL", 0), ("HR", 7)):
            d[k + "1"] = -48 * (1 - down) + 30 * down + e
            d[k + "2"], d[k + "3"] = -12 * (1 - down) + 50 * down, -35
        return {"deg": d}

    def duck(t):
        """The gallop, with the neck stretched low and the ram flat on it."""
        g = gallop(t)
        g["deg"].update({"neck": -52, "head": 34, "rider": -66, "rhead": 50, "spine": g["deg"]["spine"] * 0.5})
        g["lift"] = g["lift"] * 0.5 - 0.20
        for k in ("FL", "FR", "HL", "HR"):
            g["deg"][k + "1"] *= 1.15
            g["deg"][k + "2"] *= 1.1
        return g

    def idle(t):
        b = math.sin(tau * t)
        d = {"neck": 2.5 * b, "head": -3 * b, "rider": 1.5 * b, "rhead": -3 * math.sin(tau * t + 0.8),
             "tail1": 5 * math.sin(tau * t * 2), "tail2": 9 * math.sin(tau * t * 2 + 0.7)}
        paw = max(0.0, math.sin(tau * (t * 1.0 - 0.35))) ** 3
        d.update({"FR1": 32 * paw, "FR2": -62 * paw, "FR3": -30 * paw})
        return {"deg": d, "lift": 0.006 * b}

    def fall(t):
        """A full stop: the horse sits back and shakes its head, nobody is hurt."""
        k = soft(t / 0.3)
        w = math.sin(tau * t * 2.5) * (1 - t)
        d = {"spine": 15 * k, "rump": 0, "neck": 12 * k + 8 * w, "head": -12 * k + 10 * w,
             "rider": 10 * k - 26 * math.exp(-5 * t) * math.sin(tau * t), "rhead": 14 * w,
             "tail1": 10 * k, "tail2": 10 * w}
        for key in ("FL", "FR"):
            d[key + "1"], d[key + "2"] = 8 * k, 0
        for key in ("HL", "HR"):
            d[key + "1"], d[key + "2"], d[key + "3"] = 34 * k, -34 * k, 12 * k
        return {"deg": d, "lift": -0.12 * k}

    for name, frames, f in (("gallop", 15, gallop), ("jump", 20, jump), ("duck", 15, duck),
                            ("idle", 90, idle), ("fall", 36, fall)):
        if name in names:
            write(name, frames, f)
    arm.animation_data.action = bpy.data.actions["gallop"]


# ---------------------------------------------------------------- the world

def yurt():
    parts = []
    n = 28
    wall = [[(math.cos(a) * r, math.sin(a) * r, z) for a in [math.tau * i / n for i in range(n + 1)]]
            for r, z in ((2.45, 0), (2.55, 0.8), (2.5, 1.65))]
    parts.append(surface("felt", wall))
    roof = [[(math.cos(a) * r, math.sin(a) * r, z) for a in [math.tau * i / n for i in range(n + 1)]]
            for r, z in ((2.68, 1.55), (2.45, 1.92), (1.75, 2.55), (1.0, 3.0), (0.52, 3.18))]
    parts.append(surface("felt_cream", roof))

    def band(z, h, r, name):
        return surface(name, [[(math.cos(a) * r, math.sin(a) * r, zz) for a in [math.tau * i / n for i in range(n + 1)]]
                              for zz in (z, z + h)])

    parts += [band(1.30, 0.26, 2.585, "felt_red"), band(1.38, 0.10, 2.60, "felt_cream"), band(0.10, 0.10, 2.52, "pack_light")]
    for i in range(14):
        a = math.tau * (i + 0.5) / 14
        # Ornament on the slope of the roof.
        for r, z, w in ((2.12, 2.26, 0.30), (1.45, 2.78, 0.20)):
            o = box("felt_red", (math.cos(a) * r, math.sin(a) * r, z), (w, w, 0.03), (0, math.radians(44 if r > 2 else 33), a))
            parts.append(o)
    parts.append(ring("wood", (0, 0, 3.20), 0.52, 0.06, seg=20, sides=6))
    for a in (0.3, 0.3 + math.pi / 2):
        for off in (-0.16, 0, 0.16):
            d, s = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0)) * off
            parts.append(rope("wood", [s - d * 0.48 + Vector((0, 0, 3.2)), s + Vector((0, 0, 3.42)), s + d * 0.48 + Vector((0, 0, 3.2))], [0.025] * 3, 4, 4))
    parts.append(box("wood_dark", (0, -2.52, 0.78), (1.15, 0.16, 1.6), bevel=0.03))
    for s in (1, -1):
        parts.append(box("felt_red", (0.26 * s, -2.61, 0.78), (0.48, 0.06, 1.42), bevel=0.02))
        parts.append(box("roll", (0.26 * s, -2.645, 0.80), (0.24, 0.03, 0.24), (0, math.radians(45), 0)))
    return join("yurt", parts)


def spruce(name, h, r, layers):
    """The tall narrow spruce of the Tien Shan."""
    parts = [tube("trunk", (0, 0, 0), (0, 0, h * 0.2), 0.14, 0.11, 6, False)]
    for i in range(layers):
        t = i / layers
        z = h * (0.10 + 0.82 * t)
        o = tube("spruce" if i % 2 else "spruce_light", (0, 0, z), (0, 0, z + h * 0.30 * (1 - 0.35 * t)), r * (1 - t) ** 0.85 + 0.10, 0.0, 9, False)
        o.data.transform(Matrix.Rotation(i * 0.7, 4, "Z"))
        for v in o.data.vertices:
            v.co.x += 0.08 * noise.noise(v.co * 2.3)
            v.co.y += 0.08 * noise.noise(v.co * 2.3 + Vector((9, 0, 0)))
        parts.append(o)
    return join(name, parts)


def rocks():
    def stone(name, axes, seed, at_z):
        o = ball("rock", (0, 0, at_z), axes, 2, False)
        rough(o, 0.34 * min(axes), 1.3 / max(axes), seed)
        for v in o.data.vertices:
            v.co.z = max(v.co.z, 0.0)
        o.name = o.data.name = name
        return recolor(o, lambda c, n: "rock_light" if n.z > 0.55 else "rock_dark" if n.z < 0.02 else None)

    stone("rock_a", (0.9, 0.75, 0.65), 1.0, 0.25)
    stone("rock_b", (0.55, 0.65, 0.95), 4.0, 0.45)
    # In the way: low, one jumps over it.
    stone("boulder", (0.92, 0.62, 0.55), 8.0, 0.28)


def log_fence():
    """To jump over: a rail of two logs, as wide as a lane."""
    p = [tube("wood", (-1.12, 0, 0.72), (1.12, 0, 0.70), 0.115, 0.10, 9, False),
         tube("wood", (-1.12, 0.02, 0.36), (1.12, 0.02, 0.38), 0.10, 0.115, 9, False)]
    for s in (1, -1):
        p.append(tube("wood_dark", (0.92 * s, 0.04, 0), (0.95 * s, 0.04, 0.98), 0.09, 0.075, 7, False))
        p.append(tube("wood_cut", (1.12 * s, 0, 0.71), (1.135 * s, 0, 0.71), 0.095, sides=9, smooth=False))
    for x in (-0.5, 0, 0.5):
        p.append(box("felt_red", (x, -0.005, 0.70), (0.16, 0.245, 0.25)))
    return join("fence", p)


def gate():
    """To duck under: two posts and a beam with felt tassels; a lane wide."""
    p = []
    for s in (1, -1):
        p.append(tube("wood", (1.10 * s, 0, 0), (1.10 * s, 0, 3.25), 0.13, 0.11, 8, False))
        p.append(ball("wood_dark", (1.10 * s, 0, 3.30), 0.17, 1, False))
        p.append(tube("felt_red", (1.10 * s, 0, 1.0), (1.10 * s, 0, 1.25), 0.145, 0.142, 8, False))
    p.append(box("wood", (0, 0, 2.95), (2.5, 0.24, 0.26), bevel=0.04))
    p.append(box("felt_red", (0, 0, 2.52), (2.02, 0.10, 0.66), bevel=0.02))
    p.append(box("felt_cream", (0, 0, 2.52), (1.86, 0.125, 0.46)))
    for i in range(5):
        x = -0.74 + 0.37 * i
        p.append(box("pack_light" if i % 2 else "felt_red", (x, 0, 2.52), (0.22, 0.15, 0.22), (0, math.radians(45), 0)))
    for i in range(9):
        x = -0.92 + 0.23 * i
        p.append(tube("roll" if i % 2 else "felt_red", (x, 0, 2.20), (x, 0, 1.98), 0.045, 0.07, 6, False))
    return join("gate", p)


def hay_cart():
    """Not to be jumped over: a cart with hay, one goes around it."""
    p = [box("wood", (0, 0, 0.82), (1.75, 2.9, 0.14), bevel=0.02)]
    for s in (1, -1):
        p.append(box("wood_dark", (0.84 * s, 0, 1.12), (0.07, 2.9, 0.10)))
        for y in (-1.3, -0.45, 0.45, 1.3):
            p.append(box("wood_dark", (0.84 * s, y, 1.02), (0.07, 0.07, 0.40)))
        for y in (-0.9, 0.9):
            p.append(ring("wood_dark", (0.95 * s, y, 0.52), 0.46, 0.062, (0, math.pi / 2, 0), 18, 6))
            for k in range(4):
                a = k * math.pi / 4
                d = Vector((0, math.cos(a), math.sin(a))) * 0.45
                c = Vector((0.95 * s, y, 0.52))
                p.append(tube("wood", c - d, c + d, 0.028, sides=5, smooth=False))
            p.append(ball("wood_dark", (0.97 * s, y, 0.52), 0.10, 1, False))
    hay = ball("hay", (0, 0, 1.55), (1.02, 1.55, 0.98), 3, False)
    for v in hay.data.vertices:
        v.co.z = max(v.co.z, 0.92)
    rough(hay, 0.16, 2.4, 3.0)
    p.append(recolor(hay, lambda c, n: "hay_dark" if noise.noise(c * 4) > 0.22 else None))
    for y in (-0.6, 0.6):
        p.append(rope("strap", [(-1.06, y, 1.0), (-0.95, y, 2.0), (0, y, 2.62), (0.95, y, 2.0), (1.06, y, 1.0)], [0.03] * 5, 4, 5))
    return join("cart", p)


def sheep():
    """A plain sheep of the flock: small, one jumps over it."""
    p = [ball("felt", (0, 0, 0.56), (0.30, 0.44, 0.28), 2)]
    for d in fib(24):
        if d.z > -0.7:
            p.append(ball("felt", (d.x * 0.29, d.y * 0.43, 0.56 + d.z * 0.28), 0.15 * rnd.uniform(0.9, 1.15), 1))
    p.append(ball("wool_dark", (0, 0.55, 0.74), (0.12, 0.19, 0.13), 2, rot=(-0.35, 0, 0)))
    for s in (1, -1):
        p.append(ball("wool_dark", (0.15 * s, 0.47, 0.78), (0.09, 0.03, 0.045), 1))
        p.append(ball("white", (0.088 * s, 0.62, 0.79), 0.026, 1))
        for y in (0.24, -0.26):
            p.append(tube("wool_dark", (0.16 * s, y, 0.38), (0.16 * s, y, 0), 0.05, 0.045, 7))
    p.append(ball("felt", (0, 0.42, 0.86), 0.11, 1))
    return join("sheep", p)


def ford():
    """A stream across a lane with stones at its edges: one jumps over it. The water is the game's."""
    p = []
    for s in (1, -1):
        for i in range(8):
            x = -1.08 + 0.31 * i + rnd.uniform(-0.05, 0.05)
            r = rnd.uniform(0.11, 0.20)
            o = ball("rock" if i % 3 else "rock_light", (x, 0.82 * s + rnd.uniform(-0.05, 0.05), 0.03), (r, r * 0.85, r * 0.7), 1, False)
            p.append(rough(o, 0.04, 4, i))
    return join("ford", p)


def coin():
    """A gold coin with the tunduk, the crown of a yurt."""
    p = [tube("gold", (0, -0.045, 0), (0, 0.045, 0), 0.34, sides=16, smooth=False)]
    p.append(ring("gold_dark", (0, 0, 0), 0.34, 0.055, (math.pi / 2, 0, 0), 16, 4))
    for y in (-0.05, 0.05):
        p.append(ring("gold_dark", (0, y, 0), 0.19, 0.024, (math.pi / 2, 0, 0), 12, 3))
        for a in (45, 135):
            for off in (-0.045, 0.045):
                o = box("gold_dark", (0, 0, 0), (0.37, 0.03, 0.026))
                o.data.transform(Matrix.Translation((0, y, 0)) @ Matrix.Rotation(math.radians(a), 4, "Y") @ Matrix.Translation((0, 0, off)))
                p.append(o)
    return join("coin", p)


def tumar():
    """The triangle amulet: it takes one blow."""
    verts = [(-0.42, 0, 0.26), (0.42, 0, 0.26), (0, 0, -0.38)]

    def tri(name, k, y):
        m = bpy.data.meshes.new("tri")
        v = [(x * k, s * y, z * k) for s in (-1, 1) for x, _, z in verts]
        m.from_pydata(v, [], [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)])
        o = bpy.data.objects.new("tri", m)
        scene.collection.objects.link(o)
        return paint(o, name)

    p = [tri("rock_light", 1.0, 0.07), tri("pack_light", 0.74, 0.085)]
    for y in (-0.09, 0.09):
        p.append(ball("felt_red", (0, y, 0.03), (0.10, 0.035, 0.10), 2))
    for x, z in ((-0.26, -0.10), (0, -0.44), (0.26, -0.10)):
        p.append(tube("rock_light", (x, 0, z), (x, 0, z - 0.20), 0.018, sides=5, smooth=False))
        p.append(ball("felt_red", (x, 0, z - 0.23), 0.05, 1))
    p.append(ring("rock_light", (0, 0, 0.33), 0.08, 0.02, (math.pi / 2, 0, 0), 12, 5))
    return join("tumar", p)


def kymyz():
    """A bowl of kymyz: the coins count twice."""
    prof = [(0.02, -0.24), (0.17, -0.24), (0.19, -0.17), (0.33, 0.0), (0.40, 0.19), (0.37, 0.19), (0.30, 0.02)]
    n = 20
    rows = [[(math.cos(a) * r, math.sin(a) * r, z) for a in [-math.tau * i / n for i in range(n + 1)]] for r, z in prof]
    p = [surface("bowl", rows)]
    p.append(tube("milk", (0, 0, 0.10), (0, 0, 0.13), 0.35, sides=n, smooth=False))
    for i in range(10):
        a = math.tau * i / 10
        p.append(box("felt_cream", (math.cos(a) * 0.375, math.sin(a) * 0.375, 0.085), (0.02, 0.10, 0.08), (0, math.radians(-20), a)))
    return join("kymyz", p)


def eagle():
    """The golden eagle flies above the rider and gathers the coins. The wings are objects of their own."""
    p = [ball("eagle", (0, 0, 0), (0.14, 0.34, 0.13), 2), ball("eagle_light", (0, 0.33, 0.06), (0.10, 0.12, 0.10), 2),
         tube("beak", (0, 0.42, 0.05), (0, 0.52, 0.0), 0.04, 0.004, 6)]
    for s in (1, -1):
        p.append(ball("eye", (0.075 * s, 0.39, 0.09), 0.018, 1))
    p.append(surface("eagle", [[(-0.07, -0.25, 0), (0, -0.25, 0.02), (0.07, -0.25, 0)], [(-0.22, -0.66, 0), (0, -0.70, 0.02), (0.22, -0.66, 0)]], False))
    body = join("eagle", p)
    for s, name in ((1, "wing_l"), (-1, "wing_r")):
        out = []
        xs = (0.0, 0.3, 0.62, 0.95)
        front = (0.20, 0.27, 0.20, 0.06)
        back = (-0.16, -0.20, -0.20, -0.12)
        rows = [[(s * x, f, 0.02), (s * x, (f + b) / 2, 0.035), (s * x, b, 0)] for x, f, b in zip(xs, front, back)]
        out.append(surface("eagle", rows if s < 0 else [r[::-1] for r in rows], False))
        for i in range(5):
            y = 0.05 - i * 0.055
            tip = [(s * 0.9, y + 0.03, 0.01), (s * 0.9, y - 0.03, 0.01)], [(s * (1.30 - 0.05 * abs(i - 1)), y + 0.05 - i * 0.05, 0.05), (s * (1.28 - 0.05 * abs(i - 1)), y - i * 0.05, 0.05)]
            out.append(surface("eagle_light" if i % 2 else "eagle", [r if s < 0 else r[::-1] for r in tip], False))
        w = join(name, out)
        w.parent = body
        w.location = (0.09 * s, 0.06, 0.05)
    return body


def balbal():
    """The stone warrior of Burana."""
    o = ball("rock", (0, 0, 0.75), (0.34, 0.22, 0.85), 3, False)
    for v in o.data.vertices:
        v.co.z = max(0, v.co.z)
        if 1.05 < v.co.z < 1.2:
            v.co.x *= 0.82
    rough(o, 0.05, 3, 2)
    p = [o]
    for s in (1, -1):
        p.append(ball("rock_dark", (0.10 * s, -0.19, 1.36), (0.05, 0.03, 0.025), 1, False))
        p.append(tube("rock_light", (0.30 * s, -0.10, 0.95), (0.05 * s, -0.24, 0.72), 0.05, 0.04, 6, False))
    p.append(box("rock_light", (0, -0.215, 1.27), (0.05, 0.06, 0.18)))
    p.append(box("rock_dark", (0, -0.20, 1.14), (0.18, 0.04, 0.03)))
    p.append(tube("rock_light", (0, -0.27, 0.66), (0, -0.27, 0.80), 0.06, 0.08, 7, False))
    return join("balbal", p)


def flowers():
    def bunch(name, petal, n, seed):
        r = random.Random(seed)
        p = []
        for _ in range(n):
            x, y, h = r.uniform(-0.45, 0.45), r.uniform(-0.45, 0.45), r.uniform(0.22, 0.42)
            p.append(tube("leaf", (x, y, 0), (x + 0.02, y, h), 0.012, 0.008, 3, False))
            p.append(ball(petal, (x + 0.02, y, h), (0.075, 0.075, 0.05), 1, False))
        return join(name, p)

    bunch("flower_red", "poppy", 7, 1)
    bunch("flower_yellow", "yellow", 8, 2)
    bunch("flower_violet", "violet", 8, 3)
    p = []
    r = random.Random(4)
    for i in range(9):
        a, d = r.uniform(0, math.tau), r.uniform(0.02, 0.16)
        x, y = math.cos(a) * d, math.sin(a) * d
        p.append(tube("leaf" if i % 2 else "grass", (x, y, 0), (x * 2.6, y * 2.6, r.uniform(0.22, 0.42)), 0.035, 0.0, 3, False))
    join("tuft", p)


def mountain(name, w, d, h, seed, snow_from, base):
    """A ridge of the horizon: noise over a grid, snow above a line."""
    nx, ny = 34, 9
    rows = []
    for j in range(ny):
        row = []
        for i in range(nx):
            u, v = i / (nx - 1) * 2 - 1, j / (ny - 1) * 2 - 1
            edge = (1 - abs(u) ** 2.6) * (1 - abs(v) ** 1.5)
            f = 0.55 + 0.9 * noise.noise(Vector((u * 2.1 + seed, v * 0.9, seed))) + 0.38 * noise.noise(Vector((u * 6 + seed, v * 2.4, 3)))
            z = max(0.0, h * edge * max(0.12, f))
            row.append((u * w / 2 + noise.noise(Vector((i, j, seed))) * w * 0.02, v * d / 2, z))
        rows.append(row)
    o = surface(base, rows, False)
    o.name = o.data.name = name
    top = max(v.co.z for v in o.data.vertices)

    def rule(c, n):
        line = snow_from + 0.10 * noise.noise(c * 0.12)
        if c.z > top * line:
            return "snow"
        return "rock" if c.z > top * (line - 0.22) and n.z < 0.80 else None

    return recolor(o, rule)


def cloud(name, seed):
    r = random.Random(seed)
    p = []
    for i in range(6):
        x = -2.6 + i * 1.05
        s = 1.25 - abs(i - 2.5) * 0.26
        p.append(ball("cloud", (x, r.uniform(-0.4, 0.4), s * 0.45), (s * 1.15, s * 0.9, s * 0.8), 1, True))
    o = join(name, p)
    for v in o.data.vertices:
        v.co.z = max(v.co.z, -0.1)
    return o


# ---------------------------------------------------------------- «Отара»

def chaban_parts():
    """
    A shepherd in a chapan. The hats are materials of their own (kalpak*, elechek*,
    braid, beard): the game leaves the ones a shepherd wears, and paints the chapan.
    """
    p = [
        give(ball("chapan", (0, -0.06, 1.98), (0.25, 0.20, 0.38), 3), "rider"),
        give(ball("chapan", (0, -0.10, 1.70), (0.30, 0.30, 0.16), 3), "rider"),
        give(ring("belt", (0, -0.06, 1.83), 0.235, 0.035, (0, 0, 0), 20, 6), "rider"),
        give(rope("chapan_trim", [(0.02, 0.15, 2.24), (0.02, 0.165, 2.05), (0.02, 0.17, 1.88), (0.02, 0.20, 1.72)],
                  [0.022] * 4, 6, 2), "rider"),
        give(ring("chapan_trim", (0, -0.04, 2.31), 0.115, 0.03, (0.2, 0, 0), 16, 6), "rider"),
        give(tube("face", (0, -0.04, 2.26), (0, 0.0, 2.42), 0.075, sides=10), "rhead"),
        give(ball("face", (0, 0.04, 2.54), (0.165, 0.17, 0.19), 3), "rhead"),
        give(ball("face", (0, 0.215, 2.52), (0.028, 0.035, 0.035), 1), "rhead"),
        give(ball("braid", (0, -0.03, 2.57), (0.172, 0.155, 0.17), 2), "rhead"),
    ]
    for s in (1, -1):
        p.append(give(ball("eye", (0.062 * s, 0.195, 2.565), (0.019, 0.012, 0.022), 1), "rhead"))
        p.append(give(ball("blush", (0.10 * s, 0.175, 2.50), (0.035, 0.014, 0.022), 1), "rhead"))
        p.append(give(rope("chapan", [(0.21 * s, -0.05, 2.22), (0.31 * s, 0.08, 2.06), (0.27 * s, 0.26, 1.97), (0.17 * s, 0.36, 1.95)],
                           [0.095, 0.09, 0.08, 0.075], 10, 3), "rider"))
        p.append(give(ball("face", (0.15 * s, 0.42, 1.94), (0.05, 0.06, 0.05), 2), "rider"))
        p.append(give(rope("chapan", [(0.17 * s, 0.0, 1.70), (0.34 * s, 0.14, 1.60), (0.41 * s, 0.13, 1.38)],
                           [0.14, 0.13, 0.10], 10, 3), "spine"))
        p.append(give(tube("boot", (0.41 * s, 0.13, 1.42), (0.42 * s, 0.11, 1.16), 0.075, sides=8), "spine"))
        p.append(give(ball("boot", (0.42 * s, 0.18, 1.12), (0.06, 0.125, 0.06), 2), "spine"))
        # braids of an «эже», over the shoulders
        p.append(give(rope("braid_long", [(0.13 * s, 0.03, 2.44), (0.16 * s, 0.13, 2.28), (0.14 * s, 0.17, 2.10), (0.13 * s, 0.185, 1.94)],
                           [0.032, 0.034, 0.03, 0.02], 7, 2), "rider"))
        p.append(rein(s))
    # ак калпак: four white sides with black seams, a turned-up brim and a tassel
    tall = [(0.215, 2.63), (0.205, 2.72), (0.165, 2.90), (0.115, 3.05), (0.05, 3.15), (0.0, 3.17)]
    p.append(give(surface("kalpak", [[(math.cos(a) * r, math.sin(a) * r, z) for a in
             [2 * math.pi * k / 20 for k in range(21)]] for r, z in tall]), "rhead"))
    p.append(give(ring("kalpak_trim", (0, 0.0, 2.665), 0.222, 0.035, (0, 0, 0), 20, 6), "rhead"))
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        p.append(give(rope("kalpak_trim", [(math.cos(a) * (r + 0.006), math.sin(a) * (r + 0.006), z) for r, z in tall],
                           [0.013] * len(tall), 5, 2), "rhead"))
    p.append(give(rope("kalpak_trim", [(0, 0, 3.16), (0.05, -0.04, 3.20), (0.10, -0.08, 3.10)], [0.014, 0.016, 0.03], 6, 2), "rhead"))
    # элечек: a turban of white cloth wound round, with a band
    for k, (r, z, w) in enumerate([(0.17, 2.665, 0.075), (0.18, 2.755, 0.08), (0.175, 2.85, 0.08), (0.15, 2.935, 0.07)]):
        p.append(give(ring("elechek", (0, 0.0, z), r, w, (0.05 * (-1) ** k, 0, 0), 20, 8), "rhead"))
    p.append(give(ball("elechek", (0, 0.0, 2.92), (0.16, 0.16, 0.09), 2), "rhead"))
    p.append(give(ring("elechek_band", (0, 0.0, 2.80), 0.245, 0.022, (0.06, 0, 0), 20, 6), "rhead"))
    p.append(give(ball("elechek", (0, -0.06, 2.42), (0.16, 0.14, 0.13), 2), "rhead"))
    # the beard of an «аксакал»
    p.append(give(ball("beard", (0, 0.165, 2.40), (0.085, 0.06, 0.13), 2, rot=(0.25, 0, 0)), "rhead"))
    p.append(give(ball("beard", (0, 0.20, 2.475), (0.075, 0.03, 0.022), 1), "rhead"))
    return p


def small_sheep(name, wool, horned=False):
    """Hundreds of them are drawn at once: three hundred faces each."""
    body = ball(wool, (0, 0, 0.56), (0.36, 0.52, 0.34), 3, False)
    rough(body, 0.10, 4.2, 3)
    p = [body, ball("wool_dark", (0, 0.56, 0.76), (0.125, 0.20, 0.14), 1, rot=(-0.35, 0, 0)),
         ball(wool, (0, 0.44, 0.90), (0.14, 0.13, 0.10), 1)]
    for s in (1, -1):
        p.append(ball("wool_dark", (0.17 * s, 0.48, 0.80), (0.09, 0.03, 0.045), 1))
        for y in (0.24, -0.28):
            p.append(tube("wool_dark", (0.17 * s, y, 0.36), (0.17 * s, y, 0), 0.05, 0.045, 4, False))
        if horned:
            pts = [(s * (0.10 + 0.16 * t), 0.44 - math.sin(5.2 * t) * 0.20, 0.90 + math.cos(5.2 * t) * 0.16 - 0.05) for t in
                   [k / 7 for k in range(8)]]
            p.append(rope("gold", pts, [0.075 * (1 - 0.75 * k / 7) for k in range(8)], 7, 2))
    return join(name, p)


def beast(name, coat, dark, light, tail, ears, slim):
    """A wolf or a taigan at full stretch, the legs of a leap."""
    p = [ball(coat, (0, -0.02, 0.74), (0.20 * slim, 0.52, 0.21 * slim), 2),
         ball(coat, (0, 0.34, 0.80), (0.20 * slim, 0.26, 0.25 * slim), 2),
         ball(light, (0, 0.40, 0.70), (0.13 * slim, 0.20, 0.17 * slim), 1),
         rope(coat, [(0, 0.44, 0.88), (0, 0.66, 1.02), (0, 0.80, 1.08)], [0.15 * slim, 0.12 * slim, 0.11], 8, 2),
         ball(coat, (0, 0.86, 1.08), (0.125, 0.17, 0.125), 2),
         ball(light, (0, 1.05, 1.03), (0.062, 0.16, 0.058), 2),
         ball("eye", (0, 1.20, 1.055), 0.03, 1)]
    for s in (1, -1):
        p.append(ball("wolf_eye", (0.07 * s, 0.975, 1.125), 0.021, 1))
        if ears == "up":
            p.append(tube(dark, (0.075 * s, 0.79, 1.16), (0.095 * s, 0.76, 1.34), 0.052, 0.006, 5, False))
        else:
            p.append(ball(dark, (0.125 * s, 0.80, 1.03), (0.03, 0.07, 0.13), 1))
        for (y, fy) in ((0.40, 0.80), (-0.42, -0.86)):
            k = 0.5 if s > 0 else 1.0
            mid = (0.11 * s, y + (fy - y) * 0.55 * k, 0.40)
            p.append(tube(coat, (0.10 * s, y, 0.70), mid, 0.085 * slim, 0.05, 6))
            p.append(tube(dark, mid, (0.11 * s, y + (fy - y) * k, 0.10), 0.048, 0.036, 6))
    p.append(rope(dark, tail, [0.06, 0.10 * slim, 0.09 * slim, 0.02], 7, 2))
    return join(name, p)


def only_otara():
    actions(build_rider(chaban_parts()), ("gallop", "idle"))
    small_sheep("ewe", "felt")
    small_sheep("kochkor", "white", True)
    # the mark of the owner on the rump: the game paints it
    mark = ball("paint", (0, -0.16, 0.70), (0.25, 0.27, 0.24), 2)
    join("mark", [mark])
    beast("wolf", "wolf", "wolf_dark", "wolf_light", [(0, -0.50, 0.80), (0, -0.72, 0.74), (0, -0.92, 0.62), (0, -1.10, 0.52)], "up", 1.0)
    beast("taigan", "dog", "dog", "dog_light", [(0, -0.50, 0.82), (0, -0.74, 0.86), (0, -0.90, 1.02), (0, -0.80, 1.14)], "down", 0.78)


def both_games():
    actions(build_rider(ram_parts()))
    yurt()
    spruce("spruce_a", 6.4, 1.25, 7)
    spruce("spruce_b", 4.3, 1.0, 5)
    rocks()
    log_fence()
    gate()
    hay_cart()
    sheep()
    ford()
    coin()
    tumar()
    kymyz()
    eagle()
    balbal()
    flowers()
    mountain("ridge_far", 150, 34, 44, 2.0, 0.62, "hill_far")
    mountain("ridge_far_b", 130, 30, 36, 9.0, 0.60, "hill_far")
    mountain("hill_a", 60, 26, 11, 5.0, 1.5, "hill")
    mountain("hill_b", 50, 24, 8, 12.0, 1.5, "hill")
    cloud("cloud_a", 1)
    cloud("cloud_b", 2)


{"jailoo": both_games, "otara": only_otara}[SET]()

bpy.ops.object.select_all(action="DESELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_yup=True,
    export_apply=False,
    export_animations=True,
    export_animation_mode="ACTIONS",
    export_force_sampling=True,
    export_optimize_animation_size=True,
    export_skins=True,
    export_morph=False,
    export_texcoords=False,
    export_tangents=False,
)
for o in scene.objects:
    if o.type == "MESH":
        print("MODEL", o.name, len(o.data.polygons), [round(v, 2) for v in o.dimensions])
print("ACTIONS", [a.name for a in bpy.data.actions])
