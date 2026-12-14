import data from '../data/enemies.json';
import { ARMOR, BAY, BOSSCORE, BULKHEAD, GIRDER, GRAB, HULLBLOCK, MATERIALS, NEST, SHIELDGEN, SHUTTER, TURRET, VENT } from './materials';
import { dropPickup, hazardHit, nearestGraft, onKill, orbitBlock, rollCache, rollSite, SLOTS, yankGraft } from './grafts';
import type { Sim } from './sim';
import { Debris, T } from './sim';
import { breakaway, nextTactic, stepTactics } from './tactics';
import { CELL, cellX, colOf, COLS, ROWS, TOP, VIEW_H, VIEW_W } from './world';

export interface EnemyDef {
  id: string;
  behavior: 'drone' | 'rammer' | 'bomb' | 'claw' | 'mite' | 'sapper' | 'orbiter' | 'bounty' | 'mine' | 'heart';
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
  /** Orbiters: where on the ring it started. */
  a0: number;
  /** True while winding up an attack: the renderer flashes it. */
  warn: boolean;
  /** Tougher, fires a fan, drops a Relic. */
  elite?: boolean;
  /** Bounty targets: full hit points, for the bar and for getting angry at half. */
  max?: number;
}

/** Past the cap, Threat stops making things tougher and starts sending more of them instead. */
export const hpThreat = (sim: Sim): number => Math.min(sim.threat, T.boss.hpThreatCap);
export const overThreat = (sim: Sim): number => Math.max(0, sim.threat - T.boss.hpThreatCap);

export function spawnEnemy(sim: Sim, id: string, x: number, y: number, a = 0): Enemy {
  const def = ENEMY_DEFS.find((d) => d.id === id)!;
  const hp = Math.ceil(def.hp * Math.pow(T.enemy.hpPerThreat, hpThreat(sim)));
  const e: Enemy = { def, x, y, vx: 0, vy: 0, hp, t: 0, x0: x, a, a0: a, state: 0, warn: false };
  sim.enemies.push(e);
  return e;
}

export function makeElite(e: Enemy): Enemy {
  e.elite = true;
  e.hp *= T.enemy.eliteHp;
  return e;
}

/** Reactor Heart shutters open on a shared cycle; closed, nothing gets through them. */
export const shutterOpen = (sim: Sim): boolean => sim.frame % T.enemy.shutterPeriod < T.enemy.shutterOpen;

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
  if (e.elite) sim.scatter(Debris.Relic, e.x, e.y, 0, 0, 1);
  if (e.def.behavior === 'bounty') {
    // A bounty carries real kit: three grafts and a Relic fall out of the wreck.
    sim.scatter(Debris.Relic, e.x, e.y, 0, 0, 1);
    for (let k = -1; k <= 1; k++) dropPickup(sim, Math.max(30, Math.min(VIEW_W - 30, e.x + k * 44)), e.y + 16, rollSite(sim), T.graft.cacheFrames);
    sim.events.push({ t: 'bountyDie', x: e.x, y: e.y });
  }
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
    if (d.behavior === 'bounty') {
      stepBounty(sim, e);
      continue;
    }
    if (d.behavior === 'heart') {
      // A boss core flying loose: it roams under its hull and never comes down to ram.
      const b = sim.boss;
      if (e.t % 90 === 1) {
        const top = b ? sim.world.cellY(b.bottomRow + 1) + 26 : 80;
        e.x0 = Math.max(30, Math.min(VIEW_W - 30, s.x + sim.rng.range(-90, 90)));
        e.a0 = sim.rng.range(top, Math.max(top + 10, 250));
      }
      e.x += Math.max(-d.speed, Math.min(d.speed, (e.x0 - e.x) * 0.05));
      e.y += Math.max(-d.speed, Math.min(d.speed, (e.a0 - e.y) * 0.05));
      hazardHit(sim, e.x, e.y, d.radius);
      continue;
    }
    if (d.behavior === 'mine') {
      // Drifts to its spot and sits there. Shoot it and it is gone; leave it and it bursts into a ring.
      e.x += Math.max(-d.speed, Math.min(d.speed, (e.x0 - e.x) * 0.06));
      e.y += Math.max(-d.speed, Math.min(d.speed, (e.a0 - e.y) * 0.06));
      e.warn = e.t > T.boss.mineFuse - 70;
      if (e.t >= T.boss.mineFuse) {
        e.hp = 0;
        for (let k = 0; k < 8; k++) sim.addEnemyBullet(e.x, e.y, Math.cos((k / 8) * Math.PI * 2 + 0.39) * 1.1, Math.sin((k / 8) * Math.PI * 2 + 0.39) * 1.1);
        sim.events.push({ t: 'enemyDie', x: e.x, y: e.y });
        continue;
      }
    }
    switch (d.behavior) {
      case 'drone': {
        e.y += d.speed;
        e.x = e.x0 + Math.sin(e.t / 45 + e.a) * 26;
        const fi = d.fireInterval!;
        const ph = (e.t + Math.floor(e.a * 40)) % fi;
        if (e.y > 16 && e.y < 320) {
          e.warn = ph > fi - 26;
          if (ph === fi - 1) fireAimed(sim, e.x, e.y + 3, e.elite ? 3 : 1);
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
      case 'mite': {
        // Hive vermin: slow, fragile, and it does not stop coming.
        const dx = s.x - e.x, dy = s.y - e.y;
        const len = Math.hypot(dx, dy) || 1;
        e.vx += ((dx / len) * d.speed - e.vx) * 0.05;
        e.vy += ((dy / len) * d.speed - e.vy) * 0.05;
        e.x += e.vx;
        e.y += e.vy;
        if (e.t > 720) e.hp = 0;
        break;
      }
      case 'sapper': {
        if (e.state >= 10) {
          // Latched on: it rides the graft and pries it loose unless it is Smashed off.
          const slot = e.state - 10;
          if (!s.grafts[slot]) {
            e.hp = 0;
            sim.events.push({ t: 'enemyDie', x: e.x, y: e.y });
            continue;
          }
          e.x = s.x + SLOTS[slot].ox * 1.25;
          e.y = s.y + SLOTS[slot].oy * 1.25;
          e.warn = true;
          if (e.t >= T.enemy.sapperFrames) {
            yankGraft(sim, slot);
            e.hp = 0;
            sim.events.push({ t: 'enemyDie', x: e.x, y: e.y });
          }
          continue;
        }
        const dx = s.x - e.x, dy = s.y - e.y;
        const len = Math.hypot(dx, dy) || 1;
        e.vx += ((dx / len) * d.speed - e.vx) * 0.07;
        e.vy += ((dy / len) * d.speed - e.vy) * 0.07;
        e.x += e.vx;
        e.y += e.vy;
        e.warn = len < 50;
        if (e.t > 900) e.hp = 0;
        else if (len < 12 && s.iframes === 0 && s.dashT === 0 && sim.rampage === 0) {
          const slot = nearestGraft(sim, e.x, e.y);
          if (slot < 0) break; // Bare Core: nothing to pry, so it just rams
          e.state = 10 + slot;
          e.t = 0;
          sim.events.push({ t: 'latch', x: e.x, y: e.y });
        }
        continue;
      }
      case 'orbiter': {
        // One bead of a ring turning around a boss core: it soaks shots meant for the core.
        const b = sim.boss;
        if (!b || b.dying) {
          e.hp = 0;
          sim.events.push({ t: 'enemyDie', x: e.x, y: e.y });
          continue;
        }
        e.a += d.speed * e.vx;
        e.x = b.cx + Math.cos(e.a) * e.x0;
        e.y = b.cy + Math.sin(e.a) * e.x0 * 0.8;
        const fi = 260;
        const ph = (e.t + Math.floor(e.a0 * 41)) % fi;
        if (b.locked && e.y > b.cy) {
          e.warn = ph > fi - 26;
          if (ph === fi - 1) fireAimed(sim, e.x, e.y + 3);
        }
        break;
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

/**
 * A bounty target does not fly past: it holds the top half of the screen, shadows the ship and
 * works through three attacks (a wide aimed fan, a ring, a rapid burst). Below half health it moves
 * and fires faster; a rogue drone calls escorts, a renegade pilot makes low strafing passes.
 * x0/a0 hold where it is heading, vx counts the shots left in a burst.
 */
function stepBounty(sim: Sim, e: Enemy): void {
  const d = e.def, s = sim.ship;
  const angry = e.hp < (e.max ?? e.hp) / 2;
  if (e.t === 1 || e.t % (angry ? 44 : 70) === 0) {
    const low = angry && d.id === 'renegade' && sim.rng.chance(0.35);
    e.x0 = Math.max(24, Math.min(VIEW_W - 24, s.x + sim.rng.range(-70, 70)));
    e.a0 = low ? sim.rng.range(190, 250) : sim.rng.range(62, 150);
  }
  const sp = d.speed * (angry ? 1.35 : 1);
  e.x += Math.max(-sp, Math.min(sp, (e.x0 - e.x) * 0.08));
  e.y += Math.max(-sp, Math.min(sp, (e.a0 - e.y) * 0.08));
  const cycle = Math.max(60, Math.round(hasten(sim, d.fireInterval) * (angry ? 0.72 : 1)));
  const ph = e.t % cycle;
  e.warn = ph > cycle - 26;
  if (e.y > 20 && ph === cycle - 1) {
    const pat = e.state++ % 3;
    if (pat === 0) fireAimed(sim, e.x, e.y + 6, angry ? 7 : 5);
    else if (pat === 1) radial(sim, e.x, e.y, angry ? 16 : 12, T.enemy.bulletSpeed);
    else e.vx = angry ? 6 : 4;
    // Past the Threat cap a bounty never fights alone.
    const over = overThreat(sim);
    if (over > 0 && e.state % 2 === 1) for (let k = 0; k < Math.min(4, 1 + (over >> 1)); k++) sim.spawn('drone', sim.rng.range(20, 250), -12 - k * 10, k * 0.4);
    if (angry && d.id === 'rogue' && e.state % 2 === 0) for (const k of [-1, 1]) sim.spawn('drone', Math.max(14, Math.min(256, e.x + k * 30)), e.y - 6, k);
  }
  if (e.vx > 0 && e.t % 9 === 0) (fireAimed(sim, e.x, e.y + 6, 2), e.vx--);
  // Flying into it hurts you, not it.
  hazardHit(sim, e.x, e.y, d.radius);
}

/** Summon a bounty target above the screen. Its hit points scale with Threat like a boss core's. */
export function spawnBounty(sim: Sim, id: 'rogue' | 'renegade'): Enemy {
  const e = spawnEnemy(sim, id, VIEW_W / 2, -24);
  e.hp = e.max = Math.round(e.def.hp * Math.pow(T.boss.bountyHpPerThreat, hpThreat(sim)));
  e.a0 = 90;
  return e;
}

/** Bosses work faster as Threat climbs: every period in their phase table shrinks, down to a floor. */
export const hasten = (sim: Sim, period: number | undefined): number =>
  period ? Math.max(16, Math.round(period * Math.max(T.boss.rateMin, Math.pow(T.boss.ratePerThreat, sim.threat)))) : 0;
const gunPeriod = (sim: Sim): number => (sim.boss?.entered ? hasten(sim, sim.boss.def.phases[sim.boss.phase].gunPeriod) : T.enemy.turretPeriod);

/** Frames until the slag vent in this column drips (biome vents only; a boss's vents fire as a wave). */
export function ventLeft(sim: Sim, col: number): number {
  const period = T.enemy.ventPeriod;
  return period - 1 - ((sim.frame + col * 37) % period);
}

/** Frames until the magnetic grab in this column launches a claw, or -1 when it is idle. */
export function grabLeft(sim: Sim, col: number): number {
  const b = sim.boss;
  const period = b?.locked && !b.dying ? hasten(sim, b.def.phases[b.phase].grabPeriod) : 0;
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
  let gens = 0, coreHp = 0, coreN = 0, cx = 0, cy = 0, mites = -1, vents = 0;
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
        const period = hasten(sim, boss.def.phases[boss.phase].bayPeriod);
        if (!period || (sim.frame + c * 61) % period !== 0 || w.solidAt(c, r + 1)) continue;
        const b = sim.spawn('bomb', x, y + 9);
        b.a = c;
        sim.events.push({ t: 'launch', x, y });
      } else if (m === VENT) {
        vents++;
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
      } else if (m === NEST) {
        if (boss?.def.nestShield) gens++;
        const period = (boss?.locked && !boss.dying && hasten(sim, boss.def.phases[boss.phase].nestPeriod)) || T.enemy.nestPeriod;
        if ((sim.frame + c * 43) % period !== 0 || y < 8) continue;
        if (mites < 0) mites = sim.enemies.reduce((n, e) => n + (e.def.behavior === 'mite' ? 1 : 0), 0);
        if (mites >= T.enemy.miteCap) continue;
        mites++;
        sim.spawn('mite', x, y + 6);
        sim.events.push({ t: 'launch', x, y });
      } else if (m === SHUTTER) {
        if (boss?.def.shutterShield) gens++;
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
    boss.vents = vents;
    if (coreN) (boss.cx = cx / coreN), (boss.cy = cy / coreN);
    const e = boss.loose;
    if (e) {
      // The core is flying: its hit points are the loose core's.
      boss.coreCells = e.hp > 0 ? 1 : 0;
      boss.coreHp = Math.max(0, e.hp) / boss.tough;
      if (e.hp > 0) (boss.cx = e.x), (boss.cy = e.y);
    }
    if (coreHp > boss.coreMax) boss.coreMax = coreHp;
  }
}

/** Bulkhead thickens with Threat, up to a cap. */
export const keelHp = (sim: Sim): number =>
  Math.min(T.enemy.bulkheadMaxHp, Math.round(MATERIALS[BULKHEAD].hp * Math.pow(T.enemy.bulkheadPerThreat, hpThreat(sim))));

/** Columns of the two wing slots (left, right), and of the centre block the core sits in. */
const WING_W = 6, SLOT_L = 7, SLOT_R = 21, BLOCK_L = 13, BLOCK_R = 20;
/** A wing's payload, outer edge on the left: a = the shield thing (buried), b and c = attack points on the leading edge. */
const PAYLOAD = ['HHPPHH', 'HPPPPH', 'HPPPPA', 'HPaPPA', 'KPPPPK', 'KbPKcK'];
const SHIELDS = ['shieldgen', 'nest', 'shutter'];

/**
 * Lower a reinforcement wing into the emptier side slot. It rides a boom that reaches up out of
 * sight (cut the boom and the wing drops), and carries the boss's kit: something that re-shields
 * the core, and two fresh attack points.
 */
export function launchWing(sim: Sim): void {
  const b = sim.boss!;
  const w = sim.world;
  const left = (c0: number): number => {
    let n = 0;
    for (let r = b.coreRow - 2; r <= b.coreRow + 3; r++) for (let c = c0; c < c0 + WING_W; c++) if (w.solidAt(c, r)) n++;
    return n;
  };
  const l = left(SLOT_L), r = left(SLOT_R);
  const side = l < r ? -1 : r < l ? 1 : -b.side;
  b.side = side;
  b.reserve--;
  b.rush = false;
  b.wingKind = b.wingPlan.length ? b.wingPlan[b.wingsSent++ % b.wingPlan.length] : 'battery';
  const h = b.coreRow + 4;
  const mat = new Uint8Array(WING_W * h), hp = new Uint8Array(WING_W * h);
  const id = (name: string) => MATERIALS.findIndex((m) => m.id === name);
  const skin = id(b.def.body ?? 'plating');
  const keel = keelHp(sim);
  let mass = 0;
  const put = (c: number, row: number, m: number) => {
    const li = row * WING_W + (side < 0 ? c : WING_W - 1 - c);
    mat[li] = m;
    hp[li] = m === BULKHEAD ? keel : MATERIALS[m].hp;
    mass++;
  };
  for (let row = 0; row < h - PAYLOAD.length; row++) {
    if (row % 4 === 2) for (let c = 1; c < 5; c++) put(c, row, HULLBLOCK);
    else (put(2, row, GIRDER), put(3, row, GIRDER));
  }
  PAYLOAD.forEach((line, k) => {
    for (let c = 0; c < WING_W; c++) {
      const ch = line[c];
      // A wing never carries a new shield: where the generator sat there is armor now, or a third gun on a battery wing.
      const part = b.def.kit[ch === 'a' ? 0 : ch === 'b' ? 1 : 2];
      const gun = SHIELDS.includes(part) ? (b.wingKind === 'battery' && ch === 'a' ? id(b.def.kit[2]) : ARMOR) : id(part);
      const m = ch === 'H' ? HULLBLOCK : ch === 'P' ? skin : ch === 'A' ? ARMOR : ch === 'K' ? BULKHEAD : gun;
      put(c, h - PAYLOAD.length + k, m);
    }
  });
  const col = side < 0 ? SLOT_L : SLOT_R;
  sim.slabs.push({ col, y: -h * CELL, w: WING_W, h, mat, hp, vy: T.boss.wingSpeed, hang: 0, mass, broken: false, resting: false, kin: 0 });
  sim.events.push({ t: 'wing', x: cellX(col) + WING_W * 4, side });
}

/** A ring of shots from the core. They start at the first clear spot along each ray, so the boss's own hull does not eat them. */
export function radial(sim: Sim, x: number, y: number, n: number, speed: number): void {
  const rot = sim.rng.float() * Math.PI;
  for (let k = 0; k < n; k++) {
    const a = rot + (k / n) * Math.PI * 2;
    const ux = Math.cos(a), uy = Math.sin(a);
    for (let d = 10; d <= 74; d += 8) {
      const px = x + ux * d, py = y + uy * d;
      if (sim.world.solidAt(colOf(px), sim.world.rowOf(py))) continue;
      if (py > 0) sim.addEnemyBullet(px, py, ux * speed, uy * speed);
      break;
    }
  }
}

/** Frames the core stays open before the next wing is sent for. */
export const exposeWindow = (sim: Sim): number => Math.max(T.boss.exposeMin, T.boss.exposeFrames - T.boss.exposePerThreat * sim.threat);
export const wingInFlight = (sim: Sim): boolean => sim.slabs.some((s) => s.kin !== undefined);

/** The exposure cycle: break the shield, hurt the core while it is open, then a new wing covers it again. */
function stepReinforce(sim: Sim, b: NonNullable<Sim['boss']>): void {
  const w = sim.world;
  if (b.hurt > 0) b.hurt--;
  if (b.coreRow < 0) {
    for (let i = 0; i < w.mat.length; i++) {
      if (w.mat[i] === BOSSCORE) {
        b.coreRow = (i / COLS) | 0;
        break;
      }
    }
    if (b.coreRow < 0) return;
  }
  // Core breaks: every quarter of its hit points lost, it lashes out and calls for cover.
  const q = b.coreMax ? Math.ceil((4 * b.coreHp) / b.coreMax) - 1 : 3;
  if (b.coreCells && q < b.quarter) {
    b.quarter = q;
    b.rush = true;
    radial(sim, b.cx, b.cy, T.boss.breakBurst, 1.3);
    for (let k = 0; k < T.boss.breakCells; k++) sim.scatter(Debris.Cell, b.cx, b.cy + 12, 0, 3, 4);
    const dx = sim.ship.x - b.cx, dy = sim.ship.y - b.cy, d = Math.hypot(dx, dy) || 1;
    if (d < 70) (sim.ship.kx += (dx / d) * 3), (sim.ship.ky += (dy / d) * 3);
    sim.events.push({ t: 'coreBreak', x: b.cx, y: b.cy, stage: 3 - q });
    if (q === 0 && b.finale && !b.loose && b.coreHp > 0) breakaway(sim, b);
    nextTactic(sim, b);
  }
  stepTactics(sim, b);
  if (b.loose) return;
  b.exposeT = b.gens === 0 ? b.exposeT + 1 : 0;
  if (b.reserve > 0 && !b.door && (b.rush || b.exposeT >= exposeWindow(sim)) && !wingInFlight(sim)) launchWing(sim);

  // The docked wing runs a bulkhead door across the channel under the core, a cell at a time.
  const d = b.door;
  if (!d) return;
  if (++d.t > 300) b.door = null;
  else if (d.t % T.boss.doorFrames === 0) {
    let open = false;
    const reach = sim.bodyHalf + 5;
    scan: for (let k = 0; k <= BLOCK_R - BLOCK_L; k++) {
      const c = d.side < 0 ? BLOCK_L + k : BLOCK_R - k;
      for (const r of [b.coreRow + 3, b.coreRow + 2]) {
        if (r >= ROWS || w.solidAt(c, r)) continue;
        open = true;
        const x = cellX(c) + 4, y = w.cellY(r) + 4;
        if (Math.abs(sim.ship.x - x) < reach && Math.abs(sim.ship.y - y) < reach) continue; // it waits for the ship to move
        w.stamp(r * COLS + c, BULKHEAD, keelHp(sim));
        sim.collapse.request();
        sim.events.push({ t: 'door', x, y });
        break scan;
      }
    }
    if (!open) b.door = null;
  }
}

export function stepBoss(sim: Sim): void {
  const b = sim.boss;
  if (!b || !b.entered) return;
  if (!b.dying) {
    if (b.locked) stepReinforce(sim, b);
    // It only ever escalates: a fresh wing re-shields the core but does not calm it down.
    const phase = Math.max(b.phase, b.gens > 0 ? 0 : b.coreHp > b.coreMax / 2 ? 1 : 2);
    if (phase !== b.phase) {
      b.phase = phase;
      sim.events.push({ t: 'bossPhase', phase });
    }
    const p = b.def.phases[b.phase];
    if (b.waveT > 0) b.waveT--;
    if (b.locked && !b.open && b.vents > 0 && p.wavePeriod && sim.frame % hasten(sim, p.wavePeriod) === 0) {
      // Slag wave: the vents glow, and the dark stretch is where to stand.
      b.waveT = 56;
      b.waveGap = sim.rng.range(30, VIEW_W - 30);
      sim.events.push({ t: 'wave' });
    }
    if (b.coreCells === 0) {
      // Core gone: nothing holds the hull together any more. Chain detonations, then it all falls.
      b.dying = 1;
      sim.bossKills++;
      sim.tonnage += 2000 * sim.havoc;
      sim.enemies.forEach((e) => (e.def.behavior === 'bomb' || e.def.behavior === 'claw' || e.def.behavior === 'mite' || e.def.behavior === 'mine') && (e.hp = 0));
      sim.regrow.length = 0;
      b.waveT = 0;
      b.pull = 0;
      sim.enemyBulletCount = 0;
      const w = sim.world;
      // Whatever held it from above lets go too: the neck and the wing booms shear off out of sight.
      for (let i = 0; i < COLS * 2; i++) if (w.mat[i]) w.remove(i);
      for (const s of sim.slabs) delete s.kin;
      b.door = null;
      sim.collapse.request();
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
      (sim.evy[i] < T.enemy.slagSpeed && w.solidAt(colOf(x), w.rowOf(y))) || orbitBlock(sim, x, y) || hazardHit(sim, x, y, 1.5, 1, true)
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
