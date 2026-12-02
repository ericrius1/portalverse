/**
 * Moving floors the player can stand on and ride: subway/El car floors and streetcar floors.
 * `transit.ts` rewrites these every frame; `terrain.ts` treats them as walkable surfaces and the
 * room collider carries a rider along by the floor's movement since the last frame.
 */
export interface RideableFloor {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Floor height (feet), metres. */
  y: number;
  /** Movement of this floor since the previous transit update (metres). */
  dx: number;
  dz: number;
}

const floors: RideableFloor[] = [];
let carryPending = false;

/** Replace the live rideable floors (called once per transit update). */
export function setRideableFloors(next: ReadonlyArray<RideableFloor>): void {
  floors.length = 0;
  for (const f of next) floors.push(f);
  carryPending = true;
}

export function clearRideableFloors(): void {
  floors.length = 0;
  carryPending = false;
}

/** Highest rideable floor under (x, z) within step reach of `fromY`, or -Infinity. */
export function rideableFloorHeight(x: number, z: number, reachY: number): number {
  let best = -Infinity;
  for (const f of floors) {
    if (x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ && f.y <= reachY && f.y > best) best = f.y;
  }
  return best;
}

/** The floor the feet are standing on, if any (feet within 0.35 m of the floor). */
export function rideableFloorUnder(x: number, y: number, z: number): RideableFloor | null {
  for (const f of floors) {
    if (x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ && Math.abs(y - f.y) < 0.35) return f;
  }
  return null;
}

/**
 * Carry offset for this frame: the movement of the floor under the feet, applied once per transit
 * update even if the collider is asked several times.
 */
export function consumeCarry(x: number, y: number, z: number): [number, number] {
  if (!carryPending) return [0, 0];
  const f = rideableFloorUnder(x, y, z);
  if (!f) return [0, 0];
  carryPending = false;
  return [f.dx, f.dz];
}
