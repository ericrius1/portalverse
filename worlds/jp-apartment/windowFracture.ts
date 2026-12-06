import * as THREE from 'three/webgpu';
import { seededRandom } from '@portalverse/core/rooms/kit';

export type Vec2 = readonly [number, number];

export interface FractureSpec {
  width: number;
  height: number;
  impactU: number;
  impactV: number;
  seed: number;
}

export interface FrameTouches {
  left: boolean;
  right: boolean;
  top: boolean;
  bottom: boolean;
}

export interface FractureShard {
  id: number;
  /** Counter-clockwise 2D polygon in local pane coordinates [-width/2, width/2] x [-height/2, height/2]. */
  polygon: Vec2[];
  /** Parallel to polygon edges: true if edge i -> (i+1) is a broken fracture edge, false if flush with the window frame. */
  fracturedEdges: boolean[];
  /** Area in square meters. */
  area: number;
  /** Area-weighted centroid in local pane space. */
  centroid: Vec2;
  /** Bounding radius from centroid. */
  radius: number;
  /** Distance from clamped impact center. */
  distFromImpact: number;
  /** Unit vector pointing away from impact center. */
  radialDir: Vec2;
  /** Radial band index (0 = impact core, increasing outward). */
  ring: number;
  /** Fracture bond-graph hop distance from immediate punch-through core (0 = instant punch-out). */
  hop: number;
  /** Delay in seconds after impact before detaching into free motion (Infinity for frame remnants). */
  releaseDelay: number;
  /** True when the shard stays wedged into the window frame as a jagged remnant. */
  isRemnant: boolean;
  /** Which edges of the pane rectangle this shard touches. */
  frameEdges: FrameTouches;
  /** Adjacent shard indices sharing a fracture crack edge. */
  neighbors: number[];
}

export interface FracturePattern {
  width: number;
  height: number;
  impact: Vec2;
  shards: FractureShard[];
}

interface SpokeSample {
  pt: Vec2;
  dist: number;
}

interface Spoke {
  angle: number;
  dir: Vec2;
  end: Vec2;
  length: number;
  param: number;
  points: SpokeSample[];
}

interface RawShard {
  polygon: Vec2[];
  ring: number;
  isRemnant: boolean;
}

const EPS = 1e-5;
const EDGE_EPS = 2e-4;
const TWO_PI = Math.PI * 2;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function dist2D(a: Vec2, b: Vec2): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function lerp2D(a: Vec2, b: Vec2, t: number): Vec2 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function cross2D(a: Vec2, b: Vec2, c: Vec2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

export function signedPolygonArea(poly: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum * 0.5;
}

function polygonCentroid(poly: readonly Vec2[], area: number): Vec2 {
  if (Math.abs(area) < 1e-9) {
    let sx = 0, sy = 0;
    for (const p of poly) { sx += p[0]; sy += p[1]; }
    return [sx / poly.length, sy / poly.length];
  }
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const k = a[0] * b[1] - b[0] * a[1];
    cx += (a[0] + b[0]) * k;
    cy += (a[1] + b[1]) * k;
  }
  const inv = 1 / (6 * area);
  return [cx * inv, cy * inv];
}

function cleanPolygon(raw: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of raw) {
    const prev = out[out.length - 1];
    if (!prev || dist2D(prev, p) > 1e-5) out.push(p);
  }
  while (out.length > 2 && dist2D(out[0], out[out.length - 1]) <= 1e-5) out.pop();
  if (out.length >= 3 && signedPolygonArea(out) < 0) out.reverse();
  return out;
}

function isSimplePolygon(poly: readonly Vec2[]): boolean {
  const n = poly.length;
  if (n < 3) return false;
  if (signedPolygonArea(poly) <= 1e-6) return false;
  for (let i = 0; i < n; i++) {
    const a1 = poly[i], a2 = poly[(i + 1) % n];
    if (dist2D(a1, a2) < 1e-5) return false;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const b1 = poly[j], b2 = poly[(j + 1) % n];
      if (segmentsProperlyIntersect(a1, a2, b1, b2)) return false;
    }
  }
  return true;
}

function segmentsProperlyIntersect(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): boolean {
  const d1 = cross2D(a1, a2, b1), d2 = cross2D(a1, a2, b2);
  const d3 = cross2D(b1, b2, a1), d4 = cross2D(b1, b2, a2);
  if (((d1 > 1e-7 && d2 < -1e-7) || (d1 < -1e-7 && d2 > 1e-7)) &&
      ((d3 > 1e-7 && d4 < -1e-7) || (d3 < -1e-7 && d4 > 1e-7))) {
    return true;
  }
  return false;
}

/** Counter-clockwise perimeter parameter in [0, 4): bottom [0,1), right [1,2), top [2,3), left [3,4). */
function rectPerimeterParam(p: Vec2, halfW: number, halfH: number): number {
  const width = halfW * 2, height = halfH * 2;
  const nearB = Math.abs(p[1] + halfH) < 1e-4;
  const nearR = Math.abs(p[0] - halfW) < 1e-4;
  const nearT = Math.abs(p[1] - halfH) < 1e-4;
  const nearL = Math.abs(p[0] + halfW) < 1e-4;
  if (nearB && nearL) return 0;
  if (nearB && nearR) return 1;
  if (nearT && nearR) return 2;
  if (nearT && nearL) return 3;
  if (nearB) return clamp((p[0] + halfW) / width, 0, 1);
  if (nearR) return 1 + clamp((p[1] + halfH) / height, 0, 1);
  if (nearT) return 2 + clamp((halfW - p[0]) / width, 0, 1);
  return 3 + clamp((halfH - p[1]) / height, 0, 1);
}

function rayRectHit(origin: Vec2, dir: Vec2, halfW: number, halfH: number): { end: Vec2; length: number } {
  let tx = Infinity, ty = Infinity;
  if (Math.abs(dir[0]) > 1e-9) tx = ((dir[0] > 0 ? halfW : -halfW) - origin[0]) / dir[0];
  if (Math.abs(dir[1]) > 1e-9) ty = ((dir[1] > 0 ? halfH : -halfH) - origin[1]) / dir[1];
  const t = Math.min(tx, ty);
  const x = tx <= ty ? (dir[0] > 0 ? halfW : -halfW) : clamp(origin[0] + dir[0] * t, -halfW, halfW);
  const y = ty <= tx ? (dir[1] > 0 ? halfH : -halfH) : clamp(origin[1] + dir[1] * t, -halfH, halfH);
  return { end: [x, y], length: t };
}

function sampleSpoke(spoke: Spoke, targetDist: number): Vec2 {
  const pts = spoke.points;
  if (targetDist <= 0) return pts[0].pt;
  if (targetDist >= spoke.length) return pts[pts.length - 1].pt;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (targetDist <= b.dist + 1e-9) {
      const span = b.dist - a.dist;
      const t = span > 1e-9 ? clamp((targetDist - a.dist) / span, 0, 1) : 0;
      return lerp2D(a.pt, b.pt, t);
    }
  }
  return pts[pts.length - 1].pt;
}

/** Points along a spoke polyline from dStart to dEnd (supports forward or reverse traversal). */
function spokeSlice(spoke: Spoke, dStart: number, dEnd: number): Vec2[] {
  const forward = dEnd >= dStart;
  const lo = forward ? dStart : dEnd;
  const hi = forward ? dEnd : dStart;
  const pts: Vec2[] = [sampleSpoke(spoke, lo)];
  for (const s of spoke.points) {
    if (s.dist > lo + 1e-4 && s.dist < hi - 1e-4) pts.push(s.pt);
  }
  pts.push(sampleSpoke(spoke, hi));
  if (!forward) pts.reverse();
  return pts;
}

function cornersBetween(paramA: number, paramB: number, halfW: number, halfH: number): Vec2[] {
  const corners: Vec2[] = [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
  ];
  const span = (paramB - paramA + 4) % 4;
  const hits: { rel: number; pt: Vec2 }[] = [];
  for (let c = 0; c < 4; c++) {
    const rel = (c - paramA + 4) % 4;
    if (rel > 1e-5 && rel < span - 1e-5) hits.push({ rel, pt: corners[c] });
  }
  hits.sort((a, b) => a.rel - b.rel);
  return hits.map(h => h.pt);
}

/** Maximum radial depth allowed for a jagged frame remnant at boundary point `pt`. */
function maxRemnantDepthAt(pt: Vec2, width: number, height: number, distFromImpact: number): number {
  if (distFromImpact < 0.25) return 0;
  const halfW = width / 2, halfH = height / 2;
  const onBottom = pt[1] <= -halfH + EDGE_EPS;
  const onTop = pt[1] >= halfH - EDGE_EPS;
  const onSide = Math.abs(pt[0]) >= halfW - EDGE_EPS;

  // Keep sill low and mullions narrow so projectile and dog passage stay wide open.
  let base = onBottom
    ? Math.min(0.072, height * 0.072)
    : onTop
      ? Math.min(0.17, height * 0.14)
      : Math.min(0.105, width * 0.11);

  const cornerDist = onSide ? halfH - Math.abs(pt[1]) : halfW - Math.abs(pt[0]);
  if (cornerDist < 0.28) {
    const cornerFactor = 1 - cornerDist / 0.28;
    const cornerCap = onBottom
      ? Math.min(0.145, width * 0.16, height * 0.14)
      : Math.min(0.22, width * 0.22, height * 0.19);
    base += (cornerCap - base) * cornerFactor * cornerFactor;
  }

  return Math.min(base, distFromImpact * 0.3);
}

function edgeOnFrame(a: Vec2, b: Vec2, halfW: number, halfH: number): boolean {
  return (
    (Math.abs(a[0] + halfW) < EDGE_EPS && Math.abs(b[0] + halfW) < EDGE_EPS) ||
    (Math.abs(a[0] - halfW) < EDGE_EPS && Math.abs(b[0] - halfW) < EDGE_EPS) ||
    (Math.abs(a[1] + halfH) < EDGE_EPS && Math.abs(b[1] + halfH) < EDGE_EPS) ||
    (Math.abs(a[1] - halfH) < EDGE_EPS && Math.abs(b[1] - halfH) < EDGE_EPS)
  );
}

function detectFrameTouches(poly: readonly Vec2[], halfW: number, halfH: number): FrameTouches {
  let left = false, right = false, top = false, bottom = false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (Math.abs(a[0] + halfW) < EDGE_EPS && Math.abs(b[0] + halfW) < EDGE_EPS) left = true;
    if (Math.abs(a[0] - halfW) < EDGE_EPS && Math.abs(b[0] - halfW) < EDGE_EPS) right = true;
    if (Math.abs(a[1] - halfH) < EDGE_EPS && Math.abs(b[1] - halfH) < EDGE_EPS) top = true;
    if (Math.abs(a[1] + halfH) < EDGE_EPS && Math.abs(b[1] + halfH) < EDGE_EPS) bottom = true;
  }
  return { left, right, top, bottom };
}

function segmentsShareCrack(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): boolean {
  const dx = a2[0] - a1[0], dy = a2[1] - a1[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return false;
  const ux = dx / len, uy = dy / len;
  const distB1 = Math.abs((b1[0] - a1[0]) * uy - (b1[1] - a1[1]) * ux);
  const distB2 = Math.abs((b2[0] - a1[0]) * uy - (b2[1] - a1[1]) * ux);
  if (distB1 > 3e-3 || distB2 > 3e-3) return false;
  const t1 = (b1[0] - a1[0]) * ux + (b1[1] - a1[1]) * uy;
  const t2 = (b2[0] - a1[0]) * ux + (b2[1] - a1[1]) * uy;
  const lo = Math.max(0, Math.min(t1, t2));
  const hi = Math.min(len, Math.max(t1, t2));
  return hi - lo > 6e-3;
}

/** Hash a pane identifier and quantized impact point into a stable positive integer seed. */
export function fractureSeed(paneId: string, impactU: number, impactV: number): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < paneId.length; i++) {
    hash ^= paneId.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const qu = Math.round(impactU * 1000) | 0;
  const qv = Math.round(impactV * 1000) | 0;
  hash ^= (qu * 374761393) >>> 0;
  hash = Math.imul(hash, 668265263) >>> 0;
  hash ^= (qv * 1274126177) >>> 0;
  return (hash >>> 0) || 1;
}

/**
 * Generate a watertight radial + concentric fracture pattern centered on the real impact point,
 * with irregular crooked spokes, staggered broken rings, sharp diagonal daggers, jagged frame
 * remnants, and a fracture bond graph driving staged cascade release delays.
 */
export function generateWindowFracture(spec: FractureSpec): FracturePattern {
  const { width, height, seed } = spec;
  const halfW = width / 2, halfH = height / 2;
  const rng = seededRandom(seed);

  const marginU = Math.min(0.09, width * 0.16);
  const marginV = Math.min(0.09, height * 0.16);
  const impact: Vec2 = [
    clamp(spec.impactU, -halfW + marginU, halfW - marginU),
    clamp(spec.impactV, -halfH + marginV, halfH - marginV),
  ];

  // 1. Irregular radial spoke angles (non-uniform wedges for natural variety).
  const spokeCount = width < 0.85 ? 11 : 14;
  const steps: number[] = [];
  for (let i = 0; i < spokeCount; i++) steps.push(0.5 + rng() * 1.1);
  for (let pass = 0; pass < 3; pass++) {
    const sum = steps.reduce((a, b) => a + b, 0);
    for (let i = 0; i < spokeCount; i++) {
      steps[i] = clamp((steps[i] / sum) * TWO_PI, 0.22, 0.78);
    }
  }
  const totalAngle = steps.reduce((a, b) => a + b, 0);
  for (let i = 0; i < spokeCount; i++) steps[i] = (steps[i] / totalAngle) * TWO_PI;

  const baseAngle = rng() * TWO_PI;
  const spokes: Spoke[] = [];
  let accumAngle = baseAngle;
  for (let i = 0; i < spokeCount; i++) {
    const angle = accumAngle;
    accumAngle += steps[i];
    const dir: Vec2 = [Math.cos(angle), Math.sin(angle)];
    const { end, length } = rayRectHit(impact, dir, halfW, halfH);
    const param = rectPerimeterParam(end, halfW, halfH);

    // Subtle organic bends along each spoke, bounded strictly inside the neighbor angular corridor.
    const prevGap = steps[(i - 1 + spokeCount) % spokeCount];
    const nextGap = steps[i];
    const maxBend = Math.min(0.055, 0.16 * Math.min(prevGap, nextGap));
    const points: SpokeSample[] = [{ pt: impact, dist: 0 }];
    let r = 0.12 + rng() * 0.06;
    while (r < length - 0.12) {
      const bend = (rng() * 2 - 1) * maxBend;
      const px = impact[0] + Math.cos(angle + bend) * r;
      const py = impact[1] + Math.sin(angle + bend) * r;
      if (Math.abs(px) < halfW - 0.018 && Math.abs(py) < halfH - 0.018) {
        points.push({ pt: [px, py], dist: r });
      }
      r += 0.2 + rng() * 0.16;
    }
    points.push({ pt: end, dist: length });
    spokes.push({ angle, dir, end, length, param, points });
  }

  // 2. Decide which perimeter sectors retain jagged frame remnants.
  const sectorMeta = spokes.map((spokeL, i) => {
    const spokeR = spokes[(i + 1) % spokeCount];
    const corners = cornersBetween(spokeL.param, spokeR.param, halfW, halfH);
    const maxL = maxRemnantDepthAt(spokeL.end, width, height, spokeL.length);
    const maxR = maxRemnantDepthAt(spokeR.end, width, height, spokeR.length);
    const eligible = maxL > 0.032 && maxR > 0.032 && Math.min(spokeL.length, spokeR.length) > 0.26;
    // Keep corners often and leave generous bare frame gaps elsewhere for a broken jagged silhouette.
    const keepChance = corners.length > 0 ? 0.85 : 0.46;
    const keep = eligible && rng() < keepChance;
    return { spokeL, spokeR, corners, maxL, maxR, eligible, keep };
  });

  // Guarantee a convincing jagged silhouette: at least 4 sharp remnants and generous bare frame sections.
  const eligibleIndices = sectorMeta.map((m, idx) => (m.eligible ? idx : -1)).filter(idx => idx >= 0);
  const keptCount = () => sectorMeta.filter(m => m.keep).length;
  const minRemnants = Math.min(4, Math.max(0, eligibleIndices.length - 3));
  if (keptCount() < minRemnants) {
    const candidates = eligibleIndices
      .filter(idx => !sectorMeta[idx].keep)
      .sort((a, b) => {
        const scoreA = (sectorMeta[a].corners.length ? 10 : 0) + Math.min(sectorMeta[a].spokeL.length, sectorMeta[a].spokeR.length);
        const scoreB = (sectorMeta[b].corners.length ? 10 : 0) + Math.min(sectorMeta[b].spokeL.length, sectorMeta[b].spokeR.length);
        return scoreB - scoreA;
      });
    for (const idx of candidates) {
      if (keptCount() >= minRemnants) break;
      sectorMeta[idx].keep = true;
    }
  }
  const maxRemnants = Math.max(minRemnants, Math.floor(spokeCount * 0.58));
  if (keptCount() > maxRemnants) {
    const removable = eligibleIndices
      .filter(idx => sectorMeta[idx].keep && sectorMeta[idx].corners.length === 0)
      .sort((a, b) => Math.min(sectorMeta[a].spokeL.length, sectorMeta[a].spokeR.length) - Math.min(sectorMeta[b].spokeL.length, sectorMeta[b].spokeR.length));
    for (const idx of removable) {
      if (keptCount() <= maxRemnants) break;
      sectorMeta[idx].keep = false;
    }
  }

  // 3. Partition each sector into staggered concentric rings, diagonal daggers, and jagged frame remnants.
  const rawShards: RawShard[] = [];
  const sizeScale = Math.min(1, Math.min(width, height) / 1.05);
  const baseGuides = [0.135, 0.30, 0.56, 0.88, 1.24].map(g => g * (0.78 + 0.22 * sizeScale));

  for (let i = 0; i < spokeCount; i++) {
    const { spokeL, spokeR, corners, maxL, maxR, keep } = sectorMeta[i];
    const lenL = spokeL.length, lenR = spokeR.length;

    let outerL = lenL, outerR = lenR;
    let hasRemnant = false;
    if (keep) {
      // Strongly taper left vs right depth so frame remnants form sharp jagged spikes instead of flat bands.
      const leftDeep = rng() < 0.5;
      const shallow = 0.08 + rng() * 0.22;
      const deep = 0.68 + rng() * 0.32;
      const fracL = leftDeep ? deep : shallow;
      const fracR = leftDeep ? shallow : deep;
      const depthL = Math.max(0.014, maxL * fracL);
      const depthR = Math.max(0.014, maxR * fracR);
      if (lenL - depthL > 0.15 && lenR - depthR > 0.15) {
        outerL = lenL - depthL;
        outerR = lenR - depthR;
        hasRemnant = true;
      }
    }

    // Build staggered, slanted chords from impact outward to (outerL, outerR).
    const chords: Array<[number, number]> = [];
    let prevL = 0, prevR = 0;
    const minBand = 0.068 * (0.85 + 0.15 * sizeScale);
    const minOuterBand = 0.075 * (0.85 + 0.15 * sizeScale);

    for (let g = 0; g < baseGuides.length; g++) {
      // Stagger some outer rings across sectors to create authentic broken concentric T-junctions.
      if (g >= 2 && rng() < 0.22) continue;
      const stagger = 0.78 + rng() * 0.44;
      const tilt = (rng() * 2 - 1) * 0.18;
      const dL = baseGuides[g] * stagger * (1 + tilt);
      const dR = baseGuides[g] * stagger * (1 - tilt);
      if (dL > prevL + minBand && dR > prevR + minBand && dL < outerL - minOuterBand && dR < outerR - minOuterBand) {
        chords.push([dL, dR]);
        prevL = dL;
        prevR = dR;
      }
    }

    // If a wide radial span remains before the outer boundary, subdivide it once more so plates stay varied.
    if (Math.max(outerL - prevL, outerR - prevR) > 0.46) {
      const fL = 0.44 + rng() * 0.16;
      const fR = 0.44 + rng() * 0.16;
      const midL = prevL + (outerL - prevL) * fL;
      const midR = prevR + (outerR - prevR) * fR;
      if (midL > prevL + minBand && midR > prevR + minBand && midL < outerL - minOuterBand && midR < outerR - minOuterBand) {
        chords.push([midL, midR]);
      }
    }

    // Emit core + intermediate falling bands.
    let curL = 0, curR = 0;
    for (let c = 0; c < chords.length; c++) {
      const [nextL, nextR] = chords[c];
      const poly = buildBandPolygon(spokeL, spokeR, curL, nextL, curR, nextR);
      emitStripWithOptionalSplit(rawShards, poly, c, spokeL, spokeR, curL, nextL, curR, nextR, rng);
      curL = nextL;
      curR = nextR;
    }

    // Emit final falling band + optional jagged frame remnant with interlocking fang tooth.
    const outerRing = Math.min(3, chords.length);
    if (hasRemnant) {
      const emittedTooth = tryEmitJaggedRemnantPair(
        rawShards,
        spokeL,
        spokeR,
        corners,
        curL,
        outerL,
        curR,
        outerR,
        outerRing,
        impact,
        width,
        height,
        rng,
      );
      if (!emittedTooth) {
        const fallingPoly = buildBandPolygon(spokeL, spokeR, curL, outerL, curR, outerR);
        emitStripWithOptionalSplit(rawShards, fallingPoly, outerRing, spokeL, spokeR, curL, outerL, curR, outerR, rng);
        const remnantPoly = cleanPolygon([
          ...spokeSlice(spokeL, outerL, lenL),
          ...corners,
          ...spokeSlice(spokeR, lenR, outerR),
        ]);
        rawShards.push({ polygon: remnantPoly, ring: 3, isRemnant: true });
      }
    } else {
      const fullOuter = cleanPolygon([
        ...spokeSlice(spokeL, curL, lenL),
        ...corners,
        ...spokeSlice(spokeR, lenR, curR),
      ]);
      rawShards.push({ polygon: fullOuter, ring: outerRing, isRemnant: false });
    }
  }

  // 4. Compute per-shard geometric properties and frame edge flags.
  const shards: FractureShard[] = rawShards.map((raw, id) => {
    const poly = raw.polygon;
    const area = Math.abs(signedPolygonArea(poly));
    const centroid = polygonCentroid(poly, area);
    let radius = 0;
    for (const p of poly) radius = Math.max(radius, dist2D(centroid, p));
    const du = centroid[0] - impact[0], dv = centroid[1] - impact[1];
    const distFromImpact = Math.hypot(du, dv);
    const radialDir: Vec2 = distFromImpact > 1e-5 ? [du / distFromImpact, dv / distFromImpact] : [1, 0];
    const fracturedEdges = poly.map((a, idx) => !edgeOnFrame(a, poly[(idx + 1) % poly.length], halfW, halfH));
    const frameEdges = detectFrameTouches(poly, halfW, halfH);
    return {
      id,
      polygon: poly,
      fracturedEdges,
      area,
      centroid,
      radius,
      distFromImpact,
      radialDir,
      ring: raw.ring,
      hop: raw.isRemnant ? 99 : -1,
      releaseDelay: raw.isRemnant ? Infinity : 0,
      isRemnant: raw.isRemnant,
      frameEdges,
      neighbors: [],
    };
  });

  // 5. Build fracture bond graph between shards sharing a crack edge.
  const bounds = shards.map(s => {
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [u, v] of s.polygon) {
      if (u < minU) minU = u; if (u > maxU) maxU = u;
      if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    return [minU - 0.01, maxU + 0.01, minV - 0.01, maxV + 0.01] as const;
  });

  for (let i = 0; i < shards.length; i++) {
    const sa = shards[i], ba = bounds[i];
    for (let j = i + 1; j < shards.length; j++) {
      const sb = shards[j], bb = bounds[j];
      if (ba[1] < bb[0] || bb[1] < ba[0] || ba[3] < bb[2] || bb[3] < ba[2]) continue;
      let shared = false;
      for (let ea = 0; ea < sa.polygon.length && !shared; ea++) {
        if (!sa.fracturedEdges[ea]) continue;
        const a1 = sa.polygon[ea], a2 = sa.polygon[(ea + 1) % sa.polygon.length];
        for (let eb = 0; eb < sb.polygon.length; eb++) {
          if (!sb.fracturedEdges[eb]) continue;
          const b1 = sb.polygon[eb], b2 = sb.polygon[(eb + 1) % sb.polygon.length];
          if (segmentsShareCrack(a1, a2, b1, b2)) { shared = true; break; }
        }
      }
      if (shared) {
        sa.neighbors.push(j);
        sb.neighbors.push(i);
      }
    }
  }

  // 6. BFS from punch-through impact core to assign bond-cascade hops & staged release delays.
  const punchRadius = 0.24 * (0.85 + 0.15 * sizeScale);
  const queue: number[] = [];
  for (const s of shards) {
    if (s.isRemnant) continue;
    if (s.ring === 0 || s.distFromImpact <= punchRadius) {
      s.hop = 0;
      queue.push(s.id);
    }
  }
  // Always ensure at least the closest non-remnant shards start at hop 0.
  if (queue.length === 0) {
    const closest = shards.filter(s => !s.isRemnant).sort((a, b) => a.distFromImpact - b.distFromImpact)[0];
    if (closest) { closest.hop = 0; queue.push(closest.id); }
  }
  for (let head = 0; head < queue.length; head++) {
    const cur = shards[queue[head]];
    for (const nextId of cur.neighbors) {
      const next = shards[nextId];
      if (next.isRemnant || next.hop !== -1) continue;
      next.hop = cur.hop + 1;
      queue.push(nextId);
    }
  }
  for (const s of shards) {
    if (s.isRemnant) continue;
    if (s.hop === -1) s.hop = Math.max(1, Math.round(s.distFromImpact / 0.26));
    if (s.hop === 0) {
      // Immediate local hole punch-out as the projectile clears the impact zone.
      s.releaseDelay = s.distFromImpact * 0.045;
    } else {
      // Delayed bond-failure cascade: surrounding pieces flash cracked, hesitate, then peel away under gravity.
      let delay = 0.045 + (s.hop - 1) * 0.058 + s.distFromImpact * 0.115 + rng() * 0.055;
      // Unsupported glass directly above the punched hole gives way slightly earlier under gravity.
      if (s.centroid[1] > impact[1] + 0.12 && Math.abs(s.centroid[0] - impact[0]) < 0.36) {
        delay *= 0.86;
      }
      s.releaseDelay = Math.min(0.36, delay);
    }
  }

  return { width, height, impact, shards };
}

function buildBandPolygon(
  spokeL: Spoke,
  spokeR: Spoke,
  dL0: number,
  dL1: number,
  dR0: number,
  dR1: number,
): Vec2[] {
  const leftEdge = spokeSlice(spokeL, dL0, dL1);
  const rightEdge = spokeSlice(spokeR, dR1, dR0);
  return cleanPolygon([...leftEdge, ...rightEdge]);
}

function emitStripWithOptionalSplit(
  out: RawShard[],
  poly: Vec2[],
  ring: number,
  spokeL: Spoke,
  spokeR: Spoke,
  dL0: number,
  dL1: number,
  dR0: number,
  dR1: number,
  rng: () => number,
): void {
  // Don't split core triangles (ring 0) or narrow strips.
  if (ring === 0 || dL0 <= EPS || dR0 <= EPS) {
    out.push({ polygon: poly, ring, isRemnant: false });
    return;
  }
  const a0 = sampleSpoke(spokeL, dL0), a1 = sampleSpoke(spokeL, dL1);
  const b0 = sampleSpoke(spokeR, dR0), b1 = sampleSpoke(spokeR, dR1);
  const widthSpan = Math.min(dist2D(a0, b0), dist2D(a1, b1));
  const radialSpan = Math.min(dL1 - dL0, dR1 - dR0);

  if (widthSpan > 0.12 && radialSpan > 0.13 && rng() < 0.42) {
    // Split diagonally into two sharp pointed daggers while following shared spoke polylines.
    const leftEdge = spokeSlice(spokeL, dL0, dL1);
    const rightEdge = spokeSlice(spokeR, dR1, dR0);
    const flip = rng() < 0.5;
    const p1 = cleanPolygon(flip ? [...leftEdge, b0] : [...leftEdge, b1]);
    const p2 = cleanPolygon(flip ? [a1, ...rightEdge] : [a0, ...rightEdge]);
    const origArea = signedPolygonArea(poly);
    const a1Area = signedPolygonArea(p1), a2Area = signedPolygonArea(p2);
    if (
      isSimplePolygon(p1) &&
      isSimplePolygon(p2) &&
      a1Area > 0.002 &&
      a2Area > 0.002 &&
      Math.abs(a1Area + a2Area - origArea) < 1e-4
    ) {
      out.push({ polygon: p1, ring, isRemnant: false });
      out.push({ polygon: p2, ring, isRemnant: false });
      return;
    }
  }
  out.push({ polygon: poly, ring, isRemnant: false });
}

function tryEmitJaggedRemnantPair(
  out: RawShard[],
  spokeL: Spoke,
  spokeR: Spoke,
  corners: readonly Vec2[],
  prevL: number,
  outerL: number,
  prevR: number,
  outerR: number,
  outerRing: number,
  impact: Vec2,
  width: number,
  height: number,
  rng: () => number,
): boolean {
  if (rng() > 0.65) return false;
  if (prevL <= EPS || prevR <= EPS) return false;
  const clearL = outerL - prevL, clearR = outerR - prevR;
  if (Math.min(clearL, clearR) < 0.12) return false;

  const uOut = sampleSpoke(spokeL, outerL), vOut = sampleSpoke(spokeR, outerR);
  const chordLen = dist2D(uOut, vOut);
  if (chordLen < 0.14) return false;

  const mid = lerp2D(uOut, vOut, 0.34 + rng() * 0.32);
  const toImpact: Vec2 = [impact[0] - mid[0], impact[1] - mid[1]];
  const toLen = Math.hypot(toImpact[0], toImpact[1]);
  if (toLen < 0.18) return false;

  // Keep the jagged tooth fang safely bounded inside the frame's clearance envelope.
  const halfW = width / 2, halfH = height / 2;
  const toothReach = Math.min(0.078, Math.min(clearL, clearR) * 0.42, toLen * 0.25);
  const tooth: Vec2 = [
    mid[0] + (toImpact[0] / toLen) * toothReach,
    mid[1] + (toImpact[1] / toLen) * toothReach,
  ];

  // Respect strict bottom-sill clearance for the dog's jump and center-width clearance.
  const maxBottomIntrusion = Math.min(0.088, height * 0.088);
  const maxSideIntrusion = Math.min(0.15, width * 0.16);
  const nearBottom = uOut[1] < -halfH + 0.12 && vOut[1] < -halfH + 0.12;
  if (nearBottom && tooth[1] > -halfH + maxBottomIntrusion) return false;
  const nearLeft = uOut[0] < -halfW + 0.14 && vOut[0] < -halfW + 0.14;
  const nearRight = uOut[0] > halfW - 0.14 && vOut[0] > halfW - 0.14;
  if (nearLeft && tooth[0] > -halfW + maxSideIntrusion) return false;
  if (nearRight && tooth[0] < halfW - maxSideIntrusion) return false;

  const remnantPoly = cleanPolygon([
    ...spokeSlice(spokeL, outerL, spokeL.length),
    ...corners,
    ...spokeSlice(spokeR, spokeR.length, outerR),
    tooth,
  ]);

  const uIn = sampleSpoke(spokeL, prevL);
  const vIn = sampleSpoke(spokeR, prevR);

  // Split the falling region cleanly along (uIn -> tooth) or (vIn -> tooth) into 2 crisp polygons.
  const splitLeft = rng() < 0.5;
  const fallA = splitLeft
    ? cleanPolygon([...spokeSlice(spokeL, prevL, outerL), tooth])
    : cleanPolygon([...spokeSlice(spokeL, prevL, outerL), tooth, vIn]);
  const fallB = splitLeft
    ? cleanPolygon([uIn, tooth, ...spokeSlice(spokeR, outerR, prevR)])
    : cleanPolygon([tooth, ...spokeSlice(spokeR, outerR, prevR)]);

  // Check exact area conservation against the undivided strip + remnant wedge.
  const wholeStrip = cleanPolygon([
    ...spokeSlice(spokeL, prevL, spokeL.length),
    ...corners,
    ...spokeSlice(spokeR, spokeR.length, prevR),
  ]);
  const wholeArea = signedPolygonArea(wholeStrip);
  const remArea = signedPolygonArea(remnantPoly);
  const aArea = signedPolygonArea(fallA);
  const bArea = signedPolygonArea(fallB);

  if (
    isSimplePolygon(remnantPoly) &&
    isSimplePolygon(fallA) &&
    isSimplePolygon(fallB) &&
    remArea > 0.0015 &&
    aArea > 0.002 &&
    bArea > 0.002 &&
    Math.abs(remArea + aArea + bArea - wholeArea) < 1e-4
  ) {
    out.push({ polygon: fallA, ring: outerRing, isRemnant: false });
    out.push({ polygon: fallB, ring: outerRing, isRemnant: false });
    out.push({ polygon: remnantPoly, ring: 3, isRemnant: true });
    return true;
  }

  return false;
}

export const GLASS_HALF_THICKNESS = 0.0038;

interface PrismBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
}

function pushVertex(
  buf: PrismBuffers,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  u: number,
  v: number,
): void {
  buf.positions.push(x, y, z);
  buf.normals.push(nx, ny, nz);
  buf.uvs.push(u, v);
}

function appendShardPrism(
  buf: PrismBuffers,
  shard: FractureShard,
  offsetU: number,
  offsetV: number,
  halfThickness = GLASS_HALF_THICKNESS,
): void {
  const poly = shard.polygon;
  const n = poly.length;
  if (n < 3) return;

  // Local 2D coordinates relative to (offsetU, offsetV): (u -> world Z, v -> world Y).
  const pts: Vec2[] = poly.map(([u, v]) => [u - offsetU, v - offsetV]);
  const center: Vec2 = [shard.centroid[0] - offsetU, shard.centroid[1] - offsetV];

  // Check if strictly star-shaped from centroid so we can fan cleanly with exact metric bevel distances.
  let starShaped = true;
  for (let i = 0; i < n; i++) {
    if (cross2D(pts[i], pts[(i + 1) % n], center) <= 1e-6) {
      starShaped = false;
      break;
    }
  }

  const emitCapTri = (a: Vec2, b: Vec2, c: Vec2, uvA: Vec2, uvB: Vec2, uvC: Vec2) => {
    // +X cap (normal +1, 0, 0): reverse 2D CCW winding because (+Z) x (+Y) = -X.
    pushVertex(buf, halfThickness, a[1], a[0], 1, 0, 0, uvA[0], uvA[1]);
    pushVertex(buf, halfThickness, c[1], c[0], 1, 0, 0, uvC[0], uvC[1]);
    pushVertex(buf, halfThickness, b[1], b[0], 1, 0, 0, uvB[0], uvB[1]);
    // -X cap (normal -1, 0, 0): preserve 2D CCW winding.
    pushVertex(buf, -halfThickness, a[1], a[0], -1, 0, 0, uvA[0], uvA[1]);
    pushVertex(buf, -halfThickness, b[1], b[0], -1, 0, 0, uvB[0], uvB[1]);
    pushVertex(buf, -halfThickness, c[1], c[0], -1, 0, 0, uvC[0], uvC[1]);
  };

  if (starShaped) {
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const fractured = shard.fracturedEdges[i];
      const len = dist2D(a, b);
      const h = len > 1e-6 ? cross2D(a, b, center) / len : 1;
      const uvCenter: Vec2 = fractured ? [0, h] : [0, 1];
      const uvEdge: Vec2 = fractured ? [0, 0] : [0, 1];
      emitCapTri(center, a, b, uvCenter, uvEdge, uvEdge);
    }
  } else {
    const contour = pts.map(([u, v]) => new THREE.Vector2(u, v));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const isFracturedBoundary = (i0: number, i1: number): boolean => {
      if ((i0 + 1) % n === i1) return shard.fracturedEdges[i0];
      if ((i1 + 1) % n === i0) return shard.fracturedEdges[i1];
      return false;
    };
    for (const [i0, i1, i2] of faces) {
      const idx = [i0, i1, i2];
      const p0 = pts[i0], p1 = pts[i1], p2 = pts[i2];
      const mid: Vec2 = [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3];
      for (let e = 0; e < 3; e++) {
        const ia = idx[e], ib = idx[(e + 1) % 3];
        const a = pts[ia], b = pts[ib];
        const fractured = isFracturedBoundary(ia, ib);
        const len = dist2D(a, b);
        const h = len > 1e-6 ? Math.abs(cross2D(a, b, mid)) / len : 1;
        const uvMid: Vec2 = fractured ? [0, h] : [0, 1];
        const uvEdge: Vec2 = fractured ? [0, 0] : [0, 1];
        emitCapTri(mid, a, b, uvMid, uvEdge, uvEdge);
      }
    }
  }

  // Extruded perimeter walls with crisp outward edge normals and fractured-edge tagging in uv.x.
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const du = b[0] - a[0], dv = b[1] - a[1];
    const len = Math.hypot(du, dv);
    if (len < 1e-6) continue;
    // Outward 2D normal of CCW edge (du, dv) is (dv, -du) -> 3D (x=0, y=-du/L, z=dv/L).
    const ny = -du / len, nz = dv / len;
    const fractured = shard.fracturedEdges[i];
    const wallU = fractured ? 1 : 0.12;
    const wallV = fractured ? 0 : 1;
    // Outward CCW quads: (A_neg, A_pos, B_pos) and (A_neg, B_pos, B_neg).
    pushVertex(buf, -halfThickness, a[1], a[0], 0, ny, nz, wallU, wallV);
    pushVertex(buf, halfThickness, a[1], a[0], 0, ny, nz, wallU, wallV);
    pushVertex(buf, halfThickness, b[1], b[0], 0, ny, nz, wallU, wallV);

    pushVertex(buf, -halfThickness, a[1], a[0], 0, ny, nz, wallU, wallV);
    pushVertex(buf, halfThickness, b[1], b[0], 0, ny, nz, wallU, wallV);
    pushVertex(buf, -halfThickness, b[1], b[0], 0, ny, nz, wallU, wallV);
  }
}

function finalizePrismBuffers(buf: PrismBuffers): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geo.computeBoundingSphere();
  return geo;
}

/** Build a closed 3D glass prism geometry centered on the shard's own centroid. */
export function buildShardPrismGeometry(
  shard: FractureShard,
  halfThickness = GLASS_HALF_THICKNESS,
): THREE.BufferGeometry {
  const buf: PrismBuffers = { positions: [], normals: [], uvs: [] };
  appendShardPrism(buf, shard, shard.centroid[0], shard.centroid[1], halfThickness);
  return finalizePrismBuffers(buf);
}

/** Merge a collection of static shards (e.g. jagged frame remnants) into a single pane-centered geometry. */
export function buildMergedShardsGeometry(
  shards: readonly FractureShard[],
  halfThickness = GLASS_HALF_THICKNESS,
): THREE.BufferGeometry {
  const buf: PrismBuffers = { positions: [], normals: [], uvs: [] };
  for (const shard of shards) appendShardPrism(buf, shard, 0, 0, halfThickness);
  return finalizePrismBuffers(buf);
}

/** Bake positioned/rotated dynamic shard meshes into one static world-space BufferGeometry. */
export function bakeShardMeshesGeometry(meshes: readonly THREE.Mesh[]): THREE.BufferGeometry {
  const buf: PrismBuffers = { positions: [], normals: [], uvs: [] };
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();
  for (const mesh of meshes) {
    mesh.updateMatrix();
    normalMat.getNormalMatrix(mesh.matrix);
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    if (!pos || !norm || !uv) continue;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrix);
      n.fromBufferAttribute(norm, i).applyMatrix3(normalMat).normalize();
      buf.positions.push(v.x, v.y, v.z);
      buf.normals.push(n.x, n.y, n.z);
      buf.uvs.push(uv.getX(i), uv.getY(i));
    }
  }
  return finalizePrismBuffers(buf);
}

/** Sharp irregular 3D glass splinter geometry shared across instanced micro-chip bursts. */
export function buildGlassChipGeometry(): THREE.BufferGeometry {
  const chipShard: FractureShard = {
    id: 0,
    polygon: [
      [-0.015, -0.006],
      [0.018, -0.003],
      [0.004, 0.012],
      [-0.011, 0.007],
    ],
    fracturedEdges: [true, true, true, true],
    area: 0.00035,
    centroid: [0, 0],
    radius: 0.02,
    distFromImpact: 0,
    radialDir: [1, 0],
    ring: 0,
    hop: 0,
    releaseDelay: 0,
    isRemnant: false,
    frameEdges: { left: false, right: false, top: false, bottom: false },
    neighbors: [],
  };
  return buildShardPrismGeometry(chipShard, 0.0024);
}
