import './physicsTestSetup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Ray, Vector3 } from 'three/webgpu';
import type { WorldContext } from '@portalverse/core/types';
import { HouseholdProp } from './propPhysics';
import { PROP_MATERIALS, breaksGlass } from './propMaterials';
import { householdGlass } from './propGlass';
import { ApartmentWindows } from './windows';
import { ApartmentNavigation, FOOD_BOWL, HALF_WIDTH, type Solid } from './navigation';
import { Studio } from './studio';
import { registerProps, instanceProps, mountHouseholdProps } from './props';
import { listeningRoom, kitchen, privateRooms } from './interior';
import { textiles } from './textiles';
import type { Finishes } from './finishes';
import * as contacts from './propCollision';

const advance = (body: HouseholdProp, seconds = 8) => { for (let i = 0; i < seconds * 60; i++) body.step(1 / 60); };
const prop = (kind: 'mug' | 'book' | 'pillow', solids: Solid[] = []) => new HouseholdProp(kind, new Vector3(0, 1.3, 0),
  kind === 'pillow' ? new Vector3(.22, .19, .08) : kind === 'book' ? new Vector3(.16, .018, .112) : new Vector3(.07, .055, .053), solids);

describe('household materials and impacts', () => {
  it('uses mass-based impulses, restrained book bounce and strongly damped cloth', () => {
    for (const kind of ['mug', 'book', 'pillow'] as const) {
      const body = prop(kind); body.takeByPlayer(); body.throw(new Vector3(1, 0, 0));
      expect(body.velocity.x * body.material.mass).toBeCloseTo(body.material.impulse);
      expect(body.angularVelocity.length()).toBeGreaterThan(0);
    }
    expect(PROP_MATERIALS.book.bounce).toBeLessThan(PROP_MATERIALS.mug.bounce);
    expect(PROP_MATERIALS.pillow.bounce).toBeLessThan(.03);
    expect(PROP_MATERIALS.pillow.drag).toBeGreaterThan(PROP_MATERIALS.mug.drag);
  });

  it('actually rebounds far less for a pillow than a mug at the same wall', () => {
    const wall = { x0: -.02, x1: .02, y0: 0, y1: 3, z0: -2, z1: 2 };
    const speeds = ['mug', 'pillow'].map(kind => {
      const body = new HouseholdProp(kind as 'mug' | 'pillow', new Vector3(-.5, 1, 0), new Vector3(.07, .06, .07), [wall]);
      body.wake(); body.velocity.set(10, 0, 0); body.step(.08); return -body.velocity.x;
    });
    expect(speeds[0]).toBeGreaterThan(1); expect(speeds[1]).toBeGreaterThanOrEqual(0); expect(speeds[1]).toBeLessThan(.3);
  });

  it('never lets a pillow break glass, and requires normal impact energy from a mug', () => {
    const normal = new Vector3(1, 0, 0);
    expect(breaksGlass(PROP_MATERIALS.pillow, new Vector3(-100, 0, 0), normal)).toBe(false);
    expect(breaksGlass(PROP_MATERIALS.mug, new Vector3(-1, 0, 0), normal)).toBe(false);
    expect(breaksGlass(PROP_MATERIALS.mug, new Vector3(-.1, 0, 15), normal)).toBe(false);
    expect(breaksGlass(PROP_MATERIALS.mug, new Vector3(-8, 0, 0), normal)).toBe(true);
  });

  it.each(['mug', 'pillow'] as const)('connects the %s material to the real window state', kind => {
    const windows = new ApartmentWindows(), body = new HouseholdProp(kind, new Vector3(-4.8, 1.6, 2.7), new Vector3(.07, .06, .07), [], householdGlass(windows));
    body.wake(); body.velocity.set(-9, 0, 0); body.step(.1);
    expect(windows.panes.filter(p => p.broken)).toHaveLength(kind === 'mug' ? 1 : 0);
    if (kind === 'mug') expect(body.position.x).toBeLessThan(-HALF_WIDTH);
    else { expect(body.position.x).toBeGreaterThan(-HALF_WIDTH); expect(Math.abs(body.velocity.x)).toBeLessThan(1); }
  });

  it('passes the struck surface point and original incoming velocity to the glass adapter', () => {
    const windows = new ApartmentWindows(), spy = vi.spyOn(windows, 'impact');
    const body = new HouseholdProp('mug', new Vector3(-4.8, 1.6, 2.7), new Vector3(.07, .06, .07), [], householdGlass(windows));
    body.wake(); body.velocity.set(-9, 0, 0); body.step(.1);
    const call = spy.mock.calls.find(c => c[0].windowId)! as unknown as [Solid, string, Vector3, Vector3];
    expect(call[2].x).toBeLessThan(-8); expect(call[3].x).toBeCloseTo(-HALF_WIDTH + .016, 4);
    expect(Math.abs(call[3].z - 2.7)).toBeLessThan(.08);
  });

  it.each([-4.35, -4.45, -4.5, -4.55, -4.65])('shatters glass when a spinning mug first touches it through rotation (launch x=%s)', x => {
    const windows = new ApartmentWindows(), spy = vi.spyOn(windows, 'impact');
    const body = new HouseholdProp('mug', new Vector3(x, 1.65, -4), new Vector3(.07025, .054, .0525), [], householdGlass(windows));
    body.takeByPlayer(); body.throw(new Vector3(-1, 0, 0));
    for (let i = 0; i < 15; i++) body.step(1 / 60);
    expect(windows.panes.filter(p => p.broken)).toHaveLength(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][2].x).toBeLessThan(-7);
    expect(body.position.x).toBeLessThan(-HALF_WIDTH);
  });
});

describe('household rigid contacts', () => {
  it.each([2, 4, 8])('settles at a new heading after a sleeping book is knocked and spun (%s rad/s)', spin => {
    const body = prop('book'); body.takeByPlayer(); body.drop(); advance(body);
    expect(body.sleeping).toBe(true);
    const oldPose = body.rotation.clone();
    body.wake(); body.velocity.set(1.4, .3, 0); body.angularVelocity.set(0, spin, 0);
    advance(body);
    expect(body.sleeping).toBe(true);
    expect(body.rotation.angleTo(oldPose)).toBeGreaterThan(.05);
    expect(body.position.y - body.extents.y).toBeCloseTo(0, 3);
  });

  it.each(['mug', 'book', 'pillow'] as const)('%s starts unmoved, drops without impulse, then sleeps on its actual support face', kind => {
    const body = prop(kind), original = body.position.clone(); advance(body, 2); expect(body.position.equals(original)).toBe(true);
    body.takeByPlayer(); body.drop(); expect(body.velocity.length()).toBe(0); expect(body.angularVelocity.length()).toBe(0);
    advance(body, 12);
    expect(body.sleeping).toBe(true); expect(body.position.y - body.extents.y).toBeCloseTo(0, 3);
    expect(body.velocity.length()).toBe(0);
    expect([body.half.x, body.half.y, body.half.z].some(h => Math.abs(body.extents.y - h) < .001)).toBe(true);
  });

  it('does not tunnel through thin walls at high speed or across a long frame', () => {
    const wall = { x0: -.02, x1: .02, y0: 0, y1: 3, z0: -2, z1: 2 };
    const body = prop('book', [wall]); body.position.set(-.7, 1, 0); body.wake(); body.velocity.set(45, 0, 0); body.step(.6);
    expect(body.position.x + body.extents.x).toBeLessThan(-.019); expect(body.velocity.x).toBeLessThan(0);
  });

  it('settles on a thin shelf and keeps a tilted book above the floor', () => {
    const shelf = { x0: -1, x1: 1, y0: .78, y1: .82, z0: -1, z1: 1 };
    const body = prop('book', [shelf]); body.rotation.setFromAxisAngle(new Vector3(0, 0, 1), .6); body.wake(); advance(body, 12);
    expect(body.sleeping).toBe(true); expect(body.position.y - body.extents.y).toBeCloseTo(.82, 3);
    expect(body.extents.y).toBeCloseTo(body.half.y, 3);
  });

  it('wakes a struck loose prop and transfers momentum without launching a light object unstably', () => {
    const solids: Solid[] = [], mug = prop('mug', solids);
    const book = new HouseholdProp('book', new Vector3(0, 1.3, 0), new Vector3(.16, .018, .112), solids, undefined, undefined, mug.physics);
    solids.push(mug.collider, book.collider);
    mug.position.set(-.5, .2, 0); book.position.set(0, .2, 0); mug.updateCollider(); book.updateCollider();
    const peers = new Map([[mug.collider, mug], [book.collider, book]]); mug.peers = book.peers = peers;
    const struck = vi.fn(); book.onImpact = struck;
    mug.wake(); mug.velocity.set(7, 0, 0); mug.step(.06);
    expect(struck).toHaveBeenCalled();
    expect(struck.mock.calls[0][0].source).toBe(mug);
    expect(struck.mock.calls[0][0].impulse).toBeGreaterThan(0);
    expect(struck.mock.calls[0][0].velocity.x).toBeGreaterThan(6);
    expect(book.sleeping).toBe(false); expect(book.velocity.x).toBeGreaterThan(1); expect(book.velocity.length()).toBeLessThan(14.1);
    expect(mug.velocity.x).toBeLessThan(7);
  });

  it('rejects wall/furniture occlusion and keeps held props in front of a wall', () => {
    const wall = { x0: -2, x1: 2, y0: 0, y1: 3, z0: -.7, z1: -.65 };
    const body = prop('mug', [wall]); body.position.z = -1.3;
    expect(body.clearLine(new Vector3(0, 1.3, 0), body.position)).toBe(false);
    body.takeByPlayer(); body.placeHeld(new Vector3(0, 1.3, 0), new Vector3(0, 1.3, -1));
    expect(body.position.z - body.extents.z).toBeGreaterThan(wall.z1);
    body.drop(); expect(body.collider.enabled).toBe(true);
  });

  it('does not let a touch halo reach a prop through a thin wall', () => {
    const wall = { x0: -2, x1: 2, y0: 0, y1: 3, z0: -.995, z1: -.99 };
    const body = prop('mug', [wall]); body.position.z = -1.1;
    expect(body.clearLine(new Vector3(0, 1.3, 0), new Vector3(0, 1.3, -.985))).toBe(false);
  });

  it('keeps collision bounds attached to moving props and disables them while held', () => {
    const nav = new ApartmentNavigation(), collider = nav.add(0, 1, 0, .1, .1, .1);
    const body = new HouseholdProp('mug', new Vector3(0, 1, 0), new Vector3(.07, .055, .053), nav.collisionBoxes, undefined, collider);
    body.takeByPlayer(); expect(nav.collisionBoxes[0].enabled).toBe(false);
    body.placeHeld(new Vector3(2, 1.3, 0), new Vector3(2, 1.3, -.55)); body.drop(); advance(body);
    expect(collider.x0).toBeCloseTo(body.position.x - body.extents.x);
    expect(collider.y0).toBeCloseTo(0, 3); expect(collider.blocksPlayer).toBe(false);
  });
});

function makeStudio() {
  const context = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
  const studio = new Studio(new Group());
  const material = studio.material(new MeshStandardMaterial());
  for (const name of ['sofa', 'armchair', 'monstera', 'leafy-plant', 'range', 'kitchen-sink', 'fern', 'table', 'chair', 'plate', 'bed', 'bedside', 'task-light', 'cactus', 'basin', 'toilet', 'tub', 'washer', 'towels']) {
    const model = new Group(); model.add(new Mesh(studio.geometry(new BoxGeometry()), material)); studio.register(name, model);
  }
  const finishes = new Proxy({}, { get: () => material }) as Finishes;
  listeningRoom(studio, finishes); kitchen(studio, finishes); privateRooms(studio, finishes); textiles(studio); studio.flush();
  return studio;
}
afterEach(() => vi.unstubAllGlobals());

describe('actual apartment prop registration', () => {
  it('skips idle support sweeps and shadow uploads but wakes a stack when its support is removed', () => {
    const studio = makeStudio(), updates: ((dt: number) => void)[] = [];
    const ctx = { player: null, onUpdate(fn: typeof updates[number]) { updates.push(fn); }, onActivate() {} } as unknown as WorldContext;
    const { props } = mountHouseholdProps(ctx, studio, new ApartmentWindows());
    const shadow = studio.root.getObjectByName('Moving prop contact shadows') as import('three/webgpu').InstancedMesh;
    // Resolve minor authored hull intersections before measuring steady-state idle.
    for (let i = 0; i < 240; i++) updates.forEach(update => update(1 / 60));
    const version = shadow.instanceMatrix.version, sweep = vi.spyOn(contacts, 'sweepProp');
    for (let i = 0; i < 90; i++) updates.forEach(update => update(1 / 60));
    expect(sweep).not.toHaveBeenCalled(); expect(shadow.instanceMatrix.version).toBe(version);
    const upper = props.find(p => p.body.kind === 'book' && props.some(q => q.body.collider === p.body.support))!;
    const lower = props.find(p => p.body.collider === upper.body.support)!;
    lower.body.takeByPlayer();
    updates.forEach(update => update(.16)); updates.forEach(update => update(.16));
    expect(upper.body.sleeping).toBe(false); expect(sweep).toHaveBeenCalled();
    expect(shadow.instanceMatrix.version).toBeGreaterThan(version);
    sweep.mockRestore(); studio.dispose();
  });

  it('resets held, moved and lost bodies, stack supports and rendered instances without rebuilding batches', () => {
    const studio = makeStudio();
    const ctx = { player: null, onUpdate() {}, onActivate() {} } as unknown as WorldContext;
    const mounted = mountHouseholdProps(ctx, studio, new ApartmentWindows());
    const initial = mounted.props.map(p => ({ position: p.body.position.clone(), rotation: p.body.rotation.clone(), collider: p.body.collider,
      support: p.body.support, matrices: p.parts.map(part => { const m = new Matrix4(); part.batch.getMatrixAt(part.index, m); return m; }) }));
    const batches = new Set(mounted.props.flatMap(p => p.parts.map(part => part.batch))), count = studio.root.children.length;
    for (const [i, { body }] of mounted.props.entries()) {
      body.takeByPlayer(); body.position.set(i / 100, 1.3, 2);
      if (i % 2) body.throw(new Vector3(1, 0, 0)); else body.lost = true;
      body.updateCollider();
    }
    mounted.reset();
    expect(studio.root.children).toHaveLength(count);
    mounted.props.forEach((p, i) => {
      expect(p.body.position.equals(initial[i].position)).toBe(true);
      expect(p.body.rotation.equals(initial[i].rotation)).toBe(true);
      expect(p.body.collider).toBe(initial[i].collider); expect(p.body.collider.enabled).toBe(true);
      expect(p.body.support).toBe(initial[i].support);
      expect(p.body).toMatchObject({ carrier: null, moved: false, lost: false, consumed: false, sleeping: true, pickupDelay: 0 });
      expect(p.body.velocity.length() + p.body.angularVelocity.length()).toBe(0);
      p.parts.forEach((part, index) => {
        expect(batches.has(part.batch)).toBe(true);
        const m = new Matrix4(); part.batch.getMatrixAt(part.index, m); expect(m.equals(initial[i].matrices[index])).toBe(true);
      });
    });
    studio.dispose();
  });
  it('keeps complete cups, individual books and replacement pillow meshes at their designed poses', () => {
    const studio = makeStudio(), objects: { root: Group; bounds: Vector3; quaternion: Quaternion }[] = [];
    studio.root.traverse(o => { if (o instanceof Group && o.userData.apartmentPickup) objects.push({ root: o, bounds: o.getWorldPosition(new Vector3()), quaternion: o.getWorldQuaternion(new Quaternion()) }); });
    const props = registerProps(studio), counts: Record<string, number> = {};
    for (const { body } of props) counts[body.kind] = (counts[body.kind] ?? 0) + 1;
    expect(counts).toMatchObject({ mug: 2, plate: 2, book: 27, record: 32, pillow: 2, vase: 7, pot: 3, bowl: 4, fruit: 3, bottle: 3, pencil: 1 });
    for (const before of objects) {
      expect(before.root.getWorldPosition(new Vector3()).distanceTo(before.bounds)).toBeLessThan(1e-6);
      expect(before.root.getWorldQuaternion(new Quaternion()).angleTo(before.quaternion)).toBeLessThan(1e-6);
    }
    const pillows = props.filter(p => p.body.kind === 'pillow');
    expect(pillows.map(p => p.root.name)).toEqual(['Oatmeal linen throw cushion', 'Sage linen throw cushion']);
    expect(pillows[0].body.half.z).toBeLessThan(.09);
    const fruit = props.find(p => p.body.kind === 'fruit')!.body;
    const eye = fruit.position.clone().setY(1.65), ray = new Ray(eye, new Vector3(0, -1, 0));
    const distance = fruit.hitDistance(ray, 0)!;
    expect(distance).toBeGreaterThan(0);
    expect(fruit.clearLine(eye, ray.at(distance, new Vector3()))).toBe(true);
    const cup = props.find(p => p.body.kind === 'mug')!;
    expect(cup.root.children[0].children).toHaveLength(3);
    instanceProps(studio, props);
    expect(cup.parts).toHaveLength(3);
    for (const pillow of pillows) expect(pillow.parts).toHaveLength(1);
    expect(new Set(props.flatMap(p => p.parts.map(part => part.batch))).size).toBeLessThan(35);
    for (const [i, p] of [cup, props.find(p => p.body.kind === 'book')!, ...pillows].entries()) {
      p.body.takeByPlayer(); p.body.placeHeld(new Vector3(i * .6, 1.32, 2), new Vector3(i * .6, 1.32, 1.5)); p.body.drop(); advance(p.body, 12);
      expect(p.body.sleeping).toBe(true); expect(p.body.position.y - p.body.extents.y).toBeCloseTo(0, 3);
    }
    studio.dispose();
  });

  it('closes every bowl underside and lets the food bowl leave its station without a ghost blocker', () => {
    const studio = makeStudio(), props = registerProps(studio);
    for (const { body } of props.filter(p => p.body.kind === 'bowl')) {
      // Ray through the centre from below must hit real outward-facing geometry.
      const ray = new Ray(body.position.clone().add(new Vector3(0, -.3, 0)), new Vector3(0, 1, 0));
      expect(body.surfaceHit!(ray)).toBeGreaterThan(.1);
      expect(body.surfaceHit!(ray)).toBeLessThan(.3);
    }
    const food = props.find(p => p.root.name === 'Food bowl')!.body;
    const underFood = () => studio.nav.collisionBoxes.filter(b => b.enabled !== false && b.y0 < .1 && b.y1 > .04 &&
      b.x0 < FOOD_BOWL.x && b.x1 > FOOD_BOWL.x && b.z0 < FOOD_BOWL.z && b.z1 > FOOD_BOWL.z);
    expect(underFood()).toEqual([food.collider]);
    expect(food.collider.blocksPlayer).toBe(false);
    food.takeByPlayer(); expect(food.carrier).toBe('player');
    expect(underFood()).toHaveLength(0);
    food.position.set(0, 1, 2); food.throw(new Vector3(0, 0, 1)); advance(food, 12);
    expect(food.position.z).toBeGreaterThan(2);
    expect(food.sleeping).toBe(true);
    expect(food.collider.enabled).toBe(true);
    expect(underFood()).toHaveLength(0);
    studio.dispose();
  });
});
