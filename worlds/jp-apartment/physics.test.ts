import './physicsTestSetup';
import { describe, expect, it, vi } from 'vitest';
import { Quaternion, Vector3 } from 'three/webgpu';
import { ApartmentPhysics, PHYSICS_DT } from './physics';
import { HouseholdProp } from './propPhysics';
import { FetchBall } from './ballPhysics';
import { ApartmentWindows } from './windows';
import { householdGlass } from './propGlass';
import type { Solid } from './navigation';

const run = (physics: ApartmentPhysics, seconds: number) => {
  for (let i = 0; i < Math.ceil(seconds / PHYSICS_DT); i++) physics.step(PHYSICS_DT);
};

describe('shared Rapier room simulation', () => {
  it.each(['ball', 'bone', 'steak'] as const)('transfers %s momentum to a sleeping prop in either creation order', kind => {
    for (const toyFirst of [false, true]) {
      const physics = new ApartmentPhysics([]);
      let toy: FetchBall;
      if (toyFirst) toy = new FetchBall([], kind, undefined, physics);
      const prop = new HouseholdProp('book', new Vector3(0, .08, 0), new Vector3(.10, .08, .10), [], undefined, undefined, physics);
      if (!toyFirst) toy = new FetchBall([], kind, undefined, physics);
      toy!.position.set(-.6, .13, 0); toy!.velocity.set(7, 0, 0);
      const impact = vi.fn(); prop.onImpact = impact;
      run(physics, .15);
      expect(impact).toHaveBeenCalled();
      expect(impact.mock.calls.some(([contact]) => contact.source === toy && contact.impulse > .01)).toBe(true);
      expect(prop.position.x).toBeGreaterThan(.02);
      expect(prop.velocity.x).toBeGreaterThan(.1);
      expect(physics.world.bodies.len()).toBe(2);
    }
  });

  it('supports a stack, wakes it when its base is picked up and settles it with gravity', () => {
    const physics = new ApartmentPhysics([]);
    const lower = new HouseholdProp('book', new Vector3(0, .025, 0), new Vector3(.18, .025, .13), [], undefined, undefined, physics);
    const upper = new HouseholdProp('book', new Vector3(0, .078, 0), new Vector3(.16, .025, .11), [], undefined, undefined, physics);
    lower.wake(); upper.wake(); run(physics, 4);
    expect(lower.sleeping && upper.sleeping).toBe(true);
    expect(upper.position.y).toBeCloseTo(.075, 2);
    lower.takeByPlayer(); run(physics, 4);
    expect(upper.position.y).toBeCloseTo(.025, 3);
    expect(upper.sleeping).toBe(true);
  });

  it('uses an open bowl hull instead of balancing fruit on an invisible lid', () => {
    const physics = new ApartmentPhysics([]);
    const bowl = new HouseholdProp('bowl', new Vector3(0, .05, 0), new Vector3(.16, .05, .16), [], undefined, undefined, physics);
    const fruit = new HouseholdProp('fruit', new Vector3(0, .25, 0), new Vector3(.035, .035, .035), [], undefined, undefined, physics);
    bowl.wake(); fruit.wake(); run(physics, 6);
    expect(fruit.position.y).toBeLessThan(.10);
    expect(fruit.position.y - fruit.half.y).toBeGreaterThan(.005);
    expect(bowl.sleeping && fruit.sleeping).toBe(true);
    expect(physics.world.colliders.len()).toBe(8); // Two shapes plus six room boundaries.
  });

  it('keeps a fast rotating mug from tunneling and breaks the struck pane once', () => {
    const windows = new ApartmentWindows(), physics = new ApartmentPhysics([], windows.boxes);
    const mug = new HouseholdProp('mug', new Vector3(-4.4, 1.5, 3.2), new Vector3(.07, .055, .05), [], householdGlass(windows), undefined, physics);
    const onBreak = vi.fn(); windows.onBreak = onBreak;
    mug.wake(); mug.velocity.set(-45, 0, 0); mug.angularVelocity.set(10, 8, -3);
    run(physics, .1);
    expect(onBreak).toHaveBeenCalledOnce();
    expect(mug.position.x).toBeLessThan(-5.2);
    expect(windows.panes.filter(p => p.broken)).toHaveLength(1);
  });

  it('updates moving or disabled furniture colliders without duplicating mirrored prop solids', () => {
    const boxes: Solid[] = [{ x0: -.5, x1: .5, y0: .8, y1: .9, z0: -.5, z1: .5 }];
    const physics = new ApartmentPhysics(boxes);
    const prop = new HouseholdProp('book', new Vector3(0, 1, 0), new Vector3(.12, .02, .10), boxes, undefined, undefined, physics);
    boxes.push(prop.collider); prop.wake(); run(physics, 4);
    const count = physics.world.colliders.len();
    expect(count).toBe(8); expect(prop.position.y).toBeCloseTo(.92, 3);
    boxes[0].x0 += 2; boxes[0].x1 += 2;
    run(physics, 4);
    expect(prop.position.y).toBeCloseTo(.02, 3); expect(physics.world.colliders.len()).toBe(count);
    boxes[0].enabled = false; physics.sync();
    expect(physics.boxes(prop.collider)).not.toContain(boxes[0]);
  });

  it('resets repeated visits in the same world and frees its resources exactly once', () => {
    const windows = new ApartmentWindows(), physics = new ApartmentPhysics([], windows.boxes);
    const book = new HouseholdProp('book', new Vector3(0, .02, 0), new Vector3(.12, .02, .10), [], undefined, undefined, physics);
    const toy = new FetchBall([], 'steak', windows, physics);
    const world = physics.world, initial = book.position.clone(), pose = new Quaternion();
    physics.sync(); const colliderCount = world.colliders.len();
    for (let visit = 0; visit < 5; visit++) {
      book.takeByPlayer(); book.position.set(1, 1, 1); book.throw(new Vector3(1, 0, 0));
      toy.stored = false; toy.position.set(-4.8, 1.4, 2.7); toy.velocity.set(-10, 0, 0);
      windows.impact(windows.panes.find(p => p.z0 < 2.7 && p.z1 > 2.7 && p.bottom < 1)!.box, 'bone', new Vector3(-10, 0, 0));
      run(physics, .5); toy.consume();
      windows.reset(); book.reset(initial, pose); toy.reset(new Vector3(4.69, .93, 2.04), pose, true); physics.reset();
      expect(physics.world).toBe(world); expect(physics.bodyCount).toBe(2);
      expect(world.colliders.len()).toBe(colliderCount);
      expect(book.position.equals(initial)).toBe(true); expect(toy.physicsEnabled).toBe(false);
      run(physics, .1); expect(book.position.distanceTo(initial)).toBeLessThan(.001); expect(toy.position.y).toBe(.93);
      run(physics, 3); expect(book.sleeping).toBe(true);
      expect(windows.panes.every(p => !p.broken)).toBe(true);
    }
    const free = vi.spyOn(world, 'free');
    physics.dispose(); physics.dispose(); physics.step(1); physics.sync();
    expect(free).toHaveBeenCalledOnce(); expect(physics.bodyCount).toBe(0);
  });
});
