import type { RoomCollider, Vec3Tuple } from '@portalverse/core/types';
import { NO_GROUND } from '@portalverse/core/rooms/kit';

export const ENTRANCE_Z = 36.25;
export const EXIT_Z = -36.25;

/** Main unobstructed North-South Greenwich Avenue corridor between portals (|X| <= 4.5, Y = 0). */
export const AVENUE_HALF_WIDTH = 4.5;
/** Perpendicular East-West 14th Street vehicle & streetcar boulevard (|Z| <= 5.6, Y = 0). */
export const CROSS_ROAD_HALF_WIDTH = 5.6;

/** Vertical elevation tiers across the 1940s Edward Hopper New York & Coastal Light world. */
export const SUB_2_Y = -8.4;
export const SUB_1_Y = -4.2;
export const STREET_Y = 0.0;
export const SIDEWALK_Y = 0.14;
export const FLOOR_2_Y = 4.4;
export const FLOOR_3_Y = 8.6;
export const EL_TRAIN_Y = 16.0;
export const MID_VIADUCT_Y = 48.0;
export const SEA_ROOMS_Y = 58.0;
export const UPPER_EXPRESS_Y = 96.0;
export const PENTHOUSE_Y = 115.0;
export const LIGHTHOUSE_Y = 165.0;

/** Walk & flight envelope passed to ctx.setWalkBounds. */
export const HOPPER_WALK_BOUNDS = {
  minX: -155,
  maxX: 155,
  minZ: -155,
  maxZ: 155,
  maxY: 210,
} as const;

export const FALL_RESPAWN_BELOW = -24;

/** Iconic landmark coordinates shared by architecture, stories, secrets & lighting rig. */
export const LANDMARKS = {
  nighthawksDiner: { x: -10.4, y: SIDEWALK_Y, z: -10.8, label: 'Phillies Nighthawks Diner' },
  earlySundayRow: { x: 10.6, y: SIDEWALK_Y, z: 15.6, label: 'Early Sunday Morning Shopfronts' },
  barberPole: { x: 6.9, y: SIDEWALK_Y, z: 14.2, label: 'Red & White Barber Pole' },
  nyMovieTheatre: { x: -11.2, y: SIDEWALK_Y, z: 13.8, label: 'New York Movie Theatre' },
  nyMovieBalcony: { x: -11.0, y: FLOOR_2_Y, z: 14.0, label: 'New York Movie Crimson Balcony' },
  chopSueyParlor: { x: -10.6, y: FLOOR_2_Y, z: -11.0, label: '2F Chop Suey Tea Parlor' },
  mobilgasStation: { x: 11.2, y: SIDEWALK_Y, z: -14.2, label: 'Gas (Mobilgas Roadside Station)' },
  earlySundayRoof: { x: 11.0, y: FLOOR_3_Y, z: 15.5, label: '3F Early Sunday Atelier Roof' },
  subwayPlatform: { x: 0.0, y: SUB_1_Y, z: -11.0, label: 'Sub-1 IND Subway · 8th St Village' },
  boilerVault: { x: -6.5, y: SUB_2_Y, z: 18.0, label: 'Sub-2 Steam & Coal Boiler Vault' },
  elTrainPlatform: { x: 13.5, y: EL_TRAIN_Y, z: -2.0, label: 'Elevated Iron "El" Train Platform' },
  midViaductLookout: { x: 0.0, y: MID_VIADUCT_Y, z: -28.0, label: 'Mid-Sky Steel Viaduct' },
  roomsByTheSea: { x: 15.0, y: SEA_ROOMS_Y, z: -4.5, label: 'Rooms by the Sea Coastal Chamber' },
  artDecoPenthouse: { x: -17.0, y: PENTHOUSE_Y, z: -22.5, label: 'Art Deco Sandstone Penthouse' },
  lighthouseBelvedere: { x: -17.0, y: LIGHTHOUSE_Y, z: -24.0, label: 'Cape Cod Lighthouse Belvedere' },
} as const;

/** Street-level stairwell cutout openings leading down into Sub-1 (-4.2 m) & Sub-2 (-8.4 m). */
export interface UndergroundOpening {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const UNDERGROUND_OPENINGS: ReadonlyArray<UndergroundOpening> = [
  // 1. Subway Iron & Terracotta Well-Spiral Shaft (SW Courtyard)
  { id: 'well-spiral-shaft', minX: -14.5, maxX: -5.9, minZ: 18.7, maxZ: 27.3 },
  // 2. SW IND Subway Street Descent Stairwell (south of New York Movie)
  { id: 'sw-ind-stair', minX: -13.2, maxX: -5.6, minZ: 5.8, maxZ: 8.6 },
  // 3. NE IND Subway Street Descent Stairwell (north of Mobilgas)
  { id: 'ne-ind-stair', minX: 5.6, maxX: 13.2, minZ: -24.4, maxZ: -21.4 },
];

export function isInsideUndergroundOpening(x: number, z: number): boolean {
  for (const op of UNDERGROUND_OPENINGS) {
    if (x >= op.minX && x <= op.maxX && z >= op.minZ && z <= op.maxZ) return true;
  }
  return false;
}

/** Wide un-fall-through-able linear stairways (2.4 - 3.2 m wide). */
export interface LinearStair {
  id: string;
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  startCoord: number;
  endCoord: number;
  startY: number;
  endY: number;
}

export const LINEAR_STAIRS: ReadonlyArray<LinearStair> = [
  // 1. SW IND Subway Descent (2.8 m wide, descends West from Street 0.14 -> Sub-1 -4.2)
  {
    id: 'sw-ind-descent',
    label: 'SW IND Subway Stairs',
    minX: -13.0,
    maxX: -5.8,
    minZ: 5.8,
    maxZ: 8.6,
    axis: 'x',
    startCoord: -5.8,
    endCoord: -13.0,
    startY: SIDEWALK_Y,
    endY: SUB_1_Y,
  },
  // 2. NE IND Subway Descent (3.0 m wide, descends East from Street 0.14 -> Sub-1 -4.2)
  {
    id: 'ne-ind-descent',
    label: 'NE IND Subway Stairs',
    minX: 5.8,
    maxX: 13.0,
    minZ: -24.4,
    maxZ: -21.4,
    axis: 'x',
    startCoord: 5.8,
    endCoord: 13.0,
    startY: SIDEWALK_Y,
    endY: SUB_1_Y,
  },
  // 3. Nighthawks West Alley Stair to 2F Chop Suey Tea Parlor (2.8 m wide, 0.14 -> 4.4)
  {
    id: 'chop-suey-stair',
    label: '2F Chop Suey Parlor Stairs',
    minX: -18.2,
    maxX: -15.4,
    minZ: -15.8,
    maxZ: -6.8,
    axis: 'z',
    startCoord: -6.8,
    endCoord: -15.8,
    startY: SIDEWALK_Y,
    endY: FLOOR_2_Y,
  },
  // 4. New York Movie Grand Lobby Stair to 2F Crimson Balcony (2.8 m wide, 0.14 -> 4.4)
  {
    id: 'ny-movie-balcony-stair',
    label: 'New York Movie Balcony Stairs',
    minX: -18.2,
    maxX: -15.4,
    minZ: 9.0,
    maxZ: 17.8,
    axis: 'z',
    startCoord: 9.0,
    endCoord: 17.8,
    startY: SIDEWALK_Y,
    endY: FLOOR_2_Y,
  },
  // 5. Early Sunday Morning East Gallery Stair (2.6 m wide, 0.14 -> 4.4)
  {
    id: 'early-sunday-2f-stair',
    label: 'Early Sunday 2F Gallery Stairs',
    minX: 15.6,
    maxX: 18.2,
    minZ: 8.8,
    maxZ: 17.2,
    axis: 'z',
    startCoord: 8.8,
    endCoord: 17.2,
    startY: SIDEWALK_Y,
    endY: FLOOR_2_Y,
  },
  // 6. Early Sunday 2F -> 3F Atelier Roof Stair (2.6 m wide, 4.4 -> 8.6)
  {
    id: 'early-sunday-3f-stair',
    label: '3F Early Sunday Atelier Stairs',
    minX: 15.6,
    maxX: 18.2,
    minZ: 17.2,
    maxZ: 24.4,
    axis: 'z',
    startCoord: 17.2,
    endCoord: 24.4,
    startY: FLOOR_2_Y,
    endY: FLOOR_3_Y,
  },
  // 7. Sub-1 IND Subway -> Sub-2 Boiler Vault Wide Service Stair (3.0 m wide, -4.2 -> -8.4)
  {
    id: 'boiler-vault-stair',
    label: 'Boiler Vault Descent Stairs',
    minX: -3.5,
    maxX: -0.5,
    minZ: 12.0,
    maxZ: 20.4,
    axis: 'z',
    startCoord: 12.0,
    endCoord: 20.4,
    startY: SUB_1_Y,
    endY: SUB_2_Y,
  },
];

/** True multi-turn walkable spiral staircases. */
export interface SpiralStair {
  id: string;
  label: string;
  cx: number;
  cz: number;
  innerR: number;
  outerR: number;
  startY: number;
  endY: number;
  /** Number of full revolutions (positive = counter-clockwise in XZ atan2(dz, dx)). */
  turns: number;
  startAngle: number;
  theme: 'iron-terracotta' | 'art-deco-brass' | 'marble-cedar';
  intermediateStops: ReadonlyArray<number>;
}

export const SPIRAL_STAIRS: ReadonlyArray<SpiralStair> = [
  // 1. Subway Iron & Terracotta Well-Spiral (-8.4 <-> -4.2 <-> 0.14 <-> 4.4)
  {
    id: 'subway-well-spiral',
    label: 'Subway Iron & Terracotta Well-Spiral',
    cx: -10.2,
    cz: 23.0,
    innerR: 1.55,
    outerR: 4.15,
    startY: SUB_2_Y,
    endY: FLOOR_2_Y,
    turns: 3.0,
    startAngle: 0,
    theme: 'iron-terracotta',
    intermediateStops: [SUB_1_Y, SIDEWALK_Y],
  },
  // 2. Art Deco Brass Grand Hotel Helix (0.14 <-> 16.0 <-> 58.0)
  {
    id: 'art-deco-helix',
    label: 'Art Deco Brass Grand Hotel Helix',
    cx: 18.0,
    cz: -2.0,
    innerR: 2.1,
    outerR: 5.0,
    startY: SIDEWALK_Y,
    endY: SEA_ROOMS_Y,
    turns: 10.0,
    startAngle: Math.PI,
    theme: 'art-deco-brass',
    intermediateStops: [EL_TRAIN_Y],
  },
  // 3. Marble & Cedar Lighthouse Spiral (58.0 <-> 115.0 <-> 165.0)
  {
    id: 'lighthouse-spiral',
    label: 'Marble & Cedar Lighthouse Spiral',
    cx: -17.0,
    cz: -24.0,
    innerR: 2.2,
    outerR: 5.2,
    startY: SEA_ROOMS_Y,
    endY: LIGHTHOUSE_Y,
    turns: 16.0,
    startAngle: 0,
    theme: 'marble-cedar',
    intermediateStops: [PENTHOUSE_Y],
  },
];

/** Walkable elevated decks, underground stations, balconies & coastal terraces. */
export interface WalkableDeck {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
}

export const WALKABLE_DECKS: ReadonlyArray<WalkableDeck> = [
  // Sub-2 Boiler Vault (-8.4 m)
  { id: 'sub2-boiler-vault', minX: -16.5, maxX: 6.5, minZ: 10.0, maxZ: 29.0, topY: SUB_2_Y },

  // Sub-1 IND Subway 8th St Station (-4.2 m), cleanly framing open cutouts for the Well-Spiral & Boiler Vault stair!
  { id: 'sub1-north-concourse', minX: -24.0, maxX: 24.0, minZ: -26.0, maxZ: 12.0, topY: SUB_1_Y },
  { id: 'sub1-west-wing', minX: -24.0, maxX: -14.5, minZ: 12.0, maxZ: 29.0, topY: SUB_1_Y },
  { id: 'sub1-mid-approach', minX: -14.5, maxX: -3.7, minZ: 12.0, maxZ: 18.7, topY: SUB_1_Y },
  { id: 'sub1-mid-strip', minX: -5.9, maxX: -3.7, minZ: 18.7, maxZ: 29.0, topY: SUB_1_Y },
  { id: 'sub1-south-spiral-lip', minX: -14.5, maxX: -5.9, minZ: 27.3, maxZ: 29.0, topY: SUB_1_Y },
  { id: 'sub1-south-boiler-lip', minX: -3.7, maxX: -0.3, minZ: 20.6, maxZ: 29.0, topY: SUB_1_Y },
  { id: 'sub1-east-wing', minX: -0.3, maxX: 24.0, minZ: 12.0, maxZ: 29.0, topY: SUB_1_Y },

  // 2F Chop Suey Tea Parlor (NW, 4.4 m) + West stair landing + Promenade Overpass Bridge
  { id: '2f-chop-suey-floor', minX: -18.5, maxX: -5.4, minZ: -17.0, maxZ: -6.2, topY: FLOOR_2_Y },
  { id: '2f-avenue-skybridge', minX: -6.0, maxX: 16.0, minZ: -14.2, maxZ: -11.0, topY: FLOOR_2_Y },

  // 2F New York Movie Crimson Balcony (SW, 4.4 m) + Well-Spiral Bridge
  { id: '2f-ny-movie-balcony', minX: -18.5, maxX: -5.6, minZ: 7.5, maxZ: 27.5, topY: FLOOR_2_Y },

  // 2F Early Sunday Morning East Gallery (SE, 4.4 m)
  { id: '2f-early-sunday-gallery', minX: 6.2, maxX: 18.6, minZ: 7.5, maxZ: 24.6, topY: FLOOR_2_Y },

  // 3F Early Sunday Atelier Rooftop (SE, 8.6 m)
  { id: '3f-early-sunday-roof', minX: 6.2, maxX: 18.6, minZ: 8.0, maxZ: 25.0, topY: FLOOR_3_Y },

  // Elevated Iron "El" Train Platform (16.0 m) connected directly to Art Deco Brass Helix
  { id: 'el-train-platform', minX: 6.5, maxX: 25.0, minZ: -7.5, maxZ: 3.5, topY: EL_TRAIN_Y },
  { id: 'el-train-skywalk-west', minX: -22.0, maxX: 7.5, minZ: -5.8, maxZ: -2.2, topY: EL_TRAIN_Y },

  // Mid-Sky Steel Viaduct Observation Catwalk (48.0 m)
  { id: 'mid-viaduct-catwalk', minX: -24.0, maxX: 24.0, minZ: -31.5, maxZ: -24.5, topY: MID_VIADUCT_Y },

  // Rooms by the Sea Coastal Chamber & Sunlit Terrace (58.0 m)
  { id: 'rooms-by-sea-terrace', minX: 6.0, maxX: 26.5, minZ: -15.5, maxZ: 8.5, topY: SEA_ROOMS_Y },
  // Coastal Boardwalk Skywalk linking Art Deco Helix (18, -2) to Lighthouse Spiral (-17, -24)
  { id: 'coastal-boardwalk-north', minX: 10.0, maxX: 16.5, minZ: -27.0, maxZ: -14.5, topY: SEA_ROOMS_Y },
  { id: 'coastal-boardwalk-west', minX: -24.5, maxX: 16.5, minZ: -29.5, maxZ: -18.5, topY: SEA_ROOMS_Y },

  // Art Deco Sandstone & Brass Penthouse (115.0 m)
  { id: 'art-deco-penthouse', minX: -28.0, maxX: -6.5, minZ: -34.0, maxZ: -13.5, topY: PENTHOUSE_Y },

  // Cape Cod Whitewashed Lighthouse Belvedere (165.0 m)
  { id: 'lighthouse-belvedere', minX: -28.0, maxX: -6.5, minZ: -34.5, maxZ: -13.5, topY: LIGHTHOUSE_Y },
];

/** Solid building cores & columns (strictly clear of the |X| <= 4.5 portal avenue and all stairs/spirals). */
export interface SolidBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export const SOLID_OBSTACLES: ReadonlyArray<SolidBox> = [
  // Phillies Nighthawks Diner back kitchen wall (open counter walkable from East/South)
  { minX: -15.0, maxX: -12.6, minZ: -15.0, maxZ: -7.5, minY: 0, maxY: 4.1 },
  // Early Sunday Morning terracotta shopfront solid interior block
  { minX: 8.6, maxX: 15.0, minZ: 9.2, maxZ: 22.8, minY: 0, maxY: 8.3 },
  // New York Movie Theatre solid back auditorium block (lobby & foyer remain walkable)
  { minX: -15.2, maxX: -12.4, minZ: 9.5, maxZ: 18.2, minY: 0, maxY: 4.1 },
  // Mobilgas Roadside Station rear office booth (canopy & pumps stay walkable)
  { minX: 12.6, maxX: 15.4, minZ: -17.5, maxZ: -10.8, minY: 0, maxY: 4.2 },
  // Cape Cod Lighthouse cylindrical-approx tower core (centered at (-22, -29) on the 165m deck)
  { minX: -24.4, maxX: -19.6, minZ: -31.4, maxZ: -26.6, minY: LIGHTHOUSE_Y, maxY: LIGHTHOUSE_Y + 26.0 },
  // Spiral Stair Central Structural Columns (inside innerR so players glide smoothly around the core)
  { minX: -11.4, maxX: -9.0, minZ: 21.8, maxZ: 24.2, minY: SUB_2_Y, maxY: FLOOR_2_Y + 2.5 },
  { minX: 16.3, maxX: 19.7, minZ: -3.7, maxZ: -0.3, minY: 0, maxY: SEA_ROOMS_Y + 3.0 },
  { minX: -18.8, maxX: -15.2, minZ: -25.8, maxZ: -22.2, minY: SEA_ROOMS_Y, maxY: LIGHTHOUSE_Y + 3.0 },
];

/**
 * Street-level ground surface height (`Y = 0` on Greenwich Ave & 14th St, gently rising to `+0.14 m` on sidewalks).
 * Returns `NO_GROUND` outside the main city street plate (`|X| > 52` or `|Z| > 52`) so falling works cleanly.
 */
export function groundHeight(x: number, z: number): number {
  if (Math.abs(x) > 54 || Math.abs(z) > 54) return NO_GROUND;

  // Keep the entire portal-to-portal North-South avenue (|X| <= 4.5) and perpendicular boulevard (|Z| <= 5.6) flat at Y = 0
  const ax = Math.abs(x);
  const az = Math.abs(z);
  if (ax <= AVENUE_HALF_WIDTH || az <= CROSS_ROAD_HALF_WIDTH) return STREET_Y;

  // Smooth 0.35 m curb transition onto +0.14 m corner sidewalks
  const tx = Math.min(1, (ax - AVENUE_HALF_WIDTH) / 0.35);
  const tz = Math.min(1, (az - CROSS_ROAD_HALF_WIDTH) / 0.35);
  return SIDEWALK_Y * tx * tz;
}

/**
 * Evaluates a true multi-turn walkable spiral staircase at `(x, z)` for a player at `fromY`.
 * Uses generous radial capture cushions (`-0.35 m` inner, `+0.45 m` outer) so players NEVER
 * fall off or slip through while running up or down any of the 3 spirals.
 */
export function sampleSpiralStairHeight(
  s: SpiralStair,
  x: number,
  z: number,
  fromY: number,
  reachY: number,
): number {
  const dx = x - s.cx;
  const dz = z - s.cz;
  const r = Math.hypot(dx, dz);
  if (r < s.innerR - 0.35 || r > s.outerR + 0.45) return -Infinity;

  const spanY = s.endY - s.startY;
  const totalAngle = s.turns * Math.PI * 2;
  const yPerTurn = Math.abs(spanY / s.turns);
  const sign = totalAngle >= 0 ? 1 : -1;

  let rel = (Math.atan2(dz, dx) - s.startAngle) * sign;
  const tau = Math.PI * 2;
  rel = ((rel % tau) + tau) % tau;

  const maxK = Math.ceil(Math.abs(s.turns)) + 1;
  let best = -Infinity;
  const lowerBand = fromY - Math.max(2.6, yPerTurn * 0.62);

  for (let k = -1; k <= maxK; k++) {
    const frac = (rel + k * tau) / Math.abs(totalAngle);
    if (frac < -0.04 || frac > 1.04) continue;
    const clampedFrac = Math.max(0, Math.min(1, frac));
    const h = s.startY + spanY * clampedFrac;
    if (h <= reachY && h >= lowerBand && h > best) {
      best = h;
    }
  }
  return best;
}

/**
 * Stacked Multi-Level Terrain Height (`TerrainHeight` compatible):
 * - When `fromY` is omitted (portal checks, initial street queries), returns `groundHeight(x, z)`.
 * - When `fromY` is supplied by `AvatarController`, evaluates all reachable floors across
 *   Sub-2 (-8.4 m), Sub-1 (-4.2 m), Street (0..0.14 m), 2F (4.4 m), 3F (8.6 m), El-Train (16 m),
 *   Mid-Viaduct (48 m), Rooms by the Sea (58 m), Penthouse (115 m), and Lighthouse (165 m).
 * - Uses `reachY = fromY + 1.45` and `0.40 m` lateral cushion on wide staircases so players
 *   NEVER fall through going up or down!
 */
export function stationHeight(x: number, z: number, fromY?: number): number {
  const base = groundHeight(x, z);
  if (fromY === undefined) return base;

  const reachY = fromY + 1.45;
  let best = -Infinity;

  // Street surface is valid when NOT inside an underground stairwell opening AND below reachY
  if (base !== NO_GROUND && !isInsideUndergroundOpening(x, z) && base <= reachY) {
    best = base;
  }

  // Wide linear staircases with generous 0.40 m lateral capture cushion
  const PAD = 0.4;
  for (const s of LINEAR_STAIRS) {
    if (x >= s.minX - PAD && x <= s.maxX + PAD && z >= s.minZ - PAD && z <= s.maxZ + PAD) {
      const coord = s.axis === 'x' ? x : z;
      const t = Math.max(0, Math.min(1, (coord - s.startCoord) / (s.endCoord - s.startCoord)));
      const sy = s.startY + (s.endY - s.startY) * t;
      if (sy <= reachY && sy > best) {
        best = sy;
      }
    }
  }

  // 3 Monumental Walkable Spiral Staircases
  for (const sp of SPIRAL_STAIRS) {
    const sy = sampleSpiralStairHeight(sp, x, z, fromY, reachY);
    if (sy > best) {
      best = sy;
    }
  }

  // Stacked walkable decks, balconies, transit platforms & sky terraces
  for (const d of WALKABLE_DECKS) {
    if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
      if (d.topY <= reachY && d.topY > best) {
        best = d.topY;
      }
    }
  }

  return best > -Infinity ? best : NO_GROUND;
}

/**
 * Push-out sliding collider for solid building cores and spiral central columns.
 * Leaves the entire N-S portal avenue (|X| <= 4.5), all wide stairways, and all spiral rings clear.
 */
export function createHopperCollider(): RoomCollider {
  return {
    move(_from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number, height: number): [number, number] {
      let x = to[0];
      let z = to[2];
      const footY = to[1];
      const headY = footY + height;

      for (const box of SOLID_OBSTACLES) {
        if (headY <= box.minY + 0.1 || footY >= box.maxY - 0.1) continue;
        const minX = box.minX - radius;
        const maxX = box.maxX + radius;
        const minZ = box.minZ - radius;
        const maxZ = box.maxZ + radius;
        if (x > minX && x < maxX && z > minZ && z < maxZ) {
          const dLeft = Math.abs(x - minX);
          const dRight = Math.abs(maxX - x);
          const dFront = Math.abs(z - minZ);
          const dBack = Math.abs(maxZ - z);
          const m = Math.min(dLeft, dRight, dFront, dBack);
          if (m === dLeft) x = minX;
          else if (m === dRight) x = maxX;
          else if (m === dFront) z = minZ;
          else z = maxZ;
        }
      }

      return [x, z];
    },
  };
}

/** Coherent "Woven Thread" Brass-and-Sunlight Promenade waypoint (used for visual medallions & Book-Wander camera). */
export interface ThreadWaypoint {
  id: string;
  pageNumber: number;
  chapterTitle: string;
  district: string;
  pos: Vec3Tuple;
  lookAt: Vec3Tuple;
  prose: string;
  paintingRef: string;
}

export const WOVEN_THREAD_PATH: ReadonlyArray<ThreadWaypoint> = [
  {
    id: 'page-01-greenwich',
    pageNumber: 1,
    chapterTitle: 'Chapter I · Greenwich Avenue Threshold',
    district: 'Greenwich Avenue (0 m)',
    pos: [0.0, 2.2, 26.0],
    lookAt: [-6.0, 2.4, 8.0],
    prose: 'Rain has rinsed the 1942 asphalt to dark slate. Ahead, brass medallions inlaid in the stone gleam like dropped cufflinks leading toward the emerald prow of the corner diner.',
    paintingRef: 'Nighthawks (1942)',
  },
  {
    id: 'page-02-sunday-row',
    pageNumber: 2,
    chapterTitle: 'Chapter II · Early Sunday Morning',
    district: 'Seventh Avenue Shopfronts (0.14 m)',
    pos: [5.4, 2.3, 18.0],
    lookAt: [11.5, 3.0, 14.5],
    prose: 'Low terracotta light rakes across brick transoms and a silent barber pole. Every shutter holds its breath before the city wakes.',
    paintingRef: 'Early Sunday Morning (1930)',
  },
  {
    id: 'page-03-ny-movie',
    pageNumber: 3,
    chapterTitle: 'Chapter III · The Usherette’s Alcove',
    district: 'New York Movie Theatre (0.14 m)',
    pos: [-5.8, 2.4, 14.5],
    lookAt: [-11.5, 2.8, 13.5],
    prose: 'Beneath gold marquee bulbs and velvet drapes, a lone usherette leans into the amber wall sconce while silver flicker drifts from the auditorium.',
    paintingRef: 'New York Movie (1939)',
  },
  {
    id: 'page-04-nighthawks',
    pageNumber: 4,
    chapterTitle: 'Chapter IV · Phillies Corner Diner',
    district: 'Nighthawks Corner (0.14 m)',
    pos: [-4.8, 2.1, -6.4],
    lookAt: [-10.8, 2.0, -11.2],
    prose: 'Incandescent emerald glass holds back the midnight dark. Inside, chrome coffee urns steam beside four quiet figures who never quite meet each other’s eyes.',
    paintingRef: 'Nighthawks (1942)',
  },
  {
    id: 'page-05-mobilgas',
    pageNumber: 5,
    chapterTitle: 'Chapter V · Last Pumps Before the Pines',
    district: 'Mobilgas Roadside Canopy (0.14 m)',
    pos: [5.6, 2.3, -11.0],
    lookAt: [11.6, 2.5, -14.8],
    prose: 'Three scarlet fuel globes burn against a wall of midnight spruce—the exact border where brick avenue surrenders to coastal highway.',
    paintingRef: 'Gas (1940)',
  },
  {
    id: 'page-06-ind-subway',
    pageNumber: 6,
    chapterTitle: 'Chapter VI · 8th Street IND Express',
    district: 'Sub-1 Subway Platform (-4.2 m)',
    pos: [0.0, -2.0, -12.0],
    lookAt: [-9.0, -2.4, -8.0],
    prose: 'Green-banded ceramic tiles tremble as steel carriages glide past on iron rails, carrying late-shift clerks and folded newspapers across the dark.',
    paintingRef: 'Compartment C, Car 293 (1938)',
  },
  {
    id: 'page-07-boiler-vault',
    pageNumber: 7,
    chapterTitle: 'Chapter VII · The Iron Boiler Vault',
    district: 'Sub-2 Boiler Vault (-8.4 m)',
    pos: [-5.2, -6.2, 18.5],
    lookAt: [-10.2, -6.0, 23.0],
    prose: 'Deep beneath the theatre foundation, brick arches hum with low-pressure steam. Brass gauges tick softly beside the foot of the terracotta well-spiral.',
    paintingRef: 'Approaching a City (1946)',
  },
  {
    id: 'page-08-well-spiral',
    pageNumber: 8,
    chapterTitle: 'Chapter VIII · Ascending the Well-Spiral',
    district: 'Iron & Terracotta Spiral (0.8 m)',
    pos: [-7.2, 1.4, 23.0],
    lookAt: [-10.2, 3.4, 21.0],
    prose: 'Wrought-iron treads coil out of the subterranean cellar, passing street-level rain grates on their climb into the theatre’s crimson balcony.',
    paintingRef: 'First Row Orchestra (1951)',
  },
  {
    id: 'page-09-chop-suey',
    pageNumber: 9,
    chapterTitle: 'Chapter IX · Tea Above the Avenue',
    district: '2F Chop Suey Tea Parlor (4.4 m)',
    pos: [-7.6, 6.2, -10.8],
    lookAt: [-11.4, 5.9, -11.6],
    prose: 'Pale celadon wainscoting catches diagonal afternoon sun through tall casements. Porcelain cups rest untouched while streetcars chime below.',
    paintingRef: 'Chop Suey (1929)',
  },
  {
    id: 'page-10-el-train',
    pageNumber: 10,
    chapterTitle: 'Chapter X · The Third Avenue El',
    district: 'Elevated Iron El-Platform (16.0 m)',
    pos: [12.5, 18.2, -2.0],
    lookAt: [-8.0, 17.5, -2.0],
    prose: 'Riveted olive-green girders hold a timber platform high above the cabs. Warm mahogany carriages rattle past illuminated apartment windows.',
    paintingRef: 'Night Windows (1928)',
  },
  {
    id: 'page-11-deco-helix',
    pageNumber: 11,
    chapterTitle: 'Chapter XI · The Grand Hotel Brass Helix',
    district: 'Art Deco Brass Helix (37.0 m)',
    pos: [14.2, 38.5, -2.0],
    lookAt: [18.0, 44.0, -2.0],
    prose: 'Brushed brass balusters wind skyward through a sandstone atrium, lifting travelers past the mid-sky steel viaduct toward salt wind.',
    paintingRef: 'Hotel Lobby (1943)',
  },
  {
    id: 'page-12-rooms-sea',
    pageNumber: 12,
    chapterTitle: 'Chapter XII · Rooms by the Sea',
    district: 'Coastal Sunlit Chamber (58.0 m)',
    pos: [12.2, 60.2, -4.5],
    lookAt: [28.0, 59.4, -4.5],
    prose: 'A sharp parallelogram of pure cadmium sunlight falls across pale oak planks. Beyond the open threshold lies nothing but endless teal Atlantic.',
    paintingRef: 'Rooms by the Sea (1951)',
  },
  {
    id: 'page-13-skywalk',
    pageNumber: 13,
    chapterTitle: 'Chapter XIII · Boardwalk Between City & Sea',
    district: 'Coastal Skywalk (58.0 m)',
    pos: [-1.5, 60.4, -24.0],
    lookAt: [-17.0, 66.0, -24.0],
    prose: 'A cedar-and-brass promenade bridges the coastal chamber and the towering limestone cliffs of Midtown, suspended above drifting headlights.',
    paintingRef: 'Morning Sun (1952)',
  },
  {
    id: 'page-14-penthouse',
    pageNumber: 14,
    chapterTitle: 'Chapter XIV · Sandstone Atelier Penthouse',
    district: 'Art Deco Penthouse (115.0 m)',
    pos: [-13.5, 117.4, -21.5],
    lookAt: [-20.5, 117.0, -24.5],
    prose: 'High above the Upper Art Deco Express, an easel holds freshly varnished studies of emerald diners and empty sunlit rooms.',
    paintingRef: 'Office in a Small City (1953)',
  },
  {
    id: 'page-15-lighthouse-spiral',
    pageNumber: 15,
    chapterTitle: 'Chapter XV · Marble & Cedar Ascent',
    district: 'Lighthouse Spiral (142.0 m)',
    pos: [-13.2, 143.8, -24.0],
    lookAt: [-17.0, 152.0, -24.0],
    prose: 'Salt-bleached cedar steps wind around a white marble drum while the distant Fresnel beam sweeps slow arcs across the evening clouds.',
    paintingRef: 'Cape Cod Morning (1950)',
  },
  {
    id: 'page-16-lighthouse',
    pageNumber: 16,
    chapterTitle: 'Chapter XVI · The Lightkeeper’s Belvedere',
    district: 'Cape Cod Lighthouse (165.0 m)',
    pos: [-11.5, 167.8, -20.0],
    lookAt: [-22.0, 173.0, -29.0],
    prose: 'At the summit of 1940s New York stands a whitewashed Maine lighthouse. Its crimson lantern turns steadily over brick avenues and shimmering sea alike.',
    paintingRef: 'The Lighthouse at Two Lights (1929)',
  },
];

/** Smoothly samples camera position, lookAt target, and active chapter along WOVEN_THREAD_PATH (`t` in [0, 1)). */
export function sampleWovenThreadPose(tNormalized: number): {
  position: Vec3Tuple;
  lookAt: Vec3Tuple;
  waypointIndex: number;
  segmentT: number;
} {
  const count = WOVEN_THREAD_PATH.length;
  const wrapped = ((tNormalized % 1) + 1) % 1;
  const scaled = wrapped * count;
  const idx = Math.floor(scaled) % count;
  const localT = scaled - Math.floor(scaled);
  // Smoothstep easing across each segment for painterly gliding motion
  const u = localT * localT * (3 - 2 * localT);

  const p0 = WOVEN_THREAD_PATH[(idx - 1 + count) % count];
  const p1 = WOVEN_THREAD_PATH[idx];
  const p2 = WOVEN_THREAD_PATH[(idx + 1) % count];
  const p3 = WOVEN_THREAD_PATH[(idx + 2) % count];

  const catmull = (a: number, b: number, c: number, d: number, s: number): number => {
    const s2 = s * s;
    const s3 = s2 * s;
    return (
      0.5 *
      (2 * b +
        (-a + c) * s +
        (2 * a - 5 * b + 4 * c - d) * s2 +
        (-a + 3 * b - 3 * c + d) * s3)
    );
  };

  const position: Vec3Tuple = [
    catmull(p0.pos[0], p1.pos[0], p2.pos[0], p3.pos[0], u),
    catmull(p0.pos[1], p1.pos[1], p2.pos[1], p3.pos[1], u),
    catmull(p0.pos[2], p1.pos[2], p2.pos[2], p3.pos[2], u),
  ];
  const lookAt: Vec3Tuple = [
    catmull(p0.lookAt[0], p1.lookAt[0], p2.lookAt[0], p3.lookAt[0], u),
    catmull(p0.lookAt[1], p1.lookAt[1], p2.lookAt[1], p3.lookAt[1], u),
    catmull(p0.lookAt[2], p1.lookAt[2], p2.lookAt[2], p3.lookAt[2], u),
  ];

  return { position, lookAt, waypointIndex: idx, segmentT: localT };
}

/** 18 Hidden Edward Hopper Secrets scattered across street, subway, spirals, balconies & sky-terraces. */
export interface HopperSecret {
  id: string;
  name: string;
  location: string;
  lore: string;
  x: number;
  y: number;
  z: number;
}

export const HOPPER_SECRETS: ReadonlyArray<HopperSecret> = [
  {
    id: 'secret-coffee-urn',
    name: 'Polished Silver Coffee Urn',
    location: 'Phillies Nighthawks Diner counter',
    lore: 'Still warm at 2:15 AM — engraved "Phillies · Greenwich & 14th".',
    x: -9.8,
    y: SIDEWALK_Y + 0.9,
    z: -10.5,
  },
  {
    id: 'secret-fedora',
    name: 'Grey Felt Fedora & Matchbook',
    location: 'Nighthawks corner booth',
    lore: 'Inside the matchbook cover: a sketched map of the 8th Street IND stairs.',
    x: -7.5,
    y: SIDEWALK_Y + 0.8,
    z: -12.6,
  },
  {
    id: 'secret-barber-key',
    name: 'Brass Barber Shop Key',
    location: 'Beside the Early Sunday Morning barber pole',
    lore: 'Tied with red twine — stamped "7th Ave · Closed Sundays".',
    x: 6.9,
    y: SIDEWALK_Y + 0.9,
    z: 14.2,
  },
  {
    id: 'secret-hydrant-note',
    name: 'Folded Morning Ledger',
    location: 'Near the Early Sunday Morning fire hydrant',
    lore: 'Lists sunrise angles measured in cadmium yellow and Venetian red.',
    x: 7.4,
    y: SIDEWALK_Y + 0.7,
    z: 20.5,
  },
  {
    id: 'secret-ticket-stub',
    name: '1939 Crimson Ticket Stub',
    location: 'New York Movie Theatre foyer',
    lore: 'Row A, Seat 12 — "Tonight: The Midnight Express".',
    x: -8.6,
    y: SIDEWALK_Y + 0.9,
    z: 13.8,
  },
  {
    id: 'secret-gas-cap',
    name: 'Enamel Mobilgas Medallion',
    location: 'Under the Gas roadside canopy',
    lore: 'Smells faintly of cedar needles and high-octane ethyl.',
    x: 10.4,
    y: SIDEWALK_Y + 0.9,
    z: -14.0,
  },
  {
    id: 'secret-ind-token',
    name: '1942 Nickel Subway Token',
    location: 'Sub-1 IND Subway platform bench',
    lore: 'Worn smooth by late-night conductors on the Eighth Avenue Local.',
    x: -1.8,
    y: SUB_1_Y + 0.9,
    z: -11.5,
  },
  {
    id: 'secret-route-card',
    name: 'Compartment C Timetable',
    location: 'Sub-1 IND Subway East kiosk',
    lore: 'All southbound locals pause 40 seconds beneath Phillies Diner.',
    x: 11.2,
    y: SUB_1_Y + 0.9,
    z: -4.5,
  },
  {
    id: 'secret-steam-gauge',
    name: 'Ivory-Dial Steam Gauge',
    location: 'Sub-2 Boiler Vault hearth',
    lore: 'Needle frozen at 19.42 PSI beside a charcoal study of iron arches.',
    x: -5.8,
    y: SUB_2_Y + 0.9,
    z: 17.8,
  },
  {
    id: 'secret-well-lantern',
    name: 'Terracotta Well-Spiral Lantern',
    location: 'Mid-turn of Subway Iron Well-Spiral',
    lore: 'Casts crisp amber bars across the riveted risers.',
    x: -7.4,
    y: -1.8,
    z: 23.0,
  },
  {
    id: 'secret-teacup',
    name: 'Celadon Chop Suey Teacup',
    location: '2F Chop Suey Tea Parlor window table',
    lore: 'A geometric slice of afternoon light bisects its saucer.',
    x: -9.8,
    y: FLOOR_2_Y + 0.9,
    z: -10.8,
  },
  {
    id: 'secret-opera-glasses',
    name: 'Mother-of-Pearl Opera Glasses',
    location: '2F New York Movie Crimson Balcony',
    lore: 'Focused not on the screen, but on the quiet silhouette by the drapes.',
    x: -9.4,
    y: FLOOR_2_Y + 0.9,
    z: 14.5,
  },
  {
    id: 'secret-sketchbook',
    name: 'Jo Hopper’s Leather Ledger',
    location: '3F Early Sunday Atelier Roof',
    lore: 'Entries record every canvas, pigment mixture, and shadow hour.',
    x: 11.5,
    y: FLOOR_3_Y + 0.9,
    z: 15.8,
  },
  {
    id: 'secret-el-punch',
    name: 'Conductor’s Brass Ticket Punch',
    location: 'Elevated Iron "El" Train platform',
    lore: 'Punches tiny crescent moons into paper transfers.',
    x: 12.2,
    y: EL_TRAIN_Y + 0.9,
    z: -2.0,
  },
  {
    id: 'secret-hotel-bell',
    name: 'Art Deco Brass Desk Bell',
    location: 'Mid-ascent landing of the Grand Hotel Helix',
    lore: 'Rings a soft major-ninth chord that lingers in the sandstone shaft.',
    x: 14.5,
    y: 36.5,
    z: -2.0,
  },
  {
    id: 'secret-sea-glass',
    name: 'Cape Cod Cobalt Sea-Glass',
    location: 'Threshold of Rooms by the Sea',
    lore: 'Found where sunlit floorboards meet the Atlantic horizon.',
    x: 18.8,
    y: SEA_ROOMS_Y + 0.9,
    z: -4.5,
  },
  {
    id: 'secret-palette-knife',
    name: 'Cadmium-Tipped Palette Knife',
    location: 'Art Deco Sandstone Penthouse easel',
    lore: 'Still glistening with Prussian blue, raw sienna, and zinc white.',
    x: -17.2,
    y: PENTHOUSE_Y + 0.9,
    z: -20.2,
  },
  {
    id: 'secret-fresnel-prism',
    name: 'Two Lights Fresnel Prism',
    location: 'Cape Cod Lighthouse Belvedere deck',
    lore: 'Splits city sodium glow into a ribbon of coastal gold.',
    x: -15.0,
    y: LIGHTHOUSE_Y + 1.0,
    z: -24.0,
  },
];

/** Returns a human-readable Hopper district name based on player position. */
export function getDistrictName(x: number, y: number, z: number): string {
  if (y < -6.4) return 'Sub-2 Steam & Coal Boiler Vault';
  if (y < -1.8) return 'Sub-1 IND Subway · 8th St Village';
  if (y >= 152) return 'Cape Cod Lighthouse Belvedere';
  if (y >= 104) return 'Art Deco Sandstone Penthouse';
  if (y >= 52) {
    if (x > 2) return 'Rooms by the Sea Coastal Chamber';
    return 'Coastal Skywalk & Lighthouse Base';
  }
  if (y >= 42) return 'Mid-Sky Steel Viaduct';
  if (y >= 13) return 'Elevated Iron "El" Train Platform';
  if (y >= 7.0) return '3F Early Sunday Atelier Roof';
  if (y >= 3.2) {
    if (z < 0 && x < 0) return '2F Chop Suey Tea Parlor';
    if (z > 0 && x < 0) return '2F New York Movie Crimson Balcony';
    return '2F Early Sunday Gallery';
  }
  if (x < -5 && z < -5) return 'Phillies Nighthawks Diner';
  if (x > 5 && z > 6) return 'Early Sunday Morning Shopfronts';
  if (x < -5 && z > 6) return 'New York Movie Theatre';
  if (x > 5 && z < -6) return 'Gas (Mobilgas Roadside Station)';
  return 'Greenwich Avenue Promenade';
}
