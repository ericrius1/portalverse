import * as THREE from 'three/webgpu';
import type { PortalDefinition, PortalVisualHandle } from '@portalverse/core/types';
import { CAR_PITCH, DOOR, ENTRANCE_Z, SPAWN } from './layout';

/** The existing brass jambs frame the live window. Its +Z face points into the carriage. */
export function createTrainDoor(gate: PortalDefinition, car: THREE.Group, end: 1 | -1, prepareArrival: () => void) {
  const group = new THREE.Group();
  const geometry = new THREE.PlaneGeometry(DOOR.halfW * 2, DOOR.h);
  const material = new THREE.MeshBasicMaterial({ color: '#101b2c' });
  const aperture = new THREE.Mesh(geometry, material);
  aperture.position.y = DOOR.h / 2;
  group.add(aperture);

  const portal: PortalDefinition = { ...gate, position: [0, 0, end * ENTRANCE_Z] };
  const handle: PortalVisualHandle = {
    portal, group, aperture, passage: true, transferAtThreshold: true,
    triggerCenter: new THREE.Vector3(), triggerRadius: DOOR.halfW,
    portalCenterY: DOOR.h / 2,
    containsOpeningPoint: (x, y, inset = 0) => Math.abs(x) <= DOOR.halfW - inset && Math.abs(y) <= DOOR.h / 2 - inset,
    crossingArrival: {
      prepare: prepareArrival,
      fitFeet(feet, radius, height) {
        // A neighboring portal can be wider and taller than the actual open doorway.
        const clearance = DOOR.halfW - radius;
        feet.x = THREE.MathUtils.clamp(feet.x, -clearance, clearance);
        feet.y = THREE.MathUtils.clamp(feet.y, 0, DOOR.h - height);
        // Leave a little clearance for the sill's suspension on the following frame.
        feet.z = end * Math.min(end * feet.z, ENTRANCE_Z - 0.08);
      },
    },
    // Direct room links still spawn safely inside the saloon.
    arrivalSpawn: { position: [0, 0, end * SPAWN[2]], yaw: end > 0 ? 0 : Math.PI, pitch: 0 },
    dispose() { geometry.dispose(); material.dispose(); },
  };

  const sill = new THREE.Vector3(0, 0, end * (ENTRANCE_Z - CAR_PITCH));
  const inward = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), end > 0 ? Math.PI : 0);
  const normal = new THREE.Vector3();
  const sync = () => {
    car.localToWorld(group.position.copy(sill));
    car.getWorldQuaternion(group.quaternion).multiply(inward);
    group.updateMatrixWorld(true);
    group.position.toArray(portal.position);
    normal.set(0, 0, 1).applyQuaternion(group.quaternion);
    portal.yaw = Math.atan2(normal.x, normal.z);
    aperture.getWorldPosition(handle.triggerCenter);
  };
  sync();
  return { handle, sync };
}
