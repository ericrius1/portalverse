import { paperTile } from './paper';
import story from './the-bottle-imp.txt?raw';

const plates = import.meta.glob<string>('./plate-*.avif', { eager: true, query: '?url', import: 'default' });
export const W = 840, H = 1120;
const BODY_FONT = '35px Georgia, serif';
const INNER_MARGIN = 84, OUTER_MARGIN = 96;
const BODY_WIDTH = W - INNER_MARGIN - OUTER_MARGIN;
const LINES_PER_PAGE = 18;
const INDENT = '　';
export type Page =
  | { kind: 'cover' | 'title' }
  | { kind: 'text'; lines: string[] }
  | { kind: 'plate'; url: string; caption: string };

let edition: Page[] | undefined;

/** Typeset only when someone opens the book. Every mount can reuse these lines. */
export function pages(): Page[] {
  if (edition) return edition;
  const pen = document.createElement('canvas').getContext('2d')!;
  pen.font = BODY_FONT;
  const result: Page[] = [{ kind: 'cover' }, { kind: 'title' }];
  let lines: string[] = [];
  function finish() {
    // Share the text before each plate across its pages so the last page
    // doesn't get just the overflow from a full page.
    let start = 0;
    while (start < lines.length) {
      const remaining = lines.length - start;
      const pagesLeft = Math.ceil(remaining / LINES_PER_PAGE);
      let end = start + Math.ceil(remaining / pagesLeft);
      // Break between paragraphs, or leave at least two lines on each
      // side of a split paragraph. Indents mark the original paragraphs.
      while (end > start + 1 && end < lines.length && !lines[end].startsWith(INDENT) &&
        (lines[end - 1].startsWith(INDENT) || lines[end + 1]?.startsWith(INDENT))) {
        end--;
      }
      result.push({ kind: 'text', lines: lines.slice(start, end) });
      start = end;
    }
    lines = [];
  }
  const widths = new Map<string, number>();
  const space = pen.measureText(' ').width;
  for (const paragraph of story.trim().split(/\n\s*\n/)) {
    const plate = paragraph.match(/^\[Plate (\d+)\] (.+)$/s);
    if (plate) {
      finish();
      result.push({ kind: 'plate', url: plates[`./plate-${plate[1]}.avif`], caption: plate[2] });
      continue;
    }
    let line = INDENT, width = pen.measureText(line).width;
    for (const word of paragraph.trim().split(/\s+/)) {
      let advance = widths.get(word);
      if (advance === undefined) {
        advance = pen.measureText(word).width;
        widths.set(word, advance);
      }
      if (width + advance > BODY_WIDTH && line.trim()) {
        lines.push(line.trimEnd());
        line = '';
        width = 0;
      }
      line += word + ' ';
      width += advance + space;
    }
    lines.push(line.trimEnd());
    if (paragraph.startsWith('Note.—')) finish();
  }
  finish();
  return edition = result;
}

function title(g: CanvasRenderingContext2D) {
  const gold = '#855e35';
  g.strokeStyle = gold;
  for (const inset of [32, 42]) {
    g.lineWidth = inset === 32 ? 4 : 1.5;
    g.strokeRect(inset, inset, W - 2 * inset, H - 2 * inset);
  }
  g.fillStyle = gold;
  g.textAlign = 'center';
  g.font = '28px Georgia, serif';
  g.fillText('I S L A N D   N I G H T S’', W / 2, 158);
  g.fillText('E N T E R T A I N M E N T S', W / 2, 207);
  g.font = 'italic 86px Georgia, serif';
  g.fillText('The Bottle Imp', W / 2, 394);

  // A gilt outline of Keawe's round-bellied bottle and the flame within.
  g.save();
  g.translate(W / 2, 640);
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(-20,-113); g.lineTo(20,-113); g.lineTo(20,-97); g.lineTo(14,-97); g.lineTo(14,-50);
  g.bezierCurveTo(14,-22,76,-23,76,45); g.bezierCurveTo(76,124,-76,124,-76,45);
  g.bezierCurveTo(-76,-23,-14,-22,-14,-50); g.lineTo(-14,-97); g.lineTo(-20,-97);
  g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(-4,73); g.bezierCurveTo(-43,54,5,33,0,5);
  g.bezierCurveTo(37,40,22,64,-4,73); g.fill();
  g.restore();

  g.font = '38px Georgia, serif';
  g.fillText('Robert Louis Stevenson', W / 2, 907);
  g.font = 'italic 26px Georgia, serif';
  g.fillText('Illustrated by William Hatherell', W / 2, 971);
}

function hash2(ix: number, iy: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + 1893) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Soften crisp vector ink into subtly worn letterpress on rag paper. */
export function wearTitleInk(data: Uint8ClampedArray, width: number, height: number): void {
  const srcA = new Uint8Array(width * height);
  for (let i = 0; i < srcA.length; i++) srcA[i] = data[i * 4 + 3];

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    const ny = (y / height - 0.5) * 2;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const c = srcA[i];
      const n = srcA[i - width], s = srcA[i + width], w = srcA[i - 1], e = srcA[i + 1];
      const nw = srcA[i - width - 1], ne = srcA[i - width + 1], sw = srcA[i + width - 1], se = srcA[i + width + 1];
      if ((c | n | s | w | e | nw | ne | sw | se) === 0) continue;

      const nx = (x / width - 0.5) * 2;
      const broad = valueNoise(x / 165 + 4.2, y / 165 + 1.8);
      const medium = valueNoise(x / 36 + 13.7, y / 36 + 7.3);
      const tooth = valueNoise(x / 5.2 + 31.1, y / 5.2 + 19.4);
      const grain = valueNoise(x / 1.8 + 71.3, y / 1.8 + 53.9);

      // Tiny fiber-modulated ink bleed takes off the hard vector edge without blurring type.
      const neighbor = (n + s + w + e) * 0.18 + (nw + ne + sw + se) * 0.07;
      const absorb = 0.08 + 0.11 * tooth;
      const bleed = Math.min(255, c * (1 - absorb * 0.55) + neighbor * absorb);

      // Gentle multi-scale rub and paper-tooth skips, slightly stronger toward outer corners.
      const r = Math.min(1, Math.hypot(nx * 0.92, ny * 0.92));
      const edgeWear = r * r * 0.10 + Math.max(0, -nx) * 0.04;
      const broadFade = 0.78 + 0.28 * broad - edgeWear;
      const mottle = 0.88 + 0.20 * medium;
      const fineTooth = tooth * 0.58 + grain * 0.42;
      const edgeFactor = 1 - Math.min(1, bleed / 255);
      const paperBite = 0.74 + 0.26 * smoothstep(0.18, 0.56, fineTooth) - edgeFactor * (1 - grain) * 0.26;
      const fade = Math.max(0.42, Math.min(0.98, broadFade * mottle * paperBite));

      const tone = (medium - 0.5) * 16 + (grain - 0.5) * 10;
      const p = i * 4;
      data[p] = Math.round(128 + tone);
      data[p + 1] = Math.round(89 + tone * 0.75);
      data[p + 2] = Math.round(48 + tone * 0.5);
      data[p + 3] = Math.round(bleed * fade);
    }
  }
}

function drawWornTitle(g: CanvasRenderingContext2D) {
  const ink = document.createElement('canvas');
  ink.width = W;
  ink.height = H;
  const ig = ink.getContext('2d')!;
  const scale = 0.8;
  ig.translate(W * (1 - scale) / 2, H * (1 - scale) / 2);
  ig.scale(scale, scale);
  title(ig);
  const image = ig.getImageData(0, 0, W, H);
  wearTitleInk(image.data, W, H);
  ig.putImageData(image, 0, 0);
  g.save();
  g.globalCompositeOperation = 'multiply';
  g.drawImage(ink, 0, 0, W, H);
  g.restore();
}

export function drawPage(g: CanvasRenderingContext2D, page: Page | undefined, number: number, image?: HTMLImageElement) {
  g.save();
  g.scale(g.canvas.width / W, g.canvas.height / H);
  const grain = g.createPattern(paperTile(), 'repeat')!;
  grain.setTransform(new DOMMatrix().translate(number * 37, number * 53));
  g.fillStyle = grain;
  g.fillRect(0, 0, W, H);
  if (page?.kind === 'title') {
    drawWornTitle(g);
  } else if (page) {
    g.fillStyle = '#33281e';
    g.textAlign = 'center';
    g.font = '23px Georgia, serif';
    g.fillText('T H E   B O T T L E   I M P', W / 2, 61);
    g.fillText(String(number - 1), W / 2, H - 37);
    if (page.kind === 'text') {
      g.font = BODY_FONT;
      g.textAlign = 'left';
      const left = number % 2 === 1 ? OUTER_MARGIN : INNER_MARGIN;
      page.lines.forEach((line, i) => g.fillText(line, left, 154 + i * 49));
    } else if (page.kind === 'plate') {
      if (image) {
        const s = Math.min((W - 64) / image.naturalWidth, 790 / image.naturalHeight);
        const w = s * image.naturalWidth, h = s * image.naturalHeight;
        g.save();
        g.globalCompositeOperation = 'multiply';
        g.drawImage(image, (W - w) / 2, 487 - h / 2, w, h);
        g.restore();
      }
      g.font = '23px Georgia, serif';
      const lines = [''];
      for (const word of page.caption.split(/\s+/)) {
        const last = lines.length - 1;
        const joined = (lines[last] + ' ' + word).trim();
        if (g.measureText(joined).width > W - 120 && lines[last]) lines.push(word);
        else lines[last] = joined;
      }
      lines.forEach((line, i) => g.fillText(line, W / 2, 941 + i * 29));
    }
  }
  if (number > 0) {
    const inner = number % 2 === 1 ? W : 0;
    const shade = g.createLinearGradient(inner, 0, inner === W ? W - 43 : 43, 0);
    shade.addColorStop(0, '#563d211e');
    shade.addColorStop(1, 'transparent');
    g.fillStyle = shade;
    g.fillRect(0, 0, W, H);
  }
  g.restore();
}
