import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createArchwayPortal } from '../engine/PortalMesh';
import { organicPortalRadius, ORGANIC_PORTAL_SCALE } from '../engine/OrganicPortal';
import { detectCameraCrossing, detectFeetCrossing } from '../engine/portalCrossing';
import { setOrganicPortalSettings, organicPortalDefaults } from '../engine/organicPortalTuning';
import { PORTAL_CENTER_Y } from '../portal/roomLayout';

const make = () => createArchwayPortal({ id: 'test-organic', label: 'Test', targetWorldId: 'jp-reef',
  position: [0, 0, 0], visualStyle: 'organic' }, { routeGate: true });

const plainSettings = { ...organicPortalDefaults, portalVariation: 'plain' };

describe('organic portal openings', () => {
  beforeEach(() => setOrganicPortalSettings(plainSettings));
  afterEach(() => setOrganicPortalSettings(organicPortalDefaults));
  it('uses Noise Bloom and a 3% pale outline for ordinary portals without an explicit style', () => {
    setOrganicPortalSettings(organicPortalDefaults);
    const handle = createArchwayPortal({ id: 'ordinary-link', label: 'Link', targetWorldId: 'jp-reef', position: [0, 0, 0] });
    try {
      expect(handle.group.children).toHaveLength(2);
      expect(handle.group.name).toBe('Organic portal');
      expect(handle.aperture.scale.toArray()).toEqual([.8, .8, .8]);
      expect(handle.aperture.position.y).toBeCloseTo(PORTAL_CENTER_Y * .8);
      expect(handle.portalCenterY).toBe(handle.aperture.position.y);
      const rim = handle.group.children[1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      expect(rim.scale.toArray()).toEqual([.8, .8, .8]);
      expect(rim.material.color.getHexString()).toBe('b5c8dc');
      expect(rim.material.opacity).toBe(.03);
      expect(organicPortalDefaults.portalVariation).toBe('noise-bloom');
      expect(handle.aperture.geometry.drawRange.count).toBeGreaterThan(0);
    } finally { handle.dispose!(); }
  });
  it('applies outline color and exact opacity across live updates, including zero', () => {
    const handle = make();
    try {
      const rim = handle.group.children.find(child => child.name === 'Organic portal fine rim') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      setOrganicPortalSettings({ ...organicPortalDefaults, portalOutlineColor: '#ff8800', portalOutlineOpacity: .23 });
      handle.update!(1, 5);
      handle.setProximity?.(1);
      expect(rim.material.color.getHexString()).toBe('ff8800');
      expect(rim.material.opacity).toBe(.23);
      setOrganicPortalSettings({ ...organicPortalDefaults, portalOutlineOpacity: 0 });
      handle.setProximity?.(1);
      expect(rim.material.opacity).toBe(0);
    } finally { handle.dispose!(); }
  });
  it('stays approximately circular and morphs freely through the floor plane', () => {
    const handle = make();
    const positions = handle.aperture.geometry.getAttribute('position');
    const initial = Array.from(positions.array);
    let changed = false;
    let lowest = Infinity;
    for (const seconds of [0, 2, 10, 30, 60, 120]) {
      handle.update!(1 / 60, seconds);
      let bottom = Infinity;
      for (let i = 1; i < 162; i++) {
        const x = positions.getX(i), y = positions.getY(i);
        expect(Math.hypot(x, y)).toBeGreaterThan(2.5);
        expect(Math.hypot(x, y)).toBeLessThan(3.1);
        bottom = Math.min(bottom, y + PORTAL_CENTER_Y);
      }
      lowest = Math.min(lowest, bottom);
      expect(Math.abs(bottom)).toBeLessThan(.4);
      changed ||= positions.getX(1) !== initial[3];
    }
    expect(changed).toBe(true);
    expect(lowest).toBeLessThan(-.01);
    for (let angle = 0; angle < Math.PI * 2; angle += .1) {
      expect(Math.abs(organicPortalRadius(angle, 10) - organicPortalRadius(angle, 10 + 1 / 60))).toBeLessThan(.002);
    }
    handle.dispose!();
  });

  it('advances the hidden crossing boundary and restores the mesh on the first visible update', () => {
    const hidden = make();
    const visible = make();
    try {
      const positions = hidden.aperture.geometry.getAttribute('position') as THREE.BufferAttribute;
      const reference = visible.aperture.geometry.getAttribute('position') as THREE.BufferAttribute;
      const initialVersion = positions.version;
      for (const time of [2, 5, 8]) {
        hidden.advanceWhileHidden!(time);
        visible.update!(1 / 60, time);
      }
      expect(positions.version).toBe(initialVersion);
      // A point halfway between the old and new right edges distinguishes the two phases.
      const x = (positions.getX(1) + reference.getX(1)) * 0.5 * ORGANIC_PORTAL_SCALE;
      expect(hidden.containsOpeningPoint!(x, 0, 0)).toBe(reference.getX(1) > positions.getX(1));
      expect(reference.getX(1)).not.toBeCloseTo(positions.getX(1), 5);

      hidden.update!(0, 8);
      expect(positions.array).toEqual(reference.array);
      const caughtUpVersion = positions.version;
      hidden.update!(0, 8);
      expect(positions.version).toBe(caughtUpVersion);
    } finally {
      hidden.dispose!();
      visible.dispose!();
    }
  });

  it('has only an opening and fine rim, and follows the same edge for raycasts and crossings', () => {
    const handle = make();
    expect(handle.group.children).toHaveLength(2);
    for (const child of handle.group.children) expect(child.type).toBe('Mesh');
    for (const seconds of [0, 8, 20]) {
      handle.update!(1 / 60, seconds);
      handle.group.updateMatrixWorld(true);
      expect(detectFeetCrossing(handle, new THREE.Vector3(0, 0, .2), new THREE.Vector3(0, 0, -.2))).toBe(1);
      expect(detectFeetCrossing(handle, new THREE.Vector3(0, 0, -.2), new THREE.Vector3(0, 0, .2))).toBeNull();
      const positions = handle.aperture.geometry.getAttribute('position');
      for (let i = 1; i < 161; i += 8) {
        const edge = new THREE.Vector2(positions.getX(i), positions.getY(i)).multiplyScalar(ORGANIC_PORTAL_SCALE);
        for (const offset of [-.16, .16]) {
          const p = edge.clone().setLength(edge.length() + offset);
          const inside = offset < 0;
          expect(handle.containsOpeningPoint!(p.x, p.y)).toBe(inside);
          const origin = new THREE.Vector3(p.x, p.y + handle.portalCenterY!, 1);
          const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, 0, -1));
          expect(ray.intersectObject(handle.aperture).length > 0).toBe(inside);
          expect(detectCameraCrossing(handle, origin, new THREE.Vector3(origin.x, origin.y, -.1))).toBe(inside ? 1 : null);
        }
      }
    }
    handle.dispose!();
  });

  it('adds destination islands to the same aperture while keeping transit in the main opening', () => {
    const handle = make();
    try {
      const findIsland = () => {
        const g = handle.aperture.geometry, positions = g.getAttribute('position'), index = g.index!;
        for (let i = 0; i < Math.min(index.count, g.drawRange.count); i += 3) {
          const a = new THREE.Vector3().fromBufferAttribute(positions, index.getX(i));
          const b = new THREE.Vector3().fromBufferAttribute(positions, index.getX(i + 1));
          const c = new THREE.Vector3().fromBufferAttribute(positions, index.getX(i + 2));
          const area = b.clone().sub(a).cross(c.clone().sub(a)).length();
          const center = a.add(b).add(c).divideScalar(3);
          if (area > .0001 && center.length() > 3.1 && center.y > -2) return center;
        }
      };
      expect(findIsland()).toBeUndefined();
      for (const portalVariation of ['strips', 'blobs', 'both'] as const) {
        setOrganicPortalSettings({ ...plainSettings, portalVariation });
        handle.group.updateMatrixWorld(true);
        const point = findIsland()!.multiplyScalar(ORGANIC_PORTAL_SCALE);
        expect(point).toBeDefined();
        const origin = new THREE.Vector3(point.x, point.y + handle.portalCenterY!, 1);
        expect(new THREE.Raycaster(origin, new THREE.Vector3(0, 0, -1)).intersectObject(handle.aperture).length).toBeGreaterThan(0);
        expect(handle.containsOpeningPoint!(point.x, point.y)).toBe(false);
        expect(detectCameraCrossing(handle, origin, origin.clone().setZ(-1))).toBeNull();
        expect(handle.group.children).toHaveLength(2);
      }
      setOrganicPortalSettings(plainSettings);
      expect(findIsland()).toBeUndefined();
    } finally { handle.dispose!(); }
  });

  it('toggles all outlines and keeps the same destination material across merged variations', () => {
    const handle = make();
    const live = new THREE.MeshBasicMaterial();
    handle.aperture.material = live;
    try {
      const rim = handle.group.children.find(child => child.name === 'Organic portal fine rim')!;
      setOrganicPortalSettings({ ...plainSettings, portalVariation: 'lava-mixed', portalOutline: false });
      expect(rim.visible).toBe(false);
      expect(handle.aperture.material).toBe(live);
      handle.update!(1, 5);
      expect(handle.aperture.material).toBe(live);
      setOrganicPortalSettings({ ...plainSettings, portalVariation: 'lava-blobs', portalOutline: true });
      expect(rim.visible).toBe(true);
      expect(handle.aperture.material).toBe(live);
      setOrganicPortalSettings(plainSettings);
      expect(handle.aperture.geometry.getAttribute('position').count).toBe(162);
    } finally { handle.dispose!(); live.dispose(); }
  });

  it('freezes motion, changes speed without jumping, and can make the main opening round', () => {
    const handle = make();
    const positions = handle.aperture.geometry.getAttribute('position');
    const vertices = () => Array.from(positions.array);
    try {
      handle.update!(1, 10);
      setOrganicPortalSettings({ ...plainSettings, portalSpeed: 0 });
      const frozen = vertices();
      handle.update!(1, 20);
      expect(vertices()).toEqual(frozen);
      setOrganicPortalSettings({ ...plainSettings, portalSpeed: 3 });
      expect(vertices()).toEqual(frozen);
      handle.update!(1 / 60, 20 + 1 / 60);
      expect(Math.abs(positions.getX(1) - frozen[3])).toBeLessThan(.01);
      const once = vertices();
      handle.update!(1 / 60, 20 + 1 / 60);
      handle.update!(1 / 60, 1); // snapshot pose must not rewind the clock
      expect(vertices()).toEqual(once);
      setOrganicPortalSettings({ ...plainSettings, portalWobble: 0 });
      for (let i = 1; i < 162; i++) expect(Math.hypot(positions.getX(i), positions.getY(i))).toBeCloseTo(PORTAL_CENTER_Y, 5);
    } finally { handle.dispose!(); }
  });

  it('applies layered galaxy settings to the live aperture and freezes every layer together', () => {
    const handle = make();
    const live = new THREE.MeshBasicMaterial();
    handle.aperture.material = live;
    try {
      setOrganicPortalSettings({ ...plainSettings, portalVariation: 'galaxy-spiral', portalSpiralLevels: 3, portalSpiralSpacing: 1.2 });
      const g = handle.aperture.geometry;
      expect(g.userData.galaxyLayers).toBe(3);
      expect(g.boundingBox!.min.z).toBeCloseTo(-2.4);
      expect(g.boundingBox!.max.z).toBeCloseTo(0);
      handle.update!(1, 10);
      setOrganicPortalSettings({ ...plainSettings, portalVariation: 'galaxy-spiral', portalSpiralLevels: 3, portalSpeed: 0 });
      const frozen = Array.from(g.getAttribute('position').array);
      handle.update!(1, 20);
      expect(Array.from(g.getAttribute('position').array)).toEqual(frozen);
      setOrganicPortalSettings({ ...plainSettings, portalVariation: 'galaxy-spiral', portalSpiralLevels: 1, portalSpeed: 0 });
      expect(g.userData.galaxyLayers).toBe(1);
      expect(g.boundingBox!.min.z).toBe(0);
      expect(handle.aperture.material).toBe(live);
    } finally { handle.dispose!(); live.dispose(); }
  });

  it('keeps geometry alive when a live-window material replaces the fallback, and disposes owned resources once', () => {
    const a = make(), b = make();
    const resources: Array<THREE.BufferGeometry | THREE.Material> = [];
    a.group.traverse(object => {
      if (object instanceof THREE.Mesh) resources.push(object.geometry, object.material as THREE.Material);
    });
    b.group.traverse(object => {
      if (object instanceof THREE.Mesh) expect(resources).not.toContain(object.geometry);
    });
    const live = new THREE.MeshBasicMaterial();
    a.aperture.material = live;
    a.update!(1, 15);
    expect(a.aperture.material).toBe(live);
    const counts = resources.map(resource => { const counter = { n: 0 }; resource.addEventListener('dispose', () => counter.n++); return counter; });
    let liveDisposed = false; live.addEventListener('dispose', () => { liveDisposed = true; });
    a.dispose!(); a.dispose!();
    expect(counts.every(counter => counter.n === 1)).toBe(true);
    expect(liveDisposed).toBe(false);
    live.dispose(); b.dispose!();
  });
});
