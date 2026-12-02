import * as THREE from 'three/webgpu';
import { breathe, seededRandom } from '@portalverse/core/rooms/kit';
import {
  FLOOR_2_Y,
  STAR_POSTBOX_POS,
  SYNTH_BUSKER_POS,
  TAKOYAKI_CART_POS,
  addRoomWallColliders,
  stationHeight,
  type SolidBox,
  type SolidCylinder,
} from './terrain';
import { createVolumetricConeTex, type BlenderAssetPack, type ResourceBag } from './city';
import type { CityPbrMaterialPack } from './pbrMaterials';
import type { IPhonePerformanceProfile } from './iphoneMode';
import {
  buildInstancedGltfGroup,
  mergeStaticMeshesInGroup,
  type GltfInstanceCollector,
  type InstanceTransform,
} from './perfBatch';
import type { SignAtlasHandle } from './signAtlas';

export interface CityDistrictsHandle {
  triggerTakoyakiOrder: () => string;
  triggerBuskerTip: () => string;
  triggerStarMail: () => string;
  update: (dt: number, elapsed: number) => void;
}

/**
 * Pure footprint catalog of all 7 new North & South district hero buildings + 8 mid-ring flank towers,
 * exported so unit tests can assert zero encroachment into the N-S portal avenue (|X| <= 4.5)
 * or perpendicular E-W boulevard (|Z| <= 5.8).
 */
export const DISTRICT_BUILDING_FOOTPRINTS: ReadonlyArray<{
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}> = [
  // South Entrance District (flanking the South entrance promenade Z in [+21, +36])
  { id: 'b612-laundromat', minX: -14.8, maxX: -7.8, minZ: 21.4, maxZ: 28.0, height: 12.6 },
  { id: 'star9-capsule-hotel', minX: -15.5, maxX: -8.1, minZ: 29.7, maxZ: 35.9, height: 16.4 },
  { id: 'sector9-police-koban', minX: 7.6, maxX: 14.8, minZ: 30.5, maxZ: 35.9, height: 8.4 },
  // North Exit District (framing the entire North promenade Z in [-36, -19])
  { id: 'kowloon-izakaya', minX: -14.9, maxX: -7.5, minZ: -27.0, maxZ: -19.4, height: 16.2 },
  { id: 'astronomer-clock-archive', minX: -15.2, maxX: -7.6, minZ: -35.6, maxZ: -28.8, height: 14.2 },
  { id: 'shibuya-jukebox-arcade', minX: 7.8, maxX: 15.4, minZ: -27.4, maxZ: -19.8, height: 17.8 },
  { id: 'terminal09-substation', minX: 7.8, maxX: 15.4, minZ: -35.7, maxZ: -29.1, height: 13.8 },
  // Mid-Ring Diagonal Flank Mid-Rise Buildings (upgraded to Blender hive_tenement_block.glb!)
  { id: 'flank-sw-deep', minX: -26.8, maxX: -18.8, minZ: 24.4, maxZ: 33.0, height: 19.5 },
  { id: 'flank-se-deep', minX: 19.6, maxX: 27.6, minZ: 30.2, maxZ: 37.6, height: 18.0 },
  { id: 'flank-nw-deep', minX: -26.8, maxX: -18.8, minZ: -33.6, maxZ: -24.4, height: 21.5 },
  { id: 'flank-ne-deep', minX: 19.2, maxX: 27.2, minZ: -33.4, maxZ: -24.6, height: 20.5 },
  { id: 'flank-w-north', minX: -32.2, maxX: -24.4, minZ: -11.8, maxZ: -6.8, height: 16.4 },
  { id: 'flank-w-south', minX: -32.2, maxX: -24.4, minZ: 6.8, maxZ: 11.8, height: 17.2 },
  { id: 'flank-e-north', minX: 24.4, maxX: 32.2, minZ: -11.8, maxZ: -6.8, height: 17.0 },
  { id: 'flank-e-south', minX: 24.4, maxX: 32.2, minZ: 6.8, maxZ: 11.8, height: 16.6 },
];

/**
 * Boundary-to-Boundary Blender 4.0 Cityscape Catalog:
 * 24 sculpted Necromunda × Kowloon megastructures (12 `hive_tenement_block.glb` + 12 `neo_tokyo_tower.glb`)
 * packing all 4 quadrants out to the world perimeter while framing both portals and the E-W boulevard open!
 */
export const BOUNDARY_BLENDER_BUILDINGS: ReadonlyArray<{
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  kind: 'tenement' | 'tower';
  rotIndex: number;
}> = [
  // SW Quadrant (6 sculpted Blender blocks)
  { id: 'sw-mid-alley-tenement', minX: -26.8, maxX: -18.6, minZ: 14.2, maxZ: 22.4, height: 19.2, kind: 'tenement', rotIndex: 0 },
  { id: 'sw-outer-ziggurat', minX: -38.5, maxX: -28.5, minZ: 14.5, maxZ: 24.5, height: 28.5, kind: 'tower', rotIndex: 1 },
  { id: 'sw-south-portal-tenement', minX: -16.8, maxX: -8.8, minZ: 37.4, maxZ: 45.2, height: 22.0, kind: 'tenement', rotIndex: 2 },
  { id: 'sw-corner-megatower', minX: -28.5, maxX: -18.5, minZ: 35.2, maxZ: 45.2, height: 32.0, kind: 'tower', rotIndex: 3 },
  { id: 'sw-west-edge-tenement', minX: -46.5, maxX: -38.5, minZ: 26.5, maxZ: 34.5, height: 24.5, kind: 'tenement', rotIndex: 1 },
  { id: 'sw-far-frontier-tower', minX: -43.5, maxX: -34.0, minZ: 7.4, maxZ: 14.0, height: 26.0, kind: 'tower', rotIndex: 2 },
  // SE Quadrant (6 sculpted Blender blocks)
  { id: 'se-mid-spire-tenement', minX: 19.8, maxX: 28.0, minZ: 14.2, maxZ: 22.4, height: 20.4, kind: 'tenement', rotIndex: 2 },
  { id: 'se-outer-ziggurat', minX: 30.0, maxX: 40.0, minZ: 14.5, maxZ: 24.5, height: 30.0, kind: 'tower', rotIndex: 0 },
  { id: 'se-south-portal-tenement', minX: 8.8, maxX: 16.8, minZ: 37.4, maxZ: 45.2, height: 21.5, kind: 'tenement', rotIndex: 3 },
  { id: 'se-corner-megatower', minX: 29.5, maxX: 39.5, minZ: 29.0, maxZ: 39.0, height: 31.5, kind: 'tower', rotIndex: 1 },
  { id: 'se-east-edge-tenement', minX: 41.5, maxX: 49.5, minZ: 16.0, maxZ: 24.0, height: 23.5, kind: 'tenement', rotIndex: 0 },
  { id: 'se-far-frontier-tower', minX: 34.0, maxX: 43.5, minZ: 7.4, maxZ: 14.0, height: 27.0, kind: 'tower', rotIndex: 3 },
  // NW Quadrant (6 sculpted Blender blocks)
  { id: 'nw-mid-alley-tenement', minX: -26.8, maxX: -18.6, minZ: -22.4, maxZ: -14.2, height: 18.8, kind: 'tenement', rotIndex: 1 },
  { id: 'nw-outer-ziggurat', minX: -38.5, maxX: -28.5, minZ: -24.5, maxZ: -14.5, height: 29.5, kind: 'tower', rotIndex: 2 },
  { id: 'nw-north-portal-tenement', minX: -16.8, maxX: -8.8, minZ: -45.2, maxZ: -37.4, height: 22.8, kind: 'tenement', rotIndex: 0 },
  { id: 'nw-corner-megatower', minX: -28.5, maxX: -18.5, minZ: -45.2, maxZ: -35.2, height: 33.0, kind: 'tower', rotIndex: 1 },
  { id: 'nw-west-edge-tenement', minX: -46.5, maxX: -38.5, minZ: -34.5, maxZ: -26.5, height: 25.0, kind: 'tenement', rotIndex: 3 },
  { id: 'nw-far-frontier-tower', minX: -43.5, maxX: -34.0, minZ: -14.0, maxZ: -7.4, height: 26.5, kind: 'tower', rotIndex: 0 },
  // NE Quadrant (6 sculpted Blender blocks)
  { id: 'ne-mid-alley-tenement', minX: 19.2, maxX: 27.4, minZ: -22.4, maxZ: -14.2, height: 19.6, kind: 'tenement', rotIndex: 3 },
  { id: 'ne-outer-ziggurat', minX: 29.5, maxX: 39.5, minZ: -24.5, maxZ: -14.5, height: 30.5, kind: 'tower', rotIndex: 3 },
  { id: 'ne-north-portal-tenement', minX: 8.8, maxX: 16.8, minZ: -45.2, maxZ: -37.4, height: 22.2, kind: 'tenement', rotIndex: 1 },
  { id: 'ne-corner-megatower', minX: 18.8, maxX: 28.8, minZ: -45.2, maxZ: -35.2, height: 32.5, kind: 'tower', rotIndex: 2 },
  { id: 'ne-east-edge-tenement', minX: 41.0, maxX: 49.0, minZ: -24.0, maxZ: -16.0, height: 24.0, kind: 'tenement', rotIndex: 2 },
  { id: 'ne-far-frontier-tower', minX: 34.0, maxX: 43.5, minZ: -14.0, maxZ: -7.4, height: 27.5, kind: 'tower', rotIndex: 1 },
];

function makeDistrictSign(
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
    ctx.strokeRect(5 * scale, 5 * scale, cw - 10 * scale, ch - 10 * scale);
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
 * Full-World City Expansion & Street Situations Pack:
 * Fills out the South Entrance District, North Exit Arcade District, East/West Boulevard Skyways,
 * Mid-Ring Flank Towers, and a complete 360° Instanced Cyberpunk Megacity Perimeter Skyline Ring!
 *
 * Includes 8 new handcrafted street situations:
 *  1. Interactive Takoyaki Midnight Yatai Cart (SW Entrance Ave)
 *  2. Cyber-Cab Stand & Waiting Shelter beside Sector 9 Police Koban (SE Entrance Ave)
 *  3. Triple Automated Ramen/Sake Vending Alcove (NW North Ave)
 *  4. Interactive Midnight Synth-Busker Setup with pulsing EQ bars (NE North Ave)
 *  5. Road-Crew Holo-Repair Zone with hovering maintenance drone (NW Exit Ave)
 *  6. Interactive B-612 Star-Mail Postbox & Luminous Rose Flower Stand (NE Exit Ave)
 *  7. West Boulevard Cyber-Bike Repair Bay with flickering weld sparks
 *  8. East Boulevard Night-Market Dumpling & Red-Lantern Pergola
 */
export async function buildExpandedCityDistricts(
  root: THREE.Group,
  res: ResourceBag,
  assets: BlenderAssetPack,
  pbr: CityPbrMaterialPack,
  solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] },
  perf: IPhonePerformanceProfile,
  signAtlas?: SignAtlasHandle,
  gltfCollector?: GltfInstanceCollector,
): Promise<CityDistrictsHandle> {
  const rand = seededRandom(2049612);
  const sScale = perf.signScale;
  const g = new THREE.Group();
  g.name = 'sector-9-expanded-districts';
  root.add(g);

  const chromeMat = res.mat(new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.18, metalness: 0.92, envMapIntensity: 1.5 }));
  const brassMat = res.mat(new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.28, metalness: 0.9, envMapIntensity: 1.5 }));
  const darkTrimMat = res.mat(new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.42, metalness: 0.65 }));
  const tarpRedMat = res.mat(new THREE.MeshStandardMaterial({ color: '#6b1424', roughness: 0.78, side: THREE.DoubleSide }));
  const postRedMat = res.mat(new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.45, metalness: 0.4 }));

  const cyanGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#67e8f9', emissive: '#0e7490', emissiveIntensity: 1.8 }));
  const pinkGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fda4af', emissive: '#9f1239', emissiveIntensity: 1.85 }));
  const goldGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#b45309', emissiveIntensity: 1.9 }));
  const emeraldGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#6ee7b7', emissive: '#047857', emissiveIntensity: 1.65 }));
  const amberGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fdba74', emissive: '#c2410c', emissiveIntensity: 1.85 }));
  const violetGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#c4b5fd', emissive: '#6d28d9', emissiveIntensity: 1.7 }));
  const policeRedMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fca5a5', emissive: '#dc2626', emissiveIntensity: 2.3 }));
  const policeBlueMat = res.mat(new THREE.MeshStandardMaterial({ color: '#93c5fd', emissive: '#1d4ed8', emissiveIntensity: 2.3 }));

  const addBox = (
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

  /** Helper to build a gritty Neo-Tokyo multistory block — optionally with a fully walk-in 1F or 2-story interior! */
  const buildHeroBuilding = (spec: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    height: number;
    accentMat: THREE.Material;
    trimMat?: THREE.Material;
    faceSide: 'east' | 'west';
    bladeKanji?: [string, string, string];
    bannerLines?: Array<{ text: string; color: string; size: number; y: number }>;
    bannerBorder?: string;
    roofFeature?: 'water-tank' | 'helipad' | 'spire' | 'hvac-bank';
    walkIn?: { doorWidth?: number; twoStory?: boolean };
  }) => {
    const w = spec.maxX - spec.minX;
    const d = spec.maxZ - spec.minZ;
    const cx = (spec.minX + spec.maxX) * 0.5;
    const cz = (spec.minZ + spec.maxZ) * 0.5;
    const bGroup = new THREE.Group();
    bGroup.position.set(cx, 0, cz);
    const faceSign = spec.faceSide === 'east' ? 1 : -1;

    if (spec.walkIn) {
      const openH = spec.walkIn.twoStory ? FLOOR_2_Y + 4.1 : 4.25;
      const doorW = spec.walkIn.doorWidth ?? 2.4;
      const wallT = 0.24;
      // Floor & interior ceiling slab
      addBox(bGroup, w, 0.14, d, 0, 0.07, 0, pbr.grimeConcrete);
      addBox(bGroup, w, 0.24, d, 0, openH, 0, pbr.grimeConcrete);
      // 3 solid interior/exterior perimeter walls (back, north, south)
      addBox(bGroup, wallT, openH, d, -faceSign * (w * 0.5 - wallT * 0.5), openH * 0.5, 0, pbr.grimeConcrete);
      addBox(bGroup, w, openH, wallT, 0, openH * 0.5, -d * 0.5 + wallT * 0.5, pbr.grimeConcrete);
      addBox(bGroup, w, openH, wallT, 0, openH * 0.5, d * 0.5 - wallT * 0.5, pbr.grimeConcrete);
      // Street-facing front wall split around wide glowing open doorway!
      const wingD = Math.max(0.4, (d - doorW) * 0.5);
      addBox(bGroup, wallT, openH, wingD, faceSign * (w * 0.5 - wallT * 0.5), openH * 0.5, -(doorW * 0.5 + wingD * 0.5), pbr.concrete);
      addBox(bGroup, wallT, openH, wingD, faceSign * (w * 0.5 - wallT * 0.5), openH * 0.5, doorW * 0.5 + wingD * 0.5, pbr.concrete);
      addBox(bGroup, wallT, openH - 2.95, doorW, faceSign * (w * 0.5 - wallT * 0.5), 2.95 + (openH - 2.95) * 0.5, 0, pbr.concrete);
      // Glowing doorway lintel & threshold strip
      addBox(bGroup, 0.3, 0.08, doorW + 0.1, faceSign * (w * 0.5), 2.92, 0, spec.accentMat);
      addBox(bGroup, 0.36, 0.04, doorW, faceSign * (w * 0.5), 0.16, 0, spec.accentMat);
      // Interior flickering ceiling tube
      addBox(bGroup, w * 0.5, 0.08, 0.18, 0, 3.85, 0, spec.accentMat);
      // Solid upper megastructure tower starting cleanly ABOVE openH
      const upperH = Math.max(2.0, spec.height - openH);
      addBox(bGroup, w, upperH, d, 0, openH + upperH * 0.5, 0, pbr.facade);

      // Airtight walkable room perimeter colliders with open street doorway!
      addRoomWallColliders(solids.boxes, {
        minX: spec.minX,
        maxX: spec.maxX,
        minZ: spec.minZ,
        maxZ: spec.maxZ,
        minY: 0,
        maxY: openH,
        thickness: 0.28,
        doors: [{ side: spec.faceSide, center: cz, width: doorW }],
      });
      // Solid upper tower collider above openH
      solids.boxes.push({
        minX: spec.minX,
        maxX: spec.maxX,
        minZ: spec.minZ,
        maxZ: spec.maxZ,
        minY: openH,
        maxY: spec.height,
      });
    } else {
      // Main PBR concrete/window-atlas shell
      addBox(bGroup, w, spec.height, d, 0, spec.height * 0.5, 0, pbr.facade);
      addBox(bGroup, w + 0.16, 3.4, d + 0.16, 0, 1.7, 0, pbr.grimeConcrete);
      solids.boxes.push({
        minX: spec.minX,
        maxX: spec.maxX,
        minZ: spec.minZ,
        maxZ: spec.maxZ,
        minY: 0,
        maxY: spec.height,
      });
    }

    // Street rain awning
    addBox(bGroup, 1.2, 0.14, d - 0.5, faceSign * (w * 0.5 + 0.55), 3.35, 0, pbr.rustIron);
    addBox(bGroup, 0.1, 0.1, d - 0.5, faceSign * (w * 0.5 + 1.12), 3.35, 0, spec.accentMat);

    // Rooftop parapet & neon cornice trim
    addBox(bGroup, w + 0.24, 0.45, d + 0.24, 0, spec.height + 0.2, 0, pbr.rustIron);
    addBox(bGroup, w + 0.3, 0.1, d + 0.3, 0, spec.height + 0.42, 0, spec.accentMat);

    // Tiered upper window balconies facing the street
    const floors = Math.max(2, Math.floor((spec.height - 3.6) / 3.2));
    for (let f = 0; f < floors; f++) {
      const fy = 4.6 + f * 3.1;
      if (fy > spec.height - 1.2) break;
      addBox(bGroup, 0.55, 0.16, d - 1.1, faceSign * (w * 0.5 + 0.26), fy, 0, pbr.steel);
      addBox(bGroup, 0.08, 0.72, d - 1.1, faceSign * (w * 0.5 + 0.5), fy + 0.42, 0, darkTrimMat);
      addBox(bGroup, 0.12, 1.65, d - 1.6, faceSign * (w * 0.5 + 0.02), fy + 1.05, 0, f % 2 === 0 ? pbr.facade : (spec.trimMat ?? amberGlow));
    }

    // Glowing street-facing storefront sign banner (packed into SignAtlas!)
    if (spec.bannerLines) {
      if (signAtlas) {
        signAtlas.addSignMesh(bGroup, {
          width: 384,
          height: 128,
          bg: '#080a10',
          border: spec.bannerBorder ?? '#0e7490',
          accent: spec.bannerBorder ?? '#0e7490',
          style: 'neon-marquee',
          lines: spec.bannerLines,
        }, {
          worldW: Math.min(5.2, d - 0.8),
          worldH: 1.35,
          x: faceSign * (w * 0.5 + 0.14),
          y: 3.95,
          z: 0,
          ry: faceSign > 0 ? Math.PI / 2 : -Math.PI / 2,
          emissive: 1.25,
          flickerAmt: 0.22,
        });
      } else {
        const bTex = makeDistrictSign(res, 384, 128, '#080a10', spec.bannerBorder ?? '#0e7490', spec.bannerLines, sScale);
        const bMesh = new THREE.Mesh(
          res.geo(new THREE.PlaneGeometry(Math.min(5.2, d - 0.8), 1.35)),
          res.mat(new THREE.MeshBasicMaterial({ map: bTex })),
        );
        bMesh.position.set(faceSign * (w * 0.5 + 0.14), 3.95, 0);
        bMesh.rotation.y = faceSign > 0 ? Math.PI / 2 : -Math.PI / 2;
        bGroup.add(bMesh);
      }
    }

    // Projecting vertical kanji neon blade sign overhanging sidewalk
    if (spec.bladeKanji) {
      const [kanji, c1, c2] = spec.bladeKanji;
      const bx = faceSign * (w * 0.5 + 0.9);
      const by = Math.min(spec.height - 2.4, 7.6);
      const bz = d * 0.25;
      if (signAtlas) {
        addBox(bGroup, 0.16, 4.6, 1.35, bx, by, bz, darkTrimMat);
        const kRect = signAtlas.registerSign({
          width: 128,
          height: 384,
          bg: '#07090e',
          border: c1,
          accent: c2,
          style: 'kanban-vertical',
          lines: [
            { text: kanji[0] ?? '九', color: c1, size: 62, y: 92 },
            { text: kanji[1] ?? '区', color: c2, size: 62, y: 196 },
            { text: kanji[2] ?? '24H', color: '#cbd5e1', size: 32, y: 310 },
          ],
        });
        signAtlas.addSignQuad(bGroup, kRect, { worldW: 1.32, worldH: 4.54, x: bx + 0.095, y: by, z: bz, ry: Math.PI / 2, emissive: 1.35, flickerAmt: 0.28 });
        signAtlas.addSignQuad(bGroup, kRect, { worldW: 1.32, worldH: 4.54, x: bx - 0.095, y: by, z: bz, ry: -Math.PI / 2, emissive: 1.35, flickerAmt: 0.28 });
      } else {
        const kTex = makeDistrictSign(res, 128, 384, '#07090e', c1, [
          { text: kanji[0] ?? '九', color: c1, size: 62, y: 92 },
          { text: kanji[1] ?? '区', color: c2, size: 62, y: 196 },
          { text: kanji[2] ?? '24H', color: '#cbd5e1', size: 32, y: 310 },
        ], sScale);
        const blade = new THREE.Mesh(
          res.geo(new THREE.BoxGeometry(0.18, 4.6, 1.35)),
          res.mat(new THREE.MeshBasicMaterial({ map: kTex })),
        );
        blade.position.set(bx, by, bz);
        bGroup.add(blade);
      }
    }

    // Rooftop silhouette props
    if (spec.roofFeature === 'water-tank') {
      for (const lx of [-1.0, 1.0]) {
        for (const lz of [-1.0, 1.0]) {
          addBox(bGroup, 0.16, 2.2, 0.16, lx, spec.height + 1.4, lz, pbr.rustIron);
        }
      }
      const tank = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(1.35, 1.35, 2.4, 14)), pbr.steel);
      tank.position.set(0, spec.height + 3.4, 0);
      const cap = new THREE.Mesh(res.geo(new THREE.ConeGeometry(1.45, 0.85, 14)), pbr.rustIron);
      cap.position.set(0, spec.height + 5.0, 0);
      bGroup.add(tank, cap);
    } else if (spec.roofFeature === 'spire') {
      const mast = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.08, 0.24, 6.2, 8)), brassMat);
      mast.position.set(0, spec.height + 3.4, 0);
      const orb = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.28, 10, 8)), goldGlow);
      orb.position.set(0, spec.height + 6.55, 0);
      bGroup.add(mast, orb);
    } else if (spec.roofFeature === 'helipad') {
      addBox(bGroup, w - 1.4, 0.2, d - 1.4, 0, spec.height + 0.55, 0, darkTrimMat);
      const padRing = new THREE.Mesh(res.geo(new THREE.RingGeometry(1.3, 1.55, 20).rotateX(-Math.PI / 2)), cyanGlow);
      padRing.position.set(0, spec.height + 0.68, 0);
      bGroup.add(padRing);
    } else {
      addBox(bGroup, 2.4, 1.35, 2.1, -0.9, spec.height + 1.0, -0.8, pbr.rustIron);
      addBox(bGroup, 1.6, 1.0, 1.5, 1.3, spec.height + 0.8, 1.1, pbr.steel);
    }

    g.add(bGroup);
    return bGroup;
  };

  // =========================================================================
  // 1. SOUTH ENTRANCE DISTRICT BUILDINGS (Z in [+21, +36])
  // =========================================================================
  // 1A. WALK-IN B-612 Coin Laundry & 24H Automat (SW mid-south, open East doorway!)
  const laundryBldg = buildHeroBuilding({
    minX: -14.8, maxX: -7.8, minZ: 21.4, maxZ: 28.0, height: 12.6,
    accentMat: cyanGlow, trimMat: goldGlow, faceSide: 'east',
    bladeKanji: ['洗濯', '#22d3ee', '#d97706'],
    bannerBorder: '#0e7490',
    bannerLines: [
      { text: 'B-612 COIN LAUNDRY • WALK IN', color: '#67e8f9', size: 22, y: 44 },
      { text: '24H TUMBLE DRYERS • RAIN SHELTER', color: '#fde68a', size: 16, y: 92 },
    ],
    roofFeature: 'water-tank',
    walkIn: { doorWidth: 2.5 },
  });
  // Interior furnished laundromat: 5 industrial front-load washers along the West back wall + waiting bench!
  const washerDrums: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const wz = -2.2 + i * 1.1;
    addBox(laundryBldg, 0.95, 1.18, 0.92, -2.75, 0.66, wz, pbr.steel);
    const drumDoor = new THREE.Mesh(
      res.geo(new THREE.TorusGeometry(0.28, 0.055, 8, 16).rotateY(Math.PI / 2)),
      i % 2 === 0 ? cyanGlow : amberGlow,
    );
    drumDoor.position.set(-2.26, 0.72, wz);
    laundryBldg.add(drumDoor);
    washerDrums.push(drumDoor);
  }
  // Folding counter & sittable waiting bench inside Laundromat (matches laundromat-bench!)
  addBox(laundryBldg, 1.8, 0.92, 0.75, 0.2, 0.52, -2.5, pbr.steel);
  addBox(laundryBldg, 0.62, 0.44, 2.2, 0.5, 0.3, 0.1, pbr.wood);
  solids.boxes.push(
    { minX: -14.6, maxX: -13.4, minZ: 21.8, maxZ: 27.6, minY: 0, maxY: 1.5 },
    { minX: -12.1, maxX: -10.1, minZ: 21.6, maxZ: 22.7, minY: 0, maxY: 1.2 },
  );

  // 1B. Star-9 Pachinko & Capsule Hotel (SW Entrance Flank)
  const capsuleBldg = buildHeroBuilding({
    minX: -15.5, maxX: -8.1, minZ: 29.7, maxZ: 35.9, height: 16.4,
    accentMat: pinkGlow, trimMat: amberGlow, faceSide: 'east',
    bladeKanji: ['星九', '#e11d48', '#d97706'],
    bannerBorder: '#9f1239',
    bannerLines: [
      { text: 'STAR-09 CAPSULE HOTEL & PACHINKO', color: '#fda4af', size: 20, y: 44 },
      { text: 'SLEEP PODS ¥2200 • ACID RAIN VIEWS', color: '#fde68a', size: 16, y: 92 },
    ],
    roofFeature: 'hvac-bank',
  });
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const port = new THREE.Mesh(
        res.geo(new THREE.TorusGeometry(0.42, 0.06, 8, 16).rotateY(Math.PI / 2)),
        (row + col) % 2 === 0 ? pinkGlow : amberGlow,
      );
      port.position.set(3.78, 5.2 + row * 3.1, -1.8 + col * 1.8);
      capsuleBldg.add(port);
    }
  }

  // 1C. WALK-IN Sector 9 Police Koban & Evidence Bay (SE Entrance Flank!)
  const kobanBldg = buildHeroBuilding({
    minX: 7.6, maxX: 14.8, minZ: 30.5, maxZ: 35.9, height: 8.4,
    accentMat: policeBlueMat, trimMat: cyanGlow, faceSide: 'west',
    bladeKanji: ['交番', '#dc2626', '#2563eb'],
    bannerBorder: '#1d4ed8',
    bannerLines: [
      { text: 'SECTOR 09 POLICE KOBAN • WALK IN', color: '#93c5fd', size: 22, y: 44 },
      { text: 'DRONE DISPATCH • EVIDENCE BAY #612', color: '#fca5a5', size: 16, y: 92 },
    ],
    roofFeature: 'helipad',
    walkIn: { doorWidth: 2.4 },
  });
  // Interior Koban Duty Desk, Dual CRT Surveillance Monitors, Evidence Cage & Wooden Sheep Crate!
  addBox(kobanBldg, 1.0, 0.96, 2.8, 0.4, 0.54, -1.0, pbr.steel);
  addBox(kobanBldg, 0.42, 0.36, 0.48, 0.35, 1.24, -1.6, darkTrimMat);
  addBox(kobanBldg, 0.06, 0.26, 0.36, 0.12, 1.24, -1.6, cyanGlow);
  addBox(kobanBldg, 0.42, 0.36, 0.48, 0.35, 1.24, -0.6, darkTrimMat);
  addBox(kobanBldg, 0.06, 0.26, 0.36, 0.12, 1.24, -0.6, amberGlow);
  // Evidence crate with three glowing air holes ("box-with-sheep" Easter egg lives right here!)
  addBox(kobanBldg, 0.95, 0.65, 0.75, 1.0, 0.4, 1.35, pbr.wood);
  for (const hz of [1.15, 1.35, 1.55]) {
    const hole = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10).rotateZ(Math.PI / 2)), goldGlow);
    hole.position.set(0.51, 0.45, hz);
    kobanBldg.add(hole);
  }
  solids.boxes.push({ minX: 11.1, maxX: 12.2, minZ: 30.8, maxZ: 33.6, minY: 0, maxY: 1.5 });
  // Spinning dual red/blue rooftop Koban patrol beacon!
  const policeBeaconGroup = new THREE.Group();
  policeBeaconGroup.position.set(-2.9, 4.9, 0);
  const pRedOrb = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.22, 10, 8)), policeRedMat);
  pRedOrb.position.set(0, 0, -0.28);
  const pBlueOrb = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.22, 10, 8)), policeBlueMat);
  pBlueOrb.position.set(0, 0, 0.28);
  policeBeaconGroup.add(pRedOrb, pBlueOrb);
  kobanBldg.add(policeBeaconGroup);

  await breathe();

  // =========================================================================
  // 2. NORTH EXIT DISTRICT BUILDINGS & OVERHEAD TORII-GANTRY (Z in [-36, -19])
  // =========================================================================
  // 2A. WALK-IN Kowloon Cyber-Izakaya & Yakitori Tenement (NW North Ave!)
  const izakayaBldg = buildHeroBuilding({
    minX: -14.9, maxX: -7.5, minZ: -27.0, maxZ: -19.4, height: 16.2,
    accentMat: amberGlow, trimMat: pinkGlow, faceSide: 'east',
    bladeKanji: ['呑屋', '#d97706', '#e11d48'],
    bannerBorder: '#b45309',
    bannerLines: [
      { text: 'KOWLOON IZAKAYA • WALK IN', color: '#fde68a', size: 22, y: 44 },
      { text: 'CHARCOAL YAKITORI • SAKE • SMOKE', color: '#fda4af', size: 16, y: 92 },
    ],
    roofFeature: 'water-tank',
    walkIn: { doorWidth: 2.5 },
  });
  // Interior charred timber yakitori counter, glowing charcoal brazier & exhaust hood!
  addBox(izakayaBldg, 1.15, 0.98, 4.8, -1.65, 0.56, 0, pbr.wood);
  addBox(izakayaBldg, 0.55, 0.08, 1.8, -1.65, 1.08, 0, amberGlow); // hot charcoal grill embers
  addBox(izakayaBldg, 1.3, 0.65, 2.4, -1.65, 3.15, 0, pbr.rustIron); // smoke exhaust hood
  for (let s = 0; s < 4; s++) {
    const leg = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.05, 0.06, 0.56, 8)), pbr.rustIron);
    leg.position.set(-0.55, 0.34, -1.5 + s * 1.0);
    const seat = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.22, 0.22, 0.07, 10)), pbr.wood);
    seat.position.set(-0.55, 0.64, -1.5 + s * 1.0);
    izakayaBldg.add(leg, seat);
  }
  solids.boxes.push({ minX: -13.6, maxX: -12.1, minZ: -25.7, maxZ: -20.7, minY: 0, maxY: 1.5 });

  // 2B. TWO-STORY WALK-IN Astronomer's B-612 Clock & Record Archive (NW Exit Flank!)
  const clockBldg = buildHeroBuilding({
    minX: -15.2, maxX: -7.6, minZ: -35.6, maxZ: -28.8, height: 14.2,
    accentMat: goldGlow, trimMat: cyanGlow, faceSide: 'east',
    bladeKanji: ['天文', '#d97706', '#0e7490'],
    bannerBorder: '#b45309',
    bannerLines: [
      { text: 'B-612 CLOCK ARCHIVE • 1F & 2F', color: '#fde68a', size: 21, y: 44 },
      { text: 'WALK IN • CELESTIAL ORRERY & GEARS', color: '#67e8f9', size: 15, y: 92 },
    ],
    roofFeature: 'spire',
    walkIn: { doorWidth: 2.4, twoStory: true },
  });
  // Ground-floor Brass Celestial Orrery rotating in the center of the Archive!
  const orreryGroup = new THREE.Group();
  orreryGroup.position.set(0.6, 1.35, 0);
  const orreryPed = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.45, 0.55, 1.0, 12)), pbr.wood);
  orreryPed.position.y = -0.8;
  const orreryRingA = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.72, 0.035, 8, 20)), brassMat);
  const orreryRingB = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.48, 0.03, 8, 18).rotateX(Math.PI * 0.38)), goldGlow);
  const orrerySun = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.16, 10, 8)), goldGlow);
  orreryGroup.add(orreryPed, orreryRingA, orreryRingB, orrerySun);
  clockBldg.add(orreryGroup);
  solids.cylinders.push({ x: -10.8, z: -32.2, radius: 0.62, minY: 0, maxY: 2.2 });

  // Interior steel staircase along West wall climbing smoothly 0.0 -> FLOOR_2_Y (4.4m) to 2F Clock-Gear Mezzanine!
  for (let i = 0; i < 16; i++) {
    const t = (i + 0.5) / 16;
    const sz = 2.8 + (-2.4 - 2.8) * t;
    const sy = FLOOR_2_Y * t;
    addBox(clockBldg, 1.65, 0.14, 0.38, -2.75, sy - 0.07, sz, pbr.steel);
    if (i % 2 === 0) addBox(clockBldg, 1.55, 0.04, 0.05, -2.75, sy + 0.01, sz + 0.14, goldGlow);
  }
  // 2F Clock-Gear Mezzanine Balcony Floor + Safety Railing + Spinning Brass Clockwork Gears!
  addBox(clockBldg, 5.4, 0.16, 6.3, 0.9, FLOOR_2_Y - 0.08, 0, pbr.wood);
  addBox(clockBldg, 1.9, 0.16, 1.3, -2.7, FLOOR_2_Y - 0.08, -2.65, pbr.wood);
  addBox(clockBldg, 0.1, 1.0, 4.9, -1.75, FLOOR_2_Y + 0.5, 0.65, brassMat); // stairwell mezzanine rail
  solids.boxes.push({ minX: -13.28, maxX: -13.02, minZ: -34.2, maxZ: -29.0, minY: FLOOR_2_Y, maxY: FLOOR_2_Y + 1.1 });
  const archiveGearA = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.95, 0.1, 6, 16).rotateY(Math.PI / 2)), brassMat);
  archiveGearA.position.set(3.2, FLOOR_2_Y + 2.1, -1.1);
  const archiveGearB = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.65, 0.08, 6, 14).rotateY(Math.PI / 2)), goldGlow);
  archiveGearB.position.set(3.2, FLOOR_2_Y + 1.65, 0.55);
  clockBldg.add(archiveGearA, archiveGearB);

  // Giant glowing golden Astronomical Clock face with rotating brass hands on street face!
  const clockGroup = new THREE.Group();
  clockGroup.position.set(3.88, 9.4, 0);
  clockGroup.rotation.y = Math.PI / 2;
  const clockFace = new THREE.Mesh(res.geo(new THREE.CircleGeometry(1.75, 24)), res.mat(new THREE.MeshBasicMaterial({ color: '#091026' })));
  const clockRim = new THREE.Mesh(res.geo(new THREE.TorusGeometry(1.78, 0.1, 8, 28)), goldGlow);
  const clockInnerRim = new THREE.Mesh(res.geo(new THREE.TorusGeometry(1.22, 0.04, 6, 24)), cyanGlow);
  clockInnerRim.position.z = 0.04;
  const clockHourHand = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.12, 1.05, 0.06).translate(0, 0.45, 0)), goldGlow);
  clockHourHand.position.z = 0.08;
  const clockMinHand = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.08, 1.48, 0.06).translate(0, 0.65, 0)), cyanGlow);
  clockMinHand.position.z = 0.12;
  clockGroup.add(clockFace, clockRim, clockInnerRim, clockHourHand, clockMinHand);
  clockBldg.add(clockGroup);

  // 2C. Shibuya Synth-Jukebox Arcade Tower (NE North Ave)
  const arcadeBldg = buildHeroBuilding({
    minX: 7.8, maxX: 15.4, minZ: -27.4, maxZ: -19.8, height: 17.8,
    accentMat: violetGlow, trimMat: cyanGlow, faceSide: 'west',
    bladeKanji: ['音遊', '#a855f7', '#22d3ee'],
    bannerBorder: '#a855f7',
    bannerLines: [
      { text: 'SHIBUYA SYNTH-JUKEBOX ARCADE', color: '#e9d5ff', size: 21, y: 44 },
      { text: 'RHYTHM CABS • CRANE PRIZES • 88 BPM', color: '#22d3ee', size: 16, y: 92 },
    ],
    roofFeature: 'hvac-bank',
  });
  // Giant glowing floating holographic Koi banner overhanging North Avenue!
  let holoKoiBanner: THREE.Mesh;
  if (signAtlas) {
    const koiMat = signAtlas.createIsolatedMaterial({ transparent: true, opacity: 0.86, doubleSide: true });
    holoKoiBanner = signAtlas.addSignMesh(arcadeBldg, {
      width: 384,
      height: 160,
      bg: '#070a1c',
      border: '#f43f5e',
      accent: '#22d3ee',
      style: 'arcade-crt',
      icon: 'arcade',
      lines: [
        { text: '✦ CYBER KOI • PLAY 24H ✦', color: '#fb7185', size: 26, y: 58 },
        { text: 'SYNTHWAVE • B-612 SOUNDTRACK', color: '#22d3ee', size: 19, y: 112 },
      ],
    }, { worldW: 5.6, worldH: 2.2, x: -4.3, y: 12.6, z: 0, ry: -Math.PI / 2, materialOverride: koiMat });
  } else {
    holoKoiBanner = new THREE.Mesh(
      res.geo(new THREE.PlaneGeometry(5.6, 2.2)),
      res.mat(new THREE.MeshBasicMaterial({
        map: makeDistrictSign(res, 384, 160, '#070a1c', '#f43f5e', [
          { text: '✦ CYBER KOI • PLAY 24H ✦', color: '#fb7185', size: 28, y: 60 },
          { text: 'SYNTHWAVE • B-612 SOUNDTRACK', color: '#22d3ee', size: 20, y: 112 },
        ], sScale),
        transparent: true,
        opacity: 0.84,
        side: THREE.DoubleSide,
      })),
    );
    holoKoiBanner.position.set(-4.3, 12.6, 0);
    holoKoiBanner.rotation.y = -Math.PI / 2;
    arcadeBldg.add(holoKoiBanner);
  }

  // 2D. Terminal 09 Transit Substation & Water Tower (NE Exit Flank)
  const subBldg = buildHeroBuilding({
    minX: 7.8, maxX: 15.4, minZ: -35.7, maxZ: -29.1, height: 13.8,
    accentMat: emeraldGlow, trimMat: cyanGlow, faceSide: 'west',
    bladeKanji: ['電力', '#10b981', '#22d3ee'],
    bannerBorder: '#10b981',
    bannerLines: [
      { text: 'TERMINAL 09 POWER SUBSTATION', color: '#34d399', size: 21, y: 44 },
      { text: 'EXIT PORTAL AHEAD ▲ HIGH VOLTAGE', color: '#fde047', size: 16, y: 92 },
    ],
    roofFeature: 'water-tank',
  });
  // Pulsing cyan high-voltage transformer coils on street-facing alcove
  const coilGlows: THREE.Mesh[] = [];
  for (let c = 0; c < 3; c++) {
    const coil = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.32, 0.36, 1.9, 10)), cyanGlow);
    coil.position.set(-3.95, 1.4, -1.6 + c * 1.6);
    subBldg.add(coil);
    coilGlows.push(coil);
  }

  // 2E. Overhead North Exit Cyberpunk Torii-Gantry (Z = -28.2, completely clear X in [-4.9, +4.9]!)
  for (const sx of [-5.1, 5.1]) {
    addBox(g, 0.36, 5.4, 0.36, sx, 2.7, -28.2, pbr.steel);
    addBox(g, 0.42, 0.14, 0.42, sx, 4.9, -28.2, pinkGlow);
    solids.cylinders.push({ x: sx, z: -28.2, radius: 0.24, minY: 0, maxY: 5.4 });
  }
  addBox(g, 10.8, 0.28, 0.36, 0, 5.38, -28.2, pbr.steel);
  addBox(g, 10.8, 0.08, 0.4, 0, 5.2, -28.2, pinkGlow);
  if (signAtlas) {
    signAtlas.addSignMesh(g, {
      width: 640,
      height: 128,
      bg: '#100716',
      border: '#f43f5e',
      accent: '#fde047',
      style: 'wayfinder',
      icon: 'star-mail',
      lines: [
        { text: '▲ NEXT PORTAL • SECTOR 09 NORTH EXIT ▲', color: '#fb7185', size: 24, y: 44 },
        { text: 'LOOK UP AT ONE OF THE STARS — IT WILL BE LAUGHING FOR YOU', color: '#fde047', size: 16, y: 92 },
      ],
    }, { worldW: 8.8, worldH: 1.4, x: 0, y: 6.2, z: -28.2, emissive: 1.3, flickerAmt: 0.12 });
  } else {
    const exitBannerTex = makeDistrictSign(res, 640, 128, '#100716', '#f43f5e', [
      { text: '▲ NEXT PORTAL • SECTOR 09 NORTH EXIT ▲', color: '#fb7185', size: 24, y: 44 },
      { text: 'LOOK UP AT ONE OF THE STARS — IT WILL BE LAUGHING FOR YOU', color: '#fde047', size: 16, y: 92 },
    ], sScale);
    const exitBoard = new THREE.Mesh(
      res.geo(new THREE.PlaneGeometry(8.8, 1.4)),
      res.mat(new THREE.MeshBasicMaterial({ map: exitBannerTex, side: THREE.DoubleSide })),
    );
    exitBoard.position.set(0, 6.2, -28.2);
    g.add(exitBoard);
  }

  // Overhead glowing paper lantern cables crisscrossing the North Avenue!
  const lanternGeo = res.geo(new THREE.SphereGeometry(0.18, 8, 6));
  const lanternMats = [pinkGlow, goldGlow, amberGlow, cyanGlow];
  const lanternStrings: THREE.Group[] = [];
  for (const lz of [-21.0, -24.8, -31.8]) {
    const cablePts = [new THREE.Vector3(-7.6, 6.5, lz), new THREE.Vector3(0, 5.75, lz + 0.35), new THREE.Vector3(7.6, 6.5, lz)];
    g.add(new THREE.Mesh(res.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 12, 0.02, 4, false)), pbr.steel));
    const lGrp = new THREE.Group();
    for (let i = 1; i <= 7; i++) {
      const t = i / 8;
      const x = -7.6 + 15.2 * t;
      const sag = Math.sin(t * Math.PI) * 0.72;
      const orb = new THREE.Mesh(lanternGeo, lanternMats[i % lanternMats.length]);
      orb.position.set(x, 6.35 - sag, lz + Math.sin(t * Math.PI) * 0.35);
      orb.scale.set(0.85, 1.25, 0.85);
      lGrp.add(orb);
    }
    g.add(lGrp);
    lanternStrings.push(lGrp);
  }

  await breathe();

  // =========================================================================
  // 3. EIGHT HANDCRAFTED STREET SITUATIONS FILLING SOUTH, NORTH & BOULEVARDS!
  // =========================================================================
  const steamGeo = res.geo(new THREE.SphereGeometry(0.12, 6, 5));
  const steamMat = res.mat(new THREE.MeshBasicMaterial({ color: '#f1f5f9', transparent: true, opacity: 0.24, depthWrite: false }));
  const localSteam: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  const spawnSteam = (bx: number, by: number, bz: number, count = 3) => {
    const n = perf.isIPhone ? Math.max(1, count - 1) : count;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(steamGeo, steamMat);
      g.add(m);
      localSteam.push({ mesh: m, baseX: bx, baseY: by, baseZ: bz, phase: i / n + rand() * 0.25 });
    }
  };

  // --- SITUATION 1: Interactive Midnight Takoyaki Yatai Cart (SW Entrance Ave!) ---
  const takoY = stationHeight(TAKOYAKI_CART_POS.x, TAKOYAKI_CART_POS.z);
  const takoGroup = new THREE.Group();
  takoGroup.position.set(TAKOYAKI_CART_POS.x, takoY, TAKOYAKI_CART_POS.z);
  addBox(takoGroup, 1.35, 0.96, 2.3, 0, 0.48, 0, pbr.wood);
  addBox(takoGroup, 1.48, 0.08, 2.42, 0, 0.98, 0, chromeMat); // sizzling steel griddle counter
  addBox(takoGroup, 0.72, 0.06, 1.15, 0.1, 1.04, 0, amberGlow); // hot takoyaki grill plate
  // Four corner canopy posts + pitched red noren curtain roof
  for (const px of [-0.62, 0.62]) {
    for (const pz of [-1.05, 1.05]) {
      addBox(takoGroup, 0.08, 2.35, 0.08, px, 1.18, pz, pbr.wood);
    }
  }
  addBox(takoGroup, 1.75, 0.12, 2.65, 0.08, 2.38, 0, tarpRedMat);
  // Noren fabric curtain flaps & hanging glowing takoyaki lantern
  for (let f = 0; f < 4; f++) {
    addBox(takoGroup, 0.05, 0.42, 0.46, 0.68, 2.1, -0.82 + f * 0.55, tarpRedMat);
  }
  const takoLantern = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.18, 10, 8)), pinkGlow);
  takoLantern.scale.set(0.85, 1.35, 0.85);
  takoLantern.position.set(0.82, 1.95, 1.15);
  takoGroup.add(takoLantern);
  // Two curb bar stools facing the sizzling counter (one matches takoyaki-stall-stool!)
  for (const sz of [-0.45, 0.55]) {
    const leg = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.04, 0.06, 0.55, 8)), chromeMat);
    leg.position.set(0.95, 0.28, sz);
    const top = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 12)), tarpRedMat);
    top.position.set(0.95, 0.57, sz);
    takoGroup.add(leg, top);
  }
  if (signAtlas) {
    signAtlas.addSignMesh(takoGroup, {
      width: 256,
      height: 96,
      bg: '#1a060a',
      border: '#fb7185',
      accent: '#fde047',
      style: 'menu-board',
      icon: 'takoyaki',
      lines: [
        { text: 'たこ焼 TAKOYAKI', color: '#fde047', size: 23, y: 36 },
        { text: 'SIZZLING ¥450 • [T] ORDER', color: '#fb7185', size: 15, y: 72 },
      ],
    }, { worldW: 1.85, worldH: 0.64, x: 0.75, y: 2.68, z: 0, ry: Math.PI / 2, emissive: 1.25, flickerAmt: 0.1 });
  } else {
    const takoSignTex = makeDistrictSign(res, 256, 96, '#1a060a', '#fb7185', [
      { text: 'たこ焼 TAKOYAKI', color: '#fde047', size: 24, y: 36 },
      { text: 'SIZZLING ¥450 • [T] ORDER', color: '#fb7185', size: 15, y: 72 },
    ], sScale);
    const takoSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.85, 0.64)), res.mat(new THREE.MeshBasicMaterial({ map: takoSignTex, side: THREE.DoubleSide })));
    takoSign.position.set(0.75, 2.68, 0);
    takoSign.rotation.y = Math.PI / 2;
    takoGroup.add(takoSign);
  }
  g.add(takoGroup);
  spawnSteam(TAKOYAKI_CART_POS.x + 0.1, takoY + 1.18, TAKOYAKI_CART_POS.z, 3);
  solids.boxes.push({ minX: TAKOYAKI_CART_POS.x - 0.78, maxX: TAKOYAKI_CART_POS.x + 0.78, minZ: TAKOYAKI_CART_POS.z - 1.25, maxZ: TAKOYAKI_CART_POS.z + 1.25, minY: 0, maxY: 2.5 });

  // --- SITUATION 2: Entrance Curbside Cyber-Cab Stand & Waiting Shelter (SE Entrance!) ---
  const cabY = stationHeight(5.9, 32.2);
  const cabGroup = new THREE.Group();
  cabGroup.position.set(5.9, cabY, 32.2);
  addBox(cabGroup, 0.18, 2.9, 0.18, 0.35, 1.45, -1.0, pbr.steel);
  addBox(cabGroup, 0.18, 2.9, 0.18, 0.35, 1.45, 1.0, pbr.steel);
  addBox(cabGroup, 1.35, 0.12, 2.5, 0, 2.88, 0, pbr.steel);
  addBox(cabGroup, 1.38, 0.06, 2.52, 0, 2.82, 0, goldGlow);
  if (signAtlas) {
    signAtlas.addSignMesh(cabGroup, {
      width: 192,
      height: 128,
      bg: '#141005',
      border: '#fbbf24',
      accent: '#38bdf8',
      style: 'wayfinder',
      lines: [
        { text: 'TAXI 乗場', color: '#fde047', size: 28, y: 44 },
        { text: 'SPINNER STAND', color: '#38bdf8', size: 17, y: 92 },
      ],
    }, { worldW: 1.3, worldH: 0.82, x: -0.62, y: 2.25, z: 0, ry: -Math.PI / 2, emissive: 1.2, flickerAmt: 0.14 });
  } else {
    const cabTex = makeDistrictSign(res, 192, 128, '#141005', '#fbbf24', [
      { text: 'TAXI 乗場', color: '#fde047', size: 28, y: 44 },
      { text: 'SPINNER STAND', color: '#38bdf8', size: 17, y: 92 },
    ], sScale);
    const cabSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.3, 0.82)), res.mat(new THREE.MeshBasicMaterial({ map: cabTex, side: THREE.DoubleSide })));
    cabSign.position.set(-0.62, 2.25, 0);
    cabSign.rotation.y = -Math.PI / 2;
    cabGroup.add(cabSign);
  }
  g.add(cabGroup);
  solids.boxes.push({ minX: 5.55, maxX: 6.35, minZ: 31.1, maxZ: 33.3, minY: 0, maxY: 2.9 });

  // --- SITUATION 3: North Ave Triple Automated Ramen & Sake Vending Alcove (NW North!) ---
  const vendY = stationHeight(-6.2, -22.5);
  const vendGroup = new THREE.Group();
  vendGroup.position.set(-6.2, vendY, -22.5);
  const vColors = [cyanGlow, pinkGlow, goldGlow];
  for (let v = 0; v < 3; v++) {
    const vz = -1.2 + v * 1.2;
    addBox(vendGroup, 0.92, 2.05, 1.04, 0, 1.02, vz, pbr.steel);
    addBox(vendGroup, 0.08, 1.25, 0.84, 0.46, 1.25, vz, vColors[v]);
    addBox(vendGroup, 0.12, 0.24, 0.56, 0.44, 0.34, vz, darkTrimMat);
  }
  addBox(vendGroup, 1.5, 0.12, 3.9, 0.18, 2.28, 0, pbr.steel);
  addBox(vendGroup, 0.08, 0.08, 3.9, 0.92, 2.25, 0, cyanGlow);
  // Recycling bin beside vending bank
  addBox(vendGroup, 0.55, 0.85, 0.55, 0.1, 0.42, 2.25, chromeMat);
  g.add(vendGroup);
  solids.boxes.push({ minX: -6.75, maxX: -5.65, minZ: -24.4, maxZ: -20.0, minY: 0, maxY: 2.3 });

  // --- SITUATION 4: Interactive Midnight Synth-Busker Rig & Pulsing EQ Display (NE North!) ---
  const buskY = stationHeight(SYNTH_BUSKER_POS.x, SYNTH_BUSKER_POS.z);
  const buskGroup = new THREE.Group();
  buskGroup.position.set(SYNTH_BUSKER_POS.x, buskY, SYNTH_BUSKER_POS.z);
  // X-stand + glowing dual-deck cyber synth keyboard
  addBox(buskGroup, 0.1, 0.92, 0.1, 0, 0.46, -0.42, chromeMat);
  addBox(buskGroup, 0.1, 0.92, 0.1, 0, 0.46, 0.42, chromeMat);
  addBox(buskGroup, 0.48, 0.12, 1.32, 0, 0.96, 0, darkTrimMat);
  addBox(buskGroup, 0.16, 0.04, 1.12, -0.1, 1.03, 0, cyanGlow);
  // Speaker amp stack + open neon coin flight case
  addBox(buskGroup, 0.65, 0.88, 0.65, 0.25, 0.44, -1.05, pbr.steel);
  addBox(buskGroup, 0.48, 0.14, 0.72, -0.58, 0.08, 0.12, pbr.wood);
  addBox(buskGroup, 0.36, 0.04, 0.58, -0.58, 0.16, 0.12, goldGlow);
  // Animated holographic 7-bar EQ spectrum analyzer floating above the synth!
  const buskerEqBars: THREE.Mesh[] = [];
  for (let b = 0; b < 7; b++) {
    const bar = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.06, 0.55, 0.11)),
      b % 2 === 0 ? violetGlow : cyanGlow,
    );
    bar.position.set(-0.08, 1.48, -0.45 + b * 0.15);
    buskGroup.add(bar);
    buskerEqBars.push(bar);
  }
  // Curbside listening bench (matches north-busker-bench!)
  addBox(buskGroup, 0.52, 0.46, 1.4, -0.75, 0.23, 1.6, pbr.wood);
  if (signAtlas) {
    signAtlas.addSignMesh(buskGroup, {
      width: 224,
      height: 96,
      bg: '#0d061c',
      border: '#a855f7',
      accent: '#22d3ee',
      style: 'neon-marquee',
      icon: 'synth',
      lines: [
        { text: 'SYNTH BUSKER LIVE', color: '#e9d5ff', size: 19, y: 34 },
        { text: '[T] TIP & BOOST EQ', color: '#22d3ee', size: 15, y: 70 },
      ],
    }, { worldW: 1.3, worldH: 0.54, x: 0.25, y: 1.32, z: -1.05, ry: -Math.PI / 2, emissive: 1.25, flickerAmt: 0.16 });
  } else {
    const buskSignTex = makeDistrictSign(res, 224, 96, '#0d061c', '#a855f7', [
      { text: 'SYNTH BUSKER LIVE', color: '#e9d5ff', size: 20, y: 34 },
      { text: '[T] TIP & BOOST EQ', color: '#22d3ee', size: 16, y: 70 },
    ], sScale);
    const buskSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.3, 0.54)), res.mat(new THREE.MeshBasicMaterial({ map: buskSignTex, side: THREE.DoubleSide })));
    buskSign.position.set(0.25, 1.32, -1.05);
    buskSign.rotation.y = -Math.PI / 2;
    buskGroup.add(buskSign);
  }
  g.add(buskGroup);
  solids.boxes.push({ minX: SYNTH_BUSKER_POS.x - 0.35, maxX: SYNTH_BUSKER_POS.x + 0.65, minZ: SYNTH_BUSKER_POS.z - 1.45, maxZ: SYNTH_BUSKER_POS.z + 0.85, minY: 0, maxY: 1.5 });

  // --- SITUATION 5: Road-Crew Holo-Repair Zone & Hovering Maintenance Drone (NW Exit Ave!) ---
  const crewY = stationHeight(-6.2, -30.5);
  const crewGroup = new THREE.Group();
  crewGroup.position.set(-6.2, crewY, -30.5);
  // Glowing amber sawhorse barricades framing an open steaming fiber conduit
  for (const bz of [-1.25, 1.25]) {
    addBox(crewGroup, 1.35, 0.18, 0.14, 0, 0.76, bz, amberGlow);
    addBox(crewGroup, 0.1, 0.85, 0.1, -0.55, 0.42, bz, pbr.steel);
    addBox(crewGroup, 0.1, 0.85, 0.1, 0.55, 0.42, bz, pbr.steel);
  }
  // Open fiber conduit hatch + glowing blue cable spool
  addBox(crewGroup, 0.95, 0.08, 0.95, 0, 0.04, 0, darkTrimMat);
  addBox(crewGroup, 0.72, 0.06, 0.72, 0, 0.07, 0, cyanGlow);
  const cableSpool = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.38, 0.38, 0.48, 12).rotateZ(Math.PI / 2)), pbr.wood);
  cableSpool.position.set(-0.35, 0.38, 0.55);
  const workBeaconMat = res.mat(new THREE.MeshBasicMaterial({ color: '#f59e0b' }));
  const workBeacon = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.11, 8, 6)), workBeaconMat);
  workBeacon.position.set(0.55, 0.98, -1.25);
  // Hovering yellow maintenance drone scanning the open conduit!
  const repairDrone = new THREE.Group();
  repairDrone.position.set(0.15, 1.75, 0);
  const dCore = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.24, 10, 8)), amberGlow);
  const dRing = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.36, 0.04, 6, 16).rotateX(Math.PI / 2)), chromeMat);
  const dBeam = new THREE.Mesh(
    res.geo(new THREE.ConeGeometry(0.45, 1.5, 12, 1, true)),
    res.mat(new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })),
  );
  dBeam.position.y = -0.82;
  repairDrone.add(dCore, dRing, dBeam);
  crewGroup.add(cableSpool, workBeacon, repairDrone);
  g.add(crewGroup);
  spawnSteam(-6.2, crewY + 0.14, -30.5, 2);
  solids.boxes.push({ minX: -6.95, maxX: -5.45, minZ: -31.85, maxZ: -29.15, minY: 0, maxY: 1.2 });

  // --- SITUATION 6: Interactive B-612 Star-Mail Postbox & Luminous Rose Flower Stand (NE Exit Ave!) ---
  const postY = stationHeight(STAR_POSTBOX_POS.x, STAR_POSTBOX_POS.z);
  const postGroup = new THREE.Group();
  postGroup.position.set(STAR_POSTBOX_POS.x, postY, STAR_POSTBOX_POS.z);
  // Classic crimson Japanese cylindrical Star-Mail postbox
  const postBody = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.26, 0.28, 1.32, 12)), postRedMat);
  postBody.position.set(0, 0.66, 0.95);
  const postCap = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)), postRedMat);
  postCap.position.set(0, 1.32, 0.95);
  const postSlot = addBox(postGroup, 0.08, 0.08, 0.26, -0.25, 1.12, 0.95, goldGlow);
  // Adjacent Luminous Rose & Golden Sunflower Florist Stand!
  addBox(postGroup, 1.1, 0.85, 1.85, 0.15, 0.42, -0.55, pbr.wood);
  addBox(postGroup, 1.4, 0.12, 2.2, 0.05, 2.25, -0.55, tarpRedMat);
  for (const pz of [-1.45, 0.35]) {
    addBox(postGroup, 0.08, 2.25, 0.08, 0.62, 1.12, pz, pbr.wood);
  }
  const roseGeo = res.geo(new THREE.DodecahedronGeometry(0.11, 0));
  for (let f = 0; f < 6; f++) {
    const bucket = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.14, 0.11, 0.28, 8)), chromeMat);
    const fz = -1.25 + f * 0.28;
    bucket.position.set(-0.08, 0.98, fz);
    const bloom = new THREE.Mesh(roseGeo, f % 2 === 0 ? pinkGlow : goldGlow);
    bloom.position.set(-0.08, 1.24, fz);
    postGroup.add(bucket, bloom);
  }
  if (signAtlas) {
    signAtlas.addSignMesh(postGroup, {
      width: 224,
      height: 96,
      bg: '#1a060e',
      border: '#fb7185',
      accent: '#fde047',
      style: 'art-poster',
      icon: 'rose',
      lines: [
        { text: 'B-612 STAR-MAIL', color: '#fde047', size: 21, y: 34 },
        { text: 'ROSES & [T] POST CARD', color: '#fb7185', size: 14, y: 70 },
      ],
    }, { worldW: 1.45, worldH: 0.58, x: -0.55, y: 2.55, z: -0.55, ry: -Math.PI / 2, emissive: 1.2, flickerAmt: 0.08 });
    postGroup.add(postBody, postCap, postSlot);
  } else {
    const postSignTex = makeDistrictSign(res, 224, 96, '#1a060e', '#fb7185', [
      { text: 'B-612 STAR-MAIL', color: '#fde047', size: 22, y: 34 },
      { text: 'ROSES & [T] POST CARD', color: '#fb7185', size: 15, y: 70 },
    ], sScale);
    const postSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.45, 0.58)), res.mat(new THREE.MeshBasicMaterial({ map: postSignTex, side: THREE.DoubleSide })));
    postSign.position.set(-0.55, 2.55, -0.55);
    postSign.rotation.y = -Math.PI / 2;
    postGroup.add(postBody, postCap, postSlot, postSign);
  }
  g.add(postGroup);
  solids.boxes.push({ minX: STAR_POSTBOX_POS.x - 0.45, maxX: STAR_POSTBOX_POS.x + 0.78, minZ: STAR_POSTBOX_POS.z - 1.55, maxZ: STAR_POSTBOX_POS.z + 1.32, minY: 0, maxY: 2.3 });

  // --- SITUATION 7: West Boulevard Cyber-Bike Repair Bay (X = -17.6, Z = +7.4) ---
  const bayY = stationHeight(-17.6, 7.4);
  const bayGroup = new THREE.Group();
  bayGroup.position.set(-17.6, bayY, 7.4);
  addBox(bayGroup, 2.8, 0.12, 2.0, 0, 2.55, 0, pbr.steel);
  addBox(bayGroup, 2.8, 0.08, 0.08, 0, 2.52, -0.98, emeraldGlow);
  for (const bx of [-1.25, 1.25]) addBox(bayGroup, 0.12, 2.55, 0.12, bx, 1.28, 0.88, pbr.steel);
  // Hydraulic lift platform + raised cyber scooter undergoing neon tune-up!
  addBox(bayGroup, 1.85, 0.36, 0.88, 0, 0.18, 0, darkTrimMat);
  const liftBike = assets.scooter.scene.clone(true);
  liftBike.position.set(0, 0.38, 0);
  liftBike.rotation.y = Math.PI * 0.5;
  bayGroup.add(liftBike);
  const weldSparkMat = res.mat(new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0 }));
  const weldSpark = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.18, 0)), weldSparkMat);
  weldSpark.position.set(0.35, 0.92, -0.15);
  bayGroup.add(weldSpark);
  g.add(bayGroup);
  solids.boxes.push({ minX: -19.0, maxX: -16.2, minZ: 6.4, maxZ: 8.4, minY: 0, maxY: 2.6 });

  // --- SITUATION 8: East Boulevard Night-Market Dumpling & Lantern Pergola (X = +18.2, Z = -7.6) ---
  const dumpY = stationHeight(18.2, -7.6);
  const dumpGroup = new THREE.Group();
  dumpGroup.position.set(18.2, dumpY, -7.6);
  addBox(dumpGroup, 2.6, 0.95, 1.3, 0, 0.48, 0, pbr.wood);
  addBox(dumpGroup, 2.9, 0.12, 1.8, 0, 2.52, 0, tarpRedMat);
  for (const dx of [-1.25, 1.25]) {
    for (const dz of [-0.7, 0.7]) addBox(dumpGroup, 0.09, 2.5, 0.09, dx, 1.25, dz, pbr.wood);
  }
  for (let l = 0; l < 4; l++) {
    const orb = new THREE.Mesh(lanternGeo, l % 2 === 0 ? pinkGlow : goldGlow);
    orb.position.set(-1.05 + l * 0.7, 2.22, 0.82);
    dumpGroup.add(orb);
  }
  // Stacked bamboo dumpling steamer baskets!
  for (let s = 0; s < 3; s++) {
    const bsk = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 10)), pbr.wood);
    bsk.position.set(-0.55 + s * 0.55, 1.04 + (s === 1 ? 0.16 : 0), 0);
    dumpGroup.add(bsk);
  }
  g.add(dumpGroup);
  spawnSteam(18.2, dumpY + 1.3, -7.6, 3);
  solids.boxes.push({ minX: 16.8, maxX: 19.6, minZ: -8.5, maxZ: -6.7, minY: 0, maxY: 2.6 });

  await breathe();

  // =========================================================================
  // 4. EAST & WEST BOULEVARD ELEVATED EXPRESSWAY OVERPASSES + FLANK TOWERS!
  // =========================================================================
  interface SkyTrafficStreak {
    mesh: THREE.Mesh;
    x: number;
    zMin: number;
    zMax: number;
    dir: 1 | -1;
    speed: number;
    z: number;
  }
  const skyStreaks: SkyTrafficStreak[] = [];
  for (const ex of [-22.5, 22.5]) {
    // Elevated highway deck spanning cleanly across the E-W boulevard at Y = 8.4m (well above trolley catenary 4.3m!)
    addBox(g, 3.6, 0.55, 21.5, ex, 8.4, 0, pbr.concrete);
    addBox(g, 0.18, 0.85, 21.5, ex - 1.75, 8.95, 0, pbr.steel);
    addBox(g, 0.18, 0.85, 21.5, ex + 1.75, 8.95, 0, pbr.steel);
    addBox(g, 0.1, 0.1, 21.5, ex + (ex < 0 ? 1.85 : -1.85), 8.2, 0, ex < 0 ? pinkGlow : cyanGlow);
    // Support piers safely outside the E-W vehicle boulevard (Z = ±8.2)
    for (const pz of [-8.2, 8.2]) {
      addBox(g, 1.1, 8.4, 1.1, ex, 4.2, pz, pbr.concrete);
      solids.boxes.push({ minX: ex - 0.6, maxX: ex + 0.6, minZ: pz - 0.6, maxZ: pz + 0.6, minY: 0, maxY: 8.4 });
    }
    // Animated futuristic expressway light-streaks gliding across the elevated bridge!
    for (let k = 0; k < 2; k++) {
      const dir: 1 | -1 = k === 0 ? 1 : -1;
      const streak = new THREE.Mesh(
        res.geo(new THREE.BoxGeometry(0.42, 0.24, 2.2)),
        dir === 1 ? cyanGlow : pinkGlow,
      );
      const sx = ex + dir * 0.72;
      const startZ = dir === 1 ? -9.5 : 9.5;
      streak.position.set(sx, 8.92, startZ);
      g.add(streak);
      skyStreaks.push({ mesh: streak, x: sx, zMin: -10.2, zMax: 10.2, dir, speed: 9.5 + k * 2.8, z: startZ });
    }
  }

  // 8 Mid-Ring Flank Mid-Rise Buildings + 24 Boundary-to-Boundary Blender Megastructures!
  // ALL 32 sculpted Blender buildings render in just 2 GPU-instanced batches (~20 draw calls total instead of 7,450+!)
  const tenementTransforms: InstanceTransform[] = [];
  const towerTransforms: InstanceTransform[] = [];

  for (let i = 7; i < DISTRICT_BUILDING_FOOTPRINTS.length; i++) {
    const fp = DISTRICT_BUILDING_FOOTPRINTS[i];
    const w = fp.maxX - fp.minX;
    const d = fp.maxZ - fp.minZ;
    const cx = (fp.minX + fp.maxX) * 0.5;
    const cz = (fp.minZ + fp.maxZ) * 0.5;
    tenementTransforms.push({
      x: cx,
      y: 0,
      z: cz,
      ry: (i % 4) * (Math.PI / 2),
      sx: w / 8.0,
      sy: fp.height / 17.5,
      sz: d / 8.0,
    });
    solids.boxes.push({ minX: fp.minX, maxX: fp.maxX, minZ: fp.minZ, maxZ: fp.maxZ, minY: 0, maxY: fp.height });
  }

  const boundaryBuildings = perf.isIPhone
    ? BOUNDARY_BLENDER_BUILDINGS.filter((_, idx) => idx % 2 === 0 || idx < 8)
    : BOUNDARY_BLENDER_BUILDINGS;
  for (let i = 0; i < boundaryBuildings.length; i++) {
    const bb = boundaryBuildings[i];
    const w = bb.maxX - bb.minX;
    const d = bb.maxZ - bb.minZ;
    const cx = (bb.minX + bb.maxX) * 0.5;
    const cz = (bb.minZ + bb.maxZ) * 0.5;
    if (bb.kind === 'tower') {
      towerTransforms.push({
        x: cx,
        y: 0,
        z: cz,
        ry: bb.rotIndex * (Math.PI / 2),
        sx: w / 11.2,
        sy: bb.height / 26.0,
        sz: d / 11.2,
      });
    } else {
      tenementTransforms.push({
        x: cx,
        y: 0,
        z: cz,
        ry: bb.rotIndex * (Math.PI / 2),
        sx: w / 8.0,
        sy: bb.height / 17.5,
        sz: d / 8.0,
      });
    }

    // Solid perimeter collider for every reachable building inside Block 32 / portal zone
    if (Math.abs(cx) < 36 && Math.abs(cz) < 42) {
      solids.boxes.push({
        minX: bb.minX,
        maxX: bb.maxX,
        minZ: bb.minZ,
        maxZ: bb.maxZ,
        minY: 0,
        maxY: bb.height,
      });
    }
  }
  if (gltfCollector) {
    gltfCollector.hiveTenement.push(...tenementTransforms);
    gltfCollector.tower.push(...towerTransforms);
  } else {
    g.add(buildInstancedGltfGroup(assets.hiveTenement.scene, tenementTransforms, 'instanced-hive-tenements'));
    g.add(buildInstancedGltfGroup(assets.tower.scene, towerTransforms, 'instanced-boundary-ziggurats'));
  }

  // 4C. GPU-INSTANCED SCULPTED BLENDER INDUSTRIAL UTILITY CLUSTERS (12 Alley & Sidewalk Props -> 7 draw calls!)
  const utilitySpots: ReadonlyArray<[number, number, number]> = [
    [-16.4, 24.5, 0],
    [16.4, 32.8, Math.PI],
    [-6.3, 15.6, Math.PI * 0.5],
    [6.3, 15.6, -Math.PI * 0.5],
    [-16.4, -23.0, 0],
    [16.8, -23.6, Math.PI],
    [-16.6, -32.2, Math.PI * 0.5],
    [16.8, -32.5, -Math.PI * 0.5],
    [-15.8, -7.8, 0],
    [15.8, -7.8, Math.PI],
    [-15.8, 7.6, 0],
    [15.8, 7.6, Math.PI],
  ];
  const utilCount = perf.isIPhone ? 6 : utilitySpots.length;
  const utilTransforms: InstanceTransform[] = [];
  for (let i = 0; i < utilCount; i++) {
    const [ux, uz, ry] = utilitySpots[i];
    const uy = stationHeight(ux, uz);
    utilTransforms.push({ x: ux, y: uy, z: uz, ry });
    solids.boxes.push({
      minX: ux - 0.95,
      maxX: ux + 0.95,
      minZ: uz - 0.85,
      maxZ: uz + 0.85,
      minY: uy,
      maxY: uy + 1.7,
    });
  }
  if (gltfCollector) {
    gltfCollector.utilityCluster.push(...utilTransforms);
  } else {
    g.add(buildInstancedGltfGroup(assets.utilityCluster.scene, utilTransforms, 'instanced-street-utilities'));
  }

  await breathe();

  // =========================================================================
  // 5. EXTENDED AVENUE & BOULEVARD SODIUM STREETLAMPS (12 Extra Lamps!)
  // =========================================================================
  const coneFadeTex = res.tex(createVolumetricConeTex());
  const lampConeMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#ffd699',
    map: coneFadeTex,
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const lampCoords: ReadonlyArray<[number, number, number]> = [
    // South & North Avenue extensions
    [-5.1, 18.2, 1], [5.1, 18.2, -1],
    [-5.1, -19.2, 1], [5.1, -19.2, -1],
    [-5.1, -33.6, 1], [5.1, -33.6, -1],
    [-5.1, 33.4, 1], [5.1, 33.4, -1],
    // East & West Boulevard extensions
    [-16.2, -6.5, 0], [-16.2, 6.5, 0],
    [16.2, -6.5, 0], [16.2, 6.5, 0],
  ];
  const poleGeo = res.geo(new THREE.CylinderGeometry(0.085, 0.12, 6.2, 8));
  const headGeo = res.geo(new THREE.BoxGeometry(0.5, 0.1, 0.28));
  const mistGeo = res.geo(new THREE.ConeGeometry(2.1, 5.4, 14, 1, true));
  const poleInst = new THREE.InstancedMesh(poleGeo, pbr.steel, lampCoords.length);
  const headInst = new THREE.InstancedMesh(headGeo, amberGlow, lampCoords.length);
  const mistInst = new THREE.InstancedMesh(mistGeo, lampConeMat, lampCoords.length);
  const dummy = new THREE.Object3D();

  lampCoords.forEach(([lx, lz, armDir], i) => {
    const ly = stationHeight(lx, lz);
    dummy.position.set(lx, ly + 3.1, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    const hx = armDir !== 0 ? lx + armDir * 1.15 : lx;
    const hz = armDir === 0 ? lz - Math.sign(lz) * 1.15 : lz;
    dummy.position.set(hx, ly + 5.95, hz);
    dummy.updateMatrix();
    headInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(hx, ly + 3.15, hz);
    dummy.updateMatrix();
    mistInst.setMatrixAt(i, dummy.matrix);

    solids.cylinders.push({ x: lx, z: lz, radius: 0.18, minY: 0, maxY: 6.2 });
  });
  poleInst.instanceMatrix.needsUpdate = true;
  headInst.instanceMatrix.needsUpdate = true;
  mistInst.instanceMatrix.needsUpdate = true;
  g.add(poleInst, headInst, mistInst);

  // =========================================================================
  // 6. 360° INSTANCED DISTANT HORIZON MEGACITY SKYLINE RING!
  //    Encircles the outer horizon (R = 54..66 m) behind the Blender city blocks!
  // =========================================================================
  const skyTowerSpecs: Array<{ x: number; z: number; w: number; h: number; d: number; rotY: number }> = [];
  const ringCount = perf.isIPhone ? 26 : 42;
  for (let i = 0; i < ringCount; i++) {
    const angle = (i / ringCount) * Math.PI * 2;
    const radius = 54.0 + (i % 3) * 4.8 + rand() * 3.0;
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;
    // Keep narrow dramatic skyline canyon sightline behind both N & S portals (|X| < 8.5 at |Z| > 46)
    if (Math.abs(tx) < 8.5 && Math.abs(tz) > 46) continue;
    // Keep distant E-W boulevard canyon open so the trolley & taxis emerge from neon distance!
    if (Math.abs(tz) < 7.2 && Math.abs(tx) > 42) continue;
    skyTowerSpecs.push({
      x: tx,
      z: tz,
      w: 8.5 + rand() * 5.8,
      h: 34 + rand() * 40,
      d: 8.5 + rand() * 5.8,
      rotY: (i % 4) * (Math.PI / 2) + (rand() - 0.5) * 0.12,
    });
  }

  const skyBoxGeo = res.geo(new THREE.BoxGeometry(1, 1, 1));
  const skyInst = new THREE.InstancedMesh(skyBoxGeo, pbr.facade, skyTowerSpecs.length);
  const crownGeo = res.geo(new THREE.BoxGeometry(1.03, 0.35, 1.03));
  const crownInst = new THREE.InstancedMesh(crownGeo, cyanGlow, skyTowerSpecs.length);
  const beaconGeo = res.geo(new THREE.SphereGeometry(0.45, 8, 6));
  const beaconMat = res.mat(new THREE.MeshBasicMaterial({ color: '#ef4444' }));
  const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconMat, skyTowerSpecs.length);

  skyTowerSpecs.forEach((t, i) => {
    dummy.position.set(t.x, t.h * 0.5, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.set(t.w, t.h, t.d);
    dummy.updateMatrix();
    skyInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, t.h + 0.18, t.z);
    dummy.scale.set(t.w, 1, t.d);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, t.h + 1.1, t.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    beaconInst.setMatrixAt(i, dummy.matrix);
  });
  skyInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  beaconInst.instanceMatrix.needsUpdate = true;
  g.add(skyInst, crownInst, beaconInst);

  // Batch all static district buildings, awnings, balconies & stalls by material (slashes ~400 draw calls -> ~15!)
  const animatedDistrictObjs = new Set<THREE.Object3D>([
    policeBeaconGroup,
    clockGroup,
    orreryGroup,
    archiveGearA,
    archiveGearB,
    holoKoiBanner,
    repairDrone,
    workBeacon,
    weldSpark,
    ...washerDrums,
    ...lanternStrings,
    ...coilGlows,
    ...buskerEqBars,
    ...skyStreaks.map(s => s.mesh),
    ...localSteam.map(p => p.mesh),
  ]);
  const districtSkipMats = new Set<THREE.Material>([workBeaconMat, weldSparkMat, beaconMat]);
  if (signAtlas) districtSkipMats.add(signAtlas.material);
  mergeStaticMeshesInGroup(g, res, {
    skipObjects: animatedDistrictObjs,
    skipMaterials: districtSkipMats,
    foldSolidColors: true,
  });

  // Interactive burst timers
  let eqBoostTimer = 0;
  let takoyakiOrders = 0;
  let mailCount = 0;

  return {
    triggerTakoyakiOrder() {
      takoyakiOrders++;
      return `🐙 Hot Sector 9 Takoyaki #${takoyakiOrders} served with bonito flakes & neon yuzu mayo — sizzling straight off the rain-side griddle!`;
    },
    triggerBuskerTip() {
      eqBoostTimer = 5.0;
      return '🎹 Dropped ¥500 into the synth-busker\'s flight case — a warm 88 BPM starlight arpeggio echoes down North Avenue!';
    },
    triggerStarMail() {
      mailCount++;
      const notes = [
        '📮 Dropped a rain-spotted postcard into the B-612 Star-Mail box — addressed to "The Rose, Three Volcanoes West."',
        '📮 Posted Star-Mail #' + mailCount + ' — the brass slot chimes softly as if five hundred million tiny bells answered.',
        '📮 Sent a drawing of a boa constrictor digesting an elephant — the florist hands you a glowing petal for the journey.',
      ];
      return notes[(mailCount - 1) % notes.length];
    },
    update(dt: number, elapsed: number) {
      // Spin Koban patrol beacon!
      policeBeaconGroup.rotation.y = elapsed * 6.5;

      // Rotate B-612 Astronomical Clock hands, interior Celestial Orrery & 2F brass gears!
      clockMinHand.rotation.z = -elapsed * 0.42;
      clockHourHand.rotation.z = -elapsed * 0.035;
      orreryGroup.rotation.y = elapsed * 0.55;
      orreryRingB.rotation.z = elapsed * 0.85;
      archiveGearA.rotation.x = elapsed * 0.48;
      archiveGearB.rotation.x = -elapsed * 0.72;

      // Tumble Laundromat washer drum glows
      for (let i = 0; i < washerDrums.length; i++) {
        washerDrums[i].rotation.x = elapsed * (2.6 + i * 0.45);
      }

      // Gently sway holographic Cyber-Koi banner & North Avenue lantern strings
      holoKoiBanner.position.y = 12.6 + Math.sin(elapsed * 1.4) * 0.22;
      for (let i = 0; i < lanternStrings.length; i++) {
        lanternStrings[i].rotation.z = Math.sin(elapsed * 1.5 + i * 1.2) * 0.015;
      }

      // Pulse Substation transformer coils
      for (let i = 0; i < coilGlows.length; i++) {
        const s = 1 + Math.sin(elapsed * 5.0 + i * 1.8) * 0.08;
        coilGlows[i].scale.set(s, 1, s);
      }

      // Animate Midnight Synth-Busker holographic EQ bars (boosted when tipped!)
      if (eqBoostTimer > 0) eqBoostTimer = Math.max(0, eqBoostTimer - dt);
      const eqBoost = eqBoostTimer > 0 ? 1.85 : 1.0;
      for (let i = 0; i < buskerEqBars.length; i++) {
        const h = (0.35 + Math.abs(Math.sin(elapsed * (5.2 + i * 1.1) + i)) * 1.15) * eqBoost;
        buskerEqBars[i].scale.y = h;
      }

      // Hover & scan Road-Crew Maintenance Drone + blink amber work beacon
      repairDrone.position.y = 1.72 + Math.sin(elapsed * 2.8) * 0.14;
      repairDrone.rotation.y = elapsed * 1.4;
      workBeaconMat.color.setHex(Math.sin(elapsed * 7.5) > 0 ? 0xfbbf24 : 0x451a03);

      // Flicker West Boulevard Cyber-Bike weld sparks intermittently
      const sparkOn = Math.sin(elapsed * 19.0) * Math.sin(elapsed * 4.3) > 0.58;
      weldSparkMat.opacity = sparkOn ? 0.92 : 0;
      weldSpark.rotation.y = elapsed * 16;

      // Glide elevated East & West expressway traffic light-streaks!
      for (const s of skyStreaks) {
        s.z += s.dir * s.speed * dt;
        if (s.dir === 1 && s.z > s.zMax) s.z = s.zMin;
        if (s.dir === -1 && s.z < s.zMin) s.z = s.zMax;
        s.mesh.position.z = s.z;
      }

      // Rise takoyaki, conduit & dumpling steam puffs
      for (const p of localSteam) {
        p.phase = (p.phase + dt * 0.46) % 1;
        p.mesh.position.set(
          p.baseX + Math.sin(elapsed * 2.1 + p.phase * 6) * 0.12,
          p.baseY + p.phase * 1.35,
          p.baseZ + Math.cos(elapsed * 1.8 + p.phase * 5) * 0.1,
        );
        const sc = 0.5 + p.phase * 1.15;
        p.mesh.scale.setScalar(sc);
      }

      // Pulse distant skyline rooftop aviation beacons
      beaconMat.color.setHex(Math.sin(elapsed * 2.4) > 0.15 ? 0xef4444 : 0x5c1111);
    },
  };
}
