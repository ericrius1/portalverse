import * as THREE from 'three/webgpu';
import type { Studio } from './studio';
import { DOOR_HEIGHT, DOOR_WIDTH, ROOM_END_Z, HALF_WIDTH } from './navigation';

/** Painted timber finishes the physical exterior behind the inset portals. */
export function apartmentExterior(s: Studio) {
  const halfWidth = HALF_WIDTH + 0.3, height = 8;
  const white = s.material(new THREE.MeshStandardMaterial({ color: '#f4f4ef', roughness: 0.86 }));
  const trim = s.material(new THREE.MeshStandardMaterial({ color: '#fafaf6', roughness: 0.74 }));
  const joints = s.material(new THREE.MeshStandardMaterial({ color: '#b8bcb8', roughness: 1 }));
  const halfDoor = DOOR_WIDTH / 2;

  for (const end of [-1, 1]) {
    // The facade stays at the physical wall, behind the inset portal planes.
    const backingZ = end * (ROOM_END_Z - 0.065);
    const boardZ = end * (ROOM_END_Z - 0.035);
    const trimZ = end * (ROOM_END_Z - 0.055);
    for (const side of [-1, 1]) {
      s.box(side * (halfDoor + halfWidth) / 2, height / 2, backingZ, halfWidth - halfDoor, height, 0.02, joints);
    }
    s.box(0, (height + DOOR_HEIGHT) / 2, backingZ, DOOR_WIDTH, height - DOOR_HEIGHT, 0.02, joints);

    // Slightly lapped vertical boards: real narrow shadow joints and raised
    // edges, instanced into a single draw per material rather than a flat image.
    const pitch = 0.24;
    const plank = (left: number, right: number, bottom: number, top: number) => {
      if (right <= left) return;
      s.box((left + right) / 2, (bottom + top) / 2, boardZ, right - left, top - bottom, 0.026, white, end * 0.045);
    };
    for (let left = -halfWidth; left < halfWidth; left += pitch) {
      const right = Math.min(halfWidth, left + pitch - 0.012);
      plank(left, right, DOOR_HEIGHT, height);
      plank(left, Math.min(right, -halfDoor), 0, DOOR_HEIGHT);
      plank(Math.max(left, halfDoor), right, 0, DOOR_HEIGHT);
    }

    // A continuous casing covers the cut board ends and the clipped old frame.
    for (const side of [-1, 1]) {
      s.box(side * (halfDoor + 0.07), DOOR_HEIGHT / 2, trimZ, 0.14, DOOR_HEIGHT, 0.08, trim);
      s.box(side * (halfWidth - 0.07), height / 2, trimZ, 0.14, height, 0.08, trim);
      s.box(side * (halfDoor + halfWidth) / 2, 0.07, trimZ, halfWidth - halfDoor, 0.14, 0.08, trim);
    }
    s.box(0, DOOR_HEIGHT + 0.07, trimZ, DOOR_WIDTH + 0.28, 0.14, 0.08, trim);
    s.box(0, height - 0.07, trimZ, halfWidth * 2, 0.14, 0.08, trim);
  }
  s.flush();
}
