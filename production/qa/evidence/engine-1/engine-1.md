# Golf — engine hardening, stage 1 (tag `engine/golf-1`)

From `course/golf-1`: a deterministic test hook, an explicit state machine, `main.ts` split,
hook-driven tests and CI. Nothing changes for the player except the fix in item 2.

| # | Item | Result | Verified by |
|---|---|---|---|
| 1 | Hook `window.game` (`src/hook.ts`, scaffold contract; `src/app/gameHook.ts`) | `?manual=1&seed=N`: `step(n, draw)` 1/60 s a step, loading done in whole steps; wind and canopy draws from one seed (a stream per use); `press`, `hold(code, on\|steps)`, `release`, `click`/`tap` by id, selector or `text=`; `state()` plain JSON (also its `toJSON`, which the one-shot driver reads). Without `?manual` the loop runs as before | `hook.spec.ts`; `one-shot-grow.sh replay golf --as story` plays through the hook (`replay.args` no longer `hookless`) |
| 2 | Flow state machine (`src/game/flow.ts`) | 14 states, transition table, enter/update/exit, ordered listeners; illegal transitions throw on the dev server, are reported in the build. HUD panels, camera modes and `data-state` follow the flow. Fix: walking to the ball the swing panel reads "Walking to the ball" / "Skip" (was "Hold to build power") | `flow.test.ts`: all 196 state pairs, handler order, HUD text and key line by state; `walk.spec.ts` |
| 3 | Split `main.ts` (985 → 82 lines) | `game/session.ts` (pure: holes, strokes, scores, difficulty, ball, swing, walk, replay; actions + events), `game/stance.ts`, `app/loop.ts`, `app/controls.ts`, `app/gameHook.ts`, `view/scene.ts`, `view/world.ts`, `view/play.ts`, `view/hud.ts`. The flyover runs on the game clock; the walk's stance is worked out without three.js | `session.test.ts` (a hole played in Node; stance equals `golfer.feet()` to 1e-9); three seeded traces (hole 1 Casual, a Real 6 m putt, hole 2) identical at every step before and after items 2 and 3, state names mapped |
| 4 | Hook-driven tests | Hole 1 to the cup per difficulty (seed 3: 3 strokes each, ~1,400 steps, about 0.5–1 s); same seed twice identical `state()` at every step, another seed differs. Walk, replay, course and putt-view specs stepped instead of waiting | Playwright |
| 5 | CI (`.github/workflows/ci.yml`) | push and pull_request, all branches: `npm ci`, `tsc`, `vitest`, `build:single`, Playwright `@boot\|@hook` on bundled Chromium, single build kept as an artifact; no deploy | run 48033777845: success |

## Checks (8 Dec 2026)

- `npx tsc --noEmit`: clean. `npx vitest run`: 15 files, 327 tests (was 113).
- `npx playwright test`: 36 passed in 106 s; `course/golf-1` run straight before on the same
  machine: 31 passed in 183 s. Course spec 33.8 → 4.5 s, walk 15.0/13.0/11.4 → 2.0/1.6/1.6 s,
  replay 9.1/7.4 → 1.4/1.3 s, putt view 7.5 → 1.7 s. (Earlier, under heavy machine load, the
  same suites took 199 s and 9.2 min: absolute times swing with load.)
- `npm run build:single`: 1,099 kB (gzip 305 kB).
- Same-seed replay through the hook: `one-shot-grow.sh replay golf --as story` twice
  (stop 600, the reference's log); the first accepted as the new baseline (the reference run
  was hookless, so it cannot match), the second `match yes` against it, `story.png`
  byte-identical to `accepted.png`. Scene rows: title, flyover (1), address (25), swing (103),
  downswing (173), flight (186), rolling (512).
- CI: https://github.com/kttnlrd/golf-game/actions/runs/48033777845 — success; Linux gives the
  same strokes for the same seeds.

## Notes

- The replay's start after holing out now runs on the game clock (was `setTimeout`); same
  2.6 s unless frames exceed `flow.maxFrameDt`.
- Not seeded: banner hide timers, the touch hold-to-swing delay (`setTimeout`), and the birds'
  timing on a real AudioContext (the one-shot driver's offline context fixes it). None is in
  `state()`.
- The flyover's swing panel still reads "Hold to build power" (Space skips the flyover there);
  left as it was, only the walk was in scope.
- Real difficulty: a putt under 0.6 m cannot be hit softer (power under `meter.minPower` 0.03
  of the 20 m putter cancels the swing). Found by the test golfer; not changed.

## Not assessed

A real GPU or phone; touch input through the hook (`tap` exists, no spec uses it).
