// The input action layer (io 2): bindings resolve keys and buttons to actions, a rebind is
// kept and its conflicts reported, the router does what each action means, the gamepad maps
// through a mocked navigator.getGamepads, and the hints name the bound keys.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  actionsFor,
  bindingText,
  createBindingStore,
  defaultBindings,
  findConflicts,
  hintLabels,
  keyLabel,
  readBindings,
  BIND_KEY,
  type BindStore,
} from '../../src/input/bindings';
import { applyDeadZone, createPadReader, stickAim, type PadLike } from '../../src/input/gamepad';
import { createRouter, type ActionTarget } from '../../src/input/router';
import { keyHints, titleHints } from '../../src/ui/hints';

function memStore(init: Record<string, string> = {}): BindStore & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: k => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

describe('binding resolution', () => {
  it('the default keys are the ones the game always had', () => {
    const b = defaultBindings();
    expect(actionsFor(b, 'key', 'Space')).toEqual(['swing']);
    expect(actionsFor(b, 'key', 'NumpadEnter')).toEqual(['confirm']);
    expect(actionsFor(b, 'key', 'ArrowUp')).toEqual(['clubUp']);
    expect(actionsFor(b, 'key', 'KeyM')).toEqual(['mute']);
    expect(actionsFor(b, 'key', 'KeyQ')).toEqual([]);
    expect(actionsFor(b, 'pad', 'A')).toEqual(['swing']);
    expect(actionsFor(b, 'pad', 'B')).toEqual(['skip']);
    expect(actionsFor(b, 'pad', 'Y')).toEqual(['toggleView']);
    expect(actionsFor(b, 'pad', 'Start')).toEqual(['confirm']);
    expect(findConflicts(b)).toEqual([]);
  });

  it('labels: keys by name, the panel lists every binding', () => {
    expect(keyLabel('KeyJ')).toBe('J');
    expect(keyLabel('ArrowLeft')).toBe('←');
    expect(keyLabel('Digit4')).toBe('4');
    expect(bindingText(defaultBindings(), 'confirm', 'key')).toBe('Enter / Num Enter');
    expect(bindingText(defaultBindings(), 'unplayable', 'key')).toBe('U');
    expect(bindingText(defaultBindings(), 'aimLeft', 'pad')).toBe('D-pad ←');
  });
});

describe('remapping', () => {
  it('a rebind replaces the action\'s key, is kept, and is read back', () => {
    const store = memStore();
    const s = createBindingStore(store);
    expect(s.rebind('swing', 'key', 'KeyJ')).toEqual([]);
    expect(s.actionsFor('key', 'KeyJ')).toEqual(['swing']);
    expect(s.actionsFor('key', 'Space')).toEqual([]);
    expect(JSON.parse(store.data[BIND_KEY]).swing.key).toEqual(['KeyJ']);
    expect(createBindingStore(store).actionsFor('key', 'KeyJ')).toEqual(['swing']);
  });

  it('a key already used by another action is a conflict, shown for both', () => {
    const s = createBindingStore(memStore());
    const c = s.rebind('swing', 'key', 'KeyM');
    expect(c).toEqual([{ device: 'key', code: 'KeyM', actions: ['swing', 'mute'] }]);
    expect(s.conflicts()).toHaveLength(1);
    // both actions still fire from it until one is rebound
    expect(s.actionsFor('key', 'KeyM')).toEqual(['swing', 'mute']);
    s.rebind('mute', 'key', 'KeyN');
    expect(s.conflicts()).toEqual([]);
  });

  it('pad conflicts are separate from key conflicts; unknown buttons are refused', () => {
    const s = createBindingStore(memStore());
    expect(s.rebind('skip', 'pad', 'A')).toEqual([{ device: 'pad', code: 'A', actions: ['swing', 'skip'] }]);
    expect(s.rebind('skip', 'pad', 'Z')).toEqual([]);
    expect(s.get().skip.pad).toEqual(['A']);
  });

  it('reset puts the defaults back; damaged or unknown kept values are ignored', () => {
    const store = memStore();
    const s = createBindingStore(store);
    s.rebind('swing', 'key', 'KeyJ');
    s.reset();
    expect(s.get()).toEqual(defaultBindings());
    expect(readBindings(memStore({ [BIND_KEY]: '{oops' }))).toEqual(defaultBindings());
    expect(readBindings(memStore({ [BIND_KEY]: JSON.stringify({ swing: { pad: ['Nope'] } }) })).swing.pad).toEqual(['A']);
  });

  it('a change is announced (the hints follow it)', () => {
    const s = createBindingStore(null);
    const fn = vi.fn();
    s.onChange(fn);
    s.rebind('toggleView', 'key', 'KeyP');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('hints read the bindings', () => {
  it('swing rebound to J: the hints say J', () => {
    const s = createBindingStore(null);
    s.rebind('swing', 'key', 'KeyJ');
    const L = hintLabels(s.get(), false);
    expect(keyHints('address', false, false, L)).toContain('Hold J to power, release, tap J for accuracy');
    expect(keyHints('walk', false, false, L)).toMatch(/^J or Enter to skip the walk/);
    expect(titleHints(true, L)).toContain('hold J power');
  });

  it('with a pad connected the hints name its buttons', () => {
    const L = hintLabels(defaultBindings(), true);
    const h = keyHints('address', true, false, L);
    expect(h).toContain('Hold A for strength');
    expect(h).toContain('left stick or D-pad ← → to aim');
    expect(h).toContain('D-pad ↑ ↓ club');
    expect(h).toContain('Y putt view');
    expect(h).toContain('Back sound');
    expect(h).not.toContain('drag');
    expect(titleHints(true, L)).toMatch(/^Start tee off/);
  });
});

function target(canStart = false) {
  const calls: string[] = [];
  const t: ActionTarget & { calls: string[]; can: boolean } = {
    calls,
    can: canStart,
    press: () => calls.push('press'),
    release: () => calls.push('release'),
    changeClub: n => calls.push(`club${n}`),
    start: () => calls.push('start'),
    canStart: () => t.can,
    skip: () => calls.push('skip'),
    toggleMute: () => calls.push('mute'),
    toggleView: () => calls.push('view'),
    unplayable: () => calls.push('unplayable'),
  };
  return t;
}

describe('router', () => {
  it('swing: press on down, release on up; repeats ignored; tees off on the title', () => {
    const t = target();
    const r = createRouter(t);
    expect(r.down('swing', { source: 'Space' })).toBe(true);
    r.down('swing', { source: 'Space', repeat: true });
    r.up('swing', 'Space');
    expect(t.calls).toEqual(['press', 'release']);
    t.can = true;
    r.down('swing', { source: 'Space' });
    expect(t.calls.at(-1)).toBe('start');
    // on a focused difficulty button the swing does not tee off
    t.calls.length = 0;
    r.down('swing', { source: 'Enter', onChooser: true });
    expect(t.calls).toEqual(['press']);
  });

  it('confirm tees off, or skips in play; skip skips; clubs one a press', () => {
    const t = target(true);
    const r = createRouter(t);
    r.down('confirm', { source: 'Enter' });
    t.can = false;
    r.up('confirm', 'Enter');
    r.down('confirm', { source: 'Enter' });
    r.down('skip', { source: 'Escape' });
    r.down('clubDown', { source: 'ArrowDown' });
    r.down('clubDown', { source: 'ArrowDown', repeat: true });
    r.down('clubUp', { source: 'ArrowUp' });
    r.down('toggleView', { source: 'KeyV' });
    r.down('mute', { source: 'KeyM' });
    r.down('unplayable', { source: 'KeyU' });
    expect(t.calls).toEqual(['start', 'skip', 'skip', 'club1', 'club-1', 'view', 'mute', 'unplayable']);
  });

  it('aim is held per source; letting go of one keeps the other', () => {
    const r = createRouter(target());
    r.down('aimLeft', { source: 'ArrowLeft' });
    expect(r.aim()).toBe(-1);
    r.down('aimLeft', { source: 'pad' });
    r.up('aimLeft', 'ArrowLeft');
    expect(r.aim()).toBe(-1);
    r.down('aimRight', { source: 'ArrowRight' });
    expect(r.aim()).toBe(0);
    r.releaseAll();
    expect(r.aim()).toBe(0);
  });
});

/** A standard-mapping pad: 17 buttons, 4 axes. */
function mockPad(): PadLike & { press(i: number, on?: boolean): void; axes: number[] } {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  return {
    connected: true,
    mapping: 'standard',
    buttons,
    axes: [0, 0, 0, 0],
    press(i: number, on = true) {
      buttons[i].pressed = on;
      buttons[i].value = on ? 1 : 0;
    },
  };
}

const PAD_CFG = { deadZone: 0.2, stickClubAt: 0.6, stickClubRelease: 0.35, padAimCurve: 1.6 };

describe('gamepad', () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup() {
    const pad = mockPad();
    const pads: (PadLike | null)[] = [null, pad];
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    const t = target();
    const r = createRouter(t);
    const reader = createPadReader({
      getPads: () => navigator.getGamepads() as unknown as (PadLike | null)[],
      bindings: createBindingStore(null),
      config: PAD_CFG,
      handlers: { down: a => r.down(a, { source: 'pad' }), up: a => r.up(a, 'pad') },
    });
    return { pad, pads, t, r, reader };
  }

  it('A is the swing: held, released, tapped', () => {
    const { pad, t, reader } = setup();
    reader.poll();
    expect(reader.connected).toBe(true);
    pad.press(0);
    reader.poll();
    reader.poll(); // still held: no second press
    pad.press(0, false);
    reader.poll();
    pad.press(0);
    reader.poll();
    pad.press(0, false);
    reader.poll();
    expect(t.calls).toEqual(['press', 'release', 'press', 'release']);
  });

  it('B skips, Y the view, Start confirms, Back mutes, the D-pad changes club', () => {
    const { pad, t, reader } = setup();
    for (const i of [1, 3, 9, 8, 12, 13]) {
      pad.press(i);
      reader.poll();
      pad.press(i, false);
      reader.poll();
    }
    expect(t.calls).toEqual(['skip', 'view', 'skip', 'mute', 'club-1', 'club1']);
  });

  it('the stick aims as far as it is pushed, past the dead zone', () => {
    const { pad, reader, r } = setup();
    pad.axes[0] = 0.15;
    reader.poll();
    expect(reader.aim).toBe(0);
    pad.axes[0] = 1;
    reader.poll();
    expect(reader.aim).toBe(1);
    pad.axes[0] = -0.6;
    reader.poll();
    expect(reader.aim).toBeLessThan(0);
    expect(reader.aim).toBeGreaterThan(-0.5);
    // the D-pad aims digitally through the actions
    pad.press(14);
    reader.poll();
    expect(r.aim()).toBe(-1);
    pad.press(14, false);
    reader.poll();
    expect(r.aim()).toBe(0);
  });

  it('the stick changes one club per push', () => {
    const { pad, t, reader } = setup();
    pad.axes[1] = -0.9;
    reader.poll();
    reader.poll();
    pad.axes[1] = -0.5; // not back past the release point
    reader.poll();
    pad.axes[1] = -0.9;
    reader.poll();
    pad.axes[1] = 0;
    reader.poll();
    pad.axes[1] = 0.8;
    reader.poll();
    expect(t.calls).toEqual(['club-1', 'club1']);
  });

  it('a capture takes the next press instead of its action', () => {
    const { pad, t, reader } = setup();
    let got = '';
    reader.capture(b => (got = b));
    pad.press(2);
    reader.poll();
    expect(got).toBe('X');
    expect(t.calls).toEqual([]);
  });

  it('unplugging lets go of what was held; no Gamepad API is no pad', () => {
    const { pad, pads, t, reader } = setup();
    pad.press(0);
    reader.poll();
    pads[1] = null;
    reader.poll();
    expect(reader.connected).toBe(false);
    expect(t.calls).toEqual(['press', 'release']);
    const none = createPadReader({
      getPads: () => {
        throw new Error('blocked');
      },
      bindings: createBindingStore(null),
      config: PAD_CFG,
      handlers: { down: () => {}, up: () => {} },
    });
    none.poll();
    expect(none.connected).toBe(false);
  });

  it('dead zone helpers', () => {
    expect(applyDeadZone(0.1, 0.2)).toBe(0);
    expect(applyDeadZone(-1, 0.2)).toBe(-1);
    expect(applyDeadZone(0.6, 0.2)).toBeCloseTo(0.5);
    expect(stickAim(0.6, PAD_CFG)).toBeCloseTo(0.5 ** 1.6);
  });
});

describe('router: the on-screen sources (engine 2: one input path)', () => {
  it('the Swing button and the view press without teeing off; a tap is forgotten without a release', () => {
    const t = target(true);
    const r = createRouter(t);
    r.down('swing', { source: 'pointer1', noStart: true });
    r.up('swing', 'pointer1');
    r.tap('swing', { source: 'view-tap', noStart: true });
    expect(t.calls).toEqual(['press', 'release', 'press']);
    r.tap('clubUp', { source: 'club-prev' });
    r.tap('clubUp', { source: 'club-prev' });
    expect(t.calls.slice(3)).toEqual(['club-1', 'club-1']);
  });
  it('aim buttons hold per finger, alongside the keys', () => {
    const r = createRouter(target());
    r.down('aimLeft', { source: 'pointer3' });
    r.down('aimLeft', { source: 'ArrowLeft' });
    r.up('aimLeft', 'pointer3');
    expect(r.aim()).toBe(-1);
    r.up('aimLeft', 'ArrowLeft');
    expect(r.aim()).toBe(0);
  });
});
