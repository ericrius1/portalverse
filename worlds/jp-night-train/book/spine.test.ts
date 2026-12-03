import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three/webgpu';
import { openBinding } from './spine';

describe('open book spine geometry', () => {
  it('stays finite with zero inset and matching cover depths and rotations', () => {
    const spine = openBinding(0.3);
    const identity = new Quaternion();
    try {
      for (const relief of [0, 0.002]) {
        spine.fit(0, 0.01, 0.01, identity, identity, relief);
        const pos = spine.geometry.getAttribute('position');
        const norm = spine.geometry.getAttribute('normal');
        for (let i = 0; i < pos.count; i++) {
          expect(Number.isFinite(pos.getX(i))).toBe(true);
          expect(Number.isFinite(pos.getY(i))).toBe(true);
          expect(Number.isFinite(pos.getZ(i))).toBe(true);
          expect(Number.isFinite(norm.getX(i))).toBe(true);
          expect(Number.isFinite(norm.getY(i))).toBe(true);
          expect(Number.isFinite(norm.getZ(i))).toBe(true);
        }
        expect(Number.isFinite(spine.geometry.boundingSphere!.radius)).toBe(true);
      }

      const fold = 0.13;
      const left = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), fold);
      const right = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -fold);
      spine.fit(0.01, 0.009, 0.01, left, right, 0.002);
      const pos = spine.geometry.getAttribute('position');
      // Center of the leather back bulges outward toward -Z when open.
      expect(pos.getZ(4 * 6)).toBeLessThan(-0.0095);
    } finally {
      spine.geometry.dispose();
    }
  });
});
