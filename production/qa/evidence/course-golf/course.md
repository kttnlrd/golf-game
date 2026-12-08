# Course stage evidence (tag course/golf-1)

Taken from `dist-single/index.html` (1,088 kB, opened from disk) in Chromium with SwiftShader at 1280x720, using `tests/scratch/evidence.mjs` (not committed). Full suite at this point: 31 Playwright tests and 113 Vitest tests, all passing.

| File | Shows |
|---|---|
| 01-title.png | Title: The Three Holes, 3 holes, par 12, 960 m; the Casual/Real chooser; the keyboard line says Casual putts are "hold and release" |
| 02-hole1-tee.png | Hole 1 tee (par 3, 150 m), 7 iron chosen, aim on the pin |
| 03-hole2-tee.png | Hole 2 tee (par 4 dogleg right, 309 m to pin in a straight line), driver; the minimap shows the dogleg and the corner trees |
| 04-hole3-tee.png | Hole 3 tee (par 5, 472 m), driver; the pond across the fairway is on the minimap |
| 05-putt-behind.png | Putt view from behind (`?putt=4`): the golfer fades so the putt line and hole show through; on a Casual putt the key line reads "Hold Space and release to putt", with no accuracy tap |
| 06-walking.png | Walking to the ball after the tee shot, camera behind; the key line reads "Space or Enter to skip the walk" |
| 07-replay.png | Replay of the holing putt from the side, with the Replay tag and how to skip it; the HUD is hidden |
| 08-scorecard.png | Scorecard after hole 1, with Replay and Next hole buttons. It reads "Hole in one" only because `?putt=` places the first stroke on the green |

Not shown: a replay of a long holed shot. The camera's side distance grows with shot length up to 45 m, but no long shot was holed while taking these, so that framing was not seen.
