import { paperTile } from './paper';
import story from './the-bottle-imp.txt?raw';

const plates = import.meta.glob<string>('./plate-*.webp', { eager: true, query: '?url', import: 'default' });
export const W = 840, H = 1120;
const BODY_FONT = '35px Georgia, serif';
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
    if (lines.length) result.push({ kind: 'text', lines });
    lines = [];
  }
  function add(line: string) {
    if (lines.length === 19) finish();
    lines.push(line);
  }
  const widths = new Map<string, number>();
  const space = pen.measureText(' ').width;
  for (const paragraph of story.trim().split(/\n\s*\n/)) {
    const plate = paragraph.match(/^\[Plate (\d+)\] (.+)$/s);
    if (plate) {
      finish();
      result.push({ kind: 'plate', url: plates[`./plate-${plate[1]}.webp`], caption: plate[2] });
      continue;
    }
    let line = '　', width = pen.measureText(line).width;
    for (const word of paragraph.trim().split(/\s+/)) {
      let advance = widths.get(word);
      if (advance === undefined) {
        advance = pen.measureText(word).width;
        widths.set(word, advance);
      }
      if (width + advance > W - 116 && line.trim()) {
        add(line.trimEnd());
        line = '';
        width = 0;
      }
      line += word + ' ';
      width += advance + space;
    }
    add(line.trimEnd());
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

export function drawPage(g: CanvasRenderingContext2D, page: Page | undefined, number: number, image?: HTMLImageElement) {
  g.save();
  g.scale(g.canvas.width / W, g.canvas.height / H);
  const grain = g.createPattern(paperTile(), 'repeat')!;
  grain.setTransform(new DOMMatrix().translate(number * 37, number * 53));
  g.fillStyle = grain;
  g.fillRect(0, 0, W, H);
  if (page?.kind === 'title') {
    g.save();
    const scale = 0.8;
    g.translate(W * (1 - scale) / 2, H * (1 - scale) / 2);
    g.scale(scale, scale);
    title(g);
    g.restore();
  } else if (page) {
    g.fillStyle = '#33281e';
    g.textAlign = 'center';
    g.font = '23px Georgia, serif';
    g.fillText('T H E   B O T T L E   I M P', W / 2, 61);
    g.fillText(String(number - 1), W / 2, H - 37);
    if (page.kind === 'text') {
      g.font = BODY_FONT;
      g.textAlign = 'left';
      page.lines.forEach((line, i) => g.fillText(line, 58, 134 + i * 49));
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
