import { PALETTE, TILES } from '../data/sprites';
import { MATERIALS } from '../sim/materials';
import { Debris, Dmg, SimEvent } from '../sim/sim';

const MAX_P = 2500;

/** Dominant colours per material, for break particles. */
const MAT_COLORS: string[][] = MATERIALS.map((m) => {
  const rows = TILES[m.id];
  if (!rows) return ['#fff'];
  const count = new Map<string, number>();
  for (const ch of rows.join('')) if (ch !== '1') count.set(ch, (count.get(ch) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([ch]) => PALETTE[parseInt(ch, 32)]);
});

export interface Ring {
  x: number;
  y: number;
  r: number;
  max: number;
  color: string;
}

/**
 * Presentation-only effects: particles, screenshake, hit-stop, flashes.
 * Uses Math.random freely because nothing here feeds back into the sim.
 */
export class Fx {
  readonly px = new Float32Array(MAX_P);
  readonly py = new Float32Array(MAX_P);
  readonly pvx = new Float32Array(MAX_P);
  readonly pvy = new Float32Array(MAX_P);
  readonly plife = new Float32Array(MAX_P);
  readonly psize = new Uint8Array(MAX_P);
  readonly pcolor: string[] = new Array(MAX_P).fill('#fff');
  count = 0;
  rings: Ring[] = [];
  shake = 0;
  hitstop = 0;
  flash = 0;
  flashColor = '#ffffff';
  /** Recent ship positions while dashing, for afterimages. */
  trail: { x: number; y: number; life: number }[] = [];
  /** Short-lived straight lines: rail beams and lightning. */
  beams: { x1: number; y1: number; x2: number; y2: number; life: number; max: number; color: string; w: number }[] = [];
  /** Big centred announcement (sector, boss warning). */
  banner: { text: string; sub: string; life: number } | null = null;
  /** Breaks seen in the current sim step. */
  private breaks = 0;

  spawn(x: number, y: number, vx: number, vy: number, life: number, color: string, size = 1): void {
    if (this.count >= MAX_P) return;
    const i = this.count++;
    this.px[i] = x;
    this.py[i] = y;
    this.pvx[i] = vx;
    this.pvy[i] = vy;
    this.plife[i] = life;
    this.psize[i] = size;
    this.pcolor[i] = color;
  }

  private burst(x: number, y: number, n: number, speed: number, life: number, colors: string[], size = 1): void {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + Math.random() * 0.5),
        colors[(Math.random() * colors.length) | 0], size);
    }
  }

  addShake(a: number): void {
    this.shake = Math.min(10, this.shake + a);
  }

  /** Feed one sim step's events. */
  handle(events: SimEvent[], shipX: number, shipY: number, dashing: boolean): void {
    this.breaks = 0;
    for (const e of events) {
      switch (e.t) {
        case 'break': {
          this.breaks++;
          const colors = MAT_COLORS[e.mat];
          const glass = MATERIALS[e.mat].id === 'glass';
          this.burst(e.x, e.y, glass ? 5 : 4, glass ? 2.2 : 1.6, glass ? 26 : 20, glass ? [...colors, '#ffffff', '#5ef2ff'] : colors, glass ? 1 : 2);
          if (e.dmg === Dmg.Bullet) this.spawn(e.x, e.y, 0, 0, 3, '#ffffff', 6);
          this.addShake(e.dmg === Dmg.Bullet ? 0.35 : 0.2);
          break;
        }
        case 'crack':
          this.burst(e.x, e.y, 1, 1.2, 10, MAT_COLORS[e.mat]);
          break;
        case 'clang':
          this.burst(e.x, e.y + 3, 2, 1.5, 8, ['#ffffff', '#c6cbd9']);
          break;
        case 'blast': {
          const big = e.radius >= 5;
          this.rings.push({ x: e.x, y: e.y, r: 2, max: e.radius * 8, color: big ? '#5ef2ff' : '#ffb347' });
          this.burst(e.x, e.y, big ? 40 : 16, big ? 4.5 : 3, big ? 40 : 26, big ? ['#ffffff', '#5ef2ff', '#9a6cf0'] : ['#ffffff', '#f1e08a', '#ffb347', '#e2622e'], 2);
          this.addShake(big ? 7 : 2.5);
          this.hitstop = Math.max(this.hitstop, big ? 4 : 2);
          this.flash = Math.max(this.flash, big ? 0.45 : 0.1);
          this.flashColor = big ? '#c8f8ff' : '#ffe9c0';
          break;
        }
        case 'slabSpawn':
          this.addShake(Math.min(2.5, 0.6 + e.mass / 60));
          break;
        case 'slabImpact': {
          const force = Math.min(1, e.mass / 150) * Math.min(1.5, e.speed / 2.5);
          if (e.speed < 1) break;
          this.addShake(1 + force * 7);
          if (force > 0.25) this.hitstop = Math.max(this.hitstop, force > 0.7 ? 4 : 3);
          const n = Math.min(40, 6 + (e.mass >> 2));
          for (let k = 0; k < n; k++) {
            const dir = Math.random() < 0.5 ? -1 : 1;
            this.spawn(e.x + (Math.random() - 0.5) * 60, e.y, dir * (0.5 + Math.random() * 2.5), -Math.random() * 1.2,
              18 + Math.random() * 22, Math.random() < 0.5 ? '#6b7694' : '#949db5', 2);
          }
          break;
        }
        case 'ram':
          this.addShake(e.blocked ? 3 : 2 + Math.min(3, e.broke * 0.5));
          this.hitstop = Math.max(this.hitstop, e.blocked ? 3 : 2);
          this.burst(e.x, e.y, 6, 2.5, 12, ['#ffffff', '#f1e08a']);
          break;
        case 'pickup':
          if (e.kind === Debris.Relic) (this.rings.push({ x: shipX, y: shipY, r: 2, max: 22, color: '#ffd700' }), this.burst(shipX, shipY, 12, 2.5, 20, ['#ffd700', '#ffffff']));
          else if (e.kind !== Debris.Spark) this.spawn(shipX, shipY - 4, (Math.random() - 0.5) * 0.6, -0.8, 8, e.kind === Debris.Cell ? '#5ef2ff' : '#f1e08a');
          break;
        case 'rattle':
          this.addShake(8);
          this.hitstop = Math.max(this.hitstop, 5);
          this.flash = 0.8;
          this.flashColor = '#ff2e6c';
          this.burst(e.x, e.y, 30, 4, 30, ['#ffffff', '#ff7aa8', '#f1e08a'], 2);
          break;
        case 'attach': {
          // Bolting on a graft should feel like a reward.
          const c = ['#c6cbd9', '#ffffff', '#5ef2ff', '#ff7aa8', '#9a6cf0'][e.rarity];
          this.rings.push({ x: e.x, y: e.y, r: 2, max: 26, color: c });
          this.rings.push({ x: e.x, y: e.y, r: 2, max: 14, color: '#ffffff' });
          this.burst(e.x, e.y, 22, 3, 30, ['#ffffff', c, '#f1e08a'], 2);
          this.flash = Math.max(this.flash, 0.22);
          this.flashColor = c;
          this.hitstop = Math.max(this.hitstop, 4);
          break;
        }
        case 'graftBreak':
          this.burst(e.x, e.y, 26, 3.5, 30, ['#ffffff', '#ffb347', '#e2622e', '#6b7694'], 2);
          this.addShake(6);
          this.hitstop = Math.max(this.hitstop, 5);
          this.flash = Math.max(this.flash, 0.35);
          this.flashColor = '#ffb347';
          break;
        case 'stress':
          this.burst(e.x, e.y, 9, 2.4, 14, ['#ff2e6c', '#ff7aa8', '#ffffff']);
          this.addShake(3);
          this.hitstop = Math.max(this.hitstop, 2);
          break;
        case 'mend':
          for (let k = 0; k < 6; k++) this.spawn(e.x + (Math.random() - 0.5) * 8, e.y, 0, -0.6 - Math.random() * 0.6, 22, k % 2 ? '#7df29a' : '#ffffff');
          break;
        case 'huskScrap':
          this.burst(e.x, e.y, 14, 2, 18, ['#f1e08a', '#c9b37e', '#ffffff'], 2);
          break;
        case 'enemyHit':
          this.spawn(e.x, e.y, 0, 0, 3, '#ffffff', 5);
          break;
        case 'enemyDie':
          this.burst(e.x, e.y, 12, 2.6, 20, ['#ffffff', '#ff7aa8', '#ffb347', '#6b7694'], 2);
          this.spawn(e.x, e.y, 0, 0, 4, '#ffffff', 9);
          this.addShake(1.2);
          break;
        case 'crate':
          this.burst(e.x, e.y, 18, 2.6, 28, ['#ffd700', '#ffffff', '#f1e08a'], 2);
          this.rings.push({ x: e.x, y: e.y, r: 2, max: 20, color: '#ffd700' });
          break;
        case 'bossPhase':
          this.flash = Math.max(this.flash, 0.4);
          this.flashColor = '#ff2e6c';
          this.addShake(5);
          break;
        case 'coreHit': {
          // The core screams: sparks hotter and wider the closer it is to death.
          const hot = 1 - e.frac;
          this.burst(e.x, e.y, 5 + Math.round(hot * 6), 2 + hot * 2, 16, ['#ffffff', '#ff7aa8', '#ff2e6c'], 1);
          this.addShake(0.8 + hot);
          break;
        }
        case 'coreBreak':
          this.flash = Math.max(this.flash, 0.55);
          this.flashColor = '#ffffff';
          this.addShake(9);
          this.hitstop = Math.max(this.hitstop, 7);
          this.rings.push({ x: e.x, y: e.y, r: 4, max: 90, color: '#ff2e6c' });
          this.rings.push({ x: e.x, y: e.y, r: 2, max: 50, color: '#ffffff' });
          this.burst(e.x, e.y, 46, 4.5, 44, ['#ffffff', '#ff7aa8', '#ff2e6c', '#5ef2ff'], 2);
          break;
        case 'bountyDie':
          this.addShake(8);
          this.hitstop = Math.max(this.hitstop, 10);
          this.rings.push({ x: e.x, y: e.y, r: 4, max: 110, color: '#ffd700' });
          this.burst(e.x, e.y, 60, 5, 50, ['#ffffff', '#ffd700', '#ff2e6c', '#5ef2ff'], 2);
          this.banner = { text: 'BOUNTY COLLECTED', sub: 'THEIR KIT IS YOURS', life: 120 };
          break;
        case 'heat':
          this.banner = { text: 'HEAT ' + e.level, sub: ['', 'A PATROL HAS NOTICED', 'PURSUIT SQUADS INBOUND', 'RAMMERS JOIN THE HUNT', 'AN ELITE LEADS THE HUNT', 'EVERYTHING THEY HAVE'][e.level], life: 80 };
          break;
        case 'siteWave':
          this.addShake(2);
          this.flash = Math.max(this.flash, 0.15);
          this.flashColor = '#ff2e6c';
          break;
        case 'stow':
          this.rings.push({ x: e.x, y: e.y, r: 2, max: 18, color: '#7df29a' });
          this.burst(e.x, e.y, 12, 2.2, 22, ['#7df29a', '#ffffff']);
          break;
        case 'synergy':
          this.banner = { text: 'SYNERGY: ' + e.name, sub: e.text, life: 110 };
          this.flash = Math.max(this.flash, 0.2);
          this.flashColor = '#7df29a';
          break;
        case 'tactic':
          this.banner = { text: e.name, sub: e.hint, life: 85 };
          break;
        case 'breakaway':
          this.addShake(10);
          this.hitstop = Math.max(this.hitstop, 8);
          this.rings.push({ x: e.x, y: e.y, r: 4, max: 120, color: '#ffffff' });
          this.burst(e.x, e.y, 50, 5, 46, ['#ffffff', '#ff7aa8', '#ff2e6c'], 2);
          this.banner = { text: 'THE CORE IS LOOSE', sub: 'HUNT IT DOWN', life: 110 };
          break;
        case 'wing':
          this.addShake(2.5);
          break;
        case 'dock':
          this.addShake(7);
          this.hitstop = Math.max(this.hitstop, 3);
          this.rings.push({ x: e.x, y: e.y, r: 4, max: 40, color: '#ffb347' });
          this.burst(e.x, e.y, 26, 3, 26, ['#c6cbd9', '#949db5', '#ffb347'], 2);
          break;
        case 'door':
          this.burst(e.x, e.y, 3, 1.2, 10, ['#ffffff', '#ffb347']);
          break;
        case 'bossDie':
          this.flash = 0.6;
          this.flashColor = '#ffffff';
          this.addShake(10);
          this.hitstop = Math.max(this.hitstop, 8);
          this.burst(e.x, e.y, 60, 5, 50, ['#ffffff', '#ff7aa8', '#ffb347', '#5ef2ff'], 2);
          break;
        case 'cache':
          this.flash = Math.max(this.flash, 0.3);
          this.flashColor = '#ffd700';
          break;
        case 'banner':
          this.banner = { text: e.text, sub: e.sub, life: 170 };
          break;
        case 'rail':
          this.beams.push({ x1: e.x, y1: e.y, x2: e.x, y2: -4, life: 10, max: 10, color: '#5ef2ff', w: 3 });
          this.addShake(2.5);
          this.flash = Math.max(this.flash, 0.12);
          this.flashColor = '#c8f8ff';
          for (let y = e.y; y > 0; y -= 14) this.spawn(e.x, y, (Math.random() - 0.5) * 1.5, 0, 14, '#5ef2ff');
          break;
        case 'arc':
          for (let k = 0; k + 3 < e.pts.length; k += 2) {
            // Each hop is a couple of jagged segments.
            const mx = (e.pts[k] + e.pts[k + 2]) / 2 + (Math.random() - 0.5) * 14, my = (e.pts[k + 1] + e.pts[k + 3]) / 2 + (Math.random() - 0.5) * 14;
            this.beams.push({ x1: e.pts[k], y1: e.pts[k + 1], x2: mx, y2: my, life: 7, max: 7, color: '#9a6cf0', w: 1 });
            this.beams.push({ x1: mx, y1: my, x2: e.pts[k + 2], y2: e.pts[k + 3], life: 7, max: 7, color: '#9a6cf0', w: 1 });
            this.burst(e.pts[k + 2], e.pts[k + 3], 4, 2, 10, ['#ffffff', '#9a6cf0']);
          }
          break;
        case 'deflect':
          this.burst(e.x, e.y, 5, 2.5, 10, ['#ffffff', '#c6cbd9', '#f1e08a']);
          break;
        case 'shroud':
          this.rings.push({ x: e.x, y: e.y, r: 12, max: 34, color: '#9a6cf0' });
          this.burst(e.x, e.y, 14, 3, 16, ['#ffffff', '#9a6cf0', '#5ef2ff']);
          this.addShake(1.5);
          break;
        case 'yank':
          this.burst(e.x, e.y, 20, 3.5, 24, ['#ffffff', '#ff7aa8', '#9a6cf0'], 2);
          this.addShake(6);
          this.hitstop = Math.max(this.hitstop, 5);
          this.flash = Math.max(this.flash, 0.3);
          this.flashColor = '#9a6cf0';
          break;
        case 'relicUse':
          this.rings.push({ x: e.x, y: e.y, r: 2, max: 40, color: '#ffd700' });
          this.burst(e.x, e.y, 30, 3.5, 34, ['#ffd700', '#ffffff', '#f1e08a'], 2);
          this.flash = Math.max(this.flash, 0.3);
          this.flashColor = '#ffd700';
          break;
        case 'burn':
          for (let k = 0; k < 6; k++) {
            const a = Math.random() * Math.PI * 2, r = Math.random() * e.radius * 8;
            this.spawn(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, 0, -0.5 - Math.random() * 0.5, 16, k % 2 ? '#ffb347' : '#e2622e', 2);
          }
          break;
        case 'rampage':
          this.flash = 0.6;
          this.flashColor = e.on ? '#5ef2ff' : '#ffffff';
          this.addShake(e.on ? 6 : 3);
          if (e.on) this.hitstop = Math.max(this.hitstop, 8);
          break;
        case 'shock':
          this.rings.push({ x: e.x, y: e.y, r: 4, max: 520, color: '#5ef2ff' });
          this.rings.push({ x: e.x, y: e.y, r: 4, max: 300, color: '#ffffff' });
          this.addShake(10);
          this.hitstop = Math.max(this.hitstop, 6);
          break;
        case 'smash':
          if (e.charge > 0.3) {
            this.rings.push({ x: e.x, y: e.y, r: 6, max: 14 + e.charge * 22, color: '#ffb347' });
            this.addShake(1 + e.charge * 3);
          }
          break;
        case 'regrow':
          this.spawn(e.x, e.y, 0, -0.3, 10, '#9a6cf0', 2);
          break;
        case 'mirror':
          this.burst(e.x, e.y + 4, 6, 2.5, 10, ['#ffffff', '#5ef2ff']);
          break;
        case 'latch':
          this.burst(e.x, e.y, 14, 3, 16, ['#ffffff', '#ff7aa8', '#f1e08a']);
          this.addShake(3);
          this.flash = Math.max(this.flash, 0.2);
          this.flashColor = '#ff2e6c';
          break;
        case 'pulse':
          this.rings.push({ x: e.x, y: e.y, r: 4, max: e.radius * 8 + 14, color: '#ffffff' });
          this.flash = Math.max(this.flash, 0.35);
          this.flashColor = '#5ef2ff';
          this.hitstop = Math.max(this.hitstop, 3);
          break;
        case 'mutator':
          this.flash = 0.5;
          this.flashColor = '#9a6cf0';
          this.addShake(4);
          break;
        case 'site':
          this.flash = 0.45;
          this.flashColor = e.won ? '#ffd700' : '#ff2e6c';
          this.addShake(e.won ? 5 : 2);
          break;
      }
    }
    // Big moments get a beat of hit-stop, scaled to how much just broke.
    if (this.breaks >= 40) this.hitstop = Math.max(this.hitstop, 4);
    else if (this.breaks >= 14) this.hitstop = Math.max(this.hitstop, 2);
    if (dashing) this.trail.push({ x: shipX, y: shipY, life: 8 });
  }

  /** Advance one render tick (runs even during hit-stop, so the freeze still shimmers). */
  update(): void {
    for (let i = this.count - 1; i >= 0; i--) {
      this.px[i] += this.pvx[i];
      this.py[i] += this.pvy[i];
      this.pvx[i] *= 0.93;
      this.pvy[i] = this.pvy[i] * 0.93 + 0.03;
      if (--this.plife[i] <= 0) {
        const last = --this.count;
        this.px[i] = this.px[last];
        this.py[i] = this.py[last];
        this.pvx[i] = this.pvx[last];
        this.pvy[i] = this.pvy[last];
        this.plife[i] = this.plife[last];
        this.psize[i] = this.psize[last];
        this.pcolor[i] = this.pcolor[last];
      }
    }
    for (const r of this.rings) r.r += Math.max(1.5, (r.max - r.r) * 0.3);
    this.rings = this.rings.filter((r) => r.r < r.max);
    for (const b of this.beams) b.life--;
    this.beams = this.beams.filter((b) => b.life > 0);
    for (const t of this.trail) t.life--;
    this.trail = this.trail.filter((t) => t.life > 0);
    this.shake *= 0.86;
    if (this.shake < 0.3) this.shake = 0;
    this.flash *= 0.72;
    if (this.banner && --this.banner.life <= 0) this.banner = null;
    if (this.flash < 0.02) this.flash = 0;
  }
}
