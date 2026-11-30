/**
 * Where everything on the Lamplight Limited is (room metres: y up, the floor at y = 0, the entrance portal at
 * the rear saloon's outer door and the exit at the front saloon's outer door).
 *
 * Three open saloon cars are coupled by enclosed gangways. They are drawn about 1.3×
 * a real Pullman's section (so a player, the portals and the chase camera fit) but keep its proportions: 3.8 m
 * between the panelled walls, a coved ceiling with a raised clerestory, a window to each bay of facing benches.
 *
 * The train runs toward -z (the exit), so the trackside lamps slide past toward +z. The shaders read every constant
 * here (shaders.ts interpolates them), and `windowVis` below is the CPU twin of the WGSL that lets a lamp's light
 * through the windows: tested in layout.test.ts.
 */
import type { RoomCollider, Vec3Tuple } from '@portalverse/core/types';

export type V3 = [number, number, number];

/** the car body: inner wall face, outer skin, cornice, the cove up to the clerestory and its roof */
export const BODY = {
  halfW: 1.9,
  outerW: 2.04,
  cornice: 2.55,
  /** the clerestory's sides and the height they rise from (the top of the cove) */
  clereX: 1.0,
  clereFoot: 3.15,
  /** the clerestory ceiling */
  ceiling: 3.6,
  /** roof skin thickness outside the ceiling */
  roofT: 0.16,
} as const;

/** the side windows: one per bay, centred on it; sill, head, width, corner radius, the brass transom bar */
export const WINDOW = { sill: 0.86, head: 2.18, w: 1.5, r: 0.16, transom: 1.86, bar: 0.022 } as const;

/** bays of facing benches along each car */
export const BAY = 2.3;
export const BAYS = 8;
/** one car's inside length, the gangway between cars (end wall to end wall, inside faces), the car spacing */
export const CAR_LEN = 21.8;
export const GANGWAY = 1.5;
export const CAR_PITCH = CAR_LEN + GANGWAY;
export const CARS = [-1, 0, 1] as const;
/** the inside faces of the two outermost end walls */
export const END_Z = CAR_PITCH + CAR_LEN / 2;
/** end walls' thickness; their doorway */
export const END_T = 0.12;
export const DOOR = { halfW: 0.62, h: 2.32 } as const;
/** the gangway's bellows: half width and height inside */
export const BELLOWS = { halfW: 0.86, h: 2.45 } as const;
/** the exterior observation platforms, from each end wall to the deck railing */
export const PLATFORM = { z0: END_Z + END_T, z1: 37.1, halfW: BODY.outerW } as const;

/** a bench (|x| from inner to outer), seat and back heights; how far from its bay centre its front and back lie */
export const BENCH = { x0: 0.82, x1: 1.88, seat: 0.5, top: 1.38, front: 0.45, back: 1.12 } as const;
/** the window table between each pair of benches */
export const TABLE = { x0: 1.12, x1: 1.88, halfD: 0.3, top: 0.74 } as const;

/** the trackside arc lamps: height, distance out from the centreline, sparse countryside spacing along the line */
export const LAMP = { y: 3.9, x: 4.4, spacing: 190, speed: 16 } as const;
/** posts per side kept around the train (they recycle as they pass) */
export const LAMP_POSTS = 2;
/** the ground (rail level) below the car floor */
export const GROUND_Y = -1.25;

/** Gate sits 3 cm outside the end wall, just clear of its brass casing. */
export const ENTRANCE_Z = END_Z + END_T + 0.03;
/** Allow a step across the portal plane, including the suspension travel at the sill. */
export const WALK_END_Z = ENTRANCE_Z + 0.08;
export const SPAWN: Vec3Tuple = [0, 0, ENTRANCE_Z - 1];

/** the car names on their end-wall plaques, rear (+z) to front */
export const CAR_NAMES = ['VESPER', 'AURORA', 'SELENE'] as const;

/** each bay's centre along a car (car-local z) */
export const bayCentre = (k: number) => (k - (BAYS - 1) / 2) * BAY;

/** which car a z is nearest and the z within it */
export function carLocal(z: number): { car: number; zl: number } {
  const car = Math.max(-1, Math.min(1, Math.round(z / CAR_PITCH)));
  return { car, zl: z - car * CAR_PITCH };
}

/** the nearest bay to car-local z and the offset from its centre */
export function nearestBay(zl: number): { k: number; dz: number } {
  const k = Math.max(0, Math.min(BAYS - 1, Math.round(zl / BAY + (BAYS - 1) / 2)));
  return { k, dz: zl - bayCentre(k) };
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** a rounded rectangle's signed distance (half extents b, corner radius r) */
export function sdRoundRect(px: number, py: number, bx: number, by: number, r: number): number {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** how open the side wall is at (z, y): a window's opening, less its transom bar */
export function aperture(z: number, y: number, soft: number): number {
  const { zl } = carLocal(z);
  if (Math.abs(zl) > CAR_LEN / 2) return 0;
  const { dz } = nearestBay(zl);
  const midY = (WINDOW.sill + WINDOW.head) / 2;
  const d = sdRoundRect(dz, y - midY, WINDOW.w / 2, (WINDOW.head - WINDOW.sill) / 2, WINDOW.r);
  let open = smoothstep(soft, -soft, d);
  open *= smoothstep(WINDOW.bar, WINDOW.bar + soft, Math.abs(y - WINDOW.transom));
  return open;
}

/** how much the glass lets through where a ray crosses it at height y: the etched top light less than the clear pane */
export const glassAt = (y: number) => (y > WINDOW.transom ? ETCHED : 1);
export const ETCHED = 0.62;
/** Include the inner wall surface in its own window mask, despite interpolated vertex rounding. */
export const LIGHT_BOUNDARY_PAD = 0.02;

/**
 * How much of a trackside lamp at L reaches a point p inside the cars (0..1): the segment from p to L must pass a
 * window's opening at both faces of the wall (so the reveal clips the shaft at a glancing angle), softened with the
 * distance from the glass as the lamp's size blurs the shadow's edge. Points outside the body see every lamp.
 */
export function windowVis(p: V3, L: V3): number {
  const inside = Math.abs(p[0]) < BODY.halfW + LIGHT_BOUNDARY_PAD && Math.abs(p[2]) < END_Z && p[1] < BODY.ceiling + LIGHT_BOUNDARY_PAD;
  if (!inside) return 1;
  const s = Math.sign(L[0]);
  if (s === 0 || Math.abs(L[0]) <= BODY.outerW) return 0;
  let vis = 1;
  for (const wx of [BODY.halfW, BODY.outerW]) {
    const t = (s * wx - p[0]) / (L[0] - p[0]);
    const q: V3 = [p[0] + (L[0] - p[0]) * t, p[1] + (L[1] - p[1]) * t, p[2] + (L[2] - p[2]) * t];
    const dist = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    vis *= aperture(q[2], q[1], 0.01 + dist * 0.012);
    if (vis <= 0) return 0;
    if (wx === BODY.halfW) vis *= glassAt(q[1]);
  }
  return vis;
}

/**
 * Directional moonlight visibility through the carriage side windows (0..1): intersects ray `p + t * moonDir`
 * against both inner and outer wall faces so the 14 cm reveal naturally narrows & clips beams during track turns.
 */
export function moonWindowVis(p: Readonly<V3>, moonDir: Readonly<V3>): number {
  const inside = Math.abs(p[0]) < BODY.halfW + LIGHT_BOUNDARY_PAD && Math.abs(p[2]) < END_Z && p[1] < BODY.ceiling + LIGHT_BOUNDARY_PAD;
  if (!inside) return 1;
  if (p[1] > WINDOW.head + 0.08) return 0;
  if (Math.abs(moonDir[0]) < 0.04 || moonDir[1] <= 0.02) return 0;
  const s = Math.sign(moonDir[0]);
  const invMx = 1 / moonDir[0];
  let vis = 1;
  for (const wx of [BODY.halfW, BODY.outerW]) {
    const t = (s * wx - p[0]) * invMx;
    if (t <= 0) return 0;
    const qy = p[1] + moonDir[1] * t;
    const qz = p[2] + moonDir[2] * t;
    vis *= aperture(qz, qy, 0.012 + t * 0.014);
    if (vis <= 0) return 0;
    if (wx === BODY.halfW) vis *= glassAt(qy);
  }
  return vis;
}

/** where lamp k on a side (+1 right, -1 left) is after the train has run `travel` metres (lamps slide toward +z) */
export function lampZ(side: number, k: number, travel: number): number {
  const offset = side > 0 ? 0 : LAMP.spacing / 2;
  const phase = (((travel + offset) % LAMP.spacing) + LAMP.spacing) % LAMP.spacing;
  return phase + k * LAMP.spacing;
}

/** the lamp phases the shaders take: each side's lattice offset in [0, spacing) */
export function lampPhases(travel: number): [number, number] {
  return [lampZ(1, 0, travel), lampZ(-1, 0, travel)];
}

// ---------------------------------------------------------------- what's solid
export interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Optional vertical span for 3D camera clipping (walkers treat every solid as full-height). */
  y0?: number;
  y1?: number;
}

const FULL_H = 4.5;

/** every solid footprint a player walks into (with true y0..y1 heights for 3rd-person camera clipping) */
export const SOLIDS: Box[] = (() => {
  const out: Box[] = [];
  const W = BODY.outerW;
  // the side walls, end to end, and the platforms' side railings
  for (const s of [-1, 1]) {
    out.push(
      s > 0
        ? { x0: BODY.halfW, x1: W + 0.4, z0: -PLATFORM.z1 - 1, z1: PLATFORM.z1 + 1, y0: 0, y1: FULL_H }
        : { x0: -W - 0.4, x1: -BODY.halfW, z0: -PLATFORM.z1 - 1, z1: PLATFORM.z1 + 1, y0: 0, y1: FULL_H },
    );
  }
  for (const car of CARS) {
    const zc = car * CAR_PITCH;
    for (const end of [-1, 1]) {
      // each end wall: solid but for its doorway
      const z0 = end > 0 ? zc + CAR_LEN / 2 : zc - CAR_LEN / 2 - END_T;
      const z1 = z0 + END_T;
      out.push(
        { x0: -W, x1: -DOOR.halfW, z0, z1, y0: 0, y1: FULL_H },
        { x0: DOOR.halfW, x1: W, z0, z1, y0: 0, y1: FULL_H },
      );
    }
    for (let k = 0; k < BAYS; k++) {
      const c = zc + bayCentre(k);
      for (const s of [-1, 1]) {
        const xa = s > 0 ? BENCH.x0 : -BENCH.x1;
        const xb = s > 0 ? BENCH.x1 : -BENCH.x0;
        out.push({ x0: xa, x1: xb, z0: c + BENCH.front, z1: c + BENCH.back, y0: 0, y1: BENCH.top });
        out.push({ x0: xa, x1: xb, z0: c - BENCH.back, z1: c - BENCH.front, y0: 0, y1: BENCH.top });
        const ta = s > 0 ? TABLE.x0 : -TABLE.x1;
        const tb = s > 0 ? TABLE.x1 : -TABLE.x0;
        out.push({ x0: ta, x1: tb, z0: c - TABLE.halfD, z1: c + TABLE.halfD, y0: 0, y1: TABLE.top });
      }
    }
  }
  // the gangways' bellows narrow the way between cars
  for (const g of [-1, 1]) {
    const z0 = g * (CAR_PITCH / 2) - GANGWAY / 2;
    const z1 = z0 + GANGWAY;
    out.push(
      { x0: -W, x1: -BELLOWS.halfW, z0, z1, y0: 0, y1: FULL_H },
      { x0: BELLOWS.halfW, x1: W, z0, z1, y0: 0, y1: FULL_H },
    );
  }
  // the railings across the platforms' far ends, behind the portals
  out.push(
    { x0: -W, x1: W, z0: PLATFORM.z1 - 0.05, z1: PLATFORM.z1 + 1, y0: 0, y1: FULL_H },
    { x0: -W, x1: W, z0: -PLATFORM.z1 - 1, z1: -PLATFORM.z1 + 0.05, y0: 0, y1: FULL_H },
  );
  return out;
})();

/** Additional overhead lintels (above doorways) that only stop an elevated 3rd-person camera, not walkers. */
const CAMERA_OVERHEADS: Box[] = (() => {
  const out: Box[] = [];
  for (const car of CARS) {
    const zc = car * CAR_PITCH;
    for (const end of [-1, 1]) {
      const z0 = end > 0 ? zc + CAR_LEN / 2 : zc - CAR_LEN / 2 - END_T;
      out.push({ x0: -DOOR.halfW, x1: DOOR.halfW, z0, z1: z0 + END_T, y0: DOOR.h, y1: FULL_H });
    }
  }
  return out;
})();

/** Interior ceiling height above (x, z) so the chase camera never rises through the coves, gangway or canopy. */
export function ceilingAt(x: number, z: number): number {
  if (Math.abs(z) > END_Z + END_T) return 2.62;
  const { zl } = carLocal(z);
  const az = Math.abs(zl);
  if (az > CAR_LEN / 2 + END_T) return BELLOWS.h;
  if (az > CAR_LEN / 2) return DOOR.h;
  const ax = Math.abs(x);
  if (ax <= BODY.clereX) return BODY.ceiling;
  const t = Math.min(1, (ax - BODY.clereX) / (BODY.halfW - BODY.clereX));
  return BODY.cornice + (BODY.clereFoot - BODY.cornice) * Math.sqrt(Math.max(0, 1 - t * t));
}

/** First hit parameter t in (0, 1] where segment from -> to enters box expanded by r, or 1 if clear. */
function rayBoxHit(from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, b: Box, r: number): number {
  const minX = b.x0 - r, maxX = b.x1 + r;
  const minY = (b.y0 ?? 0) - r, maxY = (b.y1 ?? FULL_H) + r;
  const minZ = b.z0 - r, maxZ = b.z1 + r;
  let tMin = 0;
  let tMax = 1;
  const coords: readonly [number, number, number, number][] = [
    [from[0], to[0] - from[0], minX, maxX],
    [from[1], to[1] - from[1], minY, maxY],
    [from[2], to[2] - from[2], minZ, maxZ],
  ];
  for (const [o, d, lo, hi] of coords) {
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return 1;
    } else {
      let t0 = (lo - o) / d;
      let t1 = (hi - o) / d;
      if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
      tMin = Math.max(tMin, t0);
      tMax = Math.min(tMax, t1);
      if (tMin > tMax) return 1;
    }
  }
  return tMin > 1e-5 ? tMin : 1;
}

/** push a circle at (x, z) out of one box; returns the corrected point */
function pushOut(x: number, z: number, r: number, b: Box): [number, number] {
  const cx = Math.max(b.x0, Math.min(b.x1, x));
  const cz = Math.max(b.z0, Math.min(b.z1, z));
  const dx = x - cx, dz = z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return [x, z];
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    return [cx + (dx / d) * r, cz + (dz / d) * r];
  }
  // the centre is inside the box: leave by the nearest face
  const exits: [number, number, number][] = [
    [x - b.x0 + r, b.x0 - r, z],
    [b.x1 - x + r, b.x1 + r, z],
    [z - b.z0 + r, x, b.z0 - r],
    [b.z1 - z + r, x, b.z1 + r],
  ];
  exits.sort((a, b2) => a[0] - b2[0]);
  return [exits[0][1], exits[0][2]];
}

/** coarse buckets along z so a step only tests the solids near it */
const BUCKET = 4;
const buckets = new Map<number, Box[]>();
for (const b of SOLIDS) {
  for (let i = Math.floor((b.z0 - 1) / BUCKET); i <= Math.floor((b.z1 + 1) / BUCKET); i++) {
    let list = buckets.get(i);
    if (!list) buckets.set(i, (list = []));
    list.push(b);
  }
}

export const trainCollider: RoomCollider = {
  move(from, to, radius) {
    // (in short steps from where the player was, so a long step can't pass through a bench back or a wall)
    const dx = to[0] - from[0], dz = to[2] - from[2];
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
    let x = from[0], z = from[2];
    for (let i = 0; i < n; i++) {
      x += dx / n;
      z += dz / n;
      for (let pass = 0; pass < 3; pass++) {
        const near = buckets.get(Math.floor(z / BUCKET)) ?? [];
        let moved = false;
        for (const b of near) {
          const [nx, nz] = pushOut(x, z, radius, b);
          if (nx !== x || nz !== z) { x = nx; z = nz; moved = true; }
        }
        if (!moved) break;
      }
    }
    return [x, Math.max(-WALK_END_Z, Math.min(WALK_END_Z, z))];
  },

  clipCamera(from, to, radius) {
    let bestT = 1;
    const zMin = Math.min(from[2], to[2]) - radius;
    const zMax = Math.max(from[2], to[2]) + radius;
    const tested = new Set<Box>();
    for (let bi = Math.floor((zMin - 1) / BUCKET); bi <= Math.floor((zMax + 1) / BUCKET); bi++) {
      const list = buckets.get(bi);
      if (!list) continue;
      for (const b of list) {
        if (tested.has(b)) continue;
        tested.add(b);
        const hit = rayBoxHit(from, to, b, radius);
        if (hit < bestT) bestT = hit;
      }
    }
    for (const b of CAMERA_OVERHEADS) {
      if (b.z1 + radius < zMin || b.z0 - radius > zMax) continue;
      const hit = rayBoxHit(from, to, b, radius);
      if (hit < bestT) bestT = hit;
    }
    let x = from[0] + (to[0] - from[0]) * bestT;
    let y = from[1] + (to[1] - from[1]) * bestT;
    let z = from[2] + (to[2] - from[2]) * bestT;
    // Hard inner envelope: stay inside the side walls, end doors, floor and curved ceiling.
    x = Math.max(-BODY.halfW + radius, Math.min(BODY.halfW - radius, x));
    z = Math.max(-ENTRANCE_Z + radius, Math.min(ENTRANCE_Z - radius, z));
    y = Math.max(0.35, Math.min(ceilingAt(x, z) - radius, y));
    return [x, y, z];
  },
};
