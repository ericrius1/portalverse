import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Group, Ray, Vector3 } from 'three/webgpu';
import { detectFeetCrossing, resolveTransit } from '@portalverse/core/engine/portalCrossing';
import { createTrainDoor } from './doors';
import { pickWindowSeat } from './seating';
import {
  BAY, BAYS, BENCH, BODY, CAR_LEN, CAR_PITCH, CARS, DOOR, END_Z, ENTRANCE_Z, ETCHED, LAMP, PLATFORM, SOLIDS, SPAWN, WALK_END_Z, WINDOW, aperture,
  bayCentre, ceilingAt, glassAt, lampPhases, lampZ, moonWindowVis, trainCollider, windowVis, type V3,
} from './layout';
import { anchorFromPlayerZ, evaluateTrainMotion, railBumpAt, trackCurvature, trackHeading } from './motion';
import {
  ATLAS_COLS, ATLAS_ROWS, FOREST_LAYERS, FOREST_TEX_H, FOREST_TEX_W, MAX_LAYER_CARDS, extractTreeAtlasRgba,
  fillLayerCardBuffers, forestSilhouettePixels, forestTransmittance, moonDirInRoom, moonSkyForElevation,
} from './forest';
import { DEFAULT_TRAIN_CONTROLS, evaluateLampFlicker, getTrainControls, kelvinToLinearRgb, setTrainControls } from './controls';

const R = 0.35;
const H = 1.8;

describe('the train', () => {
  it('offers only nearby furniture under the line of sight on either side of a bay', () => {
    const bayZ = bayCentre(2);
    const feet = new Vector3(0, 0, bayZ);
    const eye = new Vector3(0, 1.65, bayZ);
    const hit = new Vector3();
    const aim = (x: number, y: number, z: number) => new Ray(eye, new Vector3(x, y, z).sub(eye).normalize());
    for (const side of [-1, 1]) {
      expect(pickWindowSeat(aim(side * 1.5, 0.74, bayZ), feet, hit)).toMatchObject({ side, bayZ, bench: 0 });
      for (const f of [-1, 1]) {
        expect(pickWindowSeat(aim(side * 1.2, 0.49, bayZ + f * 0.76), feet, hit)).toMatchObject({ side, bayZ, bench: f });
      }
      expect(pickWindowSeat(aim(side, 1.65, bayZ), feet, hit)).toBeNull();
      expect(pickWindowSeat(aim(side * 1.5, 0.74, bayZ), new Vector3(0, 0, bayZ + 3), hit)).toBeNull();
    }
  });

  it('leaves a clear walk down the aisle from portal to portal', () => {
    for (let z = ENTRANCE_Z; z > -ENTRANCE_Z; z -= 0.2) {
      const next = Math.max(-ENTRANCE_Z, z - 0.2);
      const [x, nz] = trainCollider.move([0, 0, z], [0, 0, next], R, H);
      expect(x, `pushed sideways at z=${z.toFixed(2)}`).toBeCloseTo(0, 9);
      expect(nz, `stopped at z=${z.toFixed(2)}`).toBeCloseTo(next, 9);
    }
    for (const b of SOLIDS) {
      const crossesAisle = b.x0 < DOOR.halfW - R && b.x1 > -DOOR.halfW + R;
      const onTheWalk = b.z1 > -ENTRANCE_Z && b.z0 < ENTRANCE_Z;
      expect(crossesAisle && onTheWalk, `solid across the aisle at z ${b.z0}..${b.z1}`).toBe(false);
    }
  });

  it('spawns inside the saloon and allows only a threshold step beyond each door', () => {
    expect(SPAWN[2]).toBeLessThan(END_Z);
    for (const sign of [-1, 1]) {
      const [, z] = trainCollider.move([0, 0, sign * (END_Z - 0.5)], [0, 0, sign * PLATFORM.z1], R, H);
      expect(z).toBe(sign * WALK_END_Z);
    }
    expect(ENTRANCE_Z).toBeGreaterThan(PLATFORM.z0);
    expect(ENTRANCE_Z + R).toBeLessThan(PLATFORM.z1);
    const [x, z] = trainCollider.move([0, 0, ENTRANCE_Z - 0.1], [0, 0, ENTRANCE_Z + 0.05], R, H);
    expect(x).toBe(0);
    expect(z).toBeCloseTo(ENTRANCE_Z + 0.05, 9);
  });

  it.each([-1, 1] as const)('carries the portal, trigger and crossing plane with end car %i', end => {
    const car = new Group();
    const door = createTrainDoor({ id: end > 0 ? 'entrance' : 'exit', label: 'Neighbor', targetWorldId: 'next', position: [0, 0, 0] }, car, end, () => {});
    const { handle } = door;
    try {
      for (const yaw of [-0.12, 0.09]) {
        car.position.set(0.8, 0.03, end * CAR_PITCH);
        car.rotation.set(0.012, yaw, -0.02, 'YXZ');
        door.sync();
        const localZ = end * (ENTRANCE_Z - CAR_PITCH);
        const onCar = (x: number, y: number, dz: number) => car.localToWorld(new Vector3(x, y, localZ + end * dz));
        expect(new Vector3(...handle.portal.position).distanceTo(onCar(0, 0, 0))).toBeLessThan(1e-9);
        expect(handle.triggerCenter.distanceTo(onCar(0, DOOR.h / 2, 0))).toBeLessThan(1e-9);
        expect(detectFeetCrossing(handle, onCar(0, 0, -0.1), onCar(0, 0, 0.05))).toBe(1);
        expect(detectFeetCrossing(handle, onCar(1, 0, -0.1), onCar(1, 0, 0.05))).toBeNull();
        expect(resolveTransit(handle, 1, onCar(0, 0, 0.05), onCar(0, 1.6, -3),
          { walkingThrough: false, firstPerson: false })).toBe('promote');
      }
    } finally { handle.dispose?.(); }
  });

  it.each([-1, 1] as const)('fits boarding feet at end %i without moving an aligned traveller', end => {
    const car = new Group();
    const poseCar = (playerZ: number) => {
      const pose = evaluateTrainMotion(640, 40, playerZ).cars[end + 1];
      car.position.set(pose.x, pose.y, pose.z);
      car.rotation.set(pose.pitch, pose.yaw, pose.roll);
    };
    poseCar(0);
    const door = createTrainDoor({ id: 'boarding', label: 'Train', targetWorldId: 'next', position: [0, 0, 0] }, car, end,
      () => poseCar(end * CAR_PITCH));
    try {
      const arrival = door.handle.crossingArrival!;
      arrival.prepare();
      door.sync();
      expect(Math.abs(door.handle.portal.position[0])).toBeLessThan(0.1);
      const inside = new Vector3(0.18, 0.06, end * (ENTRANCE_Z - 0.25));
      const expected = inside.clone();
      arrival.fitFeet(inside, R, H);
      expect(inside.toArray()).toEqual(expected.toArray());
      const outside = new Vector3(-1.5, 3, end * (ENTRANCE_Z + 0.2));
      arrival.fitFeet(outside, R, H);
      expect(outside.x).toBeCloseTo(-DOOR.halfW + R);
      expect(outside.y).toBeCloseTo(DOOR.h - H);
      expect(end * outside.z).toBeLessThan(ENTRANCE_Z);
    } finally { door.handle.dispose?.(); }
  });

  it('keeps players out of the benches, the tables and the walls', () => {
    const c = bayCentre(2);
    // walking from the aisle sideways into a bench's seat
    const [bx] = trainCollider.move([0, 0, c + 0.8], [1.3, 0, c + 0.8], R, H);
    expect(bx).toBeLessThanOrEqual(BENCH.x0 - R + 1e-9);
    // into the window table between two benches
    const [tx] = trainCollider.move([0.6, 0, c], [1.5, 0, c], R, H);
    expect(tx).toBeLessThan(1.12);
    // through a side wall on a platform
    const [wx] = trainCollider.move([1.4, 0, 35.5], [2.5, 0, 35.5], R, H);
    expect(wx).toBeLessThan(BODY.halfW);
    // through an end wall beside its door
    const zEnd = CAR_LEN / 2;
    const [, ez] = trainCollider.move([1.3, 0, zEnd - 0.5], [1.3, 0, zEnd + 0.4], R, H);
    expect(ez).toBeLessThan(zEnd);
  });

  it('lets a player stand in a bay, between the benches, at the window', () => {
    const c = bayCentre(4);
    const [x, z] = trainCollider.move([0.3, 0, c], [0.6, 0, c], R, H);
    expect(x).toBeCloseTo(0.6, 9);
    expect(z).toBeCloseTo(c, 9);
  });

  it('lays out three cars of eight bays between the end walls', () => {
    expect(CARS.length * CAR_LEN + 2 * (CAR_PITCH - CAR_LEN)).toBeCloseTo(END_Z * 2, 9);
    expect(BAYS * BAY).toBeLessThan(CAR_LEN - 2);
    expect(PLATFORM.z0).toBeGreaterThan(END_Z);
  });
});

describe('the passing lamps through the windows', () => {
  const c = bayCentre(3) + CAR_PITCH;
  const right = (z: number): V3 => [LAMP.x, LAMP.y, z];

  it('come through a window to a point abreast of it', () => {
    // the near bench's seat and the table, through the clear lower pane
    expect(windowVis([1.0, 0.8, c], right(c))).toBeGreaterThan(0.95);
    // the aisle, by the transom: partly through the clear pane, partly through the etched top light
    expect(windowVis([0.5, 0.6, c], right(c))).toBeGreaterThan(0.5);
    expect(windowVis([0.5, 0.6, c], right(c))).toBeLessThan(0.95);
    // the far bench is under the window head: the lamps stand high, their light falls steeply into the near half
    expect(windowVis([-1.3, 0.4, c], right(c))).toBe(0);
  });

  it('are stopped by the piers between windows and by the gangways', () => {
    const pier = c + BAY / 2;
    expect(windowVis([0, 0.6, pier], right(pier))).toBe(0);
    // Inner wall faces must not bypass their own mask as though they were outside the car.
    expect(windowVis([BODY.halfW, 1.2, pier], right(pier))).toBe(0);
    const gang = CAR_PITCH / 2;
    expect(windowVis([0, 1, gang], right(gang))).toBe(0);
  });

  it('are cut by the transom bar and dimmed by the etched top lights', () => {
    expect(aperture(c, WINDOW.transom, 0.005)).toBe(0);
    expect(aperture(c, (WINDOW.sill + WINDOW.transom) / 2, 0.005)).toBeCloseTo(1, 6);
    expect(aperture(c, (WINDOW.transom + WINDOW.head) / 2, 0.005)).toBeCloseTo(1, 6);
    expect(glassAt((WINDOW.transom + WINDOW.head) / 2)).toBe(ETCHED);
    expect(glassAt((WINDOW.sill + WINDOW.transom) / 2)).toBe(1);
  });

  it('light anything outside the cars directly', () => {
    expect(windowVis([0, 0.2, 35.5], right(30))).toBe(1);
    expect(windowVis([4, -1.25, 0], right(0))).toBe(1);
  });

  it('sweep a seat as they pass: on and off as the windows and piers go by, brightest abreast', () => {
    // the near bench's seat
    const seat: V3 = [1.3, 0.5, c + 0.7];
    const lit: number[] = [];
    for (let z = c - 20; z <= c + 20; z += 0.05) lit.push(windowVis(seat, right(z)));
    let flashes = 0;
    for (let i = 1; i < lit.length; i++) if (lit[i - 1] <= 0.05 && lit[i] > 0.05) flashes++;
    expect(flashes).toBeGreaterThanOrEqual(3);
    expect(lit.some(v => v === 0)).toBe(true);
    expect(Math.max(...lit)).toBeGreaterThan(0.95);
    // and the light it gets (as the shaders weigh it) is strongest while the lamp is nearly abreast
    const irr = lit.map((vis, i) => {
      const dz = c - 20 + i * 0.05 - seat[2];
      return vis / ((LAMP.x - seat[0]) ** 2 + (LAMP.y - seat[1]) ** 2 + dz * dz + 1);
    });
    const at = c - 20 + irr.indexOf(Math.max(...irr)) * 0.05;
    expect(Math.abs(at - seat[2])).toBeLessThan(BAY);
  });

  it('cut off at a glancing angle by the depth of the wall', () => {
    // a lamp far down the line: the light would have to cross the reveal nearly edge on
    expect(windowVis([0, 0.6, c], right(c + 30))).toBe(0);
  });

  it('slide toward the rear as the train runs on, one every spacing on each side, staggered', () => {
    const [r0, l0] = lampPhases(0);
    expect(r0).toBe(0);
    expect(l0).toBeCloseTo(LAMP.spacing / 2, 9);
    expect(lampZ(1, 0, 5)).toBeCloseTo(5, 9);
    for (const t of [0, 3.3, 34, 1e5 + 0.7]) {
      const [r, l] = lampPhases(t);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(LAMP.spacing);
      expect(l).toBeGreaterThanOrEqual(0);
      expect(l).toBeLessThan(LAMP.spacing);
    }
    expect(lampZ(1, 2, 0) - lampZ(1, 1, 0)).toBeCloseTo(LAMP.spacing, 9);
  });
});

describe('third-person camera hitbox bounds', () => {
  const r = 0.24;

  it('keeps a sideways chase camera inside the car walls while gliding above benches', () => {
    const z = bayCentre(3);
    const [cx, cy, cz] = trainCollider.clipCamera!([0, 1.65, z], [5.6, 2.2, z], r);
    expect(cx).toBeLessThanOrEqual(BODY.halfW - r + 1e-6);
    // At y = 2.2 m (above BENCH.top = 1.38 m), camera passes over the bench and stops near the side wall.
    expect(cx).toBeGreaterThan(BENCH.x0);
    expect(cy).toBeLessThanOrEqual(ceilingAt(cx, cz) - r + 1e-6);
  });

  it('stops the camera before clipping into benches or backing onto a deck', () => {
    const z = bayCentre(3) + 0.7;
    const [bx] = trainCollider.clipCamera!([0, 0.9, z], [3.5, 0.9, z], r);
    expect(bx).toBeLessThanOrEqual(BENCH.x0 - r + 1e-5);
    const [, , pz] = trainCollider.clipCamera!([0, 1.65, SPAWN[2]], [0, 2.2, SPAWN[2] + 5.6], r);
    expect(pz).toBeLessThanOrEqual(ENTRANCE_Z - r + 1e-5);
  });

  it('stops an elevated camera at doorway headers and below the curved ceiling cove', () => {
    // High ray hits the front face of the lintel before entering the end wall
    const [cx1, cy1, cz1] = trainCollider.clipCamera!([0, 2.2, 10.0], [0, 2.9, 13.0], r);
    expect(cz1).toBeLessThanOrEqual(CAR_LEN / 2 - r + 1e-5);
    expect(cy1).toBeLessThanOrEqual(ceilingAt(cx1, cz1) - r + 1e-6);
    // Rising ray through the doorway stops cleanly below the lintel underside
    const [cx2, cy2, cz2] = trainCollider.clipCamera!([0, 1.65, 10.0], [0, 2.9, 13.0], r);
    expect(cy2).toBeLessThanOrEqual(DOOR.h - r + 1e-5);
    expect(cy2).toBeLessThanOrEqual(ceilingAt(cx2, cz2) - r + 1e-6);
  });
});

describe('track turns and Podcat-style car jiggle', () => {
  it('couples all three cars tightly at both gangways across bends and anchor positions', () => {
    const H = CAR_PITCH / 2;
    for (const travel of [40, 150, 250]) {
      for (const pz of [-CAR_PITCH, -H, 0, H, CAR_PITCH]) {
        const frame = evaluateTrainMotion(travel, 6, pz);
        for (const [a, b] of [[frame.cars[0], frame.cars[1]], [frame.cars[1], frame.cars[2]]] as const) {
          const ax = a.baseX + Math.sin(a.baseYaw) * H;
          const az = a.baseZ + Math.cos(a.baseYaw) * H;
          const bx = b.baseX - Math.sin(b.baseYaw) * H;
          const bz = b.baseZ - Math.cos(b.baseYaw) * H;
          expect(Math.hypot(ax - bx, az - bz)).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('keeps the player car straight while visibly angling adjacent cars on bends', () => {
    // Around travel = 300 m the valley line sweeps strongly (~5.8 deg per car, ~11.5 deg across 3 cars).
    expect(Math.abs(trackCurvature(300) * CAR_PITCH * (180 / Math.PI))).toBeGreaterThan(4);
    const fromRear = evaluateTrainMotion(300, 5, CAR_PITCH);
    expect(anchorFromPlayerZ(CAR_PITCH)).toBe(1);
    expect(fromRear.cars[2].baseYaw).toBeCloseTo(0, 9);
    expect(fromRear.cars[2].baseX).toBeCloseTo(0, 9);
    expect(Math.abs(fromRear.cars[1].baseYaw * (180 / Math.PI))).toBeGreaterThan(4);
    expect(Math.abs(fromRear.cars[0].baseYaw * (180 / Math.PI))).toBeGreaterThan(8);
  });

  it('propagates smooth-onset rail bumps down the train at rail speed', () => {
    let found = false;
    for (let s = 0; s < 140; s += 0.5) {
      if (Math.abs(railBumpAt(s)) > 0.25) { found = true; break; }
    }
    expect(found).toBe(true);
  });
});

describe('moonlight through windows, turns, and passing forest foliage', () => {
  it('swings the moon across both sides of the train along the valley curves', () => {
    let minX = Infinity;
    let maxX = -Infinity;
    for (let s = 0; s <= 1600; s += 10) {
      const m = moonDirInRoom(trackHeading(s));
      expect(Math.hypot(m[0], m[1], m[2])).toBeCloseTo(1, 6);
      minX = Math.min(minX, m[0]);
      maxX = Math.max(maxX, m[0]);
    }
    // Moon shines strongly from the left on right bends and crosses over to the right on left bends.
    expect(minX).toBeLessThan(-0.7);
    expect(maxX).toBeGreaterThan(0.5);
  });

  it('lets broadside moonlight through windows and clips it on piers and grazing turns', () => {
    const c = bayCentre(3);
    const leftMoon: V3 = [-0.82, 0.43, -0.38];
    const grazingMoon: V3 = [-0.02, 0.43, -0.90];
    // Floor/aisle illuminated diagonally behind a left window bay (ray rakes backward by dz/dx = 0.38/0.82)
    expect(moonWindowVis([-0.3, 0.4, c + 0.74], leftMoon)).toBeGreaterThan(0.8);
    // Blocked behind a solid pier and clipped when the train points nearly straight into the moon
    expect(moonWindowVis([-1.75, 1.2, c + BAY / 2], leftMoon)).toBe(0);
    expect(moonWindowVis([0, 0.8, c], grazingMoon)).toBe(0);
  });

  it('breaks up moonlight rhythmically with passing silhouette copses, lacy leaf gaps, and open clearings', () => {
    const pixels = forestSilhouettePixels();
    expect(pixels.length).toBe(FOREST_TEX_W * FOREST_TEX_H * 4);
    const moonLeft: V3 = [-0.82, 0.43, -0.38];
    const p: V3 = [0, 0.6, 0];
    let darkCount = 0;
    let brightCount = 0;
    let dappleCount = 0;
    const span = FOREST_LAYERS[0].period;
    for (let s = 0; s < span; s += 1.0) {
      const t = forestTransmittance(p, moonLeft, s);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(1);
      if (t < 0.25) darkCount++;
      else if (t > 0.85) brightCount++;
      else dappleCount++;
    }
    expect(darkCount).toBeGreaterThan(20);
    expect(brightCount).toBeGreaterThan(20);
    expect(dappleCount).toBeGreaterThan(10);
    // Moon shining dead-ahead down the open track corridor must NOT black out the valley ground
    expect(forestTransmittance([0, -1.25, 0], [0.01, 0.275, -0.961], 0)).toBe(1);
    expect(forestTransmittance([0, -1.25, 0], [0, 0.275, -0.961], 0)).toBe(1);
    // Open meadows between copses must stay clear at ground level (no phantom continuous brush skirt)
    for (const ch of [0, 1] as const) {
      let openGround = 0;
      for (let x = 0; x < FOREST_TEX_W; x++) {
        if (pixels[x * 4 + ch] === 0) openGround++;
      }
      expect(openGround).toBeGreaterThan(FOREST_TEX_W * 0.25);
    }
  });

  it('evaluates color temperature, bounded flicker, and dynamic moon elevation cleanly', () => {
    const candle = kelvinToLinearRgb(1800);
    const cool = kelvinToLinearRgb(6500);
    expect(candle[0]).toBeCloseTo(1, 5);
    expect(candle[2]).toBeLessThan(0.25);
    expect(cool[2]).toBeGreaterThan(0.95);

    let independentDiff = 0;
    for (let t = 0; t < 10; t += 0.2) {
      const fA = evaluateLampFlicker(t, 0.35, 0.85, 0.5, 1.0);
      const fB = evaluateLampFlicker(t, 0.35, 0.85, 0.5, 7.0);
      expect(fA).toBeGreaterThanOrEqual(0.35);
      expect(fA).toBeLessThanOrEqual(0.85);
      expect(fB).toBeGreaterThanOrEqual(0.35);
      expect(fB).toBeLessThanOrEqual(0.85);
      independentDiff = Math.max(independentDiff, Math.abs(fA - fB));
    }
    expect(independentDiff).toBeGreaterThan(0.08);

    const lowMoon = moonSkyForElevation(10);
    const highMoon = moonSkyForElevation(50);
    expect(Math.hypot(...lowMoon)).toBeCloseTo(1, 6);
    expect(highMoon[1]).toBeGreaterThan(lowMoon[1] * 3);

    expect(DEFAULT_TRAIN_CONTROLS).toEqual({
      hamletEnabled: false, hamletSpacing: 100, hamletWindowStyle: 0, hamletRoofStyle: 0,
      ridgeEnabled: true, ridgeSpacing: 55, ridgeRoofStyle: 0,
      hamletSizeMin: 2, hamletSizeMax: 9,
      hamletDistanceMin: 22, hamletDistanceMax: 250,
      hamletAngleMin: -85, hamletAngleMax: 85,
      hamletWindowsMin: 1, hamletWindowsMax: 3,
      hamletWindowBrightnessMin: 55, hamletWindowBrightnessMax: 100,
      hamletDepthMin: 1, hamletDepthMax: 1,
      hamletPaintMin: 9, hamletPaintMax: 49,
      hamletRoofMin: 20, hamletRoofMax: 55,
      ridgeSizeMin: 1, ridgeSizeMax: 9,
      ridgeSetbackMin: 1, ridgeSetbackMax: 52,
      ridgeScatterMin: 0, ridgeScatterMax: 55,
      ridgeAngleMin: -85, ridgeAngleMax: 85,
      ridgeWindowsMin: 1, ridgeWindowsMax: 3,
      ridgeWindowBrightnessMin: 0, ridgeWindowBrightnessMax: 90,
      ridgePaintMin: 9, ridgePaintMax: 25,
      ridgeRoofMin: 20, ridgeRoofMax: 55,
      colorTempK: 3500,
      dimness: 0.5,
      flickerMin: 0.5,
      flickerMax: 1,
      treeDensity: 0.55,
      treeDistance: 24,
      treeRange: 320,
      moonHeightDeg: 16,
      moonBeamBrightness: 0.4,
      terrainLight: 0.25,
      terrainMist: 0.36,
      horizonBrightness: 1.18,
      horizonHue: 217,
      horizonSaturation: 0.12,
      spineReliefMm: 2,
      grainSize: 0.48,
      treeStyle: 'billboarded',
      cameraView: 'inside',
    });

    setTrainControls({ flickerMin: 0.9, flickerMax: 0.4, treeStyle: 'billboarded', cameraView: 'exterior', treeRange: 300, terrainLight: 2.2, terrainMist: 0.6 });
    expect(getTrainControls().flickerMax).toBeGreaterThanOrEqual(getTrainControls().flickerMin);
    expect(getTrainControls().treeStyle).toBe('billboarded');
    expect(getTrainControls().cameraView).toBe('exterior');
    expect(getTrainControls().treeRange).toBe(300);
    expect(getTrainControls().terrainLight).toBe(2.2);
    expect(getTrainControls().terrainMist).toBe(0.6);
    setTrainControls({ ...DEFAULT_TRAIN_CONTROLS });

    // Distant ridge treeline lives in channel A (index 3) of forestSilhouettePixels
    const pix = forestSilhouettePixels();
    let ridgeSolid = 0;
    let ridgeOpen = 0;
    for (let i = 3; i < pix.length; i += 4) {
      if (pix[i] > 180) ridgeSolid++;
      else if (pix[i] < 20) ridgeOpen++;
    }
    expect(ridgeSolid).toBeGreaterThan(20_000);
    expect(ridgeOpen).toBeGreaterThan(200_000);
  });

  it('packs trunk-pivoted instanced tree cards within layer capacities across densities', () => {
    for (const layer of FOREST_LAYERS) {
      const cap = MAX_LAYER_CARDS[layer.id];
      const pos = new Float32Array(cap * 4);
      const size = new Float32Array(cap * 4);
      const tile = new Float32Array(cap * 2);
      expect(fillLayerCardBuffers(layer, 0, pos, size, tile)).toBe(0);
      const countDefault = fillLayerCardBuffers(layer, 1, pos, size, tile);
      const countMax = fillLayerCardBuffers(layer, 2, pos, size, tile);
      expect(countDefault).toBeGreaterThan(20);
      expect(countMax).toBeGreaterThan(countDefault);
      expect(countMax).toBeLessThanOrEqual(cap);
      for (let i = 0; i < countMax; i++) {
        expect(tile[i * 2]).toBeGreaterThanOrEqual(0);
        expect(tile[i * 2]).toBeLessThan(ATLAS_COLS);
        expect(tile[i * 2 + 1]).toBeGreaterThanOrEqual(0);
        expect(tile[i * 2 + 1]).toBeLessThan(ATLAS_ROWS);
        expect(size[i * 4 + 2]).toBeGreaterThan(0.2);
        expect(size[i * 4 + 2]).toBeLessThan(0.8);
      }
    }
  });

  it('stores trees-atlas.png as 8-bit RGBA and extracts straight RGBA bytes cleanly', () => {
    const png = readFileSync(new URL('./trees-atlas.png', import.meta.url));
    // PNG signature (8 bytes) + IHDR length/type (8 bytes) + width (4) + height (4) + bitDepth (1) + colorType (1)
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(1536);
    expect(png.readUInt32BE(20)).toBe(1152);
    expect(png[24]).toBe(8);
    expect(png[25]).toBe(6); // 8-bit RGBA (not gray+alpha colorType 4, which triggers WebKit WebGPU alpha corruption)

    expect(extractTreeAtlasRgba(null)).toBeNull();

    const prevDocument = globalThis.document;
    try {
      const samplePixels = new Uint8ClampedArray([0, 0, 0, 0, 255, 255, 255, 255]);
      let cleared = false;
      const fakeCanvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          clearRect: () => {},
          drawImage: () => {},
          getImageData: () => ({ data: samplePixels }),
        }),
      };
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: {
          createElement: () => fakeCanvas,
        },
      });
      const extracted = extractTreeAtlasRgba({ naturalWidth: 2, naturalHeight: 1 } as HTMLImageElement);
      cleared = fakeCanvas.width === 0 && fakeCanvas.height === 0;
      expect(cleared).toBe(true);
      expect(extracted).not.toBeNull();
      expect(extracted?.width).toBe(2);
      expect(extracted?.height).toBe(1);
      expect(Array.from(extracted!.data)).toEqual([0, 0, 0, 0, 255, 255, 255, 255]);
    } finally {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDocument });
    }
  });
});
