# Golf — review fixes (tag `fixes/golf-1`)

From `grown/golf` (source rebuilt, same-seed parity proven) to this tag: every issue from the
review of the original build, one commit each.

| # | Issue | Fix | Verified by |
|---|---|---|---|
| 1 | Shot preview simulated twice a frame while powering | Cache by quantised power/aim, capped runs a frame | `previewController.test.ts`; perf 3.38 → 1.00 ms/frame powering, aiming 3.11 → 2.17 (p95 11.9 → 3.1) |
| 2 | Startup freeze, no loading state | Bake samples reused by mesh and minimap, separable blur, load sliced over frames behind a loading bar | `bake.test.ts`, height-grid golden exact; CPU setup 445 → 205 ms; Tee off answers ~150 ms (was 1.2–1.4 s) |
| 3 | 266,400 grass blades, never culled | Tiles culled by view, fade circle and bare ground; zero-height blades exit early | `grassTiles.test.ts`; 266k → 131k blades at the tee; culled frame pixel-identical to unculled |
| 4 | Touch aim stuck on pointercancel; one finger cleared another's aim | Per-pointerId tracking, cancel/lostpointercapture/blur | `input.spec.ts` touch test |
| 5 | OB judged at first ground contact | Judged at rest, stroke and distance | `rules.test.ts`, `changed.test.ts` |
| 6 | Splash detected at pond bed | Detected at water surface | `rules.test.ts` |
| 7 | Water drop back on the line (scope says point of entry) | Drop near point of entry, dry land, not nearer the hole, +1 | `rules.test.ts` |
| 8 | Hint overlapped cards at height ≤ 500 px | Hint moves/hides on short or narrow screens | `layout.spec.ts` at 1280x720, 960x540, 640x360, 844x390, 568x320 |
| 9 | No keys for Tee off / Play again; club key repeat | Enter/Space; Up/Down ignore repeat | `input.spec.ts` keyboard-only path |
| 10 | Sand wedge just off the green; non-putters on the green | Putter within `flow.autoPutterFringe`; putter only on the green | `rules.test.ts` |
| 11 | Per-frame allocations and needless writes; THREE.Clock warning | Scratch vectors, write-on-change HUD, minimap redraw on change, THREE.Timer | HUD mutations 360 → 0 and minimap redraws 120 → 0 over 120 idle frames; no console warning |
| 12 | No audio | Synthesised Web Audio, mute button and M, kept in localStorage | `audio.spec.ts` |
| 13 | Camera did not rise for long shots; clamp at camera point only | Rise with ground speed, line clearance, keep ball in frame | `cameraRig.test.ts` |
| 14 | 36 px club arrows | All buttons ≥ 44 px | `layout.spec.ts` |
| 15 | Tracer did not fade | Age-based fade in shader | screenshot |
| 16 | Flag flutter on CPU | Same wave in vertex shader | address screenshot before/after: 0 pixels differ |
| 17 | No tuning panel | lil-gui 0.21.0, dev server only (backquote or `?tune`) | not present in `dist/` or `dist-single/` |
| 18 | Tests | Vitest 40 tests; Playwright 11 tests | all pass |
| 19 | No credits | `CREDITS.md` | — |

## Final checks (8 Dec 2026)

- `npx tsc --noEmit`: clean.
- `npx vitest run`: 7 files, 40 tests passed. Every club carry/total and wind case still matches
  the original build exactly; holeShots 3, 5, 7 (OB tee shots) moved to `changed.test.ts` with
  new values because of fix 5.
- `npx playwright test`: 11 passed, run one browser at a time (`workers: 1`). With four workers,
  four tests timed out: software WebGL is CPU-bound.
- `npm run build:single`: `dist-single/index.html` 669.72 kB (gzip 181 kB), 22% of the 3 MB budget.
- Same-seed replay (`story.png`, 640x360, 10 s): 0 errors; `match no` from frame 481 against
  `typescript.png`. Expected: wind differs (18 vs 3 km/h) and the HUD changed (hint moved, sound
  button, wider club card). The ball ends 32 m from the pin (was 36 m).

## Not assessed

A real GPU (every check used SwiftShader), a real phone, play beyond 10 seconds of the replay.
