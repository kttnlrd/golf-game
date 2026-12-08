# Course format

Arcade's holes are generated in this same format (`docs/generator.md`).

Each hole is one JSON file, `data/holes/hole<n>.json`, imported by `src/game/holes/hole<n>.ts`
(so every build, the single-file one included, inlines it) and listed in order in
`src/game/holes/index.ts`. The TypeScript type is `Hole` in `src/game/types.ts`; the schema and
course rules are in `src/game/holes/validate.ts`; `src/game/holes/format.ts` writes the house
layout (small objects on one line, numbers to four places) that the editor's Save produces and a
test checks every file against.

## Coordinates

Metres on the ground plane. `x` runs right as you stand on the tee facing the hole; `z` runs
back toward the player, so the hole plays toward **negative z** (the tee is usually at `0, 0`
and a 150 m par 3's pin near `z = -150`). Heights are not in the file: the terrain is built from
`seed` and the shapes below (`src/game/course.ts`).

An **ellipse** is `{ "x", "z", "rx", "rz", "rot" }`: centre, the radius along its own first axis
(`rx`), the radius across it (`rz`), and `rot`, the turn in radians from the x axis toward +z
(optional, default 0). Radii are at least 0.5 m.

## Fields

| Field | Type | Meaning |
|---|---|---|
| `number` | whole number ≥ 1 | The hole's number; hole files are numbered 1, 2, 3 … in order. |
| `par` | 3, 4 or 5 | Par. Must match the length (see rules). |
| `notes` | text, optional | A line about the hole for people; the game ignores it. |
| `seed` | whole number | Seeds the terrain noise and the woods: the same seed and shapes always build the same hole. |
| `tee` | `{ x, z }` | Where the ball is teed. |
| `teeBox` | `{ x, z, w, d }` | The tee box: centre, width across x and depth along z (≥ 1 m). Flattened and drawn as tee ground. |
| `pin` | `{ x, z }` | The hole (cup). |
| `green` | ellipse | The green's outline. Bunker lips and the pond's bank are carved out of it; what is left is putting surface. |
| `greenSlope` | `{ back, side }` | The putting surface's tilt: rise per metre toward the back of the green (along the approach from the last fairway point to the pin) and toward the right of the approach. `0.018` is 1.8 %. Keep the total under about 2 %. |
| `fairway.points` | list of `{ x, z }`, at least 2 | The fairway's centre line, tee end first. The play line is tee → these points → pin; the hole's length and the camera's flyover follow it. |
| `fairway.halfWidth` | number ≥ 3 | Half the fairway's width in metres (the edge wobbles a little with noise). |
| `bunkers` | list of ellipses | Sand. Empty list for none. |
| `water` | ellipse or `null` | The pond (one at most), or `null` for a dry hole. |
| `bounds` | `{ minX, maxX, minZ, maxZ }` | The OB line: a ball resting outside it is out of bounds. Min below max on both axes. |
| `forest` | object, optional | The woods (below). Without it, the config's `forest.*` values apply. |
| `forest.count` | whole number ≥ 0, optional | How many trees are scattered round the hole (default `forest.count` from the config). They keep off the play corridor, green, pond and tee. |
| `forest.thinRight` | true/false, optional | Thin the scattered trees right of and behind the green (default true; hole 1's look). |
| `forest.clusters` | list of `{ x, z, r, n }`, optional | Clumps placed on purpose: `n` trees within `r` metres of the centre, kept off the fairway, bunkers, green and pond (a dogleg's corner). |
| `forest.clusters[].s`, `.kind` | number, `pine` or `round`, optional | A clump's tree scale (default 1; the spacing grows with it) and species (default: the style's mix). Tall pines (`s` 1.4–1.8) line doglegs. |
| `forest.big` | list of `{ x, z, s, kind? }`, optional | Specimen trees at scale `s` (2–3 is big), `pine` or `round`. Scattered or clumped trees under its canopy are taken out. Collision scales with the tree. |
| `elevation` | object, optional | The hole's shape in height, added to the terrain noise (`elevationFn` in `src/game/course.ts`). `tee` and `green` (metres, default 0): the ground is eased from the tee's height to the green's along the hole, level round both ends (a pond on a sloping hole sits on its own level terrace). `mounds`: a list of ellipses with `h` (metres; negative for a hollow) and optional `flat` (0–0.9: the share of the radius that stays level, a plateau); each is a bell inside its outline. Without `elevation` (the classic holes) the terrain builds exactly as before. |
| `rocks` | list of `{ x, z, r }`, optional | Boulders of radius `r` metres: hard, the ball ricochets off them (`rocks.*` in the config). The style's own small scatter is added off the play line. |
| `forest.trees` | list of `{ x, z }`, optional | Single trees placed by hand (the editor's + Tree), planted where given after all the others. |
| `forest.remove` | list of `{ x, z, r }`, optional | Takes out every scattered or clumped tree within `r` metres of each point (the editor's Remove on a grown tree). |
| `entities` | list, optional | Arcade only: hazards and other things placed on the hole, each `{ id, type, x, z, rot?, params? }`. `id` is unique in the hole; `type` is `barrel`, `trampoline`, `sprinkler`, `car_road`, `gust_zone`, `pickup` or `enemy_spawn`; `rot` is radians; `params` values are numbers, text, true/false or lists of numbers and override the type's config defaults. `car_road` needs `params.path` (`[x0, z0, x1, z1, …]`, at least two points). Types and params: `docs/hazards.md`. Casual and Real ignore it. |
| `greenModifier` | text, optional | Arcade only: a silly green, `waves`, `molehills`, `tilt`, `turntable` or `ice` (`docs/hazards.md`). Casual and Real ignore it. |

| `style` | `meadow`, `links` or `badlands`, optional | The hole's look (Arcade's acts, `src/game/style.ts`): terrain undulation, tree species and leaves, rocks, ground and grass colours, sky and fog, and the wind's range. Without it (every hand-made hole) the hole is `meadow`, which is exactly the original look. |
| `greenModifier` | `waves`, `molehills`, `tilt`, `turntable` or `ice`, optional | Arcade's silly green, shown on the tee (design/roguelite-scope.md 4.4). |
| `entities` | list, optional | Arcade's hazards, pickups and enemy spawns: `{ id, type, x, z, rot?, params? }`, the shape in `design/arcade-contracts.md` (`type` one of `barrel`, `trampoline`, `sprinkler`, `car_road`, `gust_zone`, `pickup`, `enemy_spawn`; `params` values are numbers, text, true/false or lists of numbers). |
| `params` | object, optional | Free-form markers (numbers, text, true/false): the generator writes `act`, `holeInAct`, `boss`, `template` and `retries`. |

Adding `forest.trees` or `forest.remove` never changes the other trees: they are applied after
the scattered and clumped trees have been grown from the seed.

## Rules

Two layers. The **schema** (`parseHole`) runs whenever the game imports a hole: wrong types,
missing or unknown fields throw a `HoleFormatError` naming each one by JSON path
(`$.fairway.points[2].x: must be a number`). The **course rules** (`validateHole`) build the hole
and check it; their limits are `validate.*` in `data/config.json` (explained in
`data/config-notes.md`):

| Rule id | Holds when |
|---|---|
| `pin-on-green` | The pin is inside the green's outline (not on its outer 15 %) and on putting surface, not a bunker's lip or the pond's bank. |
| `tee-safe` | The tee is in bounds, on its tee box, clear of every bunker and the pond, and reads as tee ground. |
| `fairway-in-bounds` | Every fairway point and the centre line between them stay half a fairway width inside the OB line. |
| `hazard-overlap` | Open water covers at most 12 % of the green's outline; at least 60 % of the outline stays putting surface; no bunker runs into the pond. (A bunker may bite into the green: the terrain carves round it.) |
| `rocks` | No rock on or within `validate.rockTeeClear` (4) m of the tee box, on the green, within its radius plus `treeCentreClear` of the play line, or in the pond or a bunker. |
| `slopes` | The tee box tilts at most `teeSlopeMax` (4 %); the putting surface at most `greenSlopeMax` (3.5 %) anywhere; the fairway's centre line at most `fairwaySlopeMax` (38 %, over 6 m; a pond's bank, a bunker's dip and the green's apron are skipped). |
| `corridor` | No tree trunk or 0.6 of a canopy, and no rock, within `corridorClear` (5) m of the fairway's centre line: a dogleg's corner is guarded, not blocked. |
| `trees-clear` | No tree stands on the tee box or the green, or within 3 m (or its canopy radius) of the play line. |
| `par-length` | Par 3 up to 250 m, par 4 from 250 to 470 m, par 5 beyond. |
| `completable` | From the tee, using the clubs' carries (and 80, 60 and 40 % of each) in directions fanned 70° either side of the line to the pin, the green is reached within par + 2 shots without ever coming to rest in water or out of bounds (flying over water or sand is allowed; trees are not modelled). Uphill plays longer and downhill shorter: the carry less the rise to the landing (`validate.elevationCarry` m a metre). |
| `entities` | Each entity's id is unique; it stands inside the OB line, off the tee box and at least `arcade.hazards.pinClear` (3) m from the pin; a car road's `params.path` (flat `[x0, z0, x1, z1, …]`, two points or more) stays inside the OB line; nothing but a `gust_zone` or a `car_road` stands on a moving silly green. |
| `course` | The hole list is numbered 1, 2, 3 … in order. |

Where they run: Vitest (`tests/unit/holeValidate.test.ts`, which also checks that each rule
catches a hole broken on purpose); `npm run validate:holes` (that file alone); and every build
(`npm run build`, `npm run build:single`), through the `validate-holes` plugin in
`vite.config.ts`, which fails the build on any issue. The dev server only warns, so the editor
can open a broken hole to fix it. A failing hole reads, for example:

```
hole validation failed:
data/holes/hole2.json [par-length] $.par: par 3 at 335 m: par 3 is up to 250 m, par 4 up to 470 m, par 5 beyond (this length is a par 4)
```

## The editor

On the dev server (`npm run dev`), add `?edit` to the address or press **E** in the game. It
shows the current hole from above (surfaces drawn from the same lookup the ball uses) with
handles: tee (takes its box along), pin, the green's centre (takes the pin along) and its two
radius handles (the `rx` one also turns it), each bunker's and the pond's centre and radii,
fairway points, clump centres, hand-placed trees and the two OB corners. Drag empty ground to pan,
wheel to zoom. Tools: + Bunker, + Pond, + Fairway point (inserted in the nearest segment),
+ Tree, Remove (a bunker, fairway point, clump, hand tree, the pond, or any grown tree). Par
can be stepped with − and +. The panel shows length, the par that length calls for, the fewest
shots to the green and every broken rule, each ringed on the map; click one to centre it.
**Save** downloads `hole<n>.json` and copies it to the clipboard: put it in `data/holes/`.
**Play** builds the edited hole in the running game. Ctrl+Z undoes; Esc or E closes. No build
carries the editor.

## Checking the hole change frees its resources

`window.courseEngine` (every build) has `resourceCounts()` (renderer geometries, textures and
programs, render targets, the scene's meshes and materials, audio buffers), `goToHole(n)` and
`nextHole()`. `tests/integration/courseEngine.spec.ts` visits holes 1, 2, 3, 1, 2, 3 and expects
each hole's counts on the second visit to equal the first.
