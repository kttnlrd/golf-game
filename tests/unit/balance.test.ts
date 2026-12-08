// R6 balance: the bot (tests/sim/bot.ts) plays seeded Arcade runs through the pure session.
// Always: one run plays to its end and replays the same. In CI's balance job (BALANCE_CI=1):
// BALANCE_CI_SEEDS (30) runs, and the win rate must stay in its band (a coarse alarm:
// a change that makes the run trivial or hopeless fails here). The full sweep for the balance
// notes: BALANCE_SEEDS=300 (optionally BALANCE_FROM, BALANCE_OUT=<json file>) runs that many
// and writes every run's numbers (production/qa/evidence/balance-1/balance.md reads them).
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { playRun, summarise, type RunStats } from '../sim/bot';

const FULL = Number(process.env.BALANCE_SEEDS) || 0,
  // the band check runs in CI's own balance job (BALANCE_CI=1): 30 runs are about 3 minutes
  BAND = !!process.env.BALANCE_CI && !FULL && !process.env.BALANCE_MERGE;

describe('balance (the bot plays seeded Arcade runs)', () => {
  it.skipIf(FULL > 0 || !!process.env.BALANCE_MERGE)('two runs play to their end (not stuck), the same seed the same run', () => {
    const a = playRun(1001);
    expect(a.stuck).toBe(false);
    expect(a.won || a.overReason !== null).toBe(true);
    expect(playRun(1001)).toEqual(a);
  }, 120_000);

  it.runIf(BAND)('a competent bot wins inside the band, reaches act 2 mostly, and does not go broke early', () => {
    const n = Number(process.env.BALANCE_CI_SEEDS) || 30,
      runs: RunStats[] = [];
    for (let seed = 1; seed <= n; seed++) runs.push(playRun(1000 + seed));
    const sum = summarise(runs);
    // 30 runs: a wide band round the 30-45 % target (the full sweep is in the balance notes)
    expect(sum.stuck).toBe(0);
    expect(sum.winRate).toBeGreaterThanOrEqual(0.15);
    expect(sum.winRate).toBeLessThanOrEqual(0.65);
    expect(sum.reachedAct2).toBeGreaterThanOrEqual(0.6);
    expect(sum.brokeBeforeHole3).toBeLessThanOrEqual(0.1);
  }, 600_000);

  // BALANCE_MERGE=<a.json,b.json,...>: the summary of sweeps run in parallel shards
  it.runIf(!!process.env.BALANCE_MERGE)('the summary of the shards', () => {
    const runs = process.env.BALANCE_MERGE!.split(',').flatMap(f => JSON.parse(readFileSync(f, 'utf8')) as RunStats[]);
    const out = JSON.stringify(summarise(runs), null, 1);
    if (process.env.BALANCE_SUMMARY) writeFileSync(process.env.BALANCE_SUMMARY, out);
    console.log(out);
  });

  it.runIf(FULL > 0)('the full sweep', () => {
    const from = Number(process.env.BALANCE_FROM) || 1,
      runs: RunStats[] = [];
    for (let seed = from; seed < from + FULL; seed++) runs.push(playRun(seed));
    if (process.env.BALANCE_OUT) writeFileSync(process.env.BALANCE_OUT, JSON.stringify(runs));
    console.log(JSON.stringify(summarise(runs), null, 1));
  }, 7_200_000);
});
