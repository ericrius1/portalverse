/**
 * The Resonance Hall drawn with weft, on the device Portalverse shares (one renderer per device, shared by every mount
 * of the room: the room you're in and its portal previews). Each view the engine asks for runs:
 *
 *   once a frame   the pianist posed (cast) and her bones sent up, the keys' presses, and the
 *                  fire's shadow map drawn again (she moves): a perspective view from the fire out through the opening
 *   scene          the hall (hallMesh.ts / hall.wgsl), the keys, the pianist; the glass pipes; the flames and embers
 *   bloom          the bright parts at half size into a mip chain
 *   post           shimmer, the air's glow and the moon's shafts, the acoustic paths, bloom: into the
 *                  layer's colour, which the engine tone-maps and composites with depth under its own scene
 */
import { Camera, MipChain, Ref, type Kit, type RunEntry, type StorageBuffer, type Texture, type UniformBuffer } from '@ericrius1/weft';
import { WeftLayer } from '@portalverse/core/rooms/weft';
import { breathe } from '@portalverse/core/rooms/kit';
import type { GpuContext, GpuLayerView } from '@portalverse/core/types';
import hallShader from './shaders/hall.wgsl';
import keysShader from './shaders/keys.wgsl';
import fireShader from './shaders/fire.wgsl';
import pipesShader from './shaders/pipes.wgsl';
import postShader from './shaders/post.wgsl';
import bloomShader from './shaders/bloom.wgsl';
import { PianistBody } from './pianist';
import { buildHall } from './hallMesh';
import { FIRE, MOON_DIR, PIANO, PIANO_SOURCE, PIPES, PIPE_FOOT, PIPE_R, pipeLength, type V3 } from './layout';
import { midiHz, pipeHz, speedOfSound } from './physics';
import { T_MAX, T_MIN, type HallState } from './state';

const SHADOW_SIZE = 2048;
const ADD = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } as const;
const OVER = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } as const;
const sat = (x: number) => Math.min(1, Math.max(0, x));

class HallRenderer {
  readonly layer: WeftLayer;
  /** the mount whose state drives the picture (the active one when there is one) */
  state: HallState | null = null;
  private readonly kit: Kit;
  private readonly G: UniformBuffer<never>;
  private readonly shadowCam = new Camera();
  private readonly scenePass: RunEntry;
  private readonly bloomPass: RunEntry;
  private readonly postPass: RunEntry;
  private readonly shadowPass: RunEntry;
  private readonly keysBuf: StorageBuffer;
  private pianist: PianistBody | null = null;
  private bloomTex: Texture | null = null;
  private bloomChain: MipChain | null = null;
  private bloomSize: [number, number] = [0, 0];
  private bloomVp: number[] = [0, 0, 1, 1];
  private lastTime = Number.NaN;
  private flick = 0;
  readonly ready: Promise<void>;

  constructor(gpu: GpuContext) {
    this.layer = new WeftLayer(gpu, { near: 0.05, frame: view => this.frame(view) });
    const kit = (this.kit = this.layer.kit);
    this.G = kit.uniforms(hallShader.structs.Globals, 'hall.globals') as UniformBuffer<never>;

    // ---- the fire's shadow: a wide perspective view from the fire out through the opening
    const shadowTex = kit.texture({ label: 'hall.shadow', format: 'depth32float', size: [SHADOW_SIZE, SHADOW_SIZE], usage: ['render', 'sample'] });
    const cam = this.shadowCam;
    cam.fovY = (150 * Math.PI) / 180;
    cam.near = 0.08;
    const eye: V3 = [FIRE[0] - 0.05, FIRE[1] + 0.25, FIRE[2]];
    cam.lookAt(eye, [eye[0] + 1, eye[1] - 0.05, eye[2]]);
    const shadowView = kit.view(cam, [SHADOW_SIZE, SHADOW_SIZE], 'hall.fire');
    shadowView.update(true);
    this.G.set({ shadowVP: cam.viewProj } as never);
    const shadow = kit.pass({ label: 'hall.shadow', view: shadowView, depth: { target: shadowTex, clear: 0 } });

    // ---- the hall's geometry, built in a worker once a session (placeholders until it's up)
    const noVerts = kit.storage({ label: 'hall.mesh.none', size: 40 * 3 });
    const noIdx = kit.storage({ label: 'hall.mesh.noidx', size: 12, usage: ['index', 'copy-dst'] });
    const meshVerts = new Ref(() => this.meshV ?? noVerts);
    const hallIdx = { buffer: new Ref(() => this.meshI ?? noIdx), format: 'uint32' as const };
    const meshCount = () => this.meshCount;
    const meshOn = () => this.meshCount > 0;
    shadow.draw(hallShader, { label: 'hall.mesh.shadow', vertex: 'vsShadow', fragment: null, indices: hallIdx, bind: { G: this.G, verts: meshVerts } as never, count: meshCount, enabled: meshOn, cull: 'none' });
    this.shadowPass = shadow;

    // ---- the scene
    const sceneTex = this.layer.target('scene', 'rgba16float');
    const scene = kit.pass({
      label: 'hall.scene',
      color: [{ target: sceneTex, clear: [0, 0, 0, 1] }],
      depth: { target: this.layer.depth, clear: 0 },
      viewport: this.layer.viewport,
      phases: ['opaque', 'glass', 'glow'],
    });
    const lit = { G: this.G, shadowMap: shadowTex };
    scene.draw(hallShader, { label: 'hall.mesh', indices: hallIdx, bind: { ...lit, verts: meshVerts } as never, count: meshCount, enabled: meshOn, cull: 'none', phase: 'opaque', depthLayer: 'base' });
    this.keysBuf = kit.storage({ label: 'hall.keys', size: 88 * 4, usage: ['storage', 'copy-dst'] });
    scene.draw(keysShader, {
      label: 'hall.keys', bind: { ...lit, keys: this.keysBuf } as never, count: 36, instances: 88, cull: 'none', phase: 'opaque', depthLayer: 'detail',
      constants: { PX: PIANO.x, PZ: PIANO.z, KEY_TOP: PIANO.keyTop },
    });
    // (the pianist's draws join the pass when her body has loaded: see loadPianist)
    const pipesU = kit.uniforms(pipesShader.structs.Pipes, 'hall.pipes');
    pipesU.set({ at: PIPES.map(p => [p.x, p.z, pipeLength(midiHz(p.note)), 0] as [number, number, number, number]) } as never);
    scene.draw(pipesShader, {
      label: 'hall.pipes', bind: { G: this.G, P: pipesU } as never, count: 28 * 24 * 6, instances: PIPES.length, cull: 'none',
      depthWrite: false, blend: OVER, phase: 'glass', constants: { PIPE_R, FOOT: PIPE_FOOT },
    });
    scene.draw(fireShader, { label: 'hall.flames', vertex: 'vsFlames', fragment: 'fsFlames', bind: { G: this.G } as never, count: 36, cull: 'none', depthWrite: false, blend: ADD, phase: 'glow' });
    scene.draw(fireShader, { label: 'hall.embers', vertex: 'vsEmbers', fragment: 'fsEmbers', bind: { G: this.G } as never, count: 6, instances: 220, cull: 'none', depthWrite: false, blend: ADD, phase: 'glow' });

    // ---- the bloom's half-size chain (sized to the largest view: see fitBloom)
    this.fitBloom(64, 64);
    const bloomTarget = new Ref(() => this.bloomTex!.mip(0));
    const bloomPass = kit.pass({ label: 'hall.bloom', color: [{ target: bloomTarget, clear: [0, 0, 0, 1] }], viewport: () => this.bloomVp });
    bloomPass.fullscreen(bloomShader, { label: 'hall.bloom.pre', bind: { G: this.G, sceneTex } as never });

    // ---- the post pass into the layer's colour
    const post = kit.pass({ label: 'hall.post', color: [{ target: this.layer.color, clear: false }], viewport: this.layer.viewport });
    post.fullscreen(postShader, {
      label: 'hall.post',
      bind: { G: this.G, shadowMap: shadowTex, sceneTex, depthTex: this.layer.depth, bloomTex: new Ref(() => this.bloomTex) } as never,
    });
    this.scenePass = scene;
    this.bloomPass = bloomPass;
    this.postPass = post;
    this.passes = { scene, shadow, lit };
    this.ready = (async () => {
      await Promise.all([kit.ready([shadow, scene, bloomPass, post]), this.loadMesh()]);
      await this.bloomChain?.ready();
      await this.loadPianist();
    })();
  }

  private readonly passes: { scene: import('@ericrius1/weft').RenderPass; shadow: import('@ericrius1/weft').RenderPass; lit: Record<string, unknown> };

  private async loadMesh(): Promise<void> {
    // built here in small stages, its coplanar faces separated in a worker, uploaded in slices: no frame held up
    const built = (await buildHall(breathe)).data({ separateCoplanar: false });
    await breathe();
    let data = await new Promise<{ vertices: ArrayBuffer; indices: ArrayBuffer } | null>(resolve => {
      const worker = new Worker(new URL('./coplanar.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = e => { worker.terminate(); resolve(e.data); };
      worker.onerror = e => {
        console.warn('[resonance-hall] the coplanar worker failed', e.message);
        worker.terminate();
        resolve(null);
      };
      worker.postMessage({ vertices: built.vertices, indices: built.indices.buffer }, [built.vertices, built.indices.buffer]);
    });
    if (!data) {
      // (without the worker the faces stay as built: a hair of z-fighting where two overlap, still a hall)
      const again = (await buildHall(breathe)).data({ separateCoplanar: false });
      data = { vertices: again.vertices, indices: again.indices.buffer };
    }
    const kit = this.kit;
    const v = kit.storage({ label: 'hall.mesh.verts', size: data.vertices.byteLength, usage: ['storage', 'copy-dst'] });
    const i = kit.storage({ label: 'hall.mesh.idx', size: data.indices.byteLength, usage: ['index', 'copy-dst'] });
    // (in 1 MiB slices with a breath between: the upload never holds a frame up)
    for (const [buf, bytes] of [[v, data.vertices], [i, data.indices]] as const) {
      for (let at = 0; at < bytes.byteLength; at += 1 << 20) {
        buf.write(new Uint8Array(bytes, at, Math.min(1 << 20, bytes.byteLength - at)), at);
        await breathe();
      }
    }
    this.meshV = v;
    this.meshI = i;
    this.meshCount = data.indices.byteLength / 4;
  }

  private meshV: StorageBuffer | null = null;
  private meshI: StorageBuffer | null = null;
  private meshCount = 0;

  private async loadPianist(): Promise<void> {
    const body = await PianistBody.load(this.kit);
    if (!body) return;
    await breathe();
    const { scene, shadow, lit } = this.passes;
    body.draw(scene, lit.G, lit.shadowMap);
    body.draw(shadow, lit.G, lit.shadowMap, true);
    await this.kit.ready([scene, shadow]);
    this.pianist = body;
  }

  /** the bloom chain grown to half the largest view (it never shrinks: views of many sizes share it) */
  private fitBloom(w: number, h: number): void {
    const bw = Math.max(16, Math.ceil(w / 2)), bh = Math.max(16, Math.ceil(h / 2));
    if (this.bloomTex && bw <= this.bloomSize[0] && bh <= this.bloomSize[1]) return;
    const nw = Math.max(bw, this.bloomSize[0]), nh = Math.max(bh, this.bloomSize[1]);
    const old = this.bloomTex, oldChain = this.bloomChain;
    this.bloomTex = this.kit.texture({ label: 'hall.bloom', format: 'rgba16float', size: [nw, nh], mips: 'full', usage: ['render', 'sample'] });
    this.bloomChain = new MipChain(this.kit, this.bloomTex);
    this.bloomSize = [nw, nh];
    if (old) setTimeout(() => { oldChain?.dispose(); this.kit.release(old); }, 500);
  }

  /** this frame's lighting and air (all views share them) */
  private frameWork(view: GpuLayerView, S: HallState | null): RunEntry[] {
    const work: RunEntry[] = [];
    const air = S?.air ?? { temperature: 20, humidity: 45 };
    const t = view.time;
    // (the fire's flicker: a few incommensurate sines and a little chance)
    this.flick += (Math.random() - 0.5) * 0.3 - this.flick * 0.15;
    const flicker = sat(0.55 + 0.18 * Math.sin(t * 7.3) + 0.12 * Math.sin(t * 13.1 + 1.3) + 0.1 * Math.sin(t * 2.1) + this.flick);
    const fire = S?.fire ?? 0.9;
    const I = 5.5 * Math.pow(fire, 1.15) * (0.85 + 0.3 * flicker);
    const temp01 = sat((air.temperature - T_MIN) / (T_MAX - T_MIN));
    this.G.set({
      fire: [FIRE[0], FIRE[1], FIRE[2], fire],
      fireColor: [1.0 * I, 0.43 * I, 0.13 * I, flicker],
      moonDir: [MOON_DIR[0], MOON_DIR[1], MOON_DIR[2], sat((6 - air.temperature) / 20)],
      moonColor: [0.2, 0.27, 0.42, t],
      ambient: [0.024, 0.024, 0.03, temp01],
      source: [PIANO_SOURCE[0], PIANO_SOURCE[1], PIANO_SOURCE[2], 0],
      heat: [0.35 + 1.4 * Math.pow(temp01, 1.4) * fire, 0.016 + 0.018 * temp01, sat(-air.temperature / 15), (temp01 - 0.45) * 1.4],
      pipes: [...PIPES.map(p => pipeHz(midiHz(p.note), air)), 0.75] as [number, number, number, number],
      dial: [temp01, temp01, 0, 0],
    } as never);

    const ear = S?.listener;
    this.G.set({ listener: ear ? [...ear, S.paths ? 1 : 0] : [0, 0, 0, 0],
      waves: [0, speedOfSound(air) / (S?.slow ?? 70), 0, 0] } as never);

    // the pianist on the score's clock, her keys with her
    const P = this.pianist;
    if (P) {
      P.update(Math.min(view.dt, 1 / 20), S?.score ?? (t % PianistBody.duration), S?.listener && Math.hypot(S.listener[0] - PIANO.x, S.listener[2] - PIANO.z) < 4.5 && (S.time % 11) < 2.6 ? S.listener : null);
      this.keysBuf.write(P.keyState);
      work.push(this.shadowPass);
    } else if (Number.isNaN(this.lastTime)) {
      work.push(this.shadowPass);
    }
    return work;
  }

  private frame(view: GpuLayerView): readonly RunEntry[] {
    const firstView = view.time !== this.lastTime;
    this.fitBloom(view.width, view.height);
    const [x, y, w, h] = view.viewport;
    this.bloomVp = [Math.floor(x / 2), Math.floor(y / 2), Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2))];
    const S = this.state;
    const work = firstView ? this.frameWork(view, S) : [];
    this.lastTime = view.time;
    const active = view.mode === 'active';
    // Portal previews take fewer steps through the moonlight.
    this.G.set({
      vp: [x, y, w, h],
      quality: [active ? 18 : 6, 0, 0, 0.55],
    } as never);
    return [...work, this.scenePass, this.bloomPass, this.bloomChain!, this.postPass];
  }
}

const renderers = new WeakMap<GPUDevice, HallRenderer>();

/** the hall's renderer on this device, made on first use */
export function hallRenderer(gpu: GpuContext): HallRenderer {
  let r = renderers.get(gpu.device);
  if (!r) {
    r = new HallRenderer(gpu);
    renderers.set(gpu.device, r);
    if (import.meta.env.DEV) (window as unknown as { resonance: HallRenderer }).resonance = r;
  }
  return r;
}
