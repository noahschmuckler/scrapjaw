import { describe, expect, it } from 'vitest';
import { fly, housekeeping } from '../scripts/campaign';
import { bot } from '../scripts/headless';
import * as C from '../src/game/campaign';
import { makeGraft } from '../src/sim/grafts';
import { spawnBounty } from '../src/sim/enemies';
import { NO_INPUT, Sim, T } from '../src/sim/sim';

const item = (id: string, rarity = 1, level = 0): C.Item => ({ id, rarity, level, affixes: [], quirk: '' });

describe('campaign hold and workshop', () => {
  it('starts with a junk ram on the nose and nothing else', () => {
    const s = C.newSave();
    expect(s.inv).toEqual([item('ram', 0)]);
    expect(s.equip).toEqual([0, -1, -1, -1, -1, -1]);
    const sim = C.launch(C.MISSIONS[0], s, 1, 'maw');
    expect(sim.ship.grafts.map((g) => g?.def.id ?? '')).toEqual(['ram', '', '', '', '', '']);
  });

  it('fits grafts to hardpoints of their own kind', () => {
    const s = C.newSave();
    s.inv.push(item('vulcan'), item('vulcan'), item('vulcan'));
    C.equip(s, 1);
    C.equip(s, 2);
    expect(s.equip.slice(1, 3)).toEqual([1, 2]);
    C.equip(s, 3); // both wings full: takes the first
    expect(s.equip.slice(1, 3)).toEqual([3, 2]);
    C.unequip(s, 2);
    expect(s.equip[2]).toBe(-1);
  });

  it('fuses two of the same graft into the next quality, for scrap', () => {
    const s = C.newSave();
    s.inv.push(item('vulcan', 1, 2), item('mortar'), item('vulcan', 1, 5));
    C.equip(s, 3);
    expect(C.canFuse(s, 1)).toBe(false); // no scrap
    s.scrap = 500;
    const cost = C.fuseCost(s.inv[1]).scrap;
    const k = C.fuse(s, 1);
    expect(s.inv[k]).toMatchObject({ id: 'vulcan', rarity: 2, level: 5 });
    expect(s.inv.length).toBe(3);
    expect(s.scrap).toBe(500 - cost);
    // The fitted partner's hardpoint now holds the fused graft; the ram is still on the nose.
    expect(s.inv[s.equip[1]]).toBe(s.inv[k]);
    expect(s.inv[s.equip[0]].id).toBe('ram');
    expect(C.canFuse(s, 2)).toBe(false); // a lone mortar
  });

  it('the top quality costs a Relic as well', () => {
    const s = C.newSave();
    s.inv.push(item('rail', 3), item('rail', 3));
    s.scrap = 9999;
    expect(C.canFuse(s, 1)).toBe(false);
    s.relics = 1;
    C.fuse(s, 1);
    expect(s.relics).toBe(0);
    expect(s.inv[1].rarity).toBe(4);
    s.inv.push(item('rail', 4));
    expect(C.canFuse(s, 1)).toBe(false); // nothing above it
  });

  it('tunes with Cells and melts for scrap', () => {
    const s = C.newSave();
    s.inv.push(item('mortar'));
    s.cells = C.tuneCost(s.inv[1]);
    C.tune(s, 1);
    expect(s.inv[1].level).toBe(1);
    expect(s.cells).toBe(0);
    expect(C.canTune(s, 1)).toBe(false);
    expect(C.toGraft(s.inv[1]).dmgMul).toBeGreaterThan(makeGraft('mortar', 1, [], '', 0).dmgMul);
    C.equip(s, 1);
    C.scrapItem(s, 0); // melt the ram: the mortar moves down a place and stays fitted
    expect(s.inv.map((x) => x.id)).toEqual(['mortar']);
    expect(s.inv[s.equip.find((e) => e >= 0)!].id).toBe('mortar');
    expect(s.scrap).toBe(C.scrapValue(item('ram', 0)));
    C.scrapItem(s, 0); // never the last one
    expect(s.inv.length).toBe(1);
  });
});

describe('campaign flights', () => {
  it('stows grafts instead of bolting them on', () => {
    const sim = new Sim(5, { stow: true, loadout: [null, null, null, null, null, null] });
    const g = makeGraft('vulcan', 1, [], '', 0);
    sim.pickups.push({ x: sim.ship.x, y: sim.ship.y, vx: 0, vy: 0, graft: g, life: 600, group: 0 } as never);
    for (let k = 0; k < 5; k++) sim.step(NO_INPUT);
    expect(sim.stowed).toEqual([g]);
    expect(sim.ship.grafts.every((x) => !x)).toBe(true);
    expect(sim.swap).toBeFalsy();
  });

  it('contracts are in order, and a won one banks the haul and opens the next', () => {
    const s = C.newSave();
    expect(C.isOpen(s, 0)).toBe(true);
    expect(C.isOpen(s, 1)).toBe(false);
    const r = fly(C.MISSIONS[0], s, 1);
    expect(r.won).toBe(true);
    expect(s.done).toEqual(['orient']);
    expect(C.isOpen(s, 1)).toBe(true);
    expect(s.inv.some((x) => x.id === 'vulcan')).toBe(true); // the first-time reward
    expect(s.scrap).toBeGreaterThan(0);
    expect(s.debt).toBeGreaterThan(T.campaign.debt); // the arithmetic never goes your way
    housekeeping(s);
    expect(s.equip.filter((e) => e >= 0).length).toBeGreaterThan(1);
  });

  it('three Rattles tows you home with half the haul', () => {
    const s = C.newSave();
    const m = C.MISSIONS[2];
    const sim = C.launch(m, s, 3, 'maw');
    const fl = new C.Flight(m, sim);
    sim.step(NO_INPUT);
    sim.rattles = T.campaign.hull;
    sim.scrapTotal = 41;
    const p = fl.step();
    expect(p.state).toBe('lost');
    const st = C.settle(s, m, sim, false, p.why);
    expect(st.won).toBe(false);
    expect(s.scrap).toBe(20);
    expect(s.done).toEqual([]);
  });

  it('a timed contract runs out', () => {
    const s = C.newSave();
    const m = { ...C.MISSIONS[2], seconds: 2, target: 99 };
    const sim = C.launch(m, s, 3, 'maw');
    const fl = new C.Flight(m, sim);
    let p = fl.step();
    for (let k = 0; k < 130; k++) (sim.step(NO_INPUT), (p = fl.step()));
    expect(p).toMatchObject({ state: 'lost', why: 'OUT OF TIME' });
  });

  it('the last contract ends the story, not the debt', () => {
    const s = C.newSave();
    const m = C.STORY[C.STORY.length - 1];
    s.done = C.STORY.slice(0, -1).map((x) => x.id);
    const st = C.settle(s, m, C.launch(m, s, 1, 'maw'), true, '');
    expect(st.finale).toBe(true);
    expect(s.debt).toBeGreaterThan(T.campaign.debt); // the account never closes
    expect(C.finished(s)).toBe(true);
    expect(C.nextMission(s)).toBe(C.MISSIONS.length); // on to the open contracts
  });

  it('a campaign contract stays at its own Threat and biome', () => {
    const m = C.MISSIONS.find((x) => x.id === 'cold')!;
    const sim = C.launch(m, C.newSave(), 9, 'maw');
    for (let k = 0; k < 9000; k++) sim.step(bot(sim));
    expect(sim.threat).toBe(m.threat);
    expect(sim.biome).toBe(m.biome);
  });
});

describe('steeper bosses and Site waves', () => {
  it('a Site draws bigger fighter waves the longer it stands', () => {
    const m = C.MISSIONS.find((x) => x.kind === 'demolition')!;
    const sim = C.launch(m, C.newSave(), 4, 'maw');
    const stages: number[] = [];
    let drones = 0, early = 0;
    for (let k = 0; k < 9000 && !sim.events.some((e) => e.t === 'site'); k++) {
      const before = sim.enemies.length;
      sim.step(NO_INPUT);
      sim.rattles = 0;
      for (const e of sim.events) if (e.t === 'siteWave') stages.push(e.stage);
      const grew = sim.enemies.length - before;
      if (grew >= 5) (drones = Math.max(drones, grew), (early = early || grew));
    }
    expect(stages).toEqual([2, 3, 4, 5]);
    expect(drones).toBeGreaterThan(early);
  });

  it('boss cores get tougher with Threat even past the cell hit-point cap', () => {
    const tough = (threat: number): number => {
      const sim = new Sim(1);
      sim.director.bossTest(sim, 5, threat);
      for (let k = 0; k < 4000 && !sim.boss?.locked; k++) sim.step(NO_INPUT);
      return sim.boss!.tough;
    };
    expect(tough(0)).toBe(1);
    expect(tough(6)).toBeGreaterThan(1.5);
  });

  it('Havoc draws heat: more stars, bigger pursuit squads', () => {
    const squad = (havocChain: number): number => {
      const sim = new Sim(8);
      let most = 0;
      for (let k = 0; k < 400; k++) {
        sim.havocChain = havocChain;
        sim.havocTimer = 100;
        const before = sim.enemies.length;
        sim.step(NO_INPUT);
        most = Math.max(most, sim.enemies.length - before);
      }
      return most;
    };
    expect(new Sim(1).heat).toBe(0);
    expect(squad(0)).toBe(0); // nothing before the first ordinary wave
    expect(squad(Sim.havocAt(2))).toBe(2); // one star: a pair
    expect(squad(Sim.havocAt(6))).toBeGreaterThan(squad(Sim.havocAt(4)));
    expect(squad(Sim.havocAt(9))).toBeGreaterThanOrEqual(8); // five stars: six drones and three rammers
  });
});

describe('the debt and the company', () => {
  it('the debt only ever rises, whatever comes home', () => {
    for (const [scrap, tonnage] of [[0, 0], [5000, 0], [10, 90000]]) {
      const s = C.newSave();
      const sim = C.launch(C.MISSIONS[0], s, 1);
      sim.scrapTotal = scrap;
      sim.tonnage = tonnage;
      C.settle(s, C.MISSIONS[0], sim, true, '');
      expect(s.debt).toBeGreaterThan(T.campaign.debt);
      expect(s.peak).toBe(s.debt);
    }
  });

  it('owing more earns grades: hulls, special contracts, a tougher hull', () => {
    const s = C.newSave();
    const wanted = C.MISSIONS.findIndex((m) => m.id === 'wanted');
    expect(C.gradeOf(s)).toBe(0);
    expect(C.hullOpen(s, 'ram')).toBe(false);
    expect(C.isOpen(s, wanted)).toBe(false);
    const sim = C.launch(C.MISSIONS[0], s, 1);
    sim.tonnage = 40000;
    const st = C.settle(s, C.MISSIONS[0], sim, true, '');
    expect(st.promoted).toBe(2);
    expect(st.story.join(' ')).toContain('PROMOTION');
    expect(C.hullOpen(s, 'ram')).toBe(true);
    expect(C.hullOpen(s, 'spindle')).toBe(false);
    expect(C.isOpen(s, wanted)).toBe(true);
    s.core = 'ram';
    expect(C.launch(C.MISSIONS[0], s, 1).core.id).toBe('ram');
    expect(C.hullOf(s)).toBe(T.campaign.hull);
    s.peak = 2_000_000;
    expect(C.hullOf(s)).toBe(T.campaign.hull + 1);
    expect(C.GRADES[C.gradeOf(s)].title).toBe('EMPLOYEE OF THE MONTH');
  });

  it('special contracts fly: heat time counts, and the Audit is a Titan', () => {
    const s = C.newSave();
    const m = { ...C.MISSIONS.find((x) => x.id === 'wanted')!, target: 1 };
    const sim = C.launch(m, s, 2);
    const fl = new C.Flight(m, sim);
    let p = fl.step();
    for (let k = 0; k < 70; k++) {
      sim.havocChain = Sim.havocAt(7);
      sim.havocTimer = 100;
      sim.step(NO_INPUT);
      p = fl.step();
    }
    expect(p.state).toBe('won');
    const audit = C.launch(C.MISSIONS.find((x) => x.id === 'audit')!, s, 2);
    for (let k = 0; k < 4000 && !audit.boss; k++) audit.step(NO_INPUT);
    expect(audit.boss!.def.titan).toBeTruthy();
  });
});

describe('open contracts and bounties', () => {
  it('there are always three on offer once the story is done, and they are replaced when completed', () => {
    const s = C.newSave();
    const k = C.MISSIONS.length;
    expect(C.isOpen(s, k)).toBe(false);
    s.done = C.STORY.map((x) => x.id);
    expect(C.isOpen(s, k)).toBe(true);
    const first = [0, 1, 2].map((j) => C.missionAt(s, k + j));
    // The first three show the range: a bounty, a run of Sites, a boss-capped job.
    expect(first[0].kind).toBe('bounty');
    expect(C.stagesOf(first[1])[0]).toMatchObject({ kind: 'demolition' });
    expect(C.stagesOf(first[1])[0].count).toBeGreaterThan(1);
    expect(C.stagesOf(first[2]).map((x) => x.kind).pop()).toBe('boss');
    expect(C.missionAt(s, k).name).toBe(first[0].name); // the same seed gives the same contract
    const sim = C.launch(first[0], s, 1);
    const debt = s.debt;
    C.settle(s, first[0], sim, true, '');
    expect(s.jobs).toBe(1);
    expect(s.done).not.toContain(first[0].id);
    expect(C.missionAt(s, k).id).not.toBe(first[0].id);
    expect(s.debt).toBeGreaterThan(debt);
    // Every shape generates something flyable, and Threat keeps climbing.
    for (let seed = 4; seed < 60; seed++) {
      const m = C.openContract(seed, seed);
      expect(C.stagesOf(m).length).toBeGreaterThan(0);
      expect(m.name.length).toBeGreaterThan(3);
      C.launch(m, s, seed).step(NO_INPUT);
    }
    expect(C.openContract(9, 40).threat).toBeGreaterThan(C.openContract(9, 0).threat);
    expect(C.openContract(9, 4000).threat).toBeGreaterThan(1000); // no ceiling
  });

  it('a bounty target holds the top of the screen, fights, and drops its kit', () => {
    const s = C.newSave();
    const m = C.openContract(1, 0);
    const sim = C.launch(m, s, 3);
    const fl = new C.Flight(m, sim);
    let p = fl.step();
    let shots = 0, lowest = 0;
    for (let k = 0; k < 1500; k++) {
      sim.step(NO_INPUT);
      sim.rattles = 0;
      p = fl.step();
      shots += sim.events.filter((e) => e.t === 'enemyShoot').length;
      const e = sim.enemies.find((x) => x.def.behavior === 'bounty');
      if (e) lowest = Math.max(lowest, e.y);
    }
    const prey = sim.enemies.find((x) => x.def.behavior === 'bounty')!;
    expect(prey).toBeTruthy(); // still here after 25 seconds: it does not fly past
    expect(lowest).toBeLessThan(260);
    expect(shots).toBeGreaterThan(5);
    expect(p.target!.hp).toBe(prey.max);
    expect(p.state).toBe('flying');
    sim.hurtEnemy(prey, 99999);
    sim.step(NO_INPUT);
    p = fl.step();
    expect(p.state).toBe('won');
    expect(sim.pickups.length).toBe(3);
  });

  it('a multi-stage contract moves from one job to the next', () => {
    const s = C.newSave();
    const m: C.Mission = { ...C.openContract(7, 0), stages: [{ kind: 'tonnage', target: 100, seconds: 60 }, { kind: 'demolition', count: 2 }, { kind: 'boss', boss: 0 }] };
    const sim = C.launch(m, s, 5);
    const fl = new C.Flight(m, sim);
    sim.step(NO_INPUT);
    sim.tonnage += 500;
    expect(fl.step()).toMatchObject({ state: 'flying', stage: 1 });
    for (let n = 0; n < 2; n++) {
      sim.step(NO_INPUT);
      sim.events.push({ t: 'site', won: true });
      fl.step();
    }
    expect(fl.stage).toBe(2);
    let boss = false;
    for (let k = 0; k < 4000 && !boss; k++) (sim.step(NO_INPUT), (sim.rattles = 0), fl.step(), (boss = !!sim.boss));
    expect(boss).toBe(true);
    sim.step(NO_INPUT);
    sim.events.push({ t: 'bossDie' } as never);
    expect(fl.step().state).toBe('won');
  });
});

describe('past the Threat cap', () => {
  const bossAt = (threat: number) => {
    const sim = new Sim(3);
    sim.director.bossTest(sim, 0, threat);
    for (let k = 0; k < 4000 && !sim.boss?.locked; k++) sim.step(NO_INPUT);
    return sim;
  };
  it('boss, bounty and fighter health stop growing', () => {
    const cap = T.boss.hpThreatCap;
    expect(bossAt(cap + 6).boss!.tough).toBe(bossAt(cap).boss!.tough);
    expect(bossAt(cap).boss!.tough).toBeGreaterThan(bossAt(cap - 2).boss!.tough);
    const hp = (threat: number) => {
      const sim = new Sim(1);
      sim.threat = threat;
      return [sim.spawn('drone', 50, 50).hp, spawnBounty(sim, 'rogue').hp];
    };
    expect(hp(cap + 9)).toEqual(hp(cap));
  });

  it('and bosses call escorts instead, more of them the higher it goes', () => {
    const escorts = (threat: number): number => {
      const sim = bossAt(threat);
      let n = 0;
      for (let k = 0; k < 1500; k++) {
        const before = sim.enemies.filter((e) => e.def.id === 'drone').length;
        sim.step(NO_INPUT);
        sim.rattles = 0;
        n += Math.max(0, sim.enemies.filter((e) => e.def.id === 'drone').length - before);
      }
      return n;
    };
    const cap = T.boss.hpThreatCap;
    const at = [escorts(cap), escorts(cap + 1), escorts(cap + 5)];
    expect(at[1]).toBeGreaterThan(at[0]);
    expect(at[2]).toBeGreaterThan(at[1]);
  });
});

describe('Havoc builds steadily', () => {
  it('one huge collapse cannot jump it to the top, and it cools a level at a time', () => {
    const sim = new Sim(2);
    sim.director.mission(sim, ['flow'], 0, 0, true); // no patrols, no heat squads
    sim.director.empty = true;
    sim.step(NO_INPUT);
    for (let k = 0; k < 2000; k++) sim.bumpHavoc(); // two thousand breaks in one frame
    expect(sim.havoc).toBe(1);
    // Breaking flat out, each level still has to be held before the next.
    let at9 = 0;
    const seen: number[] = [];
    for (let f = 1; f <= 60 * 40 && !at9; f++) {
      sim.ship.iframes = 99; // nothing Rattles the chain away
      sim.step(NO_INPUT);
      for (let k = 0; k < 50; k++) sim.bumpHavoc();
      if (sim.havoc !== seen[seen.length - 1]) seen.push(sim.havoc);
      if (sim.havoc === T.havoc.maxMult) at9 = f;
    }
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(at9).toBeGreaterThan(T.havoc.levelHold * 7);
    // Stop breaking things: down one step at a time.
    const down: number[] = [];
    for (let f = 0; f < 60 * 20; f++) {
      sim.ship.iframes = 99;
      sim.step(NO_INPUT);
      if (sim.havoc !== down[down.length - 1]) down.push(sim.havoc);
    }
    expect(down).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
  });
});
