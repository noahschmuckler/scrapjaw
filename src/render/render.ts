import { CRACKS, FONT, PALETTE, PAL_CHARS } from '../data/sprites';
import { BUTTONS, ICON, iconX, InputManager, METER, swapCards } from '../input/input';
import { MUTATOR_NAMES } from '../sim/director';
import { exposeWindow, grabLeft, shutterOpen, turretLeft, ventLeft, wingInFlight } from '../sim/enemies';
import { BIOMES } from '../sim/gen';
import { Tactic, TACTIC_INFO } from '../sim/tactics';
import { Graft, GRAFT_DEFS, mendTarget, orbitBlades, QUIRKS, RARITIES, shipMods, SLOTS } from '../sim/grafts';
import { BOSSCORE, CACHE, GRAB, MATERIALS, MIRROR, NEST, REACTOR, SHUTTER, TURRET, VENT } from '../sim/materials';
import { Debris, PAINTS, Sim, T } from '../sim/sim';
import { CELL, COLS, ROWS, TOP, VIEW_H, VIEW_W, WORLD_X0 } from '../sim/world';
import { Atlas, blit, buildAtlas, coreLook, makeCanvas } from './atlas';
import { Backdrop } from './backdrop';
import { Fx } from './fx';

export interface DebugInfo {
  on: boolean;
  frameMs: number;
  simMs: number;
  fps: number;
}

/** Lifetime records, kept in localStorage by main.ts. */
export interface Records {
  bestAltitude: number;
  bestTonnage: number;
  totalTonnage: number;
  bossKills: number;
  /** Signature grafts ever bolted on. */
  seen: string[];
}

/** "TUNED - GREASY, HEAVY" */
export function graftTag(g: Graft): string {
  const extra = [...(g.quirk ? [QUIRKS.find((q) => q.id === g.quirk)!.name] : []), ...g.affixes.map((a) => a.name)];
  return RARITIES[g.rarity].name + (extra.length ? ' - ' + extra.join(', ') : '');
}

const STAGE_66 = MATERIALS.map((m) => m.hp * 0.66);
const STAGE_33 = MATERIALS.map((m) => m.hp * 0.33);
const stageOf = (mat: number, hp: number): number => (hp <= STAGE_33[mat] ? 2 : hp <= STAGE_66[mat] ? 1 : 0);
const rarityColor = (r: number): string => PALETTE[PAL_CHARS.indexOf(RARITIES[r].color)];

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  readonly atlas: Atlas = buildAtlas();
  private readonly cellLayer = makeCanvas(COLS * CELL, ROWS * CELL);
  private readonly cellCtx = this.cellLayer.getContext('2d')!;
  private readonly cracks = [0, 1].map((k) => {
    const c = makeCanvas(8, 8);
    blit(c.getContext('2d')!, CRACKS[k], 0, 0);
    return c;
  });
  private readonly backdrop = new Backdrop();
  records: Records | null = null;
  /** What the sound button reads: SND (all), SFX (no music) or OFF. */
  soundLabel = 'SND';
  audioStatus = '';
  private tick = 0;
  private hintAlpha = 1;
  private lastShifts = -1;
  /** The Core as painted: [sprite, white flash]. */
  private look = coreLook('maw', {});

  setLook(core: string, paint: string): void {
    this.look = coreLook(core, PAINTS.find((p) => p.id === paint)?.map ?? {});
  }

  constructor(readonly canvas: HTMLCanvasElement) {
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.ctx.imageSmoothingEnabled = false;
  }

  /** Forget everything cached about the previous Sim. */
  reset(): void {
    this.lastShifts = -1;
    this.hintAlpha = 1;
  }

  private syncCells(sim: Sim): void {
    const w = sim.world;
    const g = this.cellCtx;
    const N = w.mat.length;
    const tile = (i: number) => {
      const c = i % COLS;
      const x = c * CELL, y = ((i / COLS) | 0) * CELL;
      const m = w.mat[i];
      g.clearRect(x, y, CELL, CELL);
      const up = i >= COLS && w.mat[i - COLS] !== 0;
      if (!m) {
        // Open space right under a structure sits in its shadow.
        if (up) {
          g.fillStyle = 'rgba(0,0,0,0.32)';
          g.fillRect(x, y, CELL, 2);
          g.fillStyle = 'rgba(0,0,0,0.16)';
          g.fillRect(x, y + 2, CELL, 1);
        }
        return;
      }
      g.drawImage(this.atlas.tiles, stageOf(m, w.hp[i]) * 8, m * 8, 8, 8, x, y, 8, 8);
      // Edges that face open space catch the light (top, left) or fall into shade (bottom, right).
      if (!up) (g.fillStyle = 'rgba(255,255,255,0.2)'), g.fillRect(x, y, CELL, 1);
      if (c === 0 || w.mat[i - 1] === 0) (g.fillStyle = 'rgba(255,255,255,0.1)'), g.fillRect(x, y, 1, CELL);
      if (i + COLS >= N || w.mat[i + COLS] === 0) (g.fillStyle = 'rgba(0,0,0,0.4)'), g.fillRect(x, y + CELL - 1, CELL, 1);
      if (c === COLS - 1 || w.mat[i + 1] === 0) (g.fillStyle = 'rgba(0,0,0,0.25)'), g.fillRect(x + CELL - 1, y, 1, CELL);
    };
    if (w.shifts !== this.lastShifts) {
      // The grid moved down a row: redraw the whole cache.
      this.lastShifts = w.shifts;
      for (let i = 0; i < N; i++) tile(i);
    } else {
      for (let k = 0; k < w.dirtyCount; k++) {
        const i = w.dirty[k];
        const c = i % COLS;
        tile(i);
        // Its neighbours' edges and shadows depend on it.
        if (i >= COLS) tile(i - COLS);
        if (i + COLS < N) tile(i + COLS);
        if (c > 0) tile(i - 1);
        if (c < COLS - 1) tile(i + 1);
      }
    }
    w.flushDirty();
  }

  text(s: string, x: number, y: number, color: string, align: 'left' | 'right' | 'center' = 'left', scale = 1): void {
    const g = this.ctx;
    const width = (s.length * 4 - 1) * scale;
    let cx = align === 'right' ? x - width : align === 'center' ? x - (width >> 1) : x;
    g.fillStyle = color;
    for (const ch of s) {
      const glyph = FONT[ch] ?? FONT[ch.toUpperCase()];
      if (glyph) for (let i = 0; i < 15; i++) if (glyph[i] === '#') g.fillRect(cx + (i % 3) * scale, y + ((i / 3) | 0) * scale, scale, scale);
      cx += 4 * scale;
    }
  }

  draw(sim: Sim, fx: Fx, input: InputManager, dbg: DebugInfo, muted: boolean): void {
    const g = this.ctx;
    const t = ++this.tick;
    const w = sim.world;
    this.syncCells(sim);

    const biome = BIOMES[sim.biome];
    const drift = sim.boss?.locked || sim.site?.locked ? 0.3 : 1;
    this.backdrop.draw(g, t, biome, sim.biome, drift);

    const sx = fx.shake ? Math.round((Math.random() * 2 - 1) * fx.shake) : 0;
    const sy = fx.shake ? Math.round((Math.random() * 2 - 1) * fx.shake) : 0;
    g.save();
    g.translate(sx, sy);

    // Cells.
    const gridY = Math.round(-TOP * CELL + w.off);
    g.drawImage(this.cellLayer, WORLD_X0, gridY);
    this.drawOccupants(sim, t, gridY);
    this.drawWaveGap(sim, t);

    // Slabs (they shudder while they hang).
    for (const s of sim.slabs) {
      if (s.kin !== undefined) {
        // Where the wing is headed: a blinking bracket around its slot, and arrows running down into it.
        const x0 = s.col * CELL + WORLD_X0, y1 = Math.round(w.toScreen(s.kin + s.h * CELL)), y0 = y1 - 6 * CELL;
        const yb = Math.round(w.toScreen(s.y + s.h * CELL));
        g.fillStyle = (t >> 2) & 1 ? '#ffb347' : '#ff2e6c';
        if (yb < y1 - 2) {
          for (const [cx, cy] of [[x0, y0], [x0 + s.w * CELL - 1, y0], [x0, y1 - 1], [x0 + s.w * CELL - 1, y1 - 1]]) {
            g.fillRect(cx === x0 ? cx : cx - 5, cy, 6, 1);
            g.fillRect(cx, cy === y0 ? cy : cy - 5, 1, 6);
          }
          for (let ay = Math.max(yb + 4, 4) + ((t >> 1) % 12); ay < y1 - 6; ay += 12) {
            const ax = x0 + s.w * 4;
            g.fillRect(ax - 3, ay, 2, 1), g.fillRect(ax + 2, ay, 2, 1);
            g.fillRect(ax - 2, ay + 1, 2, 1), g.fillRect(ax + 1, ay + 1, 2, 1);
            g.fillRect(ax - 1, ay + 2, 3, 1);
          }
        }
      }
      const jx = s.hang > 0 ? ((t >> 1) & 1) * 2 - 1 : 0;
      const bx = s.col * CELL + WORLD_X0 + jx, by = Math.round(w.toScreen(s.y));
      for (let li = 0; li < s.mat.length; li++) {
        const m = s.mat[li];
        if (m) g.drawImage(this.atlas.tiles, stageOf(m, s.hp[li]) * 8, m * 8, 8, 8, bx + (li % s.w) * CELL, by + ((li / s.w) | 0) * CELL, 8, 8);
      }
    }

    this.drawVacuum(sim, t);

    // Debris: bright and sparkly so it reads against rubble.
    for (let i = 0; i < sim.debrisCount; i++) {
      const life = sim.dlife[i];
      if (life < 70 && (life >> 2) & 1) continue;
      const x = Math.round(sim.dx[i]), y = Math.round(sim.dy[i]);
      const tw = (t + i * 7) % 24;
      switch (sim.dkind[i]) {
        case Debris.Scrap: {
          const big = sim.dval[i] > 1 ? 1 : 0;
          g.fillStyle = tw < 3 ? '#ffffff' : '#c9b37e';
          g.fillRect(x - 1, y - 1, 2 + big, 2 + big);
          g.fillStyle = '#f1e08a';
          g.fillRect(x - 1, y - 1, 1, 1);
          break;
        }
        case Debris.Relic:
          // Gold shard: a pulsing diamond.
          g.fillStyle = tw < 12 ? '#ffd700' : '#f1e08a';
          g.fillRect(x - 1, y - 3, 3, 7);
          g.fillRect(x - 3, y - 1, 7, 3);
          g.fillStyle = '#ffffff';
          g.fillRect(x - 1, y - 1 - (tw < 12 ? 1 : 0), 1, 2);
          break;
        case Debris.Cell:
          g.fillStyle = '#1f6fd1';
          g.fillRect(x - 2, y - 1, 5, 3);
          g.fillRect(x - 1, y - 2, 3, 5);
          g.fillStyle = tw < 12 ? '#5ef2ff' : '#2ab8e6';
          g.fillRect(x - 1, y - 1, 3, 3);
          g.fillStyle = '#ffffff';
          g.fillRect(x - (tw < 12 ? 1 : 0), y - 1, 1, 1);
          break;
        default:
          g.fillStyle = tw < 8 ? '#ffffff' : tw < 16 ? '#5ef2ff' : '#949db5';
          g.fillRect(x, y, 1, 1);
          if (tw < 4) (g.fillRect(x - 1, y, 3, 1), g.fillRect(x, y - 1, 1, 3));
      }
    }

    this.drawHusksAndPickups(sim, t);

    if (sim.boss?.pull) {
      // Gravity well: motes streaming into the core show which way the pull runs.
      const b = sim.boss;
      for (let k = 0; k < 18; k++) {
        const a = k * 0.35 + 0.2, rad = 190 - ((t * 3 + k * 53) % 170);
        const x = Math.round(b.cx + Math.cos(a) * rad), y = Math.round(b.cy + Math.abs(Math.sin(a)) * rad * 1.6);
        g.fillStyle = k & 1 ? '#5ef2ff' : '#ffffff';
        g.fillRect(x, y, 1, 3);
      }
      this.circle(Math.round(b.cx), Math.round(b.cy), 10 + ((t >> 1) % 8), '#5ef2ff');
    }
    // Enemies: winding up an attack makes them flash.
    for (const e of sim.enemies) {
      const spr = e.warn && (t >> 2) & 1 ? this.atlas.flash[e.def.id] : this.atlas.sprites[e.def.id];
      if (e.elite) {
        // Elites are half again as big and wear a gold halo.
        const ew = Math.round(spr.width * 1.5), eh = Math.round(spr.height * 1.5);
        g.drawImage(spr, Math.round(e.x - ew / 2), Math.round(e.y - eh / 2), ew, eh);
        this.circle(Math.round(e.x), Math.round(e.y), 11 + ((t >> 3) & 1), '#ffd700');
      } else g.drawImage(spr, Math.round(e.x - spr.width / 2), Math.round(e.y - spr.height / 2));
      if (e.def.behavior === 'sapper' && e.state >= 10) {
        // Latched: a bar shows how long until the graft comes off.
        g.fillStyle = '#ff2e6c';
        g.fillRect(Math.round(e.x) - 5, Math.round(e.y) - 7, Math.round(10 * (1 - e.t / T.enemy.sapperFrames)), 1);
        if ((t >> 3) & 1) this.text(input.touchSeen ? 'SMASH IT OFF' : 'SMASH IT OFF (L)', sim.ship.x, sim.ship.y - 26, '#ff7aa8', 'center');
      }
    }

    // Player bullets: cyan / white.
    for (let i = 0; i < sim.bulletCount; i++) {
      const x = Math.round(sim.bx[i]), y = Math.round(sim.by[i]);
      if (sim.bkind[i] === 4) {
        g.fillStyle = '#2fa36b';
        g.fillRect(x - 2, y - 1, 4, 3);
        g.fillRect(x - 1, y - 2, 2, 5);
        g.fillStyle = (t >> 2) & 1 ? '#f1e08a' : '#7df29a';
        g.fillRect(x - 1, y - 1, 2, 2);
      } else if (sim.bkind[i] === 2) {
        g.fillStyle = '#e2622e';
        g.fillRect(x - 2, y - 2, 5, 5);
        g.fillStyle = '#f1e08a';
        g.fillRect(x - 1, y - 1, 3, 3);
      } else if (sim.bkind[i] === 3) {
        g.fillStyle = '#c9b37e';
        g.fillRect(x - 2, y - 1, 4, 7);
        g.fillStyle = '#ffffff';
        g.fillRect(x - 1, y - 1, 2, 3);
      } else if (sim.bkind[i] === 1) {
        g.fillStyle = '#5ef2ff';
        g.fillRect(x - 2, y - 1, 4, 3);
        g.fillRect(x - 1, y - 2, 2, 5);
        g.fillStyle = '#ffffff';
        g.fillRect(x - 1, y - 1, 2, 2);
      } else {
        g.fillStyle = '#5ef2ff';
        g.fillRect(x - 1, y, 2, 5);
        g.fillStyle = '#ffffff';
        g.fillRect(x - 1, y, 2, 2);
      }
    }

    this.aim = sim.ship.smashCd === 0 ? input.smashPreview : null;
    this.drawShip(sim, fx, t);

    // Enemy bullets: one hot hue, always on top.
    for (let i = 0; i < sim.enemyBulletCount; i++) {
      const x = Math.round(sim.ebx[i]), y = Math.round(sim.eby[i]);
      g.fillStyle = '#ff2e6c';
      g.fillRect(x - 2, y - 1, 5, 3);
      g.fillRect(x - 1, y - 2, 3, 5);
      g.fillStyle = (t >> 2) & 1 ? '#ffffff' : '#ff7aa8';
      g.fillRect(x - 1, y - 1, 3, 3);
    }

    // Particles, rings.
    for (let i = 0; i < fx.count; i++) {
      const sz = fx.plife[i] < 6 ? Math.min(2, fx.psize[i]) : fx.psize[i];
      g.fillStyle = fx.pcolor[i];
      g.fillRect(Math.round(fx.px[i]) - (sz >> 1), Math.round(fx.py[i]) - (sz >> 1), sz, sz);
    }
    for (const r of fx.rings) {
      g.fillStyle = r.r > r.max * 0.6 ? r.color : '#ffffff';
      const n = Math.max(12, Math.floor(r.r * 1.6));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        g.fillRect(Math.round(r.x + Math.cos(a) * r.r), Math.round(r.y + Math.sin(a) * r.r), 2, 2);
      }
    }
    for (const b of fx.beams) {
      g.fillStyle = b.life > b.max * 0.5 ? '#ffffff' : b.color;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x2 - b.x1, b.y2 - b.y1) / 2));
      for (let k = 0; k <= n; k++) {
        g.fillRect(Math.round(b.x1 + ((b.x2 - b.x1) * k) / n) - (b.w >> 1), Math.round(b.y1 + ((b.y2 - b.y1) * k) / n), b.w, 2);
      }
    }
    g.restore();

    // Fog mutator: the top of the screen is murk; things loom out of it.
    if (sim.has('fog')) {
      g.fillStyle = BIOMES[sim.biome].bg;
      for (let k = 0; k < 9; k++) {
        g.globalAlpha = 0.97 - k * 0.1;
        g.fillRect(0, 17 + k * 18 + Math.round(Math.sin(t * 0.03 + k) * 3), VIEW_W, 19);
      }
      g.globalAlpha = 1;
    }

    // Rampage: the edges of the screen burn cyan.
    if (sim.rampage > 0) {
      g.globalAlpha = 0.25 + 0.15 * Math.sin(t * 0.5);
      g.fillStyle = '#5ef2ff';
      g.fillRect(0, 17, 3, VIEW_H);
      g.fillRect(VIEW_W - 3, 17, 3, VIEW_H);
      g.fillRect(0, VIEW_H - 3, VIEW_W, 3);
      g.globalAlpha = 1;
    }

    if (fx.flash > 0) {
      g.globalAlpha = Math.min(0.6, fx.flash);
      g.fillStyle = fx.flashColor;
      g.fillRect(0, 0, VIEW_W, VIEW_H);
      g.globalAlpha = 1;
    }
    if (sim.swap) {
      g.fillStyle = 'rgba(11,13,26,0.55)';
      g.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    // Relics can be spent: reroll a floating boss cache (1), or fully restore the Mend target (3).
    const cacheUp = !!sim.boss && sim.boss.cacheGroup > 0 && !sim.boss.rerolled && sim.pickups.some((p) => p.group === sim.boss!.cacheGroup);
    this.relicReady = (cacheUp && sim.relics >= T.relic.rerollCost) || (!cacheUp && sim.relics >= T.relic.restoreCost && mendTarget(sim) >= 0);
    const mt = mendTarget(sim);
    this.relicUrgent = cacheUp || (mt >= 0 && sim.ship.grafts[mt]!.dur / sim.ship.grafts[mt]!.max < 0.35);
    if (this.relicReady && !sim.swap) {
      const how = input.touchSeen ? '' : ' (E)';
      this.text((cacheUp ? 'RELIC: REROLL THE CACHE' : 'RELICS: FULL REPAIR') + how, VIEW_W / 2, 36, (t >> 3) & 1 ? '#ffd700' : '#f1e08a', 'center');
    }
    this.drawHud(sim, fx, t);
    this.drawControls(input, muted, dbg.on, !!sim.swap);
    if (sim.swap) this.drawSwap(sim, t);
    if (dbg.on) this.drawDebug(sim, fx, dbg);
  }

  /** Overlays for cells that do things: reactor glow, turret telegraph, core shield, crate glint. */
  private drawOccupants(sim: Sim, t: number, gridY: number): void {
    const g = this.ctx;
    const w = sim.world;
    const pulse = (Math.sin(t * 0.15) + 1) * 0.5;
    const shielded = !!sim.boss && sim.boss.gens > 0;
    for (let i = 0; i < w.mat.length; i++) {
      const m = w.mat[i];
      if (m !== REACTOR && m !== TURRET && m !== BOSSCORE && m !== CACHE && m !== VENT && m !== GRAB && m !== NEST && m !== SHUTTER && m !== MIRROR) continue;
      const c = i % COLS;
      const x = c * CELL + WORLD_X0, y = ((i / COLS) | 0) * CELL + gridY;
      if (m === REACTOR) {
        g.fillStyle = pulse > 0.5 ? '#ffffff' : '#5ef2ff';
        g.fillRect(x + 3, y + 3, 2, 2);
      } else if (m === NEST) {
        // Something moves inside.
        g.fillStyle = (t + c * 7) % 30 < 15 ? '#f1e08a' : '#7df29a';
        g.fillRect(x + 3 + (((t + c * 3) >> 4) & 1), y + 3, 2, 2);
      } else if (m === SHUTTER) {
        if (shutterOpen(sim)) {
          g.fillStyle = '#0b0d1a';
          g.fillRect(x + 1, y + 1, 6, 6);
          g.fillStyle = (t >> 2) & 1 ? '#5ef2ff' : '#2ab8e6';
          g.fillRect(x + 2, y + 2, 4, 4);
          g.fillStyle = '#ffffff';
          g.fillRect(x + 3, y + 3, 2, 2);
        } else {
          // About to open: the slats flicker.
          const left = T.enemy.shutterPeriod - (sim.frame % T.enemy.shutterPeriod);
          if (left < 40 && (left >> 2) & 1) g.drawImage(this.atlas.tiles, 24, m * 8, 8, 8, x, y, 8, 8);
        }
      } else if (m === MIRROR) {
        const k = (t + c * 9 + ((i / COLS) | 0) * 5) % 64;
        if (k < 6) {
          g.fillStyle = '#ffffff';
          g.fillRect(x + k, y + k, 2, 2);
        }
      } else if (m === TURRET) {
        const left = turretLeft(sim, c);
        if (left < T.enemy.turretWarn && (left >> 2) & 1) g.drawImage(this.atlas.tiles, 24, m * 8, 8, 8, x, y, 8, 8);
      } else if (m === VENT) {
        // Glows before it pours. In a slag wave, the vents over the safe gap stay dark.
        const b = sim.boss;
        const hot = b?.entered ? b.waveT > 0 && Math.abs(x + 4 - b.waveGap) > 24 : ventLeft(sim, c) < T.enemy.ventWarn;
        if (hot && (t >> 2) & 1) {
          g.drawImage(this.atlas.tiles, 24, m * 8, 8, 8, x, y, 8, 8);
          g.fillStyle = '#ff2e6c';
          g.fillRect(x + 3, y + 8, 2, 3);
        }
      } else if (m === GRAB) {
        const left = grabLeft(sim, c);
        if (left >= 0 && left < T.enemy.grabWarn && (left >> 2) & 1) g.drawImage(this.atlas.tiles, 24, m * 8, 8, 8, x, y, 8, 8);
      } else if (m === BOSSCORE) {
        if (shielded) {
          g.fillStyle = (t >> 2) & 1 ? '#7df29a' : '#2fa36b';
          g.fillRect(x, y, 8, 1);
          g.fillRect(x, y + 7, 8, 1);
          g.fillRect(x, y, 1, 8);
          g.fillRect(x + 7, y, 1, 8);
        } else {
          const b = sim.boss;
          if (b && b.hurt > 0) {
            // Flinch: the core whites out and its frame jumps.
            g.fillStyle = b.hurt > 6 ? '#ffffff' : '#ff7aa8';
            g.fillRect(x, y, 8, 8);
            g.fillStyle = '#ff2e6c';
            g.fillRect(x + 2 + (t & 1), y + 2 + ((t >> 1) & 1), 3, 3);
          } else {
            // Exposed: it throbs, faster the less it has left.
            const frac = b && b.coreMax ? b.coreHp / b.coreMax : 1;
            const beat = Math.sin(t * (0.2 + (1 - frac) * 0.4));
            if (beat > 0.2) {
              g.fillStyle = beat > 0.8 ? '#ffffff' : '#ff7aa8';
              g.fillRect(x + 3, y + 3, 2, 2);
              g.fillRect(x, y, 8, 1), g.fillRect(x, y + 7, 8, 1);
            }
          }
        }
      } else if ((t + c * 5) % 40 < 5) {
        g.fillStyle = '#ffffff';
        g.fillRect(x + 1 + ((t >> 1) % 5), y + 1, 1, 1);
        g.fillRect(x, y, 8, 1);
      }
    }
  }

  /** Slag wave warning: mark the lane that will stay clear. */
  private drawWaveGap(sim: Sim, t: number): void {
    const b = sim.boss;
    if (!b || b.waveT <= 0) return;
    const g = this.ctx;
    const y0 = sim.world.cellY(b.bottomRow + 1);
    g.fillStyle = (t >> 2) & 1 ? '#7df29a' : '#2fa36b';
    for (let y = y0 + ((t * 2) % 12); y < VIEW_H; y += 12) {
      g.fillRect(Math.round(b.waveGap - 24), y, 1, 6);
      g.fillRect(Math.round(b.waveGap + 24), y, 1, 6);
    }
    this.text('SAFE', b.waveGap, y0 + 6, '#7df29a', 'center');
  }

  private graftSprite(gr: Graft, left: boolean): HTMLCanvasElement {
    return this.atlas.sprites[gr.def.id + (left ? '_l' : '')];
  }

  private drawHusksAndPickups(sim: Sim, t: number): void {
    const g = this.ctx;
    for (const h of sim.husks) {
      if (h.life < 120 && (h.life >> 2) & 1) continue;
      const x = Math.round(h.x) - 4, y = Math.round(h.y) - 4;
      // Tumbling: flip between the two mirrored frames.
      g.drawImage(this.graftSprite(h.graft, (t >> 3) & 1 ? true : false), x, y);
      g.drawImage(this.cracks[1], x, y);
      g.fillStyle = (t >> 3) & 1 ? '#ffb347' : '#6b7694';
      g.fillRect(x - 2, y - 2, 2, 1);
      g.fillRect(x + 8, y + 9, 2, 1);
    }
    sim.pickups.forEach((p, k) => {
      if (p.life < 150 && (p.life >> 2) & 1) return;
      const col = rarityColor(p.graft.rarity);
      const x = Math.round(p.x), y = Math.round(p.y + Math.sin(t * 0.08 + p.x) * 2);
      // Pickups pulse.
      this.circle(x, y, 9 + ((t >> 3) & 1), col);
      g.fillStyle = 'rgba(11,13,26,0.8)';
      g.fillRect(x - 6, y - 6, 12, 12);
      g.drawImage(this.graftSprite(p.graft, false), x - 4, y - 4);
      // Neighbours in a boss cache stagger their labels so the names stay readable.
      this.text(p.graft.def.name, x, y - (k & 1 ? 27 : 19), col, 'center');
      const tag = graftTag(p.graft);
      const lx = Math.max((tag.length * 2) + 2, Math.min(VIEW_W - tag.length * 2 - 2, x));
      this.text(tag, lx, y + (k & 1 ? 21 : 13), '#949db5', 'center');
    });
  }

  private drawVacuum(sim: Sim, t: number): void {
    const g = this.ctx;
    const { x, y } = sim.ship;
    const R = T.vacuum.range * shipMods(sim).vacRange;
    // Only shows while there is something in reach to pull in.
    let busy = false;
    for (let i = 0; i < sim.debrisCount && !busy; i++) busy = sim.dlife[i] < 1000 && Math.hypot(sim.dx[i] - x, sim.dy[i] - y) < R;
    if (!busy || sim.ship.dashT > 0) return;
    // Faint rings closing on the Core.
    for (let k = 0; k < 2; k++) {
      const r = R - ((t * 1.2 + k * (R / 2)) % R);
      if (r < 12) continue;
      g.fillStyle = r > R * 0.5 ? '#1b3f8f' : '#1f6fd1';
      const n = Math.floor(r * 1.2);
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2 + t * 0.01;
        g.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 1, 1);
      }
    }
  }

  private drawShip(sim: Sim, fx: Fx, t: number): void {
    const g = this.ctx;
    const s = sim.ship;
    for (const tr of fx.trail) {
      g.globalAlpha = tr.life / 12;
      g.drawImage(this.look[1], Math.round(tr.x) - 8, Math.round(tr.y) - 8);
    }
    g.globalAlpha = 1;
    const cx = Math.round(s.x), cy = Math.round(s.y);

    // Smoke and sparks from badly worn grafts keep going even through the i-frame blink.
    s.grafts.forEach((gr, i) => {
      if (!gr) return;
      const pct = gr.dur / gr.max;
      if (pct < 0.33 && Math.random() < (pct < 0.1 ? 0.5 : 0.2)) {
        const spark = Math.random() < 0.4;
        fx.spawn(cx + SLOTS[i].ox + (Math.random() - 0.5) * 6, cy + SLOTS[i].oy, (Math.random() - 0.5) * (spark ? 2 : 0.4), spark ? -1 : 0.5,
          spark ? 8 : 20, spark ? '#f1e08a' : Math.random() < 0.5 ? '#4b5676' : '#343d5c', spark ? 1 : 2);
      }
    });

    // Engine trail: embers that cool as they fall behind.
    if ((t & 1) === 0) {
      const side = (t >> 1) & 1 ? -3 : 2;
      fx.spawn(cx + side, cy + 9, (Math.random() - 0.5) * 0.3, 0.9 + Math.random() * 0.6, 9 + (s.moving ? 5 : 0), Math.random() < 0.5 ? '#e2622e' : '#ffb347', 1);
    }

    if (s.iframes > 0 && (t >> 1) & 1) return;
    const x = cx - 8, y = cy - 8;
    // Thruster flicker.
    const fl = 2 + ((t >> 1) % 3);
    g.fillStyle = '#ffb347';
    g.fillRect(x + 5, y + 14, 1, fl);
    g.fillRect(x + 10, y + 14, 1, fl);
    g.fillStyle = '#f1e08a';
    g.fillRect(x + 5, y + 14, 1, 1);
    g.fillRect(x + 10, y + 14, 1, 1);

    // Grafts: the ship is what is bolted to it.
    s.grafts.forEach((gr, i) => {
      if (!gr) return;
      const gx = cx + SLOTS[i].ox - 4, gy = cy + SLOTS[i].oy - 4;
      const pct = gr.dur / gr.max;
      g.drawImage(this.graftSprite(gr, SLOTS[i].ox < 0), gx, gy);
      if (pct < 0.66) g.drawImage(this.cracks[pct < 0.33 ? 1 : 0], gx, gy);
      if (pct < 0.1 && (t >> 2) & 1) g.drawImage(this.atlas.flash[gr.def.id], gx, gy);
    });
    // Gun drones fly formation; an Ion Shroud that is up shows as a bubble.
    for (const gr of s.grafts) {
      if (gr?.def.weapon?.emitters) for (const m of gr.def.weapon.emitters) g.drawImage(this.atlas.sprites.gdrone, cx + m[0] - 3, cy + m[1] - 3 + Math.round(Math.sin(t * 0.1 + m[0]) * 1.5));
      if (gr?.def.passive?.shroud && gr.charge === 0) this.circle(cx, cy, 19 + ((t >> 3) & 1), (t >> 2) & 1 ? '#9a6cf0' : '#5b3aa8');
      if (gr?.def.passive?.exhaust && s.moving) {
        g.fillStyle = (t >> 1) & 1 ? '#ffb347' : '#f1e08a';
        g.fillRect(cx - 2, cy + 17, 4, 6 + (t % 5));
      }
    }
    // Orbit Blades circle the hull.
    for (const b of orbitBlades(sim)) g.drawImage(this.atlas.sprites.blade, Math.round(b.x) - 2, Math.round(b.y) - 2);
    if (sim.rampage > 0) {
      // Rampage: the Core swells to 1.5x and burns white-hot.
      const img = (t >> 1) & 1 ? this.look[1] : this.look[0];
      g.drawImage(img, 0, 0, 16, 16, cx - 12, cy - 12, 24, 24);
      this.circle(cx, cy, 16 + (t % 6), '#5ef2ff');
    } else g.drawImage(s.dashT > 0 ? this.look[1] : this.look[0], x, y);

    // Holding Smash: an arrow shows where it will go, and grows as it charges.
    const aim = this.aim;
    if (aim) {
      const hot = aim.charge >= 1;
      const reach = 16 + Math.round(aim.charge * 26);
      for (let d = 12; d <= reach; d += 3) {
        g.fillStyle = hot && (t >> 1) & 1 ? '#ffffff' : d > 26 ? '#ffb347' : '#f1e08a';
        g.fillRect(Math.round(cx + aim.x * d) - 1, Math.round(cy + aim.y * d) - 1, 2, 2);
      }
      const hx = cx + aim.x * (reach + 3), hy = cy + aim.y * (reach + 3);
      g.fillStyle = hot ? '#ffffff' : '#ffb347';
      g.fillRect(Math.round(hx) - 2, Math.round(hy) - 2, 4, 4);
      for (const sg of [-1, 1]) g.fillRect(Math.round(hx - aim.x * 4 + -aim.y * sg * 4) - 1, Math.round(hy - aim.y * 4 + aim.x * sg * 4) - 1, 2, 2);
      if (aim.charge > 0) this.circle(cx, cy, 13 + Math.round(aim.charge * 5), hot ? ((t >> 1) & 1 ? '#ffffff' : '#ffb347') : '#e2622e');
    }

    // Smash cooldown: a pip bar under the hull.
    if (s.smashCd > 0) {
      const wBar = Math.round(10 * (1 - s.smashCd / s.smashMax));
      g.fillStyle = '#343d5c';
      g.fillRect(x + 3, y + 22, 10, 1);
      g.fillStyle = '#ffb347';
      g.fillRect(x + 3, y + 22, wBar, 1);
    }
  }

  private drawHud(sim: Sim, fx: Fx, t: number): void {
    const g = this.ctx;
    g.fillStyle = 'rgba(11,13,26,0.78)';
    g.fillRect(0, 0, VIEW_W, 17);
    // Progress readout: Altitude and Sector.
    this.text('ALT', 3, 3, '#949db5');
    this.text(String(Math.floor(sim.altitude / CELL)).padStart(5, '0'), 17, 3, '#ffffff');
    this.text('S' + sim.sector, 40, 3, '#5ef2ff');
    this.text('SCRAP', 3, 10, '#949db5');
    this.text(String(sim.scrap).padStart(2, '0'), 25, 10, sim.scrap >= T.cargo.maxScrap ? '#ffb347' : '#f1e08a');
    // Mend bank: fills with every 20 Scrap collected.
    g.fillStyle = '#232a47';
    g.fillRect(35, 10, 22, 5);
    g.fillStyle = '#7df29a';
    g.fillRect(36, 11, Math.round((20 * Math.min(sim.mendBank, T.graft.mendScrap)) / T.graft.mendScrap), 3);

    this.text(String(sim.tonnage), VIEW_W - 3, 3, '#ffffff', 'right');
    // Rampage meter: fills from Cells, glows when ready, drains while rampaging.
    const full = sim.meter >= T.cargo.meterMax;
    g.fillStyle = full && (t >> 3) & 1 ? '#5ef2ff' : '#232a47';
    g.fillRect(METER.x - 1, METER.y - 1, METER.w, METER.h);
    g.fillStyle = '#0b0d1a';
    g.fillRect(METER.x, METER.y, METER.w - 2, METER.h - 2);
    if (sim.rampage > 0) {
      g.fillStyle = (t >> 1) & 1 ? '#ffffff' : '#ffb347';
      g.fillRect(METER.x + 1, METER.y + 1, Math.round(((METER.w - 4) * sim.rampage) / T.rampage.frames), METER.h - 4);
    } else {
      g.fillStyle = full ? ((t >> 3) & 1 ? '#ffffff' : '#5ef2ff') : '#2ab8e6';
      g.fillRect(METER.x + 1, METER.y + 1, Math.round(((METER.w - 4) * sim.meter) / T.cargo.meterMax), METER.h - 4);
    }
    this.text(sim.rampage > 0 ? 'RAMPAGE' : full ? 'RAMPAGE!' : 'CELLS', METER.x - 4, 10, full || sim.rampage > 0 ? '#5ef2ff' : '#949db5', 'right');
    // Relics.
    if (sim.relics > 0) {
      g.fillStyle = '#ffd700';
      g.fillRect(62, 11, 3, 3);
      g.fillRect(63, 10, 1, 5);
      this.text('x' + sim.relics, 67, 10, '#ffd700');
    }

    // Set bonuses in force, down the left edge.
    sim.syn.active.forEach((a, k) => this.text(a.def.name + (a.tier > 1 ? ' II' : ''), 4, 62 + k * 7, a.tier > 1 ? '#ffffff' : '#7df29a'));

    const hv = sim.havoc;
    if (hv > 1) {
      const hot = hv >= 6 ? '#ff7aa8' : hv >= 3 ? '#ffb347' : '#f1e08a';
      this.text('HAVOC x' + hv, VIEW_W / 2, 3, hot, 'center');
      // Heat: one star per level of attention the chain is drawing.
      const heat = sim.heat;
      for (let k = 0; k < 5; k++) {
        g.fillStyle = k < heat ? ((t >> 3) & 1 && k === heat - 1 ? '#ffffff' : '#ff2e6c') : '#2a3150';
        const sx = VIEW_W / 2 - 14 + k * 6;
        g.fillRect(sx + 1, 14, 3, 5), g.fillRect(sx, 15, 5, 3);
      }
      g.fillStyle = hot;
      g.fillRect(VIEW_W / 2 - 16, 11, Math.round((32 * sim.havocTimer) / T.havoc.decayFrames), 2);
    }

    // Graft icons: one per slot, with a durability bar. Bright frame = Mend focus.
    const target = mendTarget(sim);
    for (let i = 0; i < SLOTS.length; i++) {
      const gr = sim.ship.grafts[i];
      const x = iconX(i), y = ICON.y;
      const focus = sim.ship.mendFocus === i;
      const pct = gr ? gr.dur / gr.max : 0;
      const danger = gr && pct < 0.1 && (t >> 2) & 1;
      g.fillStyle = danger ? '#ff2e6c' : focus ? '#7df29a' : gr ? rarityColor(gr.rarity) : '#232a47';
      g.fillRect(x, y, ICON.size, ICON.size);
      g.fillStyle = '#0b0d1a';
      g.fillRect(x + 1, y + 1, ICON.size - 2, ICON.size - 2);
      if (!gr) {
        this.text(SLOTS[i].label, x + 6, y + 4, '#343d5c');
        continue;
      }
      g.drawImage(this.graftSprite(gr, SLOTS[i].ox < 0), x + 3, y + 2);
      g.fillStyle = '#232a47';
      g.fillRect(x + 2, y + 11, 11, 2);
      g.fillStyle = pct < 0.1 ? '#ff2e6c' : pct < 0.33 ? '#ffb347' : pct < 0.66 ? '#f1e08a' : '#7df29a';
      g.fillRect(x + 2, y + 11, Math.max(1, Math.round(11 * pct)), 2);
      // A small tick marks where the next Mend will go.
      if (target === i) {
        g.fillStyle = '#7df29a';
        g.fillRect(x + 6, y + ICON.size + 1, 3, 1);
        g.fillRect(x + 7, y + ICON.size + 2, 1, 1);
      }
    }

    // Boss bar.
    const b = sim.boss;
    if (b?.entered && !b.dying) {
      const y = 42;
      this.text(b.def.name, VIEW_W / 2, y, '#ff7aa8', 'center');
      const jx = b.hurt > 0 ? ((t & 1) * 2 - 1) : 0;
      g.fillStyle = b.hurt > 6 ? '#ffffff' : '#232a47';
      g.fillRect(55 + jx, y + 7, 160, 5);
      const frac = b.coreMax ? b.coreHp / b.coreMax : 1;
      g.fillStyle = b.gens > 0 ? '#2fa36b' : b.hurt > 0 || (frac < 0.5 && (t >> 3) & 1) ? '#ffffff' : '#ff2e6c';
      g.fillRect(56 + jx, y + 8, Math.round(158 * frac), 3);
      // Quarter marks: each one crossed is a core break.
      g.fillStyle = '#0b0d1a';
      for (let k = 1; k < 4; k++) g.fillRect(56 + Math.round((158 * k) / 4), y + 8, 1, 3);
      // Wings it still has in reserve.
      for (let k = 0; k < b.reserve; k++) {
        g.fillStyle = '#ffb347';
        g.fillRect(219 + k * 5, y + 7, 3, 5);
      }
      const flying = wingInFlight(sim);
      if (flying && (t >> 3) & 1) this.text('WING INBOUND', VIEW_W / 2, y + 14, '#ffb347', 'center');
      else if (flying) {}
      else if (b.gens > 0) this.text('SHIELDED - ' + b.gens + ' ' + b.def.shieldName + (b.gens > 1 ? 'S' : ''), VIEW_W / 2, y + 14, '#7df29a', 'center');
      else if (b.locked) {
        const card = b.open && b.actT >= 0 && b.deck.length ? TACTIC_INFO[b.deck[b.act % b.deck.length] as Tactic].name : b.loose ? 'CORE LOOSE' : 'CORE EXPOSED';
        this.text(card, VIEW_W / 2, y + 14, (t >> 2) & 1 ? '#ffffff' : '#ff2e6c', 'center');
        if (b.reserve > 0 && !b.loose) {
          // How long before the next wing is sent for.
          const left = Math.max(0, 1 - b.exposeT / exposeWindow(sim));
          g.fillStyle = '#ffb347';
          g.fillRect(VIEW_W / 2 - 30, y + 24, Math.round(60 * left), 1);
        }
      }
    }

    // Demolition Site: integrity bar with the goal marked, and the clock.
    const st = sim.site;
    if (st?.locked && !st.done) {
      const y = 42;
      const secs = Math.ceil(st.timer / 60);
      this.text('DEMOLITION SITE', 55, y, '#ffd700');
      this.text(String(secs).padStart(2, '0') + 'S', 215, y, secs <= 10 && (t >> 3) & 1 ? '#ff2e6c' : '#ffffff', 'right');
      g.fillStyle = '#232a47';
      g.fillRect(55, y + 7, 160, 5);
      g.fillStyle = '#ffb347';
      g.fillRect(56, y + 8, Math.round(158 * Math.min(1, st.integrity)), 3);
      g.fillStyle = '#ffffff';
      g.fillRect(56 + Math.round(158 * sim.director.siteGoal), y + 6, 1, 7);
      this.text('WRECK IT TO THE LINE - OR KILL EVERY TURRET', VIEW_W / 2, y + 14, '#949db5', 'center');
      if (st.stage > 1) this.text('FIGHTER WAVE ' + st.stage + ' OF ' + T.run.siteWaveStages, VIEW_W / 2, y + 22, (t >> 3) & 1 ? '#ff2e6c' : '#ff7aa8', 'center');
    }

    // Banner.
    const bn = fx.banner;
    if (bn && !sim.swap) {
      const a = Math.min(1, bn.life / 30, (170 - bn.life) / 12);
      g.globalAlpha = Math.max(0, a);
      g.fillStyle = 'rgba(11,13,26,0.7)';
      g.fillRect(0, 150, VIEW_W, 34);
      this.text(bn.text, VIEW_W / 2, 156, bn.text === 'WARNING' || bn.text === 'TITAN' ? '#ff2e6c' : bn.text === 'UNLOCKED' ? '#ffd700' : '#ffffff', 'center', 2);
      this.text(bn.sub, VIEW_W / 2, 172, '#949db5', 'center');
      const rec = this.records;
      if (rec && sim.frame < 200 && rec.bestAltitude > 0) {
        this.text(`BEST ALT ${rec.bestAltitude}   BEST TONNAGE ${rec.bestTonnage}   BOSSES ${rec.bossKills}`, VIEW_W / 2, 190, '#ffd700', 'center');
      }
      g.globalAlpha = 1;
    }
    if (this.hintAlpha > 0 && sim.frame > 60 * 14) this.hintAlpha -= 0.01;
    // Active mutators, once the biomes have looped.
    if (sim.mutators.length && this.hintAlpha <= 0) {
      this.text('LOOP ' + (sim.loop + 1) + ': ' + sim.mutators.map((m) => MUTATOR_NAMES[m]).join(', '), 3, VIEW_H - 7, '#9a6cf0');
    }
  }

  /** Slot full: pick what to replace, or keep what you have. Time runs at 20% while this is up. */
  private drawSwap(sim: Sim, t: number): void {
    const g = this.ctx;
    const sw = sim.swap!;
    const inc = sw.pickup.graft;
    const col = rarityColor(inc.rarity);
    this.text('SLOT FULL', VIEW_W / 2, 150, '#ffffff', 'center', 2);
    this.text('NEW: ' + inc.def.name, VIEW_W / 2, 166, col, 'center');
    this.text(inc.def.role, VIEW_W / 2, 174, '#c6cbd9', 'center');
    const notes = [...(inc.quirk ? [QUIRKS.find((q) => q.id === inc.quirk)!] : []), ...inc.affixes];
    this.text(RARITIES[inc.rarity].name + (notes.length ? '' : ' - NO AFFIXES'), VIEW_W / 2, 184, col, 'center');
    notes.forEach((a, k) => this.text(a.name + ': ' + a.text, VIEW_W / 2, 192 + k * 7, '#f1e08a', 'center'));
    for (const c of swapCards(sw.slots)) {
      const gr = c.slot >= 0 ? sim.ship.grafts[c.slot] : null;
      g.fillStyle = c.slot < 0 ? '#4b5676' : (t >> 3) & 1 ? '#ffffff' : '#ffb347';
      g.fillRect(c.x, c.y, c.w, c.h);
      g.fillStyle = '#151a30';
      g.fillRect(c.x + 1, c.y + 1, c.w - 2, c.h - 2);
      const mid = c.x + c.w / 2;
      if (!gr) {
        this.text('KEEP', mid, c.y + 14, '#c6cbd9', 'center');
        this.text('MINE', mid, c.y + 22, '#c6cbd9', 'center');
        this.text('X', mid, c.y + 36, '#4b5676', 'center');
        continue;
      }
      g.drawImage(this.graftSprite(gr, false), 0, 0, 8, 8, mid - 8, c.y + 4, 16, 16);
      const name = gr.def.name.split(' ');
      name.forEach((part, k) => this.text(part, mid, c.y + 23 + k * 6, rarityColor(gr.rarity), 'center'));
      if (gr.affixes.length || gr.quirk) this.text('+' + (gr.affixes.length + (gr.quirk ? 1 : 0)), c.x + c.w - 4, c.y + 4, '#f1e08a', 'right');
      const pct = gr.dur / gr.max;
      g.fillStyle = '#232a47';
      g.fillRect(c.x + 6, c.y + 38, c.w - 12, 3);
      g.fillStyle = pct < 0.33 ? '#ffb347' : '#7df29a';
      g.fillRect(c.x + 6, c.y + 38, Math.round((c.w - 12) * pct), 3);
      this.text(String(c.slot + 1), c.x + 4, c.y + 4, '#4b5676');
    }
  }

  private relicReady = false;
  private aim: { x: number; y: number; charge: number } | null = null;

  /** Worn graft the Relics would repair is close to breaking: the gold border pulses. */
  private relicUrgent = false;

  /** A frame around the whole screen: cyan while Rampage is ready, gold (inside it) while Relics can be spent. */
  private drawReadyBorder(rampage: boolean): void {
    const g = this.ctx, t = this.tick;
    const frame = (inset: number, w: number, color: string, alpha: number) => {
      g.globalAlpha = alpha;
      g.fillStyle = color;
      g.fillRect(inset, inset, VIEW_W - inset * 2, w);
      g.fillRect(inset, VIEW_H - inset - w, VIEW_W - inset * 2, w);
      g.fillRect(inset, inset, w, VIEW_H - inset * 2);
      g.fillRect(VIEW_W - inset - w, inset, w, VIEW_H - inset * 2);
    };
    if (rampage) {
      const beat = 0.5 + 0.5 * Math.sin(t * 0.2);
      frame(0, 2, '#5ef2ff', 0.55 + 0.45 * beat);
      frame(2, 2, '#5ef2ff', 0.25 * beat);
      // Marching lights run round the frame toward the button.
      g.globalAlpha = 1;
      g.fillStyle = '#ffffff';
      for (let k = 0; k < 12; k++) {
        const y = (k * 40 + t * 2) % VIEW_H;
        g.fillRect(0, y, 2, 6);
        g.fillRect(VIEW_W - 2, VIEW_H - y - 6, 2, 6);
      }
    }
    if (this.relicReady) {
      const inset = rampage ? 5 : 0;
      const beat = this.relicUrgent ? ((t >> 3) & 1 ? 1 : 0.35) : 0.55 + 0.2 * Math.sin(t * 0.1);
      frame(inset, 1, '#ffd700', beat);
      // Gold corner brackets.
      g.globalAlpha = Math.min(1, beat + 0.3);
      for (const [cx, cy] of [[inset, inset], [VIEW_W - inset, inset], [inset, VIEW_H - inset], [VIEW_W - inset, VIEW_H - inset]]) {
        const sx = cx < VIEW_W / 2 ? 1 : -1, sy = cy < VIEW_H / 2 ? 1 : -1;
        g.fillRect(sx > 0 ? cx : cx - 14, sy > 0 ? cy : cy - 3, 14, 3);
        g.fillRect(sx > 0 ? cx : cx - 3, sy > 0 ? cy : cy - 14, 3, 14);
      }
    }
    g.globalAlpha = 1;
  }

  private drawControls(input: InputManager, muted: boolean, dbgOn: boolean, swapping: boolean): void {
    const g = this.ctx;
    if (!swapping) this.drawReadyBorder(input.rampageReady);
    for (const b of BUTTONS) {
      if (b.touchOnly && !input.touchSeen) continue;
      if (b.id === 'relic') {
        // Only while Relics can be spent: a gold, pulsing button.
        if (!this.relicReady) continue;
        const beat = (this.tick >> 3) & 1;
        g.globalAlpha = 0.9;
        this.circle(b.x, b.y, b.r + (beat ? 1 : 0), beat ? '#ffffff' : '#ffd700');
        this.circle(b.x, b.y, b.r - 3, '#3a2f0a');
        this.text('RELIC', b.x, b.y - 2, '#ffd700', 'center');
        continue;
      }
      if (b.id === 'rampage') {
        // Only while the meter is full: a bright, pulsing button by the right thumb.
        if (!input.rampageReady) continue;
        const beat = (this.tick >> 3) & 1;
        g.globalAlpha = 0.9;
        this.circle(b.x, b.y, b.r + (beat ? 1 : 0), beat ? '#ffffff' : '#5ef2ff');
        this.circle(b.x, b.y, b.r - 3, '#12304a');
        this.text('RAM', b.x, b.y - 6, '#5ef2ff', 'center');
        this.text('PAGE', b.x, b.y + 1, '#5ef2ff', 'center');
        continue;
      }
      const on =
        (b.id === 'smash' && !!input.smashHold) || (b.id === 'auto' && input.autoFire) ||
        (b.id === 'snd' && !muted) || (b.id === 'dbg' && dbgOn);
      g.globalAlpha = b.touchOnly ? 0.45 : 0.8;
      if (b.touchOnly) {
        this.circle(b.x, b.y, b.r, on ? '#5ef2ff' : '#6b7694');
        if (on) this.circle(b.x, b.y, b.r - 3, '#2ab8e6');
        // The Smash button fills as it charges.
        if (b.id === 'smash' && input.smashCharge > 0) this.circle(b.x, b.y, Math.round((b.r - 4) * input.smashCharge), input.smashCharge >= 1 ? '#ffffff' : '#ffb347');
      } else {
        g.fillStyle = on ? '#343d5c' : '#151a30';
        g.fillRect(b.x - 10, b.y - 5, 20, 10);
      }
      this.text(b.id === 'snd' ? this.soundLabel : b.label, b.x, b.y - 2, on ? '#ffffff' : '#949db5', 'center');
    }
    const s = input.stick;
    if (s && input.touchSeen) {
      g.globalAlpha = 0.4;
      this.circle(s.ox, s.oy, 26, '#6b7694');
      g.fillStyle = '#c6cbd9';
      g.fillRect(Math.round(s.ox + s.x * 26) - 4, Math.round(s.oy + s.y * 26) - 4, 8, 8);
    }
    g.globalAlpha = 1;
    if (this.hintAlpha > 0 && !swapping) {
      g.globalAlpha = Math.max(0, this.hintAlpha);
      const lines = input.touchSeen
        ? ['DRAG LEFT THUMB TO FLY', 'TAP SMASH: DASH WHERE YOU STEER', 'HOLD SMASH: DRAG TO AIM, LET GO TO HIT', 'SCRAP YOU FLY NEAR MENDS YOUR GRAFTS', 'TAP THE CELLS METER WHEN IT GLOWS: RAMPAGE']
        : ['WASD MOVE   J FIRE   L SMASH (HOLD TO CHARGE)', 'SPACE RAMPAGE (FULL METER)   E SPEND RELICS', '1-6 MEND FOCUS   R RESTART   F AUTOFIRE   H HANGAR'];
      lines.forEach((l, i) => this.text(l, VIEW_W / 2, (input.touchSeen ? 250 : 446) + i * 8, '#6b7694', 'center'));
      g.globalAlpha = 1;
    }
  }

  private circle(cx: number, cy: number, r: number, color: string): void {
    const g = this.ctx;
    g.fillStyle = color;
    const n = Math.floor(r * 3);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
    }
  }

  private drawDebug(sim: Sim, fx: Fx, d: DebugInfo): void {
    const g = this.ctx;
    const dir = sim.director;
    const lines = [
      `SEED ${sim.seed}`,
      `FRAME ${sim.frame}  FPS ${d.fps.toFixed(0)}`,
      `SECTOR ${sim.sector} LEG ${dir.leg + 1} ${dir.legType} T${sim.threat} ${BIOMES[sim.biome].id}`,
      `CELLS ${sim.world.solidCount}/8000`,
      `DEBRIS ${sim.debrisCount}/${T.budgets.maxDebris}`,
      `SLABS ${sim.slabs.length}  COLLAPSE Q ${sim.collapse.pending}`,
      `AUDIO ${this.audioStatus}`,
      `ENEMIES ${sim.enemies.length}  SHOTS ${sim.enemyBulletCount}`,
      `FRAME ${d.frameMs.toFixed(1)}MS  SIM ${d.simMs.toFixed(2)}MS`,
      `PARTICLES ${fx.count}  RATTLES ${sim.rattles}`,
      `GRAFT DEFS ${GRAFT_DEFS.length}  RELICS ${sim.relics}`,
      `CORE ${sim.core.id}  LOOP ${sim.loop}  ${sim.mutators.join(' ')}`,
    ];
    g.fillStyle = 'rgba(11,13,26,0.75)';
    g.fillRect(2, 62, 126, lines.length * 7 + 3);
    lines.forEach((l, i) => this.text(l, 4, 64 + i * 7, '#7df29a'));
  }
}
