/**
 * Layered moonlit silhouette forest curtains for night-train.
 *
 * Three flat parallax silhouette layers per side curve along the valley right-of-way (near broadleafs & copses,
 * mid-distance tall pines & mixed woods, and a distant misty treeline). All three layers are stamped once per
 * session into a single seamless 4096×256 RGBA8 texture (R = Layer 0, G = Layer 1, B = Layer 2) using 12 high-detail
 * vector-extracted tree silhouettes (`trees-atlas.png`: 4 spruces, 4 airy woodland pines, 4 ultra-lacy broadleaf oaks).
 *
 * Both the curved flat silhouette ribbons outside the windows AND the moonlight shadow lookups in `nt_surface`,
 * `nt_volume`, and `nt_ground` sample the exact same texture — so every tiny gap between leaves where starry sky
 * peeks through outside casts that exact pinhole of silver moonlight into the carriage.
 */
import { GROUND_Y, type V3 } from './layout';
import treesAtlasUrl from './trees-atlas.png';

export const DEFAULT_MOON_ELEV_DEG = 16.0;
const MOON_AZ_RAD = (-10 * Math.PI) / 180;

/** Unit direction toward the moon in fixed sky coordinates for a given elevation angle in degrees. */
export function moonSkyForElevation(elevDeg: number): V3 {
  const elev = (Math.min(80, Math.max(2, elevDeg)) * Math.PI) / 180;
  const ch = Math.cos(elev);
  const x = ch * Math.sin(MOON_AZ_RAD);
  const y = Math.sin(elev);
  const z = -ch * Math.cos(MOON_AZ_RAD);
  const len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len];
}

/** Default unit direction toward the moon in fixed sky coordinates (~10° ahead-left, ~25.5° elevation). */
export const MOON_SKY: Readonly<V3> = moonSkyForElevation(DEFAULT_MOON_ELEV_DEG);

export interface ForestLayerSpec {
  readonly id: 0 | 1 | 2;
  /** Lateral offset from curved track centreline (m). */
  readonly x: number;
  /** Vertical curtain height above GROUND_Y (m). */
  readonly h: number;
  /** Seamless repeat period along the track (m) — coprime-ish across layers so alignments rarely repeat. */
  readonly period: number;
  /** UV phase shift on the right (+x) side so left & right windows never look mirrored. */
  readonly rightPhase: number;
  /** Shadow opacity weight when casting moonlight shadows (Layer 2 is distant visual parallax only). */
  readonly shadowWeight: number;
  /** Flat silhouette base RGB color (near = pitch ink-black, far = misty midnight indigo). */
  readonly color: readonly [number, number, number];
}

export const FOREST_LAYERS: readonly [ForestLayerSpec, ForestLayerSpec, ForestLayerSpec] = [
  { id: 0, x: 7.8, h: 14.0, period: 240, rightPhase: 0.39, shadowWeight: 0.96, color: [0.0007, 0.0010, 0.0018] },
  { id: 1, x: 15.2, h: 20.0, period: 340, rightPhase: 0.61, shadowWeight: 0.84, color: [0.0007, 0.0010, 0.0018] },
  { id: 2, x: 29.0, h: 26.0, period: 460, rightPhase: 0.27, shadowWeight: 0.0, color: [0.0007, 0.0010, 0.0018] },
] as const;

/** Number of period repeats tiled per layer so controllable `treeRange` reaches ±320 m seamlessly. */
export const LAYER_TILE_REPS: readonly [number, number, number] = [3, 2, 2] as const;

/** Shared 1:1 aspect-ratio geometry for the 360° distant horizon ridge treeline stamped into `forestTex.a`. */
export const RIDGE_WRAPS = 4;
export const RIDGE_ANG_H = 0.055;
const RIDGE_TEX_H = 26.0;
const RIDGE_PERIOD = (RIDGE_TEX_H * ((Math.PI * 2) / RIDGE_WRAPS)) / RIDGE_ANG_H;

/** 4096×256 gives ~5.8 cm/px horizontal & ~5.5 cm/px vertical on Layer 0 so tiny broadleaf leaf gaps stay razor sharp. */
export const FOREST_TEX_W = 4096;
export const FOREST_TEX_H = 256;

const ATLAS_CELL = 384;
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 3;

type TreeKind = 'spruce' | 'pine' | 'broadleaf';

export interface TreeSpriteSpec {
  readonly col: number;
  readonly row: number;
  readonly kind: TreeKind;
  /** Natural silhouette width / height ratio. */
  readonly aspect: number;
  /** Occupied width & height fraction inside the 384×384 bottom-aligned atlas cell. */
  readonly drawW: number;
  readonly drawH: number;
  /** Measured horizontal trunk center in [0, 1] inside the cell so crossed `+` quads intersect cleanly at the trunk. */
  readonly trunkU: number;
}

/** Exact measurements of the 12 vector silhouettes in `trees-atlas.png` (4 spruces, 4 woodland pines, 4 lacy broadleafs). */
export const TREE_SPRITES: readonly TreeSpriteSpec[] = [
  { col: 0, row: 0, kind: 'spruce', aspect: 0.6463, drawW: 0.6362, drawH: 0.9844, trunkU: 0.4787 },
  { col: 1, row: 0, kind: 'spruce', aspect: 0.7098, drawW: 0.6987, drawH: 0.9844, trunkU: 0.4964 },
  { col: 2, row: 0, kind: 'spruce', aspect: 0.6951, drawW: 0.6843, drawH: 0.9844, trunkU: 0.4301 },
  { col: 3, row: 0, kind: 'spruce', aspect: 0.5171, drawW: 0.5090, drawH: 0.9844, trunkU: 0.5129 },
  { col: 0, row: 1, kind: 'pine', aspect: 0.7382, drawW: 0.7267, drawH: 0.9844, trunkU: 0.5506 },
  { col: 1, row: 1, kind: 'pine', aspect: 0.8353, drawW: 0.8222, drawH: 0.9844, trunkU: 0.4529 },
  { col: 2, row: 1, kind: 'pine', aspect: 0.4512, drawW: 0.4441, drawH: 0.9844, trunkU: 0.5041 },
  { col: 3, row: 1, kind: 'pine', aspect: 0.8290, drawW: 0.8161, drawH: 0.9844, trunkU: 0.4399 },
  { col: 0, row: 2, kind: 'broadleaf', aspect: 1.1462, drawW: 0.9688, drawH: 0.8452, trunkU: 0.3555 },
  { col: 1, row: 2, kind: 'broadleaf', aspect: 0.8980, drawW: 0.8840, drawH: 0.9844, trunkU: 0.5087 },
  { col: 2, row: 2, kind: 'broadleaf', aspect: 0.9803, drawW: 0.9650, drawH: 0.9844, trunkU: 0.4936 },
  { col: 3, row: 2, kind: 'broadleaf', aspect: 0.9472, drawW: 0.9324, drawH: 0.9844, trunkU: 0.5072 },
] as const;

const SPRUCE_IDS = [0, 1, 2, 3] as const;
const PINE_IDS = [4, 5, 6, 7] as const;
const BROADLEAF_IDS = [8, 9, 10, 11] as const;

interface SilhouetteTree {
  /** Normalized u position along [0, 1). */
  u: number;
  spriteIdx: number;
  /** World height in metres. */
  height: number;
  /** World width in metres (derived from sprite natural aspect ratio). */
  width: number;
  /** Mirror horizontally for 24 distinct silhouettes. */
  flipX: boolean;
  seed: number;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickSprite(rng: () => number, spruceProb: number, pineProb: number): number {
  const r = rng();
  const pool = r < spruceProb ? SPRUCE_IDS : r < spruceProb + pineProb ? PINE_IDS : BROADLEAF_IDS;
  return pool[Math.floor(rng() * pool.length)];
}

/**
 * Lay out heavy copses, light copses, lone sentinel trees, and wide open moonlit meadows for each layer.
 * `density` in [0, 2] smoothly thins out (0 = open meadow, 1 = default sculpted copses, 2 = dense continuous woodland).
 */
function generateLayerTrees(layer: ForestLayerSpec, density = 1): SilhouetteTree[] {
  const clampedDensity = Math.max(0, Math.min(2, density));
  if (clampedDensity <= 0.001) return [];
  const rng = makeRng(1337 + layer.id * 9173);
  const out: SilhouetteTree[] = [];

  // Hand-sculpted copse zones [uStart, uEnd, count, spruceProb, pineProb, minHFrac, maxHFrac]
  // leaving generous open moonlit meadows between copses so beams swell and chop dramatically.
  const zones: readonly [number, number, number, number, number, number, number][] =
    layer.id === 0
      ? [
        // Mixed broadleaf + pine + spruce copse right near spawn (immediate lacy leaf shadows!)
        [0.01, 0.17, 10, 0.25, 0.25, 0.54, 0.94],
        // Lone grand lacy oak standing in a moonlit meadow
        [0.24, 0.28, 2, 0.0, 0.0, 0.68, 0.90],
        // Broadleaf oak/elm grove (rich tiny leaf gaps!)
        [0.35, 0.56, 11, 0.05, 0.15, 0.52, 0.92],
        // Light tall spruce copse (staggered heights)
        [0.64, 0.73, 5, 0.70, 0.30, 0.46, 0.95],
        // Heavy dark mixed spruce, woodland pine & broadleaf stretch
        [0.79, 0.96, 13, 0.35, 0.30, 0.50, 0.96],
      ]
      : layer.id === 1
        ? [
          // Tall spruce & woodland pine ridge copse
          [0.02, 0.22, 16, 0.60, 0.25, 0.46, 0.95],
          // Light scattered broadleaf + pine group
          [0.29, 0.41, 6, 0.25, 0.35, 0.44, 0.88],
          // Heavy dense pine & mixed woods
          [0.49, 0.74, 20, 0.55, 0.30, 0.46, 0.96],
          // Small conifer copse
          [0.82, 0.95, 9, 0.65, 0.25, 0.48, 0.92],
        ]
        : [
          // Continuous rolling distant valley treeline with tall conifer ridges and lower dips
          [0.00, 0.30, 28, 0.65, 0.25, 0.36, 0.88],
          [0.34, 0.52, 14, 0.55, 0.30, 0.30, 0.76],
          [0.55, 0.88, 32, 0.65, 0.25, 0.40, 0.94],
          [0.91, 0.99, 8, 0.60, 0.25, 0.32, 0.72],
        ];

  let baseTotal = 0;
  for (const [u0, u1, count, sProb, pProb, hMin, hMax] of zones) {
    baseTotal += count;
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? (i + (rng() - 0.5) * 0.72) / (count - 1) : 0.5;
      const u = ((u0 + Math.min(1, Math.max(0, t)) * (u1 - u0)) % 1 + 1) % 1;
      const spriteIdx = pickSprite(rng, sProb, pProb);
      const sp = TREE_SPRITES[spriteIdx];
      const height = layer.h * (hMin + rng() * (hMax - hMin));
      const width = height * sp.aspect * (0.94 + rng() * 0.12);
      const flipX = rng() < 0.5;
      const seed = rng();
      const keepRank = rng();
      // Deterministic thinning for density < 1 keeps remaining trees anchored in place
      if (clampedDensity < 1 && keepRank >= clampedDensity) continue;
      out.push({ u, spriteIdx, height, width, flipX, seed });
    }
  }

  // Above 1.0 density: organically thicken copses & encroach into clearings
  if (clampedDensity > 1) {
    const extraRng = makeRng(5521 + layer.id * 7919);
    const extraMax = Math.round(baseTotal * 1.15);
    const extraKeep = Math.round(extraMax * (clampedDensity - 1));
    const sProb = layer.id === 0 ? 0.25 : layer.id === 1 ? 0.55 : 0.65;
    const pProb = layer.id === 0 ? 0.25 : 0.25;
    for (let i = 0; i < extraKeep; i++) {
      const u = extraRng();
      const spriteIdx = pickSprite(extraRng, sProb, pProb);
      const sp = TREE_SPRITES[spriteIdx];
      const height = layer.h * (0.44 + extraRng() * 0.50);
      const width = height * sp.aspect * (0.94 + extraRng() * 0.12);
      out.push({ u, spriteIdx, height, width, flipX: extraRng() < 0.5, seed: extraRng() });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Atlas loader (cached once per session in browser)

let atlasPromise: Promise<HTMLImageElement | null> | null = null;
let loadedAtlasImage: HTMLImageElement | null = null;

/** Load and decode the 12-tree vector silhouette sprite sheet (`trees-atlas.png`) once per session. */
export function loadTreeAtlas(): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  if (loadedAtlasImage) return Promise.resolve(loadedAtlasImage);
  atlasPromise ??= new Promise<HTMLImageElement | null>(resolve => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      loadedAtlasImage = img;
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = treesAtlasUrl;
  });
  return atlasPromise;
}

export interface TreeAtlasRgba {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/**
 * Rasterize the decoded tree atlas into straight RGBA8 bytes so Three.js uploads it via `writeTexture`
 * rather than `copyExternalImageToTexture` (avoids WebKit/Safari WebGPU alpha corruption on images
 * that have also been drawn to a 2D canvas).
 */
export function extractTreeAtlasRgba(atlasImg: HTMLImageElement | null = loadedAtlasImage): TreeAtlasRgba | null {
  if (typeof document === 'undefined' || !atlasImg) return null;
  const width = atlasImg.naturalWidth || atlasImg.width;
  const height = atlasImg.naturalHeight || atlasImg.height;
  if (width <= 0 || height <= 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(atlasImg, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    return {
      data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
      width,
      height,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

let sharedScratchCanvas: HTMLCanvasElement | null = null;

/** Distant 360° mountain-ridge treeline layout stamped into channel A (3) of `forestTex` at exact 1:1 sky aspect. */
function generateRidgeTrees(density = 1): SilhouetteTree[] {
  const clamped = Math.max(0, Math.min(2, density));
  if (clamped <= 0.001) return [];
  const rng = makeRng(42071);
  const out: SilhouetteTree[] = [];
  // Staggered conifer & oak ridge copses with scenic clear saddles so moonlight & stars filter through
  const zones: readonly [number, number, number, number, number, number, number][] = [
    [0.00, 0.25, 48, 0.62, 0.24, 0.34, 0.94],
    [0.28, 0.44, 24, 0.48, 0.28, 0.28, 0.80],
    [0.48, 0.77, 56, 0.64, 0.22, 0.36, 0.96],
    [0.81, 0.97, 28, 0.52, 0.28, 0.30, 0.86],
  ];
  for (const [u0, u1, count, sProb, pProb, hMin, hMax] of zones) {
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? (i + (rng() - 0.5) * 0.75) / (count - 1) : 0.5;
      const u = ((u0 + Math.min(1, Math.max(0, t)) * (u1 - u0)) % 1 + 1) % 1;
      const spriteIdx = pickSprite(rng, sProb, pProb);
      const sp = TREE_SPRITES[spriteIdx];
      const height = RIDGE_TEX_H * (hMin + rng() * (hMax - hMin));
      const width = height * sp.aspect * (0.95 + rng() * 0.10);
      const flipX = rng() < 0.5;
      const seed = rng();
      const keepRank = rng();
      if (clamped < 1 && keepRank >= clamped) continue;
      out.push({ u, spriteIdx, height, width, flipX, seed });
    }
  }
  if (clamped > 1) {
    const extraRng = makeRng(91237);
    const extraKeep = Math.round(96 * (clamped - 1));
    for (let i = 0; i < extraKeep; i++) {
      const spriteIdx = pickSprite(extraRng, 0.60, 0.24);
      const sp = TREE_SPRITES[spriteIdx];
      const height = RIDGE_TEX_H * (0.34 + extraRng() * 0.58);
      const width = height * sp.aspect * (0.95 + extraRng() * 0.10);
      out.push({ u: extraRng(), spriteIdx, height, width, flipX: extraRng() < 0.5, seed: extraRng() });
    }
  }
  return out;
}

function renderTreesToChannel(
  trees: readonly SilhouetteTree[],
  period: number,
  layerH: number,
  out: Uint8Array,
  channel: 0 | 1 | 2 | 3,
  atlasImg: HTMLImageElement | null = loadedAtlasImage,
): void {
  const W = FOREST_TEX_W;
  const H = FOREST_TEX_H;

  if (typeof document !== 'undefined' && atlasImg) {
    if (!sharedScratchCanvas) {
      sharedScratchCanvas = document.createElement('canvas');
      sharedScratchCanvas.width = W;
      sharedScratchCanvas.height = H;
    }
    const ctx = sharedScratchCanvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.clearRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const sx = W / period;
      const sy = (H - 4) / layerH;
      for (const tr of trees) {
        const sp = TREE_SPRITES[tr.spriteIdx];
        const cx = tr.u * W;
        // Scale full 384×384 cell so the tree's true silhouette occupies exact (width * sx) × (height * sy) pixels
        const destH = (tr.height * sy) / sp.drawH;
        const destW = (tr.width * sx) / sp.drawW;
        const srcX = sp.col * ATLAS_CELL;
        const srcY = sp.row * ATLAS_CELL;
        const margin = destW * Math.max(sp.trunkU, 1 - sp.trunkU) + 24;
        const shifts = cx < margin ? [0, W] : cx > W - margin ? [0, -W] : [0];
        for (const sh of shifts) {
          ctx.save();
          ctx.translate(cx + sh, H - 1);
          if (tr.flipX) ctx.scale(-1, 1);
          // Pivot directly on the measured trunk pixel (`sp.trunkU`) to match the instanced tree cards
          ctx.drawImage(atlasImg, srcX, srcY, ATLAS_CELL, ATLAS_CELL, -destW * sp.trunkU, -destH, destW, destH);
          ctx.restore();
        }
      }

      const img = ctx.getImageData(0, 0, W, H).data;
      // Flip vertically so row 0 (v = 0) is ground and row H-1 (v = 1) is sky top (matches flipY = false DataTexture)
      for (let y = 0; y < H; y++) {
        const srcRow = (H - 1 - y) * W * 4;
        const dstRow = y * W * 4;
        for (let x = 0; x < W; x++) {
          out[dstRow + x * 4 + channel] = img[srcRow + x * 4 + 3];
        }
      }
      return;
    }
  }

  // Headless / Vitest fallback: pure-JS rasterization of the same copse placements + lacy leaf dapple
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  for (let i = channel; i < out.length; i += 4) out[i] = 0;
  for (let i = 0; i < trees.length; i++) {
    const tr = trees[i];
    const kind = TREE_SPRITES[tr.spriteIdx].kind;
    const maxY = Math.min(H - 1, Math.floor((tr.height / layerH) * H));
    const halfSpanPx = Math.ceil(((tr.width * 0.65) / period) * W);
    const centerPx = Math.round(tr.u * W);
    const xStart = centerPx - halfSpanPx;
    const xEnd = centerPx + halfSpanPx;
    const trunkH = tr.height * 0.34;
    const trunkR = tr.width * 0.05;
    const invHalfW = 2 / tr.width;
    const ry = tr.height * 0.39;
    const cy = tr.height - ry;

    for (let y = 0; y <= maxY; y++) {
      const hy = ((y + 0.5) / H) * layerH;
      if (hy > tr.height) continue;
      const row = y * W * 4;
      const isSpruce = kind === 'spruce';
      const spruceR = isSpruce
        ? (() => {
          const u = clamp((hy - tr.height * 0.10) / Math.max(0.5, tr.height * 0.90), 0, 1);
          return tr.width * 0.5 * (1 - 0.88 * u) * (0.76 + 0.24 * Math.sin(u * 38 + tr.seed * 6.28));
        })()
        : 0;

      for (let rx = xStart; rx <= xEnd; rx++) {
        const x = ((rx % W) + W) % W;
        const s = ((x + 0.5) / W) * period;
        let dz = s - tr.u * period;
        if (dz > period * 0.5) dz -= period;
        if (dz < -period * 0.5) dz += period;
        const adz = Math.abs(dz);
        if (adz > tr.width * 0.65) continue;

        let occ = 0;
        if (hy < trunkH && adz < trunkR) {
          occ = 1;
        } else if (isSpruce) {
          if (hy >= tr.height * 0.10 && adz < spruceR) {
            const tipGap = adz > spruceR * 0.65 && Math.sin(s * 5.2 + hy * 6.1 + tr.seed * 11) > 0.35;
            if (!tipGap) occ = 0.95;
          }
        } else if (hy >= tr.height * 0.22) {
          const d = Math.hypot(dz * invHalfW, (hy - cy) / ry);
          if (d < 1.0) {
            const leafHole = Math.sin(s * 6.4 + hy * 5.7 + tr.seed * 13) * Math.cos(s * 4.3 - hy * 7.1);
            if (leafHole < 0.22) occ = d < 0.72 ? 0.92 : 0.75;
          }
        }
        if (occ > 0) {
          const byte = Math.round(occ * 255);
          const idx = row + x * 4 + channel;
          if (byte > out[idx]) out[idx] = byte;
        }
      }
    }
  }
}

function renderLayerToChannel(
  layer: ForestLayerSpec,
  out: Uint8Array,
  channel: 0 | 1 | 2,
  density = 1,
  atlasImg: HTMLImageElement | null = loadedAtlasImage,
): void {
  renderTreesToChannel(generateLayerTrees(layer, density), layer.period, layer.h, out, channel, atlasImg);
}

let cachedSilhouettePixels: Uint8Array | null = null;
let cachedUsedAtlas = false;

export interface LayerCardBuffers {
  /** Number of active tree instances written into the typed arrays (both sides combined). */
  count: number;
  /** Packed vec4 per tree: [baseS, side (-1/+1), latJitter (m), crossYaw (rad)]. */
  pos: Float32Array;
  /** Packed vec4 per tree: [cellW (m), cellH (m), trunkU (0..1), flipX (-1/+1)]. */
  size: Float32Array;
  /** Packed vec2 per tree: [atlasCol, atlasRow]. */
  tile: Float32Array;
}

/** Upper bound on tiled instances per layer (both sides × `LAYER_TILE_REPS`) at max `treeDensity = 2.0`. */
export const MAX_LAYER_CARDS: readonly [number, number, number] = [560, 500, 800] as const;

/**
 * Populate GPU instanced card attributes for both sides of a forest layer (tiled across `LAYER_TILE_REPS` periods so
 * `treeRange` extends smoothly up to ±320 m ahead/behind) from the exact same seeded copse layout that paints `forestTex`.
 */
export function fillLayerCardBuffers(
  layer: ForestLayerSpec,
  density: number,
  posOut: Float32Array,
  sizeOut: Float32Array,
  tileOut: Float32Array,
): number {
  const trees = generateLayerTrees(layer, density);
  const reps = LAYER_TILE_REPS[layer.id];
  const maxInst = Math.floor(posOut.length / 4);
  const jitterSpan = layer.id === 0 ? 4.6 : layer.id === 1 ? 8.4 : 14.0;
  let idx = 0;

  for (const side of [-1, 1] as const) {
    const phase = side > 0 ? layer.rightPhase : 0;
    const rng = makeRng(8821 + layer.id * 3571 + (side > 0 ? 104729 : 0));
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      const sp = TREE_SPRITES[tr.spriteIdx];
      const uTrack = (((tr.u - phase) % 1) + 1) % 1;
      // Organic lateral depth variation inside each copse (kept well outside the rails in the vertex shader)
      const latJitter = (rng() - 0.5) * jitterSpan;
      // 90°-symmetric `+` cross orientation so adjacent trees never all turn edge-on simultaneously
      const yaw = rng() * (Math.PI * 0.5);
      const cellW = tr.width / sp.drawW;
      const cellH = tr.height / sp.drawH;
      const flip = (tr.flipX ? -1 : 1) * (side > 0 ? -1 : 1);

      for (let rep = 0; rep < reps && idx < maxInst; rep++) {
        const baseS = (uTrack + rep) * layer.period;
        const p4 = idx * 4;
        posOut[p4] = baseS;
        posOut[p4 + 1] = side;
        posOut[p4 + 2] = latJitter;
        posOut[p4 + 3] = yaw;

        sizeOut[p4] = cellW;
        sizeOut[p4 + 1] = cellH;
        sizeOut[p4 + 2] = sp.trunkU;
        sizeOut[p4 + 3] = flip;

        const t2 = idx * 2;
        tileOut[t2] = sp.col;
        tileOut[t2 + 1] = sp.row;
        idx++;
      }
    }
  }
  return idx;
}

/** Paint all 3 forest layers (R/G/B) plus the distant horizon ridge treeline (A) into `out` at `density`. */
export function paintForestSilhouettePixels(
  out: Uint8Array,
  density = 1,
  atlasImg: HTMLImageElement | null = loadedAtlasImage,
): Uint8Array {
  renderLayerToChannel(FOREST_LAYERS[0], out, 0, density, atlasImg);
  renderLayerToChannel(FOREST_LAYERS[1], out, 1, density, atlasImg);
  renderLayerToChannel(FOREST_LAYERS[2], out, 2, density, atlasImg);
  renderTreesToChannel(generateRidgeTrees(density), RIDGE_PERIOD, RIDGE_TEX_H, out, 3, atlasImg);
  return out;
}

/**
 * Shared 4096×256 RGBA8 layered forest silhouette texture (R = Layer 0 near, G = Layer 1 mid, B = Layer 2 far).
 * Built once per session at default density (1.0); upgraded cleanly once `loadTreeAtlas()` decodes in browser.
 */
export function forestSilhouettePixels(atlasImg: HTMLImageElement | null = loadedAtlasImage): Uint8Array {
  const hasAtlas = atlasImg !== null;
  if (cachedSilhouettePixels && cachedUsedAtlas === hasAtlas) return cachedSilhouettePixels;
  cachedSilhouettePixels = paintForestSilhouettePixels(new Uint8Array(FOREST_TEX_W * FOREST_TEX_H * 4), 1, atlasImg);
  cachedUsedAtlas = hasAtlas;
  return cachedSilhouettePixels;
}

/** Sample bilinearly from channel `ch` of a silhouette pixel buffer at wrapped UV `(u, v)`. */
function sampleSilhouette(buf: Uint8Array, u: number, v: number, ch: 0 | 1 | 2): number {
  const uw = ((u % 1) + 1) % 1;
  const vc = Math.min(1, Math.max(0, v));
  const fx = uw * FOREST_TEX_W - 0.5;
  const fy = vc * FOREST_TEX_H - 0.5;
  const x0 = ((Math.floor(fx) % FOREST_TEX_W) + FOREST_TEX_W) % FOREST_TEX_W;
  const x1 = (x0 + 1) % FOREST_TEX_W;
  const y0 = Math.min(FOREST_TEX_H - 1, Math.max(0, Math.floor(fy)));
  const y1 = Math.min(FOREST_TEX_H - 1, Math.max(0, y0 + 1));
  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const a = buf[(y0 * FOREST_TEX_W + x0) * 4 + ch] / 255;
  const b = buf[(y0 * FOREST_TEX_W + x1) * 4 + ch] / 255;
  const c = buf[(y1 * FOREST_TEX_W + x0) * 4 + ch] / 255;
  const d = buf[(y1 * FOREST_TEX_W + x1) * 4 + ch] / 255;
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}

/** Moon direction in room coordinates given the train's world heading (sky rotates by `-heading`). */
export function moonDirInRoom(heading: number, moonSky: Readonly<V3> = MOON_SKY): V3 {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const [sx, sy, sz] = moonSky;
  return [sx * c - sz * s, sy, sx * s + sz * c];
}

/**
 * CPU twin of `nt_forestTransmittance` in shaders.ts: samples Layers 0 and 1 of the silhouette atlas
 * along moon ray `moonDir` from point `p` at cumulative run distance `travel`, returning transmittance in [0, 1].
 */
export function forestTransmittance(
  p: Readonly<V3>,
  moonDir: Readonly<V3>,
  travel: number,
  layerX0 = FOREST_LAYERS[0].x,
  layerX1 = FOREST_LAYERS[1].x,
  buf = forestSilhouettePixels(),
): number {
  if (Math.abs(moonDir[0]) < 1e-4) return 1;
  const side: -1 | 1 = moonDir[0] > 0 ? 1 : -1;
  const invMx = 1 / moonDir[0];
  let trans = 1;
  const xs = [layerX0, layerX1];

  for (let i = 0; i < 2; i++) {
    const layer = FOREST_LAYERS[i];
    const tHit = (side * xs[i] - p[0]) * invMx;
    if (tHit <= 0) continue;
    const hy = p[1] + tHit * moonDir[1] - GROUND_Y;
    if (hy <= 0 || hy >= layer.h) continue;
    const travelW = ((travel % layer.period) + layer.period) % layer.period;
    const u = (p[2] + tHit * moonDir[2] - travelW) / layer.period + (side > 0 ? layer.rightPhase : 0);
    const v = hy / layer.h;
    const occ = sampleSilhouette(buf, u, v, i as 0 | 1);
    trans *= 1 - occ * layer.shadowWeight;
    if (trans <= 0.02) return 0;
  }
  return trans;
}
