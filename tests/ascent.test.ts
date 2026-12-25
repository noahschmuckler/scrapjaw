import { describe, expect, it } from 'vitest';
import { Ascent, du, Mat, N, NO_INPUT, R } from '../src/ascent/sim';
import { TUNE as T } from '../src/ascent/tuning';
import { buy, offers, options, PREPS, settle } from '../src/ascent/yard';
import { Rng } from '../src/sim/rng';
import { fly, pilot } from '../scripts/ascent';

/** A round already under way, with an empty shaft unless told otherwise. */
const playing = (seed = 1, clear = true): Ascent => {
  const a = new Ascent(seed);
  while (a.phase !== 'play') a.step({ ...NO_INPUT, skip: true });
  if (clear) { a.mat.fill(0); a.islands = []; a.moths = []; }
  return a;
};
const run = (a: Ascent, n: number, input = {}) => { const seen: string[] = []; for (let k = 0; k < n; k++) { a.step({ ...NO_INPUT, ...input }); seen.push(...a.events.map((e) => e.t)); } return seen; };
const tapSmash = (a: Ascent) => { a.step({ ...NO_INPUT, smash: true }); a.step(NO_INPUT); };
const orbOn = (a: Ascent) => a.orbs.push({ u: a.ship.u, v: a.v, h: 1, du: 0, dv: a.climb, age: 9 });

describe('the shaft', () => {
  it('wraps: lane distance goes the short way round', () => {
    expect(du(1, N - 1)).toBe(2);
    expect(du(N - 1, 1)).toBe(-2);
    expect(R * Math.PI * 2).toBeCloseTo(N);
  });
  it('starts each round with a skippable climb away from the planet, then goes up only', () => {
    const a = new Ascent(3);
    run(a, 30); expect(a.phase).toBe('dock'); a.launch();
    expect(a.phase).toBe('intro');
    run(a, T.round.intro + 1);
    expect(a.phase).toBe('play');
    const v = a.base; run(a, 120); expect(a.base).toBeGreaterThan(v + 5);
  });
  it('is deterministic', () => {
    const [x, y] = [fly(11, 1), fly(11, 1)];
    expect(x.a.score).toBe(y.a.score);
    expect(x.frames).toBe(y.frames);
  });
});

describe('smash', () => {
  it('nothing hurts you while the shield is up, and something does when it is not', () => {
    const a = playing(); run(a, 90); tapSmash(a);
    expect(a.shielded).toBe(true);
    const worn = a.grafts[1]!.hp;
    for (let k = 0; a.ship.shield > 1 && k < 60; k++) { expect(a.hit()).toBe(false); a.step(NO_INPUT); }
    expect(a.grafts[1]!.hp).toBe(worn);
    run(a, 80); a.ship.iframes = 0;
    expect(a.shielded).toBe(false);
    orbOn(a); expect(run(a, 2)).toContain('hit');
  });
  it('eats shots, and they feed the Rampage meter', () => {
    const a = playing(); run(a, 90); tapSmash(a); const m = a.meter;
    for (let k = 0; k < 5; k++) orbOn(a);
    expect(run(a, 1).filter((t) => t === 'eat')).toHaveLength(5);
    expect(a.meter).toBe(m + 5 * T.meter.perOrb);
  });
  it('charging makes it longer and wider', () => {
    const a = playing(); run(a, 90); tapSmash(a); const quick = { d: a.ship.dashMax, r: a.ship.shieldR };
    run(a, 120); run(a, 70, { smash: true }); a.step(NO_INPUT);
    expect(a.ship.dashMax).toBeGreaterThan(quick.d); expect(a.ship.shieldR).toBeGreaterThan(quick.r);
  });
  /** A bulwark dead ahead with scaffold on it, and a ship about to hit it. */
  const facing = (w: number, graft = 0) => {
    const a = playing(); run(a, 60); const r = Math.floor(a.v) + 4; (a as unknown as { bulwark(c: number, w: number, r: number): unknown }).bulwark(-w / 2, w, r); a.grafts.fill(null); if (graft) a.grafts[0] = a.graft('ram', graft); a.ship.iframes = 0;
    return { a, r, plates: () => { let n = 0; for (let c = -w / 2; c < w / 2; c++) for (let y = 0; y < 3; y++) if (a.at(c, r + y) === Mat.Bulwark) n++; return n; } };
  };
  it('bores into a bulwark, and the shield outlasts the boring', () => {
    const { a, r, plates } = facing(8); tapSmash(a); const seen = run(a, 30); expect(seen).toContain('grind'); expect(plates()).toBeLessThan(24); expect(seen).not.toContain('hit'); expect(a.at(0, r)).toBe(0);
  });
  it('goes clean through one with a Ram, or in a Rampage', () => {
    for (const w of [4, 6, 8]) {
      const x = facing(w, 3); tapSmash(x.a); run(x.a, 30); expect(x.a.v, `ram, width ${w}`).toBeGreaterThan(x.r + 3);
      const y = facing(w); y.a.meter = T.meter.max; const seen = run(y.a, 1, { rampage: true }).concat(run(y.a, 90, { my: 1 })); expect(y.a.v, `rampage, width ${w}`).toBeGreaterThan(y.r + 3); expect(seen).not.toContain('hit');
    }
  });
});

describe('bulwarks', () => {
  const built = () => {
    const a = playing(); const r = 60, isle = (a as unknown as { bulwark(c: number, w: number, r: number): { engines: { hp: number; u: number }[] } }).bulwark(10, 4, r);
    for (let y = 0; y < 5; y++) for (let c = 10; c < 14; c++) a.set(c, r + 3 + y, Mat.Plate);
    return { a, r, isle };
  };
  it('are only tough: plate wears down under gunfire like everything else', () => {
    const { a, r } = built(); expect(a.hurtCell(11, r, T.bulwark.hp - 1)).toBe(false); expect(a.hurtCell(11, r, 1)).toBe(true); expect(a.at(11, r)).toBe(0);
    const b = playing(); (b as unknown as { bulwark(c: number, w: number, r: number): { engines: { hp: number }[] } }).bulwark(-3, 6, 46).engines[1].hp = 0;
    expect(run(b, 300, { fire: true })).toContain('break'); expect(b.at(0, 46) && b.at(-1, 46)).toBe(0);
  });
  it('lose the engine with the plate it hangs from, and a half with no engine left falls', () => {
    const { a, r, isle } = built(); a.hurtCell(10, r, 99); expect(isle.engines[0].hp).toBe(0); expect(a.islands[0].alive).toBe(true);
    for (let y = 0; y < 8; y++) a.hurtCell(12, r + y, 999), a.hurtCell(11, r + y, 999); // cut down the middle: the left half has lost its engine
    run(a, 5); expect(a.at(10, r + 2)).toBe(0);
  });
  it('hold what is built on them; cut off, it falls toward you', () => {
    const { a, r } = built(); a.collapse(); expect(a.slabs).toHaveLength(0);
    for (let c = 10; c < 14; c++) a.hurtCell(c, r + 3, 99);
    expect(run(a, 5)).toContain('slab'); const s = a.slabs.find((x) => !x.faller)!, v = s.v; run(a, 20); expect(s.v).toBeLessThan(v);
  });
  it('come down whole when the last hover engine dies', () => {
    const { a, isle } = built(); const kill = (u: number) => (a as unknown as { hurtEngines(u: number, v: number, r: number, d: number): boolean }).hurtEngines(u, 59.6, 0, 999);
    kill(isle.engines[0].u); expect(a.islands[0].alive).toBe(true);
    kill(isle.engines[1].u); expect(a.best.drops).toBe(1); expect(run(a, 4)).toContain('slab');
    expect(a.slabs.some((s) => s.cells.some((c) => c.mat === Mat.Bulwark) && s.cells.some((c) => c.mat === Mat.Plate))).toBe(true);
  });
});

describe('moths', () => {
  const sleeper = (ahead: number, off = 12) => { const a = playing(); a.lamps.forEach((l) => { l.dwell = 9999; l.tv = l.v = a.v + 50; }); (a as unknown as { perch(u: number, v: number, h: number, p: number, c: number): void }).perch(a.ship.u + off, a.v + ahead, 0.5, -1, -1); return { a, m: a.moths[0] }; };
  it('sleep until something wakes them', () => { const { a, m } = sleeper(70); run(a, 60); expect(m.state).toBe('sleep'); expect(a.orbs).toHaveLength(0); });
  it('stir when a searchlight rests on them, then hunt and shoot', () => {
    const { a, m } = sleeper(26); a.lamps[0].u = a.lamps[0].tu = m.u; a.lamps[0].v = a.lamps[0].tv = m.v; const seen = run(a, T.moth.litFrames + T.moth.wakeFrames + 4);
    expect(seen).toContain('wake'); expect(m.state).toBe('hunt'); expect(run(a, 260)).toContain('mothShot');
  });
  it('wake when their perch is shot away', () => { const { a, m } = sleeper(40); a.set(5, 40, Mat.Girder); m.perch = 40; m.perchC = 5; run(a, 2); expect(m.state).toBe('sleep'); a.hurtCell(5, 40, 99); run(a, 1); expect(m.state).toBe('wake'); });
});

describe('bulwarks overhead', () => {
  it('never pin the ship: it slides off the nearer edge, unhurt', () => {
    for (const w of [4, 6, 8]) for (const off of [-w / 2, -w / 2 + 1, -1]) {
      const a = playing(); (a as unknown as { bulwark(c: number, w: number, r: number): void }).bulwark(off, w, 20); a.ship.iframes = 0; let under = 0; const seen: string[] = [];
      for (let k = 0; k < 420; k++) { a.step(NO_INPUT); seen.push(...a.events.map((e) => e.t)); if (a.solid(a.ship.u, a.v + 1.1) === Mat.Bulwark) under++; }
      expect(under, `width ${w}, offset ${off}`).toBeLessThan(20); expect(seen).not.toContain('hit');
    }
  });
});

describe('enemy shots', () => {
  it('are aimed once and never turn', () => {
    const a = playing(2, false), way = new Map<object, string>(); let n = 0;
    for (let k = 0; k < 3600 && a.phase === 'play'; k++) { a.step(NO_INPUT); a.ship.iframes = 9; for (const o of a.orbs) { const d = `${o.du},${o.dv}`; if (!way.has(o)) { way.set(o, d); n++; } expect(way.get(o)).toBe(d); } }
    expect(n).toBeGreaterThan(5);
  });
});

describe('the yard', () => {
  it('waits for you, and offers three different hulks', () => {
    const a = new Ascent(5); run(a, 600); expect(a.phase).toBe('dock'); expect(new Set(a.jobs.map((j) => j.hulk)).size).toBe(3); expect(a.jobs[0].prep).toBe('clean');
    for (const j of offers(new Rng(9), 8)) { expect(PREPS[j.prep]).toBeTruthy(); expect(j.quota).toBeGreaterThan(0); expect(j.pay).toBeGreaterThan(0); }
  });
  it('fits, welds, swaps and mends grafts for scrap, and refuses what you cannot pay for', () => {
    const a = new Ascent(1), find = (slot: number, kind: string, id?: string) => options(a, slot).find((o) => o.kind === kind && (!id || o.id === id))!;
    a.scrap = 0; expect(buy(a, 0, find(0, 'fit', 'ram'))).toBe(false); expect(a.grafts[0]).toBeNull();
    a.scrap = 5000; const ram = find(0, 'fit', 'ram'); expect(buy(a, 0, ram)).toBe(true); expect(a.grafts[0]!.id).toBe('ram'); expect(a.scrap).toBe(5000 - ram.cost);
    expect(buy(a, 0, find(0, 'weld'))).toBe(true); expect(buy(a, 0, find(0, 'weld'))).toBe(true); expect(a.grafts[0]!.level).toBe(3); expect(buy(a, 0, find(0, 'weld'))).toBe(false);
    a.grafts[0]!.hp = 1; expect(buy(a, 0, find(0, 'mend'))).toBe(true); expect(a.grafts[0]!.hp).toBe(a.grafts[0]!.max);
    const cd = a.cooldown; expect(buy(a, 6, find(6, 'core', 'drive'))).toBe(true); expect(a.cooldown).toBeLessThan(cd); expect(buy(a, 6, find(6, 'core', 'armour'))).toBe(true); expect(a.hullMax).toBe(T.ship.hull + 1);
    a.launch(); const had = a.scrap; expect(buy(a, 1, options(a, 1)[0])).toBe(false); expect(a.scrap).toBe(had);
  });
  it('pays in full with a bonus over quota, and by the ton under it', () => {
    const j = { hulk: 'X', crew: 'Y', prep: 'clean', quota: 100, pay: 200 };
    expect(settle(j, 100, 0)).toMatchObject({ pay: 200, bonus: 40 }); expect(settle(j, 50, 0)).toMatchObject({ pay: 60, bonus: 0 }); expect(settle(j, 9999, 0).bonus).toBe(100);
  });
  it('makes the crew report matter: a drained bulwark has half its engines, a nest more moths', () => {
    const make = (prep: string) => { const a = new Ascent(4, 3); a.jobs[0].prep = prep; a.launch(); return a; };
    expect(make('drained').islands[0].engines[0].max).toBe(T.bulwark.engineHp / 2); expect(make('nest').moths.length).toBeGreaterThan(make('clean').moths.length);
  });
});

describe('the build', () => {
  it('leaves the yard and comes home the same, whatever was flown through', () => {
    for (const seed of [1, 2, 3]) {
      const a = new Ascent(seed); a.scrap = 9999;
      for (const [slot, id] of [[0, 'ram'], [2, 'saw'], [5, 'plate']] as const) buy(a, slot, options(a, slot).find((o) => o.id === id)!);
      const sig = () => a.grafts.map((g) => g && g.id + g.level).join(), left = sig();
      for (let k = 0; k < 60 * 200 && a.round === 1 && a.phase !== 'dead'; k++) { a.step(pilot(a)); expect(sig()).toBe(left); }
      expect(a.round).toBe(2); expect(a.haul + a.scrap).toBeGreaterThan(0);
    }
  });
  it('worn-out grafts stay on and keep firing, and then the hull takes the hits', () => {
    const a = playing(); const pod = a.grafts[1]!, seen: string[] = [];
    for (let k = 0; k < pod.max; k++) { a.ship.iframes = 0; expect(a.hit()).toBe(true); seen.push(...a.events.map((e) => e.t)); }
    expect(seen).toContain('graftSpent'); expect(a.grafts[1]).toBe(pod); expect(pod.hp).toBe(0); expect(a.ship.hull).toBe(T.ship.hull);
    a.step({ ...NO_INPUT, fire: true }); for (let k = 0; k < 12; k++) a.step({ ...NO_INPUT, fire: true }); expect(a.bolts.some((b) => b.kind === 'vulcan')).toBe(true);
    a.ship.iframes = 0; a.hit(); expect(a.ship.hull).toBe(T.ship.hull - 1);
  });
});

describe('the climb as a whole', () => {
  it('a simple pilot clears three rounds, boss included, on several seeds', () => {
    for (const seed of [1, 2, 3]) { const { a, n } = fly(seed, 3); expect(a.round, `seed ${seed}`).toBe(4); expect(n.gate).toBe(3); expect(n.queenDie).toBe(1); expect(n.bulwark).toBeGreaterThan(0); }
  });
  it('a ship nobody flies is lost', () => {
    const a = playing(4, false); for (let k = 0; k < 60 * 240 && a.phase !== 'dead'; k++) a.step(NO_INPUT);
    expect(a.phase).toBe('dead');
  });
});
