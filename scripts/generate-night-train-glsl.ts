/** Compile Night Train's authored WGSL once, not on a visitor's device.
 * Naga owns parsing/type inference/translation. This file only packages the resulting
 * functions as Three.js includes and restores named arguments on public entry wrappers. */
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
// Vite resolves the room's asset imports and aliases. Middleware mode opens no port.
const loader = await createServer({
  root, configFile: false, logLevel: 'error',
  resolve: { alias: { '@portalverse/core': resolve(root, 'packages/core/src') } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, watch: null },
});
let sources: Record<string, string>;
try {
  const [{ WGSL }, { COTTAGE_PAINT }, { RIDGE_VILLAGE }, { COTTAGE_COLOR }] = await Promise.all([
    'shaders', 'cottagePaint', 'sky', 'hamlets',
  ].map(name => loader.ssrLoadModule(`/worlds/jp-night-train/${name}.ts`)));
  sources = { ...WGSL, COTTAGE_PAINT, RIDGE_VILLAGE, COTTAGE_COLOR };
} finally { await loader.close(); }
const hash = createHash('sha256').update(JSON.stringify(sources)).digest('hex');
const entries = Object.entries(sources).filter(([key]) => !['HELPERS', 'COTTAGE_PAINT'].includes(key)).map(([, source]) => {
  const match = /\bfn\s+(\w+)\(([^)]*)\)\s*->\s*(\w+)/.exec(source);
  if (!match) throw new Error('Shader source has no entry function');
  return { name: match[1], result: match[3], parameters: match[2].split(',').map(p => {
    const [name, type] = p.trim().split(/\s*:\s*/); return { name, type };
  }) };
});
const literal: Record<string, string> = {
  f32: 'value.x', i32: 'i32(value.x)', u32: 'u32(abs(value.x))', bool: 'value.x > 0.',
  vec2f: 'value.xy', vec3f: 'value.xyz', vec4f: 'value',
  'texture_2d<f32>': 'nt_translateTexture', sampler: 'nt_translateSampler',
};
const types: Record<string, string> = { f32: 'float', i32: 'int', u32: 'uint', bool: 'bool', vec2f: 'vec2', vec3f: 'vec3', vec4f: 'vec4', 'texture_2d<f32>': 'sampler2D' };
const calls = entries.map(fn => {
  const args = fn.parameters.map(p => {
    if (!literal[p.type]) throw new Error(`Unsupported translation harness argument ${p.type}`);
    return literal[p.type];
  });
  const call = `${fn.name}(${args.join(', ')})`;
  return `  result += ${fn.result === 'f32' ? `vec3f(${call})` : call};`;
});
const input = `${Object.values(sources).join('\n')}\n
@group(0) @binding(0) var nt_translateTexture: texture_2d<f32>;
@group(0) @binding(1) var nt_translateSampler: sampler;
@fragment fn main(@location(0) value: vec4f) -> @location(0) vec4f {
  var result = vec3f(0.0);
${calls.join('\n')}
  return vec4f(result, 1.0);
}`;
const temp = await mkdtemp(resolve(tmpdir(), 'night-train-glsl-'));
try {
  await writeFile(resolve(temp, 'train.wgsl'), input);
  const run = spawnSync(process.execPath, [resolve(root, 'node_modules/naga-wasi-cli/bin/naga.mjs'), '--profile', 'es300', 'train.wgsl', 'train.frag'], { cwd: temp, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout || `Naga exited ${run.status}`);
  const output = await readFile(resolve(temp, 'train.frag'), 'utf8');
  const functions: Record<string, { code: string; dependencies: string[] }> = {};
  const declarations = [...output.matchAll(/^\w+\s+(\w+)\([^)]*\)\s*\{/gm)];
  if (!declarations.length) throw new Error('Naga emitted no functions');
  for (const match of declarations) {
    const name = match[1];
    if (name === 'main') continue;
    let end = match.index! + match[0].length, depth = 1;
    for (; depth && end < output.length; end++) {
      if (output[end] === '{') depth++;
      else if (output[end] === '}') depth--;
    }
    if (depth) throw new Error(`Unclosed generated function ${name}`);
    functions[name] = { code: output.slice(match.index!, end), dependencies: [] };
  }
  for (const [name, fn] of Object.entries(functions)) {
    const calls = new Set([...fn.code.matchAll(/\b(\w+)\s*\(/g)].map(m => m[1]));
    fn.dependencies = Object.keys(functions).filter(other => other !== name && calls.has(other));
  }
  // These are the translation harness's interfaces, not room uniforms. Texture
  // arguments remain sampler2D parameters on the emitted functions and wrappers.
  const constants = output.slice(0, declarations[0].index).split('\n').filter(line =>
    !/^\s*(#version|precision\b|uniform\b|smooth in\b|layout\b)/.test(line)).join('\n').trim();
  if (/\b(?:uniform|in|out)\b/.test(constants)) throw new Error('Unexpected interface in generated constants');
  const wrappers: Record<string, string> = {};
  for (const fn of entries) {
    const generated = functions[fn.name];
    if (!generated) throw new Error(`Naga dropped ${fn.name}`);
    const parameters = fn.parameters.filter(p => p.type !== 'sampler');
    const actual = generated.code.slice(generated.code.indexOf('(') + 1, generated.code.indexOf(')')).split(',');
    if (actual.length !== parameters.length) throw new Error(`Changed GLSL signature for ${fn.name}`);
    const args = parameters.map(p => `${types[p.type]} ${p.name}`).join(', ');
    wrappers[fn.name] = `${types[fn.result]} ${fn.name}_entry(${args}) {\n  return ${fn.name}(${parameters.map(p => p.name).join(', ')});\n}`;
  }
  const quoted = (value: string) => `\`${value.replaceAll('`', '\\`').replaceAll('${', '\\${')}\``;
  const generated = `// Generated by pnpm run generate:night-train-glsl using naga-wasi-cli@0.1.0. Do not edit.\n` +
    `// WGSL is the source of truth; the source-hash test rejects stale translations.\n` +
    `export const GLSL_SOURCE_HASH = '${hash}';\n` +
    `export const GLSL_CONSTANTS = /* glsl */ ${quoted(constants)};\n` +
    `export const GLSL_FUNCTIONS: Record<string, { code: string; dependencies: string[] }> = {\n` +
    Object.entries(functions).map(([name, fn]) => `  ${name}: { dependencies: ${JSON.stringify(fn.dependencies)}, code: /* glsl */ ${quoted(fn.code)} },`).join('\n') +
    `\n};\nexport const GLSL_ENTRIES: Record<string, string> = {\n` +
    Object.entries(wrappers).map(([name, code]) => `  ${name}: /* glsl */ ${quoted(code)},`).join('\n') + '\n};\n';
  await writeFile(resolve(root, 'worlds/jp-night-train/shaders.generated.ts'), generated);
  console.log(`Generated ${entries.length} GLSL entry points and ${Object.keys(functions).length} shared functions (${Buffer.byteLength(generated)} bytes).`);
} finally { await rm(temp, { recursive: true, force: true }); }
