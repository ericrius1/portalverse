import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { defineRoom } from '@portalverse/core/portal/defineRoom';
import { seededRandom } from '@portalverse/core/rooms/kit';
import {
  createGpuRainMaterial,
  createInstancedHoloKoiMaterial,
  createStaticSkyMaterial,
  createWaypointBeaconMaterial,
  createWetStreetMaterial,
} from './shaders';
import {
  buildNeoTokyoCorner,
  createNeonRainEnvTexture,
  createResourceBag,
  disposeBlenderAssets,
  loadBlenderAssets,
} from './city';
import { buildStreetLife, type TalkableNpc } from './characters';
import { CharacterInstancePool } from './characterPool';
import {
  buildInstancedGltfGroup,
  createGltfInstanceCollector,
  mergeStaticMeshesInGroup,
} from './perfBatch';
import { createSignAtlas } from './signAtlas';
import { createNeoTokyoAudio, createNeoTokyoHud, type NeoTokyoAudio, type NeoTokyoHud } from './audioHud';
import {
  ANALOG_SHOP_POS,
  APEX_SPIRE_Y,
  APEX_VAULT_POS,
  BOUNDARY_RESPAWN_POS,
  BUS_STOP_POS,
  CONBINI_POS,
  DESERT_WELL_POS,
  EASTER_EGGS,
  FLOOR_2_Y,
  FLOOR_3_Y,
  MEGACITY_WALK_BOUNDS,
  NOODLE_BAR_POS,
  PENTHOUSE_POS,
  PENTHOUSE_Y,
  ROSE_SHRINE_SKYBRIDGE_POS,
  ROSE_SHRINE_SUMMIT_POS,
  SIT_SPOTS,
  SKY_EXPRESS_POS,
  SKY_STATION_POS,
  SPIRE_CENTER,
  SPIRE_FLOORS,
  STAR_POSTBOX_POS,
  SUB_1_Y,
  SUB_2_Y,
  SUB_CISTERN_POS,
  SUB_STATION_POS,
  SUB_TURBINE_VALVE_POS,
  SYNTH_BUSKER_POS,
  TAKOYAKI_CART_POS,
  TROLLEY_TRACK_Z,
  WOVEN_THREAD_PATH,
  computePlayerBoundaryFactor,
  createStationCollider,
  stationHeight,
  type SitSpot,
} from './terrain';
import {
  computeDissolveFactors,
  createTrolleyState,
  getShopSchedule,
  sampleWorldCycle,
  stepTrolley,
  trolleyStatusLabel,
  type ShopId,
} from './worldState';
import { detectIPhoneMode } from './iphoneMode';
import { createCityPbrMaterials } from './pbrMaterials';
import { buildInteriorsAndLivingCity } from './interiors';
import { buildOuterCityAndStaticSpire } from './skySpire';
import { buildLittlePrinceAndTraffic } from './littlePrinceAndTraffic';
import { buildCityDetailsAndVignettes } from './cityDetails';
import { buildExpandedCityDistricts } from './cityDistricts';
import { buildUnderhiveAndCanopy } from './underhiveAndCanopy';
import { buildMegaCityAndTransit } from './megaCityAndTransit';
import { Sector9StoryEngine, type StoryTriggerEvent } from './storyEngine';
import type { NarrativeProgress } from './simsEngine';

/**
 * SECTOR 9 RAIN CORNER — NEO-TOKYO × ASTEROID B-612 (`doug-cassette-station`)
 * A dense, living Blade Runner / GTA-style miniature Neo-Tokyo city woven with poetic
 * inspirations from The Little Prince under a dead-channel static sky of 500 million stars:
 * - Full day/night cycle & dynamic rain (downpours, drizzle, and eerie static-sky star breaks)
 * - Offline-baked PBR concrete, riveted steel, cedar wood & living apartment window atlases
 * - White Dragon open-air noodle counter, 12 walk-in shops, 2F sky-bridges & 7-biome Static Spire
 * - Multi-layer street & aerial Cyber-Taxi Spinner traffic, scooters & boardable Electro-Punk Trolley
 * - The Little Prince landmarks: Glass Bell-Jar Rose Shrines, Golden Desert Fox (Renard-B612),
 *   Lamplighter K-612, floating Asteroid B-612 planetoid, Aviator's Biplane & Drawing #1/#2 art
 * - 11 hidden Blade Runner, Neo-Tokyo & Little Prince secrets & reactive Sims AI dialogue
 */
export default defineRoom('doug-cassette-station', {
  async mount(ctx) {
    const root = new THREE.Group();
    root.name = 'neo-tokyo-corner-root';
    ctx.scene.add(root);

    // Unlock Y < 0 (Sub-1 & Sub-2 Underhive) AND expand walk/flight envelope 3× wider & 5× higher!
    ctx.allowFalling({ respawnBelow: -24 });
    ctx.setWalkBounds({ ...MEGACITY_WALK_BOUNDS });

    const fogColorNight = new THREE.Color('#05070c');
    const fogColorDay = new THREE.Color('#191413');
    const fogColorSub = new THREE.Color('#030508');
    const fogColorTmp = new THREE.Color('#05070c');
    ctx.scene.background = new THREE.Color('#05070c');
    const fog = new THREE.FogExp2('#05070c', 0.018);
    ctx.scene.fog = fog;
    const trolleyState = createTrolleyState(9);
    let prevTrolleyX = trolleyState.x;
    let ridingTrolley = false;
    let seatedInTrolley = false;
    let trolleySeatOffsetX = 0;
    let trolleySeatOffsetZ = 0.72;
    let boardedNoticeShown = false;
    let seatedSpot: SitSpot | null = null;
    let sitLockGrace = 0;

    // Terrain height includes the elevated 0.22m cabin deck inside the boardable Electro-Punk Trolley
    // (strictly guarded to street height fromY > -0.8 so underground tunnels beneath the tracks stay isolated!)
    ctx.setTerrainHeight((x, z, fromY) => {
      const base = stationHeight(x, z, fromY);
      if (
        (fromY === undefined || (fromY > -0.8 && fromY < 1.8)) &&
        trolleyState.phase !== 'OFFSCREEN' &&
        Math.abs(x - trolleyState.x) < 4.25 &&
        Math.abs(z - TROLLEY_TRACK_Z) < 1.2
      ) {
        return Math.max(base, 0.22);
      }
      return base;
    });

    const res = createResourceBag();
    const rand = seededRandom(204909);
    const perf = detectIPhoneMode();

    // Neon-Rain IBL Environment Map (half-res on iPhone Safari to save 75% VRAM!)
    const envTex = res.tex(createNeonRainEnvTexture(perf));
    ctx.scene.environment = envTex;

    // Offline-baked seamless PBR material pack (gritty weathered concrete, rust-iron, steel, wood & facade)
    const pbr = createCityPbrMaterials(res, perf);

    // Load all 8 sculpted Blender PBR hero GLB assets in parallel
    const blenderAssets = await loadBlenderAssets();
    await ctx.breathe();

    // Moody Blade Runner noir lighting (low ambient fill so sodium lamps & wet puddles carve sharp contrast!)
    const hemi = new THREE.HemisphereLight('#4b6c88', '#1c1412', 0.44);
    const keyLight = new THREE.DirectionalLight('#7ea2bd', 0.52);
    keyLight.position.set(-22, 36, -24);
    const neonBounce = new THREE.DirectionalLight('#d97736', 0.46);
    neonBounce.position.set(18, 14, 16);
    root.add(hemi, keyLight, neonBounce);

    // Fog-exempt Dead-Channel Static Sky Dome behind wispy rain clouds & 500M golden stars
    // Expanded to R = 440 m so the entire 3× wider & 5× higher (225 m) megacity sits cleanly inside!
    const sky = createStaticSkyMaterial();
    res.mat(sky.material);
    const [skyW, skyH] = perf.skySegments;
    const skyDome = new THREE.Mesh(res.geo(new THREE.SphereGeometry(440, skyW, skyH)), sky.material);
    skyDome.name = 'static-sky-dome';
    skyDome.renderOrder = 2;
    skyDome.matrixAutoUpdate = false;
    skyDome.updateMatrix();
    root.add(skyDome);

    await ctx.breathe();

    // Shared high-craft Texture Atlas (1 single 2048²/1024² texture + 1 merged TSL neon draw call for ~100 signs!)
    const signAtlas = createSignAtlas(res, { size: perf.isIPhone ? 1024 : 2048 });
    // Shared GLB instance collector so all repeated Blender models render in ONE InstancedMesh group per model!
    const gltfCollector = createGltfInstanceCollector();
    // Shared GPU-instanced character rig pool (~500+ character draws -> ~18 instanced draws!)
    const characterPool = new CharacterInstancePool(blenderAssets.human.scene, res);

    // Unified Zone-Pooled PointLight Rig (ALWAYS max 3 PointLights on desktop / 2 on iPhone — zero shader recompiles!)
    const zoneLight0 = new THREE.PointLight('#ff8c38', 22, 26, 1.45);
    const zoneLight1 = new THREE.PointLight('#ffa95c', 18, 28, 1.4);
    const zoneLight2 = perf.isIPhone ? null : new THREE.PointLight('#14b8a6', 15, 24, 1.45);
    zoneLight0.position.set(NOODLE_BAR_POS.x + 2.4, 2.7, NOODLE_BAR_POS.z);
    zoneLight1.position.set(0, 6.2, 0);
    root.add(zoneLight0, zoneLight1);
    if (zoneLight2) {
      zoneLight2.position.set(BUS_STOP_POS.x, 2.8, BUS_STOP_POS.z + 1.2);
      root.add(zoneLight2);
    }

    // Wet Neo-Tokyo asphalt, crosswalks, neon puddles, dual vehicle light pools & raindrop rings
    const street = createWetStreetMaterial();
    res.mat(street.material);

    const cityGroup = new THREE.Group();
    cityGroup.name = 'sector-9-corner-core';
    root.add(cityGroup);

    const city = await buildNeoTokyoCorner(cityGroup, res, blenderAssets, street.material, perf, pbr, signAtlas, gltfCollector);
    const interiors = await buildInteriorsAndLivingCity(root, res, city.solids, perf, pbr, signAtlas);
    await ctx.breathe();
    const skySpire = await buildOuterCityAndStaticSpire(root, res, blenderAssets, city.solids, perf, pbr, signAtlas, gltfCollector, characterPool);
    await ctx.breathe();
    const princeAndTraffic = await buildLittlePrinceAndTraffic(root, res, blenderAssets, pbr, city.solids, perf, characterPool);
    await ctx.breathe();
    const cityDetails = await buildCityDetailsAndVignettes(root, res, blenderAssets, pbr, city.solids, perf, signAtlas);
    await ctx.breathe();
    const cityDistricts = await buildExpandedCityDistricts(root, res, blenderAssets, pbr, city.solids, perf, signAtlas, gltfCollector);
    await ctx.breathe();
    const underhive = await buildUnderhiveAndCanopy(root, res, blenderAssets, pbr, city.solids, perf, signAtlas, gltfCollector);
    await ctx.breathe();
    const megaTransit = await buildMegaCityAndTransit(root, res, city.solids, perf, pbr, signAtlas, gltfCollector);
    await ctx.breathe();

    // Active GTA-style Storyline Waypoint Pillar (1 single lightweight shader draw call!)
    const waypointBeacon = createWaypointBeaconMaterial('#facc15');
    res.mat(waypointBeacon.material);
    const waypointGeo = res.geo(new THREE.CylinderGeometry(0.55, 0.95, 22, 12, 1, true));
    waypointGeo.translate(0, 11, 0);
    const waypointMesh = new THREE.Mesh(waypointGeo, waypointBeacon.material);
    waypointMesh.name = 'story-waypoint-beacon';
    root.add(waypointMesh);

    // Emit ONE consolidated GPU InstancedMesh batch per repeated Blender GLB across the entire megacity!
    if (gltfCollector.tower.length > 0) {
      root.add(buildInstancedGltfGroup(blenderAssets.tower.scene, gltfCollector.tower, 'city-instanced-towers', 1.35));
    }
    if (gltfCollector.hiveTenement.length > 0) {
      root.add(buildInstancedGltfGroup(blenderAssets.hiveTenement.scene, gltfCollector.hiveTenement, 'city-instanced-tenements', 1.3));
    }
    if (gltfCollector.pipeGantry.length > 0) {
      root.add(buildInstancedGltfGroup(blenderAssets.pipeGantry.scene, gltfCollector.pipeGantry, 'city-instanced-gantries', 1.25));
    }
    if (gltfCollector.utilityCluster.length > 0) {
      root.add(buildInstancedGltfGroup(blenderAssets.utilityCluster.scene, gltfCollector.utilityCluster, 'city-instanced-utilities', 1.3));
    }
    if (gltfCollector.streetKiosk.length > 0) {
      root.add(buildInstancedGltfGroup(blenderAssets.streetKiosk.scene, gltfCollector.streetKiosk, 'city-instanced-kiosks', 1.35));
    }

    // Batch remaining static corner-core meshes (4 corner shops, bus stop, rails, streetlamps) with vertex-color folding!
    const cityCoreSkipObjs = new Set<THREE.Object3D>([
      city.trolley.group,
      city.opticsDrone,
      city.mainCrtScreen,
      city.playerNoodleBowl,
      ...city.holoOptics,
      ...city.vendingDrinkHolos,
      ...city.easterEggVisuals.map(e => e.group),
    ]);
    const cityCoreSkipMats = new Set<THREE.Material>([
      street.material,
      signAtlas.material,
      city.shopSignMats.noodles,
      city.shopSignMats.optics,
      city.shopSignMats.analog,
      city.shopSignMats.conbini,
      ...city.trafficLights.flatMap(t => [t.red, t.green]),
    ]);
    mergeStaticMeshesInGroup(cityGroup, res, {
      skipObjects: cityCoreSkipObjs,
      skipMaterials: cityCoreSkipMats,
      foldSolidColors: true,
    });

    // Paint the single high-craft Texture Atlas asynchronously (with breathe() between tiles) & merge ALL static signs into 1 draw call!
    await signAtlas.finalizeAsync(() => ctx.breathe());

    // Double-Sided Nested 3D Wireframe Polygon Cage that glitches around the player at Block 32
    // (visible in BOTH first-person AND third-person!)
    const playerDematMat = res.mat(new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      wireframe: true,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    const playerDematOuterMat = res.mat(new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      wireframe: true,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    const playerDematShell = new THREE.Group();
    const dematInner = new THREE.Mesh(res.geo(new THREE.IcosahedronGeometry(1.75, 2)), playerDematMat);
    const dematOuter = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(2.45, 1)), playerDematOuterMat);
    playerDematShell.add(dematInner, dematOuter);
    playerDematShell.visible = false;
    root.add(playerDematShell);

    let dematFlash = 0;
    const storyEngine = new Sector9StoryEngine();
    let prevHeatStars = 0;
    const visitedLandmarks = new Set<string>();

    // Idle Book-Wander Mode ("turning pages of a book" along WOVEN_THREAD_PATH via holdPosition!)
    let bookWanderActive = false;
    let releaseBookWander: ((easeSeconds?: number) => void) | null = null;
    let bookWanderProgress = 0;
    let bookWanderLookYawOffset = 0;
    let bookWanderLookPitchOffset = 0;
    let lastBookWaypointIdx = -1;
    let idleSeconds = 0;
    let lastIdleX = 0;
    let lastIdleY = 0;
    let lastIdleZ = 0;
    const wanderLookTarget = new THREE.Vector3();

    const fireStoryTrigger = (ev: StoryTriggerEvent) => {
      const beforeStars = storyEngine.getHeatStars();
      const banner = storyEngine.recordTrigger(ev);
      const afterStars = storyEngine.getHeatStars();
      if (afterStars > beforeStars) {
        activeAudio?.playWantedAlert();
      }
      if (banner) {
        activeAudio?.playMissionPassed();
        activeHud?.showMissionBanner(banner);
      }
    };

    const stopBookWander = (easeSeconds = 0.65) => {
      if (!bookWanderActive) return;
      bookWanderActive = false;
      const rel = releaseBookWander;
      releaseBookWander = null;
      lastBookWaypointIdx = -1;
      bookWanderLookYawOffset = 0;
      bookWanderLookPitchOffset = 0;
      idleSeconds = 0;
      activeHud?.setBookWanderPage(null);
      rel?.(easeSeconds);
    };

    const startBookWander = (reasonToast?: string) => {
      const p = ctx.player;
      if (!p || bookWanderActive) return;
      seatedSpot = null;
      seatedInTrolley = false;
      bookWanderActive = true;
      bookWanderLookYawOffset = 0;
      bookWanderLookPitchOffset = 0;
      lastBookWaypointIdx = -1;
      // Pick closest Woven Thread chapter as starting page
      let nearestIdx = 0;
      let nearestDist = Infinity;
      for (let i = 0; i < WOVEN_THREAD_PATH.length; i++) {
        const w = WOVEN_THREAD_PATH[i];
        const d = Math.hypot(p.position.x - w.x, p.position.y - w.y, p.position.z - w.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestIdx = i;
        }
      }
      bookWanderProgress = nearestIdx / WOVEN_THREAD_PATH.length;
      releaseBookWander = p.holdPosition(
        [p.position.x, p.position.y, p.position.z],
        0,
        (yawDelta, pitchDelta) => {
          bookWanderLookYawOffset += yawDelta;
          bookWanderLookPitchOffset = Math.max(-0.55, Math.min(0.55, bookWanderLookPitchOffset + pitchDelta));
        },
        () => {
          bookWanderActive = false;
          releaseBookWander = null;
          activeHud?.setBookWanderPage(null);
        },
      );
      activeAudio?.playPageTurn();
      if (reasonToast) activeHud?.showToast(reasonToast);
    };

    const narrative: NarrativeProgress = {
      orderedNoodles: false,
      visitedLoft: false,
      pulsedRooftopSignal: false,
      teleportedFromBoundary: false,
      tendedRose: false,
      foxTameStage: 0,
      secretsFound: 0,
    };

    ctx.setCollider(createStationCollider(city.solids.boxes, city.solids.cylinders, {
      onBoundaryTeleport: () => {
        dematFlash = 1.0;
        ridingTrolley = false;
        seatedInTrolley = false;
        seatedSpot = null;
        narrative.teleportedFromBoundary = true;
        fireStoryTrigger('boundary-warp');
        activeAudio?.playDematerializeWarp();
        activeHud?.showToast('⬡ BLOCK 32 BOUNDARY — Dematerialized into polygons & re-constructed at Sector 9!');
      },
      overrideMove: (from, to, radius) => {
        const moveDist = Math.hypot(to[0] - from[0], to[2] - from[2]);

        // 1. Seated on any scenic balcony bench, noodle stool, or rooftop cushion
        if (seatedSpot) {
          if (sitLockGrace <= 0 && moveDist > 0.14) {
            seatedSpot = null;
            return null;
          }
          return [seatedSpot.x, seatedSpot.z];
        }

        // 2. Riding inside the moving Electro-Punk Trolley!
        if (ridingTrolley) {
          // Hit the western polygon boundary while riding -> ZAP back to Sector 9 crosswalk!
          if (trolleyState.phase === 'OFFSCREEN' || trolleyState.x <= -32.0) {
            ridingTrolley = false;
            seatedInTrolley = false;
            dematFlash = 1.0;
            narrative.teleportedFromBoundary = true;
            activeAudio?.playDematerializeWarp();
            activeHud?.showToast('⚡ TROLLEY CROSSED BLOCK 32 — Faded to polygons & zapped back to Sector 9!');
            return [BOUNDARY_RESPAWN_POS[0], BOUNDARY_RESPAWN_POS[1]];
          }
          if (seatedInTrolley) {
            if (sitLockGrace <= 0 && moveDist > 0.16 && trolleyState.phase === 'BOARDING') {
              seatedInTrolley = false;
            } else {
              return [trolleyState.x + trolleySeatOffsetX, TROLLEY_TRACK_Z + trolleySeatOffsetZ];
            }
          }
          // Carry standing passenger cleanly along with the moving streetcar inside its cabin walls!
          const stepX = to[0] - from[0];
          const stepZ = to[2] - from[2];
          const carriedX = from[0] + (trolleyState.x - prevTrolleyX) + stepX;
          const carriedZ = from[2] + stepZ;
          const localX = Math.max(-3.2, Math.min(3.85, carriedX - trolleyState.x));
          const localZ = Math.max(-0.86, Math.min(0.86, carriedZ - TROLLEY_TRACK_Z));
          return [trolleyState.x + localX, TROLLEY_TRACK_Z + localZ];
        }

        // 3. Boarding & exterior cabin collision while the Electro-Punk Trolley is stopped at Sector 9!
        if (trolleyState.phase === 'BOARDING' && to[1] < 2.6) {
          const lxFrom = from[0] - trolleyState.x;
          const lzFrom = from[2] - TROLLEY_TRACK_Z;
          const lxTo = to[0] - trolleyState.x;
          const lzTo = to[2] - TROLLEY_TRACK_Z;
          const insideFrom = Math.abs(lxFrom) < 4.15 && Math.abs(lzFrom) < 1.18;
          const inOpenDoorway = trolleyState.doorOpen > 0.35 && Math.abs(lxTo) < 1.08 && lzTo < -0.5;
          if (insideFrom && !inOpenDoorway) {
            // Keep passenger inside trolley walls unless exiting through the open North sliding doorway!
            const clampedX = Math.max(-3.2, Math.min(3.85, lxTo));
            const clampedZ = Math.max(-0.88, Math.min(0.88, lzTo));
            return [trolleyState.x + clampedX, TROLLEY_TRACK_Z + clampedZ];
          }
          // Prevent walking through solid South/East/West walls of the stopped trolley from outside
          if (!insideFrom && !inOpenDoorway && Math.abs(lxTo) < 4.35 + radius && Math.abs(lzTo) < 1.28 + radius) {
            if (Math.abs(lzFrom) >= 1.22) {
              return [to[0], TROLLEY_TRACK_Z + Math.sign(lzFrom) * (1.28 + radius)];
            }
            return [trolleyState.x + Math.sign(lxFrom || 1) * (4.35 + radius), to[2]];
          }
        }

        return null;
      },
    }));

    await ctx.breathe();

    // Living street population: shopkeepers, diners, commuters, future-punks, bio-hybrids, scooters & Little Prince cast
    const streetLife = buildStreetLife(root, res, blenderAssets, perf, characterPool);
    characterPool.finalize();
    root.add(characterPool.group);
    const allNpcs: TalkableNpc[] = [...streetLife.npcs, ...skySpire.npcs, ...princeAndTraffic.npcs];

    const isNearRoseShrine = (px: number, py: number, pz: number): boolean =>
      Math.hypot(px - ROSE_SHRINE_SKYBRIDGE_POS.x, (py - ROSE_SHRINE_SKYBRIDGE_POS.y) * 1.4, pz - ROSE_SHRINE_SKYBRIDGE_POS.z) < 2.6 ||
      Math.hypot(px - ROSE_SHRINE_SUMMIT_POS.x, (py - ROSE_SHRINE_SUMMIT_POS.y) * 1.4, pz - ROSE_SHRINE_SUMMIT_POS.z) < 2.6;

    // Floating Holographic Koi drifting high between the Neo-Tokyo corner towers (1 SINGLE InstancedMesh draw call!)
    const koiBodyRaw = new THREE.SphereGeometry(0.24, perf.isIPhone ? 7 : 10, perf.isIPhone ? 6 : 8);
    koiBodyRaw.scale(0.65, 0.85, 2.3);
    const koiTailRaw = new THREE.ConeGeometry(0.32, 0.62, 5);
    koiTailRaw.rotateX(Math.PI / 2);
    koiTailRaw.scale(0.22, 1.1, 1);
    koiTailRaw.translate(0, 0, -0.68);
    const koiBodyNI = koiBodyRaw.toNonIndexed();
    const koiTailNI = koiTailRaw.toNonIndexed();
    koiBodyRaw.dispose();
    koiTailRaw.dispose();
    const koiMergedGeo = res.geo(mergeGeometries([koiBodyNI, koiTailNI], false) ?? koiBodyNI);
    koiBodyNI.dispose();
    koiTailNI.dispose();

    const koiCols = ['#22d3ee', '#fb7185', '#fde047', '#5eead4', '#f472b6'];
    const koiCount = perf.koiCount;
    const koiColorArr = new Float32Array(koiCount * 3);
    const koiPhaseArr = new Float32Array(koiCount);
    const koiColorTmp = new THREE.Color();
    const kois = Array.from({ length: koiCount }, (_, i) => {
      koiColorTmp.set(koiCols[i % koiCols.length]);
      koiColorArr[i * 3] = koiColorTmp.r;
      koiColorArr[i * 3 + 1] = koiColorTmp.g;
      koiColorArr[i * 3 + 2] = koiColorTmp.b;
      koiPhaseArr[i] = i * 1.15;
      return {
        scale: 0.95 + rand() * 0.65,
        cx: (rand() - 0.5) * 6,
        cz: -14 + i * 4.6,
        y: 6.2 + rand() * 5.2,
        rx: 4.5 + rand() * 4.5,
        rz: 5.5 + rand() * 5.5,
        speed: 0.2 + rand() * 0.16,
        phase: rand() * Math.PI * 2,
        dir: i % 2 === 0 ? 1 : -1,
      };
    });
    koiMergedGeo.setAttribute('aKoiColor', new THREE.InstancedBufferAttribute(koiColorArr, 3));
    koiMergedGeo.setAttribute('aKoiPhase', new THREE.InstancedBufferAttribute(koiPhaseArr, 1));
    const koiInstMat = res.mat(createInstancedHoloKoiMaterial());
    const koiInstMesh = new THREE.InstancedMesh(koiMergedGeo, koiInstMat, koiCount);
    koiInstMesh.frustumCulled = false;
    root.add(koiInstMesh);

    // 100% GPU-Animated Neon Rain Streaks (900 on Desktop / 340 on iPhone — 0.00 ms CPU per frame!)
    const RAIN_COUNT = perf.isIPhone ? 340 : 900;
    const rainGeo = res.geo(new THREE.PlaneGeometry(0.022, 0.92));
    const rainSeeds = new Float32Array(RAIN_COUNT * 4);
    for (let i = 0; i < RAIN_COUNT; i++) {
      rainSeeds[i * 4] = (rand() - 0.5) * 44;
      rainSeeds[i * 4 + 1] = (rand() - 0.5) * 68;
      rainSeeds[i * 4 + 2] = 10.5 + rand() * 4.8;
      rainSeeds[i * 4 + 3] = rand();
    }
    rainGeo.setAttribute('aRainSeed', new THREE.InstancedBufferAttribute(rainSeeds, 4));
    const gpuRain = createGpuRainMaterial();
    res.mat(gpuRain.material);
    const rainMesh = new THREE.InstancedMesh(rainGeo, gpuRain.material, RAIN_COUNT);
    rainMesh.frustumCulled = false;
    rainMesh.matrixAutoUpdate = false;
    const rainIdMat = new THREE.Matrix4();
    const rainRotMat = new THREE.Matrix4();
    for (let i = 0; i < RAIN_COUNT; i++) {
      // Crossed vertical planes so rain streaks catch the camera from every look direction
      rainRotMat.makeRotationY((i & 1) ? Math.PI * 0.5 : 0);
      rainMesh.setMatrixAt(i, rainIdMat.copy(rainRotMat));
    }
    rainMesh.instanceMatrix.needsUpdate = true;
    rainMesh.updateMatrix();
    root.add(rainMesh);

    // Runtime simulation state (strictly instance-local!)
    const foundEggs = new Set<string>();
    const npcLineIndex = new Map<string, number>();
    let activeNpc: TalkableNpc | null = null;
    let activeAudio: NeoTokyoAudio | null = null;
    let activeHud: NeoTokyoHud | null = null;

    let crtChannel = 1;
    let crtCooldown = 0;
    let vendingCooldown = 0;
    let vendingGlowTimer = 0;
    let noodleCooldown = 0;
    let prevStepX = 0;
    let prevStepZ = 0;
    let stepAccum = 0;
    let lastBusSignText = '';
    let lastElapsed = 0;
    let timeOffsetSec = 0;
    let weatherOverride: 'auto' | 'downpour' | 'static' = 'auto';
    let ecoSaver = false;
    let rainFrameTick = 0;
    let fpsAccum = 0;
    let fpsFrames = 0;
    let liveFps = 0;
    const dummy = new THREE.Object3D();

    const findNearestSitSpot = (px: number, py: number, pz: number): SitSpot | null => {
      let best: SitSpot | null = null;
      let bestD = 2.4;
      for (const s of SIT_SPOTS) {
        const d = Math.hypot(px - s.x, (py - s.y) * 1.5, pz - s.z);
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
      return best;
    };

    const isInsideTrolleyCabin = (px: number, py: number, pz: number): boolean =>
      trolleyState.phase !== 'OFFSCREEN' &&
      py < 1.8 &&
      Math.abs(px - trolleyState.x) < 4.15 &&
      Math.abs(pz - TROLLEY_TRACK_Z) < 1.18;

    const triggerTalkOrInteract = () => {
      activeAudio?.unlock();
      // Stand up if already seated!
      if (seatedSpot) {
        seatedSpot = null;
        activeHud?.showToast('Stood up.');
        return;
      }
      if (seatedInTrolley && trolleyState.phase === 'BOARDING') {
        seatedInTrolley = false;
        activeHud?.showToast('Stood up inside the Electro-Punk Trolley.');
        return;
      }
      if (activeNpc) {
        if (activeNpc.id === 'renard-b612') {
          const { stage } = princeAndTraffic.triggerFoxTame();
          narrative.foxTameStage = stage;
          fireStoryTrigger('fox-tame');
          npcLineIndex.set(activeNpc.id, stage);
          if (stage >= 2) {
            activeAudio?.playStarBells();
            activeHud?.showToast('🦊 RENARD-B612 TAMED! "What is essential is invisible to the eyes."');
          } else {
            activeAudio?.playFoxChime();
            activeHud?.showToast(`🦊 Renard-B612 edges a little closer... (${stage}/2)`);
          }
          return;
        }
        const cur = npcLineIndex.get(activeNpc.id) ?? 0;
        npcLineIndex.set(activeNpc.id, (cur + 1) % activeNpc.lines.length);
        activeAudio?.playDialogueBlip();
        return;
      }
      const playerPos = ctx.player?.position;
      if (!playerPos) return;
      // Tend the Rose of Asteroid B-612 under glass (2F Sky-Bridge or Cloud Nine 7F Summit)!
      if (isNearRoseShrine(playerPos.x, playerPos.y, playerPos.z)) {
        const msg = princeAndTraffic.triggerTendRose();
        narrative.tendedRose = true;
        fireStoryTrigger('rose-tend');
        activeAudio?.playStarBells();
        activeHud?.showToast(msg);
        return;
      }
      // Dial the B-612 Alley Payphone Booth!
      if (playerPos.y < 2.2 && Math.hypot(playerPos.x - -6.0, playerPos.z - 19.6) < 2.6) {
        activeAudio?.playStarBells();
        activeHud?.showToast('☎️ DIALED ASTEROID B-612 — 500 million tiny golden bells laugh softly through the rain static...');
        return;
      }
      // Draw starlight water from the Little Prince's Luminous Desert Well!
      if (playerPos.y < 2.2 && Math.hypot(playerPos.x - DESERT_WELL_POS.x, playerPos.z - DESERT_WELL_POS.z) < 2.6) {
        const msg = cityDetails.triggerDrawWellWater();
        fireStoryTrigger('desert-well');
        activeAudio?.playStarBells();
        activeHud?.showToast(msg);
        return;
      }
      // Order sizzling street takoyaki at the South Avenue Yatai Cart!
      if (playerPos.y < 2.2 && Math.hypot(playerPos.x - TAKOYAKI_CART_POS.x, playerPos.z - TAKOYAKI_CART_POS.z) < 2.7) {
        const msg = cityDistricts.triggerTakoyakiOrder();
        fireStoryTrigger('takoyaki-order');
        activeAudio?.playVendingJingle();
        activeHud?.showToast(msg);
        return;
      }
      // Tip the North Avenue Midnight Synth-Busker & boost holographic EQ bars!
      if (playerPos.y < 2.2 && Math.hypot(playerPos.x - SYNTH_BUSKER_POS.x, playerPos.z - SYNTH_BUSKER_POS.z) < 2.7) {
        const msg = cityDistricts.triggerBuskerTip();
        fireStoryTrigger('busker-tip');
        activeAudio?.playStarBells();
        activeHud?.showToast(msg);
        return;
      }
      // Drop a postcard into the B-612 Star-Mail Postbox & Flower Stand!
      if (playerPos.y < 2.2 && Math.hypot(playerPos.x - STAR_POSTBOX_POS.x, playerPos.z - STAR_POSTBOX_POS.z) < 2.7) {
        const msg = cityDistricts.triggerStarMail();
        fireStoryTrigger('star-mail');
        activeAudio?.playStarBells();
        activeHud?.showToast(msg);
        return;
      }
      // Listen to the Sub-1 Underhive B-612 Subterranean Cistern Aquifer!
      if (Math.abs(playerPos.y - SUB_CISTERN_POS.y) < 1.8 && Math.hypot(playerPos.x - SUB_CISTERN_POS.x, playerPos.z - SUB_CISTERN_POS.z) < 3.0) {
        const msg = underhive.triggerCisternListen();
        fireStoryTrigger('cistern-listen');
        activeAudio?.playStarBells();
        activeHud?.showToast(msg);
        return;
      }
      // Vent pressure on the Sub-2 Deep Geothermal Turbine Valve!
      if (Math.abs(playerPos.y - SUB_TURBINE_VALVE_POS.y) < 1.8 && Math.hypot(playerPos.x - SUB_TURBINE_VALVE_POS.x, playerPos.z - SUB_TURBINE_VALVE_POS.z) < 2.8) {
        const msg = underhive.triggerSumpValve();
        fireStoryTrigger('sump-valve');
        activeAudio?.playDematerializeWarp();
        activeHud?.showToast(msg);
        return;
      }
      // Sit inside the Electro-Punk Trolley & ride away!
      if (isInsideTrolleyCabin(playerPos.x, playerPos.y, playerPos.z)) {
        seatedInTrolley = true;
        sitLockGrace = 0.45;
        trolleySeatOffsetX = Math.max(-2.6, Math.min(2.6, playerPos.x - trolleyState.x));
        trolleySeatOffsetZ = playerPos.z >= TROLLEY_TRACK_Z ? 0.78 : -0.78;
        activeAudio?.playTrolleyBell();
        activeHud?.showToast('🪑 Seated on Line 09 Electro-Punk Trolley — Hold tight for departure toward Block 32!');
        return;
      }
      // Sit on any nearby balcony bench, stool, sofa, or Cloud Nine rooftop cushion!
      const nearSeat = findNearestSitSpot(playerPos.x, playerPos.y, playerPos.z);
      if (nearSeat) {
        seatedSpot = nearSeat;
        sitLockGrace = 0.45;
        activeAudio?.playDialogueBlip();
        activeHud?.showToast(`🪑 Seated at ${nearSeat.name} — Look around & enjoy the view! Move or press [T] to stand.`);
        return;
      }
      // 7th-Floor Cloud Nine Summit Rooftop Fire-Pit -> Ultra-Chill Vibe!
      if (playerPos.y > SPIRE_FLOORS[6] - 1.5 && Math.hypot(playerPos.x - SPIRE_CENTER.x, playerPos.z - SPIRE_CENTER.z) < 6.5) {
        skySpire.triggerRooftopChill();
        fireStoryTrigger('cloud-nine-chill');
        activeAudio?.playStarBells();
        activeHud?.showToast('☁️ CLOUD NINE ROOFTOP — Warm embers drift toward Asteroid B-612 & the laughing stars.');
        return;
      }
      // 1st-Floor Lucky Static Casino -> Spin Neon Slots & Jackpot Wheel!
      if (playerPos.y < 2.5 && Math.hypot(playerPos.x - SPIRE_CENTER.x, playerPos.z - SPIRE_CENTER.z) < 5.5) {
        const msg = skySpire.triggerCasinoSpin();
        fireStoryTrigger('casino-spin');
        activeAudio?.playVendingJingle();
        activeHud?.showToast(msg);
        return;
      }
      // 3rd-Floor Rooftop Pirate Broadcast Console -> Pulse the Static Sky!
      if (playerPos.y > FLOOR_3_Y - 1.2 && Math.hypot(playerPos.x - -10.2, playerPos.z - -12.8) < 3.6) {
        interiors.triggerSignalPulse();
        narrative.pulsedRooftopSignal = true;
        fireStoryTrigger('pirate-radio');
        activeAudio?.playSignalPulse();
        activeHud?.showToast('📡 PIRATE TX 88.4 MHz — Rain parts across Sector 9! Look up at the golden star-bells!');
        return;
      }
      // 2nd-Floor Deckard's Rain Loft Esper Photo Terminal
      if (playerPos.y > FLOOR_2_Y - 1.0 && playerPos.y < FLOOR_3_Y - 1.0 && Math.hypot(playerPos.x - -10.2, playerPos.z - -13.9) < 3.4) {
        fireStoryTrigger('esper-scan');
        activeAudio?.playCrtClick();
        activeHud?.showToast('🔍 ESPER SCAN: "Enhance 224 to 176... Polygon seam confirmed at Block 32."');
        return;
      }
      if (playerPos.y < 2.2 && Math.hypot(playerPos.x - (NOODLE_BAR_POS.x + 2.6), playerPos.z - NOODLE_BAR_POS.z) < 3.6) {
        city.playerNoodleBowl.visible = true;
        narrative.orderedNoodles = true;
        fireStoryTrigger('noodle-order');
        activeAudio?.playNoodleOrder();
        activeHud?.showToast('Chef Kenta slides a steaming bowl of White Dragon miso onto the counter!');
      } else if (playerPos.y < 2.2 && Math.hypot(playerPos.x - ANALOG_SHOP_POS.x, playerPos.z - ANALOG_SHOP_POS.z) < 4.2) {
        crtChannel = (crtChannel + 1) % city.crtTextures.length;
        const m = city.mainCrtScreen.material as THREE.MeshBasicMaterial;
        m.map = city.crtTextures[crtChannel];
        m.needsUpdate = true;
        fireStoryTrigger('analog-crt');
        activeAudio?.playCrtClick();
        activeHud?.showToast(`Analog Ghost CRT tuned to Channel ${crtChannel + 1}`);
      } else if (playerPos.y < 2.2 && Math.hypot(playerPos.x - CONBINI_POS.x, playerPos.z - CONBINI_POS.z) < 4.2) {
        vendingGlowTimer = 4.4;
        activeAudio?.playVendingJingle();
        activeHud?.showToast('Gekko 24H dispenses a glowing holographic drink!');
      }
    };

    const redrawBusSign = (label: string, clockLabel: string, weather: string) => {
      const key = `${label}|${clockLabel}|${weather}`;
      if (key === lastBusSignText) return;
      lastBusSignText = key;
      const c2d = city.busSignCanvas.getContext('2d');
      if (!c2d) return;
      c2d.fillStyle = '#070d1c';
      c2d.fillRect(0, 0, 512, 192);
      c2d.strokeStyle = '#22d3ee';
      c2d.lineWidth = 6;
      c2d.strokeRect(6, 6, 500, 180);
      c2d.fillStyle = '#5eead4';
      c2d.font = 'bold 26px monospace';
      c2d.fillText('LINE 09 • ELECTRO-TROLLEY', 24, 46);
      c2d.fillStyle = label === 'BOARDING NOW' ? '#fb7185' : '#fde047';
      c2d.font = 'bold 42px monospace';
      c2d.fillText(label, 24, 108);
      c2d.fillStyle = '#94a3b8';
      c2d.font = '20px monospace';
      c2d.fillText(`${clockLabel}  •  ${weather}  •  STOP: SECTOR 09`, 24, 158);
      city.busSignTex.needsUpdate = true;
    };

    // Active-only audio, sleek Neo-Tokyo HUD, iPhone controls & [F] NPC dialogue cycling
    ctx.onActivate(() => {
      activeAudio = createNeoTokyoAudio();
      activeHud = createNeoTokyoHud({
        iphoneMode: perf.isIPhone,
        touchControls: perf.enableTouchControls,
        onTalk: triggerTalkOrInteract,
        onToggleWeather: () => {
          activeAudio?.unlock();
          weatherOverride = weatherOverride === 'auto' ? 'static' : weatherOverride === 'static' ? 'downpour' : 'auto';
          const label = weatherOverride === 'static' ? '📺 Static' : weatherOverride === 'downpour' ? '🌧️ Rain' : '🌧️ Auto';
          activeHud?.showToast(
            weatherOverride === 'static'
              ? 'Rain clouds parted — look up at the dead-channel static sky!'
              : weatherOverride === 'downpour'
                ? 'Acid rain downpour locked on!'
                : 'Dynamic weather cycle resumed.',
          );
          return label;
        },
        onShiftTime: () => {
          activeAudio?.unlock();
          timeOffsetSec += 40;
          const preview = sampleWorldCycle(lastElapsed + timeOffsetSec);
          activeHud?.showToast(`Shifted Sector 9 clock to ${preview.period.replace('_', ' ')} (${preview.clockLabel})`);
          return preview.period === 'HAZY_DAY'
            ? '☀️ Day'
            : preview.period === 'MIDNIGHT'
              ? '🌙 Night'
              : preview.period === 'DUSK'
                ? '🌆 Dusk'
                : '🌅 Dawn';
        },
        onToggleEco: () => {
          activeAudio?.unlock();
          ecoSaver = !ecoSaver;
          activeHud?.showToast(
            ecoSaver
              ? 'iPhone Eco Saver ON — half rain particle load for max battery.'
              : 'iPhone 17e Balanced Mode restored.',
          );
          return ecoSaver;
        },
        onCycleMission: () => {
          activeAudio?.unlock();
          const next = storyEngine.cycleStoryline();
          activeAudio?.playDialogueBlip();
          activeHud?.showToast(`📜 Switched storyline → ${next.name}: ${next.tagline}`);
        },
        onToggleBookWander: () => {
          activeAudio?.unlock();
          if (bookWanderActive) {
            stopBookWander(0.55);
            activeHud?.showToast('📖 Chronicle Wander paused — you have control.');
          } else {
            startBookWander('📖 CHRONICLE WANDER — Turning pages along the Woven Thread...');
          }
        },
      });

      if (perf.isIPhone) {
        activeHud.showToast('⚡ iPhone Performant Mode active • Left stick: Move · Drag: Look · Tap right buttons');
      }

      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        idleSeconds = 0;

        if (bookWanderActive) {
          if (
            e.code === 'KeyB' ||
            e.code === 'Escape' ||
            e.code === 'KeyW' ||
            e.code === 'KeyA' ||
            e.code === 'KeyS' ||
            e.code === 'KeyD' ||
            e.code === 'ArrowUp' ||
            e.code === 'ArrowDown' ||
            e.code === 'ArrowLeft' ||
            e.code === 'ArrowRight' ||
            e.code === 'Space'
          ) {
            stopBookWander(0.55);
            activeHud?.showToast('📖 Returned from Chronicle Wander.');
            return;
          }
        }

        if (e.repeat) return;
        if (e.code === 'KeyT') {
          triggerTalkOrInteract();
        } else if (e.code === 'KeyM') {
          activeAudio?.unlock();
          const next = storyEngine.cycleStoryline();
          activeAudio?.playDialogueBlip();
          activeHud?.showToast(`📜 Storyline: ${next.name} — ${next.tagline}`);
        } else if (e.code === 'KeyB') {
          activeAudio?.unlock();
          startBookWander('📖 CHRONICLE WANDER — Turning pages along the Woven Thread (press any key to resume)');
        }
      };
      window.addEventListener('keydown', onKeyDown);

      return () => {
        stopBookWander(0);
        window.removeEventListener('keydown', onKeyDown);
        activeAudio?.dispose();
        activeAudio = null;
        activeHud?.dispose();
        activeHud = null;
      };
    });

    const update = (dt: number, elapsed: number) => {
      const safeDt = Math.min(dt, 0.1);
      lastElapsed = elapsed;
      const playerPos = ctx.player?.position ?? null;

      if (perf.isIPhone && dt > 0 && dt < 0.5) {
        fpsAccum += dt;
        fpsFrames++;
        if (fpsAccum >= 0.75) {
          liveFps = Math.min(120, Math.round(fpsFrames / fpsAccum));
          fpsAccum = 0;
          fpsFrames = 0;
        }
      }

      // 1. Sample Day/Night Cycle & Dynamic Rain / Static Sky (with iPhone toggles & 3F Pirate Signal Pulse!)
      const rawCycle = sampleWorldCycle(elapsed + timeOffsetSec);
      const signalPulse = interiors.getSignalPulse01();
      const baseCycle = weatherOverride === 'auto'
        ? rawCycle
        : weatherOverride === 'static'
          ? { ...rawCycle, weather: 'STATIC_BREAK' as const, rainIntensity: 0.04, staticReveal: 0.96 }
          : { ...rawCycle, weather: 'DOWNPOUR' as const, rainIntensity: 0.96, staticReveal: 0.28 };
      const cycle = signalPulse > 0.05
        ? {
            ...baseCycle,
            weather: 'STATIC_BREAK' as const,
            rainIntensity: baseCycle.rainIntensity * (1 - signalPulse * 0.92),
            staticReveal: Math.min(1, baseCycle.staticReveal + signalPulse * 0.75),
          }
        : baseCycle;
      sky.uDaylight.value = cycle.daylight;
      sky.uRain.value = cycle.rainIntensity;
      sky.uStaticReveal.value = cycle.staticReveal;
      street.uRain.value = cycle.rainIntensity;
      street.uDaylight.value = cycle.daylight;
      signAtlas.uDaylight.value = cycle.daylight;

      const underground = playerPos !== null && playerPos.y < -1.5;
      if (underground) {
        fog.color.copy(fogColorSub);
        fog.density = 0.028 + perf.fogDensityBoost;
        hemi.intensity = 0.24;
        keyLight.intensity = 0.16;
      } else {
        fogColorTmp.copy(fogColorNight).lerp(fogColorDay, cycle.daylight * 0.72);
        fog.color.copy(fogColorTmp);
        // Altitude-aware fog: moody Blade Runner smog at street level, thinning cleanly at high altitude
        // so the 3× wider & 5× higher (225m) arcology skyline, subways & hover-cars shine crisply!
        const altClear = playerPos ? Math.max(0, Math.min(1, (playerPos.y - 18) / 95)) : 0;
        const streetFog = 0.0145 + perf.fogDensityBoost + cycle.rainIntensity * 0.0075;
        fog.density = streetFog * (1 - altClear * 0.78) + 0.0024 * altClear;
        hemi.intensity = 0.36 + cycle.daylight * 0.24 + altClear * 0.14;
        keyLight.intensity = 0.40 + cycle.daylight * 0.34 + altClear * 0.18;
      }
      activeAudio?.setRainLevel(underground ? cycle.rainIntensity * 0.22 : cycle.rainIntensity);

      // Modulate shop neon sign brightness subtly by shop schedule
      const shopIds: ShopId[] = ['noodles', 'optics', 'analog', 'conbini'];
      for (const sid of shopIds) {
        const sched = getShopSchedule(sid, cycle.period);
        const lum = Math.min(1, 0.72 + sched.signIntensity * 0.24);
        city.shopSignMats[sid].color.setRGB(lum, lum, lum);
      }

      // 2. Step Boardable Electro-Punk Trolley running PERPENDICULAR (East -> West along X) + Polygon Dissolve!
      prevTrolleyX = trolleyState.x;
      if (sitLockGrace > 0) sitLockGrace = Math.max(0, sitLockGrace - safeDt);
      stepTrolley(trolleyState, safeDt);
      city.trolley.group.position.set(trolleyState.x, 0, TROLLEY_TRACK_Z);
      if (city.trolley.doorLeft) city.trolley.doorLeft.position.x = -0.60 - trolleyState.doorOpen * 1.18;
      if (city.trolley.doorRight) city.trolley.doorRight.position.x = 0.60 + trolleyState.doorOpen * 1.18;

      if (trolleyState.arrivedEvent) {
        boardedNoticeShown = false;
      }
      if (playerPos && trolleyState.phase === 'BOARDING' && isInsideTrolleyCabin(playerPos.x, playerPos.y, playerPos.z)) {
        if (!boardedNoticeShown) {
          boardedNoticeShown = true;
          activeHud?.showToast('🚋 Inside Line 09 Electro-Punk Trolley! Press [T] / tap 🪑 Sit to ride away!');
        }
      }
      if (trolleyState.departedEvent && playerPos && (seatedInTrolley || isInsideTrolleyCabin(playerPos.x, playerPos.y, playerPos.z))) {
        ridingTrolley = true;
        fireStoryTrigger('trolley-ride');
        activeAudio?.playTrolleyBell();
        activeHud?.showToast('🚋 Doors locked! Riding Line 09 Westward toward the Block 32 Polygon Boundary...');
      }
      if (trolleyState.phase === 'OFFSCREEN') {
        ridingTrolley = false;
        seatedInTrolley = false;
      }

      const trolleyDissolve = trolleyState.phase === 'OFFSCREEN'
        ? { solidOpacity: 0, wireOpacity: 0, visible: false }
        : computeDissolveFactors(trolleyState.x);
      city.trolley.applyDissolve(trolleyDissolve);

      // Electric pantograph crackle sparks while trolley is moving!
      const sparkMat = city.trolley.sparkMesh.material as THREE.MeshBasicMaterial;
      const sparkFlash = trolleyState.speed > 0.5 && Math.sin(elapsed * 37.0) > 0.72;
      sparkMat.opacity = sparkFlash ? 0.92 : 0;
      city.trolley.sparkMesh.rotation.y = elapsed * 14;

      if (trolleyState.arrivedEvent) {
        activeAudio?.playTrolleyBell();
        activeHud?.showToast('Line 09 Electro-Punk Trolley boarding at the Sector 9 stop!');
      }
      redrawBusSign(trolleyStatusLabel(trolleyState), cycle.clockLabel, cycle.weather.replace('_', ' '));

      // Crosswalk traffic light alternating phase every 10s (drives both signals & Cyber-Taxi yielding!)
      const greenPhase = Math.floor(elapsed / 10) % 2 === 0;
      for (const tl of city.trafficLights) {
        tl.green.emissiveIntensity = greenPhase ? 2.1 : 0.12;
        tl.red.emissiveIntensity = greenPhase ? 0.12 : 2.1;
      }

      // 3. Street Life, Interiors, Static Spire, Cyber-Taxis & Underhive (throttled in preview & underground!)
      const pY = ctx.player ? ctx.player.position.y : 0;
      const inUnderground = pY < -2.2;
      const isPreview = !ctx.player;
      if (!isPreview || rainFrameTick % 4 === 0) {
        const effDt = isPreview ? Math.min(safeDt * 4, 0.1) : safeDt;
        if (!inUnderground || rainFrameTick % 2 === 0) {
          streetLife.update(effDt, elapsed, cycle, trolleyState);
          interiors.update(effDt, elapsed);
          princeAndTraffic.update(effDt, elapsed, cycle, trolleyState, greenPhase);
          cityDetails.update(effDt, elapsed);
          cityDistricts.update(effDt, elapsed);
        }
        skySpire.update(effDt, elapsed, pY);
        underhive.update(effDt, elapsed);
        const { subwayArrived } = megaTransit.update(effDt, elapsed, pY);
        if (subwayArrived && !isPreview && playerPos) {
          if (subwayArrived.id === 'U-01' && playerPos.y < -1.0) {
            activeAudio?.playSubwayRumble();
            activeHud?.showToast('🚇 LINE U-01 UNDERGROUND MAGLEV arriving at Sector 9 Sub-1 Platform!');
          } else if (subwayArrived.id === 'M-02' && playerPos.y > 12 && playerPos.y < 32) {
            activeAudio?.playSubwayRumble();
            activeHud?.showToast('🚝 LINE M-02 CANOPY MONORAIL gliding past Sky-Rail Station!');
          }
        }
        characterPool.syncMatrices();
      }

      // Update dual live wet-asphalt moving headlight reflection pools (Trolley + nearest Cyber-Taxi)!
      if (trolleyState.phase !== 'OFFSCREEN') {
        street.uVehiclePos.value.set(trolleyState.x - 5.2, 0, TROLLEY_TRACK_Z);
      } else {
        street.uVehiclePos.value.set(999, 0, 999);
      }
      const taxiPool = princeAndTraffic.getNearestVehiclePool();
      if (taxiPool) {
        street.uTaxiPos.value.set(taxiPool.x, 0, taxiPool.z);
      } else {
        street.uTaxiPos.value.set(999, 0, 999);
      }

      // 4. Unified Zone-Pooled 3-PointLight Rig (always max 3 lights in scene, zero shader recompiles!)
      if (isPreview) {
        zoneLight0.intensity = 14;
        zoneLight1.intensity = 10;
        if (zoneLight2) zoneLight2.intensity = 8;
      } else if (pY >= 78.0) {
        // Corporate Penthouse (115m) & Stratosphere Apex Citadel (185m) — crisp obsidian-gold & neon twilight
        const anchorY = pY >= 150 ? APEX_SPIRE_Y : PENTHOUSE_Y;
        zoneLight0.color.set('#fde047');
        zoneLight0.position.set(-21.0, anchorY + 4.2, -20.0);
        zoneLight0.intensity = 22;
        zoneLight1.color.set('#22d3ee');
        zoneLight1.position.set(-12.0, anchorY + 3.6, -15.0);
        zoneLight1.intensity = 16;
        if (zoneLight2) {
          zoneLight2.color.set('#f43f5e');
          zoneLight2.position.set(-26.0, anchorY + 4.0, -24.0);
          zoneLight2.intensity = 14;
        }
      } else if (pY >= 24.0) {
        // 7F Cloud Nine Rooftop: crackling warm fire-pit + turquoise onsen shimmer + golden starlight
        const chill = skySpire.getChillGlow();
        const y7 = SPIRE_FLOORS[6];
        zoneLight0.color.set('#ffaa4c');
        zoneLight0.position.set(SPIRE_CENTER.x, y7 + 1.8, SPIRE_CENTER.z - 0.6);
        zoneLight0.intensity = 18 + Math.sin(elapsed * 8.0) * 2.4 + chill * 3.0;
        zoneLight1.color.set('#2dd4bf');
        zoneLight1.position.set(14.6, y7 + 2.2, 18.8);
        zoneLight1.intensity = 12 + chill * 1.5;
        if (zoneLight2) {
          zoneLight2.color.set('#fde047');
          zoneLight2.position.set(SPIRE_CENTER.x - 2.6, y7 + 3.2, SPIRE_CENTER.z + 2.4);
          zoneLight2.intensity = 10;
        }
      } else if (pY <= -6.0) {
        // Sub-Level 2 Deep Geothermal Sump
        zoneLight0.color.set('#ea580c');
        zoneLight0.position.set(-2.5, SUB_2_Y + 3.1, 0);
        zoneLight0.intensity = 20;
        zoneLight1.color.set('#0d9488');
        zoneLight1.position.set(-9.5, SUB_2_Y + 3.0, 2.0);
        zoneLight1.intensity = 16;
        if (zoneLight2) {
          zoneLight2.color.set('#f59e0b');
          zoneLight2.position.set(1.2, SUB_2_Y + 2.8, -4.2);
          zoneLight2.intensity = 12;
        }
      } else if (pY < -1.5) {
        // Sub-Level 1 Underhive Tunnels & Cistern
        zoneLight0.color.set('#d97706');
        zoneLight0.position.set(0, SUB_1_Y + 3.0, 0);
        zoneLight0.intensity = 16;
        zoneLight1.color.set('#0d9488');
        zoneLight1.position.set(6.4, SUB_1_Y + 2.8, 17.8);
        zoneLight1.intensity = 15;
        if (zoneLight2) {
          zoneLight2.color.set('#c2410c');
          zoneLight2.position.set(-12.4, SUB_1_Y + 2.8, -1.0);
          zoneLight2.intensity = 14;
        }
      } else {
        // Street Level & 2F/3F Sky-Bridges
        zoneLight0.color.set('#ff8c38');
        zoneLight0.position.set(NOODLE_BAR_POS.x + 2.4, 2.7, NOODLE_BAR_POS.z);
        zoneLight0.intensity = perf.isIPhone ? 22 : 20;
        zoneLight1.color.set('#ffa95c');
        zoneLight1.position.set(0, 6.2, 0);
        zoneLight1.intensity = perf.isIPhone ? 18 : 17;
        if (zoneLight2) {
          zoneLight2.color.set('#14b8a6');
          zoneLight2.position.set(BUS_STOP_POS.x, 2.8, BUS_STOP_POS.z + 1.2);
          zoneLight2.intensity = 14;
        }
      }

      // 4B. 100% GPU-Animated Rain Streaks (0.00 ms CPU per frame!)
      rainFrameTick++;
      rainMesh.visible = !isPreview && !inUnderground && cycle.rainIntensity > 0.04;
      if (rainMesh.visible) {
        gpuRain.uRain.value = ecoSaver ? cycle.rainIntensity * 0.6 : cycle.rainIntensity;
        gpuRain.uAnchorY.value = Math.max(0, pY - 2.0);
        rainMesh.count = ecoSaver ? Math.floor(RAIN_COUNT * 0.5) : RAIN_COUNT;
      }

      // 5. Ambient Neo-Tokyo Details: Instanced Sky Koi, Holo-Optics & Mochi-X
      for (let i = 0; i < kois.length; i++) {
        const k = kois[i];
        const a = elapsed * k.speed * k.dir + k.phase;
        const kx = k.cx + Math.cos(a) * k.rx;
        const kz = k.cz + Math.sin(a) * k.rz;
        const ky = k.y + Math.sin(a * 2.0) * 0.55;
        dummy.position.set(kx, ky, kz);
        dummy.rotation.set(0, Math.atan2(-Math.sin(a) * k.rx * k.dir, Math.cos(a) * k.rz * k.dir), 0);
        dummy.scale.setScalar(k.scale);
        dummy.updateMatrix();
        koiInstMesh.setMatrixAt(i, dummy.matrix);
      }
      koiInstMesh.instanceMatrix.needsUpdate = true;
      city.holoOptics.forEach((eye, i) => {
        eye.rotation.y = -Math.PI / 2 + Math.sin(elapsed * 1.3 + i) * 0.45;
      });
      city.opticsDrone.position.y = 2.15 + Math.sin(elapsed * 2.4) * 0.22;
      city.opticsDrone.rotation.y = elapsed * 0.9;
      if (city.catMochiTail) {
        city.catMochiTail.rotation.y = 0.3 + Math.sin(elapsed * 2.6) * 0.22;
      }

      // 6. Player-Reactive Puddles, Shops, Easter Eggs & NPC Dialogue!
      street.uRippleAge.value = Math.min(10, street.uRippleAge.value + safeDt);
      crtCooldown = Math.max(0, crtCooldown - safeDt);
      vendingCooldown = Math.max(0, vendingCooldown - safeDt);
      vendingGlowTimer = Math.max(0, vendingGlowTimer - safeDt);
      noodleCooldown = Math.max(0, noodleCooldown - safeDt);

      if (dematFlash > 0) dematFlash = Math.max(0, dematFlash - safeDt * 0.95);

      if (playerPos) {
        street.uPlayerPos.value.copy(playerPos);
        const moved = Math.hypot(playerPos.x - prevStepX, playerPos.z - prevStepZ);
        prevStepX = playerPos.x;
        prevStepZ = playerPos.z;
        if (playerPos.y < 0.28) {
          stepAccum += moved;
          if (stepAccum > 2.2) {
            stepAccum = 0;
            street.uRippleOrigin.value.set(playerPos.x, playerPos.z);
            street.uRippleAge.value = 0;
            activeAudio?.playPuddleStep();
          }
        }

        // Track narrative discovery when player climbs up to Deckard's 2F Rain Loft!
        if (!narrative.visitedLoft && playerPos.y > FLOOR_2_Y - 0.6 && playerPos.x < -5.8 && playerPos.z < -7.2) {
          narrative.visitedLoft = true;
          activeHud?.showToast('Entered Deckard\'s 2nd-Floor Rain Loft — inspect the Esper Terminal or climb to 3F Roof!');
        }

        // Block 32 Boundary Polygon Dematerialization Visuals (street-level only; skyways above 8m expand 5x!)
        const boundary = computePlayerBoundaryFactor(ridingTrolley ? trolleyState.x : playerPos.x, playerPos.z, playerPos.y);
        const rideFade = ridingTrolley ? Math.max(0, Math.min(1, (-trolleyState.x - 19.5) / 11.5)) : 0;
        const effectiveDemat = Math.max(boundary.dematerialize01, rideFade);
        const shellOp = Math.max(effectiveDemat * 0.92, dematFlash * 0.9);
        playerDematShell.visible = shellOp > 0.03;
        if (playerDematShell.visible) {
          const jitter = Math.sin(elapsed * 43.0) * 0.08 * effectiveDemat;
          playerDematShell.position.set(playerPos.x + jitter, playerPos.y + 1.25, playerPos.z - jitter);
          dematInner.rotation.set(elapsed * 1.6, elapsed * 2.4, elapsed * 0.9);
          dematOuter.rotation.set(-elapsed * 1.1, -elapsed * 1.8, elapsed * 1.3);
          const sc = 1.0 + Math.sin(elapsed * 29.0) * 0.06 * effectiveDemat;
          playerDematShell.scale.setScalar(sc);
          playerDematMat.opacity = shellOp;
          playerDematOuterMat.opacity = shellOp * 0.72;
        }
        activeHud?.setDematerializeOverlay(effectiveDemat, dematFlash);

        // Order steaming noodles at White Dragon counter!
        if (noodleCooldown <= 0 && playerPos.y > -1.0 && playerPos.y < 2.0 && Math.hypot(playerPos.x - (NOODLE_BAR_POS.x + 2.6), playerPos.z - NOODLE_BAR_POS.z) < 2.2) {
          noodleCooldown = 10;
          if (!city.playerNoodleBowl.visible) {
            city.playerNoodleBowl.visible = true;
            narrative.orderedNoodles = true;
            fireStoryTrigger('noodle-order');
            activeAudio?.playNoodleOrder();
            activeHud?.showToast('Chef Kenta slides a steaming bowl of White Dragon miso onto the counter!');
          }
        }

        // Proximity storyline landmark discoveries (Subway U-01, Sky-Station 22m, Sky-Express 58m, Penthouse 115m, Apex 185m!)
        const checkLandmark = (id: string, target: { x: number; y: number; z: number }, rad: number, ev: StoryTriggerEvent, toast: string) => {
          if (!visitedLandmarks.has(id) && Math.hypot(playerPos.x - target.x, (playerPos.y - target.y) * 1.1, playerPos.z - target.z) < rad) {
            visitedLandmarks.add(id);
            fireStoryTrigger(ev);
            activeHud?.showToast(toast);
          }
        };
        checkLandmark('sub-u01', SUB_STATION_POS, 5.2, 'subway-u01-visit', '🚇 Discovered Line U-01 Subterranean Maglev Station (-4.2m)!');
        checkLandmark('sky-station', SKY_STATION_POS, 7.5, 'sky-station-visit', '🚝 Arrived at Mid-Air Canopy Monorail Station (22m)!');
        checkLandmark('sky-express', SKY_EXPRESS_POS, 8.5, 'sky-express-visit', '🚄 Reached Line S-03 Shinkansen Sky-Express Observation Deck (58m)!');
        checkLandmark('penthouse', PENTHOUSE_POS, 9.5, 'penthouse-visit', '🏙️ Arrived at Corporate Penthouse Sky-Deck (115m)!');
        checkLandmark('apex-vault', APEX_VAULT_POS, 9.5, 'apex-vault-visit', '👑 Breached Stratosphere Apex Citadel Vault (185m)!');

        // Cycle CRT monitor channel inside/outside Analog Ghost!
        if (crtCooldown <= 0 && playerPos.y > -1.0 && playerPos.y < 2.0 && Math.hypot(playerPos.x - ANALOG_SHOP_POS.x, playerPos.z - ANALOG_SHOP_POS.z) < 3.2) {
          crtCooldown = 3.5;
          crtChannel = (crtChannel + 1) % city.crtTextures.length;
          const m = city.mainCrtScreen.material as THREE.MeshBasicMaterial;
          m.map = city.crtTextures[crtChannel];
          m.needsUpdate = true;
          activeAudio?.playCrtClick();
        }

        // Dispense holographic drinks inside Gekko Mart 24H!
        if (vendingCooldown <= 0 && playerPos.y > -1.0 && playerPos.y < 2.0 && Math.hypot(playerPos.x - (CONBINI_POS.x + 1.2), playerPos.z - CONBINI_POS.z) < 3.0) {
          vendingCooldown = 5.5;
          vendingGlowTimer = 4.4;
          activeAudio?.playVendingJingle();
        }

        // Discover all 24 Hidden Blade Runner, Dwarf Fortress, GTA & Little Prince Secrets!
        for (const egg of EASTER_EGGS) {
          if (!foundEggs.has(egg.id) && Math.hypot(playerPos.x - egg.x, playerPos.y - egg.y, playerPos.z - egg.z) < 2.35) {
            foundEggs.add(egg.id);
            narrative.secretsFound = foundEggs.size;
            fireStoryTrigger('secret-found');
            storyEngine.appendPage(
              `SECRET #${foundEggs.size} / ${EASTER_EGGS.length}`,
              egg.name,
              egg.lore,
              'artifact',
              egg.color,
            );
            if (egg.id === 'b612-glass-rose' || egg.id === 'box-with-sheep' || egg.id === 'golden-scarf-note' || egg.id === 'clock-orrery-key' || egg.id === 'underhive-cistern-pearl') {
              activeAudio?.playStarBells();
            } else {
              activeAudio?.playEasterEggChime();
            }
            activeHud?.showToast(`SECRET (${foundEggs.size}/${EASTER_EGGS.length}) ${egg.name}: ${egg.lore}`);
          }
        }

        // Find nearest talkable NPC in 3D across street + all 7 Static Spire biomes + Little Prince cast!
        let nearest: TalkableNpc | null = null;
        let bestDist = 3.2;
        for (const npc of allNpcs) {
          const p = npc.getPosition();
          const d = Math.hypot(playerPos.x - p.x, (playerPos.y - p.y) * 1.4, playerPos.z - p.z);
          if (d < bestDist) {
            bestDist = d;
            nearest = npc;
          }
        }
        activeNpc = nearest;
        if (nearest) {
          const idx = npcLineIndex.get(nearest.id) ?? 0;
          const lineText = nearest.getLine
            ? nearest.getLine(cycle, narrative, idx)
            : nearest.lines[idx];
          activeHud?.setDialogue(
            nearest,
            nearest.getRoutine(cycle, trolleyState),
            lineText,
            idx,
            nearest.lines.length,
          );
          activeHud?.setNearbyInteractLabel(nearest.id === 'renard-b612' ? '🦊 Tame Fox' : `💬 ${nearest.name}`);
        } else {
          activeHud?.setDialogue(null, '', '', 0, 0);
          const nearSeat = findNearestSitSpot(playerPos.x, playerPos.y, playerPos.z);
          const onStreetLevel = playerPos.y > -1.0 && playerPos.y < 2.2;
          if (seatedSpot || (seatedInTrolley && trolleyState.phase === 'BOARDING')) {
            activeHud?.setNearbyInteractLabel('🧍 Stand');
          } else if (isNearRoseShrine(playerPos.x, playerPos.y, playerPos.z)) {
            activeHud?.setNearbyInteractLabel('🌹 Tend Rose');
          } else if (Math.abs(playerPos.y - SUB_CISTERN_POS.y) < 1.8 && Math.hypot(playerPos.x - SUB_CISTERN_POS.x, playerPos.z - SUB_CISTERN_POS.z) < 3.0) {
            activeHud?.setNearbyInteractLabel('💧 Aquifer');
          } else if (Math.abs(playerPos.y - SUB_TURBINE_VALVE_POS.y) < 1.8 && Math.hypot(playerPos.x - SUB_TURBINE_VALVE_POS.x, playerPos.z - SUB_TURBINE_VALVE_POS.z) < 2.8) {
            activeHud?.setNearbyInteractLabel('⚙️ Vent Valve');
          } else if (onStreetLevel && Math.hypot(playerPos.x - -6.0, playerPos.z - 19.6) < 2.6) {
            activeHud?.setNearbyInteractLabel('☎️ Dial B-612');
          } else if (onStreetLevel && Math.hypot(playerPos.x - DESERT_WELL_POS.x, playerPos.z - DESERT_WELL_POS.z) < 2.6) {
            activeHud?.setNearbyInteractLabel('🪣 Draw Water');
          } else if (onStreetLevel && Math.hypot(playerPos.x - TAKOYAKI_CART_POS.x, playerPos.z - TAKOYAKI_CART_POS.z) < 2.7) {
            activeHud?.setNearbyInteractLabel('🐙 Takoyaki');
          } else if (onStreetLevel && Math.hypot(playerPos.x - SYNTH_BUSKER_POS.x, playerPos.z - SYNTH_BUSKER_POS.z) < 2.7) {
            activeHud?.setNearbyInteractLabel('🎹 Tip Busker');
          } else if (onStreetLevel && Math.hypot(playerPos.x - STAR_POSTBOX_POS.x, playerPos.z - STAR_POSTBOX_POS.z) < 2.7) {
            activeHud?.setNearbyInteractLabel('📮 Mail B-612');
          } else if (isInsideTrolleyCabin(playerPos.x, playerPos.y, playerPos.z) && !seatedInTrolley) {
            activeHud?.setNearbyInteractLabel('🪑 Sit & Ride');
          } else if (nearSeat) {
            activeHud?.setNearbyInteractLabel('🪑 Sit');
          } else if (playerPos.y > SPIRE_FLOORS[6] - 1.5 && Math.hypot(playerPos.x - SPIRE_CENTER.x, playerPos.z - SPIRE_CENTER.z) < 6.5) {
            activeHud?.setNearbyInteractLabel('🔥 Chill Vibe');
          } else if (onStreetLevel && Math.hypot(playerPos.x - SPIRE_CENTER.x, playerPos.z - SPIRE_CENTER.z) < 5.5) {
            activeHud?.setNearbyInteractLabel('🎰 Spin');
          } else if (playerPos.y > FLOOR_3_Y - 1.2 && Math.hypot(playerPos.x - -10.2, playerPos.z - -12.8) < 3.6) {
            activeHud?.setNearbyInteractLabel('📡 Pulse Sky');
          } else if (playerPos.y > FLOOR_2_Y - 1.0 && playerPos.y < FLOOR_3_Y - 1.0 && Math.hypot(playerPos.x - -10.2, playerPos.z - -13.9) < 3.4) {
            activeHud?.setNearbyInteractLabel('🔍 Scan Esper');
          } else if (playerPos.y < 2.2 && Math.hypot(playerPos.x - (NOODLE_BAR_POS.x + 2.6), playerPos.z - NOODLE_BAR_POS.z) < 3.6) {
            activeHud?.setNearbyInteractLabel('🍜 Order');
          } else if (playerPos.y < 2.2 && Math.hypot(playerPos.x - ANALOG_SHOP_POS.x, playerPos.z - ANALOG_SHOP_POS.z) < 4.2) {
            activeHud?.setNearbyInteractLabel('📺 Tune CRT');
          } else if (playerPos.y < 2.2 && Math.hypot(playerPos.x - CONBINI_POS.x, playerPos.z - CONBINI_POS.z) < 4.2) {
            activeHud?.setNearbyInteractLabel('🥤 Vend');
          } else {
            activeHud?.setNearbyInteractLabel(null);
          }
        }

        // Overheard Sims NPC-to-NPC live conversation snippet when standing within 7.5m!
        const chat = streetLife.getActiveChatter();
        if (chat && !nearest && Math.hypot(playerPos.x - chat.x, playerPos.y - chat.y, playerPos.z - chat.z) < 7.5) {
          activeHud?.setOverheardChatter(chat.line);
        } else {
          activeHud?.setOverheardChatter(null);
        }
      } else {
        street.uPlayerPos.value.set(0, -100, 0);
        playerDematShell.visible = false;
        activeNpc = null;
        activeHud?.setDialogue(null, '', '', 0, 0);
        activeHud?.setOverheardChatter(null);
        activeHud?.setDematerializeOverlay(0, 0);
        activeHud?.setNearbyInteractLabel(null);
      }

      // Spin vending drink holos & pulse easter egg halos
      city.vendingDrinkHolos.forEach((h, i) => {
        h.visible = vendingGlowTimer > 0;
        if (h.visible) {
          h.rotation.y = elapsed * 2.4 + i;
          h.position.y = 0.96 + Math.sin(elapsed * 3.5 + i) * 0.08;
        }
      });
      city.easterEggVisuals.forEach((ev, i) => {
        const discovered = foundEggs.has(ev.id);
        ev.halo.scale.setScalar(discovered ? 1.4 + Math.sin(elapsed * 3.2) * 0.14 : 0.95 + Math.sin(elapsed * 2.2 + i) * 0.08);
      });

      // Step GTA Storyline + Dwarf Fortress Emergent Chronicle + Waypoint Pillar + Idle Book-Wander!
      const storyStep = storyEngine.update(safeDt);
      if (storyStep.emergentToast && !isPreview && !bookWanderActive) {
        activeHud?.showToast(storyStep.emergentToast);
      }
      if (storyStep.banner && !isPreview) {
        activeAudio?.playMissionPassed();
        activeHud?.showMissionBanner(storyStep.banner);
      }
      const curStars = storyEngine.getHeatStars();
      if (curStars > prevHeatStars && !isPreview) {
        activeAudio?.playWantedAlert();
      }
      prevHeatStars = curStars;

      const objSnap = storyEngine.getActiveSnapshot(
        playerPos ? playerPos.x : 0,
        playerPos ? playerPos.y : 0,
        playerPos ? playerPos.z : 0,
      );
      waypointMesh.visible = !objSnap.completed;
      if (waypointMesh.visible) {
        waypointMesh.position.set(objSnap.target.x, objSnap.target.y, objSnap.target.z);
        waypointBeacon.uColor.value.set(objSnap.accentColor);
      }

      // Idle Book-Wander Mode: automatically engages after 28s standing still (or anytime via [B]!)
      if (playerPos && ctx.player && !isPreview) {
        if (bookWanderActive) {
          bookWanderProgress = (bookWanderProgress + safeDt * 0.0085) % 1;
          const sample = Sector9StoryEngine.sampleWovenThread(bookWanderProgress);
          const cam = ctx.player.camera;
          cam.position.set(sample.pos[0], sample.pos[1], sample.pos[2]);
          wanderLookTarget.set(sample.lookAt[0], sample.lookAt[1], sample.lookAt[2]);
          cam.lookAt(wanderLookTarget);
          if (Math.abs(bookWanderLookYawOffset) > 1e-4 || Math.abs(bookWanderLookPitchOffset) > 1e-4) {
            cam.rotateY(bookWanderLookYawOffset);
            cam.rotateX(bookWanderLookPitchOffset);
          }
          if (sample.waypointIndex !== lastBookWaypointIdx) {
            lastBookWaypointIdx = sample.waypointIndex;
            activeAudio?.playPageTurn();
            const latest = storyEngine.pages[storyEngine.pages.length - 1];
            activeHud?.setBookWanderPage({
              pageIndex: sample.waypointIndex,
              pageTotal: WOVEN_THREAD_PATH.length,
              chapterTitle: sample.chapterTitle,
              district: sample.district,
              chronicleNote: sample.chronicleNote,
              emergentTitle: latest?.kind === 'emergent' || latest?.kind === 'artifact' ? latest.title : undefined,
              emergentBody: latest?.kind === 'emergent' || latest?.kind === 'artifact' ? latest.body : undefined,
            });
          }
        } else {
          const moved3D = Math.hypot(playerPos.x - lastIdleX, playerPos.y - lastIdleY, playerPos.z - lastIdleZ);
          lastIdleX = playerPos.x;
          lastIdleY = playerPos.y;
          lastIdleZ = playerPos.z;
          if (moved3D < 0.015 && !seatedSpot && !ridingTrolley && !activeNpc) {
            idleSeconds += safeDt;
            if (idleSeconds >= 28.0) {
              startBookWander('📖 Idle Chronicle Wander engaged — turning pages along the Woven Thread (move to resume)');
            }
          } else {
            idleSeconds = 0;
          }
        }
        activeHud?.updateMission(objSnap, bookWanderActive);
      }

      activeHud?.updateStatus(cycle, trolleyState, foundEggs.size, EASTER_EGGS.length, perf.isIPhone ? liveFps : undefined);
    };

    // Initial pose before first render
    update(0, 0);
    ctx.onUpdate(update);

    ctx.onDispose(() => {
      ctx.scene.environment = null;
      ctx.scene.remove(root);
      disposeBlenderAssets(blenderAssets);
      res.dispose();
    });
  },
});
