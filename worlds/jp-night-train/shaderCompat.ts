import { Fn, convert, glsl, glslFn, wgslFn } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { CodeNodeInclude } from 'three/src/nodes/code/CodeNode.js';
import { GLSL_CONSTANTS, GLSL_ENTRIES, GLSL_FUNCTIONS } from './shaders.generated';

type NativeCall = (parameters: Record<string, unknown>) => Node;
const constants = glsl(GLSL_CONSTANTS);
const includes = new Map<string, ReturnType<typeof glsl>>();

function include(name: string): ReturnType<typeof glsl> {
  const cached = includes.get(name);
  if (cached) return cached;
  const source = GLSL_FUNCTIONS[name];
  if (!source) throw new Error(`Missing Night Train GLSL function: ${name}`);
  const node = glsl(source.code, [constants, ...source.dependencies.map(include)]);
  includes.set(name, node);
  return node;
}

/** Keep the authored WGSL on WebGPU; WebGL2 gets its ahead-of-time GLSL translation.
 * Selection happens per shader builder, so two renderers cannot change each other's backend. */
export function trainShader(source: string, dependencies: CodeNodeInclude[] = []): NativeCall {
  const name = /\bfn\s+(\w+)/.exec(source)?.[1];
  if (!name) throw new Error('Night Train shader is missing a function declaration');
  const gpu = wgslFn(source, dependencies) as NativeCall;
  const textures = [...source.matchAll(/\b(\w+)\s*:\s*texture_2d<f32>/g)].map(match => match[1]);
  let webgl: NativeCall | undefined;
  return parameters => Fn(builder => {
    if ((builder.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) return gpu(parameters);
    webgl ??= glslFn(GLSL_ENTRIES[name], [include(name)]) as NativeCall;
    const combined = { ...parameters };
    // GLSL has one combined texture/sampler uniform. Three otherwise treats a
    // sampler2D argument as a WGSL-style separate sampler and appends `_sampler`.
    for (const texture of textures) combined[texture] = convert(parameters[texture] as Node, 'texture');
    return webgl(combined);
  })();
}
