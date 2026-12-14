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
      if (this.ctx.state !== 'running') void this.ctx.resume();
      this.keepAwake();
    } catch {
      this.ctx = null; // audio is a nicety; never let it break the game
    }
  }

  private silent: HTMLAudioElement | null = null;
  /**
   * iOS routes web audio through the ringer channel, so Silent Mode mutes the game. A media
   * element that is playing (even pure silence) moves the page to the media channel instead.
   */
  private keepAwake(): void {
    try {
      if (!this.silent) {
        // One second of 8-bit silence as a WAV.
        const n = 8000, b = new Uint8Array(44 + n);
        const v = new DataView(b.buffer);
        const str = (o: number, s: string) => [...s].forEach((ch, k) => (b[o + k] = ch.charCodeAt(0)));
        str(0, 'RIFF'), v.setUint32(4, 36 + n, true), str(8, 'WAVEfmt '), v.setUint32(16, 16, true), v.setUint16(20, 1, true), v.setUint16(22, 1, true);
        v.setUint32(24, 8000, true), v.setUint32(28, 8000, true), v.setUint16(32, 1, true), v.setUint16(34, 8, true), str(36, 'data'), v.setUint32(40, n, true);
        b.fill(128, 44);
        let bin = '';
        for (let k = 0; k < b.length; k++) bin += String.fromCharCode(b[k]);
        const a = new Audio('data:audio/wav;base64,' + btoa(bin));
        a.loop = true;
        a.setAttribute('playsinline', '');
        this.silent = a;
      }
      if (this.silent.paused) void this.silent.play().catch(() => {});
    } catch {
      // a nicety
    }
  }

  /** For the debug overlay: is the audio actually running? */
  get status(): string {
    return (this.ctx ? this.ctx.state : 'none') + (this.silent ? (this.silent.paused ? ' media-paused' : ' media-on') : ' no-media');
  }

  /** The shared audio graph, once unlocked (the music plays through it too). */
  get graph(): { ctx: AudioContext; out: AudioNode; noise: AudioBuffer } | null {
    return this.ctx ? { ctx: this.ctx, out: this.out, noise: this.noise } : null;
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
      case 'ice':
      case 'glass':
        this.tone('sine', this.vary(3200, 0.3), 2400, 0.09, 0.12);
        this.tone('sine', this.vary(4700, 0.3), 3900, 0.06, 0.08, 0.02);
        this.hiss('highpass', 6000, 4000, 0.05, 0.12);
        break;
      case 'flesh':
        this.tone('sine', this.vary(240, 0.3), 90, 0.09, 0.16);
        this.hiss('lowpass', 700, 200, 0.08, 0.2);
        break;
      case 'mirror':
        this.tone('sine', this.vary(3600, 0.2), 2000, 0.14, 0.14);
        this.hiss('highpass', 5000, 3000, 0.08, 0.14);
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
          if (e.heavy) {
            if (this.gate('shootH', 0.06)) {
              this.tone('square', this.vary(240), 90, 0.09, 0.09);
              this.hiss('lowpass', 1800, 400, 0.07, 0.12);
            }
          } else if (this.gate('shoot', 0.05)) this.tone('square', this.vary(760), 380, 0.04, 0.03);
          break;
        case 'attach':
          // The reward cue: a bright rising arpeggio with a clunk underneath. Higher rarity climbs further.
          this.tone('sine', 120, 60, 0.18, 0.5);
          this.hiss('bandpass', 2400, 1200, 0.06, 0.3, 2);
          [523, 659, 784, 1047, 1319, 1568].slice(0, 4 + Math.min(2, e.rarity)).forEach((f, i) => {
            this.tone('triangle', f, f, 0.16, 0.2, 0.05 + i * 0.055);
            this.tone('sine', f * 2, f * 2, 0.1, 0.07, 0.05 + i * 0.055);
          });
          break;
        case 'graftBreak':
          this.hiss('lowpass', 4000, 120, 0.55, 0.9);
          this.tone('sawtooth', 420, 50, 0.45, 0.35);
          this.tone('square', 180, 40, 0.5, 0.3, 0.03);
          [0, 0.08, 0.16].forEach((d) => this.tone('square', this.vary(2100, 0.2), 900, 0.05, 0.1, d));
          break;
        case 'stress':
          this.hiss('bandpass', 1500, 500, 0.12, 0.5, 1.5);
          this.tone('square', 310, 150, 0.12, 0.2);
          break;
        case 'mend':
          this.tone('sine', 660, 660, 0.08, 0.12);
          this.tone('sine', 990, 990, 0.12, 0.12, 0.07);
          break;
        case 'warn':
          [0, 0.12, 0.24].forEach((d) => this.tone('square', 1760, 1760, 0.06, 0.12, d));
          break;
        case 'huskScrap':
          [520, 780, 1040].forEach((f, i) => this.tone('triangle', f, f * 1.2, 0.07, 0.14, i * 0.04));
          break;
        case 'swapPrompt':
          this.tone('sine', 880, 440, 0.25, 0.15);
          break;
        case 'enemyHit':
          if (this.gate('ehit', 0.04)) this.tone('square', this.vary(520), 300, 0.03, 0.06);
          break;
        case 'enemyDie':
          if (this.gate('edie', 0.04)) {
            this.hiss('bandpass', 1400, 300, 0.16, 0.4, 1.2);
            this.tone('square', this.vary(260), 70, 0.14, 0.16);
          }
          break;
        case 'enemyShoot':
          if (this.gate('eshoot', 0.05)) this.tone('sawtooth', this.vary(330), 180, 0.08, 0.07);
          break;
        case 'telegraph':
          if (this.gate('tele', 0.08)) this.tone('square', 1320, 1320, 0.04, 0.05);
          break;
        case 'charge':
          this.tone('sawtooth', 200, 900, 0.3, 0.14);
          break;
        case 'launch':
          this.tone('sine', 160, 70, 0.14, 0.3);
          this.hiss('lowpass', 700, 200, 0.1, 0.2);
          break;
        case 'crate':
          [784, 1047, 1568].forEach((f, i) => this.tone('triangle', f, f, 0.1, 0.14, i * 0.05));
          break;
        case 'bossPhase':
          [0, 0.18, 0.36].forEach((d) => this.tone('sawtooth', 440, 330, 0.14, 0.16, d));
          break;
        case 'coreHit':
          if (this.gate('coreHit', 0.09)) {
            const f = 500 + (1 - e.frac) * 900;
            this.tone('sawtooth', this.vary(f, 0.1), f * 0.6, 0.09, 0.12);
            this.tone('square', f * 1.5, f * 1.2, 0.05, 0.05);
          }
          break;
        case 'coreBreak':
          this.hiss('lowpass', 2400, 80, 0.7, 0.8);
          this.tone('sawtooth', 900 + e.stage * 150, 70, 0.7, 0.3);
          this.tone('sine', 140, 36, 0.6, 0.8);
          break;
        case 'heat':
        case 'siteWave':
          [0, 0.15].forEach((d) => this.tone('sawtooth', 520, 390, 0.12, 0.12, d));
          break;
        case 'stow':
          [523, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.09, 0.14, i * 0.05));
          break;
        case 'wing':
          [0, 0.22, 0.44].forEach((d) => this.tone('square', 620, 470, 0.16, 0.1, d));
          this.tone('sine', 60, 48, 1.2, 0.4);
          break;
        case 'dock':
          this.tone('sine', 90, 30, 0.5, 0.9);
          this.hiss('lowpass', 900, 100, 0.35, 0.6);
          this.tone('square', 220, 110, 0.08, 0.12, 0.05);
          break;
        case 'door':
          if (this.gate('door', 0.05)) this.tone('square', this.vary(300), 180, 0.04, 0.07);
          break;
        case 'bountyDie':
        case 'bossDie':
          this.hiss('lowpass', 3000, 60, 1.6, 1);
          this.tone('sine', 110, 24, 1.4, 1);
          this.tone('sawtooth', 700, 40, 1.2, 0.2);
          break;
        case 'cache':
          [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.16, i * 0.09));
          break;
        case 'banner':
          this.tone('triangle', 392, 392, 0.12, 0.1);
          this.tone('triangle', 587, 587, 0.2, 0.1, 0.12);
          break;
        case 'rail':
          this.tone('sawtooth', 1800, 200, 0.25, 0.22);
          this.hiss('highpass', 3000, 800, 0.2, 0.3);
          this.tone('sine', 90, 40, 0.3, 0.5);
          break;
        case 'arc':
          if (!this.gate('arc', 0.05)) break;
          this.hiss('bandpass', 2600, 5200, 0.12, 0.3, 3);
          this.tone('square', this.vary(1400, 0.3), 500, 0.08, 0.07);
          break;
        case 'deflect':
          this.tone('square', this.vary(2200), 1500, 0.05, 0.08);
          break;
        case 'shroud':
          this.tone('sine', 900, 220, 0.3, 0.3);
          this.hiss('bandpass', 1800, 600, 0.2, 0.2, 2);
          break;
        case 'shroudUp':
          this.tone('sine', 440, 880, 0.15, 0.08);
          break;
        case 'yank':
          this.tone('sawtooth', 300, 900, 0.25, 0.3);
          this.hiss('lowpass', 2000, 200, 0.3, 0.5);
          break;
        case 'relicUse':
          [784, 988, 1175, 1568, 1976].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.14, i * 0.06));
          break;
        case 'burn':
          if (this.gate('burn', 0.08)) this.hiss('lowpass', 900, 300, 0.15, 0.12);
          break;
        case 'rampage':
          if (e.on) {
            [196, 247, 294, 392, 494, 587].forEach((f, i) => this.tone('sawtooth', f, f * 1.02, 0.3, 0.16, i * 0.05));
            this.tone('sine', 60, 120, 0.6, 0.7);
          } else this.tone('sine', 400, 100, 0.4, 0.2);
          break;
        case 'shock':
          this.hiss('lowpass', 4000, 60, 1.2, 1);
          this.tone('sine', 140, 26, 1.1, 1);
          break;
        case 'site':
          if (e.won) [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.16, i * 0.08));
          else [392, 330, 262].forEach((f, i) => this.tone('square', f, f * 0.9, 0.25, 0.12, i * 0.14));
          break;
        case 'synergy':
          [392, 523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.1, 0.14, i * 0.06));
          break;
        case 'tactic':
          [0, 0.12].forEach((d) => this.tone('square', 330, 494, 0.1, 0.1, d));
          break;
        case 'breakaway':
          this.hiss('lowpass', 2000, 120, 0.6, 0.7);
          this.tone('sawtooth', 200, 1200, 0.5, 0.25);
          break;
        case 'wave':
          this.tone('sawtooth', 110, 220, 0.5, 0.16);
          break;
        case 'regrow':
          if (this.gate('regrow', 0.12)) this.tone('sine', this.vary(180, 0.2), 260, 0.08, 0.04);
          break;
        case 'mirror':
          if (this.gate('mirror', 0.08)) (this.tone('sine', this.vary(2600), 3400, 0.08, 0.09), this.tone('sine', 3900, 3900, 0.05, 0.05, 0.02));
          break;
        case 'latch':
          [880, 660, 880, 660].forEach((f, i) => this.tone('square', f, f, 0.07, 0.12, i * 0.08));
          break;
        case 'pulse':
          this.tone('sine', 220, 30, 0.7, 0.8);
          this.hiss('lowpass', 5000, 120, 0.6, 0.8);
          break;
        case 'mutator':
          [147, 139, 131, 98].forEach((f, i) => this.tone('sawtooth', f, f, 0.35, 0.14, i * 0.16));
          break;
        case 'smash':
          this.hiss('bandpass', 400, 2600, 0.12 + e.charge * 0.1, 0.35 + e.charge * 0.3, 1.5);
          if (e.charge > 0.3) this.tone('sine', 160 - e.charge * 60, 50, 0.25, 0.3 + e.charge * 0.3);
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
          if (e.kind === Debris.Relic) {
            [1047, 1319, 1568].forEach((f, i) => this.tone('triangle', f, f, 0.18, 0.16, i * 0.07));
            break;
          }
          const f = (e.kind === Debris.Cell ? 880 : 520) * Math.pow(2, this.combo / 24);
          this.tone(e.kind === Debris.Cell ? 'sine' : 'triangle', f, f * 1.5, 0.06, 0.09);
          break;
        }
        case 'rattle':
          this.hiss('lowpass', 3000, 100, 0.5, 0.7);
          [660, 520, 390, 260].forEach((f, i) => this.tone('square', f, f * 0.7, 0.12, 0.16, i * 0.07));
          break;
      }
    }
  }
}
