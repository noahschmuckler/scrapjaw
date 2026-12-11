import { describe, expect, it } from 'vitest';
import { Collapse } from '../src/sim/collapse';
import { BIOMES, BOSSES, buildTower, Chunk, genBoss, genFlow, genSite, genWreck } from '../src/sim/gen';
import {
  ABOMINATION, addScrap, AFFIXES, attach, dropPickup, GRAFT_DEFS, graftCount, hazardHit, JUNK, makeGraft, mendTarget, PROTOTYPE, RARITIES,
  rollCache, rollGraft, shipMods, SLOTS, STANDARD, stress, TUNED, useRelic, wear,
} from '../src/sim/grafts';
import { ARMOR, BOSSCORE, CACHE, FUEL, GIRDER, GLASS, GRAB, HULLBLOCK, ICE, PLATING, SHIELDGEN, TURRET, VENT } from '../src/sim/materials';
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
    const stands = (ch: Chunk, label: string) => {
      const w = new World();
      for (let r = ch.minRow; r < ch.h; r++) {
        for (let c = 0; c < COLS; c++) if (ch.get(c, r)) w.set(c, r - ch.minRow + 8, ch.get(c, r), ch.flags[r * COLS + c]);
      }
      const c = new Collapse();
      c.request();
      expect(finish(c, w), label).toEqual([]);
    };
    for (const biome of BIOMES) {
      for (let seed = 1; seed <= 40; seed++) {
        stands(genFlow(new Rng(seed), biome, { cache: seed % 3 === 0, threat: seed % 4, easy: false }), `${biome.id} flow ${seed}`);
      }
      for (let seed = 1; seed <= 8; seed++) {
        stands(genSite(new Rng(seed), biome, seed % 3), `${biome.id} site ${seed}`);
        stands(genWreck(new Rng(seed), biome), `${biome.id} wreck ${seed}`);
      }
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
      for (const g of cache) if (!g.def.signatureOf) expect([STANDARD, TUNED, PROTOTYPE]).toContain(g.rarity);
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
    // Fill everything except Aft: Aft grafts should turn up far more often than chance (about 0.71 unweighted).
    let plate = 0;
    const n = 300;
    for (let seed = 1; seed <= n; seed++) {
      const sim = new Sim(seed);
      ['scatter', 'vulcan', 'vulcan', 'mortar', 'magnet'].forEach((id, slot) => (sim.ship.grafts[slot] = makeGraft(id, STANDARD)));
      if (rollCache(sim, boss, false).some((g) => g.def.slot === 'aft')) plate++;
    }
    expect(plate / n).toBeGreaterThan(0.86);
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

/** Drop a boss straight into the arena. */
function arena(which = 0): Sim {
    const sim = blankSim();
    const def = BOSSES[which];
    const ch = genBoss(def);
    const top = TOP + 7;
    for (let r = 0; r < ch.h; r++) for (let c = 0; c < COLS; c++) if (ch.get(c, r)) sim.world.set(c, top + r, ch.get(c, r), ch.flags[r * COLS + c]);
    sim.boss = {
      def, bottomRow: top + ch.h - 1, h: ch.h, entered: true, locked: true,
      gens: 0, coreHp: 0, coreCells: 0, coreMax: 0, phase: 0, dying: 0, cacheGroup: 0,
      firstKill: false, rerolled: false, waveT: 0, waveGap: 135, done: false, cx: 135, cy: 60,
    };
    sim.collapse.request();
    return sim;
}
const cellsOf = (sim: Sim, m: number) => Array.from(sim.world.mat.keys()).filter((i) => sim.world.mat[i] === m);

describe('Haulmother', () => {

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
    sim.director.leg = sim.director.sequence.length - 1;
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
    expect(sim.biome).toBe(1);
  });
});

describe('the other bosses', () => {
  it('prefabs are rectangular and hold together', () => {
    BOSSES.forEach((def, k) => {
      for (const row of def.rows) expect(row.length, def.id).toBe(def.rows[0].length);
      const sim = arena(k);
      sim.ship.x = 8;
      sim.ship.y = 470;
      run(sim, 30);
      expect(sim.slabs.length, def.id).toBe(0);
      expect(sim.boss!.gens, def.id).toBe(2);
      expect(sim.boss!.coreCells, def.id).toBe(4);
      expect(GRAFT_DEFS.some((g) => g.signatureOf === def.id), def.id).toBe(true);
    });
  });

  it('Smelter-Eye pours slag waves with a safe gap, and dead vents stop pouring', () => {
    const sim = arena(1);
    sim.ship.x = 8;
    sim.ship.y = 470;
    sim.world.mat.forEach((m, i) => m === TURRET && sim.world.remove(i));
    let seen = false;
    for (let k = 0; k < 700 && !seen; k++) {
      sim.step(NO_INPUT);
      seen = sim.events.some((e) => e.t === 'wave');
    }
    expect(seen).toBe(true);
    run(sim, 57);
    const full = sim.enemyBulletCount;
    expect(full).toBeGreaterThan(8);
    for (let i = 0; i < sim.enemyBulletCount; i++) expect(Math.abs(sim.ebx[i] - sim.boss!.waveGap)).toBeGreaterThan(24);
    // Smash out the vents on one side: that side stays dry.
    for (const i of cellsOf(sim, VENT)) if (i % COLS < COLS / 2) sim.world.remove(i);
    sim.enemyBulletCount = 0;
    let left = 0;
    for (let k = 0; k < 400; k++) {
      sim.step(NO_INPUT);
      for (let i = 0; i < sim.enemyBulletCount; i++) if (sim.ebx[i] < 100 && sim.evx[i] === 0) left++;
    }
    expect(left).toBe(0);
  });

  it('Gantry claws tear a graft off whole; it can be bolted back on with its durability', () => {
    const sim = arena(2);
    attach(sim, 2, makeGraft('vulcan', STANDARD));
    sim.ship.grafts[2]!.dur = 80;
    sim.ship.x = 135;
    sim.ship.y = 400;
    let yanked = false;
    for (let k = 0; k < 1500 && !yanked; k++) {
      sim.step(NO_INPUT);
      yanked = sim.events.some((e) => e.t === 'yank');
    }
    expect(yanked).toBe(true);
    expect(graftCount(sim)).toBe(0);
    expect(sim.husks.length).toBe(1);
    expect(sim.husks[0].graft.dur).toBe(80);
    // Cutting the arms off stops the claws.
    for (const i of cellsOf(sim, GRAB)) sim.world.remove(i);
    sim.enemies = [];
    run(sim, 600);
    expect(sim.enemies.filter((e) => e.def.id === 'claw').length).toBe(0);
  });
});

describe('Rampage', () => {
  it('only triggers on a full meter, lasts its time, and ends in a shockwave', () => {
    const sim = blankSim();
    sim.meter = 50;
    sim.step({ ...NO_INPUT, rampage: true });
    expect(sim.rampage).toBe(0);
    sim.meter = T.cargo.meterMax;
    for (let c = 2; c < 8; c++) (sim.world.set(c, R(10), GLASS, FLAG_ANCHOR), sim.world.set(c, R(12), HULLBLOCK, FLAG_ANCHOR));
    sim.step({ ...NO_INPUT, rampage: true });
    expect(sim.rampage).toBeGreaterThan(0);
    expect(sim.meter).toBe(0);
    run(sim, T.rampage.frames);
    expect(sim.rampage).toBe(0);
    // Every cell on screen cracked by 1: glass is gone, hullblock is down one.
    expect(sim.world.mat[R(10) * COLS + 3]).toBe(0);
    expect(sim.world.hp[R(12) * COLS + 3]).toBe(4);
  });

  it('means no wear, no Stress, and plowing through weak cells', () => {
    const sim = blankSim();
    attach(sim, 2, makeGraft('vulcan', STANDARD));
    sim.meter = T.cargo.meterMax;
    sim.step({ ...NO_INPUT, rampage: true });
    for (let c = 14; c < 20; c++) sim.world.set(c, R(40), PLATING, FLAG_ANCHOR);
    sim.ship.x = 135;
    sim.ship.y = 360;
    for (let k = 0; k < 200; k++) {
      sim.addEnemyBullet(sim.ship.x, sim.ship.y - 20, 0, 2);
      sim.step({ ...NO_INPUT, fire: true, my: -1 });
    }
    expect(sim.ship.grafts[2]!.dur).toBe(100);
    expect(sim.rattles).toBe(0);
    // It flew straight up through the plating.
    expect(sim.ship.y).toBeLessThan(R(40) * 8 - TOP * 8 - 20);
  });

  it('doubles vacuum range', () => {
    const sim = blankSim();
    const base = shipMods(sim).vacRange;
    sim.rampage = 10;
    expect(shipMods(sim).vacRange).toBe(base * T.rampage.vacuumMul);
  });
});

describe('Relics', () => {
  it('three Relics fully restore the Mend-focus graft', () => {
    const sim = blankSim();
    attach(sim, 0, makeGraft('scatter', STANDARD));
    attach(sim, 2, makeGraft('vulcan', STANDARD));
    sim.ship.grafts[0]!.dur = 50;
    sim.ship.grafts[2]!.dur = 10;
    sim.relics = 2;
    sim.step({ ...NO_INPUT, relic: true });
    expect(sim.ship.grafts[2]!.dur).toBe(10);
    sim.relics = 4;
    sim.ship.mendFocus = 0;
    sim.step({ ...NO_INPUT, relic: true });
    expect(sim.ship.grafts[0]!.dur).toBe(100);
    expect(sim.relics).toBe(1);
  });

  it('one Relic rerolls a boss cache, once', () => {
    const sim = arena(0);
    sim.ship.x = 20;
    sim.ship.y = 460;
    run(sim, 5);
    for (const i of cellsOf(sim, BOSSCORE)) sim.world.remove(i);
    run(sim, 135);
    expect(sim.pickups.length).toBe(3);
    const before = sim.pickups.map((p) => p.graft);
    sim.relics = 2;
    expect(useRelic(sim)).toBe(true);
    expect(sim.pickups.length).toBe(3);
    expect(sim.pickups.every((p) => !before.includes(p.graft))).toBe(true);
    expect(sim.pickups.some((p) => p.graft.def.signatureOf === 'haulmother')).toBe(true);
    expect(sim.relics).toBe(1);
    // A second press with nothing to restore does nothing.
    expect(useRelic(sim)).toBe(false);
    expect(sim.relics).toBe(1);
  });

  it('are vacuumed like any debris', () => {
    const sim = blankSim();
    sim.scatter(Debris.Relic, sim.ship.x, sim.ship.y - 30, 0, 0, 1);
    run(sim, 120, { ...NO_INPUT, vacuum: true });
    expect(sim.relics).toBe(1);
  });
});

describe('affixes and rarity', () => {
  it('change durability, damage, fire rate and wear as written', () => {
    const base = makeGraft('vulcan', STANDARD);
    const over = makeGraft('vulcan', STANDARD, ['overtuned']);
    expect(over.max).toBe(70);
    expect(over.dmgMul).toBeCloseTo(1.25);
    const rein = makeGraft('vulcan', STANDARD, ['reinforced']);
    expect(rein.max).toBe(150);
    const hot = makeGraft('vulcan', STANDARD, ['hotwired']);
    expect(hot.intervalMul).toBeLessThan(base.intervalMul);
    expect(hot.wearMul).toBeCloseTo(1.3);
    expect(makeGraft('vulcan', STANDARD, ['greasy']).wearMul).toBeCloseTo(0.75);
    // Item level scales damage with Threat.
    expect(makeGraft('vulcan', STANDARD, [], '', 2).dmgMul).toBeCloseTo(T.graft.levelDamage ** 2);
  });

  it('wear multipliers apply to real wear', () => {
    const sim = blankSim();
    attach(sim, 2, makeGraft('vulcan', STANDARD, ['greasy']));
    wear(sim, 2, 10);
    expect(sim.ship.grafts[2]!.dur).toBeCloseTo(92.5);
  });

  it('rolls the right number of affixes per rarity, and Prototypes get a quirk', () => {
    const sim = new Sim(5);
    for (let k = 0; k < 200; k++) {
      const rarity = k % RARITIES.length;
      const g = rollGraft(sim, GRAFT_DEFS[k % GRAFT_DEFS.length], rarity);
      expect(g.affixes.length).toBeLessThanOrEqual(RARITIES[rarity].affixes[1]);
      if (rarity === JUNK) expect(g.affixes.length).toBe(0);
      expect(g.quirk !== '').toBe(rarity === PROTOTYPE);
      expect(new Set(g.affixes).size).toBe(g.affixes.length);
    }
    expect(AFFIXES.length).toBe(8);
  });

  it('Volatile breaks with a much bigger blast; Heavy slows the ship and hits harder', () => {
    const sim = blankSim();
    for (let c = 10; c < 24; c++) sim.world.set(c, R(47), PLATING, FLAG_ANCHOR);
    sim.ship.x = 135;
    sim.ship.y = 410;
    attach(sim, 0, makeGraft('scatter', STANDARD, ['volatile']));
    wear(sim, 0, 999);
    run(sim, 3);
    let gone = 0;
    for (let c = 10; c < 24; c++) if (!sim.world.mat[R(47) * COLS + c]) gone++;
    expect(gone).toBeGreaterThan(6);
    attach(sim, 0, makeGraft('ram', STANDARD, ['heavy']));
    const m = shipMods(sim);
    expect(m.speed).toBeLessThan(1);
    expect(m.ramPower).toBe(15);
  });

  it('Phoenix survives its first break only', () => {
    const sim = blankSim();
    attach(sim, 2, makeGraft('vulcan', PROTOTYPE, [], 'phoenix'));
    wear(sim, 2, 999);
    expect(sim.ship.grafts[2]).not.toBeNull();
    wear(sim, 2, 999);
    expect(sim.ship.grafts[2]).toBeNull();
  });
});

describe('catalog grafts', () => {
  it('every graft has a slot, a wear model and can be bolted on and stepped', () => {
    expect(GRAFT_DEFS.length).toBe(16);
    for (const def of GRAFT_DEFS) {
      const sim = blankSim();
      const slot = SLOTS.findIndex((s) => s.kind === def.slot);
      attach(sim, slot, makeGraft(def.id, STANDARD));
      sim.scrap = 50;
      sim.spawn('drone', 135, 300);
      run(sim, 400, { ...NO_INPUT, fire: true, mx: 0.5 });
      expect(Number.isFinite(sim.ship.grafts[slot]?.dur ?? 0), def.id).toBe(true);
    }
  });

  it('constant-use lifetimes land in the 3-5 minute window (passives 8-10)', () => {
    // Frames of non-stop use per point of durability, from the data.
    for (const def of GRAFT_DEFS) {
      const w = def.wear;
      let frames = 0;
      if (w.model === 'fire') frames = def.weapon!.interval * w.per!;
      else if (w.model === 'pulse' && def.weapon) frames = def.weapon.interval / w.amount!;
      else if (w.model === 'burn' && !def.passive?.saw) frames = w.per!;
      else if (w.model === 'tick') frames = w.per!;
      if (!frames) continue;
      const minutes = (frames * 100) / 3600;
      if (w.model === 'tick') expect(minutes, def.id).toBeGreaterThanOrEqual(8);
      else (expect(minutes, def.id).toBeGreaterThanOrEqual(3), expect(minutes, def.id).toBeLessThanOrEqual(5));
    }
  });

  it('Rail Lance cuts a whole column, armor included', () => {
    const sim = blankSim();
    for (let r = 10; r < 30; r += 4) sim.world.set(17, R(r), PLATING, FLAG_ANCHOR);
    sim.world.set(17, R(32), ARMOR, FLAG_ANCHOR);
    sim.ship.x = 17 * 8 + 3;
    sim.ship.y = 400;
    attach(sim, 0, makeGraft('rail', STANDARD));
    run(sim, 30, { ...NO_INPUT, fire: true });
    for (let r = 10; r < 30; r += 4) expect(sim.world.mat[R(r) * COLS + 17]).toBe(0);
    expect(sim.world.hp[R(32) * COLS + 17]).toBe(6);
  });

  it('Saw Wings bat bullets aside without Stress, and shred cells they touch', () => {
    const sim = blankSim();
    attach(sim, 1, makeGraft('saw', STANDARD));
    sim.ship.iframes = 0;
    expect(hazardHit(sim, sim.ship.x + SLOTS[1].ox, sim.ship.y + SLOTS[1].oy, 1.5, 1, true)).toBe(true);
    expect(sim.ship.iframes).toBe(0);
    expect(sim.ship.grafts[1]!.dur).toBe(98);
    sim.world.set(Math.floor((sim.ship.x + SLOTS[1].ox - 5) / 8), sim.world.rowOf(sim.ship.y + SLOTS[1].oy), PLATING, FLAG_ANCHOR);
    run(sim, 40);
    expect(sim.world.solidCount).toBe(0);
  });

  it('Ion Shroud eats one hit, then has to recharge', () => {
    const sim = blankSim();
    attach(sim, 5, makeGraft('shroud', STANDARD));
    attach(sim, 2, makeGraft('vulcan', STANDARD));
    expect(hazardHit(sim, sim.ship.x + SLOTS[2].ox, sim.ship.y + SLOTS[2].oy, 2)).toBe(true);
    expect(sim.ship.grafts[2]!.dur).toBe(100);
    expect(sim.ship.grafts[5]!.dur).toBe(93);
    sim.ship.iframes = 0;
    hazardHit(sim, sim.ship.x + SLOTS[2].ox, sim.ship.y + SLOTS[2].oy, 2);
    expect(sim.ship.grafts[2]!.dur).toBe(90);
    sim.ship.iframes = 0;
    run(sim, 400);
    sim.ship.iframes = 0;
    hazardHit(sim, sim.ship.x + SLOTS[2].ox, sim.ship.y + SLOTS[2].oy, 2);
    expect(sim.ship.grafts[2]!.dur).toBe(90);
  });

  it('Maw Spitter spends carried Scrap and falls silent without it', () => {
    const sim = blankSim();
    attach(sim, 3, makeGraft('spitter', STANDARD));
    sim.scrap = 5;
    run(sim, 200, { ...NO_INPUT, fire: true });
    expect(sim.scrap).toBe(1);
    expect(sim.ship.grafts[3]!.uses).toBe(2);
  });

  it('Chain Arc jumps between enemies and into fuel', () => {
    const sim = blankSim();
    attach(sim, 2, makeGraft('arc', STANDARD));
    sim.spawn('rammer', sim.ship.x + 10, sim.ship.y - 60).state = 1;
    sim.spawn('rammer', sim.ship.x + 40, sim.ship.y - 80).state = 1;
    sim.world.set(22, sim.world.rowOf(sim.ship.y - 110), FUEL, FLAG_ANCHOR);
    let pts = 0;
    for (let k = 0; k < 20 && !pts; k++) {
      sim.step({ ...NO_INPUT, fire: true });
      for (const e of sim.events) if (e.t === 'arc') pts = e.pts.length / 2;
    }
    expect(pts).toBe(4);
  });

  it('Slag Cannon leaves burning ground that keeps eating cells', () => {
    const sim = blankSim();
    for (let c = 12; c < 22; c++) for (let r = 34; r < 38; r++) sim.world.set(c, R(r), HULLBLOCK, FLAG_ANCHOR);
    attach(sim, 0, makeGraft('slagcannon', ABOMINATION));
    sim.ship.y = 420;
    run(sim, 12, { ...NO_INPUT, fire: true });
    let burns = 0;
    for (let k = 0; k < 300; k++) {
      sim.step(NO_INPUT);
      burns += sim.events.filter((e) => e.t === 'burn').length;
    }
    expect(burns).toBe(8);
    expect(sim.world.solidCount).toBeLessThan(36);
  });

  it('Afterburner speeds the ship up', () => {
    const sim = blankSim();
    attach(sim, 5, makeGraft('afterburner', STANDARD));
    expect(shipMods(sim).speed).toBeCloseTo(1.3);
    run(sim, 300, { ...NO_INPUT, mx: 1 });
    expect(sim.ship.grafts[5]!.dur).toBe(98);
  });
});

describe('biomes', () => {
  it('ice is brittle: shattering one cell cracks its neighbours, and sheets go in a ripple', () => {
    const sim = blankSim();
    for (let c = 10; c < 20; c++) sim.world.set(c, R(20), ICE, FLAG_ANCHOR);
    sim.addBlast(10 * 8 + 3, R(20) * 8 - TOP * 8 + 4, 0, 5, 1, true);
    run(sim, 6);
    expect(sim.world.hp[R(20) * COLS + 11]).toBe(1);
    expect(sim.world.hp[R(20) * COLS + 12]).toBe(2);
    // Pre-cracked ice goes all at once.
    for (let c = 11; c < 20; c++) sim.world.hp[R(20) * COLS + c] = 1;
    sim.addBlast(11 * 8 + 3, R(20) * 8 - TOP * 8 + 4, 0, 5, 1, true);
    run(sim, 60);
    expect(sim.world.solidCount).toBe(0);
  });

  it('each biome has its own materials', () => {
    const count = (id: number, biome: number) => {
      let n = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const ch = genFlow(new Rng(seed), BIOMES[biome], { cache: false, threat: 0, easy: false });
        for (const m of ch.mat) if (m === id) n++;
      }
      return n;
    };
    expect(count(ICE, 2)).toBeGreaterThan(500);
    expect(count(ICE, 0)).toBe(0);
    expect(count(VENT, 1)).toBeGreaterThan(10);
    expect(count(GLASS, 0)).toBeGreaterThan(300);
  });

  it('a Wreck holds salvage crates', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const ch = genWreck(new Rng(seed), BIOMES[seed % 3]);
      expect(Array.from(ch.mat).filter((m) => m === CACHE).length).toBe(3);
    }
  });
});

describe('Demolition Site', () => {
  /** A sector that is nothing but a Site, with the tower already in view. */
  function site(): Sim {
    const sim = new Sim(3);
    sim.ship.grafts.fill(null);
    sim.director.sequence = ['site', 'flow'];
    sim.director.leg = -1;
    (sim.director as unknown as { nextLeg(s: Sim): void }).nextLeg(sim);
    sim.ship.x = 8;
    sim.ship.y = 470;
    for (let k = 0; k < 4000 && !sim.site?.locked; k++) sim.step(NO_INPUT);
    sim.enemies = [];
    return sim;
  }

  it('locks the camera on the structure and counts it', () => {
    const sim = site();
    expect(sim.site!.locked).toBe(true);
    expect(sim.site!.initial).toBeGreaterThan(250);
    expect(sim.site!.turrets0).toBeGreaterThanOrEqual(3);
    const alt = sim.altitude;
    run(sim, 60);
    expect(sim.altitude).toBe(alt);
  });

  it('is won by wrecking it under the integrity goal: Relic plus a Standard/Tuned graft', () => {
    const sim = site();
    const w = sim.world;
    for (let i = 0; i < (sim.site!.bottomRow + 1) * COLS; i++) if (w.mat[i] && w.mat[i] !== ARMOR) w.remove(i);
    sim.collapse.request();
    run(sim, 30);
    expect(sim.sitesWon).toBe(1);
    expect(sim.pickups.length).toBe(1);
    expect([STANDARD, TUNED]).toContain(sim.pickups[0].graft.rarity);
    expect(sim.site).toBeNull();
    expect(sim.director.legType).toBe('flow');
    sim.ship.x = 135;
    sim.ship.y = 215;
    run(sim, 200, { ...NO_INPUT, vacuum: true });
    expect(sim.relics).toBe(1);
  });

  it('is also won by destroying every occupant', () => {
    const sim = site();
    for (const i of cellsOf(sim, TURRET)) sim.world.remove(i);
    run(sim, 10);
    expect(sim.sitesWon).toBe(1);
  });

  it('is lost when time runs out: no reward, the run moves on', () => {
    const sim = site();
    sim.director.enabled = true;
    sim.site!.timer = 5;
    run(sim, 10);
    expect(sim.sitesWon).toBe(0);
    expect(sim.pickups.length).toBe(0);
    expect(sim.site).toBeNull();
  });
});

describe('sector sequence', () => {
  it('runs Flow, Flow, Site, Flow, Wreck, Flow, Site, Boss', () => {
    expect(T.run.sequence).toEqual(['flow', 'flow', 'site', 'flow', 'wreck', 'flow', 'site', 'boss']);
  });
  it('a stripped ship can find grafts without a boss', () => {
    // Crates in Flow structures, three in every Wreck, one from every Site.
    const sim = blankSim();
    dropPickup(sim, sim.ship.x, sim.ship.y, makeGraft('vulcan', JUNK), 100);
    run(sim, 30);
    expect(graftCount(sim)).toBe(1);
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
    rampage: f % 500 === 0,
    relic: f % 700 === 0,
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
