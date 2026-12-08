// The course from a hole's data: one seeded height function (simplex noise), the surface
// lookup, and the tree layout. Look and physics both read these. No browser in here.
import { createNoise2D } from 'simplex-noise';
import { CONFIG } from '../config';
import { ellipseDist, ellipseDistFn, lerp, polylineDist, smoothstep } from './math';
import { bunkerLips } from './bunkerLip';
import { mulberry32 } from './rng';
import { terrainFor, treeMixFor } from './style';
import type { Course, Hole, Surface, Tree } from './types';

const F = CONFIG.forest;
const DEAD = CONFIG.arcade.generator.deadTree;

/** The water level of a hole with no pond: far below any ground. */
export const NO_WATER_Y = -1000;

export function buildCourse(hole: Hole): Course {
  // the terrain's values: config's terrain, or a style's over it (CONFIG.terrain itself for a
  // hand-made hole, so it builds exactly as before)
  const T = terrainFor(hole.style),
    mix = treeMixFor(hole.style);
  const rng = mulberry32(hole.seed),
    noiseA = createNoise2D(rng),
    noiseB = createNoise2D(rng),
    corridor = [hole.tee, ...hole.fairway.points, hole.pin],
    baseHeight = (x: number, z: number): number => {
      let h = T.noiseAmp * noiseA(x * T.noiseFreq, z * T.noiseFreq) + T.detailAmp * noiseB(x * T.detailFreq, z * T.detailFreq);
      const d = polylineDist(corridor, x, z);
      h += smoothstep(T.hillStart, T.hillEnd, d) * (T.hillBase + T.hillVary * noiseB(x * T.hillFreq + T.hillOffset, z * T.hillFreq));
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
    if (k < T.bankCutoff) h = bank + T.bankSoftness * Math.log1p(Math.exp(k));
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
  /** A tree at (x, z) with the next numbers from rand: scale, kind, turn. */
  const plant = (rand: () => number, x: number, z: number): void => {
    const s = F.minScale + rand() * F.scaleRange,
      r = rand(),
      // a style's mix (dead trees on the Badlands), else the hand-made pines and round trees
      kind: Tree['kind'] = mix ? (r < mix.dead ? 'dead' : r < mix.dead + mix.pine ? 'pine' : 'round') : r < F.pineChance ? 'pine' : 'round',
      y = heightAt(x, z);
    trees.push({
      x,
      z,
      y,
      s,
      kind,
      rot: rand() * Math.PI * 2,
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
          trees.some(t => Math.hypot(t.x - x, t.z - z) < F.clusterSpacing)
        )
          continue;
        plant(rand, x, z);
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
  }

  return {
    hole,
    heightAt,
    surfaceAt,
    waterAt,
    waterY,
    corridorDist,
    trees,
    seed: hole.seed,
    bunkerLips: bunkerLips(hole.bunkers),
    greenWeight: (x, z) => greenWeight(x, z, greenDist(x, z), waterDist(x, z)),
  };
}
