import * as THREE from 'three/webgpu';
import { createArchwayPortal } from '@portalverse/core/engine/PortalMesh';
import type { PortalDefinition, PortalVisualHandle } from '@portalverse/core/types';
import { DOOR_HEIGHT, DOOR_WIDTH, GATE_Z } from './navigation';

export function apartmentDoor(gate: PortalDefinition, end: 1 | -1): PortalVisualHandle {
  const portal: PortalDefinition = { ...gate, position: [0, 0, end * GATE_Z], yaw: end > 0 ? Math.PI : 0 };
  const organic = createArchwayPortal(portal, { passage: true, routeGate: true });
  // Use the shared animated blob, fitted to a human-scale interior. Scale the
  // meshes rather than the group: camera mappings and arrivals stay one-to-one.
  const sx = 0.4, sy = 0.5, centerY = DOOR_HEIGHT / 2;
  const fitOpening = () => {
    for (const mesh of organic.group.children) {
      mesh.position.y = centerY;
      mesh.scale.x *= sx;
      mesh.scale.y *= sy;
    }
    organic.group.updateMatrixWorld(true);
  };
  fitOpening();
  return {
    ...organic,
    transferAtThreshold: true,
    triggerCenter: new THREE.Vector3(0, centerY, end * GATE_Z),
    triggerRadius: organic.triggerRadius * sy,
    portalCenterY: centerY,
    openingRadius: organic.openingRadius! * sx,
    warpRadius: 0.65,
    containsOpeningPoint: (x, y, inset = 0) => organic.containsOpeningPoint!(x / sx, y / sy, inset / Math.min(sx, sy)),
    setRevealScale(value) {
      organic.setRevealScale?.(value);
      fitOpening();
    },
    arrivalSpawn: { position: [0, 0, end * (GATE_Z - 0.55)], yaw: end > 0 ? 0 : Math.PI },
    crossingArrival: {
      prepare() {},
      fitFeet(feet, radius, height) {
        feet.x = THREE.MathUtils.clamp(feet.x, -DOOR_WIDTH / 2 + radius, DOOR_WIDTH / 2 - radius);
        feet.y = THREE.MathUtils.clamp(feet.y, 0, DOOR_HEIGHT - height);
        feet.z = end * Math.min(end * feet.z, GATE_Z - 0.1);
      },
    },
  };
}
