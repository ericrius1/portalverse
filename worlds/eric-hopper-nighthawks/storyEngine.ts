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
  reverieCharge: number; // 0..100; hits 100 -> Painterly Reverie (Fey Mood) forges an artifact!
  grudgeAgainst: string | null;
  allyName: string | null;
  artifactsForged: number;
  traits: string[];
  likes: string;
  dislikes: string;
  currentActivity: string;
  memories: string[];
  latestUtterance: string;
  utteranceTimer: number;
  reverieAuraTimer: number;
}

export type DialogueAction = 'gossip' | 'inspire' | 'mediate' | 'case';

export interface DialogueOutcome {
  resident: HopperResident;
  reply: string;
  triggeredReverie: boolean;
  forgedArtifact: ForgedHopperArtifact | null;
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
  'Study in Jade Neon & Rain No. 14',
  'Nocturne of the Kowloon El-Train',
  'Salt Light on Empty Pine',
  'Corner Cha Chaan Teng at 2:15 AM',
  'Venetian Red Brick Under Magenta Glass',
  'Velvet Alcove, Golden Phoenix Balcony',
  'Three Scarlet Globes Before Pines',
  'Parallelogram of Victoria Harbour Gold',
  'Steam Gauge in Brick Shadow',
  'Celadon Cup Above Neon Avenue',
  'Sandstone Setback at Wan Chai Dusk',
  'Fresnel Prism Over Neon Roofs',
] as const;

const PIGMENT_PALETTES = [
  'cadmium yellow, neon viridian & burnt umber',
  'electric magenta, Prussian blue & zinc white',
  'Venetian red, lantern vermilion & lampblack',
  'cobalt violet, Naples yellow & harbour cyan',
  'crimson alizarin, tarnished brass & jade glass',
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
      {
        id: 'nora',
        name: 'Nora Gallagher',
        role: 'Neon Sign Painter & Etcher',
        faction: 'village-painters',
        mood: 'inspired',
        reverieCharge: 88,
        grudgeAgainst: null,
        allyName: 'Mei-Ling Wong',
        artifactsForged: 0,
        traits: ['Obsessed with neon reflections', 'On the brink of a Fey Mood', 'Quick sketcher'],
        likes: 'jade glass tubes, wet asphalt streaks, warm rain',
        dislikes: 'dim alleyways, smudged charcoal',
        currentActivity: 'Sketching overhanging 80s neon signs near the entrance',
        memories: ['Arrived at Greenwich & Mong Kok corner with fresh copperplate ink'],
        latestUtterance: 'Look at that jade & magenta rain—one good spark and I will paint a masterwork!',
        utteranceTimer: 16,
        reverieAuraTimer: 0,
      },
      {
        id: 'corrigan',
        name: 'Det. Hal Corrigan',
        role: 'Precinct 14 Night Desk',
        faction: 'precinct-14',
        mood: 'brooding',
        reverieCharge: 34,
        grudgeAgainst: 'Arthur "Artie" Finch',
        allyName: 'Inspector Raymond Lau',
        artifactsForged: 0,
        traits: ['Stubborn', 'Suspicious of alibis', 'Drinks black coffee'],
        likes: 'raincoats, neon pawnbroker shadows, tidy case files',
        dislikes: 'cold coffee, witnesses who look away',
        currentActivity: 'Watching the entrance avenue & nursing a grudge against Artie',
        memories: ['Spotted a silver cigarette case vanish near the diner at 1:48 AM'],
        latestUtterance: 'Artie Finch knows more about that 1:48 AM alibi than he is letting on...',
        utteranceTimer: 14,
        reverieAuraTimer: 0,
      },
      {
        id: 'sidney',
        name: 'Sidney Bell',
        role: 'Third Ave El Conductor',
        faction: 'el-conductors',
        mood: 'restless',
        reverieCharge: 52,
        grudgeAgainst: 'Det. Hal Corrigan',
        allyName: 'Mabel Cho',
        artifactsForged: 0,
        traits: ['Punctual to the second', 'Hums jazz rhythms', 'Loves brass ticket punches'],
        likes: 'iron viaduct sparks, red paper lanterns, on-time shuttles',
        dislikes: 'police delays on the platform',
        currentActivity: 'Checking the El timetable beneath the 2F Lantern Footbridge',
        memories: ['Punched forty-two crescent transfers on the midnight express'],
        latestUtterance: 'Corrigan held my train three minutes! Tell him the El waits for nobody.',
        utteranceTimer: 12,
        reverieAuraTimer: 0,
      },
      {
        id: 'mabel',
        name: 'Mabel Cho',
        role: 'Kowloon Tea & 2F Chop Suey Hostess',
        faction: 'diner-regulars',
        mood: 'contemplative',
        reverieCharge: 62,
        grudgeAgainst: null,
        allyName: 'Arthur "Artie" Finch',
        artifactsForged: 0,
        traits: ['Gracious', 'Remembers every regular’s tea', 'Collector of celadon'],
        likes: 'jasmine steam, Cantonese radio jazz, red-and-gold lanterns',
        dislikes: 'rushed dinners, loud sirens',
        currentActivity: 'Greeting midnight strollers outside Early Sunday Row',
        memories: ['Brewed a fresh pot of oolong upstairs in the 2F Chop Suey parlor'],
        latestUtterance: 'Come up the stairs to 2F Chop Suey—the tea is hot and the neon is glowing!',
        utteranceTimer: 15,
        reverieAuraTimer: 0,
      },
      {
        id: 'clara',
        name: 'Clara Vance',
        role: 'Golden Phoenix / Palace Usherette',
        faction: 'village-painters',
        mood: 'inspired',
        reverieCharge: 72,
        grudgeAgainst: null,
        allyName: 'Nora Gallagher',
        artifactsForged: 0,
        traits: ['Daydreamer', 'Photographic memory for faces', 'Soft-spoken'],
        likes: 'cinema marquees, Wong Kar-wai crimson drapes, rain on glass',
        dislikes: 'burned-out marquee bulbs',
        currentActivity: 'Watching late-show patrons beneath the glowing cinema marquee',
        memories: ['Saw a grey fedora hurry past the crimson drapes toward the Brass Helix'],
        latestUtterance: 'The late show just started—every shadow in this street is a frame of film.',
        utteranceTimer: 13,
        reverieAuraTimer: 0,
      },
      {
        id: 'artie',
        name: 'Arthur "Artie" Finch',
        role: 'Nighthawks & Cha Chaan Teng Counterman',
        faction: 'diner-regulars',
        mood: 'contemplative',
        reverieCharge: 48,
        grudgeAgainst: 'Det. Hal Corrigan',
        allyName: 'Mabel Cho',
        artifactsForged: 0,
        traits: ['Steady hands', 'Knows every midnight secret', 'Polishes urns constantly'],
        likes: 'milk tea, hot coffee, emerald neon glare',
        dislikes: 'detectives poking around his counter',
        currentActivity: 'Taking a rain-soaked breather outside Phillies Nighthawks Diner',
        memories: ['Slid a damp IND subway stub under the corner saucer'],
        latestUtterance: 'Fresh coffee and Hong Kong milk tea inside—don’t mind Corrigan glaring at me.',
        utteranceTimer: 10,
        reverieAuraTimer: 0,
      },
      {
        id: 'meiling',
        name: 'Mei-Ling Wong',
        role: 'Mong Kok Neon Glassblower',
        faction: 'village-painters',
        mood: 'inspired',
        reverieCharge: 79,
        grudgeAgainst: null,
        allyName: 'Nora Gallagher',
        artifactsForged: 0,
        traits: ['Master tube-bender', 'Fearless on scaffolds', 'Laughs easily'],
        likes: 'argon blue, neon coral, midnight street noodles',
        dislikes: 'flickering transformers',
        currentActivity: 'Tuning the magenta & cyan neon transformers at 14th St crossing',
        memories: ['Bent a fresh dragons-and-lanterns tube for the 2F footbridge'],
        latestUtterance: 'Just lit the new Kowloon signs—look how the wet street catches the pink!',
        utteranceTimer: 11,
        reverieAuraTimer: 0,
      },
      {
        id: 'salter',
        name: 'Capt. Owen Salter',
        role: 'Harbor Watch Lightkeeper',
        faction: 'harbor-watch',
        mood: 'inspired',
        reverieCharge: 74,
        grudgeAgainst: null,
        allyName: 'Ezra Kline',
        artifactsForged: 0,
        traits: ['Weather-wise', 'Climbs 165 m without panting', 'Poetic'],
        likes: 'Fresnel lenses, harbour foghorns, sea spray',
        dislikes: 'missing canvases, rusted brass',
        currentActivity: 'Surveying the wet avenue before heading up the Grand Hotel Helix',
        memories: ['Noticed a rolled Maine seascape missing from the 165 m lighthouse easel'],
        latestUtterance: 'Take the Brass Helix east of here—from 58 m up you can see the whole harbour!',
        utteranceTimer: 9,
        reverieAuraTimer: 0,
      },
      {
        id: 'ezra',
        name: 'Ezra Kline',
        role: 'Mobilgas & Late-Night Stall Attendant',
        faction: 'harbor-watch',
        mood: 'contemplative',
        reverieCharge: 40,
        grudgeAgainst: null,
        allyName: 'Capt. Owen Salter',
        artifactsForged: 0,
        traits: ['Tinkerer', 'Kind to stray cats', 'Night owl'],
        likes: 'scarlet pump globes, spruce scent, roast duck skewers',
        dislikes: 'empty tanks after midnight',
        currentActivity: 'Tending the glowing red pumps & steaming noodle cart',
        memories: ['Found a turpentine-scented canvas tube beside the third scarlet pump'],
        latestUtterance: 'Rain makes the scarlet globes shine twice as bright—careful on the subway stairs!',
        utteranceTimer: 8,
        reverieAuraTimer: 0,
      },
      {
        id: 'raymond',
        name: 'Inspector Raymond Lau',
        role: 'Wan Chai Harbor Liaison',
        faction: 'precinct-14',
        mood: 'contemplative',
        reverieCharge: 58,
        grudgeAgainst: null,
        allyName: 'Det. Hal Corrigan',
        artifactsForged: 0,
        traits: ['Sharp suit', 'Fluent in two cities', 'Calm under pressure'],
        likes: 'midnight jazz, rain-washed tiled subways, crisp umbrellas',
        dislikes: 'unsolved dispatches, broken streetlamps',
        currentActivity: 'Monitoring the NE IND Subway entrance & harbour dispatches',
        memories: ['Tracked a coded Sunday edition from Wan Chai to Greenwich Avenue'],
        latestUtterance: 'Subway train pulls in below every minute—step right aboard when it docks.',
        utteranceTimer: 7,
        reverieAuraTimer: 0,
      },
    ],
    artifacts: [],
    chroniclePages: initialPages,
    nextPageNumber: initialPages.length + 1,
    simClockSec: 0,
    nextEventAtSec: 4,
    rngState: seed >>> 0,
    latestHeadline: '1980s neon hums over wet Greenwich Ave. Walk up & press [E] to talk with residents or [C] for the Dwarf Fortress Chronicle!',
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

function pushMemory(r: HopperResident, entry: string): void {
  r.memories.unshift(entry);
  if (r.memories.length > 6) r.memories.length = 6;
}

function forgeMasterworkForResident(
  state: HopperStoryState,
  resident: HopperResident,
  sparkedByPlayer = false,
): { artifact: ForgedHopperArtifact; page: AnthologyPage } {
  resident.reverieCharge = 14;
  resident.mood = 'painterly-reverie';
  resident.artifactsForged += 1;
  resident.reverieAuraTimer = 14;

  const titleBase =
    ARTIFACT_TITLES[(state.artifacts.length + Math.floor(nextRand(state) * 3)) % ARTIFACT_TITLES.length];
  const pigments = PIGMENT_PALETTES[state.artifacts.length % PIGMENT_PALETTES.length];

  const artifact: ForgedHopperArtifact = {
    id: `hopper-study-${state.artifacts.length + 1}`,
    title: titleBase,
    artistName: resident.name,
    faction: resident.faction,
    pigments,
    createdAtSec: Math.round(state.simClockSec),
  };
  state.artifacts.push(artifact);

  const faction = state.factions.find((f) => f.id === resident.faction);
  if (faction) faction.standing = Math.min(100, faction.standing + 8);

  resident.currentActivity = `FEY MOOD! Forged masterwork "${artifact.title}"`;
  resident.latestUtterance = `⚡ FEY MOOD! I just forged "${artifact.title}" in ${pigments}!`;
  resident.utteranceTimer = 14;
  pushMemory(
    resident,
    `${sparkedByPlayer ? 'Inspired by you, forged' : 'Entered a Fey Mood and forged'} "${artifact.title}" (${pigments})`,
  );

  const body = sparkedByPlayer
    ? `Your conversation sparked a sudden Painterly Reverie in ${resident.name} (${resident.role})! Under the buzzing 1980s neon they forged "${artifact.title}" in ${pigments}.`
    : `${resident.name} (${resident.role}) entered a Painterly Reverie (Fey Mood) and forged "${artifact.title}" in ${pigments}. Nearby neon signs steadied in admiration.`;
  state.latestHeadline = `⚡ FEY MOOD! ${resident.name} forged "${artifact.title}"`;
  state.pendingChime = 'reverie';

  const page = appendAnthologyPage(
    state,
    'reverie',
    `Painterly Reverie · "${artifact.title}"`,
    `${resident.name} · ${faction?.name ?? resident.faction}`,
    body,
  );
  return { artifact, page };
}

/**
 * Steps the Dwarf Fortress–inspired emergent chronicle simulation:
 * updates resident moods, faction standings, grudges, overhead speech timers,
 * and triggers "Painterly Reverie" (Fey Mood) events that forge named masterwork artifacts.
 */
export function stepStoryEngine(state: HopperStoryState, dt: number): AnthologyPage | null {
  const safeDt = Math.max(0, Math.min(dt, 5));
  state.simClockSec += safeDt;

  // Tick live speech bubble & Fey Mood aura timers
  for (const r of state.residents) {
    if (r.utteranceTimer > 0) r.utteranceTimer = Math.max(0, r.utteranceTimer - safeDt);
    if (r.reverieAuraTimer > 0) r.reverieAuraTimer = Math.max(0, r.reverieAuraTimer - safeDt);
  }

  if (state.simClockSec < state.nextEventAtSec) return null;

  state.nextEventAtSec = state.simClockSec + 9 + nextRand(state) * 6;

  // Charge every resident's creative inspiration subtly
  for (const r of state.residents) {
    r.reverieCharge = Math.min(100, r.reverieCharge + 6 + nextRand(state) * 12);
  }

  // Pick resident with highest reverieCharge >= 95 to enter a Fey Mood!
  const reverieCandidate = state.residents.find((r) => r.reverieCharge >= 95);
  if (reverieCandidate) {
    return forgeMasterworkForResident(state, reverieCandidate, false).page;
  }

  // Otherwise generate a Dwarf Fortress–style emergent faction / grudge / mood chronicle beat
  const actor = state.residents[Math.floor(nextRand(state) * state.residents.length)];
  const other =
    state.residents[
      (state.residents.indexOf(actor) + 1 + Math.floor(nextRand(state) * (state.residents.length - 1))) %
        state.residents.length
    ];
  const faction = state.factions.find((f) => f.id === actor.faction);
  const roll = nextRand(state);

  if (roll < 0.34) {
    // Emergent grudge or quiet rivalry
    actor.mood = 'brooding';
    actor.grudgeAgainst = other.name;
    actor.currentActivity = `Nursing a grudge against ${other.name}`;
    actor.latestUtterance = `💢 Still steamed at ${other.name} over that neon shutter argument...`;
    actor.utteranceTimer = 11;
    pushMemory(actor, `Grew brooding over ${other.name} blocking the neon corner view`);
    if (faction) faction.standing = Math.max(-100, faction.standing - 2);
    const body = `${actor.name} grew brooding over ${other.name} leaving the transom shade half-drawn beneath the Hong Kong neon, nursing a neighborhood grudge.`;
    state.latestHeadline = `💢 Grudge · ${actor.name} is fuming at ${other.name}.`;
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
    actor.allyName = other.name;
    actor.reverieCharge = Math.min(100, actor.reverieCharge + 20);
    actor.currentActivity = `Trading midnight stories with ${other.name}`;
    actor.latestUtterance = `✨ Talked shop with ${other.name}—this neon rain gives me an idea!`;
    actor.utteranceTimer = 11;
    pushMemory(actor, `Shared milk tea & twilight studies with ${other.name} (+inspiration)`);
    if (faction) faction.standing = Math.min(100, faction.standing + 4);
    const body = `Over steaming milk tea and coffee, ${actor.name} and ${other.name} compared the neon reflections across the wet asphalt. ${faction?.name ?? 'The guild'} spirits rose.`;
    state.latestHeadline = `✨ Fellowship · ${actor.name} & ${other.name} swap neon studies.`;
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
  actor.currentActivity = `Watching the neon rain & passing trains (${actor.mood})`;
  actor.latestUtterance = `The 8th St train rumbled right beneath my shoes—neon looks vivid tonight.`;
  actor.utteranceTimer = 9;
  pushMemory(actor, `Watched the rain-streaked neon glow along Greenwich Avenue`);
  const body = `${actor.name} paused beneath the red lanterns as the 8th Street IND local rumbled beneath the pavement, noting a warm shift in the harbour wind.`;
  state.latestHeadline = `Chronicle · ${actor.name} (${actor.mood}) watches the neon street.`;
  return appendAnthologyPage(
    state,
    'chronicle',
    `Nocturne Log · ${actor.name}`,
    `${actor.role} · Mood: ${actor.mood}`,
    body,
  );
}

/** Builds a rich, live Dwarf Fortress greeting grounded in the resident's current state. */
export function getResidentGreeting(state: HopperStoryState, residentId: string): string {
  const r = state.residents.find((x) => x.id === residentId);
  if (!r) return 'The rain hums under the neon signs.';

  const parts: string[] = [];
  if (r.mood === 'painterly-reverie') {
    const latest = state.artifacts.filter((a) => a.artistName === r.name).at(-1);
    parts.push(
      latest
        ? `Still buzzing from my Fey Mood! Have you seen "${latest.title}"? Every drop of neon rain fell right into place.`
        : `My mind is electric—every overhanging sign feels like brushstrokes waiting to dry!`,
    );
  } else if (r.grudgeAgainst) {
    parts.push(
      `Look, I'm trying to enjoy the neon night, but ${r.grudgeAgainst} really got under my skin earlier. (${r.currentActivity}.)`,
    );
  } else if (r.reverieCharge >= 80) {
    parts.push(
      `I'm right on the edge of a Painterly Reverie (${Math.round(r.reverieCharge)}% inspiration)! Spark one more idea and I'll forge a masterwork right here on the street!`,
    );
  } else {
    parts.push(r.latestUtterance || `Good evening, traveler. ${r.currentActivity}.`);
  }

  if (r.memories.length > 0) {
    parts.push(`Lately on my mind: "${r.memories[0]}."`);
  }
  return parts.join(' ');
}

/**
 * Lets the player directly interact with a Dwarf Fortress resident, visibly changing their mood,
 * grudges, faction standing, memories, overhead speech, or sparking an immediate Fey Mood artifact!
 */
export function interactWithResident(
  state: HopperStoryState,
  residentId: string,
  action: DialogueAction,
): DialogueOutcome | null {
  const r = state.residents.find((x) => x.id === residentId);
  if (!r) return null;

  const faction = state.factions.find((f) => f.id === r.faction);

  if (action === 'inspire') {
    r.reverieCharge = Math.min(100, r.reverieCharge + 28);
    if (faction) faction.standing = Math.min(100, faction.standing + 3);

    if (r.reverieCharge >= 100) {
      const { artifact } = forgeMasterworkForResident(state, r, true);
      return {
        resident: r,
        reply: `⚡ YES! That's the exact spark I needed! *Enters a Painterly Reverie* — behold "${artifact.title}", forged in ${artifact.pigments}! (${faction?.name ?? r.faction} standing rose to +${faction?.standing ?? 0}!)`,
        triggeredReverie: true,
        forgedArtifact: artifact,
      };
    }

    r.mood = 'inspired';
    r.currentActivity = `Inspired by your talk (Reverie ${Math.round(r.reverieCharge)}%)`;
    r.latestUtterance = `✨ That's brilliant! Reverie at ${Math.round(r.reverieCharge)}%—almost there!`;
    r.utteranceTimer = 11;
    pushMemory(r, `You sparked their creative passion (+28% Reverie)`);
    state.latestHeadline = `✨ ${r.name} grew inspired by your conversation (${Math.round(r.reverieCharge)}% Reverie).`;
    state.pendingChime = 'clue';
    return {
      resident: r,
      reply: `You've got a sharp eye for the light—my inspiration jumped to ${Math.round(r.reverieCharge)}%! Talk to me once more if you want to push me straight into a Fey Mood!`,
      triggeredReverie: false,
      forgedArtifact: null,
    };
  }

  if (action === 'mediate') {
    if (r.grudgeAgainst) {
      const rivalName = r.grudgeAgainst;
      const rival = state.residents.find((o) => o.name === rivalName);
      r.grudgeAgainst = null;
      r.mood = 'inspired';
      r.allyName = rivalName;
      r.reverieCharge = Math.min(100, r.reverieCharge + 16);
      r.currentActivity = `Reconciled with ${rivalName}`;
      r.latestUtterance = `🤝 You're right—life's too short to feud with ${rivalName}!`;
      r.utteranceTimer = 12;
      pushMemory(r, `You mediated their grudge with ${rivalName}`);
      if (rival) {
        if (rival.grudgeAgainst === r.name) rival.grudgeAgainst = null;
        rival.mood = 'contemplative';
        rival.latestUtterance = `🤝 Heard you smoothed things over with ${r.name}. Much obliged.`;
        rival.utteranceTimer = 10;
        pushMemory(rival, `Reconciled with ${r.name} thanks to a traveler`);
      }
      if (faction) faction.standing = Math.min(100, faction.standing + 6);
      state.latestHeadline = `🤝 Truce! You mediated the grudge between ${r.name} & ${rivalName}.`;
      state.pendingChime = 'chapter';
      appendAnthologyPage(
        state,
        'chronicle',
        `Street Reconciliation · ${r.name} & ${rivalName}`,
        `${faction?.name ?? r.faction} · Grudge Resolved`,
        `Under the glowing Hong Kong lanterns, you talked ${r.name} out of their grudge against ${rivalName}. Both factions took note.`,
      );
      return {
        resident: r,
        reply: `Heh... alright, maybe I was too hard on ${rivalName}. Next round of milk tea at Phillies Diner is on me. (Grudge resolved, +6 ${faction?.name ?? 'faction'} standing!)`,
        triggeredReverie: false,
        forgedArtifact: null,
      };
    }

    // No active grudge: share juicy street gossip that stirs DF dynamics!
    const target = state.residents.find((o) => o.id !== r.id && o.name !== r.allyName) ?? state.residents[0];
    r.mood = 'restless';
    r.grudgeAgainst = target.name;
    r.currentActivity = `Suspicious of ${target.name} after street gossip`;
    r.latestUtterance = `🤨 Wait—${target.name} said WHAT about the neon signs?!`;
    r.utteranceTimer = 12;
    pushMemory(r, `Heard spicy rumor about ${target.name} from a traveler`);
    state.latestHeadline = `🗣️ Rumor spreads! ${r.name} now eyes ${target.name} suspiciously.`;
    state.pendingChime = 'clue';
    appendAnthologyPage(
      state,
      'chronicle',
      `Midnight Gossip · ${r.name}`,
      `Rivalry Sparked with ${target.name}`,
      `A whispered rumor on neon-lit Greenwich Avenue set ${r.name} brooding over ${target.name}. The quarter's web of grudges shifts.`,
    );
    return {
      resident: r,
      reply: `Hold on—${target.name} really said that?! No wonder the quarter's been buzzing! I'll keep an eye on them... (New Dwarf Fortress rivalry sparked!)`,
      triggeredReverie: false,
      forgedArtifact: null,
    };
  }

  if (action === 'case') {
    const line = getActiveStoryline(state);
    const step = getActiveStoryStep(state);
    if (!step) {
      r.latestUtterance = `Heard you cracked "${line.title}"! Switch cases with [M].`;
      r.utteranceTimer = 9;
      return {
        resident: r,
        reply: `Word travels fast under the neon—you already solved "${line.title}"! Press [M] to pick up another noir case in the quarter.`,
        triggeredReverie: false,
        forgedArtifact: null,
      };
    }
    r.latestUtterance = `Try ${step.locationLabel}—word is there's a clue there.`;
    r.utteranceTimer = 10;
    pushMemory(r, `Pointed you toward "${step.title}"`);
    return {
      resident: r,
      reply: `Working "${line.title}"? Head toward ${step.locationLabel}: "${step.clueText}" (Follow the stairs or ride the shuttle trains if it's on another tier!)`,
      triggeredReverie: false,
      forgedArtifact: null,
    };
  }

  // 'gossip' — live quarter news from the Dwarf Fortress simulation
  const latestChronicle = state.chroniclePages[state.chroniclePages.length - 1];
  const grudgers = state.residents.filter((x) => x.grudgeAgainst);
  const artCount = state.artifacts.length;
  const newsParts: string[] = [];
  if (latestChronicle && latestChronicle.kind !== 'chapter') {
    newsParts.push(`Latest word on the street: ${latestChronicle.body}`);
  } else {
    newsParts.push(`The quarter is humming tonight—ten of us are out under the 1980s neon lanterns.`);
  }
  if (grudgers.length > 0) {
    const g = grudgers[0];
    newsParts.push(`Right now ${g.name} is nursing a grudge against ${g.grudgeAgainst}.`);
  }
  if (artCount > 0) {
    const lastArt = state.artifacts[artCount - 1];
    newsParts.push(`${artCount} masterwork(s) forged so far—most recently "${lastArt.title}" by ${lastArt.artistName}!`);
  } else {
    newsParts.push(`No masterworks forged yet tonight—try sparking someone's inspiration to trigger a Fey Mood!`);
  }
  r.latestUtterance = `💬 Caught up with a traveler about the quarter's drama.`;
  r.utteranceTimer = 9;
  pushMemory(r, `Chatted with you about the latest quarter chronicle`);
  return {
    resident: r,
    reply: newsParts.join(' '),
    triggeredReverie: false,
    forgedArtifact: null,
  };
}

export function consumePendingChime(state: HopperStoryState): HopperStoryState['pendingChime'] {
  const c = state.pendingChime;
  state.pendingChime = 'none';
  return c;
}
