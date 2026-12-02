import type { Vec3Tuple } from '@portalverse/core/types';
import { HELIX_BELL } from './terrain';
import {
  EL_TRAIN_Y,
  FLOOR_2_Y,
  HOPPER_SECRETS,
  LANDMARKS,
  LIGHTHOUSE_Y,
  PENTHOUSE_Y,
  SEA_ROOMS_Y,
  SIDEWALK_Y,
  SUB_1_Y,
  SUB_2_Y,
  WOVEN_THREAD_PATH,
} from './terrain';

export type StorylineId = 'nighthawks-alibi' | 'early-sunday-dispatch' | 'lightkeepers-canvas';

export interface NoirStoryStep {
  id: string;
  title: string;
  locationLabel: string;
  target: Vec3Tuple;
  radius: number;
  clueText: string;
  completionNote: string;
}

export interface NoirStoryline {
  id: StorylineId;
  title: string;
  tagline: string;
  steps: ReadonlyArray<NoirStoryStep>;
  epilogue: string;
}

export const NOIR_STORYLINES: ReadonlyArray<NoirStoryline> = [
  {
    id: 'nighthawks-alibi',
    title: 'The Nighthawks Alibi',
    tagline: 'A missing silver cigarette case links the 2 AM diner counter to the 115 m sandstone penthouse.',
    steps: [
      {
        id: 'na-1-diner',
        title: 'Inspect the Nighthawks Counter',
        locationLabel: LANDMARKS.nighthawksDiner.label,
        target: [LANDMARKS.nighthawksDiner.x + 1.4, SIDEWALK_Y + 0.8, LANDMARKS.nighthawksDiner.z + 1.2],
        radius: 5.5,
        clueText: 'The counterman slid a damp IND subway stub beneath the coffee saucer at 1:48 AM.',
        completionNote: 'Found the stamped transfer: "8th St · Village Southbound · Car 293".',
      },
      {
        id: 'na-2-subway',
        title: 'Trace the Sub-1 IND Subway Platform',
        locationLabel: LANDMARKS.subwayPlatform.label,
        target: [LANDMARKS.subwayPlatform.x, SUB_1_Y + 0.8, LANDMARKS.subwayPlatform.z],
        radius: 6.5,
        clueText: 'A chalk-marked theatre program lies on the green-tiled platform bench.',
        completionNote: 'The margin reads: "Meet me by the crimson drapes — Palace Balcony, 2nd Floor."',
      },
      {
        id: 'na-3-balcony',
        title: 'Question the New York Movie Balcony',
        locationLabel: LANDMARKS.nyMovieBalcony.label,
        target: [LANDMARKS.nyMovieBalcony.x + 1.2, FLOOR_2_Y + 0.8, LANDMARKS.nyMovieBalcony.z],
        radius: 6.5,
        clueText: 'The usherette remembers a grey fedora ascending past the brass helix toward the penthouse.',
        completionNote: 'Recovered an engraved brass elevator pass stamped "ATELIER · 115 M".',
      },
      {
        id: 'na-4-penthouse',
        title: 'Confront the Art Deco Penthouse Atelier',
        locationLabel: LANDMARKS.artDecoPenthouse.label,
        target: [LANDMARKS.artDecoPenthouse.x, PENTHOUSE_Y + 0.8, LANDMARKS.artDecoPenthouse.z],
        radius: 8.5,
        clueText: 'Beneath the skylight easel sits the silver case—and an oil sketch proving the suspect never left the diner.',
        completionNote: 'Case closed: The alibi was painted in wet cadmium before the rain even stopped.',
      },
    ],
    epilogue: 'Precinct 14 files the canvas under "Unresolved Nocturnes". The diner coffee stays hot until dawn.',
  },
  {
    id: 'early-sunday-dispatch',
    title: 'Early Sunday Morning Dispatch',
    tagline: 'An unprinted Sunday edition holds a coded message across Seventh Avenue, the El-Train, and the sea.',
    steps: [
      {
        id: 'es-1-barber',
        title: 'Check the Barber Shopfront',
        locationLabel: LANDMARKS.earlySundayRow.label,
        target: [LANDMARKS.barberPole.x + 0.6, SIDEWALK_Y + 0.8, LANDMARKS.barberPole.z],
        radius: 5.5,
        clueText: 'Tucked behind the red-and-white barber pole is a wax-sealed press envelope.',
        completionNote: 'Envelope reads: "Table by the green window — 2F Chop Suey Parlor."',
      },
      {
        id: 'es-2-chopsuey',
        title: 'Meet at 2F Chop Suey Tea Parlor',
        locationLabel: LANDMARKS.chopSueyParlor.label,
        target: [LANDMARKS.chopSueyParlor.x + 1.0, FLOOR_2_Y + 0.8, LANDMARKS.chopSueyParlor.z],
        radius: 6.0,
        clueText: 'A celadon teapot keeps warm beside a brass ticket punched for the 16 m Elevated El.',
        completionNote: 'Conductor’s note: "Eastbound platform at 16 m — take the Grand Hotel Brass Helix."',
      },
      {
        id: 'es-3-eltrain',
        title: 'Intercept the Elevated El-Train Platform',
        locationLabel: LANDMARKS.elTrainPlatform.label,
        target: [LANDMARKS.elTrainPlatform.x, EL_TRAIN_Y + 0.8, LANDMARKS.elTrainPlatform.z],
        radius: 7.5,
        clueText: 'Between timber slats rests a postcard showing an empty sunlit room opening straight to the Atlantic.',
        completionNote: 'Climb the Art Deco Brass Helix to 58 m — Rooms by the Sea awaits.',
      },
      {
        id: 'es-4-searooms',
        title: 'Deliver to Rooms by the Sea Terrace',
        locationLabel: LANDMARKS.roomsByTheSea.label,
        target: [LANDMARKS.roomsByTheSea.x, SEA_ROOMS_Y + 0.8, LANDMARKS.roomsByTheSea.z],
        radius: 8.5,
        clueText: 'Where the sharp parallelogram of morning gold touches the threshold, the coastal correspondent left her reply.',
        completionNote: 'Dispatch delivered: The Sunday edition will print the tide tables in Prussian blue.',
      },
    ],
    epilogue: 'Sunlight climbs the terracotta brickwork while the coastal sea breathes softly fifty-eight meters above 14th Street.',
  },
  {
    id: 'lightkeepers-canvas',
    title: 'The Lightkeeper’s Lost Canvas',
    tagline: 'A rolled Maine seascape vanished between the roadside gas pumps and the 165 m Cape Cod Lighthouse.',
    steps: [
      {
        id: 'lk-1-gas',
        title: 'Search the Mobilgas Roadside Canopy',
        locationLabel: LANDMARKS.mobilgasStation.label,
        target: [LANDMARKS.mobilgasStation.x - 0.6, SIDEWALK_Y + 0.8, LANDMARKS.mobilgasStation.z],
        radius: 6.0,
        clueText: 'Near the third scarlet pump sits a turpentine-scented canvas tube marked "SUB-2 STEAM VAULT".',
        completionNote: 'The attendant points toward the SW Iron Well-Spiral leading 8.4 m underground.',
      },
      {
        id: 'lk-2-boiler',
        title: 'Descend to the Sub-2 Boiler Vault',
        locationLabel: LANDMARKS.boilerVault.label,
        target: [LANDMARKS.boilerVault.x, SUB_2_Y + 0.8, LANDMARKS.boilerVault.z],
        radius: 7.0,
        clueText: 'Warmth from the brick hearth dried the oil primer safely—someone carried the frame up the Brass Helix.',
        completionNote: 'Found a brass prism receipt stamped "GRAND HOTEL HELIX · 36 M LANDING".',
      },
      {
        id: 'lk-3-helix',
        title: 'Ascend the Art Deco Brass Helix',
        locationLabel: 'Art Deco Brass Grand Hotel Helix (36 m)',
        target: [HELIX_BELL[0], HELIX_BELL[1], HELIX_BELL[2]],
        radius: 10.5,
        clueText: 'Salt wind whistles down the bronze shaft from the coastal boardwalk toward the Lighthouse Spiral.',
        completionNote: 'Cross the 58 m coastal boardwalk and climb the Marble & Cedar Spiral to 165 m.',
      },
      {
        id: 'lk-4-lighthouse',
        title: 'Restore the Canvas at the Sky-Lighthouse Belvedere',
        locationLabel: LANDMARKS.lighthouseBelvedere.label,
        target: [LANDMARKS.lighthouseBelvedere.x, LIGHTHOUSE_Y + 0.8, LANDMARKS.lighthouseBelvedere.z],
        radius: 9.0,
        clueText: 'Beneath the turning crimson Fresnel lantern, the missing Two Lights canvas locks into its cedar easel.',
        completionNote: 'The beacon flares warm amber across every brownstone roof in Manhattan.',
      },
    ],
    epilogue: 'Harbor Watch logs a clear horizon. Every lost oil study has returned to the light.',
  },
];

export type FactionId =
  | 'diner-regulars'
  | 'el-conductors'
  | 'village-painters'
  | 'precinct-14'
  | 'harbor-watch';

export interface HopperFaction {
  id: FactionId;
  name: string;
  motto: string;
  standing: number; // -100..+100
}

export type ResidentMood =
  | 'contemplative'
  | 'restless'
  | 'inspired'
  | 'brooding'
  | 'painterly-reverie';

export interface HopperResident {
  id: string;
  name: string;
  role: string;
  faction: FactionId;
  mood: ResidentMood;
  reverieCharge: number; // 0..100; hits 100 -> Painterly Reverie forges an artifact!
  grudgeAgainst: string | null;
  artifactsForged: number;
}

export interface ForgedHopperArtifact {
  id: string;
  title: string;
  artistName: string;
  faction: FactionId;
  pigments: string;
  createdAtSec: number;
}

export interface AnthologyPage {
  pageNumber: number;
  kind: 'chapter' | 'chronicle' | 'reverie' | 'clue' | 'secret';
  title: string;
  subtitle: string;
  body: string;
  timestampSec: number;
}

export interface HopperStoryState {
  activeStorylineId: StorylineId;
  storyStepIndex: Record<StorylineId, number>;
  completedStorylines: StorylineId[];
  foundSecretIds: string[];
  factions: HopperFaction[];
  residents: HopperResident[];
  artifacts: ForgedHopperArtifact[];
  chroniclePages: AnthologyPage[];
  nextPageNumber: number;
  simClockSec: number;
  nextEventAtSec: number;
  rngState: number;
  latestHeadline: string;
  pendingChime: 'none' | 'clue' | 'chapter' | 'reverie' | 'secret';
}

const ARTIFACT_TITLES = [
  'Study in Cadmium & Emerald No. 14',
  'Nocturne of the Third Avenue El',
  'Salt Light on Empty Pine',
  'Corner Counter at 2:15 AM',
  'Venetian Red Brick in Low Sun',
  'Velvet Alcove, First Balcony',
  'Three Scarlet Globes Before Pines',
  'Parallelogram of Atlantic Gold',
  'Steam Gauge in Brick Shadow',
  'Celadon Cup Above Greenwich Ave',
  'Sandstone Setback at Blue Hour',
  'Fresnel Prism Over Cape Cod Roofs',
] as const;

const PIGMENT_PALETTES = [
  'cadmium yellow, viridian glass & burnt umber',
  'Prussian blue, zinc white & raw sienna',
  'Venetian red, ochre earth & lampblack',
  'cobalt violet, Naples yellow & Payne’s grey',
  'crimson alizarin, tarnished brass & ivory',
] as const;

function nextRand(state: HopperStoryState): number {
  state.rngState = (state.rngState * 1664525 + 1013904223) >>> 0;
  return state.rngState / 4294967296;
}

export function createHopperStoryEngine(seed = 1942): HopperStoryState {
  const initialPages: AnthologyPage[] = WOVEN_THREAD_PATH.map((wp) => ({
    pageNumber: wp.pageNumber,
    kind: 'chapter',
    title: wp.chapterTitle,
    subtitle: `${wp.district} · ${wp.paintingRef}`,
    body: wp.prose,
    timestampSec: 0,
  }));

  return {
    activeStorylineId: 'nighthawks-alibi',
    storyStepIndex: {
      'nighthawks-alibi': 0,
      'early-sunday-dispatch': 0,
      'lightkeepers-canvas': 0,
    },
    completedStorylines: [],
    foundSecretIds: [],
    factions: [
      { id: 'diner-regulars', name: 'Diner Regulars', motto: 'Hot coffee, quiet corners', standing: 18 },
      { id: 'el-conductors', name: 'El-Train Conductors', motto: 'Right on the iron minute', standing: 12 },
      { id: 'village-painters', name: 'Village Painters', motto: 'Measure the light, not the noise', standing: 24 },
      { id: 'precinct-14', name: 'Precinct 14', motto: 'Every shadow leaves a witness', standing: 6 },
      { id: 'harbor-watch', name: 'Harbor Watch', motto: 'Keep the Fresnel turning', standing: 15 },
    ],
    residents: [
      { id: 'artie', name: 'Arthur "Artie" Finch', role: 'Nighthawks Counterman', faction: 'diner-regulars', mood: 'contemplative', reverieCharge: 42, grudgeAgainst: null, artifactsForged: 0 },
      { id: 'clara', name: 'Clara Vance', role: 'Palace Theatre Usherette', faction: 'village-painters', mood: 'inspired', reverieCharge: 68, grudgeAgainst: null, artifactsForged: 0 },
      { id: 'corrigan', name: 'Det. Hal Corrigan', role: 'Precinct 14 Night Desk', faction: 'precinct-14', mood: 'brooding', reverieCharge: 30, grudgeAgainst: 'Arthur "Artie" Finch', artifactsForged: 0 },
      { id: 'mabel', name: 'Mabel Cho', role: '2F Chop Suey Hostess', faction: 'diner-regulars', mood: 'contemplative', reverieCharge: 55, grudgeAgainst: null, artifactsForged: 0 },
      { id: 'salter', name: 'Capt. Owen Salter', role: 'Cape Cod Lightkeeper', faction: 'harbor-watch', mood: 'inspired', reverieCharge: 74, grudgeAgainst: null, artifactsForged: 0 },
      { id: 'sidney', name: 'Sidney Bell', role: 'Third Ave El Conductor', faction: 'el-conductors', mood: 'restless', reverieCharge: 48, grudgeAgainst: 'Det. Hal Corrigan', artifactsForged: 0 },
      { id: 'nora', name: 'Nora Gallagher', role: 'Architectural Etcher', faction: 'village-painters', mood: 'inspired', reverieCharge: 81, grudgeAgainst: null, artifactsForged: 0 },
      { id: 'ezra', name: 'Ezra Kline', role: 'Mobilgas Night Attendant', faction: 'harbor-watch', mood: 'contemplative', reverieCharge: 36, grudgeAgainst: null, artifactsForged: 0 },
    ],
    artifacts: [],
    chroniclePages: initialPages,
    nextPageNumber: initialPages.length + 1,
    simClockSec: 0,
    nextEventAtSec: 12,
    rngState: seed >>> 0,
    latestHeadline: 'Phillies Diner lamps hum against the 1942 dusk. Choose a mystery [M] or wander the pages [B].',
    pendingChime: 'none',
  };
}

export function getActiveStoryline(state: HopperStoryState): NoirStoryline {
  return NOIR_STORYLINES.find((s) => s.id === state.activeStorylineId) ?? NOIR_STORYLINES[0];
}

export function getActiveStoryStep(state: HopperStoryState): NoirStoryStep | null {
  const line = getActiveStoryline(state);
  const idx = state.storyStepIndex[line.id] ?? 0;
  return idx < line.steps.length ? line.steps[idx] : null;
}

export function switchStoryline(state: HopperStoryState, targetId?: StorylineId): NoirStoryline {
  if (targetId) {
    state.activeStorylineId = targetId;
  } else {
    const idx = NOIR_STORYLINES.findIndex((s) => s.id === state.activeStorylineId);
    state.activeStorylineId = NOIR_STORYLINES[(idx + 1) % NOIR_STORYLINES.length].id;
  }
  const active = getActiveStoryline(state);
  const step = getActiveStoryStep(state);
  state.latestHeadline = step
    ? `Case Switched · ${active.title}: ${step.title}`
    : `Case Solved · ${active.title}: ${active.epilogue}`;
  return active;
}

function appendAnthologyPage(
  state: HopperStoryState,
  kind: AnthologyPage['kind'],
  title: string,
  subtitle: string,
  body: string,
): AnthologyPage {
  const page: AnthologyPage = {
    pageNumber: state.nextPageNumber++,
    kind,
    title,
    subtitle,
    body,
    timestampSec: Math.round(state.simClockSec),
  };
  state.chroniclePages.push(page);
  // Keep memory bounded while preserving the 16 canonical chapters + last 48 emergent chronicle pages
  if (state.chroniclePages.length > 64) {
    state.chroniclePages.splice(WOVEN_THREAD_PATH.length, 1);
  }
  return page;
}

/**
 * Checks player proximity to the current noir mystery step and advances it cleanly when reached.
 */
export function checkStoryStepProximity(
  state: HopperStoryState,
  px: number,
  py: number,
  pz: number,
): { advanced: boolean; completedStory: boolean; message: string | null } {
  const line = getActiveStoryline(state);
  const idx = state.storyStepIndex[line.id] ?? 0;
  if (idx >= line.steps.length) {
    return { advanced: false, completedStory: false, message: null };
  }

  const step = line.steps[idx];
  const dist = Math.hypot(px - step.target[0], py - step.target[1], pz - step.target[2]);
  if (dist > step.radius) {
    return { advanced: false, completedStory: false, message: null };
  }

  state.storyStepIndex[line.id] = idx + 1;
  const completedStory = idx + 1 >= line.steps.length;

  if (completedStory) {
    if (!state.completedStorylines.includes(line.id)) {
      state.completedStorylines.push(line.id);
    }
    const msg = `${line.title} Solved! ${step.completionNote}`;
    state.latestHeadline = msg;
    state.pendingChime = 'chapter';
    appendAnthologyPage(
      state,
      'clue',
      `Case Closed · ${line.title}`,
      `${step.locationLabel}`,
      `${step.completionNote} ${line.epilogue}`,
    );
    return { advanced: true, completedStory: true, message: msg };
  }

  const nextStep = line.steps[idx + 1];
  const msg = `${step.completionNote} Next: ${nextStep.title}.`;
  state.latestHeadline = msg;
  state.pendingChime = 'clue';
  appendAnthologyPage(
    state,
    'clue',
    `Clue Found · ${step.title}`,
    `${line.title} (${idx + 1}/${line.steps.length})`,
    `${step.clueText} ${step.completionNote}`,
  );
  return { advanced: true, completedStory: false, message: msg };
}

/**
 * Checks proximity to all 18 hidden Edward Hopper secrets and collects any newly discovered secret.
 */
export function checkSecretDiscovery(
  state: HopperStoryState,
  px: number,
  py: number,
  pz: number,
  pickupRadius = 2.6,
): { foundId: string; name: string; lore: string } | null {
  for (const secret of HOPPER_SECRETS) {
    if (state.foundSecretIds.includes(secret.id)) continue;
    const dist = Math.hypot(px - secret.x, py - secret.y, pz - secret.z);
    if (dist <= pickupRadius) {
      state.foundSecretIds.push(secret.id);
      state.latestHeadline = `Secret Found (${state.foundSecretIds.length}/${HOPPER_SECRETS.length}): ${secret.name}`;
      state.pendingChime = 'secret';
      appendAnthologyPage(
        state,
        'secret',
        `Artifact Uncovered · ${secret.name}`,
        secret.location,
        secret.lore,
      );
      return { foundId: secret.id, name: secret.name, lore: secret.lore };
    }
  }
  return null;
}

/**
 * Steps the Dwarf Fortress–inspired emergent chronicle simulation:
 * updates resident moods, faction standings, grudges, and triggers "Painterly Reverie"
 * events that forge named Hopper oil-study artifacts into numbered Anthology Pages.
 */
export function stepStoryEngine(state: HopperStoryState, dt: number): AnthologyPage | null {
  const safeDt = Math.max(0, Math.min(dt, 5));
  state.simClockSec += safeDt;
  if (state.simClockSec < state.nextEventAtSec) return null;

  state.nextEventAtSec = state.simClockSec + 14 + nextRand(state) * 10;

  // Charge every resident's creative inspiration subtly
  for (const r of state.residents) {
    r.reverieCharge = Math.min(100, r.reverieCharge + 7 + nextRand(state) * 14);
  }

  // Pick resident with highest reverieCharge or random active actor
  const reverieCandidate = state.residents.find((r) => r.reverieCharge >= 95);
  if (reverieCandidate) {
    reverieCandidate.reverieCharge = 12;
    reverieCandidate.mood = 'painterly-reverie';
    reverieCandidate.artifactsForged += 1;

    const titleBase = ARTIFACT_TITLES[(state.artifacts.length + Math.floor(nextRand(state) * 3)) % ARTIFACT_TITLES.length];
    const title = `${titleBase}`;
    const pigments = PIGMENT_PALETTES[state.artifacts.length % PIGMENT_PALETTES.length];

    const artifact: ForgedHopperArtifact = {
      id: `hopper-study-${state.artifacts.length + 1}`,
      title,
      artistName: reverieCandidate.name,
      faction: reverieCandidate.faction,
      pigments,
      createdAtSec: Math.round(state.simClockSec),
    };
    state.artifacts.push(artifact);

    const faction = state.factions.find((f) => f.id === reverieCandidate.faction);
    if (faction) faction.standing = Math.min(100, faction.standing + 6);

    const body = `${reverieCandidate.name} (${reverieCandidate.role}) entered a Painterly Reverie and forged "${artifact.title}" in ${pigments}. All nearby lamps seemed to steady in admiration.`;
    state.latestHeadline = `Painterly Reverie! ${reverieCandidate.name} painted "${artifact.title}"`;
    state.pendingChime = 'reverie';

    return appendAnthologyPage(
      state,
      'reverie',
      `Painterly Reverie · "${artifact.title}"`,
      `${reverieCandidate.name} · ${faction?.name ?? reverieCandidate.faction}`,
      body,
    );
  }

  // Otherwise generate a Dwarf Fortress–style emergent faction / grudge / mood chronicle beat
  const actor = state.residents[Math.floor(nextRand(state) * state.residents.length)];
  const other = state.residents[(state.residents.indexOf(actor) + 1 + Math.floor(nextRand(state) * (state.residents.length - 1))) % state.residents.length];
  const faction = state.factions.find((f) => f.id === actor.faction);
  const roll = nextRand(state);

  if (roll < 0.34) {
    // Emergent grudge or quiet rivalry
    actor.mood = 'brooding';
    actor.grudgeAgainst = other.name;
    if (faction) faction.standing = Math.max(-100, faction.standing - 2);
    const body = `${actor.name} grew brooding over ${other.name} leaving the transom shade half-drawn before golden hour, nursing a quiet neighborhood grudge.`;
    state.latestHeadline = `Chronicle · ${actor.name} nurses a quiet grudge against ${other.name}.`;
    return appendAnthologyPage(
      state,
      'chronicle',
      `Neighborhood Tension · ${actor.name}`,
      `${faction?.name ?? actor.faction} · Mood: Brooding`,
      body,
    );
  }

  if (roll < 0.68) {
    // Faction camaraderie & inspiration boost
    actor.mood = 'inspired';
    actor.grudgeAgainst = null;
    actor.reverieCharge = Math.min(100, actor.reverieCharge + 22);
    if (faction) faction.standing = Math.min(100, faction.standing + 4);
    const body = `Over steaming diner coffee, ${actor.name} and ${other.name} compared the diagonal shadow angles falling across the El-Train ironwork. ${faction?.name ?? 'The guild'} spirits rose.`;
    state.latestHeadline = `Chronicle · ${actor.name} & ${other.name} share twilight studies.`;
    return appendAnthologyPage(
      state,
      'chronicle',
      `Quiet Fellowship · ${faction?.name ?? actor.faction}`,
      `${actor.name} & ${other.name}`,
      body,
    );
  }

  // Contemplative nocturnal observation
  const moods: ResidentMood[] = ['contemplative', 'restless', 'inspired'];
  actor.mood = moods[Math.floor(nextRand(state) * moods.length)];
  const body = `${actor.name} paused beside the inlaid brass thread as the 8th Street IND local rumbled beneath the pavement, noting a fresh shift in the coastal wind.`;
  state.latestHeadline = `Chronicle · ${actor.name} (${actor.mood}) watches the passing trains.`;
  return appendAnthologyPage(
    state,
    'chronicle',
    `Nocturne Log · ${actor.name}`,
    `${actor.role} · Mood: ${actor.mood}`,
    body,
  );
}

export function consumePendingChime(state: HopperStoryState): HopperStoryState['pendingChime'] {
  const c = state.pendingChime;
  state.pendingChime = 'none';
  return c;
}
