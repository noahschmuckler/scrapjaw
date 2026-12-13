import type { BossDef } from './gen';
import { BIOMES, BOSS_TOP, BOSSES, Chunk, genBoss, genFlow, genSite, genWreck, makeTitan } from './gen';
import { hpThreat, keelHp, makeElite, overThreat } from './enemies';
import { dropPickup, rollSite } from './grafts';
import { BOSSCORE, BULKHEAD, TURRET } from './materials';
import type { Sim } from './sim';
import { Debris, newBoss, T } from './sim';
import { COLS, TOP } from './world';

interface Row {
  mat: Uint8Array | null;
  flags: Uint8Array | null;
  /** 1 = a row of the boss or Site, 2 = its last (top) row. */
  mark: number;
}

export type LegType = 'flow' | 'site' | 'wreck' | 'boss';

export const MUTATOR_NAMES: Record<string, string> = {
  regrowth: 'REGROWTH', fog: 'FOG', heavygravity: 'HEAVY GRAVITY', doublefuel: 'DOUBLE FUEL', sapperseason: 'SAPPER SEASON',
};

/**
 * Run structure: strings legs into sectors, streams generated rows into the top of
 * the grid as the camera climbs, and sends in enemy waves.
 *
 * Sector: Flow, Flow, Site, Flow, Wreck, Flow, Site, Boss (tuning.run.sequence),
 * one biome per sector, Threat +1 after each boss.
 */
export class Director {
  private queue: Row[] = [];
  leg = 0;
  legType: LegType = 'flow';
  legFrames = 0;
  private waveT = T.run.firstWaveFrames;
  /** Heat: the star level last announced, and frames until the next pursuit squad. */
  private heatWas = 0;
  private heatT = 0;
  /** Frames until the next boss escort squad (past the Threat cap). */
  private escortT = 200;
  private waves = 0;
  private structures = 0;
  private cacheDue = true;
  /** Set false in tests to get an empty, enemy-free sky. */
  enabled = true;
  /** Tests can swap in a shorter sector. */
  sequence = T.run.sequence as LegType[];

  private pushChunk(ch: Chunk, marked = false): void {
    for (let r = ch.h - 1; r >= ch.minRow; r--) {
      this.queue.push({
        mat: ch.mat.subarray(r * COLS, (r + 1) * COLS),
        flags: ch.flags.subarray(r * COLS, (r + 1) * COLS),
        mark: marked ? (r === ch.minRow ? 2 : 1) : 0,
      });
    }
  }
  private pushGap(n: number): void {
    for (let k = 0; k < n; k++) this.queue.push({ mat: null, flags: null, mark: 0 });
  }

  private curBoss: BossDef | null = null;
  /** Sectors 1-6 end in the six bosses, in order; after that, every sector ends in a Titan. */
  private bossDef(sim: Sim): BossDef {
    if (!this.curBoss) this.curBoss = sim.sector <= BOSSES.length ? BOSSES[sim.sector - 1] : makeTitan(sim.rng, sim.loop, sim.sector);
    return this.curBoss;
  }

  /**
   * Boss Lab: drop everything and go straight to one boss (0-5 = the six, 6 = a Titan) at a
   * chosen Threat. The approach gap is skipped; the boss starts coming in at once.
   */
  bossTest(sim: Sim, boss: number, threat: number): void {
    this.queue = [];
    this.sequence = ['boss'];
    this.leg = 0;
    this.fixed = true;
    sim.sector = boss + 1;
    sim.threat = threat;
    sim.biome = boss % BIOMES.length;
    this.startLeg(sim);
    this.queue.splice(0, T.run.bossGapRows - 2);
  }

  /** Campaign: the sector never advances; the legs just repeat at the Threat the mission set. */
  fixed = false;
  /** Tutorial: nobody shoots back. */
  calm = false;
  /** Campaign duels: nothing but open space scrolls in. */
  empty = false;
  /** Campaign: Sites get a longer clock while the hold is still thin. */
  siteTime = 1;
  siteGoal: number = T.run.siteGoal;

  /** Campaign: fly this sequence of legs in this biome at this Threat, round and round. */
  mission(sim: Sim, sequence: LegType[], biome: number, threat: number, calm = false, siteTime = 1, siteGoal: number = T.run.siteGoal): void {
    this.siteTime = siteTime;
    this.siteGoal = siteGoal;
    this.queue = [];
    this.sequence = sequence;
    this.leg = 0;
    this.fixed = true;
    this.calm = calm;
    sim.sector = biome + 1;
    sim.threat = threat;
    sim.biome = biome;
    this.startLeg(sim);
  }

  /** Begin leg `this.leg` of the sector. */
  private startLeg(sim: Sim): void {
    const biome = BIOMES[sim.biome];
    this.legType = this.sequence[this.leg];
    this.legFrames = 0;
    this.cacheDue = true;
    if (this.legType === 'boss') {
      this.curBoss = null;
      this.pushGap(T.run.bossGapRows);
      this.pushChunk(genBoss(this.bossDef(sim), BOSS_TOP), true);
      sim.events.push({ t: 'banner', text: this.bossDef(sim).titan ? 'TITAN' : 'WARNING', sub: this.bossDef(sim).name + ' INBOUND' });
    } else if (this.legType === 'site') {
      this.pushGap(T.run.siteGapRows);
      this.pushChunk(genSite(sim.rng, biome, sim.threat), true);
      sim.events.push({ t: 'banner', text: 'DEMOLITION SITE', sub: 'WRECK IT BEFORE TIME RUNS OUT' });
    } else if (this.legType === 'wreck') {
      this.pushGap(5);
      this.pushChunk(genWreck(sim.rng, biome));
      this.pushGap(8);
      sim.events.push({ t: 'banner', text: 'SALVAGE WRECK', sub: 'CRACK IT OPEN FOR GRAFTS' });
    } else if (this.leg > 0) sim.events.push({ t: 'banner', text: 'LEG ' + (this.leg + 1), sub: biome.name });
  }

  private nextLeg(sim: Sim): void {
    if (this.fixed) {
      // A campaign boss comes once: after it, open wreckage for as long as the pilot wants to stay.
      if (this.legType === 'boss') (this.sequence = ['flow', 'wreck']), (this.leg = -1);
      this.leg = (this.leg + 1) % this.sequence.length;
      return this.startLeg(sim);
    }
    if (++this.leg >= this.sequence.length) {
      // Boss wrecked and the cache dealt with: next sector, next biome.
      this.leg = 0;
      sim.sector++;
      sim.threat++;
      sim.biome = (sim.sector - 1) % BIOMES.length;
      this.waveT = T.run.firstWaveFrames;
      let sub = BIOMES[sim.biome].name + ' - THREAT ' + sim.threat;
      if (sim.biome === 0) {
        // The biomes loop: one more mutator bends the rules from here on.
        const left = (T.mutators as string[]).filter((m) => !sim.has(m));
        if (left.length) {
          const id = left[sim.rng.int(left.length)];
          sim.mutators.push(id);
          sim.events.push({ t: 'mutator', id });
          sub = BIOMES[0].name + ' - LOOP ' + (sim.loop + 1) + ': ' + MUTATOR_NAMES[id];
        }
      }
      sim.events.push({ t: 'banner', text: 'SECTOR ' + sim.sector, sub });
    }
    this.startLeg(sim);
  }

  /** Advance one frame; returns how far the world scrolled. */
  step(sim: Sim): number {
    if (!this.enabled) return 0;
    const boss = sim.boss, site = sim.site;
    if (this.legType === 'flow' || this.legType === 'wreck') {
      const len = this.legType === 'flow' ? T.run.flowFrames : T.run.wreckFrames;
      if (this.legFrames === len >> 1 && this.legType === 'flow') this.cacheDue = true;
      if (++this.legFrames >= len) this.nextLeg(sim);
      if (--this.waveT <= 0 && !this.calm) this.wave(sim, 1);
    } else if (this.legType === 'site') {
      if (site?.locked && !site.done) this.stepSite(sim);
      // Brought down before the camera ever locked on it (its supports were cut on the way in): that still counts.
      else if (site?.entered && !site.locked && !site.done && sim.frame % 6 === 0 && this.siteCount(sim).cells === 0) this.winSite(sim);
      if (site?.done) {
        sim.site = null;
        this.nextLeg(sim);
      }
    } else if (boss?.done) {
      sim.boss = null;
      this.nextLeg(sim);
    }

    const locked = (sim.boss?.locked && !sim.boss.done) || (sim.site?.locked && !sim.site.done);
    const dy = locked ? 0 : T.run.scrollSpeed;
    if (dy === 0) return 0;
    const w = sim.world;
    w.off += dy;
    while (w.off >= 8) {
      w.off -= 8;
      if (this.queue.length === 0 && (this.legType === 'flow' || this.legType === 'wreck')) {
        if (this.empty) this.pushGap(12);
        else {
          const easy = this.structures === 0;
          this.pushChunk(genFlow(sim.rng, BIOMES[sim.biome], { cache: this.cacheDue, threat: sim.threat, easy, fuelMul: sim.has('doublefuel') ? 2 : 1 }));
          this.pushGap(sim.rng.range(7, 13));
          this.cacheDue = false;
          this.structures++;
        }
      }
      const row = this.queue.shift();
      w.shiftDown((mat, flags) => {
        if (row?.mat) (mat.set(row.mat), flags.set(row.flags!));
      });
      sim.onShift();
      if (row?.mark && this.legType === 'boss') {
        const def = this.bossDef(sim);
        if (!sim.boss) {
          sim.boss = newBoss(def, -1, false, sim.loop, sim.threat);
        }
        // A cell holds at most 255 hit points; past that, the core is plated instead (damage is divided).
        const want = def.coreHp * Math.pow(def.hpPerThreat, hpThreat(sim));
        const hp = Math.min(255, Math.round(want));
        sim.boss.tough = Math.max(1, want / 255);
        const keel = keelHp(sim);
        for (let c = 0; c < COLS; c++) {
          if (w.mat[c] === BOSSCORE) w.hp[c] = hp;
          else if (w.mat[c] === BULKHEAD) w.hp[c] = keel;
        }
        if (row.mark === 2) sim.boss.entered = true;
      } else if (row?.mark && this.legType === 'site') {
        if (!sim.site) sim.site = { bottomRow: -1, entered: false, locked: false, initial: 0, turrets0: 0, timer: Math.round(T.run.siteFrames * this.siteTime), integrity: 1, done: false, stage: 0 };
        if (row.mark === 2) sim.site.entered = true;
      }
      const b = sim.boss;
      if (b) {
        b.bottomRow++;
        // Arena lock: once the whole boss is on screen the camera stops climbing.
        if (b.entered && b.bottomRow - b.h + 1 >= BOSS_TOP && !b.locked) {
          b.locked = true;
          sim.events.push({ t: 'banner', text: b.def.name, sub: b.def.hint });
          // Rings of orbiters spin up around the core.
          for (const [radius, count, dir] of b.def.orbiters ?? []) {
            for (let k = 0; k < count; k++) {
              const o = sim.spawn('orbiter', 135, 60, (k / count) * Math.PI * 2);
              o.x0 = radius;
              o.vx = dir;
            }
          }
        }
      }
      const s = sim.site;
      if (s) {
        s.bottomRow++;
        if (s.entered && !s.locked && this.siteTop(sim) >= TOP + 8) {
          s.locked = true;
          const n = this.siteCount(sim);
          s.initial = n.cells;
          s.turrets0 = n.turrets;
        }
      }
    }
    return dy;
  }

  private siteTop(sim: Sim): number {
    const w = sim.world;
    for (let r = 0; r <= sim.site!.bottomRow; r++) for (let c = 0; c < COLS; c++) if (w.mat[r * COLS + c]) return r;
    return 0;
  }

  /** Cells (standing and falling) and live turrets that still belong to the Site. */
  private siteCount(sim: Sim): { cells: number; turrets: number } {
    const w = sim.world;
    let cells = 0, turrets = 0;
    for (let i = 0; i < (sim.site!.bottomRow + 1) * COLS; i++) {
      if (w.mat[i]) cells++;
      if (w.mat[i] === TURRET) turrets++;
    }
    for (const sl of sim.slabs) cells += sl.mass;
    return { cells, turrets };
  }

  private winSite(sim: Sim): void {
    const s = sim.site!;
    s.done = true;
    s.integrity = 0;
    sim.sitesWon++;
    sim.tonnage += 1000 * sim.havoc;
    sim.scatter(Debris.Relic, 135, 190, 0, 0, 1);
    dropPickup(sim, 135, 220, rollSite(sim), T.graft.pickupFrames);
    sim.events.push({ t: 'site', won: true });
    sim.events.push({ t: 'banner', text: 'SITE WRECKED', sub: 'RELIC AND GRAFT RECOVERED' });
  }

  private stepSite(sim: Sim): void {
    const s = sim.site!;
    const total = Math.round(T.run.siteFrames * this.siteTime);
    // The longer it stands, the more fighters it draws: each stage brings waves sooner and bigger.
    const stage = Math.min(T.run.siteWaveStages, 1 + Math.floor(((total - s.timer) * T.run.siteWaveStages) / total));
    if (stage !== s.stage) {
      s.stage = stage;
      if (stage > 1) {
        sim.events.push({ t: 'siteWave', stage });
        this.waveT = Math.min(this.waveT, 45);
      }
    }
    if (--this.waveT <= 0) this.wave(sim, T.run.siteWaveMul / (1 + T.run.siteWaveQuicken * (stage - 1)), stage - 1);
    if (sim.frame % 6 === 0) {
      const n = this.siteCount(sim);
      s.integrity = n.cells / Math.max(1, s.initial);
      // Wrecked: under the integrity goal, or every occupant dug out and destroyed.
      if (s.integrity <= this.siteGoal || (s.turrets0 > 0 && n.turrets === 0)) {
        this.winSite(sim);
        return;
      }
    }
    if (--s.timer <= 0) {
      s.done = true;
      sim.events.push({ t: 'site', won: false });
      sim.events.push({ t: 'banner', text: 'OUT OF TIME', sub: 'NO SALVAGE FROM THIS SITE' });
    }
  }

  /**
   * Heat: Havoc draws a response. Each star brings pursuit squads sooner and bigger; from three stars
   * they bring rammers, from four an Elite leads, at five everything in the squad is Elite.
   */
  stepHeat(sim: Sim): void {
    // Past the health cap a boss stops getting tougher and starts calling escorts.
    const over = overThreat(sim);
    if (over > 0 && sim.boss?.locked && !sim.boss.done && !sim.boss.dying) {
      if (--this.escortT <= 0) {
        this.escortT = Math.max(T.boss.escortMin, T.boss.escortPeriod - T.boss.escortQuicken * over);
        const x0 = sim.rng.chance(0.5) ? sim.rng.range(24, 90) : sim.rng.range(180, 246);
        const n = Math.min(6, 2 + ((over + 1) >> 1));
        for (let k = 0; k < n; k++) {
          const e = sim.spawn('drone', Math.max(14, Math.min(256, x0 + ((k & 1 ? 1 : -1) * ((k + 1) >> 1)) * 14)), -12 - k * 9, k * 0.3);
          if (k === 0 && over >= 4) makeElite(e);
        }
        if (over >= 3) sim.spawn('rammer', sim.rng.range(30, 240), -18, 0);
      }
    } else this.escortT = 200;
    // Bosses and locked Sites bring their own trouble.
    const heat = this.calm || (sim.boss?.locked && !sim.boss.done) || (sim.site?.locked && !sim.site.done) ? 0 : sim.heat;
    if (heat !== this.heatWas) {
      if (heat > this.heatWas) {
        sim.events.push({ t: 'heat', level: heat });
        this.heatT = Math.min(this.heatT || T.havoc.heatFirst, T.havoc.heatFirst);
      }
      this.heatWas = heat;
    }
    if (heat === 0) return void (this.heatT = 0);
    if (--this.heatT > 0) return;
    this.heatT = Math.round(T.havoc.heatPeriod / (1 + T.havoc.heatQuicken * (heat - 1)));
    const x0 = sim.rng.range(40, 230);
    for (let k = 0; k <= heat; k++) {
      const side = k & 1 ? 1 : -1;
      const e = sim.spawn('drone', Math.max(14, Math.min(256, x0 + side * ((k + 1) >> 1) * 16)), -12 - k * 9, k * 0.3);
      if (heat >= 5 || (heat >= 4 && k === 0)) makeElite(e);
    }
    for (let k = 0; k < heat - 2; k++) sim.spawn('rammer', sim.rng.range(30, 240), -16 - k * 22, k);
  }

  private wave(sim: Sim, slow: number, extra = 0): void {
    // Spawn density: +6% per Threat, capped.
    // Past the health cap, Threat widens every wave.
    const over = overThreat(sim);
    extra += (over + 1) >> 1;
    const density = Math.min(T.run.densityCap, 1 + T.run.densityPerThreat * sim.threat);
    this.waveT = Math.round((sim.rng.range(T.run.waveMin, T.run.waveMax) * slow) / density);
    this.waves++;
    const x0 = sim.rng.range(50, 220);
    // Swarm drones come in a V. From Threat 2, every few waves the leader is an Elite.
    const half = Math.min(7, 2 + ((extra + 1) >> 1));
    for (let k = -half; k <= half; k++) {
      const e = sim.spawn('drone', Math.max(14, Math.min(256, x0 + k * 15)), -12 - Math.abs(k) * 11, Math.abs(k) * 0.35);
      if (k === 0 && sim.threat >= 2 && this.waves % T.run.eliteEvery === 0) makeElite(e);
    }
    // Sappers: from Threat 1, or every wave in Sapper Season.
    if (sim.has('sapperseason') || (sim.threat >= 1 && this.waves % T.run.sapperEvery === 0)) {
      sim.spawn('sapper', sim.rng.chance(0.5) ? 20 : 250, -14);
    }
    if (this.waves % T.run.rammerEvery === 0 || extra >= 3) {
      const n = Math.min(7, 1 + Math.min(2, sim.threat) + (extra >> 1));
      for (let k = 0; k < n; k++) sim.spawn('rammer', sim.rng.range(30, 240), -14 - k * 20, k);
    }
  }
}
