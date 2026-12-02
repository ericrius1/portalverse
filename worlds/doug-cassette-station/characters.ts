import * as THREE from 'three/webgpu';
import { seededRandom } from '@portalverse/core/rooms/kit';
import {
  ANALOG_SHOP_POS,
  BUS_STOP_POS,
  CONBINI_POS,
  NOODLE_BAR_POS,
  OPTICS_SHOP_POS,
  SCOOTER_LANE_EAST_Z,
  SCOOTER_LANE_WEST_Z,
  TROLLEY_TRACK_Z,
  stationHeight,
} from './terrain';
import {
  computeDissolveFactors,
  getShopSchedule,
  type CycleSnapshot,
  type DissolveFactors,
  type ShopId,
  type TrolleyState,
} from './worldState';
import { createOrganicTailGeo } from './models';
import { createVolumetricConeTex, type BlenderAssetPack, type ResourceBag } from './city';
import type { CharacterInstancePool } from './characterPool';
import { DESKTOP_ROOM_PROFILE, type IPhonePerformanceProfile } from './iphoneMode';
import {
  FLOOR_2_Y,
} from './terrain';
import {
  Sector9SimsEngine,
  activityStatusLabel,
  buildReactiveSimLine,
  moodPlumbobColor,
  type NarrativeProgress,
  type OverheardChatter,
  type SimAgentState,
} from './simsEngine';

export type CharacterSpecies = 'future-punk' | 'kitsune-hybrid' | 'neko-hybrid' | 'okami-hybrid' | 'usagi-hybrid';

export interface CharacterPalette {
  species: CharacterSpecies;
  skin: string;
  jacket: string;
  accent: string;
  pants: string;
  hair: string;
  wireColor: string;
}

export interface CharacterRig {
  group: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  tail: THREE.Mesh | null;
  umbrella: THREE.Group;
  applyDissolve: (factors: DissolveFactors) => void;
}

interface SharedTailGeos {
  foxTail: THREE.BufferGeometry;
  catTail: THREE.BufferGeometry;
  wolfTail: THREE.BufferGeometry;
}

function createSharedTailGeos(res: ResourceBag): SharedTailGeos {
  return {
    foxTail: res.geo(createOrganicTailGeo(0.76, 0.12, 0.9)),
    catTail: res.geo(createOrganicTailGeo(0.68, 0.048, 1.2)),
    wolfTail: res.geo(createOrganicTailGeo(0.58, 0.105, 0.5)),
  };
}

/**
 * Instantiates a Blender-sculpted Cyberpunk Trenchcoat Human (`cyber_human.glb`),
 * tints its wet-vinyl trenchcoat, skin, pants & glowing neon trim per character,
 * attaches species-specific bio-hybrid ears/tails (kitsune, neko, okami, usagi) or
 * future-punk mohawks + ribbed translucent neon umbrella, and adds a synchronized
 * translucent glowing polygon-wireframe dissolve shell!
 */
export function buildCharacterModel(
  res: ResourceBag,
  assets: BlenderAssetPack,
  tails: SharedTailGeos,
  palette: CharacterPalette,
  includeWireframe = true,
  pool?: CharacterInstancePool,
): CharacterRig {
  if (pool) {
    return pool.allocate(palette, includeWireframe);
  }
  const group = new THREE.Group();
  const solidMats: THREE.Material[] = [];
  const wireMat = includeWireframe
    ? res.mat(new THREE.MeshBasicMaterial({
        color: palette.wireColor,
        wireframe: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }))
    : null;
  const wireClones: THREE.Object3D[] = [];

  // Clone the Blender articulated figure & customize PBR material colors cleanly
  const solidRoot = assets.human.scene.clone(true);
  const accentColor = new THREE.Color(palette.accent);
  const coatColor = new THREE.Color(palette.jacket);
  const skinColor = new THREE.Color(palette.skin);
  const pantsColor = new THREE.Color(palette.pants);

  const solidMeshes: THREE.Mesh[] = [];
  solidRoot.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) solidMeshes.push(mesh);
  });

  // Deduplicate cloned materials per character (1 material per source slot instead of 1 per mesh!)
  const matCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  for (const mesh of solidMeshes) {
    const src = mesh.material as THREE.MeshStandardMaterial;
    const isTinted =
      src.name === 'TrenchCoat' ||
      src.name === 'HumanSkin' ||
      src.name === 'TechPants' ||
      src.name === 'NeonAccent';

    let mat = matCache.get(src);
    if (!mat) {
      if (!includeWireframe && !isTinted) {
        // Stationary NPCs share untinted PBR materials directly with zero extra shader/material state!
        src.envMapIntensity = 1.55;
        mat = src;
      } else {
        mat = src.clone();
        mat.transparent = includeWireframe;
        mat.envMapIntensity = 1.55;
        if (src.name === 'TrenchCoat') mat.color.copy(coatColor);
        else if (src.name === 'HumanSkin') mat.color.copy(skinColor);
        else if (src.name === 'TechPants') mat.color.copy(pantsColor);
        else if (src.name === 'NeonAccent') {
          mat.color.copy(accentColor);
          mat.emissive.copy(accentColor);
          mat.emissiveIntensity = 2.0;
        }
        res.mat(mat);
        solidMats.push(mat);
      }
      matCache.set(src, mat);
    }
    mesh.material = mat;
  }
  group.add(solidRoot);

  // Single lightweight wireframe polygon silhouette cage for distance dissolve (1 mesh instead of 15 clones!)
  if (wireMat) {
    const wireCage = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.32, 0.38, 1.72, 7, 3)), wireMat);
    wireCage.position.set(0, 0.9, 0);
    wireCage.visible = false;
    group.add(wireCage);
    wireClones.push(wireCage);
  }

  const headPivot = solidRoot.getObjectByName('Head') ?? solidRoot;
  const torsoPivot = solidRoot.getObjectByName('Torso') ?? solidRoot;
  const leftLeg = solidRoot.getObjectByName('LegL') ?? new THREE.Group();
  const rightLeg = solidRoot.getObjectByName('LegR') ?? new THREE.Group();
  const leftArm = solidRoot.getObjectByName('ArmL') ?? new THREE.Group();
  const rightArm = solidRoot.getObjectByName('ArmR') ?? new THREE.Group();

  // Species-specific bio-hybrid ears, organic curved tails & future-punk mohawks
  const hairMat = res.mat(new THREE.MeshStandardMaterial({ color: palette.hair, roughness: 0.52, transparent: includeWireframe, envMapIntensity: 1.3 }));
  const innerEarMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fda4af', roughness: 0.68, transparent: includeWireframe }));
  const accentMat = res.mat(new THREE.MeshStandardMaterial({
    color: palette.accent,
    emissive: palette.accent,
    emissiveIntensity: 1.9,
    transparent: includeWireframe,
  }));
  const chromeMat = res.mat(new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.92, roughness: 0.16, transparent: includeWireframe, envMapIntensity: 1.6 }));
  solidMats.push(hairMat, innerEarMat, accentMat, chromeMat);

  const addBioPart = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, pos: [number, number, number], rot?: [number, number, number]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (wireMat) {
      const wm = new THREE.Mesh(geo, wireMat);
      wm.scale.setScalar(1.03);
      wm.visible = false;
      m.add(wm);
      wireClones.push(wm);
    }
    parent.add(m);
    return m;
  };

  let tail: THREE.Mesh | null = null;
  if (palette.species === 'future-punk') {
    for (let s = 0; s < 5; s++) {
      addBioPart(
        headPivot,
        res.geo(new THREE.ConeGeometry(0.048, 0.22 - s * 0.014, 6)),
        s % 2 === 0 ? accentMat : hairMat,
        [0, 0.34 - s * 0.016, 0.07 - s * 0.055],
        [-0.35 + s * 0.16, 0, 0],
      );
    }
  } else if (palette.species === 'kitsune-hybrid') {
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.068, 0.28, 7)), hairMat, [-0.1, 0.35, 0.01], [0.08, 0, 0.24]);
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.036, 0.18, 5)), innerEarMat, [-0.1, 0.33, 0.035], [0.08, 0, 0.24]);
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.068, 0.28, 7)), hairMat, [0.1, 0.35, 0.01], [0.08, 0, -0.24]);
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.036, 0.18, 5)), innerEarMat, [0.1, 0.33, 0.035], [0.08, 0, -0.24]);
    tail = addBioPart(torsoPivot, tails.foxTail, hairMat, [0, -0.14, -0.16]);
  } else if (palette.species === 'neko-hybrid') {
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.058, 0.19, 6)), hairMat, [-0.1, 0.32, 0.02], [0.12, 0, 0.3]);
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.032, 0.13, 5)), innerEarMat, [-0.1, 0.31, 0.04], [0.12, 0, 0.3]);
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.058, 0.19, 6)), hairMat, [0.1, 0.32, 0.02], [0.12, 0, -0.3]);
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.032, 0.13, 5)), innerEarMat, [0.1, 0.31, 0.04], [0.12, 0, -0.3]);
    tail = addBioPart(torsoPivot, tails.catTail, hairMat, [0, -0.14, -0.16]);
  } else if (palette.species === 'okami-hybrid') {
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.064, 0.24, 6)), hairMat, [-0.1, 0.34, 0], [-0.06, 0, 0.16]);
    addBioPart(headPivot, res.geo(new THREE.ConeGeometry(0.064, 0.24, 6)), hairMat, [0.1, 0.34, 0], [-0.06, 0, -0.16]);
    tail = addBioPart(torsoPivot, tails.wolfTail, hairMat, [0, -0.14, -0.16]);
  } else {
    addBioPart(headPivot, res.geo(new THREE.CapsuleGeometry(0.038, 0.34, 5, 8)), hairMat, [-0.085, 0.48, 0], [-0.1, 0, 0.16]);
    addBioPart(headPivot, res.geo(new THREE.CapsuleGeometry(0.038, 0.34, 5, 8)), hairMat, [0.095, 0.46, 0.03], [0.22, 0, -0.26]);
    tail = addBioPart(torsoPivot, res.geo(new THREE.SphereGeometry(0.11, 10, 8)), hairMat, [0, -0.16, -0.18]);
  }

  // Translucent Ribbed Neon Rain Umbrella
  const umbrella = new THREE.Group();
  const umbShaft = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.013, 0.013, 0.94, 6)), chromeMat);
  umbShaft.position.y = 0.47;
  const umbDomeMat = res.mat(new THREE.MeshStandardMaterial({
    color: palette.accent,
    emissive: palette.accent,
    emissiveIntensity: 0.48,
    roughness: 0.12,
    transparent: true,
    opacity: 0.38,
    side: THREE.DoubleSide,
  }));
  solidMats.push(umbDomeMat);
  const umbDome = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.64, 0.24, 12, 1, true)), umbDomeMat);
  umbDome.position.y = 0.86;
  const umbRim = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.635, 0.012, 5, 16).rotateX(Math.PI / 2)), accentMat);
  umbRim.position.y = 0.74;
  umbrella.add(umbShaft, umbDome, umbRim);
  umbrella.position.set(0.32, 1.14, 0.16);
  group.add(umbrella);

  let lastSolid = -1;
  let lastWire = -1;
  let lastVisible = true;

  return {
    group,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    tail,
    umbrella,
    applyDissolve(f: DissolveFactors) {
      if (f.visible !== lastVisible) {
        group.visible = f.visible;
        lastVisible = f.visible;
      }
      if (!f.visible) return;
      if (Math.abs(f.solidOpacity - lastSolid) > 0.015) {
        lastSolid = f.solidOpacity;
        const showSolid = f.solidOpacity > 0.02;
        for (const m of solidMats) {
          m.opacity = m === umbDomeMat ? f.solidOpacity * 0.38 : f.solidOpacity;
          m.visible = showSolid;
        }
      }
      if (wireMat && Math.abs(f.wireOpacity - lastWire) > 0.015) {
        lastWire = f.wireOpacity;
        const showWire = f.wireOpacity > 0.02;
        wireMat.opacity = f.wireOpacity;
        for (const wc of wireClones) wc.visible = showWire;
      }
    },
  };
}

/**
 * Instantiates a Blender-sculpted Neo-Futuristic Cyber-Scooter (`cyber_scooter.glb`)
 * oriented along +X for the perpendicular East–West boulevard, with custom neon accents,
 * sweeping volumetric headlight cone, seated Blender rider & synchronized polygon dissolve!
 */
export function buildCyberScooter(
  res: ResourceBag,
  assets: BlenderAssetPack,
  tails: SharedTailGeos,
  riderPalette: CharacterPalette,
  pool?: CharacterInstancePool,
  sharedConeTex?: THREE.Texture,
  sharedBeamGeo?: THREE.BufferGeometry,
  sharedWireGeo?: THREE.BufferGeometry,
): {
  group: THREE.Group;
  applyDissolve: (factors: DissolveFactors) => void;
} {
  const group = new THREE.Group();
  const wireMat = res.mat(new THREE.MeshBasicMaterial({
    color: riderPalette.wireColor,
    wireframe: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));

  // Keep scooter solid meshes opaque PBR (zero alpha-blended PBR overdraw!) and swap cleanly into wireframe cage past Block 32
  const scooterSolid = assets.scooter.scene.clone(true);
  const accentColor = new THREE.Color(riderPalette.accent);
  const bodyColor = new THREE.Color(riderPalette.jacket).offsetHSL(0, 0, 0.08);
  const matCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  scooterSolid.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    const isTinted = src.name === 'ScooterBody' || src.name === 'ScooterAccent';
    if (!isTinted) {
      if ('envMapIntensity' in src) src.envMapIntensity = 1.65;
      return;
    }
    let mat = matCache.get(src);
    if (!mat) {
      mat = src.clone();
      mat.envMapIntensity = 1.7;
      if (src.name === 'ScooterBody') mat.color.copy(bodyColor);
      else if (src.name === 'ScooterAccent') {
        mat.color.copy(accentColor);
        mat.emissive.copy(accentColor);
        mat.emissiveIntensity = 2.4;
      }
      res.mat(mat);
      matCache.set(src, mat);
    }
    mesh.material = mat;
  });
  group.add(scooterSolid);

  // Single lightweight wireframe dissolve cage instead of cloning all scooter sub-meshes!
  const scooterWire = new THREE.Mesh(
    sharedWireGeo ?? res.geo(new THREE.BoxGeometry(2.1, 0.95, 0.82, 2, 1, 1)),
    wireMat,
  );
  scooterWire.position.set(0, 0.52, 0);
  scooterWire.visible = false;
  group.add(scooterWire);

  // Soft gradient-faded volumetric road headlight beam (shared cone texture & geometry!)
  const beamMat = res.mat(new THREE.MeshBasicMaterial({
    color: riderPalette.accent,
    map: sharedConeTex ?? res.tex(createVolumetricConeTex()),
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const beam = new THREE.Mesh(
    sharedBeamGeo ?? res.geo(new THREE.ConeGeometry(0.58, 3.6, 14, 1, true).rotateZ(Math.PI / 2)),
    beamMat,
  );
  beam.position.set(2.82, 0.48, 0);
  group.add(beam);

  const rider = buildCharacterModel(res, assets, tails, riderPalette, true, pool);
  rider.umbrella.visible = false;
  rider.group.rotation.y = Math.PI / 2;
  rider.group.position.set(-0.1, 0.2, 0);
  rider.leftLeg.rotation.x = -0.92;
  rider.rightLeg.rotation.x = -0.92;
  rider.leftArm.rotation.x = -1.04;
  rider.rightArm.rotation.x = -1.04;
  group.add(rider.group);

  let lastVisible = true;
  let lastSolidVis = true;
  let lastWire = -1;

  return {
    group,
    applyDissolve(f: DissolveFactors) {
      if (f.visible !== lastVisible) {
        group.visible = f.visible;
        lastVisible = f.visible;
      }
      if (!f.visible) {
        rider.applyDissolve(f);
        return;
      }
      const showSolid = f.solidOpacity > 0.3;
      if (showSolid !== lastSolidVis) {
        scooterSolid.visible = showSolid;
        beam.visible = showSolid;
        lastSolidVis = showSolid;
      }
      if (Math.abs(f.wireOpacity - lastWire) > 0.02) {
        lastWire = f.wireOpacity;
        scooterWire.visible = f.wireOpacity > 0.04;
        wireMat.opacity = f.wireOpacity;
      }
      rider.applyDissolve(f);
    },
  };
}

export interface TalkableNpc {
  id: string;
  name: string;
  role: string;
  speciesLabel: string;
  shopId?: ShopId;
  getPosition: () => { x: number; y: number; z: number };
  getRoutine: (cycle: CycleSnapshot, trolley: TrolleyState) => string;
  getLine?: (cycle: CycleSnapshot, narrative: NarrativeProgress, lineIdx: number) => string;
  lines: ReadonlyArray<string>;
}

export interface StreetLifeHandle {
  npcs: TalkableNpc[];
  simsEngine: Sector9SimsEngine;
  getActiveChatter: () => OverheardChatter | null;
  update: (dt: number, elapsed: number, cycle: CycleSnapshot, trolley: TrolleyState) => void;
}

export function buildStreetLife(
  root: THREE.Group,
  res: ResourceBag,
  assets: BlenderAssetPack,
  perf: IPhonePerformanceProfile = DESKTOP_ROOM_PROFILE,
  pool?: CharacterInstancePool,
): StreetLifeHandle {
  const rand = seededRandom(204977);
  const tails = createSharedTailGeos(res);
  const npcs: TalkableNpc[] = [];

  // 1. Named Shopkeepers Attached to Each Corner Shop (opaque, no distant dissolve shells needed!)
  const chefKenta = buildCharacterModel(res, assets, tails, {
    species: 'future-punk',
    skin: '#e0b899',
    jacket: '#e2e8f0',
    accent: '#ef4444',
    pants: '#1e293b',
    hair: '#334155',
    wireColor: '#fb7185',
  }, false, pool);
  chefKenta.umbrella.visible = false;
  chefKenta.group.position.set(NOODLE_BAR_POS.x + 0.85, stationHeight(NOODLE_BAR_POS.x, NOODLE_BAR_POS.z), NOODLE_BAR_POS.z);
  chefKenta.group.rotation.y = Math.PI / 2;
  root.add(chefKenta.group);
  npcs.push({
    id: 'chef-kenta',
    name: 'Chef Kenta',
    role: 'White Dragon Noodle Bar',
    speciesLabel: 'Cyborg Chef',
    shopId: 'noodles',
    getPosition: () => ({ x: NOODLE_BAR_POS.x + 2.5, y: 0.14, z: NOODLE_BAR_POS.z }),
    getRoutine: (c) => getShopSchedule('noodles', c.period).activity,
    lines: [
      'He say you Brade Runna! Sit down, eat — two! Two! Four! Hot miso cuts right through the acid rain.',
      'Watch the Line 09 Electro-Trolley cross the boulevard right out front — past Block 32 it turns straight into glowing polygons.',
      'Someone left a silver foil origami unicorn by my corner stool earlier. Keep your eyes open, traveler.',
      'When the rain breaks, look straight up. That ain\'t clouds behind the smog — that\'s a dead television channel.',
    ],
  });

  const drSable = buildCharacterModel(res, assets, tails, {
    species: 'kitsune-hybrid',
    skin: '#f1d2be',
    jacket: '#172554',
    accent: '#22d3ee',
    pants: '#1e293b',
    hair: '#f97316',
    wireColor: '#22d3ee',
  }, false, pool);
  const sableBaseX = OPTICS_SHOP_POS.x - 2.15;
  const sableBaseZ = OPTICS_SHOP_POS.z + 0.6;
  drSable.group.position.set(sableBaseX, stationHeight(sableBaseX, sableBaseZ), sableBaseZ);
  drSable.group.rotation.y = -Math.PI / 2;
  root.add(drSable.group);
  npcs.push({
    id: 'dr-sable',
    name: 'Dr. Sable',
    role: 'Kuro Cyber-Optics & Bio-Mod',
    speciesLabel: 'Kitsune Bio-Hybrid',
    shopId: 'optics',
    getPosition: () => drSable.group.position,
    getRoutine: (c) => getShopSchedule('optics', c.period).activity,
    lines: [
      'Fresh off-world ocular implants — guarantee they let you see past the rain haze. Though you might not like what\'s behind it.',
      'My gen-4 fox ears pick up a 60-hertz hum every time the sky cracks open into static snow.',
      'I tested a customer\'s baseline outside with my Voight scanner earlier. Left it humming near the NE clinic steps.',
      'Bio-hybrids run half this district now. Better night vision than baseline humans, and our ears double as rain antennas.',
    ],
  });

  const mina9 = buildCharacterModel(res, assets, tails, {
    species: 'future-punk',
    skin: '#e8c4b0',
    jacket: '#4c1d95',
    accent: '#f472b6',
    pants: '#0f172a',
    hair: '#22d3ee',
    wireColor: '#f472b6',
  }, false, pool);
  const minaX = ANALOG_SHOP_POS.x + 2.4;
  const minaZ = ANALOG_SHOP_POS.z - 1.2;
  mina9.group.position.set(minaX, stationHeight(minaX, minaZ), minaZ);
  mina9.group.rotation.y = Math.PI / 2.2;
  root.add(mina9.group);
  npcs.push({
    id: 'mina-9',
    name: 'Mina-9',
    role: 'Analog Ghost Cassettes & CRTs',
    speciesLabel: 'Synth Future-Punk',
    shopId: 'analog',
    getPosition: () => mina9.group.position,
    getRoutine: (c) => getShopSchedule('analog', c.period).activity,
    lines: [
      'Step right up to my CRT stack — they auto-tune to Sector 9\'s stray frequencies. Channel 2 is literally the sky.',
      'I recorded forty minutes of dead-channel sky snow onto a chrome cassette at 88 BPM. Hid it right behind the south crate.',
      'Look east and west down the boulevard — scooters and trolleys materialize right out of polygon wireframes.',
      'Rain makes magnetic tape sing warmer. Honestly? I wouldn\'t trade this corner for an off-world colony.',
    ],
  });

  const baku = buildCharacterModel(res, assets, tails, {
    species: 'okami-hybrid',
    skin: '#d9b092',
    jacket: '#1e3a5f',
    accent: '#fbbf24',
    pants: '#1e293b',
    hair: '#94a3b8',
    wireColor: '#fbbf24',
  }, false, pool);
  const bakuX = CONBINI_POS.x - 2.35;
  const bakuZ = CONBINI_POS.z - 1.4;
  baku.group.position.set(bakuX, stationHeight(bakuX, bakuZ), bakuZ);
  baku.group.rotation.y = -Math.PI / 2.2;
  root.add(baku.group);
  npcs.push({
    id: 'baku',
    name: 'Baku',
    role: 'Gekko Mart 24H Night Clerk',
    speciesLabel: 'Okami Bio-Hybrid',
    shopId: 'conbini',
    getPosition: () => baku.group.position,
    getRoutine: (c) => getShopSchedule('conbini', c.period).activity,
    lines: [
      'Welcome to Gekko 24H! Step up to the glowing vending machines — hot matcha\'s free if you catch the hologram.',
      'Mochi-X is snoozing under my south awning again. Little bio-cat hates wet paws, loves neon heat lamps.',
      'Cross the Shibuya crosswalk north to grab noodles at White Dragon or watch the Line 09 Electro-Trolley roll through!',
      'Every time the rain stops and the static sky shows through, customers buy twice as many peach sodas. Calms the nerves.',
    ],
  });

  // 2. Seated Blade Runner Noodle Bar Patrons
  const seatedSpecs: Array<{ name: string; species: CharacterSpecies; speciesLabel: string; seatIdx: number; jacket: string; accent: string; hair: string; lines: string[] }> = [
    {
      name: 'Nyx',
      species: 'neko-hybrid',
      speciesLabel: 'Neko Bio-Hybrid',
      seatIdx: 1,
      jacket: '#312e81',
      accent: '#38bdf8',
      hair: '#e2e8f0',
      lines: [
        'Best midnight ramen in Sector 9. You can sit right on the chrome stool next to me — Kenta serves fast.',
        'My cat whiskers tingle right before the Electro-Trolley glides across the crosswalk.',
      ],
    },
    {
      name: 'Riku-4',
      species: 'usagi-hybrid',
      speciesLabel: 'Usagi Bio-Hybrid',
      seatIdx: 4,
      jacket: '#701a75',
      accent: '#5eead4',
      hair: '#fbcfe8',
      lines: [
        'I delivered packages on a gyro-scooter up and down the East–West boulevard all shift. Nothing beats hot broth!',
        'Watch the boulevard edges — past Block 32 every rider dissolves straight into glowing wireframe triangles!',
      ],
    },
  ];
  const seatedRigs: CharacterRig[] = [];
  for (const s of seatedSpecs) {
    const rig = buildCharacterModel(res, assets, tails, {
      species: s.species,
      skin: '#eccab4',
      jacket: s.jacket,
      accent: s.accent,
      pants: '#0f172a',
      hair: s.hair,
      wireColor: s.accent,
    }, false, pool);
    rig.umbrella.visible = false;
    const sz = NOODLE_BAR_POS.z - 2.6 + s.seatIdx * 1.04;
    const sx = NOODLE_BAR_POS.x + 2.72;
    rig.group.position.set(sx, stationHeight(sx, sz) + 0.08, sz);
    rig.group.rotation.y = -Math.PI / 2;
    rig.leftLeg.rotation.x = -1.25;
    rig.rightLeg.rotation.x = -1.25;
    rig.leftArm.rotation.x = -0.8;
    rig.rightArm.rotation.x = -0.9;
    root.add(rig.group);
    seatedRigs.push(rig);
    npcs.push({
      id: `diner-${s.name.toLowerCase()}`,
      name: s.name,
      role: 'White Dragon Diner',
      speciesLabel: s.speciesLabel,
      getPosition: () => rig.group.position,
      getRoutine: () => 'Slurping hot noodles under the rain canopy',
      lines: s.lines,
    });
  }

  // 3. NE Bus Stop Waiting Commuters
  interface Commuter {
    rig: CharacterRig;
    waitX: number;
    waitZ: number;
    state: 'WAITING' | 'BOARDING' | 'GONE' | 'ARRIVING';
    timer: number;
  }
  const commuters: Commuter[] = [
    {
      rig: buildCharacterModel(res, assets, tails, {
        species: 'usagi-hybrid',
        skin: '#f3d6c4',
        jacket: '#1e3a8a',
        accent: '#f472b6',
        pants: '#1e293b',
        hair: '#f8fafc',
        wireColor: '#f472b6',
      }, true, pool),
      waitX: BUS_STOP_POS.x - 0.9,
      waitZ: BUS_STOP_POS.z + 0.35,
      state: 'WAITING',
      timer: 0,
    },
    {
      rig: buildCharacterModel(res, assets, tails, {
        species: 'future-punk',
        skin: '#d9ae90',
        jacket: '#334155',
        accent: '#34d399',
        pants: '#0f172a',
        hair: '#fde047',
        wireColor: '#34d399',
      }, true, pool),
      waitX: BUS_STOP_POS.x + 1.1,
      waitZ: BUS_STOP_POS.z + 0.35,
      state: 'WAITING',
      timer: 0,
    },
  ];
  for (const c of commuters) {
    c.rig.group.position.set(c.waitX, stationHeight(c.waitX, c.waitZ), c.waitZ);
    c.rig.group.rotation.y = 0;
    root.add(c.rig.group);
  }
  npcs.push({
    id: 'commuter-sora',
    name: 'Sora-7',
    role: 'Line 09 Trolley Commuter',
    speciesLabel: 'Usagi Bio-Hybrid',
    getPosition: () => commuters[0].rig.group.position,
    getRoutine: (_c, t) => (t.phase === 'BOARDING' ? 'Boarding the Electro-Punk Trolley!' : 'Waiting under the glass shelter for Line 09'),
    lines: [
      'Line 09 rolls right across the avenue sparking cyan whenever it comes through.',
      'Found a dropped Trolley Pass #404 on the bench here — stamped "Destination: Beyond Block 32."',
      'Watch closely when the trolley leaves westward — the whole streetcar dissolves into glowing cyan polygons!',
    ],
  });

  // 4. Autonomous "The Sims" AI Street & Upstairs Residents with Floating Mood Plumbobs & Live Conversations!
  const simsEngine = new Sector9SimsEngine();
  interface SimVisual {
    state: SimAgentState;
    rig: CharacterRig;
    plumbob: THREE.Mesh;
    plumbobMat: THREE.MeshBasicMaterial;
    phase: number;
  }
  const plumbobGeo = res.geo(new THREE.OctahedronGeometry(0.11, 0));
  plumbobGeo.scale(0.65, 1.35, 0.65);

  const simConfigs: Array<{
    id: string;
    name: string;
    species: CharacterSpecies;
    speciesLabel: string;
    startAnchorId: string;
    jacket: string;
    accent: string;
    hair: string;
    hunger: number;
    social: number;
    curiosity: number;
    floorLocked?: number;
    lines: string[];
  }> = [
    {
      id: 'sim-kiko',
      name: 'Kiko',
      species: 'kitsune-hybrid',
      speciesLabel: 'Kitsune Sim',
      startAnchorId: 'crosswalk-nw',
      jacket: '#581c87',
      accent: '#fb923c',
      hair: '#fb923c',
      hunger: 48,
      social: 42,
      curiosity: 78,
      lines: [
        'I live on this corner — grab noodles when I\'m hungry, chat at the crosswalk, and watch the static sky crack open.',
        'Try climbing the glowing cyan steel stairs right beside White Dragon — Deckard\'s 2nd-floor Rain Loft is unlocked!',
      ],
    },
    {
      id: 'sim-vex',
      name: 'Vex',
      species: 'future-punk',
      speciesLabel: 'Future-Punk Sim',
      startAnchorId: 'noodle-east',
      jacket: '#1e293b',
      accent: '#22d3ee',
      hair: '#f43f5e',
      hunger: 32,
      social: 46,
      curiosity: 65,
      lines: [
        'Every time my hunger drops I drift right back to White Dragon. You can walk inside Analog Ghost, Kuro\'s Clinic, and Gekko Mart too!',
        'Whatever you do, watch out past Block 32 on the boulevard — walk too far and you dissolve into polygons and snap right back here.',
      ],
    },
    {
      id: 'sim-tama',
      name: 'Tama',
      species: 'neko-hybrid',
      speciesLabel: 'Neko Sim',
      startAnchorId: 'conbini-front',
      jacket: '#134e4a',
      accent: '#5eead4',
      hair: '#c084fc',
      hunger: 72,
      social: 38,
      curiosity: 70,
      lines: [
        'Baku finally opened the doors to Gekko 24H! Step inside for chilled matcha or to find Mochi-X snoozing.',
        'Mina-9 hid a pirate radio rig all the way up on the 3rd-floor roof above White Dragon — climb both flights of stairs to pulse the sky!',
      ],
    },
    {
      id: 'sim-kira',
      name: 'Kira-X',
      species: 'usagi-hybrid',
      speciesLabel: 'Usagi Sim (2F Lounge)',
      startAnchorId: 'lounge-2f',
      jacket: '#701a75',
      accent: '#34d399',
      hair: '#fde047',
      hunger: 80,
      social: 52,
      curiosity: 82,
      floorLocked: FLOOR_2_Y,
      lines: [
        'Welcome up to the 2nd-Floor Bio-Hybrid Synth Arcade! Best rain view of the Shibuya crosswalk and Line 09 Trolley.',
        'Wait till you see the apartment windows across the street — neighbors pacing, TVs flickering, patrol spinner sweeping the mist.',
      ],
    },
  ];

  const simVisuals: SimVisual[] = [];
  for (let i = 0; i < simConfigs.length; i++) {
    const cfg = simConfigs[i];
    const st = simsEngine.registerSim({
      id: cfg.id,
      name: cfg.name,
      speciesLabel: cfg.speciesLabel,
      startAnchorId: cfg.startAnchorId,
      hunger: cfg.hunger,
      social: cfg.social,
      curiosity: cfg.curiosity,
      floorLocked: cfg.floorLocked,
    });
    const rig = buildCharacterModel(res, assets, tails, {
      species: cfg.species,
      skin: '#efd0bc',
      jacket: cfg.jacket,
      accent: cfg.accent,
      pants: '#0f172a',
      hair: cfg.hair,
      wireColor: cfg.accent,
    }, false, pool);
    const plumbobMat = res.mat(new THREE.MeshBasicMaterial({
      color: moodPlumbobColor(st.mood),
      transparent: true,
      opacity: 0.88,
    }));
    const plumbob = new THREE.Mesh(plumbobGeo, plumbobMat);
    plumbob.position.set(0, 2.28, 0);
    rig.group.add(plumbob);
    rig.group.position.set(st.x, st.y, st.z);
    rig.group.rotation.y = st.yaw;
    root.add(rig.group);
    simVisuals.push({ state: st, rig, plumbob, plumbobMat, phase: i * 1.6 });

    npcs.push({
      id: cfg.id,
      name: cfg.name,
      role: 'Sector 9 Autonomous Resident',
      speciesLabel: cfg.speciesLabel,
      getPosition: () => rig.group.position,
      getRoutine: () => activityStatusLabel(st),
      getLine: (c, nav, idx) => buildReactiveSimLine(st, c, nav, cfg.lines, idx),
      lines: cfg.lines,
    });
  }

  // 5. Strolling Boulevard Passersby (dissolve into translucent polygon wireframes near Block 32!)
  interface Walker {
    rig: CharacterRig;
    axis: 'x' | 'z';
    lane: number;
    pos: number;
    dir: number;
    speed: number;
    phase: number;
    name: string;
    speciesLabel: string;
    line: string;
  }
  const walkerPalettes: Array<CharacterPalette & { name: string; speciesLabel: string; line: string }> = [
    { species: 'future-punk', skin: '#e6be9e', jacket: '#1e293b', accent: '#22d3ee', pants: '#0f172a', hair: '#f43f5e', wireColor: '#22d3ee', name: 'Vex', speciesLabel: 'Future-Punk', line: 'Rain\'s warm tonight — good night for chrome boots and synth-bass.' },
    { species: 'kitsune-hybrid', skin: '#f3d1bc', jacket: '#581c87', accent: '#fb923c', pants: '#1e293b', hair: '#fb923c', wireColor: '#fb923c', name: 'Kiko', speciesLabel: 'Kitsune Bio-Hybrid', line: 'If you hear buzzing overhead, that\'s just the static sky bleeding through.' },
    { species: 'neko-hybrid', skin: '#e8c3ac', jacket: '#134e4a', accent: '#5eead4', pants: '#0f172a', hair: '#c084fc', wireColor: '#5eead4', name: 'Tama', speciesLabel: 'Neko Bio-Hybrid', line: 'Watch the edge of the boulevard — everyone turns to polygons past the towers!' },
    { species: 'okami-hybrid', skin: '#cfa488', jacket: '#374151', accent: '#fde047', pants: '#18181b', hair: '#64748b', wireColor: '#fde047', name: 'Fen', speciesLabel: 'Okami Bio-Hybrid', line: 'Heading to White Dragon before Kenta sells out of spicy miso.' },
    { species: 'usagi-hybrid', skin: '#f4d8c8', jacket: '#312e81', accent: '#f472b6', pants: '#1e293b', hair: '#e0f2fe', wireColor: '#f472b6', name: 'Yuki-B', speciesLabel: 'Usagi Bio-Hybrid', line: 'My bio-ears fold back automatically when the rain hits downpour mode.' },
    { species: 'future-punk', skin: '#d8ad8e', jacket: '#065f46', accent: '#34d399', pants: '#0f172a', hair: '#38bdf8', wireColor: '#34d399', name: 'Zero', speciesLabel: 'Future-Punk', line: 'Saw a holographic koi swim straight through the static cloud layer!' },
  ];

  const walkers: Walker[] = [];
  const walkerCount = perf.strollerCount;
  for (let i = 0; i < walkerCount; i++) {
    const p = walkerPalettes[i % walkerPalettes.length];
    const rig = buildCharacterModel(res, assets, tails, p, true, pool);
    const axis: 'x' | 'z' = i < Math.ceil(walkerCount * 0.6) ? 'x' : 'z';
    const side = i % 2 === 0 ? -1 : 1;
    const lane = axis === 'x' ? side * (6.75 + (i % 3) * 0.45) : side * (4.15 + (i % 2) * 0.45);
    const dir = i % 4 < 2 ? -1 : 1;
    const pos = -28 + (i / walkerCount) * 56;
    const wx = axis === 'x' ? pos : lane;
    const wz = axis === 'x' ? lane : pos;
    rig.group.position.set(wx, stationHeight(wx, wz), wz);
    root.add(rig.group);
    walkers.push({
      rig,
      axis,
      lane,
      pos,
      dir,
      speed: 1.55 + rand() * 0.9,
      phase: rand() * Math.PI * 2,
      name: p.name,
      speciesLabel: p.speciesLabel,
      line: p.line,
    });
    if (i < 4) {
      const wRef = walkers[i];
      npcs.push({
        id: `walker-${i}`,
        name: wRef.name,
        role: 'Sector 9 Passerby',
        speciesLabel: wRef.speciesLabel,
        getPosition: () => wRef.rig.group.position,
        getRoutine: (c) => (c.rainIntensity > 0.35 ? 'Hurrying along the rainy boulevard' : 'Strolling under the static sky break'),
        lines: [wRef.line, 'Portal\'s open at either end of the pedestrian avenue — safe travels across the loop.'],
      });
    }
  }

  // 5. Six Blender-Sculpted Neo-Futuristic Cyber-Scooters cruising PERPENDICULAR East <-> West!
  interface ScooterUnit {
    mesh: { group: THREE.Group; applyDissolve: (f: DissolveFactors) => void };
    x: number;
    z: number;
    dir: number;
    speed: number;
  }
  const scooters: ScooterUnit[] = [];
  const scooterPalettes: CharacterPalette[] = [
    { species: 'future-punk', skin: '#e6be9e', jacket: '#1e293b', accent: '#22d3ee', pants: '#1e293b', hair: '#f43f5e', wireColor: '#22d3ee' },
    { species: 'kitsune-hybrid', skin: '#f3d1bc', jacket: '#4c1d95', accent: '#f472b6', pants: '#0f172a', hair: '#fb923c', wireColor: '#f472b6' },
    { species: 'neko-hybrid', skin: '#ecc6b0', jacket: '#155e75', accent: '#fde047', pants: '#1e293b', hair: '#5eead4', wireColor: '#fde047' },
    { species: 'usagi-hybrid', skin: '#f4d8c8', jacket: '#581c87', accent: '#34d399', pants: '#0f172a', hair: '#f8fafc', wireColor: '#34d399' },
    { species: 'okami-hybrid', skin: '#cfa488', jacket: '#334155', accent: '#fb923c', pants: '#0f172a', hair: '#94a3b8', wireColor: '#fb923c' },
    { species: 'future-punk', skin: '#e6be9e', jacket: '#1e3a8a', accent: '#38bdf8', pants: '#0f172a', hair: '#f472b6', wireColor: '#38bdf8' },
  ];
  const scooterCount = Math.min(scooterPalettes.length, perf.scooterCount);
  const sharedScooterConeTex = res.tex(createVolumetricConeTex());
  const sharedScooterBeamGeo = res.geo(new THREE.ConeGeometry(0.58, 3.6, 14, 1, true).rotateZ(Math.PI / 2));
  const sharedScooterWireGeo = res.geo(new THREE.BoxGeometry(2.1, 0.95, 0.82, 2, 1, 1));
  for (let i = 0; i < scooterCount; i++) {
    const dir = i % 2 === 0 ? -1 : 1;
    const sz = dir < 0 ? SCOOTER_LANE_WEST_Z : SCOOTER_LANE_EAST_Z;
    const sc = buildCyberScooter(
      res,
      assets,
      tails,
      scooterPalettes[i],
      pool,
      sharedScooterConeTex,
      sharedScooterBeamGeo,
      sharedScooterWireGeo,
    );
    const sx = -31 + (i / scooterCount) * 62;
    sc.group.position.set(sx, 0, sz);
    sc.group.rotation.y = dir > 0 ? 0 : Math.PI;
    root.add(sc.group);
    scooters.push({ mesh: sc, x: sx, z: sz, dir, speed: 6.4 + (i % 3) * 1.15 });
  }

  const update = (dt: number, elapsed: number, cycle: CycleSnapshot, trolley: TrolleyState) => {
    const safeDt = Math.min(dt, 0.1);
    const openUmbrellas = cycle.rainIntensity > 0.32;

    const kentaSpeed = cycle.period === 'MIDNIGHT' || cycle.period === 'DUSK' ? 5.2 : 2.6;
    chefKenta.rightArm.rotation.x = -0.9 + Math.sin(elapsed * kentaSpeed) * 0.35;
    chefKenta.leftArm.rotation.x = -0.7 + Math.cos(elapsed * kentaSpeed * 0.8) * 0.2;
    chefKenta.group.position.z = NOODLE_BAR_POS.z + Math.sin(elapsed * 0.65) * 1.25;

    const sableOut = openUmbrellas ? 0 : 0.75;
    drSable.group.position.x = sableBaseX - sableOut;
    drSable.umbrella.visible = openUmbrellas;
    if (drSable.tail) drSable.tail.rotation.y = Math.sin(elapsed * 2.5) * 0.32;
    drSable.rightArm.rotation.x = -0.45 + Math.sin(elapsed * 2.2) * 0.18;

    const beat = Math.sin(elapsed * (88 / 60) * Math.PI * 2);
    mina9.group.position.y = stationHeight(minaX, minaZ) + Math.max(0, beat) * 0.04;
    mina9.umbrella.visible = openUmbrellas;
    mina9.leftArm.rotation.x = -0.5 + beat * 0.12;

    baku.group.position.z = bakuZ + Math.sin(elapsed * 0.55) * 1.1;
    baku.umbrella.visible = openUmbrellas;
    baku.rightArm.rotation.x = -0.6 + Math.sin(elapsed * 3.1) * 0.25;
    if (baku.tail) baku.tail.rotation.y = Math.sin(elapsed * 3.0) * 0.28;

    seatedRigs.forEach((r, idx) => {
      r.rightArm.rotation.x = -0.95 + Math.sin(elapsed * 2.4 + idx) * 0.22;
      if (r.tail) r.tail.rotation.y = Math.sin(elapsed * 2.8 + idx) * 0.35;
    });

    commuters.forEach((c, idx) => {
      c.rig.umbrella.visible = openUmbrellas && c.state !== 'GONE';
      if (trolley.arrivedEvent && c.state === 'WAITING') {
        c.state = 'BOARDING';
      }
      if (trolley.departedEvent && c.state === 'BOARDING') {
        c.state = 'GONE';
        c.timer = 9 + idx * 5;
      }

      if (c.state === 'WAITING') {
        c.rig.group.visible = true;
        c.rig.group.position.set(c.waitX, stationHeight(c.waitX, c.waitZ), c.waitZ);
        c.rig.group.rotation.y = 0;
        c.rig.leftLeg.rotation.x = 0;
        c.rig.rightLeg.rotation.x = 0;
        if (c.rig.tail) c.rig.tail.rotation.y = Math.sin(elapsed * 2.6 + idx) * 0.25;
      } else if (c.state === 'BOARDING') {
        const targetZ = TROLLEY_TRACK_Z - 0.5;
        const dz = targetZ - c.rig.group.position.z;
        if (Math.abs(dz) > 0.15) {
          c.rig.group.position.z += Math.sign(dz) * safeDt * 1.8;
          c.rig.group.position.y = stationHeight(c.rig.group.position.x, c.rig.group.position.z);
          const stride = Math.sin(elapsed * 9.0 + idx) * 0.55;
          c.rig.leftLeg.rotation.x = stride;
          c.rig.rightLeg.rotation.x = -stride;
        } else {
          c.state = 'GONE';
          c.timer = 14 + idx * 6;
          c.rig.group.visible = false;
        }
      } else if (c.state === 'GONE') {
        c.rig.group.visible = false;
        c.timer -= safeDt;
        if (c.timer <= 0 && trolley.phase === 'OFFSCREEN') {
          c.state = 'ARRIVING';
          c.rig.group.position.set(25, stationHeight(25, c.waitZ), c.waitZ);
          c.rig.group.visible = true;
        }
      } else if (c.state === 'ARRIVING') {
        const dx = c.waitX - c.rig.group.position.x;
        if (Math.abs(dx) > 0.2) {
          c.rig.group.position.x += Math.sign(dx) * safeDt * 2.1;
          c.rig.group.position.y = stationHeight(c.rig.group.position.x, c.rig.group.position.z);
          c.rig.group.rotation.y = -Math.PI / 2;
          const stride = Math.sin(elapsed * 8.0 + idx) * 0.52;
          c.rig.leftLeg.rotation.x = stride;
          c.rig.rightLeg.rotation.x = -stride;
          c.rig.applyDissolve(computeDissolveFactors(c.rig.group.position.x));
        } else {
          c.state = 'WAITING';
          c.rig.applyDissolve({ solidOpacity: 1, wireOpacity: 0, visible: true });
        }
      }
    });

    for (const w of walkers) {
      w.pos += w.dir * w.speed * safeDt;
      if (w.pos > 33.2) w.pos = -33.2;
      if (w.pos < -33.2) w.pos = 33.2;

      const wx = w.axis === 'x' ? w.pos : w.lane;
      const wz = w.axis === 'x' ? w.lane : w.pos;
      w.rig.group.position.set(wx, stationHeight(wx, wz), wz);
      w.rig.group.rotation.y = w.axis === 'x'
        ? (w.dir > 0 ? Math.PI / 2 : -Math.PI / 2)
        : (w.dir > 0 ? 0 : Math.PI);

      const stride = Math.sin(elapsed * w.speed * 4.2 + w.phase) * 0.58;
      w.rig.leftLeg.rotation.x = stride;
      w.rig.rightLeg.rotation.x = -stride;
      w.rig.leftArm.rotation.x = -stride * 0.65;
      w.rig.rightArm.rotation.x = openUmbrellas ? -0.9 : stride * 0.65;
      w.rig.umbrella.visible = openUmbrellas;
      if (w.rig.tail) w.rig.tail.rotation.y = Math.sin(elapsed * 3.8 + w.phase) * 0.35;

      w.rig.applyDissolve(computeDissolveFactors(w.pos));
    }

    // Step autonomous "The Sims" residents: walk between shops, chat face-to-face, spin mood plumbobs!
    simsEngine.update(safeDt, elapsed, cycle, trolley);
    for (const sv of simVisuals) {
      const s = sv.state;
      sv.rig.group.position.set(s.x, s.y, s.z);
      sv.rig.group.rotation.y = s.yaw;
      sv.rig.umbrella.visible = openUmbrellas && s.y < 1.0 && Math.abs(s.x) < 7.2;
      if (sv.rig.tail) sv.rig.tail.rotation.y = Math.sin(elapsed * 3.2 + sv.phase) * 0.32;

      if (s.walking) {
        const stride = Math.sin(elapsed * 7.2 + sv.phase) * 0.56;
        sv.rig.leftLeg.rotation.x = stride;
        sv.rig.rightLeg.rotation.x = -stride;
        sv.rig.leftArm.rotation.x = -stride * 0.65;
        sv.rig.rightArm.rotation.x = sv.rig.umbrella.visible ? -0.9 : stride * 0.65;
      } else {
        sv.rig.leftLeg.rotation.x = 0;
        sv.rig.rightLeg.rotation.x = 0;
        if (s.activity === 'CHATTING') {
          sv.rig.leftArm.rotation.x = -0.55 + Math.sin(elapsed * 4.2 + sv.phase) * 0.25;
          sv.rig.rightArm.rotation.x = -0.65 + Math.cos(elapsed * 3.6 + sv.phase) * 0.28;
        } else if (s.activity === 'EATING_NOODLES' || s.activity === 'LOUNGE_ARCADE') {
          sv.rig.rightArm.rotation.x = -0.85 + Math.sin(elapsed * 3.4 + sv.phase) * 0.18;
          sv.rig.leftArm.rotation.x = -0.7;
        } else {
          sv.rig.leftArm.rotation.x = -0.15;
          sv.rig.rightArm.rotation.x = sv.rig.umbrella.visible ? -0.9 : -0.15;
        }
      }

      sv.plumbob.rotation.y = elapsed * 2.1 + sv.phase;
      sv.plumbob.position.y = 2.26 + Math.sin(elapsed * 3.0 + sv.phase) * 0.08;
      sv.plumbobMat.color.set(moodPlumbobColor(s.mood));
    }

    for (const s of scooters) {
      s.x += s.dir * s.speed * safeDt;
      if (s.x > 33.8) s.x = -33.8;
      if (s.x < -33.8) s.x = 33.8;
      s.mesh.group.position.set(s.x, 0.02 + Math.sin(elapsed * 8.0 + s.z) * 0.014, s.z);
      s.mesh.applyDissolve(computeDissolveFactors(s.x));
    }
  };

  return {
    npcs,
    simsEngine,
    getActiveChatter: () => simsEngine.activeChatter,
    update,
  };
}
