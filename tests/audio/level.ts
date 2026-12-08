// The level measurement (io 1): each sound rendered offline through the real mixer (buses at
// full, the limiter on), several takes each (the recordings' variants and pitch vary), and
// measured for sample peak (dBFS) and loudness: the loudest 400 ms window, K-weighted as
// BS.1770 does (momentary LUFS, ungated). Run by tests/audio/measure.mjs.
import { createMixer } from '../../src/audio/mixer';
import { createSound, type Sound } from '../../src/audio/sound';

const SR = 48000;

interface Spec {
  name: string;
  role: 'strike' | 'impact' | 'step' | 'ambient' | 'ui';
  /** Recorded, or forced to its synthesised version. */
  rec: boolean;
  play: (s: Sound) => void;
  dur?: number;
  /** Steady (the wind): measured over its last two seconds, not its loudest window. */
  steady?: boolean;
}

const pair = (name: string, role: Spec['role'], play: Spec['play']): Spec[] => [
  { name, role, rec: true, play },
  { name, role, rec: false, play },
];

const SPECS: Spec[] = [
  { name: `strike full`, role: `strike`, rec: false, play: s => s.strike(1, false) },
  { name: `strike half`, role: `strike`, rec: false, play: s => s.strike(0.5, false) },
  ...pair(`putt full`, `impact`, s => s.strike(1, true)),
  ...pair(`land fairway`, `impact`, s => s.land(`fairway`, 20)),
  ...pair(`land rough`, `impact`, s => s.land(`rough`, 20)),
  ...pair(`land green`, `impact`, s => s.land(`green`, 20)),
  { name: `land bunker`, role: `impact`, rec: false, play: s => s.land(`bunker`, 20) },
  ...pair(`tree trunk`, `impact`, s => s.tree(`trunk`, 25)),
  ...pair(`tree canopy`, `impact`, s => s.tree(`canopy`, 25)),
  ...pair(`cup`, `impact`, s => s.cup()),
  ...pair(`lipout`, `impact`, s => s.lipout(5)),
  { name: `splash`, role: `impact`, rec: false, play: s => s.splash(), dur: 1.5 },
  ...pair(`footstep`, `step`, s => s.footstep(`fairway`)),
  { name: `wind full`, role: `ambient`, rec: false, play: s => s.update({ x: 5, z: 0 }), dur: 4, steady: true },
  { name: `wind still`, role: `ambient`, rec: false, play: s => s.update({ x: 0, z: 0 }), dur: 4, steady: true },
  { name: `bird`, role: `ambient`, rec: false, play: s => s.bird() },
  { name: `ui click`, role: `ui`, rec: false, play: s => s.click() },
];

/** One biquad over a signal, in place. */
function biquad(x: Float32Array, b: number[], a: number[]): void {
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i],
      y0 = b[0] * x0 + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
}

/** K-weighting at 48 kHz (BS.1770-4's two stages). */
function kWeight(data: Float32Array): Float32Array {
  const x = data.slice();
  biquad(x, [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]);
  biquad(x, [1, -2, 1], [1, -1.99004745483398, 0.99007225036621]);
  return x;
}

const meanSquare = (x: Float32Array, from: number, to: number) => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return s / Math.max(1, to - from);
};

async function render(spec: Spec, take: number): Promise<{ peak: number; ms: number }> {
  const dur = spec.dur ?? 1,
    ctx = new OfflineAudioContext(1, Math.round(SR * dur), SR),
    mixer = createMixer({ store: null }),
    sound = createSound({ context: ctx, samples: spec.rec, mixer, seed: 0x1234 + take * 7919 });
  sound.start();
  await sound.loaded();
  spec.play(sound);
  const data = (await ctx.startRendering()).getChannelData(0);
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const k = kWeight(data);
  let ms = 0;
  if (spec.steady) ms = meanSquare(k, data.length - 2 * SR, data.length);
  else for (let i = 0; i + 0.4 * SR <= data.length; i += 0.05 * SR) ms = Math.max(ms, meanSquare(k, i, i + 0.4 * SR));
  return { peak, ms };
}

const dB = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
const lufs = (ms: number) => (ms > 0 ? -0.691 + 10 * Math.log10(ms) : -Infinity);

export interface Row {
  name: string;
  role: string;
  kind: string;
  peakDb: number;
  lufs: number;
}

async function measureAll(takes = 5): Promise<Row[]> {
  const rows: Row[] = [];
  for (const spec of SPECS) {
    let peak = 0,
      ms = 0;
    const n = spec.steady ? 1 : takes;
    for (let t = 0; t < n; t++) {
      const r = await render(spec, t);
      peak = Math.max(peak, r.peak);
      ms += r.ms / n; // the takes' energy averaged
    }
    rows.push({ name: spec.name, role: spec.role, kind: spec.rec ? `recorded` : `synth`, peakDb: +dB(peak).toFixed(1), lufs: +lufs(ms).toFixed(1) });
  }
  return rows;
}

declare global {
  interface Window {
    measureAll: typeof measureAll;
  }
}
window.measureAll = measureAll;
document.getElementById(`out`)!.textContent = `ready`;
