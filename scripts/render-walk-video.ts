import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, extname } from 'node:path';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer as createHttpServer, type Server } from 'node:http';
import { once } from 'node:events';
import { bundle } from '@remotion/bundler';
import { makeCancelSignal, renderMedia, selectComposition } from '@remotion/renderer';
import { createServer, type ViteDevServer } from 'vite';
import { encoderQuality, walkSettings } from '../packages/core/src/walk/walkSettings';
import { buildWalkPlan } from '../packages/core/src/walk/walkPaths';
import { publishWalkOutput, walkOutput } from './walkExportFiles';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: {
  config: { type: 'string' }, settings: { type: 'string' }, output: { type: 'string' },
  'vite-url': { type: 'string' }, 'browser-executable': { type: 'string' }, 'json-progress': { type: 'boolean' },
  'allow-fallback-backend': { type: 'boolean' }, 'load-delay-ms': { type: 'string' },
  'stall-frame': { type: 'string' }, 'stall-ms': { type: 'string' }, frames: { type: 'string' },
} });
function integer(value: string | undefined, min: number, max: number) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Expected integer in [${min}, ${max}]`);
  return n;
}

async function main() {
  const config = values.config ? await readFile(values.config, 'utf8') : values.settings ?? '{}';
  const raw = JSON.parse(config);
  if (values.output) raw.outputFile = values.output;
  const settings = walkSettings(raw);
  const plan = buildWalkPlan(settings);
  const output = await walkOutput(root, settings.outputFile);
  const scratch = await mkdtemp(join(tmpdir(), 'walk-render-'));
  const movie = join(dirname(output), '.walk-' + randomUUID() + extname(output));
  const { cancel, cancelSignal } = makeCancelSignal();
  let cancelled = false;
  const stop = () => { cancelled = true; cancel(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let vite: ViteDevServer | undefined;
  let http: Server | undefined;
  try {
    let origin = values['vite-url'];
    if (!origin) {
      http = createHttpServer();
      http.listen(0, '127.0.0.1');
      await once(http, 'listening');
      const address = http.address();
      if (!address || typeof address === 'string') throw new Error('Vite did not bind a local port');
      // The Vite client still opens a WebSocket in middleware mode. Keep that
      // socket on this render's loopback port and ignore edits mid-capture.
      vite = await createServer({ root, server: {
        middlewareMode: true, watch: null, hmr: { server: http, port: address.port },
      } });
      http.on('request', vite.middlewares);
      origin = 'http://127.0.0.1:' + address.port;
    }
    const inputProps = { settings, totalFrames: plan.totalFrames, totalDistance: plan.totalDistance, viteOrigin: new URL(origin).origin,
      requireWebGPU: !values['allow-fallback-backend'], loadDelayMs: integer(values['load-delay-ms'], 0, 60000),
      stallFrame: integer(values['stall-frame'], 1, plan.totalFrames - 1), stallMs: integer(values['stall-ms'], 1, 60000) };
    if ((inputProps.stallFrame === undefined) !== (inputProps.stallMs === undefined)) throw new Error('Specify both --stall-frame and --stall-ms');
    const limit = integer(values.frames, 1, plan.totalFrames) ?? plan.totalFrames;
    const serveUrl = await bundle({ entryPoint: join(root, 'remotion/index.ts'), outDir: join(scratch, 'bundle'), publicDir: join(scratch, 'empty-public') });
    if (cancelled) throw new Error('Render cancelled');
    const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const browser = { chromeMode: 'chrome-for-testing' as const, chromiumOptions: { gl: 'angle' as const },
      browserExecutable: values['browser-executable'] || process.env.WALK_BROWSER_EXECUTABLE ||
        (process.platform === 'darwin' && existsSync(macChrome) ? macChrome : undefined),
      timeoutInMilliseconds: 120000 };
    const composition = await selectComposition({ ...browser, id: 'WalkLoop', serveUrl, inputProps, cancelSignal });
    let lastPercent = -1;
    await renderMedia({ ...browser, serveUrl, composition, inputProps, cancelSignal, outputLocation: movie, muted: true,
      concurrency: 1, frameRange: [0, limit - 1], codec: settings.codec,
      imageFormat: settings.renderScale > 1 ? 'png' : undefined,
      ...encoderQuality(settings),
      onBrowserLog: log => { if (log.type === 'error' || log.text.startsWith('Walk capture ')) console.error(log.text); },
      onProgress: ({ renderedFrames, progress, renderEstimatedTime }) => {
        const percent = Math.floor(progress * 100);
        if (lastPercent === percent) return;
        lastPercent = percent;
        const eta = renderEstimatedTime === null ? '' : ` · ETA ${Math.ceil(renderEstimatedTime / 1000)}s`;
        console.log(values['json-progress'] ? JSON.stringify({ frame: renderedFrames, totalFrames: limit, percent }) : `${percent}% · ${renderedFrames}/${limit} frames${eta}`);
      } });
    if (cancelled) throw new Error('Render cancelled');
    const saved = await publishWalkOutput(movie, output);
    if (values['json-progress']) {
      console.log(JSON.stringify({ outputFile: join(dirname(settings.outputFile), basename(saved)) }));
    }
    console.error(`Saved ${saved}`);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    http?.close();
    http?.closeAllConnections();
    await vite?.close();
    await rm(movie, { force: true });
    await rm(scratch, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
