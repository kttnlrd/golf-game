// The rebuilt rules (src/game/) behind the same face as tests/unit/bundle.ts.
import { AIR_DENSITY, BallSim, SURFACES, captureSpeed, dragCoefficient, liftCoefficient } from '../../src/game/ball';
import { CLUBS, accuracyFromMarker, accuracySpread, shotParams } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { SwingMeter, gradeMarker } from '../../src/game/meter';
import { createPreview, resamplePath } from '../../src/game/preview';
import { mulberry32 } from '../../src/game/rng';
import { resultName, strikeFeel } from '../../src/game/scoring';
import type { PhysicsApi } from './scenarios';

export function loadRebuild(): PhysicsApi {
  return {
    name: 'rebuild',
    hole: HOLE_1,
    buildCourse,
    rng: mulberry32,
    BallSim,
    shotParams,
    clubs: CLUBS,
    greenRollDecel: SURFACES.green.rollDecel,
    surfaces: SURFACES,
    captureSpeed,
    accuracyFromMarker,
    accuracySpread,
    gradeMarker,
    SwingMeter,
    resultName,
    strikeFeel: strikeFeel as PhysicsApi['strikeFeel'],
    createPreview: createPreview as unknown as PhysicsApi['createPreview'],
    resamplePath,
    dragCoefficient,
    liftCoefficient,
    airDensity: AIR_DENSITY,
  };
}
