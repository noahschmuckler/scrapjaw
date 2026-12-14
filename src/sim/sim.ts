import coreData from '../data/cores.json';
import tuning from '../data/tuning.json';
import { Collapse } from './collapse';
import { Director } from './director';
import { spawnPods } from './tactics';
import { damageEnemy, Enemy, hurtEnemiesIn, shutterOpen, spawnEnemy, stepBoss, stepEnemies, stepEnemyBullets, stepOccupants } from './enemies';
import type { BossDef } from './gen';
import {
  addScrap, burnDef, coreStrike, dropPickup, Graft, graftCount, Husk, makeGraft, nearestGraft, onSmash, Pickup, resolveSwap, rollCrate,
  shipMods, STANDARD, stepGrafts, stepHusks, stepPickups, stress, useRelic,
} from './grafts';
import { NO_SYNERGY, Synergy } from './grafts';
import { BOSSCORE, CACHE, MATERIALS, PLATING, SHUTTER } from './materials';
import { Rng } from './rng';
import { liftSlab, Slab, splitSlab } from './slab';
import { CELL, cellX, colOf, COLS, ROWS, VIEW_H, VIEW_W, World, WORLD_X0 } from './world';

export const T = tuning;

export interface CoreDef {
  id: string;
  name: string;
  text: string;
  unlock: string;
  need?: Record<string, number>;
  vacuumMul: number;
  ramBonus: number;
  smashCdMul: number;
  fireMul: number;
  speedMul: number;
  wearMul: number;
  bodyHalf: number;
}
export const CORES = coreData.cores as unknown as CoreDef[];
export interface PaintDef {
  id: string;
  name: string;
  unlock: string;
  need: Record<string, number>;
  map: Record<string, string>;
}
export const PAINTS = coreData.paints as unknown as PaintDef[];
export interface SimOpts {
  core?: string;
  /** Signature grafts this player has bolted on before: they have joined the general drop pool. */
  seen?: string[];
  /** Campaign: grafts picked up in the field go into the hold instead of onto the ship. */
  stow?: boolean;
  /** Campaign: the ship flies exactly this loadout (one entry per hardpoint) instead of the starter graft. */
  loadout?: (Graft | null)[];
}

export interface Input {
  /** Move vector, each axis in [-1, 1]. */
  mx: number;
  my: number;
  fire: boolean;
  /** Edge-triggered: true only on the frame the Smash is let go. */
  smash: boolean;
  /** Aimed Smash direction; leave unset (or zero) to Smash where the ship is steering. */
  smashX?: number;
  smashY?: number;
  /** How long Smash was held, 0-1: a full charge hits twice as hard, reaches further and swings wider. */
  charge?: number;
  /** Edge-triggered graft slot press (0-5), or -1: sets Mend focus, or answers a swap prompt. */
  slot: number;
  /** Edge-triggered: decline a swap prompt. */
  decline: boolean;
  /** Edge-triggered: unleash Rampage (only when the meter is full). */
  rampage: boolean;
  /** Edge-triggered: spend Relics (reroll a boss cache, or fully restore the Mend-focus graft). */
  relic: boolean;
}

export const NO_INPUT: Input = { mx: 0, my: 0, fire: false, smash: false, slot: -1, decline: false, rampage: false, relic: false };

export const enum Dmg {
  Bullet,
  Blast,
  Ram,
  Crush,
}

export const enum Debris {
  Scrap,
  Cell,
  Spark,
  Relic,
}

/** Things that happened this step, for the presentation layer (fx, audio). Never read by the sim. */
export type SimEvent =
  | { t: 'break'; x: number; y: number; mat: number; dmg: Dmg }
  | { t: 'crack'; x: number; y: number; mat: number }
  | { t: 'clang'; x: number; y: number }
  | { t: 'blast'; x: number; y: number; radius: number }
  | { t: 'slabSpawn'; x: number; y: number; mass: number }
  | { t: 'slabImpact'; x: number; y: number; mass: number; speed: number }
  | { t: 'shoot'; heavy: boolean }
  | { t: 'smash'; x: number; y: number; charge: number }
  | { t: 'ram'; x: number; y: number; blocked: boolean; broke: number }
  | { t: 'pickup'; kind: Debris }
  | { t: 'rattle'; x: number; y: number }
  | { t: 'attach'; x: number; y: number; rarity: number }
  | { t: 'graftBreak'; x: number; y: number }
  | { t: 'stress'; x: number; y: number }
  | { t: 'mend'; x: number; y: number }
  | { t: 'huskScrap'; x: number; y: number }
  | { t: 'warn' }
  | { t: 'siteWave'; stage: number }
  | { t: 'heat'; level: number }
  | { t: 'bountyDie'; x: number; y: number }
  | { t: 'swapPrompt' }
  | { t: 'enemyHit'; x: number; y: number }
  | { t: 'enemyDie'; x: number; y: number }
  | { t: 'enemyShoot'; x: number; y: number }
  | { t: 'telegraph'; x: number; y: number }
  | { t: 'charge'; x: number; y: number }
  | { t: 'launch'; x: number; y: number }
  | { t: 'bossPhase'; phase: number }
  | { t: 'stow'; x: number; y: number; rarity: number }
  | { t: 'coreHit'; x: number; y: number; frac: number }
  | { t: 'coreBreak'; x: number; y: number; stage: number }
  | { t: 'wing'; x: number; side: number }
  | { t: 'dock'; x: number; y: number }
  | { t: 'door'; x: number; y: number }
  | { t: 'bossDie'; x: number; y: number }
  | { t: 'cache' }
  | { t: 'crate'; x: number; y: number }
  | { t: 'banner'; text: string; sub: string }
  | { t: 'rail'; x: number; y: number }
  | { t: 'arc'; pts: number[] }
  | { t: 'deflect'; x: number; y: number }
  | { t: 'shroud'; x: number; y: number }
  | { t: 'shroudUp' }
  | { t: 'yank'; x: number; y: number }
  | { t: 'relicUse'; x: number; y: number; reroll: boolean }
  | { t: 'burn'; x: number; y: number; radius: number }
  | { t: 'rampage'; on: boolean }
  | { t: 'shock'; x: number; y: number }
  | { t: 'site'; won: boolean }
  | { t: 'wave' }
  | { t: 'synergy'; name: string; text: string }
  | { t: 'tactic'; name: string; hint: string }
  | { t: 'breakaway'; x: number; y: number }
  | { t: 'regrow'; x: number; y: number }
  | { t: 'mirror'; x: number; y: number }
  | { t: 'latch'; x: number; y: number }
  | { t: 'pulse'; x: number; y: number; radius: number }
  | { t: 'mutator'; id: string };

export interface BossState {
  def: BossDef;
  /** Grid row of the boss's bottom row. */
  bottomRow: number;
  h: number;
  /** All of its rows have streamed in. */
  entered: boolean;
  /** Arena lock: the camera has stopped. */
  locked: boolean;
  gens: number;
  coreHp: number;
  coreCells: number;
  coreMax: number;
  phase: number;
  /** Frames since the core died (0 = alive). */
  dying: number;
  cacheGroup: number;
  firstKill: boolean;
  rerolled: boolean;
  /** Slag wave (Smelter-Eye): frames until it drops (0 = none pending) and where the safe gap is. */
  waveT: number;
  waveGap: number;
  done: boolean;
  cx: number;
  cy: number;
  /** Reinforcement wings it still has to lower in. */
  reserve: number;
  /** Frames the core has been exposed (no shield). */
  exposeT: number;
  /** Which side the last wing came down (-1 left, 1 right). */
  side: number;
  /** Grid row of the top of the core (-1 until it is found). */
  coreRow: number;
  /** A docked wing closing a bulkhead door under the core. */
  door: { side: number; t: number } | null;
  /** Core hit points left, in quarters (3 = above 75%). Each quarter lost is a core break. */
  quarter: number;
  /** A core break calls the next wing at once. */
  rush: boolean;
  /** Frames the core keeps flinching after a hit. */
  hurt: number;
  /** Core plating: damage to the core is divided by this (how Threat scales a core past what one cell can hold). */
  tough: number;
  /** The shield has been broken once: it never comes back, and the tactic deck runs. */
  open: boolean;
  /** This fight's attacks, drawn at random when the arena locks. */
  deck: string[];
  /** Which card of the deck is running, and for how long (negative = the lull before it starts). */
  act: number;
  actT: number;
  /** Order of wing kinds for this fight (battery, door, pods). */
  wingPlan: string[];
  wingKind: string;
  wingsSent: number;
  /** The core will tear loose for the last quarter; and the loose core once it has. */
  finale: boolean;
  loose: Enemy | null;
  /** Gravity well is pulling (for the renderer). */
  pull: number;
  spin: number;
  gapTo: number;
  laneY: number;
  /** Slag vents it still has. */
  vents: number;
}

/** `loop` = full laps of the six biomes: each lap the bosses bring one more wing. */
export const newBoss = (def: BossDef, bottomRow: number, live: boolean, loop: number, threat = 0): BossState => ({
  def, bottomRow, h: def.rows.length, entered: live, locked: live,
  gens: 0, coreHp: 0, coreCells: 0, coreMax: 0, phase: 0, dying: 0, cacheGroup: 0,
  firstKill: false, rerolled: false, waveT: 0, waveGap: 135, done: false, cx: 135, cy: 60,
  reserve: Math.min(T.boss.reserveMax, T.boss.reserve + loop + (threat >> 1)), exposeT: 0, side: 1, coreRow: -1, door: null, quarter: 3, rush: false, hurt: 0, tough: 1,
  open: false, deck: [], act: 0, actT: 0, wingPlan: [], wingKind: '', wingsSent: 0, finale: false, loose: null, pull: 0, spin: 0, gapTo: 135, laneY: 300, vents: 0,
});

/** A Demolition Site: the camera locks on a huge structure until it is wrecked or time runs out. */
export interface SiteState {
  bottomRow: number;
  entered: boolean;
  locked: boolean;
  /** Cell count when the camera locked. */
  initial: number;
  turrets0: number;
  timer: number;
  /** Fraction of the structure still standing. */
  integrity: number;
  done: boolean;
  /** Fighter wave stage (0 = quiet): the longer the Site stands, the more it draws. */
  stage: number;
}

const MAX_BULLETS = 384;
const MAX_ENEMY_BULLETS = 256;
const MAX_DEBRIS = T.budgets.maxDebris;
const HIT_NONE = 0, HIT_DAMAGED = 1, HIT_DESTROYED = 2, HIT_IMMUNE = 3;

interface Blast {
  x: number;
  y: number;
  radius: number;
  damage: number;
  timer: number;
  /** A graft popping off: never shoves or hurts the ship. */
  friendly: boolean;
  /** An enemy bomb: Stresses the ship if it is in range. */
  hostile: boolean;
  /** A lick of burning ground: quiet, no shove. */
  burn: boolean;
}

export class Sim {
  readonly world = new World();
  readonly collapse = new Collapse();
  readonly director = new Director();
  slabs: Slab[] = [];
  readonly events: SimEvent[] = [];
  readonly rng: Rng;
  frame = 0;

  readonly ship = {
    x: VIEW_W / 2, y: 400,
    /** Knockback velocity. */
    kx: 0, ky: 0,
    fireCd: 0, smashCd: 0, smashMax: T.smash.cooldown,
    dashT: 0, dashX: 0, dashY: -1,
    /** Charge of the Smash in progress, 0-1. */
    dashCharge: 0,
    iframes: 0,
    /** Nose, Wing L, Wing R, Flank L, Flank R, Aft. */
    grafts: [null, null, null, null, null, null] as (Graft | null)[],
    /** Slot the player asked repairs to go to, or -1 for "whatever is worst". */
    mendFocus: -1,
    pinned: 0,
    moving: false,
  };

  // Player bullets (struct of arrays, swap-remove).
  readonly bx = new Float32Array(MAX_BULLETS);
  readonly by = new Float32Array(MAX_BULLETS);
  readonly bvx = new Float32Array(MAX_BULLETS);
  readonly bvy = new Float32Array(MAX_BULLETS);
  readonly bdmg = new Uint8Array(MAX_BULLETS);
  readonly blife = new Int16Array(MAX_BULLETS);
  /** 0 = bullet, 1 = lobbed bomb, 2 = lobbed slag (leaves burning ground), 3 = heavy slug, 4 = homing brood drone. */
  readonly bkind = new Uint8Array(MAX_BULLETS);
  readonly bblastR = new Uint8Array(MAX_BULLETS);
  readonly bblastD = new Uint8Array(MAX_BULLETS);
  bulletCount = 0;

  // Enemy bullets.
  readonly ebx = new Float32Array(MAX_ENEMY_BULLETS);
  readonly eby = new Float32Array(MAX_ENEMY_BULLETS);
  readonly evx = new Float32Array(MAX_ENEMY_BULLETS);
  readonly evy = new Float32Array(MAX_ENEMY_BULLETS);
  enemyBulletCount = 0;

  // Debris.
  readonly dx = new Float32Array(MAX_DEBRIS);
  readonly dy = new Float32Array(MAX_DEBRIS);
  readonly dvx = new Float32Array(MAX_DEBRIS);
  readonly dvy = new Float32Array(MAX_DEBRIS);
  readonly dkind = new Uint8Array(MAX_DEBRIS);
  readonly dval = new Uint8Array(MAX_DEBRIS);
  readonly dlife = new Int16Array(MAX_DEBRIS);
  debrisCount = 0;

  private blasts: Blast[] = [];
  /** Brittle cells waiting to take a crack from a neighbour that just shattered (screen px + delay). */
  private cracks: { x: number; y: number; t: number }[] = [];
  enemies: Enemy[] = [];
  husks: Husk[] = [];
  pickups: Pickup[] = [];
  /** A graft was picked up for a full slot: time is slowed until the player chooses. */
  swap: { pickup: Pickup; slots: number[]; t: number } | null = null;
  boss: BossState | null = null;
  site: SiteState | null = null;
  bossKills = 0;
  sitesWon = 0;
  /** Index into BIOMES for the current sector. */
  biome = 0;
  /** Frames of Rampage left (0 = not rampaging). */
  rampage = 0;
  relics = 0;
  /** Set bonuses from the grafts fitted right now. */
  syn: Synergy = NO_SYNERGY;
  bossesBeaten: string[] = [];
  groupSeq = 0;

  sector = 1;
  threat = 0;
  /** Pixels climbed. */
  altitude = 0;
  scrap = 0;
  /** Scrap collected toward the next Mend. */
  mendBank = 0;
  meter = 0;
  tonnage = 0;
  /** Campaign: picked-up grafts are stowed, not fitted. */
  stow = false;
  stowed: Graft[] = [];
  /** Everything collected this run, whatever was then spent. */
  scrapTotal = 0;
  cellTotal = 0;
  rampages = 0;
  peakHavoc = 1;
  havocChain = 0;
  havocTimer = 0;
  /** Chain points banked this frame, and the frame Havoc last went up. */
  private havocFrame = 0;
  private havocUpAt = -9999;
  rattles = 0;
  readonly core: CoreDef;
  readonly bodyHalf: number;
  /** Signature graft ids in the general drop pool (grows when a new one is attached). */
  seen: string[];
  /** Active run mutators: one more joins each time the six biomes loop. */
  mutators: string[] = [];
  private mirrorAt = 0;
  /** Destroyed cells waiting to grow back (grid col/row, kept in step with the scroll). */
  regrow: { c: number; r: number; m: number; t: number }[] = [];

  constructor(readonly seed: number, opts: SimOpts = {}) {
    this.rng = new Rng(seed);
    this.core = CORES.find((c) => c.id === opts.core) ?? CORES[0];
    this.bodyHalf = this.core.bodyHalf;
    this.seen = (opts.seen ?? []).slice();
    this.stow = !!opts.stow;
    // OPEN: the run starts with one Standard Vulcan Pod so the wear/Mend loop is live from the first second.
    if (opts.loadout) opts.loadout.forEach((g, i) => (this.ship.grafts[i] = g));
    else this.ship.grafts[2] = makeGraft('vulcan', STANDARD);

  }

  /** How many times the six biomes have been cleared. */
  get loop(): number {
    return Math.floor((this.sector - 1) / 6);
  }

  has(mutator: string): boolean {
    return this.mutators.includes(mutator);
  }

  /** Heat, 0-5 stars: how much attention the Havoc chain is drawing. Pursuit squads scale with it. */
  get heat(): number {
    const hv = this.havoc;
    let n = 0;
    for (const at of T.havoc.heatAt) if (hv >= at) n++;
    return n;
  }

  get havoc(): number {
    let lv = 1, need = 0;
    for (const step of T.havoc.steps) {
      need += step;
      if (this.havocChain < need || lv >= T.havoc.maxMult) break;
      lv++;
    }
    return lv;
  }

  /** Chain points needed to stand at a Havoc level. */
  static havocAt(level: number): number {
    let need = 0;
    for (let k = 0; k < level - 1 && k < T.havoc.steps.length; k++) need += T.havoc.steps[k];
    return need;
  }

  bumpHavoc(): void {
    this.havocTimer = T.havoc.decayFrames;
    // Havoc builds steadily: each level costs more than the last, one big collapse cannot bank more
    // than a couple of points a frame, and a level has to be held a moment before the next can be reached.
    if (this.havocFrame >= T.havoc.perFrame) return;
    this.havocFrame++;
    const lv = this.havoc;
    const cap = this.frame - this.havocUpAt < T.havoc.levelHold ? Sim.havocAt(lv + 1) - 1 : Infinity;
    if (this.havocChain < cap) this.havocChain++;
    if (this.havoc > lv) this.havocUpAt = this.frame;
    if (this.havoc > this.peakHavoc) this.peakHavoc = this.havoc;
  }

  /** Stress dealt by one hit at the current Threat. */
  stressAmount(): number {
    return T.graft.stressBase + T.graft.stressPerThreat * this.threat;
  }

  spawn(id: string, x: number, y: number, a = 0): Enemy {
    return spawnEnemy(this, id, x, y, a);
  }

  step(input: Input): void {
    this.events.length = 0;
    if (this.swap) {
      // Swap prompt: the world runs at 20% while the player picks.
      resolveSwap(this, input.slot, input.decline);
      if (this.swap && this.swap.t % T.graft.slowMoDivisor !== 0) return;
    } else if (input.slot >= 0) {
      this.ship.mendFocus = this.ship.mendFocus === input.slot || !this.ship.grafts[input.slot] ? -1 : input.slot;
    }
    this.frame++;
    if (input.relic) useRelic(this);
    if (input.rampage && this.rampage === 0 && this.meter >= T.cargo.meterMax) {
      this.meter = 0;
      this.rampage = T.rampage.frames;
      this.rampages++;
      this.events.push({ t: 'rampage', on: true });
    }

    const dy = this.director.step(this);
    this.director.stepHeat(this);
    this.scrollBy(dy);
    this.stepShip(input);
    stepGrafts(this, input.fire);
    this.stepBullets();
    stepOccupants(this);
    stepBoss(this);
    stepEnemies(this);
    stepEnemyBullets(this);
    this.stepBlasts();
    this.stepCracks();
    this.stepRegrow();
    const fallen = this.collapse.step(this.world, T.budgets.collapseNodesPerStep);
    if (fallen) this.dropComponents(fallen);
    this.stepSlabs();
    this.stepDebris(dy);
    stepHusks(this, dy);
    stepPickups(this, dy);

    if (this.rampage > 0 && --this.rampage === 0) this.shockwave();
    this.havocFrame = 0;
    // Left alone, Havoc cools one level at a time rather than collapsing to nothing.
    if (this.havocTimer > 0 && --this.havocTimer === 0) {
      const lv = this.havoc;
      this.havocChain = Sim.havocAt(lv - 1);
      if (lv > 2) this.havocTimer = T.havoc.stepDownFrames;
    }
  }

  /** Rampage ends with a shockwave that cracks every cell on screen by 1 hp. */
  private shockwave(): void {
    const w = this.world;
    for (let r = Math.max(0, w.rowOf(0)); r <= Math.min(ROWS - 1, w.rowOf(VIEW_H)); r++) {
      for (let c = 0; c < COLS; c++) this.hitCell(r * COLS + c, T.rampage.shockDamage, Dmg.Ram, 0, 0);
    }
    for (const e of this.enemies) damageEnemy(this, e, T.rampage.enemyShock);
    this.enemyBulletCount = 0;
    this.events.push({ t: 'shock', x: this.ship.x, y: this.ship.y });
    this.events.push({ t: 'rampage', on: false });
  }

  // ---------------------------------------------------------------- scrolling

  /** The grid just shifted down a row: keep grid-space things in step. */
  onShift(): void {
    for (const s of this.slabs) s.y += CELL;
    for (const g of this.regrow) g.r++;
    this.collapse.restart();
  }

  /** Things that float free in the world drift down the screen as the camera climbs. */
  private scrollBy(dy: number): void {
    if (dy === 0) return;
    this.altitude += dy;
    for (const b of this.blasts) b.y += dy;
    for (const c of this.cracks) c.y += dy;
  }

  // ---------------------------------------------------------------- ship

  private stepShip(input: Input): void {
    const s = this.ship;
    const mx = Math.round(Math.max(-1, Math.min(1, input.mx)) * 127) / 127;
    const my = Math.round(Math.max(-1, Math.min(1, input.my)) * 127) / 127;
    if (s.iframes > 0) s.iframes--;
    if (s.fireCd > 0) s.fireCd--;
    if (s.smashCd > 0) s.smashCd--;
    const mods = shipMods(this);

    this.unstick();

    if (input.smash && s.smashCd === 0) {
      // An aimed Smash goes where it was aimed; otherwise where the stick points (straight up when idle).
      const ax = Math.round((input.smashX ?? 0) * 127) / 127, ay = Math.round((input.smashY ?? 0) * 127) / 127;
      const al = Math.hypot(ax, ay), len = Math.hypot(mx, my);
      if (al > 0.3) (s.dashX = ax / al), (s.dashY = ay / al);
      else if (len > 0.3) (s.dashX = mx / len), (s.dashY = my / len);
      else (s.dashX = 0), (s.dashY = -1);
      const charge = Math.round(Math.max(0, Math.min(1, input.charge ?? 0)) * 32) / 32;
      s.dashCharge = charge;
      s.dashT = T.smash.dashFrames + Math.round(charge * T.smash.chargeDashFrames);
      // Rampage: no Smash cooldown beyond the dash itself.
      s.smashCd = s.smashMax = this.rampage > 0 ? T.smash.dashFrames + 2 : Math.round(T.smash.cooldown * mods.smashCdMul * this.core.smashCdMul);
      onSmash(this);
      this.events.push({ t: 'smash', x: s.x, y: s.y, charge });
    }

    let vx: number, vy: number;
    if (s.dashT > 0) {
      s.dashT--;
      vx = s.dashX * T.smash.dashSpeed;
      vy = s.dashY * T.smash.dashSpeed;
      const power = Math.round(mods.ramPower * (1 + s.dashCharge * T.smash.chargePowerMul));
      const half = T.smash.ramHalf + Math.round(s.dashCharge * T.smash.chargeHalf);
      const res = this.ramRect(s.x + vx, s.y + vy, half, power, s.dashX * 3, s.dashY * 3);
      hurtEnemiesIn(this, s.x + vx, s.y + vy, half + 2, power);
      // Only something squarely in the Core's path stops the dash; clipping armor with the edge of the swing does not.
      const stopped = res.blocked && this.shipBlocked(s.x + vx, s.y + vy);
      if (res.broke > 0 || stopped) {
        this.events.push({ t: 'ram', x: s.x + vx, y: s.y + vy, blocked: stopped && res.broke === 0, broke: res.broke });
      }
      if (stopped) {
        s.dashT = 0;
        s.kx = -s.dashX * 2.5;
        s.ky = -s.dashY * 2.5;
        vx = vy = 0;
      }
    } else {
      const speed = T.ship.speed * mods.speed;
      vx = mx * speed + s.kx;
      vy = my * speed + s.ky;
    }
    s.kx *= 0.85;
    s.ky *= 0.85;
    if (Math.abs(s.kx) < 0.05) s.kx = 0;
    if (Math.abs(s.ky) < 0.05) s.ky = 0;
    if (this.rampage > 0) this.rampageContact();
    s.moving = Math.hypot(mx, my) > 0.2 || s.dashT > 0;
    this.moveShip(vx, vy);

    // The Core's own weak, wear-free gun.
    if (input.fire && s.fireCd === 0 && s.dashT === 0) {
      s.fireCd = Math.round(T.ship.fireInterval * this.core.fireMul);
      const dmg = this.rampage > 0 ? this.rng.roundP(T.ship.bulletDamage * T.rampage.damageMul) : T.ship.bulletDamage;
      for (const ox of [-3, 3]) this.addBullet(s.x + ox, s.y - 8, 0, -T.ship.bulletSpeed, dmg, 90, 0, 0, 0);
      this.events.push({ t: 'shoot', heavy: false });
    }
  }

  /** Rampage: the swollen Core is untouchable and plows through anything with 3 hp or less. */
  private rampageContact(): void {
    const s = this.ship;
    const w = this.world;
    s.iframes = Math.max(s.iframes, 2);
    const half = this.bodyHalf * T.rampage.scale + 3;
    const c0 = Math.max(0, colOf(s.x - half)), c1 = Math.min(COLS - 1, colOf(s.x + half));
    const r0 = Math.max(0, w.rowOf(s.y - half)), r1 = Math.min(ROWS - 1, w.rowOf(s.y + half));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * COLS + c;
        if (w.mat[i] && w.hp[i] <= T.rampage.contactHp) this.hitCell(i, 99, Dmg.Ram, 0, -1);
      }
    }
    hurtEnemiesIn(this, s.x, s.y, half, 2);
  }

  /**
   * Cells are solid and the world scrolls down, so structures shove the ship toward the bottom
   * of the screen. Pinned rule: wedged against the bottom edge is a Core strike every 0.5s,
   * and the Core tears through whatever was crushing it.
   */
  private unstick(): void {
    const s = this.ship;
    const floor = VIEW_H - this.bodyHalf - 3;
    let guard = 12;
    while (this.shipBlocked(s.x, s.y) && s.y < floor && guard-- > 0) s.y = Math.min(floor, s.y + 1);
    if (!this.shipBlocked(s.x, s.y)) {
      s.pinned = 0;
      return;
    }
    if (s.pinned++ % T.graft.pinnedFrames === 0) {
      s.iframes = 0;
      coreStrike(this);
      this.ramRect(s.x, s.y, this.bodyHalf + 2, 99, 0, 0);
    }
  }

  shipBlocked(x: number, y: number): boolean {
    const h = this.bodyHalf;
    const w = this.world;
    const c0 = colOf(x - h), c1 = colOf(x + h - 0.01);
    const r0 = w.rowOf(y - h), r1 = w.rowOf(y + h - 0.01);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (w.solidAt(c, r)) return true;
    return false;
  }

  private moveShip(vx: number, vy: number): void {
    const s = this.ship;
    const h = this.bodyHalf + 1;
    // Axis-separated, at most 1px per sub-step, so cells are properly solid.
    for (let rem = Math.abs(vx), sg = Math.sign(vx); rem > 0; rem -= 1) {
      const nx = Math.max(h, Math.min(VIEW_W - h, s.x + sg * Math.min(1, rem)));
      if (this.shipBlocked(nx, s.y)) {
        if (!this.slipCorner(nx, s.y, 0, 1)) break;
      } else s.x = nx;
    }
    for (let rem = Math.abs(vy), sg = Math.sign(vy); rem > 0; rem -= 1) {
      const ny = Math.max(48, Math.min(VIEW_H - h - 2, s.y + sg * Math.min(1, rem)));
      if (this.shipBlocked(s.x, ny)) {
        if (!this.slipCorner(s.x, ny, 1, 0)) break;
      } else s.y = ny;
    }
  }

  /** Clipping a cell corner by a few pixels slides the ship around it instead of stopping dead. */
  private slipCorner(x: number, y: number, ax: number, ay: number): boolean {
    const s = this.ship;
    for (let d = 1; d <= 3; d++) {
      for (const sg of [-1, 1]) {
        if (!this.shipBlocked(x + ax * sg * d, y + ay * sg * d) && !this.shipBlocked(s.x + ax * sg, s.y + ay * sg)) {
          s.x += ax * sg;
          s.y += ay * sg;
          return true;
        }
      }
    }
    return false;
  }

  /** Ram damage to every cell (grid or Slab) overlapping a square. */
  private ramRect(x: number, y: number, half: number, power: number, vx: number, vy: number) {
    let broke = 0;
    let blocked = false;
    const w = this.world;
    const c0 = colOf(x - half), c1 = colOf(x + half);
    const r0 = w.rowOf(y - half), r1 = w.rowOf(y + half);
    for (let r = Math.max(0, r0); r <= Math.min(ROWS - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(COLS - 1, c1); c++) {
        const res = this.hitCell(r * COLS + c, power, Dmg.Ram, vx, vy);
        if (res === HIT_DESTROYED) broke++;
        else if (res === HIT_DAMAGED) blocked = true;
      }
    }
    const gy = w.toGrid(y);
    for (const sl of this.slabs) {
      const lc0 = Math.max(0, c0 - sl.col), lc1 = Math.min(sl.w - 1, c1 - sl.col);
      if (lc0 > lc1) continue;
      const lr0 = Math.max(0, Math.floor((gy - half - sl.y) / CELL));
      const lr1 = Math.min(sl.h - 1, Math.floor((gy + half - sl.y) / CELL));
      for (let lr = lr0; lr <= lr1; lr++) {
        for (let lc = lc0; lc <= lc1; lc++) {
          const res = this.hitSlabCell(sl, lr * sl.w + lc, power, Dmg.Ram, vx, vy);
          if (res === HIT_DESTROYED) broke++;
          else if (res === HIT_DAMAGED) blocked = true;
        }
      }
    }
    return { broke, blocked };
  }

  /** Bare-Core strike (section 12): lose the multiplier, spill half the cargo, get thrown clear. */
  rattle(): void {
    const s = this.ship;
    if (s.iframes > 0) return;
    s.iframes = T.ship.rattleIframes;
    s.ky = 3.5;
    s.dashT = 0;
    this.rattles++;
    this.havocChain = 0;
    const dropScrap = this.scrap >> 1;
    const dropMeter = this.meter >> 1;
    this.scrap -= dropScrap;
    this.meter -= dropMeter;
    for (let k = 0; k < dropScrap; k += 2) this.spill(Debris.Scrap, Math.min(2, dropScrap - k));
    for (let k = 0; k < dropMeter; k += 4) this.spill(Debris.Cell, Math.min(4, dropMeter - k));
    this.events.push({ t: 'rattle', x: s.x, y: s.y });
  }

  private spill(kind: Debris, val: number): void {
    const a = this.rng.float() * Math.PI * 2;
    const sp = 1.5 + this.rng.float() * 2;
    this.addDebris(kind, this.ship.x, this.ship.y, Math.cos(a) * sp, Math.sin(a) * sp, val, 40);
  }

  // ---------------------------------------------------------------- damage

  private hitCell(i: number, dmg: number, type: Dmg, vx: number, vy: number): number {
    const w = this.world;
    const m = w.mat[i];
    if (m === 0) return HIT_NONE;
    const x = cellX(i % COLS) + 4;
    const y = w.cellY((i / COLS) | 0) + 4;
    const shielded = (m === BOSSCORE && !!this.boss && this.boss.gens > 0 && !this.boss.open) || (m === SHUTTER && !shutterOpen(this));
    const mirrored = !!MATERIALS[m].mirror && type === Dmg.Bullet;
    if (mirrored && this.frame >= this.mirrorAt && y > 0) {
      this.mirrorAt = this.frame + 12;
      // A mirror throws the shot back at whoever fired it.
      const dx = this.ship.x - x, dy = this.ship.y - y, d = Math.hypot(dx, dy) || 1;
      this.addEnemyBullet(x, y + 5, (dx / d) * T.enemy.bulletSpeed, (dy / d) * T.enemy.bulletSpeed);
      this.events.push({ t: 'mirror', x, y });
    }
    if ((MATERIALS[m].ramOnly && type !== Dmg.Ram) || shielded || mirrored) {
      if (type === Dmg.Bullet) this.events.push({ t: 'clang', x, y });
      return HIT_IMMUNE;
    }
    if (m === BOSSCORE && this.boss && this.boss.tough > 1) dmg = this.rng.roundP(dmg / this.boss.tough);
    if (dmg <= 0) return HIT_IMMUNE;
    if (dmg >= w.hp[i]) {
      w.remove(i);
      this.collapse.request();
      if ((MATERIALS[m].regrow || (m === PLATING && this.has('regrowth'))) && this.regrow.length < 500) {
        this.regrow.push({ c: i % COLS, r: (i / COLS) | 0, m, t: T.enemy.regrowFrames });
      }
      this.destroyed(m, x, y, vx, vy, type);
      return HIT_DESTROYED;
    }
    w.hp[i] -= dmg;
    w.touch(i);
    this.events.push({ t: 'crack', x, y, mat: m });
    if (m === BOSSCORE && this.boss) {
      // The core flinches: the whole boss reads the hit.
      if (this.boss.hurt < 5) this.events.push({ t: 'coreHit', x: this.boss.cx, y: this.boss.cy, frac: this.boss.coreMax ? this.boss.coreHp / this.boss.coreMax : 1 });
      this.boss.hurt = 10;
    }
    return HIT_DAMAGED;
  }

  private hitSlabCell(s: Slab, li: number, dmg: number, type: Dmg, vx: number, vy: number): number {
    const m = s.mat[li];
    if (m === 0) return HIT_NONE;
    const x = cellX(s.col + (li % s.w)) + 4;
    const y = this.world.toScreen(s.y + ((li / s.w) | 0) * CELL) + 4;
    if (MATERIALS[m].ramOnly && type !== Dmg.Ram && type !== Dmg.Crush) {
      if (type === Dmg.Bullet) this.events.push({ t: 'clang', x, y });
      return HIT_IMMUNE;
    }
    if (dmg <= 0) return HIT_IMMUNE;
    if (dmg >= s.hp[li]) {
      s.mat[li] = 0;
      s.hp[li] = 0;
      s.mass--;
      s.broken = true;
      this.destroyed(m, x, y, vx, vy + s.vy * 0.5, type);
      return HIT_DESTROYED;
    }
    s.hp[li] -= dmg;
    this.events.push({ t: 'crack', x, y, mat: m });
    return HIT_DAMAGED;
  }

  /** Damage whatever cell is at a screen pixel. */
  private hitAt(px: number, py: number, dmg: number, type: Dmg, vx: number, vy: number): number {
    const c = colOf(px), r = this.world.rowOf(py);
    if (this.world.solidAt(c, r)) return this.hitCell(r * COLS + c, dmg, type, vx, vy);
    const gy = this.world.toGrid(py);
    for (const s of this.slabs) {
      const lc = c - s.col;
      if (lc < 0 || lc >= s.w || gy < s.y) continue;
      const lr = Math.floor((gy - s.y) / CELL);
      if (lr >= s.h) continue;
      const res = this.hitSlabCell(s, lr * s.w + lc, dmg, type, vx, vy);
      if (res !== HIT_NONE) return res;
    }
    return HIT_NONE;
  }

  /** A cell died: pay out, scatter debris, light fuses. */
  private destroyed(m: number, x: number, y: number, vx: number, vy: number, type: Dmg): void {
    const M = MATERIALS[m];
    this.tonnage += M.tonnage * this.havoc;
    this.bumpHavoc();
    for (let k = Number.isInteger(M.scrap) ? M.scrap : this.rng.roundP(M.scrap); k > 0; k--) this.scatter(Debris.Scrap, x, y, vx, vy, 1);
    // A fractional payout is a chance of one more.
    for (let k = this.rng.roundP(M.cells); k > 0; k--) this.scatter(Debris.Cell, x, y, vx, vy, 4);
    for (let k = 0; k < M.sparks; k++) this.scatter(Debris.Spark, x, y, vx, vy, 1);
    if (M.blast) {
      // Chained detonations wait out a short fuse so the chain visibly ripples.
      const timer = type === Dmg.Blast ? M.blast.fuse + this.rng.int(3) : 1;
      this.addBlast(x, y, M.blast.radius, M.blast.damage, timer);
    }
    if (M.brittle) {
      // Brittle: the shock runs into the neighbours a beat later, so sheets shatter in a ripple.
      for (const [ox, oy] of [[-CELL, 0], [CELL, 0], [0, -CELL], [0, CELL]]) this.cracks.push({ x: x + ox, y: y + oy, t: 3 });
    }
    if (M.tonnage >= 3 && !M.behavior && this.rng.chance(T.relic.cellChance)) this.scatter(Debris.Relic, x, y, vx, vy, 1);
    if (m === CACHE) {
      // A salvage crate: whatever was inside floats free.
      dropPickup(this, x, y, rollCrate(this), T.graft.pickupFrames);
      this.events.push({ t: 'crate', x, y });
    }
    this.events.push({ t: 'break', x, y, mat: m, dmg: type });
  }

  scatter(kind: Debris, x: number, y: number, vx: number, vy: number, val: number): void {
    const a = this.rng.float() * Math.PI * 2;
    const sp = 0.2 + this.rng.float() * 1.1;
    this.addDebris(
      kind,
      x + this.rng.range(-3, 3), y + this.rng.range(-3, 3),
      vx * 0.35 + Math.cos(a) * sp, vy * 0.35 + Math.sin(a) * sp,
      val,
    );
  }

  private addDebris(kind: Debris, x: number, y: number, vx: number, vy: number, val: number, grace = 0): void {
    if (this.debrisCount >= MAX_DEBRIS) {
      // Over budget: fold the value into an existing piece of the same kind (it draws as a bigger chunk).
      for (let tries = 0; tries < 8; tries++) {
        const j = this.rng.int(this.debrisCount);
        if (this.dkind[j] === kind && this.dval[j] + val <= 255) {
          this.dval[j] += val;
          return;
        }
      }
      return;
    }
    const i = this.debrisCount++;
    this.dx[i] = x;
    this.dy[i] = y;
    this.dvx[i] = vx;
    this.dvy[i] = vy;
    this.dkind[i] = kind;
    this.dval[i] = val;
    // A life over 1000 marks cargo spilled by a Rattle: it counts down `grace` frames before it can be picked up.
    this.dlife[i] = grace ? 1000 + grace : T.vacuum.debrisLife + this.rng.int(60);
  }

  // ---------------------------------------------------------------- bullets

  addBullet(x: number, y: number, vx: number, vy: number, dmg: number, life: number, kind: number, blastR: number, blastD: number): void {
    if (this.bulletCount >= MAX_BULLETS) return;
    const i = this.bulletCount++;
    this.bx[i] = x;
    this.by[i] = y;
    this.bvx[i] = vx;
    this.bvy[i] = vy;
    this.bdmg[i] = dmg;
    this.blife[i] = life;
    this.bkind[i] = kind;
    this.bblastR[i] = blastR;
    this.bblastD[i] = blastD;
  }

  addEnemyBullet(x: number, y: number, vx: number, vy: number): void {
    if (this.enemyBulletCount >= MAX_ENEMY_BULLETS) return;
    const i = this.enemyBulletCount++;
    this.ebx[i] = x;
    this.eby[i] = y;
    this.evx[i] = vx;
    this.evy[i] = vy;
  }

  private stepBullets(): void {
    for (let i = this.bulletCount - 1; i >= 0; i--) {
      const lob = this.bkind[i] === 1 || this.bkind[i] === 2;
      if (this.bkind[i] === 4) this.steerBrood(i);
      const vx = this.bvx[i], vy = this.bvy[i];
      const x0 = this.bx[i], y0 = this.by[i];
      const dmg = this.bdmg[i];
      // Two samples per step so a bullet cannot skip through a fast-falling Slab.
      let hit = this.hitAt(x0 + vx / 2, y0 + vy / 2, dmg, Dmg.Bullet, vx * 0.2, vy * 0.2);
      if (hit === HIT_NONE) hit = this.hitAt(x0 + vx, y0 + vy, dmg, Dmg.Bullet, vx * 0.2, vy * 0.2);
      const x = (this.bx[i] = x0 + vx), y = (this.by[i] = y0 + vy);
      if (hit === HIT_NONE) {
        for (const e of this.enemies) {
          if (e.hp > 0 && Math.abs(e.x - x) < e.def.radius + 2 && Math.abs(e.y - y) < e.def.radius + 3) {
            damageEnemy(this, e, dmg);
            hit = HIT_DAMAGED;
            break;
          }
        }
      }
      // A lobbed bomb slows as it climbs and bursts at the top of its arc.
      let spent = --this.blife[i] <= 0;
      if (lob) {
        this.bvy[i] = vy + 0.1;
        if (this.bvy[i] > -0.4) spent = true;
      }
      if (hit !== HIT_NONE || spent || y < -8 || x < -8 || x > VIEW_W + 8) {
        if (lob && y > -8) {
          this.addBlast(x, y, this.bblastR[i], this.bblastD[i], 1, true);
          const bz = burnDef(this.bkind[i]);
          if (bz) for (let k = 1; k <= bz.ticks; k++) this.addBlast(x, y, bz.radius, bz.damage, 1 + k * bz.every, true, false, true);
        }
        const last = --this.bulletCount;
        this.bx[i] = this.bx[last];
        this.by[i] = this.by[last];
        this.bvx[i] = this.bvx[last];
        this.bvy[i] = this.bvy[last];
        this.bdmg[i] = this.bdmg[last];
        this.blife[i] = this.blife[last];
        this.bkind[i] = this.bkind[last];
        this.bblastR[i] = this.bblastR[last];
        this.bblastD[i] = this.bblastD[last];
      }
    }
  }

  /** Brood drones curve toward the nearest enemy (or just keep flying). */
  private steerBrood(i: number): void {
    let best: Enemy | null = null, bestD = 150;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - this.bx[i], e.y - this.by[i]);
      if (e.hp > 0 && e.y > 0 && d < bestD) (best = e), (bestD = d);
    }
    if (!best) return;
    const sp = Math.hypot(this.bvx[i], this.bvy[i]) || 1;
    const tx = ((best.x - this.bx[i]) / (bestD || 1)) * sp, ty = ((best.y - this.by[i]) / (bestD || 1)) * sp;
    const nx = this.bvx[i] + (tx - this.bvx[i]) * 0.12, ny = this.bvy[i] + (ty - this.bvy[i]) * 0.12;
    const n = Math.hypot(nx, ny) || 1;
    this.bvx[i] = (nx / n) * sp;
    this.bvy[i] = (ny / n) * sp;
  }

  // ---------------------------------------------------------------- blasts

  addBlast(x: number, y: number, radius: number, damage: number, timer: number, friendly = false, hostile = false, burn = false): void {
    this.blasts.push({ x, y, radius, damage, timer, friendly, hostile, burn });
  }

  /** Hive flesh (and, under the Regrowth mutator, plating) closes over its wounds while a neighbour still lives. */
  private stepRegrow(): void {
    if (this.regrow.length === 0 || this.frame % 4 !== 0) return;
    const w = this.world;
    const s = this.ship;
    this.regrow = this.regrow.filter((g) => {
      if (g.r >= ROWS - 1) return false;
      if ((g.t -= 4) > 0) return true;
      const i = g.r * COLS + g.c;
      if (w.mat[i]) return false;
      const near = (c: number, r: number) => w.solidAt(c, r) && w.mat[r * COLS + c] === g.m;
      if (!near(g.c - 1, g.r) && !near(g.c + 1, g.r) && !near(g.c, g.r - 1) && !near(g.c, g.r + 1)) return false;
      const x = cellX(g.c) + 4, y = w.cellY(g.r) + 4;
      if (Math.abs(x - s.x) < this.bodyHalf + 6 && Math.abs(y - s.y) < this.bodyHalf + 6) {
        g.t = 40; // not on top of the ship
        return true;
      }
      w.stamp(i, g.m, MATERIALS[g.m].hp);
      if (y > 0) this.events.push({ t: 'regrow', x, y });
      return false;
    });
  }

  private stepCracks(): void {
    if (this.cracks.length === 0) return;
    const w = this.world;
    const due = this.cracks.filter((c) => --c.t <= 0);
    this.cracks = this.cracks.filter((c) => c.t > 0);
    for (const c of due) {
      const col = colOf(c.x), row = w.rowOf(c.y);
      if (w.solidAt(col, row) && MATERIALS[w.mat[row * COLS + col]].brittle) this.hitCell(row * COLS + col, 1, Dmg.Crush, 0, 0.3);
    }
  }

  // ---------------------------------------------------------------- hooks for grafts

  /** Damage whatever is at a screen pixel; true if something was there. */
  damageAt(px: number, py: number, dmg: number, type: Dmg): boolean {
    return this.hitAt(px, py, dmg, type, 0, 0) !== HIT_NONE;
  }

  hurtEnemy(e: Enemy, dmg: number): void {
    damageEnemy(this, e, dmg);
  }

  /** Contact shredding (Saw Wings, exhaust): cells and enemies inside a square. Returns how many things it bit. */
  sawAt(x: number, y: number, half: number, dmg: number): number {
    let hits = 0;
    for (let py = y - half; py <= y + half; py += CELL - 1) {
      for (let px = x - half; px <= x + half; px += CELL - 1) {
        const res = this.hitAt(px, py, dmg, Dmg.Crush, 0, 0);
        if (res === HIT_DAMAGED || res === HIT_DESTROYED) hits++;
      }
    }
    for (const e of this.enemies) {
      if (e.hp > 0 && Math.abs(e.x - x) < half + e.def.radius && Math.abs(e.y - y) < half + e.def.radius) {
        damageEnemy(this, e, dmg);
        hits++;
      }
    }
    return hits;
  }

  /** Rail Lance: a piercing beam straight up. It cuts every cell in its column, armor included. */
  railShot(x: number, y: number, dmg: number): void {
    for (let py = y; py > -CELL; py -= CELL) this.hitAt(x, py, dmg, Dmg.Ram, 0, -1);
    for (const e of this.enemies) if (e.hp > 0 && e.y < y && Math.abs(e.x - x) < e.def.radius + 3) damageEnemy(this, e, dmg);
    this.events.push({ t: 'rail', x, y });
  }

  /** Chain Arc: lightning to the nearest enemy, jumping on to more enemies and into fuel. False if nothing is in reach. */
  arcShot(x: number, y: number, dmg: number, range: number, jumps: number): boolean {
    const pts = [x, y];
    const seen = new Set<Enemy>();
    let cx = x, cy = y, reach = range;
    for (let j = 0; j <= jumps; j++) {
      let best: Enemy | null = null, bestD = reach;
      for (const e of this.enemies) {
        const d = Math.hypot(e.x - cx, e.y - cy);
        if (e.hp > 0 && !seen.has(e) && e.y > 0 && d < bestD) (best = e), (bestD = d);
      }
      if (!best) break;
      seen.add(best);
      (cx = best.x), (cy = best.y);
      pts.push(cx, cy);
      damageEnemy(this, best, dmg);
      reach = 60;
    }
    // Then it grounds itself in the nearest fuel.
    const w = this.world;
    let fi = -1, fd = seen.size ? 60 : range;
    for (let r = Math.max(0, w.rowOf(cy - fd)); r <= Math.min(ROWS - 1, w.rowOf(cy + fd)); r++) {
      for (let c = 0; c < COLS; c++) {
        const m = w.mat[r * COLS + c];
        if (!m || !MATERIALS[m].blast || MATERIALS[m].behavior) continue;
        const d = Math.hypot(cellX(c) + 4 - cx, w.cellY(r) + 4 - cy);
        if (d < fd && w.cellY(r) > 0) (fi = r * COLS + c), (fd = d);
      }
    }
    if (fi >= 0) {
      pts.push(cellX(fi % COLS) + 4, w.cellY((fi / COLS) | 0) + 4);
      this.hitCell(fi, dmg, Dmg.Bullet, 0, 0);
    }
    if (pts.length === 2) return false;
    this.events.push({ t: 'arc', pts });
    return true;
  }

  private stepBlasts(): void {
    if (this.blasts.length === 0) return;
    // Blasts queued while resolving (chains) are appended and wait for their own fuse.
    const n = this.blasts.length;
    for (let k = 0; k < n; k++) {
      const b = this.blasts[k];
      if (--b.timer > 0) continue;
      this.detonate(b);
    }
    this.blasts = this.blasts.filter((b) => b.timer > 0);
  }

  private detonate(b: Blast): void {
    const w = this.world;
    const R = b.radius;
    const reach = R * CELL;
    const c0 = Math.max(0, colOf(b.x - reach)), c1 = Math.min(COLS - 1, colOf(b.x + reach));
    const r0 = Math.max(0, w.rowOf(b.y - reach)), r1 = Math.min(ROWS - 1, w.rowOf(b.y + reach));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const ex = cellX(c) + 4 - b.x, ey = w.cellY(r) + 4 - b.y;
        const d = Math.hypot(ex, ey) / CELL;
        if (d > R) continue;
        const dmg = Math.round(b.damage * (1 - d / (R + 1)));
        const inv = d > 0 ? 2 / (d * CELL) : 0;
        this.hitCell(r * COLS + c, dmg, Dmg.Blast, ex * inv, ey * inv);
      }
    }
    for (const s of this.slabs) {
      const sy = w.toScreen(s.y);
      for (let li = 0; li < s.mat.length; li++) {
        if (s.mat[li] === 0) continue;
        const ex = cellX(s.col + (li % s.w)) + 4 - b.x;
        const ey = sy + ((li / s.w) | 0) * CELL + 4 - b.y;
        const d = Math.hypot(ex, ey) / CELL;
        if (d > R) continue;
        const inv = d > 0 ? 2 / (d * CELL) : 0;
        this.hitSlabCell(s, li, Math.round(b.damage * (1 - d / (R + 1))), Dmg.Blast, ex * inv, ey * inv);
      }
    }
    if (!b.hostile) hurtEnemiesIn(this, b.x, b.y, reach, b.damage);
    // Shove loose debris outward.
    const push = reach * 1.6;
    for (let i = 0; i < this.debrisCount; i++) {
      const ex = this.dx[i] - b.x, ey = this.dy[i] - b.y;
      const d = Math.hypot(ex, ey);
      if (d > push || d < 0.01) continue;
      const f = (1 - d / push) * 3;
      this.dvx[i] += (ex / d) * f;
      this.dvy[i] += (ey / d) * f;
    }
    if (b.burn) {
      this.events.push({ t: 'burn', x: b.x, y: b.y, radius: R });
      return;
    }
    const sx = this.ship.x - b.x, sy = this.ship.y - b.y;
    const sd = Math.hypot(sx, sy);
    if (!b.friendly && sd < reach + 8 && sd > 0.01) {
      // OPEN: your own demolition blasts shove the ship but do not hurt it. Enemy bombs do both.
      const f = (1 - sd / (reach + 8)) * 4;
      this.ship.kx += (sx / sd) * f;
      this.ship.ky += (sy / sd) * f;
      if (b.hostile && this.ship.iframes === 0) {
        // The graft facing the bomb takes it; a Bare Core Rattles.
        const best = nearestGraft(this, b.x, b.y);
        if (best < 0) this.rattle();
        else {
          stress(this, best, this.stressAmount());
          this.ship.iframes = T.ship.iframes;
        }
      }
    }
    this.events.push({ t: 'blast', x: b.x, y: b.y, radius: R });
  }

  // ---------------------------------------------------------------- slabs (Slab.y is in grid space)

  private dropComponents(comps: Int32Array[]): void {
    for (const cells of comps) {
      if (cells.length === 1) {
        this.hitCell(cells[0], 99, Dmg.Ram, 0, 0.5); // crumbs just crumble
        continue;
      }
      const s = liftSlab(this.world, cells, T.slab.hangFrames);
      this.slabs.push(s);
      this.events.push({ t: 'slabSpawn', x: cellX(s.col) + s.w * 4, y: this.world.toScreen(s.y) + s.h * 4, mass: s.mass });
    }
  }

  private slabBlocked(s: Slab, y: number): boolean {
    for (let li = 0; li < s.mat.length; li++) {
      if (s.mat[li] === 0) continue;
      const bottom = y + ((li / s.w) | 0) * CELL + CELL - 1;
      if (this.world.solidAt(s.col + (li % s.w), Math.floor(bottom / CELL))) return true;
    }
    return false;
  }

  private stepSlabs(): void {
    if (this.slabs.length === 0) return;
    for (const s of this.slabs) {
      if (s.kin !== undefined) {
        // A boss wing on its boom: lowered at a steady crawl, shoving aside whatever is in the way.
        s.vy = T.boss.wingSpeed;
        s.y = Math.min(s.kin, s.y + s.vy);
        this.plough(s);
      } else if (s.hang > 0) {
        s.hang--;
      } else {
        s.vy = Math.min(s.vy + T.slab.gravity * (this.has('heavygravity') ? T.slab.heavyGravityMul : 1), T.slab.maxSpeed);
        const ny = s.y + s.vy;
        if (this.slabBlocked(s, ny)) {
          s.y = Math.floor(ny / CELL) * CELL;
          this.impact(s);
        } else s.y = ny;
      }
      this.crushShip(s);
    }

    const next: Slab[] = [];
    for (const s of this.slabs) {
      if (s.mass <= 0 || s.y > ROWS * CELL) continue;
      for (const p of s.broken ? splitSlab(s) : [s]) {
        if (p.kin !== undefined) {
          if (p.y >= p.kin) this.dock(p);
          else next.push(p);
        } else if (p.resting && this.slabBlocked(p, p.y + 1)) this.settle(p);
        else {
          p.resting = false;
          next.push(p);
        }
      }
    }
    this.slabs = next;
  }

  /** A descending wing clears the wreckage out of the slot it is headed for. */
  private plough(s: Slab): void {
    const w = this.world;
    for (let li = 0; li < s.mat.length; li++) {
      if (s.mat[li] === 0) continue;
      const c = s.col + (li % s.w);
      const r = Math.floor((s.y + ((li / s.w) | 0) * CELL + CELL - 1) / CELL);
      if (r < 0 || r >= ROWS || !w.solidAt(c, r)) continue;
      const i = r * COLS + c;
      if (w.mat[i] === BOSSCORE) continue;
      this.events.push({ t: 'break', x: cellX(c) + 4, y: w.cellY(r) + 4, mat: w.mat[i], dmg: Dmg.Crush });
      w.remove(i);
      this.collapse.request();
    }
  }

  /** A wing reached its slot: it becomes part of the boss, and starts closing the door under the core. */
  private dock(s: Slab): void {
    const w = this.world;
    const row0 = Math.round(s.y / CELL);
    for (let li = 0; li < s.mat.length; li++) {
      if (s.mat[li] === 0) continue;
      const r = row0 + ((li / s.w) | 0);
      if (r < 0 || r >= ROWS) continue;
      const i = r * COLS + s.col + (li % s.w);
      if (w.mat[i] === BOSSCORE) continue;
      if (w.mat[i]) w.remove(i);
      w.stamp(i, s.mat[li], s.hp[li]);
    }
    this.collapse.restart();
    const b = this.boss;
    const side = s.col < COLS / 2 ? -1 : 1;
    this.events.push({ t: 'dock', x: cellX(s.col) + s.w * 4, y: this.world.toScreen(s.y + (s.h - 3) * CELL) });
    if (b && !b.dying) {
      if (b.wingKind === 'door') b.door = { side, t: 0 };
      else if (b.wingKind === 'pods') spawnPods(this, 3, 40);
      b.exposeT = 0;
    }
  }

  /** A falling Slab struck the grid: crush what it hit, send a shock up through the Slab. */
  private impact(s: Slab): void {
    const v = s.vy;
    const row0 = s.y / CELL;
    let maxLr = -1;
    const contacts: number[] = [];
    for (let li = 0; li < s.mat.length; li++) {
      if (s.mat[li] === 0) continue;
      const c = s.col + (li % s.w);
      const lr = (li / s.w) | 0;
      if (this.world.solidAt(c, row0 + lr)) {
        this.hitSlabCell(s, li, 99, Dmg.Crush, 0, 0); // overlapped something that settled first
      } else if (this.world.solidAt(c, row0 + lr + 1)) {
        contacts.push((row0 + lr + 1) * COLS + c);
        if (lr > maxLr) maxLr = lr;
      }
    }
    if (contacts.length === 0) return;
    // Gentle landings only crack things; it takes a real drop to pancake a floor.
    // Force also scales with mass, so a whole tower pancakes while a loose chunk just lands.
    const power = Math.max(0, v - T.slab.impactDeadSpeed) * (1 + Math.min(T.slab.maxMassPower, s.mass / T.slab.massPerPower)) * T.slab.impactScale;
    const mass = s.mass;
    for (const i of contacts) this.hitCell(i, this.rng.roundP(power), Dmg.Crush, 0, v * 0.5);
    for (let li = 0; li < s.mat.length; li++) {
      if (s.mat[li] === 0) continue;
      const d = Math.max(0, maxLr - ((li / s.w) | 0));
      const dmg = this.rng.roundP(power * Math.pow(T.slab.shockFalloff, d));
      if (dmg > 0) this.hitSlabCell(s, li, dmg, Dmg.Crush, 0, -v * 0.3);
    }
    s.vy = v * T.slab.restitution;
    s.resting = s.vy < T.slab.settleSpeed;
    this.events.push({ t: 'slabImpact', x: cellX(s.col) + s.w * 4, y: this.world.toScreen(s.y + (maxLr + 1) * CELL), mass, speed: v });
  }

  /** Stamp a resting Slab back into the grid as rubble. */
  private settle(s: Slab): void {
    const row0 = Math.round(s.y / CELL);
    for (let li = 0; li < s.mat.length; li++) {
      if (s.mat[li] === 0) continue;
      const c = s.col + (li % s.w);
      const r = row0 + ((li / s.w) | 0);
      if (r < 0 || r >= ROWS || this.world.solidAt(c, r)) {
        this.hitSlabCell(s, li, 99, Dmg.Crush, 0, 0);
        continue;
      }
      this.world.stamp(r * COLS + c, s.mat[li], s.hp[li]);
    }
    this.collapse.restart();
  }

  /** Slab cells that touch the Core shatter around it; a falling Slab also lands a heavy Core strike. */
  private crushShip(s: Slab): void {
    const sh = this.ship;
    const h = this.bodyHalf;
    const gy = this.world.toGrid(sh.y);
    const lc0 = Math.max(0, colOf(sh.x - h) - s.col), lc1 = Math.min(s.w - 1, colOf(sh.x + h) - s.col);
    if (lc0 > lc1) return;
    const lr0 = Math.max(0, Math.floor((gy - h - s.y) / CELL));
    const lr1 = Math.min(s.h - 1, Math.floor((gy + h - s.y) / CELL));
    let touched = false;
    const mass = s.mass;
    for (let lr = lr0; lr <= lr1; lr++) {
      for (let lc = lc0; lc <= lc1; lc++) {
        if (this.hitSlabCell(s, lr * s.w + lc, 99, Dmg.Crush, 0, 0) === HIT_DESTROYED) touched = true;
      }
    }
    if (touched && s.hang === 0 && s.vy > 0.5 && sh.dashT === 0 && mass >= T.slab.rattleMass) {
      if (graftCount(this) === 0) this.rattle();
      else coreStrike(this, T.graft.crushStressMul / 2);
      sh.ky = Math.max(sh.ky, 2.5);
    }
  }

  // ---------------------------------------------------------------- debris + vacuum

  private stepDebris(scroll: number): void {
    const s = this.ship;
    const V = T.vacuum;
    const mods = shipMods(this);
    const range = V.range * mods.vacRange;
    const passive = V.passiveRadius * mods.passive;
    for (let i = this.debrisCount - 1; i >= 0; i--) {
      let x = this.dx[i], y = this.dy[i];
      let vx = this.dvx[i] * 0.96, vy = this.dvy[i] * 0.96 + 0.004;
      const ex = s.x - x, ey = s.y - y;
      const d = Math.hypot(ex, ey);
      let collected = false;
      // Cargo spilled by a Rattle cannot be scooped straight back up.
      const live = this.dlife[i] < 1000;
      if (!live) {
        if (--this.dlife[i] <= 1000) this.dlife[i] = T.vacuum.debrisLife;
      } else if (d < passive) {
        // Inside the Core's pickup radius: reel it straight in.
        if (d < V.collectRadius) collected = true;
        else {
          x += (ex / d) * 2.5;
          y += (ey / d) * 2.5;
          vx *= 0.5;
          vy *= 0.5;
        }
      } else if (d < range && s.dashT === 0) {
        // The vacuum is always on: anything in range drifts in, faster the closer it gets.
        const a = 0.1 + 0.5 * (1 - d / range);
        vx = vx * 0.9 + (ex / d) * a;
        vy = vy * 0.9 + (ey / d) * a;
      } else if (d < mods.tractor || (mods.passive > 1 && this.dkind[i] !== Debris.Scrap && d < passive * 3.5)) {
        // Grab Arm reels in everything nearby; a Magnet Coil reaches out for Cells and Relics.
        vx = vx * 0.92 + (ex / d) * 0.16;
        vy = vy * 0.92 + (ey / d) * 0.16;
      }
      if (collected) this.collect(this.dkind[i] as Debris, this.dval[i]);
      else {
        x += vx;
        y += vy + scroll;
        this.dx[i] = x;
        this.dy[i] = y;
        this.dvx[i] = vx;
        this.dvy[i] = vy;
      }
      if (collected || (live && --this.dlife[i] <= 0) || y > VIEW_H + 8 || y < -60 || x < WORLD_X0 - 8 || x > VIEW_W + 8) {
        const last = --this.debrisCount;
        this.dx[i] = this.dx[last];
        this.dy[i] = this.dy[last];
        this.dvx[i] = this.dvx[last];
        this.dvy[i] = this.dvy[last];
        this.dkind[i] = this.dkind[last];
        this.dval[i] = this.dval[last];
        this.dlife[i] = this.dlife[last];
      }
    }
  }

  private collect(kind: Debris, val: number): void {
    if (kind === Debris.Scrap) (addScrap(this, val), (this.scrapTotal += val));
    else if (kind === Debris.Cell) (this.cellTotal += val), (this.meter = Math.min(T.cargo.meterMax, this.meter + val));
    else if (kind === Debris.Relic) this.relics = Math.min(T.relic.max, this.relics + val);
    this.tonnage += val * this.havoc;
    this.events.push({ t: 'pickup', kind });
  }

  // ---------------------------------------------------------------- debug

  /** Order-sensitive digest of the whole sim state, for determinism checks. */
  hash(): number {
    let h = 0x811c9dc5;
    const mix = (v: number) => {
      h ^= v | 0;
      h = Math.imul(h, 0x01000193);
    };
    const w = this.world;
    for (let i = 0; i < w.mat.length; i++) mix((w.mat[i] << 8) | w.hp[i]);
    mix(w.off * 1024);
    mix(this.ship.x * 256);
    mix(this.ship.y * 256);
    for (const g of this.ship.grafts) mix(g ? g.dur * 16 + g.rarity : -1);
    mix(this.bulletCount);
    mix(this.enemyBulletCount);
    for (const e of this.enemies) (mix(e.x * 64), mix(e.y * 64), mix(e.hp));
    for (let i = 0; i < this.debrisCount; i++) (mix(this.dx[i] * 64), mix(this.dy[i] * 64));
    for (const s of this.slabs) (mix(s.y * 64), mix(s.mass));
    mix(this.tonnage);
    mix(this.scrap);
    mix(this.meter);
    mix(this.relics);
    mix(this.rampage);
    mix(this.regrow.length);
    mix(this.rng.state);
    return h >>> 0;
  }
}
