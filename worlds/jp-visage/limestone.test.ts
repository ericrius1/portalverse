import { afterEach, expect, it, vi } from 'vitest';
import { Texture, TextureLoader } from 'three/webgpu';
import { acquireStoneMaps } from './limestone';

afterEach(() => vi.restoreAllMocks());

it('shares in-flight desktop textures between room and preview until their last release', async () => {
  const load = vi.spyOn(TextureLoader.prototype, 'loadAsync').mockImplementation(async () => new Texture());
  const room = acquireStoneMaps(2048);
  const preview = acquireStoneMaps(2048);
  expect(room.maps).toBe(preview.maps);
  const maps = await room.maps;
  expect(load).toHaveBeenCalledTimes(8);
  const disposed = vi.fn();
  for (const pair of maps) {
    pair.color.addEventListener('dispose', disposed);
    pair.detail.addEventListener('dispose', disposed);
  }
  room.release();
  room.release();
  expect(disposed).not.toHaveBeenCalled();
  preview.release();
  await Promise.resolve();
  expect(disposed).toHaveBeenCalledTimes(8);
});

it('retries a failed mobile atlas load even if the failed mount releases after its replacement', async () => {
  const load = vi.spyOn(TextureLoader.prototype, 'loadAsync').mockImplementation(async () => new Texture());
  load.mockRejectedValueOnce(new Error('Image load failed'));
  const failed = acquireStoneMaps(1024);
  await expect(failed.maps).rejects.toThrow('Image load failed');
  const next = acquireStoneMaps(1024);
  failed.release();
  const preview = acquireStoneMaps(1024);
  expect(next.maps).toBe(preview.maps);
  expect(await next.maps).toHaveLength(1);
  expect(load).toHaveBeenCalledTimes(4);
  next.release();
  preview.release();
});
