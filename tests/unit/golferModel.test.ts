// The realistic golfer (src/player/golferModel.ts, docs/golfer-art.md): the clip times the
// session's clocks map to, and the GLB's contents (its clips, both meshes, the club bones).
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { CLIP_DOWNSWING, attackTime, backswingTime, downswingTime, walkClip } from '../../src/player/golferModel';
import META from '../../assets/golfer/golfer.json';

const GLB = resolve(import.meta.dirname, '../../assets/golfer/golfer.glb');
const m = (clip: 'swing' | 'putt', k: string) => (META.clips[clip].markers as Record<string, number>)[k];

describe('the realistic golfer: clip timing', () => {
  it("Arcade's attack: the wind-up along the backswing, then through impact into part of the follow-through, never back up", () => {
    expect(attackTime(0.3, 1, false)).toBeCloseTo(backswingTime(false, 0.3), 9);
    expect(attackTime(1, 1, false)).toBeCloseTo(m('swing', 'top'), 9);
    for (const wind of [0.3, 0.65, 1]) {
      let last = -Infinity;
      // the strike: k from the wind-up down through 0 (impact) to -1 (the finish)
      for (let k = wind; k >= -1; k -= 0.05) {
        const t = attackTime(wind, k, true);
        expect(t).toBeGreaterThanOrEqual(last - 1e-9);
        last = t;
      }
      expect(attackTime(wind, 0, true)).toBeCloseTo(m('swing', 'impact'), 9);
      expect(attackTime(wind, -1, true)).toBeGreaterThan(m('swing', 'impact'));
    }
  });

  it('flow.downswingTime is the swing clip top-to-impact time, so impact lands on the strike step', () => {
    expect(CONFIG.flow.downswingTime).toBeCloseTo(CLIP_DOWNSWING, 2);
  });
  it('the backswing runs takeaway to top with the power', () => {
    for (const putting of [false, true]) {
      const c = putting ? 'putt' : 'swing';
      expect(backswingTime(putting, 0)).toBeCloseTo(m(c, 'takeaway'), 9);
      expect(backswingTime(putting, 1)).toBeCloseTo(m(c, 'top'), 9);
      expect(backswingTime(putting, 1.4)).toBeCloseTo(m(c, 'top'), 9);
      expect(backswingTime(putting, 0.5)).toBeGreaterThan(m(c, 'takeaway'));
    }
  });
  it('the downswing ends at impact from any backswing, and never goes back up', () => {
    for (const putting of [false, true]) {
      const c = putting ? 'putt' : 'swing';
      for (const power of [0.1, 0.5, 1]) {
        const from = backswingTime(putting, power);
        expect(downswingTime(putting, from, 1)).toBeCloseTo(m(c, 'impact'), 9);
        // the start is past the top (on the way down) and moves on with k
        expect(downswingTime(putting, from, 0)).toBeGreaterThanOrEqual(m(c, 'top') - 1e-9);
        let last = -Infinity;
        for (let k = 0; k <= 1.0001; k += 0.1) {
          const t = downswingTime(putting, from, k);
          expect(t).toBeGreaterThanOrEqual(last);
          last = t;
        }
      }
    }
    // a full backswing comes down top to impact
    expect(downswingTime(false, m('swing', 'top'), 0)).toBeCloseTo(m('swing', 'top'), 9);
  });
  it('the walk clip plays at the walk speed over its stride (no foot sliding)', () => {
    const w = walkClip(10, CONFIG.flow.walkSpeed);
    expect(w.clip).toBe('walk');
    expect(w.rate * META.clips.walk.speed).toBeCloseTo(CONFIG.flow.walkSpeed, 9);
    expect(walkClip(1.5, 1.6).clip).toBe('walk_slow');
  });
});

describe('the realistic golfer: the GLB', () => {
  const buf = readFileSync(GLB),
    json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8')) as {
      nodes: { name?: string }[];
      animations: { name: string }[];
      extensionsRequired?: string[];
    };
  it('has every clip the markers name, both meshes and the club bones', () => {
    const names = new Set(json.nodes.map(n => n.name));
    for (const n of ['LOD0', 'LOD1', 'ClubR', 'ClubL', 'Head', 'Spine1']) expect(names.has(n), n).toBe(true);
    expect(json.animations.map(a => a.name).sort()).toEqual(Object.keys(META.clips).sort());
  });
  it('needs only extensions three.js reads (meshopt, quantization, WebP) and stays in its size budget', () => {
    for (const e of json.extensionsRequired ?? []) expect(['EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp']).toContain(e);
    expect(statSync(GLB).size).toBeLessThan(800 * 1024);
  });
});
