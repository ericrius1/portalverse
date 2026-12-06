import './physicsTestSetup';
import { describe, expect, it } from 'vitest';
import { Quaternion, Ray, Vector3 } from 'three/webgpu';
import { findPlacement } from './placement';
import { HouseholdProp } from './propPhysics';
import { FetchBall } from './ballPhysics';
import { BURNERS, STOVE_TOP, StoveCooking } from './cooking';
import { extent } from './propCollision';
import type { Solid } from './navigation';

const counter: Solid = { x0: -.5, x1: .5, y0: 0, y1: .9, z0: -1.5, z1: -.8 };
const feet = new Vector3(0, 0, .2), eye = new Vector3(0, 1.6, .2);
const aim = (from: Vector3, to: Vector3) => new Ray(from, to.clone().sub(from).normalize());
const advance = (body: HouseholdProp | FetchBall, seconds = 6) => { for (let i = 0; i < seconds * 60; i++) body.step(1 / 60); };
const makeBook = (boxes: Solid[] = [counter]) => new HouseholdProp('book', new Vector3(0, 1.3, 0), new Vector3(.16, .025, .1), boxes);

describe('surface placement and gravity', () => {
  it.each(['book', 'steak'] as const)('keeps a %s stationary across adjacent counter seams', kind => {
    const surfaces = [{ x0: 4.39, x1: 5.17, y0: .8675, y1: .9325, z0: -.85, z1: .152 },
      { x0: 4.39, x1: 5.17, y0: .8675, y1: .9325, z0: .148, z1: 1.15 }];
    const body = kind === 'book' ? new HouseholdProp('book', new Vector3(), new Vector3(.1125, .0175, .16), surfaces) : new FetchBall(surfaces, 'steak');
    const radius = kind === 'book' ? .0175 : .045;
    body.takeByPlayer(); body.place(new Vector3(4.8, .9325 + radius + .002, kind === 'book' ? .25 : .18), new Quaternion());
    const initial = body.position.clone(); advance(body, 2);
    expect(body.position.x).toBeCloseTo(initial.x, 3); expect(body.position.z).toBeCloseTo(initial.z, 3);
    if (body instanceof HouseholdProp) expect(body.sleeping).toBe(true);
  });

  it('places a book back on the desk shelf while keeping a separate blocking wall effective', () => {
    const shelf = { x0: 1.58, x1: 3.78, y0: 1.427, y1: 1.473, z0: -3.10, z1: -2.80 };
    const surfaces = [shelf], body = makeBook(surfaces), feet = new Vector3(2.68, 0, -2.1), eye = feet.clone().setY(1.65);
    const ray = aim(eye, new Vector3(2.68, 1.473, -2.95));
    expect(findPlacement(ray, feet, body)?.support).toBe(shelf);
    surfaces.push({ x0: 1.5, x1: 3.8, y0: 0, y1: 2, z0: -2.6, z1: -2.5 });
    expect(findPlacement(ray, feet, body)).toBeUndefined();
  });

  it('places on the visible reachable top, with clearance and a stable but physical rest', () => {
    const body = makeBook(); body.takeByPlayer();
    const pose = findPlacement(aim(eye, new Vector3(.2, .9, -1)), feet, body)!;
    expect(pose.support).toBe(counter);
    expect(pose.position.y).toBeCloseTo(.927);
    body.place(pose.position, pose.rotation);
    expect(body.sleeping).toBe(false); expect(body.collider.enabled).toBe(true);
    advance(body); expect(body.sleeping).toBe(true); expect(body.position.y - body.extents.y).toBeCloseTo(.9, 3);
    counter.enabled = false;
    body.wake(); advance(body); expect(body.position.y - body.extents.y).toBeCloseTo(0, 3);
    delete counter.enabled;
  });

  it('allows partial overhang while the center remains supported; tips and falls when the center moves beyond it', () => {
    const stable = makeBook(); stable.takeByPlayer(); stable.place(new Vector3(.46, .927, -1), new Quaternion());
    advance(stable); expect(stable.sleeping).toBe(true); expect(stable.position.y).toBeGreaterThan(.9);
    const unstable = makeBook(); unstable.takeByPlayer(); unstable.place(new Vector3(.54, .927, -1), new Quaternion());
    advance(unstable, .3); expect(unstable.sleeping).toBe(false); expect(unstable.rotation.angleTo(new Quaternion())).toBeGreaterThan(.02);
    advance(unstable, 8); expect(unstable.position.x).toBeGreaterThan(.6); expect(unstable.position.y).toBeLessThan(.25);
    expect(unstable.sleeping).toBe(true);
  });

  it.each(['ball', 'bone', 'steak'] as const)('does not leave a %s balanced on an expanded collision lip', kind => {
    const body = new FetchBall([counter], kind); body.takeByPlayer();
    body.place(new Vector3(.52, counter.y1 + body.radius + .002, -1), new Quaternion());
    advance(body, 8); expect(body.position.y).toBeLessThan(.2); expect(body.fetchRequested).toBe(false);
  });

  it('checks the entire object against adjacent solids and retains wall, ceiling and reach constraints', () => {
    const side = { x0: .3, x1: .35, y0: .9, y1: 1.1, z0: -1.5, z1: -.8 };
    const body = makeBook([counter, side]);
    expect(findPlacement(aim(eye, new Vector3(.2, .9, -1)), feet, body)).toBeUndefined();
    expect(findPlacement(aim(eye, new Vector3(0, .4, -.8)), feet, body)).toBeUndefined();
    expect(findPlacement(aim(eye, new Vector3(0, .9, -1)), new Vector3(0, 0, 5), body)).toBeUndefined();
    expect(findPlacement(aim(eye, new Vector3(0, 4, -1)), feet, body)).toBeUndefined();
    const wall = { x0: -.6, x1: .6, y0: 0, y1: 1.8, z0: -.6, z1: -.5 };
    const hidden = makeBook([counter, wall]);
    expect(findPlacement(aim(eye, new Vector3(0, .9, -1)), feet, hidden)).toBeUndefined();
    // Elevated chase camera sees over the wall, but the player's hand cannot.
    expect(findPlacement(aim(new Vector3(0, 3, .2), new Vector3(0, .9, -1)), feet, hidden)).toBeUndefined();
  });

  it('lays books and pillows flat while restoring bottles upright', () => {
    for (const kind of ['book', 'pillow', 'bottle'] as const) {
      const body = new HouseholdProp(kind, new Vector3(), new Vector3(.12, .2, .04), []);
      body.rotation.setFromAxisAngle(new Vector3(1, 0, 0), .8);
      const shape = body.placementShape();
      expect(extent(shape.half, shape.rotation).y).toBeCloseTo(kind === 'bottle' ? .2 : .04);
    }
  });

  it('places steak across a hot burner and completes brown → black → smoke-off with real gravity', () => {
    const range = { x0: 4.375, x1: 5.045, y0: 0, y1: STOVE_TOP, z0: -2.12, z1: -1.44 };
    const steak = new FetchBall([range], 'steak'); steak.visualHalf.set(.10, .02575, .145); steak.takeByPlayer();
    // Center is outside the former .13m cooking radius, but the meat overlaps it.
    const target = new Vector3(BURNERS[0].x - .16, STOVE_TOP, BURNERS[0].z);
    const pose = findPlacement(aim(new Vector3(3.3, 1.6, -1.94), target), new Vector3(3.3, 0, -1.94), steak)!;
    expect(pose).toBeDefined(); steak.place(pose.position, pose.rotation);
    const stove = new StoveCooking(); stove.on = true;
    const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) { steak.step(1 / 60); stove.update(1 / 60, steak); } };
    run(14); expect(steak.doneness).toBe('cooked'); expect(stove.smoke).toBe('steam');
    run(14); expect(steak.doneness).toBe('charred'); expect(stove.smoke).toBe('black');
    run(10); expect(stove.smoke).toBe('none'); expect(stove.charred).toBe(1); expect(steak.dogInterested).toBe(false);
  });
});
