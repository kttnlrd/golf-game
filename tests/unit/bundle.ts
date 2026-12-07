// Loads the ORIGINAL game's rules straight out of the minified build in prototypes/golf/
// (never edited): the course (height function, surfaces, trees), the ball simulator, the club
// table and shot model, accuracy, the meter and scoring. Each is a slice of the bundle's own
// minified source between two markers, run in Node with nothing changed. The golden test
// records numbers from these and asserts the rebuilt modules give the same.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PhysicsApi } from './scenarios';

const BUNDLE = resolve(__dirname, '../../prototypes/golf/index.html');

/** The minified source from `from` up to (not including) `to`; each must occur once. */
function slice(src: string, from: string, to: string): string {
  const a = src.indexOf(from),
    b = src.indexOf(to);
  if (a < 0 || b < 0 || src.indexOf(from, a + 1) >= 0 || src.indexOf(to, b + 1) >= 0 || b <= a)
    throw Error(`bundle marker not found once: ${from} .. ${to}`);
  return src.slice(a, b);
}

export function loadBundle(): PhysicsApi {
  const html = readFileSync(BUNDLE, 'utf8');
  const parts = [
    slice(html, 'var wl={', 'function Kl('), // hole data, simplex noise, mulberry32, maths, course
    slice(html, 'var Tu=', 'var Iu='), // meter, accuracy
    slice(html, 'function Bu(', 'function Vu('), // strike feel
    slice(html, 'function Hu(', 'var Uu='), // result name
    slice(html, 'var Gu=', 'var Kd='), // air, ball simulator, surfaces, trees, clubs, preview
  ];
  const names =
    'wl Gl Ll Ad Ud Pd ld vd Pu Fu ju Au Hu Bu Wd Gd ad id nd'.split(' ');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const get = new Function(`${parts.join(';\n')};\nreturn {${names.join(',')}};`);
  const b = get();
  return {
    name: 'bundle',
    hole: b.wl,
    buildCourse: b.Gl,
    rng: b.Ll,
    BallSim: b.Ad,
    shotParams: b.Ud,
    clubs: b.Pd,
    greenRollDecel: b.ld.green.rollDecel,
    surfaces: b.ld,
    captureSpeed: b.vd,
    accuracyFromMarker: b.Pu,
    accuracySpread: b.Fu,
    gradeMarker: b.ju,
    SwingMeter: b.Au,
    resultName: b.Hu,
    strikeFeel: b.Bu,
    createPreview: b.Wd,
    resamplePath: b.Gd,
    dragCoefficient: b.ad,
    liftCoefficient: b.id,
    airDensity: b.nd,
  };
}
