import { VIEW_H, VIEW_W } from '../sim/world';
import { makeCanvas } from './atlas';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const rgb = (hex: string): number[] => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const mix = (a: string, b: string, t: number): string => {
  const x = rgb(a), y = rgb(b);
  return '#' + x.map((v, k) => Math.round(v + (y[k] - v) * t).toString(16).padStart(2, '0')).join('');
};

/** A tiny seeded generator: the backdrop is decoration, so it stays out of the sim's RNG. */
function rand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

interface Layer {
  img: HTMLCanvasElement;
  speed: number;
  y: number;
}

/**
 * Parallax backdrop behind the play field, painted once per biome: dithered nebula far away,
 * then the dark shapes of other wrecks drifting past. Everything stays within a few shades of the
 * biome's background colour so structures, bullets and debris keep reading first.
 */
export class Backdrop {
  private layers: Layer[] = [];
  private biome = '';
  private readonly stars: { x: number; y: number; v: number; c: number; big: boolean; ph: number }[] = [];

  constructor() {
    for (let i = 0; i < 64; i++) {
      const depth = Math.random();
      this.stars.push({
        x: Math.floor(Math.random() * VIEW_W), y: Math.random() * VIEW_H,
        v: 0.08 + depth * 0.45, c: depth > 0.8 ? 0 : depth > 0.4 ? 1 : 2, big: depth > 0.93, ph: Math.random() * 300,
      });
    }
  }

  private build(id: string, index: number, bg: string, star: string[]): void {
    this.biome = id;
    const r = rand(977 + index * 131);

    // Nebula: a few soft clouds, ordered-dithered into two tints. Wraps top to bottom.
    const H1 = 512;
    const neb = makeCanvas(VIEW_W, H1);
    const g1 = neb.getContext('2d')!;
    const blobs = Array.from({ length: 9 }, () => ({ x: r() * VIEW_W, y: r() * H1, s: 30 + r() * 60, w: 0.5 + r() * 0.7, warm: r() < 0.35 }));
    const tintA = mix(bg, star[2], 0.16), tintB = mix(bg, star[2], 0.3), tintW = mix(bg, star[0], 0.12);
    for (let y = 0; y < H1; y++) {
      for (let x = 0; x < VIEW_W; x++) {
        let d = 0, warm = 0;
        for (const b of blobs) {
          let dy = Math.abs(y - b.y);
          if (dy > H1 / 2) dy = H1 - dy;
          const dx = x - b.x;
          const v = b.w * Math.exp(-(dx * dx + dy * dy * 1.6) / (b.s * b.s));
          d += v;
          if (b.warm) warm += v;
        }
        const th = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
        if (d * 1.1 > th + 0.25) {
          g1.fillStyle = d * 0.7 > th + 0.3 ? tintB : warm > d * 0.6 ? tintW : tintA;
          g1.fillRect(x, y, 1, 1);
        }
      }
    }

    // Far wrecks: hulls, gantries and a broken ring or two, one shade off the background.
    const H2 = 720;
    const far = makeCanvas(VIEW_W, H2);
    const g2 = far.getContext('2d')!;
    const hull = mix(bg, star[2], 0.22), rib = mix(bg, star[2], 0.36), lit = mix(bg, star[1], 0.55);
    const box = (x: number, y: number, w: number, h: number, c: string) => {
      g2.fillStyle = c;
      // Draw twice so shapes that cross the seam wrap.
      g2.fillRect(x, y, w, h);
      g2.fillRect(x, y - H2, w, h);
    };
    for (let k = 0; k < 7; k++) {
      const x = Math.floor(r() * (VIEW_W - 30)), y = Math.floor(r() * H2);
      const kind = r();
      if (kind < 0.4) {
        // A slab of hull with ribs and a few lit ports.
        const w = 18 + Math.floor(r() * 46), h = 24 + Math.floor(r() * 70);
        box(x, y, w, h, hull);
        for (let yy = 5; yy < h; yy += 7 + Math.floor(r() * 5)) box(x, y + yy, w, 1, rib);
        for (let n = 0; n < 4; n++) if (r() < 0.6) box(x + 2 + Math.floor(r() * (w - 4)), y + 2 + Math.floor(r() * (h - 4)), 1, 1, lit);
      } else if (kind < 0.75) {
        // A lattice mast.
        const h = 60 + Math.floor(r() * 110);
        box(x, y, 2, h, hull), box(x + 10, y, 2, h, hull);
        for (let yy = 0; yy < h; yy += 8) (box(x, y + yy, 12, 1, rib), box(x + 3 + ((yy >> 3) & 1) * 4, y + yy + 4, 2, 1, hull));
        box(x - 4, y + h, 20, 5, hull);
        if (r() < 0.7) box(x + 5, y - 2, 2, 2, lit);
      } else {
        // A broken ring section.
        const R = 26 + Math.floor(r() * 30), a0 = r() * 6.28, span = 1.6 + r() * 2.4;
        for (let a = a0; a < a0 + span; a += 0.03) {
          box(Math.round(x + 30 + Math.cos(a) * R), Math.round(y + Math.sin(a) * R), 3, 3, hull);
          if (Math.floor(a * 6) % 4 === 0) box(Math.round(x + 30 + Math.cos(a) * (R - 3)), Math.round(y + Math.sin(a) * (R - 3)), 2, 2, rib);
        }
      }
    }
    this.layers = [
      { img: neb, speed: 0.035, y: this.layers[0]?.y ?? 0 },
      { img: far, speed: 0.14, y: this.layers[1]?.y ?? 0 },
    ];
  }

  draw(g: CanvasRenderingContext2D, t: number, biome: { id: string; bg: string; star: string[] }, index: number, drift: number): void {
    if (biome.id !== this.biome) this.build(biome.id, index, biome.bg, biome.star);
    g.fillStyle = biome.bg;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    for (const l of this.layers) {
      l.y = (l.y + l.speed * drift) % l.img.height;
      const y = Math.floor(l.y);
      g.drawImage(l.img, 0, y - l.img.height);
      if (y < VIEW_H) g.drawImage(l.img, 0, y);
    }
    for (const s of this.stars) {
      s.y += s.v * drift;
      if (s.y >= VIEW_H) (s.y = 0), (s.x = Math.floor(Math.random() * VIEW_W));
      // The near ones twinkle.
      const tw = s.c === 0 && (t + s.ph) % 300 < 8;
      g.fillStyle = tw ? '#ffffff' : biome.star[s.c];
      const y = s.y | 0;
      g.fillRect(s.x, y, 1, 1);
      if (s.big || tw) (g.fillRect(s.x - 1, y, 3, 1), g.fillRect(s.x, y - 1, 1, 3));
    }
  }
}
