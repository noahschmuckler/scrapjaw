# SCRAPJAW

Endless vertical salvage shmup. Pixel art. Rampage-style destruction.

**Status: M1, the vertical slice.** One biome (Orbital Slums), Flow legs, one boss (Haulmother), seven grafts (six plus the Haulmother's signature), the full durability / break / Husk / Mend loop, Rattle, HUD. No Rampage, relics, affixes, meta or saves yet (M2+).

## Run it

```
npm install
npm run dev        # play at the printed URL (phone or desktop)
npm test           # sim tests
npm run sim -- 42 30000  # headless bot run: seed, frames -> event log, stats, state hash
npm run build      # dist/ (game + sprites.html viewer)
SINGLE=1 npx vite build  # dist-single/index.html, everything inlined in one file
```

Add `#seed-1234` to the URL to replay the same run.

## Controls

| Action | Touch | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Move | drag left thumb (floating stick) | WASD / arrows | left stick / d-pad |
| Fire | auto-fire (AUTO toggles) | J (hold), F toggles auto | RT or A |
| Vacuum | hold VAC | K (hold) | LT |
| Smash | tap SMASH | L | B |
| Mend focus / pick a graft to replace | tap its HUD icon / card | 1-6 | bumpers |
| Keep mine (decline a swap) | tap KEEP MINE | X / Esc | |
| New run | NEW | R | Start |
| Debug overlay | DBG | ` or F3 | |
| Sound | SND | M | |

## How a run plays

The camera climbs through the slums. Each sector is three 60 second Flow legs, then the Haulmother. Wall turrets, drone waves, rammers and container bombs all telegraph before they hurt, and every enemy shot is the same hot pink.

- **Grafts** bolt onto six slots (Nose, Wing x2, Flank x2, Aft). You start with one Vulcan Pod. Salvage crates (the glinting cells in the structures) and the boss cache give more. A full slot slows time to 20% and asks which graft to replace.
- **Wear.** Weapons wear as they fire, the Ram when it hits, passives over time. A hit on a graft, or on the Core, puts Stress on a graft instead of taking a life. Cracks at 66%, smoke under 33%, flashing under 10%.
- **Break.** At zero the graft pops off as a Husk. Fly over it within 8 seconds to bolt it back on at 25%, or vacuum it for Scrap.
- **Mend.** Every 20 Scrap vacuumed restores 12 durability to the Mend-focus graft (the most worn one unless you pick another).
- **Bare Core.** With no grafts left, a hit Rattles you: Scrap and Cells spill and you get a moment of mercy. There is no death in M1.
- **Haulmother.** Two shield generators protect the core; break them, then the core. Three phases, then the wreck comes down and leaves a three-graft cache (the first kill always includes the Container Launcher).

The structures still work as in M0: bullets cannot hurt armor, so cut legs with the Smash and let the floors pancake.

## Layout

- `src/sim/` deterministic 60Hz sim, no DOM. `sim.ts` (ship, bullets, blasts, debris, vacuum), `world.ts` (scrolling cell window), `collapse.ts`, `slab.ts`, `gen.ts` (slum chunks, boss prefabs), `grafts.ts` (wear, Stress, break, Husk, Mend, pickups, cache roll), `enemies.ts` (enemies, turrets, bays, boss), `director.ts` (legs, waves, boss arena).
- `src/data/` `materials.json`, `grafts.json`, `enemies.json`, `bosses.json`, `tuning.json` (every TUNE number), `sprites.ts`.
- `src/render/` Canvas 2D renderer, atlas builder, presentation-only effects. `src/audio/` procedural SFX. `src/input/` keyboard, touch, gamepad.
- `tests/` collapse flood-fill, scrolling support, Slabs, damage rules, vacuum, wear math, Stress and hit resolution, break / Husk / reattach, Mend allocation, boss cache roll, swapping, Haulmother, determinism.

## Decisions made in M1 (flagged OPEN, easy to change)

- **You start with a Standard Vulcan Pod**, so the first hit is Stress, not a Rattle.
- **Salvage crates are the non-boss graft source** (two per leg), standing in for Wrecks and Sites.
- **Vulcan wears 1 per 30 shots**, not the spec's 12, to land in the 3-5 minute lifetime target.
- **A sector is 3 Flow legs of 60s, then the boss.** Threat goes up one per sector and scales Stress, enemy hp and boss hp only.
- **Enemies so far:** drones, wall turrets, rammers, container bombs. No Sappers yet.
- **The Haulmother does not move.** With a perfect-aim bot the fight runs about 45s; expect 60-90s by hand (TUNE: `coreHp`, shield generator hp).
- **Pinned at the bottom edge** strikes the Core every 0.5s and also tears it free of whatever pinned it.
- **Plate Rack soaks half the Stress** aimed at any other graft.

## Decisions made in M0 (flagged OPEN, easy to change)

- **Smash is directional.** It dashes where you are steering, straight up when idle. The spec says "forward"; sideways Smash is what makes cutting legs work with an up-only gun.
- **Your own blasts shove the ship but do not Rattle it.** Falling Slabs of 4+ cells do.
- **Collapse is throttled by a node budget per step, not by milliseconds.** A time budget would break "same seed, same run".
- **Slabs fall straight down and do not collide with each other**, only with the grid, the ship and bullets.
- **The atlas is packed at load, not at build.** Fine while the art is this small.
- Canvas 2D is comfortably fast here (sim about 0.005 ms/step headless); no WebGL needed yet.
