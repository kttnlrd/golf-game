# arcade-1: the golf Arcade (arc/holes + arc/run + arc/hazards)

Branch `studio`, tag `arcade/golf-1`. Run on 2026-12-08.

## Merges
- `arc/holes` (generator), `arc/run` (stroke-bank run) and `arc/hazards` (entities, silly greens),
  each `--no-ff`. One `arcade` difficulty and one `arcade` config object (hazards, greens,
  generator, run). The session's hazard field is `session.hazards` (`session.arcade` stays the
  run's options). Hole/entity/green types are defined once, in `src/game/types.ts`.

## Connection points
- `holeForRun(seed, n)` is the generated course (`courseForRun`, cached per seed); the act sets the
  hole style; boss holes (`params.boss`) get a "Boss hole" tee banner and a strip tag.
- Draft after each hole, shop after holes 3 and 6 (the generator's act ends).
- Daily run beside Random on the title (`dailySeed(day)`); meta keeps the best score per day
  (60 days).
- Continue run rebuilds the same generated hole (identity checked, else rebuilt from the seed).
- Run holes' entities and green modifier go through the hazard field; `ctx.wear` is the run's
  `wear(club,'explosion')`.
- The cursed hazard multiplier is a strength factor (barrel blast, sprinkler, gust scaled by
  `runStats.hazards`). Placement stays seed-only, so a seed's holes are the same for every bag.

## Fixes
- The flyover panel reads "Flyover · press to skip" (no 100 % POWER / Hold).
- Laser Sight extends the preview past landing. Spirit Level shows slope arrows on every green.
- The error card's Restart hole works in a run (in place, or a reload that continues the run).
- A barrel blast knocks a resting ball. The turntable carries a resting ball. Gust leaves are
  capped in screen size and culled near the camera.
- Menus hide the hole HUD and clear the banner. The title cap reads "Arcade · nine new holes".

## Determinism
`tests/integration/arcadeRun.spec.ts` plays seed 3 (`day=2026-12-08`) through all nine holes by
the hook, twice, in fresh contexts. It drafts 8 times, shops twice, wins (bank 10, coins 5,
score 21) with scores 3, 5, 6, 4, 3, 3, 5, 6, 7. Hash of every `state()` (26,166 states, hazards
included): `dd32a101b312fa2f` on both runs, about 1 min each.

Engine-2 same-seed round (`round.spec`, Casual seed 5): still scores 5, 4, 5 and 7,127 states.
The hash changes because `state()` now carries `run` and the hazard snapshot:
sha256 `dc885a9a30bc6592` on both runs (was `38a591bc85766dfc`).

## Checks
- `npx tsc --noEmit`: clean.
- `npx vitest run`: 35 files, 724 tests, 17 s (generator property test at 100 seeds; 1,000 with
  `ARCADE_FULL=1`, a separate CI job).
- `npx playwright test`: 58 passed in 4.4 min.
- `npm run build:single`: 1,270.9 kB (gzip 365.9 kB); engine-2 was 1,163 kB (328 kB).

## Screenshots (20261208-*.png)
- Title: `title-arcade`, `title-daily`.
- Run menus: `draft`, `shop`, `run-over`, `run-end-runWon`.
- Tees: `tee-links-hole4`, `tee-badlands-hole7` (turntable green chip).
- Hazards and boss: `badlands-boss-hazards-hole9` (Badlands boss hole flyover: road with buses,
  barrels; ice green).
- Silly green: `silly-green-molehills-hole3` (a putt on the molehill green).

## Not done
- Combat stats (knockback, damage) are left for the enemies branch.
- The putt preview models the green only, not hazards.
- Pickups and enemy spawns are inert.
- `main.ts` is about 135 lines.
