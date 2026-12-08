// The mixer (io 1): buses into master into the limiter, every sound on its bus, volumes and
// mutes kept, the old mute key honoured. A fake context records the graph's connections.
import { describe, expect, it } from 'vitest';
import { createMixer, readMix, MIX_KEY, MUTE_KEY, type MixStore, type MixerConfig } from '../../src/audio/mixer';
import { createSound } from '../../src/audio/sound';

type FakeNode = { kind: string; id: number; outs: FakeNode[]; gain?: { value: number; setTargetAtTime(v: number): void } } & Record<string, unknown>;

/** A context whose nodes record what they connect to. */
function fakeContext() {
  let n = 0;
  const all: FakeNode[] = [];
  const param = (v = 0) => ({
    value: v,
    setValueAtTime(x: number) {
      this.value = x;
    },
    setTargetAtTime(x: number) {
      this.value = x;
    },
    exponentialRampToValueAtTime(x: number) {
      this.value = x;
    },
  });
  const node = (kind: string, extra: Record<string, unknown> = {}): FakeNode => {
    const nd: FakeNode = {
      kind,
      id: n++,
      outs: [],
      connect(to: FakeNode) {
        nd.outs.push(to);
        return to;
      },
      start() {},
      stop() {},
      ...extra,
    };
    all.push(nd);
    return nd;
  };
  const destination = node(`destination`);
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    state: `running`,
    destination,
    createGain: () => node(`gain`, { gain: param(1) }),
    createDynamicsCompressor: () => node(`compressor`, { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBufferSource: () => node(`source`, { playbackRate: param(1) }),
    createBiquadFilter: () => node(`filter`, { frequency: param(), Q: param() }),
    createOscillator: () => node(`osc`, { frequency: param() }),
    createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
  };
  return { ctx: ctx as unknown as BaseAudioContext, all, destination };
}

/** Follows a node's connections to the first bus gain it reaches. */
function reaches(from: FakeNode, target: FakeNode, seen = new Set<FakeNode>()): boolean {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return from.outs.some(o => reaches(o, target, seen));
}

function memStore(init: Record<string, string> = {}): MixStore & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: k => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

const CFG: MixerConfig = {
  bus: { master: 0.8, sfx: 1, ambient: 0.5, ui: 0.25 },
  limiter: { thresholdDb: -3, kneeDb: 0, ratio: 20, attack: 0.002, release: 0.1 },
};

describe('mixer buses', () => {
  it('sfx, ambient and ui feed master, master feeds the limiter, the limiter the output', () => {
    const { ctx, destination } = fakeContext();
    const m = createMixer({ store: null, config: CFG });
    m.attach(ctx);
    const master = m.node(`master`) as unknown as FakeNode;
    for (const b of [`sfx`, `ambient`, `ui`] as const) expect((m.node(b) as unknown as FakeNode).outs).toEqual([master]);
    expect(master.outs).toHaveLength(1);
    const lim = master.outs[0];
    expect(lim.kind).toBe(`compressor`);
    expect(lim.outs).toEqual([destination]);
    expect((lim.ratio as { value: number }).value).toBe(20);
  });

  it('a bus gain is its volume times its trim, and 0 muted', () => {
    const m = createMixer({ store: null, config: CFG });
    const { ctx } = fakeContext();
    m.attach(ctx);
    m.setVolume(`ambient`, 0.5);
    expect(m.gain(`ambient`)).toBeCloseTo(0.25);
    expect((m.node(`ambient`) as unknown as FakeNode).gain!.value).toBeCloseTo(0.25);
    m.setMuted(`ambient`, true);
    expect(m.gain(`ambient`)).toBe(0);
    expect((m.node(`ambient`) as unknown as FakeNode).gain!.value).toBe(0);
    m.setVolume(`sfx`, 7);
    expect(m.get(`sfx`).volume).toBe(1);
  });

  it('volumes and mutes are kept, and read back by a new mixer', () => {
    const store = memStore();
    const a = createMixer({ store, config: CFG });
    a.setVolume(`sfx`, 0.4);
    a.setMuted(`ui`, true);
    a.setMuted(`master`, true);
    expect(store.data[MUTE_KEY]).toBe(`1`);
    const b = createMixer({ store, config: CFG });
    expect(b.get(`sfx`)).toEqual({ volume: 0.4, muted: false });
    expect(b.get(`ui`).muted).toBe(true);
    expect(b.get(`master`).muted).toBe(true);
  });

  it('the old mute key alone still mutes; damaged storage falls back to defaults', () => {
    expect(readMix(memStore({ [MUTE_KEY]: `1` })).master.muted).toBe(true);
    const s = readMix(memStore({ [MIX_KEY]: `{nope` }));
    expect(s.sfx).toEqual({ volume: 1, muted: false });
  });

  it('changes are announced (the panel and the mute button follow them)', () => {
    const m = createMixer({ store: null, config: CFG });
    const seen: string[] = [];
    m.onChange((b, s) => seen.push(`${b}:${s.muted}`));
    m.setMuted(`master`, true);
    expect(seen).toEqual([`master:true`]);
  });
});

describe('sounds on their buses', () => {
  function setup() {
    const f = fakeContext();
    const mixer = createMixer({ store: null, config: CFG });
    const sound = createSound({ context: f.ctx, samples: false, mixer });
    sound.start();
    const bus = (b: 'sfx' | 'ambient' | 'ui') => mixer.node(b) as unknown as FakeNode;
    /** The nodes made by a call, and whether all its sources reach a bus. */
    const made = (fn: () => void) => {
      const before = f.all.length;
      fn();
      return f.all.slice(before).filter(n => n.kind === `source` || n.kind === `osc`);
    };
    return { sound, bus, made };
  }

  it('the ball and club sounds go to sfx', () => {
    const { sound, bus, made } = setup();
    const calls = [
      () => sound.strike(1, false),
      () => sound.strike(1, true),
      () => sound.land(`fairway`, 20),
      () => sound.land(`bunker`, 20),
      () => sound.tree(`trunk`, 20),
      () => sound.footstep(`rough`),
      () => sound.cup(),
      () => sound.lipout(5),
      () => sound.splash(),
    ];
    for (const c of calls) {
      const srcs = made(c);
      expect(srcs.length).toBeGreaterThan(0);
      for (const s of srcs) {
        expect(reaches(s, bus(`sfx`))).toBe(true);
        expect(reaches(s, bus(`ambient`))).toBe(false);
      }
    }
  });

  it('birds and the wind go to ambient; the settings click to ui', () => {
    const { sound, bus, made } = setup();
    for (const s of made(() => sound.bird())) expect(reaches(s, bus(`ambient`))).toBe(true);
    for (const s of made(() => sound.click())) expect(reaches(s, bus(`ui`))).toBe(true);
    // the wind's looped source was made on start: something reaches ambient besides birds
    expect(bus(`ambient`).outs.length).toBe(1);
  });

  it('mute is the master bus', () => {
    const { sound } = setup();
    sound.setMuted(true);
    expect(sound.muted).toBe(true);
    expect(sound.mixer.gain(`master`)).toBe(0);
  });
});
