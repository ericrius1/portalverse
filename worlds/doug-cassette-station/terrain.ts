import type { RoomCollider, Vec3Tuple } from '@portalverse/core/types';

export const ENTRANCE_Z = 36.25;
export const EXIT_Z = -36.25;

/**
 * Perpendicular Neo-Tokyo Intersection Layout:
 * - Main Player Pedestrian Avenue / Crosswalk runs North-South along Z (X in [-4.5, +4.5]), level at Y = 0.
 * - Perpendicular Neo-Tokyo Vehicle Boulevard & Sunken Trolley Rails run East-West along X (Z in [-5.8, +5.8]), level at Y = 0.
 * - Raised Neo-Tokyo Sidewalks (+0.14 m) occupy the four corner quadrants outside both corridors!
 * - Multi-Story Walkable Floors:
 *   - Floor 2 (Y = 4.40 m): NW "Deckard's Rain Loft" + West Catwalk & NE "Bio-Hybrid Synth Arcade Lounge"
 *   - Floor 3 (Y = 8.60 m): NW "Sky-Static Pirate Broadcast Deck & Rooftop Overlook"
 */
export const PEDESTRIAN_HALF_WIDTH = 4.5;
export const CROSS_ROAD_HALF_WIDTH = 5.8;

/** Floor heights for walkable multi-story, underground sub-levels & 5x-height sky-megacity decks */
export const FLOOR_2_Y = 4.4;
export const FLOOR_3_Y = 8.6;
export const SUB_1_Y = -4.2;
export const SUB_2_Y = -8.4;
export const SKY_STATION_Y = 22.0;
export const SKY_EXPRESS_Y = 58.0;
export const PENTHOUSE_Y = 115.0;
export const APEX_SPIRE_Y = 185.0;

/** 3x wider & 5x higher megacity walk/flight envelope passed to ctx.setWalkBounds */
export const MEGACITY_WALK_BOUNDS = {
  minX: -165,
  maxX: 165,
  minZ: -165,
  maxZ: 165,
  maxY: 235,
} as const;

/** Static Spire (Tallest Megatower reaching toward the Static Sky: 7 distinct walkable biomes!) */
export const SPIRE_MIN_X = 6.4;
export const SPIRE_MAX_X = 16.4;
export const SPIRE_MIN_Z = 17.4;
export const SPIRE_MAX_Z = 27.4;
export const SPIRE_CENTER = { x: 11.4, z: 22.4 } as const;
export const SPIRE_FLOORS = [0.14, 6.4, 12.6, 18.8, 25.0, 31.2, 37.4] as const;

/** Block 32 Polygon Dematerialization Boundary (East-West boulevard edges; N-S portals remain clear!) */
export const BOUNDARY_WARN_X = 21.5;
export const BOUNDARY_TELEPORT_X = 31.2;
export const BOUNDARY_WARN_Z_OFFROAD = 31.5;
export const BOUNDARY_TELEPORT_Z_OFFROAD = 37.5;
export const BOUNDARY_RESPAWN_POS: readonly [number, number] = [0, 6.2];

/** Street-level geometric stairwell cutout openings leading down into the Underhive Sub-Level 1 (-4.2 m)! */
export interface UndergroundOpening {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const UNDERGROUND_OPENINGS: ReadonlyArray<UndergroundOpening> = [
  // 1. SW Alley Subway Descent (between B-612 Mural & Walk-in Laundromat, descends West)
  { id: 'sw-subway', minX: -12.4, maxX: -7.8, minZ: 17.4, maxZ: 19.4 },
  // 2. NW Alley Sewer-Market Descent (between White Dragon Noodle Bar & Kowloon Izakaya, descends West)
  { id: 'nw-sewer', minX: -12.4, maxX: -7.8, minZ: -18.8, maxZ: -16.8 },
  // 3. SE Static Spire 1F Casino Basement Vault Descent (inside 1F South bay, descends West)
  { id: 'se-casino-vault', minX: 7.8, maxX: 13.4, minZ: 24.6, maxZ: 26.6 },
  // 4. Sunken Dwarf-Fortress Well-Spiral Open Shaft (Street <-> Sub-1 <-> Sub-2!)
  { id: 'dwarf-well-spiral-shaft', minX: -20.8, maxX: -14.3, minZ: 7.4, maxZ: 13.8 },
];

export function isInsideUndergroundOpening(x: number, z: number): boolean {
  for (const op of UNDERGROUND_OPENINGS) {
    if (x >= op.minX && x <= op.maxX && z >= op.minZ && z <= op.maxZ) return true;
  }
  return false;
}

/** Perpendicular East-West traffic & trolley lanes (all perpendicular to the player's Z path!). */
export const TROLLEY_TRACK_Z = -3.2;
export const SCOOTER_LANE_WEST_Z = 0.5;   // cruising East -> West (-X)
export const SCOOTER_LANE_EAST_Z = 3.5;   // cruising West -> East (+X)

/** Four Iconic Street-Corner Shops + NE Bus Stop framing the perpendicular boulevard! */
export const NOODLE_BAR_POS = { x: -10.2, z: -11.4 } as const;  // NW corner (Ground) + 2F Loft + 3F Rooftop
export const OPTICS_SHOP_POS = { x: 10.6, z: -14.8 } as const;  // NE corner (Walkable Clinic + 2F Synth Arcade)
export const BUS_STOP_POS = { x: 7.4, z: -7.5 } as const;       // NE curb right beside the East-West trolley tracks
export const ANALOG_SHOP_POS = { x: -10.2, z: 12.2 } as const;  // SW corner (Walkable CRT & Cassette Shop)
export const CONBINI_POS = { x: 10.2, z: 12.2 } as const;       // SE corner (Walkable Gekko Mart 24H)

/** The Little Prince & Underhive Iconic Landmarks woven across all vertical layers of Sector 9! */
export const ROSE_SHRINE_SKYBRIDGE_POS = { x: 0.0, y: FLOOR_2_Y, z: -13.75 } as const;
export const ROSE_SHRINE_SUMMIT_POS = { x: 8.2, y: SPIRE_FLOORS[6], z: 19.0 } as const;
export const GOLDEN_FOX_POS = { x: -5.6, y: 0.14, z: 8.2 } as const;
export const DESERT_WELL_POS = { x: 6.1, y: 0.14, z: 16.4 } as const;
export const TAKOYAKI_CART_POS = { x: -6.3, y: 0.14, z: 24.8 } as const;
export const SYNTH_BUSKER_POS = { x: 6.1, y: 0.14, z: -22.8 } as const;
export const STAR_POSTBOX_POS = { x: 6.2, y: 0.0, z: -30.2 } as const;
export const SUB_CISTERN_POS = { x: 6.4, y: SUB_1_Y, z: 17.8 } as const;
export const SUB_TURBINE_VALVE_POS = { x: -2.4, y: SUB_2_Y, z: 0.0 } as const;
export const SUB_STATION_POS = { x: 0.0, y: SUB_1_Y, z: -12.0 } as const;
export const FORTRESS_FORGE_POS = { x: -10.4, y: SUB_2_Y, z: 4.8 } as const;
export const SKY_STATION_POS = { x: 11.4, y: SKY_STATION_Y, z: 10.6 } as const;
export const SKY_EXPRESS_POS = { x: 22.8, y: SKY_EXPRESS_Y, z: 18.0 } as const;
export const PENTHOUSE_POS = { x: -21.0, y: PENTHOUSE_Y, z: -11.5 } as const;
export const APEX_VAULT_POS = { x: -21.0, y: APEX_SPIRE_Y, z: -13.0 } as const;

/** 24 Hidden Blade Runner, Dwarf Fortress, GTA & Little Prince Secrets across Underhive, Subways, Spirals & Stratosphere! */
export const EASTER_EGGS: ReadonlyArray<{
  id: string;
  name: string;
  location: string;
  lore: string;
  x: number;
  y: number;
  z: number;
  color: string;
}> = [
  {
    id: 'origami-unicorn',
    name: 'Foil Origami Unicorn',
    location: 'by the White Dragon Noodle counter',
    lore: '"Too bad she won\'t live... but then again, who does?"',
    x: -6.4,
    y: 0.14,
    z: -7.9,
    color: '#e2e8f0',
  },
  {
    id: 'dead-channel-tape',
    name: 'Cassette: DEAD CHANNEL 88',
    location: 'inside Analog Ghost\'s CRT shrine',
    lore: 'Labelled: "When the rain parts, look up. The sky is tuned to a dead channel."',
    x: -10.6,
    y: 0.14,
    z: 12.6,
    color: '#22d3ee',
  },
  {
    id: 'ocular-scanner',
    name: 'Voight-Class Iris Scanner',
    location: 'inside Kuro\'s Bio-Mod Clinic',
    lore: 'Frozen screen reads: "BASELINE: TORTOISE IN DESERT — EMOTIONAL RESPONSE DETECTED."',
    x: 10.8,
    y: 0.14,
    z: -14.8,
    color: '#34d399',
  },
  {
    id: 'trolley-pass-404',
    name: 'Trolley Pass #404',
    location: 'on the Sector 9 Tram Stop bench',
    lore: 'Stamped: "DESTINATION: BEYOND BLOCK 32 — PASSENGERS DISSOLVE INTO POLYGONS."',
    x: 9.4,
    y: 0.14,
    z: -7.5,
    color: '#f472b6',
  },
  {
    id: 'mochi-x',
    name: 'Stray Bio-Cat Mochi-X',
    location: 'inside Gekko Mart 24H Conbini',
    lore: 'Its tiny glowing ear-tag blinks: "PROPERTY OF NO ONE • 9 LIVES LEFT."',
    x: 10.5,
    y: 0.14,
    z: 13.8,
    color: '#fbbf24',
  },
  {
    id: 'esper-case-2049',
    name: 'Esper Case File #2049',
    location: 'in Deckard\'s 2nd-Floor Rain Loft',
    lore: 'Zoomed street photo proves every resident in Sector 9 shares one recurring memory loop.',
    x: -10.2,
    y: FLOOR_2_Y,
    z: -12.6,
    color: '#38bdf8',
  },
  {
    id: 'pirate-signal-log',
    name: 'Pirate Signal Log #09',
    location: 'on the 3rd-Floor Rooftop Broadcast Deck',
    lore: '"Transmitting at 88.4 MHz into the static sky — someone outside the simulation answered."',
    x: -10.2,
    y: FLOOR_3_Y,
    z: -11.4,
    color: '#fb7185',
  },
  {
    id: 'cloud-nine-cassette',
    name: 'Cloud Nine Summit Tape',
    location: 'by the fire-pit atop the 7th-Floor Static Spire Rooftop',
    lore: '"You made it above the acid rain. Stay awhile — listen to the sky hum in B-major."',
    x: 11.4,
    y: SPIRE_FLOORS[6],
    z: 22.4,
    color: '#fde047',
  },
  {
    id: 'b612-glass-rose',
    name: 'Rose of Asteroid B-612',
    location: 'inside the glass bell-jar conservatory on the 2F North Sky-Bridge',
    lore: '"It is the time you have wasted for your rose that makes your rose so important."',
    x: ROSE_SHRINE_SKYBRIDGE_POS.x,
    y: ROSE_SHRINE_SKYBRIDGE_POS.y,
    z: ROSE_SHRINE_SKYBRIDGE_POS.z + 0.65,
    color: '#fb7185',
  },
  {
    id: 'box-with-sheep',
    name: 'Drawing #2: Crate with Three Air Holes',
    location: 'inside the walk-in Sector 9 Police Koban evidence bay',
    lore: '"This is only his box. The sheep you asked for is inside — logged as Unclaimed Contraband #612."',
    x: 12.2,
    y: 0.0,
    z: 33.4,
    color: '#fcd34d',
  },
  {
    id: 'golden-scarf-note',
    name: 'Aviator\'s Star-Bell Chart (B-612)',
    location: 'beside the Rose Conservatory atop Cloud Nine 7F Summit',
    lore: '"In one of the stars I shall be living. In one of them I shall be laughing — 500 million little bells."',
    x: ROSE_SHRINE_SUMMIT_POS.x,
    y: ROSE_SHRINE_SUMMIT_POS.y,
    z: ROSE_SHRINE_SUMMIT_POS.z + 0.85,
    color: '#fde047',
  },
  {
    id: 'clock-orrery-key',
    name: 'Astronomer\'s Brass Orrery Key',
    location: 'on the 2F Clock-Gear Balcony inside the B-612 Clock Archive',
    lore: '"1909 Observation Log: Nobody believed the astronomer until he wore a corporate raincoat."',
    x: -10.8,
    y: FLOOR_2_Y,
    z: -32.2,
    color: '#f59e0b',
  },
  {
    id: 'underhive-cistern-pearl',
    name: 'Subterranean Well-Spring Ledger',
    location: 'inside the Sub-1 Underhive B-612 Cistern (-4.2 m below street)',
    lore: '"The desert well above draws directly from this sunken aquifer beneath Sector 9."',
    x: 6.4,
    y: SUB_1_Y,
    z: 16.4,
    color: '#38bdf8',
  },
  {
    id: 'sump-smuggler-reel',
    name: 'Necromunda Sump Tape #00',
    location: 'inside the Sub-2 Deep Geothermal Turbine Vault (-8.4 m below street)',
    lore: '"Recorded beneath the coolant turbines: the old city wasn\'t demolished — they just built five more on top."',
    x: 1.6,
    y: SUB_2_Y,
    z: -4.4,
    color: '#f97316',
  },
  // --- 10 NEW MEGACITY, SUBWAY, FORTRESS SPIRAL & STRATOSPHERE SECRETS (15..24) ---
  {
    id: 'subway-u01-token',
    name: 'Line U-01 Copper Maglev Token',
    location: 'on the Sub-1 Sector 9 Underground Subway platform (-4.2 m)',
    lore: 'Stamped: "LINE U-01 DEEP LOOP — RUNS FOREVER THROUGH BURIED FORTRESS ARCHES."',
    x: 2.2,
    y: SUB_1_Y,
    z: -12.4,
    color: '#38bdf8',
  },
  {
    id: 'dwarf-engraved-slab',
    name: 'Engraved Basalt Chronicle Slab #I',
    location: 'at the base of the Sunken Fortress Well-Spiral (-8.4 m)',
    lore: 'Carved in fine obsidian: "In Year 2049, Machinist Ryo struck magma-steam and forged a masterwork brass lantern."',
    x: -14.8,
    y: SUB_2_Y,
    z: 8.6,
    color: '#fb923c',
  },
  {
    id: 'fey-mood-cassette',
    name: 'Artifact: Rain-Singing Masterwork Tape',
    location: 'on the 2F Sunken Fortress Spiral Overlook (4.4 m)',
    lore: 'Menaces with spikes of chrome & copper wire. An image of a golden fox watching five trains is etched on the shell.',
    x: -15.6,
    y: FLOOR_2_Y,
    z: 10.6,
    color: '#facc15',
  },
  {
    id: 'monorail-m02-pass',
    name: 'Line M-02 Sky-Viaduct Conductor Key',
    location: 'on the Mid-Air Sky-Rail Station Platform (22.0 m)',
    lore: '"Override code for Elevated Viaduct M-02 — watch the red trains slice the acid fog right at eye level."',
    x: 11.4,
    y: SKY_STATION_Y,
    z: 10.8,
    color: '#fb7185',
  },
  {
    id: 'helix-brass-astrolabe',
    name: 'Spire Sky-Helix Brass Astrolabe',
    location: 'mid-climb on the Grand Spire Sky-Helix bridge to Cloud Nine (37.4 m)',
    lore: '"Maps every hover-car skyway from the noodle alleys to the 220-meter Tyrell arcologies."',
    x: 19.6,
    y: SPIRE_FLOORS[6],
    z: 26.4,
    color: '#f59e0b',
  },
  {
    id: 'sky-express-manifest',
    name: 'Shinkansen Line S-03 Black Manifest',
    location: 'on the Sky-Express Observation Deck (58.0 m)',
    lore: '"Cargo Car 04 carries zero passengers — only 612 sealed glass bell-jars humming in B-major."',
    x: 22.8,
    y: SKY_EXPRESS_Y,
    z: 18.2,
    color: '#22d3ee',
  },
  {
    id: 'skybridge-syndicate-chip',
    name: 'Syndicate Heist Ledger Chip',
    location: 'midpoint of the 58m Grand Canyon Sky-Bridge',
    lore: '"Encrypted ledger linking Lucky Static Casino payouts directly to the Corporate Penthouse Vault."',
    x: 1.0,
    y: SKY_EXPRESS_Y,
    z: 2.0,
    color: '#c084fc',
  },
  {
    id: 'penthouse-spinner-fob',
    name: 'Executive Spinner Ignition Fob',
    location: 'on the Corporate Penthouse Sky-Deck (115.0 m)',
    lore: '"Clearance: SKYWAY TIER 5–6. Automatically parts police spinner patrols for 90 seconds."',
    x: -21.0,
    y: PENTHOUSE_Y,
    z: -11.4,
    color: '#fde047',
  },
  {
    id: 'barge-beacon-core',
    name: 'Cargo Barge Homing Crystal',
    location: 'at the Corporate Penthouse East Landing Pad (115.0 m)',
    lore: '"Pulsing amber crystal guiding heavy twin-hull freight barges through the upper smog canyons."',
    x: -11.5,
    y: PENTHOUSE_Y,
    z: -20.0,
    color: '#34d399',
  },
  {
    id: 'apex-crown-archive',
    name: 'Stratosphere Apex Crown Archive',
    location: 'inside the Stratosphere Apex Citadel Vault (185.0 m)',
    lore: '"Above every hover-car, hyper-maglev & storm cloud — the entire Sector 9 Chronicle glows like an open book."',
    x: -21.0,
    y: APEX_SPIRE_Y,
    z: -13.0,
    color: '#f472b6',
  },
];

export interface WalkableDeck {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
}

export interface StairRamp {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  startCoord: number;
  endCoord: number;
  startY: number;
  endY: number;
}

/**
 * True Walkable Spiral Staircase Primitive:
 * Multi-turn helical ramp with generous width (2.2m–3.5m) so players can sprint up or down
 * smoothly between subterranean fortresses, street level, Cloud Nine, and stratosphere decks!
 */
export interface SpiralStair {
  id: string;
  label: string;
  style: 'dwarf-basalt' | 'cyber-helix' | 'citadel-obsidian';
  cx: number;
  cz: number;
  innerR: number;
  outerR: number;
  startY: number;
  endY: number;
  /** Angle (radians, atan2(dz, dx)) at startY */
  startAngle: number;
  /** Number of full 360° revolutions (positive = counter-clockwise in XZ, negative = clockwise) */
  turns: number;
}

export const SPIRAL_STAIRS: ReadonlyArray<SpiralStair> = [
  // 1. Sunken Dwarf-Fortress Well-Spiral: Sub-2 (-8.4m) <-> Sub-1 (-4.2m) <-> Street (0.14m) <-> 2F SW Analog (4.4m)
  {
    id: 'dwarf-well-spiral',
    label: 'Sunken Fortress Basalt Well-Spiral',
    style: 'dwarf-basalt',
    cx: -17.5,
    cz: 10.6,
    innerR: 0.72,
    outerR: 3.15,
    startY: SUB_2_Y,
    endY: FLOOR_2_Y,
    startAngle: 0,
    turns: 2.5,
  },
  // 2. Grand Spire Sky-Helix: Street (0.14m) <-> Sky-Station (22m) <-> Cloud Nine (37.4m) <-> Sky-Express (58m)
  {
    id: 'spire-sky-helix',
    label: 'Grand Spire Brass & Glass Sky-Helix',
    style: 'cyber-helix',
    cx: 22.8,
    cz: 26.4,
    innerR: 0.9,
    outerR: 3.65,
    startY: 0.14,
    endY: SKY_EXPRESS_Y,
    startAngle: Math.PI,
    turns: 10.0,
  },
  // 3. Citadel Stratosphere Spiral: Sky-Express (58m) <-> Corporate Penthouse (115m) <-> Stratosphere Apex (185m)
  {
    id: 'citadel-apex-spiral',
    label: 'Stratosphere Citadel Obsidian Helix',
    style: 'citadel-obsidian',
    cx: -21.0,
    cz: -20.0,
    innerR: 1.05,
    outerR: 4.55,
    startY: SKY_EXPRESS_Y,
    endY: APEX_SPIRE_Y,
    startAngle: 0,
    turns: 18.0,
  },
];

/** Ordered "Woven Thread" promenade waypoints linking every z-level & narrative chapter like pages in a book. */
export interface ThreadWaypoint {
  id: string;
  chapterTitle: string;
  district: string;
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  /** Short poetic chronicle flavor for Idle Book-Wander mode */
  chronicleNote: string;
}

export const WOVEN_THREAD_PATH: ReadonlyArray<ThreadWaypoint> = [
  {
    id: 'page-crosswalk',
    chapterTitle: 'Chapter I · The Rain-Slicked Crosswalk',
    district: 'Sector 9 Crossroads (0 m)',
    x: 0.0, y: 0.0, z: 14.0, lookX: 0.0, lookY: 3.2, lookZ: -12.0,
    chronicleNote: 'Acid rain stitches golden neon reflections across the Shibuya stripes while Line 09 sparks along the sunken rails.',
  },
  {
    id: 'page-noodles',
    chapterTitle: 'Chapter II · Steam at White Dragon',
    district: 'NW Noodle Counter (0.14 m)',
    x: -4.2, y: 0.14, z: -10.5, lookX: -10.2, lookY: 1.8, lookZ: -11.4,
    chronicleNote: 'Chef Kenta ladles luminous broth beneath red lanterns; every regular remembers a slightly different city.',
  },
  {
    id: 'page-fox-well',
    chapterTitle: 'Chapter III · The Golden Fox & Desert Well',
    district: 'B-612 Alleyway (0.14 m)',
    x: -3.2, y: 0.14, z: 9.2, lookX: -5.6, lookY: 1.0, lookZ: 8.2,
    chronicleNote: 'Renard-B612 watches the traffic lights tick like brass clockwork, waiting to be tamed before four o’clock.',
  },
  {
    id: 'page-subway-u01',
    chapterTitle: 'Chapter IV · Line U-01 Subterranean Maglev',
    district: 'Underhive Sub-1 Station (-4.2 m)',
    x: -1.8, y: SUB_1_Y, z: -11.8, lookX: 3.0, lookY: SUB_1_Y + 1.6, lookZ: -12.0,
    chronicleNote: 'Beneath the wet asphalt, brushed-steel subway cars scream past carved fortress arches and cistern pipes.',
  },
  {
    id: 'page-sump-forge',
    chapterTitle: 'Chapter V · The Deep Geothermal Fortress',
    district: 'Sub-2 Sump Vault (-8.4 m)',
    x: -6.8, y: SUB_2_Y, z: 1.6, lookX: -2.4, lookY: SUB_2_Y + 1.5, lookZ: 0.0,
    chronicleNote: 'Engraved basalt slabs line the coolant turbines—proof that Sector 9 was carved downward before it grew skyward.',
  },
  {
    id: 'page-well-spiral',
    chapterTitle: 'Chapter VI · Ascending the Basalt Well-Spiral',
    district: 'Sunken Fortress Spiral (1.8 m)',
    x: -15.4, y: 1.8, z: 11.4, lookX: -17.5, lookY: 3.5, lookZ: 10.6,
    chronicleNote: 'Wide hammered-bronze treads coil upward around a glowing magma conduit, lifting wanderers out of the deep.',
  },
  {
    id: 'page-skybridge-2f',
    chapterTitle: 'Chapter VII · The 360° Lantern Sky-Bridges',
    district: '2F Elevated Loop (4.4 m)',
    x: 0.0, y: FLOOR_2_Y, z: -13.0, lookX: -9.5, lookY: FLOOR_2_Y + 1.4, lookZ: -12.0,
    chronicleNote: 'Above the scooters and umbrellas, glass walkways knit Deckard’s Loft, the Synth Arcade, and the Rose Conservatory into one thread.',
  },
  {
    id: 'page-pirate-roof',
    chapterTitle: 'Chapter VIII · 88.4 MHz Dead-Channel Roof',
    district: '3F Pirate Broadcast Deck (8.6 m)',
    x: -8.6, y: FLOOR_3_Y, z: -11.0, lookX: -10.2, lookY: FLOOR_3_Y + 2.2, lookZ: -13.0,
    chronicleNote: 'An illegal dish hums into the storm clouds; when pulsed, the static sky parts to reveal 500 million laughing bells.',
  },
  {
    id: 'page-sky-station',
    chapterTitle: 'Chapter IX · Elevated Viaduct M-02',
    district: 'Mid-Air Sky-Rail Station (22.0 m)',
    x: 11.4, y: SKY_STATION_Y, z: 11.8, lookX: 0.0, lookY: 19.5, lookZ: 0.0,
    chronicleNote: 'Crimson monorail trains carve across the neon mist while yellow hover-cabs and police spinners weave below.',
  },
  {
    id: 'page-cloud-nine',
    chapterTitle: 'Chapter X · Cloud Nine Rooftop Sanctuary',
    district: '7F Static Spire Summit (37.4 m)',
    x: 12.8, y: SPIRE_FLOORS[6], z: 23.6, lookX: 8.2, lookY: SPIRE_FLOORS[6] + 1.8, lookZ: 19.0,
    chronicleNote: 'Above the acid downpour, cedar embers and an onsen pool warm the summit beside the glass-jar rose of B-612.',
  },
  {
    id: 'page-sky-express',
    chapterTitle: 'Chapter XI · Shinkansen Line S-03 Overlook',
    district: 'Sky-Express Deck (58.0 m)',
    x: 20.5, y: SKY_EXPRESS_Y, z: 17.5, lookX: -12.0, lookY: 62.0, lookZ: -12.0,
    chronicleNote: 'Double-decker cobalt sky-trains ring the arcology canyon while twin-hull cargo barges thunder past the glass.',
  },
  {
    id: 'page-penthouse',
    chapterTitle: 'Chapter XII · Corporate Penthouse Sky-Deck',
    district: 'Executive Spire Tier (115.0 m)',
    x: -18.5, y: PENTHOUSE_Y, z: -12.2, lookX: 12.0, lookY: 120.0, lookZ: 14.0,
    chronicleNote: 'Armored sky-limos dock beside obsidian gardens; far below, Sector 9 glitters like a circuit board in rain.',
  },
  {
    id: 'page-apex-vault',
    chapterTitle: 'Chapter XIII · The Stratosphere Apex Citadel',
    district: 'Apex Crown Deck (185.0 m)',
    x: -18.0, y: APEX_SPIRE_Y, z: -18.5, lookX: 8.0, lookY: 175.0, lookZ: 10.0,
    chronicleNote: 'Hyper-maglev streaks burn magenta across 220-meter megapyramids—the whole living chronicle turns another page.',
  },
];

/**
 * Stacked 2nd & 3rd Floor Walkable Slabs:
 * Only engage when player's feet (`fromY`) are near or above the slab (within 1.05 m below),
 * so players walk cleanly underneath at ground level AND climb seamlessly up the stairs!
 */
export const WALKABLE_DECKS: ReadonlyArray<WalkableDeck> = [
  // NW 2nd Floor: Deckard's Rain Loft interior + West fire-escape landing catwalk
  { minX: -15.4, maxX: -6.1, minZ: -15.2, maxZ: -7.55, topY: FLOOR_2_Y },
  // NW 2nd Floor top stair landing (South-West corner — joins seamlessly with West Neon Sky-Overpass!)
  { minX: -15.4, maxX: -12.2, minZ: -7.65, maxZ: -6.15, topY: FLOOR_2_Y },
  // NW 3rd Floor: Sky-Static Pirate Broadcast Rooftop Overlook
  { minX: -14.4, maxX: -6.1, minZ: -15.2, maxZ: -7.55, topY: FLOOR_3_Y },
  // NW 3rd Floor top stair landing (West-North catwalk entry)
  { minX: -15.4, maxX: -14.2, minZ: -9.4, maxZ: -7.55, topY: FLOOR_3_Y },
  // NE 2nd Floor: Bio-Hybrid Synth Arcade & Vinyl Lounge + East stair landing
  { minX: 7.4, maxX: 14.8, minZ: -18.4, maxZ: -11.1, topY: FLOOR_2_Y },
  // NE 2nd Floor top stair landing
  { minX: 13.2, maxX: 14.8, minZ: -11.2, maxZ: -9.55, topY: FLOOR_2_Y },

  // --- INTER-BUILDING SKY-BRIDGES & 2F BALCONY TERRACES (Complete 360° elevated city loop!) ---
  // North Glass Sky-Bridge: NW Deckard's 2F Loft <-> NE 2F Synth Arcade (Y = 4.4)
  { minX: -6.3, maxX: 7.6, minZ: -14.3, maxZ: -11.9, topY: FLOOR_2_Y },
  // East Boulevard Elevated Overpass: NE 2F Synth Arcade <-> SE Gekko 2F Rooftop Bistro (over trolley!)
  { minX: 10.9, maxX: 13.5, minZ: -11.2, maxZ: 8.7, topY: FLOOR_2_Y },
  // SE Gekko 2F Rooftop Bistro Balcony Terrace (above Gekko Mart 24H)
  { minX: 7.2, maxX: 14.0, minZ: 8.5, maxZ: 15.9, topY: FLOOR_2_Y },
  // South Lantern Sky-Bridge: SE Gekko 2F Terrace <-> SW Analog Ghost 2F Listening Balcony
  { minX: -7.5, maxX: 7.5, minZ: 10.9, maxZ: 13.5, topY: FLOOR_2_Y },
  // SW Analog Ghost 2F Rooftop Listening Balcony & Terrace
  { minX: -14.0, maxX: -7.1, minZ: 8.5, maxZ: 15.9, topY: FLOOR_2_Y },
  // SW 2F top stair landing
  { minX: -14.4, maxX: -12.2, minZ: 7.0, maxZ: 8.7, topY: FLOOR_2_Y },
  // West Neon Sky-Overpass: SW Analog 2F Landing <-> NW Deckard 2F Landing (completes 360° loop!)
  { minX: -14.4, maxX: -12.2, minZ: -6.4, maxZ: 7.3, topY: FLOOR_2_Y },

  // --- THE STATIC SPIRE (7 Walkable Biome Floors reaching toward the Static Sky!) ---
  // 2F (Y = 6.4): Moss & Firefly Terrarium + West/South exterior balcony
  { minX: 4.8, maxX: 16.4, minZ: 17.3, maxZ: 29.0, topY: SPIRE_FLOORS[1] },
  // 3F (Y = 12.6): Kowloon Lantern Teahouse & Koi Pond + South/East exterior balconies
  { minX: 6.4, maxX: 18.1, minZ: 17.4, maxZ: 29.0, topY: SPIRE_FLOORS[2] },
  // 4F (Y = 18.8): Clockwork Drone & Pigeon Roost + East/North exterior catwalks
  { minX: 6.4, maxX: 18.1, minZ: 15.8, maxZ: 27.4, topY: SPIRE_FLOORS[3] },
  // 5F (Y = 25.0): Midnight Vinyl & Floating Library Loft + North/West exterior balconies
  { minX: 4.8, maxX: 16.4, minZ: 15.8, maxZ: 27.4, topY: SPIRE_FLOORS[4] },
  // 6F (Y = 31.2): Cloud-Breaker Bonsai & Butterfly Mist Bridge + West balcony
  { minX: 4.8, maxX: 16.4, minZ: 17.4, maxZ: 27.4, topY: SPIRE_FLOORS[5] },
  // 7F SUMMIT (Y = 37.4): Cloud Nine Super Chill Rooftop Sanctuary!
  { minX: 5.4, maxX: 17.4, minZ: 16.4, maxZ: 28.4, topY: SPIRE_FLOORS[6] },

  // --- NORTH DISTRICT WALK-IN 2F BALCONY: ASTRONOMER'S B-612 CLOCK ARCHIVE MEZZANINE (Y = 4.4) ---
  { minX: -13.2, maxX: -7.6, minZ: -35.4, maxZ: -29.0, topY: FLOOR_2_Y },
  { minX: -15.0, maxX: -13.0, minZ: -35.5, maxZ: -34.2, topY: FLOOR_2_Y },

  // --- UNDERHIVE SUB-LEVEL 1 (Y = -4.2 m): TRANSIT SPINE, SEWER-MARKET & B-612 CISTERN ---
  { minX: -4.4, maxX: 4.4, minZ: -20.2, maxZ: 27.2, topY: SUB_1_Y },
  { minX: -14.4, maxX: -10.8, minZ: -20.2, maxZ: 20.6, topY: SUB_1_Y },
  { minX: -14.4, maxX: 10.6, minZ: -19.6, maxZ: -16.0, topY: SUB_1_Y },
  // Mid Cross-Gallery split cleanly around Sub-1->Sub-2 West Sump Ramp (X:-11.0..-5.2, Z:-2.6..-0.6)
  { minX: -14.4, maxX: 12.6, minZ: -0.6, maxZ: 3.2, topY: SUB_1_Y },
  { minX: -5.3, maxX: 12.6, minZ: -3.2, maxZ: -0.5, topY: SUB_1_Y },
  { minX: -14.4, maxX: -10.9, minZ: -3.2, maxZ: -0.5, topY: SUB_1_Y },
  { minX: -14.4, maxX: 9.0, minZ: 15.2, maxZ: 20.2, topY: SUB_1_Y },
  { minX: -4.4, maxX: 9.4, minZ: 23.6, maxZ: 27.2, topY: SUB_1_Y },

  // --- UNDERHIVE SUB-LEVEL 2 (Y = -8.4 m): DEEP GEOTHERMAL SUMP & CONTRABAND TURBINE HALL ---
  { minX: -18.8, maxX: 3.6, minZ: -7.2, maxZ: 12.6, topY: SUB_2_Y },

  // --- SUNKEN FORTRESS BASALT WELL-SPIRAL CONNECTOR LANDINGS (Kisses outer rim X = -14.35 cleanly!) ---
  { minX: -14.8, maxX: -13.2, minZ: 8.4, maxZ: 13.0, topY: SUB_1_Y },
  { minX: -14.8, maxX: -13.2, minZ: 8.4, maxZ: 13.0, topY: FLOOR_2_Y },

  // --- HIGH-ALTITUDE WALKABLE MEGACITY SKY-DECKS & GRAND SPIRAL BRIDGES (22m, 37.4m, 58m, 115m, 185m!) ---
  // 1. Mid-Air Monorail Station Deck (Y = 22.0 m) overlooking Line M-02 Viaduct + bridge kissing Spire Sky-Helix South/North rim!
  { minX: 5.0, maxX: 25.5, minZ: 7.4, maxZ: 14.6, topY: SKY_STATION_Y },
  { minX: 19.6, maxX: 26.0, minZ: 14.0, maxZ: 23.1, topY: SKY_STATION_Y },
  // 2. Cloud Nine 7F East Sky-Bridge linking Static Spire 7F (37.4m) <-> Grand Spire Sky-Helix West rim!
  { minX: 16.0, maxX: 19.6, minZ: 22.8, maxZ: 29.2, topY: SPIRE_FLOORS[6] },
  // 3. Sky-Express Observation Deck (Y = 58.0 m) + Sleek 6m-wide Grand Canyon Sky-Bridge to Citadel Apex Spiral!
  { minX: 15.0, maxX: 29.5, minZ: 13.5, maxZ: 23.0, topY: SKY_EXPRESS_Y },
  { minX: -2.5, maxX: 16.0, minZ: 12.5, maxZ: 18.5, topY: SKY_EXPRESS_Y },
  { minX: -3.5, maxX: 3.5, minZ: -23.0, maxZ: 14.0, topY: SKY_EXPRESS_Y },
  { minX: -16.8, maxX: -2.5, minZ: -24.5, maxZ: -15.5, topY: SKY_EXPRESS_Y },
  // 4. Corporate Penthouse Sky-Deck (Y = 115.0 m) kissing Citadel Spiral East/South rim (clear of shaft!)
  { minX: -32.0, maxX: -8.0, minZ: -15.8, maxZ: -6.0, topY: PENTHOUSE_Y },
  { minX: -16.8, maxX: -8.0, minZ: -28.0, maxZ: -15.0, topY: PENTHOUSE_Y },
  // 5. Stratosphere Apex Citadel Vault Deck (Y = 185.0 m) framing the open Citadel Spiral stairwell cleanly!
  { minX: -31.0, maxX: -11.0, minZ: -15.6, maxZ: -9.5, topY: APEX_SPIRE_Y },
  { minX: -16.6, maxX: -11.0, minZ: -30.0, maxZ: -15.0, topY: APEX_SPIRE_Y },
  { minX: -31.0, maxX: -11.0, minZ: -30.0, maxZ: -24.5, topY: APEX_SPIRE_Y },
  { minX: -31.0, maxX: -25.5, minZ: -25.0, maxZ: -15.0, topY: APEX_SPIRE_Y },
];

/**
 * Walkable Multi-Story Staircase Ramps (WIDENED 2.2m–2.8m with generous landing overlaps so players
 * NEVER fall through going up OR down, even while sprinting!):
 * 0..2: NW Loft/Roof & NE Synth Arcade staircases
 * 3..8: The 6 weaving indoor/exterior staircases of THE STATIC SPIRE (1F Casino -> 7F Cloud Nine!)
 * 9..10: SW Analog Ghost 2F exterior stair + SE Gekko 2F Terrace -> Spire 2F Moss Balcony sky-ramp!
 * 11..15: Underhive Carved Fortress descents (U1..U4) + Clock Archive Mezzanine stair
 */
export const STAIR_RAMPS: ReadonlyArray<StairRamp> = [
  // NW Ground -> 2F Deckard Loft (widened from 1.4m to 2.4m!)
  {
    minX: -14.2,
    maxX: -5.9,
    minZ: -8.05,
    maxZ: -5.65,
    axis: 'x',
    startCoord: -6.5,
    endCoord: -13.6,
    startY: 0.14,
    endY: FLOOR_2_Y,
  },
  // NW 2F -> 3F Pirate Roof (widened from 1.2m to 2.2m!)
  {
    minX: -16.0,
    maxX: -13.8,
    minZ: -15.2,
    maxZ: -8.8,
    axis: 'z',
    startCoord: -14.6,
    endCoord: -9.4,
    startY: FLOOR_2_Y,
    endY: FLOOR_3_Y,
  },
  // NE Ground -> 2F Synth Arcade (widened from 1.5m to 2.4m!)
  {
    minX: 7.1,
    maxX: 13.8,
    minZ: -11.55,
    maxZ: -9.15,
    axis: 'x',
    startCoord: 7.7,
    endCoord: 13.2,
    startY: 0.14,
    endY: FLOOR_2_Y,
  },
  // S1: 1F Lucky Static Casino -> 2F Moss & Firefly Balcony (widened to 2.6m!)
  {
    minX: 6.2,
    maxX: 16.0,
    minZ: 17.2,
    maxZ: 19.8,
    axis: 'x',
    startCoord: 15.2,
    endCoord: 7.0,
    startY: SPIRE_FLOORS[0],
    endY: SPIRE_FLOORS[1],
  },
  // S2: 2F Moss Balcony -> 3F Kowloon Teahouse (widened to 2.6m!)
  {
    minX: 6.4,
    maxX: 16.2,
    minZ: 27.0,
    maxZ: 29.6,
    axis: 'x',
    startCoord: 7.2,
    endCoord: 15.4,
    startY: SPIRE_FLOORS[1],
    endY: SPIRE_FLOORS[2],
  },
  // S3: 3F Teahouse -> 4F Clockwork Pigeon Roost (widened to 2.6m!)
  {
    minX: 16.0,
    maxX: 18.6,
    minZ: 17.4,
    maxZ: 27.2,
    axis: 'z',
    startCoord: 26.4,
    endCoord: 18.2,
    startY: SPIRE_FLOORS[2],
    endY: SPIRE_FLOORS[3],
  },
  // S4: 4F Clockwork Roost -> 5F Midnight Vinyl Library (widened to 2.6m!)
  {
    minX: 6.4,
    maxX: 16.4,
    minZ: 15.2,
    maxZ: 17.8,
    axis: 'x',
    startCoord: 15.6,
    endCoord: 7.2,
    startY: SPIRE_FLOORS[3],
    endY: SPIRE_FLOORS[4],
  },
  // S5: 5F Vinyl Library -> 6F Cloud Bonsai Bridge (widened to 2.6m!)
  {
    minX: 4.2,
    maxX: 6.8,
    minZ: 17.6,
    maxZ: 27.2,
    axis: 'z',
    startCoord: 18.4,
    endCoord: 26.4,
    startY: SPIRE_FLOORS[4],
    endY: SPIRE_FLOORS[5],
  },
  // S6: 6F Cloud Bonsai Bridge -> 7F Cloud Nine Chill Rooftop (widened to 2.6m!)
  {
    minX: 6.4,
    maxX: 16.2,
    minZ: 25.1,
    maxZ: 27.7,
    axis: 'x',
    startCoord: 7.2,
    endCoord: 15.4,
    startY: SPIRE_FLOORS[5],
    endY: SPIRE_FLOORS[6],
  },
  // SW Exterior Stair: Ground (0.14) -> SW Analog Ghost 2F Listening Balcony (widened to 2.3m!)
  {
    minX: -14.0,
    maxX: -6.8,
    minZ: 6.7,
    maxZ: 9.0,
    axis: 'x',
    startCoord: -7.4,
    endCoord: -13.2,
    startY: 0.14,
    endY: FLOOR_2_Y,
  },
  // SE Connector Sky-Ramp: SE Gekko 2F Rooftop Bistro (4.4) -> Static Spire 2F Moss Balcony (6.4)
  {
    minX: 9.4,
    maxX: 12.8,
    minZ: 15.2,
    maxZ: 18.0,
    axis: 'z',
    startCoord: 15.7,
    endCoord: 17.4,
    startY: FLOOR_2_Y,
    endY: SPIRE_FLOORS[1],
  },
  // --- UNDERHIVE SUB-LEVEL DESCENT STAIRCASES (Widened Carved Basalt Fortress Steps!) ---
  // U1: SW Subway Concourse Descent (X: -7.8 -> -12.2 along Z=18.4)
  {
    minX: -12.8,
    maxX: -7.2,
    minZ: 17.0,
    maxZ: 19.8,
    axis: 'x',
    startCoord: -7.8,
    endCoord: -12.2,
    startY: 0.14,
    endY: SUB_1_Y,
  },
  // U2: NW Sewer-Market Alley Descent (X: -7.8 -> -12.2 along Z=-17.8)
  {
    minX: -12.8,
    maxX: -7.2,
    minZ: -19.2,
    maxZ: -16.4,
    axis: 'x',
    startCoord: -7.8,
    endCoord: -12.2,
    startY: 0.14,
    endY: SUB_1_Y,
  },
  // U3: SE 1F Lucky Static Casino Basement Vault Descent (X: 13.2 -> 8.0 along Z=25.6)
  {
    minX: 7.2,
    maxX: 13.9,
    minZ: 24.2,
    maxZ: 27.0,
    axis: 'x',
    startCoord: 13.2,
    endCoord: 8.0,
    startY: 0.14,
    endY: SUB_1_Y,
  },
  // U4: Sub-1 Mid Cross-Gallery -> Sub-2 Deep Geothermal Sump Ramp (X: -5.3 -> -10.8 along Z=-1.6)
  {
    minX: -11.4,
    maxX: -4.9,
    minZ: -2.85,
    maxZ: -0.5,
    axis: 'x',
    startCoord: -5.3,
    endCoord: -10.8,
    startY: SUB_1_Y,
    endY: SUB_2_Y,
  },
  // Clock Archive Interior Stair: Ground (0.0) -> 2F Clock-Gear Mezzanine Balcony (widened to 2.4m!)
  {
    minX: -15.2,
    maxX: -12.8,
    minZ: -35.2,
    maxZ: -28.8,
    axis: 'z',
    startCoord: -29.4,
    endCoord: -34.6,
    startY: 0.0,
    endY: FLOOR_2_Y,
  },
];

/** Scenic sit-able balconies, benches, noodle stools, underground bunks & rooftop cushions across the city! */
export interface SitSpot {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
}

export const SIT_SPOTS: ReadonlyArray<SitSpot> = [
  { id: 'noodle-stool', name: 'White Dragon Counter Stool', x: -7.45, y: 0.14, z: -11.9 },
  { id: 'bus-bench', name: 'Line 09 Bus Shelter Bench', x: 7.4, y: 0.14, z: -7.9 },
  { id: 'loft-sofa', name: 'Deckard\'s 2F Rain Loft Sofa', x: -8.2, y: FLOOR_2_Y, z: -9.6 },
  { id: 'north-bridge-bench', name: 'North Sky-Bridge Balcony Bench', x: 0.6, y: FLOOR_2_Y, z: -12.6 },
  { id: 'arcade-balcony', name: '2F Synth Arcade Overlook Bench', x: 8.2, y: FLOOR_2_Y, z: -14.8 },
  { id: 'east-overpass-bench', name: 'East Overpass Trolley-Watch Bench', x: 11.7, y: FLOOR_2_Y, z: -1.4 },
  { id: 'west-overpass-bench', name: 'West Neon Overpass Tram-Watch Bench', x: -13.6, y: FLOOR_2_Y, z: 0.4 },
  { id: 'gekko-terrace-bench', name: 'Gekko 2F Bistro Balcony', x: 8.1, y: FLOOR_2_Y, z: 12.2 },
  { id: 'south-bridge-bench', name: 'South Lantern Sky-Bridge Bench', x: 0.0, y: FLOOR_2_Y, z: 12.8 },
  { id: 'analog-balcony-sofa', name: 'Analog Ghost 2F Listening Balcony', x: -8.3, y: FLOOR_2_Y, z: 12.2 },
  { id: 'spire-moss-bench', name: 'Spire 2F Moss & Firefly Balcony', x: 5.5, y: SPIRE_FLOORS[1], z: 22.4 },
  { id: 'spire-cloud-bench', name: 'Spire 6F Cloud-Breaker Balcony', x: 11.4, y: SPIRE_FLOORS[5], z: 18.4 },
  { id: 'cloud-nine-cushion', name: 'Cloud Nine Fire-Pit Cushion', x: 13.1, y: SPIRE_FLOORS[6], z: 23.4 },
  { id: 'cloud-nine-sunset-chair', name: '44-Sunsets Horizon Chair (B-612)', x: 6.7, y: SPIRE_FLOORS[6], z: 23.6 },
  { id: 'takoyaki-stall-stool', name: 'South Avenue Takoyaki Yatai Stool', x: -5.45, y: 0.14, z: 24.8 },
  { id: 'north-busker-bench', name: 'North Avenue Synth-Busker Curb Bench', x: 5.35, y: 0.14, z: -21.2 },
  { id: 'laundromat-bench', name: 'B-612 24H Laundromat Waiting Bench', x: -10.8, y: 0.14, z: 24.8 },
  { id: 'sub1-ripper-stool', name: 'Underhive Sub-1 Ripper & Ramen Stool', x: 7.4, y: SUB_1_Y, z: 0.4 },
  { id: 'sub1-subway-bench', name: 'Line U-01 Underground Maglev Platform Bench', x: -1.8, y: SUB_1_Y, z: -12.2 },
  { id: 'sky-station-bench', name: 'Mid-Air Viaduct M-02 Overlook Bench', x: 11.4, y: SKY_STATION_Y, z: 8.4 },
  { id: 'sky-express-bench', name: 'Line S-03 Sky-Express Glass Lounge Bench', x: 20.5, y: SKY_EXPRESS_Y, z: 16.5 },
  { id: 'penthouse-sofa', name: 'Corporate Penthouse Sky-Deck Obsidian Sofa', x: -17.5, y: PENTHOUSE_Y, z: -12.0 },
  { id: 'apex-throne-bench', name: 'Stratosphere Apex Chronicle Overlook Bench', x: -17.0, y: APEX_SPIRE_Y, z: -17.0 },
];

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Ground-only height (strictly Y = 0 on N-S portal avenue & E-W boulevard, +0.14 m on corner sidewalks). */
export function groundHeight(x: number, z: number): number {
  if (Math.abs(z) > 26.5) return 0;
  const ax = Math.abs(x);
  const az = Math.abs(z);
  const outX = smoothstep(PEDESTRIAN_HALF_WIDTH, PEDESTRIAN_HALF_WIDTH + 0.55, ax);
  const outZ = smoothstep(CROSS_ROAD_HALF_WIDTH, CROSS_ROAD_HALF_WIDTH + 0.55, az);
  return 0.14 * outX * outZ;
}

/**
 * Evaluates a true multi-turn walkable spiral staircase at `(x, z)` for a player at `fromY`.
 * Returns the highest valid spiral tread <= `reachY` (or `-Infinity` if outside the annulus).
 */
export function sampleSpiralStairHeight(
  s: SpiralStair,
  x: number,
  z: number,
  fromY: number,
  reachY: number,
): number {
  const dx = x - s.cx;
  const dz = z - s.cz;
  const r = Math.hypot(dx, dz);
  // Generous radial capture cushion so players never slip off inner or outer spiral edge
  if (r < s.innerR - 0.35 || r > s.outerR + 0.45) return -Infinity;

  const spanY = s.endY - s.startY;
  const totalAngle = s.turns * Math.PI * 2;
  const yPerTurn = Math.abs(spanY / s.turns);
  const sign = totalAngle >= 0 ? 1 : -1;

  // Normalize angle delta into [0, 2π) in the direction of ascent
  let rel = (Math.atan2(dz, dx) - s.startAngle) * sign;
  const tau = Math.PI * 2;
  rel = ((rel % tau) + tau) % tau;

  const maxK = Math.ceil(Math.abs(s.turns)) + 1;
  let best = -Infinity;
  for (let k = -1; k <= maxK; k++) {
    const frac = (rel + k * tau) / Math.abs(totalAngle);
    if (frac < -0.04 || frac > 1.04) continue;
    const clampedFrac = Math.max(0, Math.min(1, frac));
    const h = s.startY + spanY * clampedFrac;
    // Ensure we pick the turn matching the player's current elevation band (never jump multiple turns!)
    if (h <= reachY && h >= fromY - Math.max(2.6, yPerTurn * 0.62) && h > best) {
      best = h;
    }
  }
  return best;
}

/**
 * Stacked Multi-Story, Spiral Stair, Sky-Deck & Underground Walkable Surface Height (`TerrainHeight` compatible!):
 * - When `fromY` is omitted (street queries, portal checks, NPC ground placement), returns `groundHeight(x, z)`.
 * - When `fromY` is provided by `AvatarController`, evaluates all reachable floors from Deep Sump (-8.4 m)
 *   through Underhive Sub-1 (-4.2 m), Street Ground (0..0.14 m), 2F Sky-Bridges (4.4 m), 3F Pirate Roof (8.6 m),
 *   7F Cloud Nine Summit (37.4 m), up through all 3 Monumental Spiral Staircases & Stratosphere Apex (185.0 m)!
 * - Uses generous `reachY = fromY + 1.45` and lateral stair cushions (`0.40 m`) so sprinting up or down
 *   stairs NEVER clips or falls through!
 */
export function stationHeight(x: number, z: number, fromY?: number): number {
  const base = groundHeight(x, z);
  if (fromY === undefined) return base;

  // Generous reach for stairs/spirals (never clip through while sprinting!) + crisp step-up reach for flat decks!
  const stairReachY = fromY + 1.45;
  const deckReachY = fromY + 0.55;
  let best = -Infinity;

  // Street ground is valid whenever NOT inside an open underground stairwell cutout
  // AND the player's feet are near/above street level (so walking underground at -4.2m never snaps up to 0!)
  if (!isInsideUndergroundOpening(x, z) && base <= deckReachY) {
    best = base;
  }

  // Widened linear stair ramps with forgiving 0.28 m lateral capture cushion
  const PAD = 0.28;
  for (const s of STAIR_RAMPS) {
    if (x >= s.minX - PAD && x <= s.maxX + PAD && z >= s.minZ - PAD && z <= s.maxZ + PAD) {
      const coord = s.axis === 'x' ? x : z;
      const t = Math.max(0, Math.min(1, (coord - s.startCoord) / (s.endCoord - s.startCoord)));
      const sy = s.startY + (s.endY - s.startY) * t;
      if (sy <= stairReachY && sy > best) {
        best = sy;
      }
    }
  }

  // Monumental walkable spiral staircases (Dwarf-Basalt Well-Spiral, Spire Sky-Helix, Citadel Apex Helix)
  for (const sp of SPIRAL_STAIRS) {
    const sy = sampleSpiralStairHeight(sp, x, z, fromY, stairReachY);
    if (sy > best) {
      best = sy;
    }
  }

  for (const d of WALKABLE_DECKS) {
    if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
      if (d.topY <= deckReachY && d.topY > best) {
        best = d.topY;
      }
    }
  }

  return best > -Infinity ? best : base;
}

export interface SolidBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Optional lower Y bound (defaults to -1 so ground obstacles block from floor up). */
  minY?: number;
  maxY: number;
}

export interface SolidCylinder {
  x: number;
  z: number;
  radius: number;
  minY?: number;
  maxY: number;
}

export interface DoorSpec {
  side: 'north' | 'south' | 'east' | 'west';
  /** Center coordinate along the wall's axis (Z for east/west walls, X for north/south walls). */
  center: number;
  /** Clear walkable doorway width in meters. */
  width: number;
}

/**
 * Generates solid perimeter wall collision boxes around a walkable room interior
 * with one or more open doorways so the player can walk cleanly inside and stay inside walls!
 */
export function addRoomWallColliders(
  boxes: SolidBox[],
  spec: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    minY: number;
    maxY: number;
    thickness?: number;
    doors?: DoorSpec[];
  },
): void {
  const t = spec.thickness ?? 0.24;
  const doors = spec.doors ?? [];

  const pushWallSpan = (
    side: DoorSpec['side'],
    fixedMin: number,
    fixedMax: number,
    spanMin: number,
    spanMax: number,
  ) => {
    const sideDoors = doors
      .filter(d => d.side === side)
      .sort((a, b) => a.center - b.center);
    let cursor = spanMin;
    for (const d of sideDoors) {
      const gapMin = Math.max(spanMin, d.center - d.width * 0.5);
      const gapMax = Math.min(spanMax, d.center + d.width * 0.5);
      if (gapMin > cursor + 0.08) {
        if (side === 'north' || side === 'south') {
          boxes.push({ minX: cursor, maxX: gapMin, minZ: fixedMin, maxZ: fixedMax, minY: spec.minY, maxY: spec.maxY });
        } else {
          boxes.push({ minX: fixedMin, maxX: fixedMax, minZ: cursor, maxZ: gapMin, minY: spec.minY, maxY: spec.maxY });
        }
      }
      cursor = Math.max(cursor, gapMax);
    }
    if (spanMax > cursor + 0.08) {
      if (side === 'north' || side === 'south') {
        boxes.push({ minX: cursor, maxX: spanMax, minZ: fixedMin, maxZ: fixedMax, minY: spec.minY, maxY: spec.maxY });
      } else {
        boxes.push({ minX: fixedMin, maxX: fixedMax, minZ: cursor, maxZ: spanMax, minY: spec.minY, maxY: spec.maxY });
      }
    }
  };

  pushWallSpan('north', spec.minZ, spec.minZ + t, spec.minX, spec.maxX);
  pushWallSpan('south', spec.maxZ - t, spec.maxZ, spec.minX, spec.maxX);
  pushWallSpan('west', spec.minX, spec.minX + t, spec.minZ, spec.maxZ);
  pushWallSpan('east', spec.maxX - t, spec.maxX, spec.minZ, spec.maxZ);
}

/**
 * Computes player polygon-dematerialization intensity (`0..1`) as they approach
 * the Block 32 outer simulation boundary (keeping the N-S portal avenue clear!).
 * Above `y >= 8.0 m` (skyways, spirals, Cloud Nine, Penthouse, Apex & free-flight),
 * the boundary expands 5× out to `±156 m` so players can freely explore the 3× wider & 5× higher megacity!
 */
export function computePlayerBoundaryFactor(x: number, z: number, y = 0): {
  dematerialize01: number;
  shouldTeleport: boolean;
} {
  const ax = Math.abs(x);
  const az = Math.abs(z);

  if (y >= 8.0) {
    const skyWarn = 136;
    const skyTeleport = 158;
    const fx = Math.max(0, Math.min(1, (ax - skyWarn) / (skyTeleport - skyWarn)));
    const fz = Math.max(0, Math.min(1, (az - skyWarn) / (skyTeleport - skyWarn)));
    const dematerialize01 = Math.max(fx, fz);
    const shouldTeleport = ax >= skyTeleport || az >= skyTeleport;
    return { dematerialize01, shouldTeleport };
  }

  const onPortalAvenue = ax <= PEDESTRIAN_HALF_WIDTH + 1.5;

  const fx = Math.max(0, Math.min(1, (ax - BOUNDARY_WARN_X) / (BOUNDARY_TELEPORT_X - BOUNDARY_WARN_X)));
  const fz = onPortalAvenue
    ? 0
    : Math.max(0, Math.min(1, (az - BOUNDARY_WARN_Z_OFFROAD) / (BOUNDARY_TELEPORT_Z_OFFROAD - BOUNDARY_WARN_Z_OFFROAD)));

  const dematerialize01 = Math.max(fx, fz);
  const shouldTeleport = ax >= BOUNDARY_TELEPORT_X || (!onPortalAvenue && az >= BOUNDARY_TELEPORT_Z_OFFROAD);
  return { dematerialize01, shouldTeleport };
}

export interface StationColliderOptions {
  onBoundaryTeleport?: () => void;
  /**
   * Optional dynamic override invoked before static wall resolution:
   * handles seated balcony/stool anchoring AND carrying the player inside the
   * moving Electro-Punk Trolley until Block 32 polygon warp!
   */
  overrideMove?: (from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number) => [number, number] | null;
}

export function createStationCollider(
  boxes: SolidBox[],
  cylinders: SolidCylinder[],
  options: StationColliderOptions = {},
): RoomCollider {
  return {
    move(from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number, height: number): [number, number] {
      const feetY = to[1];
      const headY = feetY + height;

      if (options.overrideMove) {
        const overridden = options.overrideMove(from, to, radius);
        if (overridden) return overridden;
      }

      // Block 32 Simulation Boundary: dematerialize into polygons and warp back to Sector 9 crosswalk!
      const boundary = computePlayerBoundaryFactor(to[0], to[2], feetY);
      if (boundary.shouldTeleport) {
        options.onBoundaryTeleport?.();
        return [BOUNDARY_RESPAWN_POS[0], BOUNDARY_RESPAWN_POS[1]];
      }

      // Swept sub-stepping (max 0.08m per substep) + 3-pass sliding prevents sprinting players
      // from ever tunneling through thin interior walls, stairwell retaining walls, or underground bulkheads!
      const totalDx = to[0] - from[0];
      const totalDz = to[2] - from[2];
      const totalDist = Math.hypot(totalDx, totalDz);
      const substeps = Math.max(1, Math.min(10, Math.ceil(totalDist / 0.08)));

      let x = from[0];
      let z = from[2];
      const stepDx = totalDx / substeps;
      const stepDz = totalDz / substeps;

      for (let s = 0; s < substeps; s++) {
        x += stepDx;
        z += stepDz;
        for (let pass = 0; pass < 3; pass++) {
          for (const c of cylinders) {
            const cMinY = c.minY ?? -0.4;
            if (feetY >= c.maxY - 0.12 || headY <= cMinY + 0.08) continue;
            const dx = x - c.x;
            const dz = z - c.z;
            const minD = c.radius + radius;
            const dSq = dx * dx + dz * dz;
            if (dSq < minD * minD) {
              const d = Math.sqrt(dSq);
              if (d > 1e-4) {
                x = c.x + (dx / d) * minD;
                z = c.z + (dz / d) * minD;
              } else {
                x = c.x + minD;
              }
            }
          }
          for (const b of boxes) {
            const bMinY = b.minY ?? -0.4;
            if (feetY >= b.maxY - 0.12 || headY <= bMinY + 0.08) continue;
            const cx = Math.max(b.minX, Math.min(b.maxX, x));
            const cz = Math.max(b.minZ, Math.min(b.maxZ, z));
            const dx = x - cx;
            const dz = z - cz;
            const dSq = dx * dx + dz * dz;
            if (dSq < radius * radius) {
              const d = Math.sqrt(dSq);
              if (d > 1e-4) {
                const push = radius - d;
                x += (dx / d) * push;
                z += (dz / d) * push;
              } else {
                const left = x - b.minX;
                const right = b.maxX - x;
                const top = z - b.minZ;
                const bottom = b.maxZ - z;
                const m = Math.min(left, right, top, bottom);
                if (m === left) x = b.minX - radius;
                else if (m === right) x = b.maxX + radius;
                else if (m === top) z = b.minZ - radius;
                else z = b.maxZ + radius;
              }
            }
          }
        }
      }

      // Final boundary check after wall sliding so pushing along the outer edge still triggers Block 32 warp!
      if (computePlayerBoundaryFactor(x, z, feetY).shouldTeleport) {
        options.onBoundaryTeleport?.();
        return [BOUNDARY_RESPAWN_POS[0], BOUNDARY_RESPAWN_POS[1]];
      }

      return [x, z];
    },
  };
}
