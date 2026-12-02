import { describe, expect, it } from 'vitest';
import {
  APEX_SPIRE_Y,
  BOUNDARY_RESPAWN_POS,
  BOUNDARY_TELEPORT_X,
  CROSS_ROAD_HALF_WIDTH,
  EASTER_EGGS,
  ENTRANCE_Z,
  EXIT_Z,
  FLOOR_2_Y,
  FLOOR_3_Y,
  MEGACITY_WALK_BOUNDS,
  PEDESTRIAN_HALF_WIDTH,
  PENTHOUSE_Y,
  SIT_SPOTS,
  SKY_EXPRESS_Y,
  SKY_STATION_Y,
  SPIRAL_STAIRS,
  SPIRE_FLOORS,
  SUB_1_Y,
  SUB_2_Y,
  WOVEN_THREAD_PATH,
  addRoomWallColliders,
  computePlayerBoundaryFactor,
  createStationCollider,
  stationHeight,
  type SolidBox,
} from './terrain';
import { createSubwayNetwork, stepSubwayLine } from './megaCityAndTransit';
import { STORYLINES, Sector9StoryEngine } from './storyEngine';
import {
  DISSOLVE_END_DIST,
  DISSOLVE_MID_DIST,
  DISSOLVE_START_DIST,
  TROLLEY_BOARDING_SECONDS,
  TROLLEY_STOP_X,
  WEATHER_CYCLE_SECONDS,
  computeDissolveFactors,
  createTrolleyState,
  getShopSchedule,
  sampleWorldCycle,
  stepTrolley,
  trolleyStatusLabel,
} from './worldState';
import { DESKTOP_ROOM_PROFILE, IPHONE_ROOM_PROFILE, detectIPhoneMode } from './iphoneMode';
import { Sector9SimsEngine, buildReactiveSimLine } from './simsEngine';
import {
  FOX_TAMING_LINES,
  advanceFoxTaming,
  getFoxStageLine,
  stepCyberTaxi,
  type CyberTaxiSim,
} from './littlePrinceAndTraffic';
import { BOUNDARY_BLENDER_BUILDINGS, DISTRICT_BUILDING_FOOTPRINTS } from './cityDistricts';

describe('Sector 9 Rain Corner perpendicular intersection & portal contract', () => {
  it('keeps entrance and exit portals completely flat at Y = 0', () => {
    for (const pz of [ENTRANCE_Z, EXIT_Z]) {
      for (const dx of [-4, -1.5, 0, 1.5, 4]) {
        for (const dz of [-2, 0, 2]) {
          expect(stationHeight(dx, pz + dz)).toBe(0);
        }
      }
    }
  });

  it('keeps both the N-S pedestrian crosswalk avenue and perpendicular E-W vehicle boulevard level at Y = 0', () => {
    for (let z = ENTRANCE_Z; z >= EXIT_Z; z -= 0.5) {
      expect(stationHeight(0, z)).toBe(0);
      expect(stationHeight(PEDESTRIAN_HALF_WIDTH - 0.1, z)).toBe(0);
      expect(stationHeight(-(PEDESTRIAN_HALF_WIDTH - 0.1), z)).toBe(0);
    }
    // Entire perpendicular East-West boulevard is level Y = 0 for trolleys & scooters
    for (let x = -34; x <= 34; x += 2) {
      expect(stationHeight(x, 0)).toBe(0);
      expect(stationHeight(x, CROSS_ROAD_HALF_WIDTH - 0.2)).toBe(0);
      expect(stationHeight(x, -(CROSS_ROAD_HALF_WIDTH - 0.2))).toBe(0);
    }
    // Four corner sidewalks gently step up to +0.14 m
    expect(stationHeight(8.5, 10)).toBeCloseTo(0.14, 4);
    expect(stationHeight(-8.5, -10)).toBeCloseTo(0.14, 4);
  });

  it('pushes players cleanly around corner buildings and streetlamp poles', () => {
    const collider = createStationCollider(
      [{ minX: 8.0, maxX: 12.0, minZ: 8, maxZ: 15, maxY: 4.4 }],
      [{ x: -5.0, z: 6.5, radius: 0.2, maxY: 6.4 }],
    );
    const [bx, bz] = collider.move([6.8, 0, 11], [7.85, 0, 11], 0.4, 1.7);
    expect(bx).toBeLessThanOrEqual(7.61);
    expect(bz).toBeCloseTo(11, 4);

    const [cx, cz] = collider.move([-4.0, 0, 6.5], [-4.75, 0, 6.5], 0.4, 1.7);
    expect(Math.hypot(cx - -5.0, cz - 6.5)).toBeGreaterThanOrEqual(0.59);
  });
});

describe('Neo-Tokyo day/night cycle, dynamic rain, and shop schedules', () => {
  it('cycles through dusk, midnight, predawn, and hazy static day with rain lulls', () => {
    const periods = new Set<string>();
    const weathers = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const snap = sampleWorldCycle((i / 60) * 160);
      periods.add(snap.period);
      weathers.add(snap.weather);
      expect(snap.staticReveal).toBeGreaterThanOrEqual(0.24);
      expect(snap.staticReveal).toBeLessThanOrEqual(1);
    }
    expect(periods).toEqual(new Set(['DUSK', 'MIDNIGHT', 'PREDAWN', 'HAZY_DAY']));
    expect(weathers).toEqual(new Set(['DOWNPOUR', 'DRIZZLE', 'STATIC_BREAK']));

    let wRainy = 0;
    for (let i = 0; i < 100; i++) {
      if (sampleWorldCycle((i / 100) * WEATHER_CYCLE_SECONDS).rainIntensity > 0.15) wRainy++;
    }
    expect(wRainy).toBeGreaterThan(55);
    expect(wRainy).toBeLessThan(85);
  });

  it('gives each of the 4 shops distinct schedule activities across periods and registers all 24 secrets', () => {
    expect(EASTER_EGGS).toHaveLength(24);
    expect(EASTER_EGGS.some(e => e.id === 'b612-glass-rose')).toBe(true);
    expect(EASTER_EGGS.some(e => e.id === 'box-with-sheep')).toBe(true);
    expect(EASTER_EGGS.some(e => e.id === 'golden-scarf-note')).toBe(true);
    expect(EASTER_EGGS.some(e => e.id === 'underhive-cistern-pearl')).toBe(true);
    expect(EASTER_EGGS.some(e => e.id === 'sump-smuggler-reel')).toBe(true);
    expect(EASTER_EGGS.some(e => e.id === 'subway-u01-token')).toBe(true);
    expect(EASTER_EGGS.some(e => e.id === 'dwarf-engraved-slab')).toBe(true);
    expect(EASTER_EGGS.some(e => e.id === 'apex-crown-archive')).toBe(true);
    expect(getShopSchedule('noodles', 'MIDNIGHT').status).toBe('RUSH');
    expect(getShopSchedule('optics', 'HAZY_DAY').status).toBe('OPEN');
    expect(getShopSchedule('analog', 'PREDAWN').status).toBe('RUSH');
    expect(getShopSchedule('conbini', 'HAZY_DAY').status).toBe('RUSH');
  });
});

describe('polygon-mesh distance dissolve and perpendicular Electro-Punk Trolley', () => {
  it('fades solid meshes into transparent polygon wireframes before disappearing', () => {
    const near = computeDissolveFactors(0);
    expect(near.solidOpacity).toBe(1);
    expect(near.wireOpacity).toBe(0);
    expect(near.visible).toBe(true);

    const mid = computeDissolveFactors((DISSOLVE_START_DIST + DISSOLVE_MID_DIST) * 0.5);
    expect(mid.solidOpacity).toBeGreaterThan(0);
    expect(mid.solidOpacity).toBeLessThan(1);
    expect(mid.wireOpacity).toBeGreaterThan(0.3);

    const ghost = computeDissolveFactors(DISSOLVE_MID_DIST + 1.5);
    expect(ghost.solidOpacity).toBe(0);
    expect(ghost.wireOpacity).toBeGreaterThan(0.15);
    expect(ghost.visible).toBe(true);

    const gone = computeDissolveFactors(DISSOLVE_END_DIST + 1);
    expect(gone.solidOpacity).toBe(0);
    expect(gone.wireOpacity).toBe(0);
    expect(gone.visible).toBe(false);
  });

  it('rolls the rare trolley perpendicular (East -> West along X), stops at the NE bus stop to board, and departs', () => {
    const trolley = createTrolleyState(0.5);
    expect(trolley.phase).toBe('OFFSCREEN');
    expect(trolleyStatusLabel(trolley)).toMatch(/^TROLLEY 0:/);

    stepTrolley(trolley, 0.6);
    expect(trolley.phase).toBe('APPROACHING');

    let arrived = false;
    let boarded = false;
    for (let i = 0; i < 400; i++) {
      stepTrolley(trolley, 0.1);
      if (trolley.arrivedEvent) arrived = true;
      if (trolley.boardedEvent) boarded = true;
      if (trolley.phase === 'BOARDING') {
        expect(trolley.x).toBeCloseTo(TROLLEY_STOP_X, 2);
      }
      if (trolley.phase === 'DEPARTING') break;
    }
    expect(arrived).toBe(true);
    expect(boarded).toBe(true);
    expect(trolley.phase).toBe('DEPARTING');
    expect(TROLLEY_BOARDING_SECONDS).toBeGreaterThan(5);
  });
});

describe('iPhone 17e Safari performant mode detection and budgets', () => {
  it('auto-detects iPhone Safari user agents and selects the lighter iPhone performance budget + touch controls', () => {
    const iphone = detectIPhoneMode({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
      coarsePointer: true,
      innerWidth: 390,
      innerHeight: 844,
    });
    expect(iphone).toBe(IPHONE_ROOM_PROFILE);
    expect(iphone.isIPhone).toBe(true);
    expect(iphone.enableTouchControls).toBe(true);
    expect(iphone.rainCount).toBeLessThan(DESKTOP_ROOM_PROFILE.rainCount);
    expect(iphone.towerCount).toBeLessThan(DESKTOP_ROOM_PROFILE.towerCount);
    expect(iphone.pointLightCount).toBeLessThan(DESKTOP_ROOM_PROFILE.pointLightCount);
    expect(iphone.strollerCount).toBeLessThan(DESKTOP_ROOM_PROFILE.strollerCount);
    expect(iphone.scooterCount).toBeLessThan(DESKTOP_ROOM_PROFILE.scooterCount);
    expect(iphone.signScale).toBeLessThan(DESKTOP_ROOM_PROFILE.signScale);
  });

  it('supports URL query overrides (?profile=iphone, ?iphone=1, ?profile=desktop) and defaults desktop to high fidelity', () => {
    const desktop = detectIPhoneMode({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      platform: 'MacIntel',
      maxTouchPoints: 0,
      coarsePointer: false,
      innerWidth: 1440,
      innerHeight: 900,
    });
    expect(desktop).toBe(DESKTOP_ROOM_PROFILE);
    expect(desktop.isIPhone).toBe(false);
    expect(desktop.enableTouchControls).toBe(false);

    expect(detectIPhoneMode({ search: '?world=doug-cassette-station&profile=iphone' }).isIPhone).toBe(true);
    expect(detectIPhoneMode({ search: '?world=doug-cassette-station&iphone=1' }).isIPhone).toBe(true);
    expect(
      detectIPhoneMode({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) Mobile/15E148 Safari/604.1',
        search: '?world=doug-cassette-station&profile=desktop',
      }).isIPhone,
    ).toBe(false);
  });
});

describe('multi-story stairs, solid interior walls, Sims AI engine, and Block 32 polygon warp', () => {
  it('supports climbing NW exterior stairs smoothly to 2F Deckard Loft and 3F Pirate Roof while keeping ground level clear underneath', () => {
    // Ground level under Deckard's 2F Loft remains at 0.14m when walking on Floor 1
    expect(stationHeight(-10.2, -11.4, 0.14)).toBeCloseTo(0.14, 3);
    // Climbing NW stair ramp smoothly from X=-6.5 -> landing X=-13.8
    let curY = 0.14;
    for (let x = -6.5; x >= -13.8; x -= 0.45) {
      curY = stationHeight(x, -6.8, curY);
    }
    curY = stationHeight(-13.8, -6.8, curY);
    expect(curY).toBeCloseTo(FLOOR_2_Y, 2);
    // Standing inside Deckard's 2nd-Floor Loft holds steady at FLOOR_2_Y
    expect(stationHeight(-10.2, -11.4, curY)).toBeCloseTo(FLOOR_2_Y, 3);
    // Climbing 2F -> 3F West catwalk stair ramp up to Rooftop Broadcast Deck
    for (let z = -14.6; z <= -9.2; z += 0.4) {
      curY = stationHeight(-14.8, z, curY);
    }
    curY = stationHeight(-14.8, -9.2, curY);
    expect(curY).toBeCloseTo(FLOOR_3_Y, 2);
    expect(stationHeight(-10.2, -11.4, curY)).toBeCloseTo(FLOOR_3_Y, 3);
  });

  it('keeps players inside multi-floor room walls while letting them walk cleanly through open doorways', () => {
    const boxes: SolidBox[] = [];
    addRoomWallColliders(boxes, {
      minX: -14.3,
      maxX: -6.1,
      minZ: -15.2,
      maxZ: -7.6,
      minY: FLOOR_2_Y,
      maxY: FLOOR_2_Y + 4.0,
      thickness: 0.25,
      doors: [{ side: 'west', center: -11.4, width: 2.3 }],
    });
    const col = createStationCollider(boxes, []);
    // Walking through open West doorway at Z=-11.4 on Floor 2 passes unobstructed
    const [dx, dz] = col.move([-14.8, FLOOR_2_Y, -11.4], [-14.0, FLOOR_2_Y, -11.4], 0.35, 1.8);
    expect(dx).toBeCloseTo(-14.0, 2);
    expect(dz).toBeCloseTo(-11.4, 2);
    // Walking into solid East wall on Floor 2 pushes player back inside
    const [wx] = col.move([-6.8, FLOOR_2_Y, -11.4], [-6.15, FLOOR_2_Y, -11.4], 0.35, 1.8);
    expect(wx).toBeLessThan(-6.5);
    // On Ground Floor (Y=0.14), the Floor 2 walls do NOT block ground movement
    const [gx] = col.move([-6.8, 0.14, -11.4], [-6.15, 0.14, -11.4], 0.35, 1.8);
    expect(gx).toBeCloseTo(-6.15, 2);
  });

  it('dematerializes players approaching Block 32 and teleports them back to Sector 9 crosswalk while keeping portals unobstructed', () => {
    // Portals along X=0 remain completely clear of boundary dematerialization!
    expect(computePlayerBoundaryFactor(0, ENTRANCE_Z).shouldTeleport).toBe(false);
    expect(computePlayerBoundaryFactor(0, EXIT_Z).shouldTeleport).toBe(false);
    expect(computePlayerBoundaryFactor(29.5, 0).dematerialize01).toBeGreaterThan(0.3);

    let warped = false;
    const col = createStationCollider([], [], {
      onBoundaryTeleport: () => { warped = true; },
    });
    const [rx, rz] = col.move([29.5, 0, 0], [BOUNDARY_TELEPORT_X + 0.5, 0, 0], 0.35, 1.8);
    expect(warped).toBe(true);
    expect(rx).toBe(BOUNDARY_RESPAWN_POS[0]);
    expect(rz).toBe(BOUNDARY_RESPAWN_POS[1]);
  });

  it('runs autonomous Sims motives, pairs nearby residents for overheard chatter, and adapts dialogue to narrative events', () => {
    const engine = new Sector9SimsEngine();
    const a = engine.registerSim({ id: 'a', name: 'Kiko', speciesLabel: 'Kitsune Sim', startAnchorId: 'noodle-east', social: 40 });
    const b = engine.registerSim({ id: 'b', name: 'Vex', speciesLabel: 'Future-Punk Sim', startAnchorId: 'noodle-south', social: 40 });
    const snap = sampleWorldCycle(40);
    const trolley = createTrolleyState(14);
    engine.update(0.1, 1.0, snap, trolley);
    expect(a.chatPartnerId).toBe('b');
    expect(b.chatPartnerId).toBe('a');
    expect(engine.activeChatter?.line).toContain('Kiko');

    const line = buildReactiveSimLine(
      a,
      snap,
      { orderedNoodles: false, visitedLoft: false, pulsedRooftopSignal: true, teleportedFromBoundary: false, secretsFound: 2 },
      ['Fallback line'],
      0,
    );
    expect(line).toContain('pirate transmitter');
  });

  it('supports walking smoothly up all 6 weaving staircases of The Static Spire from 1F Casino to 7F Cloud Nine Rooftop (37.4m)', () => {
    // 1F Casino floor
    let y = stationHeight(15.2, 18.5, 0.14);
    expect(y).toBeCloseTo(SPIRE_FLOORS[0], 2);

    // S1: 1F -> 2F Moss Balcony (X: 15.2 -> 6.6 along Z=18.5)
    for (let x = 15.2; x >= 6.6; x -= 0.4) y = stationHeight(x, 18.5, y);
    y = stationHeight(5.8, 18.5, y);
    expect(y).toBeCloseTo(SPIRE_FLOORS[1], 2);

    // S2: 2F -> 3F Teahouse (Flat landing at X=6.4 -> Exterior South Fire Escape X: 7.2 -> 15.6 along Z=28.2)
    y = stationHeight(6.4, 28.2, y);
    expect(y).toBeCloseTo(SPIRE_FLOORS[1], 2);
    for (let x = 7.2; x <= 15.6; x += 0.4) y = stationHeight(x, 28.2, y);
    y = stationHeight(15.6, 28.2, y);
    expect(y).toBeCloseTo(SPIRE_FLOORS[2], 2);

    // S3: 3F -> 4F Clockwork Pigeon Roost (Exterior East Gallery Z: 26.4 -> 18.0 along X=17.2)
    for (let z = 26.4; z >= 18.0; z -= 0.4) y = stationHeight(17.2, z, y);
    y = stationHeight(17.2, 18.0, y);
    expect(y).toBeCloseTo(SPIRE_FLOORS[3], 2);

    // S4: 4F -> 5F Midnight Vinyl Library (Exterior North Neon Bridge X: 15.6 -> 7.0 along Z=16.6)
    for (let x = 15.6; x >= 7.0; x -= 0.4) y = stationHeight(x, 16.6, y);
    y = stationHeight(7.0, 16.6, y);
    expect(y).toBeCloseTo(SPIRE_FLOORS[4], 2);

    // S5: 5F -> 6F Cloud Bonsai Bridge (Exterior West Cloud Stair Z: 18.4 -> 26.6 along X=5.6)
    for (let z = 18.4; z <= 26.6; z += 0.4) y = stationHeight(5.6, z, y);
    y = stationHeight(5.6, 26.6, y);
    expect(y).toBeCloseTo(SPIRE_FLOORS[5], 2);

    // S6: 6F -> 7F Cloud Nine Super Chill Rooftop Deck (Warm Cedar Stair X: 7.2 -> 15.6 along Z=26.4)
    for (let x = 7.2; x <= 15.6; x += 0.4) y = stationHeight(x, 26.4, y);
    y = stationHeight(11.4, 22.4, y);
    expect(y).toBeCloseTo(SPIRE_FLOORS[6], 2);
  });

  it('connects all 2F roofs in an unbroken 360-degree loop (including West Overpass), express ramp to Spire 2F, sit-able balconies, and trolley ride override', () => {
    // Walk across North Glass Sky-Bridge (NW Loft -> NE 2F Arcade) at Y = 4.4
    expect(stationHeight(0, -13.1, FLOOR_2_Y)).toBeCloseTo(FLOOR_2_Y, 2);
    // Walk South along East Boulevard Elevated Overpass (NE Arcade -> SE Gekko 2F Terrace) directly over trolley tracks!
    expect(stationHeight(12.2, 0, FLOOR_2_Y)).toBeCloseTo(FLOOR_2_Y, 2);
    expect(stationHeight(10.6, 12.2, FLOOR_2_Y)).toBeCloseTo(FLOOR_2_Y, 2);
    // Walk West across South Lantern Sky-Bridge to SW Analog Ghost 2F Listening Balcony!
    expect(stationHeight(0, 12.2, FLOOR_2_Y)).toBeCloseTo(FLOOR_2_Y, 2);
    expect(stationHeight(-10.5, 12.2, FLOOR_2_Y)).toBeCloseTo(FLOOR_2_Y, 2);
    // Walk North along NEW West Neon Sky-Overpass back to NW Deckard's 2F Stair Landing (complete 360° loop!)
    let westY = FLOOR_2_Y;
    for (let z = 8.2; z >= -7.0; z -= 0.5) {
      westY = stationHeight(-13.3, z, westY);
      expect(westY).toBeCloseTo(FLOOR_2_Y, 2);
    }
    // Walk South up the glass connector sky-ramp from SE Gekko 2F (4.4) -> Static Spire 2F Moss Balcony (6.4)!
    let rampY = FLOOR_2_Y;
    for (let z = 15.7; z <= 17.5; z += 0.3) rampY = stationHeight(11.1, z, rampY);
    rampY = stationHeight(11.1, 17.5, rampY);
    expect(rampY).toBeCloseTo(SPIRE_FLOORS[1], 2);

    // Plenty of scenic sit-able balconies across Ground, 2F Sky-Bridges, West Overpass, and Cloud Nine Summit
    expect(SIT_SPOTS.length).toBeGreaterThanOrEqual(14);

    // Collider overrideMove carries a seated trolley passenger smoothly with the moving tram!
    const col = createStationCollider([], [], {
      overrideMove: () => [-12.5, -2.5],
    });
    expect(col.move([7.4, 0.22, -3.2], [7.4, 0.22, -3.2], 0.35, 1.8)).toEqual([-12.5, -2.5]);
  });

  it('yields Cyber-Taxis before the Shibuya crosswalk on red, resumes on green, and wraps cleanly past Block 32', () => {
    const taxi: CyberTaxiSim = { x: -8.5, z: 4.0, dir: 1, maxSpeed: 6.0, speed: 6.0, honkCooldown: 0 };
    for (let i = 0; i < 40; i++) stepCyberTaxi(taxi, 0.05, true);
    expect(taxi.speed).toBeLessThan(0.2);
    expect(taxi.x).toBeLessThan(-5.0);

    // Resumes smoothly when crosswalk yields clear
    for (let i = 0; i < 30; i++) stepCyberTaxi(taxi, 0.05, false);
    expect(taxi.speed).toBeGreaterThan(4.5);

    // Wraps cleanly past Block 32 east edge back to west spawn
    taxi.x = 33.7;
    stepCyberTaxi(taxi, 0.1, false);
    expect(taxi.x).toBeLessThan(-30);
  });

  it('progresses Renard-B612 Golden Fox taming arc and drives Little Prince reactive Sims dialogue', () => {
    let stage = 0;
    expect(getFoxStageLine(stage)).toContain('tame me');
    stage = advanceFoxTaming(stage);
    expect(stage).toBe(1);
    expect(getFoxStageLine(stage)).toContain('four o\'clock');
    stage = advanceFoxTaming(stage);
    expect(stage).toBe(2);
    expect(getFoxStageLine(stage)).toContain('invisible to the eyes');
    stage = advanceFoxTaming(stage);
    expect(stage).toBe(FOX_TAMING_LINES.length - 1);
    expect(advanceFoxTaming(stage)).toBe(FOX_TAMING_LINES.length - 1);

    const engine = new Sector9SimsEngine();
    const sim = engine.registerSim({ id: 'p', name: 'Mina', speciesLabel: 'Neko Sim', startAnchorId: 'noodle-east' });
    const snap = sampleWorldCycle(40);
    const roseLine = buildReactiveSimLine(
      sim,
      snap,
      { orderedNoodles: false, visitedLoft: false, pulsedRooftopSignal: false, teleportedFromBoundary: false, tendedRose: true, foxTameStage: 0, secretsFound: 3 },
      ['Fallback'],
      0,
    );
    expect(roseLine).toContain('B-612 Rose');
  });

  it('keeps all expanded North/South/Flank & boundary-to-boundary Blender buildings clear of the N-S portal avenue, E-W boulevard, and each other', () => {
    expect(DISTRICT_BUILDING_FOOTPRINTS.length).toBeGreaterThanOrEqual(15);
    expect(BOUNDARY_BLENDER_BUILDINGS.length).toBeGreaterThanOrEqual(24);
    expect(SIT_SPOTS.length).toBeGreaterThanOrEqual(16);

    const allBuildings = [...DISTRICT_BUILDING_FOOTPRINTS, ...BOUNDARY_BLENDER_BUILDINGS];
    for (const b of allBuildings) {
      // Never encroach on the N-S pedestrian/portal avenue (X in [-4.5, +4.5])
      const clearsPedestrianAve = b.maxX < -PEDESTRIAN_HALF_WIDTH || b.minX > PEDESTRIAN_HALF_WIDTH;
      expect(clearsPedestrianAve, `${b.id} must clear N-S pedestrian avenue`).toBe(true);

      // Never encroach on the E-W vehicle/trolley boulevard (Z in [-5.8, +5.8])
      const clearsBoulevard = b.maxZ < -CROSS_ROAD_HALF_WIDTH || b.minZ > CROSS_ROAD_HALF_WIDTH;
      expect(clearsBoulevard, `${b.id} must clear E-W vehicle boulevard`).toBe(true);
    }

    // Zero overlaps between any two district or boundary Blender building footprints
    for (let i = 0; i < allBuildings.length; i++) {
      for (let j = i + 1; j < allBuildings.length; j++) {
        const a = allBuildings[i];
        const b = allBuildings[j];
        const overlapsX = a.minX < b.maxX && a.maxX > b.minX;
        const overlapsZ = a.minZ < b.maxZ && a.maxZ > b.minZ;
        expect(overlapsX && overlapsZ, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('connects all 3 street-to-Sub-1 descents, full Sub-1 tunnel network, Sub-2 Deep Geothermal Sump (-8.4m), and Clock Archive 2F Mezzanine seamlessly', () => {
    expect(SIT_SPOTS.length).toBeGreaterThanOrEqual(18);

    // 1. Descend U1 (SW Subway Concourse X: -7.8 -> -13.0 along Z=18.4) cleanly from 0.14m -> SUB_1_Y (-4.2m)
    let y = stationHeight(-7.8, 18.4, 0.14);
    for (let x = -7.8; x >= -13.2; x -= 0.4) {
      y = stationHeight(x, 18.4, y);
    }
    expect(y).toBeCloseTo(SUB_1_Y, 2);

    // 2. Walk North along the ENTIRE West Collector Tunnel (Z: 18.4 -> -17.8 at X=-12.4) staying at SUB_1_Y without snapping to street!
    for (let z = 18.4; z >= -17.8; z -= 1.0) {
      y = stationHeight(-12.4, z, y);
      expect(y).toBeCloseTo(SUB_1_Y, 2);
    }

    // 3. Climb back UP U2 (NW Sewer-Market Alley X: -13.0 -> -7.6 along Z=-17.8) smoothly to street level (0.14m)
    for (let x = -13.0; x <= -7.4; x += 0.4) {
      y = stationHeight(x, -17.8, y);
    }
    expect(y).toBeCloseTo(0.14, 2);

    // 4. Descend U3 (SE 1F Casino Basement Vault X: 13.2 -> 8.0 along Z=25.6) -> Central Spine -> Mid Cross-Gallery -> U4 -> Sub-2 (-8.4m)!
    let y3 = stationHeight(13.2, 25.6, 0.14);
    for (let x = 13.2; x >= 7.6; x -= 0.4) y3 = stationHeight(x, 25.6, y3);
    expect(y3).toBeCloseTo(SUB_1_Y, 2);
    // Cross SE Connector -> Central Spine -> North to Mid Cross-Gallery (Z: 25.6 -> 0.0 at X=0)
    for (let x = 7.6; x >= 0; x -= 0.8) {
      y3 = stationHeight(x, 25.6, y3);
      expect(y3).toBeCloseTo(SUB_1_Y, 2);
    }
    for (let z = 25.6; z >= -1.6; z -= 1.2) {
      y3 = stationHeight(0, z, y3);
      expect(y3).toBeCloseTo(SUB_1_Y, 2);
    }
    // Walk West into U4 Ramp (X: -5.3 -> -10.8 along Z=-1.6) down to Sub-Level 2 Deep Geothermal Sump (-8.4m)!
    for (let x = 0; x >= -11.2; x -= 0.4) {
      y3 = stationHeight(x, -1.6, y3);
    }
    expect(y3).toBeCloseTo(SUB_2_Y, 2);
    // Walk across Sub-2 Geothermal Turbine Hall (X: -11.2 -> +2.0 at Z=0) staying at SUB_2_Y!
    for (let x = -11.2; x <= 2.0; x += 0.8) {
      y3 = stationHeight(x, 0, y3);
      expect(y3).toBeCloseTo(SUB_2_Y, 2);
    }

    // 5. Climb Clock Archive interior stair (Z: -29.4 -> -34.6 along X=-14.0) onto 2F Clock-Gear Mezzanine (4.4m)!
    let cy = stationHeight(-14.0, -29.4, 0.0);
    for (let z = -29.4; z >= -34.8; z -= 0.4) cy = stationHeight(-14.0, z, cy);
    expect(cy).toBeCloseTo(FLOOR_2_Y, 2);
    expect(stationHeight(-10.8, -32.2, cy)).toBeCloseTo(FLOOR_2_Y, 2);
  });

  it('compacts multi-node GLBs by material, preserves articulated pivots, and batches static meshes into GPU instances', async () => {
    const THREE = await import('three/webgpu');
    const {
      compactStaticGltfScene,
      compactArticulatedGltfScene,
      buildInstancedGltfGroup,
      mergeStaticMeshesInGroup,
    } = await import('./perfBatch');
    const { createResourceBag } = await import('./city');

    const matA = new THREE.MeshStandardMaterial({ name: 'Steel', color: '#334155' });
    const matB = new THREE.MeshStandardMaterial({ name: 'Glow', color: '#22d3ee' });

    // 1. Static GLB with 12 meshes across 2 materials collapses to 2 merged meshes
    const raw = new THREE.Group();
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), i % 2 === 0 ? matA : matB);
      m.position.set(i * 2, 0, 0);
      raw.add(m);
    }
    const compacted = compactStaticGltfScene(raw, 'test-tower');
    expect(compacted.children).toHaveLength(2);

    // 2. GPU instancing 25 towers emits only 2 InstancedMesh draw calls!
    const transforms = Array.from({ length: 25 }, (_, i) => ({ x: i * 10, z: 0, ry: 0 }));
    const instGroup = buildInstancedGltfGroup(compacted, transforms, 'inst-towers');
    expect(instGroup.children).toHaveLength(2);
    expect((instGroup.children[0] as InstanceType<typeof THREE.InstancedMesh>).count).toBe(25);

    // 3. Articulated human compaction preserves named Head & ArmL pivots
    const human = new THREE.Group();
    const head = new THREE.Group();
    head.name = 'Head';
    head.position.set(0, 1.6, 0);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), matA));
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), matA));
    const armL = new THREE.Group();
    armL.name = 'ArmL';
    armL.position.set(-0.3, 1.3, 0);
    armL.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.1), matB));
    human.add(head, armL);
    const compHuman = compactArticulatedGltfScene(human, ['Head', 'ArmL']);
    expect(compHuman.getObjectByName('Head')?.children).toHaveLength(1);
    expect(compHuman.getObjectByName('ArmL')?.children).toHaveLength(1);

    // 4. Static group batcher skips animated objects while merging static siblings
    const res = createResourceBag();
    const grp = new THREE.Group();
    const animated = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1, 1, 1)), matA);
    grp.add(animated);
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1, 1, 1)), matA);
      s.position.set(i * 3, 0, 0);
      grp.add(s);
    }
    const batches = mergeStaticMeshesInGroup(grp, res, { skipObjects: new Set([animated]) });
    expect(batches).toBe(1);
    expect(grp.children).toHaveLength(2); // animated mesh + 1 merged static batch

    // 5. Vertex-color GLB compaction folds matte, metallic & emissive materials into <= 3 meshes
    const colorfulGlb = new THREE.Group();
    const mats = [
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.8, metalness: 0.1 }),
      new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.75, metalness: 0.15 }),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.25, metalness: 0.85 }),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.2, metalness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: '#22d3ee', emissive: '#22d3ee', emissiveIntensity: 2.0 }),
      new THREE.MeshStandardMaterial({ color: '#f43f5e', emissive: '#f43f5e', emissiveIntensity: 2.0 }),
    ];
    mats.forEach((m, i) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m);
      mesh.position.set(i * 2, 0, 0);
      colorfulGlb.add(mesh);
    });
    const foldedGlb = compactStaticGltfScene(colorfulGlb, 'folded-tower', { foldVertexColors: true });
    expect(foldedGlb.children).toHaveLength(3); // matte + metal + emissive

    // 6. Static solid-color folding collapses 6 different colored materials into 3 vertex-colored draws
    const solidGroup = new THREE.Group();
    mats.forEach((m, i) => {
      for (let k = 0; k < 2; k++) {
        const mesh = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1, 1, 1)), m);
        mesh.position.set(i * 2, k * 2, 0);
        solidGroup.add(mesh);
      }
    });
    const foldedBatches = mergeStaticMeshesInGroup(solidGroup, res, { foldSolidColors: true });
    expect(foldedBatches).toBe(3);
    expect(solidGroup.children).toHaveLength(3);

    res.dispose();
    matA.dispose();
    matB.dispose();
    for (const m of mats) m.dispose();
  });

  it('packs 100+ neon signs into one SignAtlas texture and merges static sign meshes into 1 draw call', async () => {
    const THREE = await import('three/webgpu');
    const { createResourceBag } = await import('./city');
    const { createSignAtlas, ShelfPacker } = await import('./signAtlas');

    const packer = new ShelfPacker(2048, 2048, 4);
    for (let i = 0; i < 110; i++) {
      const rect = packer.alloc(i % 5 === 0 ? 128 : 256, i % 5 === 0 ? 256 : 96);
      expect(rect).not.toBeNull();
    }
    expect(packer.getStats().count).toBe(110);

    const res = createResourceBag();
    const root = new THREE.Group();
    const atlas = createSignAtlas(res, { size: 2048 });
    for (let i = 0; i < 64; i++) {
      const rect = atlas.registerSign({
        width: 256,
        height: 96,
        bg: '#080e1f',
        border: '#22d3ee',
        style: i % 2 === 0 ? 'neon-marquee' : 'cloud-nine',
        lines: [{ text: `SIGN ${i}`, color: '#fde047', size: 20, y: 48 }],
      });
      expect(rect.u0).toBeGreaterThanOrEqual(0);
      expect(rect.u1).toBeLessThanOrEqual(1);
      expect(rect.v0).toBeGreaterThanOrEqual(0);
      expect(rect.v1).toBeLessThanOrEqual(1);
      expect(rect.v1).toBeGreaterThan(rect.v0);
      atlas.addSignQuad(root, rect, { worldW: 2.0, worldH: 0.75, x: i * 3, y: 2, z: 0 });
    }
    await atlas.finalizeAsync();
    expect(atlas.getSignCount()).toBe(64);
    expect(root.children).toHaveLength(1); // ALL 64 static signs merged into 1 single draw call!
    res.dispose();
  });

  it('instances 30 articulated characters, umbrellas, bio-parts, and dissolve cages into <= 24 GPU draw calls', async () => {
    const THREE = await import('three/webgpu');
    const { createResourceBag } = await import('./city');
    const { CharacterInstancePool } = await import('./characterPool');

    // Mock articulated cyber_human scene with all 6 pivots & TrenchCoat/NeonAccent/Skin materials
    const mockHuman = new THREE.Group();
    const coatMat = new THREE.MeshStandardMaterial({ name: 'TrenchCoat', color: '#1e293b' });
    const accentMat = new THREE.MeshStandardMaterial({ name: 'NeonAccent', color: '#22d3ee' });
    const skinMat = new THREE.MeshStandardMaterial({ name: 'HumanSkin', color: '#e6be9e' });
    for (const pName of ['Head', 'Torso', 'ArmL', 'ArmR', 'LegL', 'LegR']) {
      const p = new THREE.Group();
      p.name = pName;
      p.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.4, 0.2), pName === 'Head' ? skinMat : coatMat));
      if (pName === 'Torso') p.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), accentMat));
      mockHuman.add(p);
    }

    const res = createResourceBag();
    const pool = new CharacterInstancePool(mockHuman, res);
    const speciesList = ['future-punk', 'kitsune-hybrid', 'neko-hybrid', 'okami-hybrid', 'usagi-hybrid'] as const;
    const rigs = Array.from({ length: 30 }, (_, i) =>
      pool.allocate({
        species: speciesList[i % speciesList.length],
        skin: '#e6be9e',
        jacket: '#312e81',
        accent: '#22d3ee',
        pants: '#0f172a',
        hair: '#fb923c',
        wireColor: '#22d3ee',
      }, true),
    );
    pool.finalize();
    pool.syncMatrices();

    expect(pool.getCharacterCount()).toBe(30);
    expect(pool.getDrawCallCount()).toBeLessThanOrEqual(24);
    expect(pool.getDrawCallCount()).toBeGreaterThan(0);

    // Verify distance polygon dissolve updates cleanly without throwing
    rigs[0].applyDissolve({ solidOpacity: 0.1, wireOpacity: 0.85, visible: true });
    pool.syncMatrices();

    res.dispose();
    coatMat.dispose();
    accentMat.dispose();
    skinMat.dispose();
  });

  it('supports sprinting up and down all 3 monumental spiral staircases and widened ramps without ever falling through', () => {
    expect(SPIRAL_STAIRS).toHaveLength(3);
    for (const sp of SPIRAL_STAIRS) {
      const midR = (sp.innerR + sp.outerR) * 0.5;
      const steps = Math.round(Math.abs(sp.turns) * 32);
      // Climb UP the spiral continuously
      let yUp = sp.startY;
      for (let i = 0; i <= steps; i++) {
        const frac = i / steps;
        const angle = sp.startAngle + sp.turns * Math.PI * 2 * frac;
        const x = sp.cx + Math.cos(angle) * midR;
        const z = sp.cz + Math.sin(angle) * midR;
        yUp = stationHeight(x, z, yUp);
        const expected = sp.startY + (sp.endY - sp.startY) * frac;
        expect(Math.abs(yUp - expected)).toBeLessThan(0.5);
      }
      expect(yUp).toBeCloseTo(sp.endY, 1);

      // Walk DOWN the spiral continuously
      let yDown = sp.endY;
      for (let i = steps; i >= 0; i--) {
        const frac = i / steps;
        const angle = sp.startAngle + sp.turns * Math.PI * 2 * frac;
        const x = sp.cx + Math.cos(angle) * midR;
        const z = sp.cz + Math.sin(angle) * midR;
        yDown = stationHeight(x, z, yDown);
        const expected = sp.startY + (sp.endY - sp.startY) * frac;
        expect(Math.abs(yDown - expected)).toBeLessThan(0.6);
      }
      expect(yDown).toBeCloseTo(sp.startY, 1);
    }

    // High-altitude walkable Sky-Decks (22m, 58m, 115m, 185m) & 3x wider / 5x higher walk bounds
    expect(MEGACITY_WALK_BOUNDS.maxX).toBeGreaterThanOrEqual(160);
    expect(MEGACITY_WALK_BOUNDS.maxY).toBeGreaterThanOrEqual(220);
    expect(stationHeight(11.4, 10.6, SKY_STATION_Y)).toBeCloseTo(SKY_STATION_Y, 2);
    expect(stationHeight(22.8, 18.0, SKY_EXPRESS_Y)).toBeCloseTo(SKY_EXPRESS_Y, 2);
    expect(stationHeight(-21.0, -11.5, PENTHOUSE_Y)).toBeCloseTo(PENTHOUSE_Y, 2);
    expect(stationHeight(-21.0, -13.0, APEX_SPIRE_Y)).toBeCloseTo(APEX_SPIRE_Y, 2);
    // High-altitude flight clears street-level Block 32 warp out to ±150m
    expect(computePlayerBoundaryFactor(100, 100, 60).shouldTeleport).toBe(false);
    expect(computePlayerBoundaryFactor(160, 0, 60).shouldTeleport).toBe(true);
  });

  it('runs the 4-level underground + elevated subway/maglev network cleanly with station stops and sky orbits', () => {
    const lines = createSubwayNetwork();
    expect(lines).toHaveLength(4);
    const u01 = lines.find(l => l.id === 'U-01')!;
    const s03 = lines.find(l => l.id === 'S-03')!;

    let u01Stopped = false;
    const startAngle = s03.pos;
    for (let i = 0; i < 600; i++) {
      stepSubwayLine(u01, 0.05);
      stepSubwayLine(s03, 0.05);
      if (u01.arrivedEvent) u01Stopped = true;
    }
    expect(u01Stopped).toBe(true);
    expect(s03.pos).not.toBeCloseTo(startAngle, 2);
  });

  it('drives GTA-style multi-act storylines, Dwarf Fortress emergent artifacts/chronicle pages, wanted heat, and Woven Thread book wander', () => {
    expect(STORYLINES).toHaveLength(3);
    const engine = new Sector9StoryEngine();

    // Complete THE BLOCK 32 HEIST across all 4 acts
    expect(engine.recordTrigger('esper-scan')?.headline).toContain('ACT I');
    expect(engine.recordTrigger('sump-valve')?.headline).toContain('ACT II');
    expect(engine.getHeatStars()).toBeGreaterThanOrEqual(2);
    expect(engine.recordTrigger('cloud-nine-chill')?.headline).toContain('ACT III');
    const finale = engine.recordTrigger('apex-vault-visit');
    expect(finale?.isFinale).toBe(true);

    // Cycle to MIDNIGHT STREET SYNDICATE & verify objective snapshot
    const next = engine.cycleStoryline();
    expect(next.id).toBe('midnight-syndicate');
    const snap = engine.getActiveSnapshot(0, 0, 0);
    expect(snap.distanceMeters).toBeGreaterThan(0);

    // Step simulation long enough to trigger Dwarf Fortress emergent Fey Mood artifact + heat decay
    const initialHeat = engine.getHeatValue();
    let gotEmergent = false;
    for (let i = 0; i < 50; i++) {
      const res = engine.update(0.8);
      if (res.emergentToast) gotEmergent = true;
    }
    expect(gotEmergent).toBe(true);
    expect(engine.getHeatValue()).toBeLessThan(initialHeat);
    expect(engine.pages.length).toBeGreaterThanOrEqual(6);

    // Woven Thread Book-Wander samples smoothly across all narrative chapters
    expect(WOVEN_THREAD_PATH.length).toBeGreaterThanOrEqual(12);
    const p0 = Sector9StoryEngine.sampleWovenThread(0.0);
    const pMid = Sector9StoryEngine.sampleWovenThread(0.5);
    const pHigh = Sector9StoryEngine.sampleWovenThread(0.95);
    expect(p0.chapterTitle).toContain('Chapter I');
    expect(pMid.pos[1]).not.toBeCloseTo(p0.pos[1], 1);
    expect(pHigh.pos[1]).toBeGreaterThan(100);
  });
});
