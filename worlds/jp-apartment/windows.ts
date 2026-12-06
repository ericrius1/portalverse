import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  dot,
  float,
  max,
  mix,
  normalView,
  normalWorld,
  normalize,
  positionViewDirection,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  uv,
  vec3,
} from 'three/tsl';
import { seededRandom } from '@portalverse/core/rooms/kit';
import type { WorldContext } from '@portalverse/core/types';
import { CEILING, HALF_WIDTH, ROOM_END_Z, type Solid } from './navigation';
import type { Studio } from './studio';
import type { ToyKind, ToyWorld } from './ballPhysics';
import {
  GLASS_HALF_THICKNESS,
  bakeShardMeshesGeometry,
  buildGlassChipGeometry,
  buildMergedShardsGeometry,
  buildShardPrismGeometry,
  fractureSeed,
  generateWindowFracture,
  type FractureShard,
} from './windowFracture';

export type WindowPane = { id: string; side: number; bottom: number; top: number; z0: number; z1: number; broken: boolean; box: Solid };
export type WindowEscape = Pick<WindowPane, 'id' | 'side' | 'bottom' | 'top' | 'z0' | 'z1'> & { crossZ: number };
export type WindowStudio = Pick<Studio, 'root' | 'material' | 'geometry'>;

const runs = [[[-5.98, -2.14], [0.87, 5.92]], [[-2.9, -2.16], [2.53, 5.78]]];
const TRANSOM_BOTTOM = 2.3125;
const TRANSOM_TOP = 2.3475;
const CHIP_COUNT = 54;
const CHIP_BURST_SLOTS = 3;
const CHIP_LIFETIME = 2.35;
const MAX_SHARD_AGE = 3.1;
const FLOOR_REST_Y = 0.015;
const COUNTER_REST_Y = 0.938;

/** Glass and fitted wall sections for toys. The player's safety boundary stays solid. */
export class ApartmentWindows implements ToyWorld {
  readonly boxes: Solid[] = [];
  readonly panes: WindowPane[] = [];
  onBreak?: (pane: WindowPane, velocity: THREE.Vector3, contactPoint: THREE.Vector3) => void;
  onReset?: () => void;

  constructor() {
    const wall = (side: number, y0: number, y1: number, z0: number, z1: number) => {
      this.boxes.push({ x0: side * HALF_WIDTH - 0.09, x1: side * HALF_WIDTH + 0.09, y0, y1, z0, z1 });
    };
    for (const [i, side] of [-1, 1].entries()) {
      let previous = -ROOM_END_Z;
      for (const [start, end] of runs[i]) {
        if (start > previous) wall(side, 0, CEILING, previous, start);
        const sink = side > 0 && end < 0, bottom = sink ? 1.26 : 0.71, top = sink ? 2.35 : 2.7;
        wall(side, 0, bottom, start, end); wall(side, top, CEILING, start, end);
        const bays = Math.ceil((end - start) / 1.45), pitch = (end - start) / bays;
        for (let bay = 0; bay <= bays; bay++) wall(side, bottom, top, start + bay * pitch - 0.023, start + bay * pitch + 0.023);
        if (!sink) wall(side, 2.312, 2.348, start, end);
        for (let bay = 0; bay < bays; bay++) {
          const z0 = start + bay * pitch + 0.028, z1 = start + (bay + 1) * pitch - 0.028;
          const bayId = `window-${side}-${start}-${bay}`;
          // Each lite has its own collider and break state. The steel transom
          // remains solid, and a broken lower pane cannot open intact glass above.
          const lites: [string, number, number][] = sink
            ? [[bayId, bottom, top]]
            : [[bayId, bottom, TRANSOM_BOTTOM], [`${bayId}-transom`, TRANSOM_TOP, top]];
          for (const [id, liteBottom, liteTop] of lites) {
            const box: Solid = { x0: side * HALF_WIDTH - 0.016, x1: side * HALF_WIDTH + 0.016, y0: liteBottom, y1: liteTop, z0, z1, windowId: id };
            this.boxes.push(box); this.panes.push({ id, side, bottom: liteBottom, top: liteTop, z0, z1, broken: false, box });
          }
        }
        previous = end;
      }
      wall(side, 0, CEILING, previous, ROOM_END_Z);
    }
  }

  reset() {
    for (const pane of this.panes) { pane.broken = false; pane.box.enabled = true; }
    this.onReset?.();
  }

  impact(box: Solid, kind: ToyKind, velocity: THREE.Vector3, contactPoint?: THREE.Vector3) {
    const pane = this.panes.find(p => p.id === box.windowId);
    if (!pane || pane.broken || kind !== 'bone' || velocity.length() < 1) return false;
    pane.broken = true;
    pane.box.enabled = false;
    const hit = contactPoint
      ? new THREE.Vector3(contactPoint.x, contactPoint.y, contactPoint.z)
      : new THREE.Vector3(pane.side * HALF_WIDTH, (pane.bottom + pane.top) / 2, (pane.z0 + pane.z1) / 2);
    this.onBreak?.(pane, velocity.clone(), hit);
    return true;
  }

  crossedWindow(from: THREE.Vector3, to: THREE.Vector3, radius: number): WindowEscape | undefined {
    for (const pane of this.panes) {
      if (!pane.broken || pane.side * from.x > HALF_WIDTH || pane.side * to.x <= HALF_WIDTH) continue;
      const t = (pane.side * HALF_WIDTH - from.x) / (to.x - from.x);
      const y = THREE.MathUtils.lerp(from.y, to.y, t), z = THREE.MathUtils.lerp(from.z, to.z, t);
      if (y > pane.bottom + radius && y < pane.top - radius && z > pane.z0 + radius && z < pane.z1 - radius) {
        return { ...pane, crossZ: z };
      }
    }
  }
}

interface PaneMeshes {
  glass: THREE.Mesh;
  isSink: boolean;
}

interface DynamicShard {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  basePos: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  radialU: number;
  radialV: number;
  releaseDelay: number;
  preTiltAngle: number;
  released: boolean;
  settled: boolean;
  settleTimer: number;
  age: number;
  radius: number;
}

interface ChipParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  spin: THREE.Vector3;
  scale: number;
  maxAge: number;
  age: number;
  alive: boolean;
}

interface ShatterBurst {
  pane: WindowPane;
  isSink: boolean;
  outwardSign: number;
  sillTop: number;
  sillMinX: number;
  sillMaxX: number;
  shards: DynamicShard[];
  settledMeshes: THREE.Mesh[];
  settledGeometries: THREE.BufferGeometry[];
  chipsMesh: THREE.InstancedMesh | null;
  chips: ChipParticle[];
  chipsAge: number;
  bakedDebris: boolean;
}

function createShardGlassMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    color: '#9ec4cb',
    transparent: true,
    roughness: 0.06,
    metalness: 0.08,
    side: THREE.FrontSide,
    depthWrite: false,
    envMapIntensity: 1.55,
  });

  const edgeTag = uv().x;
  const capEdgeDist = uv().y;
  const brokenWall = smoothstep(0.45, 0.85, edgeTag);
  const frameWall = smoothstep(0.05, 0.25, edgeTag).mul(float(1).sub(brokenWall));
  const onCap = float(1).sub(smoothstep(0.08, 0.35, edgeTag));
  // Thin 4.4mm conchoidal fracture bevel highlight, modulated by micro-facet sparkle so edges never look chalk-outlined.
  const conchoidalRaw = onCap.mul(smoothstep(0.0044, 0.0, capEdgeDist));

  const ndotv = clamp(abs(dot(normalView, positionViewDirection)), 0, 1);
  const fresnel = pow(float(1).sub(ndotv), 3.1);

  const viewWorld = normalize(cameraPosition.sub(positionWorld));
  const nWorld = normalize(normalWorld);
  const skyDir = normalize(vec3(-0.72, 0.54, 0.36));
  const lampDir = normalize(vec3(0.42, 0.68, 0.26));
  const halfSky = normalize(viewWorld.add(skyDir));
  const halfLamp = normalize(viewWorld.add(lampDir));

  const glintSky = pow(max(abs(dot(nWorld, halfSky)), 0), 76);
  const glintLamp = pow(max(abs(dot(nWorld, halfLamp)), 0), 46);
  const flatSpecAtten = float(1).sub(abs(nWorld.y).mul(0.76));
  const edgeSheen = pow(max(abs(dot(nWorld, halfSky)), 0), 14)
    .mul(0.6)
    .add(pow(max(abs(dot(nWorld, halfLamp)), 0), 12).mul(0.4));

  // Subtle spatial micro-chip sparkle along broken glass edges so light catches uneven conchoidal facets.
  const facetSparkle = sin(positionWorld.y.mul(29).add(positionWorld.z.mul(37)).add(positionWorld.x.mul(19)))
    .mul(0.5)
    .add(0.5);
  const edgeGlintMod = float(0.28).add(edgeSheen.mul(0.85)).mul(float(0.62).add(facetSparkle.mul(0.65)));
  const conchoidalRim = conchoidalRaw.mul(float(0.45).add(facetSparkle.mul(0.55)));

  // Reflect the Makiki dusk environment gradient (cool dark valley below, warm peach-gold horizon, dusk blue-lavender above).
  // Attenuate broad upward-facing sky bounce on flat floor-resting shards so settled glass stays transparent instead of opaque white.
  const refl = reflect(viewWorld.negate(), nWorld);
  const horizonBand = smoothstep(-0.1, 0.22, refl.y).mul(float(1).sub(smoothstep(0.22, 0.65, refl.y)));
  const upperSky = smoothstep(0.18, 0.72, refl.y);
  const flatAtten = float(1).sub(abs(nWorld.y).mul(0.62));
  const duskReflection = mix(
    vec3(0.24, 0.36, 0.40),
    vec3(0.66, 0.74, 0.84),
    upperSky,
  ).add(vec3(0.94, 0.74, 0.58).mul(horizonBand).mul(0.4)).mul(flatAtten);

  const baseGlass = vec3(0.46, 0.64, 0.68);
  const edgeSeaGlass = vec3(0.68, 0.90, 0.88);
  const frameTint = vec3(0.22, 0.28, 0.29);
  material.colorNode = mix(
    mix(baseGlass, edgeSeaGlass, clamp(brokenWall.add(conchoidalRim.mul(0.65)), 0, 1)),
    frameTint,
    frameWall,
  );

  const faceOpacity = float(0.068)
    .add(fresnel.mul(0.28).mul(flatAtten))
    .add(glintSky.mul(0.46).mul(flatSpecAtten))
    .add(glintLamp.mul(0.24).mul(flatSpecAtten))
    .add(conchoidalRim.mul(0.26).mul(float(0.55).add(edgeSheen.mul(0.65))));
  const wallOpacity = float(0.56).add(fresnel.mul(0.26)).add(edgeSheen.mul(0.14));
  material.opacityNode = clamp(
    mix(mix(faceOpacity, wallOpacity, brokenWall), float(0.32), frameWall),
    0.065,
    0.88,
  );

  const faceReflect = duskReflection.mul(float(0.055).add(fresnel.mul(0.36)));
  const specularGlint = vec3(0.98, 0.96, 0.94)
    .mul(glintSky)
    .mul(1.15)
    .add(vec3(1.0, 0.87, 0.68).mul(glintLamp).mul(0.68))
    .mul(flatSpecAtten);
  const brokenEdgeGlint = vec3(0.64, 0.90, 0.86)
    .mul(brokenWall.mul(0.36).add(conchoidalRim.mul(0.24)))
    .mul(edgeGlintMod);
  material.emissiveNode = faceReflect.add(specularGlint).add(brokenEdgeGlint);

  return material;
}

export function mountWindows(ctx: Pick<WorldContext, 'onUpdate' | 'onDispose' | 'precompile'>, s: WindowStudio) {
  const windows = new ApartmentWindows();
  const intactGlass = s.material(
    new THREE.MeshStandardMaterial({
      color: '#b8d8df',
      transparent: true,
      opacity: 0.085,
      roughness: 0.1,
      metalness: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
      envMapIntensity: 1.8,
    }),
  );
  const shardMaterial = s.material(createShardGlassMaterial());
  const chipGeometry = s.geometry(buildGlassChipGeometry());
  // Keep representative draw layouts alive so their compiled pipelines remain
  // cached for all future bursts. Nothing here is drawn or simulated in gameplay.
  const warmup = new THREE.Group();
  warmup.name = 'Glass effect precompile'; warmup.visible = false;
  warmup.userData.apartmentDynamic = true;
  const warmShard = new THREE.Mesh(chipGeometry, shardMaterial);
  // Reuse the actual instanced meshes, not just their material: Three rebuilds
  // the instance shader for each new InstancedMesh even after material warm-up.
  const chipPool: THREE.InstancedMesh[] = Array.from({ length: CHIP_BURST_SLOTS }, () => {
    const mesh = new THREE.InstancedMesh(chipGeometry, shardMaterial, CHIP_COUNT);
    mesh.frustumCulled = false;
    return mesh;
  });
  warmup.add(warmShard, ...chipPool);
  ctx.precompile?.(warmup);
  ctx.onDispose(() => {
    warmShard.dispatchEvent({ type: 'dispose' });
    for (const mesh of chipPool) { mesh.removeFromParent(); mesh.dispose(); }
    warmup.removeFromParent();
  });

  const paneMeshes = new Map<string, PaneMeshes>();
  const activeBursts: ShatterBurst[] = [];
  const dynamicGeometries = new Set<THREE.BufferGeometry>();
  const dynamicObjects = new Set<THREE.Object3D>();
  const dynamicInstanced = new Set<THREE.InstancedMesh>();

  // Preallocated scratch objects so per-frame updates perform zero allocations.
  const _axis = new THREE.Vector3();
  const _dq = new THREE.Quaternion();
  const _normal = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _alignQ = new THREE.Quaternion();
  const _mat = new THREE.Matrix4();
  const _scaleVec = new THREE.Vector3();
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  const trackObject = (obj: THREE.Object3D, geo?: THREE.BufferGeometry) => {
    s.root.add(obj);
    dynamicObjects.add(obj);
    if (geo) dynamicGeometries.add(geo);
    if (obj instanceof THREE.InstancedMesh) dynamicInstanced.add(obj);
  };

  const releaseObject = (obj: THREE.Object3D, geo?: THREE.BufferGeometry) => {
    s.root.remove(obj);
    dynamicObjects.delete(obj);
    if (obj instanceof THREE.InstancedMesh) {
      obj.dispose();
      dynamicInstanced.delete(obj);
    } else obj.dispatchEvent({ type: 'dispose' });
    if (geo) {
      geo.dispose();
      dynamicGeometries.delete(geo);
    }
  };

  const acquireChips = () => {
    let mesh = chipPool.find(candidate => candidate.parent === warmup);
    if (!mesh) {
      // Bound simultaneous micro-chip effects. Recycle the oldest tiny burst;
      // its larger physical shards and frame remnants keep their full lifetime.
      const oldest = activeBursts.find(burst => burst.chipsMesh)!;
      mesh = oldest.chipsMesh!;
      oldest.chipsMesh = null;
      oldest.chips.length = 0;
    }
    s.root.add(mesh);
    return mesh;
  };

  for (const pane of windows.panes) {
    const width = pane.z1 - pane.z0;
    const centerZ = (pane.z0 + pane.z1) / 2;
    const x = pane.side * HALF_WIDTH;
    const isSink = pane.side > 0 && pane.z1 < 0;
    const glass = new THREE.Mesh(s.geometry(new THREE.PlaneGeometry(width, pane.top - pane.bottom)), intactGlass);
    glass.name = pane.id;
    glass.position.set(x, (pane.bottom + pane.top) / 2, centerZ);
    glass.rotation.y = Math.PI / 2;
    s.root.add(glass);
    paneMeshes.set(pane.id, { glass, isSink });
  }

  const spawnLiteShatter = (
    pane: WindowPane,
    liteBottom: number,
    liteTop: number,
    velocity: THREE.Vector3,
    contactPoint: THREE.Vector3,
    isSink: boolean,
    extraDelay: number,
    withChips: boolean,
  ) => {
    const width = pane.z1 - pane.z0;
    const height = liteTop - liteBottom;
    if (width <= 0.05 || height <= 0.05) return;

    const centerZ = (pane.z0 + pane.z1) / 2;
    const centerY = (liteBottom + liteTop) / 2;
    const paneX = pane.side * HALF_WIDTH;
    const impactU = contactPoint.z - centerZ;
    const impactV = contactPoint.y - centerY;
    const seed = fractureSeed(`${pane.id}:${liteBottom.toFixed(2)}`, impactU, impactV);
    const rng = seededRandom(seed ^ 0x9e3779b9);

    const pattern = generateWindowFracture({ width, height, impactU, impactV, seed });
    const outwardSign = Math.abs(velocity.x) > 0.15 ? Math.sign(velocity.x) : pane.side;
    const speed = Math.min(14, Math.max(2.5, velocity.length()));

    // 1. Static jagged frame remnants merged into one draw call per shattered lite.
    const remnants = pattern.shards.filter(sh => sh.isRemnant);
    if (remnants.length > 0) {
      const remGeo = buildMergedShardsGeometry(remnants);
      const remMesh = new THREE.Mesh(remGeo, shardMaterial);
      remMesh.name = `Window glass remnants (${pane.id})`;
      remMesh.position.set(paneX, centerY, centerZ);
      trackObject(remMesh, remGeo);
    }

    // 2. Dynamic 3D shards with staged punch-through + gravity bond-cascade choreography.
    const sillBase = isSink ? 1.19 : 0.64;
    const sillTop = sillBase + 0.055;
    const sillCenterX = paneX - pane.side * 0.073;
    const sillMinX = sillCenterX - 0.185;
    const sillMaxX = sillCenterX + 0.185;

    const dynamicShards: DynamicShard[] = [];
    for (const shard of pattern.shards) {
      if (shard.isRemnant) continue;
      const geo = buildShardPrismGeometry(shard);
      const mesh = new THREE.Mesh(geo, shardMaterial);
      mesh.name = 'Window glass shard';

      const basePos = new THREE.Vector3(paneX, centerY + shard.centroid[1], centerZ + shard.centroid[0]);
      // Tiny immediate radial crack separation so broken fracture edges flash right at impact.
      const microGap = 0.0014;
      mesh.position.set(
        basePos.x + outwardSign * 0.0015,
        basePos.y + shard.radialDir[1] * microGap,
        basePos.z + shard.radialDir[0] * microGap,
      );
      trackObject(mesh, geo);

      const { vel, spin } = computeShardImpulse(shard, velocity, outwardSign, speed, rng);
      const delay = shard.releaseDelay + extraDelay;
      dynamicShards.push({
        mesh,
        geometry: geo,
        basePos,
        velocity: vel,
        spin,
        radialU: shard.radialDir[0],
        radialV: shard.radialDir[1],
        releaseDelay: delay,
        preTiltAngle: 0.045 + rng() * 0.085,
        released: delay <= 1e-4,
        settled: false,
        settleTimer: 0,
        age: 0,
        radius: shard.radius,
      });
    }

    // 3. Sparkling micro-chip burst (single InstancedMesh draw call).
    let chipsMesh: THREE.InstancedMesh | null = null;
    const chips: ChipParticle[] = [];
    if (withChips) {
      chipsMesh = acquireChips();
      chipsMesh.name = `Window glass chips (${pane.id})`;

      const hitY = Math.max(liteBottom + 0.06, Math.min(liteTop - 0.06, centerY + pattern.impact[1]));
      const hitZ = Math.max(pane.z0 + 0.06, Math.min(pane.z1 - 0.06, centerZ + pattern.impact[0]));

      for (let i = 0; i < CHIP_COUNT; i++) {
        const angle = rng() * Math.PI * 2;
        const spread = Math.pow(rng(), 0.7) * 0.16;
        const pos = new THREE.Vector3(
          paneX + outwardSign * (0.004 + rng() * 0.018),
          hitY + Math.sin(angle) * spread,
          hitZ + Math.cos(angle) * spread,
        );
        const inward = rng() < 0.22;
        const vx = inward
          ? -outwardSign * (0.35 + rng() * 1.15)
          : velocity.x * (0.38 + rng() * 0.62) + outwardSign * (0.6 + rng() * 2.2);
        const vy = velocity.y * (inward ? 0.12 : 0.35) + Math.sin(angle) * (0.8 + rng() * 2.2) + (inward ? 0.3 : 0.7);
        const vz = velocity.z * (inward ? 0.15 : 0.38) + Math.cos(angle) * (0.8 + rng() * 2.2);

        const quat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2),
        );
        const spin = new THREE.Vector3(
          (rng() * 2 - 1) * 24,
          (rng() * 2 - 1) * 24,
          (rng() * 2 - 1) * 24,
        );
        const scale = 0.55 + rng() * 1.15;
        const maxAge = 1.45 + rng() * (CHIP_LIFETIME - 1.45);
        chips.push({ pos, vel: new THREE.Vector3(vx, vy, vz), quat, spin, scale, maxAge, age: 0, alive: true });
        _scaleVec.setScalar(scale);
        _mat.compose(pos, quat, _scaleVec);
        chipsMesh.setMatrixAt(i, _mat);
      }
      chipsMesh.instanceMatrix.needsUpdate = true;
    }

    activeBursts.push({
      pane,
      isSink,
      outwardSign,
      sillTop,
      sillMinX,
      sillMaxX,
      shards: dynamicShards,
      settledMeshes: [],
      settledGeometries: [],
      chipsMesh,
      chips,
      chipsAge: 0,
      bakedDebris: false,
    });
  };

  windows.onBreak = (pane, velocity, contactPoint) => {
    const entry = paneMeshes.get(pane.id);
    if (!entry) return;
    entry.glass.visible = false;
    spawnLiteShatter(pane, pane.bottom, pane.top, velocity, contactPoint, entry.isSink, 0, true);
  };

  // Preallocate identity quaternion outside the loop for zero-allocation slerp.
  const _identityQ = new THREE.Quaternion();

  ctx.onUpdate(dt => {
    if (activeBursts.length === 0) return;
    const step = Math.min(dt, 0.05);

    for (let b = activeBursts.length - 1; b >= 0; b--) {
      const burst = activeBursts[b];
      const { pane, outwardSign } = burst;

      // Update dynamic 3D shards.
      for (let i = burst.shards.length - 1; i >= 0; i--) {
        const shard = burst.shards[i];
        shard.age += step;

        if (!shard.released) {
          if (shard.age < shard.releaseDelay) {
            // Visible cracked-in-place stress bow & slight gravity sag right before bond failure.
            const p = shard.age / Math.max(0.001, shard.releaseDelay);
            const ease = p * p;
            shard.mesh.position.set(
              shard.basePos.x + outwardSign * (0.0015 + 0.011 * ease),
              shard.basePos.y + shard.radialV * 0.0014 - 0.007 * ease,
              shard.basePos.z + shard.radialU * 0.0014,
            );
            // Tilt axis lies in the pane plane perpendicular to radial direction.
            _axis.set(0, -shard.radialU, shard.radialV);
            if (_axis.lengthSq() > 1e-6) {
              _axis.normalize();
              shard.mesh.quaternion.setFromAxisAngle(_axis, shard.preTiltAngle * ease * outwardSign);
            }
            continue;
          }
          shard.released = true;
        }

        shard.velocity.y -= 9.81 * step;
        const airDrag = Math.exp(-0.32 * step);
        shard.velocity.multiplyScalar(airDrag);
        shard.spin.multiplyScalar(Math.exp(-0.22 * step));

        shard.mesh.position.addScaledVector(shard.velocity, step);

        const spinMag = shard.spin.length();
        if (spinMag > 1e-4) {
          _axis.copy(shard.spin).divideScalar(spinMag);
          _dq.setFromAxisAngle(_axis, spinMag * step);
          shard.mesh.quaternion.premultiply(_dq).normalize();
        }

        const pos = shard.mesh.position;
        // Only shards that physically fit inside the unobstructed wooden sill ledge can rest on it;
        // larger or lip-grazing shards deflect inward off the sill and tumble onto the floor below.
        const inset = Math.min(0.1, shard.radius * 0.68);
        const onSillXZ =
          pos.x >= burst.sillMinX &&
          pos.x <= burst.sillMaxX &&
          pos.z >= pane.z0 - 0.04 &&
          pos.z <= pane.z1 + 0.04;
        const canRestOnSill =
          shard.radius <= 0.145 &&
          pos.x >= burst.sillMinX + inset &&
          pos.x <= burst.sillMaxX - inset &&
          pos.z >= pane.z0 &&
          pos.z <= pane.z1;

        // Keep indoor shards below the sill from clipping through the wall drywall.
        const signedX = pane.side * pos.x;
        if (pos.y < burst.sillTop - 0.035 && signedX > HALF_WIDTH - 0.14 && signedX < HALF_WIDTH + 0.04) {
          pos.x = pane.side * (HALF_WIDTH - 0.14);
          if (pane.side * shard.velocity.x > 0) shard.velocity.x *= -0.35;
        }

        let hitSurface = false;
        if (canRestOnSill && pos.y >= burst.sillTop - 0.05) {
          hitSurface = collideHorizontalSurfaceWithIdentity(shard, burst.sillTop, step, _normal, _up, _alignQ, _identityQ);
        } else if (onSillXZ && pos.y >= burst.sillTop - 0.05 && pos.y <= burst.sillTop + 0.05 && shard.velocity.y < 0) {
          // Deflect lip-overhanging shards off the sill edge instead of letting them hover past the ledge.
          const towardRoom = pane.side * pos.x < HALF_WIDTH;
          shard.velocity.y = -shard.velocity.y * 0.22;
          shard.velocity.x += (towardRoom ? -pane.side : pane.side) * (0.28 + shard.radius * 0.55);
          shard.spin.multiplyScalar(0.75);
        } else if (burst.isSink && pos.x >= 4.41 && pos.x <= 5.12 && pos.z >= -2.95 && pos.z <= -2.1) {
          hitSurface = collideHorizontalSurfaceWithIdentity(shard, COUNTER_REST_Y, step, _normal, _up, _alignQ, _identityQ);
        } else if (Math.abs(pos.x) < HALF_WIDTH - 0.11) {
          hitSurface = collideHorizontalSurfaceWithIdentity(shard, FLOOR_REST_Y, step, _normal, _up, _alignQ, _identityQ);
        }

        if (shard.settled) {
          burst.settledMeshes.push(shard.mesh);
          burst.settledGeometries.push(shard.geometry);
          burst.shards.splice(i, 1);
          continue;
        }

        const outside = Math.abs(pos.x) > HALF_WIDTH + 0.16;
        if ((outside && pos.y < -7.5) || (!hitSurface && shard.age > MAX_SHARD_AGE) || shard.age > MAX_SHARD_AGE + 1.5) {
          releaseObject(shard.mesh, shard.geometry);
          burst.shards.splice(i, 1);
        }
      }

      // Bake settled indoor shards into a single static debris mesh once all flying shards finish.
      if (!burst.bakedDebris && burst.shards.length === 0) {
        burst.bakedDebris = true;
        if (burst.settledMeshes.length > 0) {
          const bakedGeo = bakeShardMeshesGeometry(burst.settledMeshes);
          const bakedMesh = new THREE.Mesh(bakedGeo, shardMaterial);
          bakedMesh.name = `Window glass debris (${pane.id})`;
          trackObject(bakedMesh, bakedGeo);
          for (let j = 0; j < burst.settledMeshes.length; j++) {
            releaseObject(burst.settledMeshes[j], burst.settledGeometries[j]);
          }
          burst.settledMeshes.length = 0;
          burst.settledGeometries.length = 0;
        }
      }

      // Update sparkling instanced micro-chips.
      if (burst.chipsMesh) {
        burst.chipsAge += step;
        let anyAlive = false;
        for (let i = 0; i < burst.chips.length; i++) {
          const c = burst.chips[i];
          if (!c.alive) continue;
          c.age += step;
          if (c.age >= c.maxAge || c.pos.y < -7.5) {
            c.alive = false;
            burst.chipsMesh.setMatrixAt(i, _zeroMat);
            continue;
          }
          anyAlive = true;
          c.vel.y -= 9.81 * step;
          c.vel.multiplyScalar(Math.exp(-0.55 * step));
          c.pos.addScaledVector(c.vel, step);

          // Simple sill/floor bounce for indoor chips.
          const onSill = c.pos.x >= burst.sillMinX && c.pos.x <= burst.sillMaxX && c.pos.z >= pane.z0 - 0.05 && c.pos.z <= pane.z1 + 0.05;
          const surfaceY = onSill && c.pos.y >= burst.sillTop - 0.04
            ? burst.sillTop + 0.004
            : Math.abs(c.pos.x) < HALF_WIDTH - 0.1
              ? (burst.isSink && c.pos.x >= 4.41 ? COUNTER_REST_Y + 0.004 : FLOOR_REST_Y + 0.004)
              : -99;
          if (c.pos.y < surfaceY) {
            c.pos.y = surfaceY;
            c.vel.y = Math.abs(c.vel.y) > 0.35 ? -c.vel.y * 0.25 : 0;
            c.vel.x *= 0.5;
            c.vel.z *= 0.5;
            c.spin.multiplyScalar(0.35);
          }

          const spinMag = c.spin.length();
          if (spinMag > 1e-4) {
            _axis.copy(c.spin).divideScalar(spinMag);
            _dq.setFromAxisAngle(_axis, spinMag * step);
            c.quat.premultiply(_dq).normalize();
          }

          const fade = c.age > c.maxAge - 0.45 ? Math.max(0, (c.maxAge - c.age) / 0.45) : 1;
          _scaleVec.setScalar(c.scale * fade);
          _mat.compose(c.pos, c.quat, _scaleVec);
          burst.chipsMesh.setMatrixAt(i, _mat);
        }
        burst.chipsMesh.instanceMatrix.needsUpdate = true;
        if (!anyAlive || burst.chipsAge > CHIP_LIFETIME + 0.2) {
          warmup.add(burst.chipsMesh);
          burst.chipsMesh = null;
          burst.chips.length = 0;
        }
      }

      if (burst.bakedDebris && !burst.chipsMesh) {
        activeBursts.splice(b, 1);
      }
    }
  });

  const clearDebris = () => {
    for (const obj of [...dynamicObjects]) {
      s.root.remove(obj);
      if (!(obj instanceof THREE.InstancedMesh)) obj.dispatchEvent({ type: 'dispose' });
    }
    for (const inst of [...dynamicInstanced]) {
      inst.dispose();
    }
    for (const geo of [...dynamicGeometries]) {
      geo.dispose();
    }
    dynamicObjects.clear();
    dynamicInstanced.clear();
    dynamicGeometries.clear();
    activeBursts.length = 0;
  };
  windows.onReset = () => {
    // Retain the actual warmed chip meshes and shared glass material. Only the
    // impact-specific fragment geometry is discarded between visits.
    for (const mesh of chipPool) warmup.add(mesh);
    clearDebris();
    for (const { glass } of paneMeshes.values()) glass.visible = true;
  };
  ctx.onDispose(() => { windows.onReset = undefined; clearDebris(); });

  return windows;
}

function collideHorizontalSurfaceWithIdentity(
  shard: DynamicShard,
  surfaceY: number,
  step: number,
  normalScratch: THREE.Vector3,
  up: THREE.Vector3,
  alignQ: THREE.Quaternion,
  identityQ: THREE.Quaternion,
): boolean {
  const restY = surfaceY + GLASS_HALF_THICKNESS + 0.002;
  const clearance = Math.min(0.055, shard.radius * 0.25);
  if (shard.mesh.position.y > restY + clearance) return false;

  if (shard.mesh.position.y < restY) shard.mesh.position.y = restY;
  if (shard.velocity.y < 0) {
    shard.velocity.y = Math.abs(shard.velocity.y) > 0.45 ? -shard.velocity.y * 0.22 : 0;
    shard.velocity.x *= 0.56;
    shard.velocity.z *= 0.56;
    shard.spin.multiplyScalar(0.45);
  } else {
    shard.velocity.x *= Math.exp(-5.5 * step);
    shard.velocity.z *= Math.exp(-5.5 * step);
    shard.spin.multiplyScalar(Math.exp(-6.5 * step));
  }

  normalScratch.set(1, 0, 0).applyQuaternion(shard.mesh.quaternion);
  if (normalScratch.y < 0) normalScratch.negate();
  alignQ.setFromUnitVectors(normalScratch, up);
  alignQ.slerp(identityQ, Math.max(0, 1 - Math.min(1, step * 11)));
  shard.mesh.quaternion.premultiply(alignQ).normalize();

  const speedSq = shard.velocity.lengthSq();
  if (speedSq < 0.05 && shard.spin.lengthSq() < 0.6) {
    shard.settleTimer += step;
    if (shard.settleTimer >= 0.18) {
      normalScratch.set(1, 0, 0).applyQuaternion(shard.mesh.quaternion);
      if (normalScratch.y < 0) normalScratch.negate();
      alignQ.setFromUnitVectors(normalScratch, up);
      shard.mesh.quaternion.premultiply(alignQ).normalize();
      shard.mesh.position.y = restY;
      shard.velocity.set(0, 0, 0);
      shard.spin.set(0, 0, 0);
      shard.settled = true;
    }
  } else {
    shard.settleTimer = 0;
  }
  return true;
}

function computeShardImpulse(
  shard: FractureShard,
  velocity: THREE.Vector3,
  outwardSign: number,
  speed: number,
  rng: () => number,
): { vel: THREE.Vector3; spin: THREE.Vector3 } {
  const proximity = Math.exp(-shard.distFromImpact / 0.36);
  const inertiaScale = Math.min(1.85, Math.max(0.55, 0.3 / Math.sqrt(Math.max(0.025, shard.radius))));

  let vx: number, vy: number, vz: number;
  if (shard.hop === 0) {
    // Immediate punch-through: strongly directed along projectile path with natural radial scatter.
    const follow = 0.48 + 0.42 * proximity;
    const radialSpray = 0.55 + rng() * 1.15;
    vx = velocity.x * follow + outwardSign * (0.45 + rng() * 0.95);
    vy = velocity.y * 0.38 + shard.radialDir[1] * radialSpray + 0.35 + rng() * 0.45;
    vz = velocity.z * 0.38 + shard.radialDir[0] * radialSpray;
  } else {
    // Surrounding gravity-driven cascade: gentle outward peel, with a small fraction dropping indoors.
    const dropInward = proximity < 0.38 && rng() < 0.28;
    const push = 0.28 + proximity * Math.min(1.9, speed * 0.22) + rng() * 0.55;
    vx = dropInward
      ? -outwardSign * (0.12 + rng() * 0.32)
      : outwardSign * push;
    vy = -0.18 - rng() * 0.48 + shard.radialDir[1] * (0.18 + proximity * 0.45) + velocity.y * 0.08;
    vz = shard.radialDir[0] * (0.15 + proximity * 0.55) + velocity.z * 0.1 + (rng() * 2 - 1) * 0.25;
  }

  // Flip shards outward like petals opening away from the impact point, plus organic 3D tumble.
  const petalSpin = (shard.hop === 0 ? 7.5 : 3.2) * inertiaScale * (0.7 + rng() * 0.6);
  const spin = new THREE.Vector3(
    (rng() * 2 - 1) * (shard.hop === 0 ? 6.5 : 3.2) * inertiaScale,
    -shard.radialDir[0] * petalSpin * outwardSign + (rng() * 2 - 1) * 2.5 * inertiaScale,
    shard.radialDir[1] * petalSpin * outwardSign + (rng() * 2 - 1) * 2.5 * inertiaScale,
  );

  return { vel: new THREE.Vector3(vx, vy, vz), spin };
}
