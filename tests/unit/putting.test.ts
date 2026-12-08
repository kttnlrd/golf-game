// The putting changes (tag putting/golf-1): the big casual cup and its capture speed, the
// difficulty presets, and (as they land) putt range scaling, the pin mark and gimmes.
import { describe, expect, it } from 'vitest';
import { BallSim, SURFACES, captureSpeed } from '../../src/game/ball';
import { playRules, parseDifficulty } from '../../src/game/difficulty';

const GREEN = SURFACES.green.rollDecel;
const flatGreen = () => ({ heightAt: () => 0, surfaceAt: () => 'green' as const });

/** A straight putt along -z on a flat green at a cup `dist` m away, `offset` m to the side,
 * arriving at the cup's line at `arrive` m/s. Returns how it ended. */
function puttAt(cup: { radius: number; captureSpeed?: number }, dist: number, offset: number, arrive: number) {
  const sim = new BallSim({ ...flatGreen(), cup: { x: offset, z: -dist, ...cup } }),
    events: string[] = [];
  sim.onEvent = t => events.push(t);
  sim.place(0, 0);
  sim.launch({ speed: Math.sqrt(arrive * arrive + 2 * GREEN * dist) });
  for (let i = 0; i < 60 * 60 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) sim.step(1 / 60);
  return { phase: sim.phase, lipout: events.includes('lipout'), rest: { ...sim.position } };
}

describe('the casual cup', () => {
  const casual = playRules('casual').cup,
    real = playRules('real').cup;

  it('is about three times the real cup, with its own capture speed', () => {
    expect(casual.radius).toBe(0.16);
    expect(casual.radius / real.radius).toBeGreaterThan(2.9);
    expect(casual.captureSpeed).toBe(2.4);
    expect(real.radius).toBe(0.054);
    expect(real.captureSpeed).toBeUndefined();
  });

  it('capture speed: the configured speed over the middle, falling to 0 at the rim', () => {
    expect(captureSpeed(0, casual.radius, casual.captureSpeed)).toBe(2.4);
    expect(captureSpeed(0.08, casual.radius, casual.captureSpeed)).toBeCloseTo(2.4 * Math.sqrt(0.75), 12);
    expect(captureSpeed(0.16, casual.radius, casual.captureSpeed)).toBe(0);
    // the real cup keeps the original rule
    expect(captureSpeed(0, real.radius, real.captureSpeed)).toBe(1.63);
  });

  it('a firm putt (2 m/s at the cup, would roll 3.6 m past) drops dead centre', () => {
    expect(puttAt(casual, 4, 0, 2).phase).toBe('holed');
    // the real cup: the same putt lips out or runs past
    expect(puttAt(real, 4, 0, 2).phase).toBe('rest');
  });

  it('a putt 12 cm off line drops in the casual cup and misses the real one', () => {
    expect(puttAt(casual, 4, 0.12, 0.6).phase).toBe('holed');
    expect(puttAt(real, 4, 0.12, 0.6).phase).toBe('rest');
  });

  it('a ram still lips out', () => {
    const r = puttAt(casual, 4, 0.05, 3.2);
    expect(r.lipout).toBe(true);
    expect(r.phase).toBe('rest');
  });

  it('a ball that dies on the lip of the big cup drops', () => {
    expect(puttAt(casual, 3, 0.1, 0.05).phase).toBe('holed');
  });
});

describe('difficulty presets', () => {
  it('unknown or missing stored values fall back to Casual', () => {
    expect(parseDifficulty(null)).toBe('casual');
    expect(parseDifficulty('hard')).toBe('casual');
    expect(parseDifficulty('real')).toBe('real');
    expect(parseDifficulty('casual')).toBe('casual');
  });
});
