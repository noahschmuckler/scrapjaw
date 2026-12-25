/**
 * ASCENT: Scrapjaw's playfield rolled into a tube. Pure and deterministic: no DOM, no three.js.
 *
 * The 2D game's grid is wrapped round a shaft. `u` is the lane (0..N, wraps), `v` is altitude in cells
 * (up the shaft, away from the planet), `h` is how far something stands in from the wall. Gravity runs
 * toward -v, which on screen is toward the player. Bulwarks hold themselves up; everything else hangs off them.
 */
import { Rng } from '../sim/rng';
import { GRAFTS, SLOTS, TUNE as T } from './tuning';
import { Job, offers, settle, Slip } from './yard';

export const N = 48;
export const ROWS = 128;
export const R = N / (Math.PI * 2);
export const DT = 1 / 60;

export const enum Mat { None, Girder, Plate, Window, Crate, Tank, Bulwark }
export const HP = [0, 2, 5, 3, 4, 2, 255];
export const MASS = [0, 1, 4, 2, 3, 2, 12];

export interface Input { mx: number; my: number; fire: boolean; smash: boolean; rampage: boolean; skip: boolean }
export const NO_INPUT: Input = { mx: 0, my: 0, fire: false, smash: false, rampage: false, skip: false };

export type Ev =
  | { t: 'break'; u: number; v: number; h: number; mat: number; big: boolean }
  | { t: 'chip' | 'clang'; u: number; v: number; h: number }
  | { t: 'blast'; u: number; v: number; r: number }
  | { t: 'shot'; kind: string; u: number; v: number }
  | { t: 'smash'; u: number; v: number; charge: number }
  | { t: 'smashEnd'; u: number; v: number }
  | { t: 'bounce'; u: number; v: number; charge: number }
  | { t: 'smashReady' | 'charged' | 'rampageReady' | 'rampage' | 'rampageEnd' }
  | { t: 'eat'; u: number; v: number }
  | { t: 'wake' | 'mothShot'; u: number; v: number; h: number }
  | { t: 'mothDie'; u: number; v: number; h: number; luna: boolean }
  | { t: 'hit'; u: number; v: number; graft: string }
  | { t: 'graftBreak' | 'graft'; u: number; v: number; id: string; level: number }
  | { t: 'scrap' | 'cell'; u: number; v: number }
  | { t: 'slab'; u: number; v: number; n: number }
  | { t: 'engine'; u: number; v: number; left: number }
  | { t: 'engineHit'; u: number; v: number }
  | { t: 'bulwark'; u: number; v: number; w: number }
  | { t: 'round'; round: number }
  | { t: 'go' | 'gate' | 'dead' | 'launch' | 'quota' }
  | { t: 'queen' | 'queenDie' | 'queenHit' | 'queenRoar'; u: number; v: number };

export interface Island { id: number; c: number; w: number; row: number; engines: { u: number; hp: number; max: number; hurt: number }[]; alive: boolean }
export interface SlabCell { c: number; r: number; mat: number; hp: number; hgt: number; key: number }
export interface Slab { id: number; c: number; v: number; vel: number; cells: SlabCell[]; age: number; spin: number; cu: number; cv: number; faller: boolean; engines: number[] }
export interface Moth {
  id: number; u: number; v: number; h: number; vu: number; state: 'sleep' | 'wake' | 'hunt' | 'dive'; t: number; hp: number; max: number; luna: boolean; wake: number; lit: number; hurt: number;
  phase: number; volleys: number; hold: number; perch: number; perchC: number; warn: number;
}
export interface Bolt { u: number; v: number; du: number; dv: number; life: number; dmg: number; kind: 'gun' | 'vulcan' | 'scatter' | 'mortar'; age: number }
export interface Orb { u: number; v: number; h: number; du: number; dv: number; age: number }
export interface Pickup { u: number; v: number; h: number; kind: 'scrap' | 'cell' | 'graft'; id: string; t: number; pull: number }
export interface Graft { id: string; hp: number; max: number; level: number; cd: number }
export interface Lamp { u: number; v: number; h: number; tu: number; tv: number; th: number; dwell: number; lock: number }
export interface Queen { u: number; off: number; hp: number; max: number; t: number; act: number; actT: number; hurt: number; struck: number; dying: number; rise: number }
/** dock: in the hangar, waiting on you. intro: flying out of it. */
export type Phase = 'dock' | 'intro' | 'play' | 'gate' | 'dead';

/** Shortest signed distance round the shaft from b to a. */
export const du = (a: number, b: number): number => {
  const d = (((a - b) % N) + N) % N;
  return d > N / 2 ? d - N : d;
};
export const wrap = (u: number): number => ((u % N) + N) % N;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export class Ascent {
  rng: Rng;
  frame = 0;
  phase: Phase = 'dock';
  phaseT = 0;
  round = 0;
  /** Altitude (cells) of the round's gate, and of the bottom of the flying area. */
  length = 0;
  base = 0;
  climb = 0;

  mat = new Uint8Array(N * ROWS);
  hp = new Float32Array(N * ROWS);
  hgt = new Uint8Array(N * ROWS);
  /** Bumped whenever a standing cell changes: the view redraws its instances only then. */
  stamp = 0;
  private genRow = 0;
  private clearRow = 0;
  private nextIsle = 0;
  private isles = 0;
  islands: Island[] = [];
  slabs: Slab[] = [];
  moths: Moth[] = [];
  bolts: Bolt[] = [];
  orbs: Orb[] = [];
  pickups: Pickup[] = [];
  lamps: Lamp[] = [0, 1].map((k) => ({ u: k ? 6 : -6, v: 20, h: 0, tu: 0, tv: 20, th: 0, dwell: 0, lock: 0 }));
  queen: Queen | null = null;
  queenDown = false;

  ship = {
    u: 0, y: 5, vu: 0, vy: 0, iframes: 0, fire: 0, hull: T.ship.hull,
    charge: 0, hold: 0, dash: 0, dashMax: 1, dashU: 0, dashV: 0, power: 0, cd: 0, buffer: 0, shield: 0, shieldR: T.smash.radius, shieldAge: 0, broke: 0, struck: false, dead: 0,
  };
  grafts: (Graft | null)[] = [null, null, null, null, null, null];
  meter = 0;
  rampage = 0;
  score = 0;
  chain = 0;
  chainT = 0;
  tonnage = 0;
  best = { chain: 0, drops: 0, moths: 0, eaten: 0 };
  events: Ev[] = [];
  /** Money, the ship's own refits, the board, the contract being flown and what the last one paid. */
  scrap = T.money.start;
  core = { armour: 0, drive: 0, guns: 0 };
  jobs: Job[] = [];
  pick = 0;
  slip: Slip | null = null;
  /** Tonnage and scrap taken on this contract alone. */
  tons = 0;
  haul = 0;
  /** Counts launches: the view rebuilds its scenery on each. */
  flight = 0;
  /** Which way the ship is slipping off a bulwark: -1, 0 or 1. */
  slipping = 0;

  private dirty = 0;
  private blasts: { u: number; v: number; r: number; dmg: number; t: number }[] = [];
  private uid = 1;
  private fallT = 200;

  constructor(seed: number, round = 1) {
    this.rng = new Rng(seed);
    this.grafts[1] = this.graft('vulcan');
    // Joining the work late: the yard fronts you what a crew would have earned by now.
    this.scrap += T.money.retry * (round - 1);
    this.startRound(round);
  }

  get v(): number { return this.base + this.ship.y; }
  get shielded(): boolean { return this.ship.shield > 0 || this.rampage > 0; }
  get mult(): number { return Math.min(9, 1 + Math.floor(this.chain / 14)); }
  get bossRound(): boolean { return this.round % T.queen.every === 0; }
  /** 0 at the start of the round, 1 at the gate. */
  get progress(): number { return clamp(this.v / this.length, 0, 1); }
  get job(): Job { return this.jobs[this.pick]; }
  get hullMax(): number { return T.ship.hull + this.core.armour; }
  get cooldown(): number { return Math.round(T.smash.cooldown * (1 - 0.14 * this.core.drive)); }
  private prep(id: string): boolean { return this.job.prep === id; }
  has(id: string): Graft | null { return this.grafts.find((g) => g?.id === id) ?? null; }
  graft(id: string, level = 1): Graft { const hp = GRAFTS[id].hp; return { id, hp, max: hp, level, cd: 0 }; }

  // ------------------------------------------------------------------ grid

  idx(c: number, r: number): number { return (r & (ROWS - 1)) * N + (((c % N) + N) % N); }
  at(c: number, r: number): number { return r < this.clearRow || r >= this.genRow ? 0 : this.mat[this.idx(c, r)]; }
  solid(u: number, v: number): number { return this.at(Math.floor(wrap(u)), Math.floor(v)); }
  get rows(): [number, number] { return [this.clearRow, this.genRow]; }
  set(c: number, r: number, m: number, hgt = 1): void {
    const i = this.idx(c, r);
    this.mat[i] = m; this.hp[i] = HP[m] * (m === Mat.Girder && this.prep('cut') ? 0.4 : 1); this.hgt[i] = hgt; this.stamp++;
  }

  // ------------------------------------------------------------------ rounds

  startRound(round: number): void {
    this.round = round;
    this.phase = 'dock';
    this.phaseT = 0; this.jobs = offers(this.rng, round); this.pick = 0; this.tons = 0; this.haul = 0; this.slipping = 0;
    this.length = T.round.length + T.round.perRound * Math.min(round - 1, 6);
    this.base = 0; this.climb = 0;
    this.mat.fill(0); this.hp.fill(0); this.stamp++;
    this.genRow = 0; this.clearRow = 0; this.nextIsle = T.round.quiet; this.isles = 0;
    this.islands = []; this.slabs = []; this.moths = []; this.bolts = []; this.orbs = []; this.pickups = []; this.blasts = []; this.queen = null; this.queenDown = false;
    const s = this.ship;
    Object.assign(s, { u: 0, y: 5, vu: 0, vy: 0, dash: 0, shield: 0, cd: 0, charge: 0, hold: 0, iframes: 60, buffer: 0 });
    this.fallT = 260;
    this.events.push({ t: 'round', round });
  }
  /** Take the chosen contract and leave the pad. */
  launch(): void {
    if (this.phase !== 'dock') return;
    this.phase = 'intro'; this.phaseT = 0; this.flight++;
    this.genTo(T.round.ahead);
    this.events.push({ t: 'launch' });
  }

  private genTo(row: number): void {
    while (this.genRow < row) {
      const r = this.genRow++;
      for (let c = 0; c < N; c++) this.mat[this.idx(c, r)] = 0;
    }
    // Structures are stamped whole once there is room for the tallest of them.
    while (this.nextIsle + 26 < this.genRow && this.nextIsle < this.length - 34) this.band(this.nextIsle);
  }

  /** One band of altitude: a few islands at different angles, or a wall right round the shaft. */
  private band(v0: number): void {
    const g = this.rng, n = this.isles++;
    if (n === 0) {
      // The first thing you meet is dead ahead, and small.
      this.island(-3, 6, v0, 6);
      this.nextIsle = v0 + 17;
      return;
    }
    if (this.round >= 2 && n % 5 === 4) {
      this.wall(v0);
      this.nextIsle = v0 + 22;
      return;
    }
    const count = 1 + g.int(Math.min(3, 1 + this.round));
    let c = g.int(N);
    for (let k = 0; k < count; k++) {
      const w = 4 + 2 * g.int(3);
      if (g.chance(0.22)) this.arch(c, v0 + g.int(4));
      else this.island(c, w, v0 + g.int(5), 5 + g.int(7 + Math.min(4, this.round)));
      c += Math.floor(N / count) + g.int(5) - 2;
    }
    // Moths asleep on the hulks themselves, well outside the shaft.
    for (let k = 0; k < (this.prep('nest') ? 5 : 2) + Math.min(3, this.round); k++) if (g.chance(0.6)) this.perch(g.float() * N, v0 + g.range(0, 18), -0.55, -1, -1);
    this.nextIsle = v0 + 15 + g.int(6) - Math.min(4, this.round);
  }

  private bulwark(c: number, w: number, row: number): Island | null {
    for (let k = -1; k <= w; k++) for (let r = 0; r < 3; r++) if (this.at(c + k, row + r)) return null;
    for (let k = 0; k < w; k++) for (let r = 0; r < 3; r++) this.set(c + k, row + r, Mat.Bulwark, 3);
    const engines = [];
    for (let k = 1; k < w; k += 2) { const hp = T.bulwark.engineHp * (this.prep('drained') ? 0.5 : 1); engines.push({ u: wrap(c + k), hp, max: hp, hurt: 0 }); }
    const isle: Island = { id: this.uid++, c: ((c % N) + N) % N, w, row, engines, alive: true };
    this.islands.push(isle);
    return isle;
  }

  private island(c: number, w: number, v0: number, tall: number): void {
    if (!this.bulwark(c, w, v0)) return;
    const g = this.rng;
    let lo = 0, hi = w - 1;
    const cells: [number, number][] = [];
    for (let r = 0; r < tall; r++) {
      const t = r / tall;
      // Hulks bulge out over their footing, then ravel away to bare scaffold.
      if (t < 0.5) { if (g.chance(0.45)) lo--; if (g.chance(0.45)) hi++; } else { if (g.chance(0.5) && hi - lo > 1) lo++; if (g.chance(0.5) && hi - lo > 1) hi--; }
      for (let k = lo; k <= hi; k++) {
        const edge = k === lo || k === hi, x = g.float();
        if (!edge && t > 0.35 && x < 0.16) continue;
        const tank = this.prep('charges') ? 0.82 : 0.91, crate = this.prep('rich') ? 0.6 : 0.8;
        const m = edge ? (x < 0.72 ? Mat.Girder : Mat.Plate) : x < 0.44 ? Mat.Plate : x < Math.min(0.68, crate) ? Mat.Girder : x < crate ? Mat.Window : x < tank ? Mat.Crate : Mat.Tank;
        const deep = 1 + (t < 0.7 && !edge ? 1 : 0) + (t < 0.45 && g.chance(0.35) ? 1 : 0);
        if (this.at(c + k, v0 + 3 + r)) continue;
        this.set(c + k, v0 + 3 + r, m, deep);
        cells.push([c + k, v0 + 3 + r]);
      }
    }
    this.prune(cells);
    for (const [cc, r] of cells) if (this.at(cc, r) && !this.at(cc, r + 1) && g.chance((this.prep('nest') ? 0.24 : 0.1) + 0.02 * this.round)) this.perch(cc + 0.5, r + 0.6, this.hgt[this.idx(cc, r)] - 0.3, r, cc);
  }

  /** Two bulwarks with a span of scaffold between them. */
  private arch(c: number, v0: number): void {
    const g = this.rng, gap = 5 + g.int(3), a = this.bulwark(c, 4, v0), b = this.bulwark(c + 4 + gap, 4, v0);
    const cells: [number, number][] = [];
    const put = (k: number, r: number, m: number, deep: number) => { if (!this.at(c + k, v0 + 3 + r)) { this.set(c + k, v0 + 3 + r, m, deep); cells.push([c + k, v0 + 3 + r]); } };
    for (let r = 0; r < 7; r++) for (let k = 0; k < 8 + gap; k++) {
      const pier = k < 4 ? a : k >= 4 + gap ? b : null;
      if (r < 4 ? pier && (r + k) % 5 !== 4 : (a || b) && (r !== 6 || g.chance(0.6))) put(k, r, r >= 4 && r < 6 ? (k % 4 === 1 ? Mat.Crate : k % 3 === 0 ? Mat.Girder : Mat.Plate) : g.chance(0.6) ? Mat.Girder : Mat.Plate, r === 4 ? 3 : 2);
    }
    this.prune(cells);
    this.perch(c + 4 + gap / 2, v0 + 10.6, 1.4, v0 + 9, c + 4 + (gap >> 1));
  }

  /** A wall right round the shaft: no lane is open, something has to give. */
  private wall(v0: number): void {
    const g = this.rng, turn = g.int(N), cells: [number, number][] = [];
    for (let k = 0; k < 4; k++) this.bulwark(turn + k * 12, 4, v0);
    for (let r = 0; r < 4; r++) for (let c = 0; c < N; c++) {
      if (r === 3 && g.chance(0.5)) continue;
      const k = (((c - turn) % 12) + 12) % 12, thin = k > 6 && k < 10;
      if (thin && r > 1) continue;
      this.set(c, v0 + 3 + r, thin ? Mat.Girder : c % 6 === 2 ? Mat.Tank : (c + r) % 3 === 0 ? Mat.Girder : c % 5 === 1 ? Mat.Window : Mat.Plate, thin ? 1 : 2);
      cells.push([c, v0 + 3 + r]);
    }
    this.prune(cells);
    for (let k = 0; k < 5; k++) { const c = g.int(N); if (this.at(c, v0 + 5)) this.perch(c + 0.5, v0 + 6.6, 1.7, v0 + 5, c); }
  }

  /** Generated cells that ended up touching nothing would fall the moment they appear: leave them out. */
  private prune(cells: [number, number][]): void {
    const ok = new Set<number>(), todo: [number, number][] = [];
    for (const [c, r] of cells) if ([[0, -1], [0, 1], [1, 0], [-1, 0]].some(([x, y]) => this.at(c + x, r + y) === Mat.Bulwark)) { ok.add(this.idx(c, r)); todo.push([c, r]); }
    while (todo.length) {
      const [c, r] = todo.pop()!;
      for (const [x, y] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) { const i = this.idx(c + x, r + y); if (this.at(c + x, r + y) && !ok.has(i)) { ok.add(i); todo.push([c + x, r + y]); } }
    }
    for (const [c, r] of cells) if (!ok.has(this.idx(c, r))) this.set(c, r, 0, 0);
  }

  private perch(u: number, v: number, h: number, perch: number, perchC: number): void {
    const luna = this.round >= 2 && this.rng.chance(0.06 + 0.01 * Math.min(8, this.round)), hp = luna ? T.moth.lunaHp : T.moth.hp + Math.floor(this.round / 3);
    this.moths.push({ id: this.uid++, u: wrap(u), v, h, vu: 0, state: 'sleep', t: 0, hp, max: hp, luna, wake: 0, lit: 0, hurt: 0, phase: this.rng.float() * 6.28, volleys: 0, hold: 15 + this.rng.float() * 8, perch, perchC, warn: 0 });
  }

  // ------------------------------------------------------------------ damage

  private addScore(n: number): void { this.score += Math.round(n * this.mult); }
  private link(n = 1): void { this.chain += n; this.chainT = T.chain.frames; this.best.chain = Math.max(this.best.chain, this.chain); }

  /** Damage a standing cell. Bulwarks shrug everything off. Returns true if it broke. */
  hurtCell(c: number, r: number, dmg: number, big = false): boolean {
    const m = this.at(c, r);
    if (!m) return false;
    const i = this.idx(c, r), u = wrap(c) + 0.5, v = r + 0.5;
    if (m === Mat.Bulwark) { this.events.push({ t: 'clang', u, v, h: 1 }); return false; }
    this.hp[i] -= dmg;
    this.stamp++;
    if (this.hp[i] > 0) { this.events.push({ t: 'chip', u, v, h: 1 }); return false; }
    const h = this.hgt[i];
    this.mat[i] = 0;
    this.dirty = this.dirty || 3;
    this.loot(m, u, v, h, big);
    return true;
  }

  private loot(m: number, u: number, v: number, h: number, big: boolean): void {
    const g = this.rng;
    this.events.push({ t: 'break', u, v, h, mat: m, big });
    this.tonnage += MASS[m];
    if (this.tons < this.job.quota && this.tons + MASS[m] >= this.job.quota) this.events.push({ t: 'quota' });
    this.tons += MASS[m];
    this.addScore(10 * MASS[m]);
    this.link();
    if (m === Mat.Tank) this.blasts.push({ u, v, r: T.blast.tank, dmg: 7, t: 5 });
    if (this.pickups.length > 90) return;
    if (m === Mat.Crate) { for (let k = 0; k < 3; k++) this.drop('scrap', u, v); if (g.chance(T.pickup.crateGraft)) this.drop('graft', u, v); else if (g.chance(0.4)) this.drop('cell', u, v); }
    else if (g.chance(0.22)) this.drop(g.chance(0.3) ? 'cell' : 'scrap', u, v);
  }

  drop(kind: Pickup['kind'], u: number, v: number, id = ''): void {
    const g = this.rng;
    if (kind === 'graft' && !id) { const all = Object.keys(GRAFTS); id = all[g.int(all.length)]; }
    this.pickups.push({ u: wrap(u + g.range(-0.6, 0.6)), v: v + g.range(-0.4, 0.4), h: 1 + g.range(-0.2, 0.6), kind, id, t: 0, pull: 0 });
  }

  private blast(u: number, v: number, r: number, dmg: number): void {
    this.events.push({ t: 'blast', u, v, r });
    for (let dr = -Math.ceil(r); dr <= r; dr++) for (let dc = -Math.ceil(r); dc <= r; dc++) {
      const d = Math.hypot(dc, dr);
      if (d <= r) { const c = Math.floor(u) + dc, rr = Math.floor(v) + dr; if (this.at(c, rr) !== Mat.Bulwark) this.hurtCell(c, rr, dmg * (1 - d / r / 1.6)); }
    }
    for (const m of this.moths) if (Math.hypot(du(m.u, u), m.v - v) < r + 0.8) this.hurtMoth(m, dmg);
    for (const s of this.slabs) for (const q of s.cells) if (q.mat !== Mat.Bulwark && Math.hypot(du(s.c + q.c + 0.5, u), s.v + q.r + 0.5 - v) < r) q.hp -= dmg;
    this.hurtEngines(u, v, r, dmg);
    if (this.queen && Math.hypot(du(this.queen.u, u), this.v + this.queen.off - v) < r + 3) this.hurtQueen(dmg);
  }

  /** The hover engines hang under each bulwark, facing the planet, which is to say facing you. */
  private hurtEngines(u: number, v: number, r: number, dmg: number): boolean {
    let hit = false;
    for (const I of this.islands) {
      if (!I.alive || Math.abs(I.row - 0.4 - v) > r + 0.6) continue;
      for (const e of I.engines) {
        if (e.hp <= 0 || Math.abs(du(e.u, u)) > r + 0.75) continue;
        e.hp -= dmg; e.hurt = 8; hit = true;
        this.events.push({ t: 'engineHit', u: e.u, v: I.row - 0.5 });
        if (e.hp > 0) continue;
        const left = I.engines.filter((x) => x.hp > 0).length;
        this.events.push({ t: 'engine', u: e.u, v: I.row - 0.5, left });
        this.link(3);
        if (!left) this.dropIsland(I);
      }
    }
    return hit;
  }

  /** Last engine out: the bulwark and everything built on it comes down the shaft. */
  private dropIsland(I: Island): void {
    I.alive = false;
    this.best.drops++;
    this.addScore(T.bulwark.score);
    this.events.push({ t: 'bulwark', u: wrap(I.c + I.w / 2), v: I.row + 1.5, w: I.w });
    if (this.rng.chance(T.bulwark.graft)) this.drop('graft', I.c + I.w / 2, I.row + 1);
    for (let k = 0; k < 6; k++) this.drop(k % 2 ? 'cell' : 'scrap', I.c + this.rng.float() * I.w, I.row + 1);
    this.dirty = 1;
  }

  private hurtMoth(m: Moth, dmg: number): void {
    if (m.hp <= 0) return;
    m.hp -= dmg; m.hurt = 6;
    if (m.state === 'sleep') this.rouse(m);
    if (m.hp > 0) return;
    this.events.push({ t: 'mothDie', u: m.u, v: m.v, h: m.h, luna: m.luna });
    this.best.moths++;
    this.addScore(m.luna ? 900 : 150);
    this.link(m.luna ? 6 : 2);
    this.drop('cell', m.u, m.v); this.drop('scrap', m.u, m.v);
    if (this.rng.chance(m.luna ? T.moth.lunaGraft : T.moth.graft)) this.drop('graft', m.u, m.v);
  }

  private rouse(m: Moth): void {
    if (m.state !== 'sleep') return;
    m.state = 'wake'; m.t = 0;
    this.events.push({ t: 'wake', u: m.u, v: m.v, h: m.h });
  }

  private hurtQueen(dmg: number): void {
    const q = this.queen;
    if (!q || q.dying || q.rise < 1) return;
    q.hp -= dmg * (q.act === 3 ? 2 : 1); q.hurt = 6;
    this.events.push({ t: 'queenHit', u: q.u, v: this.v + q.off });
    if (q.hp > 0) return;
    q.dying = 1; q.hp = 0; this.orbs.length = 0;
    for (const m of this.moths) if (m.state !== 'sleep') m.hp = 0;
    this.addScore(8000);
    this.events.push({ t: 'queenDie', u: q.u, v: this.v + q.off });
    for (const k of [-3, 0, 3]) this.drop('graft', q.u + k, this.v + q.off - 2);
  }

  /** Something hostile touched the ship. Shield up: nothing. Otherwise a graft pays for it, or the hull does. */
  hit(): boolean {
    const s = this.ship;
    if (this.shielded || s.iframes > 0 || this.phase !== 'play' || s.dead) return false;
    const worn = this.grafts.map((g, k) => ({ g, k })).filter((x) => x.g);
    const pick = worn.find((x) => x.g!.id === 'plate') ?? (worn.length ? worn[this.rng.int(worn.length)] : null);
    s.iframes = T.ship.iframes;
    this.chain = 0;
    this.events.push({ t: 'hit', u: s.u, v: this.v, graft: pick?.g?.id ?? '' });
    if (pick) {
      if (--pick.g!.hp <= 0) {
        this.grafts[pick.k] = null;
        this.events.push({ t: 'graftBreak', u: s.u + SLOTS[pick.k].x, v: this.v + SLOTS[pick.k].y, id: pick.g!.id, level: pick.g!.level });
      }
    } else if (--s.hull <= 0) {
      s.dead = 1; this.phase = 'dead'; this.phaseT = 0;
      this.events.push({ t: 'dead' });
    }
    return true;
  }

  attach(id: string): void {
    const s = this.ship, kind = GRAFTS[id].slot;
    const slots = SLOTS.map((x, k) => ({ k, kind: x.kind })).filter((x) => x.kind === kind).map((x) => x.k);
    let k = slots.find((i) => !this.grafts[i]);
    let level = 1;
    if (k === undefined) {
      // A second of the same kind welds onto the first; otherwise it takes the most battered slot.
      const same = slots.filter((i) => this.grafts[i]!.id === id).sort((a, b) => this.grafts[a]!.level - this.grafts[b]!.level)[0];
      k = same ?? slots.sort((a, b) => this.grafts[a]!.hp - this.grafts[b]!.hp)[0];
      if (same !== undefined) level = Math.min(3, this.grafts[same]!.level + 1);
    }
    this.grafts[k] = this.graft(id, level);
    this.events.push({ t: 'graft', u: s.u + SLOTS[k].x, v: this.v + SLOTS[k].y, id, level });
  }

  // ------------------------------------------------------------------ step

  step(input: Input): void {
    this.events.length = 0;
    this.frame++;
    this.phaseT++;
    if (this.phase === 'dock') { if (input.skip) this.launch(); return; }
    if (this.phase === 'intro') {
      if (this.phaseT >= T.round.intro || (input.skip && this.phaseT > 45)) {
        this.phase = 'play'; this.phaseT = 0;
        this.events.push({ t: 'go' });
      }
      return;
    }
    if (this.phase === 'gate') {
      this.base += this.climb * DT * (1 + this.phaseT / 25);
      if (this.phaseT >= T.round.outro) {
        const slip = settle(this.job, this.tons, this.haul); this.slip = slip; this.scrap += slip.pay + slip.bonus;
        this.ship.hull = Math.min(this.hullMax, this.ship.hull + 1); this.startRound(this.round + 1);
      }
      return;
    }
    const alive = this.phase === 'play';
    if (alive) {
      const stop = this.bossRound && this.base > this.length - 46 && !this.queenDown;
      const want = stop ? 0 : Math.min(T.climb.max, T.climb.base + T.climb.perRound * (this.round - 1)) * (this.prep('rush') ? 1.25 : 1);
      this.climb += (want - this.climb) * 0.03;
      if (stop && !this.queen && this.climb < 1) this.summon();
      this.base += this.climb * DT;
      this.genTo(Math.min(Math.floor(this.base) + T.round.ahead, this.clearRow + ROWS));
      while (this.clearRow < this.base - 10) { const r = this.clearRow++; for (let c = 0; c < N; c++) { const i = this.idx(c, r); if (this.mat[i]) { this.mat[i] = 0; this.stamp++; } } }
      this.stepShip(input);
      this.fire(input);
    }
    this.stepBolts();
    this.stepBlasts();
    this.stepLamps();
    this.stepMoths();
    this.stepQueen();
    this.stepOrbs();
    this.stepSlabs();
    this.stepPickups();
    if (this.dirty > 0 && --this.dirty === 0) this.collapse();
    if (this.chainT > 0 && --this.chainT === 0) this.chain = 0;
    for (const I of this.islands) for (const e of I.engines) if (e.hurt > 0) e.hurt--;
    this.islands = this.islands.filter((I) => I.alive && I.row > this.base - 14);
    if (alive && this.v >= this.length) { this.phase = 'gate'; this.phaseT = 0; this.addScore(1000 * this.round); this.events.push({ t: 'gate' }); }
  }

  // ------------------------------------------------------------------ ship

  private blocked(u: number, v: number): boolean {
    const { hw, hl } = T.ship;
    for (const x of [-hw, 0, hw]) for (const y of [-hl, 0, hl]) if (this.solid(u + x, v + y)) return true;
    return false;
  }

  private stepShip(input: Input): void {
    const s = this.ship, sm = T.smash;
    if (s.iframes > 0) s.iframes--;
    if (this.rampage > 0 && --this.rampage === 0) { s.iframes = Math.max(s.iframes, 40); this.events.push({ t: 'rampageEnd' }); }
    if (input.rampage && this.meter >= T.meter.max && !this.rampage) { this.rampage = T.meter.frames; this.meter = 0; this.events.push({ t: 'rampage' }); }
    if (s.shield > 0) s.shieldAge++;

    // Smash: hold to charge, let go to launch. A tap that lands a moment early is remembered.
    if (s.cd > 0 && --s.cd === 0) this.events.push({ t: 'smashReady' });
    if (s.buffer > 0) s.buffer--;
    if (input.smash) {
      s.hold++;
      const was = s.charge;
      if (s.hold > sm.chargeDelay && s.cd === 0 && !s.dash) s.charge = Math.min(1, s.charge + 1 / sm.chargeFrames);
      if (was < 1 && s.charge >= 1) this.events.push({ t: 'charged' });
    } else if (s.hold > 0) { s.hold = 0; s.buffer = 12; }
    if (s.buffer > 0 && s.cd === 0 && !s.dash) {
      let x = input.mx, y = input.my + 0.55;
      const l = Math.hypot(x, y);
      if (l < 0.2) (x = 0), (y = 1); else (x /= l), (y /= l);
      const ram = this.has('ram');
      s.power = s.charge; s.charge = 0; s.buffer = 0;
      s.dash = s.dashMax = Math.round(sm.frames + sm.chargedFrames * s.power + (ram ? 4 * ram.level : 0));
      const sp = sm.speed * (1 + 0.3 * s.power);
      s.dashU = x * sp; s.dashV = y * sp;
      s.shield = s.dash + sm.linger; s.shieldAge = 0; s.shieldR = sm.radius + sm.chargedRadius * s.power + (ram ? 0.35 * ram.level : 0);
      s.broke = 0; s.struck = false;
      this.events.push({ t: 'smash', u: s.u, v: this.v, charge: s.power });
    }

    const top = T.ship.yMax;
    if (s.dash > 0) {
      s.dash--;
      this.sweep(s.shieldR, 60, true);
      // The dash slows as it spends itself.
      const k = 0.45 + 0.55 * (s.dash / s.dashMax);
      s.u = wrap(s.u + s.dashU * k * DT);
      s.y = clamp(s.y + s.dashV * k * DT, 1, 27);
      if (s.dash > 0 && this.bump()) {
        // A bulwark does not move. The shield takes it, and you are thrown back.
        this.hurtEngines(s.u, this.v + 1, s.shieldR + 0.4, sm.engineDmg * (1 + 1.6 * s.power));
        s.dash = 0; s.vy = -15; s.vu = -s.dashU * 0.3; s.shield = Math.min(s.shield, 14);
        this.events.push({ t: 'bounce', u: s.u, v: this.v, charge: s.power });
        s.broke += 12;
      }
      if (s.dash === 0) { s.cd = Math.max(sm.cdMin, this.cooldown - Math.round(s.broke * sm.refund)); s.vu += s.dashU * 0.25; }
    } else {
      const slow = s.charge > 0 ? 0.75 : 1;
      this.slide(input.mx);
      s.vu += input.mx * T.ship.accel * slow * (this.slipping && input.mx * this.slipping < 0 ? 0.25 : 1) * DT; s.vy += input.my * T.ship.accel * 0.8 * slow * DT;
      const drag = Math.exp(-T.ship.drag * DT); s.vu *= drag; s.vy *= drag;
      if (this.rampage > 0) { this.sweep(T.smash.radius + 0.5, 60, true); }
      // What has come down onto the nose pushes the ship back first; otherwise it could not move sideways at all.
      const push = () => { for (let k = 0; k < 60 && this.blocked(s.u, this.v) && s.y > 0.2; k++) s.y -= 0.05; };
      push();
      const nu = wrap(s.u + s.vu * DT);
      if (!this.blocked(nu, this.v)) s.u = nu; else s.vu *= -0.2;
      let ny = s.y + s.vy * DT;
      if (ny > top) ny = Math.max(top, ny - 7 * DT);
      ny = Math.max(1, ny);
      if (!this.blocked(s.u, this.base + ny)) s.y = ny; else s.vy = Math.min(0, s.vy);
      // The structure comes down on you as you climb: it pushes, and at the bottom of the screen it crushes.
      push();
      if (this.blocked(s.u, this.v)) this.crush();
    }
    if (s.shield > 0 && --s.shield === 0) this.events.push({ t: 'smashEnd', u: s.u, v: this.v });
  }

  /** Nose up against a bulwark: ease the ship toward the nearer way round it, grinding through whatever scaffold is in the way. */
  private slide(mx: number): void {
    const s = this.ship, { hw, hl } = T.ship, top = this.v + hl;
    const wall = (u: number) => { for (const x of [-hw, 0, hw]) for (const y of [0.1, 0.9, 1.8]) if (this.solid(u + x, top + y) === Mat.Bulwark) return true; return false; };
    if (!wall(s.u)) { this.slipping = 0; return; }
    if (!this.slipping) {
      const way = (d: number) => { for (let k = 0.25; k < 13; k += 0.25) if (!wall(s.u + d * k)) return k; return 99; };
      this.slipping = way(1) - mx * T.ship.slipBias <= way(-1) + mx * T.ship.slipBias ? 1 : -1;
    }
    s.vu += this.slipping * T.ship.slip * DT;
    if (this.frame % 3 === 0) for (const y of [-hl, 0, hl]) { const c = Math.floor(wrap(s.u + this.slipping * (hw + 0.35))), r = Math.floor(this.v + y); if (this.at(c, r) !== Mat.Bulwark) this.hurtCell(c, r, 2); }
  }

  private crush(): void {
    const s = this.ship;
    this.hit();
    for (let c = -1; c <= 1; c++) for (let r = -1; r <= 2; r++) if (this.at(Math.floor(s.u) + c, Math.floor(this.v) + r) !== Mat.Bulwark) this.hurtCell(Math.floor(s.u) + c, Math.floor(this.v) + r, 99);
    // Pinned under a bulwark: slide off its nearer edge.
    for (let k = 0; k < N / 2 && this.blocked(s.u, this.v); k += 0.5) for (const d of [k, -k]) if (!this.blocked(s.u + d, this.v)) { s.u = wrap(s.u + d); break; }
    s.y = Math.max(s.y, 1);
  }

  /** Is the ship itself (not its shield) against a bulwark? */
  private bump(): boolean {
    const { hw, hl } = T.ship, s = this.ship;
    let hit = false;
    for (const x of [-hw, 0, hw]) for (const y of [-hl, 0, hl + 0.3]) if (this.solid(s.u + x, this.v + y) === Mat.Bulwark) hit = true;
    for (let k = 0; hit && k < 60 && this.blocked(s.u, this.v); k++) s.y -= 0.05;
    return hit;
  }

  /** Everything inside the shield: cells burst, bullets are eaten, moths and slabs are wrecked. */
  private sweep(r: number, dmg: number, eat: boolean): void {
    const s = this.ship, v = this.v, k = Math.ceil(r);
    for (let dr = -k; dr <= k; dr++) for (let dc = -k; dc <= k; dc++) {
      const c = Math.floor(s.u) + dc, rr = Math.floor(v) + dr;
      if (Math.hypot(du(c + 0.5, s.u), rr + 0.5 - v) > r) continue;
      const m = this.at(c, rr);
      if (m && m !== Mat.Bulwark && this.hurtCell(c, rr, dmg, true)) s.broke++;
    }
    for (const m of this.moths) if (Math.hypot(du(m.u, s.u), m.v - v) < r + 0.6) { this.hurtMoth(m, 12); s.broke += 3; }
    for (const b of this.slabs) for (const q of b.cells) if (Math.hypot(du(b.c + q.c + 0.5, s.u), b.v + q.r + 0.5 - v) < r) { q.hp -= q.mat === Mat.Bulwark ? 12 : dmg; if (q.hp <= 0) s.broke++; }
    if (eat) this.orbs = this.orbs.filter((o) => {
      if (Math.hypot(du(o.u, s.u), o.v - v) > r + 0.2) return true;
      this.events.push({ t: 'eat', u: o.u, v: o.v });
      this.best.eaten++; this.meter = Math.min(T.meter.max, this.meter + T.meter.perOrb); this.addScore(25); this.link(); s.broke += 1;
      return false;
    });
    const q = this.queen;
    if (q && !s.struck && Math.hypot(du(q.u, s.u), q.off) < r + 3) { s.struck = true; this.hurtQueen(T.queen.smash * (1 + s.power)); }
    if (q && s.struck && this.rampage && this.frame % 20 === 0) s.struck = false;
  }

  private fire(input: Input): void {
    const s = this.ship, fast = this.rampage > 0 ? 2 : 1;
    if (!input.fire) return;
    const add = (kind: Bolt['kind'], x: number, lead: number, dmg: number, side = 0, speed = T.gun.speed, life = 60) =>
      this.bolts.push({ u: wrap(s.u + x), v: this.v + lead, du: side, dv: speed, life, dmg, kind, age: 0 });
    if ((s.fire -= fast) <= 0) {
      s.fire = T.gun.every;
      const dmg = T.gun.dmg * (1 + 0.4 * this.core.guns); add('gun', -0.32, 1, dmg); add('gun', 0.32, 1, dmg);
      this.events.push({ t: 'shot', kind: 'gun', u: s.u, v: this.v });
    }
    this.grafts.forEach((g, k) => {
      if (!g || (g.cd -= fast) > 0) return;
      const x = SLOTS[k].x, L = g.level;
      if (g.id === 'vulcan') { g.cd = 6 - L; add('vulcan', x * 1.1, 0.6, 1, x * 0.6); }
      else if (g.id === 'scatter') { g.cd = 30 - 4 * L; for (let q = -2 - L; q <= 2 + L; q++) add('scatter', q * 0.12, 1, 1.4, q * 3.4, 42, 17); }
      else if (g.id === 'mortar') { g.cd = 66 - 10 * L; add('mortar', x, 0.4, 7 + 2 * L, 0, 26, 40); }
      else if (g.id === 'rail') {
        g.cd = 84 - 12 * L;
        const c = Math.floor(s.u);
        for (let r = 1; r < 46; r++) { const rr = Math.floor(this.v) + r; if (this.at(c, rr) === Mat.Bulwark) { this.hurtEngines(s.u, rr, 0.5, 5 + 2 * L); this.hurtCell(c, rr, 0); break; } this.hurtCell(c, rr, 5 + 2 * L); }
        for (const m of this.moths) if (m.v > this.v && m.v < this.v + 46 && Math.abs(du(m.u, s.u)) < 0.9) this.hurtMoth(m, 5 + 2 * L);
        const q = this.queen; if (q && Math.abs(du(q.u, s.u)) < 3) this.hurtQueen(6 + 2 * L);
      } else if (g.id === 'saw') {
        g.cd = 5;
        for (const y of [-0.4, 0.7]) this.hurtCell(Math.floor(wrap(s.u + x * 1.7)), Math.floor(this.v + y), 1 + L);
        for (const m of this.moths) if (Math.hypot(du(m.u, s.u + x * 1.5), m.v - this.v) < 1.4) this.hurtMoth(m, 1 + L);
        return;
      } else return;
      this.events.push({ t: 'shot', kind: g.id, u: s.u + x, v: this.v });
    });
  }

  private stepBolts(): void {
    const q = this.queen;
    this.bolts = this.bolts.filter((b) => {
      b.age++;
      b.u = wrap(b.u + b.du * DT); b.v += b.dv * DT;
      const boom = b.kind === 'mortar';
      if (--b.life <= 0) { if (boom) this.blast(b.u, b.v, T.blast.mortar, b.dmg); return false; }
      if (boom && b.age < 10) return true;
      const c = Math.floor(b.u), r = Math.floor(b.v), m = this.at(c, r);
      if (m) {
        if (boom) { this.blast(b.u, b.v - 0.5, T.blast.mortar, b.dmg); return false; }
        if (m === Mat.Bulwark && this.at(c, r - 1) !== Mat.Bulwark && this.hurtEngines(b.u, r - 0.4, 0, b.dmg)) return false;
        this.hurtCell(c, r, b.dmg);
        return false;
      }
      for (const x of this.moths) if (x.hp > 0 && Math.abs(du(x.u, b.u)) < (x.luna ? 1.7 : 1.05) && Math.abs(x.v - b.v) < 1) { if (boom) this.blast(b.u, b.v, T.blast.mortar, b.dmg); else this.hurtMoth(x, b.dmg); return false; }
      if (q && !q.dying && Math.abs(du(q.u, b.u)) < 3.2 && Math.abs(this.v + q.off - b.v) < 1.4) { if (boom) this.blast(b.u, b.v, T.blast.mortar, b.dmg); else this.hurtQueen(b.dmg); return false; }
      for (const s of this.slabs) for (const k of s.cells) if (k.hp > 0 && Math.abs(du(s.c + k.c + 0.5, b.u)) < 0.6 && Math.abs(s.v + k.r + 0.5 - b.v) < 0.7) { if (k.mat !== Mat.Bulwark) k.hp -= b.dmg; this.events.push({ t: 'chip', u: b.u, v: b.v, h: 1 }); return false; }
      return b.v < this.base + 90;
    });
  }

  private stepBlasts(): void {
    const now = this.blasts.filter((b) => --b.t <= 0);
    this.blasts = this.blasts.filter((b) => b.t > 0);
    for (const b of now) this.blast(b.u, b.v, b.r, b.dmg);
  }

  // ------------------------------------------------------------------ lamps and moths

  /** The two searchlights slew from one thing of interest to the next. Hold one on a sleeper and it stirs. */
  private stepLamps(): void {
    const v = this.v;
    this.lamps.forEach((L, k) => {
      const side = k ? 1 : -1;
      const gone = L.tv < v + 7 || L.tv > v + 60;
      if (--L.dwell <= 0 || gone) {
        L.dwell = 110 + this.rng.int(120); L.lock = 0;
        const near = this.moths.filter((m) => m.state === 'sleep' && m.v > v + 13 && m.v < v + 42 && du(m.u, this.ship.u) * side > -2 && Math.abs(du(m.u, this.ship.u)) < 15).sort((a, b) => a.v - b.v)[0];
        const isle = this.islands.filter((I) => I.row > v + 12 && I.row < v + 46 && du(I.c + I.w / 2, this.ship.u) * side > -3)[0];
        if (near && this.rng.chance(0.75)) { L.tu = near.u; L.tv = near.v; L.th = near.h; L.lock = near.id; }
        else if (isle && this.rng.chance(0.7)) { L.tu = isle.c + this.rng.float() * isle.w; L.tv = isle.row + this.rng.float() * 8; L.th = 1; }
        else { L.tu = this.ship.u + side * this.rng.range(4, 14); L.tv = v + this.rng.range(16, 40); L.th = -2; }
      }
      const e = 0.045;
      L.u = wrap(L.u + du(L.tu, L.u) * e); L.v += (L.tv - L.v) * e; L.h += (L.th - L.h) * e;
      for (const m of this.moths) if (m.state === 'sleep' && m.v - v < 32 && Math.hypot(du(m.u, L.u), m.v - L.v) < 2.6 && ++m.lit > T.moth.litFrames) this.rouse(m);
    });
  }

  private stepMoths(): void {
    const s = this.ship, v = this.v, g = this.rng, M = T.moth;
    const awake = this.moths.reduce((n, m) => n + (m.state === 'sleep' ? 0 : 1), 0);
    let room = M.awake + this.round - awake;
    for (const m of this.moths) {
      if (m.hp <= 0) continue;
      m.t++;
      if (m.hurt > 0) m.hurt--;
      if (m.warn > 0) m.warn--;
      const ahead = m.v - v;
      if (m.state === 'sleep') {
        // Its perch went out from under it, or you came close, and there is room in the swarm.
        if (m.perch >= 0 && !this.at(m.perchC, m.perch)) this.rouse(m);
        else if (room > 0 && ahead > 4 && ahead < M.near && Math.abs(du(m.u, s.u)) < 16 && g.chance(0.012)) { this.rouse(m); room--; }
        continue;
      }
      if (m.state === 'wake') {
        m.wake = Math.min(1, m.t / M.wakeFrames);
        if (m.t > M.wakeFrames) { m.state = 'hunt'; m.t = 0; }
        if (m.t > M.wakeFrames * 0.6) { m.h += (1.3 - m.h) * 0.06; m.v += 0.05; }
        continue;
      }
      if (m.state === 'hunt') {
        m.h += (1.15 + Math.sin(m.t * 0.05 + m.phase) * 0.25 - m.h) * 0.08;
        const want = du(s.u, m.u) + Math.sin(m.t * 0.028 + m.phase) * 6;
        m.vu += (clamp(want * 0.9, -M.speed, M.speed) - m.vu) * 0.05;
        m.u = wrap(m.u + m.vu * DT);
        m.v += (v + m.hold + Math.sin(m.t * 0.04 + m.phase) * 1.8 - m.v) * 0.035;
        const every = m.luna ? M.every * 1.25 : Math.max(60, M.every - 5 * this.round), ph = m.t % every;
        if (ph === every - 26) m.warn = 26;
        if (ph === 0 && ahead > 5) {
          this.aim(m.u, m.v, m.h, m.luna ? 3 : 1); m.volleys++;
          this.events.push({ t: 'mothShot', u: m.u, v: m.v, h: m.h });
        }
        if (m.volleys >= (m.luna ? 6 : 3) && ph === 30) { m.state = 'dive'; m.t = 0; }
      } else {
        // Out of patience: it folds its wings back and comes down the lane.
        if (m.t < 34) { m.warn = 2; m.vu += (clamp(du(s.u, m.u) * 2, -9, 9) - m.vu) * 0.1; m.v += this.climb * DT + 0.02; }
        else { m.vu *= 0.985; m.v += (-M.dive + this.climb) * DT; }
        m.u = wrap(m.u + m.vu * DT); m.h += (1 - m.h) * 0.1;
      }
      const near = Math.hypot(du(m.u, s.u), m.v - v);
      if (near < 1.3 && this.hit()) this.hurtMoth(m, 6);
    }
    this.moths = this.moths.filter((m) => m.hp > 0 && m.v > this.base - 12);
  }

  private aim(u: number, v: number, h: number, fan: number, speed = T.orb.speed): void {
    const x = du(this.ship.u, u), y = this.v - v, l = Math.hypot(x, y) || 1, a = Math.atan2(x / l, -y / l);
    for (let k = 0; k < fan; k++) { const b = a + (k - (fan - 1) / 2) * 0.3; this.orb(u, v, h, Math.sin(b) * speed, -Math.cos(b) * speed); }
  }
  private orb(u: number, v: number, h: number, x: number, y: number): void { if (this.orbs.length < 260) this.orbs.push({ u: wrap(u), v, h, du: x, dv: y + this.climb, age: 0 }); }

  private stepOrbs(): void {
    const s = this.ship;
    this.orbs = this.orbs.filter((o) => {
      o.age++;
      o.u = wrap(o.u + o.du * DT); o.v += o.dv * DT; o.h += (1 - o.h) * 0.08;
      if (o.v < this.base - 9 || o.v > this.base + 80 || o.age > 420) return false;
      if (o.age > 6 && this.solid(o.u, o.v)) return false;
      if (Math.hypot(du(o.u, s.u), o.v - this.v) < T.ship.hitR && this.hit()) return false;
      return true;
    });
  }

  // ------------------------------------------------------------------ the queen

  private summon(): void {
    const hp = T.queen.hp + T.queen.perRound * (this.round / T.queen.every - 1);
    this.queen = { u: wrap(this.ship.u), off: 60, hp, max: hp, t: 0, act: 0, actT: -60, hurt: 0, struck: 0, dying: 0, rise: 0 };
    this.events.push({ t: 'queen', u: this.queen.u, v: this.v + 40 });
  }

  /** The Lantern Queen: three ways to fill the shaft with fire, then a dive that brings her into Smash range. */
  private stepQueen(): void {
    const q = this.queen, s = this.ship, g = this.rng;
    if (!q) return;
    q.t++;
    if (q.hurt > 0) q.hurt--;
    if (q.dying) {
      q.dying++; q.off -= 0.03;
      if (q.dying % 9 === 0 && q.dying < 110) this.events.push({ t: 'blast', u: q.u + g.range(-4, 4), v: this.v + q.off + g.range(-2, 2), r: 2.5 });
      if (q.dying > 110) this.queenDown = true;
      if (q.dying > 150) this.queen = null;
      return;
    }
    q.rise = Math.min(1, q.rise + 1 / 110);
    if (q.rise < 1) { q.off = 60 - 38 * (1 - (1 - q.rise) ** 3); return; }
    const v = this.v + q.off, angry = q.hp < q.max / 2, dive = q.act === 3;
    q.u = wrap(q.u + clamp(du(s.u, q.u) * 0.5, -5, 5) * DT * (dive ? 1.4 : 1));
    const t = ++q.actT;
    if (t < 0) return;
    if (q.act === 0) { if (t % (angry ? 13 : 17) === 0) { const a = Math.sin(t * 0.045) * 1.1; for (const k of [-0.5, 0, 0.5]) this.orb(q.u, v - 2, 1, Math.sin(a + k) * 13, -Math.cos(a + k) * 13); } }
    else if (q.act === 1) {
      // A closed ring: every lane but a few. Find the gap, or Smash a hole in it.
      if (t % 74 === 10) { const gap = g.float() * N; for (let c = 0; c < N; c += 1.5) if (Math.abs(du(c, gap)) > (angry ? 2.6 : 3.4)) this.orb(c, v - 2, 1, 0, -11.5); this.events.push({ t: 'queenRoar', u: q.u, v }); }
    } else if (q.act === 2) { if (t === 5) for (const k of [-5, 5, ...(angry ? [0] : [])]) { this.perch(q.u + k, v - 1, 1.4, -1, -1); const m = this.moths[this.moths.length - 1]; m.luna = false; m.hp = m.max = T.moth.hp; this.rouse(m); } if (t % 60 === 50) this.aim(q.u, v - 2, 1, 5); }
    const want = dive ? (t < 50 ? 25 : t < 190 ? 5.5 : 22) : 22 + Math.sin(q.t * 0.02) * 2;
    q.off += (want - q.off) * (dive && t >= 50 && t < 190 ? 0.09 : 0.04);
    if (dive && t === 1) this.events.push({ t: 'queenRoar', u: q.u, v });
    if (Math.hypot(du(q.u, s.u), q.off) < 3) this.hit();
    if (t > (dive ? 250 : 300)) { q.act = (q.act + 1) % 4; q.actT = -30; }
  }

  // ------------------------------------------------------------------ things coming down

  /** Whatever no longer reaches a working bulwark comes loose and falls. */
  collapse(): void {
    const seen = new Uint8Array(N * ROWS), todo: [number, number][] = [];
    const [lo, hi] = this.rows;
    const flood = (out: [number, number][] | null) => {
      while (todo.length) {
        const [c, r] = todo.pop()!;
        out?.push([c, r]);
        for (const [x, y] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const cc = (c + x + N) % N, rr = r + y;
          if (rr < lo || rr >= hi) continue;
          const i = this.idx(cc, rr);
          if (this.mat[i] && !seen[i]) { seen[i] = 1; todo.push([cc, rr]); }
        }
      }
    };
    for (const I of this.islands) if (I.alive) for (let k = 0; k < I.w; k++) for (let r = 0; r < 3; r++) {
      const i = this.idx(I.c + k, I.row + r);
      if (I.row + r >= lo && this.mat[i] === Mat.Bulwark && !seen[i]) { seen[i] = 1; todo.push([(I.c + k) % N, I.row + r]); }
    }
    flood(null);
    for (let r = lo; r < hi; r++) for (let c = 0; c < N; c++) {
      const i = this.idx(c, r);
      if (!this.mat[i] || seen[i]) continue;
      seen[i] = 1; todo.push([c, r]);
      const cells: [number, number][] = [];
      flood(cells);
      this.loosen(cells);
    }
  }

  private loosen(cells: [number, number][]): void {
    const [c0, r0] = cells[0];
    const out: SlabCell[] = cells.map(([c, r]) => {
      const i = this.idx(c, r);
      const q = { c: du(c, c0), r: r - r0, mat: this.mat[i], hp: this.mat[i] === Mat.Bulwark ? 26 : this.hp[i], hgt: this.hgt[i], key: r * N + c };
      this.mat[i] = 0;
      return q;
    });
    this.stamp++;
    const slab = this.slab(c0, r0, out, 0, false);
    this.link(Math.min(20, cells.length >> 1));
    this.addScore(20 * cells.length);
    this.events.push({ t: 'slab', u: c0 + slab.cu, v: r0 + slab.cv, n: cells.length });
  }

  private slab(c: number, v: number, cells: SlabCell[], vel: number, faller: boolean): Slab {
    const n = cells.length, s: Slab = { id: this.uid++, c, v, vel, cells, age: 0, spin: this.rng.range(-1, 1), cu: cells.reduce((a, q) => a + q.c, 0) / n + 0.5, cv: cells.reduce((a, q) => a + q.r, 0) / n + 0.5, faller, engines: [] };
    this.slabs.push(s);
    return s;
  }

  private stepSlabs(): void {
    const s = this.ship, g = this.rng, F = T.fall;
    // The graveyard sheds: loose wreckage comes down the shaft from far above.
    if (this.phase === 'play' && !this.queen && --this.fallT <= 0) {
      this.fallT = Math.max(70, F.every - F.perRound * this.round + g.int(120)) * (this.prep('cut') ? 0.55 : 1);
      const c = Math.floor(wrap(s.u + g.range(-7, 7))), cells: SlabCell[] = [], w = 1 + g.int(3), l = 1 + g.int(4);
      for (let r = 0; r < l; r++) for (let k = 0; k < w; k++) if (r + k === 0 || g.chance(0.75)) cells.push({ c: k, r, mat: g.chance(0.5) ? Mat.Plate : g.chance(0.5) ? Mat.Girder : Mat.Crate, hp: 4, hgt: 1 + g.int(2), key: g.int(9999) });
      this.slab(c, this.v + 78, cells, -F.start, true);
    }
    for (const b of this.slabs) {
      b.age++;
      b.vel = Math.max(-F.max, b.vel - F.gravity * DT * (b.faller ? 0.25 : 1));
      b.v += b.vel * DT;
      let hits = 0;
      for (const q of b.cells) {
        if (q.hp <= 0) continue;
        const c = Math.floor(wrap(b.c + q.c + 0.5)), v = b.v + q.r, r = Math.floor(v), m = b.age > 8 ? this.at(c, r) : 0;
        if (m) {
          hits++;
          if (m === Mat.Bulwark) q.hp = 0;
          else { const d = 2 + Math.abs(b.vel) * 0.35 * (q.mat === Mat.Bulwark ? 6 : 1); this.hurtCell(c, r, d); q.hp -= 3; }
        }
        for (const x of this.moths) if (x.hp > 0 && x.state !== 'sleep' && b.vel < -6 && Math.hypot(du(x.u, c + 0.5), x.v - v - 0.5) < 1.2) this.hurtMoth(x, 6);
        if (Math.abs(du(c + 0.5, s.u)) < 1 && Math.abs(v + 0.5 - this.v) < 1.2 && this.hit()) q.hp = 0;
      }
      if (hits) b.vel *= 0.72;
      const dead = b.cells.filter((q) => q.hp <= 0);
      if (dead.length) {
        for (const q of dead) this.loot(q.mat, wrap(b.c + q.c + 0.5), b.v + q.r + 0.5, q.hgt, false);
        b.cells = b.cells.filter((q) => q.hp > 0);
      }
    }
    this.slabs = this.slabs.filter((b) => b.cells.length && b.v + 24 > this.base - 14);
  }

  private stepPickups(): void {
    const s = this.ship, coil = this.has('coil'), reach = T.pickup.reach * (coil ? 1.6 + 0.4 * coil.level : 1) * (this.rampage ? 1.6 : 1);
    this.pickups = this.pickups.filter((p) => {
      p.t++;
      const x = du(s.u, p.u), y = this.v - p.v, d = Math.hypot(x, y), r = p.kind === 'graft' ? reach * 1.3 : reach;
      if (d < r && p.t > 14 && this.phase === 'play') p.pull = Math.min(1, p.pull + 0.05); else p.pull *= 0.94;
      p.v += (-T.pickup.fall * (1 - p.pull)) * DT;
      p.u = wrap(p.u + (x / (d || 1)) * p.pull * 24 * DT); p.v += ((y / (d || 1)) * 24 + this.climb) * p.pull * DT; p.h += (1 - p.h) * p.pull * 0.2;
      if (d < 1.1 && p.t > 14 && this.phase === 'play') {
        if (p.kind === 'graft') this.attach(p.id);
        else if (p.kind === 'cell') {
          const was = this.meter; this.meter = Math.min(T.meter.max, this.meter + T.meter.perCell);
          if (was < T.meter.max && this.meter >= T.meter.max) this.events.push({ t: 'rampageReady' });
          this.events.push({ t: 'cell', u: p.u, v: p.v });
        } else {
          // Scrap mends: enough of it buys back a graft's lost hit point.
          this.addScore(15); this.mend += 1; this.scrap += T.money.scrap; this.haul += T.money.scrap;
          if (this.mend >= T.pickup.mend) { this.mend = 0; const w = this.grafts.filter((q) => q && q.hp < q.max).sort((a, b) => a!.hp - b!.hp)[0]; if (w) w.hp++; }
          this.events.push({ t: 'scrap', u: p.u, v: p.v });
        }
        return false;
      }
      return p.v > this.base - 8;
    });
  }
  mend = 0;
}
