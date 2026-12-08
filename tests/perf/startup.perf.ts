// Startup cost of the world's CPU setup (the surface bake and the terrain mesh, the part that
// froze the page): time, and calls to the height and surface functions.
import { performance } from 'node:perf_hooks';
import { it } from 'vitest';
import * as THREE from 'three';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import type { Course } from '../../src/game/types';
import { bakeSurfaces } from '../../src/render/bake';
import { createTerrain } from '../../src/world/terrain';

function counting(course: Course) {
  const n = { height: 0, surface: 0 };
  const heightAt = course.heightAt,
    surfaceAt = course.surfaceAt;
  return {
    n,
    course: {
      ...course,
      heightAt: (x: number, z: number) => (n.height++, heightAt(x, z)),
      surfaceAt: (x: number, z: number) => (n.surface++, surfaceAt(x, z)),
    } as Course,
  };
}

it('startup: bake and terrain', () => {
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(50), THREE.MathUtils.degToRad(150));
  const rows: string[] = [];
  for (let rep = 0; rep < 4; rep++) {
    const t0 = performance.now(),
      course = buildCourse(HOLE_1),
      t1 = performance.now(),
      c = counting(course),
      bake = bakeSurfaces(c.course, { sunDir }),
      t2 = performance.now(),
      bakeCalls = { ...c.n };
    createTerrain(c.course, bake);
    const t3 = performance.now();
    rows.push(
      `run ${rep}: course ${(t1 - t0).toFixed(0)} ms, bake ${(t2 - t1).toFixed(0)} ms (${bakeCalls.height} height, ${bakeCalls.surface} surface calls), ` +
        `terrain ${(t3 - t2).toFixed(0)} ms (${c.n.height - bakeCalls.height} height calls); total ${(t3 - t0).toFixed(0)} ms`,
    );
  }
  process.stdout.write(`\n${rows.join('\n')}\n`);
});
