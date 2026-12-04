import * as THREE from 'three/webgpu';
import { afterEach, expect, it, vi } from 'vitest';
import { makeTableBook } from './model';

vi.mock('./pages', () => ({ W: 32, H: 48, drawPage: vi.fn(), pages: () => [{}, {}, {}] }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('picks the visible surface of the held book from either side and reserves near misses for touch drags', async () => {
  const context = { fillRect() {}, beginPath() {}, moveTo() {}, bezierCurveTo() {}, stroke() {} };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
  vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture());
  const car = new THREE.Group();
  const book = makeTableBook(car, () => new THREE.MeshBasicNodeMaterial());
  const camera = new THREE.PerspectiveCamera(62, 4 / 3, 0.1, 280);
  const root = car.getObjectByName('The Bottle Imp')!;
  function pick(x: number, y: number, z: number, touch = false) {
    const origin = root.localToWorld(new THREE.Vector3(x, y, z));
    const direction = root.localToWorld(new THREE.Vector3(x, y, 0)).sub(origin).normalize();
    return book.heldBookHit(new THREE.Raycaster(origin, direction), touch);
  }
  try {
    await book.open();
    book.update(1, camera);
    expect(pick(-.1, 0, .5)).toBe('left-page');
    expect(pick(.1, 0, .5)).toBe('right-page');
    expect(pick(-.1, 0, -.5)).toBe('body');
    expect(pick(.1, 0, -.5)).toBe('body');
    expect(pick(0, 0, -.5)).toBe('body');
    expect(pick(.1, .155, -.5)).toBeNull();
    expect(pick(.1, .155, -.5, true)).toBe('body');
    expect(pick(.1, .19, -.5, true)).toBeNull();
  } finally {
    book.dispose();
  }
});
