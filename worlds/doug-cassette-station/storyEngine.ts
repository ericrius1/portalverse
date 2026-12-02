import {
  ANALOG_SHOP_POS,
  APEX_VAULT_POS,
  DESERT_WELL_POS,
  FLOOR_2_Y,
  FLOOR_3_Y,
  GOLDEN_FOX_POS,
  NOODLE_BAR_POS,
  PENTHOUSE_POS,
  ROSE_SHRINE_SKYBRIDGE_POS,
  SKY_EXPRESS_POS,
  SPIRE_CENTER,
  SPIRE_FLOORS,
  STAR_POSTBOX_POS,
  SUB_1_Y,
  SUB_CISTERN_POS,
  SUB_STATION_POS,
  SUB_TURBINE_VALVE_POS,
  SYNTH_BUSKER_POS,
  TAKOYAKI_CART_POS,
  WOVEN_THREAD_PATH,
} from './terrain';

export type StorylineId = 'block32-heist' | 'midnight-syndicate' | 'lost-frequency';

export type StoryTriggerEvent =
  | 'esper-scan'
  | 'analog-crt'
  | 'subway-u01-visit'
  | 'sump-valve'
  | 'cloud-nine-chill'
  | 'apex-vault-visit'
  | 'noodle-order'
  | 'takoyaki-order'
  | 'busker-tip'
  | 'trolley-ride'
  | 'casino-spin'
  | 'penthouse-visit'
  | 'fox-tame'
  | 'desert-well'
  | 'cistern-listen'
  | 'star-mail'
  | 'rose-tend'
  | 'pirate-radio'
  | 'sky-express-visit'
  | 'sky-station-visit'
  | 'boundary-warp'
  | 'secret-found';

export interface StoryAct {
  id: string;
  title: string;
  objective: string;
  /** Any of these trigger events completes this act */
  triggers: ReadonlyArray<StoryTriggerEvent>;
  target: { x: number; y: number; z: number; floorLabel: string };
  heatGain: number;
  accentColor: string;
  completionProse: string;
}

export interface StorylineDefinition {
  id: StorylineId;
  name: string;
  tagline: string;
  accentColor: string;
  acts: ReadonlyArray<StoryAct>;
}

export type FactionId = 'syndicate' | 'machinists' | 'astronomers' | 'sump-forgers' | 'precinct';

export type DwarfMood = 'Content' | 'Melancholy' | 'Fey Mood' | 'Scheming' | 'Elated' | 'Grudge-Bound';

export interface ChronicleActor {
  id: string;
  name: string;
  role: string;
  faction: FactionId;
  mood: DwarfMood;
  artifactsForged: number;
  grudgeTarget?: string;
}

export interface ChroniclePage {
  pageNumber: number;
  chapterLabel: string;
  title: string;
  body: string;
  kind: 'mission' | 'emergent' | 'artifact' | 'wander';
  accentColor: string;
}

export interface MissionBannerEvent {
  headline: string;
  subline: string;
  accentColor: string;
  isFinale: boolean;
}

export const STORYLINES: ReadonlyArray<StorylineDefinition> = [
  {
    id: 'block32-heist',
    name: 'THE BLOCK 32 HEIST',
    tagline: 'Crack the simulation seam from the Deep Sump to the 185m Apex Vault.',
    accentColor: '#22d3ee',
    acts: [
      {
        id: 'heist-1',
        title: 'ACT I · ANALOG STATIC',
        objective: 'Scan Deckard’s 2F Esper Terminal or tune the Analog Ghost CRT.',
        triggers: ['esper-scan', 'analog-crt'],
        target: { x: -10.2, y: FLOOR_2_Y, z: -13.9, floorLabel: '2F RAIN LOFT' },
        heatGain: 0.4,
        accentColor: '#38bdf8',
        completionProse: 'The Esper print zooms past pixel grain into raw wireframe: a hidden override key sits buried beneath the Sub-2 turbines.',
      },
      {
        id: 'heist-2',
        title: 'ACT II · PRESSURE DROP',
        objective: 'Descend past Line U-01 Subway & vent the Sub-2 Geothermal Valve (-8.4m).',
        triggers: ['sump-valve'],
        target: { x: SUB_TURBINE_VALVE_POS.x, y: SUB_TURBINE_VALVE_POS.y, z: SUB_TURBINE_VALVE_POS.z, floorLabel: 'SUB-2 SUMP' },
        heatGain: 1.6,
        accentColor: '#fb923c',
        completionProse: 'Superheated coolant roars through the carved basalt arches. Precinct 09 spinners scramble across the lower skyways!',
      },
      {
        id: 'heist-3',
        title: 'ACT III · CLOUD NINE EXCHANGE',
        objective: 'Climb The Static Spire or Sky-Helix to 7F Cloud Nine Summit (37.4m).',
        triggers: ['cloud-nine-chill'],
        target: { x: SPIRE_CENTER.x, y: SPIRE_FLOORS[6], z: SPIRE_CENTER.z, floorLabel: '7F CLOUD NINE' },
        heatGain: 0.5,
        accentColor: '#fde047',
        completionProse: 'Above the acid rain, embers drift past the glass rose as the syndicate courier flashes the 185m Apex Vault coordinates.',
      },
      {
        id: 'heist-4',
        title: 'ACT IV · STRATOSPHERE VAULT',
        objective: 'Reach the Stratosphere Apex Citadel Vault (185m) via Citadel Spiral or flight.',
        triggers: ['apex-vault-visit'],
        target: { x: APEX_VAULT_POS.x, y: APEX_VAULT_POS.y, z: APEX_VAULT_POS.z, floorLabel: '185M APEX' },
        heatGain: 1.2,
        accentColor: '#f43f5e',
        completionProse: 'Vault seals crack open above the 220m Tyrell pyramids—Sector 9’s entire memory loop now belongs to the free channel.',
      },
    ],
  },
  {
    id: 'midnight-syndicate',
    name: 'MIDNIGHT STREET SYNDICATE',
    tagline: 'Rise from midnight noodle drops to the 115m Corporate Penthouse Deck.',
    accentColor: '#facc15',
    acts: [
      {
        id: 'syn-1',
        title: 'ACT I · CODED MISO DROP',
        objective: 'Order steaming miso at the White Dragon Noodle Bar.',
        triggers: ['noodle-order'],
        target: { x: NOODLE_BAR_POS.x + 2.6, y: 0.14, z: NOODLE_BAR_POS.z, floorLabel: 'STREET NW' },
        heatGain: 0.2,
        accentColor: '#fb923c',
        completionProse: 'Under the ceramic bowl lies a copper subway chit inked with Syndicate cipher glyphs and tonight’s casino table code.',
      },
      {
        id: 'syn-2',
        title: 'ACT II · ALLEYWAY HUSTLE',
        objective: 'Grab Takoyaki, tip the North Synth-Busker, or ride the Line 09 Trolley.',
        triggers: ['takoyaki-order', 'busker-tip', 'trolley-ride'],
        target: { x: TAKOYAKI_CART_POS.x, y: 0.14, z: TAKOYAKI_CART_POS.z, floorLabel: 'SOUTH ALLEY' },
        heatGain: 0.5,
        accentColor: '#f472b6',
        completionProse: 'Word ripples across the wet neon stalls: a newcomer is running the Woven Thread without tripping a single Precinct scanner.',
      },
      {
        id: 'syn-3',
        title: 'ACT III · LUCKY STATIC JACKPOT',
        objective: 'Spin the high-roller slots inside 1F Lucky Static Casino.',
        triggers: ['casino-spin'],
        target: { x: SPIRE_CENTER.x, y: 0.14, z: SPIRE_CENTER.z, floorLabel: '1F CASINO' },
        heatGain: 0.9,
        accentColor: '#facc15',
        completionProse: 'Three golden bells lock across the holographic reels—the pit boss unlocks express clearance for the 115m Executive Penthouse.',
      },
      {
        id: 'syn-4',
        title: 'ACT IV · PENTHOUSE HANDOFF',
        objective: 'Arrive at the Corporate Penthouse Sky-Deck (115m) beside the Barge Pad.',
        triggers: ['penthouse-visit'],
        target: { x: PENTHOUSE_POS.x, y: PENTHOUSE_POS.y, z: PENTHOUSE_POS.z, floorLabel: '115M PENTHOUSE' },
        heatGain: 0.6,
        accentColor: '#34d399',
        completionProse: 'Executive sky-limos bank past the obsidian terrace; the Midnight Syndicate toast echoes over five levels of hover-car lanes.',
      },
    ],
  },
  {
    id: 'lost-frequency',
    name: 'THE LITTLE PRINCE’S FREQUENCY',
    tagline: 'Follow 500 million laughing bells from the Desert Well to the Sky-Express.',
    accentColor: '#fb7185',
    acts: [
      {
        id: 'lp-1',
        title: 'ACT I · TAMING THE GOLDEN FOX',
        objective: 'Speak with Renard-B612 or draw water at the Luminous Desert Well.',
        triggers: ['fox-tame', 'desert-well'],
        target: { x: GOLDEN_FOX_POS.x, y: GOLDEN_FOX_POS.y, z: GOLDEN_FOX_POS.z, floorLabel: 'B-612 ALLEY' },
        heatGain: 0,
        accentColor: '#fde047',
        completionProse: '“What is essential is invisible to the eyes,” whispers the golden fox, pointing toward the singing pipes below the street.',
      },
      {
        id: 'lp-2',
        title: 'ACT II · THE SUNKEN AQUIFER',
        objective: 'Listen at the Sub-1 B-612 Cistern (-4.2m) or mail a Star-Postcard.',
        triggers: ['cistern-listen', 'star-mail'],
        target: { x: SUB_CISTERN_POS.x, y: SUB_CISTERN_POS.y, z: SUB_CISTERN_POS.z, floorLabel: 'SUB-1 CISTERN' },
        heatGain: 0,
        accentColor: '#38bdf8',
        completionProse: 'Water chimes softly inside the sunken fortress vault as Line U-01 maglevs thunder past in a tunnel of cyan glass.',
      },
      {
        id: 'lp-3',
        title: 'ACT III · GLASS ROSE & PIRATE SKY',
        objective: 'Tend a B-612 Rose Shrine or pulse the 3F Pirate Radio TX (88.4 MHz).',
        triggers: ['rose-tend', 'pirate-radio'],
        target: { x: ROSE_SHRINE_SKYBRIDGE_POS.x, y: ROSE_SHRINE_SKYBRIDGE_POS.y, z: ROSE_SHRINE_SKYBRIDGE_POS.z, floorLabel: '2F SKY-BRIDGE' },
        heatGain: 0.3,
        accentColor: '#fb7185',
        completionProse: 'Warm roselight spills over the glass sky-bridge and parts the rain canopy—revealing Asteroid B-612 turning overhead.',
      },
      {
        id: 'lp-4',
        title: 'ACT IV · 58M SKY-EXPRESS RESONANCE',
        objective: 'Climb the Grand Spire Sky-Helix to the Sky-Express Observation Deck (58m).',
        triggers: ['sky-express-visit'],
        target: { x: SKY_EXPRESS_POS.x, y: SKY_EXPRESS_POS.y, z: SKY_EXPRESS_POS.z, floorLabel: '58M SKY-EXPRESS' },
        heatGain: 0,
        accentColor: '#facc15',
        completionProse: 'Cobalt Shinkansen sky-trains circle like planetary rings while the entire static sky laughs in B-major.',
      },
    ],
  },
];

const ARTIFACT_ADJECTIVES = ['Rain-Singing', 'Star-Forged', 'Neon-Etched', 'Basalt-Bound', 'Static-Tuned', 'Copper-Threaded'];
const ARTIFACT_NOUNS = ['Cassette', 'Astrolabe', 'Lantern', 'Subway Key', 'Orrery Dial', 'Basalt Tablet'];
const ARTIFACT_MATERIALS = ['hammered bronze', 'obsidian glass', 'cyan fiber-optic wire', 'reclaimed tram steel', 'amber resin'];

const EMERGENT_TEMPLATES: ReadonlyArray<(a: ChronicleActor, b: ChronicleActor, artifact: string) => { title: string; body: string; kind: 'emergent' | 'artifact'; mood: DwarfMood }> = [
  (a, _b, artifact) => ({
    title: `FEY MOOD: ${a.name.toUpperCase()}`,
    body: `${a.name} (${a.role}) claimed a quiet workbench in a Fey Mood and forged ${artifact}—it menaces with spikes of ${ARTIFACT_MATERIALS[a.artifactsForged % ARTIFACT_MATERIALS.length]}.`,
    kind: 'artifact',
    mood: 'Fey Mood',
  }),
  (a, b) => ({
    title: `FACTION FRICTION: ${a.faction.toUpperCase()}`,
    body: `${a.name} accused ${b.name} of rerouting Line U-01 subway switches through the Sub-2 sump. A quiet rivalry now smolders beneath the rain.`,
    kind: 'emergent',
    mood: 'Grudge-Bound',
  }),
  (a, b) => ({
    title: `MIDNIGHT PACT`,
    body: `Over steaming bowls at White Dragon, ${a.name} and ${b.name} traded encrypted skyway maps connecting Cloud Nine to the 185m Apex Citadel.`,
    kind: 'emergent',
    mood: 'Elated',
  }),
  (a) => ({
    title: `ENGRAVED FORTRESS SLAB`,
    body: `Sump-Forgers chiseled a new basalt relief near the Well-Spiral depicting ${a.name} standing fearless beneath five tiers of hover-car lanes.`,
    kind: 'emergent',
    mood: 'Content',
  }),
  (a, b) => ({
    title: `STRANGE STATIC RUMOR`,
    body: `${a.name} swears the 88.4 MHz dish echoed ${b.name}’s voice from twenty minutes in the future. Commuters on Viaduct M-02 paused to listen.`,
    kind: 'emergent',
    mood: 'Scheming',
  }),
];

export interface ActiveObjectiveSnapshot {
  storylineId: StorylineId;
  storylineName: string;
  actIndex: number;
  actCount: number;
  actTitle: string;
  objective: string;
  target: { x: number; y: number; z: number; floorLabel: string };
  accentColor: string;
  completed: boolean;
  distanceMeters: number;
  bearingLabel: string;
  heatStars: number; // 0..3
  heatFraction: number; // 0..3 continuous
  latestPage: ChroniclePage;
  totalPages: number;
}

/**
 * Pure, deterministic GTA 6–style Mission Engine + Dwarf Fortress Emergent Chronicle Simulation.
 * Zero DOM/WebGL dependencies so every act transition, emergent mood, artifact & page turn is unit-tested in Vitest!
 */
export class Sector9StoryEngine {
  private activeIndex = 0;
  private readonly actProgress: Record<StorylineId, number> = {
    'block32-heist': 0,
    'midnight-syndicate': 0,
    'lost-frequency': 0,
  };
  private heat = 0;
  private emergentTimer = 14;
  private emergentSeq = 0;

  public readonly factions: Record<FactionId, number> = {
    syndicate: 15,
    machinists: 20,
    astronomers: 30,
    'sump-forgers': 10,
    precinct: 0,
  };

  public readonly actors: ChronicleActor[] = [
    { id: 'kenta', name: 'Chef Kenta', role: 'White Dragon Noodle Master', faction: 'syndicate', mood: 'Content', artifactsForged: 0 },
    { id: 'ryo', name: 'Machinist Ryo', role: 'Line U-01 Maglev Engineer', faction: 'machinists', mood: 'Scheming', artifactsForged: 0 },
    { id: 'mina', name: 'Mina', role: 'Analog Ghost Tape-Smith', faction: 'astronomers', mood: 'Content', artifactsForged: 0 },
    { id: 'k09', name: 'Officer K-09', role: 'Precinct Spinner Patrol', faction: 'precinct', mood: 'Melancholy', artifactsForged: 0 },
    { id: 'k612', name: 'Lamplighter K-612', role: 'B-612 Lantern Keeper', faction: 'astronomers', mood: 'Elated', artifactsForged: 0 },
    { id: 'grom', name: 'Forgemaster Urist-9', role: 'Sub-2 Sump Archivist', faction: 'sump-forgers', mood: 'Content', artifactsForged: 0 },
  ];

  public readonly pages: ChroniclePage[] = [
    {
      pageNumber: 1,
      chapterLabel: 'PROLOGUE · SECTOR 09',
      title: 'The Rain-Stitched Fortress',
      body: 'Five layers of hover-cars hum above carved subterranean arches. Follow the Golden Woven Thread—or carve your own legend across three branching storylines.',
      kind: 'wander',
      accentColor: '#facc15',
    },
  ];

  private pendingBanner: MissionBannerEvent | null = null;
  private pendingEmergentToast: string | null = null;

  public getActiveStoryline(): StorylineDefinition {
    return STORYLINES[this.activeIndex];
  }

  public getActIndex(id: StorylineId): number {
    return this.actProgress[id];
  }

  public getHeatStars(): number {
    return Math.min(3, Math.floor(this.heat + 0.001));
  }

  public getHeatValue(): number {
    return this.heat;
  }

  public addHeat(amount: number): void {
    this.heat = Math.max(0, Math.min(3.0, this.heat + amount));
    if (amount >= 0.5) {
      this.factions.precinct = Math.max(-100, this.factions.precinct - Math.round(amount * 12));
    }
  }

  public cycleStoryline(): StorylineDefinition {
    this.activeIndex = (this.activeIndex + 1) % STORYLINES.length;
    return this.getActiveStoryline();
  }

  public selectStoryline(id: StorylineId): StorylineDefinition {
    const idx = STORYLINES.findIndex(s => s.id === id);
    if (idx >= 0) this.activeIndex = idx;
    return this.getActiveStoryline();
  }

  public appendPage(
    chapterLabel: string,
    title: string,
    body: string,
    kind: ChroniclePage['kind'],
    accentColor: string,
  ): ChroniclePage {
    const page: ChroniclePage = {
      pageNumber: this.pages.length + 1,
      chapterLabel,
      title,
      body,
      kind,
      accentColor,
    };
    this.pages.push(page);
    if (this.pages.length > 48) {
      this.pages.shift();
    }
    return page;
  }

  public recordTrigger(event: StoryTriggerEvent): MissionBannerEvent | null {
    // Update Dwarf Fortress faction standings reactively
    if (event === 'sump-valve') {
      this.addHeat(1.4);
      this.factions['sump-forgers'] += 15;
    } else if (event === 'apex-vault-visit') {
      this.addHeat(1.2);
      this.factions.syndicate += 20;
    } else if (event === 'boundary-warp') {
      this.addHeat(0.6);
    } else if (event === 'fox-tame' || event === 'rose-tend' || event === 'cistern-listen') {
      this.factions.astronomers += 15;
    } else if (event === 'subway-u01-visit' || event === 'sky-station-visit') {
      this.factions.machinists += 12;
    } else if (event === 'noodle-order' || event === 'casino-spin' || event === 'penthouse-visit') {
      this.factions.syndicate += 12;
    }

    // Check active storyline first, then background storylines so organic exploration ALWAYS counts!
    const ordered = [
      STORYLINES[this.activeIndex],
      ...STORYLINES.filter((_, i) => i !== this.activeIndex),
    ];

    let banner: MissionBannerEvent | null = null;
    for (const story of ordered) {
      const idx = this.actProgress[story.id];
      if (idx >= story.acts.length) continue;
      const act = story.acts[idx];
      if (act.triggers.includes(event)) {
        this.actProgress[story.id] = idx + 1;
        if (act.heatGain > 0) this.addHeat(act.heatGain);
        const isFinale = idx + 1 >= story.acts.length;
        this.appendPage(
          `${story.name} · ${act.title}`,
          isFinale ? `STORYLINE COMPLETE: ${story.name}` : `CHAPTER CLEARED`,
          act.completionProse,
          'mission',
          act.accentColor,
        );
        banner = {
          headline: isFinale ? `STORYLINE COMPLETE · ${story.name}` : `MISSION PASSED · ${act.title}`,
          subline: isFinale
            ? 'All chapters inscribed into the Sector 9 Chronicle!'
            : `Next: ${story.acts[idx + 1].objective}`,
          accentColor: act.accentColor,
          isFinale,
        };
        this.pendingBanner = banner;
        // Auto-focus the storyline that just progressed!
        this.selectStoryline(story.id);
        break;
      }
    }
    return banner;
  }

  /** Steps heat cooldown & Dwarf Fortress emergent world-history simulation. */
  public update(dt: number): { emergentToast: string | null; banner: MissionBannerEvent | null } {
    if (this.heat > 0) {
      this.heat = Math.max(0, this.heat - dt * 0.042);
    }

    this.emergentTimer -= dt;
    if (this.emergentTimer <= 0) {
      this.emergentTimer = 24 + (this.emergentSeq % 3) * 6;
      const a = this.actors[this.emergentSeq % this.actors.length];
      const b = this.actors[(this.emergentSeq + 2) % this.actors.length];
      const adj = ARTIFACT_ADJECTIVES[this.emergentSeq % ARTIFACT_ADJECTIVES.length];
      const noun = ARTIFACT_NOUNS[(this.emergentSeq + 1) % ARTIFACT_NOUNS.length];
      const artifact = `"${adj} ${noun}"`;
      const tpl = EMERGENT_TEMPLATES[this.emergentSeq % EMERGENT_TEMPLATES.length];
      const res = tpl(a, b, artifact);
      a.mood = res.mood;
      if (res.kind === 'artifact') {
        a.artifactsForged++;
      } else if (res.mood === 'Grudge-Bound') {
        a.grudgeTarget = b.name;
      }
      this.appendPage(
        `CHRONICLE EVENT #${this.emergentSeq + 1}`,
        res.title,
        res.body,
        res.kind,
        res.kind === 'artifact' ? '#facc15' : '#38bdf8',
      );
      this.pendingEmergentToast = `📜 ${res.title}: ${res.body}`;
      this.emergentSeq++;
    }

    const banner = this.pendingBanner;
    const emergentToast = this.pendingEmergentToast;
    this.pendingBanner = null;
    this.pendingEmergentToast = null;
    return { emergentToast, banner };
  }

  public getActiveSnapshot(px: number, py: number, pz: number): ActiveObjectiveSnapshot {
    const story = this.getActiveStoryline();
    const idx = this.actProgress[story.id];
    const completed = idx >= story.acts.length;
    const act = completed ? story.acts[story.acts.length - 1] : story.acts[idx];

    const dx = act.target.x - px;
    const dy = act.target.y - py;
    const dz = act.target.z - pz;
    const distanceMeters = Math.round(Math.hypot(dx, dy, dz));

    let bearingLabel = 'HERE';
    if (distanceMeters >= 3) {
      const horiz = Math.hypot(dx, dz);
      if (Math.abs(dy) > horiz * 1.15) {
        bearingLabel = dy > 0 ? '▲ UP' : '▼ DOWN';
      } else {
        const ang = Math.atan2(dx, -dz); // 0 = North (-Z), +PI/2 = East (+X)
        const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        const oct = Math.round((ang / (Math.PI * 2)) * 8 + 8) % 8;
        bearingLabel = dirs[oct];
        if (dy > 4) bearingLabel += ' ▲';
        else if (dy < -3.5) bearingLabel += ' ▼';
      }
    }

    return {
      storylineId: story.id,
      storylineName: story.name,
      actIndex: Math.min(idx + 1, story.acts.length),
      actCount: story.acts.length,
      actTitle: completed ? 'ALL ACTS COMPLETE' : act.title,
      objective: completed ? 'Storyline complete! Press [M] to switch storylines.' : act.objective,
      target: act.target,
      accentColor: act.accentColor,
      completed,
      distanceMeters,
      bearingLabel,
      heatStars: this.getHeatStars(),
      heatFraction: this.heat,
      latestPage: this.pages[this.pages.length - 1],
      totalPages: this.pages.length,
    };
  }

  /** Samples smooth interpolated position & look target along WOVEN_THREAD_PATH for Idle Book-Wander Mode. */
  public static sampleWovenThread(progress01: number): {
    pos: [number, number, number];
    lookAt: [number, number, number];
    waypointIndex: number;
    chapterTitle: string;
    district: string;
    chronicleNote: string;
  } {
    const n = WOVEN_THREAD_PATH.length;
    const wrapped = ((progress01 % 1) + 1) % 1;
    const scaled = wrapped * n;
    const i0 = Math.floor(scaled) % n;
    const i1 = (i0 + 1) % n;
    const rawT = scaled - Math.floor(scaled);
    // Smoothstep ease so the camera lingers thoughtfully at each chapter landmark before turning the page!
    const t = rawT * rawT * (3 - 2 * rawT);

    const a = WOVEN_THREAD_PATH[i0];
    const b = WOVEN_THREAD_PATH[i1];
    return {
      pos: [
        a.x + (b.x - a.x) * t,
        a.y + (b.y - a.y) * t + 1.65,
        a.z + (b.z - a.z) * t,
      ],
      lookAt: [
        a.lookX + (b.lookX - a.lookX) * t,
        a.lookY + (b.lookY - a.lookY) * t,
        a.lookZ + (b.lookZ - a.lookZ) * t,
      ],
      waypointIndex: i0,
      chapterTitle: a.chapterTitle,
      district: a.district,
      chronicleNote: a.chronicleNote,
    };
  }
}

export { ANALOG_SHOP_POS, DESERT_WELL_POS, FLOOR_3_Y, STAR_POSTBOX_POS, SUB_1_Y, SUB_STATION_POS, SYNTH_BUSKER_POS };
