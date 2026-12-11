import { Sfx } from './audio/sfx';
import { clampView, InputManager } from './input/input';
import { Fx } from './render/fx';
import { BIOMES } from './sim/gen';
import { DebugInfo, Records, Renderer } from './render/render';
import { Sim } from './sim/sim';
import { VIEW_H, VIEW_W } from './sim/world';

const STEP_MS = 1000 / 60;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
const sfx = new Sfx();
let fx = new Fx();

// Seed: "#seed-1234" in the URL replays that exact run; otherwise pick one.
const m = /^#seed-(\d+)$/.exec(location.hash);
const newSeed = () => (Math.random() * 0xffffffff) >>> 0;
let sim = new Sim(m ? Number(m[1]) >>> 0 : newSeed());

// Lifetime records live in localStorage (best Altitude, best Tonnage, total Tonnage, boss kills).
const SAVE_KEY = 'scrapjaw.v1';
const records: Records = { bestAltitude: 0, bestTonnage: 0, totalTonnage: 0, bossKills: 0 };
const settings = { muted: false, autoFire: false };
try {
  const raw = JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}');
  Object.assign(records, raw.records ?? {});
  Object.assign(settings, raw.settings ?? {});
} catch {
  // No storage here (private mode, sandboxed frame): play on without saves.
}
/** What this run has already added to the lifetime totals. */
let banked = { tonnage: 0, kills: 0 };
function save(): void {
  records.bestAltitude = Math.max(records.bestAltitude, Math.floor(sim.altitude / 8));
  records.bestTonnage = Math.max(records.bestTonnage, sim.tonnage);
  records.totalTonnage += sim.tonnage - banked.tonnage;
  records.bossKills += sim.bossKills - banked.kills;
  banked = { tonnage: sim.tonnage, kills: sim.bossKills };
  settings.muted = sfx.muted;
  settings.autoFire = input.autoFire;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ records, settings }));
  } catch {
    // ignore
  }
}

const hooks = window as unknown as Record<string, unknown>;
function begin(): void {
  fx = new Fx();
  fx.banner = { text: 'SECTOR 1', sub: BIOMES[0].name, life: 170 };
  banked = { tonnage: 0, kills: 0 };
  renderer.records = records;
  renderer.reset();
  // Handy for poking at the sim from the console.
  hooks.scrapjaw = { sim, fx, input };
}

// Integer scaling only, measured in device pixels so the art stays crisp on any DPR.
function fit(): void {
  const dpr = window.devicePixelRatio || 1;
  const scale = Math.max(1, Math.floor(Math.min((window.innerWidth * dpr) / VIEW_W, (window.innerHeight * dpr) / VIEW_H)));
  canvas.style.width = `${(VIEW_W * scale) / dpr}px`;
  canvas.style.height = `${(VIEW_H * scale) / dpr}px`;
}
window.addEventListener('resize', fit);
fit();

const input = new InputManager((cx, cy) => {
  const r = canvas.getBoundingClientRect();
  return clampView(((cx - r.left) / r.width) * VIEW_W, ((cy - r.top) / r.height) * VIEW_H);
});
const dbg: DebugInfo = { on: false, frameMs: 0, simMs: 0, fps: 60 };
input.onGesture = () => sfx.unlock();
input.onToggle = (id) => {
  if (id === 'dbg') dbg.on = !dbg.on;
  else sfx.muted = !sfx.muted;
};
input.onRestart = () => {
  save();
  sim = new Sim(newSeed());
  begin();
};
sfx.muted = settings.muted;
if (settings.autoFire) input.autoFire = true;
begin();
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => document.hidden && save());

let last = performance.now();
let acc = 0;

function frame(now: number): void {
  const dt = Math.min(100, now - last);
  last = now;
  acc += dt;
  dbg.frameMs += (dt - dbg.frameMs) * 0.1;
  dbg.fps += (1000 / Math.max(1, dt) - dbg.fps) * 0.1;

  // Fixed 60Hz sim, decoupled from the display's refresh rate.
  let steps = 0;
  while (acc >= STEP_MS && steps < 4) {
    acc -= STEP_MS;
    steps++;
    if (fx.hitstop > 0) {
      fx.hitstop--; // hit-stop: the sim holds its breath, effects keep moving
    } else {
      input.swapSlots = sim.swap ? sim.swap.slots : null;
      input.focus = sim.ship.mendFocus;
      input.occupied = sim.ship.grafts.map((g, i) => (g ? i : -1)).filter((i) => i >= 0);
      const t0 = performance.now();
      sim.step(input.poll());
      dbg.simMs += (performance.now() - t0 - dbg.simMs) * 0.1;
      fx.handle(sim.events, sim.ship.x, sim.ship.y, sim.ship.dashT > 0);
      sfx.handle(sim.events);
      // Bank progress every 10 seconds and at every boss kill.
      if (sim.frame % 600 === 0 || sim.events.some((e) => e.t === 'bossDie')) save();
    }
    fx.update();
  }
  if (acc > STEP_MS * 4) acc = 0;

  renderer.draw(sim, fx, input, dbg, sfx.muted);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
