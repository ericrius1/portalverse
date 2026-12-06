import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

const developmentPanels = [
  '/packages/core/src/rooms/reflectionControls.ts',
  '/packages/core/src/rooms/warpControls.ts',
  '/worlds/jp-jungle-path/controls.ts',
  '/worlds/jp-apartment/lightingControls.ts',
];

const developmentOnlyDirs = ['labs/', 'remotion/'];

const normalizePath = (value: string) => value.replaceAll('\\', '/').split('?')[0];
const normalizeDrive = (value: string) => value.replace(/^[A-Za-z]:\//, drive => drive.toLowerCase());

const isDevOnlyLabModule = (id: string, root: string) => {
  const normalized = normalizePath(id);
  const normalizedRoot = normalizePath(root).replace(/\/+$/, '');
  const cmpPath = normalizeDrive(normalized);
  const cmpRoot = normalizeDrive(normalizedRoot);
  if (cmpRoot && (cmpPath === cmpRoot || cmpPath.startsWith(`${cmpRoot}/`))) {
    const rel = normalized.slice(normalizedRoot.length + 1);
    return developmentOnlyDirs.some(dir => rel === dir.slice(0, -1) || rel.startsWith(dir));
  }
  if (!normalized.startsWith('/') && !/^[A-Za-z]:\//.test(normalized)) {
    return developmentOnlyDirs.some(dir => normalized === dir.slice(0, -1) || normalized.startsWith(dir));
  }
  if (normalized.includes('/node_modules/')) return false;
  return developmentOnlyDirs.some(dir => normalized.includes(`/${dir}`));
};

const isDevOnlyLabOutput = (fileName: string) => {
  const normalized = normalizePath(fileName).replace(/^\/+/, '');
  return developmentOnlyDirs.some(dir =>
    normalized === dir.slice(0, -1) || normalized.startsWith(dir) || normalized.includes(`/${dir}`));
};

/** Inspect emitted module code, including lazy chunks and assets, rather than hiding shipped UI or dev labs. */
export function productionControlsGuard(): Plugin {
  let rootDir = process.cwd();
  let publicDir = resolve(rootDir, 'public');
  return {
    name: 'production-controls-guard',
    apply: 'build',
    configResolved(config) {
      if (config.root) rootDir = config.root;
      if (config.publicDir) publicDir = config.publicDir;
    },
    buildStart() {
      for (const dir of developmentOnlyDirs) {
        if (existsSync(resolve(publicDir, dir))) this.error(`Development-only directory must not exist in public/${dir}`);
      }
    },
    generateBundle(_, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (isDevOnlyLabOutput(fileName)) {
          this.error(`Development-only lab must not ship: ${fileName}`);
        }
        if (output.type !== 'chunk') continue;
        for (const [id, module] of Object.entries(output.modules)) {
          const path = normalizePath(id);
          if (isDevOnlyLabModule(path, rootDir)) {
            this.error(`Development-only lab must not ship: ${id} in ${output.fileName}`);
          }
          if (module.renderedLength > 0 && developmentPanels.some(panel => path.endsWith(panel))) {
            this.error(`Development tuning UI must not ship: ${id} in ${output.fileName}`);
          }
        }
      }
    },
  };
}

/** Reject `/labs` requests on `vite preview` so evaluation labs are strictly available in `vite dev`. */
export function previewLabsGuard(): Plugin {
  return {
    name: 'preview-labs-guard',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        if (url === '/labs' || url.startsWith('/labs/')) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        next();
      });
    },
  };
}
