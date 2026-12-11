import data from '../data/enemies.json';
import { BAY, BOSSCORE, GRAB, MATERIALS, SHIELDGEN, TURRET, VENT } from './materials';
import { dropPickup, hazardHit, nearestGraft, onKill, rollCache, yankGraft } from './grafts';
import type { Sim } from './sim';
import { Debris, T } from './sim';
import { CELL, cellX, colOf, COLS, TOP, VIEW_H, VIEW_W } from './world';

export interface EnemyDef {
  id: string;
  behavior: 'drone' | 'rammer' | 'bomb' | 'claw';
  hp: number;
  radius: number;
  speed: number;
  fireInterval?: number;
  scrap: number;
  cellChance: number;
  tonnage: number;
  blast?: { radius: number; damage: number };
}
export const ENEMY_DEFS = data as EnemyDef[];

export interface Enemy {
  def: EnemyDef;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  /** Age in frames. */
  t: number;
  /** Spawn x (drones weave around it). */
  x0: number;
  /** Per-enemy phase so a formation does not move as one. */
  a: number;
  state: number;
  /** True while winding up an attack: the renderer flashes it. */
  warn: boolean;
}

export function spawnEnemy(sim: Sim, id: string, x: number, y: number, a = 0): Enemy {
  const def = ENEMY_DEFS.find((d) => d.id === id)!;
  const hp = Math.ceil(def.hp * Math.pow(T.enemy.hpPerThreat, sim.threat));
  const e: Enemy = { def, x, y, vx: 0, vy: 0, hp, t: 0, x0: x, a, state: 0, warn: false };
  sim.enemies.push(e);
  return e;
}

export function damageEnemy(sim: Sim, e: Enemy, dmg: number): void {
  if (e.hp <= 0) return;
  e.hp -= dmg;
  if (e.hp > 0) {
    sim.events.push({ t: 'enemyHit', x: e.x, y: e.y });
    return;
  }
  sim.tonnage += e.def.tonnage * sim.havoc;
  sim.bumpHavoc();
  onKill(sim);
  for (let k = 0; k < e.def.scrap; k++) sim.scatter(Debris.Scrap, e.x, e.y, 0, 0, 1);
  if (sim.rng.chance(e.def.cellChance)) sim.scatter(Debris.Cell, e.x, e.y, 0, 0, 4);
  sim.events.push({ t: 'enemyDie', x: e.x, y: e.y });
}

/** One aimed, telegraphed shot (or a small fan) from a point toward the ship. */
export function fireAimed(sim: Sim, x: number, y: number, fan = 1): boolean {
  const dx = sim.ship.x - x, dy = sim.ship.y - y;
  const d = Math.hypot(dx, dy);
  if (d < 12) return false;
  const base = Math.atan2(dy, dx);
  const sp = T.enemy.bulletSpeed;
  for (let k = 0; k < fan; k++) {
    const a = base + (k - (fan - 1) / 2) * 0.28;
    sim.addEnemyBullet(x, y, Math.cos(a) * sp, Math.sin(a) * sp);
  }
  sim.events.push({ t: 'enemyShoot', x, y });
  return true;
}

export function stepEnemies(sim: Sim): void {
  const s = sim.ship;
  for (const e of sim.enemies) {
    if (e.hp <= 0) continue;
    e.t++;
    e.warn = false;
    const d = e.def;
    switch (d.behavior) {
      case 'drone': {
        e.y += d.speed;
        e.x = e.x0 + Math.sin(e.t / 45 + e.a) * 26;
        const fi = d.fireInterval!;
        const ph = (e.t + Math.floor(e.a * 40)) % fi;
        if (e.y > 16 && e.y < 320) {
          e.warn = ph > fi - 26;
          if (ph === fi - 1) fireAimed(sim, e.x, e.y + 3);
        }
        break;
      }
      case 'rammer': {
        if (e.state === 0) {
          e.y += 1.6;
          if (e.y >= 46 + e.a * 18) (e.state = 1), (e.t = 0);
        } else if (e.state === 1) {
          // Hover and telegraph, then lock a heading.
          e.warn = true;
          e.x += Math.sign(s.x - e.x) * 0.5;
          if (e.t >= 50) {
            const dx = s.x - e.x, dy = s.y - e.y;
            const len = Math.hypot(dx, dy) || 1;
            e.vx = (dx / len) * d.speed;
            e.vy = (dy / len) * d.speed;
            e.state = 2;
            sim.events.push({ t: 'charge', x: e.x, y: e.y });
          }
        } else {
          e.x += e.vx;
          e.y += e.vy;
        }
        break;
      }
      case 'bomb': {
        e.y += d.speed;
        e.x += Math.sign(s.x - e.x) * 0.22;
        const near = Math.hypot(s.x - e.x, s.y - e.y) < 15;
        const inCell = e.t > 40 && sim.world.solidAt(colOf(e.x), sim.world.rowOf(e.y + 4));
        if (near || inCell || e.y > VIEW_H - 46) {
          e.hp = 0;
          sim.addBlast(e.x, e.y, d.blast!.radius, d.blast!.damage, 1, false, true);
        }
        e.warn = e.y > VIEW_H - 110 || Math.hypot(s.x - e.x, s.y - e.y) < 50;
        continue;
      }
      case 'claw': {
        // A magnetic grab on a cable: it homes in and tears a graft off whole.
        const dx = s.x - e.x, dy = s.y - e.y;
        const len = Math.hypot(dx, dy) || 1;
        e.vx += ((dx / len) * d.speed - e.vx) * 0.06;
        e.vy += ((dy / len) * d.speed - e.vy) * 0.06;
        e.x += e.vx;
        e.y += e.vy;
        e.warn = len < 46;
        if (e.t > T.enemy.clawFrames) e.hp = 0;
        else if (len < 9 && s.iframes === 0 && s.dashT === 0) {
          const slot = nearestGraft(sim, e.x, e.y);
          if (slot >= 0) yankGraft(sim, slot);
          else sim.rattle();
          e.hp = 0;
          sim.events.push({ t: 'enemyDie', x: e.x, y: e.y });
        }
        continue;
      }
    }
    // Body contact: it hurts you and wrecks itself.
    if (hazardHit(sim, e.x, e.y, d.radius)) {
      e.hp = 0;
      sim.events.push({ t: 'enemyDie', x: e.x, y: e.y });
    }
  }
  sim.enemies = sim.enemies.filter((e) => e.hp > 0 && e.y < VIEW_H + 20 && e.y > -80 && e.x > -30 && e.x < VIEW_W + 30);
}

const gunPeriod = (sim: Sim): number => (sim.boss?.entered ? sim.boss.def.phases[sim.boss.phase].gunPeriod : T.enemy.turretPeriod);

/** Frames until the slag vent in this column drips (biome vents only; a boss's vents fire as a wave). */
export function ventLeft(sim: Sim, col: number): number {
  const period = T.enemy.ventPeriod;
  return period - 1 - ((sim.frame + col * 37) % period);
}

/** Frames until the magnetic grab in this column launches a claw, or -1 when it is idle. */
export function grabLeft(sim: Sim, col: number): number {
  const b = sim.boss;
  const period = b?.locked && !b.dying ? b.def.phases[b.phase].grabPeriod : 0;
  return period ? period - 1 - ((sim.frame + col * 19) % period) : -1;
}

/** Frames until the turret in this column fires. */
export function turretLeft(sim: Sim, col: number): number {
  const period = gunPeriod(sim);
  return period - 1 - ((sim.frame + col * 53) % period);
}

/**
 * Occupants are cells with a behaviour (turrets, bomb bays, shield generators, the boss core).
 * They keep no state of their own: each acts on a cycle derived from the frame and its column,
 * so destroying the cell is all it takes to stop it.
 */
export function stepOccupants(sim: Sim): void {
  const w = sim.world;
  const boss = sim.boss;
  let gens = 0, coreHp = 0, coreN = 0, cx = 0, cy = 0;
  for (let r = TOP; r < TOP + VIEW_H / CELL; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      const m = w.mat[i];
      if (m === 0 || !MATERIALS[m].behavior) continue;
      const x = cellX(c) + 4, y = w.cellY(r) + 4;
      if (m === TURRET) {
        const left = turretLeft(sim, c);
        if (left === T.enemy.turretWarn) sim.events.push({ t: 'telegraph', x, y });
        if (left !== 0) continue;
        // The muzzle must be clear: a turret buried in its own structure cannot fire until dug out.
        const dx = sim.ship.x - x, dy = sim.ship.y - y;
        const len = Math.hypot(dx, dy) || 1;
        const mx = x + (dx / len) * 7, my = y + (dy / len) * 7;
        if (w.solidAt(colOf(mx), w.rowOf(my))) continue;
        fireAimed(sim, mx, my, boss && boss.phase === 2 ? 3 : 1);
      } else if (m === BAY && boss?.locked && !boss.dying) {
        if (w.mat[i + COLS] === BAY) continue; // only the mouth of the bay launches
        const period = boss.def.phases[boss.phase].bayPeriod;
        if (!period || (sim.frame + c * 61) % period !== 0 || w.solidAt(c, r + 1)) continue;
        const b = sim.spawn('bomb', x, y + 9);
        b.a = c;
        sim.events.push({ t: 'launch', x, y });
      } else if (m === VENT) {
        if (boss?.entered) {
          // Smelter-Eye: every surviving vent pours when the wave drops, except those over the safe gap.
          if (boss.waveT === 1 && Math.abs(x - boss.waveGap) > 24) sim.addEnemyBullet(x, y + 6, 0, T.enemy.slagSpeed);
          continue;
        }
        const left = ventLeft(sim, c);
        if (left === T.enemy.ventWarn && y > 0) sim.events.push({ t: 'telegraph', x, y });
        if (left === 0 && y > 0 && !w.solidAt(c, r + 1)) {
          sim.addEnemyBullet(x, y + 6, 0, T.enemy.slagSpeed);
          sim.events.push({ t: 'enemyShoot', x, y });
        }
      } else if (m === GRAB) {
        if (w.mat[i + 1] === GRAB) continue; // one claw per pair
        const left = grabLeft(sim, c);
        if (left === T.enemy.grabWarn) sim.events.push({ t: 'telegraph', x, y });
        if (left === 0) {
          sim.spawn('claw', x, y + 9);
          sim.events.push({ t: 'launch', x, y });
        }
      } else if (m === SHIELDGEN) gens++;
      else if (m === BOSSCORE) {
        coreHp += w.hp[i];
        coreN++;
        cx += x;
        cy += y;
      }
    }
  }
  if (boss) {
    boss.gens = gens;
    boss.coreHp = coreHp;
    boss.coreCells = coreN;
    if (coreN) (boss.cx = cx / coreN), (boss.cy = cy / coreN);
    if (coreHp > boss.coreMax) boss.coreMax = coreHp;
  }
}

export function stepBoss(sim: Sim): void {
  const b = sim.boss;
  if (!b || !b.entered) return;
  if (!b.dying) {
    const phase = b.gens > 0 ? 0 : b.coreHp > b.coreMax / 2 ? 1 : 2;
    if (phase !== b.phase) {
      b.phase = phase;
      sim.events.push({ t: 'bossPhase', phase });
    }
    const p = b.def.phases[b.phase];
    if (b.waveT > 0) b.waveT--;
    if (b.locked && p.wavePeriod && sim.frame % p.wavePeriod === 0) {
      // Slag wave: the vents glow, and the dark stretch is where to stand.
      b.waveT = 56;
      b.waveGap = sim.rng.range(30, VIEW_W - 30);
      sim.events.push({ t: 'wave' });
    }
    if (b.locked && p.burstPeriod && sim.frame % p.burstPeriod === 0) {
      const n = p.burstCount ?? 8;
      const rot = sim.rng.float() * Math.PI;
      for (let k = 0; k < n; k++) {
        const a = rot + (k / n) * Math.PI * 2;
        sim.addEnemyBullet(b.cx, b.cy, Math.cos(a) * 1.2, Math.sin(a) * 1.2);
      }
      sim.events.push({ t: 'enemyShoot', x: b.cx, y: b.cy });
    }
    if (b.coreCells === 0) {
      // Core gone: nothing holds the hull together any more. Chain detonations, then it all falls.
      b.dying = 1;
      sim.bossKills++;
      sim.tonnage += 2000 * sim.havoc;
      sim.enemies.forEach((e) => (e.def.behavior === 'bomb' || e.def.behavior === 'claw') && (e.hp = 0));
      b.waveT = 0;
      sim.enemyBulletCount = 0;
      const w = sim.world;
      const cells: number[] = [];
      for (let r = Math.max(0, b.bottomRow - b.h + 1); r <= b.bottomRow; r++) {
        for (let c = 0; c < COLS; c++) if (w.mat[r * COLS + c]) cells.push(r * COLS + c);
      }
      for (let k = 0; k < 16 && cells.length; k++) {
        const i = cells[sim.rng.int(cells.length)];
        sim.addBlast(cellX(i % COLS) + 4, w.cellY((i / COLS) | 0) + 4, 2 + sim.rng.int(2), 6, 4 + k * 6, true);
      }
      sim.events.push({ t: 'bossDie', x: b.cx, y: b.cy });
    }
    return;
  }
  b.dying++;
  if (b.dying === 120) {
    const first = !sim.bossesBeaten.includes(b.def.id);
    if (first) sim.bossesBeaten.push(b.def.id);
    b.firstKill = first;
    const group = ++sim.groupSeq;
    b.cacheGroup = group;
    rollCache(sim, b.def, first).forEach((g, k) => dropPickup(sim, b.cx + (k - 1) * 46, b.cy + 40, g, T.graft.cacheFrames, group));
    sim.events.push({ t: 'cache' });
  } else if (b.dying > 120 && !sim.swap && !sim.pickups.some((p) => p.group === b.cacheGroup)) {
    b.done = true;
  }
}

export function stepEnemyBullets(sim: Sim): void {
  const w = sim.world;
  for (let i = sim.enemyBulletCount - 1; i >= 0; i--) {
    const x = (sim.ebx[i] += sim.evx[i]);
    const y = (sim.eby[i] += sim.evy[i]);
    if (
      x < -6 || x > VIEW_W + 6 || y < -6 || y > VIEW_H + 6 ||
      (sim.evy[i] < T.enemy.slagSpeed && w.solidAt(colOf(x), w.rowOf(y))) || hazardHit(sim, x, y, 1.5, 1, true)
    ) {
      const last = --sim.enemyBulletCount;
      sim.ebx[i] = sim.ebx[last];
      sim.eby[i] = sim.eby[last];
      sim.evx[i] = sim.evx[last];
      sim.evy[i] = sim.evy[last];
    }
  }
}

/** Player damage against anything in a circle (blasts, Smash). */
export function hurtEnemiesIn(sim: Sim, x: number, y: number, r: number, dmg: number): void {
  for (const e of sim.enemies) {
    if (Math.hypot(e.x - x, e.y - y) < r + e.def.radius) damageEnemy(sim, e, dmg);
  }
}
