import { NO_GROUND } from '@portalverse/core/rooms/kit';
import { DISTRICT, HELIX, mulberry32, type NavEdge, type NavNode, type PlaceKind } from './district';
import { LANDMARKS, SPIRAL_STAIRS, bodyHitsSolid, groundHeight, stationHeight, type SpiralStair } from './terrain';

/**
 * A DAY IN THE LIFE OF A CITIZEN (idle "book-wander" routes).
 *
 * `pickCitizenDay(seed, from?)` returns one Hopper character and one continuous walk through the whole
 * interconnected city: sidewalks, lobbies, interior stairs, skybridges, fire escapes, cellars, tiled passages,
 * subway platforms, the El, the Helix and the lighthouse. The route is a graph search over a navigation graph
 * whose every edge has been walked with the room's own `stationHeight` (and checked against every solid wall
 * and piece of furniture), so `path` is a list of feet positions <= 1.5 m apart that a player could really walk.
 */

export interface CitizenBeat {
  /** Index into `path` where this beat should be shown. */
  index: number;
  text: string;
  /** Optional point of interest for the camera to glance toward. */
  look?: [number, number, number];
}

export interface CitizenDay {
  name: string;
  role: string;
  summary: string;
  /** Feet positions, consecutive points <= 1.5 m apart, one continuous walkable route. */
  path: Array<[number, number, number]>;
  beats: CitizenBeat[];
}

// ---------------------------------------------------------------------------------------------------------
// Navigation graph
// ---------------------------------------------------------------------------------------------------------

interface GEdge {
  a: number;
  b: number;
  /** Polyline from a to b inclusive (expected feet heights). */
  pts: Array<[number, number, number]>;
  len: number;
}

export interface CitizenNavGraph {
  nodes: NavNode[];
  edges: GEdge[];
  adj: Array<Array<{ to: number; e: number }>>;
  /** Node ids of the largest connected component. */
  main: number[];
  inMain: Uint8Array;
  candidateEdges: number;
}

const DIST_STEP = 0.45;

/** Walk a polyline with the room's terrain function; true when the feet never leave the expected surface. */
function walkable(pts: ReadonlyArray<readonly [number, number, number]>): boolean {
  let y = pts[0][1];
  const h0 = stationHeight(pts[0][0], pts[0][2], y + 0.05);
  if (h0 === NO_GROUND || Math.abs(h0 - y) > 0.2) return false;
  y = h0;
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, y0, z0] = pts[k];
    const [x1, y1, z1] = pts[k + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(len / DIST_STEP));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      const ey = y0 + (y1 - y0) * t;
      const h = stationHeight(x, z, y);
      if (h === NO_GROUND || Math.abs(h - ey) > 0.2) return false;
      y = h;
      if (bodyHitsSolid(x, y, z, 0.3, 1.7)) return false;
      if (hitsBlocker(x, y, z)) return false;
    }
  }
  return true;
}

function hitsBlocker(x: number, y: number, z: number): boolean {
  for (const b of DISTRICT.navBlockers) {
    if (x > b.minX - 0.35 && x < b.maxX + 0.35 && z > b.minZ - 0.35 && z < b.maxZ + 0.35 && y + 1.7 > b.minY && y < b.maxY - 0.05) {
      return true;
    }
  }
  return false;
}

function spiralVia(sp: SpiralStair, f0: number, f1: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  const total = sp.turns * Math.PI * 2;
  const mid = (sp.innerR + sp.outerR) / 2;
  const n = Math.max(2, Math.ceil(Math.abs(f1 - f0) * Math.abs(sp.turns) * 28));
  for (let i = 0; i <= n; i++) {
    const f = f0 + ((f1 - f0) * i) / n;
    const ang = sp.startAngle + total * f;
    out.push([sp.cx + Math.cos(ang) * mid, sp.startY + (sp.endY - sp.startY) * f, sp.cz + Math.sin(ang) * mid]);
  }
  return out;
}

/** Point just off the spiral at the given fraction (radially outward, on the landing). */
function spiralExit(sp: SpiralStair, f: number, r: number): [number, number, number] {
  const ang = sp.startAngle + sp.turns * Math.PI * 2 * f;
  return [sp.cx + Math.cos(ang) * r, sp.startY + (sp.endY - sp.startY) * f, sp.cz + Math.sin(ang) * r];
}

interface Builder {
  nodes: NavNode[];
  edges: NavEdge[];
  add: (x: number, y: number, z: number, kind: PlaceKind, label: string, extra?: Partial<Pick<NavNode, 'look' | 'attach'>>) => number;
  link: (a: number, b: number, via?: Array<[number, number, number]>) => void;
}

/** Nodes and edges through the hand-built landmarks (concourse, old stairs, Helix, sea rooms, lighthouse). */
function addHandNetwork(g: Builder): void {
  const { add, link } = g;
  const spiral = (id: string) => SPIRAL_STAIRS.find((s) => s.id === id)!;
  // 8th Street IND concourse (Sub-1)
  const cCenter = add(2, -4.2, -11, 'station', '8th Street IND platform', { look: [-40, -2.6, -18.5] });
  const cMidE = add(12, -4.2, 5, 'station', '8th Street concourse');
  const cMidW = add(-18, -4.2, 5, 'station', '8th Street concourse');
  const cBoilerTop = add(-2, -4.2, 11.2, 'stair', 'boiler vault stairs');
  const cNeBottom = add(13.9, -4.2, -22.9, 'stair', 'IND stairs');
  const cSwBottom = add(-13.9, -4.2, 7.2, 'stair', 'IND stairs');
  const cEastWing = add(5, -4.2, 24, 'station', '8th Street concourse, east wing');
  const concourse = [cCenter, cMidE, cMidW, cBoilerTop, cNeBottom, cSwBottom, cEastWing];
  // District passage ends that open into the concourse
  for (const n of g.nodes) {
    if (n.kind === 'station' && n.label === '8th Street concourse' && n.y < -4) concourse.push(n.id);
  }
  for (let i = 0; i < concourse.length; i++) for (let j = i + 1; j < concourse.length; j++) link(concourse[i], concourse[j]);
  // Street stairs into the concourse
  const neTop = add(5.0, 0.14, -22.9, 'street', 'IND entrance at Greenwich Avenue', { attach: { axis: 'x', dir: -1 } });
  link(neTop, cNeBottom, [
    [5.8, 0.14, -22.9],
    [13.0, -4.2, -22.9],
  ]);
  const swTop = add(-5.0, 0.14, 7.2, 'street', 'IND entrance by the New York Movie', { attach: { axis: 'x', dir: 1 } });
  link(swTop, cSwBottom, [
    [-5.8, 0.14, 7.2],
    [-13.0, -4.2, 7.2],
  ]);
  // Boiler vault
  const vBottom = add(-2, -8.4, 21.2, 'stair', 'boiler vault stairs');
  link(cBoilerTop, vBottom, [
    [-2, -4.2, 12.0],
    [-2, -8.4, 20.4],
  ]);
  const vault = add(-3.2, -8.4, 24.5, 'landmark', 'the steam & coal boiler vault', { look: [-5.8, -7.4, 16.4] });
  link(vBottom, vault);
  // Subway well-spiral: Sub-2 -> Sub-1 -> street (stops at the same angle each turn)
  const well = spiral('subway-well-spiral');
  const span = well.endY - well.startY;
  const fSub1 = (-4.2 - well.startY) / span;
  const fStreet = (0.14 - well.startY) / span;
  const wSub2 = add(...spiralExit(well, 0, 5.45), 'stair', 'the iron well-spiral');
  const wSub1 = add(...spiralExit(well, fSub1, 5.45), 'stair', 'the iron well-spiral');
  const wStreet = add(...spiralExit(well, fStreet, 5.45), 'street', 'the iron well-spiral grate', { attach: { axis: 'x', dir: 1 } });
  link(wSub2, wSub1, [spiralExit(well, 0, 2.85), ...spiralVia(well, 0, fSub1), spiralExit(well, fSub1, 2.85)]);
  link(wSub1, wStreet, [spiralExit(well, fSub1, 2.85), ...spiralVia(well, fSub1, fStreet), spiralExit(well, fStreet, 2.85)]);
  link(wSub2, vault);
  link(wSub1, cEastWing);
  // Chop Suey parlor (2F)
  const csBottom = add(-16.8, 0.14, -6.0, 'street', 'stairs up to the Chop Suey parlor', { attach: { axis: 'z', dir: 1 } });
  const csTop = add(-16.8, 4.4, -16.6, 'stair', 'Chop Suey stairs');
  link(csBottom, csTop, [
    [-16.8, 0.14, -6.8],
    [-16.8, 4.4, -15.8],
  ]);
  const csCorner = add(-13.5, 4.4, -16.4, 'landmark', 'the Chop Suey tea parlor');
  const csTable = add(-9.0, 4.4, -12.9, 'landmark', 'the Chop Suey tea parlor', { look: [-11.4, 5.4, -11.6] });
  link(csTop, csCorner);
  link(csCorner, csTable);
  const skyE = add(13.5, 4.4, -12.6, 'bridge', 'the little skybridge over Greenwich Avenue', { look: [0, 2, 30] });
  link(csTable, skyE);
  // Early Sunday Morning roof (2F stair 8.8..17.2 -> 2F landing 17.2..18.6 -> 3F stair 18.6..25.8)
  const esBottom = add(16.9, 0.14, 8.0, 'street', 'the Early Sunday stair', { attach: { axis: 'z', dir: -1 } });
  const esTop = add(16.9, 8.6, 26.6, 'stair', 'Early Sunday stairs');
  link(esBottom, esTop, [
    [16.9, 0.14, 8.8],
    [16.9, 4.4, 17.2],
    [16.9, 4.4, 18.6],
    [16.9, 8.6, 25.8],
  ]);
  const esTurn = add(14.5, 8.6, 26.6, 'roof', 'the Early Sunday atelier roof');
  const esRoof = add(11.5, 8.6, 16, 'roof', 'the Early Sunday atelier roof', { look: [-10.4, 2.5, -10.8] });
  link(esTop, esTurn);
  link(esTurn, esRoof);
  // Street landmarks
  add(-5.3, 0.14, -9.5, 'landmark', 'the window of Phillies diner', { attach: { axis: 'x', dir: 1 }, look: [-10.4, 1.4, -10.8] });
  add(6.0, 0.14, 15.6, 'landmark', 'the Early Sunday shopfronts', { attach: { axis: 'x', dir: -1 }, look: [11, 3, 15.6] });
  add(-5.3, 0.14, 13.8, 'landmark', 'the New York Movie marquee', { attach: { axis: 'x', dir: 1 }, look: [-11, 3.5, 13.8] });
  add(6.0, 0.14, -14, 'landmark', 'the Mobilgas pumps', { attach: { axis: 'x', dir: -1 }, look: [11.2, 1.6, -14.2] });
  // The Art Deco Helix: street -> El (16 m) -> Rooms by the Sea (58 m)
  const helix = spiral('art-deco-helix');
  const hSpan = helix.endY - helix.startY;
  const fEl = (16 - helix.startY) / hSpan;
  const hStreet = add(...spiralExit(helix, 0, 6.2), 'street', 'the foot of the brass Helix', { attach: { axis: 'z', dir: 1 } });
  const hEl = add(...spiralExit(helix, fEl, 5.6), 'el', 'the Helix landing at the El');
  const hSea = add(...spiralExit(helix, 1, 6.2), 'sky', 'the top of the brass Helix');
  const midH = (helix.innerR + helix.outerR) / 2;
  link(hStreet, hEl, [spiralExit(helix, 0, midH), ...spiralVia(helix, 0, fEl), spiralExit(helix, fEl, midH)]);
  link(hEl, hSea, [spiralExit(helix, fEl, midH), ...spiralVia(helix, fEl, 1), spiralExit(helix, 1, midH)]);
  const catwalkA = add(25, 16, -13.6, 'el', 'the El catwalk');
  const catwalk = add(23.5, 16, -8, 'el', 'the El catwalk');
  link(hEl, catwalkA);
  link(catwalkA, catwalk);
  const elPlat = add(15, 16, -5.5, 'el', 'the Third Avenue El at 14th Street', { look: [-60, 17, -2] });
  link(catwalk, elPlat);
  // Rooms by the Sea and the coastal boardwalk
  const seaDoor = add(23.2, 58, -4.5, 'sky', 'the open door of Rooms by the Sea', { look: [120, 57.6, -4.5] });
  const seaTurn = add(25.5, 58, -14, 'sky', 'the Helix summit landing');
  const seaRoom = add(15, 58, -4.5, 'landmark', 'Rooms by the Sea', { look: [120, 57.6, -4.5] });
  link(hSea, seaTurn);
  link(seaTurn, seaDoor);
  link(seaDoor, seaRoom);
  const board1 = add(13, 58, -17, 'sky', 'the cedar boardwalk');
  const board2 = add(12, 58, -21, 'sky', 'the cedar boardwalk');
  const terraceN = add(15, 58, -14.2, 'sky', 'the sunlit terrace');
  link(seaTurn, terraceN);
  link(terraceN, board1);
  link(board1, board2);
  // Lighthouse spiral: 58 -> 115 (penthouse) -> 165 (belvedere)
  const lhs = spiral('lighthouse-spiral');
  const lSpan = lhs.endY - lhs.startY;
  const fPent = (115 - lhs.startY) / lSpan;
  const lBase = add(...spiralExit(lhs, 0, 6.4), 'sky', 'the foot of the lighthouse stair');
  const lPent = add(...spiralExit(lhs, fPent, 6.4), 'stair', 'the lighthouse stair');
  const lTop = add(...spiralExit(lhs, 1, 6.4), 'sky', 'the lighthouse belvedere');
  const midL = (lhs.innerR + lhs.outerR) / 2;
  link(board2, lBase);
  link(lBase, lPent, [spiralExit(lhs, 0, midL), ...spiralVia(lhs, 0, fPent), spiralExit(lhs, fPent, midL)]);
  link(lPent, lTop, [spiralExit(lhs, fPent, midL), ...spiralVia(lhs, fPent, 1), spiralExit(lhs, 1, midL)]);
  const p1 = add(-24, 115, -31, 'sky', 'the penthouse gallery');
  const p2 = add(-10, 115, -31, 'sky', 'the penthouse gallery');
  const pent = add(-9, 115, -20, 'landmark', 'the Art Deco penthouse atelier', { look: [-17, 117, -29.8] });
  link(lPent, p1);
  link(p1, p2);
  link(p2, pent);
  const belv = add(-11, 165, -18, 'landmark', 'the Cape Cod lighthouse belvedere', { look: [-22, 184, -29] });
  link(lTop, belv);
}

/** Street lanes over the core grid (on the road beside the curb for Greenwich Ave & 14th St). */
const LANE_AVENUES: ReadonlyArray<number> = [-140, -70, 0, 70, 140];
const LANE_STREETS: ReadonlyArray<number> = [-126, -84, -42, 0, 42, 84, 126];
const avenueLaneOffset = (a: number) => (a === 0 ? 3.5 : 7.5);
const streetLaneOffset = (s: number) => (s === 0 ? 5.0 : 6.9);

function buildLanes(g: Builder): void {
  const xLanes = LANE_AVENUES.flatMap((a) => [a - avenueLaneOffset(a), a + avenueLaneOffset(a)]);
  const zLanes = LANE_STREETS.flatMap((s) => [s - streetLaneOffset(s), s + streetLaneOffset(s)]);
  const zMin = Math.min(...zLanes);
  const zMax = Math.max(...zLanes);
  const xMin = Math.min(...xLanes);
  const xMax = Math.max(...xLanes);
  // Points along each lane: coordinate -> node id
  const xLanePts = new Map<number, Map<number, number>>();
  const zLanePts = new Map<number, Map<number, number>>();
  const pointOn = (axis: 'x' | 'z', lane: number, t: number): number => {
    const table = axis === 'x' ? xLanePts : zLanePts;
    let m = table.get(lane);
    if (!m) table.set(lane, (m = new Map()));
    for (const [k, id] of m) if (Math.abs(k - t) < 0.3) return id;
    const x = axis === 'x' ? lane : t;
    const z = axis === 'x' ? t : lane;
    const id = g.add(x, groundHeight(x, z), z, 'street', 'the street');
    m.set(t, id);
    return id;
  };
  // Intersections are shared between an x lane and a z lane.
  for (const lx of xLanes) {
    for (const lz of zLanes) {
      const id = pointOn('x', lx, lz);
      let m = zLanePts.get(lz);
      if (!m) zLanePts.set(lz, (m = new Map()));
      m.set(lx, id);
    }
  }
  // Attach requests
  const attachTargets = g.nodes.filter((n) => n.attach);
  for (const n of attachTargets) {
    const { axis, dir } = n.attach!;
    if (axis === 'z') {
      const cands = zLanes.filter((lz) => (lz - n.z) * dir > 0 && Math.abs(lz - n.z) < 30).sort((p, q) => Math.abs(p - n.z) - Math.abs(q - n.z));
      if (!cands.length || n.x < xMin || n.x > xMax) continue;
      g.link(n.id, pointOn('z', cands[0], n.x));
    } else {
      const cands = xLanes.filter((lx) => (lx - n.x) * dir > 0 && Math.abs(lx - n.x) < 30).sort((p, q) => Math.abs(p - n.x) - Math.abs(q - n.x));
      if (!cands.length || n.z < zMin || n.z > zMax) continue;
      g.link(n.id, pointOn('x', cands[0], n.z));
    }
  }
  // Chain each lane
  for (const [lane, m] of xLanePts) {
    const pts = [...m.entries()].sort((p, q) => p[0] - q[0]);
    for (let i = 0; i < pts.length - 1; i++) {
      const [z0, a] = pts[i];
      const [z1, b] = pts[i + 1];
      // Greenwich Avenue lanes never pass through the portals at z = ±36.25.
      if (Math.abs(lane) < 5 && ((z0 < 36.25 && z1 > 36.25) || (z0 < -36.25 && z1 > -36.25))) continue;
      g.link(a, b);
    }
  }
  for (const [, m] of zLanePts) {
    const pts = [...m.entries()].sort((p, q) => p[0] - q[0]);
    for (let i = 0; i < pts.length - 1; i++) g.link(pts[i][1], pts[i + 1][1]);
  }
}

let GRAPH: CitizenNavGraph | null = null;
let BUILD: Generator<void, CitizenNavGraph, void> | null = null;

function* buildGraph(): Generator<void, CitizenNavGraph, void> {
  const nodes: NavNode[] = DISTRICT.navNodes.map((n) => ({ ...n }));
  const raw: NavEdge[] = DISTRICT.navEdges.slice();
  const g: Builder = {
    nodes,
    edges: raw,
    add(x, y, z, kind, label, extra = {}) {
      const id = nodes.length;
      nodes.push({ id, x, y, z, kind, label, ...extra });
      return id;
    },
    link(a, b, via) {
      raw.push({ a, b, via });
    },
  };
  addHandNetwork(g);
  buildLanes(g);
  yield;

  const edges: GEdge[] = [];
  const adj: CitizenNavGraph['adj'] = nodes.map(() => []);
  let work = 0;
  for (const e of raw) {
    const A = nodes[e.a];
    const B = nodes[e.b];
    const pts: Array<[number, number, number]> = [[A.x, A.y, A.z], ...(e.via ?? []), [B.x, B.y, B.z]];
    const fwdOk = walkable(pts);
    const backOk = fwdOk && walkable(pts.slice().reverse());
    let len = 0;
    for (let i = 0; i < pts.length - 1; i++) len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]);
    work += len;
    if (fwdOk && backOk) {
      const id = edges.length;
      edges.push({ a: e.a, b: e.b, pts, len });
      adj[e.a].push({ to: e.b, e: id });
      adj[e.b].push({ to: e.a, e: id });
    }
    if (work > 400) {
      work = 0;
      yield;
    }
  }
  // Largest connected component
  const comp = new Int32Array(nodes.length).fill(-1);
  let best = -1;
  let bestSize = 0;
  let c = 0;
  for (let s = 0; s < nodes.length; s++) {
    if (comp[s] !== -1) continue;
    const stack = [s];
    comp[s] = c;
    let size = 0;
    while (stack.length) {
      const u = stack.pop()!;
      size++;
      for (const { to } of adj[u]) {
        if (comp[to] === -1) {
          comp[to] = c;
          stack.push(to);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      best = c;
    }
    c++;
  }
  const inMain = new Uint8Array(nodes.length);
  const main: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (comp[i] === best) {
      inMain[i] = 1;
      main.push(i);
    }
  }
  return { nodes, edges, adj, main, inMain, candidateEdges: raw.length };
}

/** The validated citizen navigation graph (built once; ~0.1 s the first time). */
export function getCitizenNavGraph(): CitizenNavGraph {
  if (GRAPH) return GRAPH;
  BUILD ??= buildGraph();
  for (;;) {
    const r = BUILD.next();
    if (r.done) {
      GRAPH = r.value;
      BUILD = null;
      return GRAPH;
    }
  }
}

/** Build the graph in small slices (call during mount with `ctx.breathe` so the first idle day doesn't hitch). */
export async function warmCitizenDays(breathe: () => Promise<void>): Promise<void> {
  if (GRAPH) return;
  BUILD ??= buildGraph();
  for (;;) {
    const r = BUILD.next();
    if (r.done) {
      GRAPH = r.value;
      BUILD = null;
      return;
    }
    await breathe();
  }
}

// ---------------------------------------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------------------------------------

function dijkstra(g: CitizenNavGraph, src: number, dst: number): number[] | null {
  const n = g.nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prevE = new Int32Array(n).fill(-1);
  const heap: Array<[number, number]> = [[0, src]];
  dist[src] = 0;
  const push = (d: number, v: number) => {
    heap.push([d, v]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, u] = pop();
    if (d > dist[u]) continue;
    if (u === dst) break;
    for (const { to, e } of g.adj[u]) {
      const nd = d + g.edges[e].len;
      if (nd < dist[to]) {
        dist[to] = nd;
        prevE[to] = e;
        push(nd, to);
      }
    }
  }
  if (!Number.isFinite(dist[dst])) return null;
  const route: number[] = [];
  let v = dst;
  while (v !== src) {
    const e = prevE[v];
    route.push(e);
    const E = g.edges[e];
    v = E.a === v ? E.b : E.a;
  }
  return route.reverse();
}

// ---------------------------------------------------------------------------------------------------------
// Citizens
// ---------------------------------------------------------------------------------------------------------

type Destination = 'room' | 'roof' | 'bridge' | 'tunnel' | 'cellar' | 'station' | 'el' | 'fire-escape' | 'landmark' | 'sky' | 'street';

interface Persona {
  name: string;
  role: string;
  summary: string;
  itinerary: Destination[];
  open: string;
  close: string;
  lines: Partial<Record<Destination, string[]>>;
}

const PERSONAS: ReadonlyArray<Persona> = [
  {
    name: 'Ruth Calloway',
    role: 'usherette at the Sheridan picture house',
    summary: 'Between the matinee and the late show she has two hours and nowhere in particular to be.',
    itinerary: ['landmark', 'room', 'bridge', 'station', 'roof', 'street'],
    open: 'Ruth folds her flashlight into her coat pocket. The marquee bulbs are still warm.',
    close: 'Back under the marquee. She smooths her uniform and goes in to stand beside the drapes.',
    lines: {
      room: ['In {place} someone has left a lamp on for nobody. Ruth stands in the doorway a while.'],
      bridge: ['On {place} the wind smells of popcorn and rain. Below, the cabs move like slow fish.'],
      landmark: ['At {place} she watches the light the way she watches the screen: without quite following the story.'],
    },
  },
  {
    name: 'Walter Brandt',
    role: 'night clerk at the Hotel Mayfair',
    summary: 'He walks the long way home every morning so the day can start without him.',
    itinerary: ['room', 'fire-escape', 'tunnel', 'station', 'bridge', 'roof'],
    open: 'Walter signs the register for the last time tonight and steps out into the grey.',
    close: 'His key turns. The room is exactly as he left it, which is the trouble.',
    lines: {
      room: ['{place}: a made bed, a closed suitcase, a window full of the building opposite.'],
      tunnel: ['The tiles in {place} sweat a little. His footsteps arrive a moment after he does.'],
      'fire-escape': ['From {place} he counts the lit windows across the way. Eleven. Then ten.'],
    },
  },
  {
    name: 'Edith Moran',
    role: 'stenographer, eleventh floor, working late',
    summary: 'The filing is finished. She takes the stairs instead of the elevator, all the way through the city.',
    itinerary: ['room', 'bridge', 'room', 'roof', 'el', 'street'],
    open: 'Edith slides the last folder into the cabinet. The drawer closes like a held breath.',
    close: 'She waits under a streetlamp, hat brim tilted, as if someone might still come.',
    lines: {
      room: ['In {place} the desk lamp makes a small warm country of the blotter.', 'A green shade, a chair turned slightly away. {place} keeps its own counsel.'],
      bridge: ['Crossing {place}, she sees her own reflection walking beside her in the glass.'],
      el: ['At {place} the rails hum before the train is even in sight.'],
    },
  },
  {
    name: 'Gus Petrakis',
    role: 'attendant at the Mobilgas station',
    summary: 'No cars since nine. He locks the pumps and goes to see the city he only ever watches drive past.',
    itinerary: ['landmark', 'street', 'station', 'tunnel', 'cellar', 'bridge'],
    open: 'Gus wipes his hands on a red rag and turns the pump globes down to a glow.',
    close: 'The pines behind the station have gone black. He switches the sign back on for no one.',
    lines: {
      station: ['{place}: a bench, a timetable, a man asleep sitting up.'],
      cellar: ['In {place} the boiler ticks like a car cooling in the dark.'],
      street: ['On {place} the asphalt still holds the day’s warmth.'],
    },
  },
  {
    name: 'Sam Kowalski',
    role: 'counterman at Phillies diner',
    summary: 'His shift ends at dawn. Before he goes home he walks the routes his regulars take to get to him.',
    itinerary: ['landmark', 'tunnel', 'station', 'room', 'bridge', 'street'],
    open: 'Sam stacks the cups, rinses the urn, and looks once more at the empty stools.',
    close: 'The diner glows green on the corner. From outside it looks like somewhere you could stay.',
    lines: {
      landmark: ['{place}. From out here the light looks like a held note.'],
      room: ['In {place} someone sits at a table with both hands around a cup that has gone cold.'],
      tunnel: ['{place} runs straight and lit and empty, like a counter after closing.'],
    },
  },
  {
    name: 'June Halloran',
    role: "the lighthouse keeper's niece, in town for a week",
    summary: 'She climbs everything. The city, to her, is just a cliff with more windows.',
    itinerary: ['sky', 'roof', 'bridge', 'landmark', 'el', 'roof'],
    open: 'June laces her shoes tight. Somewhere above the rooftops the lamp is turning.',
    close: 'Up high again. The beam passes over her, over the water, over everyone, and doesn’t stop.',
    lines: {
      sky: ['From {place} the sea is a flat bright plate and the city leans toward it.', 'At {place} the wind is the same wind as at home.'],
      roof: ['On {place} the water tank creaks. Laundry nobody took in moves like a slow flag.'],
      bridge: ['{place} sways a little. She likes it better for that.'],
    },
  },
  {
    name: 'Marian Teller',
    role: 'telephone operator, switchboard four',
    summary: 'She spends all night connecting strangers. On her break she connects the city to itself.',
    itinerary: ['station', 'tunnel', 'cellar', 'room', 'bridge', 'landmark'],
    open: 'Marian unplugs her headset. In her ear the silence keeps ringing.',
    close: 'She sits at the automat window with a cup of coffee and her gloves still on.',
    lines: {
      room: ['{place}: a radiator, a coat on a hook, a telephone that doesn’t ring.'],
      tunnel: ['{place} hums like a line left open.'],
      station: ['At {place} the clock above the platform is three minutes fast. Everyone forgives it.'],
    },
  },
  {
    name: 'Frank Delaney',
    role: 'motorman on the Ninth Avenue El',
    summary: 'He has seen every lit window from the track. Tonight he walks past them at their own height.',
    itinerary: ['el', 'bridge', 'fire-escape', 'room', 'station', 'street'],
    open: 'Frank hangs up his cap in the dispatcher’s shed and steps out onto the platform boards.',
    close: 'A train goes over. He looks up at it the way you look at your own house from the street.',
    lines: {
      el: ['At {place} the girders tick as they cool. He knows every one by its sound.'],
      'fire-escape': ['From {place} a woman in a slip reads by the window, the way they always do from the train.'],
      bridge: ['{place}: the same height as the El, but nothing moving. It feels like a mistake.'],
    },
  },
  {
    name: 'Clara Beaumont',
    role: 'chambermaid at the Hotel by a Railroad',
    summary: 'She knows the city by its unmade beds. Tonight she goes to look at it awake.',
    itinerary: ['room', 'room', 'bridge', 'roof', 'tunnel', 'street'],
    open: 'Clara drops the last towel in the cart and leaves the master key on its hook.',
    close: 'She sits on the edge of her own bed, shoes still on, light still off.',
    lines: {
      room: ['In {place} the sun has laid a pale yellow rug on the floor, and nobody walks on it.', '{place}: the bed made with hospital corners, the window open an inch.'],
      roof: ['On {place} the chimneys stand around like guests who arrived too early.'],
    },
  },
  {
    name: 'Harold Wiese',
    role: 'bookkeeper, Office in a Small City',
    summary: 'Every column balanced. He walks so his mind can stop adding.',
    itinerary: ['room', 'bridge', 'roof', 'el', 'station', 'cellar'],
    open: 'Harold caps his fountain pen and lines it up with the edge of the ledger.',
    close: 'Down in the cellar the boiler breathes. He finds it companionable.',
    lines: {
      room: ['{place}: a desk under a high window, the light falling across it like a ruler.'],
      roof: ['On {place} he can see three clocks. They disagree, politely.'],
      cellar: ['{place} smells of coal and paper. He feels, briefly, accounted for.'],
    },
  },
  {
    name: 'Rose Abbott',
    role: 'cashier at the Sunlight Cafeteria',
    summary: 'She opens at six. She walks the city at five, before the first customers, to be the first customer of the day.',
    itinerary: ['cellar', 'tunnel', 'station', 'room', 'fire-escape', 'roof'],
    open: 'Rose lets herself out of the cafeteria cellar with the bread delivery still unopened.',
    close: 'Back behind the register. The sunlight arrives exactly on time and sits down at table six.',
    lines: {
      station: ['{place}: the first train’s headlamp appears in the tunnel like a thought.'],
      'fire-escape': ['From {place} she watches a man shave in the window opposite. He doesn’t look up.'],
      room: ['{place} is so quiet she can hear the light come in.'],
    },
  },
  {
    name: 'Ezra Lind',
    role: 'night watchman for the Approaching a City lofts',
    summary: 'His rounds go everywhere: under the streets, over them, through every door he has a key for.',
    itinerary: ['cellar', 'tunnel', 'station', 'bridge', 'roof', 'fire-escape'],
    open: 'Ezra checks his keys, then checks them again. The ring is heavier than the lock it opens.',
    close: 'Rounds done. He clocks the time on the card and the city goes on not needing him.',
    lines: {
      tunnel: ['{place}: the lamps make islands, and he walks from one to the next.'],
      roof: ['On {place} he can see the whole route he has just walked, and none of the people.'],
      cellar: ['In {place} the boiler door is warm to the hand.'],
    },
  },
];

const GENERIC: Record<Destination, string[]> = {
  room: ['{place}: a chair, a lamp, a window. Nothing else needed, nothing else offered.', 'In {place} the light from outside does all the talking.'],
  roof: ['On {place} the water tanks stand like patient animals.', '{place}: tar paper, a parapet, the whole sky with nobody in it.'],
  bridge: ['{place} hangs in the air between two lives.', 'Halfway along {place} the street below goes completely silent.'],
  tunnel: ['{place}: white tile, green trim, a long reflection of a lamp.', 'In {place} every footstep comes back changed.'],
  cellar: ['{place} is warm, low and smells of coal.', 'In {place} the pipes knock softly, like someone too polite to come in.'],
  station: ['{place}: one bench, one clock, one person waiting.', 'At {place} the wind of a train that hasn’t come yet moves the newspapers.'],
  el: ['At {place} the rails hold the last of the light.', '{place}: iron, rivets, the city at second-storey height.'],
  'fire-escape': ['From {place} the next building is close enough to touch, and miles away.', '{place}: iron slats, a geranium in a coffee tin, the open window.'],
  landmark: ['{place}, exactly as it always is, which is somehow the point.', 'At {place} the light has been waiting all evening.'],
  sky: ['From {place} the city is a model of itself.', '{place}: the sea on one side, the avenues on the other, and wind between.'],
  street: ['On {place} a car passes with its headlights off.', '{place}: wet asphalt, one lamp, one shadow walking under it.'],
};

const KIND_OF: Record<PlaceKind, Destination | null> = {
  street: 'street',
  room: 'room',
  roof: 'roof',
  stair: null,
  bridge: 'bridge',
  tunnel: 'tunnel',
  cellar: 'cellar',
  station: 'station',
  el: 'el',
  'fire-escape': 'fire-escape',
  landmark: 'landmark',
  sky: 'sky',
  door: null,
};

const DIN = LANDMARKS.nighthawksDiner;
function defaultLook(n: NavNode): [number, number, number] {
  if (n.look) return n.look;
  switch (n.kind) {
    case 'roof':
    case 'sky':
      return [-22, 184, -29];
    case 'station':
    case 'tunnel':
    case 'cellar':
      return [n.x + (n.x > 0 ? -30 : 30), n.y + 1.5, n.z];
    case 'el':
      return [n.x - 40, n.y + 2, -2];
    case 'bridge':
      return [HELIX.cx, 40, HELIX.cz];
    default:
      return [DIN.x, 1.8, DIN.z];
  }
}

const STEP = 1.0;

/** Seeded, different-every-seed day for a citizen; starts at the graph node nearest `from` when given. */
export function pickCitizenDay(seed: number, from?: [number, number, number]): CitizenDay {
  const g = getCitizenNavGraph();
  const rng = mulberry32((seed * 2654435761) >>> 0 || 1);
  const persona = PERSONAS[((Math.floor(seed) % PERSONAS.length) + PERSONAS.length) % PERSONAS.length];
  const main = g.main;

  // Start
  let start: number;
  if (from) {
    let best = main[0];
    let bestD = Infinity;
    for (const id of main) {
      const n = g.nodes[id];
      const d = (n.x - from[0]) ** 2 + ((n.y - from[1]) * 3) ** 2 + (n.z - from[2]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    start = best;
  } else {
    const first = persona.itinerary[0];
    const pool = main.filter((id) => KIND_OF[g.nodes[id].kind] === first);
    start = (pool.length ? pool : main)[Math.floor(rng() * (pool.length || main.length))];
  }

  // Destinations
  const byKind = new Map<Destination, number[]>();
  for (const id of main) {
    const k = KIND_OF[g.nodes[id].kind];
    if (!k) continue;
    if (k === 'street' && g.nodes[id].label === 'the street' && rng() < 0.85) continue;
    let arr = byKind.get(k);
    if (!arr) byKind.set(k, (arr = []));
    arr.push(id);
  }
  const itinerary = persona.itinerary.slice();
  // Rotate the itinerary by the seed so the same persona's next day differs.
  const rot = Math.floor(rng() * itinerary.length);
  const order = [...itinerary.slice(rot), ...itinerary.slice(0, rot)];
  const extra: Destination[] = ['bridge', 'tunnel', 'room', 'roof', 'station', 'el', 'fire-escape', 'landmark', 'cellar'];

  const legs: Array<{ edges: number[]; dest: number }> = [];
  let cur = start;
  let total = 0;
  const visited = new Set<number>([start]);
  let qi = 0;
  const levelsSeen = new Set<string>();
  const levelOf = (y: number) => (y < -1.5 ? 'under' : y < 2 ? 'street' : 'above');
  levelsSeen.add(levelOf(g.nodes[start].y));
  while (legs.length < 8 && (total < 420 || legs.length < 4 || levelsSeen.size < 3)) {
    const want: Destination = qi < order.length ? order[qi] : extra[Math.floor(rng() * extra.length)];
    qi++;
    if (qi > 30) break;
    const pool = (byKind.get(want) ?? []).filter((id) => !visited.has(id));
    if (!pool.length) continue;
    const c = g.nodes[cur];
    // Prefer somewhere 40-220 m away (as the crow flies), else anything.
    const near = pool.filter((id) => {
      const n = g.nodes[id];
      const d = Math.hypot(n.x - c.x, n.z - c.z);
      return d > 35 && d < 220;
    });
    const choices = near.length ? near : pool;
    const dest = choices[Math.floor(rng() * choices.length)];
    const route = dijkstra(g, cur, dest);
    if (!route || !route.length) continue;
    let len = 0;
    for (const e of route) len += g.edges[e].len;
    legs.push({ edges: route, dest });
    total += len;
    visited.add(dest);
    levelsSeen.add(levelOf(g.nodes[dest].y));
    cur = dest;
  }

  // Assemble the polyline (oriented edges), then resample <= STEP and settle heights with stationHeight.
  const poly: Array<[number, number, number]> = [[g.nodes[start].x, g.nodes[start].y, g.nodes[start].z]];
  const legEnds: number[] = [];
  let at = start;
  for (const leg of legs) {
    for (const e of leg.edges) {
      const E = g.edges[e];
      const pts = E.a === at ? E.pts : E.pts.slice().reverse();
      for (let i = 1; i < pts.length; i++) poly.push(pts[i]);
      at = E.a === at ? E.b : E.a;
    }
    legEnds.push(poly.length - 1);
  }
  const path: Array<[number, number, number]> = [];
  const polyToPath: number[] = [];
  let y = poly[0][1];
  {
    const h = stationHeight(poly[0][0], poly[0][2], y + 0.05);
    if (h !== NO_GROUND) y = h;
  }
  path.push([poly[0][0], y, poly[0][2]]);
  polyToPath.push(0);
  for (let i = 0; i < poly.length - 1; i++) {
    const [x0, y0, z0] = poly[i];
    const [x1, y1, z1] = poly[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const n = Math.max(1, Math.ceil(len / STEP));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      const h = stationHeight(x, z, y);
      y = h === NO_GROUND ? y0 + (y1 - y0) * t : h;
      path.push([x, y, z]);
    }
    polyToPath.push(path.length - 1);
  }

  // Beats
  const beats: CitizenBeat[] = [];
  const startNode = g.nodes[start];
  beats.push({ index: 0, text: persona.open, look: defaultLook(startNode) });
  const used = new Set<string>();
  const beatLegs = legs.slice(0, 6);
  beatLegs.forEach((leg, li) => {
    const n = g.nodes[leg.dest];
    const kind = KIND_OF[n.kind] ?? 'street';
    const own = persona.lines[kind] ?? [];
    const pool = [...own, ...GENERIC[kind]].filter((t) => !used.has(t));
    const tpl = pool.length ? pool[Math.floor(rng() * Math.min(pool.length, own.length ? own.length + 1 : pool.length))] : GENERIC[kind][0];
    used.add(tpl);
    beats.push({ index: polyToPath[legEnds[li]], text: fillPlace(tpl, n.label), look: defaultLook(n) });
  });
  beats.push({ index: path.length - 1, text: persona.close, look: defaultLook(g.nodes[at]) });
  // Keep beats ordered and unique by index
  beats.sort((p, q) => p.index - q.index);
  for (let i = beats.length - 1; i > 0; i--) if (beats[i].index === beats[i - 1].index) beats[i - 1].index = Math.max(0, beats[i - 1].index - 1);

  return { name: persona.name, role: persona.role, summary: persona.summary, path, beats };
}

function fillPlace(tpl: string, label: string): string {
  const place = tpl.startsWith('{place}') ? label.charAt(0).toUpperCase() + label.slice(1) : label;
  return tpl.replace('{place}', place);
}

/** Number of distinct citizens (seeds wrap around after this many). */
export const CITIZEN_COUNT = PERSONAS.length;
