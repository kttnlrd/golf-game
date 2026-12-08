// The swing meter: hold to build power (it rises to the max, then falls back), release, then
// tap as the marker sweeps the strip for accuracy. One-step (a casual putt): the release is
// the stroke, dead straight, no accuracy tap. No browser in here.
import { CONFIG } from '../config';

const M = CONFIG.meter;
const ACC = CONFIG.accuracy;

export type MeterState = 'idle' | 'power' | 'accuracy' | 'done';
export type Grade = 'perfect' | 'good' | 'miss';

export interface SwingResult {
  power: number;
  /** Where the tap landed on the strip, -1 to 1. */
  marker: number;
  grade: Grade;
}

/** Perfect inside the perfect zone, good inside the good zone, else a miss. */
export function gradeMarker(marker: number): Grade {
  const a = Math.abs(marker);
  return a <= ACC.perfect ? 'perfect' : a <= ACC.good ? 'good' : 'miss';
}

export class SwingMeter {
  state: MeterState = 'idle';
  power = 0;
  dir = 1;
  marker = -1;
  result: SwingResult | null = null;
  /** Power fill per second (meter.powerRate; a putt may set its own). */
  rate = M.powerRate;
  /** One press: the release ends the swing (no accuracy step). */
  oneStep = false;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.state = 'idle';
    this.power = 0;
    this.dir = 1;
    this.marker = -1;
    this.result = null;
  }

  /** Space, the button or the screen went down. */
  press(): SwingResult | null {
    if (this.state === 'idle') {
      this.state = 'power';
      this.power = 0;
      this.dir = 1;
      return null;
    }
    return this.state === 'accuracy' ? this._finish(this.marker) : null;
  }

  /** It came up: a power that barely moved cancels the swing; one-step, the swing is done. */
  release(): SwingResult | null {
    if (this.state === 'power') {
      if (this.power < M.minPower) this.reset();
      else if (this.oneStep) return this._finish(0);
      else {
        this.state = 'accuracy';
        this.marker = -1;
      }
    }
    return null;
  }

  _finish(marker: number): SwingResult {
    this.state = 'done';
    this.result = { power: this.power, marker, grade: gradeMarker(marker) };
    return this.result;
  }

  /** Advances the meter by dt; returns the result when the marker runs off the strip. */
  update(dt: number): SwingResult | null {
    if (this.state === 'power') {
      this.power += this.dir * this.rate * dt;
      if (this.power >= M.maxPower) {
        this.power = M.maxPower;
        this.dir = -1;
      }
      if (this.power <= 0) {
        this.power = 0;
        this.dir = 1;
      }
    } else if (this.state === 'accuracy' && ((this.marker += (2 / M.accuracySweep) * dt), this.marker >= 1)) return this._finish(1);
    return null;
  }
}
