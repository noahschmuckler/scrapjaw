/** Anvil Reach, in parts: the drum, its pads and gantries, the crews, the furnaces, the haulers and the outside of the station. */
import * as THREE from 'three';
import { Build, INK } from './geo';

export const YARD = { r: 44, mouth: -96, back: 84, rows: [-72, -36, 0, 36], furnace: 62 };
const { PI, sin, cos } = Math;
const Y = INK.hazard, K = INK.black, D = 0x2b3037, BRASS = 0xc98a3a, N0 = { c: 0 } as const;
const rnd = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** One twelfth of one bay of the drum's wall. Origin on the wall, y inward, 36 long. */
export function bayGeo(k: number): THREE.BufferGeometry {
  const b = new Build(), r = rnd(k * 71 + 3), R = YARD.r;
  for (const j of [-1, 0, 1]) b.at(0, R, 0, () => {
    b.box(7.9, 1.2, 35.6, 0, -R - 0.7, 0, j ? INK.gun : D, { c: 0.2 });
    for (let i = 0; i < 4; i++) { const w = 2 + r() * 3.4, l = 3 + r() * 6; b.box(w, 0.25 + r() * 0.5, l, (r() - 0.5) * 3, -R, (i - 1.5) * 9 + (r() - 0.5) * 3, [INK.dark, INK.gun, 0x5c4a3c][(r() * 3) | 0], N0); }
    b.box(7.9, 2.0, 1.3, 0, -R + 0.6, -17.6, j ? 0x5c4a3c : INK.gun, N0); b.box(7.9, 0.5, 1.7, 0, -R + 1.7, -17.6, Y, N0);
    if (j) { b.box(0.35, 0.12, 3.6, j * -2.9, -R + 0.1, 9, INK.warm, { glow: 1.1, c: 0 }); b.box(0.35, 0.12, 3.6, j * -2.9, -R + 0.1, -7, INK.warm, { glow: 1.1, c: 0 }); }
  }, [0, 0, (j * PI) / 18]);
  // The rail runs along one seam, up on trestles.
  b.at(0, R, 0, () => { for (const x of [-0.8, 0.8]) b.box(0.22, 0.3, 36, x, -R + 1.5, 0, INK.steel, N0); for (let i = 0; i < 6; i++) { b.box(2.5, 0.25, 0.5, 0, -R + 1.25, -15 + i * 6, 0x5c4a3c, N0); for (const x of [-1, 1]) b.bar([x, -R - 0.2, -15 + i * 6], [x * 0.8, -R + 1.3, -15 + i * 6], 0.2, INK.girder); } }, [0, 0, PI / 12]);
  for (let i = 0; i < 2; i++) b.tube(0.35, 0.35, 35, -9.2 + i * 1.0, 1.0, 0, i ? BRASS : INK.primer, { n: 7 });
  return b.done();
}
export function padGeo(mine: boolean): THREE.BufferGeometry {
  const b = new Build(), n = 8, q = mine ? 4.6 : 4.2;
  b.add(new THREE.CylinderGeometry(q, q + 0.5, 0.6, n).rotateY(PI / 8), 0, 0.3, 0, INK.gun); b.add(new THREE.CylinderGeometry(q - 0.5, q - 0.5, 0.12, n).rotateY(PI / 8), 0, 0.64, 0, D);
  for (let i = 0; i < n; i++) b.at(0, 0, 0, () => { b.box(2.3, 0.14, 0.4, 0, 0.66, q * 0.9, i % 2 ? Y : K, N0); if (mine) for (let j = -2; j <= 2; j++) b.box(0.18, 0.02, 0.4, j * 0.45, 0.74, q * 0.9, i % 2 ? K : Y, { r: [0, 0.5, 0], c: 0 }); b.box(0.3, 0.12, 0.3, 1.25, 0.72, q * 0.9 - 0.2, i % 2 ? INK.amber : INK.warm, { glow: 2.2, blink: mine ? 0 : (i + 1) / 9, c: 0 }); }, [0, (i / n) * PI * 2, 0]);
  // The cradle the ship sits in.
  for (const x of [-0.62, 0.62]) for (const z of [-0.5, 0.75]) { b.bar([x * 1.5, 0.65, z], [x, 1.0, z], 0.12, Y); b.box(0.24, 0.1, 0.4, x, 1.02, z, K, N0); }
  if (mine) { b.box(0.08, 0.03, 6.4, 0, 0.72, 0, INK.pale, N0); b.box(2.4, 0.03, 0.08, 0, 0.72, -2.2, INK.pale, N0); for (const [x, z] of [[-2.2, 2.2], [2.4, 1.8]]) { b.box(0.9, 0.5, 0.5, x, 0.95, z, x < 0 ? 0xa33a2a : 0x2f7f7c, { c: 0.04 }); for (let i = 0; i < 3; i++) b.box(0.8, 0.03, 0.03, x, 0.82 + i * 0.13, z - 0.27, INK.pale, N0); } b.bar([-1.6, 0.7, 2.8], [-0.3, 0.74, 1.4], 0.1, K); b.bar([1.8, 0.7, 2.6], [0.4, 0.74, 1.3], 0.1, 0xa33a2a); }
  return b.done();
}
/** Two lattice towers and a bridge over the stern. `reach`: how far the work platforms stand off from the ship. */
export function gantryGeo(): THREE.BufferGeometry {
  const b = new Build(), t = 0.13;
  for (const s of [-1, 1]) {
    const x0 = s * 3.0, x1 = s * 3.9; for (const x of [x0, x1]) for (const z of [1.0, 2.0]) b.bar([x, 0.6, z], [x, 5.4, z], t, Y);
    for (let k = 0; k < 5; k++) { const y = 0.9 + k * 0.95; b.bar([x0, y, 1], [x1, y + 0.8, 1], t * 0.6, 0x9c6a1c); b.bar([x0, y, 1], [x0, y + 0.8, 2], t * 0.6, 0x9c6a1c); b.bar([x0, y, 2], [x0, y, 1], t * 0.7, 0x9c6a1c); }
    b.box(1.3, 0.1, 2.6, s * 2.7, 1.25, 0.7, INK.gun, N0); b.box(0.06, 0.4, 2.6, s * 3.3, 1.5, 0.7, Y, N0); b.box(0.7, 0.5, 0.6, s * 3.45, 4.7, 1.5, INK.gun, { c: 0.05 }); b.box(0.5, 0.3, 0.1, s * 3.45, 4.6, 1.15, INK.warm, { glow: 2.4, c: 0 });
  }
  b.box(8.4, 0.35, 0.5, 0, 5.5, 1.5, Y, { c: 0.05 }); for (let k = -5; k <= 5; k++) b.box(0.3, 0.37, 0.52, k * 0.75, 5.5, 1.5, K, { r: [0, 0, 0.5], c: 0 });
  b.box(0.8, 0.5, 0.8, 0.9, 5.1, 1.5, INK.gun, { c: 0.05 }); b.bar([0.9, 4.9, 1.5], [0.9, 3.6, 1.5], 0.05, K); b.ring(0.16, 0.05, 0.9, 3.45, 1.5, INK.pale, { n: 10, arc: 4.6 });
  return b.done();
}
/** A Scrapjaw seen from across the drum. */
export function farShipGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.box(0.6, 0.34, 2.0, 0, 0, 0, 0xaeb8c2, { c: 0.12 }); b.box(0.36, 0.2, 0.6, 0, 0.2, -0.3, INK.dark, N0); b.add(new THREE.IcosahedronGeometry(0.2, 0), 0, 0.22, 0.1, INK.cyan, { glow: 1.6 });
  for (const s of [-1, 1]) { b.bar([s * 0.24, 0, -0.8], [s * 0.46, 0, -1.2], 0.17, 0xffffff); b.bar([s * 0.46, 0, -1.15], [s * 0.28, 0, -1.6], 0.12, INK.pale); b.box(0.8, 0.08, 0.6, s * 0.7, -0.04, 0.35, 0x5f6e80, { r: [0, s * -0.5, 0], c: 0 }); b.box(0.3, 0.2, 0.6, s * 0.36, 0.1, -0.1, 0xffffff, N0); b.tube(0.13, 0.15, 0.9, s * 0.42, 0.08, 0.8, INK.gun, { n: 7 }); b.box(0.05, 0.4, 0.4, s * 0.44, 0.34, 0.8, 0xffffff, N0); }
  return b.done();
}
/** A dwarf, all beard, boots and lamp. Feet at the origin, facing -z, one unit tall. Colours: hard hat and harness, coat, beard. */
export function dwarfGeo(hat: number, coat: number, beard: number, pack: boolean): THREE.BufferGeometry {
  const b = new Build(), skin = 0xb9805a;
  for (const s of [-1, 1]) { b.box(0.2, 0.18, 0.3, s * 0.15, 0.09, -0.03, 0x2a211b, N0); b.box(0.17, 0.14, 0.18, s * 0.15, 0.23, 0, coat, N0); }
  b.box(0.58, 0.36, 0.4, 0, 0.46, 0, coat, { c: 0.08 }); b.box(0.6, 0.08, 0.42, 0, 0.33, 0, 0x3a2a1c, N0); b.box(0.1, 0.09, 0.03, 0, 0.33, -0.22, BRASS, N0); for (const s of [-1, 1]) b.box(0.08, 0.34, 0.43, s * 0.17, 0.47, 0, hat, N0);
  b.box(0.36, 0.2, 0.3, 0, 0.72, -0.02, skin, N0); b.box(0.09, 0.08, 0.1, 0, 0.71, -0.2, 0xcf8f68, N0);
  b.box(0.42, 0.24, 0.12, 0, 0.58, -0.2, beard, N0); b.box(0.28, 0.16, 0.1, 0, 0.42, -0.23, beard, N0); for (const s of [-1, 1]) b.box(0.07, 0.2, 0.08, s * 0.1, 0.33, -0.24, beard, N0);
  b.box(0.42, 0.13, 0.4, 0, 0.87, 0.0, hat, N0); b.box(0.5, 0.04, 0.5, 0, 0.81, -0.02, hat, N0); b.box(0.1, 0.08, 0.07, 0, 0.87, -0.23, 0xfff2d0, { glow: 5, c: 0 });
  if (pack) { b.box(0.44, 0.44, 0.24, 0, 0.54, 0.3, INK.gun, N0); b.tube(0.08, 0.08, 0.4, 0.14, 0.62, 0.45, BRASS, { n: 6, r: [PI / 2, 0, 0] }); b.box(0.06, 0.06, 0.03, -0.12, 0.6, 0.43, INK.green, { glow: 3, c: 0 }); }
  b.box(0.13, 0.32, 0.14, -0.36, 0.46, -0.03, coat, N0); b.box(0.13, 0.1, 0.14, -0.36, 0.28, -0.05, 0x3a2a1c, N0);
  // A little light of their own, or they vanish against the deck.
  const g = b.done(), q = g.attributes.glow; for (let k = 0; k < q.count; k++) if (!q.getX(k)) q.setX(k, 0.16); return g;
}
/** The working arm, pivoting at the shoulder: a hammer, or a welding torch. */
export function armGeo(torch: boolean): THREE.BufferGeometry {
  const b = new Build();
  b.box(0.13, 0.13, 0.34, 0, 0, -0.15, 0x8a5a34, N0); b.box(0.14, 0.14, 0.1, 0, 0, -0.34, 0x3a2a1c, N0);
  if (torch) { b.bar([0, 0.02, -0.34], [0, 0.04, -0.66], 0.05, BRASS); b.box(0.05, 0.05, 0.05, 0, 0.04, -0.68, 0x9fe8ff, { glow: 6, c: 0 }); } else { b.bar([0, 0, -0.36], [0, 0.42, -0.42], 0.05, 0x6b4526); b.box(0.14, 0.14, 0.32, 0, 0.45, -0.42, INK.steel, { c: 0.02 }); }
  return b.done();
}
/** The furnace: a house-sized iron head with its mouth open toward the pads. The rollers are separate, because they turn. */
export function furnaceGeo(): THREE.BufferGeometry {
  const b = new Build();
  for (const s of [-1, 1]) {
    b.box(3.4, 13, 12, s * 6.4, 6.5, 3, D, { c: 0.6 }); b.box(3.0, 2.2, 1.4, s * 6.4, 11, -3.4, Y, { c: 0.3 }); b.box(3.0, 1.4, 1.2, s * 6.4, 2, -3.4, Y, { c: 0.25 }); b.tube(1.25, 1.25, 1.0, s * 6.4, 7.4, -3.3, INK.gun, { n: 14 }); b.tube(1.25, 1.25, 1.0, s * 6.4, 4.0, -3.3, INK.gun, { n: 14 }); for (const y of [7.4, 4.0]) { b.ring(1.1, 0.16, s * 6.4, y, -3.9, BRASS, { n: 16 }); b.tube(0.4, 0.4, 0.4, s * 6.4, y, -3.9, INK.pale, { n: 6 }); }
    for (let k = 0; k < 4; k++) b.box(0.5, 0.35, 0.2, s * 4.95, 3 + k * 2, -3.1, 0xff6a1f, { glow: 1.4, c: 0 }); b.tube(0.9, 0.9, 12, s * 7.4, 14.5, 5 + s, 0x5c4a3c, { n: 10, r: [PI / 2, 0, 0] }); b.ring(0.95, 0.18, s * 7.4, 20.4, 5 + s, BRASS, { n: 14, r: [PI / 2, 0, 0] });
  }
  b.box(10, 3, 12, 0, 12, 3, D, { c: 0.5 }); b.box(9.6, 1.1, 1.3, 0, 11, -3.5, K, { c: 0.1 }); for (let k = -5; k <= 5; k++) b.box(0.5, 1.12, 0.1, k * 0.86, 11, -4.18, Y, { r: [0, 0, 0.5], c: 0 });
  // Upper and lower gum lines, with fixed teeth.
  for (let k = -4; k <= 4; k++) { b.add(new THREE.ConeGeometry(0.42, 1.3, 4), k * 1.05, 9.9, -2.6, INK.pale, { r: [PI, 0.7, 0] }); b.add(new THREE.ConeGeometry(0.42, 1.0, 4), k * 1.05, 1.9, -2.6, INK.pale, { r: [0, 0.7, 0] }); }
  b.box(9.6, 1.5, 5, 0, 0.7, -2, INK.gun, { c: 0.2 }); b.box(9.4, 9, 0.3, 0, 6, 2.6, 0xff5a14, { glow: 1.15, c: 0 }); b.box(6.5, 3, 0.3, 0, 5.7, 2.3, 0xffb040, { glow: 1.5, c: 0 });
  b.box(2.6, 0.25, 9, 0, 0.9, -9, INK.steel, { r: [0.1, 0, 0], c: 0 }); for (const x of [-1.3, 1.3]) b.box(0.2, 0.7, 9, x, 1.2, -9, Y, { r: [0.1, 0, 0], c: 0 });
  // Where the metal runs out.
  for (const s of [-1, 1]) { b.box(1.1, 0.2, 12, s * 3.4, 0.1, -9, 0xff7a1c, { glow: 1.5, c: 0 }); for (const q of [-0.8, 0.8]) b.box(0.4, 0.5, 12, s * 3.4 + q, 0.2, -9, INK.dark, N0); }
  return b.done();
}
/** A roller, along x. */
export function rollerGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.tube(1.05, 1.05, 9.4, 0, 0, 0, INK.gun, { n: 12, r: [0, PI / 2, 0] });
  for (let i = 0; i < 6; i++) { const x = -3.9 + i * 1.56; b.tube(1.35, 1.35, 0.7, x, 0, 0, INK.steel, { n: 10, r: [0, PI / 2, 0] }); for (let k = 0; k < 7; k++) b.at(x, 0, 0, () => b.box(0.62, 0.95, 0.5, 0, 1.6, 0.1, k % 2 ? INK.pale : INK.steel, { r: [0.5, 0, 0], c: 0.08 }), [((k + (i % 2) * 0.5) / 7) * PI * 2, 0, 0]); }
  return b.done();
}
export function palletGeo(full: boolean): THREE.BufferGeometry {
  const b = new Build(), r = rnd(12);
  b.box(2.5, 0.2, 3.4, 0, 0, 0, Y, N0); for (const s of [-1, 1]) for (const z of [-1.2, 1.2]) b.tube(0.24, 0.24, 0.24, s * 0.8, -0.2, z, K, { n: 8, r: [0, PI / 2, 0] });
  if (full) for (let k = 0; k < 13; k++) { const h = 0.3 + r() * 0.9; b.box(0.4 + r(), 0.25 + r() * 0.5, 0.5 + r() * 1.1, (r() - 0.5) * 1.5, h, (r() - 0.5) * 2.1, [INK.rust, INK.steel, INK.primer, INK.gun, INK.teal][(r() * 5) | 0], { r: [r() * 0.9, r() * 3, r() * 0.9], c: 0 }); }
  else for (const s of [-1, 1]) b.box(0.1, 0.5, 3.4, s * 1.2, 0.3, 0, 0x9c6a1c, N0);
  return b.done();
}
/** A stack of cargo, plain enough to have hundreds of. White, so that each takes its own colour. */
export function boxGeo(): THREE.BufferGeometry { const b = new Build(); b.box(1.5, 1.3, 2.4, 0, 0.65, 0, 0xffffff, N0); for (const z of [-1.1, 0, 1.1]) b.box(1.6, 1.4, 0.14, 0, 0.67, z, 0x888888, N0); b.box(0.4, 0.4, 0.04, 0.3, 0.8, -1.21, 0xffffff, { glow: 0.2, c: 0 }); return b.done(); }

/** A freighter: tug forward, spine, two rows of boxes. Nose toward -z, about 11 long. */
export function haulerGeo(): THREE.BufferGeometry {
  const b = new Build(), r = rnd(5);
  b.box(2.6, 2.0, 2.6, 0, 0.2, -4.6, Y, { c: 0.35 }); b.box(2.0, 0.5, 0.2, 0, 0.7, -5.95, INK.warm, { glow: 1.6, c: 0 }); b.box(1.6, 0.8, 1.4, 0, 1.4, -4.2, INK.gun, { c: 0.15 }); b.box(0.7, 0.7, 8, 0, 0, 0, INK.girder, N0);
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) for (const y of [-0.8, 0.75]) if (r() < 0.88) b.box(1.4, 1.35, 2.1, s * 1.1, y, -1.9 + k * 2.3, [INK.orange, INK.teal, INK.primer, INK.steel, 0x4d6fa8][(r() * 5) | 0], N0);
  b.box(3.0, 2.2, 1.6, 0, 0, 4.9, INK.gun, { c: 0.25 }); for (const s of [-1, 1]) { b.tube(0.75, 0.95, 1.2, s * 0.85, 0, 6.1, K, { n: 10, open: true }); b.add(new THREE.CircleGeometry(0.7, 10), s * 0.85, 0, 6.3, INK.amber, { glow: 3 }); b.box(0.15, 0.15, 0.15, s * 1.6, 1.1, 4.9, s < 0 ? INK.red : INK.green, { glow: 6, c: 0 }); }
  return b.done();
}
/** A lift car: a cage round four containers, big enough to park the whole crew in. */
export function carGeo(): THREE.BufferGeometry {
  const b = new Build();
  for (const x of [-2.6, 2.6]) for (const z of [-2.6, 2.6]) { b.box(4.4, 6.4, 4.4, x, 0, z, x * z > 0 ? INK.orange : INK.steel, { c: 0.15 }); b.box(0.5, 9, 0.5, x * 2, 0, z * 2, Y, N0); }
  for (const y of [-4.2, 4.2]) b.box(11.4, 1, 11.4, 0, y, 0, INK.gun, { c: 0.2 }); for (const s of [-1, 1]) b.box(0.6, 0.6, 0.6, s * 5.8, 4.9, 0, INK.red, { glow: 6, blink: 0.4, c: 0 });
  return b.done();
}

/** The outside of Anvil Reach, mouth toward -z. A drum on a spine, with docks, yards, stacks and the head of the lift. */
export function stationGeo(): THREE.BufferGeometry {
  const b = new Build(), r = rnd(404), R = YARD.r, z0 = YARD.mouth, L = YARD.back - z0, mid = z0 + L / 2, n = 24;
  b.at(0, R, 0, () => {
    // Mouth ring: a jaw of heavy blocks round the way in.
    for (let i = 0; i < n; i++) b.at(0, 0, 0, () => {
      b.box(12.6, 7, 9, 0, -R - 3.7, z0 + 1, i % 2 ? INK.gun : D, { c: 0.9 }); b.box(6, 2.4, 2, 0, -R - 3.2, z0 - 4, i % 3 ? Y : 0x5c4a3c, { c: 0.4 }); b.box(1.4, 0.5, 0.5, 0, -R - 0.4, z0 - 3.4, INK.warm, { glow: 2.4, c: 0 });
      b.box(13.6, 3, L - 6, 0, -R - 5.2, mid, i % 4 === 0 ? 0x5c4a3c : i % 2 ? INK.gun : INK.dark, { c: 0.5 }); for (let k = 0; k < 7; k++) if (r() < 0.8) b.box(3 + r() * 8, 1 + r() * 4, 5 + r() * 16, (r() - 0.5) * 4, -R - 7.4, z0 + 14 + k * 24 + r() * 6, [INK.gun, INK.dark, 0x5c4a3c, INK.steel, INK.primer][(r() * 5) | 0], { c: 0.3 });
      for (let k = 0; k < 5; k++) if (r() < 0.7) b.box(2 + r() * 3, 0.3, 0.8, (r() - 0.5) * 7, -R - 6.8, z0 + 20 + k * 32 + r() * 12, INK.warm, { glow: 1.6, c: 0 });
    }, [0, 0, (i / n) * PI * 2]);
    for (const z of [z0 + 36, z0 + 88, z0 + 140]) b.ring(R + 9, 2.2, 0, 0, z, z === z0 + 88 ? Y : INK.gun, { n: 40, m: 6 });
    // Docking arms, each a truss with a clamp and a run of lights.
    for (let k = 0; k < 5; k++) b.at(0, 0, z0 + 26 + (k % 3) * 44, () => { b.box(3, 46, 3, 0, R + 30, 0, INK.girder, { c: 0.3 }); for (let j = 0; j < 8; j++) { b.bar([-3, R + 9 + j * 5.4, 3], [3, R + 14.4 + j * 5.4, 3], 0.6, INK.ochre); b.box(0.7, 0.7, 0.7, 0, R + 10 + j * 5.4, -2, INK.amber, { glow: 3.4, c: 0 }); } b.box(17, 4, 7, 0, R + 54, 0, Y, { c: 0.6 }); b.box(14, 1, 7.4, 0, R + 51, 0, K, N0); }, [0, 0, [1.25, -1.25, 0.35, -0.5, 2.2][k]]);
    // Chimneys over the furnaces, and the slag glow under them.
    for (let k = 0; k < 6; k++) b.at(0, 0, YARD.furnace, () => { for (const x of [-7, 7]) { b.tube(3, 2.4, 26, x, R + 18, 0, 0x5c4a3c, { n: 10, r: [PI / 2, 0, 0] }); b.ring(2.6, 0.6, x, R + 31, 0, BRASS, { n: 14, r: [PI / 2, 0, 0] }); b.add(new THREE.CircleGeometry(2.2, 10), x, R + 31, 0, 0xff6a1c, { glow: 2.2, r: [-PI / 2, 0, 0] }); } }, [0, 0, (k / 6) * PI * 2 + 0.26]);
    b.add(new THREE.CylinderGeometry(R + 4, R - 12, 12, 24), 0, 0, YARD.back + 6, D, { r: [PI / 2, 0, 0] });
    b.tube(13, 13, 120, 0, 0, YARD.back + 66, INK.gun, { n: 14 }); for (let k = 0; k < 4; k++) b.box(70 - k * 10, 6, 13, 0, 0, YARD.back + 34 + k * 26, k % 2 ? 0x5c4a3c : INK.steel, { c: 1 });
  });
  // Head of the lift: a collar under the drum that the cables run out of.
  b.box(74, 12, 60, 0, -17, 10, D, { c: 2 }); b.box(80, 3, 66, 0, -13, 10, Y, { c: 0.8 }); for (const x of [-24, 0, 24]) { b.box(17, 16, 17, x, -28, 10, INK.gun, { c: 1.5 }); b.ring(10, 1.2, x, -36, 10, INK.warm, { n: 18, r: [PI / 2, 0, 0], glow: 1.2 }); }
  return b.done();
}
/** The end wall of the hangar, behind the furnaces. */
export function endGeo(): THREE.BufferGeometry {
  const b = new Build(), R = YARD.r, z = YARD.back;
  b.at(0, R, 0, () => { b.add(new THREE.CylinderGeometry(R + 1, R + 1, 1.5, 36), 0, 0, z, D, { r: [PI / 2, 0, 0] }); for (let i = 0; i < 12; i++) b.at(0, 0, 0, () => { b.box(3, 32, 2, 0, -27, z - 1.5, i % 2 ? 0x5c4a3c : INK.gun, { c: 0.4 }); b.box(0.6, 8, 0.4, 5, -25, z - 1, INK.warm, { glow: 0.8, c: 0 }); }, [0, 0, (i / 12) * PI * 2]); b.ring(11, 1.6, 0, 0, z - 2, Y, { n: 30 }); b.tube(8, 8, 3, 0, 0, z - 2, INK.dark, { n: 20 }); for (let k = 0; k < 8; k++) b.box(1.2, 15, 0.8, sin(k * PI / 4) * 0, 0, z - 4, K, { r: [0, 0, (k * PI) / 8], c: 0 }); });
  void cos; return b.done();
}
