import { Box3, Quaternion, Ray, Vector3 } from 'three/webgpu';
import { sweepBall } from './ballPhysics';
import { HALF_WIDTH, ROOM_END_Z, type Solid } from './navigation';
import { PROP_MATERIALS, type PropKind } from './propMaterials';
import type { PropWorld } from './propGlass';
import { CONTACT_EPS, extent, sweepProp } from './propCollision';
import { restingRotation } from './placement';

import { ApartmentPhysics, type PhysicsContact } from './physics';
export type HouseholdContact = PhysicsContact;
const zero = new Vector3();
export class HouseholdProp {
  readonly velocity = new Vector3();
  readonly angularVelocity = new Vector3();
  readonly rotation = new Quaternion();
  readonly half: Vector3;
  readonly material;
  readonly collider: Solid;
  carrier: 'player' | null = null;
  available = true;
  consumed = false;
  lost = false;
  pickupDelay = 0;
  readonly pickupReach = 2.2;
  sleeping = true;
  moved = false;
  readonly physics: ApartmentPhysics;
  get physicsEnabled() { return !this.carrier && !this.lost && !this.consumed; }
  readonly position: Vector3;
  readonly radius: number;
  readonly extents = new Vector3();
  support?: Solid;
  peers?: ReadonlyMap<Solid, HouseholdProp>;
  surfaceHit?: (ray: Ray) => number | undefined;
  /** Incoming contact snapshot from Rapier; both loose bodies receive the event. */
  onImpact?: (contact: HouseholdContact) => void;

  constructor(readonly kind: PropKind, center: Vector3, half: Vector3, solids: readonly Solid[], private readonly world?: PropWorld, collider?: Solid, physics?: ApartmentPhysics) {
    this.position = center.clone(); this.half = half.clone().max(new Vector3(.004, .004, .004));
    this.material = PROP_MATERIALS[kind]; this.radius = this.half.length();
    this.collider = collider ?? { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0, blocksPlayer: false };
    this.collider.blocksPlayer = false;
    this.physics = physics ?? new ApartmentPhysics(solids, world?.boxes);
    this.updateCollider();
    this.physics.add(this, () => this.half, kind === 'bowl' ? 'bowl' : 'box', this.material);
  }

  get boxes() { return this.physics.boxes(this.collider); }
  updateCollider() {
    extent(this.half, this.rotation, this.extents);
    for (const a of ['x', 'y', 'z'] as const) { this.collider[`${a}0`] = this.position[a] - this.extents[a]; this.collider[`${a}1`] = this.position[a] + this.extents[a]; }
    this.collider.enabled = this.physicsEnabled;
  }

  clearLine(from: Vector3, to: Vector3) {
    const localHit = to.clone().sub(this.position).applyQuaternion(this.rotation.clone().invert());
    const padded = (['x', 'y', 'z'] as const).some(a => Math.abs(localHit[a]) > this.half[a] + .0001);
    // A fingertip halo can extend in front of a wall; verify the real object in that case.
    const delta = (padded ? this.position : to).clone().sub(from), distance = delta.length(), ray = new Ray(from, delta.clone().normalize());
    if (sweepBall(from, delta, this.boxes.filter(box => !this.peers?.has(box)), 0)) return false;
    // Open bowls and plant foliage must not hide nearby props behind their coarse physics hulls.
    for (const [box, other] of this.peers ?? []) {
      if (other === this || box.enabled === false) continue;
      const hit = other.hitDistance(ray, 0);
      if (hit !== undefined && hit < distance - .001) return false;
    }
    return true;
  }
  hitDistance(ray: Ray, padding: number) {
    const exact = this.surfaceHit?.(ray);
    if (exact !== undefined) return exact;
    if (this.surfaceHit && padding <= 0) return undefined;
    const inverse = this.rotation.clone().invert();
    const local = ray.clone(); local.origin.sub(this.position).applyQuaternion(inverse); local.direction.applyQuaternion(inverse);
    const half = this.half.clone().addScalar(padding), hit = local.intersectBox(new Box3(half.clone().negate(), half), new Vector3());
    return hit ? hit.distanceTo(local.origin) : undefined;
  }
  takeByPlayer() {
    if (!this.available || this.lost || this.carrier) return;
    this.carrier = 'player'; this.moved = true; this.sleeping = false;
    this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this.updateCollider();
  }
  placeHeld(from: Vector3, desired: Vector3) {
    const start = from.clone();
    extent(this.half, this.rotation, this.extents);
    start.x = Math.max(-HALF_WIDTH + this.extents.x + .01, Math.min(HALF_WIDTH - this.extents.x - .01, start.x));
    start.z = Math.max(-ROOM_END_Z + this.extents.z + .01, Math.min(ROOM_END_Z - this.extents.z - .01, start.z));
    const delta = desired.clone().sub(start), hit = sweepProp(start, delta, this.half, this.rotation, this.boxes);
    this.position.copy(start).addScaledVector(delta, hit ? Math.max(0, hit.time - .015) : 1);
    this.separate(this.boxes); this.updateCollider();
  }
  throw(direction: Vector3) {
    if (this.carrier !== 'player') return;
    this.carrier = null; this.sleeping = false;
    this.velocity.copy(direction).normalize().multiplyScalar(this.material.impulse / this.material.mass); this.velocity.y += .9;
    const spin = this.kind === 'pillow' ? 2.2 : this.kind === 'book' || this.kind === 'record' ? 3.5 : 5;
    this.angularVelocity.set(direction.z * spin, spin * .3, -direction.x * spin);
    this.pickupDelay = .7; this.separate(this.boxes); this.updateCollider();
  }
  drop() {
    if (!this.carrier) return;
    this.carrier = null; this.sleeping = false;
    this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this.pickupDelay = .35;
    this.separate(this.boxes); this.updateCollider();
  }
  placementShape() { return { half: this.half.clone(), rotation: restingRotation(this.kind, this.half, this.rotation) }; }
  place(position: Vector3, rotation: Quaternion) {
    if (this.carrier !== 'player') return;
    this.carrier = null; this.wake(); this.support = undefined;
    this.position.copy(position); this.rotation.copy(rotation);
    this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this.pickupDelay = .35;
    this.updateCollider();
  }
  wake() { this.sleeping = false; this.moved = true; }

  /** Restore the original body without replacing its collider, callbacks or render batch. */
  reset(position: Vector3, rotation: Quaternion) {
    this.position.copy(position); this.rotation.copy(rotation);
    this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0);
    this.carrier = null; this.available = true; this.consumed = this.lost = this.moved = false;
    this.sleeping = true; this.pickupDelay = 0;
    this.support = undefined;
    this.updateCollider();
  }

  // Initial/held overlap correction is a placement query, not a second solver.
  private separate(boxes: readonly Solid[]) {
    for (let i = 0; i < 5; i++) {
      const hit = sweepProp(this.position, zero, this.half, this.rotation, boxes, true);
      if (!hit) break;
      this.position.addScaledVector(hit.normal, hit.depth + CONTACT_EPS);
    }
  }

  windowImpact(box: Solid, velocity: Vector3, normal: Vector3, point: Vector3) {
    return this.world?.impactProp(box, { kind: this.kind, material: this.material, point, normal, velocity: velocity.clone() }) ?? false;
  }
  beforePhysics(dt: number) { this.pickupDelay = Math.max(0, this.pickupDelay - dt); }
  afterPhysics(previous: Vector3) {
    this.moved ||= !this.sleeping || !this.position.equals(previous);
    if (this.position.y < -18 || Math.abs(this.position.x) > 30 || Math.abs(this.position.z) > 30) this.lost = true;
    this.updateCollider();
  }
  /** Standalone callers can step this world; the mounted room steps it once for all items. */
  step(dt: number) { this.physics.step(dt); }
}
