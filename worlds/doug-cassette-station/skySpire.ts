import * as THREE from 'three/webgpu';
import { breathe, seededRandom } from '@portalverse/core/rooms/kit';
import {
  SPIRE_CENTER,
  SPIRE_FLOORS,
  SPIRE_MAX_X,
  SPIRE_MAX_Z,
  SPIRE_MIN_X,
  SPIRE_MIN_Z,
  STAIR_RAMPS,
  addRoomWallColliders,
  stationHeight,
  type SolidBox,
  type SolidCylinder,
} from './terrain';
import type { BlenderAssetPack, ResourceBag } from './city';
import type { CityPbrMaterialPack } from './pbrMaterials';
import type { IPhonePerformanceProfile } from './iphoneMode';
import { buildCharacterModel, type CharacterPalette, type CharacterRig, type TalkableNpc } from './characters';
import type { CharacterInstancePool } from './characterPool';
import { createOrganicTailGeo } from './models';
import {
  buildInstancedGltfGroup,
  mergeStaticMeshesInGroup,
  type GltfInstanceCollector,
  type InstanceTransform,
} from './perfBatch';
import type { SignAtlasHandle } from './signAtlas';

export interface SkySpireHandle {
  npcs: TalkableNpc[];
  roofLights: THREE.PointLight[];
  getChillGlow: () => number;
  triggerCasinoSpin: () => string;
  triggerRooftopChill: () => void;
  update: (dt: number, elapsed: number, playerY?: number) => void;
}

function makeBiomeSign(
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
 * Builds TWO massive architectural expansions for Sector 9 Rain Corner:
 * 1. Outward City & Micro-Shop Extension filling the whole zone and dissolving smoothly
 *    into translucent glowing cyan/magenta wireframe polygon skyscrapers at the outer edges!
 * 2. THE STATIC SPIRE — the single tallest eclectic megatower reaching ~46m toward the Static Sky,
 *    with a crazy ground-floor Cyber-Casino and 6 weaving indoor & exterior balcony/fire-escape
 *    staircases climbing through 7 completely distinct living biomes (with people, animals, and
 *    tiny animated insects) up to the ultra-chill "Cloud Nine" Rooftop Sanctuary!
 */
export async function buildOuterCityAndStaticSpire(
  root: THREE.Group,
  res: ResourceBag,
  assets: BlenderAssetPack,
  solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] },
  perf: IPhonePerformanceProfile,
  pbr?: CityPbrMaterialPack,
  signAtlas?: SignAtlasHandle,
  gltfCollector?: GltfInstanceCollector,
  pool?: CharacterInstancePool,
): Promise<SkySpireHandle> {
  const rand = seededRandom(204999);
  const sScale = perf.signScale;
  const npcs: TalkableNpc[] = [];

  // Shared PBR & Emissive Materials (upgraded with offline-baked Normal + Roughness + Albedo maps!)
  const darkSteelMat = pbr ? pbr.steel : res.mat(new THREE.MeshStandardMaterial({ color: '#1b2232', roughness: 0.36, metalness: 0.8, envMapIntensity: 1.4 }));
  const rustyIronMat = res.mat(new THREE.MeshStandardMaterial({ color: '#3b2c2a', roughness: 0.62, metalness: 0.68 }));
  const concreteMat = pbr ? pbr.concrete : res.mat(new THREE.MeshStandardMaterial({ color: '#1e2536', roughness: 0.78 }));
  const casinoCarpetMat = res.mat(new THREE.MeshStandardMaterial({ color: '#5b0e26', roughness: 0.85 }));
  const goldMat = res.mat(new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.24, metalness: 0.9, envMapIntensity: 1.6 }));
  const cedarMat = pbr ? pbr.wood : res.mat(new THREE.MeshStandardMaterial({ color: '#4a2c1c', roughness: 0.56 }));
  const tatamiMat = res.mat(new THREE.MeshStandardMaterial({ color: '#6b6d3c', roughness: 0.86 }));
  const mossMat = res.mat(new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.84, emissive: '#065f46', emissiveIntensity: 0.35 }));
  const libraryIndigoMat = res.mat(new THREE.MeshStandardMaterial({ color: '#17153b', roughness: 0.74 }));
  const glassMat = res.mat(new THREE.MeshStandardMaterial({ color: '#93c5fd', transparent: true, opacity: 0.22, roughness: 0.1, side: THREE.DoubleSide }));
  const chromeMat = res.mat(new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.16, metalness: 0.92, envMapIntensity: 1.6 }));
  await breathe();

  const cyanGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#a5f3fc', emissive: '#22d3ee', emissiveIntensity: 2.2 }));
  const pinkGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fbcfe8', emissive: '#f43f5e', emissiveIntensity: 2.2 }));
  const goldGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 2.3 }));
  const emeraldGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#a7f3d0', emissive: '#10b981', emissiveIntensity: 2.1 }));
  const violetGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#ddd6fe', emissive: '#a855f7', emissiveIntensity: 2.1 }));
  const blossomGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fbcfe8', emissive: '#f472b6', emissiveIntensity: 1.4 }));
  const warmBulbGlow = res.mat(new THREE.MeshBasicMaterial({ color: '#fde68a' }));

  const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(res.geo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // =========================================================================
  // PART A: EXTENDED OUTWARD MULTI-STORY SHOPS & POLYGON-FADING OUTER SKYLINE
  // =========================================================================
  // 1. Mid-ring WALK-IN furnished street micro-shops (real open doorways, solid perimeter walls & themed interiors!)
  const extraShops: Array<{
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    title: string;
    sub: string;
    c1: string;
    c2: string;
    face: 'N' | 'S' | 'E' | 'W';
    kind: 'laundry' | 'umbrella' | 'tattoo' | 'pod' | 'izakaya' | 'vinyl' | 'bonsai' | 'drone';
  }> = [
    // Flanking South Pedestrian Avenue (West side opposite Static Spire)
    { x: -10.4, z: 22.4, w: 6.2, h: 8.4, d: 7.4, title: '洗濯 CYBER LAUNDRY', sub: 'WALK IN • 24H WASH', c1: '#38bdf8', c2: '#e0f2fe', face: 'E', kind: 'laundry' },
    { x: -10.4, z: 30.2, w: 6.0, h: 7.2, d: 5.8, title: '傘屋 UMBRELLA FIX', sub: 'WALK IN • NEON RIBS', c1: '#f472b6', c2: '#fde047', face: 'E', kind: 'umbrella' },
    // Flanking North Pedestrian Avenue toward Exit Portal
    { x: -10.4, z: -22.2, w: 6.2, h: 9.2, d: 6.6, title: '刺青 KOI INK', sub: 'WALK IN • BIO TATTOO', c1: '#fb7185', c2: '#22d3ee', face: 'E', kind: 'tattoo' },
    { x: 10.6, z: -23.4, w: 6.2, h: 8.8, d: 6.4, title: '旅館 POD HOTEL 09', sub: 'WALK IN • SLEEP PODS', c1: '#fde047', c2: '#34d399', face: 'W', kind: 'pod' },
    // Extending East-West Boulevard Outward (all open walk-in street interiors!)
    { x: -20.5, z: -9.8, w: 6.4, h: 6.4, d: 5.4, title: '居酒屋 SYNTH IZAKAYA', sub: 'WALK IN • YAKITORI', c1: '#f59e0b', c2: '#fb7185', face: 'S', kind: 'izakaya' },
    { x: 20.5, z: -9.8, w: 6.4, h: 6.8, d: 5.4, title: '音響 LO-FI VINYL', sub: 'WALK IN • TAPES', c1: '#a855f7', c2: '#22d3ee', face: 'S', kind: 'vinyl' },
    { x: -20.5, z: 9.8, w: 6.4, h: 6.2, d: 5.4, title: '植物 BONSAI BIO-LAB', sub: 'WALK IN • GLOW MOSS', c1: '#34d399', c2: '#fde047', face: 'N', kind: 'bonsai' },
    { x: 20.5, z: 9.8, w: 6.4, h: 6.6, d: 5.4, title: '部品 DRONE PARTS', sub: 'WALK IN • GYRO LAB', c1: '#22d3ee', c2: '#f472b6', face: 'N', kind: 'drone' },
  ];

  const extraShopsGroup = new THREE.Group();
  extraShopsGroup.name = 'sector-9-outer-micro-shops';
  root.add(extraShopsGroup);

  for (const sh of extraShops) {
    const sy = stationHeight(sh.x, sh.z);
    const hw = sh.w * 0.5;
    const hd = sh.d * 0.5;
    const wallH = 3.8;
    const upperH = Math.max(1.2, sh.h - wallH);
    const shopGlow = res.mat(new THREE.MeshBasicMaterial({ color: sh.c1 }));
    const floorMat = res.mat(new THREE.MeshStandardMaterial({ color: '#141a2a', roughness: 0.55 }));

    // Walk-in ground room shell: floor, ceiling/upper story block, 3 solid back/side walls & split doorway front!
    addBox(extraShopsGroup, sh.w - 0.1, 0.08, sh.d - 0.1, sh.x, sy + 0.04, sh.z, floorMat);
    addBox(extraShopsGroup, sh.w, upperH, sh.d, sh.x, sy + wallH + upperH * 0.5, sh.z, concreteMat);
    // Warm glowing interior ceiling light strip
    addBox(extraShopsGroup, sh.w * 0.55, 0.07, 0.24, sh.x, sy + wallH - 0.14, sh.z, shopGlow);

    const doorSide: 'north' | 'south' | 'east' | 'west' =
      sh.face === 'N' ? 'north' : sh.face === 'S' ? 'south' : sh.face === 'E' ? 'east' : 'west';

    if (sh.face !== 'N') addBox(extraShopsGroup, sh.w, wallH, 0.24, sh.x, sy + wallH * 0.5, sh.z - hd + 0.12, concreteMat);
    if (sh.face !== 'S') addBox(extraShopsGroup, sh.w, wallH, 0.24, sh.x, sy + wallH * 0.5, sh.z + hd - 0.12, concreteMat);
    if (sh.face !== 'W') addBox(extraShopsGroup, 0.24, wallH, sh.d, sh.x - hw + 0.12, sy + wallH * 0.5, sh.z, concreteMat);
    if (sh.face !== 'E') addBox(extraShopsGroup, 0.24, wallH, sh.d, sh.x + hw - 0.12, sy + wallH * 0.5, sh.z, concreteMat);

    // Split front wall around wide 2.5m glowing open doorway!
    const doorW = 2.5;
    if (sh.face === 'E' || sh.face === 'W') {
      const fx = sh.face === 'E' ? sh.x + hw - 0.12 : sh.x - hw + 0.12;
      const wing = Math.max(0.4, (sh.d - doorW) * 0.5);
      addBox(extraShopsGroup, 0.24, wallH, wing, fx, sy + wallH * 0.5, sh.z - hd + wing * 0.5, concreteMat);
      addBox(extraShopsGroup, 0.24, wallH, wing, fx, sy + wallH * 0.5, sh.z + hd - wing * 0.5, concreteMat);
      addBox(extraShopsGroup, 0.28, 0.08, doorW, fx, sy + 2.85, sh.z, shopGlow);
    } else {
      const fz = sh.face === 'S' ? sh.z + hd - 0.12 : sh.z - hd + 0.12;
      const wing = Math.max(0.4, (sh.w - doorW) * 0.5);
      addBox(extraShopsGroup, wing, wallH, 0.24, sh.x - hw + wing * 0.5, sy + wallH * 0.5, fz, concreteMat);
      addBox(extraShopsGroup, wing, wallH, 0.24, sh.x + hw - wing * 0.5, sy + wallH * 0.5, fz, concreteMat);
      addBox(extraShopsGroup, doorW, 0.08, 0.28, sh.x, sy + 2.85, fz, shopGlow);
    }

    // Distinct Interior Micro-Environment Props inside EACH shop!
    const bx = sh.face === 'E' ? sh.x - hw + 1.0 : sh.face === 'W' ? sh.x + hw - 1.0 : sh.x;
    const bz = sh.face === 'S' ? sh.z - hd + 1.0 : sh.face === 'N' ? sh.z + hd - 1.0 : sh.z;
    if (sh.kind === 'laundry') {
      for (let d = -1; d <= 1; d++) {
        addBox(extraShopsGroup, 0.9, 1.15, 1.05, bx, sy + 0.58, sh.z + d * 1.35, chromeMat);
        const drum = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.32, 0.06, 6, 12).rotateY(Math.PI / 2)), cyanGlow);
        drum.position.set(bx + 0.48, sy + 0.64, sh.z + d * 1.35);
        extraShopsGroup.add(drum);
      }
    } else if (sh.kind === 'umbrella') {
      addBox(extraShopsGroup, 0.9, 0.88, 2.8, bx, sy + 0.44, sh.z, cedarMat);
      for (let u = -1; u <= 1; u++) {
        const canopy = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.52, 0.22, 8, 1, true)), u === 0 ? pinkGlow : cyanGlow);
        canopy.position.set(sh.x, sy + 2.55, sh.z + u * 1.3);
        extraShopsGroup.add(canopy);
      }
    } else if (sh.kind === 'tattoo') {
      addBox(extraShopsGroup, 1.4, 0.55, 0.85, sh.x - 0.4, sy + 0.32, sh.z, darkSteelMat);
      addBox(extraShopsGroup, 0.16, 1.8, 3.2, bx - 0.2, sy + 1.7, sh.z, pinkGlow);
    } else if (sh.kind === 'pod') {
      for (let p = -1; p <= 1; p++) {
        addBox(extraShopsGroup, 1.2, 0.95, 1.35, bx, sy + 0.55, sh.z + p * 1.55, darkSteelMat);
        addBox(extraShopsGroup, 1.2, 0.95, 1.35, bx, sy + 1.75, sh.z + p * 1.55, darkSteelMat);
        addBox(extraShopsGroup, 0.08, 0.5, 0.9, bx - 0.62, sy + 1.75, sh.z + p * 1.55, goldGlow);
      }
    } else if (sh.kind === 'izakaya') {
      addBox(extraShopsGroup, 3.8, 0.95, 0.85, sh.x, sy + 0.48, bz + 0.4, cedarMat);
      addBox(extraShopsGroup, 2.4, 0.12, 0.4, sh.x, sy + 1.0, bz + 0.4, goldGlow);
    } else if (sh.kind === 'vinyl') {
      addBox(extraShopsGroup, 3.6, 0.9, 0.9, sh.x, sy + 0.45, bz + 0.4, cedarMat);
      const disc = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 12)), violetGlow);
      disc.position.set(sh.x, sy + 0.94, bz + 0.4);
      extraShopsGroup.add(disc);
    } else if (sh.kind === 'bonsai') {
      addBox(extraShopsGroup, 3.4, 0.82, 1.0, sh.x, sy + 0.41, bz - 0.4, concreteMat);
      const tree = new THREE.Mesh(res.geo(new THREE.IcosahedronGeometry(0.55, 1)), emeraldGlow);
      tree.position.set(sh.x, sy + 1.38, bz - 0.4);
      extraShopsGroup.add(tree);
    } else {
      addBox(extraShopsGroup, 3.4, 0.88, 0.95, sh.x, sy + 0.44, bz - 0.4, darkSteelMat);
      const chassis = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.45, 0.07, 6, 12).rotateX(Math.PI / 2)), cyanGlow);
      chassis.position.set(sh.x, sy + 1.45, bz - 0.4);
      extraShopsGroup.add(chassis);
    }

    // Glowing Street Signboard above doorway (packed into SignAtlas!)
    const sxSign = sh.face === 'E' ? sh.x + hw + 0.08 : sh.face === 'W' ? sh.x - hw - 0.08 : sh.x;
    const szSign = sh.face === 'S' ? sh.z + hd + 0.08 : sh.face === 'N' ? sh.z - hd - 0.08 : sh.z;
    const syRot = sh.face === 'E' ? Math.PI / 2 : sh.face === 'W' ? -Math.PI / 2 : sh.face === 'N' ? Math.PI : 0;
    if (signAtlas) {
      signAtlas.addSignMesh(extraShopsGroup, {
        width: 256,
        height: 96,
        bg: '#0b1020',
        border: sh.c1,
        accent: sh.c2,
        style: 'neon-marquee',
        lines: [
          { text: sh.title, color: sh.c1, size: 22, y: 34 },
          { text: sh.sub, color: sh.c2, size: 15, y: 68 },
        ],
      }, { worldW: 4.2, worldH: 1.4, x: sxSign, y: sy + 4.2, z: szSign, ry: syRot, emissive: 1.25, flickerAmt: 0.22 });
    } else {
      const signTex = makeBiomeSign(res, 256, 96, '#0b1020', sh.c1, [
        { text: sh.title, color: sh.c1, size: 22, y: 34 },
        { text: sh.sub, color: sh.c2, size: 15, y: 68 },
      ], sScale);
      const signMesh = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(4.2, 1.4)), res.mat(new THREE.MeshBasicMaterial({ map: signTex })));
      signMesh.position.set(sxSign, sy + 4.2, szSign);
      signMesh.rotation.y = syRot;
      extraShopsGroup.add(signMesh);
    }

    // Solid perimeter walls with open doorway on Ground Floor + solid upper-story block!
    addRoomWallColliders(solids.boxes, {
      minX: sh.x - hw,
      maxX: sh.x + hw,
      minZ: sh.z - hd,
      maxZ: sh.z + hd,
      minY: 0,
      maxY: sy + wallH,
      thickness: 0.28,
      doors: [{ side: doorSide, center: sh.face === 'E' || sh.face === 'W' ? sh.z : sh.x, width: doorW }],
    });
    solids.boxes.push({
      minX: sh.x - hw,
      maxX: sh.x + hw,
      minZ: sh.z - hd,
      maxZ: sh.z + hd,
      minY: sy + wallH,
      maxY: sy + sh.h,
    });
  }
  mergeStaticMeshesInGroup(extraShopsGroup, res, {
    skipMaterials: signAtlas ? new Set<THREE.Material>([signAtlas.material]) : undefined,
    foldSolidColors: true,
  });

  // 2. Outer Polygon-Fading Skyline filling the entire zone perimeter!
  // Solid buildings fade progressively into translucent glowing cyan/magenta wireframe polygons at the edges!
  const outerBuildings: Array<{ x: number; z: number; w: number; h: number; d: number; wireCol: string }> = [
    // East & West boulevard canyon extending out to X = ±44 (dissolving into polygons past Block 32!)
    { x: -29.5, z: -10.5, w: 7.5, h: 19, d: 7.5, wireCol: '#22d3ee' },
    { x: -29.5, z: 10.5, w: 7.5, h: 21, d: 7.5, wireCol: '#f472b6' },
    { x: 29.5, z: -10.5, w: 7.5, h: 20, d: 7.5, wireCol: '#22d3ee' },
    { x: 29.5, z: 10.5, w: 7.5, h: 18, d: 7.5, wireCol: '#f59e0b' },
    { x: -39.0, z: -11.0, w: 8.5, h: 26, d: 8.5, wireCol: '#22d3ee' },
    { x: -39.0, z: 11.0, w: 8.5, h: 24, d: 8.5, wireCol: '#a855f7' },
    { x: 39.0, z: -11.0, w: 8.5, h: 25, d: 8.5, wireCol: '#22d3ee' },
    { x: 39.0, z: 11.0, w: 8.5, h: 23, d: 8.5, wireCol: '#f43f5e' },
    // Far North & South skyline framing the entrance/exit portals (leaving |X| < 6 clear!)
    { x: -19.5, z: -27.5, w: 9.0, h: 24, d: 8.0, wireCol: '#22d3ee' },
    { x: 19.5, z: -27.5, w: 9.0, h: 26, d: 8.0, wireCol: '#f472b6' },
    { x: -19.5, z: 29.5, w: 9.0, h: 22, d: 8.0, wireCol: '#38bdf8' },
    { x: 25.0, z: 29.5, w: 8.5, h: 25, d: 8.5, wireCol: '#f472b6' },
    { x: -31.0, z: -26.5, w: 9.5, h: 30, d: 9.5, wireCol: '#a855f7' },
    { x: 31.0, z: -26.5, w: 9.5, h: 28, d: 9.5, wireCol: '#22d3ee' },
    { x: -31.0, z: 27.5, w: 9.5, h: 27, d: 9.5, wireCol: '#f43f5e' },
    { x: 34.0, z: 24.0, w: 9.0, h: 29, d: 9.0, wireCol: '#22d3ee' },
    // Distant phantom wireframe monoliths right at the edge of the static mist
    { x: -46.0, z: -20.0, w: 10, h: 34, d: 10, wireCol: '#22d3ee' },
    { x: -46.0, z: 20.0, w: 10, h: 31, d: 10, wireCol: '#f472b6' },
    { x: 46.0, z: -20.0, w: 10, h: 33, d: 10, wireCol: '#22d3ee' },
    { x: 46.0, z: 20.0, w: 10, h: 30, d: 10, wireCol: '#a855f7' },
  ];

  const outerCount = perf.isIPhone ? 12 : outerBuildings.length;
  const outerTenementTransforms: InstanceTransform[] = [];
  const outerTowerTransforms: InstanceTransform[] = [];
  const sharedWireBoxGeo = res.geo(new THREE.BoxGeometry(1, 1, 1, 2, 4, 2));
  // Render ALL 20 outer polygon-dissolve wireframe monoliths in 1 SINGLE InstancedMesh draw call!
  const sharedOuterWireMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#ffffff',
    wireframe: true,
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const outerWireInst = new THREE.InstancedMesh(sharedWireBoxGeo, sharedOuterWireMat, outerCount);
  outerWireInst.frustumCulled = false;
  outerWireInst.matrixAutoUpdate = false;
  const outerDummy = new THREE.Object3D();
  const outerColorTmp = new THREE.Color();

  for (let i = 0; i < outerCount; i++) {
    const ob = outerBuildings[i];
    const dist = Math.hypot(ob.x, ob.z);
    // Smooth polygon-dissolve transition from solid Blender megastructures -> ghostly wireframe polygons at Block 32!
    const fadeT = Math.max(0, Math.min(1, (dist - 24) / 20));
    const solidOp = Math.max(0, 1 - fadeT * 1.1);
    const wireIntensity = Math.min(1.0, 0.35 + fadeT * 0.85);

    if (solidOp > 0.12) {
      if (ob.h >= 24) {
        outerTowerTransforms.push({
          x: ob.x,
          y: 0,
          z: ob.z,
          ry: (i % 4) * (Math.PI / 2),
          sx: ob.w / 11.2,
          sy: ob.h / 26.0,
          sz: ob.d / 11.2,
        });
      } else {
        outerTenementTransforms.push({
          x: ob.x,
          y: 0,
          z: ob.z,
          ry: (i % 4) * (Math.PI / 2),
          sx: ob.w / 8.0,
          sy: ob.h / 17.5,
          sz: ob.d / 8.0,
        });
      }
    }

    outerDummy.position.set(ob.x, ob.h * 0.5, ob.z);
    outerDummy.rotation.set(0, 0, 0);
    outerDummy.scale.set(ob.w * 1.03, ob.h * 1.03, ob.d * 1.03);
    outerDummy.updateMatrix();
    outerWireInst.setMatrixAt(i, outerDummy.matrix);
    outerColorTmp.set(ob.wireCol).multiplyScalar(wireIntensity);
    outerWireInst.setColorAt(i, outerColorTmp);

    if (dist < 35) {
      solids.boxes.push({
        minX: ob.x - ob.w * 0.5,
        maxX: ob.x + ob.w * 0.5,
        minZ: ob.z - ob.d * 0.5,
        maxZ: ob.z + ob.d * 0.5,
        minY: 0,
        maxY: ob.h,
      });
    }
  }
  outerWireInst.instanceMatrix.needsUpdate = true;
  if (outerWireInst.instanceColor) outerWireInst.instanceColor.needsUpdate = true;
  outerWireInst.updateMatrix();
  root.add(outerWireInst);

  if (gltfCollector) {
    gltfCollector.hiveTenement.push(...outerTenementTransforms);
    gltfCollector.tower.push(...outerTowerTransforms);
  } else {
    root.add(buildInstancedGltfGroup(assets.hiveTenement.scene, outerTenementTransforms, 'outer-dissolve-tenements'));
    root.add(buildInstancedGltfGroup(assets.tower.scene, outerTowerTransforms, 'outer-dissolve-ziggurats'));
  }
  await breathe();

  // =========================================================================
  // PART B: THE STATIC SPIRE — TALLEST ECLECTIC 7-BIOME MEGASPIRAL TOWER!
  //         (1F Crazy Casino -> 6 Weaving Indoor/Outdoor Stairs -> 7F Chill Rooftop!)
  // =========================================================================
  const spire = new THREE.Group();
  spire.name = 'static-spire-megatower';
  root.add(spire);

  const cx = SPIRE_CENTER.x;
  const cz = SPIRE_CENTER.z;
  const tails = {
    foxTail: res.geo(createOrganicTailGeo(0.76, 0.12, 0.9)),
    catTail: res.geo(createOrganicTailGeo(0.68, 0.048, 1.2)),
    wolfTail: res.geo(createOrganicTailGeo(0.58, 0.105, 0.5)),
  };

  interface SpireSim {
    rig: CharacterRig;
    plumbob: THREE.Mesh;
    baseX: number;
    baseY: number;
    baseZ: number;
    wanderR: number;
    phase: number;
    mode: 'deal' | 'water' | 'tea' | 'weld' | 'read' | 'sketch' | 'chill';
  }
  const spireSims: SpireSim[] = [];
  const plumbobGeo = res.geo(new THREE.OctahedronGeometry(0.11, 0));
  plumbobGeo.scale(0.65, 1.35, 0.65);

  const addSpireSim = (spec: {
    id: string;
    name: string;
    role: string;
    speciesLabel: string;
    palette: CharacterPalette;
    x: number;
    y: number;
    z: number;
    yaw: number;
    wanderR: number;
    plumbobCol: string;
    mode: SpireSim['mode'];
    routine: string;
    lines: string[];
  }) => {
    const rig = buildCharacterModel(res, assets, tails, spec.palette, false, pool);
    rig.umbrella.visible = false;
    rig.group.position.set(spec.x, spec.y, spec.z);
    rig.group.rotation.y = spec.yaw;
    const pb = new THREE.Mesh(plumbobGeo, res.mat(new THREE.MeshBasicMaterial({ color: spec.plumbobCol, transparent: true, opacity: 0.9 })));
    pb.position.set(0, 2.28, 0);
    rig.group.add(pb);
    spire.add(rig.group);
    spireSims.push({
      rig,
      plumbob: pb,
      baseX: spec.x,
      baseY: spec.y,
      baseZ: spec.z,
      wanderR: spec.wanderR,
      phase: spireSims.length * 1.37,
      mode: spec.mode,
    });
    npcs.push({
      id: spec.id,
      name: spec.name,
      role: spec.role,
      speciesLabel: spec.speciesLabel,
      getPosition: () => rig.group.position,
      getRoutine: () => spec.routine,
      lines: spec.lines,
    });
  };

  // Helper to build all 6 Weaving Static Spire Staircases (indices 3..8 of STAIR_RAMPS)
  const spireRamps = STAIR_RAMPS.slice(3, 9);
  const stairStyles: Array<{ treadMat: THREE.Material; edgeMat: THREE.Material; label: string; sub: string; col: string }> = [
    { treadMat: casinoCarpetMat, edgeMat: goldGlow, label: '▲ 2F MOSS BALCONY', sub: 'FIREFLIES & FROGS', col: '#fde047' },
    { treadMat: rustyIronMat, edgeMat: emeraldGlow, label: '▲ 3F TEAHOUSE', sub: 'KOI POND & CATS', col: '#34d399' },
    { treadMat: cedarMat, edgeMat: pinkGlow, label: '▲ 4F PIGEON ROOST', sub: 'CLOCKWORK DRONES', col: '#fb7185' },
    { treadMat: darkSteelMat, edgeMat: cyanGlow, label: '▲ 5F VINYL LIBRARY', sub: 'MIDNIGHT RECORDS', col: '#22d3ee' },
    { treadMat: chromeMat, edgeMat: violetGlow, label: '▲ 6F CLOUD BRIDGE', sub: 'BONSAI & BUTTERFLIES', col: '#a855f7' },
    { treadMat: cedarMat, edgeMat: goldGlow, label: '▲ 7F CLOUD NINE', sub: 'CHILL ROOFTOP DECK', col: '#fde047' },
  ];

  for (let idx = 0; idx < spireRamps.length; idx++) {
    const r = spireRamps[idx];
    const st = stairStyles[idx];
    const steps = 18;
    const spanX = r.maxX - r.minX;
    const spanZ = r.maxZ - r.minZ;
    const rcx = (r.minX + r.maxX) * 0.5;
    const rcz = (r.minZ + r.maxZ) * 0.5;

    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sy = r.startY + (r.endY - r.startY) * t;
      if (r.axis === 'x') {
        const sx = r.startCoord + (r.endCoord - r.startCoord) * t;
        const tw = Math.abs(r.endCoord - r.startCoord) / steps + 0.06;
        addBox(spire, tw, 0.16, spanZ - 0.14, sx, sy - 0.08, rcz, st.treadMat);
        addBox(spire, 0.05, 0.04, spanZ - 0.2, sx + Math.sign(r.startCoord - r.endCoord) * (tw * 0.44), sy, rcz, st.edgeMat);
      } else {
        const sz = r.startCoord + (r.endCoord - r.startCoord) * t;
        const td = Math.abs(r.endCoord - r.startCoord) / steps + 0.06;
        addBox(spire, spanX - 0.14, 0.16, td, rcx, sy - 0.08, sz, st.treadMat);
        addBox(spire, spanX - 0.2, 0.04, 0.05, rcx, sy, sz + Math.sign(r.startCoord - r.endCoord) * (td * 0.44), st.edgeMat);
      }
    }

    // Sloped Handrail + Solid Safety Rail on the outer drop side of each exterior staircase
    const midY = (r.startY + r.endY) * 0.5 + 0.96;
    const rise = r.endY - r.startY;
    const run = Math.abs(r.endCoord - r.startCoord);
    const diag = Math.hypot(run, rise);
    const slope = Math.atan2(rise, run);
    if (r.axis === 'x') {
      const outerZ = idx === 1 ? r.maxZ - 0.06 : idx === 3 ? r.minZ + 0.06 : r.maxZ - 0.06;
      const rail = new THREE.Mesh(res.geo(new THREE.BoxGeometry(diag, 0.08, 0.08)), chromeMat);
      rail.position.set((r.startCoord + r.endCoord) * 0.5, midY, outerZ);
      rail.rotation.z = r.endCoord < r.startCoord ? -slope : slope;
      spire.add(rail);
      if (idx === 1 || idx === 3) {
        solids.boxes.push({
          minX: Math.min(r.startCoord, r.endCoord),
          maxX: Math.max(r.startCoord, r.endCoord),
          minZ: outerZ - 0.12,
          maxZ: outerZ + 0.12,
          minY: r.startY,
          maxY: r.endY + 1.15,
        });
      }
    } else {
      const outerX = idx === 2 ? r.maxX - 0.06 : r.minX + 0.06;
      const rail = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.08, 0.08, diag)), chromeMat);
      rail.position.set(outerX, midY, (r.startCoord + r.endCoord) * 0.5);
      rail.rotation.x = r.endCoord > r.startCoord ? -slope : slope;
      spire.add(rail);
      solids.boxes.push({
        minX: outerX - 0.12,
        maxX: outerX + 0.12,
        minZ: Math.min(r.startCoord, r.endCoord),
        maxZ: Math.max(r.startCoord, r.endCoord),
        minY: r.startY,
        maxY: r.endY + 1.15,
      });
    }

    // Glowing Wayfinding Sign right at the foot of each flight!
    const wxSign = r.axis === 'x' ? r.startCoord : rcx;
    const wySign = r.startY + 2.35;
    const wzSign = r.axis === 'z' ? r.startCoord : rcz;
    if (signAtlas) {
      signAtlas.addSignMesh(spire, {
        width: 256,
        height: 84,
        bg: '#090e1c',
        border: st.col,
        accent: st.col,
        style: idx === 5 ? 'cloud-nine' : 'wayfinder',
        icon: idx === 5 ? 'moon-cloud' : 'none',
        lines: [
          { text: st.label, color: st.col, size: 20, y: 30 },
          { text: st.sub, color: '#e2e8f0', size: 15, y: 60 },
        ],
      }, { worldW: 1.7, worldH: 0.58, x: wxSign, y: wySign, z: wzSign, ry: r.axis === 'z' ? Math.PI / 2 : 0, emissive: 1.25, flickerAmt: 0.1 });
    } else {
      const wTex = makeBiomeSign(res, 256, 84, '#090e1c', st.col, [
        { text: st.label, color: st.col, size: 20, y: 30 },
        { text: st.sub, color: '#e2e8f0', size: 15, y: 60 },
      ], sScale);
      const wSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.7, 0.58)), res.mat(new THREE.MeshBasicMaterial({ map: wTex, side: THREE.DoubleSide })));
      wSign.position.set(wxSign, wySign, wzSign);
      if (r.axis === 'z') wSign.rotation.y = Math.PI / 2;
      spire.add(wSign);
    }
  }

  // =========================================================================
  // FLOOR 1 (Y = 0.14): 🎰 LUCKY STATIC CASINO (The Crazy Entry Biome!)
  // =========================================================================
  const y1 = SPIRE_FLOORS[0];
  addBox(spire, 10.0, 0.14, 10.0, cx, y1 - 0.04, cz, casinoCarpetMat);
  // Solid Perimeter Walls with Wide Blazing Casino Archway on West Pedestrian Avenue (X = 6.4, Z in [20.6, 24.2])
  addBox(spire, 10.0, 6.0, 0.28, cx, y1 + 3.0, SPIRE_MIN_Z, concreteMat); // North
  addBox(spire, 10.0, 6.0, 0.28, cx, y1 + 3.0, SPIRE_MAX_Z, concreteMat); // South
  addBox(spire, 0.28, 6.0, 10.0, SPIRE_MAX_X, y1 + 3.0, cz, concreteMat); // East
  addBox(spire, 0.28, 6.0, 3.2, SPIRE_MIN_X, y1 + 3.0, 19.0, concreteMat); // West North wing
  addBox(spire, 0.28, 6.0, 3.2, SPIRE_MIN_X, y1 + 3.0, 25.8, concreteMat); // West South wing
  addBox(spire, 0.34, 2.2, 3.8, SPIRE_MIN_X, y1 + 4.9, 22.4, concreteMat); // Arch lintel
  addBox(spire, 0.4, 0.16, 3.8, SPIRE_MIN_X, y1 + 3.82, 22.4, goldGlow);
  addRoomWallColliders(solids.boxes, {
    minX: SPIRE_MIN_X - 0.14,
    maxX: SPIRE_MAX_X + 0.14,
    minZ: SPIRE_MIN_Z - 0.14,
    maxZ: SPIRE_MAX_Z + 0.14,
    minY: 0,
    maxY: y1 + 6.0,
    thickness: 0.32,
    doors: [{ side: 'west', center: 22.4, width: 3.4 }],
  });

  // Giant Blazing Casino Entrance Marquee facing the South Entrance & Pedestrian Avenue!
  if (signAtlas) {
    signAtlas.addSignMesh(spire, {
      width: 512,
      height: 160,
      bg: '#2a0512',
      border: '#f59e0b',
      accent: '#fb7185',
      style: 'neon-marquee',
      icon: 'casino',
      lines: [
        { text: '★ LUCKY STATIC CASINO ★', color: '#fde047', size: 32, y: 54 },
        { text: 'WALK IN • STAIRS TO 7F CLOUD NINE ▲', color: '#fb7185', size: 21, y: 112 },
      ],
    }, { worldW: 6.8, worldH: 2.0, x: SPIRE_MIN_X - 0.25, y: y1 + 4.9, z: cz, ry: -Math.PI / 2, emissive: 1.4, flickerAmt: 0.16 });
  } else {
    const casinoMarqueeTex = makeBiomeSign(res, 512, 160, '#2a0512', '#f59e0b', [
      { text: '★ LUCKY STATIC CASINO ★', color: '#fde047', size: 34, y: 54 },
      { text: 'WALK IN • STAIRS TO 7F SKY ROOFTOP ▲', color: '#fb7185', size: 22, y: 112 },
    ], sScale);
    const casinoMarquee = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(6.8, 2.0)), res.mat(new THREE.MeshBasicMaterial({ map: casinoMarqueeTex })));
    casinoMarquee.position.set(SPIRE_MIN_X - 0.25, y1 + 4.9, cz);
    casinoMarquee.rotation.y = -Math.PI / 2;
    spire.add(casinoMarquee);
  }

  // Spinning Neon Jackpot Wheel inside Casino + Glowing Chandelier
  const jackpotWheel = new THREE.Group();
  jackpotWheel.position.set(SPIRE_MAX_X - 0.3, y1 + 3.6, cz);
  const wheelRing = new THREE.Mesh(res.geo(new THREE.TorusGeometry(1.35, 0.12, 10, 24)), goldGlow);
  wheelRing.rotation.y = Math.PI / 2;
  jackpotWheel.add(wheelRing);
  for (let s = 0; s < 8; s++) {
    const spoke = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.08, 2.6, 0.1)), s % 2 === 0 ? pinkGlow : cyanGlow);
    spoke.rotation.x = (s * Math.PI) / 4;
    jackpotWheel.add(spoke);
  }
  spire.add(jackpotWheel);

  // Central Emerald Holographic Roulette Table + 6 Glowing Cyber-Slot Machines along South Wall
  const rouletteBase = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(1.45, 1.25, 0.92, 16)), cedarMat);
  rouletteBase.position.set(cx, y1 + 0.46, cz + 0.6);
  const rouletteFelt = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(1.32, 1.32, 0.08, 16)), emeraldGlow);
  rouletteFelt.position.set(cx, y1 + 0.95, cz + 0.6);
  const rouletteSpinner = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.55, 0.07, 8, 16).rotateX(Math.PI / 2)), goldGlow);
  rouletteSpinner.position.set(cx, y1 + 1.05, cz + 0.6);
  spire.add(rouletteBase, rouletteFelt, rouletteSpinner);
  solids.cylinders.push({ x: cx, z: cz + 0.6, radius: 1.5, minY: 0, maxY: y1 + 1.3 });

  const slotReels: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const sx = SPIRE_MIN_X + 1.4 + i * 1.45;
    const sz = SPIRE_MAX_Z - 0.85;
    addBox(spire, 0.95, 2.1, 0.8, sx, y1 + 1.05, sz, darkSteelMat);
    const reel = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.76, 0.56, 0.08)), i % 2 === 0 ? goldGlow : pinkGlow);
    reel.position.set(sx, y1 + 1.38, sz - 0.42);
    spire.add(reel);
    slotReels.push(reel);
  }
  solids.boxes.push({ minX: SPIRE_MIN_X + 0.8, maxX: SPIRE_MAX_X - 0.8, minZ: SPIRE_MAX_Z - 1.35, maxZ: SPIRE_MAX_Z, minY: 0, maxY: y1 + 2.3 });

  addSpireSim({
    id: 'spire-midas',
    name: 'Midas',
    role: '1F Lucky Static Casino Dealer',
    speciesLabel: 'Kitsune High-Roller',
    palette: { species: 'kitsune-hybrid', skin: '#f3d2bc', jacket: '#7f1d1d', accent: '#fde047', pants: '#18181b', hair: '#fbbf24', wireColor: '#fde047' },
    x: cx + 1.8,
    y: y1,
    z: cz + 0.6,
    yaw: -Math.PI / 2,
    wanderR: 0.4,
    plumbobCol: '#fde047',
    mode: 'deal',
    routine: '🎰 Spinning neon roulette chips & welcoming climbers',
    lines: [
      'Welcome to Lucky Static Casino! Bet a memory chip or follow the glowing crimson stairs on the north wall all the way up to Cloud Nine!',
      'Seven whole floors of wild biomes stacked straight to the dead-channel sky — moss fireflies, a koi teahouse, cyber-pigeons, vinyl library, cloud bridge, and the chillest rooftop alive.',
    ],
  });
  addSpireSim({
    id: 'spire-roxy',
    name: 'Roxy-8',
    role: '1F Casino Slot Shark',
    speciesLabel: 'Future-Punk Gambler',
    palette: { species: 'future-punk', skin: '#e8c4b0', jacket: '#4c1d95', accent: '#f43f5e', pants: '#0f172a', hair: '#22d3ee', wireColor: '#f43f5e' },
    x: cx - 1.4,
    y: y1,
    z: SPIRE_MAX_Z - 2.0,
    yaw: 0,
    wanderR: 0.7,
    plumbobCol: '#f472b6',
    mode: 'deal',
    routine: '🎲 Playing neon slots under the spinning jackpot wheel',
    lines: [
      'Triple-static pays a thousand credits! Press [T] or tap 🎰 Spin if you feel lucky.',
      'Careful on the 2nd-floor exterior fire escape — the view down to the neon street will make your knees buzz!',
    ],
  });

  // =========================================================================
  // FLOOR 2 (Y = 6.4): 🌿 MOSS & FIREFLY TERRARIUM BALCONY (Insects & Frogs!)
  // =========================================================================
  const y2 = SPIRE_FLOORS[1];
  // Main floor + S1 top landing bridge + West/South exterior cantilevered mossy balcony!
  addBox(spire, 10.0, 0.24, 8.2, cx, y2 - 0.12, cz + 0.9, mossMat);
  addBox(spire, 2.4, 0.22, 2.2, 6.6, y2 - 0.11, 18.5, cedarMat); // Clean top landing bridge from S1 Casino stairs!
  addBox(spire, 1.8, 0.22, 11.6, 5.6, y2 - 0.11, cz + 0.8, cedarMat); // West mossy balcony
  addBox(spire, 11.6, 0.22, 1.6, cx - 0.8, y2 - 0.11, 28.2, rustyIronMat); // South fire-escape landing
  // Glass & moss safety railings on West balcony + South-West corner landing
  addBox(spire, 0.1, 1.05, 11.6, 4.82, y2 + 0.52, cz + 0.8, glassMat);
  addBox(spire, 0.14, 0.08, 11.6, 4.82, y2 + 1.08, cz + 0.8, emeraldGlow);
  addBox(spire, 2.6, 1.05, 0.1, 6.1, y2 + 0.52, 28.95, glassMat);
  addBox(spire, 2.6, 0.08, 0.14, 6.1, y2 + 1.08, 28.95, emeraldGlow);
  solids.boxes.push(
    { minX: 4.7, maxX: 4.95, minZ: 17.4, maxZ: 29.05, minY: y2, maxY: y2 + 1.3 },
    { minX: 4.7, maxX: 7.4, minZ: 28.88, maxZ: 29.12, minY: y2, maxY: y2 + 1.3 },
  );

  // Open-air terrarium interior walls (North has wide entry from SE Gekko 2F Sky-Ramp! West open to balcony, South open to flat S2 landing!)
  addBox(spire, 3.6, 5.8, 0.24, 8.2, y2 + 2.9, SPIRE_MIN_Z, concreteMat);
  addBox(spire, 3.8, 5.8, 0.24, 14.5, y2 + 2.9, SPIRE_MIN_Z, concreteMat);
  addBox(spire, 2.8, 0.1, 0.28, 11.2, y2 + 2.95, SPIRE_MIN_Z, emeraldGlow);
  addBox(spire, 0.24, 5.8, 10.0, SPIRE_MAX_X, y2 + 2.9, cz, concreteMat);
  // Glowing Emerald Arch Frame over South exit to S2 Fire Escape!
  addBox(spire, 2.8, 0.12, 0.28, 6.4, y2 + 2.9, SPIRE_MAX_Z, emeraldGlow);
  // Sit-able Moss Balcony Overlook Bench on West Edge
  addBox(spire, 0.6, 0.45, 2.2, 5.45, y2 + 0.22, cz, cedarMat);
  addRoomWallColliders(solids.boxes, {
    minX: SPIRE_MIN_X - 0.12,
    maxX: SPIRE_MAX_X + 0.12,
    minZ: SPIRE_MIN_Z - 0.12,
    maxZ: SPIRE_MAX_Z + 0.12,
    minY: y2,
    maxY: y2 + 5.8,
    thickness: 0.26,
    doors: [
      { side: 'west', center: 22.4, width: 9.2 },
      { side: 'south', center: 6.4, width: 2.8 },
      { side: 'north', center: 11.2, width: 2.8 },
    ],
  });

  // Glowing Moss Planters, Neon Rain Fountain & 2 Hopping Emerald Cyber-Frogs!
  const fountain = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(1.1, 1.3, 0.65, 14)), concreteMat);
  fountain.position.set(cx + 0.8, y2 + 0.32, cz);
  const fountainWater = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.95, 0.95, 0.1, 14)), cyanGlow);
  fountainWater.position.set(cx + 0.8, y2 + 0.66, cz);
  spire.add(fountain, fountainWater);
  solids.cylinders.push({ x: cx + 0.8, z: cz, radius: 1.35, minY: y2, maxY: y2 + 1.0 });

  for (let m = 0; m < 6; m++) {
    const mx = 7.6 + (m % 3) * 3.0;
    const mz = 20.4 + Math.floor(m / 3) * 4.4;
    const fern = new THREE.Mesh(res.geo(new THREE.DodecahedronGeometry(0.55 + (m % 2) * 0.2, 0)), mossMat);
    fern.position.set(mx, y2 + 0.45, mz);
    spire.add(fern);
  }
  const cyberFrogs: Array<{ mesh: THREE.Mesh; bx: number; bz: number; phase: number }> = [];
  const frogGeo = res.geo(new THREE.SphereGeometry(0.14, 8, 6));
  frogGeo.scale(1.2, 0.75, 1.3);
  for (let f = 0; f < 2; f++) {
    const fm = new THREE.Mesh(frogGeo, emeraldGlow);
    spire.add(fm);
    cyberFrogs.push({ mesh: fm, bx: cx + (f === 0 ? -0.4 : 1.9), bz: cz + (f === 0 ? 1.1 : -1.0), phase: f * 3.1 });
  }

  addSpireSim({
    id: 'spire-fern',
    name: 'Fern',
    role: '2F Moss & Firefly Botanist',
    speciesLabel: 'Okami Terrarium Keeper',
    palette: { species: 'okami-hybrid', skin: '#e2bc9c', jacket: '#14532d', accent: '#34d399', pants: '#1e293b', hair: '#a7f3d0', wireColor: '#34d399' },
    x: cx - 1.6,
    y: y2,
    z: cz + 0.8,
    yaw: Math.PI / 2,
    wanderR: 1.0,
    plumbobCol: '#34d399',
    mode: 'water',
    routine: '🌿 Tending bioluminescent moss, baobab sprouts & cyber-frogs',
    lines: [
      'Watch where you step — my glowing cyber-frogs love hopping around the rain fountain, and I have to pull tiny baobab sprouts every morning before they crack the spire!',
      'Head out the glowing emerald South archway onto the fire escape landing to climb up into Oba-san\'s 3rd-floor Kowloon Lantern Teahouse.',
    ],
  });

  // =========================================================================
  // FLOOR 3 (Y = 12.6): 🏮 KOWLOON PAPER-LANTERN TEAHOUSE & KOI POND (Cats & Fish!)
  // =========================================================================
  const y3 = SPIRE_FLOORS[2];
  addBox(spire, 10.0, 0.24, 10.0, cx, y3 - 0.12, cz, tatamiMat);
  addBox(spire, 2.0, 0.22, 10.0, 17.2, y3 - 0.11, cz, cedarMat); // East balcony to S3 stair
  addBox(spire, 3.0, 0.22, 1.6, 15.2, y3 - 0.11, 28.2, cedarMat); // South landing from S2 fire escape
  // Exterior safety railings around 3F South arrival landing & East balcony corner!
  addBox(spire, 3.2, 1.05, 0.1, 15.6, y3 + 0.52, 28.95, cedarMat);
  addBox(spire, 0.1, 1.05, 3.6, 18.08, y3 + 0.52, 27.2, cedarMat);
  solids.boxes.push(
    { minX: 14.0, maxX: 18.18, minZ: 28.88, maxZ: 29.12, minY: y3, maxY: y3 + 1.3 },
    { minX: 17.98, maxX: 18.2, minZ: 25.4, maxZ: 29.1, minY: y3, maxY: y3 + 1.3 },
  );
  // Warm Wooden Walls with South Crimson Torii Doorway (from S2) & East Gallery Doorway (to S3)
  addBox(spire, 10.0, 5.8, 0.24, cx, y3 + 2.9, SPIRE_MIN_Z, cedarMat);
  addBox(spire, 0.24, 5.8, 10.0, SPIRE_MIN_X, y3 + 2.9, cz, cedarMat);
  // Illuminated Warm Paper Shoji Lattice Windows on 3F Teahouse exterior street-facing West wall!
  for (let w = 0; w < 3; w++) {
    const wz = SPIRE_MIN_Z + 2.0 + w * 3.0;
    addBox(spire, 0.3, 2.2, 1.8, SPIRE_MIN_X - 0.02, y3 + 2.6, wz, res.mat(new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.78 })));
    addBox(spire, 0.34, 2.26, 0.08, SPIRE_MIN_X - 0.03, y3 + 2.6, wz, cedarMat);
    addBox(spire, 0.34, 0.08, 1.86, SPIRE_MIN_X - 0.03, y3 + 2.6, wz, cedarMat);
  }
  addBox(spire, 0.3, 0.1, 10.2, SPIRE_MIN_X - 0.04, y3 + 5.65, cz, pinkGlow);
  addBox(spire, 7.2, 5.8, 0.24, 10.0, y3 + 2.9, SPIRE_MAX_Z, cedarMat);
  addBox(spire, 0.24, 5.8, 7.0, SPIRE_MAX_X, y3 + 2.9, 20.9, cedarMat);
  addBox(spire, 2.8, 0.18, 0.34, 15.0, y3 + 2.9, SPIRE_MAX_Z, pinkGlow); // Crimson torii lintel (entry)
  addBox(spire, 0.34, 0.18, 2.8, SPIRE_MAX_X, y3 + 2.9, 26.0, pinkGlow); // Glowing East exit lintel to S3!
  addRoomWallColliders(solids.boxes, {
    minX: SPIRE_MIN_X - 0.12,
    maxX: SPIRE_MAX_X + 0.12,
    minZ: SPIRE_MIN_Z - 0.12,
    maxZ: SPIRE_MAX_Z + 0.12,
    minY: y3,
    maxY: y3 + 5.8,
    thickness: 0.26,
    doors: [
      { side: 'south', center: 15.0, width: 2.6 },
      { side: 'east', center: 26.0, width: 2.6 },
    ],
  });

  // Sunken Glowing Koi Pond + 4 Animated Swimming Koi + Hanging Red Paper Lanterns + 3 Alley-Cats!
  const pondWater = new THREE.Mesh(res.geo(new THREE.BoxGeometry(3.8, 0.12, 3.4)), res.mat(new THREE.MeshBasicMaterial({ color: '#0891b2', transparent: true, opacity: 0.65 })));
  pondWater.position.set(cx - 0.6, y3 + 0.08, cz - 0.4);
  spire.add(pondWater);
  const teaKois: Array<{ mesh: THREE.Mesh; phase: number; r: number }> = [];
  const tKoiGeo = res.geo(new THREE.SphereGeometry(0.11, 8, 6));
  tKoiGeo.scale(0.6, 0.7, 2.2);
  for (let k = 0; k < 4; k++) {
    const km = new THREE.Mesh(tKoiGeo, k % 2 === 0 ? goldGlow : pinkGlow);
    spire.add(km);
    teaKois.push({ mesh: km, phase: k * 1.6, r: 0.65 + (k % 2) * 0.45 });
  }
  for (let l = 0; l < 5; l++) {
    const lantern = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.28, 10, 8)), l % 2 === 0 ? pinkGlow : goldGlow);
    lantern.scale.set(0.85, 1.2, 0.85);
    lantern.position.set(SPIRE_MIN_X + 1.8 + l * 1.6, y3 + 3.4, cz + (l % 2 === 0 ? -2.2 : 2.2));
    spire.add(lantern);
  }
  // 3 Curled-Up Alley-Cats with Animated Wagging Tails on Tatami Cushions!
  const teaCatTails: THREE.Mesh[] = [];
  const catColors = ['#f97316', '#1e293b', '#e2e8f0'];
  for (let c = 0; c < 3; c++) {
    const cg = new THREE.Group();
    cg.position.set(SPIRE_MIN_X + 1.5 + c * 2.2, y3 + 0.16, SPIRE_MIN_Z + 1.4);
    const cMat = res.mat(new THREE.MeshStandardMaterial({ color: catColors[c], roughness: 0.8 }));
    const body = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.2, 8, 6)), cMat);
    body.scale.set(1.2, 0.7, 1.0);
    const head = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.12, 8, 6)), cMat);
    head.position.set(0.18, 0.1, 0);
    const tail = new THREE.Mesh(res.geo(new THREE.CapsuleGeometry(0.025, 0.24, 4, 6)), cMat);
    tail.position.set(-0.22, 0.06, 0.08);
    tail.rotation.z = Math.PI / 2.2;
    cg.add(body, head, tail);
    spire.add(cg);
    teaCatTails.push(tail);
  }

  addSpireSim({
    id: 'spire-obasan',
    name: 'Oba-san',
    role: '3F Kowloon Lantern Teahouse Master',
    speciesLabel: 'Neko Tea Elder',
    palette: { species: 'neko-hybrid', skin: '#f0d4be', jacket: '#991b1b', accent: '#fde047', pants: '#1c1917', hair: '#e2e8f0', wireColor: '#fb7185' },
    x: cx + 2.2,
    y: y3,
    z: cz - 1.2,
    yaw: -Math.PI / 2,
    wanderR: 0.5,
    plumbobCol: '#fb7185',
    mode: 'tea',
    routine: '🍵 Pouring jasmine tea beside the koi pond & sleeping cats',
    lines: [
      'Sit by the koi pond and pet the cats — up here on Floor 3 the rain sounds like a lullaby.',
      'Step out the glowing East gallery doorway to climb into Gears\' Clockwork Pigeon Roost on Floor 4!',
    ],
  });

  // =========================================================================
  // FLOOR 4 (Y = 18.8): ⚙️ CLOCKWORK DRONE & PIGEON ROOST (Birds & Micro-Drones!)
  // =========================================================================
  const y4 = SPIRE_FLOORS[3];
  addBox(spire, 10.0, 0.24, 10.0, cx, y4 - 0.12, cz, darkSteelMat);
  addBox(spire, 1.8, 0.22, 10.0, 17.2, y4 - 0.11, cz, rustyIronMat); // East landing from S3
  addBox(spire, 10.2, 0.22, 1.6, cx, y4 - 0.11, 16.6, darkSteelMat); // North catwalk to S4 stair
  // Visible Industrial Safety Railings matching ALL 4F perimeter colliders (zero invisible walls!)
  addBox(spire, 0.14, 1.1, 10.0, SPIRE_MIN_X, y4 + 0.55, cz, rustyIronMat); // West rail
  addBox(spire, 10.0, 1.1, 0.14, cx, y4 + 0.55, SPIRE_MAX_Z, rustyIronMat); // South rail
  addBox(spire, 0.14, 1.1, 7.2, SPIRE_MAX_X, y4 + 0.55, 23.6, rustyIronMat); // East rail (open North of 20.0 for S3!)
  addBox(spire, 7.4, 1.1, 0.14, 10.1, y4 + 0.55, SPIRE_MIN_Z, rustyIronMat); // North rail (open East of 13.8 for S4!)
  // Glowing Cyan Wayfinding Doorway Portals on 4F East arrival & North exit!
  addBox(spire, 0.22, 0.1, 2.8, SPIRE_MAX_X, y4 + 2.8, 18.4, cyanGlow);
  addBox(spire, 2.8, 0.1, 0.22, 15.2, y4 + 2.8, SPIRE_MIN_Z, cyanGlow);
  // Exterior North-East landing corner safety rail so turning onto S4 never drops off!
  addBox(spire, 0.1, 1.05, 3.0, 18.08, y4 + 0.52, 17.4, rustyIronMat);
  addBox(spire, 2.8, 1.05, 0.1, 16.8, y4 + 0.52, 15.84, rustyIronMat);
  solids.boxes.push(
    { minX: 17.98, maxX: 18.2, minZ: 15.8, maxZ: 19.0, minY: y4, maxY: y4 + 1.3 },
    { minX: 15.4, maxX: 18.2, minZ: 15.72, maxZ: 15.96, minY: y4, maxY: y4 + 1.3 },
  );
  addRoomWallColliders(solids.boxes, {
    minX: SPIRE_MIN_X - 0.12,
    maxX: SPIRE_MAX_X + 0.12,
    minZ: SPIRE_MIN_Z - 0.12,
    maxZ: SPIRE_MAX_Z + 0.12,
    minY: y4,
    maxY: y4 + 1.4,
    thickness: 0.24,
    doors: [
      { side: 'east', center: 18.4, width: 2.8 },
      { side: 'north', center: 15.2, width: 2.8 },
    ],
  });
  // Giant Spinning Brass Gears + Crackling Copper Tesla Coil!
  const giantGearA = new THREE.Mesh(res.geo(new THREE.TorusGeometry(1.4, 0.16, 6, 12)), goldMat);
  giantGearA.position.set(SPIRE_MIN_X + 0.5, y4 + 2.4, cz);
  giantGearA.rotation.y = Math.PI / 2;
  const giantGearB = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.95, 0.13, 6, 10)), chromeMat);
  giantGearB.position.set(SPIRE_MIN_X + 0.65, y4 + 3.6, cz + 1.8);
  giantGearB.rotation.y = Math.PI / 2;
  const teslaCoil = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.28, 0.42, 2.4, 12)), goldMat);
  teslaCoil.position.set(cx, y4 + 1.2, cz);
  const teslaOrb = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.38, 12, 10)), cyanGlow);
  teslaOrb.position.set(cx, y4 + 2.65, cz);
  spire.add(giantGearA, giantGearB, teslaCoil, teslaOrb);
  solids.cylinders.push({ x: cx, z: cz, radius: 0.55, minY: y4, maxY: y4 + 2.8 });

  // 5 Animated Cyber-Pigeons bobbing on roost rails + 2 Buzzing Micro-Drones!
  const pigeons: Array<{ group: THREE.Group; bx: number; bz: number; phase: number }> = [];
  const pigeonMat = res.mat(new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.5, metalness: 0.4 }));
  for (let p = 0; p < 5; p++) {
    const pg = new THREE.Group();
    const pb = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.14, 7, 6)), pigeonMat);
    pb.scale.set(0.85, 0.9, 1.4);
    const ph = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.08, 6, 5)), cyanGlow);
    ph.position.set(0, 0.13, 0.14);
    pg.add(pb, ph);
    const bx = SPIRE_MIN_X + 1.4 + p * 1.8;
    const bz = SPIRE_MAX_Z - 1.2;
    pg.position.set(bx, y4 + 0.18, bz);
    spire.add(pg);
    pigeons.push({ group: pg, bx, bz, phase: p * 1.4 });
  }
  const microDrones: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  for (let d = 0; d < 2; d++) {
    const dm = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.18, 0)), d === 0 ? cyanGlow : goldGlow);
    spire.add(dm);
    microDrones.push({ mesh: dm, phase: d * Math.PI });
  }

  addSpireSim({
    id: 'spire-gears',
    name: 'Gears',
    role: '4F Clockwork Pigeon Tinker',
    speciesLabel: 'Future-Punk Machinist',
    palette: { species: 'future-punk', skin: '#d8ad8e', jacket: '#334155', accent: '#22d3ee', pants: '#0f172a', hair: '#f97316', wireColor: '#22d3ee' },
    x: cx + 1.6,
    y: y4,
    z: cz + 1.2,
    yaw: -Math.PI * 0.75,
    wanderR: 0.8,
    plumbobCol: '#22d3ee',
    mode: 'weld',
    routine: '⚙️ Tuning cyber-pigeons & brass clockwork drones',
    lines: [
      'My five cyber-pigeons carry dead-channel radio packets across every skyscraper in Sector 9!',
      'Take the glowing cyan North portal right behind me onto the bridge climbing into the 5th-floor Midnight Vinyl Library.',
    ],
  });

  // =========================================================================
  // FLOOR 5 (Y = 25.0): 💿 MIDNIGHT VINYL & FLOATING LIBRARY LOFT (Moths & Bookworms!)
  // =========================================================================
  const y5 = SPIRE_FLOORS[4];
  addBox(spire, 10.0, 0.24, 10.0, cx, y5 - 0.12, cz, libraryIndigoMat);
  addBox(spire, 3.0, 0.22, 1.6, 7.2, y5 - 0.11, 16.6, darkSteelMat); // North arrival from S4
  addBox(spire, 1.8, 0.22, 10.0, 5.6, y5 - 0.11, cz, darkSteelMat); // West catwalk to S5 stair
  // Exterior North-West arrival corner safety rails on 5F!
  addBox(spire, 3.2, 1.05, 0.1, 6.4, y5 + 0.52, 15.84, darkSteelMat);
  addBox(spire, 0.1, 1.05, 3.2, 4.82, y5 + 0.52, 17.4, darkSteelMat);
  solids.boxes.push(
    { minX: 4.72, maxX: 8.2, minZ: 15.72, maxZ: 15.96, minY: y5, maxY: y5 + 1.3 },
    { minX: 4.7, maxX: 4.95, minZ: 15.8, maxZ: 19.2, minY: y5, maxY: y5 + 1.3 },
  );
  // Cozy Warm Bookshelf Walls + Arched Cathedral Rain Windows!
  addBox(spire, 0.26, 5.8, 10.0, SPIRE_MAX_X, y5 + 2.9, cz, cedarMat);
  addBox(spire, 10.0, 5.8, 0.26, cx, y5 + 2.9, SPIRE_MAX_Z, cedarMat);
  addBox(spire, 6.8, 5.8, 0.26, 13.0, y5 + 2.9, SPIRE_MIN_Z, cedarMat);
  addBox(spire, 0.26, 5.8, 6.8, SPIRE_MIN_X, y5 + 2.9, 24.0, cedarMat);
  // Glowing Violet Doorway Lintels on 5F North arrival & West exit to S5!
  addBox(spire, 2.8, 0.12, 0.3, 7.8, y5 + 2.9, SPIRE_MIN_Z, violetGlow);
  addBox(spire, 0.3, 0.12, 2.8, SPIRE_MIN_X, y5 + 2.9, 18.8, violetGlow);
  // Glowing Indigo/Violet Cathedral Rain Windows on 5F Vinyl Library street-facing West wall!
  for (let w = 0; w < 2; w++) {
    const wz = 22.0 + w * 3.0;
    addBox(spire, 0.32, 3.2, 1.8, SPIRE_MIN_X - 0.02, y5 + 2.8, wz, res.mat(new THREE.MeshBasicMaterial({ color: '#c4b5fd', transparent: true, opacity: 0.72 })));
    addBox(spire, 0.36, 0.1, 1.9, SPIRE_MIN_X - 0.03, y5 + 4.45, wz, violetGlow);
  }
  addRoomWallColliders(solids.boxes, {
    minX: SPIRE_MIN_X - 0.12,
    maxX: SPIRE_MAX_X + 0.12,
    minZ: SPIRE_MIN_Z - 0.12,
    maxZ: SPIRE_MAX_Z + 0.12,
    minY: y5,
    maxY: y5 + 5.8,
    thickness: 0.26,
    doors: [
      { side: 'north', center: 7.8, width: 2.8 },
      { side: 'west', center: 18.8, width: 2.8 },
    ],
  });
  // Glowing Floor-to-Ceiling Bookshelf Strips + Giant Spinning Vinyl Turntable Centerpiece!
  for (let s = 0; s < 4; s++) {
    addBox(spire, 0.45, 0.08, 8.2, SPIRE_MAX_X - 0.35, y5 + 0.9 + s * 1.1, cz, s % 2 === 0 ? goldGlow : violetGlow);
  }
  const vinylPlinth = new THREE.Mesh(res.geo(new THREE.BoxGeometry(2.6, 0.85, 2.6)), cedarMat);
  vinylPlinth.position.set(cx + 0.4, y5 + 0.42, cz + 0.5);
  const vinylDisc = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(1.12, 1.12, 0.06, 20)), darkSteelMat);
  vinylDisc.position.set(cx + 0.4, y5 + 0.9, cz + 0.5);
  const vinylLabel = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 16)), pinkGlow);
  vinylLabel.position.set(cx + 0.4, y5 + 0.91, cz + 0.5);
  spire.add(vinylPlinth, vinylDisc, vinylLabel);
  solids.boxes.push({ minX: cx - 0.95, maxX: cx + 1.75, minZ: cz - 0.85, maxZ: cz + 1.85, minY: y5, maxY: y5 + 1.2 });

  addSpireSim({
    id: 'spire-sorav',
    name: 'Sora-V',
    role: '5F Midnight Vinyl Archivist',
    speciesLabel: 'Usagi Bookworm',
    palette: { species: 'usagi-hybrid', skin: '#f5d9c8', jacket: '#312e81', accent: '#a855f7', pants: '#0f172a', hair: '#fbcfe8', wireColor: '#a855f7' },
    x: cx - 1.8,
    y: y5,
    z: cz + 1.6,
    yaw: Math.PI / 4,
    wanderR: 0.7,
    plumbobCol: '#a855f7',
    mode: 'read',
    routine: '💿 Spinning 1982 ambient synth records amidst library moths',
    lines: [
      'Shh... listen closely to the spinning vinyl — it harmonizes right with the dead-channel static outside the glass.',
      'Head out the West doorway onto the cloud-edge stairs! You\'re only two floors below the Cloud Nine Rooftop!',
    ],
  });

  // =========================================================================
  // FLOOR 6 (Y = 31.2): ☁️ CLOUD-BREAKER BONSAI & BUTTERFLY BRIDGE (Mist Biome!)
  // =========================================================================
  const y6 = SPIRE_FLOORS[5];
  addBox(spire, 10.0, 0.24, 10.0, cx, y6 - 0.12, cz, chromeMat);
  addBox(spire, 1.8, 0.22, 10.0, 5.6, y6 - 0.11, cz, glassMat); // West arrival from S5
  // Safety guardrails on 6F West arrival corner + Open-Air Mist Terrace glass railings!
  addBox(spire, 0.1, 1.05, 3.4, 4.82, y6 + 0.52, 25.8, glassMat);
  addBox(spire, 1.8, 1.05, 0.1, 5.6, y6 + 0.52, 27.45, glassMat);
  solids.boxes.push(
    { minX: 4.7, maxX: 4.95, minZ: 24.0, maxZ: 27.55, minY: y6, maxY: y6 + 1.3 },
    { minX: 4.7, maxX: 6.6, minZ: 27.35, maxZ: 27.58, minY: y6, maxY: y6 + 1.3 },
  );
  addBox(spire, 10.0, 1.05, 0.1, cx, y6 + 0.52, SPIRE_MIN_Z, glassMat);
  addBox(spire, 0.1, 1.05, 10.0, SPIRE_MAX_X, y6 + 0.52, cz, glassMat);
  addBox(spire, 10.0, 0.08, 0.12, cx, y6 + 1.08, SPIRE_MIN_Z, blossomGlow);
  addBox(spire, 0.12, 0.08, 10.0, SPIRE_MAX_X, y6 + 1.08, cz, cyanGlow);
  // Glowing Golden Portal Arch marking the final Cedar Summit Stairway up to 7F Cloud Nine!
  addBox(spire, 0.16, 2.8, 0.16, 7.2, y6 + 1.4, 25.45, cedarMat);
  addBox(spire, 0.16, 2.8, 0.16, 7.2, y6 + 1.4, 27.35, cedarMat);
  addBox(spire, 0.22, 0.14, 2.1, 7.2, y6 + 2.84, 26.4, goldGlow);
  // Sit-able Cloud-Breaker Mist Bench overlooking the neon city!
  addBox(spire, 2.2, 0.45, 0.62, cx, y6 + 0.22, SPIRE_MIN_Z + 0.8, cedarMat);
  addRoomWallColliders(solids.boxes, {
    minX: SPIRE_MIN_X - 0.12,
    maxX: SPIRE_MAX_X + 0.12,
    minZ: SPIRE_MIN_Z - 0.12,
    maxZ: SPIRE_MAX_Z + 0.12,
    minY: y6,
    maxY: y6 + 1.4,
    thickness: 0.22,
    doors: [
      { side: 'west', center: 25.8, width: 3.0 },
    ],
  });
  for (const [bx, bz] of [[cx - 2.0, cz - 1.8], [cx + 2.4, cz - 1.2]] as const) {
    const trunk = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.18, 0.3, 2.2, 8)), cedarMat);
    trunk.position.set(bx, y6 + 1.1, bz);
    const canopyA = new THREE.Mesh(res.geo(new THREE.IcosahedronGeometry(1.15, 1)), blossomGlow);
    canopyA.position.set(bx, y6 + 2.5, bz);
    canopyA.scale.set(1.2, 0.65, 1.1);
    spire.add(trunk, canopyA);
    solids.cylinders.push({ x: bx, z: bz, radius: 0.45, minY: y6, maxY: y6 + 2.8 });
  }
  addSpireSim({
    id: 'spire-aoi',
    name: 'Aoi',
    role: '6F Cloud-Breaker Stargazer',
    speciesLabel: 'Kitsune Sky Artist',
    palette: { species: 'kitsune-hybrid', skin: '#f5d8c8', jacket: '#0f766e', accent: '#5eead4', pants: '#1e293b', hair: '#fbcfe8', wireColor: '#5eead4' },
    x: cx,
    y: y6,
    z: cz - 1.6,
    yaw: 0,
    wanderR: 0.8,
    plumbobCol: '#22d3ee',
    mode: 'sketch',
    routine: '🦋 Sketching glowing butterflies drifting through the rain clouds',
    lines: [
      'You made it right into the wispy rain-cloud layer! Look down — the whole neon street corner looks like a glowing circuit board.',
      'Step through that golden arch behind you — one last warm cedar stairway leads straight onto the Cloud Nine Chill Rooftop Lounge!',
    ],
  });

  // =========================================================================
  // FLOOR 7 SUMMIT (Y = 37.4): 🌙 CLOUD NINE SUPER CHILL ROOFTOP DECK!
  // =========================================================================
  const y7 = SPIRE_FLOORS[6];
  // Expansive warm cedar boardwalk overhanging the spire (clean stair opening at South-East X: 14.2..15.6, Z: 25.4..27.4)
  addBox(spire, 12.0, 0.28, 9.0, cx, y7 - 0.14, cz - 1.4, cedarMat);
  addBox(spire, 8.8, 0.28, 3.0, cx - 1.6, y7 - 0.14, 26.8, cedarMat);
  addBox(spire, 2.2, 0.28, 3.0, 16.4, y7 - 0.14, 26.8, cedarMat);
  // Subtle illuminated brass arrival threshold strip on 7F summit right where S6 emerges!
  addBox(spire, 1.9, 0.05, 0.16, 15.1, y7 + 0.03, 25.35, goldGlow);

  // Crystal-Clear Glass Wind-Screens & Warm Cedar Perimeter Railings (360° Panoramic View!)
  addBox(spire, 12.0, 1.1, 0.1, cx, y7 + 0.55, 16.45, glassMat);
  addBox(spire, 12.0, 1.1, 0.1, cx, y7 + 0.55, 28.35, glassMat);
  addBox(spire, 0.1, 1.1, 12.0, 5.45, y7 + 0.55, cz, glassMat);
  addBox(spire, 0.1, 1.1, 12.0, 17.35, y7 + 0.55, cz, glassMat);
  addRoomWallColliders(solids.boxes, {
    minX: 5.38,
    maxX: 17.42,
    minZ: 16.38,
    maxZ: 28.42,
    minY: y7,
    maxY: y7 + 1.4,
    thickness: 0.22,
  });

  // Overhead Timber Pergola Crisscrossed with Warm Golden Edison String Lights!
  const pergolaPosts: Array<[number, number]> = [[6.4, 17.6], [16.4, 17.6], [6.4, 27.2], [16.4, 27.2]];
  for (const [px, pz] of pergolaPosts) {
    addBox(spire, 0.24, 3.6, 0.24, px, y7 + 1.8, pz, cedarMat);
    solids.cylinders.push({ x: px, z: pz, radius: 0.2, minY: y7, maxY: y7 + 3.6 });
  }
  addBox(spire, 10.4, 0.18, 0.18, cx, y7 + 3.55, 17.6, cedarMat);
  addBox(spire, 10.4, 0.18, 0.18, cx, y7 + 3.55, 27.2, cedarMat);
  addBox(spire, 0.18, 0.18, 9.8, 6.4, y7 + 3.55, cz, cedarMat);
  addBox(spire, 0.18, 0.18, 9.8, 16.4, y7 + 3.55, cz, cedarMat);
  // Warm Edison String-Light Bulbs draped across the rooftop pergola!
  const bulbGeo = res.geo(new THREE.SphereGeometry(0.085, 6, 5));
  for (let b = 0; b < 18; b++) {
    const t = b / 17;
    const bx = 6.6 + t * 9.6;
    const sag = Math.sin(t * Math.PI) * 0.42;
    const b1 = new THREE.Mesh(bulbGeo, warmBulbGlow);
    b1.position.set(bx, y7 + 3.45 - sag, 18.8 + t * 7.2);
    const b2 = new THREE.Mesh(bulbGeo, warmBulbGlow);
    b2.position.set(bx, y7 + 3.45 - sag, 26.0 - t * 7.2);
    spire.add(b1, b2);
  }

  // Towering Rooftop Static-Sky Spire Crown Antenna reaching ~47m straight toward the Static Sky!
  const crownMast = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.14, 0.28, 9.5, 10)), chromeMat);
  crownMast.position.set(6.4, y7 + 4.75, 17.6);
  const crownHalo = new THREE.Mesh(res.geo(new THREE.TorusGeometry(1.1, 0.07, 8, 20).rotateX(Math.PI / 2)), cyanGlow);
  crownHalo.position.set(6.4, y7 + 7.2, 17.6);
  const crownTip = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.28, 10, 8)), pinkGlow);
  crownTip.position.set(6.4, y7 + 9.6, 17.6);
  spire.add(crownMast, crownHalo, crownTip);

  // Crackling Rooftop Fire-Pit Centerpiece + 4 Plush Low Daybeds / Cushions
  // (Fire-pit PointLight is powered by the unified 3-PointLight Zone Rig in index.ts!)
  const firePitRing = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(1.05, 1.18, 0.48, 16)), concreteMat);
  firePitRing.position.set(cx, y7 + 0.24, cz - 0.6);
  const fireCore = new THREE.Mesh(res.geo(new THREE.DodecahedronGeometry(0.52, 0)), goldGlow);
  fireCore.position.set(cx, y7 + 0.56, cz - 0.6);
  spire.add(firePitRing, fireCore);
  solids.cylinders.push({ x: cx, z: cz - 0.6, radius: 1.15, minY: y7, maxY: y7 + 0.9 });

  const cushionColors = ['#be185d', '#0f766e', '#4338ca', '#b45309'];
  for (let c = 0; c < 4; c++) {
    const a = (c * Math.PI) / 2 + Math.PI / 4;
    const dx = cx + Math.cos(a) * 2.4;
    const dz = cz - 0.6 + Math.sin(a) * 2.4;
    const bed = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(1.6, 0.34, 0.95)),
      res.mat(new THREE.MeshStandardMaterial({ color: cushionColors[c], roughness: 0.85 })),
    );
    bed.position.set(dx, y7 + 0.17, dz);
    bed.rotation.y = -a + Math.PI / 2;
    spire.add(bed);
  }

  // Steaming Cedar Japanese Rooftop Onsen Hot-Tub (NE Summit Corner!)
  addBox(spire, 3.0, 0.86, 2.8, 14.6, y7 + 0.43, 18.8, cedarMat);
  const onsenWater = new THREE.Mesh(res.geo(new THREE.BoxGeometry(2.6, 0.1, 2.4)), res.mat(new THREE.MeshBasicMaterial({ color: '#2dd4bf', transparent: true, opacity: 0.72 })));
  onsenWater.position.set(14.6, y7 + 0.82, 18.8);
  spire.add(onsenWater);
  solids.boxes.push({ minX: 13.0, maxX: 16.2, minZ: 17.3, maxZ: 20.3, minY: y7, maxY: y7 + 1.0 });

  // Glowing Neon Rooftop Banner: CLOUD NINE • STAY AWHILE (signature Cloud Nine celestial marquee!)
  if (signAtlas) {
    signAtlas.addSignMesh(spire, {
      width: 512,
      height: 128,
      bg: '#120a1c',
      border: '#fde047',
      accent: '#5eead4',
      style: 'cloud-nine',
      icon: 'moon-cloud',
      lines: [
        { text: '☁️  CLOUD NINE ROOFTOP  ☁️', color: '#fde047', size: 30, y: 44 },
        { text: 'FIRE-PIT • ONSEN • [T]/TAP: CHILL VIBE', color: '#5eead4', size: 19, y: 92 },
      ],
    }, { worldW: 5.6, worldH: 1.4, x: cx, y: y7 + 3.9, z: 17.6, emissive: 1.4, flickerAmt: 0.06 });
  } else {
    const chillSignTex = makeBiomeSign(res, 512, 128, '#120a1c', '#fde047', [
      { text: '☁️  CLOUD NINE ROOFTOP  ☁️', color: '#fde047', size: 32, y: 44 },
      { text: 'FIRE-PIT • ONSEN • [T]/TAP: CHILL VIBE', color: '#5eead4', size: 20, y: 92 },
    ], sScale);
    const chillSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(5.6, 1.4)), res.mat(new THREE.MeshBasicMaterial({ map: chillSignTex, side: THREE.DoubleSide })));
    chillSign.position.set(cx, y7 + 3.9, 17.6);
    spire.add(chillSign);
  }

  // Sleepy Shiba-Hybrid Dog "Yuzu" curled up beside the fire-pit wagging its tail!
  const dogGroup = new THREE.Group();
  dogGroup.position.set(cx - 1.6, y7 + 0.22, cz - 1.8);
  const shibaMat = res.mat(new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.82 }));
  const shibaBelly = res.mat(new THREE.MeshStandardMaterial({ color: '#fef3c7', roughness: 0.85 }));
  const dBody = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.32, 10, 8)), shibaMat);
  dBody.scale.set(1.3, 0.72, 0.95);
  const dHead = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.2, 10, 8)), shibaBelly);
  dHead.position.set(0.32, 0.14, 0.04);
  const dTail = new THREE.Mesh(res.geo(new THREE.CapsuleGeometry(0.055, 0.3, 4, 6)), shibaMat);
  dTail.position.set(-0.36, 0.12, 0.06);
  dTail.rotation.z = 0.85;
  dogGroup.add(dBody, dHead, dTail);
  spire.add(dogGroup);

  addSpireSim({
    id: 'spire-lumi',
    name: 'Lumi',
    role: '7F Cloud Nine Rooftop Host',
    speciesLabel: 'Neko Stargazer DJ',
    palette: { species: 'neko-hybrid', skin: '#f3d4c2', jacket: '#312e81', accent: '#fde047', pants: '#1e293b', hair: '#38bdf8', wireColor: '#fde047' },
    x: cx + 1.8,
    y: y7,
    z: cz - 2.2,
    yaw: -Math.PI / 3,
    wanderR: 0.6,
    plumbobCol: '#fde047',
    mode: 'chill',
    routine: '🔥 Spinning warm lo-fi by the fire-pit under the static sky',
    lines: [
      'You climbed all seven floors from the crazy casino to Cloud Nine! Pull up a cushion by the fire-pit and breathe it all in.',
      'Yuzu loves sleeping by the warm embers while the dead-channel static sky hums softly right above our heads. Press [T] or tap 🔥 Chill!',
    ],
  });

  // =========================================================================
  // PART C: INSTANCED TINY INSECTS, FIREFLIES, MOTHS, BUTTERFLIES & EMBERS!
  //         (Ultra-lightweight single InstancedMesh draw call across ALL 7 floors!)
  // =========================================================================
  interface SwarmBug {
    cx: number;
    cy: number;
    cz: number;
    rx: number;
    ry: number;
    rz: number;
    speed: number;
    phase: number;
    size: number;
    rise?: boolean;
  }
  const bugs: SwarmBug[] = [];
  const scaleBug = perf.isIPhone ? 0.55 : 1.0;
  const pushBugs = (count: number, make: (i: number) => SwarmBug) => {
    const n = Math.max(3, Math.round(count * scaleBug));
    for (let i = 0; i < n; i++) bugs.push(make(i));
  };

  // 1F Casino golden luck-moths around chandelier
  pushBugs(10, (i) => ({ cx, cy: y1 + 3.2, cz, rx: 2.2, ry: 0.7, rz: 2.2, speed: 1.6 + rand(), phase: i, size: 0.06 }));
  // 2F Moss Balcony bioluminescent fireflies & neon dragonflies
  pushBugs(24, (i) => ({ cx: cx - 1.2, cy: y2 + 1.4, cz, rx: 4.4, ry: 0.9, rz: 3.8, speed: 1.4 + rand() * 1.3, phase: i * 0.7, size: 0.055 }));
  // 5F Midnight Vinyl Library drifting moths
  pushBugs(14, (i) => ({ cx, cy: y5 + 2.2, cz, rx: 3.2, ry: 0.9, rz: 3.2, speed: 0.8 + rand() * 0.7, phase: i * 1.1, size: 0.05 }));
  // 6F Cloud Bridge luminous butterflies
  pushBugs(14, (i) => ({ cx, cy: y6 + 1.9, cz: cz - 1.2, rx: 3.8, ry: 0.8, rz: 3.2, speed: 1.2 + rand() * 0.9, phase: i * 0.9, size: 0.085 }));
  // 7F Cloud Nine fire-pit embers + gentle sky fireflies
  pushBugs(18, (i) => ({ cx, cy: y7 + 0.8, cz: cz - 0.6, rx: 0.55, ry: 2.6, rz: 0.55, speed: 0.55 + rand() * 0.45, phase: i * 0.5, size: 0.055, rise: true }));
  pushBugs(14, (i) => ({ cx, cy: y7 + 2.2, cz, rx: 4.8, ry: 1.2, rz: 4.8, speed: 0.65 + rand() * 0.5, phase: i * 1.3, size: 0.06 }));

  const bugGeo = res.geo(new THREE.OctahedronGeometry(1, 0));
  const bugMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const bugMesh = new THREE.InstancedMesh(bugGeo, bugMat, bugs.length);
  bugMesh.frustumCulled = false;
  spire.add(bugMesh);

  // Batch all ~300 static 7-story Static Spire floors, walls, stairs, balconies & props by material (~18 draw calls!)
  const animatedSpireObjs = new Set<THREE.Object3D>([
    jackpotWheel,
    rouletteSpinner,
    ...slotReels,
    ...teaKois.map(k => k.mesh),
    ...teaCatTails,
    giantGearA,
    giantGearB,
    teslaOrb,
    ...pigeons.map(p => p.group),
    ...microDrones.map(d => d.mesh),
    vinylDisc,
    vinylLabel,
    fireCore,
    dTail,
    crownHalo,
    bugMesh,
    ...spireSims.map(s => s.rig.group),
    ...spireSims.map(s => s.plumbob),
  ]);
  mergeStaticMeshesInGroup(spire, res, {
    skipObjects: animatedSpireObjs,
    skipMaterials: signAtlas ? new Set<THREE.Material>([signAtlas.material]) : undefined,
    foldSolidColors: true,
  });

  let casinoBoost = 0;
  let chillGlow = 0;
  const dummy = new THREE.Object3D();

  return {
    npcs,
    roofLights: [],
    getChillGlow() {
      return chillGlow;
    },
    triggerCasinoSpin() {
      casinoBoost = 4.5;
      const outcomes = [
        '🎰 JACKPOT! 7-7-7 STATIC GOLD — Midas slides you 888 neon chips!',
        '🎰 TRIPLE KOI! The casino wheel blazes cyan!',
        '🎰 DOUBLE ZERO! Roxy-8 cheers: "Lucky night in Sector 9!"',
      ];
      return outcomes[Math.floor(rand() * outcomes.length)];
    },
    triggerRooftopChill() {
      chillGlow = 5.0;
    },
    update(dt: number, elapsed: number, playerY = 0) {
      const safeDt = Math.min(dt, 0.1);
      if (casinoBoost > 0) casinoBoost = Math.max(0, casinoBoost - safeDt);
      if (chillGlow > 0) chillGlow = Math.max(0, chillGlow - safeDt);

      // Skip all Spire animation CPU work while player is deep underground
      if (playerY < -2.0) return;

      // 1F Casino animations
      jackpotWheel.rotation.x = elapsed * (0.9 + casinoBoost * 2.4);
      rouletteSpinner.rotation.y = -elapsed * (2.6 + casinoBoost * 3.5);
      slotReels.forEach((r, i) => {
        const s = 0.85 + Math.sin(elapsed * (5 + casinoBoost * 6) + i) * 0.12;
        r.scale.y = s;
      });

      // 2F Hopping Cyber-Frogs
      for (const f of cyberFrogs) {
        const hop = Math.max(0, Math.sin(elapsed * 2.8 + f.phase));
        f.mesh.position.set(
          f.bx + Math.sin(elapsed * 0.7 + f.phase) * 0.35,
          y2 + 0.14 + hop * hop * 0.42,
          f.bz + Math.cos(elapsed * 0.7 + f.phase) * 0.35,
        );
      }

      // 3F Swimming Teahouse Koi & Purring Cat Tails
      for (const k of teaKois) {
        const a = elapsed * 0.9 + k.phase;
        k.mesh.position.set(cx - 0.6 + Math.cos(a) * k.r, y3 + 0.14, cz - 0.4 + Math.sin(a) * k.r * 0.85);
        k.mesh.rotation.y = Math.atan2(-Math.sin(a), Math.cos(a));
      }
      teaCatTails.forEach((t, i) => {
        t.rotation.y = Math.sin(elapsed * 2.2 + i * 1.5) * 0.38;
      });

      // 4F Clockwork Gears, Cyber-Pigeons & Micro-Drones
      giantGearA.rotation.x = elapsed * 0.8;
      giantGearB.rotation.x = -elapsed * 1.25;
      teslaOrb.scale.setScalar(0.95 + Math.sin(elapsed * 9.0) * 0.12);
      for (const p of pigeons) {
        p.group.position.x = p.bx + Math.sin(elapsed * 1.1 + p.phase) * 0.25;
        p.group.position.y = y4 + 0.18 + Math.abs(Math.sin(elapsed * 4.5 + p.phase)) * 0.08;
        p.group.rotation.y = Math.sin(elapsed * 0.9 + p.phase) * 0.8;
      }
      for (const d of microDrones) {
        const a = elapsed * 2.3 + d.phase;
        d.mesh.position.set(cx + Math.cos(a) * 1.9, y4 + 2.5 + Math.sin(a * 2.0) * 0.35, cz + Math.sin(a) * 1.9);
        d.mesh.rotation.y = elapsed * 5;
      }

      // 5F Giant Spinning Vinyl Record
      vinylDisc.rotation.y = elapsed * 1.4;
      vinylLabel.rotation.y = elapsed * 1.4;

      // 7F Cloud Nine Fire-Pit, Sleepy Dog Yuzu & Crown Halo
      fireCore.scale.setScalar(0.92 + Math.sin(elapsed * 7.5) * 0.12 + chillGlow * 0.06);
      dTail.rotation.y = Math.sin(elapsed * 3.8) * 0.42;
      crownHalo.rotation.z = elapsed * 0.6;

      // Animate all 7 Biome Sim Residents & Floating Plumbobs
      for (const s of spireSims) {
        const w = Math.sin(elapsed * 0.6 + s.phase) * s.wanderR;
        s.rig.group.position.set(s.baseX + w * 0.6, s.baseY, s.baseZ + Math.cos(elapsed * 0.5 + s.phase) * s.wanderR * 0.4);
        s.rig.rightArm.rotation.x = -0.65 + Math.sin(elapsed * 2.8 + s.phase) * 0.26;
        s.rig.leftArm.rotation.x = -0.45 + Math.cos(elapsed * 2.1 + s.phase) * 0.18;
        if (s.rig.tail) s.rig.tail.rotation.y = Math.sin(elapsed * 2.6 + s.phase) * 0.3;
        s.plumbob.rotation.y = elapsed * 2.1 + s.phase;
        s.plumbob.position.y = 2.26 + Math.sin(elapsed * 3.0 + s.phase) * 0.08;
      }

      // Animate Tiny Instanced Insects, Fireflies, Moths, Butterflies & Fire-Pit Embers!
      for (let i = 0; i < bugs.length; i++) {
        const b = bugs[i];
        if (b.rise) {
          const cyc = (elapsed * b.speed + b.phase) % 1;
          dummy.position.set(
            b.cx + Math.sin(elapsed * 2.4 + b.phase) * b.rx,
            b.cy + cyc * b.ry,
            b.cz + Math.cos(elapsed * 2.0 + b.phase) * b.rz,
          );
          const sc = b.size * (1 - cyc * 0.7) * (1 + chillGlow * 0.12);
          dummy.scale.setScalar(sc);
        } else {
          const a = elapsed * b.speed + b.phase;
          dummy.position.set(
            b.cx + Math.sin(a) * b.rx,
            b.cy + Math.sin(a * 1.7) * b.ry,
            b.cz + Math.cos(a * 0.85) * b.rz,
          );
          const pulse = 0.75 + Math.sin(elapsed * 6.0 + b.phase) * 0.35;
          dummy.scale.set(b.size * pulse, b.size * 0.6, b.size * pulse);
        }
        dummy.rotation.y = elapsed * 3 + b.phase;
        dummy.updateMatrix();
        bugMesh.setMatrixAt(i, dummy.matrix);
      }
      bugMesh.instanceMatrix.needsUpdate = true;
    },
  };
}
