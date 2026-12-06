import type { Vector3 } from 'three/webgpu';
import type { Solid } from './navigation';
import type { ToyWorld } from './ballPhysics';
import { breaksGlass, type PropKind, type PropMaterial } from './propMaterials';

export type PropImpact = {
  kind: PropKind; material: PropMaterial; point: Vector3; normal: Vector3; velocity: Vector3;
};
export type PropWorld = Pick<ToyWorld, 'boxes' | 'crossedWindow'> & {
  impactProp(box: Solid, impact: PropImpact): boolean;
};

/** Small bridge to the window owner's effect; never fractures or mutates panes here.
 * The optional fourth argument is the real surface contact, ready for localized shattering.
 * An effect may implement impactProp directly to inspect mass/hardness/normal as well.
 */
export function householdGlass(world: ToyWorld & { impactProp?: PropWorld['impactProp'] }): PropWorld {
  return {
    get boxes() { return world.boxes; },
    crossedWindow: (from, to, radius) => world.crossedWindow(from, to, radius),
    impactProp(box, impact) {
      if (!box.windowId || !breaksGlass(impact.material, impact.velocity, impact.normal)) return false;
      if (world.impactProp) return world.impactProp(box, impact);
      const fracture = world.impact as (box: Solid, kind: 'bone', velocity: Vector3, point?: Vector3) => boolean;
      return fracture.call(world, box, 'bone', impact.velocity, impact.point);
    },
  };
}
