import { WorldEngine } from '../packages/core/src/engine/WorldEngine';
import { WorldRegistry } from '../packages/core/src/portal/registry';
import { buildTourCatalog, hardwareCapture, type WalkExportSettings } from '../packages/core/src/walk/walkSettings';
import { buildWalkPlan, sampleRoute } from '../packages/core/src/walk/walkPaths';
import { WalkCameraDriver } from '../packages/core/src/walk/walkCamera';
import type { WorldModule } from '../packages/core/src/types';

const modules = import.meta.glob<{ default: WorldModule }>('../worlds/*/index.ts');
const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export interface CaptureOptions { requireWebGPU: boolean; loadDelayMs?: number; stallFrame?: number; stallMs?: number }
export class WalkSession {
  plan;
  frame = 0;
  private engine?: WorldEngine;
  private opening?: WorldEngine;
  private preparingOpening?: Promise<WorldEngine>;
  private openingStep = 0;
  private stalled = false;
  private needsReplay = false;

  constructor(private viewport: HTMLElement, readonly settings: WalkExportSettings, private options: CaptureOptions, private fixed: boolean) {
    this.plan = buildWalkPlan(settings);
  }

  get backend() { return this.engine!.getRenderBackendInfo(); }
  get roomId() { return this.engine?.getCurrentWorldId() ?? ''; }
  get pose() {
    const e = this.opening?.renderer.domElement.style.opacity === '1' ? this.opening : this.engine!;
    return { room: this.roomId, frame: this.frame, time: this.frame / this.settings.fps, sceneTime: e.simulationTime,
      position: e.camera.position.toArray(), rotation: e.camera.quaternion.toArray(), warp: e.portalWarp };
  }

  private async createOpeningEngine() {
    const catalog = buildTourCatalog(this.settings.rooms);
    const loaders = Object.fromEntries(catalog.map(room => {
      const load = modules[`../worlds/${room.id}/index.ts`];
      if (!load) throw new Error(`No local world module for ${room.id}`);
      return [room.id, async () => {
        if (this.options.loadDelayMs) await sleep(this.options.loadDelayMs);
        return load();
      }];
    }));
    const registry = new WorldRegistry({ version: 1, worlds: catalog, defaultWorldId: catalog[0].id }, loaders);
    const engine = new WorldEngine(this.viewport, '#d9ad5b', { catalog, manualClock: true, strictCapture: true,
      loadLocalWorld: id => registry.loadWorld(id) });
    engine.renderer.domElement.style.opacity = '0';
    try {
      await engine.init();
      const backend = engine.getRenderBackendInfo();
      if (this.options.requireWebGPU && !hardwareCapture(backend)) {
        throw new Error(`Hardware WebGPU required. Backend ${backend.backendName}, fallback adapter ${backend.isFallbackAdapter}`);
      }
      if (this.fixed) engine.setFixedViewport(this.settings.width, this.settings.height, this.settings.renderScale);
      engine.camera.fov = this.settings.fov;
      engine.camera.updateProjectionMatrix();
      await engine.mountWorld(catalog[0].id);
      engine.setCameraDriver(new WalkCameraDriver(this.plan, this.settings, this.plan.leadFrames / this.settings.fps));
      await engine.preloadAdjacentRooms();
      await engine.warmUpPortals();
      await engine.stepFrame(0);
      return engine;
    } catch (error) {
      await this.release(engine);
      throw error;
    }
  }

  async init() {
    const engine = await this.createOpeningEngine();
    this.engine = engine;
    try {
      for (let f = 0; f < this.plan.leadFrames; f++) await engine.stepFrame(1 / this.settings.fps);
      engine.renderer.domElement.style.opacity = '1';
      await paint();
      this.frame = 0;
      this.needsReplay = false;
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }

  private async matchOpening(frame: number) {
    const { totalFrames, leadFrames } = this.plan;
    const step = frame - (totalFrames - leadFrames);
    if (!leadFrames) return;
    if (step < 0) {
      if (!this.fixed && step >= -4 * this.settings.fps && !this.preparingOpening) {
        // Let interactive playback continue while the returning room compiles.
        this.preparingOpening = this.createOpeningEngine();
        void this.preparingOpening.catch(() => {}); // Observed at the handoff.
      }
      return;
    }
    if (!this.opening) {
      this.opening = await (this.preparingOpening ?? this.createOpeningEngine());
      this.preparingOpening = undefined;
      this.openingStep = 0;
    }
    while (this.openingStep < step) {
      await this.opening.stepFrame(1 / this.settings.fps);
      this.openingStep++;
    }
    // Both cameras travel the same path. Finish the dissolve early so the
    // frames on either side of the seam come solely from the same animation.
    const t = Math.min(1, step / Math.max(1, Math.floor(leadFrames * .7)));
    this.opening.renderer.domElement.style.opacity = String(t * t * (3 - 2 * t));
    if (frame === totalFrames) {
      const previous = this.engine;
      this.engine = this.opening;
      this.opening = undefined;
      await this.release(previous);
    }
  }

  async seek(target: number, fromFirstLap = false) {
    if (!Number.isInteger(target) || target < 0 || target > this.plan.totalFrames) throw new Error('Frame outside the walk');
    if (!this.engine || target < this.frame || (fromFirstLap && this.needsReplay)) {
      await this.dispose();
      await this.init();
    }
    try {
      while (this.frame < target) {
        const next = this.frame + 1;
        const hold = next === this.options.stallFrame && !this.stalled;
        await this.engine!.stepFrame(1 / this.settings.fps, hold ? async () => {
          this.stalled = true;
          await sleep(this.options.stallMs ?? 0);
        } : undefined);
        await this.matchOpening(next);
        this.frame = next;
      }
    } catch (error) {
      // A failed pre-draw barrier can leave simulation one step ahead of the canvas.
      // Start the next request from a fresh engine and replay the requested frame.
      await this.dispose();
      throw error;
    }
  }

  wrap() { this.frame = 0; this.needsReplay = !this.plan.leadFrames; }

  async redraw() {
    await this.engine!.stepFrame(0);
    await this.matchOpening(this.frame);
  }

  async tune(settings: WalkExportSettings) {
    // Rebuild the short overlap at the new speed, pose and lens settings.
    await this.discardOpening();
    const retime = settings.speed !== this.settings.speed || settings.fps !== this.settings.fps ||
      settings.pathSmoothing !== this.settings.pathSmoothing;
    const engine = this.engine!;
    if (retime) {
      // Keep the walker in the same place in the room while the timeline changes.
      const old = this.plan;
      const here = sampleRoute(old, old.startDistance + this.frame * old.totalDistance / old.totalFrames);
      this.plan = buildWalkPlan(settings);
      const { segments, startDistance, totalDistance, totalFrames } = this.plan;
      const segment = segments.find(s => s.id === here.segment.id)!;
      const travel = segment.start + segment.length * here.s / here.segment.length - startDistance;
      const nearest = Math.round(travel / totalDistance * totalFrames);
      // Rounding at a threshold must leave promotion to the real crossing step.
      const candidates = [nearest, nearest - 1, nearest + 1].map(f => (f + totalFrames) % totalFrames);
      this.frame = candidates.find(f => sampleRoute(this.plan, startDistance + f * totalDistance / totalFrames).segment.id === this.roomId) ?? candidates[0];
    }
    Object.assign(this.settings, settings);
    if (retime) engine.setCameraDriver(new WalkCameraDriver(this.plan, this.settings, engine.simulationTime - this.frame / settings.fps));
    engine.camera.fov = settings.fov;
    engine.camera.updateProjectionMatrix();
    this.needsReplay = true;
  }

  private async release(engine?: WorldEngine) {
    if (!engine) return;
    try {
      await engine.dispose();
    } finally {
      engine.renderer.domElement.remove();
    }
  }

  private async discardOpening() {
    const opening = this.opening ?? await this.preparingOpening?.catch(() => undefined);
    this.preparingOpening = undefined;
    this.opening = undefined;
    await this.release(opening);
  }

  async dispose() {
    const current = this.engine;
    this.engine = undefined;
    await Promise.all([this.release(current), this.discardOpening()]);
  }
}

export async function captureHost(viewport: HTMLElement, query: URLSearchParams) {
  document.body.classList.add('walk-capture-mode');
  // Only the embedding composition may drive this session. Bind replies to its origin.
  let session: WalkSession | undefined;
  let origin: string | undefined;
  let queue = Promise.resolve();
  let presented = false;
  let permitReload: (() => void) | undefined;
  let reloadBarrier: Promise<void> | undefined;
  import.meta.hot?.on('vite:beforeFullReload', () => {
    if (!presented || window.parent === window) return;
    // Remotion may still be photographing the acknowledged frame. Wait until it
    // requests the next one before allowing Vite to replace this document.
    reloadBarrier ??= new Promise<void>(resolve => { permitReload = resolve; });
    return reloadBarrier;
  });
  window.addEventListener('message', e => {
    if (e.source !== window.parent || !e.data || (origin && e.origin !== origin)) return;
    if (e.data.type !== 'walk:init' && e.data.type !== 'walk:frame') return;
    origin = e.origin;
    const msg = e.data;
    if (msg.type === 'walk:frame' && permitReload) {
      permitReload();
      return; // The composition resends this frame after the new host initializes.
    }
    const reply = (data: object) => window.parent.postMessage({ ...data, request: msg.request }, e.origin);
    queue = queue.then(async () => {
      if (msg.type === 'walk:init') {
        const { walkSettings } = await import('../packages/core/src/walk/walkSettings');
        if (session) await session.dispose();
        session = new WalkSession(viewport, walkSettings(msg.settings), {
          requireWebGPU: msg.requireWebGPU !== false, loadDelayMs: Number(query.get('loadDelayMs')),
          stallFrame: Number(query.get('stallFrame')), stallMs: Number(query.get('stallMs')),
        }, true);
        if (session.plan.totalFrames !== msg.expectedTotalFrames || Math.abs(session.plan.totalDistance - msg.expectedTotalDistance) > 1e-8) throw new Error('CLI and capture lap geometry differ');
        await session.init();
        reply({ type: 'walk:inited', backend: session.backend, totalFrames: session.plan.totalFrames, pose: session.pose });
      } else {
        if (!session) throw new Error('Initialize capture before requesting frames');
        await session.seek(msg.frame);
        await paint();
        presented = true;
        reply({ type: 'walk:ready', frame: session.frame, pose: session.pose });
      }
    }).catch(error => reply({ type: 'walk:error', message: String(error) }));
  });
  window.parent.postMessage({ type: 'walk:host' }, '*');
}
