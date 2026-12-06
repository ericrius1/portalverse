import './physicsTestSetup';
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { ApartmentWindows } from './windows';
import { FetchBall, sweepBall } from './ballPhysics';
import { ApartmentNavigation, HALF_WIDTH } from './navigation';
import { ShibaBehavior } from './shibaBehavior';

const visitor = { position: new Vector3(0, 0, 3), forward: new Vector3(0, 0, -1) };

describe('different toys at apartment windows', () => {
  it.each(['ball', 'steak'] as const)('%s leaves the glass intact with its own impact response', kind => {
    const windows = new ApartmentWindows(), toy = new FetchBall([], kind, windows);
    toy.position.set(-4.8, 1.6, 2.7); toy.velocity.set(-12, 0, 0); toy.step(.1);
    expect(windows.panes.every(p => !p.broken)).toBe(true);
    expect(toy.position.x).toBeGreaterThan(-HALF_WIDTH);
    if (kind === 'ball') expect(toy.velocity.x).toBeGreaterThan(0);
    else { expect(toy.velocity.x).toBeCloseTo(0, 3); expect(toy.velocity.y).toBeLessThan(0); }
  });

  it('breaks only the struck pane, sends the bone through, then lets steak through that opening', () => {
    const windows = new ApartmentWindows(), bone = new FetchBall([], 'bone', windows);
    bone.position.set(-4.8, 1.6, 2.7); bone.velocity.set(-12, 0, 0); bone.step(.1);
    expect(windows.panes.filter(p => p.broken)).toHaveLength(1);
    expect(bone.position.x).toBeLessThan(-HALF_WIDTH);
    expect(bone.escapedThrough?.side).toBe(-1);
    const steak = new FetchBall([], 'steak', windows);
    steak.position.set(-4.8, 1.6, 2.7); steak.velocity.set(-12, 0, 0); steak.step(.1);
    expect(steak.escapedThrough?.id).toBe(bone.escapedThrough?.id);
    expect(steak.velocity.x).toBeLessThan(0);
    for (let i = 0; i < 300; i++) steak.step(1 / 60);
    expect(steak.lost).toBe(true);
    expect(steak.position.y).toBeLessThan(-18);
  });

  it('does not break a wall or window frame when struck with a bone', () => {
    const windows = new ApartmentWindows(), bone = new FetchBall([], 'bone', windows);
    bone.position.set(-4.8, 1.6, 0); bone.velocity.set(-12, 0, 0); bone.step(.1);
    expect(windows.panes.every(p => !p.broken)).toBe(true);
    expect(bone.velocity.x).toBeGreaterThan(0);
    bone.position.set(-4.8, 1.6, .87); bone.velocity.set(-12, 0, 0); bone.step(.1);
    expect(windows.panes.every(p => !p.broken)).toBe(true);
    expect(bone.velocity.x).toBeGreaterThan(0);
  });

  it('keeps the steak on its shelf and unavailable until the refrigerator opens', () => {
    const steak = new FetchBall([], 'steak'); steak.stored = true; steak.available = false;
    steak.position.set(4.69, .93, -2.59);
    steak.step(.1); steak.takeByPlayer();
    expect(steak.carrier).toBeNull(); expect(steak.position.y).toBe(.93);
    steak.available = true; steak.takeByPlayer();
    expect(steak.carrier).toBe('player'); expect(steak.stored).toBe(false);
    steak.drop(); steak.step(.1); expect(steak.position.y).toBeLessThan(.93);
  });
});

describe('Shiba with multiple objects', () => {
  it.each(['wall', 'counter', 'late counter'] as const)('respects a %s when planning or rechecking a window leap', obstruction => {
    const nav = new ApartmentNavigation(), windows = new ApartmentWindows();
    const pane = windows.panes.find(p => p.side === 1 && p.bottom < 1 && p.z0 < 3.3 && p.z1 > 3.3)!;
    windows.impact(pane.box, 'bone', new Vector3(8, 0, 0));
    const block = () => obstruction === 'wall' ? nav.add(2, 1.5, 0, .2, 3, 30) : nav.add(4.65, .48, 3.3, .8, .96, 1.4);
    if (obstruction !== 'late counter') block();
    const steak = new FetchBall(nav.collisionBoxes, 'steak', windows), dog = new ShibaBehavior(nav, [steak]);
    dog.position.set(0, .018, 0);
    steak.takeByPlayer(); steak.position.set(5, 1.5, 3.3); steak.throw(new Vector3(1, 0, 0)); steak.step(.08);
    expect(steak.escapedThrough).toBeDefined();
    dog.update(1 / 60, visitor);
    if (obstruction === 'late counter') { expect(dog.mode).toBe('windowApproach'); block(); }
    const modes = new Set([dog.mode]);
    for (let i = 0; i < 900; i++) {
      const previous = dog.position.clone().add(new Vector3(0, .31, 0));
      dog.update(1 / 60, visitor); modes.add(dog.mode);
      if (dog.mode === 'windowJump') {
        const next = dog.position.clone().add(new Vector3(0, .31, 0));
        expect(sweepBall(previous, next.sub(previous), nav.collisionBoxes, .24)).toBeNull();
      }
    }
    if (obstruction === 'counter') {
      // A safe alternate takeoff can now clear this low obstacle instead of
      // treating every occupied fixed launch spot as an impossible window.
      expect(modes.has('windowJump')).toBe(true); expect(dog.visible).toBe(false);
    } else {
      expect(modes.has('windowJump')).toBe(false); expect(modes.has('giveUp')).toBe(true);
      expect(dog.visible).toBe(true); expect(steak.fetchRequested).toBe(false);
    }
  });

  it.each(['bone', 'steak'] as const)('fetches a bone but consumes a steak', kind => {
    const nav = new ApartmentNavigation(), ball = new FetchBall([]), toy = new FetchBall([], kind);
    const dog = new ShibaBehavior(nav, [ball, toy]); dog.position.set(0, 0, 0);
    toy.takeByPlayer(); toy.throw(new Vector3(0, 0, 1)); toy.position.set(0, toy.radius, .4); toy.velocity.set(0, 0, 0);
    const modes = new Set<string>();
    for (let i = 0; i < 1000 && toy.fetchRequested; i++) {
      toy.step(1 / 60); dog.update(1 / 60, visitor); modes.add(dog.mode);
      if (toy.carrier === 'dog') toy.position.copy(dog.position).add(new Vector3(0, .25, .34));
    }
    expect(toy.fetchRequested).toBe(false);
    expect(toy.consumed).toBe(kind === 'steak');
    expect(modes.has(kind === 'bone' ? 'offer' : 'eat')).toBe(true);
    if (kind === 'steak') { toy.takeByPlayer(); expect(toy.carrier).toBeNull(); }
  });

  it('switches attention to the latest throw and does not fetch a dropped object', () => {
    const nav = new ApartmentNavigation(), ball = new FetchBall([]), bone = new FetchBall([], 'bone');
    const dog = new ShibaBehavior(nav, [ball, bone]);
    bone.takeByPlayer(); bone.drop(); dog.update(1 / 60, visitor);
    expect(dog.mode).toBe('companion');
    ball.takeByPlayer(); ball.throw(new Vector3(0, 0, -1)); dog.update(1 / 60, visitor);
    expect(dog.targetKind).toBe('ball');
    bone.takeByPlayer(); bone.throw(new Vector3(0, 0, -1)); dog.update(1 / 60, visitor);
    expect(dog.targetKind).toBe('bone'); expect(ball.fetchRequested).toBe(false);
  });

  it('jumps through the broken pane after steak, stays away until the next visit; an intact window never triggers a leap', () => {
    const nav = new ApartmentNavigation(); nav.add(-HALF_WIDTH, 1.5, 0, .18, 3, 13.6).blocksToys = false;
    const windows = new ApartmentWindows(), bone = new FetchBall(nav.collisionBoxes, 'bone', windows), steak = new FetchBall(nav.collisionBoxes, 'steak', windows);
    const dog = new ShibaBehavior(nav, [bone, steak]); dog.position.set(-3, 0, 2.7);
    steak.takeByPlayer(); steak.position.set(-4.8, 1.6, 2.7); steak.throw(new Vector3(-1, 0, 0));
    for (let i = 0; i < 20; i++) { steak.step(1 / 60); dog.update(1 / 60, visitor); expect(dog.mode).not.toBe('windowJump'); }
    bone.position.set(-4.8, 1.6, 2.7); bone.velocity.set(-12, 0, 0); bone.step(.1);
    steak.takeByPlayer(); steak.position.set(-4.8, 1.6, 2.7); steak.throw(new Vector3(-1, 0, 0));
    let crossed = false, vanished = false, jumped = false;
    for (let i = 0; i < 1200; i++) {
      const before = dog.position.clone(); steak.step(1 / 60); dog.update(1 / 60, visitor);
      jumped ||= dog.mode === 'windowJump'; vanished ||= !dog.visible;
      if (before.x > -HALF_WIDTH && dog.position.x <= -HALF_WIDTH) {
        const pane = steak.escapedThrough!;
        expect(dog.position.y).toBeGreaterThan(pane.bottom);
        expect(dog.position.y + .58).toBeLessThan(pane.top);
        expect(dog.position.z).toBeGreaterThan(pane.z0 + .2);
        expect(dog.position.z).toBeLessThan(pane.z1 - .2);
        crossed = true;
      }
    }
    expect(jumped && crossed && vanished).toBe(true);
    expect(steak.consumed).toBe(true); expect(dog.visible).toBe(false);
    dog.update(1 / 60, null); expect(dog.visible).toBe(false);
    dog.update(1 / 60, visitor); expect(dog.visible).toBe(true);
    expect(Math.abs(dog.position.x)).toBeLessThan(HALF_WIDTH);
  });

  it('gives up on steak thrown through a high transom that cannot fit the dog', () => {
    const windows = new ApartmentWindows();
    const pane = windows.panes.find(p => p.id.endsWith('-transom'))!;
    windows.impact(pane.box, 'bone', new Vector3(-8, 0, 0));
    const steak = new FetchBall([], 'steak', windows);
    const dog = new ShibaBehavior(new ApartmentNavigation(), [steak]);
    steak.takeByPlayer();
    steak.position.set(-4.95, (pane.bottom + pane.top) / 2, (pane.z0 + pane.z1) / 2);
    steak.throw(new Vector3(-1, 0, 0));
    steak.step(.06);
    expect(steak.escapedThrough?.id).toBe(pane.id);
    const modes = new Set<string>();
    for (let i = 0; i < 180; i++) { dog.update(1 / 60, visitor); modes.add(dog.mode); }
    expect(modes.has('giveUp')).toBe(true);
    expect(modes.has('windowJump')).toBe(false);
    expect(steak.fetchRequested).toBe(false);
    expect(dog.visible).toBe(true);
  });

  it('updates the dog route when the fridge door moves', () => {
    const nav = new ApartmentNavigation(), door = nav.add(0, 1, 0, .15, 2, 13.6), route = nav.dogNavigator(.25);
    expect(route({ x: -1, z: 0 }, { x: 1, z: 0 }).at(-1)!.x).toBeLessThan(0);
    door.enabled = false; nav.changed();
    expect(route({ x: -1, z: 0 }, { x: 1, z: 0 }).at(-1)!.x).toBe(1);
  });

  it.each(['detour', 'blocked', 'overlap'] as const)('handles a %s obstruction added during a window approach without running forever', obstacle => {
    const nav = new ApartmentNavigation(), windows = new ApartmentWindows();
    const pane = windows.panes.find(p => p.side === 1 && p.bottom < 1 && p.z0 < 3.3 && p.z1 > 3.3)!;
    windows.impact(pane.box, 'bone', new Vector3(8, 0, 0));
    const steak = new FetchBall(nav.collisionBoxes, 'steak', windows), dog = new ShibaBehavior(nav, [steak]);
    dog.position.set(0, 0, 0);
    steak.takeByPlayer(); steak.position.set(5, 1.5, 3.3); steak.throw(new Vector3(1, 0, 0)); steak.step(.08);
    dog.update(1 / 60, visitor);
    expect(dog.mode).toBe('windowApproach');
    if (obstacle === 'overlap') nav.add(dog.position.x, .6, dog.position.z, .2, 1.2, .7);
    else nav.add(2, .6, 1.5, .2, 1.2, obstacle === 'blocked' ? 30 : 2);
    const modes = new Set<string>(), swings: number[] = [];
    for (let i = 0; i < 900; i++) {
      const previous = dog.position.clone(); dog.update(1 / 60, visitor); modes.add(dog.mode);
      if (dog.mode === 'windowApproach') {
        expect(nav.canStandDog(dog.position.x, dog.position.z)).toBe(true);
        if (dog.position.distanceToSquared(previous) < 1e-10) expect(dog.animation).not.toBe('Gallop');
      }
      if (dog.mode === 'giveUp' && Math.abs(dog.headShake) > .01 && swings.at(-1) !== Math.sign(dog.headShake)) swings.push(Math.sign(dog.headShake));
    }
    if (obstacle === 'blocked') {
      expect(modes.has('windowJump')).toBe(false); expect(modes.has('giveUp')).toBe(true);
      expect(swings).toEqual([1, -1, 1, -1]); expect(steak.fetchRequested).toBe(false); expect(dog.mode).toBe('companion');
    } else {
      expect(modes.has('giveUp')).toBe(false); expect(modes.has('windowJump')).toBe(true); expect(dog.mode).toBe('outside');
    }
  });
});
