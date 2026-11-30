import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import registry from '../../../../registry.json';
import type { RegistryFile, WorldContext, RoomCollider } from '../types';
import { catalogForTour } from '../portal/roomTour';
import { routeGates } from '../portal/roomLayout';
import { roomDoors, oppositeDoor, connectedRoomWindow } from '../portal/routeNetwork';
import { beginCrossing, carryThroughPortal, crossingYawDelta, resolveTransit, TRANSIT_FORCE_DEPTH, type CrossingSide } from '../engine/portalCrossing';
import { createArchwayPortal } from '../engine/PortalMesh';
import { PortalPreviews } from '../engine/PortalPreviews';
import { RoomInstance } from '../engine/RoomInstance';
import { mountWarpRoom, WARP_GALAXY_VIEWS, WARP_GATE_RADIUS, WARP_WALK_RADIUS } from '../rooms/warpRoom';
import { normalizeWarpSettings, warpDefaults } from '../rooms/warpTuning';
import { advanceGalaxyMotion } from '../rooms/warpMotion';
import { galaxyBasis } from '../rooms/warpSky';
import { followPlayer, type FloorGlowState } from '../rooms/warpFloor';

const catalog = catalogForTour(registry as unknown as RegistryFile, '').worlds;
const hubIds = ['jp-warp-jade', 'jp-warp-amber', 'jp-warp-violet'];
const orderedPolished = ['jp-reef', 'jp-jungle-path', 'jp-apartment', 'jp-relay', 'jp-abyss',
  'jp-visage', 'eric-palace-lagoon', 'laser-lab', 'alpine-sled', 'eric-biolum-grove',
  'eric-singing-dunes', 'honey-hood', 'doug-cassette-station', 'frostfire-hollow', 'eric-starlight-pavilion', 'eric-sun-observatory'];
const polished = catalog.filter(room => !hubIds.includes(room.id)).map(room => room.id);
const circuitVisits = polished.length + hubIds.length * 2;

describe('warp junction network', () => {
  it('preserves the catalog room order and junctions while admitting new main-branch rooms', () => {
    expect(polished.filter(id => orderedPolished.includes(id))).toEqual(orderedPolished);
    expect(polished).toEqual(expect.arrayContaining(['eric-ember-havens', 'eric-resonance-hall', 'eric-singing-dunes']));
    for (const [hub, previous] of [['jp-warp-jade', 'jp-abyss'], ['jp-warp-amber', 'eric-biolum-grove'], ['jp-warp-violet', 'eric-starlight-pavilion']]) {
      expect(routeGates(hub, catalog)[0].targetWorldId).toBe(previous);
    }
    const archived = new Set(registry.worlds.filter(room => room.inRotation === false || room.comparisonOnly).map(room => room.id));
    for (const room of catalog) {
      for (const portal of [...routeGates(room.id, catalog), ...(room.portals ?? [])]) {
        expect(archived.has(portal.targetWorldId)).toBe(false);
      }
    }
  });

  it('every doorway has a reciprocal receiving door, with no warp-to-warp connections', () => {
    for (const room of catalog) {
      for (const door of roomDoors(room.id, catalog)) {
        const back = roomDoors(door.targetWorldId, catalog).find(p => p.id === door.targetSpawnId)!;
        expect(back, `${room.id}:${door.id}`).toBeDefined();
        expect(back.targetWorldId).toBe(room.id);
        expect(back.targetSpawnId).toBe(door.id);
        if (hubIds.includes(room.id)) expect(polished).toContain(door.targetWorldId);
      }
    }
  });

  it('going straight from every door tours every active room and returns through its opposite', () => {
    for (const start of catalog) {
      for (const departure of roomDoors(start.id, catalog)) {
        let world = start.id;
        let door = departure.id;
        const states = new Set<string>();
        const visits: string[] = [];
        let last = departure;
        for (let step = 0; step <= circuitVisits; step++) {
          const state = `${world}:${door}`;
          if (states.has(state)) break;
          states.add(state);
          visits.push(world);
          last = roomDoors(world, catalog).find(p => p.id === door)!;
          world = last.targetWorldId;
          door = oppositeDoor(last.targetSpawnId!)!;
        }
        expect(world).toBe(start.id);
        expect(door).toBe(departure.id);
        expect(last.targetSpawnId).toBe(oppositeDoor(departure.id));
        expect(visits).toHaveLength(circuitVisits);
        expect(visits.filter(id => polished.includes(id)).sort()).toEqual([...polished].sort());
        for (const id of hubIds) expect(visits.filter(visited => visited === id)).toHaveLength(2);
      }
    }
  });

  it('retains catalog order for every polished room on the full forward circuit', () => {
    const visits: string[] = [];
    let id = 'jp-reef';
    let door = 'exit';
    for (let i = 0; i < circuitVisits; i++) {
      if (polished.includes(id)) visits.push(id);
      const link = roomDoors(id, catalog).find(p => p.id === door)!;
      id = link.targetWorldId;
      door = oppositeDoor(link.targetSpawnId!)!;
    }
    expect(visits).toEqual(polished);
    expect(id).toBe('jp-reef');
    expect(door).toBe('exit');
  });

  it('preloads real connections two steps away rather than old catalog neighbors', () => {
    const window = connectedRoomWindow(catalog, 'jp-warp-jade');
    const direct = window.filter(r => r.distance === 1).map(r => r.id);
    expect(direct.sort()).toEqual(['jp-abyss', 'jp-visage', 'jp-jungle-path', 'jp-apartment'].sort());
    expect(window.map(r => r.id)).not.toContain('jp-warp-jade');
    expect(new Set(window.map(r => r.id)).size).toBe(window.length);
    expect(connectedRoomWindow(catalog, 'jp-jungle-path', 1, 1).map(r => r.id))
      .toEqual(['jp-warp-jade', 'jp-reef']);
  });

  it('uses compact actual doorway anchors for walking, previews, and safe spawn positions', async () => {
    for (const [index, id] of hubIds.entries()) {
      const manifest = catalog.find(room => room.id === id)!;
      const room = await RoomInstance.mount({ manifest,
        mount: ctx => mountWarpRoom(ctx, manifest.accentColor, index + 1),
      }, {} as THREE.WebGPURenderer);
      try {
        expect(room.portals).toHaveLength(4);
        for (const portal of room.portals) {
          expect(portal.group.name).toBe('Organic portal');
          expect(portal.group.children).toHaveLength(2);
          expect(portal.containsOpeningPoint).toBeTypeOf('function');
        }
        const entrance = room.portals.find(p => p.portal.id === 'entrance')!.portal;
        const exit = room.portals.find(p => p.portal.id === 'exit')!.portal;
        expect(entrance.position).toEqual([0, 0, WARP_GATE_RADIUS]);
        expect(exit.position).toEqual([0, 0, -WARP_GATE_RADIUS]);
        expect(entrance.position[2] - exit.position[2]).toBe(24);
        for (const end of ['entrance', 'exit'] as const) {
          const sign = end === 'entrance' ? 1 : -1;
          const anchor = room.portalAnchor(end);
          expect(anchor.position).toEqual([0, 0, sign * WARP_GATE_RADIUS]);
          expect(room.spawn(end).position).toEqual([0, 0, sign * (WARP_GATE_RADIUS - 0.5)]);
          const source = routeGates(end === 'entrance' ? entrance.targetWorldId : exit.targetWorldId, catalog)
            .find(p => p.targetWorldId === id)!;
          const heading = end === 'entrance' ? 0 : Math.PI;
          const delta = crossingYawDelta(source.yaw!, 1, anchor.yaw);
          expect(Math.sin(delta)).toBeCloseTo(0);
          expect(Math.cos(delta)).toBeCloseTo(1);
          const step = new THREE.Vector3(0, 0, -0.3).applyAxisAngle(new THREE.Vector3(0, 1, 0), heading);
          const landed = carryThroughPortal(new THREE.Vector3(...source.position).add(step),
            new THREE.Vector3(...source.position), delta, new THREE.Vector3(...anchor.position));
          expect(landed.z).toBeCloseTo(sign * (WARP_GATE_RADIUS - 0.3));
        }
      } finally { room.dispose(); }
    }
  });
});

const mountJunction = async (player: THREE.Vector3 | null = null, number = 1) => {
  const scene = new THREE.Scene();
  const cleanups: Array<() => void> = [];
  const updates: Array<(dt: number, elapsed: number) => void> = [];
  let collider!: RoomCollider;
  let height!: (x: number, z: number) => number;
  let yields = 0;
  await mountWarpRoom({ scene, player: player ? { position: player } : null,
    onDispose: fn => cleanups.push(fn), onUpdate: fn => updates.push(fn),
    setTerrainHeight: fn => { height = fn; }, setCollider: value => { collider = value; },
    breathe: async () => { yields++; },
  } as Partial<WorldContext> as WorldContext, '#70dfbd', number);
  const tick = (dt = 1 / 60) => updates.forEach(fn => fn(dt, 0));
  return { scene, cleanups, collider, height, yields, tick };
};

it('reveals the other warp doorways over half a second, preserves the arrival, and replays on re-entry', async () => {
  const manifest = catalog.find(room => room.id === 'jp-warp-jade')!;
  const room = await RoomInstance.mount({ manifest, mount: ctx => mountWarpRoom(ctx, manifest.accentColor, 1) }, {} as THREE.WebGPURenderer);
  const regular = await RoomInstance.mount({ manifest: catalog.find(room => room.id === 'jp-reef')!, mount: () => {} }, {} as THREE.WebGPURenderer);
  try {
    const arrival = room.portals.find(p => p.portal.id === 'west')!;
    const others = room.portals.filter(p => p !== arrival);
    for (const portal of room.portals) {
      expect(portal.aperture.scale.x).toBeCloseTo(.08);
      expect(portal.aperture.position.y).toBeCloseTo(2.85 * .8);
      expect(portal.group.children[1].position.y).toBeCloseTo(2.85 * .8);
    }
    room.update(3, 3); // Preview time must not consume the entrance animation.
    for (const portal of room.portals) expect(portal.aperture.scale.x).toBeCloseTo(.08);
    room.activate(() => {}, null, 'west');
    expect(arrival.aperture.scale.x).toBeCloseTo(.8);
    for (const portal of others) expect(portal.aperture.scale.x).toBeCloseTo(.08);
    room.update(.25, 3.25);
    for (const portal of others) {
      expect(portal.aperture.scale.x).toBeCloseTo(.44);
      expect(portal.portalCenterY).toBeCloseTo(2.85 * .8);
      expect(portal.aperture.position.y).toBeCloseTo(2.85 * .8);
      expect(portal.triggerCenter.y).toBeCloseTo(portal.portalCenterY!);
      expect(portal.group.children[1].scale.x).toBeCloseTo(.44);
    }
    expect(arrival.aperture.scale.x).toBeCloseTo(.8);
    room.update(.25, 3.5);
    for (const portal of room.portals) expect(portal.aperture.scale.x).toBeCloseTo(.8);
    room.deactivate();
    room.update(5, 8.5);
    for (const portal of room.portals) {
      expect(portal.aperture.scale.x).toBeCloseTo(.08);
      expect(portal.aperture.position.y).toBeCloseTo(2.85 * .8);
    }
    // The ordinary-room entrance window stays big while the doors inside are small.
    for (const portal of regular.portals) expect(portal.aperture.scale.x).toBeCloseTo(.8);
    room.activate(() => {}, null, 'exit');
    expect(room.portals.find(p => p.portal.id === 'exit')!.aperture.scale.x).toBeCloseTo(.8);
    expect(arrival.aperture.scale.x).toBeCloseTo(.08);
    room.update(.5, 4);
    for (const portal of room.portals) expect(portal.aperture.scale.x).toBeCloseTo(.8);
    regular.activate(() => {}, null, 'entrance');
    regular.update(.25, 1);
    for (const portal of regular.portals) expect(portal.aperture.scale.x).toBeCloseTo(.8);
  } finally { room.dispose(); regular.dispose(); }
});

it('lets third-person feet and chase cameras cross all four gates before the collider stops them', async () => {
  const room = await mountJunction();
  try {
    for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      for (const offset of [0, 1.8]) {
        const forward = new THREE.Vector3(dx, 0, dz);
        const feet = forward.clone().multiplyScalar(WARP_GATE_RADIUS - .3).add(new THREE.Vector3(dz * offset, 0, -dx * offset));
        const camera = feet.clone().addScaledVector(forward, -5.6).setY(2.8);
        const gate = createArchwayPortal({ id: 'crossing-test', label: 'Exit', targetWorldId: 'jp-reef',
          position: [dx * WARP_GATE_RADIUS, 0, dz * WARP_GATE_RADIUS], yaw: Math.atan2(-dx, -dz) }, { routeGate: true });
        gate.group.updateMatrixWorld(true);
        let side: CrossingSide | undefined;
        let promoted = false;
        let waitedOutsideDisc = false;
        try {
          for (let step = 0; step < 150; step++) {
            const previousFeet = feet.clone(), previousCamera = camera.clone();
            const desired = feet.clone().addScaledVector(forward, .1);
            const [x, z] = room.collider.move(previousFeet.toArray(), desired.toArray(), .35, 1.8);
            feet.set(x, 0, z);
            camera.lerp(feet.clone().addScaledVector(forward, -5.6).setY(2.8), 1 - Math.exp(-12 / 60));
            side ??= beginCrossing(gate, { previousFeet, feet, previousCamera, camera }, false)?.side;
            if (!side) continue;
            const decision = resolveTransit(gate, side, feet, camera, { firstPerson: false, walkingThrough: false });
            waitedOutsideDisc ||= decision === 'wait' && feet.length() > WARP_WALK_RADIUS;
            if (decision === 'promote') { promoted = true; break; }
          }
          expect(waitedOutsideDisc).toBe(true);
          expect(promoted).toBe(true);
          expect(feet.dot(forward)).toBeLessThan(WARP_GATE_RADIUS + TRANSIT_FORCE_DEPTH);
          // Reversing before a handoff can still return through the doorway.
          for (let step = 0; step < 100; step++) {
            const desired = feet.clone().addScaledVector(forward, -.1);
            const [x, z] = room.collider.move(feet.toArray(), desired.toArray(), .35, 1.8);
            feet.set(x, 0, z);
          }
          expect(feet.length()).toBeLessThan(WARP_WALK_RADIUS - .35);
        } finally { gate.dispose?.(); }
      }
    }
    // Sideways motion beyond the disc slides along the corridor, without snapping back.
    expect(room.collider.move([0, 0, 18], [4, 0, 18], .35, 1.8)).toEqual([2.5, 18]);
    const [x, z] = room.collider.move([8, 0, 8], [12, 0, 12], .35, 1.8);
    expect(Math.hypot(x, z)).toBeCloseTo(WARP_WALK_RADIUS - .35);
  } finally { room.cleanups.forEach(fn => fn()); }
});

it('mounts independent, level junctions with clear straight paths and complete cleanup', async () => {
  const a = await mountJunction();
  const b = await mountJunction();
  expect(a.yields).toBeGreaterThanOrEqual(2);
  for (let z = -12.5; z <= 12.5; z += 0.5) {
    expect(a.height(0, z)).toBe(0);
    expect(a.collider.move([0, 0, z + 0.5], [0, 0, z], 0.35, 1.8)).toEqual([0, z]);
  }
  const [x, z] = a.collider.move([0, 0, 0], [100, 0, 100], 0.35, 1.8);
  expect(Math.hypot(x, z)).toBeCloseTo(WARP_WALK_RADIUS - 0.35);
  a.scene.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 1.7, WARP_GATE_RADIUS), new THREE.Vector3(0, 0, -1), 0, WARP_GATE_RADIUS * 2);
  expect(ray.intersectObject(a.scene, true)).toHaveLength(0);
  const resources = new Set<THREE.BufferGeometry | THREE.Material>();
  const released = new Set<unknown>();
  a.scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    resources.add(object.geometry);
    for (const mat of Array.isArray(object.material) ? object.material : [object.material]) resources.add(mat);
  });
  resources.forEach(resource => resource.addEventListener('dispose', () => released.add(resource)));
  b.scene.traverse(object => { if (object instanceof THREE.Mesh) expect(resources.has(object.geometry)).toBe(false); });
  a.cleanups.forEach(fn => fn());
  expect(released.size).toBe(resources.size);
  expect(a.scene.children).toHaveLength(0);
  expect(a.scene.backgroundNode).toBeNull();
  expect(b.scene.children.length).toBeGreaterThan(0);
  b.cleanups.forEach(fn => fn());
});

it('mounts the approved Quiet Glow galaxy and transparent photograph floor without browser controls', async () => {
  for (const number of [1, 2, 3]) {
    const room = await mountJunction(null, number);
    expect(room.scene.fog).toBeNull();
    expect(room.scene.background).toBeNull();
    expect(room.scene.backgroundNode).toBeTruthy();
    const meshes: THREE.Mesh[] = [];
    room.scene.traverse(object => { if (object instanceof THREE.Mesh) meshes.push(object); });
    expect(room.scene.getObjectByName('Claude warp · quiet-glow')).toBeTruthy();
    expect(room.scene.getObjectByName('Galaxy photograph reflection')).toBeTruthy();
    const floor = meshes.find(mesh => mesh.userData.glow)!;
    expect(floor).toBeTruthy();
    const material = floor.material as THREE.Material;
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.blending).toBe(THREE.CustomBlending);
    const positions = floor.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      expect(Math.hypot(positions.getX(i), positions.getZ(i))).toBeLessThanOrEqual(WARP_WALK_RADIUS + 1e-6);
    }
    room.cleanups.forEach(fn => fn());
  }
});

it('places the galaxy above the horizon and keeps the floor glow on the active player only', async () => {
  for (const view of Object.values(WARP_GALAXY_VIEWS)) {
    const { centre, normal } = galaxyBasis(view);
    expect(centre.y).toBeGreaterThan(0.4);
    expect(centre.dot(normal)).toBeGreaterThan(0.3);
  }
  const feet = new THREE.Vector3(2, 0, -5);
  const active = await mountJunction(feet);
  const glowOf = (room: { scene: THREE.Scene }) => {
    let state: FloorGlowState | undefined;
    room.scene.traverse(object => { state ??= object.userData.glow as FloorGlowState | undefined; });
    return state!;
  };
  for (let i = 0; i < 60; i++) active.tick();
  expect(glowOf(active)).toMatchObject({ x: 2, z: -5 });
  expect(glowOf(active).presence).toBeGreaterThan(0.95);
  feet.set(3, 0, -5);
  active.tick();
  expect(glowOf(active).x).toBe(3);
  const preview = await mountJunction(null);
  for (let i = 0; i < 60; i++) preview.tick();
  expect(glowOf(preview).presence).toBe(0);
  active.cleanups.forEach(fn => fn());
  preview.cleanups.forEach(fn => fn());
});

it('keeps the field at the current player position and fades only its presence in flight or previews', () => {
  const state: FloorGlowState = { x: 0, z: 0, presence: 0 };
  followPlayer(state, new THREE.Vector3(9, 0, 4), 1 / 60);
  expect(state).toMatchObject({ x: 9, z: 4 });
  for (let i = 0; i < 120; i++) followPlayer(state, new THREE.Vector3(9, 0, 4), 1 / 60);
  expect(state.presence).toBeGreaterThan(0.99);
  followPlayer(state, new THREE.Vector3(-9, 0, -4), 1 / 60);
  expect(state).toMatchObject({ x: -9, z: -4 });
  for (let i = 0; i < 120; i++) followPlayer(state, new THREE.Vector3(-9, 8, -4), 1 / 60);
  expect(state.presence).toBeLessThan(0.01);
  state.presence = 1;
  for (let i = 0; i < 60; i++) followPlayer(state, null, 1 / 60);
  expect(state.presence).toBe(0);
});


it('warms and retains the actual four junction neighbors and queues only connected outer rooms', async () => {
  let target: THREE.RenderTarget | null = null;
  const renderer = { coordinateSystem: THREE.WebGPUCoordinateSystem,
    getDrawingBufferSize: (out: THREE.Vector2) => out.set(800, 600),
    getRenderTarget: () => target, setRenderTarget: (next: THREE.RenderTarget | null) => { target = next; },
    render: () => {}, compileAsync: async () => {},
  } as unknown as THREE.WebGPURenderer;
  const loads: string[] = [];
  const previews = new PortalPreviews(renderer, async id => {
    loads.push(id);
    return { manifest: catalog.find(room => room.id === id)!, mount() {} };
  }, { idle: async () => {} });
  const hub = await RoomInstance.mount({ manifest: catalog.find(room => room.id === 'jp-warp-jade')!, mount() {} }, renderer);
  try {
    await previews.syncPinnedForRoom(hub, 1, true);
    for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0));
    expect([...loads].sort()).toEqual(['jp-visage', 'jp-abyss', 'jp-jungle-path', 'jp-apartment',
      'eric-palace-lagoon', 'jp-relay', 'jp-reef'].sort());
    for (const id of loads) expect(previews.keeps('jp-warp-jade', id)).toBe(true);
    expect(previews.keeps('jp-warp-jade', 'laser-lab')).toBe(false);
    await previews.prepare('jp-warp-jade');
    const snapshots = (previews as unknown as { snapshots: Map<string, { target: THREE.RenderTarget }> }).snapshots;
    const views = ['entrance', 'exit', 'west', 'east'].map(id => snapshots.get(`jp-warp-jade:${id}`));
    expect(views.every(Boolean)).toBe(true);
    expect(new Set(views.map(view => view!.target)).size).toBe(4);
  } finally { previews.clear(); hub.dispose(); }
});


it('keeps the documented diagram snapshot consistent with the circuit for those rooms', () => {
  const html = readFileSync(new URL('../../../../docs/diagrams/warp-circuit.html', import.meta.url), 'utf8');
  const data = JSON.parse(html.match(/<script id="wc-data" type="application\/json">(.*?)<\/script>/s)![1]) as Array<{
    id: string; doors: Array<{ id: string; to: string; spawn: string }>;
  }>;
  const diagramIds = new Set(data.map(room => room.id));
  const snapshotCatalog = catalogForTour({ ...registry, worlds: registry.worlds.filter(room => diagramIds.has(room.id)) } as unknown as RegistryFile, '').worlds;
  expect(data.map(room => room.id)).toEqual(snapshotCatalog.map(room => room.id));
  for (const room of data) {
    expect(room.doors).toEqual(roomDoors(room.id, snapshotCatalog).map(portal => ({
      id: portal.id, to: portal.targetWorldId, spawn: portal.targetSpawnId,
    })));
  }
});


it('changes galaxy speed continuously and holds its exact position while paused', () => {
  const motion = { seconds: 10, speed: 6 };
  expect(advanceGalaxyMotion(motion, .5)).toBe(13);
  motion.speed = 20;
  expect(motion.seconds).toBe(13);
  expect(advanceGalaxyMotion(motion, .5)).toBe(23);
  motion.speed = 0;
  expect(advanceGalaxyMotion(motion, 60)).toBe(23);
  motion.speed = 6;
  expect(advanceGalaxyMotion(motion, .5)).toBe(26);
});


it('bounds saved floor controls and preserves fully transparent or opaque endpoints', () => {
  expect(normalizeWarpSettings({ opacityDefault: 0, opacityActive: 1 })).toMatchObject({ opacityDefault: 0, opacityActive: 1 });
  expect(normalizeWarpSettings({ floorEffect: 99, opacityDefault: NaN, opacityActive: 2, galaxySpeed: -4 }))
    .toEqual({ ...warpDefaults, opacityActive: 1, galaxySpeed: 0 });
});

it('moves the reveal ahead with a runner and leaves no lingering position history', () => {
  const state = { x: 0, z: 0, presence: 1 };
  for (let i = 1; i <= 60; i++) {
    const feet = new THREE.Vector3(i * .25, 0, i * .1);
    followPlayer(state, feet, 1 / 60);
    expect([state.x, state.z, state.presence]).toEqual([feet.x, feet.z, 1]);
  }
  followPlayer(state, new THREE.Vector3(-10, 0, 8), 1 / 60);
  expect(state).toEqual({ x: -10, z: 8, presence: 1 });
});


it('normalizes saved flicker controls and upgrades older saved settings', () => {
  expect(normalizeWarpSettings({})).toMatchObject({ flickerMin: .05, flickerMax: 1.5, flickerSpeed: 1, flickerScale: 1 });
  expect(normalizeWarpSettings({ flickerMin: 4, flickerMax: 2, flickerSpeed: 99 }))
    .toMatchObject({ flickerMin: 2, flickerMax: 2, flickerSpeed: 8 });
  expect(normalizeWarpSettings({ flickerMin: NaN, flickerMax: Infinity, flickerSpeed: -1 }))
    .toMatchObject({ flickerMin: .05, flickerMax: 1.5, flickerSpeed: 0 });
  expect(normalizeWarpSettings({ flickerScale: 0 }).flickerScale).toBe(.1);
  expect(normalizeWarpSettings({ flickerScale: 100 }).flickerScale).toBe(10);
  expect(normalizeWarpSettings({ flickerScale: NaN }).flickerScale).toBe(1);
});


it('defaults portal controls to the liked outline and bounds saved variations', () => {
  expect(normalizeWarpSettings({})).toMatchObject({ portalSpeed: 1, portalWobble: 1, portalVariation: 'noise-bloom', portalOutline: true });
  expect(normalizeWarpSettings({ portalSpeed: -1, portalWobble: 99, portalVariation: 'invalid' as never }))
    .toMatchObject({ portalSpeed: 0, portalWobble: 2.5, portalVariation: 'noise-bloom' });
});
