import type { RoomCollider } from '@portalverse/core/types';
import { layerDepth, type JungleSettings } from './tuning';

import { pathCenter, pathWidth } from './path';
export { PATH_HALF_WIDTH, pathCenter, pathWidth } from './path';
export const FIELD_HALF_LENGTH = 44;

export function bankHeight(x: number, z: number): number {
  const edge = Math.max(0, Math.abs(x - pathCenter(z)) - pathWidth(z));
  return Math.min(1, edge * 0.38) * (0.32 + 0.12 * Math.sin(z * 0.4));
}

/** Project onto the curved corridor normal, preserving motion along the hedge. */
export function createHedgeCollider(clearance: () => number = () => 0): RoomCollider {
  return {
    move(_from, to, radius) {
      let x = to[0];
      let z = to[2];
      for (let i = 0; i < 8; i++) {
        const side = x < pathCenter(z) ? -1 : 1;
        const margin = Math.max(0.15, pathWidth(z) + clearance() - radius);
        const excess = side * (x - pathCenter(z)) - margin;
        if (excess <= 1e-6) break;
        const delta = 0.01;
        const slope = (pathCenter(z + delta) - pathCenter(z - delta)) / (2 * delta);
        const widthSlope = (pathWidth(z + delta) - pathWidth(z - delta)) / (2 * delta);
        const dz = -side * slope - widthSlope;
        const correction = excess / (1 + dz * dz);
        x -= side * correction;
        z -= dz * correction;
      }
      // Exact containment after large teleports, without changing ordinary slides.
      const margin = Math.max(0.15, pathWidth(z) + clearance() - radius);
      x = Math.max(pathCenter(z) - margin, Math.min(pathCenter(z) + margin, x));
      return [x, z];
    },
  };
}

export const hedgeCollider = createHedgeCollider();

/** Shared surface for leaf placements and eyes aligned with the foliage. */
export function foliageSkinX(z: number, y: number, layer: number, side: number, settings: JungleSettings): number {
  const bow = Math.sin(z * 0.29 + layer * 0.74) * 0.32 + Math.sin(y * 0.65 + z * 0.13) * 0.14;
  return pathCenter(z) + side * (pathWidth(z) + layerDepth(layer, settings) + bow);
}
