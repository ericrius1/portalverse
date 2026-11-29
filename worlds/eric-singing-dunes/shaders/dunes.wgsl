// The Singing Dunes' ground on the GPU: the same heightfield ../dunes.ts gives the CPU (where the players stand), built
// from loom's dune pieces (loom/sand_dunes: CPU and GPU twins). Keep the two together: every number the same.
// ../dunes.ts says what each part of the land is; `lod` is the spacing the surface is sampled at (m).
#include "loom/sand_dunes"

const LAM1 = 128.0;
const LAM2 = 58.0;
const TAN_REPOSE = SAND_TAN_REPOSE;
const WIND_DIR = vec2f(0.34013608, 0.94037623);  // the prevailing wind blows toward this (loom sand/aeolian DESERT)
const WIND2_DIR = vec2f(0.97772893, 0.20987172); // the second wind, 58 degrees round from the first
const PLAYA_IN = 62.0;
const PLAYA_OUT = 165.0;

const DUNES1 = DuneSet(WIND_DIR, LAM1, 22.0, vec2f(640.0, 310.0), vec2f(0.2, 0.8), vec2f(3.1, 7.7),
  vec3f(0.62, 470.0, 1100.0), vec2f(1.3, 0.4), vec3f(0.2, 140.0, 330.0), vec2f(4.2, 2.6), 0.42);
const DUNES2 = DuneSet(WIND2_DIR, LAM2, 5.5, vec2f(380.0, 380.0), vec2f(0.35, 0.85), vec2f(8.2, 1.9),
  vec3f(0.5, 260.0, 500.0), vec2f(6.1, 3.3), vec3f(0.0, 1.0, 1.0), vec2f(0.0, 0.0), 0.0);
const DRAA = DraaSet(vec2f(74.0, 26.0), vec2f(1150.0, 470.0), vec2f(240.0, 1700.0), vec2f(0.0, 0.0));

// (the room's short names for loom's sand noise: the sky and the ground use them)
fn pcg(x: u32) -> u32 { return sandPcg(x); }
fn hash2i(c: vec2i) -> u32 { return sandHash(c); }
fn unitOf(h: u32) -> f32 { return sandUnit(h); }
fn sstep(a: f32, b: f32, x: f32) -> f32 { return sandStep(a, b, x); }
fn vnoise(p: vec2f) -> f32 { return sandVnoise(p); }
fn gnoise(p: vec2f) -> f32 { return sandGnoise(p); }
fn smin(a: f32, b: f32, k: f32) -> f32 { return sandSmin(a, b, k); }
fn smax(a: f32, b: f32, k: f32) -> f32 { return sandSmax(a, b, k); }

// ---------------------------------------------------------------- the ruins' pad (../ruins.ts RUIN, ruinPad)
const RUIN_C = vec2f(-90.0, -470.0);
const RUIN_FLOOR = 53.5;
const RUIN_HALF = vec2f(18.0, 22.0);
fn sdBox2(p: vec2f, h: vec2f) -> f32 { let d = abs(p) - h; return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0); }
// (how much of the ground is the ruins' level pad, the sand drifted on it (m), the distance from the enclosure's line)
fn ruinPad(p: vec2f) -> vec3f {
  let l = p - RUIN_C;
  let d = sdBox2(l, RUIN_HALF);
  if (d > 70.0) { return vec3f(0.0, 0.0, d); }
  let w = 1.0 - sstep(6.0, 60.0, d);
  var drift = 0.0;
  if (d > 0.0) { drift = 2.2 * exp(-d / 7.0) * (0.75 + 0.25 * sin(l.x * 0.21 + l.y * 0.13)); }
  else { drift = 0.85 * exp(d / 1.4); }
  return vec3f(w, drift, d);
}

fn playaAt(p: vec2f) -> f32 {
  let r = length(vec2f(p.x, p.y * 0.8));
  return 1.0 - sstep(PLAYA_IN, PLAYA_OUT, r + 45.0 * (vnoise(p / 170.0 + vec2f(11.0, 4.0)) - 0.5));
}

fn buttes(p: vec2f) -> vec2f {
  let CELL = 2100.0;
  let g = vec2i(floor(p / CELL - 0.5));
  var hb = 0.0;
  var rock = 0.0;
  for (var i = 0; i < 4; i++) {
    let c = g + vec2i(i & 1, i >> 1u);
    if ((hash2i(c + vec2i(913, 17)) & 255u) > 115u) { continue; }
    let rx = unitOf(hash2i(c + vec2i(31, 7)));
    let rz = unitOf(hash2i(c + vec2i(5, 61)));
    let rr = unitOf(hash2i(c + vec2i(77, 29)));
    let rh = unitOf(hash2i(c + vec2i(13, 97)));
    let o = (vec2f(c) + 0.5 + (vec2f(rx, rz) - 0.5) * 0.4) * CELL;
    let R = 150.0 + 230.0 * rr;
    let Ht = 120.0 + 230.0 * rh;
    let d = length(p - o) + 45.0 * gnoise(p / 110.0 + vec2f(f32(c.x) * 3.7, f32(c.y) * 1.9));
    let top = Ht * sstep(R + 30.0, R - 10.0, d);
    let t = sstep(R + 300.0, R + 10.0, d);
    let talus = Ht * 0.34 * pow(t, 2.2);
    hb = max(hb, max(top, talus));
    rock = max(rock, sstep(R + 60.0, R + 10.0, d));
  }
  return vec2f(hb, rock);
}

// the ground at p sampled at spacing lod: (height, crest 0..1, rock 0..1, playa 0..1)
fn duneSample(p: vec2f, lod: f32) -> vec4f {
  let playa = playaAt(p);
  let supply = 1.0 - playa;
  let r = length(vec2f(p.x, p.y * 0.8));
  var h = 0.0;
  var crest = 0.0;
  if (supply > 0.0) {
    let d1 = transverseDunes(p, DUNES1, supply, lod);
    let d2 = transverseDunes(p, DUNES2, supply, lod);
    // (the blend as wide as there's sand: a fixed k left a 30 cm step at the playa's edge; dunes.ts says more)
    h = smax(d1.x, d2.x, 1.2 * supply);
    crest = max(d1.y, d2.y * 0.6);
  }
  let supplyD = sstep(60.0, 620.0, r);
  if (supplyD > 0.0) {
    let mD = 0.45 + 0.55 * sstep(0.2, 0.8, vnoise(p / 2600.0 + vec2f(1.0, 3.0)));
    h += supplyD * mD * draa(p, DRAA);
  }
  // (the ruins' pad: the dunes levelled to their floor, the sand drifted against and into them)
  let rp = ruinPad(p);
  if (rp.x > 0.0) {
    h = mix(h, RUIN_FLOOR, rp.x) + rp.y * rp.x;
    crest *= 1.0 - rp.x;
  }
  var rock = 0.0;
  let far = sstep(2300.0, 3300.0, length(p));
  if (far > 0.0) {
    let b = buttes(p);
    h += far * b.x;
    rock = far * b.y;
  }
  return vec4f(h, crest, rock, playa);
}

fn duneHeight(p: vec2f, lod: f32) -> f32 { return duneSample(p, lod).x; }
