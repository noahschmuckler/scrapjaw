/**
 * Anvil Reach: the hangar you fit out in, and the way out of it. A drum with a deck on every side: pads, crews and
 * welding all the way round, scrap riding the rails into furnaces that chew. Launching, the camera backs out ahead of
 * the ship until the whole station hangs over the planet, with its lifts and freighters going about their day.
 */
import * as THREE from 'three';
import { Ascent } from '../sim';
import { SLOTS, TUNE as T } from '../tuning';
import * as G from './geo';
import { Debris, flameGeo, flameMaterial, Glows, Planet, Sky, Sparks } from './fx';
import { Pool } from './pool';
import * as Yd from './yardgeo';
import { YARD } from './yardgeo';

const { sin, cos, min, max, PI, exp, abs } = Math;
const clamp = (x: number, a = 0, b = 1) => max(a, min(b, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const hash = (a: number, b: number) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const RD = YARD.r, FLOOR = 0.66;
const BOXES = [0xd9632a, 0x2f8f8a, 0xe0a81f, 0xa34a36, 0x4d6fa8, 0x8d8b80].map((c) => new THREE.Color(c));

/** Where the camera stands for each hardpoint: azimuth from dead ahead, elevation, distance. The last is the whole ship. */
const VIEWS: [number, number, number][] = [[0.3, 0.24, 5.6], [-0.7, 0.27, 5.6], [0.7, 0.27, 5.6], [-2.1, 0.34, 5.6], [2.1, 0.34, 5.6], [2.75, 0.32, 5.8], [0.5, 0.13, 8.2]];

interface Man { a: number; h: number; z: number; y: number; k: number; job: 'weld' | 'hammer' | 'walk' | 'stand'; ph: number; sc: number }

export class Dock {
  scene = new THREE.Scene(); planet = new Planet(900); sky = new Sky(); glows = new Glows(2600); sparks = new Sparks(900); debris = new Debris(90);
  /** Hardpoint being worked on; 6 is the whole ship. */
  slot = 6;
  /** Slot positions on screen, 0..1, for the HUD's markers. */
  marks = SLOTS.map(() => ({ x: 0, y: 0 }));
  private P: Record<string, Pool>; private live: Pool[]; private men: Man[] = []; private fog = new THREE.FogExp2(0x2a1a12, 0.0078);
  private key = new THREE.SpotLight(0xffe6c4, 260, 60, 0.6, 0.7, 1.5); private fire = new THREE.PointLight(0xff6a22, 900, 90, 1.25); private weld = new THREE.PointLight(0x9fdcff, 0, 14, 1.4); private sun: THREE.DirectionalLight; private hemi = new THREE.HemisphereLight(0xb9cbe0, 0x6b4630, 1.5); private teal = new THREE.PointLight(0x38c8d8, 320, 80, 1.3);
  private gantry: THREE.Mesh; private cables: THREE.Mesh[] = []; private routes: THREE.CatmullRomCurve3[] = [];
  private eye = new THREE.Vector3(5, 5, -9); private at = new THREE.Vector3(0, 1.4, 0); private az = 0.6; private el = 0.4; private dist = 9; private arc = 0; private arcAt = new THREE.Vector3(); private busy = 0;
  private o = new THREE.Object3D(); private m = new THREE.Matrix4(); private m2 = new THREE.Matrix4(); private v = new THREE.Vector3(); private v2 = new THREE.Vector3(); private c = new THREE.Color();
  private lanes: { a: number; dir: number }[] = [];

  constructor() {
    const S = this.scene; S.fog = this.fog;
    const yard = G.hullMaterial({ scale: 0.4, rust: 0.4, metal: 0.4, rough: 0.6 }), iron = G.hullMaterial({ scale: 0.8, rust: 0.2, metal: 0.5, rough: 0.5 }), cloth = G.hullMaterial({ scale: 0.01, rust: 0, metal: 0, rough: 0.85 }), far = G.hullMaterial({ scale: 0.11, rust: 0.35, windows: 0.5, metal: 0.4, rough: 0.65 });
    this.sun = new THREE.DirectionalLight(0xffe2bd, 0); this.planet.light.set(-0.55, 0.5, -0.67).normalize(); this.sun.position.copy(this.planet.light).multiplyScalar(200);
    this.key.position.set(3, 13, -9); this.key.target.position.set(0, 1, 0); this.fire.position.set(9, 9, 48); this.teal.position.set(-20, 16, 14);
    S.add(this.sky.mesh, this.planet.group, this.sun, this.sun.target, this.hemi, this.key, this.key.target, this.fire, this.weld, this.teal, this.glows.points, this.debris.mesh);
    const u = this.sky.m.uniforms; u.a.value.setHex(0x1c4a76); u.b.value.setHex(0x6b3a5e); u.f.value.setHex(0x0a1424);
    this.planet.group.position.set(-260, -1130, 560); this.planet.turn(0.6);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, cap: number) => { const p = new Pool(g, m, cap, false, RD, RD); S.add(p.mesh); return p; };
    const still = { bay0: add(Yd.bayGeo(0), yard, 40), bay1: add(Yd.bayGeo(1), yard, 40), pad: add(Yd.padGeo(false), yard, 50), gantry: add(Yd.gantryGeo(), yard, 50), ship: add(Yd.farShipGeo(), iron, 50), box: add(Yd.boxGeo(), yard, 260), furnace: add(Yd.furnaceGeo(), G.hullMaterial({ scale: 0.3, rust: 0.45, metal: 0.45, rough: 0.6 }), 6) };
    const hats: [number, number, number, boolean][] = [[0xf2b51d, 0x8a6a48, 0xd2622c, false], [0xe8e0c8, 0x4f7890, 0xe8d09a, false], [0xd8482f, 0x77685a, 0x4a3a32, false], [0x4dbfae, 0x6b5a48, 0xc8c2b6, true]];
    this.P = {
      man0: add(Yd.dwarfGeo(...hats[0]), cloth, 70), man1: add(Yd.dwarfGeo(...hats[1]), cloth, 70), man2: add(Yd.dwarfGeo(...hats[2]), cloth, 70), man3: add(Yd.dwarfGeo(...hats[3]), cloth, 20), hammer: add(Yd.armGeo(false), cloth, 180), torch: add(Yd.armGeo(true), cloth, 90),
      full: add(Yd.palletGeo(true), yard, 60), empty: add(Yd.palletGeo(false), yard, 60), roller: add(Yd.rollerGeo(), iron, 12), lump: add(new G.Build().box(1.1, 0.5, 0.8, 0, 0, 0, 0xffffff, { c: 0 }).bar([-0.5, 0, 0], [0.9, 0.5, 0.3], 0.2, 0xaaaaaa).done(), yard, 120),
      hauler: add(Yd.haulerGeo(), G.hullMaterial({ scale: 0.8, rust: 0.3, metal: 0.4 }), 20), car: add(Yd.carGeo(), yard, 24), flame: add(flameGeo(), flameMaterial(), 60),
    };
    this.live = Object.values(this.P);
    // Lay the drum out: pads every thirty degrees, rails between them, furnaces at the far end.
    YARD.rows.forEach((z, j) => { for (let k = 0; k < 12; k++) {
      const a = (k / 12) * PI * 2, mine = k === 0 && z === 0, q = hash(k, j + 3), c = [new THREE.Color(0xf2b51d), new THREE.Color(0xd9632a), new THREE.Color(0x3f9a92), new THREE.Color(0xc4c2b8)][(q * 4) | 0];
      ((k + j) % 2 ? still.bay0 : still.bay1).wall(a, 0, z, 1, 1, 1); if (mine) continue;
      still.pad.wall(a, 0, z, 1, 1, 1); still.gantry.wall(a, 0, z, 1, 1, 1); if (q > 0.22) still.ship.wall(a, 1.45, z, 1.15, 1.15, 1.15, c.r, c.g, c.b);
      const near = min(abs(a), PI * 2 - a) < 1.2, crew = near ? 5 : 2;
      for (let i = 0; i < crew; i++) { const w = hash(k * 9 + i, j), r = 2.4 + w * 2.4, th = hash(i, k * 7 + j) * PI * 2; this.men.push({ a: a + (sin(th) * r) / RD, h: FLOOR, z: z + cos(th) * r, y: th + PI, k: (w * 3) | 0, job: i === 0 && q > 0.22 ? 'weld' : (['hammer', 'walk', 'stand'] as const)[(w * 17 | 0) % 3], ph: w * 40, sc: 0.62 }); }
      for (let i = 0; i < 5; i++) { const w = hash(k * 5 + i, j + 40), col = BOXES[(w * 6) | 0]; still.box.wall(a + (i < 3 ? -1 : 1) * (0.135 + (i % 3) * 0.001), 0.2 + (i % 3 === 2 ? 1.45 : 0), z + 9 + (i % 3) * 2.7 - (i % 3 === 2 ? 4 : 0) + w, 1, 1, 1, col.r, col.g, col.b); }
    } });
    for (let k = 0; k < 12; k++) still.bay0.wall((k / 12) * PI * 2, 0, 71.5, 1, 1, 1);
    for (let k = 0; k < 12; k++) this.lanes.push({ a: PI / 12 + (k / 12) * PI * 2, dir: k % 2 });
    for (let k = 0; k < 6; k++) still.furnace.wall(PI / 12 + (k / 6) * PI * 2, 0, YARD.furnace, 1, 1, 1);
    for (const p of Object.values(still)) p.end();
    const mine = new THREE.Mesh(Yd.padGeo(true), G.hullMaterial({ scale: 1.1, rust: 0.3, metal: 0.45, rough: 0.55 })); this.gantry = new THREE.Mesh(Yd.gantryGeo(), mine.material); S.add(mine, this.gantry, new THREE.Mesh(Yd.endGeo(), yard), new THREE.Mesh(Yd.stationGeo(), far));
    // Your own pad: two welders who follow the work, a foreman, and the deep crew back from prepping the next hulk.
    const man = (x: number, z: number, y: number, k: number, job: Man['job'], sc = 0.7) => this.men.push({ a: x / RD, h: FLOOR, z, y, k, job, ph: x * 3 + z, sc });
    man(-1.7, -0.6, -1.2, 0, 'weld'); man(1.9, 0.9, 1.4, 2, 'weld'); man(-2.6, -2.2, -2.4, 1, 'stand'); man(2.5, -2.6, 2.2, 1, 'walk'); man(2.4, 2.4, 2.6, 0, 'hammer'); man(-3.1, 1.0, 1.7, 2, 'hammer');
    for (let k = 0; k < 4; k++) man(-6.6 + (k % 2) * 0.9, -3.4 + (k >> 1) * 1.0, k % 2 ? 1.4 : -1.4, 3, k === 1 ? 'walk' : 'stand', 0.76);
    // Riggers on the lip of the mouth and out on the hull.
    for (let k = 0; k < 14; k++) this.men.push({ a: (k / 14) * PI * 2 + 0.2, h: k % 2 ? 0.6 : -10, z: YARD.mouth - 3 + (k % 2 ? 0 : 30 + (k % 3) * 20), y: hash(k, 2) * 6, k: k % 3, job: 'weld', ph: k * 3.1, sc: 1.5 });
    const cg = new THREE.CylinderGeometry(0.7, 0.7, 760, 6); cg.translate(0, -416, 0); for (const x of [-24, 0, 24]) for (const s of [-1, 1]) { const c = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: 0x46505c, fog: false })); c.position.set(x + s * 6.2, 0, 10); this.cables.push(c); S.add(c); }
    // Freighter runs: from an arm, out past the mouth, down to the planet, and up again on the other side.
    for (let k = 0; k < 7; k++) { const s = k % 2 ? 1 : -1, x = s * (95 + (k % 3) * 16), y = RD + 24 - k * 7, z = YARD.mouth + 26 + (k % 3) * 44; this.routes.push(new THREE.CatmullRomCurve3([new THREE.Vector3(x, y, z), new THREE.Vector3(x + s * 30, y + 6, z - 40), new THREE.Vector3(x + s * 130, y - 40, z - 130), new THREE.Vector3(x + s * 190, -230, 60), new THREE.Vector3(x + s * 100, -420, 260), new THREE.Vector3(x + s * 60, -200, 200), new THREE.Vector3(x + s * 70, y - 30, z + 60)], true)); }
  }

  /** The yard did something at a hardpoint: throw sparks over it. */
  worked(ship: THREE.Object3D): void { const s = SLOTS[this.slot], p = this.v.set(s?.x ?? 0, 0.15, -(s?.y ?? 0)); ship.localToWorld(p); this.arcAt.copy(p); this.arc = 1; this.busy = 1.1; this.sparks.emit(p.x, p.y, p.z, 60, 6, 0.8, 0.09, this.c.setHex(0xffc060), 2.4, { fall: 0, drag: 1.4 }); }
  arrive(): void { this.dist = 15; this.az = 1.5; this.el = 0.62; this.slot = 6; }

  /** Pose the ship, move everything, and place the camera. out: frames since the launch, or -1 while parked. */
  update(a: Ascent, ship: THREE.Group, cam: THREE.PerspectiveCamera, t: number, dt: number, out: number, view: { w: number; h: number; k: number; px: number }): void {
    const E = T.round.exit, go = out >= 0, P = this.P, GL = this.glows, tall = view.h > view.w, o = this.o; void a;
    // ---- the ship
    // Up off the cradle, down the middle of the drum, out of the mouth, then climbing right past the lens.
    const last = tall ? { x: 112, y: 96, z: -470 } : { x: 190, y: 84, z: -390 };
    const path = (f: number, p: THREE.Vector3) => { const run = clamp((f - 55) / (E - 74), 0, 1.15), s = smooth(190, 280, f); return p.set((last.x - 5) * s, 1.62 + smooth(8, 70, f) * 3.4 + smooth(70, 190, f) * 20 + (last.y - 28) * s, -(run ** 2.3) * (tall ? 500 : 420)); };
    ship.position.set(0, 1.62, 0); ship.rotation.set(0, 0, 0); if (go) { path(out, ship.position); const nx = path(out + 2, this.v2).sub(ship.position); if (out > 66) { ship.rotation.set(0, 0, 0); ship.up.set(0, 1, 0); ship.lookAt(ship.position.x - nx.x, ship.position.y - nx.y, ship.position.z - nx.z); ship.rotateZ(-smooth(190, 260, out) * 0.7 + sin(out * 0.03) * 0.08); } }
    const z = ship.position.z, y = go ? 1.62 + smooth(8, 70, out) * 3.4 + smooth(70, 190, out) * 20 : 1.62; ship.scale.setScalar(1.05); ship.visible = true; ship.updateMatrixWorld();
    this.gantry.position.z = go ? smooth(0, 45, out) * 3.4 : 0; this.gantry.scale.set(1 + (go ? smooth(0, 45, out) * 0.35 : 0), 1, 1);

    // ---- the camera
    const V = VIEWS[this.slot], w = 1 - exp(-dt * 4.2), far = tall ? 1.18 : 0.94; let da = V[0] + sin(t * 0.21) * (this.slot === 6 ? 0.3 : 0.1) - this.az; da = Math.atan2(sin(da), cos(da)); this.az += da * w; this.el += (V[1] - this.el) * w; this.dist += (V[2] * far - this.dist) * w;
    const park = this.v.set(sin(this.az) * cos(this.el), sin(this.el), -cos(this.az) * cos(this.el)).multiplyScalar(this.dist); let fov = tall ? 50 : 40, slide = 1;
    this.eye.copy(park).add(this.v2.set(0, 1.5, 0)); this.at.set(0, this.slot === 6 ? 2.1 : 1.62, 0);
    if (go) {
      // Back away down the drum ahead of the ship; past the mouth, swing out and up until the station is all in frame.
      const q = smooth(0, 60, out), lead = mix(8, 15, smooth(40, 170, out)); this.v.set(mix(2.6, 0, smooth(60, 150, out)), y + mix(2.2, -1.6, smooth(40, 150, out)), z - lead); this.eye.lerp(this.v, q); this.at.lerp(this.v2.set(0, y + 0.4, z), q);
      const s = smooth(165, 262, out); this.v.set(last.x, last.y, last.z); this.eye.lerp(this.v, s); this.at.lerp(this.v2.set(tall ? 0 : 10, tall ? 0 : 12, -30), s * 0.96); fov = mix(fov, tall ? 62 : 50, q); slide = 1 - q;
    }
    const jolt = go ? smooth(20, 60, out) * (1 - smooth(100, 170, out)) * 0.05 : 0; cam.position.copy(this.eye); cam.position.y = max(cam.position.y, 1.0) + sin(t * 61) * jolt; cam.position.x += sin(t * 53) * jolt;
    cam.up.set(0, 1, 0); cam.fov = fov; if (tall) cam.setViewOffset(view.w, view.h, 0, view.h * 0.2 * slide, view.w, view.h); else cam.setViewOffset(view.w, view.h, view.w * 0.19 * slide, 0, view.w, view.h);
    cam.lookAt(this.at); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.sky.mesh.position.copy(cam.position);
    const open = smooth(YARD.mouth + 60, YARD.mouth - 60, cam.position.z); this.fog.density = mix(0.0078, 0.0002, open); this.fog.color.setHex(0x2a1a12).lerp(this.c.setHex(0x0a1424), open); this.sun.intensity = 2.8 * open; this.hemi.intensity = mix(1.9, 0.7, open);
    const eye = this.v.set(0, 0, 0).applyMatrix4(ship.matrixWorld).applyMatrix4(cam.matrixWorldInverse); G.CUT.value.set(eye.x, eye.y, eye.z, go ? 0 : 1.7);
    SLOTS.forEach((s, k) => { const p = this.v.set(s.x, 0.12, -s.y).applyMatrix4(ship.matrixWorld).project(cam); this.marks[k].x = p.x * 0.5 + 0.5; this.marks[k].y = 0.5 - p.y * 0.5; });

    // ---- the yard at work
    GL.begin((view.h * view.px) / (2 * Math.tan((cam.fov * PI) / 360)), 1.4 * view.px, this.fog.density); for (const p of this.live) p.begin();
    for (const M of this.men) {
      if (go && open > 0.9 && M.sc < 1) continue;
      const walk = M.job === 'walk', stride = walk ? sin(t * 0.32 + M.ph) : 0, A = M.a + (stride * 1.5 * cos(M.y)) / RD, zz = M.z + stride * 1.5 * sin(M.y), face = walk ? (cos(t * 0.32 + M.ph) > 0 ? -M.y - PI / 2 : -M.y + PI / 2) : M.y, bob = walk ? abs(sin(t * 7 + M.ph)) * 0.05 : sin(t * 1.7 + M.ph) * 0.012, h = M.h + bob;
      o.position.set((RD - h) * sin(A), RD - (RD - h) * cos(A), zz); o.rotation.set(0, 0, 0); o.rotateZ(A); o.rotateY(face); if (walk) o.rotateZ(sin(t * 7 + M.ph) * 0.09); o.scale.setScalar(M.sc); o.updateMatrix(); [P.man0, P.man1, P.man2, P.man3][M.k].put(o.matrix);
      const beat = (t * 1.6 + M.ph) % 1, swing = M.job === 'hammer' ? (beat < 0.7 ? smooth(0, 0.7, beat) * 1.5 : 1.5 * (1 - (beat - 0.7) / 0.12)) : M.job === 'weld' ? 0.12 + sin(t * 2 + M.ph) * 0.08 : walk ? sin(t * 7 + M.ph) * 0.5 - 0.9 : -0.9;
      this.m.makeRotationX(clamp(swing, -1.1, 1.5)); this.m.setPosition(0.36, 0.56, -0.02); this.m2.multiplyMatrices(o.matrix, this.m); (M.job === 'weld' ? P.torch : P.hammer).put(this.m2);
      if (M.job === 'weld') {
        // Arcs strike and stop: never a steady light.
        const on = sin(t * 0.9 + M.ph * 5) + sin(t * 2.3 + M.ph) > 0.2; if (!on) continue; const p = this.v.set(0, 0.04, -0.72).applyMatrix4(this.m2), f = 0.4 + Math.random() * 0.8, big = M.sc > 1 ? 7 : 1; GL.add(p.x, p.y, p.z, 0.8 * big * f, 0.3 * f, 0.55 * f, 0.85 * f); GL.add(p.x, p.y, p.z, 0.12 * big, 2.6, 2.8, 3);
        if (Math.random() < (abs(M.a) < 0.2 ? 0.5 : 0.16)) this.sparks.emit(p.x, p.y, p.z, 2, 2.4 * M.sc * (M.sc > 1 ? 4 : 1), 0.6, 0.06 * (M.sc > 1 ? 9 : 1), this.c.setHex(0xffb850), 2, { fall: 0, drag: 0.8 });
      } else if (M.job === 'hammer' && beat > 0.8 && beat < 0.85 && abs(M.a) < 0.7) { const p = this.v.set(0, 0.2, -0.8).applyMatrix4(o.matrix); this.sparks.emit(p.x, p.y, p.z, 2, 2, 0.3, 0.05, this.c.setHex(0xffb850), 2, { fall: 0 }); }
    }
    // Sparks fall toward the deck, which is not something the shaft's own sparks know how to do.
    for (const s of this.sparks.list) { const dx = s.x, dy = s.y - RD, l = Math.hypot(dx, dy) || 1; if (s.z > YARD.mouth) { s.vx += (dx / l) * 9 * dt; s.vy += (dy / l) * 9 * dt; } }
    for (const L of this.lanes) for (let k = 0; k < 4; k++) {
      // Loaded pallets ride down to the furnace; empties come back on the other rails.
      const span = 126, s = (((t * 5.2 + k * (span / 4) + L.a * 30) % span) + span) % span, zz = L.dir ? 48 - s : -78 + s; (L.dir ? P.empty : P.full).wall(L.a, 2.0, zz, 1, 1, 1);
    }
    for (let k = 0; k < 6; k++) {
      const A = PI / 12 + (k / 6) * PI * 2, ph = (((t * 5.2 + (PI / 12 + (k / 6) * PI * 2) * 30) % 31.5) + 31.5) % 31.5 / 31.5, gulp = 1 - smooth(0, 0.35, ph);
      for (const s of [0, 1]) { o.position.set((RD - (s ? 8.0 : 3.8)) * sin(A), RD - (RD - (s ? 8.0 : 3.8)) * cos(A), YARD.furnace - 0.7); o.rotation.set(0, 0, 0); o.rotateZ(A); o.rotateX((s ? 1 : -1) * (t * 1.5 + s * 0.3)); o.scale.setScalar(1); o.updateMatrix(); P.roller.put(o.matrix); }
      // The load tips, and goes in between the teeth.
      for (let i = 0; i < 9; i++) { const q = ph * 2.6 - hash(i, k) * 0.7; if (q <= 0 || q >= 1) continue; const h = 2.6 + sin(q * PI) * 3 + q * 3, x = (hash(i, 5) - 0.5) * 3 * (1 + q); o.position.set((RD - h) * sin(A) + cos(A) * x, RD - (RD - h) * cos(A) + sin(A) * x, mix(49, YARD.furnace, q)); o.rotation.set(q * 6 + i, q * 4, i); o.scale.setScalar(1.1 - smooth(0.85, 1, q)); o.updateMatrix(); const c = BOXES[i % 6]; P.lump.put(o.matrix, c.r * 0.7, c.g * 0.6, c.b * 0.6); }
      const p = this.v.set((RD - 5.8) * sin(A), RD - (RD - 5.8) * cos(A), YARD.furnace - 3); GL.add(p.x, p.y, p.z, 19 + gulp * 6 + sin(t * 9 + k), 0.1 + gulp * 0.1, 0.032 + gulp * 0.03, 0.006); if (!go && gulp > 0.1 && Math.random() < 0.7) this.sparks.emit(p.x, p.y, p.z, 3, 9, 1.0, 0.34, this.c.setHex(0xff8a2a), 2, { vz: -7, fall: 0, drag: 0.7 });
      if (k === 0) this.fire.intensity = 330 + gulp * 330 + sin(t * 23) * 25;
    }
    // Traffic: three haulers inside the drum, the rest outside; lifts on their cables.
    for (let k = 0; k < 2; k++) { const s = ((t * 9 + k * 130) % 260) - 130; if (go && s < -40) continue; o.position.set(sin(k * 2.4) * 12, RD + 9 + cos(k * 2.4) * 6, k ? -s * 0.6 : s * 0.6); o.rotation.set(0, k ? 0 : PI, sin(t * 0.2) * 0.1); o.scale.setScalar(0.75); o.updateMatrix(); P.hauler.put(o.matrix); }
    if (open > 0.02) {
      this.routes.forEach((r, k) => {
        // Each run rests at its dock before it goes again.
        const f = (t * 0.035 + k / 7) % 1, q = clamp((f - 0.14) / 0.86), p = r.getPointAt(q % 1, this.v), d = r.getTangentAt(q % 1, this.v2); o.position.copy(p); o.up.set(0, 1, 0); o.rotation.set(0, 0, 0); o.lookAt(p.x - d.x, p.y - d.y, p.z - d.z); o.scale.setScalar(2.1); o.rotateY(PI); o.rotateY(PI); o.updateMatrix(); P.hauler.put(o.matrix); const e = this.v.set(0, 0, 7).applyMatrix4(o.matrix); GL.add(e.x, e.y, e.z, q > 0 ? 9 : 4, 1.5, 0.75, 0.25);
        this.m.makeScale(2, 2, q > 0 ? 9 : 0.1); this.m.setPosition(0, 0, 6.6); if (q > 0) P.flame.put(this.m2.multiplyMatrices(o.matrix, this.m), 1.0, 0.5, 0.16);
      });
      for (let k = 0; k < 6; k++) for (let i = 0; i < 3; i++) { const x = [-24, 0, 24][(k / 2) | 0] + (k % 2 ? 6.2 : -6.2), s = (((t * 26 + i * 250 + k * 71) % 750) + 750) % 750, yy = k % 2 ? -42 - s : -42 - (750 - s); o.position.set(x, yy, 10); o.rotation.set(0, 0, 0); o.scale.setScalar(0.92); o.updateMatrix(); P.car.put(o.matrix); GL.add(x, yy + 6, 10, 5, 1.6, 0.4, 0.25); }
      for (let k = 0; k < 24; k++) { const A = (k / 24) * PI * 2, on = 0.35 + 0.65 * max(0, sin(t * 4 - k * 0.52)); GL.add(sin(A) * (RD + 1), RD - cos(A) * (RD + 1), YARD.mouth - 5, 6, 1.5 * on, 0.95 * on, 0.35 * on); }
    }
    // The bench work at your own ship: the arc sits on whichever hardpoint is chosen.
    this.busy = max(0, this.busy - dt); this.arc = max(0, this.arc - dt * 1.3);
    if (!go) {
      const s = SLOTS[this.slot] ?? { x: -0.5, y: -0.2 }, on = this.busy > 0 || sin(t * 1.1) + sin(t * 2.7) > 0.7, p = this.v.set(s.x * 1.05, 0.14, -s.y).applyMatrix4(ship.matrixWorld); if (this.arc <= 0) this.arcAt.copy(p);
      if (on) { const f = 0.5 + Math.random() * 0.7 + this.arc; GL.add(this.arcAt.x, this.arcAt.y, this.arcAt.z, 0.5 * f, 0.22 * f, 0.4 * f, 0.65 * f); GL.add(this.arcAt.x, this.arcAt.y, this.arcAt.z, 0.09, 2.4, 2.6, 3); this.weld.position.copy(this.arcAt).add(this.v2.set(0, 0.5, -0.3)); this.weld.intensity = 3.2 * f; if (Math.random() < 0.55 + this.busy) this.sparks.emit(this.arcAt.x, this.arcAt.y, this.arcAt.z, 2, 2.6, 0.55, 0.05, this.c.setHex(0xffb850), 2.4, { fall: 0, drag: 0.7 }); } else this.weld.intensity = 0;
    } else {
      this.weld.intensity = 0; const push = smooth(6, 40, out) * 1.1 + smooth(60, 110, out) * 1.6;
      for (const [x, yy, zz, w2] of [[-0.42, 0.1, 1.12, 0.34], [0.42, 0.1, 1.12, 0.34], [0, 0.02, 0.98, 0.42]]) { this.m.makeScale(w2, w2, max(0.01, push * w2 * (4 + Math.random()))); this.m.setPosition(x, yy, zz); P.flame.put(this.m2.multiplyMatrices(ship.matrixWorld, this.m), 1.3, 0.62, 0.18); }
      const p = this.v.set(0, 0, 1.2).applyMatrix4(ship.matrixWorld); GL.add(p.x, p.y, p.z, 1.5 + push + open * 7, 0.8, 0.4, 0.12); if (out > 8 && out < 70 && Math.random() < 0.8) this.sparks.emit(0, 0.9, 0.6, 3, 5, 0.6, 0.09, this.c.setHex(0xffb060), 1.6, { fall: 0 });
    }
    this.sparks.step(dt, GL); GL.end(); for (const p of this.live) p.end();
    this.key.intensity = go ? mix(260, 90, smooth(60, 140, out)) : 260; this.key.target.updateMatrixWorld();
  }
}
