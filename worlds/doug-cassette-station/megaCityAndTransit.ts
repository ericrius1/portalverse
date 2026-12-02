import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { breathe, seededRandom } from '@portalverse/core/rooms/kit';
import {
  APEX_SPIRE_Y,
  FLOOR_2_Y,
  PENTHOUSE_Y,
  SKY_EXPRESS_Y,
  SKY_STATION_Y,
  SPIRAL_STAIRS,
  SPIRE_FLOORS,
  STAIR_RAMPS,
  SUB_1_Y,
  SUB_2_Y,
  WOVEN_THREAD_PATH,
  type SolidBox,
  type SolidCylinder,
  type SpiralStair,
} from './terrain';
import type { ResourceBag } from './city';
import type { CityPbrMaterialPack } from './pbrMaterials';
import type { IPhonePerformanceProfile } from './iphoneMode';
import { mergeStaticMeshesInGroup, type GltfInstanceCollector } from './perfBatch';
import type { SignAtlasHandle } from './signAtlas';
import { createSkyTrafficStreamMaterial } from './shaders';

export type HoverVehicleClass =
  | 'police-spinner'
  | 'hover-cab'
  | 'cargo-barge'
  | 'hyper-coupe'
  | 'sky-limo'
  | 'ramen-van';

export type SubwayLineId = 'U-01' | 'M-02' | 'S-03' | 'H-04';

export interface SubwayLineState {
  id: SubwayLineId;
  name: string;
  elevationY: number;
  mode: 'linear-z' | 'linear-x' | 'orbit';
  carCount: number;
  carSpacing: number;
  /** Current lead-car coordinate (meters along axis, or radians for orbit) */
  pos: number;
  speed: number;
  maxSpeed: number;
  minCoord: number;
  maxCoord: number;
  /** Fixed perpendicular coordinate (X for linear-z, Z for linear-x, radius for orbit) */
  laneCoord: number;
  stopCoord: number | null;
  dwellRemaining: number;
  arrivedEvent: boolean;
  hullColor: string;
  accentColor: string;
}

/** Creates the 4-level Sector 9 Subway & Maglev Network (Underground + 3 Elevated Sky Tiers). */
export function createSubwayNetwork(): SubwayLineState[] {
  return [
    {
      id: 'U-01',
      name: 'Line U-01 Underground Maglev',
      elevationY: SUB_1_Y + 0.55,
      mode: 'linear-z',
      carCount: 4,
      carSpacing: 7.4,
      pos: 58,
      speed: -18,
      maxSpeed: 22,
      minCoord: -86,
      maxCoord: 86,
      laneCoord: 5.5,
      stopCoord: -12.0,
      dwellRemaining: 0,
      arrivedEvent: false,
      hullColor: '#cbd5e1',
      accentColor: '#22d3ee',
    },
    {
      id: 'M-02',
      name: 'Line M-02 Canopy Monorail Viaduct',
      elevationY: 18.5,
      mode: 'linear-x',
      carCount: 5,
      carSpacing: 7.8,
      pos: -120,
      speed: 24,
      maxSpeed: 26,
      minCoord: -155,
      maxCoord: 155,
      laneCoord: 2.2,
      stopCoord: 11.4,
      dwellRemaining: 0,
      arrivedEvent: false,
      hullColor: '#be123c',
      accentColor: '#fde047',
    },
    {
      id: 'S-03',
      name: 'Line S-03 Shinkansen Sky-Express Loop',
      elevationY: 56.0,
      mode: 'orbit',
      carCount: 6,
      carSpacing: 0.145, // radians along R = 56m
      pos: 0.4,
      speed: 0.28,
      maxSpeed: 0.30,
      minCoord: 0,
      maxCoord: Math.PI * 2,
      laneCoord: 56.0,
      stopCoord: null,
      dwellRemaining: 0,
      arrivedEvent: false,
      hullColor: '#1d4ed8',
      accentColor: '#f59e0b',
    },
    {
      id: 'H-04',
      name: 'Line H-04 Stratosphere Hyper-Maglev',
      elevationY: 128.0,
      mode: 'linear-x',
      carCount: 5,
      carSpacing: 8.6,
      pos: 140,
      speed: -48,
      maxSpeed: 52,
      minCoord: -175,
      maxCoord: 175,
      laneCoord: -38.0,
      stopCoord: null,
      dwellRemaining: 0,
      arrivedEvent: false,
      hullColor: '#f8fafc',
      accentColor: '#ec4899',
    },
  ];
}

/** Deterministic simulation step for one subway/maglev line (unit-testable in Node/Vitest!). */
export function stepSubwayLine(line: SubwayLineState, dt: number): void {
  line.arrivedEvent = false;
  if (line.mode === 'orbit') {
    line.pos = (line.pos + line.speed * dt) % (Math.PI * 2);
    if (line.pos < 0) line.pos += Math.PI * 2;
    return;
  }

  const dir = line.speed >= 0 ? 1 : -1;
  if (line.dwellRemaining > 0) {
    line.dwellRemaining = Math.max(0, line.dwellRemaining - dt);
    if (line.dwellRemaining === 0) {
      // Gently kick off from station
      line.pos += dir * 0.45;
    }
    return;
  }

  let targetSpeed = line.maxSpeed;
  if (line.stopCoord !== null) {
    const distToStop = (line.stopCoord - line.pos) * dir;
    if (distToStop > 0 && distToStop < 22) {
      targetSpeed = Math.max(2.2, line.maxSpeed * (distToStop / 22));
    }
    if (distToStop >= -0.6 && distToStop <= 0.6) {
      line.pos = line.stopCoord;
      line.dwellRemaining = 5.5;
      line.arrivedEvent = true;
      return;
    }
  }

  const curAbs = Math.abs(line.speed);
  const nextAbs = curAbs + (targetSpeed - curAbs) * Math.min(1, dt * 3.5);
  line.speed = nextAbs * dir;
  line.pos += line.speed * dt;

  if (dir > 0 && line.pos > line.maxCoord) {
    line.pos = line.minCoord;
  } else if (dir < 0 && line.pos < line.minCoord) {
    line.pos = line.maxCoord;
  }
}

export interface MegaCityAndTransitHandle {
  subwayLines: SubwayLineState[];
  hoverVehicleCount: number;
  hoverClassCount: number;
  update: (dt: number, elapsed: number, playerY: number) => { subwayArrived: SubwayLineState | null };
}

/** Helper: merge multiple BoxGeometries with baked vertex colors into 1 non-indexed BufferGeometry. */
function buildColoredPartGeo(
  parts: Array<{ w: number; h: number; d: number; x: number; y: number; z: number; color: string; rx?: number; ry?: number; rz?: number }>,
): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  const c = new THREE.Color();
  for (const p of parts) {
    const raw = new THREE.BoxGeometry(p.w, p.h, p.d);
    if (p.rx) raw.rotateX(p.rx);
    if (p.ry) raw.rotateY(p.ry);
    if (p.rz) raw.rotateZ(p.rz);
    raw.translate(p.x, p.y, p.z);
    const g = raw.toNonIndexed();
    raw.dispose();
    c.set(p.color);
    const count = g.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (g.attributes.uv) g.deleteAttribute('uv');
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false) ?? geos[0];
  for (const g of geos) if (g !== merged) g.dispose();
  return merged;
}

/** Builds sculpted chassis + emissive light geometry pairs for all 6 distinct hover-vehicle classes. */
function createHoverClassGeometries(res: ResourceBag): Record<HoverVehicleClass, { hull: THREE.BufferGeometry; glow: THREE.BufferGeometry }> {
  return {
    'police-spinner': {
      hull: res.geo(buildColoredPartGeo([
        { w: 1.9, h: 0.52, d: 4.3, x: 0, y: 0, z: 0, color: '#111827' },
        { w: 1.55, h: 0.42, d: 2.1, x: 0, y: 0.38, z: -0.15, color: '#1e293b' },
        { w: 2.35, h: 0.24, d: 1.4, x: 0, y: -0.08, z: 1.15, color: '#334155' },
        { w: 2.4, h: 0.22, d: 1.1, x: 0, y: 0.08, z: -1.45, color: '#475569' },
      ])),
      glow: res.geo(buildColoredPartGeo([
        { w: 0.55, h: 0.14, d: 0.26, x: -0.35, y: 0.65, z: -0.1, color: '#ef4444' },
        { w: 0.55, h: 0.14, d: 0.26, x: 0.35, y: 0.65, z: -0.1, color: '#38bdf8' },
        { w: 1.4, h: 0.12, d: 0.14, x: 0, y: 0.0, z: 2.18, color: '#e0f2fe' },
        { w: 1.5, h: 0.14, d: 0.14, x: 0, y: 0.04, z: -2.18, color: '#f43f5e' },
      ])),
    },
    'hover-cab': {
      hull: res.geo(buildColoredPartGeo([
        { w: 1.85, h: 0.56, d: 4.1, x: 0, y: 0, z: 0, color: '#eab308' },
        { w: 1.55, h: 0.46, d: 1.95, x: 0, y: 0.44, z: -0.1, color: '#ca8a04' },
        { w: 1.96, h: 0.18, d: 3.9, x: 0, y: -0.18, z: 0, color: '#1f2937' },
      ])),
      glow: res.geo(buildColoredPartGeo([
        { w: 0.72, h: 0.18, d: 0.32, x: 0, y: 0.74, z: 0.05, color: '#fef08a' },
        { w: 1.4, h: 0.12, d: 0.12, x: 0, y: 0.02, z: 2.08, color: '#fffbeb' },
        { w: 1.4, h: 0.14, d: 0.12, x: 0, y: 0.04, z: -2.08, color: '#ef4444' },
      ])),
    },
    'cargo-barge': {
      hull: res.geo(buildColoredPartGeo([
        { w: 1.4, h: 1.15, d: 8.4, x: -1.35, y: 0, z: 0, color: '#334155' },
        { w: 1.4, h: 1.15, d: 8.4, x: 1.35, y: 0, z: 0, color: '#334155' },
        { w: 2.9, h: 0.75, d: 5.8, x: 0, y: 0.25, z: -0.3, color: '#7c2d12' },
        { w: 2.4, h: 0.65, d: 1.8, x: 0, y: 0.85, z: 2.4, color: '#1e293b' },
      ])),
      glow: res.geo(buildColoredPartGeo([
        { w: 2.1, h: 0.22, d: 0.2, x: 0, y: 0.9, z: 3.35, color: '#fde047' },
        { w: 3.6, h: 0.18, d: 0.2, x: 0, y: -0.25, z: -4.25, color: '#f97316' },
        { w: 0.24, h: 0.24, d: 6.4, x: -2.08, y: 0.2, z: 0, color: '#fb923c' },
        { w: 0.24, h: 0.24, d: 6.4, x: 2.08, y: 0.2, z: 0, color: '#fb923c' },
      ])),
    },
    'hyper-coupe': {
      hull: res.geo(buildColoredPartGeo([
        { w: 2.05, h: 0.38, d: 4.5, x: 0, y: 0, z: 0, color: '#312e81' },
        { w: 1.35, h: 0.34, d: 1.85, x: 0, y: 0.30, z: -0.2, color: '#1e1b4b' },
        { w: 2.25, h: 0.12, d: 0.55, x: 0, y: 0.42, z: -1.95, color: '#4c1d95' },
      ])),
      glow: res.geo(buildColoredPartGeo([
        { w: 1.95, h: 0.1, d: 3.6, x: 0, y: -0.20, z: 0, color: '#e879f9' },
        { w: 1.75, h: 0.12, d: 0.14, x: 0, y: 0.02, z: 2.28, color: '#22d3ee' },
        { w: 1.85, h: 0.12, d: 0.14, x: 0, y: 0.08, z: -2.28, color: '#f43f5e' },
      ])),
    },
    'sky-limo': {
      hull: res.geo(buildColoredPartGeo([
        { w: 2.15, h: 0.68, d: 6.8, x: 0, y: 0, z: 0, color: '#0f172a' },
        { w: 1.8, h: 0.46, d: 4.4, x: 0, y: 0.52, z: -0.35, color: '#334155' },
        { w: 2.28, h: 0.16, d: 6.4, x: 0, y: -0.26, z: 0, color: '#94a3b8' },
      ])),
      glow: res.geo(buildColoredPartGeo([
        { w: 1.9, h: 0.14, d: 0.16, x: 0, y: 0.08, z: 3.44, color: '#f8fafc' },
        { w: 1.9, h: 0.14, d: 0.16, x: 0, y: 0.10, z: -3.44, color: '#fb7185' },
        { w: 2.24, h: 0.10, d: 5.4, x: 0, y: -0.14, z: 0, color: '#38bdf8' },
      ])),
    },
    'ramen-van': {
      hull: res.geo(buildColoredPartGeo([
        { w: 2.0, h: 1.38, d: 3.9, x: 0, y: 0.35, z: 0, color: '#e2e8f0' },
        { w: 2.08, h: 0.42, d: 4.0, x: 0, y: -0.22, z: 0, color: '#991b1b' },
      ])),
      glow: res.geo(buildColoredPartGeo([
        { w: 1.4, h: 0.34, d: 0.24, x: 0, y: 1.18, z: 1.0, color: '#fb923c' },
        { w: 1.5, h: 0.16, d: 0.14, x: 0, y: -0.06, z: 2.02, color: '#fef3c7' },
        { w: 1.5, h: 0.16, d: 0.14, x: 0, y: -0.06, z: -2.02, color: '#ef4444' },
      ])),
    },
  };
}

/**
 * Builds the 3× Wider & 5× Higher Megacity Expansion, 4-Level Subway & Maglev Network,
 * 6-Class Multi-Level Hover-Car Skyways, 3 Monumental Walkable Spiral Staircases,
 * High-Altitude Sky-Decks, Dwarf-Fortress Architectural Stair Upgrades, and Golden Woven Thread!
 */
export async function buildMegaCityAndTransit(
  root: THREE.Group,
  res: ResourceBag,
  solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] },
  perf: IPhonePerformanceProfile,
  pbr?: CityPbrMaterialPack,
  signAtlas?: SignAtlasHandle,
  gltfCollector?: GltfInstanceCollector,
): Promise<MegaCityAndTransitHandle> {
  const rand = seededRandom(204977);
  const megaGroup = new THREE.Group();
  megaGroup.name = 'sector-9-megacity-and-transit';
  root.add(megaGroup);

  const concreteMat = pbr ? pbr.concrete : res.mat(new THREE.MeshStandardMaterial({ color: '#1b2434', roughness: 0.78 }));
  const steelMat = pbr ? pbr.steel : res.mat(new THREE.MeshStandardMaterial({ color: '#273449', roughness: 0.36, metalness: 0.82 }));
  const basaltMat = res.mat(new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.82, metalness: 0.22 }));
  const bronzeMat = res.mat(new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.32, metalness: 0.86 }));
  const obsidianMat = res.mat(new THREE.MeshStandardMaterial({ color: '#0c101c', roughness: 0.22, metalness: 0.78 }));
  const glassDeckMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.24,
    roughness: 0.12,
    metalness: 0.4,
    side: THREE.DoubleSide,
  }));
  const goldGlowMat = res.mat(new THREE.MeshBasicMaterial({ color: '#facc15' }));
  const cyanGlowMat = res.mat(new THREE.MeshBasicMaterial({ color: '#22d3ee' }));
  const magentaGlowMat = res.mat(new THREE.MeshBasicMaterial({ color: '#f43f5e' }));
  const amberGlowMat = res.mat(new THREE.MeshBasicMaterial({ color: '#fb923c' }));
  const emeraldGlowMat = res.mat(new THREE.MeshBasicMaterial({ color: '#34d399' }));

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  // =========================================================================
  // 1. 3× WIDER & 5× HIGHER MEGACITY SKYLINE (±165 m wide, Y = 0..225 m tall!)
  //    ~7 InstancedMesh draw calls + gltfCollector outer clusters (0 extra draws!)
  // =========================================================================
  const pyramidCount = perf.isIPhone ? 10 : 20;
  const spireCount = perf.isIPhone ? 18 : 42;

  // Stepped Tyrell-style brutalist megapyramids (outer ring R = 78..162 m, H = 95..215 m!)
  const pyraBaseGeo = res.geo(new THREE.CylinderGeometry(0.42, 1.0, 1.0, 4));
  pyraBaseGeo.rotateY(Math.PI * 0.25);
  pyraBaseGeo.translate(0, 0.5, 0);
  const pyraMat = res.mat(new THREE.MeshStandardMaterial({ color: '#141a26', roughness: 0.7, metalness: 0.38 }));
  const pyraMesh = new THREE.InstancedMesh(pyraBaseGeo, pyraMat, pyramidCount);
  const pyraSlitGeo = res.geo(new THREE.BoxGeometry(1.06, 0.018, 1.06));
  const pyraSlitMat = res.mat(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const pyraSlitMesh = new THREE.InstancedMesh(pyraSlitGeo, pyraSlitMat, pyramidCount * 4);

  const spireGeo = res.geo(new THREE.BoxGeometry(1, 1, 1));
  spireGeo.translate(0, 0.5, 0);
  const spireMat = res.mat(new THREE.MeshStandardMaterial({ color: '#161f30', roughness: 0.52, metalness: 0.55 }));
  const spireMesh = new THREE.InstancedMesh(spireGeo, spireMat, spireCount);
  const spineGeo = res.geo(new THREE.BoxGeometry(0.45, 1.0, 0.45));
  spineGeo.translate(0, 0.5, 0);
  const spineMesh = new THREE.InstancedMesh(spineGeo, pyraSlitMat, spireCount);
  const beaconGeo = res.geo(new THREE.SphereGeometry(0.85, 6, 5));
  const beaconMat = res.mat(new THREE.MeshBasicMaterial({ color: '#fb7185' }));
  const beaconMesh = new THREE.InstancedMesh(beaconGeo, beaconMat, spireCount);
  const beaconPositions: Array<{ x: number; y: number; z: number; phase: number }> = [];

  const slitPalette = ['#f59e0b', '#22d3ee', '#fb7185', '#fde047', '#38bdf8', '#a855f7'];
  let slitIdx = 0;

  for (let i = 0; i < pyramidCount; i++) {
    const a = (i / pyramidCount) * Math.PI * 2 + 0.14;
    const r = 88 + (i % 3) * 26 + rand() * 14;
    const px = Math.cos(a) * r;
    const pz = Math.sin(a) * r;
    const w = 18 + rand() * 16;
    const h = 105 + rand() * 115; // 105..220 m tall!
    dummy.position.set(px, -8, pz);
    dummy.rotation.set(0, (i % 4) * (Math.PI * 0.5), 0);
    dummy.scale.set(w, h, w);
    dummy.updateMatrix();
    pyraMesh.setMatrixAt(i, dummy.matrix);
    colorTmp.set(i % 2 === 0 ? '#182030' : '#1b1c26');
    pyraMesh.setColorAt(i, colorTmp);

    const accent = slitPalette[i % slitPalette.length];
    colorTmp.set(accent);
    for (let t = 0; t < 4; t++) {
      const frac = 0.25 + t * 0.21;
      const tierW = w * (1.0 - frac * 0.55) * 1.42;
      dummy.position.set(px, -8 + h * frac, pz);
      dummy.rotation.set(0, (i % 4) * (Math.PI * 0.5), 0);
      dummy.scale.set(tierW, h, tierW);
      dummy.updateMatrix();
      pyraSlitMesh.setMatrixAt(slitIdx, dummy.matrix);
      pyraSlitMesh.setColorAt(slitIdx, colorTmp);
      slitIdx++;
    }
  }
  pyraMesh.instanceMatrix.needsUpdate = true;
  if (pyraMesh.instanceColor) pyraMesh.instanceColor.needsUpdate = true;
  pyraSlitMesh.instanceMatrix.needsUpdate = true;
  if (pyraSlitMesh.instanceColor) pyraSlitMesh.instanceColor.needsUpdate = true;
  megaGroup.add(pyraMesh, pyraSlitMesh);

  for (let i = 0; i < spireCount; i++) {
    const a = (i / spireCount) * Math.PI * 2 + rand() * 0.12;
    const r = 56 + (i % 5) * 24 + rand() * 12;
    const sx = Math.cos(a) * r;
    const sz = Math.sin(a) * r;
    // Keep portal sightline corridor clear near Z=±40..60
    const clearX = Math.abs(sx) < 11 && Math.abs(sz) < 62 ? sx + (sx >= 0 ? 15 : -15) : sx;
    const w = 7 + rand() * 9;
    const d = 7 + rand() * 9;
    const h = 80 + rand() * 145; // 80..225 m skyscrapers!
    dummy.position.set(clearX, -8, sz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    spireMesh.setMatrixAt(i, dummy.matrix);
    colorTmp.set(i % 3 === 0 ? '#111827' : i % 3 === 1 ? '#1e293b' : '#172554');
    spireMesh.setColorAt(i, colorTmp);

    // Vertical neon light-spine on canyon-facing corner
    const faceX = clearX - Math.sign(clearX || 1) * (w * 0.52);
    const faceZ = sz - Math.sign(sz || 1) * (d * 0.52);
    dummy.position.set(faceX, 12, faceZ);
    dummy.scale.set(1, h - 22, 1);
    dummy.updateMatrix();
    spineMesh.setMatrixAt(i, dummy.matrix);
    colorTmp.set(slitPalette[(i + 2) % slitPalette.length]);
    spineMesh.setColorAt(i, colorTmp);

    const topY = h - 7;
    beaconPositions.push({ x: clearX, y: topY, z: sz, phase: i * 0.77 });
    dummy.position.set(clearX, topY, sz);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    beaconMesh.setMatrixAt(i, dummy.matrix);

    // Also scatter sculpted Blender megatowers into the shared gltfCollector across the 3x wider mid-ring (ZERO extra draw calls!)
    if (gltfCollector && i < (perf.isIPhone ? 12 : 24)) {
      const midR = 54 + (i % 3) * 18;
      const mx = Math.cos(a + 0.25) * midR;
      const mz = Math.sin(a + 0.25) * midR;
      if (Math.abs(mx) > 12 || Math.abs(mz) > 48) {
        if (i % 2 === 0) {
          gltfCollector.tower.push({ x: mx, y: -4, z: mz, ry: (i % 4) * Math.PI * 0.5, sx: 1.5, sy: 2.2 + (i % 3) * 0.7, sz: 1.5 });
        } else {
          gltfCollector.hiveTenement.push({ x: mx, y: -4, z: mz, ry: (i % 4) * Math.PI * 0.5, sx: 1.45, sy: 1.9 + (i % 3) * 0.6, sz: 1.45 });
        }
      }
    }
  }
  spireMesh.instanceMatrix.needsUpdate = true;
  if (spireMesh.instanceColor) spireMesh.instanceColor.needsUpdate = true;
  spineMesh.instanceMatrix.needsUpdate = true;
  if (spineMesh.instanceColor) spineMesh.instanceColor.needsUpdate = true;
  beaconMesh.instanceMatrix.needsUpdate = true;
  megaGroup.add(spireMesh, spineMesh, beaconMesh);

  // Giant high-altitude holographic billboards registered into the shared SignAtlas (0 extra draw calls!)
  if (signAtlas) {
    const megaBillboards = [
      { x: 0, y: 74, z: -64, ry: 0, w: 30, h: 12, title: 'TYRELL ARCOLOGY 09', sub: 'OFF-WORLD TRANSIT • 220M', accent: '#f59e0b', style: 'neon-marquee' as const },
      { x: 64, y: 92, z: 0, ry: -Math.PI * 0.5, w: 28, h: 11, title: 'LINE S-03 SKY-EXPRESS', sub: 'SHINKANSEN LOOP • 58M DECK', accent: '#22d3ee', style: 'wayfinder' as const },
      { x: -64, y: 118, z: -12, ry: Math.PI * 0.5, w: 32, h: 12, title: 'SECTOR 9 CHRONICLE', sub: 'STRATOSPHERE APEX • 185M', accent: '#f43f5e', style: 'art-poster' as const },
      { x: 10, y: 148, z: 68, ry: Math.PI, w: 34, h: 13, title: 'CLOUD NINE • B-612', sub: '500 MILLION LAUGHING BELLS', accent: '#fde047', style: 'cloud-nine' as const },
    ];
    for (const bb of megaBillboards) {
      const rect = signAtlas.registerSign({
        width: 256,
        height: 96,
        bg: '#070b18',
        border: bb.accent,
        style: bb.style,
        lines: [
          { text: bb.title, color: '#ffffff', size: 22, y: 36 },
          { text: bb.sub, color: bb.accent, size: 15, y: 68 },
        ],
      });
      signAtlas.addSignQuad(megaGroup, rect, { worldW: bb.w, worldH: bb.h, x: bb.x, y: bb.y, z: bb.z, ry: bb.ry });
    }
  }

  // Sweeping volumetric orbital sky-searchlights (1 InstancedMesh!)
  const beamCount = perf.isIPhone ? 4 : 8;
  const beamGeo = res.geo(new THREE.ConeGeometry(4.2, 165, 10, 1, true));
  beamGeo.translate(0, 82.5, 0);
  const beamMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const searchlightMesh = new THREE.InstancedMesh(beamGeo, beamMat, beamCount);
  const searchlightOrigins = Array.from({ length: beamCount }, (_, i) => {
    const a = (i / beamCount) * Math.PI * 2 + 0.35;
    const r = 68 + (i % 2) * 32;
    return { x: Math.cos(a) * r, y: 36 + (i % 3) * 18, z: Math.sin(a) * r, phase: i * 1.1 };
  });
  megaGroup.add(searchlightMesh);

  await breathe();

  // =========================================================================
  // 2. THREE MONUMENTAL WALKABLE SPIRAL STAIRCASES + WIDENED ARCHITECTURAL STAIRS
  //    (Dwarf-Fortress Basalt Well-Spiral, Cyber-Helix, Obsidian Citadel Spiral!)
  // =========================================================================
  const staticArchGroup = new THREE.Group();
  staticArchGroup.name = 'megacity-spiral-and-skydecks';
  megaGroup.add(staticArchGroup);

  const addStaticBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(res.geo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    staticArchGroup.add(m);
  };

  // Pre-count total spiral treads across all 3 monumental spiral staircases so we render ALL treads in 1 InstancedMesh!
  const spiralSpecs = SPIRAL_STAIRS.map((sp: SpiralStair) => {
    const stepsPerTurn = perf.isIPhone ? 16 : 22;
    const totalSteps = Math.max(24, Math.round(Math.abs(sp.turns) * stepsPerTurn));
    return { sp, totalSteps };
  });
  const totalSpiralTreads = spiralSpecs.reduce((acc, s) => acc + s.totalSteps, 0);

  const treadGeo = res.geo(new THREE.BoxGeometry(1, 0.22, 1));
  const treadMat = res.mat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.52, metalness: 0.55 }));
  const treadInst = new THREE.InstancedMesh(treadGeo, treadMat, totalSpiralTreads);

  const railPostGeo = res.geo(new THREE.BoxGeometry(0.14, 1.15, 0.14));
  const railPostInst = new THREE.InstancedMesh(railPostGeo, bronzeMat, totalSpiralTreads);

  const stepGlowGeo = res.geo(new THREE.BoxGeometry(1, 0.06, 0.12));
  const stepGlowInst = new THREE.InstancedMesh(stepGlowGeo, pyraSlitMat, totalSpiralTreads);

  let treadCursor = 0;
  for (const { sp, totalSteps } of spiralSpecs) {
    const heightSpan = sp.endY - sp.startY;
    const midY = (sp.startY + sp.endY) * 0.5;
    const radialWidth = sp.outerR - sp.innerR;
    const midR = (sp.innerR + sp.outerR) * 0.5;

    // Central architectural core pillar (carved basalt + magma conduit, brass cyber-core, or obsidian spire!)
    const coreMat = sp.style === 'dwarf-basalt' ? basaltMat : sp.style === 'cyber-helix' ? steelMat : obsidianMat;
    const coreGlowMat = sp.style === 'dwarf-basalt' ? amberGlowMat : sp.style === 'cyber-helix' ? cyanGlowMat : goldGlowMat;
    const coreMesh = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(sp.innerR * 0.92, sp.innerR * 0.98, heightSpan + 3.2, 12)),
      coreMat,
    );
    coreMesh.position.set(sp.cx, midY + 0.6, sp.cz);
    staticArchGroup.add(coreMesh);

    // Glowing vertical conduit strips flanking the central column
    const conduit = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(sp.innerR * 1.02, sp.innerR * 1.02, heightSpan + 2.4, 8, 1, true)),
      coreGlowMat,
    );
    conduit.position.set(sp.cx, midY + 0.4, sp.cz);
    // Keep it sleek as thin vertical ribs via wireframe-like narrow box ribs instead of covering the stone
    conduit.scale.set(0.22, 1, 0.22);
    conduit.position.set(sp.cx + sp.innerR * 0.92, midY + 0.4, sp.cz);
    staticArchGroup.add(conduit);

    // Solid central pillar collision so player glides smoothly around the inner spiral core!
    solids.cylinders.push({
      x: sp.cx,
      z: sp.cz,
      radius: sp.innerR * 0.95,
      minY: sp.startY - 0.5,
      maxY: sp.endY + 2.5,
    });

    const treadColor = sp.style === 'dwarf-basalt' ? '#44403c' : sp.style === 'cyber-helix' ? '#1e293b' : '#18181b';
    const glowColor = sp.style === 'dwarf-basalt' ? '#fb923c' : sp.style === 'cyber-helix' ? '#22d3ee' : '#facc15';
    const treadDepth = Math.max(0.75, (2 * Math.PI * sp.outerR) / (totalSteps / Math.abs(sp.turns)) * 1.38);

    for (let i = 0; i < totalSteps; i++) {
      const frac = i / (totalSteps - 1);
      const angle = sp.startAngle + sp.turns * Math.PI * 2 * frac;
      const y = sp.startY + heightSpan * frac;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);

      // Wide overlapping wedge-like box tread
      dummy.position.set(sp.cx + ca * midR, y - 0.11, sp.cz + sa * midR);
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.set(radialWidth + 0.22, 1, treadDepth);
      dummy.updateMatrix();
      treadInst.setMatrixAt(treadCursor, dummy.matrix);
      colorTmp.set(treadColor);
      treadInst.setColorAt(treadCursor, colorTmp);

      // Glowing outer step-edge strip (makes climbing & descending crystal-clear in rain & fog!)
      dummy.position.set(sp.cx + ca * (sp.outerR - 0.12), y + 0.02, sp.cz + sa * (sp.outerR - 0.12));
      dummy.rotation.set(0, -angle + Math.PI * 0.5, 0);
      dummy.scale.set(treadDepth * 0.92, 1, 1);
      dummy.updateMatrix();
      stepGlowInst.setMatrixAt(treadCursor, dummy.matrix);
      colorTmp.set(glowColor);
      stepGlowInst.setColorAt(treadCursor, colorTmp);

      // Outer bronze/iron balustrade post
      dummy.position.set(sp.cx + ca * (sp.outerR + 0.04), y + 0.55, sp.cz + sa * (sp.outerR + 0.04));
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      railPostInst.setMatrixAt(treadCursor, dummy.matrix);

      treadCursor++;
    }
  }
  treadInst.instanceMatrix.needsUpdate = true;
  if (treadInst.instanceColor) treadInst.instanceColor.needsUpdate = true;
  stepGlowInst.instanceMatrix.needsUpdate = true;
  if (stepGlowInst.instanceColor) stepGlowInst.instanceColor.needsUpdate = true;
  railPostInst.instanceMatrix.needsUpdate = true;
  megaGroup.add(treadInst, stepGlowInst, railPostInst);

  // Widened architectural safety aprons & illuminated handrails along all linear STAIR_RAMPS
  // (visually matches the widened physics ramps so players see wide, sturdy stairs everywhere!)
  const rampApronGeo = res.geo(new THREE.BoxGeometry(1, 0.16, 1));
  const rampApronInst = new THREE.InstancedMesh(rampApronGeo, concreteMat, STAIR_RAMPS.length);
  const rampEdgeInst = new THREE.InstancedMesh(stepGlowGeo, pyraSlitMat, STAIR_RAMPS.length * 2);
  let edgeIdx = 0;
  for (let i = 0; i < STAIR_RAMPS.length; i++) {
    const s = STAIR_RAMPS[i];
    const cx = (s.minX + s.maxX) * 0.5;
    const cz = (s.minZ + s.maxZ) * 0.5;
    const cy = (s.startY + s.endY) * 0.5 - 0.14;
    const spanX = s.maxX - s.minX;
    const spanZ = s.maxZ - s.minZ;
    const run = Math.abs(s.endCoord - s.startCoord);
    const rise = s.endY - s.startY;
    const len = Math.hypot(run, rise);
    const slope = Math.atan2(rise, s.endCoord - s.startCoord);

    dummy.position.set(cx, cy, cz);
    if (s.axis === 'x') {
      dummy.rotation.set(0, 0, slope);
      dummy.scale.set(len, 1, spanZ);
    } else {
      dummy.rotation.set(-slope, 0, 0);
      dummy.scale.set(spanX, 1, len);
    }
    dummy.updateMatrix();
    rampApronInst.setMatrixAt(i, dummy.matrix);

    // Pair of warm golden/cyan luminous curb rails flanking each widened staircase
    const colHex = s.endY < 0 ? '#fb923c' : s.endY > 10 ? '#facc15' : '#22d3ee';
    colorTmp.set(colHex);
    for (const side of [-1, 1]) {
      if (s.axis === 'x') {
        dummy.position.set(cx, cy + 0.12, cz + side * (spanZ * 0.48));
        dummy.rotation.set(0, 0, slope);
        dummy.scale.set(len, 1, 1);
      } else {
        dummy.position.set(cx + side * (spanX * 0.48), cy + 0.12, cz);
        dummy.rotation.set(0, Math.PI * 0.5, -slope);
        dummy.scale.set(len, 1, 1);
      }
      dummy.updateMatrix();
      rampEdgeInst.setMatrixAt(edgeIdx, dummy.matrix);
      rampEdgeInst.setColorAt(edgeIdx, colorTmp);
      edgeIdx++;
    }
  }
  rampApronInst.instanceMatrix.needsUpdate = true;
  rampEdgeInst.instanceMatrix.needsUpdate = true;
  if (rampEdgeInst.instanceColor) rampEdgeInst.instanceColor.needsUpdate = true;
  megaGroup.add(rampApronInst, rampEdgeInst);

  // Connector bridges for Sunken Fortress Basalt Well-Spiral (Sub-2, Sub-1, 2F)
  addStaticBox(3.8, 0.32, 4.8, -15.1, SUB_2_Y - 0.16, 10.6, basaltMat);
  addStaticBox(3.8, 0.32, 4.8, -15.1, SUB_1_Y - 0.16, 10.6, basaltMat);
  addStaticBox(3.8, 0.32, 4.8, -15.1, FLOOR_2_Y - 0.16, 10.6, basaltMat);
  // Dwarf-Fortress carved basalt archway monoliths framing the Well-Spiral entrance!
  addStaticBox(0.9, 4.4, 0.9, -14.5, 2.2, 8.2, basaltMat);
  addStaticBox(0.9, 4.4, 0.9, -14.5, 2.2, 13.0, basaltMat);
  addStaticBox(1.1, 0.75, 5.8, -14.5, 4.4, 10.6, bronzeMat);
  addStaticBox(0.3, 0.18, 5.4, -14.0, 4.2, 10.6, amberGlowMat);

  // =========================================================================
  // 3. WALKABLE HIGH-ALTITUDE SKY-DECKS (22m, 37.4m Bridge, 58m, 115m, 185m!)
  // =========================================================================
  // Mid-Air Monorail Station Deck (Y = 22.0 m) overlooking Line M-02 Viaduct!
  addStaticBox(20.5, 0.45, 7.2, 15.25, SKY_STATION_Y - 0.22, 11.0, steelMat);
  addStaticBox(7.0, 0.45, 14.4, 22.7, SKY_STATION_Y - 0.22, 21.2, steelMat);
  addStaticBox(20.5, 0.12, 0.18, 15.25, SKY_STATION_Y + 0.08, 7.5, magentaGlowMat);
  addStaticBox(20.5, 0.12, 0.18, 15.25, SKY_STATION_Y + 0.08, 14.5, cyanGlowMat);
  // Station canopy roof ribs over Mid-Air Sky-Rail Station
  addStaticBox(16.0, 0.25, 5.6, 13.2, SKY_STATION_Y + 4.4, 11.0, obsidianMat);
  for (const sx of [6.4, 11.4, 16.4, 20.4]) {
    addStaticBox(0.36, 4.4, 0.36, sx, SKY_STATION_Y + 2.2, 13.8, bronzeMat);
  }

  // Cloud Nine 7F East Sky-Bridge -> Grand Spire Sky-Helix (Y = 37.4 m)
  addStaticBox(8.4, 0.35, 6.4, 20.2, SPIRE_FLOORS[6] - 0.18, 26.0, bronzeMat);
  addStaticBox(8.4, 0.10, 0.16, 20.2, SPIRE_FLOORS[6] + 0.06, 22.9, goldGlowMat);
  addStaticBox(8.4, 0.10, 0.16, 20.2, SPIRE_FLOORS[6] + 0.06, 29.1, goldGlowMat);

  // Sky-Express Observation Deck (Y = 58.0 m) + Sleek 6m Grand Canyon Sky-Bridge!
  addStaticBox(14.5, 0.5, 17.0, 22.25, SKY_EXPRESS_Y - 0.25, 22.0, obsidianMat);
  addStaticBox(18.5, 0.42, 6.0, 6.75, SKY_EXPRESS_Y - 0.21, 15.5, steelMat);
  addStaticBox(7.0, 0.42, 37.0, 0.0, SKY_EXPRESS_Y - 0.21, -4.5, glassDeckMat);
  addStaticBox(24.0, 0.48, 9.0, -14.5, SKY_EXPRESS_Y - 0.24, -20.0, obsidianMat);
  addStaticBox(0.18, 0.12, 37.0, -3.4, SKY_EXPRESS_Y + 0.08, -4.5, cyanGlowMat);
  addStaticBox(0.18, 0.12, 37.0, 3.4, SKY_EXPRESS_Y + 0.08, -4.5, cyanGlowMat);

  // Corporate Penthouse Sky-Deck (Y = 115.0 m) with Obsidian Lounge & Cargo-Barge Pad!
  addStaticBox(24.0, 0.85, 22.0, -20.0, PENTHOUSE_Y - 0.42, -17.0, obsidianMat);
  addStaticBox(24.2, 0.14, 0.22, -20.0, PENTHOUSE_Y + 0.1, -6.1, goldGlowMat);
  addStaticBox(24.2, 0.14, 0.22, -20.0, PENTHOUSE_Y + 0.1, -27.9, goldGlowMat);
  addStaticBox(0.22, 0.14, 22.0, -8.1, PENTHOUSE_Y + 0.1, -17.0, emeraldGlowMat);
  // Penthouse landing pad H-circle & Dwarf-Fortress engraved basalt monument
  const padRing = new THREE.Mesh(res.geo(new THREE.RingGeometry(3.2, 3.7, 24)), emeraldGlowMat);
  padRing.rotation.x = -Math.PI * 0.5;
  padRing.position.set(-12.0, PENTHOUSE_Y + 0.05, -20.0);
  staticArchGroup.add(padRing);

  // Stratosphere Apex Citadel Vault Deck (Y = 185.0 m) — open central spiral well framed by 4 monumental slabs!
  addStaticBox(20.0, 1.1, 6.2, -21.0, APEX_SPIRE_Y - 0.55, -12.5, obsidianMat);
  addStaticBox(20.0, 1.1, 5.6, -21.0, APEX_SPIRE_Y - 0.55, -27.3, obsidianMat);
  addStaticBox(5.6, 1.1, 10.0, -13.8, APEX_SPIRE_Y - 0.55, -20.0, obsidianMat);
  addStaticBox(5.6, 1.1, 10.0, -28.2, APEX_SPIRE_Y - 0.55, -20.0, obsidianMat);
  addStaticBox(20.2, 0.16, 0.24, -21.0, APEX_SPIRE_Y + 0.12, -9.6, magentaGlowMat);
  addStaticBox(20.2, 0.16, 0.24, -21.0, APEX_SPIRE_Y + 0.12, -29.9, magentaGlowMat);
  // 4 monumental stepped fortress obelisks around the Apex Citadel Vault
  for (const [ox, oz] of [[-29.5, -28.5], [-12.5, -28.5], [-29.5, -11.5], [-12.5, -11.5]]) {
    addStaticBox(1.8, 11.5, 1.8, ox, APEX_SPIRE_Y + 5.75, oz, basaltMat);
    addStaticBox(0.35, 11.0, 0.35, ox, APEX_SPIRE_Y + 5.8, oz, goldGlowMat);
  }
  // Glowing Apex Vault Holocron plinth on the South Plaza
  addStaticBox(2.8, 1.2, 2.8, -21.0, APEX_SPIRE_Y + 0.6, -13.0, bronzeMat);

  await breathe();

  // =========================================================================
  // 4. COHERENT "WOVEN THREAD" LANTERN & GOLDEN FLOOR-INLAY PROMENADE (2 draws!)
  // =========================================================================
  const threadBeads: Array<{ x: number; y: number; z: number; isLantern: boolean }> = [];
  for (let i = 0; i < WOVEN_THREAD_PATH.length; i++) {
    const wp = WOVEN_THREAD_PATH[i];
    threadBeads.push({ x: wp.x, y: wp.y + 0.06, z: wp.z, isLantern: true });
    if (i + 1 < WOVEN_THREAD_PATH.length) {
      const next = WOVEN_THREAD_PATH[i + 1];
      const dist = Math.hypot(next.x - wp.x, next.y - wp.y, next.z - wp.z);
      const subCount = Math.min(6, Math.max(1, Math.floor(dist / 7.5)));
      for (let s = 1; s < subCount; s++) {
        const t = s / subCount;
        threadBeads.push({
          x: wp.x + (next.x - wp.x) * t,
          y: wp.y + (next.y - wp.y) * t + 0.08,
          z: wp.z + (next.z - wp.z) * t,
          isLantern: false,
        });
      }
    }
  }
  const medallionGeo = res.geo(new THREE.CylinderGeometry(0.38, 0.42, 0.05, 8));
  const medallionInst = new THREE.InstancedMesh(medallionGeo, goldGlowMat, threadBeads.length);
  const lanternGeo = res.geo(new THREE.OctahedronGeometry(0.24, 0));
  const lanternInst = new THREE.InstancedMesh(lanternGeo, amberGlowMat, WOVEN_THREAD_PATH.length);
  let lIdx = 0;
  for (let i = 0; i < threadBeads.length; i++) {
    const b = threadBeads[i];
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, i * 0.4, 0);
    dummy.scale.setScalar(b.isLantern ? 1.25 : 0.72);
    dummy.updateMatrix();
    medallionInst.setMatrixAt(i, dummy.matrix);
    if (b.isLantern && lIdx < WOVEN_THREAD_PATH.length) {
      dummy.position.set(b.x, b.y + 2.45, b.z);
      dummy.scale.setScalar(1.0);
      dummy.updateMatrix();
      lanternInst.setMatrixAt(lIdx++, dummy.matrix);
    }
  }
  medallionInst.instanceMatrix.needsUpdate = true;
  lanternInst.instanceMatrix.needsUpdate = true;
  megaGroup.add(medallionInst, lanternInst);

  // =========================================================================
  // 5. FOUR-LEVEL SUBWAY & MAGLEV SYSTEM (Underground U-01 + M-02 + S-03 + H-04!)
  // =========================================================================
  // Underground U-01 Illuminated Glass Tunnel Tube beside Sub-1 Station (X = 5.5, Y = SUB_1_Y)
  addStaticBox(3.4, 0.25, 110, 5.5, SUB_1_Y - 0.14, 0, steelMat);
  addStaticBox(0.25, 0.08, 110, 4.6, SUB_1_Y + 0.04, 0, cyanGlowMat);
  addStaticBox(0.25, 0.08, 110, 6.4, SUB_1_Y + 0.04, 0, cyanGlowMat);
  // Glass safety screen separating Sub-1 platform (X < 3.9) from the speeding U-01 Maglev track!
  addStaticBox(0.14, 2.8, 42, 4.0, SUB_1_Y + 1.4, -10, glassDeckMat);
  solids.boxes.push({ minX: 3.85, maxX: 4.18, minZ: -32, maxZ: 12, minY: SUB_1_Y - 0.2, maxY: SUB_1_Y + 3.2 });
  // Line M-02 Canopy Monorail Viaduct Beam (Y = 18.0 m, Z = 2.2)
  addStaticBox(310, 0.9, 2.6, 0, 17.5, 2.2, steelMat);
  addStaticBox(310, 0.14, 0.18, 0, 18.0, 1.0, magentaGlowMat);
  addStaticBox(310, 0.14, 0.18, 0, 18.0, 3.4, magentaGlowMat);
  // Line S-03 Mid-Sky Circular Maglev Guide Ring (Y = 55.2 m, R = 56 m)
  const skyRailRing = new THREE.Mesh(res.geo(new THREE.TorusGeometry(56.0, 0.45, 6, 48)), steelMat);
  skyRailRing.rotation.x = Math.PI * 0.5;
  skyRailRing.position.y = 55.1;
  staticArchGroup.add(skyRailRing);
  const skyRailGlow = new THREE.Mesh(res.geo(new THREE.TorusGeometry(56.0, 0.12, 5, 48)), goldGlowMat);
  skyRailGlow.rotation.x = Math.PI * 0.5;
  skyRailGlow.position.y = 55.55;
  staticArchGroup.add(skyRailGlow);
  // Line H-04 Stratosphere Hyper-Maglev Beam (Y = 127.0 m, Z = -38.0)
  addStaticBox(340, 0.85, 2.8, 0, 127.0, -38.0, obsidianMat);
  addStaticBox(340, 0.16, 0.22, 0, 127.5, -36.7, magentaGlowMat);
  addStaticBox(340, 0.16, 0.22, 0, 127.5, -39.3, cyanGlowMat);

  // Batch all static architecture meshes (sky-decks, viaducts, obelisks, spiral columns) into minimal draw calls!
  mergeStaticMeshesInGroup(staticArchGroup, res, { foldSolidColors: true });

  // All 20 multi-car subway/maglev cars across all 4 lines rendered in 3 InstancedMeshes!
  const subwayLines = createSubwayNetwork();
  const totalCars = subwayLines.reduce((acc, l) => acc + l.carCount, 0);
  const carHullGeo = res.geo(new THREE.BoxGeometry(2.55, 2.35, 6.8));
  const carWinGeo = res.geo(new THREE.BoxGeometry(2.64, 0.78, 5.7));
  const carGlowGeo = res.geo(new THREE.BoxGeometry(2.4, 0.22, 6.95));

  const carHullMat = res.mat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.28, metalness: 0.78 }));
  const carWinMat = res.mat(new THREE.MeshBasicMaterial({ color: '#fef9c3' }));
  const carGlowMat = res.mat(new THREE.MeshBasicMaterial({ color: '#ffffff' }));

  const carHullInst = new THREE.InstancedMesh(carHullGeo, carHullMat, totalCars);
  const carWinInst = new THREE.InstancedMesh(carWinGeo, carWinMat, totalCars);
  const carGlowInst = new THREE.InstancedMesh(carGlowGeo, carGlowMat, totalCars);
  carHullInst.frustumCulled = false;
  carWinInst.frustumCulled = false;
  carGlowInst.frustumCulled = false;

  let carColorIdx = 0;
  for (const line of subwayLines) {
    for (let c = 0; c < line.carCount; c++) {
      colorTmp.set(line.hullColor);
      carHullInst.setColorAt(carColorIdx, colorTmp);
      colorTmp.set(line.accentColor);
      carGlowInst.setColorAt(carColorIdx, colorTmp);
      carColorIdx++;
    }
  }
  if (carHullInst.instanceColor) carHullInst.instanceColor.needsUpdate = true;
  if (carGlowInst.instanceColor) carGlowInst.instanceColor.needsUpdate = true;
  megaGroup.add(carHullInst, carWinInst, carGlowInst);

  await breathe();

  // =========================================================================
  // 6. SIX-CLASS MULTI-LEVEL HOVER-CAR SKYWAYS (120 desktop / 48 mobile -> 12 draws!)
  // =========================================================================
  const classNames: HoverVehicleClass[] = [
    'police-spinner',
    'hover-cab',
    'cargo-barge',
    'hyper-coupe',
    'sky-limo',
    'ramen-van',
  ];
  const perClassCount = perf.isIPhone ? 8 : 20;
  const hoverGeos = createHoverClassGeometries(res);
  const hoverHullMat = res.mat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.72 }));
  const hoverGlowMat = res.mat(new THREE.MeshBasicMaterial({ vertexColors: true }));

  const altitudeTiers = [13.5, 28.0, 48.0, 78.0, 118.0, 168.0];

  interface HoverAgent {
    mode: 'linear-x' | 'linear-z' | 'orbit';
    coord: number;
    lane: number;
    y: number;
    speed: number;
    bobPhase: number;
    scale: number;
  }

  const hoverBatches: Array<{
    kind: HoverVehicleClass;
    hullInst: THREE.InstancedMesh;
    glowInst: THREE.InstancedMesh;
    agents: HoverAgent[];
  }> = [];

  for (let ci = 0; ci < classNames.length; ci++) {
    const kind = classNames[ci];
    const hullInst = new THREE.InstancedMesh(hoverGeos[kind].hull, hoverHullMat, perClassCount);
    const glowInst = new THREE.InstancedMesh(hoverGeos[kind].glow, hoverGlowMat, perClassCount);
    hullInst.frustumCulled = false;
    glowInst.frustumCulled = false;
    megaGroup.add(hullInst, glowInst);

    const agents: HoverAgent[] = [];
    for (let i = 0; i < perClassCount; i++) {
      const tierY = altitudeTiers[(ci + i) % altitudeTiers.length] + (rand() - 0.5) * 4.5;
      const modePick = i % 3;
      const dir = i % 2 === 0 ? 1 : -1;
      const baseSpeed =
        kind === 'hyper-coupe' ? 32 :
        kind === 'police-spinner' ? 24 :
        kind === 'cargo-barge' ? 11 :
        kind === 'sky-limo' ? 19 :
        kind === 'ramen-van' ? 14 : 18;

      if (modePick === 2) {
        const radius = 34 + rand() * 88;
        agents.push({
          mode: 'orbit',
          coord: rand() * Math.PI * 2,
          lane: radius,
          y: tierY,
          speed: (baseSpeed / radius) * dir,
          bobPhase: rand() * Math.PI * 2,
          scale: kind === 'cargo-barge' ? 1.15 : 0.95 + rand() * 0.18,
        });
      } else {
        const laneOffset = (rand() - 0.5) * 140;
        // Keep central tower interiors clear on lower tiers
        const safeLane = tierY < 45 && Math.abs(laneOffset) < 22 ? laneOffset + Math.sign(laneOffset || 1) * 26 : laneOffset;
        agents.push({
          mode: modePick === 0 ? 'linear-x' : 'linear-z',
          coord: (rand() - 0.5) * 290,
          lane: safeLane,
          y: tierY,
          speed: (baseSpeed + rand() * 6) * dir,
          bobPhase: rand() * Math.PI * 2,
          scale: kind === 'cargo-barge' ? 1.18 : 0.94 + rand() * 0.2,
        });
      }
    }
    hoverBatches.push({ kind, hullInst, glowInst, agents });
  }

  // =========================================================================
  // 7. 100% GPU-ANIMATED DISTANT SKYWAY LIGHT-STREAMS (1 single draw call, 0 ms CPU!)
  // =========================================================================
  const STREAM_COUNT = perf.isIPhone ? 220 : 640;
  const streamGeo = res.geo(new THREE.PlaneGeometry(11.5, 0.55));
  const streamData = new Float32Array(STREAM_COUNT * 4);
  const streamColors = new Float32Array(STREAM_COUNT * 3);
  for (let i = 0; i < STREAM_COUNT; i++) {
    const isForward = i % 2 === 0;
    const radius = 52 + rand() * 135;
    const y = 20 + rand() * 190;
    const angSpeed = ((18 + rand() * 34) / radius) * (isForward ? 1 : -1);
    streamData[i * 4] = radius;
    streamData[i * 4 + 1] = y;
    streamData[i * 4 + 2] = angSpeed;
    streamData[i * 4 + 3] = rand() * Math.PI * 2;
    colorTmp.set(isForward ? (i % 6 === 0 ? '#fde047' : '#38bdf8') : '#fb7185');
    streamColors[i * 3] = colorTmp.r;
    streamColors[i * 3 + 1] = colorTmp.g;
    streamColors[i * 3 + 2] = colorTmp.b;
  }
  streamGeo.setAttribute('aStreamData', new THREE.InstancedBufferAttribute(streamData, 4));
  streamGeo.setAttribute('aStreamColor', new THREE.InstancedBufferAttribute(streamColors, 3));
  const streamMat = res.mat(createSkyTrafficStreamMaterial());
  const streamMesh = new THREE.InstancedMesh(streamGeo, streamMat, STREAM_COUNT);
  streamMesh.frustumCulled = false;
  streamMesh.matrixAutoUpdate = false;
  const idMat = new THREE.Matrix4();
  for (let i = 0; i < STREAM_COUNT; i++) {
    streamMesh.setMatrixAt(i, idMat);
  }
  streamMesh.instanceMatrix.needsUpdate = true;
  streamMesh.updateMatrix();
  megaGroup.add(streamMesh);

  let frameTick = 0;

  return {
    subwayLines,
    hoverVehicleCount: perClassCount * classNames.length,
    hoverClassCount: classNames.length,
    update(dt, elapsed, playerY) {
      frameTick++;
      let subwayArrived: SubwayLineState | null = null;

      // 1. Step all 4 Subway & Maglev lines and write car matrices
      let carIdx = 0;
      for (const line of subwayLines) {
        stepSubwayLine(line, dt);
        if (line.arrivedEvent) subwayArrived = line;

        const dir = line.speed >= 0 ? 1 : -1;
        for (let c = 0; c < line.carCount; c++) {
          let cx = 0;
          let cz = 0;
          let ry = 0;
          if (line.mode === 'linear-z') {
            cx = line.laneCoord;
            cz = line.pos - c * line.carSpacing * dir;
            ry = dir > 0 ? 0 : Math.PI;
          } else if (line.mode === 'linear-x') {
            cx = line.pos - c * line.carSpacing * dir;
            cz = line.laneCoord;
            ry = dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
          } else {
            const a = line.pos - c * line.carSpacing;
            cx = Math.cos(a) * line.laneCoord;
            cz = Math.sin(a) * line.laneCoord;
            ry = -a;
          }

          dummy.position.set(cx, line.elevationY, cz);
          dummy.rotation.set(0, ry, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          carHullInst.setMatrixAt(carIdx, dummy.matrix);

          dummy.position.set(cx, line.elevationY + 0.22, cz);
          dummy.updateMatrix();
          carWinInst.setMatrixAt(carIdx, dummy.matrix);

          dummy.position.set(cx, line.elevationY - 1.12, cz);
          dummy.updateMatrix();
          carGlowInst.setMatrixAt(carIdx, dummy.matrix);
          carIdx++;
        }
      }
      carHullInst.instanceMatrix.needsUpdate = true;
      carWinInst.instanceMatrix.needsUpdate = true;
      carGlowInst.instanceMatrix.needsUpdate = true;

      // 2. Step all 6 Hover-Car Classes (throttle slightly when deep underground for free CPU savings!)
      const inDeepSub = playerY < -2.2;
      if (!inDeepSub || frameTick % 3 === 0) {
        const effDt = inDeepSub ? dt * 3 : dt;
        for (const batch of hoverBatches) {
          for (let i = 0; i < batch.agents.length; i++) {
            const ag = batch.agents[i];
            ag.coord += ag.speed * effDt;
            let x = 0;
            let z = 0;
            let ry = 0;
            if (ag.mode === 'orbit') {
              x = Math.cos(ag.coord) * ag.lane;
              z = Math.sin(ag.coord) * ag.lane;
              ry = ag.speed >= 0 ? -ag.coord : -ag.coord + Math.PI;
            } else if (ag.mode === 'linear-x') {
              if (ag.coord > 160) ag.coord = -160;
              if (ag.coord < -160) ag.coord = 160;
              x = ag.coord;
              z = ag.lane;
              ry = ag.speed >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
            } else {
              if (ag.coord > 160) ag.coord = -160;
              if (ag.coord < -160) ag.coord = 160;
              x = ag.lane;
              z = ag.coord;
              ry = ag.speed >= 0 ? 0 : Math.PI;
            }
            const bob = Math.sin(elapsed * 2.2 + ag.bobPhase) * 0.24;
            dummy.position.set(x, ag.y + bob, z);
            dummy.rotation.set(0, ry, Math.sin(elapsed * 1.4 + ag.bobPhase) * 0.04);
            dummy.scale.setScalar(ag.scale);
            dummy.updateMatrix();
            batch.hullInst.setMatrixAt(i, dummy.matrix);
            batch.glowInst.setMatrixAt(i, dummy.matrix);
          }
          batch.hullInst.instanceMatrix.needsUpdate = true;
          batch.glowInst.instanceMatrix.needsUpdate = true;
        }
      }

      // 3. Sweep orbital searchlights & pulse skyscraper aviation beacons + woven-thread lanterns
      if (!inDeepSub) {
        for (let i = 0; i < searchlightOrigins.length; i++) {
          const o = searchlightOrigins[i];
          dummy.position.set(o.x, o.y, o.z);
          dummy.rotation.set(
            Math.sin(elapsed * 0.42 + o.phase) * 0.36,
            elapsed * 0.22 + o.phase,
            Math.cos(elapsed * 0.35 + o.phase) * 0.32,
          );
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          searchlightMesh.setMatrixAt(i, dummy.matrix);
        }
        searchlightMesh.instanceMatrix.needsUpdate = true;

        if (frameTick % 2 === 0) {
          for (let i = 0; i < beaconPositions.length; i++) {
            const bp = beaconPositions[i];
            const blink = Math.sin(elapsed * 3.1 + bp.phase) > 0.2 ? 1.15 : 0.32;
            dummy.position.set(bp.x, bp.y, bp.z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(blink);
            dummy.updateMatrix();
            beaconMesh.setMatrixAt(i, dummy.matrix);
          }
          beaconMesh.instanceMatrix.needsUpdate = true;
        }
      }

      // Gently float the Woven Thread chapter lanterns
      if (frameTick % 2 === 0) {
        for (let i = 0; i < WOVEN_THREAD_PATH.length; i++) {
          const wp = WOVEN_THREAD_PATH[i];
          dummy.position.set(wp.x, wp.y + 2.45 + Math.sin(elapsed * 2.1 + i * 0.9) * 0.16, wp.z);
          dummy.rotation.set(0, elapsed * 0.8 + i, 0);
          dummy.scale.setScalar(1.0);
          dummy.updateMatrix();
          lanternInst.setMatrixAt(i, dummy.matrix);
        }
        lanternInst.instanceMatrix.needsUpdate = true;
      }

      return { subwayArrived };
    },
  };
}
