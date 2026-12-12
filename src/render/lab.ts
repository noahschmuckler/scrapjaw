import { BOSSES } from '../sim/gen';
import { GRAFT_DEFS, RARITIES, SLOTS } from '../sim/grafts';
import { pal } from '../data/sprites';
import { VIEW_H, VIEW_W } from '../sim/world';
import type { Rect } from './hangar';
import type { Renderer } from './render';

/**
 * The Boss Lab: pick a loadout and a boss and go straight to the fight. For balance testing;
 * nothing that happens in it counts toward records or unlocks.
 */
export interface Lab {
  open: boolean;
  /** A lab fight is the current run. */
  running: boolean;
  /** Graft id per hardpoint ('' = empty). */
  picks: string[];
  rarity: number;
  /** 0-5 = the six bosses, 6 = a Titan. */
  boss: number;
  threat: number;
  /** Which hardpoint the graft list is showing. */
  slot: number;
  /** The last fight, for the results line. */
  result: string;
}

export const newLab = (): Lab => ({ open: false, running: false, picks: ['scatter', 'vulcan', 'vulcan', 'mortar', 'mortar', 'plate'], rarity: 1, boss: 0, threat: 0, slot: 0, result: '' });

const choices = (slot: number) => GRAFT_DEFS.filter((d) => d.slot === SLOTS[slot].kind);
const BOSS_NAMES = [...BOSSES.map((b) => b.name), 'TITAN'];

export function labRects(lab: Lab): Rect[] {
  const out: Rect[] = [];
  SLOTS.forEach((_, i) => out.push({ id: 'slot:' + i, x: 12 + i * 42, y: 46, w: 36, h: 36 }));
  ['', ...choices(lab.slot).map((d) => d.id)].forEach((id, k) => out.push({ id: 'graft:' + id, x: 12 + (k % 3) * 83, y: 102 + ((k / 3) | 0) * 22, w: 80, h: 19 }));
  RARITIES.forEach((_, k) => out.push({ id: 'rar:' + k, x: 12 + k * 50, y: 184, w: 47, h: 16 }));
  BOSS_NAMES.forEach((_, k) => out.push({ id: 'boss:' + k, x: 12 + (k % 2) * 125, y: 222 + (k >> 1) * 22, w: 121, h: 19 }));
  out.push({ id: 'thr:-', x: 150, y: 316, w: 30, h: 19 }, { id: 'thr:+', x: 228, y: 316, w: 30, h: 19 });
  out.push({ id: 'fight', x: 24, y: 400, w: 106, h: 30 }, { id: 'back', x: 140, y: 400, w: 106, h: 30 });
  return out;
}

/** Apply a tap (or key) to the lab. Returns 'fight' or 'back' when it is time to leave the panel. */
export function labTap(lab: Lab, id: string): '' | 'fight' | 'back' {
  if (id === 'key:enter') return 'fight';
  if (id === 'key:escape' || id === 'key:b') return 'back';
  const [kind, what] = id.split(':');
  if (kind === 'slot') lab.slot = Number(what);
  else if (kind === 'graft') lab.picks[lab.slot] = what;
  else if (kind === 'rar') lab.rarity = Number(what);
  else if (kind === 'boss') {
    lab.boss = Number(what);
    lab.threat = lab.boss; // what a real run would have reached by then
  } else if (kind === 'thr') lab.threat = Math.max(0, Math.min(20, lab.threat + (what === '+' ? 1 : -1)));
  else if (kind === 'fight' || kind === 'back') return kind;
  return '';
}

export function drawLab(r: Renderer, lab: Lab, touch: boolean, t: number): void {
  const g = r.ctx;
  g.fillStyle = 'rgba(11,13,26,0.95)';
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  r.text('BOSS LAB', VIEW_W / 2, 12, '#ffffff', 'center', 2);
  r.text('PICK A LOADOUT AND A BOSS. NOTHING HERE COUNTS TOWARD RECORDS.', VIEW_W / 2, 28, '#6b7694', 'center');
  r.text('HARDPOINTS', 12, 38, '#949db5');
  r.text(SLOTS[lab.slot].kind.toUpperCase() + ' GRAFT', 12, 94, '#949db5');
  r.text('QUALITY (ALL GRAFTS)', 12, 176, '#949db5');
  r.text('BOSS', 12, 214, '#949db5');
  const box = (b: Rect, edge: string) => {
    g.fillStyle = edge;
    g.fillRect(b.x, b.y, b.w, b.h);
    g.fillStyle = '#151a30';
    g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
  };
  for (const b of labRects(lab)) {
    const [kind, what] = b.id.split(':');
    const mid = Math.round(b.x + b.w / 2);
    if (kind === 'slot') {
      const i = Number(what), id = lab.picks[i];
      box(b, lab.slot === i ? ((t >> 4) & 1 ? '#ffffff' : '#5ef2ff') : '#4b5676');
      if (id) g.drawImage(r.atlas.sprites[id + (SLOTS[i].ox < 0 ? '_l' : '')], 0, 0, 8, 8, b.x + 6, b.y + 3, 24, 24);
      r.text(SLOTS[i].kind.toUpperCase(), mid, b.y + 29, id ? '#c6cbd9' : '#6b7694', 'center');
    } else if (kind === 'graft') {
      const sel = lab.picks[lab.slot] === what;
      box(b, sel ? '#5ef2ff' : '#343d5c');
      const d = GRAFT_DEFS.find((x) => x.id === what);
      if (d) g.drawImage(r.atlas.sprites[d.id], b.x + 3, b.y + 5);
      // Names are long: two lines.
      const words = (d ? d.name : 'EMPTY').split(' ');
      words.slice(0, 2).forEach((wd, k) => r.text(wd, b.x + (d ? 14 : 6), b.y + (words.length > 1 ? 3 + k * 7 : 7), sel ? '#ffffff' : d?.signatureOf ? '#ff7aa8' : '#c6cbd9'));
    } else if (kind === 'rar') {
      const k = Number(what);
      box(b, lab.rarity === k ? pal(RARITIES[k].color) : '#343d5c');
      r.text(RARITIES[k].name.slice(0, 9), mid, b.y + 5, lab.rarity === k ? '#ffffff' : '#949db5', 'center');
    } else if (kind === 'boss') {
      const k = Number(what);
      box(b, lab.boss === k ? '#ff2e6c' : '#343d5c');
      r.text(BOSS_NAMES[k], mid, b.y + 7, lab.boss === k ? '#ffffff' : '#c6cbd9', 'center');
    } else if (kind === 'thr') {
      box(b, '#4b5676');
      r.text(what, mid, b.y + 7, '#ffffff', 'center');
    } else {
      box(b, kind === 'fight' ? '#ff2e6c' : '#4b5676');
      r.text(kind === 'fight' ? 'FIGHT' : 'BACK TO THE RUN', mid, b.y + (touch ? 12 : 8), kind === 'fight' ? '#ffffff' : '#c6cbd9', 'center');
      if (!touch) r.text(kind === 'fight' ? 'ENTER' : 'ESC', mid, b.y + 18, '#6b7694', 'center');
    }
  }
  r.text('THREAT', 12, 316, '#949db5');
  r.text(String(lab.threat), 204, 320, '#ffd700', 'center', 2);
  r.text('SCALES BOSS HIT POINTS', 12, 324, '#6b7694');
  r.text('AND YOUR GRAFT LEVEL.', 12, 331, '#6b7694');
  if (lab.result) {
    r.text('LAST FIGHT', VIEW_W / 2, 350, '#949db5', 'center');
    lab.result.split('|').forEach((l, k) => r.text(l, VIEW_W / 2, 361 + k * 10, k === 0 ? '#ffd700' : '#c6cbd9', 'center'));
  }
  r.text('NEW RESTARTS THE SAME FIGHT. SHIP, THEN BOSS LAB, COMES BACK HERE.', VIEW_W / 2, 440, '#6b7694', 'center');
}
