/**
 * Headless sim run: no DOM, no rendering. A simple bot plays the run and the
 * script prints stats plus a state hash, so two runs can be compared.
 *
 *   npm run sim -- [seed] [frames]
 */
import { graftCount } from '../src/sim/grafts';
import { Input, Sim } from '../src/sim/sim';
import { COLS, VIEW_W } from '../src/sim/world';

/** Dodge shots, sit under whatever can be shot, vacuum everything, Smash upward when ready. */
export function bot(sim: Sim): Input {
  const s = sim.ship;
  const w = sim.world;
  const input: Input = {
    mx: 0, my: 0, fire: true, vacuum: true, smash: false, slot: -1, decline: false,
    rampage: sim.meter >= 100 && sim.rampage === 0, relic: sim.relics >= 3 && sim.frame % 60 === 0,
  };
  if (sim.swap) {
    // Replace the most worn graft that the new one can take the place of.
    let best = sim.swap.slots[0];
    for (const i of sim.swap.slots) if (s.grafts[i]!.dur / s.grafts[i]!.max < s.grafts[best]!.dur / s.grafts[best]!.max) best = i;
    input.slot = best;
    return input;
  }
  // Target: a pickup, else the boss core column / nearest husk, else sweep.
  let tx = VIEW_W / 2 + Math.sin(sim.frame / 110) * 105, ty = 400;
  if (sim.pickups.length) (tx = sim.pickups[0].x), (ty = sim.pickups[0].y);
  else if (sim.husks.length) (tx = sim.husks[0].x), (ty = Math.min(440, sim.husks[0].y + 20));
  else if (sim.boss?.locked && !sim.boss.dying) tx = VIEW_W / 2 + Math.sin(sim.frame / 70) * (sim.boss.gens > 0 ? 80 : 14);
  let fx = (tx - s.x) * 0.08, fy = (ty - s.y) * 0.08;
  // Repulsion from enemy shots and enemies.
  const push = (x: number, y: number, r: number, k: number) => {
    const dx = s.x - x, dy = s.y - y, d = Math.hypot(dx, dy);
    if (d < r && d > 0.01) (fx += (dx / d) * k * (1 - d / r)), (fy += (dy / d) * k * 0.5 * (1 - d / r));
  };
  for (let i = 0; i < sim.enemyBulletCount; i++) push(sim.ebx[i], sim.eby[i], 34, 5);
  for (const e of sim.enemies) push(e.x, e.y, 40, 4);
  for (const sl of sim.slabs) push(sl.col * 8 + sl.w * 4, w.toScreen(sl.y) + sl.h * 8, 40, 5);
  const d = Math.hypot(fx, fy);
  if (d > 0.3) (input.mx = fx / Math.max(1, d)), (input.my = fy / Math.max(1, d));
  // Smash up into solid stuff above.
  const c = Math.max(0, Math.min(COLS - 1, Math.floor((s.x + 1) / 8)));
  const r = w.rowOf(s.y - 30);
  if (s.smashCd === 0 && w.mat[r * COLS + c] && !input.mx) (input.my = -1), (input.smash = true);
  // A Sapper on the hull: shake it off.
  if (s.smashCd === 0 && sim.enemies.some((e) => e.def.behavior === 'sapper' && e.state >= 10)) input.smash = true;
  return input;
}

const isMain = typeof process !== 'undefined' && !!process.argv?.[1]?.endsWith('headless.ts');
if (isMain) {
  const seed = Number(process.argv[2] ?? 1) >>> 0;
  const frames = Number(process.argv[3] ?? 60 * 60 * 6);
  const sim = new Sim(seed);
  const count: Record<string, number> = {};
  let bossIn = 0, peakCells = 0, peakDebris = 0;
  const t0 = performance.now();
  for (let f = 0; f < frames; f++) {
    sim.step(bot(sim));
    for (const e of sim.events) {
      count[e.t] = (count[e.t] ?? 0) + 1;
      const tm = (sim.frame / 60).toFixed(0).padStart(4) + 's';
      if (e.t === 'graftBreak') console.log(tm, 'break ', sim.ship.grafts.map((g) => (g ? g.def.id : '-')).join(' '));
      if (e.t === 'attach') console.log(tm, 'attach', sim.ship.grafts.map((g) => (g ? `${g.def.id}:${Math.round((100 * g.dur) / g.max)}` : '-')).join(' '));
      if (e.t === 'banner') console.log(tm, 'banner', e.text, '/', e.sub);
      if (e.t === 'bossPhase') console.log(tm, 'boss phase', e.phase);
      if (e.t === 'site') console.log(tm, e.won ? 'site WON' : 'site lost', 'integrity', 'sector', sim.sector);
      if (e.t === 'rampage' && e.on) console.log(tm, 'RAMPAGE');
      if (e.t === 'yank') console.log(tm, 'yanked');
      if (e.t === 'mutator') console.log(tm, 'MUTATOR', e.id);
      if (e.t === 'bossDie') console.log(tm, `boss dead after ${((sim.frame - bossIn) / 60).toFixed(0)}s`);
    }
    if (sim.boss?.locked && !bossIn) bossIn = sim.frame;
    if (!sim.boss) bossIn = 0;
    peakCells = Math.max(peakCells, sim.world.solidCount);
    peakDebris = Math.max(peakDebris, sim.debrisCount);
  }
  const ms = performance.now() - t0;
  console.log({
    seed, frames, sector: sim.sector, threat: sim.threat, tonnage: sim.tonnage, rattles: sim.rattles, relics: sim.relics, sitesWon: sim.sitesWon,
    grafts: graftCount(sim), peakCells, peakDebris, msPerStep: +(ms / frames).toFixed(4), hash: sim.hash().toString(16),
  });
  console.log(count);
}
