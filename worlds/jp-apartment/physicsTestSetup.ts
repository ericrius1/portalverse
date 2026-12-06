import { afterEach, beforeEach, vi } from 'vitest';
import { ApartmentPhysics } from './physics';

// Standalone gameplay fixtures create real WASM worlds. Release those worlds
// after each test, just as the mounted room does on disposal.
const worlds = new Set<ApartmentPhysics>();
const add = ApartmentPhysics.prototype.add;
let restore: () => void;
beforeEach(() => {
  const spy = vi.spyOn(ApartmentPhysics.prototype, 'add').mockImplementation(function (this: ApartmentPhysics, ...args) {
    worlds.add(this);
    return add.apply(this, args);
  });
  restore = () => spy.mockRestore();
});
afterEach(() => {
  for (const world of worlds) world.dispose();
  worlds.clear(); restore();
});
