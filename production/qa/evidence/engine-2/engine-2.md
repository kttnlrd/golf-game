# Golf — engine hardening, stage 2 (tag `engine/golf-2`)

From `engine/golf-1`: the four engine branches cut from `course/golf-1` before the restructure
(`eng/course`, `eng/physics`, `eng/io`, `eng/robust`) merged one at a time into `studio`
(`--no-ff`, in that order: course touches nothing the others need; physics before io so the
unplayable action could bind to the session's relief; robust last because its host needs the
session's save and restore). Each branch put its `main.ts` wiring in one marked block; none of
those blocks survives: each was ported into the session, the flow, the loop or a view, and
`main.ts` stays wiring (100 lines).

| Branch | Conflicts | How the wiring was ported |
|---|---|---|
| `eng/course` | `main.ts` | `wireCourseEngine` gets the stage's renderer and scene and `session.goToHole(i)`, a new session action: from any state but loading the flow goes to `loading`, the hole's world is freed and built again, then its tee. The flow table adds `* -> loading` (still checked pair by pair). |
| `eng/physics` | `main.ts` | The separate rAF tick is gone. The session gives each hole's ball (and the shot preview's: the leftover) the flagstick and the bunkers' lips; a ball at rest deep in the woods is declared lost as the shot ends ("Lost ball! +1", stroke and distance); double par picks up through the flow (`settle -> holed -> card`, no replay; Replay off on that card); the unplayable options are `session.unplayable` at address, taken by `session.takeRelief(i)`. Flagstick and lip knocks are a session event the sound view plays. |
| `eng/io` | `main.ts`, `sound.ts` (bufferCount), `hints.ts` (hint state), `config.json`, notes | One input path, below. Panels mounted in `app/controls.ts`; `announceBuild()` in `main.ts`. |
| `eng/robust` | `main.ts`, `package.json`, `config.json`, notes | `app/robustHost.ts` implements `RobustHost` on the session: save data is `Session.roundState()`, taken up by `Session.resume()`; pause is the loop's (`setPaused`); the autosave hears `session.flow.on`. The quality controller owns the pixel ratio (the stage's adaptive resolution is removed). Leftover: the error card's Restart hole rebuilds the hole in place from the save (no reload). |

## One input path

Every source goes through the action layer's router (`src/input/router.ts`): keys by their
bindings, pad buttons, and now the on-screen Swing, aim, club, sound and view buttons and the 3D
view's tap and hold (a `noStart` press: it swings or skips, never tees off). `window.game`'s
`press`/`hold` send real key events, so the hook goes through the same bindings (a rebound
swing key works through the hook, the old one does not: `actions.spec.ts`). `app/controls.ts`
reads the aim only from `input.aimHold` (the old `keys` map is gone). The pads are polled and
the view's hold-to-swing is timed on the loop's step (were rAF and `setTimeout`), so a manual
run plays them the same at any speed. The unplayable action is bound (U, pad X) and toggles the
relief menu; its 1 to 4 are the open menu's own keys.

## Seeded randomness

Every new draw is on the seed or outside `state()`: the mixer's variety generator is seeded
from the hook's `sound` stream; the quality tiers have no randomness and do not adapt in a
manual run; the save's `savedAt`/round dates are wall time (not in `state()`).

## Checks (8 Dec 2026)

- `npx tsc --noEmit`: clean. `npx vitest run`: 30 files, 498 tests (stage 1: 327). After each
  merge: course 355, physics 416, io 448, robust 497.
- `npx playwright test`: 45 passed in 2.7 min (164 s wall) on the dev machine.
- `npm run build:single`: 1,163 kB (gzip 328 kB); stage 1 was 1,099 kB (305 kB).
- Same-seed round: `round.spec.ts` plays a full 3-hole Casual round (seed 5, the hook's test
  golfer) twice, each in a fresh browser context: scores 5, 4, 5; 7,127 steps (119 s of play);
  `state()` identical at every step (sha256 `38a591bc85766dfc` both runs) and the same save
  data. It found a bug: the flow went to `holed` before the score was written, so the
  flow-driven autosave never recorded a hole or the round; fixed (score first, unit test).
- Flaky specs: `walk.spec` and `replay.spec` pressed keys and clicked through Playwright's input
  pipeline between hook steps. Now every key and click goes through `window.game`: 25/25 with
  `--repeat-each=5` beside 14 busy CPU loops.
- `npm run perf:check`: low/medium/high run on the merged game (SwiftShader; numbers in
  `production/qa/perf/perf-check.json`, draws and triangles at address as before).
- CI: https://github.com/kttnlrd/golf-game/actions/runs/48041247102 — success in 3 min 8 s
  (498 unit tests; 13 boot/hook specs in 43 s; course engine and robustness, 5 specs, 1.6 min).
  Linux gives the same round: scores 5, 4, 5, 7,127 states, sha256 `38a591bc85766dfc`.
- CI went red once: the tag's first run (48041882715, twice) failed robust.spec's "graphics
  never restored" case. On Linux Chromium the page reloaded after a context lost for good came
  back without the tab's sessionStorage, so the auto-continue flag was gone and the spec's seed
  ran again. Fixed: the flag is a time in localStorage (honoured within a minute), the spec
  seeds once per browser context. Then green on `studio` (48045553530) and on the tag
  (48046393069, 3 min 41 s; the round's hash the same).
- Re-recorded at arcade-1: `state()` now carries `run` and the hazard snapshot, so the same
  round (scores 5, 4, 5; 7,127 states) hashes to sha256 `dc885a9a30bc6592` (both runs).

## Notes

- A graphics context lost for good still reloads on Restart hole (only a new page gets a new
  context); the error card's Restart hole is in place, or a reload when nothing is saved yet.
- The drag-to-aim on the 3D view stays an analog `aimBy` (not a router action).
- A manual run builds the next hole inside one step, so `loading` is never seen between steps.

## Not assessed

A real GPU or phone; a real gamepad (mocked only, `io.spec.ts`); the dev-only course editor and
perf overlay beyond their own branch checks; the unplayable button in a browser (Node tests only).
