// One tile of uncoated ivory paper, drawn underneath the ink and plates.
let paper: HTMLCanvasElement | undefined;
let paperUrl: string | undefined;

export function paperTile() {
  if (paper) return paper;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 192;
  const g = tile.getContext('2d')!;
  let seed = 1893;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pixels = g.createImageData(tile.width, tile.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (random() + random() - 1) * 8;
    pixels.data[i] = 245 + grain;
    pixels.data[i + 1] = 231 + grain;
    pixels.data[i + 2] = 200 + grain;
    pixels.data[i + 3] = 255;
  }
  g.putImageData(pixels, 0, 0);
  g.strokeStyle = 'rgba(122, 98, 55, 0.08)';
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i < 540; i++) {
    const x = random() * tile.width, y = random() * tile.height;
    g.moveTo(x, y);
    g.lineTo(x + 1 + random() * 4, y + random() * 3 - 1.5);
  }
  g.stroke();
  return paper = tile;
}

export function paperBackground() {
  return paperUrl ??= `url("${paperTile().toDataURL()}")`;
}
