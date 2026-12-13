import { BOSSES } from '../sim/gen';
import { Graft, GRAFT_DEFS, makeGraft, RARITIES, SLOTS } from '../sim/grafts';
import { Enemy, spawnBounty } from '../sim/enemies';
import { NO_INPUT, Sim, T } from '../sim/sim';
import { TOP } from '../sim/world';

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
  /** Open contracts: the seeds of the three on offer, and how many have been completed. */
  offers: number[];
  jobs: number;
}

export type MissionKind = 'tutorial' | 'demolition' | 'boss' | 'havoc' | 'rampage' | 'tonnage' | 'wanted' | 'bounty';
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
  /** Open contracts chain several stages; they are generated, never 'done', and replaced when completed. */
  stages?: Stage[];
  open?: boolean;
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
  'THE HEART IS DARK. THE BOOKS ARE NOT.',
  'THE TALLY NEEDED SOMEWHERE TO KEEP THE LEDGER THAT COULD NOT BE DEMOLISHED. A CORE CANNOT BE KILLED, ONLY RATTLED. IT HAS BEEN WRITING ITSELF INTO YOURS SINCE THE AUCTION.',
  'YOU DO NOT OWE THE COMPANY. YOU ARE THE COMPANY: ITS ONLY ASSET, AND THE DEBT IS HOW IT COUNTS YOU. IT WILL NEVER BE ALLOWED TO REACH ZERO.',
  'THE HEAP IS ALREADY GROWING BACK. OTHER PILOTS HAVE CUT THEMSELVES LOOSE, AND THE TALLY WANTS THEM RETURNED. OPEN CONTRACTS ARE NOW POSTED IN THE HANGAR. THERE WILL ALWAYS BE THREE.',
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
    debrief: ['THE REACTOR IS DARK. THE TALLY IS STILL TALKING. CHECK WHERE THE VOICE IS COMING FROM.'],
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
  scrap: 0, cells: 0, relics: 0, inv: [{ id: 'ram', rarity: 0, level: 0, affixes: [], quirk: '' }], equip: [0, -1, -1, -1, -1, -1], done: [], debt: C.debt, peak: C.debt, core: 'maw', intro: false, offers: [1, 2, 3], jobs: 0,
});

export const toGraft = (it: Item): Graft => makeGraft(it.id, it.rarity, it.affixes, it.quirk, it.level);
export const fromGraft = (g: Graft): Item => ({ id: g.def.id, rarity: g.rarity, level: g.level, affixes: g.affixes.map((a) => a.id), quirk: g.quirk });
export const defOf = (it: Item) => GRAFT_DEFS.find((d) => d.id === it.id)!;
export const itemName = (it: Item): string => RARITIES[it.rarity].name + ' ' + defOf(it).name + (it.level ? ' +' + it.level : '');

/** A mission is open once the one before it is done. */
export const isOpen = (s: Save, k: number): boolean => (k >= MISSIONS.length ? finished(s) : MISSIONS[k].grade ? gradeOf(s) >= MISSIONS[k].grade! : k === 0 || s.done.includes(MISSIONS[k - 1].id));
export const nextMission = (s: Save): number => {
  const k = STORY.findIndex((m) => !s.done.includes(m.id));
  return k < 0 ? MISSIONS.length : k; // story done: the first open contract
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

/** One leg of a contract. Story contracts have one; open contracts chain two or three. */
export interface Stage {
  kind: MissionKind;
  target?: number;
  seconds?: number;
  boss?: number;
  /** Demolition: how many Sites. */
  count?: number;
  /** Bounty: who, and whether it is a rogue drone or a pilot who cut loose. */
  who?: string;
  rogue?: boolean;
}
export const stagesOf = (m: Mission): Stage[] => m.stages ?? [{ kind: m.kind, target: m.target, seconds: m.seconds, boss: m.boss }];

export function stageText(st: Stage): string {
  switch (st.kind) {
    case 'tutorial': return `WRECK ${st.target} TONS. NO PATROLS, NO CLOCK.`;
    case 'tonnage': return `WRECK ${st.target} TONS IN ${st.seconds} SECONDS.`;
    case 'havoc': return `REACH HAVOC X${st.target} IN ${st.seconds} SECONDS.`;
    case 'rampage': return `TRIGGER RAMPAGE ${st.target} TIMES IN ${st.seconds} SECONDS.`;
    case 'wanted': return `HOLD THREE STARS OF HEAT FOR ${st.target} SECONDS IN ALL (HAVOC X6).`;
    case 'demolition': return (st.count ?? 1) > 1 ? `WRECK ${st.count} DEMOLITION SITES, ONE AFTER ANOTHER.` : 'WRECK THE SITE TO THE LINE BEFORE ITS CLOCK RUNS OUT. FIGHTER WAVES GROW THE LONGER IT STANDS.';
    case 'boss': return `WRECK ${BOSSES[st.boss!]?.name ?? 'THE TITAN'}.`;
    case 'bounty': return `BOUNTY: BRING DOWN ${st.who}. IT WILL NOT FLY PAST. IT WILL FIGHT.`;
  }
}

/** Point the director at a stage. */
function enter(sim: Sim, m: Mission, st: Stage): void {
  const dir = sim.director;
  const site = (a: number[]) => a[Math.min(m.chapter, a.length - 1)];
  dir.empty = false;
  if (st.kind === 'boss') {
    dir.bossTest(sim, st.boss!, m.threat);
    dir.calm = false;
    return;
  }
  const seq = st.kind === 'demolition' ? ((st.count ?? 1) > 1 ? ['site'] : ['site', 'flow', 'wreck']) : st.kind === 'wanted' ? ['wreck', 'flow'] : ['flow', 'wreck'];
  dir.mission(sim, seq as never, m.biome, m.threat, st.kind === 'tutorial' || st.kind === 'bounty', site(C.siteTime), site(C.siteGoal));
  dir.empty = st.kind === 'bounty'; // a duel wants open sky
}

/** Build the Sim for a mission: this loadout, that biome and Threat, and the director pointed at the job. */
export function launch(m: Mission, s: Save, seed: number, core: string = hullOpen(s, s.core) ? s.core : 'maw'): Sim {
  const loadout = s.equip.map((e) => (e >= 0 && s.inv[e] ? toGraft(s.inv[e]) : null));
  const sim = new Sim(seed, { core, stow: true, loadout, seen: GRAFT_DEFS.filter((d) => d.signatureOf && s.inv.some((it) => it.id === d.id)).map((d) => d.id) });
  const first = stagesOf(m)[0];
  enter(sim, m, first);
  // A boss that opens the contract: run its approach off-screen so the fight starts in a few seconds.
  if (first.kind === 'boss') for (let k = 0; k < 4000 && !(sim.boss && sim.boss.bottomRow >= TOP + 8); k++) sim.step(NO_INPUT);
  return sim;
}

export interface Progress {
  state: 'flying' | 'won' | 'lost';
  /** One line for the HUD. */
  goal: string;
  why: string;
  /** Which stage is being flown (from 0), for announcing the next one. */
  stage: number;
  /** A bounty target on the field: its name and health. */
  target?: { name: string; hp: number; max: number };
}

/** Watches a mission's Sim, walks it through its stages, and says when it is over. */
export class Flight {
  readonly stages: Stage[];
  stage = 0;
  private frames = 0;
  private result: 'won' | 'lost' | '' = '';
  private why = '';
  // Per-stage counters.
  private hot = 0;
  private sites = 0;
  private bossDead = 0;
  private tons0 = 0;
  private ramp0 = 0;
  private prey: Enemy | null = null;
  constructor(readonly m: Mission, readonly sim: Sim, readonly rattlesAllowed: number = C.hull) {
    this.stages = stagesOf(m);
  }

  get hull(): number {
    return Math.max(0, this.rattlesAllowed - this.sim.rattles);
  }

  private next(): void {
    const { sim } = this;
    this.stage++;
    this.frames = this.hot = this.sites = this.bossDead = 0;
    this.tons0 = sim.tonnage;
    this.ramp0 = sim.rampages;
    sim.peakHavoc = sim.havoc;
    this.prey = null;
    enter(sim, this.m, this.stages[this.stage]);
  }

  /** Call once per sim step, after it. */
  step(): Progress {
    const { sim } = this;
    const st = this.stages[this.stage];
    const pre = this.stages.length > 1 ? `${this.stage + 1}/${this.stages.length} ` : '';
    if (this.result === 'won') return { state: 'won', goal: 'CONTRACT COMPLETE - EXIT AT THE TOP WHEN READY', why: '', stage: this.stage };
    this.frames++;
    const left = st.seconds ? Math.max(0, st.seconds * 60 - this.frames) : -1;
    const clock = left >= 0 ? `  ${Math.floor(left / 3600)}:${String(Math.floor(left / 60) % 60).padStart(2, '0')}` : '';
    let goal = '';
    let done = false, lost = false;
    let target: Progress['target'];
    switch (st.kind) {
      case 'tutorial':
      case 'tonnage': {
        const got = sim.tonnage - this.tons0;
        goal = `TONNAGE ${Math.min(got, st.target!)}/${st.target}${clock}`;
        done = got >= st.target!;
        break;
      }
      case 'havoc':
        goal = `HAVOC X${Math.min(sim.peakHavoc, st.target!)} OF X${st.target}${clock}`;
        done = sim.peakHavoc >= st.target!;
        break;
      case 'rampage':
        goal = `RAMPAGES ${Math.min(sim.rampages - this.ramp0, st.target!)}/${st.target}${clock}`;
        done = sim.rampages - this.ramp0 >= st.target!;
        break;
      case 'wanted':
        if (sim.heat >= 3) this.hot++;
        goal = `3 STARS OF HEAT: ${Math.floor(this.hot / 60)}/${st.target}S`;
        done = this.hot >= st.target! * 60;
        break;
      case 'demolition': {
        const n = st.count ?? 1;
        for (const e of sim.events) {
          if (e.t !== 'site') continue;
          if (e.won) this.sites++;
          else (lost = true), (this.why = 'THE SITE OUTLASTED THE CLOCK');
        }
        goal = n > 1 ? `WRECK THE SITES ${this.sites}/${n}` : 'WRECK THE SITE';
        done = this.sites >= n;
        break;
      }
      case 'boss': {
        goal = 'WRECK ' + (BOSSES[st.boss!]?.name ?? 'THE TITAN');
        if (!this.bossDead && sim.events.some((e) => e.t === 'bossDie')) this.bossDead = this.frames;
        // With more to do, wait for the wreck to clear (and the cache to be picked over) before moving on.
        const last = this.stage === this.stages.length - 1;
        done = this.bossDead > 0 && (last || !sim.boss || this.frames - this.bossDead > 900);
        break;
      }
      case 'bounty': {
        if (!this.prey && this.frames >= 150) {
          this.prey = spawnBounty(sim, st.rogue ? 'rogue' : 'renegade');
          sim.events.push({ t: 'banner', text: 'BOUNTY', sub: st.who + ' HAS FOUND YOU' });
        }
        goal = 'BOUNTY: ' + st.who;
        if (this.prey) target = { name: st.who!, hp: Math.max(0, this.prey.hp), max: this.prey.max! };
        done = !!this.prey && this.prey.hp <= 0;
        break;
      }
    }
    if (!done && left === 0) (lost = true), (this.why = 'OUT OF TIME');
    if (!done && this.hull <= 0) (lost = true), (this.why = 'CORE RATTLED LOOSE - TOWED HOME');
    if (done && this.stage < this.stages.length - 1) {
      this.next();
      return { state: 'flying', goal: `${this.stage + 1}/${this.stages.length} ` + stageText(this.stages[this.stage]), why: '', stage: this.stage };
    }
    if (!this.result && (done || lost)) this.result = done ? 'won' : 'lost';
    return { state: this.result || 'flying', goal: pre + goal, why: this.result === 'lost' ? this.why : '', stage: this.stage, target };
  }
}

// ---------------------------------------------------------------- open contracts

const rnd = (seed: number) => {
  let a = (seed * 2654435761) >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const ADJ = ['ROUTINE', 'HOSTILE', 'UNPAID', 'MANDATORY', 'VOLUNTARY', 'RETROACTIVE', 'URGENT', 'DISCRETIONARY', 'SEASONAL', 'OVERDUE'];
const NOUN = ['WRITE-DOWN', 'OVERTIME', 'RECOVERY', 'FORECLOSURE', 'STOCKTAKE', 'RESTRUCTURING', 'COLLECTION', 'ADJUSTMENT', 'LIQUIDATION', 'REVIEW'];
/** Pilots who hacked themselves free of the company, by the callsigns they took. */
const LOOSE = ['LOCKJAW', 'MAGPIE', 'NINE-LIVES', 'SEVERANCE', 'PAID-IN-FULL', 'WRITE-OFF', 'GOLDEN PARACHUTE', 'NO FORWARDING ADDRESS', 'CLEAN SLATE', 'THE DEFAULTER'];
export const OFFERS = 3;

/**
 * An open contract, built from a seed: two or three stages mixed from every kind of work, some
 * capped with a boss, some with several Sites, some with a bounty. They never run out.
 */
export function openContract(seed: number, jobs: number): Mission {
  const r = rnd(seed);
  const int = (n: number) => Math.floor(r() * n);
  const pick = <X>(a: X[]): X => a[int(a.length)];
  // Threat climbs to a ceiling: past it a boss core outgrows anything the workshop can build.
  const threat = Math.min(C.openThreatMax, C.openThreat + Math.floor(jobs / C.openThreatEvery));
  const biome = int(CHAPTERS.length);
  const basic = (): Stage => {
    const k = int(4);
    if (k === 0) return { kind: 'tonnage', target: 25000 + 5000 * int(4), seconds: 150 };
    if (k === 1) return { kind: 'havoc', target: 6 + int(3), seconds: 150 };
    if (k === 2) return { kind: 'rampage', target: 2, seconds: 240 };
    return { kind: 'wanted', target: 20 + 10 * int(3) };
  };
  const bounty = (): Stage => (r() < 0.4 ? { kind: 'bounty', rogue: true, who: 'ROGUE UNIT ' + (100 + int(900)) } : { kind: 'bounty', who: pick(LOOSE) });
  const boss = (): Stage => ({ kind: 'boss', boss: jobs >= 4 && r() < 0.3 ? 6 : int(BOSSES.length) });
  // The first three on offer show the range; after that it is the luck of the draw.
  const shape = seed <= OFFERS ? seed - 1 : int(6);
  let stages: Stage[];
  let brief: string[];
  if (shape === 0 || shape === 5) {
    const b = bounty();
    stages = shape === 0 ? [b] : [basic(), b];
    brief = b.rogue
      ? [`${b.who} STOPPED ANSWERING THE HEAP AND NEVER STARTED ANSWERING US. IT HUNTS ALONE AND IT HAS BEEN HUNTING CONTRACTORS.`, 'IT DOES NOT FLY PAST. IT HOLDS THE SKY ABOVE YOU AND FIGHTS. AT HALF STRENGTH IT CALLS ESCORTS.']
      : [`A PILOT CALLING THEMSELVES ${b.who} DELETED THEIR OWN DEBT AND LEFT WITH COMPANY PROPERTY: THEMSELVES. THIS IS THEFT.`, 'THEY FLY WHAT YOU FLY AND KNOW WHAT YOU KNOW. RECOVER THE ASSET. CONDITION IS NOT IMPORTANT. DO NOT ASK THEM HOW THEY DID IT.'];
  } else if (shape === 1) {
    stages = [{ kind: 'demolition', count: 2 + int(2) }];
    brief = ['THE HEAP REBUILDS IN ROWS. SO WE KNOCK IT DOWN IN ROWS.', 'EVERY SITE HAS ITS OWN CLOCK AND DRAWS ITS OWN FIGHTERS. LOSE ONE AND THE CONTRACT IS VOID.'];
  } else if (shape === 2) {
    stages = [basic(), boss()];
    brief = ['ONE OF THE HEAP\'S MINDS HAS BEEN RECAST FROM ITS OWN WRECKAGE. THEY DO THAT. IT IS WHY THERE IS ALWAYS WORK.', 'MAKE ENOUGH NOISE TO DRAW IT OUT, THEN WRECK IT AGAIN.'];
  } else if (shape === 3) {
    stages = [basic(), { kind: 'demolition', count: 1 }, r() < 0.5 ? boss() : bounty()];
    brief = ['A LONG SHIFT. THREE JOBS ON ONE TANK OF LUCK, AND WHAT COMES LAST HAS BEEN WAITING FOR YOU TO TIRE.', 'RATTLES CARRY OVER BETWEEN JOBS. SO DOES EVERYTHING YOU STOW.'];
  } else {
    stages = [{ kind: 'demolition', count: 1 }, boss()];
    brief = ['SOMETHING IS GUARDING A BUILDING SITE. THE TALLY WOULD LIKE NEITHER TO EXIST.', 'THE SITE FIRST. ITS OWNER WILL COME TO COMPLAIN.'];
  }
  const last = stages[stages.length - 1];
  const name = last.kind === 'bounty' ? 'BOUNTY: ' + last.who : pick(ADJ) + ' ' + pick(NOUN);
  return {
    id: 'open:' + seed, chapter: biome, name, kind: last.kind, biome, threat, stages, open: true,
    bonus: 60 + 15 * threat + 40 * stages.length,
    brief,
    debrief: [pick(['THE TALLY HAS UPDATED YOUR FIGURES. THEY ARE LARGER.', 'GOOD WORK IS ITS OWN REWARD. IT IS ALSO BILLABLE.', 'ANOTHER CONTRACT HAS BEEN POSTED IN ITS PLACE. THERE WILL ALWAYS BE THREE.', 'THE HEAP IS ALREADY PUTTING IT BACK. JOB SECURITY IS A BENEFIT.'])],
  };
}

/** Every contract the hangar lists: the story, the specials, then the open contracts on offer. */
export const missionCount = MISSIONS.length + OFFERS;
export const missionAt = (s: Save, k: number): Mission => (k < MISSIONS.length ? MISSIONS[k] : openContract(s.offers[k - MISSIONS.length], s.jobs));

export interface Statement {
  won: boolean;
  first: boolean;
  lines: [string, string][];
  grafts: Item[];
  story: string[];
  /** The whole campaign just ended. */
  finale: boolean;
  /** The contract's name (an open contract is replaced as soon as it is settled). */
  name: string;
  /** A new company grade reached with this statement (0 = none). */
  promoted: number;
}

/** Bank what came home and draw up the Tally's statement. */
export function settle(s: Save, m: Mission, sim: Sim, won: boolean, why: string): Statement {
  const first = won && (!!m.open || !s.done.includes(m.id));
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
  if (won && m.open) {
    // An open contract is replaced by a fresh one.
    const slot = s.offers.findIndex((x) => 'open:' + x === m.id);
    s.jobs++;
    if (slot >= 0) s.offers[slot] = 1000 + s.jobs * 7919 + slot * 104729;
  } else if (won && first) s.done.push(m.id);
  const finale = first && m.id === LAST;
  // The arithmetic never goes your way: everything you broke is charged at replacement cost, and
  // every credit carries a handling fee a little bigger than the credit. The debt only ever rises.
  const credit = (scrap + bonus) * 10;
  const fee = Math.ceil(credit * 1.1);
  const damages = Math.round(sim.tonnage * 1.5) + 400 * sim.rattles;
  const before = gradeOf(s);
  s.debt += fee + damages - credit;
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
  lines.push(['SALVAGE CREDITED', '-' + credit], ['CREDIT HANDLING FEE (110%)', '+' + fee], ['DAMAGES ASSESSED', '+' + damages], ['YOU NOW OWE', String(s.debt)]);
  const promo = promoted ? ['PROMOTION: ' + GRADES[promoted].title + '. ' + GRADES[promoted].perk + '. THE MORE YOU OWE, THE MORE YOU ARE WORTH.'] : [];
  return { won, first, lines, grafts, promoted, name: m.name, story: (won ? (first ? m.debrief : ['REPEAT CONTRACT. HALF FEE. THE TALLY ADMIRES YOUR THOROUGHNESS.']) : [why + '.', 'HALF OF WHAT YOU CARRIED MADE IT HOME. THE TOW IS ON YOUR ACCOUNT.']).concat(promo), finale };
}
