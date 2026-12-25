import { Music } from './audio/music';
import { Sfx } from './audio/sfx';
import { InputManager } from './input/input';
import * as C from './game/campaign';
import { drawUi, forgeTap, newUi, pickSlot, Screen, uiRects } from './render/campaign';
import { Fx } from './render/fx';
import { BIOMES } from './sim/gen';
import { drawHangar, Hangar, hangarRects, unlocked } from './render/hangar';
import { drawLab, labRects, labTap, newLab } from './render/lab';
import { DebugInfo, Records, Renderer } from './render/render';
import { attach, makeGraft } from './sim/grafts';
import { CORES, NO_INPUT, PAINTS, Sim, T } from './sim/sim';
import { TOP } from './sim/world';
import { VIEW_H, VIEW_W } from './sim/world';

const STEP_MS = 1000 / 60;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
const sfx = new Sfx();
const music = new Music();
let fx = new Fx();

// Seed: "#seed-1234" in the URL replays that exact run; otherwise pick one.
const m = /^#seed-(\d+)$/.exec(location.hash);
const newSeed = () => (Math.random() * 0xffffffff) >>> 0;
let sim: Sim;

// Lifetime records live in localStorage (best Altitude, best Tonnage, total Tonnage, boss kills).
const SAVE_KEY = 'scrapjaw.v1';
const records: Records = { bestAltitude: 0, bestTonnage: 0, totalTonnage: 0, bossKills: 0, seen: [] };
const lab = newLab();
const settings = { muted: false, music: true, autoFire: false, core: 'maw', paint: 'stock', lab: { picks: lab.picks, rarity: lab.rarity, boss: lab.boss, threat: lab.threat } };
try {
  const raw = JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}');
  Object.assign(records, raw.records ?? {});
  Object.assign(settings, raw.settings ?? {});
  Object.assign(lab, settings.lab ?? {});
} catch {
  // No storage here (private mode, sandboxed frame): play on without saves.
}
// The campaign keeps its own save: the hold, the hardpoints, the contracts done and the debt.
const CAMP_KEY = 'scrapjaw.campaign.v1';
const camp: C.Save = C.newSave();
try {
  Object.assign(camp, JSON.parse(localStorage.getItem(CAMP_KEY) ?? '{}'));
  camp.peak = Math.max(camp.peak, camp.debt); // saves from before grades existed
} catch {
  // no storage: the campaign lasts as long as the page does
}
const saveCamp = (): void => {
  try {
    localStorage.setItem(CAMP_KEY, JSON.stringify(camp));
  } catch {
    // ignore
  }
};
/** What is flying: nothing yet (title), an endless run (or a lab fight on top of one), or a campaign contract. */
let mode: 'title' | 'endless' | 'campaign' = 'title';
const ui = newUi();
let flight: C.Flight | null = null;
/** Once a contract is decided: the frame to show the statement, and how it went. */
let ending: { at: number; won: boolean; why: string } | null = null;
/** The exit portal: it opens when the contract is complete; leaving is the pilot's call. */
const PORTAL = { x: VIEW_W / 2, y: 84, r: 15 };
/** After NOT YET, the portal ignores the ship until it has flown clear. */
let portalHold = false;
/** The stage last announced, and the bounty target's health bar. */
let stageWas = 0;
let prey: C.Progress['target'];
// Cores and paints unlock from the records; anything the save names that is not (or no longer) unlocked falls back to stock.
const unlockables = [...CORES.map((c) => ({ id: 'core:' + c.id, name: c.name, need: c.need })), ...PAINTS.map((p) => ({ id: 'paint:' + p.id, name: p.name + ' PAINT', need: p.need }))];
const isOpen = (id: string): boolean => unlocked(unlockables.find((u) => u.id === id)?.need, records);
if (!isOpen('core:' + settings.core) || !CORES.some((c) => c.id === settings.core)) settings.core = 'maw';
if (!isOpen('paint:' + settings.paint) || !PAINTS.some((p) => p.id === settings.paint)) settings.paint = 'stock';
const known = new Set(unlockables.filter((u) => isOpen(u.id)).map((u) => u.id));
const hangar: Hangar = { open: false, core: settings.core, paint: settings.paint };
sim = new Sim(m ? Number(m[1]) >>> 0 : newSeed(), { core: settings.core, seen: records.seen });

/** Phone haptics for the moments that should land in the hand (where the browser has them; iOS Safari does not). */
const BUZZ: Record<string, number | number[]> = { smash: 12, rattle: [40, 30, 60], graftBreak: 35, attach: [10, 20, 10], coreBreak: 50, bossDie: [60, 40, 120], dock: 25 };
function buzz(): void {
  if (sfx.muted || !navigator.vibrate) return;
  for (const e of sim.events) {
    const v = BUZZ[e.t];
    if (v) {
      navigator.vibrate(v);
      return;
    }
  }
}

/** What this run has already added to the lifetime totals. */
let banked = { tonnage: 0, kills: 0 };
/** An unlock waiting for a quiet moment to be announced. */
let toast = '';
function save(): void {
  settings.lab = { picks: lab.picks, rarity: lab.rarity, boss: lab.boss, threat: lab.threat };
  if (lab.running || mode !== 'endless') {
    // A lab fight is a test and a contract has its own books: keep the settings, leave the records alone.
    settings.muted = sfx.muted;
    settings.music = music.on;
    settings.autoFire = input.autoFire;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ records, settings }));
    } catch {
      // ignore
    }
    return;
  }
  records.bestAltitude = Math.max(records.bestAltitude, Math.floor(sim.altitude / 8));
  records.bestTonnage = Math.max(records.bestTonnage, sim.tonnage);
  records.totalTonnage += sim.tonnage - banked.tonnage;
  records.bossKills += sim.bossKills - banked.kills;
  banked = { tonnage: sim.tonnage, kills: sim.bossKills };
  for (const id of sim.seen) if (!records.seen.includes(id)) records.seen.push(id);
  // Anything newly unlocked gets announced.
  const fresh = unlockables.filter((u) => !known.has(u.id) && isOpen(u.id));
  if (fresh.length) {
    fresh.forEach((u) => known.add(u.id));
    toast = fresh.map((u) => u.name).join(', ') + ' - SEE THE HANGAR';
  }
  settings.muted = sfx.muted;
  settings.music = music.on;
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
  renderer.setLook(sim.core.id, settings.paint);
  // Handy for poking at the sim from the console.
  hooks.scrapjaw = { sim, fx, input, records, hangar, music, camp, ui, flight };
}

/**
 * Fill the screen. On a high-density display (a phone) the canvas is scaled to fit exactly: a game
 * pixel is 4-5 device pixels there, so an uneven step cannot be seen. On a 1x display it sticks to
 * whole multiples so the art stays crisp. On a touch screen taller than the game, the game sits at
 * the top and the spare strip at the bottom is thumb room (the stick works from there).
 */
function fit(): void {
  const dpr = window.devicePixelRatio || 1;
  const cs = getComputedStyle(document.body);
  const availH = window.innerHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
  const exact = Math.min((window.innerWidth * dpr) / VIEW_W, (availH * dpr) / VIEW_H);
  const scale = dpr >= 2 ? exact : Math.max(1, Math.floor(exact));
  canvas.style.width = `${(VIEW_W * scale) / dpr}px`;
  canvas.style.height = `${(VIEW_H * scale) / dpr}px`;
  const spare = availH - (VIEW_H * scale) / dpr;
  document.body.style.alignItems = spare > 24 && matchMedia('(pointer: coarse)').matches ? 'flex-start' : 'center';
}
window.addEventListener('orientationchange', () => setTimeout(fit, 250));
window.addEventListener('resize', fit);
fit();

const input = new InputManager((cx, cy) => {
  const r = canvas.getBoundingClientRect();
  // Not clamped: a thumb resting on the strip below the game still steers.
  return { x: ((cx - r.left) / r.width) * VIEW_W, y: ((cy - r.top) / r.height) * VIEW_H };
});
const dbg: DebugInfo = { on: false, frameMs: 0, simMs: 0, fps: 60 };
input.onGesture = () => {
  sfx.unlock();
  const a = sfx.graph;
  if (a) music.attach(a.ctx, a.out, a.noise);
};
// iOS only lets audio start from the *end* of a touch (touchend / click), not the start of one, so listen for those too.
for (const ev of ['pointerup', 'touchend', 'click']) window.addEventListener(ev, () => input.onGesture(), { passive: true });
// And on iOS the ringer switch silences web audio unless the page says it is playing media.
try {
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
} catch {
  // not supported here
}
/** Lab fight bookkeeping: when the arena locked, graft breaks so far, and when to go back to the lab screen. */
const fight = { start: 0, breaks: 0, end: 0 };
const setLab = (open: boolean): void => {
  lab.open = open;
  input.panel = open ? labRects(lab) : null;
};
/** Start the lab's fight: a fresh ship with the chosen grafts, already on the boss's doorstep. */
const startLab = (): void => {
  save();
  lab.running = true;
  mode = 'endless';
  flight = null;
  sim = new Sim(newSeed(), { core: settings.core, seen: [...records.seen] });
  sim.ship.grafts.fill(null);
  lab.picks.forEach((id, i) => id && attach(sim, i, makeGraft(id, lab.rarity, [], '', lab.threat)));
  sim.director.bossTest(sim, lab.boss, lab.threat);
  // Run the approach off-screen so the fight starts in a few seconds.
  for (let k = 0; k < 4000 && !(sim.boss && sim.boss.bottomRow >= TOP + 8); k++) sim.step(NO_INPUT);
  fight.start = fight.breaks = fight.end = 0;
  begin();
  fx.banner = { text: sim.boss?.def.name ?? 'BOSS', sub: 'BOSS LAB - THREAT ' + lab.threat, life: 120 };
};
const setScreen = (s: Screen): void => {
  ui.screen = s;
  input.panel = s ? uiRects(ui, camp) : null;
};
/** Fly a contract: the fitted grafts and nothing else; what you find goes in the hold. */
const startMission = (): void => {
  const m = C.missionAt(camp, ui.sel);
  lab.running = false;
  mode = 'campaign';
  sim = C.launch(m, camp, newSeed());
  stageWas = 0;
  prey = undefined;
  flight = new C.Flight(m, sim, C.hullOf(camp));
  ending = null;
  ui.cleared = portalHold = false;
  setScreen('');
  begin();
  fx.banner = { text: m.name, sub: C.CHAPTERS[m.chapter] + (m.open ? ' - OPEN CONTRACT' : ' - CONTRACT ' + (ui.sel + 1)), life: 150 };
};
/** Bank the haul, draw up the statement, and show it. */
const endMission = (won: boolean, why: string): void => {
  if (!flight) return;
  ui.statement = C.settle(camp, flight.m, sim, won, why);
  flight = null;
  ending = null;
  saveCamp();
  setScreen('debrief');
};
const tell = (cards: string[]): void => {
  ui.story = cards;
  ui.page = 0;
  setScreen('story');
};
/** SND cycles: everything, effects only, silence. */
const cycleSound = (): void => {
  if (!sfx.muted && music.on) music.on = false;
  else if (!sfx.muted) sfx.muted = true;
  else (sfx.muted = false), (music.on = true);
};
/** ASCENT, the 3D mode, runs over the top of this page; the 2D game holds still underneath. */
let ascent: import('./ascent/main').Handle | null = null;
let boarding = false;
const openAscent = async (seed?: number, round?: number): Promise<void> => {
  if (ascent || boarding) return;
  boarding = true;
  try {
    const { launch } = await import('./ascent/main');
    ascent = launch({
      music, graph: () => sfx.graph, unlock: () => input.onGesture(), muted: () => sfx.muted, seed, round, touch: matchMedia('(pointer: coarse)').matches,
      sound: () => (sfx.muted ? 'OFF' : music.on ? 'ON' : 'EFFECTS ONLY'), cycleSound,
      onExit: () => { ascent = null; delete (window as unknown as Record<string, unknown>).ascent; last = performance.now(); acc = 0; save(); },
    });
    (window as unknown as Record<string, unknown>).ascent = ascent;
  } catch (e) {
    console.error(e);
    fx.banner = { text: 'ASCENT NEEDS WEBGL', sub: 'THIS BROWSER WOULD NOT START THE 3D VIEW', life: 200 };
  } finally {
    boarding = false;
  }
};
/** A tap or key on one of the campaign / title screens. */
const uiTap = (id: string): void => {
  const sc = ui.screen;
  if (id.startsWith('key:')) {
    const k = id.slice(4);
    const primary: Partial<Record<Screen, string>> = { title: 'campaign', story: 'next', brief: 'fly', debrief: 'next', pause: 'resume', leave: 'leave', hangar: 'brief', how: 'back' };
    const back: Partial<Record<Screen, string>> = { how: 'back', brief: 'back', hangar: 'title', pause: 'resume', leave: 'stay' };
    if (k === 'enter' || k === ' ') id = primary[sc] ?? '';
    else if (k === 'escape') id = back[sc] ?? '';
    else if (sc === 'title' && k >= '1' && k <= '5') id = ['campaign', 'ascent', 'endless', 'lab', 'how'][Number(k) - 1];
    else if (sc === 'hangar' && k === 'tab') id = 'tab:' + (ui.tab === 'missions' ? 'workshop' : 'missions');
    else if (sc === 'hangar' && ui.tab === 'missions' && (k === 'arrowdown' || k === 's')) id = 'mis:' + Math.min(C.missionCount - 1, ui.sel + 1);
    else if (sc === 'hangar' && ui.tab === 'missions' && (k === 'arrowup' || k === 'w')) id = 'mis:' + Math.max(0, ui.sel - 1);
    else return;
  }
  const [kind, what] = id.split(':');
  if (sc === 'title') {
    if (kind === 'campaign') {
      ui.sel = C.nextMission(camp);
      ui.tab = 'missions';
      if (!camp.intro) ((camp.intro = true), saveCamp(), tell(C.INTRO));
      else setScreen('hangar');
    } else if (kind === 'endless') {
      mode = 'endless';
      lab.running = false;
      setScreen('');
      restart();
    } else if (kind === 'ascent') void openAscent();
    else if (kind === 'lab') (setScreen(''), setLab(true));
    else if (kind === 'how') setScreen('how');
  } else if (sc === 'how') setScreen('title');
  else if (sc === 'story') {
    if (ui.page < ui.story.length - 1) ui.page++;
    else setScreen('hangar');
  } else if (sc === 'pause') {
    if (kind === 'resume') setScreen('');
    else if (kind === 'abort') endMission(ui.cleared, 'CONTRACT ABANDONED');
  } else if (sc === 'leave') {
    if (kind === 'leave') endMission(true, '');
    else if (kind === 'stay') ((portalHold = true), setScreen(''));
  } else if (sc === 'brief') {
    if (kind === 'fly') startMission();
    else setScreen('hangar');
  } else if (sc === 'debrief') {
    const st = ui.statement;
    if (st?.won && ui.sel < C.MISSIONS.length) ui.sel = C.nextMission(camp);
    ui.tab = st?.promoted ? 'staff' : st && st.grafts.length ? 'workshop' : 'missions';
    pickSlot(ui, camp, ui.slot);
    if (st?.finale) tell(C.EPILOGUE);
    else setScreen('hangar');
  } else if (sc === 'hangar') {
    if (kind === 'tab') ((ui.tab = what as 'missions' | 'workshop' | 'staff'), pickSlot(ui, camp, ui.slot));
    else if (kind === 'core' && ui.tab === 'staff') {
      if (C.hullOpen(camp, what)) ((camp.core = what), saveCamp());
    }
    else if (kind === 'title') return setScreen('title');
    else if (kind === 'mis') ui.sel = Number(what);
    else if (kind === 'brief') {
      if (C.isOpen(camp, ui.sel)) return setScreen('brief');
    } else if (ui.tab === 'workshop' && forgeTap(ui, camp, id)) saveCamp();
    setScreen('hangar'); // the buttons depend on the tab and the hold
  }
};
const restart = (): void => {
  if (mode === 'campaign') return setScreen('pause');
  if (lab.running) return startLab();
  save();
  sim = new Sim(newSeed(), { core: settings.core, seen: records.seen });
  begin();
};
const setHangar = (open: boolean): void => {
  if (open) (save(), (hangar.core = settings.core), (hangar.paint = settings.paint));
  hangar.open = open;
  input.panel = open ? hangarRects() : null;
};
input.onToggle = (id) => {
  if (id === 'dbg') dbg.on = !dbg.on;
  else if (id === 'ship') mode === 'campaign' ? setScreen('pause') : setHangar(true);
  else cycleSound();
};
input.onPanel = (id) => {
  if (ui.screen) return uiTap(id);
  if (lab.open) {
    const go = labTap(lab, id);
    input.panel = labRects(lab);
    if (go === 'fight') (setLab(false), startLab());
    else if (go === 'back') {
      setLab(false);
      // Nothing to go back to after a finished lab fight, or when the lab was opened from the title.
      if (mode !== 'endless' || (lab.running && fight.end)) ((lab.running = false), (mode = 'title'), setScreen('title'));
    }
    return;
  }
  // Keys: 1-3 pick a Core, 4-7 a paint, Enter launches, H or Esc goes back, B opens the Boss Lab.
  if (id === 'key:b') id = 'lab';
  if (id === 'lab') {
    settings.core = hangar.core;
    setHangar(false);
    setLab(true);
    return;
  }
  if (id.startsWith('key:')) {
    const k = id.slice(4);
    if (k >= '1' && k <= '3') id = 'core:' + CORES[Number(k) - 1].id;
    else if (k >= '4' && k <= '7') id = 'paint:' + PAINTS[Number(k) - 4].id;
    else if (k === 'enter') id = 'launch';
    else if (k === 'h' || k === 'escape') id = 'resume';
    else if (k === 't') id = 'title';
    else return;
  }
  const [kind, what] = id.split(':');
  if (kind === 'core' && isOpen(id)) hangar.core = what;
  else if (kind === 'paint' && isOpen(id)) {
    hangar.paint = settings.paint = what;
    renderer.setLook(sim.core.id, what);
  } else if (kind === 'title') {
    settings.core = hangar.core;
    setHangar(false);
    save();
    lab.running = false;
    mode = 'title';
    setScreen('title');
  } else if (kind === 'launch') {
    lab.running = false;
    settings.core = hangar.core;
    setHangar(false);
    restart();
  } else if (kind === 'resume') {
    // A Core picked here is kept for the next run.
    settings.core = hangar.core;
    setHangar(false);
    save();
  }
};
input.onRestart = restart;
sfx.muted = settings.muted;
music.on = settings.music;
if (settings.autoFire) input.autoFire = true;
begin();
// The title comes first. "#lab" opens straight into the Boss Lab, "#seed-N" or "#run" straight into an endless run.
if (location.hash === '#lab') setLab(true);
else if (m || location.hash === '#run') mode = 'endless';
else setScreen('title');
// "#ascent" opens the 3D mode; "#ascent-3" its third round; "#ascent-3-42" that round with seed 42.
const climbTo = /^#ascent(?:-(\d+))?(?:-(\d+))?$/.exec(location.hash);
if (climbTo) void openAscent(climbTo[2] ? Number(climbTo[2]) : undefined, climbTo[1] ? Number(climbTo[1]) : undefined);
window.addEventListener('pagehide', saveCamp);
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => document.hidden && save());

let goal = '';
let last = performance.now();
let acc = 0;

function frame(now: number): void {
  if (ascent) {
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  const dt = Math.min(100, now - last);
  last = now;
  acc += dt;
  dbg.frameMs += (dt - dbg.frameMs) * 0.1;
  dbg.fps += (1000 / Math.max(1, dt) - dbg.fps) * 0.1;

  // Fixed 60Hz sim, decoupled from the display's refresh rate.
  let steps = 0;
  if (hangar.open || lab.open || ui.screen) acc = 0; // paused
  while (acc >= STEP_MS && steps < 4) {
    acc -= STEP_MS;
    steps++;
    if (fx.hitstop > 0) {
      fx.hitstop--; // hit-stop: the sim holds its breath, effects keep moving
    } else {
      input.swapSlots = sim.swap ? sim.swap.slots : null;
      input.focus = sim.ship.mendFocus;
      input.rampageReady = sim.meter >= T.cargo.meterMax && sim.rampage === 0;
      input.occupied = sim.ship.grafts.map((g, i) => (g ? i : -1)).filter((i) => i >= 0);
      const t0 = performance.now();
      sim.step(input.poll());
      dbg.simMs += (performance.now() - t0 - dbg.simMs) * 0.1;
      fx.handle(sim.events, sim.ship.x, sim.ship.y, sim.ship.dashT > 0);
      sfx.handle(sim.events);
      if (input.touchSeen) buzz();
      if (flight) {
        const p = flight.step();
        prey = p.target;
        if (p.stage !== stageWas) {
          stageWas = p.stage;
          fx.banner = { text: `STAGE ${p.stage + 1} OF ${flight.stages.length}`, sub: C.stageText(flight.stages[p.stage]).slice(0, 64), life: 170 };
        }
        if (p.state === 'won' && !ui.cleared) {
          ui.cleared = true;
          fx.banner = { text: 'CONTRACT COMPLETE', sub: 'STAY AND WRECK, OR FLY INTO THE EXIT AT THE TOP', life: 200 };
        }
        // Lost, or Rattled out after the job was done (which still pays in full): towed home either way.
        if (!ending && (p.state === 'lost' || (ui.cleared && flight.hull <= 0))) {
          ending = { at: sim.frame + 70, won: ui.cleared, why: p.why };
          fx.banner = { text: 'TOWED HOME', sub: ui.cleared ? 'THE CONTRACT WAS ALREADY COMPLETE' : p.why, life: 150 };
        }
        if (ui.cleared && !ending) {
          const d = Math.hypot(sim.ship.x - PORTAL.x, sim.ship.y - PORTAL.y);
          if (d > PORTAL.r + 22) portalHold = false;
          else if (d < PORTAL.r && !portalHold) setScreen('leave');
        }
        goal = p.goal;
        if (ending && sim.frame >= ending.at) endMission(ending.won, ending.why);
      }
      if (lab.running && !fight.end) {
        const b = sim.boss;
        if (b?.locked && !fight.start) fight.start = sim.frame;
        for (const e of sim.events) {
          if (e.t === 'graftBreak') fight.breaks++;
          if (e.t === 'bossDie') {
            const secs = Math.round((sim.frame - fight.start) / 60);
            lab.result = `${b?.def.name ?? 'BOSS'} AT THREAT ${lab.threat}: WRECKED IN ${secs} SECONDS|RATTLES ${sim.rattles}   GRAFTS BROKEN ${fight.breaks}   GRAFTS LEFT ${sim.ship.grafts.filter(Boolean).length}`;
            fight.end = sim.frame + 300;
          }
        }
      } else if (lab.running && fight.end && sim.frame >= fight.end && !lab.open) setLab(true);
      // Bank progress every 10 seconds and at every boss kill.
      if (sim.frame % 600 === 0 || sim.events.some((e) => e.t === 'bossDie')) save();
    }
    fx.update();
  }
  if (acc > STEP_MS * 4) acc = 0;
  if (toast && !fx.banner && sim.frame > 200) {
    fx.banner = { text: 'UNLOCKED', sub: toast, life: 170 };
    toast = '';
  }

  music.update({ havoc: sim.havoc, rampage: sim.rampage > 0, boss: !!sim.boss?.locked && !sim.boss.dying, biome: sim.biome, quiet: hangar.open || !!ui.screen }, sfx.muted);
  renderer.audioStatus = sfx.status;
  renderer.soundLabel = sfx.muted ? 'OFF' : music.on ? 'SND' : 'SFX';
  renderer.draw(sim, fx, input, dbg, sfx.muted);
  if (lab.running && !lab.open && fight.start && !fight.end) {
    // The fight clock.
    const s = Math.floor((sim.frame - fight.start) / 60);
    renderer.text(`LAB ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, 4, 66, '#ff7aa8');
  }
  if (flight && ui.cleared && !ui.screen) {
    // The exit: a slow gold whirl at the top of the screen.
    const g = renderer.ctx, tk = now / 300;
    for (let k = 0; k < 14; k++) {
      const a = tk + (k * Math.PI) / 7, rr = PORTAL.r - ((k * 5 + now / 60) % PORTAL.r);
      g.fillStyle = k & 1 ? '#ffd700' : '#fff3a0';
      g.fillRect(Math.round(PORTAL.x + Math.cos(a) * rr) - 1, Math.round(PORTAL.y + Math.sin(a) * rr * 0.8) - 1, 2, 2);
    }
    for (let k = 0; k < 24; k++) {
      const a = -tk * 0.6 + (k * Math.PI) / 12;
      g.fillStyle = '#ffb347';
      g.fillRect(Math.round(PORTAL.x + Math.cos(a) * PORTAL.r), Math.round(PORTAL.y + Math.sin(a) * PORTAL.r * 0.8), 1, 1);
    }
    renderer.text('EXIT', PORTAL.x, PORTAL.y + PORTAL.r + 2, (now >> 9) & 1 ? '#ffffff' : '#ffd700', 'center');
  }
  if (flight && prey && prey.hp > 0 && !ui.screen) {
    // The bounty's health, along the bottom edge.
    const g = renderer.ctx;
    renderer.text(prey.name, VIEW_W / 2, VIEW_H - 19, '#ff7aa8', 'center');
    g.fillStyle = '#232a47';
    g.fillRect(34, VIEW_H - 11, 202, 5);
    g.fillStyle = prey.hp < prey.max / 2 ? '#ff2e6c' : '#ffd700';
    g.fillRect(35, VIEW_H - 10, Math.round((200 * prey.hp) / prey.max), 3);
  }
  if (flight && !ui.screen) {
    // The contract, the hull and the hold, under the buttons.
    renderer.text(goal, 4, 44, '#ffd700');
    renderer.text('HULL ' + 'I'.repeat(flight.hull) + '.'.repeat(Math.max(0, flight.rattlesAllowed - flight.hull)) + '   STOWED ' + sim.stowed.length, 4, 52, flight.hull <= 1 ? '#ff7aa8' : '#c6cbd9');
    if (flight.m.kind === 'tutorial' && !ending) {
      const k = sim.tonnage < 300 ? 0 : sim.tonnage < 900 ? 1 : sim.tonnage < 1500 ? 2 : sim.tonnage < 2000 ? 3 : 4;
      const tips = input.touchSeen
        ? ['DRAG YOUR LEFT THUMB TO FLY. THE GUN FIRES ITSELF.', 'TAP SMASH TO RAM THROUGH WHAT IS IN FRONT OF YOU.', 'CUT THE SUPPORTS. WHAT HANGS, FALLS.', 'BLUE CELLS FILL THE METER. TAP IT WHEN IT GLOWS.', 'GRAFTS YOU FIND GO IN THE HOLD FOR THE WORKSHOP.']
        : ['WASD OR ARROWS TO FLY. J FIRES (F FOR AUTO-FIRE).', 'L TO SMASH: RAM THROUGH WHAT IS IN FRONT OF YOU.', 'CUT THE SUPPORTS. WHAT HANGS, FALLS.', 'BLUE CELLS FILL THE METER. SPACE WHEN IT GLOWS.', 'GRAFTS YOU FIND GO IN THE HOLD FOR THE WORKSHOP.'];
      renderer.text(tips[k], VIEW_W / 2, 300, (now >> 9) & 1 ? '#ffffff' : '#5ef2ff', 'center');
    }
  }
  if (ui.screen) drawUi(renderer, ui, camp, input.touchSeen, Math.floor(now / 16), settings.paint);
  else if (lab.open) drawLab(renderer, lab, input.touchSeen, Math.floor(now / 16));
  else if (hangar.open) drawHangar(renderer, hangar, records, sim.core.id, input.touchSeen, Math.floor(now / 16));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
