import * as THREE from 'three/webgpu';
import {
  Fn,
  attribute,
  cameraPosition,
  clamp,
  cos,
  dot,
  float,
  fract,
  mix,
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  saturate,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec3,
  vec4,
} from 'three/tsl';

/** Total duration of one full 4-phase Edward Hopper painterly light cycle (seconds). */
export const HOPPER_CYCLE_DURATION = 240;

export type HopperLightPhaseId =
  | 'nighthawks-midnight'
  | 'early-sunday-golden'
  | 'late-afternoon-shadow'
  | 'blue-hour-dusk';

export interface HopperLightPhaseSpec {
  id: HopperLightPhaseId;
  label: string;
  subtitle: string;
  skyZenith: string;
  skyHorizon: string;
  skyEastGlow: string;
  fogColor: string;
  fogDensity: number;
  sunDir: readonly [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  starFactor: number;
  lampFactor: number;
  shaftFactor: number;
}

export const HOPPER_LIGHT_PHASES: ReadonlyArray<HopperLightPhaseSpec> = [
  {
    id: 'nighthawks-midnight',
    label: '1980s Neon Midnight · Kowloon & Village',
    subtitle: 'Emerald Diner Glass, Magenta Neon & Warm Rain',
    skyZenith: '#142544',
    skyHorizon: '#344c6e',
    skyEastGlow: '#ff8a7a',
    fogColor: '#1d2d44',
    fogDensity: 0.0023,
    sunDir: [0.42, 0.48, -0.76],
    sunColor: '#a6d6f5',
    sunIntensity: 1.28,
    hemiSky: '#6896be',
    hemiGround: '#5c3632',
    hemiIntensity: 1.42,
    starFactor: 0.85,
    lampFactor: 1.0,
    shaftFactor: 0.65,
  },
  {
    id: 'early-sunday-golden',
    label: 'Early Sunday Golden Hour',
    subtitle: 'Sun-Baked Terracotta & Glowing Neon Signage',
    skyZenith: '#467ba0',
    skyHorizon: '#f0b274',
    skyEastGlow: '#ffda98',
    fogColor: '#9c7b62',
    fogDensity: 0.002,
    sunDir: [0.88, 0.26, 0.41],
    sunColor: '#ffca7e',
    sunIntensity: 2.75,
    hemiSky: '#dcd6c2',
    hemiGround: '#633c2a',
    hemiIntensity: 1.48,
    starFactor: 0.05,
    lampFactor: 0.55,
    shaftFactor: 1.0,
  },
  {
    id: 'late-afternoon-shadow',
    label: 'Late Afternoon Cinema Light',
    subtitle: 'Cadmium Raking Light & Crisp Chiaroscuro',
    skyZenith: '#356d96',
    skyHorizon: '#e6a870',
    skyEastGlow: '#ffd49c',
    fogColor: '#7c756c',
    fogDensity: 0.0019,
    sunDir: [-0.82, 0.36, 0.46],
    sunColor: '#ffd998',
    sunIntensity: 2.55,
    hemiSky: '#b2cde0',
    hemiGround: '#563e30',
    hemiIntensity: 1.38,
    starFactor: 0.0,
    lampFactor: 0.62,
    shaftFactor: 0.95,
  },
  {
    id: 'blue-hour-dusk',
    label: 'Wan Chai Blue Hour Dusk',
    subtitle: 'Violet-Cobalt Twilight & Glowing Hong Kong Marquees',
    skyZenith: '#1e3460',
    skyHorizon: '#6e5c7d',
    skyEastGlow: '#ff9068',
    fogColor: '#2c3552',
    fogDensity: 0.0024,
    sunDir: [-0.65, 0.2, -0.74],
    sunColor: '#ffa26e',
    sunIntensity: 1.65,
    hemiSky: '#6a82b0',
    hemiGround: '#4a302d',
    hemiIntensity: 1.32,
    starFactor: 0.45,
    lampFactor: 0.95,
    shaftFactor: 0.72,
  },
];

export interface SampledHopperLight {
  phaseIndex: number;
  phase: HopperLightPhaseSpec;
  blendT: number;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  skyEastGlow: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  starFactor: number;
  lampFactor: number;
  shaftFactor: number;
}

const _cA = new THREE.Color();
const _cB = new THREE.Color();

function lerpHex(hexA: string, hexB: string, t: number, out: THREE.Color): THREE.Color {
  _cA.set(hexA);
  _cB.set(hexB);
  return out.copy(_cA).lerp(_cB, t);
}

/**
 * Evaluates the continuous 4-phase Edward Hopper painterly light cycle at `cycleSeconds`.
 * Smoothly blends colors, directional sun angle, star visibility, streetlamp intensity, and diagonal shafts.
 */
export function sampleHopperLightCycle(cycleSeconds: number): SampledHopperLight {
  const n = HOPPER_LIGHT_PHASES.length;
  const wrapped = ((cycleSeconds % HOPPER_CYCLE_DURATION) + HOPPER_CYCLE_DURATION) % HOPPER_CYCLE_DURATION;
  const scaled = (wrapped / HOPPER_CYCLE_DURATION) * n;
  const i0 = Math.floor(scaled) % n;
  const i1 = (i0 + 1) % n;
  const rawT = scaled - Math.floor(scaled);
  // Hold each Hopper mood cleanly for ~65% of its quadrant, then transition with smoothstep over the remaining 35%
  const transT = Math.max(0, Math.min(1, (rawT - 0.65) / 0.35));
  const t = transT * transT * (3 - 2 * transT);

  const a = HOPPER_LIGHT_PHASES[i0];
  const b = HOPPER_LIGHT_PHASES[i1];

  const sunDir = new THREE.Vector3(
    a.sunDir[0] + (b.sunDir[0] - a.sunDir[0]) * t,
    a.sunDir[1] + (b.sunDir[1] - a.sunDir[1]) * t,
    a.sunDir[2] + (b.sunDir[2] - a.sunDir[2]) * t,
  ).normalize();

  return {
    phaseIndex: transT > 0.5 ? i1 : i0,
    phase: transT > 0.5 ? b : a,
    blendT: t,
    skyZenith: lerpHex(a.skyZenith, b.skyZenith, t, new THREE.Color()),
    skyHorizon: lerpHex(a.skyHorizon, b.skyHorizon, t, new THREE.Color()),
    skyEastGlow: lerpHex(a.skyEastGlow, b.skyEastGlow, t, new THREE.Color()),
    fogColor: lerpHex(a.fogColor, b.fogColor, t, new THREE.Color()),
    fogDensity: a.fogDensity + (b.fogDensity - a.fogDensity) * t,
    sunDir,
    sunColor: lerpHex(a.sunColor, b.sunColor, t, new THREE.Color()),
    sunIntensity: a.sunIntensity + (b.sunIntensity - a.sunIntensity) * t,
    hemiSky: lerpHex(a.hemiSky, b.hemiSky, t, new THREE.Color()),
    hemiGround: lerpHex(a.hemiGround, b.hemiGround, t, new THREE.Color()),
    hemiIntensity: a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * t,
    starFactor: a.starFactor + (b.starFactor - a.starFactor) * t,
    lampFactor: a.lampFactor + (b.lampFactor - a.lampFactor) * t,
    shaftFactor: a.shaftFactor + (b.shaftFactor - a.shaftFactor) * t,
  };
}

export function createHopperShaderUniforms() {
  const initial = sampleHopperLightCycle(0);
  return {
    uSkyZenith: uniform(initial.skyZenith.clone()),
    uSkyHorizon: uniform(initial.skyHorizon.clone()),
    uSkyEastGlow: uniform(initial.skyEastGlow.clone()),
    uStarFactor: uniform(initial.starFactor),
    uLampFactor: uniform(initial.lampFactor),
    uShaftFactor: uniform(initial.shaftFactor),
    uSunDir: uniform(initial.sunDir.clone()),
  };
}

export type HopperShaderUniforms = ReturnType<typeof createHopperShaderUniforms>;

export function syncHopperShaderUniforms(u: HopperShaderUniforms, sampled: SampledHopperLight): void {
  u.uSkyZenith.value.copy(sampled.skyZenith);
  u.uSkyHorizon.value.copy(sampled.skyHorizon);
  u.uSkyEastGlow.value.copy(sampled.skyEastGlow);
  u.uStarFactor.value = sampled.starFactor;
  u.uLampFactor.value = sampled.lampFactor;
  u.uShaftFactor.value = sampled.shaftFactor;
  u.uSunDir.value.copy(sampled.sunDir);
}

/**
 * Painterly 4-phase Edward Hopper Sky Dome (TSL WebGPU).
 * Features layered horizon glow, eastern Cape Cod coastal warmth, soft painterly cloud bands, and crisp evening stars.
 */
export function createHopperSkyMaterial(u: HopperShaderUniforms): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  material.colorNode = Fn(() => {
    const dir = normalize(positionLocal);
    const elev = saturate(dir.y.mul(1.25).add(0.08));
    const horizonCurve = pow(float(1.0).sub(elev), 2.35);

    // Base sky gradient from zenith to horizon
    const sky = mix(u.uSkyZenith, u.uSkyHorizon, horizonCurve).toVar();

    // Warm coastal glow toward +X (East Atlantic horizon from Rooms by the Sea)
    const eastWeight = smoothstep(-0.15, 0.92, dir.x).mul(pow(float(1.0).sub(elev), 1.65));
    sky.assign(mix(sky, u.uSkyEastGlow, eastWeight.mul(0.72)));

    // Subtle painterly cloud strata drifting slowly across mid-sky
    const cloudCoordX = dir.x.mul(3.4).add(time.mul(0.012));
    const cloudCoordZ = dir.z.mul(2.8).sub(time.mul(0.008));
    const wave1 = sin(cloudCoordX.add(sin(cloudCoordZ.mul(1.7)))).mul(0.5).add(0.5);
    const wave2 = cos(cloudCoordZ.mul(2.3).sub(dir.x.mul(4.1))).mul(0.5).add(0.5);
    const cloudMask = smoothstep(0.52, 0.88, wave1.mul(wave2))
      .mul(smoothstep(0.04, 0.24, dir.y))
      .mul(smoothstep(0.72, 0.28, dir.y));
    sky.addAssign(u.uSkyEastGlow.mul(cloudMask.mul(0.18)));

    // Sun / moon soft painterly halo
    const sunDot = saturate(dot(dir, normalize(u.uSunDir)));
    const sunHalo = pow(sunDot, 24.0).mul(0.45).add(pow(sunDot, 220.0).mul(0.9));
    sky.addAssign(u.uSkyEastGlow.mul(sunHalo));

    // Crisp quiet evening stars visible during Nighthawks Midnight & Blue Hour Dusk
    const starGrid = dir.xz.div(dir.y.add(0.35)).mul(160.0);
    const cell = starGrid.floor();
    const cellHash = fract(sin(dot(cell, vec3(127.1, 311.7, 0.0).xy)).mul(43758.5453));
    const localPos = fract(starGrid).sub(0.5);
    const dist = localPos.length();
    const starSparkle = smoothstep(0.16, 0.02, dist)
      .mul(smoothstep(0.986, 0.999, cellHash))
      .mul(smoothstep(0.12, 0.45, dir.y))
      .mul(u.uStarFactor);
    const twinkle = sin(time.mul(2.1).add(cellHash.mul(50.0))).mul(0.25).add(0.75);
    sky.addAssign(vec3(0.95, 0.92, 0.82).mul(starSparkle.mul(twinkle)));

    return vec4(sky, 1.0);
  })();

  return material;
}

/**
 * Shimmering Atlantic / Cape Cod Coastal Sea shader (TSL WebGPU) seen from Rooms by the Sea (58 m) & Lighthouse (165 m).
 */
export function createCoastalSeaMaterial(u: HopperShaderUniforms): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: false,
    fog: true,
  });

  material.colorNode = Fn(() => {
    const wp = positionWorld;
    const viewDir = normalize(cameraPosition.sub(wp));

    // Layered coastal wave ripples
    const w1 = sin(wp.x.mul(0.18).add(time.mul(0.85)).add(cos(wp.z.mul(0.14)).mul(1.4)));
    const w2 = cos(wp.z.mul(0.26).sub(time.mul(0.65)).add(wp.x.mul(0.09)));
    const ripple = w1.mul(0.5).add(w2.mul(0.5));

    const deepTeal = vec3(0.04, 0.16, 0.24);
    const hopperSea = vec3(0.11, 0.36, 0.45);
    const baseSea = mix(deepTeal, hopperSea, ripple.mul(0.35).add(0.55));

    // Fresnel sky reflection
    const fresnel = pow(float(1.0).sub(saturate(dot(vec3(0.0, 1.0, 0.0), viewDir))), 3.2);
    const reflected = mix(baseSea, u.uSkyHorizon, fresnel.mul(0.68));

    // Painterly cadmium / moonlight specular ribbon across the water
    const halfVec = normalize(normalize(u.uSunDir).add(viewDir));
    const pertNorm = normalize(vec3(w1.mul(0.08), 1.0, w2.mul(0.08)));
    const spec = pow(saturate(dot(pertNorm, halfVec)), 42.0).mul(0.85);
    const col = reflected.add(u.uSkyEastGlow.mul(spec));

    return vec4(col, 1.0);
  })();

  return material;
}

/**
 * Crisp diagonal Edward Hopper architectural light shafts (additive soft-edge translucent planes).
 */
export function createHopperLightShaftMaterial(
  u: HopperShaderUniforms,
  tintHex = '#ffd592',
): THREE.MeshBasicNodeMaterial {
  const uTint = uniform(new THREE.Color(tintHex));
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  material.colorNode = Fn(() => {
    const st = uv();
    // Crisp architectural parallelogram beam with soft vertical & side falloff
    const edgeX = smoothstep(0.0, 0.14, st.x).mul(smoothstep(1.0, 0.86, st.x));
    const edgeY = smoothstep(0.0, 0.22, st.y).mul(smoothstep(1.0, 0.12, st.y));
    const shimmer = sin(st.x.mul(14.0).add(st.y.mul(6.0)).sub(time.mul(0.45))).mul(0.12).add(0.88);
    const alpha = edgeX.mul(edgeY).mul(shimmer).mul(0.14).mul(u.uShaftFactor.mul(0.75).add(0.25));
    return vec4(uTint.mul(alpha.mul(1.6)), alpha);
  })();

  return material;
}

/**
 * Painterly wet 1940s Greenwich Village asphalt with subtle reflected emerald-amber diner glow.
 */
export function createWetAsphaltMaterial(u: HopperShaderUniforms): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    roughness: 0.34,
    metalness: 0.12,
  });

  // Picked up by rain.ts (`makeWet`) for puddles, rain rings and streaked lamp reflections.
  material.userData.wetKind = 'asphalt';

  material.colorNode = Fn(() => {
    const wp = positionWorld;
    // Subtle paving stone / asphalt grain
    const g1 = sin(wp.x.mul(1.8)).mul(cos(wp.z.mul(1.8)));
    const g2 = sin(wp.x.mul(5.3).add(wp.z.mul(3.7)));
    const grain = g1.mul(0.025).add(g2.mul(0.014));
    const baseSlate = vec3(0.115, 0.128, 0.155).add(vec3(grain));

    // Emerald-teal & cadmium-amber wet reflection pool spilling from Phillies Nighthawks Diner (-10.4, -10.8)
    const dxDiner = wp.x.add(8.2);
    const dzDiner = wp.z.add(8.8);
    const dinerDist = dxDiner.mul(dxDiner).add(dzDiner.mul(dzDiner)).sqrt();
    const dinerPool = smoothstep(16.0, 1.5, dinerDist).mul(u.uLampFactor);
    const dinerTint = mix(vec3(0.1, 0.58, 0.46), vec3(0.95, 0.72, 0.32), smoothstep(11.0, 3.0, dinerDist));

    // Warm crimson-magenta-gold reflection pool near Golden Phoenix / New York Movie Theatre (-10, +14)
    const dxMovie = wp.x.add(7.0);
    const dzMovie = wp.z.sub(14.5);
    const movieDist = dxMovie.mul(dxMovie).add(dzMovie.mul(dzMovie)).sqrt();
    const moviePool = smoothstep(14.0, 2.0, movieDist).mul(u.uLampFactor);
    const movieTint = vec3(0.92, 0.28, 0.46);

    // 1980s Hong Kong overhanging neon canyon wash along Greenwich Ave promenade (jade + coral-magenta + amber!)
    const aveMask = smoothstep(11.0, 1.5, wp.x.abs()).mul(smoothstep(42.0, 24.0, wp.z.abs()));
    const hkBand = sin(wp.z.mul(0.24)).mul(0.5).add(0.5);
    const hkTint = mix(vec3(0.14, 0.72, 0.62), vec3(0.96, 0.34, 0.48), hkBand);
    const hkWash = aveMask.mul(u.uLampFactor).mul(0.26);

    // Painted subtle avenue centerline dashes along Greenwich Ave (X = 0) & 14th St (Z = 0)
    const centerLineNS = smoothstep(0.14, 0.05, wp.x.abs())
      .mul(smoothstep(0.45, 0.55, fract(wp.z.mul(0.25))))
      .mul(smoothstep(6.0, 7.0, wp.z.abs()));
    const centerLineEW = smoothstep(0.14, 0.05, wp.z.abs())
      .mul(smoothstep(0.45, 0.55, fract(wp.x.mul(0.25))))
      .mul(smoothstep(5.0, 6.0, wp.x.abs()));
    const paint = clamp(centerLineNS.add(centerLineEW), 0.0, 1.0);

    const viewDir = normalize(cameraPosition.sub(wp));
    const fresnel = pow(float(1.0).sub(saturate(dot(normalWorld, viewDir))), 3.2);

    const col = baseSlate
      .add(dinerTint.mul(dinerPool.mul(0.3)))
      .add(movieTint.mul(moviePool.mul(0.22)))
      .add(hkTint.mul(hkWash))
      .add(u.uSkyHorizon.mul(fresnel.mul(0.28)))
      .add(vec3(0.72, 0.58, 0.30).mul(paint.mul(0.4)));

    return vec4(col, 1.0);
  })();

  return material;
}

/**
 * 100% GPU-Animated TSL System (0 ms CPU per frame!):
 * - Distant 1940s boulevard & elevated viaduct streaming headlight / taillight light-streams
 * - Drifting diagonal sunlit Hopper dust motes across street canyons & Rooms by the Sea
 */
export function createGpuTrafficAndMotesMesh(u: HopperShaderUniforms): THREE.InstancedMesh {
  const STREAM_COUNT = 220;
  const MOTE_COUNT = 260;
  const TOTAL = STREAM_COUNT + MOTE_COUNT;

  const geo = new THREE.BoxGeometry(1, 1, 1);

  // Per-instance attributes for 100% GPU animation:
  // aMotion: (originX, originY, originZ, speed)
  // aParams: (spanLength, axisFlag [0=X,1=Z,2=Mote], scaleLen, phaseOffset)
  // aColor:  (r, g, b)
  const motionArr = new Float32Array(TOTAL * 4);
  const paramsArr = new Float32Array(TOTAL * 4);
  const colorArr = new Float32Array(TOTAL * 3);

  let seed = 19420501;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 1. Distant traffic light-streams along outer avenues & elevated viaducts (no overlap with close street lanes)
  const streamLanes: ReadonlyArray<{
    axis: 0 | 1;
    fixed: number;
    y: number;
    dir: 1 | -1;
    span: number;
    headlight: boolean;
  }> = [
    { axis: 0, fixed: -64, y: 1.1, dir: 1, span: 260, headlight: true },
    { axis: 0, fixed: -67, y: 1.1, dir: -1, span: 260, headlight: false },
    { axis: 0, fixed: 64, y: 1.1, dir: 1, span: 260, headlight: true },
    { axis: 0, fixed: 67, y: 1.1, dir: -1, span: 260, headlight: false },
    { axis: 1, fixed: -66, y: 1.1, dir: 1, span: 260, headlight: true },
    { axis: 1, fixed: -69, y: 1.1, dir: -1, span: 260, headlight: false },
    { axis: 1, fixed: 66, y: 1.1, dir: 1, span: 260, headlight: true },
    { axis: 1, fixed: 69, y: 1.1, dir: -1, span: 260, headlight: false },
    { axis: 0, fixed: -28, y: 49.4, dir: 1, span: 250, headlight: true },
    { axis: 0, fixed: 26, y: 97.4, dir: -1, span: 250, headlight: false },
  ];

  for (let i = 0; i < STREAM_COUNT; i++) {
    const lane = streamLanes[i % streamLanes.length];
    const phase = rand();
    const speed = (14 + rand() * 16) * lane.dir;
    const streakLen = 2.6 + rand() * 3.8;

    const ox = lane.axis === 0 ? 0 : lane.fixed;
    const oz = lane.axis === 0 ? lane.fixed : 0;

    motionArr[i * 4 + 0] = ox;
    motionArr[i * 4 + 1] = lane.y;
    motionArr[i * 4 + 2] = oz;
    motionArr[i * 4 + 3] = speed;

    paramsArr[i * 4 + 0] = lane.span;
    paramsArr[i * 4 + 1] = lane.axis;
    paramsArr[i * 4 + 2] = streakLen;
    paramsArr[i * 4 + 3] = phase;

    if (lane.headlight) {
      // Warm tungsten 1940s sealed-beam headlight
      colorArr[i * 3 + 0] = 1.0;
      colorArr[i * 3 + 1] = 0.86;
      colorArr[i * 3 + 2] = 0.56;
    } else {
      // Ruby-crimson 1940s glass taillight
      colorArr[i * 3 + 0] = 0.96;
      colorArr[i * 3 + 1] = 0.18;
      colorArr[i * 3 + 2] = 0.14;
    }
  }

  // 2. Sunlit Hopper dust motes floating in diagonal shafts (street, Rooms by the Sea, Penthouse, Lighthouse)
  for (let j = 0; j < MOTE_COUNT; j++) {
    const i = STREAM_COUNT + j;
    const zone = j % 4;
    let ox = 0;
    let oy = 4;
    let oz = 0;
    if (zone === 0) {
      // Street avenue & Nighthawks diner glow zone
      ox = (rand() - 0.5) * 44;
      oy = 1.0 + rand() * 14;
      oz = (rand() - 0.5) * 52;
    } else if (zone === 1) {
      // Rooms by the Sea sunlit chamber (Y = 58 m)
      ox = 6 + rand() * 22;
      oy = 58.6 + rand() * 8.5;
      oz = -16 + rand() * 24;
    } else if (zone === 2) {
      // Art Deco Penthouse (Y = 115 m)
      ox = -26 + rand() * 20;
      oy = 115.8 + rand() * 9.0;
      oz = -32 + rand() * 18;
    } else {
      // Cape Cod Lighthouse Belvedere (Y = 165 m)
      ox = -26 + rand() * 22;
      oy = 165.8 + rand() * 14.0;
      oz = -33 + rand() * 20;
    }

    motionArr[i * 4 + 0] = ox;
    motionArr[i * 4 + 1] = oy;
    motionArr[i * 4 + 2] = oz;
    motionArr[i * 4 + 3] = 0.35 + rand() * 0.65;

    paramsArr[i * 4 + 0] = 2.6 + rand() * 2.2; // drift radius
    paramsArr[i * 4 + 1] = 2.0; // mode 2 = mote
    paramsArr[i * 4 + 2] = 0.08 + rand() * 0.07; // mote size
    paramsArr[i * 4 + 3] = rand() * Math.PI * 2;

    // Warm cadmium-gold sunlit dust mote
    colorArr[i * 3 + 0] = 1.0;
    colorArr[i * 3 + 1] = 0.88;
    colorArr[i * 3 + 2] = 0.64;
  }

  geo.setAttribute('aMotion', new THREE.InstancedBufferAttribute(motionArr, 4));
  geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(paramsArr, 4));
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colorArr, 3));

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  mat.positionNode = Fn(() => {
    const aMotion = attribute('aMotion', 'vec4');
    const aParams = attribute('aParams', 'vec4');
    const mode = aParams.y;
    const size = aParams.z;
    const phase = aParams.w;

    const outPos = vec3(0.0).toVar();

    // Branchless computation for X-stream, Z-stream, and sunlit motes
    const isMote = smoothstep(1.5, 1.8, mode);
    const isAxisZ = smoothstep(0.5, 0.8, mode).mul(float(1.0).sub(isMote));
    const isAxisX = float(1.0).sub(isAxisZ).mul(float(1.0).sub(isMote));

    // Stream linear wrap along span
    const span = aParams.x.max(1.0);
    const travel = fract(phase.add(time.mul(aMotion.w).div(span))).sub(0.5).mul(span);

    const streamX = aMotion.x.add(travel.mul(isAxisX));
    const streamZ = aMotion.z.add(travel.mul(isAxisZ));
    const streamScale = vec3(
      mix(0.24, size, isAxisX),
      0.22,
      mix(0.24, size, isAxisZ),
    );
    const streamWorld = vec3(streamX, aMotion.y, streamZ).add(positionLocal.mul(streamScale));

    // Diagonal sunlit dust mote orbit
    const tMote = time.mul(aMotion.w).add(phase);
    const moteOffset = vec3(
      sin(tMote).mul(aParams.x.mul(0.35)),
      cos(tMote.mul(0.7)).mul(0.85),
      cos(tMote.mul(0.9)).mul(aParams.x.mul(0.35)),
    );
    const moteWorld = aMotion.xyz.add(moteOffset).add(positionLocal.mul(size));

    outPos.assign(mix(streamWorld, moteWorld, isMote));
    return outPos;
  })();

  mat.colorNode = Fn(() => {
    const aParams = attribute('aParams', 'vec4');
    const aColor = attribute('aColor', 'vec3');
    const isMote = smoothstep(1.5, 1.8, aParams.y);
    const pulse = sin(time.mul(1.8).add(aParams.w.mul(6.28))).mul(0.25).add(0.75);
    const streamAlpha = u.uLampFactor.mul(0.65).add(0.30);
    const moteAlpha = u.uShaftFactor.mul(0.52).add(0.18).mul(pulse);
    const alpha = mix(streamAlpha, moteAlpha, isMote);
    return vec4(aColor.mul(alpha.mul(1.35)), alpha);
  })();

  const mesh = new THREE.InstancedMesh(geo, mat, TOTAL);
  mesh.name = 'hopper-gpu-traffic-and-motes';
  mesh.frustumCulled = false;

  // Identity instance matrices (all placement is computed on GPU in positionNode!)
  const identity = new THREE.Matrix4();
  for (let i = 0; i < TOTAL; i++) {
    mesh.setMatrixAt(i, identity);
  }
  mesh.instanceMatrix.needsUpdate = true;

  return mesh;
}

export interface HopperTexturePack {
  brick: THREE.Texture;
  subwayTile: THREE.Texture;
  artDecoStone: THREE.Texture;
  dinerGlass: THREE.Texture;
  signNighthawks: THREE.Texture;
  signChopSuey: THREE.Texture;
  signNyMovie: THREE.Texture;
  signMobilgas: THREE.Texture;
  oilPainting: THREE.Texture;
  dispose: () => void;
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([190, 140, 110, 255]);
    const fallback = new THREE.DataTexture(data, 1, 1);
    fallback.needsUpdate = true;
    return fallback;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates lightweight, painterly procedural CanvasTextures inspired by Edward Hopper's brushwork
 * (zero external image files, tiny memory footprint, 100% disposed on unmount).
 */
export function createHopperTextures(): HopperTexturePack {
  const brick = makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#5e3426';
      ctx.fillRect(0, 0, w, h);
      const rows = 12;
      const cols = 6;
      const rh = h / rows;
      const cw = w / cols;
      let s = 42;
      const r = () => {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        return s / 0x7fffffff;
      };
      for (let row = 0; row < rows; row++) {
        const offset = (row % 2) * (cw * 0.5);
        for (let col = -1; col <= cols; col++) {
          const shade = r();
          const red = Math.floor(142 + shade * 46);
          const grn = Math.floor(64 + shade * 28);
          const blu = Math.floor(42 + shade * 18);
          ctx.fillStyle = `rgb(${red},${grn},${blu})`;
          ctx.fillRect(col * cw + offset + 2, row * rh + 2, cw - 4, rh - 4);
        }
      }
    },
    3,
    3,
  );

  const subwayTile = makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#c8cec4';
      ctx.fillRect(0, 0, w, h);
      // Classic 1940s IND beveled ivory ceramic tile
      ctx.strokeStyle = '#9aa197';
      ctx.lineWidth = 2;
      for (let y = 0; y < h; y += 24) {
        const off = ((y / 24) % 2) * 28;
        for (let x = -28; x < w; x += 56) {
          ctx.fillStyle = '#e2e5da';
          ctx.fillRect(x + off + 2, y + 2, 52, 20);
          ctx.strokeRect(x + off + 2, y + 2, 52, 20);
        }
      }
      // Iconic emerald-green mosaic frieze band ("8TH ST · VILLAGE")
      ctx.fillStyle = '#185443';
      ctx.fillRect(0, 88, w, 52);
      ctx.fillStyle = '#d9b566';
      ctx.fillRect(0, 84, w, 4);
      ctx.fillRect(0, 140, w, 4);
      ctx.fillStyle = '#f3eedb';
      ctx.font = 'bold 20px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('8TH ST · VILLAGE', w / 2, 121);
    },
    4,
    1,
  );

  const artDecoStone = makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#cfc1a7';
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = x % 64 === 0 ? '#dbd0b8' : '#bfb094';
        ctx.fillRect(x, 0, 28, h);
      }
      // Brass Art Deco horizontal chevron band
      ctx.fillStyle = '#b99346';
      ctx.fillRect(0, 118, w, 14);
      ctx.fillStyle = '#8b6a2c';
      for (let x = 0; x < w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 132);
        ctx.lineTo(x + 16, 118);
        ctx.lineTo(x + 32, 132);
        ctx.closePath();
        ctx.fill();
      }
    },
    2,
    4,
  );

  const dinerGlass = makeCanvasTexture(256, 128, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#c2f0dc');
    grad.addColorStop(0.55, '#f6d88b');
    grad.addColorStop(1, '#a9773f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#163832';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.stroke();
  });

  const signNighthawks = makeCanvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#102422';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d4a94e';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#f2c15a';
    ctx.font = 'bold 52px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('PHILLIES', w / 2, 66);
    ctx.fillStyle = '#d7e7d8';
    ctx.font = 'bold 24px Georgia, serif';
    ctx.fillText('ONLY 5¢ · ALL-NIGHT DINER', w / 2, 102);
  });

  const signChopSuey = makeCanvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#18382e';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e7d5a8';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#f7e5b6';
    ctx.font = 'bold 54px Georgia, serif';
    ctx.textAlign = 'center';
    const letters = ['C', 'H', 'O', 'P', ' ', 'S', 'U', 'E', 'Y'];
    letters.forEach((ch, idx) => {
      ctx.fillText(ch, w / 2, 68 + idx * 48);
    });
  });

  const signNyMovie = makeCanvasTexture(512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#5c1419';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f8e6bd';
    ctx.fillRect(14, 14, w - 28, h - 28);
    ctx.strokeStyle = '#c89b3c';
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.fillStyle = '#3b0e12';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('PALACE THEATRE', w / 2, 74);
    ctx.fillStyle = '#7e1d24';
    ctx.font = 'bold 26px Georgia, serif';
    ctx.fillText('NEW YORK MOVIE · MATINEE & LATE', w / 2, 118);
  });

  const signMobilgas = makeCanvasTexture(512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#f2ede0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#b92b27';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#b92b27';
    ctx.font = 'bold 58px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('MOBILGAS', w / 2, 82);
    ctx.fillStyle = '#1b473a';
    ctx.font = 'bold 24px Georgia, serif';
    ctx.fillText('COASTAL HIGHWAY · OPEN LATE', w / 2, 126);
  });

  const oilPainting = makeCanvasTexture(256, 192, (ctx, w, h) => {
    // Mini Hopper oil study: sunlit coastal room looking out to blue sea
    ctx.fillStyle = '#d8d2c3';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1c5a75';
    ctx.fillRect(w * 0.56, h * 0.24, w * 0.44, h * 0.52);
    ctx.fillStyle = '#9ec6d8';
    ctx.fillRect(w * 0.56, 0, w * 0.44, h * 0.24);
    ctx.fillStyle = '#f2cc7e';
    ctx.beginPath();
    ctx.moveTo(w * 0.56, h * 0.76);
    ctx.lineTo(w * 0.12, h);
    ctx.lineTo(w * 0.62, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#634328';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);
  });

  const all = [
    brick,
    subwayTile,
    artDecoStone,
    dinerGlass,
    signNighthawks,
    signChopSuey,
    signNyMovie,
    signMobilgas,
    oilPainting,
  ];

  return {
    brick,
    subwayTile,
    artDecoStone,
    dinerGlass,
    signNighthawks,
    signChopSuey,
    signNyMovie,
    signMobilgas,
    oilPainting,
    dispose: () => {
      for (const tex of all) tex.dispose();
    },
  };
}
