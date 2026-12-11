# SCRAPJAW

Endless vertical salvage shmup. Pixel art. Rampage-style destruction.

**Status: M2, the full loop.** Three biomes, three bosses, Sites, Wrecks, Rampage, Relics, all sixteen grafts, affixes, scoring and saved records. No Threat mutators, Titans, extra Cores or unlocks yet (M3).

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
| Keep mine (decline a swap) | tap KEEP MINE | X / Esc | X |
| Rampage (meter full) | tap the glowing meter | Space | Y |
| Spend Relics | RELIC | E | Select |
| New run | NEW | R | Start |
| Debug overlay | DBG | ` or F3 | |
| Sound | SND | M | |

## How a run plays

The camera climbs. A sector is Flow, Flow, Site, Flow, Wreck, Flow, Site, Boss; then the next sector starts in the next biome with Threat one higher.

- **Biomes.** Orbital Slums (glass, easy collapse), Foundry Ring (fuel pipelines that chain until a valve, fuel tanks, dripping slag vents), Frozen Hulks (brittle ice that cracks its neighbours when it shatters).
- **Grafts** bolt onto six slots (Nose, Wing x2, Flank x2, Aft). Weapons wear as they fire, passives over time, and a hit puts Stress on a graft instead of taking a life. At zero a graft pops off as a Husk: fly over it within 8 seconds to bolt it back on at 25%, or vacuum it for Scrap. A full slot slows time to 20% and asks which graft to replace.
- **Rarity and affixes.** Junk, Standard, Tuned, Prototype (two affixes plus one quirk) and Abomination (boss signatures). Affixes are trade-offs: Overtuned, Reinforced, Hot-wired, Greasy, Hungry, Volatile, Salvage-grade, Heavy.
- **Mend.** Every 20 Scrap vacuumed restores 12 durability to the Mend-focus graft (the most worn one unless you pick another).
- **Rampage.** Cells fill the meter. Trigger it for 8 seconds of a 1.5x Core, no wear, x1.5 damage, no Smash cooldown, plowing through any cell with 3 hp or less, double vacuum range; it ends in a shockwave that cracks every cell on screen.
- **Relics** (gold shards, from Sites and rarely from cells). One rerolls a boss cache while it floats; three fully restore the Mend-focus graft.
- **Sites.** The camera locks on a huge tower. Wreck it under 15% integrity, or dig out and kill every turret, before the clock runs out: a Relic and a Standard/Tuned graft.
- **Wrecks.** A derelict ship with three salvage crates (Junk/Standard grafts) in its holds.
- **Bosses.** Haulmother (container bombs; signature Container Launcher), Smelter-Eye (slag waves with one safe lane; smash vents to open more; signature Slag Cannon), The Gantry (magnetic claws that tear a graft off whole; cut the crane arms; signature Grab Arm). Break both shield generators, then the core.
- **Bare Core.** With no grafts left, a hit Rattles you: Scrap and Cells spill and the Havoc multiplier resets. There is no death.
- **Records** (best Altitude, best Tonnage, total Tonnage, boss kills) and the sound/auto-fire settings are kept in localStorage.

The structures still work as in M0: bullets cannot hurt armor, so cut legs with the Smash and let the floors pancake.

## Layout

- `src/sim/` deterministic 60Hz sim, no DOM. `sim.ts` (ship, bullets, blasts, debris, vacuum, Rampage), `world.ts` (scrolling cell window), `collapse.ts`, `slab.ts`, `gen.ts` (biome structures, Site, Wreck, boss prefabs), `grafts.ts` (wear, Stress, break, Husk, Mend, affixes, weapons and passives, Relics, rolls), `enemies.ts` (enemies, occupant cells, bosses), `director.ts` (sector sequence, Sites, waves, boss arena).
- `src/data/` `materials.json`, `grafts.json` (grafts, rarities, affixes, quirks), `enemies.json`, `bosses.json`, `biomes.json`, `tuning.json` (every TUNE number), `sprites.ts`. A new graft that reuses an existing weapon or passive kind is a JSON entry plus a sprite.
- `src/render/` Canvas 2D renderer, atlas builder, presentation-only effects. `src/audio/` procedural SFX. `src/input/` keyboard, touch, gamepad.
- `tests/` 77 sim tests: collapse, scrolling support for every biome's structures, Slabs, damage, vacuum, wear math and lifetimes, Stress, break / Husk, Mend, cache roll, affixes, every catalog graft, Rampage, Relics, Sites, all three bosses, determinism.

## Decisions made in M2 (flagged OPEN, easy to change)

- **Saves are records and settings only.** A run in progress is not saved; closing the tab ends it.
- **Bosses are stationary** cell structures (the Gantry does not walk). Order by sector: Haulmother, Smelter-Eye, The Gantry, matching their biomes.
- **Relics are one button.** If a boss cache is floating it rerolls (1 Relic, once); otherwise 3 Relics fully restore the Mend target.
- **A Site can be lost** (50 second clock): no reward, the run moves on.
- **Rampage makes the ship untouchable**, not just wear-free, and its end shockwave also clears enemy shots.
- **Gantry claws take a graft off whole** with its durability intact; fly over the Husk to bolt it back on.
- **Prototype quirks** ("one weird mechanic"): Twin (fires double, wears faster), Leech (kills mend it), Phoenix (survives its first break).
- **Hungry** gives its graft 0.1 durability per Scrap vacuumed, on top of normal Mend.
- **Item level** is the Threat a graft dropped at: +15% damage per level.
- **Ice "shards"** are the ripple of cracks through neighbouring ice, not sliding hazards.
- **Fuel pays Cells** only some of the time (40%), so the Foundry does not hand out a Rampage every 20 seconds.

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
