import { pal } from '../data/sprites';
import * as C from '../game/campaign';
import { RARITIES, SLOTS, SYNERGIES, synergyOf } from '../sim/grafts';
import { T } from '../sim/sim';
import { VIEW_H, VIEW_W } from '../sim/world';
import { look, type Rect } from './hangar';
import { CORES } from '../sim/sim';
import type { Renderer } from './render';

/** Every screen outside the flying: title, how to play, story cards, the campaign hangar, briefing, statement, pause. */
export type Screen = '' | 'title' | 'how' | 'story' | 'hangar' | 'brief' | 'debrief' | 'pause' | 'leave';
export interface Ui {
  screen: Screen;
  tab: 'missions' | 'workshop' | 'staff';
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
  /** Workshop: the hardpoint being worked on, and the page of its graft list. */
  slot: number;
  listPage: number;
  /** The contract's goal is met: leaving now is a win. */
  cleared: boolean;
}
export const newUi = (): Ui => ({ screen: '', tab: 'missions', sel: 0, item: 0, story: [], page: 0, statement: null, note: '', slot: 0, listPage: 0, cleared: false });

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

export const SLOT_NAMES = ['NOSE', 'LEFT WING', 'RIGHT WING', 'LEFT FLANK', 'RIGHT FLANK', 'AFT'];
/** Where each hardpoint sits around the ship in the workshop diagram (box centres). */
const SHIP = { x: 135, y: 124 };
const BOX = 34;
const slotBox = (i: number): Rect => {
  const sl = SLOTS[i];
  const cx = SHIP.x + sl.ox * 5.2, cy = sl.kind === 'nose' ? 72 : sl.kind === 'wing' ? 116 : sl.kind === 'flank' ? 160 : 180;
  return { id: 'slot:' + i, x: Math.round(cx - BOX / 2), y: cy - BOX / 2, w: BOX, h: BOX };
};
const LIST = { y: 222, h: 23, n: 7 };
/** The grafts in the hold that fit a hardpoint: the one fitted there first, then best first. */
export function fitting(s: C.Save, slot: number): number[] {
  const kind = SLOTS[slot].kind;
  return s.inv
    .map((_, k) => k)
    .filter((k) => C.defOf(s.inv[k]).slot === kind)
    .sort((a, b) => Number(s.equip[slot] === b) - Number(s.equip[slot] === a) || s.inv[b].rarity - s.inv[a].rarity || s.inv[b].level - s.inv[a].level || s.inv[a].id.localeCompare(s.inv[b].id) || a - b);
}
/** Point the workshop at a hardpoint: select what is fitted there, else the best thing that could be. */
export function pickSlot(ui: Ui, s: C.Save, slot: number): void {
  ui.slot = slot;
  ui.listPage = 0;
  ui.item = s.equip[slot] >= 0 ? s.equip[slot] : fitting(s, slot)[0] ?? -1;
}
const ROW = 16;

export function uiRects(ui: Ui, s: C.Save): Rect[] {
  const out: Rect[] = [];
  const wide = (id: string, y: number, h = 26) => out.push({ id, x: 45, y, w: 180, h });
  switch (ui.screen) {
    case 'title':
      wide('campaign', 190, 30), wide('ascent', 228, 30), wide('endless', 266), wide('lab', 300), wide('how', 334);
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
      ['tab:missions', 'tab:workshop', 'tab:staff', 'title'].forEach((id, k) => out.push({ id, x: 9 + k * 64, y: 34, w: 60, h: 18 }));
      if (ui.tab === 'staff') C.HULLS.forEach((h, k) => out.push({ id: 'core:' + h.core, x: 12 + k * 84, y: 226, w: 78, h: 60 }));
      else if (ui.tab === 'missions') {
        for (let k = 0; k < C.missionCount; k++) out.push({ id: 'mis:' + k, x: 9, y: 60 + k * ROW, w: 252, h: ROW - 1 });
        wide('brief', 436, 30);
      } else {
        SLOTS.forEach((_, i) => out.push(slotBox(i)));
        const fit = fitting(s, ui.slot);
        fit.slice(ui.listPage * LIST.n, (ui.listPage + 1) * LIST.n).forEach((k, row) => out.push({ id: 'inv:' + k, x: 9, y: LIST.y + row * LIST.h, w: 252, h: LIST.h - 2 }));
        if (fit.length > LIST.n) out.push({ id: 'pg:-', x: 205, y: 205, w: 26, h: 14 }, { id: 'pg:+', x: 235, y: 205, w: 26, h: 14 });
        ['fit', 'fuse', 'tune', 'melt'].forEach((id, k) => out.push({ id, x: 9 + k * 64, y: 436, w: 60, h: 34 }));
      }
  }
  return out;
}

/** Workshop taps: everything that only touches the save. Returns true if it handled the tap. */
export function forgeTap(ui: Ui, s: C.Save, id: string): boolean {
  const [kind, what] = id.split(':');
  const it = s.inv[ui.item];
  const here = !!it && s.equip[ui.slot] === ui.item;
  const fit = () => {
    if (here) s.equip[ui.slot] = -1;
    else (C.unequip(s, ui.item), (s.equip[ui.slot] = ui.item));
    ui.listPage = 0;
  };
  ui.note = '';
  if (kind === 'slot') pickSlot(ui, s, Number(what));
  else if (kind === 'pg') ui.listPage = Math.max(0, Math.min(Math.ceil(fitting(s, ui.slot).length / LIST.n) - 1, ui.listPage + (what === '+' ? 1 : -1)));
  else if (kind === 'inv') {
    // Tap to look, tap again to fit it here.
    if (ui.item === Number(what) && !here) fit();
    else ui.item = Number(what);
  } else if (kind === 'fit' && it) fit();
  else if (kind === 'fuse' && it) {
    if (C.canFuse(s, ui.item)) (ui.item = C.fuse(s, ui.item)), (ui.note = 'FUSED: ' + C.itemName(s.inv[ui.item]));
    else ui.note = it.rarity >= RARITIES.length - 1 ? 'ALREADY THE BEST THERE IS' : C.fusePartner(s, ui.item) < 0 ? 'NEEDS A SECOND ' + RARITIES[it.rarity].name + ' ' + C.defOf(it).name : 'NOT ENOUGH ' + (s.scrap < C.fuseCost(it).scrap ? 'SCRAP' : 'RELICS');
  } else if (kind === 'tune' && it) {
    if (C.canTune(s, ui.item)) (C.tune(s, ui.item), (ui.note = 'TUNED TO +' + it.level));
    else ui.note = it.level >= T.campaign.maxLevel ? 'FULLY TUNED' : 'NOT ENOUGH CELLS';
  } else if (kind === 'melt' && it) {
    if (s.inv.length <= 1) ui.note = 'THE TALLY INSISTS YOU KEEP ONE';
    else {
      ui.note = 'MELTED FOR ' + C.scrapValue(it) + ' SCRAP';
      C.scrapItem(s, ui.item);
      const note = ui.note;
      pickSlot(ui, s, ui.slot);
      ui.note = note;
    }
  } else return false;
  return true;
}

export function drawUi(r: Renderer, ui: Ui, s: C.Save, touch: boolean, t: number, paint = 'stock'): void {
  const ship = look(C.hullOpen(s, s.core) ? s.core : 'maw', paint)[0];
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
    btn('campaign', fresh ? 'NEW CAMPAIGN' : C.finished(s) ? 'CAMPAIGN (OPEN CONTRACTS)' : 'CONTINUE CAMPAIGN', '#ffb347', '#ffb347', fresh ? 'START WITH A JUNK RAM AND A DEBT' : C.finished(s) ? `JOBS DONE ${s.jobs}   OWED ${s.debt}` : `MISSION ${Math.min(s.done.length + 1, C.MISSIONS.length)} OF ${C.MISSIONS.length}   OWED ${s.debt}`);
    btn('ascent', 'ASCENT 3D', '#ffffff', '#ffffff', 'NEW: CLIMB THE WRECKAGE FROM THE INSIDE');
    btn('endless', 'ENDLESS RUN', '#5ef2ff', '#5ef2ff', 'ONE SHIP, GRAFTS BOLT ON AS YOU FIND THEM');
    btn('lab', 'BOSS LAB', '#ff2e6c', '#ff7aa8', 'PICK A LOADOUT, PICK A BOSS');
    btn('how', 'HOW TO PLAY', '#4b5676', '#c6cbd9');
    if (!touch) r.text('1 CAMPAIGN  2 ASCENT  3 ENDLESS  4 BOSS LAB  5 HOW TO PLAY', mid, 374, '#6b7694', 'center');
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
    const m = C.missionAt(s, ui.sel);
    r.text((m.open ? 'OPEN CONTRACT' : m.grade ? 'SPECIAL CONTRACT' : `CONTRACT ${ui.sel + 1} OF ${C.STORY.length}`) + ` - ${C.CHAPTERS[m.chapter]}`, mid, 20, '#949db5', 'center');
    r.text(m.name, mid, 34, m.kind === 'boss' || m.kind === 'bounty' ? '#ff7aa8' : '#ffffff', 'center', m.name.length > 22 ? 1 : 2);
    r.text('FROM: THE TALLY', 18, 66, '#ffd700');
    let y = para(m.brief, 80);
    r.text('TERMS', 18, (y += 6), '#ffd700');
    y = para([...goalLines(m), `${C.hullOf(s) > 3 ? 'FOUR' : 'THREE'} RATTLES AND YOU ARE TOWED HOME WITH HALF YOUR HAUL. THREAT ${m.threat}.`, !m.open && s.done.includes(m.id) ? 'REPEAT CONTRACT: HALF FEE.' : `FEE ${m.bonus} SCRAP${m.reward ? ' AND ONE ' + C.defOf({ id: m.reward } as C.Item).name : ''}.`], y + 12, '#f1e08a');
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
    r.text(st.name + (st.won ? ' - CONTRACT COMPLETE' : ' - CONTRACT FAILED'), mid, 32, st.won ? '#7df29a' : '#ff7aa8', 'center');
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
  r.text(C.GRADES[C.gradeOf(s)].title, 9, 22, '#ffd700');
  for (const [id, label] of [['missions', 'CONTRACTS'], ['workshop', 'WORKSHOP'], ['staff', 'STAFF']] as const) btn('tab:' + id, label, ui.tab === id ? '#5ef2ff' : '#343d5c', ui.tab === id ? '#ffffff' : '#949db5');
  if (ui.tab === 'staff') {
    const gr = C.gradeOf(s), next = C.GRADES[gr + 1];
    r.text('COMPANY GRADE ' + gr + ' OF ' + (C.GRADES.length - 1), 12, 58, '#949db5');
    r.text(C.GRADES[gr].title, 12, 68, '#ffd700', 'left', 2);
    r.text(`YOU OWE ${s.debt}`, 12, 86, '#ff7aa8');
    r.text(`LIFETIME DEBT ${s.peak}`, 258, 86, '#c6cbd9', 'right');
    if (next) {
      const base = C.GRADES[gr].at || T.campaign.debt;
      r.text(`NEXT GRADE AT ${next.at}: OWE ${next.at - s.peak} MORE`, 12, 97, '#f1e08a');
      g.fillStyle = '#2a3150';
      g.fillRect(12, 106, 246, 4);
      g.fillStyle = '#ffd700';
      g.fillRect(12, 106, Math.round(246 * Math.max(0, Math.min(1, (s.peak - base) / (next.at - base)))), 4);
    } else r.text('NOBODY HAS EVER OWED MORE. THE TALLY IS VERY PROUD.', 12, 97, '#f1e08a');
    r.text('THE MORE YOU OWE, THE MORE YOU ARE WORTH', 12, 118, '#949db5');
    C.GRADES.slice(1).forEach((x, k) => {
      const have = gr > k;
      r.text(`${x.at}  ${x.title}`, 12, 129 + k * 17, have ? '#7df29a' : k === gr ? '#ffffff' : '#6b7694');
      r.text((have ? 'EARNED: ' : '') + x.perk, 24, 137 + k * 17, have ? '#c6cbd9' : '#4b5676');
    });
    r.text('HULL', 12, 217, '#949db5');
    for (const h of C.HULLS) {
      const b = rects.find((x) => x.id === 'core:' + h.core)!;
      const c = CORES.find((x) => x.id === h.core)!;
      const open = C.hullOpen(s, h.core), sel = s.core === h.core;
      box(b, sel ? (blinkOn(t) ? '#ffffff' : '#5ef2ff') : open ? '#4b5676' : '#232a47');
      g.globalAlpha = open ? 1 : 0.25;
      g.drawImage(look(h.core, paint)[open ? 0 : 1], 0, 0, 16, 16, b.x + 23, b.y + 4, 32, 32);
      g.globalAlpha = 1;
      r.text(c.name, b.x + 39, b.y + 40, open ? '#ffffff' : '#6b7694', 'center');
      r.text(open ? (sel ? 'FLYING' : 'TAP TO FLY') : 'GRADE ' + h.grade, b.x + 39, b.y + 49, open ? (sel ? '#7df29a' : '#949db5') : '#ffb347', 'center');
    }
    r.text('STAFF DEBT BOARD', 12, 298, '#949db5');
    const board = [...C.STAFF.map(([n, d]) => ({ n, d, me: false })), { n: 'YOU', d: s.peak, me: true }].sort((a, b) => b.d - a.d);
    board.forEach((e, k) => {
      const col = e.me ? '#5ef2ff' : k === 0 ? '#ffd700' : '#c6cbd9';
      r.text(`${k + 1}  ${e.n}`, 12, 310 + k * 10, col);
      r.text(String(e.d), 258, 310 + k * 10, col, 'right');
    });
    r.text('EMPLOYEE OF THE MONTH: ' + board[0].n, mid, 378, '#ffd700', 'center');
    r.text('AWARDED TO WHOEVER OWES THE MOST. THERE IS NO PRIZE.', mid, 388, '#6b7694', 'center');
    r.text('THE DEBT CANNOT BE PAID DOWN. THE TALLY CHECKED.', mid, 404, '#6b7694', 'center');
    btn('title', 'TITLE', '#343d5c', '#949db5');
    return;
  }
  btn('title', 'TITLE', '#343d5c', '#949db5');
  if (ui.tab === 'missions') {
    for (let k = 0; k < C.missionCount; k++) {
      const m = C.missionAt(s, k);
      const b = rects.find((x) => x.id === 'mis:' + k)!;
      const open = C.isOpen(s, k), done = s.done.includes(m.id), sel = ui.sel === k;
      box(b, sel ? ((t >> 4) & 1 ? '#ffffff' : '#5ef2ff') : open ? '#343d5c' : '#1c2238');
      const col = !open ? '#4b5676' : m.kind === 'boss' || m.kind === 'bounty' ? '#ff7aa8' : '#ffffff';
      r.text(m.open ? 'OP' : m.grade ? 'SP' : String(k + 1).padStart(2, '0'), b.x + 5, b.y + 5, open ? '#949db5' : '#4b5676');
      r.text(open ? m.name : m.open ? 'OPEN CONTRACT - FINISH THE STORY FIRST' : m.grade ? 'SPECIAL - NEEDS GRADE: ' + C.GRADES[m.grade].title : 'LOCKED', b.x + 18, b.y + 5, col);
      const n = C.stagesOf(m).length;
      r.text(open ? (n > 1 ? n + ' STAGES' : KIND[m.kind]) : '', b.x + 160, b.y + 5, '#6b7694');
      r.text(done ? 'DONE' : open ? (m.open ? 'THREAT ' + m.threat : 'OPEN') : '', b.x + b.w - 5, b.y + 5, done ? '#7df29a' : '#ffb347', 'right');
    }
    const m = C.missionAt(s, ui.sel);
    let y = 60 + C.missionCount * ROW + 3;
    r.text(C.CHAPTERS[m.chapter] + ' - THREAT ' + m.threat + (m.open ? ' - FEE ' + m.bonus + ' SCRAP' : ''), 12, y, '#949db5');
    for (const l of goalLines(m).flatMap((x) => wrap(x, 62)).slice(0, 5)) r.text(l, 12, (y += 8), '#f1e08a');
    if (m.reward && !s.done.includes(m.id)) r.text('FIRST TIME: ' + C.defOf({ id: m.reward } as C.Item).name, 12, (y += 8), '#7df29a');
    btn('brief', C.isOpen(s, ui.sel) ? 'READ THE CONTRACT' : 'LOCKED', C.isOpen(s, ui.sel) ? '#ffb347' : '#343d5c', C.isOpen(s, ui.sel) ? '#ffb347' : '#4b5676', touch ? '' : 'ENTER');
    return;
  }
  // Workshop: the ship with its six hardpoints, then only the grafts that fit the one picked.
  const blink = (t >> 4) & 1;
  const pips = (it: C.Item, x: number, y: number) => {
    for (let k = 0; k < RARITIES.length; k++) {
      g.fillStyle = k <= it.rarity ? pal(RARITIES[it.rarity].color) : '#2a3150';
      g.fillRect(x + k * 5, y, 4, 4);
    }
  };
  const kind = SLOTS[ui.slot].kind;
  if (ship) g.drawImage(ship, 0, 0, 16, 16, SHIP.x - 32, SHIP.y - 32, 64, 64);
  // Set bonuses the fitted loadout has switched on.
  const sets = synergyOf(s.equip.map((k) => (k >= 0 && s.inv[k] ? s.inv[k].id : ''))).active;
  r.text(sets.length ? 'SETS ACTIVE' : 'NO SET BONUS', 9, 72, sets.length ? '#7df29a' : '#4b5676');
  sets.forEach((a, k) => r.text(a.def.name + (a.tier > 1 ? ' II' : ''), 9, 80 + k * 8, a.tier > 1 ? '#ffffff' : '#7df29a'));
  SLOTS.forEach((sl, i) => {
    const b = slotBox(i);
    const it = s.inv[s.equip[i]];
    const sel = ui.slot === i, same = sl.kind === kind;
    // A strut from the hull to the hardpoint.
    g.fillStyle = sel ? '#5ef2ff' : '#343d5c';
    const cx = b.x + BOX / 2, cy = b.y + BOX / 2;
    for (let k = 3; k < 10; k++) g.fillRect(Math.round(SHIP.x + ((cx - SHIP.x) * k) / 10), Math.round(SHIP.y + ((cy - SHIP.y) * k) / 10), 2, 2);
    if (sel) (g.fillStyle = blink ? '#ffffff' : '#5ef2ff'), g.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
    box(b, sel ? '#5ef2ff' : it ? pal(RARITIES[it.rarity].color) : same ? '#6b7694' : '#343d5c', sel ? '#232a47' : '#151a30');
    if (it) {
      icon(it, b.x + 5, b.y + 2, 3, sl.ox < 0);
      pips(it, b.x + 5, b.y + 28);
      if (it.level) r.text('+' + it.level, b.x + b.w - 2, b.y + 2, '#5ef2ff', 'right');
    } else r.text('EMPTY', cx, cy - 2, same ? '#949db5' : '#4b5676', 'center');
    const lx = sl.ox < 0 ? b.x - 3 : sl.ox > 0 ? b.x + b.w + 3 : cx;
    const [w1, w2] = SLOT_NAMES[i].split(' ');
    if (sl.ox === 0) i ? r.text(SLOT_NAMES[i], lx, b.y + b.h + 3, sel ? '#ffffff' : '#949db5', 'center') : r.text(SLOT_NAMES[i], b.x + b.w + 4, b.y + 13, sel ? '#ffffff' : '#949db5');
    else (r.text(w1, lx, b.y + 9, sel ? '#ffffff' : '#949db5', sl.ox < 0 ? 'right' : 'left'), r.text(w2, lx, b.y + 17, sel ? '#ffffff' : '#949db5', sl.ox < 0 ? 'right' : 'left'));
  });
  r.text('TAP A HARDPOINT', 12, 58, '#6b7694');
  r.text(`HOLD ${s.inv.length}/${C.MAX_ITEMS}`, 258, 58, '#6b7694', 'right');
  const fit = fitting(s, ui.slot);
  const pages = Math.max(1, Math.ceil(fit.length / LIST.n));
  r.text(`${SLOT_NAMES[ui.slot]}: ${fit.length} ${kind.toUpperCase()} GRAFT${fit.length === 1 ? '' : 'S'} FIT${fit.length === 1 ? 'S' : ''} HERE`, 9, 210, '#5ef2ff');
  if (pages > 1) {
    btn('pg:-', 'PREV', '#4b5676', '#c6cbd9');
    btn('pg:+', 'NEXT', '#4b5676', '#c6cbd9');
    r.text(`${ui.listPage + 1}/${pages}`, 200, 210, '#949db5', 'right');
  }
  if (!fit.length) r.text('NOTHING IN THE HOLD FITS THIS HARDPOINT YET.', mid, LIST.y + 20, '#6b7694', 'center');
  for (const b of rects) {
    if (!b.id.startsWith('inv:')) continue;
    const k = Number(b.id.slice(4));
    const it = s.inv[k];
    const sel = ui.item === k, col = pal(RARITIES[it.rarity].color);
    const at = C.slotOf(s, k);
    box(b, sel ? (blink ? '#ffffff' : '#5ef2ff') : '#343d5c', sel ? '#232a47' : '#151a30');
    g.fillStyle = col;
    g.fillRect(b.x + 1, b.y + 1, 3, b.h - 2); // quality stripe
    icon(it, b.x + 8, b.y + 3, 2);
    r.text(RARITIES[it.rarity].name + ' ' + C.defOf(it).name, b.x + 30, b.y + 3, col);
    pips(it, b.x + 30, b.y + 12);
    r.text(it.level ? 'LEVEL +' + it.level : 'LEVEL 0', b.x + 60, b.y + 12, it.level ? '#5ef2ff' : '#6b7694');
    if (it.affixes.length) r.text(it.affixes.length + ' AFFIX' + (it.affixes.length > 1 ? 'ES' : ''), b.x + 100, b.y + 12, '#f1e08a');
    if (at === ui.slot) r.text('FITTED HERE', b.x + b.w - 5, b.y + 3, '#7df29a', 'right');
    else if (at >= 0) r.text('ON ' + SLOT_NAMES[at], b.x + b.w - 5, b.y + 3, '#ffb347', 'right');
    else if (sel) r.text('TAP AGAIN TO FIT', b.x + b.w - 5, b.y + 3, '#ffffff', 'right');
    if (C.fusePartner(s, k) >= 0 && it.rarity < RARITIES.length - 1) r.text('PAIR: CAN FUSE', b.x + b.w - 5, b.y + 12, '#ffb347', 'right');
  }
  const it = s.inv[ui.item];
  let y = LIST.y + LIST.n * LIST.h + 3;
  if (it) {
    const gr = C.toGraft(it);
    for (const l of wrap(gr.def.role.toUpperCase() + `. DAMAGE X${gr.dmgMul.toFixed(2)}, DURABILITY ${gr.max}.`, 62).slice(0, 2)) (r.text(l, 9, y, '#c6cbd9'), (y += 8));
    for (const a of gr.affixes.slice(0, 2)) (r.text((a.name + ': ' + a.text).toUpperCase().slice(0, 63), 9, y, '#f1e08a'), (y += 8));
    // Which sets this graft belongs to, and how far the fitted loadout is toward each.
    const fitted = s.equip.map((k) => (k >= 0 && s.inv[k] ? s.inv[k].id : ''));
    for (const sy of SYNERGIES.filter((d) => d.members.includes(it.id)).slice(0, 2)) {
      const have = new Set(fitted.filter((id) => sy.members.includes(id))).size;
      r.text(`SET ${sy.name} ${Math.min(have, 3)}/2: ${sy.text}`.slice(0, 63), 9, y, have >= 2 ? '#7df29a' : '#6b7694');
      y += 8;
    }
  }
  if (ui.note) r.text(ui.note, mid, 427, '#ffffff', 'center');
  if (it) {
    const here = s.equip[ui.slot] === ui.item;
    const fc = C.fuseCost(it);
    btn('fit', here ? 'REMOVE' : 'FIT HERE', here ? '#ffb347' : '#7df29a', here ? '#ffb347' : '#7df29a', here ? 'LEAVE IT EMPTY' : SLOT_NAMES[ui.slot]);
    const top = it.rarity >= RARITIES.length - 1;
    btn('fuse', 'FUSE PAIR', C.canFuse(s, ui.item) ? '#ffb347' : '#343d5c', C.canFuse(s, ui.item) ? '#ffb347' : '#6b7694', top ? 'MAX' : fc.scrap + ' SCRAP' + (fc.relics ? ' 1 REL' : ''));
    btn('tune', 'TUNE +1', C.canTune(s, ui.item) ? '#5ef2ff' : '#343d5c', C.canTune(s, ui.item) ? '#5ef2ff' : '#6b7694', it.level >= T.campaign.maxLevel ? 'MAX' : C.tuneCost(it) + ' CELLS');
    btn('melt', 'MELT', '#4b5676', '#c6cbd9', '+' + C.scrapValue(it) + ' SCRAP');
  }
}

const blinkOn = (t: number): boolean => !!((t >> 4) & 1);
const KIND: Record<C.MissionKind, string> = { tutorial: 'TRAINING', demolition: 'DEMOLITION', boss: 'BOSS', bounty: 'BOUNTY', wanted: 'HEAT', havoc: 'HAVOC', rampage: 'RAMPAGE', tonnage: 'TONNAGE' };
/** What a contract asks, a line per stage. */
export function goalLines(m: C.Mission): string[] {
  const st = C.stagesOf(m);
  return st.map((x, k) => (st.length > 1 ? `STAGE ${k + 1}: ` : 'GOAL: ') + C.stageText(x));
}
