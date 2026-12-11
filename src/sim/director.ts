import { BOSSES, Chunk, genBoss, genSlums } from './gen';
import { BOSSCORE } from './materials';
import type { Sim } from './sim';
import { T } from './sim';
import { COLS, TOP } from './world';

interface Row {
  mat: Uint8Array | null;
  flags: Uint8Array | null;
  /** 1 = a row of the boss, 2 = its last (top) row. */
  boss: number;
}

/**
 * Run structure: strings legs into sectors, streams generated rows into the top of
 * the grid as the camera climbs, and sends in enemy waves.
 *
 * M1 sector: Flow x3 through Orbital Slums, then the Haulmother.
 */
export class Director {
  private queue: Row[] = [];
  leg = 0;
  legType: 'flow' | 'boss' = 'flow';
  legFrames = 0;
  private waveT = T.run.firstWaveFrames;
  private waves = 0;
  private structures = 0;
  private cacheDue = true;
  /** Set false in tests to get an empty, enemy-free sky. */
  enabled = true;

  private pushChunk(ch: Chunk, boss = false): void {
    for (let r = ch.h - 1; r >= ch.minRow; r--) {
      this.queue.push({
        mat: ch.mat.subarray(r * COLS, (r + 1) * COLS),
        flags: ch.flags.subarray(r * COLS, (r + 1) * COLS),
        boss: boss ? (r === ch.minRow ? 2 : 1) : 0,
      });
    }
  }
  private pushGap(n: number): void {
    for (let k = 0; k < n; k++) this.queue.push({ mat: null, flags: null, boss: 0 });
  }

  /** Advance one frame; returns how far the world scrolled. */
  step(sim: Sim): number {
    if (!this.enabled) return 0;
    const boss = sim.boss;
    if (this.legType === 'flow') {
      if (this.legFrames === T.run.flowFrames >> 1) this.cacheDue = true;
      if (++this.legFrames >= T.run.flowFrames) {
        this.legFrames = 0;
        this.cacheDue = true;
        if (++this.leg >= T.run.legsPerSector) {
          this.legType = 'boss';
          this.pushGap(T.run.bossGapRows);
          this.pushChunk(genBoss(BOSSES[(sim.sector - 1) % BOSSES.length]), true);
          sim.events.push({ t: 'banner', text: 'WARNING', sub: BOSSES[(sim.sector - 1) % BOSSES.length].name + ' INBOUND' });
        } else sim.events.push({ t: 'banner', text: 'LEG ' + (this.leg + 1), sub: 'ORBITAL SLUMS' });
      }
      if (--this.waveT <= 0) this.wave(sim);
    } else if (boss?.done) {
      // Boss wrecked and the cache dealt with: next sector.
      sim.boss = null;
      sim.sector++;
      sim.threat++;
      this.leg = 0;
      this.legType = 'flow';
      this.legFrames = 0;
      this.waveT = T.run.firstWaveFrames;
      sim.events.push({ t: 'banner', text: 'SECTOR ' + sim.sector, sub: 'THREAT ' + sim.threat });
    }

    const dy = boss?.locked && !boss.done ? 0 : T.run.scrollSpeed;
    if (dy === 0) return 0;
    const w = sim.world;
    w.off += dy;
    while (w.off >= 8) {
      w.off -= 8;
      if (this.queue.length === 0 && this.legType === 'flow') {
        const easy = this.structures === 0;
        this.pushChunk(genSlums(sim.rng, { cache: this.cacheDue, threat: sim.threat, easy }));
        this.pushGap(sim.rng.range(7, 13));
        this.cacheDue = false;
        this.structures++;
      }
      const row = this.queue.shift();
      w.shiftDown((mat, flags) => {
        if (row?.mat) (mat.set(row.mat), flags.set(row.flags!));
      });
      sim.onShift();
      if (row?.boss) {
        const def = BOSSES[(sim.sector - 1) % BOSSES.length];
        if (!sim.boss) {
          sim.boss = {
            def, bottomRow: -1, h: def.rows.length, entered: false, locked: false,
            gens: 0, coreHp: 0, coreCells: 0, coreMax: 0, phase: 0, dying: 0, cacheGroup: 0, done: false, cx: 135, cy: 60,
          };
        }
        const hp = Math.min(255, Math.round(def.coreHp * Math.pow(def.hpPerThreat, sim.threat)));
        for (let c = 0; c < COLS; c++) if (w.mat[c] === BOSSCORE) w.hp[c] = hp;
        if (row.boss === 2) sim.boss.entered = true;
      }
      if (sim.boss) {
        sim.boss.bottomRow++;
        // Arena lock: once the whole boss is on screen the camera stops climbing.
        if (sim.boss.entered && sim.boss.bottomRow - sim.boss.h + 1 >= TOP + 9 && !sim.boss.locked) {
          sim.boss.locked = true;
          sim.events.push({ t: 'banner', text: sim.boss.def.name, sub: 'BREAK THE SHIELD GENERATORS' });
        }
      }
    }
    return dy;
  }

  private wave(sim: Sim): void {
    this.waveT = sim.rng.range(T.run.waveMin, T.run.waveMax);
    this.waves++;
    const x0 = sim.rng.range(50, 220);
    // Swarm drones come in a V.
    for (let k = -2; k <= 2; k++) sim.spawn('drone', x0 + k * 15, -12 - Math.abs(k) * 11, Math.abs(k) * 0.35);
    if (this.waves % T.run.rammerEvery === 0) {
      const n = 1 + Math.min(2, sim.threat);
      for (let k = 0; k < n; k++) sim.spawn('rammer', sim.rng.range(30, 240), -14 - k * 20, k);
    }
  }
}
