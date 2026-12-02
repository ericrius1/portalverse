import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { NO_GROUND } from '@portalverse/core/rooms/kit';
import {
  AVENUE_HALF_WIDTH,
  CROSS_ROAD_HALF_WIDTH,
  EL_TRAIN_Y,
  ENTRANCE_Z,
  EXIT_Z,
  FALL_RESPAWN_BELOW,
  FLOOR_2_Y,
  HOPPER_SECRETS,
  HOPPER_WALK_BOUNDS,
  LIGHTHOUSE_Y,
  LINEAR_STAIRS,
  PENTHOUSE_Y,
  SEA_ROOMS_Y,
  SIDEWALK_Y,
  SPIRAL_STAIRS,
  SUB_1_Y,
  SUB_2_Y,
  UNDERGROUND_OPENINGS,
  WOVEN_THREAD_PATH,
  createHopperCollider,
  getDistrictName,
  sampleSpiralStairHeight,
  sampleWovenThreadPose,
  stationHeight,
} from './terrain';
import {
  HOPPER_CYCLE_DURATION,
  HOPPER_LIGHT_PHASES,
  createGpuTrafficAndMotesMesh,
  createHopperShaderUniforms,
  createHopperTextures,
  sampleHopperLightCycle,
} from './shaders';
import { buildHopperArchitecture } from './architecture';
import {
  MULTI_LEVEL_TRAINS,
  VINTAGE_VEHICLE_CLASSES,
  buildHopperTransitAndThread,
} from './transit';
import {
  NOIR_STORYLINES,
  checkSecretDiscovery,
  checkStoryStepProximity,
  createHopperStoryEngine,
  getActiveStoryStep,
  getActiveStoryline,
  getResidentGreeting,
  interactWithResident,
  stepStoryEngine,
  switchStoryline,
} from './storyEngine';
import { buildHkNeonStreetscape } from './hkNeon';
import { buildHopperNpcs } from './npcs';

describe('Edward Hopper Nighthawks portal alignment & walkability contract', () => {
  it('keeps entrance (Z = +36.25) and exit (Z = -36.25) portals flat at Y = 0 with unobstructed Greenwich Avenue', () => {
    const collider = createHopperCollider();
    for (const pz of [ENTRANCE_Z, EXIT_Z]) {
      for (const dx of [-4.2, -2, 0, 2, 4.2]) {
        expect(stationHeight(dx, pz)).toBe(0);
        expect(stationHeight(dx, pz, 0)).toBe(0);
      }
    }

    for (let z = EXIT_Z; z <= ENTRANCE_Z; z += 0.5) {
      for (const x of [-AVENUE_HALF_WIDTH + 0.1, 0, AVENUE_HALF_WIDTH - 0.1]) {
        expect(stationHeight(x, z)).toBe(0);
        expect(stationHeight(x, z, 0)).toBe(0);
        const [cx, cz] = collider.move([x, 0, z], [x, 0, z], 0.35, 1.75);
        expect(cx).toBeCloseTo(x, 5);
        expect(cz).toBeCloseTo(z, 5);
      }
    }
  });

  it('keeps perpendicular 14th Street boulevard flat at Y = 0 and steps gently up to +0.14 m corner sidewalks', () => {
    for (let x = -48; x <= 48; x += 4) {
      expect(stationHeight(x, 0)).toBe(0);
      expect(stationHeight(x, CROSS_ROAD_HALF_WIDTH - 0.1)).toBe(0);
    }
    expect(stationHeight(-9.5, -10.0)).toBeCloseTo(SIDEWALK_Y, 4);
    expect(stationHeight(9.5, 15.0)).toBeCloseTo(SIDEWALK_Y, 4);
  });

  it('configures exact walk bounds, respawn threshold, and returns NO_GROUND beyond the street plate', () => {
    expect(HOPPER_WALK_BOUNDS).toEqual({
      minX: -350,
      maxX: 350,
      minZ: -350,
      maxZ: 350,
      maxY: 210,
    });
    expect(FALL_RESPAWN_BELOW).toBe(-24);
    // The city now covers the whole ±348 m island; only past the seawall is there nothing to stand on.
    expect(stationHeight(90, 90, 0)).toBeCloseTo(SIDEWALK_Y, 4);
    expect(stationHeight(355, 0, 0)).toBe(NO_GROUND);
    expect(stationHeight(-90, 352)).toBe(NO_GROUND);
  });
});

describe('Wide linear stairways & 3 monumental walkable spiral staircases', () => {
  it('ensures every linear staircase is wide (2.4 - 3.2 m) and un-fall-through-able going up and down', () => {
    for (const s of LINEAR_STAIRS) {
      const width = s.axis === 'x' ? s.maxZ - s.minZ : s.maxX - s.minX;
      expect(width).toBeGreaterThanOrEqual(2.4);
      expect(width).toBeLessThanOrEqual(3.25);

      const cx = (s.minX + s.maxX) * 0.5;
      const cz = (s.minZ + s.maxZ) * 0.5;

      // Climb from start -> end
      let curY = s.startY;
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const coord = s.startCoord + (s.endCoord - s.startCoord) * t;
        const x = s.axis === 'x' ? coord : cx;
        const z = s.axis === 'z' ? coord : cz;
        const nextY = stationHeight(x, z, curY);
        expect(nextY).not.toBe(NO_GROUND);
        expect(Math.abs(nextY - curY)).toBeLessThanOrEqual(1.45);
        curY = nextY;
      }
      expect(curY).toBeCloseTo(s.endY, 1);

      // Lateral cushion test (0.30 m past nominal edge should still catch!)
      const midCoord = (s.startCoord + s.endCoord) * 0.5;
      const midY = (s.startY + s.endY) * 0.5;
      const edgeX = s.axis === 'x' ? midCoord : s.maxX + 0.3;
      const edgeZ = s.axis === 'z' ? midCoord : s.maxZ + 0.3;
      const edgeH = stationHeight(edgeX, edgeZ, midY);
      expect(edgeH).toBeCloseTo(midY, 1);
    }
  });

  it('supports smooth continuous walking up and down all 3 monumental spiral staircases without jumping turns or falling', () => {
    // The 3 hand-built monumental spirals come first; the district adds the El station spirals after them.
    expect(SPIRAL_STAIRS.length).toBeGreaterThanOrEqual(3);

    // Verify elevation coverage matches design spec
    expect(SPIRAL_STAIRS[0].startY).toBe(SUB_2_Y);
    expect(SPIRAL_STAIRS[0].endY).toBe(FLOOR_2_Y);
    expect(SPIRAL_STAIRS[1].startY).toBe(SIDEWALK_Y);
    expect(SPIRAL_STAIRS[1].endY).toBe(SEA_ROOMS_Y);
    expect(SPIRAL_STAIRS[2].startY).toBe(SEA_ROOMS_Y);
    expect(SPIRAL_STAIRS[2].endY).toBe(LIGHTHOUSE_Y);

    for (const sp of SPIRAL_STAIRS) {
      const midR = (sp.innerR + sp.outerR) * 0.5;
      const totalAngle = sp.turns * Math.PI * 2;
      const samples = Math.round(Math.abs(sp.turns) * 28);

      // Walk UP every single step around all revolutions
      let curY = sp.startY;
      for (let i = 0; i <= samples; i++) {
        const frac = i / samples;
        const ang = sp.startAngle + totalAngle * frac;
        const x = sp.cx + Math.cos(ang) * midR;
        const z = sp.cz + Math.sin(ang) * midR;
        const h = sampleSpiralStairHeight(sp, x, z, curY, curY + 1.45);
        expect(h).toBeGreaterThan(-Infinity);
        expect(h - curY).toBeLessThanOrEqual(1.45);
        expect(h - curY).toBeGreaterThanOrEqual(-0.6);
        curY = h;
      }
      expect(curY).toBeCloseTo(sp.endY, 1);

      // Walk DOWN every single step back to the bottom
      for (let i = samples; i >= 0; i--) {
        const frac = i / samples;
        const ang = sp.startAngle + totalAngle * frac;
        const x = sp.cx + Math.cos(ang) * midR;
        const z = sp.cz + Math.sin(ang) * midR;
        const h = sampleSpiralStairHeight(sp, x, z, curY, curY + 1.45);
        expect(h).toBeGreaterThan(-Infinity);
        expect(curY - h).toBeLessThanOrEqual(1.5);
        curY = h;
      }
      expect(curY).toBeCloseTo(sp.startY, 1);
    }
  });

  it('keeps Sub-1 IND Subway (-4.2 m) and Sub-2 Boiler Vault (-8.4 m) isolated from street snap', () => {
    expect(UNDERGROUND_OPENINGS.slice(0, 3).map((o) => o.id)).toEqual(['well-spiral-shaft', 'sw-ind-stair', 'ne-ind-stair']);
    expect(stationHeight(0, -12, SUB_1_Y)).toBeCloseTo(SUB_1_Y, 2);
    expect(stationHeight(-6, 18, SUB_2_Y)).toBeCloseTo(SUB_2_Y, 2);
    expect(stationHeight(9, -2, EL_TRAIN_Y)).toBeCloseTo(EL_TRAIN_Y, 2);
    expect(stationHeight(15, -4, SEA_ROOMS_Y)).toBeCloseTo(SEA_ROOMS_Y, 2);
    expect(stationHeight(-10, -30, PENTHOUSE_Y)).toBeCloseTo(PENTHOUSE_Y, 2);
    expect(stationHeight(-10, -18, LIGHTHOUSE_Y)).toBeCloseTo(LIGHTHOUSE_Y, 2);
  });
});

describe('Woven Thread promenade, 18 hidden Hopper secrets & districts', () => {
  it('defines 16 coherent literary chapters and smoothly samples camera poses along WOVEN_THREAD_PATH', () => {
    expect(WOVEN_THREAD_PATH.length).toBe(16);
    for (let i = 0; i < 32; i++) {
      const pose = sampleWovenThreadPose(i / 32);
      expect(Number.isFinite(pose.position[0])).toBe(true);
      expect(Number.isFinite(pose.position[1])).toBe(true);
      expect(Number.isFinite(pose.position[2])).toBe(true);
      expect(pose.position[0]).toBeGreaterThanOrEqual(HOPPER_WALK_BOUNDS.minX);
      expect(pose.position[0]).toBeLessThanOrEqual(HOPPER_WALK_BOUNDS.maxX);
      expect(pose.position[1]).toBeLessThanOrEqual(HOPPER_WALK_BOUNDS.maxY);
    }
  });

  it('places 18 unique hidden Hopper secrets spanning subterranean, street, spiral, balcony & sky tiers', () => {
    expect(HOPPER_SECRETS.length).toBe(18);
    const ids = new Set(HOPPER_SECRETS.map((s) => s.id));
    expect(ids.size).toBe(18);
    const minY = Math.min(...HOPPER_SECRETS.map((s) => s.y));
    const maxY = Math.max(...HOPPER_SECRETS.map((s) => s.y));
    expect(minY).toBeLessThan(SUB_1_Y);
    expect(maxY).toBeGreaterThan(LIGHTHOUSE_Y);
  });

  it('resolves distinct Hopper district labels by elevation and quadrant', () => {
    expect(getDistrictName(-10, 0.14, -10)).toContain('Nighthawks');
    expect(getDistrictName(10, 0.14, 15)).toContain('Early Sunday');
    expect(getDistrictName(0, SUB_1_Y, -10)).toContain('Subway');
    expect(getDistrictName(-6, SUB_2_Y, 18)).toContain('Boiler Vault');
    expect(getDistrictName(15, SEA_ROOMS_Y, -4)).toContain('Rooms by the Sea');
    expect(getDistrictName(-17, PENTHOUSE_Y, -22)).toContain('Penthouse');
    expect(getDistrictName(-17, LIGHTHOUSE_Y, -24)).toContain('Lighthouse');
  });
});

describe('Dwarf Fortress emergent chronicle & 3 branching noir storylines', () => {
  it('supports switching and completing all 3 branching 1940s Hopper noir storylines', () => {
    const state = createHopperStoryEngine(1942);
    expect(NOIR_STORYLINES.length).toBe(3);
    expect(state.factions.length).toBe(5);

    for (const line of NOIR_STORYLINES) {
      switchStoryline(state, line.id);
      expect(getActiveStoryline(state).id).toBe(line.id);

      for (let i = 0; i < line.steps.length; i++) {
        const step = getActiveStoryStep(state);
        expect(step).not.toBeNull();
        const res = checkStoryStepProximity(
          state,
          step!.target[0],
          step!.target[1],
          step!.target[2],
        );
        expect(res.advanced).toBe(true);
        if (i === line.steps.length - 1) {
          expect(res.completedStory).toBe(true);
        }
      }
      expect(state.completedStorylines).toContain(line.id);
    }
  });

  it('runs Dwarf Fortress emergent chronicle & Painterly Reverie oil-study forging into numbered anthology pages', () => {
    const state = createHopperStoryEngine(1942);
    const startPages = state.chroniclePages.length;

    // Advance simulation long enough to guarantee multiple chronicle beats & Painterly Reverie artifacts
    for (let i = 0; i < 60; i++) {
      stepStoryEngine(state, 5.0);
    }

    expect(state.artifacts.length).toBeGreaterThanOrEqual(1);
    expect(state.chroniclePages.length).toBeGreaterThan(startPages);
    expect(state.chroniclePages.some((p) => p.kind === 'reverie')).toBe(true);

    // Verify secret discovery logs into chronicle & avoids double-counting
    const s0 = HOPPER_SECRETS[0];
    const found = checkSecretDiscovery(state, s0.x, s0.y, s0.z);
    expect(found?.foundId).toBe(s0.id);
    expect(checkSecretDiscovery(state, s0.x, s0.y, s0.z)).toBeNull();
    expect(state.foundSecretIds).toEqual([s0.id]);
  });

  it('supports interactive Dwarf Fortress NPC conversations, immediate Fey Mood artifact forging & grudge mediation', () => {
    const state = createHopperStoryEngine(1942);
    expect(state.residents.length).toBeGreaterThanOrEqual(10);

    // Greeting reflects resident state
    const greeting = getResidentGreeting(state, 'nora');
    expect(greeting.length).toBeGreaterThan(20);

    // Nora starts near Fey Mood (88%): inspiring her immediately triggers Painterly Reverie + forges a masterwork!
    const inspire = interactWithResident(state, 'nora', 'inspire');
    expect(inspire).not.toBeNull();
    expect(inspire!.triggeredReverie).toBe(true);
    expect(inspire!.forgedArtifact).not.toBeNull();
    expect(state.artifacts.length).toBe(1);

    // Det. Hal Corrigan starts with a grudge against Artie Finch: mediating resolves it cleanly!
    const corrigan = state.residents.find((r) => r.id === 'corrigan')!;
    expect(corrigan.grudgeAgainst).toBeTruthy();
    const mediate = interactWithResident(state, 'corrigan', 'mediate');
    expect(mediate).not.toBeNull();
    expect(corrigan.grudgeAgainst).toBeNull();
    expect(corrigan.mood).toBe('inspired');

    // Gossip & case advice return live narrative lines
    expect(interactWithResident(state, 'mabel', 'gossip')!.reply.length).toBeGreaterThan(20);
    expect(interactWithResident(state, 'clara', 'case')!.reply.length).toBeGreaterThan(20);
  });

  it('places talkable Dwarf Fortress NPCs right near the entrance portal and builds 1980s HK neon streetscape cleanly', () => {
    const uniforms = createHopperShaderUniforms();
    const hkNeon = buildHkNeonStreetscape(uniforms);
    const npcs = buildHopperNpcs();
    const state = createHopperStoryEngine(1942);

    // Neon streetscape emits colored wet-street reflections and adds zero PointLights
    expect(hkNeon.wetLights.length).toBeGreaterThanOrEqual(30);
    let extraPointLights = 0;
    hkNeon.root.traverse((o) => {
      if (o instanceof THREE.PointLight) extraPointLights++;
    });
    npcs.root.traverse((o) => {
      if (o instanceof THREE.PointLight) extraPointLights++;
    });
    expect(extraPointLights).toBe(0);

    // Bustling crowd + talkable NPC immediately within walking steps of spawn (0, 0, ENTRANCE_Z = 36.25)
    expect(npcs.namedCount).toBe(10);
    expect(npcs.totalCount).toBeGreaterThanOrEqual(30);
    npcs.update(0.016, 1.0, state, new THREE.Vector3(0, 0, ENTRANCE_Z), null);
    const nearSpawn = npcs.findNearestTalkable(0, 0, ENTRANCE_Z, 12.0);
    expect(nearSpawn).not.toBeNull();

    hkNeon.update(1.0);
    hkNeon.dispose();
    npcs.dispose();
  });
});

describe('Hopper painterly light cycle, WebGPU/TSL architecture & performance budget', () => {
  it('cycles smoothly through all 4 Edward Hopper painterly light phases', () => {
    expect(HOPPER_LIGHT_PHASES.length).toBe(4);
    const seen = new Set<string>();
    for (let i = 0; i < 16; i++) {
      const sample = sampleHopperLightCycle((i / 16) * HOPPER_CYCLE_DURATION);
      seen.add(sample.phase.id);
      expect(sample.sunDir.length()).toBeCloseTo(1.0, 4);
      expect(sample.fogDensity).toBeGreaterThan(0);
    }
    expect(seen.size).toBe(4);
  });

  it('builds architecture with <= 3 active PointLights, all 4 trains, 6 vintage vehicle classes, and disposes cleanly', () => {
    const textures = createHopperTextures();
    const uniforms = createHopperShaderUniforms();
    const arch = buildHopperArchitecture(textures, uniforms);
    const transit = buildHopperTransitAndThread();
    const gpuStreams = createGpuTrafficAndMotesMesh(uniforms);

    // Count ALL PointLights in the constructed scene graph
    let pointLightCount = 0;
    arch.root.traverse((obj) => {
      if (obj instanceof THREE.PointLight) pointLightCount++;
    });
    expect(pointLightCount).toBeLessThanOrEqual(3);
    expect(arch.pointLights.length).toBe(3);

    // Verify transit specs
    expect(MULTI_LEVEL_TRAINS.length).toBe(4);
    expect(VINTAGE_VEHICLE_CLASSES.length).toBe(6);
    expect(transit.drawCallCount).toBe(5);

    // Run one lighting & transit frame update cleanly
    const light = sampleHopperLightCycle(30);
    arch.updateLighting(light, new THREE.Vector3(-8, 0.14, -8), 12.5);
    transit.update(12.5, [HOPPER_SECRETS[0].id]);

    // Dispose cleanly with zero errors
    gpuStreams.geometry.dispose();
    (gpuStreams.material as THREE.Material).dispose();
    transit.bag.dispose();
    arch.bag.dispose();
    textures.dispose();
  });

  it('strictly obeys Three.js WebGPU + TSL r181+ import rules across all room files', () => {
    const files = [
      'index.ts',
      'terrain.ts',
      'shaders.ts',
      'architecture.ts',
      'transit.ts',
      'storyEngine.ts',
      'audioHud.ts',
      'models.ts',
      'district.ts',
      'citizenDays.ts',
      'hkNeon.ts',
      'npcs.ts',
    ];
    for (const file of files) {
      const src = readFileSync(resolve(__dirname, file), 'utf8');
      expect(src).not.toMatch(/from\s+['"]three['"]/);
      expect(src).not.toMatch(/from\s+['"]three\/nodes['"]/);
      expect(src).not.toMatch(/\btimerGlobal\b|\btimerLocal\b|\btimerDelta\b/);
    }
    const indexSrc = readFileSync(resolve(__dirname, 'index.ts'), 'utf8');
    expect(indexSrc).toContain("defineRoom('eric-hopper-nighthawks'");
  });
});
