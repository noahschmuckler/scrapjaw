import { pal } from '../data/sprites';
import * as C from '../game/campaign';
import { BOSSES } from '../sim/gen';
import { RARITIES, SLOTS } from '../sim/grafts';
import { T } from '../sim/sim';
import { VIEW_H, VIEW_W } from '../sim/world';
import type { Rect } from './hangar';
import type { Renderer } from './render';

/** Every screen outside the flying: title, how to play, story cards, the campaign hangar, briefing, statement, pause. */
export type Screen = '' | 'title' | 'how' | 'story' | 'hangar' | 'brief' | 'debrief' | 'pause' | 'leave';
export interface Ui {
  screen: Screen;
  tab: 'missions' | 'workshop';
  /** Selected mission. */
  sel: number;
  /** Selected inventory item. */
  item: number;
  /** Story card being shown, and what follows it. */
  story: string[];
  page: number;
  statement: C.Statement | null;
  /** One line of feedback after a forge action. */
  note: string;
  /** The contract's goal is met: leaving now is a win. */
  cleared: boolean;
}
export const newUi = (): Ui => ({ screen: 'title', tab: 'missions', sel: 0, item: 0, story: [], page: 0, statement: null, note: '', cleared: false });

export const HOW: [string, string][] = [
  ['FLY', 'DRAG WITH YOUR LEFT THUMB (WASD OR ARROWS). THE CORE GUN FIRES BY ITSELF ON TOUCH; J FIRES ON KEYS.'],
  ['SMASH', 'TAP SMASH (L) TO DASH WHERE YOU STEER AND RAM WHAT IS THERE. HOLD LONGER TO HIT HARDER.'],
  ['COLLAPSE', 'NOTHING HANGS IN SPACE WITHOUT A SUPPORT. CUT THE SUPPORTS AND THE REST FALLS AND CRUSHES WHAT IS BELOW.'],
  ['HAVOC', 'KEEP BREAKING THINGS TO BUILD THE HAVOC CHAIN. STOP AND IT DRAINS.'],
  ['RAMPAGE', 'BLUE CELLS FILL THE METER. WHEN IT GLOWS, TAP IT (SPACE) FOR EIGHT SECONDS OF RAMPAGE.'],
  ['GRAFTS', 'WEAPONS AND GEAR BOLT TO SIX HARDPOINTS. HITS WEAR THEM OUT INSTEAD OF KILLING YOU. SCRAP MENDS THEM.'],
  ['RATTLED', 'A HIT ON THE BARE CORE RATTLES IT. IN THE CAMPAIGN, THREE RATTLES AND YOU ARE TOWED HOME.'],
  ['CAMPAIGN', 'GRAFTS YOU FIND ARE STOWED, NOT FITTED. FIT THEM IN THE WORKSHOP. FUSE TWO OF THE SAME INTO A BETTER ONE.'],
];

const wrap = (s: string, n: number): string[] => {
  const out: string[] = [];
  let line = '';
  for (const word of s.split(' ')) {
    if (line && (line + ' ' + word).length > n) (out.push(line), (line = word));
    else line = line ? line + ' ' + word : word;
  }
  if (line) out.push(line);
  return out;
};

const GRID = { x: 9, y: 118, w: 36, h: 27, cols: 7 };
const ROW = 17;

export function uiRects(ui: Ui, s: C.Save): Rect[] {
  const out: Rect[] = [];
  const wide = (id: string, y: number, h = 26) => out.push({ id, x: 45, y, w: 180, h });
  switch (ui.screen) {
    case 'title':
      wide('campaign', 190, 30), wide('endless', 230), wide('lab', 264), wide('how', 298);
      break;
    case 'how':
      wide('back', 430);
      break;
    case 'story':
      wide('next', 420, 30);
      break;
    case 'pause':
      wide('resume', 200, 30), wide('abort', 244);
      break;
    case 'leave':
      wide('leave', 200, 30), wide('stay', 244);
      break;
    case 'brief':
      out.push({ id: 'fly', x: 24, y: 420, w: 106, h: 30 }, { id: 'back', x: 140, y: 420, w: 106, h: 30 });
      break;
    case 'debrief':
      wide('next', 440, 28);
      break;
    case 'hangar':
      out.push({ id: 'tab:missions', x: 9, y: 34, w: 84, h: 18 }, { id: 'tab:workshop', x: 96, y: 34, w: 84, h: 18 }, { id: 'title', x: 183, y: 34, w: 78, h: 18 });
      if (ui.tab === 'missions') {
        C.MISSIONS.forEach((_, k) => out.push({ id: 'mis:' + k, x: 9, y: 60 + k * ROW, w: 252, h: ROW - 1 }));
        wide('brief', 436, 30);
      } else {
        SLOTS.forEach((_, i) => out.push({ id: 'slot:' + i, x: 12 + i * 42, y: 68, w: 36, h: 36 }));
        s.inv.forEach((_, k) => out.push({ id: 'inv:' + k, x: GRID.x + (k % GRID.cols) * GRID.w, y: GRID.y + ((k / GRID.cols) | 0) * GRID.h, w: GRID.w - 2, h: GRID.h - 2 }));
        ['fit', 'fuse', 'tune', 'melt'].forEach((id, k) => out.push({ id, x: 9 + k * 64, y: 436, w: 60, h: 34 }));
      }
  }
  return out;
}

/** Workshop taps: everything that only touches the save. Returns true if it handled the tap. */
export function forgeTap(ui: Ui, s: C.Save, id: string): boolean {
  const [kind, what] = id.split(':');
  const it = s.inv[ui.item];
  ui.note = '';
  if (kind === 'inv') ui.item = Number(what);
  else if (kind === 'slot') {
    const k = Number(what);
    // With a loose graft of the right kind selected, a hardpoint tap fits it there; otherwise it picks what is fitted.
    if (it && C.defOf(it).slot === SLOTS[k].kind && s.equip[k] !== ui.item) (C.unequip(s, ui.item), (s.equip[k] = ui.item));
    else if (s.equip[k] >= 0) ui.item = s.equip[k];
  } else if (kind === 'fit' && it) C.slotOf(s, ui.item) >= 0 ? C.unequip(s, ui.item) : C.equip(s, ui.item);
  else if (kind === 'fuse' && it) {
    if (C.canFuse(s, ui.item)) (ui.item = C.fuse(s, ui.item)), (ui.note = 'FUSED: ' + C.itemName(s.inv[ui.item]));
    else ui.note = it.rarity >= RARITIES.length - 1 ? 'ALREADY THE BEST THERE IS' : C.fusePartner(s, ui.item) < 0 ? 'NEEDS A SECOND ' + RARITIES[it.rarity].name + ' ' + C.defOf(it).name : 'NOT ENOUGH ' + (s.scrap < C.fuseCost(it).scrap ? 'SCRAP' : 'RELICS');
  } else if (kind === 'tune' && it) {
    if (C.canTune(s, ui.item)) (C.tune(s, ui.item), (ui.note = 'TUNED TO +' + it.level));
    else ui.note = it.level >= T.campaign.maxLevel ? 'FULLY TUNED' : 'NOT ENOUGH CELLS';
  } else if (kind === 'melt' && it) {
    if (s.inv.length <= 1) ui.note = 'THE TALLY INSISTS YOU KEEP ONE';
    else (ui.note = 'MELTED FOR ' + C.scrapValue(it) + ' SCRAP'), (ui.item = C.scrapItem(s, ui.item));
  } else return false;
  return true;
}

export function drawUi(r: Renderer, ui: Ui, s: C.Save, touch: boolean, t: number): void {
  const g = r.ctx;
  const mid = VIEW_W / 2;
  g.fillStyle = ui.screen === 'title' || ui.screen === 'pause' || ui.screen === 'leave' ? 'rgba(11,13,26,0.82)' : 'rgba(11,13,26,0.96)';
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  const box = (b: Rect, edge: string, fill = '#151a30') => {
    g.fillStyle = edge;
    g.fillRect(b.x, b.y, b.w, b.h);
    g.fillStyle = fill;
    g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
  };
  const para = (lines: string[], y: number, col = '#c6cbd9', n = 58): number => {
    for (const p of lines) {
      for (const l of wrap(p, n)) (r.text(l, 18, y, col), (y += 8));
      y += 6;
    }
    return y;
  };
  const icon = (it: C.Item, x: number, y: number, scale: number, left = false) => g.drawImage(r.atlas.sprites[it.id + (left ? '_l' : '')], 0, 0, 8, 8, x, y, 8 * scale, 8 * scale);
  const rects = uiRects(ui, s);
  const btn = (id: string, label: string, edge: string, col: string, sub = '') => {
    const b = rects.find((x) => x.id === id);
    if (!b) return;
    box(b, edge);
    const cx = Math.round(b.x + b.w / 2);
    r.text(label, cx, b.y + ((b.h - (sub ? 13 : 5)) >> 1), col, 'center');
    if (sub) r.text(sub, cx, b.y + ((b.h - 13) >> 1) + 8, '#6b7694', 'center');
  };

  if (ui.screen === 'title') {
    r.text('SCRAPJAW', mid, 84, '#ff2e6c', 'center', 5);
    r.text('SCRAPJAW', mid - 1, 83, '#ffffff', 'center', 5);
    r.text('WRECK IT. WEAR IT.', mid, 122, '#ffb347', 'center', 2);
    r.text('A SALVAGE SHOOTER ABOUT OWING MONEY', mid, 144, '#949db5', 'center');
    const fresh = s.done.length === 0 && !s.intro;
    btn('campaign', fresh ? 'NEW CAMPAIGN' : C.finished(s) ? 'CAMPAIGN (DEBT CLEARED)' : 'CONTINUE CAMPAIGN', '#ffb347', '#ffb347', fresh ? 'START WITH A JUNK RAM AND A DEBT' : `MISSION ${Math.min(s.done.length + 1, C.MISSIONS.length)} OF ${C.MISSIONS.length}   OWED ${s.debt}`);
    btn('endless', 'ENDLESS RUN', '#5ef2ff', '#5ef2ff', 'ONE SHIP, GRAFTS BOLT ON AS YOU FIND THEM');
    btn('lab', 'BOSS LAB', '#ff2e6c', '#ff7aa8', 'PICK A LOADOUT, PICK A BOSS');
    btn('how', 'HOW TO PLAY', '#4b5676', '#c6cbd9');
    if (!touch) r.text('1 CAMPAIGN   2 ENDLESS   3 BOSS LAB   4 HOW TO PLAY', mid, 340, '#6b7694', 'center');
    return;
  }
  if (ui.screen === 'how') {
    r.text('HOW TO PLAY', mid, 14, '#ffffff', 'center', 2);
    let y = 40;
    for (const [head, body] of HOW) {
      r.text(head, 18, y, '#ffb347');
      y += 9;
      for (const l of wrap(body, 58)) (r.text(l, 18, y, '#c6cbd9'), (y += 8));
      y += 8;
    }
    btn('back', 'BACK', '#4b5676', '#c6cbd9');
    return;
  }
  if (ui.screen === 'story') {
    r.text('THE TALLY', mid, 60, '#ffd700', 'center', 2);
    r.text('ACCOUNTS RECEIVABLE', mid, 76, '#6b7694', 'center');
    // Type the card out.
    const text = ui.story[ui.page] ?? '';
    para([text], 130, ui.page === 0 ? '#ffffff' : '#c6cbd9', 54);
    r.text(`${ui.page + 1}/${ui.story.length}`, mid, 404, '#6b7694', 'center');
    btn('next', ui.page < ui.story.length - 1 ? 'NEXT' : 'UNDERSTOOD', '#ffd700', '#ffd700');
    return;
  }
  if (ui.screen === 'pause') {
    r.text('PAUSED', mid, 150, '#ffffff', 'center', 2);
    btn('resume', 'BACK TO THE MISSION', '#5ef2ff', '#5ef2ff');
    if (ui.cleared) btn('abort', 'LEAVE WITH THE HAUL', '#ffd700', '#ffd700', 'THE CONTRACT IS ALREADY COMPLETE');
    else btn('abort', 'ABORT - TOW ME HOME', '#ff2e6c', '#ff7aa8', 'KEEPS HALF OF WHAT YOU CARRY');
    return;
  }
  if (ui.screen === 'leave') {
    r.text('ARE YOU SURE?', mid, 140, '#ffffff', 'center', 2);
    r.text('LEAVE THE FIELD AND BANK EVERYTHING YOU CARRY.', mid, 162, '#c6cbd9', 'center');
    r.text('ANYTHING STILL FLOATING OUT THERE STAYS OUT THERE.', mid, 171, '#949db5', 'center');
    btn('leave', 'YES - TAKE ME HOME', '#ffd700', '#ffd700');
    btn('stay', 'NOT YET - KEEP WRECKING', '#5ef2ff', '#5ef2ff');
    return;
  }
  if (ui.screen === 'brief') {
    const m = C.MISSIONS[ui.sel];
    r.text(`CONTRACT ${ui.sel + 1} OF ${C.MISSIONS.length} - ${C.CHAPTERS[m.chapter]}`, mid, 20, '#949db5', 'center');
    r.text(m.name, mid, 34, m.kind === 'boss' ? '#ff7aa8' : '#ffffff', 'center', 2);
    r.text('FROM: THE TALLY', 18, 66, '#ffd700');
    let y = para(m.brief, 80);
    r.text('TERMS', 18, (y += 6), '#ffd700');
    y = para([goalText(m), `THREE RATTLES AND YOU ARE TOWED HOME WITH HALF YOUR HAUL. THREAT ${m.threat}.`, s.done.includes(m.id) ? 'REPEAT CONTRACT: HALF FEE.' : `FEE ${m.bonus} SCRAP${m.reward ? ' AND ONE ' + C.defOf({ id: m.reward } as C.Item).name : ''}.`], y + 12, '#f1e08a');
    r.text('FLYING WITH', 18, (y += 6), '#ffd700');
    SLOTS.forEach((sl, i) => {
      const b = { id: '', x: 18 + i * 40, y: y + 12, w: 34, h: 34 };
      const it = s.inv[s.equip[i]];
      box(b, it ? pal(RARITIES[it.rarity].color) : '#343d5c');
      if (it) icon(it, b.x + 5, b.y + 3, 3, sl.ox < 0);
      r.text(sl.kind.toUpperCase(), b.x + 17, b.y + 27, it ? '#c6cbd9' : '#4b5676', 'center');
    });
    btn('fly', 'FLY', '#ffb347', '#ffb347', touch ? '' : 'ENTER');
    btn('back', 'BACK', '#4b5676', '#c6cbd9', touch ? '' : 'ESC');
    return;
  }
  if (ui.screen === 'debrief' && ui.statement) {
    const st = ui.statement;
    r.text('STATEMENT OF ACCOUNT', mid, 14, '#ffd700', 'center', 2);
    r.text(C.MISSIONS[ui.sel].name + (st.won ? ' - CONTRACT COMPLETE' : ' - CONTRACT FAILED'), mid, 32, st.won ? '#7df29a' : '#ff7aa8', 'center');
    let y = 52;
    st.lines.forEach(([k, v], i) => {
      const last = i === st.lines.length - 1;
      if (last) (g.fillStyle = '#4b5676'), g.fillRect(18, y - 2, 234, 1), (y += 3);
      r.text(k, 18, y, last ? '#ffffff' : '#c6cbd9');
      r.text(v, 252, y, last ? '#ff2e6c' : v[0] === '-' ? '#7df29a' : '#ffd700', 'right');
      y += 10;
    });
    y += 6;
    if (st.grafts.length) {
      r.text('ADDED TO THE HOLD', 18, y, '#949db5');
      y += 9;
      st.grafts.slice(0, 22).forEach((it, k) => {
        const b = { id: '', x: 18 + (k % 11) * 21, y: y + ((k / 11) | 0) * 21, w: 19, h: 19 };
        box(b, pal(RARITIES[it.rarity].color));
        icon(it, b.x + 2, b.y + 2, 2);
      });
      y += Math.ceil(Math.min(22, st.grafts.length) / 11) * 21 + 8;
    }
    r.text('THE TALLY WRITES', 18, y, '#ffd700');
    para(st.story, y + 11, '#c6cbd9');
    btn('next', 'BACK TO THE HANGAR', '#ffd700', '#ffd700');
    return;
  }

  // The campaign hangar.
  r.text('HANGAR', 9, 8, '#ffffff', 'left', 2);
  r.text(`SCRAP ${s.scrap}  CELLS ${s.cells}  RELICS ${s.relics}`, 261, 8, '#f1e08a', 'right');
  r.text((s.debt > 0 ? 'OWED ' : 'BALANCE ') + s.debt, 261, 17, s.debt > 0 ? '#ff7aa8' : '#7df29a', 'right');
  for (const id of ['missions', 'workshop'] as const) btn('tab:' + id, id.toUpperCase(), ui.tab === id ? '#5ef2ff' : '#343d5c', ui.tab === id ? '#ffffff' : '#949db5');
  btn('title', 'TITLE', '#343d5c', '#949db5');
  if (ui.tab === 'missions') {
    C.MISSIONS.forEach((m, k) => {
      const b = rects.find((x) => x.id === 'mis:' + k)!;
      const open = C.isOpen(s, k), done = s.done.includes(m.id), sel = ui.sel === k;
      box(b, sel ? ((t >> 4) & 1 ? '#ffffff' : '#5ef2ff') : open ? '#343d5c' : '#1c2238');
      const col = !open ? '#4b5676' : m.kind === 'boss' ? '#ff7aa8' : '#ffffff';
      r.text(String(k + 1).padStart(2, '0'), b.x + 5, b.y + 5, open ? '#949db5' : '#4b5676');
      r.text(open ? m.name : 'LOCKED', b.x + 18, b.y + 5, col);
      r.text(open ? KIND[m.kind] : '', b.x + 150, b.y + 5, '#6b7694');
      r.text(done ? 'DONE' : open ? 'OPEN' : '', b.x + b.w - 5, b.y + 5, done ? '#7df29a' : '#ffb347', 'right');
    });
    const m = C.MISSIONS[ui.sel];
    let y = 60 + C.MISSIONS.length * ROW + 8;
    r.text(C.CHAPTERS[m.chapter] + ' - THREAT ' + m.threat, 12, y, '#949db5');
    for (const l of wrap(goalText(m), 62)) r.text(l, 12, (y += 9), '#f1e08a');
    if (m.reward && !s.done.includes(m.id)) r.text('FIRST TIME: ' + C.defOf({ id: m.reward } as C.Item).name, 12, (y += 9), '#7df29a');
    btn('brief', C.isOpen(s, ui.sel) ? 'READ THE CONTRACT' : 'LOCKED', C.isOpen(s, ui.sel) ? '#ffb347' : '#343d5c', C.isOpen(s, ui.sel) ? '#ffb347' : '#4b5676', touch ? '' : 'ENTER');
    return;
  }
  // Workshop.
  r.text('HARDPOINTS - TAP ONE TO FIT THE SELECTED GRAFT THERE', 12, 59, '#949db5');
  SLOTS.forEach((sl, i) => {
    const b = rects.find((x) => x.id === 'slot:' + i)!;
    const it = s.inv[s.equip[i]];
    box(b, it && s.equip[i] === ui.item ? '#ffffff' : it ? pal(RARITIES[it.rarity].color) : '#343d5c');
    if (it) icon(it, b.x + 6, b.y + 3, 3, sl.ox < 0);
    r.text(sl.kind.toUpperCase(), b.x + 18, b.y + 29, it ? '#c6cbd9' : '#4b5676', 'center');
  });
  r.text(`THE HOLD ${s.inv.length}/${C.MAX_ITEMS}`, 12, 109, '#949db5');
  s.inv.forEach((it, k) => {
    const b = rects.find((x) => x.id === 'inv:' + k)!;
    const sel = ui.item === k;
    box(b, sel ? ((t >> 4) & 1 ? '#ffffff' : '#5ef2ff') : pal(RARITIES[it.rarity].color), sel ? '#232a47' : '#151a30');
    icon(it, b.x + 3, b.y + 4, 2);
    if (it.level) r.text('+' + it.level, b.x + b.w - 3, b.y + 3, '#5ef2ff', 'right');
    if (C.slotOf(s, k) >= 0) r.text('ON', b.x + b.w - 3, b.y + b.h - 8, '#7df29a', 'right');
    else if (C.fusePartner(s, k) >= 0 && it.rarity < RARITIES.length - 1) r.text('X2', b.x + b.w - 3, b.y + b.h - 8, '#ffb347', 'right');
  });
  const it = s.inv[ui.item];
  let y = GRID.y + Math.ceil(C.MAX_ITEMS / GRID.cols) * GRID.h + 6;
  if (it) {
    const gr = C.toGraft(it);
    r.text(C.itemName(it), 12, y, pal(RARITIES[it.rarity].color));
    r.text(gr.def.slot.toUpperCase(), 258, y, '#949db5', 'right');
    for (const l of wrap(gr.def.role.toUpperCase(), 60)) r.text(l, 12, (y += 9), '#c6cbd9');
    r.text(`DAMAGE X${gr.dmgMul.toFixed(2)}   DURABILITY ${gr.max}`, 12, (y += 9), '#949db5');
    for (const a of gr.affixes) r.text((a.name + ': ' + a.text).toUpperCase().slice(0, 62), 12, (y += 8), '#f1e08a');
  }
  if (ui.note) r.text(ui.note, mid, 424, '#ffffff', 'center');
  if (it) {
    const on = C.slotOf(s, ui.item) >= 0;
    const fc = C.fuseCost(it);
    btn('fit', on ? 'UNFIT' : 'FIT', '#5ef2ff', '#5ef2ff');
    const top = it.rarity >= RARITIES.length - 1;
    btn('fuse', 'FUSE X2', C.canFuse(s, ui.item) ? '#ffb347' : '#343d5c', C.canFuse(s, ui.item) ? '#ffb347' : '#6b7694', top ? 'MAX' : fc.scrap + ' SCRAP' + (fc.relics ? ' 1 REL' : ''));
    btn('tune', 'TUNE +1', C.canTune(s, ui.item) ? '#5ef2ff' : '#343d5c', C.canTune(s, ui.item) ? '#5ef2ff' : '#6b7694', it.level >= T.campaign.maxLevel ? 'MAX' : C.tuneCost(it) + ' CELLS');
    btn('melt', 'MELT', '#4b5676', '#c6cbd9', '+' + C.scrapValue(it) + ' SCRAP');
  }
}

const KIND: Record<C.MissionKind, string> = { tutorial: 'TRAINING', demolition: 'DEMOLITION', boss: 'BOSS', havoc: 'HAVOC', rampage: 'RAMPAGE', tonnage: 'TONNAGE' };
export function goalText(m: C.Mission): string {
  switch (m.kind) {
    case 'tutorial': return `GOAL: WRECK ${m.target} TONS. NO PATROLS, NO CLOCK.`;
    case 'tonnage': return `GOAL: WRECK ${m.target} TONS IN ${m.seconds} SECONDS.`;
    case 'havoc': return `GOAL: REACH HAVOC X${m.target} IN ${m.seconds} SECONDS.`;
    case 'rampage': return `GOAL: TRIGGER RAMPAGE ${m.target} TIMES IN ${m.seconds} SECONDS.`;
    case 'demolition': return 'GOAL: WRECK THE SITE TO THE LINE BEFORE ITS CLOCK RUNS OUT. FIGHTER WAVES GROW THE LONGER IT STANDS.';
    case 'boss': return `GOAL: WRECK ${BOSSES[m.boss!].name}.`;
  }
}
