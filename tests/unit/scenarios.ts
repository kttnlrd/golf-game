// The golden scenarios: one procedure run against either the original bundle's functions
// (tests/unit/bundle.ts) or the rebuilt modules (src/game/), giving the same shaped numbers.
// Plain flat ground unless the scenario says otherwise; time stepped at 1/60 s like a frame.
/* eslint-disable @typescript-eslint/no-explicit-any */

export interface PhysicsApi {
  name: string;
  hole: any;
  buildCourse: (hole: any) => any;
  rng: (seed: number) => () => number;
  BallSim: new (opts?: any) => any;
  shotParams: (input: any) => any;
  clubs: { id: string; carry: number }[];
  greenRollDecel: number;
  surfaces: Record<string, any>;
  captureSpeed: (d: number, r?: number) => number;
  accuracyFromMarker: (marker: number, clubId: string, lie: string) => number;
  accuracySpread: (clubId: string, lie: string) => { good: number; miss: number };
  gradeMarker: (marker: number) => string;
  SwingMeter: new () => any;
  resultName: (strokes: number, par: number) => string;
  strikeFeel: (grade: string, accuracy: number) => { word: string; cls: string };
  createPreview: (course: any, wind: any) => { run(...a: any[]): any };
  resamplePath: (path: any[], spacing: number, h: any, max?: number) => any[];
  dragCoefficient: (re: number, s: number) => number;
  liftCoefficient: (s: number) => number;
  airDensity: number;
}

const FRAME = 1 / 60;
const MAX_WIND = 20 / 3.6;

interface ShotOutcome {
  phase: string;
  carry: number | null;
  carryX: number | null;
  apex: number;
  landTime: number | null;
  restX: number;
  restZ: number;
  total: number;
  time: number;
  events: string;
}

/** Plays one shot frame by frame until the ball stops; where it landed, peaked and rested. */
function playShot(api: PhysicsApi, sim: any, shot: any, from = { x: 0, z: 0 }): ShotOutcome {
  let land: any = null,
    landTime: number | null = null,
    t = 0,
    apex = -Infinity;
  const events: string[] = [];
  sim.onEvent = (type: string, d: any) => {
    events.push(type === 'tree' ? `tree:${d.part}` : type);
    if (type === 'land' && !land) {
      land = { x: d.x, z: d.z };
      landTime = t;
    }
  };
  sim.place(from.x, from.z);
  sim.launch(shot);
  for (let i = 0; i < 60 * 120 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) {
    sim.step(FRAME);
    t += FRAME;
    apex = Math.max(apex, sim.position.y);
  }
  const p = sim.position;
  return {
    phase: sim.phase,
    carry: land ? Math.hypot(land.x - from.x, land.z - from.z) : null,
    carryX: land ? land.x - from.x : null,
    apex,
    landTime,
    restX: p.x,
    restZ: p.z,
    total: Math.hypot(p.x - from.x, p.z - from.z),
    time: t,
    events: compress(events),
  };
}

/** "land,bounce,bounce,stop" as "land bounce*2 stop". */
function compress(list: string[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; ) {
    let j = i;
    while (j < list.length && list[j] === list[i]) j++;
    out.push(j - i > 1 ? `${list[i]}*${j - i}` : list[i]);
    i = j;
  }
  return out.join(' ');
}

const flat = (surface: string | ((x: number, z: number) => string)) => ({
  heightAt: () => 0,
  surfaceAt: typeof surface === 'string' ? () => surface : surface,
});

export function runScenarios(api: PhysicsApi) {
  const out: Record<string, any> = {};
  const fullClubs = api.clubs.filter(c => c.carry > 0).map(c => c.id);

  // air and aerodynamics
  out.air = {
    density: api.airDensity,
    cd: [0, 50000, 80000, 120000, 200000].map(re => [0, 0.1, 0.3].map(s => api.dragCoefficient(re, s))),
    cl: [0, 0.05, 0.1, 0.2, 0.25, 0.3, 0.5].map(s => api.liftCoefficient(s)),
  };

  // every club full power from a fairway, flat ground, no wind: carry, apex, roll to rest
  out.clubs = Object.fromEntries(
    fullClubs.map(id => {
      const sim = new api.BallSim(flat('fairway'));
      return [id, { launch: api.shotParams({ clubId: id, power: 1, accuracy: 0, lie: 'fairway', aimYaw: 0 }), ...playShot(api, sim, api.shotParams({ clubId: id, power: 1, lie: 'fairway' })) }];
    }),
  );

  // power curve: 7 iron at part power and overswing
  out.power7i = [0.3, 0.6, 0.8, 1, 1.1].map(power => {
    const sim = new api.BallSim(flat('fairway'));
    return { power, ...playShot(api, sim, api.shotParams({ clubId: '7i', power, lie: 'fairway' })) };
  });

  // 7 iron in the maximum wind (20 km/h): head, tail, and from each side
  const winds: Record<string, { x: number; z: number }> = {
    calm: { x: 0, z: 0 },
    headwind: { x: 0, z: MAX_WIND },
    tailwind: { x: 0, z: -MAX_WIND },
    crossFromLeft: { x: MAX_WIND, z: 0 },
    crossFromRight: { x: -MAX_WIND, z: 0 },
  };
  out.wind7i = Object.fromEntries(
    Object.entries(winds).map(([k, wind]) => {
      const sim = new api.BallSim({ ...flat('fairway'), wind });
      return [k, playShot(api, sim, api.shotParams({ clubId: '7i', power: 1, lie: 'fairway' }))];
    }),
  );

  // hook and slice: 7 iron with missed accuracy
  out.accuracy7i = [-0.6, -0.22, 0.22, 0.6].map(accuracy => {
    const sim = new api.BallSim(flat('fairway'));
    return { accuracy, ...playShot(api, sim, api.shotParams({ clubId: '7i', power: 1, accuracy, lie: 'fairway' })) };
  });

  // putter on a flat green, no cup: distance by power
  out.putts = [0.1, 0.25, 0.5, 0.75, 1, 1.1].map(power => {
    const sim = new api.BallSim(flat('green'));
    return { power, launch: api.shotParams({ clubId: 'putter', power, lie: 'green' }), ...playShot(api, sim, api.shotParams({ clubId: 'putter', power, lie: 'green' })) };
  });
  out.puttFromFringe = api.shotParams({ clubId: 'putter', power: 0.5, lie: 'rough' });

  // the cup: capture speed across it, then putts at a cup 3 m away at speeds and offsets
  out.captureSpeed = [0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.0539, 0.054, 0.06].map(d => api.captureSpeed(d));
  out.cup = [];
  for (const power of [0.06, 0.1, 0.15, 0.2, 0.3, 0.5])
    for (const offset of [0, 0.02, 0.04, 0.05]) {
      const sim = new api.BallSim({ ...flat('green'), cup: { x: offset, z: -3, radius: 0.054 } });
      const r = playShot(api, sim, api.shotParams({ clubId: 'putter', power, lie: 'green' }));
      out.cup.push({ power, offset, phase: r.phase, restX: r.restX, restZ: r.restZ, events: r.events });
    }
  // a chip that lands on the cup
  {
    const sim = new api.BallSim({ ...flat('green'), cup: { x: 0, z: -20, radius: 0.054 } });
    out.chipAtCup = playShot(api, sim, api.shotParams({ clubId: 'sw', power: 0.35, lie: 'fairway' }));
  }

  // lies: launch from rough and bunker, and landing in rough, bunker, green
  out.lies = Object.fromEntries(
    ['tee', 'fairway', 'rough', 'bunker', 'green'].map(lie => {
      const sim = new api.BallSim(flat('fairway'));
      return [lie, { launch: api.shotParams({ clubId: '7i', power: 1, lie }), ...playShot(api, sim, api.shotParams({ clubId: '7i', power: 1, lie })) }];
    }),
  );
  out.landingOn = Object.fromEntries(
    ['fairway', 'rough', 'bunker', 'green'].map(s => {
      const sim = new api.BallSim(flat(s));
      return [s, playShot(api, sim, api.shotParams({ clubId: '9i', power: 1, lie: 'fairway' }))];
    }),
  );

  // accuracy mapping, the grade, the dispersion, the meter
  const markers = [-1, -0.6, -0.35, -0.2, -0.1, 0, 0.05, 0.1, 0.2, 0.35, 0.36, 0.6, 1];
  out.accuracy = Object.fromEntries(
    ['driver', '7i', 'sw', 'putter'].flatMap(c => ['fairway', 'rough', 'bunker'].map(lie => [`${c}/${lie}`, markers.map(m => api.accuracyFromMarker(m, c, lie))])),
  );
  out.spread = Object.fromEntries(['driver', '7i', 'sw'].map(c => [c, api.accuracySpread(c, 'fairway')]));
  out.grades = markers.map(m => api.gradeMarker(m));
  {
    const meter = new api.SwingMeter(),
      trace: any[] = [];
    meter.press();
    for (let i = 0; i < 200; i++) {
      meter.update(FRAME);
      if (i % 20 === 0) trace.push(['power', meter.power, meter.dir]);
    }
    meter.release();
    for (let i = 0; i < 30; i++) meter.update(FRAME);
    trace.push(['marker', meter.marker, meter.state]);
    trace.push(['result', meter.press()]);
    const m2 = new api.SwingMeter();
    m2.press();
    m2.update(0.02);
    m2.release();
    trace.push(['cancel', m2.state]);
    const m3 = new api.SwingMeter();
    m3.press();
    m3.update(0.5);
    m3.release();
    let r = null;
    for (let i = 0; i < 200 && !r; i++) r = m3.update(FRAME);
    trace.push(['runout', r]);
    out.meter = trace;
  }
  out.results = [1, 2, 3, 4, 5, 6, 7].map(s => api.resultName(s, 3));
  out.feel = [
    ['perfect', 0],
    ['good', -0.1],
    ['good', 0.1],
    ['miss', -0.4],
    ['miss', 0.4],
  ].map(([g, a]) => api.strikeFeel(g as string, a as number));

  // trees on flat ground: trunks and canopies, canopy randomness seeded
  out.treesFlat = [
    ['7i', 1, -8],
    ['7i', 1, -20],
    ['7i', 1, -45],
    ['sw', 0.5, -15],
    ['putter', 1, -5],
    ['9i', 0.7, -30],
  ].map(([clubId, power, z]) => {
    const tree = { x: 0.1, z: z as number, y: 0, s: 1, kind: 'round', rot: 0, trunkRadius: 0.3, trunkHeight: 3, canopy: { y: 4.5, radius: 2.3 } };
    const sim = new api.BallSim({ ...flat('fairway'), obstacles: [tree], random: api.rng(7) });
    return { clubId, power, z, ...playShot(api, sim, api.shotParams({ clubId, power, lie: 'fairway' })) };
  });

  // the real hole: course, trees, shots from the tee with canopy randomness seeded
  const course = api.buildCourse(api.hole);
  out.course = {
    waterY: course.waterY,
    trees: course.trees.length,
    treeSums: course.trees.reduce((s: number[], t: any) => [s[0] + t.x, s[1] + t.y, s[2] + t.z, s[3] + t.s + t.rot, s[4] + (t.kind === 'pine' ? 1 : 0)], [0, 0, 0, 0, 0]),
    firstTrees: course.trees.slice(0, 3),
  };
  const shots: any[] = [];
  for (const [clubId, yaw, power] of [
    ['7i', 0.026, 1],
    ['5i', 0.026, 1],
    ['9i', 0.1, 1],
    ['driver', -0.2, 1],
    ['7i', 0.3, 1],
    ['3w', -0.5, 1],
    ['7i', -0.25, 1],
    ['driver', 0.05, 1],
  ] as [string, number, number][]) {
    const sim = new api.BallSim({
      heightAt: course.heightAt,
      surfaceAt: course.surfaceAt,
      cup: { x: api.hole.pin.x, z: api.hole.pin.z, radius: 0.054 },
      wind: { x: 1.2, z: -0.8 },
      obstacles: course.trees,
      random: api.rng(42),
      // the water surface (the rebuild splashes there; the original build ignores these)
      waterY: course.waterY,
      waterAt: course.waterAt,
    });
    shots.push({ clubId, yaw, ...playShot(api, sim, api.shotParams({ clubId, power, lie: 'tee', aimYaw: yaw }), api.hole.tee) });
  }
  out.holeShots = shots;
  // the preview from the tee and from near the green
  const preview = api.createPreview(course, { x: 1.2, z: -0.8 });
  const p1 = preview.run(api.hole.tee, '7i', 1, 0, 'tee', 0.026),
    p2 = preview.run({ x: 6, z: -142 }, 'putter', 0.4, 0, 'green', -0.3);
  out.preview = {
    tee: { n: p1.path.length, land: p1.land, rest: p1.rest, dots: api.resamplePath(p1.path, 3, course.heightAt).slice(0, 8) },
    putt: { n: p2.path.length, land: p2.land, rest: p2.rest, dots: api.resamplePath(p2.path, 0.25, course.heightAt, 1.5) },
  };
  return out;
}

/** Height and surface at every 5 m over the hole and its surrounds (the terrain golden). */
export function sampleCourse(api: PhysicsApi) {
  const course = api.buildCourse(api.hole),
    b = api.hole.bounds,
    heights: number[] = [],
    surfaces: string[] = [],
    points: { x: number; z: number }[] = [];
  for (let z = b.minZ - 60; z <= b.maxZ + 60; z += 5)
    for (let x = b.minX - 60; x <= b.maxX + 60; x += 5) {
      heights.push(course.heightAt(x, z));
      surfaces.push(course.surfaceAt(x, z));
      points.push({ x, z });
    }
  // and fine samples round the green, bunkers and pond edge
  for (let z = -175; z <= -120; z += 0.7)
    for (let x = -20; x <= 40; x += 0.7) {
      heights.push(course.heightAt(x, z));
      surfaces.push(course.surfaceAt(x, z));
      points.push({ x, z });
    }
  return { heights, surfaces: surfaces.join('').length, surfaceList: surfaces, points };
}
