import { CELL, COLS, World } from './world';

/** A rigid chunk of unsupported cells falling toward screen-bottom. */
export interface Slab {
  /** Left column in the world grid (Slabs only move vertically). */
  col: number;
  /** Top edge in pixels. */
  y: number;
  w: number;
  h: number;
  mat: Uint8Array;
  hp: Uint8Array;
  vy: number;
  /** Frames left hanging before it lets go. */
  hang: number;
  mass: number;
  /** Lost cells since the last connectivity check. */
  broken: boolean;
  /** Came to rest this step; stamp back into the grid if still blocked. */
  resting: boolean;
  /** A boss wing being lowered into place: the grid-space y it docks at. It ignores gravity until then. */
  kin?: number;
}

/** Lift a set of world cells out of the grid into a Slab. */
export function liftSlab(world: World, cells: Int32Array, hang: number): Slab {
  let c0 = COLS, c1 = -1, r0 = 1e9, r1 = -1;
  for (let k = 0; k < cells.length; k++) {
    const c = cells[k] % COLS;
    const r = (cells[k] / COLS) | 0;
    if (c < c0) c0 = c;
    if (c > c1) c1 = c;
    if (r < r0) r0 = r;
    if (r > r1) r1 = r;
  }
  const w = c1 - c0 + 1;
  const h = r1 - r0 + 1;
  const mat = new Uint8Array(w * h);
  const hp = new Uint8Array(w * h);
  for (let k = 0; k < cells.length; k++) {
    const i = cells[k];
    const li = (((i / COLS) | 0) - r0) * w + ((i % COLS) - c0);
    mat[li] = world.mat[i];
    hp[li] = world.hp[i];
    world.remove(i);
  }
  return { col: c0, y: r0 * CELL, w, h, mat, hp, vy: 0, hang, mass: cells.length, broken: false, resting: false };
}

/** Split a damaged Slab into its connected pieces (returns [slab] if still whole). */
export function splitSlab(s: Slab): Slab[] {
  const n = s.w * s.h;
  const label = new Int16Array(n);
  const stack: number[] = [];
  const out: Slab[] = [];
  let next = 0;
  for (let i = 0; i < n; i++) {
    if (s.mat[i] === 0 || label[i]) continue;
    next++;
    let c0 = s.w, c1 = -1, r0 = s.h, r1 = -1;
    const members: number[] = [];
    label[i] = next;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      members.push(j);
      const c = j % s.w;
      const r = (j / s.w) | 0;
      if (c < c0) c0 = c;
      if (c > c1) c1 = c;
      if (r < r0) r0 = r;
      if (r > r1) r1 = r;
      if (c > 0 && s.mat[j - 1] && !label[j - 1]) (label[j - 1] = next), stack.push(j - 1);
      if (c < s.w - 1 && s.mat[j + 1] && !label[j + 1]) (label[j + 1] = next), stack.push(j + 1);
      if (r > 0 && s.mat[j - s.w] && !label[j - s.w]) (label[j - s.w] = next), stack.push(j - s.w);
      if (r < s.h - 1 && s.mat[j + s.w] && !label[j + s.w]) (label[j + s.w] = next), stack.push(j + s.w);
    }
    if (members.length === s.mass) {
      s.broken = false;
      return [s];
    }
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const mat = new Uint8Array(w * h);
    const hp = new Uint8Array(w * h);
    for (const j of members) {
      const li = (((j / s.w) | 0) - r0) * w + ((j % s.w) - c0);
      mat[li] = s.mat[j];
      hp[li] = s.hp[j];
    }
    out.push({
      col: s.col + c0, y: s.y + r0 * CELL, w, h, mat, hp,
      vy: s.vy, hang: s.hang, mass: members.length, broken: false, resting: s.resting,
    });
  }
  if (s.kin !== undefined && out.length) {
    // The largest piece of a wing is still on its boom; the rest falls free.
    const main = out.reduce((a, b) => (b.mass > a.mass ? b : a));
    main.kin = main.y + (s.kin - s.y);
  }
  return out;
}
