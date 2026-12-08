// Quality tiers (robust item 2): the hints, the startup benchmark, the adaptive resolution
// folded in, Auto stepping down in play, a manual choice kept and never auto-changed.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { QualityController, benchTier, currentQuality, hintTier, median, tierSettings, type QualityChoice, type QualityTarget } from '../../src/render/quality';

const Q = CONFIG.quality;
const R = CONFIG.render;

function fake() {
  const log: string[] = [];
  const target: QualityTarget & { ratio: number } = {
    ratio: 0,
    setPixelRatio(r) {
      target.ratio = r;
      log.push(`ratio ${r.toFixed(2)}`);
    },
    setShadows: (on, size) => log.push(`shadows ${on} ${size}`),
    setTreeDistance: m => log.push(`trees ${m}`),
    setDetail: (t, w) => log.push(`detail ${t} ${w}`),
    setGrass: g => log.push(`grass ${g}`),
  };
  return { target, log };
}

function controller(o: { stored?: QualityChoice | null; override?: QualityChoice | null; hints?: object; dpr?: number } = {}) {
  const f = fake(),
    kept: QualityChoice[] = [];
  const c = new QualityController({
    target: f.target,
    devicePixelRatio: o.dpr ?? 2,
    hints: o.hints ?? { renderer: 'ANGLE (NVIDIA GeForce RTX 3060)', deviceMemory: 8, cores: 12, touch: false },
    stored: o.stored ?? null,
    store: x => kept.push(x),
    override: o.override,
  });
  return { c, ...f, kept };
}

/** Feeds frames of a fixed time for a number of seconds. */
const run = (c: QualityController, ms: number, seconds: number) => {
  for (let t = 0; t < seconds * 1000; t += ms) c.frame(ms);
};

describe('quality: device hints', () => {
  it('a desktop GPU with memory and cores: high', () => {
    expect(hintTier({ renderer: 'ANGLE (NVIDIA GeForce RTX 3060)', deviceMemory: 8, cores: 12 })).toEqual({ start: 'high', ceiling: 'high' });
  });
  it('software WebGL: low, and Auto never goes above it', () => {
    expect(hintTier({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', cores: 16 })).toEqual({ start: 'low', ceiling: 'low' });
  });
  it('little memory or few cores cap the start', () => {
    expect(hintTier({ deviceMemory: 2 }).start).toBe('low');
    expect(hintTier({ deviceMemory: 4 }).start).toBe('medium');
    expect(hintTier({ cores: 2 }).start).toBe('low');
    expect(hintTier({ cores: 4 }).start).toBe('medium');
  });
  it('a touch screen starts at medium at most, and Auto stays there', () => {
    expect(hintTier({ touch: true, deviceMemory: 8, cores: 8 })).toEqual({ start: 'medium', ceiling: 'medium' });
  });
  it('weak mobile and old integrated GPUs: medium', () => {
    for (const r of ['Mali-G52', 'Adreno (TM) 506', 'PowerVR Rogue GE8320', 'Intel(R) HD Graphics 520']) expect(hintTier({ renderer: r }).start, r).toBe('medium');
    expect(hintTier({ renderer: 'Apple M2' }).start).toBe('high');
  });
});

describe('quality: the startup benchmark', () => {
  it('slow frames step down, very slow two tiers, fast ones up to the ceiling', () => {
    expect(benchTier('high', 'high', Q.benchSlowMs + 1)).toBe('medium');
    expect(benchTier('high', 'high', Q.benchSlowMs * 2 + 1)).toBe('low');
    expect(benchTier('medium', 'high', Q.benchFastMs - 1)).toBe('high');
    expect(benchTier('medium', 'medium', Q.benchFastMs - 1)).toBe('medium');
    expect(benchTier('medium', 'high', (Q.benchFastMs + Q.benchSlowMs) / 2)).toBe('medium');
  });
  it('median', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it('Auto benchmarks after the skipped frames, then moves the tier once', () => {
    const { c, log } = controller();
    expect(c.tier).toBe('high');
    expect(c.phase).toBe('bench');
    for (let i = 0; i < Q.benchSkipFrames + Q.benchFrames - 1; i++) c.frame(40);
    expect(c.tier).toBe('high');
    c.frame(40);
    expect(c.phase).toBe('play');
    expect(c.tier).toBe('medium');
    expect(currentQuality()).toEqual(tierSettings('medium'));
    expect(log).toContain(`grass ${tierSettings('medium').grass}`);
  });
});

describe('quality: in play', () => {
  it('the resolution scale steps down with slow frames and back up with fast ones', () => {
    const { c, target } = controller({ stored: 'high' });
    expect(target.ratio).toBe(2);
    run(c, 1000 / R.slowFps + 5, 1.01);
    expect(c.scale).toBeCloseTo(1 - R.pixelRatioDown);
    expect(target.ratio).toBeCloseTo(2 * (1 - R.pixelRatioDown));
    for (let i = 0; i < 20; i++) run(c, 1000 / R.slowFps + 5, 1.01);
    expect(c.scale).toBeCloseTo(R.minPixelRatioScale);
    for (let i = 0; i < 20; i++) run(c, 1000 / R.fastFps - 3, 1.01);
    expect(c.scale).toBe(1);
  });
  it('Auto steps a tier down when slow at the lowest scale for a while; a manual tier never does', () => {
    const auto = controller({ override: 'auto' }).c;
    run(auto, 16, 2); // the benchmark: fine
    expect(auto.tier).toBe('high');
    for (let i = 0; i < 30; i++) run(auto, Q.downgradeMs + 10, 1.01);
    expect(auto.tier).not.toBe('high');
    const manual = controller({ stored: 'high' }).c;
    for (let i = 0; i < 30; i++) run(manual, Q.downgradeMs + 10, 1.01);
    expect(manual.tier).toBe('high');
  });
  it('ignores hidden-tab gaps and zero frames', () => {
    const { c } = controller({ stored: 'high' });
    c.frame(5000);
    c.frame(0);
    c.frame(NaN);
    expect(c.scale).toBe(1);
  });
});

describe('quality: the choice', () => {
  it('a manual choice applies at once and is kept; Auto benchmarks again', () => {
    const { c, kept, log } = controller();
    c.setChoice('low');
    expect(c.tier).toBe('low');
    expect(kept).toEqual(['low']);
    expect(log).toContain(`shadows false ${tierSettings('low').shadowMapSize}`);
    expect(log).toContain(`detail 0 0`);
    c.setChoice('auto');
    expect(c.phase).toBe('bench');
    expect(c.tier).toBe('high');
  });
  it('?quality= wins over the kept choice and is not kept', () => {
    const { c, kept } = controller({ stored: 'high', override: 'low' });
    expect(c.tier).toBe('low');
    expect(kept).toEqual([]);
  });
  it('the pixel ratio is capped by the tier and the device', () => {
    expect(controller({ stored: 'low', dpr: 3 }).target.ratio).toBe(tierSettings('low').maxPixelRatio);
    expect(controller({ stored: 'high', dpr: 1 }).target.ratio).toBe(1);
  });
  it('every tier sets every setting, and High is the shipped look', () => {
    for (const t of ['low', 'medium', 'high'] as const) {
      const s = tierSettings(t);
      expect(Object.keys(s).sort()).toEqual(['golferLod', 'grass', 'maxPixelRatio', 'shadowMapSize', 'shadows', 'terrainDetail', 'treeNearDistance', 'waterDetail']);
    }
    const high = tierSettings('high');
    expect(high).toMatchObject({ maxPixelRatio: R.maxPixelRatio, grass: 'high', shadows: true, shadowMapSize: R.shadowMapSize, treeNearDistance: CONFIG.forest.nearDistance, terrainDetail: 2, waterDetail: 1, golferLod: 0 });
  });
});
