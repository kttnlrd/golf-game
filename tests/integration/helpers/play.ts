// Plays the game through window.game (src/hook.ts) in a manual, seeded run: a simple golfer
// who aims where the game aims (at the pin, or down the fairway), swings with the power the
// distance asks for, taps accuracy dead centre, and skips the flyover, walks and replay.
// Runs in the page (page.evaluate(playHole, ...)), so everything it needs is inside it.

/** What playHole returns: the states it passed through, a snapshot per step if asked. */
export interface Played {
  /** Each change of state, in order. */
  flow: string[];
  /** state() after every step (trace: true), else empty. */
  trace: unknown[];
  /** The last state(). */
  end: Record<string, unknown>;
  steps: number;
}

/** Plays from wherever the game is until the hole's card shows (or maxSteps run out). */
export function playHole(opts: { maxSteps?: number; trace?: boolean } = {}): Played {
  type S = {
    state: string;
    ball: { toPin: number; toAim?: number } | null;
    carry: number;
    meter: { phase: string; power: number; marker: number };
    putt: { range: number; pin: number; oneStep: boolean } | null;
  };
  const g = window.game!,
    st = () => g.state() as S,
    flow: string[] = [],
    trace: unknown[] = [],
    max = opts.maxSteps ?? 20000;
  let steps = 0;
  const step = () => {
    g.step(1, false);
    steps++;
    const s = g.state() as S;
    if (opts.trace) trace.push(s);
    if (flow[flow.length - 1] !== s.state) flow.push(s.state);
    return s;
  };
  flow.push(st().state);
  for (let s = st(); steps < max; ) {
    if (s.state === `card` || s.state === `finished`) break;
    if (s.state === `flyover` || s.state === `walk` || s.state === `roam` || s.state === `replay`) {
      g.press(`Space`); // skip it
      s = step();
      continue;
    }
    if (s.state === `address` && s.meter.phase === `idle` && s.ball) {
      // the power the distance asks for (a putt the pin mark's, a full shot the club's carry to
      // where the game aims, as it plays: a dogleg's corner, uphill longer), at least
      // meter.minPower (0.03), under which a release cancels the swing
      const target = Math.max(0.035, s.putt ? s.putt.pin : Math.min(1, ((s.ball.toAim ?? s.ball.toPin) / s.carry) * 0.97));
      g.hold(`Space`, true);
      for (let i = 0; i < 600 && st().meter.power < target && st().meter.phase === `power`; i++) s = step();
      g.hold(`Space`, false);
      s = step();
      // the accuracy tap: as the marker crosses the middle
      for (let i = 0; i < 600 && st().meter.phase === `accuracy`; i++) {
        if (st().meter.marker >= -0.01) {
          g.press(`Space`);
          break;
        }
        s = step();
      }
      s = step();
      continue;
    }
    s = step();
  }
  return { flow, trace, end: st() as unknown as Record<string, unknown>, steps };
}
