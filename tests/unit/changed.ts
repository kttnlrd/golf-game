// Golden scenarios the fixes changed on purpose. golden/physics.json is recorded from the
// ORIGINAL build, so it still holds the old numbers; golden.test.ts skips the entries listed
// here and changed.test.ts checks them against these new values instead.
//
// holeShots 3, 5, 7 (driver -0.2, 3 wood -0.5, driver 0.05 from the tee): out of bounds is now
// decided where the ball comes to rest, not at its first ground contact (fix 5). Each still
// ends out of bounds, but now lands, bounces and rolls first: the carry, landing time, rest
// point, total and events are new. Launch and apex are unchanged.
// Every other scenario (every club carry and total, the wind, putts, cup, lies, trees, the
// other hole shots and the preview) still matches the original build exactly.

/** golden key -> the indices of that array whose values changed. */
export const CHANGED: Record<string, number[]> = { holeShots: [3, 5, 7] };

export const NEW_VALUES: Record<string, Record<number, unknown>> = {
  holeShots: {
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
