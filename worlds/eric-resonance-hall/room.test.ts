import { describe, expect, it } from 'vitest';
import { DIAL, ENTRANCE_Z, HALL, PIANO, PIPES, floorHeight, hallCollider, mirror, PLANES, CEILING_Y } from './layout';
import { SCORE, SCORE_NOTES, keysAt, pedalAt, BPM } from './score';
import { fireFor, T_MAX, T_MIN } from './state';
import { buildHall, MAT } from './hallMesh';

describe('the hall', () => {
  it('gives the triangles closing both ends of the vault a valid face and normal', async () => {
    const { vertices, indices } = (await buildHall()).data({ separateCoplanar: false });
    const floats = new Float32Array(vertices), words = new Uint32Array(vertices);
    const ends = new Set<number>();
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 10, b = indices[i + 1] * 10, c = indices[i + 2] * 10;
      const z = floats[a + 2];
      if (words[a + 9] !== MAT.vault || Math.abs(z) !== HALL.halfL || floats[b + 2] !== z || floats[c + 2] !== z) continue;
      const area = (floats[b] - floats[a]) * (floats[c + 1] - floats[a + 1]) -
        (floats[c] - floats[a]) * (floats[b + 1] - floats[a + 1]);
      expect(Math.abs(area)).toBeGreaterThan(0);
      for (const vertex of [a, b, c]) expect(floats[vertex + 5]).toBe(Math.sign(area));
      ends.add(z);
    }
    expect(ends).toEqual(new Set([-HALL.halfL, HALL.halfL]));
  });

  it('leaves a level, unblocked walk from portal to portal along x = 0', () => {
    for (let z = ENTRANCE_Z; z > -ENTRANCE_Z; z -= 0.25) {
      const [x, nz] = hallCollider.move([0, 0, z], [0, 0, z - 0.25], 0.35, 1.8);
      expect(x, `pushed sideways at z=${z}`).toBeCloseTo(0, 6);
      expect(nz).toBeCloseTo(z - 0.25, 6);
      expect(floorHeight(0, z)).toBe(0);
    }
  });

  it('keeps players out of the piano, the dial and the walls', () => {
    const [x, z] = hallCollider.move([PIANO.x, 0, PIANO.z + 2], [PIANO.x, 0, PIANO.z - 1], 0.35, 1.8);
    expect(z > PIANO.z || Math.abs(x - PIANO.x) > PIANO.caseW / 2).toBe(true);
    const [dx, dz] = hallCollider.move([DIAL.x + 1, 0, DIAL.z], [DIAL.x, 0, DIAL.z], 0.35, 1.8);
    expect(Math.hypot(dx - DIAL.x, dz - DIAL.z)).toBeGreaterThan(0.6);
    const [wx] = hallCollider.move([HALL.halfW - 1, 0, 10], [HALL.halfW + 2, 0, 10], 0.35, 1.8);
    expect(wx).toBeLessThan(HALL.halfW);
  });

  it('mirrors a source across each of its six surfaces', () => {
    const s: [number, number, number] = [1, 2, 3];
    for (const pl of PLANES) {
      const m = mirror(s, pl);
      expect((m[pl.axis] + s[pl.axis]) / 2).toBeCloseTo(pl.at, 9);
    }
    expect(CEILING_Y).toBeGreaterThan(HALL.spring);
    expect(CEILING_Y).toBeLessThan(HALL.crown);
  });

  it('stands the pipes on the organ chest, clear of the walk', () => {
    for (const p of PIPES) expect(p.x).toBeLessThan(-11);
  });
});

describe('the nocturne', () => {
  it('stays on the keyboard, in order, inside the piece', () => {
    expect(BPM).toBe(88);
    let last = -1;
    for (const n of SCORE.notes) {
      expect(n.note).toBeGreaterThanOrEqual(21);
      expect(n.note).toBeLessThanOrEqual(108);
      expect(n.t1).toBeGreaterThan(n.t0);
      expect(n.t1).toBeLessThanOrEqual(SCORE.duration);
      expect(n.t0).toBeGreaterThanOrEqual(last);
      expect(n.vel).toBeGreaterThan(0);
      expect(n.vel).toBeLessThanOrEqual(1);
      last = n.t0;
    }
    expect(SCORE.notes.length).toBeGreaterThan(300);
    expect(SCORE_NOTES.length).toBeLessThan(60);
  });

  it('presses the keys it plays and lets the pedal up between chords', () => {
    const keys = new Float32Array(128);
    const n = SCORE.notes[10];
    keysAt(n.t0 + 0.01, keys);
    expect(keys[n.note]).toBe(1);
    keysAt(n.t0 - 0.2, keys);
    expect(keys[n.note]).toBe(0);
    const p = SCORE.pedal;
    for (let i = 1; i < p.length; i++) expect(p[i].t).toBeGreaterThan(p[i - 1].t);
    expect(pedalAt(p[0].t + 0.01)).toBe(true);
    expect(pedalAt(p[1].t + 0.01)).toBe(false);
  });

  it('lets the fire follow the dial', () => {
    expect(fireFor(T_MIN)).toBeCloseTo(0.15, 6);
    expect(fireFor(T_MAX)).toBeCloseTo(1.4, 6);
    expect(fireFor(40)).toBeGreaterThan(fireFor(0));
  });
});
