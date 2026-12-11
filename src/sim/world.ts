import { MATERIALS } from './materials';

export const CELL = 8;
export const VIEW_W = 270;
export const VIEW_H = 480;
/** 34 cells = 272px; the grid overhangs the 270px view by 1px on each side. */
export const COLS = 34;
/** Rows kept above the top of the screen, so structures arrive whole. */
export const TOP = 4;
/** Rows kept below the bottom of the screen. */
export const BOTTOM = 2;
export const ROWS = TOP + VIEW_H / CELL + BOTTOM;
export const WORLD_X0 = -1;

export const FLAG_ANCHOR = 1;

/** Something cells can be written into (the live grid or a generator chunk). */
export interface CellSink {
  set(c: number, r: number, material: number, flags?: number): void;
  get?(c: number, r: number): number;
}

/**
 * The live cell grid: material / hp / flags in typed arrays.
 *
 * It is a window onto the endless world. The camera climbs, so the grid's
 * contents slide down the screen: `off` is the sub-cell scroll in pixels and
 * every 8px the whole grid shifts down one row and a new row streams in at the top.
 */
export class World implements CellSink {
  readonly mat = new Uint8Array(COLS * ROWS);
  readonly hp = new Uint8Array(COLS * ROWS);
  readonly flags = new Uint8Array(COLS * ROWS);
  solidCount = 0;
  /** Sub-cell scroll offset, [0, 8). */
  off = 0;
  /** Bumped on every row shift; the renderer redraws its cell cache when it changes. */
  shifts = 0;

  /** Cells whose appearance changed since the renderer last looked. */
  readonly dirty = new Int32Array(COLS * ROWS);
  dirtyCount = 0;
  private readonly dirtyMark = new Uint8Array(COLS * ROWS);

  /** Screen y -> grid row. */
  rowOf(sy: number): number {
    return Math.floor((sy - this.off) / CELL) + TOP;
  }
  /** Grid row -> screen y of its top edge. */
  cellY(r: number): number {
    return (r - TOP) * CELL + this.off;
  }
  /** Grid-space y (as Slabs store it) -> screen y. */
  toScreen(gy: number): number {
    return gy - TOP * CELL + this.off;
  }
  toGrid(sy: number): number {
    return sy + TOP * CELL - this.off;
  }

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

  /** Slide everything down one row; `feed` fills the new top row (mat, flags), hp follows the material. */
  shiftDown(feed: (mat: Uint8Array, flags: Uint8Array) => void): void {
    const n = COLS * ROWS;
    for (let i = n - COLS; i < n; i++) if (this.mat[i] !== 0) this.solidCount--;
    this.mat.copyWithin(COLS, 0, n - COLS);
    this.hp.copyWithin(COLS, 0, n - COLS);
    this.flags.copyWithin(COLS, 0, n - COLS);
    const m = this.mat.subarray(0, COLS), f = this.flags.subarray(0, COLS);
    m.fill(0);
    f.fill(0);
    feed(m, f);
    for (let c = 0; c < COLS; c++) {
      this.hp[c] = MATERIALS[m[c]].hp;
      if (m[c] !== 0) this.solidCount++;
    }
    this.shifts++;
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
export const cellX = (c: number): number => c * CELL + WORLD_X0;
