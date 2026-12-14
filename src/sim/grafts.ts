import data from '../data/grafts.json';
import type { BossDef } from './gen';
import type { Sim } from './sim';
import { Debris, T } from './sim';

export type SlotKind = 'nose' | 'wing' | 'flank' | 'aft';

export interface WeaponDef {
  kind: 'bullet' | 'lob' | 'rail' | 'arc' | 'brood' | 'pulse';
  interval: number;
  damage: number;
  speed: number;
  count: number;
  spread: number;
  life: number;
  blast?: { radius: number; damage: number };
  /** Lobbed shots that leave burning ground: a string of small blasts where they land. */
  burn?: { ticks: number; every: number; radius: number; damage: number };
  /** Carried Scrap spent per shot; no Scrap, no shot. */
  scrapCost?: number;
  heavy?: boolean;
  /** Muzzle offsets from the Core, instead of the graft's own slot (gun drones). */
  emitters?: number[][];
  range?: number;
  jumps?: number;
}

export interface GraftDef {
  id: string;
  name: string;
  slot: SlotKind;
  role: string;
  signatureOf?: string;
  wear: { model: 'fire' | 'pulse' | 'burn' | 'tick' | 'stress'; per?: number; amount?: number; stressMul?: number };
  weapon?: WeaponDef;
  mods?: { ramPower?: number; smashCooldownMul?: number; vacuumRangeMul?: number; passiveRadiusMul?: number; soak?: number; speedMul?: number };
  passive?: {
    saw?: { damage: number; every: number; half: number; deflectWear: number };
    shroud?: { recharge: number };
    exhaust?: { damage: number; every: number };
    tractor?: { range: number; crushEvery: number };
    orbit?: { count: number; radius: number; damage: number; every: number; speed: number; blockWear: number };
  };
}

export interface Rarity {
  id: string;
  name: string;
  color: string;
  durability: number;
  intervalMul: number;
  huskScrap: number;
  /** Min and max number of affixes. */
  affixes: number[];
  quirk?: boolean;
}

export interface AffixDef {
  id: string;
  name: string;
  text: string;
  dmgMul?: number;
  durMul?: number;
  intervalMul?: number;
  wearMul?: number;
  vacMul?: number;
  hungry?: number;
  breakBlast?: { radius: number; damage: number };
  huskScrapMul?: number;
  ramBonus?: number;
  speedMul?: number;
  weaponOnly?: boolean;
}

export const GRAFT_DEFS = data.grafts as GraftDef[];
export const RARITIES = data.rarities as Rarity[];
export const AFFIXES = data.affixes as AffixDef[];
/** A set bonus: carry two different grafts from `members` and it switches on; three doubles it. */
export interface SynergyDef {
  id: string;
  name: string;
  members: string[];
  text: string;
  /** Damage and fire-interval bonuses apply to the member grafts; the rest apply to the whole ship. */
  dmgMul?: number;
  intervalMul?: number;
  wearMul?: number;
  vacMul?: number;
  smashCdMul?: number;
}
export const SYNERGIES = data.synergies as SynergyDef[];
export interface Synergy {
  active: { def: SynergyDef; tier: number }[];
  /** Per slot. */
  dmg: number[];
  interval: number[];
  wear: number;
  vac: number;
  smashCd: number;
  key: string;
}
export const NO_SYNERGY: Synergy = { active: [], dmg: [1, 1, 1, 1, 1, 1], interval: [1, 1, 1, 1, 1, 1], wear: 1, vac: 1, smashCd: 1, key: '' };

/** Which set bonuses a loadout has (by graft id per slot, '' for empty). */
export function synergyOf(ids: string[]): Synergy {
  const out: Synergy = { active: [], dmg: ids.map(() => 1), interval: ids.map(() => 1), wear: 1, vac: 1, smashCd: 1, key: '' };
  for (const def of SYNERGIES) {
    const have = new Set(ids.filter((id) => def.members.includes(id))).size;
    if (have < 2) continue;
    const tier = have >= 3 ? 2 : 1;
    out.active.push({ def, tier });
    ids.forEach((id, k) => {
      if (!def.members.includes(id)) return;
      out.dmg[k] *= Math.pow(def.dmgMul ?? 1, tier);
      out.interval[k] *= Math.pow(def.intervalMul ?? 1, tier);
    });
    out.wear *= Math.pow(def.wearMul ?? 1, tier);
    out.vac *= Math.pow(def.vacMul ?? 1, tier);
    out.smashCd *= Math.pow(def.smashCdMul ?? 1, tier);
  }
  out.key = out.active.map((a) => a.def.id + a.tier).join();
  return out;
}

/** Recompute the ship's set bonuses; a new one announces itself. */
export function refreshSynergy(sim: Sim): void {
  const syn = synergyOf(sim.ship.grafts.map((g) => g?.def.id ?? ''));
  if (syn.key !== sim.syn.key) {
    for (const a of syn.active) {
      const was = sim.syn.active.find((o) => o.def === a.def);
      if (!was || was.tier < a.tier) sim.events.push({ t: 'synergy', name: a.def.name + (a.tier > 1 ? ' II' : ''), text: a.def.text + (a.tier > 1 ? ' - DOUBLED' : '') });
    }
  }
  sim.syn = syn;
}

export const QUIRKS = data.quirks as { id: string; name: string; text: string; weaponOnly?: boolean }[];
export const JUNK = 0, STANDARD = 1, TUNED = 2, ABOMINATION = 3, PROTOTYPE = 4;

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
  affixes: AffixDef[];
  /** Prototype's one weird mechanic ('' for none). */
  quirk: string;
  /** Item level: the Threat it dropped at. */
  level: number;
  max: number;
  dur: number;
  dmgMul: number;
  intervalMul: number;
  wearMul: number;
  /** Frames until the weapon can fire again. */
  cd: number;
  /** Activations since attach, for per-N-shots wear. */
  uses: number;
  /** Frames of activity banked toward the next point of Burn wear. */
  burnT: number;
  /** Ion Shroud: frames until the bubble is back (0 = up). */
  charge: number;
  /** Phoenix quirk already used. */
  spent: boolean;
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

export function makeGraft(id: string, rarity: number, affixIds: string[] = [], quirk = '', level = 0): Graft {
  const def = graftDef(id);
  const affixes = affixIds.map((a) => AFFIXES.find((x) => x.id === a)!);
  let dur = T.graft.baseDurability * RARITIES[rarity].durability;
  let dmgMul = Math.pow(T.graft.levelDamage, level), intervalMul = RARITIES[rarity].intervalMul, wearMul = 1;
  for (const a of affixes) {
    dur *= a.durMul ?? 1;
    dmgMul *= a.dmgMul ?? 1;
    intervalMul *= a.intervalMul ?? 1;
    wearMul *= a.wearMul ?? 1;
  }
  if (quirk === 'twin') wearMul *= T.graft.twinWear;
  const max = Math.round(dur);
  return { def, rarity, affixes, quirk, level, max, dur: max, dmgMul, intervalMul, wearMul, cd: 0, uses: 0, burnT: 0, charge: 0, spent: false };
}

/** A fresh drop: affixes (and a Prototype's quirk) are rolled, item level = current Threat. */
export function rollGraft(sim: Sim, def: GraftDef, rarity: number): Graft {
  const R = RARITIES[rarity];
  const n = sim.rng.range(R.affixes[0], R.affixes[1]);
  const pool = AFFIXES.filter((a) => !a.weaponOnly || def.weapon);
  const ids: string[] = [];
  while (ids.length < n && pool.length) ids.push(pool.splice(sim.rng.int(pool.length), 1)[0].id);
  // Opposites cancel into noise; keep the first of the pair.
  const clean = ids.filter((id, k) => !(id === 'reinforced' && ids.indexOf('overtuned') >= 0 && ids.indexOf('overtuned') < k) &&
    !(id === 'overtuned' && ids.indexOf('reinforced') >= 0 && ids.indexOf('reinforced') < k) &&
    !(id === 'greasy' && ids.indexOf('hotwired') >= 0 && ids.indexOf('hotwired') < k) &&
    !(id === 'hotwired' && ids.indexOf('greasy') >= 0 && ids.indexOf('greasy') < k));
  let quirk = '';
  if (R.quirk) {
    const qs = QUIRKS.filter((q) => !q.weaponOnly || (def.weapon && (def.weapon.kind === 'bullet' || def.weapon.kind === 'lob')));
    quirk = qs[sim.rng.int(qs.length)].id;
  }
  return makeGraft(def.id, rarity, clean, quirk, sim.threat);
}

export function graftCount(sim: Sim): number {
  let n = 0;
  for (const g of sim.ship.grafts) if (g) n++;
  return n;
}

/** Combined passive modifiers of everything bolted on. */
export function shipMods(sim: Sim) {
  let ramPower = T.smash.ramPower, ramBonus = 0, smashCdMul = 1, vacRange = 1, passive = 1, soak = 0, soakSlot = -1, speed = 1, tractor = 0;
  sim.ship.grafts.forEach((g, i) => {
    if (!g) return;
    for (const a of g.affixes) {
      vacRange *= a.vacMul ?? 1;
      ramBonus += a.ramBonus ?? 0;
      speed *= a.speedMul ?? 1;
    }
    if (g.def.passive?.tractor) tractor = Math.max(tractor, g.def.passive.tractor.range);
    const m = g.def.mods;
    if (!m) return;
    if (m.ramPower) ramPower = Math.max(ramPower, m.ramPower);
    if (m.smashCooldownMul) smashCdMul *= m.smashCooldownMul;
    if (m.vacuumRangeMul) vacRange *= m.vacuumRangeMul;
    if (m.passiveRadiusMul) passive *= m.passiveRadiusMul;
    if (m.speedMul) speed *= m.speedMul;
    if (m.soak && m.soak > soak) (soak = m.soak), (soakSlot = i);
  });
  if (sim.rampage > 0) vacRange *= T.rampage.vacuumMul;
  const core = sim.core;
  return { ramPower: ramPower + ramBonus + core.ramBonus, smashCdMul: smashCdMul * sim.syn.smashCd, vacRange: vacRange * core.vacuumMul * sim.syn.vac, passive, soak, soakSlot, speed: speed * core.speedMul, tractor };
}

// ------------------------------------------------------------------ attach / break

export function attach(sim: Sim, slot: number, g: Graft): void {
  sim.ship.grafts[slot] = g;
  g.cd = 10;
  // A signature graft, once worn, starts turning up in ordinary drops.
  if (g.def.signatureOf && !sim.seen.includes(g.def.id)) sim.seen.push(g.def.id);
  sim.events.push({ t: 'attach', x: sim.ship.x + SLOTS[slot].ox, y: sim.ship.y + SLOTS[slot].oy, rarity: g.rarity });
}

export function freeSlotFor(sim: Sim, kind: SlotKind): number {
  for (let i = 0; i < SLOTS.length; i++) if (SLOTS[i].kind === kind && !sim.ship.grafts[i]) return i;
  return -1;
}

/** Durability loss, from use or from hits. Nothing wears during Rampage. */
export function wear(sim: Sim, slot: number, amount: number): void {
  const g = sim.ship.grafts[slot];
  if (!g || amount <= 0 || sim.rampage > 0) return;
  const before = g.dur / g.max;
  g.dur -= amount * g.wearMul * sim.core.wearMul * sim.syn.wear;
  if (g.dur <= 0 && g.quirk === 'phoenix' && !g.spent) {
    // Prototype quirk: it refuses to die the first time.
    g.spent = true;
    g.dur = g.max * T.graft.phoenixFraction;
    sim.events.push({ t: 'mend', x: sim.ship.x + SLOTS[slot].ox, y: sim.ship.y + SLOTS[slot].oy });
  } else if (g.dur <= 0) breakGraft(sim, slot);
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
  const b = g.affixes.find((a) => a.breakBlast)?.breakBlast ?? T.graft.breakBlast;
  sim.addBlast(x, y, b.radius, b.damage, 1, true);
  eject(sim, slot, g);
  sim.events.push({ t: 'graftBreak', x, y });
}

/** Something tore a graft off whole (a Gantry claw). It keeps its durability and can be bolted back on. */
export function yankGraft(sim: Sim, slot: number): void {
  const g = sim.ship.grafts[slot];
  if (!g || sim.rampage > 0) return;
  sim.ship.grafts[slot] = null;
  if (sim.ship.mendFocus === slot) sim.ship.mendFocus = -1;
  eject(sim, slot, g);
  sim.ship.iframes = T.ship.iframes;
  sim.events.push({ t: 'yank', x: sim.ship.x + SLOTS[slot].ox, y: sim.ship.y + SLOTS[slot].oy });
}

/** Slot of the attached graft nearest a point, or -1 when Bare. */
export function nearestGraft(sim: Sim, x: number, y: number): number {
  let best = -1, bestD = 1e9;
  for (let i = 0; i < SLOTS.length; i++) {
    if (!sim.ship.grafts[i]) continue;
    const d = Math.hypot(sim.ship.x + SLOTS[i].ox - x, sim.ship.y + SLOTS[i].oy - y);
    if (d < bestD) (best = i), (bestD = d);
  }
  return best;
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
export function hazardHit(sim: Sim, x: number, y: number, r: number, mul = 1, bullet = false): boolean {
  const s = sim.ship;
  if (s.iframes > 0) return false;
  let best = -1, bestD = 1e9;
  for (let i = 0; i < SLOTS.length; i++) {
    if (!s.grafts[i]) continue;
    const dx = Math.abs(x - (s.x + SLOTS[i].ox)), dy = Math.abs(y - (s.y + SLOTS[i].oy));
    if (dx < GRAFT_HALF + r && dy < GRAFT_HALF + r && dx + dy < bestD) (best = i), (bestD = dx + dy);
  }
  const core = Math.abs(x - s.x) < CORE_HALF + r && Math.abs(y - s.y) < CORE_HALF + r;
  if (best < 0 && !core) return false;
  // Saw Wings bat small bullets aside.
  const saw = best >= 0 ? s.grafts[best]!.def.passive?.saw : undefined;
  if (bullet && saw) {
    wear(sim, best, saw.deflectWear);
    sim.events.push({ t: 'deflect', x, y });
    return true;
  }
  if (shroudBlock(sim)) return true;
  if (best >= 0) {
    stress(sim, best, sim.stressAmount() * mul);
    s.iframes = T.ship.iframes;
  } else coreStrike(sim, mul);
  return true;
}

/** Ion Shroud: if a bubble is up, it eats this hit and goes down to recharge. */
export function shroudBlock(sim: Sim): boolean {
  const s = sim.ship;
  for (let i = 0; i < SLOTS.length; i++) {
    const g = s.grafts[i];
    const sh = g?.def.passive?.shroud;
    if (!g || !sh || g.charge > 0) continue;
    g.charge = sh.recharge;
    s.iframes = 12;
    sim.events.push({ t: 'shroud', x: s.x, y: s.y });
    wear(sim, i, g.def.wear.amount ?? 5);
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
  if (shroudBlock(sim)) return;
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
  // Hungry grafts skim a little of everything that comes aboard.
  for (const g of sim.ship.grafts) {
    if (!g) continue;
    for (const a of g.affixes) if (a.hungry) g.dur = Math.min(g.max, g.dur + val * a.hungry);
  }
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

// ------------------------------------------------------------------ weapons + passives

/** Burn wear: one point per `per` frames of activity. */
function burn(sim: Sim, slot: number, g: Graft, frames: number): void {
  if (g.def.wear.model !== 'burn') return;
  g.burnT += frames;
  const per = g.def.wear.per!;
  while (g.burnT >= per && sim.ship.grafts[slot] === g) {
    g.burnT -= per;
    wear(sim, slot, 1);
  }
}

export function stepGrafts(sim: Sim, firing: boolean): void {
  const s = sim.ship;
  const rage = sim.rampage > 0 ? T.rampage.damageMul : 1;
  refreshSynergy(sim);
  for (let i = 0; i < SLOTS.length; i++) {
    const g = s.grafts[i];
    if (!g) continue;
    const dmgMul = rage * sim.syn.dmg[i];
    const w = g.def.wear;
    if (w.model === 'tick' && sim.frame % w.per! === 0) wear(sim, i, 1);
    const gx = s.x + SLOTS[i].ox, gy = s.y + SLOTS[i].oy;

    const ps = g.def.passive;
    if (ps?.saw && sim.frame % ps.saw.every === 0) {
      // Spinning blades: shred whatever the wing is touching.
      const hits = sim.sawAt(gx + Math.sign(SLOTS[i].ox) * 3, gy, ps.saw.half, sim.rng.roundP(ps.saw.damage * g.dmgMul * dmgMul));
      if (hits > 0) burn(sim, i, g, ps.saw.every);
    }
    if (ps?.orbit && sim.frame % ps.orbit.every === 0) {
      let hits = 0;
      for (const b of orbitBlades(sim)) if (b.slot === i) hits += sim.sawAt(b.x, b.y, 3, sim.rng.roundP(ps.orbit.damage * g.dmgMul * dmgMul));
      if (hits > 0) burn(sim, i, g, ps.orbit.every);
    }
    if (ps?.shroud && g.charge > 0 && --g.charge === 0) sim.events.push({ t: 'shroudUp' });
    if (ps?.exhaust && s.moving) {
      if (sim.frame % ps.exhaust.every === 0) sim.sawAt(s.x, s.y + 22, 6, ps.exhaust.damage);
      burn(sim, i, g, 1);
    }
    if (ps?.tractor) {
      // Drag enemies in front of the nose and grind them there.
      const px = s.x, py = s.y - 24;
      for (const e of sim.enemies) {
        if (e.hp <= 0 || e.def.behavior === 'bomb' || e.def.behavior === 'claw') continue;
        const dx = px - e.x, dy = py - e.y, d = Math.hypot(dx, dy);
        if (d > ps.tractor.range) continue;
        if (d > 2) (e.x += (dx / d) * 0.7), (e.y += (dy / d) * 0.7), (e.x0 += (dx / d) * 0.7);
        if (d < 18 && sim.frame % ps.tractor.crushEvery === 0) sim.hurtEnemy(e, 1);
      }
    }

    const wp = g.def.weapon;
    if (!wp || s.grafts[i] !== g) continue;
    if (g.cd > 0) g.cd--;
    if (!firing || s.dashT > 0) continue;
    if (wp.emitters) burn(sim, i, g, 1);
    if (g.cd > 0 || s.grafts[i] !== g) continue;
    const dmg = sim.rng.roundP(wp.damage * g.dmgMul * dmgMul);
    let fired = true;
    if (wp.kind === 'rail') {
      sim.railShot(gx, gy - 4, dmg);
    } else if (wp.kind === 'arc') {
      fired = sim.arcShot(gx, gy - 4, dmg, wp.range!, wp.jumps!);
    } else if (wp.kind === 'pulse') {
      // Meltdown Core: one enormous friendly blast just ahead of the ship.
      sim.addBlast(s.x, s.y - 34, wp.blast!.radius, sim.rng.roundP(wp.blast!.damage * g.dmgMul * dmgMul), 1, true);
      sim.events.push({ t: 'pulse', x: s.x, y: s.y - 34, radius: wp.blast!.radius });
    } else {
      if (wp.scrapCost) {
        if (sim.scrap < wp.scrapCost) continue;
        sim.scrap -= wp.scrapCost;
      }
      const muzzles = wp.emitters ? wp.emitters.map((m) => [s.x + m[0], s.y + m[1]]) : [[gx, gy - 4]];
      const count = wp.count * (g.quirk === 'twin' ? 2 : 1);
      const spread = wp.count === 1 && count > 1 ? 0.12 : wp.spread;
      for (const [mx, my] of muzzles) {
        for (let k = 0; k < count; k++) {
          const a = (count > 1 ? (k / (count - 1) - 0.5) * 2 * spread : 0) + (sim.rng.float() - 0.5) * wp.spread * (count > 1 ? 0.3 : 2);
          const sp = wp.speed * (wp.count > 1 ? 0.85 + sim.rng.float() * 0.3 : 1);
          const lob = wp.kind === 'lob';
          sim.addBullet(mx, my, Math.sin(a) * sp, -Math.cos(a) * sp, dmg, wp.life, lob ? (wp.burn ? 2 : 1) : wp.kind === 'brood' ? 4 : wp.heavy ? 3 : 0,
            wp.blast?.radius ?? 0, sim.rng.roundP((wp.blast?.damage ?? 0) * g.dmgMul * dmgMul));
        }
      }
      sim.events.push({ t: 'shoot', heavy: wp.kind === 'lob' || wp.count > 1 || !!wp.heavy });
    }
    if (!fired) {
      g.cd = 8;
      continue;
    }
    g.cd = Math.max(2, Math.round(wp.interval * g.intervalMul * sim.core.fireMul * sim.syn.interval[i]));
    g.uses++;
    if (w.model === 'fire' && g.uses % w.per! === 0) wear(sim, i, 1);
    else if (w.model === 'pulse') wear(sim, i, w.amount ?? 1);
  }
}

/** Where the Orbit Blades are right now. */
export function orbitBlades(sim: Sim): { x: number; y: number; slot: number }[] {
  const out: { x: number; y: number; slot: number }[] = [];
  const s = sim.ship;
  for (let i = 0; i < SLOTS.length; i++) {
    const o = s.grafts[i]?.def.passive?.orbit;
    if (!o) continue;
    for (let k = 0; k < o.count; k++) {
      const a = sim.frame * o.speed * (i === 1 ? -1 : 1) + (k / o.count) * Math.PI * 2 + i;
      out.push({ x: s.x + Math.cos(a) * o.radius, y: s.y + Math.sin(a) * o.radius, slot: i });
    }
  }
  return out;
}

/** An enemy shot that runs into an Orbit Blade is batted away. */
export function orbitBlock(sim: Sim, x: number, y: number): boolean {
  for (const b of orbitBlades(sim)) {
    if (Math.abs(b.x - x) < 5 && Math.abs(b.y - y) < 5) {
      wear(sim, b.slot, sim.ship.grafts[b.slot]!.def.passive!.orbit!.blockWear);
      sim.events.push({ t: 'deflect', x, y });
      return true;
    }
  }
  return false;
}

/** Pulse wear for grafts that trigger on Smash. */
export function onSmash(sim: Sim): void {
  // A Smash shakes off any Sapper that has latched on.
  for (const e of sim.enemies) if (e.def.behavior === 'sapper' && e.state >= 10) sim.hurtEnemy(e, 99);
  sim.ship.grafts.forEach((g, i) => {
    if (g && g.def.wear.model === 'pulse' && g.def.mods?.ramPower) wear(sim, i, g.def.wear.amount ?? 1);
  });
}

/** An enemy died: Leech prototypes feed on it. */
export function onKill(sim: Sim): void {
  for (const g of sim.ship.grafts) if (g && g.quirk === 'leech') g.dur = Math.min(g.max, g.dur + 2);
}

/** Burning ground left by a Slag Cannon shot. */
export function burnDef(kind: number): WeaponDef['burn'] {
  return kind === 2 ? GRAFT_DEFS.find((d) => d.weapon?.burn)?.weapon?.burn : undefined;
}

// ------------------------------------------------------------------ relics

/**
 * Spend Relics. While a boss cache is floating: 1 Relic rerolls it (once).
 * Otherwise: 3 Relics fully restore the Mend-focus graft.
 */
export function useRelic(sim: Sim): boolean {
  const b = sim.boss;
  if (b && b.cacheGroup && !b.rerolled && sim.pickups.some((p) => p.group === b.cacheGroup)) {
    if (sim.relics < T.relic.rerollCost || sim.swap) return false;
    sim.relics -= T.relic.rerollCost;
    b.rerolled = true;
    const old = sim.pickups.filter((p) => p.group === b.cacheGroup);
    sim.pickups = sim.pickups.filter((p) => p.group !== b.cacheGroup);
    rollCache(sim, b.def, b.firstKill).forEach((g, k) => dropPickup(sim, old[k]?.x ?? 135, old[k]?.y ?? 200, g, T.graft.cacheFrames, b.cacheGroup));
    sim.events.push({ t: 'relicUse', x: sim.ship.x, y: sim.ship.y, reroll: true });
    return true;
  }
  const slot = mendTarget(sim);
  if (slot < 0 || sim.relics < T.relic.restoreCost) return false;
  sim.relics -= T.relic.restoreCost;
  const g = sim.ship.grafts[slot]!;
  g.dur = g.max;
  sim.events.push({ t: 'relicUse', x: sim.ship.x + SLOTS[slot].ox, y: sim.ship.y + SLOTS[slot].oy, reroll: false });
  return true;
}

// ------------------------------------------------------------------ husks

export function stepHusks(sim: Sim, dy: number): void {
  const s = sim.ship;
  // Husks are not vacuumed: a broken graft tumbles away and has to be flown after.
  for (let i = sim.husks.length - 1; i >= 0; i--) {
    const h = sim.husks[i];
    h.vx *= 0.96;
    h.vy *= 0.96;
    const ex = s.x - h.x, ey = s.y - h.y;
    const d = Math.hypot(ex, ey) || 1;
    h.x += h.vx;
    h.y += h.vy + dy * 0.5;
    let gone = --h.life <= 0 || h.y > 500;
    if (!gone && d < 11) {
      if (s.grafts[h.slot]) {
        // Its slot has been filled since: cash it in.
        const n = Math.round(h.graft.affixes.reduce((v, a) => v * (a.huskScrapMul ?? 1), RARITIES[h.graft.rarity].huskScrap));
        addScrap(sim, n);
        sim.tonnage += n * sim.havoc;
        sim.events.push({ t: 'pickup', kind: Debris.Scrap });
        sim.events.push({ t: 'huskScrap', x: h.x, y: h.y });
        gone = true;
      } else {
        // Jury-rig it back on.
        h.graft.dur = Math.max(h.graft.dur, Math.round(h.graft.max * T.graft.reattachFraction));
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
    if (sim.stow) {
      // Campaign: it goes in the hold; fitting happens back at the hangar.
      sim.stowed.push(p.graft);
      sim.events.push({ t: 'stow', x: p.x, y: p.y, rarity: p.graft.rarity });
      sim.pickups = sim.pickups.filter((q) => q !== p && (p.group === 0 || q.group !== p.group));
      return;
    }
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

/** Everything that can turn up in an ordinary drop: the commons, plus signatures the player has already worn. */
export const dropPool = (sim: Sim): GraftDef[] => GRAFT_DEFS.filter((d) => !d.signatureOf || sim.seen.includes(d.id));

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
  // A Titan carries the signatures of both wrecks it was built from, at even odds of dropping one.
  const titan = boss.signatures;
  const sig = titan ? graftDef(titan[sim.rng.int(titan.length)]) : GRAFT_DEFS.find((d) => d.signatureOf === boss.id);
  const withSig = !!sig && (titan ? sim.rng.chance(0.5) : firstKill || sim.rng.chance(0.25));
  const common = dropPool(sim).filter((d) => d !== sig);
  const out = pickDefs(sim, common, withSig ? 2 : 3).map((d) => {
    const roll = sim.rng.float();
    return rollGraft(sim, d, roll < T.graft.prototypeChance ? PROTOTYPE : roll < 0.55 ? TUNED : STANDARD);
  });
  if (withSig) out.splice(sim.rng.int(out.length + 1), 0, rollGraft(sim, sig!, ABOMINATION));
  return out;
}

/** Salvage crate (in a Wreck, or tucked into a structure): a Junk or Standard graft, so a stripped ship can rebuild. */
export function rollCrate(sim: Sim): Graft {
  const def = pickDefs(sim, dropPool(sim), 1)[0];
  return rollGraft(sim, def, sim.rng.chance(0.5) ? JUNK : STANDARD);
}

/** Demolition Site reward: Standard or Tuned. */
export function rollSite(sim: Sim): Graft {
  const def = pickDefs(sim, dropPool(sim), 1)[0];
  return rollGraft(sim, def, sim.rng.chance(0.5) ? TUNED : STANDARD);
}
