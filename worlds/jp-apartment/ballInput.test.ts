import './physicsTestSetup';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { disposeObject, groundModel } from '@portalverse/core/rooms/kit';
import { BallInput } from './ballInput';
import { HouseholdProp } from './propPhysics';
import { BALL_RADIUS, FetchBall } from './ballPhysics';
import { ApartmentPhysics } from './physics';
import type { Solid } from './navigation';
import { surfaceInteraction, type ApartmentInteraction } from './interactions';
import { BURNERS, STOVE_TOP } from './cooking';

afterEach(() => vi.unstubAllGlobals());

function setup(extraKinds: ('bone' | 'steak')[] = [], withProp = false, interactions: ApartmentInteraction[] = []) {
  class Element extends EventTarget {
    constructor(readonly id = '') { super(); }
    closest(selector: string) { return selector === `#${this.id}` ? this : null; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  }
  const canvas = new Element(), look = new Element('mobile-look-zone'), stick = new Element('mobile-stick-zone'), hud = new Element('controls');
  const events = new EventTarget(), document = { pointerLockElement: null as Element | null };
  vi.stubGlobal('window', Object.assign(events, { performance })); vi.stubGlobal('document', document); vi.stubGlobal('HTMLElement', Element);
  const solids: Solid[] = [];
  const ball = new FetchBall(solids), camera = new PerspectiveCamera(65, 4 / 3, 0.1, 100);
  camera.position.set(0, 1.5, 0); camera.lookAt(0, BALL_RADIUS, -1.3); camera.updateMatrixWorld();
  ball.position.set(0.55, BALL_RADIUS, -1.3);
  const player = { camera, position: new Vector3(), inputEnabled: true };
  const extras = extraKinds.map(kind => { const toy = new FetchBall(solids, kind); toy.position.set(-.55, toy.radius, -1.3); return toy; });
  const mug = new HouseholdProp('mug', new Vector3(-.55, .06, -1.3), new Vector3(.07, .06, .055), solids);
  const input = new BallInput([ball, ...extras, ...(withProp ? [mug] : [])], canvas as unknown as HTMLCanvasElement, () => player, interactions);
  const detach = input.attach();
  const projected = ball.position.clone().project(camera), x = (projected.x + 1) * 400, y = (1 - projected.y) * 300;
  function pointer(type: string, options: Record<string, unknown> = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y });
    Object.defineProperty(event, 'target', { value: options.target ?? canvas });
    for (const [key, value] of Object.entries(options)) if (key !== 'target') Object.assign(event, { [key]: value });
    events.dispatchEvent(event);
    return event;
  }
  const tap = (options: Record<string, unknown> = {}) => { pointer('pointerdown', options); pointer('pointerup', options); };
  return { ball, extras, mug, solids, camera, player, input, document, canvas, look, stick, hud, pointer, tap, detach, x, y };
}

describe('fixture and inventory arbitration', () => {
  it.each(['mouse', 'touch'])('picks the real steak surface above the range before toggling the stove (%s)', async pointerType => {
    const load = async (path: string) => {
      const bytes = await readFile(new URL(path, import.meta.url));
      return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
    };
    const range = groundModel(await load('./assets/interior/range.glb'));
    const size = new Box3().setFromObject(range).getSize(new Vector3());
    range.scale.set(.68 / size.x, .923 / size.y, .67 / size.z); range.rotation.y = -Math.PI / 2; range.position.set(4.71, 0, -1.78);
    const steakModel = await load('./assets/toys/steak.glb');
    const bounds = new Box3().setFromObject(steakModel);
    steakModel.scale.multiplyScalar(.29 / Math.max(...bounds.getSize(size).toArray()));
    bounds.setFromObject(steakModel); steakModel.position.sub(bounds.getCenter(new Vector3()));
    const mesh = new Group(); mesh.add(steakModel);
    const t = setup(['steak']); t.detach(); const steak = t.extras[0];
    bounds.getSize(steak.visualHalf).multiplyScalar(.5);
    const burner = BURNERS[0]; steak.position.set(burner.x, STOVE_TOP + steak.visualHalf.y, burner.z);
    mesh.position.copy(steak.position); mesh.updateMatrixWorld(true);
    const raycaster = new Raycaster();
    steak.surfaceHit = ray => { raycaster.ray.copy(ray); return raycaster.intersectObject(mesh, true)[0]?.distance; };
    const counter = { x0: 4.375, x1: 5.045, y0: 0, y1: STOVE_TOP, z0: -2.12, z1: -1.44 };
    t.solids.push(counter);
    const activate = vi.fn(), stove = surfaceInteraction(range, t.solids, [counter], activate);
    stove.hint = () => 'Turn stove on: click / tap';
    const input = new BallInput([steak], t.canvas as unknown as HTMLCanvasElement, () => t.player, [stove]);
    const detach = input.attach();
    for (const chase of [false, true]) {
      t.player.position.set(3.5, 0, -1.94); t.camera.position.set(chase ? 2.5 : 3.5, chase ? 2.1 : 1.65, -1.94);
      t.camera.lookAt(steak.position); t.camera.updateMatrixWorld();
      expect(input.aimed()).toBe(steak); expect(input.interactionHint(steak)).toBeUndefined();
      t.tap({ pointerType, clientX: 400, clientY: 300 }); expect(steak.carrier).toBe('player'); expect(activate).not.toHaveBeenCalled();
      steak.carrier = null; steak.pickupDelay = 0;
    }
    // The remaining range surface still toggles normally.
    t.camera.lookAt(BURNERS[1].x, STOVE_TOP, BURNERS[1].z); t.camera.updateMatrixWorld();
    t.tap({ pointerType, clientX: 400, clientY: 300 }); expect(activate).toHaveBeenCalledOnce();
    detach(); disposeObject(range); disposeObject(mesh);
  });

  it('blocks fridge contents behind the open door, including a door moving between press and release', () => {
    const t = setup(['steak']), steak = t.extras[0];
    const leaf = { x0: 3.66, x1: 4.35, y0: .05, y1: 1.89, z0: 1.43, z1: 1.73, enabled: true };
    t.solids.push(leaf); steak.position.set(4.69, .93, 2.04);
    t.player.position.set(3.95, 0, 1.1); t.camera.position.set(2.8, 2, 2.2); t.camera.lookAt(steak.position); t.camera.updateMatrixWorld();
    expect(steak.clearLine(t.camera.position, steak.position)).toBe(true);
    t.tap({ clientX: 400, clientY: 300 }); expect(steak.carrier).toBeNull();
    leaf.enabled = false; t.pointer('pointerdown', { clientX: 400, clientY: 300 });
    leaf.enabled = true; t.pointer('pointerup', { clientX: 400, clientY: 300 }); expect(steak.carrier).toBeNull();
    t.player.position.set(3.95, 0, 2.2); t.tap({ clientX: 400, clientY: 300 }); expect(steak.carrier).toBe('player');
  });

  it.each(['ball', 'mug', 'fixture'] as const)('requires player-side visibility for a %s seen by a chase camera', kind => {
    const t = setup([], true);
    const wall = { x0: -2, x1: 2, y0: 0, y1: 2, z0: -.65, z1: -.55 };
    t.solids.push(wall);
    const item = kind === 'mug' ? t.mug : t.ball;
    t.camera.position.set(1, 1.7, -1.1); t.camera.lookAt(item.position); t.camera.updateMatrixWorld();
    if (kind === 'fixture') {
      t.detach();
      const target = new Mesh(new BoxGeometry(.3, .3, .1), new MeshBasicMaterial()); target.position.copy(item.position);
      const activate = vi.fn(), action = surfaceInteraction(target, t.solids, [], activate);
      const input = new BallInput([], t.canvas as unknown as HTMLCanvasElement, () => t.player, [action]);
      const detach = input.attach();
      t.tap({ clientX: 400, clientY: 300 }); expect(activate).not.toHaveBeenCalled();
      t.player.position.z = -1; t.tap({ clientX: 400, clientY: 300 }); expect(activate).toHaveBeenCalledOnce();
      detach(); target.geometry.dispose(); target.material.dispose();
    } else {
      t.tap({ clientX: 400, clientY: 300 }); expect(item.carrier).toBeNull();
      t.player.position.z = -1; t.tap({ clientX: 400, clientY: 300 }); expect(item.carrier).toBe('player');
    }
  });

  it.each(['mouse', 'touch'])('uses player reach for a %s click from a distant chase camera, retaining wall occlusion', pointerType => {
    const door = new Mesh(new BoxGeometry(1, 2, .08), new MeshBasicMaterial()); door.position.set(0, 1, -1);
    const solids: Solid[] = [], activate = vi.fn(), interaction = surfaceInteraction(door, solids, [], activate);
    const t = setup([], false, [interaction]);
    t.camera.position.set(0, 2.5, 3); t.camera.lookAt(door.position); t.camera.updateMatrixWorld();
    t.tap({ pointerType, clientX: 400, clientY: 300 }); expect(activate).toHaveBeenCalledOnce();
    t.player.position.z = 4;
    t.tap({ pointerType, clientX: 400, clientY: 300 }); expect(activate).toHaveBeenCalledOnce();
    t.player.position.z = 0;
    solids.push({ x0: -2, x1: 2, z0: -.5, z1: -.4, y0: 0, y1: 3 });
    t.tap({ pointerType, clientX: 400, clientY: 300 }); expect(activate).toHaveBeenCalledOnce();
    door.geometry.dispose(); door.material.dispose();
  });
  it('requires the player as well as a chase camera to be near the fixture', () => {
    const activate = vi.fn(), t = setup([], false, [{ hit: () => .8, activate }]);
    t.player.position.set(0, 0, 6); t.tap(); expect(activate).not.toHaveBeenCalled();
    t.player.position.set(0, 0, 0); t.tap(); expect(activate).toHaveBeenCalledOnce();
  });
  it.each(['mouse', 'touch'])('uses the unlocked %s coordinate for fixtures, consumes one action, and detaches', pointerType => {
    const activate = vi.fn();
    const t = setup([], false, [{ hit: ray => ray.direction.x > .15 ? .8 : undefined, activate }]);
    t.ball.takeByPlayer();
    t.tap({ pointerType, target: pointerType === 'touch' ? t.look : t.canvas });
    expect(activate).toHaveBeenCalledTimes(1); expect(t.ball.carrier).toBe('player'); expect(t.ball.throwId).toBe(0);
    t.pointer('pointerdown', { pointerType }); t.pointer('pointermove', { clientX: t.x + 20 }); t.pointer('pointerup');
    expect(activate).toHaveBeenCalledTimes(1);
    t.detach(); t.tap(); expect(activate).toHaveBeenCalledTimes(1);
  });

  it('selects the nearer fixture or prop, rechecks occlusion on release, and keeps right-click drop', () => {
    let distance: number | undefined = .8;
    const activate = vi.fn(), t = setup([], false, [{ hit: () => distance, activate }]);
    t.tap(); expect(activate).toHaveBeenCalledTimes(1); expect(t.ball.carrier).toBeNull();
    distance = 2.3; t.tap(); expect(t.ball.carrier).toBe('player'); expect(activate).toHaveBeenCalledTimes(1);
    distance = .8; t.pointer('pointerdown'); distance = undefined; t.pointer('pointerup');
    expect(t.ball.throwId).toBe(0); expect(activate).toHaveBeenCalledTimes(1);
    distance = .8; t.tap({ button: 2 }); expect(t.ball.carrier).toBeNull(); expect(t.ball.throwId).toBe(0);
  });
});

describe('explicit ball controls', () => {
  it.each(['mouse', 'touch'])('picks up the ball after a shared-world steak is stored in the fridge (%s)', pointerType => {
    const t = setup(); t.detach();
    const physics = new ApartmentPhysics(t.solids);
    const ball = new FetchBall(t.solids, 'ball', undefined, physics);
    // Loading places the steak after construction, when it still shares the
    // default toy spawn. It is disabled before its first simulation update.
    const steak = new FetchBall(t.solids, 'steak', undefined, physics);
    steak.position.set(4.69, .93, 2.04); steak.stored = true; steak.available = false;
    physics.step(1 / 60);
    expect(steak.collider.enabled).toBe(false);
    expect((steak.collider.x0 + steak.collider.x1) / 2).toBeCloseTo(steak.position.x);
    t.player.position.set(ball.position.x, 0, ball.position.z - .8);
    t.camera.position.copy(t.player.position).y = 1.65;
    t.camera.lookAt(ball.position); t.camera.updateMatrixWorld();
    const input = new BallInput([ball, steak], t.canvas as unknown as HTMLCanvasElement, () => t.player);
    const detach = input.attach();
    expect(input.aimed()).toBe(ball);
    t.tap({ pointerType, clientX: 400, clientY: 300 });
    expect(ball.carrier).toBe('player'); expect(steak.carrier).toBeNull();
    detach();
  });

  it.each([false, true])('right-click places at the cursor/reticle without toggling a fixture (locked=%s)', locked => {
    const activate = vi.fn(), t = setup([], true, [{ hit: () => .8, activate }]);
    const counter = { x0: -.8, x1: .8, y0: 0, y1: .7, z0: -1.8, z1: -.9 };
    t.solids.push(counter); t.mug.takeByPlayer();
    const destination = new Vector3(.25, .7, -1.2);
    if (locked) { t.document.pointerLockElement = t.canvas; t.camera.lookAt(destination); t.camera.updateMatrixWorld(); }
    const projected = destination.clone().project(t.camera);
    t.tap({ button: 2, clientX: locked ? 0 : (projected.x + 1) * 400, clientY: locked ? 0 : (1 - projected.y) * 300 });
    expect(t.mug.carrier).toBeNull(); expect(t.mug.position.x).toBeCloseTo(.25); expect(t.mug.position.z).toBeCloseTo(-1.2);
    expect(t.mug.position.y - t.mug.extents.y).toBeCloseTo(.702); expect(t.mug.sleeping).toBe(false);
    expect(activate).not.toHaveBeenCalled();
  });

  it('touch placement uses the destination tap, survives look drags, ignores HUD taps, then returns to throw', () => {
    const activate = vi.fn(), t = setup([], true, [{ hit: () => .8, activate }]);
    t.mug.takeByPlayer(); t.input.placeMode = true;
    t.tap({ pointerType: 'touch', target: t.hud }); expect(t.mug.carrier).toBe('player');
    t.pointer('pointerdown', { pointerType: 'touch', target: t.look });
    t.pointer('pointermove', { clientX: t.x + 20 }); t.pointer('pointerup');
    expect(t.input.placeMode).toBe(true); expect(t.mug.carrier).toBe('player');
    const target = new Vector3(.6, 0, -1.1), screen = target.clone().project(t.camera);
    const tap = { pointerType: 'touch', target: t.look, clientX: (screen.x + 1) * 400, clientY: (1 - screen.y) * 300 };
    t.pointer('pointerdown', tap);
    const preview = t.input.placementAt()!;
    expect(preview.position.x).toBeCloseTo(.6); expect(preview.position.z).toBeCloseTo(-1.1);
    t.pointer('pointerup', tap);
    expect(t.mug.position.distanceTo(preview.position)).toBeLessThan(.001);
    expect(t.mug.position.x).toBeCloseTo(.6); expect(t.mug.position.z).toBeCloseTo(-1.1);
    expect(t.mug.velocity.length()).toBe(0); expect(t.input.placeMode).toBe(false); expect(activate).not.toHaveBeenCalled();
    t.mug.takeByPlayer(); t.tap({ pointerType: 'touch' }); expect(activate).toHaveBeenCalledOnce();
    t.detach(); expect(t.input.placeMode).toBe(false);
  });

  it('falls back to a hand drop if no reachable top surface is hit', () => {
    const t = setup(); t.ball.takeByPlayer(); t.ball.position.set(.4, 1.1, -.4);
    const original = t.ball.position.clone();
    t.camera.lookAt(0, 2, -2); t.camera.updateMatrixWorld(); t.document.pointerLockElement = t.canvas;
    t.tap({ button: 2 }); expect(t.ball.position.distanceTo(original)).toBeLessThan(.001); expect(t.ball.carrier).toBeNull();
    t.ball.step(.05); expect(t.ball.position.y).toBeLessThan(original.y);
  });

  it('requires a click to pick up under pointer lock, and a separate click to throw', () => {
    const t = setup();
    t.document.pointerLockElement = t.canvas;
    t.camera.lookAt(t.ball.position); t.camera.updateMatrixWorld();
    for (let i = 0; i < 300; i++) { expect(t.input.aimed()).toBe(t.ball); t.ball.step(1 / 60); }
    expect(t.ball.carrier).toBeNull();
    t.tap({ clientX: 0, clientY: 0 });
    expect(t.ball.carrier).toBe('player');
    expect(t.ball.throwId).toBe(0);
    t.tap();
    expect(t.ball.carrier).toBeNull();
    expect(t.ball.throwId).toBe(1);
    expect(t.ball.fetchRequested).toBe(true);
  });

  it.each(['mouse', 'touch'])('picks up at the %s position away from the reticle', pointerType => {
    const t = setup();
    expect(t.input.aimed()).toBeUndefined();
    t.tap({ pointerType, target: pointerType === 'touch' ? t.look : t.canvas });
    expect(t.ball.carrier).toBe('player');
  });

  it('drops on right-click without a throw impulse or a fetch request', () => {
    const t = setup(); t.ball.takeByPlayer();
    t.tap({ button: 2 });
    expect(t.ball.carrier).toBeNull();
    expect(t.ball.velocity.length()).toBe(0);
    expect(t.ball.throwId).toBe(0);
    expect(t.ball.fetchRequested).toBe(false);
    expect(t.pointer('contextmenu').defaultPrevented).toBe(true);
    expect(t.pointer('contextmenu', { target: t.hud }).defaultPrevented).toBe(false);
  });

  it('ignores look drags, cancelled gestures, disabled input and HUD taps', () => {
    const t = setup();
    t.pointer('pointerdown', { pointerType: 'touch', target: t.look });
    t.pointer('pointermove', { clientX: t.x + 20 }); t.pointer('pointerup');
    expect(t.ball.carrier).toBeNull();
    t.pointer('pointerdown'); t.pointer('pointercancel'); t.pointer('pointerup');
    expect(t.ball.carrier).toBeNull();
    t.tap({ target: t.hud }); expect(t.ball.carrier).toBeNull();
    t.player.inputEnabled = false; t.tap(); expect(t.ball.carrier).toBeNull();
    t.player.inputEnabled = true; t.detach(); t.tap(); expect(t.ball.carrier).toBeNull();
  });

  it('allows pickup in the joystick quadrant but never throws from its taps or drags', () => {
    const t = setup();
    t.tap({ pointerType: 'touch', target: t.stick }); expect(t.ball.carrier).toBe('player');
    t.tap({ pointerType: 'touch', target: t.stick }); expect(t.ball.carrier).toBe('player');
    t.pointer('pointerdown', { pointerType: 'touch', target: t.look });
    t.pointer('pointermove', { clientX: t.x + 20 }); t.pointer('pointerup');
    expect(t.ball.carrier).toBe('player');
    t.tap({ pointerType: 'touch', target: t.look }); expect(t.ball.throwId).toBe(1);
  });

  it('does not pick up a ball outside reach or hidden by furniture', () => {
    const t = setup();
    t.player.position.set(4, 0, 4); t.tap(); expect(t.ball.carrier).toBeNull();
    t.player.position.set(0, 0, 0);
    // A solid between the camera and toy blocks even a generous fingertip hit.
    t.solids.push({ x0: -1, x1: 1, y0: 0, y1: 2, z0: -0.7, z1: -0.6 });
    t.tap({ pointerType: 'touch', target: t.look }); expect(t.ball.carrier).toBeNull();
  });
});


describe('shared toy controls', () => {
  it('lets steak be picked up from four meters away while the ball stays within arm reach', () => {
    const t = setup(['steak']), steak = t.extras[0];
    t.document.pointerLockElement = t.canvas;
    t.player.position.set(0, 0, 2); t.camera.position.set(0, 1.5, 2);
    t.camera.lookAt(t.ball.position); t.camera.updateMatrixWorld();
    t.tap(); expect(t.ball.carrier).toBeNull();
    t.camera.lookAt(steak.position); t.camera.updateMatrixWorld();
    t.tap(); expect(steak.carrier).toBe('player');
  });
  it.each(['bone', 'steak'] as const)('selects the clicked %s independently of the ball and permits only one held item', kind => {
    const t = setup([kind]), toy = t.extras[0];
    const projected = toy.position.clone().project(t.camera);
    const point = { pointerType: 'touch', target: t.look, clientX: (projected.x + 1) * 400, clientY: (1 - projected.y) * 300 };
    t.tap(point); expect(toy.carrier).toBe('player'); expect(t.ball.carrier).toBeNull();
    t.tap(); expect(toy.throwId).toBe(1); expect(t.ball.carrier).toBeNull();
    toy.pickupDelay = 0; toy.velocity.set(0, 0, 0); t.tap(point);
    expect(toy.carrier).toBe('player');
    t.tap({ button: 2 }); expect(toy.carrier).toBeNull(); expect(toy.fetchRequested).toBe(false); expect(toy.velocity.length()).toBe(0);
  });

  it('never selects steak through a closed fridge or after it was eaten', () => {
    const t = setup(['steak']), steak = t.extras[0];
    t.camera.lookAt(steak.position); t.camera.updateMatrixWorld(); t.document.pointerLockElement = t.canvas;
    steak.available = false; t.tap(); expect(steak.carrier).toBeNull();
    steak.available = true; steak.consume(); t.tap(); expect(steak.carrier).toBeNull();
  });
});


describe('shared household and toy controls', () => {
  it.each(['mouse', 'touch'])('keeps one held slot across mug and ball with %s clicks', pointerType => {
    const t = setup([], true), projected = t.mug.position.clone().project(t.camera);
    const point = { pointerType, target: pointerType === 'touch' ? t.look : t.canvas, clientX: (projected.x + 1) * 400, clientY: (1 - projected.y) * 300 };
    t.tap(point); expect(t.input.held).toBe(t.mug); expect(t.ball.carrier).toBeNull();
    t.tap(); expect(t.mug.carrier).toBeNull(); expect(t.mug.velocity.length()).toBeGreaterThan(5); expect(t.ball.carrier).toBeNull();
    t.tap(); expect(t.input.held).toBe(t.ball);
    t.tap(point); expect(t.ball.throwId).toBe(1); expect(t.mug.carrier).toBeNull();
    t.mug.pickupDelay = 0; t.mug.velocity.set(0, 0, 0); t.tap(point); expect(t.input.held).toBe(t.mug);
    t.tap({ button: 2 }); expect(t.input.held).toBeUndefined(); expect(t.mug.velocity.length()).toBe(0);
  });

  it('does not pick up a household prop through a wall or after release outside the room', () => {
    const t = setup([], true); t.camera.lookAt(t.mug.position); t.camera.updateMatrixWorld(); t.document.pointerLockElement = t.canvas;
    t.solids.push({ x0: -1, x1: 1, y0: 0, y1: 2, z0: -.7, z1: -.6 });
    t.tap(); expect(t.mug.carrier).toBeNull();
    t.solids.length = 0; t.mug.lost = true; t.tap(); expect(t.mug.carrier).toBeNull();
  });
});
