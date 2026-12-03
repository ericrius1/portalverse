// The Resonance Hall's shared pieces: its globals (renderer.ts fills them per view), noise, the two lights (the fire in
// the hearth, with its shadow map, and the moon through the east windows, whose panes cut its light into shafts), the
// fill, and the surface response every draw shares. The hall's fixed numbers (its size, the hearth, the windows) are
// ../layout.ts's: keep the two together.
#include "weft/frame"

struct Globals {
  fire: vec4f,          // xyz the fire's heart, w its strength (0.15 a few embers .. 1.4 a blaze)
  fireColor: vec4f,     // rgb its light (linear, scene-referred), w this frame's flicker (0..1)
  moonDir: vec4f,       // xyz toward the moon, w frost on the glass (0..1)
  moonColor: vec4f,     // rgb the moonlight, w the time (s)
  ambient: vec4f,       // rgb the hall's fill, w how hot the air is (0 freezing .. 1 hot)
  vp: vec4f,            // this view's viewport in the target (px): x, y, w, h
  shadowVP: mat4x4f,    // the fire's shadow camera
  waves: vec4f,         // y the visible wave speed (m/s), also used for pulses on the acoustic paths
  listener: vec4f,      // xyz the listener's ears, w the paths shown (0/1)
  source: vec4f,        // xyz the piano's soundboard, w unused
  heat: vec4f,          // x heat shimmer, y haze density, z cold sparkle, w white balance (-1 cool .. 1 warm)
  pipes: vec4f,         // xyz the three pipes' frequencies (Hz), w their level (0..1)
  dial: vec4f,          // x the needle (0..1 over the dial's range), y the thermometer's column (0..1), z, w unused
  quality: vec4f,       // x volumetric steps, w the bloom's strength
}
@group(1) @binding(0) var<uniform> G: Globals;
@group(1) @binding(1) var shadowMap: texture_depth_2d;

// ---------------------------------------------------------------- the hall (../layout.ts)
const HALF_W = 13.0;
const HALF_L = 38.5;
const SPRING = 8.0;
const CROWN = 12.5;
const HEARTH_Z = -1.2;
const HEARTH_FRONT = -12.1;
const OPEN_W = 2.6;
const OPEN_H = 1.7;
const WIN_W = 3.4;
const WIN_SILL = 1.3;
const WIN_HEAD = 7.0;
const WIN_Z = array<f32, 5>(-27.0, -13.5, 0.0, 13.5, 27.0);
const PI = 3.14159265;
/** the wall sconces: on the pilasters both sides, ../hallMesh.ts places them */
const SCONCE_Z = array<f32, 6>(-33.75, -20.25, -6.75, 6.75, 20.25, 33.75);
const SCONCE_X = 12.55;
const SCONCE_Y = 3.4;

// ---------------------------------------------------------------- noise
fn hash11(p: f32) -> f32 { return fract(sin(p * 127.1) * 43758.5453); }
fn hash12(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
fn hash13(p: vec3f) -> f32 {
  var p3 = fract(p * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
fn hash22(p: vec2f) -> vec2f {
  var p3 = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
fn vnoise2(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2f(1.0, 0.0)), u.x), mix(hash12(i + vec2f(0.0, 1.0)), hash12(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn vnoise3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(hash13(i), hash13(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(hash13(i + vec3f(0.0, 1.0, 0.0)), hash13(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b = mix(mix(hash13(i + vec3f(0.0, 0.0, 1.0)), hash13(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(hash13(i + vec3f(0.0, 1.0, 1.0)), hash13(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z);
}
fn fbm2(p: vec2f) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  for (var i = 0; i < 4; i++) { s += a * vnoise2(q); q = q * 2.03 + vec2f(1.7, 9.2); a *= 0.5; }
  return s;
}
fn fbm3(p: vec3f) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  for (var i = 0; i < 4; i++) { s += a * vnoise3(q); q = q * 2.02 + vec3f(1.7, 9.2, 4.1); a *= 0.5; }
  return s;
}
/** interleaved gradient noise: a per-pixel jitter that changes each frame */
fn ign(px: vec2f) -> f32 {
  let p = px + f32(frame.frame % 64u) * 5.588238;
  return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn luminance(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

// ---------------------------------------------------------------- the fire's light
/** the fire's light where it lands: its flicker moves its centre a little, as real flames do */
fn firePos() -> vec3f {
  let t = G.moonColor.w;
  return G.fire.xyz + vec3f(0.06 * sin(t * 7.1), 0.12 + 0.08 * sin(t * 5.3 + 1.0), 0.09 * sin(t * 6.3 + 2.0)) * G.fire.w;
}
/** the fire's shadow (the hearth's breast round the opening, the piano, the pianist): perspective, reversed-Z, 3x3 PCF */
fn fireShadow(p: vec3f, n: vec3f) -> f32 {
  let toF = firePos() - p;
  let dist = length(toF);
  let q = p + n * (0.02 + 0.012 * dist) + toF / dist * 0.03;
  let c = G.shadowVP * vec4f(q, 1.0);
  if (c.w <= 0.0) { return 0.0; }
  let ndc = c.xyz / c.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 0.0; }
  let cmp = ndc.z * 1.004;
  let texel = 1.5 / vec2f(textureDimensions(shadowMap));
  var s = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let w = (2.0 - f32(abs(i))) * (2.0 - f32(abs(j))) / 16.0;
      s += textureSampleCompareLevel(shadowMap, samp_shadow, uv + texel * vec2f(f32(i), f32(j)), cmp) * w;
    }
  }
  return s;
}

// ---------------------------------------------------------------- the moon through the windows
/** how much of the moon's light gets through the east windows to `p` (0..1): the panes, their mullions and transom */
fn windowLight(p: vec3f) -> f32 {
  let d = G.moonDir.xyz;
  if (d.x <= 0.01 || p.x >= HALF_W) { return 0.0; }
  let t = (HALF_W - p.x) / d.x;
  let q = p + d * t;
  if (q.y < WIN_SILL || q.y > WIN_HEAD + 0.9) { return 0.0; }
  var lit = 0.0;
  var wz = WIN_Z;
  for (var i = 0; i < 5; i++) {
    let dz = q.z - wz[i];
    if (abs(dz) > WIN_W * 0.5) { continue; }
    // (soft-edged: the moon's disc and the sill's depth blur the shaft's edge with distance)
    let soft = 0.02 + t * 0.012;
    let ez = smoothstep(WIN_W * 0.5, WIN_W * 0.5 - soft, abs(dz));
    // the arched head
    let archC = WIN_HEAD - WIN_W * 0.5;
    var ey = smoothstep(WIN_SILL, WIN_SILL + soft, q.y);
    if (q.y > archC) { ey *= smoothstep(WIN_W * 0.5, WIN_W * 0.5 - soft, length(vec2f(dz, q.y - archC))); }
    // mullions every third of the width, transoms every 1.4 m
    let mz = abs(fract(dz / (WIN_W / 3.0) + 0.5) - 0.5) * (WIN_W / 3.0);
    let my = abs(fract((q.y - WIN_SILL) / 1.4) - 0.5) * 1.4;
    let bars = smoothstep(0.03, 0.03 + soft, mz) * smoothstep(0.025, 0.025 + soft, my);
    lit = max(lit, ez * ey * bars);
  }
  return lit;
}

// ---------------------------------------------------------------- the surfaces
struct Surface {
  albedo: vec3f,
  rough: f32,       // 0 mirror .. 1 matte
  metal: f32,
  emit: vec3f,
  ao: f32,
  sheen: f32,       // velvet, wool
  wrap: f32,        // light wrapping round (skin, cloth)
}

fn surface(albedo: vec3f, rough: f32) -> Surface {
  return Surface(albedo, rough, 0.0, vec3f(0.0), 1.0, 0.0, 0.0);
}

/** a normalised Blinn-Phong lobe standing in for GGX, by roughness */
fn specLobe(n: vec3f, h: vec3f, rough: f32) -> f32 {
  let a = max(0.02, rough * rough);
  let power = 2.0 / (a * a) - 2.0;
  return (power + 2.0) / (8.0 * PI) * pow(max(dot(n, h), 0.0), power);
}
fn fresnel(f0: vec3f, c: f32) -> vec3f { return f0 + (1.0 - f0) * pow(1.0 - sat(c), 5.0); }

/** one light's share: diffuse (with wrap) and specular */
fn lightOne(s: Surface, n: vec3f, v: vec3f, l: vec3f, radiance: vec3f) -> vec3f {
  let ndl = dot(n, l);
  let w = s.wrap;
  let diff = sat((ndl + w) / (1.0 + w)) / PI;
  let h = normalize(l + v);
  let f0 = mix(vec3f(0.04), s.albedo, s.metal);
  let F = fresnel(f0, dot(h, v));
  let spec = specLobe(n, h, s.rough) * F * sat(ndl);
  let kd = (1.0 - s.metal) * (1.0 - F);
  // (a velvet's or wool's sheen: light caught at grazing angles)
  let sheen = s.sheen * pow(1.0 - sat(dot(n, v)), 3.0) * sat(ndl + 0.3) * 0.4;
  return radiance * (kd * s.albedo * diff * PI + spec * PI + s.albedo * sheen);
}

/** the hall's light on a surface at `p`: the fire (shadowed), the moon's shafts, the fill */
fn shade(s: Surface, p: vec3f, nIn: vec3f) -> vec3f {
  let v = normalize(frame.camPos - p);
  var n = nIn;
  if (dot(n, v) < -0.2) { n = -n; }
  var col = s.emit;
  // the fire: an inverse-square point light, flickering
  let fp = firePos();
  let toF = fp - p;
  let d2 = dot(toF, toF);
  let lF = toF * inverseSqrt(d2);
  let fire = G.fireColor.rgb / (d2 + 0.25) * fireShadow(p, n);
  col += lightOne(s, n, v, lF, fire);
  // the sconces: candle lamps on the pilasters, warm pools on the walls and floor
  var sz = SCONCE_Z;
  let t = G.moonColor.w;
  for (var i = 0; i < 12; i++) {
    let side = select(-1.0, 1.0, i >= 6);
    let lp = vec3f(side * SCONCE_X, SCONCE_Y + 0.22, sz[i % 6]);
    let toL = lp - p;
    let ld2 = dot(toL, toL);
    if (ld2 > 400.0) { continue; }
    let fl = 0.9 + 0.1 * sin(t * (6.0 + f32(i)) + f32(i) * 2.3);
    let rad = vec3f(1.0, 0.55, 0.24) * 0.8 * fl / (ld2 + 0.2) * smoothstep(400.0, 120.0, ld2);
    col += lightOne(s, n, v, toL * inverseSqrt(ld2), rad);
  }
  // the piano's little brass lamp over the music desk: her face, her hands, the page
  {
    let lp = vec3f(-6.6 + 0.32, 1.42, 2.4 - 0.36);
    let toL = lp - p;
    let ld2 = dot(toL, toL);
    let down = sat(dot(-toL * inverseSqrt(ld2), vec3f(0.0, -0.55, 0.83)) * 1.6 - 0.1);
    col += lightOne(s, n, v, toL * inverseSqrt(ld2), vec3f(1.0, 0.72, 0.42) * 0.22 * down / (ld2 + 0.04));
  }
  // the moon through the panes
  let wl = windowLight(p);
  if (wl > 0.0) { col += lightOne(s, n, v, G.moonDir.xyz, G.moonColor.rgb * wl); }
  // the fill: the room's own bounce, warm near the hearth and low, cool high and toward the windows
  let up = n.y * 0.5 + 0.5;
  let cool = vec3f(0.05, 0.07, 0.12) * (0.4 + 0.6 * smoothstep(-6.0, HALF_W, p.x));
  let warm = G.fireColor.rgb * 0.0022 * (1.0 + 2.0 * exp(-length(p - G.fire.xyz) * 0.12));
  let fill = (G.ambient.rgb + mix(warm, cool * 0.6, up * 0.5)) * s.ao;
  col += fill * s.albedo * (1.0 - s.metal * 0.6);
  // (metal and lacquer pick up the room in their reflection: a dim warm-cool split)
  let r = reflect(-v, n);
  let envR = mix(vec3f(0.035, 0.028, 0.03), vec3f(0.04, 0.05, 0.07), sat(r.y * 0.5 + 0.5)) + G.fireColor.rgb * 0.004 * sat(-r.x);
  let f0 = mix(vec3f(0.04), s.albedo, s.metal);
  col += envR * fresnel(f0, dot(n, v)) * (1.0 - s.rough) * s.ao;
  return col;
}
