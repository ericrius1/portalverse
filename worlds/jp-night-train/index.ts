/**
 * night-train (`jp-night-train`), designed by Claude for JP.
 *
 * A steam-age luxury express on a moonlit night run: three open saloon cars, VESPER, AURORA and SELENE, coupled by
 * articulated leather gangways, with an observation platform at each end. Each car is an open saloon (no compartments):
 * bays of facing benches in deep-buttoned claret velvet down both sides of a clear carpeted aisle, mahogany tables at
 * every window, figured mahogany panelling with satinwood inlays, brass luggage racks and sconces, a coved ivory ceiling
 * with a gilt-lined clerestory and an alabaster pendant over each bay.
 *
 * Outside is a moonlit valley framed by three parallax layers of ink-black forest silhouettes (near broadleafs with
 * tiny lacy leaf gaps, mid-distance pine copses of varied heights, and a distant misty treeline) curving alongside the
 * rails. The luminous full moon shines through the carriage windows and volumetric haze, pivoting across the aisle
 * around sweeping curves while the exact same silhouette textures slice crisp trunks and flickering leaf-gap pinholes
 * through the silver beams.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrixInverse, clamp, cos, dot, float, floor, instancedBufferAttribute, interleavedGradientNoise,
  length, mix, modelViewProjection, modelWorldMatrixInverse, normalLocal, normalWorld, normalize, positionLocal, positionWorld, pow, sampler,
  screenCoordinate, screenUV, sin, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4, viewportDepthTexture,
  viewportUV,
} from 'three/tsl';
import { defineRoom } from '@portalverse/core/portal/defineRoom';
import {
  BAYS, BODY, CAR_LEN, CAR_PITCH, CARS, GROUND_Y, LAMP, SPAWN, WALK_END_Z, WINDOW,
  bayCentre, carLocal, moonWindowVis, nearestBay, trainCollider,
} from './layout';
import {
  LIGHTS, MAT, bookLightFn, groundFn, haloFlickerFn, shadeEmitFn, surfaceFn, volumeFn, type MatName, type NodeCall,
} from './shaders';
import { geometryOf, trainKit, type PartName, type TrainParts } from './geometry';
import { evaluateTrainMotion, railBumpAt, trackHeading } from './motion';
import {
  ATLAS_COLS, ATLAS_ROWS, FOREST_LAYERS, FOREST_TEX_H, FOREST_TEX_W, LAYER_TILE_REPS, MAX_LAYER_CARDS,
  extractTreeAtlasRgba, fillLayerCardBuffers, forestSilhouettePixels, forestTransmittance, loadTreeAtlas,
  moonDirInRoom, moonSkyForElevation, paintForestSilhouettePixels,
} from './forest';
import { createGroundTreeShadows, type TreeShadowLayerInput } from './treeShadows';
import { createHamlets } from './hamlets';
import { createTrainDoor } from './doors';
import { mountWindowSeats } from './seating';
import { createNightTrainSkyColor } from './sky';
import {
  TRAIN_TUNING_ENABLED, evaluateLampFlicker, getTrainControls, kelvinToLinearRgb, mountTrainControls, subscribeTrainControls,
  type CameraViewMode, type TrainControlsState, type TreeStyle,
} from './controls';

const call = (fn: unknown) => fn as NodeCall;
const callFloat = (fn: unknown) => fn as (args: Record<string, unknown>) => ReturnType<typeof float>;

const TREE_STYLE_CODE: Record<TreeStyle, number> = {
  plane: 0,
  cross: 1,
  billboarded: 2,
};

/** max haze march steps across each car's lower illuminated volume: active room vs portal preview */
const STEPS_ACTIVE = 22;
const STEPS_PREVIEW = 8;
/** baseline moonlight surface irradiance & volumetric shaft density (scaled by `moonBeamBrightness`) */
const BASE_MOON_SURF = 2.9;
const BASE_HAZE = 0.036;
/** upper bound of the moonlit haze box (above window head, downward moon shafts cannot reach) */
const VOL_HEIGHT = WINDOW.head + 0.08;
/** parts that are genuinely single-sided open shells and need DoubleSide */
const DOUBLE_SIDED = new Set<PartName>(['curtain', 'glass', 'shadeWarm']);

/** Two-quad unit card geometry (`aQuad = 0` primary, `aQuad = 1` perpendicular `+` cross twin). */
function createCrossTreeGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([
    // Quad 0
    -0.5, 0, 0,
     0.5, 0, 0,
    -0.5, 1, 0,
     0.5, 1, 0,
    // Quad 1
    -0.5, 0, 0,
     0.5, 0, 0,
    -0.5, 1, 0,
     0.5, 1, 0,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 0, 1, 1, 1,
    0, 0, 1, 0, 0, 1, 1, 1,
  ]);
  const aQuad = new Float32Array([0, 0, 0, 0, 1, 1, 1, 1]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aQuad', new THREE.BufferAttribute(aQuad, 1));
  geo.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  return geo;
}

export default defineRoom('jp-night-train', {
  async mount(ctx) {
    ctx.configureSpawn({ position: SPAWN, yaw: 0, pitch: 0 });
    ctx.setCollider(trainCollider);
    ctx.setWalkBounds({ minX: -BODY.halfW, maxX: BODY.halfW, minZ: -WALK_END_Z, maxZ: WALK_END_Z, maxY: 1.7 });

    const disposers: (() => void)[] = [];
    ctx.onDispose(() => { for (const d of disposers.splice(0)) d(); });
    const own = <T extends { dispose: () => void }>(x: T): T => { disposers.push(() => x.dispose()); return x; };

    // ---- live control state & GPU uniforms (all sliders update uniforms with zero shader recompilation)
    let ctrl: Readonly<TrainControlsState> = getTrainControls();
    const initWarmRgb = kelvinToLinearRgb(ctrl.colorTempK);
    const initMoonSky = moonSkyForElevation(ctrl.moonHeightDeg);
    const initDistScale = ctrl.treeDistance / FOREST_LAYERS[0].x;
    const initMoonSurf = BASE_MOON_SURF * ctrl.moonBeamBrightness;

    const misc = uniform(new THREE.Vector4(0, 1 - ctrl.dimness, ctrl.flickerMin, ctrl.flickerMax));
    const warmCol = uniform(new THREE.Vector3(initWarmRgb[0], initWarmRgb[1], initWarmRgb[2]));
    const haze = uniform(new THREE.Vector4(ctx.mode === 'active' ? STEPS_ACTIVE : STEPS_PREVIEW, 0, BASE_HAZE * ctrl.moonBeamBrightness, 0));
    const travelGround = uniform(0);
    const travelLayers = uniform(new THREE.Vector4(0, 0, 0, 0));
    const travelTiles = uniform(new THREE.Vector4(0, 0, 0, 0));
    const trackCurve = uniform(new THREE.Vector2(0, 0)); // (curvature, anchorZ)
    const forestLayerX = uniform(new THREE.Vector2(FOREST_LAYERS[0].x * initDistScale, FOREST_LAYERS[1].x * initDistScale));
    const ribbonLayerX = uniform(new THREE.Vector3(
      FOREST_LAYERS[0].x * initDistScale,
      FOREST_LAYERS[1].x * initDistScale,
      FOREST_LAYERS[2].x * initDistScale,
    ));
    const treeMode = uniform(TREE_STYLE_CODE[ctrl.treeStyle]);
    const treeRange = uniform(ctrl.treeRange);
    const terrainMist = uniform(ctrl.terrainMist);
    const terrainOpt = uniform(new THREE.Vector4(ctrl.terrainLight, ctrl.terrainMist, (0.15 + 0.85 * (1 - ctrl.dimness)) * ctrl.terrainLight, 0));
    const horizonGlow = uniform(new THREE.Color());
    function setHorizon({ horizonHue, horizonBrightness, horizonSaturation }: Readonly<TrainControlsState>) {
      horizonGlow.value.setHSL(horizonHue / 360, horizonSaturation, 0.48, THREE.SRGBColorSpace).multiplyScalar(0.28 * horizonBrightness);
    }
    setHorizon(ctrl);
    const skyHeading = uniform(0);
    const ridgeHamlets = uniform(new THREE.Vector4());
    const ridgeLayout = uniform(new THREE.Vector4());
    const ridgeFacades = uniform(new THREE.Vector4());
    const ridgeFinishes = uniform(new THREE.Vector4());
    const ridgeWindowBrightness = uniform(new THREE.Vector2());
    const moonSkyUniform = uniform(new THREE.Vector3(initMoonSky[0], initMoonSky[1], initMoonSky[2]));
    const initMoonRoom = moonDirInRoom(trackHeading(0), initMoonSky);
    const groundMoon = uniform(new THREE.Vector4(initMoonRoom[0], initMoonRoom[1], initMoonRoom[2], initMoonSurf));

    // Per-object canonical Z offset & car-local moon direction so all 3 cars + 2 gangways share 1 compiled material set
    // while wood grain, interior lamps, moonbeams, and volumetric shafts pivot & roll rigidly with each articulated car.
    const carZNode = uniform(0).onObjectUpdate(({ object }, self) => {
      self.value = (object?.userData?.carZ as number) ?? 0;
      return self.value;
    });
    const carMoonNode = uniform(new THREE.Vector4(-0.8, 0.43, -0.4, initMoonSurf)).onObjectUpdate(({ object }, self) => {
      const m = object?.userData?.moon as THREE.Vector4 | undefined;
      if (m) self.value.copy(m);
      return self.value;
    });

    // Load the 12-tree vector silhouette atlas once per session and stamp into this mount's 4096×256 curtain
    const treeAtlasImg = await loadTreeAtlas();
    const forestPixels = new Uint8Array(forestSilhouettePixels(treeAtlasImg));
    let bakedDensity = 1.0;
    if (Math.abs(ctrl.treeDensity - 1.0) > 1e-3) {
      paintForestSilhouettePixels(forestPixels, ctrl.treeDensity, treeAtlasImg);
      bakedDensity = ctrl.treeDensity;
    }
    const forestTex = own(new THREE.DataTexture(
      forestPixels,
      FOREST_TEX_W,
      FOREST_TEX_H,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    ));
    forestTex.wrapS = THREE.RepeatWrapping;
    forestTex.wrapT = THREE.ClampToEdgeWrapping;
    forestTex.minFilter = THREE.LinearFilter;
    forestTex.magFilter = THREE.LinearFilter;
    forestTex.generateMipmaps = false;
    forestTex.flipY = false;
    forestTex.colorSpace = THREE.NoColorSpace;
    forestTex.needsUpdate = true;
    const forestTexNode = texture(forestTex);
    const forestSmpNode = sampler(forestTex);

    // External camera orbit state (resets cleanly to cinematic framing whenever switching camera preset)
    const extOrbit = { yaw: 0.36, pitch: 0.16, dist: 23.5 };
    let prevCamView: CameraViewMode = ctrl.cameraView;
    const applyCameraPreset = (mode: CameraViewMode) => {
      if (mode === 'exterior') {
        extOrbit.yaw = 0.36;
        extOrbit.pitch = 0.16;
        extOrbit.dist = 23.5;
      } else if (mode === 'ahead') {
        extOrbit.yaw = 2.66;
        extOrbit.pitch = 0.08;
        extOrbit.dist = 32.0;
      }
    };
    applyCameraPreset(ctrl.cameraView);

    // Coalesce `treeDensity` canvas + instance buffer rebuilds onto rAF so slider dragging never stalls frames
    let densityRaf: number | null = null;
    let currentMoonSky = initMoonSky;
    let rebuildTreeCards: ((density: number) => void) | null = null;
    const unsubControls = subscribeTrainControls(next => {
      ctrl = next;
      ridgeHamlets.value.set(next.ridgeSizeMin, next.ridgeEnabled ? next.ridgeSizeMax : 0, next.ridgeSpacing, next.ridgeRoofStyle);
      ridgeLayout.value.set(next.ridgeScatterMin, next.ridgeScatterMax, next.ridgeSetbackMin, next.ridgeSetbackMax).multiplyScalar(.01);
      ridgeFacades.value.set(next.ridgeAngleMin * Math.PI / 180, next.ridgeAngleMax * Math.PI / 180, next.ridgeWindowsMin, next.ridgeWindowsMax);
      ridgeFinishes.value.set(next.ridgePaintMin, next.ridgePaintMax, next.ridgeRoofMin, next.ridgeRoofMax).multiplyScalar(.01);
      ridgeWindowBrightness.value.set(next.ridgeWindowBrightnessMin / 100, next.ridgeWindowBrightnessMax / 100);
      if (!TRAIN_TUNING_ENABLED) return;
      if (next.cameraView !== prevCamView) {
        prevCamView = next.cameraView;
        applyCameraPreset(next.cameraView);
      }
      const [wr, wg, wb] = kelvinToLinearRgb(next.colorTempK);
      warmCol.value.set(wr, wg, wb);
      const distScale = next.treeDistance / FOREST_LAYERS[0].x;
      const lx0 = FOREST_LAYERS[0].x * distScale;
      const lx1 = FOREST_LAYERS[1].x * distScale;
      const lx2 = FOREST_LAYERS[2].x * distScale;
      forestLayerX.value.set(lx0, lx1);
      ribbonLayerX.value.set(lx0, lx1, lx2);
      treeMode.value = TREE_STYLE_CODE[next.treeStyle];
      treeRange.value = next.treeRange;
      terrainMist.value = next.terrainMist;
      setHorizon(next);
      const baseWarm = 1 - next.dimness;
      terrainOpt.value.set(next.terrainLight, next.terrainMist, (0.15 + 0.85 * baseWarm) * next.terrainLight, 0);
      currentMoonSky = moonSkyForElevation(next.moonHeightDeg);
      moonSkyUniform.value.set(currentMoonSky[0], currentMoonSky[1], currentMoonSky[2]);
      haze.value.z = BASE_HAZE * next.moonBeamBrightness;

      if (Math.abs(next.treeDensity - bakedDensity) > 1e-3 && densityRaf === null) {
        if (typeof requestAnimationFrame === 'function') {
          densityRaf = requestAnimationFrame(() => {
            densityRaf = null;
            bakedDensity = ctrl.treeDensity;
            paintForestSilhouettePixels(forestPixels, bakedDensity, treeAtlasImg);
            forestTex.needsUpdate = true;
            rebuildTreeCards?.(bakedDensity);
          });
        } else {
          bakedDensity = next.treeDensity;
          paintForestSilhouettePixels(forestPixels, bakedDensity, treeAtlasImg);
          forestTex.needsUpdate = true;
          rebuildTreeCards?.(bakedDensity);
        }
      }
    });
    disposers.push(() => {
      unsubControls?.();
      if (densityRaf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(densityRaf);
      densityRaf = null;
    });

    const camLocal = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
    const pCanon = positionLocal.add(vec3(0, 0, carZNode));
    const camCanon = camLocal.add(vec3(0, 0, carZNode));

    const surface = (name: MatName) => {
      const m = own(new THREE.MeshBasicNodeMaterial({ side: DOUBLE_SIDED.has(name) ? THREE.DoubleSide : THREE.FrontSide }));
      m.colorNode = vec4(call(surfaceFn)({
        p: pCanon, nIn: normalLocal, cam: camCanon, q: attribute('pat', 'vec3'), matId: float(MAT[name]),
        moon: carMoonNode, misc, warmCol, travelLayers, layerX: forestLayerX, forestTex: forestTexNode, forestSmp: forestSmpNode,
      }), 1);
      return m;
    };
    const glowWarm = (gain: number, doubleSided = false) => {
      const m = own(new THREE.MeshBasicNodeMaterial({ side: doubleSided ? THREE.DoubleSide : THREE.FrontSide }));
      m.colorNode = vec4(call(shadeEmitFn)({ p: pCanon, gain: float(gain), warmCol, misc }), 1);
      return m;
    };
    const glassMat = () => {
      const m = own(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }));
      // (at night a window mostly shows the moonlit dark, and a faint warm reflection of the room at a glancing angle)
      const fres = pow(float(1).sub(dot(normalize(normalLocal), normalize(camLocal.sub(positionLocal))).abs()), 4);
      const avgWarm = misc.y.mul(misc.z.add(misc.w).mul(0.5));
      m.colorNode = vec4(vec3(0.006, 0.009, 0.016).add(warmCol.mul(0.20).mul(avgWarm).mul(fres)), fres.mul(0.38).add(0.035));
      return m;
    };

    const materials: Partial<Record<PartName, THREE.Material>> = {
      glass: glassMat(),
      shadeWarm: glowWarm(1.72, true),
      lanternWarm: glowWarm(1.12, false),
    };
    for (const name of Object.keys(MAT) as MatName[]) materials[name] = surface(name);

    // ---- build shared single-car, platform, and gangway GPU geometries once per mount
    const kit = await trainKit(ctx.breathe);
    const buildGeos = (parts: TrainParts) => {
      const geos: Partial<Record<PartName, THREE.BufferGeometry>> = {};
      for (const [name, data] of Object.entries(parts) as [PartName, NonNullable<TrainParts[PartName]>][]) {
        geos[name] = own(geometryOf(data));
      }
      return geos;
    };
    const carGeos = buildGeos(kit.car);
    const rearPlatGeos = buildGeos(kit.rearPlatform);
    const frontPlatGeos = buildGeos(kit.frontPlatform);
    const gangGeos = buildGeos(kit.gangway);
    await ctx.breathe();

    const addPartMeshes = (
      parent: THREE.Group,
      geos: Partial<Record<PartName, THREE.BufferGeometry>>,
      carZ: number,
      moonVec: THREE.Vector4,
    ) => {
      for (const [name, geo] of Object.entries(geos) as [PartName, THREE.BufferGeometry][]) {
        const mesh = new THREE.Mesh(geo, materials[name]);
        mesh.userData.carZ = carZ;
        mesh.userData.moon = moonVec;
        if (name === 'glass') mesh.renderOrder = 6;
        parent.add(mesh);
      }
    };

    // ---- shared pendant halo & volumetric moon-shaft materials (all 3 cars share 1 depth copy & 1 volume pipeline)
    const quadGeo = own(new THREE.PlaneGeometry(1, 1));
    const identityMat = new THREE.Matrix4();
    const bayPendantPos = new Float32Array(BAYS * 3);
    for (let k = 0; k < BAYS; k++) {
      bayPendantPos[k * 3] = 0;
      bayPendantPos[k * 3 + 1] = LIGHTS.pendant.y;
      bayPendantPos[k * 3 + 2] = bayCentre(k);
    }
    const bayPendantAttr = new THREE.InstancedBufferAttribute(bayPendantPos, 3);
    const bayPosNode = instancedBufferAttribute(bayPendantAttr) as unknown as ReturnType<typeof vec3>;
    const pendantHaloMat = own(new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    }));
    pendantHaloMat.positionNode = bayPosNode;
    pendantHaloMat.scaleNode = float(2.4);
    {
      const r = length(uv().sub(0.5)).mul(2);
      const fall = float(1).sub(r).max(0);
      const soft = fall.mul(fall).mul(0.26).add(fall.pow(6).mul(0.52));
      const bayZVar = varying(bayPosNode.z) as unknown as ReturnType<typeof float>;
      const haloWarm = callFloat(haloFlickerFn)({ key: vec3(0, 1, carZNode.add(bayZVar)), misc });
      pendantHaloMat.colorNode = vec4(warmCol.mul(soft).mul(haloWarm).mul(0.32), 1);
    }

    const carVolGeo = own(new THREE.BoxGeometry(BODY.halfW * 2, VOL_HEIGHT, CAR_LEN).translate(0, VOL_HEIGHT / 2, 0));
    const volumeMat = own(new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    {
      // Shared ViewportDepthTextureNode ensures Three.js performs only ONE depth copy per frame across all 3 cars.
      const depth = viewportDepthTexture(screenUV).r;
      const ndc = viewportUV.mul(vec2(2, -2)).add(vec2(-1, 1));
      const view = cameraProjectionMatrixInverse.mul(vec4(ndc, depth, 1));
      const tScene = length(view.xyz.div(view.w));
      volumeMat.colorNode = vec4(call(volumeFn)({
        ro: camCanon, pw: pCanon, tScene, px: screenCoordinate.xy, moon: carMoonNode, q: haze,
        travelLayers, layerX: forestLayerX, carZ: carZNode, forestTex: forestTexNode, forestSmp: forestSmpNode,
      }), 1);
    }

    // ---- assemble 3 articulated car groups (-1 SELENE front, 0 AURORA middle, +1 VESPER rear)
    const carGroups: [THREE.Group, THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    const carMoonVecs: [THREE.Vector4, THREE.Vector4, THREE.Vector4] = [
      new THREE.Vector4(-0.8, 0.43, -0.4, initMoonSurf),
      new THREE.Vector4(-0.8, 0.43, -0.4, initMoonSurf),
      new THREE.Vector4(-0.8, 0.43, -0.4, initMoonSurf),
    ];
    for (let idx = 0; idx < CARS.length; idx++) {
      const car = CARS[idx];
      const carZ = car * CAR_PITCH;
      const group = carGroups[idx];
      const moonVec = carMoonVecs[idx];
      group.rotation.order = 'YXZ';
      group.position.set(0, 0, carZ);
      addPartMeshes(group, carGeos, carZ, moonVec);
      if (car === 1) addPartMeshes(group, rearPlatGeos, carZ, moonVec);
      if (car === -1) addPartMeshes(group, frontPlatGeos, carZ, moonVec);

      // 8 warm ceiling pendant halos riding rigidly with this car (each flickers independently with its pendant)
      const halos = own(new THREE.InstancedMesh(quadGeo, pendantHaloMat, BAYS));
      halos.userData.carZ = carZ;
      halos.frustumCulled = false;
      halos.renderOrder = 10;
      for (let k = 0; k < BAYS; k++) halos.setMatrixAt(k, identityMat);
      halos.instanceMatrix.needsUpdate = true;
      group.add(halos);

      // Per-car volumetric moon-shaft box (rotates & banks with the car so beams tilt and pivot naturally)
      const vol = new THREE.Mesh(carVolGeo, volumeMat);
      vol.userData.carZ = carZ;
      vol.userData.moon = moonVec;
      vol.renderOrder = 1000;
      vol.frustumCulled = true;
      group.add(vol);

      ctx.scene.add(group);
      await ctx.breathe();
    }

    // ---- assemble 2 articulated leather gangways (-1 between SELENE & AURORA, +1 between AURORA & VESPER)
    const gangwayGroups: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
    const gangMoonVecs: [THREE.Vector4, THREE.Vector4] = [
      new THREE.Vector4(-0.8, 0.43, -0.4, initMoonSurf),
      new THREE.Vector4(-0.8, 0.43, -0.4, initMoonSurf),
    ];
    for (let gi = 0; gi < 2; gi++) {
      const g = gi === 0 ? -1 : 1;
      const gangZ = g * (CAR_PITCH / 2);
      const group = gangwayGroups[gi];
      group.rotation.order = 'YXZ';
      group.position.set(0, 0, gangZ);
      addPartMeshes(group, gangGeos, gangZ, gangMoonVecs[gi]);
      ctx.scene.add(group);
    }

    // ---- the night outside: warp-room starfield sky + moon + forested ridge, curved moonlit ground, and 3 tree layers
    const skyMat = own(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthTest: true, depthWrite: false }));
    skyMat.positionNode = positionLocal.add(cameraPosition);
    // Keep the sky behind the scenery even when the camera's far plane is inside the dome.
    skyMat.vertexNode = (modelViewProjection as THREE.Node<'vec4'>).xyww;
    skyMat.colorNode = vec4(
      createNightTrainSkyColor({
        skyHeading, moonSky: moonSkyUniform, terrainMist, horizonGlow, forestTex,
        ridgeHamlets, ridgeLayout, ridgeFacades, ridgeFinishes, ridgeWindowBrightness,
      }),
      1,
    );
    const sky = new THREE.Mesh(own(new THREE.SphereGeometry(420, 32, 16)), skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = 2;

    const ground = new THREE.Mesh(own(new THREE.PlaneGeometry(720, 720).rotateX(-Math.PI / 2)), own(new THREE.MeshBasicNodeMaterial()));
    ground.position.y = GROUND_Y;
    const hamlets = createHamlets();
    hamlets.update(0, 0, 0, ctrl);
    ctx.scene.add(ground, sky, hamlets.group);
    disposers.push(hamlets.dispose);

    // 3 parallax layers of instanced vector tree silhouettes (Plane, top-down `+` Cross, or Y-Billboarded; 3 draw calls total)
    const treeAtlasRgba = extractTreeAtlasRgba(treeAtlasImg);
    const treeAtlasTex: THREE.Texture = treeAtlasRgba
      ? own(new THREE.DataTexture(treeAtlasRgba.data, treeAtlasRgba.width, treeAtlasRgba.height, THREE.RGBAFormat, THREE.UnsignedByteType))
      : treeAtlasImg
        ? own(new THREE.Texture(treeAtlasImg))
        : own(new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1, THREE.RGBAFormat));
    const hasTreeAtlas = Boolean(treeAtlasRgba || treeAtlasImg);
    treeAtlasTex.flipY = false;
    treeAtlasTex.wrapS = THREE.ClampToEdgeWrapping;
    treeAtlasTex.wrapT = THREE.ClampToEdgeWrapping;
    treeAtlasTex.minFilter = hasTreeAtlas ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    treeAtlasTex.magFilter = THREE.LinearFilter;
    treeAtlasTex.generateMipmaps = hasTreeAtlas;
    if (hasTreeAtlas) treeAtlasTex.anisotropy = 4;
    treeAtlasTex.colorSpace = THREE.NoColorSpace;
    treeAtlasTex.needsUpdate = true;

    const crossTreeGeo = own(createCrossTreeGeometry());
    const layerCardUpdaters: ((density: number) => number)[] = [];
    const shadowLayerInputs: TreeShadowLayerInput[] = [];

    for (const layer of FOREST_LAYERS) {
      const maxCards = MAX_LAYER_CARDS[layer.id];
      const posArr = new Float32Array(maxCards * 4);
      const sizeArr = new Float32Array(maxCards * 4);
      const tileArr = new Float32Array(maxCards * 2);
      const posAttr = new THREE.InstancedBufferAttribute(posArr, 4);
      const sizeAttr = new THREE.InstancedBufferAttribute(sizeArr, 4);
      const tileAttr = new THREE.InstancedBufferAttribute(tileArr, 2);
      shadowLayerInputs.push({ layer, posAttr, sizeAttr, tileAttr });

      const treePos = instancedBufferAttribute(posAttr) as unknown as ReturnType<typeof vec4>;   // [baseS, side, latJitter, crossYaw]
      const treeSize = instancedBufferAttribute(sizeAttr) as unknown as ReturnType<typeof vec4>; // [cellW, cellH, trunkU, flipX]
      const treeTile = instancedBufferAttribute(tileAttr) as unknown as ReturnType<typeof vec2>; // [col, row]
      const quadIdx = attribute('aQuad', 'float');
      const isSecondQuad = quadIdx.greaterThan(0.5);

      const layerLatNode = layer.id === 0 ? ribbonLayerX.x : layer.id === 1 ? ribbonLayerX.y : ribbonLayerX.z;
      const travelTileL = layer.id === 0 ? travelTiles.x : layer.id === 1 ? travelTiles.y : travelTiles.z;
      const tileSpan = float(layer.period * LAYER_TILE_REPS[layer.id]);
      const anchorZ = trackCurve.y;
      const k = trackCurve.x;

      // Wrap each tiled tree's arc position smoothly into [-tileSpan/2, +tileSpan/2] centered on the player's car
      const rawS = treePos.x.add(travelTileL).sub(anchorZ);
      const sLocal = rawS.sub(floor(rawS.div(tileSpan).add(0.5)).mul(tileSpan));

      // Place tree base along the exact same circular track arc as the rails & articulated cars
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
      const center = vec3(
        cx.add(lat.mul(cosT)),
        float(GROUND_Y - 0.15),
        cz.sub(lat.mul(sinT)),
      );

      // Local curved-track tangent T and outward normal R; cross `+` rotates (T, R) by seeded yaw, billboard faces camera horizontally
      const T = vec3(sinT, 0, cosT);
      const R = vec3(cosT, 0, sinT.negate());
      const cosY = cos(treePos.w);
      const sinY = sin(treePos.w);
      const axis0 = T.mul(cosY).add(R.mul(sinY));
      const axis1 = T.mul(sinY.negate()).add(R.mul(cosY));
      const toCamX = cameraPosition.x.sub(center.x);
      const toCamZ = cameraPosition.z.sub(center.z);
      const toCamLen = toCamX.mul(toCamX).add(toCamZ.mul(toCamZ)).sqrt().max(1e-4);
      const billAxis = vec3(toCamZ.negate().div(toCamLen), 0, toCamX.div(toCamLen));

      const isCross = treeMode.greaterThan(0.5).and(treeMode.lessThan(1.5));
      const isBill = treeMode.greaterThan(1.5);
      const inRange = sLocal.abs().lessThan(treeRange);
      const baseScale = isSecondQuad.select(isCross.select(float(1), float(0)), float(1));
      const cardScale = inRange.select(baseScale, float(0));
      const crossAxis = isSecondQuad.select(axis1, axis0);
      const axis = isBill.select(billAxis, isCross.select(crossAxis, T));

      // Pivot both quads of a `+` cross directly through the tree's true trunk pixel (`trunkU`)
      const flipEff = isSecondQuad.select(treeSize.w.negate(), treeSize.w);
      const isFlipped = flipEff.lessThan(0.0);
      const pivotU = isFlipped.select(float(1).sub(treeSize.z), treeSize.z);
      const dxNorm = uv().x.sub(pivotU);

      const mat = own(new THREE.MeshBasicNodeMaterial({
        side: THREE.DoubleSide,
        depthWrite: true,
      }));
      mat.positionNode = center
        .add(axis.mul(dxNorm.mul(treeSize.x).mul(cardScale)))
        .add(vec3(0, positionLocal.y.mul(treeSize.y).mul(cardScale), 0));

      // Unified camera-distance mist matching `nt_ground` and distant ridge so far trees are never lighter than the ground
      const fogCol = vec3(0.0035, 0.0060, 0.0135).mul(float(0.15).add(terrainMist.mul(1.85)));
      const treeFogAmt = smoothstep(45.0, 250.0, toCamLen).mul(float(0.20).add(terrainMist.mul(0.75)));
      const treeColVar = varying(mix(vec3(0.0004, 0.0006, 0.0012), fogCol, treeFogAmt));

      // Fade cleanly across the outer 28% of controllable `treeRange` and guard mipmap cell borders
      const endFadeVar = varying(float(1).sub(smoothstep(treeRange.mul(0.72), treeRange, sLocal.abs())));
      const cellU = isFlipped.select(float(1).sub(uv().x), uv().x);
      const cellV = float(1).sub(uv().y);
      const atlasUv = vec2(
        treeTile.x.add(clamp(cellU, 0.004, 0.996)).div(ATLAS_COLS),
        treeTile.y.add(clamp(cellV, 0.004, 0.996)).div(ATLAS_ROWS),
      );
      const alpha = texture(treeAtlasTex, atlasUv).a;
      const edgeGuard = float(1).sub(smoothstep(0.985, 0.998, uv().y))
        .mul(float(1).sub(smoothstep(0.986, 0.998, uv().x)))
        .mul(smoothstep(0.002, 0.014, uv().x));
      mat.colorNode = treeColVar;
      mat.opacityNode = alpha.mul(edgeGuard).mul(endFadeVar);
      // Screen-space coverage keeps subpixel leaves and the range fade while solid foliage owns its depth.
      mat.alphaTestNode = interleavedGradientNoise(screenCoordinate.xy);

      const mesh = own(new THREE.InstancedMesh(crossTreeGeo, mat, maxCards));
      mesh.frustumCulled = false;

      for (let i = 0; i < maxCards; i++) mesh.setMatrixAt(i, identityMat);
      mesh.instanceMatrix.needsUpdate = true;

      const updateLayerCards = (density: number) => {
        const count = fillLayerCardBuffers(layer, density, posArr, sizeArr, tileArr);
        mesh.count = count;
        posAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        tileAttr.needsUpdate = true;
        return count;
      };
      layerCardUpdaters.push(updateLayerCards);
      ctx.scene.add(mesh);
    }

    const groundShadows = own(createGroundTreeShadows({
      layers: shadowLayerInputs,
      treeAtlasTex,
      groundMoon,
      terrainOpt,
      warmCol,
      travelGround,
      travelTiles,
      trackCurve,
      ribbonLayerX,
      treeRange,
    }));
    ctx.scene.add(groundShadows.group);
    const syncAllTreeLayers = (density: number) => {
      for (let i = 0; i < layerCardUpdaters.length; i++) {
        groundShadows.setLayerCount(FOREST_LAYERS[i].id, layerCardUpdaters[i](density));
      }
    };
    syncAllTreeLayers(bakedDensity);
    (ground.material as THREE.MeshBasicNodeMaterial).colorNode = vec4(
      call(groundFn)({
        p: positionWorld, cam: cameraPosition, moon: groundMoon, travel: travelGround,
        trackCurve, terrainOpt, warmCol, treeVis: float(1),
      }),
      1,
    );

    rebuildTreeCards = syncAllTreeLayers;

    // ---- three.js lights for the players: warm cabin pendant + dappled passing moonlight through the windows
    const fill = own(new THREE.HemisphereLight('#6f5842', '#17131a', 0.65));
    const cabin = own(new THREE.PointLight('#ffb571', 3.4, 7, 1.6));
    cabin.position.set(0, 2.9, SPAWN[2] - 3);
    const moonPlayerLight = own(new THREE.PointLight('#b4d2ff', 0, 16, 1.4));
    ctx.scene.add(fill, cabin, moonPlayerLight);

    // ---- the run: cars wind through valley bends, moon pivots across the windows, layered silhouettes parallax & chop the beams
    let travel = 0;
    let previewAnchorZ = 0;
    let frame = 0;
    const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const tmpInvQuat = new THREE.Quaternion();
    const tmpMoonVec = new THREE.Vector3();
    const tmpExtTarget = new THREE.Vector3();

    ctx.onUpdate((dt, elapsed) => {
      const step = Math.min(dt, 0.1);
      const ds = step * LAMP.speed;
      travel += ds;

      const player = ctx.player;
      const px = player ? player.position.x : 0;
      const pz = player?.position.z ?? previewAnchorZ;

      // Evaluate coupled 3-car valley curve & Podcat-style per-car suspension motion anchored to the player's car.
      const motion = evaluateTrainMotion(travel, elapsed, pz);
      const anchorZ = motion.anchorU * CAR_PITCH;
      skyHeading.value = motion.heading;
      trackCurve.value.set(motion.curvature, anchorZ);
      hamlets.update(travel, motion.curvature, anchorZ, ctrl);

      // Exact moon direction in room coordinates (matches the live moon elevation in sky.ts)
      const moonRoom = moonDirInRoom(motion.heading, currentMoonSky);
      const moonSurf = BASE_MOON_SURF * ctrl.moonBeamBrightness;
      groundMoon.value.set(moonRoom[0], moonRoom[1], moonRoom[2], moonSurf);

      // Live cabin dimness & per-fixture flicker bounds (each pendant, sconce, gangway & lantern flickers independently in WGSL)
      const activeBump = railBumpAt(travel - motion.anchorU * CAR_PITCH);
      const baseWarm = 1 - ctrl.dimness;

      const wrapPos = (v: number, p: number) => ((v % p) + p) % p;
      const t0 = wrapPos(travel, FOREST_LAYERS[0].period);
      const t1 = wrapPos(travel, FOREST_LAYERS[1].period);
      const t2 = wrapPos(travel, FOREST_LAYERS[2].period);
      travelLayers.value.set(t0, t1, t2, 0);
      travelTiles.value.set(
        wrapPos(travel, FOREST_LAYERS[0].period * LAYER_TILE_REPS[0]),
        wrapPos(travel, FOREST_LAYERS[1].period * LAYER_TILE_REPS[1]),
        wrapPos(travel, FOREST_LAYERS[2].period * LAYER_TILE_REPS[2]),
        0,
      );
      misc.value.set(elapsed, baseWarm, ctrl.flickerMin, ctrl.flickerMax);
      travelGround.value = travel % 520;
      frame = (frame + 1) % 64;
      haze.value.y = frame;
      haze.value.w = elapsed;

      // Place each car & transform room moon direction into that car's exact local frame (so roll/yaw tilts the shafts!)
      for (let i = 0; i < 3; i++) {
        const c = motion.cars[i];
        const g = carGroups[i];
        g.position.set(c.x, c.y, c.z);
        g.rotation.set(c.pitch, c.yaw, c.roll);
        tmpInvQuat.setFromEuler(tmpEuler.set(c.pitch, c.yaw, c.roll, 'YXZ')).invert();
        tmpMoonVec.set(moonRoom[0], moonRoom[1], moonRoom[2]).applyQuaternion(tmpInvQuat);
        carMoonVecs[i].set(tmpMoonVec.x, tmpMoonVec.y, tmpMoonVec.z, moonSurf);
      }
      for (let i = 0; i < 2; i++) {
        const gp = motion.gangways[i];
        const g = gangwayGroups[i];
        g.position.set(gp.x, gp.y, gp.z);
        g.rotation.set(gp.pitch, gp.yaw, gp.roll);
        tmpInvQuat.setFromEuler(tmpEuler.set(gp.pitch, gp.yaw, gp.roll, 'YXZ')).invert();
        tmpMoonVec.set(moonRoom[0], moonRoom[1], moonRoom[2]).applyQuaternion(tmpInvQuat);
        gangMoonVecs[i].set(tmpMoonVec.x, tmpMoonVec.y, tmpMoonVec.z, moonSurf);
      }

      // Optional external train camera vantage (orbits the curving 3-car consist; drag to orbit, scroll to zoom)
      if (player && ctrl.cameraView !== 'inside') {
        const focusCar = ctrl.cameraView === 'ahead' ? motion.cars[0] : motion.cars[1];
        tmpExtTarget.set(focusCar.x, 1.55, focusCar.z);
        const cp = Math.cos(extOrbit.pitch);
        const sp = Math.sin(extOrbit.pitch);
        const camX = tmpExtTarget.x + cp * Math.sin(extOrbit.yaw) * extOrbit.dist;
        const camY = Math.max(GROUND_Y + 1.1, tmpExtTarget.y + sp * extOrbit.dist);
        const camZ = tmpExtTarget.z + cp * Math.cos(extOrbit.yaw) * extOrbit.dist;
        player.camera.position.set(camX, camY, camZ);
        player.camera.lookAt(tmpExtTarget);
        player.camera.updateMatrixWorld();
      }

      // Keep the 720×720 ground plane centered beneath the active camera so exterior zoom never sees a plane edge
      if (player) {
        ground.position.x = player.camera.position.x;
        ground.position.z = player.camera.position.z;
      }

      // Player avatar lights: warm pendant (seeded to the nearest bay's independent flicker) + dappled silver moonlight
      const { car, zl } = carLocal(pz);
      const bayZ = car * CAR_PITCH + bayCentre(nearestBay(zl).k);
      const bayFlicker = evaluateLampFlicker(elapsed, ctrl.flickerMin, ctrl.flickerMax, activeBump, bayZ * 0.37 + 1.1);
      cabin.position.z = bayZ;
      cabin.color.setRGB(warmCol.value.x, warmCol.value.y, warmCol.value.z);
      cabin.intensity = 4.4 * baseWarm * bayFlicker;
      fill.intensity = 0.25 + 0.50 * baseWarm * (0.5 * (ctrl.flickerMin + ctrl.flickerMax));
      const pSample: [number, number, number] = [px, 1.15, pz];
      const moonVis = moonWindowVis(pSample, moonRoom)
        * forestTransmittance(pSample, moonRoom, travel, forestLayerX.value.x, forestLayerX.value.y, forestPixels);
      moonPlayerLight.position.set(px + moonRoom[0] * 6, 1.15 + moonRoom[1] * 6, pz + moonRoom[2] * 6);
      moonPlayerLight.intensity = moonVis * 26 * ctrl.moonBeamBrightness;
    });

    for (const end of [-1, 1] as const) {
      ctx.customizeRouteGate?.(end > 0 ? 'entrance' : 'exit', gate => {
        const door = createTrainDoor(gate, carGroups[end + 1], end, () => {
          previewAnchorZ = end * CAR_PITCH;
        });
        ctx.onUpdate(door.sync);
        return door.handle;
      });
    }

    const middleCarInverse = uniform(new THREE.Matrix4()).onRenderUpdate((_, self) =>
      self.value.copy(carGroups[1].matrixWorld).invert());
    const middleMoon = uniform(carMoonVecs[1]);
    const bookPosition = middleCarInverse.mul(vec4(positionWorld, 1)).xyz;
    mountWindowSeats(ctx, carGroups, () => ctrl.cameraView === 'inside', (albedo, foil) => {
      const material = new THREE.MeshBasicNodeMaterial();
      material.colorNode = call(bookLightFn)({
        p: bookPosition, n: normalize(middleCarInverse.mul(vec4(normalWorld, 0)).xyz),
        v: normalize(middleCarInverse.mul(vec4(cameraPosition.sub(positionWorld), 0)).xyz),
        alb: albedo, foil, moon: middleMoon, misc, warmCol, travelLayers,
        layerX: forestLayerX, forestTex: forestTexNode, forestSmp: forestSmpNode,
      });
      return material;
    });

    ctx.onActivate(() => {
      if (!TRAIN_TUNING_ENABLED) return;
      const unmountPanel = mountTrainControls();
      if (typeof window === 'undefined') return unmountPanel;

      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      const clampVal = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

      const onPointerDown = (e: PointerEvent) => {
        if (ctrl.cameraView === 'inside' || e.button !== 0) return;
        const target = e.target as HTMLElement | null;
        if (!target || target.tagName !== 'CANVAS') return;
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
      };
      const onPointerMove = (e: PointerEvent) => {
        if (ctrl.cameraView === 'inside') return;
        const locked = typeof document !== 'undefined' && Boolean(document.pointerLockElement);
        if (!dragging && !locked) return;
        const dx = locked ? e.movementX : e.clientX - lastX;
        const dy = locked ? e.movementY : e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        extOrbit.yaw -= dx * 0.0055;
        extOrbit.pitch = clampVal(extOrbit.pitch + dy * 0.0045, -0.05, 1.38);
      };
      const onPointerUp = () => { dragging = false; };
      const onWheel = (e: WheelEvent) => {
        if (ctrl.cameraView === 'inside') return;
        const target = e.target as HTMLElement | null;
        if (!target || target.tagName !== 'CANVAS') return;
        e.preventDefault();
        extOrbit.dist = clampVal(extOrbit.dist * (1 + Math.sign(e.deltaY) * 0.09), 9, 65);
      };

      window.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
      window.addEventListener('wheel', onWheel, { passive: false });

      return () => {
        unmountPanel();
        window.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('wheel', onWheel);
      };
    });
  },
});
