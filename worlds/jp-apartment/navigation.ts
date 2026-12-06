import type { RoomCollider, Vec3Tuple } from '@portalverse/core/types';

export const HALF_WIDTH = 5.2;
export const ROOM_END_Z = 6.8;
export const GATE_Z = ROOM_END_Z - 0.9;
export const CEILING = 3.08;
export const DOOR_WIDTH = 1.72;
export const DOOR_HEIGHT = 2.39;
export const DOG_BED = { x: -1.08, z: 4.62 };
export const WATER_BOWL = { x: -0.76, z: -0.45 };
export const FOOD_BOWL = { x: -0.76, z: -0.78 };
export const BOWL_RADIUS = 0.123;
export const DRINK_SPOT = { x: WATER_BOWL.x + 0.39, z: WATER_BOWL.z };

type Point = { x: number; z: number };
export type Solid = { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number; enabled?: boolean; blocksPlayer?: boolean; blocksToys?: boolean; windowId?: string };

function nearBox(x: number, z: number, b: Solid, r: number) {
  return x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r;
}

/** The builder registers the actual placed solids, including the fitted furniture.
 *  Both the dog and the camera therefore use the same plan as the walker. */
export class ApartmentNavigation implements RoomCollider {
  private readonly solids: Solid[] = [];
  private revision = 0;
  changed() { this.revision++; }
  get version() { return this.revision; }

  get collisionBoxes(): readonly Solid[] { return this.solids; }

  add(x: number, y: number, z: number, w: number, h: number, d: number) {
    const box: Solid = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: y - h / 2, y1: y + h / 2 };
    this.solids.push(box); this.changed();
    return box;
  }

  move(from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number, height: number): [number, number] {
    // Animated doors move after the avatar's walking step. Recover any overlap
    // they introduced before testing the next step, including when standing still.
    // Otherwise every small movement remains inside the blocker and gets rejected.
    const recovered = this.recoverPosition({ x: from[0], z: from[2] }, radius,
      box => box.blocksPlayer !== false && box.y0 < to[1] + height);
    if (!recovered) return this.moveAgainstSolids(from, to, radius, height, true);
    const start: Vec3Tuple = [recovered.x, from[1], recovered.z];
    const target: Vec3Tuple = [recovered.x + to[0] - from[0], to[1], recovered.z + to[2] - from[2]];
    return this.moveAgainstSolids(start, target, radius, height, true);
  }

  moveDog(from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number, height: number): [number, number] {
    return this.moveAgainstSolids(from, to, radius, height, false);
  }

  canStandDog(x: number, z: number, radius = .25) {
    return Math.abs(x) <= HALF_WIDTH - radius && Math.abs(z) <= ROOM_END_Z - radius &&
      !this.solids.some(b => b.enabled !== false && b.y0 < .65 && nearBox(x, z, b, radius));
  }

  /** A swinging door or loose prop can move into the dog between walking steps. */
  recoverDogPosition(from: Point, radius = .25): Point | undefined {
    return this.recoverPosition(from, radius, box => box.y0 < .65);
  }

  /** Choose the nearest clear edge, checking all walls rather than only the moving obstacle. */
  private recoverPosition(from: Point, radius: number, blocks: (box: Solid) => boolean): Point | undefined {
    const overlaps = this.solids.filter(b => b.enabled !== false && blocks(b) && nearBox(from.x, from.z, b, radius));
    if (!overlaps.length) return undefined;
    const xs = [from.x], zs = [from.z], r = radius + .001;
    for (const box of overlaps) {
      xs.push(box.x0 - r, box.x1 + r); zs.push(box.z0 - r, box.z1 + r);
    }
    let best: Point | undefined, distance = Infinity;
    for (const x of xs) for (const z of zs) {
      const d = (x - from.x) ** 2 + (z - from.z) ** 2;
      if (d < distance && Math.abs(x) <= HALF_WIDTH - radius && Math.abs(z) <= ROOM_END_Z - radius &&
        !this.solids.some(b => b.enabled !== false && blocks(b) && nearBox(x, z, b, radius))) {
        best = { x, z }; distance = d;
      }
    }
    return best;
  }

  private moveAgainstSolids(from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number, height: number, player: boolean): [number, number] {
    let x = from[0],
      z = from[2];
    const dx = to[0] - x,
      dz = to[2] - z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
    const blocks = (px: number, pz: number) => this.solids.some((b) => b.enabled !== false && (!player || b.blocksPlayer !== false) && b.y0 < to[1] + height && nearBox(px, pz, b, radius));
    for (let i = 0; i < steps; i++) {
      if (!blocks(x + dx / steps, z)) x += dx / steps;
      if (!blocks(x, z + dz / steps)) z += dz / steps;
    }
    return [x, z];
  }

  clipCamera(from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number): Vec3Tuple {
    const delta = to.map((p, i) => p - from[i]);
    let fraction = 1;
    for (const b of this.solids) {
      if (b.enabled === false || b.blocksPlayer === false) continue;
      let enter = 0,
        leave = 1;
      const lo = [b.x0 - radius, b.y0 - radius, b.z0 - radius],
        hi = [b.x1 + radius, b.y1 + radius, b.z1 + radius];
      for (let i = 0; i < 3; i++) {
        if (Math.abs(delta[i]) < 1e-8) {
          if (from[i] < lo[i] || from[i] > hi[i]) {
            leave = -1;
            break;
          }
        } else {
          const a = (lo[i] - from[i]) / delta[i],
            c = (hi[i] - from[i]) / delta[i];
          enter = Math.max(enter, Math.min(a, c));
          leave = Math.min(leave, Math.max(a, c));
        }
      }
      if (enter > 0 && enter <= leave) fraction = Math.min(fraction, enter);
    }
    return [
      Math.max(-HALF_WIDTH + 0.12, Math.min(HALF_WIDTH - 0.12, from[0] + delta[0] * fraction)),
      Math.max(radius, Math.min(CEILING - radius, from[1] + delta[1] * fraction)),
      Math.max(-ROOM_END_Z + 0.1, Math.min(ROOM_END_Z - 0.1, from[2] + delta[2] * fraction)),
    ];
  }

  /** Bake a small floor raster once, then flood only occasionally when the dog's goal changes. */
  dogNavigator(margin = 0.32) {
    const cell = 0.22;
    const width = Math.floor((HALF_WIDTH * 2 - 2 * margin) / cell) + 1;
    const depth = Math.floor((ROOM_END_Z * 2 - 2 * margin) / cell) + 1;
    const points: Point[] = [],
      open = new Uint8Array(width * depth);
    for (let i = 0; i < open.length; i++) {
      const x = -HALF_WIDTH + margin + (i % width) * cell,
        z = -ROOM_END_Z + margin + Math.floor(i / width) * cell;
      points.push({ x, z });
      open[i] = Number(!this.solids.some((b) => b.enabled !== false && b.y0 < 0.65 && nearBox(x, z, b, margin)));
    }
    let bakedRevision = this.revision;
    const refresh = () => {
      if (bakedRevision === this.revision) return;
      for (let i = 0; i < points.length; i++) open[i] = Number(!this.solids.some(b => b.enabled !== false && b.y0 < 0.65 && nearBox(points[i].x, points[i].z, b, margin)));
      bakedRevision = this.revision;
    };
    const nearest = (p: Point) => {
      let best = -1,
        dist = Infinity;
      for (let i = 0; i < points.length; i++) {
        if (!open[i]) continue;
        const d = (points[i].x - p.x) ** 2 + (points[i].z - p.z) ** 2;
        if (d < dist) {
          dist = d;
          best = i;
        }
      }
      return best;
    };
    const prev = new Int32Array(open.length),
      queue = new Int32Array(open.length);
    const clear = (a: Point, b: Point) => {
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (cell / 2));
      for (let step = 1; step <= steps; step++) {
        const t = step / steps, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        if (this.solids.some(box => box.enabled !== false && box.y0 < .65 && nearBox(x, z, box, margin))) return false;
      }
      return true;
    };
    return (from: Point, goal: Point): Point[] => {
      // Never send a nearby pursuit backward to its nearest raster cell first.
      if (this.canStandDog(goal.x, goal.z, margin) && clear(from, goal)) return [{ x: goal.x, z: goal.z }];
      refresh();
      const start = nearest(from),
        end = nearest(goal);
      if (start < 0 || end < 0) return [];
      prev.fill(-1);
      prev[start] = start;
      queue[0] = start;
      let tail = 1,
        best = start,
        bestDistance = Infinity;
      for (let head = 0; head < tail; head++) {
        const i = queue[head],
          p = points[i],
          d = (p.x - goal.x) ** 2 + (p.z - goal.z) ** 2;
        if (d < bestDistance) {
          bestDistance = d;
          best = i;
        }
        if (i === end) break;
        for (const n of [i - width, i + width, i % width > 0 ? i - 1 : -1, i % width < width - 1 ? i + 1 : -1]) {
          if (!open[n] || prev[n] !== -1) continue;
          prev[n] = i;
          queue[tail++] = n;
        }
      }
      const path: Point[] = [];
      for (let i = best; i !== start; i = prev[i]) path.push(points[i]);
      path.push(points[start]);
      path.reverse();
      const turns: Point[] = [];
      let anchor = from;
      for (let i = 1; i < path.length; i++) {
        if (clear(anchor, path[i])) continue;
        anchor = path[i - 1];
        turns.push(anchor);
      }
      turns.push(path[path.length - 1]);
      if (Math.abs(goal.x) <= HALF_WIDTH - margin && Math.abs(goal.z) <= ROOM_END_Z - margin &&
        !this.solids.some(box => box.enabled !== false && box.y0 < 0.65 && nearBox(goal.x, goal.z, box, margin)) &&
        clear(turns[turns.length - 1], goal)) turns.push({ x: goal.x, z: goal.z });
      return turns;
    };
  }
}
