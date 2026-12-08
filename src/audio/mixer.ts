// The mixer: three buses (sfx, ambient, ui) into a master bus, then a compressor run as a
// limiter so stacked hits (a strike, a landing and a bird at once) cannot clip. Each bus has a
// volume (0 to 1) and a mute, kept in localStorage; the master's mute is the game's mute (M
// and the sound button) and keeps its old key (golf.muted), so a mute set before the mixer is
// kept. Each bus's trim (data/config.json `audio.bus`) multiplies the player's volume: the
// slider at 100 % is the levelled mix.
//
// The state lives here without an AudioContext (so it can be read, set and tested before the
// first gesture); attach() builds the graph on a context and keeps it in step from then on.
import { CONFIG } from '../config';

/** The buses: master, and the three that feed it. */
export type BusName = 'master' | 'sfx' | 'ambient' | 'ui';
export const BUSES: readonly BusName[] = [`master`, `sfx`, `ambient`, `ui`];

export interface BusState {
  /** The player's volume, 0 to 1. */
  volume: number;
  muted: boolean;
}

/** The little of Storage the mixer needs (localStorage, or a map in tests). */
export interface MixStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface MixerConfig {
  /** Each bus's level at volume 1 (the levelled mix). */
  bus: Record<BusName, number>;
  limiter: { thresholdDb: number; kneeDb: number; ratio: number; attack: number; release: number };
}

export interface Mixer {
  /** A bus's volume and mute. */
  get(bus: BusName): BusState;
  setVolume(bus: BusName, volume: number): void;
  setMuted(bus: BusName, muted: boolean): void;
  /** The gain a bus's node is set to now: 0 when muted, else volume times its trim. */
  gain(bus: BusName): number;
  /** Builds the graph on a context: buses into master, master into the limiter, out. */
  attach(ctx: BaseAudioContext): void;
  /** A bus's node to connect a sound to (null before attach). */
  node(bus: BusName): AudioNode | null;
  /** Called after every change (the sound panel and the mute button follow it). */
  onChange(fn: (bus: BusName, state: BusState) => void): () => void;
}

export const MIX_KEY = `golf.mix`;
export const MUTE_KEY = `golf.muted`;

function defaultConfig(): MixerConfig {
  return { bus: { ...CONFIG.audio.bus }, limiter: { ...CONFIG.audio.limiter } };
}

function safeStore(): MixStore | null {
  try {
    return typeof localStorage === `undefined` ? null : localStorage;
  } catch {
    return null; // storage blocked
  }
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1);

/** Reads the kept mix: unknown or damaged values fall back to full volume, unmuted. */
export function readMix(store: MixStore | null): Record<BusName, BusState> {
  const state = Object.fromEntries(BUSES.map(b => [b, { volume: 1, muted: false }])) as Record<BusName, BusState>;
  if (!store) return state;
  try {
    const saved = JSON.parse(store.getItem(MIX_KEY) ?? `{}`) as Partial<Record<BusName, Partial<BusState>>>;
    for (const b of BUSES) {
      const s = saved?.[b];
      if (s && typeof s === `object`) {
        if (typeof s.volume === `number`) state[b].volume = clamp01(s.volume);
        if (typeof s.muted === `boolean`) state[b].muted = s.muted;
      }
    }
  } catch {
    /* damaged: defaults */
  }
  try {
    const m = store.getItem(MUTE_KEY);
    if (m !== null) state.master.muted = m === `1`;
  } catch {
    /* blocked */
  }
  return state;
}

export function createMixer(opts: { store?: MixStore | null; config?: MixerConfig } = {}): Mixer {
  const store = opts.store === undefined ? safeStore() : opts.store;
  const cfg = opts.config ?? defaultConfig();
  const state = readMix(store);
  const listeners = new Set<(bus: BusName, s: BusState) => void>();
  let ctx: BaseAudioContext | null = null;
  const nodes: Partial<Record<BusName, GainNode>> = {};

  const gain = (b: BusName) => (state[b].muted ? 0 : state[b].volume * cfg.bus[b]);

  function save(): void {
    if (!store) return;
    try {
      store.setItem(MIX_KEY, JSON.stringify(state));
      store.setItem(MUTE_KEY, state.master.muted ? `1` : `0`);
    } catch {
      /* private mode: not kept */
    }
  }

  function apply(b: BusName): void {
    const n = nodes[b];
    // a short ramp, so a slider dragged fast does not click
    if (n && ctx) n.gain.setTargetAtTime(gain(b), ctx.currentTime, 0.015);
  }

  function changed(b: BusName): void {
    save();
    apply(b);
    for (const fn of listeners) fn(b, { ...state[b] });
  }

  return {
    get: b => ({ ...state[b] }),
    gain,
    setVolume(b, v) {
      state[b].volume = clamp01(v);
      changed(b);
    },
    setMuted(b, m) {
      state[b].muted = m;
      changed(b);
    },
    attach(c) {
      if (ctx) return;
      ctx = c;
      for (const b of BUSES) {
        const g = c.createGain();
        g.gain.value = gain(b);
        nodes[b] = g;
      }
      const lim = c.createDynamicsCompressor(),
        L = cfg.limiter;
      lim.threshold.value = L.thresholdDb;
      lim.knee.value = L.kneeDb;
      lim.ratio.value = L.ratio;
      lim.attack.value = L.attack;
      lim.release.value = L.release;
      for (const b of [`sfx`, `ambient`, `ui`] as const) nodes[b]!.connect(nodes.master!);
      nodes.master!.connect(lim).connect(c.destination);
    },
    node: b => nodes[b] ?? null,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
