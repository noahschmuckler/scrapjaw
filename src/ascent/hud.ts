/** The HUD: Scrapjaw's pixel lettering on a low-resolution canvas over the 3D scene. */
import { FONT } from '../data/sprites';
import { Ascent, Ev, wrap } from './sim';
import { GRAFTS, SLOTS, TUNE as T } from './tuning';

export interface Rect { id: string; x: number; y: number; w: number; h: number }
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const { sin, cos, min, max, floor, PI, round } = Math;
const num = (n: number) => floor(n).toString();

export class Hud {
  g: CanvasRenderingContext2D; w = 200; h = 400; k = 2; tall = true; private inset = 0;
  private pops: { s: string; sub: string; col: string; t: number }[] = []; private readyT = 0; private seen = { smash: 0, engine: 0, move: 0 }; private hitT = 0;
  constructor(public canvas: HTMLCanvasElement) { this.g = canvas.getContext('2d')!; }
  resize(w: number, h: number, inset: number): void { this.tall = h > w; this.k = this.tall ? max(1, w / 200) : max(1, h / 270); this.w = floor(w / this.k); this.h = floor(h / this.k); this.canvas.width = this.w; this.canvas.height = this.h; this.inset = inset / this.k; }

  text(s: string, x: number, y: number, col: string, align: 'left' | 'center' | 'right' = 'left', k = 1): void {
    s = s.toUpperCase(); const W = (s.length * 4 - 1) * k, g = this.g; x = floor(align === 'center' ? x - W / 2 : align === 'right' ? x - W : x); y = floor(y);
    const draw = (ox: number, oy: number, c: string) => { g.fillStyle = c; for (let i = 0; i < s.length; i++) { const f = FONT[s[i]]; if (f) for (let j = 0; j < 15; j++) if (f[j] === '#') g.fillRect(x + ox + (i * 4 + (j % 3)) * k, y + oy + floor(j / 3) * k, k, k); } };
    draw(k, k, 'rgba(3,5,12,.85)'); draw(0, 0, col);
  }
  /** A ring of chunky pixels, from angle a0, covering f of the circle. */
  private arc(x: number, y: number, r: number, f: number, col: string, size = 2, gap = 1, a0 = -PI / 2): void { const n = max(16, floor((r * 2 * PI) / (size + gap))); this.g.fillStyle = col; for (let i = 0; i < n * f; i++) { const a = a0 + (i / n) * PI * 2; this.g.fillRect(round(x + cos(a) * r - size / 2), round(y + sin(a) * r - size / 2), size, size); } }
  private up(x: number, y: number, col: string, s = 3): void { this.g.fillStyle = col; for (let j = 0; j < s; j++) this.g.fillRect(x - j, y + j, j * 2 + 1, 1); }
  private frame(x: number, y: number, w: number, h: number, col: string, fill = 'rgba(5,9,18,.72)'): void { const g = this.g; g.fillStyle = fill; g.fillRect(x, y, w, h); g.fillStyle = col; g.fillRect(x + 1, y, w - 2, 1); g.fillRect(x + 1, y + h - 1, w - 2, 1); g.fillRect(x, y + 1, 1, h - 2); g.fillRect(x + w - 1, y + 1, 1, h - 2); }

  events(a: Ascent, list: Ev[]): void {
    for (const e of list) {
      if (e.t === 'smashReady') this.readyT = 26; else if (e.t === 'hit') this.hitT = 40;
      else if (e.t === 'smash') this.seen.smash++; else if (e.t === 'engine') this.seen.engine++;
      else if (e.t === 'bulwark') this.pop('BULWARK DOWN', '+' + num(T.bulwark.score * a.mult), '#ffb347'); else if (e.t === 'graft') this.pop(GRAFTS[e.id].name + (e.level > 1 ? ' +' + (e.level - 1) : ''), GRAFTS[e.id].text, hex(GRAFTS[e.id].color));
      else if (e.t === 'graftBreak') this.pop(GRAFTS[e.id].name + ' LOST', '', '#ff5a6e'); else if (e.t === 'rampage') this.pop('RAMPAGE', 'SHIELD LOCKED ON', '#ffd24a'); else if (e.t === 'queen') this.pop('THE LANTERN QUEEN', 'SHE FEEDS ON WHAT YOU WAKE', '#ff5ab0');
      else if (e.t === 'queenDie') this.pop('LANTERN OUT', '', '#ff5ab0'); else if (e.t === 'go') this.pop('CLIMB', '', '#ffffff');
    }
  }
  private pop(s: string, sub: string, col: string): void { this.pops = [{ s, sub, col, t: 0 }]; }

  /** Buttons, in HUD pixels. */
  rects(a: Ascent, state: 'play' | 'pause' | 'over', touch: boolean): Rect[] {
    const cx = this.w / 2, y = floor(this.h * 0.5), top = this.inset + 4;
    if (state === 'pause') return [{ id: 'resume', x: cx - 60, y: y - 34, w: 120, h: 24 }, { id: 'restart', x: cx - 60, y: y - 4, w: 120, h: 20 }, { id: 'sound', x: cx - 60, y: y + 22, w: 120, h: 20 }, { id: 'quit', x: cx - 60, y: y + 48, w: 120, h: 20 }];
    if (state === 'over') return [{ id: 'retry', x: cx - 62, y: y + 34, w: 124, h: 26 }, { id: 'restart', x: cx - 62, y: y + 66, w: 124, h: 20 }, { id: 'quit', x: cx - 62, y: y + 92, w: 124, h: 20 }];
    const out = [{ id: 'pause', x: this.w - 20, y: top, w: 16, h: 14 }];
    if (touch && a.phase === 'play') { const b = this.pads(); out.push({ id: 'smash', x: b.sx - b.sr, y: b.sy - b.sr, w: b.sr * 2, h: b.sr * 2 }); if (a.meter >= T.meter.max && !a.rampage) out.push({ id: 'rampage', x: b.rx - b.rr, y: b.ry - b.rr, w: b.rr * 2, h: b.rr * 2 }); }
    return out;
  }
  pads() { const sr = 25, sx = this.w - 35, sy = this.h - 46; return { sx, sy, sr, rx: this.w - 26, ry: sy - 54, rr: 19 }; }

  draw(a: Ascent, o: { state: 'play' | 'pause' | 'over'; touch: boolean; t: number; at: { x: number; y: number; r: number }; stick: { x: number; y: number; dx: number; dy: number } | null; best: number; sound: string; quality: string }): void {
    const g = this.g, W = this.w, H = this.h, s = a.ship, t = o.t, top = this.inset + 5, cx = W / 2; g.clearRect(0, 0, W, H);
    if (this.readyT > 0) this.readyT--; if (this.hitT > 0) this.hitT--;
    const ready = a.meter >= T.meter.max && !a.rampage;
    if (a.phase === 'intro') { this.intro(a, t, o.touch); this.button(o, a); return; }
    // Border: gold while a Rampage is waiting, thick and draining while one runs.
    if (a.phase === 'play' && (ready || a.rampage)) { const p = a.rampage ? 1 : 0.35 + 0.3 * sin(t * 7), n = a.rampage ? 3 : 2; g.fillStyle = `rgba(255,200,60,${p})`; const f = a.rampage ? a.rampage / T.meter.frames : 1, L = H * f; g.fillRect(0, H - L, n, L); g.fillRect(W - n, H - L, n, L); if (!a.rampage) { g.fillRect(0, 0, W, n); g.fillRect(0, H - n, W, n); } }

    this.text(num(a.score), 6, top, '#ffffff', 'left', 2); if (a.chain > 3) { this.text(`X${a.mult}`, 6, top + 15, '#ffb347', 'left', 2); g.fillStyle = '#ffb347'; g.fillRect(6, top + 28, floor((a.chainT / T.chain.frames) * 26), 1); this.text(`CHAIN ${a.chain}`, 24, top + 18, '#c6cbd9'); }
    this.text(`ROUND ${a.round}`, W - 25, top + 2, '#c6cbd9', 'right');
    this.tape(a, top + 26, t);

    // Hull and grafts, bottom left (clear of the thumb's stick on a phone).
    const by = o.touch ? H - 12 : H - 13; for (let k = 0; k < T.ship.hull; k++) { g.fillStyle = k < s.hull ? (s.hull === 1 && floor(t * 5) % 2 ? '#ffffff' : '#ff5a6e') : '#2b3145'; g.fillRect(6 + k * 8, by, 6, 6); }
    a.grafts.forEach((q, k) => { const x = 36 + k * 16; g.fillStyle = q ? 'rgba(5,9,18,.8)' : 'rgba(5,9,18,.45)'; g.fillRect(x, by - 5, 14, 12); if (!q) { this.text(SLOTS[k].label, x + 6, by - 2, '#3d465e'); return; } const c = hex(GRAFTS[q.id].color); this.text(GRAFTS[q.id].name[0] + (q.level > 1 ? q.level : ''), x + (q.level > 1 ? 4 : 6), by - 3, c); for (let j = 0; j < q.max; j++) { g.fillStyle = j < q.hp ? (q.hp === 1 ? '#ff5a6e' : c) : '#2b3145'; g.fillRect(x + 1 + j * 3, by + 4, 2, 2); } });
    if (!o.touch) this.meter(a, W - 78, by - 1, 70, ready, t);
    else if (!ready) this.meter(a, W - 62, by - 1, 54, ready, t);

    if (a.phase === 'play') {
      this.reticle(a, o.at.x * W, o.at.y * H, max(9, (o.at.r * H)), t); if (o.touch) this.touch(a, o.stick, ready, t); else if (ready) { this.text('RAMPAGE READY', W - 43, by - 21, floor(t * 5) % 2 ? '#ffffff' : '#ffd24a', 'center'); this.text('SPACE', W - 43, by - 12, '#c6cbd9', 'center'); }
      this.edges(a, t); this.tips(a, o.touch);
    }
    const q = a.queen; if (q && q.rise >= 1 && !q.dying) { const w = min(130, W - 60), x = floor(cx - w / 2), y = top + 36; this.text('THE LANTERN QUEEN', cx, y - 8, q.act === 3 ? '#ffffff' : '#ff8ac6', 'center'); this.frame(x, y, w, 6, '#ff5ab0'); g.fillStyle = q.hurt ? '#ffffff' : '#ff5ab0'; g.fillRect(x + 2, y + 2, floor((w - 4) * (q.hp / q.max)), 2); if (q.act === 3 && q.actT > 0 && q.actT < 200) this.text('SHE IS LOW  SMASH HER', cx, y + 10, floor(t * 6) % 2 ? '#ffffff' : '#ffb347', 'center'); }
    for (const p of this.pops) { p.t++; const y = H * 0.24 - min(6, p.t), k = p.t < 5 ? 3 : 2, f = p.s.length * 4 * k > W - 10 ? k - 1 : k; if (p.t < 90 || floor(p.t / 3) % 2) { this.text(p.s, cx, y, p.col, 'center', max(1, f)); if (p.sub) this.text(p.sub, cx, y + max(1, f) * 5 + 5, '#c6cbd9', 'center'); } }
    this.pops = this.pops.filter((p) => p.t < 110);
    if (a.phase === 'gate') { this.text('GATE CLEARED', cx, H * 0.36, '#5ef2ff', 'center', 3); this.text(`ROUND BONUS ${num(1000 * a.round)}`, cx, H * 0.36 + 22, '#ffffff', 'center'); }
    if (o.state === 'over') { const y = floor(H * 0.5) - 78; g.fillStyle = 'rgba(4,6,14,.66)'; g.fillRect(0, 0, W, H); this.text('SHIP LOST', cx, y, '#ff5a6e', 'center', 4); this.text(num(a.score), cx, y + 32, '#ffffff', 'center', 3); this.text(a.score >= o.best && a.score > 0 ? 'NEW BEST' : 'BEST ' + num(o.best), cx, y + 53, a.score >= o.best ? '#ffd24a' : '#949db5', 'center'); this.text(`ROUND ${a.round}   ${Math.floor(a.progress * 100)}% OF THE CLIMB`, cx, y + 68, '#c6cbd9', 'center'); this.text(`${num(a.tonnage)} TONS   ${a.best.drops} BULWARKS   ${a.best.moths} MOTHS   ${a.best.eaten} SHOTS EATEN`, cx, y + 80, '#949db5', 'center'); if (a.best.chain) this.text(`BEST CHAIN ${a.best.chain}`, cx, y + 91, '#949db5', 'center'); }
    if (o.state === 'pause') { g.fillStyle = 'rgba(4,6,14,.66)'; g.fillRect(0, 0, W, H); this.text('PAUSED', cx, H * 0.5 - 66, '#ffffff', 'center', 4); const y = floor(H * 0.5) + 80; for (const [k, l] of (o.touch ? ['LEFT THUMB FLIES.  RIGHT THUMB SMASHES.', 'HOLD SMASH TO CHARGE IT.'] : ['WASD FLY   SHIFT/K SMASH   SPACE RAMPAGE', 'HOLD SMASH TO CHARGE IT']).entries()) this.text(l, cx, y + k * 9, '#949db5', 'center'); this.text('PICTURE ' + o.quality, cx, y + 26, '#5a6580', 'center'); }
    this.button(o, a);
  }
  private button(o: { state: 'play' | 'pause' | 'over'; touch: boolean; sound: string }, a: Ascent): void {
    for (const r of this.rects(a, o.state, o.touch)) {
      if (r.id === 'smash' || r.id === 'rampage') continue;
      if (r.id === 'pause') { this.g.fillStyle = 'rgba(200,210,230,.8)'; this.g.fillRect(r.x + 5, r.y + 2, 2, 8); this.g.fillRect(r.x + 10, r.y + 2, 2, 8); continue; }
      const main = r.id === 'resume' || r.id === 'retry'; this.frame(r.x, r.y, r.w, r.h, main ? '#5ef2ff' : '#4b5676'); this.text({ resume: 'RESUME', retry: 'FLY ROUND ' + a.round + ' AGAIN', restart: 'START FROM ROUND 1', sound: 'SOUND ' + o.sound, quit: 'BACK TO SCRAPJAW' }[r.id]!, r.x + r.w / 2, r.y + (r.h - 5) / 2, main ? '#ffffff' : '#c6cbd9', 'center');
    }
  }
  private meter(a: Ascent, x: number, y: number, w: number, ready: boolean, t: number): void { const g = this.g, f = a.rampage ? a.rampage / T.meter.frames : a.meter / T.meter.max; this.frame(x, y, w, 7, ready && floor(t * 6) % 2 ? '#ffffff' : '#ffd24a'); g.fillStyle = a.rampage ? '#ffffff' : '#ffd24a'; g.fillRect(x + 2, y + 2, floor((w - 4) * f), 3); if (!ready) this.text('RAMPAGE', x, y - 7, '#8d8050'); }

  /** Altitude: the planet at the bottom, the gate at the top, you in between, always climbing. */
  private tape(a: Ascent, y0: number, t: number): void {
    const g = this.g, x = this.w - 8, h = floor(this.h * 0.3), y1 = y0 + h, y = floor(y1 - 5 - (h - 8) * a.progress);
    g.fillStyle = 'rgba(94,242,255,.28)'; g.fillRect(x, y0 + 4, 1, h - 6); for (let k = 0; k < 9; k++) g.fillRect(x - 2, y0 + 4 + floor((k * (h - 8)) / 8), 2, 1);
    g.fillStyle = '#2f86c4'; g.fillRect(x - 4, y1, 9, 2); g.fillRect(x - 6, y1 + 2, 13, 2); g.fillStyle = '#7cc8ff'; g.fillRect(x - 3, y1 - 1, 7, 1);
    this.arc(x + 0.5, y0, 4, 1, a.bossRound ? '#ff5ab0' : '#5ef2ff', 1, 1); this.up(x, y - 1 - (floor(t * 4) % 2), '#ffffff', 3); if (!a.queen) this.text(num(a.v * 1.6 + (a.round - 1) * 700) + ' KM', x - 6, y, '#c6cbd9', 'right');
  }
  /** Round the ship: how long the shield has left, how charged the next Smash is, how soon it is ready. */
  private reticle(a: Ascent, x: number, y: number, r: number, t: number): void {
    const s = a.ship; if (a.rampage && !s.shield) return this.arc(x, y, r * 1.14, a.rampage / T.meter.frames, '#ffd24a', 2, 2);
    if (s.shield > 0) return this.arc(x, y, r * 1.12, s.shield / (s.dashMax + T.smash.linger), '#ffffff', 2, 2);
    const q = r * 0.92; if (s.charge > 0) return this.arc(x, y, q, s.charge, s.charge >= 1 ? (floor(t * 12) % 2 ? '#ffffff' : '#ff9a40') : '#ff9a40', 3, 1);
    if (s.cd > 0) { this.arc(x, y, q, 1, 'rgba(120,135,165,.28)', 1, 3); return this.arc(x, y, q, 1 - s.cd / T.smash.cooldown, 'rgba(150,170,205,.85)', 1, 1); }
    if (this.readyT > 0) this.arc(x, y, q * (1 + this.readyT * 0.016), 1, '#5ef2ff', 2, 2); else this.arc(x, y, q, 1, 'rgba(94,242,255,.5)', 1, 5, t * 0.8);
  }
  private touch(a: Ascent, st: { x: number; y: number; dx: number; dy: number } | null, ready: boolean, t: number): void {
    const p = this.pads(), s = a.ship, up = s.shield > 0; if (st) { this.arc(st.x, st.y, 22, 1, 'rgba(255,255,255,.35)', 1, 2); this.g.fillStyle = 'rgba(255,255,255,.65)'; this.g.fillRect(round(st.x + st.dx * 18 - 4), round(st.y + st.dy * 18 - 4), 8, 8); } else { this.arc(38, this.h - 54, 22, 1, 'rgba(255,255,255,.16)', 1, 3); this.up(38, this.h - 69, 'rgba(255,255,255,.2)', 4); }
    const g = this.g; g.fillStyle = up ? 'rgba(94,242,255,.4)' : s.cd ? 'rgba(20,28,44,.45)' : 'rgba(30,90,120,.45)'; g.beginPath(); g.arc(p.sx, p.sy, p.sr - 3, 0, 7); g.fill();
    if (s.cd > 0) this.arc(p.sx, p.sy, p.sr, 1 - s.cd / T.smash.cooldown, '#5a6a8a', 2, 1); else this.arc(p.sx, p.sy, p.sr, 1, '#5ef2ff', 2, 1); if (s.charge) this.arc(p.sx, p.sy, p.sr - 5, s.charge, '#ff9a40', 3, 0);
    this.text('SMASH', p.sx, p.sy - 5, s.cd ? '#7d89a6' : '#ffffff', 'center', 2); if (!s.cd && !up) this.text(s.charge ? 'LET GO' : 'SHIELD', p.sx, p.sy + 9, '#9feaff', 'center');
    if (ready) { g.fillStyle = floor(t * 6) % 2 ? 'rgba(255,220,100,.85)' : 'rgba(255,170,30,.8)'; g.beginPath(); g.arc(p.rx, p.ry, p.rr - 2, 0, 7); g.fill(); this.arc(p.rx, p.ry, p.rr + 1 + sin(t * 8), 1, '#ffffff', 2, 2); this.text('RAMPAGE', p.rx, p.ry - 2, '#2a1400', 'center'); }
  }
  /** Something is coming at you from outside the picture. */
  private edges(a: Ascent, t: number): void {
    if (floor(t * 9) % 2) return; const s = a.ship; for (const o of a.orbs) { let d = wrap(o.u - s.u); if (d > 24) d -= 48; const y = o.v - a.v; if (Math.abs(d) > 7 && Math.abs(d) < 14 && y > -2 && y < 9 && o.du * d < 0) { this.g.fillStyle = '#ff5ab0'; this.g.fillRect(d < 0 ? 3 : this.w - 6, floor(this.h * 0.66 - y * 9), 3, 7); } }
  }
  private tips(a: Ascent, touch: boolean): void {
    if (a.round > 1) return; const v = a.v, y = this.h * 0.31, c = this.w / 2, say = (l1: string, l2: string) => { this.text(l1, c, y, '#ffffff', 'center'); this.text(l2, c, y + 9, '#9feaff', 'center'); };
    if (this.pops.length) return; if (v < 20) say(touch ? 'LEFT THUMB TO FLY' : 'WASD OR ARROWS TO FLY', 'YOUR GUNS FIRE THEMSELVES'); else if (!this.seen.smash && v < 90) say(touch ? 'TAP SMASH TO RAISE THE SHIELD' : 'TAP SHIFT OR K TO SMASH', 'SHIELD UP: NOTHING CAN HURT YOU'); else if (!this.seen.engine && v < 170) say('BULWARKS CANNOT BE BROKEN', 'SHOOT OUT THE HOVER ENGINES UNDERNEATH');
  }
  private intro(a: Ascent, t: number, touch: boolean): void {
    const f = a.phaseT, W = this.w, H = this.h, cx = W / 2, g = this.g, bar = floor(H * 0.07 * min(1, f / 30) * min(1, max(0, (T.round.intro - f) / 40))); g.fillStyle = '#03050c'; g.fillRect(0, 0, W, bar); g.fillRect(0, H - bar, W, bar);
    if (f < 20) return; const n = min(1, (f - 20) / 30), y = H * 0.17; this.text(`ROUND ${a.round}`.slice(0, floor(n * 9) + 1), cx, y, '#ffffff', 'center', this.tall ? 5 : 6);
    this.text(a.round === 1 ? 'LEAVING THE PLANET' : 'STILL CLIMBING', cx, y + 34, '#ffb347', 'center', 2); if (a.bossRound) this.text('SOMETHING LARGE IS ASLEEP UP THERE', cx, y + 50, floor(t * 4) % 2 ? '#ff5ab0' : '#ffffff', 'center');
    // The altimeter runs upward and the arrows run with it: this way is up.
    const alt = ((a.round - 1) * 700 + 90 * min(1, f / 330)) * (0.4 + 0.6 * min(1, f / 200)); this.text('ALTITUDE', cx, H * 0.78, '#7cc8ff', 'center'); this.text(num(alt) + ' KM', cx, H * 0.78 + 9, '#ffffff', 'center', 3); for (const x of [cx - 58, cx + 58]) for (let k = 0; k < 5; k++) { const p = (t * 1.6 + k / 5) % 1; this.up(floor(x), floor(H * 0.78 + 30 - p * 44), `rgba(94,242,255,${sin(p * PI)})`, 5); }
    if (f > 60 && floor(t * 2.5) % 2) this.text(touch ? 'TAP TO LAUNCH' : 'PRESS SMASH TO LAUNCH', cx, H * 0.9, '#c6cbd9', 'center');
  }
}
