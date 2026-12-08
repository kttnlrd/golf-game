# Robustness

How the game survives real browsers: lost WebGL contexts, slow devices, closed tabs and
crashes. Branch `eng/robust`. Everything is installed by `installRobust()` in
`src/app/robust.ts`, called from one block in `src/main.ts` marked `// [robust wiring]`
(plus its import line). The layer reaches the game only through the `RobustHost` interface,
so whatever owns the game state (today `main.ts`, after the restructure `game/session.ts`)
implements the host and nothing else moves.

| Piece | Module | Tests |
|---|---|---|
| Context loss | `src/render/contextLoss.ts` | `tests/unit/contextLoss.test.ts`, `tests/integration/robust.spec.ts` |
| Quality tiers, settings menu | `src/render/quality.ts`, `src/ui/settings.ts` | `tests/unit/quality.test.ts`, `robust.spec.ts` (settings) |
| Perf overlay, perf check | `src/dev/perf.ts`, `tests/perf/perf-check.mjs` | `npm run perf:check` |
| Save data | `src/game/save.ts` | `tests/unit/save.test.ts`, `robust.spec.ts` (Continue round) |
| Error screen | `src/ui/errorScreen.ts` | `tests/unit/errorScreen.test.ts`, `robust.spec.ts` (`?fault=frame`) |

## WebGL context loss

- `webglcontextlost`: default prevented (or the browser never offers the context back), game
  time frozen (`THREE.Timer` timescale 0; the loop keeps running, three.js skips drawing while
  lost), keys and taps blocked, held keys released, card "Restoring graphics…".
- `webglcontextrestored`: three.js has already re-initialised its own state (its listener runs
  first) and re-uploads buffers, instanced attributes and `DataTexture`s (the bake's height,
  surface mask and light) from their CPU copies on next use, and recompiles every program. The
  only GPU-only resources, the tree billboards' render targets, are drawn again
  (`Trees.rebake()`), all programs are compiled (`renderer.compile`), then time resumes. Shadow
  maps are redrawn every frame anyway. Nothing in the game state moved, so play resumes exactly
  where it was.
- Not back within `robust.restoreTimeoutS` (8 s): the card says so and offers **Restart hole**,
  which reloads the page into the saved round (the hole from its tee, scores kept).

## Quality tiers

`data/config.json` → `quality.tiers`. High is the look the game shipped with.

| Setting | Low | Medium | High |
|---|---|---|---|
| Pixel ratio cap | 1 | 1.5 | 2 |
| Grass layers (`grass.*`) | `min` (~32k blades max) | `low` (~82k) | `high` (~266k) |
| Sun shadow | off | on, 512 map | on, 1024 map |
| Tree mesh distance (billboards beyond) | 40 m | 60 m | 75 m |
| Terrain shader detail | 0: no edge jitter, fine noise, sand grain, dry patches | 1: no dry patches | 2: full |
| Water detail | 0: flat normal, plain foam | 1: full | 1: full |

- **Auto** (default): starts from device hints. Software WebGL (SwiftShader, llvmpipe) → Low,
  and Auto never goes higher. ≤ 2 GB `deviceMemory` or ≤ 2 cores → Low; ≤ 4 GB or ≤ 4 cores, or
  a weak mobile / old integrated GPU string → Medium; a touch screen → Medium at most. Then a
  benchmark: the median of 45 frames of the title orbit once the world is built (first 15
  skipped) moves it down one tier (> 26 ms; two tiers > 52 ms) or up one (< 12 ms, to the
  ceiling). In play, Auto steps a tier down if frames average over 30 ms for 4 s even at the
  lowest resolution scale. It never steps up in play (no oscillation).
- Every tier adapts its resolution: the old adaptive pixel ratio now lives in the controller
  (scale 0.55 to 1 of the tier's cap, `render.slowFps` / `fastFps` / step sizes as before). The
  old code in `main.ts` is switched off by the wiring block.
- Manual: the gear button (44 px) on the title card and the scorecard opens Settings → Graphics
  (Auto, Low, Medium, High), kept in `localStorage["golf.quality"]`. `?quality=` overrides for
  one visit without keeping it; `?grass=` still forces the grass.
- Live: pixel ratio, shadows (the sun stops casting), tree distance and shader detail (defines,
  recompiled) change at once; the grass is rebuilt at the new level.

## Perf overlay and perf check (dev server only)

- `npm run dev`, then **P** or `?perf`: fps, frame ms (mean, p95 over 2 s), draw calls,
  triangles, geometries, textures, programs, JS heap (Chromium), quality tier and pixel ratio.
  `src/dev/perf.ts` is imported behind `import.meta.env.DEV`; no build contains it.
- `npm run perf:check [-- low medium high]`: starts the dev server, runs a seeded scenario
  (title orbit 3 s, Tee off, flyover skipped, tee-shot address 4 s; `Math.random` and
  `Date.now` fixed; resolution adaptation off) at each tier in headless Chromium, writes
  `production/qa/perf/perf-check.json`. **The numbers are SwiftShader (software WebGL on the
  CPU) and do not represent real GPUs**: compare tiers and commits on one machine; draw calls
  and triangles are exact.

## Save data

`localStorage["golf.save"]`, JSON. Pure functions in `src/game/save.ts`; a `SaveStorage`
adapter (localStorage, or memory in tests). Difficulty and mute keep their own keys.

```ts
{
  version: 2,
  round: null | {               // the round in progress, saved at address (ball at rest)
    difficulty: 'casual' | 'real',
    hole: number,               // 0-based
    stroke: number,             // the stroke about to be played
    scores: (number | null)[],  // per hole
    putts: (number | null)[],   // putter strokes per hole
    ball: { x, z }, lie: 'tee' | 'fairway' | 'rough' | 'bunker' | 'green' | 'water' | 'ob',
    wind: { x, z },             // m/s, so a resumed hole has the same wind
    history: { x, z }[],        // where this hole's shots were played from
    savedAt: number,
  },
  best: { difficulty, strokes, toPar, date }[],   // best 5 rounds
  stats: { roundsPlayed, holesPlayed, holesInOne, putts, bestByDifficulty: { casual?, real? } },
}
```

- Saved at every address; when a hole is holed the round moves on to the next tee (or, after
  the last hole, the round is recorded and cleared). Average putts = `putts / holesPlayed`
  (putter strokes; a gimme's tap-in is not a putter stroke).
- **Continue round · hole N, stroke S** on the title card resumes: the saved hole is built, the
  ball, stroke, lie, wind and shot history restored, no flyover. Tee off starts a new round
  (the saved one is replaced at its first address).
- **Migration**: `MIGRATIONS[n]` takes version n to n + 1. v1 (`ball` as `[x, z]`, no putts,
  wind, history, best list or hole stats) was this branch's first schema and never shipped;
  its migration exists so the path is exercised from the start. A newer version than the build
  knows is not read.
- **Corruption**: unparsable text, a non-object, a missing or unknown version → a fresh save.
  A round is all-or-nothing (any bad field, a hole index past the course, a score on the hole
  being played or a gap before it → no round); stats fields fall back to 0 one by one, bad best
  rounds are dropped, bad putts / wind / history are defaulted. A storage that throws (private
  window, quota) reads nothing and drops writes. Nothing here throws.

## Error handling

- `installErrorScreen()` adds `error` and `unhandledrejection` handlers and guards every
  `requestAnimationFrame` callback (try/catch), so a throw in the game loop is caught there and
  the loop stops instead of throwing every frame. `guardStep(fn)` is exported for the new loop.
- First error: logged once (`console.error("[golf] …")`), game paused, card "Something went
  wrong" with **Restart hole** (reload into the saved round, the hole from its tee, scores kept)
  and **Copy details** (message, where, game state, build id from `__BUILD__` if defined, time,
  user agent, stack; clipboard, or select-and-copy where the clipboard is refused). Later errors
  are only counted (shown as "Later errors" in the details): never logged or shown again.
- Ignored: the ResizeObserver loop notice, opaque cross-origin "Script error." with no error
  object (extensions), resource load errors.
- Fault injection: `?fault=frame` (throws in a frame callback after 30 frames at address),
  `?fault=error` (a timer throws), `?fault=promise` (an unhandled rejection). Each fires once
  per tab (`sessionStorage`), so Restart hole does not fault again. Honoured in every build (it
  only breaks the page of whoever adds it); `robust.spec.ts` uses it on the single-file build.

## Not done / limits

- The error card's Restart hole reloads the page rather than rebuilding the hole in place:
  after an unknown error the in-memory state cannot be trusted, and a reload also gets a fresh
  WebGL context.
- Auto's benchmark runs on the title orbit, which is lighter than play on some holes; the
  in-play downgrade covers the gap.
- No real GPU or phone was used: every check ran in SwiftShader.
