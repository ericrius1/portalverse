import { ENTRANCE_POS as palaceEntrance } from '../../../../worlds/eric-palace-lagoon/layout';
import { PATH_FRAMES, PORTAL_THRESHOLD_FRAME } from '../../../../worlds/eric-palace-lagoon/path/curve';
import { pathCenter, pathWidth } from '../../../../worlds/jp-jungle-path/path';
import { pathX, pathY, PATH_HALF_WIDTH } from '../../../../worlds/jp-abyss/path';
import { ENTRANCE_Z } from '../../../../worlds/jp-night-train/layout';
import { GATE_Z as APARTMENT_GATE_Z } from '../../../../worlds/jp-apartment/navigation';
import { ROUTE_LENGTH } from '../portal/roomLayout';
import type { WalkExportSettings } from './walkSettings';

interface Point { x: number; y: number; z: number; s: number }
export interface WalkSegment { id: string; points: Point[]; length: number; start: number }

function emberPlazaX(z: number) {
  // Follow the paving between the fountain step (16.4 m) and the fire stands (18.6 m).
  // Two 14 m turns join the portal centerlines tangentially to the east side of the fountain.
  const radius = 17.2, turn = 14;
  const startZ = Math.sqrt(radius * (radius + 2 * turn));
  const touchZ = startZ * radius / (radius + turn);
  const absZ = Math.abs(z);
  if (absZ >= startZ) return 0;
  if (absZ > touchZ) return turn - Math.sqrt(turn ** 2 - (startZ - absZ) ** 2);
  return Math.sqrt(radius ** 2 - absZ ** 2);
}

function makeSegment(id: string, amount: number, start: number): WalkSegment {
  if (id === 'eric-palace-lagoon') {
    // The custom exit sits 26 m above the lagoon. End at the exact portal plane,
    // before the walkable tail of the spiral, and measure the route in 3D.
    const summit = PORTAL_THRESHOLD_FRAME.p;
    const deck = PATH_FRAMES.filter(frame => frame.p[1] < summit[1]);
    const positions = [palaceEntrance, ...deck.map(frame => frame.p), summit];
    let length = 0;
    const points = positions.map(([x, y, z], i) => {
      if (i) {
        const [px, py, pz] = positions[i - 1];
        length += Math.hypot(x - px, y - py, z - pz);
      }
      return { x, y, z, s: length };
    });
    return { id, points, length, start };
  }
  const gateZ = id === 'jp-night-train' ? ENTRANCE_Z : id === 'jp-apartment' ? APARTMENT_GATE_Z : id.startsWith('jp-warp-') ? 12 : ROUTE_LENGTH / 2;
  const samples = Math.ceil(2 * gateZ / .25);
  const points: Point[] = [];
  const abyss = id === 'jp-abyss';
  const center = abyss ? pathX : id === 'jp-jungle-path' ? pathCenter : () => 0;
  const height = abyss ? pathY : () => 0;
  let length = 0;
  for (let i = 0; i <= samples; i++) {
    const z = gateZ - 2 * gateZ * i / samples;
    const raw = center(z);
    let x = raw, y = height(z);
    const landing = gateZ - Math.abs(z);
    if (id === 'eric-ember-havens') x = emberPlazaX(z);
    else if (landing <= 5) { x = 0; y = 0; }
    else {
      const spread = 3 * amount;
      const blend = Math.min(1, landing - 5);
      const smoothed = (center(z - spread) + raw * 2 + center(z + spread)) / 4;
      const margin = abyss ? PATH_HALF_WIDTH - .7 : pathWidth(z) - .65;
      x = Math.max(raw - margin, Math.min(raw + margin, smoothed)) * blend;
      y = (height(z - spread) + 2 * y + height(z + spread)) * blend / 4;
    }
    const prev = points[i - 1];
    if (prev) length += Math.hypot(x - prev.x, y - prev.y, z - prev.z);
    points.push({ x, y, z, s: length });
  }
  return { id, points, length, start };
}

export function sampleSegment(segment: WalkSegment, s: number) {
  // Outside the segment, continue along its end tangent through the portal plane.
  const { points } = segment;
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >>> 1;
    if (points[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = points[lo], b = points[hi], t = (s - a.s) / (b.s - a.s);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}
export function buildWalkPlan(settings: WalkExportSettings) {
  let totalDistance = 0;
  const segments = settings.rooms.map(id => {
    const seg = makeSegment(id, settings.pathSmoothing, totalDistance);
    totalDistance += seg.length;
    return seg;
  });
  const startDistance = segments[0].length * .5;
  const totalFrames = Math.max(2, Math.round(totalDistance * settings.fps / settings.speed));
  const durationSec = totalFrames / settings.fps;
  const crossings = segments.map(seg => Math.ceil((seg.start + seg.length - startDistance) * totalFrames / totalDistance));
  // The opening and closing shots replay these same fixed steps in the first room.
  // Leave space behind the preload position even on the smallest, fastest circuit.
  const leadFrames = settings.matchLoopScene ? Math.min(Math.round(.9 * settings.fps),
    Math.floor(.75 * startDistance * totalFrames / totalDistance)) : 0;
  return { segments, startDistance, totalDistance, totalFrames, durationSec, effectiveSpeed: totalDistance / durationSec, crossings, leadFrames };
}
export type WalkPlan = ReturnType<typeof buildWalkPlan>;
export function sampleRoute(plan: WalkPlan, distance: number) {
  const wrapped = ((distance % plan.totalDistance) + plan.totalDistance) % plan.totalDistance;
  const segment = plan.segments.find(seg => wrapped < seg.start + seg.length) ?? plan.segments[0];
  const s = wrapped - segment.start;
  return { ...sampleSegment(segment, s), segment, s };
}
