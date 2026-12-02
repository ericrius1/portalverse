import * as THREE from 'three/webgpu';
import {
  EL_TRAIN_Y,
  HOPPER_SECRETS,
  MID_VIADUCT_Y,
  SUB_1_Y,
  UPPER_EXPRESS_Y,
  WOVEN_THREAD_PATH,
  sampleWovenThreadPose,
} from './terrain';
import { createResourceBag, type ResourceBag } from './architecture';
import { instanceModel, type HopperKit, type HopperModelId, type ModelInstances } from './models';

const VEHICLE_MODEL: Record<VehicleClassId, HopperModelId> = {
  'checker-cab': 'checkerCab',
  'black-coupe': 'coupe',
  'milk-truck': 'milkTruck',
  'nypd-squad': 'police',
  'streamliner-limo': 'limo',
  'wooden-streetcar': 'streetcar',
};
/** Native length (X) of `train_car.glb`; cars are stretched to each line's carLength. */
const TRAIN_MODEL_LENGTH = 9.4;

export type VehicleClassId =
  | 'checker-cab'
  | 'black-coupe'
  | 'milk-truck'
  | 'nypd-squad'
  | 'streamliner-limo'
  | 'wooden-streetcar';

export interface VintageVehicleClassSpec {
  id: VehicleClassId;
  label: string;
  bodyColor: string;
  roofColor: string;
  accentColor: string;
  length: number;
  width: number;
  bodyHeight: number;
  cabinHeight: number;
  cabinLengthRatio: number;
}

export const VINTAGE_VEHICLE_CLASSES: ReadonlyArray<VintageVehicleClassSpec> = [
  {
    id: 'checker-cab',
    label: 'Yellow Checker Cab',
    bodyColor: '#e5a824',
    roofColor: '#1b1d20',
    accentColor: '#ffe07d',
    length: 4.3,
    width: 1.78,
    bodyHeight: 0.78,
    cabinHeight: 0.62,
    cabinLengthRatio: 0.56,
  },
  {
    id: 'black-coupe',
    label: 'Black 1940s Coupe',
    bodyColor: '#191d24',
    roofColor: '#252a33',
    accentColor: '#ffd994',
    length: 4.1,
    width: 1.74,
    bodyHeight: 0.72,
    cabinHeight: 0.58,
    cabinLengthRatio: 0.48,
  },
  {
    id: 'milk-truck',
    label: 'Cream Milk-Delivery Truck',
    bodyColor: '#ede3cc',
    roofColor: '#cfc1a5',
    accentColor: '#ffe7a6',
    length: 4.8,
    width: 1.92,
    bodyHeight: 1.05,
    cabinHeight: 0.95,
    cabinLengthRatio: 0.82,
  },
  {
    id: 'nypd-squad',
    label: '1940s NYPD Squad Car',
    bodyColor: '#184231',
    roofColor: '#e8e4d8',
    accentColor: '#ff3b30',
    length: 4.45,
    width: 1.82,
    bodyHeight: 0.78,
    cabinHeight: 0.64,
    cabinLengthRatio: 0.58,
  },
  {
    id: 'streamliner-limo',
    label: 'Streamliner Executive Limo',
    bodyColor: '#1b2638',
    roofColor: '#2e3c52',
    accentColor: '#f7d992',
    length: 5.7,
    width: 1.88,
    bodyHeight: 0.76,
    cabinHeight: 0.62,
    cabinLengthRatio: 0.64,
  },
  {
    id: 'wooden-streetcar',
    label: 'Green Wooden Streetcar',
    bodyColor: '#25523b',
    roofColor: '#d9ccb0',
    accentColor: '#ffd573',
    length: 8.6,
    width: 2.15,
    bodyHeight: 1.25,
    cabinHeight: 1.15,
    cabinLengthRatio: 0.94,
  },
];

export interface TrainLineSpec {
  id: string;
  label: string;
  y: number;
  z: number;
  speed: number;
  span: number;
  cars: number;
  carLength: number;
  bodyColor: string;
  windowColor: string;
  phaseOffset: number;
}

export const MULTI_LEVEL_TRAINS: ReadonlyArray<TrainLineSpec> = [
  {
    id: 'ind-subway',
    label: 'Underground IND Subway',
    y: SUB_1_Y + 0.15,
    z: -18.5,
    speed: 14.5,
    span: 150,
    cars: 5,
    carLength: 9.2,
    bodyColor: '#485258',
    windowColor: '#ffe3a3',
    phaseOffset: 0.1,
  },
  {
    id: 'elevated-el',
    label: 'Elevated Iron "El" Train',
    y: EL_TRAIN_Y + 0.15,
    z: -2.0,
    speed: -12.8,
    span: 240,
    cars: 5,
    carLength: 9.6,
    bodyColor: '#693424',
    windowColor: '#ffd882',
    phaseOffset: 0.38,
  },
  {
    id: 'mid-sky-viaduct',
    label: 'Mid-Sky Steel Viaduct Train',
    y: MID_VIADUCT_Y + 0.15,
    z: -28.0,
    speed: 22.0,
    span: 260,
    cars: 6,
    carLength: 10.2,
    bodyColor: '#5d6b75',
    windowColor: '#b0f0da',
    phaseOffset: 0.62,
  },
  {
    id: 'upper-art-deco',
    label: 'Upper Art Deco Express',
    y: UPPER_EXPRESS_Y + 0.15,
    z: 26.0,
    speed: -26.5,
    span: 260,
    cars: 6,
    carLength: 10.8,
    bodyColor: '#c9a65e',
    windowColor: '#fff0c2',
    phaseOffset: 0.85,
  },
];

interface VehicleInstance {
  spec: VintageVehicleClassSpec;
  y: number;
  z: number;
  speed: number;
  span: number;
  phase: number;
}

export interface HopperTransitHandles {
  root: THREE.Group;
  bag: ResourceBag;
  drawCallCount: number;
  update: (elapsed: number, foundSecretIds: ReadonlyArray<string>) => void;
}

/**
 * Builds all GPU-instanced moving 1940s transit & promenade markers in just 8 total draw calls:
 * - 4 Multi-Level Instanced Trains (2 InstancedMeshes: carriage hulls + warm glowing window strips)
 * - 6 Vintage 1940s Vehicle Classes (3 InstancedMeshes: hulls + cabins + glowing lights/domes)
 * - Coherent "Woven Thread" Brass-and-Sunlight Promenade (1 InstancedMesh brass medallions + 1 InstancedMesh chapter sconces)
 * - 18 Hidden Hopper Secrets (1 InstancedMesh floating golden halos)
 */
export function buildHopperTransitAndThread(kit?: HopperKit): HopperTransitHandles {
  const bag = createResourceBag();
  const root = new THREE.Group();
  root.name = 'hopper-transit-and-thread-root';

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // 1. MULTI-LEVEL 1940s TRAINS (2 InstancedMeshes total across all 4 vertical lines!)
  const totalTrainCars = MULTI_LEVEL_TRAINS.reduce((acc, line) => acc + line.cars, 0);
  const carGeo = bag.trackGeo(new THREE.BoxGeometry(1, 2.75, 2.55));
  const winGeo = bag.trackGeo(new THREE.BoxGeometry(1, 0.92, 2.66));

  const trainBodyMat = bag.trackMat(
    new THREE.MeshStandardNodeMaterial({ color: '#ffffff', roughness: 0.48, metalness: 0.35 }),
  );
  const trainWinMat = bag.trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: '#fff2cc',
      emissive: '#ffcf72',
      emissiveIntensity: 1.6,
      roughness: 0.2,
    }),
  );

  const trainBodies = new THREE.InstancedMesh(carGeo, trainBodyMat, totalTrainCars);
  const trainWindows = new THREE.InstancedMesh(winGeo, trainWinMat, totalTrainCars);
  trainBodies.name = 'hopper-multilevel-train-bodies';
  trainWindows.name = 'hopper-multilevel-train-windows';

  let tcInit = 0;
  for (const line of MULTI_LEVEL_TRAINS) {
    tmpColor.set(line.bodyColor);
    const winCol = new THREE.Color(line.windowColor);
    for (let c = 0; c < line.cars; c++) {
      trainBodies.setColorAt(tcInit, tmpColor);
      trainWindows.setColorAt(tcInit, winCol);
      tcInit++;
    }
  }
  if (trainBodies.instanceColor) trainBodies.instanceColor.needsUpdate = true;
  if (trainWindows.instanceColor) trainWindows.instanceColor.needsUpdate = true;
  // Blender train cars replace the box hulls when the model kit is loaded.
  const trainModels: ModelInstances | null = kit
    ? instanceModel(kit.models.trainCar, totalTrainCars, 'hopper-train-cars', { dynamic: true })
    : null;
  if (trainModels) root.add(trainModels.group);
  else root.add(trainBodies, trainWindows);

  // 2. SIX VINTAGE 1940s VEHICLE CLASSES (3 InstancedMeshes total across street & elevated boulevard lanes!)
  const vehicles: VehicleInstance[] = [];
  const laneSpecs: ReadonlyArray<{ z: number; y: number; dir: 1 | -1; speed: number; span: number; classes: VehicleClassId[] }> = [
    // Streetcar tracks on 14th St (Z = -3.4 m)
    { z: -3.4, y: 0.0, dir: 1, speed: 6.2, span: 150, classes: ['wooden-streetcar', 'wooden-streetcar'] },
    // Westbound 14th St lane (Z = +0.5 m)
    { z: 0.5, y: 0.0, dir: -1, speed: 9.8, span: 165, classes: ['checker-cab', 'black-coupe', 'milk-truck', 'nypd-squad', 'streamliner-limo'] },
    // Eastbound 14th St lane (Z = +3.5 m)
    { z: 3.5, y: 0.0, dir: 1, speed: 10.6, span: 165, classes: ['checker-cab', 'streamliner-limo', 'black-coupe', 'checker-cab', 'nypd-squad', 'milk-truck'] },
    // Outer Northern & Southern cross-streets (Z = -42 m & +42 m) for rich urban depth
    { z: -42.0, y: 0.0, dir: -1, speed: 12.2, span: 190, classes: ['checker-cab', 'black-coupe', 'milk-truck', 'streamliner-limo'] },
    { z: 42.0, y: 0.0, dir: 1, speed: 11.4, span: 190, classes: ['nypd-squad', 'checker-cab', 'black-coupe', 'wooden-streetcar'] },
  ];

  const classById = new Map(VINTAGE_VEHICLE_CLASSES.map((c) => [c.id, c]));
  for (const lane of laneSpecs) {
    lane.classes.forEach((cid, idx) => {
      const spec = classById.get(cid);
      if (!spec) return;
      vehicles.push({
        spec,
        y: lane.y,
        z: lane.z,
        speed: lane.speed * lane.dir,
        span: lane.span,
        phase: (idx + 0.15) / lane.classes.length,
      });
    });
  }

  const unitBox = bag.trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const vehBodyMat = bag.trackMat(
    new THREE.MeshStandardNodeMaterial({ color: '#ffffff', roughness: 0.36, metalness: 0.32 }),
  );
  const vehCabinMat = bag.trackMat(
    new THREE.MeshStandardNodeMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0.2 }),
  );
  const vehGlowMat = bag.trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: '#fff2cc',
      emissive: '#ffd573',
      emissiveIntensity: 1.85,
      roughness: 0.18,
    }),
  );

  const vehBodies = new THREE.InstancedMesh(unitBox, vehBodyMat, vehicles.length);
  const vehCabins = new THREE.InstancedMesh(unitBox, vehCabinMat, vehicles.length);
  const vehAccents = new THREE.InstancedMesh(unitBox, vehGlowMat, vehicles.length);
  vehBodies.name = 'hopper-1940s-vehicle-bodies';
  vehCabins.name = 'hopper-1940s-vehicle-cabins';
  vehAccents.name = 'hopper-1940s-vehicle-lights';

  vehicles.forEach((v, i) => {
    vehBodies.setColorAt(i, tmpColor.set(v.spec.bodyColor));
    vehCabins.setColorAt(i, tmpColor.set(v.spec.roofColor));
    vehAccents.setColorAt(i, tmpColor.set(v.spec.accentColor));
  });
  if (vehBodies.instanceColor) vehBodies.instanceColor.needsUpdate = true;
  if (vehCabins.instanceColor) vehCabins.instanceColor.needsUpdate = true;
  if (vehAccents.instanceColor) vehAccents.instanceColor.needsUpdate = true;
  // Blender 1940s vehicles: one instanced set per class; `vehicleSlot[i]` maps vehicle i to its slot in its class set.
  const vehicleModels = new Map<VehicleClassId, ModelInstances>();
  const vehicleSlot: number[] = [];
  if (kit) {
    const perClass = new Map<VehicleClassId, number>();
    for (const v of vehicles) {
      const n = perClass.get(v.spec.id) ?? 0;
      vehicleSlot.push(n);
      perClass.set(v.spec.id, n + 1);
    }
    for (const [cid, n] of perClass) {
      const inst = instanceModel(kit.models[VEHICLE_MODEL[cid]], n, `hopper-vehicles-${cid}`, { dynamic: true });
      vehicleModels.set(cid, inst);
      root.add(inst.group);
    }
  } else {
    root.add(vehBodies, vehCabins, vehAccents);
  }

  // 3. COHERENT "WOVEN THREAD" BRASS-AND-SUNLIGHT PROMENADE (1 InstancedMesh brass medallions + 1 InstancedMesh sconces!)
  const MEDALLION_COUNT = 128;
  const medallionGeo = bag.trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 12));
  const medallionMat = bag.trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: '#e5ba5c',
      emissive: '#c88f2e',
      emissiveIntensity: 0.85,
      roughness: 0.26,
      metalness: 0.82,
    }),
  );
  const medallionsMesh = new THREE.InstancedMesh(medallionGeo, medallionMat, MEDALLION_COUNT);
  medallionsMesh.name = 'hopper-woven-thread-medallions';

  for (let i = 0; i < MEDALLION_COUNT; i++) {
    const pose = sampleWovenThreadPose(i / MEDALLION_COUNT);
    // Drop gently from camera eye-line (~2 m above surface) down onto the inlaid brass floor path
    dummy.position.set(pose.position[0], pose.position[1] - 1.95, pose.position[2]);
    dummy.rotation.set(0, (i * Math.PI) / 8, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    medallionsMesh.setMatrixAt(i, dummy.matrix);
  }
  medallionsMesh.instanceMatrix.needsUpdate = true;
  root.add(medallionsMesh);

  // Chapter Sconces marking each of the 16 Anthology Pages along WOVEN_THREAD_PATH
  const sconceGeo = bag.trackGeo(new THREE.OctahedronGeometry(0.24, 0));
  const sconceMat = bag.trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: '#fff1c4',
      emissive: '#ffbf4c',
      emissiveIntensity: 1.65,
      roughness: 0.15,
    }),
  );
  const sconcesMesh = new THREE.InstancedMesh(sconceGeo, sconceMat, WOVEN_THREAD_PATH.length);
  sconcesMesh.name = 'hopper-woven-thread-sconces';
  WOVEN_THREAD_PATH.forEach((wp, i) => {
    dummy.position.set(wp.pos[0], wp.pos[1] - 0.85, wp.pos[2]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1.35, 1);
    dummy.updateMatrix();
    sconcesMesh.setMatrixAt(i, dummy.matrix);
  });
  sconcesMesh.instanceMatrix.needsUpdate = true;
  root.add(sconcesMesh);

  // 4. 18 HIDDEN HOPPER SECRETS (1 InstancedMesh of subtle golden halos!)
  const haloGeo = bag.trackGeo(new THREE.TorusGeometry(0.42, 0.055, 8, 18));
  const haloMat = bag.trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: '#ffe8a3',
      emissive: '#f5b842',
      emissiveIntensity: 1.7,
      roughness: 0.2,
      metalness: 0.65,
    }),
  );
  const secretHalosMesh = new THREE.InstancedMesh(haloGeo, haloMat, HOPPER_SECRETS.length);
  secretHalosMesh.name = 'hopper-secret-golden-halos';
  root.add(secretHalosMesh);

  const update = (elapsed: number, foundSecretIds: ReadonlyArray<string>) => {
    // Update Multi-Level Trains
    let carIdx = 0;
    for (const line of MULTI_LEVEL_TRAINS) {
      const wrapped = (((elapsed * line.speed) / line.span + line.phaseOffset) % 1 + 1) % 1;
      const headX = (wrapped - 0.5) * line.span;
      const spacing = line.carLength + 0.7;
      const trailSign = line.speed >= 0 ? -1 : 1;

      for (let c = 0; c < line.cars; c++) {
        const cx = headX + trailSign * c * spacing;
        dummy.position.set(cx, line.y + 1.4, line.z);
        if (trainModels) {
          dummy.position.set(cx, line.y, line.z);
          dummy.rotation.set(0, line.speed >= 0 ? 0 : Math.PI, 0);
          dummy.scale.set(line.carLength / TRAIN_MODEL_LENGTH, 1, 1);
          dummy.updateMatrix();
          trainModels.setMatrixAt(carIdx, dummy.matrix);
          carIdx++;
          continue;
        }
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(line.carLength, 1, 1);
        dummy.updateMatrix();
        trainBodies.setMatrixAt(carIdx, dummy.matrix);

        dummy.position.set(cx, line.y + 1.72, line.z);
        dummy.scale.set(line.carLength * 0.9, 1, 1);
        dummy.updateMatrix();
        trainWindows.setMatrixAt(carIdx, dummy.matrix);
        carIdx++;
      }
    }
    if (trainModels) trainModels.commit();
    else {
      trainBodies.instanceMatrix.needsUpdate = true;
      trainWindows.instanceMatrix.needsUpdate = true;
    }

    // Update 6 Vintage 1940s Vehicle Classes
    vehicles.forEach((v, i) => {
      const wrapped = (((elapsed * v.speed) / v.span + v.phase) % 1 + 1) % 1;
      const vx = (wrapped - 0.5) * v.span;
      const dirSign = v.speed >= 0 ? 1 : -1;

      const model = vehicleModels.get(v.spec.id);
      if (model) {
        dummy.position.set(vx, v.y, v.z);
        dummy.rotation.set(0, dirSign > 0 ? 0 : Math.PI, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        model.setMatrixAt(vehicleSlot[i], dummy.matrix);
        return;
      }

      // Hull
      dummy.position.set(vx, v.y + 0.28 + v.spec.bodyHeight * 0.5, v.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(v.spec.length, v.spec.bodyHeight, v.spec.width);
      dummy.updateMatrix();
      vehBodies.setMatrixAt(i, dummy.matrix);

      // Cabin / Upper Greenhouse
      dummy.position.set(
        vx - dirSign * v.spec.length * 0.06,
        v.y + 0.28 + v.spec.bodyHeight + v.spec.cabinHeight * 0.5,
        v.z,
      );
      dummy.scale.set(v.spec.length * v.spec.cabinLengthRatio, v.spec.cabinHeight, v.spec.width * 0.88);
      dummy.updateMatrix();
      vehCabins.setMatrixAt(i, dummy.matrix);

      // Glowing headlight bar / NYPD red dome / Streetcar warm window band
      if (v.spec.id === 'nypd-squad') {
        dummy.position.set(vx, v.y + 0.34 + v.spec.bodyHeight + v.spec.cabinHeight, v.z);
        dummy.scale.set(0.32, 0.24, 0.32);
      } else if (v.spec.id === 'wooden-streetcar') {
        dummy.position.set(vx, v.y + 0.28 + v.spec.bodyHeight + v.spec.cabinHeight * 0.42, v.z);
        dummy.scale.set(v.spec.length * 0.86, v.spec.cabinHeight * 0.52, v.spec.width * 0.94);
      } else {
        dummy.position.set(vx + dirSign * (v.spec.length * 0.5 + 0.04), v.y + 0.56, v.z);
        dummy.scale.set(0.14, 0.24, v.spec.width * 0.72);
      }
      dummy.updateMatrix();
      vehAccents.setMatrixAt(i, dummy.matrix);
    });
    if (vehicleModels.size > 0) {
      for (const m of vehicleModels.values()) m.commit();
    } else {
      vehBodies.instanceMatrix.needsUpdate = true;
      vehCabins.instanceMatrix.needsUpdate = true;
      vehAccents.instanceMatrix.needsUpdate = true;
    }

    // Gentle hover & rotation on 18 Golden Hopper Secret Halos (found secrets settle softly into subtle floor rings)
    HOPPER_SECRETS.forEach((sec, i) => {
      const found = foundSecretIds.includes(sec.id);
      const bob = found ? 0 : Math.sin(elapsed * 2.1 + i * 0.9) * 0.18;
      dummy.position.set(sec.x, sec.y + bob, sec.z);
      dummy.rotation.set(found ? Math.PI / 2 : 0.32, elapsed * (found ? 0.2 : 1.1) + i, 0);
      const s = found ? 0.38 : 1.0 + Math.sin(elapsed * 2.6 + i) * 0.08;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      secretHalosMesh.setMatrixAt(i, dummy.matrix);
    });
    secretHalosMesh.instanceMatrix.needsUpdate = true;
  };

  // Initial pose frame so even static preview snapshots look alive immediately!
  update(0, []);

  return {
    root,
    bag,
    drawCallCount: kit
      ? 3 +
        (trainModels?.meshes.length ?? 0) +
        [...vehicleModels.values()].reduce((n, m) => n + m.meshes.length, 0)
      : 8,
    update,
  };
}
