import type { FetchBall } from './ballPhysics';
import { Vector3 } from 'three/webgpu';

export const STOVE_TOP = .923;
/** Measured centers of the four raised elements in range.glb. */
export const BURNERS = [
  { x: 4.587235, z: -1.943135 }, { x: 4.587235, z: -1.616865 },
  { x: 4.854095, z: -1.943135 }, { x: 4.854095, z: -1.616865 },
] as const;
export const BURNER_RADIUS = .105;

function overlapsBurner(steak: FetchBall) {
  const inverse = steak.rotation.clone().invert(), half = steak.visualHalf;
  return BURNERS.some(b => {
    const local = new Vector3(b.x - steak.position.x, 0, b.z - steak.position.z).applyQuaternion(inverse);
    // Circle against the steak's oriented footprint, rather than its center.
    return Math.hypot(Math.max(0, Math.abs(local.x) - half.x), Math.max(0, Math.abs(local.z) - half.z)) < BURNER_RADIUS - .008;
  });
}

/** Heat and cooking persist while a steak is carried, but never reverse on cooling. */
export class StoveCooking {
  on = false;
  heat = 0;
  exposure = 0;
  blackSmokeAge = 0;
  smoke: 'none' | 'steam' | 'black' = 'none';
  get browned() { return Math.min(1, this.exposure / 8); }
  get charred() { return Math.min(1, Math.max(0, (this.exposure - 22) / 2)); }
  reset() { this.on = false; this.heat = this.exposure = this.blackSmokeAge = 0; this.smoke = 'none'; }

  update(dt: number, steak?: FetchBall) {
    const step = Math.max(0, Math.min(dt, .1));
    this.heat = Math.max(0, Math.min(1, this.heat + step * (this.on ? 1 / 5 : -1 / 8)));
    this.smoke = 'none';
    if (!steak) return;
    const touching = !steak.carrier && !steak.stored && !steak.consumed && !steak.lost &&
      steak.velocity.lengthSq() < .04 && Math.abs(steak.bottom - STOVE_TOP) < .028 &&
      overlapsBurner(steak);
    steak.onHotStove = touching && this.heat >= .55;
    if (steak.onHotStove) {
      steak.fetchRequested = false;
      this.exposure += step * this.heat;
    }
    if (this.exposure >= 22) {
      // Burnt remains burnt when lifted or when the stove cools down.
      steak.doneness = 'charred';
      steak.fetchRequested = false;
      this.blackSmokeAge = Math.min(10, this.blackSmokeAge + step);
    } else if (this.exposure >= 8) steak.doneness = 'cooked';
    if (steak.onHotStove && this.blackSmokeAge < 10) this.smoke = this.exposure >= 22 ? 'black' : 'steam';
  }
}
