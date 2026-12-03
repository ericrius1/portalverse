import { afterEach, expect, it, vi } from 'vitest';
import { Group, PerspectiveCamera, Vector3 } from 'three/webgpu';
import type { WorldContext } from '@portalverse/core/types';
import { BODY, BENCH } from './layout';
import { BOOK_BAY } from './book/model';
import { openReader } from './book/reader';
import { mountWindowSeats } from './seating';

const cover = vi.hoisted(() => vi.fn());
vi.mock('./book/model', async importOriginal => ({
  ...await importOriginal<typeof import('./book/model')>(),
  makeTableBook: () => ({ update() {}, setBinding() {}, reset() {}, dispose() {}, hitCover: cover }),
}));
vi.mock('./book/reader', () => ({ openReader: vi.fn(() => () => {}) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('eases from the rendered walking view to the moving bench and gives E to a targeted book', () => {
  class Element extends EventTarget {
    style = {};
    classList = { add() {}, toggle() {} };
    setAttribute() {}
    remove() {}
  }
  const canvas = new Element();
  vi.stubGlobal('HTMLElement', Element);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    pointerLockElement: canvas, createElement: () => new Element(), body: { append() {} },
  }));
  const camera = new PerspectiveCamera();
  const cars = [new Group(), new Group(), new Group()];
  const car = cars[1];
  const seatEye = new Vector3(BODY.halfW - .22, BENCH.seat + .78, BOOK_BAY + BENCH.front + .09);
  const walkingEye = new Vector3(-.1, 1.94, BOOK_BAY + 1.7);
  camera.position.copy(walkingEye);
  camera.lookAt(1.2, .48, BOOK_BAY + .7);
  const startRotation = camera.quaternion.clone();
  const stand = vi.fn();
  const player = {
    camera, position: new Vector3(.1, 0, BOOK_BAY + .68), inputEnabled: true, grounded: true,
    holdPosition: vi.fn(() => stand),
  };
  let activate!: () => () => void, update!: (dt: number) => void;
  const disposals: Array<() => void> = [];
  const ctx = {
    player, renderer: { domElement: canvas }, onDispose: (fn: () => void) => disposals.push(fn),
    onActivate: (fn: typeof activate) => { activate = fn; }, onUpdate: (fn: typeof update) => { update = fn; },
  };
  mountWindowSeats(ctx as unknown as WorldContext, cars, () => true, vi.fn());
  const cleanup = activate();
  const interact = () => window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'KeyE' }));
  try {
    interact();
    expect(player.holdPosition).toHaveBeenCalledOnce();
    update(0);
    expect(camera.position.distanceTo(walkingEye)).toBeLessThan(1e-8);
    expect(camera.quaternion.angleTo(startRotation)).toBeLessThan(1e-6);

    car.position.x = .15;
    update(.45);
    const halfway = car.localToWorld(walkingEye.clone().lerp(seatEye, .5));
    expect(camera.position.distanceTo(halfway)).toBeLessThan(1e-8);
    update(.45);
    expect(camera.position.distanceTo(car.localToWorld(seatEye))).toBeLessThan(1e-8);

    cover.mockReturnValueOnce({});
    interact();
    expect(openReader).toHaveBeenCalledOnce();
    expect(stand).not.toHaveBeenCalled();
  } finally {
    cleanup();
    disposals.forEach(dispose => dispose());
  }
});

it('releases inspection holds immediately on deactivation and ignores stray touch taps while seated', () => {
  class Element extends EventTarget {
    id = '';
    style: Record<string, string> = {};
    classList = { add() {}, toggle() {} };
    setAttribute() {}
    remove() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 400 }; }
  }
  const canvas = new Element();
  const lookZone = new Element();
  lookZone.id = 'mobile-look-zone';
  const created: Element[] = [];
  vi.stubGlobal('HTMLElement', Element);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    pointerLockElement: null,
    createElement: () => { const el = new Element(); created.push(el); return el; },
    body: { append() {} },
  }));
  vi.mocked(openReader).mockImplementationOnce((_book, _canvas, _pageAt, onClose) => () => onClose());

  const camera = new PerspectiveCamera(62, 1, 0.1, 100);
  const cars = [new Group(), new Group(), new Group()];
  const releaseInspection = vi.fn();
  const releaseSeat = vi.fn();
  const holdPosition = vi.fn()
    .mockReturnValueOnce(releaseInspection)
    .mockReturnValueOnce(releaseSeat);
  const player = {
    camera, position: new Vector3(.1, 0, BOOK_BAY + .68), inputEnabled: true, grounded: true,
    holdPosition,
  };
  let activate!: () => () => void, update!: (dt: number) => void;
  const disposals: Array<() => void> = [];
  const ctx = {
    player, renderer: { domElement: canvas }, onDispose: (fn: () => void) => disposals.push(fn),
    onActivate: (fn: typeof activate) => { activate = fn; }, onUpdate: (fn: typeof update) => { update = fn; },
  };
  mountWindowSeats(ctx as unknown as WorldContext, cars, () => true, vi.fn());

  const dispatchPointer = (type: string, target: Element, x: number, y: number, pointerType = 'touch') => {
    const ev = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1, pointerType, isPrimary: true, clientX: x, clientY: y,
    });
    Object.defineProperty(ev, 'target', { value: target });
    window.dispatchEvent(ev);
  };

  // 1. Inspect the book, then deactivate the room -> releaseInspection must be called with 0 ease.
  let cleanup = activate();
  try {
    camera.position.set(-.1, 1.94, BOOK_BAY + 1.7);
    camera.lookAt(1.2, .74, BOOK_BAY);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    cover.mockReturnValueOnce({ point: new Vector3(1.2, .74, BOOK_BAY), distance: 0.8 });
    dispatchPointer('pointerdown', lookZone, 200, 200);
    dispatchPointer('pointerup', lookZone, 200, 200);
    expect(holdPosition).toHaveBeenCalledTimes(1);
    cleanup();
    expect(releaseInspection).toHaveBeenCalledTimes(1);
    expect(releaseInspection).toHaveBeenCalledWith(0);

    // 2. Sit down, then tap empty sky outside the window -> must stay seated.
    cleanup = activate();
    camera.position.set(-.1, 1.94, BOOK_BAY + 1.7);
    camera.lookAt(1.2, .48, BOOK_BAY + .7);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    dispatchPointer('pointerdown', lookZone, 200, 200);
    dispatchPointer('pointerup', lookZone, 200, 200);
    expect(holdPosition).toHaveBeenCalledTimes(2);

    // Look up and out the window at empty scenery; a short tap must not stand the player up.
    camera.position.set(BODY.halfW - .22, BENCH.seat + .78, BOOK_BAY + BENCH.front + .09);
    camera.lookAt(10, 4, BOOK_BAY);
    camera.updateMatrixWorld();
    dispatchPointer('pointerdown', lookZone, 200, 200);
    dispatchPointer('pointerup', lookZone, 200, 200);
    expect(releaseSeat).not.toHaveBeenCalled();

    // While aiming at the book, tapping the prompt pill opens the book instead of standing up.
    cover.mockReturnValueOnce({ point: new Vector3(1.2, .74, BOOK_BAY), distance: 0.8 });
    update(0);
    const promptEl = created[created.length - 1];
    expect(promptEl.style.pointerEvents).toBe('auto');
    promptEl.dispatchEvent(new Event('click', { cancelable: true }));
    expect(openReader).toHaveBeenCalledTimes(2);
    expect(releaseSeat).not.toHaveBeenCalled();

    // Closing the reader and looking away switches the prompt to stand-up; tapping it stands up.
    cleanup();
    cleanup = activate();
    camera.position.set(-.1, 1.94, BOOK_BAY + 1.7);
    camera.lookAt(1.2, .48, BOOK_BAY + .7);
    camera.updateMatrixWorld();
    holdPosition.mockReturnValueOnce(releaseSeat);
    dispatchPointer('pointerdown', lookZone, 200, 200);
    dispatchPointer('pointerup', lookZone, 200, 200);
    releaseSeat.mockClear();
    camera.position.set(BODY.halfW - .22, BENCH.seat + .78, BOOK_BAY + BENCH.front + .09);
    camera.lookAt(10, 4, BOOK_BAY);
    camera.updateMatrixWorld();
    update(0);
    const standPrompt = created[created.length - 1];
    expect(standPrompt.style.pointerEvents).toBe('auto');
    standPrompt.dispatchEvent(new Event('click', { cancelable: true }));
    expect(releaseSeat).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();
    disposals.forEach(dispose => dispose());
  }
});
