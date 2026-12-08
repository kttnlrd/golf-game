# Grow: golf

The minified single-file build (`prototypes/golf/index.html`, tag `baseline/golf`) was rebuilt as Vite + TypeScript source, with no change in behaviour. No bugs were fixed.

| Step | What | Result |
|---|---|---|
| 1 | Reference replay: hookless, 640x360, stop 600 (10 s), `replay.args` | `exact yes` (run twice); `reference.png` is byte-identical to the baseline `play-10s.png` |
| 2 | Tooling | `web-scaffold.sh` (`copy` doesn't fit a minified bundle); three 0.187.0, simplex-noise 4.0.3 pinned exactly |
| 3 | Source: rules in `src/game/`, values in `data/config.json` | `npx tsc --noEmit` clean, strict on; `npm run build:single` gives 649 KB |
| 4 | TypeScript replay of `dist-single/index.html` | `match yes`; `typescript.png` byte-identical to `reference.png` (md5 198408bb…), and the two were viewed side by side; every frame row is the same, only time, step time and console addresses differ |
| 5 | Rules under test | Vitest: 3/3 (the bundle's own functions against `golden/physics.json`; the rebuild against the golden, exactly; the height grid). Breaking the rough lie speed made the rebuild test fail; restoring it passed. Playwright `@boot`: 1/1 |
| 6 | Checks | `npm run build` ok; `test-run.sh web`: `rule web:pass`, 4/4; `npm run smoke` passed |
| 7 | Record | `engine written Web 8.3.4`, `claude_md written` |

Departures from the one-shot-5 steps:
- The guard fails: node v25.8.1 is outside `^22.12 || ^24 || >=26`. The steps were run anyway.
- `replay` takes no size or step limit, so a copy of the script with `--size 640x360 --limit 5000` was used, to match the baseline run.
- No `src/hook.ts`: the game is hookless, and a hook would change how the driver plays it. So the boot test checks the screen (the title, Tee off, the HUD, no console errors), not a scripted run through the hook.
- No tweak panel: it would change the markup.
- There is no `design/game-brief.md`, so there were no Features lines to mark.

NOT ASSESSED: frames past step 600 of the replay; touch and drag input; quality changes on a GPU (adaptive resolution and the high grass layer). The checks ran with software WebGL only.

Loose: none (the alias was unused and has been removed).

Since `engine/golf-1`: the game has the hook (`src/hook.ts`, `window.game`). `replay.args` no
longer marks it hookless; replays play `dist-single/index.html` with `?manual=1` and compare
with `accepted.tsv` (the first hooked run), see `production/qa/evidence/engine-1/engine-1.md`.
