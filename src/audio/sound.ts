// Sound: the impacts are recorded (Kenney Impact Sounds, CC0, in assets/sounds/); the club
// strike, splash, wind and birds are synthesised with Web Audio (oscillators and filtered
// noise). The AudioContext is created on the first gesture (browsers start it suspended
// otherwise), and the recordings are decoded then. Until a recording is decoded, or where the
// browser cannot decode Ogg, its synthesised stand-in plays. Mute (the HUD button or M) is
// kept in localStorage. Volumes are in data/config.json `audio`.
import { CONFIG } from '../config';
import type { Surface, XZ } from '../game/types';

const A = CONFIG.audio;
const STORE = `golf.muted`;

// Every recording, by file name; imported so the single-file build inlines them. The glob's
// options must be plain string literals: Vite ignores template literals there.
const FILES = import.meta.glob<string>('../../assets/sounds/*.ogg', { eager: true, query: '?url', import: 'default' });

/** A sound's variants: the file names before `_00n.ogg`. */
const GROUPS = {
  step: [`footstep_grass`],
  woodLight: [`impactWood_light`],
  woodMedium: [`impactWood_medium`],
  grass: [`impactSoft_medium`],
  green: [`impactGeneric_light`],
  metal: [`impactMetal_light`],
  tin: [`impactTin_medium`],
  putter: [`impactPlate_light`],
} as const;
type Group = keyof typeof GROUPS;

/** The URLs of a group's variants. */
export function groupFiles(group: Group): string[] {
  return Object.keys(FILES)
    .filter(path => GROUPS[group].some(name => path.includes(`/${name}_`)))
    .sort()
    .map(path => FILES[path]);
}

export interface Sound {
  /** On a gesture: creates (or resumes) the context. Safe to call on every gesture. */
  start(): void;
  readonly muted: boolean;
  setMuted(muted: boolean): void;
  /** The club strikes the ball: louder with power; the putter is a soft tap. */
  strike(power: number, putter: boolean): void;
  /** The ball lands or bounces on a surface at a speed (m/s). */
  land(surface: Surface | undefined, speed: number): void;
  /** The ball hits a tree's trunk or goes through its canopy at a speed (m/s). */
  tree(part: string | undefined, speed: number): void;
  /** A footstep on a surface (walking to the ball). */
  footstep(surface: Surface): void;
  cup(): void;
  /** The ball catches the cup's rim and stays out. */
  lipout(speed: number): void;
  splash(): void;
  /** Each frame: the wind's loudness follows its speed, and the birds sing now and then. */
  update(wind: XZ): void;
  /** The audio buffers held: decoded recordings and the shared noise (made once, never per hole). */
  bufferCount(): number;
}

declare global {
  interface Window {
    /** An AudioContext a check may inject (the replay check's offline context). */
    GAME_AUDIO?: AudioContext;
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(STORE) === `1`;
  } catch {
    return false;
  }
}

export function createSound(): Sound {
  let ac: AudioContext | null = null,
    out: GainNode | null = null,
    noise: AudioBuffer | null = null,
    windGain: GainNode | null = null,
    nextBird = 0,
    muted = readMuted(),
    seed = 0x2545f491;
  // a small fixed-seed generator: the sounds' variety never touches the game's randomness
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const samples: Partial<Record<Group, AudioBuffer[]>> = {};

  /** Decodes every group's recordings (once, after the context exists). */
  function loadSamples(ctx: AudioContext): void {
    for (const group of Object.keys(GROUPS) as Group[]) {
      for (const url of groupFiles(group)) {
        fetch(url)
          .then(r => r.arrayBuffer())
          .then(data => ctx.decodeAudioData(data))
          .then(buffer => (samples[group] ??= []).push(buffer))
          .catch(() => {}); // not decoded: the synthesised stand-in keeps playing
      }
    }
  }

  /** A random variant of a recording at a volume, its pitch varied a little. False if none is ready. */
  function sample(group: Group, vol: number, rate = 1): boolean {
    const list = samples[group];
    if (!ac || !out || !list?.length) return false;
    if (vol <= 0) return true;
    const src = ac.createBufferSource(),
      g = ac.createGain();
    src.buffer = list[Math.floor(rnd() * list.length)];
    src.playbackRate.value = rate * (1 + (rnd() * 2 - 1) * A.samplePitch);
    g.gain.value = vol;
    src.connect(g).connect(out);
    src.start();
    return true;
  }

  /** 0..1 with impact speed (m/s), never below `floor` so a soft hit is still heard. */
  const bySpeed = (speed: number, full: number, floor = 0.15) => Math.max(floor, Math.min(1, speed / full));

  function start(): void {
    if (!ac) {
      try {
        ac = window.GAME_AUDIO ?? new AudioContext();
      } catch {
        return; // no Web Audio: silent
      }
      out = ac.createGain();
      out.gain.value = muted ? 0 : A.master;
      out.connect(ac.destination);
      // one second of white noise, shared by every noisy sound
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
      // the wind: looped noise, low-passed
      const src = ac.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const lp = ac.createBiquadFilter();
      lp.type = `lowpass`;
      lp.frequency.value = A.windCutoffHz;
      windGain = ac.createGain();
      windGain.gain.value = 0;
      src.connect(lp).connect(windGain).connect(out);
      src.start();
      nextBird = ac.currentTime + A.birdGapMin;
      loadSamples(ac);
    }
    if (ac.state === `suspended`) void ac.resume().catch(() => {});
  }

  /** A decaying burst of filtered noise. */
  function burst(type: BiquadFilterType, hz: number, q: number, vol: number, dur: number, at = 0, sweepTo?: number): void {
    if (!ac || !out || !noise || vol <= 0) return;
    const t = ac.currentTime + at,
      src = ac.createBufferSource(),
      f = ac.createBiquadFilter(),
      g = ac.createGain();
    src.buffer = noise;
    f.type = type;
    f.frequency.setValueAtTime(hz, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, rnd() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** A decaying tone, optionally gliding to another pitch. */
  function tone(type: OscillatorType, hz: number, vol: number, dur: number, at = 0, glideTo?: number): void {
    if (!ac || !out || vol <= 0) return;
    const t = ac.currentTime + at,
      o = ac.createOscillator(),
      g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  return {
    start,
    bufferCount: () => Object.values(samples).reduce((n, list) => n + (list?.length ?? 0), 0) + (noise ? 1 : 0),
    get muted() {
      return muted;
    },
    setMuted(m) {
      muted = m;
      try {
        localStorage.setItem(STORE, m ? `1` : `0`);
      } catch {
        /* private mode: not kept */
      }
      if (ac && out) out.gain.setValueAtTime(m ? 0 : A.master, ac.currentTime);
    },
    strike(power, putter) {
      if (putter) {
        // the putter: a soft, short tap
        const v = A.putt * (0.4 + 0.6 * Math.min(1, power));
        if (sample(`putter`, v * A.puttSample)) return;
        tone(`triangle`, 1150, v * 0.6, 0.05);
        burst(`highpass`, 2500, 0.7, v * 0.35, 0.03);
        return;
      }
      // a club: a sharp click and a crack of noise, louder and brighter with power
      const p = Math.min(1.1, power),
        v = A.strike * (0.3 + 0.7 * p);
      burst(`bandpass`, 2200 + 1400 * p, 1.2, v, 0.09);
      tone(`sine`, 1500 + 500 * p, v * 0.5, 0.06, 0, 700);
      burst(`lowpass`, 500, 0.7, v * 0.4, 0.05);
    },
    land(surface, speed) {
      const v = A.land * Math.min(1, speed / A.landFullSpeed);
      if (v < 0.01) return;
      // sand stays synthesised (the pack has no sand); grass and green are recorded
      if (surface === `green` && sample(`green`, v * A.greenSample)) return;
      if (surface !== `bunker` && surface !== `green` && sample(`grass`, v * A.grassSample)) return;
      if (surface === `bunker`) burst(`bandpass`, 1700, 0.6, v * 0.9, 0.22, 0, 900);
      else if (surface === `green`) burst(`lowpass`, 900, 0.8, v * 0.7, 0.07);
      else if (surface === `rough`) burst(`lowpass`, 600, 0.7, v * 0.8, 0.14);
      else burst(`lowpass`, 750, 0.8, v, 0.1); // tee, fairway
    },
    footstep(surface) {
      // a soft scuff: the green and fairway quieter than the rough
      const v = A.footstep * (surface === `rough` ? 1 : 0.7);
      if (sample(`step`, v * A.stepSample)) return;
      burst(`lowpass`, 420 + rnd() * 120, 0.8, v, 0.09);
    },
    tree(part, speed) {
      const k = bySpeed(speed, A.treeFullSpeed);
      if (sample(k > A.treeMediumAt ? `woodMedium` : `woodLight`, A.tree * k * (part === `canopy` ? A.canopyKnock : 1))) {
        if (part === `canopy`) burst(`bandpass`, 3000, 1, A.tree * 0.5 * k, 0.2, 0.02, 1500); // the leaves
        return;
      }
      tone(`triangle`, 320 + rnd() * 80, A.tree, 0.09);
      tone(`triangle`, 540 + rnd() * 80, A.tree * 0.6, 0.07);
      burst(`bandpass`, 3000, 1, A.tree * 0.5, 0.2, 0.02, 1500);
    },
    cup() {
      // the ball drops into the tin cup and rattles against its side
      if (sample(`tin`, A.cup * A.cupSample)) {
        sample(`metal`, A.cup * A.cupSample * 0.5, 1.1);
        return;
      }
      // the ball rattles into the cup
      [0, 0.07, 0.15, 0.26].forEach((at, i) => tone(`triangle`, 1900 - i * 260, A.cup * (1 - i * 0.18), 0.06, at));
      burst(`lowpass`, 400, 0.7, A.cup * 0.5, 0.12, 0.3);
    },
    lipout(speed) {
      if (!sample(`metal`, A.cup * A.cupSample * bySpeed(speed, A.landFullSpeed / 4, 0.3)))
        tone(`triangle`, 1700, A.cup * 0.5, 0.06);
    },
    splash() {
      burst(`lowpass`, 3200, 0.7, A.splash, 0.6, 0, 350);
      for (let i = 0; i < 5; i++) tone(`sine`, 380 + rnd() * 300, A.splash * 0.2, 0.08, 0.15 + i * 0.09 + rnd() * 0.05, 900);
    },
    update(wind) {
      if (!ac || !windGain) return;
      const speed = Math.hypot(wind.x, wind.z);
      windGain.gain.setTargetAtTime(A.wind * (0.25 + Math.min(1, speed / A.windFullMs)), ac.currentTime, 0.5);
      if (ac.currentTime >= nextBird) {
        // a bird: two to four quick falling chirps
        const n = 2 + Math.floor(rnd() * 3),
          hz = 2800 + rnd() * 1600;
        for (let i = 0; i < n; i++) tone(`sine`, hz * (1 + rnd() * 0.1), A.birds, 0.07, i * 0.11, hz * 0.7);
        nextBird = ac.currentTime + A.birdGapMin + rnd() * (A.birdGapMax - A.birdGapMin);
      }
    },
  };
}
