# Balance pass 1 (R6): the merged Arcade

A bot played seeded Arcade runs headless, through the pure session and run code, with the
roam, pickups, special balls and enemies all merged in (`studio` after merge-2). The only
tuning was in `data/config.json`.

- Before: `before-summary.json`, 300 runs.
- After: `after-summary.json`, 300 runs.

## Method

- **Bot:** `tests/sim/bot.ts`, run by `tests/unit/balance.test.ts`.
  - It plays a full 9-hole run through the session: the flyover, address, swing, roam, combat, draft and shop.
  - Steps are 1/60 s with no wall clock, so the same seed plays the same run.
  - A seed replay is checked on every Vitest run.
- **Competent-bot policy** (a decent player):
  - **Full shots:** it aims at the pin with 1.5° of aim noise. It sets power from the distance and the club's carry, with an sd of 0.06, and taps for accuracy near the centre with noise.
  - **Putts:** it aims at the pin mark, with an sd of 0.10.
  - **Roam:** it collects a pickup within 14 m while the pace clock is under 90 s. Otherwise it uses "To ball".
  - **Special balls:** it plays one on an approach (inside 170 m, off the green) when it has any.
  - **Fights:** it winds up to about 0.75 and taps with an sd of 0.13.
  - **Draft:** it takes a repair when a club is low and bank strokes when the bank is low. Otherwise it takes upgrades and balls before clubs.
  - **Shop:** it buys repairs for low clubs first, then what it can afford.
- **Sweeps:**
  - The full sweeps are seeds 1–300, run in 10 shards and merged with `BALANCE_MERGE`.
  - The candidates were screened on seeds 2001–2120.
  - A run takes about 6 s.
- **Targets (from the brief):**
  - Competent win rate about 30–45 %.
  - Runs usually reach act 2.
  - Nobody broke before hole 3.

## Before (stroke bank 15, a "bank" draft option +2 strokes)

| | |
|---|---|
| Win rate | **0.88** (264 won, 22 bank out, 14 putter broke) |
| Mean holes played | 8.90 |
| Reached act 2 | 1.00 |
| Broke before hole 3 | 0 |
| Stroke bank after each hole (mean) | 14.6, 14.3, 14.1, 13.3, 12.4, 11.6, 9.9, 8.4, 6.9 |
| Bank exhausted at hole | 7: 3, 8: 2, 9: 17 |
| Over par per hole (mean) | 0.37, 0.33, 0.20, 0.83, 0.90, 0.91, 1.73, 1.78, 1.76 |

The bank of 15 was never at risk: the bot reached hole 9 with about 7 strokes left. Act 3
(holes 7–9) costs about 1.75 over par a hole, act 2 about 0.9 and act 1 about 0.3.

## Tuning steps

| Config | Seeds | Win rate | Mean holes | Bank out / putter |
|---|---|---|---|---|
| bank 15, bankStrokes 2 (before) | 1–300 | 0.880 | 8.90 | 22 / 14 |
| A: bank 9 | 2001–2120 | 0.617 | 8.61 | 39 / 7 |
| B: bank 8, bankStrokes 1 | 2001–2120 | 0.442 | 8.32 | 58 / 9 |
| bank 8, bankStrokes 1 | 1–300 | 0.503 | 8.43 | 141 / 8 |
| **bank 7, bankStrokes 1 (after)** | 1–300 | **0.407** | 8.23 | 169 / 9 |

What the changes do:

- `arcade.run.bank`: 15 → **7**.
- `arcade.draft.bankStrokes`: 2 → **1**. A "bank" draft card at 2 strokes was worth more than most upgrades once the bank was small, so the bot took it every time.

Nothing else changed. Prices, coin rewards, durability and the enemy numbers were already where they should be (see below).

## After (stroke bank 7, bankStrokes 1)

| | Before | After |
|---|---|---|
| Win rate | 0.880 | **0.407** |
| Mean holes played | 8.90 | 8.23 |
| Reached act 2 | 1.00 | 1.00 |
| Broke before hole 3 | 0 | **0** |
| Run ended: won / bank / putter | 264 / 22 / 14 | 122 / 169 / 9 |
| Bank exhausted at hole | 7: 3, 8: 2, 9: 17 | 4: 3, 5: 3, 6: 18, 7: 40, 8: 47, 9: 58 |
| Bank after hole 1 → 9 (mean) | 14.6 → 6.9 | 6.6 → 2.8 |
| Shots per run | 41.7 | 37.9 |

Where the stroke bank runs out: the earliest runs out on hole 4, most out in act 3 (holes
7–9: 145 of 169). Act 1 gives strokes back (under-par holes and bank cards), so nobody goes
broke before hole 3.

### Coins and the shop (per run, mean)

| | Before | After |
|---|---|---|
| From holes | 6.99 | 6.57 |
| From pickups | 2.03 | 1.79 |
| From enemies | 6.14 | 5.63 |
| Spent | 8.42 | 7.90 |
| Unspent at the end | 6.73 | 6.09 |
| Shop: mean price paid | 4.37 | 4.42 |
| Shop: buys per run | 2.57 | 2.41 |

Income is about 14 coins a run against shop prices of 3–6. Enemies are the second-biggest
source after holes. About 6 coins are left unspent at the end. That is mostly the last
shop's change, plus coins earned on holes 7–9 with no shop after. It is not a sign that
prices are too high, so prices were left alone.

### Durability

| | Before | After |
|---|---|---|
| Club breaks per run | 0.05 | 0.04 |
| Runs lost to a broken putter | 4.7 % | 3.0 % |
| Wear per run by cause: swing / enemy / bunker / explosion / tree / mishit | 39.7 / 10.7 / 1.8 / 0.3 / 0.2 / 0.1 | 36.2 / 10.1 / 1.6 / 0.2 / 0.2 / 0.1 |

Breaks are rare and late (holes 4–9). Enemies cause about a fifth of all wear.

### Special balls

| | Before | After |
|---|---|---|
| Used per run | 2.49 | 1.99 |
| Found on the roam per run | 0.34 | 0.28 |
| Drafts taken: upgrade / ball / club / bank / repair | 1868 / 221 / 162 / 75 / 44 | 1380 / 125 / 129 / 505 / 31 |

With the smaller bank, the bot takes the bank card far more often (75 → 505 over 300 runs),
and it takes fewer ball cards.

### Enemies (per run)

| | Before | After |
|---|---|---|
| Spawns | 2.21 | 1.95 |
| Fights | 2.36 | 2.16 |
| Hits landed | 5.66 | 5.27 |
| Perfect / whiff share of hits | 0.62 / 0.17 | 0.63 / 0.18 |
| Enemies beaten | 2.94 | 2.73 |
| Knocks taken | 6.10 | 5.87 |
| Ball moved by an enemy | 0.66 | 0.68 |
| Club wear from enemies | 10.7 | 10.1 |

Enemies spawn on the unified pressure, `pressureAt(paceT, par)`, at the thresholds
`arcade.enemies.pressure.spawnAt` = [0.12, 0.36, 0.68]. On a par 4 that is roughly 75 s,
105 s and 135 s on the pace clock. That gives about two fights a run for a bot that does not
dawdle.

## Guard in CI

The `balance` job in `.github/workflows/ci.yml` runs `BALANCE_CI=1 npx vitest run
tests/unit/balance.test.ts`.

- It plays 30 seeds (1001–1030), which takes about 3 minutes.
- It fails if:
  - the win rate is outside 0.15–0.65
  - fewer than 60 % of runs reach act 2
  - more than 10 % of runs go broke before hole 3
  - any run gets stuck
- The band is wide on purpose: 30 runs is a coarse sample, and the job is an alarm for a run that has become trivial or hopeless.

## Reproduce

```
BALANCE_SEEDS=300 BALANCE_FROM=1 BALANCE_OUT=out.json npx vitest run tests/unit/balance.test.ts --silent=false
BALANCE_MERGE=a.json,b.json,... BALANCE_SUMMARY=summary.json npx vitest run tests/unit/balance.test.ts
```
