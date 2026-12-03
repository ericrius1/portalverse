import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { precompressDirectory } from '../../../../scripts/precompress';

const script = 'export const portal = "portalverse";\n'.repeat(400);
const page = `<!doctype html><title>Portalverse</title>${'<p>portal</p>'.repeat(400)}`;
const picture = Buffer.alloc(8000, 7);

let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'portalverse-static-'));
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'index.html'), page);
  writeFileSync(join(root, 'assets', 'app-abc.js'), script);
  writeFileSync(join(root, 'assets', 'tiny-abc.js'), 'export {};');
  writeFileSync(join(root, 'assets', 'shot-abc.png'), picture);
  await precompressDirectory(root);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('precompressing the build', () => {
  it('writes Brotli and gzip copies that restore the original', () => {
    const file = join(root, 'assets', 'app-abc.js');
    expect(brotliDecompressSync(readFileSync(`${file}.br`)).toString()).toBe(script);
    expect(gunzipSync(readFileSync(`${file}.gz`)).toString()).toBe(script);
  });

  it('skips images and files too small to gain anything', () => {
    for (const name of ['shot-abc.png', 'tiny-abc.js']) {
      expect(existsSync(join(root, 'assets', `${name}.br`)), name).toBe(false);
      expect(existsSync(join(root, 'assets', `${name}.gz`)), name).toBe(false);
    }
  });

  it('does not compress its own output when run again', async () => {
    await precompressDirectory(root);
    expect(existsSync(join(root, 'assets', 'app-abc.js.br.gz'))).toBe(false);
    expect(existsSync(join(root, 'assets', 'app-abc.js.gz.br'))).toBe(false);
  });
});
