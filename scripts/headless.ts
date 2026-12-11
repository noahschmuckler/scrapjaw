/**
 * Headless sim run: no DOM, no rendering. A simple bot wrecks towers and the
 * script prints stats plus a state hash, so two runs can be compared.
 *
 *   npm run sim -- [seed] [frames]
 */
import { GIRDER } from '../src/sim/materials';
import { Input, Sim } from '../src/sim/sim';
import { CELL, COLS } from '../src/sim/world';

const seed = Number(process.argv[2] ?? 1) >>> 0;
const frames = Number(process.argv[3] ?? 60 * 60);
const sim = new Sim(seed);

let stuck = 0, lastX = 0, lastY = 0, wander = 0;

/** Fly beside the nearest standing leg and Smash sideways through it; otherwise hoover. */
export function bot(sim: Sim): Input {
  const s = sim.ship;
  const w = sim.world;
  let leg = -1;
  for (let c = 0; c < COLS && leg < 0; c++) if (w.mat[40 * COLS + c] === GIRDER) leg = c;
  const input: Input = { mx: 0, my: 0, fire: true, vacuum: false, smash: false, reset: false };

  // Wedged against something: back off downward and sideways for a moment.
  stuck = s.x === lastX && s.y === lastY ? stuck + 1 : 0;
  lastX = s.x;
  lastY = s.y;
  if (stuck > 20) wander = 40;
  if (wander > 0) {
    wander--;
    input.mx = sim.frame % 160 < 80 ? -1 : 1;
    input.my = 0.5;
    input.smash = s.smashCd === 0;
    return input;
  }

  let tx: number, ty: number;
  if (leg >= 0 && sim.slabs.length === 0) {
    tx = leg * CELL - 15;
    ty = 40 * CELL - 2;
    if (Math.abs(s.x - tx) < 3 && Math.abs(s.y - ty) < 3) {
      input.mx = 1;
      input.smash = s.smashCd === 0;
      return input;
    }
    // Route around the feet: line up below them first, then climb.
    if (Math.abs(s.x - tx) >= 3) ty = 380;
    if (Math.abs(s.y - 380) > 4 && Math.abs(s.x - tx) >= 3) tx = s.x;
  } else {
    // Sweep under the wreck with the vacuum on.
    tx = 135 + Math.sin(sim.frame / 90) * 100;
    ty = 400;
    input.vacuum = true;
  }
  const dx = tx - s.x, dy = ty - s.y;
  const d = Math.hypot(dx, dy);
  if (d > 1) (input.mx = dx / d), (input.my = dy / d);
  return input;
}

let peakDebris = 0, peakCells = 0, breaks = 0, impacts = 0;
const t0 = performance.now();
for (let f = 0; f < frames; f++) {
  sim.step(bot(sim));
  peakDebris = Math.max(peakDebris, sim.debrisCount);
  peakCells = Math.max(peakCells, sim.world.solidCount);
  for (const e of sim.events) {
    if (e.t === 'break') breaks++;
    else if (e.t === 'slabImpact') impacts++;
  }
}
const ms = performance.now() - t0;
console.log(
  JSON.stringify(
    {
      seed, frames, hash: sim.hash().toString(16),
      towers: sim.towerCount, tonnage: sim.tonnage, scrap: sim.scrap, meter: sim.meter, rattles: sim.rattles,
      breaks, impacts, peakCells, peakDebris, msPerStep: +(ms / frames).toFixed(4),
    },
    null, 2,
  ),
);
