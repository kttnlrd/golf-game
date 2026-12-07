// Every tuning value the game reads, from data/config.json (one line each in
// data/config-notes.md). The game came in through the door with no config.js, so there
// is no tweak panel: these are plain values, read once at load.
import raw from '../data/config.json';

export type Config = typeof raw;
export const CONFIG: Config = raw;

/** Degrees to radians, the factor the physics and clubs multiply by. */
export const DEG = Math.PI / 180;
