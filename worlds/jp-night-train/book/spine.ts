import * as THREE from 'three/webgpu';

/** The open binding shares its two long edges with the undersides of the boards. */
export function openBinding(height: number) {
  const segments = 12;
  const end = 4 * (segments + 1);
  const positions = new THREE.Float32BufferAttribute(new Float32Array((end + 2) * 3), 3);
  const uv: number[] = [], indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments, j = 4 * i;
    // Two vertices for the leather back, two for the flat head and tail caps.
    uv.push(u, 0, u, 1, u, 0, u, 1);
    if (i < segments) indices.push(j, j + 1, j + 4, j + 1, j + 5, j + 4,
      end, j + 2, j + 6, end + 1, j + 7, j + 3);
  }
  uv.push(.5, .08, .5, .92);
  positions.setXYZ(end, 0, -height / 2, 0);
  positions.setXYZ(end + 1, 0, height / 2, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const curve = new THREE.CubicBezierCurve3();
  const point = new THREE.Vector3();
  function fit(inset: number, leftDepth: number, rightDepth: number,
    leftRotation: THREE.Quaternion, rightRotation: THREE.Quaternion, relief: number) {
    curve.v0.set(-inset, 0, -leftDepth).applyQuaternion(leftRotation);
    curve.v1.set(-inset * .35, 0, -leftDepth).applyQuaternion(leftRotation);
    curve.v2.set(inset * .35, 0, -rightDepth).applyQuaternion(rightRotation);
    curve.v3.set(inset, 0, -rightDepth).applyQuaternion(rightRotation);
    const dx = curve.v3.x - curve.v0.x, dz = curve.v3.z - curve.v0.z;
    const length = Math.hypot(dx, dz);
    const nx = length > 1e-6 ? dz / length : 0;
    const nz = length > 1e-6 ? -dx / length : -1;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      curve.getPoint(t, point);
      // Ease the raised leather back down flush with both covers.
      const bulge = relief * (4 * t * (1 - t)) ** 2;
      const x = point.x + bulge * nx, z = point.z + bulge * nz;
      for (let j = 0; j < 4; j++) positions.setXYZ(4 * i + j, x, j % 2 ? height / 2 : -height / 2, z);
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }
  return { geometry, fit };
}
