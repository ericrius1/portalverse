import type { LinearStair, SolidBox, SpiralStair, UndergroundOpening, WalkableDeck } from './terrain';

/**
 * THE GREATER NIGHTHAWKS CITY (procedural, deterministic, built once at module level).
 *
 * - A Manhattan-like street grid out to ±348 m (avenues every 70 m along X, cross streets every 42 m along Z).
 * - 16 enterable Hopper buildings in the inner ±120 m core: hollow brick shells with door gaps, 3–5 floors
 *   joined by interior stairs, cellars, sparse Hopper rooms (bed, chair, table, lamp, a patch of sun),
 *   lit windows, rooftop parapets.
 * - Skybridges between those buildings at several heights (across courtyards, avenues and cross streets),
 *   pedestrian tunnels linking cellars with the subway concourses, iron fire escapes.
 * - A continuous subway tube along z = -18.5 for the whole east–west extent with stations at x = -105, 0, +105,
 *   and El stations at x = ±112 (deck at y = 16 beside the El track, spiral stairs down to the street).
 * - The outer city: GPU-instanced Blender kit pieces with box colliders.
 *
 * Everything walkable is emitted as decks / stairs / solids that `terrain.ts` merges into the room's physics,
 * plus a navigation skeleton (`navNodes` / `navEdges`) that `citizenDays.ts` validates and routes over.
 * This module must not import runtime values from `terrain.ts` (terrain imports this one).
 */

// ---------------------------------------------------------------------------------------------------------
// Street grid
// ---------------------------------------------------------------------------------------------------------

/** Half size of the street plate (the island). Walk bounds are ±350. */
export const CITY_HALF = 348;
export const AVENUES_X: ReadonlyArray<number> = [-280, -210, -140, -70, 0, 70, 140, 210, 280];
export const STREETS_Z: ReadonlyArray<number> = [-294, -252, -210, -168, -126, -84, -42, 0, 42, 84, 126, 168, 210, 252, 294];
export const SIDEWALK_WIDTH = 3;
export const avenueHalfWidth = (a: number): number => (a === 0 ? 4.5 : 6);
export const streetHalfWidth = (s: number): number => (s === 0 ? 5.6 : 4.5);

const nearestAvenue = (x: number): number => Math.max(-280, Math.min(280, Math.round(x / 70) * 70));
const nearestStreet = (z: number): number => Math.max(-294, Math.min(294, Math.round(z / 42) * 42));

/** Distance outside the nearest avenue / cross street roadway (<= 0 means on the road). */
export function roadClearance(x: number, z: number): { dAv: number; dSt: number } {
  const a = nearestAvenue(x);
  const s = nearestStreet(z);
  return { dAv: Math.abs(x - a) - avenueHalfWidth(a), dSt: Math.abs(z - s) - streetHalfWidth(s) };
}

/** Street plate height: roads at 0, sidewalks/blocks at +0.14 with a 0.35 m curb ramp, nothing past the island. */
export function cityGroundHeight(x: number, z: number, noGround: number): number {
  if (Math.abs(x) > CITY_HALF || Math.abs(z) > CITY_HALF) return noGround;
  const { dAv, dSt } = roadClearance(x, z);
  if (dAv <= 0 || dSt <= 0) return 0;
  return 0.14 * Math.min(1, dAv / 0.35) * Math.min(1, dSt / 0.35);
}

/** City blocks (the sidewalk-level land between roadways), as rects. */
export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
export function cityBlocks(): Rect[] {
  const xs: Array<[number, number]> = [];
  const edgesX = [-CITY_HALF, ...AVENUES_X, CITY_HALF];
  for (let i = 0; i < edgesX.length - 1; i++) {
    const a = edgesX[i];
    const b = edgesX[i + 1];
    xs.push([i === 0 ? a : a + avenueHalfWidth(a), i === edgesX.length - 2 ? b : b - avenueHalfWidth(b)]);
  }
  const zs: Array<[number, number]> = [];
  const edgesZ = [-CITY_HALF, ...STREETS_Z, CITY_HALF];
  for (let i = 0; i < edgesZ.length - 1; i++) {
    const a = edgesZ[i];
    const b = edgesZ[i + 1];
    zs.push([i === 0 ? a : a + streetHalfWidth(a), i === edgesZ.length - 2 ? b : b - streetHalfWidth(b)]);
  }
  const out: Rect[] = [];
  for (const [minX, maxX] of xs) for (const [minZ, maxZ] of zs) out.push({ minX, maxX, minZ, maxZ });
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------------------------------------

export type DistrictMat =
  | 'wall'
  | 'plaster'
  | 'trim'
  | 'oak'
  | 'wood'
  | 'fabric'
  | 'tile'
  | 'concrete'
  | 'iron'
  | 'glow'
  | 'glass'
  | 'sun'
  | 'granite';

/** A static render-only box (merged by material in architecture.ts). */
export interface DistrictBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  mat: DistrictMat;
  /** Vertex tint (hex), multiplied with the material colour. */
  tint?: number;
}

export type PlaceKind =
  | 'street'
  | 'room'
  | 'roof'
  | 'stair'
  | 'bridge'
  | 'tunnel'
  | 'cellar'
  | 'station'
  | 'el'
  | 'fire-escape'
  | 'landmark'
  | 'sky'
  | 'door';

export interface NavNode {
  id: number;
  x: number;
  y: number;
  z: number;
  kind: PlaceKind;
  label: string;
  /** Point of interest the camera may glance toward from here. */
  look?: [number, number, number];
  /** Connect this node to the nearest street lane along this axis/direction. */
  attach?: { axis: 'x' | 'z'; dir: 1 | -1 };
}

export interface NavEdge {
  a: number;
  b: number;
  /** Intermediate polyline points (with expected feet height) between a and b. */
  via?: Array<[number, number, number]>;
}

/** Render-only things the citizens should not walk through (furniture). */
export interface NavBlocker extends Rect {
  minY: number;
  maxY: number;
}

export type KitKind = 'walkup' | 'apartment' | 'decoTower' | 'decoSpire' | 'lowrise';
export interface KitPlacement {
  kind: KitKind;
  x: number;
  z: number;
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
  height: number;
  /** World footprint (also the collider). */
  rect: Rect;
}

export interface DistrictBuilding {
  id: string;
  name: string;
  rect: Rect;
  floors: number;
  levels: number[];
  basement: boolean;
}

// ---------------------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------------------

/** Floor levels shared by every enterable building (ground floor at sidewalk height). */
export const DISTRICT_LEVELS: ReadonlyArray<number> = [0.14, 4.4, 8.6, 12.8, 17.0, 21.2];
export const CELLAR_Y = -4.2;
const CELLAR_CEIL = -0.45;
const BW_W = 19; // building width (x)
const BW_D = 16; // building depth (z)
const WALL = 0.3;
const S0 = 0.4; // stair strip offset from the outer face
const STRIP = 2.6;
const RUN = 7.2;
const BRIDGE_W = 2.8;
const DOOR_W = 2.2;
const RAIL_H = 1.1;
const TUNNEL_W = 3.0;

/** Transit corridors the lead's trains run through (must stay free of solids / overhead structure). */
export const TRANSIT_CORRIDORS: ReadonlyArray<{ id: string; minZ: number; maxZ: number; minY: number; maxY: number }> = [
  { id: 'subway', minZ: -20.7, maxZ: -16.3, minY: -4.2, maxY: -0.6 },
  { id: 'el', minZ: -4.0, maxZ: 0.0, minY: 16.0, maxY: 20.5 },
  { id: 'mid-viaduct', minZ: -31.0, maxZ: -25.0, minY: 44.0, maxY: 53.0 },
  { id: 'upper-express', minZ: 23.0, maxZ: 29.0, minY: 92.0, maxY: 101.0 },
];

/** East–west extent of the transit lines (train shuttles / tunnel ends). */
export const TRANSIT_MIN_X = -340;
export const TRANSIT_MAX_X = 340;
export const SUBWAY_STATION_X: ReadonlyArray<number> = [-105, 0, 105];
export const EL_STATION_X: ReadonlyArray<number> = [-112, 15, 112];

/** Moved Art Deco Brass Helix (off the El corridor), shared with terrain.ts. */
export const HELIX = { cx: 31, cz: -19.5, innerR: 2.1, outerR: 5.0 } as const;

// ---------------------------------------------------------------------------------------------------------
// Seeded RNG
// ---------------------------------------------------------------------------------------------------------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function subtractRect(a: Rect, h: Rect): Rect[] {
  if (h.minX >= a.maxX || h.maxX <= a.minX || h.minZ >= a.maxZ || h.maxZ <= a.minZ) return [a];
  const out: Rect[] = [];
  const minZ = Math.max(a.minZ, h.minZ);
  const maxZ = Math.min(a.maxZ, h.maxZ);
  if (h.minZ > a.minZ) out.push({ minX: a.minX, maxX: a.maxX, minZ: a.minZ, maxZ: h.minZ });
  if (h.maxZ < a.maxZ) out.push({ minX: a.minX, maxX: a.maxX, minZ: h.maxZ, maxZ: a.maxZ });
  if (h.minX > a.minX) out.push({ minX: a.minX, maxX: h.minX, minZ, maxZ });
  if (h.maxX < a.maxX) out.push({ minX: h.maxX, maxX: a.maxX, minZ, maxZ });
  return out.filter((r) => r.maxX - r.minX > 0.05 && r.maxZ - r.minZ > 0.05);
}
export function subtractRects(base: Rect, holes: ReadonlyArray<Rect>): Rect[] {
  let pieces: Rect[] = [base];
  for (const h of holes) pieces = pieces.flatMap((p) => subtractRect(p, h));
  return pieces;
}
const overlaps = (a: Rect, b: Rect, pad = 0): boolean =>
  a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;

/** Remove [a, b] intervals from [lo, hi]. */
function intervalMinus(lo: number, hi: number, cuts: ReadonlyArray<[number, number]>): Array<[number, number]> {
  let segs: Array<[number, number]> = [[lo, hi]];
  for (const [a, b] of cuts) {
    const next: Array<[number, number]> = [];
    for (const [s, e] of segs) {
      if (b <= s || a >= e) next.push([s, e]);
      else {
        if (a > s) next.push([s, a]);
        if (b < e) next.push([b, e]);
      }
    }
    segs = next;
  }
  return segs.filter(([s, e]) => e - s > 0.05);
}

// ---------------------------------------------------------------------------------------------------------
// Layout output
// ---------------------------------------------------------------------------------------------------------

export interface DistrictLayout {
  decks: WalkableDeck[];
  linearStairs: LinearStair[];
  spiralStairs: SpiralStair[];
  solids: SolidBox[];
  openings: UndergroundOpening[];
  boxes: DistrictBox[];
  navNodes: NavNode[];
  navEdges: NavEdge[];
  navBlockers: NavBlocker[];
  kit: KitPlacement[];
  waterTowers: Array<{ x: number; y: number; z: number; yaw: number }>;
  pines: Array<{ x: number; z: number; s: number; yaw: number }>;
  lamps: Array<{ x: number; y: number; z: number; yaw: number }>;
  buildings: DistrictBuilding[];
  /** Areas the outer kit city keeps clear of. */
  reserved: Rect[];
  stats: {
    enterableBuildings: number;
    bridges: number;
    tunnels: number;
    stairs: number;
    fireEscapes: number;
    kitBuildings: number;
    subwayStations: number;
    elStations: number;
  };
}

type Side = 'x0' | 'x1' | 'z0' | 'z1';
type CSide = 'u0' | 'u1' | 'v0' | 'v1';
interface Gap {
  side: Side;
  level: number;
  a: number;
  b: number;
}

interface Bld {
  id: string;
  name: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  n: number;
  basement: boolean;
  flipX: boolean;
  flipZ: boolean;
  fire: boolean;
  tint: number;
  gaps: Gap[];
  /** Nav node ids per level (-1 = cellar, n = roof). */
  levelNodes: Map<number, number[]>;
  /** Approach zones per level furniture must avoid. */
  keepClear: Array<{ level: number; rect: Rect }>;
}

const L = DISTRICT_LEVELS;

function generateDistrict(): DistrictLayout {
  const rng = mulberry32(19420614);
  const decks: WalkableDeck[] = [];
  const linearStairs: LinearStair[] = [];
  const spiralStairs: SpiralStair[] = [];
  const solids: SolidBox[] = [];
  const openings: UndergroundOpening[] = [];
  const boxes: DistrictBox[] = [];
  const navNodes: NavNode[] = [];
  const navEdges: NavEdge[] = [];
  const navBlockers: NavBlocker[] = [];
  const reserved: Rect[] = [];
  let bridgeCount = 0;
  let tunnelCount = 0;
  let fireEscapeCount = 0;

  const box = (r: Rect, minY: number, maxY: number, mat: DistrictMat, tint?: number) =>
    boxes.push({ minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ, minY, maxY, mat, tint });
  const solid = (r: Rect, minY: number, maxY: number) =>
    solids.push({ minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ, minY, maxY });
  const node = (
    x: number,
    y: number,
    z: number,
    kind: PlaceKind,
    label: string,
    extra: Partial<Pick<NavNode, 'look' | 'attach'>> = {},
  ): number => {
    const id = navNodes.length;
    navNodes.push({ id, x, y, z, kind, label, ...extra });
    return id;
  };
  const edge = (a: number, b: number, via?: Array<[number, number, number]>) => navEdges.push({ a, b, via });
  const R = (minX: number, maxX: number, minZ: number, maxZ: number): Rect => ({
    minX: Math.min(minX, maxX),
    maxX: Math.max(minX, maxX),
    minZ: Math.min(minZ, maxZ),
    maxZ: Math.max(minZ, maxZ),
  });

  // -------------------------------------------------------------------------------------------------------
  // 1. Enterable buildings
  // -------------------------------------------------------------------------------------------------------
  const TINTS = [0xc0705a, 0xd8b48a, 0xb5654c, 0xe6dcc4, 0xa65a46, 0xc9a26b, 0x9e6b55, 0xd9c7a2];
  const specs: Array<{ id: string; name: string; x0: number; z0: number; n: number; basement?: boolean; fire?: boolean; flipZ?: boolean }> = [
    // Row S2 (z 54..70), west -> east
    { id: 'b16', name: 'Western Motel', x0: -100, z0: 54, n: 3 },
    { id: 'b4', name: 'Hotel by a Railroad', x0: -61, z0: 54, n: 4 },
    { id: 'b3', name: 'Night Windows Apartments', x0: -31, z0: 54, n: 5 },
    { id: 'b1', name: 'Room in New York', x0: 12, z0: 54, n: 5 },
    { id: 'b2', name: 'Office at Night Building', x0: 42, z0: 54, n: 4 },
    { id: 'b15', name: 'Drug Store Corner', x0: 81, z0: 54, n: 3 },
    // Row S1 (z 12..28)
    { id: 'b14', name: 'Automat Building', x0: -100, z0: 12, n: 3, basement: true, fire: true },
    { id: 'b10', name: 'Hotel Room House', x0: -61, z0: 12, n: 4, basement: true, fire: true },
    { id: 'b9', name: 'Morning Sun Apartments', x0: 42, z0: 12, n: 4, basement: true, fire: true },
    { id: 'b13', name: 'Sunlight Cafeteria', x0: 81, z0: 12, n: 3, basement: true, fire: true },
    // Row N1 (z -30..-14)
    { id: 'b12', name: 'Conference at Night Offices', x0: -61, z0: -30, n: 3, fire: true },
    { id: 'b11', name: 'Office in a Small City', x0: 42, z0: -30, n: 3, fire: true },
    // Row N2 (z -70..-54), fire escapes on the far (z0) side
    { id: 'b8', name: 'Summer Evening Flats', x0: -61, z0: -70, n: 5, flipZ: true },
    { id: 'b7', name: 'Excursion into Philosophy House', x0: -31, z0: -70, n: 4, fire: true, flipZ: true },
    { id: 'b5', name: 'Second Story Sunlight', x0: 12, z0: -70, n: 4, fire: true, flipZ: true },
    { id: 'b6', name: 'Approaching a City Lofts', x0: 42, z0: -70, n: 3, flipZ: true },
  ];
  const COLUMN_X = [-100, -61, -31, 12, 42, 81];
  const blds: Bld[] = specs.map((s, i) => ({
    id: s.id,
    name: s.name,
    x0: s.x0,
    x1: s.x0 + BW_W,
    z0: s.z0,
    z1: s.z0 + BW_D,
    n: s.n,
    basement: !!s.basement,
    flipX: COLUMN_X.indexOf(s.x0) % 2 === 1,
    flipZ: !!s.flipZ,
    fire: !!s.fire,
    tint: TINTS[i % TINTS.length],
    gaps: [],
    levelNodes: new Map(),
    keepClear: [],
  }));
  const byId = (id: string): Bld => {
    const b = blds.find((q) => q.id === id);
    if (!b) throw new Error(`district: unknown building ${id}`);
    return b;
  };

  const X = (b: Bld, u: number) => (b.flipX ? b.x1 - u : b.x0 + u);
  const Z = (b: Bld, v: number) => (b.flipZ ? b.z1 - v : b.z0 + v);
  const LR = (b: Bld, u0: number, u1: number, v0: number, v1: number): Rect => R(X(b, u0), X(b, u1), Z(b, v0), Z(b, v1));
  const toCSide = (b: Bld, s: Side): CSide => {
    if (s === 'x0') return b.flipX ? 'u1' : 'u0';
    if (s === 'x1') return b.flipX ? 'u0' : 'u1';
    if (s === 'z0') return b.flipZ ? 'v1' : 'v0';
    return b.flipZ ? 'v0' : 'v1';
  };
  const toSide = (b: Bld, c: CSide): Side => {
    if (c === 'u0') return b.flipX ? 'x1' : 'x0';
    if (c === 'u1') return b.flipX ? 'x0' : 'x1';
    if (c === 'v0') return b.flipZ ? 'z1' : 'z0';
    return b.flipZ ? 'z0' : 'z1';
  };
  /** World interval along a wall -> canonical interval. */
  const toAlong = (b: Bld, s: Side, a: number, c: number): [number, number] => {
    if (s === 'x0' || s === 'x1') {
      const p = b.flipZ ? b.z1 - a : a - b.z0;
      const q = b.flipZ ? b.z1 - c : c - b.z0;
      return [Math.min(p, q), Math.max(p, q)];
    }
    const p = b.flipX ? b.x1 - a : a - b.x0;
    const q = b.flipX ? b.x1 - c : c - b.x0;
    return [Math.min(p, q), Math.max(p, q)];
  };
  const fromAlong = (b: Bld, c: CSide, p: number, q: number): [number, number] => {
    if (c === 'u0' || c === 'u1') {
      const a = Z(b, p);
      const e = Z(b, q);
      return [Math.min(a, e), Math.max(a, e)];
    }
    const a = X(b, p);
    const e = X(b, q);
    return [Math.min(a, e), Math.max(a, e)];
  };
  const westOccupied = (b: Bld, lv: number) => (lv >= 0 && lv < b.n) || (lv === b.n && (b.n - 1) % 2 === 0);
  const eastOccupied = (b: Bld, lv: number) =>
    (lv === -1 && b.basement) || (lv === 0 && b.basement) || (lv >= 1 && lv < b.n) || (lv === b.n && (b.n - 1) % 2 === 1);

  const allowedGap = (b: Bld, s: Side, lv: number, a: number, c: number, forBridge = false): boolean => {
    const cs = toCSide(b, s);
    const [p, q] = toAlong(b, s, a, c);
    const len = cs === 'u0' || cs === 'u1' ? BW_D : BW_W;
    if (p < 0.5 || q > len - 0.5) return false;
    const bad: Array<[number, number]> = [];
    if (cs === 'u0' && westOccupied(b, lv)) bad.push([2.0, 9.8]);
    if (cs === 'u1' && eastOccupied(b, lv)) bad.push([BW_D - 9.8, BW_D - 2.0]);
    if (cs === 'v0' || cs === 'v1') {
      bad.push([0, 3.4], [BW_W - 3.4, BW_W]);
      if (lv >= 0 && lv < b.n) bad.push([BW_W / 2 - 0.8, BW_W / 2 + 0.8]);
      // A low skybridge must not pass over the fire escape hanging on this face.
      if (forBridge && b.fire && cs === 'v1' && lv <= 2) bad.push([BW_W / 2 - 3.6 - 2.8, BW_W / 2 - 3.6 + RUN + 2.8]);
    }
    for (const g of b.gaps) {
      if (g.side !== s || g.level !== lv) continue;
      const [gp, gq] = toAlong(b, s, g.a, g.b);
      bad.push([gp - 0.8, gq + 0.8]);
    }
    return bad.every(([x, y]) => q <= x || p >= y);
  };
  const addGap = (b: Bld, s: Side, lv: number, a: number, c: number) => {
    if (!allowedGap(b, s, lv, a, c)) throw new Error(`district: illegal door ${b.id} ${s} L${lv} ${a}..${c}`);
    b.gaps.push({ side: s, level: lv, a, b: c });
    // Furniture keeps a 2.4 m approach clear inside every door.
    const depth = 2.6;
    let r: Rect;
    if (s === 'x0') r = R(b.x0, b.x0 + depth, a - 0.4, c + 0.4);
    else if (s === 'x1') r = R(b.x1 - depth, b.x1, a - 0.4, c + 0.4);
    else if (s === 'z0') r = R(a - 0.4, c + 0.4, b.z0, b.z0 + depth);
    else r = R(a - 0.4, c + 0.4, b.z1 - depth, b.z1);
    b.keepClear.push({ level: lv, rect: r });
  };
  const levelY = (lv: number) => (lv === -1 ? CELLAR_Y : L[lv]);
  const levelNode = (b: Bld, lv: number, id: number) => {
    let arr = b.levelNodes.get(lv);
    if (!arr) b.levelNodes.set(lv, (arr = []));
    arr.push(id);
  };
  /** Inside / outside door nodes for a gap. */
  const doorPoint = (b: Bld, s: Side, a: number, c: number, offset: number): [number, number] => {
    const m = (a + c) / 2;
    if (s === 'x0') return [b.x0 - offset, m];
    if (s === 'x1') return [b.x1 + offset, m];
    if (s === 'z0') return [m, b.z0 - offset];
    return [m, b.z1 + offset];
  };
  const chooseSpan = (lo: number, hi: number, width: number, ok: (a: number, c: number) => boolean, prefer?: number): number => {
    const cands: number[] = [];
    for (let a = lo; a + width <= hi + 1e-6; a += 0.1) cands.push(Math.round(a * 100) / 100);
    const center = prefer ?? (lo + hi) / 2;
    cands.sort((p, q) => Math.abs(p + width / 2 - center) - Math.abs(q + width / 2 - center));
    for (const a of cands) if (ok(a, a + width)) return a;
    throw new Error(`district: no legal span in [${lo}, ${hi}]`);
  };

  // 1a. Stairs, holes and rails (canonical layout: even stairs on the u0 strip rising +v, odd on the u1 strip rising -v)
  const stairsOf = (b: Bld) => {
    const out: Array<{ k: number; even: boolean; fromY: number; toY: number; cellar: boolean }> = [];
    if (b.basement) out.push({ k: -1, even: false, fromY: CELLAR_Y, toY: L[0], cellar: true });
    for (let k = 0; k < b.n; k++) out.push({ k, even: k % 2 === 0, fromY: L[k], toY: L[k + 1], cellar: false });
    return out;
  };
  for (const b of blds) {
    const uW: [number, number] = [S0, S0 + STRIP];
    const uE: [number, number] = [BW_W - S0 - STRIP, BW_W - S0];
    for (const st of stairsOf(b)) {
      const [u0, u1] = st.even ? uW : uE;
      const vStart = st.even ? 2.3 : BW_D - 2.3;
      const vEnd = st.even ? 2.3 + RUN : BW_D - 2.3 - RUN;
      const r = LR(b, u0, u1, Math.min(vStart, vEnd), Math.max(vStart, vEnd));
      const lowerLv = st.cellar ? -1 : st.k;
      const upperLv = st.cellar ? 0 : st.k + 1;
      const label = st.cellar ? `${b.name} cellar stairs` : `${b.name} stairs, floor ${st.k + 1} to ${st.k + 2}`;
      linearStairs.push({
        id: `${b.id}-stair-${st.cellar ? 'cellar' : st.k}`,
        label,
        ...r,
        axis: 'z',
        startCoord: Z(b, vStart),
        endCoord: Z(b, vEnd),
        startY: st.fromY,
        endY: st.toY,
        style: 'oak',
      });
      if (st.cellar) openings.push({ id: `${b.id}-cellar-opening`, ...r });
      // Rails around the stairwell on the upper level: inner long side + the low end.
      const railY0 = st.toY;
      const sideRail = st.even ? LR(b, u1, u1 + 0.15, 2.15, vEnd) : LR(b, u0 - 0.15, u0, vEnd, BW_D - 2.15);
      const endRail = st.even ? LR(b, u0, u1, 2.15, 2.3) : LR(b, u0, u1, BW_D - 2.3, BW_D - 2.15);
      for (const rr of [sideRail, endRail]) {
        solid(rr, railY0, railY0 + RAIL_H);
        box(rr, railY0, railY0 + RAIL_H, 'iron');
      }
      // Stringer under the flight (render only; sits inside the stair footprint below the treads).
      const uc = (u0 + u1) / 2;
      const yLow = levelY(lowerLv);
      const yHigh = levelY(upperLv);
      const bottom = node(X(b, uc), yLow, Z(b, st.even ? 1.4 : BW_D - 1.4), 'stair', label);
      const top = node(X(b, uc), yHigh, Z(b, st.even ? 2.3 + RUN + 0.9 : BW_D - 2.3 - RUN - 0.9), 'stair', label);
      levelNode(b, lowerLv, bottom);
      levelNode(b, upperLv, top);
      edge(bottom, top, [
        [X(b, uc), yLow, Z(b, vStart)],
        [X(b, uc), yHigh, Z(b, vEnd)],
      ]);
      b.keepClear.push({ level: lowerLv, rect: LR(b, u0 - 0.5, u1 + 0.5, st.even ? 0 : vEnd - 1.5, st.even ? vEnd + 1.5 : BW_D) });
      b.keepClear.push({ level: upperLv, rect: LR(b, u0 - 0.5, u1 + 0.5, st.even ? 1.5 : vEnd - 2.0, st.even ? vEnd + 2.0 : BW_D - 1.5) });
    }
  }

  // 1b. Ground-floor street doors (v0 side always; v1 side unless a fire escape hangs there)
  for (const b of blds) {
    const doors: Array<{ cs: CSide; uc: number }> = [{ cs: 'v0', uc: 0.3 * BW_W }];
    if (!b.fire) doors.push({ cs: 'v1', uc: 0.7 * BW_W });
    for (const d of doors) {
      const s = toSide(b, d.cs);
      const [a, c] = fromAlong(b, d.cs, d.uc - DOOR_W / 2, d.uc + DOOR_W / 2);
      addGap(b, s, 0, a, c);
      const [ix, iz] = doorPoint(b, s, a, c, -1.2);
      const [ox, oz] = doorPoint(b, s, a, c, 1.0);
      const inside = node(ix, L[0], iz, 'door', `${b.name} lobby`);
      const outsideDir: 1 | -1 = s === 'z1' ? 1 : -1;
      const outside = node(ox, L[0], oz, 'street', `outside ${b.name}`, {
        attach: { axis: 'z', dir: outsideDir },
        look: [ix, L[0] + 2.2, iz],
      });
      levelNode(b, 0, inside);
      edge(inside, outside);
    }
  }

  // 1c. Fire escapes (canonical v1 side): two iron flights and landings with doors at floors 2 and 3.
  for (const b of blds) {
    if (!b.fire) continue;
    fireEscapeCount++;
    const xa = BW_W / 2 - 3.6;
    const D = BW_D;
    const b1: [number, number] = [D + 0.3, D + 2.75];
    const b2: [number, number] = [D + 2.75, D + 5.2];
    const axisCoord = (u: number) => X(b, u);
    const f1 = LR(b, xa, xa + RUN, b1[0], b1[1]);
    const f2 = LR(b, xa, xa + RUN, b2[0], b2[1]);
    linearStairs.push({ id: `${b.id}-fire-1`, label: `${b.name} fire escape`, ...f1, axis: 'x', startCoord: axisCoord(xa), endCoord: axisCoord(xa + RUN), startY: L[0], endY: L[1], style: 'iron' });
    linearStairs.push({ id: `${b.id}-fire-2`, label: `${b.name} fire escape`, ...f2, axis: 'x', startCoord: axisCoord(xa + RUN), endCoord: axisCoord(xa), startY: L[1], endY: L[2], style: 'iron' });
    const land1 = LR(b, xa + RUN, xa + RUN + 2.4, D, D + 5.2);
    const land2 = LR(b, xa - 2.4, xa, D, D + 5.2);
    decks.push({ id: `${b.id}-fire-landing-1`, ...land1, topY: L[1], style: 'iron' });
    decks.push({ id: `${b.id}-fire-landing-2`, ...land2, topY: L[2], style: 'iron' });
    // Outer rails
    const rails: Array<{ r: Rect; y0: number; y1: number }> = [
      { r: LR(b, xa + RUN, xa + RUN + 2.4, D + 5.2, D + 5.35), y0: L[1], y1: L[1] + RAIL_H },
      { r: LR(b, xa + RUN + 2.4, xa + RUN + 2.55, D, D + 5.35), y0: L[1], y1: L[1] + RAIL_H },
      { r: LR(b, xa - 2.4, xa, D + 5.2, D + 5.35), y0: L[2], y1: L[2] + RAIL_H },
      { r: LR(b, xa - 2.55, xa - 2.4, D, D + 5.35), y0: L[2], y1: L[2] + RAIL_H },
    ];
    // Outer rail of the upper flight: render only (a sloped solid would cut decks it passes under).
    box(LR(b, xa, xa + RUN, D + 5.2, D + 5.35), L[1] + 0.9, L[1] + 1.0, 'iron');
    box(LR(b, xa, xa + RUN, D + 5.2, D + 5.35), L[2] + 0.9, L[2] + 1.0, 'iron');
    for (const rl of rails) {
      solid(rl.r, rl.y0, rl.y1);
      box(rl.r, rl.y0, rl.y1, 'iron');
    }
    // Doors
    const [d1a, d1c] = fromAlong(b, 'v1', xa + RUN + 0.2, xa + RUN + 2.2);
    const [d2a, d2c] = fromAlong(b, 'v1', xa - 2.2, xa - 0.2);
    const s = toSide(b, 'v1');
    addGap(b, s, 1, d1a, d1c);
    addGap(b, s, 2, d2a, d2c);
    const P = (u: number, v: number): [number, number] => [X(b, u), Z(b, v)];
    const label = `${b.name} fire escape`;
    const [bx, bz] = P(xa - 0.9, D + 1.5);
    const fb = node(bx, L[0], bz, 'street', `below the ${label}`, { attach: { axis: 'z', dir: s === 'z1' ? 1 : -1 } });
    const [t1x, t1z] = P(xa + RUN + 1.2, D + 1.5);
    const f1top = node(t1x, L[1], t1z, 'fire-escape', label, { look: [X(b, xa + 4), L[1] + 2, Z(b, D + 30)] });
    const [s1x, s1z] = P(xa, D + 1.5);
    const [e1x, e1z] = P(xa + RUN, D + 1.5);
    edge(fb, f1top, [
      [s1x, L[0], s1z],
      [e1x, L[1], e1z],
    ]);
    const [b2x, b2z] = P(xa + RUN + 1.2, D + 3.9);
    const f2bot = node(b2x, L[1], b2z, 'fire-escape', label);
    edge(f1top, f2bot);
    const [t2x, t2z] = P(xa - 1.2, D + 3.9);
    const f2top = node(t2x, L[2], t2z, 'fire-escape', label, { look: [X(b, xa + 4), L[2] + 2, Z(b, D + 40)] });
    const [s2x, s2z] = P(xa + RUN, D + 3.9);
    const [e2x, e2z] = P(xa, D + 3.9);
    edge(f2bot, f2top, [
      [s2x, L[1], s2z],
      [e2x, L[2], e2z],
    ]);
    const [o2x, o2z] = P(xa - 1.2, D + 1.4);
    const out2 = node(o2x, L[2], o2z, 'fire-escape', label);
    edge(f2top, out2);
    const [i1x, i1z] = P(xa + RUN + 1.2, D - 1.2);
    const in1 = node(i1x, L[1], i1z, 'door', `${b.name}, floor 2`);
    levelNode(b, 1, in1);
    edge(f1top, in1);
    const [i2x, i2z] = P(xa - 1.2, D - 1.2);
    const in2 = node(i2x, L[2], i2z, 'door', `${b.name}, floor 3`);
    levelNode(b, 2, in2);
    edge(out2, in2);
    reserved.push(LR(b, xa - 3, xa + RUN + 3, D, D + 5.5));
  }

  // 1d. Skybridges
  const bridgeSpecs: Array<{ a: string; b: string; lv: number }> = [
    // Row S2
    { a: 'b3', b: 'b1', lv: 3 },
    { a: 'b3', b: 'b1', lv: 5 },
    { a: 'b4', b: 'b3', lv: 2 },
    { a: 'b4', b: 'b3', lv: 4 },
    { a: 'b1', b: 'b2', lv: 2 },
    { a: 'b1', b: 'b2', lv: 4 },
    { a: 'b16', b: 'b4', lv: 2 },
    { a: 'b2', b: 'b15', lv: 2 },
    { a: 'b2', b: 'b15', lv: 3 },
    // Row N2
    { a: 'b7', b: 'b5', lv: 3 },
    { a: 'b7', b: 'b5', lv: 4 },
    { a: 'b8', b: 'b7', lv: 2 },
    { a: 'b8', b: 'b7', lv: 3 },
    { a: 'b5', b: 'b6', lv: 2 },
    { a: 'b5', b: 'b6', lv: 3 },
    // Row S1 across the avenues
    { a: 'b14', b: 'b10', lv: 2 },
    { a: 'b14', b: 'b10', lv: 3 },
    { a: 'b9', b: 'b13', lv: 2 },
    { a: 'b9', b: 'b13', lv: 3 },
    // Across the cross streets (z)
    { a: 'b9', b: 'b2', lv: 3 },
    { a: 'b10', b: 'b4', lv: 3 },
    { a: 'b13', b: 'b15', lv: 3 },
    { a: 'b14', b: 'b16', lv: 3 },
    { a: 'b6', b: 'b11', lv: 2 },
    { a: 'b8', b: 'b12', lv: 2 },
    // Across 14th Street, under the El
    { a: 'b11', b: 'b9', lv: 3 },
    { a: 'b12', b: 'b10', lv: 3 },
  ];
  for (const bs of bridgeSpecs) {
    let A = byId(bs.a);
    let B = byId(bs.b);
    const alongX = A.z0 === B.z0;
    if (alongX ? A.x0 > B.x0 : A.z0 > B.z0) [A, B] = [B, A];
    const lv = bs.lv;
    if (lv > A.n || lv > B.n) throw new Error(`district: bridge level ${lv} above ${A.id}/${B.id}`);
    const y = L[lv];
    const sA: Side = alongX ? 'x1' : 'z1';
    const sB: Side = alongX ? 'x0' : 'z0';
    const lo = alongX ? Math.max(A.z0, B.z0) : Math.max(A.x0, B.x0);
    const hi = alongX ? Math.min(A.z1, B.z1) : Math.min(A.x1, B.x1);
    const c0 = chooseSpan(lo, hi, BRIDGE_W, (a, c) => allowedGap(A, sA, lv, a, c, true) && allowedGap(B, sB, lv, a, c, true));
    const c1 = c0 + BRIDGE_W;
    addGap(A, sA, lv, c0, c1);
    addGap(B, sB, lv, c0, c1);
    const spanLo = alongX ? A.x1 : A.z1;
    const spanHi = alongX ? B.x0 : B.z0;
    const rect = alongX ? R(spanLo, spanHi, c0, c1) : R(c0, c1, spanLo, spanHi);
    for (const corr of TRANSIT_CORRIDORS) {
      if (rect.minZ < corr.maxZ && rect.maxZ > corr.minZ && y - 0.5 < corr.maxY && y + 3.2 > corr.minY) {
        throw new Error(`district: bridge ${A.id}-${B.id} blocks the ${corr.id} corridor`);
      }
    }
    const id = `bridge-${A.id}-${B.id}-L${lv}`;
    decks.push({ id, ...rect, topY: y, style: 'iron' });
    const railA = alongX ? R(spanLo, spanHi, c0, c0 + 0.12) : R(c0, c0 + 0.12, spanLo, spanHi);
    const railB = alongX ? R(spanLo, spanHi, c1 - 0.12, c1) : R(c1 - 0.12, c1, spanLo, spanHi);
    for (const rr of [railA, railB]) {
      solid(rr, y, y + RAIL_H);
      box(rr, y, y + RAIL_H, 'iron');
    }
    // Canopy, posts and a trim band under the deck edge
    const canopy = alongX ? R(spanLo, spanHi, c0 - 0.2, c1 + 0.2) : R(c0 - 0.2, c1 + 0.2, spanLo, spanHi);
    // No canopy where a bridge passes under the El girders.
    const underEl = rect.minZ < 1 && rect.maxZ > -5;
    if (!underEl) box(canopy, y + 2.85, y + 3.0, 'trim');
    const len = spanHi - spanLo;
    const posts = underEl ? 0 : Math.max(2, Math.ceil(len / 4) + 1);
    for (let p = 0; p < posts; p++) {
      const t = spanLo + 0.1 + ((len - 0.2) * p) / (posts - 1);
      for (const cc of [c0 + 0.06, c1 - 0.06]) {
        const pr = alongX ? R(t - 0.06, t + 0.06, cc - 0.06, cc + 0.06) : R(cc - 0.06, cc + 0.06, t - 0.06, t + 0.06);
        box(pr, y + RAIL_H, y + 2.85, 'iron');
      }
    }
    const under = alongX ? R(spanLo, spanHi, c0, c1) : R(c0, c1, spanLo, spanHi);
    box(under, y - 0.75, y - 0.36, 'trim');
    reserved.push({ minX: rect.minX - 2, maxX: rect.maxX + 2, minZ: rect.minZ - 2, maxZ: rect.maxZ + 2 });
    // Nav
    const cm = (c0 + c1) / 2;
    const P = (t: number): [number, number] => (alongX ? [t, cm] : [cm, t]);
    const [iax, iaz] = P(spanLo - 1.2);
    const [oax, oaz] = P(spanLo + 0.9);
    const [mx, mz] = P((spanLo + spanHi) / 2);
    const [obx, obz] = P(spanHi - 0.9);
    const [ibx, ibz] = P(spanHi + 1.2);
    const label = `skybridge from ${A.name} to ${B.name}`;
    const inA = node(iax, y, iaz, 'door', `${A.name}, floor ${lv + 1}`);
    const outA = node(oax, y, oaz, 'bridge', label);
    const mid = node(mx, y, mz, 'bridge', label, { look: alongX ? [mx, y + 1, mz + 60] : [mx + 60, y + 1, mz] });
    const outB = node(obx, y, obz, 'bridge', label);
    const inB = node(ibx, y, ibz, 'door', `${B.name}, floor ${lv + 1}`);
    levelNode(A, lv, inA);
    levelNode(B, lv, inB);
    edge(inA, outA);
    edge(outA, mid);
    edge(mid, outB);
    edge(outB, inB);
    bridgeCount++;
  }

  // 1e. Pedestrian tunnels between cellars, the 8th St concourse and the outer subway stations
  const tunnelNodes: Array<{ id: string; a: number; b: number }> = [];
  const addTunnel = (opts: {
    id: string;
    label: string;
    axis: 'x' | 'z';
    from: number;
    to: number;
    crossLo: number;
    crossHi: number;
    ends: Array<{ b: Bld; side: Side } | null>;
    extraOk?: (a: number, c: number) => boolean;
    prefer?: number;
  }): { c0: number; c1: number; nA: number; nB: number } => {
    const c0 = chooseSpan(
      opts.crossLo,
      opts.crossHi,
      TUNNEL_W,
      (a, c) => opts.ends.every((e) => !e || allowedGap(e.b, e.side, -1, a, c)) && (!opts.extraOk || opts.extraOk(a, c)),
      opts.prefer,
    );
    const c1 = c0 + TUNNEL_W;
    for (const e of opts.ends) if (e) addGap(e.b, e.side, -1, c0, c1);
    const lo = Math.min(opts.from, opts.to);
    const hi = Math.max(opts.from, opts.to);
    const rect = opts.axis === 'x' ? R(lo, hi, c0, c1) : R(c0, c1, lo, hi);
    decks.push({ id: `tunnel-${opts.id}`, ...rect, topY: CELLAR_Y, style: 'tile' });
    const wallA = opts.axis === 'x' ? R(lo, hi, c0 - 0.3, c0) : R(c0 - 0.3, c0, lo, hi);
    const wallB = opts.axis === 'x' ? R(lo, hi, c1, c1 + 0.3) : R(c1, c1 + 0.3, lo, hi);
    for (const w of [wallA, wallB]) {
      solid(w, CELLAR_Y, CELLAR_CEIL);
      box(w, CELLAR_Y, CELLAR_CEIL, 'tile', 0xd8e0d4);
    }
    // Ceiling lamps every 8 m and a green tile band
    for (let t = lo + 4; t < hi - 2; t += 8) {
      const lr = opts.axis === 'x' ? R(t - 0.35, t + 0.35, (c0 + c1) / 2 - 0.35, (c0 + c1) / 2 + 0.35) : R((c0 + c1) / 2 - 0.35, (c0 + c1) / 2 + 0.35, t - 0.35, t + 0.35);
      box(lr, CELLAR_CEIL - 0.12, CELLAR_CEIL, 'glow', 0xfff0c8);
    }
    for (const w of [wallA, wallB]) box(w, CELLAR_Y + 1.0, CELLAR_Y + 1.25, 'trim');
    const cm = (c0 + c1) / 2;
    const P = (t: number): [number, number] => (opts.axis === 'x' ? [t, cm] : [cm, t]);
    const [ax, az] = P(opts.from + Math.sign(opts.to - opts.from) * 0.9);
    const [bx, bz] = P(opts.to - Math.sign(opts.to - opts.from) * 0.9);
    const [mx, mz] = P((opts.from + opts.to) / 2);
    const nA = node(ax, CELLAR_Y, az, 'tunnel', opts.label);
    const nM = node(mx, CELLAR_Y, mz, 'tunnel', opts.label, { look: [bx, CELLAR_Y + 1.6, bz] });
    const nB = node(bx, CELLAR_Y, bz, 'tunnel', opts.label);
    edge(nA, nM);
    edge(nM, nB);
    tunnelNodes.push({ id: opts.id, a: nA, b: nB });
    tunnelCount++;
    return { c0, c1, nA, nB };
  };
  const cellarDoorNode = (b: Bld, side: Side, c0: number, c1: number, tunnelEnd: number) => {
    const [ix, iz] = doorPoint(b, side, c0, c1, -1.2);
    const inside = node(ix, CELLAR_Y, iz, 'cellar', `${b.name} cellar`);
    levelNode(b, -1, inside);
    edge(inside, tunnelEnd);
  };

  const b9 = byId('b9');
  const b10 = byId('b10');
  const b13 = byId('b13');
  const b14 = byId('b14');
  // Concourse east wing (x 24, z 12..29) -> Morning Sun cellar
  const t1 = addTunnel({ id: 'concourse-east', label: 'tiled passage under Sixth Avenue', axis: 'x', from: 24, to: b9.x0, crossLo: 13, crossHi: 27.5, ends: [null, { b: b9, side: 'x0' }] });
  cellarDoorNode(b9, 'x0', t1.c0, t1.c1, t1.nB);
  const t2 = addTunnel({ id: 'concourse-west', label: 'tiled passage under Hudson Street', axis: 'x', from: -24, to: b10.x1, crossLo: 13, crossHi: 27.5, ends: [null, { b: b10, side: 'x1' }] });
  cellarDoorNode(b10, 'x1', t2.c0, t2.c1, t2.nB);
  const t5 = addTunnel({ id: 'east-cellars', label: 'coal passage beneath the avenue', axis: 'x', from: b9.x1, to: b13.x0, crossLo: 12.5, crossHi: 27.5, ends: [{ b: b9, side: 'x1' }, { b: b13, side: 'x0' }] });
  cellarDoorNode(b9, 'x1', t5.c0, t5.c1, t5.nA);
  cellarDoorNode(b13, 'x0', t5.c0, t5.c1, t5.nB);
  const t6 = addTunnel({ id: 'west-cellars', label: 'coal passage beneath the avenue', axis: 'x', from: b10.x0, to: b14.x1, crossLo: 12.5, crossHi: 27.5, ends: [{ b: b10, side: 'x0' }, { b: b14, side: 'x1' }] });
  cellarDoorNode(b10, 'x0', t6.c0, t6.c1, t6.nA);
  cellarDoorNode(b14, 'x1', t6.c0, t6.c1, t6.nB);
  // The 8th St concourse ends of the passages (open into the hand-built concourse)
  const concourseEast = node(20.5, CELLAR_Y, (t1.c0 + t1.c1) / 2, 'station', '8th Street concourse');
  edge(concourseEast, t1.nA);
  const concourseWest = node(-20.5, CELLAR_Y, (t2.c0 + t2.c1) / 2, 'station', '8th Street concourse');
  edge(concourseWest, t2.nA);

  // -------------------------------------------------------------------------------------------------------
  // 2. Subway tube along z = -18.5 with outer stations at x = ±105
  // -------------------------------------------------------------------------------------------------------
  const TRACK_Z0 = -20.7;
  const TRACK_Z1 = -16.3;
  const TUBE_END = 346;
  decks.push({ id: 'subway-trackbed', minX: -TUBE_END, maxX: TUBE_END, minZ: TRACK_Z0, maxZ: TRACK_Z1, topY: CELLAR_Y, style: 'track' });
  const stationSpans: Array<[number, number]> = [
    [-125, -85],
    [85, 125],
  ];
  // Tube walls outside the 8th St concourse (|x| <= 24) and the outer stations
  const tubeSegs = intervalMinus(-TUBE_END, TUBE_END, [[-24, 24], ...stationSpans]);
  for (const [s, e] of tubeSegs) {
    for (const [z0, z1] of [
      [TRACK_Z0 - 0.3, TRACK_Z0],
      [TRACK_Z1, TRACK_Z1 + 0.3],
    ] as Array<[number, number]>) {
      const r = R(s, e, z0, z1);
      solid(r, CELLAR_Y, CELLAR_CEIL);
      box(r, CELLAR_Y, CELLAR_CEIL, 'tile', 0xcfd6cc);
      box(R(s, e, z0 - 0.02, z1 + 0.02), CELLAR_Y + 0.9, CELLAR_Y + 1.15, 'trim');
    }
    for (let x = s + 12; x < e - 4; x += 24) {
      box(R(x - 0.2, x + 0.2, TRACK_Z0 + 0.02, TRACK_Z0 + 0.12), -1.9, -1.5, 'glow', 0xffe2a0);
      box(R(x - 0.2, x + 0.2, TRACK_Z1 - 0.12, TRACK_Z1 - 0.02), -1.9, -1.5, 'glow', 0xffe2a0);
    }
  }
  for (const xe of [-TUBE_END, TUBE_END]) {
    const r = R(xe, xe + Math.sign(xe) * 0.3, TRACK_Z0 - 0.3, TRACK_Z1 + 0.3);
    solid(r, CELLAR_Y, CELLAR_CEIL);
    box(r, CELLAR_Y, CELLAR_CEIL, 'tile', 0xcfd6cc);
  }
  // Rails (render only, sit on the track bed)
  for (const zr of [-19.25, -17.75]) box(R(-TUBE_END, TUBE_END, zr - 0.05, zr + 0.05), CELLAR_Y, CELLAR_Y + 0.14, 'iron');
  // Sleepers every 1.6 m would be thousands of boxes; a dark ballast strip reads fine underground.
  box(R(-TUBE_END, TUBE_END, -19.6, -17.4), CELLAR_Y - 0.02, CELLAR_Y + 0.02, 'wood', 0x3a2c22);

  const stationNames: Record<string, string> = { '-1': 'Sheridan Square station', '1': 'Astor Place station' };
  for (const sx of [-1, 1] as const) {
    const name = stationNames[String(sx)];
    const xa = 85 * sx;
    const xb = 125 * sx;
    const NX = (x: number) => x * sx;
    const north = R(xa, xb, -26, TRACK_Z0);
    const south = R(xa, xb, TRACK_Z1, -11);
    decks.push({ id: `station-${sx}-north`, ...north, topY: CELLAR_Y, style: 'tile' });
    decks.push({ id: `station-${sx}-south`, ...south, topY: CELLAR_Y, style: 'tile' });
    // Stairs up to the plaza (top end lands on the sidewalk inside the reserved plaza)
    const stN = R(NX(112), NX(119.2), -25.4, -22.4);
    const stS = R(NX(104.8), NX(112), -14.6, -11.6);
    linearStairs.push({ id: `station-${sx}-stair-n`, label: `${name} stairs`, ...stN, axis: 'x', startCoord: NX(112), endCoord: NX(119.2), startY: CELLAR_Y, endY: L[0], style: 'stone' });
    linearStairs.push({ id: `station-${sx}-stair-s`, label: `${name} stairs`, ...stS, axis: 'x', startCoord: NX(112), endCoord: NX(104.8), startY: CELLAR_Y, endY: L[0], style: 'stone' });
    openings.push({ id: `station-${sx}-opening-n`, ...stN }, { id: `station-${sx}-opening-s`, ...stS });
    // Plaza rails around both stairwells (sides + low end), and a green kiosk roof over each entrance
    const plazaRails: Rect[] = [
      R(NX(112), NX(119.2), -25.55, -25.4),
      R(NX(112), NX(119.2), -22.4, -22.25),
      R(NX(111.85), NX(112), -25.55, -22.25),
      R(NX(104.8), NX(112), -14.75, -14.6),
      R(NX(104.8), NX(112), -11.6, -11.45),
      R(NX(112), NX(112.15), -14.75, -11.45),
    ];
    for (const rr of plazaRails) {
      solid(rr, L[0], L[0] + RAIL_H);
      box(rr, L[0], L[0] + RAIL_H, 'iron');
    }
    for (const [x0, x1, z0, z1] of [
      [111.6, 119.6, -25.9, -21.9],
      [104.4, 112.4, -15.1, -11.1],
    ]) {
      box(R(NX(x0), NX(x1), z0, z1), 3.1, 3.3, 'trim');
      for (const [px, pz] of [
        [x0 + 0.2, z0 + 0.2],
        [x0 + 0.2, z1 - 0.2],
      ]) {
        box(R(NX(px) - 0.07, NX(px) + 0.07, pz - 0.07, pz + 0.07), L[0], 3.1, 'iron');
      }
    }
    // Station box walls (south wall gets the passage door later)
    const wallsStatic: Rect[] = [
      R(NX(84.7), NX(125.3), -26.3, -26),
      R(NX(84.7), NX(85), -26.3, TRACK_Z0 - 0.1),
      R(NX(125), NX(125.3), -26.3, TRACK_Z0 - 0.1),
      R(NX(84.7), NX(85), TRACK_Z1 + 0.1, -10.7),
      R(NX(125), NX(125.3), TRACK_Z1 + 0.1, -10.7),
    ];
    for (const w of wallsStatic) {
      solid(w, CELLAR_Y, CELLAR_CEIL);
      box(w, CELLAR_Y, CELLAR_CEIL, 'tile', 0xe6e2d4);
    }
    // Platform lamps and benches (benches are nav blockers)
    for (let x = 89; x <= 121; x += 8) {
      box(R(NX(x) - 0.3, NX(x) + 0.3, -25.2, -24.6), CELLAR_CEIL - 0.15, CELLAR_CEIL, 'glow', 0xffe4a8);
      box(R(NX(x) - 0.3, NX(x) + 0.3, -12.4, -11.8), CELLAR_CEIL - 0.15, CELLAR_CEIL, 'glow', 0xffe4a8);
    }
    for (const x of [92, 100]) {
      const bench = R(NX(x) - 1.2, NX(x) + 1.2, -25.8, -25.2);
      box(bench, CELLAR_Y, CELLAR_Y + 0.48, 'wood', 0x5a3a24);
      navBlockers.push({ ...bench, minY: CELLAR_Y, maxY: CELLAR_Y + 0.5 });
    }
    // Passage from the south platform to the cellar of the building across 14th Street
    const bld = sx > 0 ? b13 : b14;
    const tun = addTunnel({
      id: `station-${sx}-passage`,
      label: `${name} passage under 14th Street`,
      axis: 'z',
      from: -10.7,
      to: bld.z0,
      crossLo: Math.max(Math.min(NX(86), NX(103)), bld.x0),
      crossHi: Math.min(Math.max(NX(86), NX(103)), bld.x1),
      ends: [null, { b: bld, side: 'z0' }],
    });
    cellarDoorNode(bld, 'z0', tun.c0, tun.c1, tun.nB);
    // South wall with the passage door
    for (const [s, e] of intervalMinus(Math.min(NX(84.7), NX(125.3)), Math.max(NX(84.7), NX(125.3)), [[tun.c0, tun.c1]])) {
      const w = R(s, e, -11, -10.7);
      solid(w, CELLAR_Y, CELLAR_CEIL);
      box(w, CELLAR_Y, CELLAR_CEIL, 'tile', 0xe6e2d4);
    }
    // Station nav
    const pc = (tun.c0 + tun.c1) / 2;
    const sDoor = node(pc, CELLAR_Y, -12.4, 'station', name, { look: [NX(140), CELLAR_Y + 1.5, -18.5] });
    edge(sDoor, tun.nA);
    const sMid = node(NX(102), CELLAR_Y, -15.5, 'station', name);
    const sEast = node(NX(113.6), CELLAR_Y, -15.5, 'station', name);
    edge(sDoor, sMid);
    edge(sMid, sEast);
    const sBottom = node(NX(112.9), CELLAR_Y, -13.1, 'stair', `${name} stairs`);
    edge(sEast, sBottom);
    const sTop = node(NX(103.9), L[0], -13.1, 'street', `${name} entrance`, { attach: { axis: 'z', dir: 1 } });
    edge(sBottom, sTop, [
      [NX(112), CELLAR_Y, -13.1],
      [NX(104.8), L[0], -13.1],
    ]);
    const nPlat = node(NX(100), CELLAR_Y, -23.4, 'station', name, { look: [NX(60), CELLAR_Y + 1.5, -18.5] });
    const nBottom = node(NX(111.1), CELLAR_Y, -23.9, 'stair', `${name} stairs`);
    edge(nPlat, nBottom);
    const nTop = node(NX(120.1), L[0], -23.9, 'street', `${name} entrance`, { attach: { axis: 'z', dir: 1 } });
    edge(nBottom, nTop, [
      [NX(112), CELLAR_Y, -23.9],
      [NX(119.2), L[0], -23.9],
    ]);
    reserved.push(R(NX(84), NX(126), -34, -8.4));
  }

  // -------------------------------------------------------------------------------------------------------
  // 3. El stations at x = ±112 (deck at y = 16 beside the track, spiral down to 14th Street)
  // -------------------------------------------------------------------------------------------------------
  const EL_Y = 16.0;
  for (const sx of [-1, 1] as const) {
    const NX = (x: number) => x * sx;
    const name = sx > 0 ? 'Third Avenue El, Astor Place' : 'Ninth Avenue El, Sheridan Square';
    const deck = R(NX(100), NX(124), 0.2, 18);
    decks.push({ id: `el-station-${sx}`, ...deck, topY: EL_Y, style: 'planks' });
    const cx = NX(116);
    const cz = 12.5;
    spiralStairs.push({
      id: `el-spiral-${sx}`,
      label: `${name} spiral`,
      cx,
      cz,
      innerR: 1.6,
      outerR: 4.2,
      startY: L[0],
      endY: EL_Y,
      turns: 3,
      startAngle: -Math.PI / 2,
      theme: 'iron-terracotta',
      intermediateStops: [],
    });
    solid(R(cx - 1.15, cx + 1.15, cz - 1.15, cz + 1.15), L[0], EL_Y + 3.4);
    // Rails on the three non-track edges of the deck
    for (const rr of [R(NX(99.85), NX(100), 0.2, 18), R(NX(124), NX(124.15), 0.2, 18), R(NX(100), NX(124), 18, 18.15)]) {
      solid(rr, EL_Y, EL_Y + RAIL_H);
      box(rr, EL_Y, EL_Y + RAIL_H, 'iron');
    }
    // Canopy (south of the El corridor) on iron posts; deck trusses below
    box(R(NX(101), NX(123), 0.9, 6.2), 19.7, 19.9, 'trim');
    for (const px of [102, 108, 114, 120]) {
      box(R(NX(px) - 0.08, NX(px) + 0.08, 5.9, 6.06), EL_Y, 19.7, 'iron');
    }
    for (const piece of subtractRects(R(NX(100), NX(124), 0.2, 18), [R(cx - 4.6, cx + 4.6, cz - 4.6, cz + 4.6)])) {
      box(piece, EL_Y - 1.2, EL_Y - 0.36, 'iron');
    }
    for (const [px, pz] of [
      [101, 17],
      [123, 17],
      [101, 7],
      [123, 7],
    ]) {
      box(R(NX(px) - 0.3, NX(px) + 0.3, pz - 0.3, pz + 0.3), L[0], EL_Y - 1.2, 'iron');
      solid(R(NX(px) - 0.3, NX(px) + 0.3, pz - 0.3, pz + 0.3), L[0], EL_Y - 1.2);
    }
    reserved.push(R(NX(98), NX(126), 0, 19));
    // Nav: spiral bottom/top exits at angle -pi/2 (toward the street), platform edge by the track
    const midR = (1.6 + 4.2) / 2;
    const bottomExit = node(cx, L[0], cz - 5.4, 'street', `foot of the ${name} stairs`, { attach: { axis: 'z', dir: -1 } });
    const topExit = node(cx, EL_Y, cz - 5.4, 'el', name);
    const via: Array<[number, number, number]> = [];
    const steps = 3 * 24;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const ang = -Math.PI / 2 + f * 3 * Math.PI * 2;
      via.push([cx + Math.cos(ang) * midR, L[0] + (EL_Y - L[0]) * f, cz + Math.sin(ang) * midR]);
    }
    edge(bottomExit, topExit, via);
    const edgeNode = node(NX(108), EL_Y, 1.4, 'el', name, { look: [NX(40), EL_Y + 2, -2] });
    edge(topExit, edgeNode);
  }

  // -------------------------------------------------------------------------------------------------------
  // 4. Building shells, floors, partitions, furniture and per-level nav
  // -------------------------------------------------------------------------------------------------------
  for (const b of blds) {
    const footprint = R(b.x0, b.x1, b.z0, b.z1);
    reserved.push({ minX: b.x0 - 3, maxX: b.x1 + 3, minZ: b.z0 - 3, maxZ: b.z1 + 3 });
    // Floor decks (2nd floor .. roof) and the cellar
    for (let lv = 1; lv <= b.n; lv++) {
      decks.push({ id: `${b.id}-L${lv}`, ...footprint, topY: L[lv], style: lv === b.n ? 'roof' : 'oak' });
    }
    if (b.basement) decks.push({ id: `${b.id}-cellar`, ...footprint, topY: CELLAR_Y, style: 'concrete' });
    // Ground floor boards (render only, minus the cellar stairwell)
    const inner = R(b.x0 + WALL, b.x1 - WALL, b.z0 + WALL, b.z1 - WALL);
    const cellarHole = openings.find((o) => o.id === `${b.id}-cellar-opening`);
    for (const p of subtractRects(inner, cellarHole ? [cellarHole] : [])) box(p, L[0] - 0.01, L[0] + 0.02, 'oak', 0xb98a58);

    // Walls per level band
    const sides: Side[] = ['x0', 'x1', 'z0', 'z1'];
    const lvFrom = b.basement ? -1 : 0;
    for (let lv = lvFrom; lv <= b.n; lv++) {
      const y0 = lv === -1 ? CELLAR_Y : L[lv];
      const y1 = lv === -1 ? CELLAR_CEIL : lv === b.n ? L[lv] + RAIL_H : L[lv + 1];
      const isFloor = lv >= 0 && lv < b.n;
      for (const s of sides) {
        const alongX = s === 'z0' || s === 'z1';
        const lo = alongX ? b.x0 : b.z0 + WALL;
        const hi = alongX ? b.x1 : b.z1 - WALL;
        const gaps = b.gaps.filter((g) => g.side === s && g.level === lv);
        const segs = intervalMinus(lo, hi, gaps.map((g) => [g.a, g.b] as [number, number]));
        const wallRect = (a: number, c: number, t0: number, t1: number): Rect => {
          if (s === 'x0') return R(b.x0 + t0, b.x0 + t1, a, c);
          if (s === 'x1') return R(b.x1 - t1, b.x1 - t0, a, c);
          if (s === 'z0') return R(a, c, b.z0 + t0, b.z0 + t1);
          return R(a, c, b.z1 - t1, b.z1 - t0);
        };
        const mat: DistrictMat = lv === -1 ? 'tile' : 'wall';
        const tint = lv === -1 ? 0xc9c2b0 : b.tint;
        for (const [a, c] of segs) {
          const r = wallRect(a, c, 0, WALL);
          solid(r, y0, y1);
          box(r, y0, y1, mat, tint);
          if (isFloor) {
            // Cream plaster liner on the inside face
            box(wallRect(a, c, WALL, WALL + 0.04), y0, y1, 'plaster', 0xeee4cc);
            // Windows every ~3 m (lit at random), skipping short stretches
            const len = c - a;
            const count = Math.floor((len - 1.2) / 3.0);
            for (let w = 0; w < count; w++) {
              const m = a + (len - (count - 1) * 3.0) / 2 + w * 3.0;
              const shop = lv === 0 && !(s === 'x0' || s === 'x1');
              const half = shop ? 1.1 : 0.62;
              const wy0 = y0 + (shop ? 0.55 : 0.95);
              const wy1 = y0 + 2.6;
              const lit = rng() < 0.78;
              box(
                wallRect(m - half, m + half, -0.06, WALL + 0.06),
                wy0,
                wy1,
                lit ? 'glow' : 'glass',
                lit ? [0xffe7ad, 0xffd27e, 0xfff5d6, 0x9ef5d6, 0xffb8aa, 0xffe08a][Math.floor(rng() * 6)] : 0x3b4d5a,
              );
              box(wallRect(m - half - 0.08, m + half + 0.08, -0.1, 0), wy0 - 0.12, wy0, 'trim');
            }
          }
          if (lv === b.n) box(wallRect(a, c, -0.12, WALL + 0.12), y1, y1 + 0.18, 'trim');
        }
        // Lintels over doors on floors (render only)
        if (isFloor || lv === -1) {
          for (const g of gaps) {
            const r = wallRect(g.a, g.b, 0, WALL);
            const top = lv === -1 ? CELLAR_CEIL : y1;
            const yl = y0 + 2.7;
            if (top > yl) box(r, yl, top, mat, tint);
            if (isFloor) box(wallRect(g.a - 0.1, g.b + 0.1, -0.08, 0), yl - 0.12, yl, 'trim');
          }
        }
      }
      // Cornice band between floors
      if (lv >= 1 && lv <= b.n) {
        for (const s of sides) {
          const r = s === 'x0' ? R(b.x0 - 0.12, b.x0, b.z0 - 0.12, b.z1 + 0.12) : s === 'x1' ? R(b.x1, b.x1 + 0.12, b.z0 - 0.12, b.z1 + 0.12) : s === 'z0' ? R(b.x0, b.x1, b.z0 - 0.12, b.z0) : R(b.x0, b.x1, b.z1, b.z1 + 0.12);
          box(r, L[lv] - 0.32, L[lv] - 0.05, 'trim');
        }
      }
    }

    // Partitions with a door, per floor; rooms and furniture
    const xm = BW_W / 2;
    for (let lv = 0; lv < b.n; lv++) {
      const y0 = L[lv];
      const y1 = L[lv + 1];
      // Cream plaster ceiling under the next slab, open over this floor's stairwell
      const well = linearStairs.find((st) => st.id === `${b.id}-stair-${lv}`);
      for (const p of subtractRects(inner, well ? [well] : [])) box(p, y1 - 0.4, y1 - 0.36, 'plaster', 0xf1e9d6);
      const vd0 = BW_D / 2 - 1.1;
      const vd1 = BW_D / 2 + 1.1;
      for (const [v0, v1] of [
        [WALL, vd0],
        [vd1, BW_D - WALL],
      ]) {
        const r = LR(b, xm - 0.1, xm + 0.1, v0, v1);
        solid(r, y0, y1);
        box(r, y0, y1, 'plaster', 0xe9dfc6);
      }
      box(LR(b, xm - 0.1, xm + 0.1, vd0, vd1), y0 + 2.6, y1, 'plaster', 0xe9dfc6);
      // Nav: partition door + room centres
      const [pwx, pwz] = [X(b, xm - 1.0), Z(b, BW_D / 2)];
      const [pex, pez] = [X(b, xm + 1.0), Z(b, BW_D / 2)];
      const pw = node(pwx, y0, pwz, 'door', `${b.name}, floor ${lv + 1}`);
      const pe = node(pex, y0, pez, 'door', `${b.name}, floor ${lv + 1}`);
      edge(pw, pe);
      levelNode(b, lv, pw);
      levelNode(b, lv, pe);
      b.keepClear.push({ level: lv, rect: LR(b, xm - 2.0, xm + 2.0, BW_D / 2 - 1.6, BW_D / 2 + 1.6) });
      const roomU: Array<[number, number]> = [
        [3.4, xm - 0.3],
        [xm + 0.3, BW_W - 3.4],
      ];
      roomU.forEach(([ru0, ru1], ri) => {
        const ruc = (ru0 + ru1) / 2;
        const lookV = ri === 0 ? -6 : BW_D + 6;
        const label = lv === 0 ? `${b.name}, ground floor` : `${b.name}, room ${lv + 1}${ri === 0 ? 'A' : 'B'}`;
        const rc = node(X(b, ruc), y0, Z(b, BW_D / 2), 'room', label, { look: [X(b, ruc), y0 + 1.7, Z(b, lookV)] });
        levelNode(b, lv, rc);
        b.keepClear.push({ level: lv, rect: LR(b, ruc - 1.2, ruc + 1.2, BW_D / 2 - 1.2, BW_D / 2 + 1.2) });
        // Furniture (floors 2+; ground floors get a lunch counter / desk instead)
        const items: Array<{ u0: number; u1: number; v0: number; v1: number; h0: number; h1: number; mat: DistrictMat; tint?: number; block: boolean }> = [];
        const bedSide = rng() < 0.5 ? 0 : 1;
        if (lv === 0) {
          items.push({ u0: ruc - 1.6, u1: ruc + 1.6, v0: BW_D - 1.6, v1: BW_D - 0.9, h0: 0, h1: 1.05, mat: 'wood', tint: 0x6b3a24, block: true });
          items.push({ u0: ruc - 1.55, u1: ruc + 1.55, v0: BW_D - 1.65, v1: BW_D - 0.85, h0: 1.05, h1: 1.12, mat: 'plaster', tint: 0xf2ead8, block: false });
          items.push({ u0: ruc - 0.22, u1: ruc + 0.22, v0: BW_D - 0.75, v1: BW_D - 0.45, h0: 1.12, h1: 1.5, mat: 'glow', tint: 0xffd890, block: false });
        } else if (ri === bedSide) {
          items.push({ u0: ruc - 1.0, u1: ruc + 1.0, v0: BW_D - 2.6, v1: BW_D - 0.5, h0: 0, h1: 0.55, mat: 'fabric', tint: 0xf3efe6, block: true });
          items.push({ u0: ruc - 1.05, u1: ruc + 1.05, v0: BW_D - 0.55, v1: BW_D - 0.42, h0: 0, h1: 1.15, mat: 'wood', tint: 0x5c3420, block: true });
          items.push({ u0: ruc - 0.95, u1: ruc + 0.95, v0: BW_D - 1.6, v1: BW_D - 1.0, h0: 0.55, h1: 0.62, mat: 'fabric', tint: 0x8c2f2a, block: false });
          items.push({ u0: ruc + 1.3, u1: ruc + 1.75, v0: BW_D - 1.0, v1: BW_D - 0.55, h0: 0, h1: 0.6, mat: 'wood', tint: 0x6b4128, block: true });
          items.push({ u0: ruc + 1.42, u1: ruc + 1.63, v0: BW_D - 0.88, v1: BW_D - 0.67, h0: 0.6, h1: 0.98, mat: 'glow', tint: 0xffd890, block: false });
        } else {
          items.push({ u0: ruc - 0.6, u1: ruc + 0.6, v0: 0.7, v1: 1.6, h0: 0, h1: 0.76, mat: 'wood', tint: 0x6b4128, block: true });
          items.push({ u0: ruc - 0.28, u1: ruc + 0.28, v0: 1.8, v1: 2.35, h0: 0, h1: 0.92, mat: 'wood', tint: 0x2f4a3c, block: true });
          items.push({ u0: ruc + 0.2, u1: ruc + 0.42, v0: 0.95, v1: 1.17, h0: 0.76, h1: 1.15, mat: 'glow', tint: 0xffd890, block: false });
          items.push({ u0: ruc - 1.4, u1: ruc - 0.7, v0: BW_D - 1.6, v1: BW_D - 0.7, h0: 0, h1: 0.85, mat: 'fabric', tint: 0x2f5a52, block: true });
        }
        const clear = b.keepClear.filter((k) => k.level === lv).map((k) => k.rect);
        for (const it of items) {
          const r = LR(b, it.u0, it.u1, it.v0, it.v1);
          if (clear.some((c) => overlaps(r, c, 0.5))) continue;
          box(r, y0 + it.h0, y0 + it.h1, it.mat, it.tint);
          if (it.block) navBlockers.push({ ...r, minY: y0 + it.h0, maxY: y0 + it.h1 });
        }
        // A Hopper parallelogram of sun on the floor under a window
        if (lv > 0 && rng() < 0.6) {
          const sv = ri === 0 ? 1.2 : BW_D - 1.2;
          const r = LR(b, ruc - 0.9, ruc + 0.9, sv - 0.6, sv + 0.6);
          box(r, y0 + 0.02, y0 + 0.03, 'sun');
        }
      });
    }
    // Roof: parapet already built; nav centre + skylight hut
    const roofY = L[b.n];
    const rc = node(X(b, BW_W / 2), roofY, Z(b, BW_D / 2), 'roof', `roof of ${b.name}`, {
      look: [-22, LIGHTHOUSE_LOOK_Y, -29],
    });
    levelNode(b, b.n, rc);
    // Cellar centre
    if (b.basement) {
      const cc = node(X(b, BW_W / 2), CELLAR_Y, Z(b, BW_D / 2), 'cellar', `${b.name} cellar`, {
        look: [X(b, BW_W / 2), CELLAR_Y + 1.5, Z(b, BW_D / 2 + 5)],
      });
      levelNode(b, -1, cc);
      box(LR(b, BW_W / 2 - 1.2, BW_W / 2 + 1.2, 2.0, 3.6), CELLAR_Y, CELLAR_Y + 1.8, 'iron', 0x2b2622);
      box(LR(b, BW_W / 2 - 0.5, BW_W / 2 + 0.5, 3.55, 3.62), CELLAR_Y + 0.5, CELLAR_Y + 1.1, 'glow', 0xff7a36);
      navBlockers.push({ ...LR(b, BW_W / 2 - 1.2, BW_W / 2 + 1.2, 2.0, 3.6), minY: CELLAR_Y, maxY: CELLAR_Y + 1.8 });
      box(LR(b, BW_W / 2 - 0.3, BW_W / 2 + 0.3, BW_D / 2 - 0.3, BW_D / 2 + 0.3), CELLAR_CEIL - 0.15, CELLAR_CEIL, 'glow', 0xffe0a0);
    }
    // All-pairs candidate edges on each level (citizenDays validates them against walls/holes/furniture)
    for (const ids of b.levelNodes.values()) {
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) edge(ids[i], ids[j]);
    }
  }

  // -------------------------------------------------------------------------------------------------------
  // 5. Outer city: instanced kit pieces with box colliders, water towers, park pines, street lamps
  // -------------------------------------------------------------------------------------------------------
  reserved.push({ minX: -63, maxX: 63, minZ: -35, maxZ: 35 }); // hand-built landmark core
  reserved.push({ minX: 18, maxX: 40, minZ: -28, maxZ: -6 }); // helix & landings
  const NATIVE: Record<KitKind, { lx: number; lz: number; h: number }> = {
    walkup: { lx: 9.9, lz: 12, h: 20.6 },
    apartment: { lx: 14, lz: 14, h: 40 },
    decoTower: { lx: 18.2, lz: 18.2, h: 90 },
    decoSpire: { lx: 20.2, lz: 20.2, h: 150 },
    lowrise: { lx: 12.2, lz: 12.2, h: 30 },
  };
  const kit: KitPlacement[] = [];
  const waterTowers: DistrictLayout['waterTowers'] = [];
  const pines: DistrictLayout['pines'] = [];
  const pick = (weights: Array<[KitKind, number]>): KitKind => {
    const total = weights.reduce((s, [, w]) => s + w, 0);
    let r = rng() * total;
    for (const [k, w] of weights) {
      r -= w;
      if (r <= 0) return k;
    }
    return weights[0][0];
  };
  const maxHeightAt = (r: Rect): number => {
    let h = 400;
    for (const c of TRANSIT_CORRIDORS) {
      if (c.id === 'subway' || c.id === 'el') continue;
      if (r.minZ < c.maxZ + 1 && r.maxZ > c.minZ - 1) h = Math.min(h, c.minY - 2);
    }
    // Keep the Atlantic view from Rooms by the Sea (58 m) open toward the east.
    if (r.maxX > 26 && r.minX < 240 && r.maxZ > -40 && r.minZ < 40) h = Math.min(h, 44);
    return h;
  };
  for (const blk of cityBlocks()) {
    const depth = blk.maxZ - blk.minZ;
    // Two frontages per block: the north one faces -Z, the south one faces +Z.
    const fronts: Array<{ facing: 1 | -1; edgeZ: number; maxDepth: number }> =
      depth > 30
        ? [
            { facing: -1, edgeZ: blk.minZ + SIDEWALK_WIDTH, maxDepth: 15 },
            { facing: 1, edgeZ: blk.maxZ - SIDEWALK_WIDTH, maxDepth: 15 },
          ]
        : [
            { facing: -1, edgeZ: blk.minZ + SIDEWALK_WIDTH, maxDepth: depth / 2 - SIDEWALK_WIDTH - 0.6 },
            { facing: 1, edgeZ: blk.maxZ - SIDEWALK_WIDTH, maxDepth: depth / 2 - SIDEWALK_WIDTH - 0.6 },
          ];
    // Out past ~230 m only the frontage facing the centre is built (fog hides the rest; saves triangles).
    const bcx = (blk.minX + blk.maxX) / 2;
    const bcz = (blk.minZ + blk.maxZ) / 2;
    const outer = Math.max(Math.abs(bcx), Math.abs(bcz)) > 230;
    for (const fr of fronts) {
      if (outer && fr.facing === (bcz > 0 ? 1 : -1)) continue;
      let x = blk.minX + SIDEWALK_WIDTH + rng() * 1.5;
      const xEnd = blk.maxX - SIDEWALK_WIDTH;
      while (x < xEnd - 8) {
        const cx0 = x;
        const r = Math.max(Math.abs(blk.minX + blk.maxX) / 2, Math.abs(blk.minZ + blk.maxZ) / 2);
        let kind: KitKind =
          r < 150
            ? pick([
                ['walkup', 0.28],
                ['apartment', 0.17],
                ['decoTower', 0.1],
                ['decoSpire', 0.03],
                ['lowrise', 0.42],
              ])
            : r < 230
              ? pick([
                  ['lowrise', 0.84],
                  ['walkup', 0.08],
                  ['apartment', 0.05],
                  ['decoTower', 0.025],
                  ['decoSpire', 0.005],
                ])
              : pick([
                  ['lowrise', 0.97],
                  ['walkup', 0.03],
                ]);
        let s = 0.85 + rng() * 0.35;
        const nat = NATIVE[kind];
        let sz = s * (0.9 + rng() * 0.2);
        const sx = Math.min(s * (0.9 + rng() * 0.2), fr.maxDepth / nat.lx);
        let wx = nat.lz * sz;
        if (cx0 + wx > xEnd) {
          sz = (xEnd - cx0) / nat.lz;
          wx = xEnd - cx0;
          if (sz < 0.6) break;
        }
        const wz = nat.lx * sx;
        const zFront = fr.edgeZ;
        const rect: Rect = fr.facing === -1 ? R(cx0, cx0 + wx, zFront, zFront + wz) : R(cx0, cx0 + wx, zFront - wz, zFront);
        x = cx0 + wx + 0.4 + rng() * 2.2;
        if (reserved.some((rs) => overlaps(rect, rs, 1))) continue;
        const maxH = maxHeightAt(rect);
        const down: Record<KitKind, KitKind | null> = { decoSpire: 'decoTower', decoTower: 'apartment', apartment: 'walkup', lowrise: 'walkup', walkup: null };
        while (NATIVE[kind].h * s > maxH) {
          const next = down[kind];
          if (!next) {
            s = maxH / NATIVE[kind].h;
            break;
          }
          kind = next;
        }
        const n3 = NATIVE[kind];
        const height = n3.h * s;
        const yaw = fr.facing === 1 ? -Math.PI / 2 : Math.PI / 2;
        kit.push({ kind, x: (rect.minX + rect.maxX) / 2, z: (rect.minZ + rect.maxZ) / 2, yaw, sx: (rect.maxZ - rect.minZ) / n3.lx, sy: s, sz: (rect.maxX - rect.minX) / n3.lz, height, rect });
        solid(rect, 0, height);
        if ((kind === 'walkup' || kind === 'lowrise') && waterTowers.length < 54 && rng() < 0.22) {
          waterTowers.push({ x: (rect.minX + rect.maxX) / 2 + (rng() - 0.5) * 2, y: height, z: (rect.minZ + rect.maxZ) / 2 + (rng() - 0.5) * 2, yaw: rng() * Math.PI });
        }
      }
    }
  }
  // Pines in the station plazas and beside the El spirals (render only)
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const x = sx * (88 + (i % 3) * 7 + rng() * 2);
      const z = -32 + Math.floor(i / 3) * 4.2 + rng();
      pines.push({ x, z, s: 0.7 + rng() * 0.35, yaw: rng() * Math.PI * 2 });
    }
    for (let i = 0; i < 5; i++) pines.push({ x: sx * (106 + i * 5.2), z: 30 + rng() * 2, s: 0.75 + rng() * 0.3, yaw: rng() * Math.PI * 2 });
  }
  // Street lamps along the core avenues and cross streets (sidewalk edge, arm toward the road)
  const lamps: DistrictLayout['lamps'] = [];
  const lampOk = (x: number, z: number) =>
    !openings.some((o) => x > o.minX - 1 && x < o.maxX + 1 && z > o.minZ - 1 && z < o.maxZ + 1) &&
    !spiralStairs.some((sp) => Math.hypot(x - sp.cx, z - sp.cz) < sp.outerR + 1.5);
  for (const a of [-140, -70, 70, 140]) {
    for (const side of [-1, 1]) {
      for (const z of [-84, -21, 21, 84]) {
        const x = a + side * (avenueHalfWidth(a) + 0.6);
        if (lampOk(x, z)) lamps.push({ x, y: L[0], z, yaw: side < 0 ? 0 : Math.PI });
      }
    }
  }
  for (const s of [-42, 42]) {
    for (const side of [-1, 1]) {
      for (const x of [-122, -66, -20, 20, 66, 122]) {
        const z = s + side * (streetHalfWidth(s) + 0.6);
        if (lampOk(x, z)) lamps.push({ x, y: L[0], z, yaw: side < 0 ? -Math.PI / 2 : Math.PI / 2 });
      }
    }
  }

  // Island seawall (keeps walkers on the plate)
  const E = CITY_HALF;
  for (const r of [R(-E - 0.6, E + 0.6, -E - 0.6, -E), R(-E - 0.6, E + 0.6, E, E + 0.6), R(-E - 0.6, -E, -E, E), R(E, E + 0.6, -E, E)]) {
    solid(r, -1, 1.2);
    box(r, -1.6, 1.2, 'granite', 0x8d887c);
  }

  // Uniqueness sanity
  const ids = new Set<string>();
  for (const d of decks) {
    if (ids.has(d.id)) throw new Error(`district: duplicate deck id ${d.id}`);
    ids.add(d.id);
  }

  return {
    decks,
    linearStairs,
    spiralStairs,
    solids,
    openings,
    boxes,
    navNodes,
    navEdges,
    navBlockers,
    kit,
    waterTowers,
    pines,
    lamps,
    buildings: blds.map((b) => ({
      id: b.id,
      name: b.name,
      rect: R(b.x0, b.x1, b.z0, b.z1),
      floors: b.n,
      levels: L.slice(0, b.n + 1),
      basement: b.basement,
    })),
    reserved,
    stats: {
      enterableBuildings: blds.length,
      bridges: bridgeCount,
      tunnels: tunnelCount,
      stairs: linearStairs.length + spiralStairs.length,
      fireEscapes: fireEscapeCount,
      kitBuildings: kit.length,
      subwayStations: SUBWAY_STATION_X.length,
      elStations: EL_STATION_X.length,
    },
  };
}

const LIGHTHOUSE_LOOK_Y = 184;

/** The generated city (deterministic, built once when the module loads). */
export const DISTRICT: DistrictLayout = generateDistrict();

/** Enterable building containing (x, z), if any. */
export function districtBuildingAt(x: number, z: number): DistrictBuilding | null {
  for (const b of DISTRICT.buildings) {
    if (x >= b.rect.minX && x <= b.rect.maxX && z >= b.rect.minZ && z <= b.rect.maxZ) return b;
  }
  return null;
}
