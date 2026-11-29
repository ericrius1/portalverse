// The light the Singing Dunes' ground and ruins share: rough sand's diffuse (Oren-Nayar), a broad sheen, the sun's
// shadow marched over the heightfield (the dunes' own) and the one the ruins cast (a depth map from the sun, baked once:
// nothing there moves), how roofed over a point in the ruins is, and the dust lit in the sun's beams inside them.
#include "./common"

fn orenNayar(n: vec3f, L: vec3f, V: vec3f, sigma: f32) -> f32 {
  let NoL = dot(n, L);
  let NoV = max(dot(n, V), 1e-3);
  if (NoL <= 0.0) { return 0.0; }
  let s2 = sigma * sigma;
  let A = 1.0 - 0.5 * s2 / (s2 + 0.33);
  let B = 0.45 * s2 / (s2 + 0.09);
  let lp = normalize(L - n * NoL + vec3f(1e-5, 0.0, 0.0));
  let vp = normalize(V - n * NoV + vec3f(1e-5, 0.0, 0.0));
  let cphi = max(dot(lp, vp), 0.0);
  let ti = acos(clamp(NoL, -1.0, 1.0));
  let tr = acos(clamp(NoV, -1.0, 1.0));
  let alpha = max(ti, tr);
  let beta = min(ti, tr);
  return NoL * (A + B * cphi * sin(alpha) * tan(beta));
}

fn ggxSpec(n: vec3f, V: vec3f, L: vec3f, rough: f32, f0: f32) -> f32 {
  let H = normalize(V + L);
  let NoH = max(dot(n, H), 0.0);
  let NoL = max(dot(n, L), 0.0);
  let NoV = max(dot(n, V), 1e-3);
  let a2 = rough * rough * rough * rough;
  let dd = NoH * NoH * (a2 - 1.0) + 1.0;
  let D = a2 / (3.14159265 * dd * dd);
  let k = rough * rough * 0.5;
  let Gv = NoV / (NoV * (1.0 - k) + k);
  let Gl = NoL / (NoL * (1.0 - k) + k);
  let F = f0 + (1.0 - f0) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  return D * Gv * Gl * F * NoL / (4.0 * NoV * max(NoL, 1e-3));
}

// the sun's shadow: its ray marched up over the heightfield (the steps growing out to 700 m), soft with distance
fn sunShadow(p: vec3f, foot: f32) -> f32 {
  // (past ~3 km the haze has the land: no march)
  if (length(p.xz - frame.camPos.xz) > 3200.0) { return 1.0; }
  let L = G.sunDir.xyz;
  let lxz = length(L.xz);
  if (lxz < 1e-3) { return 1.0; }
  let dir = L.xz / lxz;
  let tanE = L.y / lxz;
  let steps = i32(G.quality.x);
  var t = max(0.3, foot * 2.0);
  let grow = pow(700.0 / t, 1.0 / max(f32(steps), 1.0));
  let y0 = p.y + 0.03 + foot * 0.3;
  var res = 1.0;
  for (var k = 0; k < 40; k++) {
    if (k >= steps) { break; }
    let hr = y0 + t * tanE;
    if (hr > 480.0) { break; }
    let hg = groundAt(p.xz + dir * t, t * 0.08);
    res = min(res, sat(0.5 + (hr - hg) / (t * 0.03)));
    if (res < 0.005) { break; }
    t *= grow;
  }
  return res * res * (3.0 - 2.0 * res);
}


// ---------------------------------------------------------------- the ruins' light

// the ruins' shadow at p (1 lit): the depth map from the sun, a little PCF; 1 outside it
fn ruinShadowAt(p: vec3f, n: vec3f) -> f32 {
  if (G.ruinInfo.x < 0.5) { return 1.0; }
  let c = G.ruinVP * vec4f(p + n * 0.04 + G.sunDir.xyz * 0.03, 1.0);
  let ndc = c.xyz / c.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  // (outside the sun's box over the ruins, its depth too: past its far plane the compare flickers, a dashed line
  // across the dunes where they cross it)
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || ndc.z <= 0.0 || ndc.z >= 1.0) { return 1.0; }
  let cmp = ndc.z * 1.0004 + 1e-5;
  let texel = 1.0 / vec2f(textureDimensions(ruinShadow));
  var s = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let w = (2.0 - f32(abs(i))) * (2.0 - f32(abs(j))) / 16.0;
      s += textureSampleCompareLevel(ruinShadow, samp_shadow, uv + texel * vec2f(f32(i), f32(j)), cmp) * w;
    }
  }
  return s;
}
// (one tap, for the beams' march)
fn ruinShadow1(p: vec3f) -> f32 {
  let c = G.ruinVP * vec4f(p, 1.0);
  let ndc = c.xyz / c.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || ndc.z <= 0.0 || ndc.z >= 1.0) { return 1.0; }
  return textureSampleCompareLevel(ruinShadow, samp_shadow, uv, ndc.z * 1.0004 + 1e-5);
}

// how roofed over p is (1 under a roof or the dome, below it; 0 the open sky): ../ruins.ts PLAN.roofs, with heights
fn ruinCover(p: vec3f) -> f32 {
  let l = p.xz - RUIN_C;
  let y = p.y - RUIN_FLOOR;
  if (abs(l.x) > 21.0 || abs(l.y) > 25.0 || y > 17.0) { return 0.0; }
  var c = 0.0;
  // (the east colonnade's roof bays, 6.2 m; the west hall's vault, 8.4 m)
  if (y < 6.0 && l.x > 11.0 && l.x < 17.3 && ((l.y > -8.0 && l.y < -0.2) || (l.y > 3.8 && l.y < 8.0) || (l.y > 12.0 && l.y < 20.0))) { c = 1.0; }
  if (y < 8.0 && l.x > -17.3 && l.x < -11.0 && ((l.y > -4.4 && l.y < 2.6) || (l.y > 6.8 && l.y < 18.0))) { c = max(c, 0.9); }
  // (the rotunda's dome, its oculus open; the tower)
  let dr = length(l - vec2f(0.0, -13.6));
  if (dr < 7.2 && y < 9.5 + sqrt(max(51.84 - dr * dr, 0.0)) - 0.6) { c = max(c, select(1.0, 0.75, dr < 1.1)); }
  if (length(l - vec2f(13.6, -17.6)) < 3.6 && y < 21.8) { c = 1.0; }
  return c;
}

// the dust lit in the sun's beams along the ray from the eye to wp, where it passes through the ruins: marched through
// the baked shadow, thicker under the roofs (the stirred dust of an interior); its light to add
fn ruinShafts(wp: vec3f, pix: vec2f) -> vec3f {
  if (G.ruinInfo.y <= 0.0) { return vec3f(0.0); }
  let eye = frame.camPos;
  let lo = vec3f(RUIN_C.x - 21.0, RUIN_FLOOR - 1.0, RUIN_C.y - 25.0);
  let hi = vec3f(RUIN_C.x + 21.0, RUIN_FLOOR + 17.0, RUIN_C.y + 25.0);
  let d = wp - eye;
  let len = length(d);
  let dir = d / max(len, 1e-4);
  // (the ray's stretch inside the ruins' box)
  let inv = 1.0 / select(dir, vec3f(1e-6), abs(dir) < vec3f(1e-6));
  let t0 = (lo - eye) * inv;
  let t1 = (hi - eye) * inv;
  let tmin = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), max(min(t0.z, t1.z), 0.0));
  let tmax = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), min(max(t0.z, t1.z), len));
  if (tmax <= tmin) { return vec3f(0.0); }
  let n = 20.0;
  let dt = (tmax - tmin) / n;
  // (interleaved-gradient jitter so the steps don't band)
  let jit = fract(52.9829189 * fract(dot(pix, vec2f(0.06711056, 0.00583715))));
  var acc = 0.0;
  for (var i = 0; i < 20; i++) {
    let t = tmin + (f32(i) + jit) * dt;
    let q = eye + dir * t;
    let cover = ruinCover(q);
    let dens = mix(0.0025, 0.03, cover) * (0.6 + 0.8 * vnoise(q.xz * 0.35 + vec2f(q.y * 0.5, G.windT.z * 0.15)));
    acc += ruinShadow1(q) * dens * dt;
  }
  let mu = dot(dir, G.sunDir.xyz);
  return G.sunColor.rgb * vec3f(1.0, 0.78, 0.55) * acc * (hgPhase(mu, 0.6) * 3.0 + 0.08) * G.ruinInfo.y;
}
