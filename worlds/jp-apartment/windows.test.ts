import './physicsTestSetup';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { FetchBall } from './ballPhysics';
import { HALF_WIDTH } from './navigation';
import { ApartmentWindows, mountWindows, type WindowStudio } from './windows';
import {
  GLASS_HALF_THICKNESS,
  buildMergedShardsGeometry,
  buildShardPrismGeometry,
  fractureSeed,
  generateWindowFracture,
  signedPolygonArea,
} from './windowFracture';

describe('radial + concentric window fracture pattern', () => {
  const cases = [
    { name: 'living room center hit', width: 1.21, height: 1.60, impactU: 0.02, impactV: -0.05 },
    { name: 'off-center high-right hit', width: 1.21, height: 1.60, impactU: 0.36, impactV: 0.42 },
    { name: 'low-left near sill hit', width: 1.21, height: 1.60, impactU: -0.42, impactV: -0.58 },
    { name: 'extreme corner hit', width: 1.03, height: 1.60, impactU: 0.50, impactV: 0.78 },
    { name: 'narrow over-sink pane', width: 0.684, height: 1.09, impactU: -0.1, impactV: 0.12 },
    { name: 'short upper transom', width: 1.21, height: 0.3525, impactU: 0.12, impactV: 0.06 },
  ];

  it.each(cases)('partitions the full pane cleanly without gaps or degenerate shards ($name)', ({ width, height, impactU, impactV }) => {
    const seed = fractureSeed(`test-${width}-${height}`, impactU, impactV);
    const pattern = generateWindowFracture({ width, height, impactU, impactV, seed });

    expect(pattern.shards.length).toBeGreaterThanOrEqual(24);
    const halfW = width / 2, halfH = height / 2;

    let totalArea = 0;
    const areas: number[] = [];
    const vertexCounts = new Set<number>();
    for (const shard of pattern.shards) {
      expect(shard.polygon.length).toBeGreaterThanOrEqual(3);
      expect(shard.fracturedEdges).toHaveLength(shard.polygon.length);
      const signed = signedPolygonArea(shard.polygon);
      expect(signed).toBeGreaterThan(0);
      expect(shard.area).toBeCloseTo(signed, 5);
      expect(Number.isFinite(shard.centroid[0]) && Number.isFinite(shard.centroid[1])).toBe(true);
      for (const [u, v] of shard.polygon) {
        expect(u).toBeGreaterThanOrEqual(-halfW - 1e-4);
        expect(u).toBeLessThanOrEqual(halfW + 1e-4);
        expect(v).toBeGreaterThanOrEqual(-halfH - 1e-4);
        expect(v).toBeLessThanOrEqual(halfH + 1e-4);
      }
      totalArea += shard.area;
      areas.push(shard.area);
      vertexCounts.add(shard.polygon.length);
    }

    // Watertight exact partition of the rectangular glass pane.
    expect(totalArea).toBeCloseTo(width * height, 3);
    // Genuine shard variety (never identical triangles).
    expect(Math.max(...areas) / Math.min(...areas)).toBeGreaterThan(3);
    expect(vertexCounts.size).toBeGreaterThanOrEqual(2);
  });

  it('produces smaller shards near the impact and larger shards farther away', () => {
    const pattern = generateWindowFracture({
      width: 1.21,
      height: 1.60,
      impactU: -0.1,
      impactV: 0.05,
      seed: fractureSeed('window-size-gradient', -0.1, 0.05),
    });
    const falling = pattern.shards.filter(s => !s.isRemnant);
    const near = falling.filter(s => s.distFromImpact < 0.28);
    const far = falling.filter(s => s.distFromImpact > 0.5);
    expect(near.length).toBeGreaterThan(4);
    expect(far.length).toBeGreaterThan(4);
    const avgNear = near.reduce((a, b) => a + b.area, 0) / near.length;
    const avgFar = far.reduce((a, b) => a + b.area, 0) / far.length;
    expect(avgFar).toBeGreaterThan(avgNear * 1.8);
  });

  it('leaves jagged frame remnants anchored to the perimeter while keeping central passage clear', () => {
    const width = 1.21, height = 1.60;
    const halfW = width / 2, halfH = height / 2;
    const pattern = generateWindowFracture({
      width,
      height,
      impactU: 0.05,
      impactV: -0.1,
      seed: fractureSeed('window-remnants', 0.05, -0.1),
    });
    const remnants = pattern.shards.filter(s => s.isRemnant);
    const dynamic = pattern.shards.filter(s => !s.isRemnant);
    expect(remnants.length).toBeGreaterThanOrEqual(4);
    expect(dynamic.length).toBeGreaterThanOrEqual(20);

    for (const rem of remnants) {
      const touchesAny = rem.frameEdges.left || rem.frameEdges.right || rem.frameEdges.top || rem.frameEdges.bottom;
      expect(touchesAny).toBe(true);
      expect(rem.fracturedEdges.some(Boolean)).toBe(true);
      expect(rem.releaseDelay).toBe(Infinity);
      // Central opening (where projectiles and the dog jump) must never be blocked by a remnant.
      for (const [u, v] of rem.polygon) {
        const insideDogCorridor = Math.abs(u) < halfW - 0.24 && v > -halfH + 0.11 && v < halfH - 0.22;
        expect(insideDogCorridor).toBe(false);
      }
    }
  });

  it('builds a fracture bond graph with immediate punch-through core and delayed outer cascade', () => {
    const pattern = generateWindowFracture({
      width: 1.21,
      height: 1.60,
      impactU: 0.0,
      impactV: 0.0,
      seed: fractureSeed('window-cascade', 0, 0),
    });
    const dynamic = pattern.shards.filter(s => !s.isRemnant);
    const core = dynamic.filter(s => s.hop === 0);
    const outer = dynamic.filter(s => s.hop >= 1);

    expect(core.length).toBeGreaterThan(4);
    expect(outer.length).toBeGreaterThan(8);
    expect(dynamic.some(s => s.neighbors.length > 0)).toBe(true);

    const maxCoreDelay = Math.max(...core.map(s => s.releaseDelay));
    const minOuterDelay = Math.min(...outer.map(s => s.releaseDelay));
    const maxOuterDelay = Math.max(...outer.map(s => s.releaseDelay));
    expect(maxCoreDelay).toBeLessThan(0.03);
    expect(minOuterDelay).toBeGreaterThan(maxCoreDelay);
    expect(maxOuterDelay).toBeGreaterThan(0.14);
    expect(maxOuterDelay).toBeLessThanOrEqual(0.36);
  });

  it('extrudes closed 3D glass prisms with finite unit normals and tagged fracture edges', () => {
    const pattern = generateWindowFracture({
      width: 1.21,
      height: 1.60,
      impactU: 0.1,
      impactV: -0.1,
      seed: 42,
    });
    const shard = pattern.shards.find(s => !s.isRemnant)!;
    const geo = buildShardPrismGeometry(shard);
    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');

    expect(pos.count).toBeGreaterThanOrEqual(18);
    let minX = Infinity, maxX = -Infinity;
    let hasCapUV = false, hasBrokenWallUV = false;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
      expect(nLen).toBeCloseTo(1, 4);
      const u = uvAttr.getX(i);
      if (u === 0) hasCapUV = true;
      if (u === 1) hasBrokenWallUV = true;
    }
    expect(minX).toBeCloseTo(-GLASS_HALF_THICKNESS, 5);
    expect(maxX).toBeCloseTo(GLASS_HALF_THICKNESS, 5);
    expect(hasCapUV).toBe(true);
    expect(hasBrokenWallUV).toBe(true);
    geo.dispose();

    const remGeo = buildMergedShardsGeometry(pattern.shards.filter(s => s.isRemnant));
    expect(remGeo.getAttribute('position').count).toBeGreaterThan(0);
    remGeo.dispose();
  });
});

describe('window impact contact plumbing and shatter lifecycle', () => {
  function makeHarness() {
    const root = new THREE.Group();
    const studio: WindowStudio = {
      root,
      material: m => m,
      geometry: g => g,
    };
    const updates: Array<(dt: number, elapsed: number) => void> = [];
    const disposes: Array<() => void> = [];
    const precompiled: THREE.Object3D[] = [];
    const windows = mountWindows(
      {
        onUpdate: fn => updates.push(fn),
        onDispose: fn => disposes.push(fn),
        precompile: object => precompiled.push(object),
      },
      studio,
    );
    const step = (seconds: number, dt = 1 / 60) => {
      const steps = Math.ceil(seconds / dt);
      for (let i = 0; i < steps; i++) {
        for (const fn of updates) fn(dt, i * dt);
      }
    };
    const dispose = () => {
      for (const fn of disposes) fn();
    };
    return { root, windows, step, dispose, precompiled };
  }

  it('reuses precompiled chips across sequential and overlapping breaks until room disposal', () => {
    const { root, windows, step, dispose, precompiled } = makeHarness();
    const pool = precompiled.flatMap(group => group.children).filter(c => c instanceof THREE.InstancedMesh);
    expect(pool).toHaveLength(3);
    const disposed = pool.map(mesh => vi.spyOn(mesh, 'dispose'));
    const panes = windows.panes.filter(p => p.side === -1 && !p.id.endsWith('transom'));
    const breakPane = (index: number) => {
      const pane = panes[index];
      windows.impact(pane.box, 'bone', new THREE.Vector3(-8, .2, 0),
        new THREE.Vector3(-HALF_WIDTH, 1.5, (pane.z0 + pane.z1) / 2));
      const mesh = root.getObjectByName(`Window glass chips (${pane.id})`)!;
      expect(pool).toContain(mesh);
      expect((mesh as THREE.InstancedMesh).count).toBe(54);
      return mesh;
    };
    const first = breakPane(0);
    step(3);
    expect(first.parent).not.toBe(root);
    expect(breakPane(1)).toBe(first);
    breakPane(2); breakPane(3);
    expect(breakPane(4)).toBe(first);
    expect(root.children.filter(c => c instanceof THREE.InstancedMesh)).toHaveLength(3);
    step(4.5);
    expect(root.children.filter(c => c instanceof THREE.InstancedMesh)).toHaveLength(0);
    for (const spy of disposed) expect(spy).not.toHaveBeenCalled();
    dispose();
    for (const spy of disposed) expect(spy).toHaveBeenCalledTimes(1);
  });

  it('restores glass in place mid-shatter or after settling while retaining warmed chip meshes', () => {
    const { root, windows, step, dispose, precompiled } = makeHarness();
    const initial = [...root.children], pane = windows.panes[0], collider = pane.box;
    const glass = root.getObjectByName(pane.id) as THREE.Mesh;
    const material = glass.material, geometry = glass.geometry;
    const pool = precompiled[0].children.filter(c => c instanceof THREE.InstancedMesh);
    const disposals = pool.map(mesh => vi.spyOn(mesh as THREE.InstancedMesh, 'dispose'));
    for (const seconds of [.01, 8, .3]) {
      expect(windows.impact(collider, 'bone', new THREE.Vector3(pane.side * 8, 0, 0))).toBe(true);
      step(seconds); expect(glass.visible).toBe(false);
      windows.reset();
      expect(pane.box).toBe(collider); expect(collider.enabled).toBe(true); expect(pane.broken).toBe(false);
      expect(glass.visible).toBe(true); expect(glass.material).toBe(material); expect(glass.geometry).toBe(geometry);
      expect(root.children).toEqual(initial);
      expect(pool.every(mesh => mesh.parent === precompiled[0])).toBe(true);
      step(1); expect(root.children).toEqual(initial);
      for (const spy of disposals) expect(spy).not.toHaveBeenCalled();
    }
    dispose(); for (const spy of disposals) expect(spy).toHaveBeenCalledTimes(1);
  });

  it('passes the actual off-center contact point from FetchBall to ApartmentWindows.onBreak', () => {
    const windows = new ApartmentWindows();
    const recorded: Array<{ paneId: string; hit: THREE.Vector3; velocity: THREE.Vector3 }> = [];
    windows.onBreak = (pane, velocity, hit) => {
      recorded.push({ paneId: pane.id, hit, velocity });
    };

    const bone = new FetchBall([], 'bone', windows);
    // Aim at the upper-right area of a living-room pane (y ~ 2.02, z ~ 3.15).
    bone.position.set(-4.8, 2.04, 3.15);
    bone.velocity.set(-12, 0, 0);
    bone.step(0.1);

    expect(recorded).toHaveLength(1);
    const { paneId, hit } = recorded[0];
    const pane = windows.panes.find(p => p.id === paneId)!;
    const paneCenterY = (pane.bottom + pane.top) / 2;
    const paneCenterZ = (pane.z0 + pane.z1) / 2;
    expect(Math.abs(hit.x)).toBeCloseTo(HALF_WIDTH, 1);
    expect(hit.y).toBeGreaterThan(1.9);
    expect(hit.y).toBeLessThan(2.15);
    expect(hit.z).toBeCloseTo(3.15, 1);
    // Confirms impact is genuinely off-center, not snapped to pane midpoint.
    expect(Math.hypot(hit.y - paneCenterY, hit.z - paneCenterZ)).toBeGreaterThan(0.25);
  });

  it('supports optional 4th contactPoint argument directly (for external prop adapters) and defaults cleanly when omitted', () => {
    const windows = new ApartmentWindows();
    const hits: THREE.Vector3[] = [];
    windows.onBreak = (_pane, _vel, hit) => hits.push(hit);

    const paneA = windows.panes[0];
    const explicitHit = new THREE.Vector3(paneA.side * HALF_WIDTH, 1.35, paneA.z0 + 0.25);
    expect(windows.impact(paneA.box, 'ball', new THREE.Vector3(-8, 0, 0), explicitHit)).toBe(false);
    expect(windows.impact(paneA.box, 'steak', new THREE.Vector3(-8, 0, 0), explicitHit)).toBe(false);
    expect(windows.impact(paneA.box, 'bone', new THREE.Vector3(-0.5, 0, 0), explicitHit)).toBe(false);
    expect(windows.impact(paneA.box, 'bone', new THREE.Vector3(-8, 0, 0), explicitHit)).toBe(true);
    expect(hits[0].distanceTo(explicitHit)).toBeLessThan(1e-5);

    const paneB = windows.panes[1];
    expect(windows.impact(paneB.box, 'bone', new THREE.Vector3(-8, 0, 0))).toBe(true);
    expect(hits[1].y).toBeCloseTo((paneB.bottom + paneB.top) / 2, 5);
    expect(hits[1].z).toBeCloseTo((paneB.z0 + paneB.z1) / 2, 5);
  });

  it.each(['lower', 'upper'] as const)('breaks only the struck %s lite and keeps the other visibly and physically intact', first => {
    const { root, windows, dispose } = makeHarness();
    const lower = windows.panes[0];
    const upper = windows.panes.find(p => p.id === `${lower.id}-transom`)!;
    const [struck, untouched] = first === 'lower' ? [lower, upper] : [upper, lower];
    const z = (lower.z0 + lower.z1) / 2;
    expect(windows.impact(struck.box, 'bone', new THREE.Vector3(-8, 0, 0))).toBe(true);
    expect(root.getObjectByName(struck.id)!.visible).toBe(false);
    expect(root.getObjectByName(untouched.id)!.visible).toBe(true);
    expect(untouched.broken).toBe(false);

    const y = (untouched.bottom + untouched.top) / 2;
    const ball = new FetchBall([], 'ball', windows);
    ball.position.set(-4.95, y, z);
    ball.velocity.set(-12, 0, 0);
    ball.step(.04);
    expect(ball.velocity.x).toBeGreaterThan(0);
    expect(windows.crossedWindow(new THREE.Vector3(-5, y, z), new THREE.Vector3(-5.4, y, z), .075)).toBeUndefined();

    // The surviving lite can still be shattered by a later hard impact.
    expect(windows.impact(untouched.box, 'bone', new THREE.Vector3(-8, 0, 0))).toBe(true);
    expect(root.getObjectByName(untouched.id)!.visible).toBe(false);
    dispose();
  });

  it('punches core shards outward immediately, delays outer shards, settles indoor debris, and disposes cleanly', () => {
    const { root, windows, step, dispose } = makeHarness();
    const initialChildren = root.children.length;
    const pane = windows.panes.find(p => p.side === -1 && p.z0 > 2 && p.z1 < 4)!;
    const hit = new THREE.Vector3(-HALF_WIDTH, 1.55, (pane.z0 + pane.z1) / 2 + 0.15);

    expect(windows.impact(pane.box, 'bone', new THREE.Vector3(-9.5, 0.4, 0.2), hit)).toBe(true);

    // Lower intact mesh hidden; upper transom remains intact above the transom bar.
    const intactLower = root.getObjectByName(pane.id)!;
    const intactUpper = root.getObjectByName(`${pane.id}-transom`)!;
    expect(intactLower.visible).toBe(false);
    expect(intactUpper.visible).toBe(true);

    const remnants = root.children.find(c => c.name.includes('remnants'));
    const chips = root.children.find(c => c instanceof THREE.InstancedMesh);
    const dynamicShards = root.children.filter(c => c.name === 'Window glass shard') as THREE.Mesh[];
    expect(remnants).toBeDefined();
    expect(chips).toBeDefined();
    expect(dynamicShards.length).toBeGreaterThanOrEqual(20);

    // Spy on geometry disposal to verify zero GPU buffer leaks.
    const trackedGeos = [
      (remnants as THREE.Mesh).geometry,
      ...dynamicShards.map(m => m.geometry),
    ];
    const disposeSpies = trackedGeos.map(g => vi.spyOn(g, 'dispose'));
    const objectDisposals = dynamicShards.map(mesh => {
      const disposed = vi.fn(); mesh.addEventListener('dispose', disposed); return disposed;
    });

    // After 50ms: immediate punch-through shards have flown outward past the pane (-X),
    // while delayed outer shards remain near the cracked pane waiting to peel off.
    step(0.05);
    const movedOutward = dynamicShards.filter(m => m.position.x < -HALF_WIDTH - 0.12);
    const stillNearPane = dynamicShards.filter(m => Math.abs(m.position.x + HALF_WIDTH) < 0.04);
    expect(movedOutward.length).toBeGreaterThan(3);
    expect(stillNearPane.length).toBeGreaterThan(5);

    // Step past full shatter + settling lifetime (4.5s).
    step(4.5);

    // Flying shards are disposed; pooled micro-chips leave the rendered scene.
    expect(root.children.filter(c => c.name === 'Window glass shard')).toHaveLength(0);
    expect(root.children.filter(c => c instanceof THREE.InstancedMesh)).toHaveLength(0);
    // Every individual dynamic shard geometry was disposed (either despawned or baked into static debris).
    for (let i = 1; i < disposeSpies.length; i++) {
      expect(disposeSpies[i]).toHaveBeenCalledTimes(1);
    }
    for (const disposed of objectDisposals) expect(disposed).toHaveBeenCalledTimes(1);

    // Leaving the room disposes remnants + any baked indoor debris and leaves only original intact panes.
    const debris = root.children.find(c => c.name.includes('debris')) as THREE.Mesh | undefined;
    if (debris) {
      const pos = debris.geometry.getAttribute('position');
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i);
        // Any shard resting near the walnut sill must sit inside the sill ledge (no hovering overhang into the room).
        if (y > 0.65) {
          expect(x).toBeLessThanOrEqual(-HALF_WIDTH + 0.30);
        } else {
          expect(y).toBeGreaterThanOrEqual(0.005);
          expect(y).toBeLessThan(0.08);
        }
      }
    }
    const debrisSpy = debris ? vi.spyOn(debris.geometry, 'dispose') : null;
    dispose();
    expect(disposeSpies[0]).toHaveBeenCalledTimes(1);
    if (debrisSpy) expect(debrisSpy).toHaveBeenCalledTimes(1);
    expect(root.children).toHaveLength(initialChildren);
  });

  it('disposes all active mid-flight shards cleanly if the room is disposed mid-shatter', () => {
    const { root, windows, step, dispose } = makeHarness();
    const initialChildren = root.children.length;
    const pane = windows.panes[0];
    windows.impact(pane.box, 'bone', new THREE.Vector3(-8, 0.2, 0), new THREE.Vector3(-HALF_WIDTH, 1.5, (pane.z0 + pane.z1) / 2));
    step(0.08);

    const activeObjects = root.children.slice(initialChildren);
    expect(activeObjects.length).toBeGreaterThan(15);
    const spies: ReturnType<typeof vi.spyOn>[] = [];
    for (const obj of activeObjects) {
      if (obj instanceof THREE.InstancedMesh) spies.push(vi.spyOn(obj, 'dispose'));
      else if (obj instanceof THREE.Mesh) spies.push(vi.spyOn(obj.geometry, 'dispose'));
    }

    dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(root.children).toHaveLength(initialChildren);
  });
});
