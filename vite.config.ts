import { defineConfig } from 'vite';
import { roomBuildBudget } from './scripts/roomBuildBudget';
import { previewLabsGuard, productionControlsGuard } from './scripts/productionControlsGuard';
import { walkExportServer } from './scripts/walkExportServer';
import { precompress } from './scripts/precompress';
import { weft } from '@ericrius1/weft/vite';
import { resolve } from 'node:path';
import wasm from 'vite-plugin-wasm';

export default defineConfig({
  // weft: typed .wgsl imports for rooms drawn with weft (packages/core/src/rooms/weft.ts), and loom's shaders by
  // `#include "loom/<name>"` (Ember Havens' copy of Seven Havens: worlds/eric-ember-havens/havens).
  plugins: [wasm(), weft({ libs: { loom: '@ericrius1/loom' } }), roomBuildBudget(), walkExportServer(), productionControlsGuard(), previewLabsGuard(), precompress()],
  // Pre-bundle the on-demand dev panel so its first open doesn't reload the running world.
  optimizeDeps: { include: ['leva', 'react', 'react-dom/client', 'three/addons/controls/TransformControls.js'] },
  resolve: {
    alias: {
      '@portalverse/core': resolve(__dirname, 'packages/core/src'),
      '@portalverse/worlds': resolve(__dirname, 'worlds'),
      '@portalverse/server': resolve(__dirname, 'packages/server/src'),
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
        changeOrigin: true,
      },
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
