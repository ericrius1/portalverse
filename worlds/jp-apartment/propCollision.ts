import { Quaternion, Vector3 } from 'three/webgpu';
import type { Solid } from './navigation';

const axes = ['x', 'y', 'z'] as const;
const worldAxes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
export const CONTACT_EPS = .0002;
export type PropHit = { time: number; normal: Vector3; box: Solid; depth: number };

export function basis(rotation: Quaternion) { return worldAxes.map(axis => axis.clone().applyQuaternion(rotation)); }
export function extent(half: Vector3, rotation: Quaternion, target = new Vector3()) {
  const { x, y, z, w } = rotation, xx = 2 * x * x, yy = 2 * y * y, zz = 2 * z * z;
  const xy = 2 * x * y, xz = 2 * x * z, yz = 2 * y * z, wx = 2 * w * x, wy = 2 * w * y, wz = 2 * w * z;
  return target.set(
    Math.abs(1 - yy - zz) * half.x + Math.abs(xy - wz) * half.y + Math.abs(xz + wy) * half.z,
    Math.abs(xy + wz) * half.x + Math.abs(1 - xx - zz) * half.y + Math.abs(yz - wx) * half.z,
    Math.abs(xz - wy) * half.x + Math.abs(yz + wx) * half.y + Math.abs(1 - xx - yy) * half.z,
  );
}
function extentFromBasis(half: Vector3, b: Vector3[], target = new Vector3()) {
  return target.set(...axes.map(axis => Math.abs(b[0][axis]) * half.x + Math.abs(b[1][axis]) * half.y + Math.abs(b[2][axis]) * half.z) as [number, number, number]);
}

/** Continuous SAT for a translating oriented cuboid against room AABBs.
 * Used for placement, held-object clearance and authored support detection.
 * Free motion and contact response are handled by Rapier.
 * Thin books/plates keep their real thickness rather than a sphere radius.
 */
export function sweepProp(from: Vector3, delta: Vector3, half: Vector3, rotation: Quaternion, boxes: readonly Solid[], overlap = false): PropHit | null {
  const b = basis(rotation), e = extentFromBasis(half, b);
  const tests = [...worldAxes, ...b];
  for (const local of b) for (const axis of worldAxes) {
    const cross = new Vector3().crossVectors(local, axis);
    if (cross.lengthSq() > 1e-8) tests.push(cross.normalize());
  }
  const center = new Vector3(), boxHalf = new Vector3(), offset = new Vector3(), normal = new Vector3(), push = new Vector3();
  let nearest: PropHit | null = null;
  for (const box of boxes) {
    if (box.enabled === false) continue;
    if (axes.some(a => Math.max(from[a], from[a] + delta[a]) + e[a] < box[`${a}0`] || Math.min(from[a], from[a] + delta[a]) - e[a] > box[`${a}1`])) continue;
    center.set((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
    boxHalf.set((box.x1 - box.x0) / 2, (box.y1 - box.y0) / 2, (box.z1 - box.z0) / 2);
    offset.copy(from).sub(center);
    let enter = -Infinity, leave = Infinity, depth = Infinity, penetrating = true;
    normal.set(0, 0, 0); push.set(0, 0, 0);
    for (const axis of tests) {
      const radius = Math.abs(axis.dot(b[0])) * half.x + Math.abs(axis.dot(b[1])) * half.y + Math.abs(axis.dot(b[2])) * half.z +
        Math.abs(axis.x) * boxHalf.x + Math.abs(axis.y) * boxHalf.y + Math.abs(axis.z) * boxHalf.z;
      const distance = offset.dot(axis), speed = delta.dot(axis), penetration = radius - Math.abs(distance);
      if (penetration <= CONTACT_EPS / 4) penetrating = false;
      if (penetration < depth) { depth = penetration; push.copy(axis).multiplyScalar(distance < 0 ? -1 : 1); }
      if (Math.abs(speed) < 1e-10) {
        if (Math.abs(distance) > radius) { leave = -Infinity; break; }
      } else {
        const a = (-radius - distance) / speed, c = (radius - distance) / speed;
        if (Math.min(a, c) > enter) { enter = Math.min(a, c); normal.copy(axis).multiplyScalar(speed > 0 ? -1 : 1); }
        leave = Math.min(leave, Math.max(a, c));
      }
    }
    if (overlap) {
      if (penetrating && depth > 0 && (!nearest || depth < nearest.depth)) nearest = { time: 0, normal: push.clone(), box, depth };
    } else if (enter >= -1e-6 && enter <= 1 && enter <= leave && delta.dot(normal) < 0 && (!nearest || enter < nearest.time)) {
      nearest = { time: Math.max(0, enter), normal: normal.clone(), box, depth: 0 };
    }
  }
  return nearest;
}

/** Center of the contacting face/edge/corner; clamp tangentially to the struck solid. */
export function contactPoint(position: Vector3, half: Vector3, rotation: Quaternion, hit: PropHit) {
  const point = position.clone(), b = basis(rotation);
  b.forEach((axis, i) => {
    const d = axis.dot(hit.normal);
    if (Math.abs(d) > 1e-5) point.addScaledVector(axis, -Math.sign(d) * half.getComponent(i));
  });
  for (const a of axes) point[a] = Math.max(hit.box[`${a}0`], Math.min(hit.box[`${a}1`], point[a]));
  return point;
}
