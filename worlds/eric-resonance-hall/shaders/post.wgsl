// The hall's post pass, one fullscreen draw per view over the finished scene, reading its colour and depth:
//
//   heat shimmer   the hot air over the hearth bends light as it bends sound (both follow the air's refractive index /
//                  sound speed): the scene is sampled through a turbulent offset integrated along the view ray through
//                  the fire's plume, and through the warm layer under the vault when the air is hot
//   the air's glow the fire's light scattered by the hall's haze (an exact point-light integral along the ray), the
//                  moon's shafts through the window panes (marched), and when the air is freezing, diamond dust
//                  glittering in them
//   paths          the direct path from the soundboard to your ears and the six first-order reflection paths, as
//                  threads of light carrying pulses at the waves' speed
//   bloom          the scene's bright parts, blurred through a mip chain (bloom.wgsl prefilters it)
#include "./common"
#include "weft/fullscreen"

@group(2) @binding(0) var sceneTex: texture_2d<f32>;
@group(2) @binding(1) var depthTex: texture_depth_2d;
@group(2) @binding(2) var bloomTex: texture_2d<f32>;

const CEIL = 11.534; // ../layout.ts CEILING_Y
/** each mirror plane: axis (0 x, 1 y, 2 z), where, and how much pressure it sends back (√(1 − α)) */
const PLANE_AXIS = array<u32, 6>(0u, 0u, 1u, 1u, 2u, 2u);
const PLANE_AT = array<f32, 6>(-HALF_W, HALF_W, 0.0, CEIL, -HALF_L, HALF_L);
const PLANE_R = array<f32, 6>(0.837, 0.906, 0.938, 0.883, 0.806, 0.806);
const PLANE_COL = array<vec3f, 6>(vec3f(1.0, 0.55, 0.3), vec3f(0.45, 0.7, 1.0), vec3f(0.9, 0.75, 0.4), vec3f(0.6, 0.5, 1.0), vec3f(0.4, 1.0, 0.8), vec3f(1.0, 0.5, 0.8));

fn mirrorP(p: vec3f, j: u32) -> vec3f {
  var axes = PLANE_AXIS;
  var at = PLANE_AT;
  var q = p;
  let a = axes[j];
  q[a] = 2.0 * at[j] - p[a];
  return q;
}

// ---------------------------------------------------------------- heat shimmer
fn plumeHeat(p: vec3f) -> f32 {
  let dx = (p.x - (HEARTH_FRONT + 0.05)) / 0.55;
  let dz = (p.z - HEARTH_Z) / 1.15;
  let y = p.y;
  return G.fire.w * exp(-dx * dx) * exp(-dz * dz * dz * dz) * smoothstep(0.25, 0.7, y) * (1.0 - smoothstep(1.6, 3.4, y));
}

fn shimmer(ro: vec3f, rd: vec3f, dist: f32) -> vec2f {
  var off = vec2f(0.0);
  let t = G.moonColor.w;
  // through the hearth's plume box
  let lo = vec3f(HEARTH_FRONT - 0.9, 0.2, HEARTH_Z - 1.8);
  let hi = vec3f(HEARTH_FRONT + 1.1, 3.4, HEARTH_Z + 1.8);
  let inv = 1.0 / rd;
  let t0 = (lo - ro) * inv;
  let t1 = (hi - ro) * inv;
  let tn = max(max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z)), 0.0);
  let tf = min(min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z)), dist);
  if (tf > tn) {
    let n = 6;
    let dt = (tf - tn) / f32(n);
    for (var k = 0; k < n; k++) {
      let p = ro + rd * (tn + (f32(k) + 0.5) * dt);
      let h = plumeHeat(p);
      if (h > 0.01) {
        let q = p * vec3f(5.0, 3.0, 5.0) - vec3f(0.0, t * 3.2, 0.0);
        off += (vec2f(vnoise3(q), vnoise3(q + vec3f(5.2, 1.3, 7.7))) - 0.5) * h * dt;
      }
    }
  }
  // the warm air pooled under the vault when the hall is hot: a slow, broad wobble
  let hot = sat(G.ambient.w * 1.4 - 0.45);
  if (hot > 0.0 && rd.y > 0.0) {
    let enter = max(0.0, (6.5 - ro.y) / rd.y);
    let inLayer = max(0.0, dist - enter);
    let p = ro + rd * (enter + min(inLayer, 6.0) * 0.5);
    let q = p * 1.3 - vec3f(0.0, t * 1.1, 0.0);
    off += (vec2f(vnoise3(q), vnoise3(q + 3.7)) - 0.5) * hot * min(inLayer, 8.0) * 0.06;
  }
  return off * G.heat.x;
}

// ---------------------------------------------------------------- the air's glow
/** the fire's light scattered into the ray by the haze: ∫ 1/|x − F|² along the ray, closed form, masked to the opening */
fn fireInScatter(ro: vec3f, rd: vec3f, dist: f32) -> vec3f {
  let F = firePos();
  let tc = dot(F - ro, rd);
  let h = max(length(ro + rd * tc - F), 0.7);
  let integral = (atan((dist - tc) / h) - atan(-tc / h)) / h;
  // the light leaves through the opening: weigh by how far round the ray's nearest point is from straight out of it
  let pc = ro + rd * clamp(tc, 0.0, dist);
  let outDir = normalize(pc - vec3f(HEARTH_FRONT, 0.9, HEARTH_Z));
  let mask = smoothstep(-0.1, 0.5, outDir.x) * smoothstep(HEARTH_FRONT - 0.5, HEARTH_FRONT + 0.2, pc.x);
  let phase = 0.6 + 0.4 * dot(rd, normalize(F - ro));
  return G.fireColor.rgb * integral * mask * phase * G.heat.y * 0.18;
}

/** the moon's shafts through the panes, marched; with diamond dust glittering in them in freezing air */
fn moonShafts(ro: vec3f, rd: vec3f, dist: f32, px: vec2f) -> vec3f {
  let steps = i32(G.quality.x);
  if (steps <= 0) { return vec3f(0.0); }
  let tmax = min(dist, 48.0);
  let dt = tmax / f32(steps);
  let j = ign(px);
  var acc = 0.0;
  var dust = 0.0;
  let g = 0.55;
  let cosT = dot(rd, G.moonDir.xyz);
  let hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosT, 1.5) * 0.08;
  for (var k = 0; k < steps; k++) {
    let p = ro + rd * (f32(k) + j) * dt;
    let w = windowLight(p);
    if (w > 0.0) {
      acc += w * (0.6 + 0.4 * vnoise3(p * 0.7 + vec3f(G.moonColor.w * 0.05, 0.0, 0.0)));
      if (G.heat.z > 0.0) {
        let cell = floor(p * 9.0);
        let r = hash13(cell);
        let tw = pow(sat(sin(G.moonColor.w * (2.0 + r * 5.0) + r * 60.0)), 24.0);
        dust += w * step(0.985, r) * tw;
      }
    }
  }
  return G.moonColor.rgb * (acc * dt * hg * G.heat.y * 7.0 + dust * G.heat.z * 0.35);
}

/** the closest approach of the ray (0..tmax) to the segment a→b: its distance, how far along the segment, along the ray */
fn raySeg(ro: vec3f, rd: vec3f, tmax: f32, a: vec3f, b: vec3f) -> vec3f {
  let ab = b - a;
  let L = length(ab);
  let u = ab / max(L, 1e-5);
  let w0 = ro - a;
  let bb = dot(rd, u);
  let d = dot(rd, w0);
  let e = dot(u, w0);
  let den = 1.0 - bb * bb;
  var t = 0.0;
  var s = 0.0;
  if (den > 1e-5) {
    t = (bb * e - d) / den;
    s = (e - bb * d) / den;
  }
  t = clamp(t, 0.0, tmax);
  s = clamp(dot(ro + rd * t - a, u), 0.0, L);
  t = clamp(dot(a + u * s - ro, rd), 0.0, tmax);
  return vec3f(length(ro + rd * t - (a + u * s)), s, t);
}

fn pathLight(ro: vec3f, rd: vec3f, dist: f32) -> vec3f {
  if (G.listener.w < 0.5) { return vec3f(0.0); }
  let S = G.source.xyz;
  // (the threads end a little short of your ears, at your chest: a thread ending in the eye would cross every ray)
  let ear = G.listener.xyz - vec3f(0.0, 0.4, 0.0);
  let speed = G.waves.y;
  let t = G.moonColor.w;
  var col = vec3f(0.0);
  var axes = PLANE_AXIS;
  var at = PLANE_AT;
  var refl = PLANE_R;
  var tints = PLANE_COL;
  for (var j = 0u; j < 7u; j++) {
    var a = S;
    var mid = S;
    var gain = 1.0;
    var tint = vec3f(1.0, 0.92, 0.75);
    if (j > 0u) {
      let img = mirrorP(S, j - 1u);
      let ax = axes[j - 1u];
      let den = ear[ax] - img[ax];
      if (abs(den) < 1e-4) { continue; }
      let f = (at[j - 1u] - img[ax]) / den;
      if (f <= 0.0 || f >= 1.0) { continue; }
      mid = img + (ear - img) * f;
      gain = refl[j - 1u] * 0.6;
      tint = tints[j - 1u];
    }
    // the path in one or two legs; the pulses run along its whole length at the waves' speed
    var along0 = 0.0;
    for (var leg = 0u; leg < 2u; leg++) {
      var p0 = a;
      var p1 = ear;
      if (leg == 1u || j == 0u) {
        let back = select(a, mid, j > 0u);
        p1 = ear + normalize(back - ear) * 0.9;
      }
      if (j > 0u) { if (leg == 0u) { p1 = mid; } else { p0 = mid; } } else if (leg == 1u) { break; }
      let q = raySeg(ro, rd, dist, p0, p1);
      let width = max(0.008, q.z * 0.0022);
      let core = exp(-(q.x * q.x) / (width * width)) * smoothstep(0.8, 2.0, q.z);
      let s = along0 + q.y;
      let pulse = pow(0.5 + 0.5 * sin((s - t * speed) * 1.4), 12.0);
      col += tint * core * gain * (0.25 + 2.5 * pulse);
      along0 += length(p1 - p0);
    }
  }
  return col * 0.8;
}

// ---------------------------------------------------------------- the bloom
fn bloomAt(px: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(bloomTex, 0));
  let uv = px * 0.5 / size;
  var b = vec3f(0.0);
  let weights = array<f32, 5>(0.5, 0.6, 0.7, 0.8, 0.9);
  var ws = weights;
  for (var l = 1; l <= 5; l++) {
    let ts = 1.0 / vec2f(textureDimensions(bloomTex, l));
    var s = vec3f(0.0);
    s += textureSampleLevel(bloomTex, samp_linear, uv + ts * vec2f(-0.5, -0.5), f32(l)).rgb;
    s += textureSampleLevel(bloomTex, samp_linear, uv + ts * vec2f(0.5, -0.5), f32(l)).rgb;
    s += textureSampleLevel(bloomTex, samp_linear, uv + ts * vec2f(-0.5, 0.5), f32(l)).rgb;
    s += textureSampleLevel(bloomTex, samp_linear, uv + ts * vec2f(0.5, 0.5), f32(l)).rgb;
    b += s * 0.25 * ws[l - 1];
  }
  return b / 3.5;
}

@fragment fn fs(i: FullscreenOut) -> @location(0) vec4f {
  let px = i.pos.xy;
  let vp = G.vp;
  let d = textureLoad(depthTex, vec2i(px), 0);
  let ro = frame.camPos;
  let wp = worldFromDepth(i.uv, max(d, 1e-6));
  let toP = wp - ro;
  let dist = min(length(toP), 400.0);
  let rd = toP / max(length(toP), 1e-5);
  // the heat's shimmer, in pixels of this view
  let off = shimmer(ro, rd, dist) * vp.w * 0.045;
  let spx = clamp(px + off, vp.xy + 0.5, vp.xy + vp.zw - 0.5);
  let texSize = vec2f(textureDimensions(sceneTex, 0));
  var col = textureSampleLevel(sceneTex, samp_linear, spx / texSize, 0.0).rgb;
  col += fireInScatter(ro, rd, dist);
  col += moonShafts(ro, rd, dist, px);
  col += pathLight(ro, rd, dist);
  col += bloomAt(spx) * G.quality.w;
  // the white balance follows the air: warmer when it's hot, bluer when it's freezing
  let wb = G.heat.w;
  col *= vec3f(1.0 + 0.05 * wb, 1.0, 1.0 - 0.06 * wb);
  return vec4f(max(col, vec3f(0.0)), 1.0);
}
