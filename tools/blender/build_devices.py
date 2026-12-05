"""
Builds the two sample devices (a wired mouse and a slab phone) as real 3D models, one object per part,
and exports them as GLB files for the three.js teardown view.

Run headless (no Blender UI needed):
  blender --factory-startup -b --python tools/blender/build_devices.py -- public/models

Every part object carries two custom properties that the app reads (glTF "extras" -> userData):
  kind   which part builder it stands in for (screen, battery, board, wheel, shell-dome ...)
  layer  its place in the exploded stack, back to front

Material names matter: the app paints "pcb", "screen", "battery" and "grille" with its own textures.
Units are millimetres. The mouse is modelled Z-up with its front at -Y; the phone is modelled lying face-up
(front = +Z) and stood upright before export, so both arrive in three.js with x = width, y = up, z = toward the viewer.
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else os.path.join(os.path.dirname(__file__), "..", "..", "public", "models"))
WHICH = argv[1:] or ["mouse", "phone", "laptop", "case"]
os.makedirs(OUT, exist_ok=True)


# ---------------------------------------------------------------- materials

def hex_lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


MATS = {}


def mat(name, color, metal=0.0, rough=0.5, coat=0.0, coat_rough=0.2, transmission=0.0, emission=None, strength=0.0, ior=1.5):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*hex_lin(color), 1.0)
    p = None
    if m.node_tree:
        p = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if p:
        def s(k, v):
            if k in p.inputs:
                p.inputs[k].default_value = v
        s("Base Color", (*hex_lin(color), 1.0))
        s("Metallic", metal)
        s("Roughness", rough)
        s("Coat Weight", coat)
        s("Coat Roughness", coat_rough)
        s("Transmission Weight", transmission)
        s("IOR", ior)
        if emission:
            s("Emission Color", (*hex_lin(emission), 1.0))
            s("Emission Strength", strength)
    MATS[name] = m
    return m


def M(name):
    """The shared material library."""
    lib = {
        # mouse
        "mouse_shell": dict(color="#2c2d33", rough=0.4, coat=0.35, coat_rough=0.3),
        "mouse_base": dict(color="#141417", rough=0.72),
        "ptfe": dict(color="#d8d5cc", rough=0.45),
        "label": dict(color="#c9c8c2", rough=0.85),
        "rubber": dict(color="#18181a", rough=0.9),
        "hub": dict(color="#34353c", rough=0.45, coat=0.2),
        "clear": dict(color="#e6eeff", rough=0.05, transmission=1.0, ior=1.49),
        "led_red": dict(color="#ff3b22", rough=0.3, emission="#ff2a12", strength=6.0),
        "cable": dict(color="#151517", rough=0.55, coat=0.2),
        "plug_black": dict(color="#18181b", rough=0.5),
        "nylon": dict(color="#e8e3d6", rough=0.55),
        "switch_body": dict(color="#121214", rough=0.5),
        "switch_plunger": dict(color="#d33a2a", rough=0.4),
        # shared electronics
        "pcb": dict(color="#ffffff", rough=0.45, coat=0.55, coat_rough=0.2),
        "pcb_edge": dict(color="#1d3325", rough=0.6),
        "ic": dict(color="#141416", rough=0.42),
        "steel": dict(color="#c6c8ce", metal=1.0, rough=0.26),
        "tin": dict(color="#d2d3d8", metal=1.0, rough=0.3),
        "gold": dict(color="#d6aa4f", metal=1.0, rough=0.22),
        "smd": dict(color="#2a2420", rough=0.6),
        "smd_cap": dict(color="#8a6a3a", rough=0.55),
        "black_gloss": dict(color="#050506", rough=0.12, coat=1.0, coat_rough=0.05),
        "flex": dict(color="#c87a2c", metal=0.2, rough=0.35),
        "b2b": dict(color="#19191c", rough=0.5),
        # phone
        "glass_black": dict(color="#050507", rough=0.06, coat=0.2, coat_rough=0.05),
        "screen": dict(color="#ffffff", rough=0.1, coat=0.15, coat_rough=0.05),
        "display_back": dict(color="#4b4139", metal=0.6, rough=0.45),
        "alu": dict(color="#a3a6ae", metal=1.0, rough=0.3),
        "alu_dark": dict(color="#5d6068", metal=0.9, rough=0.45),
        "antenna": dict(color="#2f3137", rough=0.5),
        "battery": dict(color="#ffffff", metal=0.3, rough=0.4, coat=0.5, coat_rough=0.25),
        "adhesive": dict(color="#0d0d0f", rough=0.7),
        "shield": dict(color="#c4c6cd", metal=1.0, rough=0.22),
        "speaker_black": dict(color="#121214", rough=0.6),
        "grille": dict(color="#ffffff", rough=0.5),
        "cam_body": dict(color="#1b1c20", metal=0.6, rough=0.35),
        "cam_ring": dict(color="#d0d2d8", metal=1.0, rough=0.18),
        "lens_glass": dict(color="#0a1126", metal=0.2, rough=0.02, coat=1.0, coat_rough=0.02),
        "back_glass": dict(color="#262a33", rough=0.16, coat=0.2, coat_rough=0.06),
        "bump": dict(color="#1a1d23", rough=0.22, coat=0.4, coat_rough=0.08),
        "flash": dict(color="#efe6c4", rough=0.3),
        # laptop
        "lap_alu": dict(color="#7c7f87", metal=1.0, rough=0.38),
        "lap_alu_dark": dict(color="#3c3e44", metal=0.9, rough=0.42),
        "keycap": dict(color="#101012", rough=0.62),
        "trackpad": dict(color="#5b5e66", rough=0.3, coat=0.35, coat_rough=0.2),
        "fan_black": dict(color="#151518", rough=0.5),
        "copper": dict(color="#c27b4a", metal=1.0, rough=0.28),
        "thermal": dict(color="#8e9096", rough=0.7),
        # earbud case
        "case_white": dict(color="#ecece8", rough=0.24, coat=0.6, coat_rough=0.12),
        "cradle": dict(color="#d9d9d4", rough=0.55),
        "magnet": dict(color="#aeb2ba", metal=1.0, rough=0.25),
        "led_green": dict(color="#57f287", rough=0.3, emission="#3dff7a", strength=5.0),
        "coil": dict(color="#b8703e", metal=1.0, rough=0.32),
    }
    return mat(name, **lib[name])


# ---------------------------------------------------------------- mesh building

def smooth(me, angle=35):
    try:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(angle))
    except Exception:
        for p in me.polygons:
            p.use_smooth = True


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def catmull(pts, n=10):
    P = [Vector(p) for p in pts]
    out = []
    for i in range(len(P) - 1):
        p0 = P[i - 1] if i > 0 else P[i]
        p1, p2 = P[i], P[i + 1]
        p3 = P[i + 2] if i + 2 < len(P) else P[i + 1]
        for k in range(n):
            t = k / n
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-1])
    return out


def tangents(path):
    return [(path[min(len(path) - 1, i + 1)] - path[max(0, i - 1)]).normalized() for i in range(len(path))]


def rrect(w, h, r, cx=0.0, cy=0.0, seg=8):
    """Rounded rectangle outline, counter-clockwise."""
    r = max(0.01, min(r, w / 2 - 0.01, h / 2 - 0.01))
    pts = []
    for sx, sy, a0 in [(1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)]:
        ccx, ccy = cx + sx * (w / 2 - r), cy + sy * (h / 2 - r)
        for k in range(seg + 1):
            a = math.radians(a0 + 90 * k / seg)
            pts.append((ccx + r * math.cos(a), ccy + r * math.sin(a)))
    return pts


def inset(pts, d):
    """Offset a convex CCW outline inward by d."""
    n = len(pts)
    out = []
    for i in range(n):
        a, b = Vector(pts[i - 1]), Vector(pts[(i + 1) % n])
        t = (b - a).normalized()
        nrm = Vector((t.y, -t.x))  # outward for CCW
        p = Vector(pts[i]) - nrm * d
        out.append((p.x, p.y))
    return out


def clip_y(pts, ymax):
    """Clip a polygon to y <= ymax (Sutherland-Hodgman, one edge)."""
    out = []
    n = len(pts)
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        ina, inb = a[1] <= ymax, b[1] <= ymax
        if ina:
            out.append(a)
        if ina != inb:
            t = (ymax - a[1]) / (b[1] - a[1])
            out.append((a[0] + (b[0] - a[0]) * t, ymax))
    return out


class B:
    """One part's mesh under construction: a bmesh plus its material list."""

    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.mats = []

    def mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def tag(self, faces, m):
        i = self.mi(m)
        for f in faces:
            f.material_index = i
        return faces

    def faces_of(self, verts):
        return list({f for v in verts for f in v.link_faces})

    def box(self, size, loc, m, rot=None, bevel=0.0, seg=3):
        S = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        Mx = Matrix.Translation(Vector(loc)) @ (rot or Matrix.Identity(4)) @ S
        verts = bmesh.ops.create_cube(self.bm, size=1.0, matrix=Mx)["verts"]
        faces = self.tag(self.faces_of(verts), m)
        if bevel > 0:
            edges = list({e for v in verts for e in v.link_edges})
            res = bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
            self.tag(res.get("faces", []), m)
        return faces

    def cyl(self, r, depth, loc, m, rot=None, seg=40, r2=None):
        Mx = Matrix.Translation(Vector(loc)) @ (rot or Matrix.Identity(4))
        verts = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=depth, matrix=Mx)["verts"]
        return self.tag(self.faces_of(verts), m)

    def lathe(self, prof, m, Mx=None, seg=48):
        """Revolve (r, z) points around Z. A point with r == 0 becomes a pole."""
        Mx = Mx or Matrix.Identity(4)
        bm = self.bm
        rings = []
        for r, z in prof:
            if r < 1e-6:
                rings.append([bm.verts.new(Mx @ Vector((0, 0, z)))])
            else:
                rings.append([bm.verts.new(Mx @ Vector((r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), z))) for k in range(seg)])
        faces = []
        for a, b in zip(rings, rings[1:]):
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                faces += [bm.faces.new((a[0], b[k], b[(k + 1) % seg])) for k in range(seg)]
            elif len(b) == 1:
                faces += [bm.faces.new((a[k], a[(k + 1) % seg], b[0])) for k in range(seg)]
            else:
                faces += [bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k])) for k in range(seg)]
        if len(rings[0]) > 1:
            faces.append(bm.faces.new(list(reversed(rings[0]))))
        if len(rings[-1]) > 1:
            faces.append(bm.faces.new(rings[-1]))
        return self.tag(faces, m)

    def torus(self, R, r, Mx, m, seg=48, rseg=12):
        bm = self.bm
        grid = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            row = []
            for j in range(rseg):
                b = 2 * math.pi * j / rseg
                row.append(bm.verts.new(Mx @ Vector(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))))
            grid.append(row)
        faces = []
        for i in range(seg):
            for j in range(rseg):
                faces.append(bm.faces.new((grid[i][j], grid[(i + 1) % seg][j], grid[(i + 1) % seg][(j + 1) % rseg], grid[i][(j + 1) % rseg])))
        return self.tag(faces, m)

    def prism(self, pts, z0, z1, m_side, m_top=None, m_bot=None):
        bm = self.bm
        n = len(pts)
        bot = [bm.verts.new((x, y, z0)) for x, y in pts]
        top = [bm.verts.new((x, y, z1)) for x, y in pts]
        fb = bm.faces.new(list(reversed(bot)))
        ft = bm.faces.new(top)
        sides = [bm.faces.new((bot[i], bot[(i + 1) % n], top[(i + 1) % n], top[i])) for i in range(n)]
        self.tag(sides, m_side)
        self.tag([ft], m_top or m_side)
        self.tag([fb], m_bot or m_side)
        return fb, ft, sides

    def ring_prism(self, outer, inner, z0, z1, m):
        bm = self.bm
        n = len(outer)
        ob = [bm.verts.new((x, y, z0)) for x, y in outer]
        ot = [bm.verts.new((x, y, z1)) for x, y in outer]
        ib = [bm.verts.new((x, y, z0)) for x, y in inner]
        it = [bm.verts.new((x, y, z1)) for x, y in inner]
        faces = []
        for i in range(n):
            j = (i + 1) % n
            faces.append(bm.faces.new((ob[i], ob[j], ot[j], ot[i])))
            faces.append(bm.faces.new((ib[j], ib[i], it[i], it[j])))
            faces.append(bm.faces.new((ot[i], ot[j], it[j], it[i])))
            faces.append(bm.faces.new((ob[j], ob[i], ib[i], ib[j])))
        return self.tag(faces, m)

    def sweep_rect(self, path, side, width, thick, m):
        bm = self.bm
        T = tangents(path)
        rings = []
        for p, t in zip(path, T):
            s = (Vector(side) - t * Vector(side).dot(t)).normalized()
            nrm = t.cross(s)
            rings.append([bm.verts.new(p + s * width / 2 * sx + nrm * thick / 2 * sy) for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]])
        faces = []
        for a, b in zip(rings, rings[1:]):
            for k in range(4):
                faces.append(bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k])))
        faces.append(bm.faces.new(list(reversed(rings[0]))))
        faces.append(bm.faces.new(rings[-1]))
        return self.tag(faces, m)

    def sweep_circle(self, path, r, m, seg=18):
        bm = self.bm
        T = tangents(path)
        ref = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
        N = (ref - T[0] * ref.dot(T[0])).normalized()
        rings = []
        for p, t in zip(path, T):
            N = (N - t * N.dot(t)).normalized()
            Bv = t.cross(N)
            rings.append([bm.verts.new(p + (N * math.cos(2 * math.pi * k / seg) + Bv * math.sin(2 * math.pi * k / seg)) * r) for k in range(seg)])
        faces = []
        for a, b in zip(rings, rings[1:]):
            for k in range(seg):
                faces.append(bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k])))
        faces.append(bm.faces.new(list(reversed(rings[0]))))
        faces.append(bm.faces.new(rings[-1]))
        return self.tag(faces, m)

    def sphere(self, r, loc, m, scale=(1, 1, 1), seg=32, rings=16):
        Mx = Matrix.Translation(Vector(loc)) @ Matrix.Diagonal((*scale, 1.0))
        verts = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=rings, radius=r, matrix=Mx)["verts"]
        return self.tag(self.faces_of(verts), m)

    def planar_uv(self, faces, flip_u=False):
        """Project the faces onto XY, stretched to their own bounds (v stored flipped for three's CanvasTexture)."""
        vs = {v for f in faces for v in f.verts}
        if not vs:
            return
        x0, x1 = min(v.co.x for v in vs), max(v.co.x for v in vs)
        y0, y1 = min(v.co.y for v in vs), max(v.co.y for v in vs)
        for f in faces:
            for lp in f.loops:
                u = (lp.vert.co.x - x0) / max(1e-6, x1 - x0)
                v = (lp.vert.co.y - y0) / max(1e-6, y1 - y0)
                lp[self.uv].uv = (1 - u if flip_u else u, 1 - v)

    def obj(self, name, angle=35, recalc=True):
        if recalc:
            bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        smooth(me, angle)
        return link(bpy.data.objects.new(name, me))


def bake(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.clear()
    old = o.data
    o.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)


def bevel(o, w, seg=3, angle=30):  # noqa: E302
    md = o.modifiers.new("bevel", "BEVEL")
    md.width = w
    md.segments = seg
    md.limit_method = "ANGLE"
    md.angle_limit = math.radians(angle)
    bake(o)
    smooth(o.data, 35)


def solidify(o, t):
    md = o.modifiers.new("solid", "SOLIDIFY")
    md.thickness = t
    md.offset = -1
    md.use_even_offset = True
    bake(o)


def cut(o, cutter):
    md = o.modifiers.new("cut", "BOOLEAN")
    md.operation = "DIFFERENCE"
    md.object = cutter
    try:
        md.solver = "EXACT"
        md.use_self = True
        md.use_hole_tolerant = True
    except Exception:
        pass
    n0 = len(o.data.vertices)
    bake(o)
    print(f"cut {o.name}: {n0} -> {len(o.data.vertices)} verts")
    bpy.data.objects.remove(cutter, do_unlink=True)
    smooth(o.data, 35)


def join(objs, name):
    base = objs[0]
    if len(objs) > 1:
        with bpy.context.temp_override(active_object=base, object=base, selected_objects=objs, selected_editable_objects=objs):
            bpy.ops.object.join()
    base.name = name
    base.data.name = name
    return base


def finish(o, kind, layer, rotate_up=False, **props):
    """Bake the part's frame: optional stand-up rotation, origin at the centre of its bounds, custom props.
    Extra props the app reads: hint (words a part name may use for it), outer (shown even when no part
    claims it), pair (the node it belongs with), hinge (swings on the model's hinge)."""
    if rotate_up:
        o.data.transform(Matrix.Rotation(math.radians(90), 4, "X"))
    vs = [v.co for v in o.data.vertices]
    mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    c = (mn + mx) / 2
    o.data.transform(Matrix.Translation(-c))
    o.location = c
    o["kind"] = kind
    o["layer"] = layer
    for k, v in props.items():
        o[k] = v
    return o


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)
    for cu in list(bpy.data.curves):
        bpy.data.curves.remove(cu)


def export(path):
    kw = dict(filepath=path, export_format="GLB", export_apply=True, export_yup=True, export_extras=True,
              export_cameras=False, export_lights=False, export_texcoords=True, export_normals=True, use_selection=False)
    while True:
        try:
            bpy.ops.export_scene.gltf(**kw)
            return
        except TypeError as e:
            bad = next((k for k in list(kw) if k != "filepath" and k in str(e)), None)
            if not bad:
                raise
            print("export: dropping unsupported option", bad)
            kw.pop(bad)


rot_x = lambda deg: Matrix.Rotation(math.radians(deg), 4, "X")
rot_y = lambda deg: Matrix.Rotation(math.radians(deg), 4, "Y")
rot_z = lambda deg: Matrix.Rotation(math.radians(deg), 4, "Z")


def sstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ================================================================ MOUSE
# 62 wide (X) x 115 long (Y, front at -Y) x 38 tall (Z), centred on the origin.

L2, W2 = 57.5, 31.0
Z0, ZB = -19.0, -15.6          # bottom of the base, rim where the shell sits
HS = ZB * -1 + 19.0            # shell height from rim to peak (34.6)
HUMP = Vector((0.0, 10.0))     # the palm hump sits behind the middle
NEXP = 2.6                     # superellipse exponent of the footprint


def outline(th):
    c, s = math.cos(th), math.sin(th)
    y = L2 * math.copysign(abs(s) ** (2 / NEXP), s)
    f = 0.82 + 0.18 * sstep(-L2, 8, y) - 0.07 * sstep(8, L2, y)  # narrow nose, wide palm, softer tail
    x = W2 * f * math.copysign(abs(c) ** (2 / NEXP), c)
    return Vector((x, y))


def shell_z(r, y):
    dome = max(0.0, 1 - r ** 2.6) ** 0.5
    prof = 0.66 + 0.34 * math.exp(-((y - 10) / 46) ** 2)
    return ZB + HS * dome * prof


def footprint(S=128):
    return [tuple(outline(2 * math.pi * j / S)) for j in range(S)]


def mouse_top_at(y):
    """Outer surface height on the centre line at y (front half)."""
    r = (HUMP.y - y) / (HUMP.y + L2)
    return shell_z(r, y)


WHEEL_Y = -35.0
WHEEL_R = 10.0
WHEEL_Z = mouse_top_at(WHEEL_Y) - WHEEL_R + 2.6   # the tyre pokes 2.6 mm out of its slot
BOARD_Z0, BOARD_Z1 = ZB + 2.8, ZB + 4.4


def mouse_shell():
    R, S = 44, 128
    bm = bmesh.new()
    outl = [outline(2 * math.pi * j / S) for j in range(S)]
    pole = bm.verts.new((HUMP.x, HUMP.y, shell_z(0, HUMP.y)))
    rings = []
    for i in range(1, R + 1):
        r = math.sin(i / R * math.pi / 2)
        ring = []
        for j in range(S):
            P = HUMP + (outl[j] - HUMP) * r
            ring.append(bm.verts.new((P.x, P.y, shell_z(r, P.y))))
        rings.append(ring)
    for j in range(S):
        bm.faces.new((pole, rings[0][j], rings[0][(j + 1) % S]))
    for a, b in zip(rings, rings[1:]):
        for j in range(S):
            bm.faces.new((a[j], b[j], b[(j + 1) % S], a[(j + 1) % S]))
    me = bpy.data.meshes.new("shell")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M("mouse_shell"))
    smooth(me, 60)
    o = link(bpy.data.objects.new("shell", me))
    solidify(o, 1.6)

    # button split: a centre slit from the nose back to the wheel, and a curved seam across the top
    cutters = B()
    cutters.box((1.0, 46, 40), (0, -37, ZB + 12 + 20), M("mouse_shell"))
    seam = [Vector((x, -13 + 0.006 * x * x, (ZB + 19 + 40) / 2)) for x in [i * 2.5 - 42.5 for i in range(35)]]
    cutters.sweep_rect(seam, (0, 0, 1), 40 - (ZB + 19), 0.9, M("mouse_shell"))
    cutters.box((9.6, 22, 40), (0, WHEEL_Y, WHEEL_Z + 20), M("mouse_shell"), bevel=3.0, seg=4)  # wheel slot
    cutters.cyl(2.3, 16, (0, -57, ZB + 2.3), M("mouse_shell"), rot=rot_x(90))                  # cable notch
    cut(o, cutters.obj("cutters"))
    return finish(o, "shell-dome", 7)


def mouse_base():
    pts = footprint()
    b = B()
    fb, ft, sides = b.prism(pts, Z0, ZB, M("mouse_base"))
    o = b.obj("base_plate")
    bevel(o, 1.1, 3)
    # sensor window
    w = B()
    w.box((8.4, 12.4, 10), (0, -4, Z0), M("mouse_base"), bevel=2.0, seg=3)
    cut(o, w.obj("window"))

    d = B()
    # a lip the shell sits over, and three posts that hold the board
    d.ring_prism(inset(pts, 1.9), inset(pts, 3.1), ZB - 0.01, ZB + 2.2, M("mouse_base"))
    for x, y in [(-17, -18), (17, -18), (0, 22)]:
        d.cyl(2.1, BOARD_Z0 - ZB, (x, y, (ZB + BOARD_Z0) / 2), M("mouse_base"), seg=24)
    # glide feet, screw cover and the label underneath
    d.prism(rrect(26, 4.2, 2.1, 0, -46, 8), Z0 - 0.45, Z0 + 0.01, M("ptfe"))
    d.prism(rrect(28, 5.0, 2.5, 0, 46, 8), Z0 - 0.45, Z0 + 0.01, M("ptfe"))
    d.cyl(2.6, 0.2, (0, 30, Z0 - 0.05), M("black_gloss"), seg=32)
    d.prism(rrect(24, 13, 2.0, 0, 14, 6), Z0 - 0.08, Z0 + 0.01, M("label"))
    extra = d.obj("base_detail")
    return finish(join([o, extra], "base_plate"), "shell-base", 0)


def board_outline():
    return clip_y(inset(footprint(96), 5.0), 26.0)


def mouse_board(rng):
    pts = board_outline()
    b = B()
    fb, ft, _ = b.prism(pts, BOARD_Z0, BOARD_Z1, M("pcb_edge"), m_top=M("pcb"))
    b.planar_uv([ft])
    top = BOARD_Z1
    # MCU, crystal, connector for the cable, a few bigger parts
    b.box((6.5, 6.5, 0.9), (-9, 6, top + 0.45), M("ic"))
    for i in range(7):
        b.box((0.35, 0.8, 0.2), (-9 - 3.6, 6 - 2.7 + i * 0.9, top + 0.1), M("tin"))
        b.box((0.35, 0.8, 0.2), (-9 + 3.6, 6 - 2.7 + i * 0.9, top + 0.1), M("tin"))
    b.box((9.4, 3.6, 3.0), (10, 12, top + 1.5), M("steel"), bevel=1.2, seg=4)
    b.box((8.6, 5.4, 5.2), (-13, -36, top + 2.6), M("nylon"), bevel=0.4, seg=2)
    for i in range(4):
        b.box((0.6, 0.6, 4.2), (-15.4 + i * 1.6, -35.0, top + 3.0), M("tin"))
    b.cyl(2.5, 5.5, (14, -4, top + 2.75), M("hub"), seg=28)
    b.cyl(2.5, 0.15, (14, -4, top + 5.55), M("steel"), seg=28)
    b.box((4.2, 2.6, 1.2), (-6, 20, top + 0.6), M("ic"))
    avoid = [(-9, 6, 9, 9), (10, 12, 11, 6), (-13, -36, 10, 7), (14, -4, 7, 7), (-6, 20, 6, 4), (0, WHEEL_Y, 14, 14),
             (14, -38, 8, 15), (-14, -38, 8, 15)]
    placed = 0
    while placed < 46:
        x, y = rng.uniform(-22, 22), rng.uniform(-44, 22)
        if any(abs(x - ax) < aw / 2 + 1 and abs(y - ay) < ah / 2 + 1 for ax, ay, aw, ah in avoid):
            continue
        rot = rot_z(90 if rng.random() > 0.5 else 0)
        b.box((1.6, 0.8, 0.5), (x, y, top + 0.25), M("smd_cap" if rng.random() > 0.7 else "smd"), rot=rot)
        placed += 1
    o = b.obj("controller_board")
    return finish(o, "board", 2)


def microswitch(b, x, y):
    top = BOARD_Z1
    b.box((5.8, 12.8, 6.4), (x, y, top + 3.2), M("switch_body"), bevel=0.35, seg=2)
    b.box((2.4, 2.4, 1.4), (x, y - 2.4, top + 6.4 + 0.6), M("switch_plunger"), bevel=0.3, seg=2)
    for k in (-1, 0, 1):
        b.box((0.7, 0.4, 3.0), (x, y + k * 4.5, top - 1.0), M("tin"))


def mouse_switches():
    b = B()
    microswitch(b, -14, -38)
    microswitch(b, 14, -38)
    return finish(b.obj("micro_switches"), "switch", 3)


def mouse_wheel():
    b = B()
    Mx = Matrix.Translation((0, WHEEL_Y, WHEEL_Z)) @ rot_y(90)
    tyre = [(0, -3.2), (6.8, -3.2), (8.6, -3.25), (9.5, -3.0), (9.95, -2.2), (10.05, 0), (9.95, 2.2), (9.5, 3.0), (8.6, 3.25), (6.8, 3.2), (0, 3.2)]
    b.lathe(tyre, M("rubber"), Mx, seg=64)
    for i in range(32):
        a = 2 * math.pi * i / 32
        p = Vector((0, WHEEL_Y + math.cos(a) * 9.9, WHEEL_Z + math.sin(a) * 9.9))
        b.box((5.2, 0.9, 0.7), p, M("rubber"), rot=rot_x(math.degrees(a) - 90), bevel=0.2, seg=1)
    b.lathe([(0, 3.25), (6.6, 3.25), (6.6, 3.6), (0, 3.6)], M("hub"), Mx, seg=48)
    b.lathe([(0, -3.6), (6.6, -3.6), (6.6, -3.25), (0, -3.25)], M("hub"), Mx, seg=48)
    b.cyl(1.0, 17, (1.0, WHEEL_Y, WHEEL_Z), M("steel"), rot=rot_y(90), seg=20)
    # encoder on the right, yoke on the left, both standing on the board
    b.box((5.4, 7.0, 7.4), (8.2, WHEEL_Y, WHEEL_Z - 0.6), M("steel"), bevel=0.4, seg=2)
    b.box((5.6, 6.0, WHEEL_Z - 3.7 - BOARD_Z1), (8.2, WHEEL_Y, (BOARD_Z1 + WHEEL_Z - 3.7) / 2), M("pcb_edge"))
    for k in (-1, 0, 1):
        b.box((0.6, 0.5, 2.6), (8.2 + k * 1.8, WHEEL_Y + 3.2, BOARD_Z1 - 0.6), M("tin"))
    b.box((1.4, 8.0, WHEEL_Z + 1.5 - BOARD_Z1), (-4.8, WHEEL_Y, (BOARD_Z1 + WHEEL_Z + 1.5) / 2), M("switch_body"), bevel=0.4, seg=2)
    return finish(b.obj("scroll_wheel"), "wheel", 4)


def mouse_sensor():
    b = B()
    z = BOARD_Z0
    b.box((9.0, 12.0, 2.6), (0, -4, z - 1.3), M("ic"), bevel=0.3, seg=2)
    for i in range(4):
        for sx in (-1, 1):
            b.box((1.6, 0.6, 0.4), (sx * 5.0, -4 - 4.2 + i * 2.8, z - 0.4), M("tin"))
    # clear light guide and lens that sit in the base window
    b.box((10.5, 15.0, 2.6), (0, -4, ZB - 1.7), M("clear"), bevel=0.8, seg=3)
    b.lathe([(0, 0), (2.2, 0), (2.0, -0.9), (1.2, -1.4), (0, -1.55)], M("clear"), Matrix.Translation((0, -2.5, ZB - 3.0)), seg=36)
    # the red illumination LED
    b.lathe([(0, 0), (1.5, 0), (1.5, 2.4), (1.2, 3.0), (0, 3.2)], M("led_red"), Matrix.Translation((4.6, -10.5, ZB - 0.6)) @ rot_x(180), seg=28)
    return finish(b.obj("optical_sensor"), "lens", 1)


def mouse_cable():
    b = B()
    ctrl = [(0, -47, ZB + 2.3), (0, -57.5, ZB + 2.3), (0, -65, ZB + 1.0), (-3, -74, ZB - 1.6), (-12, -82, ZB - 2.8), (-26, -86, ZB - 3.0), (-38, -86, ZB - 3.0)]
    path = catmull(ctrl, 12)
    b.sweep_circle(path, 1.7, M("cable"), seg=20)
    # strain relief where it leaves the shell
    b.lathe([(0, 0), (2.7, 0), (2.6, 3.0), (2.15, 8.0), (0, 8.0)], M("cable"), Matrix.Translation((0, -56.5, ZB + 2.2)) @ rot_x(90), seg=28)
    # USB-A plug
    end = Vector(ctrl[-1])
    b.box((16, 12.5, 7.0), (end.x - 8, end.y, end.z), M("plug_black"), bevel=1.6, seg=3)
    b.box((12, 12.2, 4.6), (end.x - 16 - 6, end.y, end.z), M("steel"), bevel=0.25, seg=1)
    b.box((0.2, 10.6, 3.0), (end.x - 28.05, end.y, end.z), M("black_gloss"))
    b.box((10, 9.6, 1.6), (end.x - 22.5, end.y, end.z - 0.7), M("nylon"))
    return finish(b.obj("usb_cable"), "cable", 2)


def build_mouse():
    clear_scene()
    rng = random.Random(7)
    mouse_wheel()
    mouse_board(rng)
    mouse_switches()
    mouse_cable()
    mouse_sensor()
    mouse_shell()
    mouse_base()
    export(os.path.join(OUT, "mouse.glb"))


# ================================================================ PHONE
# Modelled face-up: 71 wide (X) x 143 tall (Y) x 8 thick (Z, screen at +Z). Stood upright on export.

PW, PH, PR = 71.0, 143.0, 9.0
CAM = (-22.0, 54.0)
LENS_Y = (CAM[1] - 5.6, CAM[1] + 5.6)


def phone_screen():
    b = B()
    fb, ft, _ = b.prism(rrect(PW - 0.4, PH - 0.4, PR - 0.2, seg=12), 2.6, 4.0, M("glass_black"), m_bot=M("display_back"))
    bmesh.ops.inset_region(b.bm, faces=[ft], thickness=2.0, depth=0.0, use_even_offset=True)
    b.tag([ft], M("screen"))
    b.planar_uv([ft])
    o = b.obj("display")
    bevel(o, 0.45, 3)

    d = B()
    d.cyl(1.6, 0.06, (0, PH / 2 - 7.5, 4.0), M("black_gloss"), seg=32)
    d.box((10, 0.9, 0.06), (0, PH / 2 - 2.2, 4.0), M("antenna"), bevel=0.02, seg=1)
    # display flex folding round the bottom edge onto the back of the panel
    arc = [Vector((0, -66.5 + 1.25 * math.cos(math.radians(a)), 1.3 + 1.25 * math.sin(math.radians(a)))) for a in range(90, 271, 15)]
    path = [Vector((0, -58, 2.55))] + arc + [Vector((0, -56, 0.05))]
    d.sweep_rect(path, (1, 0, 0), 18, 0.14, M("flex"))
    d.box((7, 3.2, 0.8), (0, -56.5, -0.4), M("b2b"))
    return finish(join([o, d.obj("display_detail")], "display"), "screen", 4, rotate_up=True)


def phone_frame():
    b = B()
    b.ring_prism(rrect(PW, PH, PR, seg=12), rrect(PW - 3.2, PH - 3.2, PR - 1.6, seg=12), -3.1, 2.6, M("alu"))
    o = b.obj("frame")
    bevel(o, 0.5, 3)
    c = B()
    c.box((9.2, 8, 3.4), (0, -PH / 2, -1.75), M("alu"), bevel=1.5, seg=3)
    for i in range(6):
        c.cyl(0.65, 8, (12.5 + i * 2.2, -PH / 2, -1.2), M("alu"), rot=rot_x(90), seg=16)
    c.cyl(0.6, 8, (-14, -PH / 2, -1.2), M("alu"), rot=rot_x(90), seg=16)
    cut(o, c.obj("frame_cuts"))

    d = B()
    d.prism(rrect(PW - 3.1, PH - 3.1, PR - 1.55, seg=12), 1.9, 2.5, M("alu_dark"))
    d.box((1.0, 9, 2.4), (PW / 2 + 0.3, 22, -0.25), M("alu"), bevel=0.45, seg=3)
    d.box((1.0, 18, 2.4), (PW / 2 + 0.3, 42, -0.25), M("alu"), bevel=0.45, seg=3)
    for sx in (-1, 1):
        for y in (-58, 58):
            d.box((1.9, 1.0, 5.72), (sx * 34.7, y, -0.25), M("antenna"))
    return finish(join([o, d.obj("frame_detail")], "mid_frame"), "frame", 3, rotate_up=True)


def phone_battery():
    b = B()
    fb, ft, sides = b.prism(rrect(60, 76, 3.2, 0, -14, 8), -2.9, 1.5, M("battery"))
    b.planar_uv([fb, ft] + sides, flip_u=True)
    o = b.obj("battery")
    bevel(o, 1.2, 4)
    d = B()
    d.box((42, 2.8, 1.6), (0, 25.4, -0.8), M("pcb_edge"))
    for x in (-10, 10):
        d.box((4, 2.4, 0.2), (x, 26.2, -1.7), M("tin"))
    d.sweep_rect([Vector((14, 25, -1.9)), Vector((14, 31, -1.9)), Vector((14, 36.5, -1.9))], (1, 0, 0), 7, 0.12, M("flex"))
    d.box((8, 3.4, 0.9), (14, 38.2, -1.75), M("b2b"))
    for x in (-16, 16):
        d.box((7, 9, 0.12), (x, -56.5, -2.95), M("adhesive"))
    return finish(join([o, d.obj("battery_detail")], "battery"), "battery", 2, rotate_up=True)


def phone_board(rng):
    b = B()
    fb, ft, _ = b.prism(rrect(66, 33, 3, 0, 52, 6), -0.4, 0.5, M("pcb_edge"), m_bot=M("pcb"))
    b.planar_uv([fb], flip_u=True)
    o = b.obj("logic_board")
    h = B()
    h.box((13.4, 23.4, 6), (CAM[0], CAM[1], 0), M("pcb_edge"), bevel=2.5, seg=3)
    cut(o, h.obj("cam_hole"))

    d = B()
    z = -0.4
    d.box((22, 20, 1.3), (2, 52, z - 0.65), M("shield"), bevel=0.35, seg=2)
    d.box((12, 12, 1.1), (23, 58, z - 0.55), M("shield"), bevel=0.3, seg=2)
    d.box((7, 7, 0.8), (23, 42.5, z - 0.4), M("ic"))
    d.box((5, 4, 0.7), (10, 66, z - 0.35), M("ic"))
    for x, y in [(-8, 64.5), (14, 38.2)]:
        d.box((9, 3.4, 1.0), (x, y, z - 0.5), M("b2b"))
        d.box((8, 2.2, 0.1), (x, y, z - 1.02), M("gold"))
    for x, y in [(-12, 46), (-10, 60), (28, 49), (30, 66), (-6, 40)]:
        d.cyl(0.6, 0.06, (x, y, z - 0.03), M("gold"), seg=16)
    avoid = [(2, 52, 24, 22), (23, 58, 14, 14), (23, 42.5, 9, 9), (10, 66, 7, 6), (-8, 64.5, 11, 5), (14, 38.2, 11, 5), (CAM[0], CAM[1], 16, 26)]
    placed = 0
    while placed < 70:
        x, y = rng.uniform(-31, 31), rng.uniform(37.5, 67)
        if any(abs(x - ax) < aw / 2 + 0.6 and abs(y - ay) < ah / 2 + 0.6 for ax, ay, aw, ah in avoid):
            continue
        d.box((1.0, 0.5, 0.35), (x, y, z - 0.17), M("smd_cap" if rng.random() > 0.7 else "smd"), rot=rot_z(90 if rng.random() > 0.5 else 0))
        placed += 1
    # bottom daughter board with the USB-C port, joined by a long flex along the right edge
    fb2, _, _ = d.prism(rrect(24, 11, 2, 0, -63, 6), -2.2, -1.3, M("pcb_edge"), m_bot=M("pcb"))
    d.planar_uv([fb2], flip_u=True)
    d.box((8.9, 7.2, 3.1), (0, -68.4, -1.75), M("steel"), bevel=1.4, seg=3)
    d.box((7.6, 0.3, 2.0), (0, -71.95, -1.75), M("black_gloss"), bevel=0.9, seg=2)
    d.sweep_rect([Vector((31.8, -57, -1.0)), Vector((31.8, 0, -1.0)), Vector((31.8, 35.5, -1.0))], (1, 0, 0), 3.4, 0.12, M("flex"))
    return finish(join([o, d.obj("board_detail")], "logic_board"), "board", 2, rotate_up=True)


def phone_speaker():
    b = B()
    b.box((15, 9, 3.4), (21, -63.5, -1.0), M("speaker_black"), bevel=0.6, seg=3)
    g = b.box((11, 5.5, 0.12), (21, -63.5, -2.76), M("grille"))
    b.planar_uv(g)
    b.box((6, 2, 1.2), (21, -68.6, -1.2), M("speaker_black"))
    for x in (16, 26):
        b.box((1.6, 2.4, 0.1), (x, -60.4, -2.75), M("gold"))
    return finish(b.obj("loudspeaker"), "speaker", 2, rotate_up=True)


def phone_mic():
    b = B()
    b.box((7, 5, 2.2), (-20, -64, -1.4), M("rubber"), bevel=0.8, seg=3)
    b.box((3.4, 2.6, 1.0), (-20, -64, -2.6), M("steel"), bevel=0.25, seg=2)
    b.sweep_rect([Vector((-20, -61.5, -1.9)), Vector((-20, -58.5, -1.9)), Vector((-13, -58, -1.9))], (0, 0, 1), 3, 0.12, M("flex"))
    return finish(b.obj("microphone"), "mic", 2, rotate_up=True)


def phone_camera():
    b = B()
    b.box((12.5, 23, 4.2), (CAM[0], CAM[1], -1.3), M("cam_body"), bevel=0.8, seg=3)
    for y in LENS_Y:
        b.cyl(4.1, 1.7, (CAM[0], y, -4.25), M("cam_ring"), seg=48)
        b.cyl(3.4, 0.08, (CAM[0], y, -5.13), M("black_gloss"), seg=48)
        b.lathe([(0, 0), (2.9, 0), (2.6, -0.45), (1.6, -0.85), (0, -1.0)], M("lens_glass"), Matrix.Translation((CAM[0], y, -5.1)), seg=48)
        b.torus(3.0, 0.12, Matrix.Translation((CAM[0], y, -5.16)), M("cam_ring"), seg=48, rseg=8)
    b.sweep_rect([Vector((CAM[0], 42.4, -1.2)), Vector((CAM[0], 39.0, -1.2)), Vector((-13.5, 38.6, -1.2))], (0, 0, 1), 5, 0.12, M("flex"))
    b.box((6, 3, 1.0), (-12.5, 38.6, -1.5), M("b2b"))
    return finish(b.obj("rear_camera"), "camera", 1, rotate_up=True)


def phone_back():
    b = B()
    b.prism(rrect(PW, PH, PR, seg=12), -4.0, -3.1, M("back_glass"))
    o = b.obj("back_cover")
    bevel(o, 0.85, 6)
    p = B()
    p.prism(rrect(15, 27, 4.5, CAM[0], CAM[1], 8), -5.0, -3.6, M("bump"))
    bump = p.obj("bump")
    bevel(bump, 0.45, 3)
    o = join([o, bump], "back_cover")
    h = B()
    for y in LENS_Y:
        h.cyl(4.15, 4, (CAM[0], y, -4.5), M("bump"), seg=48)
    cut(o, h.obj("lens_holes"))
    d = B()
    for y in LENS_Y:
        d.torus(4.35, 0.32, Matrix.Translation((CAM[0], y, -5.02)), M("cam_ring"), seg=48, rseg=10)
    d.cyl(1.5, 0.2, (-11.5, 64, -4.05), M("flash"), seg=32)
    d.cyl(0.4, 0.06, (-11.5, 59, -4.02), M("black_gloss"), seg=12)
    return finish(join([o, d.obj("back_detail")], "back_cover"), "shell", 0, rotate_up=True)


def build_phone():
    clear_scene()
    rng = random.Random(11)
    phone_screen()
    phone_camera()
    phone_battery()
    phone_board(rng)
    phone_speaker()
    phone_mic()
    phone_frame()
    phone_back()
    export(os.path.join(OUT, "phone.glb"))


# ================================================================ LAPTOP
# Base: 304 wide (X) x 212 deep (Y, front at -Y) x 14 thick (Z), centred on the origin.
# The lid is modelled lying flat behind the base (opened to 180 degrees, screen up). Its nodes carry
# hinge=1: the app swings them up about the hinge axis (parallel to X through LPIV) so the laptop rests
# open, and lets them fall flat as the parts spread.

LW, LD, LR = 304.0, 212.0, 9.0
LZ0, LZ1 = -7.0, 7.0
LPIV = (106.3, 3.0)                   # hinge axis: y, z
LID_D = 208.0
LID_C = 108.6 + LID_D / 2             # lid centre (y) when flat
KB = (0.0, 30.0, 270.0, 108.0)        # keyboard well: cx, cy, w, h
TP = (0.0, -60.0, 128.0, 80.0)        # trackpad
CPU = (-20.0, 62.0)
FAN = (100.0, 60.0, 27.0)             # blower: cx, cy, r
BZ1 = -2.2                            # top of the main board


def lap_bottom():
    b = B()
    b.prism(rrect(LW, LD, LR, seg=12), LZ0, LZ0 + 1.0, M("lap_alu"))
    o = b.obj("bottom_cover")
    bevel(o, 0.7, 3)
    d = B()
    # rubber feet, screws round the edge, intake vents along the back
    for sx in (-1, 1):
        for y in (-84, 84):
            d.prism(rrect(30 if y > 0 else 20, 6, 3, sx * 118, y, 6), LZ0 - 0.9, LZ0 + 0.01, M("rubber"))
    for x, y in [(-146, -98), (146, -98), (-146, 98), (146, 98), (-70, -101), (70, -101), (-70, 101), (70, 101), (0, 101), (0, -101)]:
        d.cyl(1.4, 0.3, (x, y, LZ0 - 0.1), M("lap_alu_dark"), seg=20)
        d.box((1.6, 0.35, 0.05), (x, y, LZ0 - 0.27), M("black_gloss"))
    for cx, w in [(0, 190), (-126, 40), (126, 40)]:
        d.planar_uv(d.box((w, 6, 0.1), (cx, 88, LZ0 - 0.04), M("grille")))
    return finish(join([o, d.obj("bottom_detail")], "bottom_cover"), "shell", 0, outer=1,
                  hint="bottom base lower underside enclosure chassis d-cover plate cover")


def lap_deck():
    outer = rrect(LW, LD, LR, seg=12)
    b = B()
    b.prism(outer, LZ0 + 1.0, LZ1, M("lap_alu"))
    o = b.obj("top_case")
    bevel(o, 1.1, 3)
    c = B()
    c.prism(inset(outer, 1.6), LZ0 + 0.5, LZ1 - 1.2, M("lap_alu"))                    # hollow inside
    kx, ky, kw, kh = KB
    c.prism(rrect(kw, kh, 3.0, kx, ky, 6), LZ1 - 0.8, LZ1 + 2, M("lap_alu"))           # keyboard well
    tx, ty, tw, th = TP
    c.prism(rrect(tw + 0.8, th + 0.8, 6.4, tx, ty, 8), LZ1 - 3, LZ1 + 2, M("lap_alu"))  # trackpad opening
    c.box((64, 10, 4), (0, -LD / 2, LZ1 + 0.75), M("lap_alu"), bevel=2.5, seg=4)        # thumb scoop
    for y in (40, 54):
        c.box((8, 8.9, 3.2), (-LW / 2, y, 0.5), M("lap_alu"), bevel=1.4, seg=3)         # USB-C
    c.cyl(1.8, 8, (-LW / 2, 70, 0.5), M("lap_alu"), rot=rot_y(90), seg=24)              # headphone jack
    cut(o, c.obj("deck_cuts"))
    d = B()
    for sx in (-1, 1):
        d.planar_uv(d.box((8.5, 104, 0.06), (sx * 143.5, ky, LZ1 + 0.02), M("grille")))
    return finish(join([o, d.obj("deck_detail")], "top_case"), "shell", 4.4, outer=1,
                  hint="top case topcase palmrest palm rest upper deck housing c-cover")


def lap_keyboard():
    b = B()
    kx, ky, kw, kh = KB
    rows = [[15 / 14] * 14, [1] * 13 + [2], [1.5] + [1] * 12 + [1.5], [1.75] + [1] * 11 + [2.25],
            [2.25] + [1] * 10 + [2.75], [1, 1, 1, 1.25, 5.5, 1.25, 1, 1, 1, 1]]
    heights = [0.55, 1, 1, 1, 1, 1]
    pad, gapk = 4.0, 1.7
    u = (kw - 2 * pad) / 15
    rowu = (kh - 2 * pad) / sum(heights)
    y = ky + kh / 2 - pad
    zt = LZ1 - 0.05
    for r, (row, hh) in enumerate(zip(rows, heights)):
        x = kx - kw / 2 + pad
        rh = hh * rowu
        for i, wu in enumerate(row):
            w = wu * u
            m = M("black_gloss") if (r == 0 and i == len(row) - 1) else M("keycap")   # power key
            b.box((w - gapk, rh - gapk, 0.75), (x + w / 2, y - rh / 2, zt - 0.375), m, bevel=0.42, seg=2)
            x += w
        y -= rh
    # backlight plate under the keys, and its flex
    b.prism(rrect(kw - 1, kh - 1, 3, kx, ky, 6), LZ1 - 2.3, LZ1 - 1.3, M("lap_alu_dark"))
    b.sweep_rect([Vector((50, ky - kh / 2 + 6, LZ1 - 2.45)), Vector((50, ky - kh / 2 - 2, LZ1 - 2.45)), Vector((50, ky - kh / 2 - 10, LZ1 - 3.6))],
                 (1, 0, 0), 14, 0.14, M("flex"))
    return finish(b.obj("keyboard"), "keys", 3.9, outer=1, hint="keyboard keys keycap keycaps backlight")


def lap_trackpad():
    tx, ty, tw, th = TP
    b = B()
    b.prism(rrect(tw, th, 6, tx, ty, 8), LZ1 - 1.6, LZ1 - 0.02, M("trackpad"), m_bot=M("steel"))
    o = b.obj("trackpad")
    bevel(o, 0.35, 2)
    d = B()
    d.box((tw - 24, th - 26, 1.2), (tx, ty, LZ1 - 2.2), M("steel"), bevel=0.5, seg=2)   # haptic plate
    d.box((26, 8, 1.0), (tx, ty + th / 2 - 10, LZ1 - 3.3), M("ic"))
    d.sweep_rect([Vector((tx + 30, ty + th / 2 - 6, LZ1 - 3.0)), Vector((tx + 30, ty + th / 2 + 6, LZ1 - 3.6)), Vector((tx + 30, ty + th / 2 + 26, LZ1 - 4.6))],
                 (1, 0, 0), 8, 0.14, M("flex"))
    return finish(join([o, d.obj("trackpad_detail")], "trackpad"), "generic", 3.6, outer=1,
                  hint="trackpad touchpad touch pad clickpad haptic")


def lap_battery():
    parts = []
    for i, cx in enumerate((-92, 0, 92)):
        b = B()
        fb, ft, sides = b.prism(rrect(84, 86, 3, cx, -54, 8), -5.8, -1.4, M("battery"))
        b.planar_uv([ft])
        o = b.obj(f"cell{i}")
        bevel(o, 1.0, 3)
        parts.append(o)
    d = B()
    d.box((276, 3.4, 1.4), (0, -8.6, -2.6), M("pcb_edge"))           # balance board along the cells
    for cx in (-92, 0, 92):
        d.box((6, 2.6, 0.2), (cx, -8.4, -1.85), M("tin"))
    for cx in (-46, 46):
        d.box((8, 70, 0.4), (cx, -54, -5.6), M("adhesive"))           # pull tabs between cells
    d.sweep_rect([Vector((-20, -9, -2.0)), Vector((-20, 2, -2.0)), Vector((-20, 14, -1.6))], (1, 0, 0), 12, 0.14, M("flex"))
    d.box((14, 4, 1.4), (-20, 16, -1.6), M("b2b"))
    parts.append(d.obj("battery_detail"))
    return finish(join(parts, "battery"), "battery", 1.0, hint="battery pack cells lithium ion li-ion polymer")


def lap_speakers():
    b = B()
    for sx in (-1, 1):
        b.box((13, 92, 8.5), (sx * 138, 22, -1.2), M("speaker_black"), bevel=1.2, seg=3)
        b.planar_uv(b.box((9, 84, 0.1), (sx * 138, 22, 3.1), M("grille")))
        b.box((4, 3, 1.5), (sx * 130, -26, -2.5), M("b2b"))
    return finish(b.obj("speakers"), "speaker", 1.2, hint="speaker speakers stereo audio woofer tweeter sound")


def lap_board(rng):
    b = B()
    fb, ft, _ = b.prism(rrect(202, 84, 5, -45, 56, 6), BZ1 - 0.8, BZ1, M("pcb_edge"), m_top=M("pcb"))
    b.planar_uv([ft])
    z = BZ1
    # processor package and die, memory, shields, connectors, ports on the left edge
    b.box((30, 26, 0.8), (CPU[0], CPU[1], z + 0.4), M("pcb_edge"))
    b.box((13, 11, 0.7), (CPU[0], CPU[1], z + 1.15), M("black_gloss"))
    for x, y in [(-62, 80), (-62, 62), (-62, 44), (14, 80)]:
        b.box((11, 13, 1.0), (x, y, z + 0.5), M("ic"))
    b.box((38, 22, 1.6), (-112, 78, z + 0.8), M("shield"), bevel=0.3, seg=2)
    b.box((24, 18, 1.4), (30, 52, z + 0.7), M("shield"), bevel=0.3, seg=2)
    b.box((4, 22, 2.2), (-30, 26, z + 1.1), M("b2b"))                      # M.2 slot
    b.box((14, 4, 1.4), (20, 93, z + 0.7), M("b2b"))                       # display connector
    b.box((8, 3, 1.2), (60, 30, z + 0.6), M("b2b"))                        # fan connector
    for y in (40, 54):
        b.box((8, 8.9, 3.2), (-147, y, 0.5), M("steel"), bevel=1.4, seg=3)
        b.box((0.1, 6.8, 0.7), (-151.05, y, 0.5), M("black_gloss"))
    b.cyl(3.0, 12, (-145, 70, 0.5), M("speaker_black"), rot=rot_y(90), seg=24)
    b.cyl(1.7, 0.1, (-151.05, 70, 0.5), M("black_gloss"), rot=rot_y(90), seg=20)
    avoid = [(CPU[0], CPU[1], 34, 30), (-62, 62, 14, 52), (14, 80, 14, 16), (-112, 78, 42, 26), (30, 52, 28, 22),
             (-30, 26, 8, 26), (20, 93, 18, 6), (60, 30, 10, 5), (-145, 55, 16, 34), (14, 26, 84, 26)]
    placed = 0
    while placed < 150:
        x, y = rng.uniform(-142, 52), rng.uniform(17, 96)
        if any(abs(x - ax) < aw / 2 + 0.8 and abs(y - ay) < ah / 2 + 0.8 for ax, ay, aw, ah in avoid):
            continue
        b.box((1.6, 0.8, 0.5), (x, y, z + 0.25), M("smd_cap" if rng.random() > 0.7 else "smd"), rot=rot_z(90 if rng.random() > 0.5 else 0))
        placed += 1
    return finish(b.obj("mainboard"), "board", 2.0, hint="mainboard motherboard logic main board cpu processor system")


def lap_ssd():
    b = B()
    fb, ft, _ = b.prism(rrect(80, 22, 1, 14, 26, 4), -1.4, -0.6, M("pcb_edge"), m_top=M("pcb"))
    b.planar_uv([ft])
    for x in (16, 36):
        b.box((15, 14, 1.2), (x, 26, 0.0), M("ic"))
    b.box((9, 9, 1.0), (-4, 26, -0.1), M("ic"))
    b.box((7, 9, 0.9), (-16, 26, -0.15), M("ic"))
    for i in range(30):
        b.box((0.5, 3.0, 0.05), (-24.6, 26 - 7.5 + i * 0.52, -0.58), M("gold"))
    b.cyl(2.8, 0.3, (54, 26, -0.45), M("gold"), seg=24)
    b.cyl(1.4, 1.6, (54, 26, 0.2), M("steel"), seg=20)
    return finish(b.obj("ssd"), "board", 2.6, hint="ssd m.2 m2 solid state drive storage nand nvme flash disk")


def lap_fan():
    cx, cy, R = FAN
    zb, zt = -4.5, 2.6
    arc = [(cx + R * math.cos(math.radians(a)), cy + R * math.sin(math.radians(a))) for a in range(180, 361, 6)]
    pts = arc + [(cx + R, 96.0), (cx - R, 96.0)]
    b = B()
    b.prism(pts, zb, zb + 0.5, M("fan_black"))
    wall = [Vector((cx - R + 0.4, 96.0, 0)), *[Vector((x, y, 0)) for x, y in [(cx + (R - 0.4) * math.cos(math.radians(a)), cy + (R - 0.4) * math.sin(math.radians(a))) for a in range(180, 361, 6)]], Vector((cx + R - 0.4, 96.0, 0))]
    for v in wall:
        v.z = (zb + zt) / 2
    b.sweep_rect(wall, (0, 0, 1), zt - zb, 0.8, M("fan_black"))
    o = b.obj("fan_housing")
    t = B()
    t.prism(pts, zt - 0.35, zt, M("lap_alu_dark"))
    top = t.obj("fan_top")
    h = B()
    h.cyl(13.5, 3, (cx, cy, zt), M("fan_black"), seg=48)
    cut(top, h.obj("intake"))
    d = B()
    d.cyl(9.5, zt - zb - 1.6, (cx, cy, (zb + zt) / 2), M("fan_black"), seg=40)
    d.cyl(6.0, 0.15, (cx, cy, zt - 0.72), M("steel"), seg=32)
    for i in range(37):
        a = 2 * math.pi * i / 37
        d.box((12.5, 0.45, zt - zb - 1.8), (cx + 16.2 * math.cos(a), cy + 16.2 * math.sin(a), (zb + zt) / 2), M("fan_black"),
              rot=rot_z(math.degrees(a) + 28))
    d.sweep_rect([Vector((cx - 18, cy - 20, zb + 0.6)), Vector((cx - 32, cy - 28, zb + 0.6)), Vector((60, 30, BZ1 + 0.7))], (0, 0, 1), 2.4, 0.4, M("cable"))
    return finish(join([o, top, d.obj("impeller")], "fan"), "fan", 2.7, hint="fan blower cooling cooler impeller")


def lap_heatsink():
    cx, cy, R = FAN
    b = B()
    for i in range(36):
        b.box((0.25, 9, 6.4), (cx - R + 1 + i * (2 * R - 2) / 35, 100.6, -1.0), M("copper"))
    b.box((2 * R, 9, 0.3), (cx, 100.6, 2.3), M("copper"))
    path = catmull([(cx + R - 2, 100.6, 2.9), (cx - R, 100.6, 2.9), (48, 96, 2.0), (20, 80, 1.2), (-4, 66, 1.0), (CPU[0] - 12, CPU[1], 1.0)], 10)
    b.sweep_rect(path, (0, 0, 1), 1.8, 8, M("copper"))
    b.box((30, 26, 1.2), (CPU[0], CPU[1], 0.2), M("copper"), bevel=0.3, seg=2)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.sweep_rect([Vector((CPU[0] + sx * 12, CPU[1] + sy * 10, 0.9)), Vector((CPU[0] + sx * 22, CPU[1] + sy * 18, 0.4)), Vector((CPU[0] + sx * 27, CPU[1] + sy * 22, BZ1 + 0.3))],
                         (0, 0, 1), 0.5, 5, M("steel"))
            b.cyl(2.2, 0.8, (CPU[0] + sx * 27, CPU[1] + sy * 22, BZ1 + 0.4), M("steel"), seg=20)
    b.box((24, 20, 0.15), (CPU[0], CPU[1], -0.45), M("thermal"))
    return finish(b.obj("heatsink"), "heatsink", 3.2, hint="heatsink heat sink pipe heatpipe thermal copper fins radiator")


def lap_hinge():
    y, z = LPIV
    b = B()
    b.cyl(3.2, 236, (0, y, z), M("lap_alu_dark"), rot=rot_y(90), seg=48)
    for sx in (-1, 1):
        b.box((20, 12, 2.4), (sx * 100, y - 7, z - 2), M("steel"), bevel=0.4, seg=2)
        for k in (-1, 1):
            b.cyl(1.3, 0.6, (sx * 100 + k * 6, y - 9, z - 0.5), M("steel"), seg=16)
    return finish(b.obj("hinge"), "generic", 3.4, outer=1, hint="hinge hinges clutch barrel")


def lap_lid():
    outer = rrect(LW, LID_D, LR, 0, LID_C, 12)
    b = B()
    b.prism(outer, 0.4, 5.2, M("lap_alu"))
    o = b.obj("lid_cover")
    bevel(o, 0.9, 3)
    c = B()
    c.prism(inset(outer, 1.4), 1.2, 6.0, M("lap_alu"))
    cut(o, c.obj("lid_hollow"))
    return finish(o, "shell", 1.4, outer=1, hinge=1, pair="display", hint="lid top cover a-cover outer shell")


def lap_display():
    b = B()
    fb, ft, _ = b.prism(rrect(LW - 1.6, LID_D - 1.6, LR - 0.8, 0, LID_C, 12), 3.0, 6.0, M("glass_black"), m_bot=M("display_back"))
    bmesh.ops.inset_region(b.bm, faces=[ft], thickness=6.5, depth=0.0, use_even_offset=True)
    for v in ft.verts:          # a deeper chin at the hinge edge, a thin bezel at the top
        v.co.y += 3.0
    b.tag([ft], M("screen"))
    b.planar_uv([ft])
    o = b.obj("display")
    bevel(o, 0.4, 2)
    d = B()
    ytop = LID_C + LID_D / 2
    d.cyl(1.2, 0.06, (0, ytop - 2.6, 6.02), M("black_gloss"), seg=24)
    d.cyl(0.55, 0.08, (0, ytop - 2.6, 6.04), M("lens_glass"), seg=20)
    d.sweep_rect([Vector((20, 109.5, 3.2)), Vector((20, 112, 3.2)), Vector((20, 116, 3.2))], (1, 0, 0), 22, 0.14, M("flex"))
    return finish(join([o, d.obj("display_detail")], "display"), "screen", 3.0, outer=1, hinge=1, pair="lid_cover",
                  hint="display lcd oled led screen panel retina monitor")


def lap_webcam():
    ytop = LID_C + LID_D / 2
    b = B()
    b.box((24, 3.2, 0.8), (0, ytop - 2.6, 4.3), M("pcb_edge"))
    b.box((5.5, 3.2, 1.4), (0, ytop - 2.6, 5.1), M("cam_body"), bevel=0.3, seg=2)
    b.cyl(1.0, 0.3, (0, ytop - 2.6, 5.9), M("lens_glass"), seg=24)
    b.sweep_rect([Vector((11, ytop - 2.6, 4.2)), Vector((40, ytop - 2.6, 4.2)), Vector((60, ytop - 2.6, 4.2))], (0, 1, 0), 2.4, 0.12, M("flex"))
    return finish(b.obj("webcam"), "camera", 3.8, hinge=1, hint="webcam camera facetime front ir")


def build_laptop():
    clear_scene()
    rng = random.Random(5)
    lap_bottom()
    lap_battery()
    lap_speakers()
    lap_board(rng)
    lap_ssd()
    lap_fan()
    lap_heatsink()
    lap_hinge()
    lap_trackpad()
    lap_keyboard()
    lap_deck()
    lap_lid()
    lap_display()
    lap_webcam()
    export(os.path.join(OUT, "laptop.glb"))


# ================================================================ EARBUD CASE
# A pill-shaped clamshell: 64 wide (X) x 24 deep (Y, front at -Y) x 50 tall (Z), lid on top, hinged at the back.

CW, CDP, CH = 64.0, 24.0, 50.0
C_R, C_E = 17.0, 7.0        # silhouette corner radius, edge radius
C_SPLIT = 9.0               # lid seam height
C_T = 1.2                   # wall


def pebble_bm(seg=12, prof=10):
    """Closed outer surface: a rounded-rect silhouette (in XZ) with fully rounded edges all round."""
    bm = bmesh.new()
    wc, hc, rc = CW - 2 * C_E, CH - 2 * C_E, C_R - C_E
    yc = CDP / 2 - C_E
    prof_pts = [(C_E * math.cos(-math.pi / 2 + math.pi / 2 * i / prof), -yc + C_E * math.sin(-math.pi / 2 + math.pi / 2 * i / prof)) for i in range(prof + 1)]
    prof_pts += [(C_E * math.cos(math.pi / 2 * i / prof), yc + C_E * math.sin(math.pi / 2 * i / prof)) for i in range(prof + 1)]
    rings = []
    for d, y in prof_pts:
        rings.append([bm.verts.new((x, y, z)) for x, z in rrect(wc + 2 * d, hc + 2 * d, rc + d, seg=seg)])
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def case_half(top):
    bm = pebble_bm()
    z = C_SPLIT + (0.15 if top else -0.15)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z), plane_no=(0, 0, 1),
                           clear_inner=top, clear_outer=not top)
    name = "case_lid" if top else "case_bottom"
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M("case_white"))
    smooth(me, 40)
    o = link(bpy.data.objects.new(name, me))
    solidify(o, C_T)
    bevel(o, 0.3, 2, angle=50)
    return o


def case_bottom():
    o = case_half(False)
    c = B()
    c.box((9.4, 3.8, 6), (0, 0, -CH / 2), M("case_white"), bevel=1.6, seg=3)     # USB-C opening
    cut(o, c.obj("port_hole"))
    d = B()
    d.cyl(0.9, 0.4, (0, -CDP / 2, -4), M("led_green"), rot=rot_x(90), seg=24)    # status light
    d.cyl(2.0, 0.4, (0, CDP / 2 + 0.05, -12), M("steel"), rot=rot_x(90), seg=32)  # setup button
    return finish(join([o, d.obj("bottom_detail")], "case_bottom"), "shell-base", 0, outer=1, pair="case_lid",
                  hint="outer enclosure housing case shell body bottom base lower plastic")


def case_lid():
    o = case_half(True)
    return finish(o, "shell-dome", 5.2, outer=1, pair="case_bottom", hint="lid top cover flip upper cap")


def case_hinge():
    b = B()
    y = CDP / 2 - 0.4
    b.cyl(1.5, 11, (0, y, C_SPLIT), M("steel"), rot=rot_y(90), seg=24)
    for dz in (-3.2, 3.2):
        b.box((9, 0.9, 6), (0, y - 1.2, C_SPLIT + dz), M("steel"), bevel=0.2, seg=1)
    b.sweep_circle([Vector((x, y, C_SPLIT)) for x in [-7 + i * 0.5 for i in range(29)]], 0.35, M("tin"), seg=10)
    return finish(b.obj("hinge"), "generic", 4.3, outer=1, hint="hinge spring torsion pivot")


def case_cradle():
    b = B()
    b.prism(rrect(CW - 3.1, CDP - 3.1, C_E - 1.55, seg=10), -8.0, C_SPLIT - 0.6, M("cradle"))
    o = b.obj("cradle")
    bevel(o, 0.6, 3)
    for sx in (-1, 1):
        h = B()
        h.sphere(1.0, (sx * 13.5, -0.5, C_SPLIT - 0.4), M("cradle"), scale=(9.2, 7.8, 7.0), seg=40, rings=20)
        cut(o, h.obj("head_well"))
        s = B()
        s.cyl(2.9, 11, (sx * 17, 0, 1.5), M("cradle"), rot=rot_y(-sx * 12), seg=28)
        cut(o, s.obj("stem_well"))
        e = B()
        e.sphere(2.9, (sx * 18.14, 0, -3.88), M("cradle"), seg=28, rings=14)
        cut(o, e.obj("stem_end"))
    return finish(o, "frame", 3.6, hint="cradle carrier insert tray holder well wells inner frame bracket")


def case_pogo():
    b = B()
    for sx in (-1, 1):
        x = sx * 18.14
        b.box((7, 6, 0.8), (x, 0, -8.9), M("pcb_edge"))
        for dy in (-1.0, 1.0):
            b.cyl(0.5, 1.4, (x, dy, -7.8), M("steel"), seg=16)
            b.cyl(0.32, 1.3, (x, dy, -6.6), M("gold"), seg=16)
            b.sphere(0.32, (x, dy, -5.95), M("gold"), seg=12, rings=8)
    b.sweep_rect([Vector((-15, 0, -9.4)), Vector((0, 0, -9.4)), Vector((15, 0, -9.4))], (0, 1, 0), 3, 0.12, M("flex"))
    b.sweep_rect([Vector((0, -1.5, -9.5)), Vector((0, -6, -10.5)), Vector((0, -8.8, -14)), Vector((0, -8.8, -19.6))], (1, 0, 0), 3, 0.12, M("flex"))
    return finish(b.obj("pogo_pins"), "generic", 3.0, hint="pogo pin pins spring loaded contacts contact")


def case_magnets():
    b = B()
    for sx in (-1, 1):
        b.cyl(3.2, 1.8, (sx * 13.5, -0.5, 21.2), M("magnet"), seg=36)
        b.box((7, 1.6, 2.6), (sx * 5, -9.4, 11.5), M("magnet"), bevel=0.25, seg=2)
    return finish(b.obj("magnets"), "generic", 4.6, hint="magnet magnets neodymium alignment hall closure")


def case_battery():
    b = B()
    fb, ft, sides = b.prism(rrect(34, 15, 2.2, seg=8), -18.0, -11.8, M("battery"))
    b.planar_uv([ft])
    o = b.obj("battery")
    bevel(o, 1.0, 3)
    d = B()
    d.box((14, 2.0, 5.0), (8, -8.4, -15.0), M("pcb_edge"))
    d.sweep_rect([Vector((10, -8.6, -17.0)), Vector((10, -8.6, -19.0)), Vector((10, -6.5, -20.4))], (1, 0, 0), 3, 0.12, M("flex"))
    return finish(join([o, d.obj("battery_detail")], "battery"), "battery", 2.2, hint="battery lithium polymer li-ion lipo cell pouch")


def case_board(rng):
    b = B()
    fb, ft, _ = b.prism(rrect(36, 15, 2.5, seg=8), -21.4, -20.6, M("pcb_edge"), m_top=M("pcb"))
    b.planar_uv([ft])
    z = -20.6
    b.box((5, 5, 0.9), (-10, 2, z + 0.45), M("ic"))
    b.box((4, 4, 0.8), (10, -2, z + 0.4), M("ic"))
    b.box((3.2, 3.2, 1.5), (-10, -4, z + 0.75), M("speaker_black"), bevel=0.4, seg=2)   # inductor
    b.box((4, 2.2, 0.9), (10, 4.5, z + 0.45), M("b2b"))
    avoid = [(-10, 2, 6, 6), (10, -2, 5, 5), (-10, -4, 4, 4), (10, 4.5, 5, 3), (0, 0, 11, 5)]
    placed = 0
    while placed < 26:
        x, y = rng.uniform(-16, 16), rng.uniform(-6, 6)
        if any(abs(x - ax) < aw / 2 + 0.4 and abs(y - ay) < ah / 2 + 0.4 for ax, ay, aw, ah in avoid):
            continue
        b.box((1.0, 0.5, 0.35), (x, y, z + 0.17), M("smd_cap" if rng.random() > 0.7 else "smd"), rot=rot_z(90 if rng.random() > 0.5 else 0))
        placed += 1
    return finish(b.obj("charging_board"), "board", 1.4, hint="pcb board main charging logic controller circuit mainboard")


def case_port():
    b = B()
    b.box((8.9, 3.3, 6.4), (0, 0, -21.4), M("steel"), bevel=1.45, seg=3)
    b.box((7.2, 1.9, 0.1), (0, 0, -24.62), M("black_gloss"), bevel=0.04, seg=1)
    b.box((6.4, 0.7, 0.1), (0, 0, -24.64), M("gold"))
    for sx in (-1, 1):
        b.box((1.2, 1.0, 1.4), (sx * 5.2, 0, -20.4), M("tin"))
    return finish(b.obj("usb_c_port"), "port", 1.0, hint="usb port connector receptacle lightning type jack socket")


def case_coil():
    b = B()
    b.prism(rrect(31, 15, 7.4, seg=10), -23.2, -22.9, M("black_gloss"))
    for i in range(5):
        o = rrect(30 - 2.4 * i, 14 - 2.4 * i, 7 - 1.2 * i, seg=10)
        b.ring_prism(o, inset(o, 0.85), -22.9, -22.45, M("coil"))
    return finish(b.obj("wireless_coil"), "antenna", 0.6, hint="wireless charging coil qi induction inductive")


def build_case():
    clear_scene()
    rng = random.Random(3)
    case_bottom()
    case_coil()
    case_port()
    case_board(rng)
    case_battery()
    case_pogo()
    case_cradle()
    case_hinge()
    case_magnets()
    case_lid()
    export(os.path.join(OUT, "earbuds.glb"))


if "mouse" in WHICH:
    build_mouse()
if "phone" in WHICH:
    build_phone()
if "laptop" in WHICH:
    build_laptop()
if "case" in WHICH:
    build_case()
print("done ->", OUT)
