import { Box3, Quaternion, Ray, Sphere, Vector3 } from 'three/webgpu';
import { restingRotation } from './placement';
import { CONTACT_EPS, extent, sweepProp } from './propCollision';
import { ApartmentPhysics } from './physics';
import type { WindowEscape } from './windows';
import { CEILING, ROOM_END_Z, HALF_WIDTH, DOG_BED, type Solid } from './navigation';

export const BALL_RADIUS = 0.075;
const EPS = 0.0001;
const axes = ['x', 'y', 'z'] as const;
export type ToyKind = 'ball' | 'bone' | 'steak';
export interface ToyWorld { readonly boxes: readonly Solid[]; impact(box: Solid, kind: ToyKind, velocity: Vector3, contactPoint?: Vector3): boolean; crossedWindow(from: Vector3, to: Vector3, radius: number): WindowEscape | undefined; }
let throwOrder = 0;
type Hit = { time: number; normal: Vector3; box: Solid };

/** Continuous sphere sweep against the same solid bounds used by the room. */
export function sweepBall(from: Vector3, delta: Vector3, boxes: readonly Solid[], radius = BALL_RADIUS): Hit | null {
  let closest: Hit | null = null;
  for (const box of boxes) {
    if (box.enabled === false) continue;
    let enter = -Infinity, leave = Infinity;
    let normalAxis: 'x' | 'y' | 'z' = 'x', normalSign = 0;
    for (const axis of axes) {
      const low = box[`${axis}0`] - radius, high = box[`${axis}1`] + radius;
      if (Math.abs(delta[axis]) < 1e-10) {
        if (from[axis] < low || from[axis] > high) { leave = -Infinity; break; }
      } else {
        const a = (low - from[axis]) / delta[axis], b = (high - from[axis]) / delta[axis];
        const near = Math.min(a, b);
        if (near > enter) { enter = near; normalAxis = axis; normalSign = a < b ? -1 : 1; }
        leave = Math.min(leave, Math.max(a, b));
      }
    }
    if (enter >= -EPS && enter <= 1 && enter <= leave && delta[normalAxis] * normalSign < 0 && (!closest || enter < closest.time)) {
      const normal = new Vector3(); normal[normalAxis] = normalSign;
      closest = { time: Math.max(0, enter), normal, box };
    }
  }
  return closest;
}

export class FetchBall {
  readonly position = new Vector3(DOG_BED.x + 0.43, BALL_RADIUS, DOG_BED.z + 0.41);
  readonly velocity = new Vector3();
  readonly rotation = new Quaternion();
  readonly angularVelocity = new Vector3();
  sleeping = false;
  readonly collider: Solid = { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0, blocksPlayer: false };
  readonly physics: ApartmentPhysics;
  get physicsEnabled() { return !this.carrier && !this.stored && !this.consumed && !this.lost; }
  get bottom() { return this.position.y - extent(this.visualHalf, this.rotation).y; }
  /** Measured model bounds, centered in its natural resting orientation. */
  readonly visualHalf = new Vector3();
  carrier: 'player' | 'dog' | null = null;
  fetchRequested = false;
  throwId = 0;
  pickupDelay = 0;
  throwOrder = 0;
  stored = false;
  available = true;
  consumed = false;
  doneness: 'raw' | 'cooked' | 'charred' = 'raw';
  onHotStove = false;
  get dogInterested() { return this.doneness !== 'charred' && !this.onHotStove; }
  lost = false;
  escapedThrough?: WindowEscape;
  readonly radius: number;
  get pickupReach() { return this.kind === 'steak' ? 4 : 2.2; }
  readonly kind: ToyKind;
  surfaceHit?: (ray: Ray) => number | undefined;
  get boxes(): readonly Solid[] { return this.physics.boxes(this.collider); }

  constructor(solids: readonly Solid[], kind: ToyKind = 'ball', private readonly world?: ToyWorld, physics?: ApartmentPhysics) {
    this.kind = kind; this.radius = kind === 'bone' ? .055 : kind === 'steak' ? .045 : BALL_RADIUS;
    this.visualHalf.setScalar(this.radius);
    this.physics = physics ?? new ApartmentPhysics(solids, world?.boxes);
    this.physics.add(this, () => this.visualHalf, kind === 'ball' ? 'ball' : 'box', {
      mass: kind === 'ball' ? .16 : kind === 'bone' ? .12 : .22,
      bounce: kind === 'steak' ? 0 : .62, friction: kind === 'steak' ? .95 : .55,
      drag: .12, spinDamping: kind === 'steak' ? 2 : .7,
    });
    this.updateCollider();
  }

  hitDistance(ray: Ray, padding: number) {
    const exact = this.surfaceHit?.(ray);
    if (exact !== undefined) return exact;
    if (this.surfaceHit && padding <= 0) return undefined;
    if (this.kind === 'ball') {
      const hit = ray.intersectSphere(new Sphere(this.position, this.radius + padding), new Vector3());
      return hit?.distanceTo(ray.origin);
    }
    const inverse = this.rotation.clone().invert(), local = ray.clone();
    local.origin.sub(this.position).applyQuaternion(inverse); local.direction.applyQuaternion(inverse);
    const half = this.visualHalf.clone().addScalar(padding);
    const hit = local.intersectBox(new Box3(half.clone().negate(), half), new Vector3());
    return hit?.distanceTo(local.origin);
  }

  clearLine(from: Vector3, to: Vector3, radius = 0): boolean {
    // Selection ends at the visible surface. Expanding its supporting counter
    // can otherwise occlude a thin steak even when its top is plainly visible.
    const local = to.clone().sub(this.position).applyQuaternion(this.rotation.clone().invert());
    const padded = this.kind === 'ball' ? local.length() > this.radius + .0001 :
      axes.some(axis => Math.abs(local[axis]) > this.visualHalf[axis] + .0001);
    // Touch tolerance may extend in front of an obstacle; it must not allow a
    // hidden toy to be picked through a fridge door or another solid.
    const boxes = this.boxes;
    return !sweepBall(from, to.clone().sub(from), boxes, radius) &&
      (!padded || !sweepBall(from, this.position.clone().sub(from), boxes, radius));
  }

  private confine(point: Vector3) {
    const half = extent(this.visualHalf, this.rotation);
    point.x = Math.max(-HALF_WIDTH + half.x + EPS, Math.min(HALF_WIDTH - half.x - EPS, point.x));
    point.y = Math.max(half.y + EPS, Math.min(CEILING - half.y - EPS, point.y));
    point.z = Math.max(-ROOM_END_Z + half.z + EPS, Math.min(ROOM_END_Z - half.z - EPS, point.z));
  }

  private separate() {
    // A held toy can overlap a surface at release, or the player's hand can
    // already be across a portal. Start free motion on the room's side of it.
    const boxes = this.boxes;
    for (let pass = 0; pass < 4; pass++) {
      this.confine(this.position);
      if (this.kind !== 'ball') {
        const hit = sweepProp(this.position, new Vector3(), this.visualHalf, this.rotation, boxes, true);
        if (!hit) break;
        this.position.addScaledVector(hit.normal, hit.depth + CONTACT_EPS);
        continue;
      }
      for (const box of boxes) {
        if (box.enabled === false) continue;
        if (!axes.every(axis => this.position[axis] > box[`${axis}0`] - this.radius && this.position[axis] < box[`${axis}1`] + this.radius)) continue;
        let distance = Infinity, shift = 0, direction: 'x' | 'y' | 'z' = 'y';
        for (const axis of axes) {
          for (const face of [box[`${axis}0`] - this.radius - EPS, box[`${axis}1`] + this.radius + EPS]) {
            const amount = face - this.position[axis];
            if (Math.abs(amount) < distance) { distance = Math.abs(amount); shift = amount; direction = axis; }
          }
        }
        this.position[direction] += shift;
      }
    }
    this.confine(this.position);
  }

  /** Keep a held ball in front of a nearby wall, including in the chase camera. */
  placeHeld(from: Vector3, desired: Vector3) {
    const start = from.clone();
    this.confine(start);
    const delta = desired.clone().sub(start), hit = this.kind === 'ball' ? sweepBall(start, delta, this.boxes, this.radius) :
      sweepProp(start, delta, this.visualHalf, this.rotation, this.boxes);
    this.position.copy(start).addScaledVector(delta, hit ? Math.max(0, hit.time - 0.015) : 1);
    this.separate(); this.updateCollider();
  }

  takeByPlayer() {
    if (this.consumed || !this.available) return;
    this.stored = false; this.escapedThrough = undefined; this.lost = false;
    this.onHotStove = false;
    this.carrier = 'player'; this.sleeping = false;
    this.fetchRequested = false;
    this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this.updateCollider();
  }

  throw(direction: Vector3) {
    if (this.carrier !== 'player') return;
    this.carrier = null; this.sleeping = false;
    this.velocity.copy(direction).normalize().multiplyScalar(7.5);
    this.velocity.y += 1.3;
    if (this.kind !== 'ball') this.angularVelocity.set(direction.z * 3, .8, -direction.x * 3);
    this.updateCollider();
    this.fetchRequested = this.dogInterested;
    this.throwId++; this.throwOrder = ++throwOrder;
    this.pickupDelay = 1.0;
  }

  consume() { this.consumed = true; this.carrier = null; this.fetchRequested = false; this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this.updateCollider(); }

  takeByDog() { this.carrier = 'dog'; this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this.updateCollider(); }

  drop() {
    this.carrier = null; this.sleeping = false;
    this.fetchRequested = false;
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0); this.pickupDelay = 0.45;
    this.separate(); this.updateCollider();
  }

  placementShape() {
    const half = this.visualHalf.clone();
    return { half, rotation: restingRotation(this.kind, half, this.rotation) };
  }
  place(position: Vector3, rotation: Quaternion) {
    if (this.carrier !== 'player') return;
    this.position.copy(position); this.rotation.copy(rotation);
    this.carrier = null; this.stored = false; this.fetchRequested = false; this.sleeping = false;
    this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this.pickupDelay = .45; this.updateCollider();
  }

  reset(position: Vector3, rotation: Quaternion, stored: boolean) {
    this.position.copy(position); this.rotation.copy(rotation); this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this.sleeping = false;
    this.carrier = null; this.fetchRequested = this.consumed = this.lost = this.onHotStove = false;
    this.throwId = this.throwOrder = this.pickupDelay = 0;
    this.escapedThrough = undefined; this.doneness = 'raw'; this.stored = stored; this.available = !stored; this.updateCollider();
  }

  updateCollider() {
    const e = extent(this.visualHalf, this.rotation);
    for (const a of ['x', 'y', 'z'] as const) { this.collider[`${a}0`] = this.position[a] - e[a]; this.collider[`${a}1`] = this.position[a] + e[a]; }
    this.collider.enabled = this.physicsEnabled;
  }
  windowImpact(box: Solid, velocity: Vector3, _normal: Vector3, point: Vector3) {
    return this.world?.impact(box, this.kind, velocity, point) ?? false;
  }
  absorbImpact(box: Solid) { return this.kind === 'steak' && !!box.windowId && box.enabled !== false; }
  beforePhysics(dt: number) { this.pickupDelay = Math.max(0, this.pickupDelay - dt); }
  afterPhysics(previous: Vector3) {
    this.escapedThrough ??= this.world?.crossedWindow(previous, this.position, Math.min(this.visualHalf.y, this.radius));
    if (this.position.y < -18) this.lost = true;
    this.updateCollider();
  }
  step(dt: number) { this.physics.step(dt); }
}
