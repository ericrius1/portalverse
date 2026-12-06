import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

it('ignores personal lighting overrides in production', async () => {
  vi.stubEnv('DEV', false);
  const getItem = vi.fn(() => JSON.stringify({ fill: 0, lamps: 0, city: 0, environment: 2 }));
  vi.stubGlobal('localStorage', { getItem });
  vi.resetModules();
  const { current, lightingDefaults } = await import('./lighting');
  expect(current).toEqual(lightingDefaults);
  expect(getItem).not.toHaveBeenCalled();
});

it('keeps clamped development tuning under the apartment key', async () => {
  vi.stubEnv('DEV', true);
  const getItem = vi.fn(() => JSON.stringify({ fill: 99, lamps: -1, city: .5 }));
  vi.stubGlobal('localStorage', { getItem });
  vi.resetModules();
  const { current } = await import('./lighting');
  expect(getItem).toHaveBeenCalledWith('jp-apartment.lighting.v1');
  expect(current).toMatchObject({ fill: 1.5, lamps: 0, city: .5 });
});
