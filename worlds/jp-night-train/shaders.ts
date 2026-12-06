/**
 * night-train's light, authored in WGSL with generated GLSL for the WebGL2 backend.
 *
 *   nt_moonWindowVis       how much directional moonlight reaches a point inside the cars through both faces of the
 *                          side wall (the 14 cm reveal naturally narrows & clips beams as the train curves)
 *   nt_forestTransmittance synchronized passing pine/broadleaf tree & foliage shadow field along the 420 m track loop
 *                          (CPU twin in `forest.ts` places matching 3D silhouette trees outside the windows)
 *   nt_surface             every interior surface's light: warm gas-mantle pendants & sconces, plus cool silver
 *                          moonlight through the windows broken up by track turns and passing trees/foliage
 *   nt_volume              the cabin haze's moon shafts, adapted from Eric's Resonance Hall: marches each car's lower
 *                          illuminated volume with interleaved-gradient jitter, testing window apertures and passing
 *                          foliage shadows at each sample so tree trunks & branches slice crisp moving bars through the air
 */
import { wgsl, type vec3 } from 'three/tsl';
import { trainShader } from './shaderCompat';
import { BAY, BAYS, BELLOWS, BODY, CAR_LEN, CAR_PITCH, DOOR, END_T, END_Z, ETCHED, GANGWAY, GROUND_Y, LIGHT_BOUNDARY_PAD, PLATFORM, WINDOW } from './layout';
import { FOREST_LAYERS } from './forest';

const f = (x: number) => x.toFixed(5);

/** the material ids nt_surface knows */
export const MAT = {
  wall: 0, wood: 1, velvet: 2, brass: 3, ceiling: 4, clerestory: 5, floor: 6, linen: 7, bellows: 8, paint: 9, iron: 10, curtain: 11,
} as const;
export type MatName = keyof typeof MAT;

/** where the warm lamps hang (the TS side places their shades at the same points) */
export const LIGHTS = {
  pendant: { x: 0, y: 2.95 },
  sconce: { x: BODY.halfW - 0.1, y: 2.05 },
  gangway: { y: 2.25 },
  lantern: { x: 1.12, y: 2.2, out: 0.16 },
} as const;

const HELPERS = /* wgsl */ `
const NT_HALF_W: f32 = ${f(BODY.halfW)};
const NT_OUTER_W: f32 = ${f(BODY.outerW)};
const NT_CEIL: f32 = ${f(BODY.ceiling)};
const NT_CORNICE: f32 = ${f(BODY.cornice)};
const NT_CLERE_X: f32 = ${f(BODY.clereX)};
const NT_CLERE_FOOT: f32 = ${f(BODY.clereFoot)};
const NT_END_Z: f32 = ${f(END_Z)};
const NT_END_T: f32 = ${f(END_T)};
const NT_CAR_PITCH: f32 = ${f(CAR_PITCH)};
const NT_CAR_HALF: f32 = ${f(CAR_LEN / 2)};
const NT_GANGWAY: f32 = ${f(GANGWAY)};
const NT_BELLOWS_W: f32 = ${f(BELLOWS.halfW)};
const NT_DOOR_W: f32 = ${f(DOOR.halfW)};
const NT_PLAT_Z1: f32 = ${f(PLATFORM.z1)};
const NT_BAY: f32 = ${f(BAY)};
const NT_BAYS: f32 = ${f(BAYS)};
const NT_SILL: f32 = ${f(WINDOW.sill)};
const NT_HEAD: f32 = ${f(WINDOW.head)};
const NT_WIN_W: f32 = ${f(WINDOW.w)};
const NT_WIN_R: f32 = ${f(WINDOW.r)};
const NT_TRANSOM: f32 = ${f(WINDOW.transom)};
const NT_BAR: f32 = ${f(WINDOW.bar)};
const NT_ETCHED: f32 = ${f(ETCHED)};
const NT_GROUND_Y: f32 = ${f(GROUND_Y)};
const NT_L0_H: f32 = ${f(FOREST_LAYERS[0].h)};
const NT_L0_P: f32 = ${f(FOREST_LAYERS[0].period)};
const NT_L0_RPHASE: f32 = ${f(FOREST_LAYERS[0].rightPhase)};
const NT_L0_W: f32 = ${f(FOREST_LAYERS[0].shadowWeight)};
const NT_L1_H: f32 = ${f(FOREST_LAYERS[1].h)};
const NT_L1_P: f32 = ${f(FOREST_LAYERS[1].period)};
const NT_L1_RPHASE: f32 = ${f(FOREST_LAYERS[1].rightPhase)};
const NT_L1_W: f32 = ${f(FOREST_LAYERS[1].shadowWeight)};
const NT_PENDANT_Y: f32 = ${f(LIGHTS.pendant.y)};
const NT_SCONCE_X: f32 = ${f(LIGHTS.sconce.x)};
const NT_SCONCE_Y: f32 = ${f(LIGHTS.sconce.y)};
const NT_GANG_Y: f32 = ${f(LIGHTS.gangway.y)};
const NT_LANTERN_X: f32 = ${f(LIGHTS.lantern.x)};
const NT_LANTERN_Y: f32 = ${f(LIGHTS.lantern.y)};
const NT_LANTERN_OUT: f32 = ${f(LIGHTS.lantern.out)};

// cool silvery moonlight
const NT_MOON: vec3f = vec3f(0.68, 0.82, 1.0);

fn nt_hash11(p: f32) -> f32 {
  var x = fract(p * 0.1031);
  x *= x + 33.33;
  x *= x + x;
  return fract(x);
}

fn nt_vnoise1(x: f32) -> f32 {
  let i = floor(x);
  let fr = fract(x);
  let u = fr * fr * (3.0 - 2.0 * fr);
  return mix(nt_hash11(i), nt_hash11(i + 1.0), u);
}

fn nt_hash13(pin: vec3f) -> f32 {
  var p3 = fract(pin * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

/** Independent organic filament/gas-mantle flicker in [range.x, range.y] uniquely seeded per light fixture. */
fn nt_lampFlicker(key: vec3f, t: f32, range: vec2f) -> f32 {
  let span = range.y - range.x;
  if (span <= 1e-4) { return range.y; }
  let h = nt_hash13(key * 13.71 + vec3f(1.7, 5.3, 9.1));
  let rate = 0.78 + h * 0.48;
  let slow = nt_vnoise1(t * (2.4 * rate) + h * 173.1);
  let fast = nt_vnoise1(t * (13.5 * rate) + h * 419.7 + 19.3);
  let d = nt_vnoise1(t * (5.1 * rate) + h * 733.3 + 41.7);
  let d2 = d * d;
  let wave = clamp(0.54 * slow + 0.32 * fast + 0.14 * (1.0 - d2 * d2), 0.0, 1.0);
  return range.x + span * wave;
}

fn nt_noise3(p: vec3f) -> f32 {
  let i = floor(p);
  let fr = fract(p);
  let u = fr * fr * (3.0 - 2.0 * fr);
  let a = mix(nt_hash13(i), nt_hash13(i + vec3f(1.0, 0.0, 0.0)), u.x);
  let b = mix(nt_hash13(i + vec3f(0.0, 1.0, 0.0)), nt_hash13(i + vec3f(1.0, 1.0, 0.0)), u.x);
  let c = mix(nt_hash13(i + vec3f(0.0, 0.0, 1.0)), nt_hash13(i + vec3f(1.0, 0.0, 1.0)), u.x);
  let d = mix(nt_hash13(i + vec3f(0.0, 1.0, 1.0)), nt_hash13(i + vec3f(1.0, 1.0, 1.0)), u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}

/** a car-local z (x) and which car (y: -1, 0, 1) */
fn nt_car(z: f32) -> vec2f {
  let car = clamp(round(z / NT_CAR_PITCH), -1.0, 1.0);
  return vec2f(z - car * NT_CAR_PITCH, car);
}

/** the offset from the nearest bay's centre (x) and that bay's centre in car-local z (y) */
fn nt_bay(zl: f32) -> vec2f {
  let half = (NT_BAYS - 1.0) * 0.5;
  let k = clamp(round(zl / NT_BAY + half), 0.0, NT_BAYS - 1.0);
  let c = (k - half) * NT_BAY;
  return vec2f(zl - c, c);
}

fn nt_sdRoundRect(p: vec2f, b: vec2f, r: f32) -> f32 {
  let q = abs(p) - b + vec2f(r);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

/** how open the side wall is at (z, y): a window's opening less its transom bar */
fn nt_aperture(z: f32, y: f32, soft: f32) -> f32 {
  let zl = nt_car(z).x;
  if (abs(zl) > NT_CAR_HALF) { return 0.0; }
  let dz = nt_bay(zl).x;
  let mid = (NT_SILL + NT_HEAD) * 0.5;
  let d = nt_sdRoundRect(vec2f(dz, y - mid), vec2f(NT_WIN_W * 0.5, (NT_HEAD - NT_SILL) * 0.5), NT_WIN_R);
  var open = smoothstep(soft, -soft, d);
  open *= smoothstep(NT_BAR, NT_BAR + soft, abs(y - NT_TRANSOM));
  return open;
}

/** directional moonlight let through both faces of the side wall to p (1 for anything outside the car bodies) */
fn nt_moonWindowVis(p: vec3f, moonDir: vec3f) -> f32 {
  let inside = abs(p.x) < NT_HALF_W + ${f(LIGHT_BOUNDARY_PAD)} && abs(p.z) < NT_END_Z && p.y < NT_CEIL + ${f(LIGHT_BOUNDARY_PAD)};
  if (!inside) { return 1.0; }
  if (p.y > NT_HEAD + 0.08) { return 0.0; }
  if (abs(moonDir.x) < 0.04 || moonDir.y <= 0.02) { return 0.0; }
  let s = sign(moonDir.x);
  let invMx = 1.0 / moonDir.x;
  var vis = 1.0;
  for (var w = 0; w < 2; w++) {
    let wx = select(NT_HALF_W, NT_OUTER_W, w == 1);
    let t = (s * wx - p.x) * invMx;
    if (t <= 0.0) { return 0.0; }
    let qy = p.y + moonDir.y * t;
    let qz = p.z + moonDir.z * t;
    vis *= nt_aperture(qz, qy, 0.012 + t * 0.014);
    if (vis <= 0.0) { return 0.0; }
    if (w == 0 && qy > NT_TRANSOM) { vis *= NT_ETCHED; }
  }
  return vis;
}

/**
 * Hardware-bilinear lookup into the shared 2048x256 silhouette atlas (R = Layer 0 near broadleafs & copses,
 * G = Layer 1 mid-distance pines & mixed woods) at live lateral distances layerX = (nearX, midX).
 */
fn nt_forestTransmittance(p: vec3f, moonDir: vec3f, travelLayers: vec4f, layerX: vec2f, forestTex: texture_2d<f32>, forestSmp: sampler) -> f32 {
  // When the moon shines dead-ahead down the open track corridor, rays do not cross the flanking treelines.
  if (abs(moonDir.x) < 1e-4) { return 1.0; }
  let side = sign(moonDir.x);
  let invMx = 1.0 / moonDir.x;
  let isRight = side > 0.0;
  var trans = 1.0;

  let t0 = (side * layerX.x - p.x) * invMx;
  if (t0 > 0.0) {
    let hy0 = p.y + t0 * moonDir.y - NT_GROUND_Y;
    if (hy0 > 0.0 && hy0 < NT_L0_H) {
      let u0 = (p.z + t0 * moonDir.z - travelLayers.x) / NT_L0_P + select(0.0, NT_L0_RPHASE, isRight);
      let occ0 = textureSampleLevel(forestTex, forestSmp, vec2f(u0, hy0 / NT_L0_H), 0.0).r;
      trans *= 1.0 - occ0 * NT_L0_W;
    }
  }
  let t1 = (side * layerX.y - p.x) * invMx;
  if (t1 > 0.0 && trans > 0.02) {
    let hy1 = p.y + t1 * moonDir.y - NT_GROUND_Y;
    if (hy1 > 0.0 && hy1 < NT_L1_H) {
      let u1 = (p.z + t1 * moonDir.z - travelLayers.y) / NT_L1_P + select(0.0, NT_L1_RPHASE, isRight);
      let occ1 = textureSampleLevel(forestTex, forestSmp, vec2f(u1, hy1 / NT_L1_H), 0.0).g;
      trans *= 1.0 - occ1 * NT_L1_W;
    }
  }
  return trans;
}

/** Henyey-Greenstein, forward-leaning, with a strong isotropic floor so broadside moon shafts stay luminous */
fn nt_phase(c: f32) -> f32 {
  let g = 0.42;
  let denom = 1.0 + g * g - 2.0 * g * c;
  let hg = (1.0 - g * g) / (denom * sqrt(denom));
  return 0.46 + 0.54 * hg;
}

/** one light's diffuse and specular at a surface */
fn nt_one(n: vec3f, v: vec3f, l: vec3f, irr: vec3f, alb: vec3f, spec: vec3f, gloss: f32) -> vec3f {
  let ndl = max(dot(n, l), 0.0);
  if (ndl <= 0.0) { return vec3f(0.0); }
  let h = normalize(l + v);
  let sp = pow(max(dot(n, h), 0.0), gloss) * (gloss + 8.0) * 0.04;
  return irr * ndl * (alb + spec * sp);
}

fn nt_point(p: vec3f, n: vec3f, v: vec3f, L: vec3f, col: vec3f, alb: vec3f, spec: vec3f, gloss: f32) -> vec3f {
  let d = L - p;
  let d2 = dot(d, d);
  return nt_one(n, v, d * inverseSqrt(max(d2, 1e-6)), col / (d2 + 0.12), alb, spec, gloss);
}

/** Canonical per-fixture key for any emissive shade or lantern point p in car-canonical space. */
fn nt_shadeLampKey(p: vec3f) -> vec3f {
  if (abs(p.z) > NT_END_Z) {
    return vec3f(sign(p.x), 4.0, sign(p.z));
  }
  let cz = nt_car(p.z);
  if (abs(cz.x) >= NT_CAR_HALF) {
    return vec3f(0.0, 3.0, sign(p.z) * NT_CAR_PITCH * 0.5);
  }
  let zc = cz.y * NT_CAR_PITCH;
  if (abs(p.x) < 0.5) {
    return vec3f(0.0, 1.0, zc + nt_bay(cz.x).y);
  }
  let pier = clamp(round(cz.x / NT_BAY), -4.0, 4.0) * NT_BAY;
  return vec3f(sign(p.x), 2.0, zc + pier);
}

/** all the light at a surface point: independently flickering cabin lamps, and directional moonlight through windows & foliage */
fn nt_lit(p: vec3f, n: vec3f, v: vec3f, alb: vec3f, spec: vec3f, gloss: f32, moon: vec4f, misc: vec4f, warmCol: vec3f, travelLayers: vec4f, layerX: vec2f, forestTex: texture_2d<f32>, forestSmp: sampler) -> vec3f {
  var col = vec3f(0.0);
  let cz = nt_car(p.z);
  let zl = cz.x;
  let zc = cz.y * NT_CAR_PITCH;
  let t = misc.x;
  let baseWarm = misc.y;
  let flkRange = misc.zw;
  let avgWarm = baseWarm * mix(flkRange.x, flkRange.y, 0.55);
  let inCar = abs(zl) < NT_CAR_HALF + 0.02 && abs(p.x) < NT_OUTER_W + 0.02 && p.y < NT_CEIL + 0.3;
  let onPlatform = abs(p.z) > NT_END_Z + NT_END_T - 0.02;
  if (inCar) {
    let b = nt_bay(zl);
    let maxC = (NT_BAYS - 1.0) * 0.5 * NT_BAY;
    for (var j = -1; j <= 1; j++) {
      let c = b.y + f32(j) * NT_BAY;
      if (abs(c) > maxC + 0.01) { continue; }
      let fade = smoothstep(NT_BAY * 1.5, NT_BAY * 1.05, abs(zl - c));
      if (fade <= 0.0) { continue; }
      // (the alabaster bowl sends most of its light down; the ceiling above it gets a soft share)
      let F = vec3f(0.0, NT_PENDANT_Y, zc + c);
      if (dot(n, F - p) <= 0.0) { continue; }
      let flk = nt_lampFlicker(vec3f(0.0, 1.0, zc + c), t, flkRange);
      let up = normalize(F - p).y;
      col += nt_point(p, n, v, F, warmCol * 2.2 * baseWarm * flk * fade * mix(0.3, 1.0, smoothstep(-0.25, 0.4, up)), alb, spec, gloss);
    }
    // the sconces on the two bracketing piers each side (smoothly faded so independent flicker never shows a bay seam)
    let pLo = floor(zl / NT_BAY);
    for (var pi = 0; pi <= 1; pi++) {
      let pIdx = pLo + f32(pi);
      if (pIdx < -4.0 || pIdx > 4.0) { continue; }
      let pier = pIdx * NT_BAY;
      let fade = smoothstep(NT_BAY, NT_BAY * 0.5, abs(zl - pier));
      if (fade <= 0.0) { continue; }
      for (var s = -1.0; s <= 1.0; s += 2.0) {
        let L = vec3f(s * NT_SCONCE_X, NT_SCONCE_Y, zc + pier);
        if (dot(n, L - p) <= 0.0) { continue; }
        let flk = nt_lampFlicker(vec3f(s, 2.0, zc + pier), t, flkRange);
        col += nt_point(p, n, v, L, warmCol * 0.45 * baseWarm * flk * fade, alb, spec, gloss);
      }
    }
    // the room's own bounce: warm from the lamps, a little more from below the ceiling
    col += alb * warmCol * (0.030 + 0.018 * (0.5 - 0.5 * n.y)) * avgWarm;
  } else if (onPlatform) {
    let endSign = sign(p.z);
    let e = endSign * (NT_END_Z + NT_END_T + NT_LANTERN_OUT);
    for (var s = -1.0; s <= 1.0; s += 2.0) {
      let flk = nt_lampFlicker(vec3f(s, 4.0, endSign), t, flkRange);
      col += nt_point(p, n, v, vec3f(s * NT_LANTERN_X, NT_LANTERN_Y, e), warmCol * 0.7 * baseWarm * flk, alb, spec, gloss);
    }
    col += alb * vec3f(0.014, 0.018, 0.034);
  } else if (abs(p.x) < NT_OUTER_W + 0.05 && p.y > -0.2) {
    // the gangway's one small lamp
    let g = sign(p.z) * NT_CAR_PITCH * 0.5;
    let flk = nt_lampFlicker(vec3f(0.0, 3.0, g), t, flkRange);
    col += nt_point(p, n, v, vec3f(0.0, NT_GANG_Y, g), warmCol * 0.5 * baseWarm * flk, alb, spec, gloss);
    col += alb * warmCol * 0.015 * baseWarm * flk;
  }
  // the night outside: a cool moonlit sky ambient on anything facing up and out
  col += alb * vec3f(0.008, 0.012, 0.024) * (0.5 + 0.5 * n.y);
  // directional moonlight through the windows, sliced and dappled by the passing trees & foliage
  let md = moon.xyz;
  if (moon.w > 0.0 && dot(n, md) > 0.0 && abs(md.x) >= 0.04 && md.y > 0.02) {
    let insideBody = abs(p.x) < NT_HALF_W + ${f(LIGHT_BOUNDARY_PAD)} && abs(p.z) < NT_END_Z && p.y < NT_CEIL + ${f(LIGHT_BOUNDARY_PAD)};
    var canHit = !insideBody;
    if (insideBody && p.y <= NT_HEAD + 0.08) {
      let s = sign(md.x);
      let tIn = (s * NT_HALF_W - p.x) / md.x;
      let qy = p.y + md.y * tIn;
      canHit = tIn > 0.0 && qy >= NT_SILL - 0.14 && qy <= NT_HEAD + 0.14;
    }
    if (canHit) {
      let winVis = nt_moonWindowVis(p, md);
      if (winVis > 0.0) {
        let treeVis = nt_forestTransmittance(p, md, travelLayers, layerX, forestTex, forestSmp);
        let vis = winVis * treeVis;
        if (vis > 0.0) {
          col += nt_one(n, v, md, NT_MOON * moon.w * vis, alb, spec, gloss);
        }
      }
    }
  }
  return col;
}

/** mahogany: a figured grain running along the longer way of the board */
fn nt_mahogany(p: vec3f, n: vec3f) -> vec3f {
  var along = p.z;
  var a1 = p.x;
  var a2 = p.y;
  if (abs(n.z) > 0.7) { along = p.x; a1 = p.z; }
  let g = nt_noise3(vec3f(along * 0.4, a1 * 14.0, a2 * 14.0));
  let fig = 0.5 + 0.5 * sin((a1 + a2) * 38.0 + g * 7.0 + nt_noise3(vec3f(along * 2.0, a2 * 3.0, a1 * 3.0)) * 3.0);
  let dark = vec3f(0.085, 0.028, 0.012);
  let light = vec3f(0.22, 0.085, 0.036);
  return mix(dark, light, 0.25 + 0.45 * fig * g + 0.3 * g);
}
`;
const helpers = wgsl(HELPERS);

/**
 * Every lit surface on the train: p and n in car-canonical space, the camera, q the part's own coordinates,
 * matId, moon (xyz car-local unit direction toward moon, w surface irradiance), misc (x time, y travelForest, z warm).
 */
const SURFACE = /* wgsl */ `
fn nt_surface(p: vec3f, nIn: vec3f, cam: vec3f, q: vec3f, matId: f32, moon: vec4f, misc: vec4f, warmCol: vec3f, travelLayers: vec4f, layerX: vec2f, forestTex: texture_2d<f32>, forestSmp: sampler) -> vec3f {
  let v = normalize(cam - p);
  var n = normalize(nIn);
  if (dot(n, v) < 0.0) { n = -n; }
  let m = i32(matId + 0.5);
  var alb = vec3f(0.2);
  var spec = vec3f(0.04);
  var gloss = 40.0;
  var emit = vec3f(0.0);
  let cz = nt_car(p.z);
  let b = nt_bay(cz.x);
  switch (m) {
    case 0: {
      // the side walls: panelled mahogany inside, the Pullman livery outside, varnished reveals between
      let ax = abs(p.x);
      if (ax < NT_HALF_W + 0.01) {
        alb = nt_mahogany(p, n);
        spec = vec3f(0.05);
        gloss = 70.0;
        let dz = b.x;
        // the skirting and the dado rail
        if (p.y < 0.12) { alb *= 0.45; }
        if (abs(p.y - (NT_SILL - 0.04)) < 0.025) { alb = vec3f(0.3, 0.16, 0.06); }
        // the piers between windows: an inlaid satinwood lozenge with ebony stringing
        let pz = dz - sign(dz) * NT_BAY * 0.5;
        let lz = abs(pz) / 0.09 + abs(p.y - 1.52) / 0.26;
        if (abs(dz) > NT_WIN_W * 0.5 + 0.08) {
          if (lz < 1.0) { alb = mix(vec3f(0.42, 0.25, 0.09), vec3f(0.5, 0.33, 0.13), nt_noise3(p * vec3f(3.0, 30.0, 30.0))); }
          if (abs(lz - 1.0) < 0.06) { alb = vec3f(0.02, 0.012, 0.008); }
        }
        // the frieze above the windows with its gilt line
        if (abs(p.y - 2.46) < 0.012) { alb = vec3f(0.2, 0.13, 0.04); spec = vec3f(0.9, 0.65, 0.3); gloss = 120.0; }
        // sunk panels in the dado, one each side of a bay
        let pd = nt_sdRoundRect(vec2f(abs(dz) - 0.55, p.y - 0.47), vec2f(0.45, 0.27), 0.04);
        if (abs(pd) < 0.012) { alb *= 0.5; }
      } else if (ax > NT_OUTER_W - 0.01) {
        // umber below the waist, cream round the windows, lined in gold
        alb = vec3f(0.055, 0.024, 0.012);
        if (p.y > NT_SILL - 0.1 && p.y < NT_HEAD + 0.12) { alb = vec3f(0.48, 0.39, 0.26); }
        if (abs(p.y - (NT_SILL - 0.1)) < 0.012 || abs(p.y - (NT_HEAD + 0.12)) < 0.012) { alb = vec3f(0.3, 0.2, 0.06); spec = vec3f(0.8, 0.6, 0.3); }
        spec = max(spec, vec3f(0.06));
        gloss = 90.0;
      } else {
        alb = nt_mahogany(p, n) * 1.15;
        spec = vec3f(0.05);
        gloss = 70.0;
      }
    }
    case 1: {
      alb = nt_mahogany(p, n);
      spec = vec3f(0.05);
      gloss = 70.0;
      if (abs(cz.x) > NT_CAR_HALF + 0.03 && abs(p.y) < 3.0 && abs(n.z) > 0.7) {
        // the end walls' outsides: umber enamel lined in gold at the waist and the eaves
        alb = vec3f(0.05, 0.022, 0.011);
        if (abs(p.y - (NT_SILL - 0.1)) < 0.012 || abs(p.y - 2.5) < 0.012) { alb = vec3f(0.3, 0.2, 0.06); spec = vec3f(0.8, 0.6, 0.3); }
        spec = max(spec, vec3f(0.06));
        gloss = 90.0;
      }
    }
    case 2: {
      // claret velvet, deep-buttoned: diamond tufts in the cushion's own frame, a soft sheen at grazing angles
      alb = vec3f(0.2, 0.016, 0.024);
      if (abs(n.y) < 0.6 && q.y > -0.3) {
        // deep buttoning on the backs: pleats along the diamonds' edges, a button at each corner
        let uv = vec2f(q.x, q.y) / 0.15;
        let r = vec2f(uv.x + uv.y, uv.x - uv.y) * 0.7071;
        let cell = fract(r + 0.5) - 0.5;
        let edge = 0.5 - max(abs(cell.x), abs(cell.y));
        alb *= 0.62 + 0.38 * smoothstep(0.0, 0.12, edge);
        let corner = fract(r) - 0.5;
        if (length(corner) < 0.06) { alb = vec3f(0.05, 0.004, 0.008); }
      }
      let rim = pow(1.0 - abs(dot(n, v)), 3.0);
      alb += vec3f(0.17, 0.035, 0.04) * rim;
      spec = vec3f(0.015);
      gloss = 12.0;
    }
    case 3: {
      // brass: its colour is in its reflection; a warm room and a dark night outside are what it reflects
      alb = vec3f(0.05, 0.035, 0.012);
      spec = vec3f(1.0, 0.74, 0.36);
      gloss = 110.0;
      let rr = reflect(-v, n);
      let env = mix(vec3f(0.012, 0.01, 0.012), warmCol * 0.32, smoothstep(-0.3, 0.7, rr.y));
      let avgWarm = misc.y * mix(misc.z, misc.w, 0.55);
      emit = spec * env * avgWarm * select(0.25, 1.0, abs(p.x) < NT_OUTER_W && abs(p.z) < NT_PLAT_Z1);
    }
    case 4: {
      // the ceiling: ivory paint, gilt lines at the bays' edges and round the clerestory, a faint stencilled lattice
      alb = vec3f(0.58, 0.5, 0.37);
      let edge = abs(abs(b.x) - NT_BAY * 0.5);
      if (edge < 0.018 || abs(abs(p.x) - NT_CLERE_X) < 0.03) { alb = vec3f(0.3, 0.2, 0.06); spec = vec3f(0.9, 0.68, 0.3); gloss = 90.0; }
      let lat = abs(fract((p.x + b.x) * 2.5) - 0.5) + abs(fract((p.x - b.x) * 2.5) - 0.5);
      alb *= 0.94 + 0.06 * smoothstep(0.0, 0.08, abs(lat - 0.5));
      if (abs(p.z) > NT_END_Z) { alb = vec3f(0.03, 0.025, 0.022); }
    }
    case 5: {
      // the clerestory's little lights: night-dark glass in gilt leading
      alb = vec3f(0.012, 0.02, 0.035);
      spec = vec3f(0.3);
      gloss = 160.0;
      let lead = abs(fract(cz.x / 0.38) - 0.5);
      if (lead > 0.46 || abs(p.y - (NT_CLERE_FOOT + NT_CEIL) * 0.5) > 0.19) { alb = vec3f(0.28, 0.19, 0.06); spec = vec3f(0.8, 0.6, 0.3); gloss = 80.0; }
    }
    case 6: {
      let inCar = abs(cz.x) < NT_CAR_HALF && abs(p.z) < NT_END_Z;
      if (inCar) {
        // the carpet: deep green, a gold-and-claret border along the aisle, small gold medallions
        alb = vec3f(0.018, 0.05, 0.03);
        let ax = abs(p.x);
        if (abs(ax - 0.74) < 0.05) { alb = vec3f(0.26, 0.16, 0.04); }
        if (abs(ax - 0.74) < 0.02) { alb = vec3f(0.14, 0.015, 0.02); }
        let mq = vec2f(fract(p.x / 0.5 + 0.5) - 0.5, fract(p.z / 0.5) - 0.5);
        let quat = min(length(mq - vec2f(0.12, 0.0)), min(length(mq + vec2f(0.12, 0.0)), min(length(mq - vec2f(0.0, 0.12)), length(mq + vec2f(0.0, 0.12)))));
        if (ax < 0.66 && quat < 0.07) { alb = mix(alb, vec3f(0.2, 0.13, 0.035), 0.8); }
        alb *= 0.85 + 0.15 * nt_noise3(p * 60.0);
        spec = vec3f(0.0);
        gloss = 4.0;
      } else if (abs(p.z) > NT_END_Z) {
        // the platforms: teak decking
        let seam = abs(fract(p.x / 0.11) - 0.5);
        alb = vec3f(0.17, 0.085, 0.035) * (0.8 + 0.3 * nt_noise3(vec3f(p.x * 9.0, 0.0, p.z * 0.8)));
        if (seam > 0.45) { alb *= 0.3; }
        spec = vec3f(0.04);
        gloss = 30.0;
      } else {
        // the gangways: chequer plate
        let cq = fract(vec2f(p.x + p.z, p.x - p.z) * 14.0);
        alb = vec3f(0.035, 0.034, 0.033) * (0.8 + 0.5 * step(0.8, max(cq.x, cq.y)));
        spec = vec3f(0.25);
        gloss = 40.0;
      }
    }
    case 7: {
      // linen antimacassars, with a lace edge
      alb = vec3f(0.46, 0.43, 0.37);
      let lace = nt_hash13(floor(q * 90.0));
      alb *= 0.9 + 0.1 * lace;
    }
    case 8: {
      // the gangway's leather bellows, folded every few centimetres
      let fold = 0.5 + 0.5 * sin(p.z * 42.0);
      alb = vec3f(0.03, 0.022, 0.016) * (0.5 + 0.8 * fold);
      spec = vec3f(0.06);
      gloss = 24.0;
    }
    case 9: {
      // the roof, ends and underframe: deep umber enamel
      alb = vec3f(0.03, 0.016, 0.01);
      spec = vec3f(0.05);
      gloss = 60.0;
    }
    case 10: {
      // cast iron
      alb = vec3f(0.018, 0.02, 0.022);
      spec = vec3f(0.08);
      gloss = 30.0;
    }
    case 11: {
      // old-gold silk damask drapes, in folds
      let fold = 0.5 + 0.5 * sin(q.z * 70.0 + q.x * 70.0);
      alb = vec3f(0.3, 0.19, 0.06) * (0.55 + 0.55 * fold);
      let dam = nt_noise3(q * vec3f(25.0, 12.0, 25.0));
      alb *= 0.88 + 0.12 * step(0.55, dam);
      spec = vec3f(0.12, 0.09, 0.04);
      gloss = 18.0;
    }
    default: {}
  }
  return nt_lit(p, n, v, alb, spec, gloss, moon, misc, warmCol, travelLayers, layerX, forestTex, forestSmp) + emit;
}
`;
// Textured props use the same lighting function as the carriage mesh.
const BOOK_LIGHT = `
fn nt_bookLight(p: vec3f, n: vec3f, v: vec3f, alb: vec3f, foil: f32, moon: vec4f, misc: vec4f, warmCol: vec3f, travelLayers: vec4f, layerX: vec2f, forestTex: texture_2d<f32>, forestSmp: sampler) -> vec3f {
  return nt_lit(p, n, v, alb, mix(vec3f(0.025), vec3f(0.95, 0.73, 0.32), foil), mix(28.0, 85.0, foil), moon, misc, warmCol, travelLayers, layerX, forestTex, forestSmp);
}
`;
export const bookLightFn = trainShader(BOOK_LIGHT, [helpers]);
export const surfaceFn = trainShader(SURFACE, [helpers]);

/**
 * The volumetric moon shafts: ro the eye, pw where the view ray leaves this car's haze box (back face), tScene the
 * scene depth distance, px the pixel, moon (xyz car-local direction toward moon, w volume brightness), q (x max steps,
 * y frame, z haze density, w elapsed), travelLayers (wrapped travel for layers 0, 1, 2), layerX (near/mid distance),
 * carZ canonical car offset.
 */
const VOLUME = /* wgsl */ `
fn nt_volume(ro: vec3f, pw: vec3f, tScene: f32, px: vec2f, moon: vec4f, q: vec4f, travelLayers: vec4f, layerX: vec2f, carZ: f32, forestTex: texture_2d<f32>, forestSmp: sampler) -> vec3f {
  let maxSteps = i32(q.x);
  let md = moon.xyz;
  if (maxSteps <= 0 || moon.w <= 0.0 || abs(md.x) < 0.05 || md.y <= 0.02) { return vec3f(0.0); }
  let NT_VOL_TOP = NT_HEAD + 0.08;
  let NT_VOL_MAX_T = 26.0;
  let toP = pw - ro;
  let tBack = length(toP);
  let rd = toP / max(tBack, 1e-5);
  // Slab test against this car's lower illuminated volume (ceiling/clerestory skip out immediately).
  let lo = vec3f(-NT_HALF_W, 0.0, carZ - NT_CAR_HALF);
  let hi = vec3f(NT_HALF_W, NT_VOL_TOP, carZ + NT_CAR_HALF);
  let rds = select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
  let inv = 1.0 / rds;
  let t0 = (lo - ro) * inv;
  let t1 = (hi - ro) * inv;
  let tn = max(max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z)), 0.0);
  let tf = min(min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z)), min(tScene, tn + NT_VOL_MAX_T));
  let seg = tf - tn;
  if (seg <= 1e-4) { return vec3f(0.0); }

  let pj = px + q.y * 5.588238;
  let j = fract(52.9829189 * fract(dot(pj, vec2f(0.06711056, 0.00583715))));
  let s = sign(md.x);
  let invMx = 1.0 / md.x;
  let phase = nt_phase(dot(rd, md));
  let n = clamp(i32(ceil(seg * 1.25)), 12, maxSteps);
  let dt = seg / f32(n);

  var acc = 0.0;
  for (var i = 0; i < n; i++) {
    let t = tn + (f32(i) + j) * dt;
    let p = ro + rd * t;
    // Fast inner-wall vertical window check before 2-plane aperture & silhouette atlas lookup.
    let tIn = (s * NT_HALF_W - p.x) * invMx;
    if (tIn <= 0.0) { continue; }
    let qy = p.y + md.y * tIn;
    if (qy < NT_SILL - 0.08 || qy > NT_HEAD + 0.08) { continue; }
    let winVis = nt_moonWindowVis(p, md);
    if (winVis <= 0.0) { continue; }
    let treeVis = nt_forestTransmittance(p, md, travelLayers, layerX, forestTex, forestSmp);
    if (treeVis <= 0.01) { continue; }
    let drift = 0.68 + 0.32 * nt_noise3(p * 0.75 + vec3f(q.w * 0.06, q.w * 0.025, 0.0));
    let crossFade = 1.0 - 0.18 * smoothstep(0.0, 3.8, s * NT_HALF_W - p.x);
    let distFade = exp(-t * 0.045);
    acc += winVis * treeVis * drift * crossFade * distFade * dt;
  }
  return NT_MOON * moon.w * phase * acc * q.z;
}
`;
export const volumeFn = trainShader(VOLUME, [helpers]);

/**
 * The moonlit night ground under and beside the line: curves ballast, sleepers, and steel rails along the exact same
 * circular arc (trackCurve = (curvature, anchorZ)) as the articulated cars and silhouette forest, with controllable
 * terrain light (terrainOpt.x), unified horizon mist (terrainOpt.y), and warm carriage window spill (terrainOpt.z).
 */
const GROUND = /* wgsl */ `
fn nt_ground(p: vec3f, cam: vec3f, moon: vec4f, travel: f32, trackCurve: vec2f, terrainOpt: vec4f, warmCol: vec3f, treeVis: f32) -> vec3f {
  // Transform world (p.x, p.z) into curved-track (lat, arcZ) without float32 cancellation near curvature = 0.
  let k = trackCurve.x;
  let anchorZ = trackCurve.y;
  let dz = p.z - anchorZ;
  let kx = 1.0 + k * p.x;
  let kz = k * dz;
  let rad = sqrt(kx * kx + kz * kz);
  let lat = (p.x * (2.0 + k * p.x) + k * dz * dz) / (rad + 1.0);
  var arcZ = p.z;
  if (abs(k) > 1e-4) {
    arcZ = anchorZ - atan2(-kz, max(kx, 1e-4)) / k;
  }

  let terrainLight = terrainOpt.x;
  let terrainMist = terrainOpt.y;
  let windowSpill = terrainOpt.z;

  // (the ground's pattern is periodic over 520 m: travel arrives wrapped, so it never loses precision)
  let P = 520.0;
  let ang = (arcZ - travel) / P * 6.2831853;
  let R = P / 6.2831853;
  let c = vec3f(lat, R * cos(ang), R * sin(ang));
  let ax = abs(lat);
  var alb = vec3f(0.020, 0.034, 0.024) * (0.55 + 0.9 * nt_noise3(c * vec3f(0.32, 0.08, 0.08)));
  var spec = vec3f(0.025);
  var gloss = 22.0;
  if (ax < 3.4) {
    // ballast embankment, streaked by the train's speed
    let verge = 1.0 - smoothstep(2.5, 3.4, ax);
    let ballast = vec3f(0.036, 0.035, 0.033) * (0.55 + 0.85 * nt_noise3(c * vec3f(9.0, 0.6, 0.6)));
    alb = mix(alb, ballast, verge);
    if (ax < 1.7) {
      let sleeper = smoothstep(0.42, 0.5, abs(fract((arcZ - travel) / 0.68) - 0.5));
      alb = mix(alb, vec3f(0.046, 0.028, 0.018), sleeper);
    }
    if (abs(ax - 0.95) < 0.042) { alb = vec3f(0.14, 0.16, 0.19); spec = vec3f(0.75, 0.85, 1.0); gloss = 95.0; }
  }
  let n = vec3f(0.0, 1.0, 0.0);
  let v = normalize(cam - p);
  let dist = length(p.xz - cam.xz);
  // Subtle nocturnal sky fill + controllable moonlit terrain irradiance (0% = pitch dark, 100% = moody night, 300% = vivid silver meadow)
  var col = alb * vec3f(0.105, 0.155, 0.255) * (0.08 + 0.92 * terrainLight);
  let md = moon.xyz;
  if (md.y > 0.02 && terrainLight > 0.001) {
    let moonGroundIrr = (0.72 + 0.42 * moon.w) * terrainLight * treeVis;
    col += nt_one(n, v, md, NT_MOON * moonGroundIrr, alb, spec, gloss);
  }
  // Soft warm carriage window pools spilling onto the gravel ballast & verge beside the 3 cars
  if (windowSpill > 0.001 && abs(arcZ) < NT_END_Z + 1.5 && ax > 1.55 && ax < 14.0) {
    let cz = nt_car(arcZ);
    if (abs(cz.x) < NT_CAR_HALF) {
      let b = nt_bay(cz.x);
      let bayPool = 1.0 - smoothstep(NT_WIN_W * 0.15, NT_WIN_W * 0.72, abs(b.x));
      let latFall = exp(-(ax - 1.55) * 0.34) * smoothstep(1.55, 2.25, ax);
      col += alb * warmCol * (0.55 + 0.65 * bayPool) * latFall * windowSpill * 2.4;
    }
  }
  // Unified horizon mist shared with instanced forest silhouettes & distant forested ridge
  let fogCol = vec3f(0.0035, 0.0060, 0.0135) * (0.15 + terrainMist * 1.85);
  let fogAmt = smoothstep(32.0, 240.0, dist) * (0.20 + 0.75 * terrainMist);
  col = mix(col, fogCol, fogAmt);
  let horizonEnd = mix(vec3f(0.0007, 0.0010, 0.0018), fogCol, 0.20 + 0.75 * terrainMist);
  return mix(col, horizonEnd, smoothstep(220.0, 355.0, dist));
}
`;
const groundHelper = wgsl(GROUND);
export const groundFn = trainShader(GROUND, [helpers]);

/**
 * Exact shadowed ground color matching `nt_ground(..., treeVis = 0)` so direct mip-blurred tree shadow cutouts blend
 * seamlessly over textured grass, gravel ballast, sleepers, rails, and warm carriage window spill with zero extra passes.
 */
const GROUND_SHADOW = /* wgsl */ `
fn nt_groundShadow(p: vec3f, cam: vec3f, travel: f32, trackCurve: vec2f, terrainOpt: vec4f, warmCol: vec3f) -> vec3f {
  return nt_ground(p, cam, vec4f(0.0), travel, trackCurve, terrainOpt, warmCol, 0.0);
}
`;
export const groundShadowFn = trainShader(GROUND_SHADOW, [helpers, groundHelper]);

/** the sky: a deep moonlit indigo night, stars, a luminous full moon at live `moonSky`, and dark valley ridges */
const SKY = /* wgsl */ `
fn nt_sky(dIn: vec3f, t: f32, moonSky: vec3f) -> vec3f {
  let d = normalize(dIn);
  var col = mix(vec3f(0.011, 0.018, 0.038), vec3f(0.002, 0.004, 0.011), smoothstep(0.0, 0.6, d.y));
  // stars
  let cell = floor(d * 260.0);
  let h = nt_hash13(cell);
  if (h > 0.9965 && d.y > 0.02) {
    let tw = 0.6 + 0.4 * sin(t * (1.0 + h * 3.0) + h * 80.0);
    let center = (cell + 0.5) / 260.0;
    let star = smoothstep(0.0035, 0.0, length(d - normalize(center)));
    col += vec3f(0.8, 0.86, 1.0) * star * tw * (h - 0.9965) * 900.0;
  }
  // the full moon, at live elevation moonSky, with a silver atmospheric corona
  let md = dot(d, moonSky);
  col += vec3f(0.028, 0.042, 0.072) * pow(max(md, 0.0), 6.0);
  col += vec3f(0.11, 0.145, 0.21) * pow(max(md, 0.0), 32.0);
  let disc = smoothstep(0.99935, 0.99962, md);
  if (disc > 0.0) {
    let maria = 0.84 + 0.16 * nt_noise3(d * 55.0);
    col = mix(col, vec3f(1.95, 2.0, 2.1) * maria, disc);
  }
  // distant rolling hills silhouetted against the moonlit mist
  let az = atan2(d.z, d.x);
  let hill = 0.022 + 0.042 * nt_noise3(vec3f(az * 2.2, 0.0, 0.0)) + 0.018 * nt_noise3(vec3f(az * 9.0, 3.0, 0.0));
  if (d.y < hill) { col = vec3f(0.0025, 0.004, 0.009); }
  return col;
}
`;
export const skyFn = trainShader(SKY, [helpers]);

/** Emissive glass shade / lantern glow with exact per-fixture independent flicker matching nt_lit. */
const SHADE_EMIT = /* wgsl */ `
fn nt_shadeEmit(p: vec3f, gain: f32, warmCol: vec3f, misc: vec4f) -> vec3f {
  let key = nt_shadeLampKey(p);
  let flk = nt_lampFlicker(key, misc.x, misc.zw);
  return warmCol * gain * misc.y * flk;
}
`;
export const shadeEmitFn = trainShader(SHADE_EMIT, [helpers]);

/** Per-pendant billboard halo brightness matching that pendant's exact independent flicker. */
const HALO_FLICKER = /* wgsl */ `
fn nt_haloFlicker(key: vec3f, misc: vec4f) -> f32 {
  return misc.y * nt_lampFlicker(key, misc.x, misc.zw);
}
`;
export const haloFlickerFn = trainShader(HALO_FLICKER, [helpers]);

/** the WGSL as written (for checking it outside a browser) */
export const WGSL = { HELPERS, BOOK_LIGHT, SURFACE, VOLUME, GROUND, GROUND_SHADOW, SKY, SHADE_EMIT, HALO_FLICKER };

/** wgslFn's calls take one object of inputs; this keeps the call sites readable */
export type NodeCall = (args: Record<string, unknown>) => ReturnType<typeof vec3>;
