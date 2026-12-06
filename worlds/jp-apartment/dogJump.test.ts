import './physicsTestSetup';
import { describe, expect, it } from 'vitest';
import { AnimationClip, Group, Object3D, Vector3, VectorKeyframeTrack } from 'three/webgpu';
import { ApartmentNavigation, HALF_WIDTH } from './navigation';
import { ApartmentWindows } from './windows';
import { FetchBall, sweepBall } from './ballPhysics';
import { ShibaBehavior } from './shibaBehavior';
import { findWindowLaunch, windowJumpVelocity, type DogJumpStyle } from './dogJump';
import { inPlaceJump } from './shibaJumpAnimation';

const visitor = { position: new Vector3(0, 0, 3), forward: new Vector3(0, 0, -1) };

function furnishedRoom() {
  const nav = new ApartmentNavigation();
  for (const side of [-1, 1]) nav.add(side * HALF_WIDTH, 1.54, 0, .18, 3.08, 13.82).blocksToys = false;
  // The placed armchair's rotated bounds and the actual dining furniture layout.
  nav.add(-4.48, .405, 2.86, 1.2165091097, .81, 1.2102992325);
  nav.add(-3.01, .22, 3.62, 1.16, .44, .71);
  nav.add(3.12, .38, 4.22, 1.37, .76, 1.37);
  nav.add(3.12, .445, 3.35, .46, .89, .47);
  nav.add(3.97, .445, 4.45, .47, .89, .46);
  nav.add(3.12, .445, 5.12, .46, .89, .47);
  return nav;
}

describe('dog window jumps', () => {
  it.each(['realistic', 'comical'] as const)('exits behind the armchair and through the middle dining pane in %s mode', style => {
    for (const [side, z] of [[-1, 2.86], [1, 4.155]]) {
      const nav = furnishedRoom(), windows = new ApartmentWindows();
      const pane = windows.panes.find(p => p.side === side && p.bottom < 1 && p.z0 < z && p.z1 > z)!;
      windows.impact(pane.box, 'bone', new Vector3(side * 8, 0, 0));
      const steak = new FetchBall(nav.collisionBoxes, 'steak', windows);
      const dog = new ShibaBehavior(nav, [steak], undefined, () => style);
      steak.takeByPlayer(); steak.position.set(side * 5, 1.3, z); steak.throw(new Vector3(side, 0, 0)); steak.step(.08);
      expect(steak.escapedThrough?.id).toBe(pane.id);
      let crossed = false, jumped = false;
      for (let i = 0; i < 1000; i++) {
        const before = dog.position.clone(); dog.update(1 / 60, visitor);
        if (dog.mode === 'windowApproach') expect(nav.canStandDog(dog.position.x, dog.position.z)).toBe(true);
        if (dog.mode === 'windowJump') {
          jumped = true;
          expect(sweepBall(before.clone().add(new Vector3(0, .31, 0)), dog.position.clone().sub(before), steak.boxes, .24)).toBeNull();
        }
        if (!crossed && side * before.x <= HALF_WIDTH && side * dog.position.x > HALF_WIDTH) {
          crossed = true;
          expect(dog.position.y).toBeGreaterThan(pane.bottom);
          expect(dog.position.y + .58).toBeLessThan(pane.top);
          expect(dog.position.z).toBeGreaterThan(pane.z0 + .24);
          expect(dog.position.z).toBeLessThan(pane.z1 - .24);
        }
      }
      expect(jumped && crossed).toBe(true); expect(dog.mode).toBe('outside');
      expect(steak.consumed).toBe(true);
      dog.reset(); expect(dog.visible).toBe(true); expect(dog.mode).toBe('companion');
      steak.physics.dispose();
    }
  });

  it('keeps the original high arc while the realistic choice only clears the sill', () => {
    const windows = new ApartmentWindows(), pane = windows.panes.find(p => p.side === 1 && p.bottom < 1)!;
    windows.impact(pane.box, 'bone', new Vector3(8, 0, 0));
    const z = (pane.z0 + pane.z1) / 2, escape = { ...pane, crossZ: z }, start = new Vector3(3.9, .018, z);
    const realistic = windowJumpVelocity(start, escape, z, windows.boxes, 'realistic')!;
    const comical = windowJumpVelocity(start, escape, z, windows.boxes, 'comical')!;
    expect(start.y + realistic.y ** 2 / 19.62).toBeCloseTo(.84);
    expect(start.y + comical.y ** 2 / 19.62).toBeGreaterThan(1.55);
    expect(comical.x).toBeCloseTo(1.3 / .42);
  });

  it('never picks the nearest reachable cell on the wrong side of a wall', () => {
    const nav = new ApartmentNavigation(), windows = new ApartmentWindows();
    nav.add(1.5, 1.54, 0, .2, 3.08, 30);
    const pane = windows.panes.find(p => p.side === 1 && p.bottom < 1)!;
    windows.impact(pane.box, 'bone', new Vector3(8, 0, 0));
    const boxes = [...nav.collisionBoxes, ...windows.boxes];
    for (const style of ['realistic', 'comical'] as DogJumpStyle[]) {
      expect(findWindowLaunch(new Vector3(0, .018, 0), { ...pane, crossZ: 3.1 }, nav, nav.dogNavigator(.25), boxes, style)).toBeUndefined();
    }
  });
});

it('removes duplicated root lift from the body and sibling IK targets without changing the original clip or local leg motion', () => {
  const rig = new Group(), armature = new Group(), body = new Object3D(), target = new Object3D(), leg = new Object3D();
  body.name = 'Body'; target.name = 'IKFrontLeg.L'; leg.name = 'Leg';
  rig.add(armature); armature.add(body, target); body.add(leg);
  const clip = new AnimationClip('Gallop_Jump', 1, [
    new VectorKeyframeTrack('Body.position', [0, 1], [0, 0, 1, 0, 0, 2]),
    new VectorKeyframeTrack('IKFrontLegL.position', [0, .5, 1], [1, 0, 1, 1, 0, 1.75, 1, 0, 2.5]),
    new VectorKeyframeTrack('Leg.position', [0, 1], [0, 0, 0, 0, 1, 0]),
  ]);
  target.name = 'IKFrontLegL';
  const inPlace = inPlaceJump(clip, rig);
  expect(Array.from(inPlace.tracks[0].values)).toEqual([0, 0, 1, 0, 0, 1]);
  expect(Array.from(inPlace.tracks[1].values)).toEqual([1, 0, 1, 1, 0, 1.25, 1, 0, 1.5]);
  expect(Array.from(inPlace.tracks[2].values)).toEqual(Array.from(clip.tracks[2].values));
  expect(clip.tracks[0].values[5]).toBe(2);
});
