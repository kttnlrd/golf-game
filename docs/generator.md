# Arcade hole generator

Arcade (design/roguelite-scope.md 3 and 4.8) plays nine generated holes in three acts: Meadow,
Links and Badlands, three holes each, the third of each act a boss hole. The generator builds
each hole in the ordinary course format (`docs/course-format.md`), so the game, the validator and
the editor treat a generated hole like a hand-made one.

| File | What |
|---|---|
| `src/game/arcade/generator.ts` | `generateHole({ seed, act, holeInAct, par? }) → Hole`; `generateHoleDetailed` also returns the retries; `hashSeed` |
| `src/game/arcade/runCourse.ts` | `courseForRun(seed) → Hole[9]`, `generatedHoleForRun(seed, holeNumber)`, `parPlan(seed)`, `dailySeed(date)` |
| `src/game/style.ts` | A style's numbers: terrain, tree mix, wind range, ground palette, sky, leaves, rocks |
| `data/config.json` `arcade.generator` | Every tuning value (notes in `data/config-notes.md`) |
| `tests/unit/arcadeGenerator.test.ts`, `arcadeStyle.test.ts` | Determinism, the 1,000-run property test, par mix, act styles, entities, daily seed |
| `tests/integration/arcadeHoles.spec.ts` | A hole of each act in the game; shots in `production/qa/evidence/arcade-holes/` |

## Trying it

`?mode=arcade&gen=<seed>&hole=<1-9>` plays run `<seed>` from that hole (`gen=daily`: today's
daily seed). On the dev server add `&edit` (or press E) to open the hole in the course editor,
which shows its rules, length and fewest shots.

## Determinism

`generateHole` is pure. Its only randomness is a mulberry32 stream seeded from the input seed,
so the same `{ seed, act, holeInAct, par }` gives the same JSON on every machine and build
(until `arcade.generator` changes). A run derives each hole's seed with
`hashSeed(runSeed, 'hole', n)` and its pars with `parPlan(runSeed)`, so `generatedHoleForRun(seed, n)`
equals `courseForRun(seed)[n - 1]`, and the run branch can generate one hole at a time.
`dailySeed(date)` uses only the UTC year, month and day: everyone gets the same run all day.

## How a hole is built

1. **Par and length.** The run's pars come from one of `coursePars` (2/5/2, 3/4/2 or 2/4/3 par 3s,
   4s and 5s: par 35 to 37), shuffled so no act has three holes of one par and no boss hole is a
   par 3. A length is drawn inside the par's band (`length`), well inside the validator's par lines.
2. **Template.** The centre line is integrated from the tee at (0, 0) every 5 m from a heading
   function:
   - *straight*: a small starting angle and drift;
   - *dogleg left/right*: straight to the corner (`doglegCorner`, the drive's landing), then an
     eased turn of `doglegAngle`;
   - *hockey stick left/right* (par 4): straight for most of the hole, then a hard turn of
     `hockeyAngle` (60-85°) `hockeyFromPin` short of the pin;
   - *S-bend* (par 5): the heading swings as a cosine, so the fairway weaves one side of the tee
     line then the other, about 25 m each way;
   - *double dogleg* (par 5): a turn of `doubleAngle` at the drive's landing, then one back the
     other way `doubleSecondFromPin` short of the pin.
   Each act scales the turns by its `doglegScale` (1, 1.15, 1.3). Par 3s are straight; par 4s
   straight, doglegs or hockey sticks (`templates`); par 5s any but the hockey stick. The aim, the
   camera, the flyover and the bot aim at the corner, not through the trees (`src/game/aim.ts`).
3. **Green.** Round the end of the line, a little off centre, turned any way; tilted up toward
   the back and a touch across, at most 1.8 % (`maxGreenSlope`), so putting is fair before a silly
   green changes it.
4. **Fairway.** Points every `fairwayStep` from `fairwayStart` to `greenGap` short of the green.
5. **Water.** A par 5 may get a crossing pond `crossingFromPin` short of the pin (lay up or carry);
   on the Badlands a road may cross there instead. A par 3 may carry over water. Otherwise a side
   pond, by the green or beside the fairway, by the act's `waterChance`.
6. **Bunkers.** Greenside bunkers in slots round the green (front left and right, the sides, the
   back corners), tangent to its edge; fairway bunkers where the drive lands (through a dogleg's
   corner) and a par 5's lay-up; small pot bunkers (the Links). A bunker is dropped if it would
   crowd the pin, touch the pond, sit by the tee or overlap another.
7. **OB line** round the centre line, green and pond with `obSide` either side.
8. **Woods.** Scattered trees by the act's density (capped at `maxTrees`), a clump inside every
   turn so it cannot be cut (tall pines, `pineScale`, by the act's `cornerPines`), and side clumps.
9. **Elevation** (`acts[].elevation`): the hole plays downhill, uphill or level (`modes`, a
   `drop` of up to `maxGrade` of the length; the run's first hole always plays downhill off a
   raised tee). Then, by chance: a raised tee (`teeMound`), a plateau green (`plateau`, more often
   uphill), a ridge across the fairway (`ridge`), hills beside it (`sideHills`, `sideHill`: their
   foot stops short of the centre line), a hollow where the drive lands (`valley`), and a basin
   under any pond. Each mound's bank is capped by grade, so the fairway stays playable.
10. **Big trees and rocks.** `bigTrees` specimens (`bigTreeScale`, a pine by `bigPine`) inside a
    corner or by the green or landing zone, and `rocks` boulders (`rockSize`, an outcrop by
    `outcropChance`) on the outside of corners and the edges of the landing zones and green;
    all clear of the corridor and the play line.
11. **Check.** The hole is built (`buildCourse`) and run through `validateHole`: pin on the green,
    tee safe, fairway in bounds, hazard overlaps, trees off the play line, rocks, slopes (tee,
    green, fairway), the corridor, par by length, and the green reachable within par + 2.
12. **Silly green and entities**, by act (below), placed on the built course's surfaces: first the
    *first look* (a plover or geese just off the fairway where the tee shot lands, a par 3's by
    the green: a plover on the run's hole 1 and geese on hole 2 by `openers`, else
    `landingKinds`; and a pickup by the play line near it), then hazards off the green, water
    and sand; pickups in the rough; enemy spawns in the rough; everything clear of tree trunks,
    rocks and each other. Every Meadow hole has a trampoline at least. The entity rule is
    checked again.

A failed attempt is made again from `hashSeed(seed, 'retry', k)`, up to `maxAttempts`; the hole's
`params.retries` records how many it took. With the elevation, the hockey sticks and the rocks,
about 4-5 % of holes need a retry (mostly a fairway or green too steep where noise and a mound
add up) and none fails; see `production/qa/evidence/course-variety/` for the 1,000-run numbers.

## Acts

| | Meadow (holes 1-3) | Links (4-6) | Badlands (7-9) |
|---|---|---|---|
| Fairway half width | 16-19 m | 14.5-17 m | 13.5-16 m |
| Bunkers (mean) | 1.8 | 5.3 (pot bunkers) | 3.5 |
| Water | 40 % of holes | 40 % | 26 %, plus car roads |
| Trees | wooded (about 290) | sparse (about 60), mostly pines | dead trees, rocks (about 150) |
| Silly green | 54 %: waves, molehills | 77 %: waves, tilt, ice, molehills | always: turntable, tilt, ice, … |
| Hazards (mean) | 1.3: trampolines, sprinklers | 3.9: gusts, sprinklers, the odd barrel | 6.1: barrels, trampolines, roads, … |
| Pickups, enemies | 3, 0.8 (plover, gopher) | 4, 1.3 (plover, goose) | 5, 1.8 (gopher, goose, plover) |
| Boss hole | a silly green, a goose | a silly green, a goose | a silly green, the groundskeeper |

A boss hole (`params.boss`) always has a silly green, one hazard more than its act, and an
`enemy_spawn` of its act's `bossEnemy` behind the green (`params.boss: true`); the Badlands boss
is the groundskeeper.

Entities follow `design/arcade-contracts.md`, with the hazard runtime's parameter names and
units (`docs/hazards.md`): `barrel` `blastRadius` (m); `trampoline` `restitution`; `sprinkler`
`radius`, `strength` (m/s² push), `period` (s); `gust_zone` `radius`,
`strength`, `period`; `car_road` `path`, `speed`, `cars`; `pickup` `kind` (and `item` for a
`ball`: a special ball id); `enemy_spawn` `kind`. The generator only places them. In a run the
hazard runtime (`src/game/entities/`, `docs/hazards.md`) plays the hazards and the silly green;
pickups and enemy spawns stay inert until the walk and enemies branches register them. The
run's cursed hazard factor (Lucky Charm: `hazards` x2) scales the hazards' strength in play,
not where they are placed, so a seed (and the daily run) is the same course for everyone.

## Act styles

A hole's `style` (`meadow`, `links`, `badlands`) drives its look and a little of its play
(`arcade.generator.styles`):

- **Terrain** (`styles.*.terrain`, over `terrain.*`): the Links' dunes (bigger, shorter hills and
  more hummocks off the fairway), the Badlands' broken ground. Heights are physics too, so these
  are in `buildCourse`.
- **Trees** (`trees`): the species mix; the Badlands are mostly code-built dead trees (a bare trunk
  and forked limbs, a thin canopy for the ball). Leaves take the style's `foliage` colours.
- **Rocks** (`rocks`): the style's scatter of small lumps (most on the Badlands), kept 12 m clear
  of the play corridor, plus the hole's own `rocks`. All are physics now (`buildCourse` lists them;
  the ball ricochets off them) and drawn as one instanced mesh (`src/world/rocks.ts`).
- **Ground and grass** (`ground`): the ground shader's and grass blades' palette, now uniforms.
- **Sky** (`sky`): fog colour and distances, the sky's turbidity and rayleigh, the land's bounce
  light. The minimap's rough takes the palette too.
- **Wind** (`windKmh`): the Links blow 8-30 km/h, the Badlands 4-24 (hand-made: 0-20).

A hole without a style, or `meadow`, gets the original values themselves, so hand-made holes
build and render exactly as before (`tests/unit/arcadeStyle.test.ts`; the golden and height tests
are unchanged).
