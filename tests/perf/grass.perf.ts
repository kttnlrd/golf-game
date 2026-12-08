// Grass drawn per frame, by view: blades (instances) and triangles, against every blade of
// both layers drawn every frame before the fix (266,400 blades, 1.33M triangles at high).
import * as THREE from 'three';
import { it } from 'vitest';
import { CameraRig } from '../../src/camera/cameraRig';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { bearing } from '../../src/game/math';
import { bakeSurfaces } from '../../src/render/bake';
import { createGrass } from '../../src/world/grass';

it('grass drawn per view', () => {
  const course = buildCourse(HOLE_1),
    bake = bakeSurfaces(course),
    out: string[] = [];
  for (const quality of ['high', 'low']) {
    const grass = createGrass(course, bake, null, quality, true),
      camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.05, 6000),
      rig = new CameraRig(camera, course),
      still = { x: 0, y: 0, z: 0 },
      at = (x: number, z: number) => ({ x, y: course.heightAt(x, z), z }),
      views: [string, () => void][] = [
        ['address, tee', () => (rig.setAddress(at(0, 0), bearing(HOLE_1.tee, HOLE_1.pin), false, true), rig.update(0, still))],
        ['address, 60 m out', () => (rig.setAddress(at(2, -90), bearing({ x: 2, z: -90 }, HOLE_1.pin), false, true), rig.update(0, still))],
        ['putt, on the green', () => (rig.setAddress(at(8, -146), bearing({ x: 8, z: -146 }, HOLE_1.pin), true, true), rig.update(0, still))],
        ['chase, ball at apex', () => {
          camera.position.set(1, 22, -60);
          camera.lookAt(2, 24, -75);
        }],
        ['title orbit', () => {
          camera.position.set(HOLE_1.pin.x + 110, 26, -75);
          camera.lookAt(HOLE_1.pin.x, 0, -75);
        }],
      ];
    for (const [name, place] of views) {
      place();
      camera.updateMatrixWorld();
      grass.update(1, { x: 1, z: -1 }, camera);
      const s = grass.stats;
      out.push(`${quality} ${name.padEnd(20)} ${s.drawn.toLocaleString('en')} of ${s.blades.toLocaleString('en')} blades (${((100 * s.drawn) / s.blades).toFixed(0)}%), ${s.triangles.toLocaleString('en')} triangles, ${s.tilesDrawn}/${s.tiles} tiles`);
    }
  }
  process.stdout.write(`\n${out.join('\n')}\n`);
});
