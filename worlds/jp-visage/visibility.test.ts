import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createVisibleHeads, spatialGroups } from './visibility';
import { buildVisageSynthesisPlan } from './layout';
import { stoneSources } from './stoneDesigns';

it('selects detail and culls per camera while preserving each head’s attributes', () => {
  const heads = buildVisageSynthesisPlan().heads.slice(0, 3);
  const matrices = [0, -100, -220].map(z => new THREE.Matrix4().makeTranslation(0, 0, z));
  const geo = new THREE.SphereGeometry(2, 8, 6);
  const mat = new THREE.MeshBasicMaterial();
  const batch = createVisibleHeads(heads, matrices, [geo, geo, geo], [geo, geo, geo], [mat], mat);
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 500);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  camera.updateProjectionMatrix();
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);
  batch.update(camera);
  expect(batch.meshes.map(m => m.count)).toEqual([1, 1, 1, 1, 1, 1]);
  expect(batch.meshes[2].geometry.getAttribute('aStone').getX(0)).toBeCloseTo(heads[1].seed);
  expect(batch.meshes[2].geometry.getAttribute('aStone').getY(0)).toBeCloseTo(heads[1].weeping);
  // A second pass looks back from the other end, moving the far head to full detail.
  camera.position.z = -230;
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  batch.update(camera);
  expect(batch.meshes[0].geometry.getAttribute('aStone').getX(0)).toBeCloseTo(heads[2].seed);
  expect(batch.meshes[0].geometry.getAttribute('aStone').getY(0)).toBeCloseTo(heads[2].weeping);
  // Looking away submits none of them, regardless of which pass drew previously.
  camera.lookAt(0, 0, -300);
  camera.updateMatrixWorld(true);
  batch.update(camera);
  expect(batch.meshes.every(m => m.count === 0)).toBe(true);
  batch.dispose(); geo.dispose(); mat.dispose();
});

it('keeps each desktop texture pair on its original head when two cameras exchange near and far views', () => {
  const heads = stoneSources(buildVisageSynthesisPlan().heads).slice(2);
  const matrices = [0, -210].map(z => new THREE.Matrix4().makeTranslation(0, 0, z));
  const geo = new THREE.SphereGeometry(2, 8, 6);
  const levels = [geo, geo, geo];
  const materials = Array.from({ length: 4 }, () => new THREE.MeshBasicMaterial());
  const batch = createVisibleHeads(heads, matrices, levels, levels, materials, materials[0]);
  for (const [z, near, far] of [[10, 2, 3], [-220, 3, 2]]) {
    const camera = new THREE.PerspectiveCamera(60, 1, .1, 500);
    camera.position.z = z;
    camera.lookAt(0, 0, -100);
    camera.updateMatrixWorld();
    batch.update(camera);
    const visible = batch.meshes.filter(m => m.visible);
    expect(visible).toHaveLength(4);
    for (const [level, design] of [[0, near], [2, far]]) {
      const skin = visible.find(m => m.name === `visages-skin-${level}-design-${design}`)!;
      expect(skin.material).toBe(materials[design]);
      expect(skin.geometry.getAttribute('aStone').getZ(0)).toBe(design);
      expect(visible.find(m => m.name === `visages-eyes-${level}`)?.count).toBe(1);
    }
  }
  batch.dispose();
  materials.forEach(m => m.dispose());
  geo.dispose();
});

it('partitions scenery into spatial groups without dropping or duplicating instances', () => {
  const matrices = [-200, -199, 0, 10, 200].map(z => new THREE.Matrix4().makeTranslation(0, 0, z));
  const groups = spatialGroups(matrices);
  expect(groups).toHaveLength(3);
  expect(groups.flat().sort()).toEqual([0, 1, 2, 3, 4]);
});
