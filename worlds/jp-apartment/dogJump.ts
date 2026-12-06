import { Vector3 } from 'three/webgpu';
import { sweepBall } from './ballPhysics';
import { HALF_WIDTH, type ApartmentNavigation, type Solid } from './navigation';
import type { WindowEscape } from './windows';

export type DogJumpStyle = 'realistic' | 'comical';
const GRAVITY = 9.81;
const BODY_RADIUS = .24;
const BODY_CENTER = .31;
const FRAME_MARGIN = .3;

/** The physics translation owns the arc; animation supplies the leg/tuck pose. */
export function windowJumpVelocity(start: Vector3, pane: WindowEscape, crossZ: number,
  boxes: readonly Solid[], style: DogJumpStyle): Vector3 | undefined {
  if (pane.top - pane.bottom < .78 || pane.bottom > 1.5 ||
    crossZ < pane.z0 + FRAME_MARGIN || crossZ > pane.z1 - FRAME_MARGIN) return;
  const heights = style === 'comical'
    ? [Math.max(pane.bottom + .13, Math.min(1.55, pane.top - .65))]
    : [pane.bottom + .13, pane.bottom + .27, pane.bottom + .41];
  const previous = new Vector3(), next = new Vector3(), delta = new Vector3();
  for (const crossY of heights) {
    if (crossY + .65 > pane.top) continue;
    // Reach the sill close to the apex. The original mode retains its .42 s arc.
    const time = style === 'comical' ? .42 : Math.sqrt(2 * (crossY - start.y) / GRAVITY);
    const velocity = new Vector3((pane.side * HALF_WIDTH - start.x) / time,
      (crossY - start.y) / time + GRAVITY * time / 2, (crossZ - start.z) / time);
    if (Math.hypot(velocity.x, velocity.z) > 7.5) continue;
    const duration = time + .4 / Math.max(.1, Math.abs(velocity.x));
    // Only nearby surfaces can intersect this arc. Without this broad phase,
    // checking many takeoffs against every loose prop creates a visible hitch.
    const endX = start.x + velocity.x * duration, endZ = start.z + velocity.z * duration;
    const endY = start.y + velocity.y * duration - GRAVITY * duration * duration / 2;
    const apex = Math.max(0, Math.min(duration, velocity.y / GRAVITY));
    const lowY = Math.min(start.y, endY) + BODY_CENTER - BODY_RADIUS;
    const highY = start.y + velocity.y * apex - GRAVITY * apex * apex / 2 + BODY_CENTER + BODY_RADIUS;
    const nearby = boxes.filter(b => b.enabled !== false &&
      b.x1 >= Math.min(start.x, endX) - BODY_RADIUS && b.x0 <= Math.max(start.x, endX) + BODY_RADIUS &&
      b.z1 >= Math.min(start.z, endZ) - BODY_RADIUS && b.z0 <= Math.max(start.z, endZ) + BODY_RADIUS &&
      b.y1 >= lowY && b.y0 <= highY);
    previous.copy(start); previous.y += BODY_CENTER;
    if (nearby.some(b => previous.x > b.x0 - BODY_RADIUS && previous.x < b.x1 + BODY_RADIUS &&
      previous.y > b.y0 - BODY_RADIUS && previous.y < b.y1 + BODY_RADIUS &&
      previous.z > b.z0 - BODY_RADIUS && previous.z < b.z1 + BODY_RADIUS)) continue;
    let clear = true;
    for (let i = 1; i <= 32; i++) {
      const t = duration * i / 32;
      next.copy(start).addScaledVector(velocity, t); next.y += BODY_CENTER - GRAVITY * t * t / 2;
      if (sweepBall(previous, delta.copy(next).sub(previous), nearby, BODY_RADIUS)) { clear = false; break; }
      previous.copy(next);
    }
    if (clear) return velocity;
  }
}

/** Search both around and in front of furniture; never treat a nearest-cell route as arrival. */
export function findWindowLaunch(from: Vector3, pane: WindowEscape, nav: ApartmentNavigation,
  route: ReturnType<ApartmentNavigation['dogNavigator']>, boxes: readonly Solid[], style: DogJumpStyle) {
  if (pane.top - pane.bottom < .78 || pane.bottom > 1.5 || pane.z1 - pane.z0 < FRAME_MARGIN * 2) return;
  const lo = pane.z0 + FRAME_MARGIN, hi = pane.z1 - FRAME_MARGIN;
  const center = (lo + hi) / 2, hit = Math.max(lo, Math.min(hi, pane.crossZ));
  const crossings = [...new Set([hit, center, lo, hi])];
  for (const distance of [1.3, 1.65, 2, 2.4, .95, .65, 2.8]) {
    for (const offset of [0, -.38, .38, -.76, .76, -1.14, 1.14]) {
      for (const crossZ of crossings) {
        const start = new Vector3(pane.side * (HALF_WIDTH - distance), .018, crossZ + offset);
        if (!nav.canStandDog(start.x, start.z)) continue;
        if (!windowJumpVelocity(start, pane, crossZ, boxes, style)) continue;
        const end = route(from, start).at(-1);
        if (end && Math.hypot(end.x - start.x, end.z - start.z) < .025) return { start, crossZ };
      }
    }
  }
}
