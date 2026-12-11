import bosses from '../data/bosses.json';
import { ARMOR, CACHE, FUEL, GIRDER, GLASS, HULLBLOCK, MATERIALS, PLATING, REACTOR, TURRET } from './materials';
import { Rng } from './rng';
import { CellSink, COLS, FLAG_ANCHOR } from './world';

export interface BossDef {
  id: string;
  name: string;
  signature: string;
  legend: Record<string, string>;
  rows: string[];
  coreHp: number;
  hpPerThreat: number;
  phases: { bayPeriod: number; gunPeriod: number; burstPeriod?: number; burstCount?: number }[];
}
export const BOSSES = bosses as BossDef[];

/** A block of rows generated ahead of the camera, then streamed into the grid bottom row first. */
export class Chunk implements CellSink {
  readonly mat: Uint8Array;
  readonly flags: Uint8Array;
  /** Topmost row written so far. */
  minRow: number;
  constructor(readonly h: number) {
    this.mat = new Uint8Array(COLS * h);
    this.flags = new Uint8Array(COLS * h);
    this.minRow = h;
  }
  set(c: number, r: number, material: number, flags = 0): void {
    if (c < 0 || c >= COLS || r < 0 || r >= this.h) return;
    this.mat[r * COLS + c] = material;
    this.flags[r * COLS + c] = flags;
    if (material !== 0 && r < this.minRow) this.minRow = r;
  }
  get(c: number, r: number): number {
    return c < 0 || c >= COLS || r < 0 || r >= this.h ? 0 : this.mat[r * COLS + c];
  }
}

export interface TowerOpts {
  c0: number;
  /** Width in cells (even). */
  W: number;
  floors: number;
  /** Rows per floor, plate included. */
  fh: number;
  turrets: number;
  cache: boolean;
}

/**
 * A tower on stilts: armored, anchored feet -> girder legs -> stacked floors
 * (plate, glass walls, girder columns, clutter, fuel, maybe a reactor) -> roof.
 * Cutting the legs or any full storey of supports drops everything above it.
 */
export function buildTower(sink: CellSink, rng: Rng, base: number, o: TowerOpts): void {
  const { c0, W, floors, fh } = o;
  const footW = Math.min(4, W >> 1);
  const feet = [c0, c0 + W - footW];
  if (W >= 18 || (W >= 12 && rng.chance(0.4))) feet.push(c0 + ((W - footW) >> 1));
  const legTop = base - 5;
  const legOff = footW >= 4 ? 1 : 0;
  for (const fc of feet) {
    for (let c = fc; c < fc + footW; c++) {
      sink.set(c, base, ARMOR, FLAG_ANCHOR);
      sink.set(c, base - 1, ARMOR, FLAG_ANCHOR);
    }
    for (let r = legTop; r <= base - 2; r++) {
      sink.set(fc + legOff, r, GIRDER);
      sink.set(fc + legOff + 1, r, GIRDER);
    }
    // A fuel pod slung under the first floor, beside the leg: shoot it to cut the leg.
    if (footW >= 4 && rng.chance(0.5)) sink.set(fc + 1 > c0 + W / 2 ? fc : fc + 3, legTop, FUEL);
  }
  // Turrets hang under the first floor, between the legs, looking down at you.
  for (let k = 0; k < o.turrets; k++) {
    const c = c0 + footW + 1 + rng.int(Math.max(1, W - footW * 2 - 2));
    sink.set(c, legTop, TURRET);
  }

  const inset = W >= 12 ? 3 : 2;
  const colA = c0 + inset + (W >= 12 ? rng.int(2) : 0);
  const colB = c0 + W - 1 - inset - (W >= 12 ? rng.int(2) : 0);
  const colMid = W >= 16 ? c0 + (W >> 1) - rng.int(2) : -1;
  const reactorFloor = W >= 10 && rng.chance(0.45) ? rng.int(floors) : -1;
  const cacheFloor = o.cache ? rng.int(floors) : -1;
  let y = legTop - 1;
  let left = c0;
  let right = c0 + W - 1;
  for (let f = 0; f < floors; f++) {
    if (f === 2 && W >= 16) {
      left += 2;
      right -= 2;
    }
    const columns = [colA, colB];
    if (colMid >= 0 && f < 3) columns.push(colMid);
    for (let c = left; c <= right; c++) {
      sink.set(c, y, columns.includes(c) || c === left || c === right ? HULLBLOCK : PLATING);
    }
    for (let r = y - 1; r > y - fh; r--) {
      sink.set(left, r, r === y - 3 ? PLATING : GLASS);
      sink.set(right, r, r === y - 3 ? PLATING : GLASS);
      for (const c of columns) sink.set(c, r, GIRDER);
    }
    // Clutter standing on the floor plate.
    const free: number[] = [];
    for (let c = left + 1; c < right; c++) {
      if (columns.includes(c)) continue;
      const roll = rng.float();
      if (roll < 0.08) {
        sink.set(c, y - 1, FUEL);
        if (rng.chance(0.4)) sink.set(c, y - 2, FUEL);
      } else if (roll < 0.2) {
        sink.set(c, y - 1, rng.chance(0.3) ? HULLBLOCK : PLATING);
        if (rng.chance(0.35)) sink.set(c, y - 2, PLATING);
      } else if (roll < 0.3) {
        sink.set(c, y - fh + 1, GLASS); // hanging light fixtures
        free.push(c);
      } else free.push(c);
    }
    if (f === reactorFloor) {
      let rc = left + 2 + rng.int(Math.max(1, right - left - 4));
      while (columns.includes(rc) || columns.includes(rc + 1)) rc++;
      if (rc + 1 < right) {
        for (let dc = 0; dc < 2; dc++) {
          sink.set(rc + dc, y - 1, REACTOR);
          sink.set(rc + dc, y - 2, REACTOR);
        }
      }
    }
    if (f === cacheFloor) sink.set(free.length ? free[rng.int(free.length)] : left + 1, y - 1, CACHE);
    y -= fh;
  }

  // Roof, parapet, antenna.
  for (let c = left; c <= right; c++) sink.set(c, y, HULLBLOCK);
  sink.set(left, y - 1, PLATING);
  sink.set(right, y - 1, PLATING);
  const ant = left + 1 + rng.int(Math.max(1, right - left - 1));
  const antH = rng.range(2, 4);
  for (let r = 1; r <= antH; r++) sink.set(ant, y - r, GIRDER);
  sink.set(ant, y - antH - 1, GLASS);
}

/** A deck cantilevered from an anchored pylon at the screen edge, with glass habs on top. */
export function buildBridge(sink: CellSink, rng: Rng, base: number, turrets: number, cache: boolean): void {
  const fromLeft = rng.chance(0.5);
  const dir = fromLeft ? 1 : -1;
  const edge = fromLeft ? 0 : COLS - 1;
  const len = rng.range(14, 22);
  const deck = base - 4;
  for (let r = deck; r <= base; r++) {
    sink.set(edge, r, ARMOR, FLAG_ANCHOR);
    sink.set(edge + dir, r, ARMOR, FLAG_ANCHOR);
  }
  for (let k = 2; k < len; k++) sink.set(edge + dir * k, deck, k % 5 === 0 ? HULLBLOCK : PLATING);
  // Brace under the deck.
  sink.set(edge + dir * 2, deck + 1, GIRDER);
  sink.set(edge + dir * 2, deck + 2, GIRDER);
  sink.set(edge + dir * 3, deck + 1, GIRDER);
  // Glass habs on the deck.
  let k = 3 + rng.int(2);
  while (k < len - 4) {
    const w = rng.range(3, 5), h = rng.range(2, 4);
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 1; dy <= h; dy++) {
        const wall = dx === 0 || dx === w - 1 || dy === h;
        if (wall) sink.set(edge + dir * (k + dx), deck - dy, dy === h ? PLATING : GLASS);
      }
    }
    if (rng.chance(0.3)) sink.set(edge + dir * (k + 1), deck - 1, FUEL);
    else if (cache) (sink.set(edge + dir * (k + 1), deck - 1, CACHE), (cache = false));
    k += w + rng.range(1, 3);
  }
  // Things slung underneath.
  for (let j = 6 + rng.int(3); j < len - 1; j += rng.range(4, 7)) {
    const drop = rng.range(1, 3);
    for (let d = 1; d <= drop; d++) sink.set(edge + dir * j, deck + d, GIRDER);
    sink.set(edge + dir * j, deck + drop + 1, turrets-- > 0 ? TURRET : rng.chance(0.5) ? FUEL : GLASS);
  }
}

/** A drifting knot of glass rooms held on station by one armored thruster block. */
export function buildHabs(sink: CellSink, rng: Rng, base: number, cache: boolean): void {
  const cols = 3, rows = 2, rw = 4, rh = 4;
  const c0 = rng.range(2, COLS - cols * rw - 3);
  const top = base - rows * rh;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (i !== 1 && !rng.chance(0.7)) continue;
      const x = c0 + i * rw, y = top + j * rh;
      for (let dx = 0; dx <= rw; dx++) {
        for (let dy = 0; dy <= rh; dy++) {
          if (dx !== 0 && dx !== rw && dy !== 0 && dy !== rh) continue;
          sink.set(x + dx, y + dy, dy === 0 || dy === rh ? PLATING : GLASS);
        }
      }
      const roll = rng.float();
      if (roll < 0.3) sink.set(x + 2, y + rh - 1, FUEL);
      else if (roll < 0.5) sink.set(x + 1 + rng.int(2), y + rh - 1, PLATING);
      else if (cache) (sink.set(x + 2, y + rh - 1, CACHE), (cache = false));
    }
  }
  // The thruster block sits on the shared wall of the two centre rooms.
  for (let dx = 1; dx <= 2; dx++) {
    for (let dy = -1; dy <= 0; dy++) sink.set(c0 + rw + dx, top + rh + dy, ARMOR, FLAG_ANCHOR);
  }
}

/** Orbital Slums: lots of glass and plating, easy collapse, gentle intro. */
export function genSlums(rng: Rng, opts: { cache: boolean; threat: number; easy: boolean }): Chunk {
  const chunk = new Chunk(48);
  const base = chunk.h - 1;
  const roll = opts.easy ? 0 : rng.float();
  const turretOdds = opts.easy ? 0 : Math.min(0.9, 0.45 + opts.threat * 0.1);
  if (roll < 0.5) {
    const W = 2 * rng.range(4, 8);
    buildTower(chunk, rng, base, {
      c0: rng.range(1, COLS - W - 1), W,
      floors: rng.range(2, 4), fh: rng.range(5, 6),
      turrets: rng.chance(turretOdds) ? (W >= 12 && rng.chance(0.4) ? 2 : 1) : 0,
      cache: opts.cache,
    });
    // Sometimes a second, small tower shares the stratum.
    if (W <= 12 && rng.chance(0.45)) {
      const W2 = 2 * rng.range(3, 4);
      const leftFree = chunk.get(2, base) === 0 && chunk.get(W2 + 2, base) === 0;
      const c2 = leftFree ? 1 : COLS - W2 - 1;
      let clear = true;
      for (let c = c2 - 1; c <= c2 + W2; c++) for (let r = base - 20; r <= base; r++) if (chunk.get(c, r)) clear = false;
      if (clear) buildTower(chunk, rng, base, { c0: c2, W: W2, floors: rng.range(1, 2), fh: 5, turrets: 0, cache: false });
    }
  } else if (roll < 0.78) {
    buildBridge(chunk, rng, base, rng.chance(turretOdds) ? 1 : 0, opts.cache);
  } else {
    buildHabs(chunk, rng, base, opts.cache);
  }
  return chunk;
}

/** Stamp a boss prefab, centred. Core cells are its anchors: whatever is cut off from the core falls away. */
export function genBoss(def: BossDef): Chunk {
  const chunk = new Chunk(def.rows.length);
  const c0 = (COLS - def.rows[0].length) >> 1;
  def.rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const id = def.legend[row[c]];
      if (!id) continue;
      const m = MATERIALS.findIndex((x) => x.id === id);
      chunk.set(c0 + c, r, m, id === 'bosscore' ? FLAG_ANCHOR : 0);
    }
  });
  return chunk;
}
