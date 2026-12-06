import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { WGSL } from './shaders';
import { COTTAGE_PAINT } from './cottagePaint';
import { RIDGE_VILLAGE } from './sky';
import { COTTAGE_COLOR } from './hamlets';
import { GLSL_ENTRIES, GLSL_FUNCTIONS, GLSL_SOURCE_HASH } from './shaders.generated';

describe('Night Train WebGL2 translation', () => {
  it('is regenerated whenever authored shader code or interpolated layout constants change', () => {
    const sources = { ...WGSL, COTTAGE_PAINT, RIDGE_VILLAGE, COTTAGE_COLOR };
    const hash = createHash('sha256').update(JSON.stringify(sources)).digest('hex');
    expect(GLSL_SOURCE_HASH, 'Run pnpm run generate:night-train-glsl after changing Night Train shaders').toBe(hash);
  });

  it('retains every public shader with its named arguments and combines texture/sampler pairs for GLSL', () => {
    const { HELPERS: _, ...publicShaders } = WGSL;
    const sources = { ...publicShaders, RIDGE_VILLAGE, COTTAGE_COLOR };
    const names = [];
    for (const source of Object.values(sources)) {
      const [, name, signature] = /\bfn\s+(\w+)\(([^)]*)\)/.exec(source)!;
      names.push(name);
      expect(GLSL_FUNCTIONS[name]).toBeDefined();
      const wrapper = GLSL_ENTRIES[name];
      expect(wrapper).toBeDefined();
      for (const parameter of signature.split(',')) {
        const [argument, type] = parameter.trim().split(/\s*:\s*/);
        if (type === 'sampler') expect(wrapper).not.toMatch(new RegExp(`\\b${argument}\\b`));
        else expect(wrapper).toMatch(new RegExp(`\\b${argument}\\b`));
        if (type === 'texture_2d<f32>') expect(wrapper).toContain(`sampler2D ${argument}`);
      }
    }
    expect(Object.keys(GLSL_ENTRIES).sort()).toEqual(names.sort());
  });

  it('has a complete acyclic include graph, without requiring unrelated shader functions', () => {
    const visited = new Set<string>();
    function visit(name: string, path: Set<string>) {
      expect(path.has(name), `Cycle at ${name}`).toBe(false);
      if (visited.has(name)) return;
      const fn = GLSL_FUNCTIONS[name];
      expect(fn, `Missing include ${name}`).toBeDefined();
      for (const dependency of fn.dependencies) visit(dependency, new Set([...path, name]));
      visited.add(name);
    }
    for (const name of Object.keys(GLSL_ENTRIES)) visit(name, new Set());
    expect(visited.size).toBe(Object.keys(GLSL_FUNCTIONS).length);
    expect(GLSL_FUNCTIONS.nt_bookLight.dependencies).not.toContain('nt_volume');
  });
});
