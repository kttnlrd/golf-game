// The course from a hole's data: one seeded height function (simplex noise), the surface
// lookup, and the tree layout. Look and physics both read these. No browser in here.
import { createNoise2D } from 'simplex-noise';
import { CONFIG } from '../config';
import { ellipseDist, ellipseDistFn, lerp, polylineDist, smoothstep } from './math';
import { bunkerLips } from './bunkerLip';
import { mulberry32 } from './rng';
import { rocksFor, terrainFor, treeMixFor } from './style';
import type { Course, Elevation, Hole, Rock, Surface, Tree } from './types';

const F = CONFIG.forest;
const DEAD = CONFIG.arcade.generator.deadTree;

/** The water level of a hole with no pond: far below any ground. */
export const NO_WATER_Y = -1000;

/** The pond's square (the water surface's mesh, world/water.ts): `[minX, minZ, maxX, maxZ]`, an
 * empty box for a dry hole. Ground under the water's level counts as under water only inside it
 * (on a sloping hole, ground far from the pond may lie lower than its level). */
export function waterBox(hole: Hole): [number, number, number, number] {
  const w = hole.water;
  if (!w) return [1, 1, -1, -1];
  const half = Math.max(w.rx, w.rz) * 1.6;
  return [w.x - half, w.z - half, w.x + half, w.z + half];
}

/** Whether (x, z) is in the pond's square (see waterBox). */
export function nearWater(hole: Hole, x: number, z: number): boolean {
  const [x0, z0, x1, z1] = waterBox(hole);
  return x >= x0 && x <= x1 && z >= z0 && z <= z1;
}

/** A rock's collision sphere: its centre sits this share of its radius below the ground. A
 * scattered rock is a squat lump (its top about 0.47 r up); a placed boulder stands taller
 * (drawn half as tall again, its top about 0.75 r up). */
/** The pond's terrace on a sloping hole: level inside this (ellipse) distance, the ramp's own beyond. */
const TERRACE = [1.3, 6] as const;

export const ROCK_SINK = { scatter: 0.53, placed: 0.25 };

/**
 * The height a hole's `elevation` adds at (x, z), or null for a hole without one (every original
 * hole, which so builds exactly as before). The tee's and the green's heights are eased between
 * along the hole (by how far a point is from each: level round both ends, the change in the
 * middle), and each mound adds its height inside its outline (a bell, level over its `flat`
 * share: a plateau).
 */
export function elevationFn(hole: Hole, E: Elevation | undefined = hole.elevation): ((x: number, z: number) => number) | null {
  if (!E) return null;
  const tee = E.tee ?? 0,
    green = E.green ?? 0,
    ramp = tee !== 0 || green !== 0,
    g = hole.green,
    t0 = hole.teeBox,
    mounds = (E.mounds ?? []).map(m => ({ h: m.h, dist: ellipseDistFn(m), flat: Math.min(0.9, Math.max(0, m.flat ?? 0)) })),
    rampAt = (x: number, z: number): number => {
      const dT = Math.hypot(x - t0.x, z - t0.z),
        dG = Math.hypot(x - g.x, z - g.z);
      return tee + (green - tee) * smoothstep(0.1, 0.9, dT / (dT + dG + 1e-9));
    },
    // a pond sits on a terrace: the ramp holds the pond's own height round it (so the ground
    // below a pond on a slope does not fall away under the water's bank)
    pond = ramp && hole.water ? { dist: ellipseDistFn(hole.water), h: rampAt(hole.water.x, hole.water.z) } : null;
  return (x, z) => {
    let h = 0;
    if (ramp) {
      const r = rampAt(x, z);
      h += pond ? lerp(pond.h, r, smoothstep(TERRACE[0], TERRACE[1], pond.dist(x, z))) : r;
    }
    for (const m of mounds) {
      const r = m.dist(x, z);
      if (r < 1) h += m.h * (r <= m.flat ? 1 : 1 - smoothstep(0, 1, (r - m.flat) / (1 - m.flat)));
    }
    return h;
  };
}

export function buildCourse(hole: Hole): Course {
  // the terrain's values: config's terrain, or a style's over it (CONFIG.terrain itself for a
  // hand-made hole, so it builds exactly as before)
  const T = terrainFor(hole.style),
    mix = treeMixFor(hole.style);
  const rng = mulberry32(hole.seed),
    noiseA = createNoise2D(rng),
    noiseB = createNoise2D(rng),
    corridor = [hole.tee, ...hole.fairway.points, hole.pin],
    // the hole's own hills, hollows and tee and green heights (none on the original holes)
    elev = elevationFn(hole),
    baseHeight = (x: number, z: number): number => {
      let h = T.noiseAmp * noiseA(x * T.noiseFreq, z * T.noiseFreq) + T.detailAmp * noiseB(x * T.detailFreq, z * T.detailFreq);
      const d = polylineDist(corridor, x, z);
      h += smoothstep(T.hillStart, T.hillEnd, d) * (T.hillBase + T.hillVary * noiseB(x * T.hillFreq + T.hillOffset, z * T.hillFreq));
      if (elev) h += elev(x, z);
      return h;
    },
    teeBox = hole.teeBox,
    teeHeight = baseHeight(teeBox.x, teeBox.z) + T.teeRaise,
    green = hole.green,
    greenHeight = baseHeight(green.x, green.z) + T.greenRaise,
    // a hole with no pond: its water level far below the ground and its distance infinite,
    // so the bank, the bed and the splash never apply
    waterY = hole.water ? baseHeight(hole.water.x, hole.water.z) - T.waterDrop : NO_WATER_Y,
    // the ellipses' rotations worked out once (the same numbers as ellipseDist)
    greenDist = ellipseDistFn(green),
    bunkerDists = hole.bunkers.map(ellipseDistFn),
    waterDist = hole.water ? ellipseDistFn(hole.water) : () => Infinity,
    // the putting surface (scope 3.1): a gentle plane tilted up toward the back of the green
    // (along the approach, from the last fairway point to the pin), laid over the ground last
    // so the pond's bank no longer tilts it; bunkers and the pond's edge keep their shape
    approach = hole.fairway.points[hole.fairway.points.length - 1],
    approachLen = Math.hypot(hole.pin.x - approach.x, hole.pin.z - approach.z) || 1,
    ux = (hole.pin.x - approach.x) / approachLen,
    uz = (hole.pin.z - approach.z) / approachLen,
    greenTop = hole.water ? Math.max(greenHeight, waterY + T.bankHeight + T.bankRise) : greenHeight,
    greenSlope = hole.greenSlope;

  function heightAt(x: number, z: number): number {
    let h = baseHeight(x, z);
    const teeD = Math.hypot(
      Math.max(Math.abs(x - teeBox.x) - teeBox.w / 2, 0),
      Math.max(Math.abs(z - teeBox.z) - teeBox.d / 2, 0),
    );
    h = lerp(h, teeHeight, 1 - smoothstep(0, T.teeBlend, teeD));
    const greenD = greenDist(x, z),
      greenPlane = greenHeight - T.greenSlopeZ * (z - green.z) + T.greenSlopeX * (x - green.x);
    h = lerp(h, greenPlane, 1 - smoothstep(T.greenBlendStart, T.greenBlendEnd, greenD));
    for (const bunkerDist of bunkerDists) {
      const d = bunkerDist(x, z);
      h -= T.bunkerDepth * (1 - smoothstep(T.bunkerBlendStart, T.bunkerBlendEnd, d));
    }
    const waterD = waterDist(x, z),
      bank = waterY + T.bankHeight + T.bankRise * smoothstep(T.bankStart, T.bankEnd, waterD),
      k = (h - bank) / T.bankSoftness;
    // the pond's bank holds the ground up to it; on a hole shaped in height only round the pond
    // (ground well away from it may lie lower: a pond above the hole's low end)
    if (k < T.bankCutoff) {
      const held = bank + T.bankSoftness * Math.log1p(Math.exp(k));
      h = elev ? lerp(held, h, smoothstep(T.bankEnd, T.bankEnd + 4, waterD)) : held;
    }
    h = lerp(h, waterY - T.bedDepth, 1 - smoothstep(T.bedStart, T.bedEnd, waterD));
    const w = greenWeight(x, z, greenD, waterD);
    if (w > 0) {
      const back = (x - green.x) * ux + (z - green.z) * uz,
        side = (x - green.x) * -uz + (z - green.z) * ux;
      h = lerp(h, greenTop + greenSlope.back * back + greenSlope.side * side, w);
    }
    return h;
  }

  /** How much of the green's plane a point takes: all of it on the green, easing out over the
   * fringe, none in or round a bunker, none near the pond. */
  function greenWeight(x: number, z: number, greenD: number, waterD: number): number {
    let w = 1 - smoothstep(T.greenFlatStart, T.greenFlatEnd, greenD);
    if (w <= 0) return 0;
    w *= smoothstep(T.greenWaterStart, T.greenWaterEnd, waterD);
    for (const bunkerDist of bunkerDists) w *= smoothstep(T.bunkerBlendEnd, T.greenBunkerEnd, bunkerDist(x, z));
    return w;
  }

  function fairwayHalfWidth(x: number, z: number): number {
    return hole.fairway.halfWidth + T.fairwayWobble * noiseB(x * T.fairwayWobbleFreq + T.fairwayWobbleOffset, z * T.fairwayWobbleFreq);
  }

  /** Over the pond: near it, and the ground is under the water surface. */
  function waterAt(x: number, z: number): boolean {
    return waterDist(x, z) < T.waterSurfaceReach && heightAt(x, z) < waterY + T.waterSurfaceMargin;
  }

  /** The putting surface: inside the green's outline, clear of the pond's bank and of any
   * bunker's lip (where the plane gives way to the ground). */
  function onGreen(x: number, z: number): boolean {
    if (greenDist(x, z) >= 1 || waterDist(x, z) < T.greenWaterEnd) return false;
    for (const bunkerDist of bunkerDists) if (bunkerDist(x, z) < T.greenBunkerEnd) return false;
    return true;
  }

  function surfaceAt(x: number, z: number): Surface {
    const b = hole.bounds;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return 'ob';
    if (waterAt(x, z)) return 'water';
    if (onGreen(x, z)) return 'green';
    for (const bunkerDist of bunkerDists) if (bunkerDist(x, z) < 1) return 'bunker';
    return Math.abs(x - teeBox.x) <= teeBox.w / 2 && Math.abs(z - teeBox.z) <= teeBox.d / 2
      ? 'tee'
      : polylineDist(hole.fairway.points, x, z) < fairwayHalfWidth(x, z)
        ? 'fairway'
        : 'rough';
  }

  const corridorDist = (x: number, z: number): number => polylineDist(corridor, x, z),
    trees: Tree[] = [],
    forest = hole.forest ?? {},
    count = forest.count ?? F.count,
    thinRight = forest.thinRight ?? true,
    pondDist = (x: number, z: number): number => (hole.water ? ellipseDist(hole.water, x, z) : Infinity);
  /** A tree at (x, z) with the next numbers from rand: scale, kind, turn. A clump may scale its
   * trees and name their kind (the same numbers are drawn either way). */
  const plant = (rand: () => number, x: number, z: number, scale = 1, only?: 'pine' | 'round'): void => {
    const s = (F.minScale + rand() * F.scaleRange) * scale,
      r = rand(),
      // a style's mix (dead trees on the Badlands), else the hand-made pines and round trees
      kind: Tree['kind'] = only ?? (mix ? (r < mix.dead ? 'dead' : r < mix.dead + mix.pine ? 'pine' : 'round') : r < F.pineChance ? 'pine' : 'round');
    grow(x, z, s, kind, rand() * Math.PI * 2);
  };
  /** A tree of a given scale, kind and turn. */
  const grow = (x: number, z: number, s: number, kind: Tree['kind'], rot: number): void => {
    const y = heightAt(x, z);
    trees.push({
      x,
      z,
      y,
      s,
      kind,
      rot,
      trunkRadius: F.trunkRadius * s,
      trunkHeight: F.trunkHeight * s,
      canopy:
        kind === 'pine'
          ? { y: y + F.pineCanopyY * s, radius: F.pineCanopyRadius * s }
          : kind === 'dead'
            ? { y: y + DEAD.canopyY * s, radius: DEAD.canopyRadius * s }
            : { y: y + F.roundCanopyY * s, radius: F.roundCanopyRadius * s },
    });
  };
  {
    const rand = mulberry32(hole.seed + F.seedOffset),
      b = hole.bounds,
      attempts = Math.max(F.attempts, Math.round((F.attempts * count) / F.count));
    let tries = 0;
    for (; trees.length < count && tries++ < attempts; ) {
      const x = b.minX - F.spreadX + rand() * (b.maxX - b.minX + F.extraX),
        z = b.minZ - F.spreadZ + rand() * (b.maxZ - b.minZ + F.extraZ);
      if (
        corridorDist(x, z) < hole.fairway.halfWidth + F.fairwayClearance ||
        ellipseDist(green, x, z) < F.greenClearance ||
        pondDist(x, z) < F.waterClearance ||
        Math.hypot(x - hole.tee.x, z - hole.tee.z) < F.teeClearance ||
        (thinRight && x > F.thinRightX && z > hole.pin.z - F.thinBehindPin && rand() < F.thinChance)
      )
        continue;
      plant(rand, x, z);
    }
    // clumps placed on purpose (a dogleg's corner), off the fairway, bunkers, green and water
    for (const c of forest.clusters ?? [])
      for (let k = 0, tries = 0; k < c.n && tries++ < c.n * 40; ) {
        const a = rand() * Math.PI * 2,
          r = c.r * Math.sqrt(rand()),
          x = c.x + Math.cos(a) * r,
          z = c.z + Math.sin(a) * r;
        if (
          polylineDist(hole.fairway.points, x, z) < hole.fairway.halfWidth + F.clusterFairwayClearance ||
          ellipseDist(green, x, z) < F.greenClearance ||
          pondDist(x, z) < F.waterClearance ||
          hole.bunkers.some(e => ellipseDist(e, x, z) < F.clusterBunkerClearance) ||
          trees.some(t => Math.hypot(t.x - x, t.z - z) < F.clusterSpacing * (c.s ?? 1))
        )
          continue;
        plant(rand, x, z, c.s ?? 1, c.kind);
        k++;
      }
    // removals first (they take out scattered and clumped trees only), then trees placed by
    // hand; both after everything else, so a hole without them grows the same woods
    const removed = forest.remove ?? [];
    if (removed.length) {
      const kept = trees.filter(t => !removed.some(r => Math.hypot(t.x - r.x, t.z - r.z) < r.r));
      trees.length = 0;
      trees.push(...kept);
    }
    for (const p of forest.trees ?? []) plant(rand, p.x, p.z);
    // specimen trees: the woods give way round each, then it is planted (its turn from where it
    // stands, so the stream above is not drawn from)
    for (const b of forest.big ?? []) {
      const clear = (b.kind === 'pine' ? F.pineCanopyRadius : F.roundCanopyRadius) * b.s * 0.9,
        kept = trees.filter(t => Math.hypot(t.x - b.x, t.z - b.z) >= clear);
      trees.length = 0;
      trees.push(...kept);
      grow(b.x, b.z, b.s, b.kind ?? 'round', (Math.abs(Math.sin(b.x * 12.9898 + b.z * 78.233)) * 43758.5453) % (Math.PI * 2));
    }
  }

  // the woods give way round the hole's boulders
  if (hole.rocks?.length) {
    const kept = trees.filter(t => !hole.rocks!.some(r => Math.hypot(t.x - r.x, t.z - r.z) < r.r + 1.5));
    trees.length = 0;
    trees.push(...kept);
  }

  // rocks: the hole's boulders, then the style's scatter (the Badlands), off the corridor, the
  // green, the pond, the bunkers and the trees
  const rocks: Rock[] = [],
    addRock = (x: number, z: number, r: number, placed: boolean, rot: number): void => {
      const y = heightAt(x, z);
      rocks.push({ x, y, z, r, cy: y - (placed ? ROCK_SINK.placed : ROCK_SINK.scatter) * r, placed, rot });
    };
  for (const r of hole.rocks ?? []) addRock(r.x, r.z, r.r, true, (Math.abs(Math.sin(r.x * 3.17 + r.z * 7.91)) * 9973) % (Math.PI * 2));
  {
    const n = rocksFor(hole.style),
      b = hole.bounds,
      rand = mulberry32(hole.seed + 313);
    for (let tries = 0, k = 0; k < n && tries < n * 30; tries++) {
      const x = b.minX - F.spreadX + rand() * (b.maxX - b.minX + F.extraX),
        z = b.minZ - F.spreadZ + rand() * (b.maxZ - b.minZ + F.extraZ),
        size = 0.4 + rand() * rand() * 1.8,
        turn = rand() * Math.PI * 2;
      if (
        corridorDist(x, z) < hole.fairway.halfWidth + 12 ||
        ellipseDist(green, x, z) < 2.5 ||
        (hole.water && ellipseDist(hole.water, x, z) < 1.8) ||
        hole.bunkers.some(e => ellipseDist(e, x, z) < 1.6) ||
        trees.some(t => Math.hypot(t.x - x, t.z - z) < 2)
      )
        continue;
      addRock(x, z, size, false, turn);
      k++;
    }
  }

  return {
    hole,
    heightAt,
    surfaceAt,
    waterAt,
    waterY,
    corridorDist,
    trees,
    rocks,
    seed: hole.seed,
    bunkerLips: bunkerLips(hole.bunkers),
    greenWeight: (x, z) => greenWeight(x, z, greenDist(x, z), waterDist(x, z)),
  };
}
