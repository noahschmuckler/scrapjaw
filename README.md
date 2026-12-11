# SCRAPJAW

Endless vertical salvage shmup. Pixel art. Rampage-style destruction.

**Status: M0, the toy.** One destructible tower, a Core ship that can move, shoot, Smash and vacuum, structural collapse, debris. No goals, no enemies, no grafts yet. Nothing else gets built until smashing this tower feels great.

## Run it

```
npm install
npm run dev        # play at the printed URL (phone or desktop)
npm test           # sim tests
npm run sim -- 42 7200   # headless bot run: seed, frames -> stats + state hash
npm run build      # dist/ (game + sprites.html viewer)
SINGLE=1 npx vite build  # dist-single/index.html, everything inlined in one file
```

Add `#seed-1234` to the URL to replay the same sequence of towers.

## Controls

| Action | Touch | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Move | drag left thumb (floating stick) | WASD / arrows | left stick / d-pad |
| Fire | auto-fire (AUTO toggles) | J (hold), F toggles auto | RT or A |
| Vacuum | hold VAC | K (hold) | LT |
| Smash | tap SMASH | L | B |
| New tower | NEW | R | Start |
| Debug overlay | DBG | ` or F3 | |
| Sound | SND | M | |

## How the toy plays

The tower stands on armored, anchored feet. Bullets chew through glass, plating and clutter and set off fuel and reactors, but cannot hurt armor. The gun only fires up, so the structural cut is the Smash: fly beside a leg and Smash sideways through it. Once nothing connects a section to an anchor it hangs for a beat, drops, and pancakes floor by floor. Falling Slabs shatter on the Core and Rattle you. Hold vacuum under the wreck to harvest.

## Layout

- `src/sim/` deterministic 60Hz sim, no DOM. `sim.ts` (ship, bullets, blasts, Slabs, debris, vacuum), `world.ts` (typed-array cell grid), `collapse.ts` (anchor flood-fill), `slab.ts`, `towergen.ts`, `rng.ts`.
- `src/data/` `materials.json`, `tuning.json` (every TUNE number), `sprites.ts` (palette-indexed text bitmaps).
- `src/render/` Canvas 2D renderer, atlas builder, presentation-only effects (particles, shake, hit-stop).
- `src/audio/` procedural WebAudio SFX. `src/input/` keyboard, touch, gamepad.
- `tests/` collapse flood-fill, Slab landing, mass conservation, damage rules, vacuum, determinism.

## Decisions made in M0 (flagged OPEN, easy to change)

- **Smash is directional.** It dashes where you are steering, straight up when idle. The spec says "forward"; sideways Smash is what makes cutting legs work with an up-only gun.
- **Your own blasts shove the ship but do not Rattle it.** Falling Slabs of 4+ cells do.
- **Collapse is throttled by a node budget per step, not by milliseconds.** A time budget would break "same seed, same run".
- **Slabs fall straight down and do not collide with each other**, only with the grid, the ship and bullets.
- **The atlas is packed at load, not at build.** Fine while the art is this small.
- Canvas 2D is comfortably fast here (sim about 0.005 ms/step headless); no WebGL needed yet.
