// Seeded random numbers (mulberry32). No browser in here.

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return function () {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One seed, a stream per use (`wind`, `ball`): each stream draws only from the seed and its
 * own name, so one use drawing more often never shifts another's numbers. */
export function seededStreams(seed: number): (name: string) => Rng {
  return name => {
    let h = seed >>> 0;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0;
    return mulberry32(h);
  };
}
