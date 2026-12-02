/// <reference types="vite/client" />
import * as THREE from 'three/webgpu';
import { breathe, disposeObject, loadGLB, seededRandom } from '@portalverse/core/rooms/kit';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  ANALOG_SHOP_POS,
  BUS_STOP_POS,
  CONBINI_POS,
  EASTER_EGGS,
  NOODLE_BAR_POS,
  OPTICS_SHOP_POS,
  TROLLEY_TRACK_Z,
  addRoomWallColliders,
  isInsideUndergroundOpening,
  stationHeight,
  type SolidBox,
  type SolidCylinder,
} from './terrain';
import { createGpuSteamMaterial, createHoloRibbonMaterial } from './shaders';
import type { DissolveFactors, ShopId } from './worldState';
import { DESKTOP_ROOM_PROFILE, type IPhonePerformanceProfile } from './iphoneMode';
import type { SignAtlasHandle } from './signAtlas';

import noodleBarUrl from './assets/white_dragon_noodle_bar.glb?url';
import towerUrl from './assets/neo_tokyo_tower.glb?url';
import trolleyUrl from './assets/electro_trolley.glb?url';
import scooterUrl from './assets/cyber_scooter.glb?url';
import humanUrl from './assets/cyber_human.glb?url';
import roseShrineUrl from './assets/b612_rose_shrine.glb?url';
import taxiSpinnerUrl from './assets/cyber_taxi_spinner.glb?url';
import biplaneUrl from './assets/little_prince_biplane.glb?url';
import streetKioskUrl from './assets/cyber_street_kiosk.glb?url';
import hiveTenementUrl from './assets/hive_tenement_block.glb?url';
import pipeGantryUrl from './assets/underhive_pipe_gantry.glb?url';
import utilityClusterUrl from './assets/cyber_utility_cluster.glb?url';
import type { CityPbrMaterialPack } from './pbrMaterials';
import {
  buildInstancedGltfGroup,
  compactArticulatedGltfScene,
  compactStaticGltfScene,
  mergeStaticMeshesInGroup,
  type GltfInstanceCollector,
  type InstanceTransform,
} from './perfBatch';

export interface BlenderAssetPack {
  noodleBar: GLTF;
  tower: GLTF;
  trolley: GLTF;
  scooter: GLTF;
  human: GLTF;
  roseShrine: GLTF;
  taxiSpinner: GLTF;
  biplane: GLTF;
  streetKiosk: GLTF;
  hiveTenement: GLTF;
  pipeGantry: GLTF;
  utilityCluster: GLTF;
}

// Module-level GLB template cache: load & vertex-color-compact all 12 Blender GLBs ONCE per session
// so preview+active mounts and re-entries across the portal loop reuse shared GPU buffers with zero re-parse stall!
let cachedBlenderAssetsPromise: Promise<BlenderAssetPack> | null = null;

export async function loadBlenderAssets(): Promise<BlenderAssetPack> {
  if (cachedBlenderAssetsPromise) return cachedBlenderAssetsPromise;

  cachedBlenderAssetsPromise = (async () => {
    const [
      noodleBar,
      tower,
      trolley,
      scooter,
      human,
      roseShrine,
      taxiSpinner,
      biplane,
      streetKiosk,
      hiveTenement,
      pipeGantry,
      utilityCluster,
    ] = await Promise.all([
      loadGLB(noodleBarUrl),
      loadGLB(towerUrl),
      loadGLB(trolleyUrl),
      loadGLB(scooterUrl),
      loadGLB(humanUrl),
      loadGLB(roseShrineUrl),
      loadGLB(taxiSpinnerUrl),
      loadGLB(biplaneUrl),
      loadGLB(streetKioskUrl),
      loadGLB(hiveTenementUrl),
      loadGLB(pipeGantryUrl),
      loadGLB(utilityClusterUrl),
    ]);

    // Compact static Blender GLBs with vertex-color material folding (10 mats -> 2-3 draw calls per GLB!)
    noodleBar.scene = compactStaticGltfScene(noodleBar.scene, 'noodle-bar', { foldVertexColors: true, envMapIntensity: 1.6 });
    tower.scene = compactStaticGltfScene(tower.scene, 'neo-tokyo-tower', { foldVertexColors: true, envMapIntensity: 1.35 });
    await breathe();
    trolley.scene = compactStaticGltfScene(trolley.scene, 'electro-trolley', { foldVertexColors: true, envMapIntensity: 1.5 });
    // Keep scooter & taxiSpinner material names intact so ScooterBody/Accent & SpinnerBody/Accent tint cleanly
    scooter.scene = compactStaticGltfScene(scooter.scene, 'cyber-scooter');
    roseShrine.scene = compactStaticGltfScene(roseShrine.scene, 'b612-rose-shrine', { foldVertexColors: true, envMapIntensity: 1.55 });
    taxiSpinner.scene = compactStaticGltfScene(taxiSpinner.scene, 'cyber-taxi-spinner');
    await breathe();
    streetKiosk.scene = compactStaticGltfScene(streetKiosk.scene, 'cyber-street-kiosk', { foldVertexColors: true, envMapIntensity: 1.35 });
    hiveTenement.scene = compactStaticGltfScene(hiveTenement.scene, 'hive-tenement-block', { foldVertexColors: true, envMapIntensity: 1.3 });
    pipeGantry.scene = compactStaticGltfScene(pipeGantry.scene, 'underhive-pipe-gantry', { foldVertexColors: true, envMapIntensity: 1.25 });
    utilityCluster.scene = compactStaticGltfScene(utilityCluster.scene, 'cyber-utility-cluster', { foldVertexColors: true, envMapIntensity: 1.3 });
    await breathe();
    biplane.scene = compactArticulatedGltfScene(biplane.scene, ['Propeller']);
    human.scene = compactArticulatedGltfScene(human.scene, ['Head', 'Torso', 'ArmL', 'ArmR', 'LegL', 'LegR']);

    return {
      noodleBar,
      tower,
      trolley,
      scooter,
      human,
      roseShrine,
      taxiSpinner,
      biplane,
      streetKiosk,
      hiveTenement,
      pipeGantry,
      utilityCluster,
    };
  })();

  try {
    return await cachedBlenderAssetsPromise;
  } catch (err) {
    cachedBlenderAssetsPromise = null;
    throw err;
  }
}

export function disposeBlenderAssets(_pack: BlenderAssetPack): void {
  // Module-cached compacted GLB templates stay shared across mounts (preview + active + re-entry).
  void disposeObject;
}

export interface ResourceBag {
  geo: <T extends THREE.BufferGeometry>(g: T) => T;
  mat: <T extends THREE.Material>(m: T) => T;
  tex: <T extends THREE.Texture>(t: T) => T;
  dispose: () => void;
}

export function createResourceBag(): ResourceBag {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  return {
    geo<T extends THREE.BufferGeometry>(g: T): T {
      geos.push(g);
      return g;
    },
    mat<T extends THREE.Material>(m: T): T {
      mats.push(m);
      return m;
    },
    tex<T extends THREE.Texture>(t: T): T {
      texs.push(t);
      return t;
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
    },
  };
}

/**
 * Generates a rich procedural Blade Runner Neon-Rain Equirectangular Environment Map
 * so every metallic chrome counter, wet vinyl trenchcoat, beveled steel building,
 * scooter fairing, and trolley hull catches realistic warm-amber & cyan nighttime reflections!
 */
export function createNeonRainEnvTexture(
  perf: IPhonePerformanceProfile = DESKTOP_ROOM_PROFILE,
): THREE.CanvasTexture {
  const [ew, eh] = perf.envMapSize;
  const sx = ew / 512;
  const sy = eh / 256;
  const canvas = document.createElement('canvas');
  canvas.width = ew;
  canvas.height = eh;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Moody blue-violet wet night sky gradient down to warm neon-lit wet street bounce
    const grad = ctx.createLinearGradient(0, 0, 0, eh);
    grad.addColorStop(0.0, '#101528');
    grad.addColorStop(0.35, '#1d223f');
    grad.addColorStop(0.5, '#3b243c');
    grad.addColorStop(0.62, '#1f293d');
    grad.addColorStop(1.0, '#0c101a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, ew, eh);

    // Bright specular neon reflection strips (warm noodle amber, crimson, electric cyan, soft magenta)
    const strips: Array<[number, number, number, number, string]> = [
      [35, 96, 95, 38, 'rgba(255, 168, 72, 0.85)'],
      [148, 86, 82, 42, 'rgba(244, 63, 94, 0.78)'],
      [252, 92, 92, 36, 'rgba(34, 211, 238, 0.85)'],
      [372, 88, 98, 40, 'rgba(244, 114, 182, 0.75)'],
      [110, 42, 290, 22, 'rgba(186, 230, 253, 0.35)'],
      [60, 165, 140, 28, 'rgba(251, 191, 36, 0.42)'],
      [260, 168, 160, 28, 'rgba(56, 189, 248, 0.44)'],
    ];
    for (const [x, y, w, h, col] of strips) {
      ctx.fillStyle = col;
      ctx.filter = `blur(${Math.max(4, Math.round(10 * sx))}px)`;
      ctx.fillRect(x * sx, y * sy, w * sx, h * sy);
    }
    ctx.filter = 'none';
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Smooth vertical alpha-gradient texture for volumetric rain-mist light cones
 * (scooter headlights, trolley beams, overhead sodium streetlamps) so cones
 * dissolve softly into the rainy night air with zero hard geometric edges!
 */
export function createVolumetricConeTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // In ConeGeometry UV, V=1 (top of canvas y=0) is the sharp lamp apex, V=0 (bottom y=128) is the open wide base
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.42)');
    grad.addColorStop(0.68, 'rgba(255, 255, 255, 0.10)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNeonSign(
  w: number,
  h: number,
  bg: string,
  border: string,
  lines: Array<{ text: string; color: string; size: number; y: number }>,
): THREE.CanvasTexture {
  return makeCanvasTexture(w, h, (ctx, cw, ch) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = border;
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, cw - 16, ch - 16);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const l of lines) {
      ctx.fillStyle = l.color;
      ctx.shadowColor = l.color;
      ctx.shadowBlur = 14;
      ctx.font = `bold ${l.size}px monospace`;
      ctx.fillText(l.text, cw / 2, l.y);
    }
    ctx.shadowBlur = 0;
  });
}

function createVendingTex(title: string, headerCol: string, cans: string[]): THREE.CanvasTexture {
  return makeCanvasTexture(256, 384, (ctx, w, h) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = headerCol;
    ctx.fillRect(10, 10, w - 20, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(title, w / 2, 39);
    for (let r = 0; r < 4; r++) {
      const sy = 72 + r * 72;
      ctx.fillStyle = '#334155';
      ctx.fillRect(14, sy + 46, w - 28, 7);
      for (let c = 0; c < 5; c++) {
        const cx = 22 + c * 44;
        ctx.fillStyle = cans[(r + c) % cans.length];
        ctx.fillRect(cx, sy + 6, 30, 38);
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(cx + 4, sy + 10, 6, 26);
        ctx.fillStyle = c % 2 === 0 ? '#22d3ee' : '#fbbf24';
        ctx.fillRect(cx + 6, sy + 56, 18, 6);
      }
    }
  });
}

export function createCrtTextures(): THREE.CanvasTexture[] {
  const ch0 = makeCanvasTexture(256, 192, (ctx, w, h) => {
    ctx.fillStyle = '#090d1a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(w / 2, 82, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    for (let y = 102; y < h; y += 14) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    for (let x = -40; x <= w + 40; x += 26) {
      ctx.beginPath(); ctx.moveTo(w / 2, 102); ctx.lineTo(x, h); ctx.stroke();
    }
  });
  const ch1 = makeCanvasTexture(256, 192, (ctx, w, h) => {
    ctx.fillStyle = '#07131d';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 17px monospace';
    ctx.fillText('SKY STATIC // CH-88', 18, 30);
    const rand = seededRandom(888);
    for (let i = 0; i < 320; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#22d3ee' : i % 3 === 1 ? '#f472b6' : '#e2e8f0';
      ctx.globalAlpha = 0.25 + rand() * 0.65;
      ctx.fillRect(rand() * w, 44 + rand() * (h - 52), 4 + rand() * 10, 3);
    }
    ctx.globalAlpha = 1;
  });
  const ch2 = makeCanvasTexture(256, 192, (ctx, w, h) => {
    ctx.fillStyle = '#120b24';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f472b6';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('VOIGHT-KAMPFF EYE', 24, 30);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(w / 2, 110, 44, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#10b981';
    ctx.beginPath(); ctx.arc(w / 2, 110, 18, 0, Math.PI * 2); ctx.fill();
  });
  const ch3 = makeCanvasTexture(256, 192, (ctx, w, h) => {
    ctx.fillStyle = '#061a18';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x < w; x += 4) {
      const y = 104 + Math.sin(x * 0.09) * 32 + Math.cos(x * 0.22) * 14;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('SECTOR 09 • 88 BPM', 28, 30);
  });
  return [ch0, ch1, ch2, ch3];
}

/** Boosts PBR envMapIntensity on imported Blender StandardMaterials for rich wet-night sheen. */
function enhancePbrSheen(obj: THREE.Object3D, envIntensity = 1.45): void {
  obj.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial) {
        m.envMapIntensity = envIntensity;
      }
    }
  });
}

export interface ElectroTrolleyRig {
  group: THREE.Group;
  doorLeft: THREE.Object3D | null;
  doorRight: THREE.Object3D | null;
  sparkMesh: THREE.Mesh;
  applyDissolve: (factors: DissolveFactors) => void;
}

export interface CityBuildResult {
  solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] };
  trolley: ElectroTrolleyRig;
  busSignCanvas: HTMLCanvasElement;
  busSignTex: THREE.CanvasTexture;
  shopSignMats: Record<ShopId, THREE.MeshBasicMaterial>;
  steamPuffs: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number; speed: number }>;
  holoOptics: THREE.Group[];
  opticsDrone: THREE.Group;
  mainCrtScreen: THREE.Mesh;
  crtTextures: THREE.CanvasTexture[];
  vendingDrinkHolos: THREE.Group[];
  playerNoodleBowl: THREE.Group;
  trafficLights: Array<{ red: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial }>;
  easterEggVisuals: Array<{ id: string; group: THREE.Group; halo: THREE.Mesh }>;
  catMochiTail: THREE.Mesh;
  streetLights: THREE.PointLight[];
}

/**
 * Builds the Blade Runner / Neo-Tokyo Street Corner powered by Blender 5.3 GLB Hero Assets:
 * - `white_dragon_noodle_bar.glb` bathed in warm golden-amber Blade Runner counter lighting
 * - 8 instanced `neo_tokyo_tower.glb` brutalist megastructures with 3D balconies, ACs, pipes & beacons
 * - `electro_trolley.glb` gliding perpendicular East -> West with real animated doors & wireframe dissolve
 * - Kuro Cyber-Optics, Analog Ghost CRT Shrine, Gekko Mart 24H Conbini, Covered Bus Stop & 5 Easter Eggs
 */
export async function buildNeoTokyoCorner(
  root: THREE.Group,
  res: ResourceBag,
  assets: BlenderAssetPack,
  streetMat: THREE.MeshBasicNodeMaterial,
  perf: IPhonePerformanceProfile = DESKTOP_ROOM_PROFILE,
  pbr?: CityPbrMaterialPack,
  signAtlas?: SignAtlasHandle,
  gltfCollector?: GltfInstanceCollector,
): Promise<CityBuildResult> {
  const rand = seededRandom(204911);
  const solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] } = { boxes: [], cylinders: [] };

  // Resolution-scaled neon sign fallback (used only if signAtlas is not provided)
  const createScaledSign = (
    w: number,
    h: number,
    bg: string,
    border: string,
    lines: Array<{ text: string; color: string; size: number; y: number }>,
  ) => {
    const s = perf.signScale;
    return createNeonSign(
      Math.max(64, Math.round(w * s)),
      Math.max(64, Math.round(h * s)),
      bg,
      border,
      lines.map(l => ({ ...l, size: Math.max(10, Math.round(l.size * s)), y: Math.round(l.y * s) })),
    );
  };

  // 1. Wet Perpendicular Intersection & Raised Corner Sidewalks (with real physical stairwell shaft cutouts!)
  const segs = Math.max(perf.floorSegments, 64);
  const floorGeo = res.geo(new THREE.PlaneGeometry(118, 118, segs, segs));
  floorGeo.rotateX(-Math.PI / 2);
  const fPos = floorGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < fPos.count; i++) {
    fPos.setY(i, stationHeight(fPos.getX(i), fPos.getZ(i)));
  }
  // Remove street triangles whose centroid falls inside any underground stairwell shaft opening
  // so players descend unobstructed concrete stairs into the Underhive with zero floor clipping!
  const srcIdx = floorGeo.getIndex();
  if (srcIdx) {
    const kept: number[] = [];
    for (let t = 0; t < srcIdx.count; t += 3) {
      const a = srcIdx.getX(t);
      const b = srcIdx.getX(t + 1);
      const c = srcIdx.getX(t + 2);
      const cx = (fPos.getX(a) + fPos.getX(b) + fPos.getX(c)) / 3;
      const cz = (fPos.getZ(a) + fPos.getZ(b) + fPos.getZ(c)) / 3;
      if (!isInsideUndergroundOpening(cx, cz)) {
        kept.push(a, b, c);
      }
    }
    floorGeo.setIndex(kept);
  }
  floorGeo.computeVertexNormals();
  const floorMesh = new THREE.Mesh(floorGeo, streetMat);
  floorMesh.name = 'neo-tokyo-intersection';
  floorMesh.matrixAutoUpdate = false;
  floorMesh.updateMatrix();
  root.add(floorMesh);

  // Lighting is managed by the unified 3-PointLight Zone Rig in index.ts (zero redundant PointLights!)
  const streetLights: THREE.PointLight[] = [];

  const darkSteelMat = pbr ? pbr.steel : res.mat(new THREE.MeshStandardMaterial({ color: '#1b2232', roughness: 0.36, metalness: 0.78, envMapIntensity: 1.4 }));
  const concreteMat = pbr ? pbr.concrete : res.mat(new THREE.MeshStandardMaterial({ color: '#222838', roughness: 0.78, envMapIntensity: 1.1 }));
  const chromeMat = res.mat(new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.24, metalness: 0.9, envMapIntensity: 1.45 }));
  const glassMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#64748b',
    transparent: true,
    opacity: 0.28,
    roughness: 0.18,
    side: THREE.DoubleSide,
  }));
  const cyanNeonMat = res.mat(new THREE.MeshStandardMaterial({ color: '#67e8f9', emissive: '#0891b2', emissiveIntensity: 1.85 }));
  const pinkNeonMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fda4af', emissive: '#be123c', emissiveIntensity: 1.85 }));
  const amberNeonMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#d97706', emissiveIntensity: 1.9 }));
  const emeraldNeonMat = res.mat(new THREE.MeshStandardMaterial({ color: '#6ee7b7', emissive: '#047857', emissiveIntensity: 1.7 }));

  // Collect all steam emitter coordinates into 1 single 100% GPU-animated InstancedMesh (0 ms CPU!)
  const steamPuffs: CityBuildResult['steamPuffs'] = [];
  const gpuSteamSeeds: Array<[number, number, number, number]> = [];
  const addSteamEmitter = (worldX: number, worldY: number, worldZ: number, count = 4) => {
    const scaledCount = Math.max(2, Math.round(count * (perf.isIPhone ? 0.65 : 1.1)));
    for (let i = 0; i < scaledCount; i++) {
      gpuSteamSeeds.push([worldX, worldY, worldZ, i / scaledCount + rand() * 0.2]);
    }
  };

  // Raised Chrome East–West Tram Rails + Overhead Electrified Catenary Wire
  const railGeo = res.geo(new THREE.BoxGeometry(74, 0.04, 0.08));
  for (const rz of [TROLLEY_TRACK_Z - 0.65, TROLLEY_TRACK_Z + 0.65]) {
    const rail = new THREE.Mesh(railGeo, chromeMat);
    rail.position.set(0, 0.02, rz);
    root.add(rail);
  }
  const catenary = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.024, 0.024, 74, 6).rotateZ(Math.PI / 2)), darkSteelMat);
  catenary.position.set(0, 4.3, TROLLEY_TRACK_Z);
  root.add(catenary);

  await breathe();

  // =========================================================================
  // 2. NW CORNER — BLENDER HERO: WHITE DRAGON NOODLE BAR (`white_dragon_noodle_bar.glb`)
  // =========================================================================
  const noodleY = stationHeight(NOODLE_BAR_POS.x, NOODLE_BAR_POS.z);
  const noodleGroup = new THREE.Group();
  noodleGroup.position.set(NOODLE_BAR_POS.x, noodleY, NOODLE_BAR_POS.z);

  const noodleModel = assets.noodleBar.scene.clone(true);
  enhancePbrSheen(noodleModel, 1.65);
  noodleGroup.add(noodleModel);

  // Dual glowing Blade Runner WHITE DRAGON neon signboards (atlas-packed, dynamic schedule tint!)
  let noodleSignMat: THREE.MeshBasicMaterial;
  if (signAtlas) {
    noodleSignMat = signAtlas.createIsolatedMaterial();
    const nRect = signAtlas.registerSign({
      width: 512,
      height: 192,
      bg: '#14080e',
      border: '#f43f5e',
      accent: '#fb7185',
      style: 'neon-marquee',
      icon: 'dragon',
      lines: [
        { text: '龍 麺   WHITE DRAGON', color: '#fb7185', size: 40, y: 66 },
        { text: 'NOODLE BAR • TWO! TWO! FOUR!', color: '#fde047', size: 22, y: 134 },
      ],
    });
    const noodleSignEast = new THREE.Mesh(signAtlas.createPlaneGeometry(nRect, 5.0, 1.65, { emissive: 1.35 }), noodleSignMat);
    noodleSignEast.position.set(3.76, 4.15, 0);
    noodleSignEast.rotation.y = Math.PI / 2;
    const noodleSignSouth = new THREE.Mesh(signAtlas.createPlaneGeometry(nRect, 4.2, 1.45, { emissive: 1.35 }), noodleSignMat);
    noodleSignSouth.position.set(0.65, 4.18, 3.88);
    noodleGroup.add(noodleSignEast, noodleSignSouth);

    signAtlas.addSignMesh(noodleGroup, {
      width: 256,
      height: 320,
      bg: '#140c08',
      border: '#f59e0b',
      accent: '#fde047',
      style: 'menu-board',
      icon: 'ramen',
      lines: [
        { text: '本日メニュー', color: '#fde047', size: 28, y: 48 },
        { text: '特製味噌 ¥880', color: '#fb7185', size: 25, y: 112 },
        { text: '黒ニンニク ¥920', color: '#f8fafc', size: 23, y: 168 },
        { text: '合成豚骨 ¥960', color: '#f8fafc', size: 23, y: 222 },
        { text: 'OPEN 24H', color: '#22d3ee', size: 22, y: 278 },
      ],
    }, { worldW: 1.18, worldH: 1.48, x: -0.55, y: 1.82, z: 3.86, emissive: 1.15, flickerAmt: 0.08 });

    signAtlas.addSignMesh(noodleGroup, {
      width: 512,
      height: 128,
      bg: '#26140a',
      border: '#fbbf24',
      accent: '#fde047',
      style: 'menu-board',
      lines: [
        { text: '龍麺 • 味噌 • 醤油 • 塩 • 辛味 • 餃子 • 清酒', color: '#fef3c7', size: 28, y: 66 },
      ],
    }, { worldW: 5.2, worldH: 0.72, x: 0.02, y: 2.02, z: 0, ry: Math.PI / 2, emissive: 1.1, flickerAmt: 0.05 });
  } else {
    const noodleSignTex = res.tex(createNeonSign(512, 192, '#14080e', '#f43f5e', [
      { text: '龍 麺   WHITE DRAGON', color: '#fb7185', size: 42, y: 66 },
      { text: 'NOODLE BAR • TWO! TWO! FOUR!', color: '#fde047', size: 22, y: 132 },
    ]));
    noodleSignMat = res.mat(new THREE.MeshBasicMaterial({ map: noodleSignTex }));
    const noodleSignEast = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(5.0, 1.65)), noodleSignMat);
    noodleSignEast.position.set(3.76, 4.15, 0);
    noodleSignEast.rotation.y = Math.PI / 2;
    const noodleSignSouth = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(4.2, 1.45)), noodleSignMat);
    noodleSignSouth.position.set(0.65, 4.18, 3.88);
    const menuWallTex = res.tex(createNeonSign(256, 320, '#140c08', '#f59e0b', [
      { text: '本日メニュー', color: '#fde047', size: 28, y: 48 },
      { text: '特製味噌 ¥880', color: '#fb7185', size: 26, y: 112 },
      { text: '黒ニンニク ¥920', color: '#f8fafc', size: 24, y: 168 },
      { text: '合成豚骨 ¥960', color: '#f8fafc', size: 24, y: 222 },
      { text: 'OPEN 24H', color: '#22d3ee', size: 22, y: 278 },
    ]));
    const menuWallMesh = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.18, 1.48)), res.mat(new THREE.MeshBasicMaterial({ map: menuWallTex })));
    menuWallMesh.position.set(-0.55, 1.82, 3.86);
    const kitchenMenuTex = res.tex(createNeonSign(512, 128, '#26140a', '#fbbf24', [
      { text: '龍麺 • 味噌 • 醤油 • 塩 • 辛味 • 餃子 • 清酒', color: '#fef3c7', size: 28, y: 66 },
    ]));
    const kitchenMenuMesh = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(5.2, 0.72)), res.mat(new THREE.MeshBasicMaterial({ map: kitchenMenuTex })));
    kitchenMenuMesh.position.set(0.02, 2.02, 0);
    kitchenMenuMesh.rotation.y = Math.PI / 2;
    noodleGroup.add(noodleSignEast, noodleSignSouth, menuWallMesh, kitchenMenuMesh);
  }

  // Rising atmospheric steam billowing from the Blender copper stockpots & counter ramen bowls (GPU instanced!)
  addSteamEmitter(NOODLE_BAR_POS.x + 0.95, noodleY + 1.46, NOODLE_BAR_POS.z - 0.4, 5);
  addSteamEmitter(NOODLE_BAR_POS.x + 0.95, noodleY + 1.46, NOODLE_BAR_POS.z + 0.7, 4);
  for (const sy of [-1.56, 0.52, 1.56]) {
    addSteamEmitter(NOODLE_BAR_POS.x + 1.98, noodleY + 1.28, NOODLE_BAR_POS.z + sy, 3);
  }

  // Interactive Player Noodle Bowl (appears when you step up to order!)
  const playerNoodleBowl = new THREE.Group();
  const bowlGeo = res.geo(new THREE.CylinderGeometry(0.16, 0.09, 0.13, 16));
  const pBowl = new THREE.Mesh(bowlGeo, res.mat(new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.22 })));
  const pBroth = new THREE.Mesh(
    res.geo(new THREE.CircleGeometry(0.14, 14).rotateX(-Math.PI / 2)),
    res.mat(new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#b45309', emissiveIntensity: 0.55 })),
  );
  pBroth.position.y = 0.06;
  const chop = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.008, 0.006, 0.34, 6)), amberNeonMat);
  chop.position.set(0.05, 0.1, 0.04);
  chop.rotation.z = 0.45;
  playerNoodleBowl.add(pBowl, pBroth, chop);
  playerNoodleBowl.position.set(1.98, 1.16, -0.52);
  playerNoodleBowl.visible = false;
  noodleGroup.add(playerNoodleBowl);

  root.add(noodleGroup);
  // Solid kitchen core & counter (blocks walking through counter/kitchen while keeping awning stool strip walkable!)
  solids.boxes.push(
    { minX: NOODLE_BAR_POS.x - 3.0, maxX: NOODLE_BAR_POS.x + 2.38, minZ: NOODLE_BAR_POS.z - 3.8, maxZ: NOODLE_BAR_POS.z + 3.8, minY: 0, maxY: 4.3 },
  );
  // Solid canopy truss columns so players collide cleanly with the front awning posts
  for (const tz of [-3.6, 0, 3.6]) {
    solids.cylinders.push({ x: NOODLE_BAR_POS.x + 3.45, z: NOODLE_BAR_POS.z + tz, radius: 0.14, minY: 0, maxY: 3.4 });
  }

  await breathe();

  // =========================================================================
  // 3. NE CORNER — COVERED BUS STOP & WALKABLE KURO'S CYBER-OPTICS CLINIC
  // =========================================================================
  const busY = stationHeight(BUS_STOP_POS.x, BUS_STOP_POS.z);
  const busGroup = new THREE.Group();
  busGroup.position.set(BUS_STOP_POS.x, busY, BUS_STOP_POS.z);

  const busRoof = new THREE.Mesh(res.geo(new THREE.BoxGeometry(5.8, 0.15, 2.5)), darkSteelMat);
  busRoof.position.set(0, 3.05, 0);
  const busRoofGlow = new THREE.Mesh(res.geo(new THREE.BoxGeometry(5.8, 0.09, 0.09)), cyanNeonMat);
  busRoofGlow.position.set(0, 3.02, 1.24);
  const busBackGlass = new THREE.Mesh(res.geo(new THREE.BoxGeometry(5.2, 2.75, 0.08)), glassMat);
  busBackGlass.position.set(0, 1.5, -1.05);
  for (const bx of [-2.5, 2.5]) {
    const p = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.14, 3.05, 0.14)), darkSteelMat);
    p.position.set(bx, 1.52, -1.05);
    busGroup.add(p);
  }
  const busBench = new THREE.Mesh(res.geo(new THREE.BoxGeometry(3.4, 0.1, 0.62)), darkSteelMat);
  busBench.position.set(0, 0.54, -0.58);
  const busPole = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.07, 0.08, 3.6, 10)), chromeMat);
  busPole.position.set(-2.95, 1.8, 0.8);
  const busBeacon = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 16).rotateX(Math.PI / 2)), cyanNeonMat);
  busBeacon.position.set(-2.95, 3.3, 0.8);
  busGroup.add(busRoof, busRoofGlow, busBackGlass, busBench, busPole, busBeacon);

  const busSignCanvas = document.createElement('canvas');
  busSignCanvas.width = 512;
  busSignCanvas.height = 192;
  const busSignTex = res.tex(new THREE.CanvasTexture(busSignCanvas));
  busSignTex.colorSpace = THREE.SRGBColorSpace;
  const busSign = new THREE.Mesh(
    res.geo(new THREE.PlaneGeometry(2.8, 1.02)),
    res.mat(new THREE.MeshBasicMaterial({ map: busSignTex })),
  );
  busSign.position.set(0, 2.15, -0.95);
  busGroup.add(busSign);
  root.add(busGroup);
  solids.boxes.push(
    { minX: BUS_STOP_POS.x - 2.8, maxX: BUS_STOP_POS.x + 2.8, minZ: BUS_STOP_POS.z - 1.25, maxZ: BUS_STOP_POS.z - 0.82, minY: 0, maxY: 3.1 },
    { minX: BUS_STOP_POS.x - 1.7, maxX: BUS_STOP_POS.x + 1.7, minZ: BUS_STOP_POS.z - 0.88, maxZ: BUS_STOP_POS.z - 0.28, minY: 0, maxY: 0.72 },
  );
  solids.cylinders.push({ x: BUS_STOP_POS.x - 2.95, z: BUS_STOP_POS.z + 0.8, radius: 0.16, minY: 0, maxY: 3.6 });

  // Walkable Kuro's Cyber-Optics & Bio-Mod Clinic (open West glass doorway at local X = -2.8, Z in [-1.2, 1.2])
  const opticsY = stationHeight(OPTICS_SHOP_POS.x, OPTICS_SHOP_POS.z);
  const opticsGroup = new THREE.Group();
  opticsGroup.position.set(OPTICS_SHOP_POS.x, opticsY, OPTICS_SHOP_POS.z);

  const clinicFloorMat = res.mat(new THREE.MeshStandardMaterial({ color: '#0c2336', roughness: 0.3, metalness: 0.4 }));
  const addClinicWall = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material = concreteMat) => {
    const m = new THREE.Mesh(res.geo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    opticsGroup.add(m);
  };
  // Floor, ceiling & 4 perimeter walls with open doorway facing the street
  addClinicWall(6.6, 0.1, 6.8, 0.4, 0.05, 0, clinicFloorMat);
  addClinicWall(6.8, 0.24, 7.0, 0.4, 4.18, 0, concreteMat);
  addClinicWall(0.24, 4.2, 6.8, 3.6, 2.1, 0); // East back wall
  addClinicWall(6.6, 4.2, 0.24, 0.4, 2.1, -3.3); // North wall
  addClinicWall(6.6, 4.2, 0.24, 0.4, 2.1, 3.3); // South wall
  // Front West wall split around wide 2.3m glowing sliding doorway
  addClinicWall(0.22, 4.2, 2.25, -2.85, 2.1, -2.25);
  addClinicWall(0.22, 4.2, 2.25, -2.85, 2.1, 2.25);
  addClinicWall(0.22, 1.35, 2.4, -2.85, 3.52, 0);
  addClinicWall(0.26, 0.08, 2.35, -2.85, 2.82, 0, cyanNeonMat);
  // Interior Clinic Props: Glowing Cyan DNA Bio-Vat + Surgical Chair + Diagnostic Console!
  const dnaVat = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.56, 0.56, 2.4, 14)), glassMat);
  dnaVat.position.set(2.2, 1.25, -1.8);
  const dnaCore = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.22, 0.22, 2.1, 10)), cyanNeonMat);
  dnaCore.position.set(2.2, 1.25, -1.8);
  addClinicWall(1.45, 0.55, 0.78, 1.4, 0.35, 0.6, darkSteelMat); // Bio-mod exam chair
  addClinicWall(0.32, 0.95, 0.78, 2.05, 0.85, 0.6, darkSteelMat);
  addClinicWall(0.7, 0.92, 2.2, 2.6, 0.46, 1.8, chromeMat); // Ocular specimen counter
  const clinicLightBar = new THREE.Mesh(res.geo(new THREE.BoxGeometry(3.6, 0.08, 0.22)), cyanNeonMat);
  clinicLightBar.position.set(0.8, 3.92, 0);
  opticsGroup.add(dnaVat, dnaCore, clinicLightBar);

  const opticsAwning = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.8, 0.14, 6.8)), darkSteelMat);
  opticsAwning.position.set(-3.65, 3.35, 0);
  opticsAwning.rotation.z = 0.14;
  opticsGroup.add(opticsAwning);

  let opticsSignMat: THREE.MeshBasicMaterial;
  if (signAtlas) {
    opticsSignMat = signAtlas.createIsolatedMaterial();
    signAtlas.addSignMesh(opticsGroup, {
      width: 512,
      height: 192,
      bg: '#04141f',
      border: '#22d3ee',
      accent: '#5eead4',
      style: 'neon-marquee',
      icon: 'eye',
      lines: [
        { text: '黒目義体  KURO OPTICS', color: '#22d3ee', size: 38, y: 66 },
        { text: 'WALK IN • CYBER-EYES • BIO-MOD', color: '#5eead4', size: 22, y: 134 },
      ],
    }, { worldW: 4.4, worldH: 1.5, x: -3.12, y: 4.05, z: 0, ry: -Math.PI / 2, materialOverride: opticsSignMat });
  } else {
    const opticsSignTex = res.tex(createScaledSign(512, 192, '#04141f', '#22d3ee', [
      { text: '黒目義体  KURO OPTICS', color: '#22d3ee', size: 40, y: 66 },
      { text: 'WALK IN • CYBER-EYES • BIO-MOD', color: '#5eead4', size: 22, y: 132 },
    ]));
    opticsSignMat = res.mat(new THREE.MeshBasicMaterial({ map: opticsSignTex }));
    const opticsSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(4.4, 1.5)), opticsSignMat);
    opticsSign.position.set(-3.12, 4.05, 0);
    opticsSign.rotation.y = -Math.PI / 2;
    opticsGroup.add(opticsSign);
  }

  const holoOptics: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const eyeG = new THREE.Group();
    const sclera = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.24, 14, 10)), res.mat(new THREE.MeshBasicMaterial({ color: '#22d3ee', wireframe: true, transparent: true, opacity: 0.72 })));
    const iris = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.14, 0.035, 8, 18)), i === 1 ? emeraldNeonMat : cyanNeonMat);
    iris.position.z = 0.2;
    eyeG.add(sclera, iris);
    eyeG.position.set(1.9, 2.05, -1.6 + i * 1.6);
    eyeG.rotation.y = -Math.PI / 2;
    opticsGroup.add(eyeG);
    holoOptics.push(eyeG);
  }
  const opticsDrone = new THREE.Group();
  opticsDrone.add(
    new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.22, 12, 10)), darkSteelMat),
    new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.32, 0.03, 6, 18).rotateX(Math.PI / 2)), cyanNeonMat),
    new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.08, 8, 6)), emeraldNeonMat).translateX(-0.2),
  );
  opticsDrone.position.set(OPTICS_SHOP_POS.x - 3.6, opticsY + 2.1, OPTICS_SHOP_POS.z + 1.6);
  root.add(opticsGroup, opticsDrone);
  addRoomWallColliders(solids.boxes, {
    minX: OPTICS_SHOP_POS.x - 2.98,
    maxX: OPTICS_SHOP_POS.x + 3.74,
    minZ: OPTICS_SHOP_POS.z - 3.44,
    maxZ: OPTICS_SHOP_POS.z + 3.44,
    minY: 0,
    maxY: 4.3,
    thickness: 0.26,
    doors: [{ side: 'west', center: OPTICS_SHOP_POS.z, width: 2.3 }],
  });
  solids.cylinders.push({ x: OPTICS_SHOP_POS.x + 2.2, z: OPTICS_SHOP_POS.z - 1.8, radius: 0.62, minY: 0, maxY: 2.6 });

  // =========================================================================
  // 4. SW CORNER — WALKABLE ANALOG GHOST CRT & CASSETTE SHOP
  // =========================================================================
  const analogY = stationHeight(ANALOG_SHOP_POS.x, ANALOG_SHOP_POS.z);
  const analogGroup = new THREE.Group();
  analogGroup.position.set(ANALOG_SHOP_POS.x, analogY, ANALOG_SHOP_POS.z);

  const analogFloorMat = res.mat(new THREE.MeshStandardMaterial({ color: '#1b102c', roughness: 0.68 }));
  const addAnalogWall = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material = concreteMat) => {
    const m = new THREE.Mesh(res.geo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    analogGroup.add(m);
  };
  addAnalogWall(6.4, 0.1, 6.8, -0.3, 0.05, 0, analogFloorMat);
  addAnalogWall(6.6, 0.24, 7.0, -0.3, 4.08, 0, concreteMat);
  addAnalogWall(0.24, 4.1, 6.8, -3.45, 2.05, 0); // West back wall
  addAnalogWall(6.4, 4.1, 0.24, -0.3, 2.05, -3.3); // North wall
  addAnalogWall(6.4, 4.1, 0.24, -0.3, 2.05, 3.3); // South wall
  // Front East wall split around glowing 2.3m open doorway
  addAnalogWall(0.22, 4.1, 2.25, 2.85, 2.05, -2.25);
  addAnalogWall(0.22, 4.1, 2.25, 2.85, 2.05, 2.25);
  addAnalogWall(0.22, 1.3, 2.4, 2.85, 3.45, 0);
  addAnalogWall(0.26, 0.08, 2.35, 2.85, 2.78, 0, pinkNeonMat);
  // Interior Cassette Racks, Synth Desk & Warm Neon Ceiling Bar!
  addAnalogWall(0.55, 2.2, 4.2, -2.95, 1.1, 0, darkSteelMat);
  addAnalogWall(0.6, 0.06, 4.1, -2.9, 2.22, 0, pinkNeonMat);
  addAnalogWall(1.0, 0.85, 2.2, -0.9, 0.42, -2.0, darkSteelMat); // Tape listening counter
  addAnalogWall(3.4, 0.08, 0.22, -0.4, 3.85, 0, pinkNeonMat);

  const analogAwning = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.9, 0.14, 6.8)), darkSteelMat);
  analogAwning.position.set(3.65, 3.25, 0);
  analogAwning.rotation.z = -0.12;
  analogGroup.add(analogAwning);

  let analogSignMat: THREE.MeshBasicMaterial;
  if (signAtlas) {
    analogSignMat = signAtlas.createIsolatedMaterial();
    signAtlas.addSignMesh(analogGroup, {
      width: 512,
      height: 192,
      bg: '#160921',
      border: '#f472b6',
      accent: '#38bdf8',
      style: 'neon-marquee',
      icon: 'cassette',
      lines: [
        { text: '磁気幽霊  ANALOG GHOST', color: '#f472b6', size: 36, y: 66 },
        { text: 'WALK IN • CASSETTES • CRT SHRINE', color: '#38bdf8', size: 22, y: 134 },
      ],
    }, { worldW: 4.4, worldH: 1.5, x: 3.08, y: 3.95, z: 0, ry: Math.PI / 2, materialOverride: analogSignMat });
  } else {
    const analogSignTex = res.tex(createScaledSign(512, 192, '#160921', '#f472b6', [
      { text: '磁気幽霊  ANALOG GHOST', color: '#f472b6', size: 38, y: 66 },
      { text: 'WALK IN • CASSETTES • CRT SHRINE', color: '#38bdf8', size: 22, y: 132 },
    ]));
    analogSignMat = res.mat(new THREE.MeshBasicMaterial({ map: analogSignTex }));
    const analogSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(4.4, 1.5)), analogSignMat);
    analogSign.position.set(3.08, 3.95, 0);
    analogSign.rotation.y = Math.PI / 2;
    analogGroup.add(analogSign);
  }

  const crtTextures = createCrtTextures();
  crtTextures.forEach(t => res.tex(t));
  const crateMat = res.mat(new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.65 }));
  for (const cz of [-1.2, 0, 1.2]) {
    const crate = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.9, 0.42, 0.9)), crateMat);
    crate.position.set(-2.1, 0.21, cz);
    analogGroup.add(crate);
  }
  let mainCrtScreen!: THREE.Mesh;
  const crtSpecs = [
    { z: 0, y: 0.85, w: 1.0, h: 0.8, ch: 1, main: true },
    { z: -1.15, y: 0.8, w: 0.82, h: 0.68, ch: 0, main: false },
    { z: 1.15, y: 0.8, w: 0.84, h: 0.68, ch: 2, main: false },
    { z: -0.5, y: 1.58, w: 0.76, h: 0.62, ch: 3, main: false },
    { z: 0.55, y: 1.54, w: 0.72, h: 0.58, ch: 0, main: false },
  ];
  for (const c of crtSpecs) {
    const tv = new THREE.Group();
    tv.position.set(-2.12, c.y, c.z);
    const body = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.84, c.h, c.w)), darkSteelMat);
    const scr = new THREE.Mesh(
      res.geo(new THREE.PlaneGeometry(c.w * 0.82, c.h * 0.76)),
      res.mat(new THREE.MeshBasicMaterial({ map: crtTextures[c.ch] })),
    );
    scr.position.set(0.425, 0, 0);
    scr.rotation.y = Math.PI / 2;
    tv.add(body, scr);
    if (c.main) mainCrtScreen = scr;
    analogGroup.add(tv);
  }
  root.add(analogGroup);
  addRoomWallColliders(solids.boxes, {
    minX: ANALOG_SHOP_POS.x - 3.58,
    maxX: ANALOG_SHOP_POS.x + 2.98,
    minZ: ANALOG_SHOP_POS.z - 3.44,
    maxZ: ANALOG_SHOP_POS.z + 3.44,
    minY: 0,
    maxY: 4.2,
    thickness: 0.26,
    doors: [{ side: 'east', center: ANALOG_SHOP_POS.z, width: 2.3 }],
  });
  solids.boxes.push({ minX: ANALOG_SHOP_POS.x - 3.3, maxX: ANALOG_SHOP_POS.x - 1.65, minZ: ANALOG_SHOP_POS.z - 1.8, maxZ: ANALOG_SHOP_POS.z + 1.8, minY: 0, maxY: 2.2 });

  // =========================================================================
  // 5. SE CORNER — WALKABLE GEKKO MART 24H CONBINI & VENDING ALCOVE
  // =========================================================================
  const conbiniY = stationHeight(CONBINI_POS.x, CONBINI_POS.z);
  const conbiniGroup = new THREE.Group();
  conbiniGroup.position.set(CONBINI_POS.x, conbiniY, CONBINI_POS.z);

  const conbiniFloorMat = res.mat(new THREE.MeshStandardMaterial({ color: '#1e2636', roughness: 0.42 }));
  const addConbiniWall = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material = concreteMat) => {
    const m = new THREE.Mesh(res.geo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    conbiniGroup.add(m);
  };
  addConbiniWall(6.4, 0.1, 7.0, 0.4, 0.05, 0, conbiniFloorMat);
  addConbiniWall(6.6, 0.24, 7.2, 0.4, 4.18, 0, concreteMat);
  addConbiniWall(0.24, 4.2, 7.0, 3.55, 2.1, 0); // East back wall
  addConbiniWall(6.4, 4.2, 0.24, 0.4, 2.1, -3.4); // North wall
  addConbiniWall(6.4, 4.2, 0.24, 0.4, 2.1, 3.4); // South wall
  // Front West wall split around wide 2.3m automatic glass entrance
  addConbiniWall(0.22, 4.2, 2.35, -2.75, 2.1, -2.3);
  addConbiniWall(0.22, 4.2, 2.35, -2.75, 2.1, 2.3);
  addConbiniWall(0.22, 1.35, 2.4, -2.75, 3.52, 0);
  addConbiniWall(0.26, 0.08, 2.35, -2.75, 2.82, 0, amberNeonMat);
  // Interior Checkout Counter, Ramen Aisle Shelf & Bright Fluorescent Ceiling Strips
  addConbiniWall(0.95, 0.96, 2.4, -0.5, 0.48, -2.1, chromeMat); // Checkout counter
  addConbiniWall(0.55, 1.55, 2.8, 0.3, 0.78, 1.4, darkSteelMat); // Snack & onigiri shelf
  addConbiniWall(3.8, 0.08, 0.28, 0.6, 3.92, -1.2, amberNeonMat);
  addConbiniWall(3.8, 0.08, 0.28, 0.6, 3.92, 1.2, cyanNeonMat);

  const conbiniAwning = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.9, 0.16, 7.2)), darkSteelMat);
  conbiniAwning.position.set(-3.55, 3.25, 0);
  conbiniAwning.rotation.z = 0.1;
  const conbiniStripe = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.1, 0.14, 7.2)), amberNeonMat);
  conbiniStripe.position.set(-4.45, 3.08, 0);
  conbiniGroup.add(conbiniAwning, conbiniStripe);

  let conbiniSignMat: THREE.MeshBasicMaterial;
  if (signAtlas) {
    conbiniSignMat = signAtlas.createIsolatedMaterial();
    signAtlas.addSignMesh(conbiniGroup, {
      width: 512,
      height: 192,
      bg: '#141108',
      border: '#fbbf24',
      accent: '#fde047',
      style: 'neon-marquee',
      icon: 'lantern',
      lines: [
        { text: '月光マート  GEKKO 24H', color: '#fde047', size: 38, y: 66 },
        { text: 'WALK IN • MATCHA • SYNTH-SNACKS', color: '#5eead4', size: 22, y: 134 },
      ],
    }, { worldW: 4.6, worldH: 1.5, x: -2.98, y: 3.92, z: 0, ry: -Math.PI / 2, materialOverride: conbiniSignMat });
  } else {
    const conbiniSignTex = res.tex(createScaledSign(512, 192, '#141108', '#fbbf24', [
      { text: '月光マート  GEKKO 24H', color: '#fde047', size: 40, y: 66 },
      { text: 'WALK IN • MATCHA • SYNTH-SNACKS', color: '#5eead4', size: 22, y: 132 },
    ]));
    conbiniSignMat = res.mat(new THREE.MeshBasicMaterial({ map: conbiniSignTex }));
    const conbiniSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(4.6, 1.5)), conbiniSignMat);
    conbiniSign.position.set(-2.98, 3.92, 0);
    conbiniSign.rotation.y = -Math.PI / 2;
    conbiniGroup.add(conbiniSign);
  }

  const vendingDrinkHolos: THREE.Group[] = [];
  const vSpecs = [
    { title: 'HOT MATCHA', head: '#059669', glow: '#34d399', cans: ['#34d399', '#6ee7b7', '#fde047', '#10b981'], dz: -2.0 },
    { title: 'PEACH FIZZ', head: '#e11d48', glow: '#fb7185', cans: ['#fb7185', '#f472b6', '#fde047', '#fb923c'], dz: 0 },
    { title: 'CHROME SODA', head: '#0284c7', glow: '#38bdf8', cans: ['#38bdf8', '#22d3ee', '#a78bfa', '#f8fafc'], dz: 2.0 },
  ];
  for (const v of vSpecs) {
    const vg = new THREE.Group();
    // Place refrigerated glowing vending coolers along the inside East back wall!
    vg.position.set(2.75, 0, v.dz);
    const body = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.05, 2.35, 1.48)), darkSteelMat);
    body.position.y = 1.18;
    vg.add(body);
    if (signAtlas) {
      signAtlas.addSignMesh(vg, {
        width: 256,
        height: 384,
        bg: '#0f172a',
        border: v.glow,
        accent: v.glow,
        style: 'vending',
        vendingTitle: v.title,
        vendingHeader: v.head,
        vendingCans: v.cans,
      }, { worldW: 1.26, worldH: 1.56, x: -0.535, y: 1.42, z: 0, ry: -Math.PI / 2, emissive: 1.2, flickerAmt: 0.08 });
    } else {
      const screen = new THREE.Mesh(
        res.geo(new THREE.PlaneGeometry(1.26, 1.56)),
        res.mat(new THREE.MeshBasicMaterial({ map: res.tex(createVendingTex(v.title, v.head, v.cans)) })),
      );
      screen.position.set(-0.535, 1.42, 0);
      screen.rotation.y = -Math.PI / 2;
      vg.add(screen);
    }

    const holo = new THREE.Group();
    const hMat = res.mat(new THREE.MeshBasicMaterial({ color: v.glow, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending }));
    holo.add(
      new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.1, 0.1, 0.28, 12)), hMat),
      new THREE.Mesh(res.geo(new THREE.RingGeometry(0.16, 0.22, 16).rotateX(-Math.PI / 2)), hMat).translateY(-0.16),
    );
    holo.position.set(-0.98, 1.0, 0);
    holo.visible = false;
    vg.add(holo);
    vendingDrinkHolos.push(holo);
    conbiniGroup.add(vg);
  }
  root.add(conbiniGroup);
  addRoomWallColliders(solids.boxes, {
    minX: CONBINI_POS.x - 2.88,
    maxX: CONBINI_POS.x + 3.68,
    minZ: CONBINI_POS.z - 3.54,
    maxZ: CONBINI_POS.z + 3.54,
    minY: 0,
    maxY: 4.3,
    thickness: 0.26,
    doors: [{ side: 'west', center: CONBINI_POS.z, width: 2.3 }],
  });
  solids.boxes.push(
    { minX: CONBINI_POS.x + 2.15, maxX: CONBINI_POS.x + 3.4, minZ: CONBINI_POS.z - 2.8, maxZ: CONBINI_POS.z + 2.8, minY: 0, maxY: 2.5 },
    { minX: CONBINI_POS.x - 0.1, maxX: CONBINI_POS.x + 0.7, minZ: CONBINI_POS.z - 0.1, maxZ: CONBINI_POS.z + 2.85, minY: 0, maxY: 1.7 },
  );

  await breathe();

  // =========================================================================
  // 6. BOARDABLE WALK-IN ELECTRO-PUNK TROLLEY WITH INTERIOR SEATS & POLYGON DISSOLVE!
  //    (Doors slide open on North side at NE Bus Stop -> walk inside -> sit & ride -> warp!)
  // =========================================================================
  const trolleyGroup = new THREE.Group();
  trolleyGroup.position.set(34.5, 0, TROLLEY_TRACK_Z);

  const trolleySolid = new THREE.Group();
  const trolleyWire = new THREE.Group();
  const tSolidMats: THREE.Material[] = [];
  const tWireMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#22d3ee',
    wireframe: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));

  // Keep trolley hull opaque PBR (zero alpha-blended PBR overdraw!) and fold solid colors into 4 draw calls!
  const makeTMat = (spec: THREE.MeshStandardMaterialParameters) => {
    const m = res.mat(new THREE.MeshStandardMaterial({ ...spec, envMapIntensity: 1.55 }));
    tSolidMats.push(m);
    return m;
  };
  const tHullMat = makeTMat({ color: '#1b2338', roughness: 0.34, metalness: 0.78 });
  const tFloorMat = makeTMat({ color: '#2b2421', roughness: 0.68, metalness: 0.2 });
  const tSeatMat = makeTMat({ color: '#9f1239', roughness: 0.48, metalness: 0.08 });
  const tGlassMat = makeTMat({ color: '#7dd3fc', roughness: 0.1, transparent: true, opacity: 0.26, side: THREE.DoubleSide });
  const tCyanMat = makeTMat({ color: '#a5f3fc', emissive: '#22d3ee', emissiveIntensity: 2.2 });
  const tPinkMat = makeTMat({ color: '#fbcfe8', emissive: '#f43f5e', emissiveIntensity: 2.1 });
  const tWarmMat = makeTMat({ color: '#fef3c7', emissive: '#fbbf24', emissiveIntensity: 1.9 });
  const tChromeMat = makeTMat({ color: '#cbd5e1', roughness: 0.16, metalness: 0.92 });

  const addTPart = (
    parent: THREE.Object3D,
    wireParent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    const wm = new THREE.Mesh(geo, tWireMat);
    wm.position.set(x, y, z);
    wm.scale.setScalar(1.015);
    wireParent.add(wm);
    return m;
  };

  // Floor chassis (walkable cabin deck at Y = 0.20m), roof, front/back end bulkheads, bogies & pantograph
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(8.8, 0.2, 2.65)), tFloorMat, 0, 0.12, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(8.9, 0.22, 2.7)), tHullMat, 0, 2.98, 0);
  // Bright interior cabin ceiling light strip
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(7.2, 0.06, 0.28)), tWarmMat, 0, 2.84, 0);
  // Neon exterior crimson & cyan trim stripes
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(8.96, 0.1, 2.74)), tPinkMat, 0, 0.42, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(8.96, 0.08, 2.74)), tCyanMat, 0, 2.88, 0);
  // West (front) & East (rear) armored noses with panoramic windshields + glowing driver console
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(0.22, 1.1, 2.65)), tHullMat, -4.35, 0.72, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(0.08, 1.55, 2.35)), tGlassMat, -4.35, 2.02, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(0.62, 0.92, 1.5)), tHullMat, -3.75, 0.68, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(0.18, 0.22, 0.9)), tCyanMat, -3.55, 1.2, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(0.22, 1.1, 2.65)), tHullMat, 4.35, 0.72, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(0.08, 1.55, 2.35)), tGlassMat, 4.35, 2.02, 0);
  // South wall (solid lower hull + panoramic window!)
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(8.6, 1.05, 0.14)), tHullMat, 0, 0.72, 1.26);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(8.2, 1.55, 0.06)), tGlassMat, 0, 2.02, 1.26);
  // North wall (facing NE Bus Stop!) split cleanly around WIDE 2.4m walk-in doorway (x in [-1.2, +1.2])!
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(3.1, 1.05, 0.14)), tHullMat, -2.75, 0.72, -1.26);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(3.1, 1.05, 0.14)), tHullMat, 2.75, 0.72, -1.26);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(2.9, 1.55, 0.06)), tGlassMat, -2.75, 2.02, -1.26);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(2.9, 1.55, 0.06)), tGlassMat, 2.75, 2.02, -1.26);
  // Illuminated Cyan Boarding Threshold Strip right at the open North doorway!
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(2.4, 0.06, 0.24)), tCyanMat, 0, 0.22, -1.26);

  // 6 Padded Crimson Interior Passenger Seats (3 along South window, 3 along North wings!) + Grab Rails
  for (const sx of [-2.4, 0, 2.4]) {
    addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(1.55, 0.44, 0.56)), tSeatMat, sx, 0.44, 0.88);
    addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(1.55, 0.52, 0.14)), tSeatMat, sx, 0.86, 1.12);
  }
  for (const sx of [-2.6, 2.6]) {
    addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(1.85, 0.44, 0.56)), tSeatMat, sx, 0.44, -0.88);
    addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(1.85, 0.52, 0.14)), tSeatMat, sx, 0.86, -1.12);
  }
  // Overhead Chrome Grab-Bars & Hanging Passenger Straps inside the cabin!
  const grabGeo = res.geo(new THREE.CylinderGeometry(0.025, 0.025, 7.6, 8).rotateZ(Math.PI / 2));
  addTPart(trolleySolid, trolleyWire, grabGeo, tChromeMat, 0, 2.52, -0.52);
  addTPart(trolleySolid, trolleyWire, grabGeo, tChromeMat, 0, 2.52, 0.52);
  for (const px of [-2.8, -1.4, 0, 1.4, 2.8]) {
    addTPart(trolleySolid, trolleyWire, res.geo(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 6)), tCyanMat, px, 2.34, 0.52);
  }
  // Rooftop HVAC + Diamond Scissor Pantograph touching catenary wire at Y = 4.3m
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(2.8, 0.42, 1.6)), tHullMat, -1.8, 3.25, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(1.4, 1.15, 0.12)), tChromeMat, 0, 3.68, 0);
  addTPart(trolleySolid, trolleyWire, res.geo(new THREE.BoxGeometry(0.16, 0.08, 1.5)), tCyanMat, 0, 4.26, 0);

  // Real Bi-Parting Sliding Glass Boarding Doors on the North Side (`DoorLeft` & `DoorRight`)!
  const doorLeft = new THREE.Group();
  doorLeft.position.set(-0.6, 1.52, -1.24);
  const dlGlass = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.18, 2.48, 0.08)), tGlassMat);
  const dlTrim = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.08, 2.48, 0.1)), tCyanMat);
  dlTrim.position.x = 0.56;
  doorLeft.add(dlGlass, dlTrim);

  const doorRight = new THREE.Group();
  doorRight.position.set(0.6, 1.52, -1.24);
  const drGlass = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.18, 2.48, 0.08)), tGlassMat);
  const drTrim = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.08, 2.48, 0.1)), tCyanMat);
  drTrim.position.x = -0.56;
  doorRight.add(drGlass, drTrim);

  trolleySolid.add(doorLeft, doorRight);
  mergeStaticMeshesInGroup(trolleySolid, res, {
    skipObjects: new Set<THREE.Object3D>([doorLeft, doorRight]),
    foldSolidColors: true,
  });
  mergeStaticMeshesInGroup(trolleyWire, res);
  trolleyGroup.add(trolleySolid, trolleyWire);

  // Sweeping soft-faded volumetric headlight beams projecting westward (-X) across the wet crosswalk!
  const coneFadeTex = res.tex(createVolumetricConeTex());
  const tBeamMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#fef3c7',
    map: coneFadeTex,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  for (const lz of [-0.76, 0.76]) {
    const cone = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.95, 5.2, 20, 1, true).rotateZ(-Math.PI / 2)), tBeamMat);
    cone.position.set(-7.1, 0.84, lz);
    trolleyGroup.add(cone);
  }

  const sparkMesh = new THREE.Mesh(
    res.geo(new THREE.OctahedronGeometry(0.36, 0)),
    res.mat(new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending })),
  );
  sparkMesh.position.set(0, 4.32, 0);
  trolleyGroup.add(sparkMesh);
  root.add(trolleyGroup);

  const trolley: ElectroTrolleyRig = {
    group: trolleyGroup,
    doorLeft,
    doorRight,
    sparkMesh,
    applyDissolve(f: DissolveFactors) {
      trolleyGroup.visible = f.visible;
      trolleySolid.visible = f.solidOpacity > 0.3;
      tGlassMat.opacity = f.solidOpacity * 0.26;
      trolleyWire.visible = f.wireOpacity > 0.04;
      tWireMat.opacity = f.wireOpacity;
      tBeamMat.opacity = f.solidOpacity * 0.24;
    },
  };

  await breathe();

  // =========================================================================
  // 7. BLENDER HERO: 8 LAYERED NEO-TOKYO MEGABUILDING TOWERS (`neo_tokyo_tower.glb`)
  // =========================================================================
  const towerSpecs: Array<{ x: number; z: number; sy: number; rotY: number; vSign?: [string, string, string] }> = [
    { x: -21.8, z: -15.4, sy: 1.05, rotY: 0, vSign: ['龍麺', '#fb7185', '#fde047'] },
    { x: 21.8, z: -16.8, sy: 1.12, rotY: Math.PI, vSign: ['義体', '#22d3ee', '#34d399'] },
    { x: -21.0, z: 15.2, sy: 0.96, rotY: 0, vSign: ['記憶', '#f472b6', '#22d3ee'] },
    { x: 24.5, z: 22.0, sy: 1.02, rotY: Math.PI, vSign: ['月光', '#fde047', '#f43f5e'] },
    { x: -34.2, z: -14.2, sy: 0.92, rotY: 0 },
    { x: -34.2, z: 14.2, sy: 1.0, rotY: Math.PI },
    { x: 34.2, z: -14.2, sy: 0.98, rotY: Math.PI },
    { x: 34.2, z: 14.2, sy: 0.88, rotY: 0 },
  ];

  const heroTowerTransforms: InstanceTransform[] = [];
  for (const t of towerSpecs.slice(0, perf.towerCount)) {
    heroTowerTransforms.push({ x: t.x, y: 0, z: t.z, ry: t.rotY, sx: 1, sy: t.sy, sz: 1 });

    // Solid 3D building collision box for every megabuilding tower!
    solids.boxes.push({
      minX: t.x - 6.1,
      maxX: t.x + 6.1,
      minZ: t.z - 6.1,
      maxZ: t.z + 6.1,
      minY: 0,
      maxY: 34 * t.sy,
    });

    if (t.vSign) {
      const [kanji, c1, c2] = t.vSign;
      const signX = t.x + (t.x < 0 ? 6.6 : -6.6);
      const signZ = t.z + (t.z < 0 ? 3.5 : -3.5);
      if (signAtlas) {
        const housing = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.24, 6.2, 2.0)), darkSteelMat);
        housing.position.set(signX, 9.8, signZ);
        root.add(housing);
        const kDesign = {
          width: 160,
          height: 448,
          bg: '#090b16',
          border: c1,
          accent: c2,
          style: 'kanban-vertical' as const,
          lines: [
            { text: kanji[0] || '電', color: c1, size: 78, y: 115 },
            { text: kanji[1] || '脳', color: c2, size: 78, y: 235 },
            { text: 'S-09', color: '#ffffff', size: 36, y: 365 },
          ],
        };
        const kRect = signAtlas.registerSign(kDesign);
        signAtlas.addSignQuad(root, kRect, { worldW: 1.96, worldH: 6.1, x: signX + 0.14, y: 9.8, z: signZ, ry: Math.PI / 2, emissive: 1.35, flickerAmt: 0.3 });
        signAtlas.addSignQuad(root, kRect, { worldW: 1.96, worldH: 6.1, x: signX - 0.14, y: 9.8, z: signZ, ry: -Math.PI / 2, emissive: 1.35, flickerAmt: 0.3 });
      } else {
        const vTex = res.tex(createScaledSign(160, 448, '#090b16', c1, [
          { text: kanji[0] || '電', color: c1, size: 78, y: 115 },
          { text: kanji[1] || '脳', color: c2, size: 78, y: 235 },
          { text: 'S-09', color: '#ffffff', size: 36, y: 365 },
        ]));
        const vMesh = new THREE.Mesh(
          res.geo(new THREE.BoxGeometry(0.24, 6.2, 2.0)),
          res.mat(new THREE.MeshBasicMaterial({ map: vTex })),
        );
        vMesh.position.set(signX, 9.8, signZ);
        root.add(vMesh);
      }
    }
  }
  if (gltfCollector) {
    gltfCollector.tower.push(...heroTowerTransforms);
  } else {
    root.add(buildInstancedGltfGroup(assets.tower.scene, heroTowerTransforms, 'hero-neo-tokyo-towers', 1.35));
  }

  // Towering Blade Runner holographic sky-billboards overhanging the corner
  if (signAtlas) {
    const billMat = signAtlas.createIsolatedMaterial({ transparent: true, opacity: 0.82, doubleSide: true });
    signAtlas.addSignMesh(root, {
      width: 512,
      height: 256,
      bg: '#05101f',
      border: '#22d3ee',
      accent: '#f472b6',
      style: 'neon-marquee',
      icon: 'asteroid',
      lines: [
        { text: 'OFF-WORLD COLONIES', color: '#22d3ee', size: 36, y: 78 },
        { text: 'A NEW LIFE AWAITS • SECTOR 09', color: '#f472b6', size: 22, y: 150 },
        { text: 'ALL THOSE MOMENTS...', color: '#94a3b8', size: 18, y: 208 },
      ],
    }, { worldW: 11.5, worldH: 5.4, x: -10.8, y: 13.8, z: -8.5, ry: Math.PI * 0.35, materialOverride: billMat });
  } else {
    const skyBillTexA = res.tex(createScaledSign(512, 256, '#05101f', '#22d3ee', [
      { text: 'OFF-WORLD COLONIES', color: '#22d3ee', size: 38, y: 80 },
      { text: 'A NEW LIFE AWAITS • SECTOR 09', color: '#f472b6', size: 22, y: 152 },
      { text: 'ALL THOSE MOMENTS...', color: '#94a3b8', size: 18, y: 208 },
    ]));
    const holoBillA = new THREE.Mesh(
      res.geo(new THREE.PlaneGeometry(11.5, 5.4)),
      res.mat(new THREE.MeshBasicMaterial({ map: skyBillTexA, transparent: true, opacity: 0.74, side: THREE.DoubleSide })),
    );
    holoBillA.position.set(-10.8, 13.8, -8.5);
    holoBillA.rotation.y = Math.PI * 0.35;
    root.add(holoBillA);
  }

  const skyRibbon = new THREE.Mesh(
    res.geo(new THREE.PlaneGeometry(16, 2.2)),
    res.mat(createHoloRibbonMaterial('#22d3ee', '#f43f5e')),
  );
  skyRibbon.position.set(0, 11.4, -15.5);
  root.add(skyRibbon);

  // 4 Intersection Streetlamps, Soft Rain-Mist Light Cones, Glowing Crosswalk Bollards & Traffic Signals
  const trafficLights: CityBuildResult['trafficLights'] = [];
  const poleGeo = res.geo(new THREE.CylinderGeometry(0.09, 0.13, 6.4, 10));
  const bollardGeo = res.geo(new THREE.CylinderGeometry(0.11, 0.13, 0.88, 10));
  const lampConeGeo = res.geo(new THREE.ConeGeometry(2.3, 5.8, 22, 1, true));
  const lampConeMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#ffd699',
    map: coneFadeTex,
    transparent: true,
    opacity: 0.13,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  // Share 1 red & 1 green traffic light material across all 4 intersection corners (2 mats instead of 8!)
  const sharedRedMat = res.mat(new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 1.6 }));
  const sharedGreenMat = res.mat(new THREE.MeshStandardMaterial({ color: '#10b981', emissive: '#10b981', emissiveIntensity: 0.2 }));
  const sharedLedGeo = res.geo(new THREE.SphereGeometry(0.09, 8, 6));
  for (const [px, pz] of [[-5.0, -6.5], [5.0, -6.5], [-5.0, 6.5], [5.0, 6.5]] as const) {
    const py = stationHeight(px, pz);
    const pole = new THREE.Mesh(poleGeo, darkSteelMat);
    pole.position.set(px, py + 3.2, pz);
    const arm = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.8, 0.12, 0.12)), darkSteelMat);
    arm.position.set(px - Math.sign(px) * 0.9, py + 6.1, pz);
    const lamp = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.55, 0.1, 0.28)), amberNeonMat);
    lamp.position.set(px - Math.sign(px) * 1.65, py + 6.02, pz);
    const mistCone = new THREE.Mesh(lampConeGeo, lampConeMat);
    mistCone.position.set(px - Math.sign(px) * 1.65, py + 3.1, pz);
    root.add(pole, arm, lamp, mistCone);
    solids.cylinders.push({ x: px, z: pz, radius: 0.2, maxY: 6.4 });

    const bol = new THREE.Mesh(bollardGeo, darkSteelMat);
    bol.position.set(px - Math.sign(px) * 0.7, py + 0.44, pz);
    const bolRing = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.12, 0.12, 0.12, 10)), cyanNeonMat);
    bolRing.position.set(px - Math.sign(px) * 0.7, py + 0.74, pz);
    root.add(bol, bolRing);
    solids.cylinders.push({ x: px - Math.sign(px) * 0.7, z: pz, radius: 0.16, minY: 0, maxY: 1.0 });

    const sigBox = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.32, 0.78, 0.32)), darkSteelMat);
    sigBox.position.set(px - Math.sign(px) * 0.35, py + 3.85, pz);
    const redLed = new THREE.Mesh(sharedLedGeo, sharedRedMat);
    redLed.position.set(px - Math.sign(px) * 0.35, py + 4.02, pz + (pz > 0 ? 0.16 : -0.16));
    const greenLed = new THREE.Mesh(sharedLedGeo, sharedGreenMat);
    greenLed.position.set(px - Math.sign(px) * 0.35, py + 3.68, pz + (pz > 0 ? 0.16 : -0.16));
    root.add(sigBox, redLed, greenLed);
  }
  trafficLights.push({ red: sharedRedMat, green: sharedGreenMat });

  for (const cz of [12, 6, -6, -12]) {
    const pts = [new THREE.Vector3(-12, 7.6, cz), new THREE.Vector3(0, 6.9, cz + 0.6), new THREE.Vector3(12, 7.8, cz)];
    root.add(new THREE.Mesh(res.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.022, 4, false)), darkSteelMat));
  }

  const grateGeo = res.geo(new THREE.BoxGeometry(0.85, 0.04, 0.85));
  for (const [gx, gz] of [[-5.6, -7.8], [5.6, 8.2], [-5.6, 8.8], [11.5, -7.2]] as const) {
    const gy = stationHeight(gx, gz);
    const grate = new THREE.Mesh(grateGeo, darkSteelMat);
    grate.position.set(gx, gy + 0.02, gz);
    root.add(grate);
    addSteamEmitter(gx, gy + 0.12, gz, 4);
  }

  // Emit 1 single 100% GPU-animated InstancedMesh for ALL billowing noodle bar + street grate steam plumes!
  if (gpuSteamSeeds.length > 0) {
    const steamQuad = res.geo(new THREE.PlaneGeometry(0.72, 0.72));
    const steamArr = new Float32Array(gpuSteamSeeds.length * 4);
    for (let i = 0; i < gpuSteamSeeds.length; i++) {
      steamArr[i * 4] = gpuSteamSeeds[i][0];
      steamArr[i * 4 + 1] = gpuSteamSeeds[i][1];
      steamArr[i * 4 + 2] = gpuSteamSeeds[i][2];
      steamArr[i * 4 + 3] = gpuSteamSeeds[i][3];
    }
    steamQuad.setAttribute('aSteamData', new THREE.InstancedBufferAttribute(steamArr, 4));
    const gpuSteamMat = res.mat(createGpuSteamMaterial());
    const steamInst = new THREE.InstancedMesh(steamQuad, gpuSteamMat, gpuSteamSeeds.length);
    const idMat = new THREE.Matrix4();
    const rotY = new THREE.Matrix4();
    for (let i = 0; i < gpuSteamSeeds.length; i++) {
      rotY.makeRotationY((i % 6) * (Math.PI / 6));
      steamInst.setMatrixAt(i, idMat.copy(rotY));
    }
    steamInst.instanceMatrix.needsUpdate = true;
    steamInst.frustumCulled = false;
    steamInst.matrixAutoUpdate = false;
    steamInst.updateMatrix();
    root.add(steamInst);
  }

  // 7B. GPU-INSTANCED SCULPTED BLENDER STREET & UNDERHIVE CYBER-KIOSKS (`cyber_street_kiosk.glb`)
  const kioskSpots: ReadonlyArray<{ x: number; y: number; z: number; ry: number }> = [
    { x: 6.1, y: stationHeight(6.1, 9.2), z: 9.2, ry: -Math.PI / 2 },
    { x: 6.2, y: stationHeight(6.2, -11.4), z: -11.4, ry: -Math.PI / 2 },
    { x: -6.3, y: stationHeight(-6.3, 32.8), z: 32.8, ry: Math.PI / 2 },
    { x: -6.3, y: stationHeight(-6.3, -34.2), z: -34.2, ry: Math.PI / 2 },
    { x: -11.4, y: 0.14, z: 27.1, ry: Math.PI },
    { x: 3.55, y: -4.2, z: -9.2, ry: -Math.PI / 2 },
    { x: -3.55, y: -4.2, z: -10.8, ry: Math.PI / 2 },
  ];
  if (gltfCollector) {
    gltfCollector.streetKiosk.push(...kioskSpots);
  } else {
    root.add(buildInstancedGltfGroup(assets.streetKiosk.scene, kioskSpots, 'cyber-street-kiosks', 1.35));
  }
  for (const ks of kioskSpots) {
    solids.boxes.push({
      minX: ks.x - 0.72,
      maxX: ks.x + 0.72,
      minZ: ks.z - 0.72,
      maxZ: ks.z + 0.72,
      minY: ks.y - 0.1,
      maxY: ks.y + 2.4,
    });
  }

  // =========================================================================
  // 8. FOURTEEN HIDDEN BLADE RUNNER, NECROMUNDA & LITTLE PRINCE SECRETS!
  // =========================================================================
  const easterEggVisuals: CityBuildResult['easterEggVisuals'] = [];
  let catMochiTail!: THREE.Mesh;

  const sharedEggHaloGeo = res.geo(new THREE.RingGeometry(0.24, 0.32, 20).rotateX(-Math.PI / 2));
  for (const egg of EASTER_EGGS) {
    const g = new THREE.Group();
    g.position.set(egg.x, egg.y, egg.z);

    const halo = new THREE.Mesh(
      sharedEggHaloGeo,
      res.mat(new THREE.MeshBasicMaterial({
        color: egg.color,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })),
    );
    halo.position.y = 0.04;
    g.add(halo);

    if (egg.id === 'origami-unicorn') {
      const foilMat = res.mat(new THREE.MeshStandardMaterial({ color: '#f1f5f9', emissive: '#94a3b8', emissiveIntensity: 0.5, metalness: 0.92, roughness: 0.18, flatShading: true }));
      const body = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.14, 0.34, 4).rotateZ(Math.PI / 2)), foilMat);
      body.position.y = 0.28;
      const neck = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.08, 0.24, 4)), foilMat);
      neck.position.set(0.12, 0.42, 0);
      neck.rotation.z = -0.35;
      const horn = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.022, 0.16, 4)), cyanNeonMat);
      horn.position.set(0.2, 0.54, 0);
      horn.rotation.z = -0.65;
      g.add(body, neck, horn);
    } else if (egg.id === 'dead-channel-tape') {
      const tape = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.4, 0.24, 0.07)), cyanNeonMat);
      tape.position.y = 0.48;
      g.add(tape);
    } else if (egg.id === 'ocular-scanner') {
      const base = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.36, 0.24, 0.32)), darkSteelMat);
      base.position.y = 0.4;
      const lens = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.1, 0.03, 8, 16)), emeraldNeonMat);
      lens.position.set(-0.18, 0.44, 0);
      lens.rotation.y = Math.PI / 2;
      g.add(base, lens);
    } else if (egg.id === 'trolley-pass-404') {
      const card = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.28, 0.02, 0.18)), pinkNeonMat);
      card.position.y = 0.58;
      g.add(card);
    } else if (egg.id === 'esper-case-2049') {
      const holoFile = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.24, 0)), cyanNeonMat);
      holoFile.position.y = 0.95;
      g.add(holoFile);
    } else if (egg.id === 'pirate-signal-log') {
      const beacon = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.26, 0)), pinkNeonMat);
      beacon.position.y = 0.95;
      g.add(beacon);
    } else if (egg.id === 'cloud-nine-cassette') {
      const tape = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.42, 0.25, 0.08)), amberNeonMat);
      tape.position.y = 0.78;
      g.add(tape);
    } else if (egg.id === 'b612-glass-rose') {
      const petalGem = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.14, 0)), pinkNeonMat);
      petalGem.position.y = 0.56;
      g.add(petalGem);
    } else if (egg.id === 'box-with-sheep') {
      const starPip = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.15, 0)), amberNeonMat);
      starPip.position.y = 0.88;
      g.add(starPip);
    } else if (egg.id === 'golden-scarf-note') {
      const chart = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.32, 0.03, 0.22)), amberNeonMat);
      chart.position.y = 0.62;
      chart.rotation.z = 0.14;
      g.add(chart);
    } else if (egg.id === 'clock-orrery-key') {
      const ring = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.14, 0.025, 8, 16)), amberNeonMat);
      ring.position.y = 0.72;
      const core = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.08, 0)), cyanNeonMat);
      core.position.y = 0.72;
      g.add(ring, core);
    } else if (egg.id === 'underhive-cistern-pearl') {
      const pearl = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.14, 12, 10)), cyanNeonMat);
      pearl.position.y = 0.58;
      g.add(pearl);
    } else if (egg.id === 'sump-smuggler-reel') {
      const reel = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 14).rotateX(Math.PI / 2)), amberNeonMat);
      reel.position.y = 0.64;
      g.add(reel);
    } else {
      const furMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fef3c7', roughness: 0.82 }));
      const patchMat = res.mat(new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.82 }));
      const cBody = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.22, 12, 10)), furMat);
      cBody.scale.set(1.2, 0.68, 1.0);
      cBody.position.y = 0.16;
      const cHead = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.13, 10, 8)), patchMat);
      cHead.position.set(0.2, 0.24, 0.04);
      const earTag = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.035, 6, 5)), amberNeonMat);
      earTag.position.set(0.22, 0.36, 0.09);
      catMochiTail = new THREE.Mesh(res.geo(new THREE.CapsuleGeometry(0.03, 0.26, 4, 6)), patchMat);
      catMochiTail.position.set(-0.24, 0.14, 0.12);
      catMochiTail.rotation.set(0.2, 0.3, Math.PI / 2.2);
      g.add(cBody, cHead, earTag, catMochiTail);
    }

    root.add(g);
    easterEggVisuals.push({ id: egg.id, group: g, halo });
  }

  return {
    solids,
    trolley,
    busSignCanvas,
    busSignTex,
    shopSignMats: {
      noodles: noodleSignMat,
      optics: opticsSignMat,
      analog: analogSignMat,
      conbini: conbiniSignMat,
    },
    steamPuffs,
    holoOptics,
    opticsDrone,
    mainCrtScreen,
    crtTextures,
    vendingDrinkHolos,
    playerNoodleBowl,
    trafficLights,
    easterEggVisuals,
    catMochiTail,
    streetLights,
  };
}
