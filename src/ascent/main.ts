/** ASCENT: the third dimension of SCRAPJAW. launch() builds it over the page; leaving takes all of it away again. */
import type { Music } from '../audio/music';
import { Boom } from './audio';
import { Bench, Hud, Rect } from './hud';
import { Ascent, Input } from './sim';
import { View } from './view/view';
import { buy, options } from './yard';

export interface Launch { music: Music; graph: () => { ctx: AudioContext; out: AudioNode; noise: AudioBuffer } | null; unlock: () => void; sound: () => string; cycleSound: () => void; muted: () => boolean; seed?: number; round?: number; touch: boolean; onExit: () => void }
export interface Handle { sim: Ascent; view: View; hud: Hud; paused: boolean; bench: Bench; go: (id: string) => void; advance: (n: number, input?: Partial<Input>) => void; draw: () => void; hold: boolean; close: () => void }

const KEY = 'scrapjaw.ascent.best', STEP = 1000 / 60;
const load = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
const store = (n: number) => { try { localStorage.setItem(KEY, String(Math.floor(n))); } catch { /* private mode */ } };

export function launch(o: Launch): Handle {
  const root = document.createElement('div'); root.id = 'ascent'; root.style.cssText = 'position:fixed;inset:0;background:#03050c;touch-action:none;z-index:5';
  const mk = (css = '') => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;' + css; root.appendChild(c); return c; };
  const c3 = mk('image-rendering:auto'), c2 = mk('image-rendering:pixelated'); document.body.appendChild(root);
  const gentle = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let view: View; try { view = new View(c3, { touch: o.touch, gentle }); } catch (e) { root.remove(); throw e; }
  const hud = new Hud(c2), boom = new Boom(o.graph);
  let sim = new Ascent(o.seed ?? (Math.random() * 1e9) | 0, o.round ?? 1), state: 'play' | 'pause' | 'over' = 'play', best = load(), touch = o.touch, dead = false, stop = 0, buzz = 0;

  const fit = () => { const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight, probe = document.createElement('div'); probe.style.cssText = 'position:fixed;top:0;padding-top:env(safe-area-inset-top)'; root.appendChild(probe); const inset = parseFloat(getComputedStyle(probe).paddingTop) || 0; probe.remove(); view.resize(w, h); hud.resize(w, h, inset); };
  fit();

  // ---------------------------------------------------------------- input
  const keys = new Set<string>(), ac = new AbortController(), on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, target: EventTarget = window) => target.addEventListener(t, f as EventListener, { signal: ac.signal, passive: false });
  let stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null, thumb = -1, tapSkip = false, rampage = false, smashTap = false, padWas: boolean[] = [], padDir = false;
  const bench: Bench = { tab: 'fit', slot: 6, focus: 'launch', marks: view.dock.marks, note: '', noteT: 0 };
  const yard = (id: string): boolean => {
    if (sim.phase !== 'dock' || state !== 'play') return false; const [what, x] = id.split('-'), n = Number(x); bench.focus = id;
    if (id === 'launch') { tapSkip = true; boom.ui('launch'); return true; }
    if (what === 'tab') { bench.tab = x as Bench['tab']; bench.focus = id; if (bench.tab === 'job') bench.slot = 6; } else if (what === 'slot') bench.slot = n; else if (what === 'job') sim.pick = n;
    else if (what === 'buy') { const o1 = options(sim, bench.slot)[n]; if (!o1) return false; const ok = buy(sim, bench.slot, o1); boom.ui(ok ? 'buy' : 'no'); bench.note = ok ? (o1.kind === 'fit' ? o1.name + ' FITTED' : o1.kind === 'weld' ? 'WELDED ON' : 'DONE') : o1.note === 'MAX' ? 'THAT IS AS FAR AS IT GOES' : 'NOT ENOUGH SCRAP'; bench.noteT = 1.6; if (ok) { view.worked(); if (touch && !o.muted()) navigator.vibrate?.(25); } return true; } else return false;
    boom.ui('tick'); view.dock.slot = bench.slot; return true;
  };
  /** Move the highlight to the nearest control in a direction. */
  const nudge = (dx: number, dy: number) => {
    const all = hud.yardRects(sim, bench), mid = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2], from = all.find((r) => r.id === bench.focus) ?? all[all.length - 1], [x, y] = mid(from); let best2: Rect | null = null, score = 1e9;
    for (const r of all) { if (r === from) continue; const [a, b] = mid(r), along = (a - x) * dx + (b - y) * dy, off = Math.abs((a - x) * dy) + Math.abs((b - y) * dx); if (along < 3) continue; const q = along + off * (dy ? 0.12 : 3); if (q < score) { score = q; best2 = r; } }
    if (!best2) return; bench.focus = best2.id; if (/^(slot|job|tab)/.test(best2.id)) yard(best2.id); else boom.ui('tick');
  };
  const go = (id: string) => {
    if (yard(id)) return;
    if (id === 'pause') state = 'pause'; else if (id === 'resume') state = 'play'; else if (id === 'sound') { o.cycleSound(); boom.muted = o.muted(); } else if (id === 'quit') close();
    else if (id === 'restart' || id === 'retry') { sim = new Ascent((Math.random() * 1e9) | 0, id === 'retry' ? sim.round : 1); handle.sim = sim; view.forget(); state = 'play'; bench.tab = 'fit'; bench.slot = 6; bench.focus = 'launch'; }
    if (state === 'play') { last = performance.now(); acc = 0; }
  };
  const at = (e: PointerEvent) => ({ x: (e.clientX / innerWidth) * hud.w, y: (e.clientY / innerHeight) * hud.h });
  on('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation(); o.unlock(); if (e.pointerType === 'touch') touch = true; const p = at(e), pad = state === 'play' && e.pointerType !== 'mouse' ? 5 : 0;
    const hit = hud.rects(sim, state, touch, bench).filter((r) => r.id !== 'smash').find((r) => p.x > r.x - pad && p.x < r.x + r.w + pad && p.y > r.y - pad && p.y < r.y + r.h + pad);
    if (hit) { if (hit.id === 'rampage') rampage = true; else go(hit.id); return; }
    if (state !== 'play') return; if (sim.phase === 'dock') { const k = view.dock.marks.findIndex((m) => Math.hypot(m.x * hud.w - p.x, m.y * hud.h - p.y) < 13); if (k >= 0 && bench.tab === 'fit') yard('slot-' + k); return; } if (sim.phase === 'intro') { tapSkip = true; return; }
    if (e.pointerType !== 'mouse' && p.x < hud.w * 0.55) stick = { id: e.pointerId, x: p.x, y: p.y, dx: 0, dy: 0 }; else { thumb = e.pointerId; smashTap = true; }
  }, root);
  on('pointermove', (e) => { if (!stick || e.pointerId !== stick.id) return; const p = at(e); let dx = (p.x - stick.x) / 20, dy = (p.y - stick.y) / 20; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } stick.dx = dx; stick.dy = dy; });
  const lift = (e: PointerEvent) => { if (stick?.id === e.pointerId) stick = null; if (thumb === e.pointerId) thumb = -1; }; on('pointerup', lift); on('pointercancel', lift);
  on('contextmenu', (e) => e.preventDefault()); on('resize', fit); on('orientationchange', () => setTimeout(fit, 250));
  on('blur', () => { keys.clear(); stick = null; thumb = -1; if (state === 'play' && sim.phase === 'play' && !handle.hold) state = 'pause'; });
  // The 2D game listens to keys too: while this is open, nothing gets through to it.
  window.addEventListener('keydown', (e) => {
    e.stopImmediatePropagation(); const k = e.key.toLowerCase(); if (k.startsWith('arrow') || k === ' ' || k === 'tab') e.preventDefault(); if (!e.repeat) o.unlock(); keys.add(k); if (e.repeat) return;
    if (sim.phase === 'dock' && state === 'play') { const d = ({ arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] } as Record<string, [number, number]>)[k]; if (d) return nudge(...d); if (k === 'tab') return void yard(bench.tab === 'fit' ? 'tab-job' : 'tab-fit'); if (k === 'enter' || k === ' ' || k === 'k') return void yard(bench.focus); if (k !== 'escape' && k !== 'p' && k !== 'm') return; }
    if (k === 'escape' || k === 'p') go(state === 'play' ? 'pause' : state === 'pause' ? 'resume' : 'quit'); else if (state === 'over' && (k === 'enter' || k === ' ')) go('retry'); else if (state === 'pause' && k === 'enter') go('resume'); else if (k === 'm') go('sound'); else if (state === 'play' && (k === ' ' || k === 'e')) rampage = true; else if (['shift', 'k', 'l', 'j', 'z'].includes(k)) smashTap = true;
  }, { signal: ac.signal, capture: true });
  window.addEventListener('keyup', (e) => { e.stopImmediatePropagation(); keys.delete(e.key.toLowerCase()); }, { signal: ac.signal, capture: true });

  const poll = (): Input => {
    const has = (...k: string[]) => k.some((x) => keys.has(x)); let mx = (has('d', 'arrowright') ? 1 : 0) - (has('a', 'arrowleft') ? 1 : 0), my = (has('w', 'arrowup') ? 1 : 0) - (has('s', 'arrowdown') ? 1 : 0), smash = has('shift', 'k', 'l', 'j', 'z') || thumb >= 0 || smashTap, r = rampage;
    if (stick) { const c = (x: number) => Math.sign(x) * Math.max(0, (Math.abs(x) - 0.12) / 0.88); mx = c(stick.dx); my = -c(stick.dy); }
    const pad = navigator.getGamepads?.().find((p) => p?.connected); if (pad) { const [x, y] = pad.axes; if (sim.phase === 'dock') { const b = pad.buttons.map((q) => q.pressed), d = Math.abs(x) > 0.6 || Math.abs(y) > 0.6 ? (Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)]) : b[14] ? [-1, 0] : b[15] ? [1, 0] : b[12] ? [0, -1] : b[13] ? [0, 1] : null; if (d && !padDir) nudge(d[0], d[1]); padDir = !!d; if (b[0] && !padWas[0]) yard(bench.focus); if ((b[4] && !padWas[4]) || (b[5] && !padWas[5])) yard(bench.tab === 'fit' ? 'tab-job' : 'tab-fit'); if (b[9] && !padWas[9]) go('pause'); padWas = b; const skip = tapSkip; tapSkip = rampage = smashTap = false; return { mx: 0, my: 0, fire: false, smash: false, rampage: false, skip }; } if (Math.hypot(x, y) > 0.2) { mx = x; my = -y; } const b = pad.buttons.map((q) => q.pressed); smash ||= b[0] || b[5] || b[7]; r ||= b[1] || b[2] || b[3]; if (b[9] && !padWas[9]) go(state === 'play' ? 'pause' : state === 'pause' ? 'resume' : 'retry'); padWas = b; }
    const input = { mx, my, fire: true, smash, rampage: r, skip: tapSkip || (sim.phase === 'intro' && sim.phaseT > 45 && (smash || has('enter', ' '))) }; tapSkip = rampage = smashTap = false; return input;
  };

  // ---------------------------------------------------------------- loop
  let last = performance.now(), acc = 0, raf = 0, time = 0, slow = 0, quick = 0, avg = 16;
  const step = (input: Input) => {
    const was = sim.phase, at0 = sim.phaseT; sim.step(input); const ev = sim.events; if (was === 'intro' && sim.phase === 'play') view.skipIntro(at0); if (was !== 'dock' && sim.phase === 'dock') { bench.tab = 'fit'; bench.slot = view.dock.slot = 6; bench.focus = 'launch'; stick = null; thumb = -1; store((best = Math.max(best, sim.score))); }
    view.events(sim, ev); hud.events(sim, ev); boom.handle(ev);
    let big = 0; for (const e of ev) { if (e.t === 'break' && e.big) big++; if (e.t === 'smash') { stop = Math.max(stop, 3); buzz = Math.max(buzz, 18); } else if (e.t === 'bounce') { stop = Math.max(stop, 7); buzz = 45; } else if (e.t === 'grind') { if (e.first) stop = Math.max(stop, 3); buzz = Math.max(buzz, 12); } else if (e.t === 'hit') { stop = Math.max(stop, 8); buzz = 70; } else if (e.t === 'bulwark' || e.t === 'queenDie') { stop = Math.max(stop, 6); buzz = 90; } else if (e.t === 'dead') { store((best = Math.max(best, sim.score))); buzz = 200; } }
    if (big > 2) stop = Math.max(stop, 2);
    if (buzz && touch && !o.muted() && navigator.vibrate) { try { navigator.vibrate(buzz); } catch { /* not allowed */ } } buzz = 0;
    if (sim.phase === 'dead' && sim.phaseT > 95) state = 'over';
  };
  const draw = (dt: number) => {
    view.render(sim, time, dt); const s = sim.ship, live = state === 'play';
    bench.noteT = Math.max(0, bench.noteT - dt); if (sim.phase === 'dock' && live) boom.yard(dt);
    hud.draw(sim, { bench, state, touch, t: time, at: view.at, stick, best, sound: o.sound(), quality: ['LEAN', 'STANDARD', 'FULL'][view.tier] });
    boom.muted = o.muted(); boom.bed(live && sim.phase === 'play' && sim.shielded ? 1 : 0, live && !s.dead ? s.charge : 0, sim.rampage > 0, live ? Math.min(1, sim.climb / 10 + (s.dash ? 0.6 : 0)) : 0);
    o.music.update({ havoc: Math.min(1, 0.2 + sim.moths.filter((m) => m.state !== 'sleep').length * 0.09 + sim.round * 0.05), rampage: sim.rampage > 0, boss: !!sim.queen && !sim.queen.dying, biome: (sim.round - 1) % 6, quiet: !live || sim.phase === 'intro' || sim.phase === 'dock' || sim.phase === 'dead' }, o.muted());
  };
  const frame = (now: number) => {
    if (dead) return; raf = requestAnimationFrame(frame); if (handle.hold) return; const ms = Math.min(100, now - last); last = now; const run = state === 'play' || (state === 'over' && sim.phaseT < 400);
    if (run) { acc += ms; time += ms / 1000; let n = 0; while (acc >= STEP && n++ < 4) { acc -= STEP; if (stop > 0) { stop--; continue; } step(poll()); } if (n > 4) acc = 0; }
    draw(run ? ms / 1000 : 0);
    // Picture quality follows the machine: down quickly when it struggles, up only after a long easy stretch.
    if (state === 'play' && ms < 100) { avg += (ms - avg) * 0.05; slow = avg > 23 ? slow + 1 : 0; quick = avg < 12 ? quick + 1 : 0; if (slow > 50 && view.tier > 0) { view.tier--; view.applyTier(); slow = 0; avg = 16; capped = true; } else if (quick > 900 && !capped && view.tier < 2) { view.tier++; view.applyTier(); quick = 0; capped = true; } }
  };
  let capped = false;
  const close = () => { if (dead) return; dead = true; cancelAnimationFrame(raf); ac.abort(); boom.stop(); store(Math.max(best, sim.score)); view.dispose(); root.remove(); o.onExit(); };
  const handle: Handle = {
    sim, view, hud, bench, go, paused: false, hold: false, close, draw: () => draw(0),
    advance: (n, input) => { for (let i = 0; i < n; i++) { time += 1 / 60; step({ mx: 0, my: 0, fire: true, smash: false, rampage: false, skip: false, ...input }); if (i === n - 1 && !(input as { quietdraw?: number })?.quietdraw) draw(1 / 60); else view.idle(sim, time, 1 / 60); } },
  };
  raf = requestAnimationFrame(frame); return handle;
}
