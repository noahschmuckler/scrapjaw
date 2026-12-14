import { fireAimed, spawnEnemy } from './enemies';
import type { Sim } from './sim';
import { T } from './sim';
import { BOSSCORE } from './materials';
import { colOf, VIEW_H, VIEW_W } from './world';

/**
 * Boss tactics. Once its shield is down for good, a boss works through a deck of attacks drawn at
 * random for this fight. It moves to the next one at every core break, or when one has run long
 * enough, so the arena never settles into one pattern.
 */
export const TACTICS = ['spiral', 'curtain', 'crossfire', 'volley', 'mines', 'tractor', 'swarm', 'pods'] as const;
export type Tactic = (typeof TACTICS)[number];

export const TACTIC_INFO: Record<Tactic, { name: string; hint: string }> = {
  spiral: { name: 'SPIRAL BARRAGE', hint: 'CIRCLE WITH THE ARMS' },
  curtain: { name: 'SLAG CURTAIN', hint: 'FOLLOW THE GAP' },
  crossfire: { name: 'CROSSFIRE', hint: 'SHOTS FROM BOTH WALLS' },
  volley: { name: 'KILL VOLLEY', hint: 'KEEP MOVING' },
  mines: { name: 'MINEFIELD', hint: 'SHOOT THEM BEFORE THEY BLOW' },
  tractor: { name: 'GRAVITY WELL', hint: 'FIGHT THE PULL' },
  swarm: { name: 'SCRAMBLE', hint: 'FIGHTERS INBOUND' },
  pods: { name: 'GUARD RING', hint: 'BREAK THE PODS' },
};

export const WING_KINDS = ['battery', 'door', 'pods'] as const;

type Boss = NonNullable<Sim['boss']>;

/** Draw this fight's deck: the boss's own signature attack plus others, in a random order. */
export function drawDeck(sim: Sim, b: Boss): void {
  const pool: Tactic[] = TACTICS.filter((t) => t !== b.def.tactic);
  const deck: Tactic[] = b.def.tactic ? [b.def.tactic as Tactic] : [];
  while (deck.length < T.boss.deck && pool.length) deck.push(pool.splice(sim.rng.int(pool.length), 1)[0]);
  for (let k = deck.length - 1; k > 0; k--) {
    const j = sim.rng.int(k + 1);
    [deck[k], deck[j]] = [deck[j], deck[k]];
  }
  b.deck = deck;
  const kinds = [...WING_KINDS] as string[];
  b.wingPlan = [];
  while (kinds.length) b.wingPlan.push(kinds.splice(sim.rng.int(kinds.length), 1)[0]);
  b.finale = sim.rng.chance(T.boss.breakaway);
}

/** One shot from the core along an angle. It starts at the first clear spot, so the boss's own hull does not eat it. */
export function emit(sim: Sim, x: number, y: number, a: number, speed: number): void {
  const ux = Math.cos(a), uy = Math.sin(a);
  for (let d = 10; d <= 74; d += 8) {
    const px = x + ux * d, py = y + uy * d;
    if (sim.world.solidAt(colOf(px), sim.world.rowOf(py))) continue;
    if (py > 0) sim.addEnemyBullet(px, py, ux * speed, uy * speed);
    return;
  }
}

/** A ring of pods turning around the core: they soak shots and snipe, and they do not grow back. */
export function spawnPods(sim: Sim, n: number, radius: number): void {
  const have = sim.enemies.reduce((k, e) => k + (e.def.behavior === 'orbiter' && e.hp > 0 ? 1 : 0), 0);
  n = Math.min(n, T.boss.podCap - have);
  const dir = sim.rng.chance(0.5) ? 1 : -1;
  const b = sim.boss!;
  for (let k = 0; k < n; k++) {
    const o = spawnEnemy(sim, 'orbiter', b.cx, b.cy, (k / n) * Math.PI * 2);
    o.x0 = radius;
    o.vx = dir;
  }
}

/** The core tears itself out of the hull and flies: the last quarter of the fight is a chase. */
export function breakaway(sim: Sim, b: Boss): void {
  const w = sim.world;
  // Loose, it is a small moving target, so it keeps only part of what the core had left.
  const hp = Math.max(1, Math.round(b.coreHp * b.tough * T.boss.looseHp));
  for (let i = 0; i < w.mat.length; i++) if (w.mat[i] === BOSSCORE) w.remove(i);
  sim.collapse.request();
  const e = spawnEnemy(sim, 'heart', b.cx, b.cy);
  e.hp = e.max = hp;
  e.x0 = b.cx;
  e.a0 = b.cy + 70;
  b.loose = e;
  b.door = null;
  sim.events.push({ t: 'breakaway', x: b.cx, y: b.cy });
}

const start = (sim: Sim, b: Boss): void => {
  b.actT = -T.boss.lull;
  b.pull = 0;
  const id = b.deck[b.act % b.deck.length] as Tactic;
  sim.events.push({ t: 'tactic', name: TACTIC_INFO[id].name, hint: TACTIC_INFO[id].hint });
};

/** Move on to the next attack in the deck (a core break does this at once). */
export function nextTactic(sim: Sim, b: Boss): void {
  if (!b.open || !b.deck.length) return;
  b.act++;
  start(sim, b);
}

export function stepTactics(sim: Sim, b: Boss): void {
  if (!b.deck.length) drawDeck(sim, b);
  if (!b.open) {
    if (b.gens > 0) return;
    // The shield is down, and it stays down: from here the boss fights with its deck.
    b.open = true;
    start(sim, b);
    return;
  }
  // A loose core is busy flying: it works its attacks at two thirds the pace.
  if (b.loose && sim.frame % 3 === 0) return;
  const t = ++b.actT;
  if (t < 0) return;
  if (t >= T.boss.hold) return nextTactic(sim, b);
  const id = b.deck[b.act % b.deck.length] as Tactic;
  // Later in the fight each attack comes a little thicker, never faster.
  const lvl = 3 - b.quarter;
  const s = sim.ship;
  const floor = sim.world.cellY(b.bottomRow + 1) + 4;
  switch (id) {
    case 'spiral':
      if (t % 13 === 0) {
        b.spin += 0.31;
        const arms = lvl >= 3 ? 3 : 2;
        for (let k = 0; k < arms; k++) {
          const a = b.spin + (k / arms) * Math.PI * 2;
          if (Math.sin(a) > -0.35) emit(sim, b.cx, b.cy, a, 1);
        }
        if (t % 32 === 0) sim.events.push({ t: 'enemyShoot', x: b.cx, y: b.cy });
      }
      break;
    case 'curtain': {
      // A wall of slag with one gap, and the gap wanders.
      if (t === 0) (b.waveGap = s.x), (b.gapTo = s.x);
      if (Math.abs(b.gapTo - b.waveGap) < 2) b.gapTo = sim.rng.range(40, VIEW_W - 40);
      b.waveGap += Math.sign(b.gapTo - b.waveGap) * 0.3;
      if (t % 66 === 0) {
        const y = Math.max(floor, b.loose ? b.cy : 0);
        const half = 44 - lvl * 2;
        for (let x = 8; x < VIEW_W; x += 19) {
          if (Math.abs(x - b.waveGap) < half || sim.world.solidAt(colOf(x), sim.world.rowOf(y))) continue;
          sim.addEnemyBullet(x, y, 0, 1.1);
        }
        sim.events.push({ t: 'enemyShoot', x: b.waveGap, y });
      }
      break;
    }
    case 'crossfire':
    {
      // Lanes of shots from the side walls, each one flagged before it fires.
      const period = 88 - lvl * 4, ph = t % period;
      const left = ((t / period) | 0) % 2 === 0;
      if (ph === 0) {
        b.laneY = sim.rng.range(Math.min(floor + 50, VIEW_H - 120), VIEW_H - 24);
        sim.events.push({ t: 'telegraph', x: left ? 6 : VIEW_W - 6, y: b.laneY });
      } else if (ph === 28 || ph === 38) sim.addEnemyBullet(left ? -4 : VIEW_W + 4, b.laneY, left ? 1.3 : -1.3, 0);
      break;
    }
    case 'volley': {
      const ph = t % 140;
      if (ph === 60 || ph === 78) {
        const a = Math.atan2(s.y - b.cy, s.x - b.cx);
        const fan = 3 + (lvl >> 1) * 2;
        for (let k = 0; k < fan; k++) emit(sim, b.cx, b.cy, a + (k - (fan - 1) / 2) * 0.26, T.enemy.bulletSpeed);
        sim.events.push({ t: 'enemyShoot', x: b.cx, y: b.cy });
      } else if (ph === 34) sim.events.push({ t: 'telegraph', x: b.cx, y: b.cy });
      break;
    }
    case 'mines':
      if (t % 120 === 10) {
        const live = sim.enemies.reduce((k, e) => k + (e.def.behavior === 'mine' && e.hp > 0 ? 1 : 0), 0);
        if (live < T.boss.mineCap) {
          const m = spawnEnemy(sim, 'mine', b.cx, Math.max(floor, b.cy + 8));
          m.x0 = sim.rng.range(26, VIEW_W - 26);
          m.a0 = sim.rng.range(Math.min(floor + 70, VIEW_H - 140), VIEW_H - 50);
          sim.events.push({ t: 'launch', x: m.x, y: m.y });
        }
      }
      break;
    case 'tractor': {
      // Pull, then let go: it drags the ship up into the hull's guns.
      const ph = t % 270;
      b.pull = ph >= 40 && ph < 190 ? 1 : 0;
      if (ph === 0) sim.events.push({ t: 'telegraph', x: b.cx, y: b.cy });
      if (b.pull) {
        const dx = b.cx - s.x, dy = b.cy - s.y, d = Math.hypot(dx, dy) || 1;
        if (d > 46) (s.kx += (dx / d) * T.boss.pull), (s.ky += (dy / d) * T.boss.pull);
        if (ph % 64 === 50) {
          const n = 7 + lvl, rot = sim.rng.float() * Math.PI;
          for (let k = 0; k < n; k++) emit(sim, b.cx, b.cy, rot + (k / n) * Math.PI * 2, 0.95);
          sim.events.push({ t: 'enemyShoot', x: b.cx, y: b.cy });
        }
      }
      break;
    }
    case 'swarm':
      if (t % 420 === 0 && sim.enemies.length < 6) sim.director.wave(sim, 1);
      if (t % 130 === 90) fireAimed(sim, b.cx, Math.max(floor, b.cy + 8), 1);
      break;
    case 'pods':
      if (t === 0) spawnPods(sim, 4, b.loose ? 30 : 48);
      if (t % 140 === 100) {
        const a = Math.atan2(s.y - b.cy, s.x - b.cx);
        for (let k = -1; k <= 1; k++) emit(sim, b.cx, b.cy, a + k * 0.3, T.enemy.bulletSpeed);
        sim.events.push({ t: 'enemyShoot', x: b.cx, y: b.cy });
      }
      break;
  }
}
