// The perf overlay (dev server only: app/robust.ts imports this behind import.meta.env.DEV,
// so no build carries it). P, or ?perf in the address, shows it: fps, frame time (mean and
// p95 over the last 2 s), draw calls, triangles, geometries, textures and programs on the GPU,
// the JS heap where the browser reports it, and the quality tier.
//
// ?perf=check runs the fixed scenario `npm run perf:check` measures (tests/perf/perf-check.mjs):
// the title's orbit, then Tee off, the flyover skipped, and the tee shot's address view; each
// phase's frame and renderer stats go to window.__perfReport.
import type * as THREE from 'three';
import type { QualityController } from '../render/quality';

export interface PerfOptions {
  renderer: THREE.WebGLRenderer;
  quality: QualityController;
  state(): string;
  paused(): boolean;
}

export interface PhaseStats {
  frames: number;
  seconds: number;
  fps: number;
  frameMs: { mean: number; p50: number; p95: number; max: number };
  drawCalls: { mean: number; max: number };
  triangles: { mean: number; max: number };
  geometries: number;
  textures: number;
  programs: number;
  pixelRatio: number;
}

declare global {
  interface Window {
    __perfReport?: { phases: Record<string, PhaseStats>; quality: { choice: string; tier: string }; renderer: string; error?: string };
  }
}

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Frame times and renderer counts over a stretch of frames. */
class Recorder {
  ms: number[] = [];
  calls: number[] = [];
  tris: number[] = [];
  constructor(private r: THREE.WebGLRenderer) {}
  add(ms: number): void {
    const info = this.r.info; // read each time: a restored context replaces renderer.info
    this.ms.push(ms);
    this.calls.push(info.render.calls);
    this.tris.push(info.render.triangles);
  }
  stats(pixelRatio: number): PhaseStats {
    const s = [...this.ms].sort((a, b) => a - b),
      sum = this.ms.reduce((a, b) => a + b, 0),
      mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0),
      info = this.r.info;
    return {
      frames: this.ms.length,
      seconds: round(sum / 1000),
      fps: round(sum ? (1000 * this.ms.length) / sum : 0, 1),
      frameMs: { mean: round(mean(this.ms)), p50: round(pct(s, 0.5)), p95: round(pct(s, 0.95)), max: round(s.at(-1) ?? 0) },
      drawCalls: { mean: round(mean(this.calls), 1), max: Math.max(0, ...this.calls) },
      triangles: { mean: Math.round(mean(this.tris)), max: Math.max(0, ...this.tris) },
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      pixelRatio: round(pixelRatio),
    };
  }
}

export function installPerf(o: PerfOptions): void {
  const params = new URLSearchParams(location.search),
    el = document.createElement(`pre`);
  el.id = `perf-overlay`;
  Object.assign(el.style, {
    position: `fixed`,
    left: `50%`,
    top: `4px`,
    transform: `translateX(-50%)`,
    zIndex: `50`,
    margin: `0`,
    padding: `6px 10px`,
    font: `11px/1.35 ui-monospace, monospace`,
    color: `#eaffea`,
    background: `#0b1d12d9`,
    borderRadius: `4px`,
    pointerEvents: `none`,
    whiteSpace: `pre`,
  });
  el.hidden = !params.has(`perf`);
  document.body.appendChild(el);
  addEventListener(`keydown`, e => {
    if (e.code === `KeyP` && !e.repeat && !(e.target as HTMLElement)?.closest?.(`input, textarea`)) el.hidden = !el.hidden;
  });

  // the overlay: the last 2 s of frames
  let last = 0,
    shownAt = 0;
  const window2s: { t: number; ms: number }[] = [];
  const tick = (t: number) => {
    if (last && !o.paused()) {
      window2s.push({ t, ms: t - last });
      while (window2s.length && window2s[0].t < t - 2000) window2s.shift();
    }
    last = t;
    if (!el.hidden && t - shownAt > 250) {
      shownAt = t;
      const ms = window2s.map(f => f.ms),
        sorted = [...ms].sort((a, b) => a - b),
        mean = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0,
        info = o.renderer.info,
        mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory,
        q = o.quality;
      el.textContent = [
        `${mean ? (1000 / mean).toFixed(0) : `-`} fps   ${mean.toFixed(1)} ms avg   ${pct(sorted, 0.95).toFixed(1)} ms p95`,
        `draws ${info.render.calls}   tris ${info.render.triangles.toLocaleString()}`,
        `geo ${info.memory.geometries}   tex ${info.memory.textures}   prog ${info.programs?.length ?? 0}${mem ? `   heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB` : ``}`,
        `quality ${q.choice}${q.choice === `auto` ? ` -> ${q.tier} (${q.phase})` : ``}   ratio ${q.pixelRatio.toFixed(2)}   ${o.state()}`,
      ].join(`\n`);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  if (params.get(`perf`) === `check`) void runCheck(o);
}

/** The fixed scenario: title orbit, Tee off, flyover skipped, address. */
async function runCheck(o: PerfOptions): Promise<void> {
  const frame = () => new Promise<number>(r => requestAnimationFrame(r));
  const until = async (f: () => boolean, timeoutMs = 120_000) => {
    const t0 = performance.now();
    while (!f()) {
      if (performance.now() - t0 > timeoutMs) throw new Error(`perf check: timed out in state ${o.state()}`);
      await frame();
    }
  };
  const measure = async (seconds: number) => {
    const rec = new Recorder(o.renderer);
    let prev = await frame();
    // a few frames first: a phase's first frames compile shaders
    for (let i = 0; i < 10; i++) prev = await frame();
    const end = prev + seconds * 1000;
    while (prev < end) {
      const t = await frame();
      rec.add(t - prev);
      prev = t;
    }
    return rec.stats(o.quality.pixelRatio);
  };
  const key = (type: string, code: string) => dispatchEvent(new KeyboardEvent(type, { code, key: code === `Space` ? ` ` : code, bubbles: true }));
  const phases: Record<string, PhaseStats> = {};
  try {
    await until(() => document.body.dataset.ready === `1`);
    phases.title = await measure(3);
    document.getElementById(`play`)?.click();
    await until(() => o.state() === `flyover` || o.state() === `address`);
    if (o.state() === `flyover`) {
      key(`keydown`, `Space`);
      key(`keyup`, `Space`);
    }
    await until(() => o.state() === `address`);
    phases.address = await measure(4);
    let renderer = ``;
    try {
      const gl = o.renderer.getContext(),
        dbg = gl.getExtension(`WEBGL_debug_renderer_info`);
      renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    } catch {
      renderer = `(unknown)`;
    }
    window.__perfReport = { phases, quality: { choice: o.quality.choice, tier: o.quality.tier }, renderer };
  } catch (e) {
    window.__perfReport = { phases, quality: { choice: o.quality.choice, tier: o.quality.tier }, renderer: ``, error: String(e) };
  }
}
