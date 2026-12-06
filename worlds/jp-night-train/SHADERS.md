# Night Train native shaders

The authored WGSL in `shaders.ts`, `cottagePaint.ts`, `sky.ts`, and `hamlets.ts` is used unchanged by WebGPU. `shaderCompat.ts` chooses the generated GLSL equivalent for the WebGL2 backend, per shader builder. Three's `wgslFn` does not translate native WGSL to GLSL.

After changing a shader or a layout constant interpolated into it, run:

```sh
pnpm run generate:night-train-glsl
pnpm exec vitest run worlds/jp-night-train/shaderCompat.test.ts
```

Commit `shaders.generated.ts` along with the authored change. The pinned development-only Naga WASI compiler translates the complete WGSL module; the script packages its functions and dependencies, retaining the original public argument names. GLSL combines each texture/sampler pair into one `sampler2D` argument. No translator or compiler WASM ships with the room.

The source-hash test detects stale output, including changes to interpolated layout constants. It does not replace GPU validation: check Night Train's interior, moonlit windows, exterior cottages, and open book in WebGPU and forced WebGL2, including console shader errors. Keep the same room settings and camera poses for visual comparisons.
