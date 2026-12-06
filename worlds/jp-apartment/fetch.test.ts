import './physicsTestSetup';
import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { BALL_RADIUS, FetchBall } from './ballPhysics';
import { ApartmentNavigation, BOWL_RADIUS, DOG_BED, FOOD_BOWL, WATER_BOWL, DRINK_SPOT, GATE_Z, ROOM_END_Z } from './navigation';
import { ShibaBehavior } from './shibaBehavior';

describe('throwable apartment ball', () => {
  it('sweeps through a long frame without tunneling through thin furniture or walls', () => {
    const nav = new ApartmentNavigation();
    nav.add(0, 1, 0, 0.06, 2, 3);
    const ball = new FetchBall(nav.collisionBoxes);
    ball.position.set(-0.6, 0.8, 0);
    ball.velocity.set(40, 0, 0);
    ball.step(0.1);
    expect(ball.velocity.x).toBeLessThan(0);
    expect(ball.position.x).toBeLessThan(-0.03 - BALL_RADIUS);
  });

  it('bounces off furniture tops and undersides, and settles on the floor', () => {
    const nav = new ApartmentNavigation();
    nav.add(0, 0.8, 0, 2, 0.1, 2);
    const ball = new FetchBall(nav.collisionBoxes);
    ball.position.set(0, 1.2, 0); ball.velocity.set(0, -10, 0);
    ball.step(0.05);
    expect(ball.velocity.y).toBeGreaterThan(0);
    expect(ball.position.y).toBeGreaterThan(0.85 + BALL_RADIUS);
    ball.position.set(0, 0.4, 0); ball.velocity.set(0, 10, 0);
    ball.step(0.05);
    expect(ball.velocity.y).toBeLessThan(0);
    expect(ball.position.y).toBeLessThan(0.75 - BALL_RADIUS);
    ball.position.set(3, 1.4, 0); ball.velocity.set(1, 0, 0);
    for (let i = 0; i < 1200; i++) ball.step(1 / 60);
    expect(ball.position.y).toBeCloseTo(BALL_RADIUS, 3);
    expect(ball.velocity.length()).toBeLessThan(0.1);
  });

  it('keeps throws inside the room walls and blocks picking up through furniture', () => {
    const nav = new ApartmentNavigation();
    nav.add(0, 1, 0, 2, 2, 0.1);
    const ball = new FetchBall(nav.collisionBoxes);
    expect(ball.clearLine(new Vector3(0, 1, 1), new Vector3(0, 0.2, -1))).toBe(false);
    ball.position.set(0, 1, ROOM_END_Z - 0.2); ball.velocity.set(0, 0, 15);
    ball.step(0.1);
    expect(ball.position.z).toBeLessThan(ROOM_END_Z - BALL_RADIUS);
    expect(ball.velocity.z).toBeLessThan(0);
  });

  it('starts a new fetch only on a throw and releases held balls on departure', () => {
    const ball = new FetchBall([]);
    ball.takeByPlayer();
    expect(ball.fetchRequested).toBe(false);
    ball.throw(new Vector3(0, 0, -1));
    expect(ball.throwId).toBe(1);
    expect(ball.carrier).toBeNull();
    expect(ball.fetchRequested).toBe(true);
    ball.takeByDog(); ball.drop();
    expect(ball.fetchRequested).toBe(false);
    expect(ball.carrier).toBeNull();
  });

  it('drops a carried toy inside the room when the player crosses a portal', () => {
    const ball = new FetchBall([]);
    ball.takeByPlayer();
    ball.placeHeld(new Vector3(0, 1.32, -GATE_Z - 0.03), new Vector3(0, 1.32, -GATE_Z - 0.6));
    ball.drop();
    for (let i = 0; i < 300; i++) ball.step(1 / 60);
    expect(ball.position.z).toBeGreaterThanOrEqual(-ROOM_END_Z + BALL_RADIUS);
    expect(ball.position.y).toBeCloseTo(BALL_RADIUS, 3);
    ball.takeByDog(); ball.position.y = 0.02; ball.drop();
    expect(ball.position.y).toBeGreaterThanOrEqual(BALL_RADIUS);
  });
});

describe('Shiba fetch and water routine', () => {
  it.each([30, 60, 120])('approaches and collects a still-rolling toy without grid backtracking at %s Hz', hz => {
    const nav = new ApartmentNavigation(), ball = new FetchBall([]), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(2, 0, 3), forward: new Vector3(0, 0, -1) };
    dog.position.set(.11, .018, .05); dog.heading = 0;
    ball.takeByPlayer(); ball.throw(new Vector3(0, 0, 1));
    ball.position.set(.11, BALL_RADIUS, 1.2); ball.velocity.set(0, 0, .55);
    let previous = dog.position.clone(), previousHeading = dog.heading, reversals = 0;
    for (let i = 0; i < hz * 5 && ball.carrier !== 'dog'; i++) {
      ball.position.addScaledVector(ball.velocity, 1 / hz);
      dog.update(1 / hz, visitor);
      if (dog.position.z < previous.z - .0005) reversals++;
      const turn = Math.abs(Math.atan2(Math.sin(dog.heading - previousHeading), Math.cos(dog.heading - previousHeading)));
      expect(turn).toBeLessThanOrEqual(3.6 / hz + 1e-7);
      expect(Math.abs(dog.position.x - .11)).toBeLessThan(.01);
      previous.copy(dog.position); previousHeading = dog.heading;
    }
    expect(reversals).toBe(0); expect(ball.carrier).toBe('dog');
    expect(ball.velocity.length()).toBe(0);
  });

  it('walks the final approach instead of galloping and repeatedly restarting toward tiny ball movements', () => {
    const nav = new ApartmentNavigation(), ball = new FetchBall([]), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(2, 0, 3), forward: new Vector3(0, 0, -1) };
    dog.position.set(.11, .018, .05); dog.heading = 0;
    ball.takeByPlayer(); ball.throw(new Vector3(0, 0, 1));
    ball.position.set(.11, BALL_RADIUS, .9); ball.velocity.set(0, 0, .6);
    const modes: string[] = [], gaits = new Set<string>();
    for (let i = 0; i < 240 && ball.carrier !== 'dog'; i++) {
      ball.position.z += .6 / 60; ball.position.x = .11 + Math.sin(i * 2) * .008;
      dog.update(1 / 60, visitor); gaits.add(dog.animation);
      if (modes.at(-1) !== dog.mode) modes.push(dog.mode);
    }
    expect(ball.carrier).toBe('dog'); expect(modes.filter(m => m === 'pickup')).toHaveLength(1);
    expect(gaits.has('Walk')).toBe(true); expect(gaits.has('Gallop')).toBe(false);
  });

  it('resets visits without rebuilding or querying the route grid, then routes around changed obstacles', () => {
    const nav = new ApartmentNavigation(), navigate = nav.dogNavigator.bind(nav);
    const route = vi.fn(navigate(.25));
    const makeNavigator = vi.spyOn(nav, 'dogNavigator').mockReturnValue(route);
    const ball = new FetchBall(nav.collisionBoxes), home = ball.position.clone(), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(2, 0, 3), forward: new Vector3(0, 0, -1) };
    for (let visit = 0; visit < 3; visit++) {
      dog.update(1 / 60, visitor);
      ball.takeByPlayer(); ball.throw(new Vector3(0, 0, -1));
      ball.position.set(1, BALL_RADIUS, 3); ball.velocity.set(0, 0, 0);
      for (let i = 0; i < 600 && ball.carrier !== 'dog'; i++) dog.update(1 / 60, visitor);
      expect(ball.carrier).toBe('dog');
      ball.reset(home, ball.rotation.clone(), false); nav.changed(); route.mockClear();
      dog.reset(); dog.update(0, null);
      expect(dog.mode).toBe('companion'); expect(dog.visible).toBe(true); expect(dog.headShake).toBe(0);
      expect(dog.position.toArray()).toEqual([DOG_BED.x, .065, DOG_BED.z]);
      expect(route).not.toHaveBeenCalled(); expect(makeNavigator).toHaveBeenCalledTimes(1);
    }
    nav.add(0, .4, 3.5, .3, .8, 1);
    dog.update(1 / 60, visitor);
    expect(route).toHaveBeenCalled();
    for (let i = 0; i < 180; i++) {
      dog.update(1 / 60, visitor);
      expect(nav.canStandDog(dog.position.x, dog.position.z)).toBe(true);
    }
  });

  it('retrieves a floor ball that rolls a little beyond the original stop point', () => {
    const nav = new ApartmentNavigation(), ball = new FetchBall([]), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(2, 0, 3), forward: new Vector3(0, 0, -1) };
    dog.position.set(0.11, 0, 0.05);
    ball.takeByPlayer(); ball.throw(new Vector3(0, 0, 1));
    ball.position.set(0.11, BALL_RADIUS, 0.57); ball.velocity.set(0, 0, 0);
    dog.update(1 / 60, visitor);
    ball.position.z += 0.14;
    for (let i = 0; i < 180 && ball.carrier !== 'dog'; i++) dog.update(1 / 60, visitor);
    expect(ball.carrier).toBe('dog');
  });

  it('shakes twice, abandons an inaccessible ball, and only retries a new throw', () => {
    const nav = new ApartmentNavigation();
    nav.add(0, 1, 0, 0.06, 2, 13.6);
    const ball = new FetchBall(nav.collisionBoxes), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(-2, 0, 1), forward: new Vector3(0, 0, -1) };
    dog.position.set(-0.29, 0, 0);
    ball.takeByPlayer(); ball.throw(new Vector3(1, 0, 0));
    ball.position.set(0.17, BALL_RADIUS, 0); ball.velocity.set(0, 0, 0);
    const swings: number[] = [];
    let giveUps = 0, givingUp = false;
    for (let i = 0; i < 1200; i++) {
      dog.update(1 / 60, visitor);
      expect(ball.carrier).toBeNull(); // Close enough, but a wall separates his nose from the toy.
      if (dog.mode === 'giveUp') {
        if (!givingUp) giveUps++;
        if (Math.abs(dog.headShake) > 0.01) {
          const direction = Math.sign(dog.headShake);
          if (swings.at(-1) !== direction) swings.push(direction);
        }
      }
      givingUp = dog.mode === 'giveUp';
    }
    expect(giveUps).toBe(1);
    expect(swings).toEqual([1, -1, 1, -1]);
    expect(ball.fetchRequested).toBe(false);
    expect(dog.mode).toBe('companion');
    ball.takeByPlayer(); ball.throw(new Vector3(0, 0, -1));
    ball.position.set(-2, BALL_RADIUS, -2); ball.velocity.set(0, 0, 0);
    for (let i = 0; i < 600 && ball.carrier !== 'dog'; i++) dog.update(1 / 60, visitor);
    expect(ball.carrier).toBe('dog');
  });

  it('routes around a long obstacle without treating a detour as lost progress', () => {
    const nav = new ApartmentNavigation();
    nav.add(0, 0.5, 0, 0.8, 1, 8);
    const ball = new FetchBall(nav.collisionBoxes), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(-2, 0, 0), forward: new Vector3(0, 0, 1) };
    dog.position.set(-1, 0, 0);
    ball.takeByPlayer(); ball.throw(new Vector3(1, 0, 0));
    ball.position.set(1, BALL_RADIUS, 0); ball.velocity.set(0, 0, 0);
    for (let i = 0; i < 900 && ball.carrier !== 'dog'; i++) {
      dog.update(1 / 60, visitor);
      expect(dog.mode).not.toBe('giveUp');
    }
    expect(ball.carrier).toBe('dog');
  });

  it('uses the same height for walking as for planning beneath low furniture', () => {
    const nav = new ApartmentNavigation();
    nav.add(0, 0.71, 0, 2, 0.1, 13.6); // underside 0.66 m; dog clearance is 0.65 m
    const ball = new FetchBall(nav.collisionBoxes), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(-2, 0, 2), forward: new Vector3(0, 0, -1) };
    dog.position.set(-2, 0.018, 0);
    ball.takeByPlayer(); ball.throw(new Vector3(1, 0, 0));
    ball.position.set(2, BALL_RADIUS, 0); ball.velocity.set(0, 0, 0);
    for (let i = 0; i < 600 && ball.carrier !== 'dog'; i++) dog.update(1 / 60, visitor);
    expect(ball.carrier).toBe('dog');
  });

  it('retrieves a thrown ball, carries it back and offers it, repeatedly', () => {
    const nav = new ApartmentNavigation();
    const ball = new FetchBall(nav.collisionBoxes), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(0, 0, 5.5), forward: new Vector3(0, 0, -1) };
    const modes = new Set<string>();
    for (let round = 0; round < 3; round++) {
      ball.takeByPlayer(); ball.position.set(0.4, 1.3, 4.2); ball.throw(new Vector3(0.15, 0.05, -1));
      let returned = false;
      for (let i = 0; i < 2400; i++) {
        ball.step(1 / 60); dog.update(1 / 60, visitor); modes.add(dog.mode);
        if (ball.carrier === 'dog') ball.position.set(dog.position.x + Math.sin(dog.heading) * 0.34, 0.25, dog.position.z + Math.cos(dog.heading) * 0.34);
        if (!ball.fetchRequested && !ball.carrier) { returned = true; break; }
      }
      expect(returned).toBe(true);
      expect(Math.hypot(ball.position.x - visitor.position.x, ball.position.z - visitor.position.z)).toBeLessThan(1.5);
    }
    expect([...modes]).toEqual(expect.arrayContaining(['chase', 'pickup', 'return', 'offer']));
  });

  it('stops short of both bowls while drinking and chasing, and a throw interrupts drinking', () => {
    const nav = new ApartmentNavigation();
    for (const bowl of [WATER_BOWL, FOOD_BOWL]) nav.add(bowl.x, 0.065, bowl.z, 2 * BOWL_RADIUS, 0.13, 2 * BOWL_RADIUS).blocksPlayer = false;
    nav.add(-1.07, 1.54, -.67, .14, 3.08, 1.46); // wall behind the relocated bowls
    nav.add(-3.14, 0.48, 5.72, 2.79, 0.96, 1.06);
    const ball = new FetchBall(nav.collisionBoxes), dog = new ShibaBehavior(nav, ball);
    const visitor = { position: new Vector3(0, 0, 5), forward: new Vector3(0, 0, 1) };
    let drank = false;
    for (let i = 0; i < 3000; i++) {
      dog.update(1 / 60, visitor);
      for (const bowl of [WATER_BOWL, FOOD_BOWL]) expect(Math.hypot(dog.position.x - bowl.x, dog.position.z - bowl.z)).toBeGreaterThan(BOWL_RADIUS + 0.25);
      if (dog.mode === 'drink') { drank = true; break; }
    }
    expect(drank).toBe(true);
    expect(dog.animation).toBe('Idle_2_HeadLow');
    expect(Math.hypot(dog.position.x - DRINK_SPOT.x, dog.position.z - DRINK_SPOT.z)).toBeLessThan(0.16);
    ball.takeByPlayer(); ball.throw(new Vector3(0, 0, -1)); dog.update(1 / 60, visitor);
    expect(dog.mode).toBe('chase');
    ball.takeByDog(); dog.update(1 / 60, null);
    expect(ball.carrier).toBeNull();
    expect(dog.mode).toBe('companion');
    dog.update(1 / 60, visitor);
    ball.takeByPlayer(); ball.throw(new Vector3(0, 0, -1)); dog.update(1 / 60, visitor);
    dog.update(1 / 60, null);
    expect(ball.fetchRequested).toBe(false);
    dog.update(1 / 60, visitor);
    expect(dog.mode).toBe('companion');
  });
});


describe('feeding-station collision masks', () => {
  it('lets the player pass the bowls while the dog and a rolling ball still collide', () => {
    const nav = new ApartmentNavigation();
    for (const bowl of [WATER_BOWL, FOOD_BOWL]) nav.add(bowl.x, .065, bowl.z, 2 * BOWL_RADIUS, .13, 2 * BOWL_RADIUS).blocksPlayer = false;
    nav.add(-1.07, 1.54, -.67, .14, 3.08, 1.46);
    // A player can walk parallel to the wall through the feeding station's edge.
    const start: [number, number, number] = [-.5, 0, .2], end: [number, number, number] = [-.5, 0, -1.1];
    expect(nav.move(start, end, .35, 1.8)[1]).toBeCloseTo(-1.1);
    expect(nav.moveDog(start, end, .25, .65)[1]).toBeGreaterThan(WATER_BOWL.z);
    const ball = new FetchBall(nav.collisionBoxes);
    ball.position.set(WATER_BOWL.x, BALL_RADIUS, WATER_BOWL.z + .5); ball.velocity.set(0, 0, -5);
    ball.step(.1);
    expect(ball.velocity.z).toBeGreaterThan(0);
    expect(ball.position.z).toBeGreaterThan(WATER_BOWL.z + BOWL_RADIUS);
    // Ignoring the bowls must never disable the solid wall behind them.
    expect(nav.move([0, 0, -.45], [-2, 0, -.45], .35, 1.8)[0]).toBeGreaterThan(-.66);
  });
});
