import biomes from '../data/biomes.json';
import bosses from '../data/bosses.json';
import { ARMOR, CACHE, FUEL, GIRDER, GLASS, HULLBLOCK, ICE, MATERIALS, PIPE, PLATING, REACTOR, TURRET, VENT } from './materials';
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
  hint: string;
  phases: { gunPeriod: number; bayPeriod?: number; grabPeriod?: number; wavePeriod?: number; burstPeriod?: number; burstCount?: number }[];
}
export const BOSSES = bosses as unknown as BossDef[];

export interface BiomeDef {
  id: string;
  name: string;
  bg: string;
  star: string[];
  style: { wall: string; fuel: number; reactor: number; vents: number };
  /** Structure generators and their weights. */
  gens: [string, number][];
  turretBase: number;
}
export const BIOMES = biomes as unknown as BiomeDef[];

/** How a biome dresses the shared structure generators. */
export interface Style {
  wall: number;
  fuel: number;
  reactor: number;
  vents: number;
}
const matIndex = (id: string): number => MATERIALS.findIndex((m) => m.id === id);
export const styleOf = (b: BiomeDef): Style => ({ ...b.style, wall: matIndex(b.style.wall) });
const SLUMS: Style = { wall: GLASS, fuel: 0.08, reactor: 0.45, vents: 0 };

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
  style?: Style;
  /** Extra turrets buried among the clutter on the floors (dig them out). */
  innerTurrets?: number;
}

/**
 * A tower on stilts: armored, anchored feet -> girder legs -> stacked floors
 * (plate, glass walls, girder columns, clutter, fuel, maybe a reactor) -> roof.
 * Cutting the legs or any full storey of supports drops everything above it.
 */
export function buildTower(sink: CellSink, rng: Rng, base: number, o: TowerOpts): void {
  const { c0, W, floors, fh } = o;
  const st = o.style ?? SLUMS;
  let inner = o.innerTurrets ?? 0;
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
  // Foundry: slag vents drip from under the first floor.
  if (st.vents && rng.chance(0.6)) sink.set(c0 + footW + rng.int(Math.max(1, W - footW * 2)), legTop, VENT);

  const inset = W >= 12 ? 3 : 2;
  const colA = c0 + inset + (W >= 12 ? rng.int(2) : 0);
  const colB = c0 + W - 1 - inset - (W >= 12 ? rng.int(2) : 0);
  const colMid = W >= 16 ? c0 + (W >> 1) - rng.int(2) : -1;
  const reactorFloor = W >= 10 && rng.chance(st.reactor) ? rng.int(floors) : -1;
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
      sink.set(left, r, r === y - 3 ? PLATING : st.wall);
      sink.set(right, r, r === y - 3 ? PLATING : st.wall);
      for (const c of columns) sink.set(c, r, GIRDER);
    }
    // Clutter standing on the floor plate.
    const free: number[] = [];
    for (let c = left + 1; c < right; c++) {
      if (columns.includes(c)) continue;
      const roll = rng.float();
      if (roll < st.fuel) {
        sink.set(c, y - 1, FUEL);
        if (rng.chance(0.4)) sink.set(c, y - 2, FUEL);
      } else if (inner > 0 && roll > 0.9) {
        sink.set(c, y - 1, TURRET);
        inner--;
      } else if (roll < st.fuel + 0.12) {
        sink.set(c, y - 1, rng.chance(0.3) ? HULLBLOCK : PLATING);
        if (rng.chance(0.35)) sink.set(c, y - 2, PLATING);
      } else if (roll < st.fuel + 0.22) {
        sink.set(c, y - fh + 1, st.wall === PLATING ? PIPE : st.wall); // hanging light fixtures (icicles, feed pipes)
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
export function buildBridge(sink: CellSink, rng: Rng, base: number, turrets: number, cache: boolean, st: Style = SLUMS): void {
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
        if (wall) sink.set(edge + dir * (k + dx), deck - dy, dy === h ? PLATING : st.wall);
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

/**
 * Foundry: fuel pipelines strung between armored pylons at the screen edges.
 * Pipes chain-detonate along their length until a valve block stops the run.
 */
export function buildPipeRack(sink: CellSink, rng: Rng, base: number, turrets: number, cache: boolean): void {
  const runs = rng.range(2, 3);
  const top = base - (runs - 1) * 5 - 1;
  for (const edge of [0, COLS - 1]) {
    const dir = edge === 0 ? 1 : -1;
    for (let r = top - 1; r <= base; r++) {
      sink.set(edge, r, ARMOR, FLAG_ANCHOR);
      sink.set(edge + dir, r, ARMOR, FLAG_ANCHOR);
    }
  }
  // A way through: one stretch of columns that no run crosses.
  const gap0 = rng.range(6, COLS - 13), gapW = rng.range(5, 7);
  for (let k = 0; k < runs; k++) {
    const y = top + k * 5;
    for (let c = 2; c < COLS - 2; c++) {
      if (c >= gap0 && c < gap0 + gapW) continue;
      const valve = c % 6 === 3 || c === gap0 - 1 || c === gap0 + gapW;
      sink.set(c, y, valve ? HULLBLOCK : PIPE);
      if (valve && k < runs - 1) for (let d = 1; d < 5; d++) sink.set(c, y + d, GIRDER);
      if (valve && k === runs - 1 && rng.chance(0.45)) sink.set(c, y + 1, turrets-- > 0 ? TURRET : VENT);
      if (valve && k === 0 && cache && rng.chance(0.3)) (sink.set(c, y - 1, CACHE), (cache = false));
    }
  }
  if (cache) sink.set(gap0 - 1, top - 1, CACHE);
}

/** Foundry: fuel tanks on a stilted deck. Breach a shell and the whole tank goes. */
export function buildTanks(sink: CellSink, rng: Rng, base: number, turrets: number, cache: boolean): void {
  const n = rng.range(2, 3);
  const W = n * 8 + 1;
  const c0 = rng.range(1, COLS - W - 1);
  const deck = base - 6;
  for (const fc of [c0, c0 + W - 3]) {
    for (let c = fc; c < fc + 3; c++) {
      sink.set(c, base, ARMOR, FLAG_ANCHOR);
      sink.set(c, base - 1, ARMOR, FLAG_ANCHOR);
    }
    for (let r = deck + 1; r <= base - 2; r++) (sink.set(fc, r, GIRDER), sink.set(fc + 2, r, GIRDER));
  }
  for (let c = c0; c < c0 + W; c++) sink.set(c, deck, c % 4 === 0 ? HULLBLOCK : PLATING);
  for (let k = 0; k < turrets; k++) sink.set(c0 + 4 + rng.int(W - 8), deck + 1, TURRET);
  if (rng.chance(0.7)) sink.set(c0 + 4 + rng.int(W - 8), deck + 1, VENT);
  for (let k = 0; k < n; k++) {
    const x = c0 + 1 + k * 8, w = rng.range(5, 7), h = rng.range(4, 7);
    const core = k === 1 && rng.chance(0.5) ? REACTOR : FUEL;
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 1; dy <= h; dy++) {
        const shell = dx === 0 || dx === w - 1 || dy === h || dy === 1;
        const corner = (dx === 0 || dx === w - 1) && dy === h;
        if (corner) continue;
        sink.set(x + dx, deck - dy, shell ? (dy === 1 ? HULLBLOCK : PLATING) : core === REACTOR && (dx < 2 || dx > w - 3) ? PLATING : core);
      }
    }
    for (let d = 1; d <= 2; d++) sink.set(x + (w >> 1), deck - h - d, PIPE);
    if (cache && k === 0) (sink.set(x + (w >> 1), deck - h - 3, CACHE), (cache = false));
  }
}

/** Frozen Hulks: a mass of brittle ice around an armored knot of old hull, with things frozen inside. */
export function buildBerg(sink: CellSink, rng: Rng, base: number, turrets: number, cache: boolean): void {
  const rx = rng.range(6, 10), ry = rng.range(5, 7);
  const cx = rng.range(rx + 1, COLS - rx - 2), cy = base - ry - 2;
  for (let dy = -ry; dy <= ry; dy++) {
    for (let dx = -rx; dx <= rx; dx++) {
      const d = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
      if (d > 1 || (d > 0.75 && rng.chance(0.4))) continue;
      // Old hull ribs run through the ice.
      const rib = (dx === -3 || dx === 3) && Math.abs(dy) < ry - 1;
      const keel = dy === 1 && Math.abs(dx) <= 3;
      sink.set(cx + dx, cy + dy, rib || keel ? HULLBLOCK : ICE);
    }
  }
  for (let dx = 0; dx <= 1; dx++) for (let dy = 0; dy <= 1; dy++) sink.set(cx + dx, cy + dy, ARMOR, FLAG_ANCHOR);
  const spots: number[][] = [[-2, -2], [2, -2], [-1, 3], [2, 3], [-5, 0], [5, 0], [0, -3]];
  const take = () => spots.splice(rng.int(spots.length), 1)[0];
  if (rng.chance(0.5)) { const p = take(); sink.set(cx + p[0], cy + p[1], REACTOR); }
  for (let k = rng.range(1, 2); k > 0; k--) { const p = take(); sink.set(cx + p[0], cy + p[1], FUEL); }
  if (cache) { const p = take(); sink.set(cx + p[0], cy + p[1], CACHE); }
  // Turrets frozen into the underside.
  for (let k = 0; k < turrets; k++) {
    const dx = rng.range(-rx + 2, rx - 2);
    let dy = ry;
    while (dy > 0 && !sink.get!(cx + dx, cy + dy)) dy--;
    sink.set(cx + dx, cy + dy, TURRET);
  }
  // Icicles.
  for (let k = rng.range(2, 4); k > 0; k--) {
    const dx = rng.range(-rx + 1, rx - 1);
    let dy = ry;
    while (dy > 0 && !sink.get!(cx + dx, cy + dy)) dy--;
    if (sink.get!(cx + dx, cy + dy) === ICE) for (let d = 1; d <= rng.range(1, 3); d++) sink.set(cx + dx, cy + dy + d, ICE);
  }
}

/** One stratum of a biome's Flow: whichever of its structure types the dice pick. */
export function genFlow(rng: Rng, biome: BiomeDef, opts: { cache: boolean; threat: number; easy: boolean }): Chunk {
  const chunk = new Chunk(48);
  const base = chunk.h - 1;
  const st = styleOf(biome);
  const turretOdds = opts.easy ? 0 : Math.min(0.9, biome.turretBase + opts.threat * 0.1);
  const turrets = (two: boolean) => (rng.chance(turretOdds) ? (two && rng.chance(0.4) ? 2 : 1) : 0);
  let kind = biome.gens[0][0];
  if (!opts.easy) {
    let roll = rng.float() * biome.gens.reduce((a, g) => a + g[1], 0);
    for (const g of biome.gens) {
      kind = g[0];
      if ((roll -= g[1]) < 0) break;
    }
  }
  if (kind === 'tower') {
    const W = 2 * rng.range(4, 8);
    buildTower(chunk, rng, base, {
      c0: rng.range(1, COLS - W - 1), W,
      floors: rng.range(2, 4), fh: rng.range(5, 6),
      turrets: turrets(W >= 12), cache: opts.cache, style: st,
    });
    // Sometimes a second, small tower shares the stratum.
    if (W <= 12 && rng.chance(0.45)) {
      const W2 = 2 * rng.range(3, 4);
      const leftFree = chunk.get(2, base) === 0 && chunk.get(W2 + 2, base) === 0;
      const c2 = leftFree ? 1 : COLS - W2 - 1;
      let clear = true;
      for (let c = c2 - 1; c <= c2 + W2; c++) for (let r = base - 20; r <= base; r++) if (chunk.get(c, r)) clear = false;
      if (clear) buildTower(chunk, rng, base, { c0: c2, W: W2, floors: rng.range(1, 2), fh: 5, turrets: 0, cache: false, style: st });
    }
  } else if (kind === 'bridge') buildBridge(chunk, rng, base, turrets(false), opts.cache, st);
  else if (kind === 'habs') buildHabs(chunk, rng, base, opts.cache);
  else if (kind === 'piperack') buildPipeRack(chunk, rng, base, turrets(true), opts.cache);
  else if (kind === 'tanks') buildTanks(chunk, rng, base, turrets(false), opts.cache);
  else buildBerg(chunk, rng, base, turrets(true), opts.cache);
  prune(chunk);
  return chunk;
}

/** Orbital Slums flow (kept for tests and the sprite viewer). */
export function genSlums(rng: Rng, opts: { cache: boolean; threat: number; easy: boolean }): Chunk {
  return genFlow(rng, BIOMES[0], opts);
}

/**
 * Demolition Site: one huge tower with turrets buried in its floors.
 * Returns the chunk; the director locks the camera on it.
 */
export function genSite(rng: Rng, biome: BiomeDef, threat: number): Chunk {
  const chunk = new Chunk(48);
  const W = 2 * rng.range(11, 13);
  buildTower(chunk, rng, chunk.h - 1, {
    c0: (COLS - W) >> 1, W, floors: 4, fh: 6, turrets: 2, cache: false,
    style: styleOf(biome), innerTurrets: 2 + Math.min(2, threat),
  });
  return chunk;
}

/** Salvage Wreck: a derelict ship hanging off an armored spine, with crates in its holds. */
export function genWreck(rng: Rng, biome: BiomeDef): Chunk {
  const chunk = new Chunk(20);
  const len = rng.range(20, 26), h = 9;
  const c0 = rng.range(1, COLS - len - 1);
  const flip = rng.chance(0.5);
  const top = chunk.h - h - 1;
  const st = styleOf(biome);
  const crates = [7, 10, 15];
  for (let i = 0; i < len; i++) {
    const c = c0 + (flip ? len - 1 - i : i);
    // Hull profile: pointed bow, fat midsection, squared-off stern.
    const half = i < 6 ? 1 + (i >> 1) : 4;
    for (let dy = -half; dy <= half; dy++) {
      const r = top + 4 + dy;
      const shell = Math.abs(dy) === half || i === len - 1 || i === 0;
      const bulkhead = i % 6 === 5;
      if (dy === 0 && i >= 4) sink0(chunk, c, r, i >= 8 && i <= 11 ? ARMOR : HULLBLOCK, i >= 8 && i <= 11);
      else if (shell) { if (!rng.chance(0.04)) chunk.set(c, r, i < 5 ? st.wall === PLATING ? GLASS : st.wall : rng.chance(0.3) ? HULLBLOCK : PLATING); }
      else if (bulkhead) chunk.set(c, r, PLATING);
      else if (crates.includes(i) && dy === (i % 2 ? 2 : -2)) chunk.set(c, r, CACHE);
      else if (crates.includes(i) && dy === (i % 2 ? 1 : -1)) chunk.set(c, r, PLATING);
      else if (i > len - 5 && Math.abs(dy) === 2 && rng.chance(0.5)) chunk.set(c, r, FUEL);
      else if (rng.chance(0.06)) chunk.set(c, r, GIRDER);
    }
    // Engine bells on the stern.
    if (i === len - 1) for (const dy of [-3, 3]) chunk.set(c + (flip ? -1 : 1), top + 4 + dy, HULLBLOCK);
  }
  prune(chunk);
  return chunk;
}

/** Drop any cell that does not connect to an anchor, so nothing falls the moment it scrolls in. */
export function prune(chunk: Chunk): void {
  const n = chunk.mat.length;
  const seen = new Uint8Array(n);
  const stack: number[] = [];
  for (let i = 0; i < n; i++) if (chunk.mat[i] && chunk.flags[i] & FLAG_ANCHOR) (seen[i] = 1), stack.push(i);
  while (stack.length) {
    const i = stack.pop()!;
    const c = i % COLS;
    for (const j of [i - COLS, i + COLS, c > 0 ? i - 1 : -1, c < COLS - 1 ? i + 1 : -1]) {
      if (j >= 0 && j < n && chunk.mat[j] && !seen[j]) (seen[j] = 1), stack.push(j);
    }
  }
  chunk.minRow = chunk.h;
  for (let i = 0; i < n; i++) {
    if (chunk.mat[i] && !seen[i]) chunk.mat[i] = 0;
    else if (chunk.mat[i] && ((i / COLS) | 0) < chunk.minRow) chunk.minRow = (i / COLS) | 0;
  }
}
function sink0(chunk: Chunk, c: number, r: number, m: number, anchor: boolean): void {
  chunk.set(c, r, m, anchor ? FLAG_ANCHOR : 0);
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
