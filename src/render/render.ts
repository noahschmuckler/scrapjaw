import { CRACKS, FONT, PALETTE, PAL_CHARS } from '../data/sprites';
import { BUTTONS, ICON, iconX, InputManager, swapCards } from '../input/input';
import { turretLeft } from '../sim/enemies';
import { Graft, GRAFT_DEFS, mendTarget, RARITIES, shipMods, SLOTS } from '../sim/grafts';
import { BOSSCORE, CACHE, MATERIALS, REACTOR, TURRET } from '../sim/materials';
import { Debris, Sim, T } from '../sim/sim';
import { CELL, COLS, ROWS, TOP, VIEW_H, VIEW_W, WORLD_X0 } from '../sim/world';
import { Atlas, blit, buildAtlas, makeCanvas } from './atlas';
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
  private readonly stars: { x: number; y: number; v: number; c: string }[] = [];
  private tick = 0;
  private hintAlpha = 1;
  private lastShifts = -1;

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

  /** Forget everything cached about the previous Sim. */
  reset(): void {
    this.lastShifts = -1;
    this.hintAlpha = 1;
  }

  private syncCells(sim: Sim): void {
    const w = sim.world;
    const g = this.cellCtx;
    const tile = (i: number) => {
      const x = (i % COLS) * CELL, y = ((i / COLS) | 0) * CELL;
      const m = w.mat[i];
      if (m) g.drawImage(this.atlas.tiles, stageOf(m, w.hp[i]) * 8, m * 8, 8, 8, x, y, 8, 8);
    };
    if (w.shifts !== this.lastShifts) {
      // The grid moved down a row: redraw the whole cache.
      this.lastShifts = w.shifts;
      g.clearRect(0, 0, this.cellLayer.width, this.cellLayer.height);
      for (let i = 0; i < w.mat.length; i++) if (w.mat[i]) tile(i);
    } else {
      for (let k = 0; k < w.dirtyCount; k++) {
        const i = w.dirty[k];
        g.clearRect((i % COLS) * CELL, ((i / COLS) | 0) * CELL, CELL, CELL);
        tile(i);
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

    g.fillStyle = '#0b0d1a';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    const drift = sim.boss?.locked ? 0.4 : 1;
    for (const s of this.stars) {
      s.y += s.v * drift;
      if (s.y >= VIEW_H) (s.y = 0), (s.x = Math.floor(Math.random() * VIEW_W));
      g.fillStyle = s.c;
      g.fillRect(s.x, s.y | 0, 1, 1);
    }

    const sx = fx.shake ? Math.round((Math.random() * 2 - 1) * fx.shake) : 0;
    const sy = fx.shake ? Math.round((Math.random() * 2 - 1) * fx.shake) : 0;
    g.save();
    g.translate(sx, sy);

    // Cells.
    const gridY = Math.round(-TOP * CELL + w.off);
    g.drawImage(this.cellLayer, WORLD_X0, gridY);
    this.drawOccupants(sim, t, gridY);

    // Slabs (they shudder while they hang).
    for (const s of sim.slabs) {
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

    // Enemies: winding up an attack makes them flash.
    for (const e of sim.enemies) {
      const spr = e.warn && (t >> 2) & 1 ? this.atlas.flash[e.def.id] : this.atlas.sprites[e.def.id];
      g.drawImage(spr, Math.round(e.x - spr.width / 2), Math.round(e.y - spr.height / 2));
    }

    // Player bullets: cyan / white.
    for (let i = 0; i < sim.bulletCount; i++) {
      const x = Math.round(sim.bx[i]), y = Math.round(sim.by[i]);
      if (sim.bkind[i] === 1) {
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
    g.restore();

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
      if (m !== REACTOR && m !== TURRET && m !== BOSSCORE && m !== CACHE) continue;
      const c = i % COLS;
      const x = c * CELL + WORLD_X0, y = ((i / COLS) | 0) * CELL + gridY;
      if (m === REACTOR) {
        g.fillStyle = pulse > 0.5 ? '#ffffff' : '#5ef2ff';
        g.fillRect(x + 3, y + 3, 2, 2);
      } else if (m === TURRET) {
        const left = turretLeft(sim, c);
        if (left < T.enemy.turretWarn && (left >> 2) & 1) g.drawImage(this.atlas.tiles, 24, m * 8, 8, 8, x, y, 8, 8);
      } else if (m === BOSSCORE) {
        if (shielded) {
          g.fillStyle = (t >> 2) & 1 ? '#7df29a' : '#2fa36b';
          g.fillRect(x, y, 8, 1);
          g.fillRect(x, y + 7, 8, 1);
          g.fillRect(x, y, 1, 8);
          g.fillRect(x + 7, y, 1, 8);
        } else if (pulse > 0.6) g.drawImage(this.atlas.tiles, 24, m * 8, 3, 3, x + 3, y + 3, 2, 2);
      } else if ((t + c * 5) % 40 < 5) {
        g.fillStyle = '#ffffff';
        g.fillRect(x + 1 + ((t >> 1) % 5), y + 1, 1, 1);
        g.fillRect(x, y, 8, 1);
      }
    }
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
      this.text(RARITIES[p.graft.rarity].name, x, y + (k & 1 ? 21 : 13), '#6b7694', 'center');
    });
  }

  private drawVacuum(sim: Sim, t: number): void {
    if (!sim.ship.vacuuming) return;
    const g = this.ctx;
    const { x, y } = sim.ship;
    const R = T.vacuum.range * shipMods(sim).vacRange;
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
    for (const tr of fx.trail) {
      g.globalAlpha = tr.life / 12;
      g.drawImage(this.atlas.flash.core, Math.round(tr.x) - 8, Math.round(tr.y) - 8);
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
    g.drawImage(s.dashT > 0 ? this.atlas.flash.core : this.atlas.sprites.core, x, y);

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
    // Rampage meter (fills from Cells; Rampage itself arrives in M2).
    g.fillStyle = '#232a47';
    g.fillRect(VIEW_W - 45, 10, 42, 5);
    g.fillStyle = sim.meter >= T.cargo.meterMax && (t >> 3) & 1 ? '#ffffff' : '#2ab8e6';
    g.fillRect(VIEW_W - 44, 11, Math.round((40 * sim.meter) / T.cargo.meterMax), 3);
    this.text('CELLS', VIEW_W - 48, 10, '#949db5', 'right');

    const hv = sim.havoc;
    if (hv > 1) {
      const hot = hv >= 6 ? '#ff7aa8' : hv >= 3 ? '#ffb347' : '#f1e08a';
      this.text('HAVOC x' + hv, VIEW_W / 2, 3, hot, 'center');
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
      g.fillStyle = '#232a47';
      g.fillRect(55, y + 7, 160, 5);
      const frac = b.coreMax ? b.coreHp / b.coreMax : 1;
      g.fillStyle = b.gens > 0 ? '#2fa36b' : frac < 0.5 && (t >> 3) & 1 ? '#ffffff' : '#ff2e6c';
      g.fillRect(56, y + 8, Math.round(158 * frac), 3);
      if (b.gens > 0) this.text('SHIELDED - ' + b.gens + ' GENERATOR' + (b.gens > 1 ? 'S' : ''), VIEW_W / 2, y + 14, '#7df29a', 'center');
    }

    // Banner.
    const bn = fx.banner;
    if (bn && !sim.swap) {
      const a = Math.min(1, bn.life / 30, (170 - bn.life) / 12);
      g.globalAlpha = Math.max(0, a);
      g.fillStyle = 'rgba(11,13,26,0.7)';
      g.fillRect(0, 150, VIEW_W, 34);
      this.text(bn.text, VIEW_W / 2, 156, bn.text === 'WARNING' ? '#ff2e6c' : '#ffffff', 'center', 2);
      this.text(bn.sub, VIEW_W / 2, 172, '#949db5', 'center');
      g.globalAlpha = 1;
    }
    if (this.hintAlpha > 0 && sim.frame > 60 * 14) this.hintAlpha -= 0.01;
  }

  /** Slot full: pick what to replace, or keep what you have. Time runs at 20% while this is up. */
  private drawSwap(sim: Sim, t: number): void {
    const g = this.ctx;
    const sw = sim.swap!;
    const inc = sw.pickup.graft;
    const col = rarityColor(inc.rarity);
    this.text('SLOT FULL', VIEW_W / 2, 150, '#ffffff', 'center', 2);
    this.text('NEW: ' + inc.def.name, VIEW_W / 2, 168, col, 'center');
    g.drawImage(this.graftSprite(inc, false), 0, 0, 8, 8, VIEW_W / 2 - 8, 178, 16, 16);
    this.text('TAP ONE TO REPLACE', VIEW_W / 2, 202, '#949db5', 'center');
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
      const pct = gr.dur / gr.max;
      g.fillStyle = '#232a47';
      g.fillRect(c.x + 6, c.y + 38, c.w - 12, 3);
      g.fillStyle = pct < 0.33 ? '#ffb347' : '#7df29a';
      g.fillRect(c.x + 6, c.y + 38, Math.round((c.w - 12) * pct), 3);
      this.text(String(c.slot + 1), c.x + 4, c.y + 4, '#4b5676');
    }
  }

  private drawControls(input: InputManager, muted: boolean, dbgOn: boolean, swapping: boolean): void {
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
    if (this.hintAlpha > 0 && !swapping) {
      g.globalAlpha = Math.max(0, this.hintAlpha);
      const lines = input.touchSeen
        ? ['DRAG LEFT THUMB TO FLY', 'HOLD VAC: SCRAP MENDS YOUR GRAFTS', 'SMASH GOES WHERE YOU STEER', 'TAP A GRAFT ICON TO MEND IT FIRST']
        : ['WASD MOVE   J FIRE   K VACUUM', 'L SMASH - GOES WHERE YOU STEER', '1-6 MEND FOCUS   R RESTART   F AUTOFIRE'];
      lines.forEach((l, i) => this.text(l, VIEW_W / 2, (input.touchSeen ? 330 : 446) + i * 8, '#6b7694', 'center'));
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
      `SECTOR ${sim.sector} LEG ${dir.leg + 1} ${dir.legType} T${sim.threat}`,
      `CELLS ${sim.world.solidCount}/8000`,
      `DEBRIS ${sim.debrisCount}/${T.budgets.maxDebris}`,
      `SLABS ${sim.slabs.length}  COLLAPSE Q ${sim.collapse.pending}`,
      `ENEMIES ${sim.enemies.length}  SHOTS ${sim.enemyBulletCount}`,
      `FRAME ${d.frameMs.toFixed(1)}MS  SIM ${d.simMs.toFixed(2)}MS`,
      `PARTICLES ${fx.count}  RATTLES ${sim.rattles}`,
      `GRAFT DEFS ${GRAFT_DEFS.length}`,
    ];
    g.fillStyle = 'rgba(11,13,26,0.75)';
    g.fillRect(2, 62, 126, lines.length * 7 + 3);
    lines.forEach((l, i) => this.text(l, 4, 64 + i * 7, '#7df29a'));
  }
}
