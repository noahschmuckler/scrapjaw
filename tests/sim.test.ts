import { describe, expect, it } from 'vitest';
import { Collapse } from '../src/sim/collapse';
import { BOSSES, buildTower, genBoss, genSlums } from '../src/sim/gen';
import {
  ABOMINATION, addScrap, attach, graftCount, hazardHit, JUNK, makeGraft, mendTarget, rollCache, SLOTS, STANDARD, stress, TUNED, wear,
} from '../src/sim/grafts';
import { ARMOR, BOSSCORE, FUEL, GIRDER, GLASS, HULLBLOCK, PLATING, SHIELDGEN } from '../src/sim/materials';
import { Rng } from '../src/sim/rng';
import { Debris, Input, NO_INPUT, Sim, T } from '../src/sim/sim';
import { COLS, FLAG_ANCHOR, ROWS, TOP, World } from '../src/sim/world';

function finish(c: Collapse, w: World, budget = 1e9): Int32Array[] {
  for (let k = 0; k < 10000; k++) {
    const out = c.step(w, budget);
    if (out) return out;
  }
  throw new Error('collapse never finished');
}

/** A sim with an empty, still sky and a Bare Core, for hand-built scenarios. */
function blankSim(): Sim {
  const sim = new Sim(1);
  sim.director.enabled = false;
  sim.ship.grafts.fill(null);
  return sim;
}
const R = (r: number) => TOP + r; // screen row -> grid row
const run = (sim: Sim, n: number, input: Input = NO_INPUT) => {
  for (let k = 0; k < n; k++) sim.step(input);
};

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
    expect(w.solidAt(5, 16)).toBe(true);
  });

  it('gives the same answer when throttled to a tiny budget', () => {
    const build = () => {
      const w = new World();
      w.set(0, 40, ARMOR, FLAG_ANCHOR);
      for (let c = 1; c < COLS; c++) w.set(c, 40, PLATING);
      for (let r = 5; r < 40; r++) w.set(COLS - 1, r, GIRDER);
      for (let c = 3; c < 9; c++) w.set(c, 30, GLASS);
      return w;
    };
    const a = new Collapse(), b = new Collapse();
    a.request();
    b.request();
    const full = finish(a, build());
    const slow = finish(b, build(), 150);
    expect(slow.map((x) => Array.from(x))).toEqual(full.map((x) => Array.from(x)));
    expect(full.length).toBe(1);
  });

  it('treats the edges of the streamed window as anchors', () => {
    const w = new World();
    for (let r = 0; r < 6; r++) w.set(4, r, GIRDER); // hangs in from above the screen
    for (let r = ROWS - 5; r < ROWS; r++) w.set(9, r, GIRDER); // runs off the bottom
    w.set(20, 20, PLATING);
    w.set(21, 20, PLATING);
    const c = new Collapse();
    c.request();
    expect(finish(c, w).map((a) => a.length)).toEqual([2]);
  });
});

describe('scrolling world', () => {
  it('streams rows in at the top and keeps structures intact', () => {
    const sim = new Sim(3);
    run(sim, 600);
    expect(sim.world.solidCount).toBeGreaterThan(30);
    expect(sim.altitude).toBeCloseTo(600 * T.run.scrollSpeed, 3);
    // Nothing should have fallen apart just from scrolling in.
    expect(sim.slabs.length).toBe(0);
    expect(sim.tonnage).toBe(0);
  });

  it('generates structures that are fully supported', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = new Rng(seed);
      const ch = genSlums(rng, { cache: seed % 3 === 0, threat: seed % 4, easy: false });
      const w = new World();
      for (let r = ch.minRow; r < ch.h; r++) {
        for (let c = 0; c < COLS; c++) if (ch.get(c, r)) w.set(c, r - ch.minRow + 8, ch.get(c, r), ch.flags[r * COLS + c]);
      }
      const c = new Collapse();
      c.request();
      expect(finish(c, w), `seed ${seed}`).toEqual([]);
    }
  });

  it('pins and Core-strikes a ship that cannot get out of the way', () => {
    const sim = blankSim();
    sim.ship.x = 135;
    sim.ship.y = 471;
    for (let c = 10; c < 24; c++) for (let r = 56; r < 60; r++) sim.world.set(c, R(r), ARMOR, FLAG_ANCHOR);
    run(sim, 3);
    expect(sim.rattles).toBe(1);
    expect(sim.shipBlocked(sim.ship.x, sim.ship.y)).toBe(false);
  });
});

describe('slabs', () => {
  it('drops an undercut block, which lands and settles as rubble', () => {
    const sim = blankSim();
    const w = sim.world;
    for (let c = 10; c < 14; c++) w.set(c, R(40), ARMOR, FLAG_ANCHOR);
    w.set(11, R(39), GIRDER);
    for (let r = 30; r < 39; r++) for (let c = 10; c < 14; c++) w.set(c, R(r), HULLBLOCK);
    sim.collapse.request();
    run(sim, 5);
    expect(sim.slabs.length).toBe(0);

    w.remove(R(39) * COLS + 11);
    sim.collapse.request();
    sim.step(NO_INPUT);
    expect(sim.slabs.length).toBe(1);
    expect(sim.slabs[0].mass).toBe(36);

    run(sim, 300);
    expect(sim.slabs.length).toBe(0);
    expect(w.solidCount).toBeGreaterThan(4 + 8);
    expect(w.solidCount).toBeLessThanOrEqual(4 + 36);
    expect(w.solidAt(11, R(30))).toBe(false);
    sim.collapse.request();
    expect(finish(sim.collapse, w)).toEqual([]);
  });

  it('never loses or duplicates mass in a full tower collapse, even while scrolling', () => {
    const sim = new Sim(7);
    sim.world.clear();
    buildTower(sim.world, sim.rng, R(40), { c0: 8, W: 18, floors: 4, fh: 6, turrets: 0, cache: false });
    for (let i = 0; i < sim.world.mat.length; i++) {
      if (sim.world.mat[i] === GIRDER && ((i / COLS) | 0) >= R(37)) sim.world.remove(i);
    }
    sim.collapse.request();
    let impacts = 0;
    for (let k = 0; k < 600; k++) {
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
    for (let c = 15; c < 19; c++) sim.world.set(c, R(40), ARMOR, FLAG_ANCHOR);
    sim.ship.x = 135;
    sim.ship.y = 400;
    run(sim, 240, { ...NO_INPUT, fire: true });
    expect(sim.world.solidCount).toBe(4);
    const i = R(40) * COLS + 16;
    const before = sim.world.hp[i] + sim.world.hp[i + 1];
    sim.ship.y = 345;
    sim.step({ ...NO_INPUT, smash: true });
    run(sim, 20);
    expect(sim.world.hp[i] + sim.world.hp[i + 1]).toBeLessThan(before);
  });

  it('fuel chains', () => {
    const sim = blankSim();
    for (let c = 3; c < 31; c++) sim.world.set(c, R(9), ARMOR, FLAG_ANCHOR);
    for (let c = 3; c < 30; c += 2) {
      sim.world.set(c, R(10), FUEL);
      sim.world.set(c + 1, R(10), PLATING);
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
  const add = (sim: Sim) => (sim as unknown as { addDebris: (...a: number[]) => void }).addDebris.bind(sim);
  it('pulls debris in the forward cone and ignores debris behind', () => {
    const sim = blankSim();
    sim.ship.x = 135;
    sim.ship.y = 300;
    add(sim)(Debris.Scrap, 135, 300 - 40, 0, 0, 1);
    add(sim)(Debris.Scrap, 135, 300 + 40, 0, 0, 1);
    run(sim, 120, { ...NO_INPUT, vacuum: true });
    expect(sim.scrap).toBe(1);
    expect(sim.debrisCount).toBe(1);
  });

  it('caps cargo at 99 Scrap', () => {
    const sim = blankSim();
    for (let k = 0; k < 120; k++) add(sim)(Debris.Scrap, sim.ship.x, sim.ship.y - 2, 0, 0, 1);
    run(sim, 10);
    expect(sim.scrap).toBe(T.cargo.maxScrap);
  });
});

describe('graft wear', () => {
  it('rarity sets durability', () => {
    expect(makeGraft('vulcan', JUNK).max).toBe(50);
    expect(makeGraft('vulcan', STANDARD).max).toBe(100);
    expect(makeGraft('vulcan', TUNED).max).toBe(125);
    expect(makeGraft('launcher', ABOMINATION).max).toBe(150);
  });

  it('Fire wear: 1 durability per N shots', () => {
    const sim = blankSim();
    const g = makeGraft('vulcan', STANDARD);
    attach(sim, 2, g);
    run(sim, 600, { ...NO_INPUT, fire: true });
    const per = g.def.wear.per!;
    expect(g.uses).toBeGreaterThan(100);
    expect(g.dur).toBe(100 - Math.floor(g.uses / per));
  });

  it('a weapon in constant use lasts 3 to 5 minutes', () => {
    for (const id of ['vulcan', 'scatter', 'mortar']) {
      const g = makeGraft(id, STANDARD);
      const shotsPerSec = 60 / g.def.weapon!.interval;
      const seconds = (g.max * g.def.wear.per!) / shotsPerSec;
      expect(seconds, id).toBeGreaterThanOrEqual(180);
      expect(seconds, id).toBeLessThanOrEqual(300);
    }
  });

  it('Tick wear drains a passive slowly (8 to 10 minutes)', () => {
    const sim = blankSim();
    const g = makeGraft('magnet', STANDARD);
    attach(sim, 3, g);
    run(sim, 3600);
    expect(g.dur).toBe(100 - 3600 / g.def.wear.per!);
    const minutes = (g.max * g.def.wear.per!) / 3600;
    expect(minutes).toBeGreaterThanOrEqual(8);
    expect(minutes).toBeLessThanOrEqual(10);
  });

  it('Pulse wear: the Wrecking Ram pays per Smash and shortens the cooldown', () => {
    const sim = blankSim();
    const g = makeGraft('ram', STANDARD);
    attach(sim, 0, g);
    sim.step({ ...NO_INPUT, smash: true });
    expect(g.dur).toBe(100 - g.def.wear.amount!);
    expect(sim.ship.smashCd).toBeLessThan(T.smash.cooldown * 0.7);
  });
});

describe('Stress and hit resolution', () => {
  it('a hazard on a graft hitbox Stresses that graft', () => {
    const sim = blankSim();
    const a = makeGraft('vulcan', STANDARD), b = makeGraft('vulcan', STANDARD);
    attach(sim, 1, a);
    attach(sim, 2, b);
    expect(hazardHit(sim, sim.ship.x + SLOTS[2].ox, sim.ship.y + SLOTS[2].oy, 1.5)).toBe(true);
    expect(b.dur).toBe(100 - 10);
    expect(a.dur).toBe(100);
    // i-frames: a second hit right away does nothing.
    expect(hazardHit(sim, sim.ship.x + SLOTS[1].ox, sim.ship.y + SLOTS[1].oy, 1.5)).toBe(false);
    expect(sim.ship.iframes).toBe(T.ship.iframes);
  });

  it('a Core strike deals double Stress to the nearest graft', () => {
    const sim = blankSim();
    const g = makeGraft('plate', STANDARD);
    attach(sim, 5, g);
    expect(hazardHit(sim, sim.ship.x, sim.ship.y, 1.5)).toBe(true);
    expect(g.dur).toBe(100 - 10 * 2 * g.def.wear.stressMul!);
    expect(sim.rattles).toBe(0);
  });

  it('a Core strike on a Bare ship is a Rattle: half the cargo spills', () => {
    const sim = blankSim();
    sim.scrap = 40;
    sim.havocChain = 100;
    expect(hazardHit(sim, sim.ship.x, sim.ship.y, 1.5)).toBe(true);
    expect(sim.rattles).toBe(1);
    expect(sim.scrap).toBe(20);
    expect(sim.havoc).toBe(1);
    expect(sim.ship.iframes).toBe(T.ship.rattleIframes);
  });

  it('a near miss touches nothing', () => {
    const sim = blankSim();
    attach(sim, 2, makeGraft('vulcan', STANDARD));
    expect(hazardHit(sim, sim.ship.x - 14, sim.ship.y, 1.5)).toBe(false);
  });

  it('a Plate Rack soaks half the Stress aimed at other grafts, at double cost to itself', () => {
    const sim = blankSim();
    const gun = makeGraft('vulcan', STANDARD), plate = makeGraft('plate', STANDARD);
    attach(sim, 2, gun);
    attach(sim, 5, plate);
    stress(sim, 2, 10);
    expect(gun.dur).toBe(95);
    expect(plate.dur).toBe(90);
  });

  it('Stress grows with Threat', () => {
    const sim = blankSim();
    sim.threat = 3;
    expect(sim.stressAmount()).toBe(10 + 3 * 3);
  });
});

describe('break, Husk, re-attach', () => {
  const broken = () => {
    const sim = blankSim();
    sim.ship.x = 135;
    sim.ship.y = 300;
    const g = makeGraft('vulcan', TUNED);
    attach(sim, 2, g);
    wear(sim, 2, 999);
    return { sim, g };
  };

  it('at 0 durability the graft pops off as a Husk and the slot empties', () => {
    const { sim, g } = broken();
    expect(sim.ship.grafts[2]).toBeNull();
    expect(sim.husks.length).toBe(1);
    expect(sim.husks[0].graft).toBe(g);
    expect(sim.events.some((e) => e.t === 'graftBreak')).toBe(true);
    // Its blast never hurts the ship.
    run(sim, 5);
    expect(sim.rattles).toBe(0);
  });

  it('flying over the Husk without vacuuming re-attaches it at 25%', () => {
    const { sim, g } = broken();
    run(sim, 30);
    const h = sim.husks[0];
    sim.ship.x = h.x;
    sim.ship.y = h.y;
    sim.step(NO_INPUT);
    expect(sim.ship.grafts[2]).toBe(g);
    expect(g.dur).toBe(Math.round(g.max * 0.25));
    expect(sim.husks.length).toBe(0);
  });

  it('vacuuming the Husk converts it to Scrap, more for higher rarity', () => {
    const { sim } = broken();
    run(sim, 30);
    const h = sim.husks[0];
    sim.ship.x = h.x;
    sim.ship.y = h.y;
    sim.step({ ...NO_INPUT, vacuum: true });
    expect(sim.ship.grafts[2]).toBeNull();
    expect(sim.husks.length).toBe(0);
    expect(sim.scrap).toBe(16);
  });

  it('the Husk is gone after 8 seconds', () => {
    const { sim } = broken();
    sim.ship.x = 20;
    sim.ship.y = 460;
    run(sim, T.graft.huskFrames + 1);
    expect(sim.husks.length).toBe(0);
    expect(graftCount(sim)).toBe(0);
  });
});

describe('Mend allocation', () => {
  it('every 20 Scrap restores 12 durability to the lowest-percentage graft', () => {
    const sim = blankSim();
    const a = makeGraft('vulcan', STANDARD), b = makeGraft('magnet', STANDARD);
    attach(sim, 2, a);
    attach(sim, 3, b);
    a.dur = 50;
    b.dur = 30;
    addScrap(sim, 19);
    expect(b.dur).toBe(30);
    addScrap(sim, 1);
    expect(b.dur).toBe(42);
    expect(a.dur).toBe(50);
    addScrap(sim, 20);
    expect(b.dur).toBe(54); // still the worst by percentage
    addScrap(sim, 20);
    expect(a.dur).toBe(62); // now a (50%) is below b (54%)
  });

  it('Mend focus overrides the default until that graft is full', () => {
    const sim = blankSim();
    const a = makeGraft('vulcan', STANDARD), b = makeGraft('magnet', STANDARD);
    attach(sim, 2, a);
    attach(sim, 3, b);
    a.dur = 95;
    b.dur = 30;
    sim.step({ ...NO_INPUT, slot: 2 });
    expect(sim.ship.mendFocus).toBe(2);
    addScrap(sim, 20);
    expect(a.dur).toBe(100); // capped at max
    expect(mendTarget(sim)).toBe(3); // focus is full, falls back to the worst
    addScrap(sim, 20);
    expect(b.dur).toBe(42);
  });

  it('holds one charge when nothing needs mending', () => {
    const sim = blankSim();
    addScrap(sim, 55);
    expect(sim.mendBank).toBe(T.graft.mendScrap);
    const g = makeGraft('vulcan', STANDARD);
    attach(sim, 2, g);
    g.dur = 10;
    addScrap(sim, 1);
    expect(g.dur).toBe(22);
  });
});

describe('boss cache roll', () => {
  const boss = BOSSES[0];
  it('is three distinct grafts and the first kill always includes the signature Abomination', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const sim = new Sim(seed);
      const cache = rollCache(sim, boss, true);
      expect(cache.length).toBe(3);
      expect(new Set(cache.map((g) => g.def.id)).size).toBe(3);
      const sig = cache.filter((g) => g.def.signatureOf === boss.id);
      expect(sig.length).toBe(1);
      expect(sig[0].rarity).toBe(ABOMINATION);
      for (const g of cache) if (!g.def.signatureOf) expect([STANDARD, TUNED]).toContain(g.rarity);
    }
  });

  it('later kills only sometimes include the signature', () => {
    let withSig = 0;
    for (let seed = 1; seed <= 200; seed++) {
      if (rollCache(new Sim(seed), boss, false).some((g) => g.def.signatureOf)) withSig++;
    }
    expect(withSig).toBeGreaterThan(20);
    expect(withSig).toBeLessThan(90);
  });

  it('is weighted toward empty slot types', () => {
    // Fill everything except Aft: the only Aft graft (Plate Rack) should turn up far more often than chance.
    let plate = 0;
    const n = 300;
    for (let seed = 1; seed <= n; seed++) {
      const sim = new Sim(seed);
      ['scatter', 'vulcan', 'vulcan', 'mortar', 'magnet'].forEach((id, slot) => (sim.ship.grafts[slot] = makeGraft(id, STANDARD)));
      if (rollCache(sim, boss, false).some((g) => g.def.id === 'plate')) plate++;
    }
    // Unweighted, a given graft shows up in about half of three-of-six rolls.
    expect(plate / n).toBeGreaterThan(0.72);
  });

  it('is deterministic for a seed', () => {
    const ids = (seed: number) => rollCache(new Sim(seed), boss, true).map((g) => g.def.id + g.rarity);
    expect(ids(99)).toEqual(ids(99));
  });
});

describe('pickups and swapping', () => {
  it('a pickup goes straight into a free slot', () => {
    const sim = blankSim();
    sim.pickups.push({ x: sim.ship.x, y: sim.ship.y, graft: makeGraft('scatter', STANDARD), life: 500, group: 0, snooze: 0 });
    sim.step(NO_INPUT);
    expect(sim.ship.grafts[0]?.def.id).toBe('scatter');
    expect(sim.pickups.length).toBe(0);
  });

  it('a full slot slows time and asks; choosing ejects the old graft as a Husk', () => {
    const sim = blankSim();
    const old = makeGraft('scatter', JUNK);
    attach(sim, 0, old);
    sim.pickups.push({ x: sim.ship.x, y: sim.ship.y, graft: makeGraft('ram', TUNED), life: 500, group: 0, snooze: 0 });
    sim.step(NO_INPUT);
    expect(sim.swap).not.toBeNull();
    const f0 = sim.frame;
    run(sim, 50);
    expect(sim.frame - f0).toBe(50 / T.graft.slowMoDivisor); // 20% speed
    sim.step({ ...NO_INPUT, slot: 0 });
    expect(sim.swap).toBeNull();
    expect(sim.ship.grafts[0]?.def.id).toBe('ram');
    expect(sim.husks.map((h) => h.graft)).toContain(old);
  });

  it('declining keeps the old graft and leaves the pickup floating', () => {
    const sim = blankSim();
    const old = makeGraft('scatter', JUNK);
    attach(sim, 0, old);
    sim.pickups.push({ x: sim.ship.x, y: sim.ship.y, graft: makeGraft('ram', TUNED), life: 500, group: 0, snooze: 0 });
    sim.step(NO_INPUT);
    sim.step({ ...NO_INPUT, decline: true });
    expect(sim.swap).toBeNull();
    expect(sim.ship.grafts[0]).toBe(old);
    expect(sim.pickups.length).toBe(1);
    run(sim, 20);
    expect(sim.swap).toBeNull(); // does not immediately re-prompt
  });

  it('taking one boss cache item removes the others', () => {
    const sim = blankSim();
    for (const [k, id] of ['scatter', 'mortar', 'plate'].entries()) {
      sim.pickups.push({ x: sim.ship.x + k * 60, y: sim.ship.y, graft: makeGraft(id, STANDARD), life: 500, group: 7, snooze: 0 });
    }
    sim.step(NO_INPUT);
    expect(sim.ship.grafts[0]?.def.id).toBe('scatter');
    expect(sim.pickups.length).toBe(0);
  });
});

describe('Haulmother', () => {
  /** Drop the boss straight into the arena. */
  function arena(): Sim {
    const sim = blankSim();
    const def = BOSSES[0];
    const ch = genBoss(def);
    const top = TOP + 7;
    for (let r = 0; r < ch.h; r++) for (let c = 0; c < COLS; c++) if (ch.get(c, r)) sim.world.set(c, top + r, ch.get(c, r), ch.flags[r * COLS + c]);
    sim.boss = {
      def, bottomRow: top + ch.h - 1, h: ch.h, entered: true, locked: true,
      gens: 0, coreHp: 0, coreCells: 0, coreMax: 0, phase: 0, dying: 0, cacheGroup: 0, done: false, cx: 135, cy: 60,
    };
    sim.collapse.request();
    return sim;
  }
  const cellsOf = (sim: Sim, m: number) => Array.from(sim.world.mat.keys()).filter((i) => sim.world.mat[i] === m);

  it('holds together as built', () => {
    const sim = arena();
    sim.ship.x = 20;
    run(sim, 30);
    expect(sim.slabs.length).toBe(0);
    expect(sim.boss!.gens).toBe(2);
    expect(sim.boss!.coreCells).toBe(4);
    expect(sim.boss!.phase).toBe(0);
  });

  it('shields the core until both generators are down', () => {
    const sim = arena();
    sim.ship.x = 135;
    sim.ship.y = 300;
    run(sim, 400, { ...NO_INPUT, fire: true });
    expect(sim.boss!.coreHp).toBe(sim.boss!.coreMax);
    for (const i of cellsOf(sim, SHIELDGEN)) sim.world.remove(i);
    sim.collapse.request();
    sim.enemies = [];
    run(sim, 400, { ...NO_INPUT, fire: true });
    expect(sim.boss!.phase).toBeGreaterThanOrEqual(1);
    expect(sim.boss!.coreHp).toBeLessThan(sim.boss!.coreMax);
  });

  it('launches container bombs from its bays', () => {
    const sim = arena();
    sim.ship.x = 20;
    sim.ship.y = 460;
    let launched = 0;
    for (let k = 0; k < 600; k++) {
      sim.step(NO_INPUT);
      launched += sim.events.filter((e) => e.t === 'launch').length;
    }
    expect(launched).toBeGreaterThanOrEqual(4);
  });

  it('dies when the core goes: chain collapse, then a three-graft cache, then the next sector', () => {
    const sim = arena();
    sim.director.enabled = true;
    sim.director.legType = 'boss';
    sim.ship.x = 20;
    sim.ship.y = 460;
    run(sim, 5);
    for (const i of cellsOf(sim, BOSSCORE)) sim.world.remove(i);
    sim.collapse.request();
    run(sim, 3);
    expect(sim.boss!.dying).toBeGreaterThan(0);
    expect(sim.bossKills).toBe(1);
    run(sim, 130);
    expect(sim.pickups.length).toBe(3);
    expect(sim.pickups.some((p) => p.graft.def.signatureOf === 'haulmother')).toBe(true);
    // Most of the hull has come apart.
    expect(sim.world.solidCount).toBeLessThan(60);
    run(sim, T.graft.cacheFrames + 10);
    expect(sim.boss).toBeNull();
    expect(sim.sector).toBe(2);
    expect(sim.threat).toBe(1);
  });
});

describe('determinism', () => {
  const script = (f: number): Input => ({
    mx: Math.sin(f / 37),
    my: f < 200 ? -0.6 : Math.cos(f / 53),
    fire: f % 90 < 70,
    vacuum: f % 120 > 80,
    smash: f % 75 === 0,
    slot: f % 400 === 0 ? (f / 400) % 6 : -1,
    decline: f % 333 === 0,
  });
  const play = (seed: number) => {
    const sim = new Sim(seed);
    for (let f = 0; f < 6000; f++) sim.step(script(f));
    return { hash: sim.hash(), tonnage: sim.tonnage, altitude: sim.altitude };
  };
  it('same seed + same inputs = same run', () => {
    const a = play(1234);
    expect(play(1234)).toEqual(a);
    expect(a.tonnage).toBeGreaterThan(0);
  });
  it('different seeds diverge', () => {
    expect(play(1).hash).not.toBe(play(2).hash);
  });
});
