import { CRACKS, FONT, PAL_CHARS, PALETTE, SPRITES, TILES } from './data/sprites';
import { blit, makeCanvas } from './render/atlas';

const out = document.getElementById('out')!;
const SCALE = 6;

function section(title: string): HTMLElement {
  const h = document.createElement('h2');
  h.textContent = title;
  const row = document.createElement('div');
  row.className = 'row';
  out.append(h, row);
  return row;
}

function show(row: HTMLElement, name: string, layers: string[][]): void {
  const w = layers[0][0].length, h = layers[0].length;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d')!;
  for (const l of layers) blit(g, l, 0, 0);
  c.style.width = `${w * SCALE}px`;
  c.style.height = `${h * SCALE}px`;
  const fig = document.createElement('figure');
  const cap = document.createElement('figcaption');
  cap.textContent = `${name} ${w}x${h}`;
  fig.append(c, cap);
  row.append(fig);
}

const palRow = section('Palette (32)');
PALETTE.forEach((color, i) => {
  const fig = document.createElement('figure');
  const sw = document.createElement('span');
  sw.className = 'sw';
  sw.style.background = color;
  const cap = document.createElement('figcaption');
  cap.textContent = `${PAL_CHARS[i]} ${color}`;
  fig.append(sw, cap);
  palRow.append(fig);
});

const tiles = section('Cell tiles: pristine / under 66% / under 33%');
for (const [name, rows] of Object.entries(TILES)) {
  show(tiles, name, [rows]);
  show(tiles, `${name} c1`, [rows, CRACKS[0]]);
  show(tiles, `${name} c2`, [rows, CRACKS[1]]);
}

const sprites = section('Sprites');
for (const [name, rows] of Object.entries(SPRITES)) show(sprites, name, [rows]);

const font = section('Font 3x5');
for (const [ch, bits] of Object.entries(FONT)) {
  if (ch === ' ') continue;
  const rows = [0, 1, 2, 3, 4].map((r) => bits.slice(r * 3, r * 3 + 3).replace(/#/g, '7'));
  show(font, ch, [rows]);
}
