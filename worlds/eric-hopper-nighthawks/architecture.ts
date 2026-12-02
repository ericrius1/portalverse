import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  AVENUE_HALF_WIDTH,
  CROSS_ROAD_HALF_WIDTH,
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
  WALKABLE_DECKS,
} from './terrain';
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
  const matSidewalk = makeMat(bag, { color: '#6b675e', roughness: 0.88, metalness: 0.05 });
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
  const matCedar = makeMat(bag, { color: '#9c7858', roughness: 0.80 });
  const matSubwayTile = makeMat(bag, { color: '#d7dcd2', map: textures.subwayTile, roughness: 0.42 });
  const matPineDark = makeMat(bag, { color: '#11211b', roughness: 0.92 });
  const matSilhouette = makeMat(bag, { color: '#191d24', roughness: 0.86 });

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
    bag.trackGeo(new THREE.SphereGeometry(420, 32, 20)),
    bag.trackMat(createHopperSkyMaterial(shaderUniforms)),
  );
  skyDome.name = 'hopper-sky-dome';
  addMesh(skyDome);

  // Shimmering Atlantic sea stretching East (+X) from Rooms by the Sea threshold (Y = 57.55 m)
  const coastalSea = new THREE.Mesh(
    bag.trackGeo(new THREE.PlaneGeometry(420, 540, 1, 1)),
    bag.trackMat(createCoastalSeaMaterial(shaderUniforms)),
  );
  coastalSea.rotation.x = -Math.PI / 2;
  coastalSea.position.set(228, SEA_ROOMS_Y - 0.45, -10);
  coastalSea.name = 'hopper-coastal-sea';
  addMesh(coastalSea);

  // Lower harbor water apron far beneath the outer island edges (Y = -20 m)
  const harborSea = new THREE.Mesh(
    bag.trackGeo(new THREE.PlaneGeometry(620, 620, 1, 1)),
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

  // Unobstructed North-South Greenwich Avenue (|X| <= 4.5, Z in [-54, +54], top at Y = 0)
  addBox(AVENUE_HALF_WIDTH * 2, 0.4, 108, 0, -0.2, 0, matAsphalt);
  // Perpendicular East-West 14th Street Boulevard (|Z| <= 5.6, X in [-54, +54], top at Y = 0)
  addBox(49.5, 0.4, CROSS_ROAD_HALF_WIDTH * 2, -29.25, -0.2, 0, matAsphalt);
  addBox(49.5, 0.4, CROSS_ROAD_HALF_WIDTH * 2, 29.25, -0.2, 0, matAsphalt);

  // Four corner sidewalk slabs (top at Y = +0.14 m) neatly leaving the 3 underground openings clear!
  // NW Quadrant (Nighthawks Diner, no underground cutout): X [-54..-4.5], Z [-54..-5.6]
  addBox(49.5, 0.54, 48.4, -29.25, SIDEWALK_Y - 0.27, -29.8, matSidewalk);
  // SE Quadrant (Early Sunday Morning, no underground cutout): X [4.5..54], Z [5.6..54]
  addBox(49.5, 0.54, 48.4, 29.25, SIDEWALK_Y - 0.27, 29.8, matSidewalk);

  // SW Quadrant (leaves sw-ind-stair [-13.2..-5.6, 5.8..8.6] & well-spiral-shaft [-14.5..-5.9, 18.7..27.3] OPEN!)
  addBox(39.5, 0.54, 48.4, -34.25, SIDEWALK_Y - 0.27, 29.8, matSidewalk); // West of -14.5
  addBox(10.0, 0.54, 10.1, -9.5, SIDEWALK_Y - 0.27, 13.65, matSidewalk); // Between stair & well-spiral (Z 8.6..18.7)
  addBox(10.0, 0.54, 26.7, -9.5, SIDEWALK_Y - 0.27, 40.65, matSidewalk); // South of well-spiral (Z 27.3..54)
  addBox(1.4, 0.54, 18.7, -5.2, SIDEWALK_Y - 0.27, 17.95, matSidewalk); // Curb strip X -5.9..-4.5

  // NE Quadrant (leaves ne-ind-stair [5.6..13.2, -24.4..-21.4] OPEN!)
  addBox(40.8, 0.54, 48.4, 33.6, SIDEWALK_Y - 0.27, -29.8, matSidewalk); // East of 13.2
  addBox(8.7, 0.54, 15.8, 8.85, SIDEWALK_Y - 0.27, -13.5, matSidewalk); // South of NE stair (Z -21.4..-5.6)
  addBox(8.7, 0.54, 29.6, 8.85, SIDEWALK_Y - 0.27, -39.2, matSidewalk); // North of NE stair (Z -54..-24.4)
  addBox(1.1, 0.54, 3.0, 5.05, SIDEWALK_Y - 0.27, -22.9, matSidewalk); // Curb strip X 4.5..5.6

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
    addMesh(
      instanceModel(M.counterman, [trs(-11.4, SIDEWALK_Y, -10.8, 0)], 'diner-counterman').group,
      dinerGroup,
    );
    addMesh(
      instanceModel(M.manFedoraSeated, [trs(-9.8, SIDEWALK_Y, -8.9, Math.PI / 2), trs(-7.5, SIDEWALK_Y, -11.4, Math.PI)], 'diner-men').group,
      dinerGroup,
    );
    addMesh(
      instanceModel(M.womanRedSeated, [trs(-8.8, SIDEWALK_Y, -8.9, Math.PI / 2)], 'diner-woman').group,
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
    for (let i = 0; i < 16; i++) {
      const s = 0.8 + ((i * 7) % 5) * 0.1;
      pines.push(trs(17.6 + (i % 2) * 2.3 + ((i * 3) % 4) * 0.35, SIDEWALK_Y, -23.0 + i * 1.5, i * 0.7, s));
    }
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
  // Main El-Train iron deck girders spanning East-West along Z = -2.0 m
  addBox(260, 0.9, 4.4, 0, EL_TRAIN_Y - 0.55, -2.0, matElGreenIron, viaductGroup);
  // Wrought-iron shelter canopy over El-Train station platform
  addBox(16.0, 0.25, 6.2, 14.5, EL_TRAIN_Y + 3.6, -2.0, matElGreenIron, viaductGroup);
  // Instanced trestle legs supporting the 16 m El-Train (strictly clear of Greenwich Ave |X| <= 6.2!)
  const trestleGeo = bag.trackGeo(new THREE.BoxGeometry(0.75, EL_TRAIN_Y, 0.75));
  const trestleX = [-54, -40, -26, -12, 10, 24, 38, 52];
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
  addBox(260, 1.1, 5.4, 0, MID_VIADUCT_Y - 0.65, -28.0, matDarkIron, viaductGroup);
  addBox(260, 1.2, 5.4, 0, UPPER_EXPRESS_Y - 0.7, 26.0, matArtDeco, viaductGroup);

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

  // 4. ALL WALKABLE DECK SLABS (rendered cleanly from WALKABLE_DECKS so geometry === physics 1:1!)
  const deckMatByElevation = (topY: number) => {
    if (topY < -5) return matBrick;
    if (topY < 0) return matSidewalk;
    if (topY >= LIGHTHOUSE_Y - 1) return matCedar;
    if (topY >= PENTHOUSE_Y - 1) return matArtDeco;
    if (topY >= SEA_ROOMS_Y - 1) return matCedar;
    if (topY >= EL_TRAIN_Y - 1) return matWarmOak;
    return matSidewalk;
  };
  for (const d of WALKABLE_DECKS) {
    const w = d.maxX - d.minX;
    const len = d.maxZ - d.minZ;
    const cx = (d.minX + d.maxX) * 0.5;
    const cz = (d.minZ + d.maxZ) * 0.5;
    addBox(w, 0.36, len, cx, d.topY - 0.18, cz, deckMatByElevation(d.topY));
  }

  // 5. WIDE LINEAR STAIRCASES (GPU-Instanced treads & brass handrails across all 7 wide stairways!)
  let totalLinearSteps = 0;
  const linearStepCounts = LINEAR_STAIRS.map((s) => {
    const count = Math.max(10, Math.round(Math.abs(s.endY - s.startY) * 4.5));
    totalLinearSteps += count;
    return count;
  });
  const linearTreadGeo = bag.trackGeo(new RoundedBoxGeometry(1, 0.22, 1, 2, 0.05));
  const linearTreadsMesh = new THREE.InstancedMesh(linearTreadGeo, matSidewalk, totalLinearSteps);
  linearTreadsMesh.name = 'hopper-linear-stair-treads';
  let lIdx = 0;
  LINEAR_STAIRS.forEach((s, si) => {
    const count = linearStepCounts[si];
    const w = s.maxX - s.minX;
    const d = s.maxZ - s.minZ;
    const cx = (s.minX + s.maxX) * 0.5;
    const cz = (s.minZ + s.maxZ) * 0.5;
    const stepLen = (s.axis === 'x' ? w : d) / count;
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const coord = s.startCoord + (s.endCoord - s.startCoord) * t;
      const y = s.startY + (s.endY - s.startY) * t - 0.11;
      dummy.position.set(s.axis === 'x' ? coord : cx, y, s.axis === 'z' ? coord : cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(
        s.axis === 'x' ? stepLen * 1.15 : w,
        1,
        s.axis === 'z' ? stepLen * 1.15 : d,
      );
      dummy.updateMatrix();
      linearTreadsMesh.setMatrixAt(lIdx++, dummy.matrix);
    }
  });
  linearTreadsMesh.instanceMatrix.needsUpdate = true;
  addMesh(linearTreadsMesh);

  // 6. 3 MONUMENTAL WALKABLE SPIRAL STAIRCASES (GPU-Instanced treads & outer brass/iron balusters!)
  let totalSpiralTreads = 0;
  const spiralCounts = SPIRAL_STAIRS.map((sp) => {
    const steps = Math.max(36, Math.round(Math.abs(sp.endY - sp.startY) * 4.4));
    totalSpiralTreads += steps;
    return steps;
  });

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

      // Outer handrail baluster post
      dummy.position.set(
        sp.cx + Math.cos(ang) * (sp.outerR - 0.08),
        y + 0.55,
        sp.cz + Math.sin(ang) * (sp.outerR - 0.08),
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spiralBalustersMesh.setMatrixAt(spIdx, dummy.matrix);
      spIdx++;
    }
  });
  spiralTreadsMesh.instanceMatrix.needsUpdate = true;
  if (spiralTreadsMesh.instanceColor) spiralTreadsMesh.instanceColor.needsUpdate = true;
  spiralBalustersMesh.instanceMatrix.needsUpdate = true;
  addMesh(spiralTreadsMesh);
  addMesh(spiralBalustersMesh);

  // Continuous brass helical handrail riding on top of each spiral's outer balusters.
  for (const sp of SPIRAL_STAIRS) {
    const totalAngle = sp.turns * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    const n = Math.max(48, Math.round(Math.abs(sp.turns) * 40));
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const ang = sp.startAngle + totalAngle * f;
      const r = sp.outerR - 0.08;
      pts.push(new THREE.Vector3(sp.cx + Math.cos(ang) * r, sp.startY + (sp.endY - sp.startY) * f + 1.12, sp.cz + Math.sin(ang) * r));
    }
    const rail = new THREE.Mesh(
      bag.trackGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 3, 0.055, 6, false)),
      matBrass,
    );
    rail.name = 'hopper-spiral-handrail';
    addMesh(rail);
  }

  // 7. GPU-INSTANCED 1940s MANHATTAN MEGACITY SKYLINE (Brownstones, Art Deco Towers, Windows & Water Towers!)
  let seed = 19420101;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  interface TowerSpec {
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    deco: boolean;
  }
  const towers: TowerSpec[] = [];
  // Generate 136 outer Manhattan brownstones & Art Deco skyscrapers keeping the central core,
  // coastal East view (+X at Y >= 55 m), and both N-S / E-W corridors completely unobstructed!
  const rings: ReadonlyArray<{ minR: number; maxR: number; count: number; minH: number; maxH: number }> = [
    { minR: 32, maxR: 56, count: 44, minH: 18, maxH: 48 },
    { minR: 58, maxR: 96, count: 52, minH: 34, maxH: 108 },
    { minR: 98, maxR: 138, count: 40, minH: 52, maxH: 158 },
  ];

  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const angle = (i / ring.count) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      const radius = ring.minR + rand() * (ring.maxR - ring.minR);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      // Keep Greenwich Avenue N-S portal sightline (|X| < 12) and 14th St boulevard (|Z| < 10) clear!
      if (Math.abs(x) < 13 || Math.abs(z) < 10) continue;
      // Keep East Atlantic sea vista open directly outside Rooms by the Sea (x > 26 & z in [-24, 16])!
      if (x > 26 && z > -24 && z < 16) continue;
      const w = 8 + rand() * 11;
      const d = 8 + rand() * 11;
      const h = ring.minH + rand() * (ring.maxH - ring.minH);
      towers.push({ x, z, w, d, h, deco: h > 46 });
    }
  }

  if (!M) {
    const towerGeo = bag.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const towerMesh = new THREE.InstancedMesh(towerGeo, matBrick, towers.length);
    towerMesh.name = 'hopper-skyline-towers';
    const setbackCount = towers.filter((t) => t.deco).length;
    const setbackMesh = new THREE.InstancedMesh(towerGeo, matArtDeco, Math.max(1, setbackCount));
    setbackMesh.name = 'hopper-art-deco-setbacks';

    const paletteColors = [
      new THREE.Color('#9c523b'), // Venetian terracotta brick
      new THREE.Color('#7f4938'), // Greenwich brownstone
      new THREE.Color('#baa587'), // Art Deco limestone
      new THREE.Color('#8e7b68'), // Sandstone shadow
      new THREE.Color('#695c54'), // Warm slate brick
    ];

    // Collect glowing Hopper apartment windows + rooftop cedar water towers
    const windowSpecs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; color: THREE.Color }> = [];
    const waterTowerSpecs: Array<{ x: number; y: number; z: number }> = [];
    const winColors = [
      new THREE.Color('#ffcf78'), // Cadmium amber apartment lamp
      new THREE.Color('#8ae0be'), // Nighthawks emerald kitchen
      new THREE.Color('#fff0c8'), // Warm ivory parlor
      new THREE.Color('#f0a25a'), // Late sunset gold
    ];

    let sbIdx = 0;
    towers.forEach((t, idx) => {
      dummy.position.set(t.x, t.h * 0.5, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.w, t.h, t.d);
      dummy.updateMatrix();
      towerMesh.setMatrixAt(idx, dummy.matrix);
      towerMesh.setColorAt(idx, paletteColors[t.deco ? 2 + (idx % 2) : idx % 3]);

      if (t.deco && sbIdx < setbackCount) {
        const capH = t.h * 0.24;
        dummy.position.set(t.x, t.h + capH * 0.5, t.z);
        dummy.scale.set(t.w * 0.62, capH, t.d * 0.62);
        dummy.updateMatrix();
        setbackMesh.setMatrixAt(sbIdx++, dummy.matrix);
      } else if (waterTowerSpecs.length < 44 && rand() > 0.35) {
        waterTowerSpecs.push({ x: t.x + (rand() - 0.5) * 3, y: t.h + 2.2, z: t.z + (rand() - 0.5) * 3 });
      }

      // Populate a curated sprinkling of glowing Hopper "Night Windows" facing the avenue
      if (windowSpecs.length < 420) {
        const faceSignX = t.x > 0 ? -1 : 1;
        const winCount = Math.min(4, Math.floor(t.h / 11));
        for (let w = 0; w < winCount && windowSpecs.length < 420; w++) {
          const wy = 7 + rand() * (t.h - 10);
          const wz = t.z + (rand() - 0.5) * (t.d * 0.65);
          windowSpecs.push({
            x: t.x + faceSignX * (t.w * 0.5 + 0.08),
            y: wy,
            z: wz,
            sx: 0.14,
            sy: 1.8,
            sz: 1.4,
            color: winColors[windowSpecs.length % winColors.length],
          });
        }
      }
    });
    towerMesh.instanceMatrix.needsUpdate = true;
    if (towerMesh.instanceColor) towerMesh.instanceColor.needsUpdate = true;
    setbackMesh.instanceMatrix.needsUpdate = true;
    addMesh(towerMesh);
    addMesh(setbackMesh);

    // Glowing "Night Windows" InstancedMesh (1 draw call for up to 420 illuminated windows!)
    const winMat = makeGlowMat('#ffe5ae', '#ffbe61', 1.45);
    const winMesh = new THREE.InstancedMesh(towerGeo, winMat, Math.max(1, windowSpecs.length));
    winMesh.name = 'hopper-night-windows';
    windowSpecs.forEach((ws, i) => {
      dummy.position.set(ws.x, ws.y, ws.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(ws.sx, ws.sy, ws.sz);
      dummy.updateMatrix();
      winMesh.setMatrixAt(i, dummy.matrix);
      winMesh.setColorAt(i, ws.color);
    });
    winMesh.instanceMatrix.needsUpdate = true;
    if (winMesh.instanceColor) winMesh.instanceColor.needsUpdate = true;
    addMesh(winMesh);

    // Classic Manhattan Rooftop Cedar Water Towers (1 InstancedMesh)
    const waterTowerGeo = bag.trackGeo(new THREE.CylinderGeometry(1.5, 1.5, 3.2, 10));
    const waterTowerMesh = new THREE.InstancedMesh(waterTowerGeo, matCedar, Math.max(1, waterTowerSpecs.length));
    waterTowerMesh.name = 'hopper-water-towers';
    waterTowerSpecs.forEach((wt, i) => {
      dummy.position.set(wt.x, wt.y, wt.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      waterTowerMesh.setMatrixAt(i, dummy.matrix);
    });
    waterTowerMesh.instanceMatrix.needsUpdate = true;
    addMesh(waterTowerMesh);
  } else {
    // Blender building kit, picked per tower by height and GPU-instanced (1 draw per material per kit piece).
    // Each piece's street facade faces +X; snap yaw to the Manhattan grid so facades face the crossroads.
    const buckets: Record<'walkup' | 'apartment' | 'decoTower' | 'decoSpire' | 'lowrise', THREE.Matrix4[]> = {
      walkup: [],
      apartment: [],
      decoTower: [],
      decoSpire: [],
      lowrise: [],
    };
    const NATIVE_H = { walkup: 18, apartment: 40, decoTower: 90, decoSpire: 150, lowrise: 30 } as const;
    const waterTowers: THREE.Matrix4[] = [];
    for (const t of towers) {
      const r = Math.hypot(t.x, t.z);
      let kind: keyof typeof buckets;
      if (t.h < 30) kind = 'walkup';
      else if (t.h < 62) kind = r > 92 ? 'lowrise' : 'apartment';
      else if (t.h < 118) kind = 'decoTower';
      else kind = 'decoSpire';
      const s = THREE.MathUtils.clamp(t.h / NATIVE_H[kind], 0.72, 1.35);
      const yaw = Math.round(Math.atan2(t.z, -t.x) / (Math.PI / 2)) * (Math.PI / 2);
      // Gentle non-uniform footprint variety so repeated pieces don't read as clones.
      const sx = s * (0.92 + rand() * 0.16);
      const sz = s * (0.92 + rand() * 0.16);
      buckets[kind].push(trs(t.x, 0, t.z, yaw, sx, s, sz));
      if ((kind === 'walkup' || kind === 'lowrise') && waterTowers.length < 44 && rand() > 0.4) {
        const roofY = NATIVE_H[kind] * s;
        waterTowers.push(trs(t.x + (rand() - 0.5) * 3, roofY, t.z + (rand() - 0.5) * 3, rand() * Math.PI));
      }
    }
    addMesh(instanceModel(M.walkup, buckets.walkup, 'skyline-walkups').group);
    addMesh(instanceModel(M.apartment, buckets.apartment, 'skyline-apartments').group);
    addMesh(instanceModel(M.decoTower, buckets.decoTower, 'skyline-deco-towers').group);
    addMesh(instanceModel(M.decoSpire, buckets.decoSpire, 'skyline-deco-spires').group);
    addMesh(instanceModel(M.lowrise, buckets.lowrise, 'skyline-lowrise').group);
    addMesh(instanceModel(M.waterTower, waterTowers, 'skyline-water-towers').group);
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
    const lampYaw = ([lx, ly, lz]: [number, number, number]): number => {
      if (ly > 1) return 0;
      if (Math.abs(lz) > 6 && Math.abs(lz) < 7) return lz < 0 ? -Math.PI / 2 : Math.PI / 2;
      return lx < 0 ? 0 : Math.PI;
    };
    addMesh(
      instanceModel(
        M.streetlamp,
        lampPositions.map((p) => trs(p[0], p[1], p[2], lampYaw(p))),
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
  const hemiLight = new THREE.HemisphereLight('#2a455a', '#241812', 0.8);
  root.add(hemiLight);

  const dirLight = new THREE.DirectionalLight('#ffbe70', 1.4);
  dirLight.position.set(48, 42, 26);
  root.add(dirLight);

  const heroLightA = new THREE.PointLight('#ffd27d', 28, 38, 1.4);
  heroLightA.position.set(-9.5, 3.2, -9.8);
  const heroLightB = new THREE.PointLight('#ff8f5c', 20, 34, 1.5);
  heroLightB.position.set(-8.5, 3.8, 13.8);
  const playerAccentLight = new THREE.PointLight('#ffe0a6', 10, 22, 1.6);
  playerAccentLight.position.set(0, 2.8, 12);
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

    // Subtle lamp glow modulation across Midnight vs Golden Hour
    const lampBoost = 0.55 + sampled.lampFactor * 0.95;
    for (const m of emissiveLampMaterials) {
      m.emissiveIntensity = lampBoost;
    }
    if (kit) {
      const kitBoost = 0.35 + sampled.lampFactor * 0.75;
      for (const g of kit.glowMaterials) g.material.emissiveIntensity = g.base * kitBoost;
    }

    // Zone-pool the 3 PointLights smoothly based on player altitude & district
    const py = playerPos ? playerPos.y : 0;
    const px = playerPos ? playerPos.x : 0;
    const pz = playerPos ? playerPos.z : 10;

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
      // Street Level: Nighthawks Diner emerald-amber + New York Movie / Mobilgas accent
      targetPosA.set(-8.6, 3.2, -9.2);
      targetColorA.set('#b8f5d6');
      if (px > 2 && pz < 0) {
        targetPosB.set(10.2, 3.4, -14.0);
        targetColorB.set('#ff7048');
      } else {
        targetPosB.set(-8.6, 3.6, 13.8);
        targetColorB.set('#ffbb55');
      }
    }

    heroLightA.position.lerp(targetPosA, 0.08);
    heroLightA.color.lerp(targetColorA, 0.08);
    heroLightA.intensity = 22 + sampled.lampFactor * 14;

    heroLightB.position.lerp(targetPosB, 0.08);
    heroLightB.color.lerp(targetColorB, 0.08);
    heroLightB.intensity = 16 + sampled.lampFactor * 10;

    // Gentle player-following brass lantern aura
    playerAccentLight.position.set(px, py + 2.6, pz);
    playerAccentLight.intensity = 6 + sampled.lampFactor * 6;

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
    updateLighting,
    drawCallEstimate,
  };
}
