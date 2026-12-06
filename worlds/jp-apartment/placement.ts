import { Box3, Euler, Quaternion, Ray, Vector3 } from 'three/webgpu';
import type { Solid } from './navigation';
import { extent, sweepProp } from './propCollision';
import { INTERACTION_REACH, playerHand } from './interactions';

export interface Placeable {
  readonly boxes: readonly Solid[];
  placementShape(): { half: Vector3; rotation: Quaternion };
  place(position: Vector3, rotation: Quaternion): void;
}
export type Placement = { position: Vector3; rotation: Quaternion; half: Vector3; support: Solid };

/** Use the same surfaces as physics, so a preview cannot promise an unsupported pose. */
export function findPlacement(ray: Ray, feet: Vector3, item: Placeable): Placement | undefined {
  const boxes = item.boxes, bounds = new Box3(), point = new Vector3(), hit = new Vector3();
  let distance = Infinity, support: Solid | undefined;
  for (const box of boxes) {
    if (box.enabled === false) continue;
    bounds.min.set(box.x0, box.y0, box.z0); bounds.max.set(box.x1, box.y1, box.z1);
    if (bounds.containsPoint(ray.origin)) return;
    if (ray.intersectBox(bounds, point)) {
      const d = ray.origin.distanceToSquared(point);
      if (d < distance) { distance = d; support = box; hit.copy(point); }
    }
  }
  // Only the nearest, upward-facing surface is eligible; never place through a wall.
  if (!support || ray.direction.y >= -.001 || Math.abs(hit.y - support.y1) > .001 ||
    Math.hypot(hit.x - feet.x, hit.z - feet.z) > INTERACTION_REACH || hit.y > feet.y + 1.9) return;
  const { half, rotation } = item.placementShape();
  const position = hit.clone(); position.y += extent(half, rotation).y + .002;
  if (sweepProp(position, new Vector3(), half, rotation, boxes, true)) return;
  // A chase camera can see over/around a wall that the player's hand cannot reach.
  const hand = playerHand(feet, position);
  const reach = position.distanceTo(hand), handRay = new Ray(hand, position.clone().sub(hand).normalize());
  for (const box of boxes) {
    if (box.enabled === false) continue;
    bounds.min.set(box.x0, box.y0, box.z0); bounds.max.set(box.x1, box.y1, box.z1);
    if (bounds.containsPoint(hand) || (handRay.intersectBox(bounds, point) && point.distanceTo(hand) < reach - .002)) return;
  }
  return { position, rotation, half, support };
}

/** Preserve heading while setting containers upright and broad, flat props on a face. */
export function restingRotation(kind: string, half: Vector3, current: Quaternion) {
  const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), new Euler().setFromQuaternion(current, 'YXZ').y);
  if (['book', 'record', 'pillow', 'plate'].includes(kind)) {
    if (half.z < half.y && half.z <= half.x) yaw.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2));
    else if (half.x < half.y) yaw.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2));
  }
  return yaw;
}
