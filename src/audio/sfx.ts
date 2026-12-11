import { MATERIALS } from '../sim/materials';
import { Debris, SimEvent } from '../sim/sim';

type Wave = OscillatorType;

/**
 * Procedural WebAudio SFX (jsfxr-style: a few oscillators and filtered noise
 * with envelopes and pitch variance). No samples, nothing to load.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private last = new Map<string, number>();
  private combo = 0;
  private comboAt = 0;
  muted = false;

  /** Must be called from a user gesture. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 6;
        this.out = this.ctx.createGain();
        this.out.gain.value = 0.7;
        this.out.connect(comp).connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, len, len);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null; // audio is a nicety; never let it break the game
    }
  }

  private vary(f: number, amt = 0.08): number {
    return f * (1 + (Math.random() * 2 - 1) * amt);
  }

  /** Rate limit: true if this sound may play now. */
  private gate(key: string, minGap: number): boolean {
    const now = this.ctx!.currentTime;
    if (now - (this.last.get(key) ?? -1) < minGap) return false;
    this.last.set(key, now);
    return true;
  }

  private tone(wave: Wave, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, q = 1): void {
    const c = this.ctx!;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loopStart = Math.random() * 0.5;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  private breakSound(mat: number): void {
    const id = MATERIALS[mat].id;
    if (!this.gate('brk' + id, 0.035)) return;
    switch (id) {
      case 'glass':
        this.tone('sine', this.vary(3200, 0.3), 2400, 0.09, 0.12);
        this.tone('sine', this.vary(4700, 0.3), 3900, 0.06, 0.08, 0.02);
        this.hiss('highpass', 6000, 4000, 0.05, 0.12);
        break;
      case 'plating':
        this.tone('square', this.vary(190), 80, 0.07, 0.14);
        this.hiss('bandpass', this.vary(900), 400, 0.07, 0.25, 2);
        break;
      case 'hullblock':
        this.tone('sine', this.vary(110), 45, 0.14, 0.4);
        this.hiss('lowpass', 500, 150, 0.13, 0.4);
        break;
      case 'girder':
        this.tone('triangle', this.vary(520), 500, 0.14, 0.14);
        this.tone('triangle', this.vary(783), 760, 0.11, 0.1);
        this.hiss('bandpass', 2500, 1500, 0.03, 0.15, 3);
        break;
      case 'armor':
        this.tone('square', this.vary(300), 90, 0.18, 0.2);
        this.hiss('lowpass', 900, 200, 0.2, 0.4);
        break;
      default:
        this.hiss('bandpass', 1200, 500, 0.06, 0.2);
    }
  }

  handle(events: SimEvent[]): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    for (const e of events) {
      switch (e.t) {
        case 'break':
          this.breakSound(e.mat);
          break;
        case 'crack':
          if (this.gate('crack', 0.05)) this.hiss('bandpass', this.vary(1800, 0.3), 900, 0.03, 0.1, 2);
          break;
        case 'clang':
          if (this.gate('clang', 0.06)) {
            this.tone('square', this.vary(1250), 1200, 0.05, 0.05);
            this.tone('square', this.vary(1730), 1700, 0.04, 0.04);
          }
          break;
        case 'shoot':
          if (this.gate('shoot', 0.05)) this.tone('square', this.vary(760), 380, 0.04, 0.035);
          break;
        case 'smash':
          this.hiss('bandpass', 400, 2600, 0.12, 0.35, 1.5);
          break;
        case 'ram':
          this.tone('sine', this.vary(150), 45, 0.18, 0.6);
          this.hiss('lowpass', 1400, 200, 0.14, 0.5);
          if (e.blocked) this.tone('square', this.vary(900), 600, 0.1, 0.1);
          break;
        case 'blast': {
          const big = e.radius >= 5;
          if (!this.gate(big ? 'blastBig' : 'blast', 0.04)) break;
          this.hiss('lowpass', big ? 2400 : 1600, 80, big ? 0.9 : 0.4, big ? 0.9 : 0.6);
          this.tone('sine', this.vary(big ? 90 : 130), 30, big ? 0.8 : 0.35, big ? 0.9 : 0.6);
          if (big) this.tone('sawtooth', 620, 60, 0.7, 0.18);
          break;
        }
        case 'slabSpawn':
          if (e.mass >= 6 && this.gate('creak', 0.15)) {
            this.tone('sawtooth', this.vary(95, 0.2), 55, 0.3, Math.min(0.25, 0.06 + e.mass / 600));
            this.hiss('bandpass', 300, 180, 0.3, 0.15, 6);
          }
          break;
        case 'slabImpact': {
          if (e.speed < 1 || !this.gate('thump', 0.05)) break;
          // Low sub thump that scales with Slab size.
          const size = Math.min(1, e.mass / 160);
          const vol = Math.min(1, (0.25 + size * 0.75) * Math.min(1.3, e.speed / 3));
          this.tone('sine', this.vary(85 - size * 30), 28, 0.25 + size * 0.45, vol);
          this.hiss('lowpass', 500 + size * 500, 80, 0.2 + size * 0.3, vol * 0.7);
          break;
        }
        case 'pickup': {
          if (e.kind === Debris.Spark) {
            if (this.gate('spark', 0.04)) this.tone('sine', this.vary(2600, 0.2), 3200, 0.03, 0.03);
            break;
          }
          if (!this.gate('pick', 0.03)) break;
          // Pitch climbs while pickups keep streaming in.
          const now = this.ctx.currentTime;
          this.combo = now - this.comboAt < 0.5 ? Math.min(24, this.combo + 1) : 0;
          this.comboAt = now;
          const f = (e.kind === Debris.Cell ? 880 : 520) * Math.pow(2, this.combo / 24);
          this.tone(e.kind === Debris.Cell ? 'sine' : 'triangle', f, f * 1.5, 0.06, 0.09);
          break;
        }
        case 'rattle':
          this.hiss('lowpass', 3000, 100, 0.5, 0.7);
          [660, 520, 390, 260].forEach((f, i) => this.tone('square', f, f * 0.7, 0.12, 0.16, i * 0.07));
          break;
        case 'tower':
          [330, 440, 660].forEach((f, i) => this.tone('triangle', f, f, 0.1, 0.1, i * 0.06));
          break;
      }
    }
  }
}
