/**
 * The Singing Dunes' ground, on the CPU: the same heightfield shaders/dunes.wgsl draws, term for term, so a player
 * stands exactly on the sand they see. The pieces are loom's (`@ericrius1/loom/sand/dunes`, CPU and GPU twins); this
 * file is how this erg is put together from them. Keep it and dunes.wgsl together: every number the same.
 *
 * The land, from the middle out:
 *   - a playa (a dry lakebed, flat at y = 0) round the two portals, its edge ragged, the dunes shrinking toward it as
 *     their sand runs out;
 *   - transverse dunes (λ 128 m, up to 22 m) across the prevailing wind, slip faces at the angle of repose, crests
 *     sinuous and broken into crescents whose horns trail downwind;
 *   - a weaker oblique set (λ 58 m) from a second wind, smooth-maxed in: where both stand, star-like junctions;
 *   - draa (mega-dunes): a ridged network a kilometre across, 5 to 90 m high, the dunes riding over them;
 *   - far off (past 2.3 km), sandstone buttes: flat tops on sheer walls, sand banked against them.
 */
import { draa, transverseDunes, TAN_REPOSE, REPOSE_DEG, duneProfile, type DraaSet, type DuneSet } from '@ericrius1/loom/sand/dunes';
import { gnoise, hash2, pcg, smax, smoothstep, unit, vnoise } from '@ericrius1/loom/sand/noise';
import { DESERT } from '@ericrius1/loom/sand/aeolian';
import { RUIN, ruinPad } from './ruins';

export { TAN_REPOSE, REPOSE_DEG, duneProfile, gnoise, hash2, pcg, smoothstep, vnoise };

export const LAM1 = 128;
export const LAM2 = 58;
/** which way the prevailing wind blows (toward): the slip faces face this way */
export const WIND_DIR: [number, number] = DESERT.dir;
/** the second wind's way, 58° round from the first */
export const WIND2_DIR: [number, number] = (() => {
  const a = (-58 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [WIND_DIR[0] * c - WIND_DIR[1] * s, WIND_DIR[0] * s + WIND_DIR[1] * c];
})();
/** the playa: flat for sure inside this (m, on its ellipse), dunes at full height past the outer edge */
export const PLAYA_IN = 62;
export const PLAYA_OUT = 165;
/** the spacing the CPU samples at: the terrain mesh's finest ring (renderer.ts S0) */
export const LOD_NEAR = 0.25;

/** the main dunes (dunes.wgsl DUNES1) */
export const DUNES1: DuneSet = {
  dir: WIND_DIR, lam: LAM1, height: 22, ampScale: [640, 310], ampEdge: [0.2, 0.8], ampSeed: [3.1, 7.7],
  warp1: [0.62, 470, 1100], warpSeed1: [1.3, 0.4], warp2: [0.2, 140, 330], warpSeed2: [4.2, 2.6], run: 0.42,
};
/** the oblique set (dunes.wgsl DUNES2) */
export const DUNES2: DuneSet = {
  dir: WIND2_DIR, lam: LAM2, height: 5.5, ampScale: [380, 380], ampEdge: [0.35, 0.85], ampSeed: [8.2, 1.9],
  warp1: [0.5, 260, 500], warpSeed1: [6.1, 3.3], warp2: [0, 1, 1], warpSeed2: [0, 0], run: 0,
};
/** the mega-dunes (dunes.wgsl DRAA) */
export const DRAA: DraaSet = { heights: [74, 26], scales: [1150, 470], warp: [240, 1700], seed: [0, 0] };

/** how much of the playa is here (1 its flat floor .. 0 the open erg) */
export function playaAt(x: number, z: number): number {
  const r = Math.hypot(x, z * 0.8);
  return 1 - smoothstep(PLAYA_IN, PLAYA_OUT, r + 45 * (vnoise(x / 170 + 11, z / 170 + 4) - 0.5));
}

export interface DuneSample {
  /** the ground's height (m) */
  h: number;
  /** how near a dune's brink (0..1): where sand streams off the crest */
  crest: number;
  /** how much of the ground is a butte's rock (0..1) */
  rock: number;
  /** how much of the ground is the playa's floor (0..1) */
  playa: number;
}

/** the ground at (x, z) sampled at spacing `lod` (m) */
export function duneSample(x: number, z: number, lod = LOD_NEAR): DuneSample {
  const playa = playaAt(x, z);
  const supply = 1 - playa;
  const r = Math.hypot(x, z * 0.8);
  let h = 0, crest = 0;
  if (supply > 0) {
    const d1 = transverseDunes(x, z, DUNES1, supply, lod);
    const d2 = transverseDunes(x, z, DUNES2, supply, lod);
    // (the two fields' blend as wide as there's sand: smax adds k/4 where they're equal, so a fixed k left a 30 cm
    // step at the playa's edge, where the supply reaches 0 and this is skipped)
    h = smax(d1[0], d2[0], 1.2 * supply);
    crest = Math.max(d1[1], d2[1] * 0.6);
  }
  const supplyD = smoothstep(60, 620, r);
  if (supplyD > 0) {
    const mD = 0.45 + 0.55 * smoothstep(0.2, 0.8, vnoise(x / 2600 + 1, z / 2600 + 3));
    h += supplyD * mD * draa(x, z, DRAA);
  }
  // (the ruins' pad: the dunes levelled to their floor, the sand drifted against and into them)
  const [pw, drift] = ruinPad(x, z);
  if (pw > 0) {
    h = h + (RUIN.floor - h) * pw + drift * pw;
    crest *= 1 - pw;
  }
  let rock = 0;
  const far = smoothstep(2300, 3300, Math.hypot(x, z));
  if (far > 0) {
    const b = buttes(x, z);
    h += far * b[0];
    rock = far * b[1];
  }
  return { h, crest, rock, playa };
}

/** the ground's height (m) at (x, z) sampled at spacing `lod` */
export const duneHeight = (x: number, z: number, lod = LOD_NEAR) => duneSample(x, z, lod).h;

/** the sandstone buttes: [height, rock share] — in cells 2.1 km across, about half with one: a flat top on a sheer
 *  wall, the scree and sand banked against its foot */
export function buttes(x: number, z: number): [number, number] {
  const CELL = 2100;
  const gx = Math.floor(x / CELL - 0.5), gz = Math.floor(z / CELL - 0.5);
  let hb = 0, rock = 0;
  for (let i = 0; i < 4; i++) {
    const cx = gx + (i & 1), cz = gz + (i >> 1);
    if ((hash2(cx + 913, cz + 17) & 255) > 115) continue;
    const rx = unit(hash2(cx + 31, cz + 7)), rz = unit(hash2(cx + 5, cz + 61));
    const rr = unit(hash2(cx + 77, cz + 29)), rh = unit(hash2(cx + 13, cz + 97));
    const ox = (cx + 0.5 + (rx - 0.5) * 0.4) * CELL, oz = (cz + 0.5 + (rz - 0.5) * 0.4) * CELL;
    const R = 150 + 230 * rr, Ht = 120 + 230 * rh;
    const d = Math.hypot(x - ox, z - oz) + 45 * gnoise(x / 110 + cx * 3.7, z / 110 + cz * 1.9);
    const top = Ht * smoothstep(R + 30, R - 10, d);
    const t = smoothstep(R + 300, R + 10, d);
    const talus = Ht * 0.34 * Math.pow(t, 2.2);
    hb = Math.max(hb, Math.max(top, talus));
    rock = Math.max(rock, smoothstep(R + 60, R + 10, d));
  }
  return [hb, rock];
}

/** the slope (rise over run) at (x, z), by central differences `e` apart */
export function duneSlope(x: number, z: number, e = 0.25): number {
  const gx = (duneHeight(x + e, z) - duneHeight(x - e, z)) / (2 * e);
  const gz = (duneHeight(x, z + e) - duneHeight(x, z - e)) / (2 * e);
  return Math.hypot(gx, gz);
}
