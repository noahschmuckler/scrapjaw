import tuning from '../data/tuning.json';
import { Collapse } from './collapse';
import { MATERIALS } from './materials';
import { Rng } from './rng';
import { liftSlab, Slab, splitSlab } from './slab';
import { buildTower, TOWER_BASE_ROW } from './towergen';
import { CELL, cellX, cellY, colOf, COLS, rowOf, ROWS, VIEW_H, VIEW_W, World, WORLD_X0 } from './world';

export const T = tuning;

export interface Input {
  /** Move vector, each axis in [-1, 1]. */
  mx: number;
  my: number;
  fire: boolean;
  vacuum: boolean;
  /** Edge-triggered: true only on the frame the button went down. */
  smash: boolean;
  /** Edge-triggered: rebuild the tower. */
  reset: boolean;
}

export const NO_INPUT: Input = { mx: 0, my: 0, fire: false, vacuum: false, smash: false, reset: false };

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
}

/** Things that happened this step, for the presentation layer (fx, audio). Never read by the sim. */
export type SimEvent =
  | { t: 'break'; x: number; y: number; mat: number; dmg: Dmg }
  | { t: 'crack'; x: number; y: number; mat: number }
  | { t: 'clang'; x: number; y: number }
  | { t: 'blast'; x: number; y: number; radius: number }
  | { t: 'slabSpawn'; x: number; y: number; mass: number }
  | { t: 'slabImpact'; x: number; y: number; mass: number; speed: number }
  | { t: 'shoot' }
  | { t: 'smash'; x: number; y: number }
  | { t: 'ram'; x: number; y: number; blocked: boolean; broke: number }
  | { t: 'pickup'; kind: Debris }
  | { t: 'rattle'; x: number; y: number }
  | { t: 'tower' };

const MAX_BULLETS = 256;
const MAX_DEBRIS = T.budgets.maxDebris;
const CONE_COS = Math.cos((T.vacuum.coneHalfAngleDeg * Math.PI) / 180);
const HIT_NONE = 0, HIT_DAMAGED = 1, HIT_DESTROYED = 2, HIT_IMMUNE = 3;

interface Blast {
  x: number;
  y: number;
  radius: number;
  damage: number;
  timer: number;
}

export class Sim {
  readonly world = new World();
  readonly collapse = new Collapse();
  slabs: Slab[] = [];
  readonly events: SimEvent[] = [];
  readonly rng: Rng;
  frame = 0;
  towerCount = 0;
  towerCells = 0;

  readonly ship = {
    x: VIEW_W / 2, y: 420,
    /** Knockback velocity. */
    kx: 0, ky: 0,
    fireCd: 0, smashCd: 0,
    dashT: 0, dashX: 0, dashY: -1,
    iframes: 0,
    vacuuming: false,
  };

  // Bullets (struct of arrays, swap-remove).
  readonly bx = new Float32Array(MAX_BULLETS);
  readonly by = new Float32Array(MAX_BULLETS);
  bulletCount = 0;

  // Debris (struct of arrays, swap-remove).
  readonly dx = new Float32Array(MAX_DEBRIS);
  readonly dy = new Float32Array(MAX_DEBRIS);
  readonly dvx = new Float32Array(MAX_DEBRIS);
  readonly dvy = new Float32Array(MAX_DEBRIS);
  readonly dkind = new Uint8Array(MAX_DEBRIS);
  readonly dval = new Uint8Array(MAX_DEBRIS);
  readonly dlife = new Int16Array(MAX_DEBRIS);
  debrisCount = 0;

  private blasts: Blast[] = [];

  scrap = 0;
  meter = 0;
  tonnage = 0;
  havocChain = 0;
  havocTimer = 0;
  rattles = 0;
  private quietTimer = 0;

  constructor(readonly seed: number) {
    this.rng = new Rng(seed);
    this.newTower();
  }

  get havoc(): number {
    return 1 + Math.min(T.havoc.maxMult - 1, Math.floor(this.havocChain / T.havoc.breaksPerStep));
  }

  newTower(): void {
    this.world.clear();
    this.slabs = [];
    this.blasts = [];
    buildTower(this.world, this.rng);
    this.collapse.restart();
    this.towerCount++;
    this.towerCells = this.world.solidCount;
    this.quietTimer = 0;
    if (this.ship.y < (TOWER_BASE_ROW + 2) * CELL) {
      this.ship.x = VIEW_W / 2;
      this.ship.y = 420;
    }
    this.events.push({ t: 'tower' });
  }

  step(input: Input): void {
    this.events.length = 0;
    this.frame++;
    if (input.reset) this.newTower();
    this.stepShip(input);
    this.stepBullets();
    this.stepBlasts();
    const fallen = this.collapse.step(this.world, T.budgets.collapseNodesPerStep);
    if (fallen) this.dropComponents(fallen);
    this.stepSlabs();
    this.stepDebris();

    if (this.havocTimer > 0 && --this.havocTimer === 0) this.havocChain = 0;
    // Toy loop: once the tower is all but gone and things have gone quiet, raise a new one.
    const quiet = this.slabs.length === 0 && this.havocTimer === 0;
    if (quiet && this.world.solidCount <= this.towerCells * 0.12) {
      if (++this.quietTimer >= 60) this.newTower();
    } else this.quietTimer = 0;
  }

  // ---------------------------------------------------------------- ship

  private stepShip(input: Input): void {
    const s = this.ship;
    const mx = Math.round(Math.max(-1, Math.min(1, input.mx)) * 127) / 127;
    const my = Math.round(Math.max(-1, Math.min(1, input.my)) * 127) / 127;
    if (s.iframes > 0) s.iframes--;
    if (s.fireCd > 0) s.fireCd--;
    if (s.smashCd > 0) s.smashCd--;
    s.vacuuming = input.vacuum && s.dashT === 0;

    // The Core is indestructible: anything that ends up inside it gives way.
    this.ramRect(s.x, s.y, T.ship.bodyHalf - 0.01, 99, 0, 0);

    if (input.smash && s.smashCd === 0) {
      const len = Math.hypot(mx, my);
      // OPEN: Smash goes where the stick points (straight up when idle), not only forward.
      if (len > 0.3) (s.dashX = mx / len), (s.dashY = my / len);
      else (s.dashX = 0), (s.dashY = -1);
      s.dashT = T.smash.dashFrames;
      s.smashCd = T.smash.cooldown;
      this.events.push({ t: 'smash', x: s.x, y: s.y });
    }

    let vx: number, vy: number;
    if (s.dashT > 0) {
      s.dashT--;
      vx = s.dashX * T.smash.dashSpeed;
      vy = s.dashY * T.smash.dashSpeed;
      const res = this.ramRect(s.x + vx, s.y + vy, T.smash.ramHalf, T.smash.ramPower, s.dashX * 3, s.dashY * 3);
      if (res.broke > 0 || res.blocked) {
        this.events.push({ t: 'ram', x: s.x + vx, y: s.y + vy, blocked: res.blocked && res.broke === 0, broke: res.broke });
      }
      // Only something squarely in the Core's path stops the dash; clipping armor with the edge of the swing does not.
      if (res.blocked && this.shipBlocked(s.x + vx, s.y + vy)) {
        s.dashT = 0;
        s.kx = -s.dashX * 2.5;
        s.ky = -s.dashY * 2.5;
        vx = vy = 0;
      }
    } else {
      const speed = T.ship.speed * (s.vacuuming ? T.ship.vacuumSlow : 1);
      vx = mx * speed + s.kx;
      vy = my * speed + s.ky;
    }
    s.kx *= 0.85;
    s.ky *= 0.85;
    if (Math.abs(s.kx) < 0.05) s.kx = 0;
    if (Math.abs(s.ky) < 0.05) s.ky = 0;
    this.moveShip(vx, vy);

    if (input.fire && s.fireCd === 0 && s.dashT === 0 && this.bulletCount + 2 <= MAX_BULLETS) {
      s.fireCd = T.ship.fireInterval;
      for (const ox of [-3, 3]) {
        this.bx[this.bulletCount] = s.x + ox;
        this.by[this.bulletCount] = s.y - 8;
        this.bulletCount++;
      }
      this.events.push({ t: 'shoot' });
    }
  }

  private shipBlocked(x: number, y: number): boolean {
    const h = T.ship.bodyHalf;
    const c0 = colOf(x - h), c1 = colOf(x + h - 0.01);
    const r0 = rowOf(y - h), r1 = rowOf(y + h - 0.01);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (this.world.solidAt(c, r)) return true;
    return false;
  }

  private moveShip(vx: number, vy: number): void {
    const s = this.ship;
    const h = T.ship.bodyHalf + 1;
    // Axis-separated, at most 1px per sub-step, so cells are properly solid.
    for (let rem = Math.abs(vx), sg = Math.sign(vx); rem > 0; rem -= 1) {
      const nx = Math.max(h, Math.min(VIEW_W - h, s.x + sg * Math.min(1, rem)));
      if (this.shipBlocked(nx, s.y)) {
        if (!this.slipCorner(nx, s.y, 0, 1)) break;
      } else s.x = nx;
    }
    for (let rem = Math.abs(vy), sg = Math.sign(vy); rem > 0; rem -= 1) {
      const ny = Math.max(h + 2, Math.min(VIEW_H - h - 2, s.y + sg * Math.min(1, rem)));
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
    const c0 = colOf(x - half), c1 = colOf(x + half);
    const r0 = rowOf(y - half), r1 = rowOf(y + half);
    for (let r = Math.max(0, r0); r <= Math.min(ROWS - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(COLS - 1, c1); c++) {
        const res = this.hitCell(r * COLS + c, power, Dmg.Ram, vx, vy);
        if (res === HIT_DESTROYED) broke++;
        else if (res === HIT_DAMAGED) blocked = true;
      }
    }
    for (const sl of this.slabs) {
      const lc0 = Math.max(0, c0 - sl.col), lc1 = Math.min(sl.w - 1, c1 - sl.col);
      if (lc0 > lc1) continue;
      const lr0 = Math.max(0, Math.floor((y - half - sl.y) / CELL));
      const lr1 = Math.min(sl.h - 1, Math.floor((y + half - sl.y) / CELL));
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
  private rattle(): void {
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
    this.addDebris(kind, this.ship.x, this.ship.y, Math.cos(a) * sp, Math.sin(a) * sp, val);
  }

  // ---------------------------------------------------------------- damage

  private hitCell(i: number, dmg: number, type: Dmg, vx: number, vy: number): number {
    const w = this.world;
    const m = w.mat[i];
    if (m === 0) return HIT_NONE;
    const x = cellX(i % COLS) + 4;
    const y = cellY((i / COLS) | 0) + 4;
    if (MATERIALS[m].ramOnly && type !== Dmg.Ram) {
      if (type === Dmg.Bullet) this.events.push({ t: 'clang', x, y });
      return HIT_IMMUNE;
    }
    if (dmg <= 0) return HIT_IMMUNE;
    if (dmg >= w.hp[i]) {
      w.remove(i);
      this.collapse.request();
      this.destroyed(m, x, y, vx, vy, type);
      return HIT_DESTROYED;
    }
    w.hp[i] -= dmg;
    w.touch(i);
    this.events.push({ t: 'crack', x, y, mat: m });
    return HIT_DAMAGED;
  }

  private hitSlabCell(s: Slab, li: number, dmg: number, type: Dmg, vx: number, vy: number): number {
    const m = s.mat[li];
    if (m === 0) return HIT_NONE;
    const x = cellX(s.col + (li % s.w)) + 4;
    const y = s.y + ((li / s.w) | 0) * CELL + 4;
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

  /** Damage whatever is at a pixel. */
  private hitAt(px: number, py: number, dmg: number, type: Dmg, vx: number, vy: number): number {
    const c = colOf(px), r = rowOf(py);
    if (this.world.solidAt(c, r)) return this.hitCell(r * COLS + c, dmg, type, vx, vy);
    for (const s of this.slabs) {
      const lc = c - s.col;
      if (lc < 0 || lc >= s.w || py < s.y) continue;
      const lr = Math.floor((py - s.y) / CELL);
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
    this.havocChain++;
    this.havocTimer = T.havoc.decayFrames;
    for (let k = 0; k < M.scrap; k++) this.scatter(Debris.Scrap, x, y, vx, vy, 1);
    for (let k = 0; k < M.cells; k++) this.scatter(Debris.Cell, x, y, vx, vy, 4);
    for (let k = 0; k < M.sparks; k++) this.scatter(Debris.Spark, x, y, vx, vy, 1);
    if (M.blast) {
      // Chained detonations wait out a short fuse so the chain visibly ripples.
      const timer = type === Dmg.Blast ? M.blast.fuse + this.rng.int(3) : 1;
      this.blasts.push({ x, y, radius: M.blast.radius, damage: M.blast.damage, timer });
    }
    this.events.push({ t: 'break', x, y, mat: m, dmg: type });
  }

  private scatter(kind: Debris, x: number, y: number, vx: number, vy: number, val: number): void {
    const a = this.rng.float() * Math.PI * 2;
    const sp = 0.2 + this.rng.float() * 1.1;
    this.addDebris(
      kind,
      x + this.rng.range(-3, 3), y + this.rng.range(-3, 3),
      vx * 0.35 + Math.cos(a) * sp, vy * 0.35 + Math.sin(a) * sp,
      val,
    );
  }

  private addDebris(kind: Debris, x: number, y: number, vx: number, vy: number, val: number): void {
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
    this.dlife[i] = T.vacuum.debrisLife + this.rng.int(60);
  }

  // ---------------------------------------------------------------- bullets

  private stepBullets(): void {
    const sp = T.ship.bulletSpeed;
    for (let i = this.bulletCount - 1; i >= 0; i--) {
      // Two samples per step so a bullet cannot skip through a fast-falling Slab.
      let hit = this.hitAt(this.bx[i], this.by[i] - sp / 2, T.ship.bulletDamage, Dmg.Bullet, 0, -1.5);
      if (hit === HIT_NONE) hit = this.hitAt(this.bx[i], this.by[i] - sp, T.ship.bulletDamage, Dmg.Bullet, 0, -1.5);
      this.by[i] -= sp;
      if (hit !== HIT_NONE || this.by[i] < -8) {
        const last = --this.bulletCount;
        this.bx[i] = this.bx[last];
        this.by[i] = this.by[last];
      }
    }
  }

  // ---------------------------------------------------------------- blasts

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
    const R = b.radius;
    const reach = R * CELL;
    const c0 = Math.max(0, colOf(b.x - reach)), c1 = Math.min(COLS - 1, colOf(b.x + reach));
    const r0 = Math.max(0, rowOf(b.y - reach)), r1 = Math.min(ROWS - 1, rowOf(b.y + reach));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const ex = cellX(c) + 4 - b.x, ey = cellY(r) + 4 - b.y;
        const d = Math.hypot(ex, ey) / CELL;
        if (d > R) continue;
        const dmg = Math.round(b.damage * (1 - d / (R + 1)));
        const inv = d > 0 ? 2 / (d * CELL) : 0;
        this.hitCell(r * COLS + c, dmg, Dmg.Blast, ex * inv, ey * inv);
      }
    }
    for (const s of this.slabs) {
      for (let li = 0; li < s.mat.length; li++) {
        if (s.mat[li] === 0) continue;
        const ex = cellX(s.col + (li % s.w)) + 4 - b.x;
        const ey = s.y + ((li / s.w) | 0) * CELL + 4 - b.y;
        const d = Math.hypot(ex, ey) / CELL;
        if (d > R) continue;
        const inv = d > 0 ? 2 / (d * CELL) : 0;
        this.hitSlabCell(s, li, Math.round(b.damage * (1 - d / (R + 1))), Dmg.Blast, ex * inv, ey * inv);
      }
    }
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
    // OPEN: your own demolition blasts shove the ship but do not Rattle it.
    const sx = this.ship.x - b.x, sy = this.ship.y - b.y;
    const sd = Math.hypot(sx, sy);
    if (sd < reach + 8 && sd > 0.01) {
      const f = (1 - sd / (reach + 8)) * 4;
      this.ship.kx += (sx / sd) * f;
      this.ship.ky += (sy / sd) * f;
    }
    this.events.push({ t: 'blast', x: b.x, y: b.y, radius: R });
  }

  // ---------------------------------------------------------------- slabs

  private dropComponents(comps: Int32Array[]): void {
    for (const cells of comps) {
      if (cells.length === 1) {
        this.hitCell(cells[0], 99, Dmg.Ram, 0, 0.5); // crumbs just crumble
        continue;
      }
      const s = liftSlab(this.world, cells, T.slab.hangFrames);
      this.slabs.push(s);
      this.events.push({ t: 'slabSpawn', x: cellX(s.col) + s.w * 4, y: s.y + s.h * 4, mass: s.mass });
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
      if (s.hang > 0) {
        s.hang--;
      } else {
        s.vy = Math.min(s.vy + T.slab.gravity, T.slab.maxSpeed);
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
      if (s.mass <= 0 || s.y > VIEW_H) continue;
      for (const p of s.broken ? splitSlab(s) : [s]) {
        if (p.resting && this.slabBlocked(p, p.y + 1)) this.settle(p);
        else {
          p.resting = false;
          next.push(p);
        }
      }
    }
    this.slabs = next;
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
    this.events.push({ t: 'slabImpact', x: cellX(s.col) + s.w * 4, y: s.y + (maxLr + 1) * CELL, mass, speed: v });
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

  /** Slab cells that touch the Core shatter around it; a falling Slab also Rattles the ship. */
  private crushShip(s: Slab): void {
    const sh = this.ship;
    const h = T.ship.bodyHalf;
    const lc0 = Math.max(0, colOf(sh.x - h) - s.col), lc1 = Math.min(s.w - 1, colOf(sh.x + h) - s.col);
    if (lc0 > lc1) return;
    const lr0 = Math.max(0, Math.floor((sh.y - h - s.y) / CELL));
    const lr1 = Math.min(s.h - 1, Math.floor((sh.y + h - s.y) / CELL));
    let touched = false;
    const mass = s.mass;
    for (let lr = lr0; lr <= lr1; lr++) {
      for (let lc = lc0; lc <= lc1; lc++) {
        if (this.hitSlabCell(s, lr * s.w + lc, 99, Dmg.Crush, 0, 0) === HIT_DESTROYED) touched = true;
      }
    }
    if (touched && s.hang === 0 && s.vy > 0.5 && sh.dashT === 0 && mass >= T.slab.rattleMass) this.rattle();
  }

  // ---------------------------------------------------------------- debris + vacuum

  private stepDebris(): void {
    const s = this.ship;
    const V = T.vacuum;
    for (let i = this.debrisCount - 1; i >= 0; i--) {
      let x = this.dx[i], y = this.dy[i];
      let vx = this.dvx[i] * 0.96, vy = this.dvy[i] * 0.96 + 0.004;
      const ex = s.x - x, ey = s.y - y;
      const d = Math.hypot(ex, ey);
      let collected = false;
      if (d < V.passiveRadius) {
        // Inside the Core's pickup radius: reel it straight in.
        if (d < V.collectRadius) collected = true;
        else {
          x += (ex / d) * 2.5;
          y += (ey / d) * 2.5;
          vx *= 0.5;
          vy *= 0.5;
        }
      } else if (s.vacuuming && d < V.range && ey / d >= CONE_COS) {
        // In the forward cone: pull harder the closer it gets.
        const a = 0.1 + 0.5 * (1 - d / V.range);
        vx = vx * 0.9 + (ex / d) * a;
        vy = vy * 0.9 + (ey / d) * a;
      }
      if (collected) this.collect(this.dkind[i] as Debris, this.dval[i]);
      else {
        x += vx;
        y += vy;
        this.dx[i] = x;
        this.dy[i] = y;
        this.dvx[i] = vx;
        this.dvy[i] = vy;
      }
      if (collected || --this.dlife[i] <= 0 || y > VIEW_H + 8 || y < -40 || x < WORLD_X0 - 8 || x > VIEW_W + 8) {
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
    if (kind === Debris.Scrap) {
      const room = T.cargo.maxScrap - this.scrap;
      this.scrap += Math.min(room, val);
      this.tonnage += val * this.havoc; // overflow still scores
    } else if (kind === Debris.Cell) {
      this.meter = Math.min(T.cargo.meterMax, this.meter + val);
      this.tonnage += val * this.havoc;
    } else {
      this.tonnage += val * this.havoc;
    }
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
    mix(this.ship.x * 256);
    mix(this.ship.y * 256);
    mix(this.bulletCount);
    for (let i = 0; i < this.debrisCount; i++) (mix(this.dx[i] * 64), mix(this.dy[i] * 64));
    for (const s of this.slabs) (mix(s.y * 64), mix(s.mass));
    mix(this.tonnage);
    mix(this.scrap);
    mix(this.meter);
    mix(this.rng.state);
    return h >>> 0;
  }
}
