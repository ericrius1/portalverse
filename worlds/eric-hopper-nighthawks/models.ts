import * as THREE from 'three/webgpu';
import { breathe, loadGLB } from '@portalverse/core/rooms/kit';

import dinerUrl from './assets/hopper_diner.glb?url';
import earlySundayUrl from './assets/hopper_early_sunday.glb?url';
import nyMovieUrl from './assets/hopper_ny_movie.glb?url';
import gasStationUrl from './assets/hopper_gas_station.glb?url';
import lighthouseUrl from './assets/hopper_lighthouse.glb?url';

import walkupUrl from './assets/kit_walkup.glb?url';
import apartmentUrl from './assets/kit_apartment.glb?url';
import decoTowerUrl from './assets/kit_deco_tower.glb?url';
import decoSpireUrl from './assets/kit_deco_spire.glb?url';
import lowriseUrl from './assets/kit_lowrise.glb?url';
import waterTowerUrl from './assets/kit_water_tower.glb?url';
import pineUrl from './assets/kit_pine.glb?url';

import checkerCabUrl from './assets/veh_checker_cab.glb?url';
import coupeUrl from './assets/veh_coupe.glb?url';
import milkTruckUrl from './assets/veh_milk_truck.glb?url';
import policeUrl from './assets/veh_police.glb?url';
import limoUrl from './assets/veh_limo.glb?url';
import streetcarUrl from './assets/veh_streetcar.glb?url';
import trainCarUrl from './assets/train_car.glb?url';

import manFedoraSeatedUrl from './assets/fig_man_fedora_seated.glb?url';
import womanRedSeatedUrl from './assets/fig_woman_red_seated.glb?url';
import countermanUrl from './assets/fig_counterman.glb?url';
import standingManUrl from './assets/fig_standing_man.glb?url';
import usheretteUrl from './assets/fig_usherette.glb?url';

import streetlampUrl from './assets/prop_streetlamp.glb?url';
import hydrantUrl from './assets/prop_hydrant.glb?url';
import barberPoleUrl from './assets/prop_barber_pole.glb?url';
import benchUrl from './assets/prop_bench.glb?url';

/**
 * Blender-built Hopper model kit (see `tools/build_hopper_*.py`). Every GLB is one joined mesh with
 * a handful of solid-colour PBR materials, so each model costs one draw call per material however
 * many copies are placed: placements go through `InstancedMesh`.
 */

const URLS = {
  diner: dinerUrl,
  earlySunday: earlySundayUrl,
  nyMovie: nyMovieUrl,
  gasStation: gasStationUrl,
  lighthouse: lighthouseUrl,
  walkup: walkupUrl,
  apartment: apartmentUrl,
  decoTower: decoTowerUrl,
  decoSpire: decoSpireUrl,
  lowrise: lowriseUrl,
  waterTower: waterTowerUrl,
  pine: pineUrl,
  checkerCab: checkerCabUrl,
  coupe: coupeUrl,
  milkTruck: milkTruckUrl,
  police: policeUrl,
  limo: limoUrl,
  streetcar: streetcarUrl,
  trainCar: trainCarUrl,
  manFedoraSeated: manFedoraSeatedUrl,
  womanRedSeated: womanRedSeatedUrl,
  counterman: countermanUrl,
  standingMan: standingManUrl,
  usherette: usheretteUrl,
  streetlamp: streetlampUrl,
  hydrant: hydrantUrl,
  barberPole: barberPoleUrl,
  bench: benchUrl,
} as const;

export type HopperModelId = keyof typeof URLS;

export interface HopperModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

export interface HopperModel {
  id: HopperModelId;
  parts: HopperModelPart[];
  /** Local-space bounds of the whole model (after baking node transforms). */
  bounds: THREE.Box3;
}

/** Anything with an emissive intensity the day/night cycle can drive. */
export interface GlowMaterial {
  emissiveIntensity: number;
}

export interface HopperKit {
  models: Record<HopperModelId, HopperModel>;
  /** `glow_*` materials, with their authored intensity, for lamp modulation. */
  glowMaterials: Array<{ material: GlowMaterial; base: number }>;
  dispose: () => void;
}

function prepareMaterial(mat: THREE.Material, glow: HopperKit['glowMaterials']): THREE.Material {
  const name = mat.name || '';
  const std = mat as THREE.MeshStandardMaterial;
  if (name.startsWith('glow_') && 'emissiveIntensity' in std) {
    // glTF emissive strength comes through as emissiveIntensity; keep a sane floor so it reads as a lamp.
    const base = Math.max(1.2, Math.min(4, std.emissiveIntensity || 1));
    std.emissiveIntensity = base;
    std.toneMapped = true;
    glow.push({ material: std, base });
  } else if (name.startsWith('glass_')) {
    std.transparent = true;
    std.depthWrite = false;
    if (std.opacity >= 0.99) std.opacity = 0.45;
  }
  return mat;
}

async function loadModel(
  id: HopperModelId,
  url: string,
  glow: HopperKit['glowMaterials'],
  seenMaterials: Map<THREE.Material, THREE.Material>,
): Promise<HopperModel> {
  const gltf = await loadGLB(url);
  gltf.scene.updateMatrixWorld(true);
  const parts: HopperModelPart[] = [];
  const bounds = new THREE.Box3();
  const meshes: THREE.Mesh[] = [];
  gltf.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    if (geometry.boundingBox) bounds.union(geometry.boundingBox);
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    let material = seenMaterials.get(src);
    if (!material) {
      material = prepareMaterial(src, glow);
      seenMaterials.set(src, material);
    }
    parts.push({ geometry, material });
    mesh.geometry.dispose();
  }
  return { id, parts, bounds };
}

export async function loadHopperKit(): Promise<HopperKit> {
  const glowMaterials: HopperKit['glowMaterials'] = [];
  const seenMaterials = new Map<THREE.Material, THREE.Material>();
  const ids = Object.keys(URLS) as HopperModelId[];
  // Fetch + parse in parallel; GLTFLoader parsing is async so the frame keeps breathing between files.
  const loaded = await Promise.all(
    ids.map(async (id) => {
      const model = await loadModel(id, URLS[id], glowMaterials, seenMaterials);
      await breathe();
      return model;
    }),
  );
  const models = {} as Record<HopperModelId, HopperModel>;
  for (const m of loaded) models[m.id] = m;

  return {
    models,
    glowMaterials,
    dispose() {
      for (const m of loaded) for (const p of m.parts) p.geometry.dispose();
      for (const mat of seenMaterials.values()) {
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        mat.dispose();
      }
      seenMaterials.clear();
      glowMaterials.length = 0;
    },
  };
}

export interface ModelInstances {
  group: THREE.Group;
  meshes: THREE.InstancedMesh[];
  count: number;
  setMatrixAt: (i: number, m: THREE.Matrix4) => void;
  /** Flag matrices for upload after a batch of `setMatrixAt` calls. */
  commit: () => void;
}

/**
 * One `InstancedMesh` per material part of `model`, all sharing the same per-instance matrices.
 * `dynamic` instances (vehicles, trains) skip frustum culling since their bounds move every frame.
 */
export function instanceModel(
  model: HopperModel,
  matrices: ReadonlyArray<THREE.Matrix4> | number,
  name: string,
  options: { dynamic?: boolean; castShadow?: boolean } = {},
): ModelInstances {
  const count = typeof matrices === 'number' ? matrices : matrices.length;
  const group = new THREE.Group();
  group.name = name;
  const meshes: THREE.InstancedMesh[] = [];
  if (count === 0) {
    return { group, meshes, count, setMatrixAt: () => {}, commit: () => {} };
  }
  for (const part of model.parts) {
    const inst = new THREE.InstancedMesh(part.geometry, part.material, count);
    inst.name = `${name}:${part.material.name || 'mat'}`;
    if (typeof matrices !== 'number') {
      for (let i = 0; i < count; i++) inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (options.dynamic) {
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      inst.frustumCulled = false;
    } else {
      inst.computeBoundingSphere();
      inst.computeBoundingBox();
    }
    meshes.push(inst);
    group.add(inst);
  }
  return {
    group,
    meshes,
    count,
    setMatrixAt(i, m) {
      for (const inst of meshes) inst.setMatrixAt(i, m);
    },
    commit() {
      for (const inst of meshes) inst.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Single static placement of a model authored in world coordinates (hero landmarks). */
export function placeModel(model: HopperModel, name: string, matrix?: THREE.Matrix4): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  for (const part of model.parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.name = `${name}:${part.material.name || 'mat'}`;
    group.add(mesh);
  }
  if (matrix) {
    group.matrixAutoUpdate = false;
    group.matrix.copy(matrix);
  }
  return group;
}

const _dummy = new THREE.Object3D();
/** Compose a TRS matrix (yaw-only rotation, which is all the room's placements need). */
export function trs(
  x: number,
  y: number,
  z: number,
  ry = 0,
  sx = 1,
  sy = sx,
  sz = sx,
): THREE.Matrix4 {
  _dummy.position.set(x, y, z);
  _dummy.rotation.set(0, ry, 0);
  _dummy.scale.set(sx, sy, sz);
  _dummy.updateMatrix();
  return _dummy.matrix.clone();
}
