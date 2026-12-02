"""
Edward Hopper world: Blender-scripted hero landmark GLBs (all authored in WORLD coordinates).

  hopper_diner.glb          Nighthawks corner diner (rounded glass prow, PHILLIES fascia, horseshoe counter)
  hopper_early_sunday.glb   Early Sunday Morning 2-storey brick shopfront row (facade faces -X)
  hopper_ny_movie.glb       New York Movie theatre front (Art Deco marquee, MOVIE blade sign)
  hopper_gas_station.glb    "Gas" roadside station (clapboard booth, canopy, three globe pumps, GAS pole sign)
  hopper_lighthouse.glb     Cape Cod "Two Lights" lighthouse + keeper's cottage on the 165 m belvedere

Geometry is built in world space (Y up, glTF axes) and converted to Blender space on the way in
(world X = Blender X, world Y = Blender Z, world Z = -Blender Y), so export_yup round-trips exactly.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background \
      --python worlds/eric-hopper-nighthawks/tools/build_hopper_landmarks.py
"""

import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets"))
os.makedirs(OUT_DIR, exist_ok=True)

# world (x, y_up, z) -> blender (x, -z, y)
W2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))

FONT_DIR = "/System/Library/Fonts/Supplemental"
FONT_FILES = {
    "sans": "Arial Bold.ttf",
    "narrow": "Arial Narrow Bold.ttf",
    "deco": "DIN Condensed Bold.ttf",
    "serif": "Georgia Bold.ttf",
}
_font_cache = {}

TAU = math.pi * 2.0


# -----------------------------------------------------------------------------
# Scene / materials
# -----------------------------------------------------------------------------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _font_cache.clear()


def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexc(h):
    h = h.lstrip("#")
    return tuple(_lin(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def make_mat(name, color, rough=0.6, metal=0.0, emit=None, strength=0.0, alpha=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    c = hexc(color)
    bsdf.inputs["Base Color"].default_value = (c[0], c[1], c[2], 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit is not None:
        e = hexc(emit)
        bsdf.inputs["Emission Color"].default_value = (e[0], e[1], e[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    if alpha is not None:
        bsdf.inputs["Alpha"].default_value = alpha
        for attr, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(mat, attr, val)
            except Exception:
                pass
    return mat


# -----------------------------------------------------------------------------
# Builder: accumulates world-space parts into one mesh with material slots
# -----------------------------------------------------------------------------
class Builder:
    def __init__(self, name):
        self.name = name
        self.verts = []
        self.faces = []
        self.fmat = []
        self.mats = []
        self.sharp = []

    def mi(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
            if len(self.mats) > 8:
                raise RuntimeError(f"{self.name}: more than 8 materials")
        return self.mats.index(mat)

    def add_bm(self, bm, mat, M=None, blender_space=False, sharp_deg=35.0):
        if M is not None:
            bm.transform(M)
        if not blender_space:
            bm.transform(W2B)
        bm.verts.index_update()
        base = len(self.verts)
        bm.normal_update()
        thr = math.radians(sharp_deg)
        for e in bm.edges:
            if len(e.link_faces) == 2:
                try:
                    ang = e.calc_face_angle()
                except ValueError:
                    ang = math.pi
                if ang > thr:
                    self.sharp.append((base + e.verts[0].index, base + e.verts[1].index))
        self.verts.extend(tuple(v.co) for v in bm.verts)
        idx = self.mi(mat)
        for f in bm.faces:
            self.faces.append([base + v.index for v in f.verts])
            self.fmat.append(idx)
        bm.free()

    def finalize(self):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.verts, [], self.faces)
        me.validate(clean_customdata=False)
        for m in self.mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.fmat[: len(me.polygons)])
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        keys = {(min(a, b), max(a, b)) for a, b in self.sharp}
        attr = me.attributes.get("sharp_edge") or me.attributes.new("sharp_edge", "BOOLEAN", "EDGE")
        flags = [(min(e.vertices[0], e.vertices[1]), max(e.vertices[0], e.vertices[1])) in keys for e in me.edges]
        attr.data.foreach_set("value", flags)
        me.update()
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(obj)
        return obj


CUR = None


def start(name):
    global CUR
    CUR = Builder(name)
    return CUR


# -----------------------------------------------------------------------------
# Primitives (world space, Y up)
# -----------------------------------------------------------------------------
def T(x, y, z):
    return Matrix.Translation((x, y, z))


def RY(a):
    return Matrix.Rotation(a, 4, "Y")


def RX(a):
    return Matrix.Rotation(a, 4, "X")


def RZ(a):
    return Matrix.Rotation(a, 4, "Z")


def _bevel(bm, w, seg=1):
    if w <= 0:
        return
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=w, segments=seg, affect="EDGES",
                    profile=0.5, clamp_overlap=True)


def box(mat, x0, x1, y0, y1, z0, z1, bevel=0.0, seg=1, M=None):
    x0, x1 = min(x0, x1), max(x0, x1)
    y0, y1 = min(y0, y1), max(y0, y1)
    z0, z1 = min(z0, z1), max(z0, z1)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = x1 - x0, y1 - y0, z1 - z0
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.translate(bm, vec=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), verts=bm.verts)
    if bevel > 0:
        _bevel(bm, min(bevel, 0.45 * min(sx, sy, sz)), seg)
    CUR.add_bm(bm, mat, M)


def quad(mat, pts):
    """Single (double-sided via material) quad from 4 world points."""
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    bm.faces.new(vs)
    CUR.add_bm(bm, mat)


def quad_x(mat, x, y0, y1, z0, z1, face=-1):
    """Quad in the plane X=x, front side facing world -X (face=-1) or +X (face=1)."""
    pts = [(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)]
    quad(mat, pts if face < 0 else pts[::-1])


def quad_z(mat, z, x0, x1, y0, y1, face=1):
    """Quad in the plane Z=z, front side facing world +Z (face=1) or -Z (face=-1)."""
    pts = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    quad(mat, pts if face > 0 else pts[::-1])


def boxc(mat, c, size, ry=0.0, bevel=0.0, M=None):
    """Box of size (sx, sy, sz) centred at c, rotated by ry about world Y."""
    sx, sy, sz = size
    Mm = T(*c) @ RY(ry)
    if M is not None:
        Mm = M @ Mm
    box(mat, -sx / 2, sx / 2, -sy / 2, sy / 2, -sz / 2, sz / 2, bevel=bevel, M=Mm)


def lathe(mat, cx, cz, prof, segs=16, cap=True, M=None, phase=0.0, sharp=None):
    bm = bmesh.new()
    rings = []
    for r, y in prof:
        if r < 1e-6:
            rings.append([bm.verts.new((cx, y, cz))])
        else:
            rings.append([bm.verts.new((cx + r * math.cos(phase + TAU * k / segs), y,
                                        cz + r * math.sin(phase + TAU * k / segs)))
                          for k in range(segs)])
    for i in range(len(rings) - 1):
        A, Bv = rings[i], rings[i + 1]
        if len(A) == 1 and len(Bv) == 1:
            continue
        for k in range(segs):
            k2 = (k + 1) % segs
            if len(A) == 1:
                bm.faces.new((A[0], Bv[k2], Bv[k]))
            elif len(Bv) == 1:
                bm.faces.new((A[k], A[k2], Bv[0]))
            else:
                bm.faces.new((A[k], A[k2], Bv[k2], Bv[k]))
    if cap:
        if len(rings[0]) > 2:
            bm.faces.new(rings[0])
        if len(rings[-1]) > 2:
            bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sharp is None:
        sharp = max(35.0, 360.0 / segs + 8.0)
    CUR.add_bm(bm, mat, M, sharp_deg=sharp)


def cyl(mat, x, z, y0, y1, r0, r1=None, segs=16, cap=True):
    lathe(mat, x, z, [(r0, y0), (r0 if r1 is None else r1, y1)], segs=segs, cap=cap)


def cyl_axis(mat, p0, p1, r, segs=10, r1=None):
    """Cylinder between two world points."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    q = d.normalized().to_track_quat("Y", "Z")
    M = T(*p0) @ q.to_matrix().to_4x4()
    lathe(mat, 0, 0, [(r, 0.0), (r if r1 is None else r1, L)], segs=segs, M=M)


def sphere(mat, c, r, u=8, v=5):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
    bmesh.ops.translate(bm, vec=c, verts=bm.verts)
    CUR.add_bm(bm, mat, sharp_deg=179.0)


def tube(mat, pts, r, segs=8, closed=False, cap=True):
    pts = [Vector(p) for p in pts]
    n = len(pts)
    bm = bmesh.new()
    rings = []
    for i in range(n):
        if closed:
            t = (pts[(i + 1) % n] - pts[i - 1])
        else:
            t = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
        t.normalize()
        ref = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
        nn = t.cross(ref).normalized()
        bb = t.cross(nn).normalized()
        rings.append([bm.verts.new(pts[i] + r * (math.cos(TAU * k / segs) * nn + math.sin(TAU * k / segs) * bb))
                      for k in range(segs)])
    last = n if closed else n - 1
    for i in range(last):
        A, Bv = rings[i], rings[(i + 1) % n]
        for k in range(segs):
            k2 = (k + 1) % segs
            bm.faces.new((A[k], A[k2], Bv[k2], Bv[k]))
    if cap and not closed:
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    CUR.add_bm(bm, mat, sharp_deg=max(35.0, 360.0 / segs + 8.0))


def prism(mat, poly, y0, y1, M=None):
    """Extrude a polygon given in world (x, z) between y0 and y1."""
    bm = bmesh.new()
    bot = [bm.verts.new((x, y0, z)) for x, z in poly]
    top = [bm.verts.new((x, y1, z)) for x, z in poly]
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    bm.faces.new(bot)
    bm.faces.new(list(reversed(top)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    CUR.add_bm(bm, mat, M)


def _dedupe(path, closed):
    out = []
    for p in path:
        if not out or (abs(p[0] - out[-1][0]) + abs(p[1] - out[-1][1])) > 1e-5:
            out.append(p)
    if closed and len(out) > 2 and abs(out[0][0] - out[-1][0]) + abs(out[0][1] - out[-1][1]) < 1e-5:
        out.pop()
    return out


def sweep(mat, path, prof, closed=False, cap=True):
    """Sweep a closed 2D profile (u, y) along a horizontal path of (x, z) points.
    u is measured along the path's left normal n = (-t.z, t.x) (outward for the paths used here)."""
    path = _dedupe(path, closed)
    n = len(path)
    bm = bmesh.new()
    rings = []
    for i in range(n):
        px, pz = path[i]
        tin = tout = None
        if closed or i > 0:
            a = path[i - 1]
            tin = Vector((px - a[0], pz - a[1])).normalized()
        if closed or i < n - 1:
            b = path[(i + 1) % n]
            tout = Vector((b[0] - px, b[1] - pz)).normalized()
        tin = tin or tout
        tout = tout or tin
        nin = Vector((-tin.y, tin.x))
        nout = Vector((-tout.y, tout.x))
        nm = (nin + nout)
        nm = nm.normalized() if nm.length > 1e-6 else nin
        s = 1.0 / max(0.25, nm.dot(nin))
        rings.append([bm.verts.new((px + nm.x * u * s, y, pz + nm.y * u * s)) for u, y in prof])
    m = len(prof)
    last = n if closed else n - 1
    for i in range(last):
        A, Bv = rings[i], rings[(i + 1) % n]
        for k in range(m):
            k2 = (k + 1) % m
            bm.faces.new((A[k], A[k2], Bv[k2], Bv[k]))
    if cap and not closed:
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    CUR.add_bm(bm, mat)


def circle_prof(cu, cy, r, n=8):
    return [(cu + r * math.cos(TAU * k / n), cy + r * math.sin(TAU * k / n)) for k in range(n)]


def _font(key):
    if key in _font_cache:
        return _font_cache[key]
    f = None
    path = os.path.join(FONT_DIR, FONT_FILES.get(key, ""))
    if os.path.isfile(path):
        try:
            f = bpy.data.fonts.load(path, check_existing=True)
        except Exception:
            f = None
    _font_cache[key] = f
    return f


def text(mat, body, c, ry=0.0, height=0.4, depth=0.05, max_w=None, font="sans", res=1, back=False):
    """Extruded 3D text centred at c. Letters face local +Z rotated by ry about Y
    (ry=0 faces world +Z, pi/2 faces +X, -pi/2 faces -X, pi faces -Z). height = cap height."""
    cu = bpy.data.curves.new("txt", type="FONT")
    cu.body = body
    cu.size = 1.0
    cu.extrude = 0.5
    cu.resolution_u = res
    f = _font(font)
    if f is not None:
        cu.font = f
    ob = bpy.data.objects.new("txt", cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if not back:  # drop the hidden back cap (letters sit on a board)
        bm.normal_update()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.9], context="FACES_ONLY")
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(0.5), verts=bm.verts, edges=bm.edges)
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    w0, h0 = max(xs) - min(xs), max(ys) - min(ys)
    s = height / h0
    if max_w is not None and w0 * s > max_w:
        s = max_w / w0
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    bmesh.ops.translate(bm, vec=(-cx, -cy, 0), verts=bm.verts)
    bmesh.ops.scale(bm, vec=(s, s, depth), verts=bm.verts)
    CUR.add_bm(bm, mat, T(*c) @ RY(ry))


def rounded_L(x_west, line_z, line_x, z_north, r, segs=12):
    """Path running east along Z=line_z, rounding a convex corner (radius r) and heading north (-Z) along X=line_x."""
    cx, cz = line_x - r, line_z - r
    pts = [(x_west, line_z)]
    if r > 1e-3:
        for i in range(segs + 1):
            a = (math.pi / 2) * i / segs
            pts.append((cx + r * math.sin(a), cz + r * math.cos(a)))
    else:
        pts.append((line_x, line_z))
    pts.append((line_x, z_north))
    return _dedupe(pts, False)


def path_len(pts):
    return sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def path_at(pts, s):
    """Point and unit tangent at arc length s along a polyline of (x, z)."""
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        L = math.dist(a, b)
        if s <= L or i == len(pts) - 2:
            t = min(max(s / L, 0.0), 1.0)
            tx, tz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), (tx, tz)
        s -= L
    return pts[-1], (1.0, 0.0)


def tangent_ry(t):
    """Rotation about Y mapping local +X to tangent t=(tx, tz) (local +Z then = left normal)."""
    return math.atan2(-t[1], t[0])


# -----------------------------------------------------------------------------
# Export + validation
# -----------------------------------------------------------------------------
REPORT = []


def export(filename):
    obj = CUR.finalize()
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
        export_draco_mesh_compression_enable=False, export_materials="EXPORT",
        export_texcoords=True, export_normals=True, export_animations=False,
    )
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    kb = os.path.getsize(path) / 1024.0
    print(f"[hopper] exported {filename}: {tris} tris, {kb:.1f} KB")
    validate(path, filename)


def validate(path, filename):
    reset()
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    lo = [1e9] * 3
    hi = [-1e9] * 3
    tris = 0
    mats = []
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        for m in me.materials:
            if m and m.name not in mats:
                mats.append(m.name)
        for v in me.vertices:
            w = o.matrix_world @ v.co
            g = (w.x, w.z, -w.y)  # glTF/world axes
            for k in range(3):
                lo[k] = min(lo[k], g[k])
                hi[k] = max(hi[k], g[k])
    kb = os.path.getsize(path) / 1024.0
    line = (f"{filename}: objects={len(objs)} tris={tris} size={kb:.1f}KB mats={mats}\n"
            f"    bounds X[{lo[0]:.2f},{hi[0]:.2f}] Y[{lo[1]:.2f},{hi[1]:.2f}] Z[{lo[2]:.2f},{hi[2]:.2f}]")
    print("[hopper] VALIDATE " + line)
    REPORT.append(line)
    assert len(objs) == 1, "expected a single mesh"
    assert tris <= 25000, f"{filename} over tri budget"
    assert kb <= 700.0, f"{filename} over size budget"


# =============================================================================
# 1. NIGHTHAWKS DINER
# =============================================================================
def build_diner():
    reset()
    start("hopper_diner")
    rnd = random.Random(1942)
    glass = make_mat("glass_diner", "#bfe6cf", rough=0.06, alpha=0.36)
    lamp = make_mat("glow_lamp", "#fff3d2", rough=0.3, emit="#ffe2a0", strength=3.2)
    gwall = make_mat("glow_diner_wall", "#f4d77e", rough=0.55, emit="#ffc866", strength=2.2)
    cream = make_mat("cream_plaster", "#ece7da", rough=0.72)
    emer = make_mat("emerald_trim", "#1a4f43", rough=0.4, metal=0.05)
    mah = make_mat("mahogany", "#4c2618", rough=0.45)
    red = make_mat("crimson", "#8a1c24", rough=0.42)
    brass = make_mat("brass_chrome", "#cdb27a", rough=0.24, metal=0.92)

    ZS, XE, R = -6.85, -6.45, 1.6  # glass line south / east, prow radius

    # --- storefront sweeps --------------------------------------------------
    glass_a = rounded_L(-14.95, ZS, XE, -10.5, R)
    glass_b = [(XE, -12.0), (XE, -15.0)]
    full_glass = rounded_L(-14.95, ZS, XE, -15.0, R)
    fascia = rounded_L(-15.5, ZS, XE, -15.5, R)

    bulk = [(-0.12, 0.14), (0.10, 0.14), (0.10, 0.98), (-0.12, 0.98)]
    sill = [(-0.15, 0.98), (0.13, 0.98), (0.13, 1.03), (0.10, 1.08), (-0.15, 1.08)]
    kick = [(0.09, 0.30), (0.115, 0.30), (0.115, 0.34), (0.09, 0.34)]
    gl = [(-0.012, 1.08), (0.012, 1.08), (0.012, 3.06), (-0.012, 3.06)]
    for p in (glass_a, glass_b):
        sweep(emer, p, bulk)
        sweep(brass, p, sill)
        sweep(brass, p, kick)
        sweep(glass, p, gl)
    sweep(brass, full_glass, [(-0.06, 3.04), (0.05, 3.04), (0.05, 3.14), (-0.06, 3.14)])
    sweep(cream, fascia, [(-0.30, 3.12), (0.10, 3.12), (0.13, 3.15), (0.13, 3.22), (0.16, 3.25),
                          (0.16, 3.92), (0.19, 3.95), (0.19, 4.02), (0.23, 4.06), (0.23, 4.25), (-0.30, 4.25)])
    sweep(emer, fascia, [(0.225, 4.10), (0.245, 4.10), (0.245, 4.16), (0.225, 4.16)])
    sweep(brass, fascia, [(0.125, 3.17), (0.14, 3.17), (0.14, 3.2), (0.125, 3.2)])

    # door gap (east face, Z -12..-10.5): jambs, header, transom
    for zj in (-10.5, -12.0):
        box(brass, XE - 0.07, XE + 0.07, 0.14, 2.64, zj - 0.045, zj + 0.045, bevel=0.01)
    box(brass, XE - 0.07, XE + 0.07, 2.55, 2.64, -12.0, -10.5, bevel=0.01)
    box(glass, XE - 0.012, XE + 0.012, 2.64, 3.06, -12.0, -10.5)
    box(brass, XE - 0.03, XE + 0.03, 2.64, 3.06, -11.27, -11.23)
    # open door leaf swung inward (glass + chrome frame)
    leaf = T(XE - 0.05, 0, -10.55) @ RY(math.radians(70))
    box(brass, 0.0, 0.05, 0.16, 2.5, -0.85, 0.0, M=leaf @ T(0, 0, 0))
    box(glass, 0.01, 0.04, 0.4, 2.3, -0.8, -0.05, M=leaf)
    box(brass, -0.03, 0.08, 1.05, 1.1, -0.75, -0.6, M=leaf)

    # mullions
    def mull(x, z, along_x, w=0.05):
        if along_x:
            box(brass, x - w / 2, x + w / 2, 1.04, 3.08, z - 0.035, z + 0.035)
        else:
            box(brass, x - 0.035, x + 0.035, 1.04, 3.08, z - w / 2, z + w / 2)
    for x in (-14.95, -13.55, -12.15, -10.75, -9.35, XE - R):
        mull(x, ZS, True, 0.07 if x == -14.95 else 0.05)
    for z in (ZS - R, -13.5, -15.0):
        mull(XE, z, False, 0.07 if z == -15.0 else 0.05)

    # piers, back walls, roof slab
    box(cream, -15.5, -14.93, 0.14, 3.12, -7.12, -6.62, bevel=0.02)
    box(emer, -15.52, -14.91, 0.14, 0.62, -7.14, -6.6, bevel=0.01)
    box(cream, -6.68, -6.22, 0.14, 3.12, -15.5, -14.97, bevel=0.02)
    box(emer, -6.7, -6.2, 0.14, 0.62, -15.52, -14.95, bevel=0.01)
    box(cream, -15.5, -15.0, 0.14, 4.25, -15.5, -7.12)
    box(cream, -15.0, -6.68, 0.14, 4.25, -15.5, -15.0)
    box(emer, -15.56, -15.48, 0.14, 0.62, -15.56, -7.12, bevel=0.01)
    box(emer, -15.56, -6.68, 0.14, 0.62, -15.56, -15.48, bevel=0.01)
    box(cream, -15.56, -15.44, 4.04, 4.25, -15.56, -7.0, bevel=0.015)
    box(cream, -15.56, -6.62, 4.04, 4.25, -15.56, -15.44, bevel=0.015)
    for z in (-13.4, -10.6):  # pilaster strips on the plain west wall
        box(cream, -15.55, -15.48, 0.62, 4.04, z - 0.25, z + 0.25, bevel=0.015)
    for x in (-12.6, -9.4):
        box(cream, x - 0.25, x + 0.25, 0.62, 4.04, -15.55, -15.48, bevel=0.015)
    roof = rounded_L(-15.0, ZS, XE, -15.0, R) + [(-15.0, -15.0)]
    prism(cream, roof, 3.14, 4.2)

    # ceiling light strips (the painting's fluorescent glow) + housings
    for d, rr, xw, zn in ((1.0, 0.6, -12.45, -14.8), (3.1, 0.9, -12.45, -14.3)):
        p = rounded_L(xw, ZS - d, XE - d, zn, rr)
        sweep(lamp, p, [(-0.075, 3.0), (0.075, 3.0), (0.075, 3.08), (-0.075, 3.08)])
        sweep(brass, p, [(-0.11, 3.075), (0.11, 3.075), (0.11, 3.14), (-0.11, 3.14)])

    # --- kitchen / back wall block -----------------------------------------
    KX = -12.6
    box(cream, -15.0, KX, 0.14, 3.14, -15.0, -7.5)
    box(gwall, KX, KX + 0.03, 1.0, 3.04, -14.95, -7.55)
    box(emer, KX, KX + 0.03, 0.14, 1.0, -14.95, -7.55)
    box(brass, KX, KX + 0.045, 0.98, 1.02, -14.95, -7.55)
    box(emer, -15.0, KX, 0.14, 1.0, -7.5, -7.47)
    box(brass, -15.0, KX, 0.98, 1.02, -7.5, -7.46)
    # north interior wall glow + wainscot
    box(gwall, KX, XE - 0.25, 1.0, 3.04, -15.0, -14.97)
    box(emer, KX, XE - 0.25, 0.14, 1.0, -15.0, -14.97)
    box(brass, KX, XE - 0.25, 0.98, 1.02, -15.0, -14.955)
    # kitchen swing door with porthole
    box(cream, KX, KX + 0.07, 0.14, 2.28, -14.42, -14.32)
    box(cream, KX, KX + 0.07, 0.14, 2.28, -13.38, -13.28)
    box(cream, KX, KX + 0.07, 2.2, 2.28, -14.42, -13.28)
    box(mah, KX, KX + 0.055, 0.14, 2.2, -14.32, -13.38, bevel=0.012)
    box(brass, KX + 0.05, KX + 0.06, 0.2, 0.5, -14.3, -13.4)
    tube(brass, [(KX + 0.06, 1.6 + 0.15 * math.sin(a), -13.85 + 0.15 * math.cos(a))
                 for a in [TAU * k / 14 for k in range(14)]], 0.025, segs=6, closed=True)
    lathe(lamp, 0, 0, [(0.13, 0.0), (0.13, 0.02)], segs=14, M=T(KX + 0.04, 1.6, -13.85) @ RZ(-math.pi / 2))
    # steel pass-through window to the kitchen
    for (z0, z1, y0, y1) in ((-12.45, -12.38, 1.3, 2.1), (-10.92, -10.85, 1.3, 2.1),
                             (-12.45, -10.85, 2.03, 2.1), (-12.45, -10.85, 1.3, 1.36)):
        box(brass, KX, KX + 0.07, y0, y1, z0, z1, bevel=0.01)
    box(mah, KX + 0.03, KX + 0.04, 1.36, 2.03, -12.38, -10.92)
    box(brass, KX, KX + 0.26, 1.27, 1.31, -12.5, -10.8, bevel=0.008)
    for z in (-12.05, -11.3):
        lathe(cream, KX + 0.14, z, [(0, 1.31), (0.08, 1.31), (0.11, 1.34), (0.1, 1.345), (0, 1.335)], segs=12)

    # back bar + coffee urns
    box(mah, KX, -12.0, 0.14, 0.92, -13.2, -10.45, bevel=0.02)
    box(cream, KX, -11.95, 0.92, 0.97, -13.25, -10.4, bevel=0.012)
    box(emer, -12.03, -11.99, 0.18, 0.88, -13.15, -10.5)
    urn = [(0, 0), (0.16, 0), (0.16, 0.03), (0.12, 0.06), (0.11, 0.1), (0.18, 0.13), (0.2, 0.17),
           (0.2, 0.62), (0.19, 0.66), (0.15, 0.69), (0.16, 0.72), (0.12, 0.78), (0.06, 0.84),
           (0.04, 0.86), (0.045, 0.9), (0.03, 0.93), (0, 0.94)]
    for uz in (-11.25, -12.15):
        ux, uy = -12.3, 0.97
        lathe(brass, ux, uz, [(r, uy + y) for r, y in urn], segs=18)
        for by in (0.2, 0.58):
            tube(brass, [(ux + 0.215 * math.cos(a), uy + by, uz + 0.215 * math.sin(a))
                         for a in [TAU * k / 18 for k in range(18)]], 0.012, segs=5, closed=True)
        cyl_axis(brass, (ux + 0.18, uy + 0.24, uz), (ux + 0.34, uy + 0.24, uz), 0.022, segs=8)
        cyl_axis(brass, (ux + 0.33, uy + 0.24, uz), (ux + 0.33, uy + 0.16, uz), 0.018, segs=8)
        cyl_axis(mah, (ux + 0.3, uy + 0.27, uz), (ux + 0.3, uy + 0.36, uz), 0.016, segs=6)
        cyl_axis(glass, (ux + 0.2, uy + 0.3, uz + 0.06), (ux + 0.2, uy + 0.56, uz + 0.06), 0.015, segs=6)
    # stacked cups on the back bar
    for k in range(5):
        lathe(cream, -12.25, -12.95 + 0.0 * k, [(0, 0.97 + 0.08 * k), (0.045, 0.97 + 0.08 * k),
                                                 (0.05, 1.04 + 0.08 * k), (0, 1.04 + 0.08 * k)], segs=10)

    # --- horseshoe counter ---------------------------------------------------
    cpath = rounded_L(KX, ZS - 3.1, XE - 3.1, -14.2, 0.9)
    sweep(mah, cpath, [(-0.28, 0.14), (0.2, 0.14), (0.2, 0.24), (0.26, 0.3), (0.26, 0.95), (-0.28, 0.95)])
    sweep(emer, cpath, [(0.19, 0.14), (0.215, 0.14), (0.215, 0.235), (0.19, 0.235)])
    sweep(brass, cpath, [(0.255, 0.9), (0.285, 0.9), (0.285, 0.965), (0.255, 0.965)])
    sweep(brass, cpath, [(0.255, 0.55), (0.272, 0.55), (0.272, 0.58), (0.255, 0.58)])
    sweep(cream, cpath, [(-0.34, 0.95), (0.34, 0.95), (0.37, 0.98), (0.37, 1.02), (0.34, 1.05), (-0.34, 1.05)])
    sweep(brass, cpath, circle_prof(0.40, 0.30, 0.025, 8))
    L = path_len(cpath)
    for s in (0.8, 2.2, 4.4, 5.8):  # foot-rail brackets
        (px, pz), t = path_at(cpath, s)
        boxc(brass, (px - t[1] * 0.33, 0.27, pz + t[0] * 0.33), (0.03, 0.06, 0.16), ry=tangent_ry(t))

    # stools along the outside of the counter
    spath = rounded_L(KX, ZS - 3.1 + 0.68, XE - 3.1 + 0.68, -14.2, 0.9 + 0.68)
    Ls = path_len(spath)
    base = [(0, 0.14), (0.2, 0.14), (0.2, 0.16), (0.07, 0.19), (0.035, 0.23), (0.035, 0.66),
            (0.06, 0.68), (0.17, 0.70), (0, 0.70)]
    seat = [(0, 0.70), (0.19, 0.70), (0.205, 0.73), (0.2, 0.78), (0.17, 0.80), (0, 0.80)]
    for i in range(8):
        (sx, sz), _ = path_at(spath, 0.6 + i * (Ls - 1.4) / 7)
        lathe(brass, sx, sz, base, segs=14)
        lathe(red if i % 3 != 1 else emer, sx, sz, seat, segs=14)
        tube(brass, [(sx + 0.205 * math.cos(a), 0.715, sz + 0.205 * math.sin(a))
                     for a in [TAU * k / 14 for k in range(14)]], 0.012, segs=4, closed=True)

    # counter-top props: napkin holders, mugs, shakers, pie stand
    for s in (1.0, 3.3, 5.2, 6.6):
        (px, pz), t = path_at(cpath, s)
        boxc(brass, (px, 1.11, pz), (0.12, 0.12, 0.05), ry=tangent_ry(t), bevel=0.008)
        boxc(cream, (px, 1.12, pz), (0.10, 0.1, 0.03), ry=tangent_ry(t))
    for s in (0.6, 2.0, 2.6, 4.0, 4.7, 6.1):
        (px, pz), t = path_at(cpath, s)
        mx, mz = px - t[1] * 0.16, pz + t[0] * 0.16
        lathe(cream, mx, mz, [(0, 1.05), (0.038, 1.05), (0.045, 1.14), (0.0, 1.14)], segs=10)
        lathe(cream, mx, mz, [(0, 1.05), (0.075, 1.05), (0.08, 1.06), (0, 1.06)], segs=10)
    for s in (1.6, 5.0):
        (px, pz), t = path_at(cpath, s)
        for k, m in ((0, glass), (1, glass)):
            ox = (k - 0.5) * 0.08
            lathe(m, px + t[0] * ox, pz + t[1] * ox, [(0, 1.05), (0.025, 1.05), (0.025, 1.14), (0, 1.14)], segs=8)
            lathe(brass, px + t[0] * ox, pz + t[1] * ox, [(0.025, 1.14), (0.02, 1.17), (0, 1.175)], segs=8, cap=False)
    (px, pz), _ = path_at(cpath, 2.9)
    lathe(brass, px, pz, [(0, 1.05), (0.09, 1.05), (0.09, 1.06), (0.02, 1.08), (0.02, 1.17),
                          (0.17, 1.18), (0.17, 1.195), (0, 1.195)], segs=16)
    lathe(red, px, pz, [(0, 1.195), (0.14, 1.195), (0.13, 1.24), (0, 1.245)], segs=16)
    lathe(glass, px, pz, [(0.165, 1.195), (0.165, 1.25), (0.14, 1.35), (0.08, 1.41), (0, 1.43)], segs=16, cap=False)
    sphere(brass, (px, 1.45, pz), 0.022, 6, 4)

    # --- PHILLIES fascia signs (3D lettering) --------------------------------
    # south face (faces +Z)
    zb = ZS + 0.16
    box(mah, -14.75, -8.35, 3.28, 3.92, zb, zb + 0.04, bevel=0.01)
    box(cream, -14.67, -8.43, 3.34, 3.86, zb + 0.04, zb + 0.07)
    text(red, "PHILLIES", (-12.75, 3.6, zb + 0.10), ry=0.0, height=0.38, depth=0.06, font="serif")
    text(red, "5¢ CIGARS", (-9.55, 3.6, zb + 0.10), ry=0.0, height=0.24, depth=0.05, max_w=1.9, font="sans")
    lathe(mah, 0, 0, [(0, 0), (0.05, 0.03), (0.065, 0.1), (0.065, 0.5), (0.05, 0.58), (0.03, 0.6), (0, 0.6)],
          segs=10, M=T(-11.05, 3.6, zb + 0.13) @ RZ(-math.pi / 2) @ T(0, -0.3, 0))
    lathe(red, 0, 0, [(0.068, 0.0), (0.068, 0.07)], segs=10, M=T(-11.05, 3.6, zb + 0.13) @ RZ(-math.pi / 2) @ T(0, -0.15, 0))
    # east face (faces +X)
    xb = XE + 0.16
    box(mah, xb, xb + 0.04, 3.28, 3.92, -14.75, -8.75, bevel=0.01)
    box(cream, xb + 0.04, xb + 0.07, 3.34, 3.86, -14.67, -8.83)
    text(red, "PHILLIES", (xb + 0.10, 3.6, -10.85), ry=math.pi / 2, height=0.38, depth=0.06, font="serif")
    text(red, "5¢ CIGARS", (xb + 0.10, 3.6, -13.55), ry=math.pi / 2, height=0.24, depth=0.05, max_w=1.9, font="sans")

    export("hopper_diner.glb")


# =============================================================================
# 2. EARLY SUNDAY MORNING SHOPFRONT ROW
# =============================================================================
def build_early_sunday():
    reset()
    start("hopper_early_sunday")
    rnd = random.Random(1930)
    brick = make_mat("brick_terracotta", "#b5634a", rough=0.88)
    terra = make_mat("terracotta_trim", "#9c523b", rough=0.7)
    emer = make_mat("emerald_paint", "#1a4f43", rough=0.45)
    ochre = make_mat("ochre_paint", "#c48b48", rough=0.55)
    crim = make_mat("crimson_paint", "#7a1921", rough=0.45)
    gls = make_mat("glass_shop", "#5d6f6a", rough=0.08, alpha=0.5)
    mah = make_mat("mahogany_dark", "#3a2016", rough=0.55)
    cream = make_mat("cream_trim", "#ece7da", rough=0.6)
    paints = [emer, ochre, crim]

    X0, X1, Z0, Z1, YT = 8.6, 15.0, 9.2, 22.8, 8.6
    NB = 5
    BW = (Z1 - Z0) / NB
    NW = 11
    WW = (Z1 - Z0) / NW

    # --- brick block with real window / storefront recesses (boolean) --------
    def bm_box(x0, x1, y0, y1, z0, z1):
        x0, x1 = min(x0, x1), max(x0, x1)
        z0, z1 = min(z0, z1), max(z0, z1)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(x1 - x0, y1 - y0, z1 - z0), verts=bm.verts)
        bmesh.ops.translate(bm, vec=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), verts=bm.verts)
        bm.transform(W2B)
        return bm

    def to_obj(bm, name):
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob

    block = to_obj(bm_box(X0, X1, 0.14, YT, Z0, Z1), "block")
    cutters = bpy.data.collections.new("cutters")
    bays = []
    for i in range(NB):
        z0, z1 = Z0 + i * BW, Z0 + (i + 1) * BW
        o0, o1 = z0 + 0.19, z1 - 0.19
        door_right = (i % 2 == 0)
        dz0, dz1 = (o1 - 0.92, o1) if door_right else (o0, o0 + 0.92)
        bays.append((z0, z1, o0, o1, dz0, dz1, door_right))
        for bm in (bm_box(X0 - 0.5, X0 + 0.6, 0.0, 3.25, o0, o1), bm_box(X0 - 0.5, X0 + 1.3, 0.0, 2.75, dz0, dz1)):
            ob = to_obj(bm, "cut")
            cutters.objects.link(ob)
    wins = []
    for j in range(NW):
        zc = Z0 + (j + 0.5) * WW
        wins.append(zc)
        cutters.objects.link(to_obj(bm_box(X0 - 0.5, X0 + 0.2, 5.15, 7.15, zc - 0.4, zc + 0.4), "cut"))
    side_wins = []
    for zf, sgn in ((Z0, -1), (Z1, 1)):
        for xc in (10.6, 13.2):
            side_wins.append((xc, zf, sgn))
            cutters.objects.link(to_obj(bm_box(xc - 0.4, xc + 0.4, 5.15, 7.15, zf + 0.5 * sgn, zf - 0.15 * sgn), "cut"))
    back_wins = [10.9, 13.6, 16.4, 19.1, 21.6]
    for zc in back_wins:
        cutters.objects.link(to_obj(bm_box(X1 - 0.15, X1 + 0.5, 5.15, 7.15, zc - 0.4, zc + 0.4), "cut"))
    cutters.objects.link(to_obj(bm_box(X1 - 0.3, X1 + 0.5, 0.0, 2.4, 12.0, 13.0), "cut"))
    for zc in (16.0, 19.5):
        cutters.objects.link(to_obj(bm_box(X1 - 0.15, X1 + 0.5, 1.0, 2.4, zc - 0.5, zc + 0.5), "cut"))
    mod = block.modifiers.new("cut", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.operand_type = "COLLECTION"
    mod.collection = cutters
    try:
        mod.solver = "EXACT"
    except Exception:
        pass
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(block.evaluated_get(dg))
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.0), verts=bm.verts, edges=bm.edges)
    CUR.add_bm(bm, brick, blender_space=True, sharp_deg=-1.0)
    for ob in list(cutters.objects) + [block]:
        bpy.data.objects.remove(ob)

    # --- ground floor storefronts -------------------------------------------
    names = ["BAKERY", "GROCERY", "BARBER", "HARDWARE", "LAUNDRY"]
    for i, (z0, z1, o0, o1, dz0, dz1, door_right) in enumerate(bays):
        paint = paints[i % 3]
        wz0, wz1 = (o0, dz0) if door_right else (dz1, o1)
        # back of display + shelf + wares
        box(mah, X0 + 0.55, X0 + 0.6, 0.14, 3.25, wz0, wz1)
        box(cream, X0 + 0.26, X0 + 0.58, 0.66, 0.71, wz0 + 0.02, wz1 - 0.02)
        box(cream, X0 + 0.42, X0 + 0.58, 1.55, 1.58, wz0 + 0.02, wz1 - 0.02)
        for k in range(int((wz1 - wz0) / 0.28)):
            zc = wz0 + 0.18 + k * 0.28 + rnd.uniform(-0.04, 0.04)
            if zc > wz1 - 0.12:
                break
            m = rnd.choice([cream, ochre, crim, emer])
            if rnd.random() < 0.5:
                h = rnd.uniform(0.12, 0.32)
                box(m, X0 + 0.35, X0 + 0.5, 0.71, 0.71 + h, zc - 0.08, zc + 0.08, bevel=0.01)
            else:
                cyl(m, X0 + 0.42, zc, 0.71, 0.71 + rnd.uniform(0.1, 0.25), 0.06, segs=10)
            if rnd.random() < 0.6:
                cyl(rnd.choice([cream, ochre, crim]), X0 + 0.5, zc + 0.05, 1.58, 1.58 + rnd.uniform(0.1, 0.2), 0.045, segs=8)
        # bulkhead, sill, glass, transom, frame
        box(paint, X0 + 0.12, X0 + 0.24, 0.14, 0.66, wz0, wz1, bevel=0.015)
        box(paint, X0 + 0.09, X0 + 0.12, 0.24, 0.56, wz0 + 0.1, wz1 - 0.1, bevel=0.01)
        box(cream, X0 + 0.08, X0 + 0.27, 0.64, 0.71, wz0, wz1, bevel=0.01)
        quad_x(gls, X0 + 0.21, 0.71, 3.2, wz0, wz1)
        box(paint, X0 + 0.14, X0 + 0.26, 2.7, 2.8, wz0, wz1, bevel=0.01)
        box(paint, X0 + 0.14, X0 + 0.26, 3.18, 3.25, wz0, wz1)
        for zz in (wz0 + 0.035, wz1 - 0.035):
            box(paint, X0 + 0.14, X0 + 0.26, 0.66, 3.25, zz - 0.035, zz + 0.035)
        nmull = 2 if wz1 - wz0 > 1.2 else 1
        for k in range(1, nmull):
            zz = wz0 + (wz1 - wz0) * k / nmull
            box(paint, X0 + 0.15, X0 + 0.25, 0.71, 2.7, zz - 0.025, zz + 0.025)
        for k in range(1, 4):
            zz = wz0 + (wz1 - wz0) * k / 4
            box(paint, X0 + 0.16, X0 + 0.24, 2.8, 3.18, zz - 0.015, zz + 0.015)
        # recessed door
        dx = X0 + 1.25
        box(mah, dx, dx + 0.05, 0.14, 2.75, dz0, dz1)
        box(paint, dx - 0.05, dx, 0.14, 2.32, dz0 + 0.06, dz1 - 0.06, bevel=0.012)
        quad_x(gls, dx - 0.06, 1.2, 2.18, dz0 + 0.16, dz1 - 0.16)
        box(paint, dx - 0.07, dx - 0.04, 0.3, 0.95, dz0 + 0.16, dz1 - 0.16, bevel=0.008)
        sphere(ochre, (dx - 0.09, 1.05, (dz0 + 0.2) if door_right else (dz1 - 0.2)), 0.035, 8, 5)
        quad_x(gls, dx - 0.01, 2.36, 2.7, dz0 + 0.06, dz1 - 0.06)
        box(paint, dx - 0.06, dx, 2.32, 2.36, dz0 + 0.03, dz1 - 0.03)
        box(cream, X0, dx, 0.14, 0.16, dz0, dz1)  # threshold tile
        # sign board + 3D lettering (faces -X)
        box(paint, X0 - 0.1, X0, 3.3, 3.92, z0 + 0.24, z1 - 0.24, bevel=0.012)
        box(cream, X0 - 0.13, X0 - 0.1, 3.37, 3.85, z0 + 0.32, z1 - 0.32)
        text(mah, names[i], (X0 - 0.155, 3.61, (z0 + z1) / 2), ry=-math.pi / 2, height=0.26, depth=0.05,
             max_w=BW - 0.9, font="narrow")
        # rolled striped awning + brackets
        segs_n = 9
        a0, a1 = z0 + 0.3, z1 - 0.3
        for k in range(segs_n):
            za, zb_ = a0 + (a1 - a0) * k / segs_n, a0 + (a1 - a0) * (k + 1) / segs_n
            cyl_axis(crim if (k % 2 == 0) == (i % 2 == 0) else cream, (X0 - 0.2, 3.16, za), (X0 - 0.2, 3.16, zb_), 0.09, segs=8)
        for zz in (a0 - 0.04, a1 + 0.04):
            box(mah, X0 - 0.26, X0, 3.12, 3.2, zz - 0.03, zz + 0.03)
        cyl_axis(mah, (X0 - 0.2, 3.16, a0 - 0.06), (X0 - 0.2, 3.16, a1 + 0.06), 0.03, segs=6)

    # pilasters between bays
    for k in range(NB + 1):
        zc = Z0 + k * BW
        za, zb_ = max(Z0, zc - 0.19), min(Z1, zc + 0.19)
        paint = paints[k % 3]
        box(paint, X0 - 0.16, X0, 0.45, 3.92, za + 0.02, zb_ - 0.02, bevel=0.02)
        box(paint, X0 - 0.2, X0, 0.14, 0.45, za, zb_, bevel=0.02)
        box(cream, X0 - 0.22, X0, 3.92, 4.0, za - 0.02 if k else za, zb_ + 0.02 if k < NB else zb_, bevel=0.01)
        box(paint, X0 - 0.19, X0 - 0.15, 0.7, 3.6, (za + zb_) / 2 - 0.07, (za + zb_) / 2 + 0.07)
    # storefront cornice + string course at the 2F line
    box(terra, X0 - 0.24, X0, 4.0, 4.16, Z0, Z1, bevel=0.02)
    box(terra, X0 - 0.12, X0, 4.16, 4.36, Z0, Z1, bevel=0.01)
    box(terra, X0 - 0.06, X0, 4.36, 4.62, Z0, Z1, bevel=0.01)
    box(terra, X0, X1, 4.36, 4.62, Z0 - 0.06, Z0, bevel=0.01)
    box(terra, X0, X1, 4.36, 4.62, Z1, Z1 + 0.06, bevel=0.01)
    box(terra, X1, X1 + 0.06, 4.36, 4.62, Z0, Z1, bevel=0.01)

    # --- upper floor: double-hung windows with half-drawn shades ------------
    for j, zc in enumerate(wins):
        wx = X0 + 0.2
        for (z0, z1) in ((zc - 0.4, zc - 0.34), (zc + 0.34, zc + 0.4)):
            box(cream, wx - 0.08, wx, 5.15, 7.15, z0, z1)
        box(cream, wx - 0.08, wx, 7.09, 7.15, zc - 0.4, zc + 0.4)
        box(cream, wx - 0.08, wx, 5.15, 5.22, zc - 0.4, zc + 0.4)
        box(cream, wx - 0.07, wx - 0.03, 6.1, 6.18, zc - 0.34, zc + 0.34)
        quad_x(gls, wx - 0.04, 5.22, 6.14, zc - 0.34, zc + 0.34)
        quad_x(gls, wx - 0.06, 6.14, 7.09, zc - 0.34, zc + 0.34)
        for zz in (zc - 0.34, zc + 0.34):
            box(cream, wx - 0.07, wx - 0.03, 5.22, 7.09, zz - 0.025, zz + 0.025)
        drop = rnd.uniform(0.45, 1.25)
        shade = ochre if rnd.random() < 0.55 else cream
        quad_x(shade, wx - 0.025, 7.09 - drop, 7.09, zc - 0.33, zc + 0.33)
        box(cream if shade is ochre else ochre, wx - 0.035, wx - 0.015, 7.07 - drop, 7.1 - drop, zc - 0.33, zc + 0.33)
        box(terra, X0 - 0.13, X0 + 0.02, 5.02, 5.15, zc - 0.52, zc + 0.52, bevel=0.015)
        box(terra, X0 - 0.06, X0, 7.15, 7.4, zc - 0.5, zc + 0.5)
        box(terra, X0 - 0.09, X0, 7.18, 7.42, zc - 0.07, zc + 0.07)  # keystone

    # cornice: bold terracotta profile with dentils, plus parapet
    cpath = [(X0, Z0), (X0, Z1)]
    sweep(terra, cpath, [(-0.2, 7.62), (0.03, 7.62), (0.03, 7.72), (0.07, 7.76), (0.07, 7.98), (0.12, 8.02),
                         (0.12, 8.2), (0.30, 8.22), (0.33, 8.26), (0.33, 8.38), (0.38, 8.43), (0.38, 8.6),
                         (-0.2, 8.6)])
    # cornice path runs +Z so u>0 = -X (outward)
    zz = Z0 + 0.12
    while zz < Z1 - 0.1:
        box(terra, X0 - 0.22, X0 - 0.1, 8.05, 8.2, zz - 0.055, zz + 0.055)
        zz += 0.22
    for zc in [Z0 + k * WW for k in range(NW + 1)]:
        za, zb_ = max(Z0 + 0.02, zc - 0.07), min(Z1 - 0.02, zc + 0.07)
        box(terra, X0 - 0.3, X0, 7.78, 8.2, za, zb_)  # modillion brackets
    box(terra, X0 - 0.05, X0, 7.42, 7.62, Z0, Z1, bevel=0.01)  # frieze band
    box(brick, X0, X0 + 0.38, YT, 9.18, Z0, Z1)
    box(terra, X0 - 0.06, X0 + 0.44, 9.18, 9.3, Z0 - 0.04, Z1 + 0.04, bevel=0.015)
    # coping on sides & back (plainer)
    box(terra, X0, X1 + 0.06, 8.32, 8.6, Z0 - 0.06, Z0, bevel=0.012)
    box(terra, X0, X1 + 0.06, 8.32, 8.6, Z1, Z1 + 0.06, bevel=0.012)
    box(terra, X1, X1 + 0.06, 8.32, 8.6, Z0, Z1, bevel=0.012)

    # sides + back: plain dark windows, back door
    for xc, zf, sgn in side_wins:
        zi = zf - 0.15 * sgn
        quad_z(mah, zi + 0.002 * sgn, xc - 0.4, xc + 0.4, 5.15, 7.15, face=sgn)
        quad_z(gls, zi + 0.04 * sgn, xc - 0.4, xc + 0.4, 5.15, 7.15, face=sgn)
        box(cream, xc - 0.4, xc + 0.4, 6.1, 6.16, zi, zi + 0.06 * sgn)
        box(terra, xc - 0.5, xc + 0.5, 5.03, 5.15, zf, zf + 0.1 * sgn, bevel=0.012)
    for zc in back_wins:
        xi = X1 - 0.15
        quad_x(mah, xi + 0.002, 5.15, 7.15, zc - 0.4, zc + 0.4, face=1)
        quad_x(gls, xi + 0.04, 5.15, 7.15, zc - 0.4, zc + 0.4, face=1)
        box(cream, xi, xi + 0.06, 6.1, 6.16, zc - 0.4, zc + 0.4)
        box(terra, X1, X1 + 0.1, 5.03, 5.15, zc - 0.5, zc + 0.5, bevel=0.012)
    box(mah, X1 - 0.3, X1 - 0.25, 0.14, 2.4, 12.0, 13.0)
    box(emer, X1 - 0.25, X1 - 0.2, 0.14, 2.3, 12.06, 12.94, bevel=0.01)
    for zc in (16.0, 19.5):
        quad_x(mah, X1 - 0.148, 1.0, 2.4, zc - 0.5, zc + 0.5, face=1)
        box(terra, X1, X1 + 0.08, 0.9, 1.0, zc - 0.58, zc + 0.58, bevel=0.01)
    export("hopper_early_sunday.glb")


# =============================================================================
# 3. NEW YORK MOVIE THEATRE
# =============================================================================
def build_ny_movie():
    reset()
    start("hopper_ny_movie")
    brick = make_mat("brick_crimson", "#7a3027", rough=0.86)
    crim = make_mat("crimson_enamel", "#7a1921", rough=0.35, metal=0.1)
    lime = make_mat("deco_limestone", "#d4c6ab", rough=0.7)
    brass = make_mat("brass", "#c89e4c", rough=0.28, metal=0.9)
    velvet = make_mat("velvet_drape", "#5c0f18", rough=0.9)
    bulb = make_mat("glow_bulb", "#fff1c8", rough=0.3, emit="#ffd27a", strength=3.5)
    poster = make_mat("glow_poster", "#f2cf8c", rough=0.5, emit="#ffc866", strength=2.2)
    dark = make_mat("bronze_dark", "#2a1a14", rough=0.4, metal=0.3)

    BX0, BX1, BZ0, BZ1, BT = -15.2, -12.4, 9.5, 18.2, 8.6
    F = BX1  # lobby back facade (faces +X)

    # auditorium block
    box(brick, BX0, BX1, 0.14, BT - 0.3, BZ0, BZ1)
    box(lime, BX0 - 0.06, BX1 + 0.06, BT - 0.3, BT, BZ0 - 0.06, BZ1 + 0.06, bevel=0.02)
    box(lime, BX0 - 0.05, BX1 + 0.1, 0.14, 0.5, BZ0 - 0.05, BZ1 + 0.05, bevel=0.015)
    for z, s in ((BZ0, -1), (BZ1, 1)):  # side faces: deco limestone strips
        for x in (-14.6, -13.2):
            box(lime, x - 0.18, x + 0.18, 0.5, BT - 0.3, z, z + 0.05 * s, bevel=0.01)
        box(lime, BX0, BX1, 4.3, 4.45, z, z + 0.05 * s, bevel=0.01)
    for z in (11.0, 13.85, 16.7):
        box(lime, BX0 - 0.05, BX0, 0.5, BT - 0.3, z - 0.2, z + 0.2, bevel=0.01)

    # fluted pilasters on the facade (V-flutes), full height with stepped caps
    def fluted(zc, y0, y1, w=0.4, d=0.16, nfl=4):
        poly = [(F - 0.01, zc - w / 2), (F + d, zc - w / 2)]
        fw = w / nfl
        for k in range(nfl):
            za = zc - w / 2 + k * fw
            poly += [(F + d, za + fw * 0.15), (F + d - 0.03, za + fw * 0.5), (F + d, za + fw * 0.85)]
        poly += [(F + d, zc + w / 2), (F - 0.01, zc + w / 2)]
        # poly runs along z at x=F-d: keep simple order
        prism(lime, poly, y0, y1)
    for zc in (9.75, 11.35, 16.35, 17.95):
        fluted(zc, 0.5, 8.2)
        box(lime, F + 0.24, F, 8.2, 8.42, zc - 0.26, zc + 0.26, bevel=0.015)
        box(lime, F + 0.2, F, 8.42, 8.6, zc - 0.2, zc + 0.2, bevel=0.015)
        box(lime, F + 0.22, F, 0.14, 0.62, zc - 0.25, zc + 0.25, bevel=0.015)
        box(brass, F + 0.19, F + 0.15, 3.3, 3.38, zc - 0.21, zc + 0.21)
        # sconce on each pilaster
        lathe(brass, F + 0.24, zc, [(0, 2.78), (0.03, 2.78), (0.06, 2.84), (0.1, 2.95), (0, 2.95)], segs=12)
        lathe(bulb, F + 0.24, zc, [(0.09, 2.95), (0.1, 3.02), (0, 3.04)], segs=12, cap=True)

    # brass entrance doors (3 pairs) with limestone surrounds & lit transoms
    for zc in (12.3, 13.85, 15.4):
        box(lime, F + 0.1, F, 2.55, 2.78, zc - 0.7, zc + 0.7, bevel=0.015)
        for s in (-1, 1):
            box(lime, F + 0.1, F, 0.14, 2.55, zc + s * 0.65 - 0.05, zc + s * 0.65 + 0.05, bevel=0.01)
            lz = zc + s * 0.3
            box(brass, F + 0.05, F, 0.14, 2.55, lz - 0.29, lz + 0.29, bevel=0.012)
            box(dark, F + 0.06, F + 0.04, 1.25, 2.3, lz - 0.19, lz + 0.19)
            box(brass, F + 0.07, F + 0.05, 1.2, 1.25, lz - 0.21, lz + 0.21)
            box(brass, F + 0.07, F + 0.05, 2.3, 2.35, lz - 0.21, lz + 0.21)
            box(brass, F + 0.07, F + 0.05, 1.2, 2.35, lz - 0.21, lz - 0.19)
            box(brass, F + 0.07, F + 0.05, 1.2, 2.35, lz + 0.19, lz + 0.21)
            box(dark, F + 0.06, F + 0.05, 0.25, 0.75, lz - 0.21, lz + 0.21)
            cyl_axis(brass, (F + 0.12, 1.05, lz - 0.2), (F + 0.12, 1.05, lz + 0.2), 0.022, segs=8)
            for zz in (lz - 0.18, lz + 0.18):
                cyl_axis(brass, (F + 0.05, 1.05, zz), (F + 0.12, 1.05, zz), 0.012, segs=6)
        box(poster, F + 0.04, F, 2.8, 3.25, zc - 0.62, zc + 0.62)
        for k in range(-2, 3):  # sunburst bars across the transom
            a = k * 0.32
            M = T(F + 0.05, 2.8, zc) @ RX(a)
            box(brass, -0.012, 0.012, 0.0, 0.45, -0.012, 0.012, M=M)
        box(brass, F + 0.06, F, 3.25, 3.31, zc - 0.66, zc + 0.66)

    # poster cases
    for zc in (10.55, 17.15):
        box(brass, F + 0.08, F, 0.78, 2.72, zc - 0.56, zc + 0.56, bevel=0.015)
        box(poster, F + 0.1, F + 0.08, 0.88, 2.62, zc - 0.46, zc + 0.46)
        box(dark, F + 0.11, F + 0.09, 2.2, 2.5, zc - 0.38, zc + 0.38)
        lathe(bulb, F + 0.08, zc, [(0, 2.72), (0.06, 2.72), (0.08, 2.8), (0, 2.82)], segs=10)
        box(brass, F + 0.12, F, 0.78, 0.86, zc - 0.6, zc + 0.6, bevel=0.01)

    box(lime, F + 0.12, F, 3.38, 3.72, BZ0, BZ1, bevel=0.015)  # entablature band
    for k in range(18):  # deco chevrons
        zc = BZ0 + 0.4 + k * 0.47
        for s in (-1, 1):
            box(brass, -0.012, 0.012, -0.11, 0.11, -0.012, 0.012, M=T(F + 0.13, 3.55, zc + s * 0.06) @ RX(s * 0.7))

    # upper storey (behind the 2F balcony): grand deco window between velvet drapes
    box(lime, F + 0.12, F, 4.9, 8.0, 12.65, 15.05, bevel=0.02)
    box(poster, F + 0.13, F + 0.12, 5.05, 7.85, 12.8, 14.9)
    for zz in (13.35, 13.85, 14.35):
        box(brass, F + 0.16, F + 0.12, 5.05, 7.85, zz - 0.025, zz + 0.025)
    for yy in (5.75, 6.45, 7.15):
        box(brass, F + 0.16, F + 0.12, yy - 0.02, yy + 0.02, 12.8, 14.9)
    box(lime, F + 0.22, F, 4.8, 4.95, 12.55, 15.15, bevel=0.015)

    def drape(z0, z1, y0, y1, x_back, amp=0.06, folds=6):
        n = folds * 6
        front = []
        for k in range(n + 1):
            t = k / n
            z = z0 + (z1 - z0) * t
            front.append((x_back + 0.08 + amp * (0.5 + 0.5 * math.sin(t * folds * TAU)), z))
        poly = [(x_back, z0)] + front + [(x_back, z1)]
        prism(velvet, poly, y0, y1)
    drape(11.6, 12.62, 4.46, 8.0, F)
    drape(15.08, 16.1, 4.46, 8.0, F)
    for zc in (12.1, 15.6):  # brass tiebacks
        box(brass, F + 0.25, F + 0.02, 5.6, 5.68, zc - 0.5, zc + 0.5, bevel=0.01)
        sphere(brass, (F + 0.26, 5.64, zc), 0.05, 8, 5)
    box(velvet, F + 0.3, F, 7.95, 8.2, 11.55, 16.15, bevel=0.03)  # valance
    for k in range(23):
        zc = 11.65 + k * 0.2
        lathe(velvet, F + 0.17, zc, [(0.09, 7.95), (0.07, 7.88), (0, 7.85)], segs=8, cap=True)
    box(brass, F + 0.31, F, 8.18, 8.22, 11.55, 16.15)
    for k in range(20):  # diamond frieze at the crown
        zc = BZ0 + 0.3 + k * 0.43
        box(brass, -0.015, 0.015, -0.06, 0.06, -0.06, 0.06, M=T(F + 0.02, 8.45, zc) @ RX(math.pi / 4))

    # lobby soffit (between facade and marquee) with recessed bulbs
    box(lime, F, -11.0, 4.06, 4.3, BZ0, BZ1, bevel=0.015)
    for k in range(17):
        sphere(bulb, (-11.7, 4.03, BZ0 + 0.5 + k * 0.48), 0.05, 8, 4)

    # Art Deco marquee
    MX0, MX1, MZ0, MZ1 = -11.0, -6.6, 9.8, 17.8
    box(lime, MX0 + 0.05, MX1 - 0.05, 3.75, 3.86, MZ0 + 0.05, MZ1 - 0.05)
    box(brass, MX0, MX1 + 0.02, 3.82, 3.89, MZ0 - 0.02, MZ1 + 0.02, bevel=0.01)
    box(crim, MX0, MX1, 3.89, 4.18, MZ0, MZ1, bevel=0.03)
    box(lime, MX0 + 0.02, MX1 - 0.02, 4.18, 4.24, MZ0 + 0.02, MZ1 - 0.02, bevel=0.012)
    box(lime, -9.8, MX1 - 0.12, 4.24, 4.3, 12.2, 15.5, bevel=0.012)
    # readerboards
    box(poster, MX1, MX1 + 0.02, 3.94, 4.13, MZ0 + 0.3, MZ1 - 0.3)
    text(dark, "NOW SHOWING", (MX1 + 0.035, 4.035, (MZ0 + MZ1) / 2), ry=math.pi / 2, height=0.12, depth=0.02,
         font="deco")
    for z, s, ry in ((MZ0, -1, math.pi), (MZ1, 1, 0.0)):
        box(poster, MX0 + 0.4, MX1 - 0.3, 3.94, 4.13, z, z + 0.02 * s)
        text(dark, "TONIGHT", ((MX0 + MX1) / 2 + 0.05, 4.035, z + 0.035 * s), ry=ry, height=0.12, depth=0.02,
             font="deco")
    # soffit bulb rings
    for inset in (0.16, 0.48):
        x0, x1, z0, z1 = MX0 + inset, MX1 - inset, MZ0 + inset, MZ1 - inset
        loop = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
        for e in range(4):
            a, b = loop[e], loop[(e + 1) % 4]
            L = math.dist(a, b)
            n = max(1, int(L / 0.3))
            for k in range(n):
                t = k / n
                sphere(bulb, (a[0] + (b[0] - a[0]) * t, 3.71, a[1] + (b[1] - a[1]) * t), 0.055, 8, 4)
    # front chaser row on the marquee lip
    n = int((MZ1 - MZ0) / 0.26)
    for k in range(n + 1):
        sphere(bulb, (MX1 + 0.03, 4.205, MZ0 + 0.1 + k * (MZ1 - MZ0 - 0.2) / n), 0.04, 8, 4)

    # slim brass columns at the lobby edges
    col = [(0.16, 0.14), (0.16, 0.24), (0.11, 0.28), (0.075, 0.34), (0.065, 3.5), (0.09, 3.56),
           (0.14, 3.66), (0.14, 3.75)]
    for (cx, cz) in ((-7.05, 10.05), (-7.05, 17.55), (-10.8, 10.05), (-10.8, 17.55)):
        lathe(brass, cx, cz, col, segs=12)
        for yy in (1.2, 2.4):
            lathe(brass, cx, cz, [(0.065, yy), (0.085, yy + 0.02), (0.085, yy + 0.06), (0.065, yy + 0.08)], segs=12, cap=False)

    # vertical MOVIE blade sign (faces +X / -X)
    SX0, SX1, SZ0, SZ1 = -6.85, -6.55, 13.1, 14.5
    box(crim, SX0, SX1, 4.3, 9.15, SZ0, SZ1, bevel=0.03)
    for (x0, x1) in ((SX1, SX1 + 0.03), (SX0 - 0.03, SX0)):
        box(brass, x0, x1, 4.3, 9.15, SZ0, SZ0 + 0.06)
        box(brass, x0, x1, 4.3, 9.15, SZ1 - 0.06, SZ1)
        box(brass, x0, x1, 4.3, 4.36, SZ0, SZ1)
        box(brass, x0, x1, 9.09, 9.15, SZ0, SZ1)
    box(lime, SX0 - 0.04, SX1 + 0.04, 9.15, 9.26, SZ0 - 0.04, SZ1 + 0.04, bevel=0.012)
    box(lime, SX0 - 0.02, SX1 + 0.02, 9.26, 9.38, SZ0 + 0.18, SZ1 - 0.18, bevel=0.012)
    box(brass, SX0, SX1, 9.38, 9.5, SZ0 + 0.42, SZ1 - 0.42, bevel=0.012)
    for i, ch in enumerate("MOVIE"):
        yc = 8.55 - i * 0.93
        text(bulb, ch, (SX1 + 0.05, yc, (SZ0 + SZ1) / 2), ry=math.pi / 2, height=0.7, depth=0.06, font="deco")
        text(bulb, ch, (SX0 - 0.05, yc, (SZ0 + SZ1) / 2), ry=-math.pi / 2, height=0.7, depth=0.06, font="deco")
    for x in (SX1 + 0.05, SX0 - 0.05):
        for zz in (SZ0 + 0.16, SZ1 - 0.16):
            n = 15
            for k in range(n + 1):
                sphere(bulb, (x, 4.55 + k * (8.95 - 4.55) / n, zz), 0.045, 8, 4)
    # brace to the marquee
    cyl_axis(brass, (SX0 - 0.02, 4.3, SZ0 + 0.2), (-8.2, 4.24, SZ0 + 0.2), 0.03, segs=6)
    cyl_axis(brass, (SX0 - 0.02, 4.3, SZ1 - 0.2), (-8.2, 4.24, SZ1 - 0.2), 0.03, segs=6)

    export("hopper_ny_movie.glb")


# =============================================================================
# 4. GAS STATION
# =============================================================================
def build_gas():
    reset()
    start("hopper_gas_station")
    white = make_mat("white_clapboard", "#e8e4d8", rough=0.68)
    crim = make_mat("crimson_enamel", "#a3222a", rough=0.32, metal=0.1)
    emer = make_mat("emerald_trim", "#1a4f43", rough=0.45)
    iron = make_mat("dark_iron", "#1e2c2a", rough=0.5, metal=0.6)
    grav = make_mat("gravel", "#8a8478", rough=0.95)
    gwin = make_mat("glow_window", "#ffe1a0", rough=0.4, emit="#ffcf78", strength=2.6)
    globe = make_mat("glow_globe", "#fffaf0", rough=0.25, emit="#fff2d8", strength=3.0)

    BX0, BX1, BZ0, BZ1 = 12.6, 15.4, -17.5, -10.8
    CY0, CY1 = 3.72, 4.2

    # foundation + clapboard walls (sawtooth sweep around the booth)
    box(grav, BX0 - 0.05, BX1, 0.14, 0.36, BZ0, BZ1 + 0.05, bevel=0.02)
    prof = [(-0.14, 0.36)]
    y, h = 0.36, 0.17
    while y < CY0 - 0.01:
        y1 = min(CY0, y + h)
        prof += [(0.03, y), (0.004, y1)]
        y = y1
    prof += [(-0.14, CY0)]
    ins = 0.04
    sweep(white, [(BX0 + ins, BZ1 - ins), (BX1 - ins, BZ1 - ins), (BX1 - ins, BZ0 + ins), (BX0 + ins, BZ0 + ins)],
          list(reversed(prof)), closed=True)
    box(white, BX0 + 0.15, BX1 - 0.15, 0.36, CY0, BZ0 + 0.15, BZ1 - 0.15)
    for (x, z) in ((BX0, BZ0), (BX0, BZ1), (BX1, BZ0), (BX1, BZ1)):
        box(white, x - 0.07 if x == BX0 else x - 0.13, x + 0.13 if x == BX0 else x,
            0.36, CY0, z - 0.07 if z == BZ0 else z - 0.13, z + 0.13 if z == BZ0 else z + 0.0, bevel=0.012)

    def window(face, c, w, y0, y1, lit=True, mull=2):
        """face: '-X', '+Z', '-Z' wall; c = coordinate along the wall."""
        if face == "-X":
            x = BX0 + ins - 0.01
            def B(m, a0, a1, yy0, yy1, d0, d1, bev=0.0):
                box(m, x - d1, x - d0, yy0, yy1, a0, a1, bevel=bev)
        else:
            s = 1 if face == "+Z" else -1
            zf = (BZ1 - ins + 0.01) if s > 0 else (BZ0 + ins - 0.01)
            def B(m, a0, a1, yy0, yy1, d0, d1, bev=0.0):
                box(m, a0, a1, yy0, yy1, zf + s * d0, zf + s * d1, bevel=bev)
        B(gwin if lit else iron, c - w / 2, c + w / 2, y0, y1, 0.0, 0.035)
        B(emer, c - w / 2 - 0.09, c + w / 2 + 0.09, y1, y1 + 0.12, 0.0, 0.08, 0.01)
        B(emer, c - w / 2 - 0.12, c + w / 2 + 0.12, y1 + 0.1, y1 + 0.15, 0.0, 0.11, 0.008)
        B(white, c - w / 2 - 0.12, c + w / 2 + 0.12, y0 - 0.08, y0, 0.0, 0.12, 0.01)
        for a in (c - w / 2 - 0.045, c + w / 2 + 0.045):
            B(emer, a - 0.045, a + 0.045, y0, y1, 0.0, 0.08, 0.008)
        for k in range(1, mull):
            a = c - w / 2 + w * k / mull
            B(emer, a - 0.02, a + 0.02, y0, y1, 0.0, 0.055)
        B(emer, c - w / 2, c + w / 2, (y0 + y1) / 2 - 0.02, (y0 + y1) / 2 + 0.02, 0.0, 0.055)

    window("-X", -16.45, 1.5, 1.0, 2.55, mull=3)
    window("-X", -11.95, 1.4, 1.0, 2.55, mull=3)
    window("+Z", 14.0, 1.4, 1.1, 2.5, mull=2)
    window("-Z", 14.0, 1.1, 1.3, 2.4, mull=2)
    # door (faces -X) with lit glass
    x = BX0 + ins - 0.01
    dz = -14.15
    box(emer, x - 0.06, x, 0.36, 2.42, dz - 0.5, dz + 0.5, bevel=0.012)
    box(gwin, x - 0.075, x - 0.06, 1.35, 2.2, dz - 0.34, dz + 0.34)
    box(white, x - 0.08, x - 0.06, 0.55, 1.15, dz - 0.34, dz + 0.34, bevel=0.008)
    box(emer, x - 0.12, x, 2.42, 2.56, dz - 0.6, dz + 0.6, bevel=0.012)
    sphere(iron, (x - 0.1, 1.25, dz + 0.36), 0.035, 8, 5)
    box(grav, x - 0.5, x, 0.14, 0.3, dz - 0.65, dz + 0.65, bevel=0.02)  # step
    # oil-can rack by the door
    box(iron, x - 0.42, x - 0.06, 0.36, 1.25, -13.35, -12.9, bevel=0.01)
    for sh in (0.62, 1.0):
        box(iron, x - 0.42, x - 0.06, sh - 0.02, sh, -13.35, -12.9)
        for k in range(3):
            cyl(crim if k % 2 == 0 else emer, x - 0.24, -13.27 + k * 0.15, sh, sh + 0.2, 0.06, segs=10)

    # canopy (covers the booth; deck runs above at 4.4)
    CX0, CX1, CZ0, CZ1 = 8.2, 15.4, -18.0, -10.2
    box(white, CX0, CX1, CY0 + 0.06, CY1, CZ0, CZ1, bevel=0.03)
    box(white, CX0 + 0.12, CX1 - 0.05, CY0, CY0 + 0.07, CZ0 + 0.12, CZ1 - 0.12)
    sweep(crim, [(CX0, CZ0), (CX0, CZ1), (CX1, CZ1), (CX1, CZ0)],
          list(reversed([(0.0, 3.9), (0.02, 3.9), (0.02, 4.0), (0.0, 4.0)])), closed=True)
    sweep(emer, [(CX0, CZ0), (CX0, CZ1), (CX1, CZ1), (CX1, CZ0)],
          list(reversed([(0.0, 4.13), (0.025, 4.13), (0.025, 4.2), (0.0, 4.2)])), closed=True)
    text(crim, "GAS", (CX0 - 0.03, 4.06, -14.1), ry=-math.pi / 2, height=0.1, depth=0.03, font="sans")
    for zc in (-16.9, -14.1, -11.3):  # soffit lights
        box(globe, 9.1, 10.1, CY0 - 0.04, CY0, zc - 0.25, zc + 0.25, bevel=0.01)
        box(iron, 9.05, 10.15, CY0 - 0.02, CY0, zc - 0.3, zc + 0.3)
    for zc in (-17.6, -10.6):  # canopy posts
        box(white, 8.48, 8.72, 0.3, CY0, zc - 0.12, zc + 0.12, bevel=0.02)
        box(emer, 8.42, 8.78, 0.14, 0.42, zc - 0.18, zc + 0.18, bevel=0.015)
        box(emer, 8.44, 8.76, CY0 - 0.12, CY0, zc - 0.16, zc + 0.16, bevel=0.01)

    # pump island
    box(white, 8.95, 10.25, 0.14, 0.3, -17.25, -10.95, bevel=0.04)
    box(grav, 9.03, 10.17, 0.29, 0.31, -17.17, -11.03)

    # three 1940s visible-register pumps with glowing globes
    for pz in (-16.2, -14.1, -12.0):
        px = 9.6
        box(iron, px - 0.3, px + 0.3, 0.31, 0.42, pz - 0.26, pz + 0.26, bevel=0.02)
        box(crim, px - 0.27, px + 0.27, 0.42, 1.62, pz - 0.22, pz + 0.22, bevel=0.045, seg=2)
        box(crim, px - 0.3, px + 0.3, 1.6, 2.08, pz - 0.25, pz + 0.25, bevel=0.06, seg=2)
        box(white, px - 0.31, px + 0.31, 1.55, 1.6, pz - 0.24, pz + 0.24, bevel=0.01)
        for s in (-1, 1):  # dial faces on both road sides
            fx = px + s * 0.3
            lathe(white, 0, 0, [(0, 0), (0.17, 0), (0.17, 0.02), (0, 0.025)], segs=16,
                  M=T(fx, 1.84, pz) @ RZ(-s * math.pi / 2))
            lathe(iron, 0, 0, [(0.17, 0), (0.19, 0), (0.19, 0.035), (0.17, 0.035)], segs=16, cap=False,
                  M=T(fx, 1.84, pz) @ RZ(-s * math.pi / 2))
            box(iron, fx + s * 0.02, fx + s * 0.03, 1.835, 1.9, pz - 0.006, pz + 0.006)
            box(white, fx - 0.01 * s, fx + 0.012 * s, 0.9, 1.35, pz - 0.14, pz + 0.14, bevel=0.006)
            text(crim, "GAS", (fx + s * 0.02, 1.12, pz), ry=s * math.pi / 2, height=0.09, depth=0.015, font="sans")
        lathe(iron, px, pz, [(0.12, 2.08), (0.12, 2.13), (0.08, 2.18), (0.08, 2.24)], segs=14)
        sphere(globe, (px, 2.48, pz), 0.24, 16, 10)
        lathe(crim, px, pz, [(0.245, 2.42), (0.255, 2.45), (0.255, 2.51), (0.245, 2.54)], segs=16, cap=False)
        lathe(iron, px, pz, [(0.06, 2.71), (0.04, 2.76), (0, 2.78)], segs=10)
        # hose to a nozzle holster on the +Z side
        hp = [(px + 0.1, 1.45, pz + 0.22), (px + 0.2, 1.1, pz + 0.38), (px + 0.18, 0.7, pz + 0.45),
              (px + 0.05, 0.55, pz + 0.42), (px - 0.08, 0.75, pz + 0.36), (px - 0.12, 1.12, pz + 0.27)]
        tube(iron, hp, 0.022, segs=6)
        box(iron, px - 0.2, px - 0.05, 1.1, 1.32, pz + 0.22, pz + 0.3, bevel=0.01)
        cyl_axis(iron, (px - 0.12, 1.2, pz + 0.26), (px - 0.12, 1.02, pz + 0.34), 0.022, segs=6)

    # tall pole sign with a round GAS disc (faces +-X)
    PX, PZ = 7.9, -18.6
    lathe(emer, PX, PZ, [(0.22, 0.14), (0.22, 0.4), (0.14, 0.48), (0.14, 0.5)], segs=12)
    cyl(iron, PX, PZ, 0.5, 5.6, 0.075, 0.06, segs=12)
    cyl(iron, PX, PZ, 5.45, 5.55, 0.14, segs=12)
    DC = (PX, 6.35, PZ)
    lathe(crim, 0, 0, [(0, -0.09), (0.8, -0.09), (0.8, 0.09), (0, 0.09)], segs=32,
          M=T(*DC) @ RZ(math.pi / 2))
    for s in (-1, 1):
        lathe(globe, 0, 0, [(0, 0.0), (0.7, 0.0), (0.7, 0.012), (0, 0.012)], segs=32,
              M=T(DC[0] + s * 0.09, DC[1], DC[2]) @ RZ(-s * math.pi / 2))
        lathe(crim, 0, 0, [(0.6, 0.0), (0.64, 0.0), (0.64, 0.02), (0.6, 0.02)], segs=32, cap=False,
              M=T(DC[0] + s * 0.1, DC[1], DC[2]) @ RZ(-s * math.pi / 2))
        text(crim, "GAS", (DC[0] + s * 0.125, DC[1], DC[2]), ry=s * math.pi / 2, height=0.42, depth=0.035,
             max_w=1.0, font="sans")
    box(iron, PX - 0.05, PX + 0.05, 5.55, 5.62, PZ - 0.25, PZ + 0.25, bevel=0.01)
    lathe(iron, PX, PZ, [(0.04, 7.15), (0.04, 7.3), (0, 7.3)], segs=8)
    sphere(crim, (PX, 7.36, PZ), 0.08, 10, 6)

    export("hopper_gas_station.glb")


# =============================================================================
# 5. CAPE COD LIGHTHOUSE + KEEPER'S COTTAGE (165 m belvedere)
# =============================================================================
def build_lighthouse():
    reset()
    start("hopper_lighthouse")
    white = make_mat("white_plaster", "#ece7da", rough=0.75)
    iron = make_mat("dark_iron", "#1b2120", rough=0.45, metal=0.55)
    red = make_mat("roof_red", "#7a1921", rough=0.5, metal=0.1)
    gl = make_mat("glass_lantern", "#d9efe8", rough=0.05, alpha=0.32)
    lens = make_mat("glow_lens", "#fff3cf", rough=0.15, emit="#ffd98a", strength=3.6)
    gwin = make_mat("glow_window", "#ffe1a0", rough=0.4, emit="#ffcf78", strength=2.4)
    brick = make_mat("chimney_brick", "#9c523b", rough=0.85)
    trim = make_mat("cedar_trim", "#263b33", rough=0.55)

    CX, CZ, Y0 = -22.0, -29.0, 165.0
    S = 20  # tower segments

    def r_at(y):  # shaft taper 2.3 -> 1.95 (core kept inside the 2.4 m-half collider)
        t = (y - (Y0 + 0.55)) / (181.7 - (Y0 + 0.55))
        return 2.3 + (1.95 - 2.3) * max(0.0, min(1.0, t))

    prof = [(0, Y0), (2.4, Y0), (2.4, Y0 + 0.45), (2.34, Y0 + 0.5), (2.3, Y0 + 0.55)]
    for ry_ in (170.4, 175.8):
        r = r_at(ry_)
        prof += [(r, ry_), (r + 0.06, ry_ + 0.04), (r + 0.06, ry_ + 0.16), (r_at(ry_ + 0.2), ry_ + 0.2)]
    prof += [(1.95, 181.7), (2.05, 181.85), (2.15, 182.05), (2.3, 182.25), (2.36, 182.45)]
    lathe(white, CX, CZ, prof + [(0, 182.45)], segs=S)

    # door facing the cottage (-Z) and small stacked windows
    a = -math.pi / 2  # -Z direction
    def on_tower(y, ang, w, h, mat, depth, extra=0.0):
        r = r_at(y) + extra
        c = (CX + r * math.cos(ang), y, CZ + r * math.sin(ang))
        ry = math.atan2(math.cos(ang), math.sin(ang))  # local +Z -> radial
        boxc(mat, c, (w, h, depth), ry=ry, bevel=0.01)
    on_tower(Y0 + 1.15, a, 1.0, 2.1, trim, 0.12, -0.02)
    on_tower(Y0 + 2.3, a, 1.3, 0.16, white, 0.24, 0.02)
    on_tower(Y0 + 2.45, a, 1.1, 0.14, white, 0.2, 0.02)
    for k, (y, ang) in enumerate(((169.0, -0.4), (173.2, 2.2), (177.6, -0.9), (179.8, 1.4))):
        on_tower(y, ang, 0.5, 0.8, iron, 0.08, 0.0)
        on_tower(y, ang, 0.6, 0.9, white, 0.06, -0.01)
        on_tower(y - 0.47, ang, 0.7, 0.07, white, 0.16, 0.0)
        on_tower(y + 0.46, ang, 0.66, 0.08, white, 0.1, 0.0)

    # gallery deck + brackets + railing
    lathe(iron, CX, CZ, [(0, 182.45), (2.7, 182.45), (2.72, 182.62), (0, 182.62)], segs=S)
    for k in range(16):
        ang = TAU * k / 16
        ry = math.atan2(math.cos(ang), math.sin(ang))
        for (rc, yc, sy, sz) in ((2.42, 182.3, 0.3, 0.4), (2.3, 182.08, 0.2, 0.2)):  # stepped corbel
            boxc(iron, (CX + rc * math.cos(ang), yc, CZ + rc * math.sin(ang)), (0.08, sy, sz), ry=ry, bevel=0.01)
    for k in range(24):
        ang = TAU * k / 24
        cyl(iron, CX + 2.6 * math.cos(ang), CZ + 2.6 * math.sin(ang), 182.62, 183.6, 0.022, segs=6)
    for yy, rr in ((183.6, 0.035), (183.12, 0.018)):
        tube(iron, [(CX + 2.6 * math.cos(TAU * k / 32), yy, CZ + 2.6 * math.sin(TAU * k / 32)) for k in range(32)],
             rr, segs=6, closed=True)

    # lantern room: parapet, many-paned glass, mullions, Fresnel drum
    N = 12
    lathe(white, CX, CZ, [(1.75, 182.62), (1.75, 183.3), (1.8, 183.34), (0, 183.34)], segs=N, phase=math.pi / N)
    lathe(gl, CX, CZ, [(1.68, 183.34), (1.68, 185.82)], segs=N, cap=False, phase=math.pi / N)
    for k in range(N):
        ang = TAU * k / N + math.pi / N
        cyl(iron, CX + 1.68 * math.cos(ang), CZ + 1.68 * math.sin(ang), 183.34, 185.84, 0.035, segs=6)
    for yy in (184.15, 184.98):
        lathe(iron, CX, CZ, [(1.66, yy - 0.02), (1.71, yy - 0.02), (1.71, yy + 0.02), (1.66, yy + 0.02)], segs=N,
              cap=False, phase=math.pi / N)
    lp = [(0, 183.4), (1.1, 183.4)]
    y = 183.45
    for k in range(9):
        lp += [(1.4, y), (1.28, y + 0.22)]
        y += 0.24
    lp += [(1.1, 185.6), (0, 185.6)]
    lathe(lens, CX, CZ, lp, segs=16)
    lathe(iron, CX, CZ, [(0, 183.34), (0.5, 183.34), (0.45, 183.4), (0, 183.4)], segs=12)

    # cap: black eave, red dome, ventilator ball, lightning rod
    lathe(iron, CX, CZ, [(0, 185.82), (1.98, 185.82), (1.98, 185.96), (1.85, 186.0), (0, 186.0)], segs=N * 2)
    dome = []
    for k in range(9):
        t = k / 8
        ang = t * math.pi / 2
        dome.append((0.25 + 1.6 * math.cos(ang), 186.0 + 1.7 * math.sin(ang)))
    lathe(red, CX, CZ, dome + [(0, 187.7)], segs=N * 2)
    lathe(iron, CX, CZ, [(0.16, 187.6), (0.16, 188.1), (0.22, 188.14), (0, 188.15)], segs=10)
    sphere(iron, (CX, 188.42, CZ), 0.3, 12, 8)
    cyl(iron, CX, CZ, 188.7, 188.93, 0.025, 0.012, segs=6)
    sphere(iron, (CX, 188.94, CZ), 0.03, 6, 4)

    # keeper's cottage (Cape Cod: clapboard, dark red gable roof, brick chimney)
    KX0, KX1, KZ0, KZ1 = -27.3, -21.9, -33.68, -31.78
    KW = 2.32
    box(white, KX0 - 0.05, KX1 + 0.05, Y0, Y0 + 0.22, KZ0 - 0.05, KZ1 + 0.05, bevel=0.015)
    prof = [(-0.12, Y0 + 0.22)]
    yy, h = Y0 + 0.22, 0.16
    while yy < Y0 + 2.4 - 0.01:
        y1 = min(Y0 + 2.4, yy + h)
        prof += [(0.025, yy), (0.004, y1)]
        yy = y1
    prof += [(-0.12, Y0 + 2.4)]
    sweep(white, [(KX0, KZ1), (KX1, KZ1), (KX1, KZ0), (KX0, KZ0)], list(reversed(prof)), closed=True)
    zc = (KZ0 + KZ1) / 2
    hz = (KZ1 - KZ0) / 2
    sweep(white, [(KX0 + 0.02, zc), (KX1 - 0.02, zc)],
          [(-hz + 0.03, Y0 + 0.22), (hz - 0.03, Y0 + 0.22), (hz - 0.03, Y0 + 2.4), (0, Y0 + 3.75),
           (-hz + 0.03, Y0 + 2.4)])
    rh = hz + 0.22
    sweep(red, [(KX0 - 0.25, zc), (KX1 + 0.25, zc)],
          [(-rh, Y0 + 2.22), (-rh, Y0 + 2.36), (0, Y0 + 3.98), (rh, Y0 + 2.36), (rh, Y0 + 2.22), (0, Y0 + 3.84)])
    sweep(iron, [(KX0 - 0.27, zc), (KX1 + 0.27, zc)], [(-0.06, Y0 + 3.92), (0.06, Y0 + 3.92), (0, Y0 + 4.02)])
    for (x, z) in ((KX0, KZ0), (KX0, KZ1), (KX1, KZ0), (KX1, KZ1)):
        box(white, x - 0.06, x + 0.06, Y0 + 0.22, Y0 + 2.4, z - 0.06, z + 0.06, bevel=0.01)
    box(white, KX0 - 0.08, KX1 + 0.08, Y0 + 2.28, Y0 + 2.4, KZ1, KZ1 + 0.08)
    box(white, KX0 - 0.08, KX1 + 0.08, Y0 + 2.28, Y0 + 2.4, KZ0 - 0.08, KZ0)
    # chimney (ridge, west end)
    box(brick, -26.75, -26.2, Y0 + 2.6, Y0 + 4.75, zc - 0.28, zc + 0.28, bevel=0.015)
    box(brick, -26.82, -26.13, Y0 + 4.6, Y0 + 4.8, zc - 0.35, zc + 0.35, bevel=0.015)
    box(iron, -26.6, -26.35, Y0 + 4.8, Y0 + 4.95, zc - 0.13, zc + 0.13)

    def kwin(x, z, s, w=0.75, y0=Y0 + 0.95, y1=Y0 + 2.0, door=False):
        zf = z + s * 0.03
        box(gwin if not door else trim, x - w / 2, x + w / 2, y0, y1, zf, zf + s * 0.02)
        if door:
            box(gwin, x - w / 2 + 0.1, x + w / 2 - 0.1, y0 + 1.1, y1 - 0.15, zf + s * 0.02, zf + s * 0.03)
        box(trim, x - w / 2 - 0.08, x + w / 2 + 0.08, y1, y1 + 0.1, zf, zf + s * 0.06, bevel=0.008)
        box(white, x - w / 2 - 0.1, x + w / 2 + 0.1, y0 - 0.06, y0, zf, zf + s * 0.09, bevel=0.008)
        for xx in (x - w / 2 - 0.04, x + w / 2 + 0.04):
            box(trim, xx - 0.04, xx + 0.04, y0, y1, zf, zf + s * 0.05)
        if not door:
            box(trim, x - 0.015, x + 0.015, y0, y1, zf, zf + s * 0.04)
            box(trim, x - w / 2, x + w / 2, (y0 + y1) / 2 - 0.015, (y0 + y1) / 2 + 0.015, zf, zf + s * 0.04)
            for xx in (x - w / 2 - 0.42, x + w / 2 + 0.06):  # shutters
                box(trim, xx, xx + 0.36, y0, y1, zf, zf + s * 0.04, bevel=0.006)
    kwin(-25.85, KZ1, 1)
    kwin(-22.95, KZ1, 1)
    kwin(-24.4, KZ1, 1, w=0.85, y0=Y0 + 0.22, y1=Y0 + 2.15, door=True)  # door faces the tower
    kwin(-25.6, KZ0, -1, w=0.6)
    kwin(-23.2, KZ0, -1, w=0.6)
    box(white, -24.95, -23.85, Y0, Y0 + 0.2, KZ1, KZ1 + 0.26, bevel=0.02)  # door step
    for x in (KX0, KX1):  # gable-end attic windows
        s = -1 if x == KX0 else 1
        xf = x + s * 0.03
        box(gwin, xf, xf + s * 0.02, Y0 + 2.6, Y0 + 3.15, zc - 0.22, zc + 0.22)
        box(trim, xf, xf + s * 0.05, Y0 + 2.55, Y0 + 3.2, zc - 0.3, zc - 0.22)
        box(trim, xf, xf + s * 0.05, Y0 + 2.55, Y0 + 3.2, zc + 0.22, zc + 0.3)
        box(trim, xf, xf + s * 0.05, Y0 + 3.15, Y0 + 3.22, zc - 0.3, zc + 0.3)

    export("hopper_lighthouse.glb")


def main():
    which = os.environ.get("HOPPER_ONLY", "")
    builds = [("diner", build_diner), ("sunday", build_early_sunday), ("movie", build_ny_movie),
              ("gas", build_gas), ("lighthouse", build_lighthouse)]
    for key, fn in builds:
        if which and key not in which.split(","):
            continue
        fn()
    print("\n[hopper] ===== SUMMARY =====")
    for line in REPORT:
        print("[hopper] " + line)


if __name__ == "__main__":
    main()
