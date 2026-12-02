import * as THREE from 'three/webgpu';
import { defineRoom } from '@portalverse/core/portal/defineRoom';
import type { Vec3Tuple } from '@portalverse/core/types';
import {
  FALL_RESPAWN_BELOW,
  HOPPER_WALK_BOUNDS,
  WOVEN_THREAD_PATH,
  createHopperCollider,
  getDistrictName,
  sampleWovenThreadPose,
  stationHeight,
} from './terrain';
import {
  HOPPER_CYCLE_DURATION,
  createGpuTrafficAndMotesMesh,
  createHopperShaderUniforms,
  createHopperTextures,
  sampleHopperLightCycle,
  syncHopperShaderUniforms,
} from './shaders';
import { buildHopperArchitecture } from './architecture';
import { buildHopperTransitAndThread } from './transit';
import { loadHopperKit, type HopperKit } from './models';
import {
  checkSecretDiscovery,
  checkStoryStepProximity,
  consumePendingChime,
  createHopperStoryEngine,
  getActiveStoryStep,
  getActiveStoryline,
  stepStoryEngine,
  switchStoryline,
} from './storyEngine';
import { createHopperAudio, createHopperHud, type HopperAudio, type HopperHud } from './audioHud';

const IDLE_BOOK_WANDER_SECONDS = 28;
const BOOK_WANDER_SECONDS_PER_PAGE = 9.5;

/**
 * EDWARD HOPPER: NIGHTHAWKS & COASTAL LIGHT (`eric-hopper-nighthawks`)
 *
 * A museum-grade, hyper-optimized Portalverse WebGPU + TSL 1940s New York & Coastal Light world:
 * - Iconic Hopper architecture: Phillies Nighthawks Diner, Early Sunday Morning shopfronts + barber pole,
 *   New York Movie crimson theatre, 2F Chop Suey tea parlor, Mobilgas roadside station + spruce pines,
 *   Sub-1 IND Subway (-4.2 m), Sub-2 Boiler Vault (-8.4 m), Elevated Iron El-Train (16 m),
 *   Rooms by the Sea coastal chamber (58 m), Art Deco Penthouse (115 m) & Cape Cod Lighthouse (165 m)
 * - 3 Monumental walkable spiral staircases + 7 wide un-fall-through-able linear stairways
 * - 4 Multi-level instanced trains & 6 vintage 1940s vehicle classes + 100% GPU distant traffic & sunlit motes
 * - Coherent brass-and-sunlight Woven Thread promenade + Idle Book-Wander mode ([B] or 28 s idle)
 * - Dwarf Fortress–inspired emergent chronicle (5 factions, Painterly Reverie oil-study forging) +
 *   3 branching 1940s noir storylines ([M]) + 18 hidden Hopper secrets + warm Rhodes-jazz & rain Web Audio
 */
export default defineRoom('eric-hopper-nighthawks', {
  async mount(ctx) {
    const root = new THREE.Group();
    root.name = 'eric-hopper-nighthawks-root';
    ctx.scene.add(root);

    // 1. Physics, Walk Bounds & Falling Contract
    ctx.allowFalling({ respawnBelow: FALL_RESPAWN_BELOW });
    ctx.setWalkBounds({ ...HOPPER_WALK_BOUNDS });
    ctx.setTerrainHeight(stationHeight);
    ctx.setCollider(createHopperCollider());

    // Initial Hopper atmosphere & fog
    const initialLight = sampleHopperLightCycle(0);
    ctx.scene.background = initialLight.fogColor.clone();
    const fog = new THREE.FogExp2(initialLight.fogColor.getHex(), initialLight.fogDensity);
    ctx.scene.fog = fog;

    await ctx.breathe();

    // 2. Procedural Painterly Textures & TSL Uniforms
    const textures = createHopperTextures();
    const shaderUniforms = createHopperShaderUniforms();

    await ctx.breathe();

    // 3. Monumental Hopper Architecture, 3 Spiral Staircases, Skyline & Unified 3-PointLight Rig
    // Blender-built model kit (landmarks, skyline, vehicles, figures, street furniture). If it fails to
    // load, the room still works with its primitive stand-ins.
    let kit: HopperKit | undefined;
    try {
      kit = await loadHopperKit();
    } catch (err) {
      console.warn('[eric-hopper-nighthawks] model kit failed to load; using primitive fallbacks', err);
    }

    await ctx.breathe();

    const arch = buildHopperArchitecture(textures, shaderUniforms, kit);
    root.add(arch.root);

    await ctx.breathe();

    // 4. Multi-Level 1940s Transit, 6 Vintage Vehicle Classes, Brass Woven Thread & 18 Secret Halos
    const transit = buildHopperTransitAndThread(kit);
    root.add(transit.root);

    // 5. 100% GPU-Animated Distant Traffic Light-Streams & Diagonal Sunlit Dust Motes (0 ms CPU)
    const gpuTrafficAndMotes = createGpuTrafficAndMotesMesh(shaderUniforms);
    root.add(gpuTrafficAndMotes);

    await ctx.breathe();

    // 6. Per-mount Isolated Story, Book-Wander & Light-Cycle State
    const storyState = createHopperStoryEngine(1942);
    let lightCycleOffset = 0;
    let idleSeconds = 0;
    let lastPlayerPos = new THREE.Vector3();
    let hasPlayerPosSample = false;

    // Book-Wander ("turning pages of a book") state
    let bookWanderActive = false;
    let bookThreadT = 0;
    let lastBookPageIndex = -1;
    let bookLookYaw = 0;
    let bookLookPitch = 0;
    let releaseBookHold: ((easeSeconds?: number) => void) | null = null;

    // Active-only audio & HUD handles
    let audio: HopperAudio | null = null;
    let hud: HopperHud | null = null;
    let hudRefreshAccum = 0;

    const camLookTarget = new THREE.Vector3();
    const camForward = new THREE.Vector3();
    const camRight = new THREE.Vector3();
    const worldUp = new THREE.Vector3(0, 1, 0);

    const stopBookWander = (easeSeconds = 0.65) => {
      if (!bookWanderActive && !releaseBookHold) return;
      bookWanderActive = false;
      idleSeconds = 0;
      bookLookYaw = 0;
      bookLookPitch = 0;
      const rel = releaseBookHold;
      releaseBookHold = null;
      rel?.(easeSeconds);
    };

    const startBookWander = () => {
      const player = ctx.player;
      if (!player || bookWanderActive) return;

      // Start gliding from the Woven Thread waypoint nearest to where the player is standing
      let nearestIdx = 0;
      let nearestDistSq = Infinity;
      WOVEN_THREAD_PATH.forEach((wp, idx) => {
        const dx = wp.pos[0] - player.position.x;
        const dy = wp.pos[1] - player.position.y;
        const dz = wp.pos[2] - player.position.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < nearestDistSq) {
          nearestDistSq = d2;
          nearestIdx = idx;
        }
      });

      bookThreadT = nearestIdx / WOVEN_THREAD_PATH.length;
      lastBookPageIndex = nearestIdx;
      bookLookYaw = 0;
      bookLookPitch = 0;
      bookWanderActive = true;

      const heldPos: Vec3Tuple = [player.position.x, player.position.y, player.position.z];
      releaseBookHold = player.holdPosition(
        heldPos,
        0,
        (yawDelta, pitchDelta) => {
          bookLookYaw = THREE.MathUtils.clamp(bookLookYaw + yawDelta * 0.7, -0.95, 0.95);
          bookLookPitch = THREE.MathUtils.clamp(bookLookPitch + pitchDelta * 0.7, -0.55, 0.55);
        },
        () => {
          bookWanderActive = false;
          releaseBookHold = null;
          idleSeconds = 0;
        },
      );
      audio?.playJazzChime('page');
    };

    const toggleBookWander = () => {
      if (bookWanderActive) stopBookWander(0.65);
      else startBookWander();
    };

    const cycleLightPhase = () => {
      // Jump forward by 1/4 of the 4-phase Hopper painterly cycle
      lightCycleOffset += HOPPER_CYCLE_DURATION / 4;
      audio?.playJazzChime('page');
    };

    // 7. Player-Only Activation Lifecycle (Audio, HUD, Keyboard Controls — cleaned up on room exit!)
    ctx.onActivate(() => {
      audio = createHopperAudio();
      hud = createHopperHud({
        onToggleBookWander: () => {
          audio?.ensureStarted();
          toggleBookWander();
        },
        onSwitchStoryline: () => {
          audio?.ensureStarted();
          switchStoryline(storyState);
          audio?.playJazzChime('clue');
        },
        onCycleLight: () => {
          audio?.ensureStarted();
          cycleLightPhase();
        },
        onToggleMute: () => {
          if (!audio) return;
          audio.ensureStarted();
          audio.setMuted(!audio.isMuted());
        },
      });

      const onKeyDown = (e: KeyboardEvent) => {
        // Never steal keys when user is typing in an input or chat box
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
          return;
        }
        audio?.ensureStarted();
        idleSeconds = 0;

        const key = e.key.toLowerCase();
        if (bookWanderActive) {
          if (
            key === 'b' ||
            key === 'escape' ||
            key === 'w' ||
            key === 'a' ||
            key === 's' ||
            key === 'd' ||
            key === ' ' ||
            e.key.startsWith('Arrow')
          ) {
            stopBookWander(0.65);
            return;
          }
        }

        if (key === 'b') {
          toggleBookWander();
        } else if (key === 'm') {
          switchStoryline(storyState);
          audio?.playJazzChime('clue');
        } else if (key === 'l') {
          cycleLightPhase();
        } else if (key === 'n') {
          if (audio) audio.setMuted(!audio.isMuted());
        } else if (key === 'h') {
          hud?.toggleCollapsed();
        }
      };

      const onPointerDown = () => {
        audio?.ensureStarted();
        idleSeconds = 0;
      };

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('pointerdown', onPointerDown, { passive: true });

      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('pointerdown', onPointerDown);
        stopBookWander(0);
        hud?.dispose();
        hud = null;
        audio?.dispose();
        audio = null;
      };
    });

    // 8. Frame Loop (runs smoothly in both 'active' and 'preview' modes!)
    ctx.onUpdate((dt, elapsed) => {
      const clampedDt = Math.min(Math.max(dt, 0), 0.1);

      // Update 4-phase Edward Hopper painterly light cycle
      const sampledLight = sampleHopperLightCycle(elapsed + lightCycleOffset);
      syncHopperShaderUniforms(shaderUniforms, sampledLight);
      fog.color.copy(sampledLight.fogColor);
      fog.density = sampledLight.fogDensity;
      if (ctx.scene.background instanceof THREE.Color) {
        ctx.scene.background.copy(sampledLight.fogColor);
      }

      const player = ctx.player;
      const focusPos = bookWanderActive && player ? player.camera.position : player?.position ?? null;

      // Update unified 3-PointLight zone-pooled rig, barber pole & rotating lighthouse Fresnel beam
      arch.updateLighting(sampledLight, focusPos, elapsed);

      // Update multi-level 1940s trains, 6 vintage vehicle classes & 18 golden secret halos
      transit.update(elapsed, storyState.foundSecretIds);

      // Step Dwarf Fortress emergent chronicle simulation (Painterly Reverie artifact forging, factions, moods)
      stepStoryEngine(storyState, clampedDt);

      if (!player) return;

      // Track player activity & auto-engage Book-Wander after 28 seconds idle
      if (!bookWanderActive) {
        if (!hasPlayerPosSample) {
          lastPlayerPos.copy(player.position);
          hasPlayerPosSample = true;
        } else {
          const moved = lastPlayerPos.distanceTo(player.position);
          if (moved > 0.04) {
            idleSeconds = 0;
            lastPlayerPos.copy(player.position);
          } else if (player.inputEnabled) {
            idleSeconds += clampedDt;
            if (idleSeconds >= IDLE_BOOK_WANDER_SECONDS) {
              startBookWander();
            }
          }
        }
      } else {
        // Smoothly glide camera along WOVEN_THREAD_PATH turning literary anthology pages automatically!
        const fullLoopSeconds = WOVEN_THREAD_PATH.length * BOOK_WANDER_SECONDS_PER_PAGE;
        bookThreadT = (bookThreadT + clampedDt / fullLoopSeconds) % 1;
        const pose = sampleWovenThreadPose(bookThreadT);

        player.camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
        camLookTarget.set(pose.lookAt[0], pose.lookAt[1], pose.lookAt[2]);

        // Apply subtle user look-around offset if the user pans the mouse during Book-Wander
        if (Math.abs(bookLookYaw) > 1e-3 || Math.abs(bookLookPitch) > 1e-3) {
          camForward.subVectors(camLookTarget, player.camera.position).normalize();
          camRight.crossVectors(camForward, worldUp).normalize();
          camForward
            .applyAxisAngle(worldUp, bookLookYaw)
            .applyAxisAngle(camRight, bookLookPitch);
          camLookTarget.copy(player.camera.position).addScaledVector(camForward, 12);
        }
        player.camera.lookAt(camLookTarget);

        if (pose.waypointIndex !== lastBookPageIndex) {
          lastBookPageIndex = pose.waypointIndex;
          audio?.playJazzChime('page');
        }
      }

      // Check Noir Storyline objective & 18 Hidden Hopper Secret discoveries
      const px = player.position.x;
      const py = player.position.y;
      const pz = player.position.z;
      checkStoryStepProximity(storyState, px, py, pz);
      checkSecretDiscovery(storyState, px, py, pz);

      const chime = consumePendingChime(storyState);
      if (chime !== 'none') {
        audio?.playJazzChime(chime);
      }

      // Update Web Audio ambience & throttled Museum HUD (at ~8 Hz for zero DOM overhead!)
      hudRefreshAccum += clampedDt;
      if (hudRefreshAccum >= 0.12) {
        hudRefreshAccum = 0;
        const sampleX = focusPos ? focusPos.x : px;
        const sampleY = focusPos ? focusPos.y : py;
        const sampleZ = focusPos ? focusPos.z : pz;

        audio?.updateAmbience(sampleY, sampledLight.lampFactor);

        const activeLine = getActiveStoryline(storyState);
        const activeStep = getActiveStoryStep(storyState);
        const stepDist = activeStep
          ? Math.hypot(
              px - activeStep.target[0],
              py - activeStep.target[1],
              pz - activeStep.target[2],
            )
          : null;

        const bookPageIdx = lastBookPageIndex >= 0 ? lastBookPageIndex : 0;
        const activeBookPage = storyState.chroniclePages[bookPageIdx] ?? null;

        hud?.update({
          district: getDistrictName(sampleX, sampleY, sampleZ),
          elevationM: sampleY,
          lightPhase: sampledLight.phase,
          storyline: activeLine,
          activeStep,
          stepDistanceM: stepDist,
          storyState,
          bookWanderActive,
          activeBookPage,
          muted: audio?.isMuted() ?? false,
        });
      }
    });

    // 9. Complete Resource Disposal
    ctx.onDispose(() => {
      stopBookWander(0);
      hud?.dispose();
      hud = null;
      audio?.dispose();
      audio = null;

      gpuTrafficAndMotes.geometry.dispose();
      (gpuTrafficAndMotes.material as THREE.Material).dispose();
      transit.bag.dispose();
      arch.bag.dispose();
      kit?.dispose();
      textures.dispose();
      root.clear();
    });
  },
});
