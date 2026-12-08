// The flow state machine (engine 1 item 2): every transition in the table is allowed and
// every other one throws; enter, update and exit run in order; views see every change in
// order; and the HUD's words follow the state (the walk no longer says "Hold to build power").
import { describe, expect, it, vi } from 'vitest';
import { FLOW_STATES, Flow, IllegalTransition, TRANSITIONS, canGo, type FlowState } from '../../src/game/flow';
import { swingText } from '../../src/ui/swingText';
import { hintState, keyHints } from '../../src/ui/hints';
import type { MeterState } from '../../src/game/meter';

const at = (state: FlowState) => new Flow(state);

describe('transitions', () => {
  it('the table names every state, and only states', () => {
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...FLOW_STATES].sort());
    for (const to of Object.values(TRANSITIONS).flat()) expect(FLOW_STATES).toContain(to);
  });

  // one test per pair: allowed pairs go, every other pair throws and leaves the state alone
  for (const from of FLOW_STATES)
    for (const to of FLOW_STATES) {
      const legal = TRANSITIONS[from].includes(to);
      it(`${from} -> ${to} is ${legal ? 'allowed' : 'illegal'}`, () => {
        const f = at(from);
        expect(canGo(from, to)).toBe(legal);
        if (legal) {
          f.go(to);
          expect(f.state).toBe(to);
        } else {
          expect(() => f.go(to)).toThrow(IllegalTransition);
          expect(f.state).toBe(from);
        }
      });
    }

  it('a round: title to the final card and Play again', () => {
    const f = at('title'),
      path: FlowState[] = [
        'flyover', 'address', 'swing', 'address', 'swing', 'downswing', 'flight', 'rolling', 'settle', 'walk', 'address',
        'swing', 'downswing', 'rolling', 'flight', 'rolling', 'settle', 'address', 'swing', 'downswing', 'rolling', 'settle',
        'holed', 'replay', 'card', 'replay', 'card', 'loading', 'flyover', 'address', 'swing', 'downswing', 'flight',
        'settle', 'holed', 'finished', 'replay', 'finished', 'loading', 'flyover',
      ];
    for (const s of path) f.go(s);
    expect(f.state).toBe('flyover');
  });

  it('every state can be reached from the title, and every state can leave', () => {
    const seen = new Set<FlowState>(['title']),
      todo: FlowState[] = ['title'];
    while (todo.length) for (const n of TRANSITIONS[todo.pop()!]) if (!seen.has(n)) (seen.add(n), todo.push(n));
    expect([...seen].sort()).toEqual([...FLOW_STATES].sort());
    for (const s of FLOW_STATES) expect(TRANSITIONS[s].length).toBeGreaterThan(0);
  });

  it('not strict (the built game): an illegal transition is reported and made, never stops the game', () => {
    const report = vi.fn(),
      f = new Flow('flight', { strict: false, report });
    f.go('title');
    expect(f.state).toBe('title');
    expect(report).toHaveBeenCalledWith(expect.any(IllegalTransition));
  });
});

describe('handlers and listeners', () => {
  it('exit, then enter, then listeners; update only in its own state', () => {
    const log: string[] = [],
      f = at('address');
    f.handle('address', { exit: to => log.push(`exit address -> ${to}`), update: dt => log.push(`update address ${dt}`) });
    f.handle('swing', { enter: from => log.push(`enter swing <- ${from}`), update: dt => log.push(`update swing ${dt}`) });
    f.on((to, from) => log.push(`heard ${from} -> ${to}`));
    f.update(0.5);
    f.go('swing');
    f.update(0.25);
    expect(log).toEqual(['update address 0.5', 'exit address -> swing', 'enter swing <- address', 'heard address -> swing', 'update swing 0.25']);
  });

  it('a change made inside a handler waits, so listeners hear every change in order', () => {
    const heard: string[] = [],
      f = at('settle');
    f.handle('address', { enter: () => f.go('swing') });
    f.on((to, from) => heard.push(`${from}>${to}`));
    f.go('address');
    expect(f.state).toBe('swing');
    expect(heard).toEqual(['settle>address', 'address>swing']);
  });

  it('a listener can stop listening; is() checks several states', () => {
    const f = at('card'),
      heard: FlowState[] = [],
      stop = f.on(to => heard.push(to));
    f.go('replay');
    stop();
    f.go('card');
    expect(heard).toEqual(['replay']);
    expect(f.is('card', 'finished')).toBe(true);
    expect(f.is('replay')).toBe(false);
  });
});

describe('the HUD by state', () => {
  const meters: MeterState[] = ['idle', 'power', 'accuracy', 'done'];
  const base = { power: 0.5, putting: false, putt: false, feel: { word: 'Perfect!', cls: 'perfect' } };

  it('walking to the ball: the panel says so and the button skips, whatever the meter', () => {
    for (const meter of meters) {
      const t = swingText({ ...base, flow: 'walk', meter });
      expect(t).toEqual({ step: -1, label: 'Skip', prompt: 'Walking to the ball', cls: '' });
      expect(t.prompt).not.toMatch(/Hold/);
    }
  });

  it('the flyover: the panel says so and the button skips; no power, no "Hold"', () => {
    for (const meter of meters) {
      const t = swingText({ ...base, flow: 'flyover', meter });
      expect(t).toEqual({ step: -1, label: 'Skip', prompt: 'Flyover · press to skip', cls: '' });
      expect(t.prompt).not.toMatch(/Hold|power/i);
    }
  });

  it('at the ball and swinging, the meter decides', () => {
    for (const flow of ['address', 'swing'] as const) {
      expect(swingText({ ...base, flow, meter: 'idle' })).toEqual({ step: 0, label: 'Hold', prompt: 'Hold to build power', cls: '' });
      expect(swingText({ ...base, flow, meter: 'idle', putting: true })).toMatchObject({ prompt: 'Hold to set putt strength' });
      expect(swingText({ ...base, flow, meter: 'power' })).toEqual({ step: 0, label: 'Release', prompt: 'Release on the landing ring', cls: '' });
      expect(swingText({ ...base, flow, meter: 'power', putt: true })).toMatchObject({ prompt: 'Release at the hole mark' });
      expect(swingText({ ...base, flow, meter: 'power', power: 1.05 })).toMatchObject({ prompt: 'Overswing! Release sooner' });
      expect(swingText({ ...base, flow, meter: 'accuracy' })).toEqual({ step: 1, label: 'Tap', prompt: 'Tap as the ring crosses the green dot', cls: '' });
    }
  });

  it('after the strike: the feel, through the flight to the next address', () => {
    for (const flow of ['downswing', 'flight', 'rolling', 'settle', 'holed'] as const) {
      expect(swingText({ ...base, flow, meter: 'done' })).toEqual({ step: 2, label: '·', prompt: 'Perfect!', cls: 'perfect' });
      expect(swingText({ ...base, flow, meter: 'done', feel: null })).toMatchObject({ prompt: '', cls: '' });
    }
  });

  it('every state has words for every meter state', () => {
    for (const flow of FLOW_STATES)
      for (const meter of meters) {
        const t = swingText({ ...base, flow, meter });
        expect(t.label.length).toBeGreaterThan(0);
        expect([-1, 0, 1, 2]).toContain(t.step);
      }
  });

  it('the key line by state: at the ball (aiming or swinging), the flyover, the walk, else none', () => {
    const want: Record<FlowState, string> = {
      title: 'other', flyover: 'flyover', address: 'address', swing: 'address', downswing: 'other', flight: 'other',
      rolling: 'other', settle: 'other', holed: 'other', walk: 'walk', roam: 'roam', replay: 'other', card: 'other', finished: 'other', loading: 'other',
      draft: 'other', shop: 'other', runOver: 'other', runWon: 'other', combat: 'combat',
    };
    for (const s of FLOW_STATES) expect(hintState(s)).toBe(want[s]);
    expect(keyHints(hintState('swing'), false, false)).toContain('tap Space for accuracy');
    expect(keyHints(hintState('walk'), false, false)).toContain('skip the walk');
    expect(keyHints(hintState('flight'), false, false)).toBe('');
  });
});
