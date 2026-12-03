import * as THREE from 'three/webgpu';
import type { HeadPlacement } from './layout';
import { stoneDesignIndex } from './stoneDesigns';
import { copyOfGeometry } from './headGeometry';

/** Distances are measured from each head's centre, for the camera of THIS pass. */
export function headDetail(distance: number): number {
  return distance < 75 ? 0 : distance < 165 ? 1 : 2;
}

/** Each pass culls from its own camera. Desktop batches skin by design so each
 * draw samples one pair of maps. All eyes at the same detail level share a draw. */
export function createVisibleHeads(
  heads: HeadPlacement[], matrices: THREE.Matrix4[],
  skins: THREE.BufferGeometry[], eyes: THREE.BufferGeometry[],
  skinMaterials: THREE.Material[], eyeMaterial: THREE.Material,
) {
  const designs = heads.map(stoneDesignIndex);
  const groups = designs.map(design => skinMaterials.length === 1 ? 0 : design);
  const capacities = skinMaterials.map((_, group) => groups.filter(id => id === group).length);
  const meshes: THREE.InstancedMesh[] = [];
  function batch(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, name: string) {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    meshes.push(mesh);
    return mesh;
  }
  const levels = skins.map((source, level) => {
    // Batches have separate instance attributes but share one set of surface buffers per LOD.
    const surface = copyOfGeometry(source);
    const surfaceAttributes = Object.entries(surface.attributes);
    const skin = skinMaterials.map((material, group) => {
      const geometry = group === 0 ? surface : new THREE.BufferGeometry();
      if (group !== 0) {
        for (const [name, attr] of surfaceAttributes) geometry.setAttribute(name, attr);
        geometry.setIndex(surface.index);
        geometry.boundingSphere = surface.boundingSphere;
      }
      const attrs = new THREE.InstancedBufferAttribute(new Float32Array(capacities[group] * 3), 3);
      geometry.setAttribute('aStone', attrs.setUsage(THREE.DynamicDrawUsage));
      const name = `visages-skin-${level}` + (group === 0 ? '' : `-design-${group}`);
      return batch(geometry, material, capacities[group], name);
    });
    const eye = batch(copyOfGeometry(eyes[level]), eyeMaterial, heads.length, `visages-eyes-${level}`);
    return { skin, eye };
  });
  skins[0].computeBoundingSphere();
  const spheres = matrices.map(m => skins[0].boundingSphere!.clone().applyMatrix4(m));
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const cameraPosition = new THREE.Vector3();
  function update(camera: THREE.Camera) {
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
    cameraPosition.setFromMatrixPosition(camera.matrixWorld);
    for (const mesh of meshes) mesh.count = 0;
    for (let i = 0; i < heads.length; i++) {
      if (!frustum.intersectsSphere(spheres[i])) continue;
      const level = levels[headDetail(cameraPosition.distanceTo(spheres[i].center))];
      const skin = level.skin[groups[i]];
      const slot = skin.count++;
      skin.setMatrixAt(slot, matrices[i]);
      level.eye.setMatrixAt(level.eye.count++, matrices[i]);
      skin.geometry.getAttribute('aStone').setXYZ(slot, heads[i].seed, heads[i].weeping, designs[i]);
    }
    for (const mesh of meshes) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      const stone = mesh.geometry.getAttribute('aStone');
      if (stone) stone.needsUpdate = true;
    }
  }
  return { meshes, update, dispose() { meshes.forEach(m => { m.dispose(); m.geometry.dispose(); }); } };
}

/** Spatial batches let ordinary frustum culling skip whole stretches of rubble. */
export function spatialGroups(matrices: THREE.Matrix4[], width = 56): number[][] {
  const groups = new Map<string, number[]>();
  matrices.forEach((m, i) => {
    const key = `${Math.floor(m.elements[12] / width)},${Math.floor(m.elements[14] / width)}`;
    const group = groups.get(key) ?? [];
    group.push(i);
    groups.set(key, group);
  });
  return [...groups.values()];
}
