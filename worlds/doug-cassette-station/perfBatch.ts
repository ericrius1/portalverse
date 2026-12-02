import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ResourceBag } from './city';

export interface InstanceTransform {
  x: number;
  y?: number;
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

/**
 * Shared collector so multiple sub-modules (`city`, `cityDistricts`, `skySpire`,
 * `underhiveAndCanopy`) emit ONE consolidated `InstancedMesh` batch per GLB model
 * instead of duplicate instanced batches per module!
 */
export interface GltfInstanceCollector {
  tower: InstanceTransform[];
  hiveTenement: InstanceTransform[];
  pipeGantry: InstanceTransform[];
  utilityCluster: InstanceTransform[];
  streetKiosk: InstanceTransform[];
}

export function createGltfInstanceCollector(): GltfInstanceCollector {
  return {
    tower: [],
    hiveTenement: [],
    pipeGantry: [],
    utilityCluster: [],
    streetKiosk: [],
  };
}

/**
 * Normalizes a cloned BufferGeometry so `mergeGeometries` never fails across mixed
 * Blender/Three.js primitives (uniform non-indexed topology, guaranteed normals,
 * consistent attribute set, optional UV and vertex color baking).
 */
function normalizeGeometryForMerge(
  src: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4,
  keepUv: boolean,
  keepColor: boolean,
  bakeColor?: THREE.Color,
): THREE.BufferGeometry | null {
  if (!src.getAttribute('position')) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(worldMatrix);

  // If worldMatrix had a negative determinant (mirrored scale), flip triangle winding
  if (worldMatrix.determinant() < 0) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i += 3) {
      const x1 = pos.getX(i + 1);
      const y1 = pos.getY(i + 1);
      const z1 = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, x1, y1, z1);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
  } else if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }

  const allowed = new Set<string>(['position', 'normal']);
  if (keepUv) allowed.add('uv');
  if (keepColor) allowed.add('color');

  for (const attrName of Object.keys(g.attributes)) {
    if (!allowed.has(attrName)) g.deleteAttribute(attrName);
  }

  const count = g.getAttribute('position').count;
  if (keepUv && !g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }

  if (keepColor) {
    if (bakeColor) {
      const existing = g.getAttribute('color');
      const arr = new Float32Array(count * 3);
      if (existing) {
        for (let i = 0; i < count; i++) {
          arr[i * 3] = existing.getX(i) * bakeColor.r;
          arr[i * 3 + 1] = existing.getY(i) * bakeColor.g;
          arr[i * 3 + 2] = existing.getZ(i) * bakeColor.b;
        }
      } else {
        for (let i = 0; i < count; i++) {
          arr[i * 3] = bakeColor.r;
          arr[i * 3 + 1] = bakeColor.g;
          arr[i * 3 + 2] = bakeColor.b;
        }
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    } else if (!g.getAttribute('color')) {
      const arr = new Float32Array(count * 3);
      arr.fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    } else {
      // Ensure uniform 3-component float32 color attribute across merged geometries
      const existing = g.getAttribute('color');
      if (existing.itemSize !== 3 || !(existing.array instanceof Float32Array)) {
        const arr = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          arr[i * 3] = existing.getX(i);
          arr[i * 3 + 1] = existing.getY(i);
          arr[i * 3 + 2] = existing.getZ(i);
        }
        g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      }
    }
  }

  g.morphAttributes = {};
  return g;
}

function materialUsesUv(mat: THREE.Material): boolean {
  // Custom NodeMaterials (e.g. SignAtlas TSL shader) sample textures via uv() without setting mat.map
  if ((mat as { isNodeMaterial?: boolean }).isNodeMaterial) return true;
  const m = mat as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
  return Boolean(
    m.map ||
    m.emissiveMap ||
    m.normalMap ||
    m.roughnessMap ||
    m.metalnessMap ||
    m.alphaMap ||
    m.aoMap ||
    m.bumpMap,
  );
}

function materialUsesVertexColor(mat: THREE.Material, sampleGeos?: ReadonlyArray<THREE.Mesh>): boolean {
  if ((mat as { vertexColors?: boolean }).vertexColors) return true;
  if ((mat as { isNodeMaterial?: boolean }).isNodeMaterial && sampleGeos) {
    return sampleGeos.some(m => Boolean(m.geometry.getAttribute('color')));
  }
  return false;
}

type FoldBucketKey = 'matte' | 'metal' | 'emissive';

/**
 * Classifies an untextured, non-transparent static material into one of 3 vertex-color
 * PBR/emissive buckets so dozens of solid-colored Blender/Three materials collapse into
 * just 2–3 draw calls while preserving exact color, metallic sheen, and neon glow!
 */
function classifyFoldableMaterial(
  mat: THREE.Material,
): { bucket: FoldBucketKey; color: THREE.Color } | null {
  if ((mat as { isNodeMaterial?: boolean }).isNodeMaterial) return null;
  if (mat.transparent || (mat as { wireframe?: boolean }).wireframe) return null;
  if (materialUsesUv(mat)) return null;

  if (mat instanceof THREE.MeshBasicMaterial) {
    return { bucket: 'emissive', color: mat.color.clone() };
  }

  if (mat instanceof THREE.MeshStandardMaterial) {
    const em = mat.emissive;
    const emLum = (em.r * 0.299 + em.g * 0.587 + em.b * 0.114) * mat.emissiveIntensity;
    if (emLum > 0.35) {
      // Combine base + emissive boost into bright HDR-ready neon vertex color
      const boost = Math.min(1.65, 0.72 + mat.emissiveIntensity * 0.42);
      const col = new THREE.Color(
        Math.min(1.8, Math.max(mat.color.r * 0.35, em.r * boost)),
        Math.min(1.8, Math.max(mat.color.g * 0.35, em.g * boost)),
        Math.min(1.8, Math.max(mat.color.b * 0.35, em.b * boost)),
      );
      return { bucket: 'emissive', color: col };
    }
    if (mat.metalness >= 0.48) {
      return { bucket: 'metal', color: mat.color.clone() };
    }
    return { bucket: 'matte', color: mat.color.clone() };
  }

  return null;
}

function createFoldedBucketMaterial(bucket: FoldBucketKey, envMapIntensity = 1.35): THREE.Material {
  if (bucket === 'emissive') {
    return new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    });
  }
  if (bucket === 'metal') {
    return new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.32,
      metalness: 0.82,
      envMapIntensity,
    });
  }
  return new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.14,
    envMapIntensity: envMapIntensity * 0.85,
  });
}

export interface CompactStaticOptions {
  /**
   * When true, collapses untextured opaque GLB materials into 3 vertex-colored buckets
   * (matte PBR, metallic PBR, emissive neon) — cutting 10-material GLBs down to 2–3 draw calls!
   */
  foldVertexColors?: boolean;
  envMapIntensity?: number;
}

/**
 * Compacts any static multi-node GLB scene (e.g. `neo_tokyo_tower.glb` with 361 nodes,
 * `hive_tenement_block.glb` with 156 nodes, `underhive_pipe_gantry.glb` with 70 nodes)
 * by baking node transforms and merging all meshes sharing the same material (or vertex-color
 * PBR bucket when `foldVertexColors: true`) into 2–4 meshes total instead of 70–361!
 */
export function compactStaticGltfScene(
  root: THREE.Object3D,
  name?: string,
  options?: CompactStaticOptions,
): THREE.Group {
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();

  const fold = Boolean(options?.foldVertexColors);
  const envIntensity = options?.envMapIntensity ?? 1.35;

  const exactBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const foldedBuckets = new Map<FoldBucketKey, THREE.BufferGeometry[]>();
  const oldGeos = new Set<THREE.BufferGeometry>();

  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat) return;
    oldGeos.add(mesh.geometry);
    relMatrix.multiplyMatrices(invRoot, mesh.matrixWorld);

    if (fold) {
      const folded = classifyFoldableMaterial(mat);
      if (folded) {
        const norm = normalizeGeometryForMerge(mesh.geometry, relMatrix, false, true, folded.color);
        if (norm) {
          let list = foldedBuckets.get(folded.bucket);
          if (!list) {
            list = [];
            foldedBuckets.set(folded.bucket, list);
          }
          list.push(norm);
        }
        return;
      }
    }

    const keepUv = materialUsesUv(mat);
    const keepColor = Boolean((mat as { vertexColors?: boolean }).vertexColors);
    const norm = normalizeGeometryForMerge(mesh.geometry, relMatrix, keepUv, keepColor);
    if (!norm) return;
    let list = exactBuckets.get(mat);
    if (!list) {
      list = [];
      exactBuckets.set(mat, list);
    }
    list.push(norm);
  });

  const compacted = new THREE.Group();
  compacted.name = name ?? (root.name || 'compacted-gltf');

  let idx = 0;
  for (const [bucketKey, geoms] of foldedBuckets.entries()) {
    const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
    if (geoms.length > 1) {
      for (const g of geoms) g.dispose();
    }
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mat = createFoldedBucketMaterial(bucketKey, envIntensity);
    const m = new THREE.Mesh(merged, mat);
    m.name = `${compacted.name}_vc_${bucketKey}_${idx++}`;
    compacted.add(m);
  }

  for (const [mat, geoms] of exactBuckets.entries()) {
    const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
    if (geoms.length > 1) {
      for (const g of geoms) g.dispose();
    }
    if (!merged) continue;
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, mat);
    m.name = `${compacted.name}_mat_${idx++}`;
    compacted.add(m);
  }

  for (const og of oldGeos) og.dispose();
  return compacted;
}

/**
 * Compacts an articulated Blender character GLB (`cyber_human.glb`) by merging child meshes
 * by material WITHIN each animated bone pivot (`Head`, `Torso`, `ArmL`, `ArmR`, `LegL`, `LegR`)
 * while preserving exact pivot transforms and material names for runtime tinting!
 */
export function compactArticulatedGltfScene(
  root: THREE.Object3D,
  pivotNames: ReadonlyArray<string>,
): THREE.Group {
  root.updateMatrixWorld(true);
  const out = new THREE.Group();
  out.name = root.name || 'compacted-character';

  const handled = new Set<THREE.Object3D>();
  const oldGeos = new Set<THREE.BufferGeometry>();

  for (const pName of pivotNames) {
    const pivot = root.getObjectByName(pName);
    if (!pivot) continue;
    handled.add(pivot);

    const newPivot = new THREE.Group();
    newPivot.name = pName;
    // Preserve exact pivot transform relative to root
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const pivotRel = new THREE.Matrix4().multiplyMatrices(invRoot, pivot.matrixWorld);
    pivotRel.decompose(newPivot.position, newPivot.quaternion, newPivot.scale);

    const invPivot = new THREE.Matrix4().copy(pivot.matrixWorld).invert();
    const localMat = new THREE.Matrix4();
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

    pivot.traverse(child => {
      handled.add(child);
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!mat) return;
      oldGeos.add(mesh.geometry);
      localMat.multiplyMatrices(invPivot, mesh.matrixWorld);
      const norm = normalizeGeometryForMerge(mesh.geometry, localMat, materialUsesUv(mat), false);
      if (!norm) return;
      let list = buckets.get(mat);
      if (!list) {
        list = [];
        buckets.set(mat, list);
      }
      list.push(norm);
    });

    for (const [mat, geoms] of buckets.entries()) {
      const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
      if (geoms.length > 1) {
        for (const g of geoms) g.dispose();
      }
      if (!merged) continue;
      merged.computeBoundingSphere();
      newPivot.add(new THREE.Mesh(merged, mat));
    }
    out.add(newPivot);
  }

  // Merge any unparented root-level meshes that weren't under a named pivot
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMat = new THREE.Matrix4();
  const extraBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse(child => {
    if (handled.has(child)) return;
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat) return;
    oldGeos.add(mesh.geometry);
    relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
    const norm = normalizeGeometryForMerge(mesh.geometry, relMat, materialUsesUv(mat), false);
    if (!norm) return;
    let list = extraBuckets.get(mat);
    if (!list) {
      list = [];
      extraBuckets.set(mat, list);
    }
    list.push(norm);
  });
  for (const [mat, geoms] of extraBuckets.entries()) {
    const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
    if (geoms.length > 1) {
      for (const g of geoms) g.dispose();
    }
    if (!merged) continue;
    merged.computeBoundingSphere();
    out.add(new THREE.Mesh(merged, mat));
  }

  for (const og of oldGeos) og.dispose();
  return out;
}

/**
 * Renders N placements of a compacted static GLB using GPU instancing (`THREE.InstancedMesh`):
 * e.g., 38 `hive_tenement_block.glb` buildings render in just 3 draw calls TOTAL instead of 5,928!
 */
export function buildInstancedGltfGroup(
  compactedScene: THREE.Object3D,
  transforms: ReadonlyArray<InstanceTransform>,
  name: string,
  envMapIntensity?: number,
): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.matrixAutoUpdate = false;
  if (transforms.length === 0) return group;

  const dummy = new THREE.Object3D();
  const matrices: THREE.Matrix4[] = new Array(transforms.length);
  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    dummy.position.set(t.x, t.y ?? 0, t.z);
    dummy.rotation.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0);
    dummy.scale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    dummy.updateMatrix();
    matrices[i] = dummy.matrix.clone();
  }

  compactedScene.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat) return;
    if (envMapIntensity !== undefined && 'envMapIntensity' in mat) {
      (mat as THREE.MeshStandardMaterial).envMapIntensity = envMapIntensity;
    }
    const inst = new THREE.InstancedMesh(mesh.geometry, mat, transforms.length);
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.matrixAutoUpdate = false;
    // Wide city-spanning instanced batches should never prematurely frustum-cull when turning the camera
    inst.frustumCulled = false;
    group.add(inst);
  });

  group.updateMatrix();
  return group;
}

/**
 * Merges all static non-animated `THREE.Mesh` leaves inside `group` by material into
 * 1 merged `THREE.Mesh` per shared material, slashing hundreds of individual `addBox()`
 * draw calls down to ~10–15 draw calls while leaving any animated objects untouched!
 *
 * When `foldSolidColors: true`, untextured opaque solid-color `MeshStandardMaterial` and
 * `MeshBasicMaterial` leaves are ALSO folded via vertex colors into 3 shared PBR/neon
 * batches (matte, metallic, emissive) — slashing 100+ colored materials down to 3 draws!
 */
export function mergeStaticMeshesInGroup(
  group: THREE.Group,
  res: ResourceBag,
  options?: {
    skipObjects?: ReadonlySet<THREE.Object3D>;
    skipMaterials?: ReadonlySet<THREE.Material>;
    foldSolidColors?: boolean;
  },
): number {
  group.updateMatrixWorld(true);
  const invGroup = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();
  const skipObj = options?.skipObjects;
  const skipMat = options?.skipMaterials;
  const foldSolidColors = Boolean(options?.foldSolidColors);

  const candidates: Array<{ mesh: THREE.Mesh; mat: THREE.Material }> = [];

  const collect = (node: THREE.Object3D) => {
    if (skipObj?.has(node)) return;
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && !(mesh instanceof THREE.InstancedMesh) && !(mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      const mat = Array.isArray(mesh.material) ? null : mesh.material;
      // Only merge leaf meshes (meshes that don't have animated child attachments)
      if (mat && !skipMat?.has(mat) && mesh.children.length === 0 && mesh.geometry) {
        candidates.push({ mesh, mat });
        return;
      }
    }
    for (const c of node.children) collect(c);
  };
  collect(group);

  const byMat = new Map<THREE.Material, THREE.Mesh[]>();
  const foldedBuckets = new Map<FoldBucketKey, Array<{ mesh: THREE.Mesh; color: THREE.Color }>>();

  for (const c of candidates) {
    if (foldSolidColors) {
      const folded = classifyFoldableMaterial(c.mat);
      if (folded) {
        let list = foldedBuckets.get(folded.bucket);
        if (!list) {
          list = [];
          foldedBuckets.set(folded.bucket, list);
        }
        list.push({ mesh: c.mesh, color: folded.color });
        continue;
      }
    }
    let list = byMat.get(c.mat);
    if (!list) {
      list = [];
      byMat.set(c.mat, list);
    }
    list.push(c.mesh);
  }

  let mergedMeshCount = 0;

  // 1. Emit folded vertex-color batches (matte PBR, metallic PBR, neon emissive)
  for (const [bucketKey, entries] of foldedBuckets.entries()) {
    if (entries.length < 2) continue;
    const geoms: THREE.BufferGeometry[] = [];
    const mergedOriginals: THREE.Mesh[] = [];
    for (const entry of entries) {
      relMatrix.multiplyMatrices(invGroup, entry.mesh.matrixWorld);
      const norm = normalizeGeometryForMerge(entry.mesh.geometry, relMatrix, false, true, entry.color);
      if (norm) {
        geoms.push(norm);
        mergedOriginals.push(entry.mesh);
      }
    }
    if (geoms.length < 2) {
      for (const g of geoms) g.dispose();
      continue;
    }
    const merged = mergeGeometries(geoms, false);
    for (const g of geoms) g.dispose();
    if (!merged) continue;

    merged.computeBoundingSphere();
    res.geo(merged);
    const outMat = res.mat(createFoldedBucketMaterial(bucketKey, 1.35));
    const outMesh = new THREE.Mesh(merged, outMat);
    outMesh.name = `static_vc_${bucketKey}_${mergedMeshCount++}`;
    outMesh.matrixAutoUpdate = false;
    outMesh.updateMatrix();
    group.add(outMesh);

    for (const orig of mergedOriginals) {
      orig.parent?.remove(orig);
    }
  }

  // 2. Emit exact-material merged batches (textured PBR, SignAtlas TSL material, glass, etc.)
  for (const [mat, meshes] of byMat.entries()) {
    if (meshes.length < 2) continue;
    const keepUv = materialUsesUv(mat);
    const keepColor = materialUsesVertexColor(mat, meshes);
    const geoms: THREE.BufferGeometry[] = [];
    const mergedOriginals: THREE.Mesh[] = [];

    for (const m of meshes) {
      relMatrix.multiplyMatrices(invGroup, m.matrixWorld);
      const norm = normalizeGeometryForMerge(m.geometry, relMatrix, keepUv, keepColor);
      if (norm) {
        geoms.push(norm);
        mergedOriginals.push(m);
      }
    }
    if (geoms.length < 2) {
      for (const g of geoms) g.dispose();
      continue;
    }

    const merged = mergeGeometries(geoms, false);
    for (const g of geoms) g.dispose();
    if (!merged) continue;

    merged.computeBoundingSphere();
    res.geo(merged);
    const outMesh = new THREE.Mesh(merged, mat);
    outMesh.name = `static_batch_${mergedMeshCount++}`;
    outMesh.matrixAutoUpdate = false;
    outMesh.updateMatrix();
    group.add(outMesh);

    for (const orig of mergedOriginals) {
      orig.parent?.remove(orig);
    }
  }

  return mergedMeshCount;
}

/**
 * Freezes `matrixAutoUpdate = false` on static objects (skipping any animated subtrees)
 * so Three.js doesn't waste CPU recomputing static world matrices every frame.
 */
export function freezeStaticMatrices(
  root: THREE.Object3D,
  skipObjects?: ReadonlySet<THREE.Object3D>,
): void {
  const walk = (node: THREE.Object3D) => {
    if (skipObjects?.has(node)) return;
    if (node !== root) {
      node.updateMatrix();
      node.matrixAutoUpdate = false;
    }
    for (const c of node.children) walk(c);
  };
  root.updateMatrixWorld(true);
  walk(root);
}
