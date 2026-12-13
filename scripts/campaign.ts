/**
 * Headless campaign: the bot flies every contract in order and does simple workshop housekeeping
 * between flights (fuse what can be fused, fit the best graft per hardpoint, spend Cells on what is fitted).
 *
 *   npx tsx scripts/campaign.ts [seed] [tries per contract]
 */
import * as C from '../src/game/campaign';
import { SLOTS } from '../src/sim/grafts';
import { bot } from './headless';

export function housekeeping(s: C.Save): void {
  for (let k = 0; k < s.inv.length; k++) while (C.canFuse(s, k)) k = C.fuse(s, k);
  const worth = (it: C.Item) => it.rarity * 3 + it.level + (it.id === 'ram' ? -1 : 0);
  s.equip = s.equip.map(() => -1);
  SLOTS.forEach((sl, i) => {
    let best = -1;
    s.inv.forEach((it, k) => {
      if (C.defOf(it).slot === sl.kind && !s.equip.includes(k) && (best < 0 || worth(it) > worth(s.inv[best]))) best = k;
    });
    s.equip[i] = best;
  });
  for (let again = true; again; ) {
    again = false;
    for (const e of s.equip) if (e >= 0 && C.canTune(s, e)) (C.tune(s, e), (again = true));
  }
}

/** Fly one contract with the bot. */
export function fly(m: C.Mission, s: C.Save, seed: number): { won: boolean; why: string; secs: number; st: C.Statement } {
  const sim = C.launch(m, s, seed, 'maw');
  const flight = new C.Flight(m, sim, C.hullOf(s));
  let p = flight.step();
  let f = 0;
  for (; f < 60 * 60 * 12 && p.state === 'flying'; f++) {
    sim.step(bot(sim));
    p = flight.step();
  }
  const won = p.state === 'won';
  return { won, why: p.why || (won ? '' : 'gave up after 12 minutes'), secs: Math.round(f / 60), st: C.settle(s, m, sim, won, p.why) };
}

const isMain = typeof process !== 'undefined' && !!process.argv?.[1]?.endsWith('campaign.ts');
if (isMain) {
  let seed = Number(process.argv[2] ?? 1) >>> 0;
  const tries = Number(process.argv[3] ?? 6);
  const s = C.newSave();
  for (const m of C.STORY) {
    let n = 0, res;
    do {
      housekeeping(s);
      res = fly(m, s, seed++);
      n++;
      if (!res.won) console.log(`   fail ${m.name}: ${res.why} at ${res.secs}s`);
    } while (!res.won && n < tries);
    const fit = s.equip.map((e) => (e >= 0 ? `${s.inv[e].id}${s.inv[e].rarity}+${s.inv[e].level}` : '-')).join(' ');
    console.log(`${res.won ? 'WON ' : 'LOST'} ${m.name.padEnd(16)} tries ${n} ${String(res.secs).padStart(4)}s  scrap ${s.scrap} cells ${s.cells} relics ${s.relics} hold ${s.inv.length} owed ${s.debt} | ${fit}`);
    if (!res.won && m.kind !== 'boss') {
      // The bot does not climb a structure, so it is a poor judge of these: mark it done and carry on to see the rest.
      console.log('   (skipped: marked done so the run can continue)');
      s.done.push(m.id);
    } else if (!res.won) break;
  }
  // Then open contracts, for as long as asked.
  for (let job = 0; job < Number(process.argv[4] ?? 0); job++) {
    const slot = job % C.OFFERS;
    const m = C.missionAt(s, C.MISSIONS.length + slot);
    housekeeping(s);
    const res = fly(m, s, seed++);
    console.log(`${res.won ? 'WON ' : 'LOST'} ${m.name.padEnd(28)} T${m.threat} ${C.stagesOf(m).map((x) => x.kind).join('+').padEnd(26)} ${String(res.secs).padStart(4)}s ${res.why}  owed ${s.debt}`);
  }
}
