import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DRAA, DUNES1, DUNES2, LAM1, TAN_REPOSE, WIND2_DIR, WIND_DIR, duneHeight, duneProfile, duneSample, duneSlope, hash2, pcg, playaAt } from './dunes';

const wgsl = readFileSync(fileURLToPath(new URL('./shaders/dunes.wgsl', import.meta.url)), 'utf8');
const constOf = (name: string) => {
  const m = wgsl.match(new RegExp(`const ${name} = (?:vec2f\\()?([-0-9.e]+)(?:, ([-0-9.e]+)\\))?;`));
  if (!m) throw new Error(`no ${name} in dunes.wgsl`);
  return m[2] !== undefined ? [Number(m[1]), Number(m[2])] : [Number(m[1])];
};

describe('the dunes', () => {
  it('keep the WGSL twin in step with the CPU', () => {
    expect(constOf('LAM1')[0]).toBe(LAM1);
    // the dune sets and the draa, number for number (their directions are the WIND constants, checked below)
    const numbers = (name: string) => {
      const m = wgsl.match(new RegExp(`const ${name} = \\w+\\(([^;]+)\\);`));
      if (!m) throw new Error(`no ${name} in dunes.wgsl`);
      return (m[1].replace(/WIND2?_DIR|LAM[12]|vec[23]f/g, '').match(/-?[0-9]+(\.[0-9]+)?/g) ?? []).map(Number);
    };
    const flat = (o: object) => Object.entries(o).filter(([k]) => k !== 'dir' && k !== 'lam').flatMap(([, v]) => (Array.isArray(v) ? v : [v]));
    expect(numbers('DUNES1')).toEqual(flat(DUNES1));
    expect(numbers('DUNES2')).toEqual(flat(DUNES2));
    expect(numbers('DRAA')).toEqual(flat(DRAA));
    const w = constOf('WIND_DIR'), w2 = constOf('WIND2_DIR');
    expect(w[0]).toBeCloseTo(WIND_DIR[0], 4);
    expect(w[1]).toBeCloseTo(WIND_DIR[1], 4);
    expect(w2[0]).toBeCloseTo(WIND2_DIR[0], 4);
    expect(w2[1]).toBeCloseTo(WIND2_DIR[1], 4);
  });

  it('hash as WGSL u32 arithmetic does', () => {
    // (reference values: PCG's output hash, computed in 64-bit and wrapped)
    const ref = (x: bigint) => {
      const M = (1n << 32n) - 1n;
      const s = (x * 747796405n + 2891336453n) & M;
      const w = (((s >> ((s >> 28n) + 4n)) ^ s) * 277803737n) & M;
      return Number((w >> 22n) ^ w);
    };
    for (const x of [0, 1, 7, 12345, 0x7fffffff, 0xffffffff, 3000000000]) expect(pcg(x)).toBe(ref(BigInt(x)));
    // a negative lattice index wraps as bitcast<u32> does
    expect(hash2(-1, -2)).toBe(pcg((0xffffffff + pcg(0xfffffffe)) >>> 0));
  });

  it('are level at y = 0 at both portals and flat on the playa between them', () => {
    for (const z of [-36.25, -20, 0, 20, 36.25]) for (const x of [-6, 0, 6]) {
      expect(duneHeight(x, z)).toBe(0);
      expect(playaAt(x, z)).toBe(1);
    }
  });

  it('stand their slip faces at the angle of repose', () => {
    // a full-height dune's lee, sampled on its slip face (its middle), at the near ring's spacing
    const H = 22, lam = LAM1;
    const l = H / (TAN_REPOSE * lam), fc = 1 - l;
    const f = fc + l * 0.5, df = 0.01 / lam;
    const slope = (duneProfile(f - df, H, lam, 0.85)[0] - duneProfile(f + df, H, lam, 0.85)[0]) / 0.02;
    expect(slope).toBeCloseTo(TAN_REPOSE, 3);
    // and out on the erg hardly anywhere is steeper than a little past it: only where a slip face lies on a draa's
    // downwind flank (the two add: ~1.5% of the ground, up to ~45 degrees; correcting it would cost a second draa
    // sample in every height, ~45% more noise)
    let steep = 0;
    const N = 6000;
    for (let i = 0; i < N; i++) {
      const a = i * 2.39996, r = 200 + (i % 997) * 1.7;
      if (duneSlope(Math.cos(a) * r, Math.sin(a) * r, 0.5) > Math.tan((38 * Math.PI) / 180)) steep++;
    }
    expect(steep / N).toBeLessThan(0.03);
  });

  it('rise out of the playa into an erg of real dunes', () => {
    let tall = 0;
    for (let i = 0; i < 400; i++) {
      const a = i * 0.7, r = 400 + i * 2;
      tall = Math.max(tall, duneHeight(Math.cos(a) * r, Math.sin(a) * r));
    }
    expect(tall).toBeGreaterThan(25);
    // the brinks: some samples report a crest
    let crests = 0;
    for (let i = 0; i < 2000; i++) if (duneSample(300 + i * 0.37, 260 - i * 0.21).crest > 0.5) crests++;
    expect(crests).toBeGreaterThan(5);
  });

  it('have no step where the playa ends: the ground continuous out of it, every way, at every sampling', () => {
    // (a fixed smooth-max width once left 30 cm at its edge, drawn as a dashed line round the spawn)
    let worst = 0;
    for (let a = 0; a < 6.283; a += 0.13) {
      const dx = Math.sin(a), dz = -Math.cos(a);
      for (const lod of [0.05, 0.25, 1]) {
        let prev = duneSample(dx * 40, dz * 40, lod).h;
        for (let r = 40.05; r < 220; r += 0.05) {
          const h = duneSample(dx * r, dz * r, lod).h;
          worst = Math.max(worst, Math.abs(h - prev));
          prev = h;
        }
      }
    }
    // (5 cm along: a slope of 1 at most; the slip faces stand at 0.6)
    expect(worst).toBeLessThan(0.05);
  });
});
