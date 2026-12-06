import './physicsTestSetup';
import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three/webgpu';
import type { WorldContext } from '@portalverse/core/types';
import { disposeObject } from '@portalverse/core/rooms/kit';
import { Studio } from './studio';
import { mountStove } from './stove';
import { FetchBall } from './ballPhysics';
import { BURNERS, STOVE_TOP, StoveCooking } from './cooking';
import { ShibaBehavior } from './shibaBehavior';
import { ApartmentNavigation } from './navigation';

vi.mock('../jp-abyss/noise', () => ({ NOISE_SIZE: 2, abyssNoisePixels: async () => new Uint8Array(16) }));

function setup() {
  const stove = new StoveCooking(), steak = new FetchBall([], 'steak');
  steak.position.set(BURNERS[0].x, STOVE_TOP + steak.radius + .0001, BURNERS[0].z);
  const advance = (seconds: number) => { for (let t = 0; t < seconds - .0001; t += .05) stove.update(.05, steak); };
  return { stove, steak, advance };
}

describe('stove heat and steak', () => {
  it('cooks and resets the per-visit steak material while leaving disposal to its model owner', async () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) });
    try {
      const s = new Studio(new Group()), updates: ((dt: number) => void)[] = [];
      const ctx = { onUpdate(fn: typeof updates[number]) { updates.push(fn); } } as unknown as WorldContext;
      const range = new Group(), collider = s.nav.add(4.7, .45, -1.8, .7, .9, .7);
      const stove = await mountStove(ctx, s, range, collider), { steak } = setup();
      const material = new MeshStandardMaterial({ color: '#a52c25' }), raw = material.color.clone(), disposed = vi.fn();
      material.addEventListener('dispose', disposed);
      const mesh = new Mesh(new BoxGeometry(.2, .05, .29), material); stove.bind({ ball: steak, mesh });
      expect(mesh.material).toBe(material);
      stove.interaction.activate(); for (let i = 0; i < 300; i++) updates.forEach(update => update(.05));
      expect(steak.doneness).toBe('cooked'); expect(material.color.equals(raw)).toBe(false);
      stove.reset(); expect(material.color.equals(raw)).toBe(true);
      s.dispose(); expect(disposed).not.toHaveBeenCalled();
      disposeObject(mesh); expect(disposed).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('restocks burnt/eaten steak and clears cooking and fetch state for a new visit', () => {
    const { stove, steak, advance } = setup(); stove.on = true; advance(38);
    steak.takeByPlayer(); steak.throw(new Vector3(1, 0, 0)); steak.consume(); steak.lost = true;
    const radius = steak.radius, position = new Vector3(4.69, .93, 2.04);
    steak.reset(position, new Quaternion(), true); stove.reset();
    expect(steak.position.equals(position)).toBe(true); expect(steak.radius).toBe(radius); expect(steak.velocity.length()).toBe(0);
    expect(steak).toMatchObject({ stored: true, available: false, consumed: false, lost: false, carrier: null, doneness: 'raw',
      onHotStove: false, fetchRequested: false, throwId: 0, throwOrder: 0, pickupDelay: 0 });
    expect(stove).toMatchObject({ on: false, heat: 0, exposure: 0, blackSmokeAge: 0, smoke: 'none' });
    steak.available = true; steak.takeByPlayer(); steak.throw(new Vector3(1, 0, 0)); expect(steak.fetchRequested).toBe(true);
  });
  it('heats gradually, cooks only resting steak touching an element, and cools gradually', () => {
    const { stove, steak, advance } = setup();
    advance(10); expect(stove.exposure).toBe(0); expect(stove.smoke).toBe('none');
    stove.on = true; advance(1); expect(stove.heat).toBeCloseTo(.2); expect(stove.exposure).toBe(0);
    advance(4); expect(stove.heat).toBeCloseTo(1); expect(stove.smoke).toBe('steam');
    const dose = stove.exposure;
    steak.position.y += .15; advance(3); expect(stove.exposure).toBe(dose);
    steak.position.y -= .15; steak.position.z += .8; advance(3); expect(stove.exposure).toBe(dose);
    steak.position.z -= .8; steak.carrier = 'player'; advance(3); expect(stove.exposure).toBe(dose);
    steak.carrier = null; steak.velocity.set(1, 0, 0); advance(3); expect(stove.exposure).toBe(dose);
    stove.on = false; advance(2); expect(stove.heat).toBeCloseTo(.75);
    advance(6); expect(stove.heat).toBeCloseTo(0);
  });

  it('browns, pauses on pickup, then chars and stops black smoke after ten seconds', () => {
    const { stove, steak, advance } = setup(); stove.on = true; advance(14);
    expect(steak.doneness).toBe('cooked'); expect(stove.browned).toBe(1); expect(stove.smoke).toBe('steam');
    steak.takeByPlayer(); const dose = stove.exposure; advance(30);
    expect(stove.exposure).toBe(dose); expect(stove.smoke).toBe('none'); expect(steak.doneness).toBe('cooked');
    steak.carrier = null;
    while (stove.smoke !== 'black') advance(.05);
    expect(steak.doneness).toBe('charred'); expect(stove.blackSmokeAge).toBeLessThan(.1);
    advance(9.8); expect(stove.smoke).toBe('black'); expect(stove.charred).toBe(1);
    advance(.25); expect(stove.smoke).toBe('none'); expect(stove.blackSmokeAge).toBe(10);
    steak.takeByPlayer(); steak.drop(); advance(5);
    expect(steak.doneness).toBe('charred'); expect(stove.smoke).toBe('none');
  });

  it('lets the dog fetch cooked steak but cancels interest in hot or charred steak', () => {
    const { stove, steak, advance } = setup(); stove.on = true; advance(14);
    const dog = new ShibaBehavior(new ApartmentNavigation(), [steak]);
    const visitor = { position: new Vector3(0, 0, 1), forward: new Vector3(0, 0, -1) };
    steak.takeByPlayer(); steak.throw(new Vector3(0, 0, 1)); steak.position.set(0, steak.radius, 0);
    dog.update(.016, visitor); expect(dog.mode).toBe('chase');
    steak.doneness = 'charred'; dog.update(.016, visitor);
    expect(dog.mode).toBe('companion'); expect(steak.fetchRequested).toBe(false);
    steak.takeByPlayer(); steak.throw(new Vector3(0, 0, 1)); dog.update(.016, visitor);
    expect(steak.fetchRequested).toBe(false); expect(dog.mode).toBe('companion');
  });
});
