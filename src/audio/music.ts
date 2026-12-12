/**
 * Chiptune loop, sequenced live on the WebAudio clock (no samples). Four layers, each on its own
 * gain, fade in as Havoc climbs: bass and kick are always there; hats and snare join at x2, the
 * arpeggio at x4, the lead at x6 or in a Rampage. Boss fights drive the bass in sixteenths and
 * shift the progression. Each biome plays in its own key.
 */
export interface MusicState {
  havoc: number;
  rampage: boolean;
  boss: boolean;
  biome: number;
  /** Nothing is happening (hangar open, tab hidden): duck right down. */
  quiet: boolean;
}

const BPM = 138;
const STEP = 60 / BPM / 4;
/** Semitone offsets of each bar's chord root from the key, and whether it is minor. */
const PROG: [number, boolean][] = [[0, true], [-4, false], [3, false], [-2, false]];
const BOSS_PROG: [number, boolean][] = [[0, true], [0, true], [1, false], [-2, false]];
/** Key per biome (semitones from A). */
const KEYS = [0, -2, 3, -5, 2, -4];
/** Lead motif over two bars, as scale degrees of the minor pentatonic (-1 = rest). */
const LEAD = [4, -1, -1, 3, -1, 2, -1, -1, 4, -1, 5, -1, 4, -1, 2, -1, 0, -1, -1, 2, -1, 3, -1, -1, 2, -1, 0, -1, -1, -1, 1, -1];
const PENTA = [0, 3, 5, 7, 10, 12, 15];
const hz = (semi: number): number => 110 * Math.pow(2, semi / 12);

export class Music {
  on = true;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private layers: GainNode[] = [];
  private noise!: AudioBuffer;
  private next = 0;
  private step = 0;
  private want = [1, 0, 0, 0];
  private state: MusicState = { havoc: 1, rampage: false, boss: false, biome: 0, quiet: false };

  attach(ctx: AudioContext, out: AudioNode, noise: AudioBuffer): void {
    if (this.ctx) return;
    this.ctx = ctx;
    this.noise = noise;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(out);
    for (let k = 0; k < 4; k++) {
      const g = ctx.createGain();
      g.gain.value = k === 0 ? 1 : 0;
      g.connect(this.master);
      this.layers.push(g);
    }
  }

  private note(layer: number, wave: OscillatorType, f: number, at: number, dur: number, vol: number, slideTo = 0): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(f, at);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
    g.gain.setValueAtTime(vol, at);
    g.gain.setValueAtTime(vol, at + dur * 0.6);
    g.gain.linearRampToValueAtTime(0, at + dur);
    o.connect(g).connect(this.layers[layer]);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  private hit(layer: number, at: number, dur: number, vol: number, freq: number): void {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    s.connect(f).connect(g).connect(this.layers[layer]);
    s.start(at, Math.random() * 0.5, dur + 0.02);
  }

  private schedule(i: number, at: number): void {
    const st = this.state;
    // A layer that is faded right out is not worth the oscillators.
    const live = (k: number) => this.want[k] > 0 || this.layers[k].gain.value > 0.02;
    const bar = (i >> 4) & 3, s = i & 15;
    const [root, minor] = (st.boss ? BOSS_PROG : PROG)[bar];
    const key = KEYS[st.biome % KEYS.length];
    const base = key + root;
    const chord = [0, minor ? 3 : 4, 7, 12];

    // Layer 0: bass and kick. The bass sits an octave above where it wants to be, so phone speakers can carry it.
    if (st.boss) {
      this.note(0, 'square', hz(base + (s % 4 === 2 ? 12 : 0)), at, STEP * 0.9, 0.17);
    } else if (s % 2 === 0) {
      const oct = s % 8 === 4 || s === 14 ? 12 : 0;
      this.note(0, 'square', hz(base + oct), at, STEP * 1.7, 0.17);
    }
    if (s % 4 === 0 || (st.boss && s === 14)) this.note(0, 'sine', 150, at, 0.11, 0.55, 40);

    // Layer 1: hats and snare.
    if (live(1)) this.hit(1, at, s % 4 === 2 ? 0.06 : 0.025, s % 2 === 0 ? 0.16 : 0.08, 7000);
    if (live(1) && (s === 4 || s === 12)) (this.hit(1, at, 0.12, 0.3, 1800), this.note(1, 'triangle', 220, at, 0.07, 0.2, 120));

    // Layer 2: arpeggio.
    const arp = chord[(s + (bar & 1)) % 4];
    if (live(2)) this.note(2, 'square', hz(base + 12 + arp), at, STEP * 0.8, 0.07);

    // Layer 3: lead.
    const deg = LEAD[i & 31];
    if (deg >= 0 && live(3)) this.note(3, 'sawtooth', hz(key + 12 + PENTA[deg]), at, STEP * 1.8, 0.075);
  }

  /** Call every frame: keeps the next beat or so scheduled and steers the layer mix. */
  update(st: MusicState, muted: boolean): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.state = st;
    const now = ctx.currentTime;
    const audible = this.on && !muted;
    this.master.gain.setTargetAtTime(audible ? (st.quiet ? 0.12 : 0.34) : 0, now, 0.15);
    const want = (this.want = [1, st.havoc >= 2 || st.boss ? 1 : 0, st.havoc >= 4 || st.rampage ? 1 : 0, st.havoc >= 6 || st.rampage ? 1 : 0]);
    // Layers come in quickly and drain away slowly, so a broken chain lets the music sag rather than snap.
    this.layers.forEach((g, k) => g.gain.setTargetAtTime(want[k], now, want[k] ? 0.25 : 1.6));
    if (!audible) {
      this.next = 0;
      return;
    }
    if (this.next < now) (this.next = now + 0.05), (this.step = 0);
    while (this.next < now + 0.2) {
      this.schedule(this.step, this.next);
      this.step = (this.step + 1) & 63;
      this.next += STEP;
    }
  }
}
