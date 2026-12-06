import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { detectFeetCrossing } from '@portalverse/core/engine/portalCrossing';
import { portalWarp } from '@portalverse/core/engine/portalWarp';
import { routeGates } from '@portalverse/core/portal/roomLayout';
import { catalogForTour } from '@portalverse/core/portal/roomTour';
import type { RegistryFile } from '@portalverse/core/types';
import catalog from '../../registry.json';
import { apartmentDoor } from './doors';
import { ApartmentNavigation, GATE_Z, ROOM_END_Z } from './navigation';

describe('apartment', () => {
  it('aligns both inset portals and lands travelers clear of the closed wall doors', () => {
    const main = catalogForTour(catalog as unknown as RegistryFile, '');
    const gates = routeGates('jp-apartment', main.worlds);
    expect(gates.map(gate => gate.targetWorldId)).toEqual(['jp-warp-jade', 'jp-relay']);
    for (const gate of gates) {
      const end = gate.id === 'entrance' ? 1 : -1,
        door = apartmentDoor(gate, end);
      try {
        // Animation/reveal must scale only the outline, never the portal frame:
        // otherwise previews and carried player positions acquire a size jump.
        expect(door.aperture.geometry.index!.count).toBeGreaterThan(6);
        expect(door.group.scale.toArray()).toEqual([1, 1, 1]);
        const fullSize = door.aperture.scale.toArray();
        door.setRevealScale!(0.4);
        door.setRevealScale!(1);
        expect(door.aperture.scale.toArray()).toEqual(fullSize);
        expect(ROOM_END_Z - Math.abs(door.portal.position[2])).toBeCloseTo(0.9);
        expect(end * door.arrivalSpawn!.position[2]).toBeLessThan(GATE_Z);
        const inside = new Vector3(0, 0, end * (GATE_Z - 0.15)),
          outside = new Vector3(0, 0, end * (GATE_Z + 0.15));
        expect(detectFeetCrossing(door, inside, outside)).toBe(1);
        expect(detectFeetCrossing(door, inside.clone().setX(1.25), outside.clone().setX(1.25))).toBeNull();
        expect(portalWarp([door], inside.clone().setZ(end * (GATE_Z - 0.8)))).toBe(0);
        const feet = new Vector3(-2.8, 2, end * (GATE_Z + 0.05));
        door.crossingArrival!.fitFeet(feet, 0.35, 1.8);
        expect(Math.abs(feet.x)).toBeLessThan(0.55);
        expect(feet.y).toBeLessThan(0.61);
        expect(end * feet.z).toBeLessThan(GATE_Z);
      } finally {
        door.dispose?.();
      }
    }
  });

  it('stops the walker and chase camera at thin partitions and routes the dog around their ends', () => {
    const nav = new ApartmentNavigation();
    nav.add(-1.07, 1.54, -4.96, 0.14, 3.08, 3.68);
    nav.add(-1.07, 1.54, -0.63, 0.14, 3.08, 1.54);
    expect(nav.move([0, 0, -4], [-3, 0, -4], 0.35, 1.8)[0]).toBeGreaterThan(-0.68);
    expect(nav.move([0, 0, -2.3], [-2, 0, -2.3], 0.35, 1.8)[0]).toBeCloseTo(-2);
    expect(nav.clipCamera([0, 1.65, -4], [-3, 2, -4], 0.14)[0]).toBeGreaterThan(-1);
    const dogRoute = nav.dogNavigator()({ x: -2.2, z: -4.7 }, { x: 0, z: -4.7 });
    expect(dogRoute.length).toBeGreaterThan(1);
    expect(dogRoute.some((p) => p.z > -3.12)).toBe(true);
    expect(dogRoute.at(-1)!.x).toBeCloseTo(0, 0);
  });

  it('recovers an already trapped player without pushing into a neighboring wall or colliding with loose props', () => {
    const nav = new ApartmentNavigation();
    nav.add(0, 1, 0, .2, 2, 1); // A moving door has just swept into the player.
    nav.add(-.7, 1, 0, .3, 2, 2); // The closest left-hand escape is blocked.
    const prop = nav.add(.6, .1, 0, .5, .2, .5); prop.blocksPlayer = false;
    const feet = nav.move([0, 0, 0], [.04, 0, 0], .35, 1.8);
    expect(feet[0]).toBeGreaterThan(.45); expect(feet[1]).toBe(0);
    expect(nav.move([feet[0], 0, feet[1]], [feet[0] + .04, 0, feet[1]], .35, 1.8)[0]).toBeCloseTo(feet[0] + .04);
    const open = new ApartmentNavigation();
    open.add(0, .1, 0, .3, .2, .3).blocksPlayer = false;
    expect(open.move([0, 0, 0], [0, 0, 0], .35, 1.8)).toEqual([0, 0]);
  });
});
