import * as THREE from 'three/webgpu';
import { Fn, attribute, sin, texture, time, uv, vec4 } from 'three/tsl';
import type { HopperShaderUniforms } from './shaders';
import type { WetLight } from './rain';

/**
 * 1980s HONG KONG NEON STREETSCAPE (Nathan Road / Wan Chai / Mong Kok vibes):
 * - Single procedural 1024x1024 bilingual neon signboard atlas (zero external image files!)
 * - ~50 overhanging cantilevered double-sided neon signboards along Greenwich Ave (starting right
 *   at the entrance promenade Z = +32 -> -32), 14th St, the 2F Lantern Footbridge & key corners
 * - Pure TSL animated neon tube glow + subtle 60Hz hum/flicker (0 ms CPU per frame)
 * - Dark iron mounting trusses + strung overhead glowing red/gold 1980s Hong Kong street lanterns
 * - Emits `wetLights` so rain.ts reflects vivid magenta, jade, cyan & tangerine streaks across wet asphalt
 */

interface SignTileDef {
  id: string;
  zh: string;
  en: string;
  bg: string;
  border: string;
  textMain: string;
  textSub: string;
  glowRgb: readonly [number, number, number];
  vertical?: boolean;
  /** Decorative motif on the signboard */
  motif?: 'bat-coin' | 'lantern' | 'wave' | 'star' | 'cinema';
}

const SIGN_TILES: ReadonlyArray<SignTileDef> = [
  {
    id: 'nighthawks-cafe',
    zh: '夜鷹茶餐廳',
    en: 'NIGHTHAWKS CAFE · 24H',
    bg: '#082622',
    border: '#3dffb4',
    textMain: '#ffe07d',
    textSub: '#7fffd4',
    glowRgb: [0.35, 1.0, 0.72],
    motif: 'star',
  },
  {
    id: 'mongkok-pawn',
    zh: '旺角大押',
    en: 'MONG KOK PAWN',
    bg: '#2b0912',
    border: '#ff4268',
    textMain: '#ffd466',
    textSub: '#ff8da8',
    glowRgb: [1.0, 0.28, 0.45],
    motif: 'bat-coin',
  },
  {
    id: 'jade-palace',
    zh: '翡翠大酒樓',
    en: 'JADE PALACE SEAFOOD',
    bg: '#07241e',
    border: '#ff52b8',
    textMain: '#6bffc8',
    textSub: '#ffaad8',
    glowRgb: [1.0, 0.36, 0.76],
    motif: 'lantern',
  },
  {
    id: 'golden-phoenix',
    zh: '金鳳大戲院',
    en: 'GOLDEN PHOENIX CINEMA',
    bg: '#340b0e',
    border: '#ffb845',
    textMain: '#ffe694',
    textSub: '#ff6e5c',
    glowRgb: [1.0, 0.58, 0.26],
    motif: 'cinema',
  },
  {
    id: 'kowloon-tea',
    zh: '九龍冰室',
    en: 'KOWLOON TEA · CHOP SUEY',
    bg: '#0b2236',
    border: '#4deeff',
    textMain: '#fff0a6',
    textSub: '#8af6ff',
    glowRgb: [0.28, 0.9, 1.0],
    motif: 'wave',
  },
  {
    id: 'dai-pai-dong',
    zh: '大排檔燒臘',
    en: 'NOODLES & ROAST DUCK',
    bg: '#2c1108',
    border: '#ff703d',
    textMain: '#ffe275',
    textSub: '#ff9f78',
    glowRgb: [1.0, 0.46, 0.22],
    motif: 'lantern',
  },
  {
    id: 'hong-kong-hotel',
    zh: '香港大酒店',
    en: 'GRAND HONG KONG HOTEL',
    bg: '#1c0c2c',
    border: '#ff64c8',
    textMain: '#ffd878',
    textSub: '#ff9ee0',
    glowRgb: [1.0, 0.4, 0.82],
    motif: 'star',
  },
  {
    id: 'midnight-jazz',
    zh: '蘭桂坊夜總會',
    en: 'MIDNIGHT JAZZ LOUNGE',
    bg: '#101438',
    border: '#5ce6ff',
    textMain: '#ff7ad9',
    textSub: '#9ef2ff',
    glowRgb: [0.85, 0.42, 1.0],
    motif: 'star',
  },
  {
    id: 'harbour-view',
    zh: '維多利亞港',
    en: 'VICTORIA HARBOUR BAR',
    bg: '#072230',
    border: '#44f5c8',
    textMain: '#8af2ff',
    textSub: '#ffe18c',
    glowRgb: [0.26, 0.94, 0.86],
    motif: 'wave',
  },
  {
    id: 'neon-store',
    zh: '霓虹百貨士多',
    en: 'NEON EMPORIUM · 1984',
    bg: '#240b24',
    border: '#ff4f8b',
    textMain: '#7effe0',
    textSub: '#ffd580',
    glowRgb: [1.0, 0.34, 0.58],
    motif: 'lantern',
  },
  {
    id: 'tailor-arcade',
    zh: '上海裁縫行',
    en: 'SHANGHAI BESPOKE TAILOR',
    bg: '#161b34',
    border: '#ffd059',
    textMain: '#fff2b8',
    textSub: '#7ee6ff',
    glowRgb: [1.0, 0.8, 0.34],
    motif: 'cinema',
  },
  {
    id: 'mahjong-parlor',
    zh: '東風麻雀館',
    en: 'EAST WIND CLUB · OPEN',
    bg: '#0c2918',
    border: '#ff5757',
    textMain: '#84ff9e',
    textSub: '#ffe078',
    glowRgb: [0.42, 1.0, 0.55],
    motif: 'bat-coin',
  },
  {
    id: 'vert-cinema',
    zh: '午夜場',
    en: 'LATE SHOW',
    bg: '#2e0814',
    border: '#ff4a75',
    textMain: '#ffe68c',
    textSub: '#ff8ea8',
    glowRgb: [1.0, 0.32, 0.48],
    vertical: true,
  },
  {
    id: 'vert-tea',
    zh: '翡翠茶居',
    en: 'TEA HOUSE',
    bg: '#082820',
    border: '#44ffb8',
    textMain: '#c4ffe8',
    textSub: '#ffd978',
    glowRgb: [0.3, 1.0, 0.72],
    vertical: true,
  },
  {
    id: 'vert-hotel',
    zh: '九龍賓館',
    en: 'HOTEL',
    bg: '#181036',
    border: '#5ce1ff',
    textMain: '#ff8ce0',
    textSub: '#fff0a8',
    glowRgb: [0.42, 0.85, 1.0],
    vertical: true,
  },
  {
    id: 'vert-noodle',
    zh: '雲吞麵',
    en: 'NOODLES',
    bg: '#2c1008',
    border: '#ff9642',
    textMain: '#ffea80',
    textSub: '#ff6e52',
    glowRgb: [1.0, 0.58, 0.25],
    vertical: true,
  },
];

const ATLAS_COLS = 4;
const ATLAS_ROWS = 4;

function createHkNeonAtlas(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 120, 180, 255]);
    const fallback = new THREE.DataTexture(data, 1, 1);
    fallback.needsUpdate = true;
    return fallback;
  }

  const W = 1024;
  const H = 1024;
  const cw = W / ATLAS_COLS;
  const ch = H / ATLAS_ROWS;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, W, H);

    SIGN_TILES.forEach((tile, idx) => {
      const col = idx % ATLAS_COLS;
      const row = Math.floor(idx / ATLAS_COLS);
      const x0 = col * cw;
      const y0 = row * ch;

      ctx.save();
      ctx.beginPath();
      ctx.rect(x0 + 2, y0 + 2, cw - 4, ch - 4);
      ctx.clip();

      // Deep lacquered 80s signboard backing
      ctx.fillStyle = tile.bg;
      ctx.fillRect(x0 + 2, y0 + 2, cw - 4, ch - 4);

      // Subtle inner radial neon wash
      const grad = ctx.createRadialGradient(
        x0 + cw * 0.5,
        y0 + ch * 0.5,
        12,
        x0 + cw * 0.5,
        y0 + ch * 0.5,
        cw * 0.62,
      );
      grad.addColorStop(0, `${tile.border}44`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x0 + 2, y0 + 2, cw - 4, ch - 4);

      // Double neon tube border with bright white-hot core
      ctx.strokeStyle = tile.border;
      ctx.lineWidth = 10;
      ctx.shadowColor = tile.border;
      ctx.shadowBlur = 16;
      ctx.strokeRect(x0 + 14, y0 + 14, cw - 28, ch - 28);

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.shadowBlur = 4;
      ctx.strokeRect(x0 + 14, y0 + 14, cw - 28, ch - 28);

      // Inner accent corners / Hong Kong deco brackets
      ctx.strokeStyle = tile.textSub;
      ctx.lineWidth = 3;
      ctx.strokeRect(x0 + 24, y0 + 24, cw - 48, ch - 48);

      // Optional iconic 80s HK neon motif
      if (tile.motif === 'bat-coin') {
        ctx.strokeStyle = '#ffd466';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x0 + cw * 0.5, y0 + 50, 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeRect(x0 + cw * 0.5 - 6, y0 + 44, 12, 12);
      } else if (tile.motif === 'cinema') {
        ctx.fillStyle = '#ffe694';
        for (let b = 0; b < 7; b++) {
          ctx.beginPath();
          ctx.arc(x0 + 40 + b * 29, y0 + 38, 4.5, 0, Math.PI * 2);
          ctx.arc(x0 + 40 + b * 29, y0 + ch - 38, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (tile.motif === 'wave') {
        ctx.strokeStyle = tile.border;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let wx = 34; wx <= cw - 34; wx += 8) {
          const wy = y0 + ch - 46 + Math.sin(wx * 0.14) * 5;
          if (wx === 34) ctx.moveTo(x0 + wx, wy);
          else ctx.lineTo(x0 + wx, wy);
        }
        ctx.stroke();
      }

      if (tile.vertical) {
        // Vertical Chinese neon characters stacked down the blade sign
        const chars = [...tile.zh];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 46px "Microsoft YaHei", "PingFang TC", "Noto Sans TC", sans-serif';
        ctx.fillStyle = tile.textMain;
        ctx.shadowColor = tile.border;
        ctx.shadowBlur = 14;
        const step = (ch - 104) / Math.max(1, chars.length);
        chars.forEach((chStr, ci) => {
          ctx.fillText(chStr, x0 + cw * 0.5, y0 + 52 + step * (ci + 0.5));
        });
        ctx.font = 'bold 17px "Arial Narrow", sans-serif';
        ctx.fillStyle = tile.textSub;
        ctx.shadowBlur = 6;
        ctx.fillText(tile.en, x0 + cw * 0.5, y0 + ch - 36);
      } else {
        // Horizontal bold bilingual 1980s Hong Kong neon lettering
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 42px "Microsoft YaHei", "PingFang TC", "Noto Sans TC", sans-serif';
        ctx.fillStyle = tile.textMain;
        ctx.shadowColor = tile.border;
        ctx.shadowBlur = 16;
        ctx.fillText(tile.zh, x0 + cw * 0.5, y0 + ch * 0.46);

        // White-hot inner stroke pass for real gas-tube neon punch
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.2;
        ctx.strokeText(tile.zh, x0 + cw * 0.5, y0 + ch * 0.46);

        ctx.font = 'bold 16px "Trebuchet MS", "Arial Narrow", sans-serif';
        ctx.fillStyle = tile.textSub;
        ctx.shadowColor = tile.textSub;
        ctx.shadowBlur = 8;
        ctx.fillText(tile.en, x0 + cw * 0.5, y0 + ch * 0.72);
      }
      ctx.restore();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

interface SignPlacement {
  tileIndex: number;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  /** Y rotation in radians (0 faces ±Z across Greenwich Ave; PI/2 faces ±X along 14th St). */
  ry: number;
  /** Side of the street where the iron mounting bracket reaches back to the facade. */
  anchorX: number;
  anchorZ: number;
  phase: number;
}

export interface HkNeonHandles {
  root: THREE.Group;
  wetLights: WetLight[];
  update: (lampFactor: number) => void;
  dispose: () => void;
}

/**
 * Builds the 1980s Hong Kong overhanging neon canopy, iron trusses, glowing red/gold lantern garlands,
 * and warm shopfront awning strips across Greenwich Ave (right from spawn Z=+33), 14th St & the 2F footbridge.
 * Strictly zero solid colliders on the portal avenue and only ~4 GPU draw calls total.
 */
export function buildHkNeonStreetscape(shaderUniforms: HopperShaderUniforms): HkNeonHandles {
  const root = new THREE.Group();
  root.name = 'hopper-hk-80s-neon';

  const atlas = createHkNeonAtlas();
  const wetLights: WetLight[] = [];

  // Hand-curated iconic 1980s Hong Kong cantilevered neon corridor starting RIGHT at the entrance portal (Z = +32)!
  const placements: SignPlacement[] = [
    // --- ENTRANCE PROMENADE (Z = +31 .. +16, IMMEDIATELY framing the player's arrival view!) ---
    { tileIndex: 0, x: -4.2, y: 6.4, z: 30.5, w: 4.8, h: 2.1, ry: 0, anchorX: -7.8, anchorZ: 30.5, phase: 0.1 },
    { tileIndex: 1, x: 4.2, y: 7.4, z: 28.8, w: 4.6, h: 2.1, ry: 0, anchorX: 7.8, anchorZ: 28.8, phase: 1.4 },
    { tileIndex: 13, x: -5.4, y: 8.8, z: 26.2, w: 1.45, h: 4.6, ry: 0, anchorX: -7.8, anchorZ: 26.2, phase: 2.2 },
    { tileIndex: 2, x: 3.8, y: 10.6, z: 24.8, w: 5.2, h: 2.2, ry: 0, anchorX: 8.0, anchorZ: 24.8, phase: 3.1 },
    // Mounted on the 2F Lantern Footbridge fascia (Z = 24.6 & 21.4, Y = 5.45) — dramatic HK gateway!
    { tileIndex: 6, x: 0.0, y: 5.75, z: 24.72, w: 6.6, h: 1.85, ry: 0, anchorX: 0.0, anchorZ: 24.4, phase: 0.6 },
    { tileIndex: 9, x: 0.0, y: 5.75, z: 21.28, w: 6.4, h: 1.85, ry: 0, anchorX: 0.0, anchorZ: 21.6, phase: 1.9 },
    // Flanking Golden Phoenix / New York Movie & Early Sunday Morning Row (Z = +19 .. +8)
    { tileIndex: 3, x: -4.0, y: 7.8, z: 17.5, w: 5.2, h: 2.2, ry: 0, anchorX: -7.8, anchorZ: 17.5, phase: 2.7 },
    { tileIndex: 5, x: 4.3, y: 6.3, z: 16.2, w: 4.6, h: 2.0, ry: 0, anchorX: 8.0, anchorZ: 16.2, phase: 0.9 },
    { tileIndex: 12, x: -5.5, y: 11.2, z: 13.8, w: 1.5, h: 4.8, ry: 0, anchorX: -8.2, anchorZ: 13.8, phase: 4.1 },
    { tileIndex: 10, x: 4.0, y: 9.8, z: 12.2, w: 4.8, h: 2.0, ry: 0, anchorX: 8.0, anchorZ: 12.2, phase: 3.5 },
    { tileIndex: 7, x: -3.8, y: 6.4, z: 9.2, w: 4.8, h: 2.0, ry: 0, anchorX: -7.6, anchorZ: 9.2, phase: 1.2 },
    { tileIndex: 15, x: 5.4, y: 7.8, z: 8.6, w: 1.4, h: 4.4, ry: 0, anchorX: 8.0, anchorZ: 8.6, phase: 5.0 },

    // --- 14TH ST & NIGHTHAWKS DINER / CHOP SUEY / MOBILGAS CROSSING (Z = -6 .. -31) ---
    { tileIndex: 4, x: -4.0, y: 7.2, z: -7.6, w: 5.0, h: 2.1, ry: 0, anchorX: -7.8, anchorZ: -7.6, phase: 2.0 },
    { tileIndex: 8, x: 4.0, y: 6.8, z: -9.4, w: 4.8, h: 2.0, ry: 0, anchorX: 7.8, anchorZ: -9.4, phase: 4.4 },
    { tileIndex: 14, x: -5.2, y: 10.8, z: -11.5, w: 1.5, h: 4.8, ry: 0, anchorX: -8.0, anchorZ: -11.5, phase: 0.4 },
    { tileIndex: 11, x: 0.0, y: 5.75, z: -10.88, w: 6.2, h: 1.75, ry: 0, anchorX: 0.0, anchorZ: -11.1, phase: 3.8 },
    { tileIndex: 2, x: 4.2, y: 9.4, z: -15.6, w: 5.0, h: 2.1, ry: 0, anchorX: 8.0, anchorZ: -15.6, phase: 1.6 },
    { tileIndex: 1, x: -4.2, y: 6.6, z: -18.8, w: 4.8, h: 2.0, ry: 0, anchorX: -7.8, anchorZ: -18.8, phase: 5.2 },
    { tileIndex: 9, x: 4.0, y: 7.6, z: -24.0, w: 4.8, h: 2.0, ry: 0, anchorX: 7.8, anchorZ: -24.0, phase: 2.9 },
    { tileIndex: 0, x: -3.8, y: 8.2, z: -27.5, w: 5.0, h: 2.1, ry: 0, anchorX: -7.8, anchorZ: -27.5, phase: 0.8 },
    { tileIndex: 6, x: 4.2, y: 10.8, z: -30.0, w: 5.2, h: 2.2, ry: 0, anchorX: 7.8, anchorZ: -30.0, phase: 4.7 },

    // --- 14TH STREET EAST-WEST CORRIDOR (visible left & right as you approach the crossing!) ---
    { tileIndex: 5, x: -16.0, y: 6.8, z: 5.2, w: 4.6, h: 2.0, ry: Math.PI / 2, anchorX: -16.0, anchorZ: 8.8, phase: 1.1 },
    { tileIndex: 7, x: -24.0, y: 8.4, z: -5.4, w: 5.0, h: 2.1, ry: Math.PI / 2, anchorX: -24.0, anchorZ: -9.0, phase: 2.5 },
    { tileIndex: 2, x: -34.0, y: 7.2, z: 5.4, w: 4.8, h: 2.0, ry: Math.PI / 2, anchorX: -34.0, anchorZ: 9.0, phase: 3.9 },
    { tileIndex: 13, x: -46.0, y: 9.6, z: 6.2, w: 1.5, h: 4.8, ry: Math.PI / 2, anchorX: -46.0, anchorZ: 9.4, phase: 0.3 },
    { tileIndex: 4, x: 16.5, y: 7.0, z: 5.2, w: 4.8, h: 2.0, ry: Math.PI / 2, anchorX: 16.5, anchorZ: 8.8, phase: 4.2 },
    { tileIndex: 1, x: 24.5, y: 8.6, z: -5.4, w: 4.8, h: 2.0, ry: Math.PI / 2, anchorX: 24.5, anchorZ: -9.0, phase: 1.8 },
    { tileIndex: 3, x: 35.0, y: 7.4, z: 5.4, w: 5.0, h: 2.1, ry: Math.PI / 2, anchorX: 35.0, anchorZ: 9.0, phase: 5.4 },
    { tileIndex: 12, x: 46.0, y: 9.8, z: 6.2, w: 1.5, h: 4.8, ry: Math.PI / 2, anchorX: 46.0, anchorZ: 9.4, phase: 2.1 },

    // --- SURROUNDING ENTERABLE BLOCKS (Row S2, S1, N1, N2 so the whole city feels alive in 80s HK neon!) ---
    { tileIndex: 8, x: -21.5, y: 8.2, z: 50.8, w: 5.4, h: 2.2, ry: 0, anchorX: -21.5, anchorZ: 54.0, phase: 0.7 },
    { tileIndex: 10, x: 21.5, y: 8.8, z: 50.8, w: 5.4, h: 2.2, ry: 0, anchorX: 21.5, anchorZ: 54.0, phase: 3.3 },
    { tileIndex: 6, x: -51.5, y: 9.5, z: 50.8, w: 5.2, h: 2.2, ry: 0, anchorX: -51.5, anchorZ: 54.0, phase: 1.5 },
    { tileIndex: 9, x: 51.5, y: 9.2, z: 50.8, w: 5.2, h: 2.2, ry: 0, anchorX: 51.5, anchorZ: 54.0, phase: 4.6 },
    { tileIndex: 11, x: -21.5, y: 8.4, z: -50.8, w: 5.4, h: 2.2, ry: 0, anchorX: -21.5, anchorZ: -54.0, phase: 2.4 },
    { tileIndex: 0, x: 21.5, y: 8.6, z: -50.8, w: 5.4, h: 2.2, ry: 0, anchorX: 21.5, anchorZ: -54.0, phase: 5.1 },
    { tileIndex: 14, x: 39.2, y: 11.0, z: 20.0, w: 1.6, h: 5.2, ry: Math.PI / 2, anchorX: 42.0, anchorZ: 20.0, phase: 1.9 },
    { tileIndex: 15, x: -39.2, y: 11.0, z: 20.0, w: 1.6, h: 5.2, ry: Math.PI / 2, anchorX: -42.0, anchorZ: 20.0, phase: 3.7 },
    { tileIndex: 7, x: 39.2, y: 10.6, z: -22.0, w: 4.8, h: 2.1, ry: Math.PI / 2, anchorX: 42.0, anchorZ: -22.0, phase: 0.5 },
    { tileIndex: 2, x: -39.2, y: 10.6, z: -22.0, w: 4.8, h: 2.1, ry: Math.PI / 2, anchorX: -42.0, anchorZ: -22.0, phase: 4.9 },
  ];

  // 1. MERGED DOUBLE-SIDED NEON SIGNBOARDS (1 single GPU draw call for all signboards!)
  const quadsPerSign = 2; // front + back face of thin glowing neon lightbox
  const totalQuads = placements.length * quadsPerSign;
  const positions = new Float32Array(totalQuads * 4 * 3);
  const uvs = new Float32Array(totalQuads * 4 * 2);
  const phases = new Float32Array(totalQuads * 4);
  const indices = new Uint16Array(totalQuads * 6);

  let vIdx = 0;
  let iIdx = 0;

  for (const p of placements) {
    const tile = SIGN_TILES[p.tileIndex % SIGN_TILES.length];
    const col = (p.tileIndex % SIGN_TILES.length) % ATLAS_COLS;
    const row = Math.floor((p.tileIndex % SIGN_TILES.length) / ATLAS_COLS);
    const u0 = (col + 0.015) / ATLAS_COLS;
    const u1 = (col + 0.985) / ATLAS_COLS;
    // Canvas y=0 is top -> WebGL v=1 is top
    const vTop = 1 - (row + 0.015) / ATLAS_ROWS;
    const vBot = 1 - (row + 0.985) / ATLAS_ROWS;

    const cosR = Math.cos(p.ry);
    const sinR = Math.sin(p.ry);
    const hw = p.w * 0.5;
    const hh = p.h * 0.5;
    const halfThick = 0.11;

    // Emit front (+Z local) and back (-Z local) faces
    for (const faceSign of [1, -1] as const) {
      const base = vIdx;
      const localCorners: ReadonlyArray<[number, number, number, number]> =
        faceSign === 1
          ? [
              [-hw, -hh, u0, vBot],
              [hw, -hh, u1, vBot],
              [hw, hh, u1, vTop],
              [-hw, hh, u0, vTop],
            ]
          : [
              [hw, -hh, u0, vBot],
              [-hw, -hh, u1, vBot],
              [-hw, hh, u1, vTop],
              [hw, hh, u0, vTop],
            ];
      const lz = faceSign * halfThick;
      for (const [lx, ly, lu, lv] of localCorners) {
        const wx = p.x + lx * cosR + lz * sinR;
        const wy = p.y + ly;
        const wz = p.z - lx * sinR + lz * cosR;
        positions[vIdx * 3 + 0] = wx;
        positions[vIdx * 3 + 1] = wy;
        positions[vIdx * 3 + 2] = wz;
        uvs[vIdx * 2 + 0] = lu;
        uvs[vIdx * 2 + 1] = lv;
        phases[vIdx] = p.phase;
        vIdx++;
      }
      indices[iIdx++] = base;
      indices[iIdx++] = base + 1;
      indices[iIdx++] = base + 2;
      indices[iIdx++] = base;
      indices[iIdx++] = base + 2;
      indices[iIdx++] = base + 3;
    }

    // Feed vibrant 1980s HK neon reflection light into rain.ts wet-asphalt shader!
    wetLights.push({
      x: p.x,
      y: p.y,
      z: p.z,
      r: tile.glowRgb[0] * 1.45,
      g: tile.glowRgb[1] * 1.45,
      b: tile.glowRgb[2] * 1.45,
    });
  }

  const signGeo = new THREE.BufferGeometry();
  signGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  signGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  signGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  signGeo.setIndex(new THREE.BufferAttribute(indices, 1));
  signGeo.computeBoundingSphere();

  const signMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.FrontSide,
    fog: true,
  });
  signMat.colorNode = Fn(() => {
    const sample = texture(atlas, uv());
    const aPhase = attribute('aPhase', 'float');
    // Subtle 1980s neon tube hum + gentle occasional shimmer on a subset of tubes
    const hum = sin(time.mul(5.5).add(aPhase.mul(9.0))).mul(0.05).add(0.97);
    const boost = shaderUniforms.uLampFactor.mul(0.55).add(0.95).mul(hum);
    return vec4(sample.rgb.mul(boost), 1.0);
  })();

  const signMesh = new THREE.Mesh(signGeo, signMat);
  signMesh.name = 'hk-80s-neon-signboards';
  root.add(signMesh);

  // 2. DARK IRON CANTILEVER TRUSS FRAMES & MOUNTING STRUTS (1 InstancedMesh!)
  const bracketGeo = new THREE.BoxGeometry(1, 1, 1);
  const bracketMat = new THREE.MeshStandardNodeMaterial({
    color: '#1b2228',
    roughness: 0.62,
    metalness: 0.58,
  });
  // 1 lightbox housing + 2 mounting arms per sign
  const brackets = new THREE.InstancedMesh(bracketGeo, bracketMat, placements.length * 3);
  brackets.name = 'hk-80s-neon-brackets';
  const dummy = new THREE.Object3D();
  let bIdx = 0;

  for (const p of placements) {
    // Thin dark metal casing behind/between the two neon faces
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.ry, 0);
    dummy.scale.set(p.w + 0.14, p.h + 0.14, 0.18);
    dummy.updateMatrix();
    brackets.setMatrixAt(bIdx++, dummy.matrix);

    // Top and bottom cantilevered steel arms reaching back to the building facade
    const dx = p.anchorX - p.x;
    const dz = p.anchorZ - p.z;
    const armLen = Math.max(0.25, Math.hypot(dx, dz));
    const midX = (p.x + p.anchorX) * 0.5;
    const midZ = (p.z + p.anchorZ) * 0.5;
    const armYaw = Math.atan2(-dz, dx);

    for (const dy of [-p.h * 0.36, p.h * 0.36]) {
      dummy.position.set(midX, p.y + dy, midZ);
      dummy.rotation.set(0, armYaw, 0);
      dummy.scale.set(armLen, 0.08, 0.08);
      dummy.updateMatrix();
      brackets.setMatrixAt(bIdx++, dummy.matrix);
    }
  }
  brackets.instanceMatrix.needsUpdate = true;
  brackets.computeBoundingSphere();
  root.add(brackets);

  // 3. OVERHEAD 1980s HONG KONG RED & GOLD PAPER LANTERN GARLANDS (1 InstancedMesh!)
  // Strung high across Greenwich Avenue (Y = 5.4 .. 6.2 m) right from the entrance portal down the boulevard
  const lanternRowsZ = [32.5, 27.5, 19.2, 14.2, 9.8, -8.2, -16.5, -24.5, -31.5];
  const lanternsPerRow = 5;
  const totalLanterns = lanternRowsZ.length * lanternsPerRow;
  const lanternGeo = new THREE.SphereGeometry(0.26, 10, 8);
  const lanternMat = new THREE.MeshBasicNodeMaterial({ color: '#ffffff', fog: true });

  const lanterns = new THREE.InstancedMesh(lanternGeo, lanternMat, totalLanterns);
  lanterns.name = 'hk-80s-street-lanterns';
  const colVermilion = new THREE.Color('#ff4536');
  const colGold = new THREE.Color('#ffbe42');
  const colRose = new THREE.Color('#ff5488');
  const lanternPalette = [colVermilion, colGold, colVermilion, colRose, colGold];

  let lIdx = 0;
  for (const rz of lanternRowsZ) {
    for (let k = 0; k < lanternsPerRow; k++) {
      const frac = k / (lanternsPerRow - 1) - 0.5; // -0.5..+0.5
      const lx = frac * 9.2;
      // Gentle catenary sag across the avenue, always well above head height (5.35..6.1 m)
      const sag = (1 - Math.abs(frac) * 2) * 0.65;
      const ly = 6.05 - sag;
      dummy.position.set(lx, ly, rz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1.0, 1.28, 1.0);
      dummy.updateMatrix();
      lanterns.setMatrixAt(lIdx, dummy.matrix);
      lanterns.setColorAt(lIdx, lanternPalette[(lIdx + k) % lanternPalette.length]);
      lIdx++;
    }
    // Add center-row warm vermilion lantern reflection to wet streets
    wetLights.push({ x: 0, y: 5.4, z: rz, r: 1.35, g: 0.46, b: 0.24 });
  }
  lanterns.instanceMatrix.needsUpdate = true;
  if (lanterns.instanceColor) lanterns.instanceColor.needsUpdate = true;
  lanterns.computeBoundingSphere();
  root.add(lanterns);

  // 4. GLOWING NEON STOREFRONT TRIM STRIPS (1 InstancedMesh — bright warm/cyan/magenta tubes along shop awnings!)
  const trimSpecs: ReadonlyArray<{ x: number; y: number; z: number; sx: number; sz: number; col: string }> = [
    // East & West sidewalk shopfront cornice neon tubes from spawn down to the diner
    { x: -6.2, y: 4.15, z: 27.0, sx: 0.12, sz: 11.0, col: '#ff5298' },
    { x: 6.2, y: 4.15, z: 27.0, sx: 0.12, sz: 11.0, col: '#48ffd0' },
    { x: -6.2, y: 4.2, z: 13.8, sx: 0.14, sz: 9.2, col: '#ffbe42' },
    { x: 7.9, y: 4.25, z: 15.6, sx: 0.14, sz: 14.4, col: '#ff6648' },
    { x: -6.2, y: 4.2, z: -11.0, sx: 0.14, sz: 8.8, col: '#44ffc2' },
    { x: 7.4, y: 4.2, z: -14.1, sx: 0.14, sz: 7.2, col: '#ff7048' },
    // 2F Lantern Footbridge edge neon rails
    { x: 0.8, y: 4.46, z: 24.62, sx: 11.8, sz: 0.1, col: '#ffbe42' },
    { x: 0.8, y: 4.46, z: 21.38, sx: 11.8, sz: 0.1, col: '#5ce8ff' },
    // 2F Avenue Skybridge edge neon rails
    { x: 5.0, y: 4.46, z: -10.98, sx: 21.6, sz: 0.1, col: '#ff68a8' },
    { x: 5.0, y: 4.46, z: -14.22, sx: 21.6, sz: 0.1, col: '#44ffd0' },
  ];
  const trimGeo = new THREE.BoxGeometry(1, 0.14, 1);
  const trimMat = new THREE.MeshBasicNodeMaterial({ color: '#ffffff', fog: true });
  const trimMesh = new THREE.InstancedMesh(trimGeo, trimMat, trimSpecs.length);
  trimMesh.name = 'hk-80s-neon-trim-tubes';
  const tmpCol = new THREE.Color();
  trimSpecs.forEach((tr, idx) => {
    dummy.position.set(tr.x, tr.y, tr.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(tr.sx, 1, tr.sz);
    dummy.updateMatrix();
    trimMesh.setMatrixAt(idx, dummy.matrix);
    trimMesh.setColorAt(idx, tmpCol.set(tr.col));
  });
  trimMesh.instanceMatrix.needsUpdate = true;
  if (trimMesh.instanceColor) trimMesh.instanceColor.needsUpdate = true;
  trimMesh.computeBoundingSphere();
  root.add(trimMesh);

  const update = (lampFactor: number) => {
    const b = 1.05 + lampFactor * 0.55;
    lanternMat.color.setRGB(b, b, b);
    trimMat.color.setRGB(b * 1.1, b * 1.1, b * 1.1);
  };
  update(1.0);

  return {
    root,
    wetLights,
    update,
    dispose() {
      signGeo.dispose();
      signMat.dispose();
      atlas.dispose();
      bracketGeo.dispose();
      bracketMat.dispose();
      lanternGeo.dispose();
      lanternMat.dispose();
      trimGeo.dispose();
      trimMat.dispose();
      root.clear();
    },
  };
}
