# Course variety: results

Branch `course/variety` (from `studio` 730b471, tag `arcade/golf-2`). "Before" is 730b471, run
from an untouched export of that commit. "After" is the branch head. All paths here are relative
to the repository.

## The fixed course (Casual, Real, and the title card)

The three holes from before are kept unchanged in `data/holes/classic/` for the golden physics
tests and the classic-hole tests. The game's holes are now `data/holes/hole1-3.json`:

| Hole | Par | Length | Tee / pin height | Shape |
|---|---|---|---|---|
| 1 | 3 | 167 m (plays about 151 m) | 16 m / 0 m | Downhill par 3 off a raised tee plateau. The green is over a pond sitting in a basin. Rocks, a big oak and a big pine by the green. |
| 2 | 4 | 356 m (plays about 317 m from the tee) | -2 m / 15 m | Uphill hockey stick right. A ridge crosses the fairway and there are hills on both sides. Tall pines line the inside of the corner, a big oak stands behind it, and the green sits on a plateau. Six rocks, including an outcrop. |
| 3 | 5 | 516 m | 11 m / 13 m | Double dogleg. A hollow lies in the landing zone and a pond sits on its own terrace at the second corner. An oak stands in play at the second turn, with pines and rocks. |

The title card's facts are computed from these holes: 3 holes, par 12, 1,039 m.

## Generator, 1,000 runs (9,000 holes)

Command: `ARCADE_FULL=1 npx vitest run tests/unit/arcadeGenerator.test.ts`

| | Retried | Failed | Mean | p99 | Max |
|---|---|---|---|---|---|
| Before | 0 (0.00 %) | 0 | 7.4 ms | 33.2 ms | 51.1 ms |
| After | 401 (4.46 %) | 0 | 8.2 ms | 30.7 ms | 57.1 ms |

The after run also passes the three new rules (`rocks`, `slopes`, `corridor`). Retries are
mostly a fairway or green too steep where noise and a mound add up. Validation got faster
(one surface look per search cell), which paid for the extra work.

Templates in 100 runs (900 holes):
- straight 332
- dogleg right 137
- dogleg left 124
- hockey stick right 84
- hockey stick left 86
- double dogleg 71
- S-bend 66

## Balance: the bot, 300 seeds (`tests/sim/bot.ts`, `BALANCE_SEEDS=300`)

| | Bank | Win rate | Mean holes | Over par per run | Pickup coins | Enemy coins |
|---|---|---|---|---|---|---|
| Before (730b471) | 7 | 40.7 % | 8.23 | 8.85 | 1.79 | 5.63 |
| After, bank 7 | 7 | 28.0 % | 7.80 | 10.82 | 3.46 | 8.01 |
| After, bank 9 (tried) | 9 | 43.3 % | 8.24 | 10.68 | 3.86 | 8.75 |
| **After, bank 8 (kept)** | 8 | **35.7 %** | 8.05 | 10.74 | 3.54 | 8.37 |

The new courses play about 2 strokes harder per run. The cost grows by act: hole 1 is +0.04
over par, the Meadow boss +0.46, the Links about +0.25 a hole, the Badlands +0.06 to +0.34. One
more stroke in the bank (`arcade.run.bank` 7 to 8) puts the win rate back in the 30-45 %
target. Every run reached act 2 and none went broke before hole 3. The CI band check
(`BALANCE_CI=1`, 30 runs) passes.

Full summaries:
- `bot300-before.json`
- `bot300-after-bank7.json`
- `bot300-after-bank9.json`
- `bot300-after-bank8.json`

## Tests

| Check | Before | After |
|---|---|---|
| `tsc --noEmit` | clean | clean |
| Vitest (full) | 878 passed, 3 skipped | 880 passed, 3 skipped (the golden physics tests unchanged and passing) |
| `build:single` | 2.40 MB | 2.42 MB (budget 3 MB) |
| Playwright (full, serial) | 67 passed, 4 skipped | 77 passed, 4 skipped (6.3 min; includes the merged first-visit specs and the new `courseVariety.spec.ts`) |
| Same-seed determinism | | `round.spec.ts` (identical `state()` at every step, twice) and `arcadeRun.spec.ts` (the whole run twice, same hash) pass |
| Generator CI job (1,000 runs) | pass | pass |
| Balance CI band (30 runs) | pass | pass |

Specs changed for the new course:
- `layout.spec.ts` now walks down the bag to the Pitching Wedge. Hole 1's tee club is now the 5 Iron.
- `arcadeRoam.spec.ts` now beats hole 1's plover when it picks a fight on the walk.
- `arcadeRun.spec.ts` now uses seed 6. The simple test golfer runs out of bank on seed 3 now, and wins 2 of seeds 1-11.
- The test golfer (`helpers/play.ts`) now swings for the plays-as distance to where the game aims. The hook's `ball.toAim` gives that distance.

The full suite rewrites screenshots in other evidence folders. Those were restored, not committed.

## Screenshots (1280x720, deviceScaleFactor 1)

These come from `tests/integration/courseVariety.spec.ts` (`@shots`).

Fixed holes. For each, the flyover at steps 20 and 160, then the tee view:
- `fixed-hole1-flyover-20.png`, `fixed-hole1-flyover-160.png`, `fixed-hole1-tee.png`
- `fixed-hole2-flyover-20.png`, `fixed-hole2-flyover-160.png`, `fixed-hole2-tee.png`
- `fixed-hole3-flyover-20.png`, `fixed-hole3-flyover-160.png`, `fixed-hole3-tee.png`

Generated holes, seed 20261209, one file per hole and view, named
`gen-20261209-hole<N>-<style>-{flyover-20,flyover-140,tee}.png`:
- hole 1, Meadow (downhill hockey stick)
- hole 2, Meadow (par 3 with geese)
- hole 5, Links
- hole 6, Links boss
- hole 7, Badlands
- hole 8, Badlands (uphill par 5 with a road and a crossing pond)

Arcade's first look:
- `arcade-hole1-tee-plover.png`: from the tee, the plover's marker over the landing zone, a pickup's glint and the trampoline.
- `arcade-hole1-plover-close.png`: the drive in flight past the circling plover, heading for the big corner oak.

From the merged title-card work:
- `title-arcade-first-visit.png`
- `arcade-first-run-tip.png`

Problems the screenshots showed, and what fixed each:
- Hole 1's tee view hid the pond behind the plateau's lip. The plateau was moved so the drop starts just in front of the tee, and the address camera now tips toward the ground ahead.
- The rocks looked flat. Placed rocks are now drawn 1.5 times taller, with matching collision.
- On generated uphill holes with a pond, the tee was dark and had no grass. Ground lower than the pond's level was being drawn as under water. The underwater look, grass and drops now apply only inside the pond's square.
- Geese showed two overlapping markers. Each gaggle now gets one marker.
