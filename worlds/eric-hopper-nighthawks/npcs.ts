import * as THREE from 'three/webgpu';
import { EL_TRAIN_Y, FLOOR_2_Y, SIDEWALK_Y, SUB_1_Y } from './terrain';
import { instanceModel, type HopperKit, type HopperModelId, type ModelInstances } from './models';
import type { HopperResident, HopperStoryState, ResidentMood } from './storyEngine';

/**
 * LIVING DWARF FORTRESS RESIDENTS & BUSTLING 1980s HONG KONG STREET CROWD (`npcs.ts`)
 *
 * - 10 named talkable Dwarf Fortress residents placed immediately around the entrance promenade
 *   (Z = +30..+14) and core Greenwich Ave / 14th St intersections so you see & can talk to them
 *   within seconds of arriving.
 * - 24 animated ambient pedestrians walking continuous sidewalk, 2F footbridge, 14th St,
 *   subway concourse, and El-train platform loops — eliminating the empty-city feeling.
 * - GPU-instanced using the Blender figure models (`standingMan`, `usherette`, `counterman`)
 *   with primitive fallback for unit tests (only ~3-4 instanced draw calls for all 34 NPCs!).
 * - Diegetic 3D overhead Dwarf Fortress badges (name, live mood icon, speech bubble & `[E] Talk`)
 *   plus 1 instanced pulsing ground aura ring that flares gold-magenta during a Fey Mood!
 */

type FigureKind = 'standingMan' | 'usherette' | 'counterman';

interface NamedNpcPlacement {
  residentId: string;
  figure: FigureKind;
  waypoints: ReadonlyArray<readonly [number, number, number]>;
  speed: number;
  accentHex: string;
}

const NAMED_NPC_PLACEMENTS: ReadonlyArray<NamedNpcPlacement> = [
  // Immediately visible right ahead of the Entrance Portal (Z = +36.25 -> looking -Z)!
  {
    residentId: 'nora',
    figure: 'usherette',
    waypoints: [
      [-5.1, SIDEWALK_Y, 30.2],
      [-5.3, SIDEWALK_Y, 26.8],
      [-6.2, SIDEWALK_Y, 28.4],
    ],
    speed: 0.72,
    accentHex: '#4effc6',
  },
  {
    residentId: 'corrigan',
    figure: 'standingMan',
    waypoints: [
      [5.1, SIDEWALK_Y, 29.0],
      [5.4, SIDEWALK_Y, 25.0],
      [6.3, SIDEWALK_Y, 27.2],
    ],
    speed: 0.68,
    accentHex: '#ff6678',
  },
  {
    residentId: 'sidney',
    figure: 'counterman',
    waypoints: [
      [-5.2, SIDEWALK_Y, 21.8],
      [-5.2, SIDEWALK_Y, 18.2],
    ],
    speed: 0.85,
    accentHex: '#ffd466',
  },
  {
    residentId: 'mabel',
    figure: 'usherette',
    waypoints: [
      [5.4, SIDEWALK_Y, 19.8],
      [5.6, SIDEWALK_Y, 15.6],
    ],
    speed: 0.64,
    accentHex: '#ff8cc8',
  },
  {
    residentId: 'clara',
    figure: 'usherette',
    waypoints: [
      [-5.6, SIDEWALK_Y, 15.2],
      [-5.6, SIDEWALK_Y, 11.4],
    ],
    speed: 0.62,
    accentHex: '#ff7096',
  },
  {
    residentId: 'salter',
    figure: 'standingMan',
    waypoints: [
      [5.5, SIDEWALK_Y, 8.6],
      [8.2, SIDEWALK_Y, 6.8],
    ],
    speed: 0.7,
    accentHex: '#66e0ff',
  },
  {
    residentId: 'meiling',
    figure: 'usherette',
    waypoints: [
      [-5.4, SIDEWALK_Y, -6.6],
      [-7.8, SIDEWALK_Y, -6.4],
    ],
    speed: 0.78,
    accentHex: '#ff52c8',
  },
  {
    residentId: 'artie',
    figure: 'counterman',
    waypoints: [
      [-5.4, SIDEWALK_Y, -9.2],
      [-5.6, SIDEWALK_Y, -13.2],
    ],
    speed: 0.6,
    accentHex: '#5effb8',
  },
  {
    residentId: 'ezra',
    figure: 'standingMan',
    waypoints: [
      [6.2, SIDEWALK_Y, -12.2],
      [6.4, SIDEWALK_Y, -16.4],
    ],
    speed: 0.66,
    accentHex: '#ff8a4c',
  },
  {
    residentId: 'raymond',
    figure: 'standingMan',
    waypoints: [
      [5.4, SIDEWALK_Y, -19.8],
      [5.4, SIDEWALK_Y, -25.4],
    ],
    speed: 0.76,
    accentHex: '#7ad8ff',
  },
];

interface AmbientWalkerSpec {
  figure: FigureKind;
  waypoints: ReadonlyArray<readonly [number, number, number]>;
  speed: number;
  phase: number;
  tintHex: string;
}

const AMBIENT_WALKERS: ReadonlyArray<AmbientWalkerSpec> = [
  // Entrance promenade sidewalks (Z = +33 .. +9) — instant street bustle right when you arrive!
  { figure: 'standingMan', waypoints: [[-5.6, SIDEWALK_Y, 33.0], [-5.6, SIDEWALK_Y, 9.5]], speed: 1.35, phase: 0.08, tintHex: '#3c4c64' },
  { figure: 'usherette', waypoints: [[5.6, SIDEWALK_Y, 9.5], [5.6, SIDEWALK_Y, 33.0]], speed: 1.25, phase: 0.24, tintHex: '#8c3448' },
  { figure: 'counterman', waypoints: [[-6.1, SIDEWALK_Y, 29.0], [-6.1, SIDEWALK_Y, 12.0]], speed: 1.12, phase: 0.56, tintHex: '#d8d2c2' },
  { figure: 'standingMan', waypoints: [[6.1, SIDEWALK_Y, 32.5], [6.1, SIDEWALK_Y, 11.0]], speed: 1.42, phase: 0.72, tintHex: '#2f4542' },
  { figure: 'usherette', waypoints: [[-5.3, SIDEWALK_Y, 32.0], [-5.3, SIDEWALK_Y, 17.0]], speed: 1.18, phase: 0.88, tintHex: '#5e3c68' },
  { figure: 'standingMan', waypoints: [[5.3, SIDEWALK_Y, 24.0], [5.3, SIDEWALK_Y, 33.5]], speed: 1.08, phase: 0.41, tintHex: '#4c3f34' },

  // Overhead 2F Lantern Footbridge & 2F Avenue Skybridge (visible right above your head!)
  { figure: 'usherette', waypoints: [[-4.8, FLOOR_2_Y, 22.8], [6.2, FLOOR_2_Y, 22.8]], speed: 1.05, phase: 0.15, tintHex: '#9c3a50' },
  { figure: 'standingMan', waypoints: [[6.2, FLOOR_2_Y, 23.4], [-4.8, FLOOR_2_Y, 23.4]], speed: 1.15, phase: 0.65, tintHex: '#35485c' },
  { figure: 'counterman', waypoints: [[-5.6, FLOOR_2_Y, -12.6], [14.5, FLOOR_2_Y, -12.6]], speed: 1.0, phase: 0.35, tintHex: '#dfd8c8' },
  { figure: 'usherette', waypoints: [[14.5, FLOOR_2_Y, -12.2], [-5.6, FLOOR_2_Y, -12.2]], speed: 1.1, phase: 0.82, tintHex: '#44685e' },

  // Northern Greenwich Ave sidewalks (Z = -7 .. -32, past Phillies Diner & Mobilgas)
  { figure: 'standingMan', waypoints: [[-5.6, SIDEWALK_Y, -7.2], [-5.6, SIDEWALK_Y, -32.0]], speed: 1.32, phase: 0.18, tintHex: '#364454' },
  { figure: 'usherette', waypoints: [[5.6, SIDEWALK_Y, -32.0], [5.6, SIDEWALK_Y, -7.2]], speed: 1.24, phase: 0.52, tintHex: '#823b44' },
  { figure: 'counterman', waypoints: [[-6.0, SIDEWALK_Y, -29.0], [-6.0, SIDEWALK_Y, -8.5]], speed: 1.18, phase: 0.77, tintHex: '#d4ccbc' },
  { figure: 'standingMan', waypoints: [[6.0, SIDEWALK_Y, -8.0], [6.0, SIDEWALK_Y, -28.0]], speed: 1.28, phase: 0.33, tintHex: '#3e3932' },

  // 14th Street East-West Neon Boulevard sidewalks (X = -46 .. +46)
  { figure: 'standingMan', waypoints: [[-44.0, SIDEWALK_Y, 6.8], [-7.0, SIDEWALK_Y, 6.8]], speed: 1.4, phase: 0.12, tintHex: '#404c5c' },
  { figure: 'usherette', waypoints: [[-7.0, SIDEWALK_Y, -6.8], [-44.0, SIDEWALK_Y, -6.8]], speed: 1.3, phase: 0.48, tintHex: '#7d3448' },
  { figure: 'counterman', waypoints: [[7.5, SIDEWALK_Y, 6.8], [44.0, SIDEWALK_Y, 6.8]], speed: 1.22, phase: 0.62, tintHex: '#d8d0c0' },
  { figure: 'standingMan', waypoints: [[44.0, SIDEWALK_Y, -6.8], [7.5, SIDEWALK_Y, -6.8]], speed: 1.38, phase: 0.85, tintHex: '#2f443e' },
  { figure: 'usherette', waypoints: [[-36.0, SIDEWALK_Y, 7.2], [-15.0, SIDEWALK_Y, 7.2]], speed: 1.14, phase: 0.29, tintHex: '#5a3a5c' },
  { figure: 'standingMan', waypoints: [[15.0, SIDEWALK_Y, 7.2], [38.0, SIDEWALK_Y, 7.2]], speed: 1.26, phase: 0.71, tintHex: '#3b4a5e' },

  // Sub-1 IND Subway Concourse (-4.2 m) & Elevated El Platform (16.0 m)
  { figure: 'standingMan', waypoints: [[-18.0, SUB_1_Y, -12.0], [18.0, SUB_1_Y, -12.0]], speed: 1.18, phase: 0.22, tintHex: '#3e4652' },
  { figure: 'usherette', waypoints: [[16.0, SUB_1_Y, -9.5], [-16.0, SUB_1_Y, -9.5]], speed: 1.1, phase: 0.68, tintHex: '#7b3c4a' },
  { figure: 'counterman', waypoints: [[8.5, EL_TRAIN_Y, -5.5], [22.0, EL_TRAIN_Y, -5.5]], speed: 1.02, phase: 0.4, tintHex: '#d5cdb8' },
  { figure: 'standingMan', waypoints: [[21.0, EL_TRAIN_Y, -4.8], [8.5, EL_TRAIN_Y, -4.8]], speed: 1.08, phase: 0.9, tintHex: '#38464c' },
];

export interface TalkableNpcInfo {
  residentId: string;
  name: string;
  role: string;
  distance: number;
  x: number;
  y: number;
  z: number;
}

export interface HopperNpcsHandles {
  root: THREE.Group;
  namedCount: number;
  totalCount: number;
  update: (
    dt: number,
    elapsed: number,
    storyState: HopperStoryState,
    playerPos: THREE.Vector3 | null,
    activeDialogueResidentId: string | null,
  ) => void;
  findNearestTalkable: (px: number, py: number, pz: number, maxDist?: number) => TalkableNpcInfo | null;
  dispose: () => void;
}

interface ActorRuntime {
  figure: FigureKind;
  slot: number;
  waypoints: ReadonlyArray<readonly [number, number, number]>;
  speed: number;
  segIdx: number;
  segT: number;
  dir: 1 | -1;
  pauseTimer: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  bobPhase: number;
  residentId: string | null;
  accentHex: string;
}

interface OverheadBadge {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.Texture;
  material: THREE.SpriteMaterial;
  lastKey: string;
}

function moodTag(mood: ResidentMood, hasGrudge: boolean): { icon: string; label: string; color: string } {
  if (mood === 'painterly-reverie') return { icon: '⚡', label: 'FEY MOOD!', color: '#ffe169' };
  if (hasGrudge || mood === 'brooding') return { icon: '💢', label: hasGrudge ? 'GRUDGE' : 'BROODING', color: '#ff6e84' };
  if (mood === 'inspired') return { icon: '✨', label: 'INSPIRED', color: '#5effc8' };
  if (mood === 'restless') return { icon: '⏱', label: 'RESTLESS', color: '#ffad5e' };
  return { icon: '☕', label: 'MUSING', color: '#8ae8ff' };
}

function createOverheadBadge(): OverheadBadge {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.8, 1.05, 1);
    return { sprite, canvas: null, ctx: null, texture: tex, material: mat, lastKey: '' };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.9, 1.08, 1);
  return { sprite, canvas, ctx, texture: tex, material: mat, lastKey: '' };
}

function redrawBadge(
  badge: OverheadBadge,
  resident: HopperResident,
  isNearby: boolean,
  isTalking: boolean,
): void {
  const mInfo = moodTag(resident.mood, !!resident.grudgeAgainst);
  const speech = resident.utteranceTimer > 0 ? resident.latestUtterance : '';
  const key = `${resident.name}|${mInfo.label}|${Math.round(resident.reverieCharge / 5)}|${isNearby ? 1 : 0}|${isTalking ? 1 : 0}|${speech}`;
  if (key === badge.lastKey) return;
  badge.lastKey = key;

  const ctx = badge.ctx;
  const canvas = badge.canvas;
  if (!ctx || !canvas) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Speech bubble card on top when speaking, or compact DF mind placard
  const borderCol = isTalking
    ? '#ffe169'
    : resident.mood === 'painterly-reverie'
      ? '#ffea70'
      : isNearby
        ? '#5effd0'
        : mInfo.color;

  ctx.save();
  // Rounded translucent neon-edged placard
  const padX = 14;
  const padY = 12;
  const bw = W - padX * 2;
  const bh = speech ? H - padY * 2 : 108;
  const by = speech ? padY : H - bh - 10;

  ctx.fillStyle = isTalking || isNearby ? 'rgba(10, 18, 28, 0.90)' : 'rgba(10, 16, 26, 0.78)';
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = isNearby || isTalking ? 5 : 3;
  ctx.beginPath();
  ctx.roundRect(padX, by, bw, bh, 16);
  ctx.fill();
  ctx.stroke();

  // Header line: Name + Mood badge
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillStyle = '#fbf4e2';
  ctx.textAlign = 'left';
  ctx.fillText(resident.name, padX + 18, by + 30);

  ctx.font = 'bold 21px "Trebuchet MS", sans-serif';
  ctx.fillStyle = mInfo.color;
  ctx.textAlign = 'right';
  ctx.fillText(`${mInfo.icon} ${mInfo.label} · ${Math.round(resident.reverieCharge)}%`, W - padX - 18, by + 30);

  // Sub-line: Role or [E] TALK prompt when nearby
  ctx.textAlign = 'left';
  if (isTalking) {
    ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffe169';
    ctx.fillText('💬 Talking now — pick a reply [1-4]', padX + 18, by + 64);
  } else if (isNearby) {
    ctx.font = 'bold 23px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#5effd0';
    ctx.fillText(`💬 Press [E] to Talk · ${resident.role}`, padX + 18, by + 64);
  } else {
    ctx.font = '20px Georgia, serif';
    ctx.fillStyle = '#c8d6e2';
    ctx.fillText(resident.role, padX + 18, by + 64);
  }

  // Live Dwarf Fortress speech utterance (wrapped to 2 concise lines!)
  if (speech) {
    ctx.font = 'italic 21px Georgia, serif';
    ctx.fillStyle = '#fff0c8';
    const maxW = bw - 36;
    const words = speech.split(' ');
    const lines: string[] = [];
    let cur = '"';
    for (const w of words) {
      const test = cur.length > 1 ? `${cur} ${w}` : `${cur}${w}`;
      if (ctx.measureText(test).width > maxW && cur.length > 1) {
        lines.push(cur);
        cur = w;
        if (lines.length === 2) break;
      } else {
        cur = test;
      }
    }
    if (lines.length < 2) lines.push(`${cur}"`);
    else lines[1] = `${lines[1].slice(0, Math.max(0, lines[1].length - 2))}…"`;

    lines.forEach((ln, li) => {
      ctx.fillText(ln, padX + 18, by + 102 + li * 27);
    });
  }
  ctx.restore();
  badge.texture.needsUpdate = true;
}

/**
 * Builds all 10 named talkable Dwarf Fortress residents + 24 ambient city pedestrians.
 */
export function buildHopperNpcs(kit?: HopperKit): HopperNpcsHandles {
  const root = new THREE.Group();
  root.name = 'hopper-living-npcs';

  const actors: ActorRuntime[] = [];
  const perKind: Record<FigureKind, number> = { standingMan: 0, usherette: 0, counterman: 0 };

  for (const spec of NAMED_NPC_PLACEMENTS) {
    const p0 = spec.waypoints[0];
    const p1 = spec.waypoints[1] ?? p0;
    const slot = perKind[spec.figure]++;
    actors.push({
      figure: spec.figure,
      slot,
      waypoints: spec.waypoints,
      speed: spec.speed,
      segIdx: 0,
      segT: 0,
      dir: 1,
      pauseTimer: 1.2 + (slot % 3) * 0.7,
      x: p0[0],
      y: p0[1],
      z: p0[2],
      yaw: Math.atan2(-(p1[2] - p0[2]), p1[0] - p0[0]),
      bobPhase: slot * 1.3,
      residentId: spec.residentId,
      accentHex: spec.accentHex,
    });
  }

  for (const amb of AMBIENT_WALKERS) {
    const p0 = amb.waypoints[0];
    const p1 = amb.waypoints[1] ?? p0;
    const slot = perKind[amb.figure]++;
    const t0 = amb.phase;
    const x = p0[0] + (p1[0] - p0[0]) * t0;
    const y = p0[1] + (p1[1] - p0[1]) * t0;
    const z = p0[2] + (p1[2] - p0[2]) * t0;
    actors.push({
      figure: amb.figure,
      slot,
      waypoints: amb.waypoints,
      speed: amb.speed,
      segIdx: 0,
      segT: t0,
      dir: 1,
      pauseTimer: 0,
      x,
      y,
      z,
      yaw: Math.atan2(-(p1[2] - p0[2]), p1[0] - p0[0]),
      bobPhase: amb.phase * Math.PI * 2,
      residentId: null,
      accentHex: amb.tintHex,
    });
  }

  // GPU-Instanced figure models (or lightweight primitive fallback for tests without GLBs)
  const modelSets = new Map<FigureKind, ModelInstances>();
  let fallbackBodies: THREE.InstancedMesh | null = null;
  let fallbackHeads: THREE.InstancedMesh | null = null;
  const disposables: Array<{ dispose: () => void }> = [];

  if (kit) {
    (['standingMan', 'usherette', 'counterman'] as const).forEach((fk) => {
      const count = perKind[fk];
      if (count <= 0) return;
      const inst = instanceModel(kit.models[fk as HopperModelId], count, `hopper-npcs-${fk}`, { dynamic: true });
      modelSets.set(fk, inst);
      root.add(inst.group);
    });
  } else {
    const bodyGeo = new THREE.CylinderGeometry(0.22, 0.28, 1.38, 10);
    const headGeo = new THREE.SphereGeometry(0.18, 10, 8);
    const bodyMat = new THREE.MeshStandardNodeMaterial({ color: '#ffffff', roughness: 0.72 });
    const headMat = new THREE.MeshStandardNodeMaterial({ color: '#ecc8a0', roughness: 0.65 });
    fallbackBodies = new THREE.InstancedMesh(bodyGeo, bodyMat, actors.length);
    fallbackHeads = new THREE.InstancedMesh(headGeo, headMat, actors.length);
    fallbackBodies.frustumCulled = false;
    fallbackHeads.frustumCulled = false;
    const col = new THREE.Color();
    actors.forEach((a, i) => {
      fallbackBodies!.setColorAt(i, col.set(a.accentHex));
    });
    if (fallbackBodies.instanceColor) fallbackBodies.instanceColor.needsUpdate = true;
    root.add(fallbackBodies, fallbackHeads);
    disposables.push(bodyGeo, headGeo, bodyMat, headMat);
  }

  // Pulsing 3D neon ground ring beneath each of the 10 named Dwarf Fortress residents (1 InstancedMesh!)
  const namedActors = actors.filter((a) => a.residentId !== null);
  const ringGeo = new THREE.RingGeometry(0.55, 0.78, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicNodeMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const auraRings = new THREE.InstancedMesh(ringGeo, ringMat, namedActors.length);
  auraRings.name = 'hopper-npc-df-aura-rings';
  auraRings.frustumCulled = false;
  root.add(auraRings);
  disposables.push(ringGeo, ringMat);

  // Diegetic 3D Overhead Badges for the 10 named Dwarf Fortress residents
  const badges = new Map<string, OverheadBadge>();
  for (const a of namedActors) {
    const b = createOverheadBadge();
    b.sprite.position.set(a.x, a.y + 2.38, a.z);
    root.add(b.sprite);
    badges.set(a.residentId!, b);
  }

  const dummy = new THREE.Object3D();
  const ringCol = new THREE.Color();
  const tmpGold = new THREE.Color('#ffe26a');
  const tmpCoral = new THREE.Color('#ff5e8c');
  const tmpJade = new THREE.Color('#4effc6');
  const tmpCyan = new THREE.Color('#66e4ff');

  const update = (
    dt: number,
    elapsed: number,
    storyState: HopperStoryState,
    playerPos: THREE.Vector3 | null,
    activeDialogueResidentId: string | null,
  ) => {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    const residentMap = new Map(storyState.residents.map((r) => [r.id, r]));

    let namedIdx = 0;
    actors.forEach((a, idx) => {
      const resident = a.residentId ? residentMap.get(a.residentId) : undefined;
      const distToPlayer = playerPos ? Math.hypot(playerPos.x - a.x, (playerPos.y - a.y) * 1.8, playerPos.z - a.z) : 999;
      const isTalking = activeDialogueResidentId !== null && activeDialogueResidentId === a.residentId;
      const isNearbyNamed = a.residentId !== null && distToPlayer < 6.5;

      // Pause and smoothly turn to face the player when they walk up to talk!
      if (isTalking || (isNearbyNamed && distToPlayer < 4.8)) {
        if (playerPos) {
          const targetYaw = Math.atan2(-(playerPos.z - a.z), playerPos.x - a.x);
          let diff = targetYaw - a.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.yaw += diff * Math.min(1, safeDt * 6.5);
        }
      } else if (a.waypoints.length >= 2) {
        if (a.pauseTimer > 0) {
          a.pauseTimer -= safeDt;
        } else {
          const pA = a.waypoints[a.segIdx];
          const nextIdx = (a.segIdx + a.dir + a.waypoints.length) % a.waypoints.length;
          const pB = a.waypoints[nextIdx];
          const segLen = Math.max(0.1, Math.hypot(pB[0] - pA[0], pB[2] - pA[2]));
          a.segT += (a.speed * safeDt) / segLen;
          a.bobPhase += safeDt * a.speed * 5.2;

          if (a.segT >= 1) {
            a.segT = 0;
            a.segIdx = nextIdx;
            if (a.waypoints.length === 2) {
              a.dir = a.dir === 1 ? -1 : 1;
            }
            // Brief natural pause at corners for named residents
            a.pauseTimer = a.residentId ? 1.8 + ((idx * 7) % 4) * 0.6 : 0.25;
          }

          const curA = a.waypoints[a.segIdx];
          const curNext = a.waypoints[(a.segIdx + a.dir + a.waypoints.length) % a.waypoints.length];
          a.x = curA[0] + (curNext[0] - curA[0]) * a.segT;
          a.y = curA[1] + (curNext[1] - curA[1]) * a.segT;
          a.z = curA[2] + (curNext[2] - curA[2]) * a.segT;
          const targetYaw = Math.atan2(-(curNext[2] - curA[2]), curNext[0] - curA[0]);
          let diff = targetYaw - a.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.yaw += diff * Math.min(1, safeDt * 5.0);
        }
      }

      const walking = !isTalking && a.pauseTimer <= 0 && !(isNearbyNamed && distToPlayer < 4.8);
      const bobY = walking ? Math.abs(Math.sin(a.bobPhase)) * 0.055 : Math.sin(elapsed * 2.0 + idx) * 0.01;
      const swayZ = walking ? Math.sin(a.bobPhase) * 0.028 : 0;

      if (modelSets.size > 0) {
        const inst = modelSets.get(a.figure);
        if (inst) {
          dummy.position.set(a.x, a.y + bobY, a.z);
          dummy.rotation.set(0, a.yaw, swayZ);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          inst.setMatrixAt(a.slot, dummy.matrix);
        }
      } else if (fallbackBodies && fallbackHeads) {
        dummy.position.set(a.x, a.y + 0.72 + bobY, a.z);
        dummy.rotation.set(0, a.yaw, swayZ);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        fallbackBodies.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(a.x, a.y + 1.56 + bobY, a.z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        fallbackHeads.setMatrixAt(idx, dummy.matrix);
      }

      // Update named resident's 3D DF Aura Ring & Overhead Badge
      if (resident && a.residentId) {
        const inFeyMood = resident.mood === 'painterly-reverie' || resident.reverieAuraTimer > 0;
        const pulse = inFeyMood
          ? 1.25 + Math.sin(elapsed * 6.5) * 0.25
          : isTalking || isNearbyNamed
            ? 1.08 + Math.sin(elapsed * 3.8) * 0.1
            : 0.85 + Math.sin(elapsed * 2.0 + namedIdx) * 0.06;

        dummy.position.set(a.x, a.y + 0.04, a.z);
        dummy.rotation.set(0, elapsed * (inFeyMood ? 1.8 : 0.4), 0);
        dummy.scale.set(pulse, 1, pulse);
        dummy.updateMatrix();
        auraRings.setMatrixAt(namedIdx, dummy.matrix);

        if (inFeyMood) ringCol.copy(tmpGold);
        else if (resident.grudgeAgainst) ringCol.copy(tmpCoral);
        else if (isNearbyNamed || isTalking) ringCol.copy(tmpJade);
        else ringCol.copy(tmpCyan);
        auraRings.setColorAt(namedIdx, ringCol);
        namedIdx++;

        const badge = badges.get(a.residentId);
        if (badge) {
          badge.sprite.position.set(a.x, a.y + 2.42 + bobY, a.z);
          // Show overhead badges cleanly up to 34 m so you immediately spot residents right from spawn!
          badge.sprite.visible = distToPlayer < 36;
          if (badge.sprite.visible) {
            redrawBadge(badge, resident, isNearbyNamed, isTalking);
          }
        }
      }
    });

    if (modelSets.size > 0) {
      for (const m of modelSets.values()) m.commit();
    } else if (fallbackBodies && fallbackHeads) {
      fallbackBodies.instanceMatrix.needsUpdate = true;
      fallbackHeads.instanceMatrix.needsUpdate = true;
    }
    auraRings.instanceMatrix.needsUpdate = true;
    if (auraRings.instanceColor) auraRings.instanceColor.needsUpdate = true;
  };

  const findNearestTalkable = (px: number, py: number, pz: number, maxDist = 6.5): TalkableNpcInfo | null => {
    let best: TalkableNpcInfo | null = null;
    let bestD = maxDist;
    for (const a of namedActors) {
      if (!a.residentId) continue;
      const d = Math.hypot(px - a.x, (py - a.y) * 1.8, pz - a.z);
      if (d < bestD) {
        bestD = d;
        best = {
          residentId: a.residentId,
          name: a.residentId,
          role: '',
          distance: d,
          x: a.x,
          y: a.y,
          z: a.z,
        };
      }
    }
    return best;
  };

  return {
    root,
    namedCount: namedActors.length,
    totalCount: actors.length,
    update,
    findNearestTalkable,
    dispose() {
      for (const d of disposables) d.dispose();
      for (const b of badges.values()) {
        b.texture.dispose();
        b.material.dispose();
      }
      badges.clear();
      root.clear();
    },
  };
}
