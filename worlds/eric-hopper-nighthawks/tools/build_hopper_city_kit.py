"""
Edward Hopper 1940s Manhattan — GPU-instancing building kit (Blender 5.x, background mode).

Outputs (worlds/eric-hopper-nighthawks/assets/):
  kit_walkup.glb       5-storey Greenwich Village brick walkup, stoop + zig-zag fire escape   (<= 2,800 tris)
  kit_apartment.glb    12-storey 1930s brick apartment block, limestone base, quoins           (<= 3,800 tris)
  kit_deco_tower.glb   Art Deco office tower, 3 wedding-cake setbacks, bronze crown fins       (<= 5,500 tris)
  kit_deco_spire.glb   150 m Art Deco skyscraper, stepped arched sunburst crown + needle       (<= 7,000 tris)
  kit_lowrise.glb      far-ring LOD brick block with window bands                              (<=   400 tris)
  kit_water_tower.glb  rooftop cedar water tank on steel stand                                 (<=   900 tris)
  kit_pine.glb         dark coastal pine for the "Gas" woods                                   (<=   900 tris)

Conventions (glTF / world axes after export_yup):
  * origin = bottom-centre of the footprint (Y = 0 at ground), main street facade faces world +X
    (Blender +X; world +Z = Blender -Y).
  * one joined mesh per file, flat-shaded solid-colour PBR materials, <= 6 material slots.
  * windows are real recesses (reveal faces + pane), never booleans; ~25 % of panes use
    `glow_window` (seeded, deterministic), the rest `window_dark`.

Geometry is generated directly as polygons (no modifiers) so the triangle budget is exact.
Watertightness rule used everywhere: wherever two parts meet along a line that is not a shared edge,
one of them is continuous across that line (piers tuck over bay planes, cornice soffits reach
behind the facade, etc.), so there are no T-junction cracks when instanced at distance.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python \
      worlds/eric-hopper-nighthawks/tools/build_hopper_city_kit.py
"""

import math
import os
import random

import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets"))
os.makedirs(OUT_DIR, exist_ok=True)

Z = Vector((0.0, 0.0, 1.0))
GLOW_FRACTION = 0.25

# --------------------------------------------------------------------------------------------
# Materials
# --------------------------------------------------------------------------------------------

MAT_DEFS = {
    "window_dark": dict(color="#1c2530", rough=0.2, metal=0.3),
    "glow_window": dict(color="#ffcf78", rough=0.5, metal=0.0, emit="#ffcf78", strength=3.0),
    "glow_crown": dict(color="#ffc866", rough=0.5, metal=0.0, emit="#ffc866", strength=3.5),
    "brick_walkup": dict(color="#9c523b", rough=0.88, metal=0.0),
    "brick_apartment": dict(color="#7f4938", rough=0.88, metal=0.0),
    "brick_lowrise": dict(color="#8a4a36", rough=0.9, metal=0.0),
    "limestone_base": dict(color="#baa587", rough=0.8, metal=0.0),
    "limestone_deco": dict(color="#d4c6ab", rough=0.78, metal=0.0),
    "stone_trim": dict(color="#cdbb98", rough=0.75, metal=0.0),
    "spandrel": dict(color="#3d3f44", rough=0.55, metal=0.25),
    "bronze": dict(color="#b08a46", rough=0.35, metal=0.85),
    "steel_crown": dict(color="#c4c8ca", rough=0.25, metal=0.9),
    "cornice_green": dict(color="#263b33", rough=0.55, metal=0.35),
    "iron": dict(color="#1e2c2a", rough=0.6, metal=0.5),
    "roof_tar": dict(color="#34302c", rough=0.95, metal=0.0),
    "cedar": dict(color="#9c7858", rough=0.85, metal=0.0),
    "cedar_roof": dict(color="#5e4634", rough=0.9, metal=0.0),
    "steel_dark": dict(color="#1e2c2a", rough=0.55, metal=0.6),
    "pine_needles": dict(color="#1b3326", rough=0.9, metal=0.0),
    "pine_shadow": dict(color="#11211b", rough=0.95, metal=0.0),
    "pine_bark": dict(color="#3a2a20", rough=0.95, metal=0.0),
}


def hex_lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def make_material(name):
    d = MAT_DEFS[name]
    mat = bpy.data.materials.new(name=name)
    try:
        mat.use_nodes = True
    except Exception:
        pass
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    col = hex_lin(d["color"])
    bsdf.inputs["Base Color"].default_value = (col[0], col[1], col[2], 1.0)
    bsdf.inputs["Roughness"].default_value = d["rough"]
    bsdf.inputs["Metallic"].default_value = d["metal"]
    if "emit" in d:
        e = hex_lin(d["emit"])
        bsdf.inputs["Emission Color"].default_value = (e[0], e[1], e[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = d["strength"]
    mat.diffuse_color = (col[0], col[1], col[2], 1.0)
    return mat


# --------------------------------------------------------------------------------------------
# Mesh builder
# --------------------------------------------------------------------------------------------

def newell(pts):
    n = Vector((0.0, 0.0, 0.0))
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n


class Frame:
    """Facade frame: s along u (rightwards seen from outside), t along v (up), d along n (outwards)."""

    def __init__(self, o, u, v, n):
        self.o, self.u, self.v, self.n = Vector(o), Vector(u), Vector(v), Vector(n)

    def P(self, s, t, d=0.0):
        return self.o + self.u * s + self.v * t + self.n * d


WORLD = Frame((0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1))
_WSKIP = {"+x": "+u", "-x": "-u", "+y": "+v", "-y": "-v", "+z": "+n", "-z": "-n"}


class MB:
    def __init__(self, name):
        self.name = name
        self.verts, self.vmap = [], {}
        self.faces, self.fmat = [], []
        self.mats, self.mi = [], {}

    def mat(self, name):
        if name not in self.mi:
            self.mi[name] = len(self.mats)
            self.mats.append(name)
        return self.mi[name]

    def v(self, p):
        k = (round(p[0], 4), round(p[1], 4), round(p[2], 4))
        i = self.vmap.get(k)
        if i is None:
            i = len(self.verts)
            self.verts.append(k)
            self.vmap[k] = i
        return i

    def face(self, pts, mat, n=None):
        pts = [Vector(p) for p in pts]
        if n is not None and newell(pts).dot(Vector(n)) < 0:
            pts.reverse()
        idx = []
        for p in pts:
            i = self.v(p)
            if not idx or idx[-1] != i:
                idx.append(i)
        while len(idx) > 1 and idx[0] == idx[-1]:
            idx.pop()
        if len(set(idx)) < 3 or len(set(idx)) != len(idx):
            return
        self.faces.append(idx)
        self.fmat.append(self.mat(mat))

    def tris(self):
        return sum(len(f) - 2 for f in self.faces)

    # ---- primitives -------------------------------------------------------------------------
    def fbox(self, fr, s0, s1, t0, t1, d0, d1, mat, skip=()):
        P = fr.P
        faces = {
            "+n": ([P(s0, t0, d1), P(s1, t0, d1), P(s1, t1, d1), P(s0, t1, d1)], fr.n),
            "-n": ([P(s0, t0, d0), P(s1, t0, d0), P(s1, t1, d0), P(s0, t1, d0)], -fr.n),
            "+u": ([P(s1, t0, d0), P(s1, t1, d0), P(s1, t1, d1), P(s1, t0, d1)], fr.u),
            "-u": ([P(s0, t0, d0), P(s0, t1, d0), P(s0, t1, d1), P(s0, t0, d1)], -fr.u),
            "+v": ([P(s0, t1, d0), P(s1, t1, d0), P(s1, t1, d1), P(s0, t1, d1)], fr.v),
            "-v": ([P(s0, t0, d0), P(s1, t0, d0), P(s1, t0, d1), P(s0, t0, d1)], -fr.v),
        }
        for k, (pts, n) in faces.items():
            if k not in skip:
                self.face(pts, mat, n)

    def box(self, mn, mx, mat, skip=()):
        self.fbox(WORLD, mn[0], mx[0], mn[1], mx[1], mn[2], mx[2], mat, tuple(_WSKIP[k] for k in skip))

    def beam(self, p0, p1, w, h, mat, hint=Z, caps=False):
        """Rectangular bar from p0 to p1; w across (perp to hint), h along hint-ish."""
        p0, p1 = Vector(p0), Vector(p1)
        a = p1 - p0
        L = a.length
        u = a.normalized()
        hint = Vector(hint)
        if abs(u.dot(hint.normalized())) > 0.95:
            hint = Vector((1, 0, 0)) if abs(u.x) < 0.9 else Vector((0, 1, 0))
        n = u.cross(hint).normalized()
        v = n.cross(u).normalized()
        fr = Frame(p0, u, v, n)
        skip = () if caps else ("+u", "-u")
        self.fbox(fr, 0, L, -h / 2, h / 2, -w / 2, w / 2, mat, skip)

    def fprism(self, fr, poly, d0, d1, mat, skip_edges=(), cap_front=True, cap_back=False, cap_mat=None):
        area = 0.0
        for i in range(len(poly)):
            a, b = poly[i], poly[(i + 1) % len(poly)]
            area += a[0] * b[1] - b[0] * a[1]
        sign = 1.0 if area > 0 else -1.0
        for i in range(len(poly)):
            if i in skip_edges:
                continue
            a, b = poly[i], poly[(i + 1) % len(poly)]
            ds, dt = b[0] - a[0], b[1] - a[1]
            nrm = fr.u * (dt * sign) + fr.v * (-ds * sign)
            self.face([fr.P(a[0], a[1], d0), fr.P(b[0], b[1], d0),
                       fr.P(b[0], b[1], d1), fr.P(a[0], a[1], d1)], mat, nrm)
        cm = cap_mat or mat
        if cap_front:
            self.face([fr.P(x, y, d1) for x, y in poly], cm, fr.n)
        if cap_back:
            self.face([fr.P(x, y, d0) for x, y in poly], cm, -fr.n)

    def ring(self, cx, cy, hx, hy, prof, mats, cap=None):
        """Sweep a (out, z) profile around a rectangle (mitred corners). cap = mat for top n-gon."""
        rings = []
        for o, z in prof:
            rings.append([Vector((cx + hx + o, cy - hy - o, z)), Vector((cx + hx + o, cy + hy + o, z)),
                          Vector((cx - hx - o, cy + hy + o, z)), Vector((cx - hx - o, cy - hy - o, z))])
        sides = [Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((-1, 0, 0)), Vector((0, -1, 0))]
        for k in range(len(prof) - 1):
            dout = prof[k + 1][0] - prof[k][0]
            dz = prof[k + 1][1] - prof[k][1]
            m = mats[k] if isinstance(mats, (list, tuple)) else mats
            for sd in range(4):
                a, b = rings[k][sd], rings[k][(sd + 1) % 4]
                c, d = rings[k + 1][(sd + 1) % 4], rings[k + 1][sd]
                self.face([a, b, c, d], m, sides[sd] * dz + Z * (-dout))
        if cap:
            self.face(rings[-1], cap, Z)

    def deck(self, cx, cy, ohx, ohy, ihx, ihy, z, mat):
        """Flat horizontal frame between an outer and inner rectangle (faces up)."""
        o = [(cx + ohx, cy - ohy), (cx + ohx, cy + ohy), (cx - ohx, cy + ohy), (cx - ohx, cy - ohy)]
        i = [(cx + ihx, cy - ihy), (cx + ihx, cy + ihy), (cx - ihx, cy + ihy), (cx - ihx, cy - ihy)]
        for k in range(4):
            a, b = o[k], o[(k + 1) % 4]
            c, d = i[(k + 1) % 4], i[k]
            self.face([(a[0], a[1], z), (b[0], b[1], z), (c[0], c[1], z), (d[0], d[1], z)], mat, Z)

    def lathe(self, cx, cy, prof, n, mats, phase=0.0, cap_bottom=None, cap_top=None):
        """Revolve an (r, z) profile; flat facets = staves. Normal = outward of the profile."""
        def pt(r, z, i):
            a = phase + 2 * math.pi * i / n
            return Vector((cx + r * math.cos(a), cy + r * math.sin(a), z))
        for k in range(len(prof) - 1):
            (r0, z0), (r1, z1) = prof[k], prof[k + 1]
            m = mats[k] if isinstance(mats, (list, tuple)) else mats
            for i in range(n):
                am = phase + 2 * math.pi * (i + 0.5) / n
                radial = Vector((math.cos(am), math.sin(am), 0))
                self.face([pt(r0, z0, i), pt(r0, z0, i + 1), pt(r1, z1, i + 1), pt(r1, z1, i)], m,
                          radial * (z1 - z0) + Z * (r0 - r1))
        if cap_bottom:
            r, z = prof[0]
            self.face([pt(r, z, i) for i in range(n)], cap_bottom, -Z)
        if cap_top:
            r, z = prof[-1]
            self.face([pt(r, z, i) for i in range(n)], cap_top, Z)


def face_frames(cx, cy, hx, hy):
    """Four outward facade frames (+X, +Y, -X, -Y) of a rectangle; returns [(frame, width, tag)]."""
    res = []
    for tag, n in (("+X", Vector((1, 0, 0))), ("+Y", Vector((0, 1, 0))),
                   ("-X", Vector((-1, 0, 0))), ("-Y", Vector((0, -1, 0)))):
        u = Z.cross(n)
        hn = hx if abs(n.x) > 0.5 else hy
        hu = hy if abs(n.x) > 0.5 else hx
        o = Vector((cx, cy, 0)) + n * hn - u * hu
        res.append((Frame(o, u, Z, n), 2 * hu, tag))
    return res


# --------------------------------------------------------------------------------------------
# Facade systems
# --------------------------------------------------------------------------------------------

def window_pane(mb, fr, a0, a1, b0, b1, d, f, frame_mat, pane_mat, rail=None, upper_mat=None):
    """Framed pane at depth -d inside cell [a0,a1]x[b0,b1]; optional meeting rail (double hung)."""
    P = lambda s, t: fr.P(s, t, -d)  # noqa: E731
    i0, i1, j0, j1 = a0 + f, a1 - f, b0 + f, b1 - f
    mids = []
    if rail:
        m = j0 + (j1 - j0) * rail
        mids = [m - 0.04, m + 0.04]
    n = fr.n
    mb.face([P(a0, b0), P(a1, b0), P(i1, j0), P(i0, j0)], frame_mat, n)
    mb.face([P(a1, b1), P(a0, b1), P(i0, j1), P(i1, j1)], frame_mat, n)
    mb.face([P(a0, b0), P(i0, j0)] + [P(i0, t) for t in mids] + [P(i0, j1), P(a0, b1)], frame_mat, n)
    mb.face([P(a1, b0), P(a1, b1), P(i1, j1)] + [P(i1, t) for t in reversed(mids)] + [P(i1, j0)], frame_mat, n)
    if rail:
        r0, r1 = mids
        mb.face([P(i0, j0), P(i1, j0), P(i1, r0), P(i0, r0)], pane_mat, n)
        mb.face([P(i0, r0), P(i1, r0), P(i1, r1), P(i0, r1)], frame_mat, n)
        mb.face([P(i0, r1), P(i1, r1), P(i1, j1), P(i0, j1)], upper_mat or pane_mat, n)
    else:
        mb.face([P(i0, j0), P(i1, j0), P(i1, j1), P(i0, j1)], pane_mat, n)


def grid_facade(mb, fr, width, vbreaks, openings, wall_mat):
    """Watertight punched facade: wall grid + recessed openings.

    opening dict: s0,s1,t0,t1, depth, pane, [frame=(f, mat)], [rail], [upper], [reveal],
                  [cell_mats=list bottom->top for multi-row openings]
    """
    r4 = lambda x: round(x, 4)  # noqa: E731
    ub = sorted(set([0.0, r4(width)] + [r4(o["s0"]) for o in openings] + [r4(o["s1"]) for o in openings]))
    vb = sorted(set(r4(x) for x in vbreaks))
    for o in openings:
        assert r4(o["t0"]) in vb and r4(o["t1"]) in vb, (mb.name, o)
        o["cells"] = []
    for i in range(len(ub) - 1):
        for j in range(len(vb) - 1):
            sc, tc = (ub[i] + ub[i + 1]) / 2, (vb[j] + vb[j + 1]) / 2
            hit = None
            for o in openings:
                if o["s0"] < sc < o["s1"] and o["t0"] < tc < o["t1"]:
                    hit = o
                    break
            if hit:
                hit["cells"].append((i, j))
            else:
                mb.face([fr.P(ub[i], vb[j]), fr.P(ub[i + 1], vb[j]), fr.P(ub[i + 1], vb[j + 1]),
                         fr.P(ub[i], vb[j + 1])], wall_mat, fr.n)
    for o in openings:
        cells = set(o["cells"])
        assert cells, (mb.name, "empty opening", o)
        d = o["depth"]
        rm = o.get("reveal", wall_mat)
        for (i, j) in cells:
            a0, a1, b0, b1 = ub[i], ub[i + 1], vb[j], vb[j + 1]
            P = fr.P
            if (i - 1, j) not in cells:
                mb.face([P(a0, b0, 0), P(a0, b1, 0), P(a0, b1, -d), P(a0, b0, -d)], rm, fr.u)
            if (i + 1, j) not in cells:
                mb.face([P(a1, b0, 0), P(a1, b1, 0), P(a1, b1, -d), P(a1, b0, -d)], rm, -fr.u)
            if (i, j - 1) not in cells:
                mb.face([P(a0, b0, 0), P(a1, b0, 0), P(a1, b0, -d), P(a0, b0, -d)], rm, fr.v)
            if (i, j + 1) not in cells:
                mb.face([P(a0, b1, 0), P(a1, b1, 0), P(a1, b1, -d), P(a0, b1, -d)], rm, -fr.v)
        if len(cells) == 1 and o.get("frame"):
            (i, j), = cells
            f, fm = o["frame"]
            window_pane(mb, fr, ub[i], ub[i + 1], vb[j], vb[j + 1], d, f, fm, o["pane"],
                        rail=o.get("rail"), upper_mat=o.get("upper"))
        else:
            rows = sorted(set(j for _, j in cells))
            for (i, j) in cells:
                m = o["pane"]
                if o.get("cell_mats"):
                    m = o["cell_mats"][rows.index(j)]
                mb.face([fr.P(ub[i], vb[j], -d), fr.P(ub[i + 1], vb[j], -d), fr.P(ub[i + 1], vb[j + 1], -d),
                         fr.P(ub[i], vb[j + 1], -d)], m, fr.n)


def pier_facade(mb, fr, width, t0, t1, piers, d_bay, rows_for_bay, pier_mat, tuck=0.06):
    """Vertical-pier facade: piers flush at d=0, bays recessed d_bay with a column of cells
    (window / spandrel / sill) that tucks behind the piers. Top/bottom must be capped by a ring
    (cornice/deck) that reaches deeper than d_bay."""
    bays = [(piers[i][1], piers[i + 1][0]) for i in range(len(piers) - 1)]
    P = fr.P
    for a, b in piers:
        mb.face([P(a, t0), P(b, t0), P(b, t1), P(a, t1)], pier_mat, fr.n)
    for bi, (s0, s1) in enumerate(bays):
        mb.face([P(s0, t0, 0), P(s0, t1, 0), P(s0, t1, -d_bay), P(s0, t0, -d_bay)], pier_mat, fr.u)
        mb.face([P(s1, t0, 0), P(s1, t1, 0), P(s1, t1, -d_bay), P(s1, t0, -d_bay)], pier_mat, -fr.u)
        for ta, tb, m in rows_for_bay(bi, s0, s1):
            a, b = s0 - tuck, s1 + tuck
            mb.face([P(a, ta, -d_bay), P(b, ta, -d_bay), P(b, tb, -d_bay), P(a, tb, -d_bay)], m, fr.n)
    return bays


def make_piers(width, corner_w, pier_w, n_bays):
    bay_w = (width - 2 * corner_w - (n_bays - 1) * pier_w) / n_bays
    piers = [(0.0, corner_w)]
    s = corner_w
    for i in range(n_bays):
        s += bay_w
        if i < n_bays - 1:
            piers.append((s, s + pier_w))
            s += pier_w
    piers.append((width - corner_w, width))
    return piers, bay_w


_GLOW_BAGS = {}


def glow_or_dark(rng, p=GLOW_FRACTION):
    """Stratified seeded pick: every run of 8 panes holds exactly round(8p) lit ones (shuffled),
    so each model lands on its target lit fraction instead of drifting with plain random()."""
    key = (id(rng), p)
    bag = _GLOW_BAGS.get(key)
    if not bag:
        lit = int(round(8 * p))
        bag = ["glow_window"] * lit + ["window_dark"] * (8 - lit)
        rng.shuffle(bag)
        _GLOW_BAGS[key] = bag
    return bag.pop()


# --------------------------------------------------------------------------------------------
# 1. Walkup
# --------------------------------------------------------------------------------------------

def build_walkup():
    mb = MB("kit_walkup")
    rng = random.Random(1940_01)
    BR, ST, CO, IR = "brick_walkup", "stone_trim", "cornice_green", "iron"
    cx, hx, hy = -0.35, 4.0, 5.35          # mass X -4.35..3.65, Y -5.35..5.35
    SH = 3.6                               # storey height, 5 storeys -> 18.0
    H = 18.0
    vb = [0.0, H]
    for k in range(5):
        vb += [k * SH + 1.0, k * SH + 2.9]
    front_bays = [-3.85, -1.3, 1.3, 3.85]  # Y centres
    WW = 1.1

    for fr, width, tag in face_frames(cx, 0.0, hx, hy):
        ops = []
        if tag == "+X":
            for k in range(5):
                for bi, y in enumerate(front_bays):
                    s = y + hy
                    t0, t1 = k * SH + 1.0, k * SH + 2.9
                    if k == 0 and bi == 3:
                        ops.append(dict(s0=s - WW / 2, s1=s + WW / 2, t0=t0, t1=t1, depth=0.25, pane=CO,
                                        frame=(0.08, ST), rail=0.72, upper=glow_or_dark(rng, 0.5), door=True))
                    else:
                        ops.append(dict(s0=s - WW / 2, s1=s + WW / 2, t0=t0, t1=t1, depth=0.22,
                                        pane=glow_or_dark(rng), frame=(0.07, ST), rail=0.5))
        elif tag == "-X":
            for k in range(5):
                for s in (2.2, 5.35, 8.5):
                    ops.append(dict(s0=s - 0.55, s1=s + 0.55, t0=k * SH + 1.0, t1=k * SH + 2.9, depth=0.2,
                                    pane=glow_or_dark(rng), back=True))
        else:  # side light-court windows towards the rear
            ss = (4.7, 6.5) if tag == "+Y" else (1.5, 3.3)
            for k in range(1, 5):
                for s in ss:
                    ops.append(dict(s0=s - 0.5, s1=s + 0.5, t0=k * SH + 1.0, t1=k * SH + 2.9, depth=0.2,
                                    pane=glow_or_dark(rng), side=True))
        grid_facade(mb, fr, width, vb, ops, BR)
        for o in ops:
            s0, s1, t0, t1 = o["s0"], o["s1"], o["t0"], o["t1"]
            if o.get("door"):
                mb.fbox(fr, s0 - 0.28, s1 + 0.28, t1, t1 + 0.38, 0, 0.22, ST, skip=("-n",))   # door hood
                mb.fbox(fr, s0 - 0.28, s0 - 0.08, 1.0, t1, 0, 0.12, ST, skip=("-n", "+v", "-v"))
                mb.fbox(fr, s1 + 0.08, s1 + 0.28, 1.0, t1, 0, 0.12, ST, skip=("-n", "+v", "-v"))
                continue
            if tag == "+X":
                mb.fbox(fr, s0 - 0.12, s1 + 0.12, t1, t1 + 0.26, 0, 0.09, ST, skip=("-n",))  # lintel
            if not o.get("side"):
                mb.fbox(fr, s0 - 0.08, s1 + 0.08, t0 - 0.1, t0, 0, 0.1, ST, skip=("-n",))    # sill

    # Pressed-metal cornice + parapet + roof deck (one swept profile)
    prof = [(-0.32, 18.0), (0.12, 18.0), (0.12, 18.2), (0.6, 18.32), (0.6, 18.62), (0.66, 18.68),
            (0.66, 18.8), (0.0, 18.8), (0.0, 19.3), (-0.3, 19.3), (-0.3, 18.6)]
    mats = [CO, CO, CO, CO, CO, CO, CO, BR, ST, BR]
    mb.ring(cx, 0.0, hx, hy, prof, mats, cap="cornice_green")
    front = face_frames(cx, 0.0, hx, hy)[0][0]
    for y in (-5.05, -2.6, 0.0, 2.6, 5.05):           # cornice brackets (two-step volutes)
        s = y + hy
        mb.fbox(front, s - 0.12, s + 0.12, 17.75, 18.3, 0, 0.55, CO, skip=("-n", "+v"))
        mb.fbox(front, s - 0.09, s + 0.09, 17.4, 17.75, 0, 0.3, CO, skip=("-n", "+v"))

    # Chimney + roof hatch
    mb.box((-3.55, 3.7, 18.55), (-2.75, 4.65, 20.4), BR, skip=("-z",))
    mb.box((-3.65, 3.6, 20.4), (-2.65, 4.75, 20.56), ST)
    mb.box((-1.2, -2.6, 18.55), (-0.2, -1.6, 19.05), CO, skip=("-z",))

    # Zig-zag fire escape on the +X facade (Y -2.45..2.45, X 3.65..4.8)
    sA, sB = -2.45 + hy, 2.45 + hy
    D = 1.15
    plat = [k * SH + 0.85 for k in range(1, 5)]
    for tp in plat:
        mb.fbox(front, sA, sB, tp - 0.08, tp, 0, D, IR, skip=("-n",))
        for s in (sA + 0.03, (sA + sB) / 2, sB - 0.03):
            mb.fbox(front, s - 0.03, s + 0.03, tp, tp + 0.97, D - 0.06, D, IR, skip=("+v", "-v"))
        for th in (tp + 0.92, tp + 0.46):
            mb.fbox(front, sA, sB, th, th + 0.05, D - 0.055, D - 0.005, IR, skip=("+u", "-u"))
        for s in (sA, sB - 0.06):
            mb.fbox(front, s, s + 0.06, tp + 0.92, tp + 0.97, 0, D - 0.06, IR, skip=("-n", "+n"))
        for s in (sA + 0.35, sB - 0.35):           # diagonal under-brackets
            mb.beam(front.P(s, tp - 0.9, 0.0), front.P(s, tp - 0.1, D - 0.1), 0.05, 0.06, IR, hint=front.n)
    for k in range(3):                              # stairs between platforms, alternating
        t_lo, t_hi = plat[k], plat[k + 1]
        if k % 2 == 0:
            s_lo, s_hi = sB - 0.35, sB - 3.35
        else:
            s_lo, s_hi = sA + 0.35, sA + 3.35
        for d in (0.52, D - 0.1):
            mb.beam(front.P(s_lo, t_lo, d), front.P(s_hi, t_hi, d), 0.04, 0.17, IR, hint=front.n)
        for i in range(1, 6):
            f = i / 6.0
            s = s_lo + (s_hi - s_lo) * f
            t = t_lo + (t_hi - t_lo) * f
            mb.fbox(front, s - 0.12, s + 0.12, t - 0.03, t + 0.01, 0.54, D - 0.12, IR, skip=("+n", "-n"))
    # Counterweighted drop ladder
    la, lb = sA + 0.55, sA + 1.0
    for s in (la, lb):
        mb.fbox(front, s - 0.025, s + 0.025, 2.2, plat[0] + 0.9, D - 0.2, D - 0.14, IR, skip=("+v", "-v"))
    for i in range(5):
        t = 2.5 + i * 0.45
        mb.fbox(front, la, lb, t - 0.02, t + 0.02, D - 0.2, D - 0.14, IR, skip=("+u", "-u"))
    # Roof gooseneck ladder from the top platform
    ga, gb = sB - 1.3, sB - 0.85
    for s in (ga, gb):
        mb.fbox(front, s - 0.025, s + 0.025, plat[3], 19.9, D - 0.2, D - 0.14, IR, skip=("-v",))
    for i in range(7):
        t = plat[3] + 0.5 + i * 0.55
        mb.fbox(front, ga, gb, t - 0.02, t + 0.02, D - 0.2, D - 0.14, IR, skip=("+u", "-u"))

    # Brownstone stoop to the door bay (Y 3.85), steps descending towards -Y
    s_l = 3.25 + hy
    mb.fbox(front, s_l, 5.2 + hy, 0.0, 1.0, 0.0, 1.3, ST, skip=("-n", "-v"))
    n_st, rise, run = 6, 1.0 / 7.0, 0.3
    poly = [(s_l, 0.0), (s_l - run * n_st, 0.0)]
    for i in range(n_st, 0, -1):
        t = 1.0 - i * rise
        s_outer = s_l - run * i
        poly += [(s_outer, t), (s_outer + run, t)]
    # poly edges: 0 = bottom (hidden), last = closing edge against the landing (hidden)
    mb.fprism(front, poly, 0.0, 1.3, ST, skip_edges=(0, len(poly) - 1), cap_front=True, cap_back=False)
    s_bot = s_l - run * n_st
    mb.beam(front.P(s_bot + 0.1, 1.0 - rise * n_st + 0.9, 1.22), front.P(s_l, 1.95, 1.22), 0.05, 0.06, IR)
    mb.fbox(front, s_l, 5.15 + hy, 1.9, 1.95, 1.19, 1.25, IR, skip=("+u", "-u"))
    for s in (s_bot + 0.1, s_l, 5.15 + hy - 0.05):
        tb = 1.0 if s >= s_l else 1.0 - rise * n_st
        mb.fbox(front, s - 0.03, s + 0.03, tb, 1.97 if s >= s_l else tb + 0.95, 1.19, 1.25, IR, skip=("-v",))
    return mb


# --------------------------------------------------------------------------------------------
# 2. Apartment block
# --------------------------------------------------------------------------------------------

def quoin(mb, sx, sy, H, z0, z1, a, b, p, mat):
    """L-shaped protruding corner block at corner (sx*H, sy*H)."""
    # Build in the first quadrant then mirror via signs.
    pts = [(H + p, H + p), (H + p, H - a), (H, H - a), (H, H), (H - b, H), (H - b, H + p)]
    pts = [(x * sx, y * sy) for x, y in pts]
    mb.fprism(WORLD, pts, z0, z1, mat, skip_edges=(2, 3), cap_front=True, cap_back=True)


def build_apartment():
    mb = MB("kit_apartment")
    rng = random.Random(1931_12)
    BR, LS, TR = "brick_apartment", "limestone_base", "roof_tar"
    HS = 6.6                    # shaft pier plane half-size
    HB = 6.75                   # limestone base half-size
    piers, bay_w = make_piers(2 * HS, 1.2, 0.6, 5)
    bay_c = [(piers[i][1] + piers[i + 1][0]) / 2 for i in range(5)]

    # --- limestone base (2 storeys) ---
    vb = [0.0, 1.0, 3.7, 4.9, 6.9, 7.6]
    for fr, width, tag in face_frames(0, 0, HB, HB):
        ops = []
        for bi, c in enumerate(bay_c):
            s = c + (HB - HS)
            if tag == "+X" and bi == 2:
                ops.append(dict(s0=s - 0.7, s1=s + 0.7, t0=0.0, t1=3.7, depth=0.4, pane="glow_window",
                                cell_mats=[TR, "glow_window"]))
            else:
                ops.append(dict(s0=s - 0.7, s1=s + 0.7, t0=1.0, t1=3.7, depth=0.3, pane=glow_or_dark(rng)))
            ops.append(dict(s0=s - 0.7, s1=s + 0.7, t0=4.9, t1=6.9, depth=0.25, pane=glow_or_dark(rng)))
        grid_facade(mb, fr, width, vb, ops, LS)
        if tag == "+X":   # shallow entrance hood
            s = bay_c[2] + (HB - HS)
            mb.fbox(fr, s - 1.1, s + 1.1, 3.85, 4.1, 0, 0.24, "roof_tar", skip=("-n",))
    # belt course base -> shaft (reaches behind the bay recess)
    mb.ring(0, 0, HS, HS, [(0.0, 7.6), (0.3, 7.6), (0.3, 7.95), (0.22, 8.05), (-0.45, 8.05)], LS)

    # --- brick shaft, 9 storeys with vertical piers ---
    T0, SH, NS = 8.05, 3.0, 9
    T1 = T0 + SH * NS

    def rows(bi, s0, s1):
        out = [(T0, T0 + 0.75, BR)]
        for k in range(NS):
            b = T0 + k * SH
            top = T1 if k == NS - 1 else b + SH + 0.75
            out += [(b + 0.75, b + 0.87, LS), (b + 0.87, b + 2.67, glow_or_dark(rng)), (b + 2.67, top, BR)]
        return out

    for fr, width, tag in face_frames(0, 0, HS, HS):
        pier_facade(mb, fr, width, T0, T1, piers, 0.3, rows, BR)
    # corner quoins (alternating long/short)
    k = 0
    z = T0 + 0.35
    while z + 0.7 <= T1 - 0.2:
        a, b = (1.0, 0.6) if k % 2 == 0 else (0.6, 1.0)
        for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
            aa, bb = (a, b) if sx * sy > 0 else (b, a)
            quoin(mb, sx, sy, HS, z, z + 0.7, aa, bb, 0.08, LS)
        z += 1.6
        k += 1
    # cornice + parapet
    mb.ring(0, 0, HS, HS, [(-0.45, T1), (0.1, T1), (0.1, T1 + 0.25), (0.36, T1 + 0.4), (0.36, T1 + 0.7),
                           (0.0, T1 + 0.7), (0.0, T1 + 1.25), (-0.3, T1 + 1.25), (-0.3, T1 + 0.85)],
            [LS, LS, LS, LS, LS, BR, LS, BR])
    deck_z = T1 + 0.85
    # --- setback top storey ---
    HT = 4.8
    mb.deck(0, 0, HS - 0.3, HS - 0.3, HT - 0.3, HT - 0.3, deck_z, TR)
    top0, top1 = deck_z, deck_z + 3.0
    vbt = [top0 - 0.05, top0 + 0.9, top0 + 2.6, top1]
    for fr, width, tag in face_frames(0, 0, HT, HT):
        ops = [dict(s0=s - 0.7, s1=s + 0.7, t0=top0 + 0.9, t1=top0 + 2.6, depth=0.2, pane=glow_or_dark(rng, 0.35))
               for s in (2.0, 4.8, 7.6)]
        grid_facade(mb, fr, width, vbt, ops, BR)
    mb.ring(0, 0, HT, HT, [(-0.3, top1), (0.1, top1), (0.1, top1 + 0.38), (-0.25, top1 + 0.38),
                           (-0.25, top1 + 0.05)], [LS, LS, LS, BR], cap=TR)
    # rooftop stair/elevator bulkhead
    rz = top1 + 0.05
    mb.box((-1.6, 0.4, rz - 0.05), (1.3, 3.8, 39.82), BR, skip=("-z",))
    mb.box((-1.72, 0.28, 39.82), (1.42, 3.92, 40.0), LS)
    return mb


# --------------------------------------------------------------------------------------------
# Art Deco helpers
# --------------------------------------------------------------------------------------------

def deco_rows(rng, t0, n, sh, win_h, top_sp):
    def rows(bi, s0, s1):
        out = []
        t = t0
        for k in range(n):
            out.append((t, t + sh - win_h, "spandrel"))
            out.append((t + sh - win_h, t + sh, glow_or_dark(rng)))
            t += sh
        out.append((t, t + top_sp, "spandrel"))
        return out
    return rows


def deco_shaft(mb, rng, half, t0, n_st, n_bays, corner_w, pier_w, d_bay, mat, minor=True,
               sh=3.6, win_h=2.3, top_sp=1.0):
    t1 = t0 + n_st * sh + top_sp
    piers, bay_w = make_piers(2 * half, corner_w, pier_w, n_bays)
    for fr, width, tag in face_frames(0, 0, half, half):
        bays = pier_facade(mb, fr, width, t0, t1, piers, d_bay, deco_rows(rng, t0, n_st, sh, win_h, top_sp), mat)
        if minor:
            for s0, s1 in bays:
                c = (s0 + s1) / 2
                mb.fbox(fr, c - 0.11, c + 0.11, t0, t1, -d_bay, -d_bay + 0.22, mat, skip=("-n", "+v", "-v"))
    return t1


def deco_parapet(mb, half, t1, mat, deck_inner, deck_mat="spandrel", pylons=None):
    prof = [(-0.75, t1), (0.0, t1), (0.0, t1 + 1.15), (0.08, t1 + 1.15), (0.08, t1 + 1.45),
            (-0.45, t1 + 1.45), (-0.45, t1 + 0.9)]
    mb.ring(0, 0, half, half, prof, mat)
    deck_z = t1 + 0.9
    mb.deck(0, 0, half - 0.45, half - 0.45, deck_inner, deck_inner, deck_z, deck_mat)
    if pylons:   # stepped corner pylons on top of the corner piers
        w = pylons
        for sx in (1, -1):
            for sy in (1, -1):
                x0, x1 = sorted((sx * half, sx * (half - w)))
                y0, y1 = sorted((sy * half, sy * (half - w)))
                mb.box((x0, y0, t1 + 1.4), (x1, y1, t1 + 2.9), mat, skip=("-z",))
                xi0, xi1 = sorted((sx * (half - 0.2), sx * (half - w + 0.2)))
                yi0, yi1 = sorted((sy * (half - 0.2), sy * (half - w + 0.2)))
                mb.box((xi0, yi0, t1 + 2.9), (xi1, yi1, t1 + 3.7), mat, skip=("-z",))
    return deck_z


def deco_base(mb, rng, half, h, n_open, mat, front_doors, door_mat="bronze"):
    vb = [0.0, 0.9, h - 1.4, h]
    width = 2 * half
    pitch = width / n_open
    for fr, w, tag in face_frames(0, 0, half, half):
        ops = []
        for i in range(n_open):
            c = pitch * (i + 0.5)
            door = tag == "+X" and i in front_doors
            if door:
                ops.append(dict(s0=c - 1.25, s1=c + 1.25, t0=0.0, t1=h - 1.4, depth=0.55, pane="glow_window",
                                cell_mats=[door_mat, "glow_window"]))
            else:
                ops.append(dict(s0=c - 1.25, s1=c + 1.25, t0=0.9, t1=h - 1.4, depth=0.45,
                                pane=glow_or_dark(rng, 0.4)))
        grid_facade(mb, fr, w, vb, ops, mat)
    mb.ring(0, 0, half, half, [(-0.1, h), (0.08, h), (0.08, h + 0.5), (-0.75, h + 0.5)], mat)
    return h + 0.5


# --------------------------------------------------------------------------------------------
# 3. Art Deco tower (3 setbacks, bronze crown fins, ziggurat cap)
# --------------------------------------------------------------------------------------------

def build_deco_tower():
    mb = MB("kit_deco_tower")
    rng = random.Random(1929_10)
    LS = "limestone_deco"
    t = deco_base(mb, rng, 9.0, 7.2, 3, LS, front_doors=(1,))
    t1 = deco_shaft(mb, rng, 9.0, t, 12, 6, 1.4, 0.7, 0.5, LS)
    deck = deco_parapet(mb, 9.0, t1, LS, deck_inner=7.0 - 0.6, pylons=1.4)
    t2 = deco_shaft(mb, rng, 7.0, deck, 4, 5, 1.2, 0.6, 0.5, LS)
    deck = deco_parapet(mb, 7.0, t2, LS, deck_inner=5.0 - 0.6, pylons=1.2)
    t3 = deco_shaft(mb, rng, 5.0, deck, 3, 4, 1.0, 0.55, 0.45, LS)
    deck = deco_parapet(mb, 5.0, t3, LS, deck_inner=3.5 - 0.5)
    # crown tier: limestone block with lit slits between bronze fins
    zc = deck
    HC = 3.5
    vb = [zc, zc + 0.8, zc + 3.6, zc + 4.3]
    fin_s = [1.0, 2.25, 3.5, 4.75, 6.0]
    fin_extra = [0.4, 0.9, 1.5, 0.9, 0.4]
    for fr, width, tag in face_frames(0, 0, HC, HC):
        ops = []
        for i in range(4):
            c = (fin_s[i] + fin_s[i + 1]) / 2
            ops.append(dict(s0=c - 0.3, s1=c + 0.3, t0=zc + 0.8, t1=zc + 3.6, depth=0.3,
                            pane=glow_or_dark(rng, 0.5)))
        grid_facade(mb, fr, width, vb, ops, LS)
        for s, ex in zip(fin_s, fin_extra):
            mb.fbox(fr, s - 0.12, s + 0.12, zc, zc + 4.3 + ex, 0.0, 0.6, "bronze", skip=("-v",))
    zt = zc + 4.3
    zig = [(-0.6, zt), (0.15, zt), (0.15, zt + 0.3), (-0.7, zt + 0.3), (-0.7, zt + 1.3), (-1.5, zt + 1.3),
           (-1.5, zt + 2.2), (-2.3, zt + 2.2), (-2.3, zt + 2.95)]
    mb.ring(0, 0, HC, HC, zig, [LS, LS, "bronze", LS, "bronze", LS, "bronze", LS], cap="bronze")
    ztop = zt + 2.95
    mb.lathe(0, 0, [(0.35, ztop - 0.05), (0.35, ztop + 0.25), (0.0, 90.0)], 4, "bronze", phase=math.pi / 4)
    return mb


# --------------------------------------------------------------------------------------------
# 4. Art Deco spire (stepped arched sunburst crown + needle)
# --------------------------------------------------------------------------------------------

def arch_tier(mb, rng, R, z0, rect_h, thick, N, next_half, panel_mat, recess=0.16, stretch=1.35):
    """One crown stage: four tall elliptical-arched gable panels with a recessed sunburst of
    glowing triangles, panel thickness, and a deck at the spring line."""
    spring = z0 + rect_h
    r_c, r_b = 0.84 * R, 0.42 * R
    for fr, width, tag in face_frames(0, 0, R, R):
        def at(rad, ang):
            return (R + rad * math.cos(ang), spring + stretch * rad * math.sin(ang))
        A = [at(R, math.pi * j / N) for j in range(N + 1)]
        C = [at(r_c, math.pi * j / N) for j in range(N + 1)]
        B = [at(r_b, math.pi * (i + 0.5) / N) for i in range(N)]
        O = (R, spring)
        F = lambda p, d=0.0: fr.P(p[0], p[1], d)  # noqa: E731
        n = fr.n
        mb.face([F((0.0, z0)), F((2 * R, z0)), F(A[0]), F(C[0]), F(O), F(C[N]), F(A[N])], panel_mat, n)
        for j in range(N):
            mb.face([F(C[j]), F(A[j]), F(A[j + 1]), F(C[j + 1])], panel_mat, n)
        for i in range(N):   # recessed glowing sunburst triangles
            tri = [B[i], C[i], C[i + 1]]
            mb.face([F(p, -recess) for p in tri], "glow_crown", n)
            cen = Vector((sum(p[0] for p in tri) / 3, sum(p[1] for p in tri) / 3))
            for e in range(3):
                p, q = tri[e], tri[(e + 1) % 3]
                mid = Vector(((p[0] + q[0]) / 2, (p[1] + q[1]) / 2))
                inward = cen - mid
                mb.face([F(p), F(q), F(q, -recess), F(p, -recess)], panel_mat,
                        fr.u * inward.x + fr.v * inward.y)
        for i in range(1, N):
            mb.face([F(B[i - 1]), F(C[i]), F(B[i])], panel_mat, n)
            mb.face([F(O), F(B[i - 1]), F(B[i])], panel_mat, n)
        mb.face([F(O), F(C[0]), F(B[0])], panel_mat, n)
        mb.face([F(O), F(B[N - 1]), F(C[N])], panel_mat, n)
        # arch thickness: rim strip + inner face
        for j in range(N):
            am = math.pi * (j + 0.5) / N
            mb.face([F(A[j]), F(A[j + 1]), F(A[j + 1], -thick), F(A[j], -thick)], panel_mat,
                    fr.u * math.cos(am) * stretch + fr.v * math.sin(am))
        mb.face([F(a, -thick) for a in A], panel_mat, -n)
    # deck at the spring line inside the arches
    if next_half is None:
        mb.face([(R, -R, spring), (R, R, spring), (-R, R, spring), (-R, -R, spring)], "spandrel", Z)
    else:
        mb.deck(0, 0, R, R, next_half, next_half, spring, "spandrel")
    return spring


def build_deco_spire():
    mb = MB("kit_deco_spire")
    rng = random.Random(1930_05)
    LS, STL = "limestone_deco", "steel_crown"
    t = deco_base(mb, rng, 10.0, 8.0, 4, LS, front_doors=(1, 2), door_mat=STL)
    t1 = deco_shaft(mb, rng, 10.0, t, 11, 6, 1.6, 0.7, 0.5, LS)
    deck = deco_parapet(mb, 10.0, t1, LS, deck_inner=7.75 - 0.6, pylons=1.6)
    t2 = deco_shaft(mb, rng, 7.75, deck, 3, 5, 1.3, 0.6, 0.5, LS)
    deck = deco_parapet(mb, 7.75, t2, LS, deck_inner=5.5 - 0.6, pylons=1.3)
    # slender upper shaft
    t3 = deco_shaft(mb, rng, 5.5, deck, 15, 4, 1.2, 0.6, 0.45, LS, sh=3.5, win_h=2.25)
    # steel corner gargoyle beams at the base of the slender shaft
    for sx in (1, -1):
        for sy in (1, -1):
            p0 = Vector((sx * 5.0, sy * 5.0, deck + 1.0))
            p1 = Vector((sx * 6.7, sy * 6.7, deck + 0.75))
            mb.beam(p0, p1, 0.42, 0.55, STL, caps=True)
    # shaft top band; deck reaches under the first crown tier
    tiers = [5.0, 3.9, 2.8]
    thick = 0.4
    mb.ring(0, 0, 5.5, 5.5, [(-0.6, t3), (0.12, t3), (0.12, t3 + 0.55), (-0.5, t3 + 0.55)], [LS, STL, STL])
    z = t3 + 0.55
    mb.deck(0, 0, 5.0, 5.0, tiers[0] - thick - 0.05, tiers[0] - thick - 0.05, z, "spandrel")
    rect_h = 4.2
    for k, R in enumerate(tiers):
        nxt = tiers[k + 1] - thick - 0.05 if k + 1 < len(tiers) else None
        spring = arch_tier(mb, rng, R, z, rect_h, thick, 7, nxt, STL)
        z = spring
    # octagonal lantern + needle spire
    mb.lathe(0, 0, [(1.3, z - 0.05), (1.3, z + 3.6), (1.45, z + 3.6), (1.45, z + 3.9), (0.7, z + 3.9),
                    (0.7, z + 5.4), (0.0, 150.0)], 8, STL, phase=math.pi / 8)
    return mb


# --------------------------------------------------------------------------------------------
# 5. Low-rise far LOD
# --------------------------------------------------------------------------------------------

def build_lowrise():
    mb = MB("kit_lowrise")
    rng = random.Random(1945_08)
    BR, TR = "brick_lowrise", "stone_trim"
    H = 5.75
    D = 0.22
    bands = [(2.6 + 3.8 * k, 2.6 + 3.8 * k + 1.45) for k in range(7)]
    zprev = 0.0
    for z0, z1 in bands:
        mb.ring(0, 0, H, H, [(0.0, zprev), (0.0, z0), (-D, z0)], [BR, TR])
        mb.ring(0, 0, H, H, [(-D, z1), (0.0, z1)], BR)
        for fr, width, tag in face_frames(0, 0, H - D, H - D):
            cut = width * (0.3 + 0.4 * rng.random())
            for a, b in ((0.0, cut), (cut, width)):
                m = glow_or_dark(rng, 0.3)
                mb.face([fr.P(a, z0 - 0.05), fr.P(b, z0 - 0.05), fr.P(b, z1 + 0.05), fr.P(a, z1 + 0.05)], m, fr.n)
        zprev = z1
    mb.ring(0, 0, H, H, [(0.0, zprev), (0.0, 28.6), (0.3, 28.75), (0.3, 29.4), (0.0, 29.4),
                         (0.0, 30.0), (-0.3, 30.0), (-0.3, 29.6)], [BR, TR, TR, TR, BR, TR, BR], cap="roof_tar")
    return mb


# --------------------------------------------------------------------------------------------
# 6. Water tower
# --------------------------------------------------------------------------------------------

def build_water_tower():
    mb = MB("kit_water_tower")
    CE, CR, SD = "cedar", "cedar_roof", "steel_dark"
    n = 24
    zb, zt = 2.3, 5.5
    mb.lathe(0, 0, [(1.5, zb), (1.5, zt)], n, CE, cap_bottom=CE)
    for zh in (2.75, 3.95, 5.1):
        mb.lathe(0, 0, [(1.535, zh - 0.05), (1.535, zh + 0.05)], n, SD)
    mb.lathe(0, 0, [(1.5, zt - 0.02), (1.7, zt - 0.02), (1.7, zt + 0.1), (0.0, zt + 1.05)], n, [CR, CR, CR])
    mb.lathe(0, 0, [(0.07, zt + 1.0), (0.07, zt + 1.2), (0.14, zt + 1.3), (0.0, zt + 1.5)], 6, SD)
    # steel stand
    legs = [(sx * 1.05, sy * 1.05) for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    tops = [(x * 0.93, y * 0.93) for x, y in legs]
    for (x, y), (xt, yt) in zip(legs, tops):
        mb.beam((x, y, 0.0), (xt, yt, 2.2), 0.14, 0.14, SD, hint=Vector((1, 0, 0)))
    for i in range(4):
        (x0, y0), (x1, y1) = legs[i], legs[(i + 1) % 4]
        (u0, v0), (u1, v1) = tops[i], tops[(i + 1) % 4]
        mb.beam((x0, y0, 0.25), (u1, v1, 2.0), 0.05, 0.05, SD)
        mb.beam((x1, y1, 0.25), (u0, v0, 2.0), 0.05, 0.05, SD)
        mb.beam(((x0 + u0) / 2, (y0 + v0) / 2, 1.1), ((x1 + u1) / 2, (y1 + v1) / 2, 1.1), 0.06, 0.06, SD)
    for y in (-0.95, 0.95):
        mb.box((-1.35, y - 0.08, 2.2), (1.35, y + 0.08, zb), SD)
    for x in (-0.95, 0.95):
        mb.box((x - 0.08, -1.25, 2.2), (x + 0.08, 1.25, zb), SD, skip=("-z",))
    # ladder up the +X side
    lx = 1.66
    for y in (-0.22, 0.22):
        mb.beam((lx, y, 0.0), (lx, y, zt - 0.08), 0.05, 0.05, SD, hint=Vector((1, 0, 0)))
    for i in range(10):
        z = 0.35 + i * 0.52
        mb.beam((lx, -0.22, z), (lx, 0.22, z), 0.04, 0.04, SD)
    return mb


# --------------------------------------------------------------------------------------------
# 7. Coastal pine
# --------------------------------------------------------------------------------------------

def build_pine():
    mb = MB("kit_pine")
    rng = random.Random(1940_07)
    NE, SHd, BK = "pine_needles", "pine_shadow", "pine_bark"
    mb.lathe(0, 0, [(0.24, 0.0), (0.09, 9.4)], 6, BK)
    tiers = 10
    P = 8
    for k in range(tiers):
        f = k / (tiers - 1)
        rim_z = 1.7 + f * 7.6
        rad = 3.0 * (1 - f) ** 0.85 + 0.45
        apex_z = rim_z + (1.35 - 0.35 * f) if k < tiers - 1 else 10.5
        phase = rng.random() * math.pi
        cxo, cyo = (rng.random() - 0.5) * 0.12, (rng.random() - 0.5) * 0.12
        rim, mid = [], []
        for i in range(2 * P):
            a = phase + math.pi * i / P + (rng.random() - 0.5) * 0.12
            if i % 2 == 0:
                r = rad * (0.88 + rng.random() * 0.24)
                z = rim_z - 0.32 * rad / 3.0 - rng.random() * 0.15      # drooping branch tips
            else:
                r = rad * 0.6
                z = rim_z + 0.05
            rim.append(Vector((cxo + r * math.cos(a), cyo + r * math.sin(a), z)))
            mr = r * 0.48
            mz = apex_z + (z - apex_z) * 0.5 + 0.1
            mid.append(Vector((cxo + mr * math.cos(a), cyo + mr * math.sin(a), mz)))
        apex = Vector((cxo * 0.5, cyo * 0.5, apex_z))
        under = Vector((cxo, cyo, rim_z + 0.28))
        top_m = NE if k % 2 == 0 else SHd
        for i in range(2 * P):
            j = (i + 1) % (2 * P)
            out = (rim[i] + rim[j]) * 0.5
            radial = Vector((out.x, out.y, 0)).normalized()
            mb.face([apex, mid[i], mid[j]], top_m, radial * 0.4 + Z)
            mb.face([mid[i], rim[i], rim[j], mid[j]], NE, radial * 0.7 + Z)
            mb.face([under, rim[j], rim[i]], SHd, -Z)
    return mb


# --------------------------------------------------------------------------------------------
# Build / export / validate
# --------------------------------------------------------------------------------------------

BUDGETS = {
    "kit_walkup": 2800, "kit_apartment": 3800, "kit_deco_tower": 5500, "kit_deco_spire": 7000,
    "kit_lowrise": 400, "kit_water_tower": 900, "kit_pine": 900,
}
BUILDERS = [build_walkup, build_apartment, build_deco_tower, build_deco_spire, build_lowrise,
            build_water_tower, build_pine]


def to_object(mb):
    me = bpy.data.meshes.new(mb.name)
    me.from_pydata([Vector(v) for v in mb.verts], [], mb.faces)
    for name in mb.mats:
        me.materials.append(make_material(name))
    me.polygons.foreach_set("material_index", mb.fmat)
    me.validate(clean_customdata=False)
    me.update()
    try:
        me.shade_flat()
    except Exception:
        me.polygons.foreach_set("use_smooth", [False] * len(me.polygons))
    obj = bpy.data.objects.new(mb.name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def export(obj, path):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_draco_mesh_compression_enable=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_animations=False)


def validate(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    tris = 0
    mats = set()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    meshes = 0
    for ob in bpy.context.scene.objects:
        if ob.type != "MESH":
            continue
        meshes += 1
        me = ob.data
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        mats |= {m.name for m in me.materials if m}
        for v in me.vertices:
            w = ob.matrix_world @ v.co
            g = Vector((w.x, w.z, -w.y))      # glTF axes
            mn = Vector(map(min, mn, g))
            mx = Vector(map(max, mx, g))
    return meshes, tris, sorted(mats), mn, mx


def main():
    results = []
    for builder in BUILDERS:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        mb = builder()
        t = mb.tris()
        assert len(mb.mats) <= 6, (mb.name, mb.mats)
        if t > BUDGETS[mb.name]:
            raise SystemExit(f"[hopper-kit] OVER BUDGET {mb.name}: {t} > {BUDGETS[mb.name]}")
        obj = to_object(mb)
        path = os.path.join(OUT_DIR, mb.name + ".glb")
        export(obj, path)
        results.append((mb.name, t, path))
        print(f"[hopper-kit] built {mb.name}: {t} tris, {len(mb.mats)} mats")
    print("\n[hopper-kit] ===== validation (re-import, glTF axes: X, Y-up, Z) =====")
    for name, t, path in results:
        meshes, tris, mats, mn, mx = validate(path)
        kb = os.path.getsize(path) / 1024.0
        size = mx - mn
        print(f"[hopper-kit] {name}.glb  {kb:.1f} KB  meshes={meshes}  tris={tris} (budget {BUDGETS[name]})")
        print(f"             mats={mats}")
        print(f"             bounds min=({mn.x:.2f},{mn.y:.2f},{mn.z:.2f}) max=({mx.x:.2f},{mx.y:.2f},{mx.z:.2f})"
              f" size=({size.x:.2f},{size.y:.2f},{size.z:.2f})")


main()
