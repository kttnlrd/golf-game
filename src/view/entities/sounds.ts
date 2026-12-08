// The hazards' sounds on the mixer's sfx bus: synthesised (a blast's thump and crackle, a
// trampoline's boing, a van's horn, a sprinkler's hiss and tick, a gust's rush) or Kenney's
// impact recordings (a ball on a van's metal). Quieter the further the hazard is from the
// camera. Volumes: arcade.hazards.sounds.
import type { Sound } from '../../audio/sound';
import { CONFIG } from '../../config';
import type { EntityEvent } from '../../game/entities/types';

const V = CONFIG.arcade.hazards.sounds;

/** Plays a hazard's event at a distance (m) from the camera. */
export function playHazard(sound: Sound, e: EntityEvent, distance: number): void {
  const fx = sound.sfx,
    k = 1 / (1 + distance / V.falloffM);
  switch (e.type) {
    case 'explosion': {
      const v = V.explosion * Math.max(0.35, k);
      fx.burst('lowpass', 180, 0.8, v, 1.1, 0, 60);
      fx.tone('sine', 85, v * 0.9, 0.7, 0, 32);
      fx.burst('bandpass', 1400, 0.7, v * 0.5, 0.45, 0.02, 300);
      for (let i = 0; i < 4; i++) fx.burst('highpass', 3000, 0.6, v * 0.15, 0.05, 0.12 + i * 0.09);
      break;
    }
    case 'trampoline':
      fx.tone('sine', 170, V.trampoline * k, 0.42, 0, 540);
      fx.tone('triangle', 340, V.trampoline * k * 0.3, 0.3, 0.02, 900);
      break;
    case 'car':
      if (!fx.sample(e.part === 'roof' ? 'tin' : 'metal', V.car * k * Math.min(1, e.speed / 12 + 0.3))) fx.tone('triangle', 900, V.car * k * 0.6, 0.08);
      break;
    case 'carry':
      if (e.on) {
        // a cheery two-note horn
        fx.tone('square', 415, V.horn * k, 0.16);
        fx.tone('square', 523, V.horn * k, 0.2, 0.18);
      }
      break;
    case 'sprinkler':
      if (e.on) fx.burst('highpass', 4500, 0.7, V.sprinkler * k, 0.5, 0, 2500);
      break;
    case 'gust':
      if (e.on) fx.burst('bandpass', 380, 0.6, V.gust * Math.max(0.5, k), 2.6, 0, 1100);
      break;
    case 'knock':
      fx.sample('step', V.knock, 0.7);
      break;
  }
}

/** A running sprinkler's tick (the classic impact sprinkler), each `tickSeconds`. */
export function sprinklerTick(sound: Sound, distance: number): void {
  const k = 1 / (1 + distance / V.falloffM);
  sound.sfx.burst('bandpass', 3800, 4, V.tick * k, 0.03);
}
