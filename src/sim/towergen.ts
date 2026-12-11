import { Rng } from './rng';
import { ARMOR, FUEL, GIRDER, GLASS, HULLBLOCK, PLATING, REACTOR } from './materials';
import { COLS, FLAG_ANCHOR, World } from './world';

/** Bottom row of the tower's feet. Everything below is open sky for the ship. */
export const TOWER_BASE_ROW = 42;

/**
 * M0 test structure: a tower on stilts.
 *
 * Armored, anchored feet -> girder legs -> stacked floors (plate, glass walls,
 * girder columns, clutter, fuel, one reactor) -> roof. Cutting the legs or any
 * full storey of supports drops everything above it, which then pancakes.
 */
export function buildTower(world: World, rng: Rng): void {
  const W = 2 * rng.range(7, 10);
  const c0 = (COLS - W) >> 1;
  const floors = rng.range(4, 5);
  const fh = rng.range(5, 6);
  const base = TOWER_BASE_ROW;

  // Feet + legs.
  const footW = 4;
  const feet = [c0, c0 + W - footW];
  if (W >= 18 || rng.chance(0.4)) feet.push(c0 + ((W - footW) >> 1));
  const legTop = base - 5;
  for (const fc of feet) {
    for (let c = fc; c < fc + footW; c++) {
      world.set(c, base, ARMOR, FLAG_ANCHOR);
      world.set(c, base - 1, ARMOR, FLAG_ANCHOR);
    }
    for (let r = legTop; r <= base - 2; r++) {
      world.set(fc + 1, r, GIRDER);
      world.set(fc + 2, r, GIRDER);
    }
    // A fuel pod slung under the first floor, beside the leg: shoot it to cut the leg.
    if (rng.chance(0.55)) {
      const side = fc + 1 > c0 + W / 2 ? fc : fc + 3;
      world.set(side, legTop, FUEL);
    }
  }

  // Floors.
  const colA = c0 + 3 + rng.int(2);
  const colB = c0 + W - 4 - rng.int(2);
  const colMid = W >= 16 ? c0 + (W >> 1) - rng.int(2) : -1;
  const reactorFloor = rng.int(floors);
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
      world.set(c, y, columns.includes(c) || c === left || c === right ? HULLBLOCK : PLATING);
    }
    for (let r = y - 1; r > y - fh; r--) {
      world.set(left, r, r === y - 3 ? PLATING : GLASS);
      world.set(right, r, r === y - 3 ? PLATING : GLASS);
      for (const c of columns) world.set(c, r, GIRDER);
    }
    // Clutter standing on the floor plate.
    for (let c = left + 1; c < right; c++) {
      if (columns.includes(c)) continue;
      const roll = rng.float();
      if (roll < 0.09) {
        world.set(c, y - 1, FUEL);
        if (rng.chance(0.4)) world.set(c, y - 2, FUEL);
      } else if (roll < 0.22) {
        world.set(c, y - 1, rng.chance(0.3) ? HULLBLOCK : PLATING);
        if (rng.chance(0.35)) world.set(c, y - 2, PLATING);
      } else if (roll < 0.3) {
        world.set(c, y - fh + 1, GLASS); // hanging light fixtures
      }
    }
    if (f === reactorFloor) {
      let rc = left + 2 + rng.int(Math.max(1, right - left - 4));
      while (columns.includes(rc) || columns.includes(rc + 1)) rc++;
      if (rc + 1 < right) {
        for (let dc = 0; dc < 2; dc++) {
          world.set(rc + dc, y - 1, REACTOR);
          world.set(rc + dc, y - 2, REACTOR);
        }
      }
    }
    y -= fh;
  }

  // Roof, parapet, antenna.
  for (let c = left; c <= right; c++) world.set(c, y, HULLBLOCK);
  world.set(left, y - 1, PLATING);
  world.set(right, y - 1, PLATING);
  const ant = left + 2 + rng.int(right - left - 3);
  const antH = rng.range(2, 4);
  for (let r = 1; r <= antH; r++) world.set(ant, y - r, GIRDER);
  world.set(ant, y - antH - 1, GLASS);
  if (rng.chance(0.6)) {
    const pc = ant + (ant < (left + right) / 2 ? 3 : -5);
    for (let c = pc; c < pc + 3; c++) {
      world.set(c, y - 1, PLATING);
      world.set(c, y - 2, c === pc + 1 ? GLASS : PLATING);
    }
  }
}
