import { Input } from '../sim/sim';
import { VIEW_H, VIEW_W } from '../sim/world';

export interface Button {
  id: 'vac' | 'smash' | 'auto' | 'new' | 'dbg' | 'snd' | 'relic' | 'ship';
  x: number;
  y: number;
  r: number;
  label: string;
  /** Thumb buttons only appear once a touch has been seen. */
  touchOnly: boolean;
}

export const BUTTONS: Button[] = [
  { id: 'vac', x: 234, y: 404, r: 24, label: 'VAC', touchOnly: true },
  { id: 'smash', x: 194, y: 448, r: 21, label: 'SMASH', touchOnly: true },
  { id: 'relic', x: 248, y: 352, r: 13, label: 'RELIC', touchOnly: true },
  { id: 'new', x: 14, y: 28, r: 10, label: 'NEW', touchOnly: false },
  { id: 'dbg', x: 38, y: 28, r: 10, label: 'DBG', touchOnly: false },
  { id: 'ship', x: 62, y: 28, r: 10, label: 'SHIP', touchOnly: false },
  { id: 'snd', x: 232, y: 28, r: 10, label: 'SND', touchOnly: false },
  { id: 'auto', x: 256, y: 28, r: 10, label: 'AUTO', touchOnly: false },
];

/** The Rampage meter in the HUD: tap it when it glows. */
export const METER = { x: 225, y: 9, w: 44, h: 8 };

/** HUD graft icons, one per slot: tap to set Mend focus. */
export const ICON = { x0: 85, y: 20, size: 15, gap: 17 };
export const iconX = (slot: number): number => ICON.x0 + slot * ICON.gap;

/** Swap prompt cards: one per graft that could be replaced, then KEEP. slot -1 = decline. */
export function swapCards(slots: number[]): { slot: number; x: number; y: number; w: number; h: number }[] {
  const all = [...slots, -1];
  const w = 54, h = 46, gap = 8;
  const x0 = (VIEW_W - (all.length * w + (all.length - 1) * gap)) / 2;
  return all.map((slot, k) => ({ slot, x: Math.round(x0 + k * (w + gap)), y: 214, w, h }));
}

const STICK_RADIUS = 26;

/** Keyboard + gamepad + touch, merged into one sim Input per step. */
export class InputManager {
  private keys = new Set<string>();
  private smashQueued = false;
  private slotQueued = -1;
  private declineQueued = false;
  private rampageQueued = false;
  private relicQueued = false;
  private padHeld: boolean[] = [];

  touchSeen = false;
  autoFire = false;
  stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  held = new Map<number, Button['id']>();
  /** Set by the game each frame: slots on offer in a swap prompt, or null. */
  swapSlots: number[] | null = null;
  /** Occupied graft slots, for gamepad focus cycling. */
  occupied: number[] = [];
  focus = -1;

  onToggle: (id: 'dbg' | 'snd' | 'ship') => void = () => {};
  /** While a panel (the hangar) is open, every tap and key goes to it. */
  panel: { id: string; x: number; y: number; w: number; h: number }[] | null = null;
  onPanel: (id: string) => void = () => {};
  onRestart: () => void = () => {};
  /** Fired on every user gesture (browsers only start audio from one). */
  onGesture: () => void = () => {};

  constructor(private toView: (clientX: number, clientY: number) => { x: number; y: number }) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.onGesture();
      const k = e.key.toLowerCase();
      if (this.panel) {
        this.onPanel('key:' + k);
        if (k === ' ' || k === 'tab') e.preventDefault();
        return;
      }
      this.keys.add(k);
      if (k === 'l') this.smashQueued = true;
      else if (k === 'r') this.onRestart();
      else if (k === 'f') this.autoFire = !this.autoFire;
      else if (k === '`' || k === 'f3') this.onToggle('dbg');
      else if (k === 'm') this.onToggle('snd');
      else if (k === 'h') this.onToggle('ship');
      else if (k >= '1' && k <= '6') this.slotQueued = Number(k) - 1;
      else if (k === 'x' || k === 'escape') this.declineQueued = true;
      else if (k === ' ') this.rampageQueued = true;
      else if (k === 'e') this.relicQueued = true;
      if (k.startsWith('arrow') || k === ' ' || k === 'f3') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.stick = null;
      this.held.clear();
    });

    const opts = { passive: false } as const;
    window.addEventListener('pointerdown', (e) => this.down(e), opts);
    window.addEventListener('pointermove', (e) => this.move(e), opts);
    window.addEventListener('pointerup', (e) => this.up(e), opts);
    window.addEventListener('pointercancel', (e) => this.up(e), opts);
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private down(e: PointerEvent): void {
    e.preventDefault();
    this.onGesture();
    const touch = e.pointerType !== 'mouse';
    if (touch && !this.touchSeen) {
      this.touchSeen = true;
      this.autoFire = true;
    }
    const p = this.toView(e.clientX, e.clientY);
    if (this.panel) {
      for (const b of this.panel) if (p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h) this.onPanel(b.id);
      return;
    }
    if (this.swapSlots) {
      for (const c of swapCards(this.swapSlots)) {
        if (p.x >= c.x && p.x < c.x + c.w && p.y >= c.y && p.y < c.y + c.h) {
          if (c.slot < 0) this.declineQueued = true;
          else this.slotQueued = c.slot;
          return;
        }
      }
    }
    if (p.x >= METER.x - 30 && p.y < METER.y + METER.h + 4) {
      this.rampageQueued = true;
      return;
    }
    if (p.y >= ICON.y - 3 && p.y < ICON.y + ICON.size + 5) {
      for (let s = 0; s < 6; s++) {
        if (p.x >= iconX(s) - 1 && p.x < iconX(s) + ICON.gap - 1) {
          this.slotQueued = s;
          return;
        }
      }
    }
    for (const b of BUTTONS) {
      if (b.touchOnly && !this.touchSeen) continue;
      if (Math.hypot(p.x - b.x, p.y - b.y) > b.r + 5) continue;
      if (b.id === 'vac') this.held.set(e.pointerId, 'vac');
      else if (b.id === 'smash') this.smashQueued = true;
      else if (b.id === 'relic') this.relicQueued = true;
      else if (b.id === 'new') this.onRestart();
      else if (b.id === 'auto') this.autoFire = !this.autoFire;
      else if (b.id === 'dbg' || b.id === 'snd' || b.id === 'ship') this.onToggle(b.id);
      return;
    }
    // Anywhere else: a floating stick under the thumb (left side on touch; mouse can drag anywhere).
    if (!this.stick && (!touch || p.x < VIEW_W * 0.6) && p.y > 44) {
      this.stick = { id: e.pointerId, ox: p.x, oy: p.y, x: 0, y: 0 };
    }
  }

  private move(e: PointerEvent): void {
    const s = this.stick;
    if (!s || s.id !== e.pointerId) return;
    e.preventDefault();
    const p = this.toView(e.clientX, e.clientY);
    let dx = p.x - s.ox, dy = p.y - s.oy;
    const d = Math.hypot(dx, dy);
    if (d > STICK_RADIUS) {
      // Drag the origin along so reversing direction is instant.
      s.ox += (dx / d) * (d - STICK_RADIUS);
      s.oy += (dy / d) * (d - STICK_RADIUS);
      dx = (dx / d) * STICK_RADIUS;
      dy = (dy / d) * STICK_RADIUS;
    }
    s.x = dx / STICK_RADIUS;
    s.y = dy / STICK_RADIUS;
  }

  private up(e: PointerEvent): void {
    if (this.stick?.id === e.pointerId) this.stick = null;
    this.held.delete(e.pointerId);
  }

  get vacuumHeld(): boolean {
    for (const v of this.held.values()) if (v === 'vac') return true;
    return false;
  }

  /** True on the frame a gamepad button goes down. */
  private padEdge(pad: Gamepad, i: number): boolean {
    const now = !!pad.buttons[i]?.pressed;
    const was = this.padHeld[i];
    this.padHeld[i] = now;
    return now && !was;
  }

  /** Build the Input for one sim step. Edge-triggered actions are consumed here. */
  poll(): Input {
    const k = this.keys;
    let mx = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    let my = (k.has('s') || k.has('arrowdown') ? 1 : 0) - (k.has('w') || k.has('arrowup') ? 1 : 0);
    if (mx && my) (mx *= Math.SQRT1_2), (my *= Math.SQRT1_2);
    let fire = k.has('j') || this.autoFire;
    let vacuum = k.has('k') || this.vacuumHeld;

    if (this.stick) {
      const d = Math.hypot(this.stick.x, this.stick.y);
      if (d > 0.15) {
        // Full speed from ~70% deflection so small thumb moves still feel responsive.
        const g = Math.min(1, d / 0.7) / d;
        mx = this.stick.x * g;
        my = this.stick.y * g;
      }
    }

    const pad = navigator.getGamepads?.()[0];
    if (pad) {
      const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
      if (Math.hypot(ax, ay) > 0.25) (mx = ax), (my = ay);
      const dx = (pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0);
      const dy = (pad.buttons[13]?.pressed ? 1 : 0) - (pad.buttons[12]?.pressed ? 1 : 0);
      if (dx || dy) (mx = dx), (my = dy);
      fire = fire || !!pad.buttons[7]?.pressed || !!pad.buttons[0]?.pressed;
      vacuum = vacuum || !!pad.buttons[6]?.pressed;
      if (this.padEdge(pad, 1)) this.smashQueued = true;
      if (this.padEdge(pad, 9)) this.onRestart();
      if (this.padEdge(pad, 2)) this.declineQueued = true;
      if (this.padEdge(pad, 3)) this.rampageQueued = true;
      if (this.padEdge(pad, 8)) this.relicQueued = true;
      // Bumpers: step Mend focus through the grafts, or pick the left/right option in a swap prompt.
      const lb = this.padEdge(pad, 4), rb = this.padEdge(pad, 5);
      if (lb || rb) {
        const pool = this.swapSlots ?? this.occupied;
        if (this.swapSlots) this.slotQueued = pool[rb ? pool.length - 1 : 0];
        else if (pool.length) {
          const at = pool.indexOf(this.focus);
          this.slotQueued = pool[(at + (rb ? 1 : pool.length - 1) + (at < 0 && !rb ? 1 : 0)) % pool.length];
        }
      }
    }

    const out: Input = {
      mx, my, fire, vacuum, smash: this.smashQueued, slot: this.slotQueued, decline: this.declineQueued,
      rampage: this.rampageQueued, relic: this.relicQueued,
    };
    this.rampageQueued = false;
    this.relicQueued = false;
    this.smashQueued = false;
    this.slotQueued = -1;
    this.declineQueued = false;
    return out;
  }
}

export const clampView = (x: number, y: number) => ({
  x: Math.max(0, Math.min(VIEW_W, x)),
  y: Math.max(0, Math.min(VIEW_H, y)),
});
