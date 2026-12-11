import { Input } from '../sim/sim';
import { VIEW_H, VIEW_W } from '../sim/world';

export interface Button {
  id: 'vac' | 'smash' | 'auto' | 'new' | 'dbg' | 'snd';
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
  { id: 'new', x: 14, y: 30, r: 10, label: 'NEW', touchOnly: false },
  { id: 'dbg', x: 38, y: 30, r: 10, label: 'DBG', touchOnly: false },
  { id: 'snd', x: 232, y: 30, r: 10, label: 'SND', touchOnly: false },
  { id: 'auto', x: 256, y: 30, r: 10, label: 'AUTO', touchOnly: false },
];

const STICK_RADIUS = 26;

/** Keyboard + gamepad + touch, merged into one sim Input per step. */
export class InputManager {
  private keys = new Set<string>();
  private smashQueued = false;
  private resetQueued = false;
  private padSmashHeld = false;
  private padResetHeld = false;

  touchSeen = false;
  autoFire = false;
  stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  held = new Map<number, Button['id']>();

  onToggle: (id: 'dbg' | 'snd') => void = () => {};
  /** Fired on every user gesture (browsers only start audio from one). */
  onGesture: () => void = () => {};

  constructor(private toView: (clientX: number, clientY: number) => { x: number; y: number }) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.onGesture();
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === 'l') this.smashQueued = true;
      else if (k === 'r') this.resetQueued = true;
      else if (k === 'f') this.autoFire = !this.autoFire;
      else if (k === '`' || k === 'f3') this.onToggle('dbg');
      else if (k === 'm') this.onToggle('snd');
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
    for (const b of BUTTONS) {
      if (b.touchOnly && !this.touchSeen) continue;
      if (Math.hypot(p.x - b.x, p.y - b.y) > b.r + 5) continue;
      if (b.id === 'vac') this.held.set(e.pointerId, 'vac');
      else if (b.id === 'smash') this.smashQueued = true;
      else if (b.id === 'new') this.resetQueued = true;
      else if (b.id === 'auto') this.autoFire = !this.autoFire;
      else this.onToggle(b.id);
      return;
    }
    // Anywhere else: a floating stick under the thumb (left half on touch; mouse can drag anywhere).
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
      const b = !!pad.buttons[1]?.pressed;
      if (b && !this.padSmashHeld) this.smashQueued = true;
      this.padSmashHeld = b;
      const st = !!pad.buttons[9]?.pressed;
      if (st && !this.padResetHeld) this.resetQueued = true;
      this.padResetHeld = st;
    }

    const out: Input = { mx, my, fire, vacuum, smash: this.smashQueued, reset: this.resetQueued };
    this.smashQueued = false;
    this.resetQueued = false;
    return out;
  }
}

export const clampView = (x: number, y: number) => ({
  x: Math.max(0, Math.min(VIEW_W, x)),
  y: Math.max(0, Math.min(VIEW_H, y)),
});
