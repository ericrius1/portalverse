import * as THREE from 'three/webgpu';
import { breathe, seededRandom } from '@portalverse/core/rooms/kit';
import {
  FLOOR_2_Y,
  FLOOR_3_Y,
  STAIR_RAMPS,
  addRoomWallColliders,
  stationHeight,
  type SolidBox,
  type SolidCylinder,
} from './terrain';
import { createVolumetricConeTex, type ResourceBag } from './city';
import type { CityPbrMaterialPack } from './pbrMaterials';
import type { IPhonePerformanceProfile } from './iphoneMode';
import { mergeStaticMeshesInGroup } from './perfBatch';
import type { SignAtlasHandle } from './signAtlas';

export interface InteriorsHandle {
  update: (dt: number, elapsed: number) => void;
  triggerSignalPulse: () => void;
  getSignalPulse01: () => number;
}

function makeSignTex(
  res: ResourceBag,
  w: number,
  h: number,
  bg: string,
  border: string,
  lines: Array<{ text: string; color: string; size: number; y: number }>,
  scale = 1,
): THREE.CanvasTexture {
  const cw = Math.max(64, Math.round(w * scale));
  const ch = Math.max(64, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(2, Math.round(6 * scale));
    ctx.strokeRect(4 * scale, 4 * scale, cw - 8 * scale, ch - 8 * scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const l of lines) {
      ctx.fillStyle = l.color;
      ctx.font = `bold ${Math.max(10, Math.round(l.size * scale))}px monospace`;
      ctx.fillText(l.text, cw / 2, l.y * scale);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return res.tex(tex);
}

/**
 * Builds walkable multi-story interiors, illuminated staircases with solid handrails,
 * 16 living animated tower window dioramas, a hovering Spinner patrol drone with volumetric
 * searchlight, and solid GTA-style street clutter (crates, dumpsters, kiosks, racks).
 */
export async function buildInteriorsAndLivingCity(
  parentRoot: THREE.Group,
  res: ResourceBag,
  solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] },
  perf: IPhonePerformanceProfile,
  pbr?: CityPbrMaterialPack,
  signAtlas?: SignAtlasHandle,
): Promise<InteriorsHandle> {
  const root = new THREE.Group();
  root.name = 'sector-9-interiors-and-living-city';
  parentRoot.add(root);
  const rand = seededRandom(204966);
  const sScale = perf.signScale;

  // Shared PBR Materials (upgraded with offline-baked Normal + Roughness + Albedo maps!)
  const steelMat = pbr ? pbr.steel : res.mat(new THREE.MeshStandardMaterial({ color: '#1b2234', roughness: 0.36, metalness: 0.78, envMapIntensity: 1.4 }));
  const concreteMat = pbr ? pbr.concrete : res.mat(new THREE.MeshStandardMaterial({ color: '#212737', roughness: 0.78, envMapIntensity: 1.1 }));
  const interiorWallMat = pbr ? pbr.concrete : res.mat(new THREE.MeshStandardMaterial({ color: '#1c2233', roughness: 0.72, envMapIntensity: 1.0 }));
  const warmWoodMat = pbr ? pbr.wood : res.mat(new THREE.MeshStandardMaterial({ color: '#3b2419', roughness: 0.56, envMapIntensity: 1.1 }));
  const velvetSofaMat = res.mat(new THREE.MeshStandardMaterial({ color: '#6b1839', roughness: 0.82 }));
  const darkFabricMat = res.mat(new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.85 }));
  const chromeMat = res.mat(new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.16, metalness: 0.92, envMapIntensity: 1.6 }));
  await breathe();
  const glassPaneMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#93c5fd',
    transparent: true,
    opacity: 0.22,
    roughness: 0.1,
    side: THREE.DoubleSide,
  }));
  const cyanGlowMat = res.mat(new THREE.MeshStandardMaterial({ color: '#a5f3fc', emissive: '#22d3ee', emissiveIntensity: 2.2 }));
  const amberGlowMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fef3c7', emissive: '#f59e0b', emissiveIntensity: 2.0 }));
  const pinkGlowMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fbcfe8', emissive: '#f43f5e', emissiveIntensity: 2.2 }));
  const emeraldGlowMat = res.mat(new THREE.MeshStandardMaterial({ color: '#a7f3d0', emissive: '#10b981', emissiveIntensity: 2.0 }));

  const addBoxVisual = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
  ) => {
    const m = new THREE.Mesh(res.geo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // =========================================================================
  // 1. WALKABLE ILLUMINATED STEEL STAIRCASES (First 3: NW Loft/Roof & NE Synth Arcade!)
  // =========================================================================
  const localRamps = STAIR_RAMPS.slice(0, 3);
  for (let idx = 0; idx < localRamps.length; idx++) {
    const r = localRamps[idx];
    const stepCount = 14;
    const spanX = r.maxX - r.minX;
    const spanZ = r.maxZ - r.minZ;
    const cx = (r.minX + r.maxX) * 0.5;
    const cz = (r.minZ + r.maxZ) * 0.5;
    const glowMat = idx === 0 ? cyanGlowMat : idx === 1 ? pinkGlowMat : emeraldGlowMat;

    for (let i = 0; i < stepCount; i++) {
      const t = (i + 0.5) / stepCount;
      const sy = r.startY + (r.endY - r.startY) * t;
      if (r.axis === 'x') {
        const sx = r.startCoord + (r.endCoord - r.startCoord) * t;
        const treadW = Math.abs(r.endCoord - r.startCoord) / stepCount + 0.06;
        addBoxVisual(root, treadW, 0.14, spanZ - 0.12, sx, sy - 0.07, cz, steelMat);
        addBoxVisual(root, 0.05, 0.04, spanZ - 0.18, sx + Math.sign(r.startCoord - r.endCoord) * (treadW * 0.45), sy, cz, glowMat);
      } else {
        const sz = r.startCoord + (r.endCoord - r.startCoord) * t;
        const treadD = Math.abs(r.endCoord - r.startCoord) / stepCount + 0.06;
        addBoxVisual(root, spanX - 0.12, 0.14, treadD, cx, sy - 0.07, sz, steelMat);
        addBoxVisual(root, spanX - 0.18, 0.04, 0.05, cx, sy, sz + Math.sign(r.startCoord - r.endCoord) * (treadD * 0.45), glowMat);
      }
    }

    // Sloped Handrail Beams + Solid Guardrails so players don't accidentally step off the outer edge
    const midY = (r.startY + r.endY) * 0.5 + 0.92;
    const rise = r.endY - r.startY;
    const run = Math.abs(r.endCoord - r.startCoord);
    const diag = Math.hypot(run, rise);
    const slope = Math.atan2(rise, run);
    if (r.axis === 'x') {
      const outerZ = idx === 0 ? r.maxZ - 0.05 : r.maxZ - 0.05;
      const rail = new THREE.Mesh(res.geo(new THREE.BoxGeometry(diag, 0.08, 0.08)), chromeMat);
      rail.position.set((r.startCoord + r.endCoord) * 0.5, midY, outerZ);
      rail.rotation.z = r.endCoord < r.startCoord ? -slope : slope;
      root.add(rail);
      // Outer handrail collider along stairs
      solids.boxes.push({
        minX: Math.min(r.startCoord, r.endCoord),
        maxX: Math.max(r.startCoord, r.endCoord),
        minZ: outerZ - 0.1,
        maxZ: outerZ + 0.12,
        minY: r.startY,
        maxY: r.endY + 1.1,
      });
    } else {
      const outerX = r.minX + 0.06;
      const rail = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.08, 0.08, diag)), chromeMat);
      rail.position.set(outerX, midY, (r.startCoord + r.endCoord) * 0.5);
      rail.rotation.x = r.endCoord > r.startCoord ? -slope : slope;
      root.add(rail);
      solids.boxes.push({
        minX: outerX - 0.12,
        maxX: outerX + 0.1,
        minZ: Math.min(r.startCoord, r.endCoord),
        maxZ: Math.max(r.startCoord, r.endCoord),
        minY: r.startY,
        maxY: r.endY + 1.1,
      });
    }
  }

  // Bright Neon Directional Stairway Wayfinding Signs (packed into SignAtlas!)
  if (signAtlas) {
    signAtlas.addSignMesh(root, {
      width: 256,
      height: 96,
      bg: '#081222',
      border: '#22d3ee',
      accent: '#fb7185',
      style: 'wayfinder',
      lines: [
        { text: '▲ 2F DECKARD LOFT', color: '#22d3ee', size: 22, y: 34 },
        { text: '▲ 3F PIRATE ROOF', color: '#fb7185', size: 20, y: 68 },
      ],
    }, { worldW: 1.85, worldH: 0.72, x: -6.15, y: 2.35, z: -6.12, emissive: 1.25, flickerAmt: 0.12 });
    signAtlas.addSignMesh(root, {
      width: 256,
      height: 96,
      bg: '#081d18',
      border: '#10b981',
      accent: '#fde047',
      style: 'wayfinder',
      lines: [
        { text: '▲ 2F SYNTH ARCADE', color: '#34d399', size: 22, y: 34 },
        { text: 'BIO-HYBRID LOUNGE', color: '#fde047', size: 19, y: 68 },
      ],
    }, { worldW: 1.85, worldH: 0.72, x: 7.45, y: 2.35, z: -9.55, emissive: 1.25, flickerAmt: 0.12 });
  } else {
    const nwStairSignTex = makeSignTex(res, 256, 96, '#081222', '#22d3ee', [
      { text: '▲ 2F DECKARD LOFT', color: '#22d3ee', size: 22, y: 34 },
      { text: '▲ 3F PIRATE ROOF', color: '#fb7185', size: 20, y: 68 },
    ], sScale);
    const nwStairSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.85, 0.72)), res.mat(new THREE.MeshBasicMaterial({ map: nwStairSignTex, side: THREE.DoubleSide })));
    nwStairSign.position.set(-6.15, 2.35, -6.12);
    root.add(nwStairSign);

    const neStairSignTex = makeSignTex(res, 256, 96, '#081d18', '#10b981', [
      { text: '▲ 2F SYNTH ARCADE', color: '#34d399', size: 22, y: 34 },
      { text: 'BIO-HYBRID LOUNGE', color: '#fde047', size: 19, y: 68 },
    ], sScale);
    const neStairSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.85, 0.72)), res.mat(new THREE.MeshBasicMaterial({ map: neStairSignTex, side: THREE.DoubleSide })));
    neStairSign.position.set(7.45, 2.35, -9.55);
    root.add(neStairSign);
  }

  // =========================================================================
  // 2. NW FLOOR 2 (Y = 4.4) — WALKABLE "DECKARD'S RAIN LOFT" + WEST CATWALK
  // =========================================================================
  const loftY = FLOOR_2_Y;
  const loftGroup = new THREE.Group();
  loftGroup.name = 'deckards-rain-loft';
  root.add(loftGroup);

  // Floor slab (Loft interior + West fire-escape catwalk + SW stair landing)
  addBoxVisual(loftGroup, 8.2, 0.22, 7.65, -10.2, loftY - 0.11, -11.4, warmWoodMat);
  addBoxVisual(loftGroup, 1.4, 0.2, 9.1, -14.8, loftY - 0.1, -10.7, steelMat);
  addBoxVisual(loftGroup, 1.2, 0.18, 1.5, -14.8, loftY - 0.09, -6.9, steelMat);

  // Exterior West Catwalk Safety Railing
  addBoxVisual(loftGroup, 0.08, 1.05, 9.1, -15.42, loftY + 0.52, -10.7, steelMat);
  solids.boxes.push({ minX: -15.55, maxX: -15.32, minZ: -15.25, maxZ: -6.15, minY: loftY, maxY: loftY + 1.2 });

  // Solid Loft Perimeter Walls with Open West Doorway (X = -14.2, Z in [-12.6, -10.2]) & Panoramic East/South Windows!
  addBoxVisual(loftGroup, 8.2, 4.0, 0.24, -10.2, loftY + 2.0, -15.12, interiorWallMat); // North wall
  // South wall with panoramic glass window overlooking White Dragon & crosswalk
  addBoxVisual(loftGroup, 8.2, 1.05, 0.22, -10.2, loftY + 0.52, -7.65, interiorWallMat);
  addBoxVisual(loftGroup, 8.2, 0.75, 0.22, -10.2, loftY + 3.62, -7.65, interiorWallMat);
  addBoxVisual(loftGroup, 7.6, 2.2, 0.06, -10.2, loftY + 2.15, -7.65, glassPaneMat);
  // East wall with Blade Runner rain window + open North Sky-Bridge doorway (Z in [-14.2, -12.0])!
  addBoxVisual(loftGroup, 0.22, 1.05, 4.45, -6.18, loftY + 0.52, -9.8, interiorWallMat);
  addBoxVisual(loftGroup, 0.22, 0.75, 7.65, -6.18, loftY + 3.62, -11.4, interiorWallMat);
  addBoxVisual(loftGroup, 0.06, 2.2, 4.35, -6.18, loftY + 2.15, -9.8, glassPaneMat);
  addBoxVisual(loftGroup, 0.26, 0.08, 2.3, -6.18, loftY + 2.85, -13.1, cyanGlowMat);
  // West wall split cleanly around doorway Z in [-12.6, -10.2]
  addBoxVisual(loftGroup, 0.24, 4.0, 2.55, -14.18, loftY + 2.0, -13.92, interiorWallMat);
  addBoxVisual(loftGroup, 0.24, 4.0, 2.55, -14.18, loftY + 2.0, -8.88, interiorWallMat);
  addBoxVisual(loftGroup, 0.24, 1.25, 2.5, -14.18, loftY + 3.38, -11.4, interiorWallMat);
  addBoxVisual(loftGroup, 0.28, 0.07, 2.5, -14.18, loftY + 2.75, -11.4, amberGlowMat);

  addRoomWallColliders(solids.boxes, {
    minX: -14.3,
    maxX: -6.08,
    minZ: -15.24,
    maxZ: -7.55,
    minY: loftY,
    maxY: loftY + 4.0,
    thickness: 0.26,
    doors: [
      { side: 'west', center: -11.4, width: 2.3 },
      { side: 'east', center: -13.1, width: 2.3 },
    ],
  });

  // Loft Furniture & Lived-In Noir Props!
  // 1. Esper Photo-Analysis Terminal Desk (North-Center)
  addBoxVisual(loftGroup, 2.2, 0.82, 0.9, -10.2, loftY + 0.41, -13.9, steelMat);
  if (signAtlas) {
    signAtlas.addSignMesh(loftGroup, {
      width: 256,
      height: 160,
      bg: '#04121d',
      border: '#22d3ee',
      accent: '#fde047',
      style: 'arcade-crt',
      icon: 'eye',
      lines: [
        { text: 'ESPER // SECTOR 09', color: '#22d3ee', size: 20, y: 34 },
        { text: 'ENHANCE 224 TO 176', color: '#fde047', size: 17, y: 74 },
        { text: 'POLYGON SEAM: X=±30', color: '#fb7185', size: 16, y: 118 },
      ],
    }, { worldW: 1.35, worldH: 0.82, x: -10.2, y: loftY + 1.32, z: -14.15, emissive: 1.25, flickerAmt: 0.16 });
  } else {
    const esperTex = makeSignTex(res, 256, 160, '#04121d', '#22d3ee', [
      { text: 'ESPER // SECTOR 09', color: '#22d3ee', size: 20, y: 34 },
      { text: 'ENHANCE 224 TO 176', color: '#fde047', size: 17, y: 74 },
      { text: 'POLYGON SEAM: X=±30', color: '#fb7185', size: 16, y: 118 },
    ], sScale);
    const esperScreen = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.35, 0.82)), res.mat(new THREE.MeshBasicMaterial({ map: esperTex })));
    esperScreen.position.set(-10.2, loftY + 1.32, -14.15);
    loftGroup.add(esperScreen);
  }
  solids.boxes.push({ minX: -11.35, maxX: -9.05, minZ: -14.4, maxZ: -13.4, minY: loftY, maxY: loftY + 1.4 });

  // 2. Noir Velvet Sofa + Glass Coffee Table with Whiskey Decanter (East-South overlooking crosswalk)
  addBoxVisual(loftGroup, 2.6, 0.48, 0.95, -8.2, loftY + 0.24, -9.2, velvetSofaMat);
  addBoxVisual(loftGroup, 2.6, 0.48, 0.22, -8.2, loftY + 0.66, -8.82, velvetSofaMat);
  addBoxVisual(loftGroup, 1.5, 0.36, 0.78, -8.2, loftY + 0.18, -10.55, chromeMat);
  addBoxVisual(loftGroup, 1.54, 0.05, 0.82, -8.2, loftY + 0.38, -10.55, glassPaneMat);
  // Amber whiskey bottle + tumblers
  const decanter = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.06, 0.08, 0.28, 10)), amberGlowMat);
  decanter.position.set(-8.35, loftY + 0.54, -10.55);
  loftGroup.add(decanter);
  solids.boxes.push({ minX: -9.55, maxX: -6.85, minZ: -9.75, maxZ: -8.65, minY: loftY, maxY: loftY + 1.1 });

  // 3. Platform Bed with Neon Headboard (NW corner of Loft)
  addBoxVisual(loftGroup, 2.1, 0.45, 2.5, -12.7, loftY + 0.22, -13.4, darkFabricMat);
  addBoxVisual(loftGroup, 2.15, 0.95, 0.16, -12.7, loftY + 0.62, -14.7, warmWoodMat);
  addBoxVisual(loftGroup, 2.0, 0.06, 0.08, -12.7, loftY + 1.05, -14.62, amberGlowMat);
  solids.boxes.push({ minX: -13.8, maxX: -11.6, minZ: -14.8, maxZ: -12.1, minY: loftY, maxY: loftY + 1.0 });

  // 4. Illuminated Wall Aquarium with 3 Animated Neon Fish (North-East Loft wall)
  addBoxVisual(loftGroup, 2.1, 1.15, 0.45, -7.55, loftY + 1.45, -14.72, steelMat);
  addBoxVisual(loftGroup, 1.95, 0.95, 0.36, -7.55, loftY + 1.45, -14.68, res.mat(new THREE.MeshBasicMaterial({ color: '#0e7490', transparent: true, opacity: 0.48 })));
  const tankFish: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  const fishGeo = res.geo(new THREE.SphereGeometry(0.07, 6, 5));
  fishGeo.scale(1.8, 0.7, 0.5);
  for (let f = 0; f < 3; f++) {
    const fm = new THREE.Mesh(fishGeo, f === 1 ? pinkGlowMat : amberGlowMat);
    loftGroup.add(fm);
    tankFish.push({ mesh: fm, phase: f * 2.1 });
  }

  // 5. Rotating Noir Ceiling Fan + Warm Interior Amber Ceiling Cove & Standing Floor Lamp!
  const ceilingFan = new THREE.Group();
  ceilingFan.position.set(-10.2, loftY + 3.72, -11.4);
  const fanHub = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 10)), chromeMat);
  ceilingFan.add(fanHub);
  for (let b = 0; b < 4; b++) {
    const blade = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.55, 0.04, 0.22)), warmWoodMat);
    blade.rotation.y = (b * Math.PI) / 2;
    blade.position.set(Math.cos((b * Math.PI) / 2) * 0.78, -0.05, -Math.sin((b * Math.PI) / 2) * 0.78);
    ceilingFan.add(blade);
  }
  loftGroup.add(ceilingFan);
  addBoxVisual(loftGroup, 5.8, 0.08, 0.18, -10.2, loftY + 3.85, -8.3, amberGlowMat);
  addBoxVisual(loftGroup, 0.18, 0.08, 5.4, -6.9, loftY + 3.85, -11.4, amberGlowMat);
  const floorLampPole = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.03, 0.04, 1.7, 8)), chromeMat);
  floorLampPole.position.set(-7.1, loftY + 0.85, -8.4);
  const floorLampShade = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.16, 0.26, 0.34, 12)), amberGlowMat);
  floorLampShade.position.set(-7.1, loftY + 1.72, -8.4);
  loftGroup.add(floorLampPole, floorLampShade);

  // =========================================================================
  // 3. NW FLOOR 3 (Y = 8.6) — SKY-STATIC PIRATE BROADCAST DECK & ROOFTOP
  // =========================================================================
  const roofY = FLOOR_3_Y;
  const roofGroup = new THREE.Group();
  roofGroup.name = 'sky-static-rooftop';
  root.add(roofGroup);

  addBoxVisual(roofGroup, 8.3, 0.24, 7.65, -10.2, roofY - 0.12, -11.4, concreteMat);
  addBoxVisual(roofGroup, 1.35, 0.2, 2.0, -14.8, roofY - 0.1, -8.5, steelMat);

  // Perimeter Safety Guardrails (open where West 2F->3F stairs arrive at Z in [-9.4, -7.6])
  addBoxVisual(roofGroup, 8.3, 1.05, 0.1, -10.2, roofY + 0.52, -15.18, steelMat);
  addBoxVisual(roofGroup, 8.3, 1.05, 0.1, -10.2, roofY + 0.52, -7.62, steelMat);
  addBoxVisual(roofGroup, 0.1, 1.05, 7.65, -6.12, roofY + 0.52, -11.4, steelMat);
  addBoxVisual(roofGroup, 0.1, 1.05, 5.6, -14.3, roofY + 0.52, -12.4, steelMat);
  addBoxVisual(roofGroup, 8.3, 0.06, 0.06, -10.2, roofY + 1.08, -7.62, pinkGlowMat);
  addBoxVisual(roofGroup, 0.06, 0.06, 7.65, -6.12, roofY + 1.08, -11.4, cyanGlowMat);

  addRoomWallColliders(solids.boxes, {
    minX: -14.38,
    maxX: -6.06,
    minZ: -15.24,
    maxZ: -7.56,
    minY: roofY,
    maxY: roofY + 1.4,
    thickness: 0.2,
    doors: [{ side: 'west', center: -8.5, width: 1.9 }],
  });

  // Pirate Broadcast Rig + Spinning Dish + Skyward Signal Beam!
  addBoxVisual(roofGroup, 1.8, 1.15, 0.9, -10.2, roofY + 0.58, -12.8, steelMat);
  if (signAtlas) {
    signAtlas.addSignMesh(roofGroup, {
      width: 256,
      height: 128,
      bg: '#160612',
      border: '#fb7185',
      accent: '#22d3ee',
      style: 'arcade-crt',
      icon: 'synth',
      lines: [
        { text: 'PIRATE TX // 88.4 MHz', color: '#fb7185', size: 20, y: 36 },
        { text: '[T] / TAP: PULSE SKY', color: '#22d3ee', size: 18, y: 84 },
      ],
    }, { worldW: 1.5, worldH: 0.72, x: -10.2, y: roofY + 1.48, z: -12.34, emissive: 1.25, flickerAmt: 0.18 });
  } else {
    const radioTex = makeSignTex(res, 256, 128, '#160612', '#fb7185', [
      { text: 'PIRATE TX // 88.4 MHz', color: '#fb7185', size: 20, y: 36 },
      { text: '[T] / TAP: PULSE SKY', color: '#22d3ee', size: 18, y: 84 },
    ], sScale);
    const radioScreen = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.5, 0.72)), res.mat(new THREE.MeshBasicMaterial({ map: radioTex })));
    radioScreen.position.set(-10.2, roofY + 1.48, -12.34);
    roofGroup.add(radioScreen);
  }
  solids.boxes.push({ minX: -11.15, maxX: -9.25, minZ: -13.3, maxZ: -12.3, minY: roofY, maxY: roofY + 1.6 });

  const dishPivot = new THREE.Group();
  dishPivot.position.set(-12.4, roofY + 1.4, -13.6);
  const dishMast = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.1, 0.14, 1.4, 8)), chromeMat);
  dishMast.position.y = -0.7;
  const dishBowl = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.95, 0.45, 14, 1, true)), chromeMat);
  dishBowl.rotation.x = -0.65;
  const dishEmitter = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.14, 8, 6)), cyanGlowMat);
  dishEmitter.position.set(0, 0.35, 0.25);
  dishPivot.add(dishMast, dishBowl, dishEmitter);
  roofGroup.add(dishPivot);

  const signalBeamMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#22d3ee',
    map: res.tex(createVolumetricConeTex()),
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const signalBeam = new THREE.Mesh(res.geo(new THREE.ConeGeometry(2.6, 22, 16, 1, true).rotateX(Math.PI)), signalBeamMat);
  signalBeam.position.set(-12.4, roofY + 12.6, -13.6);
  roofGroup.add(signalBeam);

  // Rooftop Bistro Table & Neon Bonsai
  addBoxVisual(roofGroup, 1.1, 0.78, 1.1, -8.1, roofY + 0.39, -9.6, steelMat);
  const bonsai = new THREE.Mesh(res.geo(new THREE.IcosahedronGeometry(0.42, 1)), emeraldGlowMat);
  bonsai.position.set(-8.1, roofY + 1.12, -9.6);
  roofGroup.add(bonsai);
  solids.boxes.push({ minX: -8.7, maxX: -7.5, minZ: -10.2, maxZ: -9.0, minY: roofY, maxY: roofY + 1.2 });

  // =========================================================================
  // 4. NE FLOOR 2 (Y = 4.4) — WALKABLE "BIO-HYBRID SYNTH ARCADE & LOUNGE"
  // =========================================================================
  const loungeGroup = new THREE.Group();
  loungeGroup.name = 'bio-hybrid-synth-lounge';
  root.add(loungeGroup);

  addBoxVisual(loungeGroup, 7.2, 0.22, 7.3, 11.0, loftY - 0.11, -14.75, darkFabricMat);
  addBoxVisual(loungeGroup, 1.8, 0.2, 1.8, 13.9, loftY - 0.1, -10.35, steelMat);

  // Perimeter Walls with wide South Doorway (connects to BOTH NE stairs AND East Boulevard Overpass!) & West North Sky-Bridge Doorway!
  addBoxVisual(loungeGroup, 7.2, 4.0, 0.24, 11.0, loftY + 2.0, -18.3, interiorWallMat);
  addBoxVisual(loungeGroup, 0.24, 4.0, 7.3, 14.5, loftY + 2.0, -14.75, interiorWallMat);
  addBoxVisual(loungeGroup, 3.6, 4.0, 0.24, 9.2, loftY + 2.0, -11.18, interiorWallMat);
  addBoxVisual(loungeGroup, 3.5, 1.15, 0.24, 12.75, loftY + 3.42, -11.18, interiorWallMat);
  addBoxVisual(loungeGroup, 3.4, 0.07, 0.28, 12.75, loftY + 2.82, -11.18, emeraldGlowMat);
  // West panoramic window split cleanly for North Glass Sky-Bridge entry (Z in [-14.2, -12.0])!
  addBoxVisual(loungeGroup, 0.22, 1.0, 4.2, 7.48, loftY + 0.5, -16.25, interiorWallMat);
  addBoxVisual(loungeGroup, 0.22, 0.8, 7.3, 7.48, loftY + 3.6, -14.75, interiorWallMat);
  addBoxVisual(loungeGroup, 0.06, 2.2, 4.1, 7.48, loftY + 2.1, -16.25, glassPaneMat);
  addBoxVisual(loungeGroup, 0.26, 0.08, 2.3, 7.48, loftY + 2.85, -13.1, cyanGlowMat);

  addRoomWallColliders(solids.boxes, {
    minX: 7.36,
    maxX: 14.62,
    minZ: -18.42,
    maxZ: -11.06,
    minY: loftY,
    maxY: loftY + 4.0,
    thickness: 0.26,
    doors: [
      { side: 'south', center: 12.7, width: 3.3 },
      { side: 'west', center: -13.1, width: 2.3 },
    ],
  });

  // 3 Glowing Cyber-Arcade Cabinets along North Wall
  const arcadeTitles = [
    { name: 'STATIC RUNNER', col: '#22d3ee', x: 9.0 },
    { name: 'CYBER DRIFT', col: '#f472b6', x: 10.6 },
    { name: 'KITSUNE BEAT', col: '#fde047', x: 12.2 },
  ];
  for (const cab of arcadeTitles) {
    addBoxVisual(loungeGroup, 0.92, 1.95, 0.78, cab.x, loftY + 0.98, -17.55, steelMat);
    if (signAtlas) {
      signAtlas.addSignMesh(loungeGroup, {
        width: 128,
        height: 128,
        bg: '#070b18',
        border: cab.col,
        accent: cab.col,
        style: 'arcade-crt',
        icon: 'arcade',
        lines: [
          { text: cab.name.split(' ')[0], color: cab.col, size: 20, y: 44 },
          { text: cab.name.split(' ')[1] ?? '88', color: '#ffffff', size: 18, y: 84 },
        ],
      }, { worldW: 0.74, worldH: 0.64, x: cab.x, y: loftY + 1.38, z: -17.14, emissive: 1.3, flickerAmt: 0.14 });
    } else {
      const aTex = makeSignTex(res, 128, 128, '#070b18', cab.col, [
        { text: cab.name.split(' ')[0], color: cab.col, size: 22, y: 44 },
        { text: cab.name.split(' ')[1] ?? '88', color: '#ffffff', size: 20, y: 84 },
      ], sScale);
      const scr = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(0.74, 0.64)), res.mat(new THREE.MeshBasicMaterial({ map: aTex })));
      scr.position.set(cab.x, loftY + 1.38, -17.14);
      loungeGroup.add(scr);
    }
    solids.boxes.push({ minX: cab.x - 0.5, maxX: cab.x + 0.5, minZ: -18.0, maxZ: -17.1, minY: loftY, maxY: loftY + 2.0 });
  }
  // Neon Lounge Booth, Synth Bar Counter & Glowing Arcade Ceiling Chandelier!
  addBoxVisual(loungeGroup, 1.0, 1.02, 3.2, 13.45, loftY + 0.51, -14.8, warmWoodMat);
  addBoxVisual(loungeGroup, 1.1, 0.08, 3.28, 13.42, loftY + 1.05, -14.8, pinkGlowMat);
  addBoxVisual(loungeGroup, 4.8, 0.08, 0.18, 11.0, loftY + 3.85, -14.8, cyanGlowMat);
  addBoxVisual(loungeGroup, 0.18, 0.08, 4.8, 11.0, loftY + 3.85, -14.8, pinkGlowMat);
  // Scenic Overlook Bench by West Window
  addBoxVisual(loungeGroup, 0.65, 0.48, 2.1, 8.15, loftY + 0.24, -15.6, velvetSofaMat);
  solids.boxes.push({ minX: 12.85, maxX: 14.05, minZ: -16.45, maxZ: -13.15, minY: loftY, maxY: loftY + 1.2 });

  // =========================================================================
  // 4B. CONNECTED 2F SKY-BRIDGES, ELEVATED OVERPASS, BALCONY TERRACES & SW STAIR!
  //     (Connects NW Deckard Loft <-> NE Arcade <-> SE Gekko 2F Bistro <-> SW Analog 2F <-> Static Spire 2F!)
  // =========================================================================
  const skyNet = new THREE.Group();
  skyNet.name = 'sector-9-skybridge-network';
  root.add(skyNet);

  // 1. North Glass Sky-Bridge (NW Deckard Loft <-> NE 2F Synth Arcade across North avenue)
  addBoxVisual(skyNet, 13.8, 0.22, 2.3, 0.65, loftY - 0.11, -13.1, steelMat);
  addBoxVisual(skyNet, 13.8, 1.15, 0.08, 0.65, loftY + 0.58, -14.2, glassPaneMat);
  addBoxVisual(skyNet, 13.8, 1.15, 0.08, 0.65, loftY + 0.58, -12.0, glassPaneMat);
  addBoxVisual(skyNet, 13.8, 0.07, 0.1, 0.65, loftY + 1.18, -12.0, cyanGlowMat);
  addBoxVisual(skyNet, 13.8, 0.07, 0.1, 0.65, loftY + 1.18, -14.2, pinkGlowMat);
  // Panoramic Balcony Bench right over the Shibuya Crosswalk!
  addBoxVisual(skyNet, 2.2, 0.45, 0.62, 0.6, loftY + 0.22, -12.45, warmWoodMat);
  solids.boxes.push(
    { minX: -6.2, maxX: 7.5, minZ: -14.32, maxZ: -14.08, minY: loftY, maxY: loftY + 1.3 },
    { minX: -6.2, maxX: 7.5, minZ: -12.12, maxZ: -11.88, minY: loftY, maxY: loftY + 1.3 },
  );

  // 2. East Boulevard Elevated Overpass (NE 2F Arcade <-> SE Gekko 2F Terrace directly over Trolley & Scooters!)
  addBoxVisual(skyNet, 2.4, 0.22, 19.7, 12.2, loftY - 0.11, -1.25, steelMat);
  addBoxVisual(skyNet, 0.08, 1.15, 19.7, 11.02, loftY + 0.58, -1.25, glassPaneMat);
  addBoxVisual(skyNet, 0.08, 1.15, 19.7, 13.38, loftY + 0.58, -1.25, glassPaneMat);
  addBoxVisual(skyNet, 0.1, 0.07, 19.7, 11.02, loftY + 1.18, -1.25, amberGlowMat);
  addBoxVisual(skyNet, 0.1, 0.07, 19.7, 13.38, loftY + 1.18, -1.25, cyanGlowMat);
  // Trolley-Watch Overlook Bench facing West down the neon boulevard!
  addBoxVisual(skyNet, 0.58, 0.46, 2.2, 11.45, loftY + 0.23, -1.4, warmWoodMat);
  solids.boxes.push(
    { minX: 10.92, maxX: 11.15, minZ: -11.1, maxZ: 8.6, minY: loftY, maxY: loftY + 1.3 },
    { minX: 13.25, maxX: 13.48, minZ: -11.1, maxZ: 8.6, minY: loftY, maxY: loftY + 1.3 },
  );

  // 3. SE Gekko 2F Rooftop Bistro Balcony Terrace (X: 7.2..14.0, Z: 8.6..15.8, Y = 4.4)
  addBoxVisual(skyNet, 6.8, 0.22, 7.2, 10.6, loftY - 0.11, 12.2, warmWoodMat);
  addBoxVisual(skyNet, 0.1, 1.1, 7.2, 13.92, loftY + 0.55, 12.2, glassPaneMat);
  addBoxVisual(skyNet, 0.12, 0.07, 7.2, 13.92, loftY + 1.12, 12.2, amberGlowMat);
  // Cozy Bistro Balcony Tables, Lanterns & Sit Bench overlooking the intersection!
  addBoxVisual(skyNet, 0.65, 0.46, 2.4, 7.85, loftY + 0.23, 12.2, velvetSofaMat);
  addBoxVisual(skyNet, 1.1, 0.78, 1.1, 10.6, loftY + 0.39, 10.6, steelMat);
  addBoxVisual(skyNet, 1.1, 0.78, 1.1, 10.6, loftY + 0.39, 13.8, steelMat);
  for (const lz of [9.6, 12.2, 14.8]) {
    const lOrb = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.22, 8, 6)), amberGlowMat);
    lOrb.position.set(10.6, loftY + 2.8, lz);
    skyNet.add(lOrb);
  }
  addRoomWallColliders(solids.boxes, {
    minX: 7.2,
    maxX: 14.0,
    minZ: 8.55,
    maxZ: 15.85,
    minY: loftY,
    maxY: loftY + 1.3,
    thickness: 0.22,
    doors: [
      { side: 'north', center: 12.2, width: 2.3 },
      { side: 'west', center: 12.2, width: 2.4 },
      { side: 'south', center: 11.1, width: 2.5 },
    ],
  });

  // 4. South Lantern Sky-Bridge (SE Gekko 2F Terrace <-> SW Analog Ghost 2F Listening Balcony!)
  addBoxVisual(skyNet, 14.8, 0.22, 2.4, 0.0, loftY - 0.11, 12.2, warmWoodMat);
  addBoxVisual(skyNet, 14.8, 1.12, 0.08, 0.0, loftY + 0.56, 11.05, glassPaneMat);
  addBoxVisual(skyNet, 14.8, 1.12, 0.08, 0.0, loftY + 0.56, 13.35, glassPaneMat);
  addBoxVisual(skyNet, 14.8, 0.07, 0.1, 0.0, loftY + 1.14, 11.05, pinkGlowMat);
  addBoxVisual(skyNet, 14.8, 0.07, 0.1, 0.0, loftY + 1.14, 13.35, amberGlowMat);
  addBoxVisual(skyNet, 2.2, 0.45, 0.6, 0.0, loftY + 0.22, 12.9, velvetSofaMat);
  for (let bx = -5.5; bx <= 5.5; bx += 2.75) {
    const sl = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.2, 8, 6)), bx % 2 === 0 ? pinkGlowMat : amberGlowMat);
    sl.position.set(bx, loftY + 2.65, 12.2);
    skyNet.add(sl);
  }
  solids.boxes.push(
    { minX: -7.4, maxX: 7.4, minZ: 10.92, maxZ: 11.16, minY: loftY, maxY: loftY + 1.3 },
    { minX: -7.4, maxX: 7.4, minZ: 13.24, maxZ: 13.48, minY: loftY, maxY: loftY + 1.3 },
  );

  // 5. SW Analog Ghost 2F Rooftop Listening Balcony (X: -13.8..-7.2, Z: 8.6..15.8, Y = 4.4)
  addBoxVisual(skyNet, 6.8, 0.22, 7.2, -10.5, loftY - 0.11, 12.2, darkFabricMat);
  addBoxVisual(skyNet, 2.0, 0.2, 1.8, -13.3, loftY - 0.1, 7.85, steelMat);
  addBoxVisual(skyNet, 0.65, 0.48, 2.4, -8.1, loftY + 0.24, 12.2, velvetSofaMat); // Listening Sofa overlooking South avenue!
  addBoxVisual(skyNet, 1.6, 0.9, 1.1, -11.4, loftY + 0.45, 13.8, steelMat); // Rooftop tape deck & glowing CRT projector
  addBoxVisual(skyNet, 1.4, 0.6, 0.1, -11.4, loftY + 1.25, 14.3, pinkGlowMat);
  addRoomWallColliders(solids.boxes, {
    minX: -13.9,
    maxX: -7.15,
    minZ: 8.55,
    maxZ: 15.85,
    minY: loftY,
    maxY: loftY + 1.3,
    thickness: 0.22,
    doors: [
      { side: 'east', center: 12.2, width: 2.4 },
      { side: 'north', center: -13.1, width: 2.4 },
    ],
  });

  // 5B. NEW: West Neon Sky-Overpass (SW Analog 2F Landing <-> NW Deckard 2F Landing across West Boulevard!)
  //     Completes the unbroken 360° elevated 2F city promenade over the Electro-Trolley tracks!
  addBoxVisual(skyNet, 2.2, 0.22, 13.8, -13.3, loftY - 0.11, 0.45, steelMat);
  // Seamless connector deck into NW 2F stair landing (X: -14.4..-12.2, Z: -7.65..-6.15)
  addBoxVisual(skyNet, 2.2, 0.2, 1.6, -13.3, loftY - 0.1, -6.9, steelMat);
  addBoxVisual(skyNet, 0.08, 1.12, 13.8, -14.35, loftY + 0.56, 0.45, glassPaneMat);
  addBoxVisual(skyNet, 0.08, 1.12, 13.8, -12.25, loftY + 0.56, 0.45, glassPaneMat);
  addBoxVisual(skyNet, 0.1, 0.07, 13.8, -14.35, loftY + 1.14, 0.45, cyanGlowMat);
  addBoxVisual(skyNet, 0.1, 0.07, 13.8, -12.25, loftY + 1.14, 0.45, amberGlowMat);
  // Overhead illuminated Neo-Tokyo sky-arch ribs & warm hanging lanterns along West Overpass
  for (const az of [-4.2, 0.4, 5.0]) {
    addBoxVisual(skyNet, 2.3, 0.12, 0.14, -13.3, loftY + 3.05, az, steelMat);
    addBoxVisual(skyNet, 0.1, 3.0, 0.12, -14.35, loftY + 1.5, az, steelMat);
    addBoxVisual(skyNet, 0.1, 3.0, 0.12, -12.25, loftY + 1.5, az, steelMat);
    const orb = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.18, 8, 6)), az === 0.4 ? amberGlowMat : cyanGlowMat);
    orb.position.set(-13.3, loftY + 2.72, az);
    skyNet.add(orb);
  }
  // Scenic Overpass Trolley-Watch Bench facing East toward the intersection!
  addBoxVisual(skyNet, 0.52, 0.45, 2.0, -13.95, loftY + 0.22, 0.4, warmWoodMat);
  solids.boxes.push(
    { minX: -14.48, maxX: -14.22, minZ: -6.4, maxZ: 7.3, minY: loftY, maxY: loftY + 1.3 },
    { minX: -12.38, maxX: -12.12, minZ: -6.4, maxZ: 7.3, minY: loftY, maxY: loftY + 1.3 },
  );

  // 6. Render the 2 New Connector Stair Ramps (STAIR_RAMPS[9]: SW Stair & STAIR_RAMPS[10]: Gekko 2F -> Spire 2F Ramp!)
  const extraRamps = STAIR_RAMPS.slice(9);
  for (let idx = 0; idx < extraRamps.length; idx++) {
    const r = extraRamps[idx];
    const stepCount = idx === 0 ? 14 : 8;
    const spanX = r.maxX - r.minX;
    const spanZ = r.maxZ - r.minZ;
    const rcx = (r.minX + r.maxX) * 0.5;
    const rcz = (r.minZ + r.maxZ) * 0.5;
    const gMat = idx === 0 ? pinkGlowMat : emeraldGlowMat;
    for (let i = 0; i < stepCount; i++) {
      const t = (i + 0.5) / stepCount;
      const sy = r.startY + (r.endY - r.startY) * t;
      if (r.axis === 'x') {
        const sx = r.startCoord + (r.endCoord - r.startCoord) * t;
        const tw = Math.abs(r.endCoord - r.startCoord) / stepCount + 0.06;
        addBoxVisual(skyNet, tw, 0.14, spanZ - 0.12, sx, sy - 0.07, rcz, steelMat);
        addBoxVisual(skyNet, 0.05, 0.04, spanZ - 0.18, sx + Math.sign(r.startCoord - r.endCoord) * (tw * 0.44), sy, rcz, gMat);
      } else {
        const sz = r.startCoord + (r.endCoord - r.startCoord) * t;
        const td = Math.abs(r.endCoord - r.startCoord) / stepCount + 0.06;
        addBoxVisual(skyNet, spanX - 0.12, 0.14, td, rcx, sy - 0.07, sz, glassPaneMat);
        addBoxVisual(skyNet, spanX - 0.18, 0.04, 0.05, rcx, sy, sz + Math.sign(r.startCoord - r.endCoord) * (td * 0.44), gMat);
      }
    }
  }
  if (signAtlas) {
    signAtlas.addSignMesh(skyNet, {
      width: 256,
      height: 84,
      bg: '#180822',
      border: '#f472b6',
      accent: '#fde047',
      style: 'wayfinder',
      lines: [
        { text: '▲ 2F SKY-BRIDGE LOOP', color: '#f472b6', size: 20, y: 30 },
        { text: 'WEST OVERPASS & 7F SPIRE', color: '#fde047', size: 15, y: 60 },
      ],
    }, { worldW: 1.95, worldH: 0.68, x: -7.15, y: 2.35, z: 7.15, emissive: 1.25, flickerAmt: 0.12 });

    signAtlas.addSignMesh(skyNet, {
      width: 256,
      height: 84,
      bg: '#061c14',
      border: '#34d399',
      accent: '#fde047',
      style: 'cloud-nine',
      icon: 'moon-cloud',
      lines: [
        { text: '▲ TO 7F CLOUD NINE', color: '#fde047', size: 20, y: 30 },
        { text: 'SPIRE 2F MOSS BALCONY', color: '#34d399', size: 16, y: 60 },
      ],
    }, { worldW: 2.1, worldH: 0.72, x: 11.1, y: loftY + 2.45, z: 15.75, emissive: 1.3, flickerAmt: 0.08 });
  } else {
    const swStairTex = makeSignTex(res, 256, 84, '#180822', '#f472b6', [
      { text: '▲ 2F SKY-BRIDGE LOOP', color: '#f472b6', size: 20, y: 30 },
      { text: 'WEST OVERPASS & 7F SPIRE', color: '#fde047', size: 15, y: 60 },
    ], sScale);
    const swStairSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.95, 0.68)), res.mat(new THREE.MeshBasicMaterial({ map: swStairTex, side: THREE.DoubleSide })));
    swStairSign.position.set(-7.15, 2.35, 7.15);
    skyNet.add(swStairSign);

    const spireRampTex = makeSignTex(res, 256, 84, '#061c14', '#34d399', [
      { text: '▲ TO 7F CLOUD NINE', color: '#fde047', size: 20, y: 30 },
      { text: 'SPIRE 2F MOSS BALCONY', color: '#34d399', size: 16, y: 60 },
    ], sScale);
    const spireRampSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(2.1, 0.72)), res.mat(new THREE.MeshBasicMaterial({ map: spireRampTex, side: THREE.DoubleSide })));
    spireRampSign.position.set(11.1, loftY + 2.45, 15.75);
    skyNet.add(spireRampSign);
  }
  const skyNetSkipMats = signAtlas ? new Set<THREE.Material>([signAtlas.material]) : undefined;
  mergeStaticMeshesInGroup(skyNet, res, { skipMaterials: skyNetSkipMats, foldSolidColors: true });

  // =========================================================================
  // 5. LIVING ANIMATED WINDOWS ON SURROUNDING MEGABUILDING TOWERS!
  // =========================================================================
  interface WindowScene {
    silhouette: THREE.Mesh;
    tvGlow: THREE.Mesh;
    baseX: number;
    baseZ: number;
    axis: 'x' | 'z';
    phase: number;
    speed: number;
  }
  const windowScenes: WindowScene[] = [];
  const winCount = perf.isIPhone ? 8 : 16;
  const winSpecs: Array<{ x: number; y: number; z: number; rotY: number; warm: string; tv: string }> = [
    { x: -15.55, y: 12.2, z: -13.2, rotY: Math.PI / 2, warm: '#f59e0b', tv: '#22d3ee' },
    { x: -15.55, y: 16.4, z: -16.8, rotY: Math.PI / 2, warm: '#fb7185', tv: '#a78bfa' },
    { x: -15.55, y: 20.6, z: -14.2, rotY: Math.PI / 2, warm: '#fde047', tv: '#38bdf8' },
    { x: 15.55, y: 12.6, z: -14.8, rotY: -Math.PI / 2, warm: '#22d3ee', tv: '#f472b6' },
    { x: 15.55, y: 17.0, z: -18.2, rotY: -Math.PI / 2, warm: '#f59e0b', tv: '#34d399' },
    { x: -14.75, y: 11.8, z: 13.2, rotY: Math.PI / 2, warm: '#f472b6', tv: '#22d3ee' },
    { x: -14.75, y: 16.2, z: 16.5, rotY: Math.PI / 2, warm: '#fbbf24', tv: '#38bdf8' },
    { x: 14.75, y: 12.0, z: 13.5, rotY: -Math.PI / 2, warm: '#fde047', tv: '#fb7185' },
    { x: 14.75, y: 16.6, z: 16.8, rotY: -Math.PI / 2, warm: '#38bdf8', tv: '#f59e0b' },
    { x: -19.5, y: 14.0, z: -9.15, rotY: 0, warm: '#f59e0b', tv: '#22d3ee' },
    { x: -23.2, y: 18.2, z: -9.15, rotY: 0, warm: '#f472b6', tv: '#fde047' },
    { x: 19.6, y: 14.2, z: -10.55, rotY: 0, warm: '#34d399', tv: '#38bdf8' },
    { x: -18.8, y: 14.0, z: 8.95, rotY: Math.PI, warm: '#fb7185', tv: '#22d3ee' },
    { x: 18.8, y: 14.5, z: 8.95, rotY: Math.PI, warm: '#fde047', tv: '#a78bfa' },
    { x: -15.55, y: 24.4, z: -15.2, rotY: Math.PI / 2, warm: '#38bdf8', tv: '#f472b6' },
    { x: 14.75, y: 22.8, z: 14.8, rotY: -Math.PI / 2, warm: '#fbbf24', tv: '#22d3ee' },
  ];
  const silMat = res.mat(new THREE.MeshBasicMaterial({ color: '#090d16' }));
  const silGeo = res.geo(new THREE.CapsuleGeometry(0.18, 0.72, 4, 6));
  const winBoxGeo = res.geo(new THREE.PlaneGeometry(2.3, 1.55));

  for (let i = 0; i < Math.min(winCount, winSpecs.length); i++) {
    const w = winSpecs[i];
    const wg = new THREE.Group();
    wg.position.set(w.x, w.y, w.z);
    wg.rotation.y = w.rotY;

    const backMat = res.mat(new THREE.MeshBasicMaterial({ color: w.warm, transparent: true, opacity: 0.72 }));
    const back = new THREE.Mesh(winBoxGeo, backMat);
    wg.add(back);

    const tvMat = res.mat(new THREE.MeshBasicMaterial({
      color: w.tv,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    const tvGlow = new THREE.Mesh(winBoxGeo, tvMat);
    tvGlow.position.z = 0.04;
    wg.add(tvGlow);

    // Animated apartment resident silhouette moving across the glowing window!
    const sil = new THREE.Mesh(silGeo, silMat);
    sil.position.set(0, -0.18, 0.06);
    wg.add(sil);

    // Window frame mullion bar
    const mullion = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.08, 1.6, 0.12)), steelMat);
    mullion.position.z = 0.1;
    wg.add(mullion);

    root.add(wg);
    windowScenes.push({
      silhouette: sil,
      tvGlow,
      baseX: 0,
      baseZ: 0.06,
      axis: 'x',
      phase: rand() * Math.PI * 2,
      speed: 0.45 + rand() * 0.55,
    });
  }

  // =========================================================================
  // 6. GTA 6 / BLADE RUNNER HOVERING POLICE SPINNER DRONE WITH SEARCHLIGHT!
  // =========================================================================
  const spinner = new THREE.Group();
  spinner.name = 'sector-9-patrol-spinner';
  addBoxVisual(spinner, 2.8, 0.65, 1.35, 0, 0, 0, steelMat);
  addBoxVisual(spinner, 1.4, 0.36, 1.1, 0.15, 0.42, 0, glassPaneMat);
  const strobeRed = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.14, 8, 6)), pinkGlowMat);
  strobeRed.position.set(0.3, 0.68, -0.35);
  const strobeBlue = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.14, 8, 6)), cyanGlowMat);
  strobeBlue.position.set(0.3, 0.68, 0.35);
  const searchConeMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#e0f2fe',
    map: res.tex(createVolumetricConeTex()),
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const searchCone = new THREE.Mesh(res.geo(new THREE.ConeGeometry(3.2, 13.5, 18, 1, true)), searchConeMat);
  searchCone.position.set(0.6, -6.9, 0);
  searchCone.rotation.z = 0.22;
  spinner.add(strobeRed, strobeBlue, searchCone);
  root.add(spinner);

  // =========================================================================
  // 7. SOLID INANIMATE GTA STREET CLUTTER (Dumpsters, Crates, Bike Rack, Kiosk)
  // =========================================================================
  const props: Array<{ x: number; z: number; w: number; h: number; d: number; col: THREE.Material; accent?: THREE.Material }> = [
    // Alleyway Dumpster behind SW corner
    { x: -13.8, z: 7.4, w: 1.6, h: 1.15, d: 1.05, col: steelMat, accent: emeraldGlowMat },
    // Stacked Cyber-Cargo Crates outside SE Gekko Mart
    { x: 13.6, z: 7.5, w: 1.1, h: 0.95, d: 1.1, col: concreteMat, accent: amberGlowMat },
    // Rain-Splashed Neon Newspaper Kiosk on SW corner (cleanly south of Golden Fox alcove!)
    { x: -5.9, z: 10.1, w: 0.95, h: 1.55, d: 0.72, col: steelMat, accent: pinkGlowMat },
    // Illuminated Street Planter Box on SE corner
    { x: 5.9, z: 7.6, w: 1.2, h: 0.65, d: 0.9, col: concreteMat, accent: emeraldGlowMat },
    // Crosswalk Utility Transformer Box on NE sidewalk
    { x: 13.6, z: -7.2, w: 1.1, h: 1.45, d: 0.85, col: steelMat, accent: cyanGlowMat },
  ];
  for (const p of props) {
    const py = stationHeight(p.x, p.z);
    addBoxVisual(root, p.w, p.h, p.d, p.x, py + p.h * 0.5, p.z, p.col);
    if (p.accent) {
      addBoxVisual(root, p.w + 0.04, 0.08, p.d + 0.04, p.x, py + p.h - 0.14, p.z, p.accent);
    }
    solids.boxes.push({
      minX: p.x - p.w * 0.5,
      maxX: p.x + p.w * 0.5,
      minZ: p.z - p.d * 0.5,
      maxZ: p.z + p.d * 0.5,
      minY: py,
      maxY: py + p.h + 0.1,
    });
  }

  // Batch all ~250 static stairs, 1F/2F/3F walls, furniture & sidewalk props by material + fold solid colors!
  const intSkipMats = new Set<THREE.Material>([signalBeamMat]);
  if (signAtlas) intSkipMats.add(signAtlas.material);
  mergeStaticMeshesInGroup(root, res, {
    skipObjects: new Set<THREE.Object3D>([
      ceilingFan,
      dishPivot,
      signalBeam,
      spinner,
      ...tankFish.map(f => f.mesh),
      ...windowScenes.map(ws => ws.silhouette),
      ...windowScenes.map(ws => ws.tvGlow),
    ]),
    skipMaterials: intSkipMats,
    foldSolidColors: true,
  });

  let signalPulse = 0;

  return {
    triggerSignalPulse() {
      signalPulse = 1.0;
    },
    getSignalPulse01() {
      return signalPulse;
    },
    update(dt: number, elapsed: number) {
      const safeDt = Math.min(dt, 0.1);
      if (signalPulse > 0) {
        signalPulse = Math.max(0, signalPulse - safeDt * 0.14);
      }

      // Spin Loft ceiling fan, Loft aquarium fish & 3F Pirate radar dish
      ceilingFan.rotation.y = elapsed * 2.2;
      dishPivot.rotation.y = elapsed * (0.65 + signalPulse * 3.5);
      signalBeamMat.opacity = 0.09 + signalPulse * 0.42 + Math.sin(elapsed * 4.0) * 0.025;
      signalBeam.scale.setScalar(1 + signalPulse * 0.45);

      for (const f of tankFish) {
        const a = elapsed * 1.1 + f.phase;
        f.mesh.position.set(
          -7.55 + Math.sin(a) * 0.72,
          loftY + 1.45 + Math.cos(a * 1.7) * 0.24,
          -14.68 + Math.cos(a) * 0.08,
        );
        f.mesh.rotation.y = Math.cos(a) > 0 ? 0 : Math.PI;
      }

      // Animate living residents & flickering TVs inside surrounding megabuilding windows
      for (const ws of windowScenes) {
        ws.silhouette.position.x = Math.sin(elapsed * ws.speed + ws.phase) * 0.76;
        ws.silhouette.position.y = -0.18 + Math.abs(Math.sin(elapsed * ws.speed * 3.0 + ws.phase)) * 0.06;
        const tvMat = ws.tvGlow.material as THREE.MeshBasicMaterial;
        tvMat.opacity = 0.14 + Math.max(0, Math.sin(elapsed * 5.2 + ws.phase * 3.1)) * 0.28;
      }

      // Patrol Spinner figure-8 flight & sweeping searchlight over Sector 9 intersection
      const t = elapsed * 0.24;
      const sx = Math.sin(t) * 14.5;
      const sz = Math.sin(t * 2.0) * 8.5;
      const sy = 14.8 + Math.sin(elapsed * 0.9) * 0.65;
      spinner.position.set(sx, sy, sz);
      const nextX = Math.sin(t + 0.05) * 14.5;
      const nextZ = Math.sin((t + 0.05) * 2.0) * 8.5;
      spinner.rotation.y = Math.atan2(nextX - sx, nextZ - sz) - Math.PI / 2;
      searchCone.rotation.x = Math.sin(elapsed * 0.95) * 0.35;
      strobeRed.visible = Math.floor(elapsed * 5) % 2 === 0;
      strobeBlue.visible = !strobeRed.visible;
    },
  };
}
