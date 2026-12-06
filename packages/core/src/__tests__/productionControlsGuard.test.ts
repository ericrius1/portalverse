import { describe, expect, it } from 'vitest';
import { previewLabsGuard, productionControlsGuard } from '../../../../scripts/productionControlsGuard';

function runBundle(bundle: Record<string, unknown>, root = '/repo') {
  const plugin = productionControlsGuard();
  const configHook = plugin.configResolved!;
  const resolveConfig = typeof configHook === 'function' ? configHook : configHook.handler;
  resolveConfig({ root } as Parameters<typeof resolveConfig>[0]);
  const hook = plugin.generateBundle!;
  const generate = typeof hook === 'function' ? hook : hook.handler;
  const context = { error(message: unknown) { throw new Error(String(message)); } } as ThisParameterType<typeof generate>;
  return generate.call(context, {} as Parameters<typeof generate>[0], bundle as Parameters<typeof generate>[1], false);
}

function checkChunk(id: string, renderedLength = 20, root = '/repo') {
  return runBundle({
    'lazy-panel.js': {
      type: 'chunk',
      fileName: 'lazy-panel.js',
      isEntry: false,
      modules: { [id]: { renderedLength } },
    },
  }, root);
}

describe('production tuning UI and dev-lab guard', () => {
  it.each([
    '/repo/packages/core/src/rooms/reflectionControls.ts',
    '/repo/packages/core/src/rooms/warpControls.ts',
    '/worlds/jp-jungle-path/controls.ts',
    '/repo/worlds/jp-apartment/lightingControls.ts',
    'C:\\repo\\packages\\core\\src\\rooms\\warpControls.ts?lazy',
  ])('rejects emitted panel code even in a lazy chunk: %s', id => {
    expect(() => checkChunk(id)).toThrow('Development tuning UI must not ship');
  });

  it.each([
    ['/repo/labs/labShell.ts', '/repo'],
    ['/repo/remotion/WalkComposition.tsx', '/repo'],
    ['/repo/labs/night-train-combined.ts', '/repo'],
    ['C:\\repo\\labs\\night-train-shadows.ts?dev', 'C:\\repo'],
    ['c:\\repo\\labs\\night-train-shadows.ts', 'C:\\repo'],
    ['/real/repo/labs/labShell.ts', '/symlink/repo'],
    ['/home/ci/labs/jp-portals/labs/labShell.ts', '/home/ci/labs/jp-portals'],
  ])('rejects any dev-only lab module in production bundles: %s', (id, root) => {
    expect(() => checkChunk(id, 20, root)).toThrow('Development-only lab must not ship');
    expect(() => checkChunk(id, 0, root)).toThrow('Development-only lab must not ship');
  });

  it('allows app modules even when the repository lives under a parent folder named labs', () => {
    expect(() => checkChunk('/home/ci/labs/jp-portals/app/main.ts', 20, '/home/ci/labs/jp-portals')).not.toThrow();
    expect(() => checkChunk('C:\\ci\\labs\\jp-portals\\app\\main.ts', 20, 'c:\\ci\\labs\\jp-portals')).not.toThrow();
    expect(() => checkChunk('/external/node_modules/pkg/labs/index.js', 20, '/repo')).not.toThrow();
  });

  it.each([
    'labs/night-train-combined.html',
    'labs/lab.css',
    'remotion/index.html',
    'assets/labs/bundle.js',
  ])('rejects emitted lab HTML and assets from production output: %s', fileName => {
    expect(() => runBundle({
      [fileName]: { type: 'asset', fileName, source: '' },
    })).toThrow('Development-only lab must not ship');
  });

  it('blocks /labs routes on vite preview servers while allowing app routes', () => {
    const plugin = previewLabsGuard();
    const hook = plugin.configurePreviewServer!;
    const configure = typeof hook === 'function' ? hook : hook.handler;
    let middleware: ((req: { url?: string }, res: { statusCode: number; end: (body?: string) => void }, next: () => void) => void) | undefined;
    configure({
      middlewares: { use(fn: typeof middleware) { middleware = fn; } },
    } as Parameters<typeof configure>[0]);
    expect(middleware).toBeDefined();

    for (const blockedUrl of ['/labs', '/labs/', '/labs/walk-export.html', '/labs/night-train-combined.html?foo=1']) {
      let status = 200;
      let ended = false;
      let nextCalled = false;
      middleware!(
        { url: blockedUrl },
        { set statusCode(v: number) { status = v; }, get statusCode() { return status; }, end() { ended = true; } },
        () => { nextCalled = true; },
      );
      expect(status).toBe(404);
      expect(ended).toBe(true);
      expect(nextCalled).toBe(false);
    }

    let nextCalled = false;
    middleware!(
      { url: '/?world=jp-night-train' },
      { statusCode: 200, end() {} },
      () => { nextCalled = true; },
    );
    expect(nextCalled).toBe(true);
  });

  it('allows production artwork and controls eliminated by tree shaking', () => {
    expect(() => checkChunk('/repo/packages/core/src/rooms/warpVariants/claude/floor.ts')).not.toThrow();
    expect(() => checkChunk('/repo/packages/core/src/rooms/reflectionControls.ts', 0)).not.toThrow();
  });
});
