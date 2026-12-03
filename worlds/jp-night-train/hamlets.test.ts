import type { InstancedMesh } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TRAIN_CONTROLS, restoreHamletSettings } from './controls';
import { createHamlets, hamletHouses } from './hamlets';

describe('trackside hamlets', () => {
  it('keeps visible cottages anchored while the train streams another stretch of track', () => {
    const settings = { ...DEFAULT_TRAIN_CONTROLS, hamletEnabled: true, hamletSpacing: 100, hamletSizeMin: 9, hamletSizeMax: 9, hamletDistanceMin: 35, hamletDistanceMax: 110 };
    const nearby = (cell: number) => hamletHouses(cell, settings).filter(h => Math.abs(h.station) < 250);
    expect(nearby(-1)).toEqual(nearby(0));
    expect(nearby(0).some(h => h.lateral < -75)).toBe(true);
    expect(nearby(0).some(h => h.lateral > 25 && h.lateral < 75)).toBe(true);
  });

  it('migrates the earlier preset and retains explicitly selected endpoints on reload', () => {
    const restored = restoreHamletSettings({
      hamletEnabled: false, hamletSize: 3, hamletDistance: 80, hamletAngle: 24, hamletWindows: 3, hamletDepth: 1,
      ridgeEnabled: true, ridgeSize: 5, ridgeSpacing: 59, ridgeAngle: 85, ridgeWindows: 3, ridgeScatter: 55, ridgeSetback: 52,
      ridgePaintMin: 9, ridgePaintMax: 49,
    });
    expect(restored).toMatchObject({
      hamletEnabled: false, hamletSizeMin: 2, hamletSizeMax: 3, hamletDistanceMin: 69, hamletDistanceMax: 216,
      ridgeEnabled: true, ridgeSizeMin: 3, ridgeSizeMax: 5, ridgeSpacing: 59, ridgeAngleMin: -85, ridgeAngleMax: 85,
      ridgeSetbackMin: 0, ridgeSetbackMax: 52, ridgeScatterMin: 0, ridgeScatterMax: 55, ridgePaintMin: 9, ridgePaintMax: 49,
    });
    expect(restored).toMatchObject({ ridgeWindowBrightnessMin: 0, ridgeWindowBrightnessMax: 90 });
    const tuned = { ...restored, ridgeSizeMin: 0, ridgeSizeMax: 0, ridgeSetbackMin: 20, hamletDepthMin: .35,
      ridgeWindowBrightnessMin: 0, ridgeWindowBrightnessMax: 0 };
    expect(restoreHamletSettings(tuned)).toEqual(tuned);
  });

  it('draws inclusive cluster counts and keeps house placement inside the selected intervals', () => {
    const fixed = { ...DEFAULT_TRAIN_CONTROLS, hamletSizeMin: 2, hamletSizeMax: 2,
      hamletDistanceMin: 40, hamletDistanceMax: 40, hamletAngleMin: -10, hamletAngleMax: -10 };
    const houses = hamletHouses(0, fixed);
    expect(houses.length).toBe(9 * 2 * 2);
    for (const house of houses) {
      expect(Math.abs(house.lateral)).toBe(40);
      expect(house.angle).toBeCloseTo(-Math.sign(house.lateral) * Math.PI / 2 - Math.PI / 18);
    }
    const mixed = { ...fixed, hamletSizeMin: 0 };
    expect(hamletHouses(0, mixed).length).toBeGreaterThan(0);
    expect(hamletHouses(0, mixed).length).toBeLessThan(houses.length);
  });

  it('keeps the instance count bounded at maximum density and removes houses at zero', () => {
    const hamlets = createHamlets();
    const roofs = hamlets.group.children as InstancedMesh[];
    const dense = { ...DEFAULT_TRAIN_CONTROLS, hamletEnabled: true, hamletSpacing: 100, hamletSizeMin: 9, hamletSizeMax: 9, hamletDistanceMin: 35, hamletDistanceMax: 110 };
    try {
      for (const travel of [0, 155, 65_535, 2_000_000]) {
        hamlets.update(travel, .005, 24, dense);
        for (const mesh of roofs) {
          expect(mesh.count).toBeGreaterThan(0);
          expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
        }
      }
      hamlets.update(2_000_000, .005, 24, { ...dense, hamletSizeMin: 0, hamletSizeMax: 0 });
      expect(roofs.every(mesh => mesh.count === 0)).toBe(true);
      hamlets.update(0, 0, 0, { ...dense, hamletEnabled: false });
      expect(hamlets.group.visible).toBe(false);
      hamlets.update(0, 0, 0, { ...dense, hamletRoofStyle: 2 });
      expect(hamlets.group.visible).toBe(true);
      expect(roofs.filter(mesh => mesh.count > 0).map(mesh => mesh.name)).toEqual(['hip']);
    } finally {
      hamlets.dispose();
    }
  });
});
