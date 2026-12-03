import { afterEach, expect, it, vi } from 'vitest';
import type { AvatarController } from '@portalverse/core/engine/AvatarController';
import { MobileControls } from './mobileControls';

afterEach(() => vi.unstubAllGlobals());

function joystick() {
  const bounds = { left: 20, top: 300, width: 220, height: 180 };
  const zone = Object.assign(new EventTarget(), { getBoundingClientRect: () => bounds });
  const classList = { add: vi.fn(), remove: vi.fn(), toggle: vi.fn() };
  const base = { style: { left: '', top: '' }, classList };
  const knob = { style: {} };
  const root = {
    classList,
    querySelector(selector: string) {
      if (selector === '#mobile-stick-zone') return zone;
      if (selector === '#mobile-stick-base') return base;
      if (selector === '#mobile-stick-knob') return knob;
      return new EventTarget();
    },
  };
  vi.stubGlobal('document', { body: { classList } });
  vi.stubGlobal('window', new EventTarget());
  const avatar = { setTouchLookHandled: vi.fn(), setVirtualMove: vi.fn() };
  const controls = new MobileControls(root as unknown as HTMLElement, avatar as unknown as AvatarController, {
    onOpenCharacters: vi.fn(), onToggleCameraView: vi.fn(),
  });
  controls.setEnabled(true);
  function pointer(type: string, x: number, y: number) {
    zone.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1, clientX: bounds.left + x, clientY: bounds.top + y,
    }));
  }
  return { pointer, base, move: avatar.setVirtualMove };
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

it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('clears drag-to-sprint on %s', release => {
  const { pointer, move } = joystick();
  pointer('pointerdown', 10, 90);
  pointer('pointermove', 58, 90);
  expect(move).toHaveBeenLastCalledWith(expect.any(Number), 1, true);
  pointer(release, 58, 90);
  expect(move).toHaveBeenLastCalledWith(0, 0, false);
  move.mockClear();
  pointer('pointermove', 90, 90);
  expect(move).not.toHaveBeenCalled();
});
