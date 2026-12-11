import { describe, expect, it } from 'vitest';
import { Collapse } from '../src/sim/collapse';
import { ARMOR, FUEL, GIRDER, GLASS, HULLBLOCK, PLATING } from '../src/sim/materials';
import { Debris, Input, NO_INPUT, Sim, T } from '../src/sim/sim';
import { COLS, FLAG_ANCHOR, ROWS, World } from '../src/sim/world';

function finish(c: Collapse, w: World, budget = 1e9): Int32Array[] {
  for (let k = 0; k < 10000; k++) {
    const out = c.step(w, budget);
    if (out) return out;
  }
  throw new Error('collapse never finished');
}

/** A sim with an empty grid, for hand-built scenarios. */
function blankSim(): Sim {
  const sim = new Sim(1);
  sim.world.clear();
  sim.world.flushDirty();
  sim.towerCells = -1; // never auto-rebuild
  sim.collapse.restart();
  return sim;
}

describe('collapse flood-fill', () => {
  it('keeps everything that still reaches an anchor', () => {
    const w = new World();
    w.set(5, 20, ARMOR, FLAG_ANCHOR);
    for (let r = 10; r < 20; r++) w.set(5, r, GIRDER);
    for (let c = 6; c < 12; c++) w.set(c, 10, PLATING);
    const c = new Collapse();
    c.request();
    expect(finish(c, w)).toEqual([]);
  });

  it('returns each unsupported component once the support is cut', () => {
    const w = new World();
    w.set(5, 20, ARMOR, FLAG_ANCHOR);
    for (let r = 10; r < 20; r++) w.set(5, r, GIRDER);
    for (let c = 6; c < 12; c++) w.set(c, 10, PLATING);
    w.set(20, 5, GLASS); // never attached to anything
    w.remove(15 * COLS + 5);
    const c = new Collapse();
    c.request();
    const out = finish(c, w).map((a) => a.length).sort((a, b) => a - b);
    expect(out).toEqual([1, 5 + 6]);
    // The stub below the cut is still standing.
    expect(w.solidAt(5, 16)).toBe(true);
  });

  it('gives the same answer when throttled to a tiny budget', () => {
    const build = () => {
      const w = new World();
      w.set(0, ROWS - 1, ARMOR, FLAG_ANCHOR);
      for (let c = 1; c < COLS; c++) w.set(c, ROWS - 1, PLATING);
      for (let r = 0; r < ROWS - 1; r++) w.set(COLS - 1, r, GIRDER);
      for (let c = 3; c < 9; c++) w.set(c, 30, GLASS);
      return w;
    };
    const a = new Collapse(), b = new Collapse();
    a.request();
    b.request();
    const full = finish(a, build());
    const slow = finish(b, build(), 150); // one queue node per step once the anchor scan is paid for
    expect(slow.map((x) => Array.from(x))).toEqual(full.map((x) => Array.from(x)));
    expect(full.length).toBe(1);
  });
});

describe('slabs', () => {
  it('drops an undercut block, which lands and settles as rubble', () => {
    const sim = blankSim();
    const w = sim.world;
    for (let c = 10; c < 14; c++) w.set(c, 40, ARMOR, FLAG_ANCHOR);
    w.set(11, 39, GIRDER);
    for (let r = 30; r < 39; r++) for (let c = 10; c < 14; c++) w.set(c, r, HULLBLOCK);
    for (let k = 0; k < 5; k++) sim.step(NO_INPUT);
    expect(sim.slabs.length).toBe(0);

    w.remove(39 * COLS + 11);
    sim.collapse.request();
    sim.step(NO_INPUT);
    expect(sim.slabs.length).toBe(1);
    expect(sim.slabs[0].mass).toBe(36);

    for (let k = 0; k < 300; k++) sim.step(NO_INPUT);
    expect(sim.slabs.length).toBe(0);
    // Some rubble survived the landing, one row lower, and all of it is supported again.
    expect(w.solidCount).toBeGreaterThan(4 + 8);
    expect(w.solidCount).toBeLessThanOrEqual(4 + 36);
    expect(w.solidAt(11, 30)).toBe(false);
    sim.collapse.request();
    expect(finish(sim.collapse, w)).toEqual([]);
  });

  it('never loses or duplicates mass in a full tower collapse', () => {
    const sim = new Sim(7);
    // Smash every leg cell by hand, then let it all come down.
    for (let i = 0; i < sim.world.mat.length; i++) {
      if (sim.world.mat[i] === GIRDER && ((i / COLS) | 0) >= 37) sim.world.remove(i);
    }
    sim.collapse.request();
    let impacts = 0;
    for (let k = 0; k < 900; k++) {
      sim.step(NO_INPUT);
      impacts += sim.events.filter((e) => e.t === 'slabImpact').length;
      for (const s of sim.slabs) expect(s.mat.reduce((n, m) => n + (m ? 1 : 0), 0)).toBe(s.mass);
    }
    expect(impacts).toBeGreaterThan(2);
    expect(sim.tonnage).toBeGreaterThan(200);
  });
});

describe('damage rules', () => {
  it('armor shrugs off bullets but not Smash', () => {
    const sim = blankSim();
    for (let c = 15; c < 19; c++) sim.world.set(c, 40, ARMOR, FLAG_ANCHOR);
    sim.ship.x = 135;
    sim.ship.y = 400;
    for (let k = 0; k < 240; k++) sim.step({ ...NO_INPUT, fire: true });
    expect(sim.world.solidCount).toBe(4);
    const before = sim.world.hp[40 * COLS + 16] + sim.world.hp[40 * COLS + 17];
    sim.ship.y = 345;
    sim.step({ ...NO_INPUT, smash: true });
    for (let k = 0; k < 20; k++) sim.step(NO_INPUT);
    const after = sim.world.hp[40 * COLS + 16] + sim.world.hp[40 * COLS + 17];
    expect(after).toBeLessThan(before);
  });

  it('fuel chains', () => {
    const sim = blankSim();
    for (let c = 3; c < 31; c++) sim.world.set(c, 9, ARMOR, FLAG_ANCHOR);
    for (let c = 3; c < 30; c += 2) {
      sim.world.set(c, 10, FUEL);
      sim.world.set(c + 1, 10, PLATING);
    }
    sim.ship.x = 3 * 8 + 3;
    sim.ship.y = 200;
    let blasts = 0;
    for (let k = 0; k < 400; k++) {
      sim.step({ ...NO_INPUT, fire: k < 60 });
      blasts += sim.events.filter((e) => e.t === 'blast').length;
    }
    expect(blasts).toBe(14);
    expect(sim.world.solidCount).toBe(28);
  });
});

describe('vacuum', () => {
  it('pulls debris in the forward cone and ignores debris behind', () => {
    const sim = blankSim();
    const add = (sim as unknown as { addDebris: (...a: number[]) => void }).addDebris.bind(sim);
    sim.ship.x = 135;
    sim.ship.y = 300;
    add(Debris.Scrap, 135, 300 - 40, 0, 0, 1);
    add(Debris.Scrap, 135, 300 + 40, 0, 0, 1);
    for (let k = 0; k < 120; k++) sim.step({ ...NO_INPUT, vacuum: true });
    expect(sim.scrap).toBe(1);
    expect(sim.debrisCount).toBe(1);
  });

  it('caps cargo at 99 Scrap', () => {
    const sim = blankSim();
    const add = (sim as unknown as { addDebris: (...a: number[]) => void }).addDebris.bind(sim);
    for (let k = 0; k < 120; k++) add(Debris.Scrap, sim.ship.x, sim.ship.y - 2, 0, 0, 1);
    for (let k = 0; k < 10; k++) sim.step(NO_INPUT);
    expect(sim.scrap).toBe(T.cargo.maxScrap);
  });
});

describe('determinism', () => {
  const script = (f: number): Input => ({
    mx: Math.sin(f / 37),
    my: f < 200 ? -0.6 : Math.cos(f / 53),
    fire: f % 90 < 70,
    vacuum: f % 120 > 80,
    smash: f % 75 === 0,
    reset: false,
  });
  const run = (seed: number) => {
    const sim = new Sim(seed);
    for (let f = 0; f < 3000; f++) sim.step(script(f));
    return { hash: sim.hash(), tonnage: sim.tonnage };
  };
  it('same seed + same inputs = same run', () => {
    const a = run(1234);
    expect(run(1234)).toEqual(a);
    expect(a.tonnage).toBeGreaterThan(0);
  });
  it('different seeds diverge', () => {
    expect(run(1).hash).not.toBe(run(2).hash);
  });
});
