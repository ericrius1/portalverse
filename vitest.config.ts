import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import wasm from 'vite-plugin-wasm';
import { weft } from '@ericrius1/weft/vite';

export default defineConfig({
  // weft ships extensionless ES modules and .wgsl imports: let Vite transform it in tests too (and resolve
  // `#include "loom/..."` in rooms' shaders as the app's build does).
  plugins: [wasm(), weft({ libs: { loom: '@ericrius1/loom' } })],
  resolve: {
    alias: {
      '@portalverse/core': resolve(__dirname, 'packages/core/src'),
      '@portalverse/worlds': resolve(__dirname, 'worlds'),
      '@portalverse/server': resolve(__dirname, 'packages/server/src'),
    },
  },
  test: {
    environment: 'node',
    server: { deps: { inline: ['@ericrius1/weft', '@dimforge/rapier3d'] } },
    include: ['app/**/*.test.ts', 'packages/**/*.test.ts', 'worlds/**/*.test.ts'],
  },
});
