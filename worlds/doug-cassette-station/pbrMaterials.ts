/// <reference types="vite/client" />
import * as THREE from 'three/webgpu';
import type { ResourceBag } from './city';
import { DESKTOP_ROOM_PROFILE, type IPhonePerformanceProfile } from './iphoneMode';

import concreteAlbedoUrl from './assets/textures/concrete_albedo.png?url';
import concreteNormalUrl from './assets/textures/concrete_normal.png?url';
import concreteRoughnessUrl from './assets/textures/concrete_roughness.png?url';
import steelAlbedoUrl from './assets/textures/steel_albedo.png?url';
import steelNormalUrl from './assets/textures/steel_normal.png?url';
import steelRoughnessUrl from './assets/textures/steel_roughness.png?url';
import woodAlbedoUrl from './assets/textures/wood_albedo.png?url';
import woodNormalUrl from './assets/textures/wood_normal.png?url';
import woodRoughnessUrl from './assets/textures/wood_roughness.png?url';
import facadeAlbedoUrl from './assets/textures/facade_atlas_albedo.png?url';
import facadeEmissiveUrl from './assets/textures/facade_atlas_emissive.png?url';
import princeMuralUrl from './assets/textures/prince_mural.png?url';

export interface CityPbrMaterialPack {
  concrete: THREE.MeshStandardMaterial;
  grimeConcrete: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  rustIron: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  facade: THREE.MeshStandardMaterial;
  mural: THREE.MeshStandardMaterial;
}

// Module-level texture cache: share decoded GPU PBR textures across mounts (preview + active + re-entry)
// so we never duplicate 12 PNG allocations in unified memory on 8 GB MacBooks or iPhones!
const sharedTexCache = new Map<string, THREE.Texture>();
let sharedLoader: THREE.TextureLoader | null = null;

function getSharedTiledTexture(
  url: string,
  repeatX: number,
  repeatY: number,
  srgb: boolean,
  anisotropy: number,
  wrap = true,
): THREE.Texture {
  const key = `${url}|${repeatX}|${repeatY}|${srgb ? 1 : 0}|${wrap ? 1 : 0}`;
  const cached = sharedTexCache.get(key);
  if (cached) {
    if (anisotropy > cached.anisotropy) cached.anisotropy = anisotropy;
    return cached;
  }
  if (!sharedLoader) sharedLoader = new THREE.TextureLoader();
  const tex = sharedLoader.load(url);
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  sharedTexCache.set(key, tex);
  return tex;
}

/**
 * Loads the offline-baked seamless PBR texture sets (Albedo + Tangent-Space Normal + Roughness)
 * generated via NumPy/SciPy/Pillow (`tools/build_pbr_textures.py`), sharing decoded textures at
 * module level across mounts and returning per-mount MeshStandardMaterials tuned for gritty
 * rain-soaked Blade Runner × Necromunda brutalism!
 */
export function createCityPbrMaterials(
  res: ResourceBag,
  perf: IPhonePerformanceProfile = DESKTOP_ROOM_PROFILE,
): CityPbrMaterialPack {
  const aniso = perf.isIPhone ? 1 : 2;

  const concreteMap = getSharedTiledTexture(concreteAlbedoUrl, 2.5, 2.5, true, aniso);
  const concreteNormal = getSharedTiledTexture(concreteNormalUrl, 2.5, 2.5, false, aniso);
  const concreteRough = getSharedTiledTexture(concreteRoughnessUrl, 2.5, 2.5, false, aniso);

  const steelMap = getSharedTiledTexture(steelAlbedoUrl, 2, 2, true, aniso);
  const steelNormal = getSharedTiledTexture(steelNormalUrl, 2, 2, false, aniso);
  const steelRough = getSharedTiledTexture(steelRoughnessUrl, 2, 2, false, aniso);

  const woodMap = getSharedTiledTexture(woodAlbedoUrl, 2.5, 2.5, true, aniso);
  const woodNormal = getSharedTiledTexture(woodNormalUrl, 2.5, 2.5, false, aniso);
  const woodRough = getSharedTiledTexture(woodRoughnessUrl, 2.5, 2.5, false, aniso);

  const facadeMap = getSharedTiledTexture(facadeAlbedoUrl, 1, 3, true, aniso);
  const facadeEmissive = getSharedTiledTexture(facadeEmissiveUrl, 1, 3, true, aniso);

  const muralTex = getSharedTiledTexture(princeMuralUrl, 1, 1, true, aniso, false);

  const concrete = res.mat(new THREE.MeshStandardMaterial({
    color: '#677180',
    map: concreteMap,
    normalMap: concreteNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: concreteRough,
    roughness: 0.74,
    metalness: 0.16,
    envMapIntensity: 1.5,
  }));

  const grimeConcrete = res.mat(new THREE.MeshStandardMaterial({
    color: '#3c4450',
    map: concreteMap,
    normalMap: concreteNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: concreteRough,
    roughness: 0.68,
    metalness: 0.18,
    envMapIntensity: 1.25,
  }));

  const steel = res.mat(new THREE.MeshStandardMaterial({
    color: '#586475',
    map: steelMap,
    normalMap: steelNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: steelRough,
    roughness: 0.62,
    metalness: 0.88,
    envMapIntensity: 1.65,
  }));

  const rustIron = res.mat(new THREE.MeshStandardMaterial({
    color: '#734733',
    map: steelMap,
    normalMap: steelNormal,
    normalScale: new THREE.Vector2(1.18, 1.18),
    roughnessMap: steelRough,
    roughness: 0.84,
    metalness: 0.64,
    envMapIntensity: 1.15,
  }));

  const wood = res.mat(new THREE.MeshStandardMaterial({
    color: '#82634c',
    map: woodMap,
    normalMap: woodNormal,
    normalScale: new THREE.Vector2(0.92, 0.92),
    roughnessMap: woodRough,
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 1.12,
  }));

  const facade = res.mat(new THREE.MeshStandardMaterial({
    color: '#738196',
    map: facadeMap,
    emissive: '#f0dec4',
    emissiveMap: facadeEmissive,
    emissiveIntensity: 1.05,
    roughness: 0.42,
    metalness: 0.36,
    envMapIntensity: 1.45,
  }));

  const mural = res.mat(new THREE.MeshStandardMaterial({
    map: muralTex,
    emissive: '#f5b963',
    emissiveMap: muralTex,
    emissiveIntensity: 0.42,
    roughness: 0.66,
    metalness: 0.08,
    envMapIntensity: 1.0,
  }));

  return { concrete, grimeConcrete, steel, rustIron, wood, facade, mural };
}
