# Golf — putting and feel (tag `putting/golf-1`)

From `fixes/golf-1`: the player found putting unforgiving, the cup tiny and the screen full of
dots. One commit per item.

| # | Change | Values | Verified by |
|---|---|---|---|
| 1 | Fewer dots: no full-power ghost, dispersion arc reduced to two end markers (hooked / sliced landing), wider spacing; landing ring kept | `preview.dotSpacing` 3 → 7 m, `puttDotSpacing` 0.25 → 0.6 m, `meter.dots` 21 → 11 | `previewController.test.ts`; `before-tee-*.png` vs `tee-address.png` / `tee-powering.png` |
| 2 | Ball drawn 2x (sprite and halo), raised to sit on the ground; physics radius kept (21.3 mm) so carries, rolls, cup and golden numbers are untouched | `render.ballVisualScale` 2 | screenshots |
| 3 | Casual cup 3x: physics, preview and the drawn hole (now with a pale rim, flagstick centred) | radius 0.16 m, capture 2.4 m/s over the middle (falls to 0 at the rim) | `putting.test.ts`: firm putt drops, 12 cm off line drops, ram lips out |
| 4 | Putt meter scaled to the putt; slower fill on putts; power bar with a red HOLE mark at the flat-green strength; readout in metres | 100 % = max(3 m, 1.5 x distance); putt fill 0.45/s | `putting.test.ts` (range, pin power, a pin-power putt rolls to the hole) |
| 5 | One-press putting (Casual): release = putt, dead on the aim line, one step shown | — | `putting.test.ts`, `putting.spec.ts` |
| 6 | Putt preview runs the whole roll to rest (or into the cup), fading to 20 %; idle putt preview shows the pin-mark strength | `preview.puttFadeTo` 0.2 | `putting.test.ts` |
| 7 | Putting camera lower, closer, 0.45 m right of the line (off the golfer); V / view button (44 px) toggles top-down framing ball and hole, with downhill slope arrows on the green | back 2.1, up 0.8 (was 2.8, 1.3) | `putting.test.ts` (arrows downhill, both in frame), `putting.spec.ts`, `putt-behind.png`, `putt-topdown.png` |
| 8 | Gimme (Casual): at rest within 0.5 m is holed, tap-in counted, "Gimme" banner | `putting.gimmeRadius` 0.5 | `putting.test.ts` |
| 9 | Difficulty on the title card, kept in localStorage, default Casual. Real = original rules: cup 0.054 m with the original capture rule, no gimme, fixed 20 m putter, 0.75/s fill, accuracy tap | `difficulty.*` | `putting.test.ts` (Real simulates identically to the golden modules), `putting.spec.ts` (Real kept on reload, Tap on putts) |
| 10 | Feel, Casual only: rough lie x0.92 speed / x0.7 spin (was x0.85 / x0.45); fairway roll deceleration 1.0 (was 1.5) | `difficulty.casual.lies`, `.surfaces` | `putting.test.ts`: fairway carries unchanged, totals longer |

UI aids that are not difficulty rules (fewer dots, bigger ball, camera and top-down view, full
break line, pin mark and metres readout) apply in both difficulties.

## Final checks (8 Dec 2026)

- `npx tsc --noEmit`: clean.
- `npx vitest run`: 8 files, 71 tests passed (31 new in `putting.test.ts`, preview tests updated).
  Golden: every scenario still matches the original build; no new entries in `changed.ts`
  (Real is the modules' default and item 10 is Casual-only).
- `npx playwright test`: 20 passed (one worker). New: `putting.spec.ts` (one-press putt, V and
  the view button, no view button on the tee, Real kept and its Tap), and a layout check on the
  green at every size. `audio.spec.ts` was racy (polled the idle 100 % before the meter started)
  and now waits for Release first.
- `npm run build:single`: 679.72 kB (gzip 184 kB).
- Screenshots (1280x720, SwiftShader, `tests/shots/putting-shots.mjs`): `title.png`,
  `tee-address.png`, `tee-powering.png`, `putt-behind.png`, `putt-powering.png`,
  `putt-topdown.png` (a 7 m putt via `?putt=7`); `before-*` are from `fixes/golf-1`.

## Found, not changed

The green is far from flat round the pin: the pond's bank blend pulls it down to the right at
about 6 % (real greens are rarely over 3 %), and the fall is along most putts from the front.
A pin-mark (flat-green) putt from 7 m short-left runs a few metres past. The full break line and
the arrows now show it; flattening the green would change the height function the golden test
locks, so it is left for a decision.

## Not assessed

A real GPU or phone, play past a few shots, sound of the gimme on hardware.
