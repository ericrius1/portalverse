/**
 * Night sky for night-train (`jp-night-train`):
 *
 * Adopts the warp room's pixel-sharp Gaussian cube-sphere starfield, Mitchell Charity blackbody star tints,
 * subtle Milky Way home band + dust rift, and faint distant galaxies (from `packages/core/src/rooms/warpVariants/claude/deepSky.ts`,
 * without the giant spinning foreground galaxy), layered with the live full moon + silver atmospheric corona
 * and a 360° rolling valley ridge crowned with real vector silhouettes sampled from `forestTex.a`.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, abs, atan, cos, cross, dFdx, dFdy, dot, exp, float, hash, length, max, mix, mx_noise_float,
  normalize, positionLocal, pow, select, sign, sin, smoothstep, sqrt, texture, uint, vec2, vec3,
} from 'three/tsl';
import { RIDGE_ANG_H, RIDGE_WRAPS } from './forest';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node builders mirror warpVariants/claude/deepSky.ts. */
type N = any;

const linear = (hex: string) => new THREE.Color(hex);
const tint = (c: THREE.Color): N => vec3(c.r, c.g, c.b);

/** Star tints after Mitchell Charity's blackbody colours (same palette as warp room deepSky). */
const TINTS = ['#9db4ff', '#dfe6ff', '#fff4ea', '#ffd9b0', '#ffc08a'].map(linear);

function starTone(t: N): N {
  let c = mix(tint(TINTS[0]), tint(TINTS[1]), smoothstep(0, 0.25, t));
  c = mix(c, tint(TINTS[2]), smoothstep(0.45, 0.7, t));
  c = mix(c, tint(TINTS[3]), smoothstep(0.82, 0.93, t));
  return mix(c, tint(TINTS[4]), smoothstep(0.96, 1, t));
}

/** Cube-sphere cell lookup: face index, cell coordinates, and solid-angle-stable key. */
function cubeCell(dir: N, cells: number, salt: number) {
  const a: N = abs(dir);
  const onX = a.x.greaterThanEqual(a.y).and(a.x.greaterThanEqual(a.z));
  const onY = onX.not().and(a.y.greaterThanEqual(a.z));
  const major = select(onX, a.x, select(onY, a.y, a.z));
  const face = select(
    onX,
    select(dir.x.greaterThan(0), float(0), float(1)),
    select(onY, select(dir.y.greaterThan(0), float(2), float(3)), select(dir.z.greaterThan(0), float(4), float(5))),
  );
  const st: N = select(onX, dir.yz, select(onY, dir.xz, dir.xy)).div(major);
  const grid: N = st.mul(0.5).add(0.5).mul(cells);
  const cell: N = grid.floor();
  const key = cell.x.add(cell.y.mul(cells)).add(face.mul(cells * cells)).toUint().mul(uint(8)).add(uint(salt * 8_000_000));
  const back = (s: N) => {
    const f: N = sign(dir);
    return normalize(select(onX, vec3(f.x, s.x, s.y), select(onY, vec3(s.x, f.y, s.y), vec3(s.x, s.y, f.z))));
  };
  return { cell, key, back, centre: cell.add(0.5).div(cells).mul(2).sub(1) };
}

/** One screen-pixel-sharp Gaussian star magnitude layer (zero square artifacts at any resolution). */
function starLayer(dir: N, pixel: N, cells: number, density: N, steepness: number, gain: N, salt: number, halo = 0): N {
  const c = cubeCell(dir, cells, salt);
  const h = (k: number) => hash(c.key.add(uint(k)));
  const solidAngle: N = pow(float(1).add(dot(c.centre, c.centre)), -1.5);
  const present = h(0).lessThan(solidAngle.mul(density)).toFloat();
  const where: N = c.back(c.cell.add(vec2(h(1), h(2)).mul(0.6).add(0.2)).div(cells).mul(2).sub(1));
  const px = length(dir.sub(where)).div(pixel);
  const brightness = pow(h(3), steepness);
  const sigma = brightness.mul(0.5).add(0.55);
  let light = exp(px.mul(px).div(sigma.mul(sigma).mul(-2))).mul(brightness);
  if (halo > 0) light = light.add(exp(px.div(-2.6)).mul(brightness.mul(brightness)).mul(halo));
  const lod = smoothstep(2.4, 5, float(Math.PI / 2 / cells).div(pixel));
  return starTone(h(4)).mul(light.mul(gain).mul(present).mul(lod));
}

/** Sparse, tiny inclined distant galaxies for cosmic depth (same as warp room deepSky). */
function farGalaxies(dir: N, pixel: N): N {
  const cells = 10;
  const c = cubeCell(dir, cells, 9);
  const h = (k: number) => hash(c.key.add(uint(k)));
  const present = h(0).lessThan(0.16).toFloat();
  const where: N = c.back(c.cell.add(vec2(h(1), h(2)).mul(0.6).add(0.2)).div(cells).mul(2).sub(1));
  const up = select(abs(where.y).greaterThan(0.9), vec3(1, 0, 0), vec3(0, 1, 0));
  const t1 = normalize(cross(where, up));
  const t2 = cross(where, t1);
  const d = dir.sub(where);
  const angle = h(3).mul(Math.PI);
  const x = dot(d, t1).mul(cos(angle)).add(dot(d, t2).mul(sin(angle)));
  const y = dot(d, t2).mul(cos(angle)).sub(dot(d, t1).mul(sin(angle)));
  const size = h(4).mul(0.0016).add(0.0009);
  const flat = h(5).mul(0.55).add(0.2);
  const e = sqrt(x.mul(x).add(y.div(flat).pow(2))).div(size);
  const glow = exp(e.negate().mul(2.2)).mul(0.9).add(exp(e.mul(e).mul(-18)).mul(1.6));
  const hue = mix(tint(linear('#ffe4c8')), tint(linear('#c9d6ff')), h(6));
  const visible = smoothstep(1.2, 3.5, size.div(pixel));
  return hue.mul(glow.mul(0.12).mul(present).mul(visible));
}

export interface NightSkyUniforms {
  /** World valley heading (radians) — rotates the starfield, moon, and distant forested ridge as the train turns. */
  skyHeading: N;
  /** Unit direction to the full moon in sky-fixed coordinates (driven by `moonHeightDeg`). */
  moonSky: N;
  /** Atmospheric horizon mist amount in [0, 1] (shared with terrain & distant trees). */
  terrainMist: N;
  horizonGlow: N;
  /** Shared 4096×256 silhouette DataTexture whose Alpha channel holds the 360° distant ridge treeline. */
  forestTex: THREE.DataTexture;
}

/**
 * Build the night train's sky colorNode: warp-room pinpoint starfield + faint Milky Way band + far galaxies
 * (no spinning hero galaxy), plus full moon, moonlit horizon mist, and a forested distant valley ridge.
 */
export function createNightTrainSkyColor({ skyHeading, moonSky, terrainMist, horizonGlow, forestTex }: NightSkyUniforms): N {
  // Tilt the faint Milky Way home band cleanly across the upper night sky
  const pole = new THREE.Vector3(0.58, 0.36, -0.73).normalize();
  const poleNode = vec3(pole.x, pole.y, pole.z);

  return Fn(() => {
    const worldDir = normalize(positionLocal).toVar();
    const ch = cos(skyHeading);
    const sh = sin(skyHeading);
    // Rotate world view ray into sky-fixed frame (matches `moonDirInRoom` exactly)
    const dir = normalize(vec3(
      worldDir.x.mul(ch).add(worldDir.z.mul(sh)),
      worldDir.y,
      worldDir.z.mul(ch).sub(worldDir.x.mul(sh)),
    )).toVar();
    const pixel = max(max(length(dFdx(dir)), length(dFdy(dir))), 1e-6).toVar();

    // Deep cosmos base + warp room's faint Milky Way band & dust rift
    const lat = dot(dir, poleNode);
    const band = exp(lat.mul(lat).div(-0.022)).toVar();
    const clouds = mx_noise_float(dir.mul(3.3)).mul(0.5).add(mx_noise_float(dir.mul(8.7)).mul(0.22)).add(0.55).max(0);
    const rift = pow(float(1).sub(abs(mx_noise_float(dir.mul(5.1)))), 7).mul(exp(lat.mul(lat).div(-0.003)));
    const space = tint(linear('#010207'));
    const milkyWay = vec3(0.007, 0.0075, 0.011).mul(band).mul(clouds).mul(float(1).sub(rift.mul(0.85)));

    // Subtle moonlit atmospheric horizon airglow & unified mist (gives crisp silhouette contrast behind the forested ridge)
    const fogCol = vec3(0.0035, 0.0060, 0.0135).mul(float(0.15).add(terrainMist.mul(1.85))).toVar();
    // The horizon tint fades out completely at 30° elevation.
    const horizFade = float(1).sub(smoothstep(0, 0.5, dir.y)).pow(2);
    const skyBase = space.add(milkyWay).add(horizonGlow.mul(horizFade)).toVar();

    // Crisp warp-room starfield (softly extinguished right near the horizon mist & right beside the full moon)
    const md = dot(dir, moonSky).toVar();
    const starVis = smoothstep(0.01, 0.22, dir.y).mul(float(1).sub(pow(max(md, 0.0), 12.0).mul(0.85)));
    const starField = starLayer(dir, pixel, 230, 0.8, 6.5, mix(0.05, 0.12, band), 1)
      .add(starLayer(dir, pixel, 104, 0.48, 7, 0.45, 2))
      .add(starLayer(dir, pixel, 38, 0.32, 5, 2.6, 3, 0.05))
      .add(farGalaxies(dir, pixel));
    let col: N = skyBase.add(starField.mul(starVis));

    // Full moon at live elevation with subtle lunar maria and silver atmospheric corona
    col = col.add(vec3(0.022, 0.036, 0.064).mul(pow(max(md, 0.0), 6.0)));
    col = col.add(vec3(0.105, 0.140, 0.205).mul(pow(max(md, 0.0), 32.0)));
    const disc = smoothstep(0.99935, 0.99962, md);
    const maria = mx_noise_float(dir.mul(48.0)).mul(0.09).add(0.91);
    col = mix(col, vec3(1.95, 2.0, 2.1).mul(maria), disc);

    // 360° undulating valley ridge ahead & around, crowned with real vector pine/oak silhouettes (`forestTex.a`)
    const az = atan(dir.z, dir.x);
    const cAz = cos(az);
    const sAz = sin(az);
    const h1 = mx_noise_float(vec3(cAz.mul(2.2), sAz.mul(2.2), 0.7)).mul(0.5).add(0.5);
    const h2 = mx_noise_float(vec3(cAz.mul(6.5), sAz.mul(6.5), 2.1)).mul(0.5).add(0.5);
    const hill = float(0.018).add(h1.mul(0.050)).add(h2.mul(0.016)).toVar();

    const ridgeU = az.div(Math.PI * 2).add(0.5).mul(RIDGE_WRAPS).add(0.13);
    const ridgeH = float(RIDGE_ANG_H);
    const ridgeV = dir.y.sub(hill.sub(0.006)).div(ridgeH);
    const inTreeBand = ridgeV.greaterThan(0.0).and(ridgeV.lessThan(1.0)).toFloat();
    const ridgeTrees = texture(forestTex, vec2(ridgeU, ridgeV.clamp(0.002, 0.998))).a.mul(inTreeBand);
    const ridgeSolid = smoothstep(hill.add(0.0025), hill.sub(0.0025), dir.y);
    const ridgeMask = max(ridgeSolid, ridgeTrees);

    // Exact same unified dark-ink -> horizon-mist blend as the distant ground & far trees (never lighter than ground!)
    const ridgeDark = vec3(0.0007, 0.0010, 0.0018);
    const ridgeCol = mix(ridgeDark, fogCol, float(0.20).add(terrainMist.mul(0.75)));
    return mix(col, ridgeCol, ridgeMask).min(vec3(20));
  })();
}
