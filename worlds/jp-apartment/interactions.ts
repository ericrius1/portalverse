import { Box3, Ray, Raycaster, Vector3, type Object3D } from 'three/webgpu';
import type { Solid } from './navigation';

/** Scene actions share the pickup handler's gesture and input ownership. */
export interface ApartmentInteraction {
  hit(ray: Ray, cameraReach?: number): number | undefined;
  reachable?(feet: Vector3, target: Vector3): boolean;
  activate(): void;
  hint?(): string;
}
export const INTERACTION_REACH = 2.35;

/** Raise the reaching hand for a shelf without borrowing the chase camera's position. */
export function playerHand(feet: Vector3, target: Vector3) {
  return feet.clone().setY(Math.min(feet.y + 1.75, Math.max(feet.y + 1.32, target.y + .05)));
}

/** Camera travel is not arm reach: a chase camera can sit well behind its player. */
export function interactionRayReach(camera: Vector3, player: Vector3) {
  return camera.distanceTo(player) + INTERACTION_REACH;
}

/** The same bounded, solid-occluded ray is used for pointer, keyboard and HUD actions. */
export function visibleInteraction(ray: Ray, distance: number | undefined, solids: readonly Solid[], ignore: readonly Solid[] = [], reach = INTERACTION_REACH) {
  if (distance === undefined || distance < 0 || distance > reach) return undefined;
  const bounds = new Box3(), point = new Vector3();
  for (const solid of solids) {
    if (solid.enabled === false || ignore.includes(solid)) continue;
    bounds.min.set(solid.x0, solid.y0, solid.z0); bounds.max.set(solid.x1, solid.y1, solid.z1);
    if (bounds.containsPoint(ray.origin)) return undefined;
    if (ray.intersectBox(bounds, point) && point.distanceTo(ray.origin) < distance - .012) return undefined;
  }
  return distance;
}

/** Raycast actual moving surfaces instead of their broad collision AABB. */
export function surfaceInteraction(object: Object3D, solids: readonly Solid[], ignore: readonly Solid[], activate: () => void): ApartmentInteraction {
  const raycaster = new Raycaster();
  return {
    hit(ray, cameraReach = INTERACTION_REACH) {
      object.updateWorldMatrix(true, true);
      raycaster.ray.copy(ray);
      return visibleInteraction(ray, raycaster.intersectObject(object, true)[0]?.distance, solids, ignore, cameraReach);
    },
    reachable(feet, target) {
      const hand = playerHand(feet, target), distance = hand.distanceTo(target);
      const ray = new Ray(hand, target.clone().sub(hand).normalize());
      return visibleInteraction(ray, distance, solids, ignore, distance + .001) !== undefined;
    },
    activate,
  };
}
