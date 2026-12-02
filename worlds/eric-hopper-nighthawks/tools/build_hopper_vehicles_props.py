"""
Edward Hopper 1940s New York -- GPU-instanced vehicle, figure and street-prop GLB kit.

Run (Blender 5.x, headless):
  /Applications/Blender.app/Contents/MacOS/Blender --background \
      --python worlds/eric-hopper-nighthawks/tools/build_hopper_vehicles_props.py

Writes worlds/eric-hopper-nighthawks/assets/*.glb (one joined mesh per file, solid PBR materials,
no textures / Draco). Every model is built procedurally with bmesh: lofted cross-sections for the
swoopy car bodies and fenders, lathes for wheels / lamps / hats / heads, swept tubes for bumpers,
goosenecks and trolley poles. Blender is Z-up; export_yup maps Blender X->glTF X, Z->Y, -Y->Z,
so "front faces world +X" means front faces Blender +X.

Material names matter at runtime: glow_* = emissive (brightness modulated by time of day),
`paint` on the coupe = tintable body colour.
"""

import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

V = Vector
PI = math.pi
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(os.path.join(HERE, "..", "assets"))
os.makedirs(OUT_DIR, exist_ok=True)
random.seed(1942)

RESULTS = []


# --------------------------------------------------------------------------------------------
# Core: model accumulator, materials
# --------------------------------------------------------------------------------------------
def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexlin(h):
    h = h.lstrip("#")
    return tuple(srgb_to_lin(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


class Model:
    def __init__(self, name, max_tris, max_mats=6):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.name = name
        self.max_tris = max_tris
        self.max_mats = max_mats
        self.bm = bmesh.new()
        self.mats = []
        self.idx = {}

    def mat(self, name, color, rough=0.5, metal=0.0, emit=None, strength=3.0):
        if name in self.idx:
            return self.idx[name]
        m = bpy.data.materials.new(name)
        if m.node_tree is None:
            m.use_nodes = True
        bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        col = hexlin(color)
        bsdf.inputs["Base Color"].default_value = (*col, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
        if emit is not None:
            bsdf.inputs["Emission Color"].default_value = (*hexlin(emit), 1.0)
            bsdf.inputs["Emission Strength"].default_value = strength
        m.diffuse_color = (*col, 1.0)
        self.idx[name] = len(self.mats)
        self.mats.append(m)
        return self.idx[name]

    def commit(self, t, angle=35.0, recalc=True, mat_sharp=True):
        """Copy a temp bmesh part into the model, marking edges sharp above `angle` degrees."""
        if recalc:
            bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
        thr = math.radians(angle)
        t.verts.index_update()
        vm = [self.bm.verts.new(v.co) for v in t.verts]
        for f in t.faces:
            try:
                nf = self.bm.faces.new([vm[v.index] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = f.material_index
            nf.smooth = f.smooth
        for e in t.edges:
            lf = e.link_faces
            sharp = True
            if len(lf) == 2:
                sharp = (
                    e.calc_face_angle(PI) > thr
                    or (mat_sharp and lf[0].material_index != lf[1].material_index)
                    or not (lf[0].smooth and lf[1].smooth)
                )
            ne = self.bm.edges.get((vm[e.verts[0].index], vm[e.verts[1].index]))
            if ne is not None:
                ne.smooth = not sharp
        t.free()

    def tris(self, label=""):
        n = sum(len(f.verts) - 2 for f in self.bm.faces)
        if os.environ.get("HOPPER_DEBUG"):
            print("   [%s] %s: %d" % (self.name, label, n))
        return n

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.normal_update()
        self.bm.to_mesh(mesh)
        self.bm.free()
        for m in self.mats:
            mesh.materials.append(m)
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        mesh.calc_loop_triangles()
        tris = len(mesh.loop_triangles)
        for o in bpy.context.scene.objects:
            o.select_set(False)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        path = os.path.join(OUT_DIR, self.name + ".glb")
        bpy.ops.export_scene.gltf(
            filepath=path,
            export_format="GLB",
            use_selection=True,
            export_apply=True,
            export_yup=True,
            export_draco_mesh_compression_enable=False,
            export_materials="EXPORT",
            export_texcoords=True,
            export_normals=True,
            export_animations=False,
        )
        kb = os.path.getsize(path) / 1024.0
        flag = "" if tris <= self.max_tris else "  !! OVER BUDGET"
        mflag = "" if len(self.mats) <= self.max_mats else "  !! mats>%d" % self.max_mats
        print("[built] %-30s tris=%5d/%d  %.1f KB  mats=%d %s%s%s" % (
            self.name + ".glb", tris, self.max_tris, kb, len(self.mats),
            [m.name for m in self.mats], flag, mflag))
        RESULTS.append((self.name, tris, self.max_tris, kb, [m.name for m in self.mats]))


# --------------------------------------------------------------------------------------------
# Geometry helpers (all build a temp bmesh then commit into the model)
# --------------------------------------------------------------------------------------------
def axis_mat(origin, axis, spin=0.0, scale=(1, 1, 1)):
    ax = V(axis).normalized()
    if ax.z < -0.9999:
        R = Matrix.Rotation(PI, 4, "X")
    else:
        R = V((0, 0, 1)).rotation_difference(ax).to_matrix().to_4x4()
    return (Matrix.Translation(V(origin)) @ R @ Matrix.Rotation(spin, 4, "Z")
            @ Matrix.Diagonal(V((scale[0], scale[1], scale[2], 1.0))))


def lathe(m, prof, segs, mat, M=None, smooth=True, angle=40, mod=None, phase=0.0, caps=True):
    """Revolve profile [(r, z)] around local Z. `mat` int or fn(band)->int. r=0 -> pole vertex."""
    M = M if M is not None else Matrix.Identity(4)
    t = bmesh.new()
    rings = []
    for k, (r, z) in enumerate(prof):
        if r < 1e-6:
            rings.append([t.verts.new(M @ V((0, 0, z)))])
        else:
            ring = []
            for s in range(segs):
                a = phase + 2 * PI * s / segs
                rr = r * (mod(k, s) if mod else 1.0)
                ring.append(t.verts.new(M @ V((rr * math.cos(a), rr * math.sin(a), z))))
            rings.append(ring)

    def mi(k):
        return mat(k) if callable(mat) else mat

    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        if len(a) == 1 and len(b) == 1:
            continue
        for s in range(segs):
            s2 = (s + 1) % segs
            if len(a) == 1:
                vs = [a[0], b[s], b[s2]]
            elif len(b) == 1:
                vs = [a[s], a[s2], b[0]]
            else:
                vs = [a[s], a[s2], b[s2], b[s]]
            f = t.faces.new(vs)
            f.material_index = mi(k)
            f.smooth = smooth
    if caps:
        if len(rings[0]) > 1:
            f = t.faces.new(rings[0])
            f.material_index = mi(0)
            f.smooth = False
        if len(rings[-1]) > 1:
            f = t.faces.new(rings[-1])
            f.material_index = mi(len(rings) - 2)
            f.smooth = False
    m.commit(t, angle)


def ellipsoid(m, c, radii, mat, segs=10, rings=6, axis=(0, 0, 1), spin=0.0, angle=70):
    prof = [(math.sin(PI * i / rings), -math.cos(PI * i / rings)) for i in range(rings + 1)]
    prof[0] = (0.0, -1.0)
    prof[-1] = (0.0, 1.0)
    M = axis_mat(c, axis, spin, radii)
    lathe(m, prof, segs, mat, M, True, angle)


def tube(m, p0, p1, r0, r1, mat, segs=8, smooth=True, angle=70, spin=0.0):
    p0, p1 = V(p0), V(p1)
    d = p1 - p0
    lathe(m, [(r0, 0.0), (r1, d.length)], segs, mat, axis_mat(p0, d, spin), smooth, angle)


def sweep(m, pts, radius, mat, segs=8, caps=True, smooth=True, angle=70, sy=1.0):
    """Sweep a circle (or ellipse sy) along a polyline using parallel-transport frames."""
    pts = [V(p) for p in pts]
    n = len(pts)
    rad = list(radius) if isinstance(radius, (list, tuple)) else [radius] * n
    tans = [(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(n)]
    up = V((0, 0, 1)) if abs(tans[0].z) < 0.9 else V((1, 0, 0))
    N = tans[0].cross(up).normalized()
    t = bmesh.new()
    rings = []
    for i in range(n):
        if i > 0:
            q = tans[i - 1].rotation_difference(tans[i])
            N = q @ N
            N = (N - tans[i] * N.dot(tans[i])).normalized()
        B = tans[i].cross(N)
        rings.append([t.verts.new(pts[i] + rad[i] * (math.cos(2 * PI * s / segs) * N
                                                    + sy * math.sin(2 * PI * s / segs) * B))
                      for s in range(segs)])
    for i in range(n - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            f = t.faces.new([rings[i][s], rings[i][s2], rings[i + 1][s2], rings[i + 1][s]])
            f.material_index = mat
            f.smooth = smooth
    if caps:
        for r in (rings[0], rings[-1]):
            f = t.faces.new(r)
            f.material_index = mat
            f.smooth = False
    m.commit(t, angle)


def box(m, c, size, mat, bevel=0.0, seg=1, R=None, angle=35):
    t = bmesh.new()
    M = (Matrix.Translation(V(c)) @ (R if R is not None else Matrix.Identity(4))
         @ Matrix.Diagonal(V((size[0], size[1], size[2], 1.0))))
    bmesh.ops.create_cube(t, size=1.0, matrix=M)
    if bevel > 0:
        bmesh.ops.bevel(t, geom=t.edges[:] + t.verts[:], offset=bevel, segments=seg,
                        profile=0.5, affect="EDGES", clamp_overlap=True)
    for f in t.faces:
        f.material_index = mat
        f.smooth = True
    m.commit(t, angle)


def extrude(m, pts2, thick, mat, M=None, bevel=0.0):
    """Extrude polygon (u, v) in local XZ plane along local Y (centered)."""
    M = M if M is not None else Matrix.Identity(4)
    t = bmesh.new()
    n = len(pts2)
    a = [t.verts.new(M @ V((u, -thick / 2, v))) for u, v in pts2]
    b = [t.verts.new(M @ V((u, thick / 2, v))) for u, v in pts2]
    fs = [t.faces.new(a), t.faces.new(b[::-1])]
    for i in range(n):
        fs.append(t.faces.new([a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]]))
    bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
    if bevel > 0:
        cap_edges = [e for e in t.edges if len(e.link_faces) == 2 and
                     (fs[0] in e.link_faces or fs[1] in e.link_faces)]
        bmesh.ops.bevel(t, geom=cap_edges, offset=bevel, segments=1, profile=0.5,
                        affect="EDGES", clamp_overlap=True)
    for f in t.faces:
        f.material_index = mat
        f.smooth = False
    m.commit(t, 30)


def quads(m, qs, normal_fn):
    """Flat decal quads: qs = [(verts4, mat)], oriented by normal_fn(center) hint."""
    t = bmesh.new()
    for vs, mat in qs:
        f = t.faces.new([t.verts.new(V(v)) for v in vs])
        f.normal_update()
        c = f.calc_center_median()
        if f.normal.dot(V(normal_fn(c))) < 0:
            f.normal_flip()
        f.material_index = mat
        f.smooth = False
    m.commit(t, 30, recalc=False)


def loft(m, secs, tags, mat_fn, caps=(None, None), smooth=True, angle=35):
    """Loft closed rings. mat_fn(i, tag) -> mat or (mat, (thick, depth, rim_mat)) for inset."""
    t = bmesh.new()
    rings = [[t.verts.new(V(p)) for p in s] for s in secs]
    n = len(secs[0])
    insets = {}
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for j in range(n):
            j2 = (j + 1) % n
            f = t.faces.new([a[j], a[j2], b[j2], b[j]])
            r = mat_fn(i, tags[j])
            mi, ins = r if isinstance(r, tuple) else (r, None)
            f.material_index = mi
            f.smooth = smooth
            if ins:
                insets.setdefault(ins, []).append(f)
    for which, ring in ((0, rings[0]), (1, rings[-1])):
        c = caps[which]
        if c is None:
            continue
        mi, ins = c if isinstance(c, tuple) else (c, None)
        f = t.faces.new(ring)
        f.material_index = mi
        f.smooth = False
        if ins:
            insets.setdefault(ins, []).append(f)
    bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
    for (th, dp, rim), fs in insets.items():
        res = bmesh.ops.inset_individual(t, faces=fs, thickness=th, depth=dp, use_even_offset=True)
        for f in res["faces"]:
            f.material_index = rim
            f.smooth = False
    m.commit(t, angle, recalc=False)


def rr_ring(hw, zb, zt, rt, rb, levels, arc_t=3, arc_b=1):
    """Rounded-rectangle cross-section in (y, z). levels = fractions up the straight side.
    Returns (pts, tags); tags[j] labels segment j -> j+1: (side, kind, k)."""
    rt = max(0.005, min(rt, hw * 0.95, (zt - zb - rb) * 0.9))
    rb = max(0.003, min(rb, hw * 0.5))
    left, ltags = [], []
    for i in range(arc_b + 2):
        a = -PI / 2 + (PI / 2) * i / (arc_b + 1)
        left.append((hw - rb + rb * math.cos(a), zb + rb + rb * math.sin(a)))
    ltags += [("barc", i) for i in range(arc_b + 1)]
    z0, z1 = zb + rb, zt - rt
    for f in levels:
        left.append((hw, z0 + (z1 - z0) * f))
    ltags += [("side", i) for i in range(len(levels) + 1)]
    for i in range(arc_t + 2):
        a = (PI / 2) * i / (arc_t + 1)
        left.append((hw - rt + rt * math.cos(a), z1 + rt * math.sin(a)))
    ltags += [("tarc", i) for i in range(arc_t + 1)]
    # remove duplicate join points (arc end == first level start)
    pts, tags = [], []
    # left chain: barc pts..., levels..., tarc pts; barc last point == (hw, z0) and tarc first == (hw, z1)
    pts = left
    tags = [("L",) + tg for tg in ltags]
    right = [(-y, z) for (y, z) in reversed(left)]
    rtags = [("R",) + tg for tg in reversed(ltags)]
    allp = pts + right
    alltags = tags + [("C", "roof", 0)] + rtags + [("C", "bottom", 0)]
    # segments: left has len(left)-1 segs, roof seg, right len-1 segs, bottom closing seg
    return allp, alltags


def section(x, ring):
    return [V((x, y, z)) for (y, z) in ring]


# --------------------------------------------------------------------------------------------
# Vehicle parts
# --------------------------------------------------------------------------------------------
def wheel(m, x, y, r, width, side, mat_tire, mat_hub, segs=12):
    M = axis_mat((x, y, r), (0, side, 0))
    hw = width / 2
    prof = [(0, -hw), (0.93 * r, -hw), (r, -0.45 * hw), (r, 0.45 * hw), (0.93 * r, hw),
            (0.56 * r, hw + 0.01), (0.26 * r, hw + 0.045), (0, hw + 0.055)]
    lathe(m, prof, segs, lambda k: mat_tire if k < 5 else mat_hub, M, True, 50)


def fender(m, xw, r, keys, yc, side, mat, ring_n=7, p=2.6, extra=None):
    """Pontoon fender lofted along X. keys = [(dx, z_top, z_bottom, half_width)] rear->front."""
    R = r + 0.06
    dxs = sorted(set([k[0] for k in keys] + [R * s for s in (-0.95, -0.7, -0.35, 0.0, 0.35, 0.7, 0.95)]))
    dxs = [d for d in dxs if keys[0][0] <= d <= keys[-1][0]]
    clean = []
    for d in dxs:
        if not clean or d - clean[-1] > 0.03:
            clean.append(d)

    def interp(d):
        for a, b in zip(keys, keys[1:]):
            if a[0] <= d <= b[0]:
                u = (d - a[0]) / max(1e-6, b[0] - a[0])
                u = u * u * (3 - 2 * u) if extra == "smooth" else u
                return [a[i] + (b[i] - a[i]) * u for i in (1, 2, 3)]
        k = keys[0] if d < keys[0][0] else keys[-1]
        return [k[1], k[2], k[3]]

    secs = []
    for d in clean:
        zt, zb, fw = interp(d)
        if abs(d) < R:
            zb = max(zb, r + math.sqrt(R * R - d * d))
        zt = max(zt, zb + 0.05)
        ring = []
        for i in range(ring_n):
            a = PI * i / (ring_n - 1)
            c, s = math.cos(a), math.sin(a)
            yy = side * yc + fw * math.copysign(abs(c) ** (2 / p), c)
            zz = zb + (zt - zb) * abs(s) ** (2 / p)
            ring.append(V((xw + d, yy, zz)))
        secs.append(ring)
    tags = [("arc",)] * ring_n
    loft(m, secs, tags, lambda i, tg: mat, caps=(mat, mat), angle=55)
    return interp


def bumper(m, x, z, half, mat, sign=1, wrap=0.12, guards=0.3):
    pts = []
    for i in range(9):
        u = -1 + 2 * i / 8
        pts.append((x - sign * wrap * u * u, u * half, z))
    sweep(m, pts, 0.048, mat, 8, sy=1.45)
    if guards:
        for s in (-1, 1):
            tube(m, (x + sign * 0.01, s * guards, z - 0.1), (x + sign * 0.03, s * guards, z + 0.14),
                 0.03, 0.022, mat, 6)


def headlight(m, c, axis, rad, mat_shell, mat_lens, segs=12):
    M = axis_mat(c, axis)
    prof = [(0, -rad * 1.1), (rad * 0.7, -rad * 1.0), (rad * 0.97, -rad * 0.25), (rad, rad * 0.25),
            (rad * 0.88, rad * 0.42), (rad * 0.5, rad * 0.6), (0, rad * 0.66)]
    lathe(m, prof, segs, lambda k: mat_shell if k < 4 else mat_lens, M, True, 50)


def cabin_ring(hw, zb, h):
    pts = [(hw, zb), (hw - 0.085, zb + 0.74 * h), (hw - 0.16, zb + 0.91 * h), (0.52 * hw, zb + 0.99 * h),
           (0.0, zb + h)]
    full = pts + [(-y, z) for (y, z) in reversed(pts[:-1])]
    # segs: 0 sideL, 1 railL, 2 roofL, 3 roofL, 4 roofR, 5 roofR, 6 railR, 7 sideR, 8 bottom
    tags = ["side", "rail", "roofo", "roofi", "roofi", "roofo", "rail", "side", "bottom"]
    return full, tags


def build_car(m, P):
    """Generic rounded 1940s car. P holds dims, keys and material indices."""
    L, W, r = P["L"], P["W"], P["r"]
    hl = L / 2
    belt = P["belt"]
    hwm = W / 2 - 0.09
    hood_hw = P.get("hood_hw", 0.56)
    xc = P["cabin"][0][0]  # windshield base
    rt = 0.22
    tub = []
    if P.get("fastback"):
        tub += [(-hl + 0.03, hwm * 0.62, 0.50, belt - 0.40, 0.14), (-hl + 0.22, hwm * 0.86, 0.42, belt - 0.24, 0.2),
                (-hl + 0.65, hwm * 0.97, 0.37, belt - 0.08, rt), (-hl + 1.15, hwm, 0.36, belt, rt)]
    else:
        tub += [(-hl + 0.03, hwm * 0.70, 0.46, belt - 0.34, 0.16), (-hl + 0.14, hwm * 0.9, 0.40, belt - 0.17, 0.2),
                (-hl + 0.38, hwm * 0.98, 0.37, belt - 0.05, rt), (-hl + 0.72, hwm, 0.36, belt, rt)]
    tub += [(xc - 0.12, hwm, 0.36, belt, rt), (xc + 0.06, hwm * 0.93, 0.36, belt, rt),
            (xc + 0.3, hood_hw, 0.36, belt - 0.01, 0.2),
            (hl - 0.62, hood_hw * 0.95, 0.38, belt - 0.06, 0.2), (hl - 0.32, hood_hw * 0.86, 0.42, belt - 0.15, 0.2),
            (hl - 0.18, hood_hw * 0.72, 0.47, belt - 0.24, 0.17), (hl - 0.11, hood_hw * 0.52, 0.53, belt - 0.33, 0.12)]
    secs = []
    tags = None
    for (x, hw, zb, zt, rr) in tub:
        ring, tg = rr_ring(hw, zb, zt, rr, 0.08, [0.5], arc_t=3, arc_b=1)
        secs.append(section(x, ring))
        tags = tg
    paint, cabin_mat = P["paint"], P.get("cabin_mat", P["paint"])
    loft(m, secs, tags, lambda i, tg: paint, caps=(paint, paint), angle=40)

    # --- cabin / greenhouse: its lower edge rides 4 cm below the tub's rounded shoulder
    def tub_at(x):
        if x <= tub[0][0]:
            return tub[0][1:]
        for a, b in zip(tub, tub[1:]):
            if a[0] <= x <= b[0]:
                u = (x - a[0]) / (b[0] - a[0])
                return [a[i] + (b[i] - a[i]) * u for i in range(1, 5)]
        return tub[-1][1:]

    zbc = belt - 0.04
    H = P["roof_h"]
    secs = []
    ctags = None
    for (x, hf) in P["cabin"]:
        thw, _, tzt, trt = tub_at(x)
        zb_x = tzt - 0.04
        dz = trt - 0.04
        hwb = thw - trt + math.sqrt(max(0.0, trt * trt - dz * dz)) - 0.012
        h = max(0.035, H * hf + (zbc - zb_x) * (1.0 if hf > 0.05 else 0.0))
        ring, ctags = cabin_ring(hwb, zb_x, h)
        secs.append(section(x, ring))
    kinds = P["cabin_kinds"]
    glass, chrome = P["glass"], P["chrome"]
    ins = (0.022, -0.012, chrome)

    def cab_mat(i, tg):
        k = kinds[i]
        if k == "ws" and tg in ("roofo", "roofi"):
            return (glass, ins)
        if k == "win" and tg == "side":
            return (glass, ins)
        if k == "rear" and tg == "roofi":
            return (glass, ins)
        return cabin_mat

    loft(m, secs, ctags, cab_mat, caps=(cabin_mat, cabin_mat), angle=40)

    # --- fenders, wheels
    xfw = hl - 0.89 if "xfw" not in P else P["xfw"]
    xrw = P["xrw"]
    fz = P.get("fender_z", 0.0)
    fk = [(d, zt + fz, zb, fw) for (d, zt, zb, fw) in P.get("front_keys", FRONT_KEYS)]
    rk = [(d, zt + fz, zb, fw) for (d, zt, zb, fw) in P.get("rear_keys", REAR_KEYS)]
    fmat = P.get("fender_mat", paint)
    yc_f = W / 2 - max(k[3] for k in fk)
    yc_r = W / 2 - max(k[3] for k in rk)
    finterp = None
    for s in (1, -1):
        finterp = fender(m, xfw, r, fk, yc_f, s, fmat, extra="smooth")
        rinterp = fender(m, xrw, r, rk, yc_r, s, fmat, extra="smooth")
    yw = W / 2 - 0.2
    for x in (xfw, xrw):
        for s in (1, -1):
            wheel(m, x, s * yw, r, 0.2, s, P["tire"], chrome)
    # running boards
    x0, x1 = xrw + rk[-1][0] - 0.06, xfw + fk[0][0] + 0.06
    if P.get("running_boards", True) and x1 > x0:
        for s in (1, -1):
            box(m, ((x0 + x1) / 2, s * (W / 2 - 0.13), 0.375), (x1 - x0, 0.22, 0.05), fmat, 0.012)
    # bumpers & grille
    bumper(m, hl - 0.07, 0.42, W / 2 - 0.08, chrome, 1)
    bumper(m, -hl + 0.07, 0.44, W / 2 - 0.1, chrome, -1, guards=0.35)
    gx = hl - 0.105
    nz0, nz1 = 0.5, belt - 0.3
    for i in range(-3, 4):
        h = (nz1 - nz0) * (1.0 - 0.1 * abs(i))
        box(m, (gx - 0.012 * abs(i), i * 0.055, nz0 + h / 2), (0.04, 0.018, h), chrome)
    box(m, (gx + 0.005, 0, nz1 + 0.01), (0.05, 0.42, 0.025), chrome, 0.008)
    for i in range(3):
        z = 0.47 + i * 0.045
        box(m, (gx - 0.08, 0, z), (0.05, hood_hw * 1.75, 0.02), chrome)
    # hood centre chrome strip & ornament
    hood_pts = [(xc + 0.08, 0, belt + 0.005), (hl - 0.62, 0, belt - 0.055), (hl - 0.32, 0, belt - 0.145),
                (hl - 0.18, 0, belt - 0.235)]
    sweep(m, hood_pts, 0.012, chrome, 4, caps=True)
    sweep(m, [(hl - 0.32, 0, belt - 0.14), (hl - 0.26, 0, belt - 0.1), (hl - 0.2, 0, belt - 0.14)],
          [0.012, 0.022, 0.01], chrome, 6)
    # headlights on front-fender noses
    zt_h = finterp(0.56)[0]
    for s in (1, -1):
        headlight(m, (xfw + 0.6, s * yc_f, zt_h - 0.02), (1, 0, 0), 0.09, chrome, P["head"])
    # tail lights on rear-fender tails
    zt_t = rinterp(-0.6)[0]
    for s in (1, -1):
        headlight(m, (xrw - 0.62, s * yc_r, zt_t - 0.05), (-1, 0.0, 0.25), 0.045, chrome, P["tail"], 8)
    # chrome belt moulding along the body side
    if P.get("belt_strip", True):
        for s in (1, -1):
            box(m, ((xrw + 0.5 + xc - 0.1) / 2, s * (hwm + 0.004), belt - 0.18),
                (xc - 0.1 - xrw - 0.5, 0.012, 0.016), chrome)
    return dict(hwm=hwm, xfw=xfw, xrw=xrw, belt=belt, roof=zbc + H, yc_f=yc_f, xc=xc)


# fender keyframes: (dx from wheel, z top, z bottom, half width), rear -> front
FRONT_KEYS = [(-1.0, 0.44, 0.34, 0.10), (-0.75, 0.61, 0.35, 0.15), (-0.42, 0.85, 0.36, 0.19),
              (0.0, 0.95, 0.36, 0.20), (0.36, 0.91, 0.38, 0.19), (0.6, 0.77, 0.42, 0.16),
              (0.74, 0.62, 0.48, 0.10), (0.79, 0.53, 0.50, 0.05)]
REAR_KEYS = [(-0.72, 0.56, 0.50, 0.06), (-0.6, 0.68, 0.45, 0.12), (-0.35, 0.82, 0.40, 0.16),
             (0.0, 0.88, 0.36, 0.17), (0.3, 0.84, 0.36, 0.16), (0.5, 0.66, 0.36, 0.14),
             (0.7, 0.44, 0.35, 0.09)]


def car_mats(m, paint_name, paint_hex, rough=0.32, metal=0.35, share_tire=False):
    paint = m.mat(paint_name, paint_hex, rough, metal)
    return dict(
        paint=paint,
        chrome=m.mat("chrome", "#e4e1da", 0.22, 0.9),
        tire=paint if share_tire else m.mat("rubber", "#151515", 0.85, 0.0),
        glass=m.mat("window_dark", "#121a22", 0.08, 0.4),
        head=m.mat("glow_headlight", "#fff2cc", 0.15, 0.0, "#ffe2a0", 3.0),
        tail=m.mat("glow_tail", "#b3201a", 0.3, 0.0, "#ff2a18", 3.0),
    )


def sedan_cabin(xc, roof_len=1.95):
    """Windshield base xc, standard 4-door greenhouse."""
    a = xc - 0.36
    b = a - (roof_len * 0.36)
    c = b - 0.09
    d = c - (roof_len * 0.36)
    e = d - 0.07
    return ([(xc, 0.0), (a, 0.9), (a - 0.1, 0.98), (b, 1.0), (c, 1.0), (d, 0.97), (e, 0.93),
             (e - 0.16, 0.8), (e - 0.33, 0.45), (e - 0.43, 0.0)],
            ["ws", "pil", "win", "pil", "win", "pil", "rear", "rear", "pil"])


# --------------------------------------------------------------------------------------------
# 1-5: Cars
# --------------------------------------------------------------------------------------------
def build_checker_cab():
    m = Model("veh_checker_cab", 3500, 8)
    M = car_mats(m, "body_yellow", "#e8b923", 0.34, 0.25)
    white = m.mat("checker_white", "#ece7da", 0.4, 0.0)
    taxi = m.mat("glow_taxi", "#ffe9a8", 0.3, 0.0, "#ffc866", 3.0)
    L, W = 4.3, 1.78
    xc = 0.55
    cab, kinds = sedan_cabin(xc, 1.9)
    P = dict(L=L, W=W, r=0.35, belt=1.0, cabin=cab, cabin_kinds=kinds, roof_h=0.6, xrw=-L / 2 + 0.88, **M)
    info = build_car(m, P)
    # checker band: two rows of black/white squares along the doors, both sides
    xr0 = info["xrw"] + 0.5
    xr1 = min(info["xfw"] - 0.8, xc - 0.14)
    cols = max(8, int((xr1 - xr0) / 0.06))
    sq = (xr1 - xr0) / cols
    z0 = 0.655
    qs = []
    for s in (1, -1):
        y = s * (info["hwm"] + 0.006)
        for row in range(2):
            for c in range(cols):
                xa = xr0 + c * sq
                za = z0 + row * sq
                mat = M["tire"] if (c + row) % 2 == 0 else white
                qs.append(([(xa, y, za), (xa + sq, y, za), (xa + sq, y, za + sq), (xa, y, za + sq)], mat))
    quads(m, qs, lambda c: (0, 1 if c.y > 0 else -1, 0))
    # roof TAXI lamp
    roof = info["roof"]
    box(m, (xc - 1.05, 0, roof + 0.01), (0.2, 0.5, 0.04), M["tire"], 0.01)
    box(m, (xc - 1.05, 0, roof + 0.085), (0.14, 0.42, 0.12), taxi, 0.025, 2)
    m.finish()


def build_coupe():
    m = Model("veh_coupe", 3500)
    M = car_mats(m, "paint", "#191d24", 0.28, 0.45)
    L, W = 4.1, 1.74
    xc = 0.42
    cab = [(xc, 0.0), (xc - 0.36, 0.9), (xc - 0.46, 0.98), (xc - 0.95, 1.0), (xc - 1.04, 0.98),
           (xc - 1.3, 0.93), (xc - 1.42, 0.8), (xc - 1.6, 0.48), (xc - 1.74, 0.0)]
    kinds = ["ws", "pil", "win", "win", "pil", "rear", "rear", "pil"]
    P = dict(L=L, W=W, r=0.34, belt=0.98, cabin=cab, cabin_kinds=kinds, roof_h=0.54, xrw=-L / 2 + 0.86, **M)
    build_car(m, P)
    m.finish()


def build_police():
    m = Model("veh_police", 3500, 7)
    # tyres share the black body material (slot budget)
    M = car_mats(m, "body_black", "#15181c", 0.3, 0.35, share_tire=True)
    white = m.mat("body_white", "#e8e4d8", 0.35, 0.1)
    siren = m.mat("glow_siren", "#c41a14", 0.25, 0.0, "#ff3b30", 4.0)
    L, W = 4.45, 1.82
    xc = 0.58
    cab, kinds = sedan_cabin(xc, 1.95)
    Mx = dict(M)
    P = dict(L=L, W=W, r=0.35, belt=1.0, cabin=cab, cabin_kinds=kinds, roof_h=0.57, xrw=-L / 2 + 0.92,
             cabin_mat=white, **Mx)
    info = build_car(m, P)
    roof = info["roof"]
    # white door panels (upper body) band: two-tone - white beltline strip
    lathe(m, [(0, 0), (0.085, 0), (0.09, 0.02), (0.08, 0.02)], 10, M["chrome"],
          axis_mat((xc - 0.55, 0, roof - 0.005), (0, 0, 1)))
    lathe(m, [(0.075, 0.0), (0.072, 0.06), (0.05, 0.11), (0.0, 0.13)], 10, siren,
          axis_mat((xc - 0.55, 0, roof + 0.012), (0, 0, 1)))
    m.finish()


def build_limo():
    m = Model("veh_limo", 3500)
    M = car_mats(m, "body_maroon", "#5e1420", 0.28, 0.4)
    L, W = 5.7, 1.88
    xc = 0.95
    cab = [(xc, 0.0), (xc - 0.4, 0.9), (xc - 0.5, 0.98), (xc - 1.15, 1.0), (xc - 1.24, 1.0),
           (xc - 1.95, 0.99), (xc - 2.04, 0.97), (xc - 2.45, 0.9), (xc - 2.54, 0.86),
           (xc - 2.85, 0.68), (xc - 3.15, 0.42), (xc - 3.4, 0.16), (xc - 3.55, 0.0)]
    kinds = ["ws", "pil", "win", "pil", "win", "pil", "win", "pil", "rear", "rear", "pil", "pil"]
    P = dict(L=L, W=W, r=0.36, belt=1.0, cabin=cab, cabin_kinds=kinds, roof_h=0.56, xrw=-L / 2 + 1.25,
             xfw=L / 2 - 0.95, fastback=True, hood_hw=0.58, **M)
    build_car(m, P)
    m.finish()


def build_milk_truck():
    m = Model("veh_milk_truck", 3500)
    cream = m.mat("body_cream", "#ede3cc", 0.4, 0.05)
    black = m.mat("black", "#17181a", 0.55, 0.1)
    chrome = m.mat("chrome", "#d9d6cf", 0.18, 1.0)
    glass = m.mat("window_dark", "#121a22", 0.08, 0.4)
    head = m.mat("glow_headlight", "#fff2cc", 0.15, 0.0, "#ffe2a0", 3.0)
    tail = m.mat("glow_tail", "#b3201a", 0.3, 0.0, "#ff2a18", 3.0)
    L, W, r = 4.8, 1.92, 0.38
    hl = L / 2
    zb, zt, rt, rb = 0.46, 2.33, 0.25, 0.06
    f1 = (1.30 - (zb + rb)) / ((zt - rt) - (zb + rb))
    f2 = (2.00 - (zb + rb)) / ((zt - rt) - (zb + rb))
    lv = [f1, f2]
    S = [(-hl, 0.90, 0.50, 2.27, 0.22), (-hl + 0.05, 0.95, zb, zt, rt), (0.28, 0.95, zb, zt, rt),
         (0.98, 0.95, zb, zt, rt), (1.06, 0.94, zb, 2.30, 0.28), (1.38, 0.88, 0.48, 1.50, 0.28),
         (1.85, 0.74, 0.50, 1.36, 0.26), (2.16, 0.62, 0.55, 1.22, 0.24), (2.28, 0.50, 0.60, 1.10, 0.20),
         (2.33, 0.36, 0.66, 0.99, 0.14)]
    secs, tags = [], None
    for (x, hw, b, t_, r_) in S:
        ring, tags = rr_ring(hw, b, t_, r_, rb, lv, arc_t=3, arc_b=1)
        secs.append(section(x, ring))
    ins_g = (0.03, -0.014, chrome)
    ins_p = (0.035, -0.012, black)

    def mf(i, tg):
        side, kind, k = tg
        if i == 2 and kind == "side" and k == 1:
            return (glass, ins_g)  # cab side windows
        if i == 4 and kind in ("tarc", "roof") and side != "C" or (i == 4 and kind == "roof"):
            return (glass, ins_g)  # wrap windshield
        if i == 1 and kind == "side" and k in (1, 2):
            return (cream, ins_p)  # cargo panel outline
        return cream

    loft(m, secs, tags, mf, caps=((cream, (0.05, -0.012, black)), cream), angle=40)
    # rear door split line & windows
    box(m, (-hl - 0.004, 0, 1.4), (0.012, 0.025, 1.6), black)
    for s in (1, -1):
        box(m, (-hl - 0.006, s * 0.33, 1.78), (0.015, 0.42, 0.34), glass, 0.01)
        box(m, (-hl + 0.02, s * 0.82, 0.78), (0.06, 0.1, 0.16), tail, 0.01)
    # rub strip
    for s in (1, -1):
        box(m, (-0.6, s * 0.955, 0.95), (3.4, 0.03, 0.05), black, 0.01)
    xfw, xrw = hl - 0.92, -hl + 1.0
    fk = [(-0.55, 0.64, 0.45, 0.08), (-0.38, 0.92, 0.42, 0.17), (0.0, 1.04, 0.40, 0.20),
          (0.4, 0.97, 0.45, 0.19), (0.62, 0.80, 0.52, 0.14), (0.76, 0.64, 0.58, 0.06)]
    yc = W / 2 - 0.2
    for s in (1, -1):
        fi = fender(m, xfw, r, fk, yc, s, black, extra="smooth")
    for x in (xfw, xrw):
        for s in (1, -1):
            wheel(m, x, s * (W / 2 - 0.22), r, 0.22, s, black, chrome)
    # rear wheel arch trim (wheel tucked under body)
    for s in (1, -1):
        R = r + 0.07
        pts = [(xrw + R * math.cos(a), s * 0.958, r + R * math.sin(a))
               for a in [PI * i / 8 for i in range(9)] if r + R * math.sin(a) >= zb - 0.02]
        sweep(m, pts, 0.035, black, 6)
    # step plate under cab door
    for s in (1, -1):
        box(m, (0.62, s * (W / 2 - 0.08), 0.42), (0.62, 0.2, 0.05), black, 0.01)
    bumper(m, hl - 0.03, 0.5, W / 2 - 0.12, chrome, 1, wrap=0.08, guards=0.0)
    bumper(m, -hl + 0.04, 0.5, W / 2 - 0.08, chrome, -1, wrap=0.0, guards=0.0)
    for i in range(4):
        z = 0.72 + i * 0.065
        box(m, (2.315 - 0.01 * i, 0, z), (0.04, 0.42 - 0.04 * i, 0.022), chrome, 0.006)
    for s in (1, -1):
        headlight(m, (xfw + 0.5, s * yc, fi(0.5)[0] - 0.01), (1, 0, 0), 0.1, chrome, head)
    m.finish()


# --------------------------------------------------------------------------------------------
# 6: Streetcar
# --------------------------------------------------------------------------------------------
def truck_bogie(m, xc, r, gauge_y, wb, iron, chrome_like, frame_y, frame_h=0.3, segs=10):
    for dx in (-wb / 2, wb / 2):
        for s in (1, -1):
            M = axis_mat((xc + dx, s * gauge_y, r), (0, s, 0))
            prof = [(0, -0.06), (r * 1.07, -0.06), (r, -0.02), (r * 0.98, 0.06), (0, 0.06)]
            lathe(m, prof, segs, iron, M, True, 50)
        tube(m, (xc + dx, -gauge_y, r), (xc + dx, gauge_y, r), 0.06, 0.06, iron, 6)
    for s in (1, -1):
        box(m, (xc, s * frame_y, r + 0.02), (wb + 0.55, 0.1, frame_h), iron, 0.02)
        for dx in (-wb / 2, wb / 2):
            box(m, (xc + dx, s * (frame_y + 0.04), r), (0.24, 0.1, 0.2), iron)
        lathe(m, [(0.07, 0), (0.07, 0.22)], 8, chrome_like,
              axis_mat((xc, s * frame_y, r + 0.12), (0, 0, 1)), True, 60)
    box(m, (xc, 0, r + 0.2), (0.3, frame_y * 2, 0.16), iron, 0.015)


def build_streetcar():
    m = Model("veh_streetcar", 5000)
    green = m.mat("body_green", "#25523b", 0.45, 0.15)
    cream = m.mat("body_cream", "#d9ccb0", 0.45, 0.05)
    iron = m.mat("iron", "#1e2c2a", 0.6, 0.45)
    glass = m.mat("window_dark", "#121a22", 0.08, 0.4)
    glow = m.mat("glow_window", "#ffe3a3", 0.3, 0.0, "#ffcf78", 2.8)
    head = m.mat("glow_headlight", "#fff2cc", 0.15, 0.0, "#ffe2a0", 3.0)
    L, W = 8.6, 2.15
    hl = L / 2 - 0.08  # leave room for dash headlight / anticlimber inside 8.6 m
    hw0 = W / 2
    zb, zt, rt, rb = 0.92, 3.02, 0.32, 0.05
    absl = [1.18, 1.78, 2.52, 2.70]
    lv = [(z - (zb + rb)) / ((zt - rt) - (zb + rb)) for z in absl]
    # x stations
    bay, pier = 0.58, 0.085
    n_bays = 10
    span = n_bays * bay + (n_bays + 1) * pier
    xs = []
    kinds = []
    x = -span / 2
    for i in range(n_bays):
        xs += [x, x + pier]
        kinds += ["pier", "glow" if i % 2 == 0 else "dark"]
        x += pier + bay
    xs.append(x)
    kinds.append("pier")
    xs.append(x + pier)
    end_x = xs[-1]
    # bowed ends
    ends = [(end_x + 0.30, 1.0, 1.0, "door"), (end_x + 0.58, 0.93, 0.995, "front"),
            (end_x + 0.76, 0.78, 0.985, "front"), (hl, 0.52, 0.97, None)]
    stations = []
    for (ex, f, zf, k) in reversed(ends):
        stations.append((-ex, f, zf))
    st_kinds = [k for (_, _, _, k) in ends[:-1]][::-1]  # between stations at the rear end
    rear_kinds = ["front", "front", "door"]
    for xx in xs:
        stations.append((xx, 1.0, 1.0))
    for (ex, f, zf, k) in ends:
        stations.append((ex, f, zf))
    all_kinds = rear_kinds + ["pier"] + kinds + ["pier"] + ["door", "front", "front"]
    # sanity: intervals = stations - 1
    secs, tags = [], None
    for (x, f, zf) in stations:
        ring, tags = rr_ring(hw0 * f, zb, zt * zf, rt, rb, lv, arc_t=3, arc_b=1)
        secs.append(section(x, ring))
    assert len(all_kinds) == len(secs) - 1, (len(all_kinds), len(secs))
    ins = (0.03, -0.02, cream)

    def mf(i, tg):
        side, kind, k = tg
        ki = all_kinds[i]
        if kind == "side":
            if k <= 1:
                if ki == "door" and side == "R" and k == 1:
                    return (glass, (0.03, -0.02, green))
                return green
            if k == 2:
                if ki == "glow":
                    return (glow, ins)
                if ki in ("dark", "front", "door"):
                    return (glass, ins)
                return cream
            return cream
        if kind == "barc":
            return green
        if kind == "tarc" and k == 0:
            return cream
        return iron

    loft(m, secs, tags, mf, caps=(cream, cream), angle=40)
    # end dash details: headlight, destination sign, fender (lifeguard), steps, anticlimber
    for s in (1, -1):
        xe = s * hl
        headlight(m, (xe, 0, 1.45), (s, 0, 0), 0.11, iron, head)
        quads(m, [([(xe + s * 0.004, -0.35, 2.55), (xe + s * 0.004, 0.35, 2.55), (xe + s * 0.004, 0.35, 2.72),
                    (xe + s * 0.004, -0.35, 2.72)], glow)], lambda c, s=s: (s, 0, 0))
        quads(m, [([(xe + s * 0.004, -0.42, 1.85), (xe + s * 0.004, 0.42, 1.85), (xe + s * 0.004, 0.42, 2.45),
                    (xe + s * 0.004, -0.42, 2.45)], glass)], lambda c, s=s: (s, 0, 0))
        box(m, (xe + s * 0.02, 0, 0.98), (0.12, 1.1, 0.14), iron, 0.02)
        box(m, (xe - s * 0.05, 0, 0.32), (0.22, 1.5, 0.08), iron, 0.015)
        for i in range(3):
            box(m, (xe + s * 0.06 - s * 0.2, 0, 0.22 + 0.1 * i), (0.04, 1.4, 0.03), iron)
        # entrance step
        box(m, (s * (end_x + 0.15), -(hw0 - 0.1), 0.62), (0.4, 0.22, 0.05), iron, 0.01)
    # sill & belt rails
    for s in (1, -1):
        box(m, (0, s * (hw0 + 0.008), 1.78), (2 * end_x, 0.02, 0.05), cream, 0.008)
        box(m, (0, s * (hw0 + 0.008), 1.18), (2 * end_x, 0.025, 0.06), iron, 0.008)
    # clerestory (monitor) roof with alternating glowing transoms
    cz0, cz1 = zt - 0.06, zt + 0.26
    cx = end_x - 0.15
    cs, ct = [], None
    for (x, f) in ((-cx - 0.25, 0.55), (-cx, 1.0), (cx, 1.0), (cx + 0.25, 0.55)):
        ring, ct = rr_ring(0.56 * f, cz0, cz1 if f == 1 else cz0 + 0.18, 0.08, 0.02, [], arc_t=2, arc_b=0)
        cs.append(section(x, ring))
    loft(m, cs, ct, lambda i, tg: iron, caps=(iron, iron), angle=40)
    nq = 14
    qs = []
    for s in (1, -1):
        for i in range(nq):
            x0 = -cx + 0.12 + i * (2 * cx - 0.24) / nq
            x1 = x0 + (2 * cx - 0.24) / nq - 0.08
            y = s * (0.56 + 0.004)
            qs.append(([(x0, y, cz0 + 0.1), (x1, y, cz0 + 0.1), (x1, y, cz0 + 0.24), (x0, y, cz0 + 0.24)],
                       glow if i % 2 == 0 else glass))
    quads(m, qs, lambda c: (0, 1 if c.y > 0 else -1, 0))
    # trolley poles: raised (trailing) and lowered (hooked)
    box(m, (1.1, 0, cz1 + 0.05), (0.5, 0.36, 0.1), iron, 0.02)
    lathe(m, [(0.09, 0), (0.09, 0.08), (0.05, 0.12)], 8, iron, axis_mat((1.1, 0, cz1 + 0.1), (0, 0, 1)))
    pole = [(1.1, 0, cz1 + 0.2), (0.2, 0, cz1 + 0.55), (-1.0, 0, cz1 + 1.0), (-2.3, 0, cz1 + 1.42),
            (-2.9, 0, cz1 + 1.58)]
    sweep(m, pole, [0.04, 0.034, 0.03, 0.026, 0.024], iron, 6)
    pe = V(pole[-1])
    box(m, (pe.x - 0.04, 0, pe.z + 0.05), (0.1, 0.1, 0.1), iron)
    lathe(m, [(0, -0.03), (0.07, -0.03), (0.05, 0.0), (0.07, 0.03), (0, 0.03)], 10, iron,
          axis_mat((pe.x - 0.08, 0, pe.z + 0.13), (0, 1, 0)))
    box(m, (-1.1, 0, cz1 + 0.05), (0.5, 0.36, 0.1), iron, 0.02)
    sweep(m, [(-1.1, 0, cz1 + 0.16), (0.4, 0, cz1 + 0.12), (2.6, 0, cz1 + 0.08)], 0.03, iron, 6)
    box(m, (2.7, 0, cz1 + 0.02), (0.06, 0.2, 0.1), iron)
    # trucks
    for xc_ in (-2.75, 2.75):
        truck_bogie(m, xc_, 0.34, 0.72, 1.45, iron, iron, 0.88, 0.26)
    box(m, (0, 0, 0.78), (4.0, 1.4, 0.28), iron, 0.02)
    m.finish()


# --------------------------------------------------------------------------------------------
# 7: IND subway / El car
# --------------------------------------------------------------------------------------------
def build_train_car():
    m = Model("train_car", 4000)
    steel = m.mat("steel_green", "#263b33", 0.5, 0.45)
    roof = m.mat("roof_grey", "#3d3f44", 0.7, 0.2)
    iron = m.mat("iron", "#16191b", 0.65, 0.4)
    glow = m.mat("glow_window", "#ffe3a3", 0.3, 0.0, "#ffcf78", 2.8)
    L, W, H = 9.4, 2.6, 3.4
    hb = 4.62
    hw = 1.28
    zb, zt, rt, rb = 0.98, 3.28, 0.62, 0.06
    absl = [1.24, 1.86, 2.58]
    lv = [(z - (zb + rb)) / ((zt - rt) - (zb + rb)) for z in absl]
    lay = [("post", 0.27), ("win", 0.55), ("post", 0.08), ("door", 1.24), ("post", 0.1), ("win", 0.76),
           ("post", 0.14), ("win", 0.76), ("post", 0.1)]
    half = sum(w for _, w in lay) + 0.62
    # build left->right: lay, centre door 1.24, mirrored lay
    seq = lay + [("door", 1.24)] + list(reversed(lay))
    total = sum(w for _, w in seq)
    x = -total / 2
    xs = [x]
    kinds = []
    for k, w in seq:
        x += w
        xs.append(x)
        kinds.append(k)
    scale = hb / (total / 2)
    xs = [xx * scale for xx in xs]
    secs, tags = [], None
    for xx in xs:
        ring, tags = rr_ring(hw, zb, zt, rt, rb, lv, arc_t=4, arc_b=1)
        secs.append(section(xx, ring))
    ins_w = (0.035, -0.025, iron)
    ins_d = (0.03, -0.02, iron)

    def mf(i, tg):
        side, kind, k = tg
        kk = kinds[i]
        if kind == "side":
            if kk == "door":
                if k in (0, 1):
                    return (steel, ins_d)
                if k == 2:
                    return (glow, ins_w)
            if kk == "win" and k == 2:
                return (glow, ins_w)
            return steel
        if kind == "tarc" and k >= 1:
            return roof
        if kind == "roof":
            return roof
        if kind == "barc":
            return iron if k == 0 else steel
        return steel

    loft(m, secs, tags, mf, caps=((steel, (0.32, -0.02, iron)), (steel, (0.32, -0.02, iron))), angle=40)
    m.tris("body")
    # end doors with windows, diaphragms, marker lights
    for s in (1, -1):
        xe = s * hb
        quads(m, [([(xe + s * 0.006, -0.3, 1.95), (xe + s * 0.006, 0.3, 1.95), (xe + s * 0.006, 0.3, 2.55),
                    (xe + s * 0.006, -0.3, 2.55)], glow)], lambda c, s=s: (s, 0, 0))
        box(m, (xe + s * 0.04, 0, 2.05), (0.08, 1.0, 2.0), iron, 0.03)
        box(m, (xe + s * 0.06, 0, 2.05), (0.04, 0.9, 1.9), iron, 0.012)
        for yy in (-1.0, 1.0):
            box(m, (xe + s * 0.02, yy, 3.0), (0.05, 0.12, 0.09), glow)
            tube(m, (xe + s * 0.03, yy * 0.62, 1.2), (xe + s * 0.03, yy * 0.62, 2.4), 0.018, 0.018, iron, 6)
        box(m, (xe - s * 0.15, 0, 0.9), (0.35, 2.3, 0.14), iron, 0.02)
    # door centre seams, rails with rivets
    qs = []
    dcs = [(xs[i] + xs[i + 1]) / 2 for i, k in enumerate(kinds) if k == "door"]
    rivets = []
    for s in (1, -1):
        y = s * (hw + 0.005)
        for dc in dcs:
            box(m, (dc, y, 1.85), (0.03, 0.02, 1.62), iron)
        # rails between doors
        segs_x = []
        edges = [xs[0]] + sum(([xs[i], xs[i + 1]] for i, k in enumerate(kinds) if k == "door"), []) + [xs[-1]]
        for a, b in zip(edges[0::2], edges[1::2]):
            if b - a > 0.2:
                segs_x.append((a, b))
        for a, b in segs_x:
            for zr in (1.84, 2.62):
                box(m, ((a + b) / 2, s * (hw + 0.012), zr), (b - a - 0.04, 0.025, 0.045), steel)
                n = max(1, int((b - a) / 0.24))
                for j in range(n):
                    rivets.append((a + (j + 0.5) * (b - a) / n, s * (hw + 0.025), zr, s))
    m.tris("ends+rails")
    t = bmesh.new()
    for (x0, y0, z0, s) in rivets:
        d = 0.013
        tip = t.verts.new((x0, y0 + s * 0.012, z0))
        b4 = [t.verts.new((x0 - d, y0, z0 - d)), t.verts.new((x0 + d, y0, z0 - d)),
              t.verts.new((x0 + d, y0, z0 + d)), t.verts.new((x0 - d, y0, z0 + d))]
        for i in range(4):
            f = t.faces.new([b4[i], b4[(i + 1) % 4], tip])
            f.normal_update()
            if f.normal.y * s < 0:
                f.normal_flip()
            f.material_index = steel
            f.smooth = True
    m.commit(t, 80, recalc=False)
    m.tris("rivets")
    # roof gutter strips and ventilators
    for s in (1, -1):
        box(m, (0, s * (hw - 0.06), zt - 0.2), (2 * hb - 0.1, 0.05, 0.035), roof, 0.008)
    for i in range(3):
        x = -3.0 + i * 3.0
        lathe(m, [(0.0, 0.0), (0.12, 0.0), (0.12, 0.06), (0.17, 0.08), (0.15, 0.12), (0.0, 0.13)], 8, roof,
              axis_mat((x, 0, zt - 0.02), (0, 0, 1)), True, 50)
    m.tris("roof")
    # trucks + underbody
    for xc_ in (-3.25, 3.25):
        truck_bogie(m, xc_, 0.43, 0.72, 2.0, iron, iron, 0.95, 0.32)
    for x in (-1.3, 1.3):
        box(m, (x, 0.2, 0.7), (1.5, 1.6, 0.48), iron, 0.02)
    # third-rail shoe beams
    for s in (1, -1):
        box(m, (s * 3.25, 1.15, 0.28), (0.5, 0.12, 0.06), iron)
    m.finish()


# --------------------------------------------------------------------------------------------
# Figures
# --------------------------------------------------------------------------------------------
def torso(m, secs_spec, mat, n=12, caps=True):
    """secs_spec: [(z, cx, cy, a (x half-depth), b (y half-width))] bottom -> top."""
    secs = []
    for (z, cx, cy, a, b) in secs_spec:
        ring = []
        for i in range(n):
            th = 2 * PI * i / n
            c, s = math.cos(th), math.sin(th)
            # slightly flatter back
            aa = a if c > 0 else a * 0.9
            ring.append(V((cx + aa * c, cy + b * s, z)))
        secs.append(ring)
    loft(m, secs, [("t",)] * n, lambda i, tg: mat, caps=(mat if caps else None, mat), angle=70)


def limb(m, pts, radii, mat, segs=8, joints=True, jmat=None):
    """Chain of tubes with sphere joints."""
    for i in range(len(pts) - 1):
        tube(m, pts[i], pts[i + 1], radii[i], radii[i + 1], mat, segs)
    if joints:
        for i in range(1, len(pts) - 1):
            ellipsoid(m, pts[i], (radii[i] * 1.02,) * 3, jmat if jmat is not None else mat, 8, 4)


def hand(m, wrist, direction, mat, size=1.0):
    d = V(direction).normalized()
    c = V(wrist) + d * 0.07 * size
    ellipsoid(m, c, (0.042 * size, 0.024 * size, 0.08 * size), mat, 8, 5, axis=d)


def shoe(m, ankle, fwd, mat, length=0.27):
    a = V(ankle)
    f = V(fwd).normalized()
    c = a + f * (length * 0.32) + V((0, 0, -0.045))
    ellipsoid(m, c, (0.055, 0.05, length / 2), mat, 8, 5, axis=f, spin=0.0)


def head_and_neck(m, neck0, head_c, skin, tilt=0.0, size=1.0):
    neck0, head_c = V(neck0), V(head_c)
    tube(m, neck0, head_c + V((0, 0, -0.07)), 0.055 * size, 0.05 * size, skin, 8)
    ax = V((math.sin(tilt), 0, math.cos(tilt)))
    ellipsoid(m, head_c, (0.088 * size, 0.098 * size, 0.118 * size), skin, 12, 8, axis=ax)
    # jaw / chin mass
    ellipsoid(m, head_c + V((0.035, 0, -0.06)) * size, (0.06 * size, 0.06 * size, 0.07 * size), skin, 8, 5,
              axis=ax)
    return ax


def fedora(m, top_c, mat_hat, mat_band, tilt=0.12, size=1.0):
    prof = [(0, 0.004), (0.098, 0.0), (0.165, 0.0), (0.172, 0.009), (0.165, 0.017), (0.103, 0.016),
            (0.1, 0.045), (0.094, 0.105), (0.074, 0.13), (0.03, 0.118), (0, 0.113)]
    prof = [(r * size, z * size) for r, z in prof]
    M = axis_mat(top_c, (math.sin(tilt), 0, math.cos(tilt)), 0.0, (1.12, 1.0, 1.0))

    def bm_(k):
        return mat_band if k == 5 else mat_hat

    lathe(m, prof, 14, bm_, M, True, 55)


def build_fig_man_fedora_seated():
    m = Model("fig_man_fedora_seated", 2500)
    suit = m.mat("suit_dark", "#2a2d33", 0.75)
    skin = m.mat("skin", "#d9a787", 0.6)
    hat = m.mat("hat_felt", "#3a3530", 0.8)
    band = m.mat("hatband", "#141414", 0.6)
    shirt = m.mat("shirt_white", "#ece7da", 0.6)
    shoes = m.mat("shoe_black", "#121212", 0.4)
    torso(m, [(0.76, -0.02, 0, 0.15, 0.175), (0.86, 0.0, 0, 0.14, 0.175), (0.98, 0.04, 0, 0.12, 0.162),
              (1.14, 0.09, 0, 0.13, 0.18), (1.29, 0.14, 0, 0.125, 0.2), (1.39, 0.17, 0, 0.105, 0.215),
              (1.45, 0.185, 0, 0.07, 0.13), (1.48, 0.19, 0, 0.05, 0.06)], suit)
    # shirt front + tie
    ellipsoid(m, (0.262, 0, 1.36), (0.02, 0.05, 0.085), shirt, 8, 5, axis=(0.3, 0, 1))
    ellipsoid(m, (0.276, 0, 1.33), (0.012, 0.018, 0.085), band, 6, 4, axis=(0.3, 0, 1))
    hc = V((0.255, 0, 1.63))
    head_and_neck(m, (0.19, 0, 1.44), hc, skin, tilt=0.25)
    ellipsoid(m, hc + V((-0.02, 0, 0.01)), (0.085, 0.1, 0.1), hat, 10, 6)  # hair under brim
    fedora(m, hc + V((0.012, 0, 0.065)), hat, band, tilt=0.2)
    for s in (1, -1):
        sh = V((0.15, s * 0.205, 1.36))
        el = V((0.37, s * 0.25, 1.11))
        wr = V((0.6, s * 0.11, 1.1))
        limb(m, [sh, el, wr], [0.065, 0.055, 0.045], suit)
        ellipsoid(m, sh, (0.07, 0.07, 0.07), suit, 8, 5)
        ellipsoid(m, wr + (wr - el).normalized() * 0.005, (0.03, 0.035, 0.04), shirt, 8, 4,
                  axis=(wr - el))
        hand(m, wr, (wr - el) + V((0, -s * 0.15, 0)), skin)
        hip = V((0.0, s * 0.1, 0.84))
        kn = V((0.45, s * 0.12, 0.8))
        an = V((0.38, s * 0.13, 0.36))
        limb(m, [hip, kn, an], [0.095, 0.068, 0.05], suit)
        shoe(m, an, (1, 0, -0.25), shoes)
    m.finish()


def build_fig_woman_red_seated():
    m = Model("fig_woman_red_seated", 2500)
    dress = m.mat("dress_red", "#a3221f", 0.55)
    skin = m.mat("skin", "#e2b399", 0.55)
    hair = m.mat("hair_auburn", "#7a3a1c", 0.7)
    shoes = m.mat("shoe_red", "#5c1515", 0.4)
    lips = m.mat("lipstick", "#9e1b22", 0.4)
    torso(m, [(0.76, -0.01, 0, 0.15, 0.18), (0.86, 0.01, 0, 0.13, 0.165), (0.99, 0.04, 0, 0.1, 0.135),
              (1.12, 0.07, 0, 0.12, 0.15), (1.25, 0.1, 0, 0.11, 0.165), (1.34, 0.12, 0, 0.09, 0.18),
              (1.4, 0.135, 0, 0.06, 0.1), (1.42, 0.14, 0, 0.045, 0.05)], dress)
    hc = V((0.2, 0, 1.57))
    ax = head_and_neck(m, (0.14, 0, 1.39), hc, skin, tilt=0.2, size=0.93)
    # lips hint and hair: crown cap + rolled 1940s waves at the back/sides
    ellipsoid(m, hc + V((0.075, 0, -0.065)), (0.012, 0.022, 0.009), lips, 6, 3)
    ellipsoid(m, hc + V((-0.018, 0, 0.022)), (0.09, 0.1, 0.1), hair, 12, 7, axis=ax)
    ellipsoid(m, hc + V((-0.06, 0, -0.06)), (0.06, 0.11, 0.06), hair, 10, 5, axis=(0, 1, 0))
    for s in (1, -1):
        ellipsoid(m, hc + V((-0.01, s * 0.085, -0.03)), (0.05, 0.03, 0.06), hair, 8, 5)
    for s in (1, -1):
        sh = V((0.12, s * 0.18, 1.33))
        el = V((0.3, s * 0.23, 1.1))
        wr = V((0.52, s * 0.07, 1.11))
        tube(m, sh, sh + (el - sh) * 0.45, 0.062, 0.056, dress, 8)
        ellipsoid(m, sh, (0.064, 0.064, 0.064), dress, 8, 5)
        limb(m, [sh + (el - sh) * 0.4, el, wr], [0.045, 0.04, 0.032], skin)
        hand(m, wr, (wr - el) + V((0, -s * 0.2, 0.05)), skin, 0.85)
        hip = V((0.0, s * 0.095, 0.84))
        kn = V((0.44, s * 0.08, 0.81))
        an = V((0.4, s * 0.1, 0.36))
        tube(m, hip, kn + V((0.03, 0, 0)), 0.088, 0.066, dress, 10)
        limb(m, [kn, an], [0.055, 0.04], skin, joints=False)
        ellipsoid(m, kn, (0.06, 0.06, 0.06), skin, 8, 4)
        shoe(m, an, (1, 0, -0.4), shoes, 0.23)
    # skirt drape between thighs
    ellipsoid(m, (0.24, 0, 0.83), (0.26, 0.165, 0.06), dress, 10, 5, axis=(1, 0, 0))
    m.finish()


def build_fig_counterman():
    m = Model("fig_counterman", 2500)
    white = m.mat("jacket_white", "#efece4", 0.6)
    trousers = m.mat("trousers_dark", "#2b2e33", 0.75)
    skin = m.mat("skin", "#d6a283", 0.6)
    hair = m.mat("hair_dark", "#2a1d16", 0.8)
    shoes = m.mat("shoe_black", "#121212", 0.4)
    torso(m, [(0.74, 0.0, 0, 0.14, 0.19), (0.8, 0.0, 0, 0.135, 0.185), (0.95, 0.02, 0, 0.13, 0.175), (1.1, 0.05, 0, 0.13, 0.17),
              (1.28, 0.1, 0, 0.13, 0.19), (1.42, 0.14, 0, 0.11, 0.21), (1.5, 0.16, 0, 0.07, 0.12),
              (1.53, 0.165, 0, 0.05, 0.06)], white)
    hc = V((0.22, 0, 1.69))
    ax = head_and_neck(m, (0.165, 0, 1.5), hc, skin, tilt=0.3)
    ellipsoid(m, hc + V((-0.02, 0, 0.02)), (0.088, 0.1, 0.1), hair, 10, 6, axis=ax)
    # folded paper soldier cap (wedge) sitting on the crown
    cap_c = hc + V((0.0, 0, 0.1))
    secs = []
    for x, hgt in ((-0.13, 0.05), (-0.1, 0.085), (0.0, 0.1), (0.1, 0.085), (0.13, 0.05)):
        secs.append([V((cap_c.x + x, -0.075, cap_c.z - 0.02)), V((cap_c.x + x, 0.075, cap_c.z - 0.02)),
                     V((cap_c.x + x, 0.012, cap_c.z - 0.02 + hgt)), V((cap_c.x + x, -0.012, cap_c.z - 0.02 + hgt))])
    loft(m, secs, [("c",)] * 4, lambda i, tg: white, caps=(white, white), angle=40)
    for s in (1, -1):
        sh = V((0.12, s * 0.21, 1.43))
        el = V((0.2, s * 0.26, 1.14))
        wr = V((0.44, s * 0.17, 1.02))
        limb(m, [sh, el, wr], [0.068, 0.058, 0.045], white)
        ellipsoid(m, sh, (0.072, 0.072, 0.072), white, 8, 5)
        hand(m, wr, (wr - el) + V((0, 0, -0.3)), skin)
        hip = V((0.0, s * 0.085, 0.86))
        kn = V((0.04, s * 0.1, 0.5))
        an = V((0.0, s * 0.11, 0.1))
        limb(m, [hip, kn, an], [0.085, 0.07, 0.052], trousers)
        shoe(m, an, (1, 0, 0), shoes)
    m.finish()


def build_fig_standing_man():
    m = Model("fig_standing_man", 2500)
    coat = m.mat("overcoat", "#33302c", 0.8)
    suit = m.mat("suit_dark", "#1f2126", 0.75)
    skin = m.mat("skin", "#d9a787", 0.6)
    hat = m.mat("hat_felt", "#2d2a27", 0.8)
    band = m.mat("hatband", "#121212", 0.6)
    torso(m, [(0.46, 0.0, 0, 0.17, 0.235), (0.5, 0.0, 0, 0.17, 0.235), (0.72, 0.0, 0, 0.15, 0.215),
              (0.95, 0.0, 0, 0.14, 0.195), (1.12, 0.01, 0, 0.14, 0.195), (1.3, 0.02, 0, 0.135, 0.215),
              (1.42, 0.02, 0, 0.11, 0.23), (1.48, 0.02, 0, 0.075, 0.14), (1.53, 0.025, 0, 0.065, 0.08)], coat)
    # upturned collar
    lathe(m, [(0.085, 0.0), (0.1, 0.07), (0.105, 0.1)], 12, coat, axis_mat((0.025, 0, 1.47), (0, 0, 1)), True, 60,
          caps=False)
    lathe(m, [(0.1, 0.1), (0.085, 0.0)], 12, coat, axis_mat((0.025, 0, 1.47), (0, 0, 1)), True, 60, caps=False)
    hc = V((0.04, 0, 1.66))
    head_and_neck(m, (0.025, 0, 1.5), hc, skin, tilt=0.12)
    ellipsoid(m, hc + V((-0.02, 0, 0.01)), (0.085, 0.1, 0.1), hat, 10, 6)
    fedora(m, hc + V((0.006, 0, 0.065)), hat, band, tilt=0.15)
    for s in (1, -1):
        sh = V((0.0, s * 0.225, 1.4))
        el = V((0.03, s * 0.26, 1.12))
        wr = V((0.09, s * 0.215, 0.92))
        limb(m, [sh, el, wr], [0.075, 0.065, 0.058], coat)
        ellipsoid(m, sh, (0.08, 0.08, 0.08), coat, 8, 5)
        # pocket flap where the hand disappears
        box(m, (0.12, s * 0.2, 0.9), (0.03, 0.12, 0.03), coat, 0.008, R=Matrix.Rotation(-s * 0.3, 4, "X"))
        hip = V((0.0, s * 0.1, 0.62))
        kn = V((0.02, s * 0.105, 0.48))
        an = V((0.0, s * 0.11, 0.1))
        limb(m, [hip, kn, an], [0.085, 0.07, 0.054], suit)
        shoe(m, an, (1, s * 0.12, 0), suit)
    m.finish()


def build_fig_usherette():
    m = Model("fig_usherette", 2500)
    navy = m.mat("uniform_navy", "#1d2742", 0.65)
    gold = m.mat("gold_stripe", "#c89e4c", 0.35, 0.8)
    skin = m.mat("skin", "#e6b99c", 0.55)
    hair = m.mat("hair_blonde", "#d8b46a", 0.6)
    shoes = m.mat("shoe_black", "#121212", 0.4)
    lean = 0.06  # leaning on her right side (-Y) against the wall
    torso(m, [(0.84, 0.0, -0.01, 0.13, 0.17), (0.93, 0.0, -0.015, 0.12, 0.16), (1.03, 0.01, -0.025, 0.095, 0.13),
              (1.16, 0.02, -0.035, 0.11, 0.15), (1.28, 0.03, -0.045, 0.105, 0.165), (1.37, 0.035, -0.05, 0.085, 0.18),
              (1.42, 0.04, -0.055, 0.06, 0.1), (1.45, 0.045, -0.058, 0.045, 0.05)], navy)
    # gold collar trim and jacket hem stripe
    lathe(m, [(0.07, 0.0), (0.072, 0.025)], 10, gold, axis_mat((0.045, -0.057, 1.425), (0, 0, 1)), True, 60)
    hc = V((0.09, -0.07, 1.59))
    ax = head_and_neck(m, (0.045, -0.058, 1.44), hc, skin, tilt=0.42, size=0.92)
    ellipsoid(m, hc + V((-0.025, 0, 0.02)), (0.09, 0.1, 0.105), hair, 12, 7, axis=ax)
    ellipsoid(m, hc + V((-0.06, 0, -0.08)), (0.06, 0.11, 0.08), hair, 10, 5)  # shoulder-length waves
    for s in (1, -1):
        ellipsoid(m, hc + V((-0.02, s * 0.085, -0.06)), (0.05, 0.035, 0.07), hair, 8, 5)
    # right arm (-Y): elbow propped on left forearm, hand at chin
    shR = V((0.03, -0.215, 1.35))
    elR = V((0.17, -0.12, 1.1))
    wrR = V((0.15, -0.075, 1.44))
    limb(m, [shR, elR, wrR], [0.058, 0.05, 0.036], navy)
    ellipsoid(m, shR, (0.062, 0.062, 0.062), navy, 8, 5)
    hand(m, wrR, (wrR - elR) + V((-0.25, 0, 0)), skin, 0.85)
    # left arm across the waist under the right elbow
    shL = V((0.03, 0.12, 1.36))
    elL = V((0.07, 0.17, 1.1))
    wrL = V((0.17, -0.06, 1.06))
    limb(m, [shL, elL, wrL], [0.058, 0.05, 0.036], navy)
    ellipsoid(m, shL, (0.062, 0.062, 0.062), navy, 8, 5)
    hand(m, wrL, (wrL - elL), skin, 0.85)
    # legs: weight on right, left knee relaxed & crossing
    legs = [((0.0, -0.08, 0.86), (0.02, -0.09, 0.48), (0.0, -0.09, 0.1), -1),
            ((0.0, 0.07, 0.86), (0.08, 0.02, 0.48), (0.06, -0.02, 0.1), 1)]
    for hip, kn, an, s in legs:
        limb(m, [V(hip), V(kn), V(an)], [0.085, 0.064, 0.048], navy)
        # gold trouser stripe on the outer seam
        off = V((0, s * 0.006, 0))
        o1 = V(hip) + V((0, s * 0.082, -0.05))
        o2 = V(kn) + V((0, s * 0.065, 0))
        o3 = V(an) + V((0, s * 0.05, 0.03))
        sweep(m, [o1 + off, o2 + off, o3 + off], 0.011, gold, 4)
        shoe(m, V(an), (1, s * 0.15, 0), shoes, 0.24)
    m.finish()


# --------------------------------------------------------------------------------------------
# Street props
# --------------------------------------------------------------------------------------------
def build_streetlamp():
    m = Model("prop_streetlamp", 1200)
    iron = m.mat("cast_iron", "#1e2c2a", 0.55, 0.55)
    glow = m.mat("glow_lamp", "#fff0c8", 0.2, 0.0, "#ffc866", 3.5)
    prof = [(0, 0), (0.27, 0), (0.27, 0.06), (0.235, 0.09), (0.215, 0.3), (0.25, 0.33), (0.25, 0.37),
            (0.185, 0.44), (0.16, 0.66), (0.125, 0.9), (0.115, 1.0), (0.145, 1.04), (0.145, 1.1),
            (0.1, 1.15), (0.095, 1.2), (0.072, 4.2), (0.1, 4.25), (0.1, 4.33), (0.07, 4.38), (0.062, 5.05),
            (0.09, 5.1), (0.06, 5.16), (0.035, 5.3), (0, 5.36)]
    fluted = set(range(4, 8)) | {14, 15}

    def mod(k, s):
        if k in (4, 5, 6) or k in (14, 15):
            return 1.0 + (0.07 if s % 2 == 0 else -0.07)
        return 1.0

    lathe(m, prof, 14, iron, None, True, 50, mod=mod)
    # gooseneck arm out over +X with a scroll bracket underneath
    arm = [(0.04, 0, 4.95), (0.22, 0, 5.08), (0.45, 0, 5.18), (0.7, 0, 5.2), (0.9, 0, 5.14), (1.02, 0, 5.04),
           (1.06, 0, 4.98)]
    sweep(m, arm, [0.042, 0.04, 0.037, 0.034, 0.032, 0.03, 0.03], iron, 8)
    scroll = []
    for i in range(10):
        a = 1.3 * PI * i / 9
        rr = 0.17 * (1 - 0.6 * i / 9)
        scroll.append((0.2 + rr * math.cos(a + PI), 0, 4.82 + rr * math.sin(a + PI) * -1.0 + 0.1 * i / 9))
    sweep(m, [(0.05, 0, 4.55)] + scroll[2:], 0.018, iron, 5)
    # lantern: iron cap + teardrop glow globe + bottom finial  (globe ~4.55-4.92 m)
    cx = 1.06
    lathe(m, [(0, 5.02), (0.04, 5.0), (0.05, 4.98), (0.17, 4.93), (0.19, 4.905), (0.13, 4.89)], 10, iron,
          axis_mat((cx, 0, 0), (0, 0, 1)), True, 50)
    lathe(m, [(0.13, 4.89), (0.175, 4.82), (0.185, 4.72), (0.16, 4.63), (0.1, 4.57), (0.04, 4.54), (0, 4.535)],
          12, glow, axis_mat((cx, 0, 0), (0, 0, 1)), True, 60)
    lathe(m, [(0.0, 4.55), (0.03, 4.53), (0.015, 4.48), (0, 4.46)], 8, iron, axis_mat((cx, 0, 0), (0, 0, 1)))
    # small ladder-rest crossbar near the top (classic NYC detail)
    tube(m, (0, -0.28, 4.3), (0, 0.28, 4.3), 0.02, 0.02, iron, 6)
    for s in (1, -1):
        ellipsoid(m, (0, s * 0.29, 4.3), (0.03, 0.03, 0.03), iron, 6, 4)
    m.finish()


def build_hydrant():
    m = Model("prop_hydrant", 1200)
    green = m.mat("hydrant_green", "#1f5a46", 0.5, 0.25)
    dark = m.mat("hydrant_cap", "#263b33", 0.45, 0.4)
    prof = [(0, 0), (0.17, 0), (0.17, 0.045), (0.135, 0.065), (0.125, 0.1), (0.118, 0.6), (0.145, 0.625),
            (0.145, 0.67), (0.125, 0.69), (0.12, 0.74), (0.1, 0.8), (0.065, 0.835), (0.04, 0.845), (0, 0.848)]
    lathe(m, prof, 16, lambda k: dark if k in (1, 2, 6, 7) else green, None, True, 50)
    lathe(m, [(0.045, 0.84), (0.045, 0.88), (0.035, 0.9), (0, 0.905)], 5, dark, None, False, 30)
    for ax, rad, ln in (((0, 1, 0), 0.05, 0.12), ((0, -1, 0), 0.05, 0.12), ((1, 0, 0), 0.07, 0.13)):
        M = axis_mat((0, 0, 0.5), ax)
        lathe(m, [(0, 0.0), (rad, 0.0), (rad, ln * 0.6), (rad * 1.25, ln * 0.62), (rad * 1.25, ln * 0.78)],
              12, green, M, True, 50)
        lathe(m, [(rad * 1.12, ln * 0.78), (rad * 1.12, ln), (0, ln + 0.004)], 6, dark, M, False, 30)
    m.finish()


def build_barber_pole():
    m = Model("prop_barber_pole", 1200)
    red = m.mat("barber_red", "#c4211f", 0.35)
    white = m.mat("barber_white", "#f3eee2", 0.3)
    blue = m.mat("barber_blue", "#1f3f8f", 0.35)
    brass = m.mat("brass", "#c89e4c", 0.25, 0.9)
    glow = m.mat("glow_lamp", "#fff0c8", 0.2, 0.0, "#ffc866", 3.0)
    ped = m.mat("pedestal_iron", "#1e2c2a", 0.5, 0.5)
    q = math.sqrt(2.0)
    prof = [(0, 0), (0.24 * q, 0), (0.24 * q, 0.06), (0.215 * q, 0.08), (0.2 * q, 0.1), (0.19 * q, 0.12),
            (0.18 * q, 0.44), (0.2 * q, 0.47), (0.22 * q, 0.5), (0.22 * q, 0.53), (0.19 * q, 0.55), (0, 0.55)]
    lathe(m, prof, 4, ped, None, False, 20, phase=PI / 4)
    # brass bottom collar
    lathe(m, [(0, 0.55), (0.12, 0.55), (0.125, 0.585), (0.1, 0.61), (0.105, 0.66), (0, 0.66)],
          12, brass, None, True, 50)
    z0, z1, rc = 0.64, 2.32, 0.09
    # The pole is a twisted cylinder grid: each face column follows a helix, so stripes are
    # true geometry/material columns (red, white, blue, white) x3 -> 120-degree symmetric; spinning
    # the whole prop around its vertical axis reads as rising stripes.
    cols, rows, turns = 12, 30, 3.0
    pattern = [red, white, blue, white]
    t = bmesh.new()
    grid = []
    for i in range(rows + 1):
        u = i / rows
        z = z0 + (z1 - z0) * u
        tw = turns * 2 * PI * u
        grid.append([t.verts.new((rc * math.cos(2 * PI * j / cols + tw), rc * math.sin(2 * PI * j / cols + tw), z))
                     for j in range(cols)])
    for i in range(rows):
        for j in range(cols):
            j2 = (j + 1) % cols
            f = t.faces.new([grid[i][j], grid[i][j2], grid[i + 1][j2], grid[i + 1][j]])
            f.material_index = pattern[j % 4]
            f.smooth = True
    for ring in (grid[0], grid[-1]):
        f = t.faces.new(ring)
        f.material_index = white
        f.smooth = False
    m.commit(t, 60, recalc=True, mat_sharp=False)
    # brass top cap, glowing globe, finial
    lathe(m, [(0, z1 - 0.02), (0.105, z1 - 0.02), (0.12, z1 + 0.02), (0.1, z1 + 0.06), (0.06, z1 + 0.08),
              (0, z1 + 0.08)], 12, brass, None, True, 50)
    gc = z1 + 0.2
    lathe(m, [(0, gc - 0.14)] + [(0.135 * math.sin(PI * i / 8), gc - 0.135 * math.cos(PI * i / 8))
                                 for i in range(1, 8)] + [(0, gc + 0.135)], 10, glow, None, True, 60)
    lathe(m, [(0, gc + 0.12), (0.04, gc + 0.125), (0.03, gc + 0.17), (0.012, gc + 0.22), (0, gc + 0.24)], 6,
          brass, None, True, 50)
    m.finish()


def build_bench():
    m = Model("prop_bench", 1200)
    wood = m.mat("wood_slats", "#7d5434", 0.7)
    iron = m.mat("cast_iron", "#1e2c2a", 0.55, 0.55)
    end = [(0.32, 0.0), (0.24, 0.0), (0.2, 0.36), (-0.12, 0.36), (-0.17, 0.0), (-0.26, 0.0), (-0.22, 0.4),
           (-0.31, 0.88), (-0.25, 0.9), (-0.16, 0.46), (0.22, 0.46), (0.24, 0.62), (0.34, 0.645), (0.335, 0.59),
           (0.29, 0.575), (0.28, 0.4)]
    for y in (-0.82, 0.82):
        extrude(m, end, 0.05, iron, Matrix.Translation((0, y, 0)), bevel=0.008)
    mid = [(0.18, 0.36), (0.2, 0.46), (-0.16, 0.46), (-0.27, 0.86), (-0.22, 0.87), (-0.12, 0.4), (-0.12, 0.36)]
    extrude(m, mid, 0.04, iron, None)
    L = 1.82
    for i, x in enumerate((-0.12, -0.025, 0.07, 0.165)):
        box(m, (x, 0, 0.48), (0.085, L, 0.035), wood, 0.008)
    # back slats along the leaning back support line
    a, b = V((-0.175, 0, 0.52)), V((-0.285, 0, 0.86))
    d = (b - a)
    ang = math.atan2(d.x, d.z)
    for u in (0.12, 0.47, 0.82):
        p = a + d * u
        box(m, (p.x - 0.03, 0, p.z), (0.03, L, 0.085), wood, 0.008, R=Matrix.Rotation(ang, 4, "Y"))
    # under-seat stretcher rod
    tube(m, (0.04, -0.82, 0.25), (0.04, 0.82, 0.25), 0.015, 0.015, iron, 6)
    m.finish()


# --------------------------------------------------------------------------------------------
# Validation: re-import each GLB in a fresh scene, report bounds in glTF axes
# --------------------------------------------------------------------------------------------
def validate(names):
    print("\n=== re-import validation (glTF axes: X fwd, Y up, Z = -Blender Y) ===")
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        path = os.path.join(OUT_DIR, name + ".glb")
        bpy.ops.import_scene.gltf(filepath=path)
        mn = V((1e9, 1e9, 1e9))
        mx = V((-1e9, -1e9, -1e9))
        tris = 0
        mats = set()
        objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        for o in objs:
            for v in o.data.vertices:
                w = o.matrix_world @ v.co
                g = V((w.x, w.z, -w.y))
                mn = V((min(mn[i], g[i]) for i in range(3)))
                mx = V((max(mx[i], g[i]) for i in range(3)))
            o.data.calc_loop_triangles()
            tris += len(o.data.loop_triangles)
            mats |= {s.material.name for s in o.material_slots if s.material}
        kb = os.path.getsize(path) / 1024.0
        print("[ok] %-26s objs=%d tris=%5d  %6.1f KB  mats=%d  X[%.2f,%.2f] Y[%.2f,%.2f] Z[%.2f,%.2f]  size=%.2fx%.2fx%.2f"
              % (name + ".glb", len(objs), tris, kb, len(mats), mn.x, mx.x, mn.y, mx.y, mn.z, mx.z,
                 mx.x - mn.x, mx.y - mn.y, mx.z - mn.z))


BUILDERS = [
    build_checker_cab, build_coupe, build_milk_truck, build_police, build_limo, build_streetcar,
    build_train_car,
    # fig_* GLBs are now built by build_hopper_figures.py (sculpted SDF figures); the legacy
    # build_fig_* mannequins below are kept for reference but no longer run by default, so re-running
    # this script does not clobber them. Pass e.g. `-- fig_counterman` to force a legacy rebuild.
    build_streetlamp, build_hydrant, build_barber_pole, build_bench,
]

if __name__ == "__main__":
    import sys
    only = None
    if "--" in sys.argv:
        only = set(sys.argv[sys.argv.index("--") + 1:])
    legacy = [build_fig_man_fedora_seated, build_fig_woman_red_seated, build_fig_counterman,
              build_fig_standing_man, build_fig_usherette]
    for b in BUILDERS + ([f for f in legacy if only and f.__name__.replace("build_", "") in only]):
        nm = b.__name__.replace("build_", "")
        if only and nm not in only:
            continue
        b()
    validate([r[0] for r in RESULTS])
    print("\n=== summary ===")
    for (n, tr, mx, kb, mats) in RESULTS:
        print("%-26s %5d tris (<=%d)  %6.1f KB  %d mats" % (n, tr, mx, kb, len(mats)))
