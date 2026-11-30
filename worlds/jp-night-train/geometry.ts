/**
 * The train's geometry, built once a session in small pieces (a breath between bays) and shared by every mount:
 * each mount wraps the same typed arrays in its own BufferGeometry, so it uploads and disposes its own GPU copy.
 *
 * Everything is merged by material: one draw for all the mahogany, one for all the velvet, and so on. Each vertex
 * carries `pat`, the part's own coordinates before it was placed, so the velvet's buttons and the drapes' folds lie
 * the same on every bench and window.
 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  BAY, BAYS, BELLOWS, BENCH, BODY, CAR_LEN, CAR_PITCH, DOOR, END_T, END_Z, GANGWAY, GROUND_Y, LAMP, PLATFORM,
  TABLE, WINDOW, bayCentre,
} from './layout';
import { LIGHTS, type MatName } from './shaders';

export type PartName = MatName | 'glass' | 'shadeWarm' | 'lanternWarm';
export interface PartData { position: Float32Array; normal: Float32Array; pat: Float32Array; index: Uint32Array }
export type TrainParts = Partial<Record<PartName, PartData>>;
export interface TrainKit {
  /** One complete saloon car in car-local coordinates (z in [-CAR_LEN/2 - END_T, +CAR_LEN/2 + END_T]). */
  car: TrainParts;
  /** Rear observation platform (+z), in rear-car (+1) local coordinates. */
  rearPlatform: TrainParts;
  /** Front observation platform (-z), in front-car (-1) local coordinates. */
  frontPlatform: TrainParts;
  /** One articulated gangway bellows + bridge floor + lamp, in gangway-local coordinates (centered at z = 0). */
  gangway: TrainParts;
}
export interface PostParts { iron: PartData; glass: PartData }

class Bucket {
  pos: number[] = [];
  nrm: number[] = [];
  pat: number[] = [];
  idx: number[] = [];
}

const v = new THREE.Vector3();
const nv = new THREE.Vector3();
const nm = new THREE.Matrix3();

class Builder {
  readonly buckets = new Map<PartName, Bucket>();

  /** add a geometry placed by m; `local` keeps its own coordinates as the pattern's (else the placed ones) */
  add(name: PartName, geo: THREE.BufferGeometry, m: THREE.Matrix4, local = false): void {
    let b = this.buckets.get(name);
    if (!b) this.buckets.set(name, (b = new Bucket()));
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const P = geo.attributes.position as THREE.BufferAttribute;
    const N = geo.attributes.normal as THREE.BufferAttribute;
    nm.getNormalMatrix(m);
    const flip = m.determinant() < 0;
    const base = b.pos.length / 3;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i);
      if (local) b.pat.push(v.x, v.y, v.z);
      v.applyMatrix4(m);
      b.pos.push(v.x, v.y, v.z);
      if (!local) b.pat.push(v.x, v.y, v.z);
      nv.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      b.nrm.push(nv.x, nv.y, nv.z);
    }
    if (geo.index) {
      for (let i = 0; i < geo.index.count; i += 3) {
        const i0 = base + geo.index.getX(i);
        const i1 = base + geo.index.getX(i + 1);
        const i2 = base + geo.index.getX(i + 2);
        if (flip) b.idx.push(i0, i2, i1);
        else b.idx.push(i0, i1, i2);
      }
    } else {
      for (let i = 0; i < P.count; i += 3) {
        if (flip) b.idx.push(base + i, base + i + 2, base + i + 1);
        else b.idx.push(base + i, base + i + 1, base + i + 2);
      }
    }
  }

  /** this builder's buckets repeated at each z offset, plus another builder's as they are */
  finish(offsets: readonly number[], shared?: Builder): TrainParts {
    const out: TrainParts = {};
    const names = new Set<PartName>([...this.buckets.keys(), ...(shared?.buckets.keys() ?? [])]);
    for (const name of names) {
      const copies: [Bucket, number][] = [];
      const own = this.buckets.get(name);
      if (own) for (const dz of offsets) copies.push([own, dz]);
      const sh = shared?.buckets.get(name);
      if (sh) copies.push([sh, 0]);
      let verts = 0, inds = 0;
      for (const [b] of copies) { verts += b.pos.length / 3; inds += b.idx.length; }
      const position = new Float32Array(verts * 3), normal = new Float32Array(verts * 3), pat = new Float32Array(verts * 3);
      const index = new Uint32Array(inds);
      let vo = 0, io = 0;
      for (const [b, dz] of copies) {
        const n = b.pos.length / 3;
        for (let i = 0; i < n; i++) {
          position[(vo + i) * 3] = b.pos[i * 3];
          position[(vo + i) * 3 + 1] = b.pos[i * 3 + 1];
          position[(vo + i) * 3 + 2] = b.pos[i * 3 + 2] + dz;
        }
        // (the pattern coordinates are the same in every copy: only the velvet, linen and drapes read them)
        pat.set(b.pat, vo * 3);
        normal.set(b.nrm, vo * 3);
        for (let i = 0; i < b.idx.length; i++) index[io + i] = b.idx[i] + vo;
        vo += n;
        io += b.idx.length;
      }
      out[name] = { position, normal, pat, index };
    }
    return out;
  }
}

// ---------------------------------------------------------------- small helpers
const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}
const box = (w: number, h: number, d: number) => cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const rbox = (w: number, h: number, d: number, r: number, seg = 1) => cached(`r${w},${h},${d},${r},${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, r));
const cyl = (rt: number, rb: number, h: number, seg = 10, open = false) => cached(`c${rt},${rb},${h},${seg},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open));

function roundRect(path: THREE.Path, cx: number, cy: number, w: number, h: number, r: number): void {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  path.moveTo(x0 + r, y0);
  path.lineTo(x1 - r, y0);
  path.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x1, y1 - r);
  path.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  path.lineTo(x0 + r, y1);
  path.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x0, y0 + r);
  path.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
}

/** a 2D profile (x, y) swept along z from z0 to z1, its normals smoothed along the profile */
function sweep(profile: [number, number][], z0: number, z1: number): THREE.BufferGeometry {
  const n = profile.length;
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const segN = (i: number) => {
    const [ax, ay] = profile[i], [bx, by] = profile[i + 1];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    return [-(by - ay) / l, (bx - ax) / l];
  };
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? segN(i - 1) : null, b = i < n - 1 ? segN(i) : null;
    let nx = (a?.[0] ?? 0) + (b?.[0] ?? 0), ny = (a?.[1] ?? 0) + (b?.[1] ?? 0);
    const l = Math.hypot(nx, ny) || 1;
    nx /= l; ny /= l;
    for (const z of [z0, z1]) { pos.push(profile[i][0], profile[i][1], z); nrm.push(nx, ny, 0); }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    // Matches segN = (-dy, +dx, 0) with CCW front-face winding for FrontSide culling.
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/** the cove from the cornice up to the clerestory's foot (one side; x > 0) */
function cove(xa: number, ya: number, xb: number, yb: number, steps = 12): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * (Math.PI / 2);
    out.push([xb + (xa - xb) * Math.cos(t), ya + (yb - ya) * Math.sin(t)]);
  }
  return out;
}
const mirrorProfile = (half: [number, number][]) => [...half, ...half.slice().reverse().map(([x, y]) => [-x, y] as [number, number])];

/** the car body's outer section (right half, bottom to top), shared by the end walls; roof skin sits 6 mm proud */
const EAVE = 2.62;
const ROOF_OUT: [number, number][] = [
  ...cove(BODY.outerW, EAVE, BODY.clereX + 0.1, BODY.clereFoot + BODY.roofT),
  [BODY.clereX + 0.1, BODY.ceiling + BODY.roofT],
];
const ROOF_SKIN: [number, number][] = [
  ...cove(BODY.outerW + 0.006, EAVE, BODY.clereX + 0.106, BODY.clereFoot + BODY.roofT + 0.006),
  [BODY.clereX + 0.106, BODY.ceiling + BODY.roofT + 0.006],
];

// ---------------------------------------------------------------- one car (car-local z)
async function buildCar(pause: () => Promise<void>): Promise<Builder> {
  const B = new Builder();
  const I = new THREE.Matrix4();
  const half = CAR_LEN / 2;
  const winH = WINDOW.head - WINDOW.sill;
  const winMid = (WINDOW.sill + WINDOW.head) / 2;
  const wallT = BODY.outerW - BODY.halfW;

  // the floor of this car (from outer face of front end wall to outer face of rear end wall)
  B.add('floor', new THREE.PlaneGeometry(BODY.outerW * 2, CAR_LEN + 2 * END_T).rotateX(-Math.PI / 2), I);

  // the side walls, their windows cut through (stop cleanly at ±half so end walls own ±[half, half + END_T] with no Z-fighting)
  const wall = new THREE.Shape();
  wall.moveTo(-half, -0.35);
  wall.lineTo(half, -0.35);
  wall.lineTo(half, EAVE);
  wall.lineTo(-half, EAVE);
  wall.closePath();
  for (let k = 0; k < BAYS; k++) {
    const hole = new THREE.Path();
    roundRect(hole, bayCentre(k), winMid, WINDOW.w, winH, WINDOW.r);
    wall.holes.push(hole);
  }
  const wallGeo = new THREE.ExtrudeGeometry(wall, { depth: wallT, bevelEnabled: false, curveSegments: 6 });
  // the window frames: a mahogany ring round each opening on the inside face
  const ring = new THREE.Shape();
  roundRect(ring, 0, winMid, WINDOW.w + 0.14, winH + 0.14, WINDOW.r + 0.07);
  const ringHole = new THREE.Path();
  roundRect(ringHole, 0, winMid, WINDOW.w, winH, WINDOW.r);
  ring.holes.push(ringHole);
  const ringGeo = new THREE.ExtrudeGeometry(ring, { depth: 0.035, bevelEnabled: false, curveSegments: 6 });
  const glassGeo = new THREE.PlaneGeometry(WINDOW.w + 0.04, winH + 0.04).rotateY(Math.PI / 2);
  // a drape: a strip folded three times
  const drape = new THREE.PlaneGeometry(0.26, 1.62, 12, 1);
  {
    const p = drape.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / 0.26) * Math.PI * 3) * 0.022);
    drape.computeVertexNormals();
  }
  for (const s of [-1, 1]) {
    B.add('wall', wallGeo, M(s * BODY.outerW, 0, 0, 0, -s * Math.PI / 2));
    for (let k = 0; k < BAYS; k++) {
      const c = bayCentre(k);
      B.add('wood', ringGeo, M(s * BODY.halfW, 0, c, 0, -s * Math.PI / 2));
      B.add('glass', glassGeo, M(s * (BODY.halfW + 0.09), winMid, c));
      B.add('brass', box(0.03, 0.032, WINDOW.w + 0.01), M(s * (BODY.halfW + 0.07), WINDOW.transom, c));
      // Sill ledge sits 4 mm proud of WINDOW.sill so its top never Z-fights the window ring or wall reveal
      B.add('wood', box(0.11, 0.036, WINDOW.w + 0.12), M(s * (BODY.halfW - 0.025), WINDOW.sill - 0.014, c));
      // the drapes tied back each side, the pelmet over them (back face 5 mm clear of wall/ring; front wraps drape folds)
      for (const e of [-1, 1]) B.add('curtain', drape, M(s * (BODY.halfW - 0.05), 1.52, c + e * (WINDOW.w / 2 + 0.1), 0, Math.PI / 2), true);
      B.add('curtain', box(0.075, 0.16, WINDOW.w + 0.62), M(s * (BODY.halfW - 0.0425), 2.28, c));
      for (const e of [-1, 1]) B.add('brass', cyl(0.018, 0.018, 0.05, 8), M(s * (BODY.halfW - 0.07), 1.12, c + e * (WINDOW.w / 2 + 0.1), Math.PI / 2));
      // the brass luggage rack above
      for (const rx of [1.58, 1.74]) B.add('brass', cyl(0.012, 0.012, BAY - 0.16, 8), M(s * rx, 2.45, c, Math.PI / 2));
      for (const e of [-1, 1]) B.add('brass', box(0.34, 0.025, 0.02), M(s * (BODY.halfW - 0.17), 2.45, c + e * (BAY / 2 - 0.1)));
      for (let j = -1; j <= 1; j++) B.add('brass', box(0.32, 0.008, 0.012), M(s * (BODY.halfW - 0.16), 2.44, c + j * 0.6));
    }
    // the sconces on the piers
    for (let m = -4; m <= 4; m++) {
      const z = m * BAY;
      B.add('brass', cyl(0.012, 0.012, 0.12, 6), M(s * (BODY.halfW - 0.05), LIGHTS.sconce.y - 0.03, z, 0, 0, Math.PI / 2));
      B.add('brass', cyl(0.035, 0.035, 0.08, 8), M(s * (BODY.halfW - 0.005), LIGHTS.sconce.y - 0.03, z, 0, 0, Math.PI / 2));
      B.add('shadeWarm', cached('tulipUp', () => new THREE.SphereGeometry(0.065, 10, 6, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65)), M(s * LIGHTS.sconce.x, LIGHTS.sconce.y + 0.03, z));
    }
    // the cornice's gilt moulding and the clerestory's foot (trimmed 2 mm shy of walls so end caps never Z-fight)
    B.add('brass', box(0.07, 0.08, CAR_LEN - 0.004), M(s * (BODY.halfW - 0.036), BODY.cornice, 0));
    B.add('brass', box(0.05, 0.035, CAR_LEN - 0.004), M(s * BODY.clereX, BODY.clereFoot, 0));
  }
  await pause();

  // the ceiling: the coves, the clerestory's lights, its flat top (profiles ordered so normals face inward)
  const coveR = cove(BODY.halfW, BODY.cornice, BODY.clereX, BODY.clereFoot);
  const coveL = coveR.slice().reverse().map(([x, y]) => [-x, y] as [number, number]);
  B.add('ceiling', sweep(coveR, -half, half), I);
  B.add('ceiling', sweep(coveL, -half, half), I);
  B.add('ceiling', sweep([[BODY.clereX, BODY.ceiling], [-BODY.clereX, BODY.ceiling]], -half, half), I);
  B.add('clerestory', sweep([[BODY.clereX, BODY.clereFoot], [BODY.clereX, BODY.ceiling]], -half, half), I);
  B.add('clerestory', sweep([[-BODY.clereX, BODY.ceiling], [-BODY.clereX, BODY.clereFoot]], -half, half), I);
  // the roof and the underframe, outside (profile reversed so normals face outward, 6 mm proud of end walls)
  const roofOut = mirrorProfile(ROOF_SKIN).reverse();
  B.add('paint', sweep(roofOut, -half - END_T, half + END_T), I);
  B.add('iron', box(BODY.outerW * 2 - 0.3, 0.55, CAR_LEN - 1), M(0, -0.63, 0));
  for (const e of [-1, 1]) {
    // a bogie each end: its frame and four wheels
    B.add('iron', box(2.3, 0.42, 3.2), M(0, -0.98, e * (half - 3.2)));
    for (const s of [-1, 1]) for (const w of [-1, 1]) B.add('iron', cyl(0.46, 0.46, 0.12, 18), M(s * 0.95, -0.79, e * (half - 3.2) + w * 1.05, 0, 0, Math.PI / 2));
  }

  // the end walls, their doorways (cut 6 mm oversize behind the brass casing so jambs/lintel/floor never Z-fight), the brass about them
  const endShape = new THREE.Shape();
  const outline: [number, number][] = [[BODY.outerW, -0.35], ...ROOF_OUT];
  endShape.moveTo(-BODY.outerW, -0.35);
  for (const [x, y] of outline) endShape.lineTo(x, y);
  for (const [x, y] of outline.slice().reverse()) endShape.lineTo(-x, y);
  endShape.closePath();
  const dh = DOOR.halfW + 0.006;
  const dTop = DOOR.h + 0.006;
  const doorHole = new THREE.Path();
  doorHole.moveTo(-dh, -0.006);
  doorHole.lineTo(dh, -0.006);
  doorHole.lineTo(dh, dTop);
  doorHole.lineTo(-dh, dTop);
  doorHole.closePath();
  endShape.holes.push(doorHole);
  const endGeo = new THREE.ExtrudeGeometry(endShape, { depth: END_T, bevelEnabled: false });
  for (const e of [-1, 1]) {
    const z0 = e > 0 ? half : -half - END_T;
    B.add('wood', endGeo, M(0, 0, z0));
    const zm = z0 + END_T / 2;
    for (const s of [-1, 1]) B.add('brass', box(0.056, DOOR.h - 0.002, END_T + 0.04), M(s * (DOOR.halfW + 0.028), DOOR.h / 2 + 0.001, zm));
    B.add('brass', box(DOOR.halfW * 2 + 0.112, 0.056, END_T + 0.04), M(0, DOOR.h + 0.028, zm));
    // the panelled ends inside: a sunk panel each side of the door (embedded 2 mm into the wall so back faces stay hidden)
    for (const s of [-1, 1]) B.add('wood', box(0.9, 1.5, 0.022), M(s * 1.27, 1.2, e > 0 ? half - 0.009 : -half + 0.009));
  }
  await pause();

  // the bays: facing benches, a mahogany table at each window, a pendant overhead
  const W = BENCH.x1 - BENCH.x0;
  const mid = (BENCH.x0 + BENCH.x1) / 2;
  const tilt = 0.13;
  for (let k = 0; k < BAYS; k++) {
    const c = bayCentre(k);
    for (const s of [-1, 1]) {
      for (const f of [-1, 1]) {
        // a bench, built on the right (x > 0) with its back toward +z, then mirrored into place
        const place = (m: THREE.Matrix4) => new THREE.Matrix4().makeTranslation(0, 0, c).multiply(new THREE.Matrix4().makeScale(s, 1, f)).multiply(m);
        B.add('wood', box(W - 0.06, 0.34, 0.56), place(M(mid, 0.17, 0.78)));
        B.add('velvet', rbox(W - 0.04, 0.17, 0.6, 0.06), place(M(mid, 0.42, 0.76)), true);
        B.add('velvet', rbox(W - 0.04, 0.8, 0.15, 0.07), place(M(mid, 0.95, 1.0, tilt)), true);
        // Back panel & top rail stay strictly on this bay's side of BAY/2 (1.15 m) and inset from cheek x=0.82 so back-to-back benches never overlap
        B.add('wood', box(W - 0.02, 0.88, 0.04), place(M(mid, 0.9, 1.07, tilt)));
        B.add('wood', rbox(W + 0.02, 0.06, 0.076, 0.02, 1), place(M(mid, 1.39, 1.11)));
        B.add('brass', cached('grab', () => new THREE.TorusGeometry(0.05, 0.01, 6, 12, Math.PI)), place(M(BENCH.x0 + 0.07, 1.42, 1.11)));
        B.add('velvet', rbox(0.09, 0.14, 0.58, 0.04, 1), place(M(BENCH.x0 + 0.045, 0.66, 0.77)), true);
        B.add('wood', box(0.035, 0.6, 0.62), place(M(BENCH.x0 + 0.018, 0.33, 0.77)));
        for (const sx of [0.28, 0.78]) B.add('linen', box(0.34, 0.2, 0.012), place(M(BENCH.x0 + sx, 1.22, 0.957, tilt)), true);
      }
      // the table, fixed to the wall under the window (brass lip proud of aisle edge, leg seats inside brass foot above y = 0)
      const tm = (TABLE.x0 + TABLE.x1) / 2;
      B.add('wood', box(TABLE.x1 - TABLE.x0, 0.035, TABLE.halfD * 2), M(s * tm, TABLE.top - 0.0175, c));
      B.add('brass', box(0.012, 0.031, TABLE.halfD * 2 + 0.004), M(s * (TABLE.x0 - 0.006), TABLE.top - 0.0175, c));
      const legH = TABLE.top - 0.053;
      B.add('wood', cyl(0.035, 0.04, legH, 10), M(s * (tm + 0.05), 0.018 + legH / 2, c));
      B.add('brass', cyl(0.15, 0.16, 0.02, 12), M(s * (tm + 0.05), 0.012, c));
    }
    // the pendant: its rose, rod and gallery, and the frosted tulip
    B.add('brass', cyl(0.12, 0.12, 0.03, 12), M(0, BODY.ceiling - 0.015, c));
    B.add('brass', cyl(0.012, 0.012, 0.52, 6), M(0, BODY.ceiling - 0.27, c));
    B.add('brass', cyl(0.1, 0.07, 0.05, 12), M(0, LIGHTS.pendant.y + 0.13, c));
    B.add('shadeWarm', cached('bowl', () => new THREE.SphereGeometry(0.15, 14, 8, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58)), M(0, LIGHTS.pendant.y + 0.07, c));
    await pause();
  }
  return B;
}

// ---------------------------------------------------------------- one articulated gangway (gangway-local z)
function buildGangway(): Builder {
  const B = new Builder();
  // End walls sit at ±0.63 m (outer) to ±0.75 m (inner) from the gangway centre. A 1.38 m (±0.69 m) bellows stays
  // tucked inside the 12 cm wall thickness at both edges even at peak ~7° inter-car articulation (no inner poke-through,
  // no outer gap).
  const gl = GANGWAY - END_T;
  for (const s of [-1, 1]) {
    B.add('bellows', new THREE.PlaneGeometry(gl, BELLOWS.h).rotateY(-s * Math.PI / 2), M(s * BELLOWS.halfW, BELLOWS.h / 2, 0));
  }
  B.add('bellows', new THREE.PlaneGeometry(BELLOWS.halfW * 2, gl).rotateX(Math.PI / 2), M(0, BELLOWS.h, 0));
  // Solid chequer-plate fall-plate rests cleanly above the car floor thresholds (y in [-6 mm, +12 mm]) so bounce never Z-fights.
  B.add('floor', box(BELLOWS.halfW * 2, 0.018, gl), M(0, 0.003, 0));
  B.add('brass', cyl(0.05, 0.05, 0.03, 10), M(0, BELLOWS.h - 0.015, 0));
  B.add('shadeWarm', cached('ball', () => new THREE.SphereGeometry(0.06, 10, 6)), M(0, LIGHTS.gangway.y + 0.1, 0));
  return B;
}

// ---------------------------------------------------------------- one observation platform (end-car local z)
function buildPlatform(e: -1 | 1): Builder {
  const B = new Builder();
  // Shift from world z into end-car (car = e) local coordinates: z_local = z_world - e * CAR_PITCH.
  const carZ = e * CAR_PITCH;
  const pz0 = PLATFORM.z0, pz1 = PLATFORM.z1;
  const len = pz1 - pz0;
  const zc = e * (pz0 + len / 2) - carZ;
  const zEndOuter = e * (END_Z + END_T) - carZ;
  const zRail = e * (pz1 - 0.04) - carZ;
  const zRoofA = e * pz0 - carZ;
  const zRoofB = e * pz1 - carZ;
  const roofOut = mirrorProfile(ROOF_SKIN).reverse();

  // Teak decking floor
  B.add('floor', new THREE.PlaneGeometry(BODY.outerW * 2, len).rotateX(-Math.PI / 2), M(0, 0, zc));
  for (const s of [-1, 1]) {
    for (const y of [1.05, 0.55]) B.add('brass', cyl(0.02, 0.02, len, 8), M(s * 1.97, y, zc, Math.PI / 2));
    // Skip i = 5 where the full-height canopy corner post already stands at zRail
    for (let i = 0; i < 5; i++) {
      const zPost = e * (pz0 + 0.05 + (i * (len - 0.1)) / 5) - carZ;
      B.add('brass', cyl(0.015, 0.015, 1.05, 6), M(s * 1.97, 0.525, zPost));
    }
    B.add('brass', cyl(0.035, 0.035, EAVE - 0.008, 10), M(s * 1.97, (EAVE - 0.008) / 2, zRail));
    // the lanterns on the end wall
    B.add('brass', box(0.03, 0.03, LIGHTS.lantern.out), M(s * LIGHTS.lantern.x, LIGHTS.lantern.y + 0.14, zEndOuter + e * (LIGHTS.lantern.out / 2)));
    B.add('lanternWarm', box(0.12, 0.2, 0.12), M(s * LIGHTS.lantern.x, LIGHTS.lantern.y, zEndOuter + e * LIGHTS.lantern.out));
    B.add('brass', cyl(0.0, 0.09, 0.07, 4), M(s * LIGHTS.lantern.x, LIGHTS.lantern.y + 0.135, zEndOuter + e * LIGHTS.lantern.out, 0, Math.PI / 4));
  }
  for (const y of [1.05, 0.55]) B.add('brass', cyl(0.02, 0.02, BODY.outerW * 2 - 0.1, 8), M(0, y, zRail, 0, 0, Math.PI / 2));
  for (let i = 1; i < 8; i++) B.add('brass', cyl(0.015, 0.015, 1.05, 6), M(-1.97 + (i * 3.94) / 8, 0.525, zRail));
  B.add('paint', sweep(roofOut, Math.min(zRoofA, zRoofB), Math.max(zRoofA, zRoofB)), new THREE.Matrix4());
  B.add('brass', box(BODY.outerW * 2 + 0.04, 0.08, 0.04), M(0, EAVE - 0.04, zRoofB));
  // the end of the underframe and a buffer beam
  B.add('iron', box(BODY.outerW * 2, 0.4, len), M(0, -0.25, zc));
  return B;
}

let sharedKit: Promise<TrainKit> | null = null;

/** Single car, end platforms, and articulated gangway — built once a session and instanced across the 3 car groups. */
export function trainKit(pause: () => Promise<void>): Promise<TrainKit> {
  sharedKit ??= (async () => {
    const carB = await buildCar(pause);
    const rearB = buildPlatform(1);
    const frontB = buildPlatform(-1);
    const gangB = buildGangway();
    await pause();
    const kit: TrainKit = {
      car: carB.finish([0]),
      rearPlatform: rearB.finish([0]),
      frontPlatform: frontB.finish([0]),
      gangway: gangB.finish([0]),
    };
    for (const g of cache.values()) g.dispose();
    cache.clear();
    return kit;
  })();
  return sharedKit;
}

let posts: PostParts | null = null;

/** one trackside lamp post (right side; mirror it for the left): its iron, and its lantern's glass */
export function postParts(): PostParts {
  if (posts) return posts;
  const iron = new Builder(), glass = new Builder();
  const px = LAMP.x + 0.6;
  const top = LAMP.y + 0.45;
  const h = top - (GROUND_Y + 0.05);
  iron.add('iron', new THREE.CylinderGeometry(0.05, 0.085, h, 10), M(px, GROUND_Y + 0.05 + h / 2, 0));
  iron.add('iron', new THREE.CylinderGeometry(0.11, 0.14, 0.5, 10), M(px, GROUND_Y + 0.25, 0));
  iron.add('iron', new THREE.BoxGeometry(0.75, 0.05, 0.05), M(px - 0.33, top, 0));
  iron.add('iron', new THREE.CylinderGeometry(0.0, 0.2, 0.14, 4), M(LAMP.x, LAMP.y + 0.24, 0, 0, Math.PI / 4));
  iron.add('iron', new THREE.BoxGeometry(0.03, 0.15, 0.03), M(LAMP.x, top - 0.1, 0));
  glass.add('glass', new THREE.BoxGeometry(0.2, 0.3, 0.2), M(LAMP.x, LAMP.y, 0));
  const a = iron.finish([0]).iron!, b = glass.finish([0]).glass!;
  posts = { iron: a, glass: b };
  return posts;
}

/** a mount's own geometry around shared arrays */
export function geometryOf(d: PartData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
  g.setAttribute('pat', new THREE.BufferAttribute(d.pat, 3));
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  g.computeBoundingSphere();
  return g;
}
