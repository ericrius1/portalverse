import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3, type WebGPURenderer } from 'three/webgpu';
import { pathCenter, pathWidth } from '../../../../../worlds/jp-jungle-path/path';
import { pathX, PATH_HALF_WIDTH } from '../../../../../worlds/jp-abyss/path';
import { GATE_Z as APARTMENT_GATE_Z } from '../../../../../worlds/jp-apartment/navigation';
import { ENTRANCE_POS } from '../../../../../worlds/eric-palace-lagoon/layout';
import { pathSurface, PORTAL_THRESHOLD_FRAME } from '../../../../../worlds/eric-palace-lagoon/path/curve';
import { routeGates } from '../../portal/roomLayout';
import { RoomInstance } from '../../engine/RoomInstance';
import type { PlayerView } from '../../types';
import { WorldEngine } from '../../engine/WorldEngine';
import { PortalPreviews } from '../../engine/PortalPreviews';
import { createArchwayPortal } from '../../engine/PortalMesh';
import { buildTourCatalog, encoderQuality, hardwareCapture, maxWalkSpeed, presets, walkSettings } from '../walkSettings';
import { buildWalkPlan, sampleRoute, sampleSegment } from '../walkPaths';
import { headBobble, WalkCameraDriver } from '../walkCamera';
import { WalkSession } from '../../../../../labs/walkSession';

describe('walking circuits', () => {
  it('draws the same moving reef exit on both sides of every dissolve frame', () => {
    const settings = walkSettings({preset:'rotation', speed:36.25, fps:30});
    const plan = buildWalkPlan(settings);
    const driver = new WalkCameraDriver(plan, settings, plan.leadFrames / settings.fps);
    const reef = settings.rooms[0];
    const gate = routeGates(reef, buildTourCatalog(settings.rooms))[1];
    const returning = createArchwayPortal(gate), opening = createArchwayPortal(gate);
    try {
      // The returning mesh has previously animated at other phases and may be culled.
      const earlier = plan.durationSec - 2;
      returning.update!(0, earlier, driver.portalShapeTime(reef, earlier));
      for (let f = 0; f <= plan.leadFrames; f++) {
        const time = f / settings.fps;
        const later = time + plan.durationSec;
        const pose = driver.portalShapeTime(reef, later);
        expect(pose).toBe(driver.portalShapeTime(reef, time));
        returning.advanceWhileHidden!(later, pose);
        returning.update!(0, later, pose);
        opening.update!(0, time, driver.portalShapeTime(reef, time));
        const a = returning.aperture.geometry, b = opening.aperture.geometry;
        const indices = b.getIndex()!.array.subarray(0, b.drawRange.count);
        expect(a.drawRange.count).toBeGreaterThan(0);
        expect(a.drawRange.count).toBe(b.drawRange.count);
        expect(a.getIndex()!.array.subarray(0, a.drawRange.count)).toEqual(indices);
        const count = 3 * (1 + Math.max(...indices));
        expect(a.getAttribute('position').array.subarray(0, count)).toEqual(b.getAttribute('position').array.subarray(0, count));
      }
      const cut = plan.leadFrames / settings.fps, dt = 1 / settings.fps;
      const pose = (time: number) => driver.portalShapeTime(reef, time)!;
      expect((pose(cut + dt) - pose(cut - dt)) / (2 * dt)).toBeCloseTo(1, 3);
      expect(driver.portalShapeTime(settings.rooms[1], cut)).toBeUndefined();
      const unmatched = walkSettings({...settings, matchLoopScene:false});
      expect(new WalkCameraDriver(buildWalkPlan(unmatched), unmatched).portalShapeTime(reef, cut)).toBeUndefined();
    } finally {
      returning.dispose!(); opening.dispose!();
    }
  });
  it.each([2, 16, maxWalkSpeed])('keeps the replay lead-in inside the opening room at %s m/s', speed => {
    for (const opening of ['jp-reef', 'jp-warp-jade', 'jp-night-train', 'jp-apartment']) {
      for (const fps of [24, 30, 60] as const) {
        const plan = buildWalkPlan(walkSettings({rooms:[opening,'jp-relay'],speed,fps}));
        expect(plan.leadFrames).toBeGreaterThanOrEqual(opening === 'jp-apartment' ? 1 : 2);
        expect(plan.totalFrames - plan.leadFrames).toBeGreaterThanOrEqual(plan.crossings[1]);
        for (let step = 0; step <= plan.leadFrames; step++) {
          const d = plan.startDistance + (step - plan.leadFrames) * plan.totalDistance / plan.totalFrames;
          const before = sampleRoute(plan,d);
          const after = sampleRoute(plan,d + plan.totalDistance);
          expect(before.segment.id).toBe(opening);
          expect(after.segment.id).toBe(opening);
          expect(after.s).toBeCloseTo(before.s, 10);
        }
      }
    }
  });
  it.each(['milestone','scenic','rotation','catalog'] as const)('closes the %s circuit', preset => {
    const settings = walkSettings({ preset });
    const catalog = buildTourCatalog(settings.rooms);
    const plan = buildWalkPlan(settings);
    expect(plan.segments.map(s => s.id)).toEqual(presets[preset]);
    expect(plan.totalFrames / settings.fps * plan.effectiveSpeed).toBeCloseTo(plan.totalDistance, 10);
    expect(plan.crossings).toHaveLength(catalog.length);
    for (const [i, room] of catalog.entries()) {
      const next = catalog[(i + 1) % catalog.length];
      expect(routeGates(room.id, catalog)[1].targetWorldId).toBe(next.id);
      const f = plan.crossings[i];
      expect(f).toBeGreaterThan(0);
      expect(f).toBeLessThan(plan.totalFrames);
      const roomAt = (n: number) => sampleRoute(plan, plan.startDistance + n * plan.totalDistance / plan.totalFrames).segment.id;
      expect(roomAt(f - 1)).toBe(room.id);
      expect(roomAt(f)).toBe(next.id);
    }
  });

  it.each([0, .35, 1])('keeps every threshold straight and the bends walkable at smoothing %s', pathSmoothing => {
    const plan = buildWalkPlan(walkSettings({ preset:'catalog', pathSmoothing }));
    expect(plan.segments.some(s => s.id === 'fishpond')).toBe(true);
    for (const { id, points } of plan.segments) {
      if (id === 'eric-palace-lagoon') {
        expect(points[0]).toMatchObject({ x: ENTRANCE_POS[0], y: ENTRANCE_POS[1], z: ENTRANCE_POS[2] });
        const [x, y, z] = PORTAL_THRESHOLD_FRAME.p;
        expect(points.at(-1)).toMatchObject({ x, y, z });
        continue;
      }
      const gateZ = points[0].z;
      expect(points.at(-1)!.z).toBe(-gateZ);
      for (const p of points) {
        if (gateZ - Math.abs(p.z) <= 5) expect([p.x,p.y]).toEqual([0,0]);
        if (id === 'jp-jungle-path') expect(Math.abs(p.x - pathCenter(p.z))).toBeLessThan(pathWidth(p.z) - .65);
        if (id === 'jp-abyss') expect(Math.abs(p.x - pathX(p.z))).toBeLessThan(PATH_HALF_WIDTH - .7);
      }
    }
  });

  it('crosses the compact apartment doors instead of walking beyond its walls', () => {
    const settings = walkSettings({ rooms: ['jp-apartment', 'jp-relay'] });
    const plan = buildWalkPlan(settings);
    const apartment = plan.segments[0];
    expect(apartment.points[0]).toMatchObject({ x: 0, y: 0, z: APARTMENT_GATE_Z });
    expect(apartment.points.at(-1)).toMatchObject({ x: 0, y: 0, z: -APARTMENT_GATE_Z });
    expect(apartment.length).toBeCloseTo(2 * APARTMENT_GATE_Z);
    const before = sampleRoute(plan, plan.startDistance + (plan.crossings[0] - 1) * plan.totalDistance / plan.totalFrames);
    const after = sampleRoute(plan, plan.startDistance + plan.crossings[0] * plan.totalDistance / plan.totalFrames);
    expect(before.segment.id).toBe('jp-apartment');
    expect(after.segment.id).toBe('jp-relay');
  });


  it('walks the east paving clear of the Ember fountain, fire stands and benches', () => {
    const settings = walkSettings({ rooms: ['jp-reef', 'eric-ember-havens'] });
    const plaza = buildWalkPlan(settings).segments[1];
    const diagonal = 18.6 / Math.sqrt(2);
    for (let s = 0; s <= plaza.length; s += .1) {
      const { x, z } = sampleSegment(plaza, s);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(x, z) - 16.4).toBeGreaterThan(.7);
      expect(Math.hypot(x - diagonal, Math.abs(z) - diagonal) - .66).toBeGreaterThan(.6);
      for (const angle of [Math.PI / 8, 3 * Math.PI / 8]) {
        const along = Math.abs(Math.abs(z) * Math.cos(angle) - x * Math.sin(angle));
        const across = Math.abs(x * Math.cos(angle) + Math.abs(z) * Math.sin(angle) - 19.2);
        expect(Math.hypot(Math.max(0, along - 1.6), Math.max(0, across - .3))).toBeGreaterThan(1);
      }
    }
  });

  it.each([
    { fps: 24, surfaceSmoothing: .55, eyeHeight: 1.65 },
    { fps: 60, surfaceSmoothing: 1, eyeHeight: 1.2 },
  ] as const)('keeps the camera at eye height above the Palace spiral at $fps fps', options => {
    const roomId = 'eric-palace-lagoon';
    const settings = walkSettings({ ...options, preset: 'custom', rooms: ['jp-reef', roomId], speed: maxWalkSpeed });
    const plan = buildWalkPlan(settings);
    const driver = new WalkCameraDriver(plan, settings);
    const dt = 1 / settings.fps;
    let highestDeck = 0;
    for (let frame = plan.crossings[0]; frame < plan.crossings[1]; frame++) {
      const pose = driver.step({ roomId, elapsed: frame * dt, dt, sampleSurfaceHeight: () => 0 });
      const deck = pathSurface(pose.x, pose.z, pose.y);
      if (pose.y < .5) continue; // Start above the flat plaza, on the ascending deck.
      highestDeck = Math.max(highestDeck, deck);
      const eye = pose.y + 1.65 + pose.offset.vertical;
      expect(Math.abs(eye - deck - settings.eyeHeight)).toBeLessThan(settings.bobble.verticalAmplitude + .02);
    }
    expect(highestDeck).toBeGreaterThan(25);
  });

  it('closes position, smoothed heading, eye height and bobble after stepping the entire milestone', () => {
    const settings = walkSettings({eyeHeight:2});
    const plan = buildWalkPlan(settings);
    const driver = new WalkCameraDriver(plan,settings);
    const step = (f: number) => {
      const roomId = sampleRoute(plan,plan.startDistance + f * plan.totalDistance / plan.totalFrames).segment.id;
      return driver.step({roomId, elapsed:f/settings.fps, dt:f ? 1/settings.fps : 0, sampleSurfaceHeight:() => 0});
    };
    const first = step(0);
    for (let f = 1; f < plan.totalFrames; f++) step(f);
    const last = step(plan.totalFrames);
    for (const key of ['x','y','z','pitch','yaw'] as const) expect(last[key]).toBeCloseTo(first[key], 10);
    for (const key of ['vertical','lateral','roll','pitch'] as const) expect(last.offset[key]).toBeCloseTo(first.offset[key],10);
    expect(first.offset.vertical).toBeCloseTo(.35,10);
    const bob = settings.bobble;
    expect(headBobble(3,100,{ ...bob, enabled:false })).toEqual({vertical:0,lateral:0,roll:0,pitch:0});
    expect(headBobble(3,100,bob,0)).toMatchObject({ lateral:0, roll:0, vertical:headBobble(3,100,bob).vertical });
  });
});

describe('manual frame presentation', () => {
  it('advances the active room with a player pose during silent capture and runs player-only callbacks during play', async () => {
    const [manifest] = buildTourCatalog(presets.milestone);
    const startAudio = vi.fn(), update = vi.fn();
    const room = await RoomInstance.mount({ manifest, mount(ctx) {
      ctx.onActivate(startAudio);
      ctx.onUpdate(() => update(ctx.mode, ctx.player));
    } }, {} as WebGPURenderer, [manifest]);
    const player = { position: new Vector3() } as PlayerView;
    try {
      room.activate(() => {}, player, 'entrance', 'capture');
      room.update(1 / 24, 1 / 24);
      expect(update).toHaveBeenCalledWith('active', player);
      expect(startAudio).not.toHaveBeenCalled();
      room.deactivate();
      room.activate(() => {}, player, 'entrance');
      expect(startAudio).toHaveBeenCalledOnce();
    } finally {
      room.dispose();
    }
  });

  it('hands off to a moving replay before the cut and continues it into the next lap', async () => {
    const settings = walkSettings({speed:maxWalkSpeed, fps:24});
    const walk = new WalkSession({} as HTMLElement, settings, {requireWebGPU:true}, true);
    const makeEngine = () => ({
      renderer:{ domElement:{style:{opacity:'0'}, remove:vi.fn()} },
      stepFrame:vi.fn(async (_dt: number) => {}), dispose:vi.fn(async () => {}),
    });
    const first = makeEngine(), replay = makeEngine();
    const create = vi.spyOn(walk as unknown as {createOpeningEngine(): Promise<typeof first>}, 'createOpeningEngine');
    create.mockResolvedValueOnce(first).mockResolvedValueOnce(replay);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => callback(0));
    try {
      await walk.init();
      const {totalFrames, leadFrames} = walk.plan;
      const openingSteps = first.stepFrame.mock.calls.slice();
      expect(openingSteps).toHaveLength(leadFrames);
      await walk.seek(totalFrames - 1);
      expect(replay.renderer.domElement.style.opacity).toBe('1');
      expect(replay.stepFrame.mock.calls).toEqual(openingSteps.slice(0,-1));
      await walk.seek(totalFrames);
      expect(replay.stepFrame.mock.calls).toEqual(openingSteps);
      expect(first.dispose).toHaveBeenCalledTimes(1);
      walk.wrap();
      await walk.seek(1);
      expect(replay.stepFrame).toHaveBeenCalledTimes(leadFrames + 1);
      expect(create).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      await walk.dispose();
    }
  });
  function engineFixture(waitForVisibleRooms: () => Promise<void>) {
    const clock = { frameId:0,time:0,deltaTime:0 };
    const submitted = vi.fn(async () => {});
    const drawFrame = vi.fn();
    const engine = Object.assign(Object.create(WorldEngine.prototype), {
      running:true, manualFrame:clock, elapsed:0, room:{}, previews:{ waitForVisibleRooms },
      advanceFrame(dt: number) { this.elapsed += dt; }, drawFrame,
      renderer:{ backend:{ isWebGPUBackend:true, device:{ queue:{onSubmittedWorkDone:submitted} } } },
    });
    return { engine:engine as WorldEngine, clock, submitted, drawFrame };
  }
  it('holds presentation through loading and a pre-draw stall, advancing simulation exactly once', async () => {
    let loaded!: () => void, release!: () => void, entered!: () => void;
    const preparing = new Promise<void>(r => { loaded = r; });
    const enteredHold = new Promise<void>(r => { entered = r; });
    const held = new Promise<void>(r => { release = r; });
    const { engine,clock,drawFrame,submitted } = engineFixture(() => preparing);
    const acknowledged = vi.fn();
    const frame = engine.stepFrame(1/30, () => { entered(); return held; }).then(acknowledged);
    expect(clock).toEqual({frameId:1,time:1/30,deltaTime:1/30});
    expect(drawFrame).not.toHaveBeenCalled();
    loaded(); await enteredHold;
    expect(drawFrame).not.toHaveBeenCalled();
    expect(acknowledged).not.toHaveBeenCalled();
    await expect(engine.stepFrame(1/30)).rejects.toThrow('idle');
    release(); await frame;
    expect(engine.simulationTime).toBe(1/30);
    for (const fn of [drawFrame,submitted,acknowledged]) expect(fn).toHaveBeenCalledTimes(1);
  });
  it('propagates a failed visible destination without presenting a frame', async () => {
    const previews = Object.create(PortalPreviews.prototype);
    previews.prepare = vi.fn(async () => { throw new Error('room compile failed'); });
    const { engine, drawFrame } = engineFixture(() => previews.waitForVisibleRooms({portals:[{portal:{targetWorldId:'jp-relay'}}]}));
    await expect(engine.stepFrame(0)).rejects.toThrow('room compile failed');
    expect(previews.prepare).toHaveBeenCalledWith('jp-relay',true);
    expect(drawFrame).not.toHaveBeenCalled();
  });
  it('seeds motion at the opening pose and applies eye offset once to the final crossing pose', () => {
    const camera = new PerspectiveCamera();
    const feet = new Vector3(0,0,36);
    const engine = Object.assign(Object.create(WorldEngine.prototype), {
      room:{ module:{manifest:{id:'jp-jungle-path'}},portals:[] }, elapsed:0, camera,
      previousFeet:new Vector3(), previousCamera:new Vector3(), syncPortalFrustum:vi.fn(),
      avatar:{position:feet,setInputLocked:vi.fn(),setFirstPerson:vi.fn(),syncRigTransform:vi.fn(),
        snapCameraToTarget() { camera.position.copy(feet); camera.position.y += 1.65; camera.rotation.set(0,0,0); }},
    });
    const offset = {vertical:.39,lateral:.024,roll:.004,pitch:.002};
    engine.setCameraDriver({ step:() => ({x:-6,y:0,z:0,yaw:0,pitch:0,offset}) });
    expect(engine.skipNextSpeedSample).toBe(true);
    expect(engine.previousFeet.toArray()).toEqual([-6,0,0]);
    expect(engine.previousCamera.equals(camera.position)).toBe(true);
    feet.set(0,1,36); // The receiving room has carried the feet through its entrance.
    engine.applyCameraOffset();
    expect(camera.position.toArray()).toEqual([offset.lateral,1+1.65+offset.vertical,36]);
  });
});

describe('capture settings', () => {
  it('gives every walk its own room order', () => {
    const rooms = [...presets.milestone];
    const preset = walkSettings();
    const custom = walkSettings({ preset: 'custom', rooms });
    preset.rooms.reverse();
    custom.rooms.pop();
    expect(rooms).toEqual(['jp-jungle-path', 'jp-relay']);
    expect(walkSettings().rooms).toEqual(rooms);
  });
  it('loads saved settings with native resolution and a matched seam by default', () => {
    expect(walkSettings({ speed:16 })).toMatchObject({renderScale:1, matchLoopScene:true});
    const fast = walkSettings({renderScale:2, speed:maxWalkSpeed, matchLoopScene:false});
    expect(buildWalkPlan(fast).leadFrames).toBe(0);
    expect(() => walkSettings({speed:maxWalkSpeed + 1})).toThrow();
    expect(() => walkSettings({renderScale:3 as 2})).toThrow();
  });
  it.each([['h264','.mp4',{crf:18}],['vp9','.webm',{crf:24}],['prores','.mov',{proResProfile:'hq'}]] as const)(
    'uses the matching container and quality for %s', (codec,ext,quality) => {
      const s = walkSettings({codec}); expect(s.outputFile.endsWith(ext)).toBe(true);
      expect(encoderQuality(s)).toEqual(quality);
    });
  it.each(['../escape.mp4','/abs.mp4','safe/../escape.mp4','wrong.mov'])('rejects %s', outputFile => {
    expect(() => walkSettings({outputFile})).toThrow();
  });
  it('requires a verified hardware adapter', () => {
    expect(hardwareCapture({isWebGPU:true,isFallbackAdapter:false})).toBe(true);
    for (const fallback of [true,null]) expect(hardwareCapture({isWebGPU:true,isFallbackAdapter:fallback})).toBe(false);
    expect(hardwareCapture({isWebGPU:false,isFallbackAdapter:null})).toBe(false);
  });
});
