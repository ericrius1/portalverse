import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  EL_TRAIN_Y,
  FLOOR_2_Y,
  FLOOR_3_Y,
  LANDMARKS,
  LIGHTHOUSE_Y,
  LINEAR_STAIRS,
  MID_VIADUCT_Y,
  PENTHOUSE_Y,
  SEA_ROOMS_Y,
  SIDEWALK_Y,
  SPIRAL_STAIRS,
  SUB_1_Y,
  SUB_2_Y,
  UPPER_EXPRESS_Y,
  UNDERGROUND_OPENINGS,
  WALKABLE_DECKS,
  deckPieces,
  deckRoundRings,
  type LinearStair,
  type WalkableDeck,
} from './terrain';
import {
  AVENUES_X,
  CITY_HALF,
  DISTRICT,
  STREETS_Z,
  avenueHalfWidth,
  cityBlocks,
  streetHalfWidth,
  subtractRects,
  type DistrictMat,
  type KitKind,
} from './district';
import {
  createCoastalSeaMaterial,
  createHopperLightShaftMaterial,
  createHopperSkyMaterial,
  createWetAsphaltMaterial,
  type HopperShaderUniforms,
  type HopperTexturePack,
  type SampledHopperLight,
} from './shaders';
import { instanceModel, placeModel, trs, type HopperKit } from './models';

// -----------------------------------------------------------------------------------------------------
// Static box batching: thousands of axis-aligned boxes merged into one geometry per material. The typed
// arrays are built once per module (the layout is fixed) and re-wrapped in fresh BufferGeometry per mount.
// -----------------------------------------------------------------------------------------------------
interface BoxSpec {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tint?: number;
}
interface BoxArrays {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array | null;
  index: Uint32Array | Uint16Array;
  count: number;
}
const BOX_ARRAY_CACHE = new Map<string, BoxArrays>();
const FACE_DEFS: ReadonlyArray<{ n: [number, number, number]; c: Array<[number, number, number]> }> = [
  { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];
function boxArrays(key: string, list: ReadonlyArray<BoxSpec>, withColor: boolean, uvScale = 3): BoxArrays {
  const cached = BOX_ARRAY_CACHE.get(key);
  if (cached) return cached;
  const vCount = list.length * 24;
  const position = new Float32Array(vCount * 3);
  const normal = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const color = withColor ? new Float32Array(vCount * 3) : null;
  const index = vCount > 65535 ? new Uint32Array(list.length * 36) : new Uint16Array(list.length * 36);
  const tmp = new THREE.Color();
  let v = 0;
  let ii = 0;
  for (const b of list) {
    const lo = [b.minX, b.minY, b.minZ];
    const hi = [b.maxX, b.maxY, b.maxZ];
    if (color) tmp.set(b.tint ?? 0xffffff).convertSRGBToLinear();
    for (const f of FACE_DEFS) {
      const base = v;
      for (const c of f.c) {
        const x = c[0] ? hi[0] : lo[0];
        const y = c[1] ? hi[1] : lo[1];
        const z = c[2] ? hi[2] : lo[2];
        position[v * 3] = x;
        position[v * 3 + 1] = y;
        position[v * 3 + 2] = z;
        normal[v * 3] = f.n[0];
        normal[v * 3 + 1] = f.n[1];
        normal[v * 3 + 2] = f.n[2];
        // World-scaled UVs so brick / tile textures keep their size on every box.
        const u = f.n[0] !== 0 ? z : x;
        const w = f.n[1] !== 0 ? z : y;
        uv[v * 2] = u / uvScale;
        uv[v * 2 + 1] = w / uvScale;
        if (color) {
          color[v * 3] = tmp.r;
          color[v * 3 + 1] = tmp.g;
          color[v * 3 + 2] = tmp.b;
        }
        v++;
      }
      index[ii++] = base;
      index[ii++] = base + 1;
      index[ii++] = base + 2;
      index[ii++] = base;
      index[ii++] = base + 2;
      index[ii++] = base + 3;
    }
  }
  const out: BoxArrays = { position, normal, uv, color, index, count: list.length };
  BOX_ARRAY_CACHE.set(key, out);
  return out;
}
function boxGeometry(a: BoxArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2));
  if (a.color) g.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Surface look of a deck (district decks carry a style; hand-built ones pick by height / id). */
type DeckLook = 'paving' | 'roofTar' | 'ironDeck' | 'planks' | 'cedar' | 'deco' | 'oakFloor' | 'tileFloor' | 'track' | 'cellar' | 'subway' | 'vault' | 'indoorStone';
const INDOOR_HAND_DECKS = new Set(['2f-chop-suey-floor', '2f-ny-movie-balcony', '2f-early-sunday-gallery']);
export function deckLook(d: WalkableDeck): DeckLook {
  switch (d.style) {
    case 'oak':
      return 'oakFloor';
    case 'planks':
      return 'planks';
    case 'roof':
      return 'roofTar';
    case 'iron':
      return 'ironDeck';
    case 'tile':
      return 'tileFloor';
    case 'track':
      return 'track';
    case 'concrete':
      return 'cellar';
    default:
      break;
  }
  if (d.topY < -5) return 'vault';
  if (d.topY < 0) return 'subway';
  if (INDOOR_HAND_DECKS.has(d.id)) return 'indoorStone';
  if (d.topY >= LIGHTHOUSE_Y - 1) return 'cedar';
  if (d.topY >= PENTHOUSE_Y - 1) return 'deco';
  if (d.topY >= SEA_ROOMS_Y - 1) return 'cedar';
  if (d.topY >= EL_TRAIN_Y - 1) return 'planks';
  return 'paving';
}
/** Decks open to the sky (rain wets them). */
export const OUTDOOR_DECK_LOOKS: ReadonlySet<DeckLook> = new Set(['paving', 'roofTar', 'ironDeck', 'planks', 'cedar', 'deco']);
export function stairLook(s: LinearStair): 'stoneOut' | 'stoneIn' | 'oak' | 'iron' {
  if (s.style === 'iron') return 'iron';
  if (s.style === 'oak') return 'oak';
  if (s.id === 'ny-movie-balcony-stair' || Math.max(s.startY, s.endY) <= 0) return 'stoneIn';
  return 'stoneOut';
}

function groundBatches(): { roads: BoxArrays; walks: BoxArrays } {
  const roads: BoxSpec[] = [];
  const walks: BoxSpec[] = [];
  if (!BOX_ARRAY_CACHE.has('ground:roads')) {
    for (const a of AVENUES_X) {
      const hw = avenueHalfWidth(a);
      roads.push({ minX: a - hw, maxX: a + hw, minY: -0.4, maxY: 0, minZ: -CITY_HALF, maxZ: CITY_HALF });
    }
    for (const z of STREETS_Z) {
      const hw = streetHalfWidth(z);
      roads.push({ minX: -CITY_HALF, maxX: CITY_HALF, minY: -0.4, maxY: 0, minZ: z - hw, maxZ: z + hw });
    }
    for (const blk of cityBlocks()) {
      const holes = UNDERGROUND_OPENINGS.filter((o) => o.minX < blk.maxX && o.maxX > blk.minX && o.minZ < blk.maxZ && o.maxZ > blk.minZ);
      for (const r of subtractRects(blk, holes)) walks.push({ ...r, minY: SIDEWALK_Y - 0.54, maxY: SIDEWALK_Y });
    }
  }
  return { roads: boxArrays('ground:roads', roads, false, 4), walks: boxArrays('ground:sidewalks', walks, false, 4) };
}

let DECK_BATCHES: Map<DeckLook, BoxArrays> | null = null;
function deckBatches(): Map<DeckLook, BoxArrays> {
  if (DECK_BATCHES) return DECK_BATCHES;
  const byLook = new Map<DeckLook, BoxSpec[]>();
  for (const d of WALKABLE_DECKS) {
    const look = deckLook(d);
    let arr = byLook.get(look);
    if (!arr) byLook.set(look, (arr = []));
    for (const r of deckPieces(d)) arr.push({ minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ, minY: d.topY - 0.36, maxY: d.topY });
  }
  const out = new Map<DeckLook, BoxArrays>();
  for (const [look, list] of byLook) out.set(look, boxArrays(`decks:${look}`, list, false, 3));
  DECK_BATCHES = out;
  return out;
}

const TINTED_DISTRICT_MATS: ReadonlyArray<DistrictMat> = ['wall', 'plaster', 'oak', 'wood', 'fabric', 'tile', 'glow', 'glass', 'granite'];
let DISTRICT_BATCHES: Map<DistrictMat, BoxArrays> | null = null;
function districtBatches(): Map<DistrictMat, BoxArrays> {
  if (DISTRICT_BATCHES) return DISTRICT_BATCHES;
  const byMat = new Map<DistrictMat, BoxSpec[]>();
  for (const b of DISTRICT.boxes) {
    let arr = byMat.get(b.mat);
    if (!arr) byMat.set(b.mat, (arr = []));
    arr.push(b);
  }
  const out = new Map<DistrictMat, BoxArrays>();
  for (const [mat, list] of byMat) out.set(mat, boxArrays(`district:${mat}`, list, TINTED_DISTRICT_MATS.includes(mat), mat === 'tile' ? 1.2 : 3));
  DISTRICT_BATCHES = out;
  return out;
}

/**
 * Precompute (once per page) the deck cut-outs and the merged geometry arrays the architecture needs, in
 * small slices. Call `await prewarmHopperArchitecture(ctx.breathe)` before `buildHopperArchitecture` so the
 * synchronous build only wraps cached arrays (~80 ms of first-mount work becomes a few ms).
 */
export async function prewarmHopperArchitecture(breathe: () => Promise<void>): Promise<void> {
  let n = 0;
  for (const d of WALKABLE_DECKS) {
    deckPieces(d);
    if (++n % 12 === 0) await breathe();
  }
  groundBatches();
  await breathe();
  deckBatches();
  await breathe();
  districtBatches();
  await breathe();
}

export interface ResourceBag {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  dispose: () => void;
}

export function createResourceBag(): ResourceBag {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  return {
    geometries,
    materials,
    trackGeo<T extends THREE.BufferGeometry>(g: T): T {
      geometries.push(g);
      return g;
    },
    trackMat<T extends THREE.Material>(m: T): T {
      materials.push(m);
      return m;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      geometries.length = 0;
      materials.length = 0;
    },
  };
}

export interface HopperArchitectureHandles {
  root: THREE.Group;
  bag: ResourceBag;
  barberPoleCylinder: THREE.Object3D;
  lighthouseBeaconPivot: THREE.Group;
  pointLights: readonly [THREE.PointLight, THREE.PointLight, THREE.PointLight];
  hemiLight: THREE.HemisphereLight;
  dirLight: THREE.DirectionalLight;
  emissiveLampMaterials: THREE.MeshStandardNodeMaterial[];
  /** Materials of outdoor horizontal surfaces open to the sky (sidewalks, plazas, roofs, bridges, outdoor decks & stair treads). */
  wetSurfaceMaterials: THREE.MeshStandardNodeMaterial[];
  updateLighting: (
    sampled: SampledHopperLight,
    playerPos: THREE.Vector3 | null,
    elapsed: number,
  ) => void;
  drawCallEstimate: number;
}

function makeMat(
  bag: ResourceBag,
  opts: {
    color: string | number;
    roughness?: number;
    metalness?: number;
    emissive?: string | number;
    emissiveIntensity?: number;
    map?: THREE.Texture;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
  },
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(opts.color),
    roughness: opts.roughness ?? 0.78,
    metalness: opts.metalness ?? 0.08,
    map: opts.map ?? null,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
  });
  if (opts.emissive !== undefined) {
    mat.emissive = new THREE.Color(opts.emissive);
    mat.emissiveIntensity = opts.emissiveIntensity ?? 1.0;
  }
  return bag.trackMat(mat);
}

/**
 * Builds the complete Edward Hopper 1940s New York & Coastal Light architectural world:
 * - Painterly sky dome & Atlantic coastal sea plane (at Y = 57.6 m)
 * - Unobstructed Greenwich Avenue + 14th St boulevard with open stairwell cutouts
 * - All iconic Hopper landmarks: Phillies Nighthawks Diner, Early Sunday Morning Row + Barber Pole,
 *   New York Movie Crimson Theatre, 2F Chop Suey Parlor, Mobilgas Roadside Canopy + Spruce Pines,
 *   Sub-1 IND Subway & Sub-2 Boiler Vault, Elevated Iron El-Train Platform, Rooms by the Sea (58 m),
 *   Art Deco Sandstone Penthouse (115 m), and Cape Cod Whitewashed Lighthouse Belvedere (165 m)
 * - 3 Monumental Walkable Spiral Staircases + 7 Wide Linear Stairways (GPU-instanced treads & railings)
 * - Dense GPU-instanced 1940s Manhattan brownstone & Art Deco skyline + streetlamps + diagonal light shafts
 * - Unified Zone-Pooled 3-PointLight Rig (strictly <= 3 PointLights total!)
 */
export function buildHopperArchitecture(
  textures: HopperTexturePack,
  shaderUniforms: HopperShaderUniforms,
  kit?: HopperKit,
): HopperArchitectureHandles {
  const bag = createResourceBag();
  const root = new THREE.Group();
  root.name = 'hopper-architecture-root';

  let drawCallEstimate = 0;
  const addMesh = (mesh: THREE.Object3D, parent: THREE.Object3D = root) => {
    parent.add(mesh);
    if (mesh instanceof THREE.Mesh || mesh instanceof THREE.InstancedMesh) {
      drawCallEstimate += 1;
    } else {
      mesh.traverse((o) => {
        if (o !== mesh && (o as THREE.Mesh).isMesh) drawCallEstimate += 1;
      });
    }
    return mesh;
  };
  const M = kit?.models;

  // Shared core materials (kept deliberately compact to minimize shader permutations & draw calls)
  const matAsphalt = bag.trackMat(createWetAsphaltMaterial(shaderUniforms));
  const matBrick = makeMat(bag, { color: '#c97a5b', map: textures.brick, roughness: 0.86 });
  const matTerracotta = makeMat(bag, { color: '#a84f37', roughness: 0.82 });
  const matOchre = makeMat(bag, { color: '#c48b48', roughness: 0.80 });
  const matArtDeco = makeMat(bag, { color: '#d4c6ab', map: textures.artDecoStone, roughness: 0.72 });
  const matBrass = makeMat(bag, { color: '#c89e4c', roughness: 0.34, metalness: 0.76 });
  const matDarkIron = makeMat(bag, { color: '#1e2c2a', roughness: 0.56, metalness: 0.55 });
  const matElGreenIron = makeMat(bag, { color: '#263b33', roughness: 0.62, metalness: 0.45 });
  const matEmeraldTrim = makeMat(bag, { color: '#1a4f43', roughness: 0.42, metalness: 0.18 });
  const matCrimson = makeMat(bag, { color: '#7a1921', roughness: 0.74, metalness: 0.08 });
  const matMahogany = makeMat(bag, { color: '#4c2618', roughness: 0.44, metalness: 0.14 });
  const matWhitePlaster = makeMat(bag, { color: '#ece7da', roughness: 0.85 });
  const matCeladon = makeMat(bag, { color: '#8ab09d', roughness: 0.72 });
  const matWarmOak = makeMat(bag, { color: '#b4824d', roughness: 0.66 });
  const matSubwayTile = makeMat(bag, { color: '#d7dcd2', map: textures.subwayTile, roughness: 0.42 });
  const matPineDark = makeMat(bag, { color: '#11211b', roughness: 0.92 });
  const matSilhouette = makeMat(bag, { color: '#191d24', roughness: 0.86 });

  // Outdoor walking surfaces (kept separate from interior floors so rain.ts can wet only the outdoors)
  const matPaving = makeMat(bag, { color: '#6b675e', roughness: 0.88, metalness: 0.05 });
  const matRoofTar = makeMat(bag, { color: '#3d3833', roughness: 0.9, metalness: 0.04 });
  const matIronDeck = makeMat(bag, { color: '#2c3532', roughness: 0.6, metalness: 0.45 });
  const matPlanks = makeMat(bag, { color: '#a87a4c', roughness: 0.7 });
  const matCedarOut = makeMat(bag, { color: '#9c7858', roughness: 0.8 });
  const matDecoOut = makeMat(bag, { color: '#d4c6ab', map: textures.artDecoStone, roughness: 0.72 });
  const wetSurfaceMaterials: THREE.MeshStandardNodeMaterial[] = [matPaving, matRoofTar, matIronDeck, matPlanks, matCedarOut, matDecoOut];
  // Interior / underground floors
  const matOakFloor = makeMat(bag, { color: '#a8784a', roughness: 0.62 });
  const matTileFloor = makeMat(bag, { color: '#cfcfc4', map: textures.subwayTile, roughness: 0.5 });
  const matTrackBed = makeMat(bag, { color: '#2a2724', roughness: 0.95 });
  const matCellar = makeMat(bag, { color: '#5e5850', roughness: 0.9 });
  const matSubwayFloor = makeMat(bag, { color: '#6b675e', roughness: 0.88, metalness: 0.05 });
  const deckMaterial: Record<DeckLook, THREE.Material> = {
    paving: matPaving,
    roofTar: matRoofTar,
    ironDeck: matIronDeck,
    planks: matPlanks,
    cedar: matCedarOut,
    deco: matDecoOut,
    oakFloor: matOakFloor,
    tileFloor: matTileFloor,
    track: matTrackBed,
    cellar: matCellar,
    subway: matSubwayFloor,
    vault: matBrick,
    indoorStone: matSubwayFloor,
  };

  const emissiveLampMaterials: THREE.MeshStandardNodeMaterial[] = [];
  const makeGlowMat = (color: string, emissive: string, intensity: number) => {
    const m = makeMat(bag, { color, emissive, emissiveIntensity: intensity, roughness: 0.3 });
    emissiveLampMaterials.push(m);
    return m;
  };

  const matDinerGlow = makeGlowMat('#f4e2a8', '#f0c86d', 1.55);
  const matDinerGlass = makeMat(bag, {
    color: '#c7f5df',
    map: textures.dinerGlass,
    emissive: '#3b9178',
    emissiveIntensity: 0.65,
    transparent: true,
    opacity: 0.62,
    roughness: 0.12,
    metalness: 0.15,
  });
  emissiveLampMaterials.push(matDinerGlass);
  const matWarmLamp = makeGlowMat('#ffdf9e', '#ffc866', 1.9);
  const matGoldMarquee = makeGlowMat('#ffe4a1', '#ffba42', 1.7);
  const matCrimsonGlow = makeGlowMat('#ff5d47', '#e02820', 1.5);
  const matSunPatch = makeGlowMat('#ffe5a8', '#ffd170', 0.95);
  const matCoalGlow = makeGlowMat('#ff7a2e', '#ff4d12', 2.0);
  const matLightShaftGold = bag.trackMat(createHopperLightShaftMaterial(shaderUniforms, '#ffd485'));
  const matLightShaftEmerald = bag.trackMat(createHopperLightShaftMaterial(shaderUniforms, '#72e0bc'));

  // 1. PAINTERLY HOPPER SKY DOME + ATLANTIC COASTAL SEA HORIZON (visible from Rooms by the Sea & Lighthouse!)
  const skyDome = new THREE.Mesh(
    bag.trackGeo(new THREE.SphereGeometry(185, 32, 20)),
    bag.trackMat(createHopperSkyMaterial(shaderUniforms)),
  );
  skyDome.name = 'hopper-sky-dome';
  // The dome follows the viewer (inside every camera far plane) and draws first without depth, so the
  // 700 m city never pokes through it.
  skyDome.renderOrder = -100;
  skyDome.frustumCulled = false;
  addMesh(skyDome);

  // Shimmering Atlantic sea stretching East (+X) from Rooms by the Sea threshold (Y = 57.55 m)
  const coastalSea = new THREE.Mesh(
    bag.trackGeo(new THREE.PlaneGeometry(760, 1500, 1, 1)),
    bag.trackMat(createCoastalSeaMaterial(shaderUniforms)),
  );
  coastalSea.rotation.x = -Math.PI / 2;
  // A dream-sea at the height of Rooms by the Sea: the eastern city's low roofs sink under it, its towers rise through.
  coastalSea.position.set(420, SEA_ROOMS_Y - 0.45, 0);
  coastalSea.name = 'hopper-coastal-sea';
  addMesh(coastalSea);

  // Lower harbor water apron far beneath the outer island edges (Y = -20 m)
  const harborSea = new THREE.Mesh(
    bag.trackGeo(new THREE.PlaneGeometry(2400, 2400, 1, 1)),
    bag.trackMat(createCoastalSeaMaterial(shaderUniforms)),
  );
  harborSea.rotation.x = -Math.PI / 2;
  harborSea.position.set(0, -20.5, 0);
  addMesh(harborSea);

  // 2. STREET PLATE & SIDEWALKS (assembled cleanly around the 3 underground stairwell cutouts!)
  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    parent: THREE.Object3D = root,
  ) => {
    const m = new THREE.Mesh(bag.trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    addMesh(m, parent);
    return m;
  };

  // The whole street plate: every avenue & cross street (wet asphalt, top Y = 0) and every block's sidewalk
  // (top Y = +0.14) with stairwells, cellar stairs and station entrances cut out. One mesh per material.
  {
    const ground = groundBatches();
    const roadMesh = new THREE.Mesh(bag.trackGeo(boxGeometry(ground.roads)), matAsphalt);
    roadMesh.name = 'hopper-roads';
    addMesh(roadMesh);
    const walkMesh = new THREE.Mesh(bag.trackGeo(boxGeometry(ground.walks)), matPaving);
    walkMesh.name = 'hopper-sidewalks';
    addMesh(walkMesh);
  }

  // 3. ICONIC HERO LANDMARKS (all distinctly Edward Hopper!)

  // 3A. PHILLIES NIGHTHAWKS DINER (NW Corner: X -15.5..-6.2, Z -15.5..-6.6, Ground 0.14 m)
  const dinerGroup = new THREE.Group();
  dinerGroup.name = 'landmark-nighthawks-diner';
  root.add(dinerGroup);
  if (!M) {
    // Warm glowing interior back wall + ceiling + emerald porcelain wainscot base
    addBox(2.2, 4.1, 8.2, -13.9, 2.2, -11.2, matDinerGlow, dinerGroup);
    addBox(9.2, 0.35, 8.8, -10.8, 4.25, -11.2, matEmeraldTrim, dinerGroup);
    addBox(8.6, 0.95, 0.35, -10.6, 0.62, -6.9, matEmeraldTrim, dinerGroup); // South bulkhead below glass
    addBox(0.35, 0.95, 8.2, -6.4, 0.62, -11.0, matEmeraldTrim, dinerGroup); // East bulkhead below glass
    // Signature curved-look emerald corner window panes (East & South glazing)
    addBox(8.2, 2.8, 0.12, -10.6, 2.55, -6.9, matDinerGlass, dinerGroup);
    addBox(0.12, 2.8, 7.8, -6.4, 2.55, -11.0, matDinerGlass, dinerGroup);
    // Phillies 5c illuminated fascia sign above corner prow
    const matPhilliesSign = makeMat(bag, {
      color: '#ffffff',
      map: textures.signNighthawks,
      emissive: '#d8a84a',
      emissiveIntensity: 0.72,
      roughness: 0.35,
    });
    emissiveLampMaterials.push(matPhilliesSign);
    addBox(8.8, 1.0, 0.22, -10.6, 3.82, -6.75, matPhilliesSign, dinerGroup);
    addBox(0.22, 1.0, 8.4, -6.25, 3.82, -11.0, matPhilliesSign, dinerGroup);
    // Mahogany horseshoe counter, twin chrome coffee urns & red-vinyl barstools
    addBox(5.2, 1.02, 0.9, -10.4, 0.65, -9.8, matMahogany, dinerGroup);
    addBox(0.9, 1.02, 4.0, -8.2, 0.65, -11.4, matMahogany, dinerGroup);
    const urnGeo = bag.trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.72, 12));
    const urn1 = new THREE.Mesh(urnGeo, matBrass);
    urn1.position.set(-12.2, 1.5, -10.2);
    addMesh(urn1, dinerGroup);
    const urn2 = new THREE.Mesh(urnGeo, matBrass);
    urn2.position.set(-12.2, 1.5, -11.2);
    addMesh(urn2, dinerGroup);
    // Quiet Nighthawks silhouettes (counterman in white + 3 regulars in dark fedora/red dress)
    const figGeo = bag.trackGeo(new THREE.CylinderGeometry(0.22, 0.28, 1.35, 10));
    const headGeo = bag.trackGeo(new THREE.SphereGeometry(0.18, 10, 8));
    const regulars: ReadonlyArray<{ x: number; z: number; mat: THREE.Material }> = [
      { x: -11.4, z: -10.8, mat: matWhitePlaster }, // Soda jerk in white jacket
      { x: -9.8, z: -8.9, mat: matSilhouette },    // Man in fedora
      { x: -8.8, z: -8.9, mat: matCrimson },       // Woman in red dress
      { x: -7.5, z: -11.4, mat: matSilhouette },   // Solitary man facing away
    ];
    for (const reg of regulars) {
      const body = new THREE.Mesh(figGeo, reg.mat);
      body.position.set(reg.x, 1.05, reg.z);
      addMesh(body, dinerGroup);
      const head = new THREE.Mesh(headGeo, matOchre);
      head.position.set(reg.x, 1.88, reg.z);
      addMesh(head, dinerGroup);
    }
  } else {
    addMesh(placeModel(M.diner, 'model-nighthawks-diner'), dinerGroup);
    // Stools (tools/build_hopper_landmarks.py, "stools along the outside of the counter"): 8 stools on the
    // path rounded_L(-12.6, -9.27, -8.87, -14.2, 1.58). South run at z = -9.27 (customers face -Z, the
    // counter), the prow arc, then the east run at x = -8.87 (customers face -X). Rotation about Y by
    // theta maps the figures' +X facing to (cos, 0, -sin). Seated origin = floor under the stool centre.
    //   stool 1 (-11.06, -9.27)  lone man, back to the street    theta = pi/2   (faces -Z)
    //   stool 4 (-8.90, -10.58)  woman in red, on the prow arc    theta = 2.97   (faces the counter)
    //   stool 5 (-8.87, -11.52)  her companion in the fedora     theta = pi     (faces -X)
    // The counterman stands in the well behind the counter (between it and the back bar at x = -12),
    // turned toward the couple.
    addMesh(
      instanceModel(M.counterman, [trs(-10.75, SIDEWALK_Y, -11.15, -0.32)], 'diner-counterman').group,
      dinerGroup,
    );
    addMesh(
      instanceModel(
        M.manFedoraSeated,
        [trs(-11.06, SIDEWALK_Y, -9.27, Math.PI / 2), trs(-8.87, SIDEWALK_Y, -11.52, Math.PI)],
        'diner-men',
      ).group,
      dinerGroup,
    );
    addMesh(
      instanceModel(M.womanRedSeated, [trs(-8.896, SIDEWALK_Y, -10.582, 2.97)], 'diner-woman').group,
      dinerGroup,
    );
  }

  // 3B. EARLY SUNDAY MORNING TERRACOTTA SHOPFRONTS (SE Row: X +8.2..+15.4, Z +8.5..+23.5)
  const sundayGroup = new THREE.Group();
  sundayGroup.name = 'landmark-early-sunday-morning';
  root.add(sundayGroup);
  const dummy = new THREE.Object3D();
  let barberPoleCylinder: THREE.Object3D;
  if (!M) {
    addBox(6.6, 8.4, 14.4, 11.8, 4.34, 16.0, matBrick, sundayGroup);
    // Bold terracotta cornice, ochre sill & 3F Rooftop Atelier skylight parapet
    addBox(7.2, 0.55, 15.0, 11.7, FLOOR_3_Y - 0.05, 16.0, matTerracotta, sundayGroup);
    addBox(0.32, 0.95, 14.4, 8.2, FLOOR_3_Y + 0.48, 16.0, matTerracotta, sundayGroup);
    addBox(0.45, 0.4, 14.8, 8.4, 4.3, 16.0, matEmeraldTrim, sundayGroup);
    // Iconic red-and-white spinning BARBER POLE at sidewalk curb
    const barberBase = addBox(0.55, 0.55, 0.55, LANDMARKS.barberPole.x, 0.42, LANDMARKS.barberPole.z, matCrimson, sundayGroup);
    barberBase.name = 'barber-pole-base';
    const barberMat = makeMat(bag, { color: '#f3eee2', emissive: '#b42b2b', emissiveIntensity: 0.35, roughness: 0.25 });
    const barberPoleMesh = new THREE.Mesh(bag.trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 1.75, 14)), barberMat);
    barberPoleMesh.position.set(LANDMARKS.barberPole.x, 1.55, LANDMARKS.barberPole.z);
    addMesh(barberPoleMesh, sundayGroup);
    // Spiral red stripe ring accents attached to barberPoleCylinder so rotating it spins visibly!
    for (let k = 0; k < 4; k++) {
      const stripe = new THREE.Mesh(bag.trackGeo(new THREE.TorusGeometry(0.185, 0.035, 6, 14)), matCrimson);
      stripe.rotation.x = Math.PI / 2 + 0.38;
      stripe.position.y = -0.58 + k * 0.38;
      barberPoleMesh.add(stripe);
    }
    const barberGlobe = new THREE.Mesh(bag.trackGeo(new THREE.SphereGeometry(0.22, 12, 10)), matWarmLamp);
    barberGlobe.position.set(LANDMARKS.barberPole.x, 2.55, LANDMARKS.barberPole.z);
    addMesh(barberGlobe, sundayGroup);
    // Iconic dark-green fire hydrant further down the sunny brick row
    const hydrant = new THREE.Mesh(bag.trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.88, 10)), matEmeraldTrim);
    hydrant.position.set(7.1, 0.58, 20.6);
    addMesh(hydrant, sundayGroup);
    barberPoleCylinder = barberPoleMesh;
  } else {
    addMesh(placeModel(M.earlySunday, 'model-early-sunday-row'), sundayGroup);
    // Spinning barber pole: pivot group at the pole's base so rotation.y spins the modeled helical stripes.
    const pole = placeModel(M.barberPole, 'model-barber-pole');
    pole.position.set(LANDMARKS.barberPole.x, SIDEWALK_Y, LANDMARKS.barberPole.z);
    addMesh(pole, sundayGroup);
    barberPoleCylinder = pole;
  }

  // 3C. NEW YORK MOVIE CRIMSON THEATRE (SW Corner: X -15.4..-6.8, Z +9.0..+18.6)
  const theatreGroup = new THREE.Group();
  theatreGroup.name = 'landmark-ny-movie';
  root.add(theatreGroup);
  if (!M) {
    addBox(3.4, 8.6, 9.2, -13.9, 4.44, 13.8, matCrimson, theatreGroup);
    // Deep crimson lobby drapery pilasters & gold-lit Art Deco marquee jutting toward Greenwich Ave
    addBox(4.2, 0.55, 8.2, -8.8, 4.2, 13.8, matCrimson, theatreGroup);
    const matMovieSign = makeMat(bag, {
      color: '#ffffff',
      map: textures.signNyMovie,
      emissive: '#f5bc5b',
      emissiveIntensity: 0.78,
      roughness: 0.3,
    });
    emissiveLampMaterials.push(matMovieSign);
    addBox(0.25, 1.35, 8.0, -6.65, 4.45, 13.8, matMovieSign, theatreGroup);
    addBox(4.0, 0.14, 7.6, -8.8, 3.88, 13.8, matGoldMarquee, theatreGroup); // Glowing marquee under-soffit!
    // 2F Crimson Balcony parapet & warm velvet alcove sconce
    addBox(0.28, 1.05, 8.4, -6.0, FLOOR_2_Y + 0.55, 13.8, matBrass, theatreGroup);
    const usherette = new THREE.Mesh(bag.trackGeo(new THREE.CylinderGeometry(0.22, 0.28, 1.35, 10)), matSilhouette);
    usherette.position.set(-11.4, 0.95, 11.4);
    addMesh(usherette, theatreGroup);
  } else {
    addMesh(placeModel(M.nyMovie, 'model-ny-movie'), theatreGroup);
    addMesh(instanceModel(M.usherette, [trs(-11.4, SIDEWALK_Y, 11.4, Math.PI / 2)], 'ny-movie-usherette').group, theatreGroup);
  }

  // 3D. 2F CHOP SUEY TEA PARLOR (NW 2nd Floor: Y = 4.4 m above Nighthawks)
  const chopGroup = new THREE.Group();
  chopGroup.name = 'landmark-chop-suey';
  root.add(chopGroup);
  // Celadon green & ivory rear wall + ceiling canopy + glowing vertical CHOP SUEY blade sign
  addBox(0.35, 3.8, 9.2, -15.2, FLOOR_2_Y + 1.9, -11.2, matCeladon, chopGroup);
  addBox(9.2, 0.35, 9.4, -10.8, FLOOR_2_Y + 3.9, -11.2, matWhitePlaster, chopGroup);
  const matChopSign = makeMat(bag, {
    color: '#ffffff',
    map: textures.signChopSuey,
    emissive: '#8fe6b6',
    emissiveIntensity: 0.72,
    roughness: 0.35,
  });
  emissiveLampMaterials.push(matChopSign);
  addBox(0.28, 4.4, 1.3, -5.8, FLOOR_2_Y + 2.6, -7.2, matChopSign, chopGroup);
  // Marble café tables inside 2F Chop Suey Parlor
  const tableGeo = bag.trackGeo(new THREE.CylinderGeometry(0.65, 0.65, 0.08, 14));
  for (const [tx, tz] of [
    [-9.4, -9.8],
    [-11.8, -12.4],
    [-8.6, -13.2],
  ]) {
    const tbl = new THREE.Mesh(tableGeo, matWhitePlaster);
    tbl.position.set(tx, FLOOR_2_Y + 0.85, tz);
    addMesh(tbl, chopGroup);
  }

  // 3E. GAS (MOBILGAS ROADSIDE STATION, NE Corner: X +7.5..+15.5, Z -18.5..-9.5)
  const gasGroup = new THREE.Group();
  gasGroup.name = 'landmark-mobilgas';
  root.add(gasGroup);
  if (!M) {
    // Whitewashed roadside station cabin + overhanging emerald-trimmed canopy
    addBox(3.0, 3.9, 6.8, 14.0, 2.1, -14.1, matWhitePlaster, gasGroup);
    addBox(6.8, 0.42, 7.6, 11.2, 4.05, -14.1, matEmeraldTrim, gasGroup);
    const matGasSign = makeMat(bag, {
      color: '#ffffff',
      map: textures.signMobilgas,
      emissive: '#ff9661',
      emissiveIntensity: 0.65,
      roughness: 0.35,
    });
    emissiveLampMaterials.push(matGasSign);
    addBox(0.24, 1.1, 6.6, 7.75, 4.28, -14.1, matGasSign, gasGroup);
    // Three tall iconic 1940s scarlet glass-globe fuel pumps
    for (let p = 0; p < 3; p++) {
      const pz = -16.2 + p * 2.1;
      addBox(0.55, 1.75, 0.55, 9.6, 1.02, pz, matCrimson, gasGroup);
      const globe = new THREE.Mesh(bag.trackGeo(new THREE.SphereGeometry(0.26, 12, 10)), matCrimsonGlow);
      globe.position.set(9.6, 2.15, pz);
      addMesh(globe, gasGroup);
    }
    // Dark wall of coastal pine/spruce silhouettes right behind Gas (iconic Hopper contrast!)
    const pineGeo = bag.trackGeo(new THREE.ConeGeometry(1.8, 10.5, 7));
    const pineMesh = new THREE.InstancedMesh(pineGeo, matPineDark, 14);
    for (let i = 0; i < 14; i++) {
      dummy.position.set(17.5 + (i % 2) * 2.2, 5.2, -22.0 + i * 1.45);
      dummy.scale.setScalar(0.85 + (i % 3) * 0.22);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.updateMatrix();
      pineMesh.setMatrixAt(i, dummy.matrix);
    }
    pineMesh.instanceMatrix.needsUpdate = true;
    addMesh(pineMesh, gasGroup);
  } else {
    addMesh(placeModel(M.gasStation, 'model-gas-station'), gasGroup);
    // Dark wall of coastal pines right behind Gas (iconic Hopper contrast!)
    const pines: THREE.Matrix4[] = [];
    // (kept off the 14th Street roadway, which starts at z = -5.6)
    for (let i = 0; i < 12; i++) {
      const s = 0.8 + ((i * 7) % 5) * 0.1;
      pines.push(trs(17.6 + (i % 2) * 2.3 + ((i * 3) % 4) * 0.35, SIDEWALK_Y, -23.0 + i * 1.45, i * 0.7, s));
    }
    for (const p of DISTRICT.pines) pines.push(trs(p.x, SIDEWALK_Y, p.z, p.yaw, p.s));
    addMesh(instanceModel(M.pine, pines, 'gas-pines').group, gasGroup);
  }

  // 3F. SUB-1 IND SUBWAY STATION (-4.2 m) & SUB-2 BOILER VAULT (-8.4 m)
  const subGroup = new THREE.Group();
  subGroup.name = 'landmark-underground-subway-boiler';
  root.add(subGroup);
  // Sub-1 tiled perimeter walls (North & South along the IND train tracks)
  addBox(48, 3.8, 0.4, 0, SUB_1_Y + 1.9, -25.8, matSubwayTile, subGroup);
  addBox(48, 3.8, 0.4, 0, SUB_1_Y + 1.9, 28.8, matSubwayTile, subGroup);
  // Steel IND subway I-beam columns (1 InstancedMesh)
  const subColGeo = bag.trackGeo(new THREE.BoxGeometry(0.45, 3.9, 0.45));
  const subCols = new THREE.InstancedMesh(subColGeo, matElGreenIron, 16);
  for (let i = 0; i < 16; i++) {
    const row = i < 8 ? -14.5 : -6.5;
    const colX = -21 + (i % 8) * 6;
    dummy.position.set(colX, SUB_1_Y + 1.95, row);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    subCols.setMatrixAt(i, dummy.matrix);
  }
  subCols.instanceMatrix.needsUpdate = true;
  addMesh(subCols, subGroup);
  // Sub-2 Boiler Vault brick arch & glowing coal furnace hearth
  addBox(22, 3.8, 0.5, -5.0, SUB_2_Y + 1.9, 28.8, matBrick, subGroup);
  addBox(3.4, 2.8, 2.2, -5.8, SUB_2_Y + 1.4, 15.2, matDarkIron, subGroup);
  addBox(1.8, 1.1, 0.3, -5.8, SUB_2_Y + 1.0, 16.35, matCoalGlow, subGroup); // Glowing coal firebox!

  // 3G. ELEVATED IRON "EL" TRAIN VIADUCT & PLATFORM (Y = 16.0 m) + MID (48 m) & UPPER (96 m) VIADUCTS
  const viaductGroup = new THREE.Group();
  viaductGroup.name = 'landmark-elevated-viaducts';
  root.add(viaductGroup);
  // Main El-Train iron deck girders spanning East-West along Z = -2.0 m, the whole width of the island
  const VIADUCT_LEN = CITY_HALF * 2;
  addBox(VIADUCT_LEN, 0.9, 4.4, 0, EL_TRAIN_Y - 0.55, -2.0, matElGreenIron, viaductGroup);
  // Wrought-iron shelter canopy over the 14th Street El platform, south of the track so cars pass clear
  addBox(16.0, 0.25, 3.2, 14.5, EL_TRAIN_Y + 3.6, -6.0, matElGreenIron, viaductGroup);
  // Instanced trestle legs every 28 m (kept off Greenwich Ave, the avenues and the skybridges over 14th St)
  const trestleX: number[] = [];
  for (let x = -336; x <= 336; x += 28) {
    if (AVENUES_X.some((a) => Math.abs(x - a) < avenueHalfWidth(a) + 1.5)) continue;
    if (DISTRICT.decks.some((d) => d.id.startsWith('bridge-') && d.minZ < 0 && d.maxZ > -4 && x > d.minX - 1.5 && x < d.maxX + 1.5)) continue;
    trestleX.push(x);
  }
  const trestleGeo = bag.trackGeo(new THREE.BoxGeometry(0.75, EL_TRAIN_Y, 0.75));
  const trestles = new THREE.InstancedMesh(trestleGeo, matElGreenIron, trestleX.length * 2);
  let ti = 0;
  for (const tx of trestleX) {
    for (const tz of [-4.0, 0.0]) {
      dummy.position.set(tx, EL_TRAIN_Y * 0.5, tz);
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      trestles.setMatrixAt(ti++, dummy.matrix);
    }
  }
  trestles.instanceMatrix.needsUpdate = true;
  addMesh(trestles, viaductGroup);
  // Mid-Sky Steel Viaduct (48 m, Z = -28) & Upper Art Deco Express Viaduct (96 m, Z = +26)
  addBox(VIADUCT_LEN, 1.1, 5.4, 0, MID_VIADUCT_Y - 0.65, -28.0, matDarkIron, viaductGroup);
  addBox(VIADUCT_LEN, 1.2, 5.4, 0, UPPER_EXPRESS_Y - 0.7, 26.0, matArtDeco, viaductGroup);

  // 3H. ROOMS BY THE SEA COASTAL CHAMBER (Y = 58.0 m, X +6..+26, Z -15..+8)
  const seaRoomGroup = new THREE.Group();
  seaRoomGroup.name = 'landmark-rooms-by-the-sea';
  root.add(seaRoomGroup);
  // Iconic sunlit white-plaster room walls framing an open threshold facing East (+X) to the endless sea!
  addBox(12.5, 5.4, 0.38, 15.0, SEA_ROOMS_Y + 2.7, -10.8, matWhitePlaster, seaRoomGroup); // North wall
  addBox(12.5, 5.4, 0.38, 15.0, SEA_ROOMS_Y + 2.7, 2.2, matWhitePlaster, seaRoomGroup);   // South wall
  addBox(13.0, 0.35, 13.6, 15.0, SEA_ROOMS_Y + 5.5, -4.3, matWhitePlaster, seaRoomGroup); // Ceiling slab
  // East sea-facing wall with wide dramatic open door threshold (Z -7.2..-1.8 completely open to the Atlantic!)
  addBox(0.38, 5.4, 3.6, 21.1, SEA_ROOMS_Y + 2.7, -9.0, matWhitePlaster, seaRoomGroup);
  addBox(0.38, 5.4, 4.0, 21.1, SEA_ROOMS_Y + 2.7, 0.2, matWhitePlaster, seaRoomGroup);
  addBox(0.38, 1.3, 5.4, 21.1, SEA_ROOMS_Y + 4.75, -4.5, matWhitePlaster, seaRoomGroup);
  // Iconic warm honey-oak floorboards & sharp cadmium-gold sunlight parallelogram right on the floor!
  addBox(12.4, 0.12, 13.0, 15.0, SEA_ROOMS_Y + 0.04, -4.3, matWarmOak, seaRoomGroup);
  const sunParallelogram = addBox(6.4, 0.04, 4.4, 17.6, SEA_ROOMS_Y + 0.11, -3.4, matSunPatch, seaRoomGroup);
  sunParallelogram.rotation.y = 0.24;

  // 3I. ART DECO SANDSTONE & BRASS PENTHOUSE (Y = 115.0 m, X -28..-6.5, Z -34..-13.5)
  const pentGroup = new THREE.Group();
  pentGroup.name = 'landmark-art-deco-penthouse';
  root.add(pentGroup);
  // Stepped Art Deco limestone gallery wall + brass chevron parapet
  addBox(16.0, 5.8, 0.55, -17.0, PENTHOUSE_Y + 2.9, -32.8, matArtDeco, pentGroup);
  addBox(0.45, 1.15, 19.0, -7.0, PENTHOUSE_Y + 0.6, -23.5, matBrass, pentGroup);
  addBox(20.0, 1.15, 0.45, -17.0, PENTHOUSE_Y + 0.6, -14.0, matBrass, pentGroup);
  // Hopper's Atelier Easel with framed oil study
  const matPainting = makeMat(bag, {
    color: '#ffffff',
    map: textures.oilPainting,
    emissive: '#f0cf89',
    emissiveIntensity: 0.22,
    roughness: 0.45,
  });
  addBox(2.4, 1.8, 0.12, -17.0, PENTHOUSE_Y + 2.2, -29.8, matPainting, pentGroup);
  addBox(2.6, 0.14, 0.26, -17.0, PENTHOUSE_Y + 1.25, -29.8, matMahogany, pentGroup);

  // 3J. CAPE COD WHITEWASHED LIGHTHOUSE BELVEDERE (Y = 165.0 m)
  const lightGroup = new THREE.Group();
  lightGroup.name = 'landmark-cape-cod-lighthouse';
  root.add(lightGroup);
  if (!M) {
    // Whitewashed tapered Two Lights lighthouse tower at (-22, 165, -29)
    const lighthouseTowerMesh = new THREE.Mesh(
      bag.trackGeo(new THREE.CylinderGeometry(2.0, 2.9, 17.5, 18)),
      matWhitePlaster,
    );
    lighthouseTowerMesh.position.set(-22.0, LIGHTHOUSE_Y + 8.75, -29.0);
    addMesh(lighthouseTowerMesh, lightGroup);
    // Black iron gallery walkway + crimson lantern cupola + glowing Fresnel lens drum
    const gallery = new THREE.Mesh(bag.trackGeo(new THREE.CylinderGeometry(2.55, 2.4, 0.5, 18)), matDarkIron);
    gallery.position.set(-22.0, LIGHTHOUSE_Y + 17.6, -29.0);
    addMesh(gallery, lightGroup);
    const lensDrum = new THREE.Mesh(bag.trackGeo(new THREE.CylinderGeometry(1.55, 1.55, 2.5, 16)), matWarmLamp);
    lensDrum.position.set(-22.0, LIGHTHOUSE_Y + 19.1, -29.0);
    addMesh(lensDrum, lightGroup);
    const redCap = new THREE.Mesh(bag.trackGeo(new THREE.ConeGeometry(2.15, 2.8, 16)), matCrimson);
    redCap.position.set(-22.0, LIGHTHOUSE_Y + 21.7, -29.0);
    addMesh(redCap, lightGroup);
  } else {
    addMesh(placeModel(M.lighthouse, 'model-lighthouse'), lightGroup);
  }

  // Rotating twin Fresnel light beams sweeping slowly over Manhattan!
  const lighthouseBeaconPivot = new THREE.Group();
  lighthouseBeaconPivot.position.set(-22.0, LIGHTHOUSE_Y + (M ? 19.5 : 19.2), -29.0);
  lightGroup.add(lighthouseBeaconPivot);
  const beamGeo = bag.trackGeo(new THREE.ConeGeometry(7.5, 68, 14, 1, true));
  const beam1 = new THREE.Mesh(beamGeo, matLightShaftGold);
  beam1.rotation.z = Math.PI / 2;
  beam1.position.x = 34;
  addMesh(beam1, lighthouseBeaconPivot);
  const beam2 = new THREE.Mesh(beamGeo, matLightShaftGold);
  beam2.rotation.z = -Math.PI / 2;
  beam2.position.x = -34;
  addMesh(beam2, lighthouseBeaconPivot);
  // White cedar perimeter railing around Belvedere deck
  addBox(20.5, 1.05, 0.25, -17.2, LIGHTHOUSE_Y + 0.55, -13.9, matWhitePlaster, lightGroup);
  addBox(0.25, 1.05, 20.0, -6.9, LIGHTHOUSE_Y + 0.55, -24.0, matWhitePlaster, lightGroup);

  // 4. ALL WALKABLE DECK SLABS (rendered from WALKABLE_DECKS so geometry === physics 1:1), merged per material.
  // Stairwells and building cores are cut out of each slab so nothing pokes through it.
  {
    for (const [look, arrays] of deckBatches()) {
      const mesh = new THREE.Mesh(bag.trackGeo(boxGeometry(arrays)), deckMaterial[look]);
      mesh.name = `hopper-decks-${look}`;
      addMesh(mesh);
    }
    for (const d of WALKABLE_DECKS) {
      for (const ring of deckRoundRings(d)) {
        const shape = new THREE.Shape();
        shape.moveTo(-ring.half, -ring.half);
        shape.lineTo(ring.half, -ring.half);
        shape.lineTo(ring.half, ring.half);
        shape.lineTo(-ring.half, ring.half);
        shape.closePath();
        const hole = new THREE.Path();
        hole.absarc(0, 0, ring.r, 0, Math.PI * 2, true);
        shape.holes.push(hole);
        const geo = bag.trackGeo(new THREE.ExtrudeGeometry(shape, { depth: 0.36, bevelEnabled: false, curveSegments: 40 }));
        geo.rotateX(Math.PI / 2); // extrude downward from the deck top
        const m = new THREE.Mesh(geo, deckMaterial[deckLook(d)]);
        m.position.set(ring.cx, d.topY, ring.cz);
        addMesh(m);
      }
    }
  }

  // 4B. THE GREATER CITY: enterable building shells, interiors, skybridges, tunnels, subway tube & stations
  // (district.ts), one merged mesh per material.
  {
    const vc = { vertexColors: true } as const;
    const districtMats: Record<DistrictMat, THREE.MeshStandardNodeMaterial> = {
      wall: makeMat(bag, { color: '#ffffff', map: textures.brick, roughness: 0.86 }),
      plaster: makeMat(bag, { color: '#ffffff', roughness: 0.88 }),
      trim: makeMat(bag, { color: '#1f5a4b', roughness: 0.5, metalness: 0.15 }),
      oak: makeMat(bag, { color: '#ffffff', roughness: 0.62 }),
      wood: makeMat(bag, { color: '#ffffff', roughness: 0.55 }),
      fabric: makeMat(bag, { color: '#ffffff', roughness: 0.95 }),
      tile: makeMat(bag, { color: '#ffffff', map: textures.subwayTile, roughness: 0.38 }),
      concrete: makeMat(bag, { color: '#8c877c', roughness: 0.92 }),
      iron: makeMat(bag, { color: '#263b33', roughness: 0.58, metalness: 0.5 }),
      glow: makeGlowMat('#ffe2a6', '#ffc56a', 1.35),
      glass: makeMat(bag, { color: '#ffffff', roughness: 0.18, metalness: 0.35 }),
      sun: matSunPatch,
      granite: makeMat(bag, { color: '#ffffff', roughness: 0.9 }),
    };
    for (const k of TINTED_DISTRICT_MATS) districtMats[k].vertexColors = vc.vertexColors;
    for (const [mat, arrays] of districtBatches()) {
      const m = districtMats[mat];
      const mesh = new THREE.Mesh(bag.trackGeo(boxGeometry(arrays)), m);
      mesh.name = `hopper-district-${mat}`;
      addMesh(mesh);
    }
  }

  // 5. LINEAR STAIRCASES (GPU-instanced treads, one InstancedMesh per tread look: outdoor stone, indoor stone,
  // interior oak, iron fire escapes)
  {
    const looks = { stoneOut: matPaving, stoneIn: matSubwayFloor, oak: matOakFloor, iron: matIronDeck } as const;
    const groups = new Map<keyof typeof looks, LinearStair[]>();
    for (const s of LINEAR_STAIRS) {
      const k = stairLook(s);
      let arr = groups.get(k);
      if (!arr) groups.set(k, (arr = []));
      arr.push(s);
    }
    const linearTreadGeo = bag.trackGeo(new RoundedBoxGeometry(1, 0.22, 1, 2, 0.05));
    for (const [k, list] of groups) {
      const counts = list.map((s) => Math.max(10, Math.round(Math.abs(s.endY - s.startY) * 4.5)));
      const total = counts.reduce((a, b) => a + b, 0);
      const treads = new THREE.InstancedMesh(linearTreadGeo, looks[k], total);
      treads.name = `hopper-linear-stair-treads-${k}`;
      let lIdx = 0;
      list.forEach((s, si) => {
        const count = counts[si];
        const w = s.maxX - s.minX;
        const d = s.maxZ - s.minZ;
        const cx = (s.minX + s.maxX) * 0.5;
        const cz = (s.minZ + s.maxZ) * 0.5;
        const stepLen = (s.axis === 'x' ? w : d) / count;
        for (let k2 = 0; k2 < count; k2++) {
          const t = (k2 + 0.5) / count;
          const coord = s.startCoord + (s.endCoord - s.startCoord) * t;
          const y = s.startY + (s.endY - s.startY) * t - 0.11;
          dummy.position.set(s.axis === 'x' ? coord : cx, y, s.axis === 'z' ? coord : cz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(s.axis === 'x' ? stepLen * 1.15 : w, 1, s.axis === 'z' ? stepLen * 1.15 : d);
          dummy.updateMatrix();
          treads.setMatrixAt(lIdx++, dummy.matrix);
        }
      });
      treads.instanceMatrix.needsUpdate = true;
      treads.computeBoundingSphere();
      addMesh(treads);
    }
    // Sloped side stringers anchoring every linear stair visually from bottom landing to top landing (1 InstancedMesh).
    const stringerGeo = bag.trackGeo(new THREE.BoxGeometry(1, 0.28, 0.12));
    const stringers = new THREE.InstancedMesh(stringerGeo, matDarkIron, LINEAR_STAIRS.length * 2);
    stringers.name = 'hopper-linear-stair-stringers';
    let stIdx = 0;
    for (const s of LINEAR_STAIRS) {
      const dx = s.axis === 'x' ? s.endCoord - s.startCoord : 0;
      const dz = s.axis === 'z' ? s.endCoord - s.startCoord : 0;
      const dy = s.endY - s.startY;
      const horiz = Math.hypot(dx, dz);
      const len = Math.hypot(horiz, dy) + 0.18;
      const midX = (s.minX + s.maxX) * 0.5;
      const midZ = (s.minZ + s.maxZ) * 0.5;
      const midY = (s.startY + s.endY) * 0.5 - 0.16;
      const pitch = Math.atan2(dy, s.axis === 'x' ? dx : dz);
      const sides = s.axis === 'x' ? [s.minZ + 0.08, s.maxZ - 0.08] : [s.minX + 0.08, s.maxX - 0.08];
      for (const sideCoord of sides) {
        dummy.position.set(s.axis === 'x' ? midX : sideCoord, midY, s.axis === 'z' ? midZ : sideCoord);
        if (s.axis === 'x') {
          dummy.rotation.set(0, 0, Math.atan2(dy, dx));
        } else {
          // Rotate local +X along +Z (ry = -PI/2), then tilt along slope
          dummy.rotation.set(0, -Math.PI / 2, 0);
          dummy.rotateZ(pitch);
        }
        dummy.scale.set(len, 1, 1);
        dummy.updateMatrix();
        stringers.setMatrixAt(stIdx++, dummy.matrix);
      }
    }
    stringers.instanceMatrix.needsUpdate = true;
    stringers.computeBoundingSphere();
    addMesh(stringers);
  }

  // 6. 3 MONUMENTAL WALKABLE SPIRAL STAIRCASES (GPU-Instanced treads & outer brass/iron balusters!)
  let totalSpiralTreads = 0;
  const spiralCounts = SPIRAL_STAIRS.map((sp) => {
    const steps = Math.max(36, Math.round(Math.abs(sp.endY - sp.startY) * 4.4));
    totalSpiralTreads += steps;
    return steps;
  });

  // Helper: check if a spiral point at height `y` sits inside a landing doorway opening (so balusters & rail open onto decks!)
  const isNearSpiralStop = (sp: (typeof SPIRAL_STAIRS)[number], y: number): boolean => {
    const stops = [sp.startY, ...sp.intermediateStops, sp.endY];
    for (const sy of stops) {
      if (Math.abs(y - sy) < 0.62) return true;
    }
    return false;
  };

  const spiralTreadGeo = bag.trackGeo(new RoundedBoxGeometry(1, 0.2, 1, 2, 0.05));
  const spiralTreadsMesh = new THREE.InstancedMesh(spiralTreadGeo, matArtDeco, totalSpiralTreads);
  spiralTreadsMesh.name = 'hopper-spiral-treads';
  const spiralBalusterGeo = bag.trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 1.15, 6));
  const spiralBalustersMesh = new THREE.InstancedMesh(spiralBalusterGeo, matBrass, totalSpiralTreads);
  spiralBalustersMesh.name = 'hopper-spiral-balusters';

  const colorIron = new THREE.Color('#8f543e');
  const colorDeco = new THREE.Color('#d9c7a0');
  const colorCedar = new THREE.Color('#c9b396');

  let spIdx = 0;
  let balIdx = 0;
  SPIRAL_STAIRS.forEach((sp, si) => {
    const steps = spiralCounts[si];
    const spanY = sp.endY - sp.startY;
    const totalAngle = sp.turns * Math.PI * 2;
    const midR = (sp.innerR + sp.outerR) * 0.5;
    const radialW = sp.outerR - sp.innerR;
    const treadColor =
      sp.theme === 'iron-terracotta' ? colorIron : sp.theme === 'art-deco-brass' ? colorDeco : colorCedar;

    // Central structural core column for each spiral
    const coreH = Math.abs(spanY) + 3.0;
    const coreMat =
      sp.theme === 'iron-terracotta'
        ? matDarkIron
        : sp.theme === 'art-deco-brass'
          ? matArtDeco
          : matWhitePlaster;
    const coreMesh = new THREE.Mesh(
      bag.trackGeo(new THREE.CylinderGeometry(sp.innerR * 0.88, sp.innerR * 0.88, coreH, 16)),
      coreMat,
    );
    coreMesh.position.set(sp.cx, (sp.startY + sp.endY) * 0.5 + 0.8, sp.cz);
    addMesh(coreMesh);

    const arcLen = Math.max(0.55, (Math.abs(totalAngle) / steps) * sp.outerR * 1.32);

    for (let k = 0; k < steps; k++) {
      const frac = (k + 0.5) / steps;
      const ang = sp.startAngle + totalAngle * frac;
      const y = sp.startY + spanY * frac;

      // Tread slab aligned radially along angle `ang`
      dummy.position.set(sp.cx + Math.cos(ang) * midR, y - 0.1, sp.cz + Math.sin(ang) * midR);
      dummy.rotation.set(0, -ang, 0);
      dummy.scale.set(radialW, 1, arcLen);
      dummy.updateMatrix();
      spiralTreadsMesh.setMatrixAt(spIdx, dummy.matrix);
      spiralTreadsMesh.setColorAt(spIdx, treadColor);
      spIdx++;

      // Outer handrail baluster post (open at landing stops so players step seamlessly onto decks!)
      if (!isNearSpiralStop(sp, y)) {
        dummy.position.set(
          sp.cx + Math.cos(ang) * (sp.outerR - 0.08),
          y + 0.55,
          sp.cz + Math.sin(ang) * (sp.outerR - 0.08),
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        spiralBalustersMesh.setMatrixAt(balIdx++, dummy.matrix);
      }
    }
  });
  spiralBalustersMesh.count = balIdx;
  spiralTreadsMesh.instanceMatrix.needsUpdate = true;
  if (spiralTreadsMesh.instanceColor) spiralTreadsMesh.instanceColor.needsUpdate = true;
  spiralBalustersMesh.instanceMatrix.needsUpdate = true;
  addMesh(spiralTreadsMesh);
  addMesh(spiralBalustersMesh);

  // Brass helical handrail segments between landing doorways (open at every landing stop!).
  for (const sp of SPIRAL_STAIRS) {
    const totalAngle = sp.turns * Math.PI * 2;
    const spanY = sp.endY - sp.startY;
    const r = sp.outerR - 0.08;
    const stops = [sp.startY, ...sp.intermediateStops, sp.endY].slice().sort((a, b) => a - b);
    for (let sIdx = 0; sIdx < stops.length - 1; sIdx++) {
      const yA = stops[sIdx] + 0.58;
      const yB = stops[sIdx + 1] - 0.58;
      if (yB - yA < 0.8) continue;
      const fA = (yA - sp.startY) / spanY;
      const fB = (yB - sp.startY) / spanY;
      const segTurns = Math.abs(sp.turns * (fB - fA));
      const n = Math.max(18, Math.round(segTurns * 36));
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= n; k++) {
        const f = fA + ((fB - fA) * k) / n;
        const ang = sp.startAngle + totalAngle * f;
        pts.push(new THREE.Vector3(sp.cx + Math.cos(ang) * r, sp.startY + spanY * f + 1.12, sp.cz + Math.sin(ang) * r));
      }
      const rail = new THREE.Mesh(
        bag.trackGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.055, 6, false)),
        matBrass,
      );
      rail.name = 'hopper-spiral-handrail';
      addMesh(rail);
    }
  }

  // 7. THE OUTER CITY: district.ts lays Blender kit pieces along every block frontage out to ±348 m (each one
  // also a box collider). GPU-instanced: one InstancedMesh per material per kit piece, and the two common
  // pieces split by quadrant so frustum culling drops the half of the city behind the camera.
  if (!M) {
    const towerGeo = bag.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const towerMesh = new THREE.InstancedMesh(towerGeo, matBrick, Math.max(1, DISTRICT.kit.length));
    towerMesh.name = 'hopper-skyline-towers';
    const paletteColors = [new THREE.Color('#9c523b'), new THREE.Color('#7f4938'), new THREE.Color('#baa587'), new THREE.Color('#8e7b68'), new THREE.Color('#695c54')];
    DISTRICT.kit.forEach((k, idx) => {
      dummy.position.set(k.x, k.height * 0.5, k.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(k.rect.maxX - k.rect.minX, k.height, k.rect.maxZ - k.rect.minZ);
      dummy.updateMatrix();
      towerMesh.setMatrixAt(idx, dummy.matrix);
      towerMesh.setColorAt(idx, paletteColors[idx % paletteColors.length]);
    });
    towerMesh.instanceMatrix.needsUpdate = true;
    if (towerMesh.instanceColor) towerMesh.instanceColor.needsUpdate = true;
    towerMesh.computeBoundingSphere();
    addMesh(towerMesh);
  } else {
    const split: ReadonlySet<KitKind> = new Set(['lowrise', 'walkup']);
    const buckets = new Map<string, THREE.Matrix4[]>();
    for (const k of DISTRICT.kit) {
      const key = split.has(k.kind) ? `${k.kind}:${k.x < 0 ? 'w' : 'e'}${k.z < 0 ? 'n' : 's'}` : k.kind;
      let arr = buckets.get(key);
      if (!arr) buckets.set(key, (arr = []));
      arr.push(trs(k.x, 0, k.z, k.yaw, k.sx, k.sy, k.sz));
    }
    for (const [key, mats] of buckets) {
      const kind = key.split(':')[0] as KitKind;
      addMesh(instanceModel(M[kind], mats, `skyline-${key}`).group);
    }
    addMesh(
      instanceModel(
        M.waterTower,
        DISTRICT.waterTowers.map((w) => trs(w.x, w.y, w.z, w.yaw)),
        'skyline-water-towers',
      ).group,
    );
  }

  // 8. 1940s GREENWICH VILLAGE GOOSENECK STREETLAMPS (2 InstancedMeshes: posts + glowing amber globes)
  const lampPositions: Array<[number, number, number]> = [];
  for (const z of [-30, -20, -8, 8, 20, 30]) {
    lampPositions.push([-5.2, SIDEWALK_Y, z]);
    lampPositions.push([5.2, SIDEWALK_Y, z]);
  }
  for (const x of [-28, -18, 18, 28]) {
    lampPositions.push([x, SIDEWALK_Y, -6.2]);
    lampPositions.push([x, SIDEWALK_Y, 6.2]);
  }
  // El-Train platform & Coastal Skywalk vintage lamps
  lampPositions.push([8.5, EL_TRAIN_Y, -5.2], [18.5, EL_TRAIN_Y, -5.2]);
  const districtLampStart = lampPositions.length;
  for (const l of DISTRICT.lamps) lampPositions.push([l.x, l.y, l.z]);
  lampPositions.push([0.0, SEA_ROOMS_Y, -21.5], [-10.0, SEA_ROOMS_Y, -21.5]);

  if (!M) {
    const poleGeo = bag.trackGeo(new THREE.CylinderGeometry(0.08, 0.13, 4.6, 8));
    const globeGeo = bag.trackGeo(new THREE.SphereGeometry(0.28, 10, 8));
    const lampPosts = new THREE.InstancedMesh(poleGeo, matDarkIron, lampPositions.length);
    const lampGlobes = new THREE.InstancedMesh(globeGeo, matWarmLamp, lampPositions.length);
    lampPosts.name = 'hopper-streetlamp-posts';
    lampGlobes.name = 'hopper-streetlamp-globes';
    lampPositions.forEach(([lx, ly, lz], i) => {
      dummy.position.set(lx, ly + 2.3, lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampPosts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lx, ly + 4.75, lz);
      dummy.updateMatrix();
      lampGlobes.setMatrixAt(i, dummy.matrix);
    });
    lampPosts.instanceMatrix.needsUpdate = true;
    lampGlobes.instanceMatrix.needsUpdate = true;
    addMesh(lampPosts);
    addMesh(lampGlobes);
  } else {
    // Cast-iron gooseneck lamps; the arm points along the model's +X, so turn each toward the roadway.
    const lampYaw = ([lx, ly, lz]: [number, number, number], i: number): number => {
      const dl = DISTRICT.lamps[i - districtLampStart];
      if (i >= districtLampStart && dl) return dl.yaw;
      if (ly > 1) return 0;
      if (Math.abs(lz) > 6 && Math.abs(lz) < 7) return lz < 0 ? -Math.PI / 2 : Math.PI / 2;
      return lx < 0 ? 0 : Math.PI;
    };
    addMesh(
      instanceModel(
        M.streetlamp,
        lampPositions.map((p, i) => trs(p[0], p[1], p[2], lampYaw(p, i))),
        'hopper-streetlamps',
      ).group,
    );
    // Hydrants and slatted benches along the sidewalks.
    addMesh(
      instanceModel(
        M.hydrant,
        [trs(7.1, SIDEWALK_Y, 20.6), trs(-5.3, SIDEWALK_Y, -18.5), trs(5.3, SIDEWALK_Y, -27.5), trs(-24, SIDEWALK_Y, 6.3)],
        'hopper-hydrants',
      ).group,
    );
    addMesh(
      instanceModel(
        M.bench,
        [
          // Seat faces the model's +X: turn each bench to face the roadway.
          trs(-5.6, SIDEWALK_Y, -26),
          trs(-5.6, SIDEWALK_Y, 31),
          trs(5.6, SIDEWALK_Y, 31, Math.PI),
          trs(-22.5, SIDEWALK_Y, -6.6, -Math.PI / 2),
          trs(22.5, SIDEWALK_Y, 6.6, Math.PI / 2),
          trs(16, SEA_ROOMS_Y, -8.5),
        ],
        'hopper-benches',
      ).group,
    );
  }

  // 9. CRISP DIAGONAL HOPPER ARCHITECTURAL LIGHT SHAFTS (pure TSL additive planes!)
  const shaftGeo = bag.trackGeo(new THREE.PlaneGeometry(7.5, 16.0));
  const shafts: ReadonlyArray<{ x: number; y: number; z: number; ry: number; rz: number; emerald?: boolean }> = [
    { x: 6.2, y: 7.5, z: 15.0, ry: -0.35, rz: 0.44 },            // Early Sunday Morning raking light
    { x: -7.0, y: 5.5, z: -8.5, ry: 0.45, rz: -0.32, emerald: true }, // Phillies Nighthawks emerald shaft
    { x: -8.4, y: 8.2, z: -11.5, ry: 0.2, rz: 0.42 },            // 2F Chop Suey afternoon sun
    { x: 18.2, y: SEA_ROOMS_Y + 4.8, z: -4.5, ry: 0.0, rz: 0.52 }, // Rooms by the Sea coastal gold beam
    { x: -16.0, y: PENTHOUSE_Y + 5.2, z: -22.5, ry: 0.3, rz: 0.42 }, // Penthouse skylight shaft
  ];
  for (const sh of shafts) {
    const m = new THREE.Mesh(shaftGeo, sh.emerald ? matLightShaftEmerald : matLightShaftGold);
    m.position.set(sh.x, sh.y, sh.z);
    m.rotation.set(0, sh.ry, sh.rz);
    addMesh(m);
  }

  // 10. UNIFIED ZONE-POOLED LIGHTING RIG (Strictly <= 3 PointLights total!)
  const hemiLight = new THREE.HemisphereLight('#6896be', '#5c3632', 1.42);
  root.add(hemiLight);

  const dirLight = new THREE.DirectionalLight('#ffca7e', 1.6);
  dirLight.position.set(48, 42, 26);
  root.add(dirLight);

  const heroLightA = new THREE.PointLight('#ff9876', 44, 58, 1.22);
  heroLightA.position.set(0, 5.2, 26);
  const heroLightB = new THREE.PointLight('#7cf2cc', 38, 54, 1.25);
  heroLightB.position.set(-7.5, 4.4, 14.5);
  const playerAccentLight = new THREE.PointLight('#ffe8be', 22, 34, 1.3);
  playerAccentLight.position.set(0, 3.0, 28);
  root.add(heroLightA, heroLightB, playerAccentLight);

  const pointLights: readonly [THREE.PointLight, THREE.PointLight, THREE.PointLight] = [
    heroLightA,
    heroLightB,
    playerAccentLight,
  ];

  const targetPosA = new THREE.Vector3();
  const targetPosB = new THREE.Vector3();
  const targetColorA = new THREE.Color();
  const targetColorB = new THREE.Color();

  const updateLighting = (
    sampled: SampledHopperLight,
    playerPos: THREE.Vector3 | null,
    elapsed: number,
  ) => {
    // Sync Hemisphere & Directional sun/moon key light to the 4-phase Hopper painterly cycle
    hemiLight.color.copy(sampled.hemiSky);
    hemiLight.groundColor.copy(sampled.hemiGround);
    hemiLight.intensity = sampled.hemiIntensity;

    dirLight.color.copy(sampled.sunColor);
    dirLight.intensity = sampled.sunIntensity;
    dirLight.position.copy(sampled.sunDir).multiplyScalar(95);

    // Vivid 1980s neon & lamp glow modulation across Neon Midnight vs Golden Hour
    const lampBoost = 0.95 + sampled.lampFactor * 1.15;
    for (const m of emissiveLampMaterials) {
      m.emissiveIntensity = lampBoost;
    }
    if (kit) {
      const kitBoost = 0.78 + sampled.lampFactor * 1.12;
      for (const g of kit.glowMaterials) g.material.emissiveIntensity = g.base * kitBoost;
    }

    // Zone-pool the 3 PointLights smoothly based on player altitude & district
    const py = playerPos ? playerPos.y : 0;
    const px = playerPos ? playerPos.x : 0;
    const pz = playerPos ? playerPos.z : 10;
    skyDome.position.set(px, py, pz);

    if (py < -6.2) {
      // Sub-2 Boiler Vault: glowing coal hearth + iron well-spiral lantern
      targetPosA.set(-5.8, SUB_2_Y + 2.4, 17.5);
      targetColorA.set('#ff7a36');
      targetPosB.set(-10.2, SUB_2_Y + 2.8, 23.0);
      targetColorB.set('#f5b661');
    } else if (py < -1.8) {
      // Sub-1 IND Subway: warm tiled platform lamps
      targetPosA.set(-4.0, SUB_1_Y + 3.0, -10.0);
      targetColorA.set('#ffe4a8');
      targetPosB.set(8.0, SUB_1_Y + 3.0, -6.0);
      targetColorB.set('#80e0be');
    } else if (py >= 145) {
      // Cape Cod Lighthouse Belvedere: warm Fresnel lantern & cedar deck glow
      targetPosA.set(-18.0, LIGHTHOUSE_Y + 6.5, -24.0);
      targetColorA.set('#ffd980');
      targetPosB.set(-12.0, LIGHTHOUSE_Y + 3.5, -18.0);
      targetColorB.set('#88c7e0');
    } else if (py >= 100) {
      // Art Deco Sandstone Penthouse: warm atelier skylight & brass glow
      targetPosA.set(-17.0, PENTHOUSE_Y + 4.5, -25.0);
      targetColorA.set('#ffd78c');
      targetPosB.set(-11.0, PENTHOUSE_Y + 3.5, -18.0);
      targetColorB.set('#e0a660');
    } else if (py >= 46) {
      // Rooms by the Sea Coastal Chamber: sharp cadmium sunlight + Atlantic turquoise bounce
      targetPosA.set(16.5, SEA_ROOMS_Y + 3.8, -4.5);
      targetColorA.set('#ffda85');
      targetPosB.set(22.0, SEA_ROOMS_Y + 2.5, -4.5);
      targetColorB.set('#5ec4db');
    } else if (py >= 12) {
      // Elevated Iron El-Train platform
      targetPosA.set(14.0, EL_TRAIN_Y + 3.2, -2.0);
      targetColorA.set('#ffcf78');
      targetPosB.set(18.0, EL_TRAIN_Y + 4.5, -2.0);
      targetColorB.set('#e5b05c');
    } else if (py >= 3.2) {
      // 2F Chop Suey Parlor & New York Movie Crimson Balcony
      targetPosA.set(-10.2, FLOOR_2_Y + 3.0, -11.0);
      targetColorA.set('#b8f2d4');
      targetPosB.set(-10.2, FLOOR_2_Y + 3.0, 14.0);
      targetColorB.set('#ff6b52');
    } else {
      // Street Level: 1980s Hong Kong neon promenade + Nighthawks emerald-amber + Golden Phoenix magenta-gold!
      if (pz > 16) {
        // Right near spawn (Z = +36.25 -> +16): warm coral-magenta & emerald-gold 80s HK neon canyon glow
        targetPosA.set(0.0, 5.4, 26.5);
        targetColorA.set('#ff9b7d');
        targetPosB.set(-6.5, 4.4, 15.0);
        targetColorB.set('#7ef5d0');
      } else if (px > 2 && pz < 0) {
        targetPosA.set(-8.6, 3.6, -9.2);
        targetColorA.set('#8ff7d6');
        targetPosB.set(10.2, 4.0, -14.0);
        targetColorB.set('#ff825c');
      } else {
        targetPosA.set(-8.6, 3.6, -9.2);
        targetColorA.set('#8ff7d6');
        targetPosB.set(-6.8, 4.2, 13.8);
        targetColorB.set('#ff93b4');
      }
    }

    heroLightA.position.lerp(targetPosA, 0.08);
    heroLightA.color.lerp(targetColorA, 0.08);
    heroLightA.intensity = 34 + sampled.lampFactor * 22;

    heroLightB.position.lerp(targetPosB, 0.08);
    heroLightB.color.lerp(targetColorB, 0.08);
    heroLightB.intensity = 28 + sampled.lampFactor * 18;

    // Bright warm-ivory player lantern aura so nearby NPCs, faces & street signage pop cleanly
    playerAccentLight.position.set(px, py + 2.9, pz);
    playerAccentLight.intensity = 14 + sampled.lampFactor * 10;

    // Spin Early Sunday Morning barber pole & rotate Cape Cod Lighthouse Fresnel beacon!
    barberPoleCylinder.rotation.y = elapsed * 1.15;
    lighthouseBeaconPivot.rotation.y = elapsed * 0.42;
  };

  return {
    root,
    bag,
    barberPoleCylinder,
    lighthouseBeaconPivot,
    pointLights,
    hemiLight,
    dirLight,
    emissiveLampMaterials,
    wetSurfaceMaterials,
    updateLighting,
    drawCallEstimate,
  };
}
