import { CONFIG } from '../../src/config';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { ellipseDist } from '../../src/game/math';

// Golden scenarios the fixes changed on purpose. golden/physics.json is recorded from the
// ORIGINAL build, so it still holds the old numbers; golden.test.ts skips the entries listed
// here and changed.test.ts checks them against these new values instead.
//
// holeShots 3, 5, 7 (driver -0.2, 3 wood -0.5, driver 0.05 from the tee): out of bounds is now
// decided where the ball comes to rest, not at its first ground contact (fix 5). Each still
// ends out of bounds, but now lands, bounces and rolls first: the carry, landing time, rest
// point, total and events are new. Launch and apex are unchanged.
//
// holeShots 0 and 1 (7 iron and 5 iron at the pin) and preview.tee / preview.putt: the green
// on hole 1 is now a gentle 1.8 % back-to-front plane (course/golf-1 item 1, scope 3.1); it
// fell about 6 % to the right toward the pond. The 7 iron lands 0.25 m sooner (the green is
// higher there) and no longer runs off right: it rests at x 7.5 (was 10.2), 1.7 m shorter;
// the 5 iron lands beyond the green and rests 2 m further right; the tee preview lands on the
// raised green; the putt from (6, -142) at 40 % now rests at (3.9, -148.2), left of where it
// ran off right toward the pond (8.1, -149.7). Launches are unchanged.
// The height grid round the green changes too (tests/unit/changed.test.ts, GREEN_ZONE).
// Every other scenario (every club carry and total in calm and wind, putts, cup, lies, trees,
// the other hole shots) still matches the original build exactly.

/** golden key -> the indices (arrays) or keys (objects) whose values changed. */
export const CHANGED: Record<string, (number | string)[]> = { holeShots: [0, 1, 3, 5, 7], preview: ['tee', 'putt'] };

export const NEW_VALUES: Record<string, Record<number | string, unknown>> = {
  preview: {
    tee: {
      "n": 155,
      "land": {
        "x": 7.002987685502137,
        "y": 1.169480817663891,
        "z": -142.1073160343846
      },
      "rest": {
        "x": 7.012966117880747,
        "z": -142.12958419527195
      },
      "dots": [
        {
          "x": 0.07865747732646375,
          "y": 1.3903886352739736,
          "z": -2.9989686333938046
        },
        {
          "x": 0.1585013273628238,
          "y": 1.3346874813580976,
          "z": -5.997905896840667
        },
        {
          "x": 0.23959121823165425,
          "y": 1.3368195336721025,
          "z": -8.99680974171367
        },
        {
          "x": 0.3221026656381856,
          "y": 1.3708815716082465,
          "z": -11.995674807392874
        },
        {
          "x": 0.40596973843450274,
          "y": 1.425631662910333,
          "z": -14.994502250205198
        },
        {
          "x": 0.4912398631495108,
          "y": 1.5220650077641174,
          "z": -17.993290127054493
        },
        {
          "x": 0.5780054577533139,
          "y": 1.660168656852963,
          "z": -20.99203511516332
        },
        {
          "x": 0.6663191065734629,
          "y": 1.7733070422592219,
          "z": -23.99073491762811
        }
      ]
    },
    putt: {
      "n": 90,
      "land": {
        "x": 3.8683422973138426,
        "z": -148.20777687305474
      },
      "rest": {
        "x": 3.8683422973138426,
        "z": -148.20777687305474
      },
      "dots": [
        {
          "x": 5.925954066643441,
          "y": 1.1505122182401295,
          "z": -142.23878273306454
        },
        {
          "x": 5.851651295030159,
          "y": 1.1548088709152484,
          "z": -142.47748565946003
        },
        {
          "x": 5.777077497145228,
          "y": 1.1591040019921832,
          "z": -142.71610405262308
        },
        {
          "x": 5.702217539053188,
          "y": 1.1633975200222584,
          "z": -142.9546328320717
        },
        {
          "x": 5.627044691861312,
          "y": 1.1676892664559126,
          "z": -143.19306318949694
        },
        {
          "x": 5.551553471431785,
          "y": 1.1719792017476542,
          "z": -143.43139292792702
        }
      ]
    },
  },
  holeShots: {
    0: {
      "clubId": "7i",
      "yaw": 0.026,
      "phase": "rest",
      "carry": 142.27976351899017,
      "carryX": 7.002987685502137,
      "apex": 29.153179492428215,
      "landTime": 6.11666666666665,
      "restX": 7.51539910403236,
      "restZ": -143.27207093458324,
      "total": 143.46904730142018,
      "time": 8.333333333333327,
      "events": "launch land bounce*2 stop"
    },
    1: {
      "clubId": "5i",
      "yaw": 0.026,
      "phase": "rest",
      "carry": 161.8777544349725,
      "carryX": 7.286025344894887,
      "apex": 25.77835141664573,
      "landTime": 5.999999999999984,
      "restX": 10.241015519096356,
      "restZ": -166.25056747462784,
      "total": 166.5656914988743,
      "time": 7.783333333333311,
      "events": "launch land bounce stop"
    },
    3: {
      clubId: 'driver',
      yaw: -0.2,
      phase: 'ob',
      carry: 211.39414248386157,
      carryX: -38.59423657103587,
      apex: 24.964573903255204,
      landTime: 6.06666666666665,
      restX: -42.504036465575986,
      restZ: -236.45344476897748,
      total: 240.24326142263158,
      time: 11.266666666666806,
      events: 'launch land bounce*5 ob',
    },
    5: {
      clubId: '3w',
      yaw: -0.5,
      phase: 'ob',
      carry: 186.05457456405497,
      carryX: -86.19952360310725,
      apex: 22.8542631954232,
      landTime: 5.749999999999985,
      restX: -91.09856958264658,
      restZ: -190.6823724649804,
      total: 211.32609055409563,
      time: 12.550000000000203,
      events: 'launch land bounce*4 ob',
    },
    7: {
      clubId: 'driver',
      yaw: 0.05,
      phase: 'ob',
      carry: 208.58330137773342,
      carryX: 13.05563845642542,
      apex: 24.84641147572657,
      landTime: 6.249999999999983,
      restX: 19.25131612811283,
      restZ: -223.5098137714973,
      total: 224.33735762202858,
      time: 12.36666666666686,
      events: 'launch tree:canopy land bounce*3 ob',
    },
  },
};

/**
 * The green zone on hole 1 (course/golf-1 item 1): the green and its fringe out to
 * terrain.greenFlatEnd times its radii, where the green's plane is laid over the ground. The
 * height golden skips the samples here; changed.test.ts checks them against these sums and
 * checks the slope on the putting surface.
 */
export const GREEN_ZONE = {
  samples: 2106,
  heightSum: 1963.845912678129,
  greenSamples: 730,
};

export function inGreenZone(p: { x: number; z: number }): boolean {
  return ellipseDist(HOLE_1.green, p.x, p.z) < CONFIG.terrain.greenFlatEnd;
}
