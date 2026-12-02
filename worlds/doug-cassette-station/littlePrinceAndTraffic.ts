import * as THREE from 'three/webgpu';
import { breathe, seededRandom } from '@portalverse/core/rooms/kit';
import {
  FLOOR_2_Y,
  GOLDEN_FOX_POS,
  ROSE_SHRINE_SKYBRIDGE_POS,
  ROSE_SHRINE_SUMMIT_POS,
  SCOOTER_LANE_EAST_Z,
  SCOOTER_LANE_WEST_Z,
  stationHeight,
  type SolidBox,
  type SolidCylinder,
} from './terrain';
import {
  computeDissolveFactors,
  type CycleSnapshot,
  type TrolleyState,
} from './worldState';
import { createOrganicTailGeo } from './models';
import { createVolumetricConeTex, type BlenderAssetPack, type ResourceBag } from './city';
import type { CityPbrMaterialPack } from './pbrMaterials';
import type { IPhonePerformanceProfile } from './iphoneMode';
import { buildCharacterModel, type TalkableNpc } from './characters';
import type { CharacterInstancePool } from './characterPool';

// ---------------------------------------------------------------------------
// Pure, testable simulation helpers for Cyber-Taxi traffic & Little Prince Fox taming
// ---------------------------------------------------------------------------

export interface CyberTaxiSim {
  x: number;
  z: number;
  dir: 1 | -1;
  maxSpeed: number;
  speed: number;
  honkCooldown: number;
}

/**
 * Steps a perpendicular East–West Cyber-Taxi along the boulevard, smoothly slowing and
 * yielding before the Shibuya crosswalk when the signal is red for vehicles or when the
 * Electro-Punk Trolley is occupying the intersection, then wrapping cleanly past Block 32!
 */
export function stepCyberTaxi(
  taxi: CyberTaxiSim,
  dt: number,
  vehiclesYield: boolean,
): void {
  const safeDt = Math.min(dt, 0.1);
  if (taxi.honkCooldown > 0) taxi.honkCooldown = Math.max(0, taxi.honkCooldown - safeDt);

  // Stop-line before the central Shibuya crosswalk (|x| ~ 5.6..9.5 on approaching side)
  const approachingStop =
    vehiclesYield &&
    ((taxi.dir === 1 && taxi.x > -10.5 && taxi.x < -5.2) ||
      (taxi.dir === -1 && taxi.x < 10.5 && taxi.x > 5.2));

  const targetSpeed = approachingStop ? 0 : taxi.maxSpeed;
  const accel = approachingStop ? 6.5 : 3.2;
  taxi.speed += (targetSpeed - taxi.speed) * Math.min(1, safeDt * accel);
  if (approachingStop && taxi.speed < 0.08) taxi.speed = 0;

  taxi.x += taxi.dir * taxi.speed * safeDt;
  if (taxi.dir === 1 && taxi.x > 33.8) taxi.x = -33.8;
  if (taxi.dir === -1 && taxi.x < -33.8) taxi.x = 33.8;
}

export const FOX_TAMING_LINES: ReadonlyArray<string> = [
  'Please... tame me! To me, you are still nothing more than a traveler like a hundred thousand others. Sit a little closer in the rain.',
  'Better to come back at the same hour! If you come at four o\'clock in the afternoon, then at three o\'clock I shall already begin to be happy.',
  'You have tamed me! Here is my secret, a very simple secret: It is only with the heart that one can see rightly; what is essential is invisible to the eyes.',
  'You become responsible, forever, for what you have tamed. You are responsible for your rose up on the sky-bridge... and look up when the static sky clears.',
];

export function advanceFoxTaming(currentStage: number): number {
  return Math.min(FOX_TAMING_LINES.length - 1, currentStage + 1);
}

export function getFoxStageLine(stage: number): string {
  const idx = Math.max(0, Math.min(FOX_TAMING_LINES.length - 1, stage));
  return FOX_TAMING_LINES[idx];
}

export interface LittlePrinceAndTrafficHandle {
  npcs: TalkableNpc[];
  triggerTendRose: () => string;
  triggerFoxTame: () => { stage: number; line: string };
  getFoxTameStage: () => number;
  getNearestVehiclePool: () => { x: number; z: number } | null;
  update: (
    dt: number,
    elapsed: number,
    cycle: CycleSnapshot,
    trolley: TrolleyState,
    crosswalkPedGreen: boolean,
  ) => void;
}

/**
 * Builds the GTA VI Bustling Miniature City Traffic Layer + The Little Prince Poetic World Layer:
 * - Sculpted Cyber-Taxis (`cyber_taxi_spinner.glb`) yielding at the Shibuya crosswalk & dissolving past Block 32
 * - High-Altitude Aerial Spinner Sky-Traffic with sweeping searchlights & nav strobes
 * - Asteroid B-612 Floating Miniature Planetoid with 3 tiny volcanoes & golden-scarfed silhouette
 * - The Aviator's Vintage Biplane (`little_prince_biplane.glb`) banking around the megatowers + loft model
 * - Two Interactive Glass Bell-Jar Rose Shrines (`b612_rose_shrine.glb`) on 2F Sky-Bridge & 7F Cloud Nine
 * - Renard-B612 (Sculpted Interactive Golden Fox with 3-stage Taming Arc)
 * - Lamplighter K-612 (Autonomous Streetlamp Ritual Patrol NPC!)
 * - Painted Asteroid B-612 & Drawing #1 Boa Constrictor Alley Mural + Drawing #2 Sheep Box + Payphone Booth
 * - Single InstancedMesh of drifting golden rose petals & neon rain-blown paper scraps
 */
export async function buildLittlePrinceAndTraffic(
  root: THREE.Group,
  res: ResourceBag,
  assets: BlenderAssetPack,
  pbr: CityPbrMaterialPack,
  solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] },
  perf: IPhonePerformanceProfile,
  pool?: CharacterInstancePool,
): Promise<LittlePrinceAndTrafficHandle> {
  const rand = seededRandom(6122049);
  const npcs: TalkableNpc[] = [];
  const coneFadeTex = res.tex(createVolumetricConeTex());

  const goldGlowMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#fbbf24',
    emissiveIntensity: 2.3,
    roughness: 0.2,
  }));
  const roseGlowMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#fda4af',
    emissive: '#f43f5e',
    emissiveIntensity: 2.2,
    roughness: 0.25,
  }));
  const cyanGlowMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#a5f3fc',
    emissive: '#22d3ee',
    emissiveIntensity: 2.2,
    roughness: 0.2,
  }));

  // =========================================================================
  // 1. GTA VI STREET-LEVEL CYBER-TAXI TRAFFIC (`cyber_taxi_spinner.glb`)
  // =========================================================================
  interface TaxiVisual {
    sim: CyberTaxiSim;
    group: THREE.Group;
    solidRoot: THREE.Object3D;
    wireRoot: THREE.Object3D;
    solidMats: THREE.Material[];
    wireMat: THREE.MeshBasicMaterial;
    beamMat: THREE.MeshBasicMaterial;
  }
  const taxis: TaxiVisual[] = [];
  const taxiSpecs: Array<{ startX: number; z: number; dir: 1 | -1; speed: number; paint: string; accent: string }> = [
    { startX: -22.0, z: SCOOTER_LANE_EAST_Z + 0.55, dir: 1, speed: 5.8, paint: '#1e293b', accent: '#fbbf24' },
    { startX: 24.5, z: SCOOTER_LANE_WEST_Z - 0.15, dir: -1, speed: 6.2, paint: '#0f172a', accent: '#22d3ee' },
    ...(perf.isIPhone ? [] : [{ startX: 12.0, z: SCOOTER_LANE_EAST_Z + 0.55, dir: 1 as const, speed: 5.4, paint: '#31122a', accent: '#f472b6' }]),
  ];

  const sharedTaxiWireGeo = res.geo(new THREE.BoxGeometry(3.8, 1.05, 1.72, 2, 1, 2));
  const sharedTaxiBeamGeo = res.geo(new THREE.ConeGeometry(0.62, 4.2, 10, 1, true).rotateZ(Math.PI / 2));

  for (const spec of taxiSpecs) {
    const g = new THREE.Group();
    const solidRoot = assets.taxiSpinner.scene.clone(true);
    solidRoot.scale.setScalar(0.86);
    const solidMats: THREE.Material[] = [];
    const paintCol = new THREE.Color(spec.paint);
    const accCol = new THREE.Color(spec.accent);
    const matCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();

    solidRoot.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.MeshStandardMaterial;
      const isTinted = src.name === 'SpinnerBody' || src.name === 'SpinnerAccent';
      if (!isTinted) {
        if ('envMapIntensity' in src) src.envMapIntensity = 1.7;
        return;
      }
      let mat = matCache.get(src);
      if (!mat) {
        mat = src.clone();
        mat.envMapIntensity = 1.75;
        if (src.name === 'SpinnerBody') mat.color.copy(paintCol);
        else if (src.name === 'SpinnerAccent') {
          mat.color.copy(accCol);
          mat.emissive.copy(accCol);
          mat.emissiveIntensity = 2.6;
        }
        res.mat(mat);
        matCache.set(src, mat);
        solidMats.push(mat);
      }
      mesh.material = mat;
    });
    g.add(solidRoot);

    const wireMat = res.mat(new THREE.MeshBasicMaterial({
      color: spec.accent,
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    const wireRoot = new THREE.Group();
    const wireCage = new THREE.Mesh(sharedTaxiWireGeo, wireMat);
    wireCage.position.set(0, 0.68, 0);
    wireRoot.add(wireCage);
    wireRoot.visible = false;
    g.add(wireRoot);

    // Dual soft volumetric headlight cones slicing through the rain!
    const beamMat = res.mat(new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      map: coneFadeTex,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    for (const lz of [-0.46, 0.46]) {
      const cone = new THREE.Mesh(sharedTaxiBeamGeo, beamMat);
      cone.position.set(3.85, 0.46, lz);
      g.add(cone);
    }

    g.rotation.y = spec.dir === 1 ? 0 : Math.PI;
    g.position.set(spec.startX, 0.04, spec.z);
    root.add(g);

    taxis.push({
      sim: { x: spec.startX, z: spec.z, dir: spec.dir, maxSpeed: spec.speed, speed: spec.speed, honkCooldown: 0 },
      group: g,
      solidRoot,
      wireRoot,
      solidMats,
      wireMat,
      beamMat,
    });
  }

  // =========================================================================
  // 2. HIGH-ALTITUDE AERIAL SPINNER SKY-TRAFFIC (Blade Runner / GTA Skyways!)
  // =========================================================================
  interface AerialSpinner {
    group: THREE.Group;
    radiusX: number;
    radiusZ: number;
    y: number;
    speed: number;
    phase: number;
    dir: 1 | -1;
    searchlight: THREE.Mesh;
  }
  const aerialSpinners: AerialSpinner[] = [];
  const aerialCount = perf.isIPhone ? 1 : 2;
  const searchConeMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#bae6fd',
    map: coneFadeTex,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));

  for (let i = 0; i < aerialCount; i++) {
    const g = new THREE.Group();
    const body = assets.taxiSpinner.scene.clone(true);
    body.scale.setScalar(0.92);
    g.add(body);

    const searchlight = new THREE.Mesh(res.geo(new THREE.ConeGeometry(2.4, 14.0, 14, 1, true)), searchConeMat);
    searchlight.position.set(1.2, -7.0, 0);
    searchlight.rotation.z = 0.25;
    g.add(searchlight);

    root.add(g);
    aerialSpinners.push({
      group: g,
      radiusX: 16.0 + i * 5.2,
      radiusZ: 18.0 + (i % 2) * 7.5,
      y: 22.0 + i * 5.4,
      speed: 0.22 + i * 0.04,
      phase: i * 1.65,
      dir: i % 2 === 0 ? 1 : -1,
      searchlight,
    });
  }

  await breathe();

  // =========================================================================
  // 3. THE LITTLE PRINCE — ASTEROID B-612 MINIATURE PLANETOID IN THE SKY!
  //    Floating poetically at (18.5, 42.5, 16.5) near Cloud Nine 7F Summit
  //    with 3 tiny volcanoes (2 gently smoking, 1 extinct), baobab sprouts &
  //    a golden-scarfed Prince silhouette gazing down over Sector 9!
  // =========================================================================
  const b612Group = new THREE.Group();
  b612Group.name = 'asteroid-b612';
  b612Group.position.set(18.5, 42.5, 16.5);

  const planetMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#64748b',
    map: pbr.concrete.map,
    normalMap: pbr.concrete.normalMap,
    roughness: 0.86,
    metalness: 0.08,
    emissive: '#33291a',
    emissiveIntensity: 0.25,
  }));
  const planetCore = new THREE.Mesh(res.geo(new THREE.IcosahedronGeometry(2.35, 2)), planetMat);
  b612Group.add(planetCore);

  // Warm starlight halo ring orbiting Asteroid B-612
  const b612Ring = new THREE.Mesh(res.geo(new THREE.TorusGeometry(3.35, 0.04, 8, 36).rotateX(Math.PI * 0.42)), goldGlowMat);
  b612Group.add(b612Ring);

  // 3 Miniature Volcanoes (2 active with warm glowing craters + rising smoke puffs, 1 extinct!)
  const volcanoSpecs: Array<{ pos: [number, number, number]; rot: [number, number, number]; active: boolean }> = [
    { pos: [-1.15, 2.02, 0.45], rot: [0.22, 0, 0.48], active: true },
    { pos: [1.22, 1.96, -0.4], rot: [-0.2, 0, -0.52], active: true },
    { pos: [0.35, 1.82, 1.48], rot: [0.68, 0, -0.16], active: false },
  ];
  const volcanoPuffs: Array<{ mesh: THREE.Mesh; base: THREE.Vector3; phase: number }> = [];
  const puffMat = res.mat(new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.36, depthWrite: false }));
  for (let vi = 0; vi < volcanoSpecs.length; vi++) {
    const v = volcanoSpecs[vi];
    const cone = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.42, 0.68, 9)), pbr.concrete);
    cone.position.set(v.pos[0], v.pos[1], v.pos[2]);
    cone.rotation.set(v.rot[0], v.rot[1], v.rot[2]);
    b612Group.add(cone);
    if (v.active) {
      const lava = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.11, 8, 6)), goldGlowMat);
      lava.position.set(v.pos[0], v.pos[1] + 0.32, v.pos[2]);
      b612Group.add(lava);
      for (let p = 0; p < 3; p++) {
        const puff = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.16, 7, 5)), puffMat);
        b612Group.add(puff);
        volcanoPuffs.push({ mesh: puff, base: new THREE.Vector3(v.pos[0], v.pos[1] + 0.44, v.pos[2]), phase: p / 3 + vi * 0.27 });
      }
    }
  }

  // Tiny Baobab seedling sprouts + Golden-Scarfed Little Prince silhouette + Mini Rose atop B-612!
  const princeCoatMat = res.mat(new THREE.MeshStandardMaterial({ color: '#1d4ed8', emissive: '#1e40af', emissiveIntensity: 0.45, roughness: 0.5 }));
  const princeSilhouette = new THREE.Group();
  princeSilhouette.position.set(0, 2.35, 0);
  const pBody = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.24, 0.92, 10)), princeCoatMat);
  pBody.position.y = 0.46;
  const pHead = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.18, 12, 8)), goldGlowMat);
  pHead.position.y = 1.06;
  const pScarf = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.15, 0.12, 0.08)), goldGlowMat);
  pScarf.position.set(0.52, 0.88, 0);
  pScarf.rotation.z = 0.18;
  princeSilhouette.add(pBody, pHead, pScarf);
  b612Group.add(princeSilhouette);

  // Tiny glowing rose beside the Prince on B-612
  const miniRose = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.16, 10, 8)), roseGlowMat);
  miniRose.position.set(-0.56, 2.58, 0.25);
  b612Group.add(miniRose);
  root.add(b612Group);

  // =========================================================================
  // 4. THE AVIATOR'S VINTAGE BIPLANE (`little_prince_biplane.glb`)
  //    Banking gracefully around the Neo-Tokyo skyline + miniature hanging inside Deckard's Loft!
  // =========================================================================
  const skyBiplane = assets.biplane.scene.clone(true);
  skyBiplane.scale.setScalar(1.18);
  const skyPropeller = skyBiplane.getObjectByName('Propeller');
  root.add(skyBiplane);

  // Charming wooden miniature mail-plane hanging inside Deckard's 2F Rain Loft!
  const loftBiplane = assets.biplane.scene.clone(true);
  loftBiplane.scale.setScalar(0.24);
  loftBiplane.position.set(-10.2, FLOOR_2_Y + 3.05, -11.2);
  loftBiplane.rotation.set(0.08, 0.65, -0.12);
  const loftPropeller = loftBiplane.getObjectByName('Propeller');
  root.add(loftBiplane);

  // =========================================================================
  // 5. TWO INTERACTIVE GLASS BELL-JAR ROSE SHRINES (`b612_rose_shrine.glb`)
  //    (A) 2F North Sky-Bridge Conservatory Niche  (B) Cloud Nine 7F Summit Sanctuary
  // =========================================================================
  const roseShrines: Array<{ group: THREE.Group; halo: THREE.Mesh; baseScale: number }> = [];
  for (const pos of [ROSE_SHRINE_SKYBRIDGE_POS, ROSE_SHRINE_SUMMIT_POS]) {
    const sg = new THREE.Group();
    sg.position.set(pos.x, pos.y, pos.z);
    const model = assets.roseShrine.scene.clone(true);
    model.scale.setScalar(0.76);
    sg.add(model);

    const halo = new THREE.Mesh(
      res.geo(new THREE.RingGeometry(0.55, 0.68, 24).rotateX(-Math.PI / 2)),
      res.mat(new THREE.MeshBasicMaterial({
        color: '#fb7185',
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })),
    );
    halo.position.y = 0.05;
    sg.add(halo);
    root.add(sg);
    solids.cylinders.push({ x: pos.x, z: pos.z, radius: 0.46, minY: pos.y, maxY: pos.y + 1.8 });
    roseShrines.push({ group: sg, halo, baseScale: 0.76 });
  }

  // =========================================================================
  // 6. RENARD-B612 — THE SCULPTED GOLDEN DESERT FOX (Interactive Taming Companion!)
  // =========================================================================
  const foxGroup = new THREE.Group();
  foxGroup.name = 'renard-b612-fox';
  foxGroup.position.set(GOLDEN_FOX_POS.x, GOLDEN_FOX_POS.y, GOLDEN_FOX_POS.z);

  // Warm wooden crate plinth + subtle golden star halo
  const plinth = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.95, 0.46, 0.95)), pbr.wood);
  plinth.position.y = 0.23;
  foxGroup.add(plinth);
  solids.boxes.push({
    minX: GOLDEN_FOX_POS.x - 0.52,
    maxX: GOLDEN_FOX_POS.x + 0.52,
    minZ: GOLDEN_FOX_POS.z - 0.52,
    maxZ: GOLDEN_FOX_POS.z + 0.52,
    minY: 0,
    maxY: 1.35,
  });

  const foxCoatMat = res.mat(new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.58, metalness: 0.05, envMapIntensity: 1.2 }));
  const foxCreamMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fef3c7', roughness: 0.65 }));
  const foxNoseMat = res.mat(new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.2, metalness: 0.3 }));

  const foxBodyGroup = new THREE.Group();
  foxBodyGroup.position.set(0, 0.46, 0);
  foxBodyGroup.rotation.y = Math.PI * 0.28; // facing the crosswalk & player arrival!

  const fTorso = new THREE.Mesh(res.geo(new THREE.CapsuleGeometry(0.17, 0.34, 8, 12)), foxCoatMat);
  fTorso.position.set(0, 0.30, 0);
  fTorso.rotation.x = 0.28;
  const fChest = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.15, 12, 10)), foxCreamMat);
  fChest.position.set(0, 0.34, 0.12);
  const fHead = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.16, 14, 10)), foxCoatMat);
  fHead.position.set(0, 0.56, 0.14);
  fHead.scale.set(0.95, 0.88, 1.12);
  const fSnout = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.075, 0.22, 10).rotateX(Math.PI / 2)), foxCreamMat);
  fSnout.position.set(0, 0.53, 0.31);
  const fNose = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.026, 8, 6)), foxNoseMat);
  fNose.position.set(0, 0.53, 0.42);
  // Iconic oversized alert Desert Fox / Fennec ears!
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.08, 0.28, 8)), foxCoatMat);
    ear.position.set(side * 0.11, 0.74, 0.10);
    ear.rotation.set(0.12, 0, -side * 0.32);
    const earIn = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.045, 0.20, 6)), foxCreamMat);
    earIn.position.set(side * 0.11, 0.73, 0.12);
    earIn.rotation.set(0.12, 0, -side * 0.32);
    const eye = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.024, 8, 6)), goldGlowMat);
    eye.position.set(side * 0.068, 0.59, 0.26);
    const paw = new THREE.Mesh(res.geo(new THREE.CapsuleGeometry(0.036, 0.24, 5, 8)), foxCoatMat);
    paw.position.set(side * 0.085, 0.14, 0.14);
    foxBodyGroup.add(ear, earIn, eye, paw);
  }
  const foxTail = new THREE.Mesh(res.geo(createOrganicTailGeo(0.68, 0.115, 0.85)), foxCoatMat);
  foxTail.position.set(0, 0.18, -0.14);
  const foxTailTip = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.085, 10, 8)), foxCreamMat);
  foxTailTip.position.set(-0.04, 0.32, -0.76);
  foxTail.add(foxTailTip);
  foxBodyGroup.add(fTorso, fChest, fHead, fSnout, fNose, foxTail);
  foxGroup.add(foxBodyGroup);

  const foxAura = new THREE.Mesh(
    res.geo(new THREE.RingGeometry(0.56, 0.72, 24).rotateX(-Math.PI / 2)),
    res.mat(new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })),
  );
  foxAura.position.y = 0.04;
  foxGroup.add(foxAura);
  root.add(foxGroup);

  let foxTameStage = 0;
  npcs.push({
    id: 'renard-b612',
    name: 'Renard-B612',
    role: 'The Golden Desert Fox',
    speciesLabel: 'Little Prince Companion',
    getPosition: () => foxGroup.position,
    getRoutine: () =>
      foxTameStage >= 2
        ? '✨ Tamed friend — gazing warmly at the star-lit rain'
        : `🦊 Waiting patiently by the lantern (Tame progress: ${foxTameStage}/2 — press [T]!)`,
    getLine: () => getFoxStageLine(foxTameStage),
    lines: FOX_TAMING_LINES,
  });

  // =========================================================================
  // 7. LAMPLIGHTER K-612 (Autonomous Streetlamp Ritual Patrol NPC!)
  // =========================================================================
  const tailsDummy = {
    foxTail: res.geo(createOrganicTailGeo(0.5, 0.08, 0.6)),
    catTail: res.geo(createOrganicTailGeo(0.45, 0.04, 0.8)),
    wolfTail: res.geo(createOrganicTailGeo(0.45, 0.08, 0.4)),
  };
  const lamplighterRig = buildCharacterModel(res, assets, tailsDummy, {
    species: 'future-punk',
    skin: '#e6c2a8',
    jacket: '#1e3a5f',
    accent: '#fbbf24',
    pants: '#0f172a',
    hair: '#fde68a',
    wireColor: '#fbbf24',
  }, false, pool);
  // Golden Streetlamp Igniter Staff held in right hand!
  const staff = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.022, 0.022, 2.35, 8)), pbr.steel);
  staff.position.set(0.02, -0.35, 0.14);
  const staffLantern = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.11, 0)), goldGlowMat);
  staffLantern.position.set(0.02, 0.86, 0.14);
  lamplighterRig.rightArm.add(staff, staffLantern);
  // Flowing golden Little Prince scarf around collar!
  const scarfTail = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.14, 0.06, 0.72)), goldGlowMat);
  scarfTail.position.set(0.12, 1.38, -0.34);
  scarfTail.rotation.x = 0.25;
  lamplighterRig.group.add(scarfTail);
  root.add(lamplighterRig.group);

  const lampWaypoints: ReadonlyArray<{ x: number; z: number; label: string }> = [
    { x: -5.4, z: -6.9, label: 'NW Streetlamp' },
    { x: 5.4, z: -6.9, label: 'NE Streetlamp' },
    { x: 5.4, z: 6.9, label: 'SE Streetlamp' },
    { x: -5.4, z: 6.9, label: 'SW Streetlamp' },
  ];
  let lampIdx = 0;
  let lampPause = 2.0;
  lamplighterRig.group.position.set(lampWaypoints[0].x, stationHeight(lampWaypoints[0].x, lampWaypoints[0].z), lampWaypoints[0].z);

  npcs.push({
    id: 'lamplighter-k612',
    name: 'Lamplighter K-612',
    role: 'Sector 9 Streetlamp Keeper',
    speciesLabel: 'Little Prince Homage',
    getPosition: () => lamplighterRig.group.position,
    getRoutine: (c) =>
      c.period === 'HAZY_DAY'
        ? '🌅 Clicking streetlamps OFF — "Good morning!"'
        : '🏮 Lighting Sector 9 streetlamps — "Good evening! Orders are orders!"',
    lines: [
      'Good morning! Good evening! My orders haven\'t changed, but this little city spins from night to day every two minutes — I never get a second\'s rest!',
      'At least my work has a true meaning: when I light a streetlamp, it is as if I brought one more star to life, or one more flower.',
      'Look way up above the Static Spire! Asteroid B-612 drifted into our rain clouds, with three tiny volcanoes and a vintage mail-plane circling it.',
      'Have you visited the glass-domed Rose on the 2F North Sky-Bridge? Mind her four thorns — she is very proud, and utterly unique in all the world.',
    ],
  });

  // =========================================================================
  // 8. PAINTED ASTEROID B-612 STREET MURAL + DRAWING #2 SHEEP CRATE + PAYPHONE BOOTH
  // =========================================================================
  // Mounted prominently on the South exterior facade of Analog Ghost facing the entrance promenade!
  const muralFrame = new THREE.Mesh(res.geo(new THREE.BoxGeometry(5.6, 2.9, 0.14)), pbr.steel);
  muralFrame.position.set(-10.4, 2.15, 15.65);
  const muralArt = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(5.32, 2.66)), pbr.mural);
  muralArt.position.set(-10.4, 2.15, 15.73);
  const muralBar = new THREE.Mesh(res.geo(new THREE.BoxGeometry(5.4, 0.07, 0.16)), goldGlowMat);
  muralBar.position.set(-10.4, 3.64, 15.72);
  root.add(muralFrame, muralArt, muralBar);

  // Drawing #2: Wooden Crate with Three Glowing Air Holes ("The sheep you asked for is inside!")
  const sheepBoxGroup = new THREE.Group();
  sheepBoxGroup.position.set(-6.2, 0.14, 16.0);
  const sBox = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.92, 0.62, 0.72)), pbr.wood);
  sBox.position.y = 0.31;
  sheepBoxGroup.add(sBox);
  for (const hx of [-0.22, 0.0, 0.22]) {
    const hole = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12).rotateX(Math.PI / 2)), goldGlowMat);
    hole.position.set(hx, 0.36, 0.36);
    sheepBoxGroup.add(hole);
  }
  root.add(sheepBoxGroup);
  solids.boxes.push({ minX: -6.72, maxX: -5.68, minZ: 15.58, maxZ: 16.42, minY: 0, maxY: 0.85 });

  // GTA VI Street Micro-Architecture: Glowing Cyber-Payphone Booth ("DIAL B-612 • STARLIGHT RELAY")
  const boothGroup = new THREE.Group();
  boothGroup.position.set(-6.0, 0.14, 19.6);
  const boothBase = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.15, 0.14, 1.15)), pbr.steel);
  boothBase.position.y = 0.07;
  const boothRoof = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.22, 0.18, 1.22)), pbr.steel);
  boothRoof.position.y = 2.38;
  const boothSign = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.24, 0.12, 1.24)), cyanGlowMat);
  boothSign.position.y = 2.26;
  const boothBack = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.12, 2.25, 1.1)), pbr.steel);
  boothBack.position.set(-0.52, 1.2, 0);
  const phoneUnit = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.22, 0.56, 0.34)), pbr.steel);
  phoneUnit.position.set(-0.36, 1.38, 0);
  const phoneScreen = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.04, 0.24, 0.24)), goldGlowMat);
  phoneScreen.position.set(-0.24, 1.44, 0);
  boothGroup.add(boothBase, boothRoof, boothSign, boothBack, phoneUnit, phoneScreen);
  root.add(boothGroup);
  solids.boxes.push({ minX: -6.62, maxX: -5.38, minZ: 18.98, maxZ: 20.22, minY: 0, maxY: 2.5 });

  // =========================================================================
  // 9. DRIFTING GOLDEN ROSE PETALS & WIND-BLOWN CITY SPARKS (1 InstancedMesh!)
  // =========================================================================
  const petalCount = perf.isIPhone ? 28 : 64;
  const petalGeo = res.geo(new THREE.PlaneGeometry(0.11, 0.07));
  const petalMat = res.mat(new THREE.MeshBasicMaterial({
    color: '#fb7185',
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
  petalMesh.frustumCulled = false;
  const petals = Array.from({ length: petalCount }, () => ({
    x: (rand() - 0.5) * 32,
    y: 0.5 + rand() * 14,
    z: (rand() - 0.5) * 36,
    speed: 0.65 + rand() * 0.9,
    phase: rand() * Math.PI * 2,
    spin: 1.5 + rand() * 2.5,
  }));
  root.add(petalMesh);

  let roseBloomBoost = 0;
  const dummy = new THREE.Object3D();

  return {
    npcs,
    triggerTendRose() {
      roseBloomBoost = 5.5;
      return '🌹 You watered the Rose of Asteroid B-612 under her glass bell jar — crimson & star-gold petals bloom into the rain!';
    },
    triggerFoxTame() {
      foxTameStage = advanceFoxTaming(foxTameStage);
      return { stage: foxTameStage, line: getFoxStageLine(foxTameStage) };
    },
    getFoxTameStage() {
      return foxTameStage;
    },
    getNearestVehiclePool() {
      let best: { x: number; z: number } | null = null;
      let bestAbsX = 24;
      for (const t of taxis) {
        const ax = Math.abs(t.sim.x);
        if (ax < bestAbsX) {
          bestAbsX = ax;
          best = { x: t.sim.x + t.sim.dir * 3.4, z: t.sim.z };
        }
      }
      return best;
    },
    update(dt, elapsed, cycle, trolley, crosswalkPedGreen) {
      const safeDt = Math.min(dt, 0.1);
      if (roseBloomBoost > 0) roseBloomBoost = Math.max(0, roseBloomBoost - safeDt);

      // 1. Step Street-Level Cyber-Taxis (yielding on pedestrian green or active trolley crossing!)
      const vehiclesYield = crosswalkPedGreen || (trolley.phase !== 'OFFSCREEN' && Math.abs(trolley.x) < 11.0);
      for (const tv of taxis) {
        stepCyberTaxi(tv.sim, safeDt, vehiclesYield);
        tv.group.position.x = tv.sim.x;
        tv.group.position.y = 0.04 + Math.sin(elapsed * 7.0 + tv.sim.z) * 0.012;
        const f = computeDissolveFactors(tv.sim.x);
        tv.group.visible = f.visible;
        tv.solidRoot.visible = f.solidOpacity > 0.3;
        tv.wireRoot.visible = f.wireOpacity > 0.04;
        tv.wireMat.opacity = f.wireOpacity;
        tv.beamMat.opacity = f.solidOpacity * (0.24 - cycle.daylight * 0.12);
      }

      // 2. High-Altitude Aerial Spinners gliding between Neo-Tokyo megatowers
      for (const sp of aerialSpinners) {
        const a = elapsed * sp.speed * sp.dir + sp.phase;
        const nx = Math.cos(a) * sp.radiusX;
        const nz = Math.sin(a) * sp.radiusZ;
        const ny = sp.y + Math.sin(a * 2.0) * 1.1;
        sp.group.position.set(nx, ny, nz);
        const dx = -Math.sin(a) * sp.radiusX * sp.dir;
        const dz = Math.cos(a) * sp.radiusZ * sp.dir;
        sp.group.rotation.y = Math.atan2(-dz, dx);
        sp.group.rotation.x = sp.dir * 0.12;
        sp.searchlight.rotation.z = 0.25 + Math.sin(elapsed * 1.4 + sp.phase) * 0.22;
      }

      // 3. Asteroid B-612 gentle spin + volcano smoke puffs
      b612Group.rotation.y = elapsed * 0.18;
      b612Ring.rotation.z = elapsed * 0.35;
      pScarf.rotation.y = Math.sin(elapsed * 3.8) * 0.22;
      for (const vp of volcanoPuffs) {
        const cyc = (elapsed * 0.38 + vp.phase) % 1;
        vp.mesh.position.set(
          vp.base.x + Math.sin(elapsed * 2.0 + vp.phase) * 0.14,
          vp.base.y + cyc * 1.15,
          vp.base.z + Math.cos(elapsed * 1.6 + vp.phase) * 0.14,
        );
        vp.mesh.scale.setScalar(0.55 + cyc * 1.2);
      }

      // 4. Aviator's Biplane circling Asteroid B-612 & Neo-Tokyo Towers + Spinning Propellers!
      const ba = elapsed * 0.24;
      const bx = 6.0 + Math.cos(ba) * 21.0;
      const bz = 4.0 + Math.sin(ba) * 23.0;
      const by = 28.5 + Math.sin(ba * 2.0) * 2.2;
      skyBiplane.position.set(bx, by, bz);
      const bdx = -Math.sin(ba) * 21.0;
      const bdz = Math.cos(ba) * 23.0;
      skyBiplane.rotation.set(0.18, Math.atan2(-bdz, bdx), -0.14);
      if (skyPropeller) skyPropeller.rotation.x = elapsed * 36.0;
      if (loftPropeller) loftPropeller.rotation.x = elapsed * 4.5;
      loftBiplane.rotation.y = 0.65 + Math.sin(elapsed * 0.7) * 0.12;

      // 5. Glass Rose Shrines gentle glow pulse + bloom boost when watered!
      for (const rs of roseShrines) {
        const pulse = 1.0 + Math.sin(elapsed * 2.8) * 0.08 + roseBloomBoost * 0.09;
        rs.halo.scale.setScalar(pulse);
      }

      // 6. Renard-B612 Golden Fox breathing, ear-perk & happy wagging tail!
      const wagSpeed = 2.6 + foxTameStage * 1.4;
      foxTail.rotation.y = Math.sin(elapsed * wagSpeed) * (0.28 + foxTameStage * 0.09);
      fHead.rotation.y = Math.sin(elapsed * 0.9) * 0.22;
      foxAura.scale.setScalar(0.95 + foxTameStage * 0.18 + Math.sin(elapsed * 3.0) * 0.07);
      (foxAura.material as THREE.MeshBasicMaterial).opacity = 0.28 + foxTameStage * 0.18;

      // 7. Lamplighter K-612 patrolling corner streetlamps faithfully!
      const targetWp = lampWaypoints[lampIdx];
      const lPos = lamplighterRig.group.position;
      const ldx = targetWp.x - lPos.x;
      const ldz = targetWp.z - lPos.z;
      const lDist = Math.hypot(ldx, ldz);
      if (lDist > 0.25) {
        const step = Math.min(lDist, 2.05 * safeDt);
        lPos.x += (ldx / lDist) * step;
        lPos.z += (ldz / lDist) * step;
        lPos.y = stationHeight(lPos.x, lPos.z);
        lamplighterRig.group.rotation.y = Math.atan2(ldx, ldz);
        const stride = Math.sin(elapsed * 7.0);
        lamplighterRig.leftLeg.rotation.x = stride * 0.55;
        lamplighterRig.rightLeg.rotation.x = -stride * 0.55;
        lamplighterRig.leftArm.rotation.x = -stride * 0.4;
        lamplighterRig.rightArm.rotation.x = -0.35 + stride * 0.15;
      } else {
        lamplighterRig.leftLeg.rotation.x *= 0.85;
        lamplighterRig.rightLeg.rotation.x *= 0.85;
        // Reach staff upward to click the streetlamp on/off!
        lamplighterRig.rightArm.rotation.x = -1.15 + Math.sin(elapsed * 4.0) * 0.18;
        lampPause -= safeDt;
        if (lampPause <= 0) {
          lampIdx = (lampIdx + 1) % lampWaypoints.length;
          lampPause = 3.2;
        }
      }
      lamplighterRig.umbrella.visible = cycle.rainIntensity > 0.28;
      scarfTail.rotation.y = Math.sin(elapsed * 4.5) * 0.24;

      // 8. Drifting Golden/Crimson Rose Petals in the rain breeze
      const boostScale = 1.0 + roseBloomBoost * 0.18;
      for (let i = 0; i < petalCount; i++) {
        const p = petals[i];
        p.x += (0.55 + Math.sin(elapsed * 0.8 + p.phase) * 0.4) * safeDt * p.speed;
        p.y -= (0.28 - roseBloomBoost * 0.08) * safeDt * p.speed;
        p.z += Math.cos(elapsed * 0.7 + p.phase) * 0.35 * safeDt;
        if (p.y < 0.25 || p.x > 18) {
          p.y = 12.5 + rand() * 3.0;
          p.x = -16 + rand() * 24;
          p.z = (rand() - 0.5) * 32;
        }
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(elapsed * p.spin, elapsed * p.spin * 0.7, p.phase);
        dummy.scale.setScalar(boostScale);
        dummy.updateMatrix();
        petalMesh.setMatrixAt(i, dummy.matrix);
      }
      petalMesh.instanceMatrix.needsUpdate = true;
    },
  };
}
