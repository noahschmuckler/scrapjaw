import data from '../data/grafts.json';
import type { BossDef } from './gen';
import type { Sim } from './sim';
import { Debris, T } from './sim';

export type SlotKind = 'nose' | 'wing' | 'flank' | 'aft';

export interface GraftDef {
  id: string;
  name: string;
  slot: SlotKind;
  role: string;
  signatureOf?: string;
  wear: { model: 'fire' | 'pulse' | 'burn' | 'tick' | 'stress'; per?: number; amount?: number; stressMul?: number };
  weapon?: {
    kind: 'bullet' | 'lob';
    interval: number;
    damage: number;
    speed: number;
    count: number;
    spread: number;
    life: number;
    blast?: { radius: number; damage: number };
  };
  mods?: { ramPower?: number; smashCooldownMul?: number; vacuumRangeMul?: number; passiveRadiusMul?: number; soak?: number };
}

export interface Rarity {
  id: string;
  name: string;
  color: string;
  durability: number;
  intervalMul: number;
  huskScrap: number;
}

export const GRAFT_DEFS = data.grafts as GraftDef[];
export const RARITIES = data.rarities as Rarity[];
export const JUNK = 0, STANDARD = 1, TUNED = 2, ABOMINATION = 3;

export const graftDef = (id: string): GraftDef => {
  const d = GRAFT_DEFS.find((g) => g.id === id);
  if (!d) throw new Error(`unknown graft ${id}`);
  return d;
};

/** The six hardpoints: Nose, Wing L/R, Flank L/R, Aft. Offsets are from the Core's centre. */
export const SLOTS: { kind: SlotKind; ox: number; oy: number; label: string }[] = [
  { kind: 'nose', ox: 0, oy: -11, label: 'N' },
  { kind: 'wing', ox: -12, oy: -1, label: 'W' },
  { kind: 'wing', ox: 12, oy: -1, label: 'W' },
  { kind: 'flank', ox: -9, oy: 8, label: 'F' },
  { kind: 'flank', ox: 9, oy: 8, label: 'F' },
  { kind: 'aft', ox: 0, oy: 12, label: 'A' },
];
export const GRAFT_HALF = 4;
const CORE_HALF = 2.5;

export interface Graft {
  def: GraftDef;
  rarity: number;
  max: number;
  dur: number;
  /** Frames until the weapon can fire again. */
  cd: number;
  /** Activations since attach, for per-N-shots wear. */
  uses: number;
}

export interface Husk {
  x: number;
  y: number;
  vx: number;
  vy: number;
  graft: Graft;
  /** Slot it came off, so it goes back where it was. */
  slot: number;
  life: number;
}

export interface Pickup {
  x: number;
  y: number;
  graft: Graft;
  life: number;
  /** Boss cache items share a group: take one and the rest go. 0 = on its own. */
  group: number;
  /** Frames during which flying over it does nothing (just declined). */
  snooze: number;
}

export function makeGraft(id: string, rarity: number): Graft {
  const def = graftDef(id);
  const max = Math.round(T.graft.baseDurability * RARITIES[rarity].durability);
  return { def, rarity, max, dur: max, cd: 0, uses: 0 };
}

export function graftCount(sim: Sim): number {
  let n = 0;
  for (const g of sim.ship.grafts) if (g) n++;
  return n;
}

/** Combined passive modifiers of everything bolted on. */
export function shipMods(sim: Sim) {
  let ramPower = T.smash.ramPower, smashCdMul = 1, vacRange = 1, passive = 1, soak = 0, soakSlot = -1;
  sim.ship.grafts.forEach((g, i) => {
    const m = g?.def.mods;
    if (!m) return;
    if (m.ramPower) ramPower = Math.max(ramPower, m.ramPower);
    if (m.smashCooldownMul) smashCdMul *= m.smashCooldownMul;
    if (m.vacuumRangeMul) vacRange *= m.vacuumRangeMul;
    if (m.passiveRadiusMul) passive *= m.passiveRadiusMul;
    if (m.soak && m.soak > soak) (soak = m.soak), (soakSlot = i);
  });
  return { ramPower, smashCdMul, vacRange, passive, soak, soakSlot };
}

// ------------------------------------------------------------------ attach / break

export function attach(sim: Sim, slot: number, g: Graft): void {
  sim.ship.grafts[slot] = g;
  g.cd = 10;
  sim.events.push({ t: 'attach', x: sim.ship.x + SLOTS[slot].ox, y: sim.ship.y + SLOTS[slot].oy, rarity: g.rarity });
}

export function freeSlotFor(sim: Sim, kind: SlotKind): number {
  for (let i = 0; i < SLOTS.length; i++) if (SLOTS[i].kind === kind && !sim.ship.grafts[i]) return i;
  return -1;
}

/** Durability loss from use. Rampage-style immunity etc. would hook in here. */
export function wear(sim: Sim, slot: number, amount: number): void {
  const g = sim.ship.grafts[slot];
  if (!g || amount <= 0) return;
  const before = g.dur / g.max;
  g.dur -= amount;
  if (g.dur <= 0) breakGraft(sim, slot);
  else if (before >= 0.1 && g.dur / g.max < 0.1) sim.events.push({ t: 'warn' });
}

/** Durability loss from being hit. A Plate Rack soaks part of what is aimed at the others. */
export function stress(sim: Sim, slot: number, amount: number): void {
  const g = sim.ship.grafts[slot];
  if (!g) return;
  const { soak, soakSlot } = shipMods(sim);
  let own = amount * (g.def.wear.stressMul ?? 1);
  if (soakSlot >= 0 && soakSlot !== slot) {
    const soaked = amount * soak;
    own = amount - soaked;
    wear(sim, soakSlot, soaked * (sim.ship.grafts[soakSlot]!.def.wear.stressMul ?? 1));
  }
  sim.events.push({ t: 'stress', x: sim.ship.x + SLOTS[slot].ox, y: sim.ship.y + SLOTS[slot].oy });
  wear(sim, slot, own);
}

/** At 0 durability a graft pops off (the blast never hurts you) and tumbles away as a Husk. */
export function breakGraft(sim: Sim, slot: number): void {
  const g = sim.ship.grafts[slot];
  if (!g) return;
  sim.ship.grafts[slot] = null;
  if (sim.ship.mendFocus === slot) sim.ship.mendFocus = -1;
  g.dur = 0;
  const x = sim.ship.x + SLOTS[slot].ox, y = sim.ship.y + SLOTS[slot].oy;
  const b = T.graft.breakBlast;
  sim.addBlast(x, y, b.radius, b.damage, 1, true);
  eject(sim, slot, g);
  sim.events.push({ t: 'graftBreak', x, y });
}

function eject(sim: Sim, slot: number, g: Graft): void {
  const s = SLOTS[slot];
  const len = Math.hypot(s.ox, s.oy) || 1;
  sim.husks.push({
    x: sim.ship.x + s.ox, y: sim.ship.y + s.oy,
    vx: (s.ox / len) * 1.6 + (sim.rng.float() - 0.5) * 0.6, vy: (s.oy / len) * 1.6 - 0.8,
    graft: g, slot, life: T.graft.huskFrames,
  });
}

// ------------------------------------------------------------------ hits

/**
 * Something harmful at (x, y) with radius r. If it overlaps a graft, that graft takes Stress.
 * If it only reaches the Core, that is a Core strike. Returns true if the hazard connected.
 */
export function hazardHit(sim: Sim, x: number, y: number, r: number, mul = 1): boolean {
  const s = sim.ship;
  if (s.iframes > 0) return false;
  let best = -1, bestD = 1e9;
  for (let i = 0; i < SLOTS.length; i++) {
    if (!s.grafts[i]) continue;
    const dx = Math.abs(x - (s.x + SLOTS[i].ox)), dy = Math.abs(y - (s.y + SLOTS[i].oy));
    if (dx < GRAFT_HALF + r && dy < GRAFT_HALF + r && dx + dy < bestD) (best = i), (bestD = dx + dy);
  }
  if (best >= 0) {
    stress(sim, best, sim.stressAmount() * mul);
    s.iframes = T.ship.iframes;
    return true;
  }
  if (Math.abs(x - s.x) < CORE_HALF + r && Math.abs(y - s.y) < CORE_HALF + r) {
    coreStrike(sim, mul);
    return true;
  }
  return false;
}

/** A hit on the Core itself: the nearest graft takes double Stress; a Bare ship Rattles. */
export function coreStrike(sim: Sim, mul = 1): void {
  const s = sim.ship;
  if (s.iframes > 0) return;
  let best = -1, bestD = 1e9;
  for (let i = 0; i < SLOTS.length; i++) {
    if (!s.grafts[i]) continue;
    const d = Math.hypot(SLOTS[i].ox, SLOTS[i].oy);
    if (d < bestD) (best = i), (bestD = d);
  }
  if (best < 0) {
    sim.rattle();
    return;
  }
  stress(sim, best, sim.stressAmount() * 2 * mul);
  s.iframes = T.ship.iframes;
}

// ------------------------------------------------------------------ mend

/** Scrap went into the hold: every 20 collected restores durability to the Mend-focus graft. */
export function addScrap(sim: Sim, val: number): void {
  sim.scrap = Math.min(T.cargo.maxScrap, sim.scrap + val);
  sim.mendBank += val;
  while (sim.mendBank >= T.graft.mendScrap) {
    const slot = mendTarget(sim);
    if (slot < 0) {
      // Nothing needs mending: hold one charge ready rather than wasting it.
      sim.mendBank = T.graft.mendScrap;
      break;
    }
    sim.mendBank -= T.graft.mendScrap;
    const g = sim.ship.grafts[slot]!;
    g.dur = Math.min(g.max, g.dur + T.graft.mendAmount);
    sim.events.push({ t: 'mend', x: sim.ship.x + SLOTS[slot].ox, y: sim.ship.y + SLOTS[slot].oy });
  }
}

/** The player's chosen graft if it needs repair, otherwise the lowest-percentage one. */
export function mendTarget(sim: Sim): number {
  const gs = sim.ship.grafts;
  const f = sim.ship.mendFocus;
  if (f >= 0 && gs[f] && gs[f]!.dur < gs[f]!.max) return f;
  let best = -1, bestP = 1;
  for (let i = 0; i < gs.length; i++) {
    const g = gs[i];
    if (g && g.dur / g.max < bestP) (best = i), (bestP = g.dur / g.max);
  }
  return best;
}

// ------------------------------------------------------------------ weapons + passive wear

export function stepGrafts(sim: Sim, firing: boolean): void {
  const s = sim.ship;
  for (let i = 0; i < SLOTS.length; i++) {
    const g = s.grafts[i];
    if (!g) continue;
    const w = g.def.wear;
    if (w.model === 'tick' && sim.frame % w.per! === 0) wear(sim, i, 1);
    const wp = g.def.weapon;
    if (!wp || !s.grafts[i]) continue;
    if (g.cd > 0) g.cd--;
    if (!firing || g.cd > 0 || s.dashT > 0) continue;
    g.cd = Math.round(wp.interval * RARITIES[g.rarity].intervalMul);
    const ox = s.x + SLOTS[i].ox, oy = s.y + SLOTS[i].oy - 4;
    for (let k = 0; k < wp.count; k++) {
      const a = (wp.count > 1 ? (k / (wp.count - 1) - 0.5) * 2 * wp.spread : 0) + (sim.rng.float() - 0.5) * wp.spread * (wp.count > 1 ? 0.3 : 2);
      const sp = wp.speed * (wp.count > 1 ? 0.85 + sim.rng.float() * 0.3 : 1);
      sim.addBullet(ox, oy, Math.sin(a) * sp, -Math.cos(a) * sp, wp.damage, wp.life, wp.kind === 'lob' ? 1 : 0, wp.blast?.radius ?? 0, wp.blast?.damage ?? 0);
    }
    sim.events.push({ t: 'shoot', heavy: wp.kind === 'lob' || wp.count > 1 });
    g.uses++;
    if (w.model === 'fire' && g.uses % w.per! === 0) wear(sim, i, 1);
  }
}

/** Pulse wear for grafts that trigger on Smash. */
export function onSmash(sim: Sim): void {
  sim.ship.grafts.forEach((g, i) => {
    if (g && g.def.wear.model === 'pulse' && g.def.mods?.ramPower) wear(sim, i, g.def.wear.amount ?? 1);
  });
}

// ------------------------------------------------------------------ husks

export function stepHusks(sim: Sim, dy: number): void {
  const s = sim.ship;
  const range = T.vacuum.range * shipMods(sim).vacRange;
  const cone = Math.cos((T.vacuum.coneHalfAngleDeg * Math.PI) / 180);
  for (let i = sim.husks.length - 1; i >= 0; i--) {
    const h = sim.husks[i];
    h.vx *= 0.96;
    h.vy *= 0.96;
    const ex = s.x - h.x, ey = s.y - h.y;
    const d = Math.hypot(ex, ey) || 1;
    if (s.vacuuming && d < range && ey / d >= cone) {
      h.vx += (ex / d) * 0.25;
      h.vy += (ey / d) * 0.25;
    }
    h.x += h.vx;
    h.y += h.vy + dy * 0.5;
    let gone = --h.life <= 0 || h.y > 500;
    if (!gone && d < 11) {
      if (s.vacuuming) {
        // Cash it in.
        const n = RARITIES[h.graft.rarity].huskScrap;
        addScrap(sim, n);
        sim.tonnage += n * sim.havoc;
        sim.events.push({ t: 'pickup', kind: Debris.Scrap });
        sim.events.push({ t: 'huskScrap', x: h.x, y: h.y });
        gone = true;
      } else if (!s.grafts[h.slot]) {
        // Jury-rig it back on.
        h.graft.dur = Math.round(h.graft.max * T.graft.reattachFraction);
        attach(sim, h.slot, h.graft);
        gone = true;
      }
    }
    if (gone) sim.husks.splice(i, 1);
  }
}

// ------------------------------------------------------------------ pickups

export function dropPickup(sim: Sim, x: number, y: number, g: Graft, life: number, group = 0): void {
  sim.pickups.push({ x, y, graft: g, life, group, snooze: 20 });
}

export function stepPickups(sim: Sim, dy: number): void {
  const s = sim.ship;
  for (let i = sim.pickups.length - 1; i >= 0; i--) {
    const p = sim.pickups[i];
    p.y += dy * 0.5;
    p.x = Math.max(12, Math.min(258, p.x));
    p.y = Math.min(p.y, 440);
    if (p.snooze > 0) p.snooze--;
    if (--p.life <= 0) {
      sim.pickups.splice(i, 1);
      continue;
    }
    if (p.snooze > 0 || sim.swap || Math.hypot(p.x - s.x, p.y - s.y) > 13) continue;
    const free = freeSlotFor(sim, p.graft.def.slot);
    if (free >= 0) {
      take(sim, p, free);
      return;
    }
    // Slot full: slow time and let the player choose what to replace (or decline).
    sim.swap = { pickup: p, slots: SLOTS.map((sl, k) => (sl.kind === p.graft.def.slot ? k : -1)).filter((k) => k >= 0), t: 0 };
    sim.events.push({ t: 'swapPrompt' });
    return;
  }
}

function take(sim: Sim, p: Pickup, slot: number): void {
  const old = sim.ship.grafts[slot];
  if (old) {
    sim.ship.grafts[slot] = null;
    eject(sim, slot, old);
  }
  attach(sim, slot, p.graft);
  sim.pickups = sim.pickups.filter((q) => q !== p && (p.group === 0 || q.group !== p.group));
}

/** While a swap prompt is up: `slot` picks the graft to replace, `decline` keeps what you have. */
export function resolveSwap(sim: Sim, slot: number, decline: boolean): void {
  const sw = sim.swap;
  if (!sw) return;
  sw.t++;
  if (slot >= 0 && sw.slots.includes(slot)) {
    take(sim, sw.pickup, slot);
    sim.swap = null;
  } else if (decline || sw.t > T.graft.swapTimeoutFrames) {
    sw.pickup.snooze = 150;
    sim.swap = null;
  }
}

// ------------------------------------------------------------------ rolls

/** Weighted pick without replacement. */
function pickDefs(sim: Sim, pool: GraftDef[], n: number): GraftDef[] {
  const left = pool.slice();
  const out: GraftDef[] = [];
  while (out.length < n && left.length) {
    // Slot types are weighted toward your empty slots.
    const weights = left.map((d) => 1 + 2 * SLOTS.filter((s, i) => s.kind === d.slot && !sim.ship.grafts[i]).length);
    let roll = sim.rng.float() * weights.reduce((a, b) => a + b, 0);
    let k = 0;
    while (k < left.length - 1 && (roll -= weights[k]) >= 0) k++;
    out.push(left.splice(k, 1)[0]);
  }
  return out;
}

/** Boss cache: three grafts. The first kill of a boss always includes its signature Abomination. */
export function rollCache(sim: Sim, boss: BossDef, firstKill: boolean): Graft[] {
  const common = GRAFT_DEFS.filter((d) => !d.signatureOf);
  const sig = GRAFT_DEFS.find((d) => d.signatureOf === boss.id);
  const withSig = !!sig && (firstKill || sim.rng.chance(0.25));
  const out = pickDefs(sim, common, withSig ? 2 : 3).map((d) => makeGraft(d.id, sim.rng.chance(0.4) ? TUNED : STANDARD));
  if (withSig) out.splice(sim.rng.int(out.length + 1), 0, makeGraft(sig!.id, ABOMINATION));
  return out;
}

/** Salvage crate in a structure: a Junk or Standard graft, so a stripped ship can rebuild. */
export function rollCrate(sim: Sim): Graft {
  const def = pickDefs(sim, GRAFT_DEFS.filter((d) => !d.signatureOf), 1)[0];
  return makeGraft(def.id, sim.rng.chance(0.5) ? JUNK : STANDARD);
}
