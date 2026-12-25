/** ASCENT's sounds, all synthesised on the game's shared audio graph. */
import { Ev } from './sim';

type Graph = { ctx: AudioContext; out: AudioNode; noise: AudioBuffer };

export class Boom {
  muted = false;
  private last = new Map<string, number>(); private hum: { gain: GainNode; osc: OscillatorNode[]; filter: BiquadFilterNode } | null = null; private wind: { gain: GainNode; src: AudioBufferSourceNode } | null = null;
  private run = 0; private runAt = 0;
  constructor(private graph: () => Graph | null) {}

  private ok(key: string, gap: number): Graph | null {
    const g = this.graph(); if (!g || this.muted || g.ctx.state !== 'running') return null;
    if (g.ctx.currentTime - (this.last.get(key) ?? -1) < gap) return null;
    this.last.set(key, g.ctx.currentTime); return g;
  }
  private tone(g: Graph, w: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    const t = g.ctx.currentTime + delay, o = g.ctx.createOscillator(), a = g.ctx.createGain(); o.type = w;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(vol, t + 0.004); a.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(a).connect(g.out); o.start(t); o.stop(t + dur + 0.03);
  }
  private hiss(g: Graph, type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, q = 1, delay = 0): void {
    const t = g.ctx.currentTime + delay, s = g.ctx.createBufferSource(), f = g.ctx.createBiquadFilter(), a = g.ctx.createGain(); s.buffer = g.noise; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(f).connect(a).connect(g.out); s.start(t, Math.random() * 0.6); s.stop(t + dur + 0.03);
  }

  /** The shield hums for exactly as long as it protects; the shaft has wind in it. */
  bed(shield: number, charge: number, gold: boolean, speed: number): void {
    const g = this.graph(); if (!g || g.ctx.state !== 'running') return; const t = g.ctx.currentTime;
    if (!this.hum) {
      const gain = g.ctx.createGain(), filter = g.ctx.createBiquadFilter(); gain.gain.value = 0; filter.type = 'lowpass'; filter.Q.value = 6; filter.connect(gain).connect(g.out);
      const osc = [0, 1, 2].map((k) => { const o = g.ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = [-9, 8, 0][k]; o.connect(filter); o.start(); return o; }); this.hum = { gain, osc, filter };
      const w = g.ctx.createGain(), src = g.ctx.createBufferSource(), lf = g.ctx.createBiquadFilter(); w.gain.value = 0; src.buffer = g.noise; src.loop = true; lf.type = 'bandpass'; lf.frequency.value = 190; lf.Q.value = 0.6; src.connect(lf).connect(w).connect(g.out); src.start(); this.wind = { gain: w, src };
    }
    const on = !this.muted && (shield > 0 || charge > 0), f = shield > 0 ? (gold ? 110 : 82) : 60 + charge * 150;
    this.hum.osc.forEach((o, k) => o.frequency.setTargetAtTime(f * [1, 1.5, 0.5][k], t, 0.02)); this.hum.filter.frequency.setTargetAtTime(shield > 0 ? 1500 : 260 + charge * 900, t, 0.02);
    this.hum.gain.gain.setTargetAtTime(on ? (shield > 0 ? 0.11 : 0.03 + charge * 0.05) : 0, t, on ? 0.008 : 0.03); this.wind!.gain.gain.setTargetAtTime(this.muted ? 0 : 0.025 + speed * 0.05, t, 0.2);
  }
  stop(): void { try { this.hum?.osc.forEach((o) => o.stop()); this.hum?.gain.disconnect(); this.wind?.src.stop(); this.wind?.gain.disconnect(); } catch { /* already stopped */ } this.hum = this.wind = null; }

  /** The yard's own noise: hammers near and far, an arc welder catching, a furnace swallowing. */
  yard(dt: number): void {
    if (Math.random() < dt * 2.6) { const g = this.ok('ham', 0.12); if (g) { const f = 900 + Math.random() * 1500, v = 0.004 + Math.random() * 0.012; this.tone(g, 'triangle', f, f * 0.97, 0.22, v); this.tone(g, 'sine', f * 2.7, f * 2.6, 0.12, v * 0.6); } }
    if (Math.random() < dt * 0.9) { const g = this.ok('arc', 0.4); if (g) for (let k = 0; k < 7; k++) this.hiss(g, 'highpass', 4200, 6000, 0.03 + Math.random() * 0.04, 0.012, 1, k * 0.05 + Math.random() * 0.03); }
    if (Math.random() < dt * 0.22) { const g = this.ok('gulp', 2.5); if (g) { this.hiss(g, 'lowpass', 420, 70, 1.5, 0.09); this.tone(g, 'sawtooth', 48, 34, 1.3, 0.035); } }
  }
  ui(k: 'tick' | 'buy' | 'no' | 'launch'): void {
    const g = this.ok('ui' + k, 0.03); if (!g) return;
    if (k === 'tick') this.tone(g, 'square', 620, 540, 0.035, 0.03);
    else if (k === 'no') { this.tone(g, 'square', 150, 110, 0.14, 0.07); this.tone(g, 'square', 120, 90, 0.16, 0.06, 0.1); }
    else if (k === 'buy') { this.hiss(g, 'highpass', 3000, 7000, 0.3, 0.09); this.tone(g, 'triangle', 1700, 1640, 0.4, 0.06, 0.05); this.tone(g, 'sine', 130, 60, 0.2, 0.25); [440, 660, 880].forEach((f, i) => this.tone(g, 'triangle', f, f, 0.12, 0.05, 0.14 + i * 0.05)); }
    else { this.tone(g, 'sine', 90, 40, 0.5, 0.3); this.hiss(g, 'bandpass', 260, 1900, 1.8, 0.2); this.tone(g, 'sawtooth', 50, 95, 2.2, 0.11); }
  }

  handle(list: Ev[]): void {
    for (const e of list) {
      let g: Graph | null;
      switch (e.t) {
        case 'shot': if (e.kind === 'gun') { if ((g = this.ok('gun', 0.08))) this.tone(g, 'square', 900, 260, 0.05, 0.022); } else if (e.kind === 'rail') { if ((g = this.ok('rail', 0.1))) { this.tone(g, 'sawtooth', 2400, 90, 0.3, 0.09); this.hiss(g, 'highpass', 5000, 900, 0.2, 0.07); } } else if (e.kind === 'mortar' && (g = this.ok('mort', 0.1))) this.tone(g, 'triangle', 190, 60, 0.16, 0.13); break;
        case 'break': if ((g = this.ok('brk', 0.028))) { const now = g.ctx.currentTime; this.run = now - this.runAt < 0.5 ? Math.min(16, this.run + 1) : 0; this.runAt = now; this.hiss(g, 'bandpass', 700 + this.run * 90, 160, 0.16, e.big ? 0.2 : 0.11, 0.9); this.tone(g, 'triangle', 130 + this.run * 14, 48, 0.12, 0.12); } break;
        case 'clang': if ((g = this.ok('clang', 0.09))) { this.tone(g, 'square', 1480, 1390, 0.07, 0.014); this.tone(g, 'sine', 2310, 2260, 0.12, 0.018); } break;
        case 'engineHit': if ((g = this.ok('eh', 0.06))) this.tone(g, 'sawtooth', 520, 700, 0.05, 0.022); break;
        case 'blast': if ((g = this.ok('blast', 0.05))) { this.hiss(g, 'lowpass', 1900, 60, 0.55, 0.36); this.tone(g, 'sine', 120, 28, 0.42, 0.34); } break;
        // The deployment: a crack, a rising slam as the plates meet, and a sub-bass thump you feel.
        case 'smash': if ((g = this.ok('smash', 0.03))) { const k = e.charge; this.hiss(g, 'highpass', 6500, 1200, 0.07, 0.3); this.tone(g, 'sawtooth', 130, 1250 + k * 500, 0.1, 0.15); this.tone(g, 'sine', 175, 34, 0.38 + k * 0.2, 0.52); [0, 0.018, 0.034, 0.05].forEach((d, i) => this.tone(g!, 'square', 1900 + i * 520, 1200, 0.035, 0.035, d)); this.hiss(g, 'bandpass', 400, 2600, 0.3, 0.13, 0.7, 0.03); } break;
        case 'smashEnd': if ((g = this.ok('end', 0.05))) { this.tone(g, 'sine', 1750, 640, 0.17, 0.055); this.hiss(g, 'highpass', 7000, 3000, 0.16, 0.05); } break;
        case 'smashReady': if ((g = this.ok('ready', 0.05))) { this.tone(g, 'triangle', 660, 660, 0.05, 0.06); this.tone(g, 'triangle', 990, 990, 0.09, 0.07, 0.05); } break;
        case 'charged': if ((g = this.ok('chg', 0.05))) { this.tone(g, 'square', 880, 1760, 0.12, 0.05); this.tone(g, 'sine', 1760, 1760, 0.2, 0.05, 0.08); } break;
        case 'grind': if ((g = this.ok('grind', 0.07))) { this.hiss(g, 'bandpass', 3400, 900, 0.12, 0.16); this.tone(g, 'sawtooth', 88 + Math.random() * 40, 60, 0.12, 0.13); if (e.first) this.tone(g, 'sine', 110, 34, 0.4, 0.4); } break;
        case 'bounce': if ((g = this.ok('bounce', 0.05))) { this.tone(g, 'sine', 95, 26, 0.6, 0.55); [211, 317, 523, 811].forEach((f) => this.tone(g!, 'triangle', f, f * 0.985, 0.9, 0.06)); this.hiss(g, 'bandpass', 2600, 300, 0.25, 0.28); } break;
        case 'eat': if ((g = this.ok('eat', 0.022))) this.tone(g, 'sine', 700 + Math.random() * 500, 2300, 0.07, 0.05); break;
        case 'wake': if ((g = this.ok('wake', 0.12))) { for (let k = 0; k < 6; k++) this.hiss(g, 'bandpass', 1500 + k * 260, 900, 0.03, 0.05, 5, k * 0.042); this.tone(g, 'sawtooth', 90, 240, 0.4, 0.03, 0.2); } break;
        case 'mothShot': if ((g = this.ok('ms', 0.05))) { this.tone(g, 'square', 500, 1100, 0.09, 0.04); } break;
        case 'mothDie': if ((g = this.ok('md', 0.05))) { this.hiss(g, 'lowpass', 3200, 200, 0.3, 0.22); this.tone(g, 'sawtooth', 700, 70, 0.28, 0.07); } break;
        case 'hit': if ((g = this.ok('hit', 0.1))) { this.tone(g, 'sawtooth', 210, 40, 0.5, 0.24); this.hiss(g, 'lowpass', 1500, 90, 0.45, 0.36); this.tone(g, 'square', 95, 60, 0.3, 0.12, 0.05); } break;
        case 'graftSpent': if ((g = this.ok('gb', 0.05))) { this.tone(g, 'square', 420, 60, 0.4, 0.12); this.hiss(g, 'bandpass', 1800, 300, 0.35, 0.2); } break;
        case 'scrap': if ((g = this.ok('scr', 0.03))) this.tone(g, 'square', 1200 + Math.random() * 300, 1700, 0.035, 0.016); break;
        case 'cell': if ((g = this.ok('cel', 0.03))) this.tone(g, 'sine', 880, 1500, 0.06, 0.035); break;
        case 'engine': if ((g = this.ok('eng', 0.05))) { this.tone(g, 'sawtooth', 620, 30, 0.9, 0.16); this.hiss(g, 'lowpass', 2600, 80, 0.7, 0.3); } break;
        case 'bulwark': if ((g = this.ok('bul', 0.1))) { this.tone(g, 'sine', 70, 22, 1.5, 0.55); this.tone(g, 'sawtooth', 58, 31, 1.3, 0.2); this.hiss(g, 'lowpass', 900, 50, 1.5, 0.42); [147, 98, 220].forEach((f, k) => this.tone(g!, 'triangle', f, f * 0.7, 1.2, 0.1, k * 0.09)); } break;
        case 'slab': if ((g = this.ok('slab', 0.2))) { this.tone(g, 'sawtooth', 74, 41, 0.7, 0.12); this.hiss(g, 'bandpass', 330, 110, 0.7, 0.16, 2); } break;
        case 'rampageReady': if ((g = this.ok('rr', 0.2))) [523, 659, 784, 1047].forEach((f, k) => this.tone(g!, 'square', f, f, 0.12, 0.05, k * 0.07)); break;
        case 'rampage': if ((g = this.ok('ra', 0.2))) { this.tone(g, 'sawtooth', 70, 900, 0.5, 0.22); this.tone(g, 'sine', 160, 30, 0.8, 0.5); this.hiss(g, 'highpass', 900, 7000, 0.5, 0.2); } break;
        case 'rampageEnd': if ((g = this.ok('re', 0.2))) this.tone(g, 'sawtooth', 700, 60, 0.5, 0.1); break;
        case 'launch': if ((g = this.ok('rnd', 0.5))) { this.tone(g, 'sawtooth', 44, 66, 3.2, 0.14); this.tone(g, 'sine', 55, 110, 3.4, 0.24); this.hiss(g, 'lowpass', 200, 1300, 3, 0.16); } break;
        case 'go': if ((g = this.ok('go', 0.5))) { [262, 392, 523].forEach((f) => this.tone(g!, 'sawtooth', f, f * 1.01, 0.6, 0.05)); this.hiss(g, 'bandpass', 300, 3500, 0.6, 0.2); } break;
        case 'quota': if ((g = this.ok('quo', 0.5))) [659, 880, 1319].forEach((f, k) => this.tone(g!, 'triangle', f, f, 0.18, 0.07, k * 0.07)); break;
        case 'gate': if ((g = this.ok('gate', 0.5))) { [392, 494, 587, 784, 988].forEach((f, k) => this.tone(g!, 'triangle', f, f, 0.7, 0.09, k * 0.08)); this.hiss(g, 'bandpass', 400, 6000, 1.6, 0.2); } break;
        case 'dead': if ((g = this.ok('dead', 0.5))) { this.tone(g, 'sine', 110, 20, 2.2, 0.6); this.hiss(g, 'lowpass', 3000, 40, 2, 0.5); this.tone(g, 'sawtooth', 330, 30, 1.8, 0.16); } break;
        case 'queen': case 'queenRoar': if ((g = this.ok('qr', 0.5))) { this.tone(g, 'sawtooth', 62, 118, 1.1, 0.24); this.tone(g, 'square', 63.5, 90, 1.2, 0.12); this.hiss(g, 'bandpass', 500, 1500, 0.9, 0.2, 3); } break;
        case 'queenHit': if ((g = this.ok('qh', 0.07))) this.tone(g, 'square', 260, 170, 0.05, 0.03); break;
        case 'queenDie': if ((g = this.ok('qd', 0.5))) { this.tone(g, 'sine', 90, 18, 2.6, 0.6); this.tone(g, 'sawtooth', 880, 40, 2, 0.2); this.hiss(g, 'lowpass', 5000, 40, 2.4, 0.5); } break;
      }
    }
  }
}
