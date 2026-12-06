import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import type { RegistryFile, SpawnPoint, WorldModule } from '../types';
import {
  PORTAL_LENS_REF_DIST,
  ROUTE_LENGTH,
  RUN_SPEED,
  effectivePortalDistance,
  routeGates,
  threshold,
} from '../portal/roomLayout';
import { RoomInstance } from '../engine/RoomInstance';
import { createArchwayPortal } from '../engine/PortalMesh';
import { readRouteFromLocation } from '../portal/handoff';
import { framePortal, portalPixels, PortalPreviews } from '../engine/PortalPreviews';
import { WorldRegistry } from '../portal/registry';
import catalog from '../../../../registry.json';
import { catalogForTour } from '../portal/roomTour';
import { WARP_GATE_RADIUS } from '../rooms/warpRoom';

describe('room modules', () => {
  it('aligns custom doorway previews with the gate while retaining a separate safe landing', async () => {
    const manifest = (catalog as unknown as RegistryFile).worlds.find(room => room.id === 'jp-abyss')!;
    const safe: SpawnPoint = { position: [-3, 24, -8], yaw: 2.07, pitch: -.1 };
    const plane: [number, number, number] = [0, 26.2, -14];
    const room = await RoomInstance.mount({ manifest, mount(ctx) {
      ctx.customizeRouteGate!('exit', gate => {
        const handle = createArchwayPortal({ ...gate, position: plane, yaw: -.02 }, { passage: true, routeGate: true });
        handle.arrivalSpawn = safe;
        return handle;
      });
    } }, {} as THREE.WebGPURenderer);
    try {
      expect(room.spawn('exit')).toEqual(safe);
      expect(room.portalAnchor('exit')).toEqual({ position: plane, yaw: Math.PI - .02, pitch: 0 });
    } finally { room.dispose(); }
  });

  it('skips automatic entrance/exit portals and neighbor preloads when a room disables route gates', async () => {
    const manifest = (catalog as unknown as RegistryFile).worlds.find(room => room.id === 'jp-night-train')!;
    const room = await RoomInstance.mount({ manifest, mount(ctx) { ctx.disableRouteGates?.(); } }, {} as THREE.WebGPURenderer);
    const loader = vi.fn(async () => ({}) as WorldModule);
    const previews = new PortalPreviews({} as THREE.WebGPURenderer, loader);
    try {
      expect(room.routeGatesDisabled).toBe(true);
      expect(room.portals).toHaveLength(0);
      await previews.syncPinnedForRoom(room, 1, true);
      expect(loader).not.toHaveBeenCalled();
    } finally {
      await previews.clear();
      room.dispose();
    }
  });
  // (it imports every room in the loop, one per contributor and more each week: give it room past vitest's 5 s)
  it('loads every local catalog entry and matches every room folder to its manifest', async () => {
    const modules = import.meta.glob<{ default: WorldModule }>('../../../../worlds/*/index.ts');
    const loaders = Object.fromEntries(Object.entries(modules).map(([path, load]) => [path.split('/').at(-2)!, load]));
    const registry = new WorldRegistry(catalog as unknown as RegistryFile, loaders);
    const localIds = registry.listWorlds().filter(room => room.kind === 'local').map(room => room.id);
    expect(Object.keys(loaders).sort()).toEqual(localIds.sort());
    for (const id of localIds) {
      const room = await registry.loadWorld(id);
      expect(room.manifest).toEqual(registry.getManifest(id));
      // The palace, train and compact junctions each have a custom landing.
      const arrival = id === 'eric-palace-lagoon'
        ? { position: [-12.18, 0.02, 60.06], yaw: -0.7191 }
        : id === 'jp-night-train' ? { position: [0, 0, 33.35], yaw: 0 }
        : id === 'jp-apartment' ? { position: [1.24, 0, 5.78], yaw: .83, pitch: -.115 }
        : ['jp-warp-jade', 'jp-warp-amber', 'jp-warp-violet'].includes(id)
          ? { position: [0, 0, WARP_GATE_RADIUS - 0.5], yaw: 0 }
        : { position: threshold('entrance', 0.5).position, yaw: 0 };
      expect(room.manifest.spawns.default).toMatchObject(arrival);
    }
  }, 30_000);

  it('places direct links inside their gate and keeps the crossing at the portal plane', async () => {
    const manifest = (catalog as unknown as RegistryFile).worlds.find(room => room.id === 'jp-abyss')!;
    const room = await RoomInstance.mount({ manifest, mount() {} }, {} as THREE.WebGPURenderer);
    try {
      for (const id of ['', 'default', 'entrance', 'unknown', 'exit']) {
        const route = readRouteFromLocation(`?world=jp-abyss${id ? '&spawn=' + id : ''}`);
        const end = id === 'exit' ? 'exit' : 'entrance';
        const spawn = room.spawn(route.spawnId);
        expect(spawn.position).toEqual(threshold(end, 0.5).position);
        expect(spawn.yaw).toBe(threshold(end).yaw);
        expect(room.portalAnchor(end).position).toEqual(threshold(end).position);
      }
    } finally {
      room.dispose();
    }
  });
});

describe('portal perspective', () => {
  const spawn: SpawnPoint = { position: [8, 0, 2], yaw: Math.PI / 2 };
  it('keeps destination points on the same physical pixels as the live scene up to the threshold', () => {
    const aperture = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial());
    aperture.position.set(0, 1, 0);
    aperture.updateMatrixWorld();
    const size = new THREE.Vector2(2560, 1440);
    for (const system of [THREE.WebGLCoordinateSystem, THREE.WebGPUCoordinateSystem] as const) {
      const viewer = new THREE.PerspectiveCamera(60, size.x / size.y, 0.1, 450);
      viewer.coordinateSystem = system;
      viewer.updateProjectionMatrix();
      const camera = new THREE.PerspectiveCamera();
      for (const side of [1, -1]) {
        for (const distance of [12, 2, 0.05, 0.001]) {
          viewer.position.set(0.25, 1.65, side * distance);
          viewer.rotation.set(-0.08, side < 0 ? Math.PI : 0, 0, 'YXZ');
          viewer.updateMatrixWorld();
          const rect = portalPixels(aperture, viewer, size, new THREE.Vector4());
          if (distance < 0.1) expect(rect.toArray()).toEqual([0, 0, size.x, size.y]);
          framePortal(camera, viewer, aperture, spawn, 0, 0, size, rect);
          const local = new THREE.Vector3(0.8, 1, -side * 6);
          const expected = local.clone().project(viewer);
          const dest = local.applyAxisAngle(new THREE.Vector3(0, 1, 0), spawn.yaw - (side < 0 ? Math.PI : 0));
          const pixel = dest.add(new THREE.Vector3().fromArray(spawn.position)).project(camera);
          expect(rect.x + (pixel.x + 1) * rect.z / 2).toBeCloseTo((expected.x + 1) * size.x / 2);
          expect(rect.y + (1 - pixel.y) * rect.w / 2).toBeCloseTo((1 - expected.y) * size.y / 2);
          expect(pixel.z).toBeLessThan(1);
          expect(pixel.z).toBeGreaterThan(system === THREE.WebGPUCoordinateSystem ? 0 : -1);
        }
      }
    }
  });

  it('matches snapshot FOV at ROUTE_LENGTH while keeping aperture-plane pixels exact and clipping behind the threshold', () => {
    expect(effectivePortalDistance(ROUTE_LENGTH)).toBeCloseTo(PORTAL_LENS_REF_DIST, 5);
    const aperture = new THREE.Mesh(new THREE.CircleGeometry(2.77, 48), new THREE.MeshBasicMaterial());
    aperture.position.set(0, 2.85, 0);
    aperture.updateMatrixWorld();
    const size = new THREE.Vector2(2560, 1440);
    const destSpawn: SpawnPoint = { position: [0, 0, 36.25], yaw: 0 };

    for (const system of [THREE.WebGLCoordinateSystem, THREE.WebGPUCoordinateSystem] as const) {
      const viewer = new THREE.PerspectiveCamera(62, size.x / size.y, 0.1, 450);
      viewer.coordinateSystem = system;
      viewer.position.set(0.5, 3.0, ROUTE_LENGTH);
      viewer.rotation.set(-0.04, 0, 0, 'YXZ');
      viewer.updateProjectionMatrix();
      viewer.updateMatrixWorld();

      const camera = new THREE.PerspectiveCamera();
      const rect = portalPixels(aperture, viewer, size, new THREE.Vector4());
      framePortal(camera, viewer, aperture, destSpawn, 0, 0, size, rect);

      // Every point on the aperture plane (z = 0) must still map to the exact same screen pixel
      for (const [lx, ly] of [[0, 2.85], [1.8, 3.5], [-1.5, 1.4]]) {
        const expected = new THREE.Vector3(lx, ly, 0).project(viewer);
        const dest = new THREE.Vector3(lx, ly, destSpawn.position[2]).project(camera);
        expect(rect.x + (dest.x + 1) * rect.z / 2).toBeCloseTo((expected.x + 1) * size.x / 2, 3);
        expect(rect.y + (1 - dest.y) * rect.w / 2).toBeCloseTo((1 - expected.y) * size.y / 2, 3);
      }

      // A tree/lantern 30m inside the room at x = 6.5m (outside the 2.3deg keyhole!) is now inside the portal
      const treeNdc = new THREE.Vector3(6.5, 2.85, destSpawn.position[2] - 30).project(camera);
      expect(Math.abs(treeNdc.x)).toBeLessThan(1);
      expect(treeNdc.z).toBeLessThan(1);
      expect(treeNdc.z).toBeGreaterThan(system === THREE.WebGPUCoordinateSystem ? 0 : -1);

      // A point 100m deep inside the room is not far-clipped
      const farNdc = new THREE.Vector3(0, 2.85, destSpawn.position[2] - 100).project(camera);
      expect(farNdc.z).toBeLessThan(1);
    }
  });
});

it('uses catalog order as the default when explicit endpoints are absent', () => {
  const rooms = catalogForTour(catalog as unknown as RegistryFile, '').worlds.map(room => ({ ...room, routeLinks: undefined }));
  const order = rooms.filter(r => r.kind === 'local').map(r => r.id);
  expect(order.length).toBeGreaterThanOrEqual(2);
  expect(new Set(order).size).toBe(order.length);
  for (let i = 0; i < order.length; i++) {
    const gates = routeGates(order[i], rooms);
    expect(gates.find(g => g.id === 'exit')?.targetWorldId).toBe(order[(i + 1) % order.length]);
    expect(gates.find(g => g.id === 'entrance')?.targetWorldId).toBe(order[(i - 1 + order.length) % order.length]);
  }
});

it('gives each local room reciprocal entrance and exit thresholds five sprint seconds apart', () => {
  const rooms = catalogForTour(catalog as unknown as RegistryFile, '').worlds;
  for (const room of rooms.filter(room => room.kind === 'local')) {
    const gates = routeGates(room.id, rooms);
    expect(gates.map(g => g.id)).toEqual(['entrance', 'exit']);
    expect(gates[0].position[2] - gates[1].position[2]).toBe(ROUTE_LENGTH);
    expect(ROUTE_LENGTH / RUN_SPEED).toBe(5);
    for (const gate of gates) {
      const destination = rooms.find(room => room.id === gate.targetWorldId)!;
      const opposite = [...routeGates(destination.id, rooms), ...(destination.portals ?? [])].find(p => p.id === gate.targetSpawnId)!;
      expect(opposite.targetWorldId).toBe(room.id);
      expect(threshold(gate.id as 'entrance' | 'exit').position).toEqual(gate.position);
    }
  }
});

it('promotes the same in-flight preview and transfers disposal to the active scene', async () => {
  const instance = { dispose: vi.fn() } as unknown as RoomInstance;
  const mount = vi.spyOn(RoomInstance, 'mount').mockResolvedValue(instance);
  try {
    const loader = vi.fn(async () => ({}) as WorldModule);
    const previews = new PortalPreviews({} as THREE.WebGPURenderer, loader);
    const pending = previews.prepare('jp-world');
    expect(previews.prepare('jp-world')).toBe(pending);
    expect(previews.take('jp-world')).toBe(pending);
    previews.clear();
    expect(await pending).toBe(instance);
    expect(mount).toHaveBeenCalledTimes(1);
    expect(instance.dispose).not.toHaveBeenCalled();
  } finally {
    mount.mockRestore();
  }
});

it('synchronously hands over a resolved preview via takeReady without disposing it', async () => {
  const instance = { dispose: vi.fn(), deactivate: vi.fn(), portals: [],
    module: { manifest: { id: 'fishpond', spawns: {} } } } as unknown as RoomInstance;
  // The stand-in room has no scene, so its preparation steps warn and are skipped.
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const mount = vi.spyOn(RoomInstance, 'mount').mockResolvedValue(instance);
  try {
    const loader = vi.fn(async () => ({}) as WorldModule);
    const previews = new PortalPreviews({} as THREE.WebGPURenderer, loader);
    await previews.prepare('fishpond');
    expect(previews.takeReady('fishpond')).toBe(instance);
    expect(previews.takeReady('fishpond')).toBeUndefined();
    previews.retain('fishpond', instance);
    expect(instance.deactivate).toHaveBeenCalled();
    expect(previews.takeReady('fishpond')).toBe(instance);
    previews.clear();
    expect(instance.dispose).not.toHaveBeenCalled();
  } finally {
    mount.mockRestore();
    warn.mockRestore();
  }
});
