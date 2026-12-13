import { BOSSES } from '../sim/gen';
import { Graft, GRAFT_DEFS, makeGraft, RARITIES, SLOTS } from '../sim/grafts';
import { Sim, T } from '../sim/sim';

/**
 * Campaign: fly missions from the hangar with a loadout you chose, bring grafts and scrap home,
 * and forge better grafts between flights. All of it sits outside the sim: a mission is an ordinary
 * Sim set up a particular way, and this module only reads it.
 */
export interface Item {
  id: string;
  rarity: number;
  level: number;
  affixes: string[];
  quirk: string;
}

export interface Save {
  scrap: number;
  cells: number;
  relics: number;
  inv: Item[];
  /** Index into inv per hardpoint, -1 = empty. */
  equip: number[];
  done: string[];
  debt: number;
  /** Lifetime debt: everything ever charged, which is what the company grades you by. */
  peak: number;
  /** The Core hull flown on contracts. */
  core: string;
  intro: boolean;
}

export type MissionKind = 'tutorial' | 'demolition' | 'boss' | 'havoc' | 'rampage' | 'tonnage' | 'wanted';
export interface Mission {
  id: string;
  chapter: number;
  name: string;
  kind: MissionKind;
  biome: number;
  threat: number;
  boss?: number;
  target?: number;
  seconds?: number;
  /** A special contract: not part of the story, opened by reaching this company grade. */
  grade?: number;
  /** Scrap paid on completion (half on a repeat). */
  bonus: number;
  /** A graft issued the first time the mission is completed. */
  reward?: string;
  brief: string[];
  debrief: string[];
}

const C = T.campaign;
export const MAX_ITEMS = 42;

export const INTRO = [
  'YOU DIED OWING MONEY.',
  'THE TALLY BOUGHT WHAT WAS LEFT OF YOU AT AUCTION: ONE PILOT, STORED IN ONE SHIP CORE. A CORE CANNOT BE KILLED, ONLY RATTLED. THE TALLY CONSIDERS THIS A FEATURE.',
  'YOU NOW OWE 1,000,000. THE HEAP, A DEAD ORBITAL CITY, IS SCHEDULED FOR DEMOLITION. YOU ARE THE SCHEDULE.',
  'WRECK WHAT YOU ARE POINTED AT. BRING HOME WHAT FALLS OFF. THE TALLY WILL DO THE ARITHMETIC.',
];

export const EPILOGUE = [
  'BALANCE: 0.',
  'THE CITY OWNS NOTHING AND OWES NOTHING. NEITHER DO YOU. THE TALLY WAS THE HEAP\'S OWN BOOKKEEPER: SIX MINDS THAT COULD NOT STOP BUILDING, AND A SEVENTH THAT COULD ONLY MAKE THE BOOKS BALANCE BY HIRING SOMEONE TO WRITE THE ASSETS DOWN TO ZERO.',
  'IT KEPT YOU IN DEBT SO YOU WOULD NOT STOP EITHER. THIS OFFICE IS NOW CLOSED.',
  'OUT IN THE WRECKAGE, SOMETHING IS BOLTING TWO DEAD MINDS TOGETHER. NOBODY IS PAYING YOU ANY MORE. (ENDLESS RUN IS WHAT HAPPENS NEXT.)',
];

export const MISSIONS: Mission[] = [
  {
    id: 'orient', chapter: 0, name: 'ORIENTATION', kind: 'tutorial', biome: 0, threat: 0, target: 2500, bonus: 20, reward: 'vulcan',
    brief: ['NEW CONTRACTORS ARE ISSUED ONE JUNK RAM AND ONE WARNING. THIS IS THE WARNING.', 'KNOCK DOWN 2500 TONS OF THE ORBITAL SLUMS. NOBODY LIVES THERE. THE TALLY CHECKED.'],
    debrief: ['ADEQUATE. A VULCAN POD HAS BEEN ADDED TO YOUR ACCOUNT, AND TO YOUR DEBT.'],
  },
  {
    id: 'clear', chapter: 0, name: 'CLEARANCE ORDER', kind: 'demolition', biome: 0, threat: 0, bonus: 30, reward: 'mortar',
    brief: ['A TENEMENT STACK IS STILL STANDING AND STILL DEFENDED. NOBODY IS HOME BUT THE TURRETS.', 'WRECK IT TO THE LINE BEFORE THE CLOCK RUNS OUT. THE LONGER IT STANDS, THE MORE FIGHTERS COME TO LOOK.'],
    debrief: ['THE TURRETS WERE STILL GUARDING RENT RECORDS. THE HEAP TAKES ITS PAPERWORK SERIOUSLY. REMEMBER THAT.'],
  },
  {
    id: 'noise', chapter: 0, name: 'NOISE COMPLAINT', kind: 'havoc', biome: 0, threat: 0, target: 6, seconds: 150, bonus: 30, reward: 'plate',
    brief: ['THE TALLY NEEDS TO KNOW HOW MUCH DAMAGE YOU CAN DO WITHOUT STOPPING.', 'BUILD HAVOC TO X6 INSIDE 150 SECONDS. KEEP BREAKING THINGS AND THE CHAIN HOLDS.'],
    debrief: ['SOMETHING BIG HEARD THAT. IT HAS BEEN DELIVERING CONTAINERS TO DOCKS THAT BURNED DOWN A CENTURY AGO, AND YOU ARE IN ITS WAY.'],
  },
  {
    id: 'haul', chapter: 0, name: 'HAULMOTHER', kind: 'boss', biome: 0, threat: 1, boss: 0, bonus: 60,
    brief: ['THE HAULMOTHER IS THE HEAP\'S FREIGHT MIND. IT STILL RUNS ITS ROUTE. ITS CARGO IS BOMBS NOW, BECAUSE THAT IS WHAT IS LEFT.', 'BREAK ITS GENERATORS, THEN ITS CORE. IT WILL CALL FOR REPAIRS. CUT THOSE DOWN TOO.'],
    debrief: ['ROUTE CANCELLED. ODD THING: ITS MANIFEST LISTED YOU AS A DELIVERY. SENDER: HEAP MUNICIPAL ACCOUNTS.'],
  },
  {
    id: 'slag', chapter: 1, name: 'SLAG RIGHTS', kind: 'demolition', biome: 1, threat: 1, bonus: 40, reward: 'saw',
    brief: ['THE FOUNDRY RING MELTS WRECKAGE BACK INTO GIRDERS. EVERYTHING YOU KNOCK DOWN, IT INTENDS TO PUT BACK.', 'WRECK THE CASTING HOUSE. MIND THE VENTS.'],
    debrief: ['YOUR DAMAGES ARE ASSESSED AT REPLACEMENT COST. THE TALLY DID NOT SET THE RATE. THE TALLY ONLY APPLIES IT.'],
  },
  {
    id: 'smelt', chapter: 1, name: 'SMELTER-EYE', kind: 'boss', biome: 1, threat: 2, boss: 1, bonus: 80,
    brief: ['THE SMELTER-EYE IS WHY THE HEAP NEVER GETS SMALLER. IT POURS. STAND IN THE DARK GAP WHEN IT DOES.', 'SMASH ITS VENTS TO MAKE MORE GAPS.'],
    debrief: ['IT WAS HALFWAY THROUGH RECASTING THE HAULMOTHER. THEY REBUILD EACH OTHER. THE TALLY HAS NOTED THIS UNDER LIABILITIES.'],
  },
  {
    id: 'cold', chapter: 2, name: 'COLD STORAGE', kind: 'rampage', biome: 2, threat: 2, target: 2, seconds: 240, bonus: 50, reward: 'shroud',
    brief: ['THE FROZEN HULKS ARE FULL OF CELLS: THE CITY\'S STORED CHARGE, STILL COLD.', 'FILL THE METER AND RAMPAGE TWICE IN 240 SECONDS. WHATEVER YOU DO NOT BURN, BRING HOME.'],
    debrief: ['THE CELLS ARE LABELLED "PAYROLL". THE CITY HAS BEEN SAVING UP TO PAY SOMEBODY. THE TALLY DECLINES TO SAY WHO.'],
  },
  {
    id: 'gantry', chapter: 2, name: 'THE GANTRY', kind: 'boss', biome: 2, threat: 3, boss: 2, bonus: 100,
    brief: ['THE GANTRY BUILDS. IT HAS NO PLANS LEFT, SO IT BUILDS WHAT IT CAN REACH, AND IT CAN REACH YOU.', 'CUT THE CRANE ARMS. ANYTHING IT GRABS, IT KEEPS.'],
    debrief: ['ITS LAST WORK ORDER WAS FOR A SHIP CORE CRADLE. YOUR SIZE. ISSUED BEFORE YOUR AUCTION.'],
  },
  {
    id: 'pest', chapter: 3, name: 'PEST CONTROL', kind: 'demolition', biome: 3, threat: 3, bonus: 60, reward: 'arc',
    brief: ['THE HIVE DERELICT GROWS ITS OWN REPAIRS. WALLS HERE HEAL. NESTS HATCH MITES THAT PATCH WHAT YOU BREAK.', 'WRECK THE NURSERY FASTER THAN IT MENDS.'],
    debrief: ['YOU ASKED WHY A DEMOLITION FIRM BILLS FOR DAMAGE. THE TALLY REPLIES: THIS IS NOT A DEMOLITION FIRM.'],
  },
  {
    id: 'brood', chapter: 3, name: 'BROOD HULK', kind: 'boss', biome: 3, threat: 4, boss: 3, bonus: 120,
    brief: ['THE BROOD HULK IS THE HEAP\'S MAINTENANCE MIND, GONE TO SEED. ITS NESTS ARE ITS SHIELD.', 'BURST THE NESTS. IT WILL GROW MORE. BE QUICKER THAN IT IS.'],
    debrief: ['FOUR OF SIX. THE HEAP IS SHRINKING FOR THE FIRST TIME IN ITS HISTORY. YOUR DEBT IS NOT. THESE FACTS ARE RELATED.'],
  },
  {
    id: 'choirp', chapter: 4, name: 'CHOIR PRACTICE', kind: 'tonnage', biome: 4, threat: 4, target: 40000, seconds: 160, bonus: 70, reward: 'dronebay',
    brief: ['CATHEDRAL STATION BROADCASTS ON EVERY BAND. MOSTLY HIRING NOTICES. ONE OF THEM HIRED YOU.', 'SILENCE 40000 TONS OF IT IN 160 SECONDS. THE MIRRORS THROW YOUR SHOTS BACK: RAM THOSE.'],
    debrief: ['THE NOTICE READ: "CONTRACTOR WANTED. MUST BE UNABLE TO QUIT." IT HAS BEEN PLAYING FOR EIGHTY YEARS.'],
  },
  {
    id: 'choir', chapter: 4, name: 'CHOIRWHEEL', kind: 'boss', biome: 4, threat: 5, boss: 4, bonus: 140,
    brief: ['THE CHOIRWHEEL IS THE HEAP\'S VOICE. IT HAS NO SHIELD, ONLY RINGS OF GUARDS AND A GREAT DEAL TO SAY.', 'SHOOT THROUGH THE RINGS. IT WILL CALL WINGS IN FASTER THAN THE OTHERS.'],
    debrief: ['ITS LAST BROADCAST WAS ADDRESSED TO YOU BY NAME: "IT IS NOT DEBT. IT IS A LEASH. ASK WHO HOLDS THE BOOKS."'],
  },
  {
    id: 'final', chapter: 5, name: 'FINAL NOTICE', kind: 'demolition', biome: 5, threat: 5, bonus: 80, reward: 'rail',
    brief: ['THE TALLY CONFIRMS IT: THE TALLY IS THE HEAP. ITS SEVENTH MIND, THE ONE THAT KEEPS THE BOOKS.', 'SIX MINDS CANNOT STOP BUILDING. THE SEVENTH CANNOT ORDER THEM TO. IT COULD ONLY HIRE. WRECK THE REACTOR YARD.'],
    debrief: ['A CITY THAT GROWS FOREVER CAN NEVER BALANCE. THE TALLY FOUND ONE WAY TO ZERO. YOU ARE THE WAY.'],
  },
  {
    id: 'heart', chapter: 5, name: 'REACTOR HEART', kind: 'boss', biome: 5, threat: 6, boss: 5, bonus: 200,
    brief: ['THE LAST ASSET ON THE BOOKS IS THE ONE THAT KEEPS THEM. THE REACTOR HEART POWERS THE TALLY.', 'HIT THE SHUTTERS WHILE THEY ARE OPEN. THIS OFFICE WILL CLOSE AFTER YOUR VISIT. PLEASE DO NOT WAIT FOR A RECEIPT.'],
    debrief: ['ACCOUNT CLOSED.'],
  },
  {
    id: 'wanted', chapter: 1, name: 'MOST WANTED', kind: 'wanted', biome: 1, threat: 2, target: 45, grade: 2, bonus: 90, reward: 'afterburner',
    brief: ['THE HEAP RATES ITS PESTS WITH STARS. THE TALLY RATES ITS STAFF THE SAME WAY, AND WOULD LIKE THE TWO NUMBERS TO AGREE.', 'HOLD THREE STARS OF HEAT FOR 45 SECONDS IN ALL. EVERYTHING THAT COMES TO STOP YOU IS BILLABLE.'],
    debrief: ['YOUR NAME IS NOW ON A LIST THE HEAP KEEPS. THE TALLY HAS FRAMED A COPY.'],
  },
  {
    id: 'audit', chapter: 5, name: 'THE AUDIT', kind: 'boss', biome: 5, threat: 6, boss: 6, grade: 4, bonus: 250,
    brief: ['SOMETHING HAS BOLTED TWO OF THE HEAP\'S MINDS TOGETHER TO CHECK YOUR FIGURES. IT DISPUTES SEVERAL.', 'RESOLVE THE DISPUTE. A TITAN FIGHTS LIKE BOTH OF ITS HALVES.'],
    debrief: ['THE FIGURES STAND. THE TALLY NOTES THAT NOBODY HAS EVER OWED THIS MUCH AND LIVED, AND THAT YOU HAVE ONLY DONE ONE OF THOSE.'],
  },
];
/** The story contracts, in order. */
export const STORY = MISSIONS.filter((m) => !m.grade);
const LAST = STORY[STORY.length - 1].id;

/**
 * The debt never goes down: every credit carries a handling fee bigger than itself. What you owe is
 * what you are worth to the company, and it grades you by the most you have ever owed.
 */
export interface Grade {
  at: number;
  title: string;
  perk: string;
}
export const GRADES: Grade[] = [
  { at: 0, title: 'CONTRACTOR (DECEASED)', perk: '' },
  { at: 1_010_000, title: 'SENIOR DEBTOR', perk: 'HULL ISSUED: RAM CORE' },
  { at: 1_040_000, title: 'ASSET OF NOTE', perk: 'SPECIAL CONTRACT: MOST WANTED' },
  { at: 1_100_000, title: 'KEY LIABILITY', perk: 'HULL ISSUED: SPINDLE CORE' },
  { at: 1_200_000, title: 'PILLAR OF THE LEDGER', perk: 'SPECIAL CONTRACT: THE AUDIT' },
  { at: 1_400_000, title: 'EMPLOYEE OF THE MONTH', perk: 'REINFORCED HULL: A FOURTH RATTLE BEFORE THE TOW' },
];
export const gradeOf = (s: Save): number => GRADES.reduce((g, x, k) => (s.peak >= x.at ? k : g), 0);
/** Which Core hulls the company has issued, by grade. */
export const HULLS: { core: string; grade: number }[] = [{ core: 'maw', grade: 0 }, { core: 'ram', grade: 1 }, { core: 'spindle', grade: 3 }];
export const hullOpen = (s: Save, core: string): boolean => HULLS.some((h) => h.core === core && gradeOf(s) >= h.grade);
/** Rattles before the tow. */
export const hullOf = (s: Save): number => C.hull + (gradeOf(s) >= 5 ? 1 : 0);
/** The rest of the staff. Employee of the Month is whoever owes the most. */
export const STAFF: [string, number][] = [['THE LATE MR. VOSS', 1_390_000], ['PILOT 0031 (TWICE DECEASED)', 1_260_000], ['DRILL TEAM NINE', 1_130_000], ['A. QUILL, ESTATE OF', 1_060_000], ['THE INTERN', 1_004_000]];
export const CHAPTERS = ['ORBITAL SLUMS', 'FOUNDRY RING', 'FROZEN HULKS', 'HIVE DERELICT', 'CATHEDRAL STATION', 'REACTOR GRAVEYARD'];

export const newSave = (): Save => ({
  scrap: 0, cells: 0, relics: 0, inv: [{ id: 'ram', rarity: 0, level: 0, affixes: [], quirk: '' }], equip: [0, -1, -1, -1, -1, -1], done: [], debt: C.debt, peak: C.debt, core: 'maw', intro: false,
});

export const toGraft = (it: Item): Graft => makeGraft(it.id, it.rarity, it.affixes, it.quirk, it.level);
export const fromGraft = (g: Graft): Item => ({ id: g.def.id, rarity: g.rarity, level: g.level, affixes: g.affixes.map((a) => a.id), quirk: g.quirk });
export const defOf = (it: Item) => GRAFT_DEFS.find((d) => d.id === it.id)!;
export const itemName = (it: Item): string => RARITIES[it.rarity].name + ' ' + defOf(it).name + (it.level ? ' +' + it.level : '');

/** A mission is open once the one before it is done. */
export const isOpen = (s: Save, k: number): boolean => (MISSIONS[k].grade ? gradeOf(s) >= MISSIONS[k].grade! : k === 0 || s.done.includes(MISSIONS[k - 1].id));
export const nextMission = (s: Save): number => {
  const k = STORY.findIndex((m) => !s.done.includes(m.id));
  return k < 0 ? STORY.length - 1 : k;
};
export const finished = (s: Save): boolean => s.done.includes(LAST);

// ---------------------------------------------------------------- loadout

export const slotOf = (s: Save, idx: number): number => s.equip.indexOf(idx);

/** Fit an inventory item to a hardpoint of its kind: a free one if there is one, else the first. */
export function equip(s: Save, idx: number): void {
  if (slotOf(s, idx) >= 0) return;
  const kind = defOf(s.inv[idx]).slot;
  const slots = SLOTS.map((sl, k) => (sl.kind === kind ? k : -1)).filter((k) => k >= 0);
  const free = slots.find((k) => s.equip[k] < 0);
  s.equip[free ?? slots[0]] = idx;
}
export function unequip(s: Save, idx: number): void {
  const k = slotOf(s, idx);
  if (k >= 0) s.equip[k] = -1;
}

/** Take an item out of the inventory, keeping the hardpoints pointing at the right things. */
function removeItem(s: Save, idx: number): void {
  unequip(s, idx);
  s.inv.splice(idx, 1);
  s.equip = s.equip.map((e) => (e > idx ? e - 1 : e));
}

// ---------------------------------------------------------------- forge

/** Another item of the same graft and quality, to fuse with (-1 if none). */
export const fusePartner = (s: Save, idx: number): number => {
  const a = s.inv[idx];
  return s.inv.findIndex((b, k) => k !== idx && b.id === a.id && b.rarity === a.rarity);
};
export const fuseCost = (it: Item): { scrap: number; relics: number } => ({ scrap: C.fuseScrap[it.rarity] ?? 0, relics: it.rarity >= RARITIES.length - 2 ? 1 : 0 });
export function canFuse(s: Save, idx: number): boolean {
  const it = s.inv[idx];
  if (!it || it.rarity >= RARITIES.length - 1 || fusePartner(s, idx) < 0) return false;
  const c = fuseCost(it);
  return s.scrap >= c.scrap && s.relics >= c.relics;
}
/** Two of the same graft become one of the next quality. It keeps the better level and the first one's affixes. */
export function fuse(s: Save, idx: number): number {
  if (!canFuse(s, idx)) return idx;
  const it = s.inv[idx];
  const p = fusePartner(s, idx);
  const c = fuseCost(it);
  s.scrap -= c.scrap;
  s.relics -= c.relics;
  it.level = Math.max(it.level, s.inv[p].level);
  it.rarity++;
  // The fused graft stays where the kept one was fitted; if only the partner was fitted, it takes that hardpoint.
  const ps = slotOf(s, p);
  if (ps >= 0 && slotOf(s, idx) < 0) s.equip[ps] = idx;
  else if (ps >= 0) s.equip[ps] = -1;
  s.inv.splice(p, 1);
  s.equip = s.equip.map((e) => (e > p ? e - 1 : e));
  return p < idx ? idx - 1 : idx;
}

export const tuneCost = (it: Item): number => C.tuneCells * (it.level + 1);
export const canTune = (s: Save, idx: number): boolean => !!s.inv[idx] && s.inv[idx].level < C.maxLevel && s.cells >= tuneCost(s.inv[idx]);
/** Cells push a graft's level up: more damage per level. */
export function tune(s: Save, idx: number): void {
  if (!canTune(s, idx)) return;
  s.cells -= tuneCost(s.inv[idx]);
  s.inv[idx].level++;
}

export const scrapValue = (it: Item): number => C.scrapValue * (it.rarity + 1) * (1 + (it.level >> 1));
export function scrapItem(s: Save, idx: number): number {
  if (!s.inv[idx] || s.inv.length <= 1) return idx;
  s.scrap += scrapValue(s.inv[idx]);
  removeItem(s, idx);
  return Math.min(idx, s.inv.length - 1);
}

// ---------------------------------------------------------------- flying a mission

/** Build the Sim for a mission: this loadout, that biome and Threat, and the director pointed at the job. */
export function launch(m: Mission, s: Save, seed: number, core: string = hullOpen(s, s.core) ? s.core : 'maw'): Sim {
  const loadout = s.equip.map((e) => (e >= 0 && s.inv[e] ? toGraft(s.inv[e]) : null));
  const sim = new Sim(seed, { core, stow: true, loadout, seen: GRAFT_DEFS.filter((d) => d.signatureOf && s.inv.some((it) => it.id === d.id)).map((d) => d.id) });
  if (m.kind === 'boss') sim.director.bossTest(sim, m.boss!, m.threat);
  else sim.director.mission(sim, m.kind === 'demolition' ? ['site', 'flow', 'wreck'] : m.kind === 'wanted' ? ['wreck', 'flow'] : ['flow', 'wreck'], m.biome, m.threat, m.kind === 'tutorial', C.siteTime[Math.min(m.chapter, C.siteTime.length - 1)], C.siteGoal[Math.min(m.chapter, C.siteGoal.length - 1)]);
  return sim;
}

export interface Progress {
  state: 'flying' | 'won' | 'lost';
  /** One line for the HUD. */
  goal: string;
  why: string;
}

/** Watches a mission's Sim and says when it is over. */
export class Flight {
  private frames = 0;
  private bossDead = 0;
  private result: 'won' | 'lost' | '' = '';
  private why = '';
  /** Frames spent at three stars of heat or more. */
  private hot = 0;
  constructor(readonly m: Mission, readonly sim: Sim, readonly rattlesAllowed: number = C.hull) {}

  get hull(): number {
    return Math.max(0, this.rattlesAllowed - this.sim.rattles);
  }

  /** Call once per sim step, after it. */
  step(): Progress {
    const { m, sim } = this;
    this.frames++;
    const left = m.seconds ? Math.max(0, m.seconds * 60 - this.frames) : -1;
    const clock = left >= 0 ? `  ${Math.floor(left / 3600)}:${String(Math.floor(left / 60) % 60).padStart(2, '0')}` : '';
    let goal = '';
    let won = false, lost = false;
    switch (m.kind) {
      case 'tutorial':
      case 'tonnage':
        goal = `TONNAGE ${Math.min(sim.tonnage, m.target!)}/${m.target}${clock}`;
        won = sim.tonnage >= m.target!;
        break;
      case 'havoc':
        goal = `HAVOC X${Math.min(sim.peakHavoc, m.target!)} OF X${m.target}${clock}`;
        won = sim.peakHavoc >= m.target!;
        break;
      case 'rampage':
        goal = `RAMPAGES ${Math.min(sim.rampages, m.target!)}/${m.target}${clock}`;
        won = sim.rampages >= m.target!;
        break;
      case 'wanted':
        if (sim.heat >= 3) this.hot++;
        goal = `3 STARS OF HEAT: ${Math.floor(this.hot / 60)}/${m.target}S`;
        won = this.hot >= m.target! * 60;
        break;
      case 'demolition':
        goal = 'WRECK THE SITE';
        for (const e of sim.events) if (e.t === 'site') (won = e.won), (lost = !e.won), (this.why = 'THE SITE OUTLASTED THE CLOCK');
        break;
      case 'boss':
        goal = 'WRECK ' + (BOSSES[m.boss!]?.name ?? 'THE TITAN');
        if (!this.bossDead && sim.events.some((e) => e.t === 'bossDie')) this.bossDead = this.frames;
        won = this.bossDead > 0;
        break;
    }
    if (this.result === 'won') return { state: 'won', goal: 'CONTRACT COMPLETE - EXIT AT THE TOP WHEN READY', why: '' };
    if (!won && left === 0) (lost = true), (this.why = 'OUT OF TIME');
    if (!won && this.hull <= 0) (lost = true), (this.why = 'CORE RATTLED LOOSE - TOWED HOME');
    if (!this.result && (won || lost)) this.result = won ? 'won' : 'lost';
    return { state: this.result || 'flying', goal, why: this.result === 'lost' ? this.why : '' };
  }
}

export interface Statement {
  won: boolean;
  first: boolean;
  lines: [string, string][];
  grafts: Item[];
  story: string[];
  /** The whole campaign just ended. */
  finale: boolean;
  /** A new company grade reached with this statement (0 = none). */
  promoted: number;
}

/** Bank what came home and draw up the Tally's statement. */
export function settle(s: Save, m: Mission, sim: Sim, won: boolean, why: string): Statement {
  const first = won && !s.done.includes(m.id);
  const share = won ? 1 : 0.5;
  const scrap = Math.floor(sim.scrapTotal * share);
  const cells = Math.floor(sim.cellTotal * share);
  const bonus = won ? Math.round(m.bonus * (first ? 1 : 0.5)) : 0;
  const grafts = sim.stowed.map(fromGraft);
  if (first && m.reward) grafts.push({ id: m.reward, rarity: 1, level: m.threat, affixes: [], quirk: '' });
  let melted = 0;
  for (const it of grafts) {
    if (s.inv.length < MAX_ITEMS) s.inv.push(it);
    else melted += scrapValue(it); // the hold is full: straight to the furnace
  }
  s.scrap += scrap + bonus + melted;
  s.cells += cells;
  s.relics += sim.relics;
  if (won && first) s.done.push(m.id);
  const finale = first && m.id === LAST;
  // The arithmetic never goes your way: everything you broke is charged at replacement cost, and
  // every credit carries a handling fee a little bigger than the credit. The debt only ever rises.
  const credit = (scrap + bonus) * 10;
  const fee = Math.ceil(credit * 1.1);
  const damages = Math.round(sim.tonnage * 1.5) + 400 * sim.rattles;
  const before = gradeOf(s);
  s.debt = finale ? 0 : s.debt - credit + fee + damages;
  // The grade follows everything ever charged, so closing the account does not cost you your standing.
  s.peak += fee + damages - credit;
  const promoted = gradeOf(s) > before ? gradeOf(s) : 0;
  const lines: [string, string][] = [
    ['SCRAP BROUGHT HOME', '+' + scrap],
    ['CELLS BROUGHT HOME', '+' + cells],
  ];
  if (sim.relics) lines.push(['RELICS', '+' + sim.relics]);
  if (bonus) lines.push([first ? 'CONTRACT FEE' : 'CONTRACT FEE (REPEAT)', '+' + bonus]);
  if (melted) lines.push(['HOLD FULL - GRAFTS MELTED', '+' + melted]);
  lines.push(['GRAFTS STOWED', String(grafts.length)]);
  lines.push(['SALVAGE CREDITED', '-' + credit], ['CREDIT HANDLING FEE (110%)', '+' + fee], ['DAMAGES ASSESSED', '+' + damages], [finale ? 'BALANCE' : 'YOU NOW OWE', String(s.debt)]);
  const promo = promoted ? ['PROMOTION: ' + GRADES[promoted].title + '. ' + GRADES[promoted].perk + '. THE MORE YOU OWE, THE MORE YOU ARE WORTH.'] : [];
  return { won, first, lines, grafts, promoted, story: (won ? (first ? m.debrief : ['REPEAT CONTRACT. HALF FEE. THE TALLY ADMIRES YOUR THOROUGHNESS.']) : [why + '.', 'HALF OF WHAT YOU CARRIED MADE IT HOME. THE TOW IS ON YOUR ACCOUNT.']).concat(promo), finale };
}
