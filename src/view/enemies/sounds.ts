// The enemies' sounds on the mixer's sfx bus, synthesised (a plover's screech and peck, a
// goose's honk, a gopher's pop and scurry, the mower's putter) or Kenney's recordings (the
// club's thwack on a hit, a step for a knock). Quieter the further away. Volumes:
// arcade.enemies.sounds.
import type { Sound } from '../../audio/sound';
import { CONFIG } from '../../config';
import type { EnemyEvent } from '../../game/enemies';

const V = CONFIG[`arcade.enemies`].sounds;

/** Plays an enemy's moment at a distance (m) from the camera. */
export function playEnemy(sound: Sound, e: EnemyEvent, distance: number): void {
  const fx = sound.sfx,
    k = 1 / (1 + distance / V.falloffM);
  switch (e.type) {
    case `swoop`:
      // the masked lapwing's angry kek-kek-kek
      for (let i = 0; i < 3; i++) fx.tone(`sawtooth`, 2300, V.plover * k, 0.07, i * 0.1, 1700);
      break;
    case `peck`:
      fx.burst(`bandpass`, 3200, 3, V.plover * k, 0.04);
      fx.burst(`bandpass`, 2800, 3, V.plover * k, 0.04, 0.09);
      if (!e.ball) fx.sample(`step`, V.hit * 0.6, 1.3);
      break;
    case `honk`:
      fx.tone(`square`, 330, V.goose * k, 0.16, 0, 280);
      fx.tone(`square`, 310, V.goose * k * 0.8, 0.14, 0.2, 260);
      break;
    case `goose`:
      fx.tone(`square`, 360, V.goose * k, 0.2, 0, 240);
      fx.sample(`step`, V.hit, 0.8);
      break;
    case `pop`:
      fx.tone(`sine`, 520, V.gopher * k, 0.12, 0, 980);
      fx.burst(`lowpass`, 600, 0.7, V.gopher * k * 0.7, 0.15);
      break;
    case `moveBall`:
      for (let i = 0; i < 5; i++) fx.burst(`bandpass`, 1800 + i * 150, 2, V.gopher * k * 0.6, 0.03, i * 0.05);
      fx.tone(`sine`, 1300, V.gopher * k * 0.5, 0.08, 0.28, 1700);
      break;
    case `runOver`:
      fx.tone(`square`, 392, V.mower * 3 * k, 0.15);
      fx.tone(`square`, 330, V.mower * 3 * k, 0.2, 0.17);
      break;
    case `hit`:
      if (!fx.sample(`woodMedium`, V.hit, e.grade === `perfect` ? 1.25 : 1)) fx.burst(`lowpass`, 900, 1, V.hit, 0.1);
      fx.burst(`lowpass`, 300, 0.7, V.hit * 0.6, 0.12);
      // a perfect hit rings
      if (e.grade === `perfect`) fx.tone(`sine`, 1320, V.hit * 0.45, 0.25, 0.02, 1760);
      break;
    case `whiff`:
      fx.burst(`bandpass`, 900, 1.2, V.whiff, 0.22, 0, 2600);
      break;
    case `defeat`:
      // the coins: a little rising arpeggio
      [988, 1319, 1568].forEach((hz, i) => fx.tone(`triangle`, hz, V.defeat, 0.12, i * 0.07));
      break;
    case `spawn`:
      break;
  }
}

/** The mower's engine: a low putter, one tick each call. */
export function mowerTick(sound: Sound, distance: number): void {
  const k = 1 / (1 + distance / V.falloffM);
  sound.sfx.burst(`lowpass`, 140, 1.5, V.mower * k, 0.07);
}
