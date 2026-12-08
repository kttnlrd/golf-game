# Merge-2: roam + enemies + the realistic golfer on `studio`

`studio` merged three branches from `arcade/golf-1`. The result is tagged `arcade/golf-2`.

| Merge | Branch | What it brought |
|---|---|---|
| df7611e | `arc/roam` | free-roam walk (flow `roam`), pickups, 7 special balls, GolferBody, knockGolfer, the pace pressure and the sun bar |
| 571ffac | `arc/enemies` | plover, gopher, geese, the groundskeeper boss, `combat` on the swing meter |
| ba14754 | `art/golfer` | the MakeHuman GLB golfer (`golferModel.ts`), `flow.downswingTime` 0.44, `golferLod` |

## How the conflicts were resolved

- **One GolferBody.** `src/game/golferBody.ts` is the single module: `createGolferBody`, `knockHeading`, `startKnock` and `stepKnock`. The session keeps one `session.golfer`, which `updateBody()` sets each step:
  - in the roam, from the roam
  - in a walk, from the walk
  - in a fight, where he stands
  - otherwise, at his stance at the ball

  The enemies' own body and the roam's private body are gone.
- **One knock.** `knockGolfer(dir: number | {x, z}, strength)` takes the roam's yaw or the enemies' direction vector.
  - In the roam or a fight, it pushes the roam (so trees and water stop him).
  - Otherwise it starts a body knock.
  - Either way it emits one `knock` hazard event.
  - `session.stagger` (0–1) drives the views' stagger.
- **One pressure.** See below. The sun bar (`session.pressure`) and the enemy director read the same getter.
- **Flow.**
  - `roam` and `combat` are linked both ways.
  - A fight started from the roam goes back to the roam, facing the enemy.
  - Every check that was for `walk` now includes `roam`: enemy aggression, the director, the hazards' golfer, mower sounds and hints.
  - Nothing acts at address, in the swing or in flight: enemies are aggressive only in walk, roam and combat. They keep moving, without attacking, while the ball flies.
- **Special balls and enemies.**
  - The boom ball's blast now goes through the entity registry's new `blastParts` hook. Every enemy body in the radius takes damage and is knocked outward, more strongly nearer the centre (`arcade.enemies.boom`). A blast defeat pays its coins.
  - The ghost ball has no resting ball for enemies to target, so the plover and the gopher ignore it.
  - The plover still pecks a special ball.
- **Golfer animation:**
  - **Roam:** idle, `walk_slow` or `walk`, chosen by roam speed, including the auto "To ball" walk. The playback rate is capped, with a forward lean when running.
  - **Pickup:** a `pick_up` stoop layered over the walk.
  - **Fight:** a partial `swing`. Holding winds up; on release it strikes down to impact and on into a short follow-through (`attackTime`).
  - **Stagger:** a procedural sideways wobble while knocked. This also works on the simple fallback golfer, which already had the enemies' attack pose.
  - **The swing:** still synced to the meter (`downswingTime` 0.44).
- **Camera turn.**
  - In the roam, A/D (and ←/→) now turn the camera heading at `arcade.walk.keyTurnRate` (2.4 rad/s) while W/S move.
  - Gamepad and touch still move by stick or drag direction, as before.
  - The fight camera faces the golfer's heading toward the enemy.
- **Config.**
  - `arcade.enemies` lost its own `walk` and knock-seconds overrides; the roam's `arcade.walk` values win.
  - `arcade.enemies.pressure.spawnAt` was re-tuned for the new curve (see below).

## The unified pressure

`src/game/roam.ts` `pressureAt(t, par)`, read through `session.pressure` (Arcade only; 0 otherwise):

```
f = clamp((t - gracePerPar * par) / ((fullPerPar - gracePerPar) * par), 0, 1)
pressure = f ^ curve          // arcade.walk.pace: gracePerPar 12, fullPerPar 40, curve 1.5
```

- `t` is the hole's pace clock, `session.paceT`. It runs at address, in the swing, in flight, while rolling and settling, and in walk, roam and combat. It does not run in the flyover, cards or menus.
- Enemy spawn thresholds are `arcade.enemies.pressure.spawnAt` = **[0.12, 0.36, 0.68]**. They were [0.34, 0.67, 1] on the enemies branch's linear clock (a 45 s grace, then a 90 s ramp).
- On a par 4 the spawns come at about 75 s, 105 s and 135 s, close to where they were before.

## Verification

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| Vitest (full) | 42 files, 872 passed, 3 skipped |
| Playwright (full, serial) | see the final report (65 specs before balance; re-run at the end) |
| `npm run build:single` | `dist-single/index.html` 2,395.34 kB (gzip 820.82 kB), under the 3 MB budget |
| Golden physics tests | `tests/unit/golden.test.ts` unchanged since `arcade/golf-1` |

### Determinism

The hook's full-run checks each play the same seed twice in the spec. The spec was then
run again in a second invocation. Every run gave the same hash:

| Run | States | Hash | Result |
|---|---|---|---|
| Arcade run, seed 3 (`arcadeRun.spec.ts`) | 24965 | `c31802704581572c` (both invocations) | won, bank 4, coins 7, score 22, holes [3,5,5,4,4,3,3,7,4] |
| Casual round, seed 5 (`round.spec.ts`) | 7283 | sha256 `aa6e4f7301196c43` (both invocations) | [5,4,5] |

## Screenshots

Taken with `SHOTS=1 npx playwright test merge2Shots` (seeded, manual stepping):

- `title-card.png`: the title card with Arcade selected.
- `roam-realistic-golfer.png`: walking the roam with the realistic golfer (W, a turn on D).
- `combat-goose.png`: a fight with a goose, mid-swing, with the geese and a plover in view.
- `pickup-collected.png`: the stoop over a coin pickup (+4 coins).
- `boom-ball-blast.png`: the boom ball's blast where it lands.
- `groundskeeper.png`: the groundskeeper mowing the Badlands boss hole, with the mowed stripes ahead.

Problems found in the screenshots and fixed:

- A goose behind the golfer filled the fight camera. The fight camera now faces the golfer's heading, toward the enemy.
- The spec's own stepping skipped the view's blends, so it now draws frames before each shot.
