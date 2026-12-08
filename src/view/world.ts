// The hole's world: the bake, terrain, minimap, trees, water, grass, flag and slope arrows,
// built for the session's course behind the title's loading bar at boot and behind the hole
// card between holes (the last hole's GPU resources freed first), then session.worldReady().
// The grass is pressed flat where the session says.
//
// The setup (about 0.2 s of work: the bake's 440k height and surface samples, the terrain from
// those same samples, the trees' billboards, the shaders) runs as a list of steps, as many as
// fit in render.loadSliceMs a frame, so the page stays responsive and the title shows a
// loading bar. A manual run (?manual=1) does them all at once, so loading takes the same steps
// on any machine. Plain frame callbacks, no promises.
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Session } from '../game/session';
import type { XZ } from '../game/types';
import { bakeSteps, type Bake } from '../render/bake';
import { disposeObject } from '../render/dispose';
import type { Hud } from '../ui/hud';
import { createMinimap, type Minimap } from '../ui/minimap';
import { createFlag, type Flag } from '../world/flag';
import { createGrass, type Grass } from '../world/grass';
import { createSlopeArrows } from '../world/slopeArrows';
import { createTerrain } from '../world/terrain';
import { createTrees, type Trees } from '../world/trees';
import { createWater, type Water } from '../world/water';
import { createRocks } from '../world/rocks';
import { skyFor } from '../game/style';
import type { Stage } from './scene';

const R = CONFIG.render;

export interface World {
  terrain: THREE.Group;
  trees: Trees;
  water: Water | null;
  grass: Grass;
  flag: Flag;
  minimap: Minimap;
  slopeMesh: THREE.Mesh;
  /** The Badlands' rocks (scenery), or null. */
  rocks: THREE.InstancedMesh | null;
  /** The loading's progress, 0 to 1. */
  readonly progress: number;
  /** Builds the first hole's world (at once in a manual run), then booted() and
   * session.worldReady(). */
  boot(): void;
  /** The title's loading bar says Tee off was pressed and waits for the course. */
  showWaiting(): void;
  /** Builds the grass again (a quality tier's grass level); not between holes. */
  rebuildGrass(): void;
  /** The world's animations (flag, grass, trees, water, terrain) for this step. */
  update(time: number, wind: XZ, camera: THREE.PerspectiveCamera): void;
}

export interface WorldOptions {
  /** Runs a function at the next frame (the loop's: in a manual run, at the next step). */
  nextFrame(fn: () => void): void;
  /** Do every load step at once (a manual run). */
  allAtOnce: boolean;
  /** The first hole's world is built: the loop can start. */
  booted(): void;
}

/** A loading step: returns `more` while it has work left, `yield` to end this frame's slice. */
type LoadStep = () => 'more' | 'yield' | void;

export function createWorld(stage: Stage, session: Session, hud: Hud, opts: WorldOptions): World {
  const { renderer, scene, camera, sunDir } = stage;
  let bake: Bake | null = null,
    progressNow = 0;
  // filled in by the load steps (and again for each hole)
  const w = { water: null, rocks: null } as unknown as World;

  function progress(p: number): void {
    progressNow = p;
    if (session.ready) hud.holeLoading({ number: session.hole.number, par: session.hole.par, progress: p });
    else hud.loading(p, session.startWanted);
  }

  function loadSteps(): LoadStep[] {
    const course = session.course,
      bakeGen = bakeSteps(course, { sunDir }),
      built: THREE.Object3D[] = [];
    const steps: LoadStep[] = [
      () => {
        // the hole's sky and fog (its style's; the hand-made look for a hand-made hole)
        stage.setSky(skyFor(course.hole.style));
        const r = bakeGen.next();
        if (!r.done) {
          progress(0.6 * r.value);
          return `more`;
        }
        bake = r.value;
      },
      () => {
        w.terrain = createTerrain(course, bake!);
        scene.add(w.terrain);
        w.minimap = createMinimap(course, document.getElementById(`minimap`) as HTMLCanvasElement, bake!.grid);
        built.push(w.terrain);
        progress(0.7);
        return `yield`;
      },
      () => {
        w.trees = createTrees(course, renderer);
        scene.add(w.trees.group);
        built.push(w.trees.group);
        progress(0.8);
        return `yield`;
      },
      () => {
        w.water = createWater(course, bake!, sunDir);
        if (w.water) scene.add(w.water.mesh);
        w.grass = createGrass(course, bake!, renderer);
        scene.add(w.grass.group);
        w.flag = createFlag(course);
        scene.add(w.flag.group);
        w.slopeMesh = createSlopeArrows(course);
        scene.add(w.slopeMesh);
        w.rocks = createRocks(course);
        if (w.rocks) scene.add(w.rocks);
        built.push(...(w.water ? [w.water.mesh] : []), w.grass.group, w.flag.group, w.slopeMesh, ...(w.rocks ? [w.rocks] : []));
        progress(0.85);
        return `yield`;
      },
    ];
    // the shaders, one object a frame, so no single frame compiles them all (between holes
    // only the new hole's objects; their programs are mostly cached already)
    const objects = () => (session.ready ? built : [...scene.children]);
    let k = 0;
    steps.push(() => {
      const list = objects();
      if (k >= list.length) return;
      renderer.compile(list[k++], camera, scene);
      progress(0.85 + (0.15 * k) / list.length);
      return k < list.length ? `more` : undefined;
    });
    return steps;
  }

  /** Runs the load steps a slice a frame (all at once in a manual run), then done. */
  function runSteps(steps: LoadStep[], done: () => void, now = false): void {
    let at = 0;
    const tick = () => {
      const t0 = performance.now();
      while (at < steps.length) {
        const r = steps[at]();
        if (r !== `more`) at++;
        if (!opts.allAtOnce && (r === `yield` || performance.now() - t0 > R.loadSliceMs)) break;
      }
      if (at < steps.length) opts.nextFrame(tick);
      else done();
    };
    if (now) tick();
    else opts.nextFrame(tick);
  }

  /** Frees the hole's world: its meshes, materials, textures and render targets. */
  function dispose(): void {
    for (const o of [w.terrain, w.grass.group, w.flag.group, w.slopeMesh, ...(w.water ? [w.water.mesh] : []), ...(w.rocks ? [w.rocks] : [])]) {
      scene.remove(o);
      disposeObject(o);
    }
    scene.remove(w.trees.group);
    w.trees.dispose();
    if (bake) for (const t of [bake.heightTex, bake.maskTex, bake.lightTex]) t.dispose();
    bake = null;
    w.water = null;
    w.rocks = null;
  }

  // between holes: the hole card's loading bar while the next hole is built, then tee off
  session.on(e => {
    if (e.type === `press`) w.grass.press(e.x, e.z, e.radius, e.strength, e.life);
    else if (e.type === `unpress`) w.grass.clearPermanent();
    else if (e.type === `course`) {
      dispose();
      const started = performance.now();
      progress(0);
      runSteps(loadSteps(), () => {
        document.body.dataset.hole = String(session.hole.number);
        document.body.dataset.holeLoadMs = String(Math.round(performance.now() - started));
        session.worldReady();
      });
    }
  });

  // the world at boot: the first hole, behind the title's loading bar (once everything else
  // is in the scene, so the first load compiles every shader)
  w.boot = () => {
    document.body.dataset.hole = String(session.hole.number);
    const started = performance.now();
    progress(0);
    runSteps(
      loadSteps(),
      () => {
        document.body.dataset.ready = `1`;
        document.body.dataset.loadMs = String(Math.round(performance.now() - started));
        hud.loading(1, false);
        opts.booted();
        session.worldReady();
      },
      opts.allAtOnce,
    );
  };

  const camPos = new THREE.Vector3();
  Object.defineProperty(w, `progress`, { get: () => progressNow });
  w.showWaiting = () => hud.loading(progressNow, true);
  w.rebuildGrass = () => {
    // not built yet (or between holes): it is built at the new level
    if (!bake || !w.grass || session.state === `loading`) return;
    scene.remove(w.grass.group);
    disposeObject(w.grass.group);
    w.grass = createGrass(session.course, bake, renderer);
    scene.add(w.grass.group);
    session.pressAgain();
  };
  w.update = (time, wind, cam) => {
    w.flag.update(time, wind, camPos.copy(cam.position));
    w.grass.update(time, wind, cam);
    w.trees.update(time, wind, cam);
    w.water?.update(time, wind);
    w.terrain.userData.update(time);
  };
  return w;
}
