import * as THREE from 'three/webgpu';
import { defineRoom } from '@portalverse/core/portal/defineRoom';
import type { Vec3Tuple } from '@portalverse/core/types';
import {
  FALL_RESPAWN_BELOW,
  HOPPER_WALK_BOUNDS,
  createHopperCollider,
  getDistrictName,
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
import { buildHopperArchitecture, prewarmHopperArchitecture } from './architecture';
import { warmCitizenDays } from './citizenDays';
import { buildHopperTransitAndThread, MULTI_LEVEL_TRAINS } from './transit';
import { loadHopperKit, type HopperKit } from './models';
import { clearRideableFloors } from './rideables';
import { buildSubwayWayfinding } from './wayfinding';
import { createRainWeather, type WetLight } from './rain';
import { buildHkNeonStreetscape } from './hkNeon';
import { buildHopperNpcs } from './npcs';
import { createCitizenWalker, type CitizenWalker } from './citizenWalker';
import { rideableFloorUnder } from './rideables';
import type { AnthologyPage, DialogueAction } from './storyEngine';
import {
  checkSecretDiscovery,
  checkStoryStepProximity,
  consumePendingChime,
  createHopperStoryEngine,
  getActiveStoryStep,
  getActiveStoryline,
  getResidentGreeting,
  interactWithResident,
  stepStoryEngine,
  switchStoryline,
} from './storyEngine';
import {
  createHopperAudio,
  createHopperHud,
  type HopperAudio,
  type HopperHud,
  type HopperHudDialogueState,
} from './audioHud';

const IDLE_BOOK_WANDER_SECONDS = 28;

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

    // Spread the city's one-time layout/graph work over frames before building.
    await prewarmHopperArchitecture(ctx.breathe);
    await warmCitizenDays(ctx.breathe);

    const arch = buildHopperArchitecture(textures, shaderUniforms, kit);
    root.add(arch.root);

    await ctx.breathe();

    // 4. Multi-Level 1940s Transit, 6 Vintage Vehicle Classes, Brass Woven Thread & 18 Secret Halos
    const transit = buildHopperTransitAndThread(kit);
    root.add(transit.root);

    // 4B. 1980s Hong Kong Overhanging Neon Streetscape & Lantern Garlands
    const hkNeon = buildHkNeonStreetscape(shaderUniforms);
    root.add(hkNeon.root);

    // 4C. Living, Walking & Talkable Dwarf Fortress Residents + Bustling Street Crowd
    const npcs = buildHopperNpcs(kit);
    root.add(npcs.root);

    // Rain by default, with wet glossy streets mirroring the lamps, windows & 80s HK neon signs in long streaks.
    const weather = createRainWeather();
    root.add(weather.rain);
    root.updateMatrixWorld(true);
    const wetLights: WetLight[] = [...hkNeon.wetLights];
    {
      const archAny = arch as unknown as { wetSurfaceMaterials?: THREE.MeshStandardNodeMaterial[] };
      const wetMats = new Set<THREE.MeshStandardNodeMaterial>(archAny.wetSurfaceMaterials ?? []);
      const box = new THREE.Box3();
      const c = new THREE.Vector3();
      const m = new THREE.Matrix4();
      const col = new THREE.Color();
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as THREE.MeshStandardNodeMaterial;
        if (!mat || Array.isArray(mat)) return;
        const kind = mat.userData?.wetKind as 'asphalt' | 'paving' | undefined;
        if (kind) weather.makeWet(mat, kind);
        if (!(mat.name || '').startsWith('glow_')) return;
        // Every lamp, lit window and bulb near street level becomes a light seen in the wet ground.
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        mesh.geometry.boundingBox!.getCenter(c);
        col.copy(mat.emissive ?? mat.color).multiplyScalar(0.9);
        const push = (p: THREE.Vector3) => {
          if (p.y > 45 || wetLights.length > 1500) return;
          wetLights.push({ x: p.x, y: p.y, z: p.z, r: col.r, g: col.g, b: col.b });
        };
        if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
          const im = mesh as THREE.InstancedMesh;
          if (im.instanceMatrix.usage === THREE.DynamicDrawUsage) return; // moving trains / cars
          for (let i = 0; i < im.count; i++) {
            im.getMatrixAt(i, m);
            push(c.clone().applyMatrix4(m).applyMatrix4(im.matrixWorld));
          }
        } else {
          box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
          // Big glowing surfaces (the diner's lit wall, the marquee) count as a few lights along their length.
          const size = box.getSize(new THREE.Vector3());
          const steps = Math.min(6, Math.max(1, Math.round(Math.max(size.x, size.z) / 3)));
          for (let k = 0; k < steps; k++) {
            const t = (k + 0.5) / steps;
            push(new THREE.Vector3(
              THREE.MathUtils.lerp(box.min.x, box.max.x, size.x >= size.z ? t : 0.5),
              (box.min.y + box.max.y) * 0.5,
              THREE.MathUtils.lerp(box.min.z, box.max.z, size.x >= size.z ? 0.5 : t),
            ));
          }
        }
      });
      for (const mat of wetMats) weather.makeWet(mat, 'paving');
    }

    // Glowing chevrons + green IND globes leading the way down to the subway trains.
    const wayfinding = buildSubwayWayfinding();
    root.add(wayfinding.root);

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
    let walker: CitizenWalker | null = null;
    let citizenSeed = (Date.now() >>> 0) % 100000;
    let bookLookYaw = 0;
    let bookLookPitch = 0;
    let releaseBookHold: ((easeSeconds?: number) => void) | null = null;

    // Active-only audio, HUD & Dwarf Fortress NPC Dialogue state
    let audio: HopperAudio | null = null;
    let hud: HopperHud | null = null;
    let hudRefreshAccum = 0;
    let activeDialogue: HopperHudDialogueState | null = null;
    let chronicleOpen = false;

    const closeDialogue = () => {
      activeDialogue = null;
    };

    const openTalkNearest = () => {
      const player = ctx.player;
      if (!player) return;
      const nearest = npcs.findNearestTalkable(player.position.x, player.position.y, player.position.z, 6.8);
      if (!nearest) return;
      const resident = storyState.residents.find((r) => r.id === nearest.residentId);
      if (!resident) return;
      audio?.ensureStarted();
      audio?.playJazzChime('page');
      activeDialogue = {
        resident,
        reply: getResidentGreeting(storyState, resident.id),
      };
    };

    const runDialogueAction = (action: DialogueAction) => {
      if (!activeDialogue) return;
      audio?.ensureStarted();
      const outcome = interactWithResident(storyState, activeDialogue.resident.id, action);
      if (!outcome) return;
      activeDialogue = {
        resident: outcome.resident,
        reply: outcome.reply,
      };
      if (outcome.triggeredReverie) audio?.playJazzChime('reverie');
      else audio?.playJazzChime('clue');
    };

    const toggleChronicle = () => {
      chronicleOpen = !chronicleOpen;
    };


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

      // A different citizen's day each time, starting from the walkable spot nearest the player.
      citizenSeed = (citizenSeed * 48271 + 11) % 2147483647;
      walker = createCitizenWalker(
        citizenSeed,
        [player.position.x, player.position.y, player.position.z],
        player.camera,
      );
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
    };

    const toggleBookWander = () => {
      if (bookWanderActive) stopBookWander(0.65);
      else startBookWander();
    };

    const cycleLightPhase = () => {
      // Jump forward by 1/4 of the 4-phase Hopper painterly cycle
      lightCycleOffset += HOPPER_CYCLE_DURATION / 4;
    };

    /** Short boarding hint when the player is on a platform near a train or streetcar stop. */
    const transitHint = (x: number, y: number, z: number): string => {
      if (rideableFloorUnder(x, y, z)) return ' · Riding — step off at a stop';
      for (const line of MULTI_LEVEL_TRAINS) {
        const st = transit.trainState(line.id);
        if (!st || Math.abs(y - (line.y - 0.15)) > 3 || Math.abs(z - line.z) > 9) continue;
        if (Math.abs(x - st.nextStop) > 30) continue;
        const secs = Math.ceil(st.secondsToEvent);
        return st.stopped
          ? ` · ${line.label} boarding — step aboard (${secs}s)`
          : ` · ${line.label} arriving in ${secs}s`;
      }
      return '';
    };

    // 7. Player-Only Activation Lifecycle (Audio, HUD, Keyboard Controls — cleaned up on room exit!)
    ctx.onActivate(() => {
      audio = createHopperAudio();
      hud = createHopperHud({
        onToggleBookWander: () => {
          audio?.ensureStarted();
          closeDialogue();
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
        onTalkNearest: () => {
          openTalkNearest();
        },
        onDialogueAction: (action) => {
          runDialogueAction(action);
        },
        onCloseDialogue: () => {
          closeDialogue();
        },
        onToggleChronicle: () => {
          audio?.ensureStarted();
          toggleChronicle();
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

        if (activeDialogue) {
          if (key === 'escape') {
            closeDialogue();
            return;
          }
          if (key === '1') {
            runDialogueAction('gossip');
            return;
          }
          if (key === '2') {
            runDialogueAction('inspire');
            return;
          }
          if (key === '3') {
            runDialogueAction('mediate');
            return;
          }
          if (key === '4') {
            runDialogueAction('case');
            return;
          }
        }

        if (key === 'e' || key === 'f') {
          if (activeDialogue) closeDialogue();
          else openTalkNearest();
        } else if (key === 'c') {
          toggleChronicle();
        } else if (key === 'escape' && chronicleOpen) {
          chronicleOpen = false;
        } else if (key === 'b') {
          closeDialogue();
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
      hkNeon.update(sampledLight.lampFactor);
      const eye = player?.camera.position ?? focusPos;
      if (eye) weather.update(eye, wetLights, sampledLight.lampFactor);

      // Update multi-level 1940s trains, 6 vintage vehicle classes & 18 golden secret halos
      transit.update(elapsed, storyState.foundSecretIds);

      // Step Dwarf Fortress emergent chronicle simulation (Painterly Reverie artifact forging, factions, moods)
      stepStoryEngine(storyState, clampedDt);

      // Update living 3D NPCs (10 talkable Dwarf Fortress residents + 24 ambient city walkers)
      npcs.update(clampedDt, elapsed, storyState, focusPos, activeDialogue?.resident.id ?? null);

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
            // Don't start the idle tour while riding a train or talking to a resident.
            const riding = rideableFloorUnder(player.position.x, player.position.y, player.position.z);
            if (idleSeconds >= IDLE_BOOK_WANDER_SECONDS && !riding && !activeDialogue) {
              startBookWander();
            }
          }
        }
      } else {
        // Walk the citizen's continuous route (no cuts): streets, interiors, bridges, tunnels, subway.
        walker?.step(clampedDt, player.camera, bookLookYaw, bookLookPitch);
      }

      // Check Noir Storyline objective & 18 Hidden Hopper Secret discoveries
      const px = player.position.x;
      const py = player.position.y;
      const pz = player.position.z;
      checkStoryStepProximity(storyState, px, py, pz);
      checkSecretDiscovery(storyState, px, py, pz);

      // Story progress is silent now (no bell/ring chimes); just drain the queue.
      consumePendingChime(storyState);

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

        // During idle mode the "page" is the current beat of the citizen's day.
        let activeBookPage: AnthologyPage | null = null;
        if (walker) {
          const day = walker.day;
          const beat = walker.beatIndex >= 0 ? day.beats[walker.beatIndex] : null;
          activeBookPage = {
            pageNumber: Math.max(1, walker.beatIndex + 1),
            kind: 'chapter',
            title: `${day.name} · ${day.role}`,
            subtitle: 'A Day in the Life',
            body: beat?.text ?? day.summary,
            timestampSec: 0,
          };
        }

        // Proximity check for nearby talkable Dwarf Fortress residents & auto-close dialogue if player walks away
        const nearestNpc = npcs.findNearestTalkable(px, py, pz, 6.8);
        let nearbyResident: { resident: (typeof storyState.residents)[number]; distanceM: number } | null = null;
        if (nearestNpc) {
          const r = storyState.residents.find((x) => x.id === nearestNpc.residentId);
          if (r) nearbyResident = { resident: r, distanceM: nearestNpc.distance };
        }
        if (activeDialogue) {
          const talkCheck = npcs.findNearestTalkable(px, py, pz, 11.0);
          if (!talkCheck || talkCheck.residentId !== activeDialogue.resident.id) {
            // Check exact distance to the currently-talking resident before closing
            const stillNear = npcs.findNearestTalkable(px, py, pz, 10.5);
            if (!stillNear) closeDialogue();
          }
        }

        hud?.update({
          district: getDistrictName(sampleX, sampleY, sampleZ) + transitHint(sampleX, sampleY, sampleZ),
          elevationM: sampleY,
          lightPhase: sampledLight.phase,
          storyline: activeLine,
          activeStep,
          stepDistanceM: stepDist,
          storyState,
          bookWanderActive,
          activeBookPage,
          muted: audio?.isMuted() ?? false,
          nearbyResident,
          activeDialogue,
          chronicleOpen,
        });
      }
    });

    // 9. Complete Resource Disposal
    ctx.onDispose(() => {
      stopBookWander(0);
      closeDialogue();
      hud?.dispose();
      hud = null;
      audio?.dispose();
      audio = null;

      gpuTrafficAndMotes.geometry.dispose();
      (gpuTrafficAndMotes.material as THREE.Material).dispose();
      hkNeon.dispose();
      npcs.dispose();
      transit.bag.dispose();
      arch.bag.dispose();
      kit?.dispose();
      clearRideableFloors();
      wayfinding.dispose();
      weather.dispose();
      textures.dispose();
      root.clear();
    });
  },
});
