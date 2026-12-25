# SCRAPJAW

Endless vertical salvage shmup. Pixel art. Rampage-style destruction.

**Status: M4, polish (first pass).** Parallax backdrops per biome, lit and shadowed structure edges, engine trail, a layered chiptune loop that builds with Havoc, phone haptics. Earlier: Six biomes, six bosses, then procedural Titans, loop mutators, Threat scaling, Sappers and Elites, nineteen grafts, three Cores, paint jobs and unlocks.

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

## Modes

The game opens on a title screen: **Campaign**, **Endless Run** (the original mode), **Boss Lab** and **How to Play**. `#run` in the URL skips straight to an endless run, `#lab` to the Boss Lab.

### Campaign

You are a dead debtor stored in a ship Core, bought at auction by THE TALLY to demolish the Heap, a dead orbital city. Fourteen contracts in order (replayable): a training flight, Demolition Sites, Havoc / Rampage / Tonnage targets, and the six bosses. The story is told in the contract briefs and in the statement of account after each flight.

- **Start** in the hangar with one Junk Wrecking Ram and nothing else. Fit grafts to the six hardpoints in the Workshop, read the contract, fly.
- **In the field** grafts are not bolted on: flying over one stows it in the hold. You fly with what you fitted. Three Rattles and you are towed home with your stowed grafts and half your scrap and Cells. Meeting the goal does not end the flight: an EXIT portal opens at the top of the screen, and flying into it asks "are you sure" before leaving (the pause menu can also leave with the haul).
- **Workshop.** The ship is drawn with its six hardpoints around it. Tap a hardpoint and the list below shows only the grafts that fit it, each with a quality colour, quality pips and level; tap one to look, tap again (or FIT HERE) to fit it. FUSE two of the same graft at the same quality into one of the next quality (costs scrap; the top tier also costs a Relic). TUNE raises a graft's level with Cells (+15% damage per level). MELT turns a graft into scrap. The hold takes 42 grafts.
- **Steeper bosses.** Core hit points grow 1.3x per Threat (past the 255 cap the core is plated instead), guns, bays and bursts fire about 10% faster per Threat, bursts gain shots, and repair-wing reserves grow with Threat.
- **Sites draw fighters.** A Site goes through five fighter-wave stages across its clock: each stage brings waves sooner, with a wider drone V and extra rammers. Campaign Sites get a longer clock and an easier wreck line in the early chapters.
- **Havoc builds in steps.** Each level costs more breaks than the last (15, 25, 40, 60, 85, 115, 150, 190), a single frame can bank at most two (so one big collapse does not jump the meter), and a level must be held 2.5 seconds before the next. The fastest climb to x9 is a little over 20 seconds. Left alone it cools one level at a time; a Rattle still resets it. Tunables: `tuning.havoc.steps` / `perFrame` / `levelHold` / `stepDownFrames`.
- **Heat.** Havoc draws attention, shown as up to five stars under the Havoc counter (x2, x4, x6, x8, x9). Each star brings pursuit squads sooner and bigger; three stars add rammers, four put an Elite in the lead, five make the whole squad Elite. It applies in every mode, and stands down while a boss or a Site has the camera locked (they bring their own trouble). Tunables: `tuning.havoc.heatAt` / `heatPeriod` / `heatQuicken`.
- **The debt only rises.** Every credit carries a 110% handling fee, so it cannot be paid down. Lifetime debt sets your company grade (Staff tab): Senior Debtor issues the Ram Core hull, Asset of Note opens the special contract MOST WANTED (hold three stars of heat), Key Liability issues the Spindle Core, Pillar of the Ledger opens THE AUDIT (a Titan), and Employee of the Month (whoever owes the most on the staff debt board) gets a fourth Rattle before the tow. Grades are in `GRADES` in `src/game/campaign.ts`.
- **The story does not end the game.** After the fourteenth contract the debt keeps running and three **open contracts** are always posted. They are generated: one to three stages mixed from tonnage, Havoc, Rampage, heat, one or several Demolition Sites, a boss cap, or a bounty. Rattles and the hold carry across stages. Completing one posts a new one; Threat starts at 5 and rises every three jobs with no ceiling. Past Threat 6 (`tuning.boss.hpThreatCap`) nothing gets tougher: boss cores, bounties and fighters keep their Threat 6 health, and the extra Threat buys numbers instead. Waves widen, bosses call escort squads during the fight (bigger and sooner per Threat, rammers from +3, an Elite leader from +4; `tuning.boss.escort*`), and bounties bring drones.
- **Bounty.** The target is a fighter that does not fly past: it holds the top half of the screen, shadows you, and cycles a wide aimed fan, a ring and a rapid burst. Below half health it speeds up; a rogue drone calls escorts, a renegade pilot (someone who hacked themselves free of the company, flying your own hull) makes low passes. The sky is kept clear for the duel. It drops three grafts and a Relic. Stats are the `rogue` and `renegade` entries in `enemies.json` plus `tuning.boss.bountyHpPerThreat`.
- Tunables: `tuning.campaign` (hull, fuse and tune costs, site clock and goal per chapter), `tuning.boss.ratePerThreat` / `rateMin` / `reserveMax`, each boss's `hpPerThreat`, `tuning.run.siteWaveStages` / `siteWaveQuicken`. Contracts and story text are in `src/game/campaign.ts`.
- `npx tsx scripts/campaign.ts [seed] [tries]` flies the whole campaign with the test bot.

### Ascent 3D

`ASCENT 3D` on the title screen (or `#ascent`, `#ascent-3` for round 3, `#ascent-3-42` for round 3 with seed 42).
Scrapjaw's playfield rolled into a shaft, seen from inside, climbing away from a planet through a graveyard of dead ships.

- **Anvil Reach.** Between rounds the ship stands on a pad inside a drum hangar while its crew works on it. FIT THE SHIP spends
  scrap on grafts (fit, weld, swap, mend) and on the hull (plates, Smash recharge, nose cannon); tap the part on the ship or its
  slot. What you fit is what you fly: nothing found in flight adds or swaps a graft (rich finds are heaps of scrap), and none
  can be torn off. A graft soaks a few hits; worn out, it stays on and works but soaks no more until scrap or the yard mends it.
  PICK A HULK offers three contracts. LAUNCH flies you out past the station.
- **Contracts.** A deep crew has walked each hulk first and prepped it for stripping. You make the last pass, against a tonnage
  quota. Their report changes the climb: spars already cut, charges left in, a nest found, bulwarks drained and so on. Meeting the
  quota pays in full plus a bonus; missing it pays by the ton. The list is `PREPS` in `src/ascent/yard.ts`.
- **Up is up.** Every round opens looking back down at the planet, with wreckage falling past and burning up, before the camera
  swings round to look up the shaft. Whatever comes loose above you therefore falls toward you.
- **Bulwarks** (yellow and graphite, on hover engines) carry everything rusty. They are tough, but nothing in the shaft is
  unbreakable: guns wear the plate down (it glows as it goes), a tapped Smash bores a hole, a charged one or a Wrecking Ram goes
  clean through, and a Rampage grinds through without slowing. An engine goes with the plate it hangs from. A bulwark stays up
  until its last engine dies, then the whole structure comes down; cut off a piece with no engine under it and that piece falls.
  If you meet one nose first and do nothing, the ship slides off its nearer edge.
- **Smash** folds the ship into a riveted iron ball with a toothed track round it. While it is shut nothing hurts you: it rolls
  through what it touches and eats shots, which feed the Rampage meter. The white ring is how long it has left. When the plates
  hinge open and you see the ship, you are exposed again. Charged it glows orange; in a Rampage it stays shut and turns gold.
- **Shots and salvage.** Enemy shots are round, red and spiked, are aimed once and never turn. Scrap (gold nuts) and cells (green
  cans) do not glow, and trail a line to the ship when the magnet has them.
- **Moths** sleep on the hulks with their wing lights blinking. Your searchlights, your nearness, or losing their perch wakes them.
- Every third round ends with the Lantern Queen, who sleeps in front of the gate.

The rules are in `src/ascent/sim.ts` and `src/ascent/yard.ts` (pure and seeded, tested in `tests/ascent.test.ts`), every number worth turning in
`src/ascent/tuning.ts`, and the picture in `src/ascent/view/` (`dock.ts` is the hangar and the exit flight): all models, surfaces and lights are built in code, with no asset files.
`npx tsx scripts/ascent.ts 1-4 6` flies seeds 1 to 4 through six rounds with a simple pilot and prints how it went.
On a phone it starts at medium picture quality and steps down by itself if the frame rate drops.

## Controls

| Action | Touch | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Move | drag left thumb (floating stick) | WASD / arrows | left stick / d-pad |
| Fire | auto-fire (AUTO toggles) | J (hold), F toggles auto | RT or A |
| Smash | tap SMASH: dash where you steer. Hold and drag to aim, let go to hit. Hold longer to hit harder | L (hold to charge) | B (hold to charge) |
| Mend focus / pick a graft to replace | tap its HUD icon / card | 1-6 | bumpers |
| Keep mine (decline a swap) | tap KEEP MINE | X / Esc | X |
| Rampage (meter full) | tap the glowing meter | Space | Y |
| Spend Relics | RELIC | E | Select |
| New run | NEW | R | Start |
| Hangar (Core, paint, records; pauses the run) | SHIP | H | |
| Debug overlay | DBG | ` or F3 | |
| Sound | SND | M | |

## How a run plays

The camera climbs. A sector is Flow, Flow, Site, Flow, Wreck, Flow, Site, Boss; then the next sector starts in the next biome with Threat one higher.

- **Biomes.** Orbital Slums (glass, easy collapse), Foundry Ring (fuel pipelines that chain until a valve, fuel tanks, dripping slag vents), Frozen Hulks (brittle ice that cracks its neighbours when it shatters), Hive Derelict (flesh that grows back beside living flesh; nests that hatch mites), Cathedral Station (vaults, wheel windows and mirrors that bounce bullets back), Reactor Graveyard (reactor casings everywhere: huge chain blasts).
- **Grafts** bolt onto six slots (Nose, Wing x2, Flank x2, Aft). Weapons wear as they fire, passives over time, and a hit puts Stress on a graft instead of taking a life. At zero a graft pops off as a Husk: fly over it within 8 seconds to bolt it back on at 25%. If you have filled its slot in the meantime, it is cashed in for Scrap instead. A full slot slows time to 20% and asks which graft to replace.
- **Rarity and affixes.** Junk, Standard, Tuned, Prototype (two affixes plus one quirk) and Abomination (boss signatures). Affixes are trade-offs: Overtuned, Reinforced, Hot-wired, Greasy, Hungry, Volatile, Salvage-grade, Heavy.
- **Mend.** Every 20 Scrap vacuumed restores 12 durability to the Mend-focus graft (the most worn one unless you pick another).
- **Synergies (`synergies` in `grafts.json`).** Fit two *different* grafts from a set and its bonus switches on (banner, and the set's name down the left edge of the HUD); a third member doubles it. Damage and fire-rate bonuses apply to the member grafts, the rest to the whole ship. GUNLINE (Vulcan, Scatter, Spitter, Drone Bay: fire 15% faster), SIEGE TRAIN (Mortar, Launcher, Slag Cannon: +25% damage), BRAWLER (Ram, Saw, Orbit Blades, Afterburner: blades +50%, Smash recharges 20% faster), IRONCLAD (Plate, Shroud, Ram, Saw: every graft wears 20% slower), SCAVENGER (Magnet, Grab Arm, Spitter: vacuum +50%), HIVE MIND (Drone Bay, Brood Sac: +50% damage), OVERLOAD (Rail, Arc, Meltdown: +30% damage). The Workshop lists the fitted loadout's sets and, for the selected graft, which sets it counts toward.
- **Relics.** Gold drops from Elites, wrecked Sites, bounty targets and (rarely) heavy cells; you hold up to 9. In flight, 3 Relics fully repair your most worn graft (or the Mend-focus one), and 1 Relic rerolls a boss cache once. Unspent Relics come home to the Hangar, where fusing the top rarities costs one. While they can be spent a gold frame runs round the screen (it pulses when a graft is under 35%) and the RELIC button glows; while Rampage is ready the frame is cyan with running lights.
- **Rampage.** Cells fill the meter. Trigger it for 8 seconds of a 1.5x Core, no wear, x1.5 damage, no Smash cooldown, plowing through any cell with 3 hp or less, double vacuum range; it ends in a shockwave that cracks every cell on screen.
- **Relics** (gold shards, from Sites and rarely from cells). One rerolls a boss cache while it floats; three fully restore the Mend-focus graft.
- **Sites.** The camera locks on a huge tower. Wreck it under 15% integrity, or dig out and kill every turret, before the clock runs out: a Relic and a Standard/Tuned graft.
- **Wrecks.** A derelict ship with three salvage crates (Junk/Standard grafts) in its holds.
- **Bosses.** Haulmother (container bombs; signature Container Launcher), Smelter-Eye (slag waves with one safe lane while its shield is up; smash vents to stop them; signature Slag Cannon), The Gantry (magnetic claws that tear a graft off whole; cut the crane arms; signature Grab Arm). Break both shield generators, then the core. Then Brood Hulk (regrowing flesh; burst its four nests; signature Brood Sac), Choirwheel (two rings of orbiters soak your shots; signature Orbit Blades) and Reactor Heart (its shutters only take damage while open; signature Meltdown Core).
- **Titans.** From sector 7 every boss is a Titan: the left half of one boss welded to the right half of another along the core, with one modifier (two from the third loop): Frenzied, Armored or Swarming. Its cache has even odds of a signature from either half.
- **Loops and mutators.** Each time the six biomes loop, one more mutator joins for the rest of the run: Regrowth (plating grows back), Fog, Heavy Gravity, Double Fuel, Sapper Season.
- **Threat.** +1 per sector: more Stress per hit, tougher enemies and bosses, 6% more waves per Threat (capped at +60%). Sappers arrive from Threat 1: one latches onto a graft and pries it off whole after 3 seconds unless you Smash. From Threat 2 some wave leaders are Elites (triple hp, fan shots, drop a Relic).
- **Cores.** Maw (the default), Ram (Smash +4 and 35% faster, everything fires 30% slower, shorter vacuum; unlock: 3 boss kills), Spindle (smaller, 20% faster, 15% less wear, much shorter vacuum; unlock: Altitude 2500). Paint jobs unlock at Altitude 1000, 3000 and 6000.
- **Signature grafts** join the ordinary drop pool for good once you have worn one.
- **Bare Core.** With no grafts left, a hit Rattles you: Scrap and Cells spill and the Havoc multiplier resets. There is no death.
- **Records** (best Altitude, best Tonnage, total Tonnage, boss kills, signatures found), the chosen Core and paint, and the sound/auto-fire settings are kept in localStorage.

The structures still work as in M0: bullets cannot hurt armor, so cut legs with the Smash and let the floors pancake.

## Layout

- `src/sim/` deterministic 60Hz sim, no DOM. `sim.ts` (ship, bullets, blasts, debris, vacuum, Rampage), `world.ts` (scrolling cell window), `collapse.ts`, `slab.ts`, `gen.ts` (biome structures, Site, Wreck, boss prefabs), `grafts.ts` (wear, Stress, break, Husk, Mend, affixes, weapons and passives, Relics, rolls), `enemies.ts` (enemies, occupant cells, bosses), `director.ts` (sector sequence, Sites, waves, boss arena).
- `src/data/` `materials.json`, `grafts.json` (grafts, rarities, affixes, quirks), `enemies.json`, `bosses.json`, `biomes.json`, `cores.json` (Cores and paints), `tuning.json` (every TUNE number, the mutator list), `sprites.ts`. A new graft that reuses an existing weapon or passive kind is a JSON entry plus a sprite.
- `src/render/` Canvas 2D renderer, atlas builder, presentation-only effects. `src/audio/` procedural SFX. `src/input/` keyboard, touch, gamepad.
- `tests/` 101 sim tests (the M3 ones cover regrowth, nests, shutters, mirrors, Sappers, orbiters, Elites, the three new signatures, Titans, mutators, density and Cores); the earlier ones: collapse, scrolling support for every biome's structures, Slabs, damage, vacuum, wear math and lifetimes, Stress, break / Husk, Mend, cache roll, affixes, every catalog graft, Rampage, Relics, Sites, all three bosses, determinism.

## Boss Lab

For balance testing. SHIP, then BOSS LAB (or `B` in the hangar, or `#lab` in the URL): pick a graft for each hardpoint, a quality for all of them, a boss (the six, or a Titan) and a Threat, then FIGHT. The approach is skipped, a clock runs from arena lock, and the result (seconds, Rattles, grafts broken and left) is shown back on the lab screen. NEW restarts the same fight. Nothing in the lab touches records or unlocks.

## M4 polish (first pass)

- **Backdrop** (`src/render/backdrop.ts`): per biome, a dithered nebula and the dark shapes of far wrecks, in parallax, a few shades off the background colour so play-field things still read first. Near stars twinkle.
- **Structure edges**: cells facing open space get a lit top/left and a shaded bottom/right, and open space under a structure sits in its shadow. Neighbour-aware, redrawn only where cells change.
- **Music** (`src/audio/music.ts`): sequenced live on the WebAudio clock. Bass and kick always; hats and snare from Havoc x2; arpeggio from x4; lead from x6 or in a Rampage. Boss fights change the progression and drive the bass. One key per biome. The SND button cycles SND (all) / SFX (no music) / OFF.
- **Haptics**: short buzzes on Smash, Rattle, graft break/attach, core breaks and boss kills where the browser supports vibration (Android; not iOS Safari).
- **Performance**: measured, nothing needed changing. Sim step ~0.03 ms; an emulated phone at 4x CPU throttle holds 60 fps with the debris budget full (1500).
- OPEN: boss fights still run longer than the spec's 60-120 s target on the later bosses (bot: 1-5 min). Tactic densities live in `src/sim/tactics.ts`; `tuning.boss.hold`, `deck`, `breakaway`, `looseHp`, `pull`, `mineCap`, `mineFuse`, `podCap` are the levers.

## Decisions made in M3 (flagged OPEN, easy to change)

- **Pickup is automatic.** There is no vacuum button: debris within vacuum range (56 px, more with a Magnet Coil, a Rampage or by Core) drifts in from any side, with no speed penalty. Husks are not pulled in: you still have to fly after a broken graft. The Maw Core's edge is that the other two Cores reach less far.
- **Smash charges.** A tap is the old Smash. Held past 0.13s it charges for 0.67s: up to double Ram power, a wider swing and a dash about half as long again. On touch, dragging the Smash thumb aims it; on keys and gamepad it goes where you steer. SMASH is the big thumb button.
- **Bosses reinforce themselves, but the shield is a one-time thing.** A boss is the head of something bigger: its neck runs up off the top of the screen. Break every shield generator (or nest, or shutter) once and the core is open for the rest of the fight; nothing re-shields it. After `tuning.boss.exposeFrames`, and at once on every core break (each quarter of core hp), it lowers a reinforcement wing from its reserve. Wings come in three kinds, in an order drawn per fight: a **battery** (more of the boss's own guns), a **door** (a breakable bulkhead across the channel under the core) or **pods** (a ring of orbiting pods that soak shots and snipe). None of them carries a shield.
- **Boss tactics (`src/sim/tactics.ts`).** When the shield goes down the boss starts on a deck of `tuning.boss.deck` (4) attacks drawn at random for that fight from eight, always including its own signature one (`tactic` in `bosses.json`). It moves to the next card at every core break and whenever one has run `tuning.boss.hold` frames (13 s), with a `lull` (1.5 s) and a banner naming the new attack: SPIRAL BARRAGE (rotating arms from the core), SLAG CURTAIN (rows with one wandering gap), CROSSFIRE (flagged lanes from the side walls), KILL VOLLEY (aimed fans in pairs), MINEFIELD (mines that park in the arena and burst unless shot), GRAVITY WELL (pulls the ship up toward the hull, then lets go), SCRAMBLE (fighter squads), GUARD RING (orbiting pods). The Smelter-Eye's vent waves now run only while its shield is up and it still has vents.
- **Core breakaway.** Half of all fights (`tuning.boss.breakaway`), the core tears out of the hull at its last quarter and flies under it; the deck's attacks come from wherever it is, at two thirds the pace, and it keeps `tuning.boss.looseHp` (half) of what it had left. Kill it and the hull falls as before.
- **Bosses have a bulkhead keel.** The two leading (bottom) cells of every boss column are bulkhead: 18 hp, +20% per Threat up to 48, hurt by bullets. It stops a boss being sliced in half in a second (TUNE: `enemy.bulkhead*`, the `bulkhead` material).
- **Titans are welded halves**, not a new procedural generator: left half of one boss, right half of another, aligned on the core, loose parts pruned. Attack timers take the faster of the two.
- **Boss core hp stops growing around Threat 3** (a cell tops out at 255 hp); later Titans get harder through modifiers, Stress and enemy hp instead.
- **The Choirwheel's rings are orbiting enemies**, not rotating cells: they soak shots and fire back, and have to be shot through or thinned out.
- **One mutator per loop, picked at random, and they stack.** Fog hides the top third of the screen and is presentation only.
- **Mirrors** throw back at most one shot every 0.2s however fast you fire; blasts, the Rail Lance and the Smash break them.
- **Flesh pays less Scrap** (40% chance per cell) because it regrows and could be farmed.
- **A Bare Core cannot be sapped**: with no graft to pry, a Sapper just rams.
- **Elites** are a tougher wave leader with a fan shot and a Relic drop, nothing more elaborate.
- **Cores change numbers, not rules.** A Core picked in the hangar applies from the next run; paint applies at once.
- **Unlocks come from lifetime records** (boss kills, best Altitude). There is no currency.
- **Meltdown Core** burns out in about 80 seconds of holding fire; that is the point of it.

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
