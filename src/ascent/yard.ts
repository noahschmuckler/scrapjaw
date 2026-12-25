/**
 * The yard at Anvil Reach: what a ship can be fitted with between contracts, and the contracts themselves. Pure.
 *
 * A deep crew goes into each hulk first, on foot, and preps it for stripping. Their report is the contract's small
 * print: it changes the climb. The Scrapjaws make the last pass over what is left standing, against a tonnage quota.
 */
import { Rng } from '../sim/rng';
import type { Ascent } from './sim';
import { GRAFTS, SLOTS } from './tuning';

export interface Prep { name: string; report: string; effect: string; pay: number; quota: number }
export const PREPS: Record<string, Prep> = {
  clean: { name: 'PREPPED CLEAN', report: 'ALL SIX DECKS WALKED. NOTHING BIT US.', effect: 'NO SURPRISES', pay: 1, quota: 1 },
  cut: { name: 'SPARS CUT', report: 'WE CUT THE SPARS. MOST OF THEM. MIND YOUR HEAD.', effect: 'WEAK SCAFFOLD, MORE FALLING WRECKAGE', pay: 1.1, quota: 1.15 },
  charges: { name: 'CHARGES LEFT IN', report: 'RAN OUT OF SHIFT BEFORE WE RAN OUT OF CHARGES.', effect: 'TWICE THE EXPLOSIVE TANKS', pay: 1.1, quota: 1.2 },
  nest: { name: 'NEST FOUND', report: 'DECK NINE IS ASLEEP. WE LEFT ON TIPTOE.', effect: 'MANY MORE MOTHS', pay: 1.5, quota: 0.9 },
  rich: { name: 'HOLDS STILL FULL', report: 'NOBODY EVER UNLOADED HER. CRATES TO THE CEILING.', effect: 'MORE CARGO, HIGHER QUOTA', pay: 1.35, quota: 1.3 },
  rush: { name: 'CREW PULLED EARLY', report: 'THE SCHEDULE MOVED. IT ALWAYS MOVES.', effect: 'A FASTER CLIMB', pay: 1.55, quota: 0.95 },
  drained: { name: 'BULWARKS DRAINED', report: 'SIPHONED THE HOVER TANKS. FOR SAFETY. ALSO FOR THE STILL.', effect: 'BULWARK ENGINES AT HALF STRENGTH', pay: 0.85, quota: 1.35 },
};
const HULKS = ['THE PATIENT WIDOW', 'KARST DIVIDEND', 'SEVENTH APOLOGY', 'GRANDMOTHERS ANVIL', 'LONG ARGUMENT', 'DEBT OF HONOUR', 'THE COLD SUPPER', 'IRON LULLABY', 'NO REFUNDS', 'THE UNPAID CHOIR', 'BROTHERS QUARREL', 'SLOW THUNDER', 'THE LAST SENSIBLE IDEA', 'HOLLOW KING'];
const CREWS = ['DEEP CREW 4', 'THE BRASSBEARDS', 'LAMP SECTION', 'DEEP CREW 9', 'THE UNDERKEEL LOT', 'OLD HESTA AND SONS', 'CUTTERS LOCAL 12'];

export interface Job { hulk: string; crew: string; prep: string; quota: number; pay: number }
/** Three hulks on the board. The first is always the plainest. */
export function offers(rng: Rng, round: number): Job[] {
  const pool = Object.keys(PREPS).filter((k) => k !== 'clean'), names = [...HULKS], out: Job[] = [], base = 430 + 190 * Math.min(round - 1, 7);
  for (let k = 0; k < 3; k++) {
    const prep = k === 0 && round < 3 ? 'clean' : pool.splice(rng.int(pool.length), 1)[0], P = PREPS[prep];
    out.push({ hulk: names.splice(rng.int(names.length), 1)[0], crew: CREWS[rng.int(CREWS.length)], prep, quota: Math.round((base * P.quota) / 10) * 10, pay: Math.round(((150 + 30 * Math.min(round - 1, 8)) * P.pay) / 5) * 5 });
  }
  return out;
}
/** What the job paid: in full with a bonus over quota, by the ton under it. */
export interface Slip { hulk: string; tons: number; quota: number; pay: number; bonus: number; salvage: number }
export function settle(job: Job, tons: number, salvage: number): Slip {
  const met = tons >= job.quota, over = Math.max(0, tons / job.quota - 1);
  return { hulk: job.hulk, tons, quota: job.quota, pay: Math.round(job.pay * (met ? 1 : 0.6 * (tons / job.quota))), bonus: met ? Math.round(job.pay * Math.min(0.5, 0.2 + over * 0.4)) : 0, salvage };
}

export const PRICE: Record<string, number> = { vulcan: 90, saw: 120, scatter: 130, rail: 170, ram: 150, mortar: 160, coil: 80, plate: 110 };
export const CORE = {
  armour: { name: 'THICKER HULL', text: 'ONE MORE HULL PLATE', cost: 160, max: 2 },
  drive: { name: 'MAUL DRIVE', text: 'SMASH IS READY SOONER', cost: 140, max: 3 },
  guns: { name: 'BIGGER GUNS', text: 'NOSE CANNON HITS HARDER', cost: 150, max: 3 },
};
export type Core = keyof typeof CORE;

export interface Offer { id: string; name: string; text: string; cost: number; kind: 'fit' | 'weld' | 'mend' | 'core' | 'patch'; ok: boolean; note: string }
/** Everything the yard will do at one hardpoint (0..5), or to the ship itself (6). */
export function options(a: Ascent, slot: number): Offer[] {
  const out: Offer[] = [], add = (o: Omit<Offer, 'ok'>, able = true) => out.push({ ...o, ok: able && a.scrap >= o.cost });
  if (slot === 6) {
    if (a.ship.hull < a.hullMax) add({ id: 'patch', name: 'PATCH THE HULL', text: 'ONE PLATE BACK', cost: 60, kind: 'patch', note: `${a.ship.hull}/${a.hullMax}` });
    for (const [id, c] of Object.entries(CORE)) { const n = a.core[id as Core], full = n >= c.max; add({ id, name: c.name, text: c.text, cost: full ? 0 : c.cost * (n + 1), kind: 'core', note: full ? 'MAX' : `${n}/${c.max}` }, !full); }
    return out;
  }
  const g = a.grafts[slot];
  if (g && g.hp < g.max) add({ id: g.id, name: 'MEND ' + GRAFTS[g.id].name, text: `${g.hp} OF ${g.max} LEFT IN IT`, cost: Math.ceil((PRICE[g.id] * 0.4 * (g.max - g.hp)) / g.max / 5) * 5, kind: 'mend', note: '' });
  for (const [id, d] of Object.entries(GRAFTS)) {
    if (d.slot !== SLOTS[slot].kind) continue;
    if (g?.id === id) { const full = g.level >= 3; add({ id, name: `WELD ON A SECOND`, text: `${d.name} MARK ${Math.min(3, g.level + 1)}`, cost: full ? 0 : Math.round((PRICE[id] * (0.8 + 0.5 * g.level)) / 5) * 5, kind: 'weld', note: full ? 'MAX' : '' }, !full); }
    else add({ id, name: d.name, text: d.text, cost: PRICE[id], kind: 'fit', note: g ? 'SWAP' : '' });
  }
  return out;
}
/** Pay for an offer and have it done. */
export function buy(a: Ascent, slot: number, o: Offer): boolean {
  const now = options(a, slot).find((x) => x.id === o.id && x.kind === o.kind);
  if (!now?.ok || a.phase !== 'dock') return false;
  a.scrap -= now.cost;
  const g = a.grafts[slot];
  if (o.kind === 'patch') a.ship.hull++;
  else if (o.kind === 'core') { a.core[o.id as Core]++; if (o.id === 'armour') a.ship.hull++; }
  else if (o.kind === 'mend') g!.hp = g!.max;
  else a.grafts[slot] = a.graft(o.id, o.kind === 'weld' ? g!.level + 1 : 1);
  return true;
}
