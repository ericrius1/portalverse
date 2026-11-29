/**
 * The Lamplight Limited's light, in WGSL, wired into Three.js node materials with `wgslFn`.
 *
 *   nt_windowVis  how much of a trackside lamp reaches a point inside the cars: the segment to the lamp must pass a
 *                 window's opening at both faces of the wall (the CPU twin is `windowVis` in layout.ts)
 *   nt_surface    every interior surface's light: the pendant and sconce lamps (warm), and the passing lamps
 *                 through the windows (cool), each with a little specular, so their window-shaped pools and glints
 *                 sweep across the benches, the floor and the brass as they go by
 *   nt_volume     the haze's glow, after Eric's Resonance Hall (worlds/eric-resonance-hall/shaders/post.wgsl
 *                 `moonShafts` and `fireInScatter`): the view ray is cut at the scene's depth, marched with an
 *                 interleaved-gradient jitter, and at each sample every nearby lamp's light is let through the windows
 *                 by the same analytic test as the moon's through his panes, weighted by a Henyey-Greenstein phase;
 *                 the warm lamps' glow is his closed-form point-light integral. Moving lamps make the shafts sweep.
 */
import { wgsl, wgslFn, type vec3 } from 'three/tsl';
import { BAY, BAYS, BELLOWS, BODY, CAR_LEN, CAR_PITCH, DOOR, END_T, END_Z, ETCHED, GANGWAY, GROUND_Y, LAMP, LIGHT_BOUNDARY_PAD, PLATFORM, WINDOW } from './layout';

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
const NT_LAMP_X: f32 = ${f(LAMP.x)};
const NT_LAMP_Y: f32 = ${f(LAMP.y)};
const NT_LAMP_S: f32 = ${f(LAMP.spacing)};
const NT_GROUND_Y: f32 = ${f(GROUND_Y)};
const NT_PENDANT_Y: f32 = ${f(LIGHTS.pendant.y)};
const NT_SCONCE_X: f32 = ${f(LIGHTS.sconce.x)};
const NT_SCONCE_Y: f32 = ${f(LIGHTS.sconce.y)};
const NT_GANG_Y: f32 = ${f(LIGHTS.gangway.y)};
const NT_LANTERN_X: f32 = ${f(LIGHTS.lantern.x)};
const NT_LANTERN_Y: f32 = ${f(LIGHTS.lantern.y)};
const NT_LANTERN_OUT: f32 = ${f(LIGHTS.lantern.out)};

// the lamps' colours: the cabin's are gas-mantle warm, the trackside arc lamps a pale cool white
const NT_WARM: vec3f = vec3f(1.0, 0.70, 0.42);
const NT_ARC: vec3f = vec3f(0.80, 0.90, 1.0);

fn nt_hash13(pin: vec3f) -> f32 {
  var p3 = fract(pin * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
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

/** a lamp at L's light let through the windows to p (1 for anything outside the car bodies) */
fn nt_windowVis(p: vec3f, L: vec3f) -> f32 {
  let inside = abs(p.x) < NT_HALF_W + ${f(LIGHT_BOUNDARY_PAD)} && abs(p.z) < NT_END_Z && p.y < NT_CEIL + ${f(LIGHT_BOUNDARY_PAD)};
  if (!inside) { return 1.0; }
  // Lamps stand at 3.9 m above the 2.18 m window head, so light through the windows slopes strictly downward.
  if (p.y > NT_HEAD + 0.12) { return 0.0; }
  let s = sign(L.x);
  var vis = 1.0;
  for (var w = 0; w < 2; w++) {
    let wx = select(NT_HALF_W, NT_OUTER_W, w == 1);
    let t = (s * wx - p.x) / (L.x - p.x);
    let q = p + (L - p) * t;
    let dist = length(q - p);
    vis *= nt_aperture(q.z, q.y, 0.01 + dist * 0.012);
    if (vis <= 0.0) { return 0.0; }
    // (the etched top light lets less by than the clear pane below the transom)
    if (w == 0 && q.y > NT_TRANSOM) { vis *= NT_ETCHED; }
  }
  return vis;
}

/** Henyey-Greenstein, forward-leaning, with an isotropic floor (1 = isotropic) */
fn nt_phase(c: f32) -> f32 {
  let g = 0.45;
  let denom = 1.0 + g * g - 2.0 * g * c;
  let hg = (1.0 - g * g) / (denom * sqrt(denom));
  return 0.3 + 0.7 * hg;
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

/** all the light at a surface point: the cabin's lamps where it's inside, the passing lamps through the windows */
fn nt_lit(p: vec3f, n: vec3f, v: vec3f, alb: vec3f, spec: vec3f, gloss: f32, lamps: vec4f) -> vec3f {
  var col = vec3f(0.0);
  let cz = nt_car(p.z);
  let zl = cz.x;
  let zc = cz.y * NT_CAR_PITCH;
  let warm = lamps.w;
  let inCar = abs(zl) < NT_CAR_HALF + 0.02 && abs(p.x) < NT_OUTER_W + 0.02 && p.y < NT_CEIL + 0.3;
  let onPlatform = abs(p.z) > NT_END_Z + NT_END_T - 0.02;
  if (inCar) {
    let b = nt_bay(zl);
    for (var j = -1; j <= 1; j++) {
      let c = clamp(b.y + f32(j) * NT_BAY, -(NT_BAYS - 1.0) * 0.5 * NT_BAY, (NT_BAYS - 1.0) * 0.5 * NT_BAY);
      // (the alabaster bowl sends most of its light down; the ceiling above it gets a soft share)
      let F = vec3f(0.0, NT_PENDANT_Y, zc + c);
      let up = normalize(F - p).y;
      col += nt_point(p, n, v, F, NT_WARM * 2.2 * warm * mix(0.3, 1.0, smoothstep(-0.25, 0.4, up)), alb, spec, gloss);
    }
    // the sconces on the piers each side
    let pier = clamp(round(zl / NT_BAY), -4.0, 4.0) * NT_BAY;
    for (var s = -1.0; s <= 1.0; s += 2.0) {
      col += nt_point(p, n, v, vec3f(s * NT_SCONCE_X, NT_SCONCE_Y, zc + pier), NT_WARM * 0.45 * warm, alb, spec, gloss);
    }
    // the room's own bounce: warm from the lamps, a little more from below the ceiling
    col += alb * NT_WARM * (0.032 + 0.02 * (0.5 - 0.5 * n.y)) * warm;
  } else if (onPlatform) {
    let e = sign(p.z) * (NT_END_Z + NT_END_T + NT_LANTERN_OUT);
    for (var s = -1.0; s <= 1.0; s += 2.0) {
      col += nt_point(p, n, v, vec3f(s * NT_LANTERN_X, NT_LANTERN_Y, e), NT_WARM * 0.7 * warm, alb, spec, gloss);
    }
    col += alb * vec3f(0.012, 0.016, 0.03);
  } else if (abs(p.x) < NT_OUTER_W + 0.05 && p.y > -0.2) {
    // the gangway's one small lamp
    let g = sign(p.z) * NT_CAR_PITCH * 0.5;
    col += nt_point(p, n, v, vec3f(0.0, NT_GANG_Y, g), NT_WARM * 0.5 * warm, alb, spec, gloss);
    col += alb * NT_WARM * 0.015 * warm;
  }
  // the night outside: a faint cool sky light on anything facing up and out
  col += alb * vec3f(0.006, 0.009, 0.018) * (0.5 + 0.5 * n.y);
  // the trackside lamps, through the windows (cull backfaces, ceiling and out-of-window y before nt_windowVis)
  let insideBody = abs(p.x) < NT_HALF_W + ${f(LIGHT_BOUNDARY_PAD)} && abs(p.z) < NT_END_Z && p.y < NT_CEIL + ${f(LIGHT_BOUNDARY_PAD)};
  if (!insideBody || p.y <= NT_HEAD + 0.12) {
    for (var side = -1.0; side <= 1.0; side += 2.0) {
      if (insideBody) {
        let tIn = (NT_HALF_W - side * p.x) / (NT_LAMP_X - side * p.x);
        let qy = p.y + (NT_LAMP_Y - p.y) * tIn;
        if (qy < NT_SILL - 0.14 || qy > NT_HEAD + 0.14) { continue; }
      }
      let phase = select(lamps.y, lamps.x, side > 0.0);
      let k0 = floor((p.z - phase) / NT_LAMP_S);
      for (var j = 0; j < 2; j++) {
        let L = vec3f(side * NT_LAMP_X, NT_LAMP_Y, phase + (k0 + f32(j)) * NT_LAMP_S);
        let d = L - p;
        if (dot(n, d) <= 0.0) { continue; }
        let d2 = dot(d, d);
        if (insideBody && d2 > 625.0) { continue; }
        let vis = nt_windowVis(p, L);
        if (vis > 0.0) {
          col += nt_one(n, v, d * inverseSqrt(d2), NT_ARC * lamps.z * vis / (d2 + 1.0), alb, spec, gloss);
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
 * Every lit surface on the train: p and n in room space, the camera, q the part's own coordinates (the velvet's
 * tufting is laid out in them), the material, lamps (x, y the two sides' lamp phases, z their intensity, w the
 * cabin's), misc (x the time).
 */
const SURFACE = /* wgsl */ `
fn nt_surface(p: vec3f, nIn: vec3f, cam: vec3f, q: vec3f, matId: f32, lamps: vec4f, misc: vec4f) -> vec3f {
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
      let env = mix(vec3f(0.012, 0.01, 0.012), vec3f(0.34, 0.22, 0.11), smoothstep(-0.3, 0.7, rr.y));
      emit = spec * env * lamps.w * select(0.25, 1.0, abs(p.x) < NT_OUTER_W && abs(p.z) < NT_PLAT_Z1);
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
  return nt_lit(p, n, v, alb, spec, gloss, lamps) + emit;
}
`;
export const surfaceFn = wgslFn(SURFACE, [helpers]);

/**
 * The haze: ro the eye, pw where the view ray leaves the haze's box (its back face), tScene how far the ray gets
 * before the scene's depth stops it, px the pixel, lamps as nt_surface's, q (x max steps per lamp slab, y frame,
 * z density, w time).
 *
 * Lamps stand at 3.9 m above the 2.18 m window head, so their shafts stay strictly below y = NT_HEAD + 0.12 and
 * within ~13.5 m along Z of each passing lamp. Intersecting the ray with that lower box and with each overlapping
 * lamp's Z-slab concentrates all steps inside illuminated air (zero steps in ceiling/clerestory pixels or dark
 * inter-lamp gaps) and gates 3D smoke noise strictly on visible samples. Pendant halos are drawn separately as
 * instanced additive sprites instead of 48 atan() calls per pixel.
 */
const VOLUME = /* wgsl */ `
fn nt_volume(ro: vec3f, pw: vec3f, tScene: f32, px: vec2f, lamps: vec4f, q: vec4f, carZ: f32) -> vec3f {
  let maxPerLamp = i32(q.x);
  if (maxPerLamp <= 0) { return vec3f(0.0); }
  let NT_VOL_TOP = NT_HEAD + 0.12;
  let NT_VOL_MAX_T = 42.0;
  let NT_LAMP_R = 13.5;
  let toP = pw - ro;
  let tBack = length(toP);
  let rd = toP / max(tBack, 1e-5);
  // Slab test against this car's illuminated lower volume (ceiling/clerestory skip out immediately).
  let lo = vec3f(-NT_HALF_W, 0.0, carZ - NT_CAR_HALF);
  let hi = vec3f(NT_HALF_W, NT_VOL_TOP, carZ + NT_CAR_HALF);
  let rds = select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
  let inv = 1.0 / rds;
  let t0 = (lo - ro) * inv;
  let t1 = (hi - ro) * inv;
  let tn = max(max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z)), 0.0);
  let tf = min(min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z)), min(tScene, tn + NT_VOL_MAX_T));
  if (tf <= tn) { return vec3f(0.0); }

  let pj = px + q.y * 5.588238;
  let j = fract(52.9829189 * fract(dot(pj, vec2f(0.06711056, 0.00583715))));
  let zA = ro.z + rd.z * tn;
  let zB = ro.z + rd.z * tf;
  let zMin = min(zA, zB);
  let zMax = max(zA, zB);
  let useZSlab = abs(rd.z) > 1e-4;
  let invRdZ = select(0.0, 1.0 / rd.z, useZSlab);

  var acc = 0.0;
  for (var side = -1.0; side <= 1.0; side += 2.0) {
    let phase = select(lamps.y, lamps.x, side > 0.0);
    let k0 = i32(ceil((zMin - NT_LAMP_R - phase) / NT_LAMP_S));
    let k1 = min(i32(floor((zMax + NT_LAMP_R - phase) / NT_LAMP_S)), k0 + 2);
    for (var k = k0; k <= k1; k++) {
      let lz = phase + f32(k) * NT_LAMP_S;
      var sa = tn;
      var sb = tf;
      if (useZSlab) {
        let tZa = (lz - NT_LAMP_R - ro.z) * invRdZ;
        let tZb = (lz + NT_LAMP_R - ro.z) * invRdZ;
        sa = max(tn, min(tZa, tZb));
        sb = min(tf, max(tZa, tZb));
      } else if (abs(ro.z - lz) >= NT_LAMP_R) {
        continue;
      }
      let seg = sb - sa;
      if (seg <= 1e-4) { continue; }
      let L = vec3f(side * NT_LAMP_X, NT_LAMP_Y, lz);
      // Adaptive step count concentrated inside this lamp's lit Z-slab (min 8 steps keeps close shafts smooth).
      let n = clamp(i32(ceil(seg * 1.3)), 8, maxPerLamp);
      let dt = seg / f32(n);
      for (var i = 0; i < n; i++) {
        let t = sa + (f32(i) + j) * dt;
        let p = ro + rd * t;
        // Fast inner-wall vertical window check before calling full 2-plane nt_windowVis.
        let tIn = (NT_HALF_W - side * p.x) / (NT_LAMP_X - side * p.x);
        let qy = p.y + (NT_LAMP_Y - p.y) * tIn;
        if (qy < NT_SILL - 0.12 || qy > NT_HEAD + 0.12) { continue; }
        let vis = nt_windowVis(p, L);
        if (vis > 0.0) {
          let d = L - p;
          let d2 = dot(d, d);
          let fade = 1.0 - smoothstep(NT_LAMP_R - 2.5, NT_LAMP_R, abs(d.z));
          let drift = 0.6 + 0.4 * nt_noise3(p * 0.8 + vec3f(q.w * 0.07, q.w * 0.03, 0.0));
          acc += vis * fade * drift * nt_phase(dot(rd, d * inverseSqrt(d2))) / (d2 + 1.0) * dt;
        }
      }
    }
  }
  return NT_ARC * lamps.z * acc * q.z;
}
`;
export const volumeFn = wgslFn(VOLUME, [helpers]);

/** the night ground under and beside the line, scrolling past; lit by the passing lamps */
const GROUND = /* wgsl */ `
fn nt_ground(p: vec3f, cam: vec3f, lamps: vec4f, travel: f32) -> vec3f {
  // (the ground's pattern is periodic over 520 m: travel arrives wrapped, so it never loses precision)
  let P = 520.0;
  let ang = (p.z - travel) / P * 6.2831853;
  let R = P / 6.2831853;
  let c = vec3f(p.x, R * cos(ang), R * sin(ang));
  let ax = abs(p.x);
  var alb = vec3f(0.012, 0.02, 0.012) * (0.6 + 0.8 * nt_noise3(c * vec3f(0.35, 0.08, 0.08)));
  if (ax < 3.0) {
    // ballast, streaked by the speed
    alb = vec3f(0.024, 0.022, 0.02) * (0.5 + 0.9 * nt_noise3(c * vec3f(9.0, 0.6, 0.6)));
    if (ax < 1.7) {
      let sleeper = smoothstep(0.42, 0.5, abs(fract((p.z - travel) / 0.68) - 0.5));
      alb = mix(alb, vec3f(0.035, 0.022, 0.014), sleeper);
    }
    if (abs(ax - 0.95) < 0.04) { alb = vec3f(0.09, 0.09, 0.1); }
  }
  let n = vec3f(0.0, 1.0, 0.0);
  let v = normalize(cam - p);
  var col = alb * vec3f(0.01, 0.014, 0.03);
  for (var side = -1.0; side <= 1.0; side += 2.0) {
    let phase = select(lamps.y, lamps.x, side > 0.0);
    let k0 = floor((p.z - phase) / NT_LAMP_S);
    for (var j = 0; j < 2; j++) {
      let L = vec3f(side * NT_LAMP_X, NT_LAMP_Y, phase + (k0 + f32(j)) * NT_LAMP_S);
      col += nt_point(p, n, v, L, NT_ARC * lamps.z, alb, vec3f(0.02), 20.0);
    }
  }
  // fading into the dark far off, toward the hills' colour
  let fade = smoothstep(60.0, 260.0, length(p.xz - cam.xz));
  return mix(col, vec3f(0.0015, 0.0022, 0.005), fade);
}
`;
export const groundFn = wgslFn(GROUND, [helpers]);

/** the sky: a deep blue night, stars, a low moon, a line of dark hills */
const SKY = /* wgsl */ `
fn nt_sky(dIn: vec3f, t: f32) -> vec3f {
  let d = normalize(dIn);
  var col = mix(vec3f(0.006, 0.01, 0.024), vec3f(0.0012, 0.0022, 0.007), smoothstep(0.0, 0.6, d.y));
  // stars
  let cell = floor(d * 260.0);
  let h = nt_hash13(cell);
  if (h > 0.9965 && d.y > 0.02) {
    let tw = 0.6 + 0.4 * sin(t * (1.0 + h * 3.0) + h * 80.0);
    let center = (cell + 0.5) / 260.0;
    let star = smoothstep(0.0035, 0.0, length(d - normalize(center)));
    col += vec3f(0.8, 0.85, 1.0) * star * tw * (h - 0.9965) * 900.0;
  }
  // the moon, low ahead on the left, and its glow
  let moon = normalize(vec3f(-0.55, 0.3, -0.78));
  let md = dot(d, moon);
  col += vec3f(0.06, 0.075, 0.11) * pow(max(md, 0.0), 24.0);
  col += vec3f(1.6, 1.62, 1.55) * smoothstep(0.99955, 0.99975, md);
  // the hills
  let az = atan2(d.z, d.x);
  let hill = 0.025 + 0.04 * nt_noise3(vec3f(az * 2.2, 0.0, 0.0)) + 0.018 * nt_noise3(vec3f(az * 9.0, 3.0, 0.0));
  if (d.y < hill) { col = vec3f(0.0015, 0.0022, 0.005); }
  return col;
}
`;
export const skyFn = wgslFn(SKY, [helpers]);

/** the WGSL as written (for checking it outside a browser) */
export const WGSL = { HELPERS, SURFACE, VOLUME, GROUND, SKY };

/** wgslFn's calls take one object of inputs; this keeps the call sites readable */
export type NodeCall = (args: Record<string, unknown>) => ReturnType<typeof vec3>;
