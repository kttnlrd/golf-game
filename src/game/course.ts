// The course from a hole's data: one seeded height function (simplex noise), the surface
// lookup, and the tree layout. Look and physics both read these. No browser in here.
import { createNoise2D } from 'simplex-noise';
import { CONFIG } from '../config';
import { ellipseDist, ellipseDistFn, lerp, polylineDist, smoothstep } from './math';
import { mulberry32 } from './rng';
import type { Course, Hole, Surface, Tree } from './types';

const T = CONFIG.terrain;
const F = CONFIG.forest;

export function buildCourse(hole: Hole): Course {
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
    waterY = baseHeight(hole.water.x, hole.water.z) - T.waterDrop,
    // the ellipses' rotations worked out once (the same numbers as ellipseDist)
    greenDist = ellipseDistFn(green),
    bunkerDists = hole.bunkers.map(ellipseDistFn),
    waterDist = ellipseDistFn(hole.water);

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
    return h;
  }

  function fairwayHalfWidth(x: number, z: number): number {
    return hole.fairway.halfWidth + T.fairwayWobble * noiseB(x * T.fairwayWobbleFreq + T.fairwayWobbleOffset, z * T.fairwayWobbleFreq);
  }

  /** Over the pond: near it, and the ground is under the water surface. */
  function waterAt(x: number, z: number): boolean {
    return waterDist(x, z) < T.waterSurfaceReach && heightAt(x, z) < waterY + T.waterSurfaceMargin;
  }

  function surfaceAt(x: number, z: number): Surface {
    const b = hole.bounds;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return 'ob';
    if (waterAt(x, z)) return 'water';
    if (greenDist(x, z) < 1) return 'green';
    for (const bunkerDist of bunkerDists) if (bunkerDist(x, z) < 1) return 'bunker';
    return Math.abs(x - teeBox.x) <= teeBox.w / 2 && Math.abs(z - teeBox.z) <= teeBox.d / 2
      ? 'tee'
      : polylineDist(hole.fairway.points, x, z) < fairwayHalfWidth(x, z)
        ? 'fairway'
        : 'rough';
  }

  const corridorDist = (x: number, z: number): number => polylineDist(corridor, x, z),
    trees: Tree[] = [];
  {
    const rand = mulberry32(hole.seed + F.seedOffset),
      b = hole.bounds;
    let tries = 0;
    for (; trees.length < F.count && tries++ < F.attempts; ) {
      const x = b.minX - F.spreadX + rand() * (b.maxX - b.minX + F.extraX),
        z = b.minZ - F.spreadZ + rand() * (b.maxZ - b.minZ + F.extraZ);
      if (
        corridorDist(x, z) < hole.fairway.halfWidth + F.fairwayClearance ||
        ellipseDist(green, x, z) < F.greenClearance ||
        ellipseDist(hole.water, x, z) < F.waterClearance ||
        Math.hypot(x - hole.tee.x, z - hole.tee.z) < F.teeClearance ||
        (x > F.thinRightX && z > hole.pin.z - F.thinBehindPin && rand() < F.thinChance)
      )
        continue;
      const s = F.minScale + rand() * F.scaleRange,
        kind = rand() < F.pineChance ? 'pine' : 'round',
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
            : { y: y + F.roundCanopyY * s, radius: F.roundCanopyRadius * s },
      });
    }
  }

  return { hole, heightAt, surfaceAt, waterAt, waterY, corridorDist, trees, seed: hole.seed };
}
