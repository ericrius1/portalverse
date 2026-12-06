import './physicsTestSetup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { WorldContext } from '@portalverse/core/types';
import { Studio } from './studio';
import { mountFridge } from './fridge';
import { mountSink, SINK_BASIN_Y, SINK_OUTLET } from './sink';
import { ApartmentNavigation, WATER_BOWL, FOOD_BOWL, BOWL_RADIUS } from './navigation';
import { HouseholdProp } from './propPhysics';
import { FetchBall } from './ballPhysics';
import { WaterBowlState, mountWaterBowl } from './waterBowl';
import { ApartmentWindows } from './windows';
import { registerProps, instanceProps } from './props';
import { ShibaBehavior } from './shibaBehavior';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const events = new EventTarget();
  class Element extends EventTarget {
    style = {}; dataset = {}; hidden = false; textContent = ''; removed = false;
    remove() { this.removed = true; }
    getContext() { return { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }; }
  }
  vi.stubGlobal('window', Object.assign(events, { performance }));
  vi.stubGlobal('document', { createElement: () => new Element(), body: { append() {} }, getElementById: () => ({ append() {} }) });
  const s = new Studio(new THREE.Group()), updates: ((dt: number, time: number) => void)[] = [], disposals: (() => void)[] = [], activations: (() => void | (() => void))[] = [];
  const interactions: Array<() => boolean> = [];
  const camera = new THREE.PerspectiveCamera(65, 4 / 3, .1, 100);
  const ctx = { player: { camera, position: new THREE.Vector3(), inputEnabled: true },
    onUpdate: (fn: typeof updates[number]) => updates.push(fn), onActivate: (fn: typeof activations[number]) => activations.push(fn),
    onInteract: (fn: () => boolean) => interactions.push(fn),
    onDispose: (fn: () => void) => disposals.push(fn) } as unknown as WorldContext;
  const tick = (frames = 1) => { for (let i = 0; i < frames; i++) for (const update of updates) update(1 / 60, i / 60); };
  const dispose = () => { disposals.forEach(fn => fn()); s.dispose(); };
  return { s, ctx, events, camera, updates, activations, interactions, tick, dispose };
}

describe('refrigerator surface targeting', () => {
  it('resets the same door, collider and lamp to the closed state without an animation delay', () => {
    const f = fixture(), fridge = mountFridge(f.ctx, f.s), root = f.s.root.getObjectByName('Opening refrigerator')!;
    const leaf = root.getObjectByName('Refrigerator door')!, count = f.s.nav.collisionBoxes.length;
    fridge.interaction.activate(); f.tick(100); expect(fridge.open).toBe(true);
    fridge.reset();
    expect(fridge.open).toBe(false); expect(leaf.rotation.y).toBe(0);
    expect(root.userData.fridge).toEqual({ opened: false, angle: 0 }); expect(f.s.nav.collisionBoxes).toHaveLength(count);
    const lamp = root.children.find(o => o instanceof THREE.PointLight) as THREE.PointLight; expect(lamp.intensity).toBe(0);
    const bounds = new THREE.Box3().setFromObject(leaf);
    expect(f.s.nav.collisionBoxes.at(-1)!.x1).toBeCloseTo(bounds.max.x);
    expect(f.s.nav.collisionBoxes.at(-1)!.x1 - f.s.nav.collisionBoxes.at(-1)!.x0).toBeLessThan(.2);
    fridge.interaction.activate(); f.tick(100); expect(fridge.open).toBe(true); f.dispose();
  });
  it.each(['opening', 'closing'] as const)('keeps the player clear of the %s door and able to back away', motion => {
    const f = fixture(), fridge = mountFridge(f.ctx, f.s);
    // The adjacent counter must still block movement; never resolve into it.
    f.s.nav.add(4.8, .5, 1.33, .78, 1, .72);
    if (motion === 'closing') { fridge.interaction.activate(); f.tick(100); }
    let feet: [number, number, number] = motion === 'opening' ? [3.9, 0, 2.04] : [3.98, 0, 2.3];
    const clear = () => f.s.nav.collisionBoxes.every(b => b.enabled === false || b.blocksPlayer === false ||
      b.y0 >= 1.8 || feet[0] <= b.x0 - .35 || feet[0] >= b.x1 + .35 || feet[2] <= b.z0 - .35 || feet[2] >= b.z1 + .35);
    expect(clear()).toBe(true);
    const initial = [...feet];
    fridge.interaction.activate();
    for (let frame = 0; frame < 100; frame++) {
      f.tick();
      const [x, z] = f.s.nav.move(feet, feet, .35, 1.8);
      feet = [x, 0, z];
      expect(clear()).toBe(true);
    }
    expect(Math.hypot(feet[0] - initial[0], feet[2] - initial[2])).toBeGreaterThan(.001);
    const startX = feet[0];
    for (let frame = 0; frame < 30; frame++) {
      const [x, z] = f.s.nav.move(feet, [feet[0] - .04, 0, feet[2]], .35, 1.8);
      feet = [x, 0, z]; expect(clear()).toBe(true);
    }
    expect(feet[0]).toBeLessThan(startX - 1);
    f.dispose();
  });

  it('closes from both visible sides of the transformed open leaf, and retains hinge collision and E', () => {
    const f = fixture(), fridge = mountFridge(f.ctx, f.s);
    f.ctx.player!.position.set(3.1, 0, 2.04);
    f.camera.position.set(3.1, 1.2, 2.04); f.camera.lookAt(4.35, 1.2, 2.04); f.camera.updateMatrixWorld();
    const detach = f.activations[0]() as () => void;
    expect(f.interactions[0]()).toBe(true);
    f.tick(100); expect(fridge.open).toBe(true);
    const door = f.s.root.getObjectByName('Refrigerator door')!, center = door.localToWorld(new THREE.Vector3(.35, .975, 0));
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(door.getWorldQuaternion(new THREE.Quaternion()));
    for (const side of [-1, 1]) {
      const origin = center.clone().addScaledVector(normal, side * .6), ray = new THREE.Ray(origin, normal.clone().multiplyScalar(-side));
      expect(fridge.interaction.hit(ray)).toBeGreaterThan(.4);
      expect(fridge.interaction.hit(ray)).toBeLessThan(.7);
    }
    expect(center.x).toBeLessThan(4.29);
    const collision = f.s.nav.collisionBoxes.at(-1)!;
    expect(collision.x0).toBeLessThan(3.9);
    fridge.interaction.activate(); f.tick(100);
    expect(fridge.open).toBe(false); expect(collision.x0).toBeGreaterThan(4.2);
    Object.assign(f.ctx.player!, { flying: true });
    expect(f.interactions[0]()).toBe(false);
    detach(); f.tick(100);
    expect(fridge.open).toBe(false); f.dispose();
  });

  it('rejects a distant or occluded door and misses empty space beside the swung leaf', () => {
    const f = fixture(), fridge = mountFridge(f.ctx, f.s);
    fridge.interaction.activate(); f.tick(100);
    const door = f.s.root.getObjectByName('Refrigerator door')!, center = door.localToWorld(new THREE.Vector3(.35, .975, 0));
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(door.getWorldQuaternion(new THREE.Quaternion()));
    const ray = new THREE.Ray(center.clone().addScaledVector(normal, 3), normal.clone().negate());
    expect(fridge.interaction.hit(ray)).toBeUndefined();
    ray.origin.copy(center).addScaledVector(normal, .6);
    expect(fridge.interaction.hit(ray)).toBeDefined();
    const obstacle = center.clone().addScaledVector(normal, .3);
    const wall = f.s.nav.add(obstacle.x, obstacle.y, obstacle.z, .15, 2, .15);
    expect(fridge.interaction.hit(ray)).toBeUndefined(); wall.enabled = false;
    ray.origin.copy(door.localToWorld(new THREE.Vector3(1, 1, .6)));
    expect(fridge.interaction.hit(ray)).toBeUndefined(); f.dispose();
  });
});

describe('running sink', () => {
  it('fits the real outlet/basin, toggles through an occluded surface target, and stops/disposes cleanly', async () => {
    const f = fixture(), bytes = await readFile(new URL('./assets/interior/kitchen-sink.glb', import.meta.url));
    const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    f.s.register('sink', model.scene);
    const sink = f.s.model('sink', 4.78, 0, -1.065, [.75, 1.1, .69], -Math.PI / 2);
    const running = mountSink(f.ctx, f.s, sink, f.s.nav.collisionBoxes.at(-1)!);
    const ray = new THREE.Raycaster(SINK_OUTLET.clone().setY(1.005), new THREE.Vector3(0, -1, 0));
    const basin = ray.intersectObject(sink, true)[0].point;
    expect(SINK_BASIN_Y - basin.y).toBeGreaterThan(0); expect(SINK_BASIN_Y - basin.y).toBeLessThan(.005);
    ray.ray.origin.set(3.5, 1.3, -1.065); ray.ray.direction.copy(SINK_OUTLET).sub(ray.ray.origin).normalize();
    expect(running.interaction.hit(ray.ray)).toBeDefined();
    const wall = f.s.nav.add(4, 1, -1.065, .05, 2, 1);
    expect(running.interaction.hit(ray.ray)).toBeUndefined(); wall.enabled = false;
    expect(running.interaction.hint?.()).toContain('Turn tap on');
    running.interaction.activate(); expect(running.running).toBe(true); expect(running.water.visible).toBe(true);
    expect(running.interaction.hint?.()).toContain('Turn tap off');
    f.tick(10); const scale = running.water.children[1].scale.x;
    running.interaction.activate(); f.tick(20); expect(running.water.children[1].scale.x).toBe(scale);
    running.interaction.activate(); (f.activations[0]() as () => void)(); expect(running.running).toBe(false);
    const geometryDisposed = vi.fn(), materialDisposed = vi.fn();
    (running.water.children[0] as THREE.Mesh).geometry.addEventListener('dispose', geometryDisposed);
    ((running.water.children[0] as THREE.Mesh).material as THREE.Material).addEventListener('dispose', materialDisposed);
    f.dispose(); running.interaction.activate(); f.tick();
    expect(running.running).toBe(false); expect(running.water.parent).toBeNull();
    expect(geometryDisposed).toHaveBeenCalledOnce(); expect(materialDisposed).toHaveBeenCalledOnce();
  });
});

function bowlFixture() {
  const f = fixture();
  const bowl = f.s.pickup('bowl', () => f.s.cyl(WATER_BOWL.x, .065, WATER_BOWL.z, .246, .09, .246, '#708271'));
  bowl.name = 'Water bowl'; bowl.userData.waterBowl = true;
  f.s.nav.add(FOOD_BOWL.x, .065, FOOD_BOWL.z, .246, .13, .246).blocksPlayer = false;
  const props = registerProps(f.s); instanceProps(f.s, props);
  const water = mountWaterBowl(f.ctx, f.s, props);
  return { ...f, props, water, body: props[0].body };
}

describe('portable water bowl', () => {
  it('refills the same bowl and restores the unclipped puddle mesh for subsequent visits', () => {
    const f = bowlFixture(), position = f.body.position.clone(), rotation = f.body.rotation.clone();
    const geometry = f.water.puddle.geometry, material = f.water.puddle.material;
    const original = Array.from(geometry.getAttribute('position').array);
    f.body.position.set(2, .065, 2); f.body.updateCollider();
    f.s.nav.add(1.7, 1, 2, .1, 2, 2); f.water.state.spill(); f.water.update();
    expect(Array.from(geometry.getAttribute('position').array)).not.toEqual(original);
    f.body.reset(position, rotation); f.water.reset();
    expect(f.water.puddle.visible).toBe(false); expect(f.water.surface.visible).toBe(true);
    expect(f.water.state.drinkingPosition()).not.toBeNull();
    expect(f.water.puddle.geometry).toBe(geometry); expect(f.water.puddle.material).toBe(material);
    expect(Array.from(geometry.getAttribute('position').array)).toEqual(original);
    f.body.position.set(0, .065, 1); f.water.state.spill(); f.water.update();
    expect(f.water.puddle.visible).toBe(true); expect(f.water.puddle.position.z).toBe(1);
    f.dispose();
  });
  it.each(['ball', 'bone', 'steak'] as const)('receives a real %s sweep, moves, empties and leaves one fixed floor puddle', kind => {
    const f = bowlFixture(), original = f.body.position.clone(), windows = new ApartmentWindows();
    const toy = new FetchBall(f.s.nav.collisionBoxes, kind, windows, f.body.physics);
    toy.position.copy(original).add(new THREE.Vector3(.7, .03, 0)); toy.velocity.set(-7, 0, 0);
    for (let i = 0; i < 15; i++) { toy.step(1 / 120); f.water.update(); }
    expect(f.body.position.distanceTo(original)).toBeGreaterThan(.02);
    expect(f.water.state.hasWater).toBe(false); expect(f.water.surface.visible).toBe(false); expect(f.water.puddle.visible).toBe(true);
    expect(f.water.puddle.position.x).toBeCloseTo(original.x); expect(f.water.puddle.position.z).toBeCloseTo(original.z);
    expect(f.water.puddle.position.y).toBeGreaterThan(.0175);
    const spilled = f.water.puddle.position.clone();
    for (let i = 0; i < 30; i++) { f.body.step(1 / 60); f.water.update(); }
    expect(f.water.puddle.position.equals(spilled)).toBe(true);
    expect(WATER_BOWL).toEqual({ x: -.76, z: -.45 }); f.dispose();
  });

  it('uses household impacts, spills when thrown/tipped, and keeps water attached while upright and carried', () => {
    const f = bowlFixture(), mug = new HouseholdProp('mug', f.body.position.clone().add(new THREE.Vector3(.6, .02, 0)), new THREE.Vector3(.05, .05, .05), f.s.nav.collisionBoxes, undefined, undefined, f.body.physics);
    mug.peers = new Map([[f.body.collider, f.body]]); mug.wake(); mug.velocity.set(-7, 0, 0); mug.step(.1); f.water.update();
    expect(f.body.sleeping).toBe(false); expect(f.body.velocity.x).toBeLessThan(-1); expect(f.water.state.hasWater).toBe(false); f.dispose();
    const carried = bowlFixture(); carried.body.takeByPlayer(); carried.body.position.set(2, 1.3, 1); carried.water.update();
    expect(carried.water.state.hasWater).toBe(true); expect(carried.water.state.drinkingPosition()).toBeNull();
    expect(carried.water.surface.parent).toBe(carried.props[0].root);
    carried.body.throw(new THREE.Vector3(1, 0, 0)); carried.water.update();
    expect(carried.water.state.hasWater).toBe(false); expect(carried.water.puddle.position.x).toBe(2); carried.dispose();
    const tipped = bowlFixture(); tipped.body.rotation.setFromAxisAngle(new THREE.Vector3(1, 0, 0), .6); tipped.water.update();
    expect(tipped.water.state.hasWater).toBe(false); tipped.dispose();
  });

  it('keeps live dog/toy collisions while the player passes, clips puddles at walls, and resets on a new mount', () => {
    const f = bowlFixture(), x = WATER_BOWL.x, z = WATER_BOWL.z;
    expect(f.s.nav.move([x + .7, 0, z], [x - .7, 0, z], .35, 1.8)[0]).toBeCloseTo(x - .7);
    expect(f.s.nav.moveDog([x + .7, 0, z], [x - .7, 0, z], .25, .65)[0]).toBeGreaterThan(x + .36);
    f.body.position.set(2, .065, 2); f.body.updateCollider(); f.s.nav.changed();
    expect(f.s.nav.moveDog([x + .7, 0, z + .1], [x - .7, 0, z + .1], .25, .65)[0]).toBeCloseTo(x - .7);
    expect(f.s.nav.moveDog([2.7, 0, 2], [1.3, 0, 2], .25, .65)[0]).toBeGreaterThan(2.36);
    f.s.nav.add(1.7, 1, 2, .1, 2, 2); f.water.state.spill(); f.water.update();
    const vertices = f.water.puddle.geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) expect(vertices.getX(i) + 2).toBeGreaterThan(1.75);
    f.dispose();
    const next = bowlFixture(); expect(next.water.state.hasWater).toBe(true); expect(next.body.position.x).toBe(WATER_BOWL.x); next.dispose();
  });


});

describe('drinking from a live bowl', () => {
  function dogFixture() {
    const nav = new ApartmentNavigation(), collider = nav.add(0, .065, 0, .246, .09, .246);
    const body = new HouseholdProp('bowl', new THREE.Vector3(0, .065, 0), new THREE.Vector3(BOWL_RADIUS, .045, BOWL_RADIUS), nav.collisionBoxes, undefined, collider);
    const water = new WaterBowlState(body), toy = new FetchBall(nav.collisionBoxes), dog = new ShibaBehavior(nav, toy, water);
    dog.position.set(.6, 0, .4); const visitor = { position: new THREE.Vector3(1.5, 0, 1), forward: new THREE.Vector3(0, 0, -1) };
    const waitForDrink = () => { for (let i = 0; i < 2400; i++) { dog.update(1 / 60, visitor); if (dog.mode === 'drink') return true; } return false; };
    return { nav, body, water, dog, visitor, waitForDrink };
  }

  it('drinks at the current reachable location and immediately abandons empty or held water', () => {
    const f = dogFixture(); f.body.position.set(2, .065, -1); f.body.updateCollider(); f.nav.changed();
    expect(f.waitForDrink()).toBe(true); expect(Math.hypot(f.dog.position.x - 2, f.dog.position.z + 1)).toBeCloseTo(.39, 2);
    f.body.takeByPlayer(); f.dog.update(1 / 60, f.visitor); expect(f.dog.mode).toBe('companion');
    f.body.carrier = null; f.body.updateCollider(); f.nav.changed(); expect(f.waitForDrink()).toBe(true);
    f.water.spill(); f.dog.update(1 / 60, f.visitor); expect(f.dog.mode).toBe('companion'); expect(f.waitForDrink()).toBe(false);
  });

  it('never drinks from high, tilted, moving, or enclosed water, and moves clear of an incoming bowl', () => {
    const f = dogFixture();
    f.body.position.y = .6; expect(f.water.drinkingPosition()).toBeNull(); f.body.position.y = .065;
    f.body.rotation.setFromAxisAngle(new THREE.Vector3(1, 0, 0), .3); expect(f.water.drinkingPosition()).toBeNull(); f.body.rotation.identity();
    f.body.velocity.x = .5; expect(f.water.drinkingPosition()).toBeNull(); f.body.velocity.x = 0;
    for (const [x, z, w, d] of [[-.25, 0, .06, .6], [.25, 0, .06, .6], [0, -.25, .6, .06], [0, .25, .6, .06]]) f.nav.add(x, .5, z, w, 1, d);
    expect(f.waitForDrink()).toBe(false);
    const g = dogFixture(); g.body.position.copy(g.dog.position).setY(.065); g.body.updateCollider(); g.water.spill();
    g.dog.update(1 / 60, g.visitor);
    expect(g.nav.canStandDog(g.dog.position.x, g.dog.position.z)).toBe(true);
  });
});
