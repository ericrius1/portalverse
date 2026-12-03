/**
 * Direct mip-blurred moon-facing ground tree shadows for `jp-night-train`.
 *
 * The visible forest renders as camera-facing billboard cards scattered across both sides of the curved track.
 * Sampling a single track-parallel flat curtain in `nt_ground` made shadows collapse to thin card slivers at grazing
 * moon angles (around bends), detached them from laterally jittered trunks, bent them along curves, and dropped
 * opposite-bank trees altogether.
 *
 * Instead, each visible tree instance is projected directly onto `y ≈ GROUND_Y` in the main render pass (zero extra
 * render targets or passes) using a virtual moon-facing horizontal billboard axis perpendicular to the moon ray so
 * canopies keep full width at every azimuth including dead-ahead. Sampling the shared tree atlas at an explicit mip
 * level (`GROUND_SHADOW_MIP_BLUR`) yields soft nocturnal penumbras, while tightening the canopy core alpha prevents
 * overlapping trees from visibly doubling up. Each shadow fragment blends toward `nt_groundShadow` so textured grass,
 * gravel ballast, rails, and warm carriage window spill stay intact beneath passing shadows.
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, cos, float, floor, instancedBufferAttribute, length, positionLocal, positionWorld, sin,
  smoothstep, texture, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { ATLAS_COLS, ATLAS_ROWS, LAYER_TILE_REPS, MAX_LAYER_CARDS, type ForestLayerSpec } from './forest';
import { GROUND_Y, type V3 } from './layout';
import { groundShadowFn, type NodeCall } from './shaders';

/** Minimum moon Y clamp for planar shadow projection (keeps low-horizon shadows finite). */
export const MIN_SHADOW_MOON_Y = 0.08;
/** Explicit atlas mip level for soft nocturnal ground penumbras without an offscreen blur pass. */
export const GROUND_SHADOW_MIP_BLUR = 0.8;
/** Uniform tightened-core blend weight across all 3 forest layers so overlapping canopies merge without doubling up. */
export const GROUND_SHADOW_CORE_WEIGHT = 0.95;
/** Maximum curved-track distance (m) along the corridor at which ground shadow cutouts spawn. */
export const GROUND_SHADOW_MAX_RANGE = 205;

const call = (fn: unknown) => fn as NodeCall;

/** Horizontal axis perpendicular to the moon ray, matching the moonward bank's billboard handedness. */
export function moonShadowAxisXZ(moonDir: Readonly<V3>): [number, number] {
  const horiz = Math.hypot(moonDir[0], moonDir[2]);
  if (horiz < 1e-4) return [1, 0];
  const mx = moonDir[0] / horiz;
  const mz = moonDir[2] / horiz;
  return [mz, -mx];
}

/**
 * Pure CPU twin of the vertex shader's moon-facing planar shadow projection onto `y = GROUND_Y`.
 * Returns the ground-plane `[x, z]` of vertex `(u, v)` on a tree whose trunk base sits at `centerXZ`.
 */
export function projectTreeShadowXZ(
  centerXZ: readonly [number, number],
  cellW: number,
  cellH: number,
  trunkU: number,
  flip: number,
  u: number,
  v: number,
  moonDir: Readonly<V3>,
): [number, number] {
  const isFlipped = flip < 0;
  const pivotU = isFlipped ? 1 - trunkU : trunkU;
  const dx = (u - pivotU) * cellW;
  const h = Math.max(0, v * cellH - 0.15);
  const [ax, az] = moonShadowAxisXZ(moonDir);
  const invMy = 1 / Math.max(moonDir[1], MIN_SHADOW_MOON_Y);
  return [
    centerXZ[0] + ax * dx - moonDir[0] * invMy * h,
    centerXZ[1] + az * dx - moonDir[2] * invMy * h,
  ];
}

/** Single-quad unit card (`x ∈ [-0.5, 0.5]`, `y ∈ [0, 1]`) for projected tree shadows (2 triangles per tree). */
function createShadowQuadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -0.5, 0, 0,
     0.5, 0, 0,
    -0.5, 1, 0,
     0.5, 1, 0,
  ]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
    0, 0, 1, 0, 0, 1, 1, 1,
  ]), 2));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  return geo;
}

export interface TreeShadowLayerInput {
  readonly layer: ForestLayerSpec;
  readonly posAttr: THREE.InstancedBufferAttribute;
  readonly sizeAttr: THREE.InstancedBufferAttribute;
  readonly tileAttr: THREE.InstancedBufferAttribute;
}

export interface GroundTreeShadowsOptions {
  readonly layers: readonly TreeShadowLayerInput[];
  readonly treeAtlasTex: THREE.Texture;
  readonly groundMoon: THREE.UniformNode<'vec4', THREE.Vector4>;
  readonly terrainOpt: THREE.UniformNode<'vec4', THREE.Vector4>;
  readonly warmCol: THREE.UniformNode<'vec3', THREE.Vector3>;
  readonly travelGround: THREE.UniformNode<'float', number>;
  readonly travelTiles: THREE.UniformNode<'vec4', THREE.Vector4>;
  readonly trackCurve: THREE.UniformNode<'vec2', THREE.Vector2>;
  readonly ribbonLayerX: THREE.UniformNode<'vec3', THREE.Vector3>;
  readonly treeRange: THREE.UniformNode<'float', number>;
}

export interface GroundTreeShadows {
  /** Scene group holding all 3 instanced ground shadow layers (drawn directly in the main pass, zero extra passes). */
  readonly group: THREE.Group;
  /** Sync an instanced shadow layer's active count whenever its visible tree card buffer is rebuilt. */
  setLayerCount: (layerId: 0 | 1 | 2, count: number) => void;
  /** Release all geometries, materials, and meshes owned by the ground shadows. */
  dispose: () => void;
}

export function createGroundTreeShadows({
  layers,
  treeAtlasTex,
  groundMoon,
  terrainOpt,
  warmCol,
  travelGround,
  travelTiles,
  trackCurve,
  ribbonLayerX,
  treeRange,
}: GroundTreeShadowsOptions): GroundTreeShadows {
  const group = new THREE.Group();
  group.name = 'Night-train ground tree shadows';

  const quadGeo = createShadowQuadGeometry();
  const identityMat = new THREE.Matrix4();
  const shadowMeshes: Array<THREE.InstancedMesh | null> = [null, null, null];
  const ownedMaterials: THREE.Material[] = [];

  // Horizontal axis perpendicular to the moon ray: every projected tree keeps 100% canopy width at all bends.
  const mdXZ = groundMoon.xz;
  const mDirXZ = mdXZ.div(length(mdXZ).max(1e-4));
  const shadowAxisXZ = vec2(mDirXZ.y, mDirXZ.x.negate());
  const projStepXZ = mdXZ.div(groundMoon.y.max(MIN_SHADOW_MOON_Y));

  for (const { layer, posAttr, sizeAttr, tileAttr } of layers) {
    const maxCards = MAX_LAYER_CARDS[layer.id];
    const treePos = instancedBufferAttribute(posAttr) as unknown as ReturnType<typeof vec4>;
    const treeSize = instancedBufferAttribute(sizeAttr) as unknown as ReturnType<typeof vec4>;
    const treeTile = instancedBufferAttribute(tileAttr) as unknown as ReturnType<typeof vec2>;

    const layerLatNode = layer.id === 0 ? ribbonLayerX.x : layer.id === 1 ? ribbonLayerX.y : ribbonLayerX.z;
    const travelTileL = layer.id === 0 ? travelTiles.x : layer.id === 1 ? travelTiles.y : travelTiles.z;
    const tileSpan = float(layer.period * LAYER_TILE_REPS[layer.id]);
    const anchorZ = trackCurve.y;
    const k = trackCurve.x;

    // Exact same curved-track tree base & lateral jitter as the visible instanced cards in `index.ts`.
    const rawS = treePos.x.add(travelTileL).sub(anchorZ);
    const sLocal = rawS.sub(floor(rawS.div(tileSpan).add(0.5)).mul(tileSpan));
    const halfTheta = sLocal.mul(k).mul(-0.5);
    const theta = halfTheta.mul(2.0);
    const sinH = sin(halfTheta);
    const sinT = sin(theta);
    const cosT = cos(theta);
    const curved = k.abs().greaterThan(1e-4);
    const safeK = curved.select(k, float(1e-4));
    const cx = curved.select(sinH.mul(sinH).mul(-2.0).div(safeK), k.mul(sLocal).mul(sLocal).mul(-0.5));
    const cz = anchorZ.add(curved.select(sinT.negate().div(safeK), sLocal));
    const latMag = layerLatNode.add(treePos.z).max(4.2);
    const lat = latMag.mul(treePos.y);
    const centerXZ = vec2(cx.add(lat.mul(cosT)), cz.sub(lat.mul(sinT)));

    const maxShadowRange = treeRange.min(GROUND_SHADOW_MAX_RANGE);
    const cardScale = sLocal.abs().lessThan(maxShadowRange).select(float(1), float(0));
    const isFlipped = treeSize.w.lessThan(0.0);
    const pivotU = isFlipped.select(float(1).sub(treeSize.z), treeSize.z);
    const dx = uv().x.sub(pivotU).mul(treeSize.x).mul(cardScale);
    const h = positionLocal.y.mul(treeSize.y).sub(0.15).max(0.0).mul(cardScale);
    const shadowXZ = centerXZ.add(shadowAxisXZ.mul(dx)).sub(projStepXZ.mul(h));

    const mat = new THREE.MeshBasicNodeMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    mat.positionNode = vec3(shadowXZ.x, float(GROUND_Y + 0.024 + layer.id * 0.004), shadowXZ.y);

    const targetShadowCol = call(groundShadowFn)({
      p: positionWorld,
      cam: cameraPosition,
      travel: travelGround,
      trackCurve,
      terrainOpt,
      warmCol,
    });

    const dist = length(positionWorld.xz.sub(cameraPosition.xz));
    const endFadeVar = varying(float(1).sub(smoothstep(maxShadowRange.mul(0.72), maxShadowRange, sLocal.abs())));
    const distFade = float(1).sub(smoothstep(130.0, 195.0, dist));
    const moonFade = smoothstep(0.02, 0.08, groundMoon.y);
    const lightFade = smoothstep(0.001, 0.03, terrainOpt.x);

    const cellU = isFlipped.select(float(1).sub(uv().x), uv().x);
    const cellV = float(1).sub(uv().y);
    const atlasUv = vec2(
      treeTile.x.add(clamp(cellU, 0.004, 0.996)).div(ATLAS_COLS),
      treeTile.y.add(clamp(cellV, 0.004, 0.996)).div(ATLAS_ROWS),
    );
    const edgeGuard = float(1).sub(smoothstep(0.985, 0.998, uv().y))
      .mul(float(1).sub(smoothstep(0.986, 0.998, uv().x)))
      .mul(smoothstep(0.002, 0.014, uv().x));
    const rawAlpha = texture(treeAtlasTex, atlasUv).level(float(GROUND_SHADOW_MIP_BLUR)).a.mul(edgeGuard);
    // Tighten canopy cores so the first draw reaches full shadow coverage and overlapping trees stop doubling up.
    const shapedAlpha = smoothstep(0.12, 0.68, rawAlpha);
    const finalAlpha = shapedAlpha
      .mul(GROUND_SHADOW_CORE_WEIGHT)
      .mul(endFadeVar)
      .mul(distFade)
      .mul(moonFade)
      .mul(lightFade)
      .clamp(0, 1);

    mat.colorNode = vec4(targetShadowCol, finalAlpha);
    ownedMaterials.push(mat);

    const mesh = new THREE.InstancedMesh(quadGeo, mat, maxCards);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.count = 0;
    for (let i = 0; i < maxCards; i++) mesh.setMatrixAt(i, identityMat);
    mesh.instanceMatrix.needsUpdate = true;
    shadowMeshes[layer.id] = mesh;
    group.add(mesh);
  }

  let disposed = false;

  return {
    group,
    setLayerCount(layerId: 0 | 1 | 2, count: number) {
      const mesh = shadowMeshes[layerId];
      if (mesh) mesh.count = count;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.clear();
      for (const mesh of shadowMeshes) mesh?.dispose();
      for (const mat of ownedMaterials) mat.dispose();
      quadGeo.dispose();
    },
  };
}
