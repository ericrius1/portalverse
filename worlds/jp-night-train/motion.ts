/**
 * Track curves and per-car suspension jiggle for The Lamplight Limited.
 *
 * The suspension feel adapts the 3-layer motion model from PodcatTrainBackground (smooth C² value-noise sway,
 * high-frequency rail rattle, and smooth-onset damped-rebound rail-joint bumps) into 3D rigid-body kinematics
 * for three coupled Pullman cars:
 *
 *   - Track curves (`trackCurvature`) bend the 3-car consist smoothly around left/right bends separated by
 *     straightaways; the rigid 3-car polyline is anchored to whichever car the player is currently standing in
 *     (pivoting smoothly around the gangway coupler as the player walks from car to car), so the player's own car
 *     stays aligned with the collider while adjacent cars visibly angle into the turn through the doorway.
 *   - Rail joints travel down the train at rail speed (`LAMP.speed`): the front car (SELENE) catches a bump ~1.46 s
 *     before the middle car (AURORA), which catches it ~1.46 s before the rear car (VESPER).
 */
import { CAR_LEN, CAR_PITCH, CARS, LAMP } from './layout';

/** Quintic C² smooth 1D value noise in [-1, 1] (continuous velocity and acceleration). */
export function smoothNoise(time: number, seed: number): number {
  const lattice = Math.floor(time);
  const f = time - lattice;
  const blend = f * f * f * (f * (f * 6 - 15) + 10);
  const value = (index: number) => {
    const hash = Math.sin(index * 127.1 + seed * 311.7) * 43758.5453;
    return (hash - Math.floor(hash)) * 2 - 1;
  };
  const a = value(lattice);
  return a + (value(lattice + 1) - a) * blend;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Track heading θ(s) in radians at rail distance `s` (analytic 3-harmonic valley pass, zero drift).
 * Sweeps naturally across ~±54° so the moon visibly pivots across the windows and crosses from one side of the
 * train to the other on long curves, while keeping peak inter-car curvature strictly below ~6° (gangway-safe).
 */
export function trackHeading(s: number): number {
  return -(
    0.74 * Math.sin(s / 230 + 1.55)
    + 0.26 * Math.sin(s / 126 + 0.5)
    + 0.08 * Math.sin(s / 80 + 1.2)
  );
}

/**
 * Exact track curvature κ(s) = dθ/ds in rad/m at rail distance `s` (positive = left turn, negative = right turn).
 * Peaks around ~±5.9° between adjacent cars (~12° across the 3-car consist).
 */
export function trackCurvature(s: number): number {
  return -(
    (0.74 / 230) * Math.cos(s / 230 + 1.55)
    + (0.26 / 126) * Math.cos(s / 126 + 0.5)
    + (0.08 / 80) * Math.cos(s / 80 + 1.2)
  );
}

/** Deterministic spatial rail-joint / switch bump at rail distance `s`, with Podcat's damped-rebound envelope. */
export function railBumpAt(s: number): number {
  const span = 64; // ~4 s between rail joints at 16 m/s
  const cell = Math.floor(s / span);
  let total = 0;
  // Check current and previous cell so a joint's 1.5 s ring-out never cuts off across cell boundaries.
  for (let c = cell - 1; c <= cell; c++) {
    const h0 = Math.sin(c * 91.7 + 13.1) * 43758.5453;
    const jitter = h0 - Math.floor(h0);
    const jointS = (c + 0.18 + jitter * 0.64) * span;
    const distPast = s - jointS;
    if (distPast <= 0) continue;
    const age = distPast / LAMP.speed;
    if (age >= 1.5) continue;
    const h1 = Math.sin(c * 213.3 + 47.9) * 43758.5453;
    const f1 = h1 - Math.floor(h1);
    const strength = (0.55 + f1 * 0.45) * (c % 2 === 0 ? 1 : -1);
    total += strength * Math.sin(age * 17) * Math.exp(-age * 4) * (1 - Math.exp(-age * 20));
  }
  return total;
}

/** Smoothly map player Z into a continuous anchor car parameter u in [-1, +1] (constant inside each car, blended across gangways). */
export function anchorFromPlayerZ(playerZ: number): number {
  const half = CAR_LEN / 2;
  const halfPitch = CAR_PITCH / 2;
  if (playerZ <= -half - (CAR_PITCH - CAR_LEN)) return -1;
  if (playerZ >= half + (CAR_PITCH - CAR_LEN)) return 1;
  if (playerZ < -half) {
    // Gangway between car -1 and car 0: z in [-12.4, -10.9]
    const g0 = -halfPitch - (CAR_PITCH - CAR_LEN) / 2;
    const g1 = -half;
    return -1 + smoothstep(g0, g1, playerZ);
  }
  if (playerZ > half) {
    // Gangway between car 0 and car +1: z in [+10.9, +12.4]
    const g0 = half;
    const g1 = halfPitch + (CAR_PITCH - CAR_LEN) / 2;
    return smoothstep(g0, g1, playerZ);
  }
  return 0;
}

export interface CarPose {
  /** Car index: -1 (SELENE, front), 0 (AURORA, middle), +1 (VESPER, rear). */
  car: -1 | 0 | 1;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Pure curve-frame position & yaw without suspension jiggle (used for exact coupler/gangway alignment). */
  baseX: number;
  baseZ: number;
  baseYaw: number;
}

export interface GangwayPose {
  /** Gangway index: -1 (between SELENE & AURORA) or +1 (between AURORA & VESPER). */
  id: -1 | 1;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface TrainMotionFrame {
  cars: [CarPose, CarPose, CarPose]; // ordered [-1, 0, +1] matching CARS
  gangways: [GangwayPose, GangwayPose]; // ordered [-1, +1]
  /** Active car world heading (rad), exact integral of curvature so sky & moon stay locked to the track. */
  heading: number;
  /** Active car curvature (rad/m), useful for banking or outside track curving. */
  curvature: number;
  /** Smooth anchor parameter u in [-1, +1]. */
  anchorU: number;
}

/** Rotate (x, z) by `angle` (CCW around +Y, matching Three.js rotation.y) about pivot (0, pivotZ). */
function rotateAboutZ(x: number, z: number, pivotZ: number, angle: number): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = x;
  const dz = z - pivotZ;
  return [dx * c + dz * s, pivotZ - dx * s + dz * c];
}

/**
 * Evaluate all 3 cars' coupled curve + Podcat-jiggle poses and both articulated gangways.
 *
 * @param travel   Cumulative distance run along the line (m)
 * @param elapsed  Room clock (s)
 * @param playerZ  Player's Z coordinate in room space (anchors that car straight for exact walking & camera collision)
 */
export function evaluateTrainMotion(travel: number, elapsed: number, playerZ: number): TrainMotionFrame {
  const H = CAR_PITCH * 0.5;
  const bendFront = trackCurvature(travel + H) * CAR_PITCH;
  const bendRear = trackCurvature(travel - H) * CAR_PITCH;

  // Step 1: exact coupled 3-car polyline in middle-car (car = 0) rest coordinates.
  // Front car (-1) rear coupler sits at (0, -H); rear car (+1) front coupler sits at (0, +H).
  const raw: Array<{ car: -1 | 0 | 1; x: number; z: number; yaw: number }> = [
    { car: -1, x: -H * Math.sin(bendFront), z: -H - H * Math.cos(bendFront), yaw: bendFront },
    { car: 0, x: 0, z: 0, yaw: 0 },
    { car: 1, x: H * Math.sin(-bendRear), z: H + H * Math.cos(-bendRear), yaw: -bendRear },
  ];

  // Step 2: rigid-body re-anchor around the active gangway coupler pivot so the player's car sits at (0, car*CAR_PITCH, yaw=0).
  const anchorU = anchorFromPlayerZ(playerZ);
  const pivotZ = anchorU < 0 ? -H : H;
  const pivotAngle = anchorU < 0 ? -bendFront * (-anchorU) : -(-bendRear) * anchorU;

  // Smooth startup ramp (matches Podcat's gentle 1.2 s entrance).
  const ramp = Math.min(1, elapsed / 1.2);
  const amp = ramp * ramp * (3 - 2 * ramp);

  const cars = raw.map((entry, idx): CarPose => {
    const [bx, bz] = rotateAboutZ(entry.x, entry.z, pivotZ, pivotAngle);
    const byaw = entry.yaw + pivotAngle;

    // Track position of this car's centre (front car -1 leads along +travel).
    const sCar = travel - entry.car * CAR_PITCH;
    const kCar = trackCurvature(sCar);

    // Distance from the player's car (0 for your car, 1..2 for adjacent cars):
    // Keep your own car's jiggle gentle for comfort & exact collider clearance, and let adjacent cars show fuller sway.
    const distFromAnchor = Math.min(1, Math.abs(entry.car - anchorU));
    const swayScale = 0.68 + 0.32 * distFromAnchor;

    const seed = idx * 31.7 + 7.3;
    const slowX = smoothNoise(elapsed * 0.45, seed) * 0.036;
    const slowY = smoothNoise(elapsed * 0.65, seed + 2.1) * 0.028;
    const rattleX = smoothNoise(elapsed * 7.0, seed + 1.1) * 0.0045;
    const rattleY = smoothNoise(elapsed * 9.0, seed + 3.7) * 0.0055;

    // Front and rear bogies hit the same rail joint ~0.96 s apart (front bogie leads by +7.7 m).
    const bumpFront = railBumpAt(sCar + 7.7);
    const bumpRear = railBumpAt(sCar - 7.7);
    const bumpY = (bumpFront + bumpRear) * 0.038;
    const bumpX = (bumpFront - bumpRear) * 0.018;

    const localSwayX = amp * swayScale * (slowX + rattleX + bumpX);
    const localSwayY = amp * swayScale * (slowY + rattleY + bumpY);

    // Project car-local lateral sway onto room (x, z) along the car's right axis (cos byaw, -sin byaw).
    const x = bx + Math.cos(byaw) * localSwayX;
    const z = bz - Math.sin(byaw) * localSwayX;
    const y = localSwayY;

    // Roll: banking into curves + lateral suspension roll; pitch: subtle bogie rock over joints.
    const bank = -kCar * 3.8; // ~±1.1° curve bank
    const roll = amp * (bank + (slowX + rattleX + bumpX) * 0.48 * swayScale);
    const pitch = amp * (bumpFront - bumpRear) * 0.0042 * swayScale;

    return {
      car: entry.car,
      x,
      y,
      z,
      yaw: byaw,
      pitch,
      roll,
      baseX: bx,
      baseZ: bz,
      baseYaw: byaw,
    };
  }) as [CarPose, CarPose, CarPose];

  // Step 3: position each flexible gangway at the exact midpoint of its two coupled car ends.
  const makeGangway = (id: -1 | 1, a: CarPose, b: CarPose): GangwayPose => {
    // Car `a` is ahead (-z), car `b` is behind (+z): join a's rear face (+H) to b's front face (-H).
    const ax = a.x + Math.sin(a.yaw) * H;
    const az = a.z + Math.cos(a.yaw) * H;
    const bx = b.x - Math.sin(b.yaw) * H;
    const bz = b.z - Math.cos(b.yaw) * H;
    return {
      id,
      x: (ax + bx) * 0.5,
      y: (a.y + b.y) * 0.5,
      z: (az + bz) * 0.5,
      yaw: (a.yaw + b.yaw) * 0.5,
      pitch: (a.pitch + b.pitch) * 0.5,
      roll: (a.roll + b.roll) * 0.5,
    };
  };

  const gangways: [GangwayPose, GangwayPose] = [
    makeGangway(-1, cars[0], cars[1]),
    makeGangway(1, cars[1], cars[2]),
  ];

  const activeS = travel - anchorU * CAR_PITCH;
  return {
    cars,
    gangways,
    heading: trackHeading(activeS),
    curvature: trackCurvature(activeS),
    anchorU,
  };
}

/** Curved track offset (dx, dz, yaw) at rail coordinate `zLocal` relative to the player's anchor car, for outside lamp posts. */
export function curvedTrackPoint(zLocal: number, curvature: number): { x: number; z: number; yaw: number } {
  // Exact circular-arc approximation for smooth visual continuity of trackside posts around bends.
  if (Math.abs(curvature) < 1e-6) return { x: 0, z: zLocal, yaw: 0 };
  const theta = -zLocal * curvature;
  const r = 1 / curvature;
  return {
    x: -r * (1 - Math.cos(theta)),
    z: -r * Math.sin(theta),
    yaw: theta,
  };
}

export { CARS };
