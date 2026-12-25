/** ASCENT's scene. Reads the sim, never writes it. World: the shaft runs along z, up is -z, z = -altitude. */
import * as THREE from 'three';
import { Ascent, du, Ev, HP, Island, Mat, N, R, ROWS, Slab } from '../sim';
import { GRAFTS, SLOTS, TUNE as T } from '../tuning';
import * as G from './geo';
import { beamMesh, Debris, flameGeo, flameMaterial, Glows, Lanes, markMaterial, Planet, Shield, Sky, Sparks } from './fx';
import { Dock } from './dock';
import { Pool } from './pool';
import { Post } from './post';

const { sin, cos, min, max, abs, exp, PI } = Math;
const clamp = (x: number, a = 0, b = 1) => max(a, min(b, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ang = (u: number) => (u / N) * PI * 2;
const hash = (a: number, b: number) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Each stretch of the graveyard has its own light: two nebula colours, the murk between hulks, and the lane grid. */
const SKIES = [
  { a: 0x1c5a86, b: 0x6b2f6e, fog: 0x0d1f33, tint: 0x5ef2ff }, { a: 0x8a3a1c, b: 0x3a2560, fog: 0x29140f, tint: 0xffa04d },
  { a: 0x4a1f7a, b: 0x9c2a56, fog: 0x1c0d2c, tint: 0xd07bff }, { a: 0x1a6b52, b: 0x23466e, fog: 0x0a221f, tint: 0x6dffb0 },
  { a: 0x8c7440, b: 0x7a2a2a, fog: 0x261c10, tint: 0xffe08a }, { a: 0x3b4a78, b: 0x7c8fb0, fog: 0x151b2b, tint: 0xb9d4ff },
];
const CRATES = [0xd9632a, 0x2f8f8a, 0xe0a81f, 0xa34a36, 0x4d6fa8, 0xb9b4a4].map((c) => new THREE.Color(c));

export interface ViewOpts { touch: boolean; gentle: boolean }
/** Are the n columns of a bulwark starting at k still all there? */
const whole = (a: Ascent, I: Island, k: number, n: number): boolean => { for (let j = k; j < k + n; j++) for (let r = 0; r < 3; r++) if (I.row + r >= a.rows[0] && a.at(I.c + j, I.row + r) !== Mat.Bulwark) return false; return true; };

export class View {
  gl: THREE.WebGLRenderer; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(80, 1, 0.25, 2600); post: Post;
  /** 0 lean, 1 standard, 2 everything. */
  tier: number;
  /** The hangar. Shares the ship, the camera and the lens with the shaft. */
  dock = new Dock();
  cut = G.CUT;
  shield = new Shield(); lanes = new Lanes(); sky = new Sky(); planet = new Planet(420); sparks = new Sparks(); debris = new Debris(); glows = new Glows();
  trauma = 0;
  private w = 1; private h = 1;
  private fog = new THREE.FogExp2(0x0d1f33, 0.0155);
  private hemi = new THREE.HemisphereLight(0x93a9bd, 0x33303c, 1.45); private sun = new THREE.DirectionalLight(0xffe2bd, 2.6);
  private spots: THREE.SpotLight[] = []; private beams = [beamMesh(), beamMesh()]; private flash = new THREE.PointLight(0xffffff, 0, 26, 1.2); private glow = new THREE.PointLight(0x5ef2ff, 0, 16, 1.1);
  private hull = G.hullMaterial({ scale: 1, rust: 0.45, metal: 0.4, rough: 0.58 }); private iron = G.hullMaterial({ scale: 0.75, rust: 0.12, metal: 0.62, rough: 0.42 }); private dead = G.hullMaterial({ scale: 0.42, rust: 0.75, windows: 0.3, metal: 0.35, rough: 0.7 });
  private P: Record<string, Pool>;
  /** Standing wreckage keeps its instances until the grid changes; the rest is refilled every frame. */
  private still: Pool[]; private live: Pool[];
  private ship = new THREE.Group(); private body: THREE.Mesh; private mounts: THREE.Mesh[] = []; private graftGeos: Record<string, THREE.BufferGeometry> = {};
  private hulks: THREE.Mesh[] = []; private far: THREE.Mesh[] = []; private gate: THREE.Mesh; private hulkGeos: THREE.BufferGeometry[];
  private queen = new THREE.Group(); private qWings: THREE.Mesh[] = [];
  private stamp = -1; private hot = new Map<number, number>(); private roosts = new Map<number, { u: number; v: number; a: number }>();
  private roll = 0; private camY = 0; private kick = 0; private punch = 0; private shock = { v: 0, r: 99, a: 0 }; private bank = 0; private pitch = 0; private hurt = 0; private white = 1; private dark = 0; private spinT = 0; private deadT = 0;
  private flashA = 0; private tint = new THREE.Color(); private sk = SKIES[0]; private flight = -1;
  private tmp = new THREE.Object3D(); private mb = new THREE.Matrix4(); private m1 = new THREE.Matrix4(); private m2 = new THREE.Matrix4(); private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3(); private look = new THREE.Vector3();
  /** Where the ship is on screen, 0..1, for the HUD's cooldown arc. */
  at = { x: 0.5, y: 0.7, r: 0.1 };

  constructor(canvas: HTMLCanvasElement, private o: ViewOpts) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
    this.gl.toneMapping = THREE.NoToneMapping; this.gl.outputColorSpace = THREE.LinearSRGBColorSpace; this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.tier = o.touch ? 1 : 2;
    const S = this.scene; S.fog = this.fog;
    this.hemi.position.set(0, 0, 1); this.sun.position.copy(this.planet.light).multiplyScalar(50);
    S.add(this.sky.mesh, this.planet.group, this.hemi, this.sun, this.sun.target, this.flash, this.glow, this.lanes.mesh, this.shield.group, this.debris.mesh, this.glows.points, ...this.beams);
    for (let k = 0; k < 2; k++) { const s = new THREE.SpotLight(0xffe9c4, 420, 70, 0.17, 0.55, 1.15); s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -0.002; s.shadow.normalBias = 0.12; s.shadow.camera.near = 1; this.spots.push(s); S.add(s, s.target); }
    const add = (g: THREE.BufferGeometry, m: THREE.Material, cap: number, sh = false) => { const p = new Pool(g, m, cap, sh); S.add(p.mesh); return p; };
    const basic = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }), H = this.hull;
    this.P = {
      girder0: add(G.girderGeo(0), H, 700, true), girder1: add(G.girderGeo(1), H, 700, true), plate0: add(G.plateGeo(0), H, 500, true), plate1: add(G.plateGeo(1), H, 500, true), plate2: add(G.plateGeo(2), H, 500, true),
      window: add(G.windowGeo(), H, 260, true), crate: add(G.crateGeo(), H, 260, true), tank: add(G.tankGeo(), H, 260, true), fill: add(G.fillGeo(), H, 1100, true), block: add(G.blockGeo(), this.iron, 420, true),
      bulwark: add(G.bulwarkGeo(), this.iron, 60, true), shoulderL: add(G.shoulderGeo(-1), this.iron, 24, true), shoulderR: add(G.shoulderGeo(1), this.iron, 24, true), engine: add(G.engineGeo(), this.iron, 60), roost: add(G.roostGeo(), G.hullMaterial({ scale: 0.9, rust: 0.8, metal: 0.35, rough: 0.7 }), 40),
      moth: add(G.mothBodyGeo(false), H, 60), wingL: add(G.mothWingGeo(-1, false), H, 60), wingR: add(G.mothWingGeo(1, false), H, 60), luna: add(G.mothBodyGeo(true), H, 16), lunaL: add(G.mothWingGeo(-1, true), H, 16), lunaR: add(G.mothWingGeo(1, true), H, 16),
      flame: add(flameGeo(), flameMaterial(), 140), ray: add(beamGeo(), flameMaterial(true), 40),
      bolt: add(new THREE.BoxGeometry(1, 1, 1), basic, 260), scrap: add(scrapGeo(), H, 100), cell: add(cellGeo(), H, 100), shot: add(new THREE.PlaneGeometry(1, 1), markMaterial(), 270),
    };
    this.P.shot.mesh.renderOrder = 8;
    const K = this.P; this.still = [K.girder0, K.girder1, K.plate0, K.plate1, K.plate2, K.window, K.crate, K.tank, K.fill, K.block]; this.live = Object.values(K).filter((p) => !this.still.includes(p));
    this.body = new THREE.Mesh(G.shipGeo(), G.hullMaterial({ whole: true, scale: 2.6, rust: 0.18, metal: 0.5, rough: 0.42 })); this.ship.add(this.body); S.add(this.ship);
    for (const id of Object.keys(GRAFTS)) this.graftGeos[id] = G.graftGeo(id);
    const gm = G.hullMaterial({ whole: true, scale: 3, rust: 0.2, metal: 0.55, rough: 0.4 });
    SLOTS.forEach(() => { const m = new THREE.Mesh(this.graftGeos.vulcan, gm); m.visible = false; this.mounts.push(m); this.ship.add(m); });
    this.dead.color.setHex(0x8b93a6); this.hulkGeos = [0, 1, 2, 3, 4, 5].map((k) => G.hulkGeo(k));
    for (let k = 0; k < 11; k++) { const m = new THREE.Mesh(this.hulkGeos[k % 6], this.dead); this.hulks.push(m); S.add(m); }
    for (let k = 0; k < 6; k++) { const m = new THREE.Mesh(this.hulkGeos[(k * 5 + 1) % 6], this.dead); this.far.push(m); S.add(m); }
    this.gate = new THREE.Mesh(G.gateGeo(R), this.iron); S.add(this.gate);
    const qm = G.hullMaterial({ scale: 0.8, rust: 0.4, metal: 0.4, rough: 0.55 }); this.queen.add(new THREE.Mesh(G.queenGeo(), qm));
    for (const s of [-1, 1]) { const w = new THREE.Mesh(G.mothWingGeo(s, false), qm); w.scale.setScalar(3.1); w.position.set(s * 0.9, 0.4, 0); this.qWings.push(w); this.queen.add(w); }
    this.queen.visible = false; S.add(this.queen);
    this.post = new Post(this.gl, S, this.cam);
    this.applyTier();
  }

  resize(w: number, h: number): void { this.w = w; this.h = h; const r = [1, 1.4, 2][this.tier], ratio = min(window.devicePixelRatio || 1, r); this.gl.setPixelRatio(ratio); this.gl.setSize(w, h, false); this.post.resize(w, h, ratio, true); this.cam.aspect = w / h; }
  applyTier(): void { const sh = this.tier >= 2; this.gl.shadowMap.enabled = sh; this.spots[0].castShadow = sh; for (const S of [this.scene, this.dock.scene]) S.traverse((x) => { const m = (x as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; }); this.resize(this.w, this.h); }
  dispose(): void { for (const S of [this.scene, this.dock.scene]) S.traverse((x) => { const m = x as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); }); this.gl.dispose(); this.gl.forceContextLoss(); }

  /** World position of (lane, altitude, height in from the wall). */
  pos(u: number, v: number, h: number, out = this.v1): THREE.Vector3 { const a = ang(u); return out.set((R - h) * sin(a), -(R - h) * cos(a), -v); }

  // ------------------------------------------------------------------ events

  events(a: Ascent, list: Ev[]): void {
    const S = this.sparks, D = this.debris, C = (h: number) => this.tint.setHex(h), s = a.ship, p = new THREE.Vector3(), g = this.o.gentle ? 0.4 : 1;
    for (const e of list) {
      if ('u' in e) this.pos(e.u, e.v, 'h' in e ? min(e.h, 2.6) - 0.3 : 1, p);
      if (e.t === 'break') {
        const col = [0, G.INK.girder, G.INK.steel, G.INK.pale, G.INK.orange, G.INK.orange, G.INK.gun][e.mat];
        D.emit(p.x, p.y, p.z, e.big ? 3 : 2, e.big ? 9 : 4, 0.42, C(col), e.big ? 0.9 : 0.35, e.big ? -s.dashV * 0.3 : 0);
        S.emit(p.x, p.y, p.z, e.big ? 9 : 5, e.big ? 15 : 7, 0.45, 0.2, C(e.mat === Mat.Window ? 0xbfe8ff : 0xffb24d), 1.6);
        if (e.big) this.trauma = min(1, this.trauma + 0.05);
      } else if (e.t === 'chip') { S.emit(p.x, p.y, p.z, 2, 6, 0.25, 0.13, C(0xffc873), 1.3); this.hot.set(a.idx(Math.floor(e.u), Math.floor(e.v)), 1); }
      else if (e.t === 'clang') S.emit(p.x, p.y, p.z + 0.5, 3, 9, 0.2, 0.12, C(0xe8f4ff), 1.6);
      else if (e.t === 'engineHit') S.emit(p.x, p.y, p.z + 0.6, 3, 8, 0.3, 0.16, C(G.INK.cyan), 1.8);
      else if (e.t === 'blast') { S.emit(p.x, p.y, p.z, 26, 6 * e.r, 0.6, 0.42, C(0xff8a2e), 2.2); S.emit(p.x, p.y, p.z, 5, 2 * e.r, 0.5, 1.9, C(0xff6a1c), 0.9, { fall: 2 }); this.boom(p, 0xff8a3a, 60); this.trauma = min(1, this.trauma + 0.16); }
      else if (e.t === 'smash') { this.shield.fire(); this.kick = 1 * g; this.punch = 1 * g; this.shock = { v: e.v, r: 0, a: 1.5 + e.charge }; this.trauma = min(1, this.trauma + 0.3); this.boom(p, e.charge > 0.9 ? 0xffb060 : 0x8ff6ff, 70); S.emit(p.x, p.y, p.z, 34, 20, 0.35, 0.22, C(0x9ff8ff), 2.4, { fall: 0 }); }
      else if (e.t === 'smashEnd') S.emit(p.x, p.y, p.z, 26, 11, 0.35, 0.16, C(0x5aa8ff), 1.6, { fall: 3 });
      else if (e.t === 'bounce') { this.trauma = 1; this.kick = 0.8 * g; this.shock = { v: e.v + 1, r: 0, a: 2.4 }; this.boom(p, 0xffd9a0, 95); S.emit(p.x, p.y, p.z - 1, 50, 18, 0.5, 0.22, C(0xfff0c8), 2.6); }
      else if (e.t === 'grind') { this.trauma = min(1, max(this.trauma, e.first ? 0.7 : 0.4)); if (e.first) { this.kick = max(this.kick, 0.5 * g); this.boom(p, 0xffc070, 90); } S.emit(p.x, p.y, p.z - 1.4, e.first ? 30 : 7, 15, 0.4, 0.2, C(0xffb04a), 2.2, { fall: 12 }); }
      else if (e.t === 'eat') S.emit(p.x, p.y, p.z, 5, 9, 0.3, 0.24, C(0xff7ad0), 2.2, { fall: 0 });
      else if (e.t === 'wake') S.emit(p.x, p.y, p.z, 7, 4, 0.6, 0.16, C(0xffd59a), 1.5, { fall: 2 });
      else if (e.t === 'mothDie') { D.emit(p.x, p.y, p.z, e.luna ? 14 : 7, 9, 0.4, C(e.luna ? 0x9fc9b4 : 0x8a7864), 0.7); S.emit(p.x, p.y, p.z, e.luna ? 50 : 24, 12, 0.5, 0.3, C(e.luna ? 0x9dffc4 : 0xffa84a), 2.2); this.boom(p, e.luna ? 0x9dffc4 : 0xffa84a, 50); this.trauma = min(1, this.trauma + 0.1); }
      else if (e.t === 'hit') { this.hurt = 1; this.trauma = 1; this.kick = 0.55 * g; S.emit(p.x, p.y, p.z, 40, 14, 0.6, 0.28, C(0xff4a5a), 2.4); this.boom(p, 0xff3355, 110); }
      else if (e.t === 'graftSpent') D.emit(p.x, p.y, p.z, 10, 9, 0.4, C(GRAFTS[e.id].color), 0.6);
      else if (e.t === 'cell' || e.t === 'scrap') S.emit(p.x, p.y, p.z, 2, 3, 0.25, 0.16, C(e.t === 'cell' ? 0x5ef2ff : 0xffc24a), 1.6, { fall: 0 });
      else if (e.t === 'engine') { D.emit(p.x, p.y, p.z, 9, 8, 0.45, C(G.INK.steel), 1); S.emit(p.x, p.y, p.z, 40, 13, 0.6, 0.32, C(0x7ff2ff), 2.4); this.boom(p, 0x7ff2ff, 90); this.trauma = min(1, this.trauma + 0.2); }
      else if (e.t === 'bulwark') { this.trauma = 1; for (let k = 0; k < e.w; k++) { this.pos(e.u - e.w / 2 + k + 0.5, e.v - 1.5, 1, p); S.emit(p.x, p.y, p.z, 14, 12, 0.7, 0.4, C(0xffa03a), 2); } this.boom(p, 0xffb45a, 180); }
      else if (e.t === 'rampage') { this.kick = 1 * g; this.shield.fire(); this.shock = { v: a.v, r: 0, a: 3 }; this.pos(s.u, a.v, 1, p); this.boom(p, 0xffc640, 200); S.emit(p.x, p.y, p.z, 70, 22, 0.6, 0.3, C(0xffc640), 2.6, { fall: 0 }); }
      else if (e.t === 'gate') { this.kick = 1 * g; }
      else if (e.t === 'dead') { this.trauma = 1; this.pos(s.u, a.v, 1, p); this.boom(p, 0xff7a3a, 260); S.emit(p.x, p.y, p.z, 130, 18, 1, 0.4, C(0xff8a3a), 2.6); D.emit(p.x, p.y, p.z, 26, 10, 0.5, C(0xaeb8c2), 1); this.deadT = 0; }
      else if (e.t === 'queenRoar' || e.t === 'queen') { this.trauma = min(1, this.trauma + 0.6); this.kick = max(this.kick, 0.5 * g); }
      else if (e.t === 'queenHit') S.emit(p.x, p.y, p.z + 1, 2, 8, 0.3, 0.2, C(0xff7ad0), 1.7);
      else if (e.t === 'queenDie') { this.trauma = 1; this.kick = 1 * g; this.boom(p, 0xff5ab0, 300); S.emit(p.x, p.y, p.z, 160, 24, 1, 0.45, C(0xff5ab0), 2.4); D.emit(p.x, p.y, p.z, 40, 14, 0.8, C(0x6d5a4c), 1); }
    }
  }
  private boom(p: THREE.Vector3, color: number, power: number): void { if (power < this.flashA * 0.6) return; this.flash.color.setHex(color); this.flash.position.copy(p).multiplyScalar(1); this.flash.position.x *= 0.7; this.flash.position.y *= 0.7; this.flashA = power; }

  // ------------------------------------------------------------------ frame

  /** t: seconds since boot. dt: seconds since the last drawn frame. */
  render(a: Ascent, t: number, dt: number): void {
    G.CLOCK.value = t % 1000;
    if (a.phase === 'dock' || (a.phase === 'intro' && a.phaseT < T.round.exit)) return this.renderDock(a, t, dt);
    if (this.docked) { this.docked = false; this.cam.clearViewOffset(); this.scene.add(this.ship); this.post.pass.scene = this.scene; }
    if (a.flight !== this.flight) this.newRound(a);
    const s = a.ship, intro = a.phase === 'intro' ? a.phaseT - T.round.exit + 60 : a.phase === 'play' && this.introLeft > 0 ? this.introLeft : -1, v = a.v;
    this.kick = max(0, this.kick - dt * 4.4); this.punch = max(0, this.punch - dt * 3.6); this.trauma = max(0, this.trauma - dt * 1.7); this.hurt = max(0, this.hurt - dt * 1.6); this.flashA *= exp(-dt * 9);
    this.shock.r += dt * 34; this.shock.a *= exp(-dt * 4); this.lanes.shock(this.shock.v, this.shock.r, this.shock.a);
    this.flash.intensity = this.flashA; this.glows.begin(this.h * this.gl.getPixelRatio() / (2 * Math.tan((this.cam.fov * PI) / 360)), 1.6 * this.gl.getPixelRatio(), this.fog.density);
    for (const p of this.live) p.begin();
    if (intro < 0) this.hangT = min(1, this.hangT + dt * 1.2); else this.hangT = 0;

    // The ship's altitude on screen: during the opening it comes up from the planet to its mark.
    const rise = intro >= 0 ? (1 - smooth(0, 190, intro)) ** 1.6 * 70 : 0;
    this.drawShip(a, v - rise, t, dt); this.placeCamera(a, v - rise, intro, t, dt);
    this.drawWreck(a, dt); this.drawIsles(a, t); this.drawMoths(a, t); this.drawShots(a, t); this.drawPickups(a, t); this.drawQueen(a, t); this.drawFar(a, t); this.drawLamps(a, v - rise, intro, dt); this.drawWarnings(a);
    if (a.phase === 'intro') this.introFx(a, intro, dt);
    this.sparks.step(dt, this.glows); this.debris.step(dt, this.glows, -v + 3);
    this.glows.end();
    for (const p of this.live) p.end();

    this.lanes.update(s.u, v, -v - 45, a.phase === 'play' ? this.hangT : 0, this.c1.setHex(this.sk.tint)); this.lanes.mesh.visible = intro < 0 || intro > 250;
    const on = a.shielded && a.phase === 'play', dimTo = this.o.gentle ? 0.4 : 1;
    this.dark += ((s.shield > 0 ? 1 : a.rampage > 0 ? 0.45 : s.charge > 0 ? s.charge * 0.55 : 0) * dimTo - this.dark) * min(1, dt * (on ? 22 : 9));
    this.white = max(0, this.white - dt * 1.4); if (a.phase === 'gate') this.white = max(this.white, smooth(T.round.outro - 45, T.round.outro - 2, a.phaseT));
    const P = this.post; P.kick = this.kick; P.dark = this.dark; P.hurt = max(this.hurt, a.phase === 'dead' ? 0.5 : 0, s.hull === 1 && !a.grafts.some((g) => g && g.hp > 0) ? 0.18 + 0.12 * sin(t * 6) : 0); P.white = this.white; P.centre.set(this.at.x, 1 - this.at.y);
    if (!this.quiet) P.render(t, max(0.08, this.at.r * 1.05));
  }
  private hangT = 0; private c1 = new THREE.Color(); private introLeft = -1;
  /** The opening was cut short: finish the camera's swing quickly instead of jumping. */
  skipIntro(from: number): void { this.introLeft = max(from - T.round.exit + 60, 215); }

  private docked = false;
  private renderDock(a: Ascent, t: number, dt: number): void {
    if (!this.docked) { this.docked = true; this.dock.scene.add(this.ship); this.post.pass.scene = this.dock.scene; this.dock.arrive(); this.white = 1; this.trauma = this.kick = this.hurt = this.dark = this.spinT = 0; }
    const out = a.phase === 'intro' ? a.phaseT : -1, P = this.post, px = this.gl.getPixelRatio(); this.dress(a, t);
    this.dock.update(a, this.ship, this.cam, t, dt, out, { w: this.w, h: this.h, k: 1, px });
    this.white = max(0, this.white - dt * 1.6); P.kick = P.dark = P.hurt = 0; P.white = max(this.white, smooth(T.round.exit - 16, T.round.exit - 1, out));
    if (!this.quiet) P.render(t, 0.2);
  }
  /** Something was bolted on in the yard. */
  worked(): void { this.dock.worked(this.ship); }

  forget(): void { this.flight = -1; this.docked = false; }
  private quiet = false;
  /** Everything render() does except draw: for stepping without a screen. */
  idle(a: Ascent, t: number, dt: number): void { this.quiet = true; this.render(a, t, dt); this.quiet = false; }

  private newRound(a: Ascent): void {
    this.flight = a.flight; this.sk = SKIES[(a.round - 1) % SKIES.length]; const u = this.sky.m.uniforms;
    u.a.value.setHex(this.sk.a); u.b.value.setHex(this.sk.b); u.f.value.setHex(this.sk.fog); this.fog.color.setHex(this.sk.fog).multiplyScalar(0.55);
    this.stamp = -1; this.roosts.clear(); this.hot.clear(); this.debris.list = []; this.sparks.list = []; this.roll = ang(a.ship.u); this.camY = a.ship.y; this.white = 1; if (a.phase !== 'play') this.introLeft = -1; this.deadT = 0; this.shield.shut = 0;
    this.gate.position.set(0, 0, -a.length); this.planet.turn(a.round * 1.7);
  }

  // ------------------------------------------------------------------ camera

  private placeCamera(a: Ascent, v: number, intro: number, t: number, dt: number): void {
    const s = a.ship, c = this.cam, tall = this.h > this.w, k = 1 - exp(-dt * 9);
    let d = ang(s.u) - this.roll; d = Math.atan2(sin(d), cos(d)); this.roll += d * k;
    this.camY += (s.y - this.camY) * (1 - exp(-dt * 6));
    const base = v - s.y, chase = base - 3.9 + this.camY * 0.52, sr = sin(this.roll), cr = cos(this.roll);
    const P = (x: number, h: number, vv: number, out: THREE.Vector3) => out.set((R - h) * sr + x * cr, -(R - h) * cr + x * sr, -vv);
    const h0 = tall ? 4.9 : 4.4;
    P(0, h0, chase, c.position); P(0, tall ? 2.5 : 2.3, chase + 16, this.look);
    let fov = tall ? 84 : 62;
    if (this.introLeft >= 0) { this.introLeft += dt * 210; if (this.introLeft > 400) this.introLeft = -1; }
    if (intro >= 0 && intro < 400) {
      // First: above the ship, looking back down at the world it is leaving. Then swing round behind it and look up.
      const q = smooth(185, 385, intro), th = q * PI, far = mix(mix(17, 9.5, smooth(0, 185, intro)), 8.6, q);
      P(sin(th) * far * 0.85, mix(3.3, h0, q), v + cos(th) * far, this.v1); P(0, mix(mix(0.6, 1.6, smooth(0, 185, intro)), 2.5, q), v + mix(-3, 7.4, q), this.v2);
      const e = smooth(330, 400, intro); c.position.lerpVectors(this.v1, c.position, e); this.look.lerpVectors(this.v2, this.look, e);
      fov = mix(tall ? 74 : 52, fov, q);
    }
    if (a.phase === 'gate') { const q = a.phaseT / T.round.outro; fov += q * 34; c.position.z += -q * 2; }
    if (a.phase === 'dead') { this.deadT += dt; const q = smooth(0.3, 4, this.deadT); P(sin(q * 2.4) * 7, 4.6, v + cos(q * PI) * -8 * 1, this.v1); c.position.lerp(this.v1, q); P(0, 1.5, v - 2 * q, this.v2); this.look.lerp(this.v2, min(1, q * 2)); }
    const sh = this.trauma ** 2 * (this.o.gentle ? 0.15 : 0.5);
    c.position.x += sin(t * 71) * sh; c.position.y += sin(t * 83 + 1) * sh; c.up.set(-sr, cr, 0);
    if (!this.o.gentle) c.up.applyAxisAngle(this.v2.set(0, 0, 1), clamp(-s.vu * 0.006, -0.12, 0.12) + sin(t * 57) * sh * 0.05);
    c.lookAt(this.look);
    // The punch: the lens snaps wide as the shield deploys and eases home.
    c.fov = fov + this.punch ** 2 * 13 + (a.rampage > 0 ? 6 : 0) - s.charge * 5; c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.sky.mesh.position.copy(c.position);
    // The planet falls behind as you climb, and starts further off every round.
    const alt = 95 + a.round * 45 + a.progress * 90; this.planet.group.position.set(-250, 120, -v + 420 + alt); this.planet.group.visible = this.look.z > c.position.z - 14;
    const q = this.pos(s.u, v, 1.05, this.v1), dist = q.distanceTo(c.position), w = this.v2.copy(q).applyMatrix4(c.matrixWorldInverse); G.CUT.value.set(w.x, w.y, w.z, a.phase === 'play' && intro < 0 ? 1.9 : 0); q.project(c); this.at.x = q.x * 0.5 + 0.5; this.at.y = 0.5 - q.y * 0.5; this.at.r = (a.rampage > 0 && !s.shield ? T.smash.radius + 0.5 : s.shieldR) / dist / (2 * Math.tan((c.fov * PI) / 360));
  }

  // ------------------------------------------------------------------ the ship and its shield

  private drawShip(a: Ascent, v: number, t: number, dt: number): void {
    const s = a.ship, S = this.ship, A = ang(s.u), hover = sin(t * 2.3) * 0.05;
    this.bank += (clamp(-s.vu * 0.055 - (s.dash ? s.dashU * 0.02 : 0), -0.95, 0.95) - this.bank) * min(1, dt * 11); this.pitch += (clamp(s.vy * 0.02, -0.25, 0.3) - this.pitch) * min(1, dt * 8);
    if (s.dash > 0 && !this.o.gentle) this.spinT += dt * 21; else { const goal = Math.round(this.spinT / (PI * 2)) * PI * 2; this.spinT += (goal - this.spinT) * min(1, dt * 12); }
    this.pos(s.u, v, 1.05 + hover, S.position); S.rotation.set(0, 0, 0); S.rotateZ(A); S.rotateX(this.pitch); S.rotateZ(this.bank + (s.dashU >= 0 ? -1 : 1) * this.spinT);
    if (s.charge > 0) S.position.add(this.v2.set(sin(t * 91), cos(t * 77), sin(t * 67)).multiplyScalar(0.045 * s.charge));
    S.scale.setScalar(0.92); S.visible = !s.dead && !(s.iframes > 0 && a.phase === 'play' && !a.shielded && s.iframes % 8 < 2);
    this.dress(a, t);
    // Burners.
    const thrust = a.phase === 'intro' || a.phase === 'gate' ? 1.9 : 0.75 + max(0, s.vy) * 0.09 + (s.dash ? 1.8 : 0) + (a.rampage ? 0.8 : 0);
    S.updateMatrixWorld(); if (S.visible && this.shield.shut < 0.6) for (const [x, y, z, w] of [[-0.42, 0.1, 1.12, 0.34], [0.42, 0.1, 1.12, 0.34], [0, 0.02, 0.98, 0.42]]) {
      const l = thrust * w * (4 + Math.random()); this.m1.makeScale(w, w, l); this.m1.setPosition(x, y, z); this.P.flame.put(this.m2.multiplyMatrices(S.matrixWorld, this.m1), a.rampage ? 1.6 : s.dash ? 0.2 : 1.3, a.rampage ? 1.0 : s.dash ? 0.6 : 0.62, a.rampage ? 0.3 : s.dash ? 0.75 : 0.18);
    }
    // The shield is centred on the ship and points where the Smash is going.
    const on = a.shielded && a.phase === 'play', r = s.shield > 0 ? s.shieldR : T.smash.radius + 0.5, l = Math.hypot(s.dashU, s.dashV) || 1;
    this.shield.group.position.copy(S.position); const c = this.v2.set((cos(A) * s.dashU) / l, (sin(A) * s.dashU) / l, -s.dashV / l); if (!s.shield) c.set(0, 0, -1);
    if (on) this.lastR = r; this.shield.update({ on, r: s.charge > 0 && !on ? 1.9 : this.lastR, power: s.shield > 0 ? s.power : 0, gold: a.rampage > 0, charge: s.dead ? 0 : s.charge, up: this.v1.set(-sin(A), cos(A), 0), dir: c, dt, ends: a.rampage > 0 && s.shield <= 0 ? a.rampage : 999, cam: this.cam.quaternion });
    if (this.shield.shut > 0.8) S.visible = false;
    this.glow.position.copy(S.position).multiplyScalar(1); this.glow.position.x *= 0.72; this.glow.position.y *= 0.72;
    this.glow.color.setHex(a.rampage ? 0xffc040 : s.shield > 0 ? (s.power > 0.8 ? 0xff9a50 : 0x66f0ff) : s.charge > 0 ? 0xff9a40 : 0x8fc8ff); this.glow.intensity = on ? 14 : 7 + s.charge * 24;
  }
  private lastR = 2.1;
  /** Hang the grafts on their hardpoints. */
  private dress(a: Ascent, t: number): void {
    a.grafts.forEach((g, k) => {
      const m = this.mounts[k]; m.visible = !!g; if (!g) return;
      m.geometry = this.graftGeos[g.id]; const o = SLOTS[k]; m.position.set(o.x, 0.12, -o.y); m.scale.setScalar(0.95 + g.level * 0.16); m.rotation.set(0, g.id === 'saw' ? t * 26 : 0, 0);
      if (g.hp <= 1 && Math.random() < (g.hp ? 0.12 : 0.3)) { const p = m.getWorldPosition(this.v2); this.sparks.emit(p.x, p.y, p.z, 1, 3, 0.3, 0.14, this.c1.setHex(0xffb24d), 1.6); }
    });
  }

  // ------------------------------------------------------------------ wreckage

  private drawWreck(a: Ascent, dt: number): void {
    let warm = false; for (const [k, x] of this.hot) { const y = x - dt * 6; if (y <= 0) this.hot.delete(k); else this.hot.set(k, y); warm = true; }
    if (a.stamp === this.stamp && !warm && !a.slabs.length && !this.had) return;
    this.stamp = a.stamp; this.had = a.slabs.length > 0;
    for (const p of this.still) p.begin();
    const [lo, hi] = a.rows;
    for (let r = lo; r < hi; r++) for (let c = 0; c < N; c++) {
      const i = (r & (ROWS - 1)) * N + c, m = a.mat[i]; if (!m || m === Mat.Bulwark) continue;
      const full = [0, 2, 5, 3, 4, 2][m], k = a.hp[i] / full; this.cell(m, ang(c + 0.5), -(r + 0.5), a.hgt[i], hash(c, r), 0.62 + 0.38 * k, this.hot.get(i) ?? 0);
    }
    // A bulwark somebody has cut into: the plates that are left, one by one, glowing where they have been chewed.
    for (const I of a.islands) for (let k = 0; k < I.w; k += 2) if (!whole(a, I, k, 2)) for (let j = k; j < k + 2; j++) for (let r = I.row; r < I.row + 3; r++) {
      if (a.at(I.c + j, r) !== Mat.Bulwark) continue;
      const i = a.idx(I.c + j, r), q = 1 - a.hp[i] / HP[Mat.Bulwark], h = q * 1.5; this.P.block.wall(ang(I.c + j + 0.5), 0.95, -(r + 0.5), 0.96, 2.1, 0.98, 1 + h * 1.6, 1 + h * 0.35, 1 - q * 0.6);
    }
    for (const b of a.slabs) this.slab(b);
    for (const p of this.still) p.end();
  }
  private had = false;
  private cell(m: number, A: number, z: number, hgt: number, q: number, k: number, hot: number, lift = 0): void {
    const P = this.P, L = max(1, hgt), h = L - 0.5 + lift, s = (R - h) / R, f = q < 0.5 ? 1 : -1, r = k + hot * 2.2, g = k + hot * 1.1, b = k + hot * 0.4;
    if (m === Mat.Girder) (q * 7 % 1 < 0.5 ? P.girder0 : P.girder1).wall(A, h, z, s * f, 1, f, r, g, b);
    else if (m === Mat.Plate) { const v = q * 13 % 1, t = 0.8 + (q * 29 % 1) * 0.35; (v < 0.45 ? P.plate0 : v < 0.75 ? P.plate1 : P.plate2).wall(A, h + (q * 5 % 1) * 0.12, z, s * f, 1, f, r * t, g * t, b * t); }
    else if (m === Mat.Window) P.window.wall(A, h, z, s, 1, 1, r, g, b);
    else if (m === Mat.Crate) { const c = CRATES[(q * 97 | 0) % CRATES.length]; P.crate.wall(A, h, z, s * f, 1, f, c.r * r, c.g * g, c.b * b); }
    else if (m === Mat.Tank) P.tank.wall(A, h, z, s, 1, 1, r, g, b);
    else P.block.wall(A, 1.1 + lift, z, s, 1.8, 1, 1, 1, 1);
    for (let j = 1; j < L && m !== Mat.Bulwark; j++) P.fill.wall(A, j - 0.5 + lift, z, (R - j + 0.5) / R, 1, 1, k, k, k);
  }
  private slab(b: Slab): void {
    // Loose wreckage turns a little as it comes; never so much that it lies about where it will hit you.
    const w = clamp(b.spin * b.age * 0.006, -0.2, 0.2) / max(1, b.cells.length / 14), c = cos(w), s = sin(w), shake = b.age < 14 ? sin(b.age * 2.2) * 0.07 : 0;
    for (const q of b.cells) {
      const x = q.c + 0.5 - b.cu, y = q.r + 0.5 - b.cv, u = b.c + b.cu + x * c - y * s + shake, v = b.v + b.cv + x * s + y * c;
      this.cell(q.mat, ang(u), -v, q.hgt, hash(q.key, 3), 0.9, b.faller ? 0.18 : 0);
      if (b.faller && Math.random() < 0.1) { const p = this.pos(u, v, 1, this.v2); this.sparks.emit(p.x, p.y, p.z, 1, 1.5, 0.7, 0.3, this.c1.setHex(0xff6a2a), 1.1, { fall: -6 }); }
    }
  }

  private drawIsles(a: Ascent, t: number): void {
    const P = this.P;
    for (const I of a.islands) {
      const live = I.engines.filter((e) => e.hp > 0).length / max(1, I.engines.length), sag = (1 - live) * 0.08 * sin(t * 23 + I.id);
      for (let k = 0; k < I.w; k += 2) {
        if (!whole(a, I, k, 2)) continue;
        // Worn plate runs hot: you can see your guns getting somewhere.
        let q = 1; for (let j = 0; j < 6; j++) q = min(q, a.hp[a.idx(I.c + k + (j & 1), I.row + (j >> 1))] / HP[Mat.Bulwark]); q = 1 - q;
        P.bulwark.wall(ang(I.c + k + 1 + sag), 0, -(I.row + 1.5) + ((k >> 1) % 2) * 0.03, 0.9, 1, 1, 1 + q * 1.7, 1 + q * 0.25, 1 - q * 0.6);
      }
      if (whole(a, I, 0, 1)) P.shoulderL.wall(ang(I.c - 0.08 + sag), 0, -(I.row + 1.5), 1, 1, 1); if (whole(a, I, I.w - 1, 1)) P.shoulderR.wall(ang(I.c + I.w + 0.08 + sag), 0, -(I.row + 1.5), 1, 1, 1);
      for (const e of I.engines) {
        if (e.hp <= 0 && !a.at(e.u, I.row) && !a.at(e.u - 1, I.row)) continue;
        const k = e.hp / e.max, A = ang(e.u), z = -I.row + 0.34, up = e.hp > 0;
        const past = clamp((I.row - a.v + 0.5) / 6, 0.1, 1), f = up ? (k < 0.5 ? 0.6 + 0.4 * Math.sign(sin(t * 34 + e.u)) : 1) * past : 0.0, hit = e.hurt > 0 ? 1.6 : 0;
        const q = 0.35 + 0.65 * past; P.engine.wall(A, 0.72, z, 1, 1, 1, up ? q + hit : 0.16, up ? q + hit : 0.14, up ? q + hit : 0.13);
        const p = this.pos(e.u, I.row - 0.9, 0.72, this.v2);
        if (up) {
          const heat = 1 - k; P.flame.wall(A, 0.72, z + 0.35, 1.45, 1.45, (2.3 + sin(t * 19 + e.u) * 0.18) * f + 0.2, mix(0.06, 1.0, heat) * f, mix(0.42, 0.3, heat) * f, mix(0.58, 0.06, heat) * f);
          this.glows.add(p.x, p.y, p.z, 2.6 * f + hit, mix(0.015, 0.25, heat), mix(0.08, 0.06, heat), mix(0.12, 0.01, heat));
          if (Math.random() < 0.05 + heat * 0.25) this.sparks.emit(p.x, p.y, p.z, 1, 2, 0.5, 0.13, this.c1.setHex(k < 0.6 ? 0xffa24a : 0x7ff2ff), 1.4, { fall: 22 });
        } else if (Math.random() < 0.3) this.sparks.emit(p.x, p.y, p.z, 1, 2.5, 0.6, 0.18, this.c1.setHex(0xff7a2a), 1.6);
      }
    }
  }

  // ------------------------------------------------------------------ moths

  private drawMoths(a: Ascent, t: number): void {
    const P = this.P, o = this.tmp, GL = this.glows;
    for (const m of a.moths) {
      if (m.perch < 0 && m.state === 'sleep' && !this.roosts.has(m.id) && m.h < 0) this.roosts.set(m.id, { u: m.u, v: m.v, a: hash(m.id, 1) * 6 });
      const S = m.luna ? 1.75 : 1.05, A = ang(m.u), w = m.wake, asleep = m.state === 'sleep', dive = m.state === 'dive' && m.t > 30;
      o.position.copy(this.pos(m.u, m.v, m.h)); o.rotation.set(0, 0, 0); o.rotateZ(A); o.rotateZ(clamp(-m.vu * 0.07, -0.7, 0.7)); o.rotateX(dive ? 0.25 : asleep ? 0 : -0.35 * w); o.scale.setScalar(S * (m.hurt ? 1.12 : 1)); o.updateMatrix();
      const f = m.hurt ? 3.2 : 1, B = this.mb.copy(o.matrix);
      (m.luna ? P.luna : P.moth).put(B, f, f, f);
      // Asleep the wings lie folded back along the body like a tent. Waking, they shiver, then snap open.
      const shiver = m.state === 'wake' && w < 0.6 ? sin(t * 60) * 0.12 * w : 0, open = smooth(0.45, 0.95, w), beat = asleep || m.state === 'wake' ? 0 : sin(t * (dive ? 40 : 17) + m.phase) * (dive ? 0.12 : 0.5);
      for (const s of [-1, 1]) {
        o.position.set(s * 0.1, 0.06, 0.05); o.rotation.set(0, s * mix(1.05, dive ? 0.75 : 0.05, open), 0); o.rotation.order = 'ZYX'; o.rotation.z = s * (mix(-0.55, 0.18, open) + shiver + beat); o.scale.setScalar(1); o.updateMatrix(); o.rotation.order = 'XYZ';
        this.m1.multiplyMatrices(B, o.matrix); (m.luna ? (s < 0 ? P.lunaL : P.lunaR) : s < 0 ? P.wingL : P.wingR).put(this.m1, f, f, f);
        // Nav lights at the tips: a pinprick, one side then the other, all you see of a sleeper until a lamp finds it.
        const tip = this.v2.set(s * 1.32, 0.12, 0.3).applyMatrix4(this.m1), ph = (t * 0.45 + m.phase + (s > 0 ? 0.13 : 0)) % 1, on = asleep ? (ph < 0.09 ? 1 : 0.05) : m.state === 'wake' ? 0.5 + 0.5 * Math.sign(sin(t * 34 * w)) : 1;
        GL.add(tip.x, tip.y, tip.z, asleep ? 0.62 : 0.8, (s < 0 ? 3 : 0.3) * on, (s < 0 ? 0.25 : 2.6) * on, (s < 0 ? 0.35 : 0.9) * on);
      }
      if (!asleep) {
        const q = m.state === 'wake' ? smooth(0.25, 1, w) : 1, c = m.warn ? [3.4, 0.3, 0.9] : m.luna ? [0.9, 2.2, 1.3] : [2.4, 1.4, 0.5];
        for (const s of [-1, 1]) { const e = this.v2.set(s * 0.1, 0.06, 0.5).applyMatrix4(B); GL.add(e.x, e.y, e.z, 0.55 * S, c[0] * q, c[1] * q, c[2] * q); }
        const e = this.v2.set(0, 0.0, 0.55).applyMatrix4(B); GL.add(e.x, e.y, e.z, (m.warn ? 0.8 + (26 - m.warn) * 0.09 : 1.5) * S * q, c[0] * 0.3 * q, c[1] * 0.3 * q, c[2] * 0.3 * q);
        // Its own little searchlight, hunting for you.
        const to = this.pos(a.ship.u, a.v, 1, this.v1); o.position.copy(e); o.lookAt(to); const l = min(15, e.distanceTo(to) * 0.85); o.scale.set(l * 0.13, l * 0.13, l); o.updateMatrix(); const g = 0.09 * q * (m.warn ? 2.6 : 1); P.ray.put(o.matrix, c[0] * g, c[1] * g, c[2] * g); o.scale.setScalar(1);
        if (dive) { const b = this.v2.set(0, 0, -0.6).applyMatrix4(B); this.m1.makeRotationY(PI); this.m1.setPosition(b); this.m1.scale(this.v1.set(0.7, 0.7, 2.4)); P.flame.put(this.m1, 1.6, 0.3, 0.5); }
      }
    }
    for (const [k, r] of this.roosts) { if (r.v < a.base - 14) { this.roosts.delete(k); continue; } P.roost.wall(ang(r.u), -1.05, -r.v, r.a > 3 ? 1 : -1, 1, r.a > 3 ? 1 : -1); }
  }

  // ------------------------------------------------------------------ shots and pickups

  private drawShots(a: Ascent, t: number): void {
    const P = this.P, o = this.tmp;
    for (const b of a.bolts) {
      const c = b.kind === 'gun' ? [1.4, 2.6, 3.2] : b.kind === 'vulcan' ? [0.5, 2.4, 3.2] : b.kind === 'scatter' ? [3.2, 1.7, 0.5] : [3.2, 1.0, 0.3], big = b.kind === 'mortar', h = big ? 1 + sin(clamp(b.age / 34) * PI) * 1.6 : 1;
      o.position.copy(this.pos(b.u, b.v, h)); o.rotation.set(0, Math.atan2(-b.du, b.dv), 0); o.scale.set(big ? 0.28 : 0.085, big ? 0.28 : 0.085, big ? 0.4 : 1.25); o.updateMatrix(); P.bolt.put(o.matrix, c[0], c[1], c[2]);
      if (big) this.glows.add(o.position.x, o.position.y, o.position.z, 1.3, 1.1, 0.4, 0.1);
    }
    for (const b of a.orbs) {
      // Once a shot is past the ship it cannot hit: it dies down instead of flaring in the lens.
      const live = clamp(1 - (a.v - b.v - 1) / 2.2); if (live <= 0) continue;
      const p = this.pos(b.u, b.v, b.h), near = clamp(1 - Math.hypot(du(b.u, a.ship.u), b.v - a.v) / 9);
      o.position.copy(p); o.rotation.set(0, 0, 0); o.scale.setScalar(1.15 + near * 0.35); o.updateMatrix(); P.shot.put(o.matrix, 1, live, 1);
      // The tail lies along the line it is flying. Shots never turn: the tail is there so that you can see it.
      const A = ang(b.u), x = -b.du, z = b.dv - a.climb, l = Math.hypot(x, z) || 1; o.lookAt(this.v2.set(p.x + (cos(A) * x) / l, p.y + (sin(A) * x) / l, p.z - -z / l)); o.scale.set(0.34, 0.34, 2.4); o.updateMatrix(); P.flame.put(o.matrix, 0.75 * live, 0.07 * live, 0.05 * live);
    }
    o.scale.setScalar(1);
  }
  private drawPickups(a: Ascent, t: number): void {
    const P = this.P, o = this.tmp;
    for (const q of a.pickups) {
      const p = this.pos(q.u, q.v, q.h);
      const cell = q.kind === 'cell';
      o.position.copy(p); o.rotation.set(t * 3 + q.u, t * 2.3, 0); o.scale.setScalar(1.25); o.updateMatrix(); (cell ? P.cell : P.scrap).put(o.matrix);
      // A line back to the ship on anything the magnet has hold of: it is coming because you are pulling it.
      if (q.pull > 0.15) { const to = this.pos(a.ship.u, a.v, 1.05, this.v2), d = p.distanceTo(to); o.position.copy(p).lerp(to, 0.5); o.lookAt(to); o.scale.set(0.03, 0.03, d); o.updateMatrix(); P.bolt.put(o.matrix, cell ? 0.1 : 0.5, cell ? 0.5 : 0.32, cell ? 0.22 : 0.06); o.scale.setScalar(1); }
    }
  }
  private drawQueen(a: Ascent, t: number): void {
    const q = a.queen, Q = this.queen; Q.visible = !!q; if (!q) return;
    const die = q.dying / 150, dive = q.act === 3 && q.actT > 0 && q.actT < 190;
    this.pos(q.u, a.v + q.off, 2.1, Q.position); Q.rotation.set(0, 0, 0); Q.rotateZ(ang(q.u)); Q.rotateX(0.35 + sin(t * 1.3) * 0.08 + (dive ? 0.3 : 0) + die); Q.rotateZ(die * 2 + sin(t * 0.8) * 0.08); Q.scale.setScalar(1.12 + (q.hurt ? 0.04 : 0));
    this.qWings.forEach((w, k) => { const s = k ? 1 : -1; w.rotation.set(0, s * (dive ? 0.5 : 0.1), s * (0.25 + sin(t * (dive ? 16 : 5)) * 0.32)); });
    Q.updateMatrixWorld(); const hot = q.act === 3 ? 1 : 0;
    for (const s of [-1, 1]) { const e = this.v2.set(s * 0.42, 0.42, 1.2).applyMatrix4(Q.matrixWorld); this.glows.add(e.x, e.y, e.z, 1.9, 2.6, 0.3 + hot, 1.2); }
    const e = this.v2.set(0, 0, 0.4).applyMatrix4(Q.matrixWorld); this.glows.add(e.x, e.y, e.z, 9 + sin(t * 9) + (q.hurt ? 2 : 0), 0.34, 0.05 + hot * 0.12, 0.2);
    for (let k = -4; k <= 4; k++) { const e2 = this.v2.set(k * 0.95, 0.5 - abs(k) * 0.05, 0.9 - abs(k) * 0.12).applyMatrix4(Q.matrixWorld), on = 0.5 + 0.5 * sin(t * 6 - abs(k)); this.glows.add(e2.x, e2.y, e2.z, 0.8, 2.6 * on, 0.7 * on, 1.4 * on); }
  }

  // ------------------------------------------------------------------ the graveyard, the lamps

  private drawFar(a: Ascent, t: number): void {
    const step = 15, first = Math.floor((a.base - 26) / step);
    this.hulks.forEach((m, j) => {
      const i = first + ((((j - first) % 11) + 11) % 11), q = hash(i, a.round * 7 + 1), v = i * step + q * 6;
      m.visible = v > 26 || v < -14; if (!m.visible) return;
      const A = i * 2.399 + q, sc = 1 + hash(i, 3) * 0.75, away = R + 1.9 + hash(i, 5) * 5; m.geometry = this.hulkGeos[(i * 5 + a.round + 60) % 6];
      m.position.set(sin(A) * away, -cos(A) * away, -v); m.rotation.set(0, 0, 0); m.rotateZ(A); m.rotateY((hash(i, 9) < 0.5 ? PI : 0) + (hash(i, 8) - 0.5) * 0.7); m.rotateX((hash(i, 7) - 0.5) * 0.35 + sin(t * 0.11 + i) * 0.02); m.scale.setScalar(sc);
    });
    const fs = 34, ff = Math.floor((a.base - 20) / fs);
    this.far.forEach((m, j) => { const i = ff + ((((j - ff) % 6) + 6) % 6), A = i * 2.1 + a.round, away = R + 27 + hash(i, 15) * 20, v = i * fs; m.position.set(sin(A) * away, -cos(A) * away, -v); m.rotation.set(hash(i, 17) * 2 - 1, hash(i, 18) * 6, A + t * 0.01); m.scale.setScalar(1.7 + hash(i, 19)); });
    this.gate.visible = a.length - a.base < 230; this.gate.rotation.z = t * 0.12;
    if (this.gate.visible) { const k = clamp((230 - a.length + a.base) / 100); for (let j = 0; j < 24; j++) { const w = (j / 24) * PI * 2 + this.gate.rotation.z; this.glows.add(sin(w) * (R + 0.7), -cos(w) * (R + 0.7), -a.length + 0.6, 1.4, 0.5 * k, 1.3 * k, 1.6 * k); } }
  }
  private drawLamps(a: Ascent, v: number, intro: number, dt: number): void {
    void dt; const on = a.ship.dead ? 0 : intro >= 0 ? smooth(240, 330, intro) : 1, q = this.lampAt;
    a.lamps.forEach((L, k) => {
      const s = this.spots[k], b = this.beams[k], from = this.v1.set(k ? 0.62 : -0.62, -0.14, -0.2); this.ship.localToWorld(from);
      const to = this.pos(L.u, max(L.v, v + 6), L.h, this.v2), d = from.distanceTo(to); q[k].lerp(to, 1);
      s.position.copy(from); s.target.position.copy(to); s.target.updateMatrixWorld(); s.intensity = 5.2 * d ** 1.15 * on; s.angle = 0.15;
      b.position.copy(from); b.lookAt(to); const r = Math.tan(0.13) * d * 1.25; b.scale.set(r, r, d * 1.25); b.material.uniforms.k.value = on * (L.lock ? 1.15 : 0.85) * (a.shielded ? 0.4 : 1); b.visible = on > 0;
    });
  }
  private lampAt = [new THREE.Vector3(), new THREE.Vector3()];

  private drawWarnings(a: Ascent): void {
    let k = 0; const v = a.v;
    for (const b of a.slabs) { if (k >= 6 || !b.faller || b.v < v - 1) continue; const xs = b.cells.map((c) => c.c), lo = min(...xs), hi = max(...xs) + 1; this.lanes.warn(k++, b.c + (lo + hi) / 2, (hi - lo) / 2 + 0.3, b.v, clamp(b.age / 20) * (0.55 + clamp(1 - (b.v - v) / 70) * 0.6)); }
    for (const m of a.moths) { if (k >= 6 || m.state !== 'dive' || m.v < v - 1) continue; this.lanes.warn(k++, m.u, 0.8, m.v, 0.8); }
    for (; k < 6; k++) this.lanes.warn(k, 0, 0, 0, 0);
  }

  /** The opening's proof of which way is down: wreckage streams past the lens, shrinks toward the planet and burns. */
  private introFx(a: Ascent, t: number, dt: number): void {
    if (t < 0) return; this.rain += dt * (t < 230 ? 15 : 4);
    while (this.rain > 1) {
      this.rain--; const w = Math.random() * PI * 2, r = 2.5 + Math.random() * 8, z = -a.v - 20 - Math.random() * 12, tone = [0x8c98a6, 0x86563a, 0x4b535e, 0xd9632a][(Math.random() * 4) | 0];
      this.debris.emit(sin(w) * r, -cos(w) * r, z, 1, 1.4, 0.5 + Math.random() * 1.5, this.c1.setHex(tone), 0, 14 + Math.random() * 10);
    }
  }
  private rain = 0;
}

function beamGeo(): THREE.BufferGeometry { const g = new THREE.CylinderGeometry(1, 0.05, 1, 10, 1, true); g.translate(0, 0.5, 0); g.rotateX(PI / 2); return g; }
/** Scrap: a gold hex nut on a bolt. A cell: a green can with a cap at each end. Lit like objects, not like lamps. */
function scrapGeo(): THREE.BufferGeometry { const b = new G.Build(); b.ring(0.15, 0.065, 0, 0, 0, 0xffb52e, { n: 6, m: 4, glow: 0.35 }); b.tube(0.05, 0.05, 0.34, 0, 0, 0, 0xd9a440, { n: 6, glow: 0.2 }); return b.done(); }
function cellGeo(): THREE.BufferGeometry { const b = new G.Build(); b.tube(0.12, 0.12, 0.24, 0, 0, 0, 0x4dff8c, { n: 8, glow: 0.6 }); for (const z of [-0.15, 0.15]) b.tube(0.14, 0.14, 0.07, 0, 0, z, G.INK.pale, { n: 8 }); return b.done(); }
