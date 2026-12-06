import * as THREE from 'three/webgpu';
import type { WorldContext } from '@portalverse/core/types';
import type { HouseholdProp } from './propPhysics';
import type { LooseProp } from './props';
import type { Studio } from './studio';
import { HALF_WIDTH, ROOM_END_Z, type Solid } from './navigation';

/** A live, room-local source. Returning null also cancels a drink already underway. */
export interface DrinkingWater { readonly collider?: Solid; drinkingPosition(): THREE.Vector3 | null }

export class WaterBowlState implements DrinkingWater {
  hasWater = true;
  readonly spillPosition = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  constructor(readonly body: HouseholdProp) {}
  get collider() { return this.body.collider; }
  reset() { this.hasWater = true; this.spillPosition.set(0, 0, 0); }

  spill() {
    if (!this.hasWater) return;
    this.hasWater = false;
    // One small puddle per visit; its position never follows the thrown bowl.
    this.spillPosition.copy(this.body.position).setY(.021);
  }
  update() {
    const b = this.body;
    this.up.set(0, 1, 0).applyQuaternion(b.rotation);
    if (!b.carrier && (b.velocity.length() > .7 || b.angularVelocity.length() > 1.2) || this.up.y < .93 || b.lost) this.spill();
  }
  drinkingPosition() {
    const b = this.body;
    if (!this.hasWater || b.carrier || b.lost || b.position.y > .16 || b.velocity.length() > .12 ||
      this.up.set(0, 1, 0).applyQuaternion(b.rotation).y < .98) return null;
    return b.position.clone().add(new THREE.Vector3(0, .021, 0).applyQuaternion(b.rotation));
  }

}

/** A low, irregular wet patch: the floor remains visible through its dark tint and clearcoat. */
function puddleGeometry() {
  const shape = new THREE.Shape(), points: THREE.Vector2[] = [];
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24, r = .29 * (1 + .13 * Math.sin(3 * a + .7) + .07 * Math.cos(5 * a));
    points.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r * .73));
  }
  shape.setFromPoints(points); shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

export function mountWaterBowl(ctx: WorldContext, s: Studio, props: readonly LooseProp[]) {
  const prop = props.find(p => p.root.children.some(c => c.userData.waterBowl));
  if (!prop) throw new Error('Water bowl must be registered with the household inventory');
  const state = new WaterBowlState(prop.body);
  const waterMaterial = s.material(new THREE.MeshPhysicalMaterial({ color: '#a4b8b5', transparent: true, opacity: .56,
    roughness: .13, metalness: 0, clearcoat: 1, clearcoatRoughness: .06, depthWrite: false }));
  const surface = new THREE.Mesh(s.geometry(new THREE.CircleGeometry(.098, 48)), waterMaterial);
  surface.name = 'Water inside bowl'; surface.rotation.x = -Math.PI / 2; surface.position.y = .021;
  surface.userData.apartmentCollision = false; surface.userData.apartmentDynamic = true;
  prop.root.add(surface);
  const puddle = new THREE.Mesh(s.geometry(puddleGeometry()), s.material(new THREE.MeshPhysicalMaterial({
    color: '#606d69', transparent: true, opacity: .23, roughness: .08, metalness: .08,
    clearcoat: 1, clearcoatRoughness: .035, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  })));
  puddle.name = 'Spilled water'; puddle.userData.apartmentDynamic = true;
  puddle.rotation.x = -Math.PI / 2; puddle.visible = false; s.root.add(puddle);
  ctx.precompile?.(puddle);
  const initialPuddle = new Float32Array(puddle.geometry.getAttribute('position').array);
  let disposed = false, spread = false;
  prop.body.onImpact = contact => {
    const speed = -contact.velocity.dot(contact.normal);
    if (speed > .45 && contact.impulse > .003) state.spill();
  };
  const update = () => {
    if (disposed) return;
    state.update();
    surface.visible = state.hasWater && !prop.body.lost;
    puddle.visible = !state.hasWater && Math.abs(state.spillPosition.x) < HALF_WIDTH && Math.abs(state.spillPosition.z) < ROOM_END_Z;
    puddle.position.copy(state.spillPosition);
    if (puddle.visible && !spread) {
      spread = true;
      // Stop the wet footprint at nearby walls/room edges, including the station wall.
      const positions = puddle.geometry.getAttribute('position'), ray = new THREE.Ray(), bounds = new THREE.Box3(), hit = new THREE.Vector3();
      ray.origin.copy(state.spillPosition);
      for (let i = 0; i < positions.count; i++) {
        const dx = positions.getX(i), dz = -positions.getY(i), length = Math.hypot(dx, dz);
        ray.direction.set(dx, 0, dz).normalize();
        let distance = length;
        for (const b of s.nav.collisionBoxes) {
          if (b.enabled === false || b.blocksPlayer === false || b.y0 > .08 || b.y1 < .3) continue;
          bounds.min.set(b.x0, -1, b.z0); bounds.max.set(b.x1, 1, b.z1);
          if (ray.intersectBox(bounds, hit)) distance = Math.min(distance, Math.max(0, hit.distanceTo(ray.origin) - .006));
        }
        ray.at(distance, hit);
        hit.x = THREE.MathUtils.clamp(hit.x, -HALF_WIDTH + .006, HALF_WIDTH - .006);
        hit.z = THREE.MathUtils.clamp(hit.z, -ROOM_END_Z + .006, ROOM_END_Z - .006);
        positions.setXY(i, hit.x - ray.origin.x, ray.origin.z - hit.z);
      }
      positions.needsUpdate = true; puddle.geometry.computeBoundingSphere();
    }
    prop.root.userData.water = { full: state.hasWater, position: prop.body.position.toArray(), spill: state.hasWater ? null : state.spillPosition.toArray() };
  };
  // Run after both household and fetch physics so a spill hides water in the same frame.
  ctx.onDispose(() => { disposed = true; prop.body.onImpact = undefined; surface.removeFromParent(); puddle.removeFromParent(); });
  return { state, update, surface, puddle, reset() {
    state.reset(); spread = false;
    const positions = puddle.geometry.getAttribute('position');
    positions.array.set(initialPuddle); positions.needsUpdate = true; puddle.geometry.computeBoundingSphere();
    update();
  } };
}
