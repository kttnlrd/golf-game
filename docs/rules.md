# Rules of golf in the game

What the game enforces, where, and how it departs from the Rules of Golf (R&A / USGA, 2023).
Pure rules live in `src/game/rules.ts` and `src/game/scoring.ts`; ball physics that carry a
rule (the cup, the flagstick, water and out of bounds) live in `src/game/ball.ts`. Values are in
`data/config.json` (notes in `data/config-notes.md`). Both difficulties play every rule below;
Casual adds the bigger cup and the gimme.

In the game the session (`src/game/session.ts`) applies them: each hole's ball and the shot
preview's ball have the flagstick in and the bunkers' lips; a ball at rest deep in the woods is
declared lost as the shot ends; the unplayable options are `session.unplayable` at address and
`session.takeRelief(i)` (the button in `view/hud.ts`); double par picks up through the flow
(`settle -> holed -> card`, no replay). Tests: `tests/unit/sessionRules.test.ts`.

| Situation | Rule | Penalty | What the game does | Code |
|---|---|---|---|---|
| Ball holed | 3.3, 13.2c | — | A ball slow enough for its line over the cup drops; one that comes to rest over the cup is holed. | `BallSim._cupCheck`, `captureSpeed` |
| Flagstick left in | 13.2a, 13.2c | none | The 6 mm x 2.1 m stick (`flagstick.*`) stands in the cup. It deflects a ball in flight or rolling. A ball that hits it low over the cup at no more than `flagstick.dropImpactSpeed`, and is left slower than the cup's capture speed, drops. A ball at rest against the stick with any part below the lip is holed. | `BallSim._stickCollide`, `flagstickHoled` |
| Gimme (Casual only) | not a Rule | the tap-in counts | A ball at rest within `putting.gimmeRadius` of the cup is holed. | `isGimme` |
| Water (penalty area) | 17.1d | 1 | The splash is where the ball meets the water's surface. The ball is dropped near where it last crossed the hazard's edge (lateral-style relief): dry general area, not nearer the hole than that point. This includes a ball rolling off the green into the water. | `waterDrop`, `BallSim.waterCrossing` |
| Out of bounds | 18.2 | stroke and distance | Decided where the ball comes to rest, not where it lands. Played again from where the last stroke was made. A ball off the terrain is out of bounds. | `BallSim._finish` |
| Lost ball | 18.2 | stroke and distance | Lost if it comes to rest deep in the woods (rough, over `holeRules.lostBall.corridorDistance` from the line of the hole, at least `minTrees` trees within `treeRadius`), or if its position is not a number. Played again from where the last stroke was made. | `isLostBall`, `BallSim.declareLost` |
| Unplayable ball | 19.2 | 1 | Offered (button or U) in a bunker, and off the tee and green among the trees (a trunk within `holeRules.unplayableTreeReach`, or under a canopy). Three options: (a) stroke and distance; (b) back on the line from the hole through the ball, as near as possible but clear of trunks by `holeRules.treeClearance`; (c) within two club-lengths (`holeRules.clubLength`), not nearer the hole, on the spot clearest of the trees. | `unplayableEligible`, `unplayableRelief`, `src/ui/unplayable.ts` |
| Unplayable in a bunker | 19.3 | 1 or 2 | Options (b) and (c) must stay in the bunker. For 2 penalty strokes the ball may also be dropped back on the line outside the bunker. | `unplayableRelief` |
| Ball would not stay where dropped | 14.3e, 14.2e | none | Dropped where it would roll away: dropped again, then placed. If it still would not stay, it is placed on the nearest spot (within `holeRules.settleReach`) where it stays, in the same area and not nearer the hole. This applies to every drop (water and unplayable). The simulation is deterministic, so the second drop rolls the same way as the first. | `settleDrop`, `staysAtRest` |
| Maximum score | 21.1 style | — | Double par (`holeRules.maxStrokesFactor`), penalties included. Once that many strokes are taken without holing, the player picks up and the hole scores the maximum. The card shows `Max n`. | `maxStrokes`, `mustPickUp`, `cappedScore`, `scoreCard` |
| Putter only on the green | not a Rule (game scope) | — | Only the putter can be used on the green, and it is chosen automatically just off it. | `allowedClubs`, `autoClubIndex` |

## Course physics that bear on the rules

- **Bunker lips** (`bunkerLip.*`, a bunker's own `lip` in the hole data). There is a wall on
  each bunker's outline. To leave the bunker in the air, the ball must clear the wall's top: a
  wedge clears a high lip, but a low-lofted club may hit it and fall back in. To roll out, the
  ball needs the speed to climb the lip, and it cannot roll up a lip at least as tall as its
  radius. To roll in, it needs the speed to crest the lip or it is turned back. Faster than
  `bunkerLip.kickSpeed`, it is kicked into the air.
- **Trees.** Trunks are cylinders and canopies are spheres. Both are tested along each
  1/240 s move, not only at its end, so no shot can pass through a tree unnoticed. A seeded
  property test covers the driver's top speed.
- **Termination and robustness.** Every shot ends within `sim.maxShotTime` (it comes to rest
  where it is). A non-finite value never enters the simulation: bad launches, winds and
  heights are taken as 0, and the ball is never below the ground. A seeded fuzz test runs
  10,000 shots.

## Not implemented

- Provisional ball (18.3). It is not needed: a lost ball is known as soon as the ball stops.
- Back-on-the-line relief for water (17.1d(2)). The water drop is the lateral-style drop
  near the crossing (scope 3.2).
- Free relief from abnormal course conditions, embedded balls and wrong greens. The course has
  none.
