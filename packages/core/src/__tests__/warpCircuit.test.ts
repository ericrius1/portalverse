import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import raw from '../../../../registry.json';
import type { RegistryFile, WorldManifest } from '../types';
import { catalogForTour } from '../portal/roomTour';
import { roomDoors, oppositeDoor, connectedRoomWindow } from '../portal/routeNetwork';
import { WorldRegistry } from '../portal/registry';
import { RoomInstance } from '../engine/RoomInstance';
import observatory from '../../../../worlds/eric-sun-observatory';

const registry = raw as unknown as RegistryFile;
const active = registry.worlds.filter(room => room.inRotation !== false && !room.comparisonOnly);
const makeRoom = (id: string): WorldManifest => ({ ...active[0], id, name: id, warpJunction: undefined, routeLinks: undefined, portals: undefined });

function verifyCircuit(worlds: WorldManifest[]) {
  const catalog = catalogForTour({ ...registry, worlds }, '').worlds;
  const ordinary = catalog.filter(room => !room.warpJunction).map(room => room.id);
  const hubs = catalog.filter(room => room.warpJunction).map(room => room.id);
  const length = ordinary.length + hubs.length * 2;
  const doors = new Map(catalog.map(room => [room.id, roomDoors(room.id, catalog)]));
  for (const start of catalog) for (const departure of doors.get(start.id)!) {
    let world = start.id, door = departure.id;
    const visits: string[] = [];
    for (let step = 0; step < length; step++) {
      visits.push(world);
      const link = doors.get(world)!.find(candidate => candidate.id === door)!;
      const back = doors.get(link.targetWorldId)!.find(candidate => candidate.id === link.targetSpawnId)!;
      expect([back.targetWorldId, back.targetSpawnId]).toEqual([world, door]);
      expect(hubs.includes(world) && hubs.includes(link.targetWorldId)).toBe(false);
      world = link.targetWorldId;
      door = oppositeDoor(link.targetSpawnId!)!;
    }
    expect([world, door]).toEqual([start.id, departure.id]);
    expect(visits.filter(id => ordinary.includes(id)).sort()).toEqual([...ordinary].sort());
    for (const hub of hubs) expect(visits.filter(id => id === hub)).toHaveLength(2);
  }
  return catalog;
}

describe('adaptive warp circuit', () => {
  it('keeps Golden Cloud connected and mounts both real doorways', async () => {
    const catalog = verifyCircuit(active);
    expect(roomDoors(observatory.manifest.id, catalog).map(p => p.targetWorldId))
      .toEqual(['eric-resonance-hall', 'jp-night-train']);
    const trainWindow = connectedRoomWindow(catalog, 'jp-night-train').map(room => room.id);
    expect(trainWindow).toContain(observatory.manifest.id);
    expect(trainWindow).not.toContain('eric-singing-dunes');
    const room = await RoomInstance.mount(observatory, {} as THREE.WebGPURenderer);
    try {
      expect(room.portals.map(portal => portal.portal.targetWorldId)).toEqual(['eric-resonance-hall', 'jp-night-train']);
      expect(room.portals.every(portal => portal.group.parent === room.scene && portal.aperture.visible)).toBe(true);
    } finally { room.dispose(); }
  });

  it('loads scene modules with the resolved session destinations rather than stale raw links', async () => {
    const at = active.findIndex(room => room.id === 'jp-jungle-path') + 1;
    const worlds = [...active.slice(0, at), makeRoom('new-after-jungle'), ...active.slice(at)];
    const catalog = catalogForTour({ ...registry, worlds }, '');
    const loader = new WorldRegistry(catalog, Object.fromEntries(worlds.map(manifest =>
      [manifest.id, async () => ({ manifest, mount() {} })])));
    const jade = await loader.loadWorld('jp-warp-jade');
    expect(jade.manifest.portals!.find(portal => portal.id === 'east')!.targetWorldId).toBe('new-after-jungle');
    expect(jade.manifest).toEqual(loader.getManifest('jp-warp-jade'));
    expect(active.find(room => room.id === 'jp-warp-jade')!.portals!.find(portal => portal.id === 'east')!.targetWorldId)
      .toBe('jp-apartment');
  });

  it('includes inserts at every catalog position, including both ends and old detour pairs', () => {
    for (let at = 0; at <= active.length; at++) {
      verifyCircuit([...active.slice(0, at), makeRoom(`insert-${at}`), ...active.slice(at)]);
    }
  });

  it.each([1, 2, 3, 5, 12, 30, 100])('includes %i appended rooms with no room-count assumptions', count => {
    verifyCircuit([...active, ...Array.from({ length: count }, (_, i) => makeRoom(`appended-${i}`))]);
  });

  it('includes batches inserted at several junctions at once', () => {
    verifyCircuit(active.flatMap((room, i) => [room, ...Array.from({ length: i % 4 }, (_, j) => makeRoom(`batch-${i}-${j}`))]));
  });

  it('reroutes when side anchors are archived, without mutating the raw catalog', () => {
    const original = JSON.stringify(registry);
    const anchors = new Set(active.flatMap(room => room.warpJunction ? [room.warpJunction.sideAfter] : []));
    verifyCircuit(active.map(room => anchors.has(room.id) ? { ...room, inRotation: false } : room));
    expect(JSON.stringify(registry)).toBe(original);
  });
});
