/** Fly ASCENT with a simple bot: npx tsx scripts/ascent.ts [from-to seeds] [rounds] */
import { Ascent, du, Input, Mat, N, NO_INPUT } from '../src/ascent/sim';
import { buy, options } from '../src/ascent/yard';

/** Looks at the lanes near the ship, dodges what is coming down, Smashes when something is about to land. */
export function pilot(a: Ascent): Input {
  const s = a.ship, v = a.v;
  if (a.phase !== 'play') return { ...NO_INPUT, skip: true };
  let best = 0, score = -1e9;
  for (let k = -7; k <= 7; k++) {
    const u = s.u + k;
    let q = -Math.abs(k) * 0.35;
    for (let r = 1; r < 16; r++) { const m = a.solid(u, v + r); if (m === Mat.Bulwark) q -= 14 / r + 1; else if (m) q -= 2.5 / r; }
    for (const o of a.orbs) { const y = o.v - v; if (y > -1 && y < 9 && Math.abs(du(o.u + o.du * 0.25, u)) < 1.2) q -= 6 / (1 + Math.abs(y)); }
    for (const b of a.slabs) for (const c of b.cells) { const y = b.v + c.r - v; if (y > -2 && y < 26 && Math.abs(du(b.c + c.c + 0.5, u)) < 1.6) q -= 5 / (1 + Math.abs(y) * 0.2); }
    for (const m of a.moths) { const y = m.v - v; if (m.state === 'dive' && y > 0 && y < 20 && Math.abs(du(m.u, u)) < 1.8) q -= 6; else if (m.state !== 'sleep' && y > 0 && Math.abs(du(m.u, u)) < 1) q += 1.2; }
    for (const p of a.pickups) if (Math.abs(p.v - v) < 14 && Math.abs(du(p.u, u)) < 1.5) q += 0.25;
    if (q > score) (score = q), (best = k);
  }
  const danger = a.orbs.some((o) => Math.hypot(du(o.u, s.u), o.v - v) < 2.6) || a.slabs.some((b) => b.cells.some((c) => Math.hypot(du(b.c + c.c + 0.5, s.u), b.v + c.r + 0.5 - v) < 3)) || a.moths.some((m) => m.state !== 'sleep' && Math.hypot(du(m.u, s.u), m.v - v) < 3) || !!a.solid(s.u, v + 1.6);
  return { mx: Math.max(-1, Math.min(1, best * 0.7)), my: s.y > 7 ? -0.6 : s.y < 4 ? 0.5 : 0, fire: true, smash: danger && s.cd === 0 && s.hold < 2 && !s.dash, rampage: a.meter >= 70, skip: true };
}

/** Spend the scrap as a plain player would: mend, then fill the empty hardpoints, then weld. */
export function shop(a: Ascent): void {
  for (const kind of ['patch', 'mend', 'fit', 'weld']) for (const slot of [6, 0, 2, 3, 4, 5, 1]) {
    if (kind === 'fit' && a.grafts[slot]) continue;
    const list = options(a, slot).filter((o) => o.ok && o.kind === kind); if (list.length) buy(a, slot, list[(a.round + slot) % list.length]);
  }
}

export function fly(seed: number, rounds: number) {
  const a = new Ascent(seed);
  const n: Record<string, number> = {};
  const log: string[] = [];
  let f = 0, from = 0;
  while (a.round <= rounds && f++ < 60 * 60 * 14) {
    if (a.phase === 'dock') shop(a);
    a.step(pilot(a));
    for (const e of a.events) { n[e.t] = (n[e.t] ?? 0) + 1; if (e.t === 'gate') { log.push(`R${a.round} ${a.tons}/${a.job.quota}T ${a.haul}+${a.job.pay}$ ${Math.round((f - from) / 60)}s hull ${a.ship.hull} build ${a.grafts.map((q) => (q ? q.id + q.level : '-')).join(' ')} purse ${a.scrap}`); from = f; } }
    if (a.phase === 'dead') { log.push(`DEAD in R${a.round} at ${Math.round(a.progress * 100)}% after ${Math.round((f - from) / 60)}s`); break; }
  }
  return { a, n, log, frames: f };
}

if (process.argv[1]?.endsWith('ascent.ts')) {
  const t0 = performance.now(); let total = 0;
  const [lo, hi] = (process.argv[2] ?? '1-4').split('-').map(Number);
  for (let seed = lo; seed <= (hi ?? lo); seed++) {
    const { a, n, log, frames } = fly(seed, Number(process.argv[3] ?? 6)); total += frames;
    console.log(`seed ${seed}: ${log.join(' | ')}\n   score ${a.score} chain ${a.best.chain}`, JSON.stringify(n));
  }
  console.log(((performance.now() - t0) / total).toFixed(3), 'ms per step;', N, 'lanes');
}
