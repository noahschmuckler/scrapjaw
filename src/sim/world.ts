import { MATERIALS } from './materials';

export const CELL = 8;
export const VIEW_W = 270;
export const VIEW_H = 480;
/** 34 cells = 272px; the grid overhangs the 270px view by 1px on each side. */
export const COLS = 34;
export const ROWS = 60;
export const WORLD_X0 = -1;

export const FLAG_ANCHOR = 1;

/** The cell grid: material / hp / flags in typed arrays. */
export class World {
  readonly mat = new Uint8Array(COLS * ROWS);
  readonly hp = new Uint8Array(COLS * ROWS);
  readonly flags = new Uint8Array(COLS * ROWS);
  solidCount = 0;

  /** Cells whose appearance changed since the renderer last looked. */
  readonly dirty = new Int32Array(COLS * ROWS);
  dirtyCount = 0;
  private readonly dirtyMark = new Uint8Array(COLS * ROWS);

  set(c: number, r: number, material: number, flags = 0): void {
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return;
    const i = r * COLS + c;
    if (this.mat[i] === 0 && material !== 0) this.solidCount++;
    else if (this.mat[i] !== 0 && material === 0) this.solidCount--;
    this.mat[i] = material;
    this.hp[i] = MATERIALS[material].hp;
    this.flags[i] = flags;
    this.touch(i);
  }

  /** Place a cell with explicit hp (used when a Slab settles back into the grid). */
  stamp(i: number, material: number, hp: number): void {
    if (this.mat[i] === 0) this.solidCount++;
    this.mat[i] = material;
    this.hp[i] = hp;
    this.flags[i] = 0;
    this.touch(i);
  }

  remove(i: number): void {
    if (this.mat[i] !== 0) this.solidCount--;
    this.mat[i] = 0;
    this.hp[i] = 0;
    this.flags[i] = 0;
    this.touch(i);
  }

  clear(): void {
    for (let i = 0; i < this.mat.length; i++) if (this.mat[i] !== 0) this.remove(i);
  }

  touch(i: number): void {
    if (!this.dirtyMark[i]) {
      this.dirtyMark[i] = 1;
      this.dirty[this.dirtyCount++] = i;
    }
  }

  flushDirty(): void {
    for (let k = 0; k < this.dirtyCount; k++) this.dirtyMark[this.dirty[k]] = 0;
    this.dirtyCount = 0;
  }

  solidAt(c: number, r: number): boolean {
    return c >= 0 && c < COLS && r >= 0 && r < ROWS && this.mat[r * COLS + c] !== 0;
  }
}

export const colOf = (px: number): number => Math.floor((px - WORLD_X0) / CELL);
export const rowOf = (py: number): number => Math.floor(py / CELL);
export const cellX = (c: number): number => c * CELL + WORLD_X0;
export const cellY = (r: number): number => r * CELL;
