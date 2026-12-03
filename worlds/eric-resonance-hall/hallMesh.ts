/**
 * The Resonance Hall's fixed geometry, built once a session with weft's MeshBuilder: the parquet floor, the walls and
 * their walnut wainscot, the elliptical barrel vault and its ribs, the chimney breast and the recessed firebox with its
 * logs and andirons, the east windows' casings (their glass is drawn by hall.wgsl's window material), the Schroeder
 * diffusers, the bookcase, the organ chest under the glass pipes, the thermostat's pedestal, and the grand piano (its
 * case, open lid, plate and strings, legs, lyre and pedals, music desk, bench). Every face carries a material id the
 * hall's shader (shaders/hall.wgsl) dresses procedurally.
 */
import { MeshBuilder, triangulate, type V3 } from '@ericrius1/weft';
import { BENCH, DIAL, HALL, HEARTH, PIANO, PIPES, PIPE_FOOT, PIPE_R, WINDOWS, pipeLength } from './layout';
import { midiHz } from './physics';

export const MAT = {
  floor: 0, plaster: 1, stone: 2, walnut: 3, lacquer: 4, brass: 5, rug: 6, window: 7, soot: 8, dial: 9,
  flame: 10, vault: 11, iron: 12, strings: 13, velvet: 14, logs: 15, thermo: 16, oak: 17, books: 18, wax: 19, paper: 20, lampShade: 21,
} as const;

const W = HALL.halfW, L = HALL.halfL;
const vaultY = (x: number) => HALL.spring + (HALL.crown - HALL.spring) * Math.sqrt(Math.max(0, 1 - (x / W) ** 2));

/** an extruded plan: the outline (x, z) from y0 to y1, its sides and (optionally) its caps */
function prism(m: MeshBuilder, outline: [number, number][], y0: number, y1: number, o: { top?: boolean; bottom?: boolean; skipEdge?: (i: number) => boolean } = {}) {
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    if (o.skipEdge?.(i)) continue;
    const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % n];
    m.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], Math.hypot(bx - ax, bz - az), y1 - y0);
  }
  const tris = triangulate(outline.map(([x, z]) => [x, z]));
  for (const [y, up] of [[y1, o.top !== false], [y0, o.bottom !== false]] as const) {
    if (!up) continue;
    const ny = y === y1 ? 1 : -1;
    const ids = outline.map(([x, z]) => m.vertex([x, y, z], [0, ny, 0], [x, z]));
    for (let t = 0; t < tris.length; t += 3) {
      if (ny > 0) m.tri(ids[tris[t]], ids[tris[t + 2]], ids[tris[t + 1]]);
      else m.tri(ids[tris[t]], ids[tris[t + 1]], ids[tris[t + 2]]);
    }
  }
}

const box = (m: MeshBuilder, mat: number, a: V3, b: V3) => {
  m.mat = mat;
  m.boxMinMax(a, b);
};

/** the grand piano's plan: (across, depth) from the keyboard's front middle, the bass side straight, the treble curved */
export const PIANO_OUTLINE: [number, number][] = (() => {
  const hw = PIANO.caseW / 2;
  const pts: [number, number][] = [[-hw, 0], [hw, 0], [hw, 0.52]];
  // the bentside: a long S from the treble cheek into the tail
  const bend: [number, number][] = [[0.7, 0.72], [0.6, 0.95], [0.46, 1.22], [0.34, 1.5], [0.27, 1.72], [0.22, 1.88]];
  pts.push(...bend);
  // the tail: a round end, sweeping back across to the straight bass side
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    pts.push([-0.26 + 0.48 * Math.cos(a), 1.88 + 0.24 * Math.sin(a)]);
  }
  return pts;
})();

const toWorld = ([a, d]: [number, number]): [number, number] => [PIANO.x + a, PIANO.z - d];

function piano(m: MeshBuilder) {
  const hw = PIANO.caseW / 2;
  const keysHalf = 26 * 0.0235;
  const outline = PIANO_OUTLINE.map(toWorld);
  // (the plan's front edge, between the cheeks, is open for the keys: outline[0] → outline[1])
  m.mat = MAT.lacquer;
  prism(m, [...outline].reverse(), PIANO.rimBottom, PIANO.rimTop, { top: false, skipEdge: i => i === outline.length - 2 });
  // the plate and its strings inside, a hand below the rim
  const inner = PIANO_OUTLINE.filter(([, d]) => d > 0.2).map(([a, d]) => toWorld([a * 0.93, d - 0.02]));
  inner.unshift(toWorld([-hw * 0.93, 0.3]), toWorld([hw * 0.93, 0.3]));
  m.mat = MAT.strings;
  prism(m, inner.reverse(), PIANO.rimTop - 0.16, PIANO.rimTop - 0.11, { bottom: false });
  // the keybed under the keys, the key slip in front, the cheek blocks, the fallboard behind
  box(m, MAT.lacquer, [PIANO.x - hw, PIANO.rimBottom, PIANO.z - 0.3], [PIANO.x + hw, 0.705, PIANO.z + 0.02]);
  box(m, MAT.lacquer, [PIANO.x - keysHalf - 0.004, 0.66, PIANO.z + 0.02], [PIANO.x + keysHalf + 0.004, 0.725, PIANO.z + 0.045]);
  for (const s of [-1, 1]) {
    box(m, MAT.lacquer, [PIANO.x + s * keysHalf + (s < 0 ? -0.13 : 0.004), PIANO.rimBottom, PIANO.z - 0.32], [PIANO.x + s * keysHalf + (s < 0 ? -0.004 : 0.13), 0.8, PIANO.z + 0.045]);
  }
  box(m, MAT.lacquer, [PIANO.x - keysHalf, 0.7, PIANO.z - 0.24], [PIANO.x + keysHalf, 0.9, PIANO.z - 0.16]);
  // the brass nameboard strip over the keys
  box(m, MAT.brass, [PIANO.x - 0.08, 0.86, PIANO.z - 0.161], [PIANO.x + 0.08, 0.875, PIANO.z - 0.157]);
  // the front lid over the fallboard (closed), the main lid open toward the treble, on its hinge along the bass side
  const front = PIANO_OUTLINE.filter(([, d]) => d <= 0.46).map(toWorld);
  m.mat = MAT.lacquer;
  prism(m, [[PIANO.x - hw, PIANO.z - 0.24], [PIANO.x + hw, PIANO.z - 0.24], [PIANO.x + hw, PIANO.z - 0.46], [PIANO.x - hw, PIANO.z - 0.46]].reverse() as [number, number][], PIANO.rimTop, PIANO.rimTop + 0.018);
  void front;
  const lidAng = (40 * Math.PI) / 180;
  const lid = PIANO_OUTLINE.filter(([, d]) => d >= 0.46);
  lid.unshift([hw, 0.46]);
  lid.push([-hw, 0.46]);
  const hinge = PIANO.x - hw;
  const lidPt = ([a, d]: [number, number], dy: number): V3 => {
    const r = a + hw;
    return [hinge + r * Math.cos(lidAng) - dy * Math.sin(lidAng), PIANO.rimTop + 0.02 + r * Math.sin(lidAng) + dy * Math.cos(lidAng), PIANO.z - d];
  };
  {
    const top = lid.map(p => lidPt(p, 0.018)), bot = lid.map(p => lidPt(p, 0));
    const tris = triangulate(lid.map(([a, d]) => [a, d]));
    const nTop = (() => { const c = Math.cos(lidAng), s = Math.sin(lidAng); return [-s, c, 0] as V3; })();
    const it = top.map(p => m.vertex(p, nTop, [p[0], p[2]]));
    const ib = bot.map(p => m.vertex(p, [-nTop[0], -nTop[1], 0], [p[0], p[2]]));
    for (let t = 0; t < tris.length; t += 3) {
      m.tri(it[tris[t]], it[tris[t + 1]], it[tris[t + 2]]);
      m.tri(ib[tris[t]], ib[tris[t + 2]], ib[tris[t + 1]]);
    }
    for (let i = 0; i < lid.length; i++) {
      const j = (i + 1) % lid.length;
      m.quad(bot[i], bot[j], top[j], top[i]);
    }
  }
  // the lid's prop
  m.mat = MAT.lacquer;
  m.tube([[PIANO.x + hw - 0.1, PIANO.rimTop, PIANO.z - 1.05], lidPt([hw - 0.12, 1.05], 0)], 0.011, 6);
  // the music desk, leaning back, with a page of the nocturne on it
  m.push().translate(PIANO.x, PIANO.rimTop + 0.16, PIANO.z - 0.33).rotateX(-0.26);
  m.mat = MAT.lacquer;
  m.box(0.86, 0.3, 0.018);
  m.mat = MAT.paper;
  m.push().translate(0, 0.01, 0.0105).box(0.5, 0.26, 0.002).pop();
  m.pop();
  // the piano lamp: a brass arm off the desk, its shade over the page and the keys
  m.mat = MAT.brass;
  m.tube([[PIANO.x + 0.42, PIANO.rimTop + 0.05, PIANO.z - 0.42], [PIANO.x + 0.42, PIANO.rimTop + 0.42, PIANO.z - 0.44], [PIANO.x + 0.33, PIANO.rimTop + 0.46, PIANO.z - 0.38]], 0.009, 6);
  m.mat = MAT.lampShade;
  m.push().translate(PIANO.x + 0.32, PIANO.rimTop + 0.43, PIANO.z - 0.36).rotateX(0.6).cylinder(0.035, 0.11, 14, false, 0.06).pop();
  // the legs (tapered, with brass casters), the lyre and its three pedals
  for (const [a, d] of [[-0.6, 0.14], [0.6, 0.14], [-0.28, 1.76]] as const) {
    const [x, z] = toWorld([a, d]);
    m.mat = MAT.lacquer;
    m.push().translate(x, (PIANO.rimBottom + 0.06) / 2, z).cylinder(0.055, PIANO.rimBottom - 0.06, 12, true, 0.075).pop();
    m.mat = MAT.brass;
    m.push().translate(x, 0.035, z).cylinder(0.04, 0.07, 10).pop();
  }
  m.mat = MAT.lacquer;
  box(m, MAT.lacquer, [PIANO.x - 0.1, 0.1, PIANO.z - 0.4], [PIANO.x + 0.1, PIANO.rimBottom, PIANO.z - 0.34]);
  box(m, MAT.lacquer, [PIANO.x - 0.16, 0.05, PIANO.z - 0.42], [PIANO.x + 0.16, 0.11, PIANO.z - 0.3]);
  for (const s of [-1, 0, 1]) {
    box(m, MAT.brass, [PIANO.x + s * 0.07 - 0.022, 0.07, PIANO.z - 0.31], [PIANO.x + s * 0.07 + 0.022, 0.085, PIANO.z - 0.17]);
  }
  // the bench: walnut legs and a velvet top
  box(m, MAT.velvet, [BENCH.x - BENCH.w / 2, BENCH.top - 0.07, BENCH.z - BENCH.d / 2], [BENCH.x + BENCH.w / 2, BENCH.top, BENCH.z + BENCH.d / 2]);
  box(m, MAT.walnut, [BENCH.x - BENCH.w / 2 - 0.01, BENCH.top - 0.13, BENCH.z - BENCH.d / 2 - 0.01], [BENCH.x + BENCH.w / 2 + 0.01, BENCH.top - 0.07, BENCH.z + BENCH.d / 2 + 0.01]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(m, MAT.walnut, [BENCH.x + sx * (BENCH.w / 2 - 0.05) - 0.025, 0, BENCH.z + sz * (BENCH.d / 2 - 0.05) - 0.025], [BENCH.x + sx * (BENCH.w / 2 - 0.05) + 0.025, BENCH.top - 0.13, BENCH.z + sz * (BENCH.d / 2 - 0.05) + 0.025]);
  }
}

/** a Schroeder quadratic-residue diffuser (N = 7): wells of depth (n² mod 7)/7 × `deep`, `periods` across */
function diffuser(m: MeshBuilder, at: V3, along: 'z' | 'x', inward: number, width: number, height: number, periods: number, deep = 0.32) {
  const N = 7, wells = N * periods, well = width / wells;
  // the back board
  for (let i = 0; i < wells; i++) {
    const d = (((i % N) ** 2) % N) / N * deep;
    const u0 = -width / 2 + i * well, u1 = u0 + well;
    // a well's floor sits `deep - d` out from the board; the fins between wells run the full depth
    const out = deep - d;
    const [a, b] = along === 'z'
      ? [[at[0], at[1], at[2] + u0] as V3, [at[0] + inward * out, at[1] + height, at[2] + u1] as V3]
      : [[at[0] + u0, at[1], at[2]] as V3, [at[0] + u1, at[1] + height, at[2] + inward * out] as V3];
    if (out > 0.005) box(m, MAT.oak, [Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2])], [Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2])]);
    // the fin on the well's far side
    const f0 = u1 - 0.006, f1 = u1 + 0.006;
    const [fa, fb] = along === 'z'
      ? [[at[0], at[1], at[2] + f0] as V3, [at[0] + inward * deep, at[1] + height, at[2] + f1] as V3]
      : [[at[0] + f0, at[1], at[2]] as V3, [at[0] + f1, at[1] + height, at[2] + inward * deep] as V3];
    if (i < wells - 1) box(m, MAT.walnut, [Math.min(fa[0], fb[0]), fa[1], Math.min(fa[2], fb[2])], [Math.max(fa[0], fb[0]), fb[1], Math.max(fa[2], fb[2])]);
  }
  // the frame round it
  const t = 0.05;
  if (along === 'z') {
    box(m, MAT.walnut, [Math.min(at[0], at[0] + inward * (deep + 0.02)), at[1] - t, at[2] - width / 2 - t], [Math.max(at[0], at[0] + inward * (deep + 0.02)), at[1], at[2] + width / 2 + t]);
    box(m, MAT.walnut, [Math.min(at[0], at[0] + inward * (deep + 0.02)), at[1] + height, at[2] - width / 2 - t], [Math.max(at[0], at[0] + inward * (deep + 0.02)), at[1] + height + t, at[2] + width / 2 + t]);
  } else {
    box(m, MAT.walnut, [at[0] - width / 2 - t, at[1] - t, Math.min(at[2], at[2] + inward * (deep + 0.02))], [at[0] + width / 2 + t, at[1], Math.max(at[2], at[2] + inward * (deep + 0.02))]);
    box(m, MAT.walnut, [at[0] - width / 2 - t, at[1] + height, Math.min(at[2], at[2] + inward * (deep + 0.02))], [at[0] + width / 2 + t, at[1] + height + t, Math.max(at[2], at[2] + inward * (deep + 0.02))]);
  }
}

/**
 * The hall built in stages, `pause` between them (each a few ms: Portalverse's `breathe`, so no frame stalls), then
 * packed as weft's 40-byte vertices without its coplanar separation: coplanar.worker.ts does that, the slow part.
 */
export async function buildHall(pause: () => Promise<void> = async () => {}): Promise<MeshBuilder> {
  const m = new MeshBuilder();
  // ---- the floor and the hearth's slab
  m.mat = MAT.floor;
  m.quad([-W, 0, L], [W, 0, L], [W, 0, -L], [-W, 0, -L], 2 * W, 2 * L);
  box(m, MAT.stone, [HEARTH.front, 0, HEARTH.z - 2.3], [HEARTH.slab, 0.12, HEARTH.z + 2.3]);
  // the rug before the hearth (a hand's height: wool on the boards)
  box(m, MAT.rug, [-6.2 - 3.6, 0, 2.6 - 4.2], [-6.2 + 3.6, 0.012, 2.6 + 4.2]);

  await pause();
  // ---- the walls: plaster above a walnut wainscot, a cornice at the vault's springing
  const ws = 1.1;
  m.mat = MAT.plaster;
  // west wall (the breast stands in front of its middle), east wall (the windows' glass is drawn over it)
  m.quad([-W, 0, -L], [-W, 0, L], [-W, HALL.spring, L], [-W, HALL.spring, -L], 2 * L, HALL.spring);
  m.quad([W, 0, L], [W, 0, -L], [W, HALL.spring, -L], [W, HALL.spring, L], 2 * L, HALL.spring);
  // the end walls up into the vault
  const seg = 28;
  for (const z of [-L, L]) {
    const s = z < 0 ? 1 : -1;
    m.mat = MAT.plaster;
    m.quad(s > 0 ? [W, 0, z] : [-W, 0, z], s > 0 ? [-W, 0, z] : [W, 0, z], s > 0 ? [-W, HALL.spring, z] : [W, HALL.spring, z], s > 0 ? [W, HALL.spring, z] : [-W, HALL.spring, z]);
    for (let i = 0; i < seg; i++) {
      const x0 = -W + (2 * W * i) / seg, x1 = -W + (2 * W * (i + 1)) / seg;
      // The vault meets the spring line at both ends. Those faces have three distinct corners.
      const p: V3[] = [[x0, HALL.spring, z], [x1, HALL.spring, z]];
      if (i < seg - 1) p.push([x1, vaultY(x1), z]);
      if (i > 0) p.push([x0, vaultY(x0), z]);
      if (s < 0) p.reverse();
      m.mat = MAT.vault;
      m.polygon(p);
    }
  }
  // wainscot panels and the cornice along all four walls
  for (const s of [-1, 1]) {
    box(m, MAT.walnut, [s * W - (s > 0 ? 0.06 : 0), 0, -L], [s * W + (s < 0 ? 0.06 : 0), ws, L]);
    box(m, MAT.walnut, [s * W - (s > 0 ? 0.08 : 0), ws, -L], [s * W + (s < 0 ? 0.08 : 0), ws + 0.06, L]);
    box(m, MAT.walnut, [s * W - (s > 0 ? 0.32 : 0), HALL.spring - 0.3, -L], [s * W + (s < 0 ? 0.32 : 0), HALL.spring, L]);
    box(m, MAT.walnut, [-W, 0, s * L - (s > 0 ? 0.06 : 0)], [W, ws, s * L + (s < 0 ? 0.06 : 0)]);
    box(m, MAT.walnut, [-W, HALL.spring - 0.3, s * L - (s > 0 ? 0.32 : 0)], [W, HALL.spring, s * L + (s < 0 ? 0.32 : 0)]);
  }

  await pause();
  // ---- the vault: an elliptical barrel, its transverse ribs on pilasters
  m.mat = MAT.vault;
  for (let i = 0; i < seg; i++) {
    const x0 = -W + (2 * W * i) / seg, x1 = -W + (2 * W * (i + 1)) / seg;
    m.quad([x1, vaultY(x1), -L], [x0, vaultY(x0), -L], [x0, vaultY(x0), L], [x1, vaultY(x1), L], x1 - x0, 2 * L);
  }
  const ribZ = [-33.75, -20.25, -6.75, 6.75, 20.25, 33.75];
  for (const z of ribZ) {
    const arc: V3[] = [];
    for (let i = 0; i <= 32; i++) {
      const x = -W + 0.2 + ((2 * W - 0.4) * i) / 32;
      arc.push([x, vaultY(x) - 0.12, z]);
    }
    m.mat = MAT.walnut;
    m.tube(arc, 0.2, 8);
    for (const s of [-1, 1]) {
      // (no pilaster where the breast or the windows stand)
      if (s < 0 && Math.abs(z - HEARTH.z) < 4) continue;
      box(m, MAT.walnut, [s * W - (s > 0 ? 0.24 : 0), 0, z - 0.3], [s * W + (s < 0 ? 0.24 : 0), HALL.spring, z + 0.3]);
    }
  }

  await pause();
  // ---- the wall sconces on the pilasters (common.wgsl SCONCE_*): a brass arm, a glass chimney, a candle flame
  for (const z of ribZ) {
    for (const s of [-1, 1]) {
      const x = s * (W - 0.45);
      m.mat = MAT.brass;
      m.tube([[s * (W - 0.24), 3.1, z], [s * (W - 0.36), 3.2, z], x === 0 ? [0, 0, 0] : [x, 3.36, z]], 0.018, 6);
      m.push().translate(x, 3.38, z).cylinder(0.05, 0.03, 12).pop();
      m.mat = MAT.wax;
      m.push().translate(x, 3.48, z).cylinder(0.02, 0.16, 8).pop();
      m.mat = MAT.flame;
      m.push().translate(x, 3.6, z).scale(1, 2.2, 1).sphere(0.013, 8, 6).pop();
    }
  }

  await pause();
  // ---- the hearth: the chimney breast, the firebox recessed into it, the mantel, logs and andirons, candles
  const bz0 = HEARTH.z - HEARTH.breastW / 2, bz1 = HEARTH.z + HEARTH.breastW / 2;
  const oz0 = HEARTH.z - HEARTH.openW / 2, oz1 = HEARTH.z + HEARTH.openW / 2;
  const back = HEARTH.front - HEARTH.depth;
  m.mat = MAT.stone;
  box(m, MAT.stone, [-W, 0, bz0], [HEARTH.front, vaultY(-W + 0.5), oz0]);
  box(m, MAT.stone, [-W, 0, oz1], [HEARTH.front, vaultY(-W + 0.5), bz1]);
  box(m, MAT.stone, [-W, HEARTH.openH, oz0], [HEARTH.front, vaultY(-W + 0.5), oz1]);
  // the firebox: soot-black back, sides, hearth and throat
  box(m, MAT.soot, [back - 0.1, 0, oz0], [back, HEARTH.openH, oz1]);
  box(m, MAT.soot, [back, 0, oz0 - 0.1], [HEARTH.front, HEARTH.openH, oz0 + 0.12]);
  box(m, MAT.soot, [back, 0, oz1 - 0.12], [HEARTH.front, HEARTH.openH, oz1 + 0.1]);
  box(m, MAT.soot, [back, -0.02, oz0], [HEARTH.front, 0.12, oz1]);
  box(m, MAT.soot, [back, HEARTH.openH - 0.02, oz0], [HEARTH.front - 0.25, HEARTH.openH + 0.12, oz1]);
  // the stone surround's lintel and jambs, standing proud of the breast, the mantel shelf over it
  box(m, MAT.stone, [HEARTH.front, 0, oz0 - 0.42], [HEARTH.front + 0.14, HEARTH.openH + 0.4, oz0]);
  box(m, MAT.stone, [HEARTH.front, 0, oz1], [HEARTH.front + 0.14, HEARTH.openH + 0.4, oz1 + 0.42]);
  box(m, MAT.stone, [HEARTH.front, HEARTH.openH, oz0], [HEARTH.front + 0.14, HEARTH.openH + 0.4, oz1]);
  box(m, MAT.walnut, [HEARTH.front, HEARTH.mantelY, oz0 - 0.7], [HEARTH.front + 0.42, HEARTH.mantelY + 0.12, oz1 + 0.7]);
  box(m, MAT.walnut, [HEARTH.front, HEARTH.mantelY - 0.1, oz0 - 0.62], [HEARTH.front + 0.3, HEARTH.mantelY, oz1 + 0.62]);
  // the brass rosette over the mantel: concentric rings, the room's emblem
  for (let k = 1; k <= 5; k++) {
    const r = 0.16 * k;
    const ring: V3[] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ring.push([HEARTH.front + 0.03, HEARTH.mantelY + 1.5 + r * Math.sin(a), HEARTH.z + r * Math.cos(a)]);
    }
    m.mat = MAT.brass;
    m.tube(ring, 0.012 + 0.003 * (5 - k), 5, true);
  }
  // logs on the andirons
  const fx = (HEARTH.front + back) / 2;
  m.mat = MAT.logs;
  m.push().translate(fx + 0.05, 0.32, HEARTH.z - 0.05).rotateX(Math.PI / 2).rotateZ(0.1).cylinder(0.11, 1.3, 12).pop();
  m.push().translate(fx - 0.2, 0.36, HEARTH.z + 0.1).rotateX(Math.PI / 2).rotateZ(-0.15).cylinder(0.12, 1.25, 12).pop();
  m.push().translate(fx - 0.06, 0.55, HEARTH.z).rotateX(Math.PI / 2).rotateY(0.5).cylinder(0.085, 0.9, 10).pop();
  m.mat = MAT.iron;
  for (const dz of [-0.5, 0.5]) {
    m.tube([[HEARTH.front + 0.05, 0.4, HEARTH.z + dz], [HEARTH.front - 0.05, 0.2, HEARTH.z + dz], [back + 0.15, 0.2, HEARTH.z + dz]], 0.025, 6);
    m.push().translate(HEARTH.front + 0.05, 0.45, HEARTH.z + dz).sphere(0.05, 10, 6).pop();
    box(m, MAT.iron, [HEARTH.front - 0.05, 0.12, HEARTH.z + dz - 0.03], [HEARTH.front + 0.08, 0.2, HEARTH.z + dz + 0.03]);
  }
  // candles on the mantel
  for (const dz of [-1.6, -1.25, 1.25, 1.6]) {
    const h = 0.22 + 0.06 * Math.abs(Math.sin(dz * 3));
    m.mat = MAT.brass;
    m.push().translate(HEARTH.front + 0.2, HEARTH.mantelY + 0.14, HEARTH.z + dz).cylinder(0.05, 0.04, 12).pop();
    m.mat = MAT.wax;
    m.push().translate(HEARTH.front + 0.2, HEARTH.mantelY + 0.16 + h / 2, HEARTH.z + dz).cylinder(0.025, h, 10).pop();
    m.mat = MAT.flame;
    m.push().translate(HEARTH.front + 0.2, HEARTH.mantelY + 0.16 + h + 0.03, HEARTH.z + dz).scale(1, 2.2, 1).sphere(0.012, 8, 6).pop();
  }

  await pause();
  // ---- the east windows: walnut casings and sills (the glass is the window material, a hair in front of the wall)
  for (const z of WINDOWS.zs) {
    const hw = WINDOWS.w / 2;
    m.mat = MAT.window;
    m.quad([W - 0.02, WINDOWS.sill, z + hw], [W - 0.02, WINDOWS.sill, z - hw], [W - 0.02, WINDOWS.head, z - hw], [W - 0.02, WINDOWS.head, z + hw]);
    box(m, MAT.walnut, [W - 0.28, WINDOWS.sill - 0.08, z - hw - 0.12], [W, WINDOWS.sill, z + hw + 0.12]);
    for (const s of [-1, 1]) box(m, MAT.walnut, [W - 0.14, WINDOWS.sill, z + s * hw - (s > 0 ? 0 : 0.12)], [W, WINDOWS.head - hw, z + s * hw + (s > 0 ? 0.12 : 0)]);
    const arc: V3[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI;
      arc.push([W - 0.07, WINDOWS.head - hw + Math.sin(a) * (hw + 0.06), z + Math.cos(a) * (hw + 0.06)]);
    }
    m.mat = MAT.walnut;
    m.tube(arc, 0.07, 6);
  }

  await pause();
  // ---- the diffusers (on the west wall opposite the windows, and over both doors)
  for (const z of [-27, -13.5, 13.5, 27]) diffuser(m, [-W, 2.0, z], 'z', 1, 2.1, 2.2, 3);
  for (const s of [-1, 1]) {
    diffuser(m, [-6.5, 5.0, s * L], 'x', -s, 4.2, 1.8, 6, 0.28);
    diffuser(m, [6.5, 5.0, s * L], 'x', -s, 4.2, 1.8, 6, 0.28);
  }

  await pause();
  // ---- the bookcase south of the breast
  {
    const z0 = -11.4, z1 = -7.3, x1 = -W + 0.42;
    box(m, MAT.walnut, [-W, 0, z0], [x1, 0.08, z1]);
    box(m, MAT.walnut, [-W, 3.6, z0 - 0.05], [x1 + 0.05, 3.72, z1 + 0.05]);
    for (const z of [z0, z1]) box(m, MAT.walnut, [-W, 0, z - 0.03], [x1, 3.6, z + 0.03]);
    for (let s = 0; s < 5; s++) {
      const y = 0.08 + s * 0.72;
      box(m, MAT.walnut, [-W, y, z0], [x1, y + 0.03, z1]);
      if (s < 5) box(m, MAT.books, [-W + 0.05, y + 0.03, z0 + 0.06], [x1 - 0.05 - 0.04 * ((s * 7) % 3), y + 0.03 + 0.5 + 0.08 * ((s * 5) % 3), z1 - 0.06]);
    }
  }

  await pause();
  // ---- the organ chest and the glass pipes' brass feet and rims (the glass is drawn by pipes.wgsl)
  box(m, MAT.walnut, [-W, 0, 3.0], [-11.25, PIPE_FOOT, 5.2]);
  box(m, MAT.walnut, [-W, PIPE_FOOT, 2.95], [-11.2, PIPE_FOOT + 0.05, 5.25]);
  for (const p of PIPES) {
    const len = pipeLength(midiHz(p.note));
    m.mat = MAT.brass;
    m.push().translate(p.x, PIPE_FOOT + 0.14, p.z).cylinder(PIPE_R * 0.35, 0.18, 12, false, PIPE_R * 1.05).pop();
    m.push().translate(p.x, PIPE_FOOT + 0.24 + len, p.z).cylinder(PIPE_R * 1.12, 0.03, 16, false).pop();
    m.push().translate(p.x, PIPE_FOOT + 0.24, p.z).cylinder(PIPE_R * 1.12, 0.03, 16, false).pop();
  }

  await pause();
  // ---- the thermostat: a fluted pedestal, its brass dial face tipped toward the path, the thermometer beside it
  m.mat = MAT.walnut;
  m.push().translate(DIAL.x, 0, DIAL.z).lathe([[0.3, 0], [0.3, 0.06], [0.2, 0.1], [0.13, 0.2], [0.11, 0.9], [0.16, 1.0], [0.24, 1.06], [0.25, DIAL.height - 0.06]], 20).pop();
  m.mat = MAT.brass;
  m.push().translate(DIAL.x, DIAL.height - 0.04, DIAL.z).rotateZ(-0.6).cylinder(0.26, 0.05, 32, true).pop();
  m.mat = MAT.dial;
  m.push().translate(DIAL.x, DIAL.height - 0.04, DIAL.z).rotateZ(-0.6).translate(0, 0.027, 0).cylinder(0.23, 0.002, 40, true).pop();
  m.mat = MAT.thermo;
  m.push().translate(DIAL.x - 0.1, DIAL.height + 0.3, DIAL.z - 0.3).cylinder(0.018, 0.62, 12).pop();
  m.mat = MAT.brass;
  m.push().translate(DIAL.x - 0.1, DIAL.height - 0.03, DIAL.z - 0.3).sphere(0.035, 12, 8).pop();
  m.tube([[DIAL.x - 0.1, DIAL.height - 0.06, DIAL.z - 0.3], [DIAL.x - 0.03, DIAL.height - 0.06, DIAL.z - 0.2]], 0.012, 6);

  await pause();
  piano(m);
  return m;
}
