import * as THREE from 'three/webgpu';
import { attribute, clamp, float, Fn, fract, mix, sin, smoothstep, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { detectIPhoneMode } from './iphoneMode';

type ResourceBag = {
  geo: <T extends THREE.BufferGeometry>(g: T) => T;
  mat: <T extends THREE.Material>(m: T) => T;
  tex: <T extends THREE.Texture>(t: T) => T;
};

export type SignStyle =
  | 'neon-marquee' | 'kanban-vertical' | 'vending' | 'arcade-crt' | 'art-poster'
  | 'industrial-hazard' | 'cloud-nine' | 'menu-board' | 'wayfinder' | 'block32-warning';

export type SignIcon =
  | 'none' | 'dragon' | 'eye' | 'cassette' | 'ramen' | 'rose' | 'fox' | 'moon-cloud'
  | 'lantern' | 'takoyaki' | 'synth' | 'star-mail' | 'casino' | 'hazard' | 'boa-hat'
  | 'asteroid' | 'biplane' | 'arcade' | 'vending';

export interface SignLine {
  text: string;
  color: string;
  size: number;
  y: number;
}

export interface SignDesign {
  width: number;
  height: number;
  bg: string;
  border: string;
  accent?: string;
  style?: SignStyle;
  icon?: SignIcon;
  lines?: SignLine[];
  vendingTitle?: string;
  vendingHeader?: string;
  vendingCans?: string[];
  seed?: number;
}

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AtlasUvRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  px: number;
  py: number;
  pw: number;
  ph: number;
}

const GUTTER = 4;

export class ShelfPacker {
  private shelves: { y: number; height: number; nextX: number }[] = [];
  private nextY = 0;
  private usedPixels = 0;
  private count = 0;
  private readonly padding: number;

  constructor(private readonly width: number, private readonly height: number, padding = GUTTER) {
    this.padding = Number.isFinite(padding) ? Math.max(0, Math.ceil(padding)) : GUTTER;
  }

  alloc(w: number, h: number): PixelRect | null {
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    w = Math.ceil(w);
    h = Math.ceil(h);
    const outerWidth = w + this.padding * 2;
    const outerHeight = h + this.padding * 2;
    if (outerWidth > this.width || outerHeight > this.height) return null;

    let shelf: (typeof this.shelves)[number] | undefined;
    for (const candidate of this.shelves) {
      if (outerHeight > candidate.height || candidate.nextX + outerWidth > this.width) continue;
      if (!shelf || candidate.height < shelf.height) shelf = candidate;
    }
    // Preserve room on a tall shelf for the next kanban when a short shelf can still fit.
    if ((!shelf || shelf.height > outerHeight * 1.5) && this.nextY + outerHeight <= this.height) {
      shelf = { y: this.nextY, height: outerHeight, nextX: 0 };
      this.shelves.push(shelf);
      this.nextY += outerHeight;
    }
    if (!shelf) return null;

    const rect = { x: shelf.nextX + this.padding, y: shelf.y + this.padding, w, h };
    shelf.nextX += outerWidth;
    this.usedPixels += w * h;
    this.count += 1;
    return rect;
  }

  getStats(): { usedPixels: number; totalPixels: number; count: number; occupancy: number } {
    const totalPixels = this.width * this.height;
    return {
      usedPixels: this.usedPixels,
      totalPixels,
      count: this.count,
      occupancy: totalPixels > 0 ? this.usedPixels / totalPixels : 0,
    };
  }
}

type Canvas = CanvasRenderingContext2D;
type GradientStop = [number, string];
type Point = [number, number];

const bounds = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
const positive = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;

function gradient(ctx: Canvas, from: Point, to: Point, stops: GradientStop[]): CanvasGradient {
  const paint = ctx.createLinearGradient(...from, ...to);
  for (const [offset, color] of stops) paint.addColorStop(offset, color);
  return paint;
}

function path(ctx: Canvas, points: Point[], close = false): void {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  if (close) ctx.closePath();
}

function rounded(ctx: Canvas, x: number, y: number, w: number, h: number, radius: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

function oval(ctx: Canvas, x: number, y: number, rx: number, ry = rx): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

function spark(ctx: Canvas, x: number, y: number, r: number): void {
  path(ctx, [[x, y - r], [x + r * .22, y - r * .22], [x + r, y], [x + r * .22, y + r * .22],
    [x, y + r], [x - r * .22, y + r * .22], [x - r, y], [x - r * .22, y - r * .22]], true);
  ctx.fill();
}

function cloud(ctx: Canvas, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - 5 * s, y - 1 * s, x - 4 * s, y - 11 * s, x + 6 * s, y - 11 * s);
  ctx.bezierCurveTo(x + 6 * s, y - 25 * s, x + 25 * s, y - 26 * s, x + 29 * s, y - 13 * s);
  ctx.bezierCurveTo(x + 43 * s, y - 14 * s, x + 45 * s, y, x + 34 * s, y);
  ctx.closePath();
}

function crescent(ctx: Canvas, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r * .2, y - r);
  ctx.bezierCurveTo(x - r * 1.45, y - r, x - r * 1.4, y + r * 1.25, x + r * .3, y + r);
  ctx.quadraticCurveTo(x + r * .8, y + r * .9, x + r, y + r * .35);
  ctx.bezierCurveTo(x - r * .05, y + r * .8, x - r * .52, y - r * .31, x + r * .2, y - r);
  ctx.fill();
}

function lantern(ctx: Canvas, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  oval(ctx, 0, 0, 15, 19);
  ctx.fill();
  ctx.stroke();
  oval(ctx, 0, 0, 7, 19);
  ctx.stroke();
  path(ctx, [[0, -28], [0, -20], [-9, -20], [9, -20]]);
  ctx.stroke();
  path(ctx, [[-9, 20], [9, 20], [0, 20], [0, 29]]);
  ctx.stroke();
  ctx.restore();
}

function drawIcon(
  ctx: Canvas, icon: Exclude<SignIcon, 'none'>, x: number, y: number, size: number,
  ink: string, highlight: string, glow: number,
): void {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 64, size / 64);
  ctx.lineWidth = 2;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.fillStyle = highlight;
  ctx.shadowColor = ink;
  ctx.shadowBlur = glow;

  switch (icon) {
    case 'dragon':
      ctx.beginPath();
      ctx.moveTo(7, 51);
      ctx.bezierCurveTo(42, 63, 51, 39, 27, 38);
      ctx.bezierCurveTo(9, 37, 14, 23, 32, 24);
      ctx.lineTo(39, 15);
      ctx.lineTo(55, 21);
      ctx.lineTo(59, 29);
      ctx.lineTo(43, 29);
      ctx.bezierCurveTo(33, 42, 61, 46, 43, 55);
      ctx.stroke();
      path(ctx, [[30, 23], [26, 12], [37, 18], [45, 7], [46, 17]]);
      ctx.stroke();
      path(ctx, [[57, 27], [63, 20], [62, 32], [56, 35], [50, 34]]);
      ctx.stroke();
      spark(ctx, 12, 15, 5);
      oval(ctx, 44, 22, 2);
      ctx.fill();
      break;
    case 'eye':
      ctx.beginPath();
      ctx.moveTo(4, 32);
      ctx.bezierCurveTo(22, 9, 42, 9, 60, 32);
      ctx.bezierCurveTo(42, 55, 22, 55, 4, 32);
      ctx.stroke();
      oval(ctx, 32, 32, 11);
      ctx.stroke();
      spark(ctx, 32, 32, 8);
      path(ctx, [[14, 12], [18, 18], [32, 14], [32, 6]]);
      ctx.stroke();
      path(ctx, [[50, 12], [46, 18]]);
      ctx.stroke();
      break;
    case 'cassette':
      rounded(ctx, 4, 13, 56, 37, 5);
      ctx.stroke();
      rounded(ctx, 11, 19, 42, 16, 4);
      ctx.fill();
      for (const reel of [21, 43]) {
        oval(ctx, reel, 27, 5);
        ctx.stroke();
      }
      path(ctx, [[15, 49], [21, 40], [43, 40], [49, 49]]);
      ctx.stroke();
      break;
    case 'ramen':
      ctx.beginPath();
      ctx.moveTo(7, 37);
      ctx.quadraticCurveTo(13, 61, 32, 58);
      ctx.quadraticCurveTo(51, 61, 57, 37);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (const steamX of [19, 31, 43]) {
        ctx.beginPath();
        ctx.moveTo(steamX, 31);
        ctx.bezierCurveTo(steamX + 10, 23, steamX - 9, 22, steamX + 2, 14);
        ctx.stroke();
      }
      path(ctx, [[38, 36], [57, 7], [60, 10], [42, 36]]);
      ctx.stroke();
      break;
    case 'rose':
      ctx.beginPath();
      ctx.moveTo(33, 34);
      ctx.quadraticCurveTo(23, 47, 30, 60);
      ctx.quadraticCurveTo(22, 51, 13, 49);
      ctx.moveTo(29, 54);
      ctx.quadraticCurveTo(37, 43, 47, 43);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(34, 36);
      ctx.bezierCurveTo(10, 37, 9, 14, 23, 13);
      ctx.bezierCurveTo(28, 2, 43, 6, 46, 16);
      ctx.bezierCurveTo(57, 23, 44, 37, 34, 36);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(23, 13);
      ctx.bezierCurveTo(38, 37, 47, 15, 33, 16);
      ctx.stroke();
      spark(ctx, 53, 9, 4);
      break;
    case 'fox':
      path(ctx, [[7, 11], [24, 23], [40, 23], [57, 11], [54, 38], [32, 55], [10, 38]], true);
      ctx.fill();
      ctx.stroke();
      path(ctx, [[10, 38], [24, 36], [32, 52], [40, 36], [54, 38]]);
      ctx.stroke();
      path(ctx, [[17, 30], [23, 33]]);
      ctx.stroke();
      path(ctx, [[47, 30], [41, 33]]);
      ctx.stroke();
      break;
    case 'moon-cloud':
      crescent(ctx, 35, 24, 20);
      cloud(ctx, 7, 51, 1.05);
      ctx.stroke();
      spark(ctx, 56, 12, 4);
      spark(ctx, 11, 21, 3);
      break;
    case 'lantern':
      lantern(ctx, 32, 32, .93);
      break;
    case 'takoyaki':
      path(ctx, [[3, 37], [61, 37], [53, 53], [12, 53]], true);
      ctx.stroke();
      for (const ball of [16, 32, 48]) {
        oval(ctx, ball, 35, 8);
        ctx.fill();
        ctx.stroke();
      }
      path(ctx, [[46, 36], [57, 9]]);
      ctx.stroke();
      path(ctx, [[12, 23], [16, 19], [15, 13]]);
      ctx.stroke();
      break;
    case 'synth':
      rounded(ctx, 4, 16, 56, 34, 4);
      ctx.stroke();
      path(ctx, [[10, 27], [16, 27], [20, 21], [25, 29], [30, 22], [35, 26], [53, 26]]);
      ctx.stroke();
      for (let key = 0; key < 7; key++) ctx.fillRect(10 + key * 6.5, 34, 4, 11);
      break;
    case 'star-mail':
      rounded(ctx, 5, 19, 52, 32, 4);
      ctx.stroke();
      path(ctx, [[5, 22], [31, 39], [57, 22]]);
      ctx.stroke();
      path(ctx, [[5, 48], [24, 34]]);
      ctx.stroke();
      path(ctx, [[57, 48], [40, 34]]);
      ctx.stroke();
      spark(ctx, 49, 15, 11);
      break;
    case 'casino':
      rounded(ctx, 11, 6, 42, 52, 5);
      ctx.stroke();
      path(ctx, [[32, 14], [46, 32], [32, 50], [18, 32]], true);
      ctx.fill();
      ctx.stroke();
      spark(ctx, 32, 32, 7);
      break;
    case 'hazard':
      path(ctx, [[32, 7], [60, 54], [4, 54]], true);
      ctx.stroke();
      rounded(ctx, 30, 23, 4, 17, 2);
      ctx.fill();
      oval(ctx, 32, 46, 2.2);
      ctx.fill();
      break;
    case 'boa-hat':
      ctx.beginPath();
      ctx.moveTo(4, 43);
      ctx.bezierCurveTo(27, 41, 15, 21, 32, 20);
      ctx.bezierCurveTo(47, 20, 43, 39, 60, 43);
      ctx.quadraticCurveTo(33, 53, 4, 43);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.setLineDash([2, 3]);
      ctx.moveTo(20, 40);
      ctx.quadraticCurveTo(32, 19, 45, 41);
      ctx.stroke();
      break;
    case 'asteroid':
      oval(ctx, 32, 33, 17);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(32, 35, 27, 8, -.4, 0, Math.PI * 2);
      ctx.stroke();
      oval(ctx, 26, 27, 3, 2);
      ctx.stroke();
      spark(ctx, 50, 12, 5);
      spark(ctx, 11, 16, 3);
      break;
    case 'biplane':
      path(ctx, [[6, 32], [14, 37], [40, 38], [52, 33], [50, 29], [20, 29], [14, 23], [9, 23]], true);
      ctx.fill();
      ctx.stroke();
      path(ctx, [[22, 22], [44, 22], [44, 26], [22, 26]], true);
      ctx.fill();
      ctx.stroke();
      path(ctx, [[24, 38], [20, 44], [43, 44], [39, 38], [37, 23]]);
      ctx.stroke();
      path(ctx, [[55, 22], [53, 41]]);
      ctx.stroke();
      oval(ctx, 26, 48, 4);
      ctx.stroke();
      spark(ctx, 50, 12, 4);
      break;
    case 'arcade':
      rounded(ctx, 10, 11, 44, 44, 9);
      ctx.stroke();
      path(ctx, [[19, 19], [45, 19], [44, 37], [20, 37]], true);
      ctx.stroke();
      path(ctx, [[25, 31], [28, 25], [36, 25], [40, 31]]);
      ctx.stroke();
      oval(ctx, 25, 46, 3);
      ctx.fill();
      oval(ctx, 42, 46, 2.5);
      ctx.fill();
      break;
    case 'vending':
      rounded(ctx, 14, 5, 36, 54, 4);
      ctx.stroke();
      for (const top of [13, 24, 35]) {
        for (const col of [20, 29, 38]) ctx.fillRect(col, top, 5, 7);
      }
      ctx.strokeRect(21, 48, 22, 5);
      break;
  }
  ctx.restore();
}

function atmosphere(ctx: Canvas, design: SignDesign, accent: string, random: () => number): void {
  const { width: w, height: h, bg } = design;
  ctx.fillStyle = gradient(ctx, [0, 0], [0, h], [[0, '#030408'], [.3, bg], [.74, bg], [1, '#020306']]);
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.fillStyle = accent;
  const spill = ctx.createRadialGradient(w * .3, h * .16, 0, w * .3, h * .16, Math.max(w, h) * .75);
  spill.addColorStop(0, '#fff');
  spill.addColorStop(1, '#000');
  // Screening a dim gradient into the paint gives the housing a colored wash.
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = .13;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = spill;
  ctx.globalAlpha = .075;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff12' : '#00000030';
    ctx.fillRect(random() * w, random() * h, w * (.025 + random() * .22), Math.min(w, h) * .004);
  }
}

function sheen(ctx: Canvas, w: number, h: number): void {
  ctx.save();
  ctx.fillStyle = gradient(ctx, [w * .35, 0], [w * .6, h * .5],
    [[0, '#bedaff00'], [.43, '#d8eaff17'], [.67, '#bedaff08'], [1, '#bedaff00']]);
  path(ctx, [[w * .11, 0], [w * .71, 0], [w * .92, h], [w * .49, h]], true);
  ctx.fill();
  ctx.restore();
}

function rivets(ctx: Canvas, w: number, h: number, unit: number): void {
  for (const x of [unit * .07, w - unit * .07]) {
    for (const y of [unit * .07, h - unit * .07]) {
      oval(ctx, x, y, unit * .019);
      ctx.fillStyle = '#9aa4ae';
      ctx.fill();
      ctx.lineWidth = unit * .007;
      ctx.strokeStyle = '#171723';
      path(ctx, [[x - unit * .012, y + unit * .009], [x + unit * .012, y - unit * .009]]);
      ctx.stroke();
    }
  }
}

const SANS = '"Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans CJK JP", system-ui, sans-serif';
const MONO = '"SFMono-Regular", "Menlo", "Noto Sans Mono CJK JP", monospace';
const SERIF = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", Georgia, serif';

function label(
  ctx: Canvas, line: SignLine, x: number, maxWidth: number, maxSize: number,
  face: string, glow: number, core = '#fff6e7',
): void {
  if (!line.text || !Number.isFinite(line.size) || line.size <= 0 || maxSize <= 0) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const size = Math.min(line.size, maxSize);
  ctx.font = `700 ${size}px ${face}`;
  const fittedSize = size * Math.min(1, maxWidth / Math.max(ctx.measureText(line.text).width, 1));
  ctx.font = `700 ${fittedSize}px ${face}`;
  ctx.fillStyle = line.color;
  if (glow > 0) {
    ctx.shadowColor = line.color;
    ctx.shadowBlur = glow;
    ctx.globalAlpha = .72;
    ctx.fillText(line.text, x, line.y, maxWidth);
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
  ctx.fillText(line.text, x, line.y, maxWidth);
  ctx.globalAlpha = glow > 0 ? .26 : .12;
  ctx.strokeStyle = core;
  ctx.lineWidth = fittedSize * .028;
  ctx.strokeText(line.text, x, line.y, maxWidth);
  ctx.restore();
}

function marquee(ctx: Canvas, w: number, h: number, u: number, accent: string, glow: number): void {
  ctx.strokeStyle = '#606981';
  ctx.lineWidth = u * .016;
  rounded(ctx, u * .032, u * .032, w - u * .064, h - u * .064, u * .085);
  ctx.stroke();
  ctx.strokeStyle = accent;
  ctx.globalAlpha = .45;
  ctx.shadowColor = accent;
  ctx.shadowBlur = glow * .55;
  ctx.lineWidth = u * .009;
  ctx.stroke();
  ctx.globalAlpha = 1;
  rounded(ctx, u * .104, u * .104, w - u * .208, h - u * .208, u * .045);
  ctx.strokeStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = glow;
  ctx.lineWidth = u * .034;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#fff7edc9';
  ctx.lineWidth = u * .008;
  ctx.stroke();
  ctx.strokeStyle = accent;
  for (const [x, dx] of [[u * .061, 1], [w - u * .061, -1]]) {
    for (const [y, dy] of [[u * .061, 1], [h - u * .061, -1]]) {
      path(ctx, [[x, y + dy * u * .11], [x, y], [x + dx * u * .11, y], [x + dx * u * .075, y + dy * u * .035],
        [x + dx * u * .036, y + dy * u * .035], [x + dx * u * .036, y + dy * u * .075]]);
      ctx.stroke();
    }
  }
  sheen(ctx, w, h);
}

function kanban(ctx: Canvas, w: number, h: number, u: number, accent: string, glow: number): void {
  ctx.fillStyle = gradient(ctx, [0, 0], [w, 0], [[0, '#11141c'], [.06, '#747e8d'], [.13, '#212631'],
    [.2, '#11152100'], [.8, '#11152100'], [.91, '#4f5965'], [1, '#080b11']]);
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = glow;
  ctx.lineWidth = u * .026;
  rounded(ctx, u * .125, u * .125, w - u * .25, h - u * .25, u * .08);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#a3acbc';
  for (const cy of [h * .2, h * .8]) {
    ctx.fillRect(0, cy, u * .085, u * .13);
    ctx.fillRect(w - u * .085, cy, u * .085, u * .13);
  }
  rivets(ctx, w, h, u);
  sheen(ctx, w, h);
}

function vending(ctx: Canvas, design: SignDesign, accent: string, glow: number): void {
  const w = design.width;
  const h = design.height;
  const u = Math.min(w, h);
  const cans = design.vendingCans?.length ? design.vendingCans : ['#e4536e', '#247bba', '#58a78d', '#ecae4b', '#b787e3'];
  ctx.fillStyle = gradient(ctx, [0, 0], [w, 0], [[0, '#05080d'], [.045, '#5a68a1'], [.1, '#222b45'],
    [.9, '#151b2d'], [.97, '#475b7e'], [1, '#070915']]);
  ctx.fillRect(0, 0, w, h);
  rounded(ctx, w * .085, h * .035, w * .83, h * .122, u * .03);
  ctx.fillStyle = design.vendingHeader ?? accent;
  ctx.shadowColor = ctx.fillStyle;
  ctx.shadowBlur = glow;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = gradient(ctx, [0, h * .035], [0, h * .157], [[0, '#fff9'], [.48, '#fff2'], [.55, '#0002'], [1, '#0007']]);
  ctx.fill();
  const icon = design.icon;
  const hasBadge = icon && icon !== 'none';
  const headerWidth = w * (hasBadge ? .64 : .76);
  if (hasBadge) drawIcon(ctx, icon, w * .15, h * .096, Math.min(w * .09, h * .083), '#33304b', '#fff6e0', 0);
  const title = design.vendingTitle;
  if (title) {
    label(ctx, { text: title, size: h * .065, y: h * .096, color: '#fff9ec' },
      w * (hasBadge ? .55 : .5), headerWidth, u * .13, SANS, glow * .45);
  }

  for (let row = 0; row < 4; row++) {
    const y = h * (.178 + row * .161);
    ctx.fillStyle = gradient(ctx, [0, y], [0, y + h * .155], [[0, '#11192a'], [.18, '#65768d'], [.8, '#172035'], [1, '#070b15']]);
    ctx.fillRect(w * .084, y, w * .832, h * .151);
    ctx.fillStyle = '#a1d7fa';
    ctx.fillRect(w * .097, y + h * .009, w * .806, h * .006);
    for (let col = 0; col < 5; col++) {
      const x = w * (.133 + col * .156);
      const cw = w * .109;
      const cy = y + h * .027;
      const ch = h * .074;
      const paint = cans[(row + col) % cans.length];
      rounded(ctx, x, cy, cw, ch, u * .012);
      ctx.fillStyle = paint;
      ctx.fill();
      ctx.fillStyle = gradient(ctx, [x, 0], [x + cw, 0], [[0, '#0009'], [.23, '#fff9'], [.44, '#fff0'], [.78, '#0001'], [1, '#000b']]);
      ctx.fill();
      oval(ctx, x + cw * .5, cy + ch * .06, cw * .48, ch * .09);
      ctx.fillStyle = '#c5d2dc';
      ctx.fill();
      oval(ctx, x + cw * .57, cy + ch * .055, cw * .14, ch * .045);
      ctx.lineWidth = u * .0025;
      ctx.strokeStyle = '#3d4256';
      ctx.stroke();
      ctx.fillStyle = '#ffffdfc9';
      path(ctx, [[x + cw * .1, cy + ch * .52], [x + cw * .87, cy + ch * .3], [x + cw * .89, cy + ch * .49], [x + cw * .12, cy + ch * .72]], true);
      ctx.fill();
      ctx.fillRect(x + cw * .28, cy + ch * .76, cw * .44, ch * .048);
      ctx.fillStyle = '#030912';
      ctx.fillRect(x, cy + ch * 1.14, cw, h * .025);
      label(ctx, { text: (row + col) % 3 ? '¥120' : '¥150', size: h * .017, y: cy + ch * 1.3, color: '#8afde0' },
        x + cw / 2, cw * .93, h * .017, MONO, 0);
      ctx.fillStyle = '#d9eafd';
      oval(ctx, x + cw * .5, cy + ch * 1.61, cw * .22, h * .004);
      ctx.fill();
    }
  }
  rounded(ctx, w * .13, h * .85, w * .55, h * .105, u * .038);
  ctx.fillStyle = '#070a10';
  ctx.fill();
  ctx.strokeStyle = '#6d7687';
  ctx.lineWidth = u * .012;
  ctx.stroke();
  ctx.fillStyle = '#c0d9ff';
  ctx.fillRect(w * .76, h * .855, w * .11, h * .012);
  ctx.fillStyle = '#53637c';
  ctx.fillRect(w * .76, h * .898, w * .07, h * .041);
  sheen(ctx, w, h);
}

function arcade(ctx: Canvas, w: number, h: number, u: number, accent: string): void {
  const bezel = u * .085;
  rounded(ctx, bezel * .4, bezel * .4, w - bezel * .8, h - bezel * .8, u * .17);
  ctx.fillStyle = gradient(ctx, [0, 0], [0, h], [[0, '#596277'], [.19, '#151926'], [.82, '#060812'], [1, '#3c4453']]);
  ctx.fill();
  ctx.save();
  rounded(ctx, bezel, bezel, w - bezel * 2, h - bezel * 2, u * .12);
  ctx.clip();
  ctx.fillStyle = gradient(ctx, [0, 0], [0, h], [[0, '#0a0b2f'], [.47, '#3b144f'], [.66, '#110b29'], [1, '#0b1325']]);
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = .32;
  ctx.fillStyle = accent;
  oval(ctx, w * .76, h * .53, u * .245);
  ctx.fill();
  ctx.strokeStyle = '#6eeaff';
  ctx.lineWidth = u * .008;
  for (let col = -3; col <= 3; col++) {
    path(ctx, [[w * (.5 + col * .04), h * .62], [w * (.5 + col * .32), h]]);
    ctx.stroke();
  }
  for (const row of [.62, .655, .71, .79, .92]) {
    path(ctx, [[0, h * row], [w, h * row]]);
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#060812';
  ctx.globalAlpha = .45;
  for (let row = 1; row < 29; row++) ctx.fillRect(0, h * row / 29, w, h * .009);
  ctx.globalAlpha = .16;
  for (let col = 1; col < 52; col++) ctx.fillRect(w * col / 52, 0, w * .0026, h);
  ctx.restore();
  sheen(ctx, w, h);
}

function gallery(ctx: Canvas, w: number, h: number, u: number): void {
  rounded(ctx, u * .022, u * .022, w - u * .044, h - u * .044, u * .029);
  ctx.fillStyle = gradient(ctx, [0, 0], [w, h], [[0, '#776046'], [.28, '#201821'], [.65, '#654c3e'], [1, '#1a1016']]);
  ctx.fill();
  ctx.strokeStyle = '#bf9765';
  ctx.lineWidth = u * .009;
  ctx.stroke();
  ctx.fillStyle = '#b5a088';
  ctx.fillRect(u * .058, u * .058, w - u * .116, h - u * .116);
  const spot = ctx.createRadialGradient(w * .45, h * .21, 0, w * .45, h * .21, Math.max(w, h) * .77);
  spot.addColorStop(0, '#68454b');
  spot.addColorStop(.56, '#312438');
  spot.addColorStop(1, '#141521');
  ctx.fillStyle = spot;
  ctx.fillRect(u * .08, u * .08, w - u * .16, h - u * .16);
  ctx.strokeStyle = '#ebcb9455';
  ctx.lineWidth = u * .006;
  ctx.strokeRect(u * .115, u * .115, w - u * .23, h - u * .23);

  ctx.fillStyle = '#e5ba806a';
  spark(ctx, w * .16, h * .21, u * .023);
  spark(ctx, w * .8, h * .27, u * .041);
  spark(ctx, w * .86, h * .47, u * .014);
}

function hazard(ctx: Canvas, w: number, h: number, u: number, accent: string, random: () => number): void {
  ctx.strokeStyle = '#a39478';
  ctx.lineWidth = u * .011;
  ctx.strokeRect(u * .03, u * .03, w - u * .06, h - u * .06);
  for (const y of [u * .04, h - u * .13]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(u * .13, y, w - u * .26, u * .088);
    ctx.clip();
    ctx.fillStyle = '#181413';
    ctx.fillRect(0, y, w, u * .09);
    ctx.fillStyle = '#e3a63e';
    const step = Math.max(u * .15, w / 90);
    for (let x = 0; x < w; x += step) {
      path(ctx, [[x, y], [x + step * .44, y], [x + step * .85, y + u * .09], [x + step * .4, y + u * .09]], true);
      ctx.fill();
    }
    for (let chip = 0; chip < 22; chip++) {
      ctx.fillStyle = '#251709a6';
      ctx.fillRect(random() * w, y + random() * u * .09, u * .036, u * .014);
    }
    ctx.restore();
  }
  ctx.strokeStyle = accent;
  ctx.globalAlpha = .55;
  ctx.lineWidth = u * .008;
  ctx.strokeRect(u * .14, u * .17, w - u * .28, h - u * .34);
  ctx.globalAlpha = 1;
  rivets(ctx, w, h, u);
}

function cloudNine(ctx: Canvas, w: number, h: number, u: number, glow: number, random: () => number): void {
  ctx.fillStyle = gradient(ctx, [0, 0], [0, h], [[0, '#0d0c28'], [.49, '#271f47'], [.86, '#3e294c'], [1, '#25162e']]);
  ctx.fillRect(0, 0, w, h);
  const gilding = gradient(ctx, [0, 0], [w, h], [[0, '#795438'], [.3, '#fbe9aa'], [.55, '#9d6542'], [.82, '#ffe6a1'], [1, '#b4784b']]);
  rounded(ctx, u * .046, u * .046, w - u * .092, h - u * .092, u * .19);
  ctx.strokeStyle = gilding;
  ctx.lineWidth = u * .022;
  ctx.stroke();
  ctx.fillStyle = '#ffd995';
  ctx.strokeStyle = '#f5b864';
  ctx.shadowColor = '#e59558';
  ctx.shadowBlur = glow * .62;
  crescent(ctx, w - u * .22, u * .22, u * .1);
  ctx.globalAlpha = .54;
  for (let star = 0; star < 15; star++) {
    spark(ctx, w * (.1 + random() * .8), h * (.14 + random() * .69), u * (.007 + random() * .018));
  }
  ctx.globalAlpha = .35;
  ctx.fillStyle = '#d5aff9';
  cloud(ctx, u * .1, h - u * .105, u / 86);
  ctx.fill();
  cloud(ctx, w - u * .52, h - u * .1, u / 93);
  ctx.fill();
  ctx.globalAlpha = .78;
  ctx.fillStyle = '#b76b49';
  lantern(ctx, u * .16, u * .235, u * .0036);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

function menu(ctx: Canvas, w: number, h: number, u: number, random: () => number): void {
  ctx.fillStyle = gradient(ctx, [0, 0], [0, h], [[0, '#2d1913'], [.21, '#55321e'], [.62, '#351d19'], [1, '#1f1013']]);
  ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = u * .006;
  for (let grain = 0; grain < 19; grain++) {
    const y = random() * h;
    ctx.strokeStyle = grain % 3 ? '#b57c4b28' : '#160c10ab';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * .33, y - u * .11, w * .63, y + u * .087, w, y - u * .03);
    ctx.stroke();
  }
  ctx.strokeStyle = '#bd8c51';
  ctx.lineWidth = u * .013;
  rounded(ctx, u * .085, u * .085, w - u * .17, h - u * .17, u * .1);
  ctx.stroke();
  ctx.strokeStyle = '#ffbd79a0';
  ctx.lineWidth = u * .008;
  for (const [x, direction] of [[u * .11, 1], [w - u * .11, -1]]) {
    for (const y of [u * .15, h - u * .15]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + direction * u * .08, y - u * .07, x + direction * u * .25, y);
      ctx.stroke();
    }
  }
}

function wayfinder(ctx: Canvas, w: number, h: number, u: number, accent: string, glow: number): void {
  const d = u * .045;
  path(ctx, [[d, d], [w - d * 3, d], [w - d, d * 3], [w - d, h - d], [d * 3, h - d], [d, h - d * 3]], true);
  ctx.strokeStyle = '#9bb8c8';
  ctx.lineWidth = u * .014;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = glow * .6;
  ctx.fillRect(d * 3.5, h - d * 2.9, w - d * 7, u * .026);
  for (const [x, direction] of [[u * .12, -1], [w - u * .12, 1]]) {
    const y = h * .49;
    path(ctx, [[x - direction * u * .035, y - u * .057], [x + direction * u * .02, y],
      [x - direction * u * .035, y + u * .057]], false);
    ctx.strokeStyle = accent;
    ctx.lineWidth = u * .021;
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
}

function block32(ctx: Canvas, w: number, h: number, u: number): void {
  const radius = Math.max(u * .11, w / 45, h / 45);
  ctx.strokeStyle = '#56f7ff3b';
  ctx.lineWidth = u * .005;
  for (let col = 0; col * radius * 1.5 < w + radius; col++) {
    for (let row = 0; row * radius * 1.73 < h + radius; row++) {
      const x = col * radius * 1.5;
      const y = (row + (col % 2) * .5) * radius * 1.73;
      path(ctx, [[x - radius, y], [x - radius / 2, y - radius * .865],
        [x + radius / 2, y - radius * .865], [x + radius, y]], false);
      ctx.stroke();
    }
  }
  const d = u * .055;
  path(ctx, [[d, d * 3], [d * 3, d], [w - d * 3, d], [w - d, d * 3],
    [w - d, h - d * 3], [w - d * 3, h - d], [d * 3, h - d], [d, h - d * 3]], true);
  ctx.strokeStyle = '#74f7fa';
  ctx.lineWidth = u * .019;
  ctx.stroke();
  const warning = gradient(ctx, [0, 0], [w, 0], [[0, '#ff6365'], [.35, '#a4234c'], [1, '#ff8c70']]);
  ctx.fillStyle = warning;
  ctx.fillRect(w * .145, d * 1.4, w * .33, d * .7);
  ctx.fillRect(w * .61, h - d * 2.1, w * .245, d * .7);
  ctx.fillStyle = '#5ff0ff36';
  ctx.fillRect(w * .02, h * .29, w * .24, d * .35);
  ctx.fillRect(w * .73, h * .74, w * .24, d * .23);
}

function decorations(
  ctx: Canvas, design: SignDesign, style: SignStyle, accent: string, glow: number, random: () => number,
): void {
  const { width: w, height: h } = design;
  const u = Math.min(w, h);
  atmosphere(ctx, design, accent, random);
  switch (style) {
    case 'neon-marquee': marquee(ctx, w, h, u, accent, glow); break;
    case 'kanban-vertical': kanban(ctx, w, h, u, accent, glow); break;
    case 'vending': vending(ctx, design, accent, glow); break;
    case 'arcade-crt': arcade(ctx, w, h, u, accent); break;
    case 'art-poster': gallery(ctx, w, h, u); break;
    case 'industrial-hazard': hazard(ctx, w, h, u, accent, random); break;
    case 'cloud-nine': cloudNine(ctx, w, h, u, glow, random); break;
    case 'menu-board': menu(ctx, w, h, u, random); break;
    case 'wayfinder': wayfinder(ctx, w, h, u, accent, glow); break;
    case 'block32-warning': block32(ctx, w, h, u); break;
  }
}

function signContent(ctx: Canvas, design: SignDesign, style: SignStyle, accent: string, glow: number): void {
  const { width: w, height: h } = design;
  const u = Math.min(w, h);
  const lines = (design.lines ?? []).filter(line =>
    line.text && Number.isFinite(line.y) && Number.isFinite(line.size) && line.size > 0,
  ).sort((a, b) => a.y - b.y);
  const icon = design.icon;
  const margin = u * (style === 'wayfinder' ? .19 : .14);
  const vertical = style === 'kanban-vertical' && h > w * 1.25;
  const poster = style === 'art-poster';
  const face = poster || style === 'menu-board' || style === 'cloud-nine' ? SERIF
    : style === 'industrial-hazard' || style === 'arcade-crt' || style === 'block32-warning' ? MONO : SANS;
  const textGlow = poster ? 0 : glow * .68;
  const bodyStart = margin;
  const bodyEnd = h - margin;
  const labels = lines.map((line, index) => {
    const above = lines[index - 1];
    const below = lines[index + 1];
    const from = above ? bounds((above.y + line.y) / 2, bodyStart, bodyEnd) : bodyStart;
    const to = below ? bounds((below.y + line.y) / 2, from, bodyEnd) : bodyEnd;
    const glyphs = vertical && /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー\s]+$/u.test(line.text)
      ? Array.from(line.text).filter(glyph => glyph.trim())
      : [line.text];
    const size = Math.min(line.size, (to - from) * .92 / glyphs.length, u * .74);
    const block = size * glyphs.length;
    return { line, glyphs, size, block, y: bounds(line.y, from + block / 2, to - block / 2) };
  });

  let textLeft = margin;
  if (icon && icon !== 'none' && style !== 'vending') {
    let gapStart = bodyStart;
    let gapEnd = bodyStart;
    let last = bodyStart;
    for (const row of labels) {
      const top = row.y - row.block * .53;
      if (top - last > gapEnd - gapStart) [gapStart, gapEnd] = [last, top];
      last = Math.max(last, row.y + row.block * .53);
    }
    if (bodyEnd - last > gapEnd - gapStart) [gapStart, gapEnd] = [last, bodyEnd];

    const gap = gapEnd - gapStart;
    const inColumn = gap >= u * (poster ? .23 : .38) || labels.length === 0;
    const size = inColumn
      ? Math.min(gap * .87, u * (poster ? .73 : .62))
      : Math.min(u * (w > h * 1.3 ? .59 : .31), w * .27);
    if (!inColumn) textLeft += size + u * .04;
    drawIcon(ctx, icon, inColumn ? w / 2 : margin + size / 2, inColumn ? (gapStart + gapEnd) / 2 : h / 2,
      size, poster ? '#f0cf9b' : accent, poster ? accent : '#fff0c9', poster ? 0 : glow * .46);
  }

  const textWidth = w - textLeft - margin;
  const textCenter = textLeft + textWidth / 2;
  for (const row of labels) {
    row.glyphs.forEach((glyph, index) => {
      const y = row.y + (index + .5 - row.glyphs.length / 2) * row.size;
      label(ctx, { ...row.line, text: glyph, y }, textCenter, textWidth, row.size, face, textGlow);
    });
  }
}

function renderTile(ctx: Canvas, rect: PixelRect, design: SignDesign): void {
  const { x, y, w, h } = rect;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);
  ctx.scale(w / design.width, h / design.height);
  const accent = design.accent ?? design.border;
  const style = design.style ?? 'neon-marquee';
  const glow = bounds(Math.min(w, h) * .075, .6, 9);
  let seed = (design.seed ?? x * 73856093 + y * 19349663) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  decorations(ctx, design, style, accent, glow, random);
  signContent(ctx, design, style, accent, glow);
  ctx.restore();
}

function extendTileEdges(ctx: Canvas, { x, y, w, h }: PixelRect): void {
  // Copy the outer texels into the guard band so the first mip levels sample the same paint.
  const right = x + w;
  const bottom = y + h;
  const canvas = ctx.canvas;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, x, y, 1, h, x - GUTTER, y, GUTTER, h);
  ctx.drawImage(canvas, right - 1, y, 1, h, right, y, GUTTER, h);
  ctx.drawImage(canvas, x - GUTTER, y, w + GUTTER * 2, 1, x - GUTTER, y - GUTTER, w + GUTTER * 2, GUTTER);
  ctx.drawImage(canvas, x - GUTTER, bottom - 1, w + GUTTER * 2, 1, x - GUTTER, bottom, w + GUTTER * 2, GUTTER);
  ctx.restore();
}

interface SignEffects {
  emissive?: number;
  flickerSeed?: number;
  flickerAmt?: number;
}

interface SignMeshOptions extends SignEffects {
  worldW: number;
  worldH: number;
  x: number;
  y: number;
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
  materialOverride?: THREE.Material;
}

interface IsolatedMaterialOptions {
  transparent?: boolean;
  opacity?: number;
  doubleSide?: boolean;
}

export interface SignAtlasHandle {
  registerSign(design: SignDesign): AtlasUvRect;
  createPlaneGeometry(rect: AtlasUvRect, worldW: number, worldH: number, opts?: SignEffects): THREE.BufferGeometry;
  /** With a material override the mesh remains independent after finalization. */
  addSignMesh(parent: THREE.Object3D, design: SignDesign, opts: SignMeshOptions): THREE.Mesh;
  /** Mounts an already-registered atlas tile and queues it for static sign batching. */
  addSignQuad(parent: THREE.Object3D, rect: AtlasUvRect, opts: SignMeshOptions): THREE.Mesh;
  createIsolatedMaterial(opts?: IsolatedMaterialOptions): THREE.MeshBasicMaterial;
  /** Paints the atlas and merges static sign meshes per scene root. */
  finalize(): void;
  /** Async variant yielding via `breathe()` between tiles to keep neighboring room frames smooth. */
  finalizeAsync(yieldFn?: () => Promise<void>): Promise<void>;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly texture: THREE.Texture;
  readonly uDaylight: { value: number };
  getSignCount(): number;
}

function atlasMaterial(atlas: THREE.Texture, size: number, daylight: ReturnType<typeof uniform<'float'>>): THREE.MeshBasicNodeMaterial {
  // Expose map for UV-aware tooling. colorNode overrides the default map sampling.
  const material = new THREE.MeshBasicNodeMaterial({ map: atlas, side: THREE.DoubleSide, toneMapped: false });
  material.colorNode = Fn((builder) => {
    const coord = uv();
    const fx = builder.geometry.hasAttribute('color') ? attribute('color', 'vec3') : vec3(.5, 0, 0);
    const texel = texture(atlas, coord);
    const phase = time.mul(19).add(fx.y.mul(47));
    const buzz = sin(phase).mul(.045).add(sin(phase.mul(1.71)).mul(.024));
    const flicker = float(1).add(buzz.mul(fx.z));

    const row = coord.y.mul(size * .36);
    const scanVisibility = float(1).sub(smoothstep(.16, .48, row.fwidth()));
    const scan = float(1).sub(smoothstep(.66, .94, fract(row.add(time.mul(.9))))
      .mul(scanVisibility).mul(.045));

    const sweepPhase = fract(coord.dot(vec2(1.31, .82)).add(fx.y).sub(time.mul(.074)));
    const sweep = smoothstep(.24, .37, sweepPhase).mul(float(1).sub(smoothstep(.37, .52, sweepPhase)));
    const tint = mix(vec3(.072, .034, .012), vec3(.012, .034, .071), fx.y);
    const exposure = mix(float(1.18), float(.88), clamp(daylight, 0, 1));
    const gain = float(.78).add(fx.x.mul(.74)).mul(flicker).mul(scan).mul(exposure);
    return vec4(texel.rgb.mul(gain).add(tint.mul(sweep).mul(texel.rgb)), texel.a);
  })();
  return material;
}

function ancestry(node: THREE.Object3D): THREE.Object3D[] {
  const ancestors: THREE.Object3D[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) ancestors.push(parent);
  return ancestors;
}

export class SignAtlas implements SignAtlasHandle {
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly texture: THREE.Texture;
  readonly uDaylight = uniform(0);
  private readonly size: number;
  private readonly scale: number;
  private readonly context: Canvas | null;
  private readonly packer: ShelfPacker;
  private readonly fallback: PixelRect;
  private readonly pixelBudget: number;
  private tiles: { rect: PixelRect; design: SignDesign }[] = [];
  private pendingMeshes: THREE.Mesh[] = [];
  private batches: THREE.Mesh[] = [];
  private paintedFallback = false;
  private signCount = 0;

  constructor(private readonly res: ResourceBag, options?: { size?: number; scale?: number }) {
    const mobile = detectIPhoneMode().tier === 'iphone';
    this.size = Math.max(16, Math.floor(positive(options?.size, mobile ? 1024 : 2048)));
    this.scale = positive(options?.scale, this.size / 3072);
    this.pixelBudget = this.size ** 2 * .71 / 110;
    this.packer = new ShelfPacker(this.size, this.size, GUTTER);
    // Reserve a visible missing-sign tile even if every shelf later fills.
    this.fallback = this.packer.alloc(Math.max(1, Math.floor(this.size / 40)), Math.max(1, Math.floor(this.size / 96)))!;

    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (canvas) canvas.width = canvas.height = this.size;
    this.context = canvas?.getContext('2d', { alpha: false }) ?? null;
    const atlas = canvas && this.context
      ? new THREE.CanvasTexture(canvas)
      : new THREE.DataTexture(new Uint8Array([200, 100, 190, 255]), 1, 1);
    atlas.name = 'Sector 9 sign atlas';
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.magFilter = THREE.LinearFilter;
    atlas.minFilter = THREE.LinearMipmapLinearFilter;
    atlas.generateMipmaps = true;
    atlas.anisotropy = 2;
    atlas.needsUpdate = true;
    this.texture = res.tex(atlas);
    this.material = res.mat(atlasMaterial(atlas, this.size, this.uDaylight));
  }

  registerSign(design: SignDesign): AtlasUvRect {
    const width = positive(design.width, 1);
    const height = positive(design.height, 1);
    const longEdge = Math.max(width, height);
    const shortRelativeEdge = Math.min(width, height) / longEdge;
    // Limit the costliest tiles before placement while preserving their aspect ratio.
    // Subtract the guard bands because they compete with image pixels for shelf space.
    const imageBudget = Math.max(1, (Math.sqrt(this.pixelBudget) - GUTTER * 2) ** 2);
    let longest = Math.min(longEdge * this.scale, this.size - GUTTER * 2, Math.sqrt(imageBudget / shortRelativeEdge));
    let tile: PixelRect | null = null;
    do {
      const w = Math.max(1, Math.round(longest * (width / longEdge)));
      const h = Math.max(1, Math.round(longest * (height / longEdge)));
      tile = this.packer.alloc(w, h);
      longest *= .77;
    } while (!tile && longest >= 4);

    this.signCount++;
    if (tile) this.tiles.push({ rect: tile, design: { ...design, width, height } });
    const { x, y, w, h } = tile ?? this.fallback;
    // Canvas rows start at the top. Three's V=1 samples that edge with CanvasTexture.flipY.
    // Inset half a texel to keep UV endpoints on the tile's own image.
    return {
      u0: (x + .5) / this.size,
      v0: 1 - (y + h - .5) / this.size,
      u1: (x + w - .5) / this.size,
      v1: 1 - (y + .5) / this.size,
      px: x,
      py: y,
      pw: w,
      ph: h,
    };
  }

  createPlaneGeometry(rect: AtlasUvRect, worldW: number, worldH: number, opts?: SignEffects): THREE.BufferGeometry {
    const geometry = new THREE.PlaneGeometry(worldW, worldH);
    const coords = geometry.getAttribute('uv');
    const effects = new Float32Array(coords.count * 3);
    const emissive = bounds((opts?.emissive ?? 1) / 2, 0, 1);
    const tileSeed = ((rect.px * 73856093 ^ rect.py * 19349663) >>> 0) / 4294967296;
    const inputSeed = opts?.flickerSeed ?? tileSeed;
    const seed = inputSeed >= 0 && inputSeed <= 1 ? inputSeed : inputSeed - Math.floor(inputSeed);
    const amount = bounds(opts?.flickerAmt ?? .45, 0, 1);
    for (let i = 0; i < coords.count; i++) {
      const u = THREE.MathUtils.lerp(rect.u0, rect.u1, coords.getX(i));
      const v = THREE.MathUtils.lerp(rect.v0, rect.v1, coords.getY(i));
      coords.setXY(i, u, v);
      effects.set([emissive, seed, amount], i * 3);
    }
    // The shader reads color as data. Keep automatic vertex-color tinting disabled.
    geometry.setAttribute('color', new THREE.BufferAttribute(effects, 3));
    return this.res.geo(geometry);
  }

  addSignMesh(parent: THREE.Object3D, design: SignDesign, opts: SignMeshOptions): THREE.Mesh {
    const rect = this.registerSign(design);
    return this.addSignQuad(parent, rect, opts);
  }

  addSignQuad(parent: THREE.Object3D, rect: AtlasUvRect, opts: SignMeshOptions): THREE.Mesh {
    const geometry = this.createPlaneGeometry(rect, opts.worldW, opts.worldH, opts);
    const mesh = new THREE.Mesh(geometry, opts.materialOverride ?? this.material);
    mesh.position.set(opts.x, opts.y, opts.z);
    mesh.rotation.set(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0);
    parent.add(mesh);
    if (!opts.materialOverride) this.pendingMeshes.push(mesh);
    return mesh;
  }

  createIsolatedMaterial(opts?: IsolatedMaterialOptions): THREE.MeshBasicMaterial {
    const opacity = opts?.opacity ?? 1;
    return this.res.mat(new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: opts?.transparent ?? opacity < 1,
      opacity,
      side: opts?.doubleSide === false ? THREE.FrontSide : THREE.DoubleSide,
      toneMapped: false,
    }));
  }

  getSignCount(): number {
    return this.signCount;
  }

  finalize(): void {
    const ctx = this.context;
    if (ctx && (!this.paintedFallback || this.tiles.length)) {
      if (!this.paintedFallback) {
        const { x, y, w, h } = this.fallback;
        ctx.fillStyle = '#1c102b';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#ed75b2';
        ctx.fillRect(x, y + Math.floor(h * .45), w, Math.max(1, Math.floor(h * .1)));
        extendTileEdges(ctx, this.fallback);
        this.paintedFallback = true;
      }
      for (const { rect, design } of this.tiles) {
        renderTile(ctx, rect, design);
        extendTileEdges(ctx, rect);
      }
      this.texture.needsUpdate = true;
    }
    this.tiles = [];
    this.mergeStaticMeshes();
  }

  async finalizeAsync(yieldFn?: () => Promise<void>): Promise<void> {
    const ctx = this.context;
    if (ctx && (!this.paintedFallback || this.tiles.length)) {
      if (!this.paintedFallback) {
        const { x, y, w, h } = this.fallback;
        ctx.fillStyle = '#1c102b';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#ed75b2';
        ctx.fillRect(x, y + Math.floor(h * .45), w, Math.max(1, Math.floor(h * .1)));
        extendTileEdges(ctx, this.fallback);
        this.paintedFallback = true;
      }
      for (let i = 0; i < this.tiles.length; i++) {
        const { rect, design } = this.tiles[i];
        renderTile(ctx, rect, design);
        extendTileEdges(ctx, rect);
        if (yieldFn && (i & 3) === 3) {
          await yieldFn();
        }
      }
      this.texture.needsUpdate = true;
    }
    this.tiles = [];
    this.mergeStaticMeshes();
  }

  private mergeStaticMeshes(): void {
    if (!this.pendingMeshes.length) return;
    const byRoot = new Map<THREE.Object3D, { mesh: THREE.Mesh; parents: THREE.Object3D[] }[]>();
    for (const mesh of [...this.batches, ...this.pendingMeshes]) {
      // An override or a mesh with attachments must remain independently controllable.
      if (mesh.material !== this.material || !mesh.visible || mesh.children.length || !mesh.parent) continue;
      const parents = ancestry(mesh);
      if (parents.some(parent => !parent.visible)) continue;
      const root = parents[parents.length - 1];
      const entries = byRoot.get(root) ?? [];
      entries.push({ mesh, parents });
      byRoot.set(root, entries);
    }
    this.pendingMeshes = [];
    this.batches = [];
    for (const entries of byRoot.values()) {
      if (entries.length === 1) {
        this.batches.push(entries[0].mesh);
        continue;
      }
      const parent = entries[0].parents.find(candidate =>
        entries.every(entry => entry.parents.includes(candidate)),
      )!;
      parent.updateWorldMatrix(true, false);
      const inverse = parent.matrixWorld.clone().invert();
      const transform = new THREE.Matrix4();
      const sources = entries.map(({ mesh }) => {
        mesh.updateWorldMatrix(true, false);
        transform.multiplyMatrices(inverse, mesh.matrixWorld);
        return mesh.geometry.clone().applyMatrix4(transform);
      });
      const merged = mergeGeometries(sources);
      sources.forEach(source => source.dispose());
      if (!merged) continue;
      merged.computeBoundingSphere();
      const batch = new THREE.Mesh(this.res.geo(merged), this.material);
      batch.name = 'Sector 9 static signs';
      parent.add(batch);
      this.batches.push(batch);
      for (const { mesh } of entries) mesh.removeFromParent();
    }
  }
}

export function createSignAtlas(res: ResourceBag, options?: { size?: number; scale?: number }): SignAtlasHandle {
  return new SignAtlas(res, options);
}
