import { afterEach, expect, it, vi } from 'vitest';
import { AvatarController } from '@portalverse/core/engine/AvatarController';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { MobileControls } from './mobileControls';

afterEach(() => vi.unstubAllGlobals());

function joystick(makeAvatar?: () => AvatarController) {
  const bounds = { left: 20, top: 300, width: 220, height: 180 };
  const zone = Object.assign(new EventTarget(), { getBoundingClientRect: () => bounds });
  const classList = { add: vi.fn(), remove: vi.fn(), toggle: vi.fn() };
  const base = { style: { left: '', top: '' }, classList };
  const knob = { style: {} };
  const sprint = Object.assign(new EventTarget(), { classList });
  const root = {
    classList,
    querySelector(selector: string) {
      if (selector === '#mobile-stick-zone') return zone;
      if (selector === '#mobile-stick-base') return base;
      if (selector === '#mobile-stick-knob') return knob;
      if (selector === '#btn-mobile-boost') return sprint;
      return Object.assign(new EventTarget(), { classList });
    },
  };
  vi.stubGlobal('document', Object.assign(new EventTarget(), { body: { classList } }));
  vi.stubGlobal('window', new EventTarget());
  const avatar = makeAvatar?.() ?? {
    setTouchLookHandled: vi.fn(), setVirtualMove: vi.fn(), setVirtualBoost: vi.fn(), clearVirtualInputs: vi.fn(),
  };
  const move = vi.spyOn(avatar, 'setVirtualMove');
  const controls = new MobileControls(root as unknown as HTMLElement, avatar as unknown as AvatarController, {
    onOpenCharacters: vi.fn(), onToggleCameraView: vi.fn(),
  });
  controls.setEnabled(true);
  function pointer(type: string, x: number, y: number, pointerId = 1) {
    zone.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
      pointerId, clientX: bounds.left + x, clientY: bounds.top + y,
    }));
  }
  function boost(type: string, pointerId = 2) {
    sprint.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId }));
  }
  return { pointer, boost, base, move, controls, avatar };
}

it.each([[10, 90, 58, 90], [210, 90, 162, 90], [10, 10, 58, 58], [210, 170, 162, 122]])(
  'starts neutral at (%i, %i) with the visual base at (%i, %i)', (x, y, baseX, baseY) => {
    const { pointer, move, base } = joystick();
    pointer('pointerdown', x, y);
    expect(move).toHaveBeenLastCalledWith(0, 0, false);
    expect(base.style).toMatchObject({ left: `${baseX}px`, top: `${baseY}px` });
    pointer('pointermove', x, y);
    expect(move).toHaveBeenLastCalledWith(0, 0, false);
  },
);

it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('clears walking on %s', release => {
  const { pointer, move } = joystick();
  pointer('pointerdown', 10, 90);
  pointer('pointermove', 58, 90);
  expect(move).toHaveBeenLastCalledWith(expect.any(Number), .5, false);
  pointer(release, 58, 90);
  expect(move).toHaveBeenLastCalledWith(0, 0, false);
  move.mockClear();
  pointer('pointermove', 90, 90);
  expect(move).not.toHaveBeenCalled();
});

it.each([[0, -1], [1, 0], [Math.SQRT1_2, -Math.SQRT1_2]])(
  'gives precise, continuous walking in direction (%s, %s) without an automatic sprint rim', (dx, dy) => {
    const { pointer, move } = joystick();
    pointer('pointerdown', 100, 90);
    const magnitudes = [4, 12, 24, 41, 42, 48, 96].map(distance => {
      pointer('pointermove', 100 + dx * distance, 90 + dy * distance);
      const [forward, strafe, sprint] = move.mock.lastCall!;
      expect(sprint).toBe(false);
      const magnitude = Math.hypot(forward, strafe);
      if (magnitude) {
        expect(forward / magnitude).toBeCloseTo(-dy);
        expect(strafe / magnitude).toBeCloseTo(dx);
      }
      return magnitude;
    });
    expect(magnitudes[0]).toBe(0);
    expect(magnitudes[1]).toBeGreaterThan(0); expect(magnitudes[1]).toBeLessThan(.02);
    expect(magnitudes[2]).toBeGreaterThan(.08); expect(magnitudes[2]).toBeLessThan(.11);
    expect(magnitudes[4] - magnitudes[3]).toBeLessThan(.025);
    expect(magnitudes[5]).toBeCloseTo(.5); expect(magnitudes[6]).toBeCloseTo(.5);
    expect(magnitudes).toEqual([...magnitudes].sort((a, b) => a - b));
  },
);

it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('applies and releases deliberate sprint without another stick move on %s', release => {
  const { pointer, boost, move, avatar } = joystick();
  pointer('pointerdown', 100, 90); pointer('pointermove', 100, 42);
  expect(move).toHaveBeenLastCalledWith(.5, expect.any(Number), false);
  boost('pointerdown');
  expect(avatar.setVirtualBoost).toHaveBeenLastCalledWith(true);
  expect(move).toHaveBeenLastCalledWith(1, expect.any(Number), false);
  boost('pointerdown', 3); boost('pointerup', 3);
  expect(avatar.setVirtualBoost).toHaveBeenLastCalledWith(true);
  boost(release);
  expect(avatar.setVirtualBoost).toHaveBeenLastCalledWith(false);
  expect(move).toHaveBeenLastCalledWith(.5, expect.any(Number), false);
});

it.each(['lock', 'disable', 'blur'])('clears walking and sprint on %s without reviving a stale drag', reason => {
  const { pointer, boost, move, avatar, controls } = joystick();
  pointer('pointerdown', 100, 90); pointer('pointermove', 100, 42); boost('pointerdown');
  if (reason === 'lock') controls.setInputLocked(true);
  else if (reason === 'disable') controls.setEnabled(false);
  else window.dispatchEvent(new Event('blur'));
  expect(move).toHaveBeenLastCalledWith(0, 0, false);
  expect(avatar.clearVirtualInputs).toHaveBeenCalled();
  move.mockClear();
  controls.setInputLocked(false); controls.setEnabled(true);
  pointer('pointermove', 100, 42); boost('pointerup');
  expect(move).not.toHaveBeenCalled();
  pointer('pointerdown', 100, 90); pointer('pointermove', 100, 42);
  expect(move).toHaveBeenLastCalledWith(.5, expect.any(Number), false);
});

it.each(['classic', 'platformer'] as const)('keeps analog speed and travel consistent at 30/60/120 Hz in %s', mode => {
  const distances: number[] = [];
  for (const firstPerson of [true, false]) for (const hz of [30, 60, 120]) {
    const { pointer, boost, avatar: raw } = joystick(() => new AvatarController(
      new Scene(), new PerspectiveCamera(), new EventTarget() as unknown as HTMLElement, '#ffffff',
    ));
    const avatar = raw as AvatarController;
    try {
      avatar.setMovementMode(mode); avatar.setFirstPerson(firstPerson);
      avatar.applySpawn({ position: [0, 0, 0], yaw: 0 });
      let elapsed = 0;
      const run = (seconds: number) => {
        const before = avatar.position.z;
        for (let frame = 0; frame < Math.round(seconds * hz); frame++) {
          elapsed += 1 / hz; avatar.update(1 / hz, elapsed, false);
        }
        return before - avatar.position.z;
      };
      pointer('pointerdown', 100, 90); pointer('pointermove', 100, 66);
      run(1);
      const slowTravel = run(1);
      expect(slowTravel).toBeGreaterThan(.7); expect(slowTravel).toBeLessThan(.8);
      distances.push(-avatar.position.z);
      pointer('pointerup', 100, 66);
      expect(run(.5)).toBeLessThan(.07);
      expect(run(.5)).toBeLessThan(.001);
      pointer('pointerdown', 100, 90); pointer('pointermove', 100, 42);
      run(1); expect(run(1)).toBeCloseTo(4.1, 3);
      boost('pointerdown');
      run(1); expect(run(1)).toBeCloseTo(14.5, 3);
      boost('pointerup');
      run(1); expect(run(1)).toBeCloseTo(4.1, 3);
    } finally { avatar.dispose(); }
  }
  expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(.025);
});

it('preserves the full flight response and boost rim while switching modes mid-drag', () => {
  const { pointer, controls, move, boost, avatar } = joystick();
  pointer('pointerdown', 100, 90);
  pointer('pointermove', 100, 66);
  const walk = move.mock.lastCall![0];
  controls.setFlying(true);
  expect(move).toHaveBeenLastCalledWith(Math.pow((.5 - .12) / .88, 1.25), expect.any(Number), false);
  pointer('pointermove', 100, 42);
  expect(move).toHaveBeenLastCalledWith(1, expect.any(Number), true);
  controls.setFlying(false);
  expect(move).toHaveBeenLastCalledWith(.5, expect.any(Number), false);
  pointer('pointermove', 100, 66);
  expect(move.mock.lastCall![0]).toBeCloseTo(walk);
  boost('pointerdown');
  controls.setFlying(true);
  expect(avatar.setVirtualBoost).toHaveBeenLastCalledWith(true);
  expect(move).toHaveBeenLastCalledWith(Math.pow((.5 - .12) / .88, 1.25), expect.any(Number), false);
  boost('pointerup');
  expect(avatar.setVirtualBoost).toHaveBeenLastCalledWith(false);
  expect(move).toHaveBeenLastCalledWith(Math.pow((.5 - .12) / .88, 1.25), expect.any(Number), false);
});

it.each([30, 60, 120])('keeps flight cruising and deliberate boost unchanged at %s Hz', hz => {
  const { pointer, boost, controls, avatar: raw } = joystick(() => new AvatarController(
    new Scene(), new PerspectiveCamera(), new EventTarget() as unknown as HTMLElement, '#ffffff',
  ));
  const avatar = raw as AvatarController;
  try {
    avatar.setWorldCollision([], null, 0, null, { minX: -10000, maxX: 10000, minZ: -10000, maxZ: 10000 });
    avatar.applySpawn({ position: [0, 20, 0], yaw: 0, pitch: 0 });
    avatar.setFlying(true); controls.setFlying(true);
    let elapsed = 0;
    const run = (seconds: number) => {
      const before = avatar.position.z;
      for (let frame = 0; frame < seconds * hz; frame++) {
        elapsed += 1 / hz; avatar.update(1 / hz, elapsed, false);
      }
      return before - avatar.position.z;
    };
    // Below the existing flight boost rim: same response and cruise speed as upstream.
    pointer('pointerdown', 100, 90); pointer('pointermove', 100, 54);
    const magnitude = Math.pow((.75 - .12) / .88, 1.25);
    run(8); expect(run(1)).toBeCloseTo(16.5 * magnitude, 2);
    boost('pointerdown'); run(4); expect(run(1)).toBeCloseTo(31 * magnitude, 2);
    boost('pointerup'); run(4); expect(run(1)).toBeCloseTo(16.5 * magnitude, 2);
    // Full flight stick still reaches the existing automatic boost rim.
    pointer('pointermove', 100, 42); run(4); expect(run(1)).toBeCloseTo(31, 2);
  } finally { avatar.dispose(); }
});
