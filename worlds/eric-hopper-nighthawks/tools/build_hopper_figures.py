"""
Edward Hopper 1940s New York -- sculpted human figure GLBs for the Nighthawks diner & movie palace.

Run (Blender 5.x, headless):
  /Applications/Blender.app/Contents/MacOS/Blender --background \
      --python worlds/eric-hopper-nighthawks/tools/build_hopper_figures.py [-- fig_name ... [--preview DIR]]

Writes worlds/eric-hopper-nighthawks/assets/fig_*.glb (one joined mesh per file, solid PBR materials,
no textures / Draco), replacing the primitive mannequins that build_hopper_vehicles_props.py used to make.

How it works: every figure is a signed distance field (numpy), sculpted from anatomical primitives (round
cones, ellipsoids, round boxes, extruded 2D outlines) posed on a simple skeleton (two-bone IK for arms/legs).
Primitives inside one *group* are smooth-unioned (so limbs flow into the torso, fingers into the palm); groups
are hard-unioned with each other, which gives crisp creases exactly where materials change (cuffs, collars,
lapels, hat band, hairline, shoe welt). The field is meshed with surface nets on a 4 mm grid, vertices are
projected onto the exact isosurface, the dense mesh is QEM-decimated to the triangle budget (head & hands
weighted to keep detail), then each face takes the material of the group whose surface it lies on.
Blender is Z-up; export_yup maps Blender X->glTF X, Z->Y, -Y->Z, so figures face world +X = Blender +X.
"""

import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(os.path.join(HERE, "..", "assets"))
os.makedirs(OUT_DIR, exist_ok=True)

F32 = np.float32
BIG = F32(1e3)
GRID_H = 0.004          # surface-nets voxel size (m)
GROUP_K = 0.0025        # tiny fillet between material groups (keeps seams clean for projection)
DETAIL_W = float(os.environ.get("FIG_DW", "0.8"))
DETAIL_F = float(os.environ.get("FIG_DF", "0.3"))
BORDER_W = float(os.environ.get("FIG_BW", "0.7"))
FACE_BORDER_W = float(os.environ.get("FIG_FBW", "0.5"))
RESULTS = []


# --------------------------------------------------------------------------------------------
# Small vector helpers (float64 for construction, float32 inside fields)
# --------------------------------------------------------------------------------------------
def vec(*a):
    return np.array(a[0] if len(a) == 1 else a, dtype=np.float64)


def nz(v):
    v = np.asarray(v, dtype=np.float64)
    return v / np.linalg.norm(v)


def frame(fwd, up):
    """Orthonormal frame, columns (f, l, u); `up` is kept exactly, `fwd` is orthogonalised."""
    u = nz(up)
    f = np.asarray(fwd, float)
    f = nz(f - u * np.dot(f, u))
    l = np.cross(u, f)
    return np.stack([f, l, u], axis=1)


def rot(yaw=0.0, pitch=0.0, roll=0.0):
    """Frame (columns f, l, u) for a head/hat: yaw about Z, pitch (+ = nose down), roll about forward."""
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    cr, sr = math.cos(roll), math.sin(roll)
    Rz = np.array([[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]])
    Ry = np.array([[cp, 0, sp], [0, 1, 0], [-sp, 0, cp]])
    Rx = np.array([[1, 0, 0], [0, cr, -sr], [0, sr, cr]])
    return Rz @ Ry @ Rx


def ik2(a, c, l1, l2, pole):
    """Two-bone IK: returns (mid joint, reachable end)."""
    a, c, pole = vec(a), vec(c), vec(pole)
    d = c - a
    dist = float(np.linalg.norm(d))
    dn = d / dist
    dist = min(max(dist, abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3)
    end = a + dn * dist
    x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
    h = math.sqrt(max(l1 * l1 - x * x, 0.0))
    p = nz(pole - dn * np.dot(pole, dn))
    return a + dn * x + p * h, end


def toward(a, b, length):
    a, b = vec(a), vec(b)
    return a + nz(b - a) * length


# --------------------------------------------------------------------------------------------
# SDF primitives. Each Prim has fn(P[N,3] float32) -> d[N] and an AABB (None = unbounded).
# --------------------------------------------------------------------------------------------
class Prim:
    __slots__ = ("fn", "lo", "hi")

    def __init__(self, fn, lo=None, hi=None):
        self.fn = fn
        self.lo = None if lo is None else np.asarray(lo, F32)
        self.hi = None if hi is None else np.asarray(hi, F32)


def _f(a):
    return np.asarray(a, dtype=F32)


def _len(q):
    return np.sqrt((q * q).sum(-1))


def sphere(c, r):
    c = _f(c)
    return Prim(lambda P: _len(P - c) - r, c - r, c + r)


def ellipsoid(c, r, R=None):
    c, r = _f(c), _f(r)
    R = _f(np.eye(3) if R is None else R)
    rr = r * r

    def fn(P):
        q = (P - c) @ R
        k0 = _len(q / r)
        k1 = _len(q / rr)
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)

    m = float(r.max())
    return Prim(fn, c - m, c + m)


def roundcone(a, b, r1, r2):
    a, b = _f(a), _f(b)
    ba = b - a
    l2 = float(ba @ ba)
    rr = float(r1 - r2)
    a2 = l2 - rr * rr
    il2 = 1.0 / l2
    sg = math.copysign(1.0, rr) if rr != 0 else 0.0

    def fn(P):
        pa = P - a
        y = pa @ ba
        z = y - l2
        w = pa * l2 - y[:, None] * ba
        x2 = (w * w).sum(-1)
        y2 = y * y * l2
        z2 = z * z * l2
        k = sg * rr * rr * x2
        d_end = np.sqrt(x2 + z2) * il2 - r2
        d_beg = np.sqrt(x2 + y2) * il2 - r1
        d_mid = (np.sqrt(np.maximum(x2 * a2 * il2, 0.0)) + y * rr) * il2 - r1
        return np.where(np.sign(z) * a2 * z2 > k, d_end, np.where(np.sign(y) * a2 * y2 < k, d_beg, d_mid))

    lo = np.minimum(a - r1, b - r2)
    hi = np.maximum(a + r1, b + r2)
    return Prim(fn, lo, hi)


def capsule(a, b, r):
    return roundcone(a, b, r, r)


def roundbox(c, half, R=None, rad=0.0):
    c, half = _f(c), _f(half)
    R = _f(np.eye(3) if R is None else R)
    inner = half - rad

    def fn(P):
        q = np.abs((P - c) @ R) - inner
        out = _len(np.maximum(q, 0.0))
        ins = np.minimum(q.max(-1), 0.0)
        return out + ins - rad

    m = float(np.linalg.norm(half))
    return Prim(fn, c - m, c + m)


def plane(p0, n):
    """Half-space; positive on the side `n` points to (that side is 'outside')."""
    p0, n = _f(p0), _f(nz(n))
    return Prim(lambda P: (P - p0) @ n)


def cut(prim, p0, n):
    """prim with everything on the `n` side of the plane through p0 removed (crisp)."""
    p0, n = _f(p0), _f(nz(n))
    f = prim.fn
    return Prim(lambda P: np.maximum(f(P), (P - p0) @ n), prim.lo, prim.hi)


def cut_round(prim, p0, n, r):
    """Like cut() but with the new edge rounded by radius r."""
    p0, n = _f(p0), _f(nz(n))
    f = prim.fn

    def fn(P):
        a = f(P)
        b = (P - p0) @ n
        ua = np.maximum(a + r, 0.0)
        ub = np.maximum(b + r, 0.0)
        return np.minimum(-r, np.maximum(a, b)) + np.sqrt(ua * ua + ub * ub)

    return Prim(fn, prim.lo, prim.hi)


def stretch(prim, c, R, s):
    """Anisotropically scale a primitive about c along frame R's axes by s=(sf, sl, su)."""
    c, R, s = _f(c), _f(R), _f(s)
    f = prim.fn
    smin_ = float(s.min())

    def fn(P):
        q = ((P - c) @ R) / s
        return f(c + q @ R.T) * smin_

    lo, hi = prim.lo, prim.hi
    ext = (hi - lo) * 0.5 * float(s.max())
    mid = (hi + lo) * 0.5
    mid = c + (mid - c) * float(s.max())
    return Prim(fn, np.minimum(mid - ext, lo), np.maximum(mid + ext, hi))


def poly_prism(o, R, poly, nmin, nmax, rad=0.0):
    """2D polygon in frame R's (l, u) plane (columns 1, 2), extruded along R col 0 between nmin..nmax."""
    o, R = _f(o), _f(R)
    V = np.asarray(poly, F32)
    nv = len(V)

    def fn(P):
        q = (P - o) @ R
        px, py, pn = q[:, 1], q[:, 2], q[:, 0]
        d = (px - V[0, 0]) ** 2 + (py - V[0, 1]) ** 2
        s = np.ones_like(px)
        for i in range(nv):
            j = i - 1
            ex, ey = V[j, 0] - V[i, 0], V[j, 1] - V[i, 1]
            wx, wy = px - V[i, 0], py - V[i, 1]
            t = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey), 0.0, 1.0)
            bx, by = wx - ex * t, wy - ey * t
            d = np.minimum(d, bx * bx + by * by)
            c1 = py >= V[i, 1]
            c2 = py < V[j, 1]
            c3 = ex * wy > ey * wx
            flip = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
            s = np.where(flip, -s, s)
        d2 = s * np.sqrt(d)
        dn = np.maximum(nmin - pn, pn - nmax)
        w0 = np.maximum(d2, 0.0)
        w1 = np.maximum(dn, 0.0)
        return np.sqrt(w0 * w0 + w1 * w1) + np.minimum(np.maximum(d2, dn), 0.0) - rad

    pts = []
    for (x, y) in poly:
        for n in (nmin, nmax):
            pts.append(o + R[:, 0] * n + R[:, 1] * x + R[:, 2] * y)
    pts = np.array(pts)
    return Prim(fn, pts.min(0) - rad, pts.max(0) + rad)


def shell(src, off, region, lo=None, hi=None):
    """Surface of field `src` (a callable) pushed out by `off`, kept only inside prim `region`."""
    rf = region.fn
    return Prim(lambda P: np.maximum(src(P) - off, rf(P)), region.lo if lo is None else lo,
                region.hi if hi is None else hi)


def on_surface(field, p, d, off=0.0, iters=80):
    """March point p along -d until it sits `off` outside the surface of `field`."""
    p = vec(p)
    d = nz(d)
    for _ in range(iters):
        v = float(field(np.array([p], F32))[0]) - off
        p = p - d * max(min(v, 0.02), -0.02) * 0.9
    return p


def custom(fn, lo, hi):
    return Prim(fn, lo, hi)


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * (k * 0.25)


def smax(a, b, k):
    return -smin(-a, -b, k)


# --------------------------------------------------------------------------------------------
# Groups: ordered smooth CSG of prims, one material each
# --------------------------------------------------------------------------------------------
MARGIN = 0.02


class Group:
    def __init__(self, mat, k=0.0, detail=False):
        self.mat = mat
        self.k = k
        self.detail = detail   # head / hands: protected during decimation
        self.ops = []

    def add(self, p, k=None):
        self.ops.append(("add", p, self.k if k is None else k))
        return self

    def sub(self, p, k=0.0):
        self.ops.append(("sub", p, k))
        return self

    def inter(self, p, k=0.0):
        self.ops.append(("int", p, k))
        return self

    def bounds(self):
        los = [p.lo for (op, p, k) in self.ops if op == "add"]
        his = [p.hi for (op, p, k) in self.ops if op == "add"]
        kk = max([k for (op, p, k) in self.ops] + [0.0])
        return np.min(los, 0) - kk - 0.01, np.max(his, 0) + kk + 0.01

    @staticmethod
    def _apply(G, d, op, k):
        if op == "add":
            return smin(G, d, k)
        if op == "sub":
            return smax(G, -d, k)
        return smax(G, d, k)

    def eval_pts(self, P):
        G = np.full(len(P), BIG, F32)
        for op, p, k in self.ops:
            if p.lo is None or op == "int":
                d = p.fn(P)
                G = self._apply(G, d, op, k)
                continue
            m = k + MARGIN
            mask = np.all((P >= p.lo - m) & (P <= p.hi + m), axis=1)
            idx = np.nonzero(mask)[0]
            if idx.size == 0:
                continue
            d = p.fn(P[idx])
            G[idx] = self._apply(G[idx], d, op, k)
        return G

    def eval_block(self, origin, h, i0, i1):
        """Evaluate on grid sub-block [i0, i1) of a grid with `origin` and spacing h."""
        shape = tuple(int(b - a) for a, b in zip(i0, i1))
        G = np.full(shape, BIG, F32)
        for op, p, k in self.ops:
            if p.lo is None or op == "int":
                j0, j1 = np.array(i0), np.array(i1)
            else:
                m = k + MARGIN
                j0 = np.maximum(np.floor((p.lo - m - origin) / h).astype(int), i0)
                j1 = np.minimum(np.ceil((p.hi + m - origin) / h).astype(int) + 1, i1)
            if np.any(j1 <= j0):
                continue
            xs = [(origin[a] + h * np.arange(j0[a], j1[a])).astype(F32) for a in range(3)]
            X, Y, Z = np.meshgrid(xs[0], xs[1], xs[2], indexing="ij")
            bs = X.shape
            P = np.stack([X.ravel(), Y.ravel(), Z.ravel()], axis=1)
            del X, Y, Z
            d = p.fn(P).reshape(bs).astype(F32)
            sl = tuple(slice(int(j0[a] - i0[a]), int(j1[a] - i0[a])) for a in range(3))
            G[sl] = self._apply(G[sl], d, op, k)
        return G


def union_fn(groups):
    """Callable field of the smooth union of the given (helper) groups."""
    def fn(P):
        d = groups[0].eval_pts(P)
        for g in groups[1:]:
            d = np.minimum(d, g.eval_pts(P))
        return d
    return fn


# --------------------------------------------------------------------------------------------
# Meshing: surface nets + projection
# --------------------------------------------------------------------------------------------
def surface_nets(F):
    nx, ny, nz_ = F.shape
    cshape = (nx - 1, ny - 1, nz_ - 1)
    cnt = np.zeros(cshape, F32)
    rel = [np.zeros(cshape, F32) for _ in range(3)]
    inside = F < 0
    quads = []
    for ax in range(3):
        o0, o1 = [a for a in range(3) if a != ax]
        sa = [slice(None)] * 3
        sb = [slice(None)] * 3
        sa[ax] = slice(0, -1)
        sb[ax] = slice(1, None)
        a = F[tuple(sa)]
        b = F[tuple(sb)]
        m = inside[tuple(sa)] != inside[tuple(sb)]
        t = np.zeros_like(a)
        np.divide(a, a - b, out=t, where=m)
        mf = m.astype(F32)
        for d0 in (0, 1):
            for d1 in (0, 1):
                s = [slice(None)] * 3
                s[o0] = slice(d0, a.shape[o0] - 1 + d0)
                s[o1] = slice(d1, a.shape[o1] - 1 + d1)
                s = tuple(s)
                mm = mf[s]
                cnt += mm
                rel[ax] += t[s]
                if d0:
                    rel[o0] += mm
                if d1:
                    rel[o1] += mm
        E = np.argwhere(m)
        ok = (E[:, o0] >= 1) & (E[:, o0] <= a.shape[o0] - 2) & (E[:, o1] >= 1) & (E[:, o1] <= a.shape[o1] - 2)
        E = E[ok]
        lowin = inside[tuple(sa)][E[:, 0], E[:, 1], E[:, 2]]
        cs = []
        for (d0, d1) in ((0, 0), (1, 0), (1, 1), (0, 1)):
            c = E.copy()
            c[:, o0] -= 1 - d0
            c[:, o1] -= 1 - d1
            cs.append(c)
        q = np.stack(cs, axis=1)  # (n, 4, 3)
        flip = lowin != (ax != 1)
        q[flip] = q[flip][:, ::-1]
        quads.append(q)
    del inside
    has = cnt > 0
    vid = np.full(cshape, -1, np.int64)
    vid[has] = np.arange(int(has.sum()))
    ci = np.argwhere(has)
    c = cnt[has]
    pos = ci.astype(np.float64) + np.stack([rel[a][has] / c for a in range(3)], axis=1)
    Q = np.concatenate(quads, axis=0)
    faces = vid[Q[..., 0], Q[..., 1], Q[..., 2]]
    return pos, faces


def project(points, field, h, iters=2):
    P = points.astype(F32)
    e = F32(h * 0.35)
    for _ in range(iters):
        d = field(P)
        g = np.zeros_like(P)
        for a in range(3):
            dp = np.zeros(3, F32)
            dp[a] = e
            g[:, a] = (field(P + dp) - field(P - dp)) / (2 * e)
        gl = np.maximum((g * g).sum(-1), 1e-6)
        step = (d / gl)[:, None] * g
        sl = _len(step)
        lim = np.minimum(1.0, (h * 0.8) / np.maximum(sl, 1e-9))[:, None]
        P = P - step * lim
    return P


# --------------------------------------------------------------------------------------------
# Figure: materials + groups -> mesh -> GLB
# --------------------------------------------------------------------------------------------
def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexlin(hx):
    hx = hx.lstrip("#")
    return tuple(srgb_to_lin(int(hx[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


class Fig:
    def __init__(self, name, tris=9000, max_mats=6):
        self.name = name
        self.target = tris
        self.max_mats = max_mats
        self.mats = {}       # name -> (hex, rough, metal)
        self.order = []
        self.groups = []

    def mat(self, name, color, rough=0.6, metal=0.0):
        if name not in self.mats:
            self.mats[name] = (color, rough, metal)
            self.order.append(name)
        return name

    def group(self, mat, k=0.0, detail=False):
        g = Group(mat, k, detail)
        self.groups.append(g)
        return g

    # ---------------------------------------------------------------- build
    def finish(self):
        t0 = time.time()
        h = GRID_H
        los, his = zip(*[g.bounds() for g in self.groups])
        lo = np.min(los, 0) - 3 * h
        hi = np.max(his, 0) + 3 * h
        origin = lo.astype(np.float64)
        shape = np.ceil((hi - lo) / h).astype(int) + 1
        F = np.full(tuple(shape), BIG, F32)
        for g in self.groups:
            glo, ghi = g.bounds()
            i0 = np.maximum(np.floor((glo - origin) / h).astype(int) - 1, 0)
            i1 = np.minimum(np.ceil((ghi - origin) / h).astype(int) + 2, shape)
            G = g.eval_block(origin, h, i0, i1)
            sl = tuple(slice(int(i0[a]), int(i1[a])) for a in range(3))
            F[sl] = smin(F[sl], G, GROUP_K)
            del G
        t1 = time.time()
        pos, faces = surface_nets(F)
        del F
        P = (origin + pos * h).astype(F32)

        def field(X):
            d = self.groups[0].eval_pts(X)
            for g in self.groups[1:]:
                d = smin(d, g.eval_pts(X), GROUP_K)
            return d

        P = project(P, field, h)
        t2 = time.time()
        print("  [%s] grid %s  field %.1fs  nets+proj %.1fs  verts=%d quads=%d" % (
            self.name, tuple(shape), t1 - t0, t2 - t1, len(P), len(faces)))

        # ---- Blender mesh
        bpy.ops.wm.read_factory_settings(use_empty=True)
        me = bpy.data.meshes.new(self.name)
        me.vertices.add(len(P))
        me.vertices.foreach_set("co", P.astype(np.float32).ravel())
        nf = len(faces)
        me.loops.add(nf * 4)
        me.loops.foreach_set("vertex_index", faces.astype(np.int32).ravel())
        me.polygons.add(nf)
        me.polygons.foreach_set("loop_start", np.arange(0, nf * 4, 4, dtype=np.int32))
        me.update(calc_edges=True)
        me.validate(clean_customdata=False)
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(obj)
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)

        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(me)
        bm.free()
        me.update()

        # detail weights: head & hands keep more triangles
        det = [g for g in self.groups if g.detail]
        vg = obj.vertex_groups.new(name="decim")
        co = np.empty(len(me.vertices) * 3, F32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        dmin = np.full(len(co), BIG, F32)
        for g in det:
            dmin = np.minimum(dmin, np.abs(g.eval_pts(co)))
        w = np.where(dmin < 0.006, DETAIL_W, 1.0)
        # material seams also keep more triangles so the per-face material borders stay clean
        mats_of = {}
        for g in self.groups:
            mats_of.setdefault(g.mat, []).append(g)
        if len(mats_of) > 1:
            Dm = np.stack([np.min(np.stack([np.abs(g.eval_pts(co)) for g in gs], 0), 0)
                           for gs in mats_of.values()], 1)
            Dm.sort(axis=1)
            border = Dm[:, 1] < 0.005
            w = np.where(border, np.minimum(w, BORDER_W), w)
            # seams inside the face (lips, eyes) get extra density
            w = np.where(border & (dmin < 0.006), np.minimum(w, FACE_BORDER_W), w)
        for val in sorted(set(w.tolist())):
            ids = np.nonzero(w == val)[0].tolist()
            if ids:
                vg.add(ids, val, "REPLACE")

        me.calc_loop_triangles()
        dense = len(me.loop_triangles)
        mod = obj.modifiers.new("dec", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = min(1.0, self.target / dense)
        mod.use_collapse_triangulate = True
        mod.vertex_group = "decim"
        mod.vertex_group_factor = DETAIL_F
        bpy.ops.object.modifier_apply(modifier="dec")
        obj.vertex_groups.clear()

        # ---- materials by nearest group surface
        for name in self.order:
            col, rough, metal = self.mats[name]
            m = bpy.data.materials.new(name)
            if m.node_tree is None:
                m.use_nodes = True
            bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            lc = hexlin(col)
            bsdf.inputs["Base Color"].default_value = (*lc, 1.0)
            bsdf.inputs["Roughness"].default_value = rough
            bsdf.inputs["Metallic"].default_value = metal
            m.diffuse_color = (*lc, 1.0)
            me.materials.append(m)
        mi = {n: i for i, n in enumerate(self.order)}
        cen = np.empty(len(me.polygons) * 3, F32)
        me.polygons.foreach_get("center", cen)
        cen = cen.reshape(-1, 3)
        D = np.stack([np.abs(g.eval_pts(cen)) for g in self.groups], axis=1)
        gi = D.argmin(1)
        dt = np.array([g.detail for g in self.groups])[gi]
        print("  detail-group faces: %d of %d" % (int(dt.sum()), len(gi)))
        if os.environ.get("FIG_DBG"):
            for k_ in range(len(self.groups)):
                n_ = int((gi == k_).sum())
                if n_:
                    c_ = cen[gi == k_].mean(0)
                    print("   group %2d %-14s faces=%5d  centroid=(%.2f %.2f %.2f)" % (k_, self.groups[k_].mat, n_, *c_))
        midx = np.array([mi[g.mat] for g in self.groups], np.int32)[gi]
        me.polygons.foreach_set("material_index", midx)

        # ---- smooth by angle (~40 deg) with crisp material seams on real creases
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        thr = math.radians(40.0)
        thr_soft = math.radians(72.0)
        thr_mat = math.radians(22.0)
        soft = {i for i, n in enumerate(self.order) if n.startswith(("skin", "hair", "lip"))}
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            lf = e.link_faces
            if len(lf) != 2:
                e.smooth = False
                continue
            ang = e.calc_face_angle(math.pi)
            t_ = thr_soft if (lf[0].material_index in soft and lf[1].material_index in soft) else thr
            if ang > t_ or (lf[0].material_index != lf[1].material_index and ang > thr_mat):
                e.smooth = False
            else:
                e.smooth = True
        bm.to_mesh(me)
        bm.free()
        me.update()
        me.calc_loop_triangles()
        tris = len(me.loop_triangles)

        path = os.path.join(OUT_DIR, self.name + ".glb")
        for o in bpy.context.scene.objects:
            o.select_set(o == obj)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.export_scene.gltf(
            filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
            export_draco_mesh_compression_enable=False, export_materials="EXPORT", export_texcoords=True,
            export_normals=True, export_animations=False)
        kb = os.path.getsize(path) / 1024.0
        used = sorted(set(midx.tolist()))
        print("[built] %-26s dense=%d -> tris=%d  %.1f KB  mats=%d %s  (%.1fs)" % (
            self.name + ".glb", dense, tris, kb, len(self.order), self.order, time.time() - t0))
        RESULTS.append((self.name, tris, kb, list(self.order), len(used)))


# --------------------------------------------------------------------------------------------
# Anatomy kit
# --------------------------------------------------------------------------------------------
def build_head(fig, skin, H, R, s=1.0, female=False, eye_mat=None, lip_mat=None, brow_mat=None,
               neck_base=None, neck_r=0.051, white_mat=None):
    """Head with brow, nose, cheekbones, jaw, chin, lips, ears and inset eyes. H = head centre (ear level)."""
    H = vec(H)
    f, l, u = R[:, 0], R[:, 1], R[:, 2]

    def L(x, y, z):
        return H + s * (f * x + l * y + u * z)

    g = fig.group(skin, 0.02, detail=True)
    g.add(ellipsoid(L(-0.014, 0, 0.02), s * vec(0.1, 0.076 if not female else 0.073, 0.097), R))
    g.add(ellipsoid(L(0.03, 0, -0.024), s * vec(0.064, 0.06 if not female else 0.056, 0.066), R), 0.03)
    jw = 0.05 if not female else 0.044
    cw = 0.017 if not female else 0.013
    for sd in (1, -1):
        g.add(roundcone(L(-0.03, sd * jw, -0.056), L(0.07, sd * cw, -0.094), s * 0.014, s * 0.012), 0.02)
        g.add(sphere(L(0.056, sd * 0.046, -0.014), s * 0.02), 0.02)
        g.add(ellipsoid(L(0.018, sd * 0.042, -0.05), s * vec(0.042, 0.022, 0.034), R), 0.025)
    g.add(sphere(L(0.077, 0, -0.092), s * (0.02 if not female else 0.0165)), 0.016)
    # brow ridge + glabella
    g.add(roundcone(L(0.079, -0.042, 0.022), L(0.079, 0.042, 0.022), s * 0.013, s * 0.013), 0.016)
    # nose: bridge -> tip, wings
    tip = 0.112 if not female else 0.106
    g.add(roundcone(L(0.09, 0, 0.004), L(tip, 0, -0.035), s * 0.0085, s * (0.0115 if not female else 0.0098)), 0.012)
    for sd in (1, -1):
        g.add(sphere(L(0.097, sd * 0.0135, -0.041), s * 0.0088), 0.01)
    # mouth area: muzzle bulge
    g.add(ellipsoid(L(0.068, 0, -0.064), s * vec(0.026, 0.029, 0.02), R), 0.02)
    # eye sockets
    for sd in (1, -1):
        g.sub(ellipsoid(L(0.093, sd * 0.032, 0.0), s * vec(0.015, 0.0165, 0.0105), R), 0.01)
    # ears (tilted back)
    for sd in (1, -1):
        Re = R @ rot(pitch=-0.22)
        Re = Re @ rot(yaw=sd * 0.3)
        g.add(ellipsoid(L(-0.016, sd * 0.074, -0.006), s * vec(0.02, 0.0105, 0.03), Re), 0.008)
    # neck: attaches under the skull, behind the jaw
    if neck_base is not None:
        g.add(roundcone(vec(neck_base), L(-0.038, 0, -0.048), s * neck_r, s * neck_r * 0.92), 0.016)
    # lips
    lg = fig.group(lip_mat, 0.006, detail=True) if lip_mat else g
    lk = 0.006 if lip_mat else 0.008
    fl = 1.1 if female else 1.0
    lg.add(ellipsoid(L(0.09 + (0.0035 if female else 0), 0, -0.058), s * vec(0.0095, 0.02, 0.006) * fl, R), lk)
    lg.add(ellipsoid(L(0.087 + (0.0035 if female else 0), 0, -0.07), s * vec(0.0105, 0.017, 0.0068) * fl, R), lk)
    # eyes: eyeball (white) + dark iris between upper and lower lids
    wg = fig.group(white_mat, 0.0, detail=True) if white_mat else None
    for sd in (1, -1):
        if wg is not None:
            wg.add(sphere(L(0.0765, sd * 0.032, -0.001), s * 0.012), 0.0 if white_mat else 0.004)
        else:
            g.add(sphere(L(0.0755, sd * 0.032, -0.001), s * 0.0122), 0.003)
    if eye_mat:
        eg = fig.group(eye_mat, 0.0, detail=True)
        for sd in (1, -1):
            eg.add(sphere(L(0.0832, sd * 0.031, -0.0012), s * 0.0068))
    for sd in (1, -1):
        g.add(roundcone(L(0.0845, sd * 0.019, 0.0055), L(0.0815, sd * 0.045, 0.0045), s * 0.0052, s * 0.0042), 0.006)
    if brow_mat:
        bg = fig.group(brow_mat, 0.003, detail=True)
        for sd in (1, -1):
            bg.add(roundcone(L(0.089, sd * 0.016, 0.027), L(0.084, sd * 0.046, 0.025 + (0.004 if female else 0)),
                             s * 0.0045, s * 0.0032))
    return L


def build_hand(fig, mat, W, fwd, palm_n, thumb_hint, s=1.0, curl=0.3, spread=0.12, thumb_curl=0.4,
               fist=False):
    """Hand with palm, thenar pad, four two/three-joint fingers and an opposable thumb."""
    W = vec(W)
    d = nz(fwd)
    n = nz(vec(palm_n) - d * np.dot(palm_n, d))
    t = vec(thumb_hint)
    t = nz(t - d * np.dot(t, d) - n * np.dot(t, n))
    g = fig.group(mat, 0.007, detail=True)
    R = np.stack([d, t, n], axis=1)
    g.add(ellipsoid(W + d * 0.008 * s, s * vec(0.028, 0.03, 0.019), R))
    g.add(roundbox(W + d * 0.05 * s, s * vec(0.041, 0.037, 0.013), R, s * 0.011), 0.012)
    g.add(ellipsoid(W + (d * 0.032 + t * 0.026 + n * 0.008) * s, s * vec(0.03, 0.017, 0.014), R), 0.01)
    fingers = [(0.026, 0.086, 0.0088), (0.008, 0.094, 0.009), (-0.010, 0.089, 0.0086), (-0.027, 0.07, 0.0078)]
    for (off, ln, r) in fingers:
        base = W + (d * 0.086 + t * off) * s
        di = nz(d + t * off * spread * 8)
        segs = (0.45, 0.31, 0.24)
        p = base
        a = 0.0
        rad = r * s
        for k, fr in enumerate(segs):
            a += curl if not fist else 1.15
            dd = nz(di * math.cos(a) + n * math.sin(a))
            q = p + dd * ln * fr * s
            g.add(roundcone(p, q, rad, rad * 0.9), 0.003 if k else 0.008)
            p = q
            rad *= 0.9
    tb = W + (d * 0.022 + t * 0.03 + n * 0.006) * s
    td = nz(d * 0.65 + t * 0.6 + n * 0.3)
    p1 = tb + td * 0.042 * s
    td2 = nz(td * math.cos(thumb_curl) + n * math.sin(thumb_curl) - t * 0.15)
    p2 = p1 + td2 * 0.034 * s
    g.add(roundcone(tb, p1, 0.0125 * s, 0.0105 * s), 0.008)
    g.add(roundcone(p1, p2, 0.0102 * s, 0.0085 * s), 0.003)
    return g


def build_shoe(fig, mat, A, fwd, up=(0, 0, 1), s=1.0, sole_mat=None, pump=False, heel_h=0.0):
    """Oxford / pump: vamp, toe box, heel counter, welt sole. A = ankle joint."""
    A = vec(A)
    d = nz(fwd)
    u = nz(vec(up) - d * np.dot(up, d))
    t = np.cross(u, d)
    R = np.stack([d, t, u], axis=1)
    g = fig.group(mat, 0.018)
    if not pump:
        g.add(ellipsoid(A + (d * 0.04 - u * 0.04) * s, s * vec(0.1, 0.044, 0.05), R))
        g.add(ellipsoid(A + (d * 0.13 - u * 0.058) * s, s * vec(0.07, 0.043, 0.032), R), 0.035)
        g.add(roundbox(A + (-d * 0.025 - u * 0.055) * s, s * vec(0.045, 0.037, 0.035), R, s * 0.024), 0.02)
        g.inter(plane(A - u * 0.081 * s, -u), 0.004)
        upper = g.eval_pts
        sg = fig.group(sole_mat or mat, 0.003)
        slab_c = _f(A - u * 0.083 * s)
        uu = _f(u)
        lo_, hi_ = g.bounds()
        sg.add(custom(lambda P: np.maximum(upper(P) - 0.004 * s, np.abs((P - slab_c) @ uu) - 0.008 * s), lo_, hi_))
    else:
        g.add(ellipsoid(A + (d * 0.06 - u * 0.05) * s, s * vec(0.11, 0.038, 0.035), R))
        g.add(ellipsoid(A + (d * 0.13 - u * 0.062) * s, s * vec(0.06, 0.035, 0.022), R), 0.025)
        g.add(roundbox(A + (-d * 0.02 - u * 0.055) * s, s * vec(0.04, 0.032, 0.03), R, s * 0.02), 0.02)
        # open top of the pump: cut away above the throat line
        g.inter(plane(A + (-u * 0.04 + d * 0.06) * s, u * 1.0 + d * 0.35), 0.006)
        if heel_h > 0:
            hb = A + (-d * 0.025 - u * 0.075) * s
            g.add(roundcone(hb, hb - vec(0, 0, heel_h), 0.016 * s, 0.009 * s), 0.008)
    return g


def limb_chain(g, pts, radii, k=None, joints=True):
    for i in range(len(pts) - 1):
        g.add(roundcone(pts[i], pts[i + 1], radii[i], radii[i + 1]), k)
    if joints:
        for i in range(1, len(pts) - 1):
            g.add(sphere(pts[i], radii[i] * 1.02), k)


def fedora(fig, hat_mat, band_mat, H, R, s=1.0, brim_r=0.158, crown_h=0.142, snap=1.0):
    """Felt fedora: tapered pinched crown with centre dent, curled brim snapped down at front, ribbon band."""
    H = vec(H)
    f, l, u = R[:, 0], R[:, 1], R[:, 2]

    def L(x, y, z):
        return H + s * (f * x + l * y + u * z)

    base_z, top_z = 0.042, crown_h
    crown_raw = cut_round(roundcone(L(-0.004, 0, base_z - 0.05), L(0.0, 0, top_z), s * 0.097, s * 0.083),
                          L(0, 0, top_z), u, s * 0.022)
    crown_raw = cut(crown_raw, L(0, 0, base_z - 0.006), -u)
    crown = stretch(crown_raw, L(0, 0, base_z), R, (1.13, 1.0, 1.0))
    cg = Group("tmp", 0.0)
    cg.add(crown)
    cfn = cg.eval_pts
    g = fig.group(hat_mat, 0.008)
    g.add(crown)
    g.sub(ellipsoid(L(-0.01, 0, top_z + 0.012), s * vec(0.08, 0.024, 0.03), R), 0.02)
    for sd in (1, -1):
        g.sub(sphere(L(0.092, sd * 0.06, top_z - 0.006), s * 0.03), 0.022)
    Rf = _f(R)
    Hc = _f(L(0, 0, base_z - 0.004))
    br = brim_r * s
    hth = 0.0048 * s
    rr = 0.0042 * s

    def brim_fn(P):
        q = (P - Hc) @ Rf
        qx, qy, qz = q[:, 0], q[:, 1], q[:, 2]
        curl = 0.95 * qy * qy / s - snap * 0.55 * np.maximum(qx, 0) ** 2 / s + 0.35 * np.minimum(qx, 0) ** 2 / s
        zz = qz - curl
        dr = np.sqrt((qx / 1.1) ** 2 + qy * qy) - (br - rr)
        dz = np.abs(zz) - (hth - rr)
        w0 = np.maximum(dr, 0)
        w1 = np.maximum(dz, 0)
        return (np.sqrt(w0 * w0 + w1 * w1) + np.minimum(np.maximum(dr, dz), 0) - rr) * 0.9

    ext = vec(br * 1.12, br * 1.12, 0.05 * s)
    corners = np.array([Hc + Rf @ (_f(ext) * _f(sgn)) for sgn in
                        [(a, b, c) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]])
    g.add(custom(brim_fn, corners.min(0), corners.max(0)), 0.012)
    bg = fig.group(band_mat, 0.002, detail=True)
    slab_c = _f(L(0, 0, base_z + 0.019))
    slab_h = 0.0165 * s
    uu = _f(u)
    bg.add(custom(lambda P: np.maximum(cfn(P) - 0.005 * s, np.abs((P - slab_c) @ uu) - slab_h),
                  crown.lo, crown.hi))
    # bow on the left side
    bg.add(ellipsoid(L(-0.03, 0.098, base_z + 0.02), s * vec(0.02, 0.008, 0.012), R), 0.004)
    return L


def hair_cap(fig, mat, H, R, s, front=(0.08, 0.062), back=(-0.095, -0.06), thick=0.007, k=0.01,
             detail=False, top=0.006):
    """Short hair: cranium shell clipped along a hairline from forehead to nape, tapering to the skin
    at the hairline; temples trimmed in front of the ears; a little volume on top."""
    H = vec(H)
    f, l, u = R[:, 0], R[:, 1], R[:, 2]

    def L(x, y, z):
        return H + s * (f * x + l * y + u * z)

    cran = ellipsoid(L(-0.014, 0, 0.02), s * vec(0.1, 0.076, 0.097), R)
    p0 = L(front[0], 0, front[1])
    p1 = L(back[0], 0, back[1])
    nrm = np.cross(p1 - p0, l)
    if np.dot(nrm, u) > 0:
        nrm = -nrm
    pl1 = plane(p0, nrm)
    pl2 = plane(L(0.014, 0, 0), f - u * 0.6)
    Hf, uf = _f(H), _f(u)
    cf, f1, f2 = cran.fn, pl1.fn, pl2.fn

    def fn(P):
        e = np.minimum(-f1(P), -f2(P))
        t = np.clip(e / (0.014 * s), 0.0, 1.0)
        zt = np.clip(((P - Hf) @ uf) / (0.11 * s), 0.0, 1.0)
        return np.maximum(cf(P) - (0.0035 + thick * t + top * zt * zt) * s, -e)

    g = fig.group(mat, k, detail=detail)
    g.add(custom(fn, cran.lo - 0.02, cran.hi + 0.02))
    return g


# --------------------------------------------------------------------------------------------
# Torso helper: clothed trunk from a 2-segment spine
# --------------------------------------------------------------------------------------------
class Spine:
    def __init__(self, Pc, u1, u2, l1, l2, l=(0, 1, 0)):
        self.Pc = vec(Pc)
        self.l = nz(l)
        self.u1 = nz(vec(u1) - self.l * np.dot(u1, self.l))
        self.u2 = nz(vec(u2) - self.l * np.dot(u2, self.l))
        self.f1 = np.cross(self.l, self.u1)
        self.f2 = np.cross(self.l, self.u2)
        self.R1 = np.stack([self.f1, self.l, self.u1], axis=1)
        self.R2 = np.stack([self.f2, self.l, self.u2], axis=1)
        self.W = self.Pc + self.u1 * l1
        self.N = self.W + self.u2 * l2

    def p1(self, f, y, u):
        return self.Pc + self.f1 * f + self.l * y + self.u1 * u

    def p2(self, f, y, u):
        """Chest frame, measured from the top of the lumbar segment."""
        return self.W + self.f2 * f + self.l * y + self.u2 * u

    def shoulder(self, side, width=0.19, drop=0.05, back=0.012):
        return self.N - self.u2 * drop + self.l * (side * width) - self.f2 * back


# --------------------------------------------------------------------------------------------
# Figures
# --------------------------------------------------------------------------------------------
def male_suit_torso(fig, g, sp, chest_w=0.175, waist_w=0.16, hip_w=0.18, depth=1.0, hem=None):
    hipp = ellipsoid(sp.p1(0.0, 0, 0.04), vec(0.135 * depth, hip_w + 0.004, 0.14), sp.R1)
    if hem is not None:
        hipp = cut(hipp, sp.p1(0, 0, hem), -sp.u1)
    g.add(hipp)
    g.add(ellipsoid(sp.p1(0.004, 0, 0.17), vec(0.12 * depth, waist_w, 0.11), sp.R1))
    g.add(ellipsoid(sp.p2(0.0, 0, 0.11), vec(0.128 * depth, chest_w, 0.165), sp.R2))
    g.add(ellipsoid(sp.p2(0.008, 0, 0.2), vec(0.112 * depth, chest_w + 0.008, 0.1), sp.R2))


def suit_front(fig, sp, core_groups, jacket_g, suit_mat, shirt_mat, tie_mat, button_mat, s=1.0,
               v_top_w=0.05, v_bottom=0.02, lapel_w=0.05, tie=True, buttons=2, front_off=0.0):
    """Cut a V into the jacket front showing a recessed shirt (and tie), add raised notched lapels."""
    core = union_fn(core_groups)
    N = sp.N
    # V in chest frame coordinates (l, u2) measured from W
    top = sp.l2_top if hasattr(sp, "l2_top") else float(np.dot(N - sp.W, sp.u2))
    vb = v_bottom
    vpoly = [(-v_top_w, top + 0.04), (v_top_w, top + 0.04), (0.0, vb)]
    vreg = poly_prism(sp.W, sp.R2, vpoly, 0.02 + front_off, 0.3)
    jacket_g.sub(vreg, 0.003)
    sg = fig.group(shirt_mat, 0.004)
    sreg = poly_prism(sp.W, sp.R2, [(-v_top_w - 0.01, top + 0.05), (v_top_w + 0.01, top + 0.05), (0.0, vb - 0.02)],
                      -0.05, 0.3)
    sg.add(shell(core, -0.009, sreg))
    if tie:
        tg = fig.group(tie_mat, 0.004)
        treg = poly_prism(sp.W, sp.R2, [(-0.013, top - 0.02), (0.013, top - 0.02), (0.024, vb + 0.02),
                                        (0.0, vb - 0.03), (-0.024, vb + 0.02)], -0.05, 0.3)
        tg.add(shell(core, -0.009 - 0.005, treg))
        kp = on_surface(core, N - sp.u2 * 0.08 + sp.f2 * 0.2, sp.f2, -0.004)
        assert np.linalg.norm(kp - N) < 0.2, kp
        tg.add(ellipsoid(kp, vec(0.011, 0.014, 0.013), sp.R2), 0.004)
    # lapels: raised bands following both V edges, notch near the collar
    lg = fig.group(suit_mat, 0.003)
    for sd in (1, -1):
        poly = [(sd * v_top_w * 0.98, top + 0.03), (sd * (v_top_w + 0.035), top - 0.0),
                (sd * (v_top_w + lapel_w + 0.015), top - 0.06), (sd * (lapel_w * 0.55), vb + 0.03),
                (0.0, vb)]
        if sd < 0:
            poly = poly[::-1]
        lg.add(shell(core, 0.005, poly_prism(sp.W, sp.R2, poly, 0.0, 0.3)))
    if buttons and button_mat:
        bg = fig.group(button_mat, 0.0)
        for i in range(buttons):
            # project onto the jacket surface approx: front of the core ellipsoid stack
            p = sp.W + sp.u2 * (vb - 0.03 - 0.09 * i)
            q = on_surface(core, p + sp.f2 * 0.2, sp.f2)
            bg.add(sphere(q + sp.f2 * 0.002, 0.0085 * s))


def build_fig_man_fedora_seated():
    fig = Fig("fig_man_fedora_seated", 9800)
    skin = fig.mat("skin", "#d9a787", 0.6)
    suit = fig.mat("suit_dark", "#2a2d33", 0.75)
    shirt = fig.mat("shirt_white", "#ece7da", 0.6)
    hat = fig.mat("hat_felt", "#3a3530", 0.8)
    dark = fig.mat("hatband", "#141414", 0.55)
    tie = fig.mat("tie_maroon", "#5e1d22", 0.55)

    sp = Spine((-0.03, 0, 0.865), (0.25, 0, 1), (0.42, 0, 1), 0.24, 0.355)
    jg = fig.group(suit, 0.05)
    core = Group("core", 0.05)
    male_suit_torso(fig, jg, sp, hem=-0.07)
    male_suit_torso(fig, core, sp, hem=-0.07)
    # shoulders / sleeves
    arms = {}
    for sd in (1, -1):
        S = sp.shoulder(sd, 0.195)
        E_t = vec(0.43, sd * 0.24, 1.11)
        E = toward(S, E_t, 0.33)
        W_t = vec(0.67, sd * 0.13, 1.09)
        W = toward(E, W_t, 0.265)
        arms[sd] = (S, E, W)
        jg.add(roundcone(sp.N - sp.u2 * 0.035, S, 0.066, 0.06), 0.05)
        jg.add(sphere(S, 0.06), 0.04)
        jg.add(roundcone(S, E, 0.06, 0.05), 0.035)
        jg.add(sphere(E, 0.05), 0.025)
        fd = nz(W - E)
        cuff_end = W - fd * 0.016
        jg.add(cut(roundcone(E, cuff_end + fd * 0.01, 0.05, 0.045), cuff_end, fd), 0.02)
        # shirt cuff
        sgc = fig.group(shirt, 0.003)
        sgc.add(cut(roundcone(cuff_end - fd * 0.03, W, 0.037, 0.035), W - fd * 0.002, fd))
        build_hand(fig, skin, W - fd * 0.008, nz(fd + vec(0, -sd * 0.3, -0.05)), (0, 0, -1),
                   vec(0, -sd, 0), curl=0.32, spread=0.1)
    suit_front(fig, sp, [core], jg, suit, shirt, tie, dark, v_top_w=0.048, v_bottom=0.12, lapel_w=0.05,
               buttons=1)
    # shirt collar around the neck
    neck_dir = nz(vec(0.35, 0, 1))
    cg = fig.group(shirt, 0.004)
    cg.add(cut(roundcone(sp.N - neck_dir * 0.03, sp.N + neck_dir * 0.05, 0.064, 0.059),
               sp.N + neck_dir * 0.045, neck_dir * 1.0 - sp.f2 * 0.6))
    # trousers
    tg = fig.group(suit, 0.04)
    tg.add(ellipsoid(sp.p1(-0.005, 0, 0.0), vec(0.12, 0.17, 0.1), sp.R1))
    for sd in (1, -1):
        Hj = sp.p1(0.0, sd * 0.095, -0.025)
        A_t = vec(0.33, sd * 0.115, 0.36)
        K, A = ik2(Hj, A_t, 0.445, 0.43, (1, 0, 0.5))
        sd_dir = nz(A - K)
        tg.add(roundcone(Hj, K, 0.092, 0.064), 0.04)
        tg.add(sphere(K, 0.062), 0.03)
        hem = A - sd_dir * 0.025
        tg.add(cut(roundcone(K, hem + sd_dir * 0.01, 0.058, 0.05), hem, sd_dir), 0.02)
        dg = fig.group(dark, 0.006)
        dg.add(roundcone(hem - sd_dir * 0.02, A + vec(0, 0, -0.02), 0.04, 0.036))
        build_shoe(fig, dark, A, (1, 0, -0.32), (0.3, 0, 1))
    # head, hair, hat
    H = sp.N + vec(0.07, 0, 0.15)
    R = rot(pitch=0.16)
    hs = 1.04
    build_head(fig, skin, H, R, s=hs, eye_mat=dark, neck_base=sp.N - sp.u2 * 0.02)
    hair_cap(fig, dark, H, R, hs)
    Rh = rot(pitch=0.2, roll=0.0)
    if not os.environ.get("FIG_NOHAT"):
        fedora(fig, hat, dark, H + vec(-0.004, 0, 0.014), Rh, s=hs)
    fig.finish()


def build_fig_woman_red_seated():
    fig = Fig("fig_woman_red_seated", 9200)
    dress = fig.mat("dress_red", "#a3221f", 0.55)
    skin = fig.mat("skin", "#e2b399", 0.55)
    hair = fig.mat("hair_auburn", "#7a3a1c", 0.7)
    lips = fig.mat("lipstick", "#9e1b22", 0.4)
    dark = fig.mat("eye_dark", "#2a1a14", 0.6)

    sp = Spine((-0.02, 0, 0.855), (0.18, 0, 1), (0.33, 0, 1), 0.215, 0.32)
    bod = fig.group(dress, 0.045)
    core = Group("core", 0.045)
    for g in (bod, core):
        g.add(ellipsoid(sp.p1(0.0, 0, 0.035), vec(0.125, 0.185, 0.125), sp.R1))
        g.add(ellipsoid(sp.p1(0.004, 0, 0.165), vec(0.092, 0.128, 0.1), sp.R1))
        g.add(ellipsoid(sp.p2(0.0, 0, 0.1), vec(0.1, 0.135, 0.14), sp.R2))
        g.add(ellipsoid(sp.p2(0.004, 0, 0.2), vec(0.092, 0.148, 0.085), sp.R2))
        for sd in (1, -1):
            g.add(ellipsoid(sp.p2(0.052, sd * 0.056, 0.125), vec(0.06, 0.062, 0.058), sp.R2), 0.035)
    # scoop neckline revealing the collarbones
    skin_g = fig.group(skin, 0.03, detail=False)
    skin_g.add(ellipsoid(sp.p2(0.0, 0, 0.2), vec(0.086, 0.142, 0.082), sp.R2))
    skin_g.add(roundcone(sp.N - sp.u2 * 0.03, sp.N + sp.u2 * 0.04, 0.055, 0.05), 0.03)
    for sd in (1, -1):
        skin_g.add(capsule(sp.N + sp.f2 * 0.045 - sp.u2 * 0.045, sp.shoulder(sd, 0.14, 0.04) + sp.f2 * 0.03, 0.012), 0.02)
    arms = {}
    for sd in (1, -1):
        S = sp.shoulder(sd, 0.172, 0.045)
        E_t = vec(0.4, sd * 0.215, 1.105)
        E = toward(S, E_t, 0.30)
        W_t = vec(0.6, sd * 0.07, 1.085)
        W = toward(E, W_t, 0.24)
        ud = nz(E - S)
        bod.add(roundcone(sp.N - sp.u2 * 0.03, S, 0.058, 0.054), 0.045)
        bod.add(sphere(S, 0.054), 0.035)
        sl_end = S + ud * 0.13
        bod.add(cut(roundcone(S, sl_end + ud * 0.01, 0.054, 0.05), sl_end, ud), 0.02)
        ag = fig.group(skin, 0.02)
        ag.add(roundcone(S + ud * 0.05, E, 0.041, 0.034))
        ag.add(sphere(E, 0.033))
        fd = nz(W - E)
        ag.add(roundcone(E, W, 0.034, 0.025), 0.02)
        build_hand(fig, skin, W - fd * 0.004, nz(fd + vec(0, -sd * 0.55, 0.0)), (0, 0, -1), vec(0, -sd, 0),
                   s=0.9, curl=0.35, spread=0.1)
    # scoop neckline (after the shoulders so it cuts them too)
    neck_c = sp.N + sp.f2 * 0.07 - sp.u2 * 0.03
    bod.sub(ellipsoid(neck_c, vec(0.09, 0.072, 0.085), sp.R2), 0.008)
    # skirt: one mass over both thighs, a hem panel draping past the knees, and the seat drape over the stool
    skirt = fig.group(dress, 0.045)
    kn = {}
    for sd in (1, -1):
        Hj = sp.p1(0.0, sd * 0.09, -0.02)
        A_t = vec(0.3, sd * 0.07, 0.355)
        K, A = ik2(Hj, A_t, 0.42, 0.405, (1, 0, 0.6))
        kn[sd] = (Hj, K, A)
    Hm = (kn[1][0] + kn[-1][0]) * 0.5
    Km = (kn[1][1] + kn[-1][1]) * 0.5
    td = nz(Km - Hm)
    Rs = np.stack([td, vec(0, 1, 0), nz(np.cross(td, vec(0, 1, 0)))], axis=1)
    lap = stretch(roundcone(Hm - td * 0.02, Km + td * 0.035, 0.108, 0.082), Hm, Rs, (1.0, 1.72, 1.0))
    skirt.add(lap)
    # hem panel falling in front of the knees, crisp horizontal hem
    panel = cut(roundbox(Km + td * 0.085 + vec(0, 0, -0.06), vec(0.016, 0.125, 0.075), Rs, 0.014),
                vec(0, 0, Km[2] - 0.125), (0, 0, -1))
    skirt.add(panel, 0.06)
    skirt.add(cut(ellipsoid(sp.p1(-0.03, 0, -0.02), vec(0.15, 0.195, 0.13), sp.R1), vec(0, 0, 0.7), (0, 0, -1)),
              0.04)
    skirt.inter(plane(vec(0, 0, 0.66), (0, 0, -1)), 0.004)
    for sd in (1, -1):
        Hj, K, A = kn[sd]
        lg = fig.group(skin, 0.02)
        sdir = nz(A - K)
        lg.add(sphere(K - td * 0.01, 0.044))
        lg.add(roundcone(K - td * 0.01, A, 0.044, 0.03), 0.02)
        lg.add(ellipsoid(K + sdir * 0.13 - nz(vec(1, 0, 0) - sdir * np.dot((1, 0, 0), sdir)) * 0.012,
                         vec(0.04, 0.042, 0.09), np.stack([nz(np.cross(vec(0, 1, 0), sdir)), vec(0, 1, 0), sdir], 1)), 0.03)
        foot_d = nz(vec(1, sd * 0.05, -0.55))
        fg = fig.group(skin, 0.015)
        fg.add(roundcone(A, A + foot_d * 0.1 + vec(0, 0, -0.03), 0.028, 0.024))
        build_shoe(fig, lips, A, foot_d, (0.55, 0, 1), s=0.9, pump=True, heel_h=0.05)
    # head
    H = sp.N + vec(0.068, 0, 0.178)
    R = rot(yaw=0.08, pitch=0.12, roll=0.04)
    s = 0.93
    L = build_head(fig, skin, H, R, s=s, female=True, eye_mat=dark, lip_mat=lips,
                   neck_base=sp.N - sp.u2 * 0.02, neck_r=0.052)
    # 1940s auburn rolled hair: pompadour rolls, side waves, rolled bob at the nape
    f, l, u = R[:, 0], R[:, 1], R[:, 2]
    hg = fig.group(hair, 0.016, detail=True)
    hg.add(ellipsoid(L(-0.016, 0, 0.026), s * vec(0.11, 0.087, 0.108), R))
    hg.inter(plane(L(0.068, 0, 0.0), f * 1.0 - u * 0.55), 0.01)
    for sd in (1, -1):
        hg.add(capsule(L(0.045, sd * 0.065, 0.075), L(0.062, sd * 0.012, 0.112), s * 0.03), 0.02)
        hg.add(ellipsoid(L(-0.02, sd * 0.078, -0.025), s * vec(0.06, 0.035, 0.065), R), 0.03)
        hg.add(capsule(L(-0.035, sd * 0.088, -0.095), L(-0.1, sd * 0.045, -0.115), s * 0.03), 0.025)
    hg.add(capsule(L(-0.1, -0.05, -0.115), L(-0.1, 0.05, -0.115), s * 0.032), 0.025)
    hg.add(ellipsoid(L(-0.075, 0, -0.06), s * vec(0.06, 0.098, 0.07), R), 0.03)
    # keep the face and ears clear
    hg.sub(ellipsoid(L(0.06, 0, -0.04), s * vec(0.07, 0.068, 0.085), R), 0.01)
    base = hg.eval_pts
    Hf, ff, uf = _f(H), _f(f), _f(u)
    wav = custom(lambda P: base(P) + 0.0028 * np.sin(((P - Hf) @ uf) * 140.0 + ((P - Hf) @ ff) * 60.0),
                 *hg.bounds())
    hw = Group(hair, 0.0, detail=True)
    hw.add(wav)
    fig.groups[fig.groups.index(hg)] = hw
    fig.finish()


def build_fig_counterman():
    fig = Fig("fig_counterman", 9200)
    white = fig.mat("jacket_white", "#efece4", 0.6)
    trousers = fig.mat("trousers_dark", "#2b2e33", 0.75)
    skin = fig.mat("skin", "#d6a283", 0.6)
    hair = fig.mat("hair_dark", "#2a1d16", 0.8)
    shoes = fig.mat("shoe_black", "#121212", 0.4)

    sp = Spine((-0.05, 0, 0.965), (0.2, 0, 1), (0.5, 0, 1), 0.25, 0.355)
    jg = fig.group(white, 0.05)
    core = Group("core", 0.05)
    for g in (jg, core):
        male_suit_torso(fig, g, sp, chest_w=0.178, waist_w=0.165, hip_w=0.175)
    # jacket skirt to the upper thigh
    jg.add(cut(ellipsoid(sp.p1(-0.0, 0, -0.04), vec(0.13, 0.18, 0.16), sp.R1), sp.p1(0, 0, -0.17), -sp.u1), 0.04)
    for sd in (1, -1):
        S = sp.shoulder(sd, 0.197)
        W_t = vec(0.5, sd * 0.17, 1.078)
        E, W = ik2(S, W_t, 0.33, 0.27, (-0.3, sd * 1.0, -0.3))
        jg.add(roundcone(sp.N - sp.u2 * 0.035, S, 0.07, 0.064), 0.05)
        jg.add(sphere(S + sp.u2 * 0.005, 0.066), 0.04)
        jg.add(roundcone(S, E, 0.062, 0.05), 0.035)
        jg.add(sphere(E, 0.05), 0.025)
        fd = nz(W - E)
        cuff = W - fd * 0.05
        # turned-back cuff band
        jg.add(cut(roundcone(E, cuff + fd * 0.01, 0.05, 0.046), cuff, fd), 0.02)
        cg = fig.group(white, 0.003)
        cg.add(cut(roundcone(cuff - fd * 0.045, cuff, 0.052, 0.05), cuff + fd * 0.0, fd))
        ag = fig.group(skin, 0.01)
        ag.add(roundcone(cuff - fd * 0.03, W, 0.035, 0.03))
        build_hand(fig, skin, W, nz(vec(1, -sd * 0.15, -0.06)), (0, 0, -1), vec(0, -sd, 0),
                   curl=0.16, spread=0.12)
    # stand collar + button placket
    ccore = union_fn([core])
    nd = nz(vec(0.3, 0, 1))
    colg = fig.group(white, 0.004)
    colg.add(cut(roundcone(sp.N - nd * 0.03, sp.N + nd * 0.04, 0.07, 0.066), sp.N + nd * 0.04, nd - sp.f2 * 0.5))
    plk = fig.group(white, 0.002)
    top = float(np.dot(sp.N - sp.W, sp.u2))
    plk.add(shell(ccore, 0.004, poly_prism(sp.W, sp.R2, [(-0.035, top + 0.02), (0.0, top + 0.02), (0.0, -0.45),
                                                          (-0.035, -0.45)], 0.0, 0.3)))
    bgp = fig.group(shoes, 0.0)
    for i in range(4):
        p = on_surface(ccore, sp.W + sp.u2 * (top - 0.08 - i * 0.1) - sp.l * 0.017 + sp.f2 * 0.2, sp.f2, 0.004)
        bgp.add(sphere(p, 0.007))
    # trousers
    tg = fig.group(trousers, 0.04)
    tg.add(ellipsoid(sp.p1(-0.005, 0, 0.0), vec(0.12, 0.168, 0.1), sp.R1))
    for sd in (1, -1):
        Hj = sp.p1(0.0, sd * 0.092, -0.03)
        K, A = ik2(Hj, vec(0.02, sd * 0.115, 0.088), 0.44, 0.415, (1, 0, 0))
        tg.add(roundcone(Hj, K, 0.09, 0.064), 0.04)
        tg.add(sphere(K, 0.06), 0.03)
        sdir = nz(A - K)
        hem = A + sdir * 0.01
        tg.add(cut(roundcone(K, hem + sdir * 0.02, 0.058, 0.054), hem, sdir), 0.02)
        build_shoe(fig, shoes, A, (1, sd * 0.1, 0))
    # head, hair, paper cap
    H = sp.N + vec(0.075, 0, 0.152)
    R = rot(pitch=0.32)
    hs = 1.03
    build_head(fig, skin, H, R, s=hs, eye_mat=hair, neck_base=sp.N - sp.u2 * 0.02)
    hair_cap(fig, hair, H, R, hs, front=(0.078, 0.06), top=0.009)
    f, l, u = R[:, 0], R[:, 1], R[:, 2]
    Rc = rot(pitch=0.32) @ rot(roll=0.0)
    cc = H + u * 0.118 * hs - f * 0.008
    cap = fig.group(white, 0.004, detail=True)
    capbox = roundbox(cc + u * 0.02, vec(0.118, 0.056, 0.036), Rc, 0.004)
    cap.add(capbox)
    for sd in (1, -1):
        nrm = nz(u * 0.5 + l * sd * 1.0)
        cap.inter(plane(cc + u * 0.062, nrm), 0.004)
    cap.inter(plane(cc - u * 0.005, -u), 0.0)
    # hollow-ish front notch so it reads as folded paper
    cap.sub(ellipsoid(cc + f * 0.125 + u * 0.06, vec(0.03, 0.05, 0.03), Rc), 0.006)
    fig.finish()


def build_fig_standing_man():
    fig = Fig("fig_standing_man", 9200)
    coat = fig.mat("overcoat", "#33302c", 0.8)
    suit = fig.mat("suit_dark", "#1f2126", 0.75)
    skin = fig.mat("skin", "#d9a787", 0.6)
    hat = fig.mat("hat_felt", "#2d2a27", 0.8)
    dark = fig.mat("hatband", "#121212", 0.55)

    sp = Spine((0.0, 0, 0.965), (0.0, 0, 1), (0.04, 0, 1), 0.25, 0.355)
    cg = fig.group(coat, 0.05)
    core = Group("core", 0.05)
    for g in (cg, core):
        male_suit_torso(fig, g, sp, chest_w=0.19, waist_w=0.178, hip_w=0.19, depth=1.08)
    # coat skirt flaring to below the knee
    skirt = roundcone(sp.p1(0.0, 0, 0.0), vec(0.0, 0, 0.42), 0.15, 0.2)
    sk = stretch(skirt, sp.p1(0, 0, 0), np.eye(3), (0.78, 1.25, 1.0))
    sk = cut(sk, vec(0, 0, 0.43), (0, 0, -1))
    cg.add(sk, 0.06)
    core.add(sk, 0.06)
    ccore = union_fn([core])
    # overlapping double-breasted front edge (raised panel on the wearer's left / +Y side)
    top = float(np.dot(sp.N - sp.W, sp.u2))
    fr = fig.group(coat, 0.002)
    fr.add(shell(ccore, 0.006, poly_prism(sp.W, sp.R2, [(0.075, top - 0.05), (-0.045, top - 0.17), (-0.045, -0.58),
                                                          (0.075, -0.58)], 0.0, 0.35)))
    # wide notched lapels
    for sd in (1, -1):
        poly = [(sd * 0.05, top + 0.02), (sd * 0.15, top - 0.03), (sd * 0.13, top - 0.1), (sd * 0.02, top - 0.22),
                (sd * 0.01, top - 0.1)]
        if sd < 0:
            poly = poly[::-1]
        fr.add(shell(ccore, 0.011, poly_prism(sp.W, sp.R2, poly, 0.0, 0.35)))
    # belt
    bl = fig.group(coat, 0.002)
    bl.add(shell(ccore, 0.008, custom(lambda P, c=_f(sp.p1(0, 0, 0.16)): np.abs(P[:, 2] - c[2]) - 0.022,
                                      sp.p1(0, 0, 0.16) - 0.3, sp.p1(0, 0, 0.16) + 0.3)))
    bk = fig.group(dark, 0.003)
    bpos = on_surface(ccore, sp.p1(0.2, 0.0, 0.16), sp.f1, 0.008)
    bk.add(roundbox(bpos + sp.f1 * 0.004, vec(0.008, 0.032, 0.026), sp.R1, 0.004))
    # buttons (double row)
    for i in range(3):
        for yy in (0.06, -0.025):
            p = on_surface(ccore, sp.W + sp.u2 * (top - 0.21 - i * 0.12) + sp.l * yy + sp.f2 * 0.2, sp.f2, 0.007)
            bk.add(sphere(p, 0.0095))
    # turned-up collar: a tube around the neck, open at the front
    nd = nz(vec(0.06, 0, 1))
    col = fig.group(coat, 0.004)
    outer = roundcone(sp.N - nd * 0.04, sp.N + nd * 0.09, 0.098, 0.1)
    inner = roundcone(sp.N - nd * 0.08, sp.N + nd * 0.14, 0.078, 0.082)
    col.add(cut(outer, sp.N + nd * 0.09, nd))
    col.sub(inner, 0.004)
    col.sub(roundbox(sp.N + sp.f2 * 0.11 + nd * 0.07, vec(0.06, 0.035, 0.09), sp.R2, 0.01), 0.01)
    # arms: hands pushed into the side pockets
    for sd in (1, -1):
        S = sp.shoulder(sd, 0.195, 0.05)
        pocket = vec(0.07, sd * 0.155, 0.87)
        E, W = ik2(S, pocket, 0.33, 0.25, (-1, sd * 0.5, 0))
        cg.add(roundcone(sp.N - sp.u2 * 0.035, S, 0.066, 0.058), 0.05)
        cg.add(sphere(S + sp.u2 * 0.004, 0.058), 0.04)
        cg.add(roundcone(S, E, 0.056, 0.049), 0.03)
        cg.add(sphere(E, 0.049), 0.02)
        cg.add(roundcone(E, W, 0.049, 0.046), 0.025)
        # slanted welt pocket where the forearm disappears
        pc = on_surface(ccore, vec(0.4, sd * 0.4, 0.89), nz(vec(0.55, sd * 0.85, 0)), 0.0)
        Rp = frame(vec(0.55, sd * 0.85, 0), vec(0.35, 0, 1))
        bl.add(shell(ccore, 0.007, roundbox(pc, vec(0.08, 0.014, 0.075), Rp, 0.004)))
    # trousers below the coat
    tg = fig.group(suit, 0.03)
    for sd in (1, -1):
        Hj = sp.p1(0.0, sd * 0.095, -0.03)
        K, A = ik2(Hj, vec(0.0, sd * 0.11, 0.088), 0.44, 0.415, (1, 0, 0))
        tg.add(roundcone(Hj, K, 0.088, 0.062))
        sdir = nz(A - K)
        hem = A + sdir * 0.012
        tg.add(cut(roundcone(K, hem + sdir * 0.02, 0.058, 0.054), hem, sdir), 0.02)
        build_shoe(fig, dark, A, (1, sd * 0.12, 0))
    H = sp.N + vec(0.06, 0, 0.19)
    R = rot(pitch=0.08)
    build_head(fig, skin, H, R, eye_mat=dark, neck_base=sp.N - sp.u2 * 0.02)
    hair_cap(fig, dark, H, R, 1.0)
    if not os.environ.get("FIG_NOHAT"):
        fedora(fig, hat, dark, H + vec(-0.004, 0, 0.012), rot(pitch=0.13))
    fig.finish()


def build_fig_usherette():
    fig = Fig("fig_usherette", 9200)
    navy = fig.mat("uniform_navy", "#1d2742", 0.65)
    gold = fig.mat("gold_stripe", "#c89e4c", 0.35, 0.8)
    skin = fig.mat("skin", "#e6b99c", 0.55)
    hair = fig.mat("hair_blonde", "#d8b46a", 0.6)
    dark = fig.mat("shoe_black", "#121212", 0.4)
    lips = fig.mat("lipstick", "#9e2a2b", 0.45)

    # leaning on her right side (-Y) against the wall; weight on the right leg
    sp = Spine((0.0, -0.015, 0.915), (0.02, -0.06, 1), (0.04, -0.1, 1), 0.215, 0.315,
               l=(0, 1, 0))
    jg = fig.group(navy, 0.045)
    core = Group("core", 0.045)
    for g in (jg, core):
        g.add(ellipsoid(sp.p1(0.0, 0, 0.035), vec(0.12, 0.175, 0.12), sp.R1))
        g.add(ellipsoid(sp.p1(0.004, 0, 0.165), vec(0.09, 0.125, 0.1), sp.R1))
        g.add(ellipsoid(sp.p2(0.0, 0, 0.1), vec(0.098, 0.133, 0.14), sp.R2))
        g.add(ellipsoid(sp.p2(0.004, 0, 0.2), vec(0.09, 0.148, 0.085), sp.R2))
        for sd in (1, -1):
            g.add(ellipsoid(sp.p2(0.05, sd * 0.055, 0.125), vec(0.058, 0.06, 0.056), sp.R2), 0.035)
    ccore = union_fn([core])
    # jacket hem (short fitted jacket over the trousers)
    jg.add(cut(ellipsoid(sp.p1(0.0, 0, 0.0), vec(0.125, 0.18, 0.12), sp.R1), sp.p1(0, 0, -0.06), -sp.u1), 0.03)
    top = float(np.dot(sp.N - sp.W, sp.u2))
    # gold collar trim and gold front piping
    gg = fig.group(gold, 0.002)
    nd = nz(sp.u2 + sp.f2 * 0.2)
    colo = roundcone(sp.N - nd * 0.03, sp.N + nd * 0.035, 0.062, 0.058)
    gg.add(cut(colo, sp.N + nd * 0.035, nd))
    gg.add(shell(ccore, 0.004, poly_prism(sp.W, sp.R2, [(-0.009, top - 0.02), (0.009, top - 0.02),
                                                         (0.009, -0.22), (-0.009, -0.22)], 0.0, 0.3)))
    bgp = fig.group(gold, 0.0)
    for i in range(4):
        p = on_surface(ccore, sp.W + sp.u2 * (top - 0.07 - i * 0.085) + sp.f2 * 0.2, sp.f2, 0.004)
        bgp.add(sphere(p, 0.0085))
    # head (tilted toward the propped hand)
    H = sp.N + vec(0.07, -0.025, 0.175)
    R = rot(yaw=0.1, pitch=0.2, roll=0.32)
    s = 0.92
    f, l, u = R[:, 0], R[:, 1], R[:, 2]
    L = build_head(fig, skin, H, R, s=s, female=True, eye_mat=dark, lip_mat=lips,
                   neck_base=sp.N - sp.u2 * 0.02, neck_r=0.05)
    chin = L(0.07, 0, -0.118)
    # shoulder-length blonde waves
    hg = fig.group(hair, 0.016, detail=True)
    hg.add(ellipsoid(L(-0.016, 0, 0.026), s * vec(0.108, 0.086, 0.108), R))
    hg.inter(plane(L(0.068, 0, 0.0), f * 1.0 - u * 0.5), 0.01)
    for sd in (1, -1):
        hg.add(capsule(L(0.05, sd * 0.06, 0.08), L(0.06, sd * 0.01, 0.11), s * 0.026), 0.02)
        hg.add(ellipsoid(L(-0.03, sd * 0.078, -0.05), s * vec(0.06, 0.034, 0.08), R), 0.03)
        hg.add(capsule(L(-0.03, sd * 0.085, -0.13), L(-0.09, sd * 0.05, -0.14), s * 0.032), 0.03)
    hg.add(capsule(L(-0.09, -0.05, -0.14), L(-0.09, 0.05, -0.14), s * 0.034), 0.03)
    hg.add(ellipsoid(L(-0.07, 0, -0.07), s * vec(0.065, 0.1, 0.08), R), 0.03)
    hg.sub(ellipsoid(L(0.06, 0, -0.04), s * vec(0.07, 0.068, 0.085), R), 0.01)
    base = hg.eval_pts
    Hf, ff, uf = _f(H), _f(f), _f(u)
    wav = custom(lambda P: base(P) + 0.003 * np.sin(((P - Hf) @ uf) * 120.0 + ((P - Hf) @ ff) * 50.0),
                 *hg.bounds())
    hw = Group(hair, 0.0, detail=True)
    hw.add(wav)
    fig.groups[fig.groups.index(hg)] = hw
    # arms: right hand under the chin, elbow resting on the left forearm folded across the waist
    SR = sp.shoulder(-1, 0.165, 0.045)
    SL = sp.shoulder(1, 0.165, 0.045)
    ER = toward(SR, vec(0.2, -0.12, 1.16), 0.29)
    WR = toward(ER, chin + vec(0.025, -0.012, -0.075), 0.235)
    WL_t = ER + vec(-0.005, -0.04, -0.075)
    EL, WL = ik2(SL, WL_t, 0.29, 0.235, (0.25, 1, -0.6))
    for (S, E, W, sd, n_palm, thumb, curl, hand_d) in (
            (SR, ER, WR, -1, nz(vec(-1, 0.3, 0.2)), vec(0, -1, 0), 0.5, None),
            (SL, EL, WL, 1, nz(vec(0, 0, 1.0)), vec(1, 0, 0), 0.6, nz(vec(0.25, -1, 0.1)))):
        ud = nz(E - S)
        jg.add(roundcone(sp.N - sp.u2 * 0.03, S, 0.058, 0.054), 0.045)
        jg.add(sphere(S, 0.054), 0.035)
        jg.add(roundcone(S, E, 0.05, 0.042), 0.03)
        jg.add(sphere(E, 0.042), 0.02)
        fd = nz(W - E)
        cuff = W - fd * 0.02
        jg.add(cut(roundcone(E, cuff + fd * 0.01, 0.042, 0.036), cuff, fd), 0.02)
        gc = fig.group(gold, 0.002)
        gc.add(cut(roundcone(cuff - fd * 0.025, cuff - fd * 0.01, 0.0385, 0.0375), cuff - fd * 0.01, fd))
        ag = fig.group(skin, 0.008)
        ag.add(roundcone(cuff - fd * 0.02, W, 0.027, 0.024))
        build_hand(fig, skin, W, fd if hand_d is None else nz(fd + hand_d), n_palm, thumb, s=0.88, curl=curl,
                   spread=0.08)
    # legs: weight on the right, left knee relaxed and crossing in front
    tg = fig.group(navy, 0.04)
    tg.add(ellipsoid(sp.p1(-0.005, 0, 0.0), vec(0.115, 0.165, 0.1), sp.R1))
    legs = []
    for sd, A_t, pole in ((-1, vec(0.0, -0.1, 0.112), (1, 0, 0)), (1, vec(0.07, -0.03, 0.112), (1, 0.4, 0))):
        Hj = sp.p1(0.0, sd * 0.088, -0.03)
        K, A = ik2(Hj, A_t, 0.425, 0.4, pole)
        legs.append((Hj, K, A, sd))
        tg.add(roundcone(Hj, K, 0.084, 0.058), 0.04)
        tg.add(sphere(K, 0.055), 0.03)
        sdir = nz(A - K)
        hem = A + sdir * 0.01
        tg.add(cut(roundcone(K, hem + sdir * 0.02, 0.052, 0.047), hem, sdir), 0.02)
        build_shoe(fig, dark, A, (1, sd * 0.18, 0), s=0.9, pump=True, heel_h=0.035)
    # gold stripe down the outer seam of each trouser leg
    tcore = tg.eval_pts
    for (Hj, K, A, sd) in legs:
        side = vec(0, sd, 0)
        sg = fig.group(gold, 0.002)
        for a, b in ((Hj + vec(0, 0, 0.06), K), (K, A + vec(0, 0, 0.03))):
            dirn = nz(b - a)
            Rs = frame(side, dirn)
            mid = (a + b) * 0.5
            half = float(np.linalg.norm(b - a)) * 0.5
            reg = roundbox(mid + side * 0.06, vec(0.07, 0.008, half), Rs, 0.0)
            sg.add(shell(tcore, 0.003, reg))
    fig.finish()


# --------------------------------------------------------------------------------------------
# Validation and previews
# --------------------------------------------------------------------------------------------
def validate(names):
    print("\n=== re-import validation (glTF axes: X fwd, Y up, Z = -Blender Y) ===")
    out = {}
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        path = os.path.join(OUT_DIR, name + ".glb")
        bpy.ops.import_scene.gltf(filepath=path)
        objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        mn = np.full(3, 1e9)
        mx = np.full(3, -1e9)
        tris = 0
        mats = set()
        for o in objs:
            co = np.empty(len(o.data.vertices) * 3)
            o.data.vertices.foreach_get("co", co)
            co = co.reshape(-1, 3)
            M = np.array(o.matrix_world)
            w = co @ M[:3, :3].T + M[:3, 3]
            g = np.stack([w[:, 0], w[:, 2], -w[:, 1]], 1)
            mn = np.minimum(mn, g.min(0))
            mx = np.maximum(mx, g.max(0))
            o.data.calc_loop_triangles()
            tris += len(o.data.loop_triangles)
            mats |= {s.material.name for s in o.material_slots if s.material}
        kb = os.path.getsize(path) / 1024.0
        out[name] = (tris, kb, mn, mx, len(mats))
        print("[ok] %-26s objs=%d tris=%5d  %6.1f KB  mats=%d  X[%.2f,%.2f] Y[%.2f,%.2f] Z[%.2f,%.2f]"
              % (name + ".glb", len(objs), tris, kb, len(mats), mn[0], mx[0], mn[1], mx[1], mn[2], mx[2]))
    return out


def render_previews(names, outdir):
    os.makedirs(outdir, exist_ok=True)
    from mathutils import Vector
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_DIR, name + ".glb"))
        objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        pts = []
        for o in objs:
            for v in o.data.vertices:
                pts.append(o.matrix_world @ v.co)
        pts = np.array([[p.x, p.y, p.z] for p in pts])
        lo, hi = pts.min(0), pts.max(0)
        sc = bpy.context.scene
        for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
            try:
                sc.render.engine = eng
                break
            except TypeError:
                continue
        sc.render.resolution_x = 900
        sc.render.resolution_y = 1000
        sc.render.film_transparent = False
        try:
            sc.view_settings.view_transform = "AgX"
        except TypeError:
            pass
        world = bpy.data.worlds.new("w")
        sc.world = world
        world.use_nodes = True
        bgn = world.node_tree.nodes.get("Background")
        bgn.inputs[0].default_value = (0.32, 0.34, 0.38, 1)
        bgn.inputs[1].default_value = 0.6
        # floor + stool (seated) for context
        bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
        fl = bpy.context.active_object
        fm = bpy.data.materials.new("floor")
        fm.diffuse_color = (0.25, 0.22, 0.2, 1)
        if fm.node_tree is None:
            fm.use_nodes = True
        fb = next(n for n in fm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        fb.inputs["Base Color"].default_value = (0.2, 0.18, 0.16, 1)
        fl.data.materials.append(fm)
        if "seated" in name:
            bpy.ops.mesh.primitive_cylinder_add(radius=0.2, depth=0.06, location=(0, 0, 0.72))
            bpy.context.active_object.data.materials.append(fm)
            bpy.ops.mesh.primitive_cylinder_add(radius=0.04, depth=0.7, location=(0, 0, 0.35))
            bpy.context.active_object.data.materials.append(fm)
        # lights
        bpy.ops.object.light_add(type="SUN", location=(2, -2, 4))
        sun = bpy.context.active_object
        sun.data.energy = 3.5
        sun.rotation_euler = (math.radians(62), 0, math.radians(70))
        bpy.ops.object.light_add(type="AREA", location=(-1.5, 2.0, 2.5))
        a = bpy.context.active_object
        a.data.energy = 250
        a.data.size = 2.0
        a.rotation_euler = (math.radians(-50), math.radians(-30), 0)
        a.rotation_mode = "XYZ"
        tc = a.constraints.new("TRACK_TO")
        center = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2))
        e = bpy.data.objects.new("tgt", None)
        sc.collection.objects.link(e)
        e.location = center
        tc.target = e
        tc.track_axis = "TRACK_NEGATIVE_Z"
        tc.up_axis = "UP_Y"
        cam_d = bpy.data.cameras.new("cam")
        cam = bpy.data.objects.new("cam", cam_d)
        sc.collection.objects.link(cam)
        sc.camera = cam
        ct = cam.constraints.new("TRACK_TO")
        ct.target = e
        ct.track_axis = "TRACK_NEGATIVE_Z"
        ct.up_axis = "UP_Y"
        top = pts[pts[:, 2] > hi[2] - 0.3]
        headc = Vector(((top[:, 0].min() + top[:, 0].max()) / 2, (top[:, 1].min() + top[:, 1].max()) / 2,
                        hi[2] - 0.14))
        shots = [
            ("full", center, Vector((1.0, -0.85, 0.22)).normalized(), (hi[2] - lo[2]) * 2.1, 50),
            ("head", headc, Vector((1.0, -0.7, 0.1)).normalized(), 0.75, 50),
            ("headfront", headc, Vector((1.0, -0.12, 0.05)).normalized(), 0.6, 50),
            ("headside", headc, Vector((0.05, -1.0, 0.05)).normalized(), 0.6, 50),
            ("back", center, Vector((-0.7, 1.0, 0.35)).normalized(), (hi[2] - lo[2]) * 2.1, 50),
        ]
        for tag, tgt, dirv, dist, lens in shots:
            e.location = tgt
            cam.location = tgt + dirv * dist
            cam_d.lens = lens
            sc.render.filepath = os.path.join(outdir, "%s_%s.png" % (name, tag))
            bpy.ops.render.render(write_still=True)
            print("[preview]", sc.render.filepath)


BUILDERS = [
    build_fig_man_fedora_seated, build_fig_woman_red_seated, build_fig_counterman, build_fig_standing_man,
    build_fig_usherette,
]

if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = None
    if "--preview" in args:
        i = args.index("--preview")
        preview = args[i + 1]
        args = args[:i] + args[i + 2:]
    only = set(args)
    names = []
    for b in BUILDERS:
        nm = b.__name__.replace("build_", "")
        if only and nm not in only:
            continue
        b()
        names.append(nm)
    res = validate(names)
    print("\n=== summary ===")
    for (n, tr, kb, mats, used) in RESULTS:
        print("%-26s %5d tris  %6.1f KB  %d mats (%d used)" % (n, tr, kb, len(mats), used))
    if preview:
        render_previews(names, preview)
