import { portalExperimentDefaults } from '../experimentSettings';
import type { PortalShapeDefinition, PortalShapeField } from '../types';

const EXTENT = 4.8;
const CELLS = 80;
const STRIDE = CELLS + 1;
const STEP = EXTENT * 2 / CELLS;
const INV_STEP = 1 / STEP;
const LIMIT = 4.56;

function fade(t: number) { return t * t * t * (t * (t * 6 - 15) + 10); }
function mix(a: number, b: number, t: number) { return a + (b - a) * t; }
function hash(x: number, y: number, z: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483647.5 - 1;
}

/** Garden's smoothed lattice-value noise, extended through time. Quintic
 * interpolation keeps cell crossings smooth through their second derivative. */
function createNoiseSampler() {
  let cellX = NaN, cellY = NaN, cellZ = NaN;
  const corners = new Float64Array(8);
  return (x: number, y: number, z: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    // Adjacent grid samples usually interpolate the same eight lattice values.
    if (ix !== cellX || iy !== cellY || iz !== cellZ) {
      cellX = ix; cellY = iy; cellZ = iz;
      for (let i = 0; i < 8; i++) {
        corners[i] = hash(ix + (i & 1), iy + ((i >> 1) & 1), iz + (i >> 2));
      }
    }
    const u = fade(x - ix), v = fade(y - iy), w = fade(z - iz);
    return mix(
      mix(mix(corners[0], corners[1], u), mix(corners[2], corners[3], u), v),
      mix(mix(corners[4], corners[5], u), mix(corners[6], corners[7], u), v), w);
  };
}
function smoothMin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * .25;
}
function bounded(value: number, fallback: number, min: number, max: number) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function createNoiseField(dissolve: boolean): PortalShapeField {
  // No allocation, noise, trigonometry, or grid rebuilding in sample().
  const grid = new Float32Array(STRIDE * STRIDE);
  const warpX = createNoiseSampler(), warpY = createNoiseSampler();
  const broadNoise = createNoiseSampler(), detailNoise = createNoiseSampler();
  let amount = 0, blend = .25;
  let previousSeconds: number | undefined;
  let time = 0;
  let cachedTime = NaN, cachedScale = NaN, cachedWarp = NaN, cachedPhase = NaN;
  let coverage = .5;
  return {
    update(pose) {
      const c = { ...portalExperimentDefaults, ...pose.controls };
      const scale = bounded(c.portalNoiseScale, 1.2, .3, 3);
      const speed = bounded(c.portalNoiseSpeed, 1, 0, 3);
      amount = bounded(c.portalNoiseAmount, .8, 0, 1.5);
      coverage = bounded(c.portalNoiseCoverage, .5, 0, 1);
      const warp = bounded(c.portalNoiseWarp, .5, 0, 1);
      // Integrate the local speed: setting it to zero holds the current pose,
      // and changing it does not jump to a different absolute-time slice.
      if (previousSeconds === undefined || pose.seconds < previousSeconds) time = pose.seconds * speed;
      else time += (pose.seconds - previousSeconds) * speed;
      previousSeconds = pose.seconds;
      blend = amount * .4;
      if (amount === 0) return;
      if (time === cachedTime && scale === cachedScale && warp === cachedWarp && pose.phase === cachedPhase) return;
      cachedTime = time; cachedScale = scale; cachedWarp = warp; cachedPhase = pose.phase;
      const frequency = 1 / (.5 + scale * 1.05);
      const t = time * .19;
      const phase = pose.phase * 1.71;
      for (let row = 0; row < STRIDE; row++) {
        const y = row * STEP - EXTENT;
        for (let col = 0; col < STRIDE; col++) {
          const x = col * STEP - EXTENT;
          const wx = warpX(x * .38 + 9.2, y * .38 - 3.7, t * .73 + phase);
          const wy = warpY(x * .38 - 7.1, y * .38 + 5.3, t * .67 + phase + 13);
          const px = (x + wx * warp * 1.25) * frequency;
          const py = (y + wy * warp * 1.25) * frequency;
          // Unequal, non-rotating space/time axes avoid a translating mask or
          // recognizable orbit. Two rotated lattices soften axis alignment.
          const broad = broadNoise(px + 17.3, py - 8.7, t + phase + 2.6);
          const detail = detailNoise(px * .87 + py * .72 - 3.8, py * .87 - px * .72 + 4.1, t * 1.31 + phase - 5.2);
          grid[row * STRIDE + col] = (broad + detail) * .62;
        }
      }
    },
    sample(x, y, baseDistance) {
      if (amount === 0 || Math.abs(x) >= EXTENT || Math.abs(y) >= EXTENT) return baseDistance;
      const gx = (x + EXTENT) * INV_STEP, gy = (y + EXTENT) * INV_STEP;
      const ix = Math.floor(gx), iy = Math.floor(gy), u = gx - ix, v = gy - iy;
      const i = iy * STRIDE + ix;
      const n = mix(mix(grid[i], grid[i + 1], u), mix(grid[i + STRIDE], grid[i + STRIDE + 1], u), v);
      const r = Math.sqrt(x * x + y * y);
      // Bloom expands a noisy distance front. Dissolve thresholds a broad
      // annular membrane, leaving larger independent reveal/erase patches.
      const threshold = .48 - coverage * .9;
      const shape = dissolve
        ? (threshold - n) * 1.8 + (r - 3.35) * (r - 3.35) * .48
        : (r - 2.9) * .52 + (threshold - n) * 1.9;
      const field = -smoothMin(-mix(r - 2.5, shape, amount), LIMIT - r, .65);
      // Union AFTER the envelope: the engine's entire crossing aperture stays
      // open, including its freely moving lower edge. No floor clipping.
      return smoothMin(baseDistance, field, blend);
    },
  };
}

export const variants: PortalShapeDefinition[] = [
  {
    id: 'noise-bloom', label: 'Noise · Bloom',
    description: 'Broad, slowly evolving noise buds swell out of the doorway and melt back into it. Inspired by the garden text reveal mask; scale controls the size of its organic cells.',
    refineContours: true,
    create: () => createNoiseField(false),
  },
  {
    id: 'noise-dissolve', label: 'Noise · Dissolve',
    description: 'An annular noise mask reveals and erases irregular islands around the intact doorway. Coverage controls how much of the surrounding membrane is visible.',
    refineContours: true,
    create: () => createNoiseField(true),
  },
];
