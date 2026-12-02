import * as THREE from 'three/webgpu';
import {
  Fn,
  abs,
  attribute,
  cameraPosition,
  clamp,
  cos,
  dot,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

export interface StaticSkyHandle {
  material: THREE.MeshBasicNodeMaterial;
  uDaylight: { value: number };
  uRain: { value: number };
  uStaticReveal: { value: number };
}

/**
 * Neuromancer / Blade Runner Static Sky Dome (fog-exempt, Early-Z friendly):
 * Fine dead-channel TV static snow & subtle VHS tracking bands peeking mysteriously
 * behind 2-layer drifting storm clouds, sodium-crimson urban smog horizon glow,
 * and dual-magnitude "500 Million Laughing Star-Bells" from The Little Prince.
 */
export function createStaticSkyMaterial(): StaticSkyHandle {
  const uDaylight = uniform(0.15);
  const uRain = uniform(0.85);
  const uStaticReveal = uniform(0.45);

  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  material.colorNode = Fn(() => {
    const dir = normalize(positionLocal);
    const elev = clamp(dir.y, 0.0, 1.0);

    const skyUV = dir.xz.div(max(elev.add(0.28), 0.28));
    const snapTime = floor(time.mul(22.0));
    const cell = floor(skyUV.mul(300.0));
    const snowA = fract(sin(dot(cell.add(vec2(snapTime.mul(1.7), snapTime.mul(3.1))), vec2(127.1, 311.7))).mul(43758.5453));
    const snowB = fract(sin(dot(cell.mul(0.5).add(vec2(snapTime.mul(0.9), snapTime.mul(2.3))), vec2(269.5, 183.3))).mul(21345.12));
    const scanBand = sin(elev.mul(310.0).sub(time.mul(16.0))).mul(0.12).add(0.88);
    const trackingBar = smoothstep(float(0.93), float(1.0), sin(elev.mul(9.0).sub(time.mul(0.55))).mul(0.5).add(0.5));

    const grain = mix(snowA, snowB, 0.42).mul(scanBand);
    const staticBase = vec3(
      grain.mul(0.58).add(trackingBar.mul(0.16)),
      grain.mul(0.68).add(trackingBar.mul(0.24)),
      grain.mul(0.82).add(trackingBar.mul(0.32)),
    );
    const staticBrightness = mix(float(0.26), float(0.78), uDaylight);
    const staticSky = staticBase.mul(staticBrightness);

    // Dual-layer "500 Million Laughing Bells" golden + silver starfield peeking through static breaks!
    const starGrid1 = skyUV.mul(18.0);
    const starCell1 = floor(starGrid1);
    const starLocal1 = fract(starGrid1).sub(vec2(0.5, 0.5));
    const starHash1 = fract(sin(dot(starCell1, vec2(127.1, 311.7))).mul(43758.5453));
    const starOffset1 = vec2(
      fract(sin(dot(starCell1, vec2(269.5, 183.3))).mul(19341.2)).sub(0.5).mul(0.62),
      fract(sin(dot(starCell1, vec2(419.2, 371.9))).mul(28173.4)).sub(0.5).mul(0.62),
    );
    const starDist1 = length(starLocal1.sub(starOffset1));
    const starTwinkle1 = sin(time.mul(3.2).add(starHash1.mul(31.4))).mul(0.35).add(0.65);
    const starPin1 = float(1.0)
      .sub(smoothstep(float(0.01), float(0.08), starDist1))
      .mul(smoothstep(float(0.74), float(0.98), starHash1))
      .mul(starTwinkle1);

    const starGrid2 = skyUV.mul(38.0);
    const starCell2 = floor(starGrid2);
    const starLocal2 = fract(starGrid2).sub(vec2(0.5, 0.5));
    const starHash2 = fract(sin(dot(starCell2, vec2(91.7, 243.1))).mul(31973.21));
    const starPin2 = float(1.0)
      .sub(smoothstep(float(0.015), float(0.095), length(starLocal2)))
      .mul(smoothstep(float(0.84), float(0.99), starHash2))
      .mul(0.55);

    const starElevMask = smoothstep(float(0.12), float(0.48), elev);
    const starReveal = uStaticReveal.mul(1.75).mul(float(1.0).sub(uDaylight.mul(0.48))).mul(starElevMask);
    const starColor = vec3(1.0, 0.88, 0.44).mul(starPin1).add(vec3(0.75, 0.9, 1.0).mul(starPin2)).mul(starReveal);
    const staticWithStars = staticSky.add(starColor);

    // 2 fast harmonic drifting rain cloud decks with Blade Runner sodium-crimson urban underglow
    const drift1 = skyUV.add(vec2(time.mul(0.024), time.mul(0.011)));
    const drift2 = skyUV.mul(1.9).add(vec2(time.mul(-0.019), time.mul(0.018)));
    const wisp1 = sin(drift1.x.mul(1.8).add(sin(drift1.y.mul(1.5)).mul(1.1)))
      .mul(cos(drift1.y.mul(1.6).sub(drift1.x.mul(0.6))));
    const wisp2 = sin(drift2.x.mul(2.6).sub(drift2.y.mul(2.1)).add(0.9)).mul(0.52);
    const cloudField = wisp1.add(wisp2);

    const cloudThreshold = mix(float(-0.05), float(-0.52), uRain);
    const cloudMask = smoothstep(cloudThreshold, cloudThreshold.add(0.95), cloudField)
      .mul(smoothstep(float(0.02), float(0.2), elev));

    // Distant azimuth neon megacity bounce (amber West, cyan East, crimson North)
    const azWarm = clamp(dir.x.negate().mul(0.5).add(0.5), 0.0, 1.0);
    const cityBounce = mix(vec3(0.12, 0.24, 0.34), vec3(0.42, 0.16, 0.09), azWarm);

    const nightCloud = vec3(0.028, 0.036, 0.064);
    const daySmogCloud = vec3(0.16, 0.13, 0.14);
    const cloudUnderGlow = mix(cityBounce, vec3(0.48, 0.25, 0.14), uDaylight);
    const lowCloudFactor = float(1.0).sub(smoothstep(float(0.04), float(0.46), elev)).mul(0.76);
    const cloudCol = mix(mix(nightCloud, daySmogCloud, uDaylight), cloudUnderGlow, lowCloudFactor);

    const horizonCol = mix(
      mix(vec3(0.08, 0.09, 0.14), vec3(0.18, 0.08, 0.08), azWarm),
      vec3(0.3, 0.17, 0.12),
      uDaylight,
    );
    const horizonFog = float(1.0).sub(smoothstep(float(0.0), float(0.28), elev));

    const cloudOpacity = clamp(
      cloudMask.mul(mix(float(0.7), float(0.95), uRain)).mul(float(1.0).sub(uStaticReveal.mul(0.24))),
      0.2,
      0.95,
    );
    let col = mix(staticWithStars, cloudCol, cloudOpacity);
    col = mix(col, horizonCol, horizonFog.mul(0.94));

    return vec4(col, 1.0);
  })();

  return { material, uDaylight, uRain, uStaticReveal };
}

export interface WetStreetHandle {
  material: THREE.MeshBasicNodeMaterial;
  uPlayerPos: { value: THREE.Vector3 };
  uVehiclePos: { value: THREE.Vector3 };
  uTaxiPos: { value: THREE.Vector3 };
  uRippleOrigin: { value: THREE.Vector2 };
  uRippleAge: { value: number };
  uRain: { value: number };
  uDaylight: { value: number };
}

/**
 * Blade Runner Rain-Slicked Perpendicular Intersection TSL Shader:
 * - Wet asphalt East–West boulevard with tire-wear grooves, sunken glowing cyan trolley rails,
 *   weathered amber center dashes, and yellow tactile curb strips
 * - Rain-darkened pedestrian stone promenade & worn Shibuya zebra crosswalk
 * - Anisotropic vertical neon reflections mirroring all 5 corner landmarks + Static Spire Casino
 * - Dual live moving headlight pools (Trolley `uVehiclePos` + nearest Cyber-Taxi `uTaxiPos`)
 * - Animated raindrop puddle ripples, oil-slick rim iridescence & player footstep splash waves
 */
export function createWetStreetMaterial(): WetStreetHandle {
  const uPlayerPos = uniform(new THREE.Vector3(0, -100, 0));
  const uVehiclePos = uniform(new THREE.Vector3(999, 0, 0));
  const uTaxiPos = uniform(new THREE.Vector3(999, 0, 0));
  const uRippleOrigin = uniform(new THREE.Vector2(999, 999));
  const uRippleAge = uniform(10.0);
  const uRain = uniform(0.85);
  const uDaylight = uniform(0.15);

  const material = new THREE.MeshBasicNodeMaterial();

  material.colorNode = Fn(() => {
    const wp = positionWorld;
    const p = wp.xz;
    const ax = abs(wp.x);
    const az = abs(wp.z);

    const onCrossRoad = float(1.0).sub(smoothstep(float(5.6), float(6.05), az));
    const onCornerSidewalk = smoothstep(float(4.4), float(4.9), ax).mul(smoothstep(float(5.6), float(6.1), az));

    // Tactile wet stone tiles on the pedestrian promenade & sidewalks
    const tileU = fract(p.x.mul(0.92));
    const tileV = fract(p.y.mul(0.92));
    const mortar = smoothstep(float(0.0), float(0.046), tileU)
      .mul(float(1.0).sub(smoothstep(float(0.954), float(1.0), tileU)))
      .mul(smoothstep(float(0.0), float(0.046), tileV))
      .mul(float(1.0).sub(smoothstep(float(0.954), float(1.0), tileV)));
    const tileId = floor(p.mul(0.92));
    const tileHash = fract(sin(dot(tileId, vec2(12.9898, 78.233))).mul(43758.5453));

    // Subtle wet asphalt micro-grain + worn tire tracks along boulevard lanes
    const microGrain = fract(sin(dot(floor(p.mul(16.0)), vec2(37.2, 91.7))).mul(19283.4)).mul(0.012);
    const tireWear = float(1.0)
      .sub(smoothstep(float(0.25), float(0.85), abs(abs(wp.z.sub(2.0)).sub(1.45))))
      .mul(onCrossRoad)
      .mul(0.016);

    const dayLift = mix(float(0.88), float(1.26), uDaylight);
    const roadBase = vec3(0.02, 0.024, 0.034)
      .add(vec3(microGrain, microGrain, microGrain.mul(1.2)))
      .sub(vec3(tireWear, tireWear, tireWear))
      .mul(dayLift);
    const pedBase = vec3(0.034, 0.039, 0.052)
      .add(vec3(tileHash.mul(0.026), tileHash.mul(0.026), tileHash.mul(0.032)))
      .mul(float(0.66).add(mortar.mul(0.34)))
      .mul(dayLift);

    let baseCol = mix(pedBase, roadBase, onCrossRoad);

    // Worn Shibuya Zebra Crosswalk along player's N-S path
    const cwXMask = float(1.0).sub(smoothstep(float(3.4), float(3.75), ax));
    const cwZMask = float(1.0).sub(smoothstep(float(4.8), float(5.3), az));
    const cwStripe = smoothstep(float(0.28), float(0.36), fract(wp.z.mul(0.85)))
      .mul(float(1.0).sub(smoothstep(float(0.74), float(0.82), fract(wp.z.mul(0.85)))));
    const crosswalk = cwXMask.mul(cwZMask).mul(cwStripe);
    baseCol = mix(baseCol, vec3(0.36, 0.38, 0.42).mul(dayLift), crosswalk.mul(0.64));

    // Perpendicular dashed amber boulevard divider
    const outsideCrosswalk = smoothstep(float(3.8), float(4.6), ax);
    const centerDash = float(1.0)
      .sub(smoothstep(float(0.05), float(0.11), abs(wp.z.sub(2.0))))
      .mul(smoothstep(float(0.32), float(0.38), fract(wp.x.mul(0.35))))
      .mul(outsideCrosswalk);
    baseCol = mix(baseCol, vec3(0.66, 0.44, 0.14), centerDash.mul(0.64));

    // Sunken glowing cyan Electro-Punk Trolley Rails along Z = -3.2 with traveling electric pulse
    const railA = float(1.0).sub(smoothstep(float(0.028), float(0.085), abs(wp.z.add(3.85))));
    const railB = float(1.0).sub(smoothstep(float(0.028), float(0.085), abs(wp.z.add(2.55))));
    const railPulse = sin(wp.x.mul(0.45).add(time.mul(3.6))).mul(0.18).add(0.82);
    const railGlow = max(railA, railB).mul(railPulse);
    baseCol = baseCol.add(vec3(0.18, 0.84, 0.98).mul(railGlow.mul(0.58)));

    // Yellow curb tactile strip framing Z = ±6.15
    const curbZ = float(1.0).sub(smoothstep(float(0.08), float(0.18), abs(az.sub(6.15))));
    baseCol = mix(baseCol, vec3(0.72, 0.52, 0.12), curbZ.mul(0.6));

    // Organic rain puddles pooled across asphalt & sidewalks
    const puddleWave = sin(p.x.mul(0.33).add(sin(p.y.mul(0.27)).mul(1.18)))
      .mul(cos(p.y.mul(0.31).sub(p.x.mul(0.19))));
    const wetness = mix(float(0.56), float(1.0), uRain);
    const puddleMask = smoothstep(float(-0.08), float(0.42), puddleWave).mul(wetness);

    const viewDir = normalize(cameraPosition.sub(wp));
    const fresnel = pow(float(1.0).sub(clamp(viewDir.y, 0.0, 1.0)), 2.2);

    // Anisotropic wet-asphalt vertical neon shimmer streaks (stretched along view ray!)
    const viewStreak = dot(p, normalize(viewDir.xz.add(vec2(0.001, 0.001))));
    const streakNoise = sin(viewStreak.mul(2.6).add(time.mul(0.7)))
      .mul(cos(p.x.mul(1.9).sub(p.y.mul(1.4))))
      .mul(0.2)
      .add(0.84);

    // Rich localized neon puddle reflections from the 4 corner shops + Fox + Lucky Static Casino!
    const noodleGlow = vec3(1.0, 0.34, 0.16).mul(float(1.0).sub(smoothstep(float(2.0), float(17.5), length(p.sub(vec2(-8.2, -9.5))))));
    const opticsGlow = vec3(0.1, 0.94, 0.92).mul(float(1.0).sub(smoothstep(float(2.0), float(17.5), length(p.sub(vec2(8.2, -9.5))))));
    const analogGlow = vec3(0.98, 0.24, 0.7).mul(float(1.0).sub(smoothstep(float(2.0), float(17.5), length(p.sub(vec2(-8.2, 11.2))))));
    const conbiniGlow = vec3(0.98, 0.78, 0.24).mul(float(1.0).sub(smoothstep(float(2.0), float(17.5), length(p.sub(vec2(8.2, 11.2))))));
    const casinoGlow = vec3(1.0, 0.62, 0.18).mul(float(1.0).sub(smoothstep(float(2.0), float(14.0), length(p.sub(vec2(8.8, 22.0))))));
    const foxGoldGlow = vec3(1.0, 0.8, 0.22).mul(float(1.0).sub(smoothstep(float(0.6), float(7.5), length(p.sub(vec2(-5.6, 8.2))))));
    const ambientNeon = vec3(0.11, 0.16, 0.29).mul(dayLift);
    const reflectionCol = ambientNeon
      .add(noodleGlow.mul(0.78))
      .add(opticsGlow.mul(0.72))
      .add(analogGlow.mul(0.68))
      .add(conbiniGlow.mul(0.68))
      .add(casinoGlow.mul(0.62))
      .add(foxGoldGlow.mul(0.58))
      .mul(streakNoise);

    // Subtle oil-slick iridescent rim along wet road puddle edges
    const puddleEdge = puddleMask.mul(float(1.0).sub(puddleMask)).mul(4.0).mul(onCrossRoad);
    const oilHue = sin(p.x.mul(1.8).add(p.y.mul(1.3))).mul(0.5).add(0.5);
    const oilCol = mix(vec3(0.18, 0.56, 0.72), vec3(0.58, 0.24, 0.52), oilHue);
    const oilIridescence = oilCol.mul(puddleEdge).mul(fresnel).mul(0.28);

    // Dual live moving headlight splash pools (Trolley cyan-white + Cyber-Taxi warm-ice)
    const trolleyPool = float(1.0).sub(smoothstep(float(0.9), float(6.8), length(p.sub(uVehiclePos.xz)))).mul(onCrossRoad);
    const taxiPool = float(1.0).sub(smoothstep(float(0.7), float(5.8), length(p.sub(uTaxiPos.xz)))).mul(onCrossRoad);
    const vehCol = vec3(0.72, 0.94, 1.0)
      .mul(trolleyPool)
      .add(vec3(1.0, 0.9, 0.74).mul(taxiPool.mul(0.85)))
      .mul(mix(float(0.34), float(0.72), puddleMask));

    // Falling raindrop micro-ripples scaled by live rainIntensity
    const dropCell = fract(p.mul(1.45));
    const dropId = floor(p.mul(1.45));
    const dropSeed = fract(sin(dot(dropId, vec2(41.1, 289.7))).mul(43758.5453));
    const dropPhase = fract(time.mul(1.08).add(dropSeed));
    const dropDist = length(dropCell.sub(vec2(0.5, 0.5)));
    const dropRing = float(1.0)
      .sub(smoothstep(float(0.0), float(0.062), abs(dropDist.sub(dropPhase.mul(0.42)))))
      .mul(float(1.0).sub(dropPhase))
      .mul(puddleMask)
      .mul(uRain);

    // Expanding player footstep splash ring
    const rDist = length(p.sub(uRippleOrigin));
    const waveFront = uRippleAge.mul(2.6);
    const stepRing = float(1.0)
      .sub(smoothstep(float(0.0), float(0.4), abs(rDist.sub(waveFront))))
      .mul(float(1.0).sub(smoothstep(float(0.15), float(2.2), uRippleAge)))
      .mul(sin(rDist.sub(waveFront).mul(18.0)).mul(0.5).add(0.5));

    const footGlow = float(1.0).sub(smoothstep(float(0.2), float(2.4), length(p.sub(uPlayerPos.xz)))).mul(0.1);

    const reflectAmt = puddleMask
      .mul(fresnel.mul(0.8).add(0.24))
      .mul(float(1.0).sub(onCornerSidewalk.mul(0.12)));
    const reflected = mix(baseCol, reflectionCol, reflectAmt);
    const finalCol = reflected
      .add(oilIridescence)
      .add(vehCol)
      .add(vec3(0.68, 0.94, 1.0).mul(dropRing.mul(0.42)))
      .add(vec3(0.45, 0.96, 0.95).mul(stepRing.mul(0.62)))
      .add(vec3(0.35, 0.82, 0.9).mul(footGlow));

    return vec4(finalCol, 1.0);
  })();

  return { material, uPlayerPos, uVehiclePos, uTaxiPos, uRippleOrigin, uRippleAge, uRain, uDaylight };
}

export interface GpuRainHandle {
  material: THREE.MeshBasicNodeMaterial;
  uRain: { value: number };
  uAnchorY: { value: number };
}

/**
 * 100% GPU-Animated Neon Rain Streaks (`InstancedMesh` with `aRainSeed: vec4(x, z, speed, phase)`):
 * Zero per-frame JS matrix updates! Renders 900 crisp glistening rain streaks at 0.00 ms CPU cost,
 * automatically tinted subtly by nearby neon corner ambience and cleanly scaled by `uRain`.
 */
export function createGpuRainMaterial(): GpuRainHandle {
  const uRain = uniform(0.85);
  const uAnchorY = uniform(0.0);

  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  material.positionNode = Fn(() => {
    const seed = attribute('aRainSeed', 'vec4');
    const local = positionLocal;
    const fallH = float(26.0);
    const speed = seed.z.mul(mix(float(0.65), float(1.18), uRain));
    const yNorm = float(1.0).sub(fract(seed.w.add(time.mul(speed.div(fallH)))));
    const dropY = uAnchorY.add(yNorm.mul(fallH)).sub(1.5);
    // Subtle diagonal cyberpunk crosswind slant
    const windX = local.y.mul(0.09);
    const stretchY = local.y.mul(mix(float(0.7), float(1.25), uRain));
    // Collapse droplets when rain intensity is near zero
    const activeScale = smoothstep(float(0.04), float(0.16), uRain);
    return vec3(
      seed.x.add(local.x.mul(activeScale)).add(windX),
      dropY.add(stretchY.mul(activeScale)),
      seed.y.add(local.z.mul(activeScale)),
    );
  })();

  const out = Fn(() => {
    const coord = uv();
    const seed = attribute('aRainSeed', 'vec4');
    // Soft tapered streak (bright center, smooth fade at head & tail)
    const tipFade = smoothstep(float(0.0), float(0.28), coord.y)
      .mul(float(1.0).sub(smoothstep(float(0.75), float(1.0), coord.y)));
    const neonMix = fract(seed.w.mul(7.3));
    const rainCol = mix(
      vec3(0.58, 0.88, 1.0),
      mix(vec3(1.0, 0.68, 0.42), vec3(0.95, 0.56, 0.86), smoothstep(float(0.45), float(0.85), neonMix)),
      smoothstep(float(0.35), float(0.9), neonMix).mul(0.45),
    );
    const alpha = tipFade.mul(uRain).mul(0.42);
    return vec4(rainCol, alpha);
  })();

  material.colorNode = out.xyz;
  material.opacityNode = out.w;
  return { material, uRain, uAnchorY };
}

/**
 * 100% GPU-Animated Rising Steam & Vapor Plumes (`InstancedMesh` with `aSteamData: vec4(x, y, z, phase)`):
 * Replaces dozens of per-frame animated steam meshes with 1 single instanced draw call and 0 ms CPU!
 */
export function createGpuSteamMaterial(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  material.positionNode = Fn(() => {
    const data = attribute('aSteamData', 'vec4');
    const local = positionLocal;
    const cycle = fract(time.mul(0.26).add(data.w));
    const scale = float(0.35).add(cycle.mul(1.35));
    const swayX = sin(time.mul(1.4).add(data.w.mul(6.283))).mul(0.18).mul(cycle);
    const swayZ = cos(time.mul(1.15).add(data.w.mul(9.1))).mul(0.16).mul(cycle);
    return vec3(
      data.x.add(swayX).add(local.x.mul(scale)),
      data.y.add(cycle.mul(2.85)).add(local.y.mul(scale)),
      data.z.add(swayZ).add(local.z.mul(scale)),
    );
  })();

  const out = Fn(() => {
    const coord = uv().sub(vec2(0.5, 0.5));
    const data = attribute('aSteamData', 'vec4');
    const cycle = fract(time.mul(0.26).add(data.w));
    const radial = float(1.0).sub(smoothstep(float(0.08), float(0.5), length(coord)));
    const fade = smoothstep(float(0.0), float(0.22), cycle)
      .mul(float(1.0).sub(smoothstep(float(0.55), float(1.0), cycle)));
    const col = mix(vec3(0.95, 0.84, 0.72), vec3(0.64, 0.88, 0.98), fract(data.w.mul(3.7)).mul(0.45));
    return vec4(col, radial.mul(radial).mul(fade).mul(0.22));
  })();

  material.colorNode = out.xyz;
  material.opacityNode = out.w;
  return material;
}

export function createHoloKoiMaterial(colorHex: string, phaseOffset: number): THREE.MeshBasicNodeMaterial {
  const baseColor = new THREE.Color(colorHex);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  material.positionNode = Fn(() => {
    const pos = positionLocal;
    const tailWeight = smoothstep(float(0.25), float(-0.75), pos.z);
    const wiggle = sin(time.mul(4.5).add(float(phaseOffset)).add(pos.z.mul(4.2))).mul(0.15).mul(tailWeight);
    return vec3(pos.x.add(wiggle), pos.y, pos.z);
  })();

  const out = Fn(() => {
    const coord = uv();
    const scanline = sin(coord.y.mul(52.0).sub(time.mul(6.5))).mul(0.2).add(0.8);
    const shimmer = sin(coord.x.mul(10.0).add(time.mul(2.2)).add(float(phaseOffset))).mul(0.15).add(0.85);
    const col = vec3(baseColor.r, baseColor.g, baseColor.b).mul(scanline).mul(shimmer).mul(1.4);
    return vec4(col, float(0.56).mul(scanline));
  })();

  material.colorNode = out.xyz;
  material.opacityNode = out.w;
  return material;
}

/**
 * Single shared instanced Holographic Koi shader: renders all sky koi in 1 draw call
 * using per-instance `aKoiColor` (`vec3`) and `aKoiPhase` (`float`)!
 */
export function createInstancedHoloKoiMaterial(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  material.positionNode = Fn(() => {
    const pos = positionLocal;
    const phase = attribute('aKoiPhase', 'float');
    const tailWeight = smoothstep(float(0.25), float(-0.75), pos.z);
    const wiggle = sin(time.mul(4.6).add(phase).add(pos.z.mul(4.2))).mul(0.16).mul(tailWeight);
    return vec3(pos.x.add(wiggle), pos.y, pos.z);
  })();

  const out = Fn(() => {
    const coord = uv();
    const koiCol = attribute('aKoiColor', 'vec3');
    const phase = attribute('aKoiPhase', 'float');
    const scanline = sin(coord.y.mul(56.0).sub(time.mul(6.8))).mul(0.22).add(0.78);
    const shimmer = sin(coord.x.mul(12.0).add(time.mul(2.4)).add(phase)).mul(0.16).add(0.84);
    const finGlow = smoothstep(float(0.1), float(0.5), coord.y).mul(0.35).add(0.85);
    const col = koiCol.mul(scanline).mul(shimmer).mul(finGlow).mul(1.45);
    return vec4(col, float(0.58).mul(scanline));
  })();

  material.colorNode = out.xyz;
  material.opacityNode = out.w;
  return material;
}

export function createHoloRibbonMaterial(colorA: string, colorB: string): THREE.MeshBasicNodeMaterial {
  const cA = new THREE.Color(colorA);
  const cB = new THREE.Color(colorB);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const out = Fn(() => {
    const coord = uv();
    const scan = sin(coord.y.mul(72.0).sub(time.mul(6.0))).mul(0.22).add(0.78);
    const flicker = sin(time.mul(17.0)).mul(0.04).add(0.96);
    const grad = mix(vec3(cA.r, cA.g, cA.b), vec3(cB.r, cB.g, cB.b), coord.x);
    const edgeFade = smoothstep(float(0.0), float(0.14), coord.y).mul(float(1.0).sub(smoothstep(float(0.86), float(1.0), coord.y)));
    return vec4(grad.mul(scan).mul(flicker).mul(1.25), edgeFade.mul(0.38));
  })();

  material.colorNode = out.xyz;
  material.opacityNode = out.w;
  return material;
}

/**
 * 100% GPU-Animated Distant Megacity Skyway Traffic Light-Streams (`InstancedMesh` with
 * `aStreamData: vec4(radius, y, speed, phase)` & `aStreamColor: vec3`):
 * Streams 600+ desktop / 220 mobile Blade Runner headlight & crimson taillight ribbons around
 * the 3× wider & 5× taller arcology canyon in ONE single draw call at 0.00 ms CPU cost!
 */
export function createSkyTrafficStreamMaterial(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  material.positionNode = Fn(() => {
    const data = attribute('aStreamData', 'vec4');
    const local = positionLocal;
    // data = (radius, y, angularSpeed, phase)
    const angle = data.w.add(time.mul(data.z));
    const ca = cos(angle);
    const sa = sin(angle);
    // Tangent vector along circular skyway lane
    const tanX = sa.negate();
    const tanZ = ca;
    const radX = ca;
    const radZ = sa;
    const cx = radX.mul(data.x);
    const cz = radZ.mul(data.x);
    // Stretch local.x along tangent (motion streak) and local.z radially
    const wx = cx.add(tanX.mul(local.x)).add(radX.mul(local.z));
    const wy = data.y.add(local.y);
    const wz = cz.add(tanZ.mul(local.x)).add(radZ.mul(local.z));
    return vec3(wx, wy, wz);
  })();

  const out = Fn(() => {
    const coord = uv();
    const col = attribute('aStreamColor', 'vec3');
    const data = attribute('aStreamData', 'vec4');
    // Tapered light-ribbon: bright head, long fading plasma trail
    const headFade = smoothstep(float(0.0), float(0.72), coord.x)
      .mul(float(1.0).sub(smoothstep(float(0.86), float(1.0), coord.x)));
    const edgeV = float(1.0).sub(abs(coord.y.sub(0.5)).mul(2.0));
    const pulse = sin(time.mul(6.0).add(data.w.mul(13.0))).mul(0.16).add(0.84);
    return vec4(col.mul(pulse).mul(1.8), headFade.mul(edgeV).mul(0.78));
  })();

  material.colorNode = out.xyz;
  material.opacityNode = out.w;
  return material;
}

export interface WaypointBeaconHandle {
  material: THREE.MeshBasicNodeMaterial;
  uColor: { value: THREE.Color };
}

/**
 * Translucent GTA / Cyberpunk Objective Waypoint Pillar Shader (1 draw call):
 * Tall rising neon chevron beam marking the active mission or storyline chapter target!
 */
export function createWaypointBeaconMaterial(initialHex = '#facc15'): WaypointBeaconHandle {
  const uColor = uniform(new THREE.Color(initialHex));
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const out = Fn(() => {
    const coord = uv();
    const rings = sin(coord.y.mul(44.0).sub(time.mul(5.2))).mul(0.35).add(0.65);
    const vertFade = smoothstep(float(0.0), float(0.08), coord.y)
      .mul(float(1.0).sub(smoothstep(float(0.25), float(1.0), coord.y)));
    const pulse = sin(time.mul(3.4)).mul(0.18).add(0.82);
    return vec4(uColor.mul(rings).mul(1.45), vertFade.mul(pulse).mul(0.46));
  })();

  material.colorNode = out.xyz;
  material.opacityNode = out.w;
  return { material, uColor };
}
