import { describe, expect, it } from 'vitest';
import { NO_GROUND } from '@portalverse/core/rooms/kit';
import {
  AVENUE_HALF_WIDTH,
  ENTRANCE_Z,
  EXIT_Z,
  HOPPER_WALK_BOUNDS,
  LINEAR_STAIRS,
  SOLID_OBSTACLES,
  SPIRAL_STAIRS,
  WALKABLE_DECKS,
  bodyHitsSolid,
  createHopperCollider,
  deckRoundRings,
  getDistrictName,
  groundHeight,
  insideDeck,
  isInsideUndergroundOpening,
  stationHeight,
} from './terrain';
import { DISTRICT, TRANSIT_CORRIDORS, TRANSIT_MAX_X, TRANSIT_MIN_X } from './district';
import { CITIZEN_COUNT, getCitizenNavGraph, pickCitizenDay } from './citizenDays';

/** Points across a linear stair (interior samples) with the stair's surface height there. */
function linearSamples(s: (typeof LINEAR_STAIRS)[number]): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const coord = s.startCoord + (s.endCoord - s.startCoord) * t;
    const y = s.startY + (s.endY - s.startY) * t;
    for (const lat of [0.08, 0.3, 0.5, 0.7, 0.92]) {
      const x = s.axis === 'x' ? coord : s.minX + (s.maxX - s.minX) * lat;
      const z = s.axis === 'z' ? coord : s.minZ + (s.maxZ - s.minZ) * lat;
      out.push([x, y, z]);
    }
  }
  return out;
}

function spiralSamples(sp: (typeof SPIRAL_STAIRS)[number]): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  const n = Math.round(Math.abs(sp.turns) * 48);
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const ang = sp.startAngle + sp.turns * Math.PI * 2 * f;
    const y = sp.startY + (sp.endY - sp.startY) * f;
    for (const r of [sp.innerR + 0.15, (sp.innerR + sp.outerR) / 2, sp.outerR - 0.15]) {
      out.push([sp.cx + Math.cos(ang) * r, y, sp.cz + Math.sin(ang) * r]);
    }
  }
  return out;
}

/** Anything solid or walkable within head height above a stair surface point. */
function overheadViolations(x: number, y: number, z: number): string[] {
  const out: string[] = [];
  for (const d of WALKABLE_DECKS) {
    if (d.topY > y + 0.25 && d.topY < y + 2.25 && insideDeck(d, x, z)) out.push(`deck ${d.id}`);
  }
  for (const b of SOLID_OBSTACLES) {
    if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && b.minY < y + 1.8 && b.maxY > y + 0.15) {
      out.push(`solid [${b.minX.toFixed(1)},${b.minZ.toFixed(1)}..${b.maxX.toFixed(1)},${b.maxZ.toFixed(1)} y${b.minY}..${b.maxY}]`);
    }
  }
  for (const b of DISTRICT.boxes) {
    if (x > b.minX + 0.01 && x < b.maxX - 0.01 && z > b.minZ + 0.01 && z < b.maxZ - 0.01 && b.minY < y + 1.8 && b.maxY > y + 0.15) {
      out.push(`render box ${b.mat} y${b.minY.toFixed(2)}..${b.maxY.toFixed(2)}`);
    }
  }
  const g = groundHeight(x, z);
  if (g !== NO_GROUND && !isInsideUndergroundOpening(x, z) && g > y + 0.25 && g < y + 2.0) out.push('street plate');
  return out;
}

describe('Greater Nighthawks city layout', () => {
  it('is five times the old area with a dense, deterministic grid', () => {
    expect(HOPPER_WALK_BOUNDS.maxX - HOPPER_WALK_BOUNDS.minX).toBe(700);
    expect(DISTRICT.stats.enterableBuildings).toBeGreaterThanOrEqual(10);
    expect(DISTRICT.stats.enterableBuildings).toBeLessThanOrEqual(20);
    expect(DISTRICT.stats.bridges).toBeGreaterThanOrEqual(15);
    expect(DISTRICT.stats.tunnels).toBeGreaterThanOrEqual(4);
    expect(DISTRICT.stats.kitBuildings).toBeGreaterThan(400);
    for (const b of DISTRICT.buildings) {
      expect(Math.max(Math.abs(b.rect.minX), Math.abs(b.rect.maxX))).toBeLessThanOrEqual(120);
      expect(Math.max(Math.abs(b.rect.minZ), Math.abs(b.rect.maxZ))).toBeLessThanOrEqual(120);
    }
    const ids = new Set(WALKABLE_DECKS.map((d) => d.id));
    expect(ids.size).toBe(WALKABLE_DECKS.length);
    const stairIds = new Set(LINEAR_STAIRS.map((s) => s.id));
    expect(stairIds.size).toBe(LINEAR_STAIRS.length);
  });

  it('keeps the outer city inside a laptop triangle budget', () => {
    // Per-instance triangles of the Blender kit pieces (assets/kit_*.glb).
    const TRIS: Record<string, number> = { lowrise: 338, walkup: 2764, apartment: 3534, decoTower: 3770, decoSpire: 5178 };
    const kitTris = DISTRICT.kit.reduce((s, k) => s + TRIS[k.kind], 0) + DISTRICT.waterTowers.length * 632;
    const boxTris = DISTRICT.boxes.length * 12;
    expect(kitTris + boxTris + DISTRICT.lamps.length * 1174 + DISTRICT.pines.length * 652).toBeLessThan(900_000);
  });

  it('keeps Greenwich Avenue clear between the portals', () => {
    const collider = createHopperCollider();
    for (let z = EXIT_Z; z <= ENTRANCE_Z; z += 0.5) {
      for (const x of [-AVENUE_HALF_WIDTH + 0.1, 0, AVENUE_HALF_WIDTH - 0.1]) {
        expect(stationHeight(x, z, 0)).toBe(0);
        const [cx, cz] = collider.move([x, 0, z], [x, 0, z], 0.35, 1.75);
        expect(cx).toBeCloseTo(x, 5);
        expect(cz).toBeCloseTo(z, 5);
      }
    }
  });

  it('keeps every train corridor free of solids for the whole east-west extent', () => {
    for (const c of TRANSIT_CORRIDORS) {
      for (const b of SOLID_OBSTACLES) {
        const hit =
          b.maxX > TRANSIT_MIN_X - 6 &&
          b.minX < TRANSIT_MAX_X + 6 &&
          b.minZ < c.maxZ &&
          b.maxZ > c.minZ &&
          b.minY < c.maxY &&
          b.maxY > c.minY;
        expect(hit, `${c.id} blocked by solid ${JSON.stringify(b)}`).toBe(false);
      }
    }
    // The subway tube is walkable (track bed) its whole length, and enclosed by walls.
    for (let x = TRANSIT_MIN_X; x <= TRANSIT_MAX_X; x += 5) {
      expect(stationHeight(x, -18.5, -4.2)).toBeCloseTo(-4.2, 3);
    }
  });

  it('never lets a stair pass through a deck, roof, wall, street slab or any rendered box', () => {
    const problems: string[] = [];
    for (const s of LINEAR_STAIRS) {
      for (const [x, y, z] of linearSamples(s)) {
        for (const v of overheadViolations(x, y, z)) problems.push(`${s.id} @(${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)}): ${v}`);
      }
    }
    for (const sp of SPIRAL_STAIRS) {
      for (const [x, y, z] of spiralSamples(sp)) {
        for (const v of overheadViolations(x, y, z)) {
          // Spiral core columns sit inside innerR by design.
          if (v.startsWith('solid') && Math.hypot(x - sp.cx, z - sp.cz) < sp.innerR) continue;
          problems.push(`${sp.id} @(${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)}): ${v}`);
        }
      }
    }
    if (problems.length) console.log([...new Set(problems.map((p) => p.replace(/ @\([^)]*\)/, "")))].join("\n"));
    expect([...new Set(problems)].slice(0, 25)).toEqual([]);
  });

  it('walks every interior stair, fire escape and station stair end to end', () => {
    for (const s of LINEAR_STAIRS) {
      const cx = (s.minX + s.maxX) / 2;
      const cz = (s.minZ + s.maxZ) / 2;
      let y = s.startY;
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const coord = s.startCoord + (s.endCoord - s.startCoord) * t;
        const x = s.axis === 'x' ? coord : cx;
        const z = s.axis === 'z' ? coord : cz;
        y = stationHeight(x, z, y);
        expect(Math.abs(y - (s.startY + (s.endY - s.startY) * t))).toBeLessThan(0.2);
        expect(bodyHitsSolid(x, y, z, 0.3, 1.7), `${s.id} blocked at t=${t}`).toBe(false);
      }
    }
  });

  it('connects every linear and spiral staircase flush to walkable landings with valid round stairwell rings', () => {
    const surfaceAt = (x: number, y: number, z: number): number => {
      let best = -Infinity;
      const g = groundHeight(x, z);
      if (g !== NO_GROUND && !isInsideUndergroundOpening(x, z) && Math.abs(g - y) < 1.0) best = Math.max(best, g);
      for (const d of WALKABLE_DECKS) {
        if (Math.abs(d.topY - y) < 1.0 && insideDeck(d, x, z)) best = Math.max(best, d.topY);
      }
      return best;
    };

    for (const s of LINEAR_STAIRS) {
      const dir = Math.sign(s.endCoord - s.startCoord);
      const cx = (s.minX + s.maxX) / 2;
      const cz = (s.minZ + s.maxZ) / 2;
      for (const [which, coord, y, outDir] of [
        ['start', s.startCoord, s.startY, -dir],
        ['end', s.endCoord, s.endY, dir],
      ] as const) {
        for (const dist of [0.1, 0.5, 1.0]) {
          const c = coord + outDir * dist;
          const x = s.axis === 'x' ? c : cx;
          const z = s.axis === 'z' ? c : cz;
          const surf = surfaceAt(x, y, z);
          expect(Math.abs(surf - y), `${s.id} ${which} disconnected at dist=${dist}`).toBeLessThan(0.25);
          expect(bodyHitsSolid(x, y, z, 0.3, 1.7), `${s.id} ${which} blocked at dist=${dist}`).toBe(false);
        }
      }
    }

    for (const sp of SPIRAL_STAIRS) {
      const stops = [sp.startY, ...sp.intermediateStops, sp.endY];
      const spanY = sp.endY - sp.startY;
      const totalAng = sp.turns * Math.PI * 2;
      for (const y of stops) {
        const f = (y - sp.startY) / spanY;
        const ang = sp.startAngle + totalAng * f;
        for (const dr of [0.2, 0.6, 1.2]) {
          const r = sp.outerR + dr;
          const x = sp.cx + Math.cos(ang) * r;
          const z = sp.cz + Math.sin(ang) * r;
          const surf = surfaceAt(x, y, z);
          expect(Math.abs(surf - y), `${sp.id} stop y=${y} disconnected at dr=${dr}`).toBeLessThan(0.25);
          expect(bodyHitsSolid(x, y, z, 0.3, 1.7), `${sp.id} stop y=${y} blocked at dr=${dr}`).toBe(false);
        }
      }
    }

    // Every round stairwell cutout must have its circular hole strictly inside its bounding square (r < half)
    for (const d of WALKABLE_DECKS) {
      for (const ring of deckRoundRings(d)) {
        expect(ring.r, `deck ${d.id} self-intersecting round stairwell ring`).toBeLessThan(ring.half - 0.05);
      }
    }
  });

  it('names the enterable buildings by floor', () => {
    const b = DISTRICT.buildings[0];
    const cx = (b.rect.minX + b.rect.maxX) / 2;
    const cz = (b.rect.minZ + b.rect.maxZ) / 2;
    expect(getDistrictName(cx, b.levels[1], cz)).toContain(b.name);
    expect(getDistrictName(cx, b.levels[1], cz)).toContain('Floor 2');
  });
});

describe('Citizen days (idle book-wander routes)', () => {
  it('builds one connected navigation graph reaching every level of the city', () => {
    const g = getCitizenNavGraph();
    expect(g.main.length / g.nodes.length).toBeGreaterThan(0.97);
    const kinds = new Set(g.main.map((id) => g.nodes[id].kind));
    for (const k of ['street', 'room', 'roof', 'bridge', 'tunnel', 'cellar', 'station', 'el', 'fire-escape', 'sky', 'landmark']) {
      expect(kinds.has(k as never), k).toBe(true);
    }
    // Every enterable building has a reachable room on every floor.
    for (const b of DISTRICT.buildings) {
      for (let f = 0; f < b.floors; f++) {
        const ok = g.main.some((id) => {
          const n = g.nodes[id];
          return n.kind === 'room' && Math.abs(n.y - b.levels[f]) < 0.01 && n.x >= b.rect.minX && n.x <= b.rect.maxX && n.z >= b.rect.minZ && n.z <= b.rect.maxZ;
        });
        expect(ok, `${b.name} floor ${f + 1}`).toBe(true);
      }
    }
  });

  it('walks a long, continuous, truly walkable route for many different citizens', () => {
    const names = new Set<string>();
    for (let seed = 0; seed < CITIZEN_COUNT; seed++) {
      const day = pickCitizenDay(seed);
      names.add(day.name);
      expect(day.role.length).toBeGreaterThan(5);
      expect(day.beats.length).toBeGreaterThanOrEqual(4);
      expect(day.beats.length).toBeLessThanOrEqual(8);
      for (const b of day.beats) {
        expect(b.index).toBeGreaterThanOrEqual(0);
        expect(b.index).toBeLessThan(day.path.length);
        expect(b.text.length).toBeGreaterThan(10);
      }
      let len = 0;
      const levels = new Set<string>();
      for (let i = 1; i < day.path.length; i++) {
        const [x0, y0, z0] = day.path[i - 1];
        const [x, y, z] = day.path[i];
        const step = Math.hypot(x - x0, y - y0, z - z0);
        expect(step).toBeLessThanOrEqual(1.5);
        len += step;
        const h = stationHeight(x, z, y0);
        expect(h).not.toBe(NO_GROUND);
        expect(Math.abs(h - y), `seed ${seed} step ${i} at (${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)})`).toBeLessThan(0.2);
        expect(bodyHitsSolid(x, y, z, 0.25, 1.7), `seed ${seed} solid at (${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)})`).toBe(false);
        levels.add(y < -1.5 ? 'under' : y < 2 ? 'street' : 'above');
      }
      expect(len).toBeGreaterThanOrEqual(400);
      expect(levels.size).toBeGreaterThanOrEqual(2);
    }
    expect(names.size).toBe(CITIZEN_COUNT);
    // Same seed, same day; different seeds, different routes.
    expect(pickCitizenDay(7).path.length).toBe(pickCitizenDay(7).path.length);
    expect(pickCitizenDay(7).path[5]).not.toEqual(pickCitizenDay(8).path[5]);
  });

  it('starts at the walkable node nearest a given point so days chain without cuts', () => {
    const a = pickCitizenDay(3);
    const end = a.path[a.path.length - 1];
    const b = pickCitizenDay(4, end);
    const s = b.path[0];
    expect(Math.hypot(s[0] - end[0], s[2] - end[2])).toBeLessThan(1.0);
    const fromStreet = pickCitizenDay(11, [60, 0.14, -40]);
    expect(Math.hypot(fromStreet.path[0][0] - 60, fromStreet.path[0][2] + 40)).toBeLessThan(25);
  });
});
