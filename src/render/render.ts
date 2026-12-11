import { FONT } from '../data/sprites';
import { BUTTONS, InputManager } from '../input/input';
import { MATERIALS, REACTOR } from '../sim/materials';
import { Debris, Sim, T } from '../sim/sim';
import { CELL, COLS, ROWS, VIEW_H, VIEW_W, WORLD_X0 } from '../sim/world';
import { Atlas, buildAtlas, makeCanvas } from './atlas';
import { Fx } from './fx';

export interface DebugInfo {
  on: boolean;
  frameMs: number;
  simMs: number;
  fps: number;
}

const STAGE_66 = MATERIALS.map((m) => m.hp * 0.66);
const STAGE_33 = MATERIALS.map((m) => m.hp * 0.33);
const stageOf = (mat: number, hp: number): number => (hp <= STAGE_33[mat] ? 2 : hp <= STAGE_66[mat] ? 1 : 0);

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  readonly atlas: Atlas = buildAtlas();
  private readonly cellLayer = makeCanvas(COLS * CELL, ROWS * CELL);
  private readonly cellCtx = this.cellLayer.getContext('2d')!;
  private readonly stars: { x: number; y: number; v: number; c: string }[] = [];
  private tick = 0;
  private hintAlpha = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < 46; i++) {
      const depth = Math.random();
      this.stars.push({
        x: Math.floor(Math.random() * VIEW_W), y: Math.random() * VIEW_H,
        v: 0.08 + depth * 0.45, c: depth > 0.8 ? '#6b7694' : depth > 0.4 ? '#343d5c' : '#232a47',
      });
    }
  }

  /** Forget the cached cell layer (after swapping in a different Sim). */
  resetCells(sim: Sim): void {
    this.cellCtx.clearRect(0, 0, this.cellLayer.width, this.cellLayer.height);
    sim.world.flushDirty();
    for (let i = 0; i < sim.world.mat.length; i++) if (sim.world.mat[i]) sim.world.touch(i);
  }

  private syncCells(sim: Sim): void {
    const w = sim.world;
    const g = this.cellCtx;
    for (let k = 0; k < w.dirtyCount; k++) {
      const i = w.dirty[k];
      const x = (i % COLS) * CELL, y = ((i / COLS) | 0) * CELL;
      g.clearRect(x, y, CELL, CELL);
      const m = w.mat[i];
      if (m) g.drawImage(this.atlas.tiles, stageOf(m, w.hp[i]) * 8, m * 8, 8, 8, x, y, 8, 8);
    }
    w.flushDirty();
  }

  text(s: string, x: number, y: number, color: string, align: 'left' | 'right' | 'center' = 'left'): void {
    const g = this.ctx;
    const width = s.length * 4 - 1;
    let cx = align === 'right' ? x - width : align === 'center' ? x - (width >> 1) : x;
    g.fillStyle = color;
    for (const ch of s) {
      const glyph = FONT[ch] ?? FONT[ch.toUpperCase()];
      if (glyph) for (let i = 0; i < 15; i++) if (glyph[i] === '#') g.fillRect(cx + (i % 3), y + ((i / 3) | 0), 1, 1);
      cx += 4;
    }
  }

  draw(sim: Sim, fx: Fx, input: InputManager, dbg: DebugInfo, muted: boolean): void {
    const g = this.ctx;
    const t = ++this.tick;
    this.syncCells(sim);

    g.fillStyle = '#0b0d1a';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    for (const s of this.stars) {
      s.y += s.v;
      if (s.y >= VIEW_H) (s.y = 0), (s.x = Math.floor(Math.random() * VIEW_W));
      g.fillStyle = s.c;
      g.fillRect(s.x, s.y | 0, 1, 1);
    }

    const sx = fx.shake ? Math.round((Math.random() * 2 - 1) * fx.shake) : 0;
    const sy = fx.shake ? Math.round((Math.random() * 2 - 1) * fx.shake) : 0;
    g.save();
    g.translate(sx, sy);

    // Cells.
    g.drawImage(this.cellLayer, WORLD_X0, 0);
    const pulse = (Math.sin(t * 0.15) + 1) * 0.5;
    const w = sim.world;
    g.fillStyle = pulse > 0.5 ? '#ffffff' : '#5ef2ff';
    for (let i = 0; i < w.mat.length; i++) {
      if (w.mat[i] !== REACTOR) continue;
      g.fillRect((i % COLS) * CELL + WORLD_X0 + 3, ((i / COLS) | 0) * CELL + 3, 2, 2);
    }

    // Slabs (they shudder while they hang).
    for (const s of sim.slabs) {
      const jx = s.hang > 0 ? ((t >> 1) & 1) * 2 - 1 : 0;
      const bx = s.col * CELL + WORLD_X0 + jx, by = Math.round(s.y);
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

    // Bullets.
    for (let i = 0; i < sim.bulletCount; i++) {
      const x = Math.round(sim.bx[i]), y = Math.round(sim.by[i]);
      g.fillStyle = '#5ef2ff';
      g.fillRect(x - 1, y, 2, 6);
      g.fillStyle = '#ffffff';
      g.fillRect(x - 1, y, 2, 2);
    }

    this.drawShip(sim, fx, t);

    // Particles, rings.
    for (let i = 0; i < fx.count; i++) {
      const sz = fx.plife[i] < 6 ? 1 : fx.psize[i];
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
    g.restore();

    if (fx.flash > 0) {
      g.globalAlpha = Math.min(0.6, fx.flash);
      g.fillStyle = fx.flashColor;
      g.fillRect(0, 0, VIEW_W, VIEW_H);
      g.globalAlpha = 1;
    }

    this.drawHud(sim, t);
    this.drawControls(input, muted, dbg.on);
    if (dbg.on) this.drawDebug(sim, fx, dbg);
  }

  private drawVacuum(sim: Sim, t: number): void {
    if (!sim.ship.vacuuming) return;
    const g = this.ctx;
    const { x, y } = sim.ship;
    const R = T.vacuum.range;
    const half = (T.vacuum.coneHalfAngleDeg * Math.PI) / 180;
    // Arcs sweeping inward toward the Core.
    for (let k = 0; k < 4; k++) {
      const r = R - ((t * 1.6 + k * (R / 4)) % R);
      if (r < 10) continue;
      g.fillStyle = r > R * 0.66 ? '#1f6fd1' : r > R * 0.33 ? '#2ab8e6' : '#5ef2ff';
      const n = Math.max(4, Math.floor((r * half * 2) / 2.5));
      for (let j = 0; j <= n; j++) {
        const a = -Math.PI / 2 - half + (j / n) * half * 2;
        g.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 1, 1);
      }
    }
    g.fillStyle = '#1f6fd1';
    for (let r = 14; r < R; r += 3) {
      g.fillRect(Math.round(x - Math.sin(half) * r), Math.round(y - Math.cos(half) * r), 1, 1);
      g.fillRect(Math.round(x + Math.sin(half) * r), Math.round(y - Math.cos(half) * r), 1, 1);
    }
  }

  private drawShip(sim: Sim, fx: Fx, t: number): void {
    const g = this.ctx;
    const s = sim.ship;
    const spr = this.atlas.sprites.core;
    for (const tr of fx.trail) {
      g.globalAlpha = tr.life / 12;
      g.drawImage(this.atlas.flash.core, Math.round(tr.x) - 8, Math.round(tr.y) - 8);
    }
    g.globalAlpha = 1;
    if (s.iframes > 0 && (t >> 1) & 1) return;
    const x = Math.round(s.x) - 8, y = Math.round(s.y) - 8;
    // Thruster flicker.
    const fl = 2 + ((t >> 1) % 3);
    g.fillStyle = '#ffb347';
    g.fillRect(x + 5, y + 14, 1, fl);
    g.fillRect(x + 10, y + 14, 1, fl);
    g.fillStyle = '#f1e08a';
    g.fillRect(x + 5, y + 14, 1, 1);
    g.fillRect(x + 10, y + 14, 1, 1);
    g.drawImage(s.dashT > 0 ? this.atlas.flash.core : spr, x, y);
    // Smash cooldown: a pip bar under the hull, bright when ready.
    if (s.smashCd > 0) {
      const wBar = Math.round(10 * (1 - s.smashCd / T.smash.cooldown));
      g.fillStyle = '#343d5c';
      g.fillRect(x + 3, y + 19, 10, 1);
      g.fillStyle = '#ffb347';
      g.fillRect(x + 3, y + 19, wBar, 1);
    }
  }

  private drawHud(sim: Sim, t: number): void {
    const g = this.ctx;
    g.fillStyle = 'rgba(11,13,26,0.7)';
    g.fillRect(0, 0, VIEW_W, 17);
    this.text('SCRAP', 3, 3, '#949db5');
    this.text(String(sim.scrap).padStart(2, '0'), 25, 3, sim.scrap >= T.cargo.maxScrap ? '#ffb347' : '#f1e08a');
    this.text('/' + T.cargo.maxScrap, 34, 3, '#4b5676');
    // Rampage meter (fills from Cells; Rampage itself arrives in M2).
    this.text('CELLS', 3, 10, '#949db5');
    g.fillStyle = '#232a47';
    g.fillRect(25, 10, 42, 5);
    const full = sim.meter >= T.cargo.meterMax;
    g.fillStyle = full && (t >> 3) & 1 ? '#ffffff' : '#2ab8e6';
    g.fillRect(26, 11, Math.round((40 * sim.meter) / T.cargo.meterMax), 3);

    this.text('TONNAGE', VIEW_W - 3, 3, '#949db5', 'right');
    this.text(String(sim.tonnage), VIEW_W - 3, 10, '#ffffff', 'right');
    const hv = sim.havoc;
    if (hv > 1) {
      const hot = hv >= 6 ? '#ff7aa8' : hv >= 3 ? '#ffb347' : '#f1e08a';
      this.text('HAVOC x' + hv, VIEW_W / 2, 3, hot, 'center');
      const frac = sim.havocTimer / T.havoc.decayFrames;
      g.fillStyle = hot;
      g.fillRect(VIEW_W / 2 - 16, 11, Math.round(32 * frac), 2);
    }
    if (this.hintAlpha > 0 && sim.frame > 60 * 12) this.hintAlpha -= 0.01;
  }

  private drawControls(input: InputManager, muted: boolean, dbgOn: boolean): void {
    const g = this.ctx;
    for (const b of BUTTONS) {
      if (b.touchOnly && !input.touchSeen) continue;
      const on =
        (b.id === 'vac' && input.vacuumHeld) || (b.id === 'auto' && input.autoFire) ||
        (b.id === 'snd' && !muted) || (b.id === 'dbg' && dbgOn);
      g.globalAlpha = b.touchOnly ? 0.45 : 0.8;
      if (b.touchOnly) {
        this.circle(b.x, b.y, b.r, on ? '#5ef2ff' : '#6b7694');
        if (on) this.circle(b.x, b.y, b.r - 3, '#2ab8e6');
      } else {
        g.fillStyle = on ? '#343d5c' : '#151a30';
        g.fillRect(b.x - 10, b.y - 5, 20, 10);
      }
      this.text(b.label, b.x, b.y - 2, on ? '#ffffff' : '#949db5', 'center');
    }
    const s = input.stick;
    if (s && input.touchSeen) {
      g.globalAlpha = 0.4;
      this.circle(s.ox, s.oy, 26, '#6b7694');
      g.fillStyle = '#c6cbd9';
      g.fillRect(Math.round(s.ox + s.x * 26) - 4, Math.round(s.oy + s.y * 26) - 4, 8, 8);
    }
    g.globalAlpha = 1;
    if (this.hintAlpha > 0) {
      g.globalAlpha = Math.max(0, this.hintAlpha);
      const lines = input.touchSeen
        ? ['DRAG LEFT THUMB TO FLY', 'HOLD VAC TO HARVEST', 'SMASH GOES WHERE YOU STEER']
        : ['WASD MOVE   J FIRE   K VACUUM', 'L SMASH - GOES WHERE YOU STEER', 'R NEW TOWER   F AUTOFIRE'];
      lines.forEach((l, i) => this.text(l, VIEW_W / 2, (input.touchSeen ? 366 : 452) + i * 8, '#6b7694', 'center'));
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
    const lines = [
      `SEED ${sim.seed}  TOWER ${sim.towerCount}`,
      `FRAME ${sim.frame}  FPS ${d.fps.toFixed(0)}`,
      `CELLS ${sim.world.solidCount}/8000`,
      `DEBRIS ${sim.debrisCount}/${T.budgets.maxDebris}`,
      `SLABS ${sim.slabs.length}  COLLAPSE Q ${sim.collapse.pending}`,
      `FRAME ${d.frameMs.toFixed(1)}MS  SIM ${d.simMs.toFixed(2)}MS`,
      `PARTICLES ${fx.count}  RATTLES ${sim.rattles}`,
    ];
    g.fillStyle = 'rgba(11,13,26,0.75)';
    g.fillRect(2, 42, 122, lines.length * 7 + 3);
    lines.forEach((l, i) => this.text(l, 4, 44 + i * 7, '#7df29a'));
  }
}
