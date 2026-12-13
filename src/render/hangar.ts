import { GRAFT_DEFS } from '../sim/grafts';
import { CORES, PAINTS } from '../sim/sim';
import { VIEW_H, VIEW_W } from '../sim/world';
import { coreLook } from './atlas';
import type { Records, Renderer } from './render';

/** The ship panel: pick a Core and a paint job, read the lifetime records. The run is paused while it is open. */
export interface Hangar {
  open: boolean;
  core: string;
  paint: string;
}

export interface Rect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const unlocked = (need: Record<string, number> | undefined, rec: Records): boolean =>
  Object.entries(need ?? {}).every(([k, v]) => ((rec as unknown as Record<string, number>)[k] ?? 0) >= v);

export function hangarRects(): Rect[] {
  const out: Rect[] = [];
  CORES.forEach((c, k) => out.push({ id: 'core:' + c.id, x: 12 + k * 84, y: 84, w: 78, h: 92 }));
  PAINTS.forEach((p, k) => out.push({ id: 'paint:' + p.id, x: 15 + k * 62, y: 200, w: 54, h: 50 }));
  out.push({ id: 'launch', x: 24, y: 410, w: 106, h: 26 });
  out.push({ id: 'resume', x: 140, y: 410, w: 106, h: 26 });
  out.push({ id: 'lab', x: 24, y: 452, w: 106, h: 20 });
  out.push({ id: 'title', x: 140, y: 452, w: 106, h: 20 });
  return out;
}

function wrap(s: string, n: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of s.split(' ')) {
    if (line && (line + ' ' + word).length > n) (out.push(line), (line = word));
    else line = line ? line + ' ' + word : word;
  }
  if (line) out.push(line);
  return out;
}

const looks = new Map<string, [HTMLCanvasElement, HTMLCanvasElement]>();
export function look(core: string, paint: string): [HTMLCanvasElement, HTMLCanvasElement] {
  const key = core + '/' + paint;
  if (!looks.has(key)) looks.set(key, coreLook(core, PAINTS.find((p) => p.id === paint)?.map ?? {}));
  return looks.get(key)!;
}

export function drawHangar(r: Renderer, h: Hangar, rec: Records, flying: string, touch: boolean, t: number): void {
  const g = r.ctx;
  g.fillStyle = 'rgba(11,13,26,0.93)';
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  r.text('HANGAR', VIEW_W / 2, 34, '#ffffff', 'center', 2);
  r.text('THE RUN IS PAUSED', VIEW_W / 2, 50, '#6b7694', 'center');
  r.text('CORE', 12, 74, '#949db5');
  r.text('PAINT', 15, 190, '#949db5');
  for (const b of hangarRects()) {
    const [kind, id] = b.id.split(':');
    const mid = b.x + b.w / 2;
    if (kind === 'core') {
      const c = CORES.find((x) => x.id === id)!;
      const open = unlocked(c.need, rec);
      const sel = h.core === id;
      g.fillStyle = sel ? ((t >> 4) & 1 ? '#ffffff' : '#5ef2ff') : open ? '#4b5676' : '#232a47';
      g.fillRect(b.x, b.y, b.w, b.h);
      g.fillStyle = '#151a30';
      g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      const img = look(id, h.paint)[open ? 0 : 1];
      g.globalAlpha = open ? 1 : 0.25;
      g.drawImage(img, 0, 0, 16, 16, mid - 16, b.y + 5, 32, 32);
      g.globalAlpha = 1;
      r.text(c.name, mid, b.y + 40, open ? '#ffffff' : '#6b7694', 'center');
      wrap(open ? c.text : 'LOCKED: ' + c.unlock, 18).forEach((l, k) => r.text(l, mid, b.y + 50 + k * 7, open ? '#c6cbd9' : '#ffb347', 'center'));
      if (flying === id) r.text('FLYING', mid, b.y + 82, '#7df29a', 'center');
      else if (sel) r.text('NEXT RUN', mid, b.y + 82, '#5ef2ff', 'center');
    } else if (kind === 'paint') {
      const p = PAINTS.find((x) => x.id === id)!;
      const open = unlocked(p.need, rec);
      const sel = h.paint === id;
      g.fillStyle = sel ? '#5ef2ff' : open ? '#4b5676' : '#232a47';
      g.fillRect(b.x, b.y, b.w, b.h);
      g.fillStyle = '#151a30';
      g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      g.globalAlpha = open ? 1 : 0.25;
      g.drawImage(look(h.core, id)[open ? 0 : 1], 0, 0, 16, 16, mid - 12, b.y + 3, 24, 24);
      g.globalAlpha = 1;
      r.text(p.name, mid, b.y + 30, open ? '#ffffff' : '#6b7694', 'center');
      if (!open) wrap(p.unlock, 13).forEach((l, k) => r.text(l, mid, b.y + 37 + k * 6, '#ffb347', 'center'));
    } else {
      if (kind === 'title') {
        g.fillStyle = '#4b5676';
        g.fillRect(b.x, b.y, b.w, b.h);
        g.fillStyle = '#151a30';
        g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
        r.text(touch ? 'QUIT TO TITLE' : 'QUIT TO TITLE (T)', mid, b.y + 7, '#c6cbd9', 'center');
        continue;
      }
      if (kind === 'lab') {
        g.fillStyle = '#ff2e6c';
        g.fillRect(b.x, b.y, b.w, b.h);
        g.fillStyle = '#151a30';
        g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
        r.text(touch ? 'BOSS LAB' : 'BOSS LAB (B)', mid, b.y + 7, '#ff7aa8', 'center');
        continue;
      }
      g.fillStyle = kind === 'launch' ? '#ffb347' : '#4b5676';
      g.fillRect(b.x, b.y, b.w, b.h);
      g.fillStyle = '#151a30';
      g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      r.text(kind === 'launch' ? 'LAUNCH NEW RUN' : 'BACK TO THE RUN', mid, b.y + 7, kind === 'launch' ? '#ffb347' : '#c6cbd9', 'center');
      if (!touch) r.text(kind === 'launch' ? 'ENTER' : 'H', mid, b.y + 15, '#6b7694', 'center');
    }
  }

  // Lifetime records.
  let y = 268;
  r.text('RECORDS', 15, y, '#949db5');
  const rows: [string, string][] = [
    ['BEST ALTITUDE', String(rec.bestAltitude)], ['BEST TONNAGE', String(rec.bestTonnage)],
    ['TOTAL TONNAGE', String(rec.totalTonnage)], ['BOSSES WRECKED', String(rec.bossKills)],
  ];
  for (const [k, v] of rows) {
    y += 9;
    r.text(k, 24, y, '#c6cbd9');
    r.text(v, 246, y, '#ffd700', 'right');
  }
  // Signature grafts: once worn, they turn up in ordinary drops.
  y += 14;
  const sigs = GRAFT_DEFS.filter((d) => d.signatureOf);
  r.text('SIGNATURE GRAFTS FOUND ' + sigs.filter((d) => rec.seen.includes(d.id)).length + '/' + sigs.length, 15, y, '#949db5');
  sigs.forEach((d, k) => {
    const x = 24 + k * 38;
    const have = rec.seen.includes(d.id);
    g.fillStyle = have ? '#ff7aa8' : '#232a47';
    g.fillRect(x, y + 9, 20, 20);
    g.fillStyle = '#0b0d1a';
    g.fillRect(x + 1, y + 10, 18, 18);
    g.globalAlpha = have ? 1 : 0.3;
    g.drawImage(have ? r.atlas.sprites[d.id] : r.atlas.flash[d.id], 0, 0, 8, 8, x + 2, y + 11, 16, 16);
    g.globalAlpha = 1;
  });
  r.text('ONCE WORN, A SIGNATURE CAN TURN UP IN ANY DROP', VIEW_W / 2, y + 34, '#6b7694', 'center');
  if (h.core !== flying) r.text('A NEW CORE TAKES EFFECT ON THE NEXT RUN', VIEW_W / 2, 398, '#5ef2ff', 'center');
  if (!touch) r.text('1-3 CORE   4-7 PAINT', VIEW_W / 2, 441, '#6b7694', 'center');
}
