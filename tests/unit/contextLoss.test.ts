// WebGL context loss (robust item 1): lost -> paused and the card; restored -> rebuilt,
// resumed, card hidden; not back in time -> failed (Restart hole), logged once; a restore that
// throws fails too. The browser half (WEBGL_lose_context) is tests/integration/robust.spec.ts.
import { describe, expect, it } from 'vitest';
import { ContextLossGuard, type ContextState } from '../../src/render/contextLoss';

function setup(restore: () => void = () => {}) {
  const canvas = new EventTarget(),
    log: string[] = [],
    shown: ContextState[] = [],
    timers: { f: () => void; ms: number; live: boolean }[] = [];
  const g = new ContextLossGuard({
    canvas,
    pause: on => log.push(on ? 'pause' : 'resume'),
    restore: () => {
      log.push('restore');
      restore();
    },
    show: s => shown.push(s),
    timeoutMs: 8000,
    setTimer: (f, ms) => {
      const t = { f, ms, live: true };
      timers.push(t);
      return t;
    },
    clearTimer: t => {
      (t as { live: boolean }).live = false;
    },
    log: m => log.push(`log: ${m}`),
  });
  const lose = () => {
    const e = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(e);
    return e;
  };
  const restored = () => canvas.dispatchEvent(new Event('webglcontextrestored'));
  const fire = () => timers.filter(t => t.live).forEach(t => ((t.live = false), t.f()));
  return { g, log, shown, timers, lose, restored, fire };
}

describe('context loss', () => {
  it('prevents the default, pauses and shows the card; restored: rebuilds, hides, resumes', () => {
    const s = setup();
    const e = s.lose();
    expect(e.defaultPrevented).toBe(true);
    expect(s.g.state).toBe('lost');
    expect(s.log).toEqual(['pause']);
    expect(s.shown).toEqual(['lost']);
    s.restored();
    expect(s.g.state).toBe('ok');
    expect(s.log).toEqual(['pause', 'restore', 'resume']);
    expect(s.shown).toEqual(['lost', 'ok']);
    expect(s.timers[0].live).toBe(false);
    expect(s.g.restored).toBe(1);
  });

  it('not restored in time: failed, Restart hole offered, logged once', () => {
    const s = setup();
    s.lose();
    expect(s.timers[0].ms).toBe(8000);
    s.fire();
    expect(s.g.state).toBe('failed');
    expect(s.shown).toEqual(['lost', 'failed']);
    s.lose(); // a second loss event while failed changes nothing
    s.fire();
    expect(s.log.filter(l => l.startsWith('log:'))).toHaveLength(1);
  });

  it('restored late, after the failure: still recovers', () => {
    const s = setup();
    s.lose();
    s.fire();
    s.restored();
    expect(s.g.state).toBe('ok');
    expect(s.shown.at(-1)).toBe('ok');
    expect(s.log.at(-1)).toBe('resume');
  });

  it('a restore that throws fails instead of resuming a broken game', () => {
    const s = setup(() => {
      throw new Error('out of memory');
    });
    s.lose();
    s.restored();
    expect(s.g.state).toBe('failed');
    expect(s.log).toContain('log: WebGL restore failed: out of memory');
    expect(s.log).not.toContain('resume');
  });

  it('a restored event with no loss is ignored; lost twice and back twice counts two', () => {
    const s = setup();
    s.restored();
    expect(s.log).toEqual([]);
    s.lose();
    s.restored();
    s.lose();
    s.restored();
    expect(s.g.restored).toBe(2);
    s.g.dispose();
    s.lose();
    expect(s.g.state).toBe('ok');
  });
});
