import { describe, expect, it } from 'vitest';
import { wearTitleInk } from './pages';

describe('wearTitleInk', () => {
  it('adds subtle deterministic wear and warm edge bleed while preserving readability', () => {
    const width = 48, height = 48;
    const makeBlock = () => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 12; y < 36; y++) {
        for (let x = 12; x < 36; x++) {
          const p = (y * width + x) * 4;
          data[p] = 133;
          data[p + 1] = 94;
          data[p + 2] = 53;
          data[p + 3] = 255;
        }
      }
      return data;
    };

    const a = makeBlock();
    const b = makeBlock();
    wearTitleInk(a, width, height);
    wearTitleInk(b, width, height);
    expect(a).toEqual(b);

    // Pixels well outside the drawn ink stay completely transparent.
    expect(a[(2 * width + 2) * 4 + 3]).toBe(0);

    // Interior ink varies subtly rather than staying a flat 255 vector fill, without erasing strokes.
    const alphas = new Set<number>();
    let minAlpha = 255, maxAlpha = 0;
    for (let y = 14; y < 34; y++) {
      for (let x = 14; x < 34; x++) {
        const alpha = a[(y * width + x) * 4 + 3];
        alphas.add(alpha);
        if (alpha < minAlpha) minAlpha = alpha;
        if (alpha > maxAlpha) maxAlpha = alpha;
      }
    }
    expect(alphas.size).toBeGreaterThan(10);
    expect(minAlpha).toBeGreaterThan(90);
    expect(maxAlpha).toBeLessThanOrEqual(250);

    // Adjacent 1px bleed halo carries warm gilt RGB (never dark/black fringing) at subtle low alpha.
    const edge = (24 * width + 11) * 4;
    expect(a[edge + 3]).toBeGreaterThan(0);
    expect(a[edge + 3]).toBeLessThan(64);
    expect(a[edge]).toBeGreaterThan(a[edge + 1]);
    expect(a[edge + 1]).toBeGreaterThan(a[edge + 2]);
    expect(a[edge + 2]).toBeGreaterThan(30);
  });
});
